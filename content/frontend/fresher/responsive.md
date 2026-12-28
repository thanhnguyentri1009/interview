---
title_vi: Responsive design và media query
title_en: Responsive design and media queries
summary_vi: Một trang web phải chạy tốt từ điện thoại 360px đến màn hình 4K. Bài này giải thích cơ chế bên dưới - layout viewport và CSS pixel, cách trình duyệt đánh giá media query và cascade theo mobile-first ở từng chiều rộng, đơn vị tương đối được tính ra px thế nào, và trình duyệt chọn ảnh từ srcset/sizes từng bước ra sao.
summary_en: A web page has to work from a 360px phone to a 4K monitor. This explains the mechanisms underneath - the layout viewport and CSS pixels, how the browser evaluates media queries and the mobile-first cascade at each width, how relative units resolve to px, and how the browser picks an image from srcset/sizes step by step.
tags: css, responsive, mobile, interview
---

:::vi
## 1. Vấn đề

Người dùng mở trang web trên đủ loại thiết bị: điện thoại dọc, điện thoại ngang, tablet, laptop, màn hình rộng. Nếu bạn thiết kế cố định cho một chiều rộng, ví dụ `width: 1200px`, thì trên điện thoại người dùng phải zoom và kéo ngang để đọc. Với nhiều sản phẩm, phần lớn lượt truy cập đến từ điện thoại, nên đây không phải chuyện phụ.

Hai cách tiếp cận cũ:
- **Trang mobile riêng** (kiểu `m.example.com`): phải duy trì hai phiên bản, nội dung dễ lệch nhau.
- **Thiết kế cố định**: chỉ đẹp trên một kích thước.

**Responsive design** là một bộ code, một URL, nhưng layout **tự thích nghi** với kích thước màn hình. Nó dựa trên ba trụ cột: **layout linh hoạt** (flex, grid, phần trăm), **media query**, và **ảnh/media linh hoạt**.

Để làm responsive cho đúng, bạn cần hiểu trình duyệt đang "đo" cái gì. Media query so sánh với chiều rộng nào? Vì sao một điện thoại có độ phân giải vật lý hơn 1000 pixel lại chỉ rộng vài trăm "px" trong CSS? Khi nhiều media query cùng đúng, rule nào thắng? Trình duyệt chọn file ảnh nào trong `srcset`? Các phần dưới đây trả lời lần lượt từng câu.
:::
:::en
## 1. The problem

Users open your site on every kind of device: phones in portrait and landscape, tablets, laptops, wide monitors. If you design for one fixed width, say `width: 1200px`, phone users must zoom and scroll sideways to read. For many products most traffic comes from phones, so this isn't a side concern.

Two older approaches:
- **A separate mobile site** (like `m.example.com`): two versions to maintain, with content drifting apart.
- **A fixed design**: only looks right at one size.

**Responsive design** is one codebase and one URL, with a layout that **adapts** to the screen size. It rests on three pillars: **flexible layout** (flex, grid, percentages), **media queries**, and **flexible images/media**.

To do responsive design properly, you need to understand what the browser is "measuring". Which width does a media query compare against? Why does a phone with over 1000 physical pixels measure only a few hundred "px" in CSS? When several media queries match, which rule wins? Which file from `srcset` does the browser pick? The sections below answer these one by one.
:::

:::vi
## 2. CSS pixel, device pixel và layout viewport

**CSS pixel và device pixel.** Đơn vị `px` trong CSS **không phải** điểm ảnh vật lý. Nó là một đơn vị trừu tượng được thiết kế sao cho nhìn ở khoảng cách bình thường thì kích thước trông tương đương nhau trên mọi thiết bị. Màn hình mật độ cao dùng nhiều điểm ảnh vật lý để vẽ một CSS pixel. Tỉ lệ đó là `window.devicePixelRatio` (DPR):

`số điểm ảnh vật lý theo chiều ngang = chiều rộng CSS × DPR`

Ví dụ một điện thoại có chiều rộng CSS 390px và DPR 3 thì màn hình thật rộng khoảng 1170 điểm ảnh. Một chữ `font-size: 16px` được vẽ bằng khoảng 48 điểm ảnh vật lý chiều cao, nên trông sắc nét nhưng **cùng kích thước nhìn thấy** như 16px trên laptop DPR 1. Media query, `vw`, `%` đều làm việc với **CSS pixel**. DPR chỉ quan trọng khi chọn ảnh (phần 6). Lưu ý: khi người dùng zoom trên desktop, DPR thay đổi theo (zoom 200% thì một CSS pixel chiếm gấp đôi điểm ảnh), và chiều rộng CSS của viewport giảm tương ứng, nên media query có thể chuyển sang layout hẹp hơn.

**Layout viewport và visual viewport.** Trình duyệt di động có hai khái niệm:
- **Layout viewport**: khung mà trình duyệt dùng để **tính layout**. `width` của `<html>`, phần trăm, `vw`, và media query `width` đều dựa trên khung này.
- **Visual viewport**: phần người dùng **đang thực sự nhìn thấy**. Khi pinch-zoom, visual viewport nhỏ lại (nhìn gần hơn) nhưng layout viewport không đổi, nên layout không bị tính lại.

**Chuyện gì xảy ra khi không có thẻ meta viewport.** Thời điện thoại đầu tiên có trình duyệt "thật", gần như mọi trang web đều thiết kế cho desktop. Để chúng không vỡ, trình duyệt di động đặt layout viewport mặc định **rộng như desktop** (thường khoảng 980px; con số cụ thể tùy trình duyệt), render trang ở chiều rộng đó, rồi **thu nhỏ** toàn bộ cho vừa màn hình. Hậu quả với trang responsive của bạn:
1. Layout được tính với chiều rộng 980px.
2. `@media (min-width: 768px)` **đúng**, nên điện thoại nhận layout desktop 3 cột.
3. Cả trang bị thu nhỏ khoảng 2,5 lần (980 / 390), chữ 16px trông như 6px.

Thẻ `<meta name="viewport" content="width=device-width, initial-scale=1">` sửa điều đó:
- `width=device-width`: đặt layout viewport bằng chiều rộng thiết bị tính theo CSS pixel (390px trong ví dụ).
- `initial-scale=1`: tỉ lệ zoom ban đầu là 1, một CSS pixel của trang bằng một CSS pixel của thiết bị.

Không nên thêm `user-scalable=no` hay `maximum-scale=1` để chặn zoom: người dùng thị lực kém cần zoom, và đây là lỗi accessibility. (Một số trình duyệt di động hiện bỏ qua các giá trị chặn zoom này để bảo vệ người dùng, nhưng đừng dựa vào điều đó.)
:::
:::en
## 2. CSS pixels, device pixels and the layout viewport

**CSS pixels and device pixels.** The CSS `px` unit is **not** a physical pixel. It's an abstract unit designed so that, at a normal viewing distance, sizes look roughly the same on every device. High-density screens use several physical pixels to draw one CSS pixel. That ratio is `window.devicePixelRatio` (DPR):

`physical pixels across = CSS width × DPR`

For example, a phone with a CSS width of 390px and DPR 3 has a real screen about 1170 pixels wide. Text at `font-size: 16px` is drawn about 48 physical pixels tall, so it looks crisp but has **the same visible size** as 16px on a DPR 1 laptop. Media queries, `vw` and `%` all work in **CSS pixels**. DPR matters only when choosing images (section 6). Note: when a desktop user zooms, the DPR changes accordingly (at 200%, one CSS pixel covers twice the physical pixels) and the viewport's CSS width shrinks, so media queries may switch to a narrower layout.

**Layout viewport and visual viewport.** Mobile browsers have two concepts:
- **Layout viewport**: the frame the browser uses to **compute layout**. The width of `<html>`, percentages, `vw`, and the `width` media feature are based on it.
- **Visual viewport**: the part the user **actually sees**. On pinch-zoom, the visual viewport shrinks (you look closer) but the layout viewport stays the same, so layout isn't recomputed.

**What happens without the viewport meta tag.** When phones first got "real" browsers, almost every site was built for desktop. To avoid breaking them, mobile browsers set a default layout viewport **as wide as a desktop** (often around 980px; the exact number depends on the browser), render the page at that width, then **scale it down** to fit the screen. The consequences for your responsive page:
1. Layout is computed at 980px wide.
2. `@media (min-width: 768px)` **matches**, so the phone gets the 3-column desktop layout.
3. The whole page is scaled down about 2.5× (980 / 390), so 16px text looks like 6px.

The tag `<meta name="viewport" content="width=device-width, initial-scale=1">` fixes this:
- `width=device-width`: sets the layout viewport to the device width in CSS pixels (390px in the example).
- `initial-scale=1`: the initial zoom is 1, so one page CSS pixel equals one device CSS pixel.

Don't add `user-scalable=no` or `maximum-scale=1` to block zoom: users with low vision need zoom, and it's an accessibility failure. (Some mobile browsers now ignore these zoom-blocking values to protect users, but don't rely on that.)
:::

```html
<meta name="viewport" content="width=device-width, initial-scale=1" />
```

```mermaid
flowchart TD
    A["Phone, CSS width 390px, DPR 3"] --> B{"viewport meta present?"}
    B -- "No" --> C["Layout viewport about 980px wide"]
    C --> D["min-width 768px query matches"]
    D --> E["Desktop layout, then whole page scaled down about 2.5x"]
    B -- "Yes, width=device-width" --> F["Layout viewport 390px wide"]
    F --> G["min-width 768px query does not match"]
    G --> H["Mobile layout at scale 1, drawn with 3 physical pixels per CSS pixel"]
```

:::vi
## 3. Media query được đánh giá thế nào

Media query cho phép áp dụng CSS **chỉ khi** điều kiện về môi trường đúng. Cú pháp: `@media (điều kiện) { ...rules... }`. Các điều kiện hay dùng:
- `(min-width: 768px)`: viewport rộng **từ** 768px trở lên. `(max-width: 767px)`: rộng **tới** 767px.
- Kết hợp bằng `and`, phân tách nhiều query bằng dấu phẩy (nghĩa là "hoặc"), phủ định bằng `not`.
- `(orientation: landscape)`, `(prefers-color-scheme: dark)`, `(prefers-reduced-motion: reduce)`.
- `(hover: hover)` và `(pointer: coarse)`: thiết bị có chuột hay chủ yếu là cảm ứng.
- `print`: khi in trang.

**Cơ chế đánh giá:**
1. Trình duyệt đọc stylesheet. Rule nằm trong `@media` vẫn được parse, nhưng chỉ **tham gia cascade** khi điều kiện đúng.
2. Điều kiện được so với trạng thái hiện tại: `width` là chiều rộng **layout viewport**, tính bằng CSS pixel. (Chiều rộng này **bao gồm** thanh cuộn dọc, nếu thanh cuộn chiếm chỗ, giống `100vw` nhưng khác `100%` của `<html>`.)
3. Khi trạng thái thay đổi (xoay máy, kéo cửa sổ, zoom, đổi chế độ tối), trình duyệt **đánh giá lại** các query, bật/tắt các rule tương ứng, rồi tính lại style và layout. Bạn không cần viết JavaScript cho việc này. Nếu JavaScript cần biết, dùng `window.matchMedia('(min-width: 768px)')` và lắng nghe sự kiện `change`, thay vì đo `window.innerWidth` trong sự kiện `resize`.
4. **Media query không tăng specificity.** Một rule trong `@media` có cùng specificity với rule ngoài. Khi cả hai cùng khớp và cùng specificity, rule **xuất hiện sau** trong file thắng. Đây là lý do thứ tự viết media query quan trọng.

**Đơn vị trong media query**: `em`/`rem` trong điều kiện media query được tính theo cỡ chữ **mặc định ban đầu** của trình duyệt, không theo `font-size` bạn đặt cho `html`. Một số team dùng breakpoint bằng `em` để layout đổi theo khi người dùng tăng cỡ chữ mặc định.

**Bẫy biên**: chiều rộng viewport có thể là số lẻ (ví dụ 767,5px khi zoom hoặc trên một số thiết bị). Với cặp `max-width: 767px` và `min-width: 768px`, ở 767,5px **không query nào đúng**. Cú pháp range mới tránh được điều này: `@media (width < 768px)` và `@media (width >= 768px)` khớp liền mạch. Cú pháp range được các trình duyệt hiện đại hỗ trợ; với trình duyệt cũ cần kiểm tra trước.
:::
:::en
## 3. How media queries are evaluated

Media queries apply CSS **only when** an environmental condition holds. Syntax: `@media (condition) { ...rules... }`. Common conditions:
- `(min-width: 768px)`: viewport **at least** 768px wide. `(max-width: 767px)`: **up to** 767px.
- Combine with `and`, separate multiple queries with commas (meaning "or"), negate with `not`.
- `(orientation: landscape)`, `(prefers-color-scheme: dark)`, `(prefers-reduced-motion: reduce)`.
- `(hover: hover)` and `(pointer: coarse)`: whether the device has a mouse or is mainly touch.
- `print`: when printing.

**The evaluation mechanism:**
1. The browser reads the stylesheet. Rules inside `@media` are still parsed, but only **take part in the cascade** when the condition holds.
2. The condition is compared to the current state: `width` is the **layout viewport** width in CSS pixels. (This width **includes** the vertical scrollbar if it takes up space, like `100vw` but unlike `100%` of `<html>`.)
3. When the state changes (rotating, resizing, zooming, switching dark mode), the browser **re-evaluates** the queries, toggles the matching rules, then recomputes style and layout. You need no JavaScript for this. If JavaScript needs to know, use `window.matchMedia('(min-width: 768px)')` and listen for its `change` event, rather than measuring `window.innerWidth` on `resize`.
4. **Media queries don't add specificity.** A rule inside `@media` has the same specificity as one outside. When both match with equal specificity, the rule **later** in the file wins. That's why the order of media queries matters.

**Units in media queries**: `em`/`rem` in a media query condition are relative to the browser's **initial default** font size, not the `font-size` you set on `html`. Some teams use `em` breakpoints so the layout shifts when users increase their default font size.

**The boundary trap**: the viewport width can be fractional (e.g. 767.5px when zoomed or on some devices). With `max-width: 767px` and `min-width: 768px`, at 767.5px **neither query matches**. The newer range syntax avoids this: `@media (width < 768px)` and `@media (width >= 768px)` meet seamlessly. Range syntax is supported by modern browsers; check before targeting old ones.
:::

:::vi
## 4. Mobile-first: cascade ở từng chiều rộng

- **Mobile-first**: viết CSS cơ bản cho màn hình nhỏ, rồi dùng `min-width` để **thêm** layout cho màn lớn hơn, các query sắp xếp **tăng dần**.
- **Desktop-first**: viết cho màn lớn, rồi dùng `max-width` để **ghi đè** cho màn nhỏ, các query sắp xếp **giảm dần**.

Vì media query không tăng specificity (phần 3, bước 4), mobile-first hoạt động nhờ **thứ tự trong file**: query lớn hơn viết sau, nên khi nhiều query cùng đúng, query lớn nhất thắng. Xét stylesheet trong khối code bên dưới, đây là những gì xảy ra với `.cards` ở ba chiều rộng:
:::
:::en
## 4. Mobile-first: the cascade at each width

- **Mobile-first**: write base CSS for small screens, then use `min-width` to **add** layout for larger ones, with queries in **ascending** order.
- **Desktop-first**: write for large screens, then use `max-width` to **override** for small ones, with queries in **descending** order.

Since media queries add no specificity (section 3, step 4), mobile-first works through **file order**: larger queries come later, so when several match, the largest wins. Take the stylesheet in the code block below; here's what happens to `.cards` at three widths:
:::

| Viewport | Base (không có query / no query) | `min-width: 768px` | `min-width: 1024px` | `grid-template-columns` thắng / wins | `.sidebar` |
|---|---|---|---|---|---|
| 360px | áp dụng / applies: `1fr` | không khớp / no match | không khớp / no match | `1fr` (1 cột / column) | `none` |
| 800px | áp dụng / applies: `1fr` | khớp / match: `repeat(2, 1fr)` | không khớp / no match | `repeat(2, 1fr)` (viết sau base / later than base) | `none` |
| 1200px | áp dụng / applies: `1fr` | khớp / match: `repeat(2, 1fr)` | khớp / match: `repeat(3, 1fr)` | `repeat(3, 1fr)` (viết sau cùng / latest) | `block` |

```mermaid
flowchart TD
    A["Viewport width W"] --> B["Base rules always apply: 1 column, sidebar hidden"]
    B --> C{"W at least 768px?"}
    C -- "No" --> R1["Result: 1 column"]
    C -- "Yes" --> D["Add 768 block: 2 columns, overrides base because it comes later"]
    D --> E{"W at least 1024px?"}
    E -- "No" --> R2["Result: 2 columns"]
    E -- "Yes" --> F["Add 1024 block: 3 columns and sidebar, comes last so it wins"]
    F --> R3["Result: 3 columns with sidebar"]
```

:::vi
Nếu bạn vô tình đặt khối `1024px` **trước** khối `768px` trong file, ở 1200px cả hai cùng khớp, khối `768px` viết sau nên thắng, và desktop chỉ có 2 cột. Đây là lỗi điển hình khi trộn thứ tự.

Mobile-first thường được khuyên dùng vì:
- Layout mobile thường đơn giản hơn (một cột), nên CSS gốc gọn; màn lớn chỉ việc **thêm vào** thay vì gỡ bỏ.
- Ít phải "undo": desktop-first hay phải viết `float: none`, `width: auto`, `display: block` để hủy style desktop trên mobile.
- Buộc bạn ưu tiên nội dung quan trọng trước. Các framework như Bootstrap hay Tailwind đều theo hướng mobile-first (`md:` trong Tailwind nghĩa là "từ breakpoint md trở lên").

**Chọn breakpoint thế nào?** Đừng chọn theo kích thước của một mẫu điện thoại cụ thể vì thiết bị thay đổi liên tục. Hãy **chọn theo nội dung**: kéo cửa sổ trình duyệt rộng dần, chỗ nào layout bắt đầu xấu (dòng chữ quá dài, thẻ quá rộng, khoảng trắng thừa) thì đặt breakpoint ở đó. Nhiều team dùng bộ mốc quen thuộc khoảng 640, 768, 1024, 1280px cho thống nhất, nhưng đó là quy ước chứ không phải chuẩn.

Nhiều layout còn **không cần** media query: `grid-template-columns: repeat(auto-fill, minmax(240px, 1fr))` tự tính số cột từ chiều rộng container (mỗi cột tối thiểu 240px, chia đều phần dư); `flex-wrap: wrap` cho phần tử tự xuống dòng. Xem bài [Flexbox và Grid](#/frontend/fresher/css-layout).
:::
:::en
If you accidentally put the `1024px` block **before** the `768px` block in the file, at 1200px both match, the `768px` block comes later and wins, and desktop gets only 2 columns. That's the classic mistake when order gets mixed up.

Mobile-first is generally recommended because:
- Mobile layouts are usually simpler (one column), so the base CSS stays lean; larger screens just **add** rather than remove.
- Less "undoing": desktop-first often needs `float: none`, `width: auto`, `display: block` to cancel desktop styles on mobile.
- It forces you to prioritize important content. Frameworks like Bootstrap and Tailwind are mobile-first (`md:` in Tailwind means "from the md breakpoint up").

**How to choose breakpoints?** Don't pick them by a specific phone model's size; devices change constantly. **Choose by content**: widen the browser window gradually, and where the layout starts to look bad (lines too long, cards too wide, wasted space), put a breakpoint there. Many teams use familiar values around 640, 768, 1024, 1280px for consistency, but that's a convention, not a standard.

Many layouts **need no** media query at all: `grid-template-columns: repeat(auto-fill, minmax(240px, 1fr))` computes the column count from the container width (each column at least 240px, sharing the remainder); `flex-wrap: wrap` lets items wrap. See [Flexbox and Grid](#/frontend/fresher/css-layout).
:::

```css
/* Mobile-first: base styles are for small screens */
.cards {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
  padding: 16px;
}

.sidebar {
  display: none; /* hidden on phones */
}

/* Tablets and up — must come AFTER the base rules */
@media (min-width: 768px) {
  .cards {
    grid-template-columns: repeat(2, 1fr);
  }
}

/* Desktops and up — must come AFTER the 768px block */
@media (min-width: 1024px) {
  .layout {
    display: grid;
    grid-template-columns: 260px 1fr;
  }
  .sidebar {
    display: block;
  }
  .cards {
    grid-template-columns: repeat(3, 1fr);
  }
}

/* Respect user preferences */
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}
```

:::vi
## 5. Đơn vị tương đối được tính ra px thế nào

Cuối cùng trình duyệt luôn quy mọi độ dài về px (gọi là **computed/used value**) để vẽ. Khác nhau ở chỗ mỗi đơn vị **tham chiếu tới cái gì**:
- `%`: phần trăm so với một kích thước của **phần tử cha / containing block**. Với `width`, `padding`, `margin` là chiều rộng của containing block (kể cả `padding-top` theo phần trăm cũng tính theo **chiều rộng**).
- `em`: nhân với `font-size` **của chính phần tử**. Riêng khi dùng cho chính thuộc tính `font-size` thì nhân với `font-size` của **cha**. Vì vậy lồng nhau sẽ **cộng dồn**.
- `rem`: nhân với `font-size` của phần tử gốc `<html>` (mặc định trình duyệt thường là 16px, nhưng người dùng có thể đổi). Không cộng dồn.
- `vw` / `vh`: 1% chiều rộng / chiều cao viewport.
- `dvh`, `svh`, `lvh`: trên trình duyệt di động, thanh địa chỉ co lại khi cuộn, nên chiều cao nhìn thấy thay đổi. `svh` = chiều cao khi thanh công cụ **hiện đầy đủ** (nhỏ nhất), `lvh` = khi thanh công cụ **thu lại** (lớn nhất), `dvh` = chiều cao **hiện tại**, thay đổi theo. `100vh` trên nhiều trình duyệt di động tương ứng với chiều cao lớn, nên phần đáy của khối `height: 100vh` bị thanh địa chỉ che.
- `ch`: chiều rộng ký tự "0" của font hiện tại; `max-width: 65ch` giữ dòng chữ dễ đọc.

Ví dụ cộng dồn của `em` với cỡ chữ gốc 16px, mỗi cấp `.nested` đặt `font-size: 1.2em`:
:::
:::en
## 5. How relative units resolve to px

Ultimately the browser converts every length to px (the **computed/used value**) to paint. The difference is what each unit **refers to**:
- `%`: a percentage of a size of the **parent / containing block**. For `width`, `padding` and `margin` it's the containing block's width (even a percentage `padding-top` uses the **width**).
- `em`: multiplied by the element's **own** `font-size`. When used on the `font-size` property itself, it's multiplied by the **parent's** `font-size`. So nesting **compounds**.
- `rem`: multiplied by the root `<html>` element's `font-size` (often 16px by default, but users can change it). No compounding.
- `vw` / `vh`: 1% of the viewport width / height.
- `dvh`, `svh`, `lvh`: in mobile browsers the address bar collapses as you scroll, so the visible height changes. `svh` = height with toolbars **fully shown** (smallest), `lvh` = with toolbars **retracted** (largest), `dvh` = the **current** height, changing dynamically. `100vh` in many mobile browsers corresponds to the large height, so the bottom of a `height: 100vh` block hides behind the address bar.
- `ch`: width of the "0" glyph in the current font; `max-width: 65ch` keeps lines readable.

An `em` compounding example with a 16px root size, each `.nested` level setting `font-size: 1.2em`:
:::

| Cấp / Level | `font-size: 1.2em` tính từ / resolves from | Kết quả / Result | Nếu dùng / If using `1.2rem` |
|---|---|---|---|
| `html` | mặc định / default | 16px | 16px |
| `.nested` cấp 1 / level 1 | 1,2 × 16 | 19,2px | 19,2px |
| `.nested` cấp 2 / level 2 | 1,2 × 19,2 | 23,04px | 19,2px |
| `.nested` cấp 3 / level 3 | 1,2 × 23,04 | 27,648px | 19,2px |

:::vi
**Vì sao `rem` cho font-size?** Người dùng có thể tăng cỡ chữ mặc định trong cài đặt trình duyệt, ví dụ từ 16px lên 20px. Khi đó `1rem` thành 20px, và mọi cỡ chữ, khoảng cách viết bằng `rem` **co giãn theo tỉ lệ**. Đặt cứng `html { font-size: 16px }` hoặc dùng `px` cho cỡ chữ thì lựa chọn của người dùng bị bỏ qua. (Zoom trình duyệt thì khác: nó phóng to mọi thứ kể cả `px`.)

**`clamp()`, `min()`, `max()`** cho giá trị co giãn trong một khoảng, không cần media query. `clamp(MIN, PREFERRED, MAX)` tương đương `max(MIN, min(PREFERRED, MAX))`: tính giá trị ưu tiên, rồi kẹp vào khoảng. Với `font-size: clamp(1.75rem, 1rem + 3vw, 3rem)` (gốc 16px, tức 28px tới 48px):
:::
:::en
**Why `rem` for font sizes?** Users can increase the default font size in browser settings, say from 16px to 20px. Then `1rem` becomes 20px and every font size and spacing in `rem` **scales proportionally**. Hard-coding `html { font-size: 16px }` or using `px` for font sizes ignores the user's choice. (Browser zoom is different: it enlarges everything, `px` included.)

**`clamp()`, `min()`, `max()`** give values that scale within a range, with no media query. `clamp(MIN, PREFERRED, MAX)` equals `max(MIN, min(PREFERRED, MAX))`: compute the preferred value, then clamp it into the range. With `font-size: clamp(1.75rem, 1rem + 3vw, 3rem)` (16px root, i.e. 28px to 48px):
:::

| Viewport | `1rem + 3vw` | So với khoảng / Against range [28px, 48px] | Cỡ chữ / Font size |
|---|---|---|---|
| 360px | 16 + 10,8 = 26,8px | dưới MIN / below MIN | **28px** |
| 768px | 16 + 23,04 = 39,04px | trong khoảng / within | **39,04px** |
| 1440px | 16 + 43,2 = 59,2px | trên MAX / above MAX | **48px** |

:::vi
Phần `1rem +` trong giá trị ưu tiên rất quan trọng: nếu chỉ dùng `3vw`, chữ sẽ **không to lên** khi người dùng tăng cỡ chữ mặc định (vì `vw` không phụ thuộc cỡ chữ), gây vấn đề accessibility. Tương tự, `width: min(100% - 32px, 1200px)` nghĩa là: trên màn nhỏ rộng gần hết container (chừa 16px mỗi bên), trên màn lớn tối đa 1200px.
:::
:::en
The `1rem +` part of the preferred value matters: with `3vw` alone, text **won't grow** when users increase their default font size (since `vw` doesn't depend on font size), an accessibility problem. Likewise `width: min(100% - 32px, 1200px)` means: nearly the full container on small screens (16px gutters each side), at most 1200px on large ones.
:::

```css
.container {
  width: min(100% - 32px, 1200px); /* 16px side gutters, capped at 1200px */
  margin-inline: auto;
}

h1 {
  font-size: clamp(1.75rem, 1rem + 3vw, 3rem); /* 28px … 48px at a 16px root */
}

article p {
  max-width: 65ch; /* comfortable line length */
  line-height: 1.6;
}

.hero {
  min-height: 100dvh; /* current visible height on mobile, not hidden behind the URL bar */
}
```

:::vi
## 6. Ảnh responsive: trình duyệt chọn file từ srcset thế nào

**Ảnh không tràn khung**: quy tắc cơ bản là `img { max-width: 100%; height: auto; }`. Ảnh co lại theo container nhưng không phóng to quá kích thước gốc; `height: auto` giữ đúng tỉ lệ.

**Không bắt điện thoại tải ảnh 4K.** `srcset` với mô tả `w` liệt kê các file và **chiều rộng thật** (điểm ảnh) của từng file; `sizes` báo trước ảnh sẽ **hiển thị rộng bao nhiêu CSS pixel**. Trình duyệt cần `sizes` vì nó chọn ảnh **rất sớm**, ngay khi parser gặp thẻ `<img>`, trước khi CSS được tải và layout được tính, nên nó chưa biết ảnh sẽ rộng bao nhiêu.

Các bước chọn ảnh, với `srcset="product-400.jpg 400w, product-800.jpg 800w, product-1600.jpg 1600w"` và `sizes="(min-width: 1024px) 33vw, 100vw"`:
1. **Đánh giá `sizes`** từ trái sang phải, lấy độ rộng của điều kiện **đầu tiên đúng**; mục cuối không có điều kiện là mặc định. Kết quả là **slot width** tính bằng CSS pixel.
2. **Tính mật độ** của từng file: `chiều rộng file ÷ slot width`. Mỗi file trở thành một ứng viên "nx".
3. **So với DPR** của màn hình và chọn ứng viên phù hợp, thường là file nhỏ nhất có mật độ **không thấp hơn** DPR. Chuẩn HTML để quyền quyết định cuối cho trình duyệt: nó có thể chọn file nhỏ hơn khi mạng chậm hoặc chế độ tiết kiệm dữ liệu, hoặc dùng lại file lớn hơn đã có trong cache.
4. Tải file đã chọn. Kích thước hiển thị thực tế vẫn do CSS quyết định; nếu `sizes` sai, ảnh vẫn hiển thị đúng kích thước nhưng file tải về có thể quá lớn hoặc quá mờ.
:::
:::en
## 6. Responsive images: how the browser picks a file from srcset

**Images that don't overflow**: the basic rule is `img { max-width: 100%; height: auto; }`. Images shrink with their container but never upscale past their natural size; `height: auto` keeps the aspect ratio.

**Don't make phones download 4K images.** `srcset` with `w` descriptors lists files and each file's **real width** in pixels; `sizes` tells the browser in advance how many **CSS pixels wide the image will display**. The browser needs `sizes` because it picks the image **very early**, as soon as the parser meets the `<img>` tag, before CSS loads and layout runs, so it doesn't yet know how wide the image will be.

The selection steps, with `srcset="product-400.jpg 400w, product-800.jpg 800w, product-1600.jpg 1600w"` and `sizes="(min-width: 1024px) 33vw, 100vw"`:
1. **Evaluate `sizes`** left to right and take the width of the **first matching** condition; the last entry without a condition is the default. The result is the **slot width** in CSS pixels.
2. **Compute each file's density**: `file width ÷ slot width`. Each file becomes an "nx" candidate.
3. **Compare with the screen's DPR** and pick a suitable candidate, typically the smallest whose density is **not below** the DPR. The HTML spec leaves the final choice to the browser: it may pick a smaller file on slow networks or data-saver mode, or reuse a larger file already in the cache.
4. Download the chosen file. The displayed size is still decided by CSS; if `sizes` is wrong, the image still displays at the right size but the downloaded file may be too large or too blurry.
:::

| Thiết bị / Device | Slot width (bước 1 / step 1) | Mật độ / Density 400w · 800w · 1600w | DPR | File thường được chọn / Typical pick |
|---|---|---|---|---|
| Điện thoại / Phone 390px | 100vw = 390px | 1,03x · 2,05x · 4,1x | 3 | `product-1600.jpg` (file duy nhất ≥ 3x / the only one ≥ 3x) |
| Điện thoại / Phone 390px | 390px | 1,03x · 2,05x · 4,1x | 2 | `product-800.jpg` |
| Laptop 1440px | 33vw ≈ 475px | 0,84x · 1,68x · 3,37x | 1 | `product-800.jpg` (400w chỉ 0,84x, hơi mờ / only 0.84x, slightly blurry) |
| Laptop 1440px | ≈ 475px | 0,84x · 1,68x · 3,37x | 2 | `product-1600.jpg` |

```mermaid
flowchart TD
    A["Parser meets img with srcset and sizes"] --> B["Evaluate sizes, first matching condition wins"]
    B --> C["Slot width in CSS px, e.g. 390"]
    C --> D["Density per file = file width / slot width"]
    D --> E["Read devicePixelRatio, e.g. 3"]
    E --> F["Pick smallest candidate with density at least DPR"]
    F --> G{"Browser override? Slow network, data saver, larger file cached"}
    G -- "No" --> H["Download the picked file"]
    G -- "Yes" --> I["Use another candidate"]
    H --> J["CSS layout decides the displayed size"]
    I --> J
```

:::vi
Một điểm đáng chú ý từ bảng: điện thoại DPR 3 tải file 1600w, lớn hơn file laptop DPR 1 tải. Điều đó đúng: điện thoại có màn hình vật lý rộng 1170 điểm ảnh, cần nhiều điểm ảnh hơn để ảnh nét. Nếu muốn tiết kiệm dữ liệu, có thể bỏ bớt các file quá lớn; nhiều người không phân biệt được 2x và 3x trên ảnh chụp.

Có hai kiểu mô tả trong `srcset`:
- **`w`** (kèm `sizes`): cho ảnh mà kích thước hiển thị thay đổi theo layout, như ảnh rộng toàn màn hình hay ảnh trong grid. Đây là kiểu phổ biến nhất.
- **`x`** (`srcset="logo.png 1x, logo@2x.png 2x"`): cho ảnh có **kích thước cố định** (logo, avatar 48px), chỉ khác nhau về mật độ. Trình duyệt chọn theo DPR, không cần `sizes`.

**Art direction với `<picture>`**: `srcset` chỉ đổi **độ phân giải** của cùng một ảnh, và trình duyệt được quyền chọn. Khi bạn muốn ảnh **khác hẳn** (ảnh crop dọc trên mobile thay vì ảnh ngang), dùng `<picture>` với nhiều `<source media="...">`. Trình duyệt duyệt các `<source>` **theo thứ tự**, lấy cái **đầu tiên** có `media` đúng và `type` được hỗ trợ; không có cái nào thì dùng `<img>` bên trong. Ở đây điều kiện `media` là **bắt buộc**, trình duyệt không được tự ý bỏ qua. `<img>` bên trong luôn cần có: nó là phần tử thực sự hiển thị, mang `alt`, `width`, `height`, còn `<source>` chỉ thay đổi file nó tải. Cũng dùng `<picture>` để cung cấp định dạng hiện đại như AVIF/WebP với fallback JPEG.

**Giữ chỗ cho ảnh**: đặt thuộc tính `width` và `height` (hoặc CSS `aspect-ratio`). Trình duyệt hiện đại dùng tỉ lệ này để giữ đúng khoảng trống trước khi ảnh tải xong (kết hợp với `height: auto` trong CSS), tránh layout bị nhảy (layout shift). `loading="lazy"` hoãn tải ảnh nằm xa dưới màn hình; không dùng nó cho ảnh lớn ở màn hình đầu tiên. Chi tiết về hiệu năng xem bài [Hiệu năng web](#/frontend/middle/web-performance).
:::
:::en
A notable point from the table: the DPR 3 phone downloads the 1600w file, bigger than the DPR 1 laptop's. That's correct: the phone's physical screen is 1170 pixels wide and needs more pixels for a crisp image. To save data you can drop the very largest files; many people can't tell 2x from 3x on photos.

There are two descriptor types in `srcset`:
- **`w`** (with `sizes`): for images whose displayed size changes with the layout, like full-width images or images in a grid. This is the most common.
- **`x`** (`srcset="logo.png 1x, logo@2x.png 2x"`): for images with a **fixed size** (logos, a 48px avatar) that differ only in density. The browser picks by DPR, no `sizes` needed.

**Art direction with `<picture>`**: `srcset` only changes the **resolution** of the same image, and the browser gets to choose. When you want a **different** image (a portrait crop on mobile instead of a landscape one), use `<picture>` with several `<source media="...">`. The browser goes through the `<source>` elements **in order** and takes the **first** whose `media` matches and whose `type` is supported; if none does, it uses the inner `<img>`. Here the `media` condition is **binding**; the browser may not ignore it. The inner `<img>` is always required: it's the element actually displayed, carrying `alt`, `width` and `height`, while `<source>` only changes which file it loads. `<picture>` is also used to offer modern formats like AVIF/WebP with a JPEG fallback.

**Reserve space for images**: set the `width` and `height` attributes (or CSS `aspect-ratio`). Modern browsers use that ratio to reserve the right space before the image loads (together with `height: auto` in CSS), avoiding layout shift. `loading="lazy"` defers images far below the fold; don't use it on large images in the first screen. For performance details see [Web performance](#/frontend/middle/web-performance).
:::

```html
<!-- Same image, different resolutions: the browser chooses -->
<img
  src="/img/product-800.jpg"
  srcset="/img/product-400.jpg 400w, /img/product-800.jpg 800w, /img/product-1600.jpg 1600w"
  sizes="(min-width: 1024px) 33vw, 100vw"
  width="800"
  height="600"
  loading="lazy"
  alt="Leather backpack, front view"
/>

<!-- Fixed-size image: x descriptors, no sizes -->
<img src="/img/logo.png" srcset="/img/logo.png 1x, /img/logo@2x.png 2x" width="120" height="40" alt="Shop logo" />

<!-- Different crops per screen + modern format with fallback: the first matching source wins -->
<picture>
  <source media="(min-width: 768px)" srcset="/img/hero-wide.avif" type="image/avif" />
  <source media="(min-width: 768px)" srcset="/img/hero-wide.jpg" />
  <img src="/img/hero-tall.jpg" alt="Team working in the office" width="600" height="800" />
</picture>
```

:::vi
## 7. Container query, kiểm thử và lỗi hay gặp

**Container query**: media query nhìn vào **viewport**, nhưng một component như thẻ sản phẩm có thể nằm trong sidebar hẹp 300px trên màn hình rộng 1440px. Media query nói "màn hình rộng", nên thẻ dùng layout ngang và bị vỡ. Container query giải quyết bằng cách cho component hỏi **kích thước container chứa nó**:
1. Đánh dấu phần tử cha là container: `container-type: inline-size` (theo dõi chiều rộng).
2. Viết `@container (min-width: 400px) { ... }` cho component bên trong.
3. Trình duyệt đánh giá điều kiện theo chiều rộng của **container gần nhất** chứ không theo viewport. Cùng một component đặt ở sidebar và ở nội dung chính sẽ tự chọn layout khác nhau.

Container query được các trình duyệt hiện đại hỗ trợ từ khoảng năm 2023; nếu cần hỗ trợ trình duyệt cũ hơn thì phải kiểm tra trước. Ở mức fresher, hiểu khái niệm và khi nào nên dùng là đủ.

**Kiểm thử:** dùng Device Mode trong [DevTools](#/frontend/fresher/devtools) để giả lập kích thước và DPR (giả lập này đặt cả layout viewport lẫn DPR, nên kiểm tra được việc chọn ảnh từ `srcset` trong tab Network). Nhưng vẫn nên thử trên điện thoại thật: cảm ứng, bàn phím ảo che input, thanh địa chỉ co giãn là những thứ giả lập không tái hiện hết.

**Vùng chạm và hover**: trên cảm ứng, nút và link cần đủ lớn và có khoảng cách, không chỉ to bằng dòng chữ. `:hover` không tồn tại thật trên màn cảm ứng (một số trình duyệt mô phỏng hover khi chạm, gây hành vi lạ), nên đừng giấu thông tin quan trọng sau hover. Bọc hiệu ứng hover trong `@media (hover: hover)` để chỉ áp dụng cho thiết bị có chuột.

**Lỗi hay gặp:**
- Quên thẻ `meta viewport`, điện thoại nhận layout desktop thu nhỏ.
- Đặt `width` cố định bằng px cho container, ảnh, bảng, gây thanh cuộn ngang. Mẹo tìm: thêm tạm `* { outline: 1px solid red }` để thấy phần tử nào tràn.
- Breakpoint theo tên thiết bị ("iPhone") thay vì theo nội dung.
- Sắp xếp media query sai thứ tự trong mobile-first, query nhỏ viết sau đè query lớn.
- Viết lẫn lộn `min-width` và `max-width`; ở biên số lẻ như 767,5px có thể không query nào đúng.
- `sizes` không khớp với CSS (hoặc bỏ `sizes`, khi đó mặc định là `100vw`), khiến ảnh nhỏ trong grid vẫn tải file cỡ toàn màn hình.
- Ẩn nội dung quan trọng trên mobile bằng `display: none` thay vì sắp xếp lại.
- Dùng `100vh` cho màn hình full trên mobile rồi bị thanh địa chỉ che mất phần đáy.
- Chặn zoom bằng `user-scalable=no`; đặt cỡ chữ bằng `px` hoặc chỉ bằng `vw`.
:::
:::en
## 7. Container queries, testing and common mistakes

**Container queries**: media queries look at the **viewport**, but a component like a product card might sit in a 300px sidebar on a 1440px screen. The media query says "wide screen", so the card uses its horizontal layout and breaks. Container queries solve this by letting the component ask about **the size of its containing container**:
1. Mark the parent as a container: `container-type: inline-size` (tracks its width).
2. Write `@container (min-width: 400px) { ... }` for the component inside.
3. The browser evaluates the condition against the **nearest container's** width, not the viewport. The same component in the sidebar and in the main content chooses different layouts on its own.

Container queries are supported in modern browsers since around 2023; check before targeting older ones. At fresher level, understanding the concept and when to use it is enough.

**Testing:** use Device Mode in [DevTools](#/frontend/fresher/devtools) to emulate sizes and DPR (it sets both the layout viewport and DPR, so you can verify `srcset` choices in the Network tab). But still test on real phones: touch, the on-screen keyboard covering inputs, and the collapsing address bar aren't fully reproduced by emulation.

**Tap targets and hover**: on touch screens, buttons and links need to be large enough and spaced, not just as big as a line of text. `:hover` doesn't really exist on touch screens (some browsers emulate hover on tap, causing odd behaviour), so don't hide important information behind hover. Wrap hover effects in `@media (hover: hover)` so they apply only to devices with a mouse.

**Common mistakes:**
- Forgetting the viewport meta tag, so phones get a scaled-down desktop layout.
- Fixed px widths on containers, images or tables, causing horizontal scrolling. Tip: temporarily add `* { outline: 1px solid red }` to see what overflows.
- Breakpoints by device name ("iPhone") instead of content.
- Media queries in the wrong order in mobile-first, so a smaller query written later overrides a larger one.
- Mixing `min-width` and `max-width`; at fractional boundaries like 767.5px no query may match.
- `sizes` not matching the CSS (or omitting `sizes`, which defaults to `100vw`), so small grid images still download full-screen files.
- Hiding important content on mobile with `display: none` instead of rearranging it.
- Using `100vh` for full-screen sections on mobile and losing the bottom behind the address bar.
- Blocking zoom with `user-scalable=no`; sizing text in `px` or in `vw` alone.
:::

```css
/* Container query: the card adapts to its container, not the viewport */
.card-list {
  container-type: inline-size;
}

.card {
  display: grid;
  gap: 12px;
}

@container (min-width: 400px) {
  .card {
    grid-template-columns: 120px 1fr; /* image beside text only when the container is wide */
  }
}

/* Hover effects only for devices that can really hover */
@media (hover: hover) {
  .card:hover {
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
  }
}
```

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. Responsive design là gì? Bạn làm một trang responsive thế nào? / What is responsive design and how do you build a responsive page?</summary>

:::vi
Responsive design là dùng một bộ code nhưng layout tự thích nghi với mọi kích thước màn hình. Tôi làm theo các bước: thêm thẻ `meta viewport` để layout viewport bằng chiều rộng thiết bị; viết CSS theo hướng mobile-first; dùng Flexbox, Grid (`auto-fill` với `minmax`) và đơn vị tương đối thay vì width cố định; thêm media query `min-width` theo thứ tự tăng dần ở những breakpoint mà nội dung bắt đầu xấu; ảnh thì `max-width: 100%`, dùng `srcset`/`sizes` và đặt `width`/`height`. Cuối cùng test bằng Device Mode và trên điện thoại thật.
:::
:::en
Responsive design means one codebase with a layout that adapts to any screen size. My steps: add the viewport meta tag so the layout viewport equals the device width; write mobile-first CSS; use Flexbox, Grid (`auto-fill` with `minmax`) and relative units instead of fixed widths; add `min-width` media queries in ascending order at breakpoints where the content starts to look bad; for images, `max-width: 100%`, `srcset`/`sizes`, and `width`/`height`. Finally, test with Device Mode and on real phones.
:::

</details>

<details>
<summary>Q2. Vì sao cần thẻ meta viewport? Không có nó thì chuyện gì xảy ra? / Why do you need the viewport meta tag, and what happens without it?</summary>

:::vi
Không có thẻ này, trình duyệt di động giả định trang làm cho desktop: nó đặt layout viewport rộng cỡ desktop, thường khoảng 980px, tính layout ở chiều rộng đó rồi thu nhỏ cả trang cho vừa màn hình. Vì layout viewport rộng 980px nên media query `min-width: 768px` đúng, điện thoại nhận layout desktop, và chữ bé tí vì bị thu nhỏ. `width=device-width` đặt layout viewport bằng chiều rộng thiết bị tính theo CSS pixel, `initial-scale=1` giữ tỉ lệ 1. Tôi tránh `user-scalable=no` vì chặn zoom là lỗi accessibility.
:::
:::en
Without it, mobile browsers assume the page was built for desktop: they set a desktop-sized layout viewport, often around 980px, compute layout at that width, then scale the whole page down to fit. Because the layout viewport is 980px, `min-width: 768px` matches, the phone gets the desktop layout, and text is tiny from the scaling. `width=device-width` sets the layout viewport to the device width in CSS pixels, and `initial-scale=1` keeps the scale at 1. I avoid `user-scalable=no` because blocking zoom is an accessibility failure.
:::

</details>

<details>
<summary>Q3. Mobile-first là gì? Vì sao thứ tự các media query lại quan trọng? / What is mobile-first, and why does the order of media queries matter?</summary>

:::vi
Mobile-first là viết CSS cơ bản cho màn hình nhỏ trước, rồi dùng `min-width` để bổ sung cho màn lớn. Media query không làm tăng specificity, nên khi nhiều query cùng đúng, rule nào viết sau trong file sẽ thắng. Ở 1200px cả khối 768px và khối 1024px đều đúng; vì khối 1024px viết sau nên nó thắng và ra 3 cột. Nếu đảo thứ tự, khối 768px thắng và desktop chỉ có 2 cột. Lợi ích của mobile-first: CSS gốc gọn vì layout mobile đơn giản, màn lớn chỉ thêm chứ ít phải undo, và buộc mình ưu tiên nội dung quan trọng.
:::
:::en
Mobile-first means writing base CSS for small screens first, then using `min-width` to add for larger ones. Media queries don't add specificity, so when several match, the rule later in the file wins. At 1200px both the 768px and 1024px blocks match; the 1024px block comes later, so it wins and gives 3 columns. Swap the order and the 768px block wins, leaving desktop with 2 columns. Benefits of mobile-first: lean base CSS since mobile layouts are simple, larger screens only add with little undoing, and it forces you to prioritize important content.
:::

</details>

<details>
<summary>Q4. em, rem, px, vw khác nhau thế nào? / How do em, rem, px and vw differ?</summary>

:::vi
`px` là giá trị cố định theo CSS pixel, không phải điểm ảnh vật lý. `em` nhân với font-size của chính phần tử (hoặc của cha khi dùng cho font-size), nên lồng nhau sẽ cộng dồn: ba cấp `1.2em` từ 16px ra khoảng 27,6px. `rem` nhân với font-size của thẻ `html`, không cộng dồn, nên tôi dùng cho cỡ chữ và khoảng cách để trang co giãn khi người dùng tăng cỡ chữ mặc định. `vw` là 1% chiều rộng viewport, hợp cho tiêu đề lớn co giãn theo màn hình, thường kết hợp `clamp()` kiểu `clamp(1.75rem, 1rem + 3vw, 3rem)` để có giới hạn và vẫn tôn trọng cỡ chữ người dùng.
:::
:::en
`px` is a fixed value in CSS pixels, not physical pixels. `em` multiplies the element's own font size (or the parent's when used on font-size), so nesting compounds: three levels of `1.2em` from 16px give about 27.6px. `rem` multiplies the `html` font size with no compounding, so I use it for font sizes and spacing so the page scales when users raise their default font size. `vw` is 1% of the viewport width, good for large headings that scale with the screen, usually with `clamp()` like `clamp(1.75rem, 1rem + 3vw, 3rem)` for limits that still respect the user's font size.
:::

</details>

<details>
<summary>Q5. Trình duyệt chọn ảnh từ srcset và sizes thế nào? / How does the browser choose an image from srcset and sizes?</summary>

:::vi
Trình duyệt chọn ảnh rất sớm, trước khi có CSS và layout, nên cần `sizes` để biết ảnh sẽ rộng bao nhiêu. Nó đánh giá `sizes` từ trái sang, lấy độ rộng của điều kiện đầu tiên đúng, ví dụ `100vw` trên điện thoại 390px là slot 390px. Sau đó chia chiều rộng từng file trong `srcset` cho slot để ra mật độ: 400w là khoảng 1x, 800w khoảng 2x, 1600w khoảng 4x. Rồi so với devicePixelRatio, thường lấy file nhỏ nhất có mật độ không thấp hơn DPR: DPR 2 thì chọn 800w. Quyết định cuối thuộc về trình duyệt, nó có thể chọn file nhỏ hơn khi mạng chậm hoặc dùng file lớn có sẵn trong cache. Còn muốn ảnh crop khác nhau thì dùng `<picture>` với `<source media>`, vì ở đó điều kiện là bắt buộc.
:::
:::en
The browser picks images very early, before CSS and layout exist, so it needs `sizes` to know how wide the image will be. It evaluates `sizes` left to right and takes the width of the first matching condition, e.g. `100vw` on a 390px phone gives a 390px slot. It then divides each `srcset` file's width by the slot to get densities: 400w is about 1x, 800w about 2x, 1600w about 4x. Then it compares with devicePixelRatio, typically taking the smallest file whose density isn't below the DPR: at DPR 2 it picks 800w. The final decision is the browser's; it may pick a smaller file on a slow network or reuse a larger cached one. For different crops I use `<picture>` with `<source media>`, because there the conditions are binding.
:::

</details>

<details>
<summary>Q6. Media query và container query khác nhau thế nào? / How do media queries and container queries differ?</summary>

:::vi
Media query đánh giá điều kiện theo viewport và các đặc điểm của thiết bị như chế độ tối hay loại con trỏ. Container query đánh giá theo kích thước của container gần nhất được đánh dấu bằng `container-type`. Khác biệt quan trọng là với component tái sử dụng: một thẻ sản phẩm nằm trong sidebar hẹp trên màn hình rộng sẽ nhận layout "màn rộng" nếu dùng media query, nhưng với container query nó tự chọn layout hẹp vì container của nó hẹp. Tôi dùng media query cho layout tổng của trang và các tùy chọn người dùng, container query cho component có thể đặt ở nhiều nơi, sau khi kiểm tra trình duyệt mục tiêu có hỗ trợ.
:::
:::en
Media queries evaluate conditions against the viewport and device features like dark mode or pointer type. Container queries evaluate against the size of the nearest container marked with `container-type`. The key difference is for reusable components: a product card in a narrow sidebar on a wide screen gets the "wide screen" layout with a media query, but with a container query it chooses the narrow layout because its container is narrow. I use media queries for the overall page layout and user preferences, and container queries for components placed in many contexts, after checking target browser support.
:::

</details>

:::vi
## 9. Tóm tắt

- `px` trong CSS là CSS pixel; điểm ảnh vật lý = chiều rộng CSS × DPR. Media query, `vw`, `%` đều dùng CSS pixel.
- Không có `<meta name="viewport" content="width=device-width, initial-scale=1">`, layout viewport rộng như desktop (thường khoảng 980px), media query sai và trang bị thu nhỏ.
- Media query được đánh giá lại khi viewport thay đổi, không tăng specificity: khi nhiều query đúng, rule viết sau thắng. Mobile-first dùng `min-width` theo thứ tự tăng dần; breakpoint chọn theo nội dung.
- `em` cộng dồn, `rem` theo cỡ chữ gốc và tôn trọng cài đặt người dùng; `clamp(MIN, PREFERRED, MAX)` kẹp giá trị; `dvh` cho chiều cao thực trên mobile.
- Chọn ảnh: `sizes` → slot width → mật độ từng file → so với DPR → trình duyệt quyết định; `<picture>` cho art direction với điều kiện bắt buộc; luôn đặt `width`/`height`.
- Container query cho component theo kích thước container; tôn trọng `prefers-reduced-motion`, `hover: hover`; không chặn zoom; test trên máy thật.
:::
:::en
## 9. Summary

- CSS `px` is a CSS pixel; physical pixels = CSS width × DPR. Media queries, `vw` and `%` all use CSS pixels.
- Without `<meta name="viewport" content="width=device-width, initial-scale=1">`, the layout viewport is desktop-wide (often around 980px), media queries misfire and the page is scaled down.
- Media queries are re-evaluated when the viewport changes and add no specificity: when several match, the later rule wins. Mobile-first uses `min-width` in ascending order; choose breakpoints by content.
- `em` compounds, `rem` follows the root font size and respects user settings; `clamp(MIN, PREFERRED, MAX)` clamps a value; `dvh` gives the real height on mobile.
- Image selection: `sizes` → slot width → density per file → compare with DPR → browser decides; `<picture>` for art direction with binding conditions; always set `width`/`height`.
- Container queries size components by their container; respect `prefers-reduced-motion` and `hover: hover`; don't block zoom; test on real devices.
:::
