---
title_vi: "Resilience: retry, circuit breaker, timeout"
title_en: "Resilience: retries, circuit breakers, timeouts"
summary_vi: Trong hệ phân tán, lỗi là chuyện bình thường; câu hỏi là một phụ thuộc chậm có kéo sập cả hệ thống hay không. Bài này mổ xẻ cơ chế cạn tài nguyên theo định luật Little, timeout và deadline từng tầng, retry với backoff và jitter (kèm timeline retry storm), máy trạng thái của circuit breaker, bulkhead, load shedding, cách xếp các lớp bảo vệ với nhau, và những cách chính các cơ chế này gây ra sự cố.
summary_en: In distributed systems failure is normal; the question is whether one slow dependency takes the whole system down. This article takes apart how resources run out (Little's law), timeouts and per-layer deadlines, retries with backoff and jitter (including a retry storm timeline), the circuit breaker state machine, bulkheads, load shedding, how to stack these protections, and the ways they themselves cause outages.
tags: resilience, circuit-breaker, retry, timeout, distributed-systems, interview
---

:::vi
## 1. Vấn đề: lỗi lan truyền (cascading failure)

Payment service bình thường trả lời trong 50ms. Một hôm database của nó chậm, mỗi request mất 30 giây. Order service gọi Payment **không có timeout**: mỗi request tới Order giữ một connection và một slot xử lý trong 30 giây. Với 200 request/giây, sau vài giây Order đã có hàng nghìn request treo, cạn connection pool, cạn bộ nhớ, và bắt đầu chết, kể cả các endpoint không liên quan gì tới thanh toán. API gateway gọi Order cũng treo theo. Một database chậm làm sập cả hệ thống.

Đó là **cascading failure**. Điều đáng chú ý: một phụ thuộc **chậm** nguy hiểm hơn một phụ thuộc **chết hẳn**. Service chết trả lỗi ngay (connection refused), người gọi giải phóng tài nguyên trong vài mili giây. Service chậm thì giữ tài nguyên của người gọi suốt thời gian chờ.

Mục tiêu của resilience không phải là "không bao giờ lỗi" mà là:
- **Cô lập lỗi**: một phần hỏng không kéo phần khác.
- **Thất bại nhanh** thay vì treo.
- **Suy giảm có kiểm soát** (graceful degradation): mất tính năng phụ, giữ tính năng chính.
- **Tự phục hồi** khi phụ thuộc khỏe lại, không cần người can thiệp.

Phần còn lại của bài giải thích *vì sao* tài nguyên cạn nhanh như vậy, rồi lần lượt từng cơ chế chặn đứng quá trình đó: timeout, retry đúng cách, circuit breaker, bulkhead và load shedding.
:::
:::en
## 1. The problem: cascading failure

Payment service normally answers in 50ms. One day its database slows down and each request takes 30 seconds. Order service calls Payment **with no timeout**: every request to Order holds a connection and a worker slot for 30 seconds. At 200 requests/s, within seconds Order has thousands of hung requests, exhausts its connection pool and memory, and starts dying, including endpoints that have nothing to do with payments. The API gateway calling Order hangs too. One slow database takes down the whole system.

That's a **cascading failure**. Note: a **slow** dependency is more dangerous than a **dead** one. A dead service fails immediately (connection refused), and the caller frees its resources within milliseconds. A slow one holds the caller's resources for the whole wait.

The goal of resilience isn't "never fail" but:
- **Isolate failures**: one broken part doesn't drag others down.
- **Fail fast** instead of hanging.
- **Degrade gracefully**: lose secondary features, keep the core.
- **Self-heal** when the dependency recovers, without human intervention.

The rest of the article explains *why* resources run out so quickly, then each mechanism that stops the process: timeouts, correct retries, circuit breakers, bulkheads and load shedding.
:::

:::vi
## 2. Cơ chế cạn tài nguyên: định luật Little

**Định luật Little** (Little's law): số request đang xử lý đồng thời `L` = throughput `λ` × thời gian mỗi request nằm trong hệ thống `W`. Định luật này không phụ thuộc vào phân phối của traffic, nên dùng được để ước lượng nhanh bất kỳ pool nào.

Áp dụng cho Order service, giả định nó có 200 worker (thread hoặc slot trong connection pool tới Payment):

| Độ trễ Payment | Throughput | Request đồng thời cần (λ × W) | So với 200 slot |
|---|---|---|---|
| 50ms | 200/s | 10 | dư thừa |
| 500ms | 200/s | 100 | vẫn ổn |
| 1s | 200/s | 200 | chạm trần |
| 5s | 200/s | 1.000 | thiếu 800 slot |
| 30s | 200/s | 6.000 | sập |

Diễn biến từng bước khi Payment chậm lên 30 giây:

1. Mọi slot dần bị chiếm bởi các request đang chờ Payment. Slot không được trả về vì không có timeout.
2. Khi hết slot, request mới **xếp hàng** chờ slot (trong pool hoặc trong accept queue của server). Thời gian xếp hàng cộng thêm vào độ trễ của *mọi* endpoint, kể cả `/products` vốn không gọi Payment.
3. Hàng đợi chiếm bộ nhớ; client phía trên (gateway) bắt đầu timeout và **retry**, làm λ tăng lên trong khi W đã rất lớn.
4. Health check của Order cũng phải xếp hàng, nên trả lời trễ. Orchestrator coi instance là chết và restart nó, khiến các instance còn lại gánh nhiều tải hơn.
5. Gateway lại có pool riêng tới Order, và chu trình lặp lại ở tầng trên.

Mấu chốt: **W là biến số mà người gọi không kiểm soát được**, trừ khi đặt giới hạn cho nó. Timeout chặn trên W. Circuit breaker đưa W về gần 0 khi biết chắc phụ thuộc đang hỏng. Bulkhead chặn trên L cho từng phụ thuộc. Load shedding chặn λ đầu vào. Sơ đồ dưới đây cho thấy mỗi cơ chế cắt chuỗi lan truyền ở đâu.
:::
:::en
## 2. How resources run out: Little's law

**Little's law**: the number of requests in flight `L` = throughput `λ` × the time each request spends in the system `W`. It holds regardless of the traffic distribution, so you can use it to size any pool quickly.

Applied to Order service, assuming it has 200 workers (threads, or slots in its connection pool to Payment):

| Payment latency | Throughput | Concurrent requests needed (λ × W) | Versus 200 slots |
|---|---|---|---|
| 50ms | 200/s | 10 | plenty |
| 500ms | 200/s | 100 | still fine |
| 1s | 200/s | 200 | at the limit |
| 5s | 200/s | 1,000 | 800 short |
| 30s | 200/s | 6,000 | down |

What happens, step by step, when Payment slows to 30 seconds:

1. Slots fill up with requests waiting on Payment. They're never returned because there's no timeout.
2. Once slots run out, new requests **queue** for a slot (in the pool or in the server's accept queue). Queueing time adds to the latency of *every* endpoint, including `/products`, which never calls Payment.
3. Queues consume memory; the client above (the gateway) starts timing out and **retrying**, raising λ while W is already huge.
4. Order's health check also waits in the queue, so it answers late. The orchestrator decides the instance is dead and restarts it, pushing more load onto the remaining instances.
5. The gateway has its own pool to Order, and the cycle repeats one layer up.

The key: **W is a variable the caller doesn't control**, unless it puts a bound on it. A timeout caps W. A circuit breaker brings W close to 0 once the dependency is known to be broken. A bulkhead caps L per dependency. Load shedding caps incoming λ. The diagram below shows where each mechanism cuts the chain.
:::

```mermaid
flowchart TD
    DB["Payment DB slows down"] --> P["Payment latency 50ms to 30s"]
    P --> O["Order workers held while waiting"]
    O --> Q["Order pool exhausted, requests queue"]
    Q --> ALL["All Order endpoints slow, health checks fail"]
    ALL --> R["Gateway times out and retries"]
    R --> G["Gateway pool exhausted, site down"]
    T["Timeout caps W"] -. cuts .-> O
    CB["Circuit breaker fails fast"] -. cuts .-> O
    BH["Bulkhead caps slots per dependency"] -. cuts .-> Q
    LS["Retry budget and load shedding cap load"] -. cuts .-> R
```

:::vi
## 3. Timeout: các loại và cách chọn

**Mọi lời gọi qua mạng phải có timeout.** Nhiều thư viện HTTP mặc định không có timeout hoặc timeout rất dài; đó là lỗi phổ biến nhất.

Một lời gọi HTTP có nhiều giai đoạn, mỗi giai đoạn có thể treo theo cách riêng:

1. **DNS lookup**: phân giải tên miền.
2. **Connect**: bắt tay TCP. Nếu host không tồn tại hoặc gói SYN bị firewall nuốt (không trả RST), client chờ tới khi hệ điều hành bỏ cuộc, có thể rất lâu. **Connect timeout** nên ngắn (vài trăm mili giây trong cùng data center), vì kết nối khỏe thì bắt tay rất nhanh.
3. **TLS handshake**: thêm vài lượt đi về.
4. **Gửi request và chờ byte đầu tiên** của response: đây là lúc server đang xử lý, thường chiếm phần lớn thời gian.
5. **Đọc body**: một server có thể gửi header ngay rồi nhỏ giọt body. **Read/idle timeout** (khoảng chờ tối đa giữa hai lần nhận dữ liệu) không bảo vệ được trường hợp này nếu mỗi byte đến vừa kịp trước hạn.

Vì vậy cần thêm **timeout tổng** (overall timeout) cho cả thao tác. Trong Node.js, `AbortSignal.timeout(ms)` truyền vào `fetch` hủy toàn bộ request (kể cả đọc body) khi hết giờ, nên đó là timeout tổng.

**Chọn con số dựa trên số đo, không đoán.** Lấy phân phối độ trễ của phụ thuộc lúc khỏe, thường là p99 hoặc p99.9, cộng biên an toàn. Nếu p99 là 120ms, timeout khoảng 300ms là hợp lý; timeout 30 giây thì vô nghĩa vì không ai chờ được tới đó. Đặt quá chặt cũng có hại: timeout bằng đúng p99 nghĩa là khoảng 1% request bị cắt dù phụ thuộc vẫn khỏe, và nếu có retry thì 1% đó thành tải thêm.

**Timeout không hủy việc ở phía server.** Khi client bỏ cuộc, server phía dưới thường vẫn tiếp tục chạy query cho tới khi xong (trừ khi nó kiểm tra kết nối đã đóng hoặc nhận được deadline). Đó là lý do cần deadline propagation ở mục sau.
:::
:::en
## 3. Timeouts: kinds and how to choose them

**Every network call needs a timeout.** Many HTTP libraries default to no timeout or a very long one; it's the single most common mistake.

An HTTP call has several phases, each of which can hang in its own way:

1. **DNS lookup**: resolving the hostname.
2. **Connect**: the TCP handshake. If the host doesn't exist or a firewall silently drops the SYN (no RST), the client waits until the OS gives up, which can take a long time. The **connect timeout** should be short (a few hundred milliseconds within a data center), since a healthy handshake is very fast.
3. **TLS handshake**: a few more round trips.
4. **Sending the request and waiting for the first response byte**: the server is working; this is usually most of the time.
5. **Reading the body**: a server can send headers immediately and then trickle the body. A **read/idle timeout** (the maximum gap between two chunks of data) doesn't protect you if each byte arrives just before the limit.

So you also need an **overall timeout** for the whole operation. In Node.js, `AbortSignal.timeout(ms)` passed to `fetch` aborts the entire request (including reading the body) when time runs out, so it acts as an overall timeout.

**Pick numbers from measurements, not guesses.** Take the dependency's healthy latency distribution, usually p99 or p99.9, and add a margin. If p99 is 120ms, a timeout around 300ms makes sense; 30 seconds is meaningless because nobody waits that long. Too tight hurts as well: a timeout exactly at p99 cuts about 1% of requests while the dependency is healthy, and with retries that 1% becomes extra load.

**A timeout doesn't cancel work on the server.** When the client gives up, the downstream server usually keeps running its query to the end (unless it checks for a closed connection or receives a deadline). That's why we need deadline propagation, next.
:::

:::vi
## 4. Deadline propagation: ngân sách thời gian đi xuống từng tầng

User chỉ chờ tối đa, giả sử, 2 giây. Nếu mỗi tầng tự đặt timeout cố định mà không biết tầng trên còn bao nhiêu thời gian, sẽ có hai lỗi: tầng dưới làm việc cho một request mà tầng trên đã bỏ, và tổng các timeout cộng dồn vượt quá thời gian user chờ.

Cơ chế **deadline** giải quyết bằng cách truyền **thời điểm hết hạn tuyệt đối** (hoặc thời gian còn lại) theo request:

1. Gateway nhận request lúc `t=0`, đặt deadline `t=2000ms`, gửi kèm deadline cho Order.
2. Order dùng 300ms cho việc riêng (đọc database, kiểm tra tồn kho). Lúc gọi Payment, còn `2000 - 300 = 1700ms`. Order đặt timeout cho lời gọi này là `min(timeout riêng của Payment, 1700ms)`.
3. Payment nhận deadline. Trước mỗi bước tốn kém (query, gọi cổng thanh toán), nó kiểm tra còn thời gian không. Nếu đã quá hạn, nó dừng ngay và trả lỗi, không lãng phí database.
4. Nếu Order định retry, nó kiểm tra: thời gian backoff cộng thời gian một lần thử có còn nằm trong deadline không. Không còn thì trả lỗi luôn.

Theo dõi ngân sách qua một request cụ thể:

| Thời điểm | Tầng | Việc | Ngân sách còn lại |
|---|---|---|---|
| 0ms | Gateway | nhận request, deadline = 2000ms | 2000ms |
| 20ms | Order | nhận request | 1980ms |
| 320ms | Order | đọc DB xong, gọi Payment | 1680ms |
| 330ms | Payment | nhận request, query DB | 1670ms |
| 1900ms | Payment | DB vẫn chưa trả, client hủy | 100ms |
| 2000ms | Gateway | hết hạn, trả 504 cho user | 0 |

gRPC hỗ trợ deadline sẵn: client đặt deadline, gRPC truyền thời gian còn lại qua header `grpc-timeout`, và server có thể đọc nó từ context để hủy việc. Với HTTP thì phải tự truyền qua một header do bạn quy ước, và tự tôn trọng nó ở phía nhận. Khi truyền giữa các máy, nên truyền **thời gian còn lại** thay vì thời điểm tuyệt đối nếu không tin đồng hồ các máy được đồng bộ tốt; gRPC làm đúng như vậy.

Hệ quả: timeout của tầng dưới luôn phải **ngắn hơn** tầng trên. Nếu gateway timeout 5 giây mà service bên trong timeout 10 giây, gateway đã trả lỗi cho user từ lâu trong khi bên trong vẫn tốn tài nguyên cho một kết quả không ai nhận.
:::
:::en
## 4. Deadline propagation: a time budget flowing down the layers

The user waits at most, say, 2 seconds. If every layer sets a fixed timeout without knowing how much time the layer above has left, two things go wrong: lower layers work on requests the upper layer has abandoned, and the stacked timeouts add up to more than the user will wait.

A **deadline** solves this by passing the **absolute expiry time** (or the remaining time) along with the request:

1. The gateway receives the request at `t=0`, sets the deadline at `t=2000ms`, and sends it to Order.
2. Order spends 300ms on its own work (reading the database, checking stock). When it calls Payment, `2000 - 300 = 1700ms` remain. Order sets that call's timeout to `min(Payment's own timeout, 1700ms)`.
3. Payment receives the deadline. Before each expensive step (a query, calling the card processor), it checks whether time remains. If the deadline has passed, it stops and returns an error without wasting the database.
4. If Order wants to retry, it checks whether backoff plus one attempt still fits within the deadline. If not, it fails right away.

Tracking the budget through one request:

| Time | Layer | Work | Budget left |
|---|---|---|---|
| 0ms | Gateway | receives request, deadline = 2000ms | 2000ms |
| 20ms | Order | receives request | 1980ms |
| 320ms | Order | DB read done, calls Payment | 1680ms |
| 330ms | Payment | receives request, queries DB | 1670ms |
| 1900ms | Payment | DB still hasn't answered, client aborts | 100ms |
| 2000ms | Gateway | deadline hit, returns 504 to the user | 0 |

gRPC supports deadlines natively: the client sets a deadline, gRPC sends the remaining time in the `grpc-timeout` header, and the server can read it from its context to cancel work. With HTTP you have to pass it yourself in a header you define, and honour it on the receiving side. Between machines, send the **remaining time** rather than an absolute timestamp unless you trust clock synchronization; that's what gRPC does.

Consequence: lower-layer timeouts must always be **shorter** than upper-layer ones. If the gateway times out at 5 seconds while an inner service waits 10, the gateway has long since returned an error to the user while the inside still burns resources on a result nobody will receive.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant G as Gateway
    participant O as Order
    participant P as Payment
    U->>G: POST /checkout
    Note over G: deadline = now + 2000ms
    G->>O: request, remaining 1980ms
    O->>O: DB read takes 300ms
    O->>P: charge, timeout = min(500ms, 1680ms)
    P->>P: check remaining budget before query
    P-->>O: 200 OK after 120ms
    O-->>G: 201 Created
    G-->>U: 201 Created
    Note over G,P: if budget runs out, each layer stops instead of working for nobody
```

```ts
// Timeout + deadline with fetch and AbortSignal (Node 18+)
export async function callWithDeadline(url: string, deadline: number, perTryMs = 300) {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new Error('Deadline exceeded before calling')
  const res = await fetch(url, {
    // Whichever is shorter: this attempt's budget or what's left of the overall deadline
    signal: AbortSignal.timeout(Math.min(perTryMs, remaining)),
    // Send the remaining time, not an absolute timestamp: avoids clock skew between machines
    headers: { 'x-request-timeout-ms': String(remaining) },
  })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
  return res.json()
}

// Receiving side: turn the header back into a local deadline and check it before expensive work
export function deadlineFrom(headers: Headers, defaultMs = 2000) {
  const ms = Number(headers.get('x-request-timeout-ms') ?? defaultMs)
  return Date.now() + Math.min(ms, defaultMs)
}
```

:::vi
## 5. Retry: khi nào retry, và khi nào tuyệt đối không

Retry giúp vượt qua lỗi **tạm thời** (transient): mất gói tin, instance đang restart, một lần timeout lẻ tẻ. Nhưng retry sai là nguyên nhân phổ biến của sự cố lớn. Trước khi retry, phải trả lời hai câu hỏi.

**Câu 1: lỗi này có khả năng tự hết không?**
- Có: timeout, lỗi kết nối (`ECONNRESET`, `ECONNREFUSED`), HTTP 502/503/504, 429 (tôn trọng header `Retry-After` nếu có).
- Không: 400, 401, 403, 404, 422. Gửi lại y nguyên thì lỗi y nguyên, chỉ tốn tài nguyên.

**Câu 2: gửi lại có an toàn không?** Đây là câu bị bỏ qua nhiều nhất. Khi một request bị timeout, người gọi **không biết** nó đã được xử lý hay chưa. Có ba khả năng:
1. Request chưa tới server (mất ở mạng): retry an toàn.
2. Server đã xử lý xong nhưng response bị mất hoặc đến sau timeout: retry sẽ **làm lại lần hai**.
3. Server đang xử lý dở: retry chạy song song với lần đầu.

Vì vậy chỉ retry thao tác **idempotent** (GET, PUT, DELETE theo thiết kế REST) hoặc có **idempotency key**: server lưu kết quả theo key, nhận lại cùng key thì trả kết quả cũ thay vì làm lại. Retry một POST tạo thanh toán không có key sau timeout có thể trừ tiền hai lần. Xem [idempotency](#/backend/middle/rate-limiting).

**Exponential backoff**: chờ tăng dần giữa các lần thử (100ms, 200ms, 400ms...) để phụ thuộc có thời gian hồi phục, kèm một trần (cap) để không chờ vô hạn. Công thức "full jitter" thường dùng: `sleep = random(0, min(cap, base × 2^attempt))`.
:::
:::en
## 5. Retries: when to retry, and when never to

Retries get you past **transient** failures: dropped packets, an instance restarting, a one-off timeout. But wrong retries are a common cause of major outages. Before retrying, answer two questions.

**Question 1: is this error likely to go away by itself?**
- Yes: timeouts, connection errors (`ECONNRESET`, `ECONNREFUSED`), HTTP 502/503/504, 429 (honour `Retry-After` if present).
- No: 400, 401, 403, 404, 422. Resending the same request fails the same way and only wastes resources.

**Question 2: is resending safe?** This is the one most often skipped. When a request times out, the caller **doesn't know** whether it was processed. There are three possibilities:
1. The request never reached the server (lost in the network): retrying is safe.
2. The server finished, but the response was lost or arrived after the timeout: a retry **does the work twice**.
3. The server is still working: the retry runs in parallel with the first attempt.

So only retry **idempotent** operations (GET, PUT, DELETE by REST design) or ones carrying an **idempotency key**: the server stores the result by key and, when it sees the same key again, returns the stored result instead of redoing the work. Retrying a payment POST without a key after a timeout can charge twice. See [idempotency](#/backend/middle/rate-limiting).

**Exponential backoff**: wait increasingly long between attempts (100ms, 200ms, 400ms...) so the dependency has time to recover, with a cap so waits don't grow forever. The common "full jitter" formula: `sleep = random(0, min(cap, base × 2^attempt))`.
:::

:::vi
## 6. Retry storm: vì sao cần jitter và retry budget

**Thundering herd khi không có jitter.** Giả sử 1.000 client cùng gặp lỗi lúc phụ thuộc restart tại `t=0`, cùng dùng backoff cố định 100ms, 200ms, 400ms. Đây là lượng request tới phụ thuộc theo thời gian:

| Thời điểm | Không jitter | Full jitter (xấp xỉ) |
|---|---|---|
| 0ms | 1.000 (lỗi) | 1.000 (lỗi) |
| 100ms | 1.000 retry cùng lúc | rải đều trong khoảng 0–100ms, mỗi 10ms khoảng 100 |
| 300ms | 1.000 retry cùng lúc | rải trong khoảng 0–200ms sau lần trước |
| 700ms | 1.000 retry cùng lúc | rải trong khoảng 0–400ms sau lần trước |

Không có jitter, phụ thuộc vừa gượng dậy bị dội những **đợt sóng đồng bộ**: mỗi đợt đủ lớn để đánh gục nó lần nữa, rồi tất cả lại chờ cùng một khoảng và dội tiếp. Jitter không giảm tổng số request, nhưng biến các đỉnh nhọn thành một dòng phẳng mà phụ thuộc xử lý được.

**Retry amplification qua nhiều tầng.** Request đi qua 3 tầng, mỗi tầng retry 3 lần (tổng 4 lần thử mỗi tầng). Khi tầng dưới cùng hỏng:
1. Tầng C gọi DB 4 lần rồi báo lỗi cho B.
2. Tầng B thấy lỗi, gọi lại C 4 lần, mỗi lần C lại gọi DB 4 lần: 16.
3. Tầng A gọi lại B 4 lần: **4 × 4 × 4 = 64 lần** cho một request gốc, đúng lúc DB đang quá tải.

**Vòng lặp tự duy trì (metastable failure).** Đây là phần nguy hiểm nhất: retry có thể giữ hệ thống ở trạng thái sập **ngay cả khi nguyên nhân ban đầu đã hết**. Ví dụ: DB chậm trong 10 giây vì một query nặng. Trong 10 giây đó, tỉ lệ lỗi tăng, client retry, tải tăng gấp 3. Query nặng đã xong, nhưng DB giờ nhận gấp 3 tải bình thường, nên vẫn chậm, vẫn timeout, client vẫn retry. Hệ thống kẹt ở trạng thái xấu cho tới khi có người giảm tải thủ công. Các nhà nghiên cứu gọi đây là **metastable failure**.

**Cách phá vòng lặp:**
- **Chỉ retry ở một tầng** (thường là tầng gần phụ thuộc nhất, hoặc client ngoài cùng); các tầng khác trả lỗi ngay.
- **Retry budget**: giới hạn retry theo tỉ lệ với request thành công, ví dụ retry không vượt quá 10% số request trong một cửa sổ thời gian. Lúc bình thường, lỗi hiếm nên budget dư và retry hoạt động bình thường. Khi phụ thuộc lỗi diện rộng, budget cạn sau vài giây và retry tự dừng, tải chỉ còn xấp xỉ 1,1 lần thay vì 3–4 lần. gRPC có cơ chế retry throttling theo ý tưởng token bucket: mỗi lỗi trừ token, mỗi thành công cộng lại một phần, và khi token xuống dưới một ngưỡng thì ngừng retry.
- **Giới hạn số lần thử** (thường 2–3) và tổng thời gian không vượt deadline.
- **Tôn trọng `Retry-After`** và circuit breaker: khi phụ thuộc đã nói "đừng gọi", đừng gọi.
:::
:::en
## 6. Retry storms: why you need jitter and a retry budget

**Thundering herd without jitter.** Suppose 1,000 clients all fail at `t=0` when a dependency restarts, all using fixed backoff of 100ms, 200ms, 400ms. Here's the traffic hitting the dependency over time:

| Time | No jitter | Full jitter (roughly) |
|---|---|---|
| 0ms | 1,000 (fail) | 1,000 (fail) |
| 100ms | 1,000 retries at once | spread over 0–100ms, about 100 per 10ms |
| 300ms | 1,000 retries at once | spread over 0–200ms after the previous try |
| 700ms | 1,000 retries at once | spread over 0–400ms after the previous try |

Without jitter, a dependency that's just getting back up is hit by **synchronized waves**: each big enough to knock it down again, after which everyone waits the same interval and hits it again. Jitter doesn't reduce the total number of requests, but it turns sharp spikes into a flat stream the dependency can handle.

**Retry amplification across layers.** A request crosses 3 layers, each retrying 3 times (4 attempts per layer). When the bottom fails:
1. Layer C calls the DB 4 times, then reports failure to B.
2. Layer B sees the failure and calls C again 4 times, and each time C calls the DB 4 times: 16.
3. Layer A calls B again 4 times: **4 × 4 × 4 = 64 attempts** for one original request, exactly when the DB is overloaded.

**Self-sustaining loops (metastable failure).** This is the most dangerous part: retries can keep a system down **even after the original cause is gone**. Example: the DB is slow for 10 seconds because of one heavy query. During those 10 seconds the error rate climbs, clients retry, and load triples. The heavy query finishes, but the DB now receives three times normal load, so it stays slow, requests keep timing out, and clients keep retrying. The system is stuck in a bad state until someone sheds load by hand. Researchers call this a **metastable failure**.

**How to break the loop:**
- **Retry at one layer only** (usually the one closest to the dependency, or the outermost client); other layers fail immediately.
- **Retry budget**: cap retries in proportion to successful requests, e.g. retries may not exceed 10% of requests over a time window. Normally errors are rare, the budget has room, and retries work as usual. When a dependency fails broadly, the budget runs out within seconds and retries stop by themselves, so load stays around 1.1× instead of 3–4×. gRPC has a retry throttling mechanism along token-bucket lines: each failure removes a token, each success adds back a fraction, and below a threshold retries stop.
- **Cap attempts** (usually 2–3) and keep total time within the deadline.
- **Honour `Retry-After`** and circuit breakers: when the dependency says "don't call", don't.
:::

```ts
const RETRYABLE = new Set([429, 502, 503, 504])

function isRetryable(err: any) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return true
  if (err?.cause?.code === 'ECONNRESET' || err?.cause?.code === 'ECONNREFUSED') return true
  return RETRYABLE.has(err?.status)
}

// Simple retry budget: retries may not exceed 10% of requests in the current window
class RetryBudget {
  private requests = 0
  private retries = 0
  constructor(private ratio = 0.1, windowMs = 10_000, private minRetries = 10) {
    setInterval(() => { this.requests = 0; this.retries = 0 }, windowMs).unref()
  }
  onRequest() { this.requests++ }
  tryAcquire() {
    // minRetries lets low-traffic services still retry occasionally
    if (this.retries < Math.max(this.minRetries, this.requests * this.ratio)) {
      this.retries++
      return true
    }
    return false
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const budget = new RetryBudget()

export async function withRetry<T>(fn: () => Promise<T>, deadline: number, maxAttempts = 3, baseMs = 100, capMs = 2000) {
  budget.onRequest()
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      const last = attempt + 1 >= maxAttempts
      if (last || !isRetryable(err)) throw err
      const backoff = Math.random() * Math.min(capMs, baseMs * 2 ** attempt) // full jitter
      if (Date.now() + backoff >= deadline) throw err  // never retry past the deadline
      if (!budget.tryAcquire()) throw err              // budget exhausted: stop amplifying load
      await sleep(backoff)
    }
  }
}
// Usage: only safe because the payment API dedupes on Idempotency-Key
// await withRetry(() => createPayment(order, { idempotencyKey: `pay-${order.id}` }), deadline)
```

:::vi
## 7. Circuit breaker: máy trạng thái chạy thế nào

Khi phụ thuộc đang hỏng nặng, tiếp tục gọi (và chờ timeout) chỉ tốn tài nguyên và đè thêm lên nó. **Circuit breaker** theo dõi kết quả các lời gọi và "ngắt mạch" giống cầu dao điện. Nó là một máy trạng thái ba trạng thái, như sơ đồ dưới:

- **Closed** (bình thường): mọi request đi qua. Mỗi kết quả (thành công, lỗi, hoặc chậm quá ngưỡng) được ghi vào một **cửa sổ trượt**.
- **Open**: mọi request **thất bại ngay** mà không chạm tới phụ thuộc, và người gọi nhận fallback. Không tốn connection, không chờ timeout.
- **Half-open**: sau thời gian chờ, cho một số ít request thử đi qua để thăm dò.

**Cửa sổ trượt hoạt động thế nào.** Có hai kiểu:
1. **Theo số lượng**: giữ kết quả của N lời gọi gần nhất trong một mảng vòng (ring buffer). Mỗi lời gọi mới ghi đè lời gọi cũ nhất, và bộ đếm lỗi được cộng trừ tương ứng, nên tính tỉ lệ lỗi tốn O(1).
2. **Theo thời gian**: chia N giây gần nhất thành các bucket (ví dụ 10 bucket mỗi bucket 1 giây). Mỗi bucket đếm số thành công và lỗi; khi thời gian trôi, bucket cũ nhất bị xóa và bucket mới được tạo. Thư viện `opossum` dùng kiểu này với các tùy chọn `rollingCountTimeout` và `rollingCountBuckets`.

**Điều kiện chuyển trạng thái**, từng bước:
1. **Closed → Open**: sau mỗi lời gọi, breaker kiểm tra hai điều kiện cùng lúc: số lời gọi trong cửa sổ đạt **số tối thiểu** (ví dụ 20), *và* tỉ lệ lỗi hoặc tỉ lệ gọi chậm vượt ngưỡng (ví dụ 50%). Điều kiện số tối thiểu rất quan trọng: không có nó, 1 lỗi trên 1 request lúc 3 giờ sáng là 100% và mạch mở vô cớ.
2. **Open → Half-open**: breaker ghi lại thời điểm mở. Hết thời gian chờ (ví dụ 30 giây), nó chuyển sang half-open. Tùy thư viện, việc chuyển xảy ra bằng timer hoặc khi có request đầu tiên đến sau thời hạn.
3. **Half-open → Closed**: một số request thử (ví dụ 1 đến 10) thành công. Cửa sổ được reset và traffic quay lại bình thường.
4. **Half-open → Open**: request thử thất bại. Breaker mở lại và bắt đầu đếm lại thời gian chờ. Một số thư viện cho phép tăng dần thời gian chờ sau mỗi lần mở lại.

Trong half-open, các request **không** được chọn làm request thử vẫn bị từ chối ngay. Nếu cho tất cả đi qua, phụ thuộc vừa hồi phục sẽ nhận toàn bộ tải dồn lại và gục tiếp.
:::
:::en
## 7. Circuit breakers: how the state machine works

When a dependency is badly broken, continuing to call it (and wait for timeouts) just wastes resources and piles more load on it. A **circuit breaker** tracks call outcomes and "trips" like an electrical breaker. It's a three-state machine, as in the diagram below:

- **Closed** (normal): every request goes through. Each outcome (success, failure, or slower than a threshold) is recorded in a **sliding window**.
- **Open**: every request **fails immediately** without touching the dependency, and the caller gets a fallback. No connection used, no timeout waited out.
- **Half-open**: after a cool-down, a small number of trial requests go through to probe.

**How the sliding window works.** Two kinds:
1. **Count-based**: keep the outcomes of the last N calls in a ring buffer. Each new call overwrites the oldest one and the failure counter is adjusted accordingly, so computing the failure rate is O(1).
2. **Time-based**: split the last N seconds into buckets (e.g. 10 buckets of 1 second). Each bucket counts successes and failures; as time passes, the oldest bucket is dropped and a new one is started. The `opossum` library works this way, with the `rollingCountTimeout` and `rollingCountBuckets` options.

**Transition conditions**, step by step:
1. **Closed → Open**: after each call, the breaker checks two conditions together: the window holds at least a **minimum number of calls** (e.g. 20), *and* the failure or slow-call rate exceeds the threshold (e.g. 50%). The minimum matters a lot: without it, 1 failure out of 1 request at 3 a.m. is 100% and the circuit opens for no reason.
2. **Open → Half-open**: the breaker records when it opened. When the cool-down expires (e.g. 30 seconds) it moves to half-open. Depending on the library, this happens on a timer or when the first request arrives after the deadline.
3. **Half-open → Closed**: a number of trial requests (e.g. 1 to 10) succeed. The window is reset and traffic returns to normal.
4. **Half-open → Open**: a trial request fails. The breaker opens again and restarts the cool-down. Some libraries can lengthen the cool-down after each reopen.

In half-open, requests **not** picked as trials are still rejected immediately. Letting everything through would hit a just-recovered dependency with all the pent-up load and knock it down again.
:::

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Closed : success or failure recorded in window
    Closed --> Open : min calls reached and failure rate over threshold
    Open --> Open : calls rejected fast, fallback returned
    Open --> HalfOpen : cool-down elapsed
    HalfOpen --> Closed : trial calls succeed
    HalfOpen --> Open : a trial call fails
```

:::vi
**Một timeline cụ thể.** Cấu hình: cửa sổ 10 giây, tối thiểu 20 lời gọi, ngưỡng lỗi 50%, chờ 30 giây, 3 request thử. Recommendation service bắt đầu timeout lúc `t=0`:

| Thời điểm | Trạng thái | Cửa sổ (lỗi/tổng) | Chuyện gì xảy ra |
|---|---|---|---|
| t=0s | Closed | 0/0 | Reco bắt đầu timeout ở 300ms |
| t=0,5s | Closed | 9/15 | 60% lỗi nhưng chưa đủ 20 lời gọi, chưa mở |
| t=0,7s | Closed → Open | 12/20 | Đủ 20 lời gọi, 60% > 50%: mở mạch |
| t=0,7s – 30,7s | Open | không đếm | Mọi lời gọi trả fallback ngay (vài micro giây), Reco không nhận request nào |
| t=30,7s | Half-open | reset | Cho 3 request thử |
| t=30,8s | Half-open → Open | 1 lỗi | Reco vẫn hỏng, mở lại 30 giây |
| t=60,8s | Half-open | reset | Thử lại 3 request |
| t=61s | Half-open → Closed | 3/3 thành công | Traffic quay lại bình thường |

Trong suốt 60 giây Reco hỏng, trang sản phẩm vẫn tải trong thời gian bình thường với danh sách "bán chạy" thay cho gợi ý cá nhân hóa. Không có breaker, mỗi request trang sản phẩm phải chờ đủ 300ms timeout, và nếu có retry thì gấp đôi.

**Fallback** là điều đáng thiết kế nhất: khi mạch mở, trả về gì? Dữ liệu cache cũ (giá sản phẩm), giá trị mặc định (không có gợi ý cá nhân hóa thì hiện sản phẩm bán chạy), đưa vào queue xử lý sau (gửi email), hoặc trả lỗi rõ ràng. Fallback cho thanh toán thường **không** có: báo lỗi trung thực tốt hơn giả vờ thành công.

Breaker nên đặt **theo từng phụ thuộc** (thậm chí theo từng endpoint của phụ thuộc), không dùng chung một breaker cho mọi thứ. Lưu ý thêm: breaker chạy **trong bộ nhớ của từng instance**, nên 50 instance của Order có 50 breaker độc lập, mỗi cái tự quyết định; điều này thường chấp nhận được và tránh phải chia sẻ trạng thái. Thư viện phổ biến: `opossum` (Node.js), Resilience4j (Java), Polly (.NET). Service mesh như Istio/Envoy có **outlier detection**, hoạt động tương tự nhưng theo từng instance của phụ thuộc: instance nào lỗi liên tục thì bị loại khỏi load balancing một thời gian (xem [API gateway và service mesh](#/backend/senior/api-gateway)).
:::
:::en
**A concrete timeline.** Configuration: 10-second window, minimum 20 calls, 50% failure threshold, 30-second cool-down, 3 trial requests. Recommendation service starts timing out at `t=0`:

| Time | State | Window (failures/total) | What happens |
|---|---|---|---|
| t=0s | Closed | 0/0 | Reco starts timing out at 300ms |
| t=0.5s | Closed | 9/15 | 60% failing but fewer than 20 calls, stays closed |
| t=0.7s | Closed → Open | 12/20 | 20 calls reached, 60% > 50%: trips open |
| t=0.7s – 30.7s | Open | not counted | Every call gets the fallback instantly (microseconds); Reco receives nothing |
| t=30.7s | Half-open | reset | 3 trial requests allowed |
| t=30.8s | Half-open → Open | 1 failure | Reco still broken, open for another 30s |
| t=60.8s | Half-open | reset | 3 more trials |
| t=61s | Half-open → Closed | 3/3 succeeded | Traffic back to normal |

For the full 60 seconds Reco was broken, the product page loaded in normal time with a "best-sellers" list instead of personalized recommendations. Without the breaker, every product page request would wait out the full 300ms timeout, doubled if retries were on.

The **fallback** deserves the most design thought: what do you return when the circuit is open? Stale cached data (product prices), a default (no personalized recommendations, show best-sellers), queue it for later (sending email), or a clear error. Payments usually have **no** fallback: an honest error beats pretending to succeed.

Use a breaker **per dependency** (even per endpoint of a dependency), not one shared breaker for everything. Also note that a breaker lives **in each instance's memory**, so 50 Order instances have 50 independent breakers, each deciding on its own; that's usually acceptable and avoids sharing state. Popular libraries: `opossum` (Node.js), Resilience4j (Java), Polly (.NET). Service meshes like Istio/Envoy offer **outlier detection**, which works similarly but per instance of the dependency: an instance that keeps failing is ejected from load balancing for a while (see [API gateways and service meshes](#/backend/senior/api-gateway)).
:::

```ts
import CircuitBreaker from 'opossum'

async function getRecommendations(userId: string) {
  const res = await fetch(`http://reco/users/${userId}/items`, { signal: AbortSignal.timeout(250) })
  if (!res.ok) throw new Error(`reco ${res.status}`)
  return res.json()
}

const recoBreaker = new CircuitBreaker(getRecommendations, {
  timeout: 300,                 // treat slower calls as failures
  errorThresholdPercentage: 50, // open when ≥ 50% of calls in the window fail
  volumeThreshold: 20,          // ...but only once the window has at least 20 calls
  rollingCountTimeout: 10_000,  // time-based window of 10s...
  rollingCountBuckets: 10,      // ...split into 10 one-second buckets
  resetTimeout: 30_000,         // stay open 30s, then allow a trial call (half-open)
})

recoBreaker.fallback(() => bestSellersFromCache()) // degrade, don't fail the page
recoBreaker.on('open', () => console.warn('reco circuit OPEN'))
recoBreaker.on('halfOpen', () => console.info('reco circuit HALF-OPEN'))
recoBreaker.on('close', () => console.info('reco circuit CLOSED'))

export const recommendationsFor = (userId: string) => recoBreaker.fire(userId)
declare function bestSellersFromCache(): Promise<unknown[]>
```

:::vi
## 8. Bulkhead, load shedding và backpressure

**Bulkhead** (vách ngăn tàu thủy): chia tài nguyên thành các ngăn riêng để một ngăn ngập không chìm cả tàu. Cơ chế cụ thể với semaphore:

1. Mỗi phụ thuộc có một semaphore với số permit cố định, ví dụ Reco 20, Payment 50.
2. Trước khi gọi Reco, code xin một permit. Còn permit thì gọi; gọi xong (thành công, lỗi hay timeout) thì trả permit.
3. Hết permit thì **từ chối ngay** (hoặc chờ tối đa vài mili giây) thay vì xếp hàng vô hạn.

Khi Reco treo, tối đa 20 request bị kẹt; 180 slot còn lại của service vẫn phục vụ Payment và các endpoint khác. Cách chọn số permit: dùng định luật Little với độ trễ lúc khỏe, ví dụ Reco nhận 100 request/giây, p99 là 100ms, cần khoảng 10 slot đồng thời, đặt 20 để có biên. Ở mức hạ tầng, bulkhead là tách pool instance cho traffic nội bộ và traffic khách hàng, hoặc connection pool riêng cho job báo cáo.

**Load shedding**: khi quá tải, chủ động **từ chối** một phần request (HTTP 503 kèm `Retry-After`) thay vì cố nhận tất cả. Vì sao nhận tất cả lại tệ? Nếu tốc độ đến lớn hơn tốc độ xử lý dù chỉ 10%, hàng đợi dài ra mãi. Mỗi request phải chờ lâu hơn trong hàng, tới mức thời gian chờ vượt timeout của client. Lúc đó server vẫn bận 100%, nhưng nó đang xử lý những request mà client đã bỏ đi: **throughput hữu ích về gần 0** dù CPU đầy. Từ chối sớm 20% để phục vụ tốt 80% tốt hơn nhiều.

Cách shedding hiệu quả:
- **Theo thời gian chờ trong hàng**: ghi thời điểm request vào hàng; khi lấy ra xử lý, nếu đã chờ quá lâu (gần hết deadline) thì bỏ luôn, vì client có lẽ đã bỏ đi.
- **Theo số request đang xử lý**: vượt giới hạn concurrency thì trả 503 ngay.
- **Theo độ ưu tiên**: giữ checkout, bỏ analytics và gợi ý trước.

Một cách khác để giữ độ trễ khi quá tải là xử lý hàng đợi theo kiểu **LIFO** (mới trước): request mới nhất còn nhiều thời gian nhất trước deadline, còn request cũ có thể client đã bỏ. Đổi lại, một số request cũ sẽ bị "bỏ đói".

**Backpressure**: tầng dưới báo cho tầng trên "chậm lại", thay vì để hàng đợi phình. Với queue: giới hạn độ dài queue và consumer kéo (pull) theo khả năng của mình. Một **hàng đợi không giới hạn** trong bộ nhớ là quả bom hẹn giờ: nó che giấu quá tải cho tới khi hết RAM. Khi queue có giới hạn bị đầy, producer phải chọn: chờ, bỏ, hoặc báo lỗi lên trên, và cả ba đều tốt hơn việc âm thầm phình to.
:::
:::en
## 8. Bulkheads, load shedding and backpressure

**Bulkhead** (a ship's watertight compartments): split resources so one flooded compartment doesn't sink the ship. The mechanism with a semaphore:

1. Each dependency gets a semaphore with a fixed number of permits, e.g. Reco 20, Payment 50.
2. Before calling Reco, the code acquires a permit. If one is free, it calls; when the call ends (success, error or timeout) it releases the permit.
3. With no permit free, it **rejects immediately** (or waits a few milliseconds at most) instead of queueing without limit.

When Reco hangs, at most 20 requests are stuck; the service's other 180 slots keep serving Payment and other endpoints. Sizing the permits: use Little's law with healthy latency, e.g. Reco gets 100 requests/s with p99 at 100ms, so about 10 concurrent slots; set 20 for headroom. At the infrastructure level, bulkheads mean separate instance pools for internal and customer traffic, or a separate connection pool for reporting jobs.

**Load shedding**: when overloaded, deliberately **reject** some requests (HTTP 503 with `Retry-After`) instead of trying to accept everything. Why is accepting everything bad? If the arrival rate exceeds the processing rate even by 10%, the queue grows forever. Each request waits longer in the queue, until the wait exceeds the client's timeout. The server is still 100% busy, but it's processing requests the clients have already abandoned: **useful throughput drops to near zero** with the CPU maxed out. Rejecting 20% early to serve 80% well is far better.

Effective shedding:
- **By queueing time**: stamp each request when it's queued; when dequeued, drop it if it has waited too long (close to its deadline), because the client has probably left.
- **By in-flight count**: above a concurrency limit, return 503 immediately.
- **By priority**: keep checkout, drop analytics and recommendations first.

Another way to keep latency down under overload is to serve the queue **LIFO** (newest first): the newest request has the most time left before its deadline, while old ones may already be abandoned. The trade-off is that some old requests starve.

**Backpressure**: the lower layer tells the upper one to slow down, instead of letting queues grow. With queues: bound their length and have consumers pull at their own pace. An **unbounded in-memory queue** is a time bomb: it hides overload until RAM runs out. When a bounded queue fills up, the producer has to choose: wait, drop, or report an error upward, and all three are better than silently growing.
:::

:::vi
## 9. Xếp các lớp bảo vệ với nhau

Trong thực tế, một lời gọi đi qua nhiều lớp. Thứ tự quan trọng vì mỗi lớp "nhìn thấy" kết quả của lớp bên trong. Một cách xếp hợp lý từ ngoài vào trong, như sơ đồ dưới:

1. **Kiểm tra deadline**: hết thời gian thì không làm gì nữa.
2. **Retry** (ngoài cùng trong số các lớp còn lại): mỗi lần thử đi qua toàn bộ các lớp bên trong.
3. **Circuit breaker**: ghi nhận kết quả của *từng lần thử*. Khi mạch mở, nó trả lỗi "mạch đang mở" ngay, và lớp retry phải coi lỗi đó là **không retry được**; nếu không, retry sẽ quay vòng vô ích.
4. **Bulkhead**: giới hạn số lời gọi đồng thời; bị từ chối vì hết permit cũng không nên retry ngay.
5. **Timeout** của từng lần thử, sát lời gọi mạng nhất.

Resilience4j (Java) có thứ tự mặc định khi dùng annotation, trong đó Retry nằm ngoài cùng và Bulkhead nằm trong cùng; ý tưởng tương tự như trên. Điểm quan trọng hơn thứ tự chính xác là bạn hiểu mỗi lớp đếm cái gì: nếu đặt retry *bên trong* breaker, breaker chỉ thấy một kết quả cho cả chuỗi 3 lần thử, phản ứng chậm hơn với sự cố.
:::
:::en
## 9. Stacking the protections

In practice, one call passes through several layers. Order matters, because each layer "sees" the outcome of the layers inside it. A sensible order from outside in, as in the diagram below:

1. **Deadline check**: if time is up, do nothing.
2. **Retry** (outermost of the rest): each attempt passes through all the inner layers.
3. **Circuit breaker**: records the outcome of *each attempt*. When open, it fails immediately with "circuit open", and the retry layer must treat that error as **not retryable**; otherwise retries spin uselessly.
4. **Bulkhead**: caps concurrent calls; a rejection for lack of permits shouldn't be retried immediately either.
5. **Per-attempt timeout**, closest to the network call.

Resilience4j (Java) has a default order when used with annotations, with Retry outermost and Bulkhead innermost; the idea is similar to the above. More important than the exact order is knowing what each layer counts: put retry *inside* the breaker and the breaker sees one outcome for a whole chain of 3 attempts, reacting more slowly to an incident.
:::

```mermaid
flowchart LR
    C["Caller"] --> D{"Deadline left?"}
    D -- "No" --> F["Fail fast"]
    D -- "Yes" --> R["Retry with backoff, jitter, budget"]
    R --> CB{"Circuit state"}
    CB -- "Open" --> FB["Fallback, do not retry"]
    CB -- "Closed or trial" --> BH{"Bulkhead permit?"}
    BH -- "No" --> FB
    BH -- "Yes" --> T["Call with per-attempt timeout"]
    T --> DEP["Dependency"]
    T -- "error or timeout" --> R
```

:::vi
## 10. Health check và các mặt khác của resilience

**Health check sâu là một cái bẫy.** Nếu liveness probe gọi database, thì khi database chậm, mọi instance cùng trả lời liveness thất bại, orchestrator restart tất cả cùng lúc. Các instance mới khởi động lạnh (cache trống, connection pool chưa sẵn sàng) và đổ dồn kết nối vào database đang yếu. Một sự cố nhỏ thành sập toàn bộ. Quy tắc:
- **Liveness**: chỉ kiểm tra process còn sống và không bị kẹt (event loop còn phản hồi). Thất bại nghĩa là "restart tôi đi".
- **Readiness**: phản ánh khả năng phục vụ. Thất bại nghĩa là "tạm đừng gửi traffic cho tôi", không restart. Ngay cả readiness cũng nên cẩn thận khi phụ thuộc vào một thành phần dùng chung: nếu database chung chậm, mọi instance cùng not-ready thì cũng không còn ai phục vụ.

**Graceful degradation cần được thiết kế trước.** Liệt kê các phụ thuộc của mỗi trang, chia thành "bắt buộc" (không có thì trang vô nghĩa) và "tùy chọn" (có thì tốt). Phụ thuộc tùy chọn phải có timeout ngắn, breaker và fallback. Feature flag cho phép tắt tay tính năng nặng khi có sự cố.

**Test lỗi chủ động.** Fault injection (chèn độ trễ hoặc lỗi vào một phụ thuộc trên staging) và chaos testing là cách duy nhất để biết timeout, breaker và fallback có thật sự hoạt động. Một fallback chưa từng chạy rất có thể có bug đúng vào lúc bạn cần nó nhất.
:::
:::en
## 10. Health checks and other sides of resilience

**Deep health checks are a trap.** If the liveness probe queries the database, then when the database slows down every instance fails liveness at once and the orchestrator restarts all of them together. The new instances start cold (empty caches, connection pools not warmed up) and pile connections onto the struggling database. A small incident becomes a total outage. The rules:
- **Liveness**: only checks the process is alive and not stuck (the event loop still responds). Failing means "restart me".
- **Readiness**: reflects the ability to serve. Failing means "stop sending me traffic for now", without a restart. Even readiness needs care when it depends on a shared component: if the shared database is slow and every instance goes not-ready, nobody is serving.

**Graceful degradation has to be designed up front.** List each page's dependencies and split them into "required" (the page is meaningless without it) and "optional" (nice to have). Optional dependencies get short timeouts, breakers and fallbacks. Feature flags let you switch heavy features off by hand during an incident.

**Test failure deliberately.** Fault injection (adding latency or errors to a dependency in staging) and chaos testing are the only way to know your timeouts, breakers and fallbacks actually work. A fallback that has never run is very likely to have a bug exactly when you need it most.
:::

:::vi
## 11. Lỗi hay gặp

- **Không có timeout** hoặc timeout mặc định rất dài; hoặc chỉ có read timeout mà không có timeout tổng.
- **Retry ở mọi tầng**, không có backoff, không có jitter, không có budget.
- **Retry thao tác không idempotent** (POST thanh toán không có idempotency key), hoặc coi timeout là "thất bại chắc chắn" trong khi thật ra là "không xác định".
- **Timeout tầng trong dài hơn tầng ngoài**, không truyền deadline.
- **Retry cả lỗi "mạch đang mở"** hoặc lỗi bulkhead đầy.
- **Fallback gọi một phụ thuộc khác cũng đang hỏng**, hoặc fallback chưa từng được test.
- **Một breaker dùng chung** cho nhiều phụ thuộc: một cái hỏng ngắt tất cả. Hoặc breaker không có số lời gọi tối thiểu, mở vô cớ lúc traffic thấp.
- **Hàng đợi không giới hạn** che giấu quá tải cho tới khi hết RAM.
- **Liveness probe gọi database**, khiến orchestrator restart hàng loạt.
:::
:::en
## 11. Common mistakes

- **No timeout**, or a very long default one; or a read timeout with no overall timeout.
- **Retries at every layer**, with no backoff, no jitter and no budget.
- **Retrying non-idempotent operations** (a payment POST without an idempotency key), or treating a timeout as "definitely failed" when it really means "unknown".
- **Inner timeouts longer than outer ones**, with no deadline propagation.
- **Retrying "circuit open" errors** or bulkhead rejections.
- **A fallback that calls another dependency that's also down**, or a fallback that was never tested.
- **One breaker shared** across dependencies: one failure trips everything. Or a breaker with no minimum call count that trips at random during low traffic.
- **Unbounded queues** hiding overload until RAM runs out.
- **Liveness probes that query the database**, triggering mass restarts.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Vì sao một service chậm nguy hiểm hơn một service chết? / Why is a slow service more dangerous than a dead one?</summary>

:::vi
Service chết trả lỗi ngay, người gọi giải phóng tài nguyên và xử lý lỗi. Service chậm giữ connection, thread hoặc slot của người gọi trong suốt thời gian chờ. Theo định luật Little, số request đồng thời bằng throughput nhân độ trễ: độ trễ tăng từ 200ms lên 5 giây ở cùng throughput thì số request đồng thời tăng 25 lần, người gọi cạn pool, mọi endpoint của nó chậm theo kể cả endpoint không dùng phụ thuộc đó, rồi lỗi lan lên tầng trên. Vì vậy cần timeout ngắn để chặn trên độ trễ, circuit breaker để biến "chậm" thành "lỗi nhanh", và bulkhead để giới hạn số slot mỗi phụ thuộc được chiếm.
:::
:::en
A dead service fails immediately, so the caller frees its resources and handles the error. A slow one holds the caller's connections, threads or slots for the whole wait. By Little's law, concurrency equals throughput times latency: latency going from 200ms to 5 seconds at the same throughput means 25× more concurrent requests, so the caller exhausts its pools, all its endpoints slow down, including ones that don't use that dependency, and the failure spreads upward. Hence short timeouts to cap latency, circuit breakers to turn "slow" into "fast failure", and bulkheads to cap how many slots each dependency can take.
:::

</details>

<details>
<summary>Q2. Thiết kế chính sách retry khi gọi cổng thanh toán. / Design a retry policy for calling a payment gateway.</summary>

:::vi
Đầu tiên đảm bảo idempotency: mỗi lần trừ tiền gửi kèm idempotency key gắn với đơn hàng, để retry không trừ hai lần. Chỉ retry với timeout, lỗi kết nối, 5xx tạm thời và 429 (tôn trọng `Retry-After`); không retry 4xx như thẻ bị từ chối. Tối đa 2–3 lần, exponential backoff với full jitter, tổng thời gian không vượt deadline của request, và có retry budget để không nhân tải khi cổng sập diện rộng. Nếu hết lượt mà vẫn timeout thì trạng thái là "không xác định", không phải "thất bại": tôi đánh dấu đơn đang chờ và có job đối soát hỏi lại trạng thái theo key, hoặc chờ webhook của cổng. Thêm circuit breaker để khi cổng sập thì báo lỗi ngay cho user thay vì bắt họ chờ.
:::
:::en
First, idempotency: every charge carries an idempotency key tied to the order, so a retry can't charge twice. Retry only timeouts, connection errors, transient 5xx and 429 (honouring `Retry-After`); never 4xx like a declined card. At most 2–3 attempts, exponential backoff with full jitter, total time within the request deadline, and a retry budget so we don't multiply load when the gateway is broadly down. If attempts run out still on timeouts, the status is "unknown", not "failed": I mark the order pending and a reconciliation job queries the status by key, or we wait for the gateway's webhook. Add a circuit breaker so that when the gateway is down, users get an error immediately instead of waiting.
:::

</details>

<details>
<summary>Q3. Request qua 3 tầng, mỗi tầng retry 3 lần. Có vấn đề gì? / A request crosses 3 layers, each retrying 3 times. What's the problem?</summary>

:::vi
Retry nhân lên theo cấp số: mỗi tầng có tối đa 4 lần thử, nên tầng dưới cùng có thể nhận 4 mũ 3 bằng 64 request cho một request gốc, đúng lúc nó đang gặp khó. Tệ hơn, tải gấp nhiều lần có thể giữ phụ thuộc ở trạng thái quá tải ngay cả khi nguyên nhân ban đầu đã hết (metastable failure). Sửa: chỉ retry ở một tầng, các tầng khác trả lỗi ngay; dùng retry budget giới hạn tỉ lệ retry, ví dụ 10% số request; có circuit breaker; và truyền deadline để không retry khi tầng trên đã bỏ cuộc.
:::
:::en
Retries multiply: each layer makes up to 4 attempts, so the bottom layer can receive 4 to the 3rd, 64 requests, for one original request, exactly when it's struggling. Worse, multiplied load can keep the dependency overloaded even after the original cause is gone (a metastable failure). Fix: retry at one layer only and fail fast elsewhere; use a retry budget to cap retries at, say, 10% of requests; add circuit breakers; and propagate deadlines so nothing retries after the upper layer has given up.
:::

</details>

<details>
<summary>Q4. Circuit breaker hoạt động thế nào và cấu hình gì cần chú ý? / How does a circuit breaker work and what configuration matters?</summary>

:::vi
Ba trạng thái. Closed cho request qua và ghi kết quả vào một cửa sổ trượt (theo số lượng hoặc theo thời gian). Khi cửa sổ có đủ số lời gọi tối thiểu và tỉ lệ lỗi hoặc tỉ lệ gọi chậm vượt ngưỡng, breaker chuyển sang open: mọi request thất bại ngay và dùng fallback, phụ thuộc không nhận tải. Hết thời gian chờ thì sang half-open, chỉ cho vài request thử, các request khác vẫn bị từ chối; thử thành công thì đóng, lỗi thì mở lại. Cấu hình quan trọng: kích thước cửa sổ và số lời gọi tối thiểu để tránh mở mạch lúc traffic thấp, ngưỡng lỗi, coi gọi chậm cũng là lỗi, thời gian open, số request thử, và quan trọng nhất là fallback có ý nghĩa. Mỗi phụ thuộc một breaker, lỗi "mạch mở" không được retry, và phát metric trạng thái breaker để alert.
:::
:::en
Three states. Closed lets requests through and records outcomes in a sliding window (count-based or time-based). Once the window holds a minimum number of calls and the failure or slow-call rate crosses the threshold, it goes open: every request fails immediately with a fallback and the dependency gets no load. After the cool-down it goes half-open, letting only a few trial requests through while still rejecting the rest; success closes it, failure reopens it. Key settings: window size and minimum call count so it doesn't trip on low traffic, the failure threshold, treating slow calls as failures, the open duration, the number of trial calls, and above all a meaningful fallback. One breaker per dependency, never retry "circuit open" errors, and emit breaker-state metrics for alerting.
:::

</details>

<details>
<summary>Q5. Black Friday, traffic gấp 5 lần khả năng. Bạn làm gì để hệ thống không sập? / Black Friday, traffic is 5× capacity. How do you keep the system up?</summary>

:::vi
Trước sự kiện: load test để biết giới hạn thật, scale trước thay vì chờ autoscaling (autoscaling cần vài phút, đỉnh traffic đến trong vài giây), cache mạnh các trang đọc nhiều. Trong sự kiện: load shedding có ưu tiên, giữ luồng xem sản phẩm và checkout, trả 503 kèm `Retry-After` cho tính năng phụ, và bỏ những request đã chờ quá lâu trong hàng; feature flag để tắt gợi ý cá nhân hóa, review, những tính năng tốn tài nguyên; hàng đợi phòng chờ (waiting room) ở cổng vào nếu cần; bulkhead để tính năng phụ không ăn tài nguyên của checkout; rate limit theo user. Lý do: nếu nhận hết, hàng đợi dài ra, mọi request vượt timeout và throughput hữu ích về gần 0. Mục tiêu là phục vụ tốt phần lớn user thay vì phục vụ tệ tất cả.
:::
:::en
Beforehand: load test to know the real limits, pre-scale rather than waiting for autoscaling (autoscaling takes minutes, the spike arrives in seconds), cache read-heavy pages aggressively. During the event: prioritized load shedding, keeping browsing and checkout, returning 503 with `Retry-After` for secondary features, and dropping requests that have waited too long in the queue; feature flags to switch off personalized recommendations, reviews and other expensive features; a waiting room at the front door if needed; bulkheads so secondary features can't eat checkout's resources; per-user rate limits. The reason: accept everything and the queue grows, every request exceeds its timeout and useful throughput drops to near zero. The goal is to serve most users well rather than serve everyone badly.
:::

</details>

<details>
<summary>Q6. Sự cố đã hết nhưng hệ thống vẫn không hồi phục. Vì sao, và bạn làm gì? / The trigger is gone but the system won't recover. Why, and what do you do?</summary>

:::vi
Đây thường là vòng lặp tự duy trì: trong lúc sự cố, client retry làm tải tăng gấp nhiều lần; khi nguyên nhân gốc hết, tải gấp nhiều lần đó vẫn đủ làm phụ thuộc quá tải, nên timeout và retry tiếp tục. Cũng có thể do cache bị làm trống sau restart hàng loạt, khiến mọi request đổ thẳng vào database. Xử lý tức thời: giảm tải thủ công, ví dụ bật load shedding mạnh, tắt retry hoặc tính năng phụ bằng feature flag, rồi mở lại traffic từ từ. Về lâu dài: retry budget, jitter, circuit breaker, giới hạn hàng đợi, và liveness probe không phụ thuộc database để tránh restart hàng loạt.
:::
:::en
This is usually a self-sustaining loop: during the incident, client retries multiplied load; once the root cause is gone, that multiplied load is still enough to overload the dependency, so timeouts and retries continue. It can also be caches emptied by mass restarts, sending every request straight to the database. Immediate fix: shed load by hand, e.g. turn on aggressive load shedding, disable retries or secondary features via flags, then ramp traffic back up gradually. Long term: retry budgets, jitter, circuit breakers, bounded queues, and liveness probes that don't depend on the database so you avoid mass restarts.
:::

</details>

:::vi
## 13. Tóm tắt

- Cascading failure thường bắt đầu từ một phụ thuộc chậm: theo định luật Little, độ trễ tăng thì số request đồng thời tăng theo và pool của người gọi cạn.
- Mọi lời gọi mạng cần timeout dựa trên số đo, kể cả timeout tổng; truyền deadline (thời gian còn lại) xuống các tầng.
- Retry chỉ cho lỗi tạm thời và thao tác idempotent, có backoff, jitter, giới hạn và retry budget, ở một tầng; timeout là "không xác định", không phải "thất bại".
- Circuit breaker là máy trạng thái closed, open, half-open dựa trên cửa sổ trượt có số lời gọi tối thiểu; fallback phải được thiết kế và test.
- Bulkhead chặn số slot mỗi phụ thuộc; load shedding và backpressure giữ throughput hữu ích khi quá tải.
- Xếp lớp: deadline, retry, breaker, bulkhead, timeout; không retry lỗi "mạch mở".
- Liveness không gọi database; hãy test lỗi chủ động trước khi production test giúp bạn.
:::
:::en
## 13. Summary

- Cascading failures usually start with a slow dependency: by Little's law, higher latency means more concurrent requests, and the caller's pools run dry.
- Every network call needs a measured timeout, including an overall one; propagate deadlines (remaining time) down the layers.
- Retry only transient errors and idempotent operations, with backoff, jitter, caps and a retry budget, at one layer; a timeout means "unknown", not "failed".
- A circuit breaker is a closed, open, half-open state machine driven by a sliding window with a minimum call count; design and test the fallback.
- Bulkheads cap slots per dependency; load shedding and backpressure keep useful throughput under overload.
- Stack them as deadline, retry, breaker, bulkhead, timeout; never retry "circuit open".
- Liveness shouldn't query the database; test failure deliberately before production tests it for you.
:::
