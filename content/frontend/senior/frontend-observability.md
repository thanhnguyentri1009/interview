---
title_vi: Giám sát lỗi và hiệu năng thực tế (RUM)
title_en: Error and real-user monitoring (RUM)
summary_vi: "Code chạy trên hàng nghìn loại thiết bị, trình duyệt và mạng mà bạn không kiểm soát. Bài này đi từng bước qua đường đi của một lỗi JS (bắt, làm giàu ngữ cảnh, gửi, giải mã bằng source map, gom nhóm), cách trình duyệt thực sự tính LCP, INP, CLS và cách attribution chỉ ra nguyên nhân, cách nối trace frontend với backend bằng traceparent, và cách thiết kế sampling, lọc nhiễu, cảnh báo ở quy mô lớn."
summary_en: "Your code runs on thousands of devices, browsers and networks you don't control. This walks step by step through a JS error's journey (capture, context enrichment, transport, source-map symbolication, grouping), how the browser actually computes LCP, INP and CLS and how attribution points at the cause, how to link frontend and backend traces with traceparent, and how to design sampling, noise filtering and alerting at scale."
tags: observability, monitoring, performance, web-vitals, sentry, senior, interview
---

:::vi
## 1. Vấn đề: "trên máy em chạy bình thường"

Backend chạy trên server bạn kiểm soát, có log và metric. Frontend thì chạy trên **máy của người dùng**: điện thoại Android tầm thấp, Safari bản cũ, mạng 3G chập chờn, extension chặn quảng cáo sửa DOM, tab bị treo nền rồi mở lại. Khi họ gặp lỗi, phần lớn **không báo cáo** mà chỉ rời đi.

Không có giám sát phía client, bạn mù trước những câu hỏi:
- Bản deploy hôm qua có làm tăng lỗi JS không? Lỗi ở trình duyệt nào, trang nào?
- Trang thanh toán có chậm với người dùng thật không, hay chỉ nhanh trên MacBook của dev?
- Người dùng bấm nút "Đặt hàng" rồi chuyện gì xảy ra, lỗi nằm ở frontend hay API?

**Frontend observability** gồm ba nhóm dữ liệu: **lỗi (errors)**, **hiệu năng người dùng thật (RUM, Real User Monitoring)**, và **ngữ cảnh/trace** để nối hành vi người dùng với backend. Nó bổ sung chứ không thay thế **synthetic monitoring** (Lighthouse CI, kiểm thử định kỳ từ máy cố định): synthetic cho số liệu ổn định để so sánh và chặn regression trước khi phát hành, RUM cho biết trải nghiệm thật sau khi phát hành. Phía backend xem [Observability](#/backend/senior/observability).

Ở cấp Senior, bạn cần hiểu dữ liệu này được tạo ra thế nào (để biết khi nào nó sai), và thiết kế hệ thống thu thập sao cho đủ dùng mà không tốn kém, không lộ dữ liệu, không làm chậm chính trang web.
:::
:::en
## 1. The problem: "it works on my machine"

The backend runs on servers you control, with logs and metrics. The frontend runs on **users' machines**: low-end Android phones, old Safari versions, flaky 3G, ad-blocking extensions rewriting the DOM, tabs frozen in the background and resumed. When users hit an error, most of them **don't report it**; they just leave.

Without client-side monitoring you're blind to questions like:
- Did yesterday's deploy increase JS errors? In which browsers, on which pages?
- Is the checkout page slow for real users, or only fast on developers' MacBooks?
- A user clicked "Place order", then what happened: was the failure in the frontend or the API?

**Frontend observability** covers three kinds of data: **errors**, **real-user performance (RUM, Real User Monitoring)**, and **context/traces** linking user behavior to the backend. It complements rather than replaces **synthetic monitoring** (Lighthouse CI, scheduled tests from fixed machines): synthetic gives stable numbers for comparison and catches regressions before release, while RUM tells you the real experience after release. For the backend side see [Observability](#/backend/senior/observability).

At senior level you need to understand how this data is produced (so you know when it's wrong), and design the collection system so it's useful without being expensive, leaking data or slowing down the page itself.
:::

:::vi
## 2. Đường đi của một lỗi JS: từ trình duyệt tới issue

Một SDK giám sát lỗi (Sentry hay tự viết) xử lý mỗi lỗi qua một pipeline. Hiểu từng bước giúp bạn biết vì sao một lỗi "không thấy đâu" hoặc stack trace vô nghĩa.

1. **Bắt (capture).** SDK móc vào các nguồn:
   - `window.addEventListener('error', ..., true)`: lỗi JS không được bắt; listener ở **capture phase** còn bắt được lỗi tải tài nguyên (script, ảnh, CSS), vì sự kiện lỗi của tài nguyên không nổi bọt lên `window`.
   - `unhandledrejection`: Promise bị reject mà không có `catch`, rất phổ biến với code async.
   - **Error boundary** của React cho lỗi trong lúc render. Error boundary không bắt lỗi trong event handler hay code async, nên các nguồn trên vẫn cần.
   - **API client dùng chung** cho HTTP 5xx, timeout, lỗi parse JSON; và lỗi **tải chunk** sau deploy (xem [Bundler và build tooling](#/frontend/senior/build-tooling)).
2. **Làm giàu ngữ cảnh.** Gắn `release` (thường là git SHA), môi trường, route, trình duyệt, hệ điều hành, ID ẩn danh, feature flag đang bật. Kèm **breadcrumbs**: SDK liên tục ghi các sự kiện gần đây (click, chuyển route, request, `console`) vào một **bộ đệm vòng** có kích thước cố định (ví dụ 100 mục gần nhất); khi lỗi xảy ra, nội dung bộ đệm được đính kèm. Breadcrumb thường quyết định bạn có tái hiện được lỗi hay không.
3. **Làm sạch.** Hook `beforeSend` xóa token, email trong URL và message; bỏ qua lỗi nằm trong danh sách nhiễu.
4. **Lấy mẫu và giới hạn tốc độ.** Một vòng lặp lỗi có thể sinh hàng nghìn sự kiện mỗi giây; SDK chặn lỗi trùng lặp và giới hạn số sự kiện gửi đi.
5. **Gửi (transport).** Gửi bằng `fetch` với `keepalive: true` hoặc `navigator.sendBeacon`, để request vẫn hoàn thành khi người dùng đóng tab.
6. **Giải mã (symbolicate) ở server.** Stack trace từ code đã minify chỉ là `a.js:1:48213`. Server tìm **source map** đúng phiên bản và tra bảng ánh xạ: mỗi vị trí (dòng, cột) trong file minify tương ứng với (file gốc, dòng, cột, tên biến gốc). Kết quả: `src/cart/Checkout.tsx:87 in submitOrder`.
7. **Gom nhóm (grouping).** Server tính một **fingerprint** từ stack trace đã giải mã (các frame thuộc code của bạn, bỏ số dòng dễ thay đổi), để hàng nghìn sự kiện cùng một lỗi thành một **issue**, và đếm **số người dùng bị ảnh hưởng** thay vì số sự kiện.
8. **Cảnh báo.** Issue mới, hoặc issue cũ tái xuất ở release mới, hoặc tỷ lệ lỗi tăng, kích hoạt cảnh báo cho team sở hữu.
:::
:::en
## 2. A JS error's journey: from the browser to an issue

An error-monitoring SDK (Sentry or hand-rolled) runs each error through a pipeline. Knowing each step tells you why an error "never shows up" or why a stack trace is meaningless.

1. **Capture.** The SDK hooks into the sources:
   - `window.addEventListener('error', ..., true)`: uncaught JS errors; a **capture-phase** listener also catches resource load failures (scripts, images, CSS), because resource error events don't bubble up to `window`.
   - `unhandledrejection`: Promises rejected with no `catch`, very common in async code.
   - React **error boundaries** for errors during render. They don't catch errors in event handlers or async code, so the sources above are still needed.
   - The **shared API client** for HTTP 5xx, timeouts and JSON parse failures; and **chunk load** failures after a deploy (see [Bundlers and build tooling](#/frontend/senior/build-tooling)).
2. **Enrich with context.** Attach `release` (usually the git SHA), environment, route, browser, OS, an anonymous ID, active feature flags. Plus **breadcrumbs**: the SDK continuously records recent events (clicks, navigations, requests, `console`) into a fixed-size **ring buffer** (say the last 100 entries); when an error occurs, the buffer is attached. Breadcrumbs often decide whether you can reproduce the bug.
3. **Scrub.** A `beforeSend` hook removes tokens and emails from URLs and messages, and drops errors on the noise list.
4. **Sample and rate-limit.** An error loop can produce thousands of events per second; the SDK dedupes and caps how many events are sent.
5. **Transport.** Send with `fetch` and `keepalive: true` or `navigator.sendBeacon`, so the request completes even if the user closes the tab.
6. **Symbolicate on the server.** A stack trace from minified code is just `a.js:1:48213`. The server finds the **source map** for that exact version and looks up its mapping table: each (line, column) in the minified file maps to (original file, line, column, original name). Result: `src/cart/Checkout.tsx:87 in submitOrder`.
7. **Group.** The server computes a **fingerprint** from the symbolicated stack (frames in your code, ignoring volatile line numbers), so thousands of events of the same error become one **issue**, counted by **affected users** rather than raw events.
8. **Alert.** A new issue, a regression of an old issue in a new release, or a rising error rate triggers an alert to the owning team.
:::

```mermaid
flowchart LR
    subgraph Browser
        E["error / unhandledrejection / boundary / API client"] --> C["Enrich: release, route, breadcrumbs ring buffer"]
        C --> S["beforeSend: scrub PII, drop noise"]
        S --> R["Dedupe, rate-limit, sample"]
        R --> T["fetch keepalive or sendBeacon"]
    end
    subgraph Backend["Monitoring backend"]
        I["Ingest"] --> SY["Symbolicate with source map for that release"]
        SY --> G["Fingerprint and group into issue"]
        G --> A["Alert owner: new issue, regression, rate spike"]
    end
    T --> I
```

:::vi
### Source map và "Script error."

Vì bước 6 cần **đúng** source map của **đúng** phiên bản, quy trình build phải được thiết lập cẩn thận:

1. Build sinh source map dạng ẩn (không gắn comment `sourceMappingURL` vào file public).
2. CI upload source map lên công cụ giám sát, gắn với release (hoặc với **debug ID** nhúng trong file, cách mà một số công cụ dùng để không phụ thuộc chuỗi release).
3. Không deploy file `.map` ra CDN công khai nếu không muốn lộ code nguồn.
4. SDK gửi cùng release đó trong mỗi sự kiện. Release lệch (ví dụ CI tạo SHA khác với SHA đã build) là nguyên nhân phổ biến của stack trace không giải mã được.

**"Script error."**: script tải từ origin khác (CDN) mà không có `crossorigin="anonymous"` và header `Access-Control-Allow-Origin` phù hợp thì trình duyệt **cố ý che** message và stack, chỉ còn chuỗi "Script error.". Đây là biện pháp bảo mật: trang không được đọc chi tiết lỗi của script cross-origin, vì chi tiết đó có thể làm lộ dữ liệu từ origin khác (xem [CORS](#/fullstack/fresher/cors)).
:::
:::en
### Source maps and "Script error."

Because step 6 needs **the right** source map for **the right** version, the build process must be set up carefully:

1. The build generates hidden source maps (no `sourceMappingURL` comment in the public files).
2. CI uploads them to the monitoring tool, tied to the release (or to a **debug ID** embedded in the file, which some tools use to avoid depending on release strings).
3. Don't deploy `.map` files to the public CDN if you don't want to expose source code.
4. The SDK sends that same release with every event. A mismatched release (e.g. CI computing a different SHA from the one that was built) is a common cause of unsymbolicated stack traces.

**"Script error."**: a script loaded from another origin (a CDN) without `crossorigin="anonymous"` and a suitable `Access-Control-Allow-Origin` header has its message and stack **deliberately hidden** by the browser, leaving only the string "Script error.". It's a security measure: a page mustn't read error details from a cross-origin script, since those details could leak data from that origin (see [CORS](#/fullstack/fresher/cors)).
:::

```ts
// Minimal hand-rolled capture (in practice use Sentry or a similar SDK)
const RELEASE = import.meta.env.VITE_RELEASE // injected by CI, e.g. the git SHA
const breadcrumbs: { t: number; type: string; data: string }[] = []

export function addBreadcrumb(type: string, data: string) {
  breadcrumbs.push({ t: Date.now(), type, data })
  if (breadcrumbs.length > 100) breadcrumbs.shift() // fixed-size ring buffer
}

function report(payload: Record<string, unknown>) {
  const body = JSON.stringify({ release: RELEASE, url: location.pathname, breadcrumbs, ...payload })
  // sendBeacon survives page unload; fall back to fetch with keepalive
  if (!navigator.sendBeacon?.('/rum/errors', body)) {
    fetch('/rum/errors', { method: 'POST', body, keepalive: true })
  }
}

window.addEventListener('error', (e) => {
  if (e.target && e.target !== window) {
    // Resource failed to load (captured only in the capture phase)
    report({ type: 'resource', src: (e.target as HTMLScriptElement).src })
  } else {
    report({ type: 'js', message: e.message, stack: e.error?.stack })
  }
}, true)

window.addEventListener('unhandledrejection', (e) => {
  report({ type: 'promise', message: String(e.reason?.message ?? e.reason), stack: e.reason?.stack })
})
```

:::vi
## 3. Trình duyệt tạo ra số đo hiệu năng thế nào

Mọi số đo RUM đều bắt nguồn từ **Performance Timeline** của trình duyệt. Trong lúc tải và chạy trang, trình duyệt tự ghi các **performance entry**: `navigation` (các mốc thời gian của request trang), `resource` (từng file tải về), `paint` (FCP), `largest-contentful-paint`, `layout-shift`, `event` (độ trễ tương tác), `longtask`, và ở Chromium là `long-animation-frame`.

Code đọc chúng bằng `PerformanceObserver`. Tùy chọn `buffered: true` rất quan trọng: SDK giám sát thường tải **sau** khi trang đã vẽ, nên nếu không có buffer, nó sẽ bỏ lỡ các entry đã xảy ra trước đó. Thư viện `web-vitals` của Google bọc các observer này và xử lý rất nhiều trường hợp biên (tab mở ở nền, trang khôi phục từ back/forward cache, prerender). Hỗ trợ các API này khác nhau giữa trình duyệt: LCP và INP hiện được đo đầy đủ nhất ở trình duyệt nhân Chromium, nên dữ liệu từ Safari hoặc Firefox có thể thiếu một phần chỉ số; khi phân tích, hãy biết mẫu của mình đến từ đâu.

Ba chỉ số **Core Web Vitals** và ngưỡng "tốt" (đánh giá ở **p75** của lượt xem): **LCP ≤ 2,5 giây**, **INP ≤ 200 ms**, **CLS ≤ 0,1**. INP thay thế FID làm Core Web Vital từ tháng 3/2024. Các mục dưới đây giải thích từng chỉ số được tính thế nào.
:::
:::en
## 3. How the browser produces performance numbers

Every RUM number comes from the browser's **Performance Timeline**. While loading and running the page, the browser records **performance entries** on its own: `navigation` (timing milestones of the page request), `resource` (each downloaded file), `paint` (FCP), `largest-contentful-paint`, `layout-shift`, `event` (interaction latency), `longtask`, and in Chromium `long-animation-frame`.

Code reads them with `PerformanceObserver`. The `buffered: true` option matters: monitoring SDKs usually load **after** the page has painted, so without the buffer they'd miss entries that already happened. Google's `web-vitals` library wraps these observers and handles many edge cases (tabs opened in the background, pages restored from the back/forward cache, prerendering). Support for these APIs differs between browsers: LCP and INP are currently measured most fully in Chromium-based browsers, so data from Safari or Firefox may lack some metrics; when analysing, know where your samples come from.

The three **Core Web Vitals** and their "good" thresholds (assessed at the **p75** of page views): **LCP ≤ 2.5 s**, **INP ≤ 200 ms**, **CLS ≤ 0.1**. INP replaced FID as a Core Web Vital in March 2024. The sections below explain how each is computed.
:::

:::vi
### LCP: phần tử lớn nhất, nhưng "lớn nhất" thay đổi theo thời gian

1. Trong lúc trang tải, mỗi khi một phần tử ảnh, video poster, hoặc khối text **lớn hơn** mọi ứng viên trước được vẽ trong viewport, trình duyệt phát ra một entry `largest-contentful-paint` mới.
2. Ví dụ: ở 0,8s tiêu đề `<h1>` được vẽ → ứng viên 1. Ở 2,1s ảnh hero (lớn hơn) tải xong và được vẽ → ứng viên 2 thay thế.
3. Trình duyệt **ngừng** tìm ứng viên mới khi người dùng tương tác lần đầu (click, gõ phím, cuộn), vì sau đó nội dung thay đổi là do người dùng chứ không do tải trang.
4. Giá trị cuối cùng là thời điểm của ứng viên sau cùng, được báo khi trang chuyển sang ẩn. Trong ví dụ, LCP = 2,1s.

**Attribution** của LCP chia thời gian đó thành bốn phần, mỗi phần chỉ ra một hướng sửa khác nhau:

| Phần | Ý nghĩa | Nếu lớn thì |
|---|---|---|
| TTFB | chờ byte đầu tiên của HTML | server chậm, thiếu cache CDN |
| Resource load delay | từ TTFB tới lúc **bắt đầu** tải ảnh LCP | ảnh được phát hiện muộn (thêm bằng JS, lazy load nhầm); dùng `fetchpriority="high"`, preload |
| Resource load duration | thời gian tải ảnh | ảnh quá nặng, sai định dạng, không responsive |
| Element render delay | từ lúc tải xong tới lúc vẽ | JS hoặc CSS chặn render, chờ hydrate |
:::
:::en
### LCP: the largest element, but "largest" changes over time

1. While the page loads, each time an image, video poster or text block **larger** than every previous candidate is painted in the viewport, the browser emits a new `largest-contentful-paint` entry.
2. Example: at 0.8s the `<h1>` paints → candidate 1. At 2.1s the (larger) hero image finishes loading and paints → candidate 2 replaces it.
3. The browser **stops** looking for candidates at the first user interaction (click, key press, scroll), since content changes after that are caused by the user, not the page load.
4. The final value is the time of the last candidate, reported when the page becomes hidden. In the example, LCP = 2.1s.

LCP **attribution** splits that time into four parts, each pointing at a different fix:

| Part | Meaning | If it's large |
|---|---|---|
| TTFB | waiting for the HTML's first byte | slow server, missing CDN cache |
| Resource load delay | from TTFB until the LCP image **starts** loading | image discovered late (injected by JS, wrongly lazy-loaded); use `fetchpriority="high"`, preload |
| Resource load duration | downloading the image | image too heavy, wrong format, not responsive |
| Element render delay | from loaded to painted | render-blocking JS or CSS, waiting for hydration |
:::

:::vi
### INP: tương tác chậm nhất của cả phiên

Với mỗi tương tác (click, chạm, phím; không tính hover và cuộn), trình duyệt ghi các entry `event` có cùng `interactionId`. **Độ trễ** của một tương tác đi từ lúc người dùng tác động tới lúc **khung hình kế tiếp được vẽ**, gồm ba phần:

1. **Input delay**: từ lúc tác động tới lúc event handler bắt đầu chạy. Lớn khi main thread đang bận một task khác (long task, script bên thứ ba, hydrate).
2. **Processing duration**: thời gian chạy mọi event handler của tương tác đó (ví dụ `pointerdown`, `pointerup`, `click`). Lớn khi handler nặng hoặc gây re-render lớn.
3. **Presentation delay**: từ khi handler xong tới khi khung hình được vẽ: tính style, layout, paint. Lớn khi DOM khổng lồ hoặc layout tốn kém.

INP của trang là tương tác **gần chậm nhất**: với trang có ít tương tác thì là tương tác chậm nhất; với trang có nhiều tương tác, cứ mỗi 50 tương tác thì bỏ bớt một tương tác chậm nhất để một sự cố ngẫu nhiên không quyết định cả phiên. Ví dụ một phiên có 4 tương tác:

| Tương tác | Input delay | Processing | Presentation | Tổng |
|---|---|---|---|---|
| Mở menu | 10 ms | 20 ms | 15 ms | 45 ms |
| Gõ ô tìm kiếm | 140 ms | 90 ms | 40 ms | **270 ms** |
| Chọn bộ lọc | 5 ms | 60 ms | 30 ms | 95 ms |
| Đóng modal | 8 ms | 12 ms | 10 ms | 30 ms |

INP = 270 ms, "cần cải thiện". Attribution chỉ ra phần lớn nằm ở input delay của ô tìm kiếm: main thread đang bận lúc người dùng gõ. Ở Chromium, attribution của thư viện `web-vitals` (bản mới) còn đính kèm dữ liệu **Long Animation Frames**, cho biết script nào (file, hàm) chạy trong khung hình đó, tức là chỉ thẳng vào thủ phạm.
:::
:::en
### INP: the session's slowest interaction

For each interaction (click, tap, key press; hover and scroll don't count), the browser records `event` entries sharing an `interactionId`. An interaction's **latency** runs from the user's input to the **next painted frame**, in three parts:

1. **Input delay**: from the input until the event handlers start running. Large when the main thread is busy with another task (long tasks, third-party scripts, hydration).
2. **Processing duration**: the time running all the interaction's handlers (e.g. `pointerdown`, `pointerup`, `click`). Large when handlers are heavy or trigger big re-renders.
3. **Presentation delay**: from handlers finishing to the frame being painted: style, layout, paint. Large with a huge DOM or expensive layout.

The page's INP is the **near-slowest** interaction: on pages with few interactions it's the slowest one; on pages with many, one slowest interaction is ignored for every 50, so a random hiccup doesn't decide the whole session. Example session with 4 interactions:

| Interaction | Input delay | Processing | Presentation | Total |
|---|---|---|---|---|
| Open menu | 10 ms | 20 ms | 15 ms | 45 ms |
| Type in search | 140 ms | 90 ms | 40 ms | **270 ms** |
| Pick a filter | 5 ms | 60 ms | 30 ms | 95 ms |
| Close modal | 8 ms | 12 ms | 10 ms | 30 ms |

INP = 270 ms, "needs improvement". Attribution shows most of it is the search box's input delay: the main thread was busy as the user typed. In Chromium, the `web-vitals` library's attribution (recent versions) also attaches **Long Animation Frames** data, naming the scripts (file, function) that ran in that frame, pointing straight at the culprit.
:::

:::vi
### CLS: tổng xê dịch của "cửa sổ" tệ nhất

1. Mỗi khi một phần tử nhìn thấy được đổi vị trí giữa hai khung hình mà **không** do người dùng vừa tương tác (trong khoảng 500 ms sau input thì không tính), trình duyệt ghi một entry `layout-shift` với một **điểm**: `impact fraction × distance fraction` (phần viewport bị ảnh hưởng nhân với quãng đường dịch chuyển so với viewport).
2. Các xê dịch được gom thành **session window**: các xê dịch cách nhau dưới 1 giây thuộc cùng một cửa sổ, mỗi cửa sổ dài tối đa 5 giây.
3. CLS là **tổng điểm của cửa sổ lớn nhất**, không phải tổng của cả phiên. Nhờ vậy trang mở lâu (SPA) không bị phạt tích lũy vô hạn.

Ví dụ: banner quảng cáo chèn vào đẩy nội dung (0,08), 0,4 giây sau font web tải xong làm chữ đổi cỡ (0,05) → cửa sổ 1 = 0,13. Một phút sau, một xê dịch nhỏ 0,02 → cửa sổ 2 = 0,02. CLS = 0,13, vượt ngưỡng 0,1. Attribution chỉ ra phần tử bị dịch nhiều nhất trong cửa sổ đó, để bạn biết cần đặt sẵn kích thước cho banner hay dùng `font-display`/font fallback có metric khớp.
:::
:::en
### CLS: the total shift of the worst "window"

1. Whenever a visible element moves between two frames **not** caused by a recent user interaction (shifts within 500 ms after input don't count), the browser records a `layout-shift` entry with a **score**: `impact fraction × distance fraction` (the share of the viewport affected times the distance moved relative to the viewport).
2. Shifts are grouped into **session windows**: shifts less than 1 second apart belong to the same window, and each window lasts at most 5 seconds.
3. CLS is **the total score of the largest window**, not the sum over the whole session. That way long-lived pages (SPAs) aren't penalized cumulatively forever.

Example: an ad banner injected above pushes content down (0.08), 0.4 seconds later a web font loads and text resizes (0.05) → window 1 = 0.13. A minute later a small 0.02 shift → window 2 = 0.02. CLS = 0.13, over the 0.1 threshold. Attribution names the element that shifted most in that window, so you know whether to reserve space for the banner or use `font-display`/a metric-matched fallback font.
:::

:::vi
## 4. Từ trình duyệt tới dashboard: vòng đời dữ liệu RUM

Sơ đồ dưới đây ghép các phần trên thành một dòng thời gian của một lượt xem trang. Điểm mấu chốt: **INP và CLS chỉ có giá trị cuối khi người dùng rời trang**, nên thời điểm gửi dữ liệu quyết định dữ liệu có tới được server hay không.

1. Trang tải, các observer (buffered) nhận entry; LCP cập nhật theo ứng viên.
2. Người dùng tương tác: LCP dừng; INP và CLS tiếp tục cập nhật.
3. Trang chuyển sang **ẩn** (`visibilitychange` với `hidden`): người dùng đổi tab, khóa máy, chuyển app, hoặc đóng tab. Đây là **thời điểm cuối cùng đáng tin** để gửi dữ liệu. Sự kiện `unload` không đáng tin trên mobile và làm trang không vào được back/forward cache.
4. Gửi bằng `navigator.sendBeacon`: trình duyệt xếp request vào hàng và gửi nền, kể cả khi trang đã đóng.
5. Collector nhận beacon, gắn thêm thông tin phía server (quốc gia từ IP, rồi bỏ IP), ghi vào kho dữ liệu.
6. Hệ thống tổng hợp tính **phân vị** (p75, p95) theo từng chiều: route pattern (ví dụ `/product/:id`, không phải URL đầy đủ), loại thiết bị, quốc gia, loại mạng, release.

**Vì sao p75 mà không phải trung bình?** Phân bố thời gian tải lệch phải mạnh: đa số nhanh, một đuôi dài rất chậm. Trung bình bị kéo bởi vài giá trị cực lớn và không trả lời được "bao nhiêu người dùng có trải nghiệm tốt". p75 nghĩa là "75% lượt xem tốt bằng hoặc hơn con số này". Ở quy mô lớn, hệ thống không lưu mọi giá trị để sắp xếp mà dùng histogram hoặc cấu trúc xấp xỉ phân vị.
:::
:::en
## 4. From browser to dashboard: the RUM data lifecycle

The diagram below combines the parts above into the timeline of one page view. The key point: **INP and CLS only have their final value when the user leaves**, so when you send data decides whether it reaches the server at all.

1. The page loads; the (buffered) observers receive entries; LCP updates as candidates appear.
2. The user interacts: LCP stops; INP and CLS keep updating.
3. The page becomes **hidden** (`visibilitychange` to `hidden`): the user switches tabs, locks the phone, switches apps or closes the tab. This is the **last reliable moment** to send data. The `unload` event is unreliable on mobile and keeps the page out of the back/forward cache.
4. Send with `navigator.sendBeacon`: the browser queues the request and sends it in the background, even after the page has closed.
5. The collector receives the beacon, adds server-side info (country from the IP, then drops the IP), and writes it to storage.
6. Aggregation computes **percentiles** (p75, p95) per dimension: route pattern (e.g. `/product/:id`, not the full URL), device class, country, network type, release.

**Why p75 and not the average?** Load-time distributions are heavily right-skewed: most views are fast, with a long, very slow tail. An average is dragged by a few huge values and can't answer "how many users have a good experience". p75 means "75% of page views are at least this good". At scale, systems don't store every value to sort; they use histograms or approximate percentile structures.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant P as Page and PerformanceObservers
    participant B as sendBeacon queue
    participant C as RUM collector
    participant D as Aggregation and dashboard
    P->>P: buffered entries, LCP candidates update
    U->>P: first interaction, LCP final, INP starts tracking
    P->>P: layout shifts grouped into session windows
    U->>P: switches tab, visibilitychange hidden
    P->>B: queue LCP, INP, CLS with attribution, route, release
    B->>C: delivered even if tab closes
    C->>D: add country, drop IP, store
    D->>D: p75 per route, device, release
```

```ts
import { onLCP, onINP, onCLS, onTTFB } from 'web-vitals/attribution'

const queue: object[] = []

function enqueue(metric: { name: string; value: number; rating: string; id: string; attribution?: unknown }) {
  queue.push({
    name: metric.name,
    value: metric.value,
    rating: metric.rating,          // 'good' | 'needs-improvement' | 'poor'
    id: metric.id,                  // dedupe: the same metric may be reported more than once
    route: currentRoutePattern(),   // /product/:id, not the full URL (cardinality + privacy)
    release: import.meta.env.VITE_RELEASE,
    attribution: metric.attribution,
  })
}

onLCP(enqueue)
onINP(enqueue)
onCLS(enqueue)
onTTFB(enqueue)

// Flush when the page is hidden: the last reliable moment to send data
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && queue.length) {
    navigator.sendBeacon('/rum/vitals', JSON.stringify(queue.splice(0)))
  }
})

declare function currentRoutePattern(): string
```

:::vi
## 5. Nối frontend với backend: distributed tracing

Người dùng báo "bấm đặt hàng không được". Lỗi ở đâu? Để trả lời, frontend tạo một **trace** cho thao tác và truyền **trace context** sang backend trong header `traceparent` theo chuẩn **W3C Trace Context**. Header có dạng `00-<trace-id 32 ký tự hex>-<parent span id 16 ký tự hex>-<flags>`, ví dụ `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`.

Các bước:

1. Người dùng bấm "Đặt hàng". SDK tạo span gốc `click Place order` với một trace-id mới.
2. Code gọi `fetch('/api/orders')`. SDK tạo span con `POST /api/orders` và thêm header `traceparent` chứa trace-id và id của span đó. Bit cuối (flags) cho biết trace này **được lấy mẫu** hay không, để backend quyết định có ghi theo không.
3. Nếu API khác origin, header tùy chỉnh này làm request **không còn là simple request**, nên trình duyệt gửi **preflight** `OPTIONS` trước. Server phải trả `Access-Control-Allow-Headers: traceparent` (và `tracestate` nếu dùng), nếu không request thật bị chặn. Vì vậy chỉ bật lan truyền cho domain API của mình, không cho mọi domain bên thứ ba.
4. API gateway đọc `traceparent`, tạo span con với **cùng trace-id**, rồi truyền tiếp xuống các service, database.
5. Mọi span được gửi về hệ thống tracing. Khi mở trace-id đó, bạn thấy toàn bộ cây: click → request → gateway → service đơn hàng → truy vấn database 2 giây.

**OpenTelemetry** có SDK cho trình duyệt để tạo span và lan truyền context; các công cụ thương mại có cơ chế tương tự.

**Session replay** (ghi lại thay đổi DOM và tương tác để phát lại như video) rất hữu ích cho lỗi khó tái hiện. Nó hoạt động bằng cách chụp DOM ban đầu rồi ghi các thay đổi qua `MutationObserver`, nên **mọi text trên trang có thể bị ghi lại**. Phải che (mask) input và văn bản nhạy cảm theo mặc định, lấy mẫu thấp, và tuân thủ chính sách dữ liệu.
:::
:::en
## 5. Connecting frontend and backend: distributed tracing

A user reports "clicking place order doesn't work". Where's the failure? To answer, the frontend creates a **trace** for the action and passes **trace context** to the backend in the `traceparent` header per **W3C Trace Context**. The header looks like `00-<32-hex trace-id>-<16-hex parent span id>-<flags>`, e.g. `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`.

The steps:

1. The user clicks "Place order". The SDK creates a root span `click Place order` with a new trace-id.
2. Code calls `fetch('/api/orders')`. The SDK creates a child span `POST /api/orders` and adds a `traceparent` header carrying the trace-id and that span's id. The last bits (flags) say whether this trace **is sampled**, so the backend can decide whether to record it too.
3. If the API is cross-origin, this custom header means the request is **no longer a simple request**, so the browser sends an `OPTIONS` **preflight** first. The server must reply with `Access-Control-Allow-Headers: traceparent` (and `tracestate` if used), or the real request is blocked. So enable propagation only for your own API domains, never for every third-party domain.
4. The API gateway reads `traceparent`, creates a child span with **the same trace-id**, and propagates it down to services and databases.
5. All spans are sent to the tracing system. Opening that trace-id shows the whole tree: click → request → gateway → order service → a 2-second database query.

**OpenTelemetry** has a browser SDK for creating spans and propagating context; commercial tools have similar mechanisms.

**Session replay** (recording DOM changes and interactions to play back like a video) is very helpful for hard-to-reproduce bugs. It works by snapshotting the initial DOM and recording changes via `MutationObserver`, so **any text on the page can be recorded**. Mask inputs and sensitive text by default, sample at a low rate, and follow your data policy.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Browser SDK
    participant GW as API gateway
    participant OS as Order service
    participant DB as Database
    U->>FE: click Place order, root span, new trace-id
    FE->>GW: OPTIONS preflight, asks to allow traceparent
    GW-->>FE: Access-Control-Allow-Headers traceparent
    FE->>GW: POST /api/orders with traceparent
    GW->>OS: same trace-id, child span
    OS->>DB: INSERT order, child span
    DB-->>OS: 2s, slow query
    OS-->>GW: 504 timeout
    GW-->>FE: error, span closed
    Note over FE,DB: one trace-id links click, request and slow query
```

:::vi
## 6. Thiết kế hệ thống giám sát ở quy mô lớn

**Lấy mẫu (sampling).** Với hàng triệu lượt xem, gửi 100% trace và replay rất tốn kém. Chiến lược phổ biến: lỗi gửi gần như toàn bộ (có giới hạn tốc độ), Web Vitals gửi tỷ lệ cao vì payload nhỏ, trace và replay lấy mẫu thấp. **Quyết định lấy mẫu nên đưa ra một lần ở đầu phiên** và áp dụng nhất quán, để một phiên được chọn có đủ dữ liệu từ đầu tới cuối, thay vì mỗi sự kiện tung đồng xu riêng. Với replay, nhiều công cụ cho phép giữ một bộ đệm ngắn trong bộ nhớ và chỉ gửi khi phiên gặp lỗi, để tỷ lệ ghi các phiên có lỗi cao hơn nhiều so với phiên bình thường.

**Lọc nhiễu.** Rất nhiều lỗi không phải của bạn: extension trình duyệt, bot, trình duyệt quá cũ, lỗi `ResizeObserver loop` vô hại, request bị hủy khi người dùng chuyển trang. Cần danh sách bỏ qua (theo message, theo domain của script) và chỉ nhận lỗi từ script của mình (`allowUrls`). Không lọc thì dashboard đầy nhiễu và mọi người ngừng xem.

**Cardinality.** Dùng route pattern thay vì URL đầy đủ, nhóm user agent thành trình duyệt và phiên bản chính. Mỗi chiều có quá nhiều giá trị khác nhau làm chi phí lưu trữ và truy vấn tăng vọt, và mỗi nhóm có quá ít mẫu để phân vị có ý nghĩa.

**Quyền riêng tư và bảo mật.** Không gửi PII (email, số điện thoại, token) trong message lỗi, URL query, breadcrumb. Dùng `beforeSend` để làm sạch, thêm một lớp làm sạch phía server. Tôn trọng consent (GDPR và luật địa phương). Endpoint thu thập là public: giới hạn tốc độ và kích thước payload, và đừng tin dữ liệu gửi lên.

**Chi phí hiệu năng của chính công cụ.** SDK giám sát cũng là JavaScript chạy trên main thread: tải bất đồng bộ, khởi tạo sớm nhưng nhẹ (đủ để bắt lỗi sớm), gửi theo lô bằng `sendBeacon`. Đo cả tác động của nó lên INP.

**Cảnh báo có ý nghĩa.** Cảnh báo theo **tỷ lệ** và **xu hướng**, không theo số tuyệt đối: "tỷ lệ phiên có lỗi tăng gấp đôi sau release X", "LCP p75 của trang checkout vượt 2,5 giây trong 1 giờ", "issue mới ảnh hưởng hơn N người dùng". Mỗi cảnh báo phải có người sở hữu và hành động rõ ràng.

**Gắn với quy trình release.** So sánh chỉ số giữa release mới và cũ; kết hợp với canary và [feature flag](#/fullstack/senior/feature-flags) để tắt nhanh tính năng gây lỗi. Định nghĩa **SLO phía client**, ví dụ "99,5% phiên không có lỗi" hoặc "p75 LCP ≤ 2,5s trên các trang chính", để có ngôn ngữ chung với backend và product (xem [SRE](#/devops/senior/sre)).
:::
:::en
## 6. Designing monitoring at scale

**Sampling.** At millions of page views, sending 100% of traces and replays is expensive. A common strategy: send nearly all errors (rate-limited), Web Vitals at a high rate since the payload is tiny, traces and replays at a low rate. **The sampling decision should be made once at session start** and applied consistently, so a sampled session has complete data from start to finish, instead of every event flipping its own coin. For replay, many tools can keep a short in-memory buffer and only send it when the session hits an error, so sessions with errors are recorded at a much higher rate than normal ones.

**Noise filtering.** Many errors aren't yours: browser extensions, bots, very old browsers, the harmless `ResizeObserver loop` error, requests aborted when users navigate. You need ignore lists (by message, by script domain) and should accept only errors from your own scripts (`allowUrls`). Without filtering, dashboards fill with noise and people stop looking.

**Cardinality.** Use route patterns instead of full URLs, and bucket user agents into browser and major version. A dimension with too many distinct values blows up storage and query cost, and leaves each bucket with too few samples for meaningful percentiles.

**Privacy and security.** Don't send PII (emails, phone numbers, tokens) in error messages, URL queries or breadcrumbs. Use `beforeSend` to scrub, plus a server-side scrubbing layer. Respect consent (GDPR and local law). The collection endpoint is public: rate-limit it, cap payload size, and don't trust what's sent.

**The tool's own performance cost.** A monitoring SDK is JavaScript on the main thread too: load it asynchronously, initialize early but lightly (enough to catch early errors), batch with `sendBeacon`. Measure its impact on INP as well.

**Meaningful alerts.** Alert on **rates** and **trends**, not absolute counts: "the share of sessions with errors doubled after release X", "checkout LCP p75 above 2.5s for an hour", "a new issue affecting more than N users". Every alert needs an owner and a clear action.

**Tie it to releases.** Compare metrics between the new and previous release; combine with canaries and [feature flags](#/fullstack/senior/feature-flags) to switch off a faulty feature quickly. Define **client-side SLOs**, e.g. "99.5% of sessions error-free" or "p75 LCP ≤ 2.5s on key pages", to share a language with backend and product (see [SRE](#/devops/senior/sre)).
:::

```ts
// Sentry-style init: release tagging, filtering, scrubbing, sampling
import * as Sentry from '@sentry/react'

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  release: import.meta.env.VITE_RELEASE,
  environment: import.meta.env.MODE,
  allowUrls: [/https:\/\/(www|static)\.example\.com/], // only our own scripts
  ignoreErrors: ['ResizeObserver loop limit exceeded', 'AbortError'],
  tracesSampleRate: 0.1,                                // 10% of transactions
  tracePropagationTargets: [/^https:\/\/api\.example\.com/], // traceparent only to our API
  beforeSend(event) {
    // Scrub tokens from URLs before they leave the browser
    if (event.request?.url) event.request.url = event.request.url.replace(/token=[^&]+/, 'token=[redacted]')
    return event
  },
})
```

:::vi
## 7. Lỗi hay gặp

- **Không upload source map** hoặc upload sai release: stack trace vô dụng.
- **Nhìn trung bình** thay vì p75, p95 và phân bố theo thiết bị.
- **Chỉ tin Lighthouse** trên máy dev: điểm lab tốt không có nghĩa người dùng thật có trải nghiệm tốt, đặc biệt với INP vốn phụ thuộc tương tác thật.
- **Không lọc nhiễu**: hàng nghìn lỗi từ extension khiến team bỏ qua cả lỗi thật.
- **Gửi PII** trong log lỗi hoặc replay không che dữ liệu.
- **Gửi dữ liệu ở `unload`**: không đáng tin trên mobile và làm hỏng back/forward cache. Dùng `visibilitychange` + `sendBeacon`.
- **Khởi tạo observer không có `buffered: true`** hoặc tải SDK quá muộn: mất LCP và lỗi xảy ra sớm.
- **Lấy mẫu từng sự kiện** thay vì từng phiên: phiên nào cũng thiếu mảnh, không dựng lại được câu chuyện.
- **Gắn `traceparent` cho mọi request** kể cả bên thứ ba: preflight thất bại, request bị chặn.
- **Có dashboard mà không có chủ**: không ai chịu trách nhiệm xem và hành động.
:::
:::en
## 7. Common mistakes

- **Not uploading source maps**, or uploading them under the wrong release: useless stack traces.
- **Looking at averages** instead of p75, p95 and the device breakdown.
- **Trusting only Lighthouse** on a dev machine: a good lab score doesn't mean real users have a good experience, especially for INP, which depends on real interactions.
- **No noise filtering**: thousands of extension errors make the team ignore real ones too.
- **Sending PII** in error logs, or replays without masking.
- **Sending data on `unload`**: unreliable on mobile and breaks the back/forward cache. Use `visibilitychange` + `sendBeacon`.
- **Observers without `buffered: true`**, or loading the SDK too late: missing LCP and early errors.
- **Sampling per event** instead of per session: every session has gaps and you can't reconstruct the story.
- **Adding `traceparent` to every request**, third parties included: failed preflights, blocked requests.
- **Dashboards without owners**: nobody is responsible for looking and acting.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. RUM khác synthetic monitoring thế nào? Cần cả hai không? / How does RUM differ from synthetic monitoring? Do you need both?</summary>

:::vi
Synthetic monitoring chạy kiểm thử từ môi trường cố định như Lighthouse CI hoặc script định kỳ, nên số liệu ổn định, dễ so sánh và chặn regression ngay trong CI trước khi phát hành. Nhưng nó không phản ánh thiết bị, mạng và hành vi thật, và không đo được INP đúng nghĩa vì không có tương tác thật. RUM đọc Performance Timeline trên trình duyệt người dùng thật, cho biết trải nghiệm thực tế theo phân bố thiết bị và quốc gia. Tôi dùng cả hai: synthetic để chặn trước, RUM để biết sự thật sau khi phát hành.
:::
:::en
Synthetic monitoring runs tests from fixed environments like Lighthouse CI or scheduled scripts, so the numbers are stable, comparable, and can block regressions in CI before release. But it doesn't reflect real devices, networks and behavior, and can't measure INP meaningfully without real interactions. RUM reads the Performance Timeline in real users' browsers, showing the actual experience across devices and countries. I use both: synthetic to catch issues early, RUM to know the truth after release.
:::

</details>

<details>
<summary>Q2. Giải thích LCP, INP, CLS được tính thế nào và cách bạn tìm nguyên nhân khi INP kém. / Explain how LCP, INP and CLS are computed, and how you find the cause of a poor INP.</summary>

:::vi
LCP là thời điểm vẽ ứng viên nội dung lớn nhất cuối cùng; trình duyệt cập nhật ứng viên khi phần tử lớn hơn xuất hiện và dừng ở tương tác đầu tiên, tốt là dưới 2,5 giây. INP là độ trễ từ tương tác tới khung hình kế tiếp của tương tác gần chậm nhất trong phiên, tốt là dưới 200 ms. CLS là tổng điểm xê dịch của session window tệ nhất, mỗi cửa sổ gom các xê dịch cách nhau dưới 1 giây và dài tối đa 5 giây, tốt là dưới 0,1. Tất cả đánh giá ở p75. Khi INP kém, tôi xem attribution: phần tử nào, và thời gian nằm ở input delay, processing hay presentation delay. Input delay cao nghĩa là main thread bận, như long task hay script bên thứ ba; processing cao là handler nặng hoặc re-render lớn; presentation cao là DOM lớn hoặc layout tốn kém. Dữ liệu Long Animation Frames ở Chromium chỉ thẳng script thủ phạm, rồi tôi tái hiện bằng Performance panel và sửa đúng chỗ.
:::
:::en
LCP is the paint time of the last largest-content candidate; the browser updates candidates as larger elements appear and stops at the first interaction; good is under 2.5 seconds. INP is the input-to-next-frame latency of the near-slowest interaction in the session; good is under 200 ms. CLS is the total shift score of the worst session window, each window grouping shifts less than 1 second apart and lasting at most 5 seconds; good is under 0.1. All are assessed at p75. For a poor INP I check attribution: which element, and whether the time is in input delay, processing or presentation delay. High input delay means a busy main thread, like long tasks or third-party scripts; high processing means heavy handlers or big re-renders; high presentation means a large DOM or expensive layout. Long Animation Frames data in Chromium names the culprit script, then I reproduce in the Performance panel and fix the right thing.
:::

</details>

<details>
<summary>Q3. Stack trace lỗi trên production chỉ hiện "a.js:1:48213". Bạn thiết lập gì để đọc được? / Production stack traces only show "a.js:1:48213". What do you set up to make them readable?</summary>

:::vi
Tôi cấu hình build sinh source map dạng ẩn, không gắn comment `sourceMappingURL` vào file public. Trong CI, sau khi build, tôi upload source map lên công cụ giám sát kèm release version, thường là git SHA, hoặc dùng debug ID nếu công cụ hỗ trợ, rồi không deploy file map ra CDN công khai. SDK gửi đúng release đó trong mỗi sự kiện để server tra bảng ánh xạ từ vị trí minify về file, dòng và tên hàm gốc. Tôi kiểm tra release ở SDK và ở bước upload là cùng một giá trị. Nếu script tải từ CDN khác origin, tôi thêm `crossorigin="anonymous"` và header CORS để trình duyệt không che lỗi thành "Script error.".
:::
:::en
I configure the build to generate hidden source maps, without a `sourceMappingURL` comment in the public files. In CI, after building, I upload them to the monitoring tool with the release version, usually the git SHA, or use debug IDs if the tool supports them, and don't deploy the map files to the public CDN. The SDK sends that same release with each event so the server can look up the mapping from minified positions to original file, line and function name. I make sure the release in the SDK and in the upload step are the same value. If scripts load from a different-origin CDN, I add `crossorigin="anonymous"` and CORS headers so the browser doesn't mask errors as "Script error.".
:::

</details>

<details>
<summary>Q4. Sau một release, tỷ lệ chuyển đổi trang thanh toán giảm nhưng không có lỗi nào nổi bật. Bạn điều tra thế nào? / After a release, checkout conversion dropped but no errors stand out. How do you investigate?</summary>

:::vi
Tôi so sánh dữ liệu RUM giữa release mới và cũ cho riêng trang checkout, chia theo thiết bị và trình duyệt: LCP, INP, CLS có xấu đi không, đặc biệt ở thiết bị tầm thấp, và attribution chỉ vào phần tử nào. Tôi xem tỷ lệ lỗi API và lỗi bị nuốt mất, ví dụ catch rồi không báo, cùng lỗi tải tài nguyên như script thanh toán bên thứ ba, vốn chỉ bắt được bằng listener ở capture phase. Tôi xem session replay của các phiên bỏ ngang để thấy người dùng kẹt ở đâu, ví dụ nút bị đẩy xuống do CLS hoặc nút không phản hồi vì main thread bận. Nếu nghi ngờ release, tôi tắt tính năng mới bằng feature flag hoặc rollback để xác nhận, rồi thêm cảnh báo theo tỷ lệ cho đúng chỉ số đó.
:::
:::en
I compare RUM data between the new and previous release for the checkout page only, segmented by device and browser: did LCP, INP or CLS get worse, especially on low-end devices, and which element does attribution point at? I check API error rates and swallowed errors, like a catch that never reports, plus resource load failures such as a third-party payment script, which only a capture-phase listener catches. I watch session replays of abandoned sessions to see where users get stuck, for example a button pushed down by layout shift or a button unresponsive because the main thread is busy. If I suspect the release, I turn the new feature off with a flag or roll back to confirm, then add a rate-based alert for that exact metric.
:::

</details>

<details>
<summary>Q5. Làm sao tránh để hệ thống giám sát gửi dữ liệu nhạy cảm của người dùng? / How do you keep monitoring from sending users' sensitive data?</summary>

:::vi
Tôi làm sạch dữ liệu ngay ở client bằng hook `beforeSend`: xóa token và thông tin cá nhân khỏi URL, message lỗi và breadcrumb, và dùng route pattern thay vì URL đầy đủ. Session replay ghi lại DOM qua MutationObserver nên phải che toàn bộ input và văn bản nhạy cảm theo mặc định. Tôi không gắn email hay tên vào sự kiện, chỉ dùng ID ẩn danh. Thu thập phải tôn trọng consent, có thêm lớp làm sạch phía server, và collector bỏ IP sau khi suy ra quốc gia. Tôi cũng định kỳ kiểm tra dữ liệu thật trong công cụ để chắc không có gì lọt qua.
:::
:::en
I scrub data on the client with a `beforeSend` hook: remove tokens and personal data from URLs, error messages and breadcrumbs, and use route patterns instead of full URLs. Session replay records the DOM via MutationObserver, so it must mask all inputs and sensitive text by default. I don't attach emails or names to events, only an anonymous ID. Collection respects consent, there's a second scrubbing layer on the server, and the collector drops the IP after deriving the country. I also periodically review real data in the tool to be sure nothing slips through.
:::

</details>

<details>
<summary>Q6. Vì sao dữ liệu INP và CLS của bạn bị thiếu nhiều so với LCP? / Why is so much of your INP and CLS data missing compared with LCP?</summary>

:::vi
INP và CLS chỉ có giá trị cuối khi người dùng rời trang, nên nếu code gửi dữ liệu ở `unload` hoặc `beforeunload` thì trên mobile rất nhiều lượt bị mất, vì người dùng thường chuyển app hoặc khóa máy chứ không đóng tab, và các sự kiện đó không chạy đáng tin. Cách đúng là gửi khi `visibilitychange` chuyển sang `hidden` bằng `sendBeacon`, và chấp nhận gửi nhiều lần với cùng metric id để server lấy giá trị mới nhất. Ngoài ra INP chỉ có khi phiên có tương tác, và một số trình duyệt chưa hỗ trợ đủ API Event Timing hay Layout Instability, nên mẫu từ các trình duyệt đó sẽ thiếu. Tôi kiểm tra tỷ lệ phủ theo trình duyệt trước khi kết luận.
:::
:::en
INP and CLS only have final values when the user leaves, so if code sends data on `unload` or `beforeunload`, many views on mobile are lost, since users usually switch apps or lock the phone rather than close the tab, and those events don't fire reliably. The right approach is to send on `visibilitychange` to `hidden` via `sendBeacon`, accepting multiple sends with the same metric id so the server keeps the latest value. Also, INP only exists when the session had an interaction, and some browsers don't fully support the Event Timing or Layout Instability APIs, so samples from those browsers will be missing. I check coverage per browser before drawing conclusions.
:::

</details>

:::vi
## 9. Tóm tắt

- Frontend chạy trên máy người dùng; cần giám sát lỗi, hiệu năng thật và trace để không bị mù.
- Pipeline lỗi: bắt (`error` capture phase, `unhandledrejection`, error boundary, API client) → ngữ cảnh và breadcrumb → làm sạch → giới hạn → gửi → giải mã bằng source map đúng release → gom nhóm theo fingerprint → cảnh báo.
- Số đo đến từ Performance Timeline qua `PerformanceObserver` (`buffered: true`); hỗ trợ khác nhau giữa trình duyệt.
- LCP: ứng viên lớn nhất cuối cùng trước tương tác đầu; INP: tương tác gần chậm nhất, chia input delay, processing, presentation; CLS: session window tệ nhất. Đánh giá ở p75.
- Gửi khi trang ẩn bằng `sendBeacon`; tổng hợp phân vị theo route pattern, thiết bị, release.
- `traceparent` nối click với span backend; cần CORS cho header và chỉ bật cho API của mình. Replay phải che dữ liệu.
- Ở quy mô lớn: lấy mẫu theo phiên, lọc nhiễu, kiểm soát cardinality, làm sạch PII, cảnh báo theo tỷ lệ, gắn với release và SLO.
:::
:::en
## 9. Summary

- The frontend runs on users' machines; you need error, real-performance and trace monitoring to avoid flying blind.
- The error pipeline: capture (capture-phase `error`, `unhandledrejection`, error boundaries, API client) → context and breadcrumbs → scrub → rate-limit → send → symbolicate with the right release's source map → group by fingerprint → alert.
- Numbers come from the Performance Timeline via `PerformanceObserver` (`buffered: true`); support differs between browsers.
- LCP: the last largest candidate before the first interaction; INP: the near-slowest interaction, split into input delay, processing, presentation; CLS: the worst session window. Assessed at p75.
- Send on page hide with `sendBeacon`; aggregate percentiles by route pattern, device and release.
- `traceparent` links a click to backend spans; the header needs CORS and should only go to your own APIs. Replays must mask data.
- At scale: per-session sampling, noise filtering, cardinality control, PII scrubbing, rate-based alerts, tied to releases and SLOs.
:::
