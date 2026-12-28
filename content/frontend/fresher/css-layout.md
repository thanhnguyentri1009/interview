---
title_vi: Layout với Flexbox và Grid
title_en: Layout with Flexbox and Grid
summary_vi: Căn giữa một div, chia cột, dàn thanh menu, dựng khung trang đều là việc của Flexbox hoặc Grid. Bài này đi từ trục và thuộc tính đến cách trình duyệt thực sự tính kích thước: thuật toán chia chỗ trống của Flexbox (grow, shrink có trọng số theo basis, min-width auto), cách Grid tính track và fr, auto-placement, auto-fill và auto-fit, và khi nào dùng cái nào.
summary_en: Centering a div, building columns, laying out a nav bar, building a page shell are all jobs for Flexbox or Grid. This article goes from axes and properties to how the browser actually computes sizes: Flexbox's free-space algorithm (grow, basis-weighted shrink, min-width auto), how Grid sizes tracks and fr, auto-placement, auto-fill vs auto-fit, and when to use which.
tags: css, layout, flexbox, grid, interview
---

:::vi
## 1. Vấn đề

Trước khi có Flexbox và Grid, dân frontend dàn layout bằng `float`, `display: table`, `inline-block` và rất nhiều mẹo: clearfix, tính phần trăm thủ công, căn giữa theo chiều dọc bằng `position` và `transform`. Những cách này mong manh vì chúng **không được thiết kế để dàn layout**. `float` sinh ra để cho chữ chảy quanh ảnh; `inline-block` coi các khối như chữ trong một dòng, nên khoảng trắng giữa các thẻ HTML cũng thành khoảng hở. Thêm một chút padding là tổng phần trăm vượt 100% và phần tử rớt dòng; nội dung dài hơn là vỡ.

Vấn đề gốc là cả hai cách cũ đều bắt **bạn** phải tự tính kích thước. Flexbox và Grid đảo ngược điều đó: bạn mô tả **quan hệ** ("chia phần còn lại theo tỉ lệ 1:2", "càng nhiều cột càng tốt, mỗi cột tối thiểu 220px"), còn trình duyệt chạy một thuật toán để ra con số cụ thể. Hiểu thuật toán đó chính là thứ phân biệt người "thử thuộc tính đến khi được" với người biết chắc kết quả trước khi viết.

- **Flexbox**: layout **một chiều**, sắp phần tử theo một hàng **hoặc** một cột. Hợp cho thành phần nhỏ: thanh menu, nhóm nút, thẻ có icon và chữ.
- **Grid**: layout **hai chiều**, kiểm soát hàng **và** cột cùng lúc. Hợp cho khung trang, lưới sản phẩm, dashboard.

Hai thứ không thay thế nhau mà dùng chung: Grid dựng khung lớn, Flexbox sắp xếp bên trong từng ô.
:::
:::en
## 1. The problem

Before Flexbox and Grid, frontend developers built layouts with `float`, `display: table`, `inline-block` and a lot of hacks: clearfix, hand-computed percentages, vertical centering with `position` and `transform`. These were fragile because they **were never designed for layout**. `float` exists to wrap text around images; `inline-block` treats boxes like words on a line, so even the whitespace between HTML tags becomes a gap. Add a bit of padding and the percentages exceed 100% and an item drops to the next line; add longer content and things break.

The root problem is that the old approaches made **you** compute the sizes. Flexbox and Grid invert this: you describe **relationships** ("split the rest 1:2", "as many columns as fit, each at least 220px") and the browser runs an algorithm to get concrete numbers. Understanding that algorithm is what separates someone who "tries properties until it works" from someone who knows the result before writing it.

- **Flexbox**: **one-dimensional** layout, arranging items along a row **or** a column. Great for small components: nav bars, button groups, cards with an icon and text.
- **Grid**: **two-dimensional** layout, controlling rows **and** columns at once. Great for page shells, product grids, dashboards.

They don't replace each other; you combine them: Grid for the big structure, Flexbox for arranging content inside each cell.
:::

:::vi
## 2. Điều gì xảy ra khi bạn viết display: flex

`display` thực ra quyết định hai thứ: phần tử đó cư xử thế nào với **bên ngoài** (block hay inline), và nó dàn **con của nó** theo luật nào. `display: flex` nghĩa là "bên ngoài là block, bên trong dùng luật flex". (`inline-flex` là bên ngoài inline, bên trong flex.)

Khi gặp `display: flex`, trình duyệt làm các việc sau:

1. Phần tử trở thành **flex container** và tạo một **flex formatting context** mới: một "vùng luật riêng" cho các con.
2. Mỗi **con trực tiếp** trở thành một **flex item**, kể cả một đoạn text trần (nó được bọc trong một item vô danh). Cháu chắt không bị ảnh hưởng: chúng vẫn dàn theo luật của cha trực tiếp của chúng.
3. Item bị "block hóa": một `<span>` hay `<a>` vốn inline giờ cư xử như một khối, nhận được `width`, `height`, padding đầy đủ.
4. Một số luật cũ không còn áp dụng trong container: `float` trên item bị bỏ qua, margin của các item **không gộp** (collapse) với nhau như giữa các block thường, `vertical-align` không có tác dụng.

Đó là lý do lỗi "đặt `display: flex` mà không thấy gì đổi" thường do đặt nhầm chỗ: thuộc tính phải đặt lên **cha** của những phần tử cần sắp, và chỉ con trực tiếp mới chịu ảnh hưởng. Grid hoạt động y hệt: `display: grid` tạo grid formatting context, con trực tiếp thành grid item.
:::
:::en
## 2. What happens when you write display: flex

`display` actually decides two things: how the element behaves **outside** (block or inline) and which rules lay out **its children**. `display: flex` means "block on the outside, flex rules inside". (`inline-flex` is inline outside, flex inside.)

When the browser meets `display: flex`, it does the following:

1. The element becomes a **flex container** and establishes a new **flex formatting context**: a separate rulebook for its children.
2. Each **direct child** becomes a **flex item**, even a bare run of text (it gets wrapped in an anonymous item). Grandchildren are unaffected: they're laid out by the rules of their own parent.
3. Items are "blockified": an inline `<span>` or `<a>` now behaves like a box and fully accepts `width`, `height` and padding.
4. Some old rules stop applying inside the container: `float` on an item is ignored, item margins **don't collapse** with each other as they do between regular blocks, and `vertical-align` has no effect.

That's why "I set `display: flex` and nothing changed" is usually a placement bug: the property goes on the **parent** of the things you want arranged, and only direct children are affected. Grid works the same way: `display: grid` creates a grid formatting context and direct children become grid items.
:::

:::vi
## 3. Flexbox: trục chính và trục phụ

Khái niệm quan trọng nhất của Flexbox là **hai trục**, vì mọi thuộc tính đều được định nghĩa theo trục chứ không theo "ngang/dọc":

- **Main axis** (trục chính): hướng các item được xếp nối tiếp nhau. Do `flex-direction` quyết định: `row` (mặc định, theo hướng chữ, tức trái sang phải với tiếng Việt) hoặc `column` (trên xuống dưới). `row-reverse`, `column-reverse` đảo chiều.
- **Cross axis** (trục phụ): vuông góc với trục chính.

Các thuộc tính căn chỉnh:

- `justify-content`: phân phối **chỗ trống còn dư dọc theo trục chính**. Giá trị: `flex-start`, `center`, `flex-end`, `space-between`, `space-around`, `space-evenly`.
- `align-items`: căn item **theo trục phụ** trong dòng của nó. Giá trị: `stretch` (mặc định), `flex-start`, `center`, `flex-end`, `baseline`.
- `align-self` trên một item: ghi đè `align-items` cho riêng item đó.
- `flex-wrap: wrap`: cho phép item xuống dòng mới khi hết chỗ. Mặc định `nowrap`: mọi item nằm trên một dòng và phải co lại.
- `align-content`: khi có **nhiều dòng** (đã wrap), phân phối khoảng trống giữa các dòng theo trục phụ. Với một dòng nó không có tác dụng.
- `gap`: khoảng cách cố định giữa các item, được trừ ra trước khi chia chỗ trống.

Chú ý chữ "chỗ trống còn dư" trong định nghĩa `justify-content`: nó chỉ có việc để làm khi sau bước grow (mục 4) vẫn còn khoảng trống. Nếu có item `flex-grow: 1` đã ăn hết phần dư, `justify-content` không còn gì để phân phối và trông như "không chạy".

`align-items: stretch` cũng có điều kiện: item chỉ được kéo giãn khi kích thước theo trục phụ của nó là `auto`. Nếu bạn đặt `height: 40px` cho item trong một hàng, stretch không thắng được giá trị đó.

Bẫy kinh điển: khi đổi `flex-direction: column`, trục chính thành chiều dọc, nên **`justify-content` giờ căn theo chiều dọc** và `align-items` căn theo chiều ngang. Ai nhớ "justify là ngang" sẽ bị rối. Hãy luôn nhớ: justify = trục chính, align = trục phụ.
:::
:::en
## 3. Flexbox: main axis and cross axis

The most important Flexbox concept is the **two axes**, because every property is defined in terms of axes, not "horizontal/vertical":

- **Main axis**: the direction items flow one after another. Set by `flex-direction`: `row` (default, following the writing direction, so left to right in English) or `column` (top to bottom). `row-reverse` and `column-reverse` flip it.
- **Cross axis**: perpendicular to the main axis.

The alignment properties:

- `justify-content`: distributes **leftover space along the main axis**. Values: `flex-start`, `center`, `flex-end`, `space-between`, `space-around`, `space-evenly`.
- `align-items`: aligns items **along the cross axis** within their line. Values: `stretch` (default), `flex-start`, `center`, `flex-end`, `baseline`.
- `align-self` on an item: overrides `align-items` for that item only.
- `flex-wrap: wrap`: lets items wrap onto new lines when space runs out. The default is `nowrap`: every item stays on one line and must shrink.
- `align-content`: with **multiple lines** (after wrapping), distributes space between the lines along the cross axis. It does nothing for a single line.
- `gap`: fixed space between items, subtracted before free space is distributed.

Note the words "leftover space" in the `justify-content` definition: it only has work to do if space remains after the grow step (section 4). If an item with `flex-grow: 1` has already absorbed all of it, `justify-content` has nothing to distribute and looks like it "doesn't work".

`align-items: stretch` is conditional too: an item is only stretched if its cross size is `auto`. If you give an item in a row `height: 40px`, stretch can't override it.

The classic trap: with `flex-direction: column`, the main axis becomes vertical, so **`justify-content` now aligns vertically** and `align-items` horizontally. People who memorised "justify means horizontal" get confused. Always remember: justify = main axis, align = cross axis.
:::

```css
/* Center anything, horizontally and vertically */
.center {
  display: flex;
  justify-content: center; /* main axis */
  align-items: center;     /* cross axis */
  min-height: 100vh;       /* without a height, vertical centering has no room */
}

/* Nav bar: logo on the left, links on the right */
.navbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

/* Alternative: an auto margin absorbs all free space on that side */
.navbar .login {
  margin-left: auto;
}

/* Column direction: now justify-content is vertical */
.sidebar-menu {
  display: flex;
  flex-direction: column;
  justify-content: space-between; /* top group and bottom group */
  align-items: stretch;           /* full width items */
  height: 100vh;
}
```

:::vi
## 4. Thuật toán Flexbox: trình duyệt chia chỗ như thế nào

Ba thuộc tính trên **item** là đầu vào của thuật toán:

- `flex-basis`: kích thước **khởi điểm** theo trục chính, trước khi chia chỗ. Mặc định `auto`, nghĩa là "lấy `width` (hoặc `height` nếu là cột); nếu cũng `auto` thì lấy kích thước nội dung".
- `flex-grow`: hệ số nhận thêm khi **dư chỗ**. Mặc định `0`.
- `flex-shrink`: hệ số co lại khi **thiếu chỗ**. Mặc định `1`.

Thuật toán đầy đủ trong spec khá dài; phiên bản rút gọn dưới đây đủ để dự đoán đúng hầu hết trường hợp (xem sơ đồ ngay sau):

1. **Tính kích thước khả dụng** của container theo trục chính: content box của nó (đã trừ padding, border).
2. **Tính flex base size** của từng item từ `flex-basis`, rồi kẹp (clamp) vào `min-width`/`max-width` để được **kích thước giả định** (hypothetical size).
3. **Chia dòng**: nếu `nowrap`, mọi item vào một dòng. Nếu `wrap`, trình duyệt lấp item vào dòng cho tới khi tổng kích thước giả định (cộng margin, gap) vượt container thì sang dòng mới.
4. **Tính free space** của mỗi dòng: kích thước container trừ tổng kích thước (base size + margin + gap) của các item trong dòng. Kết quả có thể dương (dư) hoặc âm (thiếu).
5. **Nếu dư:** chia phần dư theo tỉ lệ `flex-grow`. Item i nhận `free × grow_i / tổng grow`. Item có grow 0 không nhận gì.
6. **Nếu thiếu:** co theo **hệ số co có trọng số**: `shrink_i × base_size_i`. Item i mất `|free| × (shrink_i × base_i) / tổng(shrink × base)`. Tức là item to co nhiều hơn item nhỏ, kể cả khi cùng `flex-shrink: 1`.
7. **Kiểm tra vi phạm min/max:** nếu một item bị co dưới `min-width` hoặc giãn quá `max-width`, nó bị **đóng băng** ở giới hạn đó, rồi phần chỗ còn lại được chia lại cho các item chưa đóng băng (quay lại bước 5 hoặc 6).
8. **Trục phụ:** tính chiều cao của từng dòng, áp `align-items`/`align-self` (stretch, center...), và `align-content` nếu nhiều dòng.
9. **Phân phối phần dư cuối cùng theo trục chính:** margin `auto` ăn phần dư trước, nếu không có thì `justify-content` phân phối.

Vì sao shrink lại có trọng số theo basis mà grow thì không? Vì nếu co đều theo số pixel tuyệt đối, một item nhỏ (ví dụ icon 40px) có thể bị co về 0 hoặc âm trong khi item 500px chỉ hơi gầy đi. Co theo tỉ lệ kích thước giữ cho các item co "cân đối", gần giống như cùng co một phần trăm.

Một chi tiết spec ít người biết: nếu tổng `flex-grow` của một dòng **nhỏ hơn 1** (ví dụ hai item mỗi cái 0.25), các item chỉ nhận đúng phần đó của free space (tổng 50%), phần còn lại vẫn để trống.
:::
:::en
## 4. The Flexbox algorithm: how the browser distributes space

Three properties on an **item** are the algorithm's inputs:

- `flex-basis`: the **starting** size along the main axis, before space is distributed. Default `auto`, meaning "use `width` (or `height` in a column); if that's also `auto`, use the content size".
- `flex-grow`: the factor for receiving extra space when there's **spare room**. Default `0`.
- `flex-shrink`: the factor for giving up space when there's **not enough room**. Default `1`.

The full algorithm in the spec is long; the simplified version below predicts nearly every case correctly (see the diagram right after):

1. **Determine the container's available size** along the main axis: its content box (padding and border removed).
2. **Compute each item's flex base size** from `flex-basis`, then clamp it to `min-width`/`max-width` to get its **hypothetical size**.
3. **Collect items into lines**: with `nowrap`, every item goes on one line. With `wrap`, the browser fills a line until the sum of hypothetical sizes (plus margins and gaps) would exceed the container, then starts a new line.
4. **Compute each line's free space**: container size minus the sum of the items' base sizes, margins and gaps. It can be positive (spare) or negative (overflow).
5. **If positive:** distribute it by `flex-grow`. Item i gets `free × grow_i / sum of grow`. Items with grow 0 get nothing.
6. **If negative:** shrink using a **weighted shrink factor**: `shrink_i × base_size_i`. Item i loses `|free| × (shrink_i × base_i) / sum(shrink × base)`. So bigger items shrink more than smaller ones, even with the same `flex-shrink: 1`.
7. **Fix min/max violations:** if an item would shrink below its `min-width` or grow past its `max-width`, it's **frozen** at that limit and the remaining space is redistributed among the unfrozen items (back to step 5 or 6).
8. **Cross axis:** compute each line's height, apply `align-items`/`align-self` (stretch, center...), and `align-content` if there are several lines.
9. **Distribute any final leftover along the main axis:** `auto` margins absorb it first; otherwise `justify-content` distributes it.

Why is shrink weighted by basis while grow isn't? If items shrank by equal absolute pixels, a small item (say a 40px icon) could hit zero or go negative while a 500px item barely got thinner. Shrinking in proportion to size keeps things balanced, roughly like everyone shrinking by the same percentage.

A little-known spec detail: if a line's total `flex-grow` is **less than 1** (e.g. two items at 0.25 each), the items receive only that fraction of the free space (50% in total) and the rest stays empty.
:::

```mermaid
flowchart TD
    A["Container available main size"] --> B["Flex base size per item (flex-basis)"]
    B --> C["Clamp by min and max: hypothetical size"]
    C --> D{"flex-wrap?"}
    D -- "nowrap" --> E["One line"]
    D -- "wrap" --> F["Break into lines when sum exceeds container"]
    E --> G["Free space = container - sizes - margins - gaps"]
    F --> G
    G --> H{"Free space sign"}
    H -- "positive" --> I["Grow: share by flex-grow"]
    H -- "negative" --> J["Shrink: share by flex-shrink x base size"]
    I --> K{"Min or max violated?"}
    J --> K
    K -- "Yes: freeze item, redistribute" --> H
    K -- "No" --> L["Cross axis: align-items, align-content"]
    L --> M["Leftover: auto margins, then justify-content"]
```

:::vi
## 5. Làm tính tay: grow, shrink và flex: 1 so với flex: auto

Cách tốt nhất để hiểu thuật toán là tính vài ví dụ bằng tay. Các con số dưới đây giả định item không có padding, border hay margin để dễ theo dõi.

**Ví dụ A: grow.** Container rộng 600px, ba item có `flex-basis` 100px, 200px, 100px và `flex-grow` 1, 2, 1.

| Bước | A | B | C | Ghi chú |
|---|---|---|---|---|
| Base size | 100 | 200 | 100 | tổng 400 |
| Free space | | | | 600 − 400 = +200 |
| Tỉ lệ grow | 1/4 | 2/4 | 1/4 | tổng grow = 4 |
| Nhận thêm | +50 | +100 | +50 | |
| Kết quả | 150 | 300 | 150 | tổng 600 |

Để ý: B rộng gấp đôi A **không phải** vì grow gấp đôi. Grow chỉ chia **phần dư**. B gấp đôi là vì cả basis lẫn phần nhận thêm đều gấp đôi. Nếu basis khác đi, tỉ lệ cuối sẽ khác.

**Ví dụ B: shrink có trọng số.** Container 400px, hai item basis 300px và 200px, cả hai `flex-shrink: 1`.

| Bước | X | Y | Ghi chú |
|---|---|---|---|
| Base size | 300 | 200 | tổng 500 |
| Free space | | | 400 − 500 = −100 |
| Hệ số có trọng số | 1 × 300 = 300 | 1 × 200 = 200 | tổng 500 |
| Bị co | −60 | −40 | 100 × 300/500 và 100 × 200/500 |
| Kết quả | 240 | 160 | tổng 400 |

Nhiều người đoán mỗi item co 50px. Sai: item to hơn co nhiều hơn, cả hai cùng co 20% kích thước gốc.

**Ví dụ C: `flex: 1` khác `flex: auto` thế nào.** Container 600px, hai item chứa chữ; nội dung tự nhiên (max-content) của chúng rộng 50px và 250px.

- `flex: auto` = `1 1 auto`: basis lấy theo nội dung, 50 và 250. Free space = 300, chia đôi mỗi bên 150. Kết quả **200 và 400**: item nhiều chữ vẫn rộng hơn.
- `flex: 1` = `1 1 0%`: basis bằng 0 cho cả hai. Free space = 600, chia đôi. Kết quả **300 và 300**: rộng bằng nhau bất kể nội dung.

Đó là lý do `flex: 1` là lựa chọn cho "các cột bằng nhau", còn `flex: auto` cho "giãn ra nhưng tôn trọng nội dung". `flex: none` = `0 0 auto`: giữ đúng kích thước nội dung, không giãn không co, hợp với icon và avatar.

**Ví dụ D: sidebar cố định.** Sidebar `flex: 0 0 240px`, content `flex: 1` trong container 1000px. Sidebar không giãn không co, luôn 240px. Content có basis 0, nhận toàn bộ 760px còn lại.
:::
:::en
## 5. Working it out by hand: grow, shrink, and flex: 1 vs flex: auto

The best way to understand the algorithm is to compute a few examples by hand. The numbers below assume no padding, border or margin on the items, to keep things easy to follow.

**Example A: grow.** A 600px container, three items with `flex-basis` 100px, 200px, 100px and `flex-grow` 1, 2, 1.

| Step | A | B | C | Notes |
|---|---|---|---|---|
| Base size | 100 | 200 | 100 | total 400 |
| Free space | | | | 600 − 400 = +200 |
| Grow ratio | 1/4 | 2/4 | 1/4 | sum of grow = 4 |
| Extra | +50 | +100 | +50 | |
| Result | 150 | 300 | 150 | total 600 |

Notice: B is twice as wide as A **not** because its grow is double. Grow only splits the **leftover**. B is double because both its basis and its extra share are double. With different bases the final ratio would differ.

**Example B: weighted shrink.** A 400px container, two items with basis 300px and 200px, both `flex-shrink: 1`.

| Step | X | Y | Notes |
|---|---|---|---|
| Base size | 300 | 200 | total 500 |
| Free space | | | 400 − 500 = −100 |
| Weighted factor | 1 × 300 = 300 | 1 × 200 = 200 | total 500 |
| Shrinks by | −60 | −40 | 100 × 300/500 and 100 × 200/500 |
| Result | 240 | 160 | total 400 |

Many people guess each item shrinks by 50px. Wrong: the bigger item shrinks more, and both lose 20% of their original size.

**Example C: how `flex: 1` differs from `flex: auto`.** A 600px container, two text items whose natural (max-content) widths are 50px and 250px.

- `flex: auto` = `1 1 auto`: basis comes from content, 50 and 250. Free space = 300, split evenly, 150 each. Result **200 and 400**: the wordier item is still wider.
- `flex: 1` = `1 1 0%`: basis is 0 for both. Free space = 600, split evenly. Result **300 and 300**: equal widths regardless of content.

That's why `flex: 1` is the choice for "equal columns" and `flex: auto` for "grow but respect content". `flex: none` = `0 0 auto`: keep the content size exactly, never grow or shrink, good for icons and avatars.

**Example D: fixed sidebar.** Sidebar `flex: 0 0 240px`, content `flex: 1` in a 1000px container. The sidebar never grows or shrinks and stays 240px. The content has basis 0 and receives all of the remaining 760px.
:::

```css
.layout {
  display: flex;
}
.sidebar {
  flex: 0 0 240px; /* don't grow, don't shrink, 240px */
}
.content {
  flex: 1;         /* basis 0, take all remaining space */
  min-width: 0;    /* allow shrinking below content width (long code blocks, tables) */
}

/* Equal columns vs content-aware columns */
.tabs-equal > * { flex: 1; }    /* 300 / 300 in the example above */
.tabs-auto  > * { flex: auto; } /* 200 / 400 in the example above */
.avatar        { flex: none; }  /* never squashed */
```

:::vi
## 6. Bẫy min-width: auto, vì sao item không chịu co

Ở bước 7 của thuật toán, item bị đóng băng khi chạm `min-width`. Câu hỏi là: `min-width` mặc định bằng bao nhiêu? Với phần tử thường, nó là 0. Nhưng với **flex item**, giá trị mặc định `auto` được hiểu là **kích thước tối thiểu tự động**, xấp xỉ bằng **min-content** của item: chiều rộng nhỏ nhất mà nội dung có thể co lại mà không tràn, ví dụ chiều rộng của từ dài nhất, của một URL không có chỗ ngắt, của một `<pre>` không xuống dòng, hay của một bảng rộng.

Spec đặt mặc định này có chủ ý: để flex item không bị co nhỏ đến mức chữ đè lên nhau. Nhưng trong layout kiểu "sidebar + nội dung", nó gây ra một lỗi rất hay gặp. Theo dõi từng bước:

1. Container 1000px, sidebar `flex: 0 0 240px`, content `flex: 1`.
2. Trong content có một khối `<pre>` chứa một dòng code dài 1400px.
3. Min-content của content = 1400px (dòng code không ngắt được).
4. Thuật toán muốn content rộng 760px, nhưng 760 < min-width tự động 1400, nên content bị đóng băng ở **1400px**.
5. Tổng 240 + 1400 = 1640px > 1000px: cả trang có thanh cuộn ngang, layout vỡ.

Đặt `min-width: 0` cho content thì min-width tự động biến mất, content được co về 760px, và `<pre>` (nếu có `overflow-x: auto`) tự cuộn bên trong khung của nó. Đặt `overflow: hidden` (hoặc bất kỳ giá trị `overflow` nào khác `visible`) trên item cũng tắt kích thước tối thiểu tự động, vì lúc đó nội dung tràn đã có chỗ xử lý.

Với `flex-direction: column`, cùng vấn đề xảy ra theo chiều dọc với `min-height: auto`, ví dụ khi bạn muốn một vùng danh sách cuộn bên trong một cột flex mà nó cứ đẩy cao cả trang. Cách chữa tương ứng là `min-height: 0`.

Grid có cơ chế tương tự: `1fr` thực chất là `minmax(auto, 1fr)`, nên một track `fr` cũng không co dưới min-content của nội dung bên trong. Ta sẽ gặp lại ở mục 8.
:::
:::en
## 6. The min-width: auto trap: why an item refuses to shrink

In step 7 of the algorithm, an item is frozen when it hits its `min-width`. So what is the default `min-width`? For ordinary elements it's 0. But for a **flex item**, the default `auto` means an **automatic minimum size**, roughly the item's **min-content** width: the narrowest the content can get without overflowing, such as the width of the longest word, an unbreakable URL, a `<pre>` line that doesn't wrap, or a wide table.

The spec chose this default deliberately, so flex items don't shrink until text overlaps. But in a "sidebar + content" layout it causes a very common bug. Step by step:

1. A 1000px container, sidebar `flex: 0 0 240px`, content `flex: 1`.
2. Inside the content is a `<pre>` block with a 1400px line of code.
3. The content's min-content width = 1400px (the code line can't break).
4. The algorithm wants the content at 760px, but 760 < the automatic minimum of 1400, so the content is frozen at **1400px**.
5. 240 + 1400 = 1640px > 1000px: the whole page gets a horizontal scrollbar and the layout breaks.

Set `min-width: 0` on the content and the automatic minimum disappears, the content shrinks to 760px, and the `<pre>` (with `overflow-x: auto`) scrolls inside its own box. Setting `overflow: hidden` (or any `overflow` other than `visible`) on the item also turns off the automatic minimum, because overflowing content now has somewhere to go.

With `flex-direction: column`, the same thing happens vertically with `min-height: auto`, for example when you want a list area to scroll inside a flex column but it keeps pushing the whole page taller. The matching fix is `min-height: 0`.

Grid has a similar mechanism: `1fr` really means `minmax(auto, 1fr)`, so an `fr` track won't shrink below the min-content of what's inside either. We'll meet this again in section 8.
:::

```css
/* App shell: header + scrollable list inside a full-height column */
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
}
.app > header { flex: none; }
.app > .list {
  flex: 1;
  min-height: 0;     /* without this, the list grows past 100vh instead of scrolling */
  overflow-y: auto;
}

/* Content column with a long code block */
.content {
  flex: 1;
  min-width: 0;      /* without this, the <pre> forces the column to 1400px */
}
.content pre { overflow-x: auto; }
```

:::vi
## 7. CSS Grid: định nghĩa lưới và đặt item

Với Flexbox, bạn đưa item vào và để thuật toán quyết định kích thước từ nội dung. Với Grid, bạn **vẽ khung trước**: bao nhiêu cột, bao nhiêu hàng, mỗi track (một cột hoặc một hàng) rộng bao nhiêu, rồi đặt item vào các ô.

- `grid-template-columns` / `grid-template-rows`: kích thước các track. Ví dụ `200px 1fr 1fr`.
- **Đơn vị `fr`** (fraction): một phần của **không gian còn lại** sau khi đã trừ các track kích thước cố định, các track theo nội dung và gap.
- `repeat(3, 1fr)`: viết gọn cho `1fr 1fr 1fr`.
- `minmax(min, max)`: track có kích thước nằm trong khoảng, ví dụ `minmax(200px, 1fr)`.
- `auto`, `min-content`, `max-content`: track co giãn theo nội dung của các ô trong nó.
- `gap` (hoặc `row-gap`, `column-gap`): khoảng cách giữa các track.

Lưới được đánh số theo **đường kẻ** (grid line), không phải theo ô: 3 cột có 4 đường dọc, đánh số 1 đến 4, và số âm đếm từ cuối (-1 là đường cuối cùng). Các cách đặt item:

- **Theo đường kẻ**: `grid-column: 1 / 3` nghĩa là từ đường 1 đến đường 3, tức chiếm hai cột. `grid-column: 1 / -1` trải hết chiều ngang của lưới tường minh.
- **Theo số ô**: `grid-column: span 2` chiếm hai track tính từ vị trí item được đặt.
- **Theo vùng có tên**: `grid-template-areas` cho phép "vẽ" layout bằng chữ, rồi gán `grid-area` cho từng item. Mỗi vùng phải là hình chữ nhật.

**Lưới tường minh và lưới ngầm.** Các track bạn khai báo trong `grid-template-*` là lưới tường minh (explicit grid). Nếu có nhiều item hơn số ô, trình duyệt tự tạo thêm hàng (hoặc cột) gọi là lưới ngầm (implicit grid), với kích thước lấy từ `grid-auto-rows` / `grid-auto-columns` (mặc định `auto`). Vì vậy một lưới sản phẩm chỉ cần khai báo cột; hàng sinh ra tự động theo số sản phẩm.
:::
:::en
## 7. CSS Grid: defining the grid and placing items

With Flexbox you put items in and let the algorithm size them from their content. With Grid you **draw the structure first**: how many columns and rows, how big each track (a column or a row) is, and then you place items into cells.

- `grid-template-columns` / `grid-template-rows`: track sizes, e.g. `200px 1fr 1fr`.
- **The `fr` unit** (fraction): a share of the **remaining space** after fixed-size tracks, content-sized tracks and gaps are subtracted.
- `repeat(3, 1fr)`: shorthand for `1fr 1fr 1fr`.
- `minmax(min, max)`: a track whose size falls within a range, e.g. `minmax(200px, 1fr)`.
- `auto`, `min-content`, `max-content`: tracks sized by the content of their cells.
- `gap` (or `row-gap`, `column-gap`): space between tracks.

The grid is numbered by **lines**, not cells: 3 columns have 4 vertical lines numbered 1 to 4, and negative numbers count from the end (-1 is the last line). Ways to place an item:

- **By line numbers**: `grid-column: 1 / 3` means from line 1 to line 3, so it spans two columns. `grid-column: 1 / -1` spans the full width of the explicit grid.
- **By span**: `grid-column: span 2` takes two tracks from wherever the item lands.
- **By named areas**: `grid-template-areas` lets you "draw" the layout in text, then give each item a `grid-area`. Each area must be a rectangle.

**Explicit and implicit grid.** The tracks you declare in `grid-template-*` form the explicit grid. If there are more items than cells, the browser creates extra rows (or columns), the implicit grid, sized by `grid-auto-rows` / `grid-auto-columns` (default `auto`). That's why a product grid only needs to declare columns; rows appear automatically as products are added.
:::

:::vi
## 8. Grid tính kích thước track như thế nào

Thuật toán track sizing của Grid cũng dài, nhưng thứ tự cốt lõi rất dễ nhớ: **cố định trước, nội dung sau, `fr` chia phần còn lại**. Sơ đồ dưới đây tóm tắt luồng đó.

1. **Track kích thước cố định** (`px`, `rem`, `%` của container) được gán ngay.
2. **Track theo nội dung** (`auto`, `min-content`, `max-content`, phần min của `minmax`) được tính dựa trên nội dung của các ô nằm trong track đó. Item trải nhiều track được xử lý sau item một track.
3. **Trừ gap**: n track có n − 1 khoảng gap.
4. **Chia phần còn lại cho các track `fr`**: lấy không gian còn lại chia cho tổng số `fr` để được kích thước của "1fr", rồi nhân với hệ số từng track. Nếu một track `fr` nhỏ hơn mức tối thiểu của nó (min-content của nội dung, do `1fr` = `minmax(auto, 1fr)`), nó được giữ ở mức tối thiểu và phần còn lại chia lại cho các track `fr` khác.
5. **Track `auto` còn dư chỗ** có thể được kéo giãn (khi `justify-content`/`align-content` là `normal` hoặc `stretch`) nếu sau tất cả vẫn còn khoảng trống.

**Ví dụ tính tay.** Container 1000px, `grid-template-columns: 200px 1fr 2fr`, `gap: 20px`.

| Bước | Cột 1 | Cột 2 | Cột 3 | Còn lại |
|---|---|---|---|---|
| Khởi đầu | | | | 1000 |
| Track cố định | 200 | | | 800 |
| Trừ 2 gap | | | | 800 − 40 = 760 |
| 1fr = 760 / 3 | | 253,33 | 506,67 | 0 |

Vì sao `fr` lại tồn tại khi đã có phần trăm? Vì `33.33%` tính theo **toàn bộ** container, không biết gì về gap hay track cố định. `grid-template-columns: 200px 33% 66%` cộng với gap sẽ tràn. `fr` được tính **sau** khi trừ hết những thứ đó, nên tổng luôn vừa khít.

**Bẫy `1fr` không đều.** Hai cột `1fr 1fr`, cột trái chứa một ảnh rộng 700px trong container 1000px. Theo bước 4, mỗi cột lẽ ra 500px, nhưng cột trái có tối thiểu là 700px (min-content), nên nó bị giữ ở 700 và cột phải chỉ còn 300. Muốn hai cột **luôn** bằng nhau, viết `repeat(2, minmax(0, 1fr))`: đặt mức tối thiểu về 0, rồi xử lý nội dung tràn bằng `max-width: 100%` cho ảnh hoặc `overflow`. Đây chính là bản Grid của bẫy `min-width: auto` ở mục 6.
:::
:::en
## 8. How Grid sizes its tracks

Grid's track sizing algorithm is long too, but the core order is easy to remember: **fixed first, content next, `fr` splits what's left**. The diagram below summarises that flow.

1. **Fixed-size tracks** (`px`, `rem`, `%` of the container) are assigned immediately.
2. **Content-sized tracks** (`auto`, `min-content`, `max-content`, the min part of `minmax`) are computed from the content of the cells in that track. Items spanning several tracks are handled after single-track items.
3. **Subtract gaps**: n tracks have n − 1 gaps.
4. **Split the rest among `fr` tracks**: divide the remaining space by the total number of `fr` to get the size of "1fr", then multiply by each track's factor. If an `fr` track would be smaller than its minimum (the content's min-content, because `1fr` = `minmax(auto, 1fr)`), it's held at its minimum and the rest is redistributed among the other `fr` tracks.
5. **`auto` tracks may be stretched** to use any space still left (when `justify-content`/`align-content` is `normal` or `stretch`).

**Worked example.** A 1000px container, `grid-template-columns: 200px 1fr 2fr`, `gap: 20px`.

| Step | Col 1 | Col 2 | Col 3 | Remaining |
|---|---|---|---|---|
| Start | | | | 1000 |
| Fixed track | 200 | | | 800 |
| Subtract 2 gaps | | | | 800 − 40 = 760 |
| 1fr = 760 / 3 | | 253.33 | 506.67 | 0 |

Why does `fr` exist when we already have percentages? Because `33.33%` is computed against the **whole** container and knows nothing about gaps or fixed tracks. `grid-template-columns: 200px 33% 66%` plus gaps will overflow. `fr` is computed **after** all of that is subtracted, so the total always fits exactly.

**The uneven `1fr` trap.** Two columns `1fr 1fr`, the left one containing a 700px-wide image, in a 1000px container. Per step 4 each column should be 500px, but the left column's minimum is 700px (min-content), so it's held at 700 and the right column gets only 300. If you want the columns **always** equal, write `repeat(2, minmax(0, 1fr))`: set the minimum to 0, then deal with overflowing content via `max-width: 100%` on images or `overflow`. This is the Grid version of the `min-width: auto` trap from section 6.
:::

```mermaid
flowchart TD
    A["Grid container width"] --> B["Assign fixed tracks: px, rem, percent"]
    B --> C["Size content tracks: auto, min-content, max-content"]
    C --> D["Subtract gaps"]
    D --> E["Remaining space / total fr = size of 1fr"]
    E --> F{"Any fr track below its min-content?"}
    F -- "Yes: hold it at minimum" --> E
    F -- "No" --> G["Stretch auto tracks if space is left"]
    G --> H["Place items into cells"]
```

:::vi
## 9. Auto-placement: item không có vị trí thì đi đâu

Hầu hết item trong lưới sản phẩm không được đặt vị trí cụ thể. Trình duyệt dùng thuật toán **auto-placement**, điều khiển bởi `grid-auto-flow` (mặc định `row`):

1. Item có vị trí tường minh (`grid-column: 1 / 3`, `grid-area: header`...) được đặt trước.
2. Các item còn lại được xử lý **theo thứ tự DOM**. Một "con trỏ" bắt đầu ở ô đầu tiên (hàng 1, cột 1).
3. Với mỗi item, con trỏ đi dọc theo hàng hiện tại tìm vị trí đầu tiên đủ chỗ cho item (một ô, hoặc nhiều ô liền nhau nếu item có `span`) và không đè lên item khác.
4. Nếu hàng hiện tại không còn chỗ vừa, con trỏ xuống hàng tiếp theo, tạo hàng ngầm nếu cần.
5. Ở chế độ mặc định (**sparse**), con trỏ **chỉ đi tới, không bao giờ quay lại**, nên có thể để lại lỗ trống.

**Ví dụ.** Lưới 3 cột, bốn item A, B, C (`span 2`), D.

| Item | Con trỏ tìm | Vị trí |
|---|---|---|
| A | hàng 1, cột 1 trống | hàng 1, cột 1 |
| B | hàng 1, cột 2 trống | hàng 1, cột 2 |
| C (span 2) | hàng 1 chỉ còn cột 3, không đủ 2 ô | hàng 2, cột 1–2 |
| D | tiếp tục sau C | hàng 2, cột 3 |

Kết quả: ô hàng 1 cột 3 bị **bỏ trống**. Với `grid-auto-flow: row dense`, sau khi đặt C, thuật toán quay lại tìm từ đầu cho mỗi item, nên D lấp vào hàng 1 cột 3. Lưới kín hơn, nhưng thứ tự hiển thị (A, B, D, C) giờ **khác** thứ tự DOM (A, B, C, D). Người dùng bàn phím tab theo DOM sẽ thấy focus nhảy lung tung, nên chỉ dùng `dense` cho nội dung mà thứ tự không quan trọng, như một bức tường ảnh.
:::
:::en
## 9. Auto-placement: where items without a position go

Most items in a product grid have no explicit position. The browser uses the **auto-placement** algorithm, controlled by `grid-auto-flow` (default `row`):

1. Items with an explicit position (`grid-column: 1 / 3`, `grid-area: header`...) are placed first.
2. The remaining items are processed **in DOM order**. A "cursor" starts at the first cell (row 1, column 1).
3. For each item, the cursor moves along the current row looking for the first spot with enough room for it (one cell, or several adjacent cells if the item has a `span`) that doesn't overlap another item.
4. If the current row has no spot that fits, the cursor moves to the next row, creating implicit rows if needed.
5. In the default (**sparse**) mode, the cursor **only moves forward, never back**, so holes can be left behind.

**Example.** A 3-column grid, four items A, B, C (`span 2`), D.

| Item | Cursor looks at | Position |
|---|---|---|
| A | row 1, col 1 free | row 1, col 1 |
| B | row 1, col 2 free | row 1, col 2 |
| C (span 2) | row 1 only has col 3 left, not 2 cells | row 2, cols 1–2 |
| D | continues after C | row 2, col 3 |

Result: row 1, column 3 is **left empty**. With `grid-auto-flow: row dense`, the algorithm searches from the start again for each item after placing C, so D fills row 1, column 3. The grid is tighter, but the visual order (A, B, D, C) now **differs** from the DOM order (A, B, C, D). Keyboard users tabbing in DOM order will see focus jump around, so only use `dense` for content where order doesn't matter, like a photo wall.
:::

:::vi
## 10. Lưới responsive không cần media query: auto-fill và auto-fit

`repeat(auto-fill, minmax(220px, 1fr))` yêu cầu trình duyệt: "tạo càng nhiều cột càng tốt, mỗi cột tối thiểu 220px". Cách trình duyệt tính, với container 1000px và `gap: 24px`:

1. Coi mỗi cột có kích thước bằng phần **min** của `minmax`: 220px.
2. Tìm số cột n lớn nhất sao cho `n × 220 + (n − 1) × 24 ≤ 1000`. Với n = 4: 880 + 72 = 952, vừa. Với n = 5: 1100 + 96 = 1196, không vừa. Vậy **4 cột**.
3. Tạo 4 track `minmax(220px, 1fr)`. Bây giờ phần max `1fr` có hiệu lực: chỗ còn lại sau khi trừ gap là 1000 − 72 = 928, chia 4, mỗi cột **232px**.
4. Khi container co lại còn 700px: n = 3 (660 + 48 = 708 > 700, không vừa) nên n = 2... thực ra 2 × 220 + 24 = 464 ≤ 700 và 3 cột cần 708 > 700, nên còn **2 cột** mỗi cột (700 − 24) / 2 = 338px. Trên điện thoại 360px chỉ còn 1 cột.

Toàn bộ quá trình được tính lại mỗi khi container đổi kích thước, nên lưới tự thích nghi mà không cần media query nào.

**`auto-fill` và `auto-fit` khác nhau ở đâu?** Ở bước 3, khi **số item ít hơn số cột**. Giả sử chỉ có 2 sản phẩm trong container 1000px (4 cột):

- `auto-fill`: giữ nguyên 4 track, 2 track cuối trống. Mỗi sản phẩm rộng 232px, nửa phải của hàng trống trơn.
- `auto-fit`: sau khi tạo track, các track **không chứa item nào bị gập lại** về 0 (gap quanh chúng cũng gập). Còn lại 2 track `1fr` chia toàn bộ chỗ: mỗi sản phẩm (1000 − 24) / 2 = **488px**.

Khi số item đủ lấp hết các cột, hai từ khóa cho kết quả giống hệt nhau. Chọn `auto-fill` khi muốn kích thước thẻ ổn định (danh sách ít sản phẩm vẫn trông như lưới), `auto-fit` khi muốn ít item tự giãn ra lấp hàng.
:::
:::en
## 10. Responsive grids without media queries: auto-fill and auto-fit

`repeat(auto-fill, minmax(220px, 1fr))` asks the browser: "create as many columns as fit, each at least 220px". Here's how it computes that, for a 1000px container with `gap: 24px`:

1. Treat each column as the **min** part of `minmax`: 220px.
2. Find the largest n such that `n × 220 + (n − 1) × 24 ≤ 1000`. For n = 4: 880 + 72 = 952, fits. For n = 5: 1100 + 96 = 1196, doesn't fit. So **4 columns**.
3. Create 4 tracks of `minmax(220px, 1fr)`. Now the `1fr` max takes effect: the space left after gaps is 1000 − 72 = 928, split 4 ways, **232px** per column.
4. When the container shrinks to 700px: 3 columns need 660 + 48 = 708 > 700, which doesn't fit, while 2 columns need 440 + 24 = 464, which does. So **2 columns** of (700 − 24) / 2 = 338px each. On a 360px phone, only 1 column remains.

All of this is recomputed whenever the container's size changes, so the grid adapts without a single media query.

**Where do `auto-fill` and `auto-fit` differ?** In step 3, when there are **fewer items than columns**. Suppose there are only 2 products in the 1000px container (4 columns):

- `auto-fill`: keeps all 4 tracks, the last 2 empty. Each product is 232px wide and the right half of the row is blank.
- `auto-fit`: after creating the tracks, **tracks with no items are collapsed** to 0 (and the gaps around them collapse too). The 2 remaining `1fr` tracks share all the space: each product gets (1000 − 24) / 2 = **488px**.

Once there are enough items to fill every column, the two keywords give identical results. Choose `auto-fill` when you want stable card sizes (a short list still looks like a grid), and `auto-fit` when you want a few items to stretch and fill the row.
:::

```mermaid
flowchart TD
    A["repeat(auto-fill or auto-fit, minmax(220px, 1fr))"] --> B["Max n where n x 220 + gaps fits container"]
    B --> C["Create n tracks"]
    C --> D{"Fewer items than tracks?"}
    D -- "No" --> E["Same result: n columns share space by 1fr"]
    D -- "Yes, auto-fill" --> F["Keep empty tracks: items stay narrow"]
    D -- "Yes, auto-fit" --> G["Collapse empty tracks to 0: items stretch"]
```

```css
/* Page shell with named areas */
.page {
  display: grid;
  grid-template-columns: 240px 1fr;
  grid-template-rows: auto 1fr auto;  /* middle row takes all spare height */
  grid-template-areas:
    "header  header"
    "sidebar main"
    "footer  footer";
  min-height: 100vh;
  gap: 16px;
}
.page > header { grid-area: header; }
.page > aside  { grid-area: sidebar; }
.page > main   { grid-area: main; min-width: 0; }
.page > footer { grid-area: footer; }

/* Product grid that adapts to any width */
.products {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 24px;
}

/* A featured card spanning two columns */
.products .featured {
  grid-column: span 2;
}

/* Columns that stay equal even with wide content */
.two-cols {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.two-cols img { max-width: 100%; }
```

:::vi
## 11. Thực tế: chọn Flexbox hay Grid?

Câu hỏi gợi ý: **kích thước được quyết định từ nội dung hay từ khung?** Đây chính là khác biệt về thuật toán đã thấy ở trên: Flexbox bắt đầu từ basis của từng item (thường là nội dung) rồi chia phần dư; Grid bắt đầu từ track bạn định nghĩa rồi đặt item vào.

- **Flexbox (content-first)**: các item nối tiếp nhau theo một hướng, mỗi item rộng theo nội dung. Thanh menu, toolbar, nhóm tag, căn giữa một thứ, thẻ có avatar bên trái và chữ bên phải. Mỗi dòng (khi wrap) được tính độc lập, nên các item ở dòng trên và dòng dưới **không thẳng cột** với nhau.
- **Grid (layout-first)**: khung có trước, item phải khớp vào track. Vì track được chia sẻ cho cả cột, các ô **luôn thẳng hàng theo cả hai chiều**. Khung trang, lưới thẻ, form nhiều cột, dashboard.

Một dấu hiệu: nếu bạn dùng Flexbox với `flex-wrap` rồi phải tính `width: calc(33.33% - 16px)` để các thẻ thẳng hàng, bạn đang tự làm việc của Grid bằng tay.

Một vài lưu ý khác:

- **`gap` thay vì margin** cho khoảng cách giữa item: gap chỉ nằm **giữa** các item, không thừa ở item cuối, và được thuật toán trừ trước khi chia chỗ.
- **Thứ tự hiển thị và thứ tự DOM**: `order` (Flexbox), `row-reverse`, `dense` hay đặt vị trí trong Grid có thể đổi thứ tự hình ảnh, nhưng phím Tab và screen reader vẫn đi theo DOM. Đừng để hai thứ tự lệch nhau nhiều.
- **`float` vẫn có chỗ dùng**: cho chữ chảy quanh ảnh trong bài viết. Chỉ là đừng dùng nó để dàn layout.
- **Subgrid**: khi thẻ con cần thẳng hàng với track của lưới cha (ví dụ tiêu đề của mọi thẻ cùng chiều cao), `grid-template-rows: subgrid` cho phép item dùng lại track của cha. Tính năng này mới được hỗ trợ rộng rãi ở các trình duyệt chính trong vài năm gần đây, nên kiểm tra yêu cầu hỗ trợ của dự án trước khi dùng.
- Kết hợp với media query hoặc container query khi layout cần đổi cấu trúc hẳn (ví dụ sidebar chuyển xuống dưới); xem [Responsive design](#/frontend/fresher/responsive). Phần tử nằm đè lên nhau (dropdown, modal) thì không phải việc của Flexbox/Grid mà của [CSS position](#/frontend/fresher/css-positioning).

Sơ đồ dưới đây là cách tôi chọn trong thực tế.
:::
:::en
## 11. In practice: Flexbox or Grid?

A guiding question: **are sizes driven by the content or by the structure?** This is exactly the algorithmic difference seen above: Flexbox starts from each item's basis (usually its content) and distributes the leftover; Grid starts from the tracks you define and places items into them.

- **Flexbox (content-first)**: items flow one after another in one direction, each sized by its content. Nav bars, toolbars, tag lists, centering one thing, a card with an avatar on the left and text on the right. Each line (when wrapping) is computed independently, so items on one line **don't line up in columns** with the next.
- **Grid (layout-first)**: the structure comes first and items fit into tracks. Because a track is shared by the whole column, cells **always line up in both directions**. Page shells, card grids, multi-column forms, dashboards.

A tell-tale sign: if you're using Flexbox with `flex-wrap` and computing `width: calc(33.33% - 16px)` to make cards line up, you're doing Grid's job by hand.

A few more notes:

- **Use `gap` instead of margins** between items: gaps only sit **between** items, nothing extra on the last one, and the algorithm subtracts them before distributing space.
- **Visual order vs DOM order**: `order` (Flexbox), `row-reverse`, `dense` or Grid placement can change visual order, but the Tab key and screen readers still follow the DOM. Don't let the two drift far apart.
- **`float` still has a use**: wrapping text around an image in an article. Just don't use it for layout.
- **Subgrid**: when nested cards need to line up with the parent grid's tracks (e.g. every card's title the same height), `grid-template-rows: subgrid` lets an item reuse its parent's tracks. It has only become widely supported across major browsers in the last few years, so check your project's support targets first.
- Combine with media queries or container queries when the layout needs to restructure (e.g. the sidebar moves below); see [Responsive design](#/frontend/fresher/responsive). Elements that overlap (dropdowns, modals) aren't a Flexbox/Grid job but a [CSS position](#/frontend/fresher/css-positioning) one.

The diagram below is how I choose in practice.
:::

```mermaid
flowchart TD
    A["What are you laying out?"] --> B{"Need alignment in rows AND columns?"}
    B -- "Yes" --> G["Grid"]
    B -- "No" --> C{"Items in one row or column, sized by content?"}
    C -- "Yes" --> F["Flexbox"]
    C -- "No" --> D{"Elements overlap each other?"}
    D -- "Yes" --> P["position or grid-area stacking"]
    D -- "No" --> E{"Text wrapping around an image?"}
    E -- "Yes" --> FL["float"]
    E -- "No" --> G
    G --> H["Inside each cell: Flexbox for the content"]
```

:::vi
## 12. Lỗi hay gặp

- **Đặt `display: flex` lên chính item** thay vì lên phần tử cha của các item cần sắp.
- **Quên rằng Flexbox/Grid chỉ tác động lên con trực tiếp**, không tác động lên cháu. Bọc thêm một `<div>` là phá vỡ layout.
- **Nhầm trục khi dùng `flex-direction: column`**: dùng `align-items` để căn dọc và không hiểu sao không chạy.
- **Căn giữa theo chiều dọc trong container không có chiều cao**: container cao bằng nội dung thì không có chỗ để "giữa".
- **`justify-content` "không chạy"** vì có item `flex-grow` đã ăn hết phần dư.
- **Text dài, `<pre>` hoặc bảng làm tràn flex item** vì thiếu `min-width: 0` (hoặc `min-height: 0` trong cột).
- **`1fr 1fr` không chia đều** vì nội dung rộng; dùng `minmax(0, 1fr)`.
- **Dùng `flex: 1` và mong các item rộng theo nội dung**: đó là `flex: auto`.
- **Nghĩ `flex-shrink: 1` làm mọi item co số pixel bằng nhau**: shrink có trọng số theo basis.
- **Giả lập lưới bằng margin âm và `calc`** thay vì dùng Grid.
:::
:::en
## 12. Common mistakes

- **Putting `display: flex` on the item itself** instead of on the parent of the items to arrange.
- **Forgetting Flexbox/Grid only affect direct children**, not grandchildren. One extra wrapper `<div>` breaks the layout.
- **Mixing up axes with `flex-direction: column`**: using `align-items` to center vertically and not understanding why it fails.
- **Centering vertically in a container with no height**: if it's only as tall as its content, there's no room to be "in the middle".
- **`justify-content` "not working"** because an item with `flex-grow` already absorbed the leftover space.
- **Long text, `<pre>` or a table overflowing a flex item** because `min-width: 0` (or `min-height: 0` in a column) is missing.
- **`1fr 1fr` not splitting evenly** because of wide content; use `minmax(0, 1fr)`.
- **Using `flex: 1` and expecting items to size by content**: that's `flex: auto`.
- **Thinking `flex-shrink: 1` makes every item shrink by the same pixels**: shrink is weighted by basis.
- **Faking a grid with negative margins and `calc`** instead of using Grid.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Flexbox và Grid khác nhau thế nào, khi nào dùng cái nào? / Flexbox vs Grid: what's the difference and when do you use each?</summary>

:::vi
Flexbox là layout một chiều: xếp item theo một hàng hoặc một cột, thuật toán bắt đầu từ kích thước của từng item (thường là nội dung) rồi chia phần dư hoặc co phần thiếu. Grid là layout hai chiều: mình định nghĩa track trước, rồi đặt item vào, và vì track được chia sẻ nên các ô luôn thẳng hàng cả hàng lẫn cột. Tôi dùng Flexbox cho thành phần như thanh menu, nhóm nút, căn giữa; dùng Grid cho khung trang hoặc lưới thẻ cần thẳng hàng hai chiều. Thực tế hai cái dùng chung: Grid cho khung lớn, Flexbox bên trong từng ô.
:::
:::en
Flexbox is one-dimensional: it lays items out in a row or a column, and its algorithm starts from each item's size (usually its content) and then distributes the leftover or shrinks the overflow. Grid is two-dimensional: you define the tracks first and place items into them, and because tracks are shared, cells always line up in both rows and columns. I use Flexbox for components like nav bars, button groups and centering, and Grid for page shells or card grids that must line up both ways. In practice they're combined: Grid for the big layout, Flexbox inside each cell.
:::

</details>

<details>
<summary>Q2. Có những cách nào để căn giữa một div? / How do you center a div?</summary>

:::vi
Cách phổ biến nhất: cho cha `display: flex; justify-content: center; align-items: center;`. Với Grid còn gọn hơn: `display: grid; place-items: center;`. Nếu chỉ cần căn ngang một block có width thì `margin: 0 auto` vẫn chạy. Trong flex container, `margin: auto` trên item căn giữa cả hai chiều vì margin auto ăn hết phần dư mỗi bên. Với phần tử position absolute thì dùng `top: 50%; left: 50%; transform: translate(-50%, -50%)`, hoặc `inset: 0; margin: auto` khi phần tử có kích thước xác định. Lưu ý căn dọc chỉ có ý nghĩa khi container cao hơn nội dung.
:::
:::en
The most common way: give the parent `display: flex; justify-content: center; align-items: center;`. With Grid it's even shorter: `display: grid; place-items: center;`. To center a block with a width horizontally, `margin: 0 auto` still works. Inside a flex container, `margin: auto` on the item centers it both ways because auto margins absorb the free space on each side. For an absolutely positioned element, use `top: 50%; left: 50%; transform: translate(-50%, -50%)`, or `inset: 0; margin: auto` when it has a defined size. Vertical centering only means something when the container is taller than its content.
:::

</details>

<details>
<summary>Q3. flex: 1 nghĩa là gì, khác flex: auto thế nào? / What does flex: 1 mean, and how does it differ from flex: auto?</summary>

:::vi
`flex: 1` là `flex-grow: 1`, `flex-shrink: 1`, `flex-basis: 0%`. Basis bằng 0 nên toàn bộ không gian là phần dư, chia đều theo grow, vì vậy các item `flex: 1` rộng bằng nhau bất kể nội dung (miễn là không chạm min-content). `flex: auto` có basis `auto`: item bắt đầu từ kích thước nội dung rồi mới chia phần dư. Ví dụ container 600px, hai item nội dung 50px và 250px: `flex: 1` cho 300 và 300, `flex: auto` cho 200 và 400.
:::
:::en
`flex: 1` is `flex-grow: 1`, `flex-shrink: 1`, `flex-basis: 0%`. With a zero basis all the space counts as leftover and is split by grow, so `flex: 1` items are equally wide regardless of content (as long as they don't hit their min-content). `flex: auto` has basis `auto`: items start at their content size and then share the leftover. For example, a 600px container with items whose content is 50px and 250px: `flex: 1` gives 300 and 300, `flex: auto` gives 200 and 400.
:::

</details>

<details>
<summary>Q4. Tính kích thước: container 400px, hai item basis 300px và 200px, cùng flex-shrink 1 / Compute: a 400px container, two items with basis 300px and 200px, both flex-shrink 1</summary>

:::vi
Thiếu 100px. Flexbox co theo hệ số có trọng số `shrink × basis`: 300 và 200, tổng 500. Item đầu co 100 × 300/500 = 60px, còn 240px; item sau co 40px, còn 160px. Cả hai cùng mất 20% kích thước gốc chứ không phải mỗi cái 50px. Lý do thiết kế: co theo tỉ lệ để item nhỏ không bị bóp về 0 trong khi item lớn gần như không đổi. Nếu một item có `min-width` lớn hơn kết quả, nó bị giữ ở min-width và item còn lại phải co phần chênh.
:::
:::en
There's 100px of overflow. Flexbox shrinks by the weighted factor `shrink × basis`: 300 and 200, total 500. The first item shrinks by 100 × 300/500 = 60px, ending at 240px; the second shrinks by 40px, ending at 160px. Both lose 20% of their original size, not 50px each. The design reason: proportional shrinking stops small items being squashed to zero while large ones barely change. If one item's `min-width` is larger than its result, it's held at that minimum and the other item absorbs the difference.
:::

</details>

<details>
<summary>Q5. Đơn vị fr là gì? auto-fill khác auto-fit thế nào? / What is the fr unit? How do auto-fill and auto-fit differ?</summary>

:::vi
`fr` là một phần của không gian còn lại trong grid container, sau khi trừ track cố định, track theo nội dung và gap. `200px 1fr 2fr` trong 1000px với gap 20px: còn 760px, 1fr ≈ 253px, cột ba ≈ 507px. Lưu ý `1fr` có mức tối thiểu là min-content, nên muốn cột luôn đều thì dùng `minmax(0, 1fr)`. Với `repeat(auto-fill, minmax(200px, 1fr))`, trình duyệt tạo nhiều cột nhất có thể với mỗi cột tối thiểu 200px. Khi số item ít hơn số cột, `auto-fill` giữ các cột trống nên item vẫn hẹp, còn `auto-fit` gập các cột trống về 0 nên các item giãn ra lấp đầy hàng. Khi item đủ nhiều, hai cái giống nhau.
:::
:::en
`fr` is a share of the remaining space in the grid container, after fixed tracks, content-sized tracks and gaps are subtracted. `200px 1fr 2fr` in 1000px with a 20px gap: 760px remain, 1fr ≈ 253px, the third column ≈ 507px. Note that `1fr` has a min-content minimum, so for columns that are always equal use `minmax(0, 1fr)`. With `repeat(auto-fill, minmax(200px, 1fr))`, the browser creates as many columns as fit, each at least 200px. When there are fewer items than columns, `auto-fill` keeps the empty columns so items stay narrow, while `auto-fit` collapses them to 0 so items stretch to fill the row. With enough items, the two behave the same.
:::

</details>

<details>
<summary>Q6. Bạn sẽ làm layout này thế nào? Header, sidebar 250px, nội dung, footer luôn ở đáy / How would you build this: header, 250px sidebar, content, footer pinned to the bottom?</summary>

:::vi
Tôi dùng Grid cho khung: `grid-template-columns: 250px 1fr`, `grid-template-rows: auto 1fr auto`, và `grid-template-areas` để header, footer trải hai cột, sidebar và main ở giữa. Đặt `min-height: 100vh` cho container; hàng giữa là `1fr` nên nó nhận toàn bộ chiều cao dư và đẩy footer xuống đáy kể cả khi nội dung ít. Tôi thêm `min-width: 0` cho main để bảng hoặc code dài không đẩy tràn cột. Trên mobile, media query đổi thành một cột và chuyển sidebar xuống dưới hoặc vào menu. Bên trong header dùng Flexbox để dàn logo và menu.
:::
:::en
I'd use Grid for the shell: `grid-template-columns: 250px 1fr`, `grid-template-rows: auto 1fr auto`, and `grid-template-areas` so the header and footer span both columns, with sidebar and main in between. Give the container `min-height: 100vh`; the middle row is `1fr`, so it takes all the spare height and pushes the footer to the bottom even with little content. I'd add `min-width: 0` to main so long tables or code don't overflow the column. On mobile, a media query switches to one column and moves the sidebar below or into a menu. Inside the header, Flexbox lays out the logo and nav.
:::

</details>

:::vi
## 14. Tóm tắt

- `display: flex`/`grid` tạo formatting context mới; chỉ **con trực tiếp** thành item.
- Flexbox một chiều: justify = trục chính, align = trục phụ; đổi `flex-direction` là đổi trục.
- Thuật toán Flexbox: basis → free space → grow chia theo `flex-grow`, shrink chia theo `flex-shrink × basis` → đóng băng ở min/max → phần dư cho margin auto và `justify-content`.
- Flex item có `min-width: auto` ≈ min-content; dùng `min-width: 0` (hoặc `min-height: 0`) khi bị tràn.
- Grid: track cố định trước, track theo nội dung sau, `fr` chia phần còn lại sau gap; `1fr` = `minmax(auto, 1fr)`.
- Auto-placement đi theo DOM, sparse để lại lỗ, `dense` lấp lỗ nhưng lệch thứ tự.
- `repeat(auto-fill | auto-fit, minmax(...))` cho lưới responsive không cần media query; chọn Grid cho khung, Flexbox cho thành phần.
:::
:::en
## 14. Summary

- `display: flex`/`grid` creates a new formatting context; only **direct children** become items.
- Flexbox is one-dimensional: justify = main axis, align = cross axis; changing `flex-direction` changes the axes.
- The Flexbox algorithm: basis → free space → grow by `flex-grow`, shrink by `flex-shrink × basis` → freeze at min/max → leftover to auto margins and `justify-content`.
- Flex items have `min-width: auto` ≈ min-content; use `min-width: 0` (or `min-height: 0`) when they overflow.
- Grid: fixed tracks first, content tracks next, `fr` splits what's left after gaps; `1fr` = `minmax(auto, 1fr)`.
- Auto-placement follows DOM order; sparse leaves holes, `dense` fills them but breaks order.
- `repeat(auto-fill | auto-fit, minmax(...))` gives responsive grids without media queries; use Grid for structure, Flexbox for components.
:::
