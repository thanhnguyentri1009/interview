---
title_vi: Tối ưu hiệu năng end-to-end
title_en: End-to-end performance optimization
summary_vi: "Người dùng không cảm nhận 'API nhanh' hay 'bundle nhỏ', họ cảm nhận thời gian từ lúc bấm đến lúc thấy kết quả. Bài này đi theo đường găng của một lần tải trang từ DNS tới hydration và chỉ ra thời gian rơi vào đâu, phân rã LCP và INP, cách đo bằng RUM và distributed tracing nối từ trình duyệt đến database, cách đọc một trace để tìm đường găng, cách phá waterfall, và cách ưu tiên khi nguồn lực có hạn."
summary_en: "Users don't feel 'a fast API' or 'a small bundle'; they feel the time from click to result. This follows a page load's critical path from DNS to hydration and shows where the time goes, breaks down LCP and INP, covers measuring with RUM and distributed tracing from browser to database, reading a trace to find the critical path, breaking waterfalls, and prioritizing with limited resources."
tags: performance, web-vitals, tracing, observability, ssr, database, fullstack, senior, interview
---

:::vi
## 1. Vấn đề: tối ưu cục bộ, chậm toàn cục

Một tình huống quen thuộc: team backend báo "API p95 chỉ 120 ms", team frontend báo "Lighthouse 95 điểm", nhưng người dùng vẫn than trang chậm. Lý do là mỗi team đo **một đoạn** của đường đi, trong điều kiện **của mình**, trong khi trải nghiệm là **tổng** của các đoạn nằm trên **đường găng** (critical path), trên thiết bị và mạng **của người dùng**.

**Đường găng** là chuỗi dài nhất các bước phụ thuộc nhau: bước sau không thể bắt đầu trước khi bước trước xong. Tối ưu một bước **nằm ngoài** đường găng (ví dụ một request chạy song song với một request khác lâu hơn) không làm trang nhanh hơn chút nào. Đây là ý tưởng trung tâm của bài: trước khi tối ưu, phải biết đường găng đi qua đâu.

Senior cần làm được ba việc: **đo** toàn bộ đường đi trên dữ liệu thật, **xác định** đoạn nào trên đường găng chiếm nhiều thời gian nhất, và **quyết định** tối ưu ở đâu cho đáng công. Chi tiết từng phía có ở [Hiệu năng web và Core Web Vitals](#/frontend/middle/web-performance), [Critical rendering path](#/frontend/middle/browser-rendering) và [Profiling và load testing backend](#/backend/senior/performance-profiling).
:::
:::en
## 1. The problem: local optimization, global slowness

A familiar situation: the backend team reports "API p95 is only 120 ms", the frontend team reports "Lighthouse 95", yet users still complain the page is slow. Each team measures **one segment** of the path under **its own** conditions, while the experience is the **sum** of the segments on the **critical path**, on the **user's** device and network.

The **critical path** is the longest chain of dependent steps: a later step can't start before an earlier one finishes. Optimizing a step **off** the critical path (say, a request running in parallel with a longer one) makes the page no faster at all. That's the central idea of this article: before optimizing, know where the critical path runs.

A senior engineer must do three things: **measure** the whole path on real data, **identify** which critical-path segment takes the most time, and **decide** where optimization is worth the effort. Each side is covered in depth in [Web performance and Core Web Vitals](#/frontend/middle/web-performance), [The critical rendering path](#/frontend/middle/browser-rendering) and [Backend profiling and load testing](#/backend/senior/performance-profiling).
:::

:::vi
## 2. Đường găng của một lần tải trang SSR, từng bước

Hãy đi qua lần tải đầu một trang sản phẩm render phía server, ghi lại bước nào chặn bước nào:

1. **DNS**: phân giải tên miền ra IP. Có thể được cache ở trình duyệt hoặc hệ điều hành.
2. **TCP + TLS**: bắt tay kết nối, rồi bắt tay TLS để mã hoá. Mỗi bắt tay tốn ít nhất một round-trip (TLS 1.3 cần một round-trip, TLS 1.2 cần hai). Mỗi **origin mới** (CDN ảnh, domain API, font bên thứ ba) lặp lại bước 1–2.
3. **Request tới CDN**: hit thì trả ngay; miss thì đi tiếp về origin, cộng thêm round-trip CDN↔origin.
4. **Server xử lý**: xác thực, gọi service/database, render HTML. Đây là phần "server time" bên trong TTFB.
5. **Byte đầu tiên về** (TTFB). Với streaming SSR, khung trang có thể về trước khi mọi dữ liệu sẵn sàng.
6. **Phân tích HTML**. Song song, **preload scanner** của trình duyệt đọc trước HTML để phát hiện và tải sớm CSS, JS, ảnh có trong markup.
7. **CSS chặn render**: trình duyệt không vẽ gì cho tới khi CSS trong `<head>` tải xong, vì vẽ trước rồi đổi style sẽ gây nháy. Script đồng bộ (không `defer`/`async`) chặn cả việc phân tích HTML.
8. **Ảnh LCP**: chỉ bắt đầu tải khi được phát hiện. Nếu nó nằm trong HTML, preload scanner thấy ngay; nếu chỉ xuất hiện sau khi JS chạy (CSR, hoặc background CSS), nó bị đẩy lùi về cuối chuỗi.
9. **First paint, LCP**: nội dung lớn nhất được vẽ.
10. **Tải và chạy JS, hydration**: chỉ sau bước này nút bấm mới thực sự phản hồi. Trên điện thoại tầm trung, phần chạy JS có thể dài hơn phần tải nhiều lần.
11. **Request phía client sau hydrate**: nếu component còn `fetch` thêm dữ liệu sau khi mount, mỗi lớp lồng nhau thêm một round-trip đầy đủ.

Sơ đồ dưới đây vẽ các quan hệ phụ thuộc. Đường găng điển hình của trang SSR là: kết nối → server → HTML → CSS → ảnh LCP → paint; còn JS và hydration quyết định khi nào trang **tương tác được**.

Một ví dụ với số giả định để thấy thời gian phân bổ (đo trang của bạn để có số thật; mạng di động, server cùng region với database):

| Bước | Thời gian | Nằm trên đường găng của LCP? |
|---|---|---|
| DNS + TCP + TLS tới origin chính | 300 ms | ✅ |
| Server: xác thực + 3 query tuần tự + render | 450 ms | ✅ |
| Truyền HTML 60 KB | 100 ms | ✅ |
| CSS 40 KB | 150 ms | ✅ |
| Kết nối mới tới CDN ảnh (DNS + TCP + TLS) | 250 ms | ✅ (nếu không `preconnect`) |
| Tải ảnh LCP 200 KB | 400 ms | ✅ |
| JS 400 KB tải song song với ảnh | 600 ms | ❌ cho LCP, ✅ cho tương tác |
| Hydration trên điện thoại tầm trung | 700 ms | ❌ cho LCP, ✅ cho tương tác |

LCP xấp xỉ 300 + 450 + 100 + 150 + 250 + 400 = **1.650 ms**. Nhìn bảng sẽ thấy cơ hội nằm ở đâu: gộp 3 query tuần tự thành song song hoặc một query (server 450 → khoảng 200 ms), `preconnect` tới CDN ảnh sớm hoặc phục vụ ảnh cùng origin (bỏ 250 ms khỏi đường găng), và nén/đổi định dạng ảnh. Giảm JS từ 400 KB xuống 200 KB **không đổi LCP** trong ví dụ này, nhưng cải thiện thời điểm trang tương tác được.
:::
:::en
## 2. The critical path of an SSR page load, step by step

Walk through the first load of a server-rendered product page, noting which step blocks which:

1. **DNS**: resolve the domain to an IP. May be cached by the browser or OS.
2. **TCP + TLS**: the connection handshake, then the TLS handshake for encryption. Each costs at least one round-trip (TLS 1.3 needs one, TLS 1.2 two). Each **new origin** (image CDN, API domain, third-party font) repeats steps 1–2.
3. **Request to the CDN**: a hit returns immediately; a miss continues to the origin, adding a CDN↔origin round-trip.
4. **Server processing**: authentication, service/database calls, rendering HTML. This is the "server time" inside TTFB.
5. **First byte arrives** (TTFB). With streaming SSR, the page shell can arrive before all data is ready.
6. **HTML parsing**. In parallel, the browser's **preload scanner** reads ahead in the HTML to discover and fetch CSS, JS and images in the markup early.
7. **CSS blocks rendering**: the browser paints nothing until CSS in `<head>` has loaded, since painting and then restyling would flash. Synchronous scripts (no `defer`/`async`) block HTML parsing too.
8. **The LCP image**: starts loading only once discovered. If it's in the HTML, the preload scanner sees it immediately; if it only appears after JS runs (CSR, or a CSS background), it's pushed to the end of the chain.
9. **First paint, LCP**: the largest content element is painted.
10. **Download and run JS, hydration**: only after this do buttons really respond. On a mid-range phone, executing JS can take several times longer than downloading it.
11. **Client requests after hydration**: if components `fetch` more data after mounting, each nested layer adds a full round-trip.

The diagram below draws the dependencies. A typical SSR page's critical path is: connection → server → HTML → CSS → LCP image → paint; JS and hydration decide when the page becomes **interactive**.

An example with assumed numbers to show how time is distributed (measure your own page for real figures; mobile network, server in the same region as the database):

| Step | Time | On the LCP critical path? |
|---|---|---|
| DNS + TCP + TLS to the main origin | 300 ms | ✅ |
| Server: auth + 3 sequential queries + render | 450 ms | ✅ |
| Transfer 60 KB of HTML | 100 ms | ✅ |
| 40 KB of CSS | 150 ms | ✅ |
| New connection to the image CDN (DNS + TCP + TLS) | 250 ms | ✅ (without `preconnect`) |
| Load the 200 KB LCP image | 400 ms | ✅ |
| 400 KB of JS, loaded in parallel with the image | 600 ms | ❌ for LCP, ✅ for interactivity |
| Hydration on a mid-range phone | 700 ms | ❌ for LCP, ✅ for interactivity |

LCP ≈ 300 + 450 + 100 + 150 + 250 + 400 = **1,650 ms**. The table shows where the opportunities are: turning 3 sequential queries into parallel or one query (server 450 → about 200 ms), `preconnect`ing to the image CDN early or serving images from the same origin (removing 250 ms from the critical path), and compressing/re-encoding the image. Cutting JS from 400 KB to 200 KB **doesn't change LCP** in this example, though it improves when the page becomes interactive.
:::

```mermaid
flowchart LR
    A["DNS + TCP + TLS"] --> B["CDN: hit or forward"]
    B --> C["Server: auth, queries, render"]
    C --> D["HTML bytes (TTFB)"]
    D --> E["Parse HTML + preload scanner"]
    E --> F["CSS (render-blocking)"]
    E --> G["LCP image (if in markup)"]
    E --> H["JS bundles"]
    F --> P["First paint / LCP"]
    G --> P
    H --> Y["Hydration"]
    P --> Y
    Y --> Z["Interactive + client fetches"]
```

:::vi
## 3. LCP và INP được phân rã thế nào

Hai chỉ số Core Web Vitals liên quan trực tiếp tới đường găng đều có thể **phân rã** thành các phần con. Phân rã cho biết phải tối ưu ở tầng nào, thay vì đoán.

**LCP** (Largest Contentful Paint, thời điểm phần tử nội dung lớn nhất được vẽ) chia thành bốn phần nối tiếp, theo cách web.dev mô tả:
1. **TTFB**: từ lúc bắt đầu điều hướng tới byte đầu tiên của HTML. Thuộc mạng, CDN, server, database.
2. **Resource load delay**: từ TTFB tới lúc trình duyệt **bắt đầu** tải tài nguyên LCP (ảnh). Lớn khi ảnh được phát hiện muộn (chỉ có trong JS, lazy-load nhầm, độ ưu tiên thấp).
3. **Resource load duration**: thời gian tải chính tài nguyên đó. Lớn khi ảnh nặng, không nén, không có CDN, hoặc kết nối mới chưa được mở sẵn.
4. **Element render delay**: từ lúc tải xong tới lúc vẽ. Lớn khi CSS hoặc JS còn chặn render, hoặc phần tử chỉ được chèn sau khi JS chạy.

Nếu phần lớn LCP nằm ở TTFB thì việc của backend và CDN; nếu ở resource load delay thì sửa cách phát hiện ảnh (`<img>` trong HTML, `fetchpriority="high"`, `preload`); nếu ở render delay thì giảm tài nguyên chặn render.

**INP** (Interaction to Next Paint, độ trễ từ tương tác tới khung hình tiếp theo, lấy gần mức tệ nhất trong phiên) chia thành ba phần:
1. **Input delay**: sự kiện phải chờ vì main thread đang bận một task khác (thường là hydration, script bên thứ ba, task dài).
2. **Processing time**: thời gian chạy các event handler.
3. **Presentation delay**: thời gian tính style, layout và vẽ khung hình kết quả (DOM lớn, layout phức tạp làm phần này dài).

Cơ chế đằng sau là [event loop](#/frontend/junior/event-loop): main thread chỉ chạy một task một lúc, render chỉ xảy ra giữa các task. Một task hydration 700 ms nghĩa là cú bấm trong khoảng đó phải chờ. Cách sửa: chia nhỏ task và nhường main thread, giảm JS cần hydrate (Server Components, hydrate từng phần), đẩy việc nặng ra Web Worker.

**TTFB** cũng nên phân rã ở phía server, bằng tracing (mục 5): bao nhiêu cho kết nối, bao nhiêu cho xác thực, cho từng query, cho render.
:::
:::en
## 3. How LCP and INP break down

The two Core Web Vitals most tied to the critical path can both be **broken down** into sub-parts. The breakdown tells you which layer to optimize, instead of guessing.

**LCP** (Largest Contentful Paint, when the largest content element is painted) splits into four consecutive parts, as web.dev describes:
1. **TTFB**: from navigation start to the first byte of HTML. Belongs to the network, CDN, server, database.
2. **Resource load delay**: from TTFB to when the browser **starts** loading the LCP resource (image). Large when the image is discovered late (only in JS, wrongly lazy-loaded, low priority).
3. **Resource load duration**: the time to load that resource itself. Large when the image is heavy, uncompressed, not on a CDN, or on a connection not opened in advance.
4. **Element render delay**: from load completion to paint. Large when CSS or JS still blocks rendering, or the element is inserted only after JS runs.

If most of LCP is TTFB, it's a backend and CDN job; if it's resource load delay, fix image discovery (`<img>` in the HTML, `fetchpriority="high"`, `preload`); if it's render delay, reduce render-blocking resources.

**INP** (Interaction to Next Paint, the delay from an interaction to the next frame, taken near the worst in the session) splits into three parts:
1. **Input delay**: the event waits because the main thread is busy with another task (often hydration, third-party scripts, long tasks).
2. **Processing time**: running the event handlers.
3. **Presentation delay**: computing style, layout and painting the resulting frame (a large DOM or complex layout lengthens this).

The mechanism behind it is the [event loop](#/frontend/junior/event-loop): the main thread runs one task at a time, and rendering only happens between tasks. A 700 ms hydration task means a tap during that window has to wait. Fixes: split tasks and yield the main thread, hydrate less JS (Server Components, partial hydration), move heavy work to a Web Worker.

**TTFB** should also be broken down server-side, with tracing (section 5): how much is connection, authentication, each query, rendering.
:::

:::vi
## 4. Đo: lab, RUM và nhìn phân vị

**Lab vs field.** Lighthouse, WebPageTest là đo trong phòng lab: lặp lại được, tốt để debug, nhưng chạy trên một cấu hình máy và mạng giả lập. **RUM** (Real User Monitoring) thu số liệu từ trình duyệt người dùng thật: Core Web Vitals (LCP, INP, CLS), TTFB, thời gian từng route, theo thiết bị, quốc gia, loại mạng. Quyết định ưu tiên dựa trên RUM, debug bằng lab. Xem [Giám sát lỗi và hiệu năng thực tế (RUM)](#/frontend/senior/frontend-observability).

RUM lấy số liệu từ các API chuẩn của trình duyệt: **Navigation Timing** (mốc thời gian của lần tải trang: `domainLookupStart`, `connectStart`, `secureConnectionStart`, `requestStart`, `responseStart`...), **Resource Timing** (tương tự cho từng tài nguyên), và `PerformanceObserver` cho LCP, layout shift, event timing. Từ các mốc đó tính được từng đoạn: DNS = `domainLookupEnd − domainLookupStart`, TTFB = `responseStart − startTime`, và cứ thế.

**Nhìn phân vị, không nhìn trung bình.** Trung bình che giấu đuôi. Core Web Vitals đánh giá ở phân vị 75; với backend thường theo dõi p95, p99. Một người dùng nặng (nhiều dữ liệu, mạng yếu) có thể rơi vào đuôi ở mọi lần. Và **phân khúc** trước khi kết luận: p75 toàn cục tốt có thể che một quốc gia hay một dòng điện thoại rất tệ.

**Ngân sách hiệu năng (performance budget):** đặt mục tiêu theo từng route quan trọng (ví dụ LCP p75 dưới một ngưỡng, JS ban đầu dưới một kích thước, TTFB p75 dưới một ngưỡng) và kiểm tra trong CI. Ngưỡng cụ thể tuỳ sản phẩm; Google công bố ngưỡng "tốt" cho Core Web Vitals làm tham chiếu.
:::
:::en
## 4. Measuring: lab, RUM and percentiles

**Lab vs field.** Lighthouse and WebPageTest are lab measurements: repeatable and good for debugging, but run on one emulated device and network profile. **RUM** (Real User Monitoring) collects data from real users' browsers: Core Web Vitals (LCP, INP, CLS), TTFB, per-route timings, by device, country and network type. Prioritize with RUM, debug in the lab. See [Real user monitoring (RUM)](#/frontend/senior/frontend-observability).

RUM reads standard browser APIs: **Navigation Timing** (the page load's timestamps: `domainLookupStart`, `connectStart`, `secureConnectionStart`, `requestStart`, `responseStart`...), **Resource Timing** (the same per resource), and `PerformanceObserver` for LCP, layout shifts and event timing. From those timestamps you derive each segment: DNS = `domainLookupEnd − domainLookupStart`, TTFB = `responseStart − startTime`, and so on.

**Look at percentiles, not averages.** Averages hide the tail. Core Web Vitals are assessed at the 75th percentile; backends usually track p95 and p99. A heavy user (lots of data, weak network) may land in the tail every time. And **segment** before concluding: a good global p75 can hide a terrible country or phone model.

**Performance budgets:** set targets per important route (e.g. LCP p75 under a threshold, initial JS under a size, TTFB p75 under a threshold) and check them in CI. Exact thresholds depend on the product; Google publishes "good" thresholds for Core Web Vitals as a reference.
:::

:::vi
## 5. Distributed tracing: nối trình duyệt với database và đọc đường găng

RUM cho biết **trang nào** chậm; tracing cho biết **vì sao**. Cơ chế:

1. Mỗi request có một **trace ID** và mỗi đoạn công việc là một **span** (tên, thời điểm bắt đầu, thời lượng, span cha). Chuẩn W3C Trace Context truyền chúng qua header `traceparent`.
2. BFF nhận request, tạo span gốc, và khi gọi service khác thì gắn `traceparent` vào request đi. Service nhận, tạo span con dưới cùng trace. Thư viện database tạo span cho từng query.
3. Các span được gửi bất đồng bộ tới backend tracing, được ghép lại thành **cây** theo quan hệ cha con.
4. Để nối với trình duyệt, server trả trace ID về client (header response, hoặc thẻ `<meta>` khi SSR), để RUM gửi kèm; khi người dùng báo "trang này chậm", bạn mở đúng trace. Một số SDK observability tạo span ngay từ trình duyệt và gắn `traceparent` vào `fetch`; nếu gọi khác origin, header này phải được CORS cho phép.
5. Header **`Server-Timing`** cho phép server báo thời gian các bước (db, cache, render) về trình duyệt; chúng hiện trong DevTools và đọc được qua Navigation/Resource Timing ở client, nên RUM có thể gửi kèm. Lưu ý không lộ thông tin nhạy cảm qua header này. Nếu API khác origin với trang, server phải gửi thêm header `Timing-Allow-Origin` thì JavaScript phía client mới đọc được các giá trị này.

**Đọc một trace để tìm đường găng.** Ví dụ trace của request SSR trang sản phẩm:

| Span | Bắt đầu (ms) | Thời lượng (ms) | Cha |
|---|---|---|---|
| `GET /products/42` | 0 | 460 | |
| `auth.session` | 2 | 18 | GET |
| `db: select product` | 22 | 40 | GET |
| `db: select price` | 64 | 35 | GET |
| `http: reviews-service` | 101 | 210 | GET |
| `db: select stock` | 101 | 30 | GET |
| `render` | 313 | 140 | GET |

Cách đọc: `select product` và `select price` chạy **nối tiếp** (price bắt đầu ở 64, sau khi product kết thúc ở 62) dù có thể không phụ thuộc nhau. `reviews-service` và `select stock` chạy **song song** (cùng bắt đầu ở 101); đường găng đi qua `reviews-service` (210 ms) chứ không qua `stock` (30 ms). Vì vậy tối ưu query stock **không giúp gì**; hai cơ hội thật là chạy product và price song song (tiết kiệm khoảng 35 ms), và đưa reviews ra khỏi đường găng: stream nó sau trong `<Suspense>` hoặc đặt timeout ngắn (tiết kiệm tới khoảng 210 ms cho TTFB). Đó là kiểu suy luận mà người phỏng vấn senior muốn nghe. Xem thêm [Observability](#/backend/senior/observability).
:::
:::en
## 5. Distributed tracing: connecting the browser to the database and reading the critical path

RUM tells you **which page** is slow; tracing tells you **why**. The mechanism:

1. Each request has a **trace ID**, and each unit of work is a **span** (name, start time, duration, parent span). The W3C Trace Context standard carries them in the `traceparent` header.
2. The BFF receives the request, creates a root span, and attaches `traceparent` to outgoing calls. The receiving service creates child spans under the same trace. Database libraries create a span per query.
3. Spans are sent asynchronously to a tracing backend, which assembles them into a **tree** by parent-child relationships.
4. To connect to the browser, the server returns the trace ID to the client (a response header, or a `<meta>` tag during SSR) so RUM can send it along; when a user reports "this page is slow", you open the exact trace. Some observability SDKs create spans in the browser and attach `traceparent` to `fetch`; for cross-origin calls, CORS must allow that header.
5. The **`Server-Timing`** header lets the server report step timings (db, cache, render) to the browser; they show in DevTools and can be read via Navigation/Resource Timing on the client, so RUM can include them. Don't leak sensitive details through this header. If the API is on a different origin from the page, the server must also send a `Timing-Allow-Origin` header for client-side JavaScript to read these values.

**Reading a trace to find the critical path.** An example trace of the product page SSR request:

| Span | Start (ms) | Duration (ms) | Parent |
|---|---|---|---|
| `GET /products/42` | 0 | 460 | |
| `auth.session` | 2 | 18 | GET |
| `db: select product` | 22 | 40 | GET |
| `db: select price` | 64 | 35 | GET |
| `http: reviews-service` | 101 | 210 | GET |
| `db: select stock` | 101 | 30 | GET |
| `render` | 313 | 140 | GET |

How to read it: `select product` and `select price` run **sequentially** (price starts at 64, after product ends at 62) though they may well be independent. `reviews-service` and `select stock` run **in parallel** (both start at 101); the critical path goes through `reviews-service` (210 ms), not `stock` (30 ms). So optimizing the stock query **helps nothing**; the real opportunities are running product and price in parallel (saving about 35 ms) and taking reviews off the critical path: stream it later in `<Suspense>` or give it a short timeout (saving up to about 210 ms of TTFB). That's the kind of reasoning senior interviewers want to hear. See also [Observability](#/backend/senior/observability).
:::

```mermaid
sequenceDiagram
    participant B as "Browser (RUM)"
    participant F as "BFF / SSR"
    participant R as "Reviews service"
    participant D as Database
    B->>F: GET /products/42
    F->>F: root span, trace id t1
    F->>D: select product (span, traceparent t1)
    D-->>F: 40 ms
    F->>D: select price (sequential, 35 ms)
    D-->>F: rows
    par critical path
        F->>R: reviews, traceparent t1
        R-->>F: 210 ms
    and off the critical path
        F->>D: select stock
        D-->>F: 30 ms
    end
    F-->>B: HTML, Server-Timing, meta trace id t1
    B->>B: send LCP + TTFB + trace id t1 to /rum
```

```ts
// server: Server-Timing + trace id exposed to the client
import type { Request, Response, NextFunction } from 'express'

export function timing(req: Request, res: Response, next: NextFunction) {
  const marks: string[] = []
  res.locals.time = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const t0 = performance.now()
    try { return await fn() } finally { marks.push(`${name};dur=${(performance.now() - t0).toFixed(1)}`) }
  }
  const end = res.end.bind(res)
  res.end = ((...args: Parameters<Response['end']>) => {
    if (!res.headersSent) {
      res.setHeader('Server-Timing', marks.join(', '))
      res.setHeader('X-Trace-Id', res.locals.traceId ?? '') // set by your tracing middleware
      // Cross-origin pages can only read Server-Timing if this is present:
      // res.setHeader('Timing-Allow-Origin', 'https://www.example.com')
    }
    return end(...args)
  }) as Response['end']
  next()
}

// handler: const user = await res.locals.time('db-user', () => users.find(id))
```

```ts
// client: send server timings + trace id with RUM data for the navigation
const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
const serverTiming = nav.serverTiming.map((t) => ({ name: t.name, dur: t.duration }))

new PerformanceObserver((list) => {
  const lcp = list.getEntries().at(-1)!
  navigator.sendBeacon('/rum', JSON.stringify({
    route: location.pathname,
    dns: nav.domainLookupEnd - nav.domainLookupStart,
    connect: nav.connectEnd - nav.connectStart,
    ttfb: nav.responseStart - nav.startTime,
    lcp: lcp.startTime,
    serverTiming,
    traceId: document.querySelector('meta[name="trace-id"]')?.getAttribute('content'), // embedded by SSR
  }))
}).observe({ type: 'largest-contentful-paint', buffered: true })
// In production, report LCP when the page is hidden (final value), e.g. via a RUM library.
```

:::vi
## 6. Kẻ thù số một: waterfall

Phần lớn thời gian chờ không đến từ một thao tác chậm mà từ **các thao tác lẽ ra song song lại chạy nối đuôi**, tức là đường găng dài hơn cần thiết. Waterfall xuất hiện ở mọi tầng:

**Trình duyệt:**
- HTML → JS → React render → `fetch` dữ liệu → render component con → `fetch` tiếp. Mỗi bước chờ bước trước. Đây là waterfall kinh điển của SPA.
- Tài nguyên được phát hiện muộn: ảnh LCP chỉ được biết sau khi JS chạy, font chỉ được biết sau khi CSS tải.

**Server:**
- `await` tuần tự các lời gọi độc lập (như `product` và `price` trong trace ở trên).
- N+1 query: lấy danh sách rồi query từng phần tử. Xem [ORM và N+1](#/backend/junior/orm).
- Service A gọi B, B gọi C, nối tiếp qua mạng.

So sánh trước và sau khi phá waterfall cho trang đơn hàng (số giả định, round-trip từ điện thoại 150 ms, mỗi API 100 ms):

| Cách làm | Chuỗi trên đường găng | Thời gian dữ liệu sẵn sàng sau khi có HTML |
|---|---|---|
| CSR: tải JS, rồi `getOrder`, rồi `getCustomer` | JS 600 → order 250 → customer 250 | khoảng 1.100 ms |
| CSR có hoist fetch: bắt đầu `getOrder` song song với JS | max(JS 600, order 250) → customer 250 | khoảng 850 ms |
| SSR: server gọi order rồi customer + items song song, trong data center | (đã nằm trong TTFB, mỗi call vài chục ms) | 0 ms, dữ liệu có sẵn trong HTML |

**Cách phá:**
- **Đưa việc tải dữ liệu lên server và lên route**: SSR/RSC hoặc loader tải dữ liệu song song trước khi render, thay vì từng component tự fetch sau khi mount ([Fullstack với Next.js](#/fullstack/middle/nextjs-fullstack)).
- **Ở client, hoist fetch**: bắt đầu tải dữ liệu ngay khi điều hướng (trong loader của router, hoặc prefetch khi hover link), song song với việc tải code của route.
- **`Promise.all`** cho các lời gọi độc lập; batch endpoint hoặc DataLoader cho N+1; một endpoint cho một màn hình ([BFF](#/fullstack/senior/bff)).
- **Gợi ý tài nguyên**: `<link rel="preload">` cho ảnh LCP và font quan trọng, `preconnect` tới origin cần dùng sớm, `fetchpriority="high"` cho ảnh LCP.
- **Streaming SSR**: gửi khung trang và phần quan trọng ngay, phần chậm stream sau trong `<Suspense>`. TTFB và FCP không còn phụ thuộc vào lời gọi chậm nhất.
:::
:::en
## 6. Enemy number one: waterfalls

Most waiting comes not from one slow operation but from **operations that could run in parallel running one after another**, i.e. a critical path longer than necessary. Waterfalls appear at every layer:

**Browser:**
- HTML → JS → React render → `fetch` data → render child → `fetch` again. Each step waits for the previous one. The classic SPA waterfall.
- Late-discovered resources: the LCP image is only known after JS runs, the font only after CSS loads.

**Server:**
- Sequentially `await`ing independent calls (like `product` and `price` in the trace above).
- N+1 queries: load a list, then query each item. See [ORMs and N+1](#/backend/junior/orm).
- Service A calls B, B calls C, chained over the network.

Before and after breaking the waterfall on an order page (assumed numbers, 150 ms phone round-trip, 100 ms per API):

| Approach | Chain on the critical path | Time until data is ready after HTML |
|---|---|---|
| CSR: load JS, then `getOrder`, then `getCustomer` | JS 600 → order 250 → customer 250 | about 1,100 ms |
| CSR with hoisted fetch: start `getOrder` in parallel with JS | max(JS 600, order 250) → customer 250 | about 850 ms |
| SSR: server calls order, then customer + items in parallel, inside the data center | (already inside TTFB, tens of ms per call) | 0 ms, data is in the HTML |

**How to break them:**
- **Move data loading to the server and to the route**: SSR/RSC or loaders fetch data in parallel before rendering, instead of each component fetching after mount ([Fullstack with Next.js](#/fullstack/middle/nextjs-fullstack)).
- **On the client, hoist fetches**: start loading data as soon as navigation begins (in the router's loader, or prefetch on link hover), in parallel with loading the route's code.
- **`Promise.all`** for independent calls; batch endpoints or DataLoader for N+1; one endpoint per screen ([BFF](#/fullstack/senior/bff)).
- **Resource hints**: `<link rel="preload">` for the LCP image and key fonts, `preconnect` to origins needed early, `fetchpriority="high"` on the LCP image.
- **Streaming SSR**: send the page shell and important parts immediately and stream slow parts later in `<Suspense>`. TTFB and FCP no longer depend on the slowest call.
:::

```tsx
// ❌ Client waterfall: the child only starts fetching after the parent's data arrives
function OrderPage({ id }: { id: string }) {
  const { data: order } = useQuery({ queryKey: ['order', id], queryFn: () => getOrder(id) })
  if (!order) return <Spinner />
  return <Customer customerId={order.customerId} /> // second round-trip starts only now
}

// ✅ Server: load in parallel where possible, stream the slow, optional part
export default async function OrderPage({ id }: { id: string }) {
  const order = await getOrder(id) // required, and we need customerId from it
  const [customer, items] = await Promise.all([getCustomer(order.customerId), getItems(order.id)])
  return (
    <>
      <OrderHeader order={order} customer={customer} />
      <Items items={items} />
      <Suspense fallback={<ShipmentSkeleton />}>
        <ShipmentTracking orderId={order.id} /> {/* slow third-party call, streamed later */}
      </Suspense>
    </>
  )
}
// Even better: a single endpoint/query that returns order + customer in one round-trip.
```

```html
<!-- Let the preload scanner find the LCP image and open the image CDN connection early -->
<link rel="preconnect" href="https://img.example-cdn.com" />
<img src="https://img.example-cdn.com/p/42-800.avif" width="800" height="600"
     fetchpriority="high" alt="Product photo" />
<!-- never loading="lazy" on the LCP image -->
```

:::vi
## 7. Tối ưu theo từng tầng: đòn bẩy lớn nhất

Khi đã biết đoạn nào trên đường găng chậm, chọn đòn bẩy phù hợp:

**Mạng và CDN:**
- Phục vụ nội dung từ gần người dùng: cache HTML/dữ liệu công khai ở CDN ([Cache nhiều tầng](#/fullstack/middle/multi-layer-caching)).
- Giảm số origin (mỗi origin mới tốn DNS + TCP + TLS); `preconnect` cho origin bắt buộc; dùng HTTP/2 hoặc HTTP/3.
- Nén (Brotli/gzip) cho text; định dạng ảnh hiện đại, kích thước ảnh theo màn hình (`srcset`).

**Server và dữ liệu:**
- Tìm query chậm bằng tracing, sửa bằng index, viết lại query, hoặc bỏ bớt dữ liệu không cần ([Index](#/backend/middle/database-indexing), [Tối ưu query](#/backend/middle/query-optimization)).
- Cache kết quả đắt; tránh tính toán lặp trong một request.
- Đặt server gần database (cùng region): một request làm 10 query tuần tự, mỗi query thêm 20 ms độ trễ mạng giữa region là 200 ms.
- Đẩy việc không cần cho response sang background job.

**Payload:**
- Chỉ trả dữ liệu màn hình cần; phân trang. JSON 2 MB tốn thời gian truyền, parse, và bộ nhớ trên thiết bị yếu.
- Với SSR, dữ liệu được serialize vào HTML để hydrate; dữ liệu thừa làm HTML phình to và kéo dài bước truyền HTML trên đường găng.

**Trình duyệt:**
- Giảm JS ban đầu: code splitting theo route, bỏ thư viện nặng, Server Components cho phần không tương tác.
- Hydration là chi phí CPU trên thiết bị người dùng; điện thoại tầm trung chậm hơn laptop của dev nhiều lần. INP xấu thường do task JS dài.
- Tránh layout shift (CLS): đặt kích thước cho ảnh, dành chỗ cho nội dung tải sau.

**Cảm nhận (perceived performance):**
- **Optimistic UI**: cập nhật giao diện ngay, gửi request ở nền, rollback nếu lỗi.
- Skeleton đúng bố cục, prefetch trang tiếp theo có khả năng cao.
:::
:::en
## 7. Optimizing per layer: the biggest levers

Once you know which critical-path segment is slow, pick the matching lever:

**Network and CDN:**
- Serve content from near the user: cache HTML/public data on a CDN ([Multi-layer caching](#/fullstack/middle/multi-layer-caching)).
- Reduce origins (each new origin costs DNS + TCP + TLS); `preconnect` to required ones; use HTTP/2 or HTTP/3.
- Compress text (Brotli/gzip); modern image formats, images sized to the screen (`srcset`).

**Server and data:**
- Find slow queries with tracing and fix them with indexes, rewritten queries, or by dropping unneeded data ([Indexing](#/backend/middle/database-indexing), [Query optimization](#/backend/middle/query-optimization)).
- Cache expensive results; avoid repeated computation within one request.
- Keep servers near the database (same region): a request making 10 sequential queries with 20 ms of cross-region latency each spends 200 ms on the network.
- Move work the response doesn't need into background jobs.

**Payload:**
- Return only what the screen needs; paginate. A 2 MB JSON costs transfer time, parse time and memory on weak devices.
- With SSR, data is serialized into the HTML for hydration; excess data bloats the HTML and lengthens the HTML transfer step on the critical path.

**Browser:**
- Cut initial JS: route-based code splitting, drop heavy libraries, Server Components for non-interactive parts.
- Hydration is CPU cost on the user's device; mid-range phones are several times slower than a dev laptop. Poor INP usually comes from long JS tasks.
- Avoid layout shift (CLS): set image dimensions, reserve space for late content.

**Perception (perceived performance):**
- **Optimistic UI**: update the UI immediately, send the request in the background, roll back on error.
- Layout-accurate skeletons, prefetching the likely next page.
:::

:::vi
## 8. Ưu tiên và đánh đổi ở quy mô lớn

Nguồn lực có hạn, nên câu hỏi senior thật sự là **làm gì trước**:

1. **Gắn với chỉ số kinh doanh**: route nào ảnh hưởng doanh thu hoặc giữ chân người dùng (trang sản phẩm, checkout, trang đầu tiên sau đăng nhập)? Ưu tiên chúng.
2. **Phân rã thời gian bằng dữ liệu thật**: với route đó, ở p75 và p95, LCP chia thành TTFB, resource load delay, load duration, render delay bao nhiêu; TTFB bên trong chia cho server, database bao nhiêu? Tối ưu phần lớn nhất **trên đường găng** trước.
3. **Phân khúc người dùng**: đuôi thường là người dùng mạng yếu, thiết bị yếu, ở xa region, hoặc tài khoản có rất nhiều dữ liệu. Giải pháp cho mỗi nhóm khác nhau (CDN/region gần hơn, ít JS hơn, phân trang).
4. **Ước lượng tác động trước khi làm**: giảm query từ 300 ms xuống 50 ms chỉ có ý nghĩa nếu nó nằm trên đường găng, không phải chạy song song với một việc 500 ms khác.
5. **Kiểm chứng bằng thí nghiệm**: triển khai tối ưu sau [feature flag](#/fullstack/senior/feature-flags), so sánh RUM giữa nhóm bật và nhóm tắt, thay vì so hôm nay với tuần trước (lưu lượng, mùa vụ, bản deploy khác đều làm nhiễu).

**Đánh đổi thường gặp:**
- **SSR vs CSR**: SSR cải thiện LCP và SEO nhưng tăng tải server, TTFB phụ thuộc backend, và vẫn tốn hydration. ([CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr))
- **Edge vs region**: render ở edge gần người dùng nhưng nếu database ở một region thì mỗi query phải đi xa; thường render gần database tốt hơn, trừ khi dữ liệu cũng được cache ở edge.
- **Cache vs độ mới**: cache mạnh nhanh hơn nhưng phải giải quyết invalidation và tính đúng đắn.
- **Prefetch vs lãng phí**: prefetch nhiều làm nhanh điều hướng nhưng tốn băng thông người dùng và tải server.

**Ngăn hồi quy**: hiệu năng xuống cấp từ từ qua từng PR. Kiểm tra bundle size và ngân sách hiệu năng trong CI, cảnh báo khi RUM của route quan trọng xấu đi sau deploy, và gắn phiên bản vào dữ liệu RUM để biết bản nào gây ra.
:::
:::en
## 8. Prioritization and trade-offs at scale

Resources are limited, so the real senior question is **what first**:

1. **Tie it to business metrics**: which routes affect revenue or retention (product page, checkout, the first page after login)? Prioritize those.
2. **Break down time with real data**: for that route, at p75 and p95, how does LCP split into TTFB, resource load delay, load duration and render delay; how does TTFB split between server and database? Optimize the biggest part **on the critical path** first.
3. **Segment users**: the tail is often users on weak networks, weak devices, far from the region, or accounts with huge amounts of data. Each group needs a different fix (a closer CDN/region, less JS, pagination).
4. **Estimate impact before doing the work**: cutting a query from 300 ms to 50 ms only matters if it's on the critical path, not running in parallel with a 500 ms task.
5. **Verify with an experiment**: ship the optimization behind a [feature flag](#/fullstack/senior/feature-flags) and compare RUM between on and off groups, rather than this week versus last (traffic, seasonality and other deploys all add noise).

**Common trade-offs:**
- **SSR vs CSR**: SSR improves LCP and SEO but adds server load, makes TTFB depend on the backend, and still costs hydration. ([CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr))
- **Edge vs region**: rendering at the edge is near the user, but if the database is in one region every query travels far; rendering near the database is usually better unless data is also cached at the edge.
- **Cache vs freshness**: aggressive caching is faster but you must solve invalidation and correctness.
- **Prefetch vs waste**: heavy prefetching speeds navigation but costs user bandwidth and server load.

**Preventing regressions**: performance decays gradually, PR by PR. Check bundle size and performance budgets in CI, alert when an important route's RUM worsens after a deploy, and tag RUM data with the release version to know which one caused it.
:::

:::vi
## 9. Lỗi hay gặp

- **Tối ưu theo cảm tính** hoặc theo Lighthouse trên máy dev mạnh, thay vì theo RUM ở p75/p95.
- **Nhìn trung bình**, bỏ qua đuôi nơi người dùng thật sự khó chịu; không phân khúc theo thiết bị, quốc gia.
- **Mỗi team chỉ nhìn đoạn của mình**, không có trace nối từ trình duyệt đến database.
- **Tối ưu thứ không nằm trên đường găng**, như query chạy song song với một lời gọi lâu hơn.
- **Thêm cache để che query chậm** mà không hiểu vì sao chậm; cache miss vẫn chậm và thêm vấn đề dữ liệu cũ.
- **Ảnh LCP được lazy-load**, nằm ở origin chưa `preconnect`, hoặc chỉ được phát hiện sau khi JS chạy.
- **Server ở region khác database**, mỗi query cộng thêm độ trễ mạng.
- **Quên `Timing-Allow-Origin`** khi API khác origin, rồi thắc mắc vì sao RUM không có server timing.
- **Không có cơ chế chống hồi quy**, tối ưu xong sáu tháng sau lại chậm như cũ.
:::
:::en
## 9. Common mistakes

- **Optimizing by gut feeling** or by Lighthouse on a powerful dev machine, instead of RUM at p75/p95.
- **Looking at averages**, ignoring the tail where users actually suffer; not segmenting by device or country.
- **Each team looking only at its own segment**, with no trace connecting browser to database.
- **Optimizing things off the critical path**, like a query running in parallel with a longer call.
- **Adding a cache to hide a slow query** without understanding why it's slow; cache misses stay slow and you gain staleness problems.
- **A lazy-loaded LCP image**, on an origin with no `preconnect`, or only discovered after JS runs.
- **Servers in a different region from the database**, adding network latency to every query.
- **Forgetting `Timing-Allow-Origin`** for a cross-origin API, then wondering why RUM has no server timings.
- **No regression guard**, so six months after optimizing it's slow again.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Người dùng than trang dashboard chậm, nhưng API p95 chỉ 150 ms và Lighthouse 90 điểm. Bạn điều tra thế nào? / Users say the dashboard is slow, but API p95 is 150 ms and Lighthouse scores 90. How do you investigate?</summary>

:::vi
Hai con số đó đo từng đoạn trong điều kiện lý tưởng, còn người dùng cảm nhận tổng các đoạn trên đường găng, trên thiết bị của họ. Tôi xem RUM của route dashboard ở p75 và p95, phân theo thiết bị và mạng, và phân rã thành TTFB, các phần của LCP, INP. Rất thường gặp là dashboard gọi 8 API nối đuôi nhau sau khi hydrate: mỗi API 150 ms nhưng tổng hơn một giây. Tôi kiểm tra waterfall trong tab Network hoặc trace phía trình duyệt, rồi sửa bằng cách tải dữ liệu song song ở server hoặc loader, gộp thành một endpoint cho màn hình, và stream phần chậm. Cũng có thể là JS quá nặng làm hydration và INP kém trên điện thoại tầm trung, hoặc một số tài khoản có dữ liệu rất lớn rơi vào đuôi.
:::
:::en
Those numbers measure individual segments under ideal conditions, while users feel the sum of the critical-path segments on their own devices. I look at the dashboard route's RUM at p75 and p95, segmented by device and network, broken into TTFB, the LCP sub-parts and INP. Very often the dashboard fires 8 chained API calls after hydration: 150 ms each, over a second in total. I check the waterfall in the Network panel or a browser-side trace, then fix it by loading data in parallel on the server or in a loader, merging into one endpoint for the screen, and streaming slow parts. It could also be heavy JS making hydration and INP poor on mid-range phones, or a few accounts with huge data landing in the tail.
:::

</details>

<details>
<summary>Q2. Làm sao nối một lần tải trang chậm phía trình duyệt với nguyên nhân ở database? / How do you connect a slow page load in the browser to its cause in the database?</summary>

:::vi
Bằng distributed tracing xuyên suốt. Mỗi request có trace ID theo chuẩn W3C Trace Context, được truyền qua header `traceparent` sang BFF, service, và các span cho từng query database. Server trả trace ID về client qua header hoặc thẻ meta khi SSR, đồng thời gửi `Server-Timing` với thời gian các bước chính. RUM ở trình duyệt gửi TTFB, LCP kèm trace ID và server timing. Khi thấy một phiên tải chậm trong RUM, tôi mở trace tương ứng, xem span nào nằm trên đường găng: span nối tiếp lẽ ra song song, query không có index, hay lời gọi tới service chậm. Nếu API khác origin thì cần cho phép `traceparent` trong CORS và gửi `Timing-Allow-Origin` để client đọc được server timing.
:::
:::en
With end-to-end distributed tracing. Each request has a W3C Trace Context trace ID, propagated via the `traceparent` header to the BFF, services and per-query database spans. The server returns the trace ID to the client in a header or a meta tag during SSR, and sends `Server-Timing` with the main step durations. Browser RUM sends TTFB and LCP with the trace ID and server timings. When I see a slow session in RUM, I open its trace and look at which spans are on the critical path: sequential spans that could be parallel, an unindexed query, or a slow service call. For a cross-origin API, CORS must allow `traceparent` and the server must send `Timing-Allow-Origin` so the client can read server timings.
:::

</details>

<details>
<summary>Q3. LCP p75 của trang sản phẩm là 3,5 giây, trong đó TTFB chỉ 400 ms. Bạn nhìn vào đâu tiếp? / The product page's LCP p75 is 3.5 s, with TTFB only 400 ms. Where do you look next?</summary>

:::vi
TTFB nhỏ nên vấn đề không nằm chủ yếu ở backend. Tôi phân rã phần còn lại của LCP thành resource load delay, resource load duration và element render delay. Nếu load delay lớn, ảnh LCP bị phát hiện muộn: nó chỉ xuất hiện sau khi JS render, bị `loading="lazy"`, là background CSS, hoặc nằm ở origin mới chưa `preconnect`; sửa bằng `<img>` trong HTML với `fetchpriority="high"`, preload, preconnect. Nếu load duration lớn, ảnh quá nặng: đổi định dạng, đúng kích thước theo `srcset`, phục vụ qua CDN. Nếu render delay lớn, CSS hoặc JS đang chặn render, hoặc phần tử LCP được chèn bởi JS. Tôi kiểm chứng bằng RUM phân theo thiết bị và bằng trace hiệu năng trong lab trên cấu hình điện thoại tầm trung.
:::
:::en
TTFB is small, so the problem isn't mainly the backend. I break the rest of LCP into resource load delay, resource load duration and element render delay. A large load delay means the LCP image is discovered late: it only appears after JS renders, has `loading="lazy"`, is a CSS background, or sits on a new origin without `preconnect`; fix with an `<img>` in the HTML with `fetchpriority="high"`, preload, preconnect. A large load duration means the image is too heavy: change format, size it correctly via `srcset`, serve it from a CDN. A large render delay means CSS or JS is blocking rendering, or the LCP element is inserted by JS. I verify with RUM segmented by device and with a lab performance trace on a mid-range phone profile.
:::

</details>

<details>
<summary>Q4. Có nên render ở edge để nhanh hơn không? / Should you render at the edge to be faster?</summary>

:::vi
Tuỳ dữ liệu nằm ở đâu. Render ở edge giảm khoảng cách từ người dùng tới server, nhưng nếu trang cần 5 query tuần tự tới database ở một region xa, mỗi query phải đi xa, và tổng thời gian có thể tệ hơn render ở region cạnh database. Edge thắng khi nội dung được cache hoặc dữ liệu có bản sao ở gần (cache edge, read replica toàn cầu), hoặc khi phần việc ở edge không cần dữ liệu như xác thực token, chuyển hướng, A/B. Tôi sẽ đo TTFB của cả hai phương án từ các vùng người dùng chính trước khi quyết định, và cân nhắc giới hạn của runtime edge.
:::
:::en
It depends where the data lives. Rendering at the edge shortens the distance from user to server, but if the page needs 5 sequential queries to a database in a distant region, each query travels far, and the total can be worse than rendering in the region next to the database. The edge wins when content is cached or data is replicated nearby (edge caches, global read replicas), or when the edge work needs no data, like token checks, redirects or A/B assignment. I'd measure TTFB for both options from the main user regions before deciding, and weigh the edge runtime's limits.
:::

</details>

<details>
<summary>Q5. Bạn có một quý để cải thiện hiệu năng sản phẩm. Bạn lập kế hoạch thế nào? / You have one quarter to improve product performance. How do you plan it?</summary>

:::vi
Tuần đầu là đo: đảm bảo có RUM theo route và tracing nối backend, chọn 3 đến 5 route quan trọng nhất theo doanh thu hoặc mức sử dụng, ghi lại baseline ở p75 và p95. Sau đó phân rã thời gian của từng route, xác định đường găng, liệt kê cơ hội, ước lượng tác động và công sức, ưu tiên việc nằm trên đường găng có tỉ lệ tác động trên công sức cao: thường là phá waterfall, sửa query chậm, sửa cách phát hiện ảnh LCP, giảm JS ban đầu. Mỗi thay đổi triển khai sau feature flag để so sánh RUM giữa hai nhóm. Song song, dựng cơ chế chống hồi quy: ngân sách bundle trong CI, cảnh báo khi chỉ số route xấu đi sau deploy. Cuối quý báo cáo bằng số liệu người dùng thật và, nếu có thể, liên hệ với chỉ số kinh doanh như tỉ lệ chuyển đổi.
:::
:::en
Week one is measurement: make sure there's per-route RUM and tracing into the backend, pick the 3 to 5 most important routes by revenue or usage, and record p75 and p95 baselines. Then break down each route's time, identify the critical path, list opportunities, estimate impact and effort, and prioritize critical-path work with a high impact-to-effort ratio: usually breaking waterfalls, fixing slow queries, fixing LCP image discovery, cutting initial JS. Each change ships behind a feature flag so RUM can be compared between groups. In parallel, set up regression guards: bundle budgets in CI and alerts when a route's metrics worsen after a deploy. At quarter's end, report with real-user data and, where possible, link it to business metrics like conversion.
:::

</details>

:::vi
## 11. Tóm tắt

- Trải nghiệm là tổng các đoạn trên đường găng, từ DNS, kết nối, CDN, server, database tới CSS, ảnh LCP, JS và hydration, trên thiết bị người dùng. Tối ưu ngoài đường găng không làm trang nhanh hơn.
- Phân rã LCP (TTFB, load delay, load duration, render delay) và INP (input delay, processing, presentation) để biết tầng nào cần sửa.
- Ưu tiên bằng RUM ở p75/p95 có phân khúc, debug bằng lab; RUM dựa trên Navigation/Resource Timing và PerformanceObserver.
- Tracing với `traceparent`, trace ID gửi về client và `Server-Timing` (kèm `Timing-Allow-Origin` khi khác origin) nối trình duyệt với database; đọc trace để thấy span nào nối tiếp, span nào trên đường găng.
- Waterfall là nguyên nhân chậm phổ biến nhất: tải song song, hoist fetch, gộp endpoint, preload/preconnect, stream phần chậm.
- Chọn đòn bẩy theo tầng, kiểm chứng bằng thí nghiệm sau feature flag, và chống hồi quy bằng ngân sách trong CI và cảnh báo RUM theo phiên bản.
:::
:::en
## 11. Summary

- The experience is the sum of critical-path segments, from DNS, connections, CDN, server and database to CSS, the LCP image, JS and hydration, on the user's device. Optimizing off the critical path makes nothing faster.
- Break down LCP (TTFB, load delay, load duration, render delay) and INP (input delay, processing, presentation) to know which layer to fix.
- Prioritize with segmented RUM at p75/p95 and debug in the lab; RUM builds on Navigation/Resource Timing and PerformanceObserver.
- Tracing with `traceparent`, a trace ID returned to the client and `Server-Timing` (plus `Timing-Allow-Origin` cross-origin) connects browser to database; read traces to see which spans are sequential and which are on the critical path.
- Waterfalls are the most common cause of slowness: load in parallel, hoist fetches, merge endpoints, preload/preconnect, stream slow parts.
- Pick levers per layer, verify with experiments behind feature flags, and prevent regressions with CI budgets and per-release RUM alerts.
:::
