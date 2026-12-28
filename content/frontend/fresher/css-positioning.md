---
title_vi: CSS position, z-index và stacking context
title_en: CSS position, z-index and stacking context
summary_vi: Vì sao đặt z-index 9999 mà modal vẫn bị che? Vì sao position sticky không dính? Bài này đi từng bước qua cách trình duyệt tìm containing block cho mỗi phần tử, cách tính vị trí từ top/left, cách sticky tính lại vị trí khi cuộn, thứ tự vẽ trong một stacking context và cách so sánh z-index giữa các lớp lồng nhau.
summary_en: Why is a modal with z-index 9999 still hidden? Why won't position sticky stick? This walks step by step through how the browser finds each element's containing block, how top/left become a position, how sticky recomputes its position while scrolling, the paint order inside a stacking context, and how z-index is compared across nested layers.
tags: css, layout, z-index, interview
---

:::vi
## 1. Vấn đề

Flexbox và Grid lo việc sắp xếp phần tử **cạnh nhau** trong luồng bình thường (normal flow: các khối xếp từ trên xuống, chữ chạy từ trái sang phải). Nhưng nhiều giao diện cần phần tử **nằm đè lên** nhau hoặc **tách khỏi luồng**: badge số thông báo ở góc icon, dropdown menu, tooltip, modal, header dính trên đầu khi cuộn, nút "chat" cố định ở góc màn hình.

Đó là việc của thuộc tính `position`. Đi kèm là `z-index` để quyết định cái nào nằm trên. Và đây là nơi sinh ra hai bug CSS khó hiểu nhất với người mới:
- **Phần tử `absolute` "bay" đi chỗ khác** so với chỗ bạn nghĩ, hoặc modal `fixed` cuộn theo trang.
- **Tăng `z-index` lên 9999 mà phần tử vẫn bị che.**

Cả hai đều không phải "CSS bị lỗi". Trình duyệt đang làm đúng một thuật toán rõ ràng: bug thứ nhất do **containing block**, bug thứ hai do **stacking context**. Khi hiểu trình duyệt tính toán thế nào, bạn sẽ đoán được kết quả trước khi mở DevTools.
:::
:::en
## 1. The problem

Flexbox and Grid arrange elements **next to each other** in normal flow (blocks stack top to bottom, text runs left to right). But many UIs need elements that **overlap** or are **taken out of flow**: a notification badge on an icon's corner, dropdown menus, tooltips, modals, a header that sticks to the top while scrolling, a chat button fixed to a corner of the screen.

That's what `position` is for. Alongside it, `z-index` decides what sits on top. And this is where the two most confusing CSS bugs for beginners come from:
- **An `absolute` element "flies off"** somewhere other than where you expected, or a `fixed` modal scrolls with the page.
- **Raising `z-index` to 9999 and the element is still covered.**

Neither is "CSS being broken". The browser is following a precise algorithm: the first bug is about the **containing block**, the second about the **stacking context**. Once you understand how the browser computes them, you can predict the result before opening DevTools.
:::

:::vi
## 2. Năm giá trị của position

Các thuộc tính `top`, `right`, `bottom`, `left` (gọi chung là **offset**, viết tắt `inset`) chỉ có tác dụng khi `position` khác `static`. Phần tử có `position` khác `static` được gọi là **positioned element**.
:::
:::en
## 2. The five position values

The `top`, `right`, `bottom` and `left` properties (the **offsets**, shorthand `inset`) only take effect when `position` isn't `static`. An element whose `position` isn't `static` is called a **positioned element**.
:::

| Giá trị / Value | Còn trong luồng? / In flow? | Offset tính từ đâu / Offsets relative to |
|---|---|---|
| `static` (mặc định / default) | Có / Yes | Không áp dụng offset / Offsets ignored |
| `relative` | Có, giữ chỗ cũ / Yes, keeps its space | Vị trí ban đầu của chính nó / Its own original position |
| `absolute` | Không / No | Containing block: tổ tiên positioned gần nhất / Containing block: nearest positioned ancestor |
| `fixed` | Không / No | Viewport (thường là vậy) / The viewport (usually) |
| `sticky` | Có / Yes | Như relative cho tới ngưỡng cuộn, rồi dính lại / Acts relative until a scroll threshold, then sticks |

:::vi
**`relative`**: phần tử vẫn chiếm chỗ cũ trong luồng; `top: 10px` chỉ **dịch hình ảnh** của nó xuống 10px, các phần tử xung quanh không bị đẩy, chỗ trống cũ vẫn còn. Công dụng lớn nhất của `relative` trong thực tế không phải để dịch chuyển mà để **làm mốc cho con `absolute`**.

**`absolute`**: phần tử **bị lấy ra khỏi luồng**: các phần tử khác xử sự như thể nó không tồn tại (không chừa chỗ cho nó), và chiều rộng của nó co lại vừa nội dung (shrink-to-fit) thay vì chiếm hết chiều ngang như một khối bình thường.

**`fixed`**: giống `absolute` nhưng mốc thường là **viewport** (vùng nhìn thấy của cửa sổ trình duyệt), nên phần tử đứng yên khi cuộn trang.

**`sticky`**: lai giữa `relative` và `fixed`, nằm trong luồng cho tới khi cuộn tới ngưỡng thì dính lại, nhưng chỉ trong phạm vi phần tử cha. Cơ chế chi tiết ở phần 5.

Câu hỏi then chốt cho `absolute` và `fixed` là: "mốc" chính xác là gì? Đó là phần 3.
:::
:::en
**`relative`**: the element keeps its original space in flow; `top: 10px` only **shifts its rendering** down by 10px without pushing neighbours, and its old space stays reserved. Its biggest real-world use isn't shifting things but **serving as the anchor for `absolute` children**.

**`absolute`**: the element is **taken out of flow**: other elements behave as if it doesn't exist (no space is reserved), and its width shrinks to fit its content instead of filling the line like a normal block.

**`fixed`**: like `absolute`, but usually anchored to the **viewport** (the visible area of the browser window), so it stays put while the page scrolls.

**`sticky`**: a hybrid of `relative` and `fixed`; it stays in flow until scrolling reaches a threshold, then sticks, but only within its parent. The mechanism is in section 5.

The key question for `absolute` and `fixed` is: what exactly is the "anchor"? That's section 3.
:::

:::vi
## 3. Containing block: trình duyệt tìm "mốc" như thế nào

**Containing block** là hình chữ nhật mà trình duyệt dùng làm hệ quy chiếu để tính vị trí và kích thước phần trăm của một phần tử. `top: 0` nghĩa là "sát mép trên của containing block"; `width: 50%` nghĩa là "một nửa chiều rộng containing block". Mỗi phần tử có một containing block, và cách tìm phụ thuộc vào `position` của chính phần tử đó:

1. **`static`, `relative`, `sticky`**: containing block là **vùng nội dung (content box)** của tổ tiên gần nhất là khối chứa (thường là cha trực tiếp nếu cha là `div`, `section`...). Đây là trường hợp quen thuộc của luồng bình thường.
2. **`absolute`**: trình duyệt **đi ngược lên cây DOM**, từ cha, ông, cụ... và dừng ở tổ tiên đầu tiên thỏa một trong các điều kiện:
   - có `position` khác `static`, **hoặc**
   - có `transform`, `filter`, `perspective` khác `none` (và một vài thuộc tính khác như `contain: paint`, `will-change: transform`).
   Containing block là **vùng padding (padding box)** của tổ tiên đó: tức tính từ mép trong của border, **bao gồm** padding. Nếu đi tới tận gốc mà không thấy ai, containing block là **initial containing block**: một hình chữ nhật cỡ viewport neo ở đầu tài liệu (nên nó cuộn theo trang).
3. **`fixed`**: containing block là **viewport**, **trừ khi** có tổ tiên có `transform`, `filter`, `perspective` khác `none` (hoặc các thuộc tính tương tự ở trên). Khi đó tổ tiên đó trở thành containing block, và phần tử "fixed" thực chất hành xử như absolute bên trong tổ tiên đó.

Vì sao `transform` lại có quyền làm "mốc"? Vì một phần tử bị `transform` (xoay, phóng to, dịch) được vẽ như một khối riêng; nếu con `fixed` của nó lại bám theo viewport, trình duyệt sẽ không biết áp dụng phép biến đổi cho con thế nào. Chuẩn CSS chọn cách nhất quán: tổ tiên có transform giữ con lại bên trong hệ tọa độ của nó.

Hãy theo dõi thuật toán trên một ví dụ cụ thể:
:::
:::en
## 3. The containing block: how the browser finds the "anchor"

The **containing block** is the rectangle the browser uses as the reference frame for an element's position and percentage sizes. `top: 0` means "flush with the containing block's top edge"; `width: 50%` means "half the containing block's width". Every element has one, and how it's found depends on the element's own `position`:

1. **`static`, `relative`, `sticky`**: the containing block is the **content box** of the nearest block-container ancestor (usually the direct parent if it's a `div`, `section`...). This is the familiar normal-flow case.
2. **`absolute`**: the browser **walks up the DOM tree**, parent, grandparent and so on, and stops at the first ancestor that satisfies one of these:
   - its `position` isn't `static`, **or**
   - it has `transform`, `filter` or `perspective` other than `none` (and a few other properties such as `contain: paint`, `will-change: transform`).
   The containing block is that ancestor's **padding box**: measured from the inner edge of its border, **including** padding. If it reaches the root without finding one, the containing block is the **initial containing block**: a viewport-sized rectangle anchored at the top of the document (so it scrolls with the page).
3. **`fixed`**: the containing block is the **viewport**, **unless** an ancestor has `transform`, `filter` or `perspective` other than `none` (or the similar properties above). Then that ancestor becomes the containing block, and the "fixed" element effectively behaves like an absolute element inside it.

Why does `transform` get to be an "anchor"? Because a transformed element (rotated, scaled, translated) is painted as its own unit; if its `fixed` child still followed the viewport, the browser wouldn't know how to apply the transformation to the child. The CSS spec chose a consistent rule: a transformed ancestor keeps its descendants inside its own coordinate system.

Let's follow the algorithm on a concrete example:
:::

```html
<body>
  <main class="page">                 <!-- position: static -->
    <section class="card">            <!-- position: relative; padding: 16px -->
      <div class="inner">             <!-- position: static -->
        <span class="badge">3</span>  <!-- position: absolute; top: 0; right: 0 -->
      </div>
    </section>
    <div class="anim">                <!-- transform: translateY(0) -->
      <div class="toast">Saved</div>  <!-- position: fixed; bottom: 16px -->
    </div>
  </main>
</body>
```

| Bước / Step | Phần tử / Element | Kiểm tra tổ tiên / Ancestor checked | Kết quả / Result |
|---|---|---|---|
| 1 | `.badge` (absolute) | `.inner`: static, không transform / no transform | đi tiếp / keep walking |
| 2 | `.badge` | `.card`: `position: relative` | **dừng / stop**: containing block = padding box của `.card` |
| 3 | `.toast` (fixed) | `.anim`: có `transform` / has `transform` | **dừng / stop**: containing block = `.anim`, không phải viewport / not the viewport |
| 4 | `.toast` khi bỏ transform / without the transform | `.anim`, `main`, `body`, `html`: không ai thỏa / none qualify | containing block = viewport |

:::vi
Ở bước 2, `.badge` có `top: 0; right: 0` nên nằm sát góc trên bên phải của **padding box** của `.card`, tức đè lên vùng padding 16px, không phải nằm trong vùng nội dung. Đó là lý do badge nằm đúng góc thẻ. Ở bước 3, toast "fixed" sẽ nằm cách đáy `.anim` 16px và cuộn theo trang cùng `.anim`: bug kinh điển khi ai đó thêm `transform` vào một wrapper để làm animation.

Sơ đồ dưới đây tóm tắt thuật toán tìm containing block.
:::
:::en
In step 2, `.badge` has `top: 0; right: 0`, so it sits at the top-right corner of `.card`'s **padding box**, overlapping the 16px padding, not inside the content area. That's why the badge lands exactly on the card's corner. In step 3, the "fixed" toast sits 16px above the bottom of `.anim` and scrolls with the page along with `.anim`: the classic bug when someone adds a `transform` to a wrapper for an animation.

The diagram below summarizes the containing-block algorithm.
:::

```mermaid
flowchart TD
    S["Element's own position?"] --> A{"static, relative or sticky"}
    S --> B{"absolute"}
    S --> F{"fixed"}
    A --> A1["Content box of nearest block container ancestor"]
    B --> W["Walk up to the parent"]
    W --> C1{"position not static, or transform, filter, perspective?"}
    C1 -- "Yes" --> B1["Padding box of that ancestor"]
    C1 -- "No, more ancestors" --> W
    C1 -- "No, reached the root" --> B2["Initial containing block, viewport sized, scrolls with page"]
    F --> T{"Any ancestor with transform, filter, perspective?"}
    T -- "Yes" --> T1["That ancestor's padding box"]
    T -- "No" --> T2["The viewport"]
```

:::vi
## 4. Từ offset ra vị trí và kích thước

Khi đã có containing block, trình duyệt tính hộp của phần tử `absolute` từ offset:

- Chỉ có `top` và `left`: mép trên của phần tử cách mép trên containing block đúng `top`, mép trái cách mép trái đúng `left`. Chiều rộng shrink-to-fit theo nội dung.
- Có cả `left` và `right` mà `width: auto`: phần tử **bị kéo giãn** để lấp đầy khoảng giữa. `inset: 0` (bốn cạnh đều 0) vì vậy làm phần tử phủ kín containing block: chính là cách làm overlay.
- Không có offset nào (`top`, `left`... đều `auto`): phần tử nằm ở **vị trí tĩnh** (static position), chỗ nó lẽ ra nằm nếu vẫn trong luồng, nhưng không chiếm chỗ. Đây là lý do một phần tử absolute không có offset trông "đứng yên" nhưng lại đè lên phần tử sau nó.
- Giá trị phần trăm: `top: 50%` là 50% **chiều cao** containing block; `left: 50%` là 50% **chiều rộng**. Còn `transform: translate(-50%, -50%)` tính theo kích thước **của chính phần tử**. Kết hợp hai cái là kỹ thuật căn giữa kinh điển.

Ví dụ: containing block rộng 400px, cao 300px. Phần tử rộng 100px, cao 60px, có `top: 50%; left: 50%; transform: translate(-50%, -50%)`.
1. `top: 50%` → mép trên ở 150px. `left: 50%` → mép trái ở 200px. Lúc này góc trên trái của phần tử nằm ở tâm, phần tử lệch xuống dưới phải.
2. `translate(-50%, -50%)` dịch lại 50px sang trái (50% của 100px) và 30px lên trên (50% của 60px).
3. Mép trái ở 150px, mép trên ở 120px: tâm phần tử là (200, 150), trùng tâm containing block.

Ngày nay căn giữa thường dùng flex hoặc grid, nhưng ví dụ này cho thấy rõ sự khác biệt giữa "phần trăm của containing block" và "phần trăm của chính mình".

Một hệ quả khác của việc ra khỏi luồng: nếu **mọi** con của một phần tử đều `absolute`, phần tử cha không còn nội dung trong luồng nên **cao 0px**. Đường viền và nền của cha co lại thành một đường mỏng trong khi các con vẫn hiển thị.
:::
:::en
## 4. From offsets to position and size

Once the containing block is known, the browser computes an `absolute` element's box from its offsets:

- Only `top` and `left`: the element's top edge is `top` below the containing block's top edge, its left edge `left` from the left edge. Width is shrink-to-fit.
- Both `left` and `right` with `width: auto`: the element is **stretched** to fill the space between. `inset: 0` (all four sides 0) therefore makes it cover the containing block completely: that's how overlays are built.
- No offsets at all (`top`, `left`... all `auto`): the element sits at its **static position**, where it would have been in flow, but takes no space. That's why an absolute element without offsets looks "unmoved" yet overlaps the element after it.
- Percentages: `top: 50%` is 50% of the containing block's **height**; `left: 50%` is 50% of its **width**. But `transform: translate(-50%, -50%)` is relative to the element's **own** size. Combining them is the classic centering trick.

Example: the containing block is 400px wide and 300px tall. The element is 100px wide, 60px tall, with `top: 50%; left: 50%; transform: translate(-50%, -50%)`.
1. `top: 50%` → top edge at 150px. `left: 50%` → left edge at 200px. The element's top-left corner is now at the centre, so the element hangs down and to the right.
2. `translate(-50%, -50%)` shifts it back 50px left (50% of 100px) and 30px up (50% of 60px).
3. Left edge at 150px, top edge at 120px: the element's centre is (200, 150), matching the containing block's centre.

Today centering usually uses flex or grid, but this example shows clearly the difference between "percent of the containing block" and "percent of myself".

Another consequence of leaving flow: if **all** of an element's children are `absolute`, the parent has no in-flow content and is **0px tall**. Its border and background collapse to a thin line while the children still show.
:::

```css
/* Relative parent, absolute child: a badge on an icon */
.icon-button {
  position: relative;          /* becomes the containing block */
}
.icon-button .badge {
  position: absolute;
  top: -4px;                   /* measured from the parent's padding box */
  right: -4px;
}

/* Fixed: always visible in the bottom-right corner (no transformed ancestor!) */
.chat-button {
  position: fixed;
  right: 24px;
  bottom: 24px;
}

/* Full-screen overlay: left+right and top+bottom stretch it */
.overlay {
  position: fixed;
  inset: 0;                    /* top: 0; right: 0; bottom: 0; left: 0 */
  background: rgb(0 0 0 / 0.5);
}

/* Centering with percentages of the containing block vs the element itself */
.centered {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
```

:::vi
## 5. Sticky: vị trí được tính lại mỗi lần cuộn

`position: sticky` không có "chế độ bật tắt". Ở mỗi lần cuộn, trình duyệt tính vị trí của nó bằng một phép **kẹp (clamp)**:

1. **Tìm scroll container**: tổ tiên gần nhất có `overflow` khác `visible` (tức `hidden`, `auto`, `scroll`), nếu không có thì là viewport. Sticky "dính" vào mép của vùng này.
2. **Vị trí bình thường**: vị trí phần tử sẽ có nếu là `relative` không offset.
3. **Giới hạn trên do ngưỡng**: với `top: 0`, phần tử không được để mép trên của nó đi lên quá mép trên của scroll container. Nếu vị trí bình thường đã cao hơn mép đó, nó bị đẩy xuống bằng mép.
4. **Giới hạn dưới do phần tử cha**: phần tử không bao giờ được ra khỏi vùng nội dung của cha. Khi cha cuộn gần hết, phần tử bị cha "kéo đi" theo.
5. Vị trí cuối cùng là vị trí bình thường, bị kẹp giữa hai giới hạn trên.

Ví dụ: viewport là scroll container. Một `section` bắt đầu ở y = 500px của trang, cao 1000px (kết thúc ở 1500px). Header bên trong có `position: sticky; top: 0`, cao 50px, nằm ở đầu section. Theo dõi vị trí header khi cuộn:
:::
:::en
## 5. Sticky: the position is recomputed on every scroll

`position: sticky` has no "on/off mode". On every scroll, the browser computes its position with a **clamp**:

1. **Find the scroll container**: the nearest ancestor whose `overflow` isn't `visible` (i.e. `hidden`, `auto`, `scroll`), or the viewport if none. Sticky "sticks" to this area's edge.
2. **Normal position**: where the element would be as `relative` with no offset.
3. **Upper limit from the threshold**: with `top: 0`, the element's top edge may not go above the scroll container's top edge. If the normal position is already above it, the element is pushed down to that edge.
4. **Lower limit from the parent**: the element may never leave its parent's content area. As the parent scrolls nearly out, it drags the element along.
5. The final position is the normal position clamped between those two limits.

Example: the viewport is the scroll container. A `section` starts at y = 500px on the page and is 1000px tall (ending at 1500px). A header inside has `position: sticky; top: 0`, is 50px tall, at the top of the section. Follow the header as you scroll:
:::

| scrollY | Vị trí bình thường trên màn hình / Normal on-screen top | Giới hạn cha (đáy section − 50) / Parent limit (section bottom − 50) | Vị trí thực trên màn hình / Actual on-screen top | Trạng thái / State |
|---|---|---|---|---|
| 0 | 500 | 1450 | 500 | như relative / like relative |
| 400 | 100 | 1050 | 100 | như relative / like relative |
| 500 | 0 | 950 | 0 | chạm ngưỡng / hits threshold |
| 1000 | −500 | 450 | 0 | dính / stuck |
| 1450 | −950 | 0 | 0 | sắp bị cha kéo đi / about to be dragged |
| 1600 | −1100 | −150 | −150 | trôi theo cha / leaves with parent |

:::vi
Từ bảng này suy ra luôn vì sao sticky "không dính":
- **Thiếu ngưỡng** (`top`, `bottom`...): bước 3 không có giới hạn nào, phần tử luôn ở vị trí bình thường.
- **Tổ tiên có `overflow: hidden/auto/scroll`**: bước 1 chọn tổ tiên đó làm scroll container. Nếu tổ tiên đó không thực sự cuộn (nó cao bằng nội dung), phần tử không bao giờ chạm ngưỡng của nó. Đây là nguyên nhân phổ biến nhất, thường do một wrapper đặt `overflow: hidden` để "chặn tràn".
- **Cha chỉ cao bằng đúng phần tử sticky**: giới hạn ở bước 4 trùng với vị trí bình thường, không còn khoảng để dính.
- **Flex item bị kéo giãn** (`align-items: stretch` mặc định) cao bằng cha: lại là trường hợp trên. Sửa bằng `align-self: flex-start`.

`position: sticky` thay được rất nhiều đoạn JavaScript ngày xưa lắng nghe sự kiện `scroll` để gắn class "fixed", và mượt hơn vì trình duyệt tính vị trí trong quá trình cuộn thay vì chờ JavaScript chạy.
:::
:::en
From this table you can derive why sticky "doesn't stick":
- **No threshold** (`top`, `bottom`...): step 3 has no limit, so the element always sits at its normal position.
- **An ancestor with `overflow: hidden/auto/scroll`**: step 1 picks that ancestor as the scroll container. If it doesn't actually scroll (it's as tall as its content), the element never reaches its threshold. This is the most common cause, usually a wrapper with `overflow: hidden` added to "stop overflow".
- **The parent is exactly as tall as the sticky element**: the step 4 limit equals the normal position, leaving no room to stick.
- **A flex item stretched** (the default `align-items: stretch`) to the parent's height: the same case again. Fix with `align-self: flex-start`.

`position: sticky` replaces a lot of old JavaScript that listened to `scroll` events to toggle a "fixed" class, and it's smoother because the browser computes the position during scrolling instead of waiting for JavaScript to run.
:::

```css
/* Sticky: header sticks while its section is on screen */
.section-title {
  position: sticky;
  top: 0;                /* the threshold: required */
  background: white;     /* otherwise content scrolls visibly underneath */
}

/* ❌ This wrapper silently breaks sticky for everything inside it */
.layout { overflow: hidden; }

/* ✅ Sticky sidebar inside a flex row: don't let it stretch to full height */
.sidebar { position: sticky; top: 16px; align-self: flex-start; }
```

:::vi
## 6. z-index và thứ tự vẽ

Khi các phần tử chồng lên nhau, trình duyệt phải quyết định cái nào vẽ trước (nằm dưới), cái nào vẽ sau (nằm trên). Bên trong một **stacking context** (phần 7), thứ tự vẽ theo các tầng từ dưới lên:

1. Nền và viền của chính phần tử tạo stacking context.
2. Các stacking context con có `z-index` **âm** (âm nhiều nhất vẽ trước).
3. Các khối con trong luồng, không positioned (div, p...).
4. Các phần tử float không positioned.
5. Nội dung inline trong luồng (chữ, ảnh inline).
6. Các phần tử positioned có `z-index: auto` hoặc `0` (và các phần tử như `opacity < 1`, `transform` không positioned), theo **thứ tự trong HTML**.
7. Các stacking context con có `z-index` **dương**, từ nhỏ tới lớn.

Hai quy tắc quen thuộc rút ra từ danh sách này: phần tử positioned (tầng 6) luôn nằm trên phần tử bình thường (tầng 3–5), kể cả khi nó đứng trước trong HTML; và trong cùng một tầng, **phần tử đứng sau trong HTML vẽ đè lên phần tử đứng trước**.

`z-index` cho phép chuyển một phần tử sang tầng 2 hoặc 7 và sắp thứ tự trong tầng đó. Điều kiện để `z-index` có tác dụng: phần tử phải là **positioned**, **hoặc** là **flex item / grid item**. Đặt `z-index` cho một phần tử `static` bình thường không có tác dụng gì. Đây là lý do số một khiến "z-index không chạy". Lý do số hai nằm ở phần tiếp theo.
:::
:::en
## 6. z-index and paint order

When elements overlap, the browser has to decide which to paint first (underneath) and which last (on top). Inside a **stacking context** (section 7), painting follows these layers from bottom to top:

1. The background and borders of the element forming the stacking context.
2. Child stacking contexts with **negative** `z-index` (most negative first).
3. In-flow, non-positioned block children (div, p...).
4. Non-positioned floats.
5. In-flow inline content (text, inline images).
6. Positioned elements with `z-index: auto` or `0` (plus non-positioned elements with `opacity < 1`, `transform` and similar), in **HTML order**.
7. Child stacking contexts with **positive** `z-index`, from smallest to largest.

Two familiar rules fall out of this list: positioned elements (layer 6) always sit above normal elements (layers 3–5), even when they come earlier in the HTML; and within the same layer, **later elements in the HTML paint over earlier ones**.

`z-index` moves an element into layer 2 or 7 and orders it within that layer. For `z-index` to take effect, the element must be **positioned**, **or** a **flex item / grid item**. Setting `z-index` on a plain `static` element does nothing. That's the number one reason "z-index doesn't work". The number two reason is in the next section.
:::

:::vi
## 7. Stacking context: vì sao 9999 vẫn thua 10

**Stacking context** là một "lớp" độc lập: các phần tử bên trong được sắp xếp theo bảy tầng ở trên **với nhau**, rồi **cả lớp** được vẽ như **một khối duy nhất** ở vị trí của nó trong stacking context cha. Không phần tử nào bên trong có thể chen ra ngoài để nằm giữa hai phần tử của lớp khác.

Hình dung như các tờ giấy trong tập hồ sơ: bạn xếp lại thứ tự các tờ trong một tập được, nhưng không thể rút một tờ ra chen vào giữa các tờ của tập khác. Tờ "9999" trong tập nằm dưới vẫn nằm dưới mọi tờ của tập nằm trên.

**Những gì tạo ra stacking context mới** (danh sách hay gặp, không đầy đủ):
- Phần tử gốc `<html>`.
- `position: relative` hoặc `absolute` **kèm** `z-index` khác `auto`.
- `position: fixed` hoặc `sticky` (kể cả không có `z-index`).
- Flex item hoặc grid item có `z-index` khác `auto`.
- `opacity` nhỏ hơn 1.
- `transform`, `filter`, `perspective` khác `none`.
- `isolation: isolate`.
- `will-change` chỉ định một thuộc tính tạo stacking context (như `transform`, `opacity`).
- `mix-blend-mode` khác `normal`.

Vì sao `opacity` hay `transform` tạo lớp riêng? Vì để làm mờ một nhóm phần tử đúng cách, trình duyệt phải vẽ **cả nhóm** ra một lớp tạm rồi mới làm mờ lớp đó một lần; nếu cho phép một phần tử con chen ra ngoài, nó sẽ không được làm mờ cùng nhóm.

**Cách so sánh z-index giữa các lớp lồng nhau.** Để biết A có nằm trên B không, đi ngược lên từ mỗi phần tử tới stacking context chung gần nhất, rồi so sánh **hai tổ tiên trực tiếp** của chúng trong context chung đó. z-index của các phần tử sâu hơn không được tính. Ví dụ kinh điển:
:::
:::en
## 7. Stacking context: why 9999 still loses to 10

A **stacking context** is an independent "layer": the elements inside are ordered by the seven layers above **among themselves**, and then **the whole layer** is painted as **a single unit** at its place in the parent stacking context. Nothing inside can escape to sit between two elements of another layer.

Think of sheets in folders: you can reorder sheets within a folder, but you can't pull one out and slot it between the sheets of another folder. A "9999" sheet in the lower folder is still beneath every sheet in the upper folder.

**What creates a new stacking context** (common cases, not exhaustive):
- The root `<html>` element.
- `position: relative` or `absolute` **with** a `z-index` other than `auto`.
- `position: fixed` or `sticky` (even without `z-index`).
- A flex or grid item with a `z-index` other than `auto`.
- `opacity` less than 1.
- `transform`, `filter` or `perspective` other than `none`.
- `isolation: isolate`.
- `will-change` naming a property that creates a stacking context (such as `transform` or `opacity`).
- `mix-blend-mode` other than `normal`.

Why do `opacity` and `transform` create their own layer? Because to fade a group of elements correctly, the browser has to paint **the whole group** onto a temporary layer and then fade that layer once; if a child were allowed to escape, it wouldn't be faded with the group.

**How z-index is compared across nested layers.** To know whether A is above B, walk up from each element to their nearest common stacking context, then compare **their two direct ancestors** within that common context. Deeper z-index values don't count. The classic example:
:::

```html
<style>
  .header { position: sticky; top: 0; z-index: 10; }

  .card { transform: translateY(0); }       /* ⚠️ creates a stacking context (and a containing block) */
  .card .modal { position: fixed; z-index: 9999; }

  /* Fix 1: render the modal as a child of <body> instead */
  /* Fix 2: use <dialog> + showModal(), which renders in the top layer */
</style>

<header class="header">...</header>
<div class="card">
  <!-- ❌ Hidden under the header: 9999 only counts inside .card's context.
       Also, the transform makes .card the containing block,
       so the "fixed" modal is positioned relative to the card. -->
  <div class="modal">Hello</div>
</div>
```

| Phần tử / Element | Stacking context chứa nó / Its stacking context | Đại diện trong context gốc / Representative in root context | Tầng trong context gốc / Layer in root context |
|---|---|---|---|
| `.header` | gốc / root (`html`) | `.header` (z-index 10) | 7, z = 10 |
| `.card` | gốc / root | `.card` (transform, z-index auto → coi như 0) / treated as 0 | 6, z = 0 |
| `.modal` | `.card` | `.card` | 6, z = 0 |

:::vi
Đọc bảng: context chung gần nhất của `.modal` và `.header` là gốc. Đại diện của `.modal` trong gốc là `.card` (tầng 6, z = 0); đại diện của `.header` là chính nó (tầng 7, z = 10). Tầng 7 vẽ sau tầng 6, nên **cả `.card` lẫn mọi thứ trong nó**, kể cả modal 9999, nằm dưới header. Một cách nhớ: z-index thực của modal giống như "phiên bản" `0.9999`, so với header `10`.

Sơ đồ dưới đây vẽ cây stacking context của ví dụ: mỗi hộp lớn là một lớp, và việc so sánh chỉ diễn ra giữa các hộp anh em.
:::
:::en
Reading the table: the nearest common context of `.modal` and `.header` is the root. `.modal`'s representative in the root is `.card` (layer 6, z = 0); `.header`'s is itself (layer 7, z = 10). Layer 7 paints after layer 6, so **`.card` and everything in it**, including the 9999 modal, sit below the header. One way to remember it: the modal's effective z-index is like a "version number" `0.9999`, against the header's `10`.

The diagram below draws the stacking context tree of the example: each big box is a layer, and comparisons only happen between sibling boxes.
:::

```mermaid
flowchart TD
    R["Root stacking context: html"] --> H["header, sticky, z-index 10, layer 7"]
    R --> C["card, transform, z auto treated as 0, layer 6"]
    C --> M["modal, fixed, z-index 9999, compared only inside card"]
    R --> N["normal blocks and text, layers 3 to 5"]
    H -. "painted above" .-> C
```

:::vi
**Cách sửa:**
- Đưa modal, tooltip, dropdown ra **ngoài cùng**, thường là con trực tiếp của `body`. Trong React dùng **portal** (`createPortal`). Thẻ `<dialog>` mở bằng `showModal()` (và Popover API ở các trình duyệt hỗ trợ) được vẽ trên **top layer**, một lớp đặc biệt nằm trên mọi stacking context của trang.
- Bỏ thuộc tính tạo stacking context không cần thiết (ví dụ `transform: translateY(0)` chỉ để "kích hoạt GPU").
- Dùng `isolation: isolate` chủ động tạo stacking context cho một component, để z-index bên trong không rò rỉ ra ngoài và không đụng độ với phần còn lại của trang.
:::
:::en
**Fixes:**
- Move modals, tooltips and dropdowns to the **outermost** level, usually a direct child of `body`. In React, use a **portal** (`createPortal`). A `<dialog>` opened with `showModal()` (and the Popover API in supporting browsers) is painted in the **top layer**, a special layer above every stacking context on the page.
- Remove unnecessary properties that create stacking contexts (e.g. a `transform: translateY(0)` added only to "trigger the GPU").
- Use `isolation: isolate` to give a component its own stacking context deliberately, so z-index values inside don't leak out or clash with the rest of the page.
:::

```css
/* A small, named z-index scale instead of random numbers */
:root {
  --z-dropdown: 100;
  --z-sticky: 200;
  --z-overlay: 300;
  --z-modal: 400;
  --z-toast: 500;
}

.dropdown { position: absolute; z-index: var(--z-dropdown); }
.modal    { position: fixed;    z-index: var(--z-modal); }

/* Keep a component's internal z-index from leaking out */
.carousel { isolation: isolate; }
.carousel .slide.active { position: relative; z-index: 2; } /* only competes inside .carousel */
```

:::vi
## 8. Thực tế

- **Ưu tiên layout bằng flex/grid**, chỉ dùng `absolute` cho những thứ thật sự nằm đè: badge, icon trong input, overlay. Dùng `absolute` để dàn layout chính sẽ khiến trang vỡ khi nội dung dài ngắn khác nhau, vì phần tử absolute không đẩy được ai.
- **Quy ước thang z-index** cho cả dự án (biến CSS hoặc token trong design system) thay vì mỗi người tự đặt 999, 9999, 99999.
- **Portal hoặc `<dialog>`** cho modal, popover. Nhiều thư viện UI làm sẵn việc này.
- Khi `fixed` hoặc `absolute` bị lệch, đi ngược lên cây DOM tìm tổ tiên có `position`, `transform`, `filter`: đó chính là thuật toán ở phần 3.
- Debug trong [DevTools](#/frontend/fresher/devtools): tab Computed cho biết `position`, `z-index`, `transform` thực tế của từng tổ tiên; các trình duyệt Chromium có panel Layers để xem các lớp vẽ.
:::
:::en
## 8. In practice

- **Prefer flex/grid for layout**, and use `absolute` only for things that truly overlap: badges, icons inside inputs, overlays. Building the main layout with `absolute` breaks as soon as content lengths vary, because absolute elements can't push anything.
- **Agree on a z-index scale** for the project (CSS variables or design-system tokens) instead of everyone picking 999, 9999, 99999.
- **Use a portal or `<dialog>`** for modals and popovers. Many UI libraries do this for you.
- When a `fixed` or `absolute` element is misplaced, walk up the DOM looking for ancestors with `position`, `transform` or `filter`: that's exactly the section 3 algorithm.
- Debugging in [DevTools](#/frontend/fresher/devtools): the Computed tab shows each ancestor's actual `position`, `z-index` and `transform`; Chromium browsers have a Layers panel for inspecting paint layers.
:::

:::vi
## 9. Lỗi hay gặp

- Đặt `z-index` cho phần tử `static` (không positioned, không phải flex/grid item).
- Tăng z-index lên số khổng lồ mà không kiểm tra stacking context của tổ tiên.
- Dùng `absolute` mà quên `position: relative` ở cha, phần tử bay lên góc trang.
- Sticky không dính vì thiếu `top`, tổ tiên có `overflow: hidden`, hoặc flex item bị kéo giãn.
- Modal `fixed` nằm trong phần tử có `transform`, bị định vị theo phần tử đó chứ không theo viewport.
- Quên rằng `absolute` lấy phần tử khỏi luồng, nên cha cao 0 khi mọi con đều absolute.
- Nhầm `top: 50%` (theo containing block) với `translate(-50%)` (theo chính phần tử).
- Header sticky không có màu nền, nội dung cuộn bên dưới lộ ra.
:::
:::en
## 9. Common mistakes

- Setting `z-index` on a `static` element (not positioned, not a flex/grid item).
- Cranking z-index to huge numbers without checking ancestors' stacking contexts.
- Using `absolute` without `position: relative` on the parent, so the element flies to the page corner.
- Sticky not sticking because `top` is missing, an ancestor has `overflow: hidden`, or a flex item is stretched.
- A `fixed` modal inside an element with `transform`, so it's positioned relative to that element instead of the viewport.
- Forgetting that `absolute` removes elements from flow, so a parent is 0px tall when all its children are absolute.
- Confusing `top: 50%` (of the containing block) with `translate(-50%)` (of the element itself).
- A sticky header with no background, so scrolled content shows through.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Phân biệt relative, absolute, fixed và sticky / Explain relative, absolute, fixed and sticky</summary>

:::vi
`relative` giữ phần tử trong luồng, offset chỉ dịch hình ảnh của nó so với vị trí ban đầu, và nó làm mốc cho con absolute. `absolute` lấy phần tử ra khỏi luồng và định vị theo containing block, là padding box của tổ tiên gần nhất có position khác static hoặc có transform. `fixed` cũng ra khỏi luồng nhưng định vị theo viewport nên đứng yên khi cuộn, trừ khi có tổ tiên dùng transform hay filter. `sticky` nằm trong luồng như relative; mỗi lần cuộn, vị trí của nó bị kẹp giữa ngưỡng như `top: 0` và giới hạn của phần tử cha, nên nó dính lại khi chạm ngưỡng và trôi đi khi cha cuộn hết.
:::
:::en
`relative` keeps the element in flow; offsets just shift its rendering from the original position, and it anchors absolute children. `absolute` takes the element out of flow and positions it against its containing block, the padding box of the nearest ancestor that's positioned or has a transform. `fixed` is also out of flow but positioned against the viewport, so it stays put while scrolling, unless an ancestor uses transform or filter. `sticky` stays in flow like relative; on every scroll its position is clamped between a threshold like `top: 0` and its parent's bounds, so it sticks when it hits the threshold and leaves when the parent scrolls away.
:::

</details>

<details>
<summary>Q2. Phần tử absolute được định vị theo cái gì? Trình duyệt tìm nó thế nào? / What is an absolute element positioned against, and how does the browser find it?</summary>

:::vi
Theo containing block. Trình duyệt đi ngược lên cây DOM từ cha trở lên và dừng ở tổ tiên đầu tiên có `position` khác `static`, hoặc có `transform`, `filter`, `perspective` khác `none`. Containing block là padding box của tổ tiên đó, nên `top: 0` nằm sát mép trong của border, đè lên vùng padding. Nếu không tìm thấy ai, nó dùng initial containing block cỡ viewport ở đầu trang. Vì vậy khi làm badge hay tooltip, tôi luôn đặt `position: relative` cho phần tử cha.
:::
:::en
Against its containing block. The browser walks up the DOM from the parent and stops at the first ancestor whose `position` isn't `static`, or that has `transform`, `filter` or `perspective` other than `none`. The containing block is that ancestor's padding box, so `top: 0` sits right at the inner edge of its border, overlapping the padding. If none is found, it uses the viewport-sized initial containing block at the top of the page. That's why for a badge or tooltip I always put `position: relative` on the parent.
:::

</details>

<details>
<summary>Q3. Stacking context là gì? Vì sao z-index 9999 vẫn bị che? / What is a stacking context, and why can z-index 9999 still be covered?</summary>

:::vi
Stacking context là một lớp độc lập: các phần tử bên trong được sắp thứ tự với nhau, rồi cả lớp được vẽ như một khối ở vị trí của nó trong lớp cha. Nó được tạo bởi phần tử positioned có z-index, `position: fixed` hoặc `sticky`, `opacity` nhỏ hơn 1, `transform`, `filter`, `isolation: isolate`... Khi so sánh hai phần tử, ta đi lên tới context chung gần nhất và chỉ so hai tổ tiên trực tiếp của chúng trong context đó. Nếu modal 9999 nằm trong một card có transform với z-index auto, đại diện của nó là card ở mức 0, thua header z-index 10. Cách sửa: đưa modal ra ngoài bằng portal, dùng `<dialog>` để lên top layer, hoặc bỏ thuộc tính tạo stacking context không cần thiết.
:::
:::en
A stacking context is an independent layer: elements inside are ordered among themselves, then the whole layer is painted as one unit at its place in the parent layer. It's created by positioned elements with a z-index, `position: fixed` or `sticky`, `opacity` below 1, `transform`, `filter`, `isolation: isolate` and more. To compare two elements, you walk up to their nearest common context and compare only their two direct ancestors there. If a 9999 modal lives inside a transformed card with z-index auto, its representative is the card at level 0, which loses to a header with z-index 10. Fixes: move the modal out with a portal, use `<dialog>` to reach the top layer, or remove the unnecessary property creating the context.
:::

</details>

<details>
<summary>Q4. Đoán kết quả: phần tử nào nằm trên? / Predict the result: which element is on top?</summary>

```html
<div style="position: relative; z-index: 1">
  <div style="position: absolute; z-index: 100">A</div>
</div>
<div style="position: relative; z-index: 2">
  <div style="position: absolute; z-index: 1">B</div>
</div>
```

:::vi
B nằm trên A. Cả hai div ngoài là relative có z-index nên mỗi cái tạo một stacking context. A và B nằm trong hai context khác nhau, context chung là gốc. Đại diện của A trong gốc là div ngoài z-index 1, của B là div ngoài z-index 2. 2 lớn hơn 1 nên cả khối thứ hai, gồm B, vẽ trên khối thứ nhất. Giá trị 100 của A chỉ có nghĩa bên trong div cha của nó.
:::
:::en
B is on top of A. Both outer divs are relative with a z-index, so each forms a stacking context. A and B are in different contexts whose common context is the root. A's representative in the root is the outer div with z-index 1, B's is the outer div with z-index 2. 2 beats 1, so the whole second block, including B, paints above the first. A's 100 only means something inside its own parent.
:::

</details>

<details>
<summary>Q5. Vì sao position sticky không hoạt động? / Why isn't position sticky working?</summary>

:::vi
Sticky tính vị trí mỗi lần cuộn bằng cách kẹp vị trí bình thường giữa ngưỡng của scroll container gần nhất và giới hạn của phần tử cha. Nên tôi kiểm tra theo thứ tự: đã đặt ngưỡng như `top: 0` chưa; có tổ tiên nào đặt `overflow: hidden`, `auto` hoặc `scroll` không, vì tổ tiên đó thành scroll container và có thể không hề cuộn; phần tử cha có cao hơn phần tử sticky không; và nếu là flex item thì có bị kéo giãn bằng cha không, sửa bằng `align-self: flex-start`.
:::
:::en
Sticky computes its position on every scroll by clamping its normal position between the nearest scroll container's threshold and its parent's bounds. So I check in order: is a threshold like `top: 0` set; does any ancestor have `overflow: hidden`, `auto` or `scroll`, since that ancestor becomes the scroll container and may not scroll at all; is the parent taller than the sticky element; and if it's a flex item, is it stretched to the parent's height, fixed with `align-self: flex-start`.
:::

</details>

<details>
<summary>Q6. Bạn sẽ làm một modal luôn nằm trên mọi thứ thế nào? / How would you build a modal that's always on top?</summary>

:::vi
Tôi dùng overlay `position: fixed; inset: 0` để phủ toàn màn hình, và render modal ở cấp ngoài cùng, ngay dưới `body`, chứ không lồng trong component gọi nó, để không có tổ tiên nào có transform làm lệch containing block hay nhốt nó trong một stacking context thấp. Trong React thì dùng portal. Cách hiện đại là thẻ `<dialog>` với `showModal()`: trình duyệt đưa nó lên top layer nên không lo stacking context, có sẵn backdrop, phím Esc để đóng và quản lý focus. Ngoài ra tôi dùng thang z-index chung của dự án thay vì số tùy ý.
:::
:::en
I'd use a `position: fixed; inset: 0` overlay to cover the screen and render the modal at the outermost level, right under `body`, rather than nested inside the component that opens it, so no transformed ancestor can shift its containing block or trap it in a low stacking context. In React, that's a portal. The modern approach is a `<dialog>` with `showModal()`: the browser puts it in the top layer so stacking contexts don't matter, and you get a backdrop, Esc to close and focus handling built in. I'd also use the project's shared z-index scale instead of arbitrary numbers.
:::

</details>

:::vi
## 11. Tóm tắt

- `static` mặc định; `relative` giữ chỗ và làm mốc; `absolute` ra khỏi luồng; `fixed` theo viewport; `sticky` dính trong phạm vi cha.
- Containing block của `absolute`: đi ngược lên tìm tổ tiên positioned hoặc có transform/filter, dùng padding box của nó; không có thì dùng initial containing block.
- `transform`/`filter` trên tổ tiên làm cả `fixed` định vị theo tổ tiên đó.
- Sticky: mỗi lần cuộn, vị trí bị kẹp giữa ngưỡng của scroll container và giới hạn của cha; `overflow` ở tổ tiên là thủ phạm hay gặp nhất.
- Trong một stacking context, thứ tự vẽ theo tầng: z âm → khối thường → float → inline → positioned (z auto/0) → z dương; `z-index` chỉ có tác dụng với phần tử positioned hoặc flex/grid item.
- So sánh z-index: lên tới context chung gần nhất, chỉ so hai tổ tiên trực tiếp. Modal dùng portal hoặc `<dialog>`; dùng thang z-index chung và `isolation: isolate`.
:::
:::en
## 11. Summary

- `static` is the default; `relative` keeps its space and anchors children; `absolute` leaves flow; `fixed` follows the viewport; `sticky` sticks within its parent.
- An `absolute` element's containing block: walk up to the first ancestor that's positioned or has transform/filter and use its padding box; otherwise the initial containing block.
- `transform`/`filter` on an ancestor makes even `fixed` elements position against that ancestor.
- Sticky: on every scroll its position is clamped between the scroll container's threshold and the parent's bounds; `overflow` on an ancestor is the most common culprit.
- Inside a stacking context, painting goes by layers: negative z → normal blocks → floats → inline → positioned (z auto/0) → positive z; `z-index` only applies to positioned elements or flex/grid items.
- Comparing z-index: go up to the nearest common context and compare only the two direct ancestors. Modals use a portal or `<dialog>`; use a shared z-index scale and `isolation: isolate`.
:::
