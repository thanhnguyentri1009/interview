---
title_vi: CSS box model, selector, specificity
title_en: CSS box model, selectors, specificity
summary_vi: "Vì sao đặt width 200px mà phần tử lại rộng 250px? Vì sao CSS viết sau mà không ăn? Bài này đi từng bước qua cách trình duyệt tạo hộp và tính kích thước, quy tắc margin collapsing, cách selector được so khớp từ phải sang trái, và thuật toán cascade: nguồn gốc, !important, layer, specificity, thứ tự."
summary_en: "Why does a 200px-wide element end up 250px wide? Why doesn't the rule you wrote last win? This walks step by step through how the browser builds boxes and computes their size, the margin collapsing rules, how selectors are matched right to left, and the cascade algorithm: origin, !important, layers, specificity, order."
tags: css, fundamentals, interview
---

:::vi
## 1. Vấn đề

Hai câu hỏi mà gần như ai mới học CSS cũng từng gặp:

1. "Tôi đặt `width: 200px`, thêm `padding: 20px` và `border: 5px`, sao phần tử lại rộng 250px và vỡ layout?"
2. "Tôi viết `.title { color: red }` ở cuối file, sao chữ vẫn xanh?"

Câu thứ nhất là chuyện **box model**: trình duyệt tính kích thước phần tử như thế nào. Câu thứ hai là chuyện **cascade và specificity**: khi nhiều rule cùng nhắm vào một phần tử, rule nào thắng.

Cả hai câu hỏi đều có chung một gốc: CSS không phải là "lệnh" chạy từ trên xuống như JavaScript. CSS là một tập **khai báo** (declaration), và trình duyệt có một **thuật toán cố định** để biến các khai báo đó thành giá trị cuối cùng rồi thành hình chữ nhật trên màn hình. Khi bạn hiểu thuật toán, bạn sẽ ngừng "thêm `!important` cho chắc" và bắt đầu đoán đúng CSS sẽ chạy ra sao trước khi mở trình duyệt.
:::
:::en
## 1. The problem

Two questions almost everyone hits when learning CSS:

1. "I set `width: 200px`, added `padding: 20px` and `border: 5px`, so why is the element 250px wide and breaking my layout?"
2. "I wrote `.title { color: red }` at the end of the file, so why is the text still blue?"

The first is about the **box model**: how the browser computes an element's size. The second is about the **cascade and specificity**: when several rules target the same element, which one wins.

Both questions share a root cause: CSS isn't a list of "commands" executed top to bottom like JavaScript. CSS is a set of **declarations**, and the browser has a **fixed algorithm** that turns those declarations into final values and then into rectangles on screen. Once you understand the algorithm, you stop "adding `!important` just in case" and start predicting what CSS will do before you open the browser.
:::

:::vi
## 2. Từ HTML tới hộp: trình duyệt làm gì, theo thứ tự nào

Trước khi nói về box model, cần biết box model nằm ở đâu trong quá trình trình duyệt hiển thị trang. Rút gọn lại, có các bước sau:

1. **Parse HTML thành DOM**: cây các phần tử.
2. **Parse CSS thành CSSOM**: danh sách các rule, mỗi rule gồm selector và các khai báo.
3. **Style resolution (tính style)**: với từng phần tử trong DOM, trình duyệt tìm mọi rule có selector khớp với phần tử đó (selector matching), rồi chạy **cascade** để chọn ra một giá trị duy nhất cho từng thuộc tính. Thuộc tính nào không có khai báo nào thì lấy giá trị kế thừa từ cha (nếu là thuộc tính kế thừa) hoặc giá trị mặc định ban đầu (initial value). Kết quả là **computed style** của phần tử.
4. **Layout**: dựa trên computed style, trình duyệt tạo ra các **box** (hộp) và tính vị trí, kích thước của từng hộp. Đây là lúc box model được áp dụng: `width`, `padding`, `border`, `margin` được quy ra pixel.
5. **Paint và composite**: tô màu nền, viền, chữ vào đúng các hình chữ nhật đã tính, rồi ghép thành khung hình.

Như vậy câu hỏi "rule nào thắng" được trả lời ở **bước 3**, còn câu hỏi "hộp rộng bao nhiêu" được trả lời ở **bước 4**. Hai bài toán tách biệt: bước 3 không biết gì về pixel, bước 4 chỉ nhận giá trị đã chốt từ bước 3. Chi tiết toàn bộ quy trình có trong bài [critical rendering path](#/frontend/middle/browser-rendering).
:::
:::en
## 2. From HTML to boxes: what the browser does, and in what order

Before the box model itself, it helps to see where it sits in the rendering process. Simplified, the steps are:

1. **Parse HTML into the DOM**: a tree of elements.
2. **Parse CSS into the CSSOM**: a list of rules, each with a selector and declarations.
3. **Style resolution**: for each element in the DOM, the browser finds every rule whose selector matches it (selector matching), then runs the **cascade** to pick one value for each property. A property with no declaration takes the parent's value (if it's an inherited property) or its initial value. The result is the element's **computed style**.
4. **Layout**: from the computed style, the browser generates **boxes** and computes each box's position and size. This is where the box model applies: `width`, `padding`, `border` and `margin` are resolved into pixels.
5. **Paint and composite**: fill backgrounds, borders and text into the computed rectangles, then assemble the frame.

So "which rule wins" is answered in **step 3**, and "how wide is the box" in **step 4**. They're separate problems: step 3 knows nothing about pixels, and step 4 only receives the values step 3 settled on. The full process is covered in [the critical rendering path](#/frontend/middle/browser-rendering).
:::

```mermaid
flowchart LR
    HTML["HTML"] --> DOM["DOM tree"]
    CSS["CSS files, style tags, inline styles"] --> CSSOM["CSSOM rules"]
    DOM --> SR["Style resolution: selector matching + cascade + inheritance"]
    CSSOM --> SR
    SR --> CS["Computed style per element"]
    CS --> L["Layout: generate boxes, apply box model, compute px"]
    L --> P["Paint and composite"]
```

:::vi
## 3. Box model: bốn lớp của một hộp

Ở bước layout, mỗi phần tử (trừ phần tử có `display: none`) tạo ra ít nhất một **hộp chữ nhật** gồm bốn lớp, từ trong ra ngoài:

- **Content**: vùng chứa nội dung thật (chữ, ảnh, hộp con). `width`/`height` mặc định áp vào vùng này.
- **Padding**: khoảng đệm giữa content và border. Nền (`background`) của phần tử mặc định phủ tới hết mép ngoài của border, nên padding luôn có màu nền.
- **Border**: đường viền, có độ dày thật và chiếm chỗ thật.
- **Margin**: khoảng cách bên ngoài, đẩy các hộp khác ra. Margin luôn trong suốt, không bao giờ có màu nền.

Mỗi lớp có bốn cạnh (top, right, bottom, left) độc lập, nên `padding: 10px 20px` nghĩa là trên dưới 10px, trái phải 20px. Một chi tiết hay bị hỏi: **`outline` không thuộc box model**. Outline được vẽ đè lên ngoài border nhưng không chiếm chỗ, nên bật outline khi focus không làm layout nhảy, còn đổi độ dày border thì có.

Một chi tiết nữa ít người biết: **padding và margin theo phần trăm luôn tính theo chiều rộng của containing block** (thường là phần tử cha), kể cả `padding-top` và `margin-bottom`. Thiết kế này cho phép tạo hộp giữ tỷ lệ bằng `padding-top: 56.25%` (tỷ lệ 16:9) trước khi có thuộc tính `aspect-ratio`.
:::
:::en
## 3. The box model: four layers of a box

During layout, each element (except one with `display: none`) generates at least one **rectangular box** with four layers, from inside out:

- **Content**: the area holding the actual content (text, images, child boxes). `width`/`height` apply here by default.
- **Padding**: space between content and border. The element's `background` extends to the outer edge of the border by default, so padding always shows the background.
- **Border**: the border line, which has real thickness and takes real space.
- **Margin**: outer space that pushes other boxes away. Margin is always transparent and never shows the background.

Each layer has four independent sides (top, right, bottom, left), so `padding: 10px 20px` means 10px top and bottom, 20px left and right. A detail interviewers like: **`outline` is not part of the box model**. An outline is drawn outside the border but takes no space, so showing a focus outline doesn't shift the layout, while changing border thickness does.

Another lesser-known detail: **percentage padding and margin are always resolved against the containing block's width** (usually the parent), even `padding-top` and `margin-bottom`. That design is what allowed aspect-ratio boxes with `padding-top: 56.25%` (16:9) before the `aspect-ratio` property existed.
:::

```mermaid
flowchart TB
    subgraph M["Margin (transparent, pushes neighbours away)"]
        subgraph B["Border (takes space, painted)"]
            subgraph P["Padding (shows background)"]
                C["Content: width x height under content-box"]
            end
        end
    end
```

:::vi
## 4. Trình duyệt tính chiều rộng như thế nào

### 4.1. Phương trình chiều ngang

Với một block trong normal flow (luồng bình thường), chuẩn CSS yêu cầu tổng bảy giá trị theo chiều ngang phải **bằng đúng chiều rộng content của containing block**:

`margin-left + border-left + padding-left + width + padding-right + border-right + margin-right = chiều rộng containing block`

Trình duyệt giải phương trình này theo từng bước:

1. Quy mọi giá trị ra pixel: `%` tính theo chiều rộng containing block, `em` theo font-size, v.v.
2. Nếu `width: auto` (mặc định của block), `width` là ẩn số: nó nhận **toàn bộ phần còn lại** sau khi trừ margin, border, padding. Đây là lý do một `div` mặc định "tự giãn hết chiều ngang".
3. Nếu `width` có giá trị cụ thể và cả hai margin trái phải là `auto`, phần dư chia đều cho hai bên. Đây chính là cơ chế của `margin: 0 auto` để căn giữa.
4. Nếu mọi giá trị đều cụ thể và tổng không khớp (gọi là over-constrained), trình duyệt bỏ qua giá trị `margin-right` (trong văn bản trái sang phải) và tính lại nó cho khớp.

### 4.2. box-sizing quyết định `width` đo cái gì

- `content-box` (mặc định): `width` chỉ là vùng content. Chiều rộng hiển thị = width + padding trái phải + border trái phải.
- `border-box`: `width` là khoảng từ mép ngoài border bên trái tới mép ngoài border bên phải. Trình duyệt **trừ ngược** padding và border ra để có chiều rộng content.

Đi qua ví dụ `width: 200px; padding: 20px; border: 5px solid; margin: 16px`, trong một container rộng 600px. Bảng dưới đây ghi giá trị trình duyệt tính ra ở từng bước.
:::
:::en
## 4. How the browser computes width

### 4.1. The horizontal equation

For a block in normal flow, the CSS spec requires the seven horizontal values to add up to **exactly the containing block's content width**:

`margin-left + border-left + padding-left + width + padding-right + border-right + margin-right = containing block width`

The browser solves this step by step:

1. Resolve every value to pixels: `%` against the containing block's width, `em` against font-size, and so on.
2. If `width: auto` (the default for blocks), `width` is the unknown: it takes **everything left over** after margins, borders and padding. That's why a plain `div` "stretches across the whole width".
3. If `width` has a definite value and both left and right margins are `auto`, the leftover space is split equally between them. That's exactly how `margin: 0 auto` centres a block.
4. If every value is definite and the sum doesn't match (called over-constrained), the browser ignores the specified `margin-right` (in left-to-right text) and recomputes it to make the equation hold.

### 4.2. box-sizing decides what `width` measures

- `content-box` (default): `width` is only the content area. Rendered width = width + left/right padding + left/right border.
- `border-box`: `width` spans from the outer edge of the left border to the outer edge of the right border. The browser **subtracts** padding and border to get the content width.

Walk through `width: 200px; padding: 20px; border: 5px solid; margin: 16px` inside a 600px-wide container. The table shows what the browser computes at each step.
:::

| Bước / Step | content-box | border-box |
|---|---|---|
| `width` khai báo / declared | 200px = content | 200px = border + padding + content |
| Padding trái + phải / left + right padding | +40px | đã nằm trong 200 / already inside 200 |
| Border trái + phải / left + right border | +10px | đã nằm trong 200 / already inside 200 |
| Chiều rộng content / content width | 200px | 200 − 40 − 10 = **150px** |
| Chiều rộng hiển thị (border box) / rendered (border box) | 200 + 40 + 10 = **250px** | **200px** |
| Margin trái + phải / left + right margin | +32px (ngoài / outside) | +32px (ngoài / outside) |
| Chỗ chiếm trong container / space used in container | 282px | 232px |
| `margin-right` thực tế (over-constrained) / actual `margin-right` | 600 − 16 − 250 = 334px | 600 − 16 − 200 = 384px |

:::vi
Dòng cuối minh họa bước 4 của phương trình: bạn khai báo `margin-right: 16px`, nhưng vì `width` cố định và tổng không bằng 600px, trình duyệt tự nới `margin-right` ra cho khớp. Bạn không thấy điều này vì margin trong suốt, nhưng DevTools (tab Computed) sẽ hiện đúng con số.

### 4.3. Vì sao `border-box` thắng thế

Hãy xét bài toán kinh điển: hai cột `width: 50%` cạnh nhau, mỗi cột có `padding: 16px`. Với `content-box`, mỗi cột rộng 50% + 32px, tổng vượt 100%, cột thứ hai rớt xuống dòng. Muốn sửa phải viết `width: calc(50% - 32px)`, và mỗi lần đổi padding lại phải sửa `calc`. Với `border-box`, 50% là 50%, padding nằm bên trong. Vì vậy hầu hết dự án đặt `border-box` cho mọi phần tử ngay từ đầu.

Hai giới hạn cần nhớ của `border-box`:
- **Margin không bao giờ nằm trong `width`**, kể cả với `border-box`.
- Nếu padding + border lớn hơn `width` (ví dụ `width: 20px; padding: 20px`), content không thể âm: nó bị kẹp về 0 và hộp vẫn rộng bằng padding + border, tức 40px.

`height` theo đúng quy tắc tương tự, với một khác biệt: `height: auto` không lấy phần còn lại của cha mà **co theo nội dung** (tổng chiều cao các dòng và hộp con). Đó là lý do `height: 100%` thường "không ăn": nếu cha có `height: auto`, phần trăm không có gì để tính theo và bị coi như `auto`.
:::
:::en
The last row illustrates step 4 of the equation: you declared `margin-right: 16px`, but since `width` is fixed and the total doesn't equal 600px, the browser stretches `margin-right` to make it fit. You don't see this because margins are transparent, but DevTools (the Computed tab) shows the real number.

### 4.3. Why `border-box` won

Take the classic problem: two `width: 50%` columns side by side, each with `padding: 16px`. With `content-box`, each column is 50% + 32px, the total exceeds 100%, and the second column wraps to the next line. The fix is `width: calc(50% - 32px)`, and every padding change means editing the `calc`. With `border-box`, 50% means 50% and padding lives inside. That's why most projects set `border-box` on every element up front.

Two limits of `border-box` to remember:
- **Margin is never part of `width`**, even with `border-box`.
- If padding + border exceeds `width` (e.g. `width: 20px; padding: 20px`), the content can't go negative: it's clamped to 0 and the box is still as wide as padding + border, i.e. 40px.

`height` follows the same rules with one difference: `height: auto` doesn't take the parent's remaining space; it **shrinks to fit the content** (the total height of lines and child boxes). That's why `height: 100%` often "does nothing": if the parent has `height: auto`, the percentage has nothing definite to resolve against and is treated as `auto`.
:::

```css
/* The common reset used in most projects.
   Pseudo-elements are listed explicitly because * does not match them. */
*,
*::before,
*::after {
  box-sizing: border-box;
}

.card {
  width: 200px;
  padding: 20px;
  border: 5px solid #333;
  margin: 16px;
  /* content-box: rendered width 250px (content 200px)
     border-box:  rendered width 200px (content 150px)
     margin adds 16px outside in both cases */
}

.centered {
  width: 600px;
  margin: 0 auto; /* leftover horizontal space split equally between both margins */
}

.ratio-16-9 {
  padding-top: 56.25%; /* % of the containing block's WIDTH, even for padding-top */
}
```

:::vi
## 5. Block, inline và inline-block: hộp nằm trong dòng chữ thế nào

Giá trị `display` quyết định phần tử tạo ra loại hộp nào, và loại hộp quyết định box model được áp dụng ra sao.

**Block** (`div`, `p`, `h1`, `section`): hộp block được xếp **chồng dọc** trong block formatting context của cha. Mỗi hộp bắt đầu ở dòng mới, chiều rộng theo phương trình ở mục 4, nhận đủ `width`, `height`, margin, padding.

**Inline** (`span`, `a`, `strong`): hộp inline không xếp chồng mà được **cắt thành các mảnh nằm trong line box** (hộp dòng). Trình duyệt làm như sau:
1. Rải chữ và các hộp inline lần lượt từ trái sang phải.
2. Hết chiều ngang thì ngắt sang line box mới. Một `span` dài có thể bị cắt thành nhiều mảnh trên nhiều dòng, nên khái niệm "chiều rộng của span" không có nghĩa: đó là lý do **`width` và `height` bị bỏ qua**.
3. Chiều cao mỗi line box được tính từ `line-height` của nội dung trên dòng đó, **không** từ padding hay margin dọc của hộp inline.

Hệ quả: padding và border dọc của `span` vẫn được **vẽ ra** (nền có thể tràn đè lên dòng trên, dòng dưới) nhưng không đẩy các dòng khác ra xa. Margin trái phải thì có tác dụng bình thường vì nó nằm cùng hướng với dòng chữ.

**Inline-block**: từ bên ngoài, nó được đặt vào line box như một "chữ" lớn; từ bên trong, nó là một hộp block đầy đủ. Vì nguyên khối không bị cắt, nó nhận đủ `width`, `height`, padding, margin, và chiều cao của nó **có** đẩy line box cao lên. Hay dùng cho nút, badge. Lưu ý: vì inline-block nằm trong dòng chữ, khoảng trắng (dấu cách, xuống dòng) giữa các thẻ trong HTML hiện ra thành một khoảng hở nhỏ giữa các hộp.
:::
:::en
## 5. Block, inline and inline-block: how boxes sit in lines of text

The `display` value decides what kind of box an element generates, and the kind of box decides how the box model applies.

**Block** (`div`, `p`, `h1`, `section`): block boxes are **stacked vertically** in the parent's block formatting context. Each starts on a new line, its width follows the equation in section 4, and it respects `width`, `height`, margin and padding.

**Inline** (`span`, `a`, `strong`): inline boxes aren't stacked; they're **split into fragments placed in line boxes**. The browser does this:
1. Lay out text and inline boxes left to right.
2. When the horizontal space runs out, break onto a new line box. A long `span` can be split into fragments across several lines, so "the width of the span" isn't meaningful: that's why **`width` and `height` are ignored**.
3. Each line box's height comes from the `line-height` of the content on that line, **not** from the vertical padding or margin of inline boxes.

Consequence: a `span`'s vertical padding and border are still **painted** (the background may overlap the lines above and below) but they don't push other lines away. Horizontal margins work normally because they run in the same direction as the text.

**Inline-block**: from outside, it's placed in the line box like one big "character"; from inside, it's a full block box. Because it's never split, it respects `width`, `height`, padding and margin, and its height **does** make the line box taller. Common for buttons and badges. Note: since inline-block lives in a line of text, whitespace (spaces, newlines) between tags in the HTML shows up as a small gap between the boxes.
:::

:::vi
## 6. Margin collapsing: khi 20 + 30 = 30

### 6.1. Hiện tượng và lý do tồn tại

**Margin dọc của các block trong normal flow có thể gộp (collapse) thành một**, lấy giá trị lớn hơn thay vì cộng. Đoạn văn có `margin-bottom: 20px` theo sau bởi đoạn có `margin-top: 30px` thì cách nhau **30px**, không phải 50px.

Vì sao CSS lại thiết kế như vậy? Vì CSS sinh ra để trình bày văn bản. Trình duyệt đặt sẵn `margin: 1em 0` cho mỗi `p`. Nếu margin cộng dồn, khoảng giữa hai đoạn sẽ là 2em, gấp đôi khoảng ở đầu và cuối bài. Collapsing làm khoảng cách giữa các đoạn luôn đều nhau, dù đoạn nào có margin bao nhiêu.

### 6.2. Ba trường hợp margin gộp

1. **Hai block anh em liền kề**: margin-bottom của phần tử trên gộp với margin-top của phần tử dưới.
2. **Cha và con đầu tiên (hoặc cuối cùng)**: nếu giữa margin-top của cha và margin-top của con đầu tiên không có gì ngăn cách (không padding, không border, không nội dung inline), hai margin gộp lại và margin của con **"lòi" ra ngoài cha**. Đây là lỗi kinh điển: đặt `margin-top` cho tiêu đề bên trong một thẻ card, nhưng cả card bị đẩy xuống thay vì tiêu đề.
3. **Block rỗng**: một block không có chiều cao, padding, border, nội dung thì margin-top và margin-bottom của chính nó gộp với nhau.

### 6.3. Cách tính giá trị gộp

- Tất cả dương: lấy **lớn nhất**. 20 và 30 thành 30.
- Có giá trị âm: lấy **dương lớn nhất cộng với âm nhỏ nhất** (âm có trị tuyệt đối lớn nhất). 30 và −10 thành 20.
- Tất cả âm: lấy âm nhỏ nhất. −10 và −25 thành −25.

### 6.4. Cái gì chặn margin collapsing

Collapsing chỉ xảy ra giữa margin **dọc**, của các hộp **block**, trong cùng một **block formatting context (BFC)**. Phá bất kỳ điều kiện nào là hết gộp:
- Thêm padding hoặc border vào cha (chặn trường hợp 2).
- Cho cha tạo BFC mới: `display: flow-root` (cách sạch nhất, sinh ra cho đúng mục đích này), `overflow` khác `visible`, float, `position: absolute/fixed`, `display: inline-block`.
- Cho cha là flex hoặc grid container: item của flex/grid **không bao giờ** gộp margin với nhau hay với container.
- Margin ngang không bao giờ gộp.

Sơ đồ dưới đây là cách trình duyệt "quyết định" hai margin có gộp hay không.
:::
:::en
## 6. Margin collapsing: when 20 + 30 = 30

### 6.1. The behaviour and why it exists

**Vertical margins of blocks in normal flow can collapse into one**, taking the larger value instead of adding up. A paragraph with `margin-bottom: 20px` followed by one with `margin-top: 30px` ends up **30px** apart, not 50px.

Why design CSS this way? Because CSS was born to style documents. Browsers give every `p` a default `margin: 1em 0`. If margins added up, the gap between two paragraphs would be 2em, double the gap at the start and end of the article. Collapsing keeps paragraph spacing even, whatever margins each one has.

### 6.2. The three cases where margins collapse

1. **Adjacent sibling blocks**: the upper element's margin-bottom collapses with the lower element's margin-top.
2. **Parent and first (or last) child**: if nothing separates the parent's margin-top from its first child's margin-top (no padding, no border, no inline content), they collapse and the child's margin **leaks out of the parent**. This is the classic bug: you put `margin-top` on a heading inside a card, and the whole card moves down instead of the heading.
3. **Empty blocks**: a block with no height, padding, border or content has its own top and bottom margins collapse together.

### 6.3. How the collapsed value is computed

- All positive: take the **largest**. 20 and 30 become 30.
- Some negative: take **the largest positive plus the most negative**. 30 and −10 become 20.
- All negative: take the most negative. −10 and −25 become −25.

### 6.4. What prevents collapsing

Collapsing only happens between **vertical** margins of **block** boxes in the same **block formatting context (BFC)**. Break any condition and it stops:
- Add padding or a border to the parent (stops case 2).
- Make the parent establish a new BFC: `display: flow-root` (the cleanest option, created for exactly this), `overflow` other than `visible`, floats, `position: absolute/fixed`, `display: inline-block`.
- Make the parent a flex or grid container: flex/grid items **never** collapse margins with each other or with the container.
- Horizontal margins never collapse.

The diagram below is how the browser "decides" whether two margins collapse.
:::

```mermaid
flowchart TD
    A["Two margins touch"] --> B{"Both vertical?"}
    B -- "No" --> N["Add up, no collapse"]
    B -- "Yes" --> C{"Both boxes are blocks in normal flow?"}
    C -- "No: flex/grid item, float, absolute" --> N
    C -- "Yes" --> D{"Separated by padding, border, content or a new BFC?"}
    D -- "Yes" --> N
    D -- "No" --> E{"Any negative margin?"}
    E -- "No" --> F["Collapse to the largest value"]
    E -- "Yes" --> G["Collapse to largest positive + most negative"]
```

```html
<style>
  .card { background: #eee; }          /* no padding, no border */
  .card h2 { margin-top: 24px; }       /* leaks out: the CARD moves down 24px */

  .card--fixed { display: flow-root; } /* new BFC: the h2's margin stays inside */
</style>

<div class="card"><h2>Title</h2></div>
<div class="card card--fixed"><h2>Title</h2></div>
```

:::vi
## 7. Selector và cách trình duyệt so khớp

**Selector** là cách chọn phần tử để áp style. Các loại cần nắm nằm trong bảng dưới đây.
:::
:::en
## 7. Selectors and how browsers match them

A **selector** picks which elements a style applies to. The kinds to know are in the table below.
:::

| Selector | Ví dụ / Example | Chọn gì / Matches |
|---|---|---|
| Type | `p` | Mọi thẻ `p` / Every `p` |
| Class | `.btn` | Phần tử có class `btn` / Elements with class `btn` |
| ID | `#header` | Phần tử có id `header` / The element with id `header` |
| Attribute | `input[type="email"]` | Theo thuộc tính / By attribute |
| Universal | `*` | Mọi phần tử / Everything |
| Descendant | `nav a` | `a` nằm bất kỳ đâu trong `nav` / `a` anywhere inside `nav` |
| Child | `ul > li` | `li` là con trực tiếp / Direct children only |
| Adjacent sibling | `h2 + p` | `p` ngay sau `h2` / `p` immediately after `h2` |
| General sibling | `h2 ~ p` | Mọi `p` sau `h2` cùng cha / All later `p` siblings |
| Pseudo-class | `a:hover`, `li:nth-child(2)`, `input:focus` | Theo trạng thái/vị trí / By state or position |
| Pseudo-element | `p::first-line`, `.icon::before` | Một phần ảo của phần tử / A virtual part of an element |

:::vi
### 7.1. Pseudo-class và pseudo-element

- **Pseudo-class** (một dấu `:`) chọn phần tử **có thật** khi nó ở một trạng thái hay vị trí: `:hover`, `:focus`, `:checked`, `:disabled`, `:first-child`, `:not(...)`.
- **Pseudo-element** (hai dấu `::`) tạo ra hoặc chọn **một phần không có trong DOM**: `::before`, `::after`, `::placeholder`, `::selection`. `::before`/`::after` tạo một hộp con ảo ở đầu/cuối nội dung của phần tử, và chỉ hiện ra khi có thuộc tính `content` (kể cả `content: ''`). Vì không có trong DOM, bạn không chọn được chúng bằng `querySelector` và không gắn event listener riêng cho chúng được.

### 7.2. Vì sao so khớp từ phải sang trái

Ở bước style resolution, câu hỏi trình duyệt phải trả lời không phải "selector này chọn những phần tử nào?" mà là "**phần tử này** khớp với những rule nào?". Nó được hỏi cho từng phần tử, mỗi khi DOM hay class thay đổi. Vì vậy trình duyệt đọc selector **từ phải sang trái**. Với `nav ul li a` và một phần tử đang xét:

1. Phần cuối cùng (gọi là **key selector**) là `a`. Phần tử này có phải `a` không? Không thì loại ngay, xong. Phần lớn rule bị loại ở bước này với chi phí rất nhỏ.
2. Nếu đúng là `a`, đi ngược lên tổ tiên tìm một `li`.
3. Tìm thấy `li` thì tiếp tục đi lên từ `li` đó tìm `ul`, rồi tìm `nav`.
4. Đi tới gốc cây mà không tìm đủ thì rule không khớp.

Nếu đọc từ trái sang phải, trình duyệt phải bắt đầu từ mọi `nav` rồi duyệt xuống toàn bộ cây con, rất tốn kém khi đa số rule thực ra không liên quan tới phần tử đang xét. Ngoài ra trình duyệt còn đánh chỉ mục rule theo key selector (rule kết thúc bằng class nào, id nào, thẻ nào) để chỉ thử những rule có khả năng khớp.

Bài học thực tế: key selector càng cụ thể (một class) thì càng ít ứng viên phải kiểm tra. Nhưng với trình duyệt hiện đại, chênh lệch hiệu năng giữa các selector thông thường hiếm khi đáng kể. Lý do chính để giữ selector ngắn và dựa trên class là **dễ đọc, dễ ghi đè và không phụ thuộc cấu trúc HTML**.
:::
:::en
### 7.1. Pseudo-classes and pseudo-elements

- A **pseudo-class** (single `:`) selects a **real** element when it's in some state or position: `:hover`, `:focus`, `:checked`, `:disabled`, `:first-child`, `:not(...)`.
- A **pseudo-element** (double `::`) creates or selects **a part that isn't in the DOM**: `::before`, `::after`, `::placeholder`, `::selection`. `::before`/`::after` generate a virtual child box at the start/end of the element's content, and only render when they have a `content` property (even `content: ''`). Since they aren't in the DOM, you can't select them with `querySelector` or attach event listeners to them.

### 7.2. Why matching goes right to left

During style resolution, the browser's question isn't "which elements does this selector match?" but "which rules does **this element** match?". It asks that for every element, every time the DOM or classes change. So browsers read selectors **right to left**. For `nav ul li a` and the element being styled:

1. The last part (the **key selector**) is `a`. Is this element an `a`? If not, reject it immediately, done. Most rules are rejected at this step, very cheaply.
2. If it is an `a`, walk up the ancestors looking for an `li`.
3. Once an `li` is found, keep walking up from it looking for a `ul`, then a `nav`.
4. Reaching the root without finding them all means the rule doesn't match.

Reading left to right would mean starting from every `nav` and walking down its entire subtree, which is expensive when most rules have nothing to do with the element at hand. Browsers also index rules by key selector (which class, id or tag a rule ends with) so they only try rules that could possibly match.

Practical lesson: a more specific key selector (a class) means fewer candidates to check. But in modern browsers the performance difference between ordinary selectors is rarely significant. The main reasons to keep selectors short and class-based are **readability, easy overriding and independence from HTML structure**.
:::

```mermaid
sequenceDiagram
    participant E as "Element: a.link"
    participant M as "Matcher for: nav ul li a"
    E->>M: style this element
    M->>M: key selector a matches tag? yes
    M->>M: walk up ancestors, find li? yes
    M->>M: keep walking up, find ul? yes
    M->>M: keep walking up, find nav? yes
    M-->>E: rule matches, declarations go to the cascade
    Note over M: A div would be rejected at the first check
```

:::vi
## 8. Cascade: thuật toán chọn khai báo thắng

Sau khi so khớp, một phần tử thường có **nhiều khai báo cho cùng một thuộc tính**, ví dụ năm rule khác nhau cùng đặt `color`. Cascade là thuật toán chọn ra một khai báo duy nhất. Trình duyệt xét các tiêu chí **theo thứ tự**, và chỉ chuyển sang tiêu chí sau khi tiêu chí trước hòa:

1. **Nguồn gốc (origin) và độ quan trọng (`!important`)**. Có ba nguồn: user agent (style mặc định của trình duyệt, ví dụ `h1` to và đậm), user (người dùng tự cấu hình, ví dụ cỡ chữ tối thiểu), và author (CSS của bạn). Thứ tự ưu tiên từ thấp tới cao:
   - user agent thường → user thường → author thường
   - author `!important` → user `!important` → user agent `!important`

   Chú ý nửa sau bị **đảo ngược**. Lý do thiết kế: khai báo thường thì trang web (author) được quyền quyết định giao diện; nhưng khi người dùng cần đảm bảo trải nghiệm (ví dụ người khiếm thị ép cỡ chữ lớn), `!important` của họ phải thắng được trang web. Ngoài ra, giá trị đang chạy của animation CSS đứng trên mọi khai báo thường của author, và giá trị đang chạy của transition đứng trên tất cả.
2. **Inline style** (thuộc tính `style="..."`): trong cùng một mức origin và importance, khai báo inline thắng mọi khai báo đến từ selector.
3. **Cascade layer** (`@layer`): với khai báo thường, layer khai báo **sau** thắng layer khai báo trước, và style **không nằm trong layer nào** thắng mọi layer. Với `!important`, thứ tự này đảo ngược.
4. **Specificity** của selector: cao hơn thì thắng (xem mục 9).
5. **Thứ tự xuất hiện**: tất cả các tiêu chí trên hòa thì khai báo **xuất hiện sau** (trong file, hoặc file được nạp sau) thắng.

Điểm then chốt: specificity chỉ được xét **khi bước 1 đến 3 hòa**. Một selector yếu có `!important` luôn thắng một selector ID không có `!important`. Một rule ở layer sau luôn thắng một rule specificity cao hơn ở layer trước, bất kể specificity. Đây chính là lý do `@layer` ra đời: cho phép xếp thứ tự ưu tiên của cả một nhóm CSS (reset, thư viện, component, utility) mà không phải leo thang specificity.

Nếu sau cascade không có khai báo nào, trình duyệt chuyển sang **defaulting**: thuộc tính kế thừa lấy giá trị của cha, thuộc tính không kế thừa lấy initial value.
:::
:::en
## 8. The cascade: the algorithm that picks the winning declaration

After matching, an element often has **several declarations for the same property**, for example five different rules all setting `color`. The cascade is the algorithm that picks exactly one. The browser checks criteria **in order**, moving on only when the previous criterion is a tie:

1. **Origin and importance (`!important`)**. There are three origins: user agent (the browser's default styles, e.g. big bold `h1`), user (the person's own settings, e.g. a minimum font size), and author (your CSS). From lowest to highest priority:
   - normal user agent → normal user → normal author
   - `!important` author → `!important` user → `!important` user agent

   Note the second half is **reversed**. The design reason: for normal declarations, the site (author) gets to decide the look; but when a user needs to guarantee their experience (e.g. a low-vision user forcing large text), their `!important` must be able to beat the site. On top of that, running CSS animation values sit above all normal author declarations, and running transition values sit above everything.
2. **Inline styles** (the `style="..."` attribute): within the same origin and importance, an inline declaration beats every declaration coming from a selector.
3. **Cascade layers** (`@layer`): for normal declarations, a layer declared **later** beats an earlier one, and styles **not in any layer** beat all layers. For `!important`, this order is reversed.
4. **Specificity** of the selector: higher wins (see section 9).
5. **Order of appearance**: if everything above ties, the declaration that **appears later** (in the file, or in a file loaded later) wins.

The key point: specificity is only consulted **when steps 1 to 3 tie**. A weak selector with `!important` always beats an ID selector without it. A rule in a later layer always beats a higher-specificity rule in an earlier layer, regardless of specificity. That's exactly why `@layer` was introduced: to order whole groups of CSS (reset, libraries, components, utilities) without escalating specificity.

If no declaration remains after the cascade, the browser falls back to **defaulting**: inherited properties take the parent's value, non-inherited ones take their initial value.
:::

```mermaid
flowchart TD
    S["All matching declarations for one property"] --> O{"Origin and importance differ?"}
    O -- "Yes" --> W1["Higher origin/importance tier wins"]
    O -- "No" --> I{"One is an inline style?"}
    I -- "Yes" --> W2["Inline style wins"]
    I -- "No" --> L{"Different cascade layers?"}
    L -- "Yes" --> W3["Later layer wins, unlayered beats layered (reversed for important)"]
    L -- "No" --> SP{"Different specificity?"}
    SP -- "Yes" --> W4["Higher specificity wins"]
    SP -- "No" --> W5["Later in source order wins"]
```

:::vi
## 9. Specificity: cách tính và so sánh

Specificity là bộ ba số **(A, B, C)**, tính riêng cho từng selector:

- **A**: số selector ID (`#id`).
- **B**: số class (`.btn`), attribute (`[type]`) và pseudo-class (`:hover`).
- **C**: số type selector (`div`) và pseudo-element (`::before`).

Quy tắc đặc biệt:
- `*` và các tổ hợp (` `, `>`, `+`, `~`) không cộng điểm.
- `:where(...)` luôn có specificity 0, dù bên trong chứa gì. Rất hữu ích cho thư viện muốn style mặc định dễ bị ghi đè.
- `:is(...)`, `:not(...)`, `:has(...)` không tự tính điểm, mà lấy specificity của **đối số cao nhất** bên trong. `:is(#a, .b)` có specificity (1,0,0) kể cả khi phần tử khớp qua `.b`.

**So sánh**: so A trước, A bằng nhau mới so B, B bằng nhau mới so C. Đây **không phải số thập phân**: (1,0,0) thắng (0,20,0), vì cột A được so trước và không có "nhớ sang cột". Một ID mạnh hơn bất kỳ số lượng class nào.

Đi qua ví dụ dưới đây. Đoạn `p` nằm trong `section#intro` và có class `lead`; ba rule cùng đặt `color`. Bảng sau ghi từng bước trình duyệt đi qua cascade cho thuộc tính `color`.
:::
:::en
## 9. Specificity: how to calculate and compare it

Specificity is a triple **(A, B, C)**, computed per selector:

- **A**: number of ID selectors (`#id`).
- **B**: number of classes (`.btn`), attributes (`[type]`) and pseudo-classes (`:hover`).
- **C**: number of type selectors (`div`) and pseudo-elements (`::before`).

Special rules:
- `*` and combinators (` `, `>`, `+`, `~`) add nothing.
- `:where(...)` always has zero specificity, whatever it contains. Very useful for libraries that want easily overridable defaults.
- `:is(...)`, `:not(...)` and `:has(...)` don't count themselves; they take the specificity of their **most specific argument**. `:is(#a, .b)` has specificity (1,0,0) even when the element matches via `.b`.

**Comparing**: compare A first; only on a tie compare B, then C. It is **not a decimal number**: (1,0,0) beats (0,20,0), because column A is compared first and nothing "carries over". One ID outweighs any number of classes.

Walk through the example below. The `p` sits inside `section#intro` and has class `lead`; three rules all set `color`. The table tracks each step the browser takes through the cascade for `color`.
:::

```css
/* Specificity (A, B, C) */
p                      /* (0, 0, 1) */
.title                 /* (0, 1, 0) */
p.title                /* (0, 1, 1) */
nav .menu a:hover      /* (0, 2, 2) */
#header                /* (1, 0, 0) */
#header .title         /* (1, 1, 0) */
:where(#header) .title /* (0, 1, 0): :where() contributes 0 */
:is(#header, .x) a     /* (1, 0, 1): :is() takes its strongest argument */
```

```html
<style>
  #intro p { color: blue; }      /* rule 1: (1, 0, 1) */
  .lead { color: red; }          /* rule 2: (0, 1, 0), written later but loses */
  p.lead { color: green; }       /* rule 3: (0, 1, 1), still loses to rule 1 */
</style>

<section id="intro">
  <p class="lead">What colour am I?</p> <!-- blue -->
</section>
```

| Bước / Step | Ứng viên còn lại / Candidates left | Lý do / Reason |
|---|---|---|
| Matching | UA default (inherit từ cha / from parent), rule 1, 2, 3 | Cả ba selector đều khớp / all three selectors match |
| 1. Origin, importance | rule 1, 2, 3 | Đều là author thường / all normal author |
| 2. Inline | rule 1, 2, 3 | Không có `style=""` / no inline style |
| 3. Layers | rule 1, 2, 3 | Đều không nằm trong layer / all unlayered |
| 4. Specificity | rule 1 | (1,0,1) > (0,1,1) > (0,1,0), so cột A trước / column A first |
| 5. Source order | không cần / not needed | Đã có người thắng / already decided |
| Kết quả / Result | `color: blue` | |

:::vi
## 10. Kế thừa và các từ khóa toàn cục

Không phải thuộc tính nào cũng được truyền từ cha xuống con. Các thuộc tính liên quan tới **chữ** thường được kế thừa: `color`, `font-family`, `font-size`, `line-height`, `text-align`, `visibility`. Các thuộc tính về **hộp** thì không: `margin`, `padding`, `border`, `width`, `background`. Lý do rất thực tế: muốn đổi font cả trang chỉ cần đặt ở `body`; nhưng nếu `border` cũng kế thừa, đặt viền cho một `div` sẽ làm mọi phần tử con bên trong đều có viền.

Cơ chế cụ thể: kế thừa **chỉ xảy ra ở bước defaulting**, tức là khi cascade không tìm được khai báo nào cho phần tử đó. Vì vậy giá trị kế thừa **luôn thua** bất kỳ rule nào nhắm trực tiếp vào phần tử, kể cả rule của trình duyệt. Ví dụ đặt `body { color: red }` nhưng link vẫn màu xanh: trình duyệt có rule mặc định nhắm thẳng vào `a`, nên `a` có khai báo riêng và không cần kế thừa. Cũng vì cơ chế này mà specificity của rule đặt ở cha (dù là ID) chẳng có ý nghĩa gì với con: con chỉ nhận **giá trị** đã tính của cha, không nhận rule.

Bốn từ khóa dùng được cho mọi thuộc tính:
- `inherit`: lấy giá trị đã tính của cha, kể cả với thuộc tính vốn không kế thừa. Ví dụ `a { color: inherit }`.
- `initial`: lấy initial value theo chuẩn CSS (ví dụ `display: initial` là `inline`, không phải `block` cho `div`).
- `unset`: thuộc tính kế thừa thì như `inherit`, không kế thừa thì như `initial`.
- `revert`: quay về giá trị mà origin thấp hơn sẽ cho (thường là style mặc định của trình duyệt). `div { display: revert }` cho lại `block`.
:::
:::en
## 10. Inheritance and the global keywords

Not every property passes from parent to child. **Text**-related properties are usually inherited: `color`, `font-family`, `font-size`, `line-height`, `text-align`, `visibility`. **Box** properties aren't: `margin`, `padding`, `border`, `width`, `background`. The reason is practical: to change the whole page's font you set it once on `body`; but if `border` were inherited, giving a `div` a border would put a border on every element inside it.

The exact mechanism: inheritance **only happens at the defaulting step**, i.e. when the cascade finds no declaration for that element. That's why an inherited value **always loses** to any rule that targets the element directly, even a browser default. For example, you set `body { color: red }` but links stay blue: the browser has a default rule targeting `a`, so `a` has its own declaration and doesn't need to inherit. It's also why the specificity of a rule on the parent (even an ID) means nothing to the child: the child only receives the parent's computed **value**, not the rule.

Four keywords work on every property:
- `inherit`: take the parent's computed value, even for properties that don't normally inherit. E.g. `a { color: inherit }`.
- `initial`: take the CSS spec's initial value (e.g. `display: initial` is `inline`, not `block`, even on a `div`).
- `unset`: behaves like `inherit` for inherited properties and like `initial` otherwise.
- `revert`: go back to what a lower origin would give (usually the browser default). `div { display: revert }` gives `block` back.
:::

```css
body { color: #222; font-family: system-ui, sans-serif; }

#sidebar { color: red; }   /* strong rule, but only on #sidebar itself */
p { color: green; }        /* targets p directly: beats the INHERITED red */

a { color: inherit; }      /* opt in: links take the surrounding text colour */

/* Cascade layers: order groups once instead of fighting with specificity */
@layer reset, components, utilities;

@layer components {
  #app .btn { padding: 12px; }   /* high specificity, earlier layer */
}
@layer utilities {
  .p-0 { padding: 0; }           /* wins: later layer beats specificity */
}
```

:::vi
## 11. Thực tế

- **Đặt `box-sizing: border-box` toàn cục** ngay từ đầu dự án, nhớ gồm cả `::before`/`::after`.
- **Ưu tiên class**, giữ specificity thấp và đồng đều. Các quy ước như BEM (`.card__title--active`) tồn tại chính là để mọi selector chỉ là một class (0,1,0), khi ghi đè chỉ cần viết sau.
- **Hạn chế ID trong CSS**: ID quá mạnh, muốn ghi đè phải dùng ID khác hoặc `!important`. ID vẫn hữu ích cho anchor link, `label for`, và JavaScript.
- **`!important` là phương án cuối**: hợp lý khi ghi đè style inline của thư viện bên thứ ba, hoặc cho utility class cố ý luôn thắng. Dùng tràn lan sẽ dẫn tới "cuộc chiến `!important`", vì cách duy nhất để thắng một `!important` là một `!important` khác mạnh hơn.
- **Dùng `@layer` khi phải trộn CSS từ nhiều nguồn** (reset, thư viện UI, code của team): xếp thứ tự một lần ở đầu file thay vì tăng specificity.
- **Dùng `gap` thay margin** trong flex/grid để tránh hẳn chuyện margin collapsing và margin thừa ở phần tử cuối.
- **Debug bằng DevTools**: tab Elements → Styles liệt kê các rule khớp theo thứ tự cascade và gạch ngang khai báo bị thua; tab Computed hiện giá trị cuối cùng và sơ đồ box model với số pixel từng lớp. Xem bài [DevTools](#/frontend/fresher/devtools).
- Các công cụ như CSS Modules hay Tailwind giải quyết vấn đề specificity theo cách khác; xem [Viết CSS hiện đại](#/frontend/junior/css-tooling).
:::
:::en
## 11. In practice

- **Set `box-sizing: border-box` globally** at the start of a project, including `::before`/`::after`.
- **Prefer classes**, and keep specificity low and uniform. Conventions like BEM (`.card__title--active`) exist precisely so every selector is a single class (0,1,0) and overriding is just a matter of writing later.
- **Avoid IDs in CSS**: they're too strong, and overriding them needs another ID or `!important`. IDs are still useful for anchor links, `label for`, and JavaScript.
- **`!important` is a last resort**: reasonable for overriding a third-party library's inline styles or for utility classes meant to always win. Spread everywhere, it leads to an "`!important` war", because the only way to beat an `!important` is a stronger `!important`.
- **Use `@layer` when mixing CSS from several sources** (reset, a UI library, the team's code): set the order once at the top instead of raising specificity.
- **Use `gap` instead of margins** in flex/grid to avoid margin collapsing and stray margins on the last item altogether.
- **Debug with DevTools**: Elements → Styles lists matching rules in cascade order and strikes through losing declarations; the Computed tab shows final values and a box model diagram with the pixels of each layer. See [DevTools](#/frontend/fresher/devtools).
- Tools like CSS Modules or Tailwind tackle specificity differently; see [Modern CSS authoring](#/frontend/junior/css-tooling).
:::

:::vi
## 12. Lỗi hay gặp

- Quên padding/border khi tính kích thước với `content-box`, dẫn tới hai cột 50% cộng padding bị rớt dòng.
- Nghĩ `border-box` gồm cả margin.
- Đặt `width`/`height` cho phần tử inline như `span`, `a` rồi thắc mắc sao không ăn: hộp inline bị cắt theo dòng nên không có chiều rộng riêng.
- Đặt `height: 100%` khi cha có `height: auto`.
- Cộng margin dọc và ngạc nhiên vì margin collapsing, đặc biệt là margin của con "lòi" ra ngoài cha.
- Nghĩ rằng rule viết sau luôn thắng, quên mất specificity; hoặc ngược lại, nghĩ specificity luôn quyết định, quên mất `!important`, inline style và layer được xét trước.
- Tính specificity kiểu số thập phân ("11 class thì thắng 1 ID").
- Nghĩ rule có specificity cao ở cha sẽ "truyền" độ ưu tiên cho con qua kế thừa.
- Lồng selector quá sâu (`.page .content .list ul li a`) khiến khó ghi đè và gắn chặt vào cấu trúc HTML.
- Nhầm `:` và `::`, hoặc quên `content: ''` cho `::before`/`::after`.
:::
:::en
## 12. Common mistakes

- Forgetting padding/border when sizing with `content-box`, so two 50% columns plus padding wrap onto separate lines.
- Thinking `border-box` includes margin.
- Setting `width`/`height` on inline elements like `span` or `a` and wondering why nothing happens: inline boxes are split across lines, so they have no width of their own.
- Setting `height: 100%` when the parent has `height: auto`.
- Adding vertical margins together and being surprised by margin collapsing, especially a child's margin leaking out of its parent.
- Believing the later rule always wins, forgetting specificity; or the opposite, believing specificity always decides, forgetting that `!important`, inline styles and layers are checked first.
- Treating specificity as a decimal number ("11 classes beat 1 ID").
- Thinking a high-specificity rule on a parent "passes" its priority to children through inheritance.
- Nesting selectors too deeply (`.page .content .list ul li a`), making them hard to override and tightly coupled to HTML structure.
- Mixing up `:` and `::`, or forgetting `content: ''` on `::before`/`::after`.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Giải thích box model. content-box khác border-box thế nào? / Explain the box model. How do content-box and border-box differ?</summary>

:::vi
Mỗi phần tử tạo ra một hộp gồm content, padding, border và margin từ trong ra ngoài. Với `content-box` là mặc định, `width` chỉ tính phần content, nên kích thước hiển thị bằng width cộng padding và border. Với `border-box`, `width` đo tới mép ngoài border, trình duyệt trừ padding và border ra để có chiều rộng content. Ví dụ width 200, padding 20, border 5: content-box hiển thị 250px với content 200px; border-box hiển thị đúng 200px với content 150px. Margin luôn nằm ngoài trong cả hai trường hợp. Tôi đặt `border-box` cho mọi phần tử vì phần trăm và padding không còn ảnh hưởng nhau, ví dụ hai cột 50% có padding vẫn nằm vừa một hàng.
:::
:::en
Every element generates a box made of content, padding, border and margin, from inside out. With `content-box`, the default, `width` only covers the content, so the rendered size is width plus padding and border. With `border-box`, `width` measures to the outer edge of the border and the browser subtracts padding and border to get the content width. With width 200, padding 20 and border 5: content-box renders 250px with 200px of content; border-box renders exactly 200px with 150px of content. Margin sits outside in both cases. I set `border-box` on everything because percentages and padding stop interfering, e.g. two 50% columns with padding still fit on one row.
:::

</details>

<details>
<summary>Q2. Khi nhiều rule cùng đặt một thuộc tính, trình duyệt chọn thế nào? / When several rules set the same property, how does the browser choose?</summary>

:::vi
Trình duyệt chạy cascade theo thứ tự, chỉ chuyển bước khi bước trước hòa. Đầu tiên là origin và `!important`: style của tác giả thắng style mặc định của trình duyệt, nhưng với `!important` thì thứ tự đảo lại để người dùng có quyền cuối. Tiếp theo inline style thắng selector. Rồi tới cascade layer: layer sau thắng layer trước, style không có layer thắng mọi layer. Sau đó mới tới specificity, và cuối cùng là thứ tự xuất hiện: cùng specificity thì rule viết sau thắng. Nếu không có khai báo nào thì thuộc tính kế thừa lấy từ cha, còn lại lấy initial value.
:::
:::en
The browser runs the cascade in order, only moving on when the previous step ties. First origin and `!important`: author styles beat browser defaults, but for `!important` the order flips so users get the final say. Next, inline styles beat selectors. Then cascade layers: later layers beat earlier ones and unlayered styles beat all layers. Only then specificity, and finally source order: with equal specificity the later rule wins. If there's no declaration at all, inherited properties come from the parent and the rest take their initial value.
:::

</details>

<details>
<summary>Q3. Đoán màu chữ / Predict the text colour</summary>

```html
<style>
  div p { color: red; }
  .box .text { color: green; }
  p.text { color: blue; }
</style>
<div class="box"><p class="text">Hello</p></div>
```

:::vi
Màu **xanh lá** (green). Cả ba đều là author thường, không inline, không layer, nên quyết định ở specificity. `div p` là (0,0,2), `.box .text` là (0,2,0), `p.text` là (0,1,1). Cột A đều bằng 0, so cột B: (0,2,0) cao nhất nên thắng, dù `p.text` được viết sau. Nếu thêm `!important` vào `div p`, màu sẽ thành đỏ vì `!important` được xét trước specificity.
:::
:::en
**Green**. All three are normal author rules with no inline style and no layers, so specificity decides. `div p` is (0,0,2), `.box .text` is (0,2,0), `p.text` is (0,1,1). Column A is 0 for all, so compare column B: (0,2,0) is highest and wins even though `p.text` comes later. Adding `!important` to `div p` would make it red, because `!important` is checked before specificity.
:::

</details>

<details>
<summary>Q4. Margin collapsing là gì, khi nào xảy ra và cách tránh? / What is margin collapsing, when does it happen and how do you avoid it?</summary>

:::vi
Là khi margin dọc của các block trong normal flow gộp thành một thay vì cộng lại. Có ba trường hợp: hai block anh em liền kề, cha với con đầu hoặc cuối khi không có padding, border hay nội dung ngăn cách, và block rỗng. Giá trị gộp là margin dương lớn nhất cộng margin âm nhỏ nhất, nên 20 và 30 thành 30. Nó không xảy ra với margin ngang, với item của flex hay grid, hay khi cha tạo block formatting context mới. Để tránh, tôi thêm padding cho cha, dùng `display: flow-root`, hoặc làm cha thành flex/grid và dùng `gap`.
:::
:::en
It's when vertical margins of blocks in normal flow merge into one instead of adding up. There are three cases: adjacent sibling blocks, a parent and its first or last child when no padding, border or content separates them, and empty blocks. The collapsed value is the largest positive margin plus the most negative one, so 20 and 30 become 30. It doesn't happen with horizontal margins, with flex or grid items, or when the parent establishes a new block formatting context. To avoid it I add padding to the parent, use `display: flow-root`, or make the parent flex/grid and use `gap`.
:::

</details>

<details>
<summary>Q5. Vì sao nên hạn chế ID và !important trong CSS? / Why avoid IDs and !important in CSS?</summary>

:::vi
Cả hai đều phá thế cân bằng của cascade. Một rule dùng ID có specificity (1,0,0), thắng mọi tổ hợp class, nên muốn ghi đè phải dùng ID khác hoặc `!important`, và dần dần cả codebase phải leo thang specificity. `!important` còn tệ hơn vì nó nhảy lên hẳn một tầng ưu tiên cao hơn, nằm trên cả inline style; cách duy nhất để thắng nó là một `!important` khác. Tôi giữ selector ở mức một class, dùng `@layer` để sắp thứ tự giữa các nhóm CSS, và chỉ dùng `!important` cho trường hợp đặc biệt như ghi đè inline style của thư viện bên ngoài.
:::
:::en
Both break the balance of the cascade. A rule with an ID has specificity (1,0,0) and beats any combination of classes, so overriding it needs another ID or `!important`, and over time the whole codebase escalates specificity. `!important` is worse because it jumps to a higher priority tier, above even inline styles; the only way to beat it is another `!important`. I keep selectors at a single class, use `@layer` to order groups of CSS, and reserve `!important` for special cases like overriding an external library's inline styles.
:::

</details>

<details>
<summary>Q6. Vì sao trình duyệt đọc selector từ phải sang trái? / Why do browsers read selectors right to left?</summary>

:::vi
Vì câu hỏi trình duyệt cần trả lời là "phần tử này khớp những rule nào", lặp lại cho từng phần tử. Đọc từ phải sang trái, nó kiểm tra key selector trước, ví dụ `a` trong `nav ul li a`. Phần lớn rule bị loại ngay ở bước này với chi phí rất nhỏ. Chỉ khi key selector khớp nó mới đi ngược lên tổ tiên để kiểm tra phần còn lại. Đọc từ trái sang phải thì phải duyệt xuống toàn bộ cây con của mọi `nav`, tốn hơn nhiều. Trình duyệt còn đánh chỉ mục rule theo key selector để chỉ thử rule có khả năng khớp. Trong thực tế, khác biệt hiệu năng giữa các selector bình thường rất nhỏ, nên tôi giữ selector ngắn chủ yếu vì dễ đọc và dễ ghi đè.
:::
:::en
Because the question the browser has to answer is "which rules does this element match", repeated for every element. Reading right to left, it checks the key selector first, e.g. `a` in `nav ul li a`. Most rules are rejected at that step very cheaply. Only when the key selector matches does it walk up the ancestors to check the rest. Reading left to right would mean walking down the entire subtree of every `nav`, which costs far more. Browsers also index rules by key selector so they only try rules that could match. In practice the performance difference between ordinary selectors is tiny, so I keep selectors short mainly for readability and easy overriding.
:::

</details>

:::vi
## 14. Tóm tắt

- Trình duyệt chạy hai bài toán tách biệt: style resolution (selector matching + cascade) chọn giá trị, rồi layout áp box model để ra pixel.
- Hộp gồm content → padding → border → margin. `content-box`: width chỉ là content; `border-box`: width gồm padding và border. Margin luôn nằm ngoài; phần trăm của padding/margin tính theo chiều rộng containing block.
- Block xếp chồng dọc và nhận width/height; inline bị cắt vào line box nên bỏ qua width/height; inline-block là khối nguyên nằm trong dòng.
- Margin dọc của block trong cùng BFC có thể collapse (lấy max); chặn bằng padding, border, `flow-root`, flex/grid.
- Selector được so khớp từ phải sang trái, bắt đầu từ key selector.
- Cascade: origin/`!important` → inline → layer → specificity (ID, class, type, so từng cột) → thứ tự viết. Kế thừa chỉ xảy ra khi không có khai báo nào.
- Giữ selector đơn giản bằng class; dùng `@layer` thay vì leo thang specificity; tránh ID và `!important` trong CSS.
:::
:::en
## 14. Summary

- The browser solves two separate problems: style resolution (selector matching + cascade) picks values, then layout applies the box model to get pixels.
- A box is content → padding → border → margin. `content-box`: width is content only; `border-box`: width includes padding and border. Margin is always outside; percentage padding/margin resolve against the containing block's width.
- Blocks stack vertically and respect width/height; inline boxes are split into line boxes and ignore width/height; inline-block is a solid block sitting in a line.
- Vertical block margins in the same BFC can collapse (take the max); prevent it with padding, borders, `flow-root`, flex/grid.
- Selectors are matched right to left, starting from the key selector.
- Cascade: origin/`!important` → inline → layers → specificity (IDs, classes, types, column by column) → source order. Inheritance only applies when there's no declaration.
- Keep selectors simple with classes; use `@layer` instead of escalating specificity; avoid IDs and `!important` in CSS.
:::
