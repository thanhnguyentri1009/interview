---
title_vi: CSR, SSR, SSG, ISR và Next.js
title_en: CSR, SSR, SSG, ISR and Next.js
summary_vi: "HTML được tạo ở đâu và khi nào? Bài này đi từng bước qua dòng thời gian của một request với CSR, SSR, SSG, ISR, cách hydration thực sự gắn React vào HTML có sẵn, vì sao mismatch xảy ra và React xử lý nó ra sao, streaming và selective hydration, vòng đời stale-while-revalidate của ISR, ảnh hưởng tới SEO và Core Web Vitals, và cách Next.js hiện thực từng chiến lược."
summary_en: "Where and when is the HTML produced? This walks step by step through the request timeline of CSR, SSR, SSG and ISR, how hydration actually attaches React to existing HTML, why mismatches happen and how React handles them, streaming and selective hydration, ISR's stale-while-revalidate lifecycle, the impact on SEO and Core Web Vitals, and how Next.js implements each strategy."
tags: rendering, ssr, ssg, nextjs, seo, performance, interview
---

:::vi
## 1. Vấn đề: một trang trắng và một file JS khổng lồ

Một SPA React tạo bằng Vite mặc định trả về HTML gần như rỗng: `<div id="root"></div>` và thẻ `<script>`. Trình duyệt phải tải JS, parse, chạy, rồi mới gọi API và vẽ nội dung. Hệ quả:

- **Người dùng nhìn màn hình trắng** lâu hơn, nhất là trên điện thoại yếu và mạng chậm, vì mọi bước đều nối tiếp nhau.
- **SEO và chia sẻ link kém**: bot của mạng xã hội (Facebook, Zalo, Slack) thường không chạy JS nên không thấy tiêu đề, ảnh preview. Googlebot có chạy JS nhưng việc render có thể bị xếp hàng và trễ, và các công cụ tìm kiếm khác thì không chắc chắn.
- **LCP xấu**: nội dung chính chỉ xuất hiện sau nhiều vòng mạng nối tiếp.

Câu hỏi cốt lõi của bài này: **HTML của trang được tạo ra ở đâu (trình duyệt hay server) và vào lúc nào (lúc build, lúc request, hay định kỳ)?** Mỗi câu trả lời là một chiến lược render, và mỗi chiến lược thay đổi **thứ tự các sự kiện** trên dòng thời gian tải trang. Hiểu dòng thời gian đó là hiểu toàn bộ trade-off.
:::
:::en
## 1. The problem: a blank page and a huge JS bundle

A React SPA built with Vite returns nearly empty HTML by default: `<div id="root"></div>` and a `<script>` tag. The browser must download the JS, parse it, run it, then call the API and render content. Consequences:

- **Users stare at a blank screen** longer, especially on weak phones and slow networks, because every step happens in sequence.
- **Poor SEO and link previews**: social media crawlers (Facebook, Slack and the like) usually don't run JS, so they don't see the title or preview image. Googlebot does run JS, but rendering can be queued and delayed, and other search engines are less reliable.
- **Poor LCP**: the main content appears only after several sequential network round trips.

The core question of this article: **where is the page's HTML produced (browser or server), and when (at build time, at request time, or periodically)?** Each answer is a rendering strategy, and each strategy changes **the order of events** on the page-load timeline. Understanding that timeline is understanding all the trade-offs.
:::

:::vi
## 2. CSR từng bước: mọi thứ xảy ra trong trình duyệt

Với **Client-Side Rendering**, server (thường chỉ là CDN chứa file tĩnh) trả về cùng một file HTML cho mọi URL. Dòng thời gian:

1. Trình duyệt gửi `GET /products/42`. CDN trả về `index.html` gần như rỗng, rất nhanh (TTFB thấp).
2. Trình duyệt parse HTML, gặp `<script src="/assets/main.js">`, bắt đầu tải bundle. Màn hình vẫn trắng (hoặc chỉ có spinner tĩnh).
3. Bundle tải xong, trình duyệt parse và thực thi. React chạy `createRoot(...).render(<App />)`, router đọc URL, render component trang sản phẩm. Component chưa có dữ liệu nên hiện skeleton.
4. `useEffect` (hoặc thư viện data fetching) gửi `GET /api/products/42`. Thêm một vòng mạng nữa.
5. Dữ liệu về, `setState`, React render lại với nội dung thật. Đây mới là thời điểm **LCP**.
6. Trang đã tương tác được từ bước 3, vì React tạo DOM và gắn handler cùng lúc.

Điểm mấu chốt: bước 2, 3, 4 **nối tiếp nhau**, không bước nào bắt đầu được trước khi bước trước xong. Thiết bị càng yếu, bước 3 càng lâu.

Ưu điểm: deploy chỉ là file tĩnh trên CDN, không cần server Node, điều hướng sau lần tải đầu rất nhanh (chỉ gọi API). Hợp với app sau đăng nhập (dashboard, công cụ nội bộ) nơi SEO không quan trọng và người dùng mở app lâu.
:::
:::en
## 2. CSR step by step: everything happens in the browser

With **Client-Side Rendering**, the server (often just a CDN with static files) returns the same HTML file for every URL. The timeline:

1. The browser sends `GET /products/42`. The CDN returns a nearly empty `index.html`, very quickly (low TTFB).
2. The browser parses the HTML, finds `<script src="/assets/main.js">`, and starts downloading the bundle. The screen is still blank (or a static spinner).
3. The bundle arrives; the browser parses and executes it. React runs `createRoot(...).render(<App />)`, the router reads the URL and renders the product page component. It has no data yet, so it shows a skeleton.
4. `useEffect` (or a data-fetching library) sends `GET /api/products/42`. Another network round trip.
5. Data arrives, `setState`, React re-renders with real content. Only now does **LCP** happen.
6. The page has been interactive since step 3, because React creates the DOM and attaches handlers together.

The key point: steps 2, 3 and 4 are **sequential**; none can start before the previous one finishes. The weaker the device, the longer step 3.

Advantages: deployment is just static files on a CDN, no Node server, and navigation after the first load is very fast (only API calls). Suits apps behind a login (dashboards, internal tools) where SEO doesn't matter and users keep the app open.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant CDN as CDN
    participant API as API server
    B->>CDN: GET /products/42
    CDN-->>B: empty index.html (fast TTFB)
    B->>CDN: GET main.js
    CDN-->>B: JS bundle
    B->>B: parse and run JS, render skeleton
    B->>API: GET /api/products/42
    API-->>B: JSON
    B->>B: render real content (LCP), already interactive
```

:::vi
## 3. SSR từng bước: HTML đầy đủ, rồi hydrate

Với **Server-Side Rendering**, server chạy React cho **mỗi request**:

1. Trình duyệt gửi `GET /products/42`, kèm cookie.
2. Server nhận request, chạy code lấy dữ liệu (database, API nội bộ). Server thường ở gần database nên vòng này nhanh hơn từ trình duyệt.
3. Server render cây React thành chuỗi HTML (`renderToPipeableStream` hoặc tương đương), nhúng dữ liệu đã dùng vào trang (để client không phải gọi lại), rồi gửi về. **TTFB = thời gian lấy dữ liệu + thời gian render**, nên TTFB của SSR cao hơn CSR.
4. Trình duyệt nhận HTML và **vẽ ngay nội dung thật**: FCP và LCP xảy ra sớm, trước khi có JS.
5. Song song, trình duyệt tải bundle JS (cùng bundle như CSR: SSR không giảm lượng JS).
6. JS chạy, React gọi `hydrateRoot` thay vì `createRoot`. React render lại cây component **trong bộ nhớ** bằng đúng dữ liệu server đã nhúng, rồi "nhận" (claim) các DOM node có sẵn thay vì tạo mới (chi tiết ở mục 4).
7. Hydrate xong, trang mới tương tác được. Khoảng giữa bước 4 và bước 7 là vùng "nhìn thấy nhưng chưa bấm được".

Ưu điểm: nội dung hiện sớm, SEO và link preview tốt, dữ liệu luôn mới, cá nhân hóa được theo cookie. Cái giá: cần server chạy liên tục và scale theo traffic, mỗi request tốn CPU, TTFB phụ thuộc vào dữ liệu chậm nhất, và trang cá nhân hóa không cache được ở CDN.
:::
:::en
## 3. SSR step by step: full HTML, then hydrate

With **Server-Side Rendering**, the server runs React for **every request**:

1. The browser sends `GET /products/42`, with cookies.
2. The server receives the request and runs the data-fetching code (database, internal APIs). Servers usually sit close to the database, so this hop is faster than from the browser.
3. The server renders the React tree to an HTML string (`renderToPipeableStream` or equivalent), embeds the data it used in the page (so the client doesn't refetch), and sends it. **TTFB = data time + render time**, so SSR's TTFB is higher than CSR's.
4. The browser receives the HTML and **paints real content immediately**: FCP and LCP happen early, before any JS.
5. Meanwhile the browser downloads the JS bundle (the same bundle as CSR: SSR doesn't reduce JS).
6. The JS runs and React calls `hydrateRoot` instead of `createRoot`. React re-renders the component tree **in memory** with exactly the data the server embedded, then "claims" the existing DOM nodes instead of creating new ones (details in section 4).
7. Once hydration finishes, the page becomes interactive. The gap between step 4 and step 7 is the "visible but not clickable" window.

Advantages: content shows early, good SEO and link previews, always-fresh data, personalization via cookies. The cost: a server that runs constantly and scales with traffic, CPU per request, a TTFB tied to the slowest data source, and personalized pages can't be cached at a CDN.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as SSR server
    participant DB as Database
    B->>S: GET /products/42 with cookies
    S->>DB: query product
    DB-->>S: rows
    S->>S: render React to HTML, embed data
    S-->>B: full HTML (higher TTFB)
    B->>B: paint content (early FCP and LCP), not interactive yet
    B->>S: GET main.js
    S-->>B: JS bundle (same size as CSR)
    B->>B: hydrateRoot, claim DOM, attach listeners
    Note over B: interactive only after hydration
```

:::vi
### So sánh dòng thời gian

Giả định một trang sản phẩm: mạng có độ trễ một vòng khoảng 100ms, bundle cần 400ms để tải và 300ms để chạy trên điện thoại tầm trung, API mất 200ms, server render mất 50ms. Đây là con số giả định để minh họa thứ tự, không phải số đo thực:

| Mốc | CSR | SSR | SSG/ISR (cache hit ở CDN) |
|---|---|---|---|
| TTFB | ~100ms | ~100 + 200 + 50 = ~350ms | ~50ms (CDN gần người dùng) |
| Nội dung thật hiện ra (LCP) | ~100 + 400 + 300 + 200 = ~1000ms | ~350ms + thời gian vẽ | ~50ms + thời gian vẽ |
| Tương tác được | cùng lúc với lúc render, ~800ms (skeleton) | ~350 + 400 + 300 = ~1050ms | tương tự SSR, sau hydrate |

Bảng cho thấy ba điều: SSR đổi TTFB cao hơn lấy LCP sớm hơn nhiều; SSR **không** làm trang tương tác sớm hơn CSR (thậm chí muộn hơn một chút vì phải chờ HTML trước); và SSG/ISR có cả TTFB lẫn LCP tốt nhất vì HTML đã có sẵn ở CDN.
:::
:::en
### Comparing the timelines

Assume a product page: a network round trip of about 100ms, a bundle that takes 400ms to download and 300ms to run on a mid-range phone, a 200ms API, and 50ms of server rendering. These are assumed numbers to illustrate ordering, not measurements:

| Milestone | CSR | SSR | SSG/ISR (CDN cache hit) |
|---|---|---|---|
| TTFB | ~100ms | ~100 + 200 + 50 = ~350ms | ~50ms (CDN near the user) |
| Real content visible (LCP) | ~100 + 400 + 300 + 200 = ~1000ms | ~350ms + paint | ~50ms + paint |
| Interactive | at render time, ~800ms (skeleton) | ~350 + 400 + 300 = ~1050ms | like SSR, after hydration |

The table shows three things: SSR trades a higher TTFB for a much earlier LCP; SSR does **not** make the page interactive sooner than CSR (slightly later, since it waits for the HTML first); and SSG/ISR get the best TTFB and LCP because the HTML is already at the CDN.
:::

:::vi
## 4. Hydration bên dưới: React "nhận" DOM có sẵn thế nào

`hydrateRoot(container, <App />)` không tạo DOM. Các bước:

1. React render cây component từ gốc, giống hệt một lần render bình thường, tạo ra cây fiber trong bộ nhớ. Component phải cho ra **đúng cùng kết quả** như trên server, nên dữ liệu phải giống (vì vậy framework nhúng dữ liệu server đã dùng vào HTML).
2. Thay vì tạo DOM node mới cho mỗi fiber, React đi song song qua DOM có sẵn theo thứ tự: fiber `<main>` được ghép với DOM node `<main>` đầu tiên, fiber con đầu tiên ghép với node con đầu tiên, cứ thế. Mỗi fiber giữ con trỏ tới DOM node nó đã "nhận".
3. Trong lúc ghép, React kiểm tra loại thẻ và nội dung text có khớp không.
4. React gắn event listener. Từ React 17, React không gắn listener lên từng phần tử mà dùng **event delegation**: gắn một listener cho mỗi loại sự kiện lên container gốc, rồi khi sự kiện nổi bọt lên, tra fiber tương ứng với `event.target` để gọi đúng `onClick` của bạn.
5. Chạy effect (`useLayoutEffect`, `useEffect`) như sau một lần mount bình thường. Đây là lần đầu tiên code chỉ dành cho client (đọc `localStorage`, `window`) được phép chạy.

**Khi không khớp (hydration mismatch).** Nếu ở bước 3 React thấy text hoặc cấu trúc khác, nó không thể tin DOM hiện có nữa. Từ React 18, React báo lỗi và **bỏ HTML của server cho phần đó, render lại ở client** cho tới Suspense boundary gần nhất (hoặc cả root nếu không có boundary nào). Người dùng thấy nháy, và bạn mất toàn bộ lợi ích SSR của vùng đó. Riêng **thuộc tính** khác nhau (ví dụ `className`) thì React chỉ cảnh báo ở development và **không sửa**, nên DOM có thể giữ giá trị sai của server.

Nguyên nhân mismatch hay gặp, tất cả đều vi phạm điều kiện ở bước 1:

- `Date.now()`, `Math.random()`, `crypto.randomUUID()` trong lúc render (dùng `useId` cho id).
- `new Date().toLocaleString()`: server và client khác múi giờ, khác locale.
- Đọc `window`, `localStorage`, kích thước màn hình trong lúc render.
- HTML không hợp lệ: `<div>` trong `<p>`, `<a>` lồng `<a>`. Trình duyệt tự sửa DOM khi parse HTML, nên cấu trúc DOM thật khác với thứ React mong đợi.
- Extension trình duyệt chèn thẻ vào DOM trước khi hydrate.
:::
:::en
## 4. Hydration underneath: how React "claims" existing DOM

`hydrateRoot(container, <App />)` doesn't create DOM. The steps:

1. React renders the component tree from the root exactly like a normal render, building a fiber tree in memory. Components must produce **exactly the same output** as on the server, so the data must match (that's why frameworks embed the server's data in the HTML).
2. Instead of creating a DOM node for each fiber, React walks the existing DOM in step: the `<main>` fiber is paired with the first `<main>` DOM node, the first child fiber with the first child node, and so on. Each fiber keeps a pointer to the DOM node it "claimed".
3. While pairing, React checks that tag types and text content match.
4. React attaches event listeners. Since React 17, React doesn't attach listeners to individual elements but uses **event delegation**: one listener per event type on the root container; when an event bubbles up, React looks up the fiber for `event.target` and calls your `onClick`.
5. Effects run (`useLayoutEffect`, `useEffect`) as after a normal mount. This is the first moment client-only code (reading `localStorage`, `window`) is allowed to run.

**When it doesn't match (a hydration mismatch).** If at step 3 React finds different text or structure, it can no longer trust the existing DOM. Since React 18, React reports an error and **discards the server HTML for that part, re-rendering it on the client** up to the nearest Suspense boundary (or the whole root if there is none). Users see a flicker and you lose all of SSR's benefit for that region. Mismatched **attributes** (e.g. `className`) are different: React only warns in development and **doesn't patch them**, so the DOM may keep the server's wrong value.

Common causes of mismatches, all violating the condition in step 1:

- `Date.now()`, `Math.random()`, `crypto.randomUUID()` during render (use `useId` for ids).
- `new Date().toLocaleString()`: server and client in different time zones or locales.
- Reading `window`, `localStorage` or screen size during render.
- Invalid HTML: `<div>` inside `<p>`, `<a>` inside `<a>`. The browser fixes up the DOM while parsing, so the real DOM structure differs from what React expects.
- Browser extensions injecting markup before hydration.
:::

```mermaid
flowchart TD
    A["hydrateRoot(container, App)"] --> B["Render components in memory with embedded server data"]
    B --> C["Walk existing DOM in order, pair each fiber with a node"]
    C --> D{"Tag and text match?"}
    D -- "Yes" --> E["Claim node, continue"]
    E --> C
    D -- "No" --> F["Report error, discard server HTML up to nearest Suspense boundary"]
    F --> G["Client-render that region (flicker, lost SSR benefit)"]
    C --> H["All nodes claimed"]
    H --> I["Attach delegated listeners at root"]
    I --> J["Run effects: client-only code may now run"]
```

```tsx
// ❌ Server and client produce different text -> hydration mismatch
function Clock() {
  return <span>{new Date().toLocaleTimeString()}</span>
}

// ✅ Render a stable value first, update after hydration on the client
function ClockSafe() {
  const [time, setTime] = useState<string | null>(null)
  useEffect(() => {
    setTime(new Date().toLocaleTimeString())
    const id = setInterval(() => setTime(new Date().toLocaleTimeString()), 1000)
    return () => clearInterval(id)
  }, [])
  return <span>{time ?? '--:--:--'}</span>
}
```

:::vi
## 5. Streaming SSR và selective hydration

SSR kiểu cũ (`renderToString`) là "tất cả hoặc không gì" ở **ba chỗ**: server phải lấy **mọi** dữ liệu trước khi gửi byte đầu tiên; client phải tải JS của **cả trang** trước khi hydrate; và hydrate phải xong **cả trang** trước khi bất kỳ phần nào tương tác được. Một API chậm hay một component nặng làm chậm tất cả.

Từ **React 18**, `<Suspense>` phá vỡ cả ba:

1. **Stream HTML.** Server gửi ngay phần khung và **fallback** (skeleton) cho vùng đang chờ dữ liệu. Kết nối HTTP vẫn mở.
2. Khi dữ liệu của một vùng xong, server gửi tiếp một đoạn HTML (nằm ẩn ở cuối trang) kèm một script nội tuyến nhỏ di chuyển nó vào đúng chỗ fallback. Việc này không cần React hay bundle đã tải.
3. **Selective hydration.** Mỗi vùng Suspense được hydrate độc lập, ngay khi JS của nó có mặt (kết hợp với `lazy` để tách code). Vùng này đã hydrate thì tương tác được, dù vùng khác chưa.
4. **Ưu tiên theo tương tác.** Nếu người dùng click vào một vùng chưa hydrate, React ghi lại sự kiện, ưu tiên hydrate vùng đó trước các vùng khác, rồi phát lại (replay) sự kiện với những loại sự kiện rời rạc như click.

Kết quả: TTFB và FCP gần như trang tĩnh, phần chậm không chặn phần nhanh, và vùng người dùng quan tâm tương tác được sớm nhất. Next.js App Router dùng cơ chế này qua `loading.tsx` và `<Suspense>`. Cơ chế stream của RSC payload được mô tả chi tiết ở bài [React Server Components](#/frontend/middle/react-server-components).
:::
:::en
## 5. Streaming SSR and selective hydration

Classic SSR (`renderToString`) is all-or-nothing in **three places**: the server must fetch **all** data before sending the first byte; the client must download JS for **the whole page** before hydrating; and hydration must finish for **the whole page** before any part is interactive. One slow API or one heavy component slows everything.

Since **React 18**, `<Suspense>` breaks all three:

1. **Streamed HTML.** The server immediately sends the shell and **fallbacks** (skeletons) for regions waiting on data. The HTTP connection stays open.
2. When a region's data is ready, the server sends an extra HTML chunk (hidden at the end of the document) plus a tiny inline script that moves it into the fallback's place. This needs neither React nor the bundle to have loaded.
3. **Selective hydration.** Each Suspense region hydrates independently, as soon as its JS is present (combine with `lazy` for code splitting). A hydrated region is interactive even if others aren't.
4. **Interaction-driven priority.** If the user clicks a region that isn't hydrated yet, React records the event, hydrates that region before the others, then replays discrete events like the click.

Result: TTFB and FCP close to a static page, slow parts don't block fast ones, and the region the user cares about becomes interactive first. The Next.js App Router uses this via `loading.tsx` and `<Suspense>`. How the RSC payload itself streams is covered in [React Server Components](#/frontend/middle/react-server-components).
:::

:::vi
## 6. SSG và ISR: HTML tạo trước, làm mới theo kiểu stale-while-revalidate

**SSG (Static Site Generation)**: lúc build, framework chạy code lấy dữ liệu và render từng trang thành file HTML (kèm file dữ liệu cho điều hướng phía client), rồi đưa lên CDN. Lúc có request, không có code nào chạy: CDN trả file. Nhanh nhất, rẻ nhất, chịu tải tốt nhất. Hạn chế: dữ liệu chỉ mới bằng lần build cuối, không cá nhân hóa, và thời gian build tăng theo số trang.

**ISR (Incremental Static Regeneration)** giữ ưu điểm của SSG nhưng cho phép tạo lại từng trang sau khi deploy. Mỗi trang trong cache có một trạng thái, và chuyển trạng thái như sơ đồ dưới đây với `revalidate = 60` giây:

1. **Fresh** (0–60s sau khi tạo): mọi request nhận bản cache, không có code nào chạy.
2. Hết 60s, trang thành **stale**, nhưng chưa có gì xảy ra cho tới khi có request.
3. Request đầu tiên sau khi stale **vẫn nhận bản cũ ngay lập tức** (không phải chờ), đồng thời kích hoạt việc tạo lại trang ở nền.
4. Trong lúc tạo lại, các request khác vẫn nhận bản cũ.
5. Tạo lại thành công: bản mới thay vào cache, trạng thái về fresh. Tạo lại thất bại (API lỗi): **giữ bản cũ** và thử lại ở request sau, nên lỗi tạm thời không làm sập trang.

**Trang chưa từng được build** (ví dụ sản phẩm mới): với cấu hình cho phép (Pages Router: `fallback: 'blocking'`), request đầu tiên được render như SSR, kết quả được lưu vào cache, các request sau dùng cache.

**Revalidate theo yêu cầu (on-demand)**: thay vì chờ hết thời gian, backend hoặc webhook của CMS gọi `revalidatePath`/`revalidateTag` để đánh dấu trang stale ngay khi dữ liệu đổi.

Hệ quả cần nói được: với ISR theo thời gian, người dùng **có thể thấy dữ liệu cũ** tối đa khoảng một chu kỳ cộng thời gian tạo lại. ISR là thuật ngữ phổ biến nhờ Next.js; các framework và CDN khác có cơ chế tương tự dưới tên khác, dựa trên chỉ thị `stale-while-revalidate` của HTTP cache (xem [HTTP cache và CDN](#/frontend/middle/http-caching-frontend)).
:::
:::en
## 6. SSG and ISR: prebuilt HTML, refreshed stale-while-revalidate

**SSG (Static Site Generation)**: at build time the framework runs the data-fetching code and renders each page into an HTML file (plus a data file for client navigation), then uploads them to a CDN. At request time no code runs: the CDN returns the file. Fastest, cheapest, best under load. Limits: data is only as fresh as the last build, no personalization, and build time grows with the number of pages.

**ISR (Incremental Static Regeneration)** keeps SSG's advantages but lets individual pages be regenerated after deployment. Each cached page has a state, moving as in the diagram below with `revalidate = 60` seconds:

1. **Fresh** (0–60s after generation): every request gets the cached copy; no code runs.
2. After 60s the page becomes **stale**, but nothing happens until a request arrives.
3. The first request after it goes stale **still gets the old copy immediately** (no waiting), and triggers a background regeneration.
4. While regenerating, other requests still get the old copy.
5. Regeneration succeeds: the new copy replaces the cache and the state returns to fresh. Regeneration fails (API error): **the old copy is kept** and retried on a later request, so a transient error doesn't take the page down.

**A page never built before** (e.g. a new product): with the right config (Pages Router: `fallback: 'blocking'`), the first request is rendered like SSR, the result is cached, and later requests use the cache.

**On-demand revalidation**: instead of waiting for the window, the backend or a CMS webhook calls `revalidatePath`/`revalidateTag` to mark the page stale as soon as data changes.

The consequence to articulate: with time-based ISR, users **can see stale data** for up to about one window plus regeneration time. ISR is a term popularized by Next.js; other frameworks and CDNs offer similar mechanisms under different names, based on HTTP caching's `stale-while-revalidate` directive (see [HTTP caching and CDNs](#/frontend/middle/http-caching-frontend)).
:::

```mermaid
stateDiagram-v2
    [*] --> Fresh: "built or first rendered"
    Fresh --> Stale: "revalidate window elapsed"
    Fresh --> Stale: "revalidateTag / revalidatePath"
    Stale --> Regenerating: "next request (served old copy)"
    Regenerating --> Fresh: "success, cache replaced"
    Regenerating --> Stale: "failure, keep old copy"
```

| Tiêu chí / Criterion | CSR | SSR | SSG | ISR |
|---|---|---|---|---|
| HTML tạo lúc / HTML produced | Trên trình duyệt / In the browser | Mỗi request / Per request | Lúc build / At build | Build + định kỳ / Build + periodically |
| Độ mới dữ liệu / Data freshness | Mới / Fresh | Mới / Fresh | Theo lần build / As of build | Trễ tối đa một chu kỳ / Up to one window stale |
| Cá nhân hóa / Personalization | ✅ | ✅ | ❌ | ❌ (trừ phần render ở client / except client-rendered parts) |
| SEO, link preview | ⚠️ | ✅ | ✅ | ✅ |
| Cần server / Needs a server | ❌ | ✅ | ❌ | ✅ (hoặc nền tảng hỗ trợ / or a supporting platform) |
| TTFB | Thấp / Low | Phụ thuộc dữ liệu / Depends on data | Rất thấp (CDN) / Very low (CDN) | Rất thấp (CDN) / Very low (CDN) |

:::vi
## 7. Next.js hiện thực các chiến lược thế nào

Next.js có hai router với API khác nhau. Phỏng vấn thường hỏi cả hai vì nhiều dự án vẫn chạy Pages Router.

**Pages Router** (`pages/`): chiến lược chọn theo hàm export từ trang.

- `getServerSideProps` → SSR mỗi request.
- `getStaticProps` → SSG; thêm `revalidate: 60` → ISR. `getStaticPaths` khai báo các route động cần build, `fallback: 'blocking'` cho phép tạo trang mới khi có request.
- Không có hàm nào → trang tĩnh, dữ liệu có thể fetch ở client.

**App Router** (`app/`, ổn định từ Next.js 13.4): component mặc định là **Server Component**, và chiến lược được **suy ra** từ những gì route sử dụng:

- Route không dùng dữ liệu động → render tĩnh lúc build (SSG).
- Dùng `cookies()`, `headers()`, `searchParams`, hoặc fetch không cache → render động mỗi request (SSR). Lý do: những API này phụ thuộc vào request cụ thể, nên không thể tạo trước lúc build.
- `export const revalidate = 60` hoặc `fetch(url, { next: { revalidate: 60 } })` → ISR theo thời gian; `revalidatePath()`/`revalidateTag()` → ISR theo yêu cầu.
- Component có `'use client'` vẫn được SSR ra HTML, rồi hydrate ở client.

⚠️ Mặc định cache trong App Router **đã thay đổi qua các phiên bản**: Next.js 13/14 mặc định cache `fetch`, Next.js 15 chuyển sang **không cache mặc định**, và các bản mới hơn đưa ra mô hình cache tường minh hơn (directive `'use cache'`). Khi làm việc hay trả lời phỏng vấn, hãy nói rõ phiên bản và kiểm tra tài liệu của phiên bản đang dùng.

Next.js còn có **Partial Prerendering (PPR)**: phần tĩnh của trang được prerender sẵn và gửi ngay từ cache, phần động được stream vào qua Suspense trong cùng một response. Trạng thái của tính năng này thay đổi theo phiên bản, nên chỉ cần nắm ý tưởng: kết hợp TTFB của SSG với dữ liệu động của SSR trong một trang.
:::
:::en
## 7. How Next.js implements these strategies

Next.js has two routers with different APIs. Interviews often ask about both since many projects still run the Pages Router.

**Pages Router** (`pages/`): the strategy is chosen by what the page exports.

- `getServerSideProps` → SSR per request.
- `getStaticProps` → SSG; add `revalidate: 60` → ISR. `getStaticPaths` declares which dynamic routes to build; `fallback: 'blocking'` lets new pages be generated on request.
- None of them → a static page; data can be fetched on the client.

**App Router** (`app/`, stable since Next.js 13.4): components are **Server Components** by default, and the strategy is **inferred** from what the route uses:

- A route using no dynamic data → rendered statically at build (SSG).
- Using `cookies()`, `headers()`, `searchParams`, or uncached fetches → rendered dynamically per request (SSR). Why: these APIs depend on the specific request, so they can't be produced ahead of time at build.
- `export const revalidate = 60` or `fetch(url, { next: { revalidate: 60 } })` → time-based ISR; `revalidatePath()`/`revalidateTag()` → on-demand ISR.
- Components marked `'use client'` are still SSR'd to HTML, then hydrated on the client.

⚠️ App Router caching defaults **have changed between versions**: Next.js 13/14 cached `fetch` by default, Next.js 15 switched to **no caching by default**, and newer releases introduce a more explicit caching model (the `'use cache'` directive). At work or in an interview, state the version and check the docs for the version you use.

Next.js also has **Partial Prerendering (PPR)**: the static parts of a page are prerendered and sent immediately from cache, and dynamic parts stream in through Suspense in the same response. Its status has changed across versions, so knowing the idea is enough: SSG's TTFB combined with SSR's dynamic data in one page.
:::

```tsx
// Pages Router: ISR product page
export async function getStaticPaths() {
  const top = await getTopProductIds() // prebuild only the popular ones
  return { paths: top.map((id) => ({ params: { id } })), fallback: 'blocking' }
}

export async function getStaticProps({ params }: { params: { id: string } }) {
  const product = await getProduct(params.id)
  if (!product) return { notFound: true }
  return { props: { product }, revalidate: 300 } // regenerate at most every 5 minutes
}
```

```tsx
// App Router: app/products/[id]/page.tsx (Next.js 15-style params)
export const revalidate = 300 // time-based ISR for this route

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const product = await fetch(`https://api.example.com/products/${id}`, {
    next: { tags: [`product-${id}`] }, // enables revalidateTag(`product-${id}`) from a webhook
  }).then((r) => r.json())

  return (
    <main>
      <h1>{product.name}</h1>
      <Suspense fallback={<p>Loading reviews…</p>}>
        <Reviews productId={id} /> {/* slow data streams in later */}
      </Suspense>
    </main>
  )
}
```

:::vi
## 8. Chọn chiến lược trong thực tế

Một trang web không cần chỉ một chiến lược. Cách nghĩ thực tế là **theo từng route, thậm chí từng vùng trong trang**. Sơ đồ quyết định dưới đây đặt các câu hỏi theo thứ tự quan trọng: nội dung có cần SEO không, có khác nhau theo người dùng không, và cần mới tới mức nào.
:::
:::en
## 8. Choosing a strategy in practice

A site doesn't need a single strategy. The practical mindset is **per route, even per region of a page**. The decision diagram below asks the questions in order of importance: does the content need SEO, does it differ per user, and how fresh must it be.
:::

```mermaid
flowchart TD
    A["New route"] --> B{"Needs SEO or link previews?"}
    B -- "No (behind login)" --> CSR["CSR: static shell plus client fetching"]
    B -- "Yes" --> C{"Content differs per user?"}
    C -- "Yes" --> SSR["SSR (stream slow parts with Suspense)"]
    C -- "No" --> D{"How often does data change?"}
    D -- "Only on deploy" --> SSG["SSG"]
    D -- "Minutes to hours, or on CMS update" --> ISR["ISR: time-based or on-demand"]
    D -- "Must be exact per request" --> SSR2["SSR with short CDN cache, or client fetch for that part"]
```

:::vi
Áp dụng cho một trang thương mại điện tử:

- **Landing, blog, docs** → SSG. Nội dung đổi khi deploy hoặc dùng ISR theo yêu cầu khi CMS cập nhật.
- **Trang sản phẩm, danh mục** → ISR (hoặc SSG + revalidate theo tag). Giá/tồn kho cần chính xác tuyệt đối thì fetch phần đó ở client hoặc render động, và luôn kiểm tra lại ở server khi thanh toán.
- **Trang cá nhân hóa (giỏ hàng, feed, trang tài khoản)** → SSR, hoặc khung tĩnh + CSR cho phần riêng.
- **Dashboard nội bộ sau đăng nhập** → CSR là đủ, đơn giản và rẻ.
- **Kết quả tìm kiếm cần SEO** → SSR với cache ở CDN ngắn hạn nếu kết quả không phụ thuộc người dùng.

Những điều cần cân nhắc thêm: chi phí và độ phức tạp vận hành server (SSR cần scale theo traffic, và một sự cố server làm mọi trang SSR sập, trong khi trang SSG vẫn sống trên CDN), cache ở CDN cho trang SSR (header `Cache-Control: s-maxage`), và ảnh hưởng tới [Core Web Vitals](#/frontend/middle/web-performance): SSG/ISR thường tốt nhất cho LCP, SSR có thể tăng TTFB, CSR thường kém LCP, còn INP phụ thuộc chủ yếu vào lượng JS phải hydrate và chạy.
:::
:::en
Applied to an e-commerce site:

- **Landing pages, blogs, docs** → SSG. Content changes on deploy, or via on-demand ISR when the CMS updates.
- **Product and category pages** → ISR (or SSG + tag-based revalidation). If price/stock must be exact, fetch that part on the client or render it dynamically, and always re-check on the server at checkout.
- **Personalized pages (cart, feed, account)** → SSR, or a static shell + CSR for the personal parts.
- **Internal dashboards behind a login** → CSR is enough, simple and cheap.
- **Search results that need SEO** → SSR, with short-lived CDN caching if results don't depend on the user.

Also weigh: the cost and operational complexity of servers (SSR must scale with traffic, and a server outage takes down every SSR page while SSG pages keep living on the CDN), CDN caching for SSR pages (`Cache-Control: s-maxage`), and the effect on [Core Web Vitals](#/frontend/middle/web-performance): SSG/ISR are usually best for LCP, SSR can raise TTFB, CSR usually hurts LCP, and INP depends mostly on how much JS has to hydrate and run.
:::

:::vi
## 9. Lỗi hay gặp

- **Truy cập `window`, `document`, `localStorage` khi render** trong component được SSR: lỗi `window is not defined` trên server. Đưa vào `useEffect` hoặc chỉ render ở client.
- **Render khác nhau giữa server và client** (thời gian, số ngẫu nhiên, locale, HTML lồng sai) gây hydration mismatch và mất SSR cho cả vùng.
- **Nghĩ SSR làm trang tương tác nhanh hơn**: SSR làm nội dung hiện sớm hơn, nhưng thời điểm tương tác phụ thuộc lượng JS cần hydrate.
- **SSR mọi thứ** dù trang không cần dữ liệu mới: tốn server, TTFB cao, trong khi SSG/ISR đủ.
- **Đặt dữ liệu riêng của user vào trang SSG/ISR** hoặc cache ở CDN một trang SSR cá nhân hóa: người dùng này thấy dữ liệu của người khác.
- **Waterfall trên server**: `await` tuần tự các request độc lập thay vì `Promise.all`, làm TTFB tăng.
- **Dùng `suppressHydrationWarning` để che lỗi** thay vì sửa nguyên nhân; nó chỉ có tác dụng một cấp và chỉ nên dùng cho trường hợp nhỏ như timestamp.
- **Không nêu phiên bản** khi nói về cache của Next.js App Router.
:::
:::en
## 9. Common mistakes

- **Accessing `window`, `document`, `localStorage` during render** in an SSR'd component: `window is not defined` on the server. Move it to `useEffect` or render client-only.
- **Rendering differently on server and client** (time, random numbers, locale, invalid nesting), causing hydration mismatches and losing SSR for the whole region.
- **Thinking SSR makes pages interactive sooner**: SSR shows content sooner, but interactivity depends on how much JS must hydrate.
- **SSR'ing everything** even when pages don't need fresh data: server cost and higher TTFB when SSG/ISR would do.
- **Putting user-specific data in an SSG/ISR page**, or CDN-caching a personalized SSR page: one user sees another user's data.
- **Server-side waterfalls**: `await`ing independent requests sequentially instead of `Promise.all`, inflating TTFB.
- **Using `suppressHydrationWarning` to hide bugs** instead of fixing the cause; it only works one level deep and is meant for small cases like timestamps.
- **Not stating the version** when discussing Next.js App Router caching.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. So sánh CSR, SSR, SSG và ISR. / Compare CSR, SSR, SSG and ISR.</summary>

:::vi
Khác nhau ở chỗ HTML được tạo ở đâu và khi nào, và điều đó đổi thứ tự sự kiện khi tải trang. CSR: trình duyệt tạo, nên phải tải JS, chạy, rồi mới fetch dữ liệu, LCP muộn và SEO kém nhưng deploy đơn giản. SSR: server tạo mỗi request, TTFB cao hơn vì gồm thời gian lấy dữ liệu, nhưng nội dung hiện ngay khi HTML về; trang chỉ tương tác sau khi hydrate. SSG: tạo lúc build, phục vụ từ CDN nên TTFB và LCP tốt nhất, nhưng dữ liệu chỉ mới bằng lần build. ISR: như SSG nhưng tạo lại theo kiểu stale-while-revalidate, định kỳ hoặc theo yêu cầu. Em chọn theo từng route dựa trên SEO, cá nhân hóa và độ mới dữ liệu.
:::
:::en
They differ in where and when the HTML is produced, which changes the order of events during page load. CSR: the browser builds it, so it must download and run JS before fetching data; late LCP and weak SEO, but simple deployment. SSR: the server builds it per request; higher TTFB since it includes data time, but content shows as soon as the HTML arrives; the page is only interactive after hydration. SSG: built at build time and served from a CDN, so the best TTFB and LCP, but data is only as fresh as the last build. ISR: like SSG but regenerated stale-while-revalidate style, periodically or on demand. I choose per route based on SEO, personalization and freshness.
:::

</details>

<details>
<summary>Q2. Hydration là gì? Hydration mismatch xảy ra khi nào và React xử lý ra sao? / What is hydration, when do mismatches happen, and how does React handle them?</summary>

:::vi
Hydration là bước React render lại cây component trên client bằng đúng dữ liệu server đã dùng, rồi đi song song qua DOM có sẵn để "nhận" từng node thay vì tạo mới, gắn event listener qua delegation ở root, và chạy effect. Mismatch xảy ra khi lần render đầu ở client cho kết quả khác server, thường do thời gian, số ngẫu nhiên, locale hay múi giờ, đọc `window` hoặc `localStorage` khi render, hoặc HTML lồng sai khiến trình duyệt tự sửa DOM. Từ React 18, khi text hay cấu trúc không khớp, React báo lỗi và render lại vùng đó ở client tới Suspense boundary gần nhất, gây nháy và mất lợi ích SSR; thuộc tính lệch thì chỉ cảnh báo và không được sửa. Cách xử lý là làm lần render đầu giống hệt server và đưa giá trị chỉ có ở client vào `useEffect`.
:::
:::en
Hydration is React re-rendering the component tree on the client with exactly the data the server used, then walking the existing DOM in step to "claim" each node instead of creating new ones, attaching listeners via delegation at the root, and running effects. A mismatch happens when the client's first render differs from the server's, usually due to time, random values, locale or time zone, reading `window` or `localStorage` during render, or invalid nesting that the browser fixes up. Since React 18, when text or structure doesn't match, React reports an error and client-renders that region up to the nearest Suspense boundary, causing flicker and losing the SSR benefit; mismatched attributes only warn and aren't patched. The fix is to make the first render identical to the server's and move client-only values into `useEffect`.
:::

</details>

<details>
<summary>Q3. Trang SSR có TTFB 2 giây. Em điều tra và cải thiện thế nào? / An SSR page has a 2-second TTFB. How would you investigate and improve it?</summary>

:::vi
TTFB của SSR bằng thời gian lấy dữ liệu cộng thời gian render, nên đầu tiên em đo từng phần: log thời gian từng lời gọi dữ liệu trên server, xem có waterfall hay không. Các hướng xử lý: chạy song song các request độc lập bằng `Promise.all`; cache dữ liệu ít đổi ở server hoặc dùng ISR nếu trang không cá nhân hóa; dùng streaming với Suspense để gửi khung trang ngay và stream phần chậm sau, nên TTFB chỉ còn phụ thuộc phần nhanh; đặt server gần database; và nếu được thì cache response ở CDN với `s-maxage` ngắn. Nếu phần chậm chỉ là dữ liệu phụ như gợi ý sản phẩm, em chuyển nó sang fetch ở client.
:::
:::en
SSR's TTFB is data time plus render time, so first I'd measure each part: log the duration of every server-side data call and look for waterfalls. Then: run independent requests in parallel with `Promise.all`; cache rarely changing data on the server, or use ISR if the page isn't personalized; stream with Suspense so the shell goes out immediately and slow parts follow, making TTFB depend only on the fast parts; keep the server close to the database; and, where possible, cache the response at the CDN with a short `s-maxage`. If the slow part is secondary data like recommendations, I'd move it to client-side fetching.
:::

</details>

<details>
<summary>Q4. ISR hoạt động thế nào? Người dùng có bao giờ thấy dữ liệu cũ không? / How does ISR work, and can users see stale data?</summary>

:::vi
Có. ISR dùng stale-while-revalidate: trang được phục vụ từ cache; sau khi hết khoảng `revalidate`, trang thành stale, request đầu tiên vẫn nhận bản cũ ngay lập tức và kích hoạt việc tạo lại ở nền, các request sau mới nhận bản mới. Nếu tạo lại lỗi, bản cũ được giữ. Nên dữ liệu có thể cũ tối đa khoảng một chu kỳ cộng thời gian tạo lại, và lâu hơn nếu trang ít truy cập vì việc tạo lại chỉ được kích hoạt bởi request. Nếu cần cập nhật ngay, em dùng revalidate theo yêu cầu từ webhook của CMS. Với dữ liệu phải chính xác tuyệt đối như tồn kho lúc thanh toán, em không dựa vào trang ISR mà kiểm tra lại ở server.
:::
:::en
Yes. ISR uses stale-while-revalidate: the page is served from cache; after the `revalidate` window the page becomes stale, the first request still gets the old copy immediately and triggers a background regeneration, and later requests get the new one. If regeneration fails, the old copy is kept. So data can be stale by about one window plus regeneration time, and longer for rarely visited pages since regeneration is only triggered by requests. If updates must appear immediately, I use on-demand revalidation from a CMS webhook. For data that must be exact, like stock at checkout, I don't rely on the ISR page; I re-check on the server.
:::

</details>

<details>
<summary>Q5. SSR có giúp giảm lượng JavaScript gửi về client không? / Does SSR reduce the JavaScript sent to the client?</summary>

:::vi
Không. SSR chỉ tạo HTML sớm trên server; để hydrate, client phải chạy lại toàn bộ cây component, nên cần toàn bộ code của chúng. Muốn giảm JS thì cần code splitting, lazy load kết hợp selective hydration, bỏ bớt thư viện, hoặc dùng React Server Components, nơi component chỉ chạy trên server không bị gửi code về client và không cần hydrate.
:::
:::en
No. SSR only produces HTML early on the server; to hydrate, the client has to re-run the whole component tree, so it needs all of their code. To ship less JS you need code splitting, lazy loading combined with selective hydration, dropping libraries, or React Server Components, where server-only components send no code to the client and need no hydration.
:::

</details>

<details>
<summary>Q6. Người dùng click vào nút ngay khi trang SSR hiện ra nhưng không có gì xảy ra. Vì sao, và xử lý thế nào? / Users click a button as soon as the SSR page appears and nothing happens. Why, and how do you fix it?</summary>

:::vi
Đó là khoảng giữa lúc HTML được vẽ và lúc hydrate xong: nút có trong DOM nhưng React chưa gắn listener. Với SSR kiểu cũ, click trong khoảng này bị mất. Cách xử lý: giảm lượng JS cần tải và chạy trước khi hydrate bằng code splitting; bọc các vùng trong `<Suspense>` để có selective hydration, React sẽ ưu tiên hydrate vùng người dùng vừa click và phát lại sự kiện click; chuyển phần không tương tác sang Server Components để không phải hydrate; và với form quan trọng, dùng form HTML thật để nó vẫn submit được khi JS chưa sẵn sàng.
:::
:::en
That's the window between the HTML being painted and hydration finishing: the button is in the DOM but React hasn't attached listeners yet. With classic SSR, clicks in that window are lost. Fixes: reduce the JS that must load and run before hydration with code splitting; wrap regions in `<Suspense>` for selective hydration, so React prioritizes the region the user clicked and replays the click; move non-interactive parts to Server Components so they don't need hydrating; and for critical forms, use real HTML forms so they still submit before JS is ready.
:::

</details>

:::vi
## 11. Tóm tắt

- Câu hỏi cốt lõi: HTML được tạo ở đâu và khi nào; mỗi lựa chọn đổi thứ tự TTFB, LCP và thời điểm tương tác.
- CSR: tải JS → chạy → fetch → render nối tiếp nhau; deploy đơn giản, LCP muộn, SEO kém.
- SSR: TTFB gồm thời gian dữ liệu, nội dung hiện sớm, nhưng chỉ tương tác sau hydrate và không giảm JS.
- Hydration: render lại trong bộ nhớ, nhận DOM có sẵn theo thứ tự, gắn listener ở root; lệch text/cấu trúc thì vùng đó bị render lại ở client.
- Streaming SSR với Suspense: gửi khung trước, stream phần chậm, hydrate từng vùng và ưu tiên vùng người dùng tương tác.
- SSG nhanh và rẻ nhất; ISR làm mới theo stale-while-revalidate, giữ bản cũ khi tạo lại lỗi.
- Next.js: Pages Router dùng `getServerSideProps`/`getStaticProps`; App Router suy ra từ API động và cấu hình cache, mặc định thay đổi theo phiên bản. Chọn chiến lược theo từng route.
:::
:::en
## 11. Summary

- The core question: where and when the HTML is produced; each choice reorders TTFB, LCP and interactivity.
- CSR: download JS → run → fetch → render, in sequence; simple deployment, late LCP, weak SEO.
- SSR: TTFB includes data time, content shows early, but it's interactive only after hydration and ships just as much JS.
- Hydration: re-render in memory, claim existing DOM in order, attach listeners at the root; text/structure mismatches make that region client-render.
- Streaming SSR with Suspense: send the shell first, stream slow parts, hydrate region by region, prioritizing where the user interacts.
- SSG is fastest and cheapest; ISR refreshes stale-while-revalidate and keeps the old copy when regeneration fails.
- Next.js: the Pages Router uses `getServerSideProps`/`getStaticProps`; the App Router infers from dynamic APIs and cache config, with defaults that changed across versions. Choose per route.
:::
