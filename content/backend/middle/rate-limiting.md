---
title_vi: Rate limiting và idempotency
title_en: Rate limiting and idempotency
summary_vi: Rate limiting bảo vệ hệ thống khỏi bị dội request, idempotency bảo vệ dữ liệu khỏi bị xử lý hai lần khi client retry. Bài này mổ xẻ từng thuật toán (fixed window, sliding window log và counter, token bucket, leaky bucket) bằng phép tính cụ thể và bảng trạng thái, giải thích vì sao counter phân tán cần thao tác atomic trong Redis, và cách Idempotency-Key hoạt động bên trong khi hai request trùng chạy đồng thời.
summary_en: Rate limiting protects the system from request floods; idempotency protects data from being processed twice when clients retry. This article takes apart each algorithm (fixed window, sliding window log and counter, token bucket, leaky bucket) with concrete math and state tables, explains why distributed counters need atomic operations in Redis, and shows how an Idempotency-Key works underneath when two duplicate requests run concurrently.
tags: rate-limiting, idempotency, redis, api, reliability, interview
---

:::vi
## 1. Hai vấn đề, một bối cảnh: mạng không đáng tin

Hai chủ đề này hay đi cùng nhau vì đều xuất phát từ việc client gọi API **nhiều hơn mong đợi**:

- **Quá nhiều request:** một client lỗi gọi API trong vòng lặp, một đối thủ cào dữ liệu, một đợt brute-force mật khẩu, hoặc đơn giản là traffic tăng đột biến. Không giới hạn thì một người dùng có thể làm chậm hệ thống của tất cả mọi người, và chi phí (CPU, database, API bên thứ ba tính tiền theo lượt) tăng vọt.
- **Cùng một request gửi nhiều lần:** client gửi `POST /payments`, server trừ tiền xong nhưng response bị mất do timeout. Client không biết đã thành công hay chưa nên **retry**. Nếu server không nhận ra đây là request cũ, khách hàng bị trừ tiền hai lần.

**Rate limiting** trả lời câu hỏi "client này được phép gọi bao nhiêu lần trong một khoảng thời gian?". **Idempotency** trả lời câu hỏi "nếu cùng một thao tác đến hai lần, làm sao kết quả vẫn như chỉ một lần?".

Điểm chung sâu hơn: cả hai đều là **trạng thái dùng chung giữa nhiều request**. Rate limiter phải đếm request của cùng một client dù chúng rơi vào các instance khác nhau; idempotency phải nhận ra request trùng dù chúng đến cùng lúc ở hai server. Vì vậy cả hai đều gặp cùng một kẻ thù: **race condition** khi đọc rồi ghi trạng thái dùng chung. Phần lớn bài này là về cách các thuật toán lưu trạng thái đó gọn nhất, và cách cập nhật nó an toàn.
:::
:::en
## 1. Two problems, one context: the network is unreliable

These topics travel together because both come from clients calling an API **more than expected**:

- **Too many requests:** a buggy client calling in a loop, a competitor scraping data, a password brute-force attempt, or just a traffic spike. Without limits, one user can slow the system down for everyone, and costs (CPU, database, pay-per-call third-party APIs) explode.
- **The same request sent several times:** a client sends `POST /payments`, the server charges the card, but the response is lost to a timeout. The client can't tell whether it worked, so it **retries**. If the server doesn't recognize the repeat, the customer is charged twice.

**Rate limiting** answers "how many calls may this client make per time window?". **Idempotency** answers "if the same operation arrives twice, how do we make the outcome the same as once?".

The deeper common ground: both are **state shared across requests**. A rate limiter must count one client's requests even when they land on different instances; idempotency must recognize duplicates even when they arrive at the same moment on two servers. So both face the same enemy: a **race condition** when reading and then writing shared state. Most of this article is about how the algorithms store that state as compactly as possible, and how to update it safely.
:::

:::vi
## 2. Rate limiter nằm ở đâu trong vòng đời request

Một request thường đi qua nhiều tầng, và mỗi tầng có thể giới hạn với mục đích khác nhau. Sơ đồ dưới đây cho thấy luồng điển hình:

1. **Edge (CDN, WAF, API gateway)** giới hạn thô theo IP hoặc theo API key. Mục đích là chặn tấn công số lượng lớn trước khi nó tốn tài nguyên của bạn. Tầng này không biết user là ai nếu chưa xác thực.
2. **Ứng dụng** xác thực xong mới biết user ID, plan (free hay trả phí), endpoint nào. Đây là nơi giới hạn chính xác theo nghiệp vụ: "user free được 60 request/phút", "endpoint export được 5 lần/giờ".
3. Middleware rate limit hỏi một **store tập trung** (thường là Redis): "client này còn quota không?". Câu trả lời là cho qua (chạy handler) hoặc trả `429`.

Thứ tự quan trọng: rate limit nên chạy **trước** phần việc đắt (query database, gọi API ngoài), nếu không bạn đã trả chi phí rồi mới từ chối. Nhưng giới hạn theo user thì phải chạy **sau** bước xác thực, nên với endpoint đăng nhập (chưa có user) bạn giới hạn theo IP và theo username được gửi lên.
:::
:::en
## 2. Where the rate limiter sits in the request lifecycle

A request usually passes through several layers, and each can apply limits for a different purpose. The diagram below shows the typical flow:

1. **The edge (CDN, WAF, API gateway)** applies coarse limits by IP or API key. The goal is to stop high-volume attacks before they consume your resources. This layer doesn't know who the user is before authentication.
2. **The application** knows the user ID, plan (free or paid) and endpoint only after authenticating. This is where precise business limits live: "free users get 60 requests/minute", "the export endpoint allows 5 calls/hour".
3. The rate-limit middleware asks a **central store** (usually Redis): "does this client have quota left?". The answer is either pass (run the handler) or return `429`.

Order matters: rate limiting should run **before** the expensive work (database queries, external calls), otherwise you've paid the cost before refusing. But per-user limits must run **after** authentication, so for the login endpoint (no user yet) you limit by IP and by the submitted username.
:::

```mermaid
flowchart LR
    C["Client"] --> E["Edge: CDN / WAF / gateway"]
    E -- "over per-IP limit" --> R1["429 at the edge"]
    E --> A["App: authenticate"]
    A --> M["Rate-limit middleware"]
    M -- "atomic check-and-update" --> S[("Redis: shared counters")]
    S --> M
    M -- "no quota" --> R2["429 + Retry-After"]
    M -- "allowed" --> H["Handler: DB, external APIs"]
    H --> OK["2xx response"]
```

:::vi
## 3. Fixed window counter: đơn giản và lỗ hổng ở ranh giới

**Cơ chế:** chia trục thời gian thành các cửa sổ cố định (ví dụ mỗi phút), mỗi cửa sổ một counter.

1. Request đến lúc 10:30:42. Tính tên cửa sổ bằng cách làm tròn xuống: key `rl:user42:1030`.
2. `INCR rl:user42:1030`. Redis tăng và **trả về giá trị mới** trong một lệnh atomic.
3. Nếu giá trị trả về là 1 (request đầu tiên của cửa sổ), đặt `EXPIRE` 60 giây để key tự xóa.
4. Nếu giá trị trả về lớn hơn limit thì từ chối.

Chỉ một counter cho mỗi client, một lệnh round-trip. Rất rẻ.

**Lỗ hổng:** limit áp dụng cho từng cửa sổ lịch, không phải cho "60 giây bất kỳ". Với limit 100/phút, xét timeline:

| Thời điểm | Key | Counter sau request | Kết quả |
|---|---|---|---|
| 10:30:59.0 – 10:30:59.9 | `1030` | 1 → 100 | 100 request được qua |
| 10:31:00.0 – 10:31:00.9 | `1031` | 1 → 100 | 100 request được qua (key mới, đếm lại từ 0) |

Trong khoảng 2 giây có 200 request hợp lệ, gấp đôi limit. Tổng quát: trong một khoảng 60 giây bất kỳ, fixed window có thể cho qua tới **2 × limit**. Với quota ngày ("10.000 request/ngày") điều này không quan trọng. Với việc bảo vệ một database chỉ chịu được 100 query/giây thì có.
:::
:::en
## 3. Fixed window counter: simple, with a hole at the boundary

**Mechanism:** split time into fixed windows (say, each minute), one counter per window.

1. A request arrives at 10:30:42. Compute the window name by rounding down: key `rl:user42:1030`.
2. `INCR rl:user42:1030`. Redis increments and **returns the new value** in one atomic command.
3. If the returned value is 1 (first request in the window), set `EXPIRE` to 60 seconds so the key cleans itself up.
4. If the returned value exceeds the limit, reject.

One counter per client, one round trip. Very cheap.

**The hole:** the limit applies per calendar window, not to "any 60 seconds". With a limit of 100/minute, consider this timeline:

| Time | Key | Counter after request | Result |
|---|---|---|---|
| 10:30:59.0 – 10:30:59.9 | `1030` | 1 → 100 | 100 requests pass |
| 10:31:00.0 – 10:31:00.9 | `1031` | 1 → 100 | 100 requests pass (new key, counting restarts) |

Within 2 seconds, 200 requests were allowed: double the limit. In general, within any 60-second span a fixed window can admit up to **2 × limit**. For a daily quota ("10,000 requests/day") this doesn't matter. For protecting a database that can only take 100 queries per second, it does.
:::

:::vi
## 4. Sliding window log: chính xác tuyệt đối, trả giá bằng bộ nhớ

**Cơ chế:** lưu timestamp của từng request được chấp nhận, thường trong một Redis **sorted set** (ZSET) với score là timestamp. Mỗi request:

1. `ZREMRANGEBYSCORE key 0 (now - window)`: xóa mọi timestamp đã rơi ra khỏi cửa sổ 60 giây tính lùi từ hiện tại.
2. `ZCARD key`: đếm số phần tử còn lại, chính là số request trong 60 giây vừa qua.
3. Nếu count < limit: `ZADD key now member` rồi cho qua. Ngược lại từ chối.
4. `PEXPIRE key window` để dọn client không hoạt động.

Vì cửa sổ "trượt" theo `now`, không còn ranh giới lịch nào để lợi dụng: tại mọi thời điểm, số request trong 60 giây gần nhất không bao giờ vượt limit.

Hai chi tiết hay bị bỏ sót:
- **Member phải duy nhất.** ZSET khử trùng theo member, nên nếu hai request cùng mili giây dùng member là timestamp, chúng gộp thành một và bạn đếm thiếu. Dùng `timestamp + "-" + random` hoặc một request ID.
- **Có ghi lại request bị từ chối không?** Nếu ghi, client cứ spam sẽ bị chặn mãi (cửa sổ luôn đầy), một hình phạt có chủ đích. Nếu không ghi, client được phục hồi ngay khi request cũ trôi ra khỏi cửa sổ. Hãy chọn có ý thức.

Cái giá: bộ nhớ tỉ lệ với limit. Limit 1.000/phút nghĩa là tới 1.000 phần tử mỗi client, nhân với số client đang hoạt động. Và cả 4 bước phải chạy atomic (xem mục 7), nếu không hai request cùng thấy count = 99 rồi cùng `ZADD`.
:::
:::en
## 4. Sliding window log: perfectly accurate, paid for in memory

**Mechanism:** store the timestamp of every accepted request, typically in a Redis **sorted set** (ZSET) with the timestamp as the score. On each request:

1. `ZREMRANGEBYSCORE key 0 (now - window)`: delete every timestamp that has fallen out of the 60-second window counted back from now.
2. `ZCARD key`: count what's left, which is exactly the number of requests in the last 60 seconds.
3. If count < limit: `ZADD key now member` and allow. Otherwise reject.
4. `PEXPIRE key window` to clean up idle clients.

Because the window "slides" with `now`, there's no calendar boundary to exploit: at every moment, the number of requests in the last 60 seconds never exceeds the limit.

Two details that are often missed:
- **Members must be unique.** A ZSET deduplicates by member, so if two requests in the same millisecond use the timestamp as the member, they collapse into one and you under-count. Use `timestamp + "-" + random` or a request ID.
- **Do you record rejected requests?** If you do, a client that keeps spamming stays blocked forever (the window is always full), an intentional penalty. If you don't, the client recovers as soon as old requests slide out. Choose deliberately.

The cost: memory proportional to the limit. A limit of 1,000/minute means up to 1,000 entries per client, times the number of active clients. And all 4 steps must run atomically (see section 7), or two requests both see count = 99 and both `ZADD`.
:::

:::vi
## 5. Sliding window counter: xấp xỉ bằng hai counter

Đây là cách lấy phần lớn độ chính xác của sliding log với chi phí của fixed window. Ta vẫn giữ counter theo cửa sổ cố định, nhưng khi kiểm tra thì **ước lượng** số request trong 60 giây gần nhất bằng cách trộn hai cửa sổ liền nhau.

**Công thức:** gọi `elapsed` là số giây đã trôi qua trong cửa sổ hiện tại. Cửa sổ trượt 60 giây gần nhất gồm toàn bộ phần đã qua của cửa sổ hiện tại, cộng với `(60 - elapsed)` giây cuối của cửa sổ trước. Giả định request của cửa sổ trước **phân bố đều**, ta lấy phần tỉ lệ tương ứng:

`estimate = current + previous × (60 - elapsed) / 60`

**Ví dụ:** limit 100/phút. Cửa sổ 10:30 có 80 request. Hiện tại là 10:31:15, cửa sổ 10:31 đã có 30 request.

1. `elapsed = 15`, trọng số của cửa sổ trước là `(60 - 15)/60 = 0,75`.
2. `estimate = 30 + 80 × 0,75 = 30 + 60 = 90`.
3. 90 < 100 nên cho qua, `INCR` cửa sổ hiện tại thành 31.
4. Đến 10:31:45: trọng số còn `0,25`, nên `estimate = current + 20`. Ảnh hưởng của cửa sổ cũ mờ dần tuyến tính về 0 khi cửa sổ hiện tại kết thúc.

**Sai số đến từ đâu?** Từ giả định phân bố đều. Nếu cả 80 request cũ thực ra dồn vào giây cuối 10:30:59, thì trong 60 giây gần nhất có thật 80 + 30 = 110 request, nhưng ta ước lượng 90 và vẫn cho qua. Ngược lại nếu chúng dồn vào đầu cửa sổ cũ, ta ước lượng thừa và chặn oan. Với traffic tương đối đều, sai số nhỏ, và quan trọng hơn: lỗ hổng "gấp đôi ở ranh giới" của fixed window biến mất, vì 100 request lúc 10:30:59 vẫn đè nặng lên ước lượng ngay sau 10:31:00 (trọng số gần 1).

Bộ nhớ: hai counter mỗi client (cửa sổ hiện tại và trước), cộng một phép nhân. Đây là lựa chọn cân bằng rất phổ biến.
:::
:::en
## 5. Sliding window counter: approximating with two counters

This gets most of the sliding log's accuracy at the cost of a fixed window. We still keep counters per fixed window, but when checking we **estimate** the number of requests in the last 60 seconds by blending two adjacent windows.

**Formula:** let `elapsed` be the seconds that have passed in the current window. The sliding 60-second window covers everything so far in the current window, plus the last `(60 - elapsed)` seconds of the previous one. Assuming the previous window's requests were **evenly spread**, take the matching fraction:

`estimate = current + previous × (60 - elapsed) / 60`

**Example:** limit 100/minute. Window 10:30 had 80 requests. It's now 10:31:15, and window 10:31 has 30 so far.

1. `elapsed = 15`, so the previous window's weight is `(60 - 15)/60 = 0.75`.
2. `estimate = 30 + 80 × 0.75 = 30 + 60 = 90`.
3. 90 < 100, so allow and `INCR` the current window to 31.
4. At 10:31:45 the weight is down to `0.25`, so `estimate = current + 20`. The old window's influence fades linearly to zero as the current window ends.

**Where does the error come from?** From the even-spread assumption. If all 80 old requests actually piled up in the last second, 10:30:59, then the last 60 seconds really held 80 + 30 = 110 requests, yet we estimate 90 and still allow. Conversely, if they piled up at the start of the old window, we over-estimate and block unfairly. With reasonably even traffic the error is small, and more importantly the fixed window's "double at the boundary" hole disappears: 100 requests at 10:30:59 still weigh heavily on the estimate just after 10:31:00 (weight close to 1).

Memory: two counters per client (current and previous window), plus one multiplication. A very popular balanced choice.
:::

:::vi
## 6. Token bucket và leaky bucket: kiểm soát tốc độ thay vì đếm cửa sổ

**Token bucket** nghĩ theo cách khác: thay vì đếm request trong cửa sổ, mỗi client có một "xô" chứa tối đa `capacity` token. Token được nạp thêm với tốc độ `rate` token/giây. Mỗi request lấy đi một token (hoặc `cost` token nếu request đắt hơn); không đủ token thì bị từ chối.

**Nạp lười (lazy refill).** Không có job nào chạy nền để nạp token cho hàng triệu xô. Ta chỉ lưu **hai giá trị**: `tokens` (số token lúc cập nhật cuối) và `ts` (thời điểm cập nhật cuối). Khi có request:

1. Đọc `tokens` và `ts`. Nếu chưa có xô thì coi như đầy: `tokens = capacity`.
2. Tính số token đã "chảy vào" kể từ lần trước: `tokens = min(capacity, tokens + (now - ts) × rate)`. Phép `min` mô tả việc xô đầy thì token tràn ra ngoài.
3. Nếu `tokens >= cost`: trừ `cost`, cho qua. Ngược lại từ chối.
4. Ghi lại `tokens` và `ts = now`.

**Ví dụ:** `capacity = 5`, `rate = 1 token/giây`, mỗi request tốn 1 token.

| Thời điểm | Token sau khi nạp lười | Request | Token sau request | Kết quả |
|---|---|---|---|---|
| t=0 (xô mới) | 5 | 5 request dồn dập | 0 | 5 lần cho qua (burst) |
| t=0,5 | 0 + 0,5 × 1 = 0,5 | 1 | 0,5 | Từ chối (thiếu token) |
| t=2 | 0,5 + 1,5 = 2 | 1 | 1 | Cho qua |
| t=3 | 1 + 1 = 2 | 2 | 0 | Cả hai cho qua |
| t=60 | min(5, 0 + 57) = 5 | 0 | 5 | Xô đầy, phần dư bị bỏ |

Hai tham số mang hai ý nghĩa tách biệt: `rate` là **tốc độ trung bình dài hạn**, `capacity` là **burst tối đa** cho phép. Tính chất quan trọng: trong một khoảng thời gian dài `T` bất kỳ, số request được chấp nhận không vượt quá `capacity + rate × T`. Vì vậy token bucket không có lỗ hổng ranh giới, mà vẫn thân thiện với client thật (ví dụ app mobile mở màn hình bắn 5 request cùng lúc rồi im lặng). Nhiều API gateway và cloud provider mô tả giới hạn của họ theo mô hình này.

**Leaky bucket** có hai cách hiểu. Bản "hàng đợi": request vào một queue có kích thước cố định, worker lấy ra xử lý với tốc độ không đổi, queue đầy thì từ chối. Nó **làm mượt** traffic đầu ra, hợp khi phía sau là hệ thống chịu tải kém, nhưng request phải chờ trong queue, tức là thêm độ trễ. Bản "đồng hồ đo" (meter) không giữ request lại mà chỉ quyết định cho qua hay từ chối; một cách cài đặt phổ biến là **GCRA** (Generic Cell Rate Algorithm), chỉ lưu một giá trị: thời điểm dự kiến mà request kế tiếp "đúng lịch" được phép đến. Về mặt hành vi, leaky bucket dạng meter tương đương token bucket với cùng tham số.
:::
:::en
## 6. Token bucket and leaky bucket: controlling rate instead of counting windows

**Token bucket** thinks differently: instead of counting requests per window, each client has a "bucket" holding up to `capacity` tokens. Tokens are added at `rate` tokens/second. Each request removes one token (or `cost` tokens for more expensive requests); not enough tokens, rejected.

**Lazy refill.** No background job refills millions of buckets. We store just **two values**: `tokens` (the count at the last update) and `ts` (the time of the last update). On each request:

1. Read `tokens` and `ts`. If there's no bucket yet, treat it as full: `tokens = capacity`.
2. Compute how many tokens have "flowed in" since then: `tokens = min(capacity, tokens + (now - ts) × rate)`. The `min` models tokens overflowing once the bucket is full.
3. If `tokens >= cost`: subtract `cost` and allow. Otherwise reject.
4. Write back `tokens` and `ts = now`.

**Example:** `capacity = 5`, `rate = 1 token/second`, each request costs 1 token.

| Time | Tokens after lazy refill | Requests | Tokens after requests | Result |
|---|---|---|---|---|
| t=0 (new bucket) | 5 | 5 at once | 0 | All 5 allowed (burst) |
| t=0.5 | 0 + 0.5 × 1 = 0.5 | 1 | 0.5 | Rejected (not enough tokens) |
| t=2 | 0.5 + 1.5 = 2 | 1 | 1 | Allowed |
| t=3 | 1 + 1 = 2 | 2 | 0 | Both allowed |
| t=60 | min(5, 0 + 57) = 5 | 0 | 5 | Bucket full, the excess is discarded |

The two parameters mean two separate things: `rate` is the **long-run average rate**, `capacity` is the **maximum burst** allowed. The key property: over any interval of length `T`, the number of accepted requests never exceeds `capacity + rate × T`. So a token bucket has no boundary hole, yet stays friendly to real clients (say, a mobile app that fires 5 requests when a screen opens and then goes quiet). Many API gateways and cloud providers describe their limits in terms of this model.

**Leaky bucket** has two readings. The "queue" version: requests enter a fixed-size queue, a worker drains it at a constant rate, and a full queue rejects. It **smooths** outgoing traffic, which suits fragile downstream systems, but requests wait in the queue, so latency goes up. The "meter" version doesn't hold requests; it only decides allow or reject. A common implementation is **GCRA** (Generic Cell Rate Algorithm), which stores a single value: the theoretical time at which the next "on-schedule" request may arrive. Behaviourally, a meter-style leaky bucket is equivalent to a token bucket with matching parameters.
:::

```mermaid
flowchart TD
    A["Request arrives with cost c"] --> B["Read tokens and ts from store"]
    B --> C["Refill: tokens = min(capacity, tokens + elapsed x rate)"]
    C --> D{"tokens >= c ?"}
    D -- "Yes" --> E["tokens = tokens - c"]
    E --> F["Write tokens and ts = now"]
    F --> G["Allow request"]
    D -- "No" --> H["Write refilled tokens and ts = now"]
    H --> I["Reject with 429 and Retry-After"]
```

| Thuật toán / Algorithm | Trạng thái lưu / Stored state | Burst | Độ chính xác / Accuracy |
|---|---|---|---|
| Fixed window | 1 counter | ❌ Tới 2× ở ranh giới / Up to 2× at boundaries | Thấp / Low |
| Sliding window log | O(limit) timestamps | ✅ Chặn đúng / Exact | Tuyệt đối / Exact |
| Sliding window counter | 2 counters | ✅ Gần đúng / Approximate | Cao / High |
| Token bucket | 2 giá trị / values | ✅ Tối đa = capacity / Bounded by capacity | Cao / High |
| Leaky bucket (queue) | Hàng đợi / Queue | Làm mượt / Smoothed | Cao, thêm độ trễ / High, adds latency |
| GCRA (meter) | 1 timestamp | ✅ Như token bucket / Like token bucket | Cao / High |

:::vi
## 7. Rate limit phân tán: vì sao phải atomic

Khi chạy 10 instance sau load balancer, counter trong bộ nhớ từng instance là sai: mỗi instance cho phép 100 thì tổng là 1.000. Cần một **store tập trung**, và ngay lập tức xuất hiện race condition nếu cập nhật theo kiểu "đọc, tính trong app, rồi ghi".

Sơ đồ tuần tự bên dưới cho thấy chuyện gì xảy ra khi hai instance cùng xử lý request của một client đang ở mức 99/100:

1. Instance A gửi `GET` và nhận 99.
2. Trước khi A kịp ghi, instance B cũng `GET` và nhận 99.
3. Cả hai so sánh 99 < 100 trong code của mình và cùng cho qua.
4. Cả hai `SET` 100. Thực tế đã có 101 request được chấp nhận, và counter còn ghi sai.

Dưới tải cao, khoảng hở giữa đọc và ghi (một round-trip mạng, vài trăm micro giây tới vài mili giây) đủ để hàng chục request chen vào.

**Cách sửa:**
- **Một lệnh atomic sẵn có:** `INCR` vừa tăng vừa trả giá trị mới. Mọi quyết định dựa trên **giá trị trả về** của `INCR`, không dựa trên một lần `GET` trước đó. Đủ cho fixed window.
- **Lua script:** Redis thực thi lệnh theo một luồng, và chạy cả script như một khối: trong lúc script chạy, không lệnh nào của client khác được xen vào. Nhờ vậy "đọc, tính, ghi" của token bucket hay sliding log trở thành một bước. Cái giá: script chạy lâu sẽ chặn toàn bộ Redis, nên script phải ngắn và O(1) hoặc gần như vậy.
- **`MULTI`/`EXEC`** gom nhiều lệnh thành transaction, nhưng không cho bạn dùng kết quả của lệnh trước để quyết định lệnh sau bên trong transaction. Với logic có điều kiện, Lua thuận tiện hơn.

**Đồng hồ:** token bucket dựa vào `now`. Nếu mỗi app server tự gửi `Date.now()` mà đồng hồ các máy lệch nhau, `now - ts` có thể âm hoặc phình to. Cách an toàn hơn là lấy thời gian từ lệnh `TIME` của Redis ngay trong script, vì mọi instance cùng dùng một đồng hồ. Lưu ý: Redis bản cũ (trước 5.0) mặc định replicate script bằng cách chạy lại nguyên script trên replica, nên không cho script gọi `TIME` rồi ghi dữ liệu trừ khi gọi `redis.replicate_commands()`; từ 5.0 Redis mặc định replicate theo hiệu ứng (các lệnh ghi thực tế), nên vấn đề này không còn.

**Redis Cluster:** mọi key mà một script chạm vào phải nằm cùng hash slot. Với sliding window counter cần hai key (cửa sổ hiện tại và trước), dùng hash tag như `rl:{user42}:1030` và `rl:{user42}:1031` để chúng rơi vào cùng slot. Vì mỗi client là một key độc lập, rate limiter scale ngang rất tự nhiên bằng cách shard theo key.

**Khi Redis chết:** phải quyết định **fail-open** (cho qua hết, ưu tiên availability) hay **fail-closed** (chặn hết, ưu tiên bảo vệ). Với rate limit chống lạm dụng thông thường, fail-open thường hợp lý hơn; với endpoint nhạy cảm như đăng nhập hay gửi OTP, có thể chọn fail-closed hoặc dùng giới hạn cục bộ dự phòng (mỗi instance giới hạn `limit / N`, chấp nhận kém chính xác trong lúc sự cố). Đặt timeout ngắn cho lệnh Redis, nếu không một Redis chậm sẽ kéo cả API chậm theo.
:::
:::en
## 7. Distributed rate limiting: why it must be atomic

With 10 instances behind a load balancer, an in-memory counter per instance is wrong: each allows 100, so the total is 1,000. You need a **central store**, and a race appears immediately if you update it as "read, compute in the app, then write".

The sequence diagram below shows what happens when two instances handle requests from a client sitting at 99/100:

1. Instance A sends `GET` and receives 99.
2. Before A writes, instance B also sends `GET` and receives 99.
3. Both compare 99 < 100 in their own code and both allow.
4. Both `SET` 100. In reality 101 requests were accepted, and the counter is wrong too.

Under load, the gap between read and write (one network round trip, from hundreds of microseconds to a few milliseconds) is enough for dozens of requests to slip in.

**The fixes:**
- **A single built-in atomic command:** `INCR` increments and returns the new value. Every decision is based on **the value `INCR` returns**, not on an earlier `GET`. Enough for a fixed window.
- **A Lua script:** Redis executes commands on a single thread and runs a whole script as one block: while it runs, no other client's command can interleave. That turns the token bucket's or sliding log's "read, compute, write" into one step. The price: a slow script blocks all of Redis, so scripts must be short and O(1) or close to it.
- **`MULTI`/`EXEC`** groups commands into a transaction, but doesn't let you use one command's result to decide the next inside the transaction. For conditional logic, Lua is more convenient.

**Clocks:** a token bucket depends on `now`. If each app server sends its own `Date.now()` and machine clocks drift, `now - ts` can go negative or balloon. It's safer to read the time with Redis's `TIME` command inside the script, so every instance shares one clock. Note: older Redis versions (before 5.0) replicated scripts by re-running the whole script on replicas by default, so a script couldn't call `TIME` and then write unless it called `redis.replicate_commands()`; since 5.0 Redis replicates script effects (the actual write commands) by default, so this no longer applies.

**Redis Cluster:** all keys a script touches must live in the same hash slot. A sliding window counter needs two keys (current and previous window), so use a hash tag such as `rl:{user42}:1030` and `rl:{user42}:1031` to put them in the same slot. Since each client is an independent key, a rate limiter scales out naturally by sharding on the key.

**When Redis is down:** decide between **fail-open** (let everything through, favoring availability) and **fail-closed** (block everything, favoring protection). For ordinary abuse limits, fail-open is usually more sensible; for sensitive endpoints like login or sending OTPs, consider fail-closed or a local fallback (each instance enforces `limit / N`, accepting lower accuracy during the incident). Put a short timeout on Redis calls, or a slow Redis will drag the whole API down with it.
:::

```mermaid
sequenceDiagram
    participant A as Instance A
    participant R as Redis
    participant B as Instance B
    Note over R: counter = 99, limit = 100
    A->>R: GET counter
    R-->>A: 99
    B->>R: GET counter
    R-->>B: 99
    Note over A,B: both check 99 < 100 and allow
    A->>R: SET counter 100
    B->>R: SET counter 100
    Note over R: 101 requests allowed, counter says 100
    Note over A,B: Fix - one INCR or one Lua script per request
```

```lua
-- token_bucket.lua: KEYS[1] = bucket key
-- ARGV: capacity, refill rate (tokens/sec), cost
local capacity = tonumber(ARGV[1])
local rate     = tonumber(ARGV[2])
local cost     = tonumber(ARGV[3])

-- Use Redis's clock so all app instances agree on "now"
local t   = redis.call('TIME')            -- { seconds, microseconds }
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)

local data   = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(data[1]) or capacity
local ts     = tonumber(data[2]) or now

-- Lazy refill based on elapsed time
tokens = math.min(capacity, tokens + math.max(0, now - ts) / 1000 * rate)

local allowed = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
end

redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
-- Expire idle buckets: time to refill completely, plus a margin
redis.call('PEXPIRE', KEYS[1], math.ceil(capacity / rate * 1000) + 1000)

-- Milliseconds until enough tokens exist (0 if allowed)
local waitMs = 0
if allowed == 0 then
  waitMs = math.ceil((cost - tokens) / rate * 1000)
end
-- Return tokens as a string: Lua numbers are truncated to integers in replies
return { allowed, tostring(tokens), waitMs }
```

```ts
import Redis from 'ioredis'
import { readFileSync } from 'node:fs'
import type { Request, Response, NextFunction } from 'express'

const redis = new Redis(process.env.REDIS_URL!, { commandTimeout: 50 })
redis.defineCommand('tokenBucket', {
  numberOfKeys: 1,
  lua: readFileSync('./token_bucket.lua', 'utf8'),
})

export function rateLimit(capacity: number, ratePerSec: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Identify the caller: API key > user id > IP (IP is the weakest signal)
    const id = req.header('x-api-key') ?? req.user?.id ?? req.ip
    try {
      const [allowed, left, waitMs] = await (redis as any).tokenBucket(
        `rl:${id}`, capacity, ratePerSec, 1,
      )
      res.setHeader('RateLimit-Limit', capacity)
      res.setHeader('RateLimit-Remaining', Math.floor(Number(left)))
      if (!allowed) {
        res.setHeader('Retry-After', Math.ceil(Number(waitMs) / 1000))
        return res.status(429).json({ error: 'rate_limited' })
      }
      next()
    } catch {
      next() // fail-open: a Redis outage should not take the API down
    }
  }
}
```

:::vi
Hai chi tiết trong script đáng chú ý. Thứ nhất, `math.max(0, now - ts)` phòng trường hợp thời gian bị lùi. Thứ hai, Redis chuyển số Lua thành **integer** khi trả về cho client (phần thập phân bị cắt), nên số token lẻ như 0,5 phải trả về dạng chuỗi nếu bạn cần giá trị chính xác. `waitMs` cho phép tính `Retry-After` thật thay vì đoán: thiếu `cost - tokens` token, mỗi token cần `1/rate` giây.

Về response: dùng status **429 Too Many Requests** kèm header `Retry-After` (số giây) để client biết khi nào thử lại. Các header `RateLimit-*` (Limit, Remaining, Reset) đang được IETF chuẩn hóa dưới dạng draft; nhiều API vẫn dùng biến thể cũ `X-RateLimit-*`. Điều quan trọng là nhất quán và có tài liệu.
:::
:::en
Two details in the script are worth noting. First, `math.max(0, now - ts)` guards against time going backwards. Second, Redis converts Lua numbers to **integers** when replying to the client (the fraction is truncated), so a fractional token count like 0.5 must be returned as a string if you need the exact value. `waitMs` lets you compute a real `Retry-After` instead of guessing: you're short `cost - tokens` tokens, and each token takes `1/rate` seconds.

On the response side: return **429 Too Many Requests** with a `Retry-After` header (in seconds) so the client knows when to retry. The `RateLimit-*` headers (Limit, Remaining, Reset) are being standardized as an IETF draft; many APIs still use the older `X-RateLimit-*` variants. What matters is being consistent and documenting it.
:::

:::vi
## 8. Idempotency: an toàn khi retry

Một thao tác là **idempotent** nếu thực hiện nhiều lần cho cùng kết quả như một lần. Theo ngữ nghĩa HTTP, `GET`, `PUT`, `DELETE` là idempotent; `POST` và `PATCH` thì không đảm bảo (xem [HTTP cơ bản](#/backend/fresher/http-basics)). Nhưng nghiệp vụ quan trọng nhất (tạo đơn, thanh toán, chuyển tiền) lại thường là `POST`.

Vì sao client không thể tự giải quyết? Khi một request timeout, client rơi vào một trong ba tình huống mà **nó không phân biệt được**: request chưa tới server; server đã xử lý xong nhưng response bị mất; server đang xử lý dở. Chỉ server mới biết sự thật, nên server phải có cách nhận ra "đây là lần thử lại của thao tác cũ".

Giải pháp chuẩn là **Idempotency-Key**: client sinh một ID duy nhất (UUID) cho mỗi **thao tác logic** (mỗi lần người dùng bấm "Thanh toán"), gửi kèm header và **giữ nguyên key đó khi retry**. Key do client sinh vì chỉ client biết hai request là "cùng một ý định". Server dùng key như một máy trạng thái:

1. Request đến với key `K`. Server thử **giành** key bằng một thao tác atomic: `INSERT` vào bảng có unique constraint, hoặc `SET K processing NX EX 86400` trong Redis. Chỉ một request thắng, dù hai request đến cùng micro giây.
2. Nếu giành được: chạy nghiệp vụ, lưu response (status + body) vào key, chuyển trạng thái sang `done`, trả về.
3. Nếu key đã tồn tại và **đã hoàn tất**: trả lại đúng response đã lưu, không xử lý lại. Client nhận cùng `201` và cùng payment ID như lần đầu.
4. Nếu key đã tồn tại nhưng **đang xử lý** (request đầu chưa xong): trả `409 Conflict` để client đợi rồi thử lại.
5. Nếu cùng key nhưng **body khác**: đó là lỗi của client (dùng lại key cho thao tác khác), trả `422` hoặc `409`. Muốn phát hiện thì lưu hash của request body kèm key.
6. Nếu nghiệp vụ thất bại theo cách **có thể thử lại** (ví dụ lỗi tạm thời trước khi có thay đổi nào): xóa key hoặc đánh dấu `failed` để lần retry được chạy lại. Nếu thất bại theo cách **cuối cùng** (thẻ bị từ chối): lưu response lỗi đó để retry nhận cùng kết quả.

Key nên có thời hạn (ví dụ 24 giờ) để bảng không phình mãi; quá hạn đó thì retry được coi là thao tác mới. Stripe là ví dụ nổi tiếng áp dụng mô hình này cho API thanh toán.
:::
:::en
## 8. Idempotency: making retries safe

An operation is **idempotent** if performing it many times has the same effect as once. By HTTP semantics, `GET`, `PUT`, `DELETE` are idempotent; `POST` and `PATCH` aren't guaranteed to be (see [HTTP basics](#/backend/fresher/http-basics)). Yet the most important business operations (create order, pay, transfer money) are usually `POST`.

Why can't the client solve this alone? When a request times out, the client is in one of three situations it **cannot tell apart**: the request never reached the server; the server finished but the response was lost; the server is still working on it. Only the server knows the truth, so the server needs a way to recognize "this is a retry of an earlier operation".

The standard solution is an **Idempotency-Key**: the client generates a unique ID (a UUID) per **logical operation** (each time the user presses "Pay"), sends it in a header and **reuses the same key on retry**. The client generates it because only the client knows two requests are "the same intent". The server treats the key as a state machine:

1. A request arrives with key `K`. The server tries to **claim** the key atomically: an `INSERT` into a table with a unique constraint, or `SET K processing NX EX 86400` in Redis. Only one request wins, even if two arrive in the same microsecond.
2. If claimed: run the business logic, store the response (status + body) under the key, move it to `done`, return it.
3. If the key exists and is **completed**: return the stored response without reprocessing. The client gets the same `201` and the same payment ID as the first time.
4. If the key exists but is **in progress** (the first request hasn't finished): return `409 Conflict` so the client waits and retries.
5. If the key is the same but the **body differs**: that's a client bug (reusing a key for a different operation); return `422` or `409`. To detect it, store a hash of the request body with the key.
6. If the work fails in a **retryable** way (say, a transient error before anything changed): delete the key or mark it `failed` so a retry runs again. If it fails **definitively** (card declined): store that error response so retries get the same result.

Keys should expire (e.g. after 24 hours) so the table doesn't grow forever; after that, a retry counts as a new operation. Stripe is the well-known example of this model for payment APIs.
:::

```mermaid
stateDiagram-v2
    [*] --> Processing: first request claims key
    Processing --> Done: work committed, response stored
    Processing --> Failed: retryable error, nothing changed
    Failed --> Processing: retry claims key again
    Done --> Done: duplicate gets stored response
    Processing --> Processing: duplicate gets 409
    Done --> [*]: TTL expires
```

:::vi
## 9. Bên trong: hai request trùng chạy đồng thời

Trường hợp khó nhất không phải retry sau 5 giây, mà là hai request cùng key đến **cùng lúc** (người dùng bấm hai lần, hoặc client retry quá sớm khi request đầu còn đang chạy). Sơ đồ tuần tự bên dưới theo dõi cách PostgreSQL xử lý khi cả hai cùng `INSERT` một unique key:

1. Request 1 mở transaction, `INSERT` key K. Index unique ghi nhận một bản ghi **chưa commit** cho K.
2. Request 2 mở transaction, `INSERT` cùng K. PostgreSQL thấy có bản ghi chưa commit trùng key nên **không** báo lỗi ngay, mà **chờ** transaction 1 kết thúc, vì nó chưa biết transaction 1 sẽ commit hay rollback.
3. Request 1 tạo payment, cập nhật key sang `done` kèm response, rồi `COMMIT`.
4. Request 2 được đánh thức. Vì transaction 1 đã commit, insert của nó xung đột; với `ON CONFLICT DO NOTHING`, nó nhận 0 dòng.
5. Request 2 đọc lại bản ghi key, thấy `done` và response đã lưu, trả đúng response đó.

Nếu ở bước 3 transaction 1 rollback, thì ở bước 4 insert của request 2 thành công và nó xử lý như request đầu tiên. Đây là hành vi đúng: thao tác chưa từng xảy ra.

**Lưu ý về snapshot:** ở mức READ COMMITTED (mặc định của PostgreSQL), mỗi câu lệnh lấy snapshot mới, nên câu `SELECT` ở bước 5 thấy được dòng vừa commit. Ở REPEATABLE READ trở lên, request 2 sẽ nhận lỗi serialization thay vì đi tiếp, và phải retry cả transaction. Xem [Isolation level](#/backend/middle/isolation-levels).

**Vì sao key và nghiệp vụ phải cùng transaction?** Nếu xử lý xong nghiệp vụ rồi mới ghi key ở một bước riêng mà server crash ở giữa, retry không tìm thấy key và xử lý lại. Ngược lại, nếu ghi key `done` trước rồi mới làm nghiệp vụ mà crash, retry nhận response "thành công" cho một việc chưa xảy ra. Gộp chung một transaction thì hai thứ cùng tồn tại hoặc cùng không tồn tại.

**Khi nghiệp vụ gọi hệ thống ngoài** (cổng thanh toán), bạn không thể bọc nó trong transaction của mình, và cũng không nên giữ transaction database mở trong lúc chờ HTTP vài giây (giữ lock và connection). Mô hình hai bước:

1. Transaction ngắn: insert key với trạng thái `processing`, commit.
2. Gọi cổng thanh toán, **truyền tiếp một idempotency key** (thường suy ra từ key gốc) để chính họ khử trùng nếu bạn phải gọi lại.
3. Transaction ngắn: lưu kết quả, chuyển key sang `done`.
4. Request trùng thấy `processing` thì nhận `409`. Nếu server crash sau bước 1, một job dọn dẹp tìm các key `processing` quá lâu và đối soát với cổng thanh toán (gọi lại với cùng key là an toàn nhờ bước 2).
:::
:::en
## 9. Underneath: two duplicate requests running concurrently

The hardest case isn't a retry 5 seconds later; it's two requests with the same key arriving **at the same time** (a double click, or a client retrying too early while the first request is still running). The sequence diagram below traces how PostgreSQL handles both inserting the same unique key:

1. Request 1 opens a transaction and `INSERT`s key K. The unique index records an **uncommitted** entry for K.
2. Request 2 opens a transaction and `INSERT`s the same K. PostgreSQL sees an uncommitted entry with the same key, so it does **not** fail immediately; it **waits** for transaction 1 to finish, because it can't yet know whether transaction 1 will commit or roll back.
3. Request 1 creates the payment, updates the key to `done` with the response, and `COMMIT`s.
4. Request 2 wakes up. Since transaction 1 committed, its insert conflicts; with `ON CONFLICT DO NOTHING`, it gets 0 rows.
5. Request 2 re-reads the key row, finds `done` and the stored response, and returns exactly that.

If transaction 1 rolls back at step 3, request 2's insert succeeds at step 4 and it proceeds as the first request. That's correct: the operation never happened.

**A note on snapshots:** at READ COMMITTED (PostgreSQL's default), each statement takes a new snapshot, so the `SELECT` at step 5 sees the freshly committed row. At REPEATABLE READ or above, request 2 gets a serialization error instead and must retry the whole transaction. See [Isolation levels](#/backend/middle/isolation-levels).

**Why must the key and the business change share a transaction?** If you finish the work and record the key in a separate step, a crash in between means the retry finds no key and processes again. Conversely, if you write the key as `done` first and crash before the work, the retry gets a "success" response for something that never happened. In one transaction, both exist or neither does.

**When the work calls an external system** (a payment gateway), you can't wrap it in your transaction, and you shouldn't hold a database transaction open while waiting seconds on HTTP (it holds locks and a connection). The two-step pattern:

1. Short transaction: insert the key as `processing`, commit.
2. Call the gateway, **passing on an idempotency key** (usually derived from the original) so they deduplicate if you have to call again.
3. Short transaction: store the result, move the key to `done`.
4. Duplicates that find `processing` get `409`. If the server crashes after step 1, a cleanup job finds keys stuck in `processing` and reconciles with the gateway (calling again with the same key is safe thanks to step 2).
:::

```mermaid
sequenceDiagram
    participant R1 as Request 1
    participant DB as PostgreSQL
    participant R2 as Request 2
    R1->>DB: BEGIN, INSERT key K
    DB-->>R1: 1 row (uncommitted)
    R2->>DB: BEGIN, INSERT key K ON CONFLICT DO NOTHING
    Note over DB,R2: R2 waits for R1 to commit or roll back
    R1->>DB: INSERT payment, UPDATE key K to done
    R1->>DB: COMMIT
    DB-->>R2: 0 rows (conflict after R1 committed)
    R2->>DB: SELECT key K
    DB-->>R2: status done with stored 201 response
    Note over R1,R2: both clients receive the same payment id
```

```sql
CREATE TABLE idempotency_keys (
  key           TEXT        NOT NULL,
  user_id       BIGINT      NOT NULL,
  request_hash  TEXT        NOT NULL,
  status        TEXT        NOT NULL DEFAULT 'processing', -- processing | done
  response_code INT,
  response_body JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)  -- scope keys per user so clients can't collide
);

-- Periodic cleanup of expired keys
DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours';
```

```ts
async function createPayment(req: Request, res: Response) {
  const key = req.header('Idempotency-Key')
  if (!key) return res.status(400).json({ error: 'missing_idempotency_key' })
  const hash = sha256(JSON.stringify(req.body))

  const result = await db.transaction(async (tx) => {
    // Claim the key; ON CONFLICT DO NOTHING tells us whether we won
    const claimed = await tx.query(
      `INSERT INTO idempotency_keys (key, user_id, request_hash)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING key`,
      [key, req.user.id, hash],
    )
    if (claimed.rowCount === 0) {
      // A concurrent request holding the same key blocks on the unique index until
      // that transaction commits, so by now the row is visible and final
      // (under READ COMMITTED).
      const { rows: [row] } = await tx.query(
        `SELECT * FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
        [req.user.id, key],
      )
      if (row.request_hash !== hash) return { code: 422, body: { error: 'key_reused' } }
      return { code: row.response_code, body: row.response_body }
    }

    const payment = await tx.query(
      `INSERT INTO payments (user_id, amount) VALUES ($1, $2) RETURNING id, amount`,
      [req.user.id, req.body.amount],
    )
    const body = payment.rows[0]
    await tx.query(
      `UPDATE idempotency_keys SET status = 'done', response_code = 201, response_body = $3
       WHERE user_id = $1 AND key = $2`,
      [req.user.id, key, body],
    )
    return { code: 201, body }
  })
  res.status(result.code).json(result.body)
}
```

:::vi
Ngoài Idempotency-Key, còn có các kỹ thuật **idempotency tự nhiên** không cần bảng riêng:

- **Unique constraint trên mã nghiệp vụ:** client gửi `order_code`; insert lần hai vi phạm unique và bạn trả lại đơn đã có.
- **Chuyển trạng thái có điều kiện:** `UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending'`. Lần hai cập nhật 0 dòng vì trạng thái không còn là `pending`. Đây cũng là một dạng optimistic check, xem [Concurrency control](#/backend/middle/concurrency-control).
- **Ghi giá trị tuyệt đối thay vì tương đối:** `SET balance = 500` lặp lại vô hại, `SET balance = balance - 100` thì không.
- **Consumer của [message queue](#/backend/middle/message-queue):** hầu hết queue chỉ đảm bảo **at-least-once**, nên consumer lưu ID message đã xử lý (cùng transaction với thay đổi) và bỏ qua message trùng.
:::
:::en
Besides an Idempotency-Key, there are **natural idempotency** techniques that need no extra table:

- **A unique constraint on a business identifier:** the client sends an `order_code`; a second insert violates the unique constraint and you return the existing order.
- **Conditional state transitions:** `UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending'`. The second attempt updates 0 rows because the status is no longer `pending`. It's also a form of optimistic check, see [Concurrency control](#/backend/middle/concurrency-control).
- **Absolute instead of relative writes:** repeating `SET balance = 500` is harmless; repeating `SET balance = balance - 100` is not.
- **[Message queue](#/backend/middle/message-queue) consumers:** most queues only guarantee **at-least-once** delivery, so consumers record processed message IDs (in the same transaction as the change) and skip duplicates.
:::

:::vi
## 10. Thực tế triển khai

- **Chọn khóa giới hạn đúng:** theo API key hoặc user ID là chính xác nhất. Theo IP thì yếu: nhiều người dùng sau cùng một NAT (văn phòng, mạng di động) bị chặn oan, còn kẻ tấn công thì đổi IP dễ dàng. Sau proxy/load balancer phải lấy IP từ `X-Forwarded-For` một cách an toàn: header này do client tự gửi được, nên chỉ tin phần do proxy của mình thêm vào (trong Express là cấu hình `trust proxy` đúng số hop).
- **Giới hạn nhiều tầng:** theo giây để chống burst, theo ngày để kiểm soát quota; giới hạn riêng cho endpoint đắt (export, search) và endpoint nhạy cảm (login: giới hạn theo cả tài khoản lẫn IP để chống brute-force và credential stuffing).
- **Cost-based limiting:** không phải request nào cũng tốn như nhau. Token bucket hỗ trợ tự nhiên bằng tham số `cost`: một query GraphQL phức tạp hoặc một lần export có thể tốn 10 token.
- **Phân biệt plan:** khách hàng trả phí có hạn mức cao hơn. Lưu cấu hình hạn mức ở một nơi, không hard-code.
- **Client phải retry đúng cách:** exponential backoff kèm jitter, tôn trọng `Retry-After`, và chỉ retry thao tác idempotent hoặc có Idempotency-Key. Không có jitter, hàng nghìn client bị 429 cùng lúc sẽ retry cùng lúc và tạo một đợt sóng mới. Xem thêm [Resilience](#/backend/senior/resilience).
- **Load shedding khác rate limiting:** rate limit là công bằng theo client; load shedding là khi toàn hệ thống quá tải thì chủ động từ chối bớt request (ưu tiên request quan trọng) để không sập hẳn.
:::
:::en
## 10. In practice

- **Pick the right limit key:** API key or user ID is most accurate. IP is weak: many users behind one NAT (offices, mobile carriers) get blocked unfairly, while attackers rotate IPs easily. Behind a proxy/load balancer, read the IP from `X-Forwarded-For` safely: clients can send this header themselves, so trust only the entries your own proxy adds (in Express, configure `trust proxy` with the right number of hops).
- **Layered limits:** per-second to stop bursts, per-day to enforce quotas; separate limits for expensive endpoints (export, search) and sensitive ones (login: limit by both account and IP against brute-force and credential stuffing).
- **Cost-based limiting:** not every request costs the same. A token bucket supports this naturally through the `cost` parameter: a complex GraphQL query or an export might cost 10 tokens.
- **Per plan:** paying customers get higher quotas. Keep quota config in one place, not hard-coded.
- **Clients must retry properly:** exponential backoff with jitter, honor `Retry-After`, and only retry idempotent operations or ones with an Idempotency-Key. Without jitter, thousands of clients that got a 429 at the same moment retry at the same moment and create a new wave. See [Resilience](#/backend/senior/resilience).
- **Load shedding isn't rate limiting:** rate limiting is fairness per client; load shedding is when the whole system is overloaded and deliberately rejects some requests (keeping the important ones) to avoid collapsing.
:::

:::vi
## 11. Lỗi hay gặp

- Đọc counter rồi so sánh rồi ghi bằng ba lệnh riêng: race condition, vượt giới hạn dưới tải cao.
- `INCR` rồi `EXPIRE` bằng hai lệnh riêng: nếu crash giữa chừng, key không bao giờ hết hạn và client bị chặn vĩnh viễn. Dùng Lua script, `MULTI`, hoặc `SET key 0 EX 60 NX` trước rồi mới `INCR`.
- Dùng timestamp làm member của ZSET trong sliding log: các request cùng mili giây gộp thành một.
- Counter giữ trong bộ nhớ từng instance khi đã scale ngang.
- Mỗi app server tự gửi `Date.now()` vào token bucket dùng chung: đồng hồ lệch làm token tính sai.
- Server tự sinh idempotency key: vô nghĩa, vì retry của client sẽ tạo key mới. Key phải do **client** sinh và giữ khi retry.
- Lưu key sau khi xử lý xong, không cùng transaction: crash ở giữa là xử lý trùng.
- Chỉ dựa vào "nút bấm bị disable trên frontend" để chống double submit. Mạng retry, người dùng mở hai tab, mobile app retry tự động: phía server vẫn phải idempotent.
:::
:::en
## 11. Common mistakes

- Reading the counter, comparing, then writing in three separate commands: a race that exceeds the limit under load.
- `INCR` then `EXPIRE` as two commands: a crash in between leaves a key that never expires, blocking the client forever. Use a Lua script, `MULTI`, or `SET key 0 EX 60 NX` first and then `INCR`.
- Using the timestamp as the ZSET member in a sliding log: requests in the same millisecond collapse into one.
- In-memory counters per instance after scaling horizontally.
- Each app server passing its own `Date.now()` into a shared token bucket: clock drift miscomputes tokens.
- Generating the idempotency key on the server: pointless, since the client's retry creates a new key. The **client** must generate it and keep it across retries.
- Saving the key after the work, outside the transaction: a crash in between means duplicate processing.
- Relying on "the button is disabled in the frontend" to prevent double submits. Networks retry, users open two tabs, mobile apps retry automatically: the server must still be idempotent.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. So sánh fixed window, sliding window counter và token bucket. Khi nào chọn cái nào? / Compare fixed window, sliding window counter and token bucket. When would you choose each?</summary>

:::vi
Fixed window chỉ cần một counter và một `INCR`, rất rẻ, nhưng giới hạn theo cửa sổ lịch nên trong 60 giây bất kỳ có thể cho qua tới gấp đôi limit (dồn cuối cửa sổ này và đầu cửa sổ sau). Sliding window counter giữ hai counter và ước lượng `current + previous × phần chồng lấn`, xóa lỗ hổng ranh giới với sai số nhỏ nếu traffic đều. Token bucket lưu số token và thời điểm cập nhật, nạp lười khi có request; nó tách hai tham số: `rate` là tốc độ trung bình, `capacity` là burst tối đa, nên trong khoảng `T` bất kỳ không vượt quá `capacity + rate × T`. Tôi chọn fixed window cho quota thô như "10.000 request mỗi ngày". Với API công khai cần cho phép burst ngắn của client thật, tôi chọn token bucket; khi muốn ngữ nghĩa "N request mỗi phút" dễ giải thích cho khách hàng, sliding window counter.
:::
:::en
Fixed window needs one counter and one `INCR`, very cheap, but it limits per calendar window, so any 60 seconds can admit up to double the limit (a burst at the end of one window and the start of the next). Sliding window counter keeps two counters and estimates `current + previous × overlap fraction`, removing the boundary hole with small error if traffic is even. Token bucket stores tokens and last update time and refills lazily per request; it separates two parameters: `rate` is the average rate, `capacity` the maximum burst, so any interval `T` admits at most `capacity + rate × T`. I'd use fixed window for coarse quotas like "10,000 requests per day". For public APIs that should tolerate short bursts from real clients, token bucket; when I want "N requests per minute" semantics that are easy to explain to customers, sliding window counter.
:::

</details>

<details>
<summary>Q2. Thiết kế rate limiter cho API chạy trên 20 instance. / Design a rate limiter for an API running on 20 instances.</summary>

:::vi
Tôi dùng Redis làm store tập trung, thuật toán token bucket viết bằng Lua script để đọc, tính và ghi trong một bước atomic (Redis chạy script như một khối, không lệnh nào xen vào), key theo API key hoặc user ID, có TTL bằng thời gian nạp đầy xô để dọn bucket không dùng. Thời gian lấy từ lệnh `TIME` của Redis để tránh lệch đồng hồ giữa các instance. Trả 429 kèm `Retry-After` tính từ số token còn thiếu chia cho rate. Lệnh Redis có timeout ngắn; nếu Redis lỗi thì fail-open cho endpoint thường, có giới hạn cục bộ dự phòng cho endpoint nhạy cảm. Nếu Redis thành nút cổ chai, shard theo key bằng Redis Cluster vì mỗi client là một key độc lập. Trước đó còn một lớp giới hạn thô theo IP ở API gateway hoặc WAF.
:::
:::en
I'd use Redis as a central store, a token bucket in a Lua script so read-compute-write is one atomic step (Redis runs a script as one block, nothing interleaves), keyed by API key or user ID, with a TTL equal to the full refill time to clean up idle buckets. Time comes from Redis's `TIME` command to avoid clock skew between instances. Return 429 with a `Retry-After` computed from the missing tokens divided by the rate. Redis calls get a short timeout; if Redis fails, fail open for ordinary endpoints, with a local fallback limit for sensitive ones. If Redis becomes a bottleneck, shard by key with Redis Cluster, since each client is an independent key. In front of that, a coarse per-IP limit at the API gateway or WAF.
:::

</details>

<details>
<summary>Q3. Client gọi POST /payments bị timeout. Làm sao để retry không trừ tiền hai lần? / A client's POST /payments times out. How do you make retrying not charge twice?</summary>

:::vi
Dùng Idempotency-Key. Client sinh UUID cho thao tác thanh toán và gửi lại đúng key đó mỗi lần retry. Server có bảng idempotency với unique constraint trên (user, key). Request đầu giành key bằng `INSERT ... ON CONFLICT DO NOTHING`, xử lý, rồi lưu response trong cùng transaction với bản ghi thanh toán, để key và thay đổi cùng tồn tại hoặc cùng không. Nếu hai request trùng đến cùng lúc, PostgreSQL bắt request sau chờ request đầu commit rồi mới báo conflict, nên nó đọc được response cuối cùng. Request trùng thấy key đã xong thì trả lại response cũ; nếu đang xử lý thì trả 409; nếu body khác thì báo lỗi. Khi gọi cổng thanh toán bên ngoài, tôi tách thành hai transaction ngắn và truyền tiếp key cho họ vì không thể đưa họ vào transaction của mình. Key hết hạn sau khoảng 24 giờ.
:::
:::en
Use an Idempotency-Key. The client generates a UUID for the payment and resends the same key on each retry. The server has an idempotency table with a unique constraint on (user, key). The first request claims the key with `INSERT ... ON CONFLICT DO NOTHING`, does the work, and stores the response in the same transaction as the payment record, so the key and the change exist together or not at all. If two duplicates arrive at once, PostgreSQL makes the second wait for the first to commit before reporting the conflict, so it reads the final response. A duplicate that finds a completed key gets the stored response; in progress, 409; a different body, an error. When calling an external payment gateway, I split the work into two short transactions and pass the key on, because I can't put them in my transaction. Keys expire after about 24 hours.
:::

</details>

<details>
<summary>Q4. PUT có idempotent không nếu nó tăng một counter? Idempotent khác "an toàn" (safe) thế nào? / Is a PUT idempotent if it increments a counter? How does idempotent differ from safe?</summary>

:::vi
Theo ngữ nghĩa HTTP, PUT phải idempotent vì nó **thay thế** tài nguyên bằng trạng thái được gửi lên: gửi `{"quantity": 5}` hai lần vẫn là 5. Nếu implementation của PUT lại tăng counter thì đó là thiết kế sai, vi phạm hợp đồng của method và sẽ gây lỗi khi proxy hoặc client tự retry. "Safe" nghĩa là không thay đổi trạng thái server (GET, HEAD); "idempotent" nghĩa là có thể thay đổi nhưng lặp lại không thay đổi thêm (PUT, DELETE). Mọi method safe đều idempotent, nhưng ngược lại thì không. Lưu ý idempotent nói về trạng thái server, không về response: DELETE lần hai có thể trả 404 mà vẫn idempotent.
:::
:::en
By HTTP semantics PUT must be idempotent because it **replaces** the resource with the sent state: sending `{"quantity": 5}` twice still gives 5. If a PUT implementation increments a counter, that's a design error that breaks the method's contract and will cause bugs when proxies or clients retry automatically. "Safe" means it doesn't change server state (GET, HEAD); "idempotent" means it may change state but repeating it changes nothing further (PUT, DELETE). Every safe method is idempotent, but not the other way around. Note that idempotency is about server state, not the response: a second DELETE may return 404 and still be idempotent.
:::

</details>

<details>
<summary>Q5. Đoạn code này có vấn đề gì? / What's wrong with this code?</summary>

```ts
const count = Number(await redis.get(key)) || 0
if (count >= 100) return res.status(429).end()
await redis.incr(key)
await redis.expire(key, 60)
```

:::vi
Có hai lỗi. Thứ nhất, race condition: `GET` rồi `INCR` là hai bước, dưới tải cao nhiều request cùng đọc 99 và cùng được cho qua. Sửa bằng cách `INCR` trước rồi so sánh giá trị trả về, vì `INCR` atomic. Thứ hai, `EXPIRE` bị gọi mỗi request nên cửa sổ bị kéo dài mãi, client gửi đều đặn sẽ không bao giờ được reset; và nếu crash giữa `INCR` và `EXPIRE` thì key tồn tại vĩnh viễn. Nên chỉ đặt TTL khi `INCR` trả về 1, và tốt nhất gói cả logic trong một Lua script.
:::
:::en
Two bugs. First, a race: `GET` then `INCR` are two steps, so under load many requests read 99 and all pass. Fix it by doing `INCR` first and comparing its return value, since `INCR` is atomic. Second, `EXPIRE` runs on every request, so the window keeps extending and a steadily sending client never resets; and a crash between `INCR` and `EXPIRE` leaves the key forever. Set the TTL only when `INCR` returns 1, and ideally wrap the whole logic in a Lua script.
:::

</details>

<details>
<summary>Q6. Token bucket capacity 10, rate 2 token/giây. Client gửi 10 request lúc t=0, rồi 3 request lúc t=1. Bao nhiêu request được qua? / A token bucket has capacity 10 and rate 2 tokens/second. A client sends 10 requests at t=0, then 3 at t=1. How many pass?</summary>

:::vi
Lúc t=0 xô mới nên đầy 10 token: cả 10 request qua, còn 0. Lúc t=1, nạp lười `min(10, 0 + 1 × 2) = 2` token: 2 request đầu qua, request thứ ba bị 429. Tổng cộng 12 request qua. `Retry-After` cho request bị từ chối là khoảng 0,5 giây (thiếu 1 token, mỗi token cần 1/2 giây), làm tròn lên thành 1 giây vì header tính bằng giây nguyên. Kết quả đúng với giới hạn `capacity + rate × T = 10 + 2 × 1 = 12`.
:::
:::en
At t=0 the bucket is new, so it's full with 10 tokens: all 10 requests pass, leaving 0. At t=1, lazy refill gives `min(10, 0 + 1 × 2) = 2` tokens: the first 2 requests pass, the third gets a 429. 12 requests pass in total. The `Retry-After` for the rejected one is about 0.5 seconds (1 token short, each token takes 1/2 second), rounded up to 1 second because the header uses whole seconds. This matches the bound `capacity + rate × T = 10 + 2 × 1 = 12`.
:::

</details>

:::vi
## 13. Tóm tắt

- Rate limiting bảo vệ tài nguyên và sự công bằng; idempotency bảo vệ tính đúng đắn của dữ liệu khi retry. Cả hai là trạng thái dùng chung, nên kẻ thù chung là race condition.
- Fixed window cho qua tới 2× limit ở ranh giới; sliding window log chính xác nhưng tốn bộ nhớ; sliding window counter xấp xỉ bằng hai counter có trọng số.
- Token bucket lưu hai giá trị, nạp lười, tách `rate` (trung bình) với `capacity` (burst): khoảng `T` bất kỳ không vượt `capacity + rate × T`.
- Trong hệ thống phân tán, cập nhật trạng thái bằng một thao tác atomic (`INCR` hoặc Lua script), dùng đồng hồ của Redis, và quyết định rõ fail-open hay fail-closed.
- Trả 429 kèm `Retry-After`; giới hạn theo API key/user tốt hơn theo IP.
- Idempotency-Key do client sinh, giữ nguyên khi retry; server giành key bằng unique constraint, lưu response và trả lại cho request trùng.
- Lưu key cùng transaction với thay đổi nghiệp vụ; với hệ thống ngoài, dùng hai transaction ngắn và truyền key tiếp.
:::
:::en
## 13. Summary

- Rate limiting protects resources and fairness; idempotency protects data correctness under retries. Both are shared state, so their common enemy is the race condition.
- Fixed window admits up to 2× the limit at boundaries; sliding window log is exact but memory-hungry; sliding window counter approximates with two weighted counters.
- Token bucket stores two values, refills lazily, and separates `rate` (average) from `capacity` (burst): any interval `T` admits at most `capacity + rate × T`.
- In a distributed system, update state with one atomic operation (`INCR` or a Lua script), use Redis's clock, and decide explicitly between fail-open and fail-closed.
- Return 429 with `Retry-After`; limit by API key/user rather than IP.
- The client generates the Idempotency-Key and keeps it across retries; the server claims it with a unique constraint, stores the response and replays it for duplicates.
- Record the key in the same transaction as the business change; for external systems, use two short transactions and pass the key on.
:::
