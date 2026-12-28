---
title_vi: "Ghi đồng thời: optimistic và pessimistic locking"
title_en: "Concurrent writes: optimistic and pessimistic locking"
summary_vi: "Hai request cùng sửa một dòng dữ liệu, và một trong hai thay đổi biến mất mà không ai báo lỗi. Bài này giải thích lost update và cơ chế bên trong của từng cách chống: atomic update, pessimistic locking (SELECT FOR UPDATE, các mức khóa dòng, SKIP LOCKED), optimistic locking (version, ETag/If-Match), cách database phát hiện deadlock, fencing token, và khi nào chọn cách nào."
summary_en: "Two requests edit the same row and one change silently disappears. This explains lost updates and the mechanics of each defense: atomic updates, pessimistic locking (SELECT FOR UPDATE, row lock modes, SKIP LOCKED), optimistic locking (versions, ETag/If-Match), how databases detect deadlocks, fencing tokens, and when to choose which."
tags: concurrency, locking, postgresql, transactions, database, interview
---

:::vi
## 1. Vấn đề: lost update

Kịch bản kinh điển: sản phẩm còn 1 cái trong kho, hai người cùng bấm "Mua" cùng lúc.

1. Request A đọc `stock = 1`.
2. Request B đọc `stock = 1`.
3. A kiểm tra `1 > 0`, ghi `stock = 0`, tạo đơn.
4. B kiểm tra `1 > 0` (giá trị nó đã đọc), ghi `stock = 0`, tạo đơn.

Kết quả: bán 2 sản phẩm trong khi chỉ có 1. Không có lỗi nào được báo. Đây là **lost update**: thay đổi của A bị B ghi đè vì B quyết định dựa trên dữ liệu đã cũ. Mẫu "đọc, tính toán trong code, rồi ghi lại" (read-modify-write) là nguồn gốc của hầu hết lỗi loại này.

Nhiều người nghĩ "đã bọc trong transaction rồi mà". Nhưng ở mức isolation mặc định của PostgreSQL và MySQL (Read Committed và Repeatable Read), một transaction thông thường **không tự ngăn** kịch bản trên nếu bạn đọc bằng `SELECT` thường rồi ghi giá trị tính sẵn. (Chi tiết từng mức isolation xem ở [Isolation level và locking](#/backend/middle/isolation-levels); bài này tập trung vào các kỹ thuật thực hành để ghi đồng thời an toàn.)

Lost update cũng xảy ra ở tầng ứng dụng, kéo dài qua nhiều request: hai nhân viên cùng mở form sửa một sản phẩm, người thứ nhất lưu, người thứ hai lưu sau với dữ liệu form cũ, ghi đè mất sửa đổi của người thứ nhất. Transaction database không giúp gì ở đây vì hai lần lưu là hai transaction cách nhau vài phút.
:::
:::en
## 1. The problem: lost updates

The classic scenario: one item left in stock, two people click "Buy" at the same time.

1. Request A reads `stock = 1`.
2. Request B reads `stock = 1`.
3. A checks `1 > 0`, writes `stock = 0`, creates an order.
4. B checks `1 > 0` (the value it read), writes `stock = 0`, creates an order.

Result: 2 items sold when only 1 existed. No error is raised. This is a **lost update**: A's change is overwritten by B, which decided based on stale data. The "read, compute in code, write back" (read-modify-write) pattern is the root of most bugs of this kind.

Many people think "but it's in a transaction". Yet at PostgreSQL's and MySQL's default isolation levels (Read Committed and Repeatable Read respectively), an ordinary transaction **doesn't by itself prevent** this if you read with a plain `SELECT` and write a precomputed value. (Each isolation level is covered in [Isolation levels and locking](#/backend/middle/isolation-levels); this article focuses on practical techniques for safe concurrent writes.)

Lost updates also happen at the application level, across requests: two staff members open the edit form for the same product, the first saves, the second saves later with stale form data and wipes out the first one's edits. A database transaction can't help, because the two saves are two transactions minutes apart.
:::

:::vi
Biểu đồ thời gian dưới đây cho thấy chỗ hỏng: cả hai request đều đọc trước khi bên kia ghi, nên mỗi bên quyết định trên một giá trị mà ngay sau đó không còn đúng. Database không thấy gì bất thường, vì từ góc nhìn của nó đây chỉ là hai câu `UPDATE` hợp lệ lần lượt ghi số 0.
:::
:::en
The timeline below shows where it breaks: both requests read before the other writes, so each decides on a value that stops being true moments later. The database sees nothing wrong, because from its point of view these are just two valid `UPDATE`s, each writing 0 in turn.
:::

```mermaid
sequenceDiagram
    participant A as Request A
    participant DB as products row (stock 1)
    participant B as Request B
    A->>DB: SELECT stock
    DB-->>A: 1
    B->>DB: SELECT stock
    DB-->>B: 1
    A->>A: 1 > 0, compute 0
    B->>B: 1 > 0, compute 0
    A->>DB: UPDATE stock = 0, insert order
    B->>DB: UPDATE stock = 0, insert order
    Note over A,B: Two orders, one item. No error anywhere.
```

:::vi
## 2. Cách 1: atomic update, để database làm phép tính

Cách đơn giản và nhanh nhất là **không đọc lên ứng dụng** mà đưa điều kiện và phép tính vào chính câu `UPDATE`. Database khóa dòng trong lúc update, nên hai `UPDATE` trên cùng một dòng luôn chạy tuần tự, và câu thứ hai sẽ thấy giá trị mới nhất (trong PostgreSQL Read Committed, câu `UPDATE` bị chặn sẽ **đánh giá lại điều kiện WHERE** trên phiên bản dòng mới sau khi transaction kia commit).

Kiểm tra `rowCount`: nếu bằng 0 nghĩa là điều kiện không còn đúng (hết hàng), báo lỗi cho người dùng.

Cách này dùng được khi logic đủ đơn giản để viết thành SQL: trừ tồn kho, cộng số dư, chuyển trạng thái (`WHERE status = 'pending'`). Khi logic phức tạp, cần đọc nhiều bảng và tính toán trong code, ta cần locking.
:::
:::en
## 2. Approach 1: atomic updates, let the database do the math

The simplest and fastest approach is **not reading into the app** at all, and putting the condition and arithmetic into the `UPDATE` itself. The database locks the row during the update, so two `UPDATE`s on the same row always run one after the other, and the second sees the latest value (in PostgreSQL Read Committed, a blocked `UPDATE` **re-evaluates its WHERE clause** against the new row version once the other transaction commits).

Check `rowCount`: 0 means the condition no longer holds (out of stock), so report an error to the user.

This works when the logic is simple enough to express in SQL: decrementing stock, adjusting a balance, a state transition (`WHERE status = 'pending'`). When the logic is complex, reading several tables and computing in code, you need locking.
:::

```sql
-- ❌ Read-modify-write in the app: lost update under concurrency
SELECT stock FROM products WHERE id = 42;          -- app sees 1
UPDATE products SET stock = 0 WHERE id = 42;       -- app computed 1 - 1

-- ✅ Atomic: check and change in one statement
UPDATE products
SET stock = stock - 1
WHERE id = 42 AND stock >= 1;
-- rowCount = 1 → reserved; rowCount = 0 → out of stock

-- ✅ A database constraint as the last line of defense
ALTER TABLE products ADD CONSTRAINT stock_non_negative CHECK (stock >= 0);
```

:::vi
## 3. Cách 2: pessimistic locking

**Pessimistic locking** ("bi quan") giả định xung đột sẽ xảy ra, nên **khóa trước** rồi mới làm. `SELECT ... FOR UPDATE` khóa các dòng được chọn cho tới khi transaction kết thúc. Transaction khác muốn `FOR UPDATE`, `UPDATE` hay `DELETE` các dòng đó phải **chờ**. (Đọc bằng `SELECT` thường vẫn không bị chặn trong PostgreSQL và InnoDB nhờ MVCC.)

Các biến thể hữu ích:
- `FOR UPDATE NOWAIT`: không chờ, báo lỗi ngay nếu dòng đang bị khóa. Hợp khi muốn phản hồi nhanh "có người đang xử lý".
- `FOR UPDATE SKIP LOCKED`: bỏ qua các dòng đang bị khóa. Đây là cách kinh điển để làm **hàng đợi công việc trên PostgreSQL**: nhiều worker cùng lấy job mà không giẫm chân nhau.
- `FOR SHARE`: khóa chia sẻ, cho phép người khác cũng đọc-có-khóa nhưng chặn sửa. Dùng khi cần đảm bảo dòng không đổi trong lúc mình làm việc khác (ví dụ kiểm tra tài khoản cha tồn tại).
- `lock_timeout` (PostgreSQL) / `innodb_lock_wait_timeout` (MySQL): giới hạn thời gian chờ khóa, tránh request treo mãi.

Ưu điểm: chắc chắn, không bao giờ phải retry vì xung đột. Nhược điểm: giảm khả năng đồng thời (các request phải xếp hàng), giữ khóa trong transaction dài là thảm họa, và có thể gây **deadlock**.

Quy tắc vàng: transaction có khóa phải **ngắn**. Tuyệt đối không gọi API bên ngoài (cổng thanh toán, gửi email) trong lúc đang giữ khóa: nếu API đó chậm 10 giây, mọi request khác trên dòng đó chờ 10 giây, và connection pool cạn dần.
:::
:::en
## 3. Approach 2: pessimistic locking

**Pessimistic locking** assumes conflicts will happen, so it **locks first** and then works. `SELECT ... FOR UPDATE` locks the selected rows until the transaction ends. Other transactions trying to `FOR UPDATE`, `UPDATE` or `DELETE` those rows must **wait**. (Plain `SELECT` reads still aren't blocked in PostgreSQL and InnoDB thanks to MVCC.)

Useful variants:
- `FOR UPDATE NOWAIT`: don't wait; fail immediately if the row is locked. Good for answering fast with "someone else is working on this".
- `FOR UPDATE SKIP LOCKED`: skip locked rows. This is the classic way to build a **job queue on PostgreSQL**: many workers claim jobs without stepping on each other.
- `FOR SHARE`: a shared lock that lets others also lock-for-read but blocks modifications. Use it to guarantee a row doesn't change while you do something else (e.g. checking a parent account exists).
- `lock_timeout` (PostgreSQL) / `innodb_lock_wait_timeout` (MySQL): cap how long to wait for a lock, so requests don't hang forever.

Pros: certainty; no retries due to conflicts. Cons: less concurrency (requests queue up), holding locks in long transactions is a disaster, and it can cause **deadlocks**.

Golden rule: a transaction holding locks must be **short**. Never call external APIs (payment gateway, sending email) while holding a lock: if that API takes 10 seconds, every other request on that row waits 10 seconds and the connection pool drains.
:::

:::vi
### Bên trong: chuyện gì xảy ra khi gọi `SELECT ... FOR UPDATE`

Lấy PostgreSQL làm ví dụ (InnoDB tương tự về ý tưởng, khác về nơi lưu khóa):
1. Câu lệnh tìm các dòng khớp `WHERE` như một `SELECT` bình thường, dùng snapshot.
2. Với mỗi dòng tìm được, nó cố **đánh dấu khóa** lên phiên bản dòng hiện tại. Ở PostgreSQL, khóa dòng được ghi ngay trong header của tuple (trường `xmax` kèm cờ "chỉ khóa"), không nằm trong một bảng khóa riêng trong bộ nhớ. Nhờ vậy khóa một triệu dòng không làm cạn bộ nhớ khóa.
3. Nếu dòng đã bị transaction X khóa hoặc sửa mà X chưa kết thúc, transaction hiện tại **chờ trên chính transaction X**: nó chỉ được đánh thức khi X commit hoặc rollback.
4. Khi X kết thúc: nếu X rollback, khóa dòng như bình thường. Nếu X đã commit và sửa dòng đó, ở Read Committed PostgreSQL đi tới phiên bản mới nhất, kiểm tra lại `WHERE`, rồi khóa phiên bản đó (và trả về **giá trị mới nhất**, không phải giá trị trong snapshot). Ở Repeatable Read trở lên, nó báo lỗi serialization.
5. Khóa được giữ tới **cuối transaction**. Không có lệnh "mở khóa một dòng" giữa chừng.

Bước 4 là lý do `FOR UPDATE` giải được lost update: giá trị bạn đọc được qua nó luôn là giá trị mới nhất, và không ai sửa được cho tới khi bạn commit.

**Các mức khóa dòng của PostgreSQL.** Không phải mọi khóa đều chặn nhau. PostgreSQL có bốn mức, từ mạnh tới yếu:
:::
:::en
### Underneath: what happens when you call `SELECT ... FOR UPDATE`

Taking PostgreSQL as the example (InnoDB follows the same idea but stores locks elsewhere):
1. The statement finds rows matching the `WHERE` clause like a normal `SELECT`, using a snapshot.
2. For each row found, it tries to **mark a lock** on the current row version. In PostgreSQL the row lock is written into the tuple header itself (the `xmax` field plus a "lock only" flag), not into a separate in-memory lock table. So locking a million rows doesn't exhaust lock memory.
3. If the row is already locked or modified by transaction X and X hasn't finished, the current transaction **waits on transaction X itself**: it's woken only when X commits or rolls back.
4. When X finishes: if X rolled back, it locks the row as usual. If X committed and modified the row, at Read Committed PostgreSQL moves to the newest version, re-checks the `WHERE` clause, locks that version (and returns **the latest value**, not the snapshot value). At Repeatable Read and above, it raises a serialization error.
5. The lock is held until **the end of the transaction**. There's no "unlock this row" mid-transaction.

Step 4 is why `FOR UPDATE` solves lost updates: the value you read through it is always the latest one, and nobody can change it until you commit.

**PostgreSQL's row lock modes.** Not every lock blocks every other. PostgreSQL has four modes, strongest to weakest:
:::

| Mode | Lấy bởi / Taken by | Xung đột với / Conflicts with |
|---|---|---|
| `FOR UPDATE` | `SELECT ... FOR UPDATE`, `DELETE`, `UPDATE` changing a key column | all four |
| `FOR NO KEY UPDATE` | ordinary `UPDATE` (no key column changed) | `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE` |
| `FOR SHARE` | `SELECT ... FOR SHARE` | `FOR UPDATE`, `FOR NO KEY UPDATE` |
| `FOR KEY SHARE` | foreign-key checks on the referenced row | `FOR UPDATE` only |

:::vi
Ý nghĩa thực tế: khi bạn chèn một `order_items` tham chiếu tới `orders.id = 7`, PostgreSQL lấy `FOR KEY SHARE` trên dòng order đó để nó không bị xóa giữa chừng. Một `UPDATE orders SET status = ...` bình thường chỉ lấy `FOR NO KEY UPDATE`, không xung đột với `FOR KEY SHARE`, nên hai việc chạy song song được. Nếu bạn viết `SELECT ... FOR UPDATE` trên order "cho chắc", bạn vô tình chặn luôn việc chèn item. Dùng `FOR NO KEY UPDATE` khi bạn định sửa dòng nhưng không đổi khóa chính.

Biểu đồ dưới đây là dòng thời gian của bài toán mua hàng ở mục 1, lần này có `FOR UPDATE`. Request B không còn đọc được giá trị cũ: nó bị giữ lại ở chính câu `SELECT` cho tới khi A commit, rồi nhận giá trị mới.
:::
:::en
In practice: when you insert an `order_items` row referencing `orders.id = 7`, PostgreSQL takes `FOR KEY SHARE` on that order row so it can't be deleted mid-way. An ordinary `UPDATE orders SET status = ...` only takes `FOR NO KEY UPDATE`, which doesn't conflict with `FOR KEY SHARE`, so both proceed in parallel. If you write `SELECT ... FOR UPDATE` on the order "to be safe", you accidentally block item inserts too. Use `FOR NO KEY UPDATE` when you'll modify the row but not its key.

The diagram below is the purchase scenario from section 1 again, this time with `FOR UPDATE`. Request B can no longer read the stale value: it's held at the `SELECT` itself until A commits, and then gets the new value.
:::

```mermaid
sequenceDiagram
    participant A as Request A
    participant DB as products row (stock 1)
    participant B as Request B
    A->>DB: BEGIN, SELECT stock FOR UPDATE
    DB-->>A: 1, row locked by A
    B->>DB: BEGIN, SELECT stock FOR UPDATE
    Note over B,DB: B waits on A's transaction
    A->>DB: UPDATE stock = 0, insert order, COMMIT
    DB-->>B: lock granted, returns latest value 0
    B->>B: 0 > 0 is false, out of stock
    B->>DB: ROLLBACK
```

:::vi
### `SKIP LOCKED` hoạt động thế nào

Ở bước 3 phía trên, thay vì chờ, `SKIP LOCKED` **bỏ qua dòng đang bị khóa và đi tiếp** tới dòng sau. Xét bảng `jobs` có ba job queued (1, 2, 3) và ba worker chạy câu claim ở mục trên gần như cùng lúc:

| Thời điểm | Worker W1 | Worker W2 | Worker W3 |
|---|---|---|---|
| t1 | quét job 1, khóa được, claim job 1 | | |
| t2 | | quét job 1: đang bị W1 khóa, bỏ qua; khóa job 2 | |
| t3 | | | job 1, 2 bị khóa, bỏ qua; khóa job 3 |
| t4 | commit, job 1 = running | commit, job 2 = running | commit, job 3 = running |

Không worker nào phải chờ, không job nào bị xử lý hai lần. Cái giá: kết quả **không nhất quán theo nghĩa thông thường** (mỗi worker thấy một "tập job" khác nhau), nên `SKIP LOCKED` chỉ hợp với bài toán kiểu hàng đợi, nơi "lấy bất kỳ việc nào còn trống" là đủ. Đừng dùng nó cho báo cáo hay kiểm tra tồn kho.
:::
:::en
### How `SKIP LOCKED` works

At step 3 above, instead of waiting, `SKIP LOCKED` **skips the locked row and moves on** to the next one. Take a `jobs` table with three queued jobs (1, 2, 3) and three workers running the claim query above at almost the same moment:

| Time | Worker W1 | Worker W2 | Worker W3 |
|---|---|---|---|
| t1 | scans job 1, locks it, claims job 1 | | |
| t2 | | scans job 1: locked by W1, skip; locks job 2 | |
| t3 | | | jobs 1 and 2 locked, skip; locks job 3 |
| t4 | commit, job 1 = running | commit, job 2 = running | commit, job 3 = running |

No worker waits, and no job is processed twice. The price: results are **not consistent in the usual sense** (each worker sees a different "set of jobs"), so `SKIP LOCKED` only suits queue-like problems where "grab any free item" is enough. Don't use it for reports or stock checks.
:::

```ts
// Pessimistic: transfer money between two accounts
async function transfer(fromId: number, toId: number, amount: number) {
  await db.transaction(async (tx) => {
    // Lock both rows in a consistent order (lowest id first) to avoid deadlocks
    const ids = [fromId, toId].sort((a, b) => a - b)
    const { rows } = await tx.query(
      'SELECT id, balance FROM accounts WHERE id = ANY($1) ORDER BY id FOR UPDATE',
      [ids],
    )
    const from = rows.find((r) => r.id === fromId)
    if (!from || from.balance < amount) throw new InsufficientFunds()

    await tx.query('UPDATE accounts SET balance = balance - $1 WHERE id = $2', [amount, fromId])
    await tx.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, toId])
  })
}
```

```sql
-- Job queue on PostgreSQL: each worker claims a different job, no double processing
WITH next AS (
  SELECT id FROM jobs
  WHERE status = 'queued' AND run_at <= now()
  ORDER BY run_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
UPDATE jobs SET status = 'running', started_at = now()
FROM next WHERE jobs.id = next.id
RETURNING jobs.*;
```

:::vi
## 4. Cách 3: optimistic locking

**Optimistic locking** ("lạc quan") giả định xung đột hiếm, nên **không khóa** khi đọc. Mỗi dòng có cột `version` (số nguyên tăng dần, hoặc `updated_at`). Khi ghi, chỉ cập nhật nếu version vẫn là cái mình đã đọc, đồng thời tăng version:

`UPDATE ... SET ..., version = version + 1 WHERE id = ? AND version = ?`

Nếu `rowCount = 0`, nghĩa là ai đó đã sửa trước. Lúc này có hai lựa chọn: **retry** (đọc lại, tính lại, ghi lại; hợp với thao tác tự động) hoặc **báo xung đột** cho người dùng (HTTP `409 Conflict`; hợp với form chỉnh sửa, để người dùng xem dữ liệu mới rồi quyết định).

Optimistic locking là cách duy nhất trong ba cách giải quyết được lost update **xuyên nhiều request**: client nhận `version` khi tải form, gửi kèm khi lưu. HTTP cũng có cơ chế chuẩn cho việc này: server trả header `ETag`, client gửi lại trong `If-Match`, server trả `412 Precondition Failed` nếu không khớp.

Hầu hết ORM hỗ trợ sẵn: JPA/Hibernate có `@Version`, TypeORM có `@VersionColumn` (Prisma thì phải tự viết điều kiện `where` với version).

Lưu ý dùng `updated_at` làm version: độ phân giải thời gian và đồng hồ giữa các server có thể gây trùng; số nguyên tăng dần an toàn hơn.
:::
:::en
## 4. Approach 3: optimistic locking

**Optimistic locking** assumes conflicts are rare, so it takes **no lock** when reading. Each row has a `version` column (an increasing integer, or `updated_at`). On write, update only if the version is still the one you read, and bump it:

`UPDATE ... SET ..., version = version + 1 WHERE id = ? AND version = ?`

If `rowCount = 0`, someone else changed it first. Two options: **retry** (re-read, recompute, rewrite; suits automated operations) or **report a conflict** to the user (HTTP `409 Conflict`; suits edit forms, so the user can see the new data and decide).

Of the three approaches, optimistic locking is the only one that solves lost updates **across multiple requests**: the client receives the `version` when loading the form and sends it back when saving. HTTP has a standard mechanism for this too: the server returns an `ETag` header, the client sends it back in `If-Match`, and the server returns `412 Precondition Failed` on mismatch.

Most ORMs support it: JPA/Hibernate has `@Version`, TypeORM has `@VersionColumn` (with Prisma you write the version condition in `where` yourself).

A caveat on using `updated_at` as the version: timestamp resolution and clock differences between servers can produce collisions; an increasing integer is safer.
:::

:::vi
### Đi qua từng bước: vì sao điều kiện `version = ?` đủ an toàn

Câu hỏi hay gặp: "Hai request cùng chạy `UPDATE ... WHERE version = 5` cùng lúc, liệu cả hai có cùng thấy version 5 và cùng ghi không?" Không, vì `UPDATE` không phải là "đọc rồi ghi" ở tầng ứng dụng, mà là một thao tác mà database thực hiện **dưới khóa dòng**:

| Bước | Request A | Request B | Dòng trong DB |
|---|---|---|---|
| 1 | Tải form: đọc `version = 5` | | `price=100, version=5` |
| 2 | | Tải form: đọc `version = 5` | `price=100, version=5` |
| 3 | `UPDATE ... SET price=120, version=6 WHERE id=1 AND version=5`: khóa dòng, điều kiện khớp, ghi | | `price=120, version=6` (A chưa commit) |
| 4 | | `UPDATE ... SET price=90, version=6 WHERE id=1 AND version=5`: dòng đang bị A khóa, **chờ** | |
| 5 | COMMIT | | `price=120, version=6` |
| 6 | | Được đánh thức. PostgreSQL (Read Committed) kiểm tra lại `WHERE` trên phiên bản mới: `version = 6 ≠ 5`, bỏ qua dòng. `rowCount = 0` | `price=120, version=6` |
| 7 | | Ứng dụng trả `412`/`409` kèm dữ liệu hiện tại | |

InnoDB cho kết quả tương tự vì `UPDATE` của nó luôn đọc phiên bản mới nhất (current read). Điều kiện tiên quyết: phép so sánh version phải nằm **trong chính câu `UPDATE`**. Nếu bạn `SELECT version` trước, so sánh trong code, rồi mới `UPDATE ... WHERE id = ?`, bạn lại quay về read-modify-write và mất toàn bộ tác dụng.

Lưu ý ở PostgreSQL Repeatable Read, bước 6 không trả `rowCount = 0` mà báo lỗi serialization. Kết luận vẫn như nhau (B không ghi đè), nhưng code phải xử lý cả hai trường hợp nếu bạn đổi level.
:::
:::en
### Step by step: why the `version = ?` condition is safe enough

A common question: "If two requests run `UPDATE ... WHERE version = 5` at the same time, can't both see version 5 and both write?" No, because an `UPDATE` isn't an app-level "read then write"; it's an operation the database performs **under a row lock**:

| Step | Request A | Request B | Row in the DB |
|---|---|---|---|
| 1 | Loads form: reads `version = 5` | | `price=100, version=5` |
| 2 | | Loads form: reads `version = 5` | `price=100, version=5` |
| 3 | `UPDATE ... SET price=120, version=6 WHERE id=1 AND version=5`: locks row, condition matches, writes | | `price=120, version=6` (A not committed) |
| 4 | | `UPDATE ... SET price=90, version=6 WHERE id=1 AND version=5`: row locked by A, **waits** | |
| 5 | COMMIT | | `price=120, version=6` |
| 6 | | Woken up. PostgreSQL (Read Committed) re-checks `WHERE` on the new version: `version = 6 ≠ 5`, skips the row. `rowCount = 0` | `price=120, version=6` |
| 7 | | App returns `412`/`409` with the current data | |

InnoDB gives the same result because its `UPDATE` always reads the latest version (a current read). The precondition: the version comparison must live **inside the `UPDATE` itself**. If you `SELECT version` first, compare in code, then `UPDATE ... WHERE id = ?`, you're back to read-modify-write and lose all the protection.

Note that under PostgreSQL Repeatable Read, step 6 doesn't return `rowCount = 0`; it raises a serialization error. The outcome is the same (B doesn't overwrite), but your code must handle both cases if you change levels.
:::

:::vi
Sơ đồ dưới đây nối các bước trên vào luồng HTTP thực tế với `ETag`/`If-Match`, nơi khoảng thời gian giữa đọc và ghi có thể dài vài phút. Không có khóa nào được giữ trong khoảng đó; toàn bộ việc kiểm tra dồn vào thời điểm ghi.
:::
:::en
The diagram below maps those steps onto a real HTTP flow with `ETag`/`If-Match`, where the gap between read and write can be minutes. No lock is held during that gap; all the checking happens at write time.
:::

```mermaid
sequenceDiagram
    participant A as Editor A
    participant API
    participant B as Editor B
    A->>API: GET /products/1
    API-->>A: 200, ETag "5"
    B->>API: GET /products/1
    API-->>B: 200, ETag "5"
    A->>API: PUT /products/1, If-Match "5"
    API->>API: UPDATE WHERE version = 5, 1 row
    API-->>A: 200, ETag "6"
    B->>API: PUT /products/1, If-Match "5"
    API->>API: UPDATE WHERE version = 5, 0 rows
    API-->>B: 412 Precondition Failed, current data
    B->>B: review changes, merge or retry with ETag "6"
```

```ts
// Optimistic locking for an edit form: PUT /products/:id with If-Match
app.put('/products/:id', async (req, res) => {
  const expected = Number(req.header('If-Match')?.replace(/"/g, ''))
  if (!Number.isInteger(expected)) return res.status(428).json({ error: 'if_match_required' })

  const { rows, rowCount } = await pool.query(
    `UPDATE products
     SET name = $1, price = $2, version = version + 1
     WHERE id = $3 AND version = $4
     RETURNING *`,
    [req.body.name, req.body.price, req.params.id, expected],
  )
  if (rowCount === 0) {
    // Either it doesn't exist or someone else saved first; tell them apart
    const current = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id])
    if (current.rowCount === 0) return res.status(404).end()
    return res.status(412).json({ error: 'version_conflict', current: current.rows[0] })
  }
  res.setHeader('ETag', `"${rows[0].version}"`)
  res.json(rows[0])
})

// Optimistic with automatic retry for a background operation
async function withOptimisticRetry<T>(fn: () => Promise<T | null>, attempts = 3): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    const result = await fn() // returns null on version conflict
    if (result !== null) return result
    await sleep(10 * 2 ** i + Math.random() * 10) // backoff with jitter
  }
  throw new Error('too much contention')
}
```

:::vi
## 5. Deadlock: nguyên nhân và cách xử lý

**Deadlock** xảy ra khi A giữ khóa dòng 1 và chờ dòng 2, trong khi B giữ khóa dòng 2 và chờ dòng 1. Không ai tiến được. Database phát hiện chu trình chờ này và **hủy một transaction** (PostgreSQL báo lỗi `deadlock detected`, SQLSTATE `40P01`; MySQL báo lỗi 1213). Transaction bị hủy phải được retry.

Cách phòng:
- **Khóa theo thứ tự nhất quán:** ví dụ luôn khóa account có ID nhỏ hơn trước (như code chuyển tiền ở trên). Hai transaction chuyển tiền ngược chiều nhau sẽ xếp hàng thay vì kẹt.
- **Transaction ngắn,** ít dòng nhất có thể.
- **Index đúng:** `UPDATE ... WHERE email = ?` không có index có thể phải quét và khóa nhiều dòng hơn cần thiết (đặc biệt trong MySQL InnoDB, nơi khóa được đặt trên các bản ghi index đã quét, kèm gap lock ở Repeatable Read).
- **Luôn có retry** cho lỗi deadlock và serialization failure (`40001`), vì không thể loại bỏ hoàn toàn.

Debug: PostgreSQL ghi chi tiết deadlock vào log (bật `log_lock_waits` để thấy cả những lần chờ lâu), xem `pg_locks` kết hợp `pg_stat_activity` để biết ai đang chặn ai (hàm `pg_blocking_pids()` rất tiện). MySQL có `SHOW ENGINE INNODB STATUS` với phần "LATEST DETECTED DEADLOCK".
:::
:::en
## 5. Deadlocks: causes and handling

A **deadlock** happens when A holds a lock on row 1 and waits for row 2, while B holds row 2 and waits for row 1. Neither can proceed. The database detects the wait cycle and **aborts one transaction** (PostgreSQL raises `deadlock detected`, SQLSTATE `40P01`; MySQL raises error 1213). The aborted transaction must be retried.

Prevention:
- **Lock in a consistent order:** e.g. always lock the account with the smaller ID first (as in the transfer code above). Two transfers in opposite directions then queue up instead of deadlocking.
- **Short transactions** touching as few rows as possible.
- **Proper indexes:** `UPDATE ... WHERE email = ?` without an index may scan and lock more rows than needed (especially in MySQL InnoDB, which locks the index records it scans, plus gap locks under Repeatable Read).
- **Always retry** deadlocks and serialization failures (`40001`), since they can't be eliminated entirely.

Debugging: PostgreSQL logs deadlock details (enable `log_lock_waits` to also see long waits); query `pg_locks` with `pg_stat_activity` to see who blocks whom (`pg_blocking_pids()` is handy). MySQL has `SHOW ENGINE INNODB STATUS` with its "LATEST DETECTED DEADLOCK" section.
:::

:::vi
### Bên trong: database phát hiện deadlock thế nào

Database duy trì (một cách logic) **đồ thị chờ (wait-for graph)**: mỗi transaction là một đỉnh, cạnh T1 → T2 nghĩa là "T1 đang chờ khóa mà T2 giữ". Deadlock chính là **một chu trình** trong đồ thị này. Ví dụ hai lệnh chuyển tiền ngược chiều không sắp xếp thứ tự khóa:

1. T1 (chuyển từ tài khoản 1 sang 2) khóa dòng 1.
2. T2 (chuyển từ 2 sang 1) khóa dòng 2.
3. T1 cần dòng 2: cạnh T1 → T2, chờ.
4. T2 cần dòng 1: cạnh T2 → T1. Chu trình T1 → T2 → T1.

Hai database xử lý khác nhau về thời điểm:
- **PostgreSQL** không kiểm tra ngay. Một transaction chờ khóa quá `deadlock_timeout` (mặc định 1 giây) mới chạy thuật toán tìm chu trình. Lý do: kiểm tra tốn kém, mà phần lớn lần chờ khóa tự hết trước 1 giây. Hệ quả: một deadlock thật làm request chậm ít nhất khoảng thời gian đó trước khi bị hủy.
- **InnoDB** mặc định kiểm tra ngay khi một transaction phải chờ (`innodb_deadlock_detect` bật). Ở hệ thống tranh chấp cực cao, chính việc kiểm tra này có thể tốn CPU, nên một số nơi tắt nó và dựa vào `innodb_lock_wait_timeout`.

Khi tìm thấy chu trình, database chọn một **nạn nhân** để rollback, giải phóng khóa của nó, và các transaction còn lại đi tiếp. Nạn nhân nhận lỗi, và chỉ ứng dụng mới biết cách chạy lại nó.
:::
:::en
### Underneath: how the database detects a deadlock

The database maintains (logically) a **wait-for graph**: each transaction is a node, and an edge T1 → T2 means "T1 is waiting for a lock T2 holds". A deadlock is exactly **a cycle** in that graph. Take two opposite transfers that don't order their locks:

1. T1 (account 1 to 2) locks row 1.
2. T2 (account 2 to 1) locks row 2.
3. T1 needs row 2: edge T1 → T2, waits.
4. T2 needs row 1: edge T2 → T1. Cycle T1 → T2 → T1.

The two databases differ in timing:
- **PostgreSQL** doesn't check immediately. Only when a transaction has waited longer than `deadlock_timeout` (1 second by default) does it run the cycle search. Reason: checking is expensive, and most lock waits resolve within a second. Consequence: a real deadlock slows the request by at least that long before it's aborted.
- **InnoDB** by default checks as soon as a transaction has to wait (`innodb_deadlock_detect` on). On extremely contended systems the checking itself can burn CPU, so some setups turn it off and rely on `innodb_lock_wait_timeout`.

When a cycle is found, the database picks a **victim** to roll back, releasing its locks so the others proceed. The victim gets an error, and only the application knows how to rerun it.
:::

```mermaid
flowchart LR
    subgraph Unordered["Unordered locking: cycle"]
        T1["T1 holds row 1"] -- "waits for row 2" --> T2["T2 holds row 2"]
        T2 -- "waits for row 1" --> T1
    end
    subgraph Ordered["Lowest id first: no cycle"]
        U1["T1 holds row 1"] --> R2["T1 locks row 2, commits"]
        U2["T2 waits for row 1"] -- "after T1 commits" --> R3["T2 locks row 1 then row 2"]
    end
```

:::vi
Nhánh bên phải giải thích vì sao **khóa theo thứ tự nhất quán** loại bỏ deadlock kiểu này: nếu mọi transaction đều khóa id nhỏ trước, transaction nào lấy được dòng 1 trước sẽ đi trọn, transaction kia chờ ngay ở dòng đầu tiên mà chưa giữ gì, nên không thể có cạnh ngược chiều.
:::
:::en
The right-hand branch shows why **consistent lock ordering** eliminates this kind of deadlock: if every transaction locks the lower id first, whoever gets row 1 first runs to completion, while the other waits at the first row holding nothing, so no backward edge can form.
:::

```sql
-- Who is blocking whom right now (PostgreSQL)
SELECT a.pid, a.state, a.query, pg_blocking_pids(a.pid) AS blocked_by,
       now() - a.xact_start AS xact_age
FROM pg_stat_activity a
WHERE cardinality(pg_blocking_pids(a.pid)) > 0;
```

:::vi
## 6. Chọn cách nào? Và các công cụ khác

Không có lựa chọn nào tốt nhất cho mọi trường hợp. Bảng dưới tóm tắt cách chọn theo tình huống.
:::
:::en
## 6. Which to choose? And other tools

No option is best everywhere. The table below summarizes the choice by situation.
:::

| Tình huống / Situation | Lựa chọn / Choice |
|---|---|
| Logic viết được bằng một câu SQL / Logic fits in one SQL statement | Atomic update |
| Xung đột hiếm, sửa qua form / Rare conflicts, edits via forms | Optimistic locking |
| Xung đột thường xuyên trên vài dòng nóng / Frequent conflicts on a few hot rows (flash-sale stock, balances) | Pessimistic locking / atomic update |
| Logic phức tạp nhiều bước / Complex multi-step logic in one transaction | Pessimistic locking (short transaction) |
| Nhiều worker lấy việc từ bảng / Many workers claiming jobs from a table | `FOR UPDATE SKIP LOCKED` |
| Tài nguyên ngoài một dòng DB / Resource beyond a DB row (files, external APIs, multiple services) | Advisory lock / distributed lock |

:::vi
Vì sao optimistic tệ khi xung đột nhiều? Làm phép tính thô: N request cùng sửa một dòng, mỗi vòng chỉ một request thắng, số còn lại đọc lại và thử lại. Vòng 1 có N lần thử, vòng 2 có N − 1, ... Tổng cộng khoảng N(N+1)/2 lần thử. Với N = 100 là khoảng 5.050 lần ghi để có 100 lần ghi thành công, chưa kể các lần đọc lại. Pessimistic thì 100 request xếp hàng, mỗi request ghi đúng một lần. Ngược lại, khi xung đột hiếm (N ≈ 1), optimistic gần như miễn phí còn pessimistic vẫn trả giá khóa cho mọi request.

**Các công cụ khác:**
- **Advisory lock** (PostgreSQL `pg_advisory_xact_lock(key)`): khóa trên một con số tùy ý do ứng dụng định nghĩa, không gắn với dòng nào. Hữu ích để đảm bảo chỉ một tiến trình chạy một tác vụ (ví dụ cron job chạy trên nhiều instance).
- **Unique constraint:** cách chống trùng đơn giản và chắc chắn nhất. Hai request cùng tạo "đăng ký sự kiện" cho cùng user thì một cái sẽ lỗi unique violation, vì index unique bắt hai lần insert cùng khóa phải tuần tự hóa.
- **Serializable isolation:** database tự phát hiện xung đột và hủy transaction (PostgreSQL dùng SSI). Code đơn giản hơn nhưng phải retry lỗi `40001`, và chi phí cao hơn khi tải lớn.
- **Distributed lock** (Redis, etcd, ZooKeeper): khi tài nguyên nằm ngoài một database. Cẩn thận với kịch bản sau:
  1. Client 1 lấy lock với TTL 10 giây, rồi bị dừng 15 giây (GC pause, VM bị treo).
  2. Lock hết hạn, client 2 lấy được lock và ghi vào storage.
  3. Client 1 tỉnh dậy, vẫn tưởng mình giữ lock, và ghi đè.

  Cách chặn là **fencing token**: mỗi lần cấp lock kèm một số tăng dần (33, 34...). Storage ghi nhớ token lớn nhất đã thấy và từ chối mọi lần ghi mang token nhỏ hơn. Ở bước 3, client 1 mang token 33 trong khi storage đã thấy 34, nên bị từ chối. Điều kiện: storage phải tự kiểm tra token, lock service một mình không làm được việc này.
:::
:::en
Why is optimistic bad under heavy contention? A rough count: N requests edit one row, each round only one wins, and the rest re-read and retry. Round 1 has N attempts, round 2 has N − 1, and so on. That's about N(N+1)/2 attempts in total. With N = 100 that's roughly 5,050 writes to get 100 successful ones, not counting re-reads. With pessimistic locking, 100 requests queue up and each writes exactly once. Conversely, when conflicts are rare (N ≈ 1), optimistic is nearly free while pessimistic still pays for a lock on every request.

**Other tools:**
- **Advisory locks** (PostgreSQL `pg_advisory_xact_lock(key)`): a lock on an arbitrary application-defined number, not tied to any row. Useful to ensure only one process runs a task (e.g. a cron job deployed on many instances).
- **Unique constraints:** the simplest, most reliable way to prevent duplicates. If two requests create the same "event registration" for one user, one fails with a unique violation, because the unique index forces two inserts of the same key to serialize.
- **Serializable isolation:** the database detects conflicts itself and aborts a transaction (PostgreSQL uses SSI). Simpler code, but you must retry `40001` errors, and it costs more under heavy load.
- **Distributed locks** (Redis, etcd, ZooKeeper): when the resource lives outside one database. Beware of this scenario:
  1. Client 1 acquires a lock with a 10-second TTL, then is paused for 15 seconds (GC pause, a frozen VM).
  2. The lock expires; client 2 acquires it and writes to storage.
  3. Client 1 wakes up, still believes it holds the lock, and overwrites.

  The defense is a **fencing token**: every lock grant carries an increasing number (33, 34...). Storage remembers the largest token it has seen and rejects writes carrying a smaller one. At step 3, client 1 carries token 33 while storage has seen 34, so it's rejected. Requirement: the storage itself must check the token; the lock service can't do it alone.
:::

:::vi
## 7. Lỗi hay gặp

- Nghĩ rằng chỉ cần bọc trong transaction là hết race condition.
- `SELECT` thường rồi `UPDATE` với giá trị tính trong code, thay vì atomic update hoặc `FOR UPDATE`.
- Gọi API bên ngoài khi đang giữ khóa, hoặc mở transaction ở đầu request và đóng ở cuối.
- Khóa nhiều dòng theo thứ tự không nhất quán, gây deadlock dưới tải.
- Optimistic locking nhưng không xử lý `rowCount = 0`: xung đột xảy ra mà không ai biết, y như không có version.
- Không retry lỗi deadlock/serialization, để người dùng nhận lỗi 500.
- Dùng distributed lock Redis cho dữ liệu nằm hoàn toàn trong một database, trong khi `FOR UPDATE` hoặc constraint đã đủ và chắc chắn hơn.
:::
:::en
## 7. Common mistakes

- Thinking a transaction alone removes race conditions.
- Plain `SELECT`, then `UPDATE` with a value computed in code, instead of an atomic update or `FOR UPDATE`.
- Calling external APIs while holding a lock, or opening a transaction at the start of the request and closing it at the end.
- Locking several rows in inconsistent order, causing deadlocks under load.
- Optimistic locking without handling `rowCount = 0`: the conflict happens and nobody notices, as if there were no version.
- Not retrying deadlocks/serialization failures, so users get 500 errors.
- Using a Redis distributed lock for data that lives entirely in one database, when `FOR UPDATE` or a constraint is enough and more reliable.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. So sánh optimistic và pessimistic locking. Khi nào dùng cái nào? / Compare optimistic and pessimistic locking. When do you use each?</summary>

:::vi
Pessimistic khóa dòng trước khi làm bằng `SELECT FOR UPDATE`, người khác phải chờ; chắc chắn nhưng giảm đồng thời và có nguy cơ deadlock. Optimistic không khóa, dùng cột version và chỉ ghi nếu version chưa đổi; nếu đổi thì retry hoặc báo xung đột. Tôi chọn optimistic khi xung đột hiếm và khi thao tác kéo dài qua nhiều request như form chỉnh sửa, vì không thể giữ khóa DB giữa các request. Tôi chọn pessimistic khi xung đột thường xuyên trên dòng nóng, vì lúc đó optimistic sẽ retry liên tục. Và nếu viết được thành một câu UPDATE có điều kiện thì tôi dùng atomic update, đơn giản nhất.
:::
:::en
Pessimistic locks the row before working, with `SELECT FOR UPDATE`, and others wait; it's certain but reduces concurrency and risks deadlocks. Optimistic takes no lock, uses a version column and writes only if the version hasn't changed; if it has, retry or report a conflict. I choose optimistic when conflicts are rare and when the operation spans multiple requests, like an edit form, because you can't hold a DB lock between requests. I choose pessimistic when conflicts are frequent on hot rows, since optimistic would keep retrying. And if it fits in one conditional UPDATE, I use an atomic update, the simplest option.
:::

</details>

<details>
<summary>Q2. Thiết kế chức năng giữ chỗ vé cho flash sale 1000 vé, 50.000 người cùng mua. / Design ticket reservation for a flash sale: 1000 tickets, 50,000 concurrent buyers.</summary>

:::vi
Bài toán là tranh chấp cực cao trên một con số tồn kho. Optimistic locking sẽ tệ vì hầu hết request đều xung đột và retry. Tôi dùng atomic update: `UPDATE events SET remaining = remaining - 1 WHERE id = ? AND remaining > 0`, kèm CHECK constraint `remaining >= 0`, và tạo bản ghi reservation có hạn thanh toán trong cùng transaction. Nhưng một dòng nóng vẫn là nút cổ chai vì mọi update phải tuần tự. Nếu cần hơn, có thể giảm tải trước DB: đếm tồn kho trong Redis bằng `DECR` atomic (hoặc Lua script) để từ chối nhanh khi hết vé, đưa người thắng vào hàng đợi để ghi DB; hoặc chia tồn kho thành nhiều dòng (bucket) để giảm tranh chấp. Cuối cùng là một job giải phóng vé hết hạn chưa thanh toán, và rate limit để chặn bot.
:::
:::en
The problem is extreme contention on a single stock number. Optimistic locking would be bad since most requests would conflict and retry. I'd use an atomic update: `UPDATE events SET remaining = remaining - 1 WHERE id = ? AND remaining > 0`, with a CHECK constraint `remaining >= 0`, creating a reservation with a payment deadline in the same transaction. But one hot row is still a bottleneck, since every update is serialized. If more is needed, take load off the DB: count stock in Redis with an atomic `DECR` (or a Lua script) to reject quickly once sold out, and queue the winners for DB writes; or split stock into several rows (buckets) to reduce contention. Finally, a job releases expired unpaid reservations, and rate limiting keeps bots out.
:::

</details>

<details>
<summary>Q3. Deadlock là gì? Bạn xử lý thế nào khi production báo "deadlock detected"? / What's a deadlock? How do you handle "deadlock detected" in production?</summary>

:::vi
Deadlock là hai hoặc nhiều transaction chờ khóa của nhau thành vòng tròn; database phát hiện và hủy một transaction. Trước mắt, đảm bảo code có retry với backoff cho lỗi deadlock để người dùng không thấy lỗi. Sau đó đọc log deadlock của database để xem hai câu lệnh nào và khóa những dòng nào. Nguyên nhân thường gặp là khóa nhiều dòng theo thứ tự khác nhau ở các luồng code khác nhau, transaction quá dài, hoặc thiếu index khiến khóa nhiều dòng hơn cần. Sửa bằng cách khóa theo thứ tự nhất quán, rút ngắn transaction, thêm index.
:::
:::en
A deadlock is two or more transactions waiting on each other's locks in a cycle; the database detects it and aborts one. First, make sure the code retries deadlock errors with backoff so users don't see failures. Then read the database's deadlock log to see which statements and rows were involved. Common causes: different code paths locking rows in different orders, transactions that are too long, or missing indexes causing more rows to be locked than needed. Fix by locking in a consistent order, shortening transactions, adding indexes.
:::

</details>

<details>
<summary>Q4. Đoán kết quả: hai request chạy đồng thời đoạn code sau với balance ban đầu 100. / Predict: two requests run this concurrently, starting balance 100.</summary>

```ts
await db.transaction(async (tx) => {
  const { rows } = await tx.query('SELECT balance FROM wallets WHERE id = 1')
  const newBalance = rows[0].balance + 50
  await tx.query('UPDATE wallets SET balance = $1 WHERE id = 1', [newBalance])
})
```

:::vi
Ở Read Committed (mặc định PostgreSQL), cả hai có thể cùng đọc 100, cùng tính 150, và kết quả cuối là 150 thay vì 200: mất một lần cộng. Transaction thứ hai bị chặn ở UPDATE cho tới khi cái đầu commit, nhưng nó ghi giá trị đã tính sẵn nên vẫn sai. Sửa: `UPDATE wallets SET balance = balance + 50 WHERE id = 1`, hoặc `SELECT ... FOR UPDATE` ở câu đầu. Nếu chạy ở Repeatable Read trong PostgreSQL thì transaction thứ hai sẽ bị lỗi serialization thay vì âm thầm ghi đè, và cần retry.
:::
:::en
At Read Committed (PostgreSQL's default), both can read 100, both compute 150, and the final result is 150 instead of 200: one increment is lost. The second transaction blocks on the UPDATE until the first commits, but it writes a precomputed value, so it's still wrong. Fix: `UPDATE wallets SET balance = balance + 50 WHERE id = 1`, or `SELECT ... FOR UPDATE` in the first statement. Under Repeatable Read in PostgreSQL, the second transaction would fail with a serialization error instead of silently overwriting, and need a retry.
:::

</details>

<details>
<summary>Q5. Cron job chạy trên 5 instance. Làm sao đảm bảo chỉ một instance chạy mỗi lần? / A cron job runs on 5 instances. How do you ensure only one runs at a time?</summary>

:::vi
Nếu đã có PostgreSQL, tôi dùng advisory lock: `SELECT pg_try_advisory_lock(12345)`; instance nào nhận `true` thì chạy, các instance khác bỏ qua. Lock tự nhả khi session kết thúc, nên instance chết giữa chừng cũng không kẹt lock mãi. Lưu ý dùng connection cố định cho cả thời gian chạy, vì advisory lock cấp session gắn với connection, và cẩn thận với PgBouncer ở transaction mode. Cách khác là Redis `SET lock NX EX` với TTL dài hơn thời gian job, hoặc tốt hơn là tách scheduler ra một nơi duy nhất (Kubernetes CronJob) và làm cho job idempotent để chạy trùng cũng không sao.
:::
:::en
If PostgreSQL is already there, I'd use an advisory lock: `SELECT pg_try_advisory_lock(12345)`; whichever instance gets `true` runs, the others skip. The lock is released when the session ends, so an instance dying mid-run doesn't hold it forever. Use one dedicated connection for the whole run, since a session-level advisory lock is tied to the connection, and beware of PgBouncer in transaction mode. Alternatives: Redis `SET lock NX EX` with a TTL longer than the job, or better, move scheduling to a single place (a Kubernetes CronJob) and make the job idempotent so a duplicate run is harmless.
:::

</details>

:::vi
## 9. Tóm tắt

- Lost update đến từ mẫu read-modify-write; transaction ở mức isolation mặc định không tự ngăn được.
- Ưu tiên atomic update có điều kiện và constraint trong DB khi logic cho phép.
- Pessimistic (`FOR UPDATE`) cho xung đột thường xuyên; giữ transaction ngắn, không gọi API ngoài khi giữ khóa.
- Optimistic (version, `ETag`/`If-Match`) cho xung đột hiếm và thao tác xuyên nhiều request.
- `SKIP LOCKED` cho hàng đợi job; advisory lock cho tác vụ chạy một instance.
- Deadlock không tránh hoàn toàn được: khóa theo thứ tự nhất quán và luôn có retry.
:::
:::en
## 9. Summary

- Lost updates come from read-modify-write; a transaction at the default isolation level doesn't prevent them by itself.
- Prefer conditional atomic updates and DB constraints when the logic allows.
- Pessimistic (`FOR UPDATE`) for frequent conflicts; keep transactions short, no external calls while holding locks.
- Optimistic (versions, `ETag`/`If-Match`) for rare conflicts and operations spanning multiple requests.
- `SKIP LOCKED` for job queues; advisory locks for single-instance tasks.
- Deadlocks can't be fully avoided: lock in a consistent order and always retry.
:::
