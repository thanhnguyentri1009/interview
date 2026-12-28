---
title_vi: Caching với Redis
title_en: Caching with Redis
summary_vi: Cache giúp API nhanh hơn và giảm tải database, nhưng cũng sinh ra dữ liệu cũ và những bug khó tìm. Bài này mổ xẻ Redis xử lý một lệnh thế nào trên một luồng, TTL hết hạn ra sao (lazy và active expiration), eviction khi đầy RAM, luồng đọc ghi của cache-aside kèm các tình huống race condition, cách thiết kế key và cách hệ thống sống sót khi Redis sập.
summary_en: Caching makes APIs faster and offloads the database, but it also brings stale data and tricky bugs. This takes apart how Redis executes a command on a single thread, how TTLs actually expire (lazy and active expiration), eviction when RAM fills up, the cache-aside read and write flows including their race conditions, key design, and how the system survives a Redis outage.
tags: cache, redis, performance, backend, interview
---

:::vi
## 1. Vì sao cần cache?

Trang chủ một trang thương mại điện tử hiển thị "Top 20 sản phẩm bán chạy". Query này JOIN nhiều bảng, GROUP BY trên hàng triệu đơn hàng, giả sử mất khoảng 800 ms. Nếu mỗi giây có 500 người vào trang chủ, database phải chạy query đó 500 lần mỗi giây, trong khi kết quả gần như **không đổi** trong vài phút. Database sẽ sớm cạn CPU và connection, và mọi API khác dùng chung database cũng chậm theo.

**Cache** là nơi lưu tạm kết quả của một thao tác tốn kém để lần sau lấy lại nhanh hơn. Thay vì hỏi database 500 lần, ta tính một lần, lưu vào cache, và 499 lần còn lại đọc từ cache. Một lần đọc Redis trong cùng mạng nội bộ thường chỉ tốn cỡ dưới một mili-giây, phần lớn trong đó là thời gian đi về trên mạng.

Lợi ích:
- **Giảm độ trễ** (latency): đọc một giá trị có sẵn trong RAM nhanh hơn nhiều so với chạy query phức tạp hay gọi API bên ngoài.
- **Giảm tải** cho database và dịch vụ phía sau, giúp hệ thống chịu được nhiều người dùng hơn mà không phải nâng cấp database.
- **Giảm chi phí** khi gọi API bên thứ ba tính tiền theo lượt.

Cái giá: dữ liệu trong cache là một **bản sao**, và bản sao có thể **cũ** (stale) so với nguồn gốc (source of truth, thường là database). Toàn bộ độ khó của caching xoay quanh câu hỏi "khi nào bản sao này không còn đúng, và ai chịu trách nhiệm xóa nó". Như câu nói nổi tiếng của Phil Karlton: "Trong khoa học máy tính chỉ có hai việc khó: cache invalidation và đặt tên."
:::
:::en
## 1. Why cache?

An e-commerce homepage shows "Top 20 best sellers". The query JOINs several tables and GROUPs BY over millions of orders, taking, say, about 800 ms. With 500 homepage visits per second, the database runs that query 500 times a second, while the result barely **changes** for minutes. The database soon runs out of CPU and connections, and every other API sharing that database slows down too.

A **cache** stores the result of an expensive operation temporarily so it can be retrieved faster next time. Instead of asking the database 500 times, we compute once, store it in the cache, and the other 499 reads come from the cache. A Redis read inside the same internal network usually takes well under a millisecond, most of which is the network round trip.

Benefits:
- **Lower latency:** reading a ready-made value from RAM is far faster than a complex query or an external API call.
- **Less load** on the database and downstream services, so the system handles more users without upgrading the database.
- **Lower cost** when third-party APIs charge per call.

The price: data in a cache is a **copy**, and a copy can be **stale** compared to the origin (the source of truth, usually the database). All the difficulty of caching boils down to "when does this copy stop being correct, and who is responsible for removing it". As Phil Karlton's famous quote goes: "There are only two hard things in Computer Science: cache invalidation and naming things."
:::

:::vi
## 2. Cache nằm ở đâu? Vì sao là Redis?

Cache có ở nhiều tầng: trình duyệt, CDN, reverse proxy, bộ nhớ của ứng dụng, và một **cache dùng chung** như Redis (xem tổng quan trong bài [Cache nhiều tầng](#/fullstack/middle/multi-layer-caching)). Bài này tập trung vào cache phía server.

**In-memory cache trong process** (một `Map` hay thư viện LRU): nhanh nhất vì không qua mạng, chỉ là truy cập bộ nhớ của chính process. Nhưng:
- Mỗi instance có cache riêng. Chạy 5 server thì có 5 bản; khi dữ liệu đổi, bạn phải xóa ở cả 5 nơi, nếu không người dùng F5 mỗi lần trúng một server khác sẽ thấy giá trị nhảy qua lại.
- Mất sạch khi restart hoặc deploy, nên ngay sau deploy database bị dồn tải.
- Tốn RAM của chính ứng dụng, có thể làm process bị kill vì hết bộ nhớ.

**Cache dùng chung (distributed cache) như Redis:** mọi instance đọc ghi cùng một nơi qua mạng. Xóa một key là mọi server cùng thấy, cache không mất khi ứng dụng restart, và có thể chia sẻ cho nhiều service. Đổi lại mỗi lần đọc tốn một round trip mạng, và có thêm một hệ thống cần vận hành.

**Redis** (REmote DIctionary Server) là một **kho key–value lưu trong RAM**, rất phổ biến cho cache. Memcached là một lựa chọn khác, đơn giản hơn (chỉ key–value chuỗi), nhưng Redis phổ biến hơn nhờ nhiều cấu trúc dữ liệu và tính năng. Các phần dưới đây giải thích Redis hoạt động bên trong thế nào, vì hiểu nó giúp bạn tránh những lỗi kinh điển.
:::
:::en
## 2. Where does the cache live? Why Redis?

Caches exist at many layers: the browser, CDN, reverse proxy, the application's own memory, and a **shared cache** like Redis (see the overview in [Multi-layer caching](#/fullstack/middle/multi-layer-caching)). This article focuses on server-side caching.

**In-process memory cache** (a `Map` or an LRU library): the fastest, since there's no network, just a memory access inside the process. But:
- Each instance has its own cache. Five servers mean five copies; when data changes you must clear all five, or users refreshing the page and hitting a different server each time will see values flip back and forth.
- It's wiped on every restart or deploy, so the database takes a load spike right after deploying.
- It uses the application's own RAM, and can get the process killed for running out of memory.

**A shared (distributed) cache like Redis:** every instance reads and writes one place over the network. Deleting a key is visible to all servers at once, the cache survives application restarts, and several services can share it. In exchange, every read costs a network round trip, and there's one more system to operate.

**Redis** (REmote DIctionary Server) is an **in-memory key–value store**, extremely popular for caching. Memcached is another option, simpler (string key–value only), but Redis is more popular thanks to its data structures and features. The sections below explain how Redis works inside, because understanding it helps you avoid the classic mistakes.
:::

:::vi
## 3. Bên trong Redis: một lệnh được xử lý thế nào

Toàn bộ dữ liệu của một database Redis nằm trong một **bảng băm (hash table) khổng lồ** gọi là keyspace: key là chuỗi, value là một trong các cấu trúc dữ liệu (string, hash, list...). Bên cạnh đó có một bảng băm thứ hai chỉ chứa các key có TTL, ánh xạ key tới **thời điểm hết hạn tuyệt đối** (Unix timestamp tính bằng mili-giây). Vì là bảng băm, tìm một key mất thời gian gần như hằng số, O(1), bất kể có một nghìn hay mười triệu key.

Khi ứng dụng gọi `redis.get('product:42')`, chuyện xảy ra lần lượt như sau:

1. **Client gửi lệnh qua TCP.** Thư viện (ioredis, node-redis...) mã hóa lệnh theo giao thức **RESP** của Redis, một định dạng văn bản đơn giản, và ghi vào một kết nối TCP đã mở sẵn. Thư viện giữ kết nối lâu dài để không phải bắt tay TCP mỗi lần.
2. **Redis phát hiện socket có dữ liệu.** Redis không tạo một thread cho mỗi client. Nó dùng **I/O multiplexing** (epoll trên Linux, kqueue trên macOS): một vòng lặp sự kiện hỏi hệ điều hành "trong hàng nghìn socket này, socket nào có dữ liệu để đọc?". Ý tưởng giống event loop của Node.js.
3. **Đọc và phân tích lệnh** từ buffer của client đó.
4. **Thực thi lệnh trên luồng chính:** tra key trong keyspace. Nếu key có TTL, kiểm tra xem đã quá hạn chưa (xem phần 5). Lấy giá trị.
5. **Ghi kết quả vào buffer trả lời**, và vòng lặp sự kiện gửi nó về socket khi socket sẵn sàng ghi.
6. Vòng lặp chuyển sang lệnh tiếp theo, của client này hoặc client khác.

Điểm mấu chốt nằm ở bước 4: **mọi lệnh được thực thi tuần tự trên một luồng**. (Từ Redis 6 có thể bật thêm I/O thread để đọc ghi socket song song, nhưng phần thực thi lệnh vẫn ở một luồng.) Thiết kế này dẫn tới hai hệ quả quan trọng:

- **Mỗi lệnh là nguyên tử.** Không có hai lệnh nào chạy xen kẽ nhau. Hai trăm client cùng gọi `INCR counter` thì kết quả cuối chắc chắn tăng đúng 200, không cần khóa. Đây là lý do Redis hợp để làm bộ đếm và rate limit.
- **Một lệnh chậm chặn tất cả.** `KEYS *` trên mười triệu key phải duyệt cả keyspace; trong lúc đó không client nào được phục vụ. Tương tự với `HGETALL` trên một hash vài triệu trường hay `DEL` một key khổng lồ. Vì vậy trên production dùng `SCAN` (duyệt từng đợt nhỏ) thay cho `KEYS`, và `UNLINK` (xóa bộ nhớ ở luồng nền) cho key lớn.

Tại sao Redis nhanh dù chỉ một luồng? Vì dữ liệu nằm trong RAM nên không có lúc nào phải chờ đĩa, các thao tác phần lớn là O(1) hoặc O(log N), và không tốn chi phí khóa hay chuyển ngữ cảnh giữa các thread. Nút thắt thường là mạng, không phải CPU.
:::
:::en
## 3. Inside Redis: how a command is processed

All the data of a Redis database lives in one **giant hash table** called the keyspace: keys are strings, values are one of the data structures (string, hash, list...). Alongside it there's a second hash table holding only keys that have a TTL, mapping each key to its **absolute expiry time** (a Unix timestamp in milliseconds). Because it's a hash table, finding a key takes roughly constant time, O(1), whether there are a thousand keys or ten million.

When the application calls `redis.get('product:42')`, this happens in order:

1. **The client sends the command over TCP.** The library (ioredis, node-redis...) encodes it in Redis's **RESP** protocol, a simple text format, and writes it to an already-open TCP connection. Libraries keep long-lived connections so they don't pay for a TCP handshake each time.
2. **Redis notices the socket has data.** Redis doesn't create a thread per client. It uses **I/O multiplexing** (epoll on Linux, kqueue on macOS): an event loop asks the OS "of these thousands of sockets, which ones have data to read?". It's the same idea as Node.js's event loop.
3. **It reads and parses the command** from that client's buffer.
4. **It executes the command on the main thread:** look the key up in the keyspace. If the key has a TTL, check whether it's past due (see section 5). Fetch the value.
5. **It writes the result to the reply buffer**, and the event loop sends it to the socket when the socket is writable.
6. The loop moves on to the next command, from this client or another.

The crux is step 4: **every command executes sequentially on one thread**. (Since Redis 6 you can enable extra I/O threads to read and write sockets in parallel, but command execution stays on one thread.) This design has two important consequences:

- **Each command is atomic.** No two commands ever interleave. If two hundred clients call `INCR counter` at once, the final value is guaranteed to go up by exactly 200, with no locks. That's why Redis suits counters and rate limiting.
- **One slow command blocks everyone.** `KEYS *` over ten million keys walks the whole keyspace; meanwhile no client gets served. The same goes for `HGETALL` on a hash with millions of fields or `DEL` on a huge key. So in production use `SCAN` (iterate in small batches) instead of `KEYS`, and `UNLINK` (frees memory in a background thread) for big keys.

Why is Redis fast with only one thread? Because data is in RAM so it never waits on disk, most operations are O(1) or O(log N), and there's no locking or context switching between threads. The bottleneck is usually the network, not the CPU.
:::

```mermaid
flowchart LR
    C1["App instance 1"] -- "RESP over TCP" --> EL
    C2["App instance 2"] -- "RESP over TCP" --> EL
    C3["App instance 3"] -- "RESP over TCP" --> EL
    EL["Event loop (epoll): which sockets are readable?"] --> P["Parse command"]
    P --> X["Execute on main thread, one command at a time"]
    X --> KS[("Keyspace hash table")]
    X --> EX[("Expires table: key to deadline")]
    X --> R["Reply buffer"]
    R --> EL
```

:::vi
Sơ đồ trên cho thấy vì sao "một luồng" không có nghĩa là "một client": nhiều instance ứng dụng gửi lệnh cùng lúc, nhưng tất cả đi qua một hàng duy nhất ở bước thực thi. Hàng này vừa là nguồn gốc của tính nguyên tử, vừa là lý do một lệnh nặng làm cả hệ thống đứng.
:::
:::en
The diagram shows why "one thread" doesn't mean "one client": many application instances send commands at once, but they all pass through a single line at the execution step. That line is both where atomicity comes from and why one heavy command stalls the whole system.
:::

:::vi
## 4. Các kiểu dữ liệu của Redis

Chọn đúng kiểu dữ liệu giúp code gọn và hiệu quả hơn nhiều so với lưu mọi thứ dưới dạng chuỗi JSON. Ví dụ với một object người dùng: nếu lưu dạng chuỗi JSON, muốn tăng `login_count` bạn phải `GET`, parse, sửa, `SET` lại, và hai request đồng thời có thể ghi đè lên nhau (mất một lượt tăng). Nếu lưu dạng Hash, `HINCRBY user:7 login_count 1` là một lệnh nguyên tử trên server, không có race.

Quy tắc chọn nhanh: cache nguyên một object đọc ra nguyên khối thì dùng **String** chứa JSON; cần sửa từng trường thì dùng **Hash**; cần thứ tự theo điểm số thì dùng **Sorted Set**.
:::
:::en
## 4. Redis data types

Choosing the right type keeps code simpler and far more efficient than storing everything as JSON strings. Take a user object: stored as a JSON string, incrementing `login_count` means `GET`, parse, modify, `SET` back, and two concurrent requests can overwrite each other (losing one increment). Stored as a Hash, `HINCRBY user:7 login_count 1` is one atomic command on the server, with no race.

Quick rule: caching a whole object that you read as one block, use a **String** holding JSON; updating individual fields, use a **Hash**; ordering by score, use a **Sorted Set**.
:::

| Kiểu / Type | Mô tả / Description | Lệnh tiêu biểu / Typical commands | Dùng cho / Use for |
|---|---|---|---|
| String | Chuỗi, số, JSON đã serialize / Text, numbers, serialized JSON | `GET`, `SET ... EX`, `INCR`, `SET ... NX` | Cache object, bộ đếm / Cached objects, counters |
| Hash | Map trường → giá trị trong một key / Field → value map under one key | `HSET`, `HGET`, `HGETALL`, `HINCRBY` | Object nhiều trường, sửa từng trường / Objects with per-field updates |
| List | Danh sách có thứ tự, thêm/lấy hai đầu / Ordered list, push/pop at both ends | `LPUSH`, `RPOP`, `LRANGE` | Hàng đợi đơn giản, hoạt động gần đây / Simple queues, recent activity |
| Set | Tập hợp không trùng / Unique members | `SADD`, `SISMEMBER`, `SINTER` | Tag, người đã like, phần tử duy nhất / Tags, likers, unique items |
| Sorted Set (ZSET) | Tập hợp có điểm, tự sắp xếp / Members with scores, kept sorted | `ZADD`, `ZRANGE`, `ZINCRBY` | Bảng xếp hạng, sliding window rate limit / Leaderboards, sliding-window rate limits |
| Stream | Log sự kiện chỉ ghi thêm / Append-only event log | `XADD`, `XREADGROUP` | Hàng đợi sự kiện có consumer group / Event queues with consumer groups |

```bash
SET product:42 '{"id":42,"name":"Phone A","price":499}' EX 300   # string with a 5-minute TTL
GET product:42
TTL product:42            # seconds left, -1 = no expiry, -2 = key doesn't exist

HSET user:7 name "An" plan "pro"
HINCRBY user:7 login_count 1   # atomic per-field update, no read-modify-write race

INCR page:home:views      # atomic counter
ZADD leaderboard 1500 "an" 1320 "binh"
ZREVRANGE leaderboard 0 9 WITHSCORES   # top 10 (ZRANGE ... REV since Redis 6.2)

DEL product:42            # invalidate
UNLINK big:report:2025    # delete a large key, memory freed in the background
SCAN 0 MATCH product:* COUNT 100       # iterate keys safely; never KEYS * in production
```

:::vi
## 5. TTL và hết hạn: key "chết" thế nào?

Đặt `SET product:42 ... EX 300` nghĩa là "key này sống 300 giây". Nhiều người nghĩ Redis có một bộ đếm giờ cho mỗi key và xóa đúng giây thứ 300. Thực tế không phải vậy, vì hàng triệu bộ đếm giờ sẽ quá tốn kém. Redis làm như sau:

1. **Khi đặt TTL:** Redis tính `deadline = now + 300000ms` và lưu vào bảng expires. Chỉ vậy thôi, không có timer nào được tạo.
2. **Hết hạn thụ động (lazy/passive expiration):** mỗi khi có lệnh chạm vào key (`GET`, `HGET`, `EXISTS`...), trước khi trả kết quả Redis so `now` với deadline. Nếu đã quá hạn, nó xóa key ngay và trả về như thể key chưa từng tồn tại (`nil`). Nhờ vậy client **không bao giờ đọc được** một key đã hết hạn.
3. **Hết hạn chủ động (active expiration):** chỉ có bước 2 thì một key hết hạn mà không ai đọc lại sẽ nằm mãi trong RAM. Vì vậy định kỳ (tần suất do tham số `hz` quyết định, mặc định khoảng 10 lần mỗi giây), Redis lấy ngẫu nhiên một nhóm nhỏ key có TTL, xóa những key đã quá hạn; nếu tỷ lệ key hết hạn trong mẫu còn cao, nó lặp lại ngay, có giới hạn thời gian để không chặn luồng chính quá lâu. Đây là thuật toán xác suất: bộ nhớ của key hết hạn được thu hồi dần, không tức thì. Chi tiết thuật toán đã được tinh chỉnh qua các phiên bản Redis, nhưng nguyên lý "lấy mẫu định kỳ" vẫn giữ.

Theo dõi một key qua thời gian:

| Thời điểm | Sự kiện | Trạng thái trong Redis | Client thấy gì |
|---|---|---|---|
| t=0s | `SET k v EX 300` | keyspace có `k`, expires có `k → t+300s` | |
| t=120s | `TTL k` | không đổi | `180` |
| t=301s | chưa ai đọc | `k` vẫn nằm trong RAM (đã quá hạn) | |
| t=302s | active expiration lấy mẫu trúng `k` | `k` bị xóa khỏi cả hai bảng | |
| hoặc t=301s | có client `GET k` trước | lazy expiration xóa `k` ngay khi đọc | `nil` |

Vài chi tiết về TTL hay gây bug:
- **`SET` ghi đè cũng xóa TTL cũ.** Nếu bạn `SET k v2` không kèm `EX`, key trở thành vĩnh viễn. Muốn giữ TTL cũ thì dùng tùy chọn `KEEPTTL` (từ Redis 6.0), còn với cache thì cứ đặt lại `EX` mỗi lần ghi.
- **Các lệnh sửa giá trị như `INCR`, `HSET`, `LPUSH` không xóa TTL**; chỉ các lệnh thay thế hẳn giá trị (`SET`, `GETSET`...) mới làm vậy.
- **`EXPIRE` gọi riêng sau một lệnh ghi không nguyên tử.** Nếu ứng dụng crash giữa `INCR` và `EXPIRE`, key sẽ không bao giờ hết hạn. Khi có thể, gộp vào một lệnh (`SET ... EX`) hoặc dùng `MULTI`/Lua script.
:::
:::en
## 5. TTLs and expiration: how does a key "die"?

`SET product:42 ... EX 300` means "this key lives for 300 seconds". Many people imagine Redis keeps a timer per key and deletes it at exactly second 300. It doesn't, because millions of timers would be far too expensive. Here's what Redis does:

1. **When the TTL is set:** Redis computes `deadline = now + 300000ms` and stores it in the expires table. That's all; no timer is created.
2. **Passive (lazy) expiration:** whenever a command touches the key (`GET`, `HGET`, `EXISTS`...), before replying Redis compares `now` with the deadline. If it has passed, it deletes the key right there and answers as if the key never existed (`nil`). So a client **can never read** an expired key.
3. **Active expiration:** with step 2 alone, an expired key nobody reads again would sit in RAM forever. So periodically (the rate is governed by the `hz` setting, about 10 times a second by default), Redis samples a small random set of keys with TTLs and deletes the expired ones; if a high share of the sample was expired, it repeats right away, with a time budget so it doesn't block the main thread for long. It's a probabilistic algorithm: memory from expired keys is reclaimed gradually, not instantly. The exact algorithm has been tuned across Redis versions, but the "sample periodically" principle remains.

Following one key over time:

| Time | Event | State inside Redis | What the client sees |
|---|---|---|---|
| t=0s | `SET k v EX 300` | keyspace has `k`, expires has `k → t+300s` | |
| t=120s | `TTL k` | unchanged | `180` |
| t=301s | nobody reads it | `k` still sits in RAM (already past due) | |
| t=302s | active expiration samples `k` | `k` removed from both tables | |
| or t=301s | a client runs `GET k` first | lazy expiration deletes `k` on read | `nil` |

TTL details that commonly cause bugs:
- **An overwriting `SET` also clears the old TTL.** If you `SET k v2` without `EX`, the key becomes permanent. To keep the old TTL use the `KEEPTTL` option (since Redis 6.0); for caches, simply set `EX` again on every write.
- **Commands that modify a value, like `INCR`, `HSET`, `LPUSH`, keep the TTL**; only commands that replace the value outright (`SET`, `GETSET`...) clear it.
- **A separate `EXPIRE` after a write isn't atomic.** If the app crashes between `INCR` and `EXPIRE`, the key never expires. Where possible combine them into one command (`SET ... EX`) or use `MULTI`/a Lua script.
:::

:::vi
## 6. Eviction: khi RAM đầy thì sao?

Hết hạn (expiration) và loại bỏ (eviction) là hai cơ chế khác nhau, hay bị nhầm trong phỏng vấn:
- **Expiration** xóa key vì **hết TTL**, do bạn chủ động đặt.
- **Eviction** xóa key vì **hết bộ nhớ**, kể cả key còn hạn, theo chính sách bạn cấu hình.

Redis có giới hạn `maxmemory`. Khi một lệnh ghi khiến bộ nhớ vượt giới hạn, Redis xử lý theo `maxmemory-policy`:

1. Lệnh ghi đến, Redis thấy bộ nhớ dùng đã vượt `maxmemory`.
2. Nếu policy là `noeviction` (giá trị mặc định), lệnh ghi bị **từ chối với lỗi**, lệnh đọc vẫn chạy bình thường. Đây là lựa chọn đúng khi Redis chứa dữ liệu không được phép mất (hàng đợi, session), nhưng là lựa chọn tệ cho cache thuần, vì cache đầy thì ứng dụng bắt đầu nhận lỗi.
3. Nếu là một policy loại bỏ, Redis chọn key "nạn nhân" và xóa cho tới khi xuống dưới giới hạn, rồi mới thực hiện lệnh ghi.

Các policy chính:
- `allkeys-lru`: xóa key **lâu nhất chưa được dùng** trong toàn bộ key. Lựa chọn phổ biến cho cache.
- `allkeys-lfu`: xóa key **ít được dùng nhất** (đếm tần suất, từ Redis 4.0). Tốt khi có một nhóm key "nóng" ổn định.
- `volatile-lru`, `volatile-lfu`, `volatile-random`, `volatile-ttl`: chỉ chọn trong các key **có TTL**; `volatile-ttl` ưu tiên key sắp hết hạn nhất. Dùng khi một Redis vừa làm cache (có TTL) vừa chứa dữ liệu bền (không TTL).
- `allkeys-random`: xóa ngẫu nhiên.

Một chi tiết đáng biết: LRU của Redis là **LRU xấp xỉ**. Để có LRU chính xác phải duy trì một danh sách liên kết sắp xếp toàn bộ key theo thời gian truy cập, tốn thêm bộ nhớ và công sức cho mỗi lần đọc. Thay vào đó, mỗi key lưu thời điểm truy cập gần nhất, và khi cần loại bỏ, Redis lấy mẫu vài key (số lượng do `maxmemory-samples` quyết định) rồi xóa key cũ nhất trong mẫu. Kết quả đủ gần LRU thật mà rẻ hơn nhiều.

Hệ quả thực tế: nếu thấy hit ratio tụt và chỉ số `evicted_keys` trong `INFO stats` tăng nhanh, cache của bạn đang quá nhỏ so với tập dữ liệu nóng, key bị đá ra trước khi kịp được đọc lại.
:::
:::en
## 6. Eviction: what happens when RAM is full?

Expiration and eviction are two different mechanisms, often confused in interviews:
- **Expiration** removes a key because **its TTL ran out**, which you set deliberately.
- **Eviction** removes keys because **memory ran out**, including keys that haven't expired, following a policy you configure.

Redis has a `maxmemory` limit. When a write would push memory over the limit, Redis applies `maxmemory-policy`:

1. A write arrives and Redis sees memory usage is over `maxmemory`.
2. If the policy is `noeviction` (the default), the write is **rejected with an error**, while reads keep working. That's the right choice when Redis holds data that must not be lost (queues, sessions), but a bad one for a pure cache: once the cache fills, the application starts getting errors.
3. With an evicting policy, Redis picks "victim" keys and deletes them until it's under the limit, then performs the write.

The main policies:
- `allkeys-lru`: evict the **least recently used** key among all keys. The common choice for caches.
- `allkeys-lfu`: evict the **least frequently used** key (frequency counting, since Redis 4.0). Good when there's a stable set of "hot" keys.
- `volatile-lru`, `volatile-lfu`, `volatile-random`, `volatile-ttl`: only consider keys **that have a TTL**; `volatile-ttl` prefers the keys closest to expiring. Use these when one Redis is both a cache (with TTLs) and holds durable data (without TTLs).
- `allkeys-random`: evict at random.

A detail worth knowing: Redis's LRU is an **approximate LRU**. Exact LRU needs a linked list ordering every key by access time, which costs extra memory and work on every read. Instead, each key stores its last access time, and when eviction is needed Redis samples a few keys (how many is set by `maxmemory-samples`) and evicts the oldest in the sample. The result is close enough to true LRU at a fraction of the cost.

The practical consequence: if the hit ratio drops while `evicted_keys` in `INFO stats` climbs fast, your cache is too small for its hot data set, and keys are kicked out before they get read again.
:::

```mermaid
stateDiagram-v2
    [*] --> Live: SET key value EX ttl
    Live --> Live: GET (deadline not reached)
    Live --> Live: SET again (value and TTL replaced)
    Live --> Expired: deadline passes
    Expired --> [*]: lazy delete on next access
    Expired --> [*]: active expiration sampling
    Live --> [*]: DEL or UNLINK (invalidation)
    Live --> [*]: evicted by maxmemory policy
```

:::vi
Sơ đồ trạng thái trên tóm tắt bốn cách một key cache biến mất: bạn chủ động xóa (invalidation), hết TTL rồi bị xóa lười lúc đọc, hết TTL rồi bị vòng lấy mẫu dọn, hoặc bị đá ra vì RAM đầy. Chú ý trạng thái `Expired` là trạng thái "đã chết nhưng chưa được dọn": nó vẫn chiếm RAM, nhưng không client nào đọc được nữa.
:::
:::en
The state diagram sums up the four ways a cache key disappears: you delete it on purpose (invalidation), its TTL runs out and it's lazily deleted on access, its TTL runs out and the sampling loop cleans it up, or it's evicted because RAM is full. Note that `Expired` is a "dead but not yet cleaned up" state: it still takes RAM, but no client can read it anymore.
:::

:::vi
## 7. Mẫu cache-aside: luồng đọc

**Cache-aside** (còn gọi là lazy loading) là mẫu phổ biến nhất. Redis không biết gì về database; **ứng dụng** tự điều phối cả hai. Luồng đọc:

1. Tạo key từ tham số, ví dụ `product:v1:42`.
2. Gửi `GET` tới Redis.
3. **Cache hit** (có giá trị): parse JSON, trả về. Database không bị chạm tới.
4. **Cache miss** (`nil`): đọc từ database.
5. Ghi kết quả vào Redis bằng `SET key value EX ttl`, rồi trả về cho client.
6. Những request tiếp theo trong thời gian TTL sẽ đi nhánh hit.

Vì sao gọi là "lazy"? Vì dữ liệu chỉ vào cache **khi có người đọc**. Sản phẩm không ai xem sẽ không bao giờ chiếm RAM. Ưu điểm thứ hai: nếu Redis sập, luồng này vẫn đọc được database, chỉ chậm hơn.

Nhược điểm: lần đọc đầu tiên sau khi key hết hạn hoặc bị xóa luôn chậm (phải đi database). Và nếu một key cực "nóng" hết hạn đúng lúc có hàng trăm request đến, tất cả đều miss cùng lúc và cùng lao vào database. Hiện tượng này gọi là **cache stampede**, cách xử lý (khóa, làm mới sớm) nằm trong bài [Chiến lược cache](#/backend/middle/caching-strategies). Ở mức cơ bản, việc thêm **jitter** (một khoảng ngẫu nhiên) vào TTL giúp các key được nạp cùng lúc không hết hạn cùng lúc.

Sơ đồ dưới đây vẽ cả hai nhánh hit và miss.
:::
:::en
## 7. The cache-aside pattern: the read path

**Cache-aside** (also called lazy loading) is the most common pattern. Redis knows nothing about the database; **the application** coordinates both. The read path:

1. Build the key from the parameters, e.g. `product:v1:42`.
2. Send `GET` to Redis.
3. **Cache hit** (a value comes back): parse the JSON and return it. The database isn't touched.
4. **Cache miss** (`nil`): read from the database.
5. Write the result to Redis with `SET key value EX ttl`, then return it to the client.
6. Subsequent requests within the TTL take the hit branch.

Why "lazy"? Because data only enters the cache **when someone reads it**. A product nobody views never takes up RAM. A second upside: if Redis goes down, this path can still read the database, just more slowly.

Downsides: the first read after a key expires or is deleted is always slow (it goes to the database). And if a very "hot" key expires just as hundreds of requests arrive, they all miss at once and all hit the database. This is called a **cache stampede**; how to handle it (locking, early refresh) is in [Caching strategies](#/backend/middle/caching-strategies). At a basic level, adding **jitter** (a random amount) to TTLs keeps keys that were loaded together from expiring together.

The diagram below shows both the hit and miss branches.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API server
    participant R as Redis cache
    participant D as Database
    C->>A: GET /products/42
    A->>R: GET product v1 42
    alt cache hit
        R-->>A: JSON value
        A-->>C: 200 from cache
    else cache miss
        R-->>A: nil
        A->>D: SELECT product 42
        D-->>A: row
        A->>R: SET key value EX 300 plus jitter
        A-->>C: 200 from database
    end
```

:::vi
## 8. Cache-aside: luồng ghi và race condition

Khi dữ liệu thay đổi (cập nhật giá, xóa sản phẩm), cache-aside làm:
1. **Ghi vào database trước.**
2. **Xóa key** tương ứng trong cache. Lần đọc sau sẽ miss và nạp dữ liệu mới.

Hai câu hỏi phỏng vấn kinh điển nằm ở đây: vì sao **xóa** thay vì **ghi giá trị mới** vào cache, và vì sao **database trước, cache sau**?

**Vì sao không cập nhật cache trực tiếp?** Xét hai admin cùng sửa giá sản phẩm 42 gần như đồng thời. Request A đặt giá 100, request B đặt giá 200. Mỗi request làm "UPDATE database rồi SET cache". Các thao tác của hai request có thể xen kẽ nhau như sau:

| Bước | Request A (giá 100) | Request B (giá 200) | Database | Cache |
|---|---|---|---|---|
| 1 | UPDATE price=100 | | 100 | 50 (cũ) |
| 2 | | UPDATE price=200 | 200 | 50 |
| 3 | | SET cache=200 | 200 | 200 |
| 4 | SET cache=100 (A bị chậm, ví dụ do GC pause) | | 200 | **100** ❌ |

Database nói giá 200, cache nói 100, và sai lệch này tồn tại cho tới khi hết TTL. Nếu thay bước "SET cache" bằng "DEL cache", ở bước 4 A chỉ xóa một key đã bị xóa; lần đọc sau sẽ nạp giá 200 đúng từ database. Xóa là **idempotent**: xóa hai lần hay theo thứ tự nào thì kết quả vẫn là "không có key", nên không phụ thuộc thứ tự.

**Vì sao database trước, cache sau?** Nếu xóa cache trước rồi mới ghi database, trong khoảng giữa hai bước một request đọc có thể miss, đọc giá **cũ** từ database (chưa kịp cập nhật) và nạp lại giá cũ vào cache. Kết quả: cache cũ cho tới khi hết TTL. Ghi database trước thu hẹp cửa sổ này rất nhiều.

**Vẫn còn một race hiếm gặp** ngay cả với "database trước, xóa sau", được vẽ trong sơ đồ dưới: một request đọc bị miss, đọc giá cũ từ database, nhưng bị chậm trước khi kịp `SET`; trong lúc đó request ghi cập nhật database và xóa cache; cuối cùng request đọc mới `SET` giá cũ vào. Trường hợp này đòi hỏi request đọc chậm hơn cả một lượt ghi database, nên hiếm, và **TTL là lưới an toàn** giới hạn thời gian sai. Đó là lý do luôn đặt TTL cho key cache, kể cả khi bạn đã invalidate cẩn thận. Các kỹ thuật chặt hơn (xóa trễ thêm một lần, dùng version) thuộc bài cấp Middle.

Một nguồn lỗi phổ biến hơn nhiều so với race: **quên invalidate** ở những đường ghi khác. Admin panel, script migration, một service khác ghi thẳng vào database. Nếu không phải mọi đường ghi đều đi qua cùng một hàm có xóa cache, bạn sẽ có dữ liệu cũ, và chỉ TTL mới cứu được.
:::
:::en
## 8. Cache-aside: the write path and race conditions

When data changes (a price update, a deleted product), cache-aside does:
1. **Write to the database first.**
2. **Delete the key** from the cache. The next read misses and loads fresh data.

Two classic interview questions live here: why **delete** rather than **write the new value** into the cache, and why **database first, cache second**?

**Why not update the cache directly?** Consider two admins editing product 42's price almost simultaneously. Request A sets it to 100, request B to 200. Each request does "UPDATE the database, then SET the cache". Their operations can interleave like this:

| Step | Request A (price 100) | Request B (price 200) | Database | Cache |
|---|---|---|---|---|
| 1 | UPDATE price=100 | | 100 | 50 (old) |
| 2 | | UPDATE price=200 | 200 | 50 |
| 3 | | SET cache=200 | 200 | 200 |
| 4 | SET cache=100 (A was delayed, e.g. by a GC pause) | | 200 | **100** ❌ |

The database says 200, the cache says 100, and the mismatch lasts until the TTL runs out. Replace "SET cache" with "DEL cache" and in step 4 A merely deletes an already-deleted key; the next read loads the correct 200 from the database. Deletion is **idempotent**: deleting twice, in any order, still ends at "no key", so ordering doesn't matter.

**Why database first, cache second?** If you delete the cache first and then write the database, a read in between can miss, read the **old** value from the not-yet-updated database, and put the old value back in the cache. Result: a stale cache until the TTL expires. Writing the database first shrinks that window dramatically.

**One rare race remains** even with "database first, delete second", drawn in the diagram below: a read misses, reads the old value from the database, but gets delayed before its `SET`; meanwhile a writer updates the database and deletes the key; finally the reader `SET`s the old value. This requires the read to be slower than an entire database write, so it's rare, and **the TTL is the safety net** that bounds how long it stays wrong. That's why you always set a TTL on cache keys, even when you invalidate carefully. Tighter techniques (a second delayed delete, versioning) belong to the Middle-level article.

A far more common source of bugs than races: **forgetting to invalidate** on other write paths. An admin panel, a migration script, another service writing straight to the database. Unless every write path goes through the same function that clears the cache, you'll serve stale data, and only the TTL will save you.
:::

```mermaid
sequenceDiagram
    participant RD as Reader request
    participant W as Writer request
    participant R as Redis cache
    participant D as Database
    RD->>R: GET product 42
    R-->>RD: nil (miss)
    RD->>D: SELECT price
    D-->>RD: price 50 (old)
    Note over RD: reader is delayed here
    W->>D: UPDATE price to 200
    W->>R: DEL product 42
    RD->>R: SET product 42 with price 50
    Note over R,D: cache 50 vs database 200 until the TTL expires
```

:::vi
## 9. Ví dụ code: cache-aside chịu lỗi

Đoạn code dưới đây gom các ý ở trên lại: key có namespace và version, TTL có jitter, invalidate sau khi ghi database, và quan trọng nhất là **Redis lỗi không được làm sập API**.

Vài điểm cần giải thích:
- **Namespace và version trong key** (`product:v1:42`). Khi bạn đổi cấu trúc object được cache (thêm trường, đổi định dạng), chỉ cần tăng lên `v2`. Code mới đọc key mới, key cũ tự chết theo TTL. Không cần xóa hàng loạt, và code cũ đang chạy trong lúc deploy không đọc phải dữ liệu định dạng mới.
- **Timeout ngắn cho lệnh Redis.** Nếu Redis treo mà client chờ 30 giây, cache từ chỗ tăng tốc biến thành chỗ làm chậm. Đặt timeout ở mức vài chục đến vài trăm mili-giây tùy hệ thống, hết giờ thì coi như miss.
- **Cache cả kết quả "không tìm thấy"** trong thời gian ngắn (negative caching). Nếu không, ai đó liên tục gọi `/products/999999` (không tồn tại) sẽ luôn miss và luôn đi database.
- **Ghi cache theo kiểu fire-and-forget**: lỗi khi `SET` chỉ cần log, không được làm hỏng response vì dữ liệu đã có từ database.
:::
:::en
## 9. Code: fault-tolerant cache-aside

The code below combines the points above: namespaced and versioned keys, TTL jitter, invalidation after the database write, and most importantly **a Redis failure must not take the API down**.

Some points to explain:
- **Namespace and version in the key** (`product:v1:42`). When you change the shape of the cached object (add a field, change the format), just bump to `v2`. New code reads new keys, old keys die by TTL. No mass deletion is needed, and old code still running mid-deploy never reads data in the new format.
- **A short timeout on Redis calls.** If Redis hangs and the client waits 30 seconds, the cache turns from a speed-up into a slow-down. Set a timeout of tens to a few hundred milliseconds depending on the system, and treat a timeout as a miss.
- **Cache "not found" results too**, briefly (negative caching). Otherwise someone repeatedly calling `/products/999999` (which doesn't exist) always misses and always hits the database.
- **Write to the cache fire-and-forget**: a failed `SET` only needs logging; it must not break the response, since the data already came from the database.
:::

```ts
import Redis from 'ioredis'

// Fail fast: a slow cache is worse than no cache
const redis = new Redis(process.env.REDIS_URL!, {
  commandTimeout: 200,          // ms; a timed-out command rejects and we treat it as a miss
  maxRetriesPerRequest: 1,
})

const PRODUCT_TTL = 300   // seconds
const NOT_FOUND_TTL = 30  // short TTL for negative caching
const NOT_FOUND = '__nf__'
const productKey = (id: number) => `product:v1:${id}` // namespaced, versioned keys

export async function getProduct(id: number) {
  const key = productKey(id)

  // 1. Try the cache, but never let a Redis outage take the API down
  try {
    const cached = await redis.get(key)
    if (cached === NOT_FOUND) return null              // cached "not found"
    if (cached !== null) return JSON.parse(cached)     // hit
  } catch (err) {
    logger.warn({ err, key }, 'redis get failed, falling back to db')
  }

  // 2. Miss: load from the source of truth
  const product = await db.products.findById(id)

  // 3. Populate with a TTL; jitter spreads out expirations of keys loaded together
  const ttl = product ? PRODUCT_TTL + Math.floor(Math.random() * 30) : NOT_FOUND_TTL
  const value = product ? JSON.stringify(product) : NOT_FOUND
  redis.set(key, value, 'EX', ttl).catch((err) => logger.warn({ err, key }, 'redis set failed'))

  return product
}

export async function updateProduct(id: number, data: ProductUpdate) {
  const product = await db.products.update(id, data) // 1. write the database first
  try {
    await redis.del(productKey(id))                   // 2. then invalidate
  } catch (err) {
    // The TTL bounds how long the stale value can live; alert if this happens often
    logger.error({ err, id }, 'cache invalidation failed')
  }
  return product
}
```

:::vi
Theo dõi trạng thái khi chạy một chuỗi request với TTL 300 giây:

| Thời điểm | Request | Nhánh | Database bị gọi? | Cache sau request |
|---|---|---|---|---|
| t=0 | `getProduct(42)` | miss | có | `product:v1:42` = giá 50, TTL ~310s |
| t=5 | `getProduct(42)` | hit | không | không đổi |
| t=60 | `updateProduct(42, giá 70)` | ghi | có (UPDATE) | key bị xóa |
| t=61 | `getProduct(42)` | miss | có | giá 70, TTL mới |
| t=62 | `getProduct(999)` | miss, không tìm thấy | có | `product:v1:999` = `__nf__`, TTL 30s |
| t=63 | `getProduct(999)` | hit (negative) | không | không đổi |
| t=80 | Redis sập, `getProduct(42)` | lỗi → fallback | có | không ghi được, chỉ log warn |
:::
:::en
Tracking the state over a sequence of requests with a 300-second TTL:

| Time | Request | Branch | Database called? | Cache after the request |
|---|---|---|---|---|
| t=0 | `getProduct(42)` | miss | yes | `product:v1:42` = price 50, TTL ~310s |
| t=5 | `getProduct(42)` | hit | no | unchanged |
| t=60 | `updateProduct(42, price 70)` | write | yes (UPDATE) | key deleted |
| t=61 | `getProduct(42)` | miss | yes | price 70, fresh TTL |
| t=62 | `getProduct(999)` | miss, not found | yes | `product:v1:999` = `__nf__`, TTL 30s |
| t=63 | `getProduct(999)` | hit (negative) | no | unchanged |
| t=80 | Redis down, `getProduct(42)` | error → fallback | yes | can't write, only a warn log |
:::

:::vi
## 10. Thiết kế key, persistence và khi Redis sập

**Key phải chứa mọi thứ làm kết quả khác nhau.** Nếu response phụ thuộc user, ngôn ngữ, quyền, tham số phân trang, thì tất cả phải nằm trong key: `user:42:cart`, `products:list:v1:lang=vi:page=2:sort=price`. Thiếu một thành phần là trả nhầm dữ liệu, tệ nhất là trả dữ liệu riêng tư của người này cho người khác. Quy ước đặt tên thường gặp là các đoạn ngăn bởi dấu hai chấm, từ tổng quát tới cụ thể, giúp đọc dễ và `SCAN MATCH` theo tiền tố được.

**Persistence:** Redis có thể lưu xuống đĩa qua snapshot **RDB** (chụp toàn bộ dữ liệu định kỳ) và/hoặc log **AOF** (ghi thêm từng lệnh ghi). Khi khởi động lại, Redis nạp lại từ đó. Nhưng với RDB, những gì ghi sau lần chụp cuối sẽ mất; với AOF, mức an toàn phụ thuộc cấu hình fsync. Với vai trò cache, hãy thiết kế như thể **Redis có thể trống rỗng bất cứ lúc nào**: database luôn là nguồn sự thật.

**Khi Redis sập**, một hệ thống thiết kế đúng sẽ:
1. Lệnh Redis hết timeout nhanh, code coi như miss.
2. Mọi request đọc đi thẳng database: API chậm hơn nhưng vẫn đúng.
3. Log warn và cảnh báo cho đội vận hành.

Nhưng cẩn thận bước 2: nếu cache đang gánh 95% lượt đọc, database đột ngột nhận gấp nhiều lần tải bình thường và có thể sập theo. Vì vậy cần connection pool có giới hạn, rate limit, hoặc circuit breaker (xem [Resilience](#/backend/senior/resilience)). Nếu Redis còn giữ session, rate limit hay hàng đợi thì sập Redis là sự cố lớn hơn nhiều, và cần replication kèm failover (Redis Sentinel, Redis Cluster hoặc dịch vụ managed).

Sơ đồ dưới tóm tắt luồng quyết định khi đọc, gồm cả nhánh Redis lỗi.
:::
:::en
## 10. Key design, persistence, and when Redis goes down

**A key must contain everything that makes the result differ.** If the response depends on the user, language, permissions or pagination parameters, they all belong in the key: `user:42:cart`, `products:list:v1:lang=vi:page=2:sort=price`. Missing one piece means serving the wrong data, at worst one person's private data to someone else. The common naming convention is colon-separated segments from general to specific, which reads well and lets you `SCAN MATCH` by prefix.

**Persistence:** Redis can save to disk via **RDB** snapshots (the whole data set, periodically) and/or an **AOF** log (appending each write command). On restart it reloads from them. But with RDB, writes after the last snapshot are lost; with AOF, how safe you are depends on the fsync setting. As a cache, design as if **Redis could be empty at any moment**: the database is always the source of truth.

**When Redis goes down**, a well-designed system:
1. Redis calls time out quickly and the code treats them as misses.
2. Every read goes straight to the database: the API is slower but still correct.
3. It logs warnings and alerts the operators.

But watch step 2: if the cache was absorbing 95% of reads, the database suddenly gets many times its normal load and may fall over too. So you need bounded connection pools, rate limiting, or a circuit breaker (see [Resilience](#/backend/senior/resilience)). If Redis also holds sessions, rate limits or queues, losing it is a much bigger incident, and you need replication with failover (Redis Sentinel, Redis Cluster or a managed service).

The diagram below sums up the read decision flow, including the Redis-failure branch.
:::

```mermaid
flowchart TD
    A["Request arrives"] --> B["Build key with all varying parts"]
    B --> C{"Redis GET within timeout?"}
    C -- "Error or timeout" --> F["Log warn, treat as miss"]
    C -- "Value found" --> D{"Negative marker?"}
    D -- "Yes" --> N["Return 404"]
    D -- "No" --> H["Return cached value"]
    C -- "nil" --> F
    F --> G["Query database"]
    G --> I{"Row exists?"}
    I -- "Yes" --> J["SET value EX ttl plus jitter, fire and forget"]
    I -- "No" --> K["SET marker EX short ttl"]
    J --> L["Return value"]
    K --> N
```

:::vi
## 11. Nên cache cái gì, và các ứng dụng khác của Redis

**Nên cache:** dữ liệu **đọc nhiều, ghi ít**, tính toán tốn kém, và **chấp nhận được việc cũ một chút**: danh mục sản phẩm, cấu hình, trang chủ, kết quả báo cáo, kết quả gọi API bên ngoài, thông tin profile công khai. Câu hỏi để chọn TTL: "nếu người dùng thấy giá trị cũ X giây thì có sao không?". Cấu hình hệ thống có thể chịu vài phút; giá khuyến mãi sắp hết giờ có lẽ chỉ chịu vài giây.

**Cẩn thận hoặc không nên cache:** dữ liệu cần chính xác tuyệt đối theo thời gian thực (số dư tài khoản, tồn kho lúc thanh toán; có thể cache để hiển thị nhưng lúc thanh toán phải kiểm tra lại database), dữ liệu thay đổi liên tục, dữ liệu riêng tư của từng người (nếu cache thì **key phải chứa user ID**).

**Đo hiệu quả:** theo dõi **hit ratio** = số hit / tổng số lần đọc. Redis có sẵn `keyspace_hits` và `keyspace_misses` trong `INFO stats`. Hit ratio thấp nghĩa là cache gần như vô dụng mà mỗi request vẫn tốn thêm một round trip. Nguyên nhân thường gặp: TTL quá ngắn, key chứa thành phần quá chi tiết (ví dụ timestamp) nên không bao giờ trùng, hoặc bộ nhớ quá nhỏ nên key bị evict.

Redis còn được dùng cho nhiều việc khác ngoài cache, đều dựa trên tính nguyên tử của từng lệnh và TTL:
- **Lưu session** dùng chung giữa nhiều server (xem [Authentication và session](#/backend/fresher/auth-basics)).
- **Rate limiting:** `INCR` + `EXPIRE` theo key `ratelimit:<ip>:<phút>` (xem [Rate limiting và idempotency](#/backend/middle/rate-limiting)).
- **Bảng xếp hạng** với Sorted Set.
- **Hàng đợi tác vụ:** các thư viện như BullMQ xây trên Redis (xem [Background job](#/backend/junior/background-jobs)).
- **Pub/Sub** để gửi thông điệp realtime giữa các instance.
- **Khóa phân tán** đơn giản với `SET key value NX PX 30000`, nhưng cần hiểu rõ giới hạn của nó (khóa hết hạn trong khi tiến trình giữ khóa vẫn đang chạy) trước khi dùng cho việc quan trọng.

Trong ví dụ rate limit bên dưới, `INCR` nguyên tử đảm bảo nhiều instance cùng đếm đúng. Lưu ý `INCR` và `EXPIRE` là hai lệnh riêng: nếu process chết giữa hai lệnh, key không có TTL; ở đây rủi ro nhỏ vì tên key chứa số phút nên không bị dùng lại, nhưng key đó sẽ nằm mãi trong RAM nếu policy không evict.
:::
:::en
## 11. What to cache, and Redis's other uses

**Good to cache:** data that's **read often, written rarely**, expensive to compute, and **fine to be slightly stale**: product catalogs, configuration, the homepage, report results, external API responses, public profile data. The question for choosing a TTL: "if users see a value that's X seconds old, does it matter?". System configuration can tolerate minutes; a flash-sale price about to end can perhaps tolerate seconds.

**Be careful or don't cache:** data that must be exactly real-time (account balances, stock at checkout; you can cache for display, but checkout must re-check the database), constantly changing data, and per-user private data (if you cache it, **the key must include the user ID**).

**Measure it:** track the **hit ratio** = hits / total reads. Redis exposes `keyspace_hits` and `keyspace_misses` in `INFO stats`. A low hit ratio means the cache is nearly useless while every request still pays an extra round trip. Common causes: TTLs too short, keys with overly specific parts (a timestamp, say) so they never repeat, or too little memory so keys get evicted.

Redis is used for much more than caching, all built on per-command atomicity and TTLs:
- **Session storage** shared across servers (see [Authentication and sessions](#/backend/fresher/auth-basics)).
- **Rate limiting:** `INCR` + `EXPIRE` on keys like `ratelimit:<ip>:<minute>` (see [Rate limiting and idempotency](#/backend/middle/rate-limiting)).
- **Leaderboards** with Sorted Sets.
- **Task queues:** libraries like BullMQ are built on Redis (see [Background jobs](#/backend/junior/background-jobs)).
- **Pub/Sub** for realtime messages between instances.
- **Simple distributed locks** with `SET key value NX PX 30000`, though you must understand their limits (the lock can expire while its holder is still working) before using them for anything critical.

In the rate limit example below, the atomic `INCR` ensures many instances count correctly. Note that `INCR` and `EXPIRE` are two separate commands: if the process dies between them, the key has no TTL; the risk here is small because the key name contains the minute so it's never reused, but that key would sit in RAM forever unless the policy evicts it.
:::

```ts
// Fixed-window rate limit: max 100 requests per IP per minute
export async function isRateLimited(ip: string): Promise<boolean> {
  const key = `ratelimit:${ip}:${Math.floor(Date.now() / 60_000)}`
  const count = await redis.incr(key)           // atomic, even across many app instances
  if (count === 1) await redis.expire(key, 60)  // first hit in this window sets the expiry
  return count > 100
}
```

:::vi
## 12. Lỗi hay gặp

- **Không đặt TTL:** dữ liệu cũ tồn tại mãi, và Redis đầy dần. Với policy mặc định `noeviction`, đến lúc đầy thì mọi lệnh ghi bắt đầu lỗi.
- **`SET` lại mà quên `EX`:** key từng có TTL trở thành vĩnh viễn.
- **Quên invalidate** khi cập nhật dữ liệu ở một đường khác (admin panel, script, service khác ghi thẳng vào database).
- **Cập nhật cache thay vì xóa**, hoặc xóa cache trước rồi mới ghi database: mở cửa cho race condition ở phần 8.
- **Key không chứa đủ ngữ cảnh:** cache `/me` hay giỏ hàng theo key chung, trả dữ liệu người này cho người khác. Cũng tương tự với ngôn ngữ, quyền, tham số phân trang.
- **Ứng dụng sập khi Redis sập:** không có timeout, không bắt lỗi. Cache phải là tối ưu hóa, không phải điểm chết.
- **Dùng `KEYS *`** trên production: duyệt toàn bộ keyspace trên luồng duy nhất và chặn mọi client. Dùng `SCAN`.
- **Key quá lớn:** một JSON vài MB hay một list hàng triệu phần tử; đọc ghi và xóa đều chậm, chặn các lệnh khác.
- **Coi Redis là database chính** cho dữ liệu không được phép mất mà không cấu hình persistence và replication phù hợp.
- **Nhiều key hết hạn cùng lúc** (cùng TTL, nạp cùng lúc), dồn tải đột ngột vào database; thêm jitter vào TTL.
- **Cache quá sớm:** thêm cache trước khi đo và tối ưu query (thiếu index chẳng hạn), che giấu vấn đề thật và thêm độ phức tạp.
:::
:::en
## 12. Common mistakes

- **No TTL:** stale data lives forever and Redis slowly fills up. With the default `noeviction` policy, once it's full every write starts failing.
- **Re-`SET`ting without `EX`:** a key that had a TTL becomes permanent.
- **Forgetting to invalidate** when data is updated through another path (admin panel, scripts, another service writing straight to the database).
- **Updating the cache instead of deleting**, or deleting the cache before writing the database: opens the door to the races in section 8.
- **Keys missing context:** caching `/me` or a cart under a shared key, serving one person's data to another. Same with language, permissions and pagination parameters.
- **The app dies when Redis dies:** no timeout, no error handling. A cache must be an optimization, not a single point of failure.
- **Using `KEYS *`** in production: it walks the whole keyspace on the only execution thread and blocks every client. Use `SCAN`.
- **Huge keys:** a multi-megabyte JSON or a list with millions of items; reads, writes and deletes are all slow and block other commands.
- **Treating Redis as the primary database** for data that must not be lost, without proper persistence and replication.
- **Many keys expiring at once** (same TTL, loaded together), sending a sudden load spike to the database; add jitter to TTLs.
- **Caching too early:** adding a cache before measuring and fixing the query (a missing index, say), hiding the real problem and adding complexity.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Redis là gì? Vì sao nó nhanh dù chỉ chạy lệnh trên một luồng? / What is Redis, and why is it fast with single-threaded command execution?</summary>

:::vi
Redis là kho dữ liệu key–value lưu trong bộ nhớ, hỗ trợ nhiều cấu trúc dữ liệu như string, hash, list, set, sorted set và stream, có TTL cho từng key. Nó nhanh vì dữ liệu nằm trong RAM nên không phải chờ đĩa, keyspace là bảng băm nên tra key là O(1), các cấu trúc dữ liệu được tối ưu cho từng thao tác, và việc thực thi lệnh trên một luồng loại bỏ chi phí khóa và chuyển ngữ cảnh. Redis dùng I/O multiplexing (epoll) để một vòng lặp phục vụ hàng nghìn kết nối. Thực thi tuần tự còn khiến mỗi lệnh là nguyên tử, ví dụ `INCR` an toàn khi nhiều client gọi cùng lúc. Đổi lại, một lệnh chậm như `KEYS *` sẽ chặn mọi client khác, nên phải dùng `SCAN`.
:::
:::en
Redis is an in-memory key–value store supporting data structures like strings, hashes, lists, sets, sorted sets and streams, with a TTL per key. It's fast because data lives in RAM so it never waits on disk, the keyspace is a hash table so lookups are O(1), its data structures are optimized per operation, and single-threaded command execution removes locking and context-switch overhead. It uses I/O multiplexing (epoll) so one loop serves thousands of connections. Sequential execution also makes each command atomic, e.g. `INCR` is safe with many concurrent clients. The trade-off is that one slow command like `KEYS *` blocks every other client, so you use `SCAN`.
:::

</details>

<details>
<summary>Q2. Giải thích mẫu cache-aside. Khi cập nhật dữ liệu thì xử lý cache thế nào, và vì sao? / Explain cache-aside. How do you handle the cache on updates, and why?</summary>

:::vi
Khi đọc, ứng dụng tìm trong cache trước; hit thì trả luôn, miss thì đọc database, ghi kết quả vào cache với TTL rồi trả về. Khi cập nhật, em ghi database trước rồi xóa key trong cache. Em chọn xóa thay vì ghi giá trị mới vì hai request cập nhật đồng thời có thể ghi cache theo thứ tự ngược với database: database giữ giá trị của request sau, cache giữ giá trị của request trước. Xóa là idempotent nên không phụ thuộc thứ tự. Em ghi database trước vì nếu xóa cache trước, một request đọc chen vào giữa có thể nạp lại giá trị cũ từ database chưa cập nhật. Vẫn còn một race hiếm (request đọc chậm ghi đè giá trị cũ sau khi đã xóa), nên TTL luôn là lưới an toàn.
:::
:::en
On read, the app checks the cache first; on a hit it returns, on a miss it reads the database, writes the result to the cache with a TTL, and returns it. On update, I write the database first and then delete the cache key. I delete rather than write the new value because two concurrent updates can write the cache in the opposite order to the database: the database keeps the later request's value, the cache keeps the earlier one's. Deletion is idempotent, so order doesn't matter. I write the database first because if I delete the cache first, a read squeezing in between can reload the old value from the not-yet-updated database. One rare race remains (a slow reader writing the old value back after the delete), so the TTL is always the safety net.
:::

</details>

<details>
<summary>Q3. Đoán xem: API GET /me được cache với key "me". Chuyện gì xảy ra? / Predict: GET /me is cached under the key "me". What happens?</summary>

:::vi
Người đầu tiên gọi sau khi cache hết hạn sẽ nạp profile của họ vào key `me`, và mọi người dùng khác gọi `/me` trong thời gian TTL đều nhận được profile của người đó. Đây là lỗi rò rỉ dữ liệu nghiêm trọng. Key cache phải chứa mọi thứ làm kết quả khác nhau, ở đây là user ID, ví dụ `user:42:profile`; tương tự với ngôn ngữ, quyền hay tham số query. Với dữ liệu riêng tư, em cũng cân nhắc có cần cache không, và đảm bảo các tầng cache khác như CDN không cache response này, bằng `Cache-Control: private` hoặc `no-store`.
:::
:::en
The first caller after expiry loads their profile into the key `me`, and every other user calling `/me` during the TTL receives that person's profile. That's a serious data leak. A cache key must include everything that makes the result differ, here the user ID, e.g. `user:42:profile`; likewise language, permissions or query parameters. For private data I'd also question whether caching is needed, and make sure other cache layers like a CDN don't cache the response, using `Cache-Control: private` or `no-store`.
:::

</details>

<details>
<summary>Q4. Key đã hết TTL thì Redis xóa nó ngay lúc đó không? Expiration khác eviction thế nào? / Does Redis delete a key at the exact moment its TTL ends? How does expiration differ from eviction?</summary>

:::vi
Không. Redis chỉ lưu deadline của key, không tạo timer. Key hết hạn bị xóa theo hai cách: lười, tức là khi có lệnh chạm vào key thì Redis kiểm tra deadline, quá hạn thì xóa và trả `nil`; và chủ động, tức là định kỳ Redis lấy mẫu ngẫu nhiên các key có TTL và xóa những key đã quá hạn, lặp lại nếu tỷ lệ hết hạn cao. Vì vậy client không bao giờ đọc được key hết hạn, nhưng bộ nhớ có thể được thu hồi chậm hơn một chút. Eviction là chuyện khác: khi bộ nhớ vượt `maxmemory`, Redis xóa key kể cả còn hạn theo `maxmemory-policy`, ví dụ `allkeys-lru`. Policy mặc định là `noeviction`, tức là từ chối lệnh ghi, nên Redis dùng làm cache thường được đổi sang `allkeys-lru` hoặc `allkeys-lfu`.
:::
:::en
No. Redis only stores the key's deadline; it doesn't create a timer. Expired keys are removed in two ways: lazily, where any command touching the key checks the deadline and, if passed, deletes it and returns `nil`; and actively, where Redis periodically samples random keys with TTLs and deletes the expired ones, repeating if the expired share is high. So a client never reads an expired key, but memory may be reclaimed a little later. Eviction is different: when memory exceeds `maxmemory`, Redis removes keys, even unexpired ones, according to `maxmemory-policy`, e.g. `allkeys-lru`. The default policy is `noeviction`, which rejects writes, so a Redis used as a cache is usually switched to `allkeys-lru` or `allkeys-lfu`.
:::

</details>

<details>
<summary>Q5. Nếu Redis bị sập thì hệ thống của bạn thế nào? / What happens to your system if Redis goes down?</summary>

:::vi
Nếu Redis chỉ dùng làm cache, hệ thống nên tiếp tục chạy, chỉ chậm hơn. Em đặt timeout ngắn cho lệnh Redis, bắt lỗi khi đọc ghi cache và coi như miss để rơi về database, ghi log và cảnh báo. Nhưng database có thể không chịu nổi khi toàn bộ lưu lượng đổ về cùng lúc, nên cần connection pool có giới hạn, rate limit hoặc circuit breaker. Khi Redis lên lại và trống rỗng, cũng sẽ có một đợt miss hàng loạt, nên cần chú ý tải database lúc đó. Nếu Redis còn dùng cho session, rate limit hay hàng đợi thì ảnh hưởng lớn hơn, nên phải có replication và failover, ví dụ Redis Sentinel, Redis Cluster hoặc dịch vụ managed.
:::
:::en
If Redis is only a cache, the system should keep working, just slower. I set short timeouts on Redis calls, catch cache errors and treat them as misses that fall back to the database, and log and alert. But the database may not cope with all traffic landing on it at once, so I'd have bounded connection pools, rate limiting or a circuit breaker. When Redis comes back empty, there's also a wave of misses, so database load needs watching then too. If Redis also holds sessions, rate limits or queues, the impact is bigger, so it needs replication and failover, e.g. Redis Sentinel, Redis Cluster or a managed service.
:::

</details>

<details>
<summary>Q6. Khi nào không nên dùng cache? / When shouldn't you use a cache?</summary>

:::vi
Khi dữ liệu phải chính xác theo thời gian thực như số dư hay tồn kho lúc thanh toán; khi dữ liệu thay đổi liên tục nên hit ratio thấp; khi query vốn đã nhanh, thêm cache chỉ thêm một round trip và thêm độ phức tạp. Em cũng không thêm cache trước khi đo: nhiều khi query chậm là do thiếu index hay N+1, sửa tận gốc thì không cần cache. Cache luôn kéo theo chi phí về tính nhất quán, invalidation và vận hành thêm một hệ thống, nên chỉ dùng khi lợi ích đo được rõ ràng, và sau khi thêm thì theo dõi hit ratio để chắc nó thực sự có ích.
:::
:::en
When data must be exactly real-time, like balances or stock at checkout; when data changes constantly so the hit ratio is low; when the query is already fast, so caching just adds a round trip and complexity. I also wouldn't add a cache before measuring: slow queries are often a missing index or N+1, and fixing the root cause removes the need. Caching always brings costs in consistency, invalidation and operating another system, so I use it only when the benefit is clearly measured, and afterwards I track the hit ratio to make sure it actually helps.
:::

</details>

:::vi
## 14. Tóm tắt

- Cache lưu bản sao của kết quả tốn kém để đọc nhanh hơn và giảm tải; cái giá là bản sao có thể cũ.
- Redis: keyspace là bảng băm trong RAM, lệnh thực thi tuần tự trên một luồng nên mỗi lệnh nguyên tử, nhưng một lệnh chậm chặn tất cả (`SCAN` thay `KEYS`).
- TTL chỉ là một deadline; key hết hạn bị xóa lười khi đọc và bị dọn dần bằng lấy mẫu định kỳ. `SET` lại không kèm `EX` sẽ xóa TTL.
- Eviction khác expiration: khi vượt `maxmemory`, Redis xóa key theo policy; cache thuần nên dùng `allkeys-lru`/`allkeys-lfu` thay vì `noeviction` mặc định.
- Cache-aside: đọc cache, miss thì đọc database rồi `SET ... EX`; khi ghi thì cập nhật database **rồi xóa** key. TTL (kèm jitter) là lưới an toàn cho các race còn lại.
- Key phải chứa đủ ngữ cảnh (user ID, ngôn ngữ, tham số) và có version; Redis lỗi thì timeout nhanh và rơi về database.
:::
:::en
## 14. Summary

- A cache keeps a copy of expensive results for faster reads and less load; the price is that the copy can be stale.
- Redis: the keyspace is an in-memory hash table, commands run sequentially on one thread so each is atomic, but one slow command blocks everyone (`SCAN`, not `KEYS`).
- A TTL is just a deadline; expired keys are deleted lazily on access and cleaned up gradually by periodic sampling. Re-`SET`ting without `EX` clears the TTL.
- Eviction isn't expiration: above `maxmemory`, Redis removes keys by policy; a pure cache should use `allkeys-lru`/`allkeys-lfu` instead of the default `noeviction`.
- Cache-aside: read the cache, on a miss read the database and `SET ... EX`; on writes update the database **then delete** the key. TTLs (with jitter) are the safety net for the remaining races.
- Keys must carry full context (user ID, language, parameters) and a version; when Redis fails, time out fast and fall back to the database.
:::
