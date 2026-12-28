---
title_vi: "Chiến lược cache: cache-aside, invalidation, stampede"
title_en: "Caching strategies: cache-aside, invalidation, stampede"
summary_vi: Thêm cache thì dễ, giữ cache đúng mới khó. Bài này mổ xẻ từng bước cache-aside, read-through, write-through, write-behind; dựng timeline các race condition khi invalidate; tính toán vì sao một key hết hạn có thể đánh sập database; và cơ chế bên trong của single-flight, lock, stale-while-revalidate, làm mới sớm theo xác suất, Bloom filter, jitter.
summary_en: Adding a cache is easy; keeping it correct is hard. This walks step by step through cache-aside, read-through, write-through and write-behind; builds timelines of the race conditions in invalidation; works out why one expiring key can take down a database; and explains how single-flight, locks, stale-while-revalidate, probabilistic early refresh, Bloom filters and jitter work underneath.
tags: cache, redis, performance, consistency, interview
---

:::vi
## 1. Vì sao cache là "một trong hai việc khó nhất"

Ở cấp junior, cache nghĩa là "đọc Redis trước, không có thì đọc database rồi lưu lại" (xem [Caching với Redis](#/backend/junior/caching-basics)). Ở cấp middle, câu hỏi chuyển thành hai câu khó hơn:

1. **Khi dữ liệu thay đổi, cache sai trong bao lâu và sai theo cách nào?**
2. **Khi cache trống hoặc chết, database có chịu nổi không?**

Gốc rễ của câu 1: cache là một **bản sao**. Database và Redis là hai hệ thống riêng, không có transaction chung. Không có cách nào để "ghi DB và xóa cache" xảy ra cùng một khoảnh khắc nguyên tử. Giữa hai thao tác luôn có một khe hở, và mọi request khác có thể chen vào khe hở đó. Vì vậy mục tiêu không phải loại bỏ hoàn toàn độ lệch, mà là **giới hạn** nó: bằng thứ tự thao tác đúng (để khe hở nhỏ và hiếm), và bằng **TTL** (để nếu có sai thì sai tối đa bao lâu).

Gốc rễ của câu 2 nằm ở phép tính hit ratio (tỉ lệ cache trúng). Gọi `h` là hit ratio, độ trễ trung bình của một lần đọc là:

`latency ≈ h × t_cache + (1 − h) × (t_cache + t_db)`

Giả sử Redis mất khoảng 1ms, query DB mất 20ms, `h = 0,95`: trung bình chỉ khoảng 2ms. Còn tải lên DB thì chỉ bằng `1 − h = 5%` lượt đọc, tức giảm **20 lần**. Nhưng hãy đảo ngược phép tính: nếu cache mất trắng, tải DB tăng **20 lần ngay lập tức**. Hit ratio càng cao, DB càng được cấu hình nhỏ đi để tiết kiệm, và càng phụ thuộc vào cache. Cache vừa là công cụ hiệu năng vừa là **một điểm rủi ro về độ sẵn sàng**. Một chiến lược cache tốt phải trả lời được cả hai câu trên.
:::
:::en
## 1. Why caching is "one of the two hard things"

At junior level, caching means "read Redis first; on a miss, read the database and store the result" (see [Caching with Redis](#/backend/junior/caching-basics)). At middle level the question turns into two harder ones:

1. **When data changes, how long is the cache wrong, and in what way?**
2. **When the cache is empty or down, can the database survive?**

The root of question 1: a cache is a **copy**. The database and Redis are separate systems with no shared transaction. There is no way to make "write the DB and delete the cache" happen in one atomic instant. There is always a gap between the two operations, and any other request can slip into it. So the goal is not to eliminate staleness entirely but to **bound** it: with the right order of operations (so the gap is small and rarely hit), and with a **TTL** (so if something goes wrong, it's wrong for at most that long).

The root of question 2 is hit-ratio arithmetic. With hit ratio `h`, the average read latency is:

`latency ≈ h × t_cache + (1 − h) × (t_cache + t_db)`

Say Redis takes about 1ms, a DB query 20ms, and `h = 0.95`: the average is only about 2ms. DB load is just `1 − h = 5%` of reads, a **20x** reduction. Now flip the calculation: if the cache is wiped, DB load jumps **20x instantly**. The higher the hit ratio, the smaller the DB tends to be provisioned to save money, and the more it depends on the cache. A cache is both a performance tool and **an availability risk**. A good caching strategy has to answer both questions.
:::

:::vi
## 2. Cache-aside từng bước

**Cache-aside** (còn gọi là lazy loading) là pattern mặc định: ứng dụng tự quản lý cache, cache không biết gì về database. Đi qua từng bước:

**Đường đọc:**
1. Ứng dụng tính key, ví dụ `product:42`. Key phải chứa **mọi thứ làm kết quả khác nhau**: ID, ngôn ngữ, và user ID nếu dữ liệu cá nhân hóa.
2. `GET product:42`. Nếu có (hit): parse và trả về. Xong.
3. Nếu không có (miss): query DB.
4. `SET product:42 <json> EX <ttl>`: lưu kết quả kèm TTL. Lưu cả khi kết quả là "không tồn tại" (giá trị đặc biệt, TTL ngắn), lý do ở mục 7.
5. Trả kết quả.

**Đường ghi:**
1. Cập nhật DB (nguồn sự thật) và **commit**.
2. `DEL product:42`. Lần đọc tiếp theo sẽ miss và nạp giá trị mới.

Vì sao pattern này phổ biến nhất? Ba lý do. Một, cache chỉ chứa dữ liệu **thực sự được đọc**, không tốn bộ nhớ cho dữ liệu nguội. Hai, nếu Redis chết, ứng dụng vẫn chạy được (chậm hơn), vì DB luôn là nguồn sự thật. Ba, logic nằm ở ứng dụng nên dễ hiểu và dễ debug.

Nhược điểm: lần đọc đầu tiên sau mỗi lần ghi hoặc hết hạn luôn chậm (một miss), và vì đọc DB với ghi cache là hai bước tách rời, nó có các race condition sẽ phân tích ở mục 4. Sơ đồ dưới cho thấy hai đường đọc và ghi.
:::
:::en
## 2. Cache-aside step by step

**Cache-aside** (also called lazy loading) is the default pattern: the application manages the cache itself, and the cache knows nothing about the database. Step by step:

**Read path:**
1. The app builds the key, e.g. `product:42`. The key must contain **everything that makes the result differ**: the ID, the locale, and the user ID if the data is personalized.
2. `GET product:42`. If present (hit): parse and return. Done.
3. If absent (miss): query the DB.
4. `SET product:42 <json> EX <ttl>`: store the result with a TTL. Store it even when the result is "not found" (a sentinel value with a short TTL); section 7 explains why.
5. Return the result.

**Write path:**
1. Update the DB (the source of truth) and **commit**.
2. `DEL product:42`. The next read misses and loads the new value.

Why is this the most common pattern? Three reasons. First, the cache only holds data that is **actually read**, so no memory is wasted on cold data. Second, if Redis dies the app keeps working (slower), because the DB is always the source of truth. Third, the logic lives in the application, so it's easy to understand and debug.

The downsides: the first read after every write or expiry is always slow (a miss), and because reading the DB and writing the cache are two separate steps, it has race conditions analysed in section 4. The diagram below shows both paths.
:::

```mermaid
sequenceDiagram
    participant App as "App server"
    participant R as "Redis"
    participant DB as "Database"
    Note over App,DB: Read path
    App->>R: GET product:42
    R-->>App: nil (miss)
    App->>DB: SELECT product 42
    DB-->>App: row
    App->>R: SET product:42 json EX 300
    Note over App,DB: Write path
    App->>DB: UPDATE product 42 then COMMIT
    DB-->>App: ok
    App->>R: DEL product:42
    Note over App,R: next GET misses and reloads the new value
```

```ts
const TTL = 300 // seconds; the upper bound on staleness if an invalidation is missed

async function getProduct(id: string): Promise<Product | null> {
  const key = `product:${id}`
  const cached = await redis.get(key)
  if (cached !== null) return cached === 'null' ? null : JSON.parse(cached)

  const product = await db.product.findUnique({ where: { id } })
  // Cache negative results briefly to stop penetration (see section 7)
  await redis.set(key, JSON.stringify(product), 'EX', product ? jitter(TTL) : 30)
  return product
}

async function updateProduct(id: string, data: Partial<Product>) {
  await db.product.update({ where: { id }, data }) // 1. write the source of truth (committed)
  await redis.del(`product:${id}`)                  // 2. then invalidate
}

// ±10% randomness so keys written together don't expire together (avalanche)
const jitter = (ttl: number) => Math.round(ttl * (0.9 + Math.random() * 0.2))
```

:::vi
## 3. Các pattern khác: ai chịu trách nhiệm nạp và ghi

Các pattern khác nhau ở hai câu hỏi: **ai đọc DB khi miss** (ứng dụng hay lớp cache) và **khi ghi thì cache được cập nhật đồng bộ, bất đồng bộ hay bị xóa**.

**Read-through:** giống cache-aside về hành vi, nhưng logic "miss thì đọc DB" nằm trong thư viện hoặc lớp cache. Ứng dụng chỉ gọi `cache.get(key)`, lớp cache gọi hàm loader đã đăng ký. Lợi ích thực sự: lớp cache là nơi tự nhiên để đặt single-flight (mục 6), vì mọi miss đều đi qua nó. Đặc tính nhất quán giống cache-aside.

**Write-through:** mỗi lần ghi đi qua lớp cache, lớp cache ghi xuống DB **đồng bộ** rồi mới cập nhật cache và trả về. Các bước: (1) ứng dụng gọi `cache.write(k, v)`; (2) lớp cache ghi DB, chờ thành công; (3) cập nhật bản trong cache; (4) trả về. Kết quả: đọc ngay sau ghi luôn trúng và luôn mới. Cái giá: mỗi lần ghi chậm thêm một bước, cache chứa cả dữ liệu không ai đọc, và nếu nhiều nơi ghi DB mà không qua lớp cache thì cache vẫn cũ. Thường kết hợp read-through + write-through trong cùng một lớp.

**Write-behind (write-back):** (1) ghi vào cache; (2) trả về ngay; (3) một tiến trình nền gom các thay đổi và ghi xuống DB theo lô. Ghi cực nhanh, và nhiều lần ghi cùng một key được **gộp** thành một (một bộ đếm tăng 1000 lần chỉ cần một câu `UPDATE`). Nhưng trong khoảng từ bước 2 đến bước 3, dữ liệu **chỉ tồn tại trong cache**. Cache chết là mất. Chỉ dùng cho dữ liệu chịu được mất mát (lượt xem, analytics) hoặc khi lớp cache có cơ chế bền vững riêng.

**Refresh-ahead:** chủ động làm mới key **trước khi** nó hết hạn, để key nóng không bao giờ miss. Cần dự đoán được key nào sẽ được đọc; làm mới key nguội là lãng phí. Stale-while-revalidate và làm mới sớm theo xác suất ở mục 6 là hai cách hiện thực ý tưởng này.
:::
:::en
## 3. Other patterns: who loads and who writes

The patterns differ on two questions: **who reads the DB on a miss** (the application or the cache layer) and **on a write, is the cache updated synchronously, asynchronously, or deleted**.

**Read-through:** behaves like cache-aside, but the "on miss, read the DB" logic lives in a library or cache layer. The app just calls `cache.get(key)` and the cache layer calls a registered loader. The real benefit: the cache layer is the natural place for single-flight (section 6), because every miss passes through it. Consistency properties are the same as cache-aside.

**Write-through:** every write goes through the cache layer, which writes to the DB **synchronously** before updating the cache and returning. Steps: (1) the app calls `cache.write(k, v)`; (2) the cache layer writes the DB and waits for success; (3) it updates its cached copy; (4) it returns. Result: a read right after a write always hits and is always fresh. The cost: every write is one step slower, the cache also holds data nobody reads, and if other code writes the DB without going through the cache layer, the cache is still stale. It's usually paired with read-through in the same layer.

**Write-behind (write-back):** (1) write to the cache; (2) return immediately; (3) a background process batches changes and writes them to the DB. Writes are very fast, and many writes to the same key are **coalesced** into one (a counter incremented 1000 times needs a single `UPDATE`). But between step 2 and step 3 the data **exists only in the cache**. If the cache dies, it's gone. Use it only for loss-tolerant data (view counts, analytics) or when the cache layer has its own durability.

**Refresh-ahead:** proactively refresh a key **before** it expires so hot keys never miss. You need to predict which keys will be read; refreshing cold keys is waste. Stale-while-revalidate and probabilistic early refresh in section 6 are two ways to implement the idea.
:::

| Pattern | Ai nạp khi miss / Who loads on miss | Khi ghi / On write | Rủi ro chính / Main risk |
|---|---|---|---|
| Cache-aside | App | DB, rồi DEL / DB, then DEL | Race khi invalidate / invalidation races |
| Read-through | Cache layer | (kết hợp pattern ghi khác / paired with a write pattern) | Như cache-aside / same as cache-aside |
| Write-through | Cache layer | Cache layer ghi DB đồng bộ rồi cập nhật cache / writes DB synchronously, then cache | Ghi chậm, cache chứa dữ liệu nguội / slower writes, cold data cached |
| Write-behind | Cache layer | Ghi cache, DB sau / cache now, DB later | Mất dữ liệu chưa flush / unflushed data lost |
| Refresh-ahead | Tiến trình nền / background | Không áp dụng / n/a | Làm mới thừa / wasted refreshes |

:::vi
## 4. Invalidation: bốn thứ tự và timeline của từng race

Khi ghi dữ liệu, có hai lựa chọn với cache (cập nhật bằng `SET` hay xóa bằng `DEL`) và hai thứ tự (cache trước hay DB trước). Đây là câu phỏng vấn kinh điển, nên hãy dựng timeline cho từng cách. Trong các ví dụ, giá trị ban đầu trong DB là `v1`.

**Cách 1: SET cache rồi ghi DB.** Nếu ghi DB thất bại (vi phạm constraint, timeout), cache chứa `v2`, một giá trị **chưa từng tồn tại** trong DB. Loại ngay.

**Cách 2: ghi DB rồi SET cache.** Hai request ghi đồng thời A (ghi `v2`) và B (ghi `v3`):

| t | Request A | Request B | DB | Cache |
|---|---|---|---|---|
| 1 | UPDATE = v2, commit | | v2 | v1 |
| 2 | | UPDATE = v3, commit | v3 | v1 |
| 3 | | SET cache = v3 | v3 | v3 |
| 4 | SET cache = v2 (A bị chậm, ví dụ GC pause hoặc mạng) | | v3 | **v2** |

DB đúng là `v3` nhưng cache kẹt ở `v2` cho tới khi TTL hết. Thứ tự hai lệnh `SET` không được đảm bảo giống thứ tự commit trong DB. Thêm nữa, mỗi lần ghi đều phải tính giá trị cache, kể cả khi không ai đọc.

**Cách 3: DEL cache rồi ghi DB.** Một request ghi W và một request đọc R:

| t | Request W (ghi v2) | Request R (đọc) | DB | Cache |
|---|---|---|---|---|
| 1 | DEL cache | | v1 | trống |
| 2 | | GET cache: miss | v1 | trống |
| 3 | | SELECT: được **v1** | v1 | trống |
| 4 | UPDATE = v2, commit | | v2 | trống |
| 5 | | SET cache = v1 | v2 | **v1** |

Khe hở là toàn bộ thời gian ghi DB (từ t1 tới t4), thường vài ms tới vài chục ms. Với một key được đọc liên tục, gần như **chắc chắn** có request đọc chen vào. Đây là race xảy ra thường xuyên, không phải hiếm.

**Cách 4: ghi DB rồi DEL cache (khuyến nghị).** Vẫn còn một race, nhưng cần thứ tự rất "xui":

| t | Request R (đọc) | Request W (ghi v2) | DB | Cache |
|---|---|---|---|---|
| 1 | GET cache: miss (key vừa hết hạn) | | v1 | trống |
| 2 | SELECT: được v1 | | v1 | trống |
| 3 | (R bị chậm trước khi SET) | UPDATE = v2, commit | v2 | trống |
| 4 | | DEL cache (không có gì để xóa) | v2 | trống |
| 5 | SET cache = v1 | | v2 | **v1** |

Ba điều kiện phải đồng thời đúng: cache đang miss đúng lúc đó, R đọc DB **trước** khi W commit, và R ghi cache **sau** khi W xóa. Bình thường ghi DB chậm hơn nhiều so với một lệnh SET Redis, nên khung thời gian để R "chậm hơn cả W" rất nhỏ. Xác suất thấp, và **TTL** chặn trên thời gian sai.

Vì sao **xóa** tốt hơn **cập nhật**? Vì `DEL` không mang giá trị nào, nên không thể có chuyện "giá trị cũ đến sau ghi đè giá trị mới". Hai lệnh `DEL` đảo thứ tự cho cùng kết quả (idempotent, không phụ thuộc thứ tự). Việc tính lại giá trị được để cho lần đọc tiếp theo (lazy), nên không tốn công cho dữ liệu không ai đọc. Sơ đồ dưới minh họa race thường xuyên của cách 3.
:::
:::en
## 4. Invalidation: four orderings and a timeline for each race

On a write you have two choices for the cache (update with `SET` or delete with `DEL`) and two orders (cache first or DB first). This is a classic interview question, so let's build a timeline for each. In the examples, the DB starts at `v1`.

**Option 1: SET the cache, then write the DB.** If the DB write fails (constraint violation, timeout), the cache holds `v2`, a value that **never existed** in the DB. Rejected immediately.

**Option 2: write the DB, then SET the cache.** Two concurrent writes, A (writes `v2`) and B (writes `v3`):

| t | Request A | Request B | DB | Cache |
|---|---|---|---|---|
| 1 | UPDATE = v2, commit | | v2 | v1 |
| 2 | | UPDATE = v3, commit | v3 | v1 |
| 3 | | SET cache = v3 | v3 | v3 |
| 4 | SET cache = v2 (A was delayed, e.g. GC pause or network) | | v3 | **v2** |

The DB is correctly at `v3` but the cache is stuck at `v2` until the TTL expires. Nothing guarantees the two `SET`s arrive in the same order as the DB commits. On top of that, every write has to compute the cached value, even if nobody reads it.

**Option 3: DEL the cache, then write the DB.** A writer W and a reader R:

| t | Request W (writes v2) | Request R (reads) | DB | Cache |
|---|---|---|---|---|
| 1 | DEL cache | | v1 | empty |
| 2 | | GET cache: miss | v1 | empty |
| 3 | | SELECT: gets **v1** | v1 | empty |
| 4 | UPDATE = v2, commit | | v2 | empty |
| 5 | | SET cache = v1 | v2 | **v1** |

The gap is the whole duration of the DB write (t1 to t4), typically milliseconds to tens of milliseconds. For a key that's read constantly, a reader slipping in is almost **certain**. This race is frequent, not rare.

**Option 4: write the DB, then DEL the cache (recommended).** A race remains, but it needs a very unlucky ordering:

| t | Request R (reads) | Request W (writes v2) | DB | Cache |
|---|---|---|---|---|
| 1 | GET cache: miss (key just expired) | | v1 | empty |
| 2 | SELECT: gets v1 | | v1 | empty |
| 3 | (R stalls before its SET) | UPDATE = v2, commit | v2 | empty |
| 4 | | DEL cache (nothing to delete) | v2 | empty |
| 5 | SET cache = v1 | | v2 | **v1** |

Three conditions must all hold: the cache is missing at that moment, R reads the DB **before** W commits, and R writes the cache **after** W deletes. A DB write is normally much slower than a Redis SET, so the window for R to be "slower than all of W" is tiny. The probability is low, and the **TTL** caps how long the error lasts.

Why is **deleting** better than **updating**? Because `DEL` carries no value, so "an old value arriving late overwrites a new one" can't happen. Two `DEL`s in either order give the same result (idempotent, order-independent). Recomputing is left to the next read (lazy), so no work is spent on data nobody reads. The diagram below shows the frequent race of option 3.
:::

```mermaid
sequenceDiagram
    participant W as "Writer"
    participant R as "Reader"
    participant C as "Redis"
    participant DB as "Database"
    W->>C: DEL product:42
    R->>C: GET product:42
    C-->>R: nil (miss)
    R->>DB: SELECT product 42
    DB-->>R: v1 (old)
    W->>DB: UPDATE to v2 then COMMIT
    R->>C: SET product:42 v1
    Note over C,DB: cache holds v1 while DB holds v2 until TTL expires
```

:::vi
## 5. Làm invalidation chắc chắn hơn

Cách 4 vẫn để lại vài lỗ hổng trong thực tế. Mỗi lỗ hổng có một kỹ thuật tương ứng.

**Xóa sau commit, không phải trong transaction.** Nếu code gọi `DEL` bên trong transaction (trước `COMMIT`), một request đọc chen vào lúc đó sẽ thấy dữ liệu cũ (transaction chưa commit thì người khác chưa thấy) và nạp lại cache cũ. Thực chất đó là cách 3 đội lốt cách 4. Luôn xóa **sau khi commit thành công**; nhiều framework có hook "after commit" cho việc này.

**Delayed double delete.** Xóa ngay sau commit, rồi lên lịch xóa **lần nữa** sau một khoảng ngắn (vài trăm ms tới vài giây). Lần xóa thứ hai dọn giá trị cũ có thể đã bị nạp lại bởi race ở bảng cách 4, hoặc bởi một request đọc từ **read replica bị lag** (replica vẫn trả `v1` dù primary đã có `v2`). Khoảng trễ nên lớn hơn độ trễ replication thường gặp của hệ thống.

**Invalidation dựa trên CDC (Change Data Capture).** Thay vì mỗi chỗ ghi DB phải nhớ xóa cache, một tiến trình đọc log thay đổi của DB (WAL của PostgreSQL qua logical decoding, binlog của MySQL; Debezium là công cụ phổ biến) và xóa key tương ứng. Các bước:
1. Ứng dụng chỉ ghi DB và commit.
2. DB ghi thay đổi vào WAL/binlog (việc này nó luôn làm, để đảm bảo durability và replication).
3. Connector CDC đọc log, phát sự kiện "row product 42 changed" lên một hàng đợi (thường là Kafka).
4. Một consumer nhận sự kiện và `DEL product:42`; nếu Redis lỗi thì retry, vì sự kiện vẫn nằm trong hàng đợi.

Ưu điểm: không bỏ sót khi có nhiều service, script migration hay admin tool cùng ghi DB; chỉ thay đổi **đã commit** mới xuất hiện trong log nên không bao giờ xóa cho một transaction bị rollback; việc xóa được retry bền vững. Nhược điểm: thêm hạ tầng, và có độ trễ (thường dưới một giây nhưng không bằng 0).

**Versioned key.** Đưa version vào key: `product:42:v17`. Khi ghi, tăng version (lưu trong DB hoặc một key nhỏ trong Redis), lần đọc sau dùng `product:42:v18`, key cũ không ai đọc nữa và tự hết hạn. Không có lệnh xóa nào để thất bại, và không bao giờ đọc nhầm dữ liệu cũ, đổi lại tốn bộ nhớ hơn và phải đọc version trước. Biến thể phổ biến: đổi **prefix** toàn bộ key khi đổi format dữ liệu lúc deploy (`v2:product:42`), thay vì flush cả Redis.

Sơ đồ dưới mô tả luồng CDC.
:::
:::en
## 5. Making invalidation more reliable

Option 4 still leaves a few holes in practice. Each has a matching technique.

**Delete after commit, not inside the transaction.** If the code calls `DEL` inside the transaction (before `COMMIT`), a reader slipping in at that moment sees the old data (uncommitted changes are invisible to others) and reloads the stale value. That's really option 3 disguised as option 4. Always delete **after a successful commit**; many frameworks have an "after commit" hook for this.

**Delayed double delete.** Delete right after commit, then schedule a **second** delete a short while later (a few hundred ms to a few seconds). The second delete cleans up a stale value that may have been reloaded by the race in the option 4 table, or by a reader hitting a **lagging read replica** (the replica still returns `v1` while the primary has `v2`). The delay should exceed the system's typical replication lag.

**CDC-based invalidation (Change Data Capture).** Instead of every write path remembering to delete the cache, a process reads the DB's change log (PostgreSQL's WAL via logical decoding, MySQL's binlog; Debezium is a common tool) and deletes the matching keys. Steps:
1. The application just writes the DB and commits.
2. The DB records the change in its WAL/binlog (it always does this, for durability and replication).
3. The CDC connector reads the log and publishes a "row product 42 changed" event to a queue (often Kafka).
4. A consumer receives the event and runs `DEL product:42`; if Redis fails it retries, because the event is still in the queue.

Benefits: nothing is missed when several services, migration scripts or admin tools write the DB; only **committed** changes appear in the log, so it never invalidates for a rolled-back transaction; deletion is retried durably. Downsides: more infrastructure, and some delay (usually under a second, but not zero).

**Versioned keys.** Put a version in the key: `product:42:v17`. On a write, bump the version (stored in the DB or in a small Redis key); the next read uses `product:42:v18`, nobody reads the old key and it expires on its own. There's no delete to fail and no chance of reading stale data, at the cost of more memory and an extra version lookup. A common variant: change the **prefix** of every key when the data format changes in a deploy (`v2:product:42`), instead of flushing Redis.

The diagram below shows the CDC flow.
:::

```mermaid
flowchart LR
    A["App services"] -- "UPDATE and COMMIT" --> DB[("Database")]
    S["Scripts, admin tools"] -- "UPDATE" --> DB
    DB -- "append" --> L["WAL / binlog"]
    L --> CDC["CDC connector e.g. Debezium"]
    CDC -- "row changed event" --> Q["Kafka topic"]
    Q --> INV["Invalidator consumer"]
    INV -- "DEL key, retry on error" --> R[("Redis")]
```

:::vi
## 6. Cache stampede: phép tính và bốn cách chống

**Cache stampede** (thundering herd, dogpile) xảy ra khi một key rất nóng hết hạn. Hãy làm phép tính. Giả sử key `homepage` nhận 2.000 request/giây và query nạp lại mất 200ms:

1. t = 0: key hết hạn.
2. Trong 200ms tiếp theo, trước khi request đầu tiên kịp `SET` lại, khoảng `2000 × 0,2 = 400` request cùng miss.
3. Cả 400 request cùng chạy query đắt đó xuống DB.
4. DB bị 400 query nặng đồng thời, CPU và I/O bão hòa, nên mỗi query không còn mất 200ms mà mất 2 giây.
5. Query chậm hơn nghĩa là khe hở dài hơn: trong 2 giây đó thêm 4.000 request miss nữa. Connection pool cạn, request timeout, client retry, tải càng tăng.

Đây là vòng phản hồi dương: càng chậm càng nhiều miss, càng nhiều miss càng chậm. Một key hết hạn có thể kéo sập cả DB, và các trang khác dùng chung DB chết theo. Các cách chống, xếp theo cơ chế:

**1. Single-flight (request coalescing) trong một process.** Giữ một bảng `key → Promise đang chạy`. Request đầu tiên miss tạo Promise load và đặt vào bảng; các request sau cùng key thấy Promise đó và `await` nó thay vì tự query. Khi load xong, xóa khỏi bảng. Với 20 instance, 400 query giảm còn tối đa 20 (mỗi instance một). Đơn giản, không cần hạ tầng.

**2. Distributed lock giữa nhiều instance.** Request miss thử `SET lock:homepage <token> NX EX 10`. `NX` nghĩa là chỉ set nếu chưa tồn tại, nên trong tất cả instance **chỉ một** nhận `OK`. Người thắng query DB, `SET` cache, rồi nhả lock. Người thua chờ ngắn (ví dụ 50ms) rồi đọc lại cache, hoặc trả giá trị cũ nếu có. `EX 10` để lock tự hết hạn nếu người giữ chết giữa chừng. Nhả lock phải kiểm tra token (bằng Lua script: chỉ `DEL` nếu giá trị vẫn là token của mình), nếu không có thể xóa nhầm lock của người khác khi lock của mình đã hết hạn.

**3. Stale-while-revalidate (SWR).** Lưu kèm giá trị một mốc "mềm" `refreshAt`, sớm hơn TTL "cứng" của Redis. Khi đọc:
- Chưa tới `refreshAt`: trả giá trị, bình thường.
- Đã qua `refreshAt` nhưng key vẫn còn: **trả ngay giá trị hơi cũ**, và một request (giành được lock ngắn) làm mới ở nền.
- Key đã mất hẳn: rơi về single-flight.

Không request nào phải chờ DB, miễn là key được đọc ít nhất một lần trong khoảng giữa mốc mềm và mốc cứng. Đổi lại, người dùng có thể thấy dữ liệu cũ thêm một chút.

**4. Làm mới sớm theo xác suất (probabilistic early expiration).** Thay vì mọi request cùng thấy "hết hạn" ở đúng một thời điểm, mỗi request tự tung đồng xu với xác suất làm mới tăng dần khi gần hết hạn. Thuật toán thường gọi là XFetch: lưu kèm giá trị thời gian tính toán `delta` và thời điểm hết hạn `expiry`; khi đọc, làm mới nếu

`now − delta × beta × ln(random()) ≥ expiry`

Vì `random()` nằm trong (0, 1) nên `ln(random())` âm, vế trái là `now` cộng một khoảng ngẫu nhiên dương. Càng gần `expiry`, càng dễ vượt; `delta` càng lớn (query càng đắt), càng làm mới sớm. `beta = 1` là mặc định, lớn hơn thì làm mới sớm hơn. Kết quả: thường chỉ một vài request làm mới, rải rác trước thời điểm hết hạn, không cần lock.

Sơ đồ dưới so sánh stampede và distributed lock.
:::
:::en
## 6. Cache stampede: the arithmetic and four defenses

A **cache stampede** (thundering herd, dogpile) happens when a very hot key expires. Let's do the math. Say the `homepage` key gets 2,000 requests/second and reloading it takes a 200ms query:

1. t = 0: the key expires.
2. In the next 200ms, before the first request manages to `SET` it again, about `2000 × 0.2 = 400` requests miss.
3. All 400 run the same expensive query against the DB.
4. The DB gets 400 heavy concurrent queries, CPU and I/O saturate, and each query now takes 2 seconds instead of 200ms.
5. Slower queries mean a longer gap: 4,000 more requests miss during those 2 seconds. The connection pool drains, requests time out, clients retry, load keeps climbing.

This is a positive feedback loop: slower means more misses, more misses mean slower. One expiring key can take down the whole DB, and other pages sharing that DB go down with it. The defenses, grouped by mechanism:

**1. Single-flight (request coalescing) within one process.** Keep a map of `key → in-flight Promise`. The first request to miss creates the load Promise and stores it; later requests for the same key find that Promise and `await` it instead of querying. When the load finishes, remove it. With 20 instances, 400 queries drop to at most 20 (one per instance). Simple, no infrastructure.

**2. A distributed lock across instances.** A missing request tries `SET lock:homepage <token> NX EX 10`. `NX` means set only if absent, so across all instances **exactly one** gets `OK`. The winner queries the DB, `SET`s the cache, and releases the lock. Losers wait briefly (say 50ms) and re-read the cache, or serve a stale value if they have one. `EX 10` makes the lock expire if its holder dies mid-way. Releasing must check the token (with a Lua script: `DEL` only if the value is still my token), otherwise you may delete someone else's lock after yours expired.

**3. Stale-while-revalidate (SWR).** Store a "soft" `refreshAt` timestamp with the value, earlier than Redis's "hard" TTL. On read:
- Before `refreshAt`: return the value, as normal.
- Past `refreshAt` but the key still exists: **return the slightly stale value immediately**, and one request (that wins a short lock) refreshes in the background.
- Key gone entirely: fall back to single-flight.

No request waits for the DB, as long as the key is read at least once between the soft and hard deadlines. The trade-off: users may see slightly older data for a bit longer.

**4. Probabilistic early expiration.** Instead of every request seeing "expired" at exactly the same instant, each request flips a coin whose odds of refreshing rise as expiry approaches. The algorithm usually called XFetch stores the recompute time `delta` and the `expiry` with the value; on read, refresh if

`now − delta × beta × ln(random()) ≥ expiry`

Since `random()` is in (0, 1), `ln(random())` is negative, so the left side is `now` plus a positive random amount. The closer to `expiry`, the likelier it crosses; the larger `delta` (the more expensive the query), the earlier it refreshes. `beta = 1` is the default; larger values refresh earlier. The result: usually just one or a few requests refresh, spread out before expiry, with no lock.

The diagram below compares a stampede with a distributed lock.
:::

```mermaid
sequenceDiagram
    participant A as "Instance A"
    participant B as "Instance B"
    participant R as "Redis"
    participant DB as "Database"
    Note over A,DB: Without protection both misses hit the DB
    A->>R: GET homepage
    B->>R: GET homepage
    R-->>A: nil
    R-->>B: nil
    A->>DB: expensive query
    B->>DB: same expensive query
    Note over A,DB: With a lock only one instance loads
    A->>R: SET lock:homepage tokenA NX EX 10
    R-->>A: OK
    B->>R: SET lock:homepage tokenB NX EX 10
    R-->>B: nil (lost)
    A->>DB: expensive query
    DB-->>A: result
    A->>R: SET homepage result EX 300
    A->>R: release lock if value is tokenA
    B->>R: GET homepage after short wait
    R-->>B: result (hit)
```

```ts
// Single-flight within one process: concurrent misses share one DB load
const inflight = new Map<string, Promise<unknown>>()

function singleFlight<T>(key: string, load: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key)
  if (existing) return existing as Promise<T>
  const p = load().finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

// Stale-while-revalidate: the value carries a soft expiry; the Redis TTL is the hard one
type Entry<T> = { value: T; refreshAt: number }

async function getWithSWR<T>(key: string, load: () => Promise<T>, softSec = 60, hardSec = 600) {
  const raw = await redis.get(key)
  if (raw) {
    const entry: Entry<T> = JSON.parse(raw)
    if (Date.now() > entry.refreshAt) {
      // Only one instance refreshes: the lock is a short NX key
      redis.set(`refresh:${key}`, '1', 'EX', 10, 'NX').then((ok) => {
        if (ok) void refresh(key, load, softSec, hardSec)
      })
    }
    return entry.value // serve immediately, even if slightly stale
  }
  return singleFlight(key, () => refresh(key, load, softSec, hardSec))
}

async function refresh<T>(key: string, load: () => Promise<T>, softSec: number, hardSec: number) {
  const value = await load()
  const entry: Entry<T> = { value, refreshAt: Date.now() + softSec * 1000 }
  await redis.set(key, JSON.stringify(entry), 'EX', hardSec)
  return value
}

// Probabilistic early expiration (XFetch): no lock, refreshes spread out before expiry
type XEntry<T> = { value: T; delta: number; expiry: number } // ms
function shouldRefreshEarly(e: XEntry<unknown>, beta = 1): boolean {
  return Date.now() - e.delta * beta * Math.log(Math.random()) >= e.expiry
}

// Safe lock release: delete only if we still own the lock
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1]) else return 0 end`
// await redis.eval(RELEASE, 1, `lock:${key}`, token)
```

:::vi
## 7. Penetration và avalanche: cơ chế và cách chặn

**Cache penetration** là khi request liên tục hỏi key **không tồn tại** (`product:-1`, ID ngẫu nhiên do bot tạo). Theo đường đọc ở mục 2: miss, query DB, không có gì, và nếu không lưu gì thì lần sau lại miss. Cache không bao giờ có cơ hội giúp, mọi request xuyên thẳng xuống DB. Ba lớp chặn:

1. **Validate input sớm:** ID sai định dạng thì trả 400 trước khi chạm cache hay DB.
2. **Cache kết quả rỗng** (negative caching) với TTL ngắn, như code ở mục 2 lưu chuỗi `'null'` 30 giây. TTL ngắn để khi đối tượng được tạo thật thì không phải chờ lâu. Nhược điểm: bot dùng ID ngẫu nhiên không lặp lại thì mỗi ID vẫn miss một lần, và Redis bị lấp đầy bởi key rỗng.
3. **Bloom filter** chứa tập ID hợp lệ, cho trường hợp ID ngẫu nhiên.

Bloom filter hoạt động thế nào? Nó là một mảng `m` bit, ban đầu toàn 0, cùng `k` hàm hash.
- **Thêm** phần tử x: tính `k` hash của x, mỗi hash cho một vị trí trong mảng, bật các bit đó lên 1.
- **Kiểm tra** y: tính `k` vị trí của y. Nếu **có bất kỳ bit nào bằng 0**, y chắc chắn chưa từng được thêm (vì nếu đã thêm thì bit đó phải là 1). Nếu tất cả bằng 1, y **có thể** đã được thêm, hoặc các bit đó bị các phần tử khác bật trùng.

Ví dụ với `m = 10`, `k = 2`: thêm ID 42 bật bit 1 và 7; thêm ID 99 bật bit 3 và 7. Kiểm tra ID 5 cho vị trí 2 và 7: bit 2 bằng 0, nên ID 5 chắc chắn không tồn tại, trả 404 mà không chạm DB. Kiểm tra ID 13 cho vị trí 1 và 3: cả hai bằng 1 dù 13 chưa từng được thêm, đó là **false positive**, request đi tiếp xuống cache và DB như bình thường, không sai gì, chỉ không được chặn.

Vì vậy Bloom filter có thể báo nhầm "có" nhưng **không bao giờ báo nhầm "không"**, đúng tính chất cần để chặn request vô hiệu mà không bao giờ chặn nhầm request hợp lệ. Tỉ lệ false positive giảm khi `m` lớn hơn so với số phần tử. Hạn chế: Bloom filter cơ bản **không xóa được** phần tử (tắt một bit có thể làm hỏng phần tử khác dùng chung bit đó), nên cần dựng lại định kỳ hoặc dùng biến thể như counting Bloom filter. Redis Stack có module Bloom filter; cũng có thể tự hiện thực bằng bitmap của Redis.

**Cache avalanche** là khi **rất nhiều key** hết hạn cùng lúc, hoặc cả cụm Redis chết. Nguyên nhân hay gặp: sau deploy hoặc warm-up, hàng chục nghìn key được nạp trong cùng một phút với cùng TTL 3600 giây, nên đúng một giờ sau chúng cùng hết hạn, và DB nhận một làn sóng miss giống hệt stampede nhưng trên toàn bộ dữ liệu. Cách chống:
- **Jitter TTL:** thay vì 3600, dùng 3600 ± 10% ngẫu nhiên. Thời điểm hết hạn trải đều trên khoảng 12 phút thay vì dồn vào một giây.
- **Redis có replica và failover** (Sentinel hoặc Redis Cluster) để mất một node không phải mất cache.
- **Bảo vệ DB khi cache mất:** connection pool có giới hạn, circuit breaker, load shedding cho endpoint không quan trọng, để DB chậm chứ không sập.
- **Cache cục bộ trong process** (LRU nhỏ, TTL ngắn) cho các key nóng nhất, làm lớp đệm khi Redis gặp sự cố.
:::
:::en
## 7. Penetration and avalanche: mechanisms and defenses

**Cache penetration** is when requests keep asking for keys that **don't exist** (`product:-1`, random IDs generated by a bot). Following the read path from section 2: miss, query the DB, nothing found, and if nothing is stored the next request misses again. The cache never gets a chance to help; every request goes straight through to the DB. Three layers of defense:

1. **Validate input early:** a malformed ID gets a 400 before touching the cache or DB.
2. **Cache empty results** (negative caching) with a short TTL, as the code in section 2 stores the string `'null'` for 30 seconds. The TTL is short so that when the object is actually created, nobody waits long. Downside: a bot using never-repeating random IDs still misses once per ID, and Redis fills up with empty keys.
3. **A Bloom filter** holding the set of valid IDs, for the random-ID case.

How does a Bloom filter work? It's an array of `m` bits, all initially 0, plus `k` hash functions.
- **Add** element x: compute x's `k` hashes, each giving a position in the array, and set those bits to 1.
- **Check** y: compute y's `k` positions. If **any bit is 0**, y was definitely never added (if it had been, that bit would be 1). If all are 1, y **may** have been added, or those bits were set by other elements.

Example with `m = 10`, `k = 2`: adding ID 42 sets bits 1 and 7; adding ID 99 sets bits 3 and 7. Checking ID 5 gives positions 2 and 7: bit 2 is 0, so ID 5 definitely doesn't exist; return 404 without touching the DB. Checking ID 13 gives positions 1 and 3: both are 1 although 13 was never added. That's a **false positive**: the request continues to the cache and DB as usual. Nothing breaks; it just isn't blocked.

So a Bloom filter can wrongly say "maybe present" but **never wrongly says "absent"**, exactly the property needed to block invalid requests without ever blocking a valid one. The false positive rate drops as `m` grows relative to the number of elements. Limitation: a basic Bloom filter **can't delete** elements (clearing a bit could break another element sharing it), so it needs periodic rebuilding or a variant such as a counting Bloom filter. Redis Stack ships a Bloom filter module; you can also build one on Redis bitmaps.

**Cache avalanche** is when **many keys** expire at once, or the whole Redis cluster dies. A common cause: after a deploy or warm-up, tens of thousands of keys are loaded in the same minute with the same 3600-second TTL, so exactly one hour later they all expire together, and the DB gets a wave of misses just like a stampede but across the whole dataset. Defenses:
- **TTL jitter:** instead of 3600, use 3600 ± 10% at random. Expiries spread over about 12 minutes instead of landing in one second.
- **Redis replicas and failover** (Sentinel or Redis Cluster), so losing one node doesn't mean losing the cache.
- **Protect the DB when the cache is gone:** bounded connection pools, circuit breakers, load shedding for non-critical endpoints, so the DB slows down rather than falls over.
- **An in-process local cache** (small LRU, short TTL) for the hottest keys, as a buffer when Redis has trouble.
:::

```mermaid
flowchart TD
    Q["Request for product id"] --> V{"Valid id format?"}
    V -- "No" --> E400["Return 400"]
    V -- "Yes" --> BF{"Bloom filter: maybe present?"}
    BF -- "Definitely absent" --> E404["Return 404, DB untouched"]
    BF -- "Maybe present" --> C{"Redis hit?"}
    C -- "Hit, value null" --> E404b["Return 404 from negative cache"]
    C -- "Hit" --> OK["Return cached value"]
    C -- "Miss" --> SF["Single-flight load from DB"]
    SF --> SET["SET value, or null with short TTL"]
    SET --> OK2["Return result"]
```

:::vi
## 8. Vận hành Redis làm cache

**Chọn TTL.** TTL là câu trả lời cho "nếu invalidation thất bại, tôi chấp nhận dữ liệu sai tối đa bao lâu?". Giá sản phẩm có thể 1 phút; danh sách tỉnh thành có thể 1 ngày. **Luôn đặt TTL**, kể cả khi đã có invalidation chủ động, như một lưới an toàn. TTL dài hơn thì hit ratio cao hơn nhưng sai lâu hơn khi có sự cố.

**Eviction.** Khi Redis chạm `maxmemory`, chính sách `maxmemory-policy` quyết định làm gì. Mặc định là `noeviction`: lệnh ghi bị **lỗi** khi đầy, rất tệ cho cache. Với cache thuần, `allkeys-lru` (xóa key ít được dùng gần đây nhất) hoặc `allkeys-lfu` (xóa key ít được dùng thường xuyên nhất) là hợp lý. Các chính sách `volatile-*` chỉ xóa key có TTL, hợp khi Redis vừa làm cache vừa chứa dữ liệu không được xóa. Lưu ý Redis hiện thực LRU **gần đúng**: nó lấy mẫu một số key và xóa key tốt nhất trong mẫu, thay vì duy trì danh sách LRU chính xác cho mọi key, để tiết kiệm bộ nhớ.

**Cache nhiều tầng.** In-process cache (nhanh nhất, không qua mạng, nhưng mỗi instance một bản và khó invalidate) + Redis (dùng chung) + DB. Với in-process cache, dùng TTL ngắn hoặc Redis pub/sub để phát tín hiệu xóa tới mọi instance. Xem thêm [Cache nhiều tầng](#/fullstack/middle/multi-layer-caching).

**Big key và hot key.** Redis xử lý lệnh trên một luồng chính, nên một lệnh chạm vào một key chứa 1 triệu phần tử (đọc toàn bộ, hoặc `DEL`) sẽ **chặn mọi client khác** trong lúc chạy. Chia nhỏ dữ liệu, và dùng `UNLINK` để giải phóng bộ nhớ ở luồng nền thay vì `DEL`. Một **hot key** nhận quá nhiều request dồn hết vào một node trong Redis Cluster (mỗi key thuộc một slot, mỗi slot thuộc một node); giải pháp là nhân bản key (`hot:42:1` … `hot:42:N`, đọc ngẫu nhiên một bản) hoặc dùng in-process cache.

**Xóa hàng loạt.** Đừng dùng `KEYS pattern` trên production: nó quét toàn bộ keyspace trong một lệnh và chặn Redis. Dùng `SCAN` (quét từng phần bằng cursor), hoặc tốt hơn là thiết kế để không cần xóa hàng loạt (versioned prefix).

**Bảo mật.** Dữ liệu cá nhân hóa mà key không chứa user ID sẽ trả dữ liệu của người này cho người khác. Đây là lỗi bảo mật, không chỉ là lỗi cache.

**Đo lường.** Hit ratio, độ trễ p99, bộ nhớ, số key bị evict, và quan trọng nhất là **tải DB khi hit ratio giảm**. Hit ratio tụt đột ngột là cảnh báo sớm nhất cho stampede hoặc avalanche.
:::
:::en
## 8. Operating Redis as a cache

**Choosing a TTL.** The TTL answers "if invalidation fails, how long am I willing to serve wrong data?". Product prices might get 1 minute; a list of provinces might get 1 day. **Always set a TTL**, even with active invalidation, as a safety net. A longer TTL means a higher hit ratio but longer wrongness when something breaks.

**Eviction.** When Redis reaches `maxmemory`, the `maxmemory-policy` decides what happens. The default is `noeviction`: writes **fail** when full, which is terrible for a cache. For a pure cache, `allkeys-lru` (evict the least recently used key) or `allkeys-lfu` (evict the least frequently used) is sensible. The `volatile-*` policies only evict keys with a TTL, useful when Redis is both a cache and a store for data that must not be evicted. Note that Redis implements **approximate** LRU: it samples a few keys and evicts the best candidate in the sample, rather than maintaining an exact LRU list for every key, to save memory.

**Multi-level caching.** An in-process cache (fastest, no network hop, but one copy per instance and hard to invalidate) + Redis (shared) + the DB. For the in-process layer, use short TTLs or Redis pub/sub to broadcast invalidations to every instance. See [Multi-layer caching](#/fullstack/middle/multi-layer-caching).

**Big keys and hot keys.** Redis executes commands on one main thread, so a command touching a key with a million elements (reading all of it, or `DEL`) **blocks every other client** while it runs. Split the data, and use `UNLINK` to free memory on a background thread instead of `DEL`. A **hot key** receiving too many requests piles them all onto one node in Redis Cluster (each key maps to one slot, each slot to one node); the fix is to replicate the key (`hot:42:1` … `hot:42:N`, read a random copy) or use an in-process cache.

**Bulk deletion.** Don't use `KEYS pattern` in production: it scans the whole keyspace in one command and blocks Redis. Use `SCAN` (incremental, cursor-based), or better, design so you never need bulk deletes (versioned prefixes).

**Security.** Personalized data under a key without the user ID will serve one user's data to another. That's a security bug, not just a caching bug.

**Measure.** Hit ratio, p99 latency, memory, evicted keys, and most importantly **DB load when the hit ratio drops**. A sudden hit-ratio drop is the earliest warning of a stampede or avalanche.
:::

:::vi
## 9. Lỗi hay gặp

- **Không đặt TTL:** một lần invalidation thất bại là sai vĩnh viễn.
- **SET cache sau khi ghi DB:** gặp race khi ghi đồng thời (bảng cách 2 ở mục 4). Hãy `DEL`.
- **Xóa cache trước khi commit,** hoặc trong transaction: request khác đọc DB lúc chưa commit và nạp lại giá trị cũ. Xóa **sau** commit.
- **Đọc từ replica để nạp cache** ngay sau khi ghi: replica lag khiến giá trị cũ được nạp lại. Nạp từ primary cho dữ liệu vừa ghi, hoặc dùng delayed double delete.
- **Cache dữ liệu cá nhân hóa** mà key không chứa user ID.
- **Mọi key cùng một TTL** được nạp cùng lúc lúc khởi động, gây avalanche.
- **Flush toàn bộ Redis khi deploy** vì đổi format dữ liệu, thay vì đổi prefix key.
- **Distributed lock không kiểm tra token khi nhả,** xóa nhầm lock của instance khác.
- **Coi Redis là nơi lưu trữ chính** cho dữ liệu cache-aside mà không có cách dựng lại từ DB.
- **Dùng `KEYS`** để xóa hàng loạt trên production.
:::
:::en
## 9. Common mistakes

- **No TTL:** one failed invalidation means wrong forever.
- **SET-ing the cache after the DB write:** races under concurrent writes (the option 2 table in section 4). Use `DEL`.
- **Deleting the cache before commit,** or inside the transaction: another request reads the uncommitted-from-its-view DB state and reloads the old value. Delete **after** commit.
- **Loading the cache from a replica** right after a write: replica lag reloads the old value. Load freshly written data from the primary, or use delayed double delete.
- **Caching personalized data** under a key without the user ID.
- **Every key with the same TTL** loaded together at startup, causing an avalanche.
- **Flushing all of Redis on deploy** because the data format changed, instead of changing the key prefix.
- **A distributed lock released without checking the token,** deleting another instance's lock.
- **Treating Redis as the primary store** for cache-aside data with no way to rebuild it from the DB.
- **Using `KEYS`** for bulk deletes in production.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Khi cập nhật dữ liệu, bạn cập nhật DB rồi xóa cache, hay xóa cache rồi cập nhật DB? Vì sao? / On update, do you write the DB then delete the cache, or delete the cache then write the DB? Why?</summary>

:::vi
Tôi cập nhật DB, commit, rồi mới xóa cache. Nếu xóa cache trước, toàn bộ thời gian ghi DB là một khe hở: bất kỳ request đọc nào chen vào sẽ miss, đọc giá trị cũ (vì DB chưa commit) và nạp lại vào cache, nên với key được đọc nhiều thì gần như chắc chắn cache bị cũ ngay. Với cách DB trước, vẫn có một race hiếm: một request đọc phải miss, đọc DB trước khi tôi commit, rồi ghi cache sau khi tôi đã xóa. Điều này cần lần đọc chậm hơn cả lần ghi DB, nên xác suất thấp. Tôi giới hạn nó bằng TTL, và với dữ liệu quan trọng thì dùng delayed double delete hoặc invalidation qua CDC. Tôi chọn xóa thay vì SET vì `DEL` không mang giá trị, nên hai lần ghi đồng thời không thể để lại giá trị cũ trong cache do lệnh đến sai thứ tự.
:::
:::en
I write the DB, commit, and only then delete the cache. If I delete first, the whole DB write is a gap: any reader slipping in misses, reads the old value (the write isn't committed yet) and reloads it, so for a frequently read key the cache is stale almost immediately. With DB-first, a rare race remains: a reader must miss, read the DB before my commit, and write the cache after my delete. That requires the read to be slower than the whole DB write, so it's unlikely. I bound it with a TTL, and for important data add a delayed double delete or CDC-based invalidation. I delete rather than SET because `DEL` carries no value, so two concurrent writes can't leave an old value in the cache by arriving out of order.
:::

</details>

<details>
<summary>Q2. Cache stampede là gì? Kể ba cách xử lý. / What is a cache stampede? Name three fixes.</summary>

:::vi
Stampede là khi một key nóng hết hạn và mọi request đến trong lúc nạp lại đều miss và cùng chạy query đắt. Với 2.000 request/giây và query 200ms là khoảng 400 query đồng thời; DB chậm đi làm khe hở dài thêm, nên càng nhiều request miss, thành vòng phản hồi có thể làm sập DB. Cách xử lý: một là single-flight trong process và distributed lock bằng `SET NX EX` giữa các instance để chỉ một request nạp lại; hai là stale-while-revalidate, trả giá trị hơi cũ ngay trong khi một request làm mới ở nền; ba là làm mới sớm theo xác suất kiểu XFetch hoặc refresh-ahead để key nóng không bao giờ thực sự hết hạn. Thêm jitter vào TTL để tránh nhiều key hết hạn cùng lúc.
:::
:::en
A stampede is when a hot key expires and every request arriving during the reload misses and runs the same expensive query. At 2,000 requests/second with a 200ms query, that's about 400 concurrent queries; the DB slows down, which lengthens the gap, so even more requests miss, a feedback loop that can take the DB down. Fixes: first, single-flight within a process plus a distributed lock with `SET NX EX` across instances so only one request reloads; second, stale-while-revalidate, serving the slightly stale value immediately while one request refreshes in the background; third, probabilistic early refresh like XFetch, or refresh-ahead, so hot keys never actually expire. Adding jitter to TTLs avoids many keys expiring together.
:::

</details>

<details>
<summary>Q3. Bot gửi hàng triệu request với ID sản phẩm ngẫu nhiên không tồn tại. Chuyện gì xảy ra và xử lý thế nào? / A bot sends millions of requests for random, non-existent product IDs. What happens and how do you handle it?</summary>

:::vi
Đây là cache penetration: các key không tồn tại nên không bao giờ được cache, mọi request đều xuống DB. Tôi validate định dạng ID trước tiên. Cache kết quả "không tồn tại" với TTL ngắn khoảng 30 giây giúp khi ID lặp lại, nhưng với ID ngẫu nhiên không lặp thì không đủ, nên tôi dùng Bloom filter chứa mọi ID hợp lệ: kiểm tra `k` bit, có bit 0 thì chắc chắn không tồn tại và trả 404 mà không chạm DB. Bloom filter có thể báo nhầm "có" nhưng không bao giờ báo nhầm "không", nên không chặn nhầm request hợp lệ. Cần cập nhật filter khi tạo sản phẩm mới và dựng lại định kỳ vì không xóa được phần tử. Song song là rate limit theo client để chặn chính con bot.
:::
:::en
That's cache penetration: the keys don't exist so they're never cached, and every request reaches the DB. I validate the ID format first. Caching "not found" for about 30 seconds helps when IDs repeat, but not against never-repeating random IDs, so I add a Bloom filter of all valid IDs: check `k` bits, and if any is 0 the ID definitely doesn't exist, so return 404 without touching the DB. A Bloom filter can wrongly say "maybe present" but never wrongly says "absent", so it never blocks a valid request. The filter must be updated when products are created and rebuilt periodically, since elements can't be deleted. In parallel, per-client rate limiting stops the bot itself.
:::

</details>

<details>
<summary>Q4. Khi nào dùng write-behind? Rủi ro là gì? / When would you use write-behind, and what's the risk?</summary>

:::vi
Write-behind hợp khi ghi rất nhiều và chấp nhận mất một ít dữ liệu: bộ đếm lượt xem, lượt like, sự kiện analytics. Ứng dụng `INCR` trong Redis và một job định kỳ gom lại ghi xuống DB, biến hàng nghìn lần ghi cùng key thành một câu `UPDATE`. Rủi ro chính: trong khoảng giữa lúc ghi cache và lúc flush, dữ liệu chỉ tồn tại trong Redis, nên Redis chết là mất. Ngoài ra DB luôn chậm hơn cache một khoảng nên báo cáo đọc từ DB có thể lệch, và job flush phải xử lý lỗi giữa chừng mà không cộng trùng (ví dụ dùng `GETDEL` hoặc đổi tên key trước khi đọc). Tôi không dùng nó cho tiền, tồn kho hay đơn hàng.
:::
:::en
Write-behind fits very write-heavy data where losing a little is acceptable: view counts, likes, analytics events. The app does `INCR` in Redis and a periodic job batches the values into the DB, turning thousands of writes to one key into a single `UPDATE`. The main risk: between the cache write and the flush, the data exists only in Redis, so if Redis dies it's gone. Also the DB always lags the cache, so reports read from the DB can be off, and the flush job must handle failure mid-way without double counting (e.g. using `GETDEL` or renaming the key before reading). I wouldn't use it for money, inventory or orders.
:::

</details>

<details>
<summary>Q5. Sau khi deploy, Redis bị flush và DB CPU lên 100%. Bạn làm gì lúc đó và phòng ngừa thế nào? / After a deploy Redis was flushed and DB CPU hit 100%. What do you do now and how do you prevent it?</summary>

:::vi
Trước mắt: giảm tải để DB hồi phục, như bật rate limit hoặc load shedding cho endpoint không quan trọng, giới hạn số query đồng thời từ ứng dụng để query không dồn ứ, và warm cache cho các key nóng nhất bằng một script có kiểm soát tốc độ. Đây là avalanche: hit ratio từ khoảng 95% về 0 nghĩa là tải DB tăng khoảng 20 lần. Phòng ngừa: không flush cache khi deploy, nếu đổi format dữ liệu thì đổi prefix key để cũ và mới tồn tại song song; có single-flight để nhiều miss cùng key chỉ thành một query; jitter TTL; giới hạn connection pool tới DB để cache trống không biến thành hàng nghìn query đồng thời; và cảnh báo khi hit ratio giảm đột ngột.
:::
:::en
Right now: shed load so the DB can recover, such as enabling rate limiting or load shedding on non-critical endpoints, capping concurrent queries from the app so they don't pile up, and warming the hottest keys with a rate-limited script. This is an avalanche: a hit ratio going from about 95% to 0 means roughly 20x the DB load. Prevention: never flush the cache on deploy; if the data format changes, change the key prefix so old and new coexist; use single-flight so many misses on one key become one query; jitter TTLs; cap the DB connection pool so an empty cache can't turn into thousands of concurrent queries; and alert on sudden hit-ratio drops.
:::

</details>

:::vi
## 11. Tóm tắt

- Cache là bản sao không có transaction chung với DB; luôn có khe hở. Mục tiêu là giới hạn độ lệch bằng thứ tự thao tác đúng và TTL.
- Hit ratio cao giảm tải DB theo hệ số `1 / (1 − h)`, và cũng tăng tải đúng hệ số đó khi cache mất.
- Khi ghi: cập nhật DB, commit, rồi **DEL** cache. Xóa không phụ thuộc thứ tự; SET thì có. Delayed double delete và CDC vá các khe hở còn lại.
- Stampede là vòng phản hồi dương; chống bằng single-flight, lock `SET NX EX` có token, stale-while-revalidate, làm mới sớm theo xác suất.
- Penetration: validate, negative cache, Bloom filter (không bao giờ báo nhầm "không"). Avalanche: jitter TTL, HA cho Redis, bảo vệ DB.
- Vận hành: `maxmemory-policy` phù hợp, tránh big key, hot key, `KEYS`; key cá nhân hóa phải chứa user ID.
:::
:::en
## 11. Summary

- A cache is a copy with no shared transaction with the DB; there is always a gap. The goal is to bound staleness with the right order of operations and a TTL.
- A high hit ratio cuts DB load by a factor of `1 / (1 − h)`, and multiplies it by the same factor when the cache is lost.
- On write: update the DB, commit, then **DEL** the cache. Deletes are order-independent; SETs aren't. Delayed double delete and CDC close the remaining gaps.
- A stampede is a positive feedback loop; defend with single-flight, a token-checked `SET NX EX` lock, stale-while-revalidate, and probabilistic early refresh.
- Penetration: validation, negative caching, Bloom filters (never wrongly "absent"). Avalanche: TTL jitter, Redis HA, DB protection.
- Operations: a suitable `maxmemory-policy`, avoid big keys, hot keys and `KEYS`; personalized keys must include the user ID.
:::
