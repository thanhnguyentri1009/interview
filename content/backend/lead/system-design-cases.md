---
title_vi: "System design thực tế: URL shortener, chat, feed"
title_en: "Real system design: URL shortener, chat, feed"
summary_vi: Ba bài system design kinh điển được giải theo cùng một khung - yêu cầu, ước lượng, API, mô hình dữ liệu, thiết kế tổng thể, đào sâu, nút cổ chai. Mỗi bài đi từng bước qua đường đi của request, các điểm hỏng có thể xảy ra, phép tính đứng sau từng quyết định và sơ đồ kiến trúc. Mục tiêu không phải thuộc lòng đáp án mà là thấy cách một kỹ sư lead dẫn dắt cuộc thảo luận và ra quyết định có lý do.
summary_en: Three classic system design problems solved with the same framework - requirements, estimates, API, data model, high-level design, deep dives, bottlenecks. Each one walks step by step through the request path, the points where it can fail, the arithmetic behind every decision, and an architecture diagram. The goal isn't memorizing answers but seeing how a lead engineer drives the discussion and makes reasoned decisions.
tags: system-design, architecture, scalability, interview, lead
---

:::vi
## 1. Khung trả lời và điều người phỏng vấn thực sự đánh giá

Ở cấp lead/architect, bài system design không chấm "đáp án đúng". Người phỏng vấn đánh giá: bạn có **làm rõ yêu cầu** trước khi vẽ không, có **định lượng** để quyết định thay vì đoán không, có nêu **trade-off** của từng lựa chọn không, và có **dẫn dắt** cuộc thảo luận tới phần khó nhất của bài toán không.

Khung dùng cho cả ba bài dưới đây:

1. **Yêu cầu:** chức năng (làm gì) và phi chức năng (độ trễ, độ sẵn sàng, nhất quán, quy mô). Chủ động cắt phạm vi: "Tôi sẽ bỏ qua analytics và đăng nhập để tập trung vào luồng chính."
2. **Ước lượng:** QPS đọc/ghi, dung lượng lưu trữ, băng thông, bộ nhớ cache. Làm tròn mạnh tay; mục tiêu là đúng **bậc độ lớn**. Mẹo: một ngày có 86.400 giây, làm tròn thành **~100.000** (10^5) để nhẩm nhanh; nhớ rằng phép làm tròn này hơi thấp hơn thực tế.
3. **API:** vài endpoint chính, đủ để thống nhất hợp đồng.
4. **Mô hình dữ liệu:** thực thể, khóa, cách truy cập (access pattern), chọn loại storage.
5. **Thiết kế tổng thể:** các khối chính và luồng dữ liệu.
6. **Đào sâu:** hai, ba phần khó nhất của bài này, không phải mọi thứ.
7. **Nút cổ chai và mở rộng:** điểm nào sẽ vỡ đầu tiên khi tăng 10 lần, giám sát gì, lỗi xảy ra thì sao.

Vì sao lại theo đúng thứ tự này? Vì mỗi bước tạo đầu vào cho bước sau. Yêu cầu phi chức năng ("không được mất tin nhắn") quyết định chỗ nào phải ghi bền. Ước lượng ("40 ghi/giây" hay "46.000 ghi/giây") quyết định có cần sharding hay không. Access pattern ("luôn đọc theo `code`") quyết định khóa chính và loại database. Nếu nhảy thẳng vào vẽ kiến trúc, bạn sẽ chọn công nghệ trước khi biết nó phải giải quyết bài toán gì.

Các con số ước lượng dưới đây là **giả định** đặt ra cho bài tập, không phải số liệu thật của công ty nào. Khi phỏng vấn, hãy nói giả định to thành tiếng và để người phỏng vấn điều chỉnh.
:::
:::en
## 1. The framework, and what interviewers actually evaluate

At lead/architect level, system design isn't graded on "the right answer". Interviewers evaluate whether you **clarify requirements** before drawing, **quantify** to decide rather than guess, state the **trade-offs** of each choice, and **steer** the discussion toward the hardest part of the problem.

The framework used for all three problems below:

1. **Requirements:** functional (what it does) and non-functional (latency, availability, consistency, scale). Cut scope deliberately: "I'll skip analytics and login to focus on the main flow."
2. **Estimates:** read/write QPS, storage, bandwidth, cache memory. Round aggressively; the goal is the right **order of magnitude**. Tip: a day has 86,400 seconds; round to **~100,000** (10^5) for mental math, remembering this rounding slightly underestimates rates.
3. **API:** a few key endpoints, enough to agree on a contract.
4. **Data model:** entities, keys, access patterns, choice of storage.
5. **High-level design:** the main components and data flow.
6. **Deep dives:** the two or three hardest parts of this problem, not everything.
7. **Bottlenecks and scaling:** what breaks first at 10× load, what to monitor, what happens on failure.

Why this order? Because each step feeds the next. A non-functional requirement ("never lose a message") decides where you must write durably. An estimate ("40 writes/second" versus "46,000 writes/second") decides whether you need sharding. The access pattern ("always read by `code`") decides the primary key and the kind of database. If you jump straight to drawing boxes, you pick technology before knowing what problem it has to solve.

The estimates below are **assumptions** made for the exercise, not real figures from any company. In an interview, state your assumptions out loud and let the interviewer adjust them.
:::

:::vi
## 2. Bài 1: URL shortener — yêu cầu và ước lượng

**Yêu cầu chức năng:** tạo link ngắn từ URL dài; truy cập link ngắn thì redirect tới URL gốc; tùy chọn alias tự đặt và thời hạn hết hạn. **Phi chức năng:** redirect phải rất nhanh (mục tiêu p99 dưới vài chục ms phía server), sẵn sàng cao vì link nằm trong email và tài liệu in ấn; link ngắn **không được đoán ra** tuần tự nếu link riêng tư; một link đã tạo không bao giờ trỏ sang URL khác.

**Ước lượng (giả định 100 triệu link mới mỗi tháng, tỉ lệ đọc:ghi 100:1):**
- Ghi: 100.000.000 / (30 × 86.400 ≈ 2,6 triệu giây) ≈ **40 link/giây**; đỉnh gấp 3 khoảng 120/giây. Rất nhỏ.
- Đọc: 40 × 100 = **4.000 redirect/giây** trung bình, đỉnh khoảng 12.000/giây.
- Lưu trữ 5 năm: 100 triệu × 12 × 5 = **6 tỉ link**. Mỗi bản ghi khoảng 500 byte (URL dài trung bình vài trăm byte cộng metadata) → 6 × 10^9 × 500 = **3 TB**. Lớn nhưng không khổng lồ.
- Độ dài mã: dùng base62 (a–z, A–Z, 0–9). 62^6 ≈ 56,8 tỉ; 62^7 ≈ 3,5 nghìn tỉ. Với 6 tỉ link, 7 ký tự cho không gian thưa gấp hơn 500 lần, đủ để mã ngẫu nhiên khó đoán và ít va chạm.
- Cache: giả sử 20% link nhận phần lớn traffic (quy luật 80/20) và tập link "nóng" khoảng 10 triệu → 10^7 × 500 byte = **5 GB**, vừa trong RAM của một cụm Redis nhỏ.
- Băng thông: một response 302 chỉ vài trăm byte; 12.000/giây × ~500 byte ≈ 6 MB/giây. Không đáng kể.

Kết luận từ ước lượng: đây là hệ thống **đọc nhiều, ghi ít**; thử thách là độ trễ redirect và độ sẵn sàng, không phải throughput ghi. Câu này nên nói ra thành tiếng, vì nó quyết định mọi thứ phía sau: tối ưu đường đọc bằng cache nhiều tầng, còn đường ghi giữ đơn giản.
:::
:::en
## 2. Problem 1: URL shortener — requirements and estimates

**Functional requirements:** create a short link from a long URL; visiting the short link redirects to the original; optional custom aliases and expiry. **Non-functional:** redirects must be very fast (target server-side p99 under a few tens of ms), highly available since links live in emails and printed material; private short links must **not be guessable** sequentially; a created link never points to a different URL.

**Estimates (assume 100 million new links per month, a 100:1 read:write ratio):**
- Writes: 100,000,000 / (30 × 86,400 ≈ 2.6 million seconds) ≈ **40 links/second**; ~120/second at a 3× peak. Tiny.
- Reads: 40 × 100 = **4,000 redirects/second** on average, ~12,000/second at peak.
- 5-year storage: 100 million × 12 × 5 = **6 billion links**. About 500 bytes per record (a long URL averages a few hundred bytes plus metadata) → 6 × 10^9 × 500 = **3 TB**. Large but not huge.
- Code length: base62 (a–z, A–Z, 0–9). 62^6 ≈ 56.8 billion; 62^7 ≈ 3.5 trillion. With 6 billion links, 7 characters gives a space more than 500× sparser, enough for random codes to be hard to guess and rarely collide.
- Cache: assume 20% of links get most traffic (the 80/20 rule) and the "hot" set is ~10 million links → 10^7 × 500 bytes = **5 GB**, fits in RAM in a small Redis cluster.
- Bandwidth: a 302 response is a few hundred bytes; 12,000/second × ~500 bytes ≈ 6 MB/second. Negligible.

The takeaway: this is a **read-heavy, write-light** system; the challenge is redirect latency and availability, not write throughput. Say this out loud, because it drives everything after it: optimize the read path with layered caching, keep the write path simple.
:::

```http
POST /api/links
Content-Type: application/json
Idempotency-Key: 6f1c...

{"url": "https://example.com/very/long/path?x=1", "alias": "sale2026", "expiresAt": "2027-06-30T00:00:00Z"}

→ 201 Created
{"code": "sale2026", "shortUrl": "https://sho.rt/sale2026"}

GET /sale2026
→ 302 Found
Location: https://example.com/very/long/path?x=1
```

```sql
CREATE TABLE links (
  code        VARCHAR(16) PRIMARY KEY,     -- the lookup key; all reads are by code
  long_url    TEXT        NOT NULL,
  owner_id    BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ
);
-- Optional dedup ("same URL by same owner → same code"): unique on (owner_id, hash(long_url))
```

:::vi
## 3. URL shortener — thiết kế tổng thể và đường đi của một redirect

**Thiết kế tổng thể:** client → CDN/edge → load balancer → service redirect (stateless) → Redis cache → database. Service tạo link là một đường riêng, ít traffic. Toàn bộ dữ liệu chỉ là tra cứu theo khóa `code`, nên một key-value store (DynamoDB, Cassandra) hoặc PostgreSQL phân vùng theo `code` đều hợp. Với 3 TB và 120 ghi/giây, một cụm PostgreSQL có replica đọc là đủ cho vài năm đầu; key-value store hợp khi muốn scale ngang không giới hạn mà không phải tự shard. Sơ đồ dưới tách rõ đường ghi (trái) và đường đọc (phải).
:::
:::en
## 3. URL shortener — high-level design and the path of a redirect

**High-level design:** client → CDN/edge → load balancer → stateless redirect service → Redis cache → database. Link creation is a separate, low-traffic path. All data access is a lookup by `code`, so a key-value store (DynamoDB, Cassandra) or PostgreSQL partitioned by `code` both fit. At 3 TB and 120 writes/second, a PostgreSQL cluster with read replicas suffices for the first few years; a key-value store fits when you want unlimited horizontal scaling without sharding it yourself. The diagram below separates the write path (left) from the read path (right).
:::

```mermaid
flowchart TD
    U["Client / browser"] --> CDN["CDN / edge"]
    CDN --> LB["Load balancer"]
    LB --> CS["Create service"]
    LB --> RS["Redirect service (stateless)"]
    CS --> SCAN["URL safety scan"]
    CS --> DB[("Links DB, primary")]
    RS --> L1["In-process cache"]
    RS --> RC[("Redis cache")]
    RS --> RR[("Read replicas")]
    DB -- "replication" --> RR
    RS -- "click event, async" --> K["Kafka click log"]
    K --> AGG["Analytics aggregator"]
```

:::vi
Đi chậm qua một lượt redirect `GET /sale2026` khi link **chưa có** trong cache:

1. **Edge:** CDN nhận request. Vì ta trả 302 (xem phần 4) và không cho cache lâu, CDN chuyển tiếp về origin. Nếu bật cache rất ngắn ở edge cho link nóng, phần lớn request dừng ở đây.
2. **Load balancer** chọn một instance redirect bất kỳ. Instance nào cũng như nhau vì service stateless.
3. **Cache trong tiến trình (L1):** tra một LRU nhỏ trong bộ nhớ instance. Miss.
4. **Redis (L2):** `GET link:sale2026`. Miss.
5. **Database:** `SELECT long_url, expires_at FROM links WHERE code = $1` trên read replica, tra theo primary key nên chỉ vài lần đọc trang index.
6. **Kiểm tra:** link tồn tại không, `expires_at` đã qua chưa, có bị vô hiệu hóa vì phishing không.
7. **Ghi ngược cache:** `SET link:sale2026 <url> EX <ttl>`, với TTL không vượt quá thời điểm hết hạn của link. Đây là mô hình cache-aside (xem [Chiến lược cache](#/backend/middle/caching-strategies)).
8. **Trả 302** kèm `Location`. Đồng thời đẩy sự kiện click vào buffer gửi Kafka **không chờ** kết quả.

Lượt sau cho cùng link dừng ở bước 3 hoặc 4. Hai chi tiết thường bị bỏ quên:

- **Negative caching:** kẻ dò link gửi hàng loạt mã ngẫu nhiên không tồn tại. Mỗi mã đều miss cache và rơi xuống database. Cache luôn cả kết quả "không tồn tại" với TTL ngắn (ví dụ vài chục giây) để chặn đường này.
- **Replication lag:** link vừa tạo, người dùng bấm thử ngay, read replica chưa kịp nhận bản ghi → 404 oan. Cách xử lý: khi miss trên replica, đọc lại từ primary (lưu lượng này rất nhỏ), hoặc ghi cache ngay lúc tạo link (write-through cho đường tạo). Xem thêm [Replication và consistency](#/backend/senior/consistency-replication).
:::
:::en
Let's walk slowly through one redirect `GET /sale2026` when the link is **not** cached yet:

1. **Edge:** the CDN receives the request. Since we return 302 (see section 4) and don't allow long caching, the CDN forwards it to the origin. If very short edge caching is enabled for hot links, most requests stop here.
2. **The load balancer** picks any redirect instance. They're interchangeable because the service is stateless.
3. **In-process cache (L1):** look up a small LRU in the instance's memory. Miss.
4. **Redis (L2):** `GET link:sale2026`. Miss.
5. **Database:** `SELECT long_url, expires_at FROM links WHERE code = $1` on a read replica, a primary-key lookup costing a few index page reads.
6. **Checks:** does the link exist, has `expires_at` passed, has it been disabled for phishing?
7. **Populate the cache:** `SET link:sale2026 <url> EX <ttl>`, with a TTL no later than the link's own expiry. This is cache-aside (see [Caching strategies](#/backend/middle/caching-strategies)).
8. **Return 302** with `Location`. At the same time, push the click event to a Kafka send buffer **without waiting** for the result.

The next request for the same link stops at step 3 or 4. Two details people often miss:

- **Negative caching:** a scanner sends masses of random, non-existent codes. Each misses the cache and lands on the database. Cache the "not found" result too, with a short TTL (say a few tens of seconds), to close that path.
- **Replication lag:** a user creates a link and clicks it immediately, the replica hasn't received the row yet → a spurious 404. Fix: on a replica miss, re-read from the primary (that traffic is tiny), or populate the cache at creation time (write-through on the create path). See [Replication and consistency](#/backend/senior/consistency-replication).
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant R as Redirect service
    participant Ca as Redis
    participant D as DB replica
    participant P as DB primary
    participant K as Kafka
    C->>R: GET /sale2026
    R->>Ca: GET link sale2026
    Ca-->>R: miss
    R->>D: SELECT by code
    D-->>R: not found, replica lagging
    R->>P: SELECT by code, fallback
    P-->>R: long_url, expires_at
    R->>Ca: SET with TTL
    R-->>C: 302 Location long_url
    R-)K: click event, fire and forget
```

:::vi
## 4. URL shortener — đào sâu

**Đào sâu 1: sinh mã ngắn.** Ba cách, mỗi cách một trade-off:
- **Hash URL** (MD5/SHA rồi lấy 7 ký tự base62): cùng URL ra cùng mã (tự khử trùng), nhưng có va chạm phải xử lý (thử thêm salt), và mã của một URL công khai có thể bị tính ra.
- **Counter + base62:** một bộ đếm tăng dần, đổi sang base62. Không va chạm, mã ngắn nhất. Nhưng mã **tuần tự, đoán được** (lộ số lượng link, dò được link riêng tư), và bộ đếm tập trung là điểm nghẽn.
- **Ngẫu nhiên + kiểm tra trùng:** sinh 7 ký tự ngẫu nhiên, `INSERT` với unique constraint, trùng thì sinh lại. Đơn giản, khó đoán. Đây là lựa chọn tôi đề xuất mặc định.

Vì sao cách ngẫu nhiên gần như không phải thử lại? Xác suất một mã mới trùng mã đã có bằng **số mã đã dùng / tổng không gian**. Sau 5 năm: 6 × 10^9 / 3,5 × 10^12 ≈ **0,17%**. Số lần thử trung bình là 1 / (1 − 0,0017) ≈ 1,0017, tức cứ khoảng 600 lần tạo mới có một lần phải sinh lại. Năm đầu, khi mới có 1,2 tỉ link, xác suất chỉ khoảng 0,03%. Lưu ý đây là va chạm với tập **đã lưu**, khác với bài toán "sinh nhật" (hai mã bất kỳ trùng nhau), và unique constraint của database chính là thứ bắt va chạm một cách nguyên tử: hai request cùng sinh ra một mã thì chỉ một `INSERT` thành công.

Nếu chọn **counter**, cơ chế cấp dải số hoạt động thế này:
1. Một bảng (hoặc dịch vụ) cấp phát giữ `next_value`.
2. Mỗi instance khi khởi động chạy một lệnh nguyên tử kiểu `UPDATE allocator SET next_value = next_value + 1000 RETURNING next_value`, nhận về dải 1.000 số của riêng nó.
3. Instance cấp số từ dải đó trong bộ nhớ, không cần gọi mạng. Hết dải thì xin dải mới.
4. Instance chết giữa chừng thì phần còn lại của dải bị bỏ phí. Chấp nhận được: chỉ tạo "lỗ" trong dãy số, không bao giờ tạo trùng.
5. Trước khi mã hóa base62, đưa số qua một **phép hoán vị có thể đảo ngược** (ví dụ một block cipher nhỏ trên không gian số) để 1000 và 1001 cho ra hai mã trông không liên quan, không lộ thứ tự.

Với 120 ghi/giây và dải 1.000 số, bảng cấp phát chỉ nhận khoảng 0,12 request/giây. Bộ đếm tập trung không còn là điểm nghẽn.

**Đào sâu 2: 301 hay 302?** `301 Moved Permanently` cho phép trình duyệt và proxy cache redirect, giảm tải server, nhưng bạn **mất khả năng đếm click** và không thể vô hiệu hóa link độc hại với người dùng đã cache. `302 Found` (hoặc `307`) buộc mọi lần truy cập qua server: tốn hơn nhưng giữ được analytics và quyền kiểm soát. Hầu hết dịch vụ thương mại chọn 302 vì analytics là sản phẩm của họ.

**Đào sâu 3: analytics không làm chậm redirect.** Không ghi database đồng bộ trên đường redirect. Đẩy sự kiện click vào một queue/log (Kafka) bất đồng bộ, một pipeline riêng tổng hợp. Nếu queue chậm, redirect vẫn chạy. Đổi lại, khi instance chết, vài sự kiện còn trong buffer có thể mất. Với số đếm click, mất một lượng rất nhỏ là chấp nhận được, nên đây là trade-off đúng: không bao giờ để một tính năng phụ đe dọa đường chính.

**Nút cổ chai và rủi ro:** link "viral" tạo hot key: hàng chục nghìn request/giây cùng trúng một key Redis, dồn vào một shard. Giải quyết bằng cache tại CDN với TTL ngắn hoặc cache trong bộ nhớ từng instance (L1 ở trên). Lạm dụng (phishing, spam) cần quét URL khi tạo và cơ chế vô hiệu hóa link, mà muốn vô hiệu hóa nhanh thì TTL cache phải ngắn hoặc phải xóa chủ động. Rate limit việc tạo link theo user/IP. Link hết hạn được dọn bằng job nền, và cache phải tôn trọng `expires_at`.
:::
:::en
## 4. URL shortener — deep dives

**Deep dive 1: generating short codes.** Three approaches, each with a trade-off:
- **Hash the URL** (MD5/SHA, take 7 base62 characters): the same URL yields the same code (natural dedup), but collisions must be handled (retry with a salt), and the code for a public URL can be computed by anyone.
- **Counter + base62:** an increasing counter converted to base62. No collisions, shortest codes. But codes are **sequential and guessable** (leaking volume and exposing private links), and a central counter is a bottleneck.
- **Random + collision check:** generate 7 random characters, `INSERT` against a unique constraint, regenerate on conflict. Simple and unguessable. This is my default recommendation.

Why does the random approach almost never retry? The chance that a new code hits an existing one is **codes used / total space**. After 5 years: 6 × 10^9 / 3.5 × 10^12 ≈ **0.17%**. The expected number of attempts is 1 / (1 − 0.0017) ≈ 1.0017, i.e. roughly one regeneration per 600 creations. In year one, with 1.2 billion links, it's about 0.03%. Note this is collision with the **stored** set, not the birthday problem (any two codes colliding), and the database's unique constraint is what catches collisions atomically: if two requests generate the same code, only one `INSERT` succeeds.

If you choose a **counter**, range allocation works like this:
1. An allocator table (or service) holds `next_value`.
2. Each instance, on startup, runs an atomic statement like `UPDATE allocator SET next_value = next_value + 1000 RETURNING next_value` and receives its own range of 1,000 numbers.
3. The instance hands out numbers from that range in memory, with no network call. When it runs out, it fetches a new range.
4. If an instance dies mid-range, the rest of the range is wasted. Acceptable: it only creates gaps in the sequence, never duplicates.
5. Before base62 encoding, pass the number through a **reversible permutation** (e.g. a small block cipher over the number space) so 1000 and 1001 produce unrelated-looking codes and don't reveal order.

At 120 writes/second and ranges of 1,000, the allocator sees about 0.12 requests/second. The central counter is no longer a bottleneck.

**Deep dive 2: 301 or 302?** `301 Moved Permanently` lets browsers and proxies cache the redirect, reducing server load, but you **lose click counting** and can't disable a malicious link for users who cached it. `302 Found` (or `307`) sends every visit through your servers: costlier, but you keep analytics and control. Most commercial services choose 302 because analytics is their product.

**Deep dive 3: analytics without slowing redirects.** Never write to the database synchronously on the redirect path. Push click events to a queue/log (Kafka) asynchronously, and aggregate in a separate pipeline. If the queue is slow, redirects keep working. The cost: if an instance dies, a few events still in its buffer may be lost. For click counts, losing a tiny fraction is acceptable, so this is the right trade-off: never let a secondary feature threaten the main path.

**Bottlenecks and risks:** a viral link creates a hot key: tens of thousands of requests per second hit one Redis key, all on one shard. Handle it with short-TTL CDN caching or an in-process cache on each instance (the L1 above). Abuse (phishing, spam) needs URL scanning at creation and a way to disable links, and disabling quickly requires short cache TTLs or active invalidation. Rate limit link creation by user/IP. Expired links are cleaned up by a background job, and the cache must respect `expires_at`.
:::

:::vi
## 5. Bài 2: Ứng dụng chat — yêu cầu, ước lượng, API

**Yêu cầu chức năng:** chat 1-1 và nhóm (giới hạn, giả sử tối đa 500 thành viên); gửi và nhận tin realtime; lịch sử tin nhắn; trạng thái đã gửi/đã nhận/đã đọc; trạng thái online. **Phi chức năng:** độ trễ gửi-nhận thấp (dưới vài trăm ms khi cả hai online); **không mất tin nhắn**; thứ tự tin nhắn đúng **trong mỗi cuộc hội thoại**; hoạt động khi mạng di động chập chờn. Ngoài phạm vi: gọi video, mã hóa đầu cuối (nhắc đến như một mở rộng).

**Ước lượng (giả định 50 triệu DAU, mỗi người gửi 40 tin/ngày):**
- Tin nhắn: 50 × 10^6 × 40 = **2 tỉ tin/ngày** → 2 × 10^9 / 86.400 ≈ **23.000 tin/giây** trung bình, đỉnh gấp 3 khoảng 70.000/giây.
- Lưu trữ: khoảng 200 byte mỗi tin (nội dung + metadata, không tính file đính kèm) → 2 × 10^9 × 200 = **400 GB/ngày** ≈ 146 TB/năm, trước khi nhân hệ số replication. Đây là bài toán **ghi nhiều, dữ liệu tăng liên tục**.
- Kết nối đồng thời: giả sử lúc cao điểm 20% DAU online → **10 triệu kết nối** giữ mở. Nếu một gateway giữ được 200.000 kết nối (một giả định cần load test để xác nhận, phụ thuộc phần cứng và mức hoạt động) → khoảng **50 gateway**, thêm dư địa cho failover.

So với URL shortener, hình dạng bài toán đảo ngược: ghi nhiều, dữ liệu không bao giờ ngừng tăng, và có **trạng thái kết nối** phải giữ. Ba con số trên lần lượt dẫn tới ba quyết định: storage phải là loại ghi tuần tự rẻ và scale ngang, cần tầng gateway riêng chỉ lo kết nối, và mỗi tin phải được giao tới đúng gateway đang giữ người nhận.

**API:** kết nối WebSocket cho realtime (so sánh các lựa chọn ở [Realtime: WebSocket, SSE, polling](#/fullstack/middle/realtime)), REST cho lịch sử.
:::
:::en
## 5. Problem 2: Chat application — requirements, estimates, API

**Functional requirements:** 1-1 and group chat (bounded, assume up to 500 members); send and receive in real time; message history; sent/delivered/read receipts; online presence. **Non-functional:** low send-to-receive latency (under a few hundred ms when both are online); **no lost messages**; correct ordering **within each conversation**; works on flaky mobile networks. Out of scope: video calls, end-to-end encryption (mentioned as an extension).

**Estimates (assume 50 million DAU, each sending 40 messages/day):**
- Messages: 50 × 10^6 × 40 = **2 billion messages/day** → 2 × 10^9 / 86,400 ≈ **23,000 messages/second** on average, ~70,000/second at a 3× peak.
- Storage: ~200 bytes per message (body + metadata, excluding attachments) → 2 × 10^9 × 200 = **400 GB/day** ≈ 146 TB/year, before the replication factor. This is a **write-heavy, ever-growing data** problem.
- Concurrent connections: assume 20% of DAU online at peak → **10 million open connections**. If one gateway holds 200,000 connections (an assumption to confirm by load testing; it depends on hardware and activity) → about **50 gateways**, plus headroom for failover.

Compared with the URL shortener, the shape flips: write-heavy, data that never stops growing, and **connection state** to hold. Those three numbers lead to three decisions: storage must be cheap for sequential writes and scale horizontally, a separate gateway tier should only handle connections, and every message must be routed to whichever gateway holds the recipient.

**API:** WebSocket for real time (alternatives compared in [Realtime: WebSocket, SSE, polling](#/fullstack/middle/realtime)), REST for history.
:::

```text
WebSocket frames (JSON for readability; production often uses a binary format)

client → server  {"type":"send","clientMsgId":"c-7f3a","conversationId":"cv_91","body":"hello"}
server → client  {"type":"ack","clientMsgId":"c-7f3a","messageId":"m_000123","seq":5812,"ts":"..."}
server → client  {"type":"message","conversationId":"cv_91","messageId":"m_000124","seq":5813,"from":"u_2","body":"hi"}
client → server  {"type":"read","conversationId":"cv_91","upToSeq":5813}

REST
GET /conversations/cv_91/messages?beforeSeq=5800&limit=50   → older history (keyset pagination)
GET /sync?since=<cursor>                                     → everything missed while offline
```

:::vi
## 6. Chat — mô hình dữ liệu và kiến trúc

**Mô hình dữ liệu:** bảng `messages` khóa phân vùng (partition key) là `conversation_id`, khóa sắp xếp là `seq` (số thứ tự tăng dần trong cuộc hội thoại). Mọi truy vấn chính đều là "tin nhắn của hội thoại X, trước/sau seq Y", nên dữ liệu của một hội thoại nằm cùng một phân vùng, đọc tuần tự rất nhanh. Với khối lượng ghi lớn và dữ liệu tăng mãi, wide-column store như Cassandra/ScyllaDB là lựa chọn phổ biến; PostgreSQL vẫn dùng được nếu partition theo thời gian và shard theo `conversation_id`. Ngoài ra: `conversations`, `members (conversation_id, user_id, last_read_seq)`, và một bảng **inbox** theo user để biết hội thoại nào có tin mới.

Một lưu ý về partition: hội thoại 1-1 sống nhiều năm có thể tích lũy rất nhiều tin trong một partition. Nhiều thiết kế thêm "bucket" thời gian vào partition key, ví dụ `(conversation_id, month)`, để partition không phình vô hạn.

**Kiến trúc tổng thể** (sơ đồ bên dưới):
1. Client giữ WebSocket tới một **gateway** (stateful, chỉ lo kết nối, không chứa logic nghiệp vụ). Một **registry** (Redis) ghi `user → gateway nào`, có TTL được gia hạn bằng heartbeat.
2. Khi gửi tin: gateway chuyển tới **chat service** (stateless); service cấp `seq`, **ghi bền vào storage trước**, rồi mới ack cho người gửi.
3. Chat service tìm thành viên hội thoại, tra registry, đẩy tin tới các gateway đang giữ kết nối của họ (qua pub/sub hoặc message bus). Người offline thì gửi **push notification** (APNs/FCM).
4. Khi client kết nối lại, gọi `/sync` với cursor cuối cùng để lấy tin bị lỡ.

Vì sao tách gateway khỏi chat service? Vì hai loại tải khác nhau hoàn toàn. Gateway bị giới hạn bởi **số kết nối và bộ nhớ**, phải deploy cẩn thận (mỗi lần restart là ngắt hàng trăm nghìn kết nối). Chat service bị giới hạn bởi **CPU và I/O**, deploy thoải mái vì stateless. Gộp chung thì mỗi lần sửa logic nghiệp vụ lại phải ngắt kết nối của người dùng.
:::
:::en
## 6. Chat — data model and architecture

**Data model:** a `messages` table with `conversation_id` as the partition key and `seq` (an increasing number within the conversation) as the clustering/sort key. Every main query is "messages of conversation X, before/after seq Y", so one conversation's data lives in one partition and reads sequentially and fast. Given heavy writes and endless growth, wide-column stores like Cassandra/ScyllaDB are a common choice; PostgreSQL still works if partitioned by time and sharded by `conversation_id`. Also: `conversations`, `members (conversation_id, user_id, last_read_seq)`, and a per-user **inbox** table to know which conversations have new messages.

A note on partitions: a 1-1 conversation that lives for years can accumulate a lot of messages in one partition. Many designs add a time "bucket" to the partition key, e.g. `(conversation_id, month)`, so partitions don't grow without bound.

**High-level architecture** (diagram below):
1. The client holds a WebSocket to a **gateway** (stateful, only handles connections, no business logic). A **registry** (Redis) records `user → which gateway`, with a TTL renewed by heartbeats.
2. On send: the gateway forwards to the **chat service** (stateless); the service assigns `seq`, **writes durably to storage first**, and only then acks the sender.
3. The chat service looks up conversation members, checks the registry, and pushes the message to the gateways holding their connections (via pub/sub or a message bus). Offline users get a **push notification** (APNs/FCM).
4. When a client reconnects, it calls `/sync` with its last cursor to fetch missed messages.

Why separate gateways from the chat service? Because the two loads are completely different. Gateways are bound by **connection count and memory** and must be deployed carefully (every restart drops hundreds of thousands of connections). The chat service is bound by **CPU and I/O** and can be deployed freely because it's stateless. Merge them, and every business-logic change disconnects your users.
:::

```mermaid
flowchart LR
    A["Client A"] <-- "WebSocket" --> G1["Gateway 1"]
    B["Client B"] <-- "WebSocket" --> G2["Gateway 2"]
    G1 --> CS["Chat service (stateless)"]
    CS --> SEQ["Seq allocator per conversation"]
    CS --> DB[("Messages store, Cassandra-like")]
    CS --> REG[("Registry: user to gateway")]
    CS --> BUS["Pub/sub or message bus"]
    BUS --> G2
    CS --> PUSH["Push service APNs / FCM"]
    B -. "reconnect: GET /sync" .-> CS
```

:::vi
## 7. Chat — một tin nhắn đi qua hệ thống, và nó có thể hỏng ở đâu

Theo dõi A gửi "hello" cho B trong hội thoại `cv_91`:

1. Client A tạo `clientMsgId = c-7f3a`, lưu tin vào bộ nhớ cục bộ với trạng thái **đang gửi**, gửi frame `send` qua WebSocket.
2. Gateway 1 chuyển tới chat service.
3. Chat service kiểm tra A là thành viên `cv_91`, kiểm tra khử trùng theo `(A, c-7f3a)`.
4. Service xin `seq` tiếp theo cho `cv_91`: nhận 5812.
5. Service ghi `(cv_91, 5812, m_000123, A, "hello")` vào storage với mức xác nhận đủ bền (ví dụ quorum của các replica).
6. Ghi thành công → gửi `ack` về A. Client A đổi trạng thái sang **đã gửi** (một dấu tick).
7. Service tra registry: B đang ở Gateway 2. Publish tin lên kênh của Gateway 2. Gateway 2 đẩy frame `message` xuống B.
8. Client B lưu tin, cập nhật `last_seq[cv_91] = 5812`, gửi lại xác nhận đã nhận → A thấy **đã nhận**. Khi B mở hội thoại, frame `read upToSeq=5812` → A thấy **đã đọc**.

Bây giờ hỏi câu mà người phỏng vấn sẽ hỏi: **nếu hỏng ở giữa thì sao?**

| Hỏng ở đâu | Trạng thái lúc đó | Điều xảy ra | Vì sao vẫn đúng |
|---|---|---|---|
| Mạng rớt trước bước 2 | Tin chỉ có ở client A | A không nhận ack, hết timeout thì gửi lại cùng `c-7f3a` | Chưa có gì ở server, gửi lại là lần đầu |
| Service chết sau bước 5, trước bước 6 | Tin **đã lưu**, A chưa có ack | A gửi lại `c-7f3a`; bước 3 thấy đã tồn tại, trả lại ack cũ với `seq` 5812 | Khử trùng theo `clientMsgId`, không tạo tin thứ hai |
| Ghi storage thất bại ở bước 5 | Không có bản ghi | Không ack; A retry | Chỉ ack sau khi ghi bền nên không có "ack ma" |
| Gateway 2 chết trước bước 7 | Tin đã lưu, B chưa nhận | B kết nối lại gateway khác, gọi `/sync?since=5811`, nhận 5812 | Storage là nguồn sự thật; push chỉ là đường tắt |
| B nhận hai lần (push + sync) | B có 5812 rồi | Client B bỏ bản trùng theo `messageId` | Giao at-least-once + khử trùng phía nhận |

Bảng này là toàn bộ lý thuyết "không mất, không trùng" gói gọn: **ghi bền trước khi ack**, **người gửi retry**, **server khử trùng theo ID do client sinh**, **người nhận khử trùng theo ID do server sinh**, và **sync theo cursor** để vá mọi lỗ hổng của đường push. Không cần (và không thể có) "exactly-once delivery" trên mạng; cái ta có là at-least-once cộng xử lý idempotent, xem [Rate limiting và idempotency](#/backend/middle/rate-limiting).

**Thứ tự:** không dựa vào đồng hồ của client hay của nhiều server (lệch giờ). Mỗi hội thoại có một bộ đếm `seq` do một nơi duy nhất cấp, ví dụ mọi tin của một hội thoại được định tuyến về cùng một partition (Kafka partition theo `conversation_id`) hoặc dùng `INCR` theo hội thoại. Nếu dùng Redis `INCR`, cần tính trường hợp Redis failover làm mất vài lần tăng gần nhất, khiến hai tin nhận cùng `seq`; một unique constraint trên `(conversation_id, seq)` ở storage biến tình huống đó thành lỗi có thể retry thay vì dữ liệu sai. Chỉ cần thứ tự **trong hội thoại**, không cần thứ tự toàn cục, và đó là chìa khóa để scale: 23.000 tin/giây chia cho hàng triệu hội thoại thì mỗi bộ đếm chỉ nhận vài tin mỗi giây.
:::
:::en
## 7. Chat — one message through the system, and where it can break

Follow A sending "hello" to B in conversation `cv_91`:

1. Client A creates `clientMsgId = c-7f3a`, stores the message locally in the **sending** state, and sends a `send` frame over the WebSocket.
2. Gateway 1 forwards it to the chat service.
3. The chat service checks A is a member of `cv_91` and checks dedup on `(A, c-7f3a)`.
4. The service obtains the next `seq` for `cv_91`: 5812.
5. The service writes `(cv_91, 5812, m_000123, A, "hello")` to storage at a durable acknowledgement level (e.g. a quorum of replicas).
6. Write succeeded → send `ack` to A. Client A flips to **sent** (one tick).
7. The service checks the registry: B is on Gateway 2. It publishes to Gateway 2's channel. Gateway 2 pushes a `message` frame to B.
8. Client B stores the message, updates `last_seq[cv_91] = 5812`, and sends a delivery receipt → A sees **delivered**. When B opens the conversation, a `read upToSeq=5812` frame → A sees **read**.

Now ask the question the interviewer will ask: **what if it breaks in the middle?**

| Where it fails | State at that moment | What happens | Why it's still correct |
|---|---|---|---|
| Network drops before step 2 | Message only on client A | A gets no ack, times out, resends with the same `c-7f3a` | Nothing on the server, so the resend is the first attempt |
| Service dies after step 5, before step 6 | Message **stored**, A has no ack | A resends `c-7f3a`; step 3 finds it, returns the original ack with `seq` 5812 | Dedup on `clientMsgId`, no second message |
| Storage write fails at step 5 | No record | No ack; A retries | Ack only after a durable write, so no "phantom ack" |
| Gateway 2 dies before step 7 | Stored, B hasn't received it | B reconnects to another gateway, calls `/sync?since=5811`, gets 5812 | Storage is the source of truth; push is just a shortcut |
| B receives it twice (push + sync) | B already has 5812 | Client B drops the duplicate by `messageId` | At-least-once delivery + receiver-side dedup |

That table is the entire "no loss, no duplicates" theory in one place: **write durably before acking**, **the sender retries**, **the server dedups on a client-generated ID**, **the receiver dedups on a server-generated ID**, and **cursor-based sync** patches every gap in the push path. You don't need (and can't have) "exactly-once delivery" over a network; what you have is at-least-once plus idempotent handling, see [Rate limiting and idempotency](#/backend/middle/rate-limiting).

**Ordering:** don't rely on client clocks or on many servers' clocks (clock skew). Each conversation has one `seq` counter assigned by a single place, e.g. route all of a conversation's messages to the same partition (Kafka partitioned by `conversation_id`) or use a per-conversation `INCR`. With Redis `INCR`, account for a Redis failover losing the last few increments, giving two messages the same `seq`; a unique constraint on `(conversation_id, seq)` in storage turns that into a retryable error instead of corrupt data. You only need ordering **within a conversation**, not globally, and that's the key to scaling: 23,000 messages/second spread across millions of conversations means each counter sees a few messages per second.
:::

```mermaid
sequenceDiagram
    participant A as Client A
    participant G1 as Gateway 1
    participant S as Chat service
    participant D as Messages store
    participant G2 as Gateway 2
    participant B as Client B
    A->>G1: send clientMsgId c-7f3a
    G1->>S: forward
    S->>S: dedup check, assign seq 5812
    S->>D: write cv_91 seq 5812
    D-->>S: durable write ok
    S-->>A: ack seq 5812 via Gateway 1
    S->>G2: publish to B's gateway
    G2->>B: message seq 5812
    B-->>S: delivered receipt
    Note over B,S: if Gateway 2 was down, B later calls sync since 5811
```

:::vi
## 8. Chat — fan-out nhóm, presence và bão reconnect

**Fan-out nhóm.** Một tin trong nhóm 500 người cần 500 lần giao. Với 23.000 tin/giây, nếu trung bình mỗi tin giao tới 5 người thì là khoảng 115.000 lần giao/giây. Fan-out làm bất đồng bộ qua queue, tách khỏi đường ghi: bước 6 (ack cho người gửi) không chờ 500 lần giao xong. Một tối ưu quan trọng: gom người nhận theo gateway. 500 thành viên có thể chỉ nằm trên 40 gateway, nên chỉ cần 40 lần publish, mỗi gateway tự phân phát cho các kết nối cục bộ. Với nhóm/kênh rất lớn (hàng chục nghìn người), chuyển sang mô hình **pull**: client tự lấy tin mới khi mở kênh, thay vì đẩy cho từng người.

**Presence.** Online/offline thay đổi liên tục; phát mỗi thay đổi cho mọi bạn bè là bão sự kiện. Phép tính: 10 triệu người online, mỗi người có 200 bạn, nếu mỗi người đổi trạng thái vài lần mỗi giờ thì số thông báo lên tới hàng tỉ mỗi giờ. Cách làm: heartbeat có TTL trong Redis (hết heartbeat thì coi là offline), chỉ gửi presence cho những người **đang mở** cuộc trò chuyện liên quan (đăng ký khi mở, hủy khi đóng), và chấp nhận độ trễ vài giây.

**Bão reconnect.** Gateway chết thì 200.000 client mất kết nối cùng lúc. Nếu tất cả kết nối lại ngay lập tức, các gateway còn lại nhận 200.000 handshake (kèm xác thực, tra registry, gọi `/sync`) trong khoảng một giây, rất dễ làm gateway thứ hai quá tải, rồi dây chuyền. Client phải dùng **exponential backoff có jitter**: nếu rải đều trong 30 giây thì tải còn khoảng 200.000 / 30 ≈ **6.700 kết nối/giây**, nằm trong khả năng xử lý. Phía server cũng giới hạn tốc độ nhận kết nối mới (cơ chế này được giải thích kỹ ở [Resilience](#/backend/senior/resilience)).

**Các nút cổ chai khác:** hội thoại cực nóng làm nóng một partition. Lưu trữ tăng 400 GB/ngày: tách tin cũ sang storage rẻ hơn (tiered storage). File đính kèm đi qua object storage với URL ký sẵn, không đi qua WebSocket. Mã hóa đầu cuối thay đổi thiết kế đáng kể: server không đọc được nội dung, nên tìm kiếm phía server và kiểm duyệt nội dung phải làm khác.
:::
:::en
## 8. Chat — group fan-out, presence and reconnect storms

**Group fan-out.** One message in a 500-person group needs 500 deliveries. At 23,000 messages/second, if each message reaches 5 recipients on average, that's ~115,000 deliveries/second. Fan-out runs asynchronously through a queue, decoupled from the write path: step 6 (acking the sender) doesn't wait for 500 deliveries. An important optimization: group recipients by gateway. 500 members might sit on only 40 gateways, so 40 publishes suffice and each gateway fans out to its local connections. For very large groups/channels (tens of thousands of members), switch to a **pull** model: clients fetch new messages when they open the channel instead of being pushed each one.

**Presence.** Online/offline flips constantly; broadcasting every change to every friend is an event storm. The arithmetic: 10 million users online, 200 friends each, a few status changes per hour each, and notifications reach billions per hour. The approach: heartbeats with a TTL in Redis (no heartbeat means offline), send presence only to people who **currently have** the relevant conversation open (subscribe on open, unsubscribe on close), and accept a few seconds of delay.

**Reconnect storms.** When a gateway dies, 200,000 clients disconnect at once. If they all reconnect immediately, the remaining gateways receive 200,000 handshakes (with authentication, registry updates, `/sync` calls) within about a second, which can easily overload a second gateway, and then the next. Clients must use **exponential backoff with jitter**: spread evenly over 30 seconds, that's about 200,000 / 30 ≈ **6,700 connections/second**, which is manageable. The server side also rate-limits new connections (the mechanism is covered in depth in [Resilience](#/backend/senior/resilience)).

**Other bottlenecks:** an extremely hot conversation heats a single partition. Storage grows 400 GB/day: move old messages to cheaper storage (tiered storage). Attachments go through object storage with pre-signed URLs, not over the WebSocket. End-to-end encryption changes the design significantly: the server can't read content, so server-side search and moderation must work differently.
:::

:::vi
## 9. Bài 3: News feed — yêu cầu, ước lượng, dữ liệu

**Yêu cầu chức năng:** người dùng đăng bài; theo dõi người khác; xem feed gồm bài của những người mình theo dõi, mới nhất trước (bỏ qua ranking bằng ML ở vòng đầu, nhắc đến như mở rộng). **Phi chức năng:** tải feed nhanh (p99 dưới vài trăm ms); chấp nhận **nhất quán cuối cùng** (bài mới xuất hiện trong feed người theo dõi sau vài giây là được); sẵn sàng cao.

**Ước lượng (giả định 200 triệu DAU, mỗi người mở feed 10 lần/ngày, 10% người dùng đăng 1 bài/ngày, trung bình 200 người theo dõi):**
- Đọc feed: 200 × 10^6 × 10 = 2 × 10^9/ngày ≈ **23.000 lượt/giây**, đỉnh khoảng 70.000/giây.
- Bài mới: 200 × 10^6 × 10% = 20 triệu bài/ngày ≈ **230 bài/giây**.
- Nếu fan-out khi ghi: 20 × 10^6 × 200 = **4 tỉ lần ghi vào timeline/ngày** ≈ 46.000/giây. Lớn nhưng làm được với hệ thống phân tán.
- Cache timeline: giữ 800 post ID gần nhất mỗi user, mỗi ID 8 byte → 6,4 KB/user × 200 triệu = **1,28 TB** trong Redis cluster (chưa tính overhead cấu trúc dữ liệu, thực tế cao hơn). Có thể chỉ giữ timeline cho người dùng hoạt động gần đây để giảm.

**API:**
- `POST /posts` tạo bài.
- `GET /feed?cursor=...&limit=20` lấy feed, phân trang bằng cursor (xem [Phân trang, lọc, sắp xếp](#/backend/junior/pagination-filtering)).
- `POST /users/{id}/follow`.

**Mô hình dữ liệu:** `posts (post_id, author_id, content, created_at)` shard theo `author_id` hoặc `post_id`; `follows (follower_id, followee_id)` cần tra được cả hai chiều (ai theo dõi tôi, tôi theo dõi ai) nên thường lưu hai bảng/hai index; **timeline cache** trong Redis: sorted set theo user, score là thời gian hoặc ID có thứ tự thời gian. Post ID nên **có thứ tự theo thời gian** (kiểu Snowflake: timestamp + machine ID + sequence) để sắp xếp và phân trang mà không cần tra thêm `created_at`: cursor chỉ là "post ID nhỏ nhất tôi đã thấy", và trang tiếp theo là `ZREVRANGEBYSCORE timeline (cursor -inf LIMIT 0 20`.
:::
:::en
## 9. Problem 3: News feed — requirements, estimates, data

**Functional requirements:** users post; follow others; view a feed of posts from people they follow, newest first (skip ML ranking in the first pass, mention it as an extension). **Non-functional:** fast feed loads (p99 under a few hundred ms); **eventual consistency** is acceptable (a new post appearing in followers' feeds after a few seconds is fine); high availability.

**Estimates (assume 200 million DAU, each opening the feed 10 times/day, 10% of users posting once a day, 200 followers on average):**
- Feed reads: 200 × 10^6 × 10 = 2 × 10^9/day ≈ **23,000 reads/second**, ~70,000/second at peak.
- New posts: 200 × 10^6 × 10% = 20 million posts/day ≈ **230 posts/second**.
- With fan-out on write: 20 × 10^6 × 200 = **4 billion timeline writes/day** ≈ 46,000/second. Large but doable for a distributed system.
- Timeline cache: keep the latest 800 post IDs per user at 8 bytes each → 6.4 KB/user × 200 million = **1.28 TB** in a Redis cluster (before data-structure overhead, which makes it higher in practice). Keeping timelines only for recently active users reduces this.

**API:**
- `POST /posts` to create a post.
- `GET /feed?cursor=...&limit=20` to fetch the feed with cursor pagination (see [Pagination, filtering and sorting](#/backend/junior/pagination-filtering)).
- `POST /users/{id}/follow`.

**Data model:** `posts (post_id, author_id, content, created_at)` sharded by `author_id` or `post_id`; `follows (follower_id, followee_id)` must be queryable both ways (who follows me, whom I follow), so usually two tables/two indexes; a **timeline cache** in Redis: a sorted set per user, scored by time or a time-ordered ID. Post IDs should be **time-ordered** (Snowflake-style: timestamp + machine ID + sequence) so you can sort and paginate without looking up `created_at`: the cursor is just "the smallest post ID I've seen", and the next page is `ZREVRANGEBYSCORE timeline (cursor -inf LIMIT 0 20`.
:::

:::vi
## 10. Feed — push, pull hay hybrid, tính bằng con số

Đây là trọng tâm của bài.
- **Fan-out on write (push):** khi A đăng bài, một worker chèn post ID vào timeline của **từng người theo dõi** A. Đọc feed cực rẻ: chỉ `ZREVRANGE` một sorted set. Nhưng ghi tốn kém, và lãng phí cho những follower không bao giờ mở app.
- **Fan-out on read (pull):** khi B mở feed, lấy danh sách người B theo dõi, lấy bài mới nhất của từng người, trộn và sắp xếp. Ghi rẻ; nhưng đọc đắt, theo dõi 500 người là 500 truy vấn (hoặc scatter-gather trên nhiều shard) mỗi lần mở feed, mà đọc lại là thao tác nhiều nhất.

Đặt hai cái cạnh nhau bằng con số. Pull thuần túy: 23.000 lượt đọc/giây × 200 người được theo dõi = **4,6 triệu lần tra bài/giây**. Push thuần túy: 46.000 lần ghi timeline/giây, rẻ hơn khoảng 100 lần. Vậy mặc định là push. Nhưng trung bình che giấu phân phối: giả sử một tài khoản có 10 triệu follower đăng một bài, đó là 10 triệu lần ghi. Nếu cụm fan-out worker xử lý được, giả định, 100.000 lần ghi/giây cho riêng việc này, follower cuối cùng thấy bài sau **100 giây**, và trong 100 giây đó hàng đợi bị chiếm, làm chậm bài của mọi người khác.

**Hybrid (khuyến nghị):** push cho người dùng thông thường; **pull cho tài khoản có rất nhiều follower** (vượt một ngưỡng, ví dụ vài trăm nghìn). Ngưỡng chọn theo phép tính trên: chi phí push của một bài tỉ lệ với số follower, chi phí pull tỉ lệ với số lượt đọc của những người theo dõi tài khoản đó. Celebrity hiếm, nên mỗi người dùng chỉ theo dõi vài chục celebrity, và phần pull thêm vào mỗi lượt đọc là vài chục truy vấn đến các danh sách bài thường xuyên nằm sẵn trong cache (vì cực nóng). Thêm tối ưu: không push cho người dùng không hoạt động lâu; khi họ quay lại thì dựng timeline bằng pull.

Sơ đồ dưới cho thấy hai đường: đăng bài (trên) và đọc feed (dưới).
:::
:::en
## 10. Feed — push, pull or hybrid, decided with numbers

This is the heart of the problem.
- **Fan-out on write (push):** when A posts, a worker inserts the post ID into the timeline of **every follower** of A. Reading the feed is very cheap: one `ZREVRANGE` on a sorted set. But writes are expensive, and wasted on followers who never open the app.
- **Fan-out on read (pull):** when B opens the feed, fetch whom B follows, fetch each one's latest posts, merge and sort. Writes are cheap; reads are expensive: following 500 people means 500 queries (or a scatter-gather across shards) per feed open, and reads are the most frequent operation.

Put them side by side with numbers. Pure pull: 23,000 reads/second × 200 followees = **4.6 million post lookups/second**. Pure push: 46,000 timeline writes/second, roughly 100× cheaper. So the default is push. But the average hides the distribution: suppose an account with 10 million followers posts once; that's 10 million writes. If the fan-out worker fleet can handle, as an assumption, 100,000 writes/second for this, the last follower sees the post after **100 seconds**, and during those 100 seconds the queue is occupied, delaying everyone else's posts.

**Hybrid (recommended):** push for ordinary users; **pull for accounts with very many followers** (above a threshold, e.g. a few hundred thousand). The threshold follows from the arithmetic above: the push cost of a post scales with follower count, the pull cost scales with how often that account's followers read. Celebrities are rare, so each user follows at most a few dozen of them, and the extra pull per read is a few dozen lookups against post lists that are almost always cached (because they're so hot). One more optimization: don't push to long-inactive users; when they return, build their timeline by pull.

The diagram below shows both paths: posting (top) and reading the feed (bottom).
:::

```mermaid
flowchart TD
    P["POST /posts"] --> PS["Post service"]
    PS --> PDB[("Posts DB, source of truth")]
    PS --> OB["Outbox, PostCreated event"]
    OB --> Q["Fan-out queue"]
    Q --> W["Fan-out workers"]
    W --> CHK{"Author above follower threshold?"}
    CHK -- "No" --> TL[("Redis timelines, per-user sorted sets")]
    CHK -- "Yes" --> SKIP["Skip push, keep in author post list"]
    R["GET /feed"] --> FS["Feed service"]
    FS --> TL
    FS --> CEL["Recent posts of followed celebrities"]
    FS --> MERGE["Merge, filter permissions, hydrate"]
    MERGE --> PC[("Post cache, MGET")]
```

:::vi
## 11. Feed — đi qua đường ghi và đường đọc với trạng thái cụ thể

**Đường đăng bài, từng bước:**
1. Post service ghi bài vào `posts` (nguồn sự thật) và trong **cùng transaction** ghi một dòng `PostCreated` vào bảng outbox (xem [Giao dịch phân tán](#/backend/senior/distributed-transactions)). Vì sao outbox? Nếu ghi DB xong rồi mới publish lên queue, service chết ở giữa thì bài tồn tại nhưng không ai nhận được.
2. Một relay đọc outbox và publish sự kiện lên fan-out queue.
3. Fan-out worker kiểm tra số follower của tác giả. Dưới ngưỡng: đọc danh sách follower **theo lô** (ví dụ 1.000 người một lần, để không giữ một truy vấn khổng lồ).
4. Với mỗi lô, pipeline lệnh Redis: `ZADD timeline:<follower> <post_id> <post_id>` rồi `ZREMRANGEBYRANK` để cắt timeline về 800 phần tử mới nhất. Vì `post_id` có thứ tự thời gian nên dùng luôn làm score.
5. Worker có thể chết giữa chừng và xử lý lại lô đó. Không sao: `ZADD` cùng một phần tử hai lần là idempotent.

**Đường đọc, với trạng thái cụ thể.** B theo dõi X, Y (người thường) và C (celebrity, không được push). Giả sử ID càng lớn càng mới:

| Bước | Hành động | Kết quả |
|---|---|---|
| 1 | `ZREVRANGE timeline:B 0 19` | `[905 (X), 870 (Y), 812 (X), ...]` |
| 2 | Lấy danh sách celebrity B theo dõi | `[C]` |
| 3 | Lấy bài gần đây của C (danh sách bài theo tác giả, thường nằm trong cache) | `[910 (C), 850 (C)]` |
| 4 | Trộn theo ID giảm dần, cắt 20 | `[910, 905, 870, 850, 812, ...]` |
| 5 | Hydrate bằng `MGET post:910 post:905 ...` | Nội dung, tác giả, số like |
| 6 | Lọc: 870 đã bị Y xóa → bỏ; kiểm tra quyền xem từng bài | `[910, 905, 850, 812, ...]` |
| 7 | Trả về kèm `cursor = <ID nhỏ nhất trong trang>` | Trang sau bắt đầu từ ID nhỏ hơn cursor |

Bước 6 lý giải vì sao timeline chỉ lưu **ID** chứ không lưu nội dung: sửa hoặc xóa bài chỉ cần đổi một bản ghi, không phải cập nhật hàng triệu timeline. Bài bị xóa vẫn còn ID trong nhiều timeline; lọc lúc hydrate rẻ hơn nhiều so với xóa khỏi mọi timeline. Tương tự với người dùng bị chặn và bài chỉ cho bạn bè xem: **kiểm tra quyền lúc đọc**, đừng tin vào việc fan-out đã đúng, vì quyền có thể thay đổi sau khi fan-out xảy ra.

Một hệ quả của lọc lúc đọc: trang có thể trả ít hơn 20 bài. Feed service nên lấy dư (ví dụ 30 ID) để sau khi lọc vẫn còn đủ.

**Nút cổ chai:** fan-out queue bị dồn khi có sự kiện lớn: theo dõi **độ trễ fan-out** (thời gian từ khi đăng tới khi vào timeline), scale worker theo độ dài queue. Redis timeline là dữ liệu dẫn xuất, mất thì dựng lại bằng pull nên không cần bền vững tuyệt đối. Hot post (bài viral) gây hot key ở cache bài viết, giải quyết bằng cache cục bộ hoặc nhân bản key. Khi thêm ranking: sinh tập ứng viên từ timeline rồi chấm điểm bằng mô hình, nên kiến trúc trên vẫn là nền.
:::
:::en
## 11. Feed — walking the write path and the read path with concrete state

**The posting path, step by step:**
1. The post service writes the post to `posts` (the source of truth) and, in the **same transaction**, writes a `PostCreated` row to an outbox table (see [Distributed transactions](#/backend/senior/distributed-transactions)). Why an outbox? If you write to the DB and then publish to the queue, a crash in between leaves a post that exists but that nobody hears about.
2. A relay reads the outbox and publishes the event to the fan-out queue.
3. A fan-out worker checks the author's follower count. Below the threshold: read followers **in batches** (say 1,000 at a time, to avoid one giant query).
4. For each batch, pipeline Redis commands: `ZADD timeline:<follower> <post_id> <post_id>` then `ZREMRANGEBYRANK` to trim the timeline to the latest 800 entries. Since `post_id` is time-ordered, it doubles as the score.
5. A worker can die mid-way and reprocess that batch. Fine: `ZADD` of the same member twice is idempotent.

**The read path, with concrete state.** B follows X, Y (ordinary users) and C (a celebrity, not pushed). Assume larger IDs are newer:

| Step | Action | Result |
|---|---|---|
| 1 | `ZREVRANGE timeline:B 0 19` | `[905 (X), 870 (Y), 812 (X), ...]` |
| 2 | Fetch the celebrities B follows | `[C]` |
| 3 | Fetch C's recent posts (per-author post list, usually cached) | `[910 (C), 850 (C)]` |
| 4 | Merge by descending ID, cut to 20 | `[910, 905, 870, 850, 812, ...]` |
| 5 | Hydrate with `MGET post:910 post:905 ...` | Content, author, like counts |
| 6 | Filter: 870 was deleted by Y → drop; check visibility per post | `[910, 905, 850, 812, ...]` |
| 7 | Return with `cursor = <smallest ID on the page>` | The next page starts below the cursor |

Step 6 explains why timelines store **IDs** rather than content: editing or deleting a post changes one record, not millions of timelines. A deleted post's ID lingers in many timelines; filtering at hydration is far cheaper than removing it everywhere. Likewise for blocked users and friends-only posts: **check permissions at read time**, don't trust that fan-out got it right, because permissions can change after fan-out happened.

One consequence of filtering at read time: a page can come back with fewer than 20 posts. The feed service should over-fetch (say 30 IDs) so enough remain after filtering.

**Bottlenecks:** the fan-out queue backs up during big events: monitor **fan-out lag** (time from posting to landing in timelines) and scale workers on queue depth. Redis timelines are derived data, rebuildable by pull if lost, so they don't need perfect durability. A hot (viral) post creates a hot key in the post cache, handled with local caching or key replication. When ranking is added: generate candidates from the timeline, then score them with a model, so this architecture remains the foundation.
:::

:::vi
## 12. Những điểm chung và cách trình bày như một lead

Nhìn lại ba bài, có vài mẫu lặp lại:

- **Ước lượng quyết định kiến trúc.** URL shortener 40 ghi/giây không cần sharding phức tạp ngay; chat 400 GB/ngày buộc phải nghĩ về storage tăng trưởng; feed 4 tỉ lần ghi timeline/ngày và bài toán celebrity cho thấy push thuần túy có giới hạn.
- **Tách đường nóng khỏi việc phụ.** Redirect không chờ analytics; gửi tin không chờ fan-out; đăng bài không chờ cập nhật mọi timeline. Mọi việc không cần cho phản hồi đi qua queue bất đồng bộ.
- **Dữ liệu dẫn xuất có thể dựng lại.** Cache, timeline, search index đều là bản sao; nguồn sự thật là một nơi rõ ràng.
- **Thứ tự và nhất quán chỉ ở phạm vi cần thiết.** Thứ tự trong một hội thoại, không phải toàn cục; feed chấp nhận nhất quán cuối cùng.
- **Idempotency ở mọi chỗ có retry.** `INSERT` với unique constraint, khử trùng theo `clientMsgId`, `ZADD` idempotent.
- **Luôn hỏi "hỏng ở giữa thì sao".** Bảng điểm hỏng ở phần 7 là kỹ thuật dùng được cho mọi luồng: liệt kê từng bước, hỏi trạng thái nếu dừng sau bước đó, chứng minh hệ thống tự hồi phục.

Về cách trình bày: dành khoảng 5 phút cho yêu cầu và ước lượng, 10 phút cho API, dữ liệu và thiết kế tổng thể, phần lớn thời gian còn lại cho hai, ba điểm đào sâu, và vài phút cuối cho nút cổ chai, giám sát và hướng mở rộng. Khi người phỏng vấn thêm ràng buộc ("giờ có 1 tỉ người dùng", "yêu cầu mã hóa đầu cuối"), hãy chỉ ra **phần nào của thiết kế thay đổi** thay vì vẽ lại từ đầu. Và luôn nói ra những gì bạn **chủ động không làm** cùng lý do: đó là dấu hiệu của người từng ra quyết định thật. Nếu cần tính sâu hơn về chi phí và dư địa, xem [Capacity planning và chi phí](#/backend/lead/capacity-planning).
:::
:::en
## 12. Common patterns, and presenting like a lead

Looking back over the three problems, a few patterns repeat:

- **Estimates drive architecture.** A URL shortener at 40 writes/second doesn't need complex sharding yet; chat at 400 GB/day forces you to think about storage growth; a feed's 4 billion timeline writes/day and the celebrity problem show where pure push hits its limits.
- **Separate the hot path from secondary work.** Redirects don't wait for analytics; sending doesn't wait for fan-out; posting doesn't wait for every timeline update. Anything not needed for the response goes through an async queue.
- **Derived data is rebuildable.** Caches, timelines, search indexes are copies; the source of truth is one clearly defined place.
- **Ordering and consistency only where needed.** Ordering within a conversation, not globally; the feed accepts eventual consistency.
- **Idempotency wherever there are retries.** `INSERT` with a unique constraint, dedup on `clientMsgId`, idempotent `ZADD`.
- **Always ask "what if it breaks in the middle".** The failure table in section 7 works for any flow: list each step, ask what the state is if it stops after that step, show the system recovers on its own.

On presentation: spend about 5 minutes on requirements and estimates, 10 minutes on API, data and high-level design, most of the remaining time on two or three deep dives, and the last few minutes on bottlenecks, monitoring and extensions. When the interviewer adds a constraint ("now there are 1 billion users", "end-to-end encryption is required"), show **which part of the design changes** instead of redrawing from scratch. And always say what you're **deliberately not doing** and why: that's the mark of someone who has made real decisions. For deeper cost and headroom arithmetic, see [Capacity planning and cost](#/backend/lead/capacity-planning).
:::

:::vi
## 13. Lỗi hay gặp

- Vẽ kiến trúc ngay khi nghe đề, không hỏi yêu cầu và quy mô.
- Ước lượng chi li đến từng con số lẻ nhưng không dùng kết quả để quyết định điều gì.
- Liệt kê công nghệ ("dùng Kafka, Redis, Cassandra, Kubernetes") mà không giải thích vì sao và đánh đổi gì.
- Cố đào sâu mọi thứ thay vì tập trung vào phần khó nhất của bài (fan-out cho feed, thứ tự và giao tin cho chat).
- Bỏ qua các kịch bản lỗi: server chết, mạng chập chờn, retry gây trùng, replica chưa kịp đồng bộ.
- Dùng giá trị trung bình mà quên phân phối: "trung bình 200 follower" che mất tài khoản 10 triệu follower.
- Thiết kế cho quy mô 1 tỉ người dùng khi đề bài chỉ có 1 triệu, làm hệ thống phức tạp không cần thiết.
:::
:::en
## 13. Common mistakes

- Drawing architecture as soon as you hear the problem, without asking about requirements and scale.
- Estimating down to every digit but never using the result to decide anything.
- Listing technologies ("use Kafka, Redis, Cassandra, Kubernetes") without explaining why and what you trade off.
- Trying to deep-dive everything instead of focusing on the hardest part (fan-out for feeds, ordering and delivery for chat).
- Ignoring failure scenarios: server crashes, flaky networks, retries causing duplicates, replicas lagging behind.
- Using averages and forgetting the distribution: "200 followers on average" hides the account with 10 million.
- Designing for 1 billion users when the problem states 1 million, adding needless complexity.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Trong URL shortener, bạn sinh mã ngắn như thế nào và vì sao? / In a URL shortener, how do you generate short codes and why?</summary>

:::vi
Tôi chọn mã ngẫu nhiên 7 ký tự base62 cộng unique constraint, sinh lại nếu trùng. Xác suất trùng bằng số mã đã dùng chia không gian: sau 5 năm là 6 tỉ trên khoảng 3,5 nghìn tỉ, tức khoảng 0,17%, nên trung bình khoảng 600 lần tạo mới phải thử lại một lần. Unique constraint bắt va chạm một cách nguyên tử kể cả khi hai request đồng thời sinh cùng mã. Mã không đoán được, quan trọng nếu có link riêng tư. Counter cộng base62 cho mã ngắn nhất và không va chạm, nhưng tuần tự nên đoán được và cần bộ đếm tập trung; nếu chọn nó tôi sẽ cấp dải số cho từng server và đưa số qua một phép hoán vị đảo ngược được trước khi mã hóa. Hash URL cho khử trùng tự nhiên nhưng phải xử lý va chạm; nếu cần khử trùng tôi làm bằng một unique index riêng trên hash của URL.
:::
:::en
I'd use random 7-character base62 codes with a unique constraint, regenerating on conflict. The collision probability is codes used over the space: after 5 years, 6 billion over ~3.5 trillion, about 0.17%, so roughly one retry per 600 creations. The unique constraint catches collisions atomically even when two concurrent requests generate the same code. Codes are unguessable, which matters for private links. Counter plus base62 gives the shortest codes with no collisions, but they're sequential and guessable and need a central counter; if I chose it, I'd allocate number ranges per server and pass numbers through a reversible permutation before encoding. Hashing the URL gives natural dedup but needs collision handling; if dedup is required I'd do it with a separate unique index on the URL hash.
:::

</details>

<details>
<summary>Q2. Làm sao đảm bảo tin nhắn chat không mất, không trùng và đúng thứ tự? / How do you ensure chat messages aren't lost, duplicated or reordered?</summary>

:::vi
Không mất: server chỉ ack sau khi đã ghi bền, client giữ tin ở trạng thái đang gửi và retry tới khi có ack; người nhận bị lỡ push thì đồng bộ lại bằng cursor `seq` khi kết nối. Không trùng: retry có thể gửi hai lần, nên client gắn `clientMsgId`, server khử trùng theo người gửi và ID đó, trả lại ack cũ nếu tin đã lưu; client nhận cũng khử trùng theo `messageId` vì push và sync có thể trùng nhau. Thứ tự: không dựa vào timestamp; mỗi hội thoại có một `seq` tăng dần do một nơi duy nhất cấp, kèm unique constraint trên `(conversation_id, seq)` để phòng bộ đếm bị mất sau failover. Tôi chỉ đảm bảo thứ tự trong một hội thoại, vì thứ tự toàn cục vừa không cần vừa không scale được. Tóm lại là at-least-once cộng idempotent, không phải exactly-once.
:::
:::en
No loss: the server acks only after a durable write; the client keeps the message as "sending" and retries until acked; a recipient who missed the push re-syncs by `seq` cursor on reconnect. No duplicates: retries can send twice, so the client attaches a `clientMsgId` and the server dedups on sender plus that ID, returning the original ack if it's already stored; the receiving client also dedups by `messageId`, since push and sync can overlap. Ordering: no timestamps; each conversation has an increasing `seq` assigned by one place, plus a unique constraint on `(conversation_id, seq)` in case the counter loses increments after a failover. I only guarantee ordering within a conversation, because global ordering is neither needed nor scalable. In short: at-least-once plus idempotency, not exactly-once.
:::

</details>

<details>
<summary>Q3. Fan-out on write hay fan-out on read cho news feed? Xử lý người nổi tiếng thế nào? / Fan-out on write or on read for a news feed? How do you handle celebrities?</summary>

:::vi
Tôi tính trước: pull thuần túy với 23.000 lượt đọc/giây và 200 người được theo dõi là khoảng 4,6 triệu lần tra bài/giây, còn push là khoảng 46.000 lần ghi timeline/giây, rẻ hơn khoảng 100 lần. Nên mặc định là fan-out on write: khi đăng, chèn post ID vào timeline của từng follower, đọc chỉ là lấy một sorted set. Nhưng với tài khoản 10 triệu follower, một bài là 10 triệu lần ghi, làm follower cuối thấy bài rất trễ và chiếm hàng đợi. Nên tôi dùng hybrid: tài khoản vượt ngưỡng follower không fan-out; khi người dùng mở feed, lấy timeline đã push rồi trộn thêm bài mới của số ít celebrity họ theo dõi, phần này thường nằm sẵn trong cache. Thêm nữa, không push cho người dùng lâu không hoạt động. Timeline chỉ chứa ID, nội dung được hydrate lúc đọc, và quyền xem được kiểm tra lúc đọc.
:::
:::en
I compute first: pure pull at 23,000 reads/second with 200 followees is ~4.6 million post lookups/second, while push is ~46,000 timeline writes/second, roughly 100× cheaper. So the default is fan-out on write: on post, insert the post ID into each follower's timeline; reading is one sorted-set fetch. But for an account with 10 million followers, one post is 10 million writes, so the last follower sees it very late and the queue gets clogged. So I go hybrid: accounts above a follower threshold aren't fanned out; when a user opens the feed, take the pushed timeline and merge in recent posts from the few celebrities they follow, which are usually already cached. Also, don't push to long-inactive users. Timelines hold only IDs, content is hydrated at read time, and visibility is checked at read time.
:::

</details>

<details>
<summary>Q4. Người phỏng vấn nói: "Hệ thống chat của bạn giờ phải chịu gấp 10 lần". Cái gì vỡ đầu tiên? / The interviewer says: "Your chat system now has 10× the load." What breaks first?</summary>

:::vi
Tôi tính lại: 10 lần nghĩa là khoảng 230.000 tin/giây trung bình, 100 triệu kết nối đồng thời, 4 TB dữ liệu mới mỗi ngày. Thứ chịu áp lực đầu tiên thường là tầng kết nối: số gateway tăng tương ứng, registry user-gateway phải shard, và bão reconnect khi một gateway chết lớn hơn nhiều, nên cần backoff có jitter và giới hạn tốc độ nhận kết nối mới. Tiếp theo là storage: cần thêm node cho cụm wide-column, chính sách đẩy dữ liệu cũ sang tầng rẻ, và xem lại thời gian lưu giữ. Fan-out cho nhóm lớn cần thêm worker và có thể hạ ngưỡng chuyển sang mô hình pull. Bộ cấp `seq` thì ít lo, vì tải chia theo hội thoại. Tôi sẽ dựa vào metric hiện tại như độ trễ ack, độ dài queue và tỉ lệ sử dụng của từng tầng để xác nhận thay vì đoán.
:::
:::en
I'd redo the numbers: 10× means ~230,000 messages/second on average, 100 million concurrent connections, 4 TB of new data per day. The connection tier usually feels it first: gateways scale proportionally, the user-to-gateway registry must be sharded, and a reconnect storm when a gateway dies is far bigger, so backoff with jitter and rate-limited connection acceptance become essential. Next is storage: more nodes in the wide-column cluster, a policy for moving old data to a cheaper tier, and a review of retention. Fan-out for large groups needs more workers and perhaps a lower threshold for switching to pull. The `seq` allocator is less of a worry because its load is spread per conversation. I'd confirm with current metrics such as ack latency, queue depth and utilization of each tier rather than guessing.
:::

</details>

<details>
<summary>Q5. Người dùng vừa tạo link ngắn, bấm thử ngay thì bị 404, vài giây sau lại chạy. Vì sao và sửa thế nào? / A user creates a short link, clicks it immediately and gets a 404, but it works a few seconds later. Why, and how do you fix it?</summary>

:::vi
Gần như chắc chắn là replication lag: link được ghi vào primary, nhưng đường redirect đọc từ read replica chưa nhận bản ghi đó. Tệ hơn, nếu tôi có negative caching thì kết quả "không tồn tại" còn bị cache vài chục giây. Cách sửa: khi tạo link thì ghi luôn vào cache (write-through cho đường tạo), để lượt redirect đầu tiên trúng cache; khi replica trả về không tìm thấy thì đọc lại từ primary trước khi kết luận 404, lưu lượng này rất nhỏ vì chỉ xảy ra với mã không có trong cache; và không ghi negative cache nếu chưa xác nhận trên primary. Tôi cũng thêm metric replication lag để biết khi nào nó vượt ngưỡng bình thường.
:::
:::en
Almost certainly replication lag: the link was written to the primary, but the redirect path reads from a replica that hasn't received the row yet. Worse, with negative caching, the "not found" result gets cached for tens of seconds. Fixes: write the link into the cache at creation (write-through on the create path) so the first redirect hits the cache; when a replica says not found, re-read from the primary before returning 404, which is tiny traffic since it only happens for codes not in cache; and don't write a negative cache entry until the primary confirms. I'd also add a replication lag metric to know when it exceeds its normal range.
:::

</details>

:::vi
## 15. Tóm tắt

- Theo khung: yêu cầu → ước lượng → API → dữ liệu → thiết kế tổng thể → đào sâu → nút cổ chai; nói giả định thành tiếng, và để mỗi con số dẫn tới một quyết định.
- URL shortener: đọc nhiều ghi ít; mã ngẫu nhiên base62 7 ký tự (xác suất trùng ≈ đã dùng/không gian), cache nhiều tầng có negative caching, 302 nếu cần analytics, analytics bất đồng bộ.
- Chat: gateway stateful tách khỏi chat service stateless; ghi bền trước khi ack; `seq` theo hội thoại; khử trùng hai phía; sync bằng cursor vá mọi lỗ hổng của push; reconnect có jitter.
- Feed: hybrid fan-out quyết định bằng phép tính (push cho người thường, pull cho celebrity); outbox cho đường đăng bài; timeline chỉ chứa ID, hydrate và kiểm tra quyền lúc đọc.
- Với mọi luồng, liệt kê từng bước và hỏi "hỏng sau bước này thì sao".
- Dữ liệu dẫn xuất dựng lại được; nhất quán và thứ tự chỉ ở phạm vi cần thiết; idempotency ở mọi chỗ có retry.
:::
:::en
## 15. Summary

- Follow the framework: requirements → estimates → API → data → high-level design → deep dives → bottlenecks; state assumptions out loud, and make every number lead to a decision.
- URL shortener: read-heavy, write-light; random 7-char base62 codes (collision chance ≈ used/space), layered caching with negative caching, 302 if you need analytics, async analytics.
- Chat: stateful gateways separate from a stateless chat service; durable write before ack; per-conversation `seq`; dedup on both sides; cursor sync patches every push gap; reconnect with jitter.
- Feed: hybrid fan-out decided by arithmetic (push for ordinary users, pull for celebrities); an outbox on the posting path; timelines hold only IDs, hydrate and check permissions at read time.
- For any flow, list each step and ask "what if it fails after this step".
- Derived data is rebuildable; ordering and consistency only where needed; idempotency wherever there are retries.
:::
