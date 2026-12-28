---
title_vi: Backend for Frontend (BFF)
title_en: Backend for Frontend (BFF)
summary_vi: "BFF là một lớp backend được thiết kế riêng cho một loại giao diện: gom dữ liệu từ nhiều service, định hình response đúng thứ màn hình cần, và giữ token thay cho trình duyệt. Bài này mổ xẻ đường đi của một request qua BFF, phép tính round-trip và độ trễ đuôi, deadline và timeout theo từng call, circuit breaker, batching, luồng token handler, ai sở hữu BFF, các failure mode và lộ trình chuyển đổi."
summary_en: "A BFF is a backend layer built for one kind of UI: it aggregates data from several services, shapes responses to exactly what a screen needs, and holds tokens on the browser's behalf. This takes apart a request's path through a BFF, the round-trip and tail-latency arithmetic, deadlines and per-call timeouts, circuit breakers, batching, the token handler flow, ownership, failure modes and migration paths."
tags: bff, architecture, microservices, api-gateway, graphql, security, fullstack, senior, interview
---

:::vi
## 1. Vấn đề: một API chung cho mọi client

Khi backend tách thành nhiều service (user, catalog, order, review, recommendation...), giao diện phải gọi nhiều nơi để dựng một màn hình. Trang chi tiết sản phẩm có thể cần năm service. Nếu frontend gọi trực tiếp:

- **Nhiều round-trip từ thiết bị người dùng**, mỗi lần đi qua mạng di động chậm và có độ trễ cao. Gọi tuần tự thì càng tệ.
- **Over-fetching**: API chung trả mọi trường cho mọi client; app mobile tải 50 trường để hiển thị 5.
- **Logic ghép dữ liệu nằm ở client**: join, sắp xếp, tính toán hiển thị bị viết lại ở web, iOS, Android.
- **Bảo mật**: trình duyệt phải giữ access token để gọi các service, và mọi service phải lộ ra internet.
- **Ràng buộc tổ chức**: team frontend muốn thêm một trường phải chờ team service ưu tiên.

Cách giải quyết "một API đa năng cho mọi client" thường dẫn tới một API phình to, chiều theo mọi client mà không phục vụ tốt client nào. Mẫu **Backend for Frontend** (được Sam Newman phổ biến) đề xuất ngược lại: **mỗi loại trải nghiệm người dùng có một backend riêng**, do team làm giao diện đó sở hữu.
:::
:::en
## 1. The problem: one general API for every client

Once the backend splits into many services (user, catalog, order, review, recommendation...), the UI has to call many places to build one screen. A product detail page may need five services. If the frontend calls them directly:

- **Many round-trips from the user's device**, each over a slow, high-latency mobile network. Sequential calls make it worse.
- **Over-fetching**: a general API returns every field to every client; the mobile app downloads 50 fields to show 5.
- **Composition logic lives in the client**: joins, sorting and display calculations get rewritten in web, iOS and Android.
- **Security**: the browser must hold access tokens to call the services, and every service must be exposed to the internet.
- **Organizational coupling**: a frontend team wanting one more field must wait for the service team to prioritize it.

The "one general-purpose API for all clients" answer tends to produce a bloated API that bends to every client and serves none of them well. The **Backend for Frontend** pattern (popularized by Sam Newman) proposes the opposite: **each kind of user experience gets its own backend**, owned by the team building that UI.
:::

:::vi
## 2. Vị trí của BFF trong kiến trúc

Kiến trúc thường gặp gồm ba lớp, như sơ đồ dưới đây:
1. **API gateway** ở biên: TLS, WAF, rate limit, routing. Thường một cái, do team platform sở hữu.
2. **BFF**: một cho web, một cho mobile (hoặc chung cho iOS và Android nếu trải nghiệm giống nhau). Mỗi BFF do team frontend tương ứng sở hữu.
3. **Domain service**: sở hữu dữ liệu và quy tắc nghiệp vụ. Chỉ nhận traffic từ mạng nội bộ.

**Trách nhiệm của BFF:**
- **Aggregation**: gọi nhiều service downstream (song song khi được) và ghép kết quả thành một response cho một màn hình.
- **Shaping**: chọn trường, đổi tên, định dạng (ngày giờ, tiền tệ theo locale), phân trang theo kiểu giao diện cần.
- **Session và token**: trình duyệt chỉ giữ cookie phiên `HttpOnly`; BFF giữ access/refresh token (mục 6).
- **Xử lý đặc thù client**: app mobile cần payload nhỏ và hỗ trợ phiên bản app cũ; web cần dữ liệu cho SSR.
- **Bảo vệ downstream**: timeout, cache ngắn hạn, gộp request trùng.

**Không nên làm:**
- **Business logic cốt lõi** (tính giá, kiểm tra tồn kho, quy tắc phân quyền nghiệp vụ). Nếu logic nằm trong BFF web, BFF mobile sẽ phải sao chép, và hai bản sẽ lệch nhau.
- **Ghi dữ liệu trực tiếp vào database** của service khác.
- **Trở thành API công khai cho bên thứ ba**: đó là việc của API gateway hoặc public API có version.
:::
:::en
## 2. Where the BFF sits in the architecture

The common architecture has three layers, as in the diagram below:
1. An **API gateway** at the edge: TLS, WAF, rate limiting, routing. Usually one, owned by the platform team.
2. **BFFs**: one for web, one for mobile (or one shared by iOS and Android if the experience is the same). Each BFF is owned by the corresponding frontend team.
3. **Domain services**: own the data and business rules. They only accept traffic from the internal network.

**BFF responsibilities:**
- **Aggregation**: call several downstream services (in parallel where possible) and combine results into one response for one screen.
- **Shaping**: pick fields, rename, format (dates, locale-aware currency), paginate the way the UI needs.
- **Session and tokens**: the browser holds only an `HttpOnly` session cookie; the BFF holds access/refresh tokens (section 6).
- **Client-specific concerns**: mobile needs small payloads and support for old app versions; web needs data for SSR.
- **Protecting downstreams**: timeouts, short-lived caching, request coalescing.

**What it shouldn't do:**
- **Core business logic** (pricing, stock checks, business authorization rules). If it lives in the web BFF, the mobile BFF must copy it, and the copies will drift.
- **Write directly to another service's database**.
- **Become a public API for third parties**: that's the job of an API gateway or a versioned public API.
:::

```mermaid
flowchart LR
    W["Web browser"] --> G["API gateway: TLS, WAF, rate limit"]
    M["Mobile app"] --> G
    G --> BW["Web BFF (web team)"]
    G --> BM["Mobile BFF (mobile team)"]
    BW --> C["Catalog service"]
    BW --> P["Pricing service"]
    BW --> R["Review service"]
    BW --> REC["Recommendation service"]
    BM --> C
    BM --> P
    BM --> R
    S[("Session store: Redis")] --- BW
```

| | API Gateway | BFF | GraphQL gateway |
|---|---|---|---|
| Mục đích / Purpose | Cửa vào chung: auth, rate limit, routing / Shared entry: auth, rate limits, routing | Backend riêng cho một trải nghiệm / A backend per experience | Một schema chung, client tự chọn trường / One schema, clients pick fields |
| Số lượng / How many | Thường một / Usually one | Một cho mỗi loại client / One per client type | Thường một / Usually one |
| Sở hữu / Owner | Team platform | Team frontend của client đó / That client's frontend team | Team platform hoặc chung / Platform or shared |
| Logic ghép / Composition | Ít hoặc không / Little or none | Viết tay theo màn hình / Hand-written per screen | Resolver chung / Shared resolvers |

:::vi
Các khái niệm này không loại trừ nhau. GraphQL có thể là một cách hiện thực BFF (một schema GraphQL cho mỗi client) hoặc thay thế BFF khi các client có nhu cầu gần nhau. Meta-framework như Next.js thường đóng vai BFF cho web một cách tự nhiên ([Fullstack với Next.js](#/fullstack/middle/nextjs-fullstack)). Chi tiết API gateway ở [API gateway và service mesh](#/backend/senior/api-gateway); so sánh REST và GraphQL ở [REST vs GraphQL vs gRPC](#/backend/middle/api-styles).
:::
:::en
These concepts aren't mutually exclusive. GraphQL can be one way to implement a BFF (a GraphQL schema per client) or replace BFFs when clients have similar needs. Meta-frameworks like Next.js naturally act as a web BFF ([Fullstack with Next.js](#/fullstack/middle/nextjs-fullstack)). API gateways are covered in [API gateways and service meshes](#/backend/senior/api-gateway); REST vs GraphQL in [REST vs GraphQL vs gRPC](#/backend/middle/api-styles).
:::

:::vi
## 3. Phép tính round-trip: vì sao BFF làm trang nhanh hơn

Lợi ích về tốc độ của BFF đến từ việc **dời các round-trip từ mạng di động vào mạng nội bộ của data center**. Hãy làm phép tính với các con số giả định (chỉ để minh họa, đo hệ thống của bạn để có số thật): round-trip từ điện thoại tới data center là 150 ms; round-trip giữa BFF và service trong cùng data center là 2 ms; mỗi service xử lý mất 50 ms; trang cần 5 service, trong đó service thứ hai cần kết quả của service thứ nhất (cần `productId` chuẩn từ catalog để hỏi giá).

| Cách gọi | Cách tính | Tổng xấp xỉ |
|---|---|---|
| App gọi thẳng, tuần tự 5 service | 5 × (150 + 50) | 1000 ms |
| App gọi thẳng, song song tối đa (2 bước vì có phụ thuộc) | 2 × (150 + 50) | 400 ms |
| Qua BFF: 1 round-trip từ app, BFF gọi 2 bước trong data center | 150 + 2 × (2 + 50) | khoảng 254 ms |

Hai điều rút ra:
- Ngay cả khi client đã song song hóa tối đa, **mỗi bước phụ thuộc vẫn tốn một round-trip mạng di động**. BFF biến mỗi bước đó thành vài mili giây.
- Chi phí "thêm một hop" của BFF (vài mili giây trong data center) nhỏ hơn rất nhiều so với số round-trip tiết kiệm được. Lập luận này yếu đi khi client nằm gần backend (ví dụ SSR chạy cùng data center) và chỉ cần một service.

Payload cũng giảm: BFF chỉ trả các trường màn hình cần, nên ít byte hơn trên mạng di động và ít việc parse JSON hơn trên thiết bị yếu.
:::
:::en
## 3. The round-trip arithmetic: why a BFF makes pages faster

A BFF's speed benefit comes from **moving round-trips off the mobile network and into the data center's internal network**. Let's do the arithmetic with assumed numbers (illustrative only; measure your own system for real figures): a phone-to-data-center round-trip is 150 ms; a BFF-to-service round-trip within the data center is 2 ms; each service takes 50 ms to process; the page needs 5 services, and the second needs the first's result (a canonical `productId` from catalog before asking for the price).

| Approach | Calculation | Approximate total |
|---|---|---|
| App calls directly, 5 services sequentially | 5 × (150 + 50) | 1000 ms |
| App calls directly, maximally parallel (2 steps due to the dependency) | 2 × (150 + 50) | 400 ms |
| Via BFF: 1 round-trip from the app, BFF makes 2 steps in the data center | 150 + 2 × (2 + 50) | about 254 ms |

Two takeaways:
- Even when the client parallelizes as much as possible, **every dependent step still costs a mobile round-trip**. A BFF turns each of those steps into a few milliseconds.
- The BFF's "extra hop" (a few milliseconds in the data center) is much smaller than the round-trips it saves. The argument weakens when the client sits near the backend (e.g. SSR in the same data center) and needs only one service.

Payloads shrink too: the BFF returns only the fields the screen needs, so fewer bytes over the mobile network and less JSON parsing on weak devices.
:::

:::vi
## 4. Fan-out: đường đi của một request và độ trễ đuôi

Một endpoint BFF gọi N service. Đây là nơi thiết kế quyết định độ ổn định của cả trang. Khi `GET /bff/product/42` đến, các bước là:

1. **Xác thực phiên**: đọc cookie, tra session trong Redis, lấy access token và danh tính người dùng.
2. **Đặt deadline cho cả request** (ví dụ 800 ms). Mọi việc phía sau phải xong trong khoảng này, nếu không trả kết quả tốt nhất có được.
3. **Khởi chạy song song** các call không phụ thuộc nhau, mỗi call có **timeout riêng** nhỏ hơn deadline, và mang theo tín hiệu hủy (abort) của deadline chung.
4. **Phân loại kết quả**: phần **bắt buộc** (sản phẩm, giá) lỗi thì cả response lỗi; phần **tuỳ chọn** (review, gợi ý) lỗi thì thay bằng giá trị rỗng và đánh dấu `partial`.
5. **Định hình** response cho màn hình và trả về.
6. **Khi deadline hoặc timeout kích hoạt**, request đang chờ bị hủy, socket được giải phóng, và (nếu truyền deadline xuống) downstream biết để dừng việc vô ích.

Theo dõi một lần chạy với deadline 800 ms:

| Call | Loại | Timeout | Thời gian thật | Kết quả |
|---|---|---|---|---|
| catalog | bắt buộc | 500 ms | 120 ms | ✅ dữ liệu |
| pricing | bắt buộc | 500 ms | 180 ms | ✅ dữ liệu |
| reviews | tuỳ chọn | 300 ms | 90 ms | ✅ dữ liệu |
| recommendations | tuỳ chọn | 300 ms | đang chậm, 3000 ms | ⏱ hủy ở 300 ms → `[]`, `partial: true` |

Response trả về sau khoảng 300 ms thay vì 3 giây. Không có timeout, cả trang chờ service chậm nhất.

**Độ trễ đuôi (tail latency) bị khuếch đại.** Gọi song song thì thời gian = service chậm nhất. Nếu mỗi service có 1% request chậm (vượt p99 của nó), thì khi gọi 5 service song song, xác suất ít nhất một cái chậm xấp xỉ 1 − 0,99⁵ ≈ 4,9%. Tức là p99 của từng service trở thành khoảng p95 của trang. Fan-out càng rộng, đuôi càng dày: với 20 service, xác suất này xấp xỉ 18%. Đây là lý do timeout và phân loại bắt buộc/tuỳ chọn không phải tùy chọn ở BFF.

**Retry cẩn thận**: chỉ retry request idempotent, có giới hạn và jitter, và chỉ khi còn thời gian trong deadline. Retry ở nhiều tầng nhân số request lên rất nhanh (retry storm): 3 tầng, mỗi tầng thử 3 lần là tới 27 request cho một lời gọi gốc.

**Streaming**: với SSR, gửi phần bắt buộc trước, stream phần tuỳ chọn sau (React Suspense), thay vì chờ service chậm nhất.
:::
:::en
## 4. Fan-out: a request's path and tail latency

A BFF endpoint calls N services. This is where design determines the stability of the whole page. When `GET /bff/product/42` arrives, the steps are:

1. **Authenticate the session**: read the cookie, look up the session in Redis, get the access token and user identity.
2. **Set a deadline for the whole request** (e.g. 800 ms). Everything after must finish within it, or the best available result is returned.
3. **Launch independent calls in parallel**, each with its **own timeout** shorter than the deadline, carrying the shared deadline's abort signal.
4. **Classify results**: if a **required** part (product, price) fails, the whole response fails; if an **optional** part (reviews, recommendations) fails, substitute an empty value and mark it `partial`.
5. **Shape** the response for the screen and return it.
6. **When a deadline or timeout fires**, pending requests are aborted, sockets are freed, and (if the deadline is propagated) downstreams know to stop wasted work.

Follow one run with an 800 ms deadline:

| Call | Kind | Timeout | Actual time | Result |
|---|---|---|---|---|
| catalog | required | 500 ms | 120 ms | ✅ data |
| pricing | required | 500 ms | 180 ms | ✅ data |
| reviews | optional | 300 ms | 90 ms | ✅ data |
| recommendations | optional | 300 ms | currently slow, 3000 ms | ⏱ aborted at 300 ms → `[]`, `partial: true` |

The response returns after about 300 ms instead of 3 seconds. Without timeouts, the whole page waits for the slowest service.

**Tail latency is amplified.** In parallel, the time equals the slowest service. If each service has 1% slow requests (beyond its p99), then calling 5 in parallel, the chance at least one is slow is about 1 − 0.99⁵ ≈ 4.9%. So each service's p99 becomes roughly the page's p95. The wider the fan-out, the fatter the tail: with 20 services it's about 18%. That's why timeouts and the required/optional split aren't optional in a BFF.

**Retry carefully**: only retry idempotent requests, with a cap and jitter, and only if time remains in the deadline. Retries at several layers multiply load quickly (a retry storm): 3 layers each trying 3 times means up to 27 requests for one original call.

**Streaming**: with SSR, send the required part first and stream optional parts later (React Suspense), instead of waiting for the slowest service.
:::

```mermaid
sequenceDiagram
    participant A as "Browser / app"
    participant B as "Web BFF"
    participant C as Catalog
    participant P as Pricing
    participant R as Reviews
    participant X as Recommendations
    A->>B: GET /bff/product/42 with session cookie
    B->>B: load session, set 800 ms deadline
    par required
        B->>C: get product, timeout 500
        C-->>B: 120 ms ok
    and required
        B->>P: get price, timeout 500
        P-->>B: 180 ms ok
    and optional
        B->>R: summary, timeout 300
        R-->>B: 90 ms ok
    and optional
        B->>X: for product, timeout 300
        X--xB: aborted at 300 ms
    end
    B-->>A: shaped JSON, recommendations empty, partial true
```

```ts
// bff/routes/product-page.ts — aggregation with a deadline, required vs optional parts
import type { Request, Response } from 'express'

const PAGE_DEADLINE_MS = 800

async function call<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number, parent: AbortSignal) {
  // Abort on our own timeout OR when the whole page deadline fires
  const signal = AbortSignal.any([parent, AbortSignal.timeout(timeoutMs)])
  return fn(signal)
}

export async function productPage(req: Request, res: Response) {
  const deadline = AbortSignal.timeout(PAGE_DEADLINE_MS)
  const id = req.params.id
  const token = req.session.accessToken // tokens live in the BFF session, never in the browser

  const [product, price, reviews, recs] = await Promise.allSettled([
    call((s) => catalog.getProduct(id, { token, signal: s }), 500, deadline),
    call((s) => pricing.getPrice(id, req.user?.segment, { token, signal: s }), 500, deadline),
    call((s) => reviewsSvc.summary(id, { signal: s }), 300, deadline),
    call((s) => breakers.recommend.run(() => recommend.forProduct(id, { signal: s })), 300, deadline),
  ])

  // Required parts: fail the page
  if (product.status === 'rejected' || price.status === 'rejected') {
    return res.status(502).json({ error: 'PRODUCT_UNAVAILABLE' })
  }

  // Optional parts: degrade, and tell the client what is missing
  res.json({
    product: {
      id: product.value.id,
      title: product.value.title,
      images: product.value.images.slice(0, 6).map((i) => i.url), // shape for this screen only
    },
    price: { amount: price.value.amount, currency: price.value.currency },
    reviews: reviews.status === 'fulfilled' ? { avg: reviews.value.avg, count: reviews.value.count } : null,
    recommendations: recs.status === 'fulfilled' ? recs.value.slice(0, 8) : [],
    partial: [reviews, recs].some((r) => r.status === 'rejected'),
  })
}
```

:::vi
## 5. Circuit breaker, bulkhead và batching

Timeout bảo vệ **một** request. Nhưng khi service gợi ý hỏng hẳn, mỗi request vẫn phải chờ đủ 300 ms rồi mới bỏ cuộc, và trong 300 ms đó nó giữ một socket. Với hàng nghìn request mỗi giây, BFF tích lũy hàng trăm kết nối treo. **Circuit breaker** giải quyết bằng một state machine bọc quanh lời gọi tới mỗi downstream:

1. **Closed** (bình thường): mọi call đi qua; breaker đếm tỉ lệ lỗi/timeout trong một cửa sổ trượt.
2. Khi tỉ lệ lỗi vượt ngưỡng (ví dụ 50% trong 20 call gần nhất), breaker chuyển **Open**: mọi call **thất bại ngay lập tức** mà không gọi mạng. BFF trả phần tuỳ chọn rỗng tức thì, không tốn socket, và service đang hỏng có thời gian hồi phục thay vì bị dội thêm traffic.
3. Sau một khoảng nghỉ (ví dụ 30 giây), breaker chuyển **Half-open**: cho một vài call thử đi qua.
4. Call thử thành công thì về **Closed**; thất bại thì quay lại **Open** và nghỉ tiếp.

**Bulkhead** (vách ngăn, như khoang tàu): mỗi downstream có giới hạn kết nối hoặc số call đồng thời riêng. Service gợi ý chậm chỉ làm đầy khoang của nó; call tới catalog và pricing vẫn có chỗ. Không có bulkhead, một service chậm có thể chiếm hết connection pool chung và kéo sập mọi endpoint của BFF (cascading failure). Chi tiết ở [Resilience: retry, circuit breaker, timeout](#/backend/senior/resilience).

**Batching để tránh N+1 qua mạng.** Trang "đơn hàng của tôi" lấy 20 đơn, mỗi đơn cần tên người bán. Viết ngây thơ là 20 call tới service user. Kỹ thuật kiểu **DataLoader**:
1. Mỗi lần code gọi `userLoader.load(id)`, loader chỉ ghi id vào một hàng chờ và trả về một Promise.
2. Loader đợi đến cuối lượt hiện tại của event loop (sau khi mọi `load` trong cùng lượt đã được gọi).
3. Nó khử trùng các id, gọi **một** endpoint batch `GET /users?ids=...`, rồi resolve từng Promise bằng phần kết quả tương ứng.
4. Loader được tạo **mỗi request** để cache của nó không lẫn dữ liệu giữa người dùng.

Điều kiện: downstream phải có endpoint batch. Đây là một yêu cầu hợp lý mà team BFF đưa cho team service.
:::
:::en
## 5. Circuit breakers, bulkheads and batching

A timeout protects **one** request. But when the recommendation service is fully down, every request still waits the full 300 ms before giving up, holding a socket during that time. At thousands of requests per second, the BFF accumulates hundreds of hanging connections. A **circuit breaker** fixes this with a state machine wrapped around calls to each downstream:

1. **Closed** (normal): every call goes through; the breaker counts the error/timeout rate over a sliding window.
2. When the error rate crosses a threshold (e.g. 50% of the last 20 calls), the breaker goes **Open**: every call **fails immediately** without touching the network. The BFF returns the optional part empty instantly, uses no socket, and the failing service gets time to recover instead of more traffic.
3. After a cool-down (e.g. 30 seconds), the breaker goes **Half-open**: it lets a few trial calls through.
4. If the trials succeed, back to **Closed**; if they fail, back to **Open** for another cool-down.

**Bulkheads** (like a ship's compartments): each downstream gets its own connection or concurrency limit. A slow recommendation service only fills its own compartment; calls to catalog and pricing still have room. Without bulkheads, one slow service can take the whole shared connection pool and bring down every BFF endpoint (cascading failure). Details in [Resilience: retries, circuit breakers, timeouts](#/backend/senior/resilience).

**Batching to avoid N+1 over the network.** The "my orders" page loads 20 orders, each needing the seller's name. Written naively, that's 20 calls to the user service. A **DataLoader**-style technique:
1. Each time code calls `userLoader.load(id)`, the loader just records the id in a pending queue and returns a Promise.
2. The loader waits until the end of the current event loop turn (after every `load` in that turn has been called).
3. It dedupes the ids, makes **one** call to a batch endpoint `GET /users?ids=...`, then resolves each Promise with its part of the result.
4. A loader is created **per request** so its cache never mixes data between users.

Precondition: the downstream needs a batch endpoint. That's a reasonable requirement for the BFF team to give the service team.
:::

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: error rate over threshold in window
    Open --> HalfOpen: cool-down elapsed
    HalfOpen --> Closed: trial calls succeed
    HalfOpen --> Open: a trial call fails
    note right of Open
        calls fail fast, no network,
        optional data returned empty
    end note
```

:::vi
## 6. BFF và xác thực: luồng token handler

Nếu SPA gọi thẳng các service, access token phải nằm trong JavaScript (thường là `localStorage`), và một lỗi XSS đủ để đánh cắp token mang đi dùng ở nơi khác. BFF cho phép mẫu **token handler**: token không bao giờ tới trình duyệt. Luồng đăng nhập với một identity provider (IdP) qua OAuth/OIDC, theo sơ đồ dưới đây:

1. Người dùng bấm "Đăng nhập". Trình duyệt tới `GET /bff/login`.
2. BFF sinh `state` và PKCE verifier, lưu tạm vào session, redirect trình duyệt tới trang đăng nhập của IdP.
3. Người dùng đăng nhập ở IdP. IdP redirect về `GET /bff/callback?code=...&state=...`.
4. BFF kiểm tra `state`, đổi `code` (kèm PKCE verifier và client secret của BFF) lấy access token và refresh token, **ở phía server**.
5. BFF lưu token trong session store (Redis) và trả cho trình duyệt một cookie phiên `HttpOnly; Secure; SameSite=Lax`. JavaScript không đọc được cookie này.
6. Mỗi request sau: trình duyệt gửi cookie, BFF tra session, gắn access token vào call tới service.
7. Access token sắp hết hạn: BFF tự dùng refresh token để lấy token mới. Trình duyệt không biết gì.
8. Đăng xuất: BFF xoá session, thu hồi refresh token ở IdP nếu IdP hỗ trợ, xoá cookie.

XSS vẫn nguy hiểm (kẻ tấn công có thể gửi request trong phiên của nạn nhân khi trang đang mở), nhưng **không lấy được token** để dùng từ nơi khác sau đó. Đổi lại: vì giờ dùng cookie, BFF phải chống **CSRF** (SameSite, kiểm tra `Origin`, hoặc CSRF token cho request thay đổi dữ liệu), và BFF phải lưu session tập trung để scale ngang. Chi tiết luồng đăng nhập ở [Đăng nhập end-to-end](#/fullstack/junior/auth-end-to-end).

Một điểm quan trọng khi BFF gọi downstream: **truyền danh tính người dùng** (access token của người dùng hoặc claim đã ký), không dùng một service account toàn quyền. Downstream tự kiểm tra quyền trên dữ liệu của mình; BFF không phải là nơi duy nhất đứng giữa người dùng và dữ liệu.
:::
:::en
## 6. BFFs and authentication: the token handler flow

If the SPA calls services directly, access tokens must live in JavaScript (usually `localStorage`), and one XSS bug is enough to steal them for use elsewhere. A BFF enables the **token handler** pattern: tokens never reach the browser. The login flow with an identity provider (IdP) over OAuth/OIDC, following the diagram below:

1. The user clicks "Sign in". The browser goes to `GET /bff/login`.
2. The BFF generates a `state` and a PKCE verifier, stores them temporarily in the session, and redirects to the IdP's login page.
3. The user signs in at the IdP. The IdP redirects to `GET /bff/callback?code=...&state=...`.
4. The BFF checks `state` and exchanges the `code` (with the PKCE verifier and the BFF's client secret) for access and refresh tokens, **server-side**.
5. The BFF stores the tokens in a session store (Redis) and gives the browser an `HttpOnly; Secure; SameSite=Lax` session cookie. JavaScript can't read it.
6. On each later request: the browser sends the cookie, the BFF looks up the session and attaches the access token to service calls.
7. When the access token nears expiry, the BFF uses the refresh token to get a new one. The browser knows nothing.
8. Sign-out: the BFF deletes the session, revokes the refresh token at the IdP if supported, and clears the cookie.

XSS is still dangerous (an attacker can send requests in the victim's session while the page is open), but **can't steal tokens** to use from elsewhere later. The trade-off: since it now uses cookies, the BFF must defend against **CSRF** (SameSite, `Origin` checks, or CSRF tokens on state-changing requests), and it must store sessions centrally to scale horizontally. The login flow in detail is in [Authentication end to end](#/fullstack/junior/auth-end-to-end).

One important point when the BFF calls downstreams: **propagate the user's identity** (the user's access token or signed claims) rather than using an all-powerful service account. Downstreams check permissions on their own data; the BFF shouldn't be the only thing standing between users and data.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant F as BFF
    participant I as "Identity provider"
    participant S as "Session store"
    participant D as "Domain service"
    B->>F: GET /bff/login
    F->>B: redirect to IdP with state + PKCE challenge
    B->>I: sign in
    I->>B: redirect to /bff/callback with code
    B->>F: GET /bff/callback with code and state
    F->>I: exchange code + verifier for tokens
    I-->>F: access token + refresh token
    F->>S: store tokens under session id
    F-->>B: Set-Cookie session id, HttpOnly, Secure
    B->>F: GET /bff/orders with cookie only
    F->>S: load tokens
    F->>D: GET /orders with user access token
    D-->>F: orders for this user
    F-->>B: shaped JSON
```

:::vi
## 7. Quyết định ở quy mô hệ thống

**Một BFF hay nhiều BFF?** Nguyên tắc của Newman: một BFF cho mỗi **trải nghiệm**, không nhất thiết mỗi nền tảng. iOS và Android có giao diện gần giống nhau thì có thể chung một BFF "mobile". Web và mobile khác nhau nhiều (SSR, kích thước payload, vòng đời phiên bản) thì nên tách. Tách quá nhiều thì trùng lặp và tốn vận hành; gộp quá ít thì quay lại bài toán API đa năng.

**Ai sở hữu?** BFF hiệu quả nhất khi **team frontend sở hữu**: họ thêm trường, đổi hình dạng response mà không chờ ai. Điều này đòi hỏi team frontend có năng lực vận hành backend (on-call, observability, bảo mật), hoặc có platform team cung cấp khuôn mẫu sẵn (template service, thư viện client có sẵn timeout và breaker, dashboard).

**Trùng lặp giữa các BFF** là cái giá chấp nhận được với code ghép dữ liệu, nhưng không chấp nhận được với logic nghiệp vụ. Khi thấy hai BFF cùng tính một thứ, hãy đẩy nó xuống domain service, đừng tạo "thư viện BFF dùng chung" chứa logic nghiệp vụ.

**Chi phí:** thêm một hop mạng, thêm một service để deploy, giám sát, scale, thêm một chỗ có thể sập. Với hệ thống nhỏ, một monolith có API đã phục vụ tốt cho một web app thì BFF là thừa.

**Versioning cho mobile:** app mobile cũ sống rất lâu. BFF mobile phải giữ tương thích với các phiên bản app còn được hỗ trợ, có thể theo header phiên bản app. Đây là một trong những lý do mạnh nhất để có BFF mobile riêng: hấp thụ sự thay đổi của backend để app cũ không gãy.
:::
:::en
## 7. Decisions at system scale

**One BFF or several?** Newman's rule: one BFF per **experience**, not necessarily per platform. If iOS and Android have nearly the same UI, they can share a "mobile" BFF. If web and mobile differ a lot (SSR, payload size, version lifecycle), split them. Split too much and you get duplication and operational cost; too little and you're back to the general-purpose API.

**Who owns it?** A BFF works best when **the frontend team owns it**: they add fields and reshape responses without waiting on anyone. That requires the frontend team to be able to run a backend (on-call, observability, security), or a platform team providing templates (a service template, client libraries with timeouts and breakers built in, dashboards).

**Duplication between BFFs** is an acceptable price for composition code, but not for business logic. When two BFFs compute the same thing, push it down into a domain service; don't create a "shared BFF library" full of business logic.

**Cost:** an extra network hop, another service to deploy, monitor and scale, another thing that can go down. For a small system where a monolith with an API already serves one web app well, a BFF is overkill.

**Mobile versioning:** old mobile apps live a long time. The mobile BFF must stay compatible with every supported app version, possibly keyed on an app-version header. This is one of the strongest reasons for a dedicated mobile BFF: it absorbs backend changes so old apps don't break.
:::

:::vi
## 8. Failure mode và cách phòng

- **BFF phình thành monolith mới**: logic nghiệp vụ dần trôi vào BFF vì "sửa ở đây nhanh hơn". Phòng bằng quy tắc review rõ ràng: BFF chỉ ghép, định hình, xác thực phiên; quy tắc nghiệp vụ đi vào service.
- **Điểm lỗi đơn lẻ**: BFF sập là toàn bộ client sập. Chạy nhiều instance, stateless (session trong Redis hoặc cookie mã hoá), health check, autoscale.
- **Cascading failure**: một service downstream chậm làm cạn connection pool và event loop của BFF, kéo theo mọi endpoint khác. Phòng bằng timeout, bulkhead theo từng downstream, circuit breaker.
- **N+1 qua mạng**: gọi service user 20 lần cho 20 đơn hàng. Dùng endpoint batch và DataLoader.
- **Chiếm quyền quá rộng**: BFF dùng service account toàn quyền thay vì truyền danh tính người dùng, khiến một lỗi IDOR ở BFF thành lỗ hổng toàn hệ thống.
- **Retry storm**: retry ở client, BFF và downstream nhân số request khi hệ thống đang yếu.
- **Thiếu observability xuyên suốt**: khi trang chậm, không biết service nào gây ra. Bắt buộc có distributed tracing (truyền `traceparent`) từ BFF xuống mọi downstream, và metric theo từng downstream (tỉ lệ lỗi, p99, trạng thái breaker). Xem [Observability](#/backend/senior/observability).
:::
:::en
## 8. Failure modes and how to prevent them

- **The BFF grows into a new monolith**: business logic drifts in because "it's faster to fix here". Prevent it with clear review rules: the BFF only composes, shapes and handles sessions; business rules go into services.
- **Single point of failure**: the BFF goes down, every client goes down. Run multiple instances, keep it stateless (sessions in Redis or encrypted cookies), health checks, autoscaling.
- **Cascading failure**: one slow downstream exhausts the BFF's connection pool and event loop, dragging down every other endpoint. Prevent it with timeouts, per-downstream bulkheads and circuit breakers.
- **N+1 over the network**: calling the user service 20 times for 20 orders. Use batch endpoints and a DataLoader.
- **Over-broad privileges**: the BFF uses an all-powerful service account instead of propagating user identity, so one IDOR bug in the BFF becomes a system-wide hole.
- **Retry storms**: retries at the client, BFF and downstream multiply load while the system is already weak.
- **No end-to-end observability**: when a page is slow, nobody knows which service caused it. Distributed tracing (propagating `traceparent`) from the BFF to every downstream is mandatory, plus per-downstream metrics (error rate, p99, breaker state). See [Observability](#/backend/senior/observability).
:::

:::vi
## 9. Lộ trình chuyển đổi

**Từ SPA gọi thẳng nhiều service sang BFF:**
1. Dựng BFF như một reverse proxy trong suốt: frontend gọi BFF, BFF chuyển tiếp nguyên vẹn. Không đổi hành vi, nhưng đã có một điểm kiểm soát, nơi đặt tracing và metric.
2. Chuyển xác thực vào BFF: đổi từ token trong `localStorage` sang cookie phiên `HttpOnly`, BFF giữ token. Đây thường là lợi ích bảo mật lớn nhất và nên làm sớm.
3. Theo từng màn hình (bắt đầu từ màn hình nhiều round-trip nhất), viết endpoint ghép dữ liệu, chuyển frontend sang dùng nó, đo độ trễ trước và sau.
4. Thu hẹp phần proxy trong suốt dần, và đóng truy cập trực tiếp từ internet vào các service.

**Từ một API monolith "cho mọi client" sang BFF:** dùng mẫu **strangler fig**: BFF đứng trước monolith, ban đầu chuyển tiếp tất cả, sau đó từng endpoint đặc thù client được viết lại trong BFF, gọi monolith hoặc các service mới tách ra phía sau.

**Ngược lại, khi nào bỏ BFF?** Khi các client hội tụ về cùng nhu cầu và một GraphQL gateway phục vụ tốt cả hai, hoặc khi hệ thống thu gọn lại. Quyết định kiến trúc nên được ghi lại trong ADR cùng lý do để có thể xem lại khi bối cảnh đổi.
:::
:::en
## 9. Migration paths

**From an SPA calling many services directly to a BFF:**
1. Stand up the BFF as a transparent reverse proxy: the frontend calls the BFF, which forwards everything unchanged. No behaviour change, but you now have a control point for tracing and metrics.
2. Move authentication into the BFF: switch from tokens in `localStorage` to an `HttpOnly` session cookie, with the BFF holding tokens. Usually the biggest security win, so do it early.
3. Screen by screen (starting with the one with the most round-trips), write an aggregating endpoint, switch the frontend to it, and measure latency before and after.
4. Gradually shrink the transparent proxy, and close direct internet access to the services.

**From a monolithic "one API for every client" to BFFs:** use the **strangler fig** pattern: the BFF sits in front of the monolith, forwarding everything at first, then client-specific endpoints are rewritten in the BFF one by one, calling the monolith or newly extracted services behind it.

**Conversely, when do you remove a BFF?** When clients converge on the same needs and one GraphQL gateway serves them well, or when the system shrinks. Record architecture decisions in an ADR with the reasoning so they can be revisited when the context changes.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. BFF khác API gateway thế nào? Có cần cả hai không? / How is a BFF different from an API gateway? Do you need both?</summary>

:::vi
API gateway là cửa vào chung cho mọi traffic: TLS, xác thực cơ bản, rate limit, routing tới service. Nó thường do team platform sở hữu và gần như không có logic theo màn hình. BFF là backend riêng cho một trải nghiệm, do team frontend sở hữu, chứa logic ghép và định hình dữ liệu cho đúng giao diện đó, và thường quản lý phiên người dùng. Hệ thống vừa và lớn thường có cả hai: gateway ở biên, BFF phía sau cho từng loại client, rồi tới domain service. Hệ thống nhỏ có thể không cần cái nào, hoặc chỉ một meta-framework đóng vai BFF.
:::
:::en
An API gateway is the shared entry for all traffic: TLS, basic authentication, rate limiting, routing to services. It's usually owned by the platform team and has almost no screen-specific logic. A BFF is a backend for one experience, owned by the frontend team, containing composition and shaping logic for that UI, and usually managing user sessions. Mid-size and large systems often have both: a gateway at the edge, BFFs behind it per client type, then domain services. Small systems may need neither, or just a meta-framework acting as the BFF.
:::

</details>

<details>
<summary>Q2. Trang sản phẩm gọi 5 service qua BFF; service gợi ý thỉnh thoảng chậm 3 giây làm cả trang chậm. Bạn xử lý thế nào? / The product page calls 5 services through the BFF; the recommendation service is sometimes 3 seconds slow, slowing the whole page. What do you do?</summary>

:::vi
Gợi ý là dữ liệu tuỳ chọn, nên không được phép giữ cả trang. Tôi đặt deadline cho cả request và timeout riêng ngắn cho gợi ý, ví dụ 300 ms; hết thời gian thì trả danh sách rỗng và đánh dấu response là partial để giao diện ẩn phần đó hoặc tải lại sau ở client. Nếu dùng SSR, tôi stream phần bắt buộc trước và để phần gợi ý trong Suspense. Thêm circuit breaker để khi service gợi ý hỏng hàng loạt thì BFF thất bại nhanh mà không tốn socket, và bulkhead để nó không chiếm hết connection của các call khác. Song song, tôi dùng tracing để chứng minh với team gợi ý rằng p99 của họ đang ảnh hưởng tới trang, và thống nhất SLO cho dependency đó.
:::
:::en
Recommendations are optional data, so they mustn't hold up the page. I set a deadline for the whole request and a short timeout for recommendations, say 300 ms; on timeout I return an empty list and mark the response partial so the UI hides that section or reloads it client-side later. With SSR, I stream the required part first and put recommendations in Suspense. I add a circuit breaker so that when the recommendation service fails en masse the BFF fails fast without holding sockets, and a bulkhead so it can't take connections from other calls. In parallel, I use tracing to show the recommendation team that their p99 affects the page, and agree on an SLO for that dependency.
:::

</details>

<details>
<summary>Q3. Gọi 5 service song song, mỗi service có p99 là 200 ms. p99 của trang là bao nhiêu? / Calling 5 services in parallel, each with a p99 of 200 ms. What's the page's p99?</summary>

:::vi
Lớn hơn 200 ms, và không thể suy ra chính xác chỉ từ p99 của từng service vì cần cả phân phối. Điều suy ra được: một request của trang nhanh hơn 200 ms chỉ khi cả 5 call đều nhanh hơn 200 ms, xác suất xấp xỉ 0,99⁵ ≈ 95% nếu các service độc lập. Nghĩa là khoảng 5% request của trang vượt 200 ms, tức 200 ms là p95 của trang chứ không phải p99. p99 của trang nằm sâu hơn vào đuôi của các service. Hệ quả thiết kế: fan-out càng rộng thì đuôi càng dày, nên cần timeout, phân loại dữ liệu bắt buộc và tuỳ chọn, và đo p99 ở chính endpoint BFF thay vì suy ra từ downstream.
:::
:::en
More than 200 ms, and you can't compute it exactly from each service's p99 alone because you need the full distributions. What you can derive: a page request is under 200 ms only if all 5 calls are under 200 ms, which is about 0.99⁵ ≈ 95% if the services are independent. So about 5% of page requests exceed 200 ms, meaning 200 ms is the page's p95, not its p99. The page's p99 lies further into the services' tails. The design consequence: the wider the fan-out, the fatter the tail, so you need timeouts, a required/optional split, and to measure p99 at the BFF endpoint itself rather than infer it from downstreams.
:::

</details>

<details>
<summary>Q4. Vì sao BFF thường được dùng để cải thiện bảo mật xác thực trên web? / Why is a BFF often used to improve web authentication security?</summary>

:::vi
Nếu SPA gọi thẳng các service, access token phải nằm trong JavaScript, thường là `localStorage`, và một lỗi XSS là đủ để đánh cắp token, dùng từ bất kỳ đâu cho tới khi hết hạn. Với BFF theo mẫu token handler, BFF thực hiện luồng OAuth ở phía server, giữ access và refresh token trong session store, còn trình duyệt chỉ giữ cookie phiên `HttpOnly`, `Secure`, `SameSite`. BFF tự refresh token và gắn vào request tới service. XSS vẫn nguy hiểm vì kẻ tấn công có thể gửi request trong phiên của nạn nhân, nhưng không lấy được token mang đi nơi khác. Đổi lại phải chống CSRF vì giờ dùng cookie, và lưu phiên tập trung để scale được.
:::
:::en
If the SPA calls services directly, access tokens must live in JavaScript, usually `localStorage`, and one XSS bug suffices to steal them for use anywhere until they expire. With a BFF using the token handler pattern, the BFF runs the OAuth flow server-side and keeps access and refresh tokens in a session store, while the browser holds only an `HttpOnly`, `Secure`, `SameSite` session cookie. The BFF refreshes tokens and attaches them to service calls. XSS is still dangerous, since an attacker can send requests in the victim's session, but can't take tokens elsewhere. The trade-off is CSRF protection, since cookies are now used, and centrally stored sessions so it can scale.
:::

</details>

<details>
<summary>Q5. Sau một năm, BFF web của team chứa logic tính giá, khuyến mãi và phân quyền. Vấn đề là gì và bạn làm gì? / After a year, the team's web BFF contains pricing, promotion and permission logic. What's the problem and what do you do?</summary>

:::vi
BFF đã trở thành một monolith nghiệp vụ. Hệ quả là app mobile hoặc BFF khác phải sao chép logic đó và sẽ lệch, giá trên web và mobile khác nhau; logic phân quyền nằm ở lớp ghép thay vì ở service sở hữu dữ liệu nên dễ có lỗ hổng khi ai đó gọi service trực tiếp. Tôi sẽ liệt kê các phần logic nghiệp vụ trong BFF, ưu tiên theo rủi ro (phân quyền và giá trước), rồi chuyển từng phần xuống domain service phù hợp, giữ BFF gọi qua API mới, có test so sánh kết quả cũ và mới trong giai đoạn chuyển tiếp. Sau đó đặt quy ước kiến trúc và review: BFF chỉ ghép, định hình và quản lý phiên.
:::
:::en
The BFF has become a business monolith. As a result the mobile app or other BFFs must copy that logic and will drift, so web and mobile show different prices; permission logic sits in the composition layer instead of the service owning the data, inviting holes when someone calls the service directly. I'd inventory the business logic in the BFF, prioritize by risk (permissions and pricing first), and move each piece into the right domain service, with the BFF calling the new API and tests comparing old and new results during the transition. Then I'd set an architecture convention enforced in review: the BFF only composes, shapes and manages sessions.
:::

</details>

:::vi
## 11. Tóm tắt

- BFF là backend riêng cho một trải nghiệm người dùng, do team frontend sở hữu, đứng giữa API gateway và các domain service.
- Lợi ích tốc độ đến từ việc dời các round-trip phụ thuộc từ mạng di động vào data center, cộng payload vừa đủ cho màn hình.
- Mỗi request BFF: xác thực phiên, đặt deadline, gọi song song với timeout từng call, phân loại bắt buộc/tuỳ chọn, định hình rồi trả về.
- Fan-out khuếch đại độ trễ đuôi; circuit breaker thất bại nhanh khi downstream hỏng, bulkhead cô lập, DataLoader gộp N+1 thành một call batch.
- Mẫu token handler giữ token ở server, trình duyệt chỉ có cookie `HttpOnly`; đổi lại phải chống CSRF và truyền danh tính người dùng xuống downstream.
- BFF không chứa logic nghiệp vụ; failure mode chính là thành monolith mới, cascading failure, retry storm và thiếu tracing.
- Chuyển đổi dần: proxy trong suốt → chuyển xác thực → ghép theo từng màn hình → đóng truy cập trực tiếp.
:::
:::en
## 11. Summary

- A BFF is a backend for one user experience, owned by the frontend team, sitting between the API gateway and the domain services.
- The speed gain comes from moving dependent round-trips off the mobile network into the data center, plus payloads sized for the screen.
- Each BFF request: authenticate the session, set a deadline, call in parallel with per-call timeouts, split required/optional, shape and return.
- Fan-out amplifies tail latency; circuit breakers fail fast when a downstream is down, bulkheads isolate, and a DataLoader collapses N+1 into one batch call.
- The token handler pattern keeps tokens server-side with only an `HttpOnly` cookie in the browser; the trade-off is CSRF protection and propagating user identity downstream.
- A BFF holds no business logic; the main failure modes are becoming a new monolith, cascading failure, retry storms and missing tracing.
- Migrate gradually: transparent proxy → move auth → per-screen aggregation → close direct access.
:::
