---
title_vi: Connection pool và quản lý tài nguyên
title_en: Connection pooling and resource management
summary_vi: Mở một kết nối database tốn kém, và database chỉ chịu được một số kết nối giới hạn. Bài này mổ xẻ vòng đời acquire, chờ, timeout, release bên trong pool, cách chọn kích thước pool bằng Little's Law, cách PgBouncer ghép nhiều client lên ít kết nối thật ở từng chế độ, và cách debug lỗi "timeout acquiring connection" và connection leak.
summary_en: Opening a database connection is expensive, and a database can only handle a limited number of them. This takes apart the acquire, wait, timeout and release lifecycle inside a pool, sizing a pool with Little's Law, how PgBouncer multiplexes many clients onto few real connections in each mode, and debugging "timeout acquiring connection" errors and connection leaks.
tags: database, connection-pool, postgresql, performance, nodejs, interview
---

:::vi
## 1. Vấn đề: một kết nối database đắt hơn bạn nghĩ

Mở một kết nối tới PostgreSQL không chỉ là mở một socket. Lần theo từng bước xảy ra khi ứng dụng gọi `connect()`:

1. **Bắt tay TCP**: một vòng đi về mạng (SYN, SYN-ACK, ACK).
2. **Bắt tay TLS** (nếu bật): thêm một đến hai vòng đi về, cộng chi phí mã hóa bất đối xứng ở cả hai đầu.
3. **Startup message**: client gửi tên user, tên database và các tham số session.
4. **Xác thực**: với SCRAM-SHA-256, client và server trao đổi nhiều thông điệp, server phải tính hash lặp nhiều vòng theo thiết kế (để chống dò mật khẩu), nên bước này cố ý tốn CPU.
5. **Tạo backend process**: PostgreSQL dùng mô hình **một process cho mỗi kết nối**. Process cha (postmaster) fork một process mới để phục vụ riêng kết nối này.
6. **Khởi tạo session**: backend nạp cấu hình, cấp bộ nhớ cục bộ. Các cache nội bộ (thông tin bảng, kế hoạch đã chuẩn bị) bắt đầu trống, nên vài query đầu tiên trên kết nối mới thường chậm hơn.

Tổng cộng có thể mất từ vài ms trong cùng data center tới hàng chục ms qua mạng xa, lớn hơn nhiều so với một query đơn giản có index. Nếu mỗi request HTTP mở rồi đóng một kết nối, bạn trả chi phí đó cho **mọi** request.

Vấn đề thứ hai nghiêm trọng hơn: database chỉ chịu được một số kết nối giới hạn (`max_connections`, mặc định của PostgreSQL là 100). Mỗi kết nối là một process chiếm bộ nhớ, và có nhiều process đang chạy query cùng lúc thì chúng tranh nhau CPU, khóa và bộ đệm. Khi traffic tăng mà mỗi request mở một kết nối, database sụp vì **số lượng kết nối**, chứ không phải vì query nặng.

**Connection pool** giải quyết cả hai: giữ sẵn một tập kết nối đã mở, request mượn (acquire) một kết nối, chạy query, rồi trả lại (release) thay vì đóng. Và vì pool có kích thước tối đa, nó đồng thời là một **giới hạn đồng thời (concurrency limit)**: request vượt quá phải xếp hàng ở phía ứng dụng, nơi việc chờ rẻ hơn nhiều so với chờ bên trong database.
:::
:::en
## 1. The problem: a database connection costs more than you think

Opening a connection to PostgreSQL is more than opening a socket. Follow what happens when the application calls `connect()`:

1. **TCP handshake**: one network round trip (SYN, SYN-ACK, ACK).
2. **TLS handshake** (if enabled): one or two more round trips, plus asymmetric crypto on both ends.
3. **Startup message**: the client sends the user name, database name and session parameters.
4. **Authentication**: with SCRAM-SHA-256 the client and server exchange several messages, and the server must compute an iterated hash by design (to resist password guessing), so this step deliberately costs CPU.
5. **Backend process creation**: PostgreSQL uses a **process-per-connection** model. The parent process (postmaster) forks a new process dedicated to this connection.
6. **Session initialization**: the backend loads configuration and allocates local memory. Internal caches (table metadata, prepared plans) start empty, so the first few queries on a fresh connection are often slower.

All told, that can take from a few ms inside a data center to tens of ms over a long network path, far more than a simple indexed query. If every HTTP request opens and closes a connection, you pay that on **every** request.

The second problem is worse: a database can only handle a limited number of connections (`max_connections`, 100 by default in PostgreSQL). Each connection is a process holding memory, and many processes running queries at once fight over CPU, locks and buffers. When traffic grows and every request opens a connection, the database falls over because of the **number of connections**, not because the queries are heavy.

A **connection pool** fixes both: it keeps a set of already-open connections; a request borrows (acquires) one, runs its queries, then returns (releases) it instead of closing it. And because the pool has a maximum size, it's also a **concurrency limit**: excess requests queue on the application side, where waiting is far cheaper than waiting inside the database.
:::

:::vi
## 2. Bên trong một pool: ba cấu trúc dữ liệu và các tham số

Bỏ qua chi tiết của từng thư viện, một pool (như `pg.Pool` của node-postgres hay HikariCP của Java) quản lý ba thứ:

- **Danh sách kết nối rảnh (idle list)**: các kết nối đang mở, không ai dùng, sẵn sàng giao ngay.
- **Tập kết nối đang cho mượn (in-use set)**: kết nối đang nằm trong tay một request. Tổng `idle + in-use` không bao giờ vượt `max`.
- **Hàng đợi chờ (wait queue)**: các request đã gọi `acquire()` nhưng chưa có kết nối. Mỗi phần tử gắn với một bộ đếm giờ timeout.

Các tham số điều khiển ba cấu trúc đó:

- **max (maximum pool size)**: số kết nối tối đa. Tham số quan trọng nhất, vì nó quyết định đồng thời bao nhiêu query chạy từ instance này.
- **min / minimum idle**: số kết nối giữ sẵn kể cả khi rảnh, để request đầu tiên sau lúc yên ắng không phải trả chi phí mở kết nối.
- **acquire timeout**: thời gian tối đa một request được đứng trong wait queue. Hết hạn thì báo lỗi thay vì chờ mãi. Trong node-postgres là `connectionTimeoutMillis`, trong HikariCP là `connectionTimeout`.
- **idle timeout**: kết nối rảnh quá lâu thì đóng bớt để trả tài nguyên cho database.
- **max lifetime**: đóng và thay kết nối sau một thời gian, kể cả khi đang tốt. Lý do: firewall, NAT hay load balancer có thể âm thầm cắt kết nối rảnh lâu; sau failover, kết nối cũ có thể trỏ vào node đã bị giáng cấp; và bộ nhớ theo session phía server có thể phình dần.
- **validation**: kiểm tra kết nối còn sống trước khi giao (gửi một query nhẹ, hoặc dùng cơ chế kiểm tra của driver).

Sơ đồ trạng thái dưới đây cho thấy vòng đời của **một kết nối** trong pool: được mở, rảnh, cho mượn, trả về, và bị hủy vì lỗi, idle timeout hoặc max lifetime.
:::
:::en
## 2. Inside a pool: three data structures and the settings

Ignoring library specifics, a pool (node-postgres's `pg.Pool`, Java's HikariCP) manages three things:

- **The idle list**: open connections nobody is using, ready to hand out immediately.
- **The in-use set**: connections currently held by a request. `idle + in-use` never exceeds `max`.
- **The wait queue**: requests that called `acquire()` but haven't got a connection yet. Each entry has a timeout timer attached.

The settings that govern those structures:

- **max (maximum pool size)**: the maximum number of connections. The most important setting, because it decides how many queries run concurrently from this instance.
- **min / minimum idle**: connections kept open even when idle, so the first request after a quiet period doesn't pay the connection cost.
- **acquire timeout**: the longest a request may sit in the wait queue. On expiry it errors instead of waiting forever. `connectionTimeoutMillis` in node-postgres, `connectionTimeout` in HikariCP.
- **idle timeout**: connections idle too long are closed to give resources back to the database.
- **max lifetime**: close and replace connections after a while, even healthy ones. Why: firewalls, NAT or load balancers can silently drop long-idle connections; after a failover, old connections may point at a demoted node; and per-session memory on the server can creep up.
- **validation**: check a connection is alive before handing it out (a cheap query, or the driver's own check).

The state diagram below shows the lifecycle of **one connection** in the pool: opened, idle, borrowed, returned, and destroyed due to errors, idle timeout or max lifetime.
:::

```mermaid
stateDiagram-v2
    [*] --> Connecting: "pool opens (below max)"
    Connecting --> Idle: "handshake + auth OK"
    Connecting --> [*]: "connect error"
    Idle --> InUse: "acquire()"
    InUse --> Idle: "release() OK"
    InUse --> Destroyed: "release(err) or broken socket"
    Idle --> Destroyed: "idle timeout or max lifetime"
    Idle --> Destroyed: "validation fails"
    Destroyed --> [*]
```

:::vi
## 3. Vòng đời acquire, chờ, timeout, release từng bước

Khi code gọi `acquire()` (trong node-postgres là `pool.connect()`, hoặc ngầm bên trong `pool.query()`), pool chạy thuật toán sau:

1. **Có kết nối rảnh?** Lấy một kết nối khỏi idle list (tùy thư viện là LIFO hay FIFO), validate nếu được cấu hình, chuyển sang in-use, trả về ngay. Đường này chỉ tốn vài micro giây.
2. **Không có, nhưng tổng số kết nối < max?** Mở kết nối mới (đi qua đủ 6 bước ở mục 1). Request chờ trong lúc mở, tốn vài ms đến hàng chục ms.
3. **Đã đạt max?** Đưa request vào **cuối wait queue** và khởi động bộ đếm acquire timeout.
4. **Khi một kết nối được release**: nếu wait queue có người, pool **giao thẳng** kết nối đó cho request đứng đầu hàng (không qua idle list). Nếu hàng trống, kết nối về idle list.
5. **Nếu bộ đếm timeout hết trước khi tới lượt**: request bị gỡ khỏi hàng và nhận lỗi (node-postgres báo "timeout exceeded when trying to connect"). Lưu ý: query **chưa hề chạy**, nên retry ngay lập tức chỉ làm hàng dài thêm.
6. **Release với lỗi**: nếu code báo kết nối hỏng (node-postgres: `client.release(err)` hoặc `client.release(true)`), pool đóng và hủy nó thay vì trả về idle list, rồi có thể mở kết nối mới cho người đang chờ.

Điều quan trọng nhất cần hiểu: thời gian một request thấy được = **thời gian chờ trong wait queue** + thời gian chạy query. Khi pool cạn, latency tăng vọt dù database vẫn rảnh. Vì vậy phải đo cả hai con số riêng biệt.

Một chi tiết hay bị bỏ qua: **release không reset trạng thái session** ở mọi thư viện. Nếu một request chạy `SET search_path = tenant_42` hay `SET statement_timeout = 0` trên kết nối rồi release, request sau mượn đúng kết nối đó sẽ thừa hưởng thiết lập ấy. HikariCP tự khôi phục một số thuộc tính chuẩn JDBC (autocommit, isolation level...), nhưng thiết lập `SET` tùy ý thì không. Quy tắc an toàn: dùng `SET LOCAL` bên trong transaction, nó tự hết hiệu lực khi transaction kết thúc.

Sơ đồ tuần tự dưới đây cho thấy ba request tranh một pool chỉ có 1 kết nối, với acquire timeout 2 giây: request B được giao thẳng kết nối khi A release, còn request C chờ quá lâu và nhận lỗi.
:::
:::en
## 3. The acquire, wait, timeout, release lifecycle step by step

When code calls `acquire()` (`pool.connect()` in node-postgres, or implicitly inside `pool.query()`), the pool runs this algorithm:

1. **Idle connection available?** Take one from the idle list (LIFO or FIFO depending on the library), validate it if configured, move it to in-use, return it immediately. This path costs microseconds.
2. **None idle, but total connections < max?** Open a new connection (all six steps from section 1). The request waits while it opens, a few ms to tens of ms.
3. **Already at max?** Put the request at the **back of the wait queue** and start its acquire-timeout timer.
4. **When a connection is released**: if the wait queue is non-empty, the pool **hands it directly** to the request at the head (bypassing the idle list). If the queue is empty, the connection goes back to the idle list.
5. **If the timer fires before the request's turn comes**: the request is removed from the queue and gets an error (node-postgres says "timeout exceeded when trying to connect"). Note: the query **never ran**, so retrying immediately just makes the queue longer.
6. **Release with an error**: if the code reports the connection as broken (node-postgres: `client.release(err)` or `client.release(true)`), the pool closes and destroys it instead of returning it to the idle list, and may open a fresh one for a waiter.

The single most important point: the latency a request sees = **time in the wait queue** + query time. When the pool is exhausted, latency spikes even though the database is idle. So measure both numbers separately.

An often-missed detail: **release does not reset session state** in every library. If a request runs `SET search_path = tenant_42` or `SET statement_timeout = 0` on a connection and releases it, the next request to borrow that exact connection inherits the setting. HikariCP restores some standard JDBC properties (autocommit, isolation level...), but arbitrary `SET` values are not undone. The safe rule: use `SET LOCAL` inside a transaction; it expires automatically when the transaction ends.

The sequence diagram below shows three requests competing for a pool with only 1 connection and a 2-second acquire timeout: request B is handed the connection directly when A releases it, while request C waits too long and gets an error.
:::

```mermaid
sequenceDiagram
    participant A as Request A
    participant B as Request B
    participant C as Request C
    participant P as Pool max=1
    participant DB as PostgreSQL
    A->>P: acquire()
    P-->>A: idle conn #1
    B->>P: acquire()
    Note over P: at max, B joins wait queue, timer 2s
    C->>P: acquire()
    Note over P: C joins wait queue behind B, timer 2s
    A->>DB: query (1.5s)
    DB-->>A: rows
    A->>P: release(conn #1)
    P-->>B: hand conn #1 directly to head of queue
    B->>DB: query (1s)
    Note over C: 2s elapsed while waiting
    P-->>C: error, timeout exceeded when trying to connect
    B->>P: release(conn #1)
    Note over P: queue empty, conn #1 back to idle list
```

:::vi
## 4. Đi qua một kịch bản: pool cạn dần thế nào

Giả sử pool có `max = 3`, acquire timeout 2 giây, mỗi query mất 1 giây. Năm request (R1 đến R5) đến gần như cùng lúc ở giây 0, rồi R6 đến ở giây 1,5. Theo dõi trạng thái:

| Thời điểm | Sự kiện | Idle | In-use | Wait queue |
|---|---|---|---|---|
| 0,00s | R1, R2, R3 acquire: pool mở 3 kết nối mới | 0 | R1, R2, R3 | trống |
| 0,01s | R4, R5 acquire: đã đạt max | 0 | R1, R2, R3 | R4, R5 |
| 1,00s | R1, R2, R3 xong, release: giao thẳng cho R4, R5; kết nối thứ ba về idle | 1 | R4, R5 | trống |
| 1,50s | R6 acquire: lấy kết nối rảnh ngay | 0 | R4, R5, R6 | trống |
| 2,00s | R4, R5 xong | 2 | R6 | trống |
| 2,50s | R6 xong | 3 | trống | trống |

Không ai timeout vì thời gian chờ dài nhất (R4, R5 chờ 1 giây) nhỏ hơn timeout 2 giây. Bây giờ đổi một chi tiết: R1 có bug, **quên release** trong nhánh lỗi. Ở giây 1, chỉ R2 và R3 trả kết nối, R4 và R5 nhận được. Kết nối của R1 vẫn nằm trong in-use mãi mãi, và pool thực chất chỉ còn 2 kết nối. Mỗi lần bug đó xảy ra, pool mất thêm một kết nối. Sau đủ số lần, in-use đầy bởi các kết nối "ma", mọi request mới đều vào wait queue và timeout sau 2 giây, trong khi database không chạy query nào. Đó là chân dung của **connection leak**, sẽ phân tích kỹ ở mục 8.
:::
:::en
## 4. Walking through a scenario: how a pool drains

Say the pool has `max = 3`, a 2-second acquire timeout, and each query takes 1 second. Five requests (R1 to R5) arrive almost simultaneously at time 0, then R6 arrives at 1.5s. Track the state:

| Time | Event | Idle | In use | Wait queue |
|---|---|---|---|---|
| 0.00s | R1, R2, R3 acquire: the pool opens 3 new connections | 0 | R1, R2, R3 | empty |
| 0.01s | R4, R5 acquire: already at max | 0 | R1, R2, R3 | R4, R5 |
| 1.00s | R1, R2, R3 finish and release: handed directly to R4, R5; the third goes idle | 1 | R4, R5 | empty |
| 1.50s | R6 acquires: takes the idle connection immediately | 0 | R4, R5, R6 | empty |
| 2.00s | R4, R5 finish | 2 | R6 | empty |
| 2.50s | R6 finishes | 3 | empty | empty |

Nobody times out, because the longest wait (R4 and R5, 1 second) is below the 2-second timeout. Now change one detail: R1 has a bug and **forgets to release** on an error path. At 1s, only R2 and R3 return connections, and R4 and R5 get them. R1's connection stays in the in-use set forever, so the pool effectively has only 2 connections. Each time that bug fires, the pool loses another one. After enough occurrences, in-use is full of "ghost" connections, every new request lands in the wait queue and times out after 2 seconds, while the database runs no queries at all. That's the portrait of a **connection leak**, analyzed in section 8.
:::

:::vi
## 5. Chọn kích thước pool: to hơn không có nghĩa là nhanh hơn

Trực giác sai phổ biến: "chậm thì tăng pool lên 200". Database có số CPU core và đĩa giới hạn. Với 8 core mà 200 query chạy cùng lúc, hệ điều hành phải context switch liên tục, các query tranh nhau khóa, latch và bộ đệm; mỗi query chậm đi, và **tổng throughput có thể giảm**. Mỗi kết nối PostgreSQL còn là một process riêng, và `work_mem` có thể được cấp nhiều lần cho một query phức tạp (mỗi thao tác sort hay hash một phần), nên nhiều kết nối đồng thời làm tăng rủi ro hết bộ nhớ.

**Little's Law** cho cách ước lượng có cơ sở: số việc đang ở trong hệ thống = tốc độ đến × thời gian ở lại trung bình (`L = λ × W`). Áp vào pool: số kết nối đang dùng trung bình = số query mỗi giây × thời gian giữ kết nối trung bình.

Ví dụ: cần 1.000 query/giây, mỗi query giữ kết nối trung bình 5 ms. Số kết nối dùng đồng thời trung bình = 1000 × 0,005 = **5**. Traffic không đều, nên thêm dư địa cho đỉnh và phương sai, chọn khoảng 10 đến 15. Nếu phép tính cho ra cần 200 kết nối, thì hoặc W quá lớn vì query chậm (hãy tối ưu query, xem [EXPLAIN](#/backend/middle/query-optimization)), hoặc kết nối bị giữ khi không làm gì, ví dụ gọi API ngoài bên trong transaction. Lưu ý W là thời gian **giữ kết nối**, không chỉ thời gian database thực thi.

Vì sao càng gần đầy thì latency càng tệ? Khi tỉ lệ sử dụng pool tiến gần 100%, mọi dao động nhỏ của traffic đều tạo hàng đợi, và thời gian chờ tăng rất nhanh chứ không tăng đều. Đó là lý do cần dư địa thay vì đặt pool đúng bằng con số trung bình.

Một điểm khởi đầu hay được nhắc là công thức trong tài liệu HikariCP: `connections ≈ (số core × 2) + số ổ đĩa hiệu dụng`. Đây là điểm xuất phát để đo, không phải chân lý; hãy load test và tìm điểm mà throughput ngừng tăng trong khi latency bắt đầu tăng.

**Phép tính quan trọng nhất là phép cộng**: `max_connections` của database phải lớn hơn tổng `số instance × pool max` của **mọi** ứng dụng dùng chung database, cộng kết nối cho migration, admin, monitoring và replication. Ví dụ: 30 pod × pool 20 = 600 kết nối, trong khi `max_connections` mặc định là 100. Khi autoscale từ 10 lên 30 pod, hệ thống sập với lỗi "too many clients" đúng lúc traffic cao nhất. Autoscaling càng thêm pod càng làm tình hình tệ hơn. Đó là lý do cần pooler phía server.
:::
:::en
## 5. Sizing the pool: bigger isn't faster

A common wrong intuition: "it's slow, raise the pool to 200". A database has limited CPU cores and disks. With 8 cores and 200 concurrent queries, the OS context-switches constantly and queries fight over locks, latches and buffers; each query gets slower, and **total throughput can drop**. Each PostgreSQL connection is also its own process, and `work_mem` can be allocated several times for one complex query (once per sort or hash step), so many concurrent connections raise the risk of running out of memory.

**Little's Law** gives a principled estimate: items in the system = arrival rate × average time spent (`L = λ × W`). Applied to a pool: average connections in use = queries per second × average time a connection is held.

Example: you need 1,000 queries/second, each holding a connection for 5 ms on average. Average connections in use = 1000 × 0.005 = **5**. Traffic is uneven, so add headroom for peaks and variance and pick around 10 to 15. If the math says you need 200, either W is too large because queries are slow (optimize them, see [EXPLAIN](#/backend/middle/query-optimization)), or connections are held while doing nothing, such as calling an external API inside a transaction. Note that W is the time the connection is **held**, not just database execution time.

Why does latency get so bad near the top? As pool utilization approaches 100%, every small traffic fluctuation creates a queue, and wait time grows very steeply rather than linearly. That's why you leave headroom instead of sizing the pool exactly at the average.

A frequently cited starting point is the formula in the HikariCP documentation: `connections ≈ (core count × 2) + effective spindle count`. It's a starting point for measurement, not a law; load test and find where throughput stops rising while latency starts climbing.

**The most important calculation is a sum**: the database's `max_connections` must exceed `instances × pool max` across **every** application sharing the database, plus connections for migrations, admin, monitoring and replication. Example: 30 pods × pool of 20 = 600 connections, while the default `max_connections` is 100. Autoscale from 10 to 30 pods and the system falls over with "too many clients" right at peak traffic. The more pods autoscaling adds, the worse it gets. That's why you want a server-side pooler.
:::

:::vi
## 6. PgBouncer: ghép nhiều client lên ít kết nối thật

**PgBouncer** (hoặc các pooler khác, hay proxy của cloud như RDS Proxy) đứng giữa ứng dụng và PostgreSQL và nói chung giao thức PostgreSQL ở cả hai phía. Nó phân biệt hai loại kết nối:

- **Client connection**: từ ứng dụng tới PgBouncer. Rất nhẹ, vì PgBouncer là một process hướng sự kiện (event-driven), không fork process cho mỗi client. Nó có thể giữ hàng nghìn kết nối như vậy.
- **Server connection**: từ PgBouncer tới PostgreSQL. Đây mới là backend process thật, số lượng được giới hạn bằng cấu hình kích thước pool của PgBouncer (theo từng cặp user và database).

Khi một client gửi query, PgBouncer cần gán cho nó một server connection. **Chế độ pooling** quyết định client giữ server connection đó bao lâu:

1. **Session pooling**: gán khi client kết nối, trả khi client ngắt. Mọi tính năng PostgreSQL hoạt động đúng. Khi trả lại, PgBouncer chạy `server_reset_query` (mặc định `DISCARD ALL`) để xóa trạng thái session trước khi giao cho client khác. Nhược điểm: nếu ứng dụng có pool riêng giữ kết nối lâu, mỗi kết nối pool vẫn chiếm một server connection, gần như không tiết kiệm được gì.
2. **Transaction pooling**: gán khi client bắt đầu một transaction (hoặc gửi một câu lệnh lẻ ở chế độ autocommit), trả **ngay khi transaction kết thúc**. Giữa hai transaction, client không giữ gì cả. Đây là chế độ hiệu quả nhất và phổ biến nhất.
3. **Statement pooling**: trả sau mỗi câu lệnh, không cho phép transaction nhiều câu. Ít dùng.

Cái giá của transaction pooling: hai transaction liên tiếp của **cùng một client** có thể chạy trên **hai server connection khác nhau**. Mọi thứ gắn với session sẽ hỏng: `SET` cấp session (transaction sau không thấy), advisory lock cấp session (lock nằm trên một backend mà client không còn giữ), `LISTEN/NOTIFY`, temp table dùng qua nhiều transaction, và prepared statement cấp protocol (statement được chuẩn bị trên backend A, nhưng lệnh execute lại tới backend B). Riêng prepared statement: PgBouncer từ bản 1.21 có thể theo dõi và chuẩn bị lại chúng ở chế độ transaction qua cấu hình `max_prepared_statements`; các bản cũ hơn thì không.

Bảng dưới theo dõi 3 client chia sẻ 2 server connection (S1, S2) ở transaction mode:

| Bước | Sự kiện | S1 | S2 | Client đang chờ |
|---|---|---|---|---|
| 1 | Client A gửi `BEGIN` | A | rảnh | không |
| 2 | Client B gửi `SELECT` (autocommit) | A | B | không |
| 3 | Client C gửi `BEGIN` | A | B | C |
| 4 | B nhận kết quả, câu lệnh xong | A | C | không |
| 5 | A gửi `COMMIT` | rảnh | C | không |
| 6 | A gửi `BEGIN` lần nữa | A | C | không |

Ở bước 3, C phải chờ bên trong PgBouncer (giống wait queue của pool ứng dụng). Ở bước 6, A tình cờ lại nhận S1, nhưng hoàn toàn có thể nhận S2 nếu S2 rảnh trước. Sơ đồ dưới cho thấy kiến trúc điển hình: pool nhỏ trong mỗi instance, PgBouncer ở transaction mode, PostgreSQL với `max_connections` vừa phải.
:::
:::en
## 6. PgBouncer: multiplexing many clients onto few real connections

**PgBouncer** (or other poolers, or cloud proxies such as RDS Proxy) sits between the application and PostgreSQL and speaks the PostgreSQL protocol on both sides. It distinguishes two kinds of connection:

- **Client connections**: from the app to PgBouncer. Very lightweight, because PgBouncer is a single event-driven process that doesn't fork per client. It can hold thousands of them.
- **Server connections**: from PgBouncer to PostgreSQL. These are the real backend processes, capped by PgBouncer's pool size settings (per user and database pair).

When a client sends a query, PgBouncer must assign it a server connection. The **pooling mode** decides how long the client keeps it:

1. **Session pooling**: assigned when the client connects, returned when it disconnects. Every PostgreSQL feature works. On return, PgBouncer runs `server_reset_query` (`DISCARD ALL` by default) to wipe session state before giving it to another client. Downside: if the app has its own pool holding connections for a long time, each pooled connection still pins a server connection, so you save almost nothing.
2. **Transaction pooling**: assigned when the client starts a transaction (or sends a standalone statement in autocommit), returned **as soon as the transaction ends**. Between transactions the client holds nothing. This is the most efficient and most common mode.
3. **Statement pooling**: returned after every statement; multi-statement transactions aren't allowed. Rarely used.

The cost of transaction pooling: two consecutive transactions from **the same client** may run on **two different server connections**. Anything bound to a session breaks: session-level `SET` (the next transaction doesn't see it), session-level advisory locks (the lock lives on a backend the client no longer holds), `LISTEN/NOTIFY`, temp tables used across transactions, and protocol-level prepared statements (prepared on backend A, but the execute goes to backend B). On prepared statements specifically: PgBouncer 1.21 and later can track and re-prepare them in transaction mode via the `max_prepared_statements` setting; older versions can't.

The table below tracks 3 clients sharing 2 server connections (S1, S2) in transaction mode:

| Step | Event | S1 | S2 | Waiting clients |
|---|---|---|---|---|
| 1 | Client A sends `BEGIN` | A | free | none |
| 2 | Client B sends a `SELECT` (autocommit) | A | B | none |
| 3 | Client C sends `BEGIN` | A | B | C |
| 4 | B gets its result, statement done | A | C | none |
| 5 | A sends `COMMIT` | free | C | none |
| 6 | A sends `BEGIN` again | A | C | none |

At step 3, C waits inside PgBouncer (just like the app pool's wait queue). At step 6, A happens to get S1 again, but could just as well get S2 had it been free first. The diagram below shows the typical architecture: a small pool in each instance, PgBouncer in transaction mode, PostgreSQL with a moderate `max_connections`.
:::

```mermaid
flowchart LR
    subgraph Apps["App instances (autoscaled)"]
        A1["Pod 1: pool max 10"]
        A2["Pod 2: pool max 10"]
        A3["Pod N: pool max 10"]
    end
    subgraph Bouncer["PgBouncer, transaction mode"]
        CQ["Client connections (hundreds, cheap)"]
        SP["Server pool (e.g. 40 per user and db)"]
    end
    PG[("PostgreSQL max_connections 100")]
    A1 --> CQ
    A2 --> CQ
    A3 --> CQ
    CQ -- "assign a server conn per transaction" --> SP
    SP -- "real backend processes" --> PG
```

:::vi
Sơ đồ tuần tự dưới đây cho thấy vì sao `SET` cấp session hỏng ở transaction mode, còn `SET LOCAL` thì an toàn: thiết lập nằm trên backend S1, nhưng transaction tiếp theo của cùng client rơi vào S2.

Với serverless (Lambda, edge functions), mỗi lần gọi có thể là một instance mới với pool riêng, số instance tăng giảm rất nhanh, nên pooler phía server gần như bắt buộc.
:::
:::en
The sequence diagram below shows why a session-level `SET` breaks in transaction mode while `SET LOCAL` is safe: the setting lives on backend S1, but the same client's next transaction lands on S2.

With serverless (Lambda, edge functions), each invocation may be a fresh instance with its own pool, and instance counts swing fast, so a server-side pooler is close to mandatory.
:::

```mermaid
sequenceDiagram
    participant App as App client
    participant PB as PgBouncer
    participant S1 as Backend S1
    participant S2 as Backend S2
    App->>PB: SET search_path TO tenant_42
    PB->>S1: forward (S1 assigned)
    PB-->>App: OK, S1 returned to pool
    App->>PB: SELECT FROM orders
    PB->>S2: forward (S2 was free first)
    Note over S2: search_path is still default, wrong schema
    App->>PB: BEGIN, SET LOCAL search_path TO tenant_42, SELECT, COMMIT
    PB->>S1: whole transaction on one backend
    Note over S1: SET LOCAL ends at COMMIT, nothing leaks
```

:::vi
## 7. Code: dùng pool đúng cách trong Node.js

Đoạn code dưới đây minh họa các quy tắc từ các mục trên: một pool cho mỗi process, tạo lúc khởi động; `pool.query()` cho câu lệnh lẻ; giữ đúng **một** client cho cả transaction và luôn release trong `finally`; báo kết nối hỏng bằng `release(err)` để pool hủy nó.

Vì sao không dùng `pool.query()` cho từng câu của transaction? Vì mỗi lần gọi có thể mượn một kết nối khác: `BEGIN` chạy trên kết nối 1, `UPDATE` chạy trên kết nối 2 (ở chế độ autocommit, commit ngay), `COMMIT` chạy trên kết nối 3 và không có tác dụng. Kết nối 1 thì bị trả về pool với một transaction đang mở.
:::
:::en
## 7. Code: using a pool correctly in Node.js

The code below applies the rules from the previous sections: one pool per process, created at startup; `pool.query()` for standalone statements; exactly **one** client held for a whole transaction and always released in `finally`; a broken connection reported with `release(err)` so the pool destroys it.

Why not use `pool.query()` for each statement of a transaction? Because every call may borrow a different connection: `BEGIN` runs on connection 1, the `UPDATE` runs on connection 2 (in autocommit, committed immediately), and `COMMIT` runs on connection 3 and does nothing. Connection 1 goes back to the pool with an open transaction.
:::

```ts
import { Pool, PoolClient } from 'pg'

// One pool per process, created at startup and shared by all requests
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,                        // per instance; see the sizing section
  idleTimeoutMillis: 30_000,      // close connections idle for 30s
  connectionTimeoutMillis: 2_000, // acquire timeout: fail fast if no connection within 2s
  statement_timeout: 5_000,       // server aborts any statement running > 5s
  maxLifetimeSeconds: 1800,       // recycle connections every 30 min (recent pg-pool versions)
})

pool.on('error', (err) => logger.error({ err }, 'idle client error')) // don't crash on a dropped idle connection

// ✅ Standalone query: pool.query acquires and releases automatically
const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [id])

// ✅ Transaction: hold ONE client and ALWAYS release it
export async function withTransaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let broken: Error | undefined
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch((rbErr) => { broken = rbErr }) // rollback failed: connection is suspect
    throw err
  } finally {
    client.release(broken) // truthy argument = destroy instead of returning to the pool
  }
}

// ✅ Per-request settings that must not leak to the next borrower
await withTransaction(async (c) => {
  await c.query(`SELECT set_config('search_path', $1, true)`, [tenantSchema]) // true = local to this transaction
  return c.query('SELECT * FROM orders WHERE status = $1', ['open'])
})

// Expose pool metrics for dashboards and alerts
setInterval(() => {
  metrics.gauge('db_pool_total', pool.totalCount)
  metrics.gauge('db_pool_idle', pool.idleCount)
  metrics.gauge('db_pool_waiting', pool.waitingCount) // > 0 for long = pool exhausted or leaking
}, 10_000)
```

:::vi
## 8. Debug: "timeout exceeded when trying to connect" và connection leak

Triệu chứng kinh điển: ứng dụng chạy tốt vài giờ, rồi bắt đầu báo lỗi timeout khi lấy kết nối, latency tăng vọt, trong khi CPU database thấp. Restart thì hết, rồi vài giờ sau lặp lại. Mẫu hình "hết khi restart, quay lại theo thời gian" gần như chắc chắn là **leak**: như kịch bản ở mục 4, mỗi lần một nhánh code mượn mà không trả, pool mất vĩnh viễn một kết nối.

Các nguyên nhân pool cạn, theo thứ tự hay gặp, kèm cơ chế:

1. **Leak**: `pool.connect()` mà không `release()` trong `finally`. Ngoại lệ ném ra giữa chừng nhảy qua dòng `release()`. Kết nối nằm trong in-use mãi, và nếu đã `BEGIN`, phía PostgreSQL nó ở trạng thái `idle in transaction`, có thể còn giữ khóa làm các query khác bị chặn.
2. **Giữ kết nối khi không dùng**: mở transaction, gọi HTTP sang service khác 3 giây, rồi mới commit. Theo Little's Law, W tăng từ vài ms lên 3 giây, nên số kết nối cần tăng hàng trăm lần.
3. **Query chậm**: thiếu index, chờ khóa. W tăng thì số kết nối cần tăng theo.
4. **Pool quá nhỏ** so với traffic thật (ít gặp hơn mọi người nghĩ).
5. **Kết nối chết**: sau failover hoặc firewall cắt, pool giữ kết nối hỏng; request mượn phải và lỗi. Validation và max lifetime giúp tránh.

Quy trình điều tra theo thứ tự:

1. **Xem metric pool**: `waitingCount` cao kéo dài trong khi `idleCount` bằng 0 xác nhận pool cạn.
2. **Xem `pg_stat_activity`**: đếm kết nối theo `state`. Nhiều kết nối `idle in transaction` với `xact_start` lâu là dấu hiệu rõ ràng của leak hoặc transaction chờ thứ gì đó ngoài database. Nhiều kết nối `active` với `wait_event_type = 'Lock'` là tranh chấp khóa.
3. **Tìm dòng code**: cột `query` của kết nối `idle in transaction` là câu lệnh **cuối cùng** nó chạy, thường chỉ thẳng tới đoạn code bị lỗi. Một số pool có **leak detection** (HikariCP có `leakDetectionThreshold`): log stack trace nơi mượn kết nối nếu giữ quá lâu.
4. **Đặt lưới an toàn phía server**: `idle_in_transaction_session_timeout` để PostgreSQL tự cắt session bỏ dở, `statement_timeout` để một query treo không giữ kết nối mãi.

Sơ đồ dưới tóm tắt cây quyết định khi gặp lỗi acquire timeout.
:::
:::en
## 8. Debugging "timeout exceeded when trying to connect" and connection leaks

The classic symptom: the app runs fine for hours, then starts throwing timeouts acquiring connections, latency spikes, yet database CPU is low. A restart fixes it, then it returns hours later. The "fixed by restart, comes back over time" pattern almost certainly means a **leak**: as in the section 4 scenario, every time a code path borrows without returning, the pool permanently loses a connection.

Causes of pool exhaustion, roughly by frequency, with the mechanism:

1. **Leaks**: `pool.connect()` without `release()` in `finally`. An exception thrown midway skips the `release()` line. The connection stays in the in-use set forever, and if `BEGIN` ran, PostgreSQL sees it as `idle in transaction`, possibly still holding locks that block other queries.
2. **Holding connections while idle**: open a transaction, make a 3-second HTTP call to another service, then commit. By Little's Law, W jumps from a few ms to 3 seconds, so the needed connections rise by orders of magnitude.
3. **Slow queries**: missing indexes, lock waits. As W rises, needed connections rise with it.
4. **Pool too small** for real traffic (rarer than people think).
5. **Dead connections**: after a failover or firewall drop, the pool holds broken connections; whoever borrows one gets an error. Validation and max lifetime prevent this.

The investigation, in order:

1. **Check pool metrics**: a persistently high `waitingCount` with `idleCount` at 0 confirms exhaustion.
2. **Check `pg_stat_activity`**: count connections by `state`. Many `idle in transaction` connections with an old `xact_start` clearly indicate a leak or transactions waiting on something outside the database. Many `active` connections with `wait_event_type = 'Lock'` indicate lock contention.
3. **Find the code**: the `query` column of an `idle in transaction` connection is the **last** statement it ran, which usually points straight at the faulty code. Some pools have **leak detection** (HikariCP's `leakDetectionThreshold`): they log the stack trace where the connection was borrowed if it's held too long.
4. **Add server-side safety nets**: `idle_in_transaction_session_timeout` so PostgreSQL kills abandoned sessions, and `statement_timeout` so one hung query can't hold a connection forever.

The diagram below summarizes the decision tree for an acquire-timeout error.
:::

```mermaid
flowchart TD
    E["Acquire timeout errors"] --> M{"DB CPU or IO high?"}
    M -- "Yes" --> SQ["Slow queries: check pg_stat_statements, EXPLAIN, add indexes"]
    M -- "No" --> S{"pg_stat_activity states?"}
    S -- "many idle in transaction" --> L["Leak or external call inside a transaction: find last query, fix release in finally"]
    S -- "many active waiting on Lock" --> LK["Lock contention: find the blocking pid, shorten transactions"]
    S -- "few connections at all" --> PS{"Pool waiting high but DB connections low?"}
    PS -- "Yes" --> SM["Pool too small or connections dying: check max, validation, max lifetime"]
    PS -- "No" --> NW["Look outside the DB: network, DNS, PgBouncer pool full"]
```

```sql
-- Connections by state, and the oldest open transactions (PostgreSQL)
SELECT state, count(*) FROM pg_stat_activity
WHERE datname = current_database() GROUP BY state;

SELECT pid, usename, application_name, state, wait_event_type,
       now() - xact_start AS xact_age, left(query, 80) AS last_query
FROM pg_stat_activity
WHERE state = 'idle in transaction'
ORDER BY xact_start
LIMIT 10;

-- Server-side safety nets (set per role or in postgresql.conf)
ALTER ROLE app_user SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE app_user SET statement_timeout = '10s';
```

```ts
// ❌ Leak: if the UPDATE throws, release() never runs and the connection stays "idle in transaction"
const client = await pool.connect()
await client.query('BEGIN')
await client.query('UPDATE accounts SET balance = balance - 10 WHERE id = $1', [id])
await client.query('COMMIT')
client.release()

// ❌ Holding a connection across a slow external call
await withTransaction(async (c) => {
  await c.query('UPDATE orders SET status = $1 WHERE id = $2', ['paying', orderId])
  await paymentGateway.charge(order) // 2-5 seconds, connection idle in transaction, row lock held
  await c.query('UPDATE orders SET status = $1 WHERE id = $2', ['paid', orderId])
})

// ✅ Short statements around the external call, with a state machine in the DB
await pool.query(`UPDATE orders SET status = 'paying' WHERE id = $1 AND status = 'pending'`, [orderId])
const charge = await paymentGateway.charge(order, { idempotencyKey: orderId })
await pool.query(`UPDATE orders SET status = 'paid', charge_id = $2 WHERE id = $1`, [orderId, charge.id])
```

:::vi
## 9. Rộng hơn: quản lý mọi tài nguyên có giới hạn

Connection pool là một trường hợp của nguyên tắc chung: **mọi tài nguyên có giới hạn cần pool, timeout và bulkhead.**

- **HTTP client**: gọi service khác cũng cần keep-alive và giới hạn số socket. Trong Node.js, `fetch` (dựa trên undici) có pool kết nối riêng; với `http.Agent`, bật `keepAlive` để tái sử dụng kết nối TCP và TLS thay vì bắt tay lại mỗi lần.
- **Redis**: client như ioredis thường multiplex nhiều lệnh trên một kết nối (Redis xử lý lệnh tuần tự nên không cần nhiều kết nối như PostgreSQL). Nhưng lệnh blocking (`BLPOP`) và pub/sub chiếm trọn kết nối, nên cần kết nối riêng.
- **Thread pool**: trong Java với servlet truyền thống, số thread xử lý request cũng giới hạn; thread chờ database là thread không phục vụ được ai khác. Trong Node.js, libuv có thread pool mặc định 4 thread cho một số thao tác (fs, `dns.lookup`, crypto như `pbkdf2`), có thể là nút cổ chai bất ngờ.
- **Bulkhead**: chia pool riêng cho từng loại công việc (pool cho API chính, pool riêng cho báo cáo nặng) để việc chậm không chiếm hết tài nguyên của việc quan trọng. Xem [Resilience](#/backend/senior/resilience).
- **Thứ tự timeout**: acquire timeout < timeout của request trong ứng dụng < timeout của load balancer. Nếu ngược lại, load balancer đã trả lỗi 504 cho người dùng trong khi server vẫn đứng chờ kết nối rồi chạy query cho một request không ai nhận kết quả, tốn kết nối vô ích.
- **Graceful shutdown**: khi tắt instance (deploy), theo thứ tự: ngừng nhận request mới (bỏ khỏi load balancer), chờ request đang chạy xong, rồi `pool.end()` để đóng kết nối sạch sẽ. Nếu kill ngay, các backend process phía PostgreSQL có thể tồn tại thêm một lúc cho tới khi phát hiện socket đã chết, chiếm chỗ trong `max_connections` đúng lúc các pod mới đang mở kết nối.
:::
:::en
## 9. Broader: managing every bounded resource

A connection pool is one case of a general principle: **every bounded resource needs pooling, timeouts and bulkheads.**

- **HTTP clients**: calls to other services also need keep-alive and socket limits. In Node.js, `fetch` (built on undici) has its own connection pool; with `http.Agent`, enable `keepAlive` to reuse TCP and TLS connections instead of handshaking every time.
- **Redis**: clients like ioredis usually multiplex many commands over one connection (Redis processes commands sequentially, so it doesn't need many connections like PostgreSQL). But blocking commands (`BLPOP`) and pub/sub occupy a connection entirely, so they need dedicated ones.
- **Thread pools**: in Java with classic servlets, request-handling threads are bounded too; a thread waiting on the database can't serve anyone else. In Node.js, libuv has a default 4-thread pool for some operations (fs, `dns.lookup`, crypto like `pbkdf2`), which can be a surprise bottleneck.
- **Bulkheads**: separate pools per kind of work (one for the main API, one for heavy reports) so slow work can't consume the resources of important work. See [Resilience](#/backend/senior/resilience).
- **Timeout ordering**: acquire timeout < the app's request timeout < the load balancer timeout. If reversed, the load balancer has already returned a 504 to the user while the server is still waiting for a connection and then running a query whose result nobody will read, wasting a connection.
- **Graceful shutdown**: when stopping an instance (deploys), in order: stop accepting new requests (leave the load balancer), let in-flight requests finish, then `pool.end()` to close connections cleanly. If you kill it abruptly, the PostgreSQL backends may linger until they notice the socket is dead, occupying `max_connections` slots right when the new pods are opening theirs.
:::

:::vi
## 10. Lỗi hay gặp

- **Tạo pool mới trong mỗi request** (hoặc mỗi lần gọi hàm): mất hết lợi ích tái sử dụng, mỗi pool lại mở kết nối riêng và nhanh chóng vượt `max_connections`.
- **Không `release()` trong `finally`**: nhánh lỗi nhảy qua lệnh release, pool cạn dần.
- **Tăng pool size khi gặp timeout** thay vì tìm leak hoặc query chậm: chỉ trì hoãn sự cố, và nếu database đã bão hòa thì làm nó tệ hơn.
- **Không tính tổng kết nối khi autoscale**: số pod × pool max vượt `max_connections`.
- **Dùng PgBouncer transaction mode** rồi dựa vào `SET search_path`, advisory lock cấp session, `LISTEN`, hay prepared statement trên bản PgBouncer cũ.
- **Không đặt `statement_timeout` và `idle_in_transaction_session_timeout`**, để một bug nhỏ chiếm kết nối và giữ khóa vô thời hạn.
- **Dùng `pool.query()` cho từng câu của một transaction**: mỗi câu có thể chạy trên kết nối khác nhau, `BEGIN` và `COMMIT` không áp dụng cho nhau.
- **Retry ngay khi acquire timeout**: query chưa chạy, retry chỉ đổ thêm người vào hàng đợi đang quá tải. Nếu retry, dùng backoff có jitter.
:::
:::en
## 10. Common mistakes

- **Creating a new pool per request** (or per function call): all reuse is lost, each pool opens its own connections, and `max_connections` is exceeded quickly.
- **Not calling `release()` in `finally`**: error paths skip the release, and the pool drains.
- **Raising the pool size on timeouts** instead of finding the leak or slow query: it only delays the incident, and if the database is saturated it makes things worse.
- **Not totaling connections under autoscaling**: pods × pool max exceeds `max_connections`.
- **Using PgBouncer transaction mode** while relying on `SET search_path`, session-level advisory locks, `LISTEN`, or prepared statements on an older PgBouncer.
- **No `statement_timeout` or `idle_in_transaction_session_timeout`**, letting a small bug hold connections and locks indefinitely.
- **Using `pool.query()` for each statement of a transaction**: each may run on a different connection, so `BEGIN` and `COMMIT` don't apply to each other.
- **Retrying immediately on acquire timeout**: the query never ran, so retrying only adds load to an overloaded queue. If you retry, use backoff with jitter.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Vì sao không nên đặt pool size 500 cho "chắc"? / Why not set the pool size to 500 "just in case"?</summary>

:::vi
Vì database có số core và đĩa giới hạn. Quá nhiều query đồng thời chỉ khiến chúng tranh CPU, khóa và bộ đệm, context switch tăng, mỗi query chậm đi và tổng throughput có thể giảm. Mỗi kết nối PostgreSQL là một process tốn bộ nhớ, và `work_mem` có thể bị cấp nhiều lần mỗi query. Nhân với số instance thì dễ vượt `max_connections`. Pool nhỏ hợp lý đẩy hàng đợi về phía ứng dụng, nơi chờ rẻ hơn nhiều. Tôi ước lượng bằng Little's Law: số query mỗi giây nhân thời gian giữ kết nối trung bình, cộng dư địa cho đỉnh, rồi load test để tìm điểm throughput ngừng tăng.
:::
:::en
Because the database has limited cores and disks. Too many concurrent queries just fight over CPU, locks and buffers, context switching rises, each query slows down and total throughput can drop. Each PostgreSQL connection is a process with its own memory, and `work_mem` can be allocated several times per query. Multiplied by the instance count, it easily exceeds `max_connections`. A sensibly small pool pushes the queue to the app side, where waiting is much cheaper. I estimate with Little's Law, queries per second times average connection hold time, add headroom for peaks, then load test to find where throughput stops rising.
:::

</details>

<details>
<summary>Q2. Production báo lỗi timeout khi lấy kết nối, nhưng CPU database chỉ 15%. Bạn điều tra thế nào? / Production reports connection acquire timeouts, but database CPU is only 15%. How do you investigate?</summary>

:::vi
Database rảnh mà pool cạn nghĩa là kết nối bị giữ mà không làm việc. Tôi xem metric pool (đang dùng, đang chờ) để xác nhận, rồi xem `pg_stat_activity`: nhiều kết nối `idle in transaction` lâu nghĩa là leak hoặc transaction đang chờ thứ gì đó ngoài database, như một lời gọi HTTP chậm. Cột `query` cho biết câu lệnh cuối cùng của chúng, giúp tìm ra đoạn code. Tôi rà các chỗ `pool.connect()` xem có `release()` trong `finally` không, và tìm transaction có gọi API ngoài. Nếu kết nối `active` nhưng `wait_event_type` là `Lock` thì là tranh chấp khóa, tôi tìm pid đang chặn. Trước mắt đặt `idle_in_transaction_session_timeout` để giải phóng, và bật leak detection nếu thư viện hỗ trợ. Mẫu hình "restart thì hết rồi quay lại" là dấu hiệu mạnh của leak.
:::
:::en
An idle database with an exhausted pool means connections are held without doing work. I'd confirm with pool metrics (in use, waiting), then check `pg_stat_activity`: many long `idle in transaction` connections mean a leak or transactions waiting on something outside the database, like a slow HTTP call. The `query` column shows their last statement, which helps locate the code. I'd audit every `pool.connect()` for `release()` in `finally` and look for transactions that call external APIs. If connections are `active` with `wait_event_type` of `Lock`, it's lock contention, and I'd find the blocking pid. As a stopgap, set `idle_in_transaction_session_timeout` to free them, and enable leak detection if the library supports it. A "fixed by restart, comes back later" pattern strongly suggests a leak.
:::

</details>

<details>
<summary>Q3. Hệ thống có 40 pod, mỗi pod pool 25, PostgreSQL max_connections = 200. Có vấn đề gì và giải quyết ra sao? / 40 pods, pool of 25 each, PostgreSQL max_connections = 200. What's wrong and how do you fix it?</summary>

:::vi
40 × 25 = 1000 kết nối tiềm năng, gấp 5 lần giới hạn. Khi traffic tăng và các pool mở rộng, kết nối mới bị từ chối với lỗi "too many clients", đúng lúc tải cao nhất. Tăng `max_connections` lên 1000 không phải cách tốt vì mỗi kết nối là một process, và 1000 query đồng thời trên vài chục core chỉ tranh chấp nhau. Tôi làm ba việc: giảm pool mỗi pod theo nhu cầu đo được bằng Little's Law (thường 5 đến 10 là đủ); đặt PgBouncer ở transaction mode để hàng trăm client connection chia sẻ vài chục server connection; và đặt giới hạn số pod tối đa của autoscaler có tính đến tổng kết nối. Đồng thời rà code không dùng tính năng cấp session như `SET` hay advisory lock cấp session.
:::
:::en
40 × 25 = 1000 potential connections, 5× the limit. As traffic grows and pools expand, new connections are rejected with "too many clients", right at peak load. Raising `max_connections` to 1000 isn't a good fix, since each connection is a process and 1000 concurrent queries on a few dozen cores just contend. I'd do three things: shrink each pod's pool to the need measured with Little's Law (5 to 10 is often enough); put PgBouncer in transaction mode so hundreds of client connections share a few dozen server connections; and cap the autoscaler's max pods with the connection total in mind. And audit the code for session-level features like `SET` or session advisory locks.
:::

</details>

<details>
<summary>Q4. PgBouncer transaction mode khác session mode thế nào? Có gì phải cẩn thận? / How does PgBouncer transaction mode differ from session mode, and what should you watch out for?</summary>

:::vi
Session mode gán một server connection cho client từ lúc kết nối đến lúc ngắt, chạy `DISCARD ALL` khi trả lại, nên mọi tính năng hoạt động, nhưng không giảm được số kết nối nếu client giữ lâu (như pool của ứng dụng). Transaction mode chỉ gán trong một transaction rồi trả ngay, nên vài chục server connection phục vụ được hàng trăm client. Cái giá là hai transaction liên tiếp của cùng client có thể chạy trên hai backend khác nhau, nên trạng thái session không được giữ: `SET` cấp session, advisory lock cấp session, `LISTEN/NOTIFY`, temp table qua nhiều transaction, và prepared statement trên PgBouncer trước 1.21 (từ 1.21 có `max_prepared_statements`). Khi chuyển sang transaction mode, tôi rà code và ORM, thay `SET` bằng `SET LOCAL` trong transaction.
:::
:::en
Session mode assigns a server connection to a client from connect to disconnect and runs `DISCARD ALL` on return, so everything works, but it doesn't reduce connections if clients hold them for long (as app pools do). Transaction mode assigns a connection for one transaction and returns it immediately, so a few dozen server connections can serve hundreds of clients. The cost is that one client's consecutive transactions may run on different backends, so session state isn't kept: session-level `SET`, session advisory locks, `LISTEN/NOTIFY`, temp tables across transactions, and prepared statements on PgBouncer before 1.21 (1.21+ has `max_prepared_statements`). When moving to transaction mode I audit the code and ORM and replace `SET` with `SET LOCAL` inside transactions.
:::

</details>

<details>
<summary>Q5. Tính toán: API cần 2.000 query/giây, mỗi query 8 ms, chạy trên 4 instance. Pool mỗi instance nên khoảng bao nhiêu? / Estimate: an API needs 2,000 queries/s at 8 ms each across 4 instances. Roughly what pool size per instance?</summary>

:::vi
Theo Little's Law, số kết nối dùng đồng thời trung bình là 2000 × 0,008 = 16 cho toàn hệ thống, tức 4 mỗi instance. Traffic không đều và có đỉnh, và gần mức sử dụng 100% thì thời gian chờ tăng rất nhanh, nên tôi thêm dư địa khoảng 2 đến 3 lần, chọn pool khoảng 10 mỗi instance, tổng 40 kết nối, dưới `max_connections` thoải mái. Tôi cũng kiểm tra 8 ms là thời gian giữ kết nối thật chứ không chỉ thời gian database thực thi. Sau đó load test và theo dõi `waitingCount`: nếu request chờ nhiều trong khi database còn dư CPU thì tăng dần; nếu database đã bão hòa thì tăng pool vô ích, phải tối ưu query.
:::
:::en
By Little's Law, average connections in use are 2000 × 0.008 = 16 system-wide, so 4 per instance. Traffic is uneven with peaks, and wait time grows very steeply near 100% utilization, so I'd add 2 to 3× headroom and pick around 10 per instance, 40 total, comfortably below `max_connections`. I'd also check that 8 ms is the real connection hold time, not just database execution time. Then load test and watch `waitingCount`: if requests queue while the database has spare CPU, increase gradually; if the database is saturated, a bigger pool won't help and the queries need optimizing.
:::

</details>

<details>
<summary>Q6. Đoạn code dùng pool.query() cho BEGIN, UPDATE, COMMIT. Chuyện gì xảy ra? / Code uses pool.query() for BEGIN, UPDATE and COMMIT. What happens?</summary>

```ts
await pool.query('BEGIN')
await pool.query('UPDATE accounts SET balance = balance - 100 WHERE id = 1')
await pool.query('UPDATE accounts SET balance = balance + 100 WHERE id = 2')
await pool.query('COMMIT')
```

:::vi
Mỗi `pool.query()` mượn một kết nối bất kỳ rồi trả ngay. `BEGIN` có thể chạy trên kết nối 1, mở transaction ở đó rồi kết nối 1 về pool với transaction đang mở. Hai câu `UPDATE` có thể chạy trên kết nối khác ở chế độ autocommit, mỗi câu tự commit riêng, nên không có tính nguyên tử: nếu câu thứ hai lỗi, tiền đã bị trừ mà không được cộng. `COMMIT` rơi vào một kết nối khác và chỉ cảnh báo không có transaction. Tệ hơn, request sau mượn kết nối 1 sẽ chạy bên trong transaction bỏ dở đó. Khi pool có nhiều kết nối rảnh, lỗi này thường không lộ ra trong test với tải thấp, vì tình cờ cùng một kết nối được dùng lại. Cách đúng là `pool.connect()` lấy một client, chạy cả bốn câu trên client đó, release trong `finally`.
:::
:::en
Each `pool.query()` borrows any connection and returns it immediately. `BEGIN` may run on connection 1, opening a transaction there, and connection 1 goes back to the pool with that transaction open. The two `UPDATE`s may run on other connections in autocommit, each committing on its own, so there's no atomicity: if the second fails, money was debited but never credited. `COMMIT` lands on yet another connection and just warns that there's no transaction. Worse, the next request to borrow connection 1 runs inside that abandoned transaction. When the pool has many idle connections, this often doesn't show in low-load tests, because the same connection happens to be reused. The fix is `pool.connect()` to get one client, run all four statements on it, and release in `finally`.
:::

</details>

:::vi
## 12. Tóm tắt

- Mở kết nối database đắt (TCP, TLS, xác thực, fork backend process); pool tái sử dụng kết nối và đồng thời là giới hạn đồng thời bảo vệ database.
- Bên trong pool có idle list, in-use set và wait queue; latency người dùng thấy = thời gian chờ trong hàng + thời gian query. Release giao thẳng cho người đứng đầu hàng, và không phải lúc nào cũng reset trạng thái session.
- Pool to hơn không nhanh hơn: ước lượng bằng Little's Law (`L = λ × W`, W là thời gian giữ kết nối), thêm dư địa, rồi load test.
- Tổng `số instance × pool max` phải nằm dưới `max_connections`; dùng PgBouncer khi nhiều instance hoặc serverless.
- Transaction mode của PgBouncer hiệu quả nhất nhưng phá vỡ tính năng cấp session; dùng `SET LOCAL` thay cho `SET`.
- Pool cạn mà database rảnh thường là leak hoặc giữ kết nối khi gọi dịch vụ ngoài: luôn `release()` trong `finally`, transaction ngắn, theo dõi `idle in transaction`.
- Đặt timeout ở mọi tầng theo đúng thứ tự, và shutdown nhẹ nhàng với `pool.end()`.
:::
:::en
## 12. Summary

- Opening a database connection is expensive (TCP, TLS, authentication, forking a backend); a pool reuses connections and doubles as a concurrency limit protecting the database.
- Inside a pool are an idle list, an in-use set and a wait queue; user-visible latency = time in the queue + query time. Release hands the connection straight to the head of the queue, and doesn't always reset session state.
- A bigger pool isn't faster: estimate with Little's Law (`L = λ × W`, where W is connection hold time), add headroom, then load test.
- `instances × pool max` must stay under `max_connections`; use PgBouncer with many instances or serverless.
- PgBouncer's transaction mode is the most efficient but breaks session-level features; use `SET LOCAL` instead of `SET`.
- An exhausted pool with an idle database usually means leaks or connections held across external calls: always `release()` in `finally`, keep transactions short, watch for `idle in transaction`.
- Set timeouts at every layer in the right order, and shut down gracefully with `pool.end()`.
:::
