---
title_vi: Hiệu năng web và Core Web Vitals
title_en: Web performance and Core Web Vitals
summary_vi: "LCP, INP, CLS được trình duyệt đo chính xác thế nào, vì sao một trang bị chậm ở từng chỉ số, và cách sửa đúng chỗ: phân rã LCP, preload scanner và độ ưu tiên tải, long task và yield, công thức layout shift, lab data so với field data, quy trình đo và chặn hồi quy."
summary_en: "How the browser actually measures LCP, INP and CLS, why a page is slow on each one, and how to fix the right thing: the LCP breakdown, the preload scanner and fetch priority, long tasks and yielding, the layout shift formula, lab vs field data, and a workflow for measuring and preventing regressions."
tags: performance, core-web-vitals, browser, lighthouse, interview
---

:::vi
## 1. Vấn đề: "trang chậm" nghĩa là gì?

"Trang chậm" là một cảm nhận mơ hồ. Chậm lúc tải? Chậm khi bấm nút? Hay giao diện nhảy lung tung làm bấm nhầm? Để tối ưu được, cần **đo được**, và đo theo góc nhìn của người dùng chứ không phải theo thời gian server trả về. Server trả HTML trong 100ms vẫn có thể cho ra một trang mà người dùng nhìn thấy màn hình trắng 4 giây, vì phần lớn thời gian nằm ở trình duyệt: tải CSS, tải và chạy JS, tải ảnh, layout, paint.

Vì vậy các chỉ số hiện đại là **user-centric**: chúng đo những khoảnh khắc người dùng *cảm nhận được*. Google gom ba khoảnh khắc quan trọng nhất thành bộ **Core Web Vitals**:

- **Tải (loading)**: nội dung chính hiện ra lúc nào? → **LCP**
- **Phản hồi (interactivity)**: bấm vào thì bao lâu giao diện mới thay đổi? → **INP**
- **Ổn định thị giác (visual stability)**: bố cục có nhảy bất ngờ không? → **CLS**

Các chỉ số này cũng được Google dùng như một tín hiệu trong xếp hạng tìm kiếm, nên không chỉ dev mà cả team SEO và business đều quan tâm.

Một trang được coi là "đạt" khi **percentile thứ 75 (p75)** của các lượt truy cập nằm trong ngưỡng tốt, tính riêng cho mobile và desktop. Vì sao p75 mà không phải trung bình? Trung bình bị kéo bởi số đông người dùng máy mạnh, mạng nhanh và che mất nhóm máy yếu. p75 nghĩa là "ít nhất 3/4 người dùng có trải nghiệm tốt", đủ khắt khe mà không bị vài giá trị ngoại lai cực đoan chi phối.

Bài này tập trung vào cách đo và cơ chế đằng sau từng chỉ số. Pipeline render (DOM, CSSOM, layout, paint) được giải thích ở [Trình duyệt render trang](#/frontend/middle/browser-rendering), còn event loop ở [Event loop](#/frontend/junior/event-loop).
:::
:::en
## 1. The problem: what does "the page is slow" mean?

"The page is slow" is a vague feeling. Slow to load? Slow when you click a button? Or the layout jumps around so you tap the wrong thing? To optimize you need to **measure**, and measure from the user's point of view rather than by server response time. A server can return HTML in 100ms and the user can still stare at a white screen for 4 seconds, because most of the time is spent in the browser: downloading CSS, downloading and running JS, downloading images, layout, paint.

That's why modern metrics are **user-centric**: they measure moments the user *perceives*. Google groups the three most important moments into the **Core Web Vitals**:

- **Loading**: when does the main content appear? → **LCP**
- **Interactivity**: after a click, how long until the UI changes? → **INP**
- **Visual stability**: does the layout shift unexpectedly? → **CLS**

Google also uses these metrics as a signal in search ranking, so it's not only developers who care, but SEO and business teams too.

A page "passes" when the **75th percentile (p75)** of visits falls within the good threshold, measured separately for mobile and desktop. Why p75 and not the average? The average gets pulled by the many users on fast devices and networks and hides the slow-device group. p75 means "at least 3 out of 4 users have a good experience": strict enough, without being dominated by a few extreme outliers.

This article focuses on how each metric is measured and the mechanisms behind it. The rendering pipeline (DOM, CSSOM, layout, paint) is covered in [How browsers render](#/frontend/middle/browser-rendering), and the event loop in [Event loop](#/frontend/junior/event-loop).
:::

| Chỉ số / Metric | Đo gì / Measures | Tốt / Good | Cần cải thiện / Needs improvement | Kém / Poor |
|---|---|---|---|---|
| **LCP** (Largest Contentful Paint) | Thời điểm phần tử nội dung lớn nhất hiện ra / When the largest content element renders | ≤ 2.5s | ≤ 4s | > 4s |
| **INP** (Interaction to Next Paint) | Độ trễ từ tương tác đến khung hình kế tiếp / Latency from interaction to next frame | ≤ 200ms | ≤ 500ms | > 500ms |
| **CLS** (Cumulative Layout Shift) | Mức độ bố cục bị dịch chuyển bất ngờ / How much the layout shifts unexpectedly | ≤ 0.1 | ≤ 0.25 | > 0.25 |

:::vi
## 2. Dòng thời gian tải một trang

Trước khi đi vào từng chỉ số, hãy xem chuyện gì xảy ra từ lúc người dùng bấm vào link tới lúc trang dùng được. Các mốc chính:

1. **Navigation bắt đầu**: trình duyệt phân giải DNS, mở kết nối TCP và TLS (nếu chưa có), gửi request HTML. Redirect nằm ở đây và mỗi redirect là thêm một vòng request.
2. **TTFB (Time to First Byte)**: byte đầu tiên của HTML về tới. TTFB gồm thời gian mạng cộng thời gian server xử lý (query database, render SSR...).
3. **Parse HTML và preload scanner**: parser chính dựng DOM từ trên xuống. Song song, một **preload scanner** (bộ quét tải trước) lướt nhanh phần HTML phía trước để tìm `<link>`, `<script src>`, `<img src>` và bắt đầu tải chúng sớm, kể cả khi parser chính đang bị chặn bởi một script đồng bộ.
4. **Tài nguyên chặn render**: CSS trong `<head>` chặn việc vẽ lần đầu (trình duyệt không muốn vẽ nội dung chưa có style rồi vẽ lại). Script đồng bộ không có `defer`/`async` chặn parser.
5. **FCP (First Contentful Paint)**: lần đầu tiên có chữ hoặc ảnh được vẽ.
6. **LCP**: phần tử lớn nhất trong viewport được vẽ.
7. **Hydration / JS khởi tạo**: framework gắn event handler. Trong khoảng này trang *trông* xong nhưng click có thể chưa phản hồi hoặc phản hồi chậm, vì main thread đang bận chạy JS.
8. **Tương tác**: mỗi lần người dùng click hay gõ phím là một mẫu đo cho INP, kéo dài suốt phiên truy cập. CLS cũng được cộng dồn suốt phiên.

Sơ đồ dưới đây đặt các mốc này lên trục thời gian giữa trình duyệt, mạng và main thread. Điều quan trọng cần thấy: LCP là chuyện của giai đoạn tải, còn INP và CLS kéo dài **cả vòng đời** của trang, nên một SPA tải nhanh vẫn có thể có INP rất kém.
:::
:::en
## 2. The timeline of a page load

Before each metric, let's look at what happens from the moment the user clicks a link to the moment the page is usable. The main milestones:

1. **Navigation starts**: the browser resolves DNS, opens TCP and TLS connections (if none exist), sends the HTML request. Redirects live here, and each redirect is another request round trip.
2. **TTFB (Time to First Byte)**: the first byte of HTML arrives. TTFB is network time plus server processing time (database queries, SSR rendering...).
3. **HTML parsing and the preload scanner**: the main parser builds the DOM top to bottom. In parallel, a **preload scanner** skims the upcoming HTML for `<link>`, `<script src>` and `<img src>` and starts fetching them early, even while the main parser is blocked on a synchronous script.
4. **Render-blocking resources**: CSS in `<head>` blocks the first paint (the browser doesn't want to paint unstyled content and repaint it). Synchronous scripts without `defer`/`async` block the parser.
5. **FCP (First Contentful Paint)**: the first time any text or image is painted.
6. **LCP**: the largest element in the viewport is painted.
7. **Hydration / JS startup**: the framework attaches event handlers. During this window the page *looks* done but clicks may not respond, or respond slowly, because the main thread is busy running JS.
8. **Interactions**: every click or key press is a sample for INP, for the whole visit. CLS also accumulates across the whole visit.

The diagram below places these milestones on a timeline across the browser, the network and the main thread. The key point: LCP is about the loading phase, while INP and CLS span the **whole lifetime** of the page, so a fast-loading SPA can still have terrible INP.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant N as Network and server
    participant M as Main thread
    U->>B: click link
    B->>N: DNS, TCP, TLS, request HTML
    N-->>B: first byte of HTML (TTFB)
    B->>N: preload scanner fetches CSS, JS, hero image
    B->>M: parse HTML, build DOM and CSSOM
    M-->>U: first text painted (FCP)
    N-->>B: hero image downloaded
    M-->>U: hero image painted (LCP)
    M->>M: run JS bundle, hydrate
    U->>M: click button
    M-->>U: next frame painted (one INP sample)
    Note over U,M: INP and CLS keep accumulating until the page is closed
```

:::vi
## 3. LCP: trình duyệt chọn và đo phần tử nào?

**Cách trình duyệt tính LCP**, từng bước:

1. Mỗi khi vẽ một khung hình, trình duyệt xem các phần tử vừa được vẽ có thuộc loại được tính không: `<img>`, `<image>` trong SVG, ảnh poster của `<video>`, phần tử có `background-image` dạng `url()`, và các khối chứa chữ.
2. Kích thước được tính là **phần diện tích nhìn thấy trong viewport**: phần bị cắt hoặc nằm ngoài màn hình không tính, margin/padding/border không tính. Với ảnh bị thu nhỏ, lấy kích thước hiển thị; với ảnh bị phóng to, lấy kích thước gốc (để ảnh mờ phóng to không được lợi).
3. Nếu phần tử mới vẽ lớn hơn ứng viên hiện tại, trình duyệt phát ra một entry `largest-contentful-paint` mới. Vì vậy trong lúc tải có thể có **nhiều** entry: đầu tiên là tiêu đề chữ, sau đó ảnh hero tải xong thì thay thế.
4. Trình duyệt **ngừng** tìm ứng viên mới khi người dùng tương tác lần đầu (click, gõ phím, cuộn), vì sau đó nội dung thay đổi do người dùng, không còn là "tải trang".
5. Giá trị LCP cuối cùng là thời điểm của entry cuối cùng, tính từ lúc bắt đầu navigation.

Hệ quả thực tế: LCP gần như luôn là **một ảnh lớn hoặc một khối chữ lớn ở màn hình đầu**. Biết phần tử nào là LCP (DevTools hiển thị trong tab Performance) là bước đầu tiên của mọi việc tối ưu.

**Phân rã LCP thành bốn phần.** Mọi LCP dạng ảnh đều có thể chia thành:

1. **TTFB**: chờ byte đầu tiên của HTML.
2. **Resource load delay**: từ TTFB đến lúc trình duyệt *bắt đầu* tải ảnh LCP. Phần này phản ánh việc ảnh được **phát hiện** muộn hay sớm.
3. **Resource load duration**: thời gian tải chính ảnh đó (phụ thuộc dung lượng và băng thông).
4. **Element render delay**: ảnh đã về nhưng chưa vẽ được, vì CSS chặn render chưa xong, vì JS đang chiếm main thread, hoặc vì phần tử chưa được JS chèn vào DOM.

Với LCP dạng chữ, phần 2 và 3 bằng 0 (trừ khi chờ web font). Sơ đồ dưới cho thấy mỗi phần tương ứng với nguyên nhân và hướng sửa nào.
:::
:::en
## 3. LCP: which element does the browser pick and measure?

**How the browser computes LCP**, step by step:

1. Every time it paints a frame, the browser checks whether newly painted elements are of a counted type: `<img>`, `<image>` inside SVG, a `<video>` poster image, elements with a `url()` `background-image`, and block elements containing text.
2. The size is the **area visible in the viewport**: clipped or off-screen parts don't count, nor do margin/padding/border. For downscaled images the displayed size is used; for upscaled images the intrinsic size is used (so a blurry stretched image doesn't benefit).
3. If a newly painted element is larger than the current candidate, the browser emits a new `largest-contentful-paint` entry. So during loading there can be **several** entries: first a text heading, then the hero image replaces it once loaded.
4. The browser **stops** looking for new candidates on the first user interaction (click, key press, scroll), because content changes after that are driven by the user, not by page load.
5. The final LCP value is the time of the last entry, measured from navigation start.

The practical consequence: LCP is almost always **a large image or a large block of text above the fold**. Knowing which element is the LCP (DevTools shows it in the Performance panel) is the first step of any optimization.

**Breaking LCP into four parts.** Any image LCP can be split into:

1. **TTFB**: waiting for the first byte of HTML.
2. **Resource load delay**: from TTFB until the browser *starts* downloading the LCP image. This reflects whether the image is **discovered** early or late.
3. **Resource load duration**: the time to download that image (depends on size and bandwidth).
4. **Element render delay**: the image has arrived but can't be painted yet, because render-blocking CSS isn't done, JS is hogging the main thread, or JS hasn't inserted the element into the DOM yet.

For a text LCP, parts 2 and 3 are zero (unless waiting for a web font). The diagram below maps each part to its typical causes and fixes.
:::

```mermaid
flowchart LR
    NAV["Navigation start"] --> T1["1. TTFB"]
    T1 --> T2["2. Resource load delay"]
    T2 --> T3["3. Resource load duration"]
    T3 --> T4["4. Element render delay"]
    T4 --> LCP(("LCP"))
    T1 -.-> F1["Slow server, no CDN cache, redirects"]
    T2 -.-> F2["Image discovered late: injected by JS, lazy-loaded, CSS background"]
    T3 -.-> F3["Image too heavy: wrong format, no srcset"]
    T4 -.-> F4["Render-blocking CSS, long JS tasks, client-side rendering"]
```

:::vi
**Ví dụ có số liệu.** Một trang sản phẩm có LCP 4,2 giây trên mobile. Ghi trace và đọc phân rã:

| Phần / Part | Trước / Before | Nguyên nhân / Cause | Sau khi sửa / After |
|---|---|---|---|
| TTFB | 600ms | SSR không cache | 300ms (cache HTML ở CDN 60s) |
| Load delay | 1800ms | Ảnh được React chèn sau khi tải API | 50ms (`<img>` có sẵn trong HTML do SSR) |
| Load duration | 1200ms | JPEG 900KB | 400ms (AVIF + `srcset`) |
| Render delay | 600ms | Bundle JS lớn chạy trước khi vẽ | 200ms (`defer`, tách bundle) |
| **LCP** | **4200ms** | | **950ms** |

Bài học: phần lớn nhất ở đây không phải dung lượng ảnh mà là **load delay**, tức là ảnh bị phát hiện muộn. Nén ảnh mà không sửa việc phát hiện thì chỉ giảm được một phần nhỏ. Đây là lý do luôn phải **phân rã trước khi sửa**. (Các con số trong bảng là ví dụ minh họa, không phải benchmark.)
:::
:::en
**A worked example.** A product page has a 4.2-second LCP on mobile. Record a trace and read the breakdown:

| Phần / Part | Trước / Before | Nguyên nhân / Cause | Sau khi sửa / After |
|---|---|---|---|
| TTFB | 600ms | SSR không cache | 300ms (cache HTML ở CDN 60s) |
| Load delay | 1800ms | Ảnh được React chèn sau khi tải API | 50ms (`<img>` có sẵn trong HTML do SSR) |
| Load duration | 1200ms | JPEG 900KB | 400ms (AVIF + `srcset`) |
| Render delay | 600ms | Bundle JS lớn chạy trước khi vẽ | 200ms (`defer`, tách bundle) |
| **LCP** | **4200ms** | | **950ms** |

The lesson: the biggest part here isn't image size, it's **load delay**, meaning the image was discovered late. Compressing the image without fixing discovery only shaves off a small slice. That's why you always **break it down before fixing**. (The numbers in the table are illustrative, not a benchmark.)
:::

:::vi
## 4. Tối ưu LCP: phát hiện sớm, ưu tiên cao, tải nhẹ

**Vì sao ảnh trong HTML được tải sớm hơn ảnh do JS chèn?** Preload scanner chỉ đọc **markup**. Nó thấy `<img src="hero.avif">` ngay khi HTML về và bắt đầu tải. Nhưng nếu ảnh được chèn bởi React sau khi tải bundle, chạy JS, gọi API rồi render, thì trình duyệt chỉ biết đến ảnh sau toàn bộ chuỗi đó. Tương tự với `background-image` trong CSS: trình duyệt phải tải CSS, parse, rồi khớp selector với DOM mới biết cần ảnh đó.

**Độ ưu tiên tải (fetch priority).** Trình duyệt không tải mọi thứ cùng độ ưu tiên. CSS trong `<head>` được ưu tiên cao vì chặn render. Ảnh thường bắt đầu với độ ưu tiên thấp, vì lúc phát hiện, trình duyệt chưa layout nên chưa biết ảnh có nằm trong viewport không. Chrome nâng ưu tiên cho ảnh trong viewport sau khi layout, nhưng lúc đó đã mất thời gian. `fetchpriority="high"` báo trước cho trình duyệt: "ảnh này quan trọng, tải ngay với ưu tiên cao".

**Vì sao không được lazy-load ảnh hero?** `loading="lazy"` bảo trình duyệt **chờ** tới khi layout xong và biết ảnh gần viewport mới tải. Với ảnh nằm dưới màn hình, đó là tiết kiệm băng thông. Với ảnh LCP, đó là cố tình đẩy nó ra sau CSS, JS và layout.

Các kỹ thuật theo từng phần:

- **TTFB**: cache HTML ở CDN khi có thể, dùng SSR/SSG thay vì render hoàn toàn ở client cho trang quan trọng (xem [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)), bỏ redirect thừa.
- **Load delay**: `<img>` trực tiếp trong HTML; nếu buộc phải dùng background hoặc ảnh do JS chọn thì `<link rel="preload" as="image">`; `fetchpriority="high"`; `<link rel="preconnect">` tới origin chứa ảnh (CDN ảnh) để kết nối TCP/TLS được mở sẵn.
- **Load duration**: AVIF/WebP, `srcset` + `sizes` để điện thoại không phải tải ảnh 1600px, nén hợp lý, CDN gần người dùng.
- **Render delay**: inline critical CSS, `defer` cho script, cắt CSS và JS không dùng, tránh để nội dung chính phụ thuộc vào việc JS chạy xong.
:::
:::en
## 4. Optimizing LCP: discover early, prioritize, ship fewer bytes

**Why is an image in the HTML fetched earlier than one inserted by JS?** The preload scanner only reads **markup**. It sees `<img src="hero.avif">` as soon as the HTML arrives and starts downloading. But if React inserts the image after downloading the bundle, running JS, calling an API and rendering, the browser only learns about it after that whole chain. Same with a CSS `background-image`: the browser has to download the CSS, parse it, and match selectors against the DOM before it knows the image is needed.

**Fetch priority.** The browser doesn't load everything at the same priority. CSS in `<head>` gets high priority because it blocks rendering. Images usually start at low priority, because at discovery time the browser hasn't done layout and doesn't know whether the image is in the viewport. Chrome boosts in-viewport images after layout, but time has already been lost. `fetchpriority="high"` tells the browser up front: "this image matters, fetch it now at high priority".

**Why must you not lazy-load the hero image?** `loading="lazy"` tells the browser to **wait** until layout is done and it knows the image is near the viewport. For below-the-fold images that saves bandwidth. For the LCP image it deliberately pushes it behind CSS, JS and layout.

Techniques per part:

- **TTFB**: cache HTML at the CDN where possible, use SSR/SSG instead of pure client-side rendering for key pages (see [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)), drop unnecessary redirects.
- **Load delay**: put the `<img>` directly in the HTML; if you must use a background or a JS-chosen image, add `<link rel="preload" as="image">`; `fetchpriority="high"`; `<link rel="preconnect">` to the image origin (an image CDN) so the TCP/TLS connection is already open.
- **Load duration**: AVIF/WebP, `srcset` + `sizes` so phones don't download a 1600px image, sensible compression, a CDN close to users.
- **Render delay**: inline critical CSS, `defer` scripts, remove unused CSS and JS, don't make the main content depend on JS finishing.
:::

```html
<head>
  <!-- Open the connection to the image CDN early -->
  <link rel="preconnect" href="https://img.example-cdn.com" />
  <!-- Critical CSS inline, the rest loaded without blocking first paint -->
  <style>/* above-the-fold styles */</style>
  <script src="/app.js" defer></script>
</head>
<body>
  <!-- LCP hero image: in the HTML, high priority, responsive, NOT lazy -->
  <img
    src="https://img.example-cdn.com/hero-800.avif"
    srcset="https://img.example-cdn.com/hero-400.avif 400w,
            https://img.example-cdn.com/hero-800.avif 800w,
            https://img.example-cdn.com/hero-1600.avif 1600w"
    sizes="(max-width: 600px) 100vw, 800px"
    width="800" height="450"
    fetchpriority="high"
    alt="Summer collection"
  />

  <!-- Below-the-fold images: lazy-load, still with dimensions to avoid CLS -->
  <img src="/product.webp" width="300" height="300" loading="lazy" alt="Product" />
</body>
```

:::vi
## 5. INP: một tương tác thực sự tốn thời gian ở đâu

**Một "tương tác" là gì?** Với trình duyệt, một click không phải một sự kiện mà là một nhóm: `pointerdown`, `pointerup`, `click` (với bàn phím là `keydown`, `keyup`). Trình duyệt đo qua **Event Timing API**, gom các sự kiện cùng một tương tác lại và lấy thời gian dài nhất.

**Độ trễ của một tương tác**, tính từ lúc phần cứng ghi nhận input tới khi khung hình tiếp theo được vẽ, gồm ba phần:

1. **Input delay**: sự kiện đã có nhưng main thread đang bận một task khác (ví dụ một long task của script quảng cáo). Task xử lý sự kiện phải xếp hàng chờ, đúng như trong [event loop](#/frontend/junior/event-loop): không có gì ngắt được task đang chạy.
2. **Processing time**: chạy tất cả event handler của nhóm sự kiện đó (kể cả microtask sinh ra, ví dụ re-render của React chạy đồng bộ trong handler).
3. **Presentation delay**: sau khi handler xong, trình duyệt phải chạy `requestAnimationFrame`, tính style, layout, paint và composite để ra khung hình mới. DOM thay đổi càng lớn thì phần này càng dài.

**Giá trị INP của một trang.** Trình duyệt ghi lại mọi tương tác trong suốt phiên. INP báo cáo tương tác **chậm nhất**, nhưng với trang có rất nhiều tương tác, cứ mỗi 50 tương tác thì bỏ qua một giá trị cao nhất, để một lần giật hy hữu không quyết định toàn bộ. Rồi như mọi Core Web Vital, Google lấy p75 trên tất cả lượt truy cập.

**INP thay FID từ tháng 3/2024.** FID chỉ đo *input delay* của *tương tác đầu tiên*, bỏ qua thời gian handler chạy và thời gian vẽ. Một trang có FID tốt vẫn có thể bấm vào nút "Thêm vào giỏ" mà 600ms sau mới thấy phản hồi. INP đo đúng thứ người dùng cảm nhận: từ lúc bấm tới lúc **thấy** thay đổi.

Sơ đồ dưới đây theo dõi một click rơi đúng vào lúc main thread đang chạy một long task.
:::
:::en
## 5. INP: where an interaction actually spends its time

**What is an "interaction"?** To the browser, a click isn't one event but a group: `pointerdown`, `pointerup`, `click` (for keyboard, `keydown`, `keyup`). The browser measures via the **Event Timing API**, groups events belonging to the same interaction, and takes the longest duration.

**The latency of one interaction**, from when the hardware registers the input until the next frame is painted, has three parts:

1. **Input delay**: the event exists but the main thread is busy with another task (say, a long task from an ad script). The event-handling task has to wait in the queue, exactly as in the [event loop](#/frontend/junior/event-loop): nothing interrupts a running task.
2. **Processing time**: running every event handler for that group of events (including microtasks they create, e.g. a React re-render that runs synchronously inside the handler).
3. **Presentation delay**: after the handlers finish, the browser has to run `requestAnimationFrame`, compute style, layout, paint and composite to produce the new frame. The bigger the DOM change, the longer this is.

**A page's INP value.** The browser records every interaction during the visit. INP reports the **slowest** one, but on pages with many interactions it ignores one highest value for every 50 interactions, so one rare hiccup doesn't decide everything. Then, as with every Core Web Vital, Google takes p75 across all visits.

**INP replaced FID in March 2024.** FID only measured the *input delay* of the *first interaction*, ignoring handler time and paint time. A page with a good FID could still show feedback 600ms after you tap "Add to cart". INP measures what users actually feel: from the tap until they **see** a change.

The diagram below follows a click that lands while the main thread is running a long task.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant Q as Task queue
    participant M as Main thread
    participant R as Rendering
    Note over M: long task running (third-party script, 180ms)
    U->>Q: pointerdown, pointerup, click
    Note over Q: input delay, event waits in queue
    M->>M: long task finishes
    Q->>M: dispatch events, run handlers (processing time)
    M->>M: setState, React re-renders 2000 rows
    M->>R: handlers done
    R->>R: rAF, style, layout, paint (presentation delay)
    R-->>U: next frame visible, INP sample = total
```

:::vi
**Ví dụ có số liệu.** Người dùng bấm vào bộ lọc "Giá thấp đến cao" trên trang danh sách:

| Giai đoạn / Phase | Thời gian / Time | Chuyện gì đang xảy ra / What's happening |
|---|---|---|
| Input delay | 120ms | Script chat widget đang chạy một task 150ms, click rơi vào giữa |
| Processing | 260ms | Handler sắp xếp 5000 sản phẩm và React render lại toàn bộ danh sách |
| Presentation | 90ms | Layout lại 5000 dòng DOM |
| **Tổng / Total** | **470ms** | Mức "cần cải thiện" |

Sửa theo từng phần: trì hoãn chat widget tới khi người dùng mở nó (input delay giảm), virtualize danh sách để chỉ render khoảng 30 dòng nhìn thấy (processing và presentation cùng giảm), và hiển thị trạng thái "đang lọc" ngay rồi mới sắp xếp (người dùng thấy phản hồi ở khung hình đầu tiên). Một lần nữa, các con số chỉ để minh họa.
:::
:::en
**A worked example.** A user taps the "Price low to high" filter on a listing page:

| Giai đoạn / Phase | Thời gian / Time | Chuyện gì đang xảy ra / What's happening |
|---|---|---|
| Input delay | 120ms | Script chat widget đang chạy một task 150ms, click rơi vào giữa |
| Processing | 260ms | Handler sắp xếp 5000 sản phẩm và React render lại toàn bộ danh sách |
| Presentation | 90ms | Layout lại 5000 dòng DOM |
| **Tổng / Total** | **470ms** | Mức "cần cải thiện" |

Fix each part: defer the chat widget until the user opens it (less input delay), virtualize the list so only the ~30 visible rows render (less processing and presentation), and show a "filtering" state immediately before sorting (the user sees feedback in the very next frame). Again, the numbers are only illustrative.
:::

:::vi
## 6. Long task, TBT và nghệ thuật nhường main thread

**Long task** là task chạy trên main thread lâu hơn **50ms**. Vì sao lại 50ms? Mục tiêu là phản hồi input trong khoảng 100ms. Nếu mọi task đều dưới 50ms, một input đến vào lúc tệ nhất chỉ phải chờ tối đa 50ms, còn lại 50ms để chạy handler và vẽ.

**TBT (Total Blocking Time)** là chỉ số lab gần nhất với INP. Với mỗi long task giữa FCP và lúc trang ổn định, lấy phần **vượt quá 50ms**, rồi cộng lại. Ví dụ ba task dài 250ms, 90ms và 35ms:

| Task | Thời lượng / Duration | Phần bị chặn / Blocking part |
|---|---|---|
| A | 250ms | 200ms |
| B | 90ms | 40ms |
| C | 35ms | 0ms (không phải long task / not a long task) |
| **TBT** | | **240ms** |

Chia task A thành năm task 50ms thì phần bị chặn của nó về 0, dù tổng thời gian CPU không đổi. Đó là ý chính: **tổng công việc giữ nguyên, nhưng giữa các mẩu, trình duyệt có cơ hội xử lý input và vẽ**.

**Cách nhường (yield) đúng.** Phải nhường bằng một **task mới**, không phải microtask, vì microtask chạy hết trước khi trình duyệt được render. Có hai lựa chọn chính:

- `setTimeout(resolve, 0)`: phần tiếp theo được xếp vào **cuối** task queue. Mọi task khác đang chờ (kể cả script bên thứ ba) có thể chen vào trước, nên công việc của bạn có thể bị kéo dài.
- `scheduler.yield()`: phần tiếp theo được trình duyệt ưu tiên, chạy **trước** các task khác cùng mức ưu tiên, nhưng vẫn sau khi input đang chờ đã được xử lý. API này chưa có ở mọi trình duyệt, nên cần kiểm tra và dùng `setTimeout` làm dự phòng.

**Chiến lược "phản hồi trước, làm sau".** Trong một handler, việc đầu tiên là cập nhật giao diện tối thiểu (disable nút, hiện spinner), rồi yield để trình duyệt vẽ khung hình đó. INP chỉ đo tới khung hình **tiếp theo**, nên nếu khung hình đó đã có phản hồi thị giác, INP tốt, kể cả khi công việc nặng còn chạy tiếp ở các task sau.

**Trong React (18 trở lên)**, `startTransition` và `useDeferredValue` đánh dấu cập nhật không gấp. React render chúng theo kiểu ngắt quãng (concurrent rendering), nhường main thread định kỳ, và bỏ dở nếu có cập nhật gấp hơn (như gõ phím) đến. Xem thêm [React re-render và tối ưu](#/frontend/middle/react-rendering).

**Giảm JS cũng là giảm long task.** Mỗi KB JavaScript không chỉ tốn thời gian tải mà còn tốn thời gian parse, compile và chạy trên main thread, đặc biệt trên điện thoại tầm trung. Code splitting theo route và theo component (`import()` động), bỏ thư viện nặng, và trì hoãn script bên thứ ba là những đòn bẩy lớn nhất. Việc tính toán thật sự nặng thì chuyển sang [Web Worker](#/frontend/middle/web-apis).
:::
:::en
## 6. Long tasks, TBT and the art of yielding

A **long task** is a main-thread task that runs longer than **50ms**. Why 50ms? The goal is to respond to input within about 100ms. If every task stays under 50ms, an input arriving at the worst moment waits at most 50ms, leaving 50ms to run handlers and paint.

**TBT (Total Blocking Time)** is the lab metric closest to INP. For each long task between FCP and when the page settles, take the part **beyond 50ms** and add them up. For example, three tasks of 250ms, 90ms and 35ms:

| Task | Thời lượng / Duration | Phần bị chặn / Blocking part |
|---|---|---|
| A | 250ms | 200ms |
| B | 90ms | 40ms |
| C | 35ms | 0ms (không phải long task / not a long task) |
| **TBT** | | **240ms** |

Split task A into five 50ms tasks and its blocking part drops to 0, even though total CPU time is unchanged. That's the core idea: **the total work stays the same, but between chunks the browser gets a chance to handle input and paint**.

**Yielding correctly.** You must yield with a **new task**, not a microtask, because microtasks all run before the browser can render. Two main options:

- `setTimeout(resolve, 0)`: the continuation goes to the **back** of the task queue. Every other waiting task (including third-party scripts) can jump in first, so your work may get stretched out.
- `scheduler.yield()`: the browser prioritizes the continuation, running it **ahead of** other tasks of the same priority, but still after pending input has been handled. It isn't available in every browser yet, so feature-detect it and fall back to `setTimeout`.

**"Respond first, work later."** In a handler, the first thing is a minimal UI update (disable the button, show a spinner), then yield so the browser paints that frame. INP only measures up to the **next** frame, so if that frame already shows visual feedback, INP is good, even if the heavy work continues in later tasks.

**In React (18 and later)**, `startTransition` and `useDeferredValue` mark updates as non-urgent. React renders them interruptibly (concurrent rendering), yielding to the main thread periodically and abandoning the work if a more urgent update (like a keystroke) arrives. See [React re-renders and optimization](#/frontend/middle/react-rendering).

**Shipping less JS also means fewer long tasks.** Every KB of JavaScript costs not only download time but also parse, compile and execution time on the main thread, especially on mid-range phones. Route- and component-level code splitting (dynamic `import()`), dropping heavy libraries and deferring third-party scripts are the biggest levers. Genuinely heavy computation belongs in a [Web Worker](#/frontend/middle/web-apis).
:::

```js
// Yield helper: prefer scheduler.yield(), fall back to a new macrotask
function yieldToMain() {
  if (globalThis.scheduler?.yield) return scheduler.yield()
  return new Promise((resolve) => setTimeout(resolve, 0))
}

button.addEventListener('click', async () => {
  // 1. Immediate visual feedback: this is what the next frame (and INP) will show
  button.disabled = true
  spinner.hidden = false

  // 2. Let the browser paint that feedback before heavy work
  await yieldToMain()

  // 3. Heavy work in chunks, yielding between them so input can be handled
  let deadline = performance.now() + 40
  for (const item of items) {
    process(item)
    if (performance.now() > deadline) {
      await yieldToMain()
      deadline = performance.now() + 40
    }
  }

  // 4. Non-urgent work last
  queueAnalytics('export_clicked')
})

// ❌ Does NOT help INP: microtasks run before rendering, the frame is still blocked
// await Promise.resolve()
```

:::vi
## 7. CLS: công thức layout shift và session window

**Khi nào trình duyệt ghi một layout shift?** Sau mỗi khung hình, trình duyệt so vị trí của các phần tử đang hiển thị với khung hình trước. Một phần tử **thay đổi vị trí bắt đầu** (góc trên trái) trong viewport là một *unstable element*. Phần tử mới được thêm vào hay phần tử chỉ đổi kích thước mà không dời góc thì không tự nó bị tính, nhưng nó có thể đẩy các phần tử khác dời đi.

**Điểm của một lần shift** = **impact fraction × distance fraction**:

1. **Impact fraction**: lấy hợp (union) của vùng chiếm bởi các unstable element ở khung hình trước và khung hình sau, chia cho diện tích viewport.
2. **Distance fraction**: khoảng cách dịch chuyển lớn nhất của một unstable element (ngang hoặc dọc), chia cho chiều lớn nhất của viewport.

Ví dụ: một khối rộng hết viewport, cao 50% viewport, bị đẩy xuống 25% chiều cao viewport do một banner chèn phía trên.

| Bước / Step | Giá trị / Value | Giải thích / Explanation |
|---|---|---|
| Vùng trước / Before | 0% → 50% chiều cao / height | khối ở nửa trên / block in the top half |
| Vùng sau / After | 25% → 75% | bị đẩy xuống 25% / pushed down 25% |
| Impact fraction | 0.75 | hợp của hai vùng: 0% → 75% / union of both areas |
| Distance fraction | 0.25 | dịch 25% chiều cao (chiều lớn nhất) / moved 25% of the larger dimension |
| **Shift score** | **0.75 × 0.25 = 0.1875** | đã vượt ngưỡng 0.1 / already over 0.1 |

Chỉ **một** banner chèn kiểu đó đã đủ đẩy trang vào mức "cần cải thiện".

**Shift do người dùng gây ra không bị tính.** Shift xảy ra trong vòng 500ms sau một input rời rạc (click, tap, gõ phím) được đánh dấu `hadRecentInput` và bị loại. Mở accordion khi bấm là hợp lệ. Nhưng cuộn hay hover thì không tính là input loại này.

**Session window.** CLS không phải tổng mọi shift trong cả phiên (nếu thế thì trang mở càng lâu càng bị phạt). Trình duyệt gom các shift thành từng **cửa sổ**: các shift cách nhau dưới 1 giây thuộc cùng một cửa sổ, mỗi cửa sổ dài tối đa 5 giây. **CLS là tổng điểm của cửa sổ lớn nhất.** Ví dụ trang có một chùm shift lúc tải (0.04 + 0.03) và một chùm khi quảng cáo chèn vào sau 20 giây (0.09 + 0.05): CLS = 0.14, do chùm thứ hai quyết định.
:::
:::en
## 7. CLS: the layout shift formula and session windows

**When does the browser record a layout shift?** After every frame, the browser compares the positions of visible elements with the previous frame. An element whose **start position** (top-left corner) in the viewport changes is an *unstable element*. A newly added element, or one that only changes size without moving its corner, doesn't count by itself, but it may push other elements around.

**The score of one shift** = **impact fraction × distance fraction**:

1. **Impact fraction**: take the union of the area occupied by unstable elements in the previous and the current frame, divided by the viewport area.
2. **Distance fraction**: the largest distance any unstable element moved (horizontally or vertically), divided by the viewport's largest dimension.

Example: a full-width block, 50% of the viewport tall, gets pushed down by 25% of the viewport height because a banner was inserted above it.

| Bước / Step | Giá trị / Value | Giải thích / Explanation |
|---|---|---|
| Vùng trước / Before | 0% → 50% chiều cao / height | khối ở nửa trên / block in the top half |
| Vùng sau / After | 25% → 75% | bị đẩy xuống 25% / pushed down 25% |
| Impact fraction | 0.75 | hợp của hai vùng: 0% → 75% / union of both areas |
| Distance fraction | 0.25 | dịch 25% chiều cao (chiều lớn nhất) / moved 25% of the larger dimension |
| **Shift score** | **0.75 × 0.25 = 0.1875** | đã vượt ngưỡng 0.1 / already over 0.1 |

**One** banner inserted like that is enough to push the page into "needs improvement".

**User-caused shifts don't count.** Shifts within 500ms after a discrete input (click, tap, key press) are flagged `hadRecentInput` and excluded. Opening an accordion on click is fine. Scrolling and hovering don't count as that kind of input, though.

**Session windows.** CLS isn't the sum of every shift in the visit (otherwise long-lived pages would be punished just for staying open). The browser groups shifts into **windows**: shifts less than 1 second apart belong to the same window, and each window lasts at most 5 seconds. **CLS is the total of the largest window.** Example: a page has a burst of shifts at load (0.04 + 0.03) and a burst when an ad is inserted 20 seconds later (0.09 + 0.05): CLS = 0.14, decided by the second burst.
:::

```mermaid
flowchart TD
    F["New frame painted"] --> C{"Any visible element changed its start position?"}
    C -- "No" --> F
    C -- "Yes" --> I{"Within 500ms of a click, tap or key press?"}
    I -- "Yes" --> X["Excluded: hadRecentInput"]
    I -- "No" --> S["Score = impact fraction x distance fraction"]
    S --> W{"Less than 1s since last shift and window under 5s?"}
    W -- "Yes" --> A["Add to current session window"]
    W -- "No" --> N["Start a new session window"]
    A --> M["CLS = largest window total"]
    N --> M
```

:::vi
## 8. Tối ưu CLS: giữ chỗ trước khi nội dung tới

Mọi cách sửa CLS đều quy về một nguyên tắc: **trình duyệt phải biết kích thước của một vùng trước khi nội dung của nó tới**.

- **Ảnh, video, iframe: khai báo `width` và `height`.** Vì sao hiệu quả? Trình duyệt hiện đại dùng hai thuộc tính này để tính `aspect-ratio` mặc định ngay khi parse HTML. Kể cả khi CSS đặt `width: 100%; height: auto`, trình duyệt vẫn biết tỉ lệ để giữ đúng chiều cao trước khi ảnh tải xong. Không có hai thuộc tính đó, ảnh chiếm chiều cao 0 cho tới khi tải xong rồi đột ngột đẩy mọi thứ bên dưới xuống. Với khung nhúng có tỉ lệ cố định, dùng CSS `aspect-ratio`.
- **Quảng cáo, banner, nội dung tải động: giữ chỗ.** Container có `min-height` bằng kích thước dự kiến, hoặc skeleton đúng chiều cao. Banner cookie nên là overlay (`position: fixed`) thay vì chèn vào đầu luồng tài liệu. Không bao giờ chèn nội dung **phía trên** nội dung người dùng đang đọc, trừ khi đó là phản hồi cho một tương tác.
- **Web font.** Khi font tải xong và thay font dự phòng, chữ có thể rộng hoặc cao hơn, dòng xuống hàng khác đi, và toàn bộ đoạn văn bị đẩy. Cách giảm: preload font quan trọng để nó về sớm; dùng `font-display: optional` nếu chấp nhận lần đầu hiển thị font dự phòng; hoặc chỉnh font dự phòng cho khớp kích thước với web font bằng các descriptor như `size-adjust`, `ascent-override` trong `@font-face`.
- **Animation dùng `transform`.** Đổi `top`, `margin` hay `height` làm thay đổi layout và có thể dời các phần tử khác. `transform` chỉ dịch chuyển lớp đã vẽ ở bước composite, không thay đổi vị trí layout, nên không tạo layout shift (và còn rẻ hơn, xem [browser rendering](#/frontend/middle/browser-rendering)).
- **bfcache** (back/forward cache): khi người dùng bấm Back, trang được khôi phục nguyên trạng từ bộ nhớ, hiện ra ngay lập tức, không có shift lúc tải. Listener `unload` và một số header như `Cache-Control: no-store` có thể làm trang không đủ điều kiện vào bfcache; DevTools có mục kiểm tra lý do.
:::
:::en
## 8. Optimizing CLS: reserve the space before the content arrives

Every CLS fix comes down to one principle: **the browser must know the size of a region before its content arrives**.

- **Images, videos, iframes: set `width` and `height`.** Why does it work? Modern browsers use those two attributes to compute a default `aspect-ratio` as soon as the HTML is parsed. Even when CSS says `width: 100%; height: auto`, the browser still knows the ratio and reserves the right height before the image loads. Without them, the image takes zero height until it loads, then suddenly pushes everything below it down. For fixed-ratio embeds, use CSS `aspect-ratio`.
- **Ads, banners, dynamically loaded content: reserve space.** A container with a `min-height` matching the expected size, or a skeleton of the right height. Cookie banners should be overlays (`position: fixed`) rather than inserted at the top of the document flow. Never insert content **above** what the user is reading unless it's a response to an interaction.
- **Web fonts.** When the font arrives and replaces the fallback, text can become wider or taller, lines wrap differently, and the whole paragraph gets pushed. Mitigations: preload key fonts so they arrive early; use `font-display: optional` if showing the fallback on first visit is acceptable; or tune the fallback font to match the web font's metrics with descriptors like `size-adjust` and `ascent-override` in `@font-face`.
- **Animate with `transform`.** Changing `top`, `margin` or `height` changes layout and can move other elements. `transform` only moves the already-painted layer at the composite step without changing layout positions, so it creates no layout shift (and it's cheaper too, see [browser rendering](#/frontend/middle/browser-rendering)).
- **bfcache** (back/forward cache): when the user presses Back, the page is restored intact from memory and appears instantly, with no load-time shifts. `unload` listeners and some headers such as `Cache-Control: no-store` can make a page ineligible for bfcache; DevTools has a panel showing why.
:::

```css
/* Fallback font tuned to match the web font's metrics, so the swap barely moves text */
@font-face {
  font-family: 'Brand Fallback';
  src: local('Arial');
  size-adjust: 105%;
  ascent-override: 92%;
}

body {
  font-family: 'Brand', 'Brand Fallback', sans-serif;
}

/* Reserve space for an ad slot that loads later */
.ad-slot {
  min-height: 250px;
}

/* Embeds with a known ratio */
.video-embed {
  width: 100%;
  aspect-ratio: 16 / 9;
}
```

:::vi
## 9. Lab data và field data

Đây là điểm phân biệt người mới và người đã làm thật:

- **Lab data** (Lighthouse, tab Performance, WebPageTest): chạy trong môi trường kiểm soát, một máy, một cấu hình mạng, thường có throttling CPU và mạng mô phỏng. Lặp lại được, tốt để debug và chặn hồi quy trong CI. Nhưng nó chỉ là **một** lần tải, không có tương tác thật, nên không đo được INP; Lighthouse dùng **TBT** làm chỉ số thay thế gần đúng. Lab cũng thường không có cookie, không đăng nhập, không có quảng cáo cá nhân hóa.
- **Field data / RUM** (Real User Monitoring): đo từ trình duyệt của người dùng thật. Nguồn: **CrUX** (Chrome User Experience Report, dữ liệu Google thu từ người dùng Chrome đồng ý chia sẻ, xem qua PageSpeed Insights hoặc Search Console, tổng hợp theo cửa sổ 28 ngày), hoặc tự thu bằng thư viện `web-vitals` gửi về hệ thống của bạn.

**Thư viện `web-vitals` làm gì bên dưới?** Nó đăng ký các `PerformanceObserver` cho loại entry `largest-contentful-paint`, `event` và `layout-shift`, áp dụng đúng các quy tắc ở trên (dừng LCP khi có input, gom session window cho CLS, chọn tương tác tệ nhất cho INP), và báo giá trị cuối khi trang bị ẩn (`visibilitychange`), vì đó là thời điểm cuối cùng đáng tin để gửi dữ liệu trên mobile. Bản build `web-vitals/attribution` còn kèm thông tin chẩn đoán: phần tử LCP là gì, phân rã bốn phần, phần tử bị tương tác khi INP cao. Đây chính là dữ liệu bạn cần để biết **sửa ở đâu**.

Lưu ý: các API đo lường cho LCP, INP ra đời trước ở trình duyệt dựa Chromium; hỗ trợ ở Firefox và Safari đến sau và chưa đồng đều, nên hãy kiểm tra trước khi giả định dữ liệu RUM bao phủ mọi trình duyệt. CrUX thì chỉ có dữ liệu Chrome.

Điểm Lighthouse 95 trên MacBook không có nghĩa là người dùng Android tầm trung trải nghiệm tốt. **Quyết định ưu tiên dựa vào field data; dùng lab data để tìm nguyên nhân và kiểm chứng bản sửa.**
:::
:::en
## 9. Lab data vs field data

This is what separates beginners from people who've done it for real:

- **Lab data** (Lighthouse, the Performance panel, WebPageTest): runs in a controlled environment, one machine, one network profile, usually with simulated CPU and network throttling. Reproducible, great for debugging and catching regressions in CI. But it's **one** load with no real interactions, so it can't measure INP; Lighthouse uses **TBT** as an approximate proxy. Lab runs also typically have no cookies, no login and no personalized ads.
- **Field data / RUM** (Real User Monitoring): measured in real users' browsers. Sources: **CrUX** (the Chrome User Experience Report, data Google collects from opted-in Chrome users, viewable via PageSpeed Insights or Search Console, aggregated over a 28-day window), or your own collection with the `web-vitals` library sending data to your backend.

**What does the `web-vitals` library do underneath?** It registers `PerformanceObserver`s for the `largest-contentful-paint`, `event` and `layout-shift` entry types, applies the rules above (stop LCP on input, group CLS into session windows, pick the worst interaction for INP), and reports the final value when the page is hidden (`visibilitychange`), since that's the last reliable moment to send data on mobile. The `web-vitals/attribution` build adds diagnostics: what the LCP element is, the four-part breakdown, the element interacted with when INP is high. That's exactly the data you need to know **where to fix**.

Note: the measurement APIs for LCP and INP shipped first in Chromium-based browsers; support in Firefox and Safari came later and is uneven, so check before assuming your RUM data covers every browser. CrUX only contains Chrome data.

A Lighthouse score of 95 on a MacBook doesn't mean users on mid-range Android phones have a good experience. **Prioritize based on field data; use lab data to find causes and verify fixes.**
:::

```js
// Collect Core Web Vitals with diagnostics from real users (npm package: web-vitals)
import { onLCP, onINP, onCLS } from 'web-vitals/attribution'

function sendToAnalytics(metric) {
  const body = JSON.stringify({
    name: metric.name,         // 'LCP' | 'INP' | 'CLS'
    value: metric.value,
    rating: metric.rating,     // 'good' | 'needs-improvement' | 'poor'
    id: metric.id,
    page: location.pathname,
    attribution: metric.attribution, // e.g. LCP element and sub-parts, INP target
  })
  // sendBeacon survives page unload, unlike a normal fetch
  navigator.sendBeacon('/analytics/vitals', body)
}

onLCP(sendToAnalytics)
onINP(sendToAnalytics)
onCLS(sendToAnalytics)

// Seeing raw entries yourself, e.g. in the console while debugging
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    console.log('LCP candidate', entry.startTime, entry.element)
  }
}).observe({ type: 'largest-contentful-paint', buffered: true })
```

:::vi
## 10. Quy trình làm hiệu năng trong thực tế

Sơ đồ dưới đây là vòng lặp mà một team làm hiệu năng nghiêm túc chạy liên tục. Điểm mấu chốt là nó **bắt đầu và kết thúc bằng field data**.

1. **Đo field data trước** (CrUX, RUM) để biết trang nào, chỉ số nào, thiết bị nào đang kém. Đừng tối ưu theo cảm tính.
2. **Tái hiện trong lab** với throttling CPU và mạng giống thiết bị kém, ghi Performance trace.
3. **Tìm nguyên nhân** bằng phân rã: phần nào của LCP lớn, tương tác nào có INP cao và nó tốn thời gian ở input delay, processing hay presentation, phần tử nào shift.
4. **Sửa và kiểm chứng** trong lab bằng cách so trace trước và sau.
5. **Theo dõi field data sau khi deploy.** CrUX tổng hợp theo 28 ngày nên cần vài tuần mới thấy đủ thay đổi; RUM của riêng bạn thì thấy nhanh hơn.
6. **Chặn hồi quy**: đặt **performance budget** (giới hạn kích thước bundle, ngưỡng TBT/LCP trong Lighthouse CI) để một PR thêm thư viện 200KB bị chặn ngay từ CI.

Ở cấp Senior, phần giám sát chi tiết được bàn ở [Giám sát lỗi và hiệu năng thực tế (RUM)](#/frontend/senior/frontend-observability).
:::
:::en
## 10. A real-world performance workflow

The diagram below is the loop a serious performance team runs continuously. The key point is that it **starts and ends with field data**.

1. **Start with field data** (CrUX, RUM) to see which pages, metrics and devices are poor. Don't optimize by gut feeling.
2. **Reproduce in the lab** with CPU and network throttling matching weak devices, record a Performance trace.
3. **Find the cause** with the breakdowns: which LCP sub-part is large, which interaction has high INP and whether it spends its time in input delay, processing or presentation, which element shifts.
4. **Fix and verify** in the lab by comparing traces before and after.
5. **Watch field data after deploying.** CrUX aggregates over 28 days, so it takes a few weeks to see the full change; your own RUM shows it sooner.
6. **Prevent regressions**: set a **performance budget** (bundle size limits, TBT/LCP thresholds in Lighthouse CI) so a PR adding a 200KB library gets blocked in CI.

At Senior level, detailed monitoring is covered in [Error and real-user monitoring (RUM)](#/frontend/senior/frontend-observability).
:::

```mermaid
flowchart LR
    A["Field data: CrUX, RUM"] --> B["Pick worst page, metric, device"]
    B --> C["Reproduce in lab with throttling"]
    C --> D["Break down: LCP parts, INP phases, shifting elements"]
    D --> E["Fix and compare traces"]
    E --> F["Deploy"]
    F --> G["Performance budget in CI"]
    F --> A
```

:::vi
## 11. Lỗi hay gặp

- **Chỉ tối ưu theo điểm Lighthouse trên máy dev mạnh**, bỏ qua field data. Điểm Lighthouse là tổng hợp có trọng số của nhiều chỉ số lab, không phải Core Web Vitals.
- **Lazy-load ảnh hero**: LCP tệ đi chứ không tốt lên, vì ảnh phải chờ layout mới được tải.
- **Nén ảnh mà không xem phân rã LCP**: nếu nút thắt là load delay hay TTFB, nén ảnh chỉ cải thiện chút ít.
- **Vẫn nói về FID như chỉ số hiện hành**; FID đã bị thay bằng INP từ tháng 3/2024.
- **Yield bằng `await Promise.resolve()`**: đó là microtask, trình duyệt vẫn không render được giữa chừng.
- **Ảnh không có `width`/`height`, banner cookie chèn vào đầu trang** → CLS cao.
- **Bundle một cục lớn**, import cả thư viện chỉ để dùng một hàm, thêm script bên thứ ba mà không đo tác động lên main thread.
- **Tối ưu mà không đo trước và sau**, nên không chứng minh được hiệu quả.
:::
:::en
## 11. Common mistakes

- **Optimizing only for the Lighthouse score on a powerful dev machine**, ignoring field data. The Lighthouse score is a weighted blend of lab metrics, not the Core Web Vitals.
- **Lazy-loading the hero image**: it makes LCP worse, because the image has to wait for layout before it's fetched.
- **Compressing images without looking at the LCP breakdown**: if the bottleneck is load delay or TTFB, compression barely helps.
- **Still talking about FID as current**; INP replaced it in March 2024.
- **Yielding with `await Promise.resolve()`**: that's a microtask, so the browser still can't render in between.
- **Images without `width`/`height`, a cookie banner inserted at the top** → high CLS.
- **One giant bundle**, importing a whole library to use one function, adding third-party scripts without measuring their main-thread cost.
- **Optimizing without measuring before and after**, so you can't prove the effect.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Core Web Vitals gồm những gì, ngưỡng tốt là bao nhiêu? / What are the Core Web Vitals and their good thresholds?</summary>

:::vi
Có ba chỉ số: LCP đo lúc nội dung chính hiện ra, tốt là dưới hoặc bằng 2,5 giây; INP đo độ phản hồi với tương tác, tốt là dưới hoặc bằng 200ms; CLS đo độ ổn định bố cục, tốt là dưới hoặc bằng 0,1. Đánh giá theo percentile 75 của người dùng thật, tách mobile và desktop. INP thay FID từ tháng 3/2024 vì FID chỉ đo độ trễ đầu vào của lần tương tác đầu tiên, còn INP xét mọi tương tác trong phiên và tính cả thời gian chạy handler lẫn thời gian vẽ khung hình tiếp theo.
:::
:::en
There are three: LCP measures when the main content appears, good is 2.5 seconds or less; INP measures responsiveness to interactions, good is 200ms or less; CLS measures layout stability, good is 0.1 or less. They're assessed at the 75th percentile of real users, mobile and desktop separately. INP replaced FID in March 2024 because FID only measured the input delay of the first interaction, while INP covers every interaction in the visit, including handler time and the time to paint the next frame.
:::

</details>

<details>
<summary>Q2. LCP của trang sản phẩm là 4,5 giây trên mobile. Bạn xử lý thế nào? / LCP on a product page is 4.5s on mobile. How would you approach it?</summary>

:::vi
Đầu tiên xác định phần tử LCP là gì, thường là ảnh sản phẩm, rồi phân rã LCP thành TTFB, load delay, load duration và render delay, bằng trace trong lab hoặc dữ liệu attribution từ RUM. Nếu TTFB cao thì xem server, cache CDN, redirect, hoặc chuyển sang SSR/SSG. Nếu load delay cao thì ảnh bị phát hiện muộn: đưa `<img>` vào HTML để preload scanner thấy, bỏ `loading="lazy"`, thêm `fetchpriority="high"` hoặc preload, preconnect tới CDN ảnh. Nếu load duration cao thì giảm dung lượng bằng AVIF/WebP và `srcset`. Nếu render delay cao thì xem CSS/JS chặn render hoặc trang đang chờ JS client render. Sau khi sửa thì so trace trước và sau, rồi theo dõi field data vài tuần.
:::
:::en
First identify the LCP element, usually the product image, then break LCP into TTFB, load delay, load duration and render delay, using a lab trace or attribution data from RUM. High TTFB means looking at the server, CDN caching, redirects, or moving to SSR/SSG. High load delay means the image is discovered late: put the `<img>` in the HTML so the preload scanner sees it, remove `loading="lazy"`, add `fetchpriority="high"` or a preload, preconnect to the image CDN. High load duration means shrinking it with AVIF/WebP and `srcset`. High render delay points to render-blocking CSS/JS or the page waiting for client-side rendering. After fixing, compare traces before and after, then watch field data for a few weeks.
:::

</details>

<details>
<summary>Q3. INP cao do đâu và cải thiện thế nào? / What causes high INP and how do you improve it?</summary>

:::vi
INP của một tương tác gồm input delay, processing time và presentation delay. Input delay cao nghĩa là main thread đang bận long task khác lúc người dùng bấm, thường do script bên thứ ba hoặc JS khởi tạo. Processing cao là handler làm quá nhiều việc đồng bộ, hoặc re-render cây component lớn. Presentation cao là DOM thay đổi quá nhiều, layout tốn kém. Cách cải thiện: phản hồi giao diện ngay rồi yield bằng task (`scheduler.yield()` hoặc `setTimeout`) trước khi làm việc nặng, chia nhỏ long task, giảm JS bằng code splitting, trì hoãn script bên thứ ba, đẩy tính toán sang Web Worker, virtualize danh sách dài, trong React dùng transition. Để tìm tương tác chậm, tôi thu INP kèm attribution qua RUM, rồi tái hiện bằng Performance panel.
:::
:::en
An interaction's INP is input delay plus processing time plus presentation delay. High input delay means the main thread was busy with another long task when the user tapped, often third-party scripts or JS startup. High processing means handlers doing too much synchronous work, or re-rendering a large component tree. High presentation means too much DOM change and expensive layout. To improve it: give visual feedback immediately and yield with a task (`scheduler.yield()` or `setTimeout`) before heavy work, break up long tasks, ship less JS via code splitting, defer third-party scripts, move computation to a Web Worker, virtualize long lists, and in React use transitions. To find slow interactions, I collect INP with attribution via RUM, then reproduce in the Performance panel.
:::

</details>

<details>
<summary>Q4. Lighthouse cho 98 điểm nhưng CrUX báo kém. Vì sao? / Lighthouse says 98 but CrUX says poor. Why?</summary>

:::vi
Lighthouse là lab data: một lần tải, một cấu hình máy và mạng, không có tương tác thật, nên không đo được INP mà chỉ có TBT gần đúng, và cũng không đo được CLS xảy ra sau khi tải. CrUX là field data từ người dùng Chrome thật với đủ loại thiết bị, mạng và hành vi, lấy percentile 75 trong 28 ngày. Khác biệt thường do người dùng thật dùng máy yếu hơn, gặp quảng cáo, banner hoặc script bên thứ ba mà lab không có, tương tác nhiều làm lộ vấn đề INP, cuộn trang làm lộ CLS do nội dung tải muộn, hoặc vào các trang và trạng thái (đã đăng nhập, giỏ hàng đầy) mà lab không chạy tới. Ngoài ra nếu vừa deploy bản sửa, CrUX vẫn còn dữ liệu cũ trong cửa sổ 28 ngày.
:::
:::en
Lighthouse is lab data: one load, one device and network profile, no real interactions, so it can't measure INP (only the TBT proxy) and misses CLS that happens after load. CrUX is field data from real Chrome users across all kinds of devices, networks and behaviour, at the 75th percentile over 28 days. Gaps usually come from real users on weaker devices, ads, banners or third-party scripts the lab run didn't hit, many interactions exposing INP problems, scrolling exposing CLS from late-loading content, or pages and states (logged in, full cart) the lab never visits. Also, if you just deployed a fix, CrUX still contains old data inside its 28-day window.
:::

</details>

<details>
<summary>Q5. Tính điểm layout shift và kể cách sửa CLS / Compute a layout shift score and list CLS fixes</summary>

:::vi
Điểm một lần shift bằng impact fraction nhân distance fraction. Ví dụ khối cao nửa viewport bị đẩy xuống 25%: vùng hợp trước và sau chiếm 75% viewport, khoảng cách là 25% chiều lớn nhất, nên điểm là 0,75 × 0,25 = 0,1875, vượt ngưỡng 0,1. CLS là tổng của session window lớn nhất, các shift trong 500ms sau click hay gõ phím không tính. Cách sửa: ảnh, video, iframe có `width`/`height` hoặc `aspect-ratio` để trình duyệt giữ chỗ; giữ chỗ cho quảng cáo và nội dung động; banner dùng overlay thay vì chèn lên đầu; preload font và chỉnh font dự phòng bằng `size-adjust`; animation bằng `transform` thay vì thuộc tính layout.
:::
:::en
A shift's score is impact fraction times distance fraction. Example: a block half the viewport tall pushed down by 25%: the union of before and after covers 75% of the viewport, the distance is 25% of the larger dimension, so the score is 0.75 × 0.25 = 0.1875, over the 0.1 threshold. CLS is the total of the largest session window, and shifts within 500ms of a click or key press don't count. Fixes: images, videos and iframes get `width`/`height` or `aspect-ratio` so the browser reserves space; reserve space for ads and dynamic content; use overlays for banners instead of inserting at the top; preload fonts and tune the fallback with `size-adjust`; animate with `transform` instead of layout properties.
:::

</details>

<details>
<summary>Q6. Vì sao `await Promise.resolve()` không giúp INP mà `scheduler.yield()` thì có? / Why doesn't `await Promise.resolve()` help INP while `scheduler.yield()` does?</summary>

:::vi
Phần sau `await Promise.resolve()` chạy như một microtask, và microtask queue phải được xả hết trước khi trình duyệt được render hay xử lý input mới. Vì vậy với trình duyệt, cả handler vẫn là một task dài liền mạch. `scheduler.yield()` (hoặc `setTimeout`) kết thúc task hiện tại và đặt phần tiếp theo vào một task mới, nên giữa hai task trình duyệt có thể vẽ khung hình chứa phản hồi thị giác và xử lý input đang chờ. Khác biệt giữa hai cách task: `setTimeout` xếp phần tiếp theo vào cuối hàng, còn `scheduler.yield()` cho phần tiếp theo được ưu tiên trước các task khác cùng mức.
:::
:::en
The code after `await Promise.resolve()` runs as a microtask, and the microtask queue must be drained before the browser can render or handle new input. So to the browser the whole handler is still one long, unbroken task. `scheduler.yield()` (or `setTimeout`) ends the current task and puts the continuation in a new task, so between the two the browser can paint a frame with visual feedback and handle pending input. The difference between the two task-based options: `setTimeout` puts the continuation at the back of the queue, while `scheduler.yield()` lets it go ahead of other tasks of the same priority.
:::

</details>

:::vi
## 13. Tóm tắt

- Core Web Vitals: **LCP ≤ 2,5s, INP ≤ 200ms, CLS ≤ 0,1**, đánh giá ở p75 người dùng thật, tách mobile và desktop.
- LCP: trình duyệt chọn phần tử lớn nhất được vẽ trước tương tác đầu tiên; phân rã thành TTFB, load delay, load duration, render delay rồi mới sửa. Ảnh hero nằm trong HTML, không lazy, có `fetchpriority="high"`.
- INP thay FID từ tháng 3/2024; mỗi tương tác = input delay + processing + presentation, INP lấy gần tương tác tệ nhất.
- Giữ main thread rảnh: task dưới 50ms, phản hồi trước rồi yield bằng task (không phải microtask), giảm JS, trì hoãn script bên thứ ba.
- CLS = tổng session window lớn nhất của các shift (impact × distance), trừ shift ngay sau input. Sửa bằng cách giữ chỗ trước khi nội dung tới.
- Lab data để debug, field data (CrUX, RUM với attribution) để ra quyết định; đo trước và sau, đặt performance budget trong CI.
:::
:::en
## 13. Summary

- Core Web Vitals: **LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1**, assessed at p75 of real users, mobile and desktop separately.
- LCP: the browser picks the largest element painted before the first interaction; break it into TTFB, load delay, load duration and render delay before fixing. The hero image belongs in the HTML, not lazy, with `fetchpriority="high"`.
- INP replaced FID in March 2024; each interaction = input delay + processing + presentation, and INP is close to the worst interaction.
- Keep the main thread free: tasks under 50ms, respond first then yield with a task (not a microtask), ship less JS, defer third-party scripts.
- CLS = the largest session window of shifts (impact × distance), excluding shifts right after input. Fix it by reserving space before content arrives.
- Lab data for debugging, field data (CrUX, RUM with attribution) for decisions; measure before and after, and set a performance budget in CI.
:::
