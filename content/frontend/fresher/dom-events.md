---
title_vi: "DOM và event: bubbling, capturing, delegation"
title_en: "DOM and events: bubbling, capturing, delegation"
summary_vi: DOM là gì, trình duyệt làm gì từ lúc bạn bấm chuột tới lúc listener chạy, sự kiện đi qua những phần tử nào và vì sao một listener ở thẻ cha xử lý được cả nghìn nút con? Bài này mổ xẻ cây DOM, thuật toán dispatch với event path, ba pha capturing/target/bubbling, hành vi mặc định, passive listener và event delegation.
summary_en: What is the DOM, what does the browser do between your mouse click and your listener running, which elements does an event pass through, and how can one listener on a parent handle a thousand child buttons? This takes apart the DOM tree, the dispatch algorithm and its event path, the capturing/target/bubbling phases, default actions, passive listeners and event delegation.
tags: javascript, dom, events, browser, interview
---

:::vi
## 1. Vấn đề: HTML chỉ là chữ, giao diện cần một mô hình sống

File HTML là một chuỗi văn bản. Trình duyệt không thể "click" vào một chuỗi, cũng không thể đổi màu một đoạn chữ trong chuỗi mỗi khi người dùng gõ phím. Nó cần một cấu trúc dữ liệu trong bộ nhớ mà cả trình duyệt lẫn JavaScript cùng đọc và sửa được. Cấu trúc đó là **DOM**.

Bài toán thứ hai là tương tác. Một trang có hàng nghìn phần tử lồng nhau. Khi người dùng bấm vào một icon nằm trong nút, nút nằm trong một dòng của bảng, dòng nằm trong bảng... thì ai được báo? Chỉ icon? Hay cả nút, dòng, bảng? Nếu mỗi tầng đều muốn phản ứng (nút xóa dòng, bảng đếm số click, trang đóng menu đang mở), cần một quy tắc rõ ràng về **thứ tự** và **cách dừng**. Đó là mô hình sự kiện của DOM: capturing, target, bubbling.

Hiểu kỹ hai thứ này giúp bạn trả lời được những câu hỏi rất hay gặp: vì sao `querySelector` trả `null`, vì sao click vào icon trong nút thì code không chạy, vì sao gắn một listener cho cả danh sách lại tốt hơn gắn cho từng dòng.
:::
:::en
## 1. The problem: HTML is just text, a UI needs a live model

An HTML file is a string of text. The browser can't "click" a string, nor recolor a piece of it every time the user presses a key. It needs an in-memory data structure that both the browser and JavaScript can read and modify. That structure is the **DOM**.

The second problem is interaction. A page has thousands of nested elements. When the user presses an icon inside a button, inside a table row, inside a table... who gets notified? Only the icon? Or also the button, the row, the table? If every level wants to react (the button deletes the row, the table counts clicks, the page closes an open menu), you need clear rules about **order** and **how to stop**. That's the DOM event model: capturing, target, bubbling.

Understanding both lets you answer very common questions: why does `querySelector` return `null`, why does clicking the icon inside a button not run your code, why is one listener for the whole list better than one per row.
:::

:::vi
## 2. DOM được dựng như thế nào

Khi nhận HTML từ mạng, trình duyệt chạy qua các bước sau:

1. **Tokenize:** HTML parser đọc từng ký tự và cắt thành token: thẻ mở `<ul>`, đoạn chữ, thẻ đóng `</ul>`...
2. **Dựng cây:** mỗi token thẻ mở tạo một **node** và gắn vào node cha hiện tại; thẻ đóng thì quay lên cha. Chữ trở thành **text node**. Kết quả là một cây, gốc là `document`, ngay dưới là `<html>`.
3. **Tự sửa lỗi:** parser HTML không bao giờ "báo lỗi rồi dừng" như parser JSON. Nó có quy tắc sửa lỗi được chuẩn hóa: thiếu `<tbody>` thì tự thêm, quên đóng `<p>` thì tự đóng. Vì thế DOM có thể khác mã nguồn.
4. **Gặp `<script>` thường (không `defer`/`async`):** parser **dừng lại**, tải và chạy script, rồi mới dựng tiếp. Script lúc đó chỉ thấy phần cây đã được dựng **phía trên** nó. Đây chính là nguyên nhân kinh điển của lỗi `querySelector` trả `null`.
5. **Xong:** khi parse hết, trình duyệt bắn sự kiện `DOMContentLoaded`. Ảnh, font có thể vẫn đang tải; sự kiện `load` đến sau.

Mỗi node là một **object** JavaScript thật, có thuộc tính (`parentNode`, `children`, `textContent`...) và phương thức (`append`, `remove`...). Element trong DOM kế thừa theo chuỗi: `HTMLButtonElement` → `HTMLElement` → `Element` → `Node` → `EventTarget`. Lớp cuối cùng, **`EventTarget`**, là nơi `addEventListener` được định nghĩa. Đó là lý do mọi node, cả `window` và `document`, đều nhận được sự kiện.

Sơ đồ dưới đây là DOM của đoạn HTML trong phần ví dụ code (danh sách todo). Hãy để ý: chữ cũng là node, và cây này chính là "đường đi" mà sự kiện sẽ dùng ở các phần sau.
:::
:::en
## 2. How the DOM is built

When HTML arrives from the network, the browser goes through these steps:

1. **Tokenize:** the HTML parser reads characters and cuts them into tokens: an opening `<ul>` tag, a piece of text, a closing `</ul>` tag...
2. **Build the tree:** each opening-tag token creates a **node** attached to the current parent; a closing tag moves back up to the parent. Text becomes **text nodes**. The result is a tree rooted at `document`, with `<html>` right below.
3. **Error recovery:** the HTML parser never "reports an error and stops" like a JSON parser. It has standardized recovery rules: a missing `<tbody>` gets inserted, an unclosed `<p>` gets closed. So the DOM can differ from the source.
4. **A plain `<script>` (no `defer`/`async`):** the parser **stops**, downloads and runs the script, then continues. At that moment the script only sees the part of the tree built **above** it. That's the classic cause of `querySelector` returning `null`.
5. **Done:** once parsing finishes, the browser fires `DOMContentLoaded`. Images and fonts may still be loading; the `load` event comes later.

Every node is a real JavaScript **object** with properties (`parentNode`, `children`, `textContent`...) and methods (`append`, `remove`...). DOM elements inherit along a chain: `HTMLButtonElement` → `HTMLElement` → `Element` → `Node` → `EventTarget`. The last class, **`EventTarget`**, is where `addEventListener` is defined. That's why every node, as well as `window` and `document`, can receive events.

The diagram below is the DOM for the HTML in the code example (a todo list). Notice that text is a node too, and that this tree is exactly the "road" events will travel in the next sections.
:::

```mermaid
flowchart TD
    W["window (not a node, but an EventTarget)"] --> D["document"]
    D --> H["html"]
    H --> HEAD["head"]
    H --> B["body"]
    B --> UL["ul#todo-list"]
    UL --> LI1["li data-id=1"]
    UL --> LI2["li data-id=2"]
    LI1 --> T1["text: Learn Flexbox"]
    LI1 --> BTN["button.delete"]
    BTN --> SVG["svg icon"]
    LI2 --> T2["text: Learn Grid"]
```

:::vi
## 3. DOM không phải file HTML, và thao tác DOM có giá

Một điểm hay bị nhầm: **DOM không phải là file HTML**. File HTML chỉ là nguyên liệu ban đầu. Sau khi dựng, DOM sống độc lập: JavaScript thêm phần tử thì DOM có, nhưng "View source" (xem file gốc) thì không. Tab Elements trong DevTools hiển thị **DOM hiện tại**.

**Chọn phần tử:**

- `querySelector(selector)`: phần tử **đầu tiên** khớp selector CSS, theo thứ tự duyệt cây từ trên xuống; không có thì `null`.
- `querySelectorAll(selector)`: **NodeList tĩnh**, tức một "ảnh chụp" tại thời điểm gọi. DOM đổi sau đó thì danh sách không đổi. Có `forEach`, nhưng không có `map`/`filter`; chuyển bằng `Array.from()` hoặc `[...list]`.
- `getElementsByClassName`, `children`: trả về **HTMLCollection "sống"**, tự cập nhật khi DOM đổi. Duyệt bằng chỉ số rồi xóa phần tử trong lúc duyệt sẽ bị nhảy cóc, vì độ dài và vị trí thay đổi ngay dưới chân vòng lặp.
- `element.closest(selector)`: đi **ngược lên** từ chính phần tử qua từng cha, trả về phần tử đầu tiên khớp. Đây là công cụ chính của event delegation.

**Đọc và sửa:**

- `textContent`: chuỗi được coi là **chữ**. Trình duyệt tạo một text node, không chạy HTML parser, nên `<script>` trong chuỗi chỉ hiện ra nguyên văn. An toàn với dữ liệu người dùng.
- `innerHTML`: chuỗi được **đưa qua HTML parser**, sinh ra node thật. Nếu chuỗi đến từ người dùng, kẻ xấu có thể chèn `<img src=x onerror="...">` và mã đó chạy: lỗ hổng XSS. Xem [Bảo mật frontend](#/frontend/middle/frontend-security). Thêm nữa, `list.innerHTML += '<li>..</li>'` thực chất là đọc toàn bộ HTML cũ, nối chuỗi, rồi **phá hủy và dựng lại mọi node con**: listener gắn trên các node cũ mất sạch, trạng thái input đang gõ cũng mất.
- `classList.add/remove/toggle`: đổi giao diện bằng class thay vì sửa `style` từng thuộc tính, để CSS giữ phần trình bày.
- `dataset`: đọc thuộc tính `data-*`, ví dụ `data-id="1"` thành `el.dataset.id`.

**Vì sao thao tác DOM "đắt":** mỗi thay đổi có thể khiến trình duyệt phải tính lại style và layout (vị trí, kích thước) trước khi vẽ. Trình duyệt gom các thay đổi lại và chỉ tính khi cần, nhưng nếu bạn xen kẽ "ghi rồi đọc kích thước" (ví dụ sửa style rồi đọc `offsetHeight` trong vòng lặp), nó buộc phải tính layout ngay ở mỗi vòng. Khi thêm nhiều phần tử, dựng chúng trong một `DocumentFragment` (một "thùng chứa" không nằm trong trang) rồi chèn một lần. Chi tiết về quá trình render có ở bài [Critical rendering path](#/frontend/middle/browser-rendering).
:::
:::en
## 3. The DOM isn't the HTML file, and DOM work has a cost

A common confusion: **the DOM isn't the HTML file**. The file is only the starting material. Once built, the DOM lives on its own: if JavaScript adds an element, the DOM has it but "View source" (the original file) doesn't. The Elements panel in DevTools shows **the current DOM**.

**Selecting elements:**

- `querySelector(selector)`: the **first** element matching a CSS selector in top-down tree order, or `null`.
- `querySelectorAll(selector)`: a **static NodeList**, a "snapshot" taken at call time. Later DOM changes don't affect it. It has `forEach` but not `map`/`filter`; convert with `Array.from()` or `[...list]`.
- `getElementsByClassName`, `children`: return a **live HTMLCollection** that updates as the DOM changes. Looping by index while removing items skips elements, because the length and positions shift under the loop.
- `element.closest(selector)`: walks **up** from the element itself through each parent and returns the first match. It's the main tool of event delegation.

**Reading and writing:**

- `textContent`: the string is treated as **text**. The browser creates a text node without running the HTML parser, so a `<script>` in the string just shows up literally. Safe for user data.
- `innerHTML`: the string goes **through the HTML parser** and produces real nodes. If it comes from a user, an attacker can inject `<img src=x onerror="...">` and that code runs: an XSS hole. See [Frontend security](#/frontend/middle/frontend-security). Also, `list.innerHTML += '<li>..</li>'` actually reads all the old HTML, concatenates, then **destroys and rebuilds every child node**: listeners on the old nodes are gone, and so is the state of any input being typed in.
- `classList.add/remove/toggle`: change appearance via classes instead of individual `style` properties, so CSS keeps owning presentation.
- `dataset`: reads `data-*` attributes, e.g. `data-id="1"` becomes `el.dataset.id`.

**Why DOM work is "expensive":** each change may force the browser to recompute styles and layout (positions, sizes) before painting. Browsers batch changes and compute lazily, but if you interleave "write, then read a size" (e.g. setting a style then reading `offsetHeight` inside a loop), you force a layout on every iteration. When adding many elements, build them in a `DocumentFragment` (a container that isn't in the page) and insert once. The rendering process is covered in [Critical rendering path](#/frontend/middle/browser-rendering).
:::

```js
const list = document.querySelector('#todo-list')

function addTodo(text) {
  const li = document.createElement('li')
  li.className = 'todo'
  li.dataset.id = crypto.randomUUID()
  li.textContent = text // ✅ safe even if text contains <script>
  list.append(li)
}

// ❌ XSS risk if text comes from a user, and it rebuilds every existing <li>
// list.innerHTML += `<li>${text}</li>`

// Rendering many items with a single insertion
function renderTodos(todos) {
  const fragment = document.createDocumentFragment()
  for (const todo of todos) {
    const li = document.createElement('li')
    li.textContent = todo.title
    fragment.append(li)
  }
  list.replaceChildren(fragment) // one insertion into the live page
}

// ❌ Live collection pitfall: removing while looping by index skips items
const items = list.getElementsByClassName('done')
// for (let i = 0; i < items.length; i++) items[i].remove()
// ✅ Copy to a static array first
for (const el of [...items]) el.remove()
```

:::vi
## 4. addEventListener: đăng ký thực chất là lưu vào một danh sách

`addEventListener(type, callback, options)` không "kết nối" gì với hệ điều hành. Nó chỉ làm một việc: thêm một bản ghi vào **danh sách listener** (event listener list) của đúng object đó. Mỗi bản ghi gồm: `type`, `callback`, cờ `capture`, `once`, `passive`, và `signal` nếu có.

Hệ quả trực tiếp của cơ chế này:

1. **Chống trùng:** nếu đã có bản ghi với cùng `type` + cùng `callback` + cùng cờ `capture`, lệnh thêm bị bỏ qua. Gắn cùng một hàm hai lần không làm nó chạy hai lần. Nhưng hai arrow function trông giống hệt nhau là hai object khác nhau, nên đều được thêm.
2. **Gỡ phải khớp đúng:** `removeEventListener` tìm bản ghi theo `type` + `callback` + `capture`. Truyền một arrow function mới viết lại thì không tìm thấy gì. Quên truyền `{ capture: true }` khi gỡ một listener capture cũng không gỡ được.
3. **Thứ tự:** các listener trên cùng một phần tử, cùng pha, chạy theo **thứ tự đăng ký**.
4. **`onclick = fn` khác hẳn:** thuộc tính `onclick` là một "khe" duy nhất. Gán lần hai ghi đè lần một. `addEventListener` thì cộng dồn.

Các `options` quan trọng:

- `{ once: true }`: bản ghi tự bị xóa ngay trước lần chạy đầu tiên.
- `{ capture: true }`: chạy ở pha capturing (phần 6).
- `{ passive: true }`: hứa sẽ không gọi `preventDefault()` (phần 8).
- `{ signal }`: truyền `signal` của một `AbortController`; gọi `controller.abort()` sẽ gỡ **mọi** listener đăng ký bằng signal đó. Rất tiện khi một component cần dọn dẹp nhiều listener cùng lúc.

Listener nhận một **event object**. Ngoài `type`, `target`, `currentTarget`, nó có `eventPhase` (1 = capturing, 2 = at target, 3 = bubbling), `bubbles` (sự kiện này có bubble không), `cancelable` (có chặn được hành vi mặc định không), `defaultPrevented` và `isTrusted` (`true` nếu do người dùng thật tạo ra, `false` nếu do script `dispatchEvent`).
:::
:::en
## 4. addEventListener: registering really means appending to a list

`addEventListener(type, callback, options)` doesn't "connect" anything to the operating system. It does one thing: append an entry to that object's **event listener list**. Each entry holds `type`, `callback`, the `capture` flag, `once`, `passive`, and a `signal` if given.

Direct consequences of this mechanism:

1. **Deduplication:** if an entry with the same `type` + same `callback` + same `capture` flag exists, the add is ignored. Adding the same function twice doesn't make it run twice. But two identical-looking arrow functions are two different objects, so both get added.
2. **Removal must match exactly:** `removeEventListener` looks up the entry by `type` + `callback` + `capture`. A freshly rewritten arrow function finds nothing. Forgetting `{ capture: true }` when removing a capture listener also removes nothing.
3. **Order:** listeners on the same element in the same phase run in **registration order**.
4. **`onclick = fn` is different:** the `onclick` property is a single slot. A second assignment overwrites the first. `addEventListener` accumulates.

Important `options`:

- `{ once: true }`: the entry is removed right before its first run.
- `{ capture: true }`: run in the capturing phase (section 6).
- `{ passive: true }`: a promise not to call `preventDefault()` (section 8).
- `{ signal }`: pass an `AbortController`'s `signal`; calling `controller.abort()` removes **every** listener registered with that signal. Handy when a component must clean up several listeners at once.

The listener receives an **event object**. Besides `type`, `target`, `currentTarget`, it has `eventPhase` (1 = capturing, 2 = at target, 3 = bubbling), `bubbles` (does this event bubble), `cancelable` (can its default action be prevented), `defaultPrevented`, and `isTrusted` (`true` if a real user produced it, `false` if a script called `dispatchEvent`).
:::

```js
function onResize() { console.log('resized') }

window.addEventListener('resize', onResize)
window.addEventListener('resize', onResize)       // ignored: same type + callback + capture
window.removeEventListener('resize', onResize)    // ✅ removed

window.addEventListener('resize', () => console.log('x'))
window.removeEventListener('resize', () => console.log('x')) // ❌ different function object, nothing removed

// Remove a whole group at once
const controller = new AbortController()
window.addEventListener('scroll', () => {/* ... */}, { signal: controller.signal })
document.addEventListener('keydown', () => {/* ... */}, { signal: controller.signal })
controller.abort() // both listeners are gone
```

:::vi
## 5. Từ cú click chuột tới listener: trình duyệt làm gì

Đây là phần nhiều người bỏ qua. Khi bạn bấm chuột, chuỗi việc xảy ra như sau:

1. **Phần cứng và hệ điều hành** nhận tín hiệu, gửi cho tiến trình trình duyệt kèm tọa độ trên màn hình.
2. **Hit testing:** trình duyệt dùng thông tin layout (hộp nào nằm ở đâu, cái nào đè lên cái nào theo z-index) để tìm phần tử **sâu nhất** nằm dưới con trỏ. Phần tử đó trở thành **target**. Nếu bạn bấm trúng icon `<svg>` trong nút, target là `<svg>`, không phải `<button>`. Phần tử có `pointer-events: none` bị bỏ qua khi hit test.
3. **Xếp hàng:** trình duyệt tạo các sự kiện tương ứng (`pointerdown`, `mousedown`, rồi khi nhả chuột `pointerup`, `mouseup`, `click`) và đưa việc dispatch vào task queue của luồng chính. Liên hệ: [Event loop](#/frontend/junior/event-loop).
4. **Tính event path:** khi bắt đầu dispatch, trình duyệt đi từ target ngược lên qua từng cha tới `document` rồi `window`, ghi lại danh sách này. Danh sách được **chốt một lần**: nếu một listener xóa phần tử khỏi DOM giữa chừng, sự kiện vẫn đi tiếp theo đường đã chốt.
5. **Chạy ba pha** trên path đó (phần 6), gọi lần lượt các listener khớp.
6. **Hành vi mặc định:** khi dispatch xong, trình duyệt kiểm tra cờ "canceled". Nếu không listener nào gọi `preventDefault()`, nó thực hiện hành vi mặc định: theo link, submit form, đưa focus vào input... Đó là lý do `preventDefault()` gọi ở bất kỳ listener nào trên đường đi đều có tác dụng: hành vi mặc định chỉ xảy ra **sau** khi mọi listener đã chạy.

Sơ đồ tuần tự dưới đây gom các bước đó cho một cú click vào link `<a>` có listener trên `<ul>` bọc ngoài.
:::
:::en
## 5. From a mouse click to your listener: what the browser does

This is the part most people skip. When you press the mouse, this happens:

1. **Hardware and the OS** pick up the signal and send it to the browser process with screen coordinates.
2. **Hit testing:** the browser uses layout information (which box is where, which overlaps which by z-index) to find the **deepest** element under the pointer. That element becomes the **target**. If you hit the `<svg>` icon inside a button, the target is the `<svg>`, not the `<button>`. Elements with `pointer-events: none` are skipped during hit testing.
3. **Queuing:** the browser creates the corresponding events (`pointerdown`, `mousedown`, then on release `pointerup`, `mouseup`, `click`) and queues their dispatch as tasks on the main thread. See [Event loop](#/frontend/junior/event-loop).
4. **Compute the event path:** when dispatch starts, the browser walks from the target up through every parent to `document` and then `window`, and records that list. The list is **fixed once**: if a listener removes an element from the DOM midway, the event keeps following the recorded path.
5. **Run the three phases** along that path (section 6), calling matching listeners in turn.
6. **Default action:** after dispatch, the browser checks the "canceled" flag. If no listener called `preventDefault()`, it performs the default action: follow the link, submit the form, focus the input... That's why `preventDefault()` works from any listener along the path: the default action only happens **after** all listeners have run.

The sequence diagram below puts those steps together for a click on an `<a>` link with a listener on the surrounding `<ul>`.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser engine
    participant Q as Task queue
    participant L as Listeners on path
    U->>B: mouse press and release at x,y
    B->>B: hit test finds deepest element (target = a)
    B->>Q: queue dispatch of click
    Q->>B: event loop runs the dispatch task
    B->>B: build path a, li, ul, body, html, document, window
    B->>L: capturing phase, window down to li
    B->>L: target phase on a
    B->>L: bubbling phase, li up to window
    L-->>B: ul listener called preventDefault
    B->>B: check canceled flag
    Note over B: canceled, so no navigation happens
```

:::vi
## 6. Ba pha của event, từng bước một

Với event path đã chốt `[window, document, html, body, ul, li, button]` (target là `button`), thuật toán dispatch làm như sau:

1. **Capturing phase** (`eventPhase = 1`): duyệt path **từ `window` xuống tới cha trực tiếp của target**. Tại mỗi node, gọi các listener đăng ký với `capture: true`.
2. **Target phase** (`eventPhase = 2`): tại chính target, gọi listener của target. Ở trình duyệt hiện đại, listener capture của target chạy trước listener thường của target (trước đây một số trình duyệt chạy theo thứ tự đăng ký, nên đừng dựa vào chi tiết này).
3. **Bubbling phase** (`eventPhase = 3`): **chỉ khi `event.bubbles` là `true`**, duyệt ngược từ cha của target lên tới `window`, gọi các listener thường (không capture).

Trong suốt quá trình, trình duyệt cập nhật `event.currentTarget` thành node đang được xử lý. `event.target` thì giữ nguyên. Khi dispatch kết thúc, `currentTarget` được đặt về `null`: nếu bạn `console.log(event)` rồi mở ra xem sau, hoặc đọc `event.currentTarget` sau một `await`, bạn sẽ thấy `null`. Muốn dùng sau thì lưu vào biến ngay từ đầu.

**Vì sao có hai chiều?** Lý do lịch sử: thời kỳ đầu, Netscape cho sự kiện đi từ ngoài vào trong (capturing), còn Internet Explorer cho đi từ trong ra ngoài (bubbling). Chuẩn DOM của W3C giữ cả hai: đi xuống trước, đi lên sau. Thực tế, bubbling là mặc định vì nó tự nhiên hơn: phần tử cụ thể nhất phản ứng trước, cấp chung hơn phản ứng sau. Capturing hữu ích khi cấp ngoài cần chạy **trước** mọi thứ bên trong, ví dụ ghi log mọi click hay chặn tương tác khi đang có modal.

**Không phải sự kiện nào cũng bubble.** `focus`, `blur`, `mouseenter`, `mouseleave`, `load` của ảnh, `scroll` trên một phần tử... không bubble (`event.bubbles === false`). Chúng vẫn có pha capturing, nên listener capture ở cha vẫn bắt được. Với focus, chuẩn cung cấp cặp có bubble là `focusin`/`focusout`.

Bảng dưới theo dõi đoạn HTML ở phần ví dụ code khi người dùng bấm vào chữ "Click" (một `<span>` trong nút):
:::
:::en
## 6. The three event phases, step by step

Given the fixed event path `[window, document, html, body, ul, li, button]` (target is `button`), the dispatch algorithm does this:

1. **Capturing phase** (`eventPhase = 1`): walk the path **from `window` down to the target's direct parent**. At each node, call listeners registered with `capture: true`.
2. **Target phase** (`eventPhase = 2`): at the target itself, call the target's listeners. In modern browsers the target's capture listeners run before its non-capture listeners (some browsers used to follow registration order, so don't rely on this detail).
3. **Bubbling phase** (`eventPhase = 3`): **only if `event.bubbles` is `true`**, walk back from the target's parent up to `window`, calling regular (non-capture) listeners.

Throughout, the browser updates `event.currentTarget` to the node being processed. `event.target` stays fixed. When dispatch ends, `currentTarget` is reset to `null`: if you `console.log(event)` and expand it later, or read `event.currentTarget` after an `await`, you'll see `null`. Store it in a variable up front if you need it later.

**Why two directions?** History: early on, Netscape sent events from the outside in (capturing) while Internet Explorer sent them from the inside out (bubbling). The W3C DOM standard kept both: down first, then up. In practice bubbling is the default because it's more natural: the most specific element reacts first, more general levels react later. Capturing is useful when an outer level must run **before** anything inside, e.g. logging every click or blocking interaction while a modal is open.

**Not every event bubbles.** `focus`, `blur`, `mouseenter`, `mouseleave`, an image's `load`, `scroll` on an element... don't bubble (`event.bubbles === false`). They still have a capturing phase, so a capture listener on a parent still catches them. For focus, the standard provides the bubbling pair `focusin`/`focusout`.

The table below traces the HTML in the code example when the user presses the "Click" text (a `<span>` inside the button):
:::

```mermaid
flowchart TB
    subgraph Capture["1. Capturing phase (down)"]
        direction TB
        CW["window"] --> CD["document"] --> CB["body"] --> CO["div#outer"]
    end
    subgraph Target["2. Target phase"]
        TS["span (event.target)"]
    end
    subgraph Bubble["3. Bubbling phase (up, only if bubbles is true)"]
        direction BT
        BBTN["button#btn"] --> BO["div#outer"] --> BB["body"] --> BW["document, then window"]
    end
    CO --> TS
    TS --> BBTN
```

```html
<div id="outer">
  <button id="btn"><span>Click</span></button>
</div>

<script>
  const outer = document.querySelector('#outer')
  const btn = document.querySelector('#btn')

  outer.addEventListener('click', () => console.log('outer capture'), { capture: true })
  outer.addEventListener('click', (e) => {
    console.log('outer bubble', 'target:', e.target.tagName, 'currentTarget:', e.currentTarget.id)
  })
  btn.addEventListener('click', (e) => console.log('button, phase', e.eventPhase))

  // Clicking the <span> text logs:
  // outer capture
  // button, phase 3        <- the button is an ancestor of the span, so it runs while bubbling
  // outer bubble target: SPAN currentTarget: outer
</script>
```

:::vi
| Bước | Node đang xử lý (`currentTarget`) | `eventPhase` | Listener chạy | In ra |
|---|---|---|---|---|
| 1 | `window`, `document`, `html`, `body` | 1 | không có listener capture | |
| 2 | `div#outer` | 1 | listener capture của outer | `outer capture` |
| 3 | `button#btn` | 1 | không có (listener của nút là loại thường) | |
| 4 | `span` (target) | 2 | không có listener | |
| 5 | `button#btn` | 3 | listener thường của nút | `button, phase 3` |
| 6 | `div#outer` | 3 | listener thường của outer | `outer bubble ... SPAN ... outer` |
| 7 | `body` → `window` | 3 | không có | |
| 8 | hết path | | kiểm tra cờ canceled, chạy hành vi mặc định của nút | |

Điểm đáng chú ý ở bước 5: nút **không phải target**. Target là `span`. Listener của nút chạy ở pha bubbling vì nút là tổ tiên của span. Đây chính là lý do so sánh `event.target === btn` thất bại khi bấm vào chữ hoặc icon bên trong nút.
:::
:::en
| Step | Node being processed (`currentTarget`) | `eventPhase` | Listener run | Prints |
|---|---|---|---|---|
| 1 | `window`, `document`, `html`, `body` | 1 | no capture listeners | |
| 2 | `div#outer` | 1 | outer's capture listener | `outer capture` |
| 3 | `button#btn` | 1 | none (the button's listener is a regular one) | |
| 4 | `span` (target) | 2 | no listeners | |
| 5 | `button#btn` | 3 | the button's regular listener | `button, phase 3` |
| 6 | `div#outer` | 3 | outer's regular listener | `outer bubble ... SPAN ... outer` |
| 7 | `body` → `window` | 3 | none | |
| 8 | end of path | | check the canceled flag, run the button's default action | |

The notable point is step 5: the button **isn't the target**. The target is the `span`. The button's listener runs during bubbling because the button is an ancestor of the span. That's exactly why comparing `event.target === btn` fails when the user presses the text or icon inside the button.
:::

:::vi
## 7. Ba cách "dừng": stopPropagation, stopImmediatePropagation, preventDefault

Mỗi event object mang vài cờ nội bộ. Thuật toán dispatch kiểm tra các cờ này ở những thời điểm khác nhau:

- **`stopPropagation()`** bật cờ "stop propagation". Trình duyệt **vẫn chạy nốt mọi listener còn lại trên node hiện tại**, nhưng trước khi chuyển sang node tiếp theo trên path, nó kiểm tra cờ và dừng. Hành vi mặc định **không bị ảnh hưởng**.
- **`stopImmediatePropagation()`** bật cả cờ trên và cờ "stop immediate propagation". Trình duyệt kiểm tra cờ này **trước mỗi listener**, nên các listener còn lại trên **cùng node** cũng bị bỏ qua.
- **`preventDefault()`** bật cờ "canceled", nhưng chỉ khi `event.cancelable` là `true` và listener không phải passive. Sự kiện **vẫn lan truyền bình thường**. Cờ chỉ được đọc ở cuối, khi trình duyệt quyết định có làm hành vi mặc định hay không. `event.defaultPrevented` cho biết cờ đã bật chưa.

Ví dụ: trên `ul` có hai listener click A và B, trên `body` có listener C. Bấm vào một `li`:

| Listener A gọi | A chạy | B chạy | C chạy | Hành vi mặc định |
|---|---|---|---|---|
| (không gọi gì) | ✅ | ✅ | ✅ | ✅ |
| `stopPropagation()` | ✅ | ✅ | ❌ | ✅ |
| `stopImmediatePropagation()` | ✅ | ❌ | ❌ | ✅ |
| `preventDefault()` | ✅ | ✅ | ✅ | ❌ |

`return false` trong listener của `addEventListener` **không có tác dụng gì**. Nó chỉ có nghĩa với thuộc tính kiểu `onclick` (tương đương `preventDefault`) và trong jQuery (tương đương cả hai).

**Vì sao nên hạn chế `stopPropagation()`:** nhiều tính năng dựa vào việc sự kiện nổi tới cấp cao: dropdown "đóng khi click ra ngoài" nghe click trên `document`, công cụ analytics nghe ở `window`, và React gắn listener ở phần tử gốc của ứng dụng. Chặn lan truyền ở một nút làm những thứ đó âm thầm hỏng, và rất khó tìm nguyên nhân. Thay vì chặn, thường có cách tốt hơn: ở listener cấp cao, kiểm tra `event.target.closest(...)` để bỏ qua những click không liên quan.
:::
:::en
## 7. Three ways to "stop": stopPropagation, stopImmediatePropagation, preventDefault

Every event object carries a few internal flags. The dispatch algorithm checks them at different moments:

- **`stopPropagation()`** sets the "stop propagation" flag. The browser **still runs every remaining listener on the current node**, but before moving to the next node on the path it checks the flag and stops. The default action is **not affected**.
- **`stopImmediatePropagation()`** sets that flag plus a "stop immediate propagation" flag. The browser checks this one **before every listener**, so the remaining listeners on the **same node** are skipped too.
- **`preventDefault()`** sets the "canceled" flag, but only if `event.cancelable` is `true` and the listener isn't passive. The event **keeps propagating normally**. The flag is only read at the end, when the browser decides whether to perform the default action. `event.defaultPrevented` tells you whether it's set.

Example: a `ul` has two click listeners A and B, and `body` has listener C. Click an `li`:

| Listener A calls | A runs | B runs | C runs | Default action |
|---|---|---|---|---|
| (nothing) | ✅ | ✅ | ✅ | ✅ |
| `stopPropagation()` | ✅ | ✅ | ❌ | ✅ |
| `stopImmediatePropagation()` | ✅ | ❌ | ❌ | ✅ |
| `preventDefault()` | ✅ | ✅ | ✅ | ❌ |

`return false` inside an `addEventListener` listener **does nothing**. It only means something for `onclick`-style properties (equivalent to `preventDefault`) and in jQuery (equivalent to both).

**Why avoid `stopPropagation()`:** many features rely on events reaching higher levels: a dropdown that "closes on outside click" listens on `document`, analytics tools listen on `window`, and React attaches listeners at the app's root element. Stopping propagation on one button silently breaks those, and the cause is very hard to find. Instead of stopping, there's usually a better way: in the high-level listener, check `event.target.closest(...)` to ignore irrelevant clicks.
:::

:::vi
## 8. Passive listener: vì sao cuộn trang có thể bị giật

Hành vi mặc định của `touchmove` và `wheel` là **cuộn trang**. Vấn đề: trình duyệt chỉ biết có được cuộn hay không **sau khi** mọi listener chạy xong, vì bất kỳ listener nào cũng có thể gọi `preventDefault()`. Nếu có listener `wheel` trên `document` và listener đó chạy mất 100ms, mỗi lần lăn chuột trang phải đợi 100ms mới cuộn. Kết quả là cuộn bị khựng.

`{ passive: true }` giải quyết bằng một lời hứa: "listener này sẽ không gọi `preventDefault()`". Có lời hứa đó, trình duyệt cuộn ngay (việc cuộn có thể do compositor thread xử lý, tách khỏi luồng chính) và chạy listener song song về mặt thời gian. Nếu listener passive vẫn gọi `preventDefault()`, lời gọi bị bỏ qua và trình duyệt in cảnh báo ra console.

Một số trình duyệt (Chrome, Firefox) mặc định coi listener `touchstart`, `touchmove`, `wheel` gắn trên `window`, `document` hoặc `body` là passive. Nếu bạn thật sự cần chặn cuộn ở đó (ví dụ một canvas vẽ tay), phải ghi rõ `{ passive: false }`. Cách tốt hơn cho nhiều trường hợp là CSS `touch-action` hoặc `overscroll-behavior`, vì trình duyệt biết trước mà không phải chờ JS.
:::
:::en
## 8. Passive listeners: why scrolling can stutter

The default action of `touchmove` and `wheel` is **scrolling**. The problem: the browser only knows whether it may scroll **after** all listeners finish, since any of them could call `preventDefault()`. If there's a `wheel` listener on `document` that takes 100ms, every wheel turn waits 100ms before scrolling. The result is janky scrolling.

`{ passive: true }` fixes this with a promise: "this listener won't call `preventDefault()`". With that promise the browser scrolls immediately (scrolling can be handled by the compositor thread, separate from the main thread) and runs the listener alongside. If a passive listener calls `preventDefault()` anyway, the call is ignored and the browser logs a console warning.

Some browsers (Chrome, Firefox) treat `touchstart`, `touchmove` and `wheel` listeners on `window`, `document` or `body` as passive by default. If you really need to block scrolling there (e.g. a drawing canvas), you must write `{ passive: false }` explicitly. For many cases the CSS properties `touch-action` or `overscroll-behavior` are better, because the browser knows in advance without waiting for JS.
:::

```js
// ✅ Scroll position tracking never needs to cancel scrolling
window.addEventListener('scroll', updateProgressBar, { passive: true })

// ✅ A drawing canvas must stop the page from scrolling while drawing
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault()
  draw(e.touches[0])
}, { passive: false })
```

:::vi
## 9. Event delegation: một listener cho cả nghìn phần tử

**Event delegation** (ủy quyền sự kiện) là gắn **một listener ở phần tử cha** thay vì gắn vào từng con. Nó hoạt động được chính vì cơ chế ở phần 6: click vào bất kỳ con nào cũng nổi lên tới cha, và `event.target` cho biết con nào bị bấm.

Thuật toán trong listener của cha:

1. Lấy `event.target`: phần tử sâu nhất bị bấm, có thể là `<svg>`, `<path>` hay `<span>`.
2. Gọi `event.target.closest('button.delete')`: đi ngược lên từ target, tìm phần tử gần nhất khớp selector.
3. Nếu kết quả là `null`: click không trúng nút xóa nào, bỏ qua.
4. Kiểm tra `container.contains(button)`: `closest` có thể đi vượt ra ngoài container và khớp một phần tử bên ngoài (ví dụ container nằm trong một `.delete` khác). Kiểm tra này loại bỏ trường hợp đó.
5. Từ nút tìm được, lấy dữ liệu cần thiết (ví dụ `button.closest('li').dataset.id`) và xử lý.

**Lợi ích:**

- **Tự áp dụng cho phần tử thêm sau.** Đây là lợi ích lớn nhất. Listener nằm ở cha, cha luôn tồn tại; các dòng mới chỉ cần nằm bên trong là được xử lý, không cần gắn lại.
- **Ít listener hơn:** 1000 dòng chỉ cần 1 listener thay vì 1000 bản ghi listener và 1000 hàm.
- **Một chỗ xử lý,** dễ đọc và dễ gỡ (chỉ một `removeEventListener`).

**Hạn chế:** không dùng trực tiếp được với sự kiện không bubble (dùng `focusin`/`focusout` thay `focus`/`blur`, hoặc listener capture); một listener bên trong gọi `stopPropagation()` sẽ chặn mất; và với sự kiện bắn dày đặc như `mousemove`, listener ở cha chạy cho mọi chuyển động trong vùng, nên phải lọc thật nhanh.

React cũng dựa trên ý tưởng này: từ React 17, React gắn listener ở phần tử gốc nơi ứng dụng được mount (trước đó là ở `document`), rồi tự điều phối sự kiện tới đúng component.
:::
:::en
## 9. Event delegation: one listener for a thousand elements

**Event delegation** means attaching **one listener to a parent** instead of one per child. It works precisely because of the mechanism in section 6: a click on any child bubbles up to the parent, and `event.target` tells you which child was pressed.

The algorithm inside the parent's listener:

1. Take `event.target`: the deepest element pressed, possibly an `<svg>`, `<path>` or `<span>`.
2. Call `event.target.closest('button.delete')`: walk up from the target to the nearest element matching the selector.
3. If the result is `null`: the click didn't hit a delete button, ignore it.
4. Check `container.contains(button)`: `closest` can walk past the container and match an element outside it (e.g. if the container sits inside another `.delete`). This check rules that out.
5. From the found button, read what you need (e.g. `button.closest('li').dataset.id`) and handle it.

**Benefits:**

- **Works for elements added later.** This is the biggest benefit. The listener lives on the parent, which always exists; new rows just need to be inside it to be handled, with no re-binding.
- **Fewer listeners:** 1000 rows need 1 listener instead of 1000 listener entries and 1000 functions.
- **One place to handle things,** easy to read and easy to remove (a single `removeEventListener`).

**Limitations:** it doesn't work directly with non-bubbling events (use `focusin`/`focusout` instead of `focus`/`blur`, or a capture listener); an inner listener calling `stopPropagation()` blocks it; and for dense events like `mousemove`, the parent's listener runs for every movement in the area, so filtering must be fast.

React builds on this idea too: since React 17, React attaches listeners at the root element the app is mounted into (previously on `document`) and dispatches events to the right component itself.
:::

```mermaid
flowchart TD
    A["click bubbles up to ul#todo-list"] --> B["btn = event.target.closest('button.delete')"]
    B --> C{"btn found?"}
    C -- "No" --> X["ignore: click was elsewhere in the list"]
    C -- "Yes" --> D{"list.contains(btn)?"}
    D -- "No" --> X
    D -- "Yes" --> E["item = btn.closest('li')"]
    E --> F["read item.dataset.id"]
    F --> G["delete todo, remove item"]
```

```html
<ul id="todo-list">
  <li data-id="1">Learn Flexbox <button class="delete"><svg><!-- icon --></svg></button></li>
  <li data-id="2">Learn Grid <button class="delete"><svg><!-- icon --></svg></button></li>
</ul>

<script>
  const list = document.querySelector('#todo-list')

  // ✅ One listener handles every current and future delete button
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button.delete')
    if (!button || !list.contains(button)) return

    const item = button.closest('li')
    console.log('Delete todo', item.dataset.id)
    item.remove()
  })

  // Focus delegation: focus does not bubble, focusin does
  list.addEventListener('focusin', (event) => {
    event.target.closest('li')?.classList.add('is-focused')
  })

  // Form: stop the page reload, handle with JS
  document.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    console.log(Object.fromEntries(data))
  })
</script>
```

:::vi
## 10. Sự kiện tự tạo và dispatchEvent

Bạn có thể tự tạo sự kiện để các phần của ứng dụng giao tiếp với nhau: `new CustomEvent('todo:added', { detail: todo, bubbles: true })` rồi `element.dispatchEvent(event)`. Ba điểm khác với sự kiện thật:

1. **Mặc định không bubble và không cancelable.** Sự kiện tự tạo có `bubbles: false`, `cancelable: false` trừ khi bạn ghi rõ. Quên `bubbles: true` là lỗi phổ biến nhất: listener ở cha không bao giờ nhận được.
2. **`dispatchEvent` chạy đồng bộ.** Mọi listener chạy xong ngay trong lời gọi, rồi mới tới dòng tiếp theo. Nó trả về `false` nếu sự kiện cancelable và có listener đã gọi `preventDefault()`. Sự kiện thật từ người dùng thì đi qua task queue.
3. **`isTrusted` là `false`,** và sự kiện tự tạo nói chung không kích hoạt hành vi mặc định của trình duyệt. Riêng `element.click()` là ngoại lệ: nó chạy cả hành vi kích hoạt (activation behavior) như theo link hay tick checkbox.
:::
:::en
## 10. Custom events and dispatchEvent

You can create your own events so parts of the app can talk to each other: `new CustomEvent('todo:added', { detail: todo, bubbles: true })` then `element.dispatchEvent(event)`. Three differences from real events:

1. **No bubbling and not cancelable by default.** Constructed events have `bubbles: false`, `cancelable: false` unless you say otherwise. Forgetting `bubbles: true` is the most common bug: the parent's listener never fires.
2. **`dispatchEvent` is synchronous.** All listeners finish inside the call before the next line runs. It returns `false` if the event is cancelable and a listener called `preventDefault()`. Real user events go through the task queue.
3. **`isTrusted` is `false`,** and constructed events generally don't trigger the browser's default actions. `element.click()` is the exception: it also runs activation behavior such as following a link or toggling a checkbox.
:::

```js
const list = document.querySelector('#todo-list')
document.body.addEventListener('todo:added', (e) => console.log('added', e.detail.title))

console.log('before')
list.dispatchEvent(new CustomEvent('todo:added', {
  detail: { title: 'Learn events' },
  bubbles: true, // without this, body never hears it
}))
console.log('after')
// before, added Learn events, after  <- synchronous dispatch
```

:::vi
## 11. Thực tế và lỗi hay gặp

**Thực tế:**

- Dùng delegation cho danh sách, bảng, menu có nhiều phần tử hoặc phần tử thay đổi động.
- Gỡ listener khi không cần nữa, nhất là listener trên `window`/`document` của một component đã bị gỡ khỏi trang. Nếu không, hàm listener giữ tham chiếu tới dữ liệu của component, bộ nhớ không được giải phóng (**memory leak**), và mỗi lần mở lại component lại thêm một listener chạy trùng. `AbortController` gỡ cả nhóm một lần.
- Với sự kiện bắn liên tục (`scroll`, `resize`, `input`, `mousemove`), dùng debounce/throttle hoặc `requestAnimationFrame` để không chạy việc nặng hàng chục lần mỗi giây, và đánh dấu `passive` khi không cần chặn cuộn.
- Script đặt trong `<head>` thì dùng thuộc tính `defer`: script tải song song và chỉ chạy khi DOM đã dựng xong, ngay trước `DOMContentLoaded`.
- Dùng tab Event Listeners trong [DevTools](#/frontend/fresher/devtools) để xem phần tử đang có những listener nào, ở pha nào.

**Lỗi hay gặp:**

- So sánh `event.target` trực tiếp với nút, nên click vào icon bên trong nút thì không chạy. Dùng `closest`.
- Nhầm `target` (nơi xảy ra) với `currentTarget` (nơi gắn listener); đọc `currentTarget` sau `await` và nhận `null`.
- Gọi `removeEventListener` với một hàm mới, hoặc thiếu cờ `capture`, nên không gỡ được.
- Nhầm `preventDefault` với `stopPropagation`; dùng `return false` trong `addEventListener`.
- Lạm dụng `stopPropagation()`, làm hỏng "click ra ngoài để đóng" và analytics.
- `CustomEvent` quên `bubbles: true`.
- Dùng `innerHTML +=` để thêm phần tử: mất listener cũ và mở lỗ XSS.
- Chạy script trước khi DOM được dựng, nên `querySelector` trả về `null`.
:::
:::en
## 11. In practice and common mistakes

**In practice:**

- Use delegation for lists, tables and menus with many or dynamically changing elements.
- Remove listeners you no longer need, especially `window`/`document` listeners of a component that has been removed from the page. Otherwise the listener function keeps a reference to the component's data, memory isn't freed (a **memory leak**), and every time the component reopens another duplicate listener is added. `AbortController` removes a group at once.
- For events that fire continuously (`scroll`, `resize`, `input`, `mousemove`), use debounce/throttle or `requestAnimationFrame` so heavy work doesn't run dozens of times per second, and mark listeners `passive` when they don't need to block scrolling.
- For a script in `<head>`, use the `defer` attribute: it downloads in parallel and runs only once the DOM is built, right before `DOMContentLoaded`.
- Use the Event Listeners panel in [DevTools](#/frontend/fresher/devtools) to see which listeners an element has, and in which phase.

**Common mistakes:**

- Comparing `event.target` directly to the button, so clicks on an icon inside the button do nothing. Use `closest`.
- Confusing `target` (where it happened) with `currentTarget` (where the listener is attached); reading `currentTarget` after an `await` and getting `null`.
- Calling `removeEventListener` with a new function, or without the `capture` flag, so nothing is removed.
- Confusing `preventDefault` with `stopPropagation`; using `return false` in `addEventListener`.
- Overusing `stopPropagation()`, which breaks "click outside to close" and analytics.
- Forgetting `bubbles: true` on a `CustomEvent`.
- Using `innerHTML +=` to add elements: old listeners are lost and an XSS hole opens.
- Running the script before the DOM is built, so `querySelector` returns `null`.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Event bubbling và capturing là gì? / What are event bubbling and capturing?</summary>

:::vi
Khi dispatch một sự kiện, trình duyệt tính event path từ target lên tới `window`, rồi đi qua ba pha. Pha capturing đi từ `window` xuống tới cha của target và gọi các listener đăng ký `capture: true`. Pha target là tại chính phần tử. Pha bubbling, chỉ khi sự kiện có `bubbles: true`, đi ngược từ cha của target lên `window` và gọi các listener thường. Mặc định `addEventListener` lắng nghe ở pha bubbling. Nhờ bubbling mà listener ở cha nhận được click từ con, đó là nền tảng của event delegation. Một số sự kiện như `focus`, `blur`, `mouseenter` không bubble.
:::
:::en
When dispatching an event, the browser computes the event path from the target up to `window`, then goes through three phases. Capturing goes from `window` down to the target's parent, calling listeners registered with `capture: true`. The target phase is at the element itself. Bubbling, only if the event has `bubbles: true`, goes from the target's parent back up to `window`, calling regular listeners. `addEventListener` defaults to bubbling. Bubbling is why a parent's listener receives clicks on its children, which is the foundation of event delegation. Some events, like `focus`, `blur` and `mouseenter`, don't bubble.
:::

</details>

<details>
<summary>Q2. Event delegation là gì, cài đặt thế nào cho đúng? / What is event delegation and how do you implement it correctly?</summary>

:::vi
Là gắn một listener ở phần tử cha thay vì cho từng con, dựa vào bubbling. Trong listener, tôi gọi `event.target.closest('.selector')` để tìm phần tử cần xử lý, vì target có thể là icon hay span bên trong nút. Nếu kết quả là `null` hoặc nằm ngoài container (kiểm tra bằng `container.contains`) thì bỏ qua. Lợi ích chính là tự hoạt động với phần tử thêm sau mà không cần gắn lại, và ít listener hơn. Hạn chế là không dùng trực tiếp với sự kiện không bubble, và bị chặn nếu listener bên trong gọi `stopPropagation`.
:::
:::en
It's attaching one listener to a parent instead of each child, relying on bubbling. In the listener I call `event.target.closest('.selector')` to find the element to handle, because the target might be an icon or span inside the button. If the result is `null` or outside the container (checked with `container.contains`), I ignore it. The main benefits are that it automatically works for elements added later without re-binding, and there are fewer listeners. The limitations: it doesn't work directly with non-bubbling events, and it's blocked if an inner listener calls `stopPropagation`.
:::

</details>

<details>
<summary>Q3. event.target và event.currentTarget khác nhau thế nào? / What's the difference between event.target and event.currentTarget?</summary>

:::vi
`target` là phần tử sâu nhất nơi sự kiện xảy ra, do hit testing xác định, và giữ nguyên suốt quá trình dispatch. `currentTarget` là phần tử mà listener đang chạy được gắn vào; trình duyệt đổi nó tại mỗi node trên event path, và đặt về `null` khi dispatch xong. Ví dụ listener trên `ul`, click vào `li`: `target` là `li`, `currentTarget` là `ul`. Vì vậy nếu cần `currentTarget` sau một `await` hay trong `setTimeout`, tôi lưu nó vào biến trước.
:::
:::en
`target` is the deepest element where the event happened, determined by hit testing, and it stays the same throughout dispatch. `currentTarget` is the element the running listener is attached to; the browser updates it at each node on the event path and resets it to `null` when dispatch ends. With a listener on a `ul` and a click on an `li`, `target` is the `li` and `currentTarget` is the `ul`. So if I need `currentTarget` after an `await` or inside a `setTimeout`, I store it in a variable first.
:::

</details>

<details>
<summary>Q4. preventDefault, stopPropagation và stopImmediatePropagation khác nhau thế nào? / How do preventDefault, stopPropagation and stopImmediatePropagation differ?</summary>

:::vi
`preventDefault` bật cờ canceled; sự kiện vẫn lan truyền bình thường, nhưng khi dispatch xong trình duyệt thấy cờ và không làm hành vi mặc định như submit form hay theo link. Nó chỉ có tác dụng với sự kiện cancelable và listener không passive. `stopPropagation` ngừng chuyển sang node tiếp theo trên path, nhưng các listener còn lại trên node hiện tại vẫn chạy, và hành vi mặc định vẫn xảy ra. `stopImmediatePropagation` chặn luôn các listener còn lại trên cùng node. Tôi hạn chế hai cái sau vì chúng làm hỏng listener cấp cao như "click ra ngoài để đóng".
:::
:::en
`preventDefault` sets the canceled flag; the event keeps propagating, but after dispatch the browser sees the flag and skips the default action, like a form submit or following a link. It only works for cancelable events and non-passive listeners. `stopPropagation` stops moving to the next node on the path, but the remaining listeners on the current node still run, and the default action still happens. `stopImmediatePropagation` also blocks the remaining listeners on the same node. I avoid the last two because they break high-level listeners like "click outside to close".
:::

</details>

<details>
<summary>Q5. Đoán thứ tự log khi click vào nút / Predict the log order when clicking the button</summary>

```html
<div id="a"><button id="b">Go</button></div>
<script>
  a.addEventListener('click', () => console.log('A bubble'))
  a.addEventListener('click', () => console.log('A capture'), true)
  b.addEventListener('click', (e) => { console.log('B1'); e.stopImmediatePropagation() })
  b.addEventListener('click', () => console.log('B2'))
</script>
```

:::vi
Kết quả là `A capture`, `B1`. Pha capturing chạy trước nên listener capture của `div` chạy đầu tiên, dù đăng ký sau listener bubble. Tới target là nút, `B1` chạy và gọi `stopImmediatePropagation`, nên `B2` trên cùng phần tử bị bỏ qua, và sự kiện không bubble lên nữa, nên `A bubble` cũng không chạy. Nếu `B1` chỉ gọi `stopPropagation` thì kết quả là `A capture`, `B1`, `B2`.
:::
:::en
The output is `A capture`, `B1`. Capturing runs first, so the div's capture listener runs first even though it was registered after the bubble listener. At the target, the button, `B1` runs and calls `stopImmediatePropagation`, so `B2` on the same element is skipped, and the event doesn't bubble any further, so `A bubble` doesn't run either. If `B1` only called `stopPropagation`, the output would be `A capture`, `B1`, `B2`.
:::

</details>

<details>
<summary>Q6. textContent và innerHTML khác nhau thế nào? / How do textContent and innerHTML differ?</summary>

:::vi
`textContent` tạo một text node từ chuỗi mà không chạy HTML parser, nên chuỗi hiển thị nguyên văn kể cả khi có `<`. `innerHTML` đưa chuỗi qua HTML parser và sinh ra node thật. Vì vậy chèn dữ liệu người dùng bằng `innerHTML` có thể dẫn tới XSS, ví dụ thẻ `img` có `onerror` chạy mã độc. Ngoài ra `innerHTML +=` phá và dựng lại mọi node con, làm mất listener và trạng thái. Tôi dùng `textContent` hoặc `createElement` cho dữ liệu người dùng, chỉ dùng `innerHTML` với nội dung mình kiểm soát hoặc đã sanitize.
:::
:::en
`textContent` creates a text node from the string without running the HTML parser, so the string shows up verbatim even if it contains `<`. `innerHTML` runs the string through the HTML parser and creates real nodes. So inserting user data with `innerHTML` can lead to XSS, e.g. an `img` tag with an `onerror` that runs malicious code. Also, `innerHTML +=` destroys and rebuilds every child node, losing listeners and state. I use `textContent` or `createElement` for user data and only use `innerHTML` with content I control or have sanitized.
:::

</details>

:::vi
## 13. Tóm tắt

- DOM là cây object trình duyệt dựng từ HTML (có tự sửa lỗi); mọi node kế thừa `EventTarget` nên đều nhận được sự kiện.
- `addEventListener` chỉ thêm bản ghi vào danh sách listener; gỡ phải khớp đúng hàm và cờ `capture`.
- Khi dispatch: hit test tìm target → chốt event path → capturing (xuống) → target → bubbling (lên, nếu `bubbles`) → hành vi mặc định nếu không bị cancel.
- `target` cố định là nơi xảy ra; `currentTarget` là nơi listener đang chạy, về `null` sau dispatch.
- `preventDefault` chặn hành vi mặc định; `stopPropagation` chặn sang node kế; `stopImmediatePropagation` chặn cả listener cùng node.
- Passive listener giúp cuộn mượt vì trình duyệt không phải chờ JS.
- Event delegation: một listener ở cha + `closest` + `contains`, hoạt động cả với phần tử thêm sau.
:::
:::en
## 13. Summary

- The DOM is the object tree the browser builds from HTML (with error recovery); every node inherits `EventTarget`, so all of them can receive events.
- `addEventListener` just appends an entry to the listener list; removal must match the same function and `capture` flag.
- Dispatch: hit test finds the target → fix the event path → capturing (down) → target → bubbling (up, if `bubbles`) → default action unless canceled.
- `target` is fixed, where it happened; `currentTarget` is where the running listener lives, and becomes `null` after dispatch.
- `preventDefault` stops the default action; `stopPropagation` stops moving to the next node; `stopImmediatePropagation` also stops listeners on the same node.
- Passive listeners keep scrolling smooth because the browser doesn't wait for JS.
- Event delegation: one listener on the parent + `closest` + `contains`, which also covers elements added later.
:::
