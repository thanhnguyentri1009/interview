---
title_vi: "Trình duyệt render trang: critical rendering path"
title_en: "How browsers render: the critical rendering path"
summary_vi: Từ lúc nhận byte HTML đến lúc pixel hiện trên màn hình, trình duyệt đi qua DOM, CSSOM, style, layout, paint và composite. Bài này đi qua từng bước bên trong (parser bị chặn ra sao, selector được khớp thế nào, cờ "dirty" khiến layout lười và bị ép chạy ra sao, compositor thread làm gì), lần theo dòng thời gian tải một trang cụ thể, và giải thích reflow, render-blocking, layout thrashing và vì sao animation transform mượt hơn top/left.
summary_en: From receiving HTML bytes to pixels on screen, the browser goes through DOM, CSSOM, style, layout, paint and composite. This walks through each step underneath (how the parser gets blocked, how selectors are matched, how "dirty" flags make layout lazy and how it gets forced, what the compositor thread does), traces the load timeline of a concrete page, and explains reflow, render-blocking, layout thrashing and why transform animations beat top/left.
tags: browser, rendering, performance, css, interview
---

:::vi
## 1. Vấn đề: vì sao trang hiện chậm hoặc giật?

Hai câu hỏi rất hay gặp khi phỏng vấn Middle: "Vì sao trang trắng lâu dù HTML đã tải xong?" và "Vì sao animation này bị giật?". Cả hai đều có chung câu trả lời gốc: bạn cần biết trình duyệt biến HTML/CSS/JS thành pixel như thế nào, bước nào bị chặn bởi cái gì, và bước nào tốn kém.

Chuỗi bước từ khi nhận byte đầu tiên đến khi vẽ được khung hình đầu tiên gọi là **critical rendering path (CRP)**. Tối ưu CRP nghĩa là giảm số tài nguyên chặn render, giảm kích thước của chúng, và rút ngắn số vòng round-trip mạng cần thiết trước lần vẽ đầu.

Sau lần vẽ đầu, mỗi khi JS hoặc CSS thay đổi giao diện, trình duyệt lại chạy một phần pipeline. Phần lớn công việc này (parse, style, layout, paint) diễn ra trên **main thread**, cùng luồng với JavaScript của bạn (xem [Event loop](#/frontend/junior/event-loop)). Biết phần nào bị chạy lại, và phần nào có thể tách khỏi main thread, giúp bạn viết code UI không gây giật.
:::
:::en
## 1. The problem: why is the page slow to appear, or janky?

Two questions come up a lot in mid-level interviews: "Why is the page blank for so long even though the HTML has downloaded?" and "Why is this animation janky?". Both share the same root answer: you need to know how the browser turns HTML/CSS/JS into pixels, which step is blocked by what, and which steps are expensive.

The sequence of steps from the first byte received to the first frame painted is called the **critical rendering path (CRP)**. Optimizing the CRP means reducing the number of render-blocking resources, making them smaller, and cutting the number of network round-trips needed before the first paint.

After the first paint, every time JS or CSS changes the UI, the browser re-runs part of the pipeline. Most of this work (parse, style, layout, paint) happens on the **main thread**, the same thread as your JavaScript (see [Event loop](#/frontend/junior/event-loop)). Knowing which part gets re-run, and which part can run off the main thread, lets you write UI code that doesn't jank.
:::

:::vi
## 2. Các bước của pipeline

Sơ đồ dưới cho thấy toàn bộ pipeline và luồng (thread) chạy từng bước. Ta sẽ đi qua từng bước.

**1. Parse HTML → DOM.** Trình duyệt đọc byte, giải mã thành ký tự theo charset, **tokenizer** tách thành token (thẻ mở, thẻ đóng, text), và **tree builder** dựng cây **DOM**. Việc parse diễn ra tăng dần: không cần chờ tải hết HTML mới bắt đầu, và DOM lớn dần khi byte tới. Parser HTML cũng rất "dễ dãi": HTML sai cú pháp vẫn được sửa thành một cây hợp lệ theo quy tắc của chuẩn HTML.

**2. Parse CSS → CSSOM.** Mọi CSS (thẻ `<link rel="stylesheet">`, `<style>`, inline style) được parse thành **CSSOM**. Khác với DOM, CSSOM không dùng được khi mới có một phần, vì một rule ở cuối file có thể ghi đè rule ở đầu (cascade). Nếu trình duyệt vẽ với CSS dở dang, người dùng sẽ thấy trang không có style rồi "nhảy" sang có style (gọi là FOUC). Vì vậy CSS là tài nguyên **chặn render (render-blocking)**: trình duyệt không vẽ gì cho đến khi CSS cần thiết đã tải và parse xong.

**3. Style (recalculate style).** Với mỗi phần tử DOM, trình duyệt tìm mọi rule khớp và tính **computed style**. Chi tiết đáng biết: trình duyệt khớp selector **từ phải sang trái**. Với `.sidebar a`, nó xét từng thẻ `a` trước, rồi đi lên tổ tiên tìm `.sidebar`. Lý do: phần lớn rule không khớp với một phần tử cho trước, và bắt đầu từ phần cuối (key selector) loại được chúng nhanh nhất. Hệ quả: selector như `.sidebar *` hay `div div a` buộc trình duyệt kiểm tra rất nhiều phần tử. Chi phí style xấp xỉ tỉ lệ với **số phần tử cần tính lại × độ phức tạp của selector**.

**4. Layout tree và layout (reflow).** Từ DOM và computed style, trình duyệt dựng **layout tree** (hay render tree): chỉ chứa những gì chiếm chỗ hiển thị. Phần tử `display: none` bị loại, `visibility: hidden` vẫn ở trong cây (vẫn chiếm chỗ), pseudo-element như `::before` được thêm vào. Sau đó layout tính hình học của từng box: rộng, cao, tọa độ. Layout chạy từ trên xuống: chiều rộng của con phụ thuộc chiều rộng của cha, còn chiều cao của cha thường phụ thuộc chiều cao các con, nên thay đổi một phần tử có thể kéo theo tính lại cả một vùng lớn.

**5. Paint.** Chuyển từng box thành **danh sách lệnh vẽ** (display list) theo đúng thứ tự xếp chồng: vẽ nền, rồi viền, rồi chữ... Bản thân paint chỉ *ghi lại* lệnh, chưa tạo pixel. Việc biến lệnh thành pixel là **rasterization**, thường chia trang thành các ô (tile) và thực hiện trên các raster thread hoặc GPU, ưu tiên các ô đang nằm trong viewport.

**6. Composite.** Trang được chia thành nhiều **layer**. **Compositor thread** ghép các layer theo đúng thứ tự, áp dụng `transform` và `opacity`, xử lý cuộn, rồi gửi khung hình cho GPU hiển thị. Vì compositor chạy trên luồng riêng và đã có sẵn pixel của từng layer, nó có thể di chuyển, xoay, làm mờ layer **mà không cần main thread**. Đây là cơ sở của mọi lời khuyên về animation mượt ở phần 6.
:::
:::en
## 2. The pipeline steps

The diagram below shows the whole pipeline and which thread runs each step. Let's go through them.

**1. Parse HTML → DOM.** The browser reads bytes, decodes them into characters per the charset, the **tokenizer** splits them into tokens (start tags, end tags, text), and the **tree builder** constructs the **DOM**. Parsing is incremental: it doesn't wait for the whole HTML, and the DOM grows as bytes arrive. The HTML parser is also very forgiving: malformed HTML is repaired into a valid tree following the HTML standard's rules.

**2. Parse CSS → CSSOM.** All CSS (`<link rel="stylesheet">`, `<style>`, inline styles) is parsed into the **CSSOM**. Unlike the DOM, a partial CSSOM is not usable, because a rule at the end of a file can override one at the start (the cascade). If the browser painted with half the CSS, users would see an unstyled page that then "jumps" into its styled form (a FOUC). That makes CSS **render-blocking**: the browser paints nothing until the required CSS is downloaded and parsed.

**3. Style (recalculate style).** For each DOM element, the browser finds every matching rule and computes the **computed style**. A detail worth knowing: browsers match selectors **right to left**. For `.sidebar a`, they look at each `a` first, then walk up its ancestors looking for `.sidebar`. The reason: most rules don't match a given element, and starting from the last part (the key selector) rules them out fastest. Consequence: selectors like `.sidebar *` or `div div a` force the browser to check a great many elements. Style cost is roughly **number of elements to recompute × selector complexity**.

**4. Layout tree and layout (reflow).** From the DOM and computed styles, the browser builds the **layout tree** (or render tree): only what takes up visible space. `display: none` elements are left out, `visibility: hidden` ones stay (they still take space), pseudo-elements like `::before` are added. Then layout computes each box's geometry: width, height, coordinates. Layout flows top-down: a child's width depends on its parent's width, while a parent's height usually depends on its children's heights, so changing one element can force a large region to be recomputed.

**5. Paint.** Turn each box into a **display list** of drawing commands in stacking order: backgrounds, then borders, then text... Paint itself only *records* commands; it doesn't produce pixels. Turning commands into pixels is **rasterization**, usually done by splitting the page into tiles and processing them on raster threads or the GPU, prioritizing tiles in the viewport.

**6. Composite.** The page is split into **layers**. The **compositor thread** stacks the layers in order, applies `transform` and `opacity`, handles scrolling, and sends the frame to the GPU for display. Because the compositor runs on its own thread and already has each layer's pixels, it can move, rotate and fade layers **without the main thread**. That's the basis of all the smooth-animation advice in section 6.
:::

```mermaid
flowchart LR
    subgraph Main["Main thread"]
        H["HTML bytes"] --> DOM["Parse: DOM"]
        C["CSS bytes"] --> CSSOM["Parse: CSSOM"]
        DOM --> ST["Style: computed styles"]
        CSSOM --> ST
        ST --> LT["Layout tree and layout"]
        LT --> PT["Paint: display list"]
    end
    subgraph Off["Off main thread"]
        PT --> RS["Raster: tiles to pixels"]
        RS --> CO["Compositor: layers, transform, opacity, scroll"]
    end
    CO --> GPU["GPU: frame on screen"]
    JS["JavaScript"] -. "reads and writes DOM and styles" .-> DOM
```

:::vi
## 3. JavaScript chặn parser, CSS chặn JavaScript

Thẻ `<script>` thông thường (không có `async`/`defer`/`type="module"`) là **parser-blocking**: parser HTML dừng lại, tải script, chạy script, rồi mới parse tiếp. Lý do: script có thể gọi `document.write` (chèn thêm HTML vào đúng chỗ parser đang đứng) hoặc sửa DOM, nên trình duyệt không dám đi tiếp.

Còn một chi tiết hay bị bỏ qua: script có thể đọc style (ví dụ `getComputedStyle`, `offsetWidth`), và nếu CSS chưa về thì giá trị đó sẽ sai. Vì vậy trình duyệt **không chạy script cho đến khi các stylesheet đứng trước nó đã tải xong**. Kết quả là một chuỗi chặn dây chuyền: CSS chậm chặn script, script chặn parser, parser bị chặn thì DOM phía sau chưa có.

Để giảm thiệt hại, trình duyệt có **preload scanner**: trong lúc parser chính bị chặn, một bộ quét nhẹ đọc trước phần HTML còn lại chỉ để tìm URL (ảnh, script, stylesheet, font qua `preload`) và bắt đầu tải sớm. Nó không dựng DOM, không chạy gì. Đây là lý do khai báo tài nguyên quan trọng trực tiếp trong HTML thường tốt hơn chèn bằng JS: preload scanner không thấy được những gì JS tạo ra, và ảnh nền trong CSS cũng chỉ được phát hiện sau khi CSS đã parse và style đã tính.
:::
:::en
## 3. JavaScript blocks the parser, CSS blocks JavaScript

A plain `<script>` tag (no `async`/`defer`/`type="module"`) is **parser-blocking**: the HTML parser stops, downloads the script, runs it, and only then continues. The reason: the script might call `document.write` (injecting HTML right where the parser stands) or change the DOM, so the browser can't safely keep going.

One detail people often miss: a script can read styles (e.g. `getComputedStyle`, `offsetWidth`), and if the CSS hasn't arrived, those values would be wrong. So the browser **won't execute a script until the stylesheets before it have loaded**. The result is a blocking chain: slow CSS blocks the script, the script blocks the parser, and while the parser is blocked, the DOM after it doesn't exist.

To limit the damage, browsers have a **preload scanner**: while the main parser is blocked, a lightweight scanner reads ahead through the rest of the HTML just to find URLs (images, scripts, stylesheets, fonts via `preload`) and starts fetching them early. It builds no DOM and runs nothing. That's why declaring important resources directly in HTML usually beats injecting them with JS: the preload scanner can't see what JS creates, and background images in CSS are only discovered after the CSS is parsed and styles are computed.
:::

| Cách nạp / Loading | Tải / Download | Chạy khi nào / Executes | Thứ tự / Order |
|---|---|---|---|
| `<script>` | Chặn parser / Blocks parser | Ngay khi tải xong (sau CSS phía trước) / Immediately (after preceding CSS) | Theo thứ tự / In order |
| `<script async>` | Song song / In parallel | Ngay khi tải xong (có thể giữa lúc parse) / As soon as downloaded (may interrupt parsing) | Không đảm bảo / Not guaranteed |
| `<script defer>` | Song song / In parallel | Sau khi parse xong, trước `DOMContentLoaded` / After parsing, before `DOMContentLoaded` | Theo thứ tự / In order |
| `<script type="module">` | Song song / In parallel | Mặc định như `defer` / Deferred by default | Theo thứ tự / In order |

:::vi
## 4. Lần theo một trang cụ thể

Xét trang có `<head>` chứa `<link rel="stylesheet" href="app.css">` rồi `<script src="app.js">` (không `defer`), và `<body>` chứa header, ảnh `hero.webp` và nội dung dài. Giả sử mỗi file tốn khoảng một round-trip. Bảng dưới (sau đoạn này) theo dõi trạng thái từng bước, và sơ đồ sau đó vẽ lại dòng thời gian.

Đọc bảng sẽ thấy ba điều. Thứ nhất, `app.js` dù tải xong sớm vẫn phải **chờ `app.css`** mới được chạy. Thứ hai, trong lúc parser đứng yên, preload scanner đã kịp phát hiện và tải `hero.webp`, nên ảnh không bị trễ thêm. Thứ ba, lần vẽ đầu tiên chỉ xảy ra sau khi cả CSS đã sẵn sàng và parser đã đi đủ xa để có nội dung. Nếu thêm `defer` vào script, parser không dừng ở bước 3, `<body>` được parse ngay, và trình duyệt có thể vẽ sớm hơn ngay khi CSS về.
:::
:::en
## 4. Tracing a concrete page

Consider a page whose `<head>` has `<link rel="stylesheet" href="app.css">` then `<script src="app.js">` (no `defer`), and whose `<body>` has a header, a `hero.webp` image and long content. Assume each file costs roughly one round-trip. The table below (after this paragraph) tracks the state at each step, and the diagram after it redraws the timeline.

Reading the table shows three things. First, `app.js`, even when downloaded early, must **wait for `app.css`** before running. Second, while the parser sits idle, the preload scanner has already discovered and started fetching `hero.webp`, so the image isn't delayed further. Third, the first paint only happens once the CSS is ready and the parser has gone far enough to have content. Adding `defer` to the script means the parser doesn't stop at step 3, `<body>` gets parsed right away, and the browser can paint sooner, as soon as the CSS arrives.
:::

| Bước / Step | Parser | Đang tải / Fetching | Bị chặn / Blocked | Đã vẽ? / Painted? |
|---|---|---|---|---|
| 1 | Đọc `<head>`, gặp `<link>` → yêu cầu CSS / reads head, requests CSS | `app.css` | Render (chờ CSS / waits for CSS) | ❌ |
| 2 | Gặp `<script>` → yêu cầu JS, **dừng** / requests JS, **stops** | `app.css`, `app.js` | Parser | ❌ |
| 3 | Đứng yên; preload scanner thấy `hero.webp` / idle; scanner finds image | `app.css`, `app.js`, `hero.webp` | Parser, render | ❌ |
| 4 | `app.js` về nhưng **chờ CSS** / JS arrives but **waits for CSS** | `app.css`, `hero.webp` | Parser, script | ❌ |
| 5 | CSS về → CSSOM; chạy `app.js` / CSS arrives; JS runs | `hero.webp` | Parser (trong lúc JS chạy / while JS runs) | ❌ |
| 6 | Parse `<body>` → DOM / parses body | `hero.webp` | | ❌ |
| 7 | Style, layout, paint, composite | `hero.webp` | | ✅ lần đầu / first paint |
| 8 | Ảnh về → decode, paint lại vùng ảnh / image arrives, repaint its area | | | ✅ |

```mermaid
sequenceDiagram
    participant P as HTML parser
    participant S as Preload scanner
    participant N as Network
    participant R as Rendering
    P->>N: request app.css
    P->>N: request app.js, parser stops
    S->>N: request hero.webp early
    N-->>P: app.js arrives, waits for CSS
    N-->>R: app.css arrives, CSSOM built
    P->>P: run app.js, then parse body
    R->>R: style, layout, paint, composite
    Note over R: first paint
    N-->>R: hero.webp arrives, repaint image area
```

```html
<head>
  <!-- Critical CSS inlined: first paint doesn't wait for a network request -->
  <style>
    header { height: 64px; background: #111; color: #fff; }
  </style>

  <!-- Full stylesheet: still render-blocking, so keep it small -->
  <link rel="stylesheet" href="/app.css" />

  <!-- Print-only CSS doesn't block rendering on screen -->
  <link rel="stylesheet" href="/print.css" media="print" />

  <!-- Hero image discovered early, fetched with high priority -->
  <link rel="preload" as="image" href="/hero.webp" fetchpriority="high" />

  <!-- App code: download in parallel, run after parsing -->
  <script defer src="/app.js"></script>

  <!-- Independent third party: order doesn't matter -->
  <script async src="https://analytics.example.com/a.js"></script>
</head>
```

:::vi
## 5. Sau lần vẽ đầu: dirty flag, reflow, repaint và composite

Khi JS thay đổi giao diện, trình duyệt **không** chạy lại pipeline ngay. Cơ chế bên dưới là các **cờ "dirty"** (cần tính lại):

1. Bạn ghi `el.style.width = '300px'`. Trình duyệt chỉ cập nhật style của phần tử, đánh dấu nó "cần tính lại style", và đánh dấu "cần layout" lên nó cùng các tổ tiên. Không có layout nào chạy lúc này.
2. Bạn ghi thêm nhiều thay đổi khác trong cùng task: các cờ chỉ được đánh thêm. Vẫn chưa tính gì.
3. Khi task kết thúc và đến **cơ hội render** của event loop (sau `requestAnimationFrame`), trình duyệt chạy style, layout, paint **một lần** cho mọi vùng bị đánh dấu, rồi xoá cờ.

Thiết kế lười này là để gom hàng trăm thay đổi trong một task thành một lần tính. Pipeline được chạy lại **từ bước sớm nhất bị ảnh hưởng**:
- Đổi thuộc tính hình học (`width`, `height`, `top`, `left`, `margin`, `padding`, `font-size`, thêm/bớt phần tử, thay nội dung chữ) → **Style → Layout → Paint → Composite**. Đắt nhất.
- Đổi thuộc tính chỉ ảnh hưởng hình thức (`color`, `background-color`, `box-shadow`, `visibility`) → **Style → Paint → Composite**.
- Đổi `transform` hoặc `opacity` trên phần tử đã có layer riêng → chỉ **Composite**, có thể do compositor thread làm mà không cần main thread.

Để có khoảng 60 khung hình mỗi giây, mỗi khung chỉ có khoảng 16,7ms, và trình duyệt còn cần thời gian cho việc của nó, nên phần JS + style + layout của bạn phải ít hơn nhiều. Bảng sau phần này liệt kê các loại thay đổi và bước bị kích hoạt.
:::
:::en
## 5. After the first paint: dirty flags, reflow, repaint and composite

When JS changes the UI, the browser does **not** re-run the pipeline immediately. The mechanism underneath is **"dirty" flags** (needs recomputing):

1. You write `el.style.width = '300px'`. The browser just updates the element's style, marks it "needs style recalc", and marks "needs layout" on it and its ancestors. No layout runs yet.
2. You make more changes in the same task: more flags get set. Still nothing is computed.
3. When the task ends and the event loop reaches a **rendering opportunity** (after `requestAnimationFrame`), the browser runs style, layout and paint **once** for all marked regions, then clears the flags.

This lazy design batches hundreds of changes in a task into one computation. The pipeline re-runs **from the earliest affected step**:
- Changing geometry (`width`, `height`, `top`, `left`, `margin`, `padding`, `font-size`, adding/removing elements, changing text) → **Style → Layout → Paint → Composite**. The most expensive.
- Changing purely visual properties (`color`, `background-color`, `box-shadow`, `visibility`) → **Style → Paint → Composite**.
- Changing `transform` or `opacity` on an element that already has its own layer → **Composite** only, which the compositor thread can do without the main thread.

At about 60 frames per second each frame has roughly 16.7ms, and the browser needs part of that for its own work, so your JS + style + layout must take much less. The table after this section lists change types and the steps they trigger.
:::

| Thay đổi / Change | Style | Layout | Paint | Composite | Main thread mỗi khung? / Main thread per frame? |
|---|---|---|---|---|---|
| `width`, `top`, `margin`, nội dung chữ / text content | ✅ | ✅ | ✅ | ✅ | Có / Yes |
| `color`, `background`, `box-shadow` | ✅ | ❌ | ✅ | ✅ | Có / Yes |
| `transform`, `opacity` (có layer / layered) | ❌* | ❌ | ❌ | ✅ | Không (animation CSS) / No (CSS animation) |

:::vi
\* Với animation hoặc transition CSS trên `transform`/`opacity`, trình duyệt có thể giao hẳn animation cho compositor. Nếu bạn đổi `transform` bằng JS mỗi khung, main thread vẫn phải chạy JS và tính style, nhưng bỏ được layout và paint.

**Vì sao animation `transform` vẫn mượt khi main thread bận.** Với `transition: transform 300ms`, khi animation bắt đầu, main thread gửi cho compositor mô tả animation (từ giá trị nào đến giá trị nào, trong bao lâu, đường cong gì). Từ đó mỗi khung, compositor tự tính giá trị transform hiện tại và ghép layer, không hỏi main thread. Nếu main thread đang chạy một vòng lặp JS 500ms, animation `transform` vẫn chạy đều, còn animation `left` thì đứng hình vì nó cần layout trên main thread mỗi khung. Đó là lý do quy tắc vàng cho animation: **chỉ animate `transform` và `opacity`**.
:::
:::en
\* For CSS animations or transitions on `transform`/`opacity`, the browser can hand the whole animation to the compositor. If you change `transform` from JS every frame, the main thread still runs your JS and recalculates style, but skips layout and paint.

**Why a `transform` animation stays smooth while the main thread is busy.** With `transition: transform 300ms`, when the animation starts, the main thread sends the compositor a description of it (from which value to which, how long, what easing). From then on, each frame, the compositor computes the current transform value and composites the layers itself, without asking the main thread. If the main thread is stuck in a 500ms JS loop, the `transform` animation keeps running smoothly, while a `left` animation freezes because it needs layout on the main thread every frame. Hence the golden rule for animation: **animate only `transform` and `opacity`**.
:::

```css
/* ❌ Triggers layout on every frame, on the main thread */
.panel-bad { transition: left 300ms; }
.panel-bad.open { left: 0; }

/* ✅ Compositor-only: smooth even if the main thread is busy */
.panel { transform: translateX(-100%); transition: transform 300ms; }
.panel.open { transform: translateX(0); }

/* Hint that this element will animate, so the browser can promote it early.
   Use sparingly: each layer costs memory. */
.panel { will-change: transform; }
```

:::vi
## 6. Layout thrashing (forced synchronous layout)

Cơ chế dirty flag ở phần 5 có một lối thoát: nếu bạn **đọc** một giá trị hình học (`offsetHeight`, `offsetTop`, `getBoundingClientRect()`, `scrollTop`, `clientWidth`, `getComputedStyle` với thuộc tính hình học) trong khi cờ "cần layout" đang bật, trình duyệt không thể trả số cũ (sẽ sai). Nó buộc phải **chạy style và layout ngay lập tức, đồng bộ**, giữa chừng JS của bạn, rồi mới trả về. Đây gọi là **forced synchronous layout**. Sơ đồ dưới mô tả quyết định đó.

Một lần thì không sao. Nhưng nếu việc ghi rồi đọc xen kẽ nằm trong vòng lặp, mỗi lần đọc lại gặp cờ dirty do lần ghi trước, và layout bị tính lại N lần trong một khung hình: **layout thrashing**. Trong tab Performance của DevTools, bạn sẽ thấy các khối "Layout" màu tím lặp đi lặp lại, kèm cảnh báo "Forced reflow".

Cách sửa: **đọc hết trước, ghi sau** (batch reads, then writes). Lần đọc đầu có thể vẫn kích hoạt một layout (nếu có thay đổi trước đó), nhưng các lần đọc sau gặp cờ sạch, và các lần ghi chỉ đánh cờ, chờ một lần layout duy nhất ở khung hình tiếp theo. Nếu code đọc và ghi nằm ở nhiều nơi khác nhau (nhiều component), có thể gom phần ghi vào `requestAnimationFrame`.
:::
:::en
## 6. Layout thrashing (forced synchronous layout)

The dirty-flag mechanism in section 5 has an escape hatch: if you **read** a geometric value (`offsetHeight`, `offsetTop`, `getBoundingClientRect()`, `scrollTop`, `clientWidth`, `getComputedStyle` for geometric properties) while a "needs layout" flag is set, the browser can't return the old number (it would be wrong). It must **run style and layout right now, synchronously**, in the middle of your JS, before returning. That's a **forced synchronous layout**. The diagram below shows that decision.

Once is fine. But if write-then-read interleaving sits inside a loop, every read hits the dirty flag set by the previous write, and layout is recomputed N times in a single frame: **layout thrashing**. In the DevTools Performance panel you'll see purple "Layout" blocks repeated over and over, flagged with a "Forced reflow" warning.

The fix: **read everything first, then write** (batch reads, then writes). The first read may still trigger one layout (if something changed earlier), but subsequent reads find clean flags, and the writes only set flags, waiting for a single layout in the next frame. If reads and writes are spread across different places (several components), you can defer the writes to `requestAnimationFrame`.
:::

```mermaid
flowchart TD
    W["JS writes a style, e.g. width"] --> M["Mark element and ancestors needs layout"]
    M --> NX{"Next operation"}
    NX -- "task ends" --> F["Rendering opportunity: one style plus layout for all dirty nodes"]
    NX -- "JS reads offsetHeight" --> D{"Layout dirty?"}
    D -- "No" --> V["Return cached value, cheap"]
    D -- "Yes" --> FL["Forced synchronous layout now"]
    FL --> V2["Return fresh value"]
    V2 --> NX
```

```js
const items = document.querySelectorAll('.card')

// ❌ Layout thrashing: each read forces layout because of the previous write
items.forEach((el) => {
  const h = el.offsetHeight            // read  -> forces layout (dirty from last write)
  el.style.height = `${h * 2}px`       // write -> marks layout dirty again
})

// ✅ Batch: all reads, then all writes -> one layout at the next frame
const heights = Array.from(items, (el) => el.offsetHeight)
items.forEach((el, i) => {
  el.style.height = `${heights[i] * 2}px`
})
```

:::vi
## 7. Layer, stacking và các công cụ CSS giúp giới hạn phạm vi

Một phần tử có thể được đưa lên layer riêng (layer promotion) khi có `will-change: transform/opacity`, đang chạy animation transform/opacity, là `<video>`, `<canvas>`, hoặc một số trường hợp khác tùy trình duyệt. Layer riêng nghĩa là phần tử có bộ pixel riêng, nên compositor di chuyển nó mà không cần vẽ lại những gì xung quanh. Đổi lại, mỗi layer **tốn bộ nhớ GPU** tỉ lệ với diện tích của nó; promote hàng trăm phần tử có thể làm trang chậm hơn, nhất là trên điện thoại yếu. Một bẫy khác là "layer explosion": phần tử nằm chồng lên trên một layer đã promote đôi khi cũng phải được tách layer để giữ đúng thứ tự vẽ.

CSS hiện đại có vài công cụ giúp trình duyệt bớt việc, bằng cách hứa trước rằng thay đổi không lan ra ngoài:
- `contain: layout paint` (hoặc `contain: strict`): báo cho trình duyệt biết thay đổi bên trong phần tử không ảnh hưởng bên ngoài, nên cờ dirty dừng lại ở ranh giới này thay vì lan lên tổ tiên, và layout/paint giới hạn trong vùng đó.
- `content-visibility: auto`: bỏ qua style, layout, paint cho phần nội dung nằm ngoài màn hình cho đến khi gần cuộn tới. Nên đi kèm `contain-intrinsic-size` để giữ chỗ, tránh thanh cuộn nhảy. Hãy kiểm tra hỗ trợ trình duyệt trước khi dựa vào.

Font cũng nằm trên CRP: font chỉ được tải khi style cho thấy có chữ dùng font đó, tức là khá muộn. Trong lúc chờ, chữ có thể bị ẩn (FOIT). `font-display: swap` cho hiện font dự phòng trước rồi đổi sau, đánh đổi bằng việc chữ có thể "nhảy" (gây layout shift) khi đổi font. `<link rel="preload" as="font" crossorigin>` giúp tải font sớm hơn.
:::
:::en
## 7. Layers, stacking, and CSS tools that limit the scope of work

An element can be promoted to its own layer when it has `will-change: transform/opacity`, is running a transform/opacity animation, is a `<video>` or `<canvas>`, or in some other browser-specific cases. Its own layer means it has its own pixels, so the compositor can move it without repainting what's around it. The trade-off: each layer **costs GPU memory** proportional to its area; promoting hundreds of elements can make the page slower, especially on weak phones. Another trap is "layer explosion": elements painted on top of a promoted layer sometimes need their own layers too, to keep the paint order correct.

Modern CSS has a few tools that save the browser work by promising up front that changes don't leak out:
- `contain: layout paint` (or `contain: strict`): tells the browser that changes inside the element don't affect anything outside, so dirty flags stop at this boundary instead of propagating to ancestors, and layout/paint are scoped to that subtree.
- `content-visibility: auto`: skips style, layout and paint for off-screen content until the user scrolls near it. Pair it with `contain-intrinsic-size` to reserve space so the scrollbar doesn't jump. Check browser support before relying on it.

Fonts are on the CRP too: a font is only fetched once styles show some text uses it, which is fairly late. Meanwhile text may be hidden (FOIT). `font-display: swap` shows a fallback font first and swaps later, at the cost of text possibly shifting (a layout shift) when the font changes. `<link rel="preload" as="font" crossorigin>` fetches fonts earlier.
:::

:::vi
## 8. Debug bằng DevTools

- **Performance panel**: ghi lại một thao tác, xem main thread. Màu vàng là scripting, tím là rendering (style, layout), xanh lá là painting. Tìm "Long task" (vạch đỏ, task dài hơn 50ms) và cảnh báo "Forced reflow"; bấm vào khối Layout để xem dòng JS nào ép nó.
- **Rendering drawer** (More tools → Rendering): bật "Paint flashing" để thấy vùng nào bị vẽ lại, "Layout shift regions" để thấy vùng bị dịch chuyển, "Layer borders" để thấy layer.
- **Layers panel**: xem trang được chia thành bao nhiêu layer, bộ nhớ của từng layer và lý do mỗi layer được tạo.
- **Network + Coverage**: tìm CSS/JS chặn render và tỉ lệ code không dùng tới trong lần tải đầu.

Liên quan đến đo lường (LCP, INP, CLS) và tối ưu tổng thể, xem [Hiệu năng web và Core Web Vitals](#/frontend/middle/web-performance).
:::
:::en
## 8. Debugging with DevTools

- **Performance panel**: record an interaction and inspect the main thread. Yellow is scripting, purple is rendering (style, layout), green is painting. Look for "Long task" markers (red, tasks over 50ms) and "Forced reflow" warnings; click a Layout block to see which line of JS forced it.
- **Rendering drawer** (More tools → Rendering): enable "Paint flashing" to see what gets repainted, "Layout shift regions" to see what moves, "Layer borders" to see layers.
- **Layers panel**: see how many layers the page has, each layer's memory, and why each one was created.
- **Network + Coverage**: find render-blocking CSS/JS and how much of it is unused on first load.

For measurement (LCP, INP, CLS) and overall optimization, see [Web performance and Core Web Vitals](#/frontend/middle/web-performance).
:::

:::vi
## 9. Lỗi hay gặp

- Đặt `<script>` không có `defer` trong `<head>`: trang trắng cho đến khi script (và CSS đứng trước nó) tải và chạy xong.
- Nghĩ rằng `async` và `defer` giống nhau: `async` không giữ thứ tự và có thể chạy giữa lúc parse.
- Animate `width`, `height`, `top`, `left` thay vì `transform`.
- Rải `will-change` hoặc `transform: translateZ(0)` khắp nơi "cho mượt", dẫn đến quá nhiều layer và tốn bộ nhớ.
- Đọc `offsetHeight` / `getBoundingClientRect()` trong vòng lặp có ghi style (layout thrashing).
- Nạp font, ảnh hero, CSS quan trọng bằng JS hoặc chỉ qua `background-image`, khiến preload scanner không phát hiện được.
- Selector quá rộng như `.list *` trên danh sách hàng nghìn phần tử, làm style recalc chậm.
- Nhầm `display: none` (rời khỏi layout tree, không chiếm chỗ) với `visibility: hidden` (vẫn layout, chỉ không vẽ).
:::
:::en
## 9. Common mistakes

- A `<script>` without `defer` in `<head>`: blank page until the script (and the CSS before it) downloads and runs.
- Thinking `async` and `defer` are the same: `async` doesn't preserve order and can run mid-parse.
- Animating `width`, `height`, `top`, `left` instead of `transform`.
- Sprinkling `will-change` or `transform: translateZ(0)` everywhere "for smoothness", creating too many layers and wasting memory.
- Reading `offsetHeight` / `getBoundingClientRect()` inside a loop that also writes styles (layout thrashing).
- Loading fonts, the hero image or critical CSS via JS or only via `background-image`, so the preload scanner can't discover them.
- Overly broad selectors like `.list *` on lists with thousands of elements, slowing style recalc.
- Confusing `display: none` (out of the layout tree, takes no space) with `visibility: hidden` (still laid out, just not painted).
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Mô tả điều gì xảy ra từ khi trình duyệt nhận HTML đến khi hiển thị trang / Describe what happens from receiving HTML to showing the page</summary>

:::vi
Trình duyệt parse HTML tăng dần thành DOM, đồng thời tải và parse CSS thành CSSOM. Style khớp selector từ phải sang trái để tính computed style, rồi dựng layout tree chỉ gồm phần tử chiếm chỗ hiển thị. Layout tính vị trí, kích thước từng box; paint ghi lại danh sách lệnh vẽ; raster biến chúng thành pixel theo tile; cuối cùng compositor thread ghép các layer và đưa lên màn hình. Trong lúc đó, CSS chặn render, script đồng bộ chặn parser, và script còn phải chờ CSS phía trước tải xong; preload scanner đọc trước để tải sớm tài nguyên. Muốn trang hiện nhanh thì giảm CSS chặn render, dùng `defer` cho script và để tài nguyên quan trọng khai báo sẵn trong HTML.
:::
:::en
The browser incrementally parses HTML into the DOM while downloading and parsing CSS into the CSSOM. Style matches selectors right to left to compute styles, then builds the layout tree containing only elements that take visible space. Layout computes each box's position and size; paint records a display list; raster turns it into pixels in tiles; finally the compositor thread stacks the layers and puts them on screen. Along the way, CSS blocks rendering, synchronous scripts block the parser, and scripts also wait for earlier CSS, while the preload scanner reads ahead to fetch resources early. To show the page faster, cut render-blocking CSS, use `defer` for scripts, and declare important resources directly in the HTML.
:::

</details>

<details>
<summary>Q2. Reflow và repaint khác nhau thế nào? Làm sao giảm chúng? / Reflow vs repaint, and how do you reduce them?</summary>

:::vi
Reflow (layout) là tính lại hình học: vị trí, kích thước. Repaint là vẽ lại pixel khi chỉ hình thức thay đổi, như màu nền. Reflow luôn kéo theo repaint, còn repaint thì không cần reflow. Bình thường trình duyệt chỉ đánh cờ dirty và gom mọi thay đổi vào một lần tính trước khung hình kế tiếp. Để giảm: animate bằng `transform`/`opacity` để chỉ cần composite; gom đọc và ghi DOM để tránh forced layout; đổi class một lần thay vì sửa nhiều style lẻ; dùng `contain` hoặc `content-visibility` để giới hạn phạm vi; và đo bằng Performance panel thay vì đoán.
:::
:::en
Reflow (layout) recomputes geometry: positions and sizes. Repaint redraws pixels when only appearance changes, like a background color. A reflow always leads to a repaint, but a repaint doesn't need a reflow. Normally the browser just sets dirty flags and batches all changes into one computation before the next frame. To reduce them: animate with `transform`/`opacity` so only compositing is needed; batch DOM reads and writes to avoid forced layout; toggle one class instead of setting many individual styles; scope work with `contain` or `content-visibility`; and measure in the Performance panel instead of guessing.
:::

</details>

<details>
<summary>Q3. async và defer khác nhau thế nào, khi nào dùng cái nào? / async vs defer, and when to use each?</summary>

:::vi
Cả hai đều tải script song song, không chặn parser. `defer` chạy sau khi parse xong HTML, trước `DOMContentLoaded`, và giữ đúng thứ tự khai báo, nên hợp với code ứng dụng có phụ thuộc lẫn nhau. `async` chạy ngay khi tải xong, có thể chen vào giữa lúc parse, không đảm bảo thứ tự, nên hợp với script độc lập như analytics. Module script (`type="module"`) mặc định đã hành xử như `defer`.
:::
:::en
Both download the script in parallel without blocking the parser. `defer` runs after HTML parsing finishes, before `DOMContentLoaded`, and preserves declaration order, so it fits application code with dependencies. `async` runs as soon as it's downloaded, possibly interrupting parsing, with no order guarantee, so it fits independent scripts like analytics. Module scripts (`type="module"`) are deferred by default.
:::

</details>

<details>
<summary>Q4. Vì sao animation transform vẫn mượt khi main thread đang bận, còn animation left thì không? / Why does a transform animation stay smooth while the main thread is busy, but a left animation doesn't?</summary>

:::vi
Đổi `left` làm thay đổi hình học, nên mỗi khung phải chạy style, layout và paint, tất cả trên main thread. Nếu main thread đang bận với JS, khung hình bị lỡ và animation đứng hình. Với `transform` hay `opacity` trên phần tử có layer riêng, pixel của layer đã có sẵn; khi animation CSS bắt đầu, main thread giao mô tả animation cho compositor thread, và compositor tự tính giá trị mỗi khung rồi ghép layer mà không cần main thread. Vì vậy tôi chỉ animate `transform` và `opacity`, và dùng `will-change` có chọn lọc vì mỗi layer tốn bộ nhớ GPU.
:::
:::en
Changing `left` changes geometry, so each frame needs style, layout and paint, all on the main thread. If the main thread is busy with JS, frames are missed and the animation freezes. With `transform` or `opacity` on an element with its own layer, the layer's pixels already exist; when the CSS animation starts, the main thread hands a description of it to the compositor thread, which computes the value each frame and composites without the main thread. So I only animate `transform` and `opacity`, and use `will-change` selectively since each layer costs GPU memory.
:::

</details>

<details>
<summary>Q5. Một animation sidebar bị giật trên điện thoại. Bạn điều tra thế nào? / A sidebar animation janks on phones. How would you investigate?</summary>

:::vi
Đầu tiên tôi ghi lại bằng Performance panel với CPU throttling để giả lập máy yếu, xem mỗi khung có bị quá 16ms không và thời gian rơi vào scripting, layout hay paint. Bật Paint flashing để xem có vùng lớn bị vẽ lại không. Nếu animation đang dùng `left` hoặc `width` thì đổi sang `transform: translateX()` để chỉ cần composite. Nếu có JS chạy mỗi khung, kiểm tra xem có forced reflow không, và dùng `requestAnimationFrame` thay vì `setTimeout`. Nếu Layers panel cho thấy quá nhiều layer thì bỏ bớt `will-change`. Cuối cùng kiểm tra lại trên thiết bị thật, vì throttling chỉ là giả lập.
:::
:::en
First I'd record with the Performance panel under CPU throttling to simulate a weak device, check whether frames exceed 16ms, and see whether the time goes to scripting, layout or paint. I'd turn on Paint flashing to spot large repaints. If the animation uses `left` or `width`, I'd switch to `transform: translateX()` so it only needs compositing. If JS runs every frame, I'd look for forced reflows and use `requestAnimationFrame` instead of `setTimeout`. If the Layers panel shows too many layers, I'd remove some `will-change`. Finally I'd verify on a real device, since throttling is only a simulation.
:::

</details>

<details>
<summary>Q6. Đoán xem đoạn code sau gây bao nhiêu lần layout / How many layouts does this code cause?</summary>

```js
for (const el of list) {
  el.style.width = el.parentElement.offsetWidth / 2 + 'px'
}
```

:::vi
Mỗi vòng lặp đọc `offsetWidth` ngay sau khi vòng trước đã ghi `style.width` và bật cờ "cần layout", nên mỗi lần đọc đều buộc trình duyệt tính layout đồng bộ: khoảng N lần layout cho N phần tử, thay vì một. Sửa bằng cách đọc tất cả `offsetWidth` vào một mảng trước, rồi mới ghi `width` trong vòng lặp thứ hai, để mọi lần ghi chỉ đánh cờ và chờ một lần layout ở khung hình tiếp theo. Nếu cha giống nhau, chỉ cần đọc một lần.
:::
:::en
Each iteration reads `offsetWidth` right after the previous one wrote `style.width` and set the "needs layout" flag, so every read forces a synchronous layout: roughly N layouts for N elements instead of one. Fix it by reading all the `offsetWidth` values into an array first, then writing `width` in a second loop, so the writes only set flags and wait for one layout in the next frame. If they share a parent, read it once.
:::

</details>

:::vi
## 11. Tóm tắt

- Pipeline: **DOM + CSSOM → style → layout tree và layout → paint (display list) → raster → composite**; phần lớn chạy trên main thread, raster và composite có thể chạy ngoài.
- CSS chặn render; script đồng bộ chặn parser; script còn chờ CSS đứng trước nó; preload scanner tải sớm tài nguyên khai báo trong HTML.
- Dùng `defer` cho code ứng dụng, `async` cho script độc lập; inline CSS quan trọng.
- Thay đổi chỉ đánh cờ dirty và được gom lại; hình học → layout, màu → paint, `transform`/`opacity` → chỉ composite.
- Đọc giá trị hình học khi cờ dirty đang bật gây forced layout; trong vòng lặp là layout thrashing. Đọc hết rồi mới ghi.
- Layer giúp compositor animate độc lập với main thread nhưng tốn bộ nhớ; dùng `will-change` có chọn lọc, `contain` để giới hạn phạm vi.
- Đo bằng Performance panel và Rendering drawer trước khi tối ưu.
:::
:::en
## 11. Summary

- Pipeline: **DOM + CSSOM → style → layout tree and layout → paint (display list) → raster → composite**; most of it runs on the main thread, raster and composite can run off it.
- CSS blocks rendering; sync scripts block the parser; scripts also wait for preceding CSS; the preload scanner fetches resources declared in HTML early.
- Use `defer` for app code, `async` for independent scripts; inline critical CSS.
- Changes only set dirty flags and get batched; geometry → layout, colour → paint, `transform`/`opacity` → composite only.
- Reading geometry while flags are dirty forces layout; in a loop that's layout thrashing. Read everything, then write.
- Layers let the compositor animate independently of the main thread but cost memory; use `will-change` selectively and `contain` to scope work.
- Measure with the Performance panel and Rendering drawer before optimizing.
:::
