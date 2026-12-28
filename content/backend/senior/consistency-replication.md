---
title_vi: "Replication và consistency: replication lag, read-your-writes"
title_en: "Replication and consistency: replication lag, read-your-writes"
summary_vi: Có bản sao dữ liệu nghĩa là các bản sao có lúc không giống nhau. Bài này mổ xẻ cách log được chuyển từ primary sang replica từng bước, commit đồng bộ và bất đồng bộ chờ gì, replication lag sinh ra ở đâu, cách hiện thực read-your-writes và monotonic reads, quorum hoạt động ra sao, và trình tự failover cùng split-brain.
summary_en: Having copies of data means the copies sometimes disagree. This takes apart how the log travels from primary to replica step by step, what synchronous and asynchronous commits wait for, where replication lag comes from, how to implement read-your-writes and monotonic reads, how quorums work, and the failover sequence and split-brain.
tags: replication, consistency, postgresql, mysql, distributed-systems, interview
---

:::vi
## 1. Vấn đề: bản sao không bao giờ đồng bộ tức thời

Bài [Scale hệ thống](#/backend/senior/scaling) giới thiệu replication như cách scale đọc và tăng sẵn sàng. Bài này trả lời câu hỏi khó hơn: **khi có nhiều bản sao, client nhìn thấy dữ liệu gì, và hệ thống đảm bảo được gì?**

Tình huống thật:
- User đổi mật khẩu, trang tiếp theo đọc từ replica nói "mật khẩu cũ".
- User đăng bình luận, F5 không thấy, F5 lần nữa thấy, F5 lần ba lại mất (mỗi lần đọc rơi vào một replica có độ trễ khác nhau).
- Primary chết, replica được promote nhưng thiếu vài giây giao dịch cuối: các đơn hàng đã báo "thành công" cho khách biến mất.
- Mạng chia cắt, hai node cùng nghĩ mình là primary và cùng nhận ghi (split-brain).

Cả bốn tình huống có chung một gốc: **thay đổi được tạo ra ở một nơi và phải đi qua mạng tới nơi khác**. Quãng đường đó tốn thời gian và có thể đứt giữa chừng. Muốn trả lời đúng trong phỏng vấn senior, bạn phải biết thay đổi đi qua những chặng nào, commit chờ chặng nào, và mỗi chặng hỏng thì mất gì. Đó là nội dung của các phần dưới.
:::
:::en
## 1. The problem: copies are never instantly in sync

[Scaling](#/backend/senior/scaling) introduced replication as a way to scale reads and improve availability. This article answers the harder question: **with multiple copies, what data does a client see, and what can the system guarantee?**

Real situations:
- A user changes their password, the next page reads from a replica and says "old password".
- A user posts a comment, refreshes and doesn't see it, refreshes again and sees it, refreshes a third time and it's gone (each read lands on a replica with a different lag).
- The primary dies, a replica is promoted but is missing the last few seconds of transactions: orders customers were told "succeeded" vanish.
- A network partition makes two nodes both believe they're primary and both accept writes (split-brain).

All four share one root: **a change is created in one place and has to travel over the network to another**. That trip takes time and can break halfway. To answer well in a senior interview you need to know which stages the change passes through, which stage a commit waits for, and what is lost when each stage fails. That is what the sections below cover.
:::

:::vi
## 2. Bên dưới: replication thực chất là gửi log

Database không gửi "bảng" sang replica. Nó gửi **log thay đổi**, thứ nó vốn đã ghi để chống mất dữ liệu khi sập.

**Write-ahead log (WAL).** Trước khi sửa trang dữ liệu trên đĩa, PostgreSQL ghi một bản mô tả thay đổi vào WAL và flush xuống đĩa. Nếu server sập, lúc khởi động lại nó đọc WAL và làm lại (redo) các thay đổi chưa kịp vào file dữ liệu. Mỗi vị trí trong WAL có một địa chỉ tăng dần gọi là **LSN** (log sequence number). Ý tưởng then chốt: nếu một máy khác nhận đúng dòng WAL đó và cũng "redo" nó, máy đó sẽ có cùng dữ liệu. Đó chính là **physical streaming replication**.

Trình tự một thay đổi đi từ primary sang replica trong PostgreSQL:

1. Client chạy `INSERT ... ; COMMIT`. Backend process trên primary ghi bản ghi WAL vào bộ đệm WAL, đến lúc commit thì flush WAL xuống đĩa cục bộ. LSN của commit, giả sử là `0/5000100`.
2. Tiến trình **walsender** trên primary (mỗi replica một walsender) đọc WAL mới và đẩy qua kết nối TCP đã mở sẵn tới replica. Đây là "sent".
3. Tiến trình **walreceiver** trên replica nhận dữ liệu, ghi vào file WAL của replica (đã vào OS, chưa chắc xuống đĩa: "write"), rồi fsync ("flush").
4. Tiến trình **startup** trên replica (tiến trình recovery) đọc WAL đã nhận và áp dụng lên trang dữ liệu: "replay". Chỉ sau bước này, một query đọc trên replica mới thấy dòng mới.
5. Walreceiver định kỳ gửi phản hồi về primary: "tôi đã write tới LSN X, flush tới Y, replay tới Z". Primary hiển thị các số này trong `pg_stat_replication` (`sent_lsn`, `write_lsn`, `flush_lsn`, `replay_lsn`), và dùng chúng để quyết định commit đồng bộ đã được phép trả về chưa.

Bốn mốc sent, write, flush, replay là chìa khóa để hiểu cả phần đồng bộ lẫn lag. Lag không phải một con số mà là **khoảng cách giữa các mốc này**.

**Các kiểu log khác:**
- **Logical replication** (PostgreSQL publication/subscription, các công cụ CDC như Debezium): giải mã WAL thành sự kiện "dòng này được insert/update/delete" theo từng bảng. Linh hoạt hơn (khác phiên bản, chỉ một số bảng, sang hệ khác) nhưng không sao chép DDL và tốn công giải mã hơn.
- **MySQL binlog**: định dạng `STATEMENT` (gửi câu SQL, rẻ nhưng nguy hiểm với hàm không tất định như `NOW()`, `UUID()`), `ROW` (gửi giá trị dòng trước và sau, an toàn, là mặc định ở các bản hiện đại) hoặc `MIXED`. Trên replica, một luồng I/O (receiver) nhận binlog và ghi vào **relay log**, rồi luồng SQL (applier) áp dụng relay log. Hai luồng này tương ứng với chặng "write" và "replay" của PostgreSQL.
:::
:::en
## 2. Underneath: replication is really log shipping

A database doesn't send "tables" to a replica. It sends its **change log**, which it already writes to survive crashes.

**Write-ahead log (WAL).** Before changing a data page on disk, PostgreSQL writes a description of the change to the WAL and flushes it to disk. If the server crashes, on restart it reads the WAL and redoes changes that hadn't reached the data files yet. Every position in the WAL has an increasing address called the **LSN** (log sequence number). The key idea: if another machine receives exactly the same WAL and also "redoes" it, that machine ends up with the same data. That is **physical streaming replication**.

The sequence of a change travelling from primary to replica in PostgreSQL:

1. A client runs `INSERT ... ; COMMIT`. The backend process on the primary writes WAL records to the WAL buffer and, at commit, flushes the WAL to the local disk. Say the commit's LSN is `0/5000100`.
2. A **walsender** process on the primary (one per replica) reads the new WAL and pushes it over an already open TCP connection to the replica. That's "sent".
3. The **walreceiver** process on the replica receives it, writes it to the replica's WAL files (handed to the OS, not necessarily on disk: "write"), then fsyncs it ("flush").
4. The **startup** process on the replica (the recovery process) reads the received WAL and applies it to data pages: "replay". Only after this step does a read query on the replica see the new row.
5. The walreceiver periodically reports back: "I've written up to LSN X, flushed to Y, replayed to Z". The primary exposes these in `pg_stat_replication` (`sent_lsn`, `write_lsn`, `flush_lsn`, `replay_lsn`) and uses them to decide whether a synchronous commit may return yet.

The four milestones sent, write, flush and replay are the key to understanding both synchronous commit and lag. Lag isn't one number; it's **the gap between these milestones**.

**Other kinds of log:**
- **Logical replication** (PostgreSQL publications/subscriptions, CDC tools like Debezium): decodes the WAL into per-table events "this row was inserted/updated/deleted". More flexible (across versions, a subset of tables, into other systems) but doesn't copy DDL and costs more decoding work.
- **MySQL binlog**: `STATEMENT` format (ships SQL text; cheap but dangerous with non-deterministic functions like `NOW()`, `UUID()`), `ROW` (ships before/after row values; safe, the default in modern versions) or `MIXED`. On the replica, an I/O (receiver) thread receives the binlog and writes a **relay log**, then the SQL (applier) thread applies it. These two threads map to PostgreSQL's "write" and "replay" stages.
:::

:::vi
Sơ đồ dưới đây vẽ lại năm bước trên theo thời gian, kèm vị trí mà mỗi mức `synchronous_commit` chờ trước khi trả lời client.
:::
:::en
The diagram below redraws the five steps over time, with the point each `synchronous_commit` level waits for before answering the client.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant P as Primary backend
    participant WS as walsender
    participant WR as Replica walreceiver
    participant SU as Replica startup (replay)
    C->>P: COMMIT
    P->>P: flush WAL locally (local)
    P->>WS: new WAL up to LSN 0/5000100
    WS->>WR: stream WAL bytes (sent)
    WR->>WR: write to OS (remote_write)
    WR->>WR: fsync (on)
    WR->>SU: WAL available
    SU->>SU: apply to data pages (remote_apply)
    WR-->>WS: feedback write, flush, replay LSN
    WS-->>P: sync standby reached required LSN
    P-->>C: COMMIT OK
```

:::vi
## 3. Các topology replication

**Single-leader (primary–replica)**: một node nhận ghi, gửi log cho các replica như phần 2. Đây là mặc định của PostgreSQL, MySQL, MongoDB replica set. Đơn giản, không có xung đột ghi vì chỉ một nơi quyết định thứ tự. Cái giá: primary là nút cổ chai ghi và cần failover khi chết. Có thể xếp tầng (cascading): replica nhận WAL từ replica khác để giảm số walsender trên primary.

**Multi-leader**: nhiều node cùng nhận ghi (thường mỗi data center một leader), đồng bộ với nhau bất đồng bộ. Ghi gần user và chịu được mất cả một data center. Cái giá là **xung đột ghi**: hai nơi cùng sửa một bản ghi trước khi biết về nhau. Giải bằng last-write-wins (một thay đổi bị mất im lặng, lại phụ thuộc vào đồng hồ không chính xác giữa các máy), merge theo nghiệp vụ, hoặc cấu trúc dữ liệu tự hội tụ (CRDT). Chỉ dùng khi thật sự cần.

**Leaderless**: client ghi và đọc trực tiếp với nhiều node, dùng **quorum** (phong cách Dynamo; Cassandra dựa trên ý tưởng này). Không cần failover vì không có leader, nhưng logic nhất quán phức tạp hơn (phần 8).

Với phần lớn hệ thống nghiệp vụ dùng PostgreSQL hoặc MySQL, câu trả lời là single-leader; các phần sau tập trung vào nó.
:::
:::en
## 3. Replication topologies

**Single-leader (primary–replica)**: one node takes writes and ships its log to replicas as in section 2. It's the default for PostgreSQL, MySQL and MongoDB replica sets. Simple, and free of write conflicts because only one place decides the order. The cost: the primary is the write bottleneck and needs failover when it dies. It can cascade: replicas receive WAL from other replicas to reduce the number of walsenders on the primary.

**Multi-leader**: several nodes accept writes (typically one leader per data center) and sync with each other asynchronously. Writes stay close to users and you survive losing a whole data center. The cost is **write conflicts**: two sites edit the same record before hearing about each other. Resolve with last-write-wins (one change is silently lost, and it depends on imprecise clocks across machines), business-specific merging, or self-converging data types (CRDTs). Use it only when you truly need it.

**Leaderless**: clients write to and read from several nodes directly, using **quorums** (Dynamo-style; Cassandra builds on this idea). No failover since there's no leader, but the consistency logic is more involved (section 8).

For most business systems on PostgreSQL or MySQL the answer is single-leader; the rest of this article focuses on it.
:::

:::vi
## 4. Đồng bộ và bất đồng bộ: commit chờ đến mốc nào

Với bốn mốc ở phần 2, câu hỏi "sync hay async" trở nên rất cụ thể: **primary chờ replica đạt mốc nào rồi mới trả "COMMIT OK" cho client?**

- **Bất đồng bộ (async)**: chỉ chờ flush WAL cục bộ. Nhanh nhất, replica chậm hay chết không ảnh hưởng ghi. Nhưng các giao dịch đã trả OK mà walsender chưa kịp gửi sẽ **mất** nếu primary chết và ta failover. Đây là mặc định của PostgreSQL và MySQL.
- **Đồng bộ (sync)**: chờ một replica được chỉ định đạt mốc yêu cầu. Không mất dữ liệu đã commit khi failover sang replica đó, nhưng mỗi commit thêm một vòng mạng; và nếu replica đồng bộ duy nhất chết, mọi commit bị **treo** chờ. Đặt replica đồng bộ ở region khác thì mỗi commit thêm độ trễ liên vùng.
- **Bán đồng bộ / quorum commit**: chờ **một trong số** các replica (PostgreSQL `synchronous_standby_names = 'ANY 1 (r1, r2)'`; MySQL semi-synchronous replication). Một replica chết thì vẫn còn cái khác xác nhận.

PostgreSQL cho chọn mốc qua `synchronous_commit`, và có thể đặt theo từng transaction:

:::
:::en
## 4. Synchronous vs asynchronous: which milestone a commit waits for

With the four milestones from section 2, "sync or async" becomes very concrete: **which milestone must a replica reach before the primary answers "COMMIT OK" to the client?**

- **Asynchronous**: wait only for the local WAL flush. Fastest, and slow or dead replicas don't affect writes. But transactions that were acknowledged and not yet sent by the walsender are **lost** if the primary dies and we fail over. This is the default in PostgreSQL and MySQL.
- **Synchronous**: wait for a designated replica to reach the required milestone. Committed data isn't lost when failing over to that replica, but every commit costs another round trip; and if the only synchronous replica dies, every commit **hangs** waiting. Put the sync replica in another region and every commit pays cross-region latency.
- **Semi-synchronous / quorum commit**: wait for **any one** of several replicas (PostgreSQL `synchronous_standby_names = 'ANY 1 (r1, r2)'`; MySQL semi-synchronous replication). If one replica dies, another can still acknowledge.

PostgreSQL lets you choose the milestone via `synchronous_commit`, and it can be set per transaction:
:::

| Giá trị / Value | Chờ đến / Waits for | Mất gì khi primary chết / Lost if primary dies |
|---|---|---|
| `off` | không chờ cả flush cục bộ / not even the local flush | vài giao dịch cuối, kể cả trên chính primary / last few transactions, even on the primary itself |
| `local` | flush WAL cục bộ / local WAL flush | giao dịch chưa sang replica / transactions not yet on a replica |
| `remote_write` | replica đã ghi vào OS / replica wrote to OS | chỉ mất nếu primary và OS của replica sập cùng lúc / only if primary and the replica's OS crash together |
| `on` | replica đã fsync / replica fsynced | không mất khi failover sang replica đó / nothing when failing over to that replica |
| `remote_apply` | replica đã replay / replica replayed | như `on`, và đọc trên replica thấy ngay / as `on`, plus reads on the replica see it at once |

:::vi
Lưu ý: khi không cấu hình `synchronous_standby_names`, các mức `remote_*` và `on` thực tế chỉ chờ flush cục bộ. Một chi tiết hay bị hỏi: nếu client mất kết nối hoặc hủy trong lúc primary đang chờ replica, giao dịch **đã commit cục bộ** và sẽ hiện ra sau đó. Replication đồng bộ không phải là two-phase commit; nó chỉ trì hoãn lời xác nhận.

Ở MySQL semi-sync có tham số điểm chờ: chờ replica xác nhận **trước** khi commit trên engine (kiểu "lossless", các giao dịch khác chưa thấy dữ liệu) hay **sau** khi commit (các session khác có thể đã đọc thấy một giao dịch mà nếu failover thì sẽ mất). Đây là ví dụ tốt cho việc "chờ ở mốc nào" quyết định đảm bảo.
:::
:::en
Note: if `synchronous_standby_names` isn't configured, the `remote_*` and `on` levels effectively wait only for the local flush. A frequently asked detail: if the client disconnects or cancels while the primary is waiting for the replica, the transaction **is already committed locally** and will become visible. Synchronous replication isn't two-phase commit; it only delays the acknowledgement.

MySQL semi-sync has a wait-point setting: wait for the replica's acknowledgement **before** committing in the storage engine (the "lossless" style; other transactions can't see the data yet) or **after** committing (other sessions may already have read a transaction that would be lost on failover). It's a good example of how "which milestone you wait at" determines the guarantee.
:::

```sql
-- postgresql.conf on the primary (illustrative)
-- synchronous_standby_names = 'ANY 1 (replica_a, replica_b)'

-- Per-transaction durability: strict for money, relaxed for analytics events
BEGIN;
SET LOCAL synchronous_commit = 'remote_apply'; -- wait until a sync standby has applied it
INSERT INTO payments (order_id, amount) VALUES (42, 199000);
COMMIT;

BEGIN;
SET LOCAL synchronous_commit = 'off';          -- don't even wait for the local WAL flush
INSERT INTO page_views (user_id, path) VALUES (7, '/home');
COMMIT;

-- Measure lag on the primary, per stage
SELECT application_name, state, sync_state,
       write_lag, flush_lag, replay_lag,
       pg_wal_lsn_diff(sent_lsn, replay_lsn)              AS sent_minus_replay_bytes,
       pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)  AS replay_bytes_behind
FROM pg_stat_replication;

-- On a replica: how stale is the data I'm reading?
SELECT pg_last_wal_receive_lsn(), pg_last_wal_replay_lsn(),
       now() - pg_last_xact_replay_timestamp() AS approx_replica_staleness;
```

:::vi
`synchronous_commit = off` chỉ có nghĩa là không chờ flush WAL cục bộ: nếu server sập, có thể mất vài giao dịch cuối, nhưng không làm hỏng dữ liệu. Chỉ số `now() - pg_last_xact_replay_timestamp()` tăng lên cả khi primary không có ghi nào, nên khi primary rảnh nó trông như lag lớn dù replica đã bắt kịp; đo bằng khoảng cách LSN đáng tin hơn.
:::
:::en
`synchronous_commit = off` only means not waiting for the local WAL flush: a crash can lose the last few transactions, but can't corrupt data. The metric `now() - pg_last_xact_replay_timestamp()` keeps growing when the primary has no writes, so an idle primary looks like large lag even though the replica has caught up; measuring the LSN gap is more reliable.
:::

:::vi
## 5. Replication lag: sinh ra ở chặng nào

Vì lag là khoảng cách giữa các mốc, đọc từng khoảng cho biết chặng nào đang nghẽn:

- `pg_current_wal_lsn() - sent_lsn` lớn: walsender gửi không kịp, thường do mạng hoặc primary quá tải.
- `sent_lsn - flush_lsn` lớn: replica nhận hoặc fsync chậm: mạng, hoặc đĩa replica yếu.
- `flush_lsn - replay_lsn` lớn: dữ liệu đã nằm trên replica nhưng **áp dụng** không kịp. Đây là loại hay gặp nhất.

Nguyên nhân thường gặp của replay chậm:
- Primary có đợt ghi lớn (migration, batch update hàng triệu dòng). Primary ghi bằng nhiều connection song song, còn replay của PostgreSQL chủ yếu chạy trên **một tiến trình startup**. Ở MySQL, applier một luồng từng là nút thắt nổi tiếng; các bản mới có applier song song nhưng vẫn bị giới hạn bởi phụ thuộc giữa các giao dịch.
- Replica yếu hơn primary, hoặc đang chạy query báo cáo nặng giành I/O.
- **Xung đột recovery** ở PostgreSQL: query dài trên replica đang đọc phiên bản dòng mà WAL muốn dọn (do VACUUM trên primary). Replica phải chọn hủy query hay tạm dừng replay. `max_standby_streaming_delay` quy định chờ bao lâu trước khi hủy; `hot_standby_feedback = on` báo cho primary đừng dọn những dòng đó, giảm hủy query nhưng gây bloat trên primary.

**Ví dụ có số.** Trong một đợt backfill, primary sinh WAL 50 MB/giây, replica chỉ replay được 30 MB/giây.

:::
:::en
## 5. Replication lag: which stage it comes from

Since lag is the gap between milestones, reading each gap tells you which stage is congested:

- Large `pg_current_wal_lsn() - sent_lsn`: the walsender can't keep up, usually the network or an overloaded primary.
- Large `sent_lsn - flush_lsn`: the replica receives or fsyncs slowly: network, or a weak replica disk.
- Large `flush_lsn - replay_lsn`: the data is already on the replica but **applying** it can't keep up. This is the most common kind.

Common causes of slow replay:
- A big write burst on the primary (a migration, a batch update of millions of rows). The primary writes through many parallel connections, while PostgreSQL replay runs mainly in **one startup process**. In MySQL, the single-threaded applier was a well-known bottleneck; newer versions apply in parallel but are still limited by dependencies between transactions.
- The replica is weaker than the primary, or heavy reporting queries compete for its I/O.
- **Recovery conflicts** in PostgreSQL: a long query on the replica is reading row versions the WAL wants to clean up (because of VACUUM on the primary). The replica must cancel the query or pause replay. `max_standby_streaming_delay` sets how long to wait before cancelling; `hot_standby_feedback = on` tells the primary not to clean those rows, reducing cancellations but causing bloat on the primary.

**A worked example.** During a backfill the primary generates 50 MB/s of WAL and the replica can only replay 30 MB/s.
:::

| Thời điểm / Time | WAL tồn đọng / Backlog | Ghi chú / Note |
|---|---|---|
| t = 0 | 0 | bắt đầu backfill / backfill starts |
| t = 60s | 1,2 GB | +20 MB mỗi giây / +20 MB per second |
| t = 600s | 12 GB | backfill dừng / backfill stops |
| t = 600s + 400s | 0 | 12.000 MB / 30 MB/s = 400s để bắt kịp / to catch up |

:::vi
Trong gần 17 phút, mọi đọc từ replica đều có thể cũ tới vài phút. Đây là lý do backfill phải **chia lô và điều tiết theo lag**: sau mỗi lô, đọc `replay_lsn` và dừng lại nếu khoảng cách vượt ngưỡng (xem [Migration không downtime](#/backend/senior/zero-downtime-migration)).
:::
:::en
For almost 17 minutes, any read from the replica may be minutes stale. That's why backfills must be **batched and throttled on lag**: after each batch, read `replay_lsn` and pause if the gap exceeds a threshold (see [Zero-downtime migrations](#/backend/senior/zero-downtime-migration)).
:::

:::vi
## 6. Các đảm bảo nhất quán phía client

Không cần linearizability toàn cục (đắt) để giải quyết phần lớn vấn đề. Các "session guarantee" sau đủ cho hầu hết UX:

- **Read-your-writes (read-after-write)**: user luôn thấy những gì chính mình vừa ghi. Người khác thấy muộn hơn cũng không sao.
- **Monotonic reads**: một user không bao giờ thấy dữ liệu "đi lùi". Vi phạm khi các lần đọc liên tiếp rơi vào các replica có lag khác nhau.
- **Consistent prefix reads**: thấy các ghi theo đúng thứ tự nhân quả (không thấy câu trả lời trước câu hỏi). Chủ yếu là vấn đề của hệ có nhiều partition, mỗi partition replicate độc lập.

Hãy xem bình luận "lúc thấy lúc không" diễn ra thế nào. Primary đang ở LSN 1000, replica A replay tới 1000, replica B chậm, mới tới 900. User đăng bình luận lúc LSN 950.

:::
:::en
## 6. Client-facing consistency guarantees

You don't need global linearizability (expensive) to fix most problems. These "session guarantees" cover most UX needs:

- **Read-your-writes (read-after-write)**: a user always sees what they themselves just wrote. Others seeing it later is fine.
- **Monotonic reads**: a user never sees data "go backwards". Violated when successive reads hit replicas with different lag.
- **Consistent prefix reads**: writes are seen in causal order (you never see the answer before the question). Mostly an issue in systems with many partitions, each replicating independently.

Let's see how the "now you see it, now you don't" comment happens. The primary is at LSN 1000, replica A has replayed to 1000, replica B lags at 900. The user posts a comment at LSN 950.
:::

| Bước / Step | Việc / Action | Primary | Replica A | Replica B | User thấy / User sees |
|---|---|---|---|---|---|
| 1 | Ghi bình luận / write comment | 1000 → 1010 | 1000 | 900 | |
| 2 | F5, load balancer chọn B / refresh hits B | 1010 | 1005 | 940 | không có / missing |
| 3 | F5, chọn A / refresh hits A | 1010 | 1010 | 960 | có / present |
| 4 | F5, lại chọn B / refresh hits B again | 1015 | 1015 | 980 | **mất** / **gone** |

:::vi
Bước 2 vi phạm read-your-writes. Bước 4 vi phạm monotonic reads: lần đọc sau cũ hơn lần đọc trước (980 < 1010).

**Ba cách hiện thực read-your-writes:**
1. **Đọc dữ liệu của chính mình từ primary**: trang profile của tôi đọc primary, profile người khác đọc replica. Đơn giản, nhưng tăng tải primary nếu "dữ liệu của mình" chiếm phần lớn lưu lượng.
2. **Cửa sổ thời gian**: sau khi user ghi, trong N giây (lớn hơn lag thường gặp) mọi đọc của user đó đi primary. Lưu thời điểm ghi cuối vào session hoặc cookie. Dễ làm nhưng chỉ là đoán: lag vượt N giây thì vẫn sai.
3. **Theo vị trí log (LSN/GTID)**, chính xác nhất:
   1. Ghi trên primary, rồi lấy `pg_current_wal_lsn()` (ở ví dụ là 1010), lưu vào session dưới dạng `minLsn`.
   2. Khi đọc, chọn một replica có `replay_lsn >= minLsn`.
   3. Nếu chưa có replica nào đạt, hoặc chờ ngắn (vài chục mili-giây), hoặc đọc primary.
   MySQL có cơ chế tương tự với GTID (`WAIT_FOR_EXECUTED_GTID_SET`).

**Monotonic reads** dùng cùng ý tưởng: sau mỗi lần đọc, ghi nhớ LSN của replica vừa phục vụ, và lần sau không đọc từ replica có LSN nhỏ hơn. Cách thô hơn là gắn mỗi user với một replica cố định bằng hash (nhưng replica đó chết thì phải chuyển, và lúc chuyển có thể đi lùi).

Sơ đồ sau là quyết định định tuyến cho một lần đọc theo kỹ thuật LSN.
:::
:::en
Step 2 violates read-your-writes. Step 4 violates monotonic reads: the later read is older than the earlier one (980 < 1010).

**Three ways to implement read-your-writes:**
1. **Read your own data from the primary**: my profile page reads the primary, other people's profiles read replicas. Simple, but loads the primary if "own data" is most of the traffic.
2. **A time window**: after a user writes, for N seconds (longer than typical lag) all that user's reads go to the primary. Store the last-write time in the session or a cookie. Easy, but it's a guess: if lag exceeds N seconds it's still wrong.
3. **By log position (LSN/GTID)**, the most precise:
   1. Write on the primary, then read `pg_current_wal_lsn()` (1010 in the example) and store it in the session as `minLsn`.
   2. On reads, pick a replica with `replay_lsn >= minLsn`.
   3. If none has caught up, either wait briefly (a few tens of milliseconds) or read from the primary.
   MySQL has a similar mechanism with GTIDs (`WAIT_FOR_EXECUTED_GTID_SET`).

**Monotonic reads** use the same idea: after each read, remember the LSN of the replica that served it, and next time don't read from a replica with a lower LSN. A cruder approach pins each user to one replica by hash (but when that replica dies you must switch, and the switch can go backwards).

The diagram below is the routing decision for one read using the LSN technique.
:::

```mermaid
flowchart TD
    A["Incoming read for user"] --> B{"Session has minLsn?"}
    B -- "No" --> R["Any healthy replica"]
    B -- "Yes" --> C["Look up cached replay_lsn per replica"]
    C --> D{"Some replica replay_lsn >= minLsn?"}
    D -- "Yes" --> E["Read from that replica"]
    D -- "No" --> F{"Worth a short wait?"}
    F -- "Yes, wait up to ~50ms" --> D
    F -- "No or timed out" --> G["Read from primary"]
    E --> H["Update session minLsn to served LSN for monotonic reads"]
    G --> H
    R --> H
```

```ts
import { Pool } from 'pg'

const primary = new Pool({ connectionString: process.env.PRIMARY_URL })
const replicas = [process.env.REPLICA_1_URL, process.env.REPLICA_2_URL].map(
  (cs) => new Pool({ connectionString: cs }),
)

type Session = { minLsn?: string } // stored server-side, e.g. in Redis

// After any write, remember how far the primary had got
export async function writeAndTrack(session: Session, sql: string, params: unknown[]) {
  const client = await primary.connect()
  try {
    await client.query(sql, params)
    const { rows } = await client.query('SELECT pg_current_wal_lsn()::text AS lsn')
    session.minLsn = rows[0].lsn
  } finally {
    client.release()
  }
}

// Read from a replica only if it has replayed at least up to the user's last write
export async function readYourWrites(session: Session, sql: string, params: unknown[]) {
  if (session.minLsn) {
    for (const r of replicas) {
      const { rows } = await r.query(
        'SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS caught_up',
        [session.minLsn],
      )
      if (rows[0].caught_up) return r.query(sql, params)
    }
    return primary.query(sql, params) // no replica caught up yet: fall back
  }
  const r = replicas[Math.floor(Math.random() * replicas.length)]
  return r.query(sql, params)
}
```

:::vi
Đoạn code minh họa ý tưởng. Thực tế nên cache `replay_lsn` của từng replica (cập nhật mỗi vài chục mili-giây bằng một tác vụ nền) thay vì hỏi trước mỗi query, vì hỏi trước mỗi query làm số round trip tăng gấp đôi. Một user có thể có nhiều tab hay thiết bị, nên lưu `minLsn` theo user (ví dụ trong Redis) thay vì trong cookie của một tab nếu cần đảm bảo xuyên thiết bị. Cuối cùng, chỉ những đọc nhạy cảm mới cần đi qua logic này; feed công khai đọc replica bất kỳ là đủ.
:::
:::en
The code illustrates the idea. In practice cache each replica's `replay_lsn` (refreshed every few tens of milliseconds by a background task) instead of asking before every query, because asking first doubles the round trips. One user may have several tabs or devices, so store `minLsn` per user (e.g. in Redis) rather than in one tab's cookie if you need the guarantee across devices. Finally, only sensitive reads need this logic; a public feed can read from any replica.
:::

:::vi
## 7. Những thứ không bao giờ nên đọc từ replica

Session guarantee giải quyết hiển thị, nhưng không giải quyết **quyết định**. Mẫu sai kinh điển: đọc số dư từ replica (thấy 500.000), kiểm tra "đủ tiền", rồi ghi giao dịch trừ tiền vào primary. Nếu replica cũ hơn một giao dịch rút tiền vừa xảy ra, bạn đã cho phép rút quá số dư. Mọi kiểm tra dẫn tới một ghi (số dư, tồn kho, username trống) phải đọc **trên primary, trong cùng transaction với lệnh ghi**, kèm khóa hoặc điều kiện trong câu `UPDATE` (xem [Ghi đồng thời](#/backend/middle/concurrency-control)). Replica dành cho hiển thị, báo cáo và tìm kiếm, nơi dữ liệu cũ vài giây là chấp nhận được.

Một hiểu lầm khác là coi replica là bản backup. Lệnh `DELETE` nhầm được replicate gần như ngay lập tức. Backup và point-in-time recovery (lưu base backup cộng WAL archive) là cơ chế riêng; replica chỉ bảo vệ khỏi mất máy, không bảo vệ khỏi lỗi người.
:::
:::en
## 7. Things you should never read from a replica

Session guarantees solve display, but not **decisions**. The classic mistake: read the balance from a replica (sees 500,000), check "enough funds", then write the debit to the primary. If the replica is behind a withdrawal that just happened, you've allowed an overdraft. Any check that leads to a write (balance, stock, a free username) must read **on the primary, in the same transaction as the write**, with a lock or a condition in the `UPDATE` (see [Concurrent writes](#/backend/middle/concurrency-control)). Replicas are for display, reporting and search, where data a few seconds old is acceptable.

Another misconception is treating a replica as a backup. An accidental `DELETE` replicates almost instantly. Backups and point-in-time recovery (a base backup plus a WAL archive) are a separate mechanism; replicas protect against losing a machine, not against human error.
:::

:::vi
## 8. Quorum: vì sao W + R > N, và vì sao vẫn chưa đủ

Trong hệ leaderless với N bản sao, ghi cần W node xác nhận, đọc hỏi R node và lấy phiên bản mới nhất (theo version hoặc timestamp đi kèm mỗi giá trị). Lập luận chồng lấn: tập ghi có W node, tập đọc có R node, cả hai lấy từ N node. Nếu W + R > N thì theo nguyên lý chuồng bồ câu, hai tập phải chung **ít nhất một node**, và node đó có giá trị mới.

Ví dụ N = 3 (node X, Y, Z), W = 2, R = 2. Khóa `k` đang có version 1 ở cả ba node.

:::
:::en
## 8. Quorums: why W + R > N, and why it still isn't enough

In a leaderless system with N replicas, a write needs W nodes to acknowledge, and a read asks R nodes and takes the newest version (by a version number or timestamp stored with each value). The overlap argument: the write set has W nodes, the read set has R nodes, both drawn from N. If W + R > N then by the pigeonhole principle they must share **at least one node**, and that node has the new value.

Example: N = 3 (nodes X, Y, Z), W = 2, R = 2. Key `k` is at version 1 on all three.
:::

| Bước / Step | Việc / Action | X | Y | Z |
|---|---|---|---|---|
| 1 | Ghi v2, X và Y xác nhận, Z đang chậm / write v2, X and Y ack, Z is slow | v2 | v2 | v1 |
| 2 | Đọc hỏi Y và Z / read asks Y and Z | v2 | v2 | v1 |
| 3 | Client chọn version cao nhất: v2 / client picks highest: v2 | | | |
| 4 | Read repair: ghi v2 vào Z / write v2 back to Z | v2 | v2 | v2 |

:::vi
Bước 4 là **read repair**: khi thấy một node trả version cũ, client hoặc coordinator ghi bù. Ngoài ra còn tiến trình chạy nền (anti-entropy) so sánh dữ liệu giữa các node để sửa những khóa ít được đọc.

Vì sao quorum **không tự động** cho linearizability:
- **Ghi thất bại một phần**: ghi v3 tới được X nhưng không đủ W, client nhận lỗi. Nhưng X vẫn giữ v3; một lần đọc trúng X thấy v3, lần sau không trúng X lại thấy v2. Giá trị "nhảy qua nhảy lại".
- **Ghi đồng thời**: hai client ghi cùng khóa cùng lúc, các node nhận theo thứ tự khác nhau. Giải bằng last-write-wins theo đồng hồ thì một ghi bị mất im lặng.
- **Sloppy quorum và hinted handoff**: khi node chính không liên lạc được, một số hệ cho ghi tạm vào node khác ngoài tập N thường. Lúc đó tập đọc có thể không giao với tập ghi.

**Linearizability** (strong consistency) nghĩa là hệ hành xử như chỉ có một bản sao: mọi thao tác có một thứ tự toàn cục khớp thời gian thực, đọc luôn thấy ghi đã hoàn tất trước đó. Cần cho khóa phân tán, bầu leader, ràng buộc duy nhất. Đạt bằng thuật toán đồng thuận (Raft, Paxos) như etcd, ZooKeeper, hoặc database phân tán dùng đồng thuận. Cái giá là độ trễ (cần đa số xác nhận) và phía thiểu số không phục vụ được khi mạng chia cắt.

**CAP và PACELC**: khi có phân vùng mạng (P), phải chọn giữa nhất quán (C) và sẵn sàng (A). PACELC bổ sung phần hay bị quên: kể cả khi **không** có phân vùng (Else), vẫn phải đánh đổi giữa độ trễ (L) và nhất quán (C). Replication đồng bộ chọn C và trả bằng L; async chọn L và trả bằng C.
:::
:::en
Step 4 is **read repair**: when a node returns an old version, the client or coordinator writes the newer one back. There's also a background process (anti-entropy) comparing data between nodes to fix keys that are rarely read.

Why quorums **don't automatically** give linearizability:
- **Partially failed writes**: a write of v3 reaches X but not W nodes, and the client gets an error. Yet X keeps v3; a read that includes X sees v3, a later read that misses X sees v2. The value "flip-flops".
- **Concurrent writes**: two clients write the same key at once and nodes receive them in different orders. Resolve with clock-based last-write-wins and one write is silently lost.
- **Sloppy quorums and hinted handoff**: when the home nodes are unreachable, some systems accept the write on other nodes outside the usual N. The read set may then not overlap the write set.

**Linearizability** (strong consistency) means the system behaves as if there were a single copy: every operation has one global order consistent with real time, and a read always sees writes that completed before it. Needed for distributed locks, leader election and uniqueness constraints. Achieved with consensus algorithms (Raft, Paxos) as in etcd and ZooKeeper, or distributed databases built on consensus. The cost is latency (a majority must confirm) and the minority side can't serve during a partition.

**CAP and PACELC**: during a network partition (P) you must choose consistency (C) or availability (A). PACELC adds the part people forget: even **without** a partition (Else) you trade latency (L) against consistency (C). Synchronous replication picks C and pays in L; async picks L and pays in C.
:::

:::vi
## 9. Failover: trình tự từng bước

Lấy ví dụ cụm PostgreSQL quản lý bởi Patroni với etcd làm kho đồng thuận (DCS). Primary giữ một khóa "leader" trong etcd có TTL, giả sử 30 giây, và gia hạn đều đặn (ví dụ mỗi 10 giây).

1. **Phát hiện.** Primary chết hoặc mất kết nối tới etcd. Nó không gia hạn được, khóa leader hết hạn sau TTL. Thời gian phát hiện vì vậy tính bằng giây đến vài chục giây, cố ý: phát hiện quá nhạy thì một đợt GC hoặc mạng chập chờn cũng gây failover.
2. **Primary cũ tự hạ cấp.** Nếu primary cũ vẫn sống nhưng không gia hạn được khóa, Patroni trên đó chủ động hạ nó xuống chỉ đọc (hoặc dừng). Đây là tuyến phòng thủ đầu tiên chống split-brain.
3. **Chọn ứng viên.** Các replica so sánh vị trí WAL đã nhận. Replica tụt quá xa (vượt ngưỡng lag cấu hình) không được ứng cử, vì promote nó sẽ mất nhiều dữ liệu. Với replication đồng bộ, chỉ replica đồng bộ mới được chọn để đảm bảo không mất giao dịch đã xác nhận.
4. **Giành khóa.** Ứng viên tạo khóa leader trong etcd bằng thao tác so sánh-và-ghi (chỉ thành công nếu khóa chưa tồn tại). etcd dùng Raft nên chỉ một bên thắng, kể cả khi nhiều replica cùng thử.
5. **Promote.** Replica thắng dừng chế độ recovery, bắt đầu một **timeline** mới và nhận ghi.
6. **Các replica còn lại** chuyển sang theo primary mới.
7. **Chuyển client.** Proxy (HAProxy kiểm tra endpoint của Patroni, PgBouncer, RDS Proxy), VIP, hoặc DNS được cập nhật. App phải chịu được lỗi kết nối tạm thời và retry các giao dịch idempotent.
8. **Primary cũ quay lại.** Nó có thể có những giao dịch chưa từng sang replica (với async). Những giao dịch đó nằm trên nhánh lịch sử cũ; node phải được tua lại (ví dụ `pg_rewind`) hoặc dựng lại từ đầu rồi gia nhập như replica. Các giao dịch kia coi như mất, nên với async, RPO (lượng dữ liệu chấp nhận mất) lớn hơn 0.

Sơ đồ trạng thái dưới đây tóm tắt vòng đời một node trong cụm.
:::
:::en
## 9. Failover: the sequence step by step

Take a PostgreSQL cluster managed by Patroni with etcd as the consensus store (DCS). The primary holds a "leader" key in etcd with a TTL, say 30 seconds, and renews it regularly (say every 10 seconds).

1. **Detection.** The primary dies or loses its connection to etcd. It can't renew, so the leader key expires after the TTL. Detection therefore takes seconds to tens of seconds, deliberately: overly sensitive detection means a GC pause or flaky network triggers a failover.
2. **The old primary demotes itself.** If the old primary is still alive but can't renew the key, Patroni on it actively demotes it to read-only (or stops it). This is the first line of defence against split-brain.
3. **Pick a candidate.** Replicas compare the WAL positions they've received. A replica too far behind (beyond a configured lag threshold) isn't eligible, because promoting it would lose a lot of data. With synchronous replication, only a synchronous replica may be chosen, so no acknowledged transaction is lost.
4. **Grab the key.** The candidate creates the leader key in etcd with a compare-and-set (it only succeeds if the key doesn't exist). etcd runs Raft, so only one wins even if several replicas try at once.
5. **Promote.** The winning replica leaves recovery mode, starts a new **timeline** and accepts writes.
6. **The other replicas** switch to following the new primary.
7. **Redirect clients.** A proxy (HAProxy checking Patroni's endpoint, PgBouncer, RDS Proxy), a VIP or DNS is updated. Apps must tolerate transient connection errors and retry idempotent transactions.
8. **The old primary returns.** It may hold transactions that never reached a replica (with async). Those sit on the old branch of history; the node must be rewound (e.g. `pg_rewind`) or rebuilt, then rejoin as a replica. Those transactions are effectively lost, so with async the RPO (acceptable data loss) is above zero.

The state diagram below summarizes a node's lifecycle in the cluster.
:::

```mermaid
stateDiagram-v2
    [*] --> Replica
    Replica --> Candidate: leader key expired and lag within limit
    Candidate --> Primary: won compare-and-set on leader key
    Candidate --> Replica: another node won
    Primary --> Primary: renew leader key every loop
    Primary --> Demoted: cannot renew key before TTL
    Demoted --> Rewinding: new primary exists
    Rewinding --> Replica: pg_rewind or rebuild done
```

:::vi
## 10. Split-brain và fencing

**Split-brain**: hai node cùng tin mình là primary và cùng nhận ghi. Thường xảy ra khi primary cũ không chết mà chỉ bị cô lập khỏi bộ giám sát, trong khi vẫn liên lạc được với một phần client. Dữ liệu phân nhánh: đơn hàng 1001 được tạo ở cả hai bên với nội dung khác nhau, và không có cách gộp tự động đáng tin.

Vì sao chỉ "primary cũ tự hạ cấp" là chưa đủ? Vì một tiến trình có thể bị **tạm dừng** (GC dài, VM bị đóng băng, đĩa treo) ngay sau khi kiểm tra "tôi vẫn giữ khóa", rồi tỉnh dậy sau khi khóa đã hết hạn và gửi một lệnh ghi. Nó không hề biết thời gian đã trôi qua. Bất kỳ kiểm tra nào chỉ diễn ra phía node cũ đều có kẽ hở này.

**Fencing** chặn ở phía **tài nguyên**, không tin vào node:
- **Fencing token**: mỗi lần bầu leader, kho đồng thuận cấp một số tăng dần (term, epoch). Mọi lệnh ghi gửi kèm token. Tầng lưu trữ ghi nhớ token cao nhất đã thấy và **từ chối** token nhỏ hơn. Leader cũ (token 33) tỉnh dậy gửi ghi, storage đã thấy token 34 của leader mới, nên từ chối.
- **STONITH** ("shoot the other node in the head"): tắt hẳn node cũ qua API nguồn hoặc hypervisor trước khi promote node mới.
- **Chặn ở tầng mạng hoặc proxy**: proxy chỉ chuyển ghi tới node đang giữ khóa leader trong etcd.

Thêm vào đó, kho đồng thuận phải có **số node lẻ trải trên nhiều zone** (ví dụ 3 hoặc 5): khi mạng chia cắt, chỉ phía có đa số mới bầu được leader, phía thiểu số không thể tự lập primary riêng.

Sơ đồ dưới đây cho thấy fencing token chặn lệnh ghi "từ quá khứ" của leader cũ.
:::
:::en
## 10. Split-brain and fencing

**Split-brain**: two nodes both believe they're primary and both accept writes. It usually happens when the old primary isn't dead but merely isolated from the monitor, while still reachable by some clients. Data diverges: order 1001 is created on both sides with different contents, and there's no reliable automatic merge.

Why isn't "the old primary demotes itself" enough? Because a process can be **paused** (a long GC, a frozen VM, a hung disk) right after checking "I still hold the key", then wake up after the key has expired and send a write. It has no idea time has passed. Any check done only on the old node has this gap.

**Fencing** enforces at the **resource** side instead of trusting the node:
- **Fencing tokens**: each leader election, the consensus store hands out an increasing number (term, epoch). Every write carries the token. The storage layer remembers the highest token it has seen and **rejects** lower ones. The old leader (token 33) wakes up and writes; storage has already seen the new leader's token 34, so it refuses.
- **STONITH** ("shoot the other node in the head"): power off the old node via a power or hypervisor API before promoting the new one.
- **Blocking at the network or proxy**: the proxy only forwards writes to the node holding the leader key in etcd.

On top of that, the consensus store needs **an odd number of nodes spread across zones** (e.g. 3 or 5): during a partition only the majority side can elect a leader, so the minority can't set up its own primary.

The diagram below shows a fencing token blocking a "write from the past" by the old leader.
:::

```mermaid
sequenceDiagram
    participant L1 as Old leader
    participant E as etcd (Raft)
    participant L2 as New leader
    participant S as Storage
    L1->>E: lease granted, token 33
    L1->>S: write with token 33
    S-->>L1: ok, highest seen is 33
    Note over L1: long GC pause, lease expires
    L2->>E: acquire lease
    E-->>L2: granted, token 34
    L2->>S: write with token 34
    S-->>L2: ok, highest seen is 34
    L1->>S: wakes up, write with token 33
    S-->>L1: rejected, token 33 is older than 34
```

:::vi
## 11. Lỗi hay gặp

- Coi replica là bản sao "giống hệt" và đọc mọi thứ từ đó, kể cả ngay sau khi ghi.
- Kiểm tra quy tắc nghiệp vụ (đủ tiền, còn hàng) trên dữ liệu replica rồi ghi vào primary.
- Không monitor lag, hoặc chỉ đo bằng thời gian replay cuối mà không đo bằng byte/LSN theo từng chặng.
- Chạy batch update khổng lồ một lần khiến lag tăng vọt và replica phục vụ dữ liệu cũ hàng phút.
- Dùng replica làm backup.
- Async replication cho dữ liệu tài chính mà không biết rằng failover có thể mất giao dịch đã xác nhận.
- Chỉ có một replica đồng bộ: nó chết là mọi commit treo.
- Failover không có fencing, tin rằng primary cũ "chắc chắn đã chết".
- Không diễn tập failover, nên lần đầu nó xảy ra là lúc 3 giờ sáng trên production.
:::
:::en
## 11. Common mistakes

- Treating replicas as "identical" copies and reading everything from them, including right after writes.
- Checking business rules (enough balance, enough stock) against replica data and then writing to the primary.
- Not monitoring lag, or measuring only the time since the last replay instead of bytes/LSN per stage.
- Running one giant batch update that spikes lag and has replicas serve minutes-old data.
- Using a replica as a backup.
- Async replication for financial data without realizing failover can lose acknowledged transactions.
- Having a single synchronous replica: when it dies, every commit hangs.
- Failover without fencing, trusting that the old primary is "surely dead".
- Never rehearsing failover, so the first time is 3 a.m. in production.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. User đăng bình luận, F5 lúc thấy lúc không. Giải thích và sửa. / A user posts a comment; refreshing shows it, then hides it. Explain and fix.</summary>

:::vi
Các lần đọc được cân bằng tới nhiều replica có lag khác nhau: replica đã replay tới LSN của bình luận thì thấy, replica chậm thì không. Lần đầu không thấy là vi phạm read-your-writes; thấy rồi lại mất là vi phạm monotonic reads. Sửa read-your-writes: sau khi ghi, lưu `pg_current_wal_lsn()` vào session, chỉ đọc từ replica có `replay_lsn` lớn hơn hoặc bằng giá trị đó, nếu không có thì chờ ngắn hoặc đọc primary. Sửa monotonic reads: ghi nhớ LSN của lần đọc trước và không đọc từ replica cũ hơn, hoặc gắn session với một replica. Phía UI có thể chèn bình luận lạc quan ngay sau khi gửi.
:::
:::en
Reads are balanced across replicas with different lag: a replica that has replayed past the comment's LSN shows it, a lagging one doesn't. Not seeing it the first time violates read-your-writes; seeing it then losing it violates monotonic reads. Fix read-your-writes: after the write, store `pg_current_wal_lsn()` in the session and read only from replicas whose `replay_lsn` is at least that, otherwise wait briefly or read the primary. Fix monotonic reads: remember the LSN of the previous read and never read from an older replica, or pin the session to one replica. On the UI side, insert the comment optimistically right after posting.
:::

</details>

<details>
<summary>Q2. Sync hay async replication cho hệ thống thanh toán? / Sync or async replication for a payment system?</summary>

:::vi
Với dữ liệu tiền, tôi không chấp nhận mất giao dịch đã báo thành công, nên cần ít nhất quorum commit: commit chờ một trong hai replica ở hai availability zone khác nhau cùng region đã flush WAL (`ANY 1`), để một replica chết không chặn ghi. Độ trễ thêm là một vòng mạng trong region, thường chấp nhận được. Với PostgreSQL có thể chỉ bật mức chặt cho transaction thanh toán qua `SET LOCAL synchronous_commit`, còn dữ liệu ít quan trọng vẫn async. Kèm theo: failover chỉ được promote replica đồng bộ, có fencing để tránh split-brain, và code phía app phải xử lý được trường hợp mất kết nối lúc đang commit (giao dịch có thể đã commit), bằng idempotency key.
:::
:::en
For money I won't accept losing transactions that were reported successful, so at least quorum commit: commits wait for one of two replicas in different availability zones of the same region to flush the WAL (`ANY 1`), so one dead replica doesn't block writes. The added latency is one in-region round trip, usually acceptable. In PostgreSQL I can enable the strict level only for payment transactions via `SET LOCAL synchronous_commit`, keeping less critical data async. Plus: failover may only promote a synchronous replica, fencing prevents split-brain, and the app must handle a dropped connection during commit (the transaction may have committed) using an idempotency key.
:::

</details>

<details>
<summary>Q3. N=3, W=2, R=2 có đảm bảo luôn đọc được dữ liệu mới nhất không? / With N=3, W=2, R=2, are reads always up to date?</summary>

:::vi
W cộng R lớn hơn N nên tập đọc và tập ghi chung ít nhất một node, thường sẽ đọc được giá trị mới. Nhưng không tuyệt đối: một ghi thất bại sau khi đã tới một node có thể lúc thấy lúc không; hai ghi đồng thời cần giải xung đột, last-write-wins theo đồng hồ có thể mất dữ liệu; sloppy quorum và hinted handoff có thể ghi ra ngoài tập node thường nên hai tập không còn giao nhau. Nếu thật sự cần linearizability, như khóa hoặc ràng buộc duy nhất, tôi dùng hệ có đồng thuận như etcd hoặc một database single-leader cho phần đó.
:::
:::en
W plus R exceeds N, so the read and write sets share at least one node, and usually you'll read the new value. But it's not absolute: a write that failed after reaching one node may flip-flop between visible and invisible; two concurrent writes need conflict resolution, and clock-based last-write-wins can lose data; sloppy quorums and hinted handoff can write outside the usual node set so the sets no longer overlap. If I truly need linearizability, like locks or uniqueness constraints, I use a consensus system like etcd or a single-leader database for that part.
:::

</details>

<details>
<summary>Q4. Split-brain là gì và phòng tránh thế nào? / What is split-brain and how do you prevent it?</summary>

:::vi
Là khi hai node cùng nghĩ mình là primary và cùng nhận ghi, thường do primary cũ chỉ mất liên lạc với hệ giám sát chứ không chết. Phòng tránh nhiều lớp: đồng thuận theo đa số (Patroni với etcd ba hoặc năm node trải nhiều zone) để chỉ một leader giữ lease hợp lệ; primary mất lease tự hạ xuống chỉ đọc; và fencing ở phía tài nguyên vì node cũ có thể bị tạm dừng rồi tỉnh dậy mà không biết lease đã hết: fencing token tăng dần mà storage kiểm tra, STONITH, hoặc proxy chỉ chuyển ghi tới leader hiện tại.
:::
:::en
It's when two nodes both believe they're primary and both accept writes, usually because the old primary only lost contact with the monitor rather than dying. Prevent it in layers: majority consensus (Patroni with a three- or five-node etcd spread across zones) so only one leader holds a valid lease; a primary that loses its lease demotes itself to read-only; and fencing on the resource side, because the old node may be paused and wake up without knowing its lease expired: increasing fencing tokens checked by storage, STONITH, or a proxy that only forwards writes to the current leader.
:::

</details>

<details>
<summary>Q5. Replica lag tăng lên 10 phút. Bạn điều tra những gì? / Replica lag climbs to 10 minutes. What do you investigate?</summary>

:::vi
Đầu tiên xác định chặng nghẽn qua `pg_stat_replication`: khoảng cách giữa `sent_lsn`, `flush_lsn` và `replay_lsn`. Nếu sent hoặc flush tụt, nghi mạng hoặc đĩa replica. Nếu flush đã kịp mà replay tụt, xem primary có đợt ghi lớn không (migration, batch, backfill), replica có query dài gây xung đột recovery không, và replica có bị query báo cáo chiếm I/O không. Trong lúc đó, rút replica khỏi pool đọc hoặc chuyển đọc quan trọng về primary. Sửa gốc: chia lô và điều tiết batch theo lag, tách replica riêng cho báo cáo, nâng tài nguyên replica.
:::
:::en
First identify the congested stage via `pg_stat_replication`: the gaps between `sent_lsn`, `flush_lsn` and `replay_lsn`. If sent or flush falls behind, suspect the network or the replica's disk. If flush keeps up but replay lags, check for a big write burst on the primary (migration, batch, backfill), long queries on the replica causing recovery conflicts, and reporting queries eating its I/O. Meanwhile, pull the replica out of the read pool or route critical reads to the primary. Root fixes: batch and throttle jobs on lag, dedicate a replica to reporting, give replicas more resources.
:::

</details>

<details>
<summary>Q6. Client nhận timeout lúc COMMIT với replication đồng bộ. Giao dịch đã commit chưa? / A client times out during COMMIT with synchronous replication. Did the transaction commit?</summary>

:::vi
Có thể đã commit. Với PostgreSQL, giao dịch được ghi và flush WAL cục bộ trước, rồi primary mới chờ replica xác nhận. Nếu client hủy hoặc mất kết nối trong lúc chờ, giao dịch vẫn nằm trong WAL của primary và sẽ hiện ra. Vì vậy app không được giả định "timeout nghĩa là thất bại" rồi chạy lại một cách mù quáng: cần idempotency key hoặc kiểm tra trạng thái trước khi retry. Đây cũng là lý do replication đồng bộ không phải là distributed transaction.
:::
:::en
It may well have. In PostgreSQL the transaction is written and its WAL flushed locally first, and only then does the primary wait for the replica's acknowledgement. If the client cancels or disconnects while waiting, the transaction is still in the primary's WAL and will become visible. So the app must not assume "timeout means failure" and blindly rerun it: use an idempotency key or check the state before retrying. It's also why synchronous replication isn't a distributed transaction.
:::

</details>

:::vi
## 13. Tóm tắt

- Replication là gửi log (WAL, binlog): sent → write → flush → replay. Lag là khoảng cách giữa các mốc đó, đo bằng LSN theo từng chặng.
- Sync/async khác nhau ở chỗ commit chờ mốc nào; async có thể mất giao dịch đã xác nhận khi failover, sync/quorum commit an toàn hơn và trả bằng độ trễ.
- Read-your-writes và monotonic reads hiện thực chính xác nhất bằng cách theo dõi LSN trong session; kiểm tra nghiệp vụ dẫn tới ghi luôn đọc primary.
- W + R > N đảm bảo chồng lấn, không đảm bảo linearizability; dùng đồng thuận cho khóa và ràng buộc duy nhất.
- Failover: lease hết hạn → chọn replica đủ mới → giành khóa qua đồng thuận → promote → chuyển client → tua lại primary cũ.
- Chống split-brain cần đa số và fencing ở phía tài nguyên, và phải được diễn tập.
:::
:::en
## 13. Summary

- Replication is log shipping (WAL, binlog): sent → write → flush → replay. Lag is the gap between those milestones, measured in LSN per stage.
- Sync and async differ in which milestone a commit waits for; async can lose acknowledged transactions on failover, sync/quorum commit is safer and costs latency.
- Read-your-writes and monotonic reads are implemented most precisely by tracking LSN in the session; business checks that lead to writes always read the primary.
- W + R > N guarantees overlap, not linearizability; use consensus for locks and uniqueness.
- Failover: lease expires → pick a sufficiently fresh replica → win the key through consensus → promote → redirect clients → rewind the old primary.
- Preventing split-brain needs a majority plus resource-side fencing, and must be rehearsed.
:::
