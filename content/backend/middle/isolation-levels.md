---
title_vi: Isolation level và locking
title_en: Isolation levels and locking
summary_vi: "Chữ I trong ACID không phải lúc nào cũng có nghĩa là \"các transaction không ảnh hưởng nhau\". Bài này giải thích chính xác dirty read, non-repeatable read, phantom, lost update, write skew; MVCC hoạt động bên trong ra sao (xmin/xmax và snapshot của PostgreSQL, undo log và read view của InnoDB); PostgreSQL và MySQL thực sự cài đặt từng level thế nào (next-key lock, SSI) qua các dòng thời gian của hai transaction đồng thời; và cách chọn level, khóa đúng chỗ."
summary_en: "The I in ACID doesn't always mean \"transactions don't affect each other\". This explains precisely dirty reads, non-repeatable reads, phantoms, lost updates and write skew; how MVCC works inside (PostgreSQL's xmin/xmax and snapshots, InnoDB's undo log and read views); how PostgreSQL and MySQL actually implement each level (next-key locks, SSI) through timelines of concurrent transactions; and how to pick a level and lock in the right places."
tags: database, transactions, isolation, mvcc, locking, postgresql, mysql, interview
---

:::vi
## 1. Vấn đề: transaction chạy đồng thời

Ở bài [Transaction và ACID](#/backend/junior/transactions-acid), **Isolation** được mô tả là "các transaction chạy đồng thời không ảnh hưởng lẫn nhau". Lý tưởng là **serializable**: kết quả như thể các transaction chạy **lần lượt từng cái một**. Nhưng cô lập hoàn toàn tốn kém (phải khóa nhiều, hoặc phải hủy nhiều transaction), nên database cho phép chọn mức cô lập thấp hơn để đổi lấy hiệu năng, gọi là **isolation level**.

Ở mức thấp hơn serializable, các transaction đồng thời có thể gây ra **anomaly** (hiện tượng bất thường). Người làm backend cấp Middle cần biết chính xác: mức nào cho phép hiện tượng nào, database mình đang dùng **thực sự** cài đặt ra sao (thường khác với chuẩn SQL), và viết code thế nào để không dính lỗi. Đây là nguồn gốc của những bug kiểu "số dư bị âm", "bán quá số vé", "hai người cùng đặt một phòng" chỉ xuất hiện khi tải cao.
:::
:::en
## 1. The problem: concurrent transactions

In [Transactions and ACID](#/backend/junior/transactions-acid), **Isolation** was described as "concurrent transactions don't affect each other". The ideal is **serializable**: the outcome is as if transactions ran **one at a time**. But full isolation is expensive (lots of locking, or lots of aborted transactions), so databases let you choose weaker guarantees for performance: the **isolation level**.

Below serializable, concurrent transactions can produce **anomalies**. A Middle backend engineer needs to know precisely which level allows which anomaly, how their database **actually** implements it (often differently from the SQL standard), and how to write code that avoids the bugs. This is where "negative balance", "oversold tickets" and "two people booked the same room" bugs come from, the ones that only show up under load.
:::

:::vi
## 2. Năm hiện tượng cần biết

Ký hiệu: T1, T2 là hai transaction chạy đồng thời.

**1. Dirty read (đọc dữ liệu chưa commit).** T1 sửa số dư từ 100 thành 50 nhưng chưa commit. T2 đọc được 50. Sau đó T1 rollback, nên T2 đã dùng một giá trị **chưa bao giờ thực sự tồn tại**.

**2. Non-repeatable read (đọc lại không giống).** T1 đọc số dư = 100. T2 sửa thành 50 và commit. T1 đọc lại **cùng dòng đó** trong cùng transaction và thấy 50. Cùng một câu query, hai kết quả khác nhau.

**3. Phantom read (dòng ma).** T1 chạy `SELECT COUNT(*) FROM bookings WHERE room = 101 AND date = '2025-05-01'` được 0. T2 chèn một booking mới khớp điều kiện và commit. T1 chạy lại và được 1. Khác với non-repeatable read ở chỗ: không phải dòng cũ bị sửa, mà **tập các dòng thỏa điều kiện** thay đổi (do insert hoặc delete).

**4. Lost update (mất cập nhật).** Mẫu "đọc, tính, ghi" (read-modify-write). T1 đọc `stock = 10`, T2 cũng đọc `stock = 10`. T1 ghi `stock = 9` và commit. T2 ghi `stock = 9` và commit. Bán hai sản phẩm mà tồn kho chỉ giảm một: cập nhật của T1 **bị ghi đè mất**.

**5. Write skew (lệch ghi).** Khó thấy nhất. Quy tắc: luôn phải có ít nhất một bác sĩ trực. Hiện có An và Bình trực. T1 (An xin nghỉ) kiểm tra "số người trực = 2 ≥ 2, được nghỉ", rồi cập nhật dòng của An. T2 (Bình xin nghỉ) cùng lúc kiểm tra thấy 2, rồi cập nhật dòng của **Bình**. Hai transaction sửa **hai dòng khác nhau** nên không xung đột ghi, nhưng kết quả: không ai trực. Mỗi transaction đúng khi nhìn riêng, nhưng **tiền đề** chúng dựa vào đã bị transaction kia làm sai. Đặt trùng phòng, trùng username (khi không có unique constraint), rút tiền vượt tổng hạn mức của nhiều tài khoản đều là write skew.
:::
:::en
## 2. The five anomalies to know

Notation: T1 and T2 are two concurrent transactions.

**1. Dirty read.** T1 changes a balance from 100 to 50 but hasn't committed. T2 reads 50. Then T1 rolls back, so T2 used a value that **never really existed**.

**2. Non-repeatable read.** T1 reads balance = 100. T2 sets it to 50 and commits. T1 rereads **the same row** in the same transaction and sees 50. Same query, two different results.

**3. Phantom read.** T1 runs `SELECT COUNT(*) FROM bookings WHERE room = 101 AND date = '2025-05-01'` and gets 0. T2 inserts a matching booking and commits. T1 reruns and gets 1. Unlike a non-repeatable read, no existing row changed; **the set of rows matching the condition** changed (through an insert or delete).

**4. Lost update.** The read-modify-write pattern. T1 reads `stock = 10`, T2 also reads `stock = 10`. T1 writes `stock = 9` and commits. T2 writes `stock = 9` and commits. Two items sold, stock dropped by one: T1's update was **overwritten**.

**5. Write skew.** The hardest to spot. Rule: at least one doctor must be on call. An and Binh are on call. T1 (An asks for leave) checks "on call = 2 ≥ 2, OK" and updates An's row. T2 (Binh asks for leave) simultaneously sees 2 and updates **Binh's** row. The transactions modify **different rows**, so there's no write conflict, yet nobody is on call. Each transaction is correct on its own, but the **premise** it relied on was invalidated by the other. Double-booked rooms, duplicate usernames (without a unique constraint), and withdrawals exceeding a combined limit across accounts are all write skew.
:::

:::vi
## 3. Bốn isolation level theo chuẩn SQL

Chuẩn SQL định nghĩa bốn mức dựa trên ba hiện tượng đầu (lost update và write skew không được chuẩn nêu tên rõ, nhưng bị cấm ở mức serializable):
:::
:::en
## 3. The four SQL-standard isolation levels

The SQL standard defines four levels in terms of the first three anomalies (lost update and write skew aren't explicitly named by the standard, but serializable rules them out):
:::

| Level | Dirty read | Non-repeatable read | Phantom |
|---|---|---|---|
| Read Uncommitted | Có thể / Possible | Có thể / Possible | Có thể / Possible |
| Read Committed | ❌ | Có thể / Possible | Có thể / Possible |
| Repeatable Read | ❌ | ❌ | Có thể / Possible |
| Serializable | ❌ | ❌ | ❌ |

:::vi
Bảng này chỉ nói mức **tối thiểu** mà chuẩn yêu cầu. Database được phép cài đặt mạnh hơn, và thực tế PostgreSQL với MySQL khác nhau đáng kể. Phỏng vấn ở cấp Middle thường hỏi chính chỗ khác nhau này.
:::
:::en
This table only gives the **minimum** the standard requires. Databases may implement stronger guarantees, and PostgreSQL and MySQL do differ significantly. Middle-level interviews often target exactly these differences.
:::

:::vi
## 4. MVCC bên trong PostgreSQL: phiên bản dòng và snapshot

Cả PostgreSQL và InnoDB đều dùng **MVCC** (Multi-Version Concurrency Control): khi một dòng bị sửa, database **giữ lại phiên bản cũ** thay vì ghi đè ngay. Mỗi transaction đọc từ một **snapshot**, tức một bức ảnh chụp "những transaction nào đã commit" tại một thời điểm, và chỉ thấy phiên bản dòng phù hợp với snapshot đó. Hệ quả quan trọng: **đọc không chặn ghi, ghi không chặn đọc**. Chỉ có **ghi cùng một dòng** mới chặn nhau.

Để hiểu các isolation level, phải hiểu "phiên bản" và "snapshot" được cài đặt thế nào. Bắt đầu với PostgreSQL.

**Phiên bản dòng (tuple).** Mỗi phiên bản dòng trong bảng (heap) có phần header chứa hai trường quan trọng:
- `xmin`: id của transaction đã **tạo ra** phiên bản này (bằng `INSERT` hoặc `UPDATE`).
- `xmax`: id của transaction đã **xóa** phiên bản này (bằng `DELETE` hoặc `UPDATE`), hoặc 0 nếu chưa ai xóa. (`xmax` cũng được dùng để ghi nhận khóa dòng của `SELECT ... FOR UPDATE`, nhưng tạm bỏ qua chi tiết này.)

Mỗi transaction có một id tăng dần (txid). `UPDATE` trong PostgreSQL **không sửa tại chỗ**. Nó làm hai việc:
1. Ghi txid của mình vào `xmax` của phiên bản cũ ("phiên bản này đã bị tôi thay thế").
2. Chèn một phiên bản mới với `xmin` = txid của mình, và phiên bản cũ trỏ tới phiên bản mới (qua con trỏ `ctid`).

Trạng thái commit/abort của từng txid được lưu riêng (trong commit log, thư mục `pg_xact`). Vì vậy commit chỉ là đánh dấu "txid 101 đã commit" ở một chỗ, không phải đi sửa từng dòng.

**Snapshot.** Khi cần, transaction chụp một snapshot gồm ba thứ:
- `xmin` của snapshot: txid nhỏ nhất còn đang chạy. Mọi txid nhỏ hơn đều đã kết thúc (commit hoặc abort).
- `xmax` của snapshot: txid tiếp theo sẽ được cấp. Mọi txid từ đây trở lên coi như **chưa bắt đầu**.
- `xip`: danh sách các txid **đang chạy** tại thời điểm chụp.

**Quy tắc nhìn thấy (visibility).** Một phiên bản dòng hiện ra với snapshot S nếu:
1. Transaction tạo ra nó (`xmin`) là chính mình, **hoặc** đã commit **và** "đã commit trong mắt S": `xmin < S.xmax` và `xmin` không nằm trong `S.xip`.
2. **Và** phiên bản đó chưa bị xóa trong mắt S: `xmax` = 0, hoặc transaction ở `xmax` đã abort, hoặc nó chưa commit trong mắt S (vẫn đang chạy, hoặc bắt đầu sau khi chụp snapshot).

Nói cách khác: snapshot "đóng băng" danh sách ai đã commit. Transaction commit **sau** khi snapshot được chụp thì vẫn bị coi là chưa commit, dù thực tế đã commit.

**Ví dụ có trạng thái trung gian.** Bảng `accounts` có dòng `id = 1, balance = 100`, được tạo bởi txid 90 (đã commit từ lâu). Hai transaction chạy đồng thời: T101 sửa số dư, T102 đọc.

| Bước | Sự kiện | Các phiên bản trong heap | T102 đọc thấy |
|---|---|---|---|
| 1 | T102 chụp snapshot: `xmin=101, xmax=103, xip=[101]` | v1: `balance=100, xmin=90, xmax=0` | v1 (100) |
| 2 | T101 `UPDATE balance = 50` (chưa commit) | v1: `xmax=101`; v2: `balance=50, xmin=101, xmax=0` | v1 (101 trong xip nên v2 chưa hiện, và việc xóa v1 cũng chưa tính) |
| 3 | T101 `COMMIT` | không đổi, chỉ pg_xact ghi "101 committed" | Với snapshot cũ: vẫn v1 (101 vẫn nằm trong xip của snapshot) |
| 4 | T102 chụp snapshot mới (Read Committed, câu lệnh tiếp theo): `xmin=103, xmax=103, xip=[]` | như trên | v2 (50) |

Bước 3 so với bước 4 chính là khác biệt giữa Repeatable Read (giữ snapshot ở bước 1 cho cả transaction) và Read Committed (chụp snapshot mới cho mỗi câu lệnh). Toàn bộ khác biệt giữa hai level, ở phía đọc, chỉ là **chụp snapshot lúc nào**.

**Dọn dẹp.** v1 không bị xóa ngay. Nó chỉ thành "rác" khi **không còn snapshot nào có thể cần nó nữa**, tức khi mọi transaction đang chạy đều có snapshot thấy T101 đã commit. Lúc đó **VACUUM** (thường là autovacuum) mới thu hồi chỗ. Một transaction mở suốt hai giờ giữ snapshot cũ, nên **không phiên bản cũ nào sinh ra trong hai giờ đó được dọn**: bảng phình to (bloat), index phình theo, query chậm dần. Đây là lý do kỹ thuật đằng sau lời khuyên "giữ transaction ngắn".
:::
:::en
## 4. MVCC inside PostgreSQL: row versions and snapshots

Both PostgreSQL and InnoDB use **MVCC** (Multi-Version Concurrency Control): when a row is modified, the database **keeps the old version** instead of overwriting it immediately. Each transaction reads from a **snapshot**, a picture of "which transactions had committed" at a point in time, and sees only the row versions that match it. The key consequence: **readers don't block writers, and writers don't block readers**. Only **writes to the same row** block each other.

To understand isolation levels you have to understand how "versions" and "snapshots" are implemented. Let's start with PostgreSQL.

**Row versions (tuples).** Each row version in the table (the heap) has a header with two important fields:
- `xmin`: the id of the transaction that **created** this version (via `INSERT` or `UPDATE`).
- `xmax`: the id of the transaction that **deleted** this version (via `DELETE` or `UPDATE`), or 0 if nobody has. (`xmax` is also used to record row locks from `SELECT ... FOR UPDATE`, but let's set that aside.)

Each transaction gets an increasing id (txid). An `UPDATE` in PostgreSQL **doesn't modify in place**. It does two things:
1. Writes its txid into the old version's `xmax` ("this version was replaced by me").
2. Inserts a new version with `xmin` = its txid, and the old version points to the new one (via the `ctid` pointer).

The commit/abort status of each txid is stored separately (in the commit log, the `pg_xact` directory). So committing just marks "txid 101 committed" in one place rather than touching every row.

**Snapshots.** When needed, a transaction takes a snapshot made of three things:
- The snapshot's `xmin`: the lowest txid still running. Every txid below it has finished (committed or aborted).
- The snapshot's `xmax`: the next txid to be assigned. Every txid from here up is treated as **not yet started**.
- `xip`: the list of txids **in progress** when the snapshot was taken.

**The visibility rule.** A row version is visible to snapshot S if:
1. Its creator (`xmin`) is the current transaction itself, **or** it committed **and** "committed as far as S is concerned": `xmin < S.xmax` and `xmin` isn't in `S.xip`.
2. **And** the version isn't deleted as far as S is concerned: `xmax` is 0, or the `xmax` transaction aborted, or it hasn't committed in S's eyes (still running, or started after the snapshot).

In other words, a snapshot "freezes" the list of who has committed. A transaction that commits **after** the snapshot is taken still counts as uncommitted, even though it really has committed.

**Example with intermediate state.** Table `accounts` has the row `id = 1, balance = 100`, created by txid 90 (committed long ago). Two concurrent transactions: T101 changes the balance, T102 reads.

| Step | Event | Versions in the heap | T102 sees |
|---|---|---|---|
| 1 | T102 takes a snapshot: `xmin=101, xmax=103, xip=[101]` | v1: `balance=100, xmin=90, xmax=0` | v1 (100) |
| 2 | T101 `UPDATE balance = 50` (not committed) | v1: `xmax=101`; v2: `balance=50, xmin=101, xmax=0` | v1 (101 is in xip, so v2 isn't visible and the deletion of v1 doesn't count yet) |
| 3 | T101 `COMMIT` | unchanged, only pg_xact records "101 committed" | With the old snapshot: still v1 (101 is still in that snapshot's xip) |
| 4 | T102 takes a new snapshot (Read Committed, next statement): `xmin=103, xmax=103, xip=[]` | as above | v2 (50) |

Step 3 versus step 4 is exactly the difference between Repeatable Read (keep the step-1 snapshot for the whole transaction) and Read Committed (take a fresh snapshot per statement). On the read side, the entire difference between the two levels is **when the snapshot is taken**.

**Cleanup.** v1 isn't removed right away. It only becomes garbage when **no snapshot could still need it**, i.e. when every running transaction has a snapshot in which T101 is committed. Only then can **VACUUM** (usually autovacuum) reclaim the space. A transaction left open for two hours holds an old snapshot, so **no old version created during those two hours can be cleaned up**: the table bloats, its indexes bloat with it, and queries slow down. That's the technical reason behind "keep transactions short".
:::

:::vi
Sơ đồ dưới đây tóm tắt quy tắc nhìn thấy mà PostgreSQL áp dụng cho từng phiên bản dòng khi quét bảng.
:::
:::en
The diagram below summarizes the visibility rule PostgreSQL applies to each row version while scanning a table.
:::

```mermaid
flowchart TD
    A["Row version with xmin, xmax"] --> B{"xmin is my own txid?"}
    B -- "Yes" --> E{"Deleted by me (xmax = my txid)?"}
    B -- "No" --> C{"xmin committed AND not in snapshot xip AND below snapshot xmax?"}
    C -- "No" --> X["Invisible"]
    C -- "Yes" --> D{"xmax set?"}
    D -- "No" --> V["Visible"]
    D -- "Yes" --> F{"xmax committed in snapshot eyes?"}
    F -- "Yes" --> X
    F -- "No, still running or aborted or too new" --> V
    E -- "Yes" --> X
    E -- "No" --> V
```

:::vi
## 5. MVCC bên trong InnoDB: undo log và read view

InnoDB đi theo hướng ngược lại: **sửa tại chỗ**, và dựng lại phiên bản cũ khi cần.

**Cột ẩn.** Mỗi bản ghi trong clustered index của InnoDB có các cột ẩn, trong đó quan trọng nhất là `DB_TRX_ID` (id của transaction sửa bản ghi lần cuối) và `DB_ROLL_PTR` (con trỏ tới bản ghi undo chứa phiên bản trước đó).

**Khi UPDATE:**
1. InnoDB ghi giá trị **cũ** vào **undo log**, kèm `DB_TRX_ID` và `DB_ROLL_PTR` cũ.
2. Sửa bản ghi tại chỗ: giá trị mới, `DB_TRX_ID` = id của mình, `DB_ROLL_PTR` trỏ tới bản ghi undo vừa tạo.

Kết quả là một **chuỗi phiên bản** đi ngược thời gian: bản ghi hiện tại → undo của lần sửa trước → undo của lần sửa trước nữa. Undo log còn dùng để rollback: hủy transaction nghĩa là chép lại giá trị từ undo.

**Read view.** Tương đương snapshot của PostgreSQL. Khi tạo, nó ghi lại: danh sách id các transaction ghi đang hoạt động, id nhỏ nhất trong danh sách đó (mốc dưới), và id transaction tiếp theo sẽ được cấp (mốc trên). Khi một consistent read gặp bản ghi có `DB_TRX_ID = t`:
1. `t` nhỏ hơn mốc dưới, hoặc `t` là chính mình: thấy được.
2. `t` lớn hơn hoặc bằng mốc trên: transaction đó bắt đầu sau read view, không thấy được.
3. `t` nằm giữa: thấy được nếu `t` **không** có trong danh sách đang hoạt động.
4. Nếu không thấy được: đi theo `DB_ROLL_PTR` sang phiên bản trước trong undo log và kiểm tra lại từ bước 1. Lặp cho tới khi gặp phiên bản thấy được (hoặc phát hiện dòng chưa tồn tại với read view này).

**Đánh đổi giữa hai thiết kế.** PostgreSQL đọc phiên bản cũ nhanh (nó nằm ngay trong bảng) nhưng mỗi `UPDATE` tạo một dòng mới, có thể phải cập nhật mọi index, và cần VACUUM. InnoDB giữ bảng gọn, index phụ ổn định hơn, nhưng một transaction đọc với read view rất cũ có thể phải đi qua chuỗi undo dài, và undo log (history list) phình to khi có transaction mở lâu, vì purge thread không được dọn những undo còn cần. Cùng một bệnh, triệu chứng khác: **transaction dài là kẻ thù của MVCC** ở cả hai database.
:::
:::en
## 5. MVCC inside InnoDB: the undo log and read views

InnoDB goes the opposite way: it **updates in place** and reconstructs old versions on demand.

**Hidden columns.** Every record in InnoDB's clustered index has hidden columns, most importantly `DB_TRX_ID` (the id of the transaction that last modified the record) and `DB_ROLL_PTR` (a pointer to the undo record holding the previous version).

**On UPDATE:**
1. InnoDB writes the **old** values to the **undo log**, along with the old `DB_TRX_ID` and `DB_ROLL_PTR`.
2. It modifies the record in place: new values, `DB_TRX_ID` = its own id, `DB_ROLL_PTR` pointing to the undo record just written.

The result is a **version chain** going back in time: current record → undo of the previous change → undo of the change before that. The undo log also serves rollback: aborting a transaction means copying values back from undo.

**Read view.** The equivalent of a PostgreSQL snapshot. When created, it records: the list of ids of active read-write transactions, the smallest id in that list (the low-water mark), and the next transaction id to be assigned (the high-water mark). When a consistent read meets a record with `DB_TRX_ID = t`:
1. `t` is below the low-water mark, or `t` is the current transaction: visible.
2. `t` is at or above the high-water mark: that transaction started after the read view, not visible.
3. `t` is in between: visible if `t` is **not** in the active list.
4. If not visible: follow `DB_ROLL_PTR` to the previous version in the undo log and check again from step 1. Repeat until a visible version is found (or it turns out the row didn't exist for this read view).

**The trade-off between the designs.** PostgreSQL reads old versions cheaply (they're right in the table), but every `UPDATE` writes a new row, may have to update every index, and needs VACUUM. InnoDB keeps the table compact and secondary indexes more stable, but a read with a very old read view may walk a long undo chain, and the undo log (history list) grows when a transaction stays open, because the purge thread can't remove undo records still needed. Same disease, different symptoms: **long transactions are the enemy of MVCC** in both databases.
:::

:::vi
## 6. Snapshot chụp lúc nào: Read Committed và Repeatable Read trên một dòng thời gian

Hai mục trên cho thấy ở phía đọc, khác biệt giữa Read Committed và Repeatable Read chỉ là **thời điểm chụp snapshot**:
- **Read Committed:** mỗi câu lệnh chụp snapshot mới, nên thấy mọi thứ đã commit trước khi câu lệnh đó bắt đầu.
- **Repeatable Read:** chụp **một lần** ở câu lệnh đầu tiên của transaction (cả PostgreSQL lẫn InnoDB đều chụp ở lần đọc đầu tiên chứ không phải lúc `BEGIN`; MySQL có `START TRANSACTION WITH CONSISTENT SNAPSHOT` để chụp ngay), rồi dùng tới cuối.

Biểu đồ thời gian dưới đây đặt hai transaction đọc song song với một transaction ghi. T_RC và T_RR cùng đọc hai lần, xen giữa là T_W cập nhật và commit.
:::
:::en
## 6. When the snapshot is taken: Read Committed vs Repeatable Read on a timeline

The two sections above show that on the read side, the difference between Read Committed and Repeatable Read is only **when the snapshot is taken**:
- **Read Committed:** each statement takes a fresh snapshot, so it sees everything committed before that statement started.
- **Repeatable Read:** takes **one** snapshot at the transaction's first statement (both PostgreSQL and InnoDB take it at the first read, not at `BEGIN`; MySQL offers `START TRANSACTION WITH CONSISTENT SNAPSHOT` to take it immediately) and uses it to the end.

The timeline below puts two reading transactions next to one writer. T_RC and T_RR each read twice, and in between T_W updates and commits.
:::

```mermaid
sequenceDiagram
    participant RC as T_RC (Read Committed)
    participant RR as T_RR (Repeatable Read)
    participant DB as Database
    participant W as T_W (writer)
    RC->>DB: SELECT balance (snapshot 1)
    DB-->>RC: 100
    RR->>DB: SELECT balance (snapshot A, kept)
    DB-->>RR: 100
    W->>DB: UPDATE balance = 50
    W->>DB: COMMIT
    RC->>DB: SELECT balance (new snapshot 2)
    DB-->>RC: 50, non-repeatable read
    RR->>DB: SELECT balance (still snapshot A)
    DB-->>RR: 100, stable
    Note over RR,DB: In PostgreSQL an UPDATE of this row by T_RR now fails with 40001
```

:::vi
Dòng ghi chú cuối dẫn sang mục tiếp theo: đọc ổn định chỉ là một nửa câu chuyện. Điều quan trọng hơn là **khi transaction ghi** lên một dòng mà snapshot của nó đã lỗi thời, mỗi database phản ứng khác nhau.
:::
:::en
The final note leads into the next section: stable reads are only half the story. What matters more is what happens **when a transaction writes** to a row its snapshot is out of date for, and each database reacts differently.
:::

:::vi
## 7. PostgreSQL cài đặt từng level thế nào

- **Read Uncommitted:** chấp nhận cú pháp nhưng **hoạt động y như Read Committed**. PostgreSQL không bao giờ cho dirty read.
- **Read Committed (mặc định):** **mỗi câu lệnh** lấy một snapshot mới. Vì vậy hai câu `SELECT` trong cùng transaction có thể thấy dữ liệu khác nhau (non-repeatable read, phantom đều có thể xảy ra). Khi `UPDATE`/`DELETE` gặp một dòng đang bị transaction khác sửa, nó **chờ**; nếu transaction kia commit, PostgreSQL **đánh giá lại điều kiện `WHERE` trên phiên bản mới nhất** của dòng rồi mới cập nhật. Nhờ vậy `UPDATE products SET stock = stock - 1 WHERE id = 1` an toàn, nhưng mẫu "SELECT trong ứng dụng rồi UPDATE giá trị đã tính" vẫn bị **lost update**.
- **Repeatable Read:** thực chất là **snapshot isolation**. Snapshot được chụp ở **câu lệnh đầu tiên** của transaction (không phải lúc `BEGIN`) và dùng suốt transaction. Không có non-repeatable read, và **cũng không có phantom** (mạnh hơn chuẩn yêu cầu). Nếu transaction cố sửa một dòng mà transaction khác **đã sửa và commit sau khi snapshot được chụp**, nó bị lỗi `could not serialize access due to concurrent update` (SQLSTATE `40001`). Nghĩa là **lost update bị chặn** bằng cách hủy transaction, ứng dụng phải **retry**. Nhưng **write skew vẫn xảy ra**, vì hai transaction sửa hai dòng khác nhau thì không có xung đột ghi nào để phát hiện.
- **Serializable:** dùng **SSI** (Serializable Snapshot Isolation, có từ PostgreSQL 9.1). Vẫn là snapshot isolation, cộng thêm việc **theo dõi quan hệ đọc–ghi** giữa các transaction (bằng các khóa vị từ đặc biệt, `SIReadLock`, không chặn ai). Khi phát hiện một cấu trúc phụ thuộc có thể dẫn đến kết quả không tuần tự hóa được, PostgreSQL hủy một transaction với lỗi `40001`. SSI **không chặn** (không chờ khóa thêm), nhưng có thể hủy cả những transaction thực ra vô hại (false positive). Write skew bị chặn. Bắt buộc phải có **cơ chế retry** ở ứng dụng.
:::
:::en
## 7. How PostgreSQL implements each level

- **Read Uncommitted:** accepted syntactically but **behaves exactly like Read Committed**. PostgreSQL never allows dirty reads.
- **Read Committed (default):** **each statement** takes a fresh snapshot. So two `SELECT`s in the same transaction may see different data (non-repeatable reads and phantoms are both possible). When an `UPDATE`/`DELETE` hits a row being modified by another transaction, it **waits**; if the other commits, PostgreSQL **re-evaluates the `WHERE` clause against the newest version** of the row before updating. That makes `UPDATE products SET stock = stock - 1 WHERE id = 1` safe, but the "SELECT in the app, then UPDATE with a computed value" pattern still suffers **lost updates**.
- **Repeatable Read:** really **snapshot isolation**. The snapshot is taken at the transaction's **first statement** (not at `BEGIN`) and kept throughout. No non-repeatable reads and **no phantoms either** (stronger than the standard requires). If the transaction tries to modify a row that another transaction **modified and committed after the snapshot was taken**, it fails with `could not serialize access due to concurrent update` (SQLSTATE `40001`). So **lost updates are prevented** by aborting, and the app must **retry**. But **write skew still happens**, because two transactions modifying different rows produce no write conflict to detect.
- **Serializable:** uses **SSI** (Serializable Snapshot Isolation, since PostgreSQL 9.1). It's snapshot isolation plus **tracking read–write dependencies** between transactions (using special predicate locks, `SIReadLock`, which block nobody). When it detects a dependency pattern that could produce a non-serializable outcome, it aborts one transaction with `40001`. SSI **doesn't block** (no extra lock waits), but it may abort transactions that were actually harmless (false positives). Write skew is prevented. An application-level **retry mechanism** is mandatory.
:::

:::vi
**Đường đi của một `UPDATE` khi dòng đang bị sửa (PostgreSQL).** Giả sử T1 và T2 cùng chạy `UPDATE products SET stock = stock - 1 WHERE id = 1`, T1 đến trước:
1. T1 tìm thấy phiên bản thấy được, ghi `xmax = T1` vào nó, tạo phiên bản mới (`stock = 9`). Ghi `xmax` cũng chính là **khóa dòng**.
2. T2 tìm đến cùng phiên bản đó, thấy `xmax = T1` và T1 còn đang chạy, nên **chờ** T1 kết thúc.
3. T1 commit. T2 thức dậy. Nếu T1 rollback, T2 cứ thế cập nhật phiên bản cũ như bình thường.
4. Nếu T1 commit, hành vi phụ thuộc level:
   - **Read Committed:** T2 đi theo con trỏ `ctid` tới **phiên bản mới nhất** (`stock = 9`), **đánh giá lại điều kiện `WHERE`** trên phiên bản đó (cơ chế này có tên nội bộ là EvalPlanQual), và nếu vẫn khớp thì tính `stock - 1` từ giá trị **mới**: kết quả 8, đúng. Nhưng lưu ý: chỉ dòng đó được đọc lại, các phần khác của câu lệnh vẫn dùng snapshot cũ.
   - **Repeatable Read / Serializable:** T2 không được phép "nhảy" sang phiên bản mới vì nó nằm ngoài snapshot. PostgreSQL báo `could not serialize access due to concurrent update` và T2 phải chạy lại từ đầu.

Vì vậy `stock = stock - 1` trong SQL an toàn ở Read Committed, còn "đọc lên ứng dụng, tính, rồi ghi giá trị cố định" thì không: ở bước 4, T2 ghi giá trị `9` đã tính sẵn, không có gì để đánh giá lại.
:::
:::en
**The path of an `UPDATE` when the row is being modified (PostgreSQL).** Say T1 and T2 both run `UPDATE products SET stock = stock - 1 WHERE id = 1`, and T1 gets there first:
1. T1 finds the visible version, writes `xmax = T1` into it, and creates a new version (`stock = 9`). Writing `xmax` is also what **locks the row**.
2. T2 reaches the same version, sees `xmax = T1` with T1 still running, and **waits** for T1 to finish.
3. T1 commits and T2 wakes up. (Had T1 rolled back, T2 would simply update the old version as usual.)
4. Since T1 committed, the behavior depends on the level:
   - **Read Committed:** T2 follows the `ctid` pointer to the **newest version** (`stock = 9`), **re-evaluates the `WHERE` clause** on it (internally this is called EvalPlanQual), and if it still matches, computes `stock - 1` from the **new** value: 8, correct. Note that only that row is re-read; the rest of the statement still uses the old snapshot.
   - **Repeatable Read / Serializable:** T2 may not "jump" to the new version because it's outside its snapshot. PostgreSQL raises `could not serialize access due to concurrent update` and T2 must start over.

That's why `stock = stock - 1` in SQL is safe at Read Committed, while "read into the app, compute, write a fixed value" isn't: at step 4, T2 writes its precomputed `9`, and there's nothing to re-evaluate.
:::

```mermaid
sequenceDiagram
    participant T1
    participant Row as "Row id=1 (stock 10)"
    participant T2
    T1->>Row: UPDATE stock = stock - 1, sets xmax = T1
    T2->>Row: UPDATE stock = stock - 1
    Row-->>T2: locked by T1, wait
    T1->>Row: COMMIT, new version stock = 9
    alt Read Committed
        Row-->>T2: follow ctid to newest version, recheck WHERE
        T2->>Row: stock = 9 - 1 = 8
    else Repeatable Read or Serializable
        Row-->>T2: ERROR 40001, could not serialize access
        T2->>T2: ROLLBACK and retry whole transaction
    end
```

:::vi
## 8. MySQL InnoDB cài đặt từng level thế nào

InnoDB phân biệt hai kiểu đọc, và đây là chìa khóa để hiểu nó:
- **Consistent read (non-locking read):** `SELECT` thường, đọc từ snapshot MVCC, không khóa gì.
- **Locking read / current read:** `SELECT ... FOR UPDATE`, `SELECT ... FOR SHARE`, và cả `UPDATE`, `DELETE`. Chúng **đọc phiên bản mới nhất đã commit** (không phải snapshot) và **đặt khóa**.

Khóa của InnoDB gồm: **record lock** (khóa một bản ghi trong index), **gap lock** (khóa **khoảng trống** giữa các bản ghi trong index, ngăn insert vào đó), và **next-key lock** (record lock + gap lock phía trước nó).

- **Read Uncommitted:** đọc thường có thể thấy dữ liệu chưa commit, tức **có dirty read**. Gần như không dùng.
- **Read Committed:** mỗi consistent read lấy snapshot mới (giống PostgreSQL). Gap lock **phần lớn bị tắt** (chỉ còn dùng cho kiểm tra khóa ngoại và trùng khóa unique), nên ít khóa hơn, ít deadlock hơn, nhưng locking read có thể gặp phantom.
- **Repeatable Read (mặc định của InnoDB):** consistent read dùng snapshot chụp ở **lần đọc đầu tiên** của transaction, nên `SELECT` thường không gặp non-repeatable read hay phantom. Locking read và `UPDATE`/`DELETE` theo khoảng dùng **next-key lock**, khóa cả các khe trong khoảng đã quét, nên transaction khác **không insert được** vào đó: phantom bị chặn với locking read. Tuy nhiên:
  - **Lost update không bị phát hiện.** T1 đọc `stock = 10` bằng `SELECT` thường, T2 cập nhật thành 9 và commit, T1 ghi `stock = 9` (giá trị tự tính): InnoDB **không báo lỗi** như PostgreSQL Repeatable Read, cập nhật của T2 mất.
  - **Trộn hai kiểu đọc gây bất ngờ:** `SELECT` thường thấy snapshot cũ, nhưng `UPDATE ... WHERE` lại tác động lên dữ liệu mới nhất, kể cả dòng do transaction khác vừa insert; sau đó chính các dòng đó trở nên nhìn thấy được với T1.
  - **Write skew vẫn xảy ra** nếu kiểm tra bằng `SELECT` thường.
  - Gap lock và next-key lock khiến **deadlock** phổ biến hơn, ví dụ hai transaction cùng `SELECT ... FOR UPDATE` một khoảng trống rồi cùng insert vào đó.
- **Serializable:** giống Repeatable Read, nhưng khi autocommit tắt, mọi `SELECT` thường **ngầm trở thành `SELECT ... FOR SHARE`**. Đây là cách tiếp cận **dựa trên khóa**: đọc giữ shared lock, ghi cần exclusive lock, nên xung đột biến thành chờ khóa và deadlock (một transaction bị hủy). Write skew bị chặn, đổi lại khả năng chạy đồng thời giảm mạnh.
:::
:::en
## 8. How MySQL InnoDB implements each level

InnoDB distinguishes two kinds of reads, and that's the key to understanding it:
- **Consistent read (non-locking read):** a plain `SELECT`, reading from the MVCC snapshot and locking nothing.
- **Locking read / current read:** `SELECT ... FOR UPDATE`, `SELECT ... FOR SHARE`, plus `UPDATE` and `DELETE`. These **read the latest committed version** (not the snapshot) and **take locks**.

InnoDB's locks include: **record locks** (on an index record), **gap locks** (on the **gap** between index records, preventing inserts into it), and **next-key locks** (a record lock plus the gap before it).

- **Read Uncommitted:** plain reads can see uncommitted data, so **dirty reads happen**. Almost never used.
- **Read Committed:** each consistent read takes a fresh snapshot (like PostgreSQL). Gap locking is **mostly disabled** (still used for foreign-key and duplicate-key checks), so fewer locks and fewer deadlocks, but locking reads can see phantoms.
- **Repeatable Read (InnoDB's default):** consistent reads use a snapshot taken at the transaction's **first read**, so plain `SELECT`s see no non-repeatable reads or phantoms. Locking reads and range `UPDATE`/`DELETE` use **next-key locks**, locking the gaps in the scanned range, so other transactions **can't insert** there: phantoms are prevented for locking reads. However:
  - **Lost updates aren't detected.** T1 reads `stock = 10` with a plain `SELECT`, T2 updates it to 9 and commits, T1 writes `stock = 9` (its own computed value): InnoDB **raises no error** the way PostgreSQL Repeatable Read does, and T2's update is lost.
  - **Mixing read types surprises people:** a plain `SELECT` sees the old snapshot, but `UPDATE ... WHERE` acts on the latest data, including rows another transaction just inserted; afterwards those rows become visible to T1.
  - **Write skew still happens** if the check uses a plain `SELECT`.
  - Gap and next-key locks make **deadlocks** more common, e.g. two transactions both `SELECT ... FOR UPDATE` the same empty range and then both insert into it.
- **Serializable:** like Repeatable Read, but with autocommit off, every plain `SELECT` **implicitly becomes `SELECT ... FOR SHARE`**. It's a **lock-based** approach: reads hold shared locks and writes need exclusive locks, so conflicts become lock waits and deadlocks (one transaction is rolled back). Write skew is prevented, at a big cost to concurrency.
:::

| | PG Read Committed | PG Repeatable Read | PG Serializable | InnoDB Read Committed | InnoDB Repeatable Read | InnoDB Serializable |
|---|---|---|---|---|---|---|
| Dirty read | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Non-repeatable read | Có / Yes | ❌ | ❌ | Có / Yes | ❌ (đọc thường / plain reads) | ❌ |
| Phantom | Có / Yes | ❌ | ❌ | Có / Yes | ❌ với đọc thường; chặn bằng next-key lock khi locking read / ❌ for plain reads; blocked by next-key locks for locking reads | ❌ |
| Lost update (read-modify-write) | Có / Yes | ❌ lỗi 40001, cần retry / ❌ error 40001, retry | ❌ | Có / Yes | Có / Yes | ❌ (khóa, deadlock) / ❌ (locks, deadlock) |
| Write skew | Có / Yes | Có / Yes | ❌ lỗi 40001 / ❌ error 40001 | Có / Yes | Có / Yes | ❌ (khóa, deadlock) / ❌ (locks, deadlock) |

:::vi
## 9. Next-key lock của InnoDB: khóa cả "khoảng trống"

Làm sao khóa một dòng **chưa tồn tại**? InnoDB trả lời bằng cách khóa trên **index**, không khóa trên "dòng" trừu tượng. Index là danh sách khóa đã sắp xếp, nên giữa hai khóa liền kề luôn có một **khe (gap)**. Khóa khe đó thì không ai insert được giá trị rơi vào khe.

Ví dụ: bảng `bookings` có index trên `room_id` với các giá trị 10, 20, 30. Các khe là `(-∞, 10)`, `(10, 20)`, `(20, 30)`, `(30, +∞)`. Một **next-key lock** trên bản ghi 20 khóa nửa khoảng `(10, 20]`: khe phía trước cộng chính bản ghi.

T1 chạy `SELECT * FROM bookings WHERE room_id BETWEEN 15 AND 25 FOR UPDATE` ở Repeatable Read:
1. InnoDB quét index từ vị trí 15. Gặp bản ghi 20: đặt next-key lock `(10, 20]`.
2. Quét tiếp, gặp bản ghi 30, vượt khỏi điều kiện. Nó vẫn phải khóa khe `(20, 30)` để không ai chèn 22 hay 25 vào; tùy loại index và phiên bản, InnoDB đặt next-key lock `(20, 30]` hoặc chỉ gap lock trước 30.
3. T2 muốn `INSERT room_id = 22`. Trước khi chèn, T2 phải xin một **insert intention lock** trên khe `(20, 30)`. Khóa này xung đột với gap lock của T1, nên T2 **chờ** tới khi T1 kết thúc.

Nhờ vậy, nếu T1 chạy lại cùng câu `FOR UPDATE`, nó chắc chắn thấy cùng tập dòng: phantom bị chặn. Chú ý điểm quan trọng: **khóa phụ thuộc vào index được dùng**. Nếu không có index trên `room_id`, InnoDB phải quét clustered index và khóa **mọi bản ghi và mọi khe** đã quét, gần như khóa cả bảng.

**Gap lock không xung đột với nhau.** Hai transaction có thể cùng giữ gap lock trên một khe, vì mục đích của gap lock chỉ là ngăn insert. Điều này dẫn đến một mẫu deadlock kinh điển:
:::
:::en
## 9. InnoDB next-key locks: locking the "gaps"

How do you lock a row that **doesn't exist yet**? InnoDB's answer is to lock on the **index**, not on abstract "rows". An index is a sorted list of keys, so between any two adjacent keys there's a **gap**. Lock that gap and nobody can insert a value falling into it.

Example: table `bookings` has an index on `room_id` with values 10, 20, 30. The gaps are `(-∞, 10)`, `(10, 20)`, `(20, 30)`, `(30, +∞)`. A **next-key lock** on record 20 locks the half-open range `(10, 20]`: the gap before it plus the record itself.

T1 runs `SELECT * FROM bookings WHERE room_id BETWEEN 15 AND 25 FOR UPDATE` at Repeatable Read:
1. InnoDB scans the index from position 15. It meets record 20 and takes a next-key lock on `(10, 20]`.
2. It continues and meets record 30, which is outside the condition. It still has to lock the gap `(20, 30)` so nobody inserts 22 or 25; depending on index type and version, InnoDB takes a next-key lock on `(20, 30]` or just a gap lock before 30.
3. T2 wants to `INSERT room_id = 22`. Before inserting, T2 must acquire an **insert intention lock** on the gap `(20, 30)`. That conflicts with T1's gap lock, so T2 **waits** until T1 finishes.

So if T1 reruns the same `FOR UPDATE` query, it is guaranteed to see the same set of rows: phantoms are prevented. The crucial point: **locks depend on the index used**. Without an index on `room_id`, InnoDB scans the clustered index and locks **every record and every gap** it scans, nearly locking the whole table.

**Gap locks don't conflict with each other.** Two transactions can both hold a gap lock on the same gap, because a gap lock's only purpose is to block inserts. That leads to a classic deadlock pattern:
:::

```mermaid
sequenceDiagram
    participant T1
    participant Gap as "Gap (20, 30) in room_id index"
    participant T2
    T1->>Gap: SELECT WHERE room_id = 25 FOR UPDATE, no row, gap lock
    T2->>Gap: SELECT WHERE room_id = 25 FOR UPDATE, gap lock also granted
    T1->>Gap: INSERT room_id = 25, needs insert intention
    Gap-->>T1: blocked by T2 gap lock, wait
    T2->>Gap: INSERT room_id = 25, needs insert intention
    Gap-->>T2: blocked by T1 gap lock
    Note over T1,T2: Cycle detected, InnoDB rolls back one (error 1213)
```

:::vi
Đây đúng là mẫu "kiểm tra chưa có thì chèn" (check-then-insert) mà nhiều người tưởng đã an toàn nhờ `FOR UPDATE`. Nó an toàn về **dữ liệu** (không trùng), nhưng sinh deadlock dưới tải. Lời giải sạch hơn thường là **unique constraint** và bắt lỗi trùng khóa, hoặc `INSERT ... ON DUPLICATE KEY UPDATE`.

## 10. SSI bên trong PostgreSQL: phát hiện write skew

Snapshot isolation chỉ phát hiện xung đột **ghi–ghi** trên cùng một dòng. Write skew không có xung đột đó, nên Serializable của PostgreSQL theo dõi thêm một loại quan hệ: **rw-dependency** (phụ thuộc đọc–ghi). T1 có rw-dependency tới T2 khi T1 **đọc** một dữ liệu mà T2 **ghi** một phiên bản mới, và T1 không thấy phiên bản đó vì snapshot. Ý nghĩa: trong bất kỳ thứ tự tuần tự tương đương nào, T1 phải đứng **trước** T2.

Cơ chế từng bước:
1. Mỗi lần đọc ở Serializable, PostgreSQL ghi lại **SIRead lock** trên những gì đã đọc: tuple, page, hoặc cả quan hệ (độ thô tăng dần khi đọc nhiều). Khóa này **không chặn ai**, nó chỉ là dấu vết "tôi đã đọc chỗ này".
2. Mỗi lần ghi, PostgreSQL kiểm tra xem có transaction đồng thời nào giữ SIRead lock trên chỗ đó không. Nếu có, ghi nhận một cạnh rw-dependency.
3. Lý thuyết SSI chứng minh rằng mọi lịch chạy không tuần tự hóa được dưới snapshot isolation đều chứa một "cấu trúc nguy hiểm": hai cạnh rw-dependency **liên tiếp** đi qua một transaction ở giữa (T_in → T_pivot → T_out), kèm điều kiện về thứ tự commit.
4. Khi phát hiện cấu trúc này, PostgreSQL hủy một transaction với lỗi `40001`, lúc ghi hoặc lúc `COMMIT`. Vì chỉ dựa trên dấu hiệu cần (không phải đủ), có thể hủy oan (false positive).

Áp vào ví dụ bác sĩ trực: T1 đọc dòng của An và Bình, rồi ghi dòng An. T2 đọc cả hai, rồi ghi dòng Bình. T1 đọc dòng Bình mà T2 ghi nên có cạnh T1 → T2; T2 đọc dòng An mà T1 ghi nên có cạnh T2 → T1. Hai cạnh tạo thành vòng, không có thứ tự tuần tự nào đúng.
:::
:::en
This is exactly the "check it doesn't exist, then insert" pattern many people think `FOR UPDATE` makes safe. It is safe for the **data** (no duplicates), but it deadlocks under load. The cleaner fix is usually a **unique constraint** and catching the duplicate-key error, or `INSERT ... ON DUPLICATE KEY UPDATE`.

## 10. SSI inside PostgreSQL: detecting write skew

Snapshot isolation only detects **write–write** conflicts on the same row. Write skew has no such conflict, so PostgreSQL's Serializable tracks another kind of relationship: the **rw-dependency** (read–write dependency). T1 has an rw-dependency on T2 when T1 **reads** data that T2 **writes** a new version of, and T1 doesn't see that version because of its snapshot. Meaning: in any equivalent serial order, T1 must come **before** T2.

Step by step:
1. Every read at Serializable records an **SIRead lock** on what was read: a tuple, a page, or a whole relation (coarser as more is read). These locks **block nobody**; they're just a trace saying "I read this".
2. Every write checks whether any concurrent transaction holds an SIRead lock on that spot. If so, it records an rw-dependency edge.
3. SSI theory proves that every non-serializable schedule under snapshot isolation contains a "dangerous structure": two **consecutive** rw-dependency edges through a middle transaction (T_in → T_pivot → T_out), plus a condition on commit order.
4. When it detects that structure, PostgreSQL aborts one transaction with `40001`, at a write or at `COMMIT`. Because the test is a necessary rather than sufficient condition, it can abort transactions that were actually fine (false positives).

Apply it to the on-call doctors: T1 reads An's and Binh's rows, then writes An's. T2 reads both, then writes Binh's. T1 read Binh's row, which T2 wrote, giving T1 → T2; T2 read An's row, which T1 wrote, giving T2 → T1. The two edges form a cycle, and no serial order is correct.
:::

```mermaid
sequenceDiagram
    participant T1 as T1 (An leaves)
    participant DB as PostgreSQL SSI
    participant T2 as T2 (Binh leaves)
    T1->>DB: SELECT count on call, SIRead locks on An and Binh rows
    T2->>DB: SELECT count on call, SIRead locks on An and Binh rows
    DB-->>T1: 2
    DB-->>T2: 2
    T1->>DB: UPDATE An off call
    Note over DB: T2 read An row, edge T2 to T1
    T2->>DB: UPDATE Binh off call
    Note over DB: T1 read Binh row, edge T1 to T2, dangerous structure
    T1->>DB: COMMIT ok
    T2->>DB: COMMIT
    DB-->>T2: ERROR 40001, retry sees count 1 and refuses
```

:::vi
Khi T2 chạy lại, snapshot mới thấy chỉ còn một người trực, logic ứng dụng từ chối cho nghỉ. Bất biến được giữ mà không cần ai nghĩ ra phải khóa dòng nào. Cái giá: phải có retry, và tỷ lệ hủy tăng khi transaction đọc nhiều (SIRead lock bị "nâng cấp" từ tuple lên page hay cả bảng, nên va chạm giả nhiều hơn). Index tốt giúp SSI chính xác hơn vì transaction đọc ít dữ liệu hơn.
:::
:::en
When T2 retries, its new snapshot shows only one doctor on call, and the application logic refuses the leave. The invariant holds without anyone working out which rows to lock. The cost: retries are mandatory, and abort rates climb when transactions read a lot (SIRead locks get "promoted" from tuples to pages or whole tables, causing more false conflicts). Good indexes make SSI more precise because transactions read less data.
:::

:::vi
## 11. Khóa tường minh: chọn đúng công cụ

Thay vì nâng isolation level cho cả transaction, thường hiệu quả hơn là giữ Read Committed và **khóa đúng chỗ cần thiết**:

- **`SELECT ... FOR UPDATE`:** khóa ghi các dòng đọc được; transaction khác muốn sửa hoặc `FOR UPDATE` các dòng đó phải chờ. Dùng cho read-modify-write.
- **`SELECT ... FOR SHARE`:** khóa chia sẻ: người khác đọc kèm khóa chia sẻ được, nhưng không sửa được.
- **`NOWAIT`:** báo lỗi ngay thay vì chờ. **`SKIP LOCKED`:** bỏ qua các dòng đang bị khóa, rất hợp với hàng đợi công việc (xem [Background job](#/backend/junior/background-jobs)).
- PostgreSQL có thêm `FOR NO KEY UPDATE` (mức mà `UPDATE` thường tự lấy khi không sửa cột khóa), nhẹ hơn `FOR UPDATE` với khóa ngoại.
- **Atomic update:** `UPDATE ... SET stock = stock - 1 WHERE id = ? AND stock > 0` và kiểm tra số dòng bị ảnh hưởng. Không cần khóa riêng, đây thường là lời giải đơn giản nhất.
- **Ràng buộc trong database:** unique constraint, `CHECK (stock >= 0)`, và với PostgreSQL là **exclusion constraint** (ví dụ cấm hai booking cùng phòng có khoảng thời gian chồng nhau). Database tự đảm bảo bất biến, bất kể isolation level.
- **Advisory lock** (PostgreSQL `pg_advisory_xact_lock`, MySQL `GET_LOCK`): khóa theo một khóa logic do ứng dụng tự đặt, ví dụ khóa theo `user_id`.
- **Optimistic locking** với cột `version`: xem [Ghi đồng thời: optimistic và pessimistic locking](#/backend/middle/concurrency-control).

**Chống write skew khi không dùng Serializable:** write skew xảy ra vì hai transaction **đọc** cùng một tiền đề nhưng **ghi** vào các dòng khác nhau. Cách sửa là biến nó thành xung đột ghi: `SELECT ... FOR UPDATE` **chính các dòng làm tiền đề** (tất cả bác sĩ đang trực của ca đó), hoặc khóa một dòng "cha" chung (dòng `shifts` của ca trực), hoặc dùng ràng buộc. Khi tiền đề là **sự vắng mặt** của dòng (chưa có booking nào), không có dòng nào để khóa; khi đó dùng unique/exclusion constraint, khóa dòng cha, hoặc Serializable.
:::
:::en
## 11. Explicit locking: choosing the right tool

Rather than raising the isolation level for a whole transaction, it's often better to stay on Read Committed and **lock exactly where needed**:

- **`SELECT ... FOR UPDATE`:** write-locks the rows read; other transactions wanting to modify or `FOR UPDATE` them must wait. Use it for read-modify-write.
- **`SELECT ... FOR SHARE`:** a shared lock: others can also take shared locks but can't modify.
- **`NOWAIT`:** error immediately instead of waiting. **`SKIP LOCKED`:** skip locked rows, ideal for job queues (see [Background jobs](#/backend/junior/background-jobs)).
- PostgreSQL also has `FOR NO KEY UPDATE` (what a regular `UPDATE` takes when no key column changes), lighter than `FOR UPDATE` with respect to foreign keys.
- **Atomic update:** `UPDATE ... SET stock = stock - 1 WHERE id = ? AND stock > 0` and check the affected row count. No separate lock needed; often the simplest solution.
- **Database constraints:** unique constraints, `CHECK (stock >= 0)`, and in PostgreSQL **exclusion constraints** (e.g. forbid two bookings of the same room with overlapping time ranges). The database enforces the invariant regardless of isolation level.
- **Advisory locks** (PostgreSQL `pg_advisory_xact_lock`, MySQL `GET_LOCK`): lock on an application-defined logical key, e.g. per `user_id`.
- **Optimistic locking** with a `version` column: see [Concurrent writes: optimistic and pessimistic locking](#/backend/middle/concurrency-control).

**Preventing write skew without Serializable:** write skew happens because two transactions **read** the same premise but **write** different rows. The fix is to turn it into a write conflict: `SELECT ... FOR UPDATE` **the rows forming the premise** (all on-call doctors for that shift), lock a shared "parent" row (the `shifts` row), or use a constraint. When the premise is the **absence** of rows (no booking exists yet), there's nothing to lock; then use a unique/exclusion constraint, lock a parent row, or use Serializable.
:::

```sql
-- Write skew fixed by locking the premise rows (works on Read Committed)
BEGIN;
SELECT id FROM doctors
WHERE shift_id = 42 AND on_call = true
FOR UPDATE;                         -- the concurrent transaction now waits here

-- application checks: count >= 2 ?
UPDATE doctors SET on_call = false WHERE id = :me AND shift_id = 42;
COMMIT;

-- PostgreSQL: forbid overlapping bookings for the same room, at the schema level
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE bookings ADD CONSTRAINT no_overlap
  EXCLUDE USING gist (room_id WITH =, during WITH &&);   -- during is a tstzrange
```

```ts
// Serializable / Repeatable Read in PostgreSQL require retrying on 40001
async function withSerializableRetry<T>(fn: (tx: PoolClient) => Promise<T>, maxAttempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const tx = await pool.connect()
    try {
      await tx.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
      const result = await fn(tx)
      await tx.query('COMMIT')
      return result
    } catch (err: any) {
      await tx.query('ROLLBACK').catch(() => {})
      // 40001 = serialization_failure, 40P01 = deadlock_detected
      const retryable = err.code === '40001' || err.code === '40P01'
      if (!retryable || attempt >= maxAttempts) throw err
      await new Promise((r) => setTimeout(r, 2 ** attempt * 10 + Math.random() * 20)) // backoff + jitter
    } finally {
      tx.release()
    }
  }
}
```

:::vi
## 12. Deadlock

**Deadlock** xảy ra khi T1 giữ khóa A và chờ khóa B, trong khi T2 giữ khóa B và chờ khóa A. Cả PostgreSQL và InnoDB đều **tự phát hiện** và hủy một transaction (PostgreSQL trả lỗi `40P01`; MySQL trả lỗi 1213 và rollback transaction bị chọn). Database không tránh được deadlock thay bạn; ứng dụng phải:
- **Khóa theo thứ tự nhất quán**, ví dụ chuyển tiền luôn khóa tài khoản có `id` nhỏ hơn trước.
- **Giữ transaction ngắn**, không gọi API bên ngoài hay chờ người dùng khi đang giữ khóa.
- **Retry** transaction bị hủy vì deadlock.
- Với InnoDB, nhớ rằng gap lock có thể gây deadlock ngay cả khi các transaction không đụng cùng một dòng đã tồn tại. Có index phù hợp giúp InnoDB khóa ít dòng hơn: `UPDATE` không có index phải quét và khóa rất nhiều bản ghi.
:::
:::en
## 12. Deadlocks

A **deadlock** occurs when T1 holds lock A and waits for B, while T2 holds B and waits for A. Both PostgreSQL and InnoDB **detect it automatically** and abort one transaction (PostgreSQL returns `40P01`; MySQL returns error 1213 and rolls back the victim). The database can't prevent deadlocks for you; the application should:
- **Lock in a consistent order**, e.g. a transfer always locks the account with the smaller `id` first.
- **Keep transactions short**, never calling external APIs or waiting on users while holding locks.
- **Retry** transactions aborted by deadlocks.
- With InnoDB, remember gap locks can deadlock even when transactions don't touch the same existing row. Good indexes help InnoDB lock fewer records: an `UPDATE` without a usable index scans and locks a great many.
:::

:::vi
## 13. Chọn isolation level trong thực tế

- **Đa số ứng dụng giữ mặc định** (PostgreSQL Read Committed, MySQL Repeatable Read), rồi xử lý các điểm nóng bằng atomic update, `FOR UPDATE`, ràng buộc và optimistic locking. Phải **biết mặc định của database mình** vì hai database khác nhau.
- **Serializable** phù hợp khi bất biến nghiệp vụ phức tạp, khó khóa tay đúng mọi chỗ (tài chính, đặt chỗ). Với PostgreSQL, SSI khá thực dụng nếu transaction ngắn và có retry. Transaction chỉ đọc có thể khai báo `READ ONLY` (và `DEFERRABLE` cho báo cáo dài) để giảm khả năng bị hủy.
- **Repeatable Read** hữu ích cho báo cáo cần nhiều câu query nhìn cùng một snapshot nhất quán.
- **Retry phải bao quanh cả transaction**, chạy lại cả phần logic đọc, không chỉ câu lệnh bị lỗi. Và chỉ retry an toàn khi transaction không có tác dụng phụ bên ngoài (gửi email, gọi thanh toán) bên trong nó.
- **ORM:** biết cách ORM của bạn đặt isolation level và `FOR UPDATE` (ví dụ Prisma có tùy chọn `isolationLevel` cho interactive transaction; TypeORM có `setLock('pessimistic_write')`), và xác nhận bằng log SQL.
:::
:::en
## 13. Choosing an isolation level in practice

- **Most applications keep the default** (PostgreSQL Read Committed, MySQL Repeatable Read) and handle hot spots with atomic updates, `FOR UPDATE`, constraints and optimistic locking. You must **know your database's default**, because the two differ.
- **Serializable** fits when business invariants are complex and hard to lock correctly by hand (finance, reservations). In PostgreSQL, SSI is quite practical with short transactions and retries. Read-only transactions can declare `READ ONLY` (and `DEFERRABLE` for long reports) to reduce aborts.
- **Repeatable Read** is useful for reports where several queries must see one consistent snapshot.
- **Retries must wrap the whole transaction**, rerunning the read logic too, not just the failed statement. And retrying is only safe when the transaction has no external side effects (sending email, charging a card) inside it.
- **ORMs:** know how yours sets isolation levels and `FOR UPDATE` (e.g. Prisma has an `isolationLevel` option for interactive transactions; TypeORM has `setLock('pessimistic_write')`), and confirm with the SQL log.
:::

:::vi
## 14. Lỗi hay gặp

- Tưởng "đã bọc trong transaction" là an toàn với race condition. Ở Read Committed, transaction không chặn lost update hay write skew.
- Tưởng MySQL Repeatable Read chặn lost update như PostgreSQL.
- Dùng Serializable/Repeatable Read ở PostgreSQL mà không có retry, nên người dùng thấy lỗi 500 khi tải cao.
- Kiểm tra bằng `SELECT` thường rồi mới `INSERT`/`UPDATE` (check-then-act) mà không có ràng buộc hay khóa.
- Giữ transaction mở trong khi gọi API bên ngoài, gây giữ khóa lâu, deadlock, và bloat.
- Khóa nhiều dòng theo thứ tự khác nhau ở các luồng code khác nhau, gây deadlock.
:::
:::en
## 14. Common mistakes

- Believing "it's in a transaction" makes it race-safe. At Read Committed, a transaction doesn't stop lost updates or write skew.
- Assuming MySQL Repeatable Read prevents lost updates like PostgreSQL does.
- Using Serializable/Repeatable Read in PostgreSQL without retries, so users see 500s under load.
- Checking with a plain `SELECT` before `INSERT`/`UPDATE` (check-then-act) with no constraint or lock.
- Holding a transaction open while calling external APIs, causing long lock holds, deadlocks and bloat.
- Locking several rows in different orders in different code paths, causing deadlocks.
:::

:::vi
## 15. Câu hỏi phỏng vấn
:::
:::en
## 15. Interview questions
:::

<details>
<summary>Q1. Phân biệt non-repeatable read và phantom read / Non-repeatable read vs phantom read?</summary>

:::vi
Non-repeatable read là khi đọc lại **cùng một dòng** trong một transaction và thấy giá trị khác, vì transaction khác đã sửa dòng đó và commit. Phantom là khi chạy lại **cùng một điều kiện** và tập dòng thỏa điều kiện thay đổi, vì transaction khác đã insert hoặc delete dòng khớp điều kiện. Khác biệt này quan trọng vì cách chặn khác nhau: chặn non-repeatable read chỉ cần giữ ổn định các dòng đã đọc, còn chặn phantom phải "khóa" được cả những dòng chưa tồn tại, đó là lý do InnoDB cần gap lock, còn PostgreSQL thì dựa vào snapshot.
:::
:::en
A non-repeatable read is rereading **the same row** within a transaction and seeing a different value, because another transaction modified it and committed. A phantom is rerunning **the same condition** and getting a different set of rows, because another transaction inserted or deleted matching rows. The distinction matters because they're prevented differently: stopping non-repeatable reads just means keeping already-read rows stable, while stopping phantoms means "locking" rows that don't exist yet, which is why InnoDB needs gap locks and PostgreSQL relies on snapshots.
:::

</details>

<details>
<summary>Q2. Write skew là gì? Repeatable Read có chặn được không? / What is write skew, and does Repeatable Read prevent it?</summary>

:::vi
Write skew là khi hai transaction đọc cùng một tiền đề, mỗi bên quyết định dựa trên tiền đề đó và ghi vào **các dòng khác nhau**, nên không có xung đột ghi, nhưng kết quả chung vi phạm bất biến. Ví dụ hai bác sĩ cùng xin nghỉ, mỗi người thấy còn hai người trực, và cuối cùng không ai trực. Repeatable Read ở cả PostgreSQL lẫn MySQL đều **không chặn** được, vì snapshot isolation chỉ phát hiện xung đột khi hai bên ghi cùng một dòng. Cách chặn: dùng Serializable (PostgreSQL SSI sẽ hủy một transaction), hoặc `SELECT ... FOR UPDATE` các dòng làm tiền đề, khóa một dòng cha chung, hoặc dùng ràng buộc trong database như unique hay exclusion constraint.
:::
:::en
Write skew is when two transactions read the same premise, each decides based on it and writes to **different rows**, so there's no write conflict, yet the combined result violates an invariant. For example, two doctors request leave, each sees two on call, and in the end nobody is. Repeatable Read in both PostgreSQL and MySQL **doesn't prevent** it, because snapshot isolation only detects conflicts when both write the same row. Fixes: Serializable (PostgreSQL SSI aborts one transaction), `SELECT ... FOR UPDATE` on the premise rows, locking a shared parent row, or a database constraint like a unique or exclusion constraint.
:::

</details>

<details>
<summary>Q3. Dự đoán kết quả: hai transaction cùng trừ tồn kho / Predict the outcome: two transactions decrement stock</summary>

```sql
-- stock = 10 initially. Both sessions run concurrently, interleaved as shown.
-- T1: BEGIN; SELECT stock FROM products WHERE id = 1;   -- app computes 10 - 1
-- T2: BEGIN; SELECT stock FROM products WHERE id = 1;   -- app computes 10 - 1
-- T1: UPDATE products SET stock = 9 WHERE id = 1; COMMIT;
-- T2: UPDATE products SET stock = 9 WHERE id = 1; COMMIT;
```

:::vi
Ở PostgreSQL Read Committed và MySQL InnoDB (cả Read Committed lẫn Repeatable Read mặc định): cả hai commit thành công, `stock = 9`, bán hai mà chỉ trừ một, đây là lost update. Ở PostgreSQL Repeatable Read hoặc Serializable: câu `UPDATE` của T2 bị lỗi `could not serialize access due to concurrent update` vì dòng đã bị T1 sửa sau khi T2 chụp snapshot; T2 phải retry và lần sau đọc được 9. Ở MySQL Serializable, `SELECT` giữ shared lock nên hai bên chặn nhau khi update, thành deadlock, một bên bị rollback. Cách sửa đơn giản nhất ở mọi level: `UPDATE products SET stock = stock - 1 WHERE id = 1 AND stock > 0` và kiểm tra số dòng bị ảnh hưởng, hoặc `SELECT ... FOR UPDATE`.
:::
:::en
On PostgreSQL Read Committed and MySQL InnoDB (both Read Committed and the default Repeatable Read): both commit successfully and `stock = 9`; two sold, one decremented, a lost update. On PostgreSQL Repeatable Read or Serializable: T2's `UPDATE` fails with `could not serialize access due to concurrent update`, because T1 modified the row after T2's snapshot; T2 must retry and will then read 9. On MySQL Serializable, the `SELECT`s hold shared locks, so the updates block each other into a deadlock and one is rolled back. The simplest fix at any level: `UPDATE products SET stock = stock - 1 WHERE id = 1 AND stock > 0` and check the affected row count, or `SELECT ... FOR UPDATE`.
:::

</details>

<details>
<summary>Q4. Repeatable Read của PostgreSQL và MySQL khác nhau thế nào? / How do PostgreSQL's and MySQL's Repeatable Read differ?</summary>

:::vi
Cả hai đều dựa trên MVCC snapshot cho đọc thường, nên không có non-repeatable read hay phantom với `SELECT` thường. Khác biệt chính: PostgreSQL là snapshot isolation thuần, mọi câu lệnh kể cả `UPDATE` đều nhìn snapshot, và nếu sửa một dòng đã bị transaction khác sửa rồi commit thì báo lỗi serialization, nên lost update bị chặn nhưng cần retry. InnoDB thì `UPDATE`, `DELETE` và locking read đọc phiên bản mới nhất chứ không phải snapshot, không báo lỗi khi dòng đã bị sửa, nên lost update vẫn xảy ra; bù lại nó dùng next-key lock và gap lock để chặn phantom cho locking read, đổi lại dễ deadlock hơn. Ngoài ra Repeatable Read là mặc định của InnoDB, còn PostgreSQL mặc định Read Committed.
:::
:::en
Both use MVCC snapshots for plain reads, so plain `SELECT`s see no non-repeatable reads or phantoms. The main difference: PostgreSQL is pure snapshot isolation, where every statement including `UPDATE` sees the snapshot, and modifying a row that another transaction changed and committed raises a serialization error, so lost updates are prevented but you must retry. In InnoDB, `UPDATE`, `DELETE` and locking reads read the latest version rather than the snapshot and don't error when the row has changed, so lost updates still happen; instead it uses next-key and gap locks to prevent phantoms for locking reads, at the cost of more deadlocks. Also, Repeatable Read is InnoDB's default, while PostgreSQL defaults to Read Committed.
:::

</details>

<details>
<summary>Q5. Serializable của PostgreSQL hoạt động thế nào và cần lưu ý gì? / How does PostgreSQL's Serializable work and what should you watch for?</summary>

:::vi
PostgreSQL dùng Serializable Snapshot Isolation. Mỗi transaction vẫn đọc từ snapshot như Repeatable Read, nhưng database theo dõi thêm các quan hệ đọc–ghi giữa những transaction đồng thời bằng các predicate lock không chặn. Khi phát hiện một chuỗi phụ thuộc có thể khiến kết quả không tương đương với bất kỳ thứ tự tuần tự nào, nó hủy một transaction với lỗi `40001`. Ưu điểm là không có chờ khóa thêm và không phải tự nghĩ chỗ nào cần khóa. Lưu ý: ứng dụng bắt buộc phải retry toàn bộ transaction; có thể có false positive nên tỷ lệ hủy tăng khi transaction dài hoặc tải cao; nên giữ transaction ngắn, đánh dấu `READ ONLY` khi chỉ đọc, và có index tốt vì quét nhiều dữ liệu làm predicate lock thô hơn, tăng khả năng bị hủy.
:::
:::en
PostgreSQL uses Serializable Snapshot Isolation. Each transaction still reads from a snapshot as in Repeatable Read, but the database also tracks read–write dependencies between concurrent transactions using non-blocking predicate locks. When it detects a dependency chain that could make the result unequal to any serial order, it aborts one transaction with `40001`. The upside is no extra lock waits and no need to work out where to lock by hand. Watch out: the app must retry whole transactions; there can be false positives, so abort rates climb with long transactions or high load; keep transactions short, mark read-only ones `READ ONLY`, and have good indexes, since scanning lots of data makes predicate locks coarser and aborts more likely.
:::

</details>

:::vi
## 16. Tóm tắt

- Năm hiện tượng: dirty read, non-repeatable read, phantom, lost update, write skew.
- Chuẩn SQL chỉ quy định mức tối thiểu; PostgreSQL và InnoDB cài đặt khác nhau.
- PostgreSQL: không có dirty read; Read Committed (mặc định) snapshot theo câu lệnh; Repeatable Read là snapshot isolation, chặn lost update bằng lỗi `40001`; Serializable là SSI.
- InnoDB: Repeatable Read (mặc định) dùng snapshot cho đọc thường, next-key lock cho locking read; không chặn lost update; Serializable biến `SELECT` thành `FOR SHARE`.
- Write skew chỉ bị chặn bởi Serializable, khóa các dòng tiền đề, hoặc ràng buộc.
- Ưu tiên atomic update, ràng buộc, `FOR UPDATE` đúng chỗ; luôn có retry cho `40001` và deadlock.
- Giữ transaction ngắn, khóa theo thứ tự nhất quán.
:::
:::en
## 16. Summary

- Five anomalies: dirty read, non-repeatable read, phantom, lost update, write skew.
- The SQL standard sets minimums; PostgreSQL and InnoDB implement levels differently.
- PostgreSQL: no dirty reads ever; Read Committed (default) snapshots per statement; Repeatable Read is snapshot isolation that prevents lost updates via `40001` errors; Serializable is SSI.
- InnoDB: Repeatable Read (default) uses snapshots for plain reads and next-key locks for locking reads; doesn't prevent lost updates; Serializable turns `SELECT` into `FOR SHARE`.
- Write skew is prevented only by Serializable, locking the premise rows, or constraints.
- Prefer atomic updates, constraints and targeted `FOR UPDATE`; always retry on `40001` and deadlocks.
- Keep transactions short and lock in a consistent order.
:::
