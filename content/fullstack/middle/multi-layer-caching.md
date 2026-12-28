---
title_vi: "Cache nhiều tầng: trình duyệt, CDN, server, database"
title_en: "Multi-layer caching: browser, CDN, server, database"
summary_vi: "Một request có thể được trả lời từ bộ nhớ của React Query, cache HTTP của trình duyệt, CDN, cache trong RAM của server, Redis, hoặc buffer pool của database. Bài này đi theo một request qua từng tầng, giải thích cơ chế freshness, Age, revalidation bằng ETag, cache key và Vary, vòng đời query ở client, rồi dựng timeline độ cũ cộng dồn và thứ tự invalidation xuyên tầng."
summary_en: "A request can be answered from React Query's memory, the browser's HTTP cache, a CDN, the server's in-memory cache, Redis, or the database buffer pool. This follows one request through every layer, explains freshness, Age, ETag revalidation, cache keys and Vary, the client query lifecycle, then builds a timeline of how staleness adds up and the right order for invalidating across layers."
tags: caching, cdn, http, redis, react-query, performance, fullstack, interview
---

:::vi
## 1. Vấn đề: nhanh hơn, nhưng cũ ở đâu?

Cache là đánh đổi giữa **tốc độ/chi phí** và **độ mới của dữ liệu**. Ở hệ thống fullstack, dữ liệu đi qua nhiều tầng từ database đến màn hình, và mỗi tầng đều có thể giữ một bản sao:
:::
:::en
## 1. The problem: faster, but stale where?

Caching trades **speed/cost** against **data freshness**. In a fullstack system, data passes through many layers from database to screen, and each layer can keep a copy:
:::

| Tầng / Layer | Ví dụ / Examples | Cache gì / Caches what |
|---|---|---|
| Client app | React Query, SWR, Apollo cache, router cache | Dữ liệu đã fetch / Fetched data |
| Trình duyệt / Browser | HTTP cache, Service Worker | Response HTTP |
| CDN / Edge | Cloudflare, CloudFront, Fastly | Response HTTP công khai / Public HTTP responses |
| Server | LRU trong RAM / in-memory LRU, Redis | Kết quả query, object đã tính / Query results, computed objects |
| Database | Buffer pool, materialized view | Trang dữ liệu, kết quả tính sẵn / Data pages, precomputed results |

:::vi
Khi người dùng báo "tôi sửa rồi mà vẫn thấy cái cũ", câu hỏi đầu tiên là: **tầng nào đang giữ bản cũ?** Để trả lời, bạn cần biết mỗi tầng quyết định "còn dùng được" thế nào, và các tầng xếp chồng lên nhau ra sao. Chi tiết từng phía có ở các bài riêng: [HTTP cache và CDN cho frontend](#/frontend/middle/http-caching-frontend), [Chiến lược cache phía backend](#/backend/middle/caching-strategies), [Quản lý state với React Query](#/frontend/middle/state-management).
:::
:::en
When a user reports "I changed it but still see the old one", the first question is: **which layer holds the stale copy?** To answer it you need to know how each layer decides "still usable", and how the layers stack. Each side has its own detailed article: [HTTP caching and CDNs for the frontend](#/frontend/middle/http-caching-frontend), [Backend caching strategies](#/backend/middle/caching-strategies), [State management with React Query](#/frontend/middle/state-management).
:::

:::vi
## 2. Hành trình của một request qua các tầng

Người dùng mở trang sản phẩm, component gọi `useQuery(['product', 42])`. Đây là những gì xảy ra theo thứ tự, và mỗi bước có thể **dừng sớm** nếu tầng đó có bản còn dùng được:

1. **Cache của React Query** (bộ nhớ JS của tab). Có dữ liệu và còn "fresh" (chưa quá `staleTime`) thì trả ngay, **không có request nào**. Có nhưng đã "stale" thì vẫn trả ngay để hiển thị, đồng thời gọi `fetch` ở nền.
2. **HTTP cache của trình duyệt.** `fetch` không đi thẳng ra mạng mà hỏi cache HTTP trước. Có response còn fresh theo `Cache-Control` thì trả luôn (DevTools ghi "memory cache" hoặc "disk cache"). Có nhưng hết hạn và có `ETag` thì gửi request kèm `If-None-Match` để **revalidate**.
3. **CDN edge** gần người dùng nhất. Tra cache key (mặc định thường là host + URL). Hit và còn fresh theo `s-maxage` thì trả, kèm header `Age`. Miss thì chuyển request về origin.
4. **Server (origin).** Handler chạy, tra cache trong RAM của instance (L1), rồi Redis (L2).
5. **Database.** Nếu mọi tầng trên đều miss, query chạy. Ngay cả ở đây, trang dữ liệu có thể nằm sẵn trong **buffer pool** (RAM của database) nên không phải đọc đĩa.
6. **Đường về**: response đi ngược lại, và **mỗi tầng trên đường về tự quyết định có lưu bản sao không**, dựa trên header (`Cache-Control`) và cấu hình riêng. Redis được ghi bởi code của bạn; CDN và trình duyệt được ghi theo header; React Query luôn lưu.

Chi phí tương đối giảm dần khi đi ra ngoài: một hit ở React Query không tốn gì; một hit ở CDN tốn một round-trip tới edge gần; một miss xuống database tốn round-trip tới origin, mạng nội bộ và công sức của database. Đó là lý do muốn cache càng xa nguồn càng tốt, và cũng là lý do bản cũ thường nằm ở tầng ngoài cùng.
:::
:::en
## 2. One request's journey through the layers

A user opens a product page and a component calls `useQuery(['product', 42])`. Here's what happens, in order, and each step can **stop early** if that layer has a usable copy:

1. **React Query's cache** (the tab's JS memory). If data exists and is still "fresh" (within `staleTime`), it's returned immediately with **no request at all**. If it exists but is "stale", it's still returned for display while a background `fetch` starts.
2. **The browser HTTP cache.** `fetch` doesn't go straight to the network; it asks the HTTP cache first. A response still fresh per `Cache-Control` is returned directly (DevTools shows "memory cache" or "disk cache"). An expired one with an `ETag` triggers a request with `If-None-Match` to **revalidate**.
3. **The CDN edge** nearest the user. It looks up the cache key (by default usually host + URL). A hit still fresh per `s-maxage` is returned with an `Age` header. A miss forwards the request to the origin.
4. **The server (origin).** The handler runs, checks the instance's in-memory cache (L1), then Redis (L2).
5. **The database.** If every layer above missed, the query runs. Even here, the data pages may already be in the **buffer pool** (the database's RAM), avoiding a disk read.
6. **The way back**: the response travels back out, and **each layer on the way decides for itself whether to keep a copy**, based on headers (`Cache-Control`) and its own config. Redis is written by your code; the CDN and browser obey headers; React Query always stores.

Relative cost drops as you move outward: a React Query hit costs nothing; a CDN hit costs a round-trip to a nearby edge; a miss down to the database costs a round-trip to the origin, internal networking and database work. That's why you want caching as far from the source as possible, and also why the stale copy is usually in the outermost layer.
:::

```mermaid
sequenceDiagram
    participant Q as "React Query"
    participant H as "Browser HTTP cache"
    participant C as "CDN edge"
    participant S as "Server + Redis"
    participant D as Database
    Q->>Q: fresh entry? return, no request
    Q->>H: stale or missing, fetch /api/products/42
    H->>H: fresh per max-age? return
    H->>C: expired, GET with If-None-Match
    C->>C: fresh per s-maxage? return with Age
    C->>S: miss, forward to origin
    S->>S: L1 memory, then Redis
    S->>D: both missed, SELECT
    D-->>S: row (maybe from buffer pool)
    S-->>C: 200 or 304, Cache-Control, ETag
    C-->>H: store per s-maxage, return
    H-->>Q: store per max-age, return
```

:::vi
## 3. HTTP cache bên dưới: freshness, Age và revalidation

Trình duyệt và CDN đều là **HTTP cache** theo cùng một chuẩn (RFC 9111). Với mỗi response đã lưu, cache trả lời một câu hỏi: "bản này còn **fresh** không?".

1. **Freshness lifetime**: bản này được phép dùng bao lâu. Lấy từ `s-maxage` (chỉ cache dùng chung), rồi `max-age`, rồi `Expires`. Nếu không có header nào, chuẩn cho phép cache **tự đoán** (heuristic freshness), thường dựa trên khoảng thời gian kể từ `Last-Modified`. Đây là nguồn của nhiều bug "không đặt header mà vẫn bị cache": im lặng không có nghĩa là "đừng cache".
2. **Current age**: bản này đã bao nhiêu tuổi, tính từ lúc origin tạo ra, **cộng cả thời gian nó nằm ở các cache phía trước**. Đó là ý nghĩa của header `Age`: CDN gửi `Age: 40` nghĩa là response đã nằm ở CDN 40 giây.
3. **Còn fresh** khi current age nhỏ hơn freshness lifetime: dùng luôn, không hỏi ai.
4. **Hết hạn (stale)**: nếu có validator (`ETag` hoặc `Last-Modified`), cache gửi **conditional request**: `If-None-Match: "<etag>"`. Server so sánh: không đổi thì trả `304 Not Modified` **không có body**, cache làm mới thời hạn và dùng lại body cũ; đổi rồi thì trả `200` với body mới.
5. Nếu `stale-while-revalidate` cho phép, cache có thể trả bản stale **ngay** và revalidate ở nền, để người dùng không phải chờ.

Hãy theo dõi một URL có `Cache-Control: max-age=60` và `ETag: "v1"` trong trình duyệt:

| Thời điểm | Sự kiện | Cache quyết định | Mạng |
|---|---|---|---|
| t=0s | lần đầu tải | không có bản nào → gửi request | `200`, body đầy đủ, lưu lại |
| t=30s | tải lại | age 30 < 60 → fresh | không có request |
| t=90s | tải lại | age 90 > 60 → stale, có ETag | `If-None-Match: "v1"` → `304`, không body; reset age về 0 |
| t=100s | admin sửa dữ liệu | (cache không biết gì) | |
| t=120s | tải lại | age 30 < 60 → fresh | không có request: **người dùng thấy bản cũ** |
| t=160s | tải lại | stale → revalidate | `If-None-Match: "v1"` → `200` với `ETag: "v2"` |

Dòng t=120s là điều quan trọng nhất: **trong thời hạn fresh, không có cách nào để server "rút lại" bản đã nằm trong trình duyệt**. CDN thì còn purge được; trình duyệt thì không. Vì vậy `max-age` của trình duyệt cho dữ liệu hay đổi phải ngắn hoặc bằng 0, còn `no-cache` (luôn revalidate) là lựa chọn an toàn cho API: vẫn tiết kiệm băng thông nhờ `304`, nhưng không bao giờ trả bản cũ mà không hỏi.

Các directive cần thuộc:
- `max-age=N`: dùng lại trong N giây mà không hỏi server.
- `no-cache`: được lưu nhưng **phải revalidate** mỗi lần. Tên dễ gây hiểu lầm: nó không có nghĩa "không cache".
- `no-store`: không được lưu ở đâu cả. Dùng cho dữ liệu nhạy cảm.
- `private`: chỉ cache riêng (trình duyệt) được lưu; CDN và proxy dùng chung thì không.
- `public`: cache dùng chung được lưu, kể cả khi request có header `Authorization`.
- `s-maxage=N`: thời hạn riêng cho cache dùng chung, ghi đè `max-age` ở tầng đó.
- `immutable`: trong thời hạn fresh, đừng revalidate kể cả khi người dùng bấm reload (dùng cho file có hash trong tên).
:::
:::en
## 3. HTTP caching underneath: freshness, Age and revalidation

Browsers and CDNs are both **HTTP caches** following the same standard (RFC 9111). For each stored response, the cache answers one question: "is this copy still **fresh**?".

1. **Freshness lifetime**: how long the copy may be used. Taken from `s-maxage` (shared caches only), then `max-age`, then `Expires`. If none are present, the standard lets the cache **guess** (heuristic freshness), usually based on the time since `Last-Modified`. That's the source of many "I set no header and it still got cached" bugs: silence doesn't mean "don't cache".
2. **Current age**: how old the copy is since the origin produced it, **including time spent in caches upstream**. That's what the `Age` header means: a CDN sending `Age: 40` says the response has been at the CDN for 40 seconds.
3. **Fresh** while current age is below the freshness lifetime: use it, ask no one.
4. **Expired (stale)**: if there's a validator (`ETag` or `Last-Modified`), the cache sends a **conditional request**: `If-None-Match: "<etag>"`. The server compares: unchanged returns `304 Not Modified` with **no body**, and the cache renews the lifetime and reuses the old body; changed returns `200` with a new body.
5. If `stale-while-revalidate` allows it, the cache may return the stale copy **immediately** and revalidate in the background, so users don't wait.

Follow one URL with `Cache-Control: max-age=60` and `ETag: "v1"` in a browser:

| Time | Event | Cache decides | Network |
|---|---|---|---|
| t=0s | first load | nothing stored → send request | `200`, full body, stored |
| t=30s | reload | age 30 < 60 → fresh | no request |
| t=90s | reload | age 90 > 60 → stale, has ETag | `If-None-Match: "v1"` → `304`, no body; age reset to 0 |
| t=100s | admin edits the data | (cache knows nothing) | |
| t=120s | reload | age 30 < 60 → fresh | no request: **user sees the old copy** |
| t=160s | reload | stale → revalidate | `If-None-Match: "v1"` → `200` with `ETag: "v2"` |

The t=120s row is the key point: **within the fresh window, the server has no way to "recall" a copy sitting in a browser**. A CDN can be purged; a browser can't. So the browser `max-age` for frequently changing data must be short or zero, and `no-cache` (always revalidate) is the safe choice for APIs: you still save bandwidth through `304`s, but never return an old copy without asking.

Directives to know:
- `max-age=N`: reuse for N seconds without asking the server.
- `no-cache`: may be stored but **must be revalidated** every time. The name is misleading: it doesn't mean "don't cache".
- `no-store`: must not be stored anywhere. Use for sensitive data.
- `private`: only private caches (the browser) may store it, not CDNs or shared proxies.
- `public`: shared caches may store it, even if the request carried an `Authorization` header.
- `s-maxage=N`: a separate lifetime for shared caches, overriding `max-age` there.
- `immutable`: within the fresh window, don't revalidate even when the user hits reload (for hashed filenames).
:::

:::vi
## 4. CDN: cache dùng chung, cache key và purge

CDN khác trình duyệt ở một điểm then chốt: **một bản sao phục vụ mọi người dùng** gần edge đó. Lợi ích là origin chỉ nhận một request thay vì hàng nghìn; rủi ro là phục vụ nhầm dữ liệu của người này cho người khác.

**Cache key** quyết định hai request có dùng chung bản sao không. Mặc định thường là host + đường dẫn + query string (tùy nhà cung cấp có thể cấu hình bỏ bớt query param). Header `Vary` của response bổ sung header của request vào key: `Vary: Accept-Encoding` tách bản gzip và brotli; `Vary: Accept-Language` tách theo ngôn ngữ. `Vary: Cookie` gần như làm mỗi người dùng một key, nên tỉ lệ hit về gần 0. Nhiều CDN cho cấu hình cache key trực tiếp thay vì dựa vào `Vary`.

**Khi nhiều request cùng miss một lúc**: nhiều CDN có cơ chế gộp request (request collapsing): chỉ gửi một request về origin, các request khác chờ kết quả đó. Hành vi và tên gọi khác nhau theo nhà cung cấp, nên hãy kiểm tra tài liệu thay vì giả định; nếu không có, một bài viết hot vừa hết hạn có thể đổ hàng trăm request cùng lúc về origin.

**Purge (invalidation chủ động)**: xoá theo URL, theo prefix, hoặc theo **tag** (response gắn header tag, sau đó purge mọi response có tag `product-42`). Tên header tag và API purge là riêng của từng CDN. Purge thường **bất đồng bộ**: lệnh trả về ngay, nhưng có thể mất một khoảng thời gian để lan tới mọi edge.

**`Set-Cookie`**: một response cá nhân thường kèm `Set-Cookie`. Nếu CDN cache nó, mọi người nhận cùng cookie phiên của một người. Nhiều CDN mặc định không cache response có `Set-Cookie`, nhưng cấu hình "cache everything" có thể ghi đè điều đó.
:::
:::en
## 4. CDNs: a shared cache, cache keys and purging

A CDN differs from a browser in one crucial way: **one copy serves every user** near that edge. The benefit is that the origin gets one request instead of thousands; the risk is serving one person's data to another.

The **cache key** decides whether two requests share a copy. By default it's usually host + path + query string (some providers let you drop query params). The response's `Vary` header adds request headers to the key: `Vary: Accept-Encoding` separates gzip and brotli copies; `Vary: Accept-Language` splits by language. `Vary: Cookie` effectively gives each user their own key, driving the hit rate to near zero. Many CDNs let you configure the cache key directly instead of relying on `Vary`.

**When many requests miss at once**: many CDNs collapse requests: only one goes to the origin while the others wait for its result. Behaviour and naming differ by provider, so check the docs rather than assume; without it, a hot article that just expired can send hundreds of simultaneous requests to the origin.

**Purge (explicit invalidation)**: evict by URL, by prefix, or by **tag** (responses carry a tag header, and later you purge everything tagged `product-42`). The tag header name and purge API are provider-specific. Purges are usually **asynchronous**: the call returns immediately, but propagation to every edge can take a while.

**`Set-Cookie`**: personal responses often carry `Set-Cookie`. If the CDN caches one, everyone receives one person's session cookie. Many CDNs don't cache responses with `Set-Cookie` by default, but a "cache everything" setting can override that.
:::

:::vi
## 5. Server cache và client cache

**Server cache** có hai dạng: cache trong RAM của từng instance (nhanh nhất, nhưng mỗi instance một bản, không đồng bộ với nhau, mất khi restart) và cache phân tán như Redis (chung cho mọi instance, tốn một round-trip mạng). Mô hình phổ biến là **cache-aside**:
1. Đọc key trong cache.
2. Hit: trả về.
3. Miss: đọc database, ghi kết quả vào cache với TTL, trả về.
4. Khi ghi dữ liệu: cập nhật database **rồi xoá key** (không cập nhật key, để tránh hai request ghi đè nhau theo thứ tự sai).

Khi một key hot hết hạn, hàng trăm request có thể cùng miss và cùng đập vào database (**cache stampede**). Cách chống: khóa để chỉ một request nạp lại, TTL có ngẫu nhiên (jitter), hoặc làm mới sớm trước khi hết hạn. Chi tiết ở [Chiến lược cache](#/backend/middle/caching-strategies) và [Caching với Redis](#/backend/junior/caching-basics).

**Client cache (React Query, từ v5)**: mỗi query đi qua một vòng đời rõ ràng:
1. **fetching** lần đầu, chưa có dữ liệu.
2. **fresh**: có dữ liệu và chưa quá `staleTime` (mặc định là 0, tức là stale ngay). Không refetch trong trạng thái này.
3. **stale**: vẫn hiển thị, nhưng sẽ refetch ở nền khi có "trigger": component mount lại, cửa sổ được focus lại, mạng kết nối lại, hoặc gọi `invalidateQueries`.
4. **inactive**: không còn component nào dùng query. Dữ liệu vẫn được giữ trong `gcTime` (mặc định 5 phút; ở v4 tên là `cacheTime`), để quay lại trang thì hiện ngay.
5. Hết `gcTime` thì bị **dọn khỏi bộ nhớ**.

Hiểu vòng đời này giải thích vì sao "chuyển tab rồi quay lại thì thấy request bay lên" (refetch on focus khi stale), và vì sao đặt `staleTime` hợp lý giảm đáng kể số request mà không phải bỏ tính năng.
:::
:::en
## 5. Server cache and client cache

**Server caches** come in two forms: a per-instance in-memory cache (fastest, but each instance has its own copy, unsynchronized and lost on restart) and a distributed cache like Redis (shared by all instances, costing a network round-trip). The common pattern is **cache-aside**:
1. Read the key from the cache.
2. Hit: return it.
3. Miss: read the database, write the result to the cache with a TTL, return it.
4. On writes: update the database **then delete the key** (rather than updating it, to avoid two writers overwriting each other in the wrong order).

When a hot key expires, hundreds of requests can miss together and hammer the database (a **cache stampede**). Defences: a lock so only one request reloads, randomized TTLs (jitter), or refreshing early before expiry. Details in [Caching strategies](#/backend/middle/caching-strategies) and [Caching with Redis](#/backend/junior/caching-basics).

**Client cache (React Query, v5)**: each query goes through a clear lifecycle:
1. **fetching** the first time, no data yet.
2. **fresh**: has data within `staleTime` (default 0, i.e. stale immediately). No refetch in this state.
3. **stale**: still displayed, but refetched in the background on a "trigger": the component remounts, the window regains focus, the network reconnects, or `invalidateQueries` is called.
4. **inactive**: no component uses the query any more. The data is kept for `gcTime` (default 5 minutes; called `cacheTime` in v4), so returning to the page shows it instantly.
5. After `gcTime` it's **garbage-collected**.

This lifecycle explains why "switching tabs and coming back fires a request" (refetch on focus when stale), and why a sensible `staleTime` cuts requests significantly without giving up features.
:::

```mermaid
stateDiagram-v2
    [*] --> Fetching: first useQuery
    Fetching --> Fresh: data arrives
    Fresh --> Stale: staleTime elapsed
    Stale --> Fetching: mount, focus, reconnect, invalidate
    Fresh --> Inactive: last observer unmounts
    Stale --> Inactive: last observer unmounts
    Inactive --> Fresh: observer returns, data still fresh
    Inactive --> Stale: observer returns, data stale
    Inactive --> [*]: gcTime elapsed, removed
```

:::vi
## 6. Chọn chiến lược theo loại dữ liệu

Không có một cấu hình cache cho cả ứng dụng. Phân loại dữ liệu trước, rồi đặt header và TTL cho từng loại:
:::
:::en
## 6. Choose a strategy per type of data

There's no single cache config for a whole app. Classify the data first, then set headers and TTLs per type:
:::

| Loại / Type | Ví dụ / Example | Cache-Control | Ghi chú / Notes |
|---|---|---|---|
| Asset có hash / Hashed assets | `app.3f9a1c.js`, ảnh / images | `public, max-age=31536000, immutable` | Đổi nội dung là đổi tên file / New content means a new filename |
| HTML / entry | `index.html`, trang SSR / SSR pages | `no-cache` hoặc `s-maxage` ngắn / or short `s-maxage` | Để bản deploy mới tới người dùng ngay / So new deploys reach users |
| Dữ liệu công khai / Public data | Danh mục sản phẩm, bài viết / Catalog, articles | `public, max-age=0, s-maxage=60, stale-while-revalidate=300` | Cache ở CDN, purge khi sửa / Cache at CDN, purge on edit |
| Dữ liệu cá nhân / Personal data | Giỏ hàng, hồ sơ / Cart, profile | `private, no-cache` | Không bao giờ để CDN cache / Never let a CDN cache it |
| Nhạy cảm / Sensitive | Thông tin thanh toán, token / Payment info, tokens | `no-store` | Không lưu ở đâu / Not stored anywhere |

```ts
// Express: set headers per kind of response
import express from 'express'
const app = express()

// Hashed build assets: cache forever
app.use('/assets', express.static('dist/assets', { immutable: true, maxAge: '1y' }))

// Public, shared data: short CDN cache + serve stale while refreshing
app.get('/api/products/:id', async (req, res) => {
  const product = await getProductCached(req.params.id) // server-side cache-aside (Redis)
  res.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
  res.set('Cache-Tag', `product-${product.id}`) // tag-based purge; header name is CDN-specific
  res.json(product) // Express adds a weak ETag by default, enabling 304 responses
})

// Personal data: browser may keep it but must revalidate; CDN must not store it
app.get('/api/me/cart', requireUser, async (req, res) => {
  res.set('Cache-Control', 'private, no-cache')
  res.json(await getCart(req.user.id))
})
```

```ts
// Server-side cache-aside with Redis, plus explicit invalidation on write
const TTL_SECONDS = 300

export async function getProductCached(id: string) {
  const key = `product:v2:${id}` // version the key format so a schema change doesn't read old shapes
  const hit = await redis.get(key)
  if (hit) return JSON.parse(hit)
  const product = await db.product.findUniqueOrThrow({ where: { id } })
  const ttl = TTL_SECONDS + Math.floor(Math.random() * 30) // jitter: hot keys don't all expire together
  await redis.set(key, JSON.stringify(product), 'EX', ttl)
  return product
}

export async function updateProduct(id: string, data: ProductUpdate) {
  const product = await db.product.update({ where: { id }, data })
  // Invalidate from the inside out: server cache first, then the CDN
  await redis.del(`product:v2:${id}`)
  await cdn.purgeTags([`product-${id}`]) // provider-specific API, often async
  return product
}
```

```tsx
// Client: React Query cache, invalidated after the mutation
const { data } = useQuery({
  queryKey: ['product', id],
  queryFn: () => fetchProduct(id),
  staleTime: 30_000, // don't refetch for 30s
})

const qc = useQueryClient()
const save = useMutation({
  mutationFn: (input: ProductUpdate) => updateProductApi(id, input),
  onSuccess: (updated) => {
    qc.setQueryData(['product', id], updated) // show the server's answer immediately
    qc.invalidateQueries({ queryKey: ['products'] }) // lists containing it refetch
  },
})
```

:::vi
## 7. Độ cũ cộng dồn: một timeline cụ thể

Điều hay bị bỏ qua nhất: **TTL của các tầng cộng dồn**, vì mỗi tầng tính thời hạn từ lúc **nó** nhận được bản sao, không phải từ lúc dữ liệu thay đổi. Cấu hình: Redis TTL 300 giây, CDN `s-maxage=60`, trình duyệt `max-age=0` (luôn hỏi CDN), React Query `staleTime` 30 giây. Giả sử luồng sửa **quên xoá cache** (trường hợp xấu nhất):

| Thời điểm | Sự kiện | Redis | CDN | Client |
|---|---|---|---|---|
| t=0 | khách A xem, Redis nạp giá 100 | giá 100, hết hạn t=300 | | |
| t=10 | admin sửa giá thành 120 (DB = 120) | vẫn 100 | | |
| t=299 | khách B xem: CDN miss, origin đọc Redis | 100 (còn 1 giây) | lưu 100, fresh tới t=359 | |
| t=358 | khách B quay lại trang | | hit, trả 100 | lưu 100, fresh tới t=388 |
| t=388 | React Query của B hết fresh | | | refetch: CDN đã stale ở t=359 nên gọi origin, Redis đã hết hạn, đọc DB → 120 |

Khách B thấy giá cũ tới khoảng **378 giây** sau khi admin sửa: gần như tổng `300 + 60 + 30`, không phải 30 giây như dev frontend nghĩ. Thêm `stale-while-revalidate=300` ở CDN thì có thể thêm tới 5 phút nữa.

Hệ quả thiết kế:
- **Xác định độ cũ chấp nhận được theo nghiệp vụ** (giá ở trang danh mục: 1 phút? tồn kho ở bước thanh toán: 0), rồi chia ngân sách đó cho các tầng sao cho tổng không vượt.
- **Invalidate chủ động** thay vì chỉ dựa vào TTL, nhưng vẫn giữ TTL làm lưới an toàn cho trường hợp invalidation thất bại.
- **Dữ liệu cần chính xác tuyệt đối thì đọc thẳng nguồn**: giá và tồn kho tại bước thanh toán đọc từ database (primary), dù trang danh mục có cache.
:::
:::en
## 7. Staleness adds up: a concrete timeline

The most overlooked point: **TTLs across layers add up**, because each layer counts its lifetime from when **it** received the copy, not from when the data changed. Configuration: Redis TTL 300 seconds, CDN `s-maxage=60`, browser `max-age=0` (always asks the CDN), React Query `staleTime` 30 seconds. Assume the update path **forgets to invalidate** (the worst case):

| Time | Event | Redis | CDN | Client |
|---|---|---|---|---|
| t=0 | customer A views, Redis loads price 100 | price 100, expires t=300 | | |
| t=10 | admin changes price to 120 (DB = 120) | still 100 | | |
| t=299 | customer B views: CDN miss, origin reads Redis | 100 (1 second left) | stores 100, fresh until t=359 | |
| t=358 | customer B returns to the page | | hit, returns 100 | stores 100, fresh until t=388 |
| t=388 | B's React Query entry goes stale | | | refetch: CDN went stale at t=359 so it asks the origin, Redis has expired, reads DB → 120 |

Customer B sees the old price for about **378 seconds** after the admin's edit: nearly the sum `300 + 60 + 30`, not the 30 seconds the frontend dev had in mind. Add `stale-while-revalidate=300` at the CDN and it can be up to 5 more minutes.

Design consequences:
- **Define acceptable staleness per business need** (catalog price: 1 minute? stock at checkout: 0), then split that budget across layers so the total stays within it.
- **Invalidate explicitly** rather than relying only on TTLs, but keep TTLs as a safety net for when invalidation fails.
- **Data that must be exact is read from the source**: price and stock at checkout come from the database (primary), even if the catalog page is cached.
:::

:::vi
## 8. Invalidation xuyên tầng: thứ tự quyết định đúng sai

Khi có invalidation chủ động, **thứ tự** giữa các tầng quan trọng. Quy tắc: **từ trong ra ngoài**, tức là xoá tầng gần nguồn trước (Redis), rồi mới tới tầng xa (CDN), cuối cùng là client.

Vì sao? Sơ đồ dưới đây cho thấy chuyện gì xảy ra nếu làm ngược: purge CDN trước, xoá Redis sau. Giữa hai lệnh có một khe hở nhỏ. Nếu có một request khách đến đúng lúc đó, CDN (vừa bị purge) gọi origin, origin đọc Redis (chưa bị xoá) và trả giá cũ, CDN lưu lại giá cũ thêm 60 giây. Purge coi như vô ích. Khe hở nhỏ, nhưng với trang có lưu lượng cao, gần như chắc chắn sẽ có request rơi vào đó.

Ngay cả khi làm đúng thứ tự, vẫn còn race giữa "ghi DB" và "đọc rồi ghi lại cache" ở tầng server (một request đọc DB cũ ngay trước khi bạn ghi, rồi ghi bản cũ vào Redis sau khi bạn xoá). TTL là lưới an toàn cho trường hợp này; một số hệ thống xoá key lần hai sau một khoảng ngắn (delayed double delete).

Các kỹ thuật bổ sung:
- **Read-your-writes**: người vừa sửa phải thấy ngay thay đổi của mình. Trả dữ liệu mới trong response của mutation và ghi thẳng vào cache client (`setQueryData`), thay vì dựa vào việc fetch lại qua các tầng cache. Với read replica, đọc từ primary trong một khoảng ngắn sau khi ghi. Xem [Replication và consistency](#/backend/senior/consistency-replication).
- **Version trong key hoặc URL** thay vì xoá: đổi `product:v2:` thành `v3:` khi đổi format, hoặc thêm `?v=<updatedAt>` vào URL ảnh. URL mới là cache key mới, nên không có bản cũ nào để dọn; bản cũ tự hết hạn.
- **Invalidation qua event**: khi dữ liệu được sửa ở nhiều nơi, phát một sự kiện "product 42 changed" để một consumer duy nhất làm việc xoá cache theo đúng thứ tự, thay vì rải lệnh xoá khắp codebase.
:::
:::en
## 8. Invalidating across layers: order decides correctness

With explicit invalidation, the **order** between layers matters. The rule: **inside out**, i.e. clear the layer nearest the source first (Redis), then the outer layer (CDN), and the client last.

Why? The diagram below shows what happens the other way round: purge the CDN first, delete Redis second. There's a small gap between the two calls. If a customer request lands in that gap, the CDN (just purged) asks the origin, the origin reads Redis (not yet deleted) and returns the old price, and the CDN stores the old price for another 60 seconds. The purge was wasted. The gap is small, but on a busy page some request almost certainly lands in it.

Even in the right order, there's still a race at the server between "write DB" and "read then re-fill cache" (a request reads the old DB row just before your write, then writes that old value into Redis after your delete). TTLs are the safety net for this; some systems delete the key a second time after a short delay (delayed double delete).

Additional techniques:
- **Read-your-writes**: the person who just edited must see their change immediately. Return the new data in the mutation response and write it straight into the client cache (`setQueryData`) instead of relying on a refetch through the cache layers. With read replicas, read from the primary for a short window after a write. See [Replication and consistency](#/backend/senior/consistency-replication).
- **Version keys or URLs** instead of deleting: change `product:v2:` to `v3:` when the format changes, or add `?v=<updatedAt>` to image URLs. A new URL is a new cache key, so there's no old copy to clean up; old copies expire on their own.
- **Event-driven invalidation**: when data is edited in many places, emit a "product 42 changed" event so a single consumer performs the invalidation in the right order, instead of scattering delete calls across the codebase.
:::

```mermaid
sequenceDiagram
    participant A as "Admin update"
    participant C as CDN
    participant U as Customer
    participant S as "Origin + Redis"
    A->>S: UPDATE price in DB
    A->>C: purge product-42 (wrong order)
    U->>C: GET /api/products/42
    C->>S: miss after purge, forward
    S-->>C: Redis still has old price
    C->>C: store old price for 60s
    A->>S: DEL product key in Redis (too late)
    Note over C,U: CDN keeps serving the old price despite the purge
```

:::vi
## 9. Debug: tầng nào đang trả lời?

- **DevTools → Network**: cột Size ghi "(memory cache)" hoặc "(disk cache)" nghĩa là trình duyệt tự trả, không có request nào ra mạng. Status `304` nghĩa là đã revalidate. Xem header response: `Cache-Control`, `ETag`, `Age`.
- **Header `Age`**: số giây response đã nằm trong cache dùng chung. `Age` lớn nghĩa là CDN đang phục vụ bản cũ.
- **Header riêng của CDN** (dạng `X-Cache: HIT/MISS`, `CF-Cache-Status`...) cho biết hit hay miss tại edge. Tên header khác nhau theo nhà cung cấp.
- **Bỏ qua từng tầng**: gọi thẳng origin (bỏ qua CDN), `curl` không có cache client, kiểm tra Redis bằng `GET key` và `TTL key`, query database trực tiếp. Tầng đầu tiên trả dữ liệu mới là tầng ngay sau tầng có vấn đề.
- **React Query Devtools** hiển thị trạng thái fresh/stale/inactive của từng query.
- **Thêm header debug ở server** (ví dụ `X-App-Cache: hit`) trong môi trường không phải production.
:::
:::en
## 9. Debugging: which layer is answering?

- **DevTools → Network**: a Size column of "(memory cache)" or "(disk cache)" means the browser answered itself, no network request. Status `304` means it revalidated. Check response headers: `Cache-Control`, `ETag`, `Age`.
- **The `Age` header**: seconds the response has spent in a shared cache. A large `Age` means the CDN is serving an old copy.
- **CDN-specific headers** (like `X-Cache: HIT/MISS`, `CF-Cache-Status`...) tell you whether the edge hit or missed. Header names vary by provider.
- **Bypass layers one at a time**: call the origin directly (skip the CDN), `curl` with no client cache, check Redis with `GET key` and `TTL key`, query the database directly. The first layer that returns fresh data is right after the faulty one.
- **React Query Devtools** shows each query's fresh/stale/inactive state.
- **Add a debug header on the server** (e.g. `X-App-Cache: hit`) outside production.
:::

:::vi
## 10. Lỗi hay gặp

- **CDN cache response có dữ liệu cá nhân**: một API trả giỏ hàng có `Cache-Control: public` hoặc CDN được cấu hình "cache everything", và người dùng B thấy giỏ hàng của A. Đây là sự cố bảo mật, không chỉ là bug. Response cá nhân phải `private` hoặc `no-store`, và cẩn thận với response có `Set-Cookie`.
- **Không đặt header nào** rồi nghĩ là không bị cache, trong khi cache được phép tự đoán thời hạn.
- **Nhầm `no-cache` là "không cache"**, dùng nó cho dữ liệu nhạy cảm thay vì `no-store`.
- **Cache lâu `index.html`**, người dùng không thấy bản deploy mới.
- **Không có invalidation**, chỉ dựa vào TTL, rồi đặt TTL rất ngắn và mất gần hết lợi ích của cache.
- **Invalidate sai thứ tự** (purge CDN trước khi xoá Redis).
- **Cache trong RAM của từng instance** cho dữ liệu hay đổi: mỗi instance trả một phiên bản khác nhau, người dùng refresh thấy dữ liệu "nhảy" qua lại.
- **`Vary` sai**: thiếu `Vary` khi response đổi theo header (ví dụ ngôn ngữ) làm người dùng nhận nhầm phiên bản; thừa `Vary: Cookie` làm cache vô dụng.
- **Cache response lỗi**: một response 500 hoặc rỗng bị cache và phục vụ cho mọi người đến khi hết hạn.
:::
:::en
## 10. Common mistakes

- **A CDN caching personal data**: a cart API returns `Cache-Control: public`, or the CDN is set to "cache everything", and user B sees user A's cart. That's a security incident, not just a bug. Personal responses must be `private` or `no-store`, and be careful with responses that carry `Set-Cookie`.
- **Sending no header at all** and assuming nothing is cached, while caches are allowed to guess a lifetime.
- **Mistaking `no-cache` for "don't cache"** and using it for sensitive data instead of `no-store`.
- **Caching `index.html` for a long time**, so users don't see new deploys.
- **No invalidation**, relying only on TTL, then setting TTLs so short that most of the benefit is gone.
- **Invalidating in the wrong order** (purging the CDN before deleting from Redis).
- **Per-instance in-memory caches** for frequently changing data: each instance returns a different version, and data "flips" back and forth on refresh.
- **Wrong `Vary`**: missing `Vary` when the response depends on a header (e.g. language) serves users the wrong variant; an unnecessary `Vary: Cookie` makes the cache useless.
- **Caching error responses**: a 500 or empty response gets cached and served to everyone until it expires.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Admin sửa giá sản phẩm nhưng khách vẫn thấy giá cũ vài phút. Bạn điều tra thế nào? / An admin updates a product's price but customers see the old price for minutes. How do you investigate?</summary>

:::vi
Tôi đi từ ngoài vào trong. Mở DevTools xem response có đến từ cache trình duyệt không và header `Cache-Control`, `Age` là gì. Nếu `Age` lớn hoặc header của CDN báo HIT, CDN đang giữ bản cũ: kiểm tra `s-maxage`, `stale-while-revalidate` và việc purge sau khi sửa. Gọi thẳng origin: nếu vẫn cũ thì kiểm tra Redis key và TTL còn lại; nếu Redis cũ thì luồng cập nhật quên xoá cache. Nếu Redis đúng nhưng response cũ, có thể là cache trong RAM ở một instance hoặc đọc từ replica bị lag. Cuối cùng xem client: React Query `staleTime`. Sau khi tìm ra, tôi sửa luồng invalidation theo thứ tự từ trong ra ngoài và tính lại tổng độ cũ, vì TTL các tầng cộng dồn. Riêng giá ở bước thanh toán luôn đọc từ database.
:::
:::en
I work from the outside in. Open DevTools to see if the response came from the browser cache and check `Cache-Control` and `Age`. If `Age` is large or the CDN header says HIT, the CDN holds the old copy: check `s-maxage`, `stale-while-revalidate` and whether we purge on update. Call the origin directly: if it's still old, check the Redis key and its remaining TTL; if Redis is stale, the update path forgot to invalidate. If Redis is right but the response isn't, it may be an in-memory cache on one instance or a lagging read replica. Finally, the client: React Query's `staleTime`. Once found, I fix the invalidation flow to go inside-out and recompute total staleness, since TTLs add up across layers. Price at checkout is always read from the database regardless.
:::

</details>

<details>
<summary>Q2. Giải thích Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300 / Explain Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300</summary>

:::vi
`public` cho phép cả cache dùng chung như CDN lưu. `max-age=0` nghĩa là trình duyệt coi nó hết hạn ngay, nên lần sau phải revalidate (có ETag thì thường nhận `304`). `s-maxage=60` ghi đè cho cache dùng chung: CDN được phục vụ bản này trong 60 giây mà không hỏi origin. `stale-while-revalidate=300` cho phép, sau 60 giây đó, tiếp tục phục vụ bản cũ thêm tối đa 300 giây trong khi lấy bản mới ở nền, nên người dùng không phải chờ origin. Kết quả: người dùng gần như luôn được trả lời từ edge, dữ liệu có thể cũ tới vài phút, phù hợp cho dữ liệu công khai như danh mục sản phẩm, kèm purge khi sửa.
:::
:::en
`public` allows shared caches like CDNs to store it. `max-age=0` means the browser treats it as expired immediately, so it must revalidate next time (with an ETag that's usually a `304`). `s-maxage=60` overrides that for shared caches: the CDN may serve it for 60 seconds without asking the origin. `stale-while-revalidate=300` lets it keep serving the stale copy for up to 300 more seconds after that while fetching a fresh one in the background, so users don't wait on the origin. Net effect: users are almost always served from the edge, with data possibly a few minutes old, which suits public data like a product catalog, combined with purging on edit.
:::

</details>

<details>
<summary>Q3. Sau khi bật CDN, một người dùng thấy thông tin tài khoản của người khác. Chuyện gì đã xảy ra? / After enabling a CDN, a user sees someone else's account info. What happened?</summary>

:::vi
CDN đã cache một response cá nhân và phục vụ nó cho người khác cùng cache key. Nguyên nhân thường là API như `/api/me` không đặt `Cache-Control` (cache được phép tự đoán thời hạn) hoặc đặt `public`, và CDN được cấu hình cache theo đường dẫn hoặc "cache everything" mà cache key không có thông tin người dùng. Xử lý ngay: purge cache, tắt cache cho các đường dẫn đó. Sửa lâu dài: mọi response cá nhân trả `private, no-cache` hoặc `no-store`, cấu hình CDN mặc định không cache API trừ khi được đánh dấu rõ, không cache response có `Set-Cookie`, và thêm test kiểm tra header cache cho các endpoint cá nhân. Đây là sự cố lộ dữ liệu nên cần quy trình xử lý sự cố bảo mật.
:::
:::en
The CDN cached a personal response and served it to others with the same cache key. Typically an API like `/api/me` sent no `Cache-Control` (so caches could guess a lifetime) or sent `public`, and the CDN was set to cache by path or "cache everything" with no user identity in the cache key. Immediately: purge, and disable caching for those paths. Long term: every personal response sends `private, no-cache` or `no-store`, the CDN defaults to not caching APIs unless explicitly marked, responses with `Set-Cookie` aren't cached, and tests assert cache headers on personal endpoints. It's a data exposure, so it also goes through the security incident process.
:::

</details>

<details>
<summary>Q4. Cache trong RAM của từng instance hay Redis? / Per-instance in-memory cache or Redis?</summary>

:::vi
Cache trong RAM nhanh nhất vì không qua mạng, nhưng mỗi instance có bản riêng, không invalidate đồng loạt được, và mất khi restart. Nó hợp với dữ liệu gần như không đổi hoặc chấp nhận cũ vài giây: cấu hình, feature flag rules, danh sách quốc gia. Redis chung cho mọi instance nên invalidate một lần là xong, sống qua restart, nhưng mỗi lần đọc tốn một round-trip mạng và thêm một thành phần phải vận hành. Thực tế hay kết hợp hai tầng: L1 trong RAM với TTL rất ngắn, L2 là Redis, và có thể dùng pub/sub để báo các instance xoá L1 khi dữ liệu đổi.
:::
:::en
An in-memory cache is the fastest because there's no network, but each instance has its own copy, you can't invalidate them all at once, and it's lost on restart. It suits data that almost never changes or can be a few seconds stale: configuration, feature flag rules, country lists. Redis is shared by all instances, so one invalidation is enough and it survives restarts, but every read costs a network round-trip and it's one more component to operate. In practice people combine them: an L1 in-memory cache with a very short TTL, an L2 in Redis, and optionally pub/sub to tell instances to drop L1 entries when data changes.
:::

</details>

<details>
<summary>Q5. Vì sao phải xoá Redis trước rồi mới purge CDN? / Why delete from Redis before purging the CDN?</summary>

:::vi
Vì CDN nạp lại từ origin, mà origin đọc từ Redis. Nếu purge CDN trước, một request đến giữa hai lệnh sẽ làm CDN miss, origin đọc Redis vẫn còn bản cũ, và CDN lưu lại bản cũ thêm trọn một `s-maxage`. Purge trở nên vô ích. Xoá từ trong ra ngoài đảm bảo khi tầng ngoài nạp lại, tầng trong đã sạch. Kể cả vậy vẫn còn race hiếm giữa ghi DB và nạp lại cache, nên vẫn giữ TTL làm lưới an toàn.
:::
:::en
Because the CDN refills from the origin, and the origin reads from Redis. If you purge the CDN first, a request arriving between the two calls makes the CDN miss, the origin reads the still-stale Redis entry, and the CDN stores the old copy for a full `s-maxage`. The purge is wasted. Clearing inside-out guarantees that when an outer layer refills, the inner layer is already clean. Even then a rare race remains between the DB write and a cache refill, so TTLs stay as a safety net.
:::

</details>

:::vi
## 12. Tóm tắt

- Một request đi qua React Query, HTTP cache trình duyệt, CDN, cache server rồi mới tới database; mỗi tầng có thể dừng sớm và mỗi tầng là một chỗ có thể cũ.
- HTTP cache so sánh tuổi (gồm `Age`) với thời hạn fresh; hết hạn thì revalidate bằng `ETag` và nhận `304`. Không đặt header không có nghĩa là không bị cache.
- Bản nằm trong trình duyệt không thể bị rút lại trong thời hạn fresh; CDN thì purge được, nhưng purge thường bất đồng bộ.
- CDN là cache dùng chung: cache key, `Vary` và `Set-Cookie` quyết định ai nhận bản nào; dữ liệu cá nhân không bao giờ lên CDN.
- TTL các tầng cộng dồn: đặt ngân sách độ cũ theo nghiệp vụ, đọc nguồn cho dữ liệu phải chính xác.
- Invalidate từ trong ra ngoài, giữ TTL làm lưới an toàn, dùng version trong key/URL và `setQueryData` cho read-your-writes.
:::
:::en
## 12. Summary

- A request passes React Query, the browser HTTP cache, the CDN and server caches before reaching the database; each layer can stop it early and each is a place data can go stale.
- HTTP caches compare age (including `Age`) with the freshness lifetime; once expired they revalidate with an `ETag` and get a `304`. Sending no header doesn't mean nothing gets cached.
- A copy in a browser can't be recalled within its fresh window; a CDN can be purged, but purges are usually asynchronous.
- A CDN is a shared cache: the cache key, `Vary` and `Set-Cookie` decide who gets which copy; personal data never goes on the CDN.
- TTLs add up across layers: set a staleness budget from business needs, and read from the source for data that must be exact.
- Invalidate inside-out, keep TTLs as a safety net, and use versioned keys/URLs and `setQueryData` for read-your-writes.
:::
