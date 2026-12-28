---
title_vi: Transaction và ACID
title_en: Transactions and ACID
summary_vi: Chuyển tiền mà trừ tài khoản A xong thì server sập trước khi cộng vào B. Transaction tồn tại để điều đó không bao giờ xảy ra. Bài này mổ xẻ ACID từ bên trong (write-ahead log, phiên bản dòng, undo log, khóa dòng), vòng đời một transaction, cách hai transaction đồng thời va nhau, cách dùng transaction đúng trong Node.js, và các lỗi hay gặp.
summary_en: Money leaves account A, then the server crashes before it reaches B. Transactions exist so this never happens. This article takes ACID apart from the inside (write-ahead log, row versions, undo log, row locks), the lifecycle of a transaction, how two concurrent transactions collide, how to use transactions correctly in Node.js, and common mistakes.
tags: database, transaction, acid, sql, postgresql, mysql, interview
---

:::vi
## 1. Vấn đề: nhiều thao tác phải "cùng sống cùng chết"

Chuyển 100 nghìn từ tài khoản A sang B cần hai câu lệnh:

1. `UPDATE accounts SET balance = balance - 100 WHERE id = 'A'`
2. `UPDATE accounts SET balance = balance + 100 WHERE id = 'B'`

Giữa hai câu lệnh này có rất nhiều thứ có thể hỏng: server ứng dụng crash, mất kết nối mạng tới database, câu thứ hai vi phạm một ràng buộc, hoặc chính máy chủ database mất điện. Nếu bất kỳ chuyện nào xảy ra ngay sau câu thứ nhất, tiền **biến mất**: A bị trừ mà B không được cộng. Tương tự với đặt hàng: tạo đơn xong nhưng chưa kịp trừ kho, hoặc trừ kho xong mà tạo đơn thất bại.

Còn một loại vấn đề thứ hai, khó thấy hơn: **đồng thời**. Hai request cùng chuyển tiền từ A, mỗi request đọc số dư 150, mỗi request thấy "đủ tiền để trừ 100", và cả hai cùng trừ. Không có gì crash cả, nhưng dữ liệu vẫn sai.

**Transaction** (giao dịch) là một nhóm thao tác mà database đảm bảo được thực hiện như **một đơn vị duy nhất**: hoặc **tất cả** thành công (`COMMIT`), hoặc **không có gì** xảy ra (`ROLLBACK`). Không bao giờ có trạng thái "làm được một nửa", và các transaction đang chạy song song được cô lập với nhau ở một mức độ xác định. Bốn đảm bảo đó được gọi tắt là **ACID**. Phần lớn bài này giải thích database **thực sự làm gì** để giữ được từng đảm bảo, vì hiểu cơ chế thì mới biết đảm bảo nào bạn đang có và đảm bảo nào bạn phải tự lo.
:::
:::en
## 1. The problem: several operations must succeed or fail together

Transferring 100 from account A to B takes two statements:

1. `UPDATE accounts SET balance = balance - 100 WHERE id = 'A'`
2. `UPDATE accounts SET balance = balance + 100 WHERE id = 'B'`

A lot can go wrong between them: the application server crashes, the network connection to the database drops, the second statement violates a constraint, or the database machine itself loses power. If any of that happens right after the first statement, the money **vanishes**: A is debited but B is never credited. Same with orders: the order is created but stock isn't decremented, or stock is decremented and order creation fails.

There's a second, less visible kind of problem: **concurrency**. Two requests both transfer money out of A, each reads a balance of 150, each concludes "enough to take 100", and both debit. Nothing crashed, yet the data is wrong.

A **transaction** is a group of operations the database guarantees to execute as **a single unit**: either **all** succeed (`COMMIT`) or **nothing** happens (`ROLLBACK`). There's never a "half done" state, and transactions running in parallel are isolated from each other to a defined degree. Those guarantees are abbreviated **ACID**. Most of this article explains what the database **actually does** to keep each guarantee, because only by understanding the mechanism do you know which guarantees you have and which you must handle yourself.
:::

```sql
BEGIN;                                   -- MySQL also accepts START TRANSACTION
UPDATE accounts SET balance = balance - 100 WHERE id = 'A';
UPDATE accounts SET balance = balance + 100 WHERE id = 'B';
COMMIT;                                  -- both changes become permanent together

-- If anything goes wrong before COMMIT:
ROLLBACK;                                -- every change since BEGIN is undone
```

:::vi
## 2. ACID: bốn đảm bảo, nói ngắn gọn

Trước khi đi vào bên trong, đây là định nghĩa chính xác của từng chữ:

- **A – Atomicity (tính nguyên tử):** tất cả hoặc không gì cả. Nếu bất kỳ thao tác nào thất bại, client yêu cầu `ROLLBACK`, hoặc hệ thống sập giữa chừng, mọi thay đổi của transaction đều bị hủy như chưa từng xảy ra.
- **C – Consistency (tính nhất quán):** transaction đưa database từ một trạng thái hợp lệ sang một trạng thái hợp lệ khác. "Hợp lệ" ở mức database nghĩa là thỏa mọi ràng buộc đã khai báo: `NOT NULL`, `UNIQUE`, `CHECK (balance >= 0)`, foreign key. Database chỉ đảm bảo những ràng buộc **bạn khai báo**. Quy tắc nghiệp vụ như "tổng tiền không đổi sau khi chuyển" là trách nhiệm của code viết transaction đúng. Vì vậy chữ C phụ thuộc vào ứng dụng nhiều hơn ba chữ còn lại: A, I, D là công cụ, C là mục tiêu.
- **I – Isolation (tính cô lập):** các transaction chạy **đồng thời** không được làm hỏng dữ liệu của nhau; lý tưởng là kết quả giống như chúng chạy **lần lượt**. Cô lập hoàn toàn rất tốn kém, nên database cung cấp nhiều **isolation level** với mức đánh đổi khác nhau.
- **D – Durability (tính bền vững):** khi database đã báo `COMMIT` thành công, dữ liệu **không mất** kể cả khi mất điện ngay sau đó.

Bảng dưới tóm tắt cơ chế chính đứng sau mỗi chữ. Các phần 3 đến 6 giải thích từng dòng.
:::
:::en
## 2. ACID: the four guarantees, briefly

Before going inside, here is the precise meaning of each letter:

- **A – Atomicity:** all or nothing. If any operation fails, the client asks for `ROLLBACK`, or the system crashes midway, every change in the transaction is undone as if it never happened.
- **C – Consistency:** a transaction moves the database from one valid state to another. "Valid" at the database level means satisfying every declared constraint: `NOT NULL`, `UNIQUE`, `CHECK (balance >= 0)`, foreign keys. The database only enforces constraints **you declare**. Business rules like "total money is unchanged after a transfer" are the responsibility of code that writes the transaction correctly. So the C depends on the application more than the other three letters: A, I and D are tools, C is the goal.
- **I – Isolation:** **concurrent** transactions must not corrupt each other's data; ideally the result is as if they ran **one after another**. Full isolation is expensive, so databases offer several **isolation levels** with different trade-offs.
- **D – Durability:** once the database reports a successful `COMMIT`, the data **isn't lost** even if power fails right after.

The table below summarizes the main mechanism behind each letter. Sections 3 to 6 explain each row.
:::

| Chữ / Letter | Cơ chế chính / Main mechanism | PostgreSQL | MySQL InnoDB |
|---|---|---|---|
| A | Hủy thay đổi chưa commit / Discard uncommitted changes | Row versions + commit status per transaction id | Undo log |
| C | Kiểm tra ràng buộc / Constraint checks | `CHECK`, `UNIQUE`, FK, triggers | `CHECK` (8.0.16+), `UNIQUE`, FK |
| I | Snapshot + khóa / Snapshots + locks | MVCC snapshots, row locks | MVCC (undo log), row and gap locks |
| D | Ghi log trước, fsync khi commit / Log first, fsync on commit | WAL | Redo log |

:::vi
## 3. Durability bên trong: write-ahead log

Câu hỏi đầu tiên: database ghi dữ liệu xuống đĩa thế nào mà vừa nhanh vừa không mất?

Dữ liệu của một bảng nằm trong các **page** (trang, thường 8KB ở PostgreSQL, 16KB ở InnoDB) trên đĩa. Để sửa một dòng, database đọc page đó vào bộ nhớ đệm (**buffer pool**, PostgreSQL gọi là shared buffers), sửa trong bộ nhớ, và page đó trở thành **dirty page** (đã sửa nhưng chưa ghi xuống đĩa). Nếu mỗi lần commit lại phải ghi ngay mọi dirty page xuống đĩa, sẽ có rất nhiều lần ghi **ngẫu nhiên** vào các vị trí rải rác, rất chậm. Còn nếu không ghi, mất điện là mất dữ liệu.

Giải pháp là **write-ahead log** (WAL ở PostgreSQL, redo log ở InnoDB): một file log chỉ ghi nối tiếp vào cuối. Quy tắc cốt lõi đúng như tên gọi: **mô tả thay đổi phải được ghi vào log, và log phải nằm an toàn trên đĩa, trước khi thay đổi đó được coi là đã commit**. Từng bước khi bạn chạy transaction chuyển tiền:

1. `UPDATE` dòng A: database sửa page chứa A trong buffer pool, đồng thời tạo một **bản ghi WAL** mô tả thay đổi ("ở page X, dòng A có giá trị mới...") và đặt vào WAL buffer trong bộ nhớ. Chưa có gì xuống đĩa.
2. `UPDATE` dòng B: tương tự, thêm một bản ghi WAL nữa.
3. `COMMIT`: database thêm một **bản ghi commit** cho transaction này vào WAL, rồi ghi WAL buffer xuống file log và gọi **`fsync`** để buộc hệ điều hành đẩy dữ liệu từ cache xuống thiết bị lưu trữ thật.
4. Chỉ khi `fsync` trả về, database mới báo cho client "COMMIT thành công".
5. Các dirty page chứa A và B vẫn có thể nằm trong bộ nhớ thêm một lúc. Chúng được ghi xuống file dữ liệu **sau đó**, bởi tiến trình nền và tại các **checkpoint** (điểm mà database đảm bảo mọi thay đổi trước đó đã nằm trong file dữ liệu).

Vì sao nhanh? Vì bước 3 chỉ là **ghi nối tiếp** vào cuối một file, rẻ hơn nhiều so với ghi ngẫu nhiên vào nhiều page. Nhiều transaction commit gần như cùng lúc còn có thể dùng chung một lần `fsync` (**group commit**).

Vì sao không mất? Giả sử mất điện ngay sau bước 4, khi page A và B chưa kịp xuống đĩa. Lúc khởi động lại, database chạy **crash recovery**: đọc WAL từ checkpoint gần nhất và **phát lại (redo)** mọi thay đổi đã ghi trong log lên các page. Thay đổi của transaction đã commit được dựng lại đầy đủ. Còn thay đổi của transaction **chưa có bản ghi commit** sẽ không được coi là đã xảy ra (cách mỗi database xử lý chi tiết khác nhau, xem phần 4).

Một điểm cần biết: một số cấu hình cho phép nới lỏng bước 3 để ghi nhanh hơn, ví dụ `synchronous_commit = off` ở PostgreSQL hay `innodb_flush_log_at_trx_commit` khác 1 ở MySQL. Khi đó database báo commit thành công **trước** khi log chắc chắn nằm trên đĩa; sập máy có thể mất vài commit gần nhất. Đây là đánh đổi có chủ ý, không phải mặc định.
:::
:::en
## 3. Durability inside: the write-ahead log

First question: how does a database write data to disk in a way that's both fast and safe?

A table's data lives in **pages** on disk (typically 8KB in PostgreSQL, 16KB in InnoDB). To change a row, the database reads that page into a memory cache (the **buffer pool**; PostgreSQL calls it shared buffers), modifies it in memory, and the page becomes a **dirty page** (changed but not yet written to disk). If every commit had to write all dirty pages to disk immediately, there would be lots of **random** writes to scattered locations, which is slow. If it didn't write them, a power loss would lose data.

The solution is a **write-ahead log** (WAL in PostgreSQL, the redo log in InnoDB): a log file that is only ever appended to. The core rule is in the name: **a description of the change must be written to the log, and the log must be safely on disk, before the change counts as committed**. Step by step, for the transfer transaction:

1. `UPDATE` row A: the database modifies the page holding A in the buffer pool and also creates a **WAL record** describing the change ("in page X, row A has new value...") in an in-memory WAL buffer. Nothing has reached disk yet.
2. `UPDATE` row B: same again, one more WAL record.
3. `COMMIT`: the database appends a **commit record** for this transaction to the WAL, writes the WAL buffer to the log file, and calls **`fsync`** to force the operating system to push the data from its cache to the actual storage device.
4. Only when `fsync` returns does the database tell the client "COMMIT succeeded".
5. The dirty pages holding A and B may stay in memory for a while. They are written to the data files **later**, by background processes and at **checkpoints** (points where the database guarantees every earlier change is in the data files).

Why is it fast? Because step 3 is just a **sequential append** to the end of one file, much cheaper than random writes to many pages. Several transactions committing at nearly the same time can even share a single `fsync` (**group commit**).

Why is nothing lost? Suppose power fails right after step 4, before pages A and B reached disk. On restart, the database runs **crash recovery**: it reads the WAL from the last checkpoint and **replays (redoes)** every logged change onto the pages. The committed transaction's changes are fully rebuilt. Changes from transactions **with no commit record** are not treated as having happened (how each database handles the details differs, see section 4).

One thing to know: some settings relax step 3 for faster writes, for example `synchronous_commit = off` in PostgreSQL or `innodb_flush_log_at_trx_commit` set to something other than 1 in MySQL. The database then acknowledges the commit **before** the log is certainly on disk; a crash can lose the last few commits. That's a deliberate trade-off, not the default.
:::

:::vi
Sơ đồ dưới đây theo dõi đúng năm bước trên. Để ý mũi tên "ack COMMIT" chỉ xuất hiện sau `fsync` của WAL, còn việc ghi page dữ liệu xảy ra muộn hơn và không nằm trên đường đi của request.
:::
:::en
The diagram below follows exactly those five steps. Notice the "ack COMMIT" arrow only appears after the WAL `fsync`, while writing the data pages happens later and isn't on the request's path.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant DB as DB process
    participant BP as Buffer pool (RAM)
    participant W as WAL file (disk)
    participant D as Data files (disk)
    C->>DB: BEGIN
    C->>DB: UPDATE row A
    DB->>BP: modify page of A (dirty)
    C->>DB: UPDATE row B
    DB->>BP: modify page of B (dirty)
    C->>DB: COMMIT
    DB->>W: append WAL records + commit record
    DB->>W: fsync
    W-->>DB: durable on disk
    DB-->>C: COMMIT ok
    Note over BP,D: later, at checkpoint or by background writer
    BP->>D: write dirty pages
```

:::vi
## 4. Atomicity bên trong: làm sao "hủy" được những gì đã sửa

Ở bước 1 phần trước, page chứa A đã bị sửa trong bộ nhớ. Vậy `ROLLBACK`, hay crash trước khi commit, hủy thay đổi đó bằng cách nào? PostgreSQL và InnoDB chọn hai cách khác nhau, đều đáng biết ở mức ý tưởng.

**PostgreSQL: không sửa tại chỗ, mà tạo phiên bản mới.**
1. Mỗi transaction được cấp một **transaction id** (xid).
2. `UPDATE` không ghi đè dòng cũ. Nó đánh dấu phiên bản cũ "bị xóa bởi xid 501" (trường `xmax`) và chèn một **phiên bản mới** của dòng, ghi "tạo bởi xid 501" (trường `xmin`).
3. PostgreSQL ghi lại trạng thái của từng xid (đang chạy, đã commit, đã hủy) trong một cấu trúc riêng gọi là commit log.
4. Khi một transaction khác đọc bảng, với mỗi phiên bản dòng nó hỏi: "xid tạo ra phiên bản này đã commit chưa, và có nằm trong snapshot của mình không?". Phiên bản do transaction chưa commit hoặc đã hủy tạo ra thì **vô hình**.
5. `ROLLBACK` vì vậy rất rẻ: chỉ cần đánh dấu xid 501 là "đã hủy". Phiên bản mới lập tức vô hình với mọi người, phiên bản cũ vẫn còn nguyên và lại là bản hợp lệ. Sau crash cũng vậy: xid không có bản ghi commit thì coi như đã hủy.
6. Các phiên bản chết (cũ hoặc bị hủy) được dọn dẹp sau bởi **VACUUM** (thường là autovacuum chạy nền).

**InnoDB: sửa tại chỗ, nhưng giữ bản cũ trong undo log.**
1. Trước khi sửa dòng A, InnoDB chép giá trị cũ của A vào **undo log**.
2. Dòng A trong page được sửa thành giá trị mới, kèm con trỏ tới bản cũ trong undo log.
3. `ROLLBACK` đọc undo log và **chép ngược** giá trị cũ vào. Sau crash, InnoDB phát lại redo log rồi dùng undo log để hoàn tác những transaction chưa commit.
4. Undo log còn có công dụng thứ hai: transaction khác cần đọc phiên bản cũ (vì bản mới chưa commit) sẽ lần theo con trỏ vào undo log để dựng lại nó.

Bảng sau theo dõi dòng A ở PostgreSQL qua một transaction bị rollback (số dư ban đầu 500):
:::
:::en
## 4. Atomicity inside: how changes get "undone"

In step 1 of the previous section, the page holding A was already modified in memory. So how does `ROLLBACK`, or a crash before commit, undo that change? PostgreSQL and InnoDB take two different approaches, both worth knowing at the level of the idea.

**PostgreSQL: don't modify in place, create a new version.**
1. Every transaction is assigned a **transaction id** (xid).
2. `UPDATE` doesn't overwrite the old row. It marks the old version "deleted by xid 501" (the `xmax` field) and inserts a **new version** of the row marked "created by xid 501" (the `xmin` field).
3. PostgreSQL records the status of every xid (in progress, committed, aborted) in a separate structure called the commit log.
4. When another transaction reads the table, for each row version it asks: "has the xid that created this version committed, and is it inside my snapshot?". Versions created by uncommitted or aborted transactions are **invisible**.
5. So `ROLLBACK` is very cheap: just mark xid 501 as "aborted". The new version instantly becomes invisible to everyone, and the old version is still intact and valid again. Same after a crash: an xid with no commit record counts as aborted.
6. Dead versions (old or aborted) are cleaned up later by **VACUUM** (usually autovacuum running in the background).

**InnoDB: modify in place, but keep the old value in the undo log.**
1. Before changing row A, InnoDB copies A's old value into the **undo log**.
2. Row A in the page is changed to the new value, with a pointer to the old value in the undo log.
3. `ROLLBACK` reads the undo log and **copies the old value back**. After a crash, InnoDB replays the redo log, then uses the undo log to roll back transactions that hadn't committed.
4. The undo log has a second use: another transaction that needs the old version (because the new one isn't committed) follows the pointer into the undo log to rebuild it.

The table below tracks row A in PostgreSQL through a transaction that gets rolled back (starting balance 500):
:::

| Bước / Step | Lệnh / Command | Phiên bản dòng A / Row A versions | Trạng thái xid 501 / xid 501 status | Transaction khác thấy / Others see |
|---|---|---|---|---|
| 1 | `BEGIN` (xid 501) | v1: 500 (xmin=400 committed) | in progress | 500 |
| 2 | `UPDATE ... - 100` | v1: 500 (xmax=501), v2: 400 (xmin=501) | in progress | 500 (v2 not committed) |
| 3 | `ROLLBACK` | v1: 500 (xmax=501), v2: 400 (xmin=501) | aborted | 500 (v2 invisible forever) |
| 4 | later VACUUM | v1: 500 | | 500 (dead v2 removed) |

:::vi
Một hệ quả quan trọng của cơ chế này: **thay đổi chưa commit không bao giờ lộ ra cho transaction khác** (không có dirty read) ở PostgreSQL, và ở InnoDB với mức mặc định. Bạn có thể thấy chính thay đổi của mình bên trong transaction, nhưng người khác chỉ thấy nó sau khi bạn commit, và thấy **tất cả cùng lúc**: không ai thấy A đã bị trừ mà B chưa được cộng.

Còn với **Consistency**, ràng buộc được kiểm tra ngay khi câu lệnh chạy (hoặc lúc commit nếu bạn khai báo ràng buộc là `DEFERRABLE INITIALLY DEFERRED`, một tính năng của PostgreSQL cho foreign key và unique). Câu lệnh vi phạm ràng buộc sẽ lỗi, và cơ chế atomicity ở trên đảm bảo không có gì của transaction đó còn sót lại.
:::
:::en
An important consequence of this mechanism: **uncommitted changes are never exposed to other transactions** (no dirty reads) in PostgreSQL, and in InnoDB at its default level. You can see your own changes inside your transaction, but others only see them after you commit, and they see **all of them at once**: nobody sees A debited while B isn't yet credited.

As for **Consistency**, constraints are checked as each statement runs (or at commit if you declare the constraint `DEFERRABLE INITIALLY DEFERRED`, a PostgreSQL feature for foreign keys and unique constraints). A statement that violates a constraint fails, and the atomicity mechanism above guarantees nothing from that transaction survives.
:::

:::vi
## 5. Vòng đời của một transaction

Ghép các cơ chế trên lại, một transaction đi qua các trạng thái sau:

1. **Active:** sau `BEGIN`, các câu lệnh đang được chạy. Thay đổi tồn tại dưới dạng phiên bản mới hoặc bản ghi undo, chỉ chính transaction thấy.
2. **Failed:** một câu lệnh lỗi (vi phạm ràng buộc, deadlock, lỗi cú pháp). Ở **PostgreSQL**, transaction chuyển hẳn sang trạng thái bị hủy: mọi câu lệnh tiếp theo đều bị từ chối với lỗi "current transaction is aborted" cho tới khi bạn gửi `ROLLBACK`. Ở **MySQL**, chỉ câu lệnh lỗi bị hủy, transaction vẫn active; code phải tự quyết định rollback hay tiếp tục (riêng deadlock thì InnoDB tự rollback cả transaction).
3. **Committing:** client gửi `COMMIT`, database ghi bản ghi commit vào WAL và `fsync`.
4. **Committed:** `fsync` xong, trạng thái được đánh dấu đã commit, khóa được nhả, thay đổi hiện ra cho transaction mới. Từ đây không thể hoàn tác.
5. **Aborted:** sau `ROLLBACK` hoặc khi database tự hủy (deadlock, mất kết nối giữa chừng). Thay đổi bị bỏ, khóa được nhả.

Hai chi tiết thực tế đi kèm:
- **Autocommit:** mặc định PostgreSQL và MySQL coi **mỗi câu lệnh riêng lẻ** là một transaction và commit ngay. Một câu `UPDATE` ảnh hưởng 1000 dòng vẫn nguyên tử: hoặc cả 1000 dòng đổi, hoặc không dòng nào. Chỉ cần `BEGIN` tường minh khi **nhiều câu lệnh** phải đi cùng nhau.
- **Mất kết nối giữa chừng:** nếu client chết khi transaction đang active, database phát hiện kết nối đóng và tự rollback. Nhưng nếu kết nối mất **sau khi gửi `COMMIT`** mà chưa nhận phản hồi, client **không biết** commit đã thành công hay chưa. Đây là lý do các thao tác quan trọng nên được thiết kế để chạy lại an toàn (idempotent).
:::
:::en
## 5. The lifecycle of a transaction

Putting the mechanisms together, a transaction goes through these states:

1. **Active:** after `BEGIN`, statements are being executed. Changes exist as new row versions or undo records, visible only to this transaction.
2. **Failed:** a statement errors (constraint violation, deadlock, syntax error). In **PostgreSQL**, the whole transaction becomes aborted: every following statement is rejected with "current transaction is aborted" until you send `ROLLBACK`. In **MySQL**, only the failing statement is undone and the transaction stays active; your code must decide whether to roll back or continue (deadlocks are the exception: InnoDB rolls back the whole transaction).
3. **Committing:** the client sends `COMMIT`; the database writes the commit record to the WAL and `fsync`s.
4. **Committed:** `fsync` done, the status is marked committed, locks are released, and the changes become visible to new transactions. From here it can't be undone.
5. **Aborted:** after `ROLLBACK`, or when the database aborts it itself (deadlock, connection lost midway). Changes are discarded and locks released.

Two practical details go with this:
- **Autocommit:** by default PostgreSQL and MySQL treat **each individual statement** as its own transaction and commit immediately. An `UPDATE` touching 1000 rows is still atomic: all 1000 change or none do. You only need an explicit `BEGIN` when **several statements** must go together.
- **Connection lost midway:** if the client dies while the transaction is active, the database notices the closed connection and rolls back. But if the connection drops **after sending `COMMIT`** and before the reply arrives, the client **doesn't know** whether the commit succeeded. That's why important operations should be designed to be safely retryable (idempotent).
:::

```mermaid
stateDiagram-v2
    [*] --> Active: BEGIN
    Active --> Active: statement ok
    Active --> Failed: statement error
    Failed --> Aborted: ROLLBACK
    Active --> Aborted: ROLLBACK or connection lost
    Active --> Committing: COMMIT
    Committing --> Committed: commit record fsynced
    Committing --> Aborted: deferred constraint fails
    Committed --> [*]
    Aborted --> [*]
```

:::vi
Ngoài ra còn **savepoint**: điểm đánh dấu bên trong transaction, `ROLLBACK TO SAVEPOINT x` hoàn tác phần việc sau điểm đó mà không hủy cả transaction (ở PostgreSQL, nó cũng đưa transaction từ trạng thái Failed về Active). Nhiều ORM dùng savepoint để giả lập "transaction lồng nhau". Hai khác biệt theo database cần nhớ: PostgreSQL cho phép `CREATE`/`ALTER TABLE` bên trong transaction và rollback được, còn MySQL **commit ngầm** khi gặp hầu hết câu lệnh DDL; và trong MySQL chỉ engine InnoDB hỗ trợ transaction, engine cũ MyISAM thì không.
:::
:::en
There are also **savepoints**: markers inside a transaction; `ROLLBACK TO SAVEPOINT x` undoes the work after that point without aborting the whole transaction (in PostgreSQL it also brings a Failed transaction back to Active). Many ORMs use savepoints to emulate "nested transactions". Two per-database differences to remember: PostgreSQL allows `CREATE`/`ALTER TABLE` inside a transaction and can roll them back, while MySQL performs an **implicit commit** on most DDL statements; and in MySQL only the InnoDB engine supports transactions, the old MyISAM engine does not.
:::

```sql
BEGIN;
INSERT INTO orders (id, user_id) VALUES (1, 42);
SAVEPOINT before_coupon;
UPDATE coupons SET used = true WHERE code = 'SALE';   -- suppose this fails
ROLLBACK TO SAVEPOINT before_coupon;                  -- undo only the coupon part
COMMIT;                                               -- the order is still saved
```

:::vi
## 6. Isolation bên trong: snapshot, khóa dòng và các hiện tượng bất thường

Khi nhiều transaction chạy cùng lúc, database phải trả lời hai câu hỏi: **mỗi transaction được thấy phiên bản nào của dữ liệu**, và **chuyện gì xảy ra khi hai transaction cùng sửa một dòng**.

**Đọc: snapshot (MVCC).** Nhờ các phiên bản dòng ở phần 4, database cho mỗi transaction (hoặc mỗi câu lệnh) một **snapshot**: danh sách transaction nào đã commit tại thời điểm đó. Người đọc chỉ thấy các phiên bản thuộc snapshot của mình. Kết quả: **người đọc không chặn người ghi, người ghi không chặn người đọc**. Cơ chế này gọi là MVCC (multi-version concurrency control). Snapshot lấy khi nào phụ thuộc isolation level:
- **Read Committed** (mặc định PostgreSQL): mỗi **câu lệnh** lấy snapshot mới. Hai câu `SELECT` trong cùng transaction có thể thấy dữ liệu khác nhau nếu ở giữa có ai đó commit.
- **Repeatable Read** (mặc định MySQL InnoDB): snapshot lấy một lần (ở câu lệnh đọc đầu tiên) và dùng cho cả transaction.

**Ghi: khóa dòng.** Snapshot không đủ cho việc ghi: hai transaction không thể cùng tạo phiên bản mới cho một dòng. Vì vậy `UPDATE`/`DELETE` lấy **khóa ghi trên dòng** (row lock) và giữ nó **tới khi commit hoặc rollback**. Transaction thứ hai muốn sửa cùng dòng phải **chờ**. Khi transaction đầu commit, ở Read Committed, PostgreSQL cho transaction đang chờ **đọc lại phiên bản mới nhất của dòng và kiểm tra lại điều kiện `WHERE`** trước khi sửa. Đây chính là lý do câu `UPDATE ... WHERE stock >= 1` an toàn còn mẫu "SELECT rồi UPDATE" thì không.

Các hiện tượng bất thường mà isolation level quyết định có cho phép hay không:
- **Dirty read:** đọc dữ liệu transaction khác **chưa commit**. PostgreSQL không bao giờ cho phép, kể cả khi bạn chọn Read Uncommitted (nó xử lý như Read Committed).
- **Non-repeatable read:** đọc cùng một dòng hai lần, ra hai giá trị khác nhau vì ai đó vừa sửa và commit.
- **Phantom read:** chạy lại cùng một query có điều kiện, xuất hiện thêm hoặc mất bớt dòng.
- **Lost update:** hai transaction cùng đọc giá trị cũ, cùng tính toán trong code, cùng ghi; thay đổi của một bên bị ghi đè mất.

Chuẩn SQL định nghĩa bốn mức từ lỏng đến chặt: **Read Uncommitted**, **Read Committed**, **Repeatable Read**, **Serializable**. Mức càng chặt càng ít hiện tượng, nhưng càng nhiều chờ khóa hoặc nhiều transaction bị hủy với lỗi serialization và phải thử lại. Chi tiết từng mức và cách chọn có trong bài [Isolation level và locking](#/backend/middle/isolation-levels).
:::
:::en
## 6. Isolation inside: snapshots, row locks and anomalies

When many transactions run at once, the database must answer two questions: **which version of the data does each transaction see**, and **what happens when two transactions modify the same row**.

**Reads: snapshots (MVCC).** Thanks to the row versions from section 4, the database gives each transaction (or each statement) a **snapshot**: the list of transactions that had committed at that moment. A reader only sees versions belonging to its snapshot. The result: **readers don't block writers and writers don't block readers**. This is called MVCC (multi-version concurrency control). When the snapshot is taken depends on the isolation level:
- **Read Committed** (PostgreSQL's default): every **statement** takes a fresh snapshot. Two `SELECT`s in the same transaction can see different data if someone commits in between.
- **Repeatable Read** (MySQL InnoDB's default): the snapshot is taken once (at the first read) and used for the whole transaction.

**Writes: row locks.** Snapshots aren't enough for writes: two transactions can't both create a new version of the same row. So `UPDATE`/`DELETE` take a **write lock on the row** and hold it **until commit or rollback**. A second transaction wanting to modify the same row must **wait**. When the first commits, at Read Committed, PostgreSQL lets the waiting transaction **re-read the latest version of the row and re-check the `WHERE` condition** before modifying it. That's exactly why `UPDATE ... WHERE stock >= 1` is safe while the "SELECT then UPDATE" pattern isn't.

The anomalies whose presence the isolation level decides:
- **Dirty read:** reading data another transaction **hasn't committed**. PostgreSQL never allows it, even if you choose Read Uncommitted (it treats it as Read Committed).
- **Non-repeatable read:** reading the same row twice and getting two values because someone modified and committed it in between.
- **Phantom read:** rerunning the same filtered query and seeing extra or missing rows.
- **Lost update:** two transactions read the old value, compute in code, and write; one side's change is overwritten and lost.

The SQL standard defines four levels from loose to strict: **Read Uncommitted**, **Read Committed**, **Repeatable Read**, **Serializable**. Stricter levels allow fewer anomalies but bring more lock waits or more transactions aborted with serialization errors that must be retried. Details of each level and how to choose are in [Isolation levels and locking](#/backend/middle/isolation-levels).
:::

:::vi
## 7. Hai transaction va nhau: đi qua từng bước

Đây là kịch bản mà ở cấp junior bạn **chắc chắn** sẽ gặp: kho còn 1 sản phẩm, hai request mua cùng lúc. Mỗi request chạy đoạn code "kiểm tra rồi trừ" bên trong một transaction ở Read Committed:

```
T1: BEGIN; SELECT stock ...; (check) UPDATE stock = stock - 1; INSERT order; COMMIT
T2: BEGIN; SELECT stock ...; (check) UPDATE stock = stock - 1; INSERT order; COMMIT
```

Diễn biến theo thời gian:
:::
:::en
## 7. Two transactions collide: step by step

Here's the scenario you **will** meet as a junior: one item left in stock, two requests buy at the same moment. Each runs "check, then decrement" code inside a transaction at Read Committed:

```
T1: BEGIN; SELECT stock ...; (check) UPDATE stock = stock - 1; INSERT order; COMMIT
T2: BEGIN; SELECT stock ...; (check) UPDATE stock = stock - 1; INSERT order; COMMIT
```

The timeline:
:::

| t | T1 | T2 | `stock` đã commit / committed `stock` | Ghi chú / Note |
|---|---|---|---|---|
| 1 | `SELECT stock` → 1 | | 1 | |
| 2 | | `SELECT stock` → 1 | 1 | T1 hasn't written, T2 sees 1 too |
| 3 | check 1 ≥ 1 ✅ | check 1 ≥ 1 ✅ | 1 | both pass the check in app code |
| 4 | `UPDATE stock = stock - 1` (locks row) | | 1 | T1's new version = 0, uncommitted |
| 5 | | `UPDATE stock = stock - 1` ⏳ waits | 1 | blocked by T1's row lock |
| 6 | `INSERT order`, `COMMIT` | | 0 | lock released |
| 7 | | re-reads row: 0, sets -1 | 0 | WHERE has no stock condition, so it applies |
| 8 | | `INSERT order`, `COMMIT` | -1 ❌ | two orders, one item |

:::vi
Điểm mấu chốt ở bước 3: **quyết định được đưa ra trong code ứng dụng, dựa trên một giá trị đã cũ**. Database không biết `UPDATE` ở bước 7 phụ thuộc vào kết quả `SELECT` ở bước 2. Khóa dòng có tồn tại (bước 5 phải chờ), nhưng nó chỉ đảm bảo hai lần trừ không ghi đè nhau, không đảm bảo điều kiện "còn hàng" vẫn đúng. Nếu có `CHECK (stock >= 0)`, bước 7 sẽ lỗi và T2 rollback: ràng buộc là lưới an toàn cuối cùng, rất nên có.

Ba cách sửa, theo thứ tự nên nghĩ tới:

1. **Gộp kiểm tra vào câu ghi** (atomic conditional update): `UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock >= 1`. Ở bước 7, T2 đọc lại dòng mới nhất (stock = 0), điều kiện `stock >= 1` sai, nên **không dòng nào bị sửa** và `rowCount = 0`. Code thấy 0 dòng thì báo hết hàng. Không cần khóa thêm, một câu lệnh, rẻ nhất.
2. **Khóa dòng khi đọc** (pessimistic): `SELECT stock FROM products WHERE id = 7 FOR UPDATE`. T2 phải chờ ngay ở bước 2, và khi T1 commit xong, T2 đọc được stock = 0 rồi mới kiểm tra. Dùng khi logic kiểm tra quá phức tạp để nhét vào một câu `UPDATE`.
3. **Optimistic locking**: thêm cột `version`, ghi bằng `UPDATE ... SET version = version + 1 WHERE id = 7 AND version = <giá trị đã đọc>`. Nếu ai đó đã sửa trước, 0 dòng bị ảnh hưởng, ứng dụng đọc lại và thử lại. Hợp với xung đột hiếm. Xem [Ghi đồng thời: optimistic và pessimistic locking](#/backend/middle/concurrency-control).

Sơ đồ dưới so sánh cách 1 với kịch bản lỗi ở trên.
:::
:::en
The crux is step 3: **the decision is made in application code, based on a stale value**. The database doesn't know that the `UPDATE` in step 7 depends on the result of the `SELECT` in step 2. The row lock does exist (step 5 has to wait), but it only guarantees the two decrements don't overwrite each other, not that the "in stock" condition still holds. With a `CHECK (stock >= 0)`, step 7 would fail and T2 would roll back: constraints are the last safety net and well worth having.

Three fixes, in the order you should consider them:

1. **Fold the check into the write** (atomic conditional update): `UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock >= 1`. At step 7, T2 re-reads the latest row (stock = 0), the condition `stock >= 1` is false, so **no row is modified** and `rowCount = 0`. Code that sees 0 rows reports out of stock. No extra locks, one statement, cheapest.
2. **Lock the row when reading** (pessimistic): `SELECT stock FROM products WHERE id = 7 FOR UPDATE`. T2 waits right at step 2, and once T1 commits, T2 reads stock = 0 and only then checks. Use it when the check is too complex for a single `UPDATE`.
3. **Optimistic locking**: add a `version` column and write with `UPDATE ... SET version = version + 1 WHERE id = 7 AND version = <value read>`. If someone changed it first, 0 rows are affected and the application re-reads and retries. Suits rare conflicts. See [Concurrent writes: optimistic and pessimistic locking](#/backend/middle/concurrency-control).

The diagram below shows fix 1 in the same race.
:::

```mermaid
sequenceDiagram
    participant T1 as Transaction 1
    participant DB as products row (stock 1)
    participant T2 as Transaction 2
    T1->>DB: UPDATE stock - 1 WHERE stock >= 1
    DB-->>T1: 1 row, row locked, new version 0
    T2->>DB: UPDATE stock - 1 WHERE stock >= 1
    Note over T2,DB: waits for T1's row lock
    T1->>DB: INSERT order, COMMIT
    DB-->>T2: lock released, re-check WHERE on latest version
    DB-->>T2: stock is 0, 0 rows updated
    T2->>T2: rowCount 0, ROLLBACK, return out of stock
```

:::vi
**Deadlock.** Khóa dòng giữ tới lúc commit sinh ra một vấn đề nữa. T1 khóa dòng A rồi muốn khóa B; T2 đã khóa B và muốn khóa A. Cả hai chờ nhau mãi. Database có bộ phát hiện deadlock: nó nhận ra vòng chờ, **chọn hủy một transaction** (trả lỗi deadlock cho client đó) để bên kia đi tiếp. Cách giảm deadlock: luôn khóa các dòng **theo cùng một thứ tự** (ví dụ chuyển tiền thì luôn cập nhật tài khoản có id nhỏ hơn trước), giữ transaction ngắn, và **retry** khi gặp lỗi deadlock vì đó là hành vi bình thường, không phải bug.
:::
:::en
**Deadlocks.** Row locks held until commit create one more problem. T1 locks row A and then wants B; T2 already locked B and wants A. They wait for each other forever. Databases have a deadlock detector: it notices the wait cycle and **picks one transaction to abort** (returning a deadlock error to that client) so the other can continue. To reduce deadlocks: always lock rows **in the same order** (for transfers, always update the account with the smaller id first), keep transactions short, and **retry** on deadlock errors, since they're normal behavior, not bugs.
:::

```sql
-- Pessimistic: lock the row until COMMIT; a concurrent transaction waits at the SELECT
BEGIN;
SELECT stock FROM products WHERE id = 7 FOR UPDATE;
-- application checks stock >= qty
UPDATE products SET stock = stock - 1 WHERE id = 7;
COMMIT;

-- Avoid deadlocks in transfers: lock both rows in a fixed order (smaller id first)
BEGIN;
SELECT id FROM accounts WHERE id IN ('A', 'B') ORDER BY id FOR UPDATE;
UPDATE accounts SET balance = balance - 100 WHERE id = 'A';
UPDATE accounts SET balance = balance + 100 WHERE id = 'B';
COMMIT;

-- Change the level for one transaction (PostgreSQL syntax; MySQL: SET TRANSACTION ... before START TRANSACTION)
BEGIN ISOLATION LEVEL SERIALIZABLE;
-- ... may fail with a serialization error: the application must retry
COMMIT;
```

:::vi
## 8. Ví dụ code: transaction trong Node.js và connection pool

Transaction **gắn với một connection**. Trạng thái "đang trong transaction xid 501" nằm ở tiến trình database phục vụ connection đó. Từ đây suy ra quy tắc quan trọng nhất khi dùng connection pool (`pg.Pool`): mọi câu lệnh của một transaction phải chạy trên **cùng một connection**.

Chuyện gì xảy ra nếu viết sai, `pool.query('BEGIN')` rồi `pool.query('UPDATE ...')`?
1. `pool.query('BEGIN')` mượn connection số 1, chạy `BEGIN`, rồi **trả connection 1 về pool** với một transaction đang mở trên nó.
2. `pool.query('UPDATE A')` có thể mượn connection số 2, nơi không có transaction nào, nên câu lệnh chạy ở chế độ autocommit và commit ngay.
3. `pool.query('COMMIT')` có thể rơi vào connection số 3: database cảnh báo "không có transaction nào đang chạy".
4. Tệ hơn, connection 1 vẫn treo transaction mở. Request tiếp theo mượn connection 1 sẽ vô tình chạy **bên trong** transaction đó.

Cách đúng: lấy một client riêng bằng `pool.connect()`, chạy mọi thứ trên client đó, và luôn trả lại bằng `release()` trong `finally`. Quên `release()` thì connection không bao giờ quay về pool; sau vài chục lỗi như vậy pool cạn và **mọi** request treo chờ connection.
:::
:::en
## 8. Code: transactions in Node.js with a connection pool

A transaction is **bound to one connection**. The state "inside transaction xid 501" lives in the database process serving that connection. From that follows the most important rule when using a connection pool (`pg.Pool`): every statement in a transaction must run on **the same connection**.

What happens if you get it wrong, with `pool.query('BEGIN')` followed by `pool.query('UPDATE ...')`?
1. `pool.query('BEGIN')` borrows connection 1, runs `BEGIN`, then **returns connection 1 to the pool** with a transaction open on it.
2. `pool.query('UPDATE A')` may borrow connection 2, which has no transaction, so the statement runs in autocommit mode and commits immediately.
3. `pool.query('COMMIT')` may land on connection 3: the database warns "there is no transaction in progress".
4. Worse, connection 1 still has an open transaction. The next request that borrows connection 1 accidentally runs **inside** that transaction.

The right way: check out a dedicated client with `pool.connect()`, run everything on it, and always return it with `release()` in `finally`. Forget `release()` and the connection never goes back to the pool; after a few dozen such errors the pool is exhausted and **every** request hangs waiting for a connection.
:::

```mermaid
flowchart LR
    subgraph Wrong["pool.query for each statement"]
        W1["BEGIN"] --> C1["connection 1 (left with open tx)"]
        W2["UPDATE A"] --> C2["connection 2 (autocommit)"]
        W3["COMMIT"] --> C3["connection 3 (no tx)"]
    end
    subgraph Right["pool.connect then client.query"]
        R1["BEGIN, UPDATE A, UPDATE B, COMMIT"] --> C4["one dedicated connection"]
        C4 --> REL["release() in finally"]
    end
```

```ts
import { Pool, PoolClient } from 'pg'
const pool = new Pool()

// Reusable helper: run `fn` inside a transaction on one dedicated connection
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release() // always return the connection to the pool
  }
}

// Place an order: create order + decrement stock, atomically
export async function placeOrder(userId: number, productId: number, qty: number) {
  const order = await withTransaction(async (tx) => {
    // Atomic conditional update: checks and decrements stock in ONE statement,
    // so two concurrent orders can't both take the last item
    const stock = await tx.query(
      'UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING price',
      [qty, productId],
    )
    if (stock.rowCount === 0) throw new ConflictError('INSUFFICIENT_STOCK', 'Not enough stock')

    const { rows } = await tx.query(
      'INSERT INTO orders (user_id, product_id, quantity, total) VALUES ($1, $2, $3, $4) RETURNING *',
      [userId, productId, qty, stock.rows[0].price * qty],
    )
    return rows[0]
  })
  // Side effects AFTER commit, outside the transaction (or via an outbox table)
  await sendOrderConfirmation(order)
  return order
}
```

```ts
// Retry on deadlock (40P01) or serialization failure (40001) in PostgreSQL
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn()
    } catch (err: any) {
      const retryable = err.code === '40P01' || err.code === '40001'
      if (!retryable || i >= attempts) throw err
      await new Promise((r) => setTimeout(r, 20 * i)) // small backoff before retrying the whole transaction
    }
  }
}

// Prisma: interactive transaction — use `tx`, not `prisma`, inside the callback
await prisma.$transaction(async (tx) => {
  const a = await tx.account.update({ where: { id: 'A' }, data: { balance: { decrement: 100 } } })
  if (a.balance < 0) throw new Error('insufficient funds') // throwing inside the callback rolls everything back
  await tx.account.update({ where: { id: 'B' }, data: { balance: { increment: 100 } } })
})
```

:::vi
Lưu ý khi retry: phải chạy lại **cả transaction từ đầu** (gọi lại `withTransaction`), không phải chỉ câu lệnh vừa lỗi, vì transaction cũ đã bị hủy và mọi thay đổi của nó đã mất.
:::
:::en
A note on retrying: you must rerun **the whole transaction from the start** (call `withTransaction` again), not just the failing statement, because the old transaction was aborted and all its changes are gone.
:::

:::vi
## 9. Thực tế: dùng transaction cho đúng

Mỗi lời khuyên dưới đây đều suy ra từ cơ chế ở các phần trước:

- **Giữ transaction ngắn.** Khóa dòng giữ tới lúc commit (phần 6), nên transaction càng dài thì các request khác chờ càng lâu và connection bị chiếm càng lâu. Ở PostgreSQL, transaction mở lâu còn ngăn VACUUM dọn các phiên bản dòng chết (phần 4), làm bảng phình to. Chuẩn bị dữ liệu, validate, tính toán **trước** `BEGIN`.
- **Không gọi dịch vụ bên ngoài trong transaction:** API thanh toán, email, upload file. Chúng có thể chậm vài giây (giữ khóa lâu), và **không rollback được**: transaction rollback nhưng email đã gửi, thẻ đã bị trừ. Làm các việc đó sau khi commit, hoặc dùng mẫu **outbox**: trong transaction chỉ ghi một dòng "sự kiện cần gửi" vào bảng outbox, worker riêng đọc và gửi (xem [Giao dịch phân tán: saga, outbox](#/backend/senior/distributed-transactions)).
- **Không giữ transaction mở trong lúc chờ người dùng** hay chờ bất kỳ thứ gì không kiểm soát được thời gian.
- **Đặt ranh giới transaction ở lớp service**, nơi biết một nghiệp vụ gồm những bước nào; repository nhận transaction (client) được truyền vào. Xem [Kiến trúc phân lớp và dependency injection](#/backend/junior/layered-architecture).
- **Khai báo ràng buộc trong database** (`CHECK`, `UNIQUE`, FK). Đó là lưới an toàn hoạt động kể cả khi code có race condition.
- **Sẵn sàng retry** khi gặp deadlock hoặc lỗi serialization.
- **Transaction chỉ trong phạm vi một database.** Ghi vào PostgreSQL và Redis, hay gọi hai service, không gói được trong một transaction ACID; cần saga hoặc outbox.
:::
:::en
## 9. In practice: using transactions correctly

Every piece of advice below follows from the mechanisms in earlier sections:

- **Keep transactions short.** Row locks are held until commit (section 6), so the longer the transaction, the longer other requests wait and the longer a connection is tied up. In PostgreSQL, a long-open transaction also stops VACUUM from cleaning dead row versions (section 4), bloating tables. Prepare data, validate and compute **before** `BEGIN`.
- **Don't call external services inside a transaction:** payment APIs, email, file uploads. They can take seconds (holding locks), and they **can't be rolled back**: the transaction rolls back but the email is sent and the card is charged. Do them after commit, or use the **outbox** pattern: inside the transaction, only write an "event to send" row into an outbox table, and a separate worker reads and sends it (see [Distributed transactions: saga, outbox](#/backend/senior/distributed-transactions)).
- **Never hold a transaction open while waiting for a user**, or for anything whose duration you don't control.
- **Define transaction boundaries in the service layer**, which knows what steps make up a business operation; repositories receive the transaction (client) as a parameter. See [Layered architecture and dependency injection](#/backend/junior/layered-architecture).
- **Declare constraints in the database** (`CHECK`, `UNIQUE`, FKs). They're a safety net that works even when the code has a race.
- **Be ready to retry** on deadlocks or serialization failures.
- **A transaction covers one database only.** Writing to PostgreSQL and Redis, or calling two services, can't be wrapped in one ACID transaction; that needs sagas or an outbox.
:::

:::vi
## 10. Lỗi hay gặp

- Gọi `pool.query('BEGIN')` rồi các lệnh khác qua `pool.query`, mỗi lệnh chạy một connection khác (phần 8).
- Quên `ROLLBACK` khi lỗi hoặc quên `release()` connection, dẫn tới **cạn connection pool** và toàn bộ API treo.
- Trong Prisma interactive transaction, dùng `prisma.xxx` thay vì `tx.xxx` bên trong callback, nên thao tác đó chạy trên connection khác, nằm ngoài transaction.
- Gọi API thanh toán hay gửi email bên trong transaction.
- Nghĩ rằng bọc trong transaction là hết race condition, rồi vẫn dùng mẫu "SELECT kiểm tra rồi UPDATE" mà không khóa (phần 7).
- Transaction kéo dài nhiều giây vì xử lý nặng hoặc vòng lặp lớn bên trong.
- Bắt lỗi bên trong transaction rồi nuốt mất, khiến code vẫn `COMMIT` một trạng thái sai (hoặc ở PostgreSQL, mọi lệnh sau đó đều lỗi "current transaction is aborted").
- Retry chỉ câu lệnh lỗi thay vì cả transaction sau deadlock.
- Dùng MyISAM trong MySQL rồi ngạc nhiên vì `ROLLBACK` không có tác dụng.
:::
:::en
## 10. Common mistakes

- Calling `pool.query('BEGIN')` then other statements via `pool.query`, each on a different connection (section 8).
- Forgetting `ROLLBACK` on error or forgetting to `release()` the connection, leading to **pool exhaustion** and the whole API hanging.
- In a Prisma interactive transaction, using `prisma.xxx` instead of `tx.xxx` inside the callback, so that operation runs on another connection, outside the transaction.
- Calling a payment API or sending email inside the transaction.
- Thinking a transaction removes all race conditions, while still using "SELECT to check, then UPDATE" without locking (section 7).
- Transactions lasting seconds because of heavy processing or big loops inside.
- Catching an error inside the transaction and swallowing it, so the code still `COMMIT`s a wrong state (or in PostgreSQL, every later statement fails with "current transaction is aborted").
- Retrying only the failing statement instead of the whole transaction after a deadlock.
- Using MyISAM in MySQL and being surprised that `ROLLBACK` does nothing.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. ACID là gì? Giải thích từng chữ. / What is ACID? Explain each letter.</summary>

:::vi
Atomicity: transaction là tất cả hoặc không gì cả; lỗi giữa chừng hay crash thì mọi thay đổi bị hủy. Consistency: transaction đưa database từ trạng thái hợp lệ sang trạng thái hợp lệ, thỏa mọi ràng buộc đã khai báo như unique, foreign key, check; quy tắc nghiệp vụ thì do code đảm bảo. Isolation: các transaction đồng thời không làm hỏng dữ liệu của nhau, mức độ do isolation level quyết định. Durability: đã commit thì không mất, kể cả mất điện. Ví dụ dễ nhớ là chuyển tiền giữa hai tài khoản: không được có lúc A đã trừ mà B chưa cộng, dù là do crash hay do người khác đọc xen giữa.
:::
:::en
Atomicity: a transaction is all or nothing; an error or crash midway undoes every change. Consistency: a transaction moves the database from one valid state to another, satisfying declared constraints like unique, foreign keys and checks; business rules are up to the code. Isolation: concurrent transactions don't corrupt each other, to a degree set by the isolation level. Durability: once committed, data survives even a power loss. The easy example is a transfer between two accounts: there must never be a moment where A is debited but B isn't credited, whether because of a crash or someone reading in between.
:::

</details>

<details>
<summary>Q2. Database làm thế nào để commit xong mà mất điện vẫn không mất dữ liệu? / How does a database keep committed data safe through a power loss?</summary>

:::vi
Nhờ write-ahead log. Khi sửa dữ liệu, database sửa page trong bộ nhớ và đồng thời ghi một bản ghi mô tả thay đổi vào log. Khi commit, nó thêm bản ghi commit vào log, ghi log xuống đĩa và gọi `fsync`, chỉ khi `fsync` xong mới báo commit thành công cho client. Page dữ liệu thật được ghi xuống đĩa sau, ở checkpoint. Nếu mất điện, lúc khởi động lại database đọc log từ checkpoint gần nhất và phát lại các thay đổi, nên mọi transaction đã commit được dựng lại; transaction không có bản ghi commit thì bị bỏ. Ghi log nhanh vì chỉ là ghi nối tiếp vào cuối file. Một số cấu hình như `synchronous_commit = off` nới lỏng bước `fsync` để nhanh hơn, đổi lại có thể mất vài commit cuối khi sập.
:::
:::en
Through the write-ahead log. When modifying data, the database changes the page in memory and also writes a record describing the change to the log. On commit, it appends a commit record, writes the log to disk and calls `fsync`, and only after `fsync` returns does it tell the client the commit succeeded. The actual data pages are written to disk later, at checkpoints. After a power loss, on restart the database reads the log from the last checkpoint and replays the changes, so every committed transaction is rebuilt; transactions with no commit record are discarded. Logging is fast because it's a sequential append to the end of a file. Some settings like `synchronous_commit = off` relax the `fsync` step for speed, at the cost of possibly losing the last few commits in a crash.
:::

</details>

<details>
<summary>Q3. Đoán xem: hai request mua sản phẩm cuối cùng cùng lúc, mỗi request chạy trong transaction như sau. Có bán quá số lượng không? / Predict: two requests buy the last item at once, each in this transaction. Can it oversell?</summary>

```ts
await withTransaction(async (tx) => {
  const { rows } = await tx.query('SELECT stock FROM products WHERE id = 7')
  if (rows[0].stock < 1) throw new Error('sold out')
  await tx.query('UPDATE products SET stock = stock - 1 WHERE id = 7')
  await tx.query('INSERT INTO orders (product_id) VALUES (7)')
})
```

:::vi
Có thể bán quá. Ở mức mặc định Read Committed của PostgreSQL, cả hai transaction chạy SELECT và cùng thấy `stock = 1` vì chưa bên nào commit. Cả hai vượt qua bước kiểm tra trong code. Khi UPDATE, transaction thứ hai phải chờ khóa dòng của transaction đầu, nhưng sau khi transaction đầu commit, nó vẫn trừ tiếp vì câu UPDATE không có điều kiện về stock, kết quả là stock âm và hai đơn hàng. Transaction đảm bảo nguyên tử, nhưng không tự chống race kiểu check-then-act vì quyết định được đưa ra trong code dựa trên giá trị cũ. Cách sửa: gộp kiểm tra vào câu `UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock >= 1` rồi xem số dòng bị ảnh hưởng, vì transaction chờ khóa sẽ kiểm tra lại điều kiện trên phiên bản mới nhất; hoặc `SELECT ... FOR UPDATE` để khóa dòng ngay lúc đọc; hoặc optimistic locking với cột version. Thêm `CHECK (stock >= 0)` làm lưới an toàn.
:::
:::en
Yes, it can oversell. At PostgreSQL's default Read Committed, both transactions run the SELECT and see `stock = 1`, since neither has committed. Both pass the check in code. At the UPDATE, the second transaction waits for the first one's row lock, but once the first commits it still decrements, because its UPDATE has no stock condition, ending with negative stock and two orders. Transactions guarantee atomicity, but don't prevent check-then-act races, because the decision is made in code based on a stale value. Fixes: fold the check into `UPDATE products SET stock = stock - 1 WHERE id = 7 AND stock >= 1` and check the affected row count, since a transaction waiting on the lock re-checks the condition against the latest version; or `SELECT ... FOR UPDATE` to lock the row at read time; or optimistic locking with a version column. Add `CHECK (stock >= 0)` as a safety net.
:::

</details>

<details>
<summary>Q4. Vì sao không nên gọi API thanh toán hay gửi email bên trong transaction? / Why not call a payment API or send email inside a transaction?</summary>

:::vi
Có hai lý do. Thứ nhất, các lời gọi bên ngoài có thể chậm vài giây hoặc treo, trong lúc đó transaction giữ khóa dòng và chiếm connection, làm các request khác phải chờ và có thể cạn pool. Thứ hai, chúng không rollback được: nếu transaction rollback sau khi đã trừ tiền hay gửi email, hệ thống rơi vào trạng thái sai. Cách đúng là commit trước rồi mới gửi email; hoặc trong transaction chỉ ghi một bản ghi "sự kiện cần gửi" vào bảng outbox, và worker riêng đọc outbox để gửi, có retry, nhờ đó việc ghi dữ liệu và ghi sự kiện nằm trong cùng một transaction. Với thanh toán thì thường tách thành nhiều bước có trạng thái rõ ràng và dùng idempotency key.
:::
:::en
Two reasons. First, external calls can take seconds or hang, and meanwhile the transaction holds row locks and a connection, making other requests wait and possibly exhausting the pool. Second, they can't be rolled back: if the transaction rolls back after the card was charged or the email sent, the system is in a wrong state. The right way is to commit first, then send the email; or, inside the transaction, just write an "event to send" row into an outbox table, and a separate worker reads the outbox and sends with retries, so the data write and the event write share one transaction. Payments are usually split into explicit, stateful steps using idempotency keys.
:::

</details>

<details>
<summary>Q5. Khi dùng connection pool, bạn chạy transaction thế nào cho đúng? / With a connection pool, how do you run a transaction correctly?</summary>

:::vi
Transaction gắn với một connection, vì trạng thái transaction nằm ở tiến trình database phục vụ connection đó, nên mọi câu lệnh phải chạy trên cùng một connection. Nếu dùng `pool.query` cho từng câu, `BEGIN` có thể chạy ở connection 1 còn `UPDATE` chạy ở connection 2 với autocommit, và connection 1 bị trả về pool với transaction đang mở. Với `pg`, em gọi `pool.connect()` để lấy một client riêng, chạy `BEGIN`, các câu lệnh, `COMMIT`; nếu lỗi thì `ROLLBACK` và ném lỗi tiếp; trong `finally` luôn gọi `client.release()`. Em gói logic này vào helper `withTransaction`. Với Prisma thì dùng `$transaction` và nhớ dùng đối tượng `tx` được truyền vào callback.
:::
:::en
A transaction is bound to one connection, because the transaction state lives in the database process serving that connection, so every statement must run on the same connection. With `pool.query` per statement, `BEGIN` may run on connection 1 while the `UPDATE` runs on connection 2 in autocommit, and connection 1 goes back to the pool with an open transaction. With `pg`, I call `pool.connect()` to get a dedicated client, run `BEGIN`, the statements, `COMMIT`; on error `ROLLBACK` and rethrow; and in `finally` always call `client.release()`. I wrap this in a `withTransaction` helper. With Prisma I use `$transaction` and make sure to use the `tx` object passed to the callback.
:::

</details>

<details>
<summary>Q6. Isolation level mặc định của PostgreSQL và MySQL là gì? Có những hiện tượng bất thường nào? / What are the default isolation levels of PostgreSQL and MySQL, and what anomalies exist?</summary>

:::vi
PostgreSQL mặc định Read Committed: mỗi câu lệnh lấy một snapshot mới. MySQL InnoDB mặc định Repeatable Read: một snapshot cho cả transaction. Các hiện tượng chính: dirty read là đọc dữ liệu chưa commit (PostgreSQL không bao giờ cho phép); non-repeatable read là đọc lại một dòng thấy giá trị khác; phantom read là chạy lại query thấy thêm hoặc mất dòng; lost update là hai transaction đọc giá trị cũ rồi ghi đè thay đổi của nhau. Mức càng cao thì càng ít hiện tượng nhưng càng nhiều chờ khóa hoặc lỗi serialization phải retry. Trong thực tế em giữ mức mặc định và xử lý các chỗ nhạy cảm bằng câu update nguyên tử, `SELECT FOR UPDATE` hoặc optimistic locking.
:::
:::en
PostgreSQL defaults to Read Committed: each statement takes a fresh snapshot. MySQL InnoDB defaults to Repeatable Read: one snapshot for the whole transaction. The main anomalies: dirty reads, reading uncommitted data (PostgreSQL never allows them); non-repeatable reads, rereading a row and seeing a different value; phantom reads, rerunning a query and seeing rows appear or vanish; lost updates, two transactions reading the old value and overwriting each other's changes. Higher levels allow fewer anomalies but bring more lock waits or serialization failures to retry. In practice I keep the default and handle sensitive spots with atomic updates, `SELECT FOR UPDATE` or optimistic locking.
:::

</details>

:::vi
## 12. Tóm tắt

- Transaction gom nhiều thao tác thành một đơn vị: COMMIT tất cả hoặc ROLLBACK tất cả; người khác chỉ thấy thay đổi sau commit, và thấy tất cả cùng lúc.
- Durability nhờ write-ahead log: ghi log nối tiếp và `fsync` trước khi báo commit, page dữ liệu ghi sau; crash thì phát lại log.
- Atomicity nhờ phiên bản dòng (PostgreSQL: rollback chỉ là đánh dấu xid đã hủy) hoặc undo log (InnoDB: chép ngược giá trị cũ).
- Isolation nhờ snapshot MVCC cho việc đọc và khóa dòng giữ tới commit cho việc ghi; mặc định PostgreSQL là Read Committed, InnoDB là Repeatable Read.
- Transaction không tự chống race check-then-act: dùng update có điều kiện, `FOR UPDATE` hoặc optimistic locking, thêm `CHECK` làm lưới an toàn; khóa theo thứ tự cố định và retry khi deadlock.
- Với connection pool, mọi lệnh của transaction phải chạy trên cùng một connection; luôn release.
- Transaction ngắn, không gọi dịch vụ bên ngoài bên trong; side effect làm sau commit hoặc qua outbox.
:::
:::en
## 12. Summary

- A transaction groups operations into one unit: COMMIT all or ROLLBACK all; others only see the changes after commit, and see all of them at once.
- Durability comes from the write-ahead log: append and `fsync` the log before acknowledging the commit, write data pages later; after a crash, replay the log.
- Atomicity comes from row versions (PostgreSQL: rollback just marks the xid aborted) or the undo log (InnoDB: copy the old value back).
- Isolation comes from MVCC snapshots for reads and row locks held until commit for writes; PostgreSQL defaults to Read Committed, InnoDB to Repeatable Read.
- Transactions don't stop check-then-act races: use conditional updates, `FOR UPDATE` or optimistic locking, with `CHECK` as a safety net; lock in a fixed order and retry on deadlock.
- With a connection pool, every statement in a transaction must use the same connection; always release it.
- Keep transactions short, no external calls inside; do side effects after commit or via an outbox.
:::
