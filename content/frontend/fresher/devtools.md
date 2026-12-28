---
title_vi: Debug với Chrome DevTools
title_en: Debugging with Chrome DevTools
summary_vi: Debug bằng console.log thôi là chưa đủ. Bài này đi qua các tab quan trọng của Chrome DevTools và giải thích điều gì thực sự xảy ra bên dưới - vì sao tab Elements khác mã nguồn HTML, breakpoint dừng engine JavaScript ra sao, step over/into/out thay đổi call stack thế nào, từng đoạn màu trong network waterfall ứng với bước nào của trình duyệt - kèm một quy trình debug có hệ thống.
summary_en: console.log alone isn't enough. This walks through the key Chrome DevTools panels and explains what actually happens underneath - why the Elements tab differs from the HTML source, how a breakpoint pauses the JavaScript engine, how step over/into/out change the call stack, which browser step each coloured segment of the network waterfall represents - plus a systematic debugging process.
tags: devtools, debugging, browser, tooling, interview
---

:::vi
## 1. Vấn đề

Phần lớn thời gian của một lập trình viên frontend không phải để viết code mới, mà để tìm hiểu **vì sao code không chạy như mong đợi**: nút bấm không phản hồi, layout bị lệch, API trả về lỗi, dữ liệu hiển thị sai. Người mới thường chỉ có một công cụ: rải `console.log` khắp nơi, reload, đoán, rồi lặp lại.

**Chrome DevTools** là bộ công cụ có sẵn trong trình duyệt (các trình duyệt nhân Chromium như Edge có bộ gần như giống hệt; Firefox và Safari có công cụ tương tự). Nó cho phép xem và sửa DOM, CSS trực tiếp, dừng code giữa chừng để xem giá trị biến, xem mọi request mạng, kiểm tra storage và đo hiệu năng.

Điều quan trọng là DevTools **không phải phép màu**: mỗi tab là một cửa sổ nhìn vào một bộ phận cụ thể của trình duyệt. Tab Elements nhìn vào cây DOM và kết quả tính style; tab Sources điều khiển engine JavaScript; tab Network ghi lại công việc của tầng mạng. Khi hiểu mỗi tab đang cho bạn xem bộ phận nào, bạn sẽ biết mở tab nào cho loại lỗi nào, và đọc được những con số nó hiển thị.

Trong phỏng vấn, câu "bạn debug thế nào?" xuất hiện rất thường xuyên. Nhà tuyển dụng muốn nghe một **quy trình** và các công cụ cụ thể, không phải "em console.log".

Mở DevTools: `F12`, hoặc `Ctrl+Shift+I` (Windows/Linux) / `Cmd+Option+I` (macOS), hoặc chuột phải vào phần tử → **Inspect**.
:::
:::en
## 1. The problem

Most of a frontend developer's time isn't spent writing new code but figuring out **why code doesn't behave as expected**: a button doesn't respond, the layout is off, the API returns an error, the wrong data shows up. Beginners often have just one tool: sprinkle `console.log` everywhere, reload, guess, repeat.

**Chrome DevTools** is a toolkit built into the browser (Chromium-based browsers like Edge have an almost identical set; Firefox and Safari have similar tools). It lets you inspect and edit the DOM and CSS live, pause code mid-run to see variable values, see every network request, inspect storage and measure performance.

The key point is that DevTools **isn't magic**: each panel is a window onto one specific part of the browser. Elements looks at the DOM tree and the computed styles; Sources controls the JavaScript engine; Network records the work of the networking layer. Once you know which part each panel shows, you'll know which panel to open for which kind of bug, and how to read the numbers it displays.

In interviews, "how do you debug?" comes up all the time. Interviewers want to hear a **process** and specific tools, not "I console.log".

Open DevTools with `F12`, or `Ctrl+Shift+I` (Windows/Linux) / `Cmd+Option+I` (macOS), or right-click an element → **Inspect**.
:::

:::vi
## 2. Elements: nhìn vào cây DOM và kết quả tính style

**Vì sao Elements khác "View Source"?** Khi tải trang, trình duyệt đi qua các bước:
1. Nhận file HTML (đây là thứ "View page source" hiển thị).
2. **Parse** HTML thành cây **DOM**: mỗi thẻ thành một node object trong bộ nhớ. Parser còn tự sửa HTML sai, ví dụ tự thêm `<tbody>` vào `<table>`, tự đóng thẻ `<p>` bị quên.
3. Chạy JavaScript. JS có thể thêm, xóa, sửa node bất cứ lúc nào. Một ứng dụng React có HTML gốc gần như chỉ là `<div id="root"></div>`, toàn bộ giao diện do JS tạo ra.
4. Với mỗi node, tính **style cuối cùng** bằng cách gom mọi rule CSS khớp, xếp theo cascade và specificity.

Tab **Elements** hiển thị kết quả của bước 2–4, tức **DOM hiện tại**, không phải file HTML gốc (xem [DOM và event](#/frontend/fresher/dom-events)). Vì vậy nếu bạn thấy một phần tử trong Elements mà không thấy trong source, đó là phần tử do JS tạo ra.

Các công cụ chính:
- **Chọn phần tử**: bấm biểu tượng mũi tên (hoặc `Ctrl+Shift+C` / `Cmd+Shift+C`) rồi click vào trang.
- **Sửa trực tiếp**: double-click để đổi chữ, thuộc tính, class; kéo thả node; xóa node. Bạn đang sửa DOM trong bộ nhớ, nên reload là mất.
- **Pane Styles**: hiển thị kết quả cascade của bước 4. Các rule được liệt kê từ ưu tiên cao xuống thấp; rule **bị gạch ngang** là đã bị rule khác thắng (xem [specificity](#/frontend/fresher/css-box-model)). Có thể bật tắt từng dòng, sửa giá trị, thêm thuộc tính để thử ngay. Click tên file bên phải rule để nhảy tới nguồn. Biểu tượng cảnh báo cạnh một thuộc tính nghĩa là nó không có tác dụng trong ngữ cảnh đó (ví dụ `z-index` trên phần tử `static`).
- **Pane Computed**: giá trị **cuối cùng** của từng thuộc tính sau cascade, kế thừa và tính đơn vị (`2em` thành `32px`), kèm sơ đồ **box model**. Đây là nơi trả lời "vì sao phần tử rộng 250px".
- **Force state** (`:hov`): ép phần tử vào trạng thái `:hover`, `:focus`, `:active` để debug style mà không cần giữ chuột.
- **Badge `flex` / `grid`** cạnh phần tử: bấm để hiện lớp phủ các cột, hàng, khoảng cách (xem [Flexbox và Grid](#/frontend/fresher/css-layout)).
- **Pane Event Listeners**: các listener đang gắn trên phần tử và tổ tiên của nó, kèm file và dòng đăng ký.
- **Pane Accessibility**: role và tên mà screen reader sẽ đọc.
- **DOM breakpoint**: chuột phải một node → *Break on* → subtree modifications / attribute modifications / node removal. Engine JS dừng ngay khi có code sửa node đó, cực hữu ích khi "không biết đoạn code nào đang đổi class này".

Mẹo: sau khi chọn một phần tử trong Elements, gõ `$0` trong Console để tham chiếu tới chính node đó.
:::
:::en
## 2. Elements: looking at the DOM tree and computed styles

**Why does Elements differ from "View Source"?** When a page loads, the browser goes through these steps:
1. Receive the HTML file (this is what "View page source" shows).
2. **Parse** the HTML into the **DOM** tree: each tag becomes a node object in memory. The parser also fixes invalid HTML, e.g. adding a `<tbody>` to a `<table>`, closing a forgotten `<p>`.
3. Run JavaScript. JS can add, remove and change nodes at any time. A React app's original HTML is often just `<div id="root"></div>`; the whole UI is created by JS.
4. For each node, compute the **final style** by collecting every matching CSS rule and ordering them by cascade and specificity.

The **Elements** panel shows the result of steps 2–4, i.e. the **current DOM**, not the original HTML file (see [DOM and events](#/frontend/fresher/dom-events)). So if you see an element in Elements that isn't in the source, JS created it.

The main tools:
- **Select an element**: click the arrow icon (or `Ctrl+Shift+C` / `Cmd+Shift+C`) and click on the page.
- **Edit live**: double-click to change text, attributes, classes; drag nodes; delete nodes. You're editing the in-memory DOM, so a reload discards it.
- **Styles pane**: shows the result of step 4's cascade. Rules are listed from highest to lowest priority; a **struck-through** rule lost to another one (see [specificity](#/frontend/fresher/css-box-model)). Toggle individual lines, edit values, add properties to try things instantly. Click the file name next to a rule to jump to its source. A warning icon next to a property means it has no effect in that context (e.g. `z-index` on a `static` element).
- **Computed pane**: the **final** value of every property after cascade, inheritance and unit resolution (`2em` becomes `32px`), plus a **box model** diagram. This is where you answer "why is this element 250px wide?".
- **Force state** (`:hov`): force `:hover`, `:focus`, `:active` to debug those styles without holding the mouse.
- **`flex` / `grid` badges** next to elements: click to overlay columns, rows and gaps (see [Flexbox and Grid](#/frontend/fresher/css-layout)).
- **Event Listeners pane**: listeners attached to the element and its ancestors, with the file and line that registered them.
- **Accessibility pane**: the role and name a screen reader will announce.
- **DOM breakpoints**: right-click a node → *Break on* → subtree modifications / attribute modifications / node removal. The JS engine pauses as soon as code modifies that node, extremely handy when "I don't know which code keeps changing this class".

Tip: after selecting an element in Elements, type `$0` in the Console to reference that exact node.
:::

:::vi
## 3. Console: nơi đọc lỗi và chạy code trên trang

Console vừa là nơi xem log và lỗi, vừa là một môi trường chạy JavaScript **trong chính trang đó**, với cùng biến toàn cục, cùng DOM.

**Đọc lỗi trước tiên.** Thông báo lỗi màu đỏ cho biết loại lỗi (`TypeError`, `ReferenceError`...), nội dung, và **file:dòng** nơi lỗi xảy ra; click vào để nhảy tới code. Mở rộng để xem **stack trace**: danh sách các hàm đang nằm trên call stack lúc lỗi được ném ra, hàm trong cùng ở trên. Đọc từ trên xuống: dòng đầu là nơi lỗi nổ ra, các dòng sau là ai đã gọi nó. Rất nhiều bug được giải quyết chỉ bằng việc đọc kỹ thông báo lỗi thay vì đoán. Ví dụ `TypeError: Cannot read properties of undefined (reading 'name')` nghĩa là bạn viết `x.name` trong khi `x` đang là `undefined`; việc cần làm là tìm vì sao `x` là `undefined`, không phải thêm `?.` để che lỗi.

**Không chỉ có `console.log`:**
- `console.error`, `console.warn`: có màu và lọc được theo mức độ; `console.error` còn kèm stack trace.
- `console.table(array)`: hiển thị mảng object dạng bảng, rất tiện cho dữ liệu API.
- `console.dir(element)`: xem element dưới dạng object với mọi thuộc tính thay vì dạng thẻ HTML.
- `console.group` / `groupEnd`: nhóm log lại.
- `console.time('label')` / `console.timeEnd('label')`: đo thời gian một đoạn code.
- `console.trace()`: in stack trace tại chỗ gọi, để biết "ai gọi hàm này".
- `console.assert(condition, message)`: chỉ log khi điều kiện sai.

**Bẫy khi log object.** Console lưu **tham chiếu** tới object, không lưu bản sao. Dòng tóm tắt ban đầu được tạo lúc log, nhưng khi bạn bấm mũi tên mở rộng, DevTools mới đọc nội dung object, **tại thời điểm bấm**. Theo dõi đoạn code:
:::
:::en
## 3. Console: reading errors and running code in the page

The Console is both where logs and errors show up and a JavaScript environment running **inside that very page**, with the same globals and the same DOM.

**Read the error first.** A red error message tells you the error type (`TypeError`, `ReferenceError`...), the message, and the **file:line** where it happened; click to jump to the code. Expand it to see the **stack trace**: the list of functions on the call stack when the error was thrown, innermost first. Read top-down: the first line is where it blew up, the following lines are who called it. Many bugs are solved simply by reading the error carefully instead of guessing. For example `TypeError: Cannot read properties of undefined (reading 'name')` means you wrote `x.name` while `x` was `undefined`; the job is to find out why `x` is `undefined`, not to add `?.` to hide the error.

**There's more than `console.log`:**
- `console.error`, `console.warn`: coloured and filterable by level; `console.error` also includes a stack trace.
- `console.table(array)`: shows an array of objects as a table, very handy for API data.
- `console.dir(element)`: shows an element as an object with all its properties instead of as an HTML tag.
- `console.group` / `groupEnd`: group logs together.
- `console.time('label')` / `console.timeEnd('label')`: time a piece of code.
- `console.trace()`: print a stack trace at that point, to see "who called this function".
- `console.assert(condition, message)`: only logs when the condition is false.

**The object-logging trap.** The Console keeps a **reference** to the object, not a copy. The one-line preview is built at log time, but when you click the arrow to expand it, DevTools reads the object's contents **at the moment you click**. Follow this code:
:::

```js
const cart = { items: 1 }
console.log(cart)        // preview: {items: 1}
cart.items = 5
// ...later you click the arrow to expand the logged object
```

| Thời điểm / Moment | `cart.items` trong bộ nhớ / in memory | Dòng tóm tắt hiển thị / Preview shows | Khi mở rộng hiển thị / Expanded shows |
|---|---|---|---|
| Ngay sau `console.log` / right after `console.log` | 1 | `{items: 1}` | (chưa mở / not expanded yet) |
| Sau `cart.items = 5` / after `cart.items = 5` | 5 | `{items: 1}` | (chưa mở / not expanded yet) |
| Bạn bấm mở rộng / you click expand | 5 | `{items: 1}` | `items: 5` ⚠️ |

:::vi
Dòng tóm tắt và nội dung mở rộng mâu thuẫn nhau, và người mới thường kết luận "code gán sai từ đầu". Nếu cần chụp giá trị đúng lúc đó, log bản sao: `structuredClone(obj)` hoặc `JSON.stringify(obj)`. Hoặc tốt hơn, dùng breakpoint (phần 4): lúc dừng, giá trị bạn thấy chắc chắn là giá trị tại đúng dòng đó.

**Tiện ích khác**: **Preserve log** giữ log khi trang chuyển hoặc reload; ô **Filter** lọc theo chữ hoặc mức độ; `$0` là phần tử đang chọn; `$_` là kết quả biểu thức trước; `copy(value)` copy giá trị vào clipboard.
:::
:::en
The preview and the expanded contents contradict each other, and beginners often conclude "the code assigned the wrong value from the start". To capture the value at that moment, log a copy: `structuredClone(obj)` or `JSON.stringify(obj)`. Or better, use a breakpoint (section 4): while paused, the value you see is guaranteed to be the value at exactly that line.

**Other utilities**: **Preserve log** keeps logs across navigations and reloads; the **Filter** box filters by text or level; `$0` is the selected element; `$_` is the previous expression's result; `copy(value)` copies a value to the clipboard.
:::

```js
const users = [
  { id: 1, name: 'An', role: 'admin' },
  { id: 2, name: 'Bình', role: 'user' },
]

console.table(users)            // readable table
console.time('filter')
const admins = users.filter((u) => u.role === 'admin')
console.timeEnd('filter')       // filter: 0.05 ms (example)

function saveUser(user) {
  console.trace('saveUser called') // who called me?
  console.assert(user.id, 'user has no id', user)
}

// Log a snapshot, not a live reference
console.log('state before', structuredClone(users))
```

:::vi
## 4. Sources: breakpoint thực sự làm gì

Đây là kỹ năng phân biệt người debug giỏi với người chỉ biết `console.log`. **Breakpoint** là điểm mà engine JavaScript **tạm dừng** khi chạy tới, để bạn xem **toàn bộ** trạng thái lúc đó.

**Chuyện gì xảy ra khi bạn click vào số dòng 42?**
1. DevTools là một chương trình riêng, nói chuyện với trang qua **Chrome DevTools Protocol** (CDP), một giao thức gửi lệnh và sự kiện dạng JSON.
2. Nếu file bạn đang xem là code gốc (TypeScript, JSX) qua **source map**, DevTools dịch "dòng 42 của `Cart.tsx`" thành vị trí tương ứng trong file JS thật mà trình duyệt đang chạy (đã bundle, có thể đã minify).
3. DevTools gửi lệnh đặt breakpoint tới **V8** (engine JS của Chrome). V8 ghi nhớ vị trí đó.
4. Khi luồng chính chạy tới vị trí đó, V8 **dừng luồng chính lại**. Không chỉ hàm của bạn dừng: cả trang đứng yên. Không có event loop xoay vòng, không render, click không được xử lý, timer không chạy (xem [Event loop](#/frontend/junior/event-loop)).
5. V8 gửi sự kiện "đã dừng" kèm danh sách **call frame** (call stack) và **scope chain** của từng frame. DevTools hiển thị chúng trong các pane Scope và Call Stack.
6. Khi bạn bấm Resume, DevTools gửi lệnh tiếp tục; V8 chạy tiếp từ đúng chỗ đó.

Bước 4 giải thích hai hiện tượng hay làm người mới bối rối: trang "đơ" khi đang dừng ở breakpoint là bình thường; và một số bug liên quan đến thời gian (race condition, timeout) có thể **biến mất** khi đặt breakpoint vì bạn đã làm thay đổi thời gian chạy. Với loại bug đó, logpoint (không dừng) phù hợp hơn.

Sơ đồ dưới đây vẽ lại trình tự đặt và chạm breakpoint.
:::
:::en
## 4. Sources: what a breakpoint actually does

This is the skill that separates good debuggers from people who only know `console.log`. A **breakpoint** is a point where the JavaScript engine **pauses** when it gets there, letting you see **all** of the state at that moment.

**What happens when you click line number 42?**
1. DevTools is a separate program that talks to the page via the **Chrome DevTools Protocol** (CDP), a protocol for sending commands and events as JSON.
2. If the file you're viewing is original source (TypeScript, JSX) via a **source map**, DevTools translates "line 42 of `Cart.tsx`" into the corresponding location in the real JS file the browser runs (bundled, possibly minified).
3. DevTools sends a set-breakpoint command to **V8** (Chrome's JS engine). V8 remembers that location.
4. When the main thread reaches it, V8 **pauses the main thread**. It's not just your function that stops: the whole page freezes. The event loop doesn't turn, nothing renders, clicks aren't handled, timers don't run (see [Event loop](#/frontend/junior/event-loop)).
5. V8 sends a "paused" event with the list of **call frames** (the call stack) and each frame's **scope chain**. DevTools shows them in the Scope and Call Stack panes.
6. When you press Resume, DevTools sends a resume command; V8 carries on from exactly that spot.

Step 4 explains two things that confuse beginners: the page "freezing" while paused is normal; and some timing-related bugs (race conditions, timeouts) can **disappear** when you set a breakpoint because you changed the timing. For those, a logpoint (which doesn't pause) fits better.

The diagram below redraws the sequence of setting and hitting a breakpoint.
:::

```mermaid
sequenceDiagram
    participant U as You
    participant DT as DevTools
    participant V as V8 on the page main thread
    U->>DT: click line 42 of Cart.tsx
    DT->>DT: source map to bundle.js line 1, column 8812
    DT->>V: set breakpoint at that location (CDP)
    Note over V: page keeps running normally
    V->>V: execution reaches the location
    V-->>DT: paused event with call frames and scopes
    Note over V: main thread frozen, no rendering, no events
    DT-->>U: show Scope, Call Stack, highlight line 42
    U->>DT: press Resume (F8)
    DT->>V: resume
    V->>V: continue from the same spot
```

:::vi
**Các loại breakpoint** (đều là cách khác nhau để bảo V8 "dừng khi..."):
- **Line breakpoint**: mở file trong Sources (`Ctrl+P` / `Cmd+P` để tìm file), click số dòng.
- **Conditional breakpoint**: chuột phải số dòng → chỉ dừng khi điều kiện đúng, ví dụ `user.id === 42`. V8 vẫn tính điều kiện mỗi lần chạy qua, nhưng chỉ dừng khi kết quả đúng. Cứu bạn khỏi việc bấm "tiếp tục" 500 lần trong vòng lặp.
- **Logpoint**: chuột phải → in một biểu thức ra Console mà **không dừng**, không phải sửa code.
- **Câu lệnh `debugger`** trong code: dừng tại đó khi DevTools đang mở (không mở thì bị bỏ qua). Nhớ xóa trước khi commit.
- **Event listener breakpoint**: dừng ở dòng đầu tiên của bất kỳ handler nào cho loại sự kiện đã chọn (ví dụ mọi `click`), khi bạn không biết handler nằm ở đâu.
- **XHR/fetch breakpoint**: dừng khi code gửi request tới URL chứa chuỗi chỉ định; Call Stack lúc đó cho biết hàm nào gửi.
- **Pause on exceptions**: tự dừng ngay chỗ lỗi được ném ra, kể cả lỗi bị `catch` nếu bật tùy chọn đó.

**Khi code đang dừng:**
- **Scope**: biến Local (của hàm hiện tại), Closure (biến của hàm bao ngoài mà hàm này còn giữ), Script, Global. Di chuột lên biến trong code cũng thấy giá trị.
- **Watch**: biểu thức được tính lại mỗi lần dừng, ví dụ `cart.items.length`.
- **Call Stack**: chuỗi hàm dẫn tới điểm này; click từng frame để xem biến **ở hàm gọi**, như thể quay ngược thời gian lên một tầng.
- Console lúc này chạy **trong ngữ cảnh đang dừng**: gõ tên biến local để xem, thậm chí gán giá trị mới để thử.
:::
:::en
**Kinds of breakpoints** (all different ways of telling V8 "pause when..."):
- **Line breakpoint**: open the file in Sources (`Ctrl+P` / `Cmd+P` to find it), click the line number.
- **Conditional breakpoint**: right-click a line number → only pause when a condition is true, e.g. `user.id === 42`. V8 still evaluates the condition every time it passes, but only pauses when it's true. Saves you from pressing "resume" 500 times in a loop.
- **Logpoint**: right-click → print an expression to the Console **without pausing** and without editing code.
- **A `debugger` statement** in code: pauses there when DevTools is open (ignored otherwise). Remember to remove it before committing.
- **Event listener breakpoint**: pause at the first line of any handler for the chosen event type (e.g. every `click`), when you don't know where the handler lives.
- **XHR/fetch breakpoint**: pause when code sends a request to a URL containing a given string; the Call Stack then shows which function sent it.
- **Pause on exceptions**: automatically pause where an error is thrown, including caught ones if you enable that option.

**While paused:**
- **Scope**: Local variables (current function), Closure (outer-function variables this function still holds), Script, Global. Hovering a variable in the code shows its value too.
- **Watch**: expressions re-evaluated every time you pause, e.g. `cart.items.length`.
- **Call Stack**: the chain of functions leading here; click a frame to see variables **in the calling function**, as if stepping back up one level in time.
- The Console now runs **in the paused context**: type a local variable's name to see it, or even assign a new value to experiment.
:::

:::vi
## 5. Step over, step into, step out: call stack thay đổi thế nào

Các nút điều khiển thực chất là các lệnh "chạy tiếp một chút rồi dừng lại" với điều kiện dừng khác nhau. Cách dễ hiểu nhất là theo dõi call stack. Xét đoạn code dưới, đang dừng ở dòng 9 (`const total = ...`):
:::
:::en
## 5. Step over, step into, step out: how the call stack changes

The controls are really "run a bit more, then pause again" commands with different stopping conditions. The easiest way to understand them is to watch the call stack. Consider the code below, paused at line 9 (`const total = ...`):
:::

```js
function lineTotal(item) {                 // line 1
  return item.price * item.qty             // line 2
}
function sum(items) {                      // line 4
  return items.reduce((s, it) => s + lineTotal(it), 0) // line 5
}
function checkout(cart) {                  // line 7
  debugger                                 // line 8
  const total = sum(cart.items)            // line 9  ← paused here
  return applyDiscount(total)              // line 10
}
```

| Lệnh / Command | Dừng ở đâu / Where it pauses | Call stack sau lệnh / Call stack after |
|---|---|---|
| (ban đầu / initial) | dòng 9 / line 9 | `checkout` |
| **Step into** (`F11`) | dòng 5, trong `sum` / line 5, inside `sum` | `checkout → sum` |
| **Step into** lần nữa / again | trong callback của `reduce` / inside the `reduce` callback | `checkout → sum → (anonymous)` |
| **Step out** (`Shift+F11`) | quay về `sum` sau khi callback trả về / back in `sum` after the callback returns | `checkout → sum` |
| **Step out** lần nữa / again | dòng 9 trong `checkout`, `sum` đã trả về, `total` có giá trị / line 9 in `checkout`, `sum` returned, `total` is set | `checkout` |
| **Step over** (`F10`) | dòng 10, không đi vào `applyDiscount` cho tới khi bạn yêu cầu / line 10, doesn't enter `applyDiscount` until asked | `checkout` |
| **Resume** (`F8`) | breakpoint tiếp theo, hoặc chạy hết / next breakpoint, or runs to completion | |

:::vi
Quy tắc rút ra:
- **Step over** chạy hết dòng hiện tại. Nếu dòng đó gọi hàm, hàm vẫn **chạy đầy đủ**, chỉ là bạn không dừng bên trong nó (trừ khi bên trong có breakpoint khác). Call stack không sâu thêm.
- **Step into** đi vào hàm đầu tiên được gọi ở dòng hiện tại. Call stack sâu thêm một tầng.
- **Step out** chạy nốt hàm hiện tại và dừng ngay sau khi nó trả về ở hàm gọi. Call stack nông đi một tầng.

Chiến lược thường dùng: step over cho tới dòng nghi ngờ, step into nếu kết quả dòng đó sai, step out khi đã thấy hàm con đúng. Thêm thư viện bên thứ ba (React, lodash) vào **Ignore list** để step into không lạc vào code của thư viện; DevTools sẽ nhảy qua các frame đó.

**Source map**: code chạy trên trình duyệt thường đã được bundle và minify. Source map là file ánh xạ "vị trí trong bundle → vị trí trong file gốc", nhờ đó DevTools hiển thị và đặt breakpoint trên code TypeScript/JSX của bạn (bước 2 ở phần 4). Các công cụ build như Vite tạo sẵn source map ở môi trường dev. Nếu breakpoint "nhảy" sang dòng khác hoặc không dừng, source map có thể đã cũ hoặc sai.
:::
:::en
The rules:
- **Step over** runs the current line to completion. If that line calls a function, the function still **runs fully**; you just don't pause inside it (unless there's another breakpoint in it). The call stack doesn't get deeper.
- **Step into** enters the first function called on the current line. The call stack gets one level deeper.
- **Step out** finishes the current function and pauses right after it returns, in the caller. The call stack gets one level shallower.

A common strategy: step over until the suspicious line, step into if that line's result is wrong, step out once you've seen the inner function is fine. Add third-party libraries (React, lodash) to the **Ignore list** so step into doesn't wander into library code; DevTools skips those frames.

**Source maps**: the code running in the browser is usually bundled and minified. A source map is a file mapping "position in the bundle → position in the original file", which lets DevTools display and set breakpoints in your TypeScript/JSX (step 2 in section 4). Build tools like Vite generate source maps in development. If a breakpoint "jumps" to another line or never pauses, the source map may be stale or wrong.
:::

:::vi
## 6. Network: mỗi đoạn trong waterfall là một bước của trình duyệt

**Network** ghi lại mọi request trang thực hiện. Đây là nơi đầu tiên cần xem khi "dữ liệu không hiện".

Mỗi request có: **status code** (200, 304, 401, 404, 500...), **Headers** (URL, method, request/response headers, cookie), **Payload** (dữ liệu gửi lên), **Preview/Response** (dữ liệu trả về), **Initiator** (code hoặc tài nguyên nào đã gây ra request này) và **Timing**.

**Đọc waterfall.** Cột Waterfall vẽ mỗi request thành một thanh ngang nhiều màu. Mỗi màu là một giai đoạn mà tầng mạng của trình duyệt thực sự trải qua. Di chuột lên thanh (hoặc mở tab Timing) để thấy chi tiết. Với request đầu tiên tới một máy chủ HTTPS mới, trình tự là:

1. **Queueing**: request đã được tạo nhưng chưa được bắt đầu. Trình duyệt có thể đang ưu tiên tài nguyên quan trọng hơn (CSS, script chặn render), hoặc đã dùng hết số kết nối cho phép tới cùng một máy chủ (với HTTP/1.1, trình duyệt thường giới hạn khoảng 6 kết nối mỗi origin).
2. **Stalled**: chờ thêm trước khi gửi, vì các lý do tương tự, hoặc chờ một kết nối rảnh.
3. **DNS Lookup**: đổi tên miền (`api.example.com`) thành địa chỉ IP.
4. **Initial connection**: bắt tay TCP với máy chủ (một vòng đi về).
5. **SSL**: bắt tay TLS để thiết lập mã hóa (thêm một đến hai vòng đi về, tùy phiên bản TLS).
6. **Request sent**: gửi dòng request, header và body. Thường rất nhanh.
7. **Waiting for server response** (hay gọi là TTFB, time to first byte): thời gian từ lúc gửi xong tới khi nhận được byte đầu tiên của phản hồi. Bao gồm đường mạng **và** thời gian server xử lý (query DB, gọi service khác).
8. **Content Download**: nhận phần còn lại của phản hồi. Dài khi phản hồi lớn hoặc mạng chậm.

Request **thứ hai** tới cùng máy chủ thường **không có** bước 3–5, vì trình duyệt tái sử dụng kết nối đã mở (keep-alive). Với HTTP/2, nhiều request còn đi chung một kết nối song song. Đây là lý do request đầu tiên tới một domain mới luôn trông chậm hơn.

Ví dụ một request `GET /api/orders` chậm, đọc từ tab Timing:
:::
:::en
## 6. Network: each waterfall segment is a step the browser takes

**Network** records every request the page makes. It's the first place to look when "the data doesn't show up".

Each request has: a **status code** (200, 304, 401, 404, 500...), **Headers** (URL, method, request/response headers, cookies), **Payload** (data sent), **Preview/Response** (data received), **Initiator** (which code or resource caused this request) and **Timing**.

**Reading the waterfall.** The Waterfall column draws each request as a multi-coloured horizontal bar. Each colour is a phase the browser's networking layer actually goes through. Hover the bar (or open the Timing tab) for details. For the first request to a new HTTPS server, the sequence is:

1. **Queueing**: the request exists but hasn't started. The browser may be prioritizing more important resources (CSS, render-blocking scripts), or has used up the connections allowed to the same server (with HTTP/1.1, browsers typically allow about 6 connections per origin).
2. **Stalled**: waiting a bit longer before sending, for similar reasons, or for a free connection.
3. **DNS Lookup**: resolving the domain name (`api.example.com`) to an IP address.
4. **Initial connection**: the TCP handshake with the server (one round trip).
5. **SSL**: the TLS handshake setting up encryption (one or two more round trips, depending on the TLS version).
6. **Request sent**: sending the request line, headers and body. Usually very fast.
7. **Waiting for server response** (often called TTFB, time to first byte): from finishing sending until the first byte of the response arrives. It includes the network path **and** the server's processing time (DB queries, calls to other services).
8. **Content Download**: receiving the rest of the response. Long when the response is large or the network slow.

A **second** request to the same server usually has **no** steps 3–5, because the browser reuses the open connection (keep-alive). With HTTP/2, many requests even share one connection in parallel. That's why the first request to a new domain always looks slower.

Example of a slow `GET /api/orders`, read from the Timing tab:
:::

| Giai đoạn / Phase | Thời gian / Time | Ý nghĩa / What it tells you |
|---|---|---|
| Queueing | 2 ms | bình thường / normal |
| Stalled | 3 ms | bình thường / normal |
| DNS Lookup | 0 ms | kết nối đã được tái sử dụng / connection reused |
| Initial connection + SSL | 0 ms | kết nối đã được tái sử dụng / connection reused |
| Request sent | 0,3 ms / 0.3 ms | bình thường / normal |
| Waiting for server response | **1 850 ms** | ⚠️ server xử lý chậm: báo backend, gửi kèm cURL / slow server: tell the backend, attach a cURL |
| Content Download | 12 ms | phản hồi nhỏ, mạng ổn / small response, network fine |

:::vi
Bảng này loại trừ ngay "mạng chậm" hay "frontend chậm": gần như toàn bộ thời gian là chờ server. Ngược lại, nếu Content Download dài thì phản hồi quá lớn (cần phân trang, nén); nếu Queueing/Stalled dài thì trang đang bắn quá nhiều request cùng lúc tới một origin.

Sơ đồ dưới đây ánh xạ các giai đoạn trong waterfall với việc trao đổi thật giữa trình duyệt và máy chủ.
:::
:::en
This table immediately rules out "slow network" and "slow frontend": almost all the time is spent waiting for the server. Conversely, a long Content Download means the response is too big (paginate, compress); long Queueing/Stalled means the page fires too many simultaneous requests at one origin.

The diagram below maps the waterfall phases to the actual exchange between browser and server.
:::

```mermaid
sequenceDiagram
    participant B as Browser network layer
    participant D as DNS resolver
    participant S as api.example.com
    Note over B: Queueing and Stalled, waiting for priority or a free connection
    B->>D: DNS Lookup for api.example.com
    D-->>B: IP address
    B->>S: TCP SYN (Initial connection)
    S-->>B: SYN-ACK
    B->>S: TLS handshake (SSL)
    S-->>B: certificate and keys agreed
    B->>S: GET /api/orders (Request sent)
    Note over S: server works, DB queries (Waiting for server response)
    S-->>B: first byte of response
    S-->>B: remaining bytes (Content Download)
```

:::vi
**Các công cụ khác trong Network:**
- Lọc **Fetch/XHR** để chỉ thấy các lời gọi API.
- **Disable cache**: tắt HTTP cache khi DevTools mở, để chắc chắn đang tải code và dữ liệu mới nhất. Không bật thì có thể thấy dòng "(memory cache)" hoặc status 304 và nhầm là đã có bản mới.
- **Throttling**: giả lập mạng chậm (ví dụ "Slow 4G") bằng cách làm chậm các giai đoạn trên, để test trạng thái loading.
- **Preserve log**: giữ request khi trang chuyển hướng, cần khi debug luồng đăng nhập hay submit form (trang chuyển đi là danh sách bị xóa).
- Chuột phải request → **Copy as cURL** / **Copy as fetch** để gửi lại hoặc chia sẻ với backend.
- **CORS**: khi gọi API khác origin với method hoặc header đặc biệt, trình duyệt tự gửi một request `OPTIONS` (preflight) trước để hỏi máy chủ có cho phép không. Trong Network bạn sẽ thấy request preflight này đứng ngay trước request thật. Nếu preflight thất bại, request thật không được gửi, và Console hiện lỗi CORS.
:::
:::en
**Other Network tools:**
- Filter **Fetch/XHR** to see only API calls.
- **Disable cache**: turns off the HTTP cache while DevTools is open, so you're sure to load the latest code and data. Without it you may see "(memory cache)" or a 304 status and mistake it for a fresh copy.
- **Throttling**: simulates a slow network (e.g. "Slow 4G") by slowing those phases, to test loading states.
- **Preserve log**: keeps requests across redirects, needed when debugging login flows or form submissions (navigating away clears the list).
- Right-click a request → **Copy as cURL** / **Copy as fetch** to replay it or share it with the backend.
- **CORS**: when calling a cross-origin API with special methods or headers, the browser first sends an `OPTIONS` request (a preflight) asking whether the server allows it. In Network you'll see the preflight right before the real request. If the preflight fails, the real request is never sent and the Console shows a CORS error.
:::

:::vi
## 7. Application, Device Mode và các tab khác

**Application**: xem và sửa **localStorage**, **sessionStorage**, **cookies** (kèm thuộc tính `HttpOnly`, `Secure`, `SameSite`), IndexedDB, Service Worker, cache. Hữu ích khi debug đăng nhập hoặc dữ liệu lưu cục bộ: ví dụ token hết hạn vẫn nằm trong localStorage, hoặc cookie không được gửi vì `SameSite`. Xem [Cookie và storage](#/frontend/junior/browser-storage).

**Device Mode** (biểu tượng điện thoại, `Ctrl+Shift+M` / `Cmd+Shift+M`): đổi kích thước viewport, tỉ lệ điểm ảnh và giả lập cảm ứng để test [responsive](#/frontend/fresher/responsive). Lưu ý đây là giả lập: nó đổi kích thước và user agent, nhưng không biến máy bạn thành điện thoại thật (CPU, trình duyệt di động vẫn khác).

**Performance** và **Lighthouse**: Performance ghi lại mọi việc luồng chính làm trong một khoảng thời gian (chạy script, tính style, layout, paint) để tìm đoạn code chạy lâu (long task); Lighthouse chấm điểm hiệu năng, accessibility, SEO. Ở cấp fresher chỉ cần biết chúng tồn tại và dùng để làm gì; đi sâu ở bài [Hiệu năng web](#/frontend/middle/web-performance). Tab **Memory** dùng để tìm memory leak, xem [bài liên quan](#/frontend/middle/js-memory).

**Command Menu** (`Ctrl+Shift+P` / `Cmd+Shift+P`): tìm nhanh mọi tính năng, ví dụ "screenshot", "disable JavaScript".
:::
:::en
## 7. Application, Device Mode and other panels

**Application**: view and edit **localStorage**, **sessionStorage**, **cookies** (with `HttpOnly`, `Secure`, `SameSite` attributes), IndexedDB, Service Workers, caches. Useful when debugging login or locally stored data: e.g. an expired token still sitting in localStorage, or a cookie not being sent because of `SameSite`. See [Cookies and storage](#/frontend/junior/browser-storage).

**Device Mode** (the phone icon, `Ctrl+Shift+M` / `Cmd+Shift+M`): change viewport size, pixel ratio and simulate touch to test [responsive](#/frontend/fresher/responsive) layouts. Note it's a simulation: it changes size and user agent, but doesn't turn your machine into a real phone (CPU and mobile browsers still differ).

**Performance** and **Lighthouse**: Performance records everything the main thread does over a period (running scripts, style, layout, paint) to find long-running code (long tasks); Lighthouse scores performance, accessibility and SEO. At fresher level, just know they exist and what they're for; the deep dive is in [Web performance](#/frontend/middle/web-performance). The **Memory** panel helps find memory leaks; see [the related article](#/frontend/middle/js-memory).

**Command Menu** (`Ctrl+Shift+P` / `Cmd+Shift+P`): quickly find any feature, e.g. "screenshot", "disable JavaScript".
:::

:::vi
## 8. Quy trình debug có hệ thống

Công cụ chỉ là một nửa. Nửa còn lại là **cách tiếp cận**:

1. **Tái hiện ổn định**: xác định chính xác các bước để bug xảy ra. Không tái hiện được thì không biết đã sửa xong hay chưa.
2. **Đọc thông báo lỗi** trong Console và trạng thái request trong Network. Đừng bỏ qua bước này để đoán.
3. **Khoanh vùng**: lỗi ở dữ liệu (API trả sai), ở logic (xử lý sai), hay ở hiển thị (CSS)? Network cho biết dữ liệu vào có đúng không; Elements cho biết DOM và CSS có đúng không. Mỗi câu trả lời loại bỏ một nửa không gian tìm kiếm.
4. **Đặt giả thuyết và kiểm chứng**: breakpoint ở chỗ nghi ngờ, xem biến có giá trị như mong đợi không. Đi ngược Call Stack để tìm nơi giá trị **bắt đầu** sai.
5. **Sửa nguyên nhân gốc**, không chỉ che triệu chứng (ví dụ thêm `?.` khắp nơi để hết lỗi nhưng dữ liệu vẫn sai).
6. **Kiểm tra lại** đúng các bước tái hiện, và xem có chỗ nào khác bị ảnh hưởng không. Nếu có test, thêm một test cho bug này.

Sơ đồ dưới đây là cây quyết định chọn tab cho bước 2 và 3.
:::
:::en
## 8. A systematic debugging process

Tools are only half of it. The other half is **approach**:

1. **Reproduce reliably**: pin down the exact steps that trigger the bug. If you can't reproduce it, you can't know whether it's fixed.
2. **Read the error** in the Console and the request status in Network. Don't skip this in favour of guessing.
3. **Narrow it down**: is the problem in the data (the API returns the wrong thing), the logic (wrong processing), or the display (CSS)? Network tells you whether the incoming data is right; Elements tells you whether the DOM and CSS are right. Each answer halves the search space.
4. **Form a hypothesis and test it**: a breakpoint at the suspicious spot, checking whether variables hold expected values. Walk up the Call Stack to find where a value **starts** going wrong.
5. **Fix the root cause**, not just the symptom (e.g. sprinkling `?.` everywhere silences the error while the data is still wrong).
6. **Verify** with the exact reproduction steps and check whether anything else is affected. If there are tests, add one for this bug.

The diagram below is a decision tree for choosing panels in steps 2 and 3.
:::

```mermaid
flowchart TD
    A["Bug reproduced reliably"] --> B{"Red error in Console?"}
    B -- "Yes" --> C["Read message and stack trace, jump to file and line"]
    C --> H["Breakpoint there, inspect Scope and Call Stack"]
    B -- "No" --> D{"Is the data involved?"}
    D -- "Yes" --> E["Network: was the request sent, status, payload, response"]
    E --> F{"Response correct?"}
    F -- "No" --> G["Backend or request bug, Copy as cURL"]
    F -- "Yes" --> H
    D -- "No, it looks wrong" --> I["Elements: Styles, Computed, box model"]
    H --> J["Fix root cause, re-run the reproduction steps"]
    G --> J
    I --> J
```

:::vi
Một vài mẹo: thử ở cửa sổ ẩn danh để loại trừ extension và cache; so sánh với phiên bản trước còn chạy được; giải thích vấn đề cho người khác (hoặc cho con vịt cao su) thường giúp bạn tự thấy lỗi.
:::
:::en
A few tips: try an incognito window to rule out extensions and cache; compare with an earlier version that worked; explaining the problem to someone else (or a rubber duck) often makes you spot it yourself.
:::

:::vi
## 9. Lỗi hay gặp

- Chỉ dùng `console.log` và quên xóa trước khi commit; quên xóa `debugger`.
- Không đọc thông báo lỗi và stack trace, đoán mò.
- Sửa CSS trong DevTools thấy đúng rồi quên chép lại vào source code.
- Không bật **Disable cache** hay **Preserve log**, nên thấy dữ liệu cũ hoặc mất log sau khi trang chuyển hướng.
- Tin vào nội dung mở rộng của object đã log mà không biết Console giữ tham chiếu.
- Đổ lỗi "mạng chậm" mà không đọc tab Timing: thường là server chờ lâu, không phải mạng.
- Nghĩ trang "bị treo" khi đang dừng ở breakpoint.
- Chỉ test với mạng nhanh, không bao giờ thấy trạng thái loading hay lỗi mạng.
:::
:::en
## 9. Common mistakes

- Relying only on `console.log` and forgetting to remove it before committing; forgetting to remove `debugger`.
- Not reading error messages and stack traces; guessing instead.
- Fixing CSS in DevTools and forgetting to copy it back into the source.
- Not enabling **Disable cache** or **Preserve log**, so you see stale data or lose logs after a redirect.
- Trusting the expanded contents of a logged object without knowing the Console keeps a reference.
- Blaming "slow network" without reading the Timing tab: it's often the server waiting, not the network.
- Thinking the page "hung" while paused at a breakpoint.
- Only testing on a fast network, so you never see loading states or network errors.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Bạn debug một lỗi frontend như thế nào? / How do you debug a frontend bug?</summary>

:::vi
Đầu tiên tôi tái hiện lỗi ổn định và ghi lại các bước. Sau đó mở DevTools, đọc lỗi trong Console và stack trace, đồng thời xem tab Network để biết request có được gửi, gửi đúng dữ liệu và server trả về gì. Từ đó tôi khoanh vùng lỗi nằm ở dữ liệu, logic hay hiển thị. Nếu là logic, tôi đặt breakpoint trong tab Sources, xem giá trị biến và Call Stack, step qua từng dòng để tìm chỗ giá trị bắt đầu sai. Nếu là giao diện thì dùng tab Elements xem CSS nào đang áp dụng. Sửa nguyên nhân gốc xong tôi kiểm tra lại đúng các bước ban đầu.
:::
:::en
First I reproduce the bug reliably and write down the steps. Then I open DevTools, read the Console error and stack trace, and check the Network panel to see whether the request was sent, with the right data, and what the server returned. That tells me whether the problem is in data, logic or display. For logic, I set breakpoints in Sources, inspect variables and the Call Stack, and step line by line to find where a value starts going wrong. For UI issues, I use Elements to see which CSS applies. After fixing the root cause I re-run the original steps.
:::

</details>

<details>
<summary>Q2. Breakpoint có lợi gì so với console.log? Khi dừng ở breakpoint thì trang có chạy không? / What do breakpoints give you over console.log? Does the page keep running while paused?</summary>

:::vi
`console.log` chỉ cho thấy những giá trị mình đoán trước để log, mỗi lần muốn xem thêm phải sửa code, reload; và log object còn có bẫy hiển thị theo tham chiếu. Breakpoint làm engine dừng lại và cho xem toàn bộ trạng thái đúng lúc đó: mọi biến trong scope, closure, Call Stack để biết ai gọi hàm và xem biến ở các hàm gọi, rồi chạy tiếp từng dòng. Khi dừng, cả luồng chính đứng yên: không render, không xử lý click, timer không chạy. Vì vậy với bug liên quan thời gian, đặt breakpoint có thể làm bug biến mất; khi đó tôi dùng logpoint, in giá trị mà không dừng.
:::
:::en
`console.log` only shows values I guessed in advance to log; seeing more means editing code and reloading, and logging objects has the by-reference display trap. A breakpoint pauses the engine and shows all state at that exact moment: every variable in scope, closures, the Call Stack to see who called the function and inspect callers' variables, then step line by line. While paused, the whole main thread is frozen: no rendering, no click handling, no timers. So for timing-related bugs, a breakpoint can make the bug vanish; then I use a logpoint, which prints values without pausing.
:::

</details>

<details>
<summary>Q3. Gọi API nhưng dữ liệu không hiện ra, bạn kiểm tra gì? / An API call's data doesn't show up. What do you check?</summary>

:::vi
Tôi mở tab Network, lọc Fetch/XHR. Nếu không thấy request nào thì lỗi ở frontend, code gọi API không chạy, tôi đặt breakpoint hoặc fetch breakpoint xem vì sao. Nếu có request, tôi xem status code: 4xx thì kiểm tra URL, payload, header xác thực; 5xx thì là lỗi server, tôi copy request dạng cURL gửi cho backend. Nếu có preflight `OPTIONS` thất bại thì đó là CORS. Nếu status 200, tôi xem tab Response xem dữ liệu có đúng cấu trúc mình mong đợi không, ví dụ API trả `data.items` mà code đọc `data.list`. Cuối cùng xem Console có lỗi JavaScript khi render không.
:::
:::en
I open Network and filter Fetch/XHR. If there's no request at all, the bug is in the frontend: the code calling the API never ran, so I use a breakpoint or a fetch breakpoint to see why. If there is one, I check the status: 4xx means checking the URL, payload and auth headers; 5xx is a server error, so I copy the request as cURL for the backend. A failing `OPTIONS` preflight means CORS. If the status is 200, I check the Response for the shape I expect, e.g. the API returns `data.items` but the code reads `data.list`. Finally I check the Console for JavaScript errors during rendering.
:::

</details>

<details>
<summary>Q4. Request API mất 2 giây. Làm sao biết chậm ở frontend, mạng hay server? / An API request takes 2 seconds. How do you tell whether the frontend, the network or the server is slow?</summary>

:::vi
Tôi mở tab Timing của request đó. Nếu Queueing hoặc Stalled dài, trình duyệt đang chờ ưu tiên hoặc chờ kết nối rảnh, thường do trang bắn quá nhiều request cùng lúc. Nếu DNS, Initial connection, SSL dài thì là chi phí thiết lập kết nối mới, request sau sẽ tái sử dụng kết nối. Nếu Waiting for server response chiếm gần hết thì server xử lý chậm, tôi gửi cURL cho backend. Nếu Content Download dài thì phản hồi quá lớn hoặc mạng chậm, cân nhắc phân trang và nén. Còn nếu request nhanh mà trang vẫn chậm hiển thị thì vấn đề nằm ở JavaScript sau khi nhận dữ liệu, tôi chuyển sang tab Performance.
:::
:::en
I open that request's Timing tab. Long Queueing or Stalled means the browser is waiting for priority or a free connection, usually because the page fires too many requests at once. Long DNS, Initial connection or SSL is the cost of a new connection; later requests will reuse it. If Waiting for server response takes almost all the time, the server is slow and I send the backend a cURL. A long Content Download means a large response or a slow network, so I'd consider pagination and compression. And if the request is fast but the page is still slow to show data, the problem is JavaScript after the response, so I switch to the Performance panel.
:::

</details>

<details>
<summary>Q5. Một phần tử bị sai style, bạn tìm nguyên nhân thế nào? / An element has the wrong style. How do you find the cause?</summary>

:::vi
Tôi dùng Inspect chọn phần tử, xem pane Styles: thuộc tính của mình có xuất hiện không, nếu bị gạch ngang thì rule nào đang thắng và vì sao, thường do specificity hoặc thứ tự. Nếu có biểu tượng cảnh báo thì thuộc tính không có tác dụng trong ngữ cảnh đó. Nếu thuộc tính không xuất hiện thì có thể selector sai hoặc file CSS chưa được tải, kiểm tra Network. Pane Computed cho thấy giá trị cuối cùng và box model, giúp xử lý vấn đề kích thước. Với hover hay focus tôi dùng Force state. Tôi sửa thử trực tiếp trong DevTools cho tới khi đúng rồi mới chép vào code.
:::
:::en
I inspect the element and look at the Styles pane: is my property there; if it's struck through, which rule wins and why, usually specificity or order. A warning icon means the property has no effect in that context. If the property isn't there at all, the selector may be wrong or the CSS file didn't load, so I check Network. The Computed pane shows final values and the box model, which helps with sizing issues. For hover or focus I use Force state. I tweak it live in DevTools until it's right, then copy it into the code.
:::

</details>

<details>
<summary>Q6. Step over, step into và step out khác nhau thế nào? / What's the difference between step over, step into and step out?</summary>

:::vi
Khi đang dừng: step over chạy hết dòng hiện tại, nếu dòng đó gọi hàm thì hàm vẫn chạy đầy đủ nhưng tôi không dừng bên trong, call stack giữ nguyên độ sâu. Step into đi vào hàm đầu tiên được gọi ở dòng hiện tại, call stack sâu thêm một tầng. Step out chạy nốt hàm hiện tại và dừng ngay sau khi nó trả về ở hàm gọi, call stack nông đi một tầng. Tôi thường step over tới dòng nghi ngờ, step into nếu kết quả dòng đó sai, và thêm thư viện vào Ignore list để không lạc vào code thư viện.
:::
:::en
While paused: step over runs the current line to completion; if it calls a function, that function still runs fully but I don't pause inside it, and the call stack stays the same depth. Step into enters the first function called on the current line, making the call stack one level deeper. Step out finishes the current function and pauses right after it returns in the caller, one level shallower. I usually step over to the suspicious line, step into if its result is wrong, and add libraries to the Ignore list so I don't wander into library code.
:::

</details>

:::vi
## 11. Tóm tắt

- Mỗi tab là cửa sổ vào một bộ phận của trình duyệt: Elements là DOM hiện tại và kết quả cascade (không phải HTML gốc), Sources điều khiển engine JS, Network ghi lại tầng mạng.
- Console: đọc lỗi và stack trace trước; object được log theo tham chiếu nên nội dung mở rộng là giá trị lúc bấm, không phải lúc log.
- Breakpoint: DevTools gửi lệnh qua CDP, V8 dừng cả luồng chính và gửi call frame, scope; có line, conditional, logpoint, `debugger`, event, fetch, exception breakpoint.
- Step over giữ độ sâu call stack, step into sâu thêm một tầng, step out nông đi một tầng; source map cho phép debug code gốc.
- Waterfall: Queueing/Stalled → DNS → TCP → TLS → Request sent → Waiting (server) → Download; đọc tab Timing để biết chậm ở đâu.
- Debug có quy trình: tái hiện → đọc lỗi → khoanh vùng → giả thuyết → sửa gốc → kiểm tra lại.
:::
:::en
## 11. Summary

- Each panel is a window onto part of the browser: Elements is the current DOM and cascade result (not the original HTML), Sources controls the JS engine, Network records the networking layer.
- Console: read errors and stack traces first; objects are logged by reference, so expanded contents reflect the moment you click, not the moment of logging.
- Breakpoints: DevTools sends commands over CDP, V8 pauses the whole main thread and reports call frames and scopes; there are line, conditional, logpoint, `debugger`, event, fetch and exception breakpoints.
- Step over keeps the call stack depth, step into goes one level deeper, step out one level shallower; source maps let you debug original code.
- Waterfall: Queueing/Stalled → DNS → TCP → TLS → Request sent → Waiting (server) → Download; read the Timing tab to see where time goes.
- Debug with a process: reproduce → read errors → narrow down → hypothesize → fix the root cause → verify.
:::
