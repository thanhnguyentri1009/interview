---
title_vi: Accessibility (a11y)
title_en: Accessibility (a11y)
summary_vi: Screen reader thực sự "nhìn" trang của bạn thế nào? Bài này đi từ DOM tới accessibility tree, API của hệ điều hành và screen reader; giải thích thuật toán tính accessible name, cách tính độ tương phản, ARIA và live region hoạt động bên dưới, quản lý focus cho modal, SPA và roving tabindex, và cách test a11y.
summary_en: How does a screen reader actually "see" your page? This article goes from the DOM to the accessibility tree, OS accessibility APIs and the screen reader; it explains the accessible name algorithm, how contrast ratio is computed, how ARIA and live regions work underneath, focus management for modals, SPAs and roving tabindex, and how to test a11y.
tags: accessibility, a11y, html, aria, wcag, interview
---

:::vi
## 1. Vấn đề: ai đang không dùng được trang của bạn?

**Accessibility** (viết tắt **a11y**, vì giữa chữ a và y có 11 chữ cái) là việc đảm bảo mọi người dùng được sản phẩm, bao gồm:

- Người khiếm thị dùng **screen reader** (NVDA, JAWS trên Windows, VoiceOver trên macOS/iOS, TalkBack trên Android).
- Người chỉ dùng **bàn phím** hoặc thiết bị chuyển đổi (switch), vì chấn thương tay, bệnh run, hoặc đơn giản là power user.
- Người nhìn kém, mù màu, cần phóng to 200–400%.
- Người khiếm thính (cần phụ đề cho video), người có khó khăn về nhận thức (cần ngôn ngữ rõ ràng, giao diện nhất quán).
- Và cả tình huống tạm thời: tay đang bế con, màn hình dưới nắng gắt.

Ngoài lý do đạo đức, a11y còn là **yêu cầu pháp lý** ở nhiều thị trường (ví dụ ADA ở Mỹ, European Accessibility Act ở EU), và gần như luôn làm UX tốt hơn cho tất cả mọi người.

Vấn đề cốt lõi là: giao diện bạn thiết kế chủ yếu truyền thông tin bằng **thị giác và chuột**. Một nút "trông giống nút" nhờ màu nền và bo góc; một ô lỗi "trông như lỗi" nhờ viền đỏ. Người không nhìn thấy hoặc không dùng chuột không nhận được những tín hiệu đó. Họ cần cùng thông tin, nhưng qua một kênh khác: **một mô tả có cấu trúc** của trang (cái gì, tên gì, trạng thái gì) và **khả năng thao tác bằng bàn phím**. Ở cấp Middle, bạn cần hiểu kênh đó được xây dựng thế nào, vì mọi quy tắc a11y đều suy ra từ nó.
:::
:::en
## 1. The problem: who can't use your page?

**Accessibility** (shortened to **a11y**, because there are 11 letters between the a and the y) means making sure everyone can use the product, including:

- Blind users with **screen readers** (NVDA, JAWS on Windows, VoiceOver on macOS/iOS, TalkBack on Android).
- People who use only a **keyboard** or switch devices, due to injury, tremors, or simply being power users.
- People with low vision or colour blindness, or who zoom to 200–400%.
- Deaf and hard-of-hearing users (who need captions), and people with cognitive disabilities (who need clear language and a consistent UI).
- And temporary situations: holding a baby, a screen in bright sunlight.

Beyond ethics, a11y is a **legal requirement** in many markets (for example the ADA in the US and the European Accessibility Act in the EU), and it almost always improves UX for everyone.

The core problem: the UI you design conveys information mostly through **sight and the mouse**. A button "looks like a button" thanks to its background and rounded corners; an error "looks like an error" thanks to a red border. People who can't see or can't use a mouse don't get those signals. They need the same information through a different channel: **a structured description** of the page (what it is, what it's called, what state it's in) and **the ability to operate it with a keyboard**. At Mid level you need to understand how that channel is built, because every a11y rule follows from it.
:::

:::vi
## 2. Từ DOM tới tai người dùng: đường đi của thông tin

Screen reader không đọc HTML và không nhìn pixel. Thông tin đi qua một chuỗi tầng, mỗi tầng do một bên khác nhau làm:

1. **Trình duyệt dựng DOM và tính style** như bình thường.
2. **Trình duyệt dựng accessibility tree** từ DOM + CSS. Đây là một cây song song, gọn hơn DOM: các `div`/`span` không mang ý nghĩa thường bị lược bỏ hoặc gộp lại, còn phần tử bị ẩn bằng `display: none`, `visibility: hidden`, thuộc tính `hidden` hoặc `aria-hidden="true"` thì bị loại khỏi cây. Mỗi node giữ **role, name, state, description**. Quy tắc ánh xạ từ thẻ HTML sang role được W3C quy định (tài liệu HTML-AAM), ví dụ `<button>` thành role `button`, `<a href>` thành `link`, `<h2>` thành `heading` level 2.
3. **Trình duyệt đưa cây ra qua API trợ năng của hệ điều hành**: UI Automation và IAccessible2/MSAA trên Windows, NSAccessibility trên macOS, AT-SPI trên Linux. Đây là cùng API mà ứng dụng desktop dùng, nên screen reader làm việc với trình duyệt giống như với mọi ứng dụng khác.
4. **Screen reader (công nghệ hỗ trợ, assistive technology, AT)** truy vấn API này, đồng thời nghe các **sự kiện** mà trình duyệt phát ra khi cây thay đổi (focus đổi, node được thêm, state đổi).
5. **AT trình bày cho người dùng**: đọc thành tiếng ("Lưu, button"), xuất ra màn hình chữ nổi (braille), hoặc cho phép nhảy giữa các heading, landmark, link.

Hệ quả quan trọng: **những gì không có trong accessibility tree thì với người dùng screen reader nó không tồn tại**, dù trên màn hình rất rõ. Ngược lại, chữ bị ẩn bằng CSS kiểu `.sr-only` (vẫn nằm trong layout nhưng nhỏ 1px) vẫn có trong cây và vẫn được đọc. Bạn xem trực tiếp cây này trong Chrome DevTools (Elements → Accessibility, có chế độ xem cả cây) hoặc Firefox Accessibility Inspector.
:::
:::en
## 2. From the DOM to the user's ears: how the information travels

Screen readers don't read HTML and don't look at pixels. Information passes through a chain of layers, each owned by a different party:

1. **The browser builds the DOM and computes styles** as usual.
2. **The browser builds the accessibility tree** from DOM + CSS. It's a parallel tree, leaner than the DOM: meaningless `div`s/`span`s are often pruned or flattened, and elements hidden with `display: none`, `visibility: hidden`, the `hidden` attribute or `aria-hidden="true"` are removed. Each node holds a **role, name, state and description**. How HTML elements map to roles is specified by the W3C (the HTML-AAM document): `<button>` becomes role `button`, `<a href>` becomes `link`, `<h2>` becomes `heading` level 2.
3. **The browser exposes the tree through the OS accessibility API**: UI Automation and IAccessible2/MSAA on Windows, NSAccessibility on macOS, AT-SPI on Linux. These are the same APIs desktop apps use, so a screen reader treats the browser like any other application.
4. **The screen reader (assistive technology, AT)** queries that API and also listens to **events** the browser fires when the tree changes (focus moved, node added, state changed).
5. **The AT presents it to the user**: speech ("Save, button"), a braille display, or commands to jump between headings, landmarks and links.

The key consequence: **anything not in the accessibility tree doesn't exist for a screen reader user**, however obvious it is on screen. Conversely, text hidden with a `.sr-only`-style rule (still in layout but 1px in size) stays in the tree and is read out. You can inspect the tree in Chrome DevTools (Elements → Accessibility, including a full-tree view) or the Firefox Accessibility Inspector.
:::

```mermaid
flowchart LR
    DOM["DOM + CSS"] --> AX["Accessibility tree: role, name, state"]
    AX --> API["OS accessibility API (UIA, NSAccessibility, AT-SPI)"]
    API --> AT["Screen reader"]
    AX -- "events: focus, value, node added" --> API
    AT --> OUT["Speech or braille"]
    USER["User keystrokes"] --> AT
    AT -- "browse mode: AT handles keys" --> OUT
    AT -- "focus mode: keys passed to page" --> DOM
```

:::vi
## 3. Role, name, state: ba câu hỏi mỗi node phải trả lời

Mỗi node trong accessibility tree trả lời ba câu hỏi:

- **Role** (đây là cái gì?): `button`, `link`, `heading`, `textbox`, `checkbox`, `dialog`, `navigation`... Role quyết định người dùng **mong đợi tương tác gì**: button thì nhấn Enter/Space, link thì Enter, checkbox thì Space để đổi trạng thái, tabs thì phím mũi tên.
- **Name** (gọi nó là gì?): chuỗi được đọc ra, ví dụ "Lưu", "Email".
- **State/properties** (trạng thái hiện tại?): `checked`, `expanded`, `disabled`, `pressed`, `selected`, `invalid`, `required`... cùng **description** (thông tin phụ, ví dụ hint hoặc lỗi).

Screen reader ghép ba thứ này thành câu: "Nhớ đăng nhập, checkbox, not checked". Nếu thiếu role, người dùng không biết phải làm gì với nó; thiếu name, họ nghe "button" mà không biết nút gì; thiếu state, họ không biết menu đang mở hay đóng.

**Vì sao `<div onClick>` hỏng nặng?** So sánh những gì trình duyệt cho `<button>` miễn phí:

| Khả năng / Capability | `<button>` | `<div onClick>` |
|---|---|---|
| Role trong tree / Role in tree | `button` ✅ | none (generic) ❌ |
| Nằm trong thứ tự Tab / In Tab order | ✅ | ❌ |
| Enter và Space kích hoạt click / Enter and Space fire click | ✅ | ❌ |
| Name từ nội dung / Name from content | ✅ | ❌ (không có role nên không có ngữ cảnh) |
| `disabled` thật sự chặn tương tác / `disabled` really blocks interaction | ✅ | ❌ |
| Hoạt động với form submit / Works with form submit | ✅ | ❌ |

Thêm `role="button"` vào div chỉ sửa được dòng đầu tiên. Bạn vẫn phải tự thêm `tabIndex={0}`, tự bắt phím Enter và Space (lưu ý: nút gốc kích hoạt Space khi **nhả** phím, Enter khi **nhấn**), tự xử lý trạng thái disabled. Đó là lý do quy tắc số một: dùng thẻ gốc. Xem thêm [HTML ngữ nghĩa](#/frontend/fresher/html-semantic).
:::
:::en
## 3. Role, name, state: three questions every node must answer

Every node in the accessibility tree answers three questions:

- **Role** (what is it?): `button`, `link`, `heading`, `textbox`, `checkbox`, `dialog`, `navigation`... The role tells the user **what interaction to expect**: a button is pressed with Enter/Space, a link with Enter, a checkbox toggled with Space, tabs moved with arrow keys.
- **Name** (what is it called?): the string announced, e.g. "Save", "Email".
- **State/properties** (what's its current state?): `checked`, `expanded`, `disabled`, `pressed`, `selected`, `invalid`, `required`..., plus a **description** (supplementary info such as a hint or an error).

The screen reader combines them into a sentence: "Remember me, checkbox, not checked". Without a role, users don't know what to do with it; without a name, they hear "button" but not which one; without state, they don't know whether a menu is open or closed.

**Why is `<div onClick>` so broken?** Compare what the browser gives a `<button>` for free (table above). Adding `role="button"` to the div fixes only the first row. You still have to add `tabIndex={0}`, handle Enter and Space yourself (note: a native button activates on Space **release** and on Enter **press**), and handle the disabled state. That's why rule number one is: use the native element. See also [semantic HTML](#/frontend/fresher/html-semantic).
:::

```tsx
// ❌ Looks like a button, but: no role, no Tab focus, no Enter/Space, no name for icons
<div className="btn" onClick={save}><SaveIcon /></div>

// ❌ "Fixing" it with ARIA means re-implementing what <button> gives for free
<div role="button" tabIndex={0} aria-label="Save" onClick={save}
     onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') save() }}>
  <SaveIcon />
</div>

// ✅ Native element; icon-only button still needs an accessible name
<button type="button" onClick={save} aria-label="Save">
  <SaveIcon aria-hidden="true" />
</button>

// ✅ Links navigate, buttons act
<a href="/settings">Settings</a>
<button type="button" onClick={openMenu}>Open menu</button>
```

:::vi
## 4. Accessible name được tính thế nào

Tên của một phần tử không phải lúc nào cũng là text bên trong. W3C định nghĩa một thuật toán (Accessible Name and Description Computation). Rút gọn, trình duyệt thử lần lượt các nguồn sau và **dừng ở nguồn đầu tiên cho kết quả không rỗng**:

1. **`aria-labelledby`**: ghép text của các phần tử có id được liệt kê (theo đúng thứ tự). Nguồn này thắng mọi thứ khác, và đặc biệt nó **vẫn lấy được text của phần tử đang bị ẩn**.
2. **`aria-label`**: chuỗi viết thẳng trong thuộc tính.
3. **Cơ chế gốc của HTML**: `<label for>` hoặc label bọc ngoài cho input, `alt` cho `<img>`, `<caption>` cho bảng, `<legend>` cho `fieldset`.
4. **Nội dung bên trong**, nhưng chỉ với những role cho phép "name from content" như `button`, `link`, `heading`, `checkbox`, `menuitem`. Trình duyệt duyệt đệ quy các con, gồm cả `alt` của ảnh con. Role như `textbox`, `navigation`, `dialog` **không** lấy tên từ nội dung.
5. **Phương án cuối**: `title`, và với input là `placeholder`. Hai nguồn này kém tin cậy, đừng dựa vào.

Đi qua một ví dụ cụ thể:

| Markup | Bước dừng / Stops at | Name |
|---|---|---|
| `<button>Lưu</button>` | 4 | "Lưu" |
| `<button aria-label="Đóng">×</button>` | 2 | "Đóng" (ký tự × bị bỏ qua) |
| `<button><img src="x.svg" alt="Xóa"></button>` | 4 (alt của con) | "Xóa" |
| `<button><svg>...</svg></button>` | không bước nào | "" ❌ chỉ nghe "button" |
| `<label for="e">Email</label><input id="e">` | 3 | "Email" |
| `<input placeholder="Email">` | 5 | "Email" ⚠️ mất khi gõ, tương phản thấp |
| `<nav aria-labelledby="h">` + `<h2 id="h">Danh mục</h2>` | 1 | "Danh mục" |

Hai hệ quả thực tế. Một, `aria-label` **ghi đè** text hiển thị: `<button aria-label="Submit form">Gửi</button>` được đọc là "Submit form", người dùng điều khiển bằng giọng nói nói "bấm Gửi" sẽ không trúng. WCAG có tiêu chí "Label in Name": tên phải chứa chữ đang hiển thị. Hai, `aria-label` thường không được dịch bởi công cụ dịch tự động của trình duyệt như text thường, nên ưu tiên `aria-labelledby` trỏ tới text hiển thị khi có thể.
:::
:::en
## 4. How the accessible name is computed

An element's name isn't always its inner text. The W3C defines an algorithm (Accessible Name and Description Computation). Simplified, the browser tries these sources in order and **stops at the first one that yields a non-empty result**:

1. **`aria-labelledby`**: concatenates the text of the elements whose ids are listed (in that order). It beats everything else, and notably it **can read text from hidden elements**.
2. **`aria-label`**: a string written directly in the attribute.
3. **Native HTML mechanisms**: `<label for>` or a wrapping label for inputs, `alt` for `<img>`, `<caption>` for tables, `<legend>` for a `fieldset`.
4. **Inner content**, but only for roles that allow "name from content" such as `button`, `link`, `heading`, `checkbox`, `menuitem`. The browser walks the children recursively, including child images' `alt`. Roles like `textbox`, `navigation` and `dialog` do **not** take their name from content.
5. **Last resort**: `title`, and for inputs `placeholder`. Both are unreliable; don't depend on them.

The table above walks through concrete cases.

Two practical consequences. First, `aria-label` **overrides** visible text: `<button aria-label="Submit form">Gửi</button>` is announced as "Submit form", and a voice-control user saying "click Gửi" won't hit it. WCAG has a "Label in Name" criterion: the name must contain the visible text. Second, browsers' automatic page translation often doesn't translate `aria-label` the way it does normal text, so prefer `aria-labelledby` pointing at visible text when you can.
:::

```mermaid
flowchart TD
    S["Compute name for element"] --> A{"aria-labelledby set?"}
    A -- "Yes" --> A1["Join text of referenced elements"]
    A -- "No" --> B{"aria-label non-empty?"}
    B -- "Yes" --> B1["Use aria-label"]
    B -- "No" --> C{"Native label: label, alt, caption, legend?"}
    C -- "Yes" --> C1["Use native label"]
    C -- "No" --> D{"Role allows name from content?"}
    D -- "Yes" --> D1["Walk children text and alt"]
    D -- "No" --> E["Fallback: title or placeholder, else empty"]
```

:::vi
## 5. Screen reader dùng bàn phím thế nào: browse mode và focus mode

Một câu hỏi tự nhiên: nếu người dùng screen reader dùng bàn phím, sao họ đọc được đoạn văn, vốn không focus được bằng Tab? Câu trả lời là screen reader trên desktop (NVDA, JAWS) có hai chế độ:

1. **Browse mode** (JAWS gọi là virtual cursor): screen reader **chặn phím** trước khi trang nhận được. Phím mũi tên di chuyển từng dòng trong accessibility tree; phím `H` nhảy tới heading kế tiếp, `D` hoặc `R` tới landmark (tùy screen reader), `K` tới link, `F` tới form field. Trang web không thấy những phím này.
2. **Focus mode** (forms mode): khi người dùng vào một ô input hoặc một widget tương tác, screen reader chuyển sang chế độ chuyển phím thẳng cho trang, để gõ chữ và để phím mũi tên điều khiển widget.

VoiceOver trên macOS có mô hình riêng (VO cursor và phím VO) nhưng ý tưởng tương tự: có cách đọc nội dung không phụ thuộc focus.

Hệ quả cho developer:
- **Heading và landmark là "mục lục"**. Khảo sát người dùng screen reader nhiều năm liền cho thấy duyệt theo heading là cách tìm nội dung phổ biến. Cấu trúc `h1`→`h2`→`h3` hợp lý và các vùng `header`, `nav`, `main`, `footer` giúp họ nhảy thẳng tới chỗ cần.
- **Không cần làm mọi thứ focus được.** Đoạn văn không cần `tabIndex`; screen reader đọc được bằng browse mode. Thêm `tabIndex` vào text chỉ làm người dùng bàn phím (không dùng screen reader) phải Tab qua thêm nhiều điểm vô nghĩa.
- **Bàn phím của widget phải theo quy ước.** Trong focus mode, người dùng mong phím mũi tên chạy trong tabs hoặc menu đúng như ở ứng dụng desktop. Quy ước này được mô tả trong **WAI-ARIA Authoring Practices Guide (APG)**.
- **Cẩn thận với `role="application"`**: nó bảo screen reader tắt browse mode cho cả vùng đó, người dùng mất các phím nhảy heading. Chỉ dùng khi bạn thực sự tự xử lý toàn bộ bàn phím (ví dụ trình soạn thảo đồ họa).
:::
:::en
## 5. How screen reader users use the keyboard: browse mode and focus mode

A natural question: if screen reader users use the keyboard, how do they read paragraphs, which aren't Tab-focusable? Desktop screen readers (NVDA, JAWS) have two modes:

1. **Browse mode** (JAWS calls it the virtual cursor): the screen reader **intercepts keys** before the page sees them. Arrow keys move line by line through the accessibility tree; `H` jumps to the next heading, `D` or `R` to the next landmark (depending on the screen reader), `K` to links, `F` to form fields. The page never receives these keys.
2. **Focus mode** (forms mode): when the user enters an input or an interactive widget, the screen reader switches to passing keys straight to the page, so typing works and arrow keys control the widget.

VoiceOver on macOS has its own model (the VO cursor and VO modifier keys) but the idea is similar: there's a way to read content independent of focus.

Consequences for developers:
- **Headings and landmarks are the table of contents.** Screen reader user surveys have shown for years that navigating by headings is a common way to find content. A sensible `h1`→`h2`→`h3` structure and `header`, `nav`, `main`, `footer` regions let them jump straight to what they need.
- **Not everything needs to be focusable.** Paragraphs don't need `tabIndex`; screen readers read them in browse mode. Adding `tabIndex` to text only forces sighted keyboard users to Tab through more meaningless stops.
- **Widget keyboard behaviour must follow conventions.** In focus mode, users expect arrow keys to move within tabs or menus the way desktop apps do. Those conventions are documented in the **WAI-ARIA Authoring Practices Guide (APG)**.
- **Beware `role="application"`**: it tells the screen reader to turn off browse mode for that region, so users lose heading navigation. Use it only when you genuinely handle all keyboard interaction yourself (e.g. a graphics editor).
:::

:::vi
## 6. WCAG và cách tính độ tương phản

**WCAG** (Web Content Accessibility Guidelines) của W3C là chuẩn tham chiếu; phiên bản 2.2 được công bố năm 2023. Các tiêu chí nhóm theo 4 nguyên tắc **POUR**: Perceivable (cảm nhận được), Operable (thao tác được), Understandable (hiểu được), Robust (tương thích với công nghệ hỗ trợ). Mỗi tiêu chí có mức **A, AA, AAA**; mục tiêu phổ biến của doanh nghiệp và luật là **AA**.

**Độ tương phản được tính ra sao?** Không phải cảm tính, mà theo công thức:

1. Đổi mỗi kênh màu sRGB về khoảng 0–1 (chia 255).
2. "Tuyến tính hóa" từng kênh để bỏ hiệu ứng gamma: với giá trị c lớn hơn khoảng 0,04, tính `((c + 0.055) / 1.055) ^ 2.4`; giá trị nhỏ thì chia 12,92.
3. Tính **độ sáng tương đối** `L = 0.2126 R + 0.7152 G + 0.0722 B`. Hệ số xanh lá lớn nhất vì mắt người nhạy nhất với xanh lá, xanh dương nhỏ nhất.
4. Tỉ lệ tương phản = `(L_sáng + 0.05) / (L_tối + 0.05)`, chạy từ 1:1 (cùng màu) tới 21:1 (đen trên trắng). Số 0,05 mô phỏng ánh sáng môi trường phản chiếu trên màn hình.

Ví dụ chữ `#aaa` trên nền trắng: 170/255 ≈ 0,667; tuyến tính hóa được khoảng 0,40, nên L ≈ 0,40. Nền trắng L = 1. Tỉ lệ ≈ 1,05 / 0,45 ≈ **2,3:1**, trượt xa mức yêu cầu. Màu xám `#767676` là ví dụ hay được nhắc vì vừa đạt khoảng 4,5:1 trên nền trắng.

Ngưỡng mức AA: chữ thường **4.5:1**; chữ lớn (khoảng 24px thường hoặc 18,66px đậm trở lên) **3:1**; thành phần giao diện và đồ họa cần nhận biết (viền input, icon, focus ring) **3:1**. DevTools hiện tỉ lệ này ngay trong color picker.

Các yêu cầu khác bạn gặp hằng ngày:
- **Text thay thế**: ảnh mang nội dung cần `alt` mô tả ý nghĩa; ảnh trang trí dùng `alt=""` (rỗng, không phải bỏ thuộc tính) để bị loại khỏi tree. Thiếu hẳn `alt` thì một số screen reader đọc tên file.
- **Không truyền thông tin chỉ bằng màu**: lỗi form cần text, không chỉ viền đỏ (người mù màu đỏ-lục không phân biệt được).
- **Dùng được hoàn toàn bằng bàn phím**, không có "bẫy bàn phím"; **focus luôn nhìn thấy được**.
- **Label cho mọi input**; **thuộc tính `lang`** trên `<html>` để screen reader chọn đúng giọng đọc (thiếu nó, trang tiếng Việt có thể bị đọc bằng giọng tiếng Anh).
- **Kích thước vùng chạm**: WCAG 2.2 thêm tiêu chí kích thước mục tiêu tối thiểu, mức AA là 24×24 CSS px (có ngoại lệ).
- **Reflow và zoom**: phóng to 200% vẫn đọc được, nội dung reflow ở bề rộng 320 CSS px mà không cần cuộn ngang.
- **Tôn trọng `prefers-reduced-motion`** cho người dễ chóng mặt với chuyển động lớn.
:::
:::en
## 6. WCAG and how contrast is computed

**WCAG** (Web Content Accessibility Guidelines) from the W3C is the reference standard; version 2.2 was published in 2023. Its criteria are grouped under four **POUR** principles: Perceivable, Operable, Understandable, Robust (compatible with assistive technology). Each criterion has a level **A, AA or AAA**; the common target for companies and regulations is **AA**.

**How is contrast computed?** Not by eye, but by formula:

1. Convert each sRGB channel to the 0–1 range (divide by 255).
2. "Linearize" each channel to undo gamma: for values c above roughly 0.04, compute `((c + 0.055) / 1.055) ^ 2.4`; small values are divided by 12.92.
3. Compute **relative luminance** `L = 0.2126 R + 0.7152 G + 0.0722 B`. Green has the largest weight because the human eye is most sensitive to it; blue the smallest.
4. Contrast ratio = `(L_lighter + 0.05) / (L_darker + 0.05)`, ranging from 1:1 (same colour) to 21:1 (black on white). The 0.05 models ambient light reflecting off the screen.

Example, `#aaa` text on white: 170/255 ≈ 0.667; linearized it's about 0.40, so L ≈ 0.40. White has L = 1. Ratio ≈ 1.05 / 0.45 ≈ **2.3:1**, far below the requirement. Grey `#767676` is a commonly cited example because it just reaches about 4.5:1 on white.

AA thresholds: normal text **4.5:1**; large text (about 24px regular or 18.66px bold and up) **3:1**; UI components and meaningful graphics (input borders, icons, focus rings) **3:1**. DevTools shows the ratio right in the colour picker.

Other requirements you meet daily:
- **Text alternatives**: meaningful images need `alt` describing their meaning; decorative images use `alt=""` (empty, not omitted) so they're dropped from the tree. With `alt` missing entirely, some screen readers read out the file name.
- **Don't convey information by colour alone**: form errors need text, not just a red border (people with red-green colour blindness can't tell).
- **Fully keyboard operable**, with no "keyboard trap"; **focus always visible**.
- **A label for every input**; a **`lang` attribute** on `<html>` so the screen reader picks the right voice (without it, a Vietnamese page may be read with an English voice).
- **Target size**: WCAG 2.2 added a minimum target size criterion; at AA it's 24×24 CSS px (with exceptions).
- **Reflow and zoom**: readable at 200% zoom, content reflows at 320 CSS px width without horizontal scrolling.
- **Respect `prefers-reduced-motion`** for people prone to motion sickness.
:::

```css
/* Visible focus for keyboard users only */
button:focus-visible {
  outline: 3px solid #1a5fb4;
  outline-offset: 2px;
}

/* Respect the user's motion preference */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}

/* Visually hidden but still in the accessibility tree */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
```

:::vi
## 7. ARIA: sửa accessibility tree, không sửa hành vi

**ARIA** (Accessible Rich Internet Applications) là bộ thuộc tính cho phép bạn **ghi đè hoặc bổ sung** role, name, state của node trong accessibility tree. Cơ chế rất đơn giản: trình duyệt đọc các thuộc tính `role` và `aria-*` khi dựng tree và dùng chúng thay cho giá trị suy ra từ thẻ HTML. Ngoài việc đó, ARIA **không làm gì cả**: không thêm focus, không thêm xử lý phím, không đổi giao diện. Vì vậy ARIA là một **lời hứa** với người dùng: `role="tab"` hứa rằng phím mũi tên sẽ chuyển tab. Nếu bạn không viết code giữ lời hứa đó, người dùng bị lừa. Đó là ý nghĩa của câu **"No ARIA is better than bad ARIA"**.

Năm quy tắc dùng ARIA của W3C, tóm gọn:
1. Có thẻ HTML gốc phù hợp thì dùng nó.
2. Đừng đổi ngữ nghĩa gốc khi không cần (đừng `<h2 role="button">`, vì heading biến mất khỏi mục lục).
3. Mọi điều khiển ARIA tương tác phải dùng được bằng bàn phím.
4. Không đặt `role="presentation"` hoặc `aria-hidden="true"` lên phần tử focus được.
5. Mọi phần tử tương tác phải có accessible name.

**Vì sao quy tắc 4?** `aria-hidden="true"` xóa node khỏi tree, nhưng **không** xóa khỏi thứ tự Tab (thứ tự Tab do DOM và `tabIndex` quyết định, không do tree). Kết quả là "focus ma": người dùng Tab tới một nút, screen reader không đọc gì. Lỗi này hay xảy ra khi đặt `aria-hidden` lên cả vùng nền lúc mở modal mà quên các nút bên trong. Thuộc tính `inert` giải quyết đúng chỗ đó: nó vừa ẩn khỏi tree **vừa** chặn focus và click.

**State phải đồng bộ.** `aria-expanded`, `aria-pressed`, `aria-selected`, `aria-checked` là trạng thái động. Mỗi khi bạn đổi giá trị, trình duyệt cập nhật tree và phát sự kiện "state changed" để screen reader đọc ("expanded"). Quên cập nhật thì screen reader đọc sai: menu đã mở nhưng vẫn báo "collapsed". Trong React, gắn chúng trực tiếp vào state (`aria-expanded={open}`) để không bao giờ lệch.

Những thuộc tính hay dùng hợp lý: `aria-label`/`aria-labelledby` (đặt tên nút icon, dialog, vùng `nav` thứ hai), `aria-describedby` (gắn hint, lỗi), `aria-expanded` + `aria-controls` (nút mở menu, accordion), `aria-current="page"` (link trang hiện tại), `aria-hidden="true"` (icon trang trí), `aria-invalid` (ô lỗi). Với widget phức tạp (combobox, tabs, menu, tree, dialog) hãy theo **APG**, hoặc tốt hơn là dùng thư viện headless đã làm kỹ như Radix UI, React Aria, Headless UI.
:::
:::en
## 7. ARIA: it edits the accessibility tree, not behaviour

**ARIA** (Accessible Rich Internet Applications) is a set of attributes that let you **override or add to** a node's role, name and state in the accessibility tree. The mechanism is simple: the browser reads `role` and `aria-*` attributes while building the tree and uses them instead of the values it would derive from the HTML element. Beyond that, ARIA **does nothing**: no focus, no key handling, no visual change. So ARIA is a **promise** to the user: `role="tab"` promises that arrow keys switch tabs. If you don't write code to keep that promise, the user is misled. That's what **"No ARIA is better than bad ARIA"** means.

The W3C's five rules of ARIA use, condensed:
1. If a suitable native HTML element exists, use it.
2. Don't change native semantics unnecessarily (no `<h2 role="button">`, because the heading disappears from the outline).
3. All interactive ARIA controls must be keyboard operable.
4. Don't put `role="presentation"` or `aria-hidden="true"` on focusable elements.
5. Every interactive element must have an accessible name.

**Why rule 4?** `aria-hidden="true"` removes the node from the tree but **not** from the Tab order (Tab order comes from the DOM and `tabIndex`, not the tree). The result is "ghost focus": the user tabs to a button and the screen reader says nothing. It often happens when `aria-hidden` is put on the whole background while a modal is open, forgetting the buttons inside it. The `inert` attribute solves exactly that: it hides from the tree **and** blocks focus and clicks.

**State must stay in sync.** `aria-expanded`, `aria-pressed`, `aria-selected` and `aria-checked` are dynamic. Every time you change one, the browser updates the tree and fires a "state changed" event so the screen reader announces it ("expanded"). Forget to update it and the screen reader lies: the menu is open but still reported as "collapsed". In React, bind them directly to state (`aria-expanded={open}`) so they can never drift.

Commonly justified attributes: `aria-label`/`aria-labelledby` (naming icon buttons, dialogs, a second `nav`), `aria-describedby` (hints, errors), `aria-expanded` + `aria-controls` (menu triggers, accordions), `aria-current="page"` (the current page's link), `aria-hidden="true"` (decorative icons), `aria-invalid` (fields in error). For complex widgets (combobox, tabs, menu, tree, dialog) follow the **APG**, or better, use a headless library that has done the work, such as Radix UI, React Aria or Headless UI.
:::

```tsx
// Accessible form field: label, hint, error, invalid state
function EmailField({ error }: { error?: string }) {
  return (
    <div>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        autoComplete="email"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'email-hint email-error' : 'email-hint'}
      />
      <p id="email-hint">We'll never share your email.</p>
      {error && (
        <p id="email-error" role="alert">
          <ErrorIcon aria-hidden="true" /> {error}
        </p>
      )}
    </div>
  )
}
// Announced on focus: "Email, edit text, invalid entry, We'll never share your email. <error>"
// (exact wording varies by screen reader)
```

:::vi
## 8. Live region: thông báo những thay đổi không có focus

Screen reader chỉ tự đọc những gì **liên quan tới focus**: phần tử vừa được focus, state của nó đổi. Nhưng nhiều thay đổi xảy ra ở chỗ khác: "Đã thêm vào giỏ", "Đã lưu", số kết quả tìm kiếm. Người dùng sáng mắt liếc thấy; người dùng screen reader thì không biết gì. **Live region** là cơ chế để báo những thay đổi đó.

Cơ chế từng bước:
1. Bạn đánh dấu một vùng bằng `aria-live="polite"` (hoặc `role="status"`, tương đương polite), hay `aria-live="assertive"` (hoặc `role="alert"`).
2. Trình duyệt ghi nhận vùng này là live region khi nó có mặt trong tree.
3. Khi nội dung bên trong **thay đổi** (thêm text, thay text), trình duyệt phát sự kiện thay đổi kèm thông tin "đây là live region".
4. Screen reader nhận sự kiện và đưa nội dung mới vào hàng đợi đọc: **polite** chờ đọc xong câu hiện tại, **assertive** ngắt ngang để đọc ngay.

Từ bước 2 và 3 suy ra quy tắc quan trọng: **vùng live phải có sẵn trong DOM trước khi nội dung đổi**. Nếu bạn render cùng lúc cả vùng lẫn thông báo (`{msg && <div role="status">{msg}</div>}`), với trình duyệt đó là "node mới xuất hiện" chứ không phải "nội dung trong live region đổi", và nhiều tổ hợp trình duyệt + screen reader sẽ không đọc. Cách đúng: render vùng rỗng từ đầu, chỉ đổi text bên trong. Hai lưu ý thêm: đặt lại đúng chuỗi cũ có thể không được coi là thay đổi (một số team xóa rồi đặt lại sau một khoảng ngắn), và dùng `assertive` tiết kiệm, chỉ cho lỗi khẩn cấp, vì nó cắt ngang người dùng.
:::
:::en
## 8. Live regions: announcing changes away from focus

Screen readers only speak automatically about what **relates to focus**: the newly focused element, or a change to its state. But many changes happen elsewhere: "Added to cart", "Saved", the number of search results. Sighted users glance at them; screen reader users never find out. **Live regions** are the mechanism for announcing them.

Step by step:
1. You mark a region with `aria-live="polite"` (or `role="status"`, which implies polite), or `aria-live="assertive"` (or `role="alert"`).
2. The browser registers it as a live region once it's present in the tree.
3. When the content inside **changes** (text added or replaced), the browser fires a change event flagged as coming from a live region.
4. The screen reader receives the event and queues the new content for speech: **polite** waits until the current utterance ends, **assertive** interrupts to speak immediately.

Steps 2 and 3 give the key rule: **the live region must already be in the DOM before its content changes**. If you render the region and the message at the same moment (`{msg && <div role="status">{msg}</div>}`), the browser sees "a new node appeared", not "content inside a live region changed", and many browser + screen reader combinations say nothing. The fix: render the empty region up front and only change the text inside it. Two more notes: setting exactly the same string again may not count as a change (some teams clear it and set it again after a short delay), and use `assertive` sparingly, only for urgent errors, because it interrupts the user.
:::

```mermaid
sequenceDiagram
    participant App as React app
    participant DOM as DOM and AX tree
    participant SR as Screen reader
    App->>DOM: initial render, empty div role status
    DOM-->>SR: live region registered
    Note over App: user clicks Add to cart, focus stays on button
    App->>DOM: set text to Added to cart
    DOM-->>SR: text changed event in live region
    SR->>SR: wait for current speech (polite)
    SR-->>SR: speak Added to cart
```

:::vi
## 9. Quản lý focus: thứ tự Tab và modal

**Thứ tự Tab hoạt động thế nào?** Trình duyệt duy trì một "sequential focus navigation order": các phần tử focus được (link có `href`, button, input, phần tử có `tabIndex >= 0`) theo **thứ tự DOM**. `tabIndex={0}` đưa phần tử vào thứ tự tự nhiên; `tabIndex={-1}` cho phép `element.focus()` bằng code nhưng Tab bỏ qua; `tabIndex` dương được xếp **trước** tất cả phần tử khác, theo số tăng dần, nên một `tabIndex={3}` lạc chỗ sẽ kéo focus nhảy lung tung. Vì thứ tự theo DOM chứ không theo vị trí hiển thị, dùng CSS (`order`, `row-reverse`, absolute) đảo vị trí sẽ làm focus nhảy ngược với mắt nhìn.

**Modal** là chỗ focus hay hỏng nhất. Yêu cầu: khi mở thì focus vào trong; khi Tab thì không thoát ra nền; Esc đóng; khi đóng thì focus **trở về nút đã mở**; dialog có `role="dialog"` và tên qua `aria-labelledby`. Vì sao phải trả focus? Nếu không, sau khi modal biến mất, phần tử đang focus bị xóa khỏi DOM, focus rơi về `<body>`, người dùng bàn phím phải Tab lại từ đầu trang.

Theo dõi focus qua vòng đời của modal dùng `<dialog>` gốc:

| Bước | Hành động / Action | `document.activeElement` | Nền / Background |
|---|---|---|---|
| 1 | Người dùng Tab tới nút "Xóa" | nút Xóa | tương tác được |
| 2 | Enter, code lưu `triggerRef = activeElement`, gọi `showModal()` | phần tử focus được đầu tiên trong dialog (hoặc phần tử có `autofocus`) | inert |
| 3 | Tab nhiều lần | xoay vòng trong dialog (và thanh địa chỉ của trình duyệt), không vào nền | inert |
| 4 | Esc: trình duyệt phát `cancel` rồi `close` | dialog đóng | hết inert |
| 5 | `onClose` → parent đặt `open=false` → effect gọi `triggerRef.current.focus()` | nút Xóa | tương tác được |

`showModal()` lo bước 2, 3, 4: đặt dialog ở **top layer** (luôn nằm trên mọi thứ, không cần tranh z-index), làm phần còn lại của trang inert, và xử lý Esc. Chuẩn HTML hiện có quy định trả focus khi đóng dialog, nhưng hành vi giữa các trình duyệt từng không đồng nhất, nên code dưới đây vẫn trả focus một cách tường minh. Nếu tự làm modal bằng `div`, bạn phải tự viết cả 5 bước, gồm focus trap bắt Tab ở phần tử cuối để quay về phần tử đầu.
:::
:::en
## 9. Focus management: Tab order and modals

**How does Tab order work?** The browser maintains a "sequential focus navigation order": focusable elements (links with `href`, buttons, inputs, elements with `tabIndex >= 0`) in **DOM order**. `tabIndex={0}` puts an element into the natural order; `tabIndex={-1}` allows `element.focus()` from code but Tab skips it; positive `tabIndex` values are placed **before** every other element, in ascending order, so one stray `tabIndex={3}` makes focus jump around. Since the order follows the DOM, not visual position, using CSS (`order`, `row-reverse`, absolute positioning) to rearrange things makes focus move against what the eye sees.

**Modals** are where focus breaks most often. Requirements: on open, focus moves inside; Tab doesn't escape to the background; Esc closes; on close, focus **returns to the button that opened it**; the dialog has `role="dialog"` and a name via `aria-labelledby`. Why restore focus? Otherwise, when the modal disappears, the focused element is removed from the DOM, focus falls back to `<body>`, and keyboard users have to Tab from the top of the page again.

The table above tracks focus through the lifecycle of a modal built on native `<dialog>`.

`showModal()` handles steps 2, 3 and 4: it puts the dialog in the **top layer** (always above everything, no z-index fights), makes the rest of the page inert, and handles Esc. The HTML standard now specifies restoring focus when a dialog closes, but browser behaviour has historically been inconsistent, so the code below still restores focus explicitly. If you build a modal from a `div`, you must write all five steps yourself, including a focus trap that wraps Tab from the last element back to the first.
:::

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: "showModal(), save trigger"
    state Open {
        [*] --> FirstFocusable
        FirstFocusable --> NextFocusable: "Tab"
        NextFocusable --> FirstFocusable: "Tab wraps, background inert"
    }
    Open --> Closing: "Esc or Cancel button"
    Closing --> Closed: "close event, focus trigger"
```

```tsx
import { useEffect, useRef } from 'react'

// Native <dialog>: inert background, Esc to close, top layer.
// We add: open/close from props and restoring focus to the trigger.
function ConfirmDialog({ open, onClose, title, children }: {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) {
        triggerRef.current = document.activeElement as HTMLElement | null
        dialog.showModal() // focuses the first focusable element inside
      }
    } else {
      if (dialog.open) dialog.close()
      triggerRef.current?.focus() // restore focus to the opener (explicit, not left to the browser)
      triggerRef.current = null
    }
  }, [open])
  // Esc fires the native "close" event -> onClose -> parent sets open=false -> focus restored above

  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onClose={onClose}>
      <h2 id="dialog-title">{title}</h2>
      {children}
      <button type="button" onClick={onClose}>Cancel</button>
    </dialog>
  )
}

// Announcing dynamic changes: the region exists before the message changes
function CartStatus({ message }: { message: string }) {
  return <div role="status" aria-live="polite" className="sr-only">{message}</div>
}
```

:::vi
## 10. Roving tabindex, skip link và chuyển trang trong SPA

**Roving tabindex.** Với nhóm như tabs, toolbar, radio group, nếu mọi phần tử đều nằm trong thứ tự Tab thì một toolbar 10 nút bắt người dùng nhấn Tab 10 lần để đi qua. Quy ước APG: **cả nhóm chỉ là một điểm dừng Tab**, bên trong di chuyển bằng phím mũi tên. Cơ chế: đúng một phần tử có `tabIndex=0`, các phần tử còn lại `-1`; khi nhấn mũi tên, đổi `tabIndex` và gọi `.focus()` trên phần tử mới. Nhờ vậy khi Tab ra khỏi nhóm rồi Shift+Tab quay lại, focus về đúng phần tử đã chọn gần nhất.

Trạng thái với tabs A, B, C (A đang chọn):

| Bước | Phím / Key | tabIndex A, B, C | Focus |
|---|---|---|---|
| 1 | Tab vào nhóm | 0, -1, -1 | A |
| 2 | → | -1, 0, -1 | B (và với tabs tự kích hoạt: hiện panel B) |
| 3 | → | -1, -1, 0 | C |
| 4 | → (vòng lại) | 0, -1, -1 | A |
| 5 | Tab | 0, -1, -1 | ra khỏi nhóm, tới panel hoặc phần tử kế tiếp |

**Skip link**: link "Bỏ qua tới nội dung chính" ở đầu trang, ẩn cho tới khi được focus, trỏ tới `#main`. Không có nó, người dùng bàn phím phải Tab qua cả menu ở mỗi trang.

**Chuyển trang trong SPA.** Khi trình duyệt tải trang mới thật, nó reset focus về đầu document và screen reader thông báo tiêu đề trang mới. Router phía client chỉ thay DOM, nên: (1) screen reader không biết đã sang trang mới; (2) focus vẫn ở link vừa bấm, hoặc tệ hơn, link đó bị xóa khỏi DOM nên focus rơi về `body`. Cách xử lý phổ biến sau mỗi lần điều hướng: cập nhật `document.title`, chuyển focus tới `<h1>` của trang mới (đặt `tabIndex={-1}` để focus bằng code được), hoặc thông báo tên trang qua live region. Một số framework có hỗ trợ sẵn một phần (ví dụ route announcer), cần kiểm tra router cụ thể đang dùng (xem [routing trong SPA](#/frontend/junior/spa-routing)).
:::
:::en
## 10. Roving tabindex, skip links and SPA route changes

**Roving tabindex.** For groups like tabs, toolbars and radio groups, if every element were in the Tab order, a 10-button toolbar would take 10 Tab presses to get past. The APG convention: **the whole group is one Tab stop**, and arrow keys move within it. Mechanism: exactly one element has `tabIndex=0`, the rest `-1`; on an arrow key, swap the `tabIndex` values and call `.focus()` on the new element. So when you Tab out of the group and Shift+Tab back, focus returns to the most recently selected element.

The table above shows the state for tabs A, B, C (A selected).

**Skip link**: a "Skip to main content" link at the top of the page, hidden until focused, pointing to `#main`. Without it, keyboard users have to Tab through the whole menu on every page.

**SPA route changes.** When the browser loads a real new page, it resets focus to the top of the document and the screen reader announces the new page title. A client-side router only swaps DOM, so: (1) the screen reader doesn't know you're on a new page; (2) focus stays on the clicked link, or worse, that link is removed from the DOM and focus falls back to `body`. Common fixes after each navigation: update `document.title`, move focus to the new page's `<h1>` (with `tabIndex={-1}` so code can focus it), or announce the page name via a live region. Some frameworks partly handle this (e.g. a route announcer); check what your router actually does (see [SPA routing](#/frontend/junior/spa-routing)).
:::

```mermaid
flowchart TD
    C["User clicks a link"] --> R["Router swaps DOM, no page load"]
    R --> P1["Old link removed, focus falls to body"]
    R --> P2["Screen reader hears nothing"]
    R --> F["After navigation"]
    F --> T["Update document.title"]
    F --> H["Focus new h1 with tabIndex -1"]
    F --> L["Or announce page name in live region"]
    H --> OK["SR reads new heading, Tab continues from there"]
```

:::vi
## 11. Test accessibility thế nào?

Công cụ tự động chỉ bắt được những lỗi **có thể kiểm tra bằng máy**: thiếu `alt`, thiếu label, tương phản thấp, ARIA sai cú pháp, id trùng. Chúng không thể biết `alt` có mô tả đúng ảnh không, thứ tự focus có hợp lý không, modal có trả focus không. Vì vậy cần nhiều lớp:

1. **Linting**: `eslint-plugin-jsx-a11y` bắt lỗi ngay khi viết (thiếu `alt`, `onClick` trên `div` không có xử lý bàn phím...).
2. **Test tự động với axe-core**: `jest-axe`/`vitest-axe` trong component test, `@axe-core/playwright` trong E2E. Lighthouse cũng chấm điểm a11y dựa trên axe. Lưu ý: test trong jsdom không có layout thật, nên các rule về tương phản không đáng tin ở đó; chạy trong trình duyệt thật cho các rule này.
3. **Query theo role trong test**: `getByRole('button', { name: 'Lưu' })` của Testing Library thực chất dùng logic tương tự tính accessible name. Không tìm được bằng role và name nghĩa là screen reader cũng khó tìm (xem [test frontend](#/frontend/middle/frontend-testing)).
4. **Kiểm tra bàn phím thủ công**: rút chuột, đi hết luồng chính bằng Tab, Shift+Tab, Enter, Space, Esc, mũi tên. Luôn thấy focus ở đâu không? Có bị kẹt không?
5. **Screen reader**: VoiceOver (Cmd+F5 trên macOS) hoặc NVDA (miễn phí trên Windows) cho các luồng quan trọng.
6. **Zoom 200–400%**, chế độ tương phản cao, giả lập mù màu trong DevTools (Rendering → Emulate vision deficiencies).

Quan trọng nhất là đưa a11y vào **definition of done** và design system: component dùng chung (Button, Dialog, Tabs) làm đúng một lần thì cả app được lợi; sửa a11y vào cuối dự án luôn đắt hơn nhiều.
:::
:::en
## 11. How to test accessibility

Automated tools only catch **machine-checkable** issues: missing `alt`, missing labels, low contrast, invalid ARIA, duplicate ids. They can't tell whether an `alt` actually describes the image, whether the focus order makes sense, or whether a modal restores focus. So you need several layers:

1. **Linting**: `eslint-plugin-jsx-a11y` catches issues as you type (missing `alt`, `onClick` on a `div` with no keyboard handler...).
2. **Automated tests with axe-core**: `jest-axe`/`vitest-axe` in component tests, `@axe-core/playwright` in E2E. Lighthouse's a11y score is also axe-based. Note: jsdom has no real layout, so contrast rules aren't reliable there; run those in a real browser.
3. **Role-based queries in tests**: Testing Library's `getByRole('button', { name: 'Save' })` uses logic similar to the accessible name computation. If you can't find something by role and name, a screen reader user will struggle too (see [frontend testing](#/frontend/middle/frontend-testing)).
4. **Manual keyboard check**: unplug the mouse and walk the main flows with Tab, Shift+Tab, Enter, Space, Esc, arrows. Can you always see where focus is? Do you get stuck?
5. **Screen reader**: VoiceOver (Cmd+F5 on macOS) or NVDA (free on Windows) for critical flows.
6. **Zoom to 200–400%**, high-contrast mode, and colour-blindness emulation in DevTools (Rendering → Emulate vision deficiencies).

Most important: put a11y in the **definition of done** and the design system. Shared components (Button, Dialog, Tabs) done right once benefit the whole app; fixing a11y at the end of a project is always far more expensive.
:::

:::vi
## 12. Lỗi hay gặp

- `<div onClick>` / `<span onClick>` thay cho `<button>`; `<a>` không có `href` dùng làm nút (không focus được, không có role link).
- `outline: none` toàn cục mà không có focus style thay thế; dùng `:focus-visible` để chỉ hiện khi dùng bàn phím.
- Input chỉ có `placeholder`, không có `label`.
- `alt` vô nghĩa như "image", "photo", tên file; ngược lại, ảnh trang trí có alt dài, hoặc bỏ hẳn `alt` thay vì `alt=""`.
- Nút icon không có accessible name (SVG không cho tên).
- `aria-label` đè lên text hiển thị khác nghĩa; `role` thừa trên thẻ gốc.
- `aria-hidden="true"` lên vùng chứa phần tử focus được, gây focus ma; nên dùng `inert`.
- `aria-expanded` không cập nhật theo state thật.
- Modal không trả focus, không đóng bằng Esc, Tab chạy ra phía sau.
- Render live region cùng lúc với thông báo, khiến screen reader im lặng.
- `tabIndex` dương; đảo thứ tự hiển thị bằng CSS khác thứ tự DOM.
- Điểm Lighthouse 100 rồi cho rằng trang đã accessible.
:::
:::en
## 12. Common mistakes

- `<div onClick>` / `<span onClick>` instead of `<button>`; `<a>` without `href` used as a button (not focusable, no link role).
- A global `outline: none` with no replacement; use `:focus-visible` to show focus only for keyboard users.
- Inputs with only a `placeholder` and no `label`.
- Meaningless `alt` such as "image", "photo" or a file name; conversely, long alt on decorative images, or omitting `alt` instead of `alt=""`.
- Icon buttons with no accessible name (an SVG gives no name).
- An `aria-label` that overrides visible text with something different; redundant `role` on native elements.
- `aria-hidden="true"` on a container with focusable elements, causing ghost focus; use `inert`.
- `aria-expanded` not kept in sync with real state.
- Modals that don't restore focus, don't close on Esc, or let Tab escape behind them.
- Rendering a live region together with its message, so the screen reader stays silent.
- Positive `tabIndex`; visual order rearranged with CSS so it differs from DOM order.
- Getting a Lighthouse score of 100 and assuming the page is accessible.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Accessibility tree là gì? Screen reader biết một phần tử là nút bằng cách nào? / What is the accessibility tree, and how does a screen reader know something is a button?</summary>

:::vi
Trình duyệt dựng accessibility tree từ DOM và CSS, lược bỏ phần bị ẩn và các div không mang nghĩa, rồi đưa cây ra qua API trợ năng của hệ điều hành như UI Automation hay NSAccessibility. Mỗi node có role, accessible name, state và description. Screen reader truy vấn API đó và nghe sự kiện khi cây thay đổi, chứ không nhìn giao diện. Một `<button>` được ánh xạ sẵn thành role `button`, tên lấy từ text bên trong, nằm trong thứ tự Tab và kích hoạt bằng Enter/Space. `<div onClick>` chỉ là một node generic, nên người dùng screen reader và bàn phím không dùng được. Em kiểm tra cây này trong tab Accessibility của DevTools.
:::
:::en
The browser builds the accessibility tree from the DOM and CSS, pruning hidden parts and meaningless divs, and exposes it through OS accessibility APIs such as UI Automation or NSAccessibility. Each node has a role, an accessible name, state and a description. The screen reader queries that API and listens for change events; it doesn't look at the visual UI. A `<button>` maps to role `button`, gets its name from its text, is in the Tab order and activates on Enter/Space. A `<div onClick>` is just a generic node, so screen reader and keyboard users can't use it. I check the tree in the DevTools Accessibility pane.
:::

</details>

<details>
<summary>Q2. Khi nào nên dùng ARIA, khi nào không? / When should you use ARIA, and when not?</summary>

:::vi
ARIA chỉ sửa role, name, state trong accessibility tree, không thêm hành vi nào. Vì vậy quy tắc đầu tiên là dùng thẻ HTML gốc khi có, vì thẻ gốc có sẵn focus, bàn phím và state. `role="button"` trên div vẫn bắt em tự viết tabIndex và xử lý Enter/Space. Em dùng ARIA khi HTML không đủ diễn đạt: `aria-label` cho nút icon, `aria-expanded` gắn với state cho nút mở menu, `aria-describedby` cho lỗi form, live region để thông báo thay đổi, hoặc widget như combobox theo APG. ARIA sai còn tệ hơn không có: ví dụ `aria-hidden` trên vùng chứa nút tạo ra focus ma, hoặc `aria-expanded` không cập nhật làm screen reader báo sai trạng thái.
:::
:::en
ARIA only edits role, name and state in the accessibility tree; it adds no behaviour. So the first rule is to use native HTML when it exists, since native elements come with focus, keyboard handling and state. `role="button"` on a div still makes me write tabIndex and Enter/Space handling myself. I use ARIA when HTML can't express something: `aria-label` on icon buttons, `aria-expanded` bound to state on menu triggers, `aria-describedby` for form errors, live regions for announcements, or widgets like a combobox following the APG. Bad ARIA is worse than none: `aria-hidden` on a container with buttons creates ghost focus, and a stale `aria-expanded` makes the screen reader report the wrong state.
:::

</details>

<details>
<summary>Q3. Bạn làm một modal accessible như thế nào? / How do you build an accessible modal?</summary>

:::vi
Khi mở, em lưu phần tử đang focus, chuyển focus vào trong modal, giữ focus trong đó khi Tab và làm phần nền inert. Esc đóng modal, và khi đóng thì trả focus về nút đã mở nó; nếu không, phần tử focus bị xóa và focus rơi về `body`. Modal có `role="dialog"` và tên qua `aria-labelledby` trỏ tới tiêu đề. Hiện nay em ưu tiên `<dialog>` với `showModal()` vì nó đặt dialog ở top layer, làm nền inert và xử lý Esc; em vẫn trả focus tường minh và đồng bộ với state của React qua sự kiện `close`. Hoặc em dùng thư viện headless như Radix hay React Aria.
:::
:::en
On open, I save the focused element, move focus into the modal, keep it there while tabbing and make the background inert. Esc closes it, and on close focus returns to the button that opened it; otherwise the focused element is removed and focus falls back to `body`. The modal has `role="dialog"` and a name via `aria-labelledby` pointing at its heading. These days I prefer `<dialog>` with `showModal()`, which puts it in the top layer, makes the background inert and handles Esc; I still restore focus explicitly and sync React state through the `close` event. Or I use a headless library such as Radix or React Aria.
:::

</details>

<details>
<summary>Q4. Trong một SPA, chuyển trang có vấn đề gì về a11y? / What's the accessibility problem with route changes in an SPA?</summary>

:::vi
Tải trang thật thì trình duyệt reset focus về đầu document và screen reader đọc tiêu đề mới. Router phía client chỉ thay DOM, nên screen reader không biết đã sang trang mới, và focus vẫn ở link vừa bấm, có khi link đó đã bị xóa khiến focus rơi về `body`. Em xử lý bằng cách sau khi route đổi thì cập nhật `document.title`, chuyển focus tới `<h1>` của trang mới (đặt `tabIndex={-1}`) hoặc thông báo qua một live region có sẵn. Em cũng thêm skip link. Cần kiểm tra router đang dùng hỗ trợ sẵn tới đâu.
:::
:::en
On a real page load, the browser resets focus to the top of the document and the screen reader announces the new title. A client-side router only swaps DOM, so the screen reader doesn't know the page changed, and focus stays on the clicked link, or that link has been removed and focus falls back to `body`. After a route change I update `document.title` and move focus to the new page's `<h1>` (with `tabIndex={-1}`), or announce it through a pre-existing live region. I also add a skip link. I'd check how much the router already handles.
:::

</details>

<details>
<summary>Q5. Đoạn code này có những lỗi a11y nào? / What accessibility problems does this code have?</summary>

```tsx
<div className="card" onClick={() => navigate(`/product/${id}`)}>
  <img src={product.image} />
  <span style={{ color: '#aaa' }}>{product.name}</span>
  <div className="icon-heart" onClick={toggleFavorite} />
</div>
```

:::vi
Card điều hướng bằng `div onClick` nên không focus được và không phải link (không mở tab mới được, screen reader không liệt kê trong danh sách link); nên dùng `<a href>` (hoặc `Link` của router) bọc tiêu đề. Ảnh thiếu `alt`, có screen reader sẽ đọc tên file. Chữ `#aaa` trên nền trắng chỉ khoảng 2,3:1, không đạt 4.5:1. Nút yêu thích là `div` không có role, không focus được và không có tên; cần `<button type="button" aria-label="Thêm vào yêu thích" aria-pressed={isFavorite}>`. Ngoài ra đặt nút bên trong vùng click của card gây xung đột (click nút cũng điều hướng); nên tách nút ra ngoài link.
:::
:::en
The card navigates via `div onClick`, so it isn't focusable and isn't a link (can't open in a new tab, not listed in the screen reader's links list); use an `<a href>` (or the router's `Link`) around the title. The image has no `alt`, so some screen readers read the file name. `#aaa` on white is only about 2.3:1, failing 4.5:1. The favourite button is a `div` with no role, no focus and no name; it should be `<button type="button" aria-label="Add to favourites" aria-pressed={isFavorite}>`. Also, nesting the button inside the card's click area causes conflicts (clicking it also navigates); keep the button outside the link.
:::

</details>

<details>
<summary>Q6. Vì sao live region của tôi không được đọc? / Why isn't my live region being announced?</summary>

:::vi
Nguyên nhân hay gặp nhất là vùng live được render cùng lúc với thông báo, ví dụ `{msg && <div role="status">{msg}</div>}`. Trình duyệt chỉ coi là "nội dung live region thay đổi" khi vùng đó đã có trong accessibility tree từ trước; một node mới xuất hiện kèm sẵn text thì nhiều tổ hợp screen reader bỏ qua. Cách sửa là render vùng rỗng ngay từ đầu và chỉ đổi text bên trong. Các nguyên nhân khác: đặt lại đúng chuỗi cũ nên không được tính là thay đổi, vùng nằm trong phần tử `aria-hidden` hoặc `display: none`, hoặc thông báo polite bị chen bởi việc screen reader đang đọc thứ khác.
:::
:::en
The most common cause is rendering the region together with the message, e.g. `{msg && <div role="status">{msg}</div>}`. The browser only treats it as "live region content changed" if the region was already in the accessibility tree; a new node that appears with text already inside is ignored by many screen reader combinations. The fix is to render the empty region from the start and only change its text. Other causes: setting exactly the same string again so it doesn't count as a change, the region sitting inside an `aria-hidden` or `display: none` ancestor, or a polite message being drowned out while the screen reader is speaking something else.
:::

</details>

:::vi
## 14. Tóm tắt

- Screen reader đọc accessibility tree (role, name, state) qua API của hệ điều hành; thứ gì không có trong tree thì không tồn tại với họ.
- Accessible name tính theo thứ tự: `aria-labelledby` → `aria-label` → label gốc → nội dung → title/placeholder.
- WCAG 2.2 mức AA: tương phản 4.5:1 (tính từ độ sáng tương đối), bàn phím, focus thấy được, label, alt, `lang`.
- ARIA chỉ sửa tree, không thêm hành vi; state phải đồng bộ; không có ARIA còn hơn ARIA sai.
- Live region phải có sẵn trong DOM trước khi nội dung đổi.
- Focus: thứ tự theo DOM, modal (vào, giữ, Esc, trả focus), roving tabindex, chuyển route trong SPA.
- Kết hợp lint, axe, test theo role với kiểm tra bàn phím và screen reader thủ công.
:::
:::en
## 14. Summary

- Screen readers read the accessibility tree (role, name, state) through OS APIs; anything not in the tree doesn't exist for them.
- The accessible name is computed in order: `aria-labelledby` → `aria-label` → native label → content → title/placeholder.
- WCAG 2.2 AA: 4.5:1 contrast (computed from relative luminance), keyboard operability, visible focus, labels, alt, `lang`.
- ARIA only edits the tree and adds no behaviour; state must stay in sync; no ARIA beats bad ARIA.
- A live region must be in the DOM before its content changes.
- Focus: order follows the DOM; modals (move in, trap, Esc, restore); roving tabindex; SPA route changes.
- Combine linting, axe and role-based tests with manual keyboard and screen reader checks.
:::
