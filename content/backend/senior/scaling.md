---
title_vi: "Scale hệ thống: vertical, horizontal, sharding, replication"
title_en: "Scaling: vertical, horizontal, sharding, replication"
summary_vi: Khi hệ thống chậm dần vì tải tăng, bạn có bốn đòn bẩy chính - máy to hơn, thêm máy, nhân bản dữ liệu để đọc, và chia dữ liệu để ghi. Bài này giải thích cách tìm điểm nghẽn bằng số, điều kiện để tầng app scale ngang, cách một request được định tuyến tới đúng shard, vì sao mod N làm di chuyển gần hết dữ liệu, quy trình resharding không downtime, và những gì hỏng khi scale sai.
summary_en: When a system slows down under growing load you have four main levers - a bigger machine, more machines, copies of the data for reads, and splitting the data for writes. This explains finding the bottleneck with numbers, what the app tier needs to scale out, how a request is routed to the right shard, why mod N moves almost all data, a zero-downtime resharding procedure, and what breaks when you scale wrong.
tags: scalability, sharding, replication, system-design, database, interview
---

:::vi
## 1. Vấn đề: tải tăng thì cái gì nghẽn trước?

"Scale" không phải là một kỹ thuật mà là câu trả lời cho câu hỏi: **khi tải tăng gấp 10 lần, thành phần nào hết tài nguyên trước?** Có thể là CPU của tầng app, số connection tới database, IOPS của đĩa, băng thông mạng, hay một khóa (lock) mà mọi request cùng tranh nhau.

Một senior không bắt đầu bằng "dùng Kubernetes và sharding", mà bắt đầu bằng việc **đo và tìm điểm nghẽn (bottleneck)**. Scale một thành phần không phải là điểm nghẽn thì tốn tiền mà không nhanh hơn. Ví dụ: thêm 20 instance app trong khi database đã 95% CPU chỉ khiến database chết nhanh hơn, vì có thêm connection và query đổ vào.

Hai câu hỏi định hướng:
- Hệ thống **đọc nhiều hay ghi nhiều**? Đọc nhiều thì cache và read replica giải quyết được phần lớn. Ghi nhiều thì cuối cùng phải chia dữ liệu (sharding).
- Thành phần đó **stateless hay stateful**? Stateless (app server) scale ngang rất dễ. Stateful (database, cache, queue) mới là phần khó, vì dữ liệu phải nằm ở đâu đó và mọi bản sao phải thống nhất.

**Công cụ lập luận: định luật Little.** Số request đang được xử lý đồng thời = tốc độ đến × thời gian xử lý. Một service nhận 2.000 request/giây, mỗi request giữ một connection DB trung bình 20ms, thì trung bình có 2.000 × 0,02 = **40 connection** bận cùng lúc. Nếu query chậm lại thành 200ms, con số thành 400, vượt pool và vượt giới hạn connection của database. Phép tính này giải thích vì sao một query chậm đi 10 lần có thể làm sập cả hệ thống dù lưu lượng không đổi, và vì sao "thêm máy app" không giúp gì khi DB là nơi request phải chờ.
:::
:::en
## 1. The problem: when load grows, what chokes first?

"Scaling" isn't a technique; it's the answer to the question: **when load grows 10x, which component runs out of resources first?** It might be app-tier CPU, database connections, disk IOPS, network bandwidth, or a lock every request fights over.

A senior engineer doesn't start with "use Kubernetes and sharding"; they start by **measuring and finding the bottleneck**. Scaling a component that isn't the bottleneck costs money without making anything faster. For example, adding 20 app instances while the database sits at 95% CPU only kills the database faster, with more connections and queries pouring in.

Two guiding questions:
- Is the system **read-heavy or write-heavy**? Read-heavy is mostly solved by caching and read replicas. Write-heavy eventually forces you to split the data (sharding).
- Is the component **stateless or stateful**? Stateless (app servers) scales out easily. Stateful (databases, caches, queues) is the hard part, because the data has to live somewhere and every copy has to agree.

**A reasoning tool: Little's law.** Requests in flight = arrival rate × time in system. A service receiving 2,000 requests/s where each holds a DB connection for 20ms on average has 2,000 × 0.02 = **40 connections** busy at once. If queries slow to 200ms, that becomes 400, exceeding the pool and the database's connection limit. This arithmetic explains why a query getting 10x slower can take down the whole system at constant traffic, and why "more app servers" doesn't help when the DB is where requests wait.
:::

:::vi
## 2. Vertical và horizontal scaling

**Vertical scaling (scale up)**: dùng máy mạnh hơn: nhiều CPU, nhiều RAM, đĩa nhanh hơn.
- Ưu: không phải sửa code, không có bài toán phân tán, transaction và JOIN vẫn hoạt động bình thường.
- Nhược: có trần (máy to nhất cũng có giới hạn), giá tăng nhanh hơn tuyến tính ở dải cao, vẫn là **single point of failure**, và nâng cấp thường cần restart hoặc failover.

**Horizontal scaling (scale out)**: thêm nhiều máy giống nhau, chia tải bằng load balancer.
- Ưu: gần như không có trần với tầng stateless, chịu lỗi tốt hơn (mất một máy vẫn chạy), có thể tự động co giãn (autoscaling).
- Nhược: cần ứng dụng **stateless**, và với tầng dữ liệu thì phát sinh mọi vấn đề của hệ phân tán.

Vì sao RAM lại quan trọng với database? Vì database đọc dữ liệu theo trang (page). Nếu **working set** (phần dữ liệu được truy cập thường xuyên, như đơn hàng 30 ngày gần nhất và các index của nó) nằm vừa trong bộ nhớ đệm, đa số đọc không chạm đĩa. Khi working set vượt RAM, tỉ lệ cache hit giảm, mỗi lần miss là một lần đọc đĩa chậm hơn hàng trăm lần, và độ trễ tăng vọt dù CPU còn rảnh. Đó là lý do nâng RAM thường là cách scale dọc hiệu quả nhất.

Đừng xem thường vertical scaling cho database. Một máy PostgreSQL hiện đại với RAM đủ chứa working set và SSD NVMe phục vụ được tải rất lớn. Nhiều công ty sharding quá sớm và trả giá bằng độ phức tạp nhiều năm. Quy tắc thực dụng: **scale ngang tầng app, scale dọc database càng lâu càng tốt**, kết hợp cache và read replica, chỉ sharding khi ghi hoặc dung lượng thật sự vượt quá một máy.
:::
:::en
## 2. Vertical and horizontal scaling

**Vertical scaling (scale up)**: use a more powerful machine: more CPU, more RAM, faster disks.
- Pros: no code changes, no distributed-systems problems, transactions and JOINs keep working.
- Cons: there's a ceiling (the biggest machine has limits), cost grows faster than linearly at the high end, it's still a **single point of failure**, and upgrades often need a restart or failover.

**Horizontal scaling (scale out)**: add more identical machines and spread load with a load balancer.
- Pros: practically no ceiling for stateless tiers, better fault tolerance (lose a machine and keep running), autoscaling.
- Cons: requires a **stateless** application, and for the data tier brings every distributed-systems problem.

Why does RAM matter so much for databases? Because databases read data in pages. If the **working set** (the data accessed frequently, like the last 30 days of orders and their indexes) fits in the buffer cache, most reads never touch disk. When the working set outgrows RAM, the cache hit ratio drops, every miss is a disk read hundreds of times slower, and latency spikes even with idle CPU. That's why adding RAM is often the most effective vertical scaling move.

Don't underestimate vertical scaling for databases. A modern PostgreSQL machine with enough RAM for the working set and NVMe SSDs handles very large loads. Many companies shard too early and pay in complexity for years. Practical rule: **scale the app tier out, scale the database up for as long as you can**, add caching and read replicas, and shard only when writes or data size truly exceed one machine.
:::

:::vi
## 3. Tầng app stateless: điều kiện để scale ngang

Load balancer chỉ chia tải đúng nếu **mọi request có thể vào bất kỳ instance nào**. Trình tự một request: client → load balancer chọn instance theo thuật toán (round-robin, ít kết nối nhất, hoặc hash theo client) → instance xử lý, đọc state dùng chung từ Redis hoặc DB → trả về. Nếu instance giữ state cục bộ, request kế tiếp vào instance khác sẽ không thấy state đó.

Những state phải đưa ra ngoài:
- **Session** trong RAM → Redis, hoặc token tự chứa (JWT).
- **File upload** trên đĩa cục bộ → object storage (S3 hoặc tương đương).
- **Cache cục bộ** → cache dùng chung, hoặc chấp nhận mỗi instance có cache riêng có thể lệch nhau trong thời gian TTL.
- **Cron job** chạy trên mọi instance → chạy đúng một nơi (job queue, hoặc leader election), nếu không 10 instance gửi 10 email giống nhau.

"Sticky session" (load balancer luôn gửi một user tới cùng instance) là cách né tránh: nó chạy được, nhưng instance đó chết thì user mất session, và tải lệch khi vài user nặng dính vào một máy.

Sơ đồ dưới đây là kiến trúc cơ bản: tầng app giống hệt nhau, mọi state nằm ở tầng dữ liệu.
:::
:::en
## 3. A stateless app tier: what it takes to scale out

A load balancer only spreads load correctly if **any request can go to any instance**. A request's path: client → the load balancer picks an instance by algorithm (round-robin, least connections, or hashing on the client) → the instance processes it, reading shared state from Redis or the DB → responds. If an instance keeps local state, the next request landing on another instance won't see it.

State that must move out:
- **Sessions** in RAM → Redis, or self-contained tokens (JWT).
- **File uploads** on local disk → object storage (S3 or equivalent).
- **Local caches** → a shared cache, or accept per-instance caches that may disagree for up to the TTL.
- **Cron jobs** running on every instance → run in exactly one place (a job queue, or leader election), or 10 instances send 10 identical emails.

"Sticky sessions" (the load balancer always sends a user to the same instance) are a workaround: they work, but when that instance dies the user loses their session, and load skews when a few heavy users stick to one machine.

The diagram below is the basic architecture: identical app instances, all state in the data tier.
:::

```mermaid
flowchart TD
    C["Clients"] --> LB["Load balancer"]
    LB --> A1["app-1"]
    LB --> A2["app-2"]
    LB --> A3["app-3"]
    A1 --> R[("Redis: sessions, cache")]
    A2 --> R
    A3 --> R
    A1 --> PB["PgBouncer"]
    A2 --> PB
    A3 --> PB
    PB --> P[("PostgreSQL primary")]
    P -- "WAL stream" --> RP1[("Read replica 1")]
    P -- "WAL stream" --> RP2[("Read replica 2")]
    A1 -. "reads that tolerate lag" .-> RP1
    A3 -. "reads that tolerate lag" .-> RP2
    A1 --> S3[("Object storage: uploads")]
```

:::vi
Lưu ý PgBouncer trong sơ đồ: khi tầng app scale ngang, số connection tới DB tăng theo. 50 instance × pool 20 = 1.000 connection tới một PostgreSQL, trong khi mỗi connection PostgreSQL là một process tốn bộ nhớ. Một connection pooler ở giữa gom hàng nghìn connection phía app thành vài chục connection thật tới DB (xem [connection pool](#/backend/middle/connection-pooling)).
:::
:::en
Note PgBouncer in the diagram: as the app tier scales out, DB connections grow with it. 50 instances × a pool of 20 = 1,000 connections to one PostgreSQL, and each PostgreSQL connection is a process that costs memory. A connection pooler in between funnels thousands of app-side connections into a few dozen real DB connections (see [connection pooling](#/backend/middle/connection-pooling)).
:::

:::vi
## 4. Cache và replication: scale đọc

**Cache** thường là đòn bẩy rẻ nhất. Nếu có 200.000 đọc/giây và cache hit 95%, database chỉ nhận 10.000 đọc/giây. Tăng hit rate lên 99% thì còn 2.000: tăng 4 điểm phần trăm hit rate giảm tải DB 5 lần. Chi tiết về invalidation và stampede ở [Chiến lược cache](#/backend/middle/caching-strategies).

**Replication** là giữ nhiều bản sao của cùng dữ liệu. Mô hình phổ biến nhất là **một primary nhận ghi, nhiều read replica nhận đọc**. Primary gửi log thay đổi (WAL ở PostgreSQL, binlog ở MySQL) sang replica, replica áp dụng lại.

Replication giúp **scale đọc** (báo cáo, danh sách, search đọc từ replica) và **sẵn sàng cao** (primary chết thì promote một replica). Nhưng replication **không** scale ghi: mọi lệnh ghi vẫn đi qua primary, và **mỗi replica còn phải áp dụng lại toàn bộ lệnh ghi đó**. Thêm replica thứ năm không làm primary nhẹ đi chút nào về phía ghi; ngược lại primary phải gửi log cho thêm một đích.

Cái giá lớn nhất là **replication lag**: replica chậm hơn primary một khoảng (thường mili-giây, có lúc vài giây hoặc hơn khi tải nặng). User vừa sửa profile, request kế tiếp đọc từ replica, thấy dữ liệu cũ. Cơ chế gửi log, nguồn gốc lag và kỹ thuật read-your-writes nằm ở bài [Replication và consistency](#/backend/senior/consistency-replication).
:::
:::en
## 4. Caching and replication: scaling reads

**Caching** is usually the cheapest lever. With 200,000 reads/s and a 95% hit rate, the database only gets 10,000 reads/s. Raise the hit rate to 99% and it's 2,000: four percentage points of hit rate cut DB load fivefold. Invalidation and stampedes are covered in [Caching strategies](#/backend/middle/caching-strategies).

**Replication** keeps several copies of the same data. The most common model is **one primary taking writes, many read replicas serving reads**. The primary ships its change log (WAL in PostgreSQL, binlog in MySQL) to replicas, which re-apply it.

Replication helps **scale reads** (reports, lists, search read from replicas) and gives **high availability** (promote a replica when the primary dies). But it does **not** scale writes: every write still goes through the primary, and **every replica must re-apply all of those writes**. Adding a fifth replica doesn't lighten the primary's write load at all; if anything, the primary now ships its log to one more destination.

The biggest cost is **replication lag**: a replica trails the primary (usually milliseconds, sometimes seconds or more under heavy load). A user edits their profile, the next request reads from a replica and sees old data. How the log is shipped, where lag comes from and read-your-writes techniques are in [Replication and consistency](#/backend/senior/consistency-replication).
:::

:::vi
## 5. Sharding: chia dữ liệu để scale ghi

**Sharding (horizontal partitioning)** là chia các dòng của một bảng ra nhiều database độc lập, mỗi database (shard) giữ một phần dữ liệu và nhận ghi cho phần đó. Đây là cách duy nhất để tổng năng lực ghi vượt quá một máy.

Quyết định quan trọng nhất là **shard key**: cột dùng để quyết định một dòng nằm ở shard nào. Shard key tốt có ba tính chất:
1. **Phân bố đều** cả dữ liệu lẫn tải, không tạo hot shard.
2. **Đa số query chứa shard key**, để query đi thẳng tới một shard thay vì hỏi tất cả (scatter-gather).
3. **Dữ liệu hay đi cùng nhau nằm chung shard**, để transaction và JOIN không phải vượt shard. Ví dụ SaaS B2B thường shard theo `tenant_id`: mọi dữ liệu của một công ty nằm một chỗ.

Các chiến lược chia:
:::
:::en
## 5. Sharding: splitting data to scale writes

**Sharding (horizontal partitioning)** splits a table's rows across several independent databases; each database (shard) holds part of the data and takes writes for that part. It's the only way for total write capacity to exceed one machine.

The most important decision is the **shard key**: the column that determines which shard a row lives on. A good shard key has three properties:
1. **Even distribution** of both data and load, with no hot shard.
2. **Most queries include the shard key**, so they go straight to one shard instead of asking all of them (scatter-gather).
3. **Data used together lives together**, so transactions and JOINs don't cross shards. B2B SaaS, for instance, often shards by `tenant_id`: all of one company's data lives in one place.

Partitioning strategies:
:::

| Chiến lược / Strategy | Cách hoạt động / How it works | Ưu / Pros | Nhược / Cons |
|---|---|---|---|
| **Range** | Theo khoảng giá trị, ví dụ `user_id 1–1M` / By value ranges, e.g. `user_id 1–1M` | Truy vấn khoảng hiệu quả / Efficient range queries | Dễ hot shard khi key tăng dần (shard mới nhất nhận hết ghi) / Hot shard with increasing keys (newest shard gets all writes) |
| **Hash** | `hash(key) mod N` | Phân bố đều / Even spread | Đổi N thì gần như mọi key đổi chỗ; mất truy vấn khoảng / Changing N moves almost every key; no range queries |
| **Consistent hashing** | Key và node nằm trên một vòng băm / Keys and nodes on a hash ring | Thêm node chỉ di chuyển khoảng 1/N dữ liệu / Adding a node moves only ~1/N of data | Cần virtual node để đều tải / Needs virtual nodes for balance |
| **Directory / lookup** | Bảng tra `key → shard` / A `key → shard` lookup table | Linh hoạt, di chuyển từng tenant / Flexible, move individual tenants | Bảng tra là một thành phần phải luôn sẵn sàng / The directory must be highly available |

:::vi
## 6. Định tuyến: một request tìm đúng shard thế nào

**Vì sao `hash mod N` nguy hiểm.** Giả sử có 4 shard và muốn thêm shard thứ 5. Một key giữ nguyên chỗ chỉ khi `h mod 4 = h mod 5`. Xem vài giá trị băm:
:::
:::en
## 6. Routing: how a request finds the right shard

**Why `hash mod N` is dangerous.** Say there are 4 shards and you want to add a fifth. A key stays put only if `h mod 4 = h mod 5`. Look at a few hash values:
:::

| hash h | h mod 4 | h mod 5 | Kết quả / Result |
|---|---|---|---|
| 17 | 1 | 2 | di chuyển / moves |
| 22 | 2 | 2 | giữ nguyên / stays |
| 35 | 3 | 0 | di chuyển / moves |
| 40 | 0 | 0 | giữ nguyên / stays |
| 53 | 1 | 3 | di chuyển / moves |

:::vi
Tính trên cả chu kỳ 20 giá trị liên tiếp (bội chung nhỏ nhất của 4 và 5), chỉ 4 giá trị cho cùng kết quả, nên **khoảng 80% dữ liệu phải di chuyển** khi thêm một máy, đúng lúc hệ thống đang cần thêm năng lực. Trong lúc di chuyển, mỗi key phải được tìm ở hai nơi.

**Giải pháp: hai tầng ánh xạ (logical shard).** Thay vì băm thẳng ra máy, băm ra một số lượng lớn **shard ảo** cố định (ví dụ 1024), rồi dùng một bảng nhỏ ánh xạ shard ảo → máy thật. Trình tự định tuyến cho `listOrders('acme')`:

1. Lấy shard key từ request: `tenant_id = 'acme'`.
2. Băm: `sha1('acme')`, lấy 4 byte đầu thành số nguyên không dấu.
3. `mod 1024` ra shard ảo, giả sử **737**. Con số 1024 **không bao giờ đổi**, nên tenant `acme` luôn thuộc shard ảo 737.
4. Tra bảng ánh xạ (nằm trong config hoặc một directory service, được cache ở mỗi instance): shard ảo 737 → `db-b`.
5. Lấy connection từ pool của `db-b`, chạy query có `WHERE tenant_id = 'acme'`.

Thêm máy `db-c` nghĩa là chỉ sửa bảng ánh xạ để một số shard ảo trỏ sang `db-c` và di chuyển dữ liệu của **đúng các shard ảo đó**. Không key nào phải băm lại. Ta chọn di chuyển bao nhiêu, lúc nào, từng phần một. Consistent hashing đạt hiệu ứng tương tự bằng cách đặt key và node trên một vòng băm, mỗi key thuộc node đầu tiên theo chiều kim đồng hồ; thêm node chỉ lấy key từ các node lân cận. Logical shard thường dễ vận hành hơn vì bảng ánh xạ tường minh và dễ kiểm tra.
:::
:::en
Over a full cycle of 20 consecutive values (the least common multiple of 4 and 5), only 4 give the same result, so **about 80% of the data must move** when adding one machine, exactly when the system needs more capacity. During the move, every key has to be looked up in two places.

**The fix: two levels of mapping (logical shards).** Instead of hashing straight to a machine, hash to a large, fixed number of **virtual shards** (say 1024), then use a small table mapping virtual shard → physical machine. The routing sequence for `listOrders('acme')`:

1. Take the shard key from the request: `tenant_id = 'acme'`.
2. Hash: `sha1('acme')`, read the first 4 bytes as an unsigned integer.
3. `mod 1024` gives the virtual shard, say **737**. The number 1024 **never changes**, so tenant `acme` always belongs to virtual shard 737.
4. Look up the mapping table (in config or a directory service, cached on each instance): virtual shard 737 → `db-b`.
5. Take a connection from `db-b`'s pool and run the query with `WHERE tenant_id = 'acme'`.

Adding machine `db-c` just means editing the mapping so some virtual shards point to `db-c` and moving the data of **exactly those virtual shards**. No key is rehashed. You choose how much to move, when, piece by piece. Consistent hashing achieves a similar effect by placing keys and nodes on a hash ring, each key belonging to the first node clockwise; adding a node only takes keys from its neighbours. Logical shards are often easier to operate because the mapping is explicit and easy to inspect.
:::

```mermaid
flowchart LR
    Q["Request with tenant_id acme"] --> H["sha1 of tenant_id, first 4 bytes"]
    H --> V["mod 1024 gives virtual shard 737"]
    V --> M{"Shard map lookup, cached per instance"}
    M -- "0 to 511" --> A[("db-a")]
    M -- "512 to 767, includes 737" --> B[("db-b")]
    M -- "768 to 1023" --> C[("db-c, newly added")]
```

```ts
// Logical shards: map keys to many virtual shards, then virtual shards to physical DBs.
// Rebalancing = moving whole virtual shards, never rehashing every key.
import { createHash } from 'node:crypto'
import { Pool } from 'pg'

const VIRTUAL_SHARDS = 1024 // fixed forever; choose generously up front

// Stored in config / a directory service; edited when moving a virtual shard
const shardMap: Record<number, string> = {} // virtualShard -> physical DB name
for (let v = 0; v < VIRTUAL_SHARDS; v++) shardMap[v] = v < 512 ? 'db-a' : 'db-b'

const pools: Record<string, Pool> = {
  'db-a': new Pool({ connectionString: process.env.DB_A_URL }),
  'db-b': new Pool({ connectionString: process.env.DB_B_URL }),
}

function virtualShardOf(tenantId: string): number {
  const h = createHash('sha1').update(tenantId).digest()
  return h.readUInt32BE(0) % VIRTUAL_SHARDS
}

export function poolFor(tenantId: string): Pool {
  return pools[shardMap[virtualShardOf(tenantId)]]
}

// Every query in the tenant's scope goes to exactly one shard
export async function listOrders(tenantId: string) {
  const { rows } = await poolFor(tenantId).query(
    'SELECT id, total FROM orders WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 50',
    [tenantId],
  )
  return rows
}
```

:::vi
**Query không có shard key: scatter-gather.** "50 đơn hàng mới nhất toàn hệ thống" không có `tenant_id`. Router phải:
1. Gửi query `ORDER BY created_at DESC LIMIT 50` tới **mọi** shard song song.
2. Chờ tất cả trả lời. Độ trễ bằng **shard chậm nhất**, và xác suất gặp một shard chậm tăng theo số shard.
3. Gộp các danh sách đã sắp xếp (tổng 50 × số shard dòng), lấy 50 dòng đầu.

Phân trang sâu còn tệ hơn: trang thứ 100 cần mỗi shard trả về 5.000 dòng đầu. Vì vậy các truy vấn xuyên shard thường được phục vụ từ một hệ khác: một search index hoặc kho phân tích được đổ dữ liệu từ mọi shard qua CDC.
:::
:::en
**Queries without the shard key: scatter-gather.** "The 50 newest orders across the system" has no `tenant_id`. The router must:
1. Send `ORDER BY created_at DESC LIMIT 50` to **every** shard in parallel.
2. Wait for all of them. Latency equals the **slowest shard**, and the chance of hitting a slow one grows with the shard count.
3. Merge the sorted lists (50 × shard count rows in total) and take the first 50.

Deep pagination is worse: page 100 needs each shard to return its first 5,000 rows. That's why cross-shard queries are usually served from another system: a search index or analytics store fed from every shard via CDC.
:::

:::vi
## 7. Resharding không downtime: di chuyển một shard ảo

Di chuyển shard ảo 737 từ `db-b` sang `db-c` trong khi hệ thống vẫn nhận ghi:

1. **Snapshot**: sao chép mọi dòng thuộc shard ảo 737 từ `db-b` sang `db-c` (lọc theo các tenant băm ra 737, hoặc theo một cột `virtual_shard` lưu sẵn trong mỗi bảng, cách thứ hai dễ hơn nhiều). Trong lúc này `db-b` vẫn nhận ghi bình thường.
2. **Bắt kịp bằng CDC**: đọc log thay đổi của `db-b` từ thời điểm snapshot (logical replication hoặc công cụ CDC), áp dụng các thay đổi thuộc 737 sang `db-c`. Khoảng cách giảm dần về gần 0.
3. **Chặn ghi ngắn**: đánh dấu shard ảo 737 là "đang di chuyển"; router tạm giữ hoặc từ chối (có retry) các ghi cho 737. Thường chỉ vài giây.
4. **Chờ CDC áp dụng nốt** các thay đổi cuối, kiểm tra nhanh (đếm dòng, checksum).
5. **Đổi bảng ánh xạ**: 737 → `db-c`, tăng **số phiên bản** của bảng ánh xạ, phát tới mọi router.
6. **Mở ghi** cho 737, giờ đi tới `db-c`.
7. **Chặn router cũ**: một instance có thể còn cache bảng ánh xạ phiên bản cũ và gửi ghi cho 737 tới `db-b`. Phòng thủ: `db-b` biết mình không còn sở hữu 737 (ví dụ bảng `owned_virtual_shards` kiểm tra trong ghi, hoặc trigger) và từ chối; router nhận lỗi thì tải lại bảng ánh xạ. Đây là cùng ý tưởng với fencing.
8. **Dọn dẹp**: sau một thời gian quan sát, xóa dữ liệu 737 khỏi `db-b`.

Bước 7 hay bị quên nhất, và hậu quả là các ghi "lạc" vào shard cũ, mất im lặng sau bước 8.
:::
:::en
## 7. Zero-downtime resharding: moving one virtual shard

Moving virtual shard 737 from `db-b` to `db-c` while the system keeps taking writes:

1. **Snapshot**: copy every row belonging to virtual shard 737 from `db-b` to `db-c` (filtering by tenants that hash to 737, or by a `virtual_shard` column stored in every table; the latter is much easier). Meanwhile `db-b` keeps taking writes normally.
2. **Catch up with CDC**: read `db-b`'s change log from the snapshot point (logical replication or a CDC tool) and apply changes belonging to 737 to `db-c`. The gap shrinks towards zero.
3. **Brief write freeze**: mark virtual shard 737 as "moving"; the router holds or rejects (with retry) writes for 737. Usually just seconds.
4. **Wait for CDC to apply** the last changes, then a quick check (row counts, checksums).
5. **Switch the mapping**: 737 → `db-c`, bump the mapping's **version number**, and broadcast it to every router.
6. **Unfreeze writes** for 737, which now go to `db-c`.
7. **Fence stale routers**: some instance may still have the old mapping cached and send writes for 737 to `db-b`. Defence: `db-b` knows it no longer owns 737 (e.g. an `owned_virtual_shards` table checked on write, or a trigger) and rejects them; the router reloads the mapping on that error. It's the same idea as fencing.
8. **Clean up**: after an observation period, delete 737's data from `db-b`.

Step 7 is the one most often forgotten, and the result is writes "lost" to the old shard, silently deleted in step 8.
:::

```mermaid
sequenceDiagram
    participant R as Router
    participant B as db-b (old owner)
    participant C as db-c (new owner)
    participant M as Shard map
    B->>C: snapshot rows of virtual shard 737
    B-->>C: CDC stream of changes for 737
    R->>M: mark 737 as moving
    Note over R: writes for 737 held for a few seconds
    B-->>C: last changes applied, checksums match
    R->>M: set 737 to db-c, map version 42
    R->>C: writes for 737 resume
    Note over B: rejects writes for 737, no longer owner
    R->>B: stale router writes 737 with map version 41
    B-->>R: rejected, reload shard map
```

:::vi
## 8. Tính toán bằng số (back-of-envelope)

Giả sử một hệ thống đặt hàng: 50 triệu đơn mỗi ngày, mỗi đơn tạo khoảng 5 lệnh ghi (đơn hàng, dòng hàng, tồn kho, thanh toán, outbox).

- Ghi trung bình: 50.000.000 × 5 / 86.400 giây ≈ **2.900 ghi/giây**.
- Giờ cao điểm thường gấp vài lần trung bình; lấy hệ số 3: khoảng **8.700 ghi/giây**.
- Dung lượng: mỗi đơn kèm index khoảng 2 KB → 50M × 2 KB = **100 GB/ngày**, khoảng **36 TB/năm**.

Kết luận: tốc độ ghi vài nghìn mỗi giây có thể vẫn nằm trong khả năng của một primary mạnh nếu ghi được batch và index hợp lý; nhưng **36 TB mỗi năm** mới là lý do buộc phải chia: vacuum, backup, restore, tạo index trên một bảng hàng chục TB đều trở nên rất chậm, và working set khó còn vừa RAM. Lựa chọn hợp lý có thể là partition theo thời gian (dữ liệu cũ chuyển sang lưu trữ rẻ) trước, rồi mới sharding nếu ghi tiếp tục tăng. Đây là giả định để minh họa cách lập luận, không phải ngưỡng chung: luôn đo hệ thống của bạn.
:::
:::en
## 8. Back-of-envelope numbers

Take an ordering system: 50 million orders a day, each causing about 5 writes (order, line items, stock, payment, outbox).

- Average writes: 50,000,000 × 5 / 86,400 s ≈ **2,900 writes/s**.
- Peak hours are often several times the average; with a factor of 3: about **8,700 writes/s**.
- Storage: about 2 KB per order including indexes → 50M × 2 KB = **100 GB/day**, about **36 TB/year**.

Conclusion: a few thousand writes per second may still be within reach of a strong primary with batching and sensible indexes; but **36 TB a year** is what forces a split: vacuum, backup, restore and index builds on a table of tens of TB all become very slow, and the working set hardly fits in RAM anymore. A sensible path might be time-based partitioning first (old data to cheaper storage), then sharding if writes keep growing. These are assumptions to illustrate the reasoning, not universal thresholds: always measure your own system.
:::

:::vi
## 9. Cái giá của sharding và lộ trình migrate

Sharding mang lại năng lực ghi, nhưng lấy đi rất nhiều thứ:
- **Query không có shard key** thành scatter-gather (phần 6).
- **Transaction xuyên shard** không còn ACID đơn giản; phải dùng [saga hoặc outbox](#/backend/senior/distributed-transactions).
- **Unique constraint toàn cục** (email duy nhất) không còn database lo hộ; cần bảng tra riêng.
- **ID**: không dùng được auto-increment riêng từng shard vì sẽ trùng; dùng UUID v7, ULID hoặc ID kiểu Snowflake.
- **Hot key**: một tenant khổng lồ có thể vượt quá một shard; cần cơ chế đặt riêng tenant đó (directory cho ngoại lệ).
- **Vận hành**: backup, migration schema, monitoring nhân lên theo số shard.

Lộ trình từ một database sang nhiều shard:
1. Đưa shard key vào mọi bảng và mọi query, kể cả khi vẫn còn một database. Đây là phần tốn công nhất.
2. Thêm tầng định tuyến trong code hoặc proxy, ban đầu mọi shard ảo trỏ về database cũ.
3. Di chuyển dần từng nhóm shard ảo sang database mới theo quy trình phần 7.
4. Kiểm tra số liệu, rồi dọn dữ liệu cũ.

Lựa chọn khác trước khi tự làm: các hệ có sẵn sharding như Citus (mở rộng PostgreSQL), Vitess (cho MySQL), hoặc database phân tán như CockroachDB, YugabyteDB, Spanner. Chúng giảm công sức nhưng vẫn yêu cầu bạn chọn shard key (hoặc khóa phân phối) đúng.
:::
:::en
## 9. The cost of sharding and the migration path

Sharding buys write capacity but takes away a lot:
- **Queries without the shard key** become scatter-gather (section 6).
- **Cross-shard transactions** are no longer simple ACID; you need [sagas or the outbox](#/backend/senior/distributed-transactions).
- **Global unique constraints** (unique email) are no longer enforced by the database; you need a separate lookup table.
- **IDs**: per-shard auto-increment would collide; use UUID v7, ULID or Snowflake-style IDs.
- **Hot keys**: one huge tenant can outgrow a shard; you need a way to place that tenant on its own (a directory for exceptions).
- **Operations**: backups, schema migrations and monitoring multiply by the number of shards.

The path from one database to many shards:
1. Add the shard key to every table and every query, even while there's still one database. This is the most laborious part.
2. Add a routing layer in code or a proxy, initially pointing every virtual shard at the old database.
3. Gradually move groups of virtual shards to new databases using the section 7 procedure.
4. Verify the numbers, then clean up old data.

Alternatives before building it yourself: systems with built-in sharding like Citus (a PostgreSQL extension), Vitess (for MySQL), or distributed databases like CockroachDB, YugabyteDB, Spanner. They reduce the effort but still require you to choose the right shard (distribution) key.
:::

:::vi
## 10. Lỗi hay gặp

- **Scale trước khi đo**: thêm máy app khi điểm nghẽn là database hoặc một lock.
- **Sharding quá sớm**, khi chỉ cần index tốt, cache, read replica và một máy lớn hơn.
- **Range sharding theo thời gian hoặc ID tăng dần**: mọi ghi mới dồn vào một shard.
- **`hash mod N` trực tiếp ra máy**, thêm một máy là di chuyển gần hết dữ liệu.
- **Quên connection**: 50 instance app × pool 20 = 1.000 connection tới một PostgreSQL.
- **Đọc từ replica ngay sau khi ghi** rồi ngạc nhiên vì dữ liệu cũ.
- **App còn state cục bộ** (session trong RAM, file upload trên đĩa, cron trên mọi instance).
- **Resharding không chặn router cũ**, ghi lạc vào shard cũ rồi bị xóa khi dọn dẹp.
:::
:::en
## 10. Common mistakes

- **Scaling before measuring**: adding app servers when the bottleneck is the database or a lock.
- **Sharding too early**, when good indexes, caching, read replicas and a bigger machine would do.
- **Range sharding on time or increasing IDs**: every new write lands on one shard.
- **`hash mod N` straight to machines**, so adding one machine moves almost all data.
- **Forgetting connections**: 50 app instances × a pool of 20 = 1,000 connections to one PostgreSQL.
- **Reading from a replica right after writing**, then being surprised by stale data.
- **Local state in the app** (sessions in RAM, uploads on disk, cron on every instance).
- **Resharding without fencing stale routers**, so writes land on the old shard and get deleted at cleanup.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Database đang quá tải. Bạn xử lý theo thứ tự nào? / The database is overloaded. In what order do you tackle it?</summary>

:::vi
Đầu tiên tôi xem quá tải vì đọc hay ghi, và query nào tốn nhất (`pg_stat_statements`, slow query log), kèm tỉ lệ cache hit của buffer để biết working set còn vừa RAM không. Thứ tự thường từ rẻ đến đắt: sửa query và index; thêm cache cho dữ liệu đọc nhiều; kiểm tra connection pool và đặt pooler; chuyển đọc không cần tươi sang read replica; scale dọc máy database, ưu tiên RAM; partition bảng lớn theo thời gian; tách phần dữ liệu có tải riêng ra database riêng. Sharding là bước cuối, khi ghi hoặc dung lượng thật sự vượt một máy.
:::
:::en
First I check whether the load is reads or writes and which queries cost the most (`pg_stat_statements`, slow query log), plus the buffer cache hit ratio to see whether the working set still fits in RAM. The order is usually cheapest first: fix queries and indexes; cache read-heavy data; check connection pools and add a pooler; move reads that don't need freshness to replicas; scale the database machine up, RAM first; partition big tables by time; split independently loaded data into its own database. Sharding is the last step, when writes or data size genuinely exceed one machine.
:::

</details>

<details>
<summary>Q2. Chọn shard key cho một ứng dụng chat như thế nào? / How would you choose a shard key for a chat app?</summary>

:::vi
Query chính là "lấy tin nhắn mới nhất của một cuộc hội thoại", nên tôi shard theo `conversation_id`: mọi tin của một cuộc trò chuyện nằm cùng shard, đọc và ghi đều đi một shard. Nếu shard theo `user_id` thì một cuộc trò chuyện nhóm sẽ rải trên nhiều shard. Shard theo thời gian thì shard hiện tại nhận toàn bộ ghi. Rủi ro còn lại là nhóm chat rất lớn thành hot key, có thể chia nhỏ theo `(conversation_id, bucket thời gian)`. Danh sách "các cuộc trò chuyện của tôi" là một view khác, lưu riêng theo `user_id`.
:::
:::en
The main query is "latest messages in a conversation", so I'd shard by `conversation_id`: all messages of one conversation share a shard, and reads and writes hit one shard. Sharding by `user_id` would scatter a group chat across shards. Sharding by time sends all writes to the current shard. The remaining risk is a huge group chat becoming a hot key, which can be split by `(conversation_id, time bucket)`. The "my conversations" list is a separate view stored by `user_id`.
:::

</details>

<details>
<summary>Q3. Vì sao hash(key) mod N là ý tưởng tồi khi số shard thay đổi? / Why is hash(key) mod N a bad idea when the shard count changes?</summary>

:::vi
Một key chỉ giữ nguyên chỗ khi `h mod N` bằng `h mod (N+1)`. Từ 4 lên 5, trong mỗi chu kỳ 20 giá trị chỉ 4 giá trị thỏa, nên khoảng 80% dữ liệu phải di chuyển đúng lúc hệ thống đang cần thêm năng lực. Có hai cách tránh: consistent hashing, nơi thêm một node chỉ lấy khoảng 1/N key từ node lân cận; hoặc logical shard, băm ra một số lượng lớn shard ảo cố định như 1024 rồi ánh xạ shard ảo sang máy, và chỉ di chuyển nguyên shard ảo. Cách thứ hai dễ vận hành vì bảng ánh xạ tường minh và di chuyển được từng phần.
:::
:::en
A key only stays put if `h mod N` equals `h mod (N+1)`. Going from 4 to 5, only 4 values in every cycle of 20 qualify, so about 80% of the data has to move right when the system needs more capacity. Two ways around it: consistent hashing, where adding a node takes only about 1/N of the keys from its neighbours; or logical shards, hashing into a large fixed number of virtual shards like 1024 and mapping those to machines, moving only whole virtual shards. The latter is easier to operate because the mapping is explicit and moves happen piece by piece.
:::

</details>

<details>
<summary>Q4. Mô tả cách bạn chuyển một phần dữ liệu sang shard mới mà không downtime. / Describe how you move part of the data to a new shard without downtime.</summary>

:::vi
Tôi di chuyển theo shard ảo. Snapshot dữ liệu của shard ảo sang máy mới trong khi máy cũ vẫn nhận ghi; dùng CDC để bắt kịp thay đổi; khi khoảng cách gần 0 thì chặn ghi cho shard ảo đó vài giây, chờ CDC áp dụng nốt và kiểm tra checksum; đổi bảng ánh xạ, tăng số phiên bản, phát tới mọi router rồi mở ghi. Quan trọng là chặn router còn cache bản cũ: máy cũ phải biết mình không còn sở hữu shard ảo đó và từ chối ghi, router nhận lỗi thì tải lại bảng ánh xạ. Sau một thời gian quan sát mới xóa dữ liệu cũ.
:::
:::en
I move by virtual shard. Snapshot the virtual shard's data to the new machine while the old one keeps taking writes; use CDC to catch up; when the gap is near zero, freeze writes for that virtual shard for a few seconds, let CDC apply the rest and compare checksums; switch the mapping, bump its version, broadcast it to every router and unfreeze. The crucial part is fencing routers with a stale cached mapping: the old machine must know it no longer owns that virtual shard and reject writes, and routers reload the mapping on that error. Only after an observation period do I delete the old data.
:::

</details>

<details>
<summary>Q5. Sau khi thêm read replica, user phàn nàn "vừa lưu xong mà không thấy". Vì sao và sửa thế nào? / After adding read replicas, users complain "I just saved it and it's gone". Why, and how do you fix it?</summary>

:::vi
Đó là replication lag: ghi vào primary, request đọc ngay sau đó đi vào replica chưa áp dụng thay đổi. Cách sửa phổ biến: đọc từ primary trong một khoảng ngắn sau khi user đó ghi; hoặc luôn đọc dữ liệu "của chính mình" từ primary; hoặc theo dõi vị trí log (LSN) sau khi ghi và chỉ đọc từ replica đã bắt kịp vị trí đó. Tôi sẽ không chuyển toàn bộ đọc về primary vì như vậy mất lợi ích của replica.
:::
:::en
That's replication lag: the write went to the primary and the immediately following read hit a replica that hasn't applied it yet. Common fixes: read from the primary for a short window after that user writes; or always read the user's "own" data from the primary; or track the log position (LSN) after the write and only read from replicas that have caught up to it. I wouldn't send all reads to the primary, since that throws away the replicas' benefit.
:::

</details>

<details>
<summary>Q6. Làm sao để tầng app scale ngang được? / What does it take for the app tier to scale horizontally?</summary>

:::vi
App phải stateless: mọi request có thể vào bất kỳ instance nào. Session đưa vào Redis hoặc dùng token; file upload lưu ở object storage; cache dùng chung hoặc chấp nhận cache cục bộ có thể lệch; cron job chỉ chạy một nơi. Thêm health check để load balancer loại instance lỗi, graceful shutdown để không cắt request đang chạy, và đặt connection pooler vì số connection tới database tăng theo số instance. Tôi cũng tính trước bằng định luật Little: số connection cần bằng tốc độ request nhân thời gian giữ connection.
:::
:::en
The app must be stateless: any request can go to any instance. Sessions move to Redis or tokens; uploads to object storage; caches are shared or allowed to diverge locally; cron jobs run in one place. Add health checks so the load balancer drops bad instances, graceful shutdown so in-flight requests aren't cut, and a connection pooler since DB connections grow with instance count. I'd also size it with Little's law: connections needed equal request rate times connection hold time.
:::

</details>

:::vi
## 12. Tóm tắt

- Scale bắt đầu bằng đo đạc; định luật Little cho biết tài nguyên nào sẽ cạn khi tải hoặc độ trễ tăng.
- Scale ngang tầng app stateless; scale dọc database càng lâu càng tốt, ưu tiên để working set vừa RAM.
- Cache và replication scale đọc; replication không scale ghi và gây replication lag.
- Sharding scale ghi; shard key phải phân bố đều, có trong đa số query, gom dữ liệu đi cùng nhau.
- `hash mod N` di chuyển gần hết dữ liệu khi đổi N; dùng logical shard hoặc consistent hashing.
- Resharding: snapshot → CDC → chặn ghi ngắn → đổi bảng ánh xạ có version → chặn router cũ → dọn dẹp.
:::
:::en
## 12. Summary

- Scaling starts with measurement; Little's law shows which resource runs out as load or latency grows.
- Scale the stateless app tier out; scale the database up for as long as possible, keeping the working set in RAM.
- Caching and replication scale reads; replication doesn't scale writes and introduces lag.
- Sharding scales writes; the shard key must distribute evenly, appear in most queries, and keep related data together.
- `hash mod N` moves almost all data when N changes; use logical shards or consistent hashing.
- Resharding: snapshot → CDC → brief write freeze → versioned mapping switch → fence stale routers → clean up.
:::
