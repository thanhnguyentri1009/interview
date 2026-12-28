---
title_vi: Event loop, call stack, microtask và macrotask
title_en: Event loop, call stack, microtasks and macrotasks
summary_vi: JavaScript chỉ có một luồng, vậy làm sao nó vừa chờ API vừa không đơ giao diện? Bài này mổ xẻ từng bộ phận của runtime, thuật toán event loop theo chuẩn HTML, cách Promise và await thực sự được xếp hàng, quan hệ với việc vẽ khung hình, và khác biệt của Node.js.
summary_en: JavaScript has a single thread, so how does it wait for an API without freezing the UI? This article takes apart every piece of the runtime, the event loop algorithm from the HTML standard, how Promises and await are actually queued, how it relates to painting frames, and how Node.js differs.
tags: javascript, async, interview, browser, nodejs
---

:::vi
## 1. Vấn đề cần giải quyết

JavaScript trong trình duyệt chạy trên **một luồng chính (main thread)**. Luồng này không chỉ chạy code JS của bạn. Nó còn tính style, tính layout, vẽ giao diện và xử lý phần lớn input của người dùng. Tất cả xếp hàng dùng chung một luồng.

Vì sao lại thiết kế đơn luồng? Vì JS được tạo ra để thao tác **DOM**. Nếu hai luồng cùng sửa một phần tử (một luồng xóa nó, luồng kia đổi màu nó), trình duyệt sẽ phải khóa (lock) DOM ở khắp nơi, vừa chậm vừa dễ deadlock. Đơn luồng đổi lại một đảm bảo rất mạnh: **khi một đoạn code JS đang chạy, không có gì khác chen vào giữa nó**. Bạn không bao giờ phải lo một biến bị luồng khác sửa giữa hai dòng code. Đảm bảo này gọi là **run-to-completion**.

Cái giá phải trả: nếu một đoạn code chạy lâu, mọi thứ khác phải chờ. Màn hình 60Hz cần một khung hình mới mỗi khoảng **16,7ms**. Một hàm chạy 200ms nghĩa là khoảng 12 khung hình bị bỏ lỡ: animation giật, click không phản hồi, cuộn bị khựng. Trình duyệt coi mọi tác vụ dài hơn **50ms** là một **long task**.

Thế nhưng ta vẫn gọi `fetch()` mất vài giây, đặt `setTimeout` 5 giây, mà trang không đứng. Bí mật nằm ở chỗ: **việc chờ không do luồng JS làm**. Luồng JS chỉ *đăng ký* "khi nào xong thì gọi hàm này", rồi chạy tiếp. Việc chờ do các luồng khác của trình duyệt đảm nhận. Khi xong, chúng xếp một callback vào hàng đợi. **Event loop** là cơ chế quyết định khi nào, và theo thứ tự nào, các callback đó được đưa lên luồng JS để chạy.
:::
:::en
## 1. The problem

JavaScript in the browser runs on **a single main thread**. That thread doesn't only run your JS. It also computes styles, computes layout, paints the screen and handles most user input. They all take turns on the same thread.

Why a single thread? Because JS was created to manipulate the **DOM**. If two threads edited the same element (one removing it, the other recoloring it), the browser would need locks on the DOM everywhere, which is slow and deadlock-prone. A single thread buys a very strong guarantee instead: **while a piece of JS is running, nothing else interrupts it**. You never worry about another thread changing a variable between two lines of your code. This guarantee is called **run-to-completion**.

The price: if some code runs for a long time, everything else waits. A 60Hz display needs a new frame roughly every **16.7ms**. A function that runs for 200ms means about 12 missed frames: janky animation, unresponsive clicks, stuttering scroll. Browsers treat any task longer than **50ms** as a **long task**.

Yet we call `fetch()` that takes seconds, or set a 5-second `setTimeout`, and the page doesn't freeze. The secret: **the waiting isn't done by the JS thread**. The JS thread only *registers* "call this function when it's done" and moves on. Other browser threads do the waiting. When they finish, they put a callback in a queue. The **event loop** is the mechanism that decides when, and in what order, those callbacks get onto the JS thread to run.
:::

:::vi
## 2. Bản đồ runtime: engine và môi trường chủ

Một lỗi hiểu sai rất phổ biến là nghĩ event loop nằm trong V8. Thực ra có hai phần tách biệt:

- **JS engine** (V8 trong Chrome và Node.js, SpiderMonkey trong Firefox, JavaScriptCore trong Safari). Engine chỉ biết chạy code: nó có **heap** (nơi chứa object) và **call stack** (các hàm đang chạy). Engine không biết `setTimeout`, `fetch` hay `document` là gì.
- **Môi trường chủ (host environment)**: trình duyệt hoặc Node.js. Môi trường chủ cung cấp các API như timer, network, DOM event, và chính nó **sở hữu event loop**. Ở trình duyệt, event loop được định nghĩa trong **chuẩn HTML**, không phải trong chuẩn ECMAScript.

Chuẩn ECMAScript chỉ định nghĩa một khái niệm gần với microtask là **job** (ví dụ "Promise job"), và giao cho môi trường chủ việc quyết định chạy job lúc nào. Vì vậy cùng một engine V8, nhưng Chrome và Node.js có event loop khác nhau.

Sơ đồ dưới đây cho thấy các bộ phận và hướng đi của callback.
:::
:::en
## 2. Map of the runtime: engine and host

A very common misconception is that the event loop lives inside V8. There are actually two separate parts:

- **The JS engine** (V8 in Chrome and Node.js, SpiderMonkey in Firefox, JavaScriptCore in Safari). The engine only knows how to run code: it has a **heap** (where objects live) and a **call stack** (the functions currently running). The engine has no idea what `setTimeout`, `fetch` or `document` are.
- **The host environment**: the browser or Node.js. The host provides APIs such as timers, networking and DOM events, and it **owns the event loop**. In browsers, the event loop is defined by the **HTML standard**, not by the ECMAScript standard.

ECMAScript only defines a concept close to microtasks called **jobs** (e.g. "Promise jobs") and leaves it to the host to decide when to run them. That's why Chrome and Node.js share the V8 engine but have different event loops.

The diagram below shows the parts and where callbacks travel.
:::

```mermaid
flowchart LR
    subgraph Engine["JS engine (V8)"]
        Heap["Heap: objects"]
        Stack["Call stack"]
    end
    subgraph Host["Browser = host environment"]
        API["Web APIs: timers, fetch, DOM events (other threads)"]
        TQ["Task queues (macrotasks)"]
        MQ["Microtask queue"]
        R["Rendering: rAF, style, layout, paint"]
    end
    Stack -- "calls setTimeout / fetch / addEventListener" --> API
    API -- "when done: enqueue callback" --> TQ
    Stack -- "Promise settles / await" --> MQ
    EL(("Event loop")) -- "push callback when stack is empty" --> Stack
    TQ --> EL
    MQ --> EL
    EL --> R
```

:::vi
## 3. Call stack: luồng JS thực sự làm gì

**Call stack** là ngăn xếp các **execution context** (ngữ cảnh thực thi). Mỗi khi gọi một hàm, engine tạo một context chứa biến cục bộ, tham số, giá trị `this` và vị trí đang chạy, rồi đẩy (push) lên đỉnh stack. Khi hàm `return`, context đó bị lấy ra (pop). Engine **luôn chỉ chạy context ở đỉnh stack**.

Theo dõi đoạn code dưới đây từng bước:

1. Khi script bắt đầu, có một context toàn cục (global) ở đáy stack.
2. Gọi `main()`: push `main`. Stack: `[global, main]`.
3. Trong `main` gọi `greet('An')`: push `greet`. Stack: `[global, main, greet]`.
4. Trong `greet` gọi `console.log`: push rồi pop ngay khi in xong.
5. `greet` return: pop. Stack: `[global, main]`.
6. `main` return: pop. Script chạy hết thì context toàn cục cũng xong và **stack rỗng**.

Bước 6 là thời điểm quan trọng nhất của bài này: **chỉ khi call stack rỗng, event loop mới được phép đưa callback tiếp theo lên**. Không có cơ chế nào "ngắt" một hàm đang chạy để chạy callback khác. Đây chính là run-to-completion.

Nếu đệ quy không có điểm dừng, stack phình tới giới hạn của engine và bạn nhận `RangeError: Maximum call stack size exceeded` (stack overflow).
:::
:::en
## 3. The call stack: what the JS thread actually does

The **call stack** is a stack of **execution contexts**. Every function call makes the engine create a context holding local variables, arguments, the value of `this` and the current position, and push it on top of the stack. When the function `return`s, that context is popped. The engine **only ever runs the context on top of the stack**.

Follow the code below step by step:

1. When the script starts, a global context sits at the bottom of the stack.
2. Call `main()`: push `main`. Stack: `[global, main]`.
3. Inside `main`, call `greet('An')`: push `greet`. Stack: `[global, main, greet]`.
4. Inside `greet`, call `console.log`: pushed, then popped as soon as it prints.
5. `greet` returns: pop. Stack: `[global, main]`.
6. `main` returns: pop. When the script finishes, the global context is done too and **the stack is empty**.

Step 6 is the most important moment in this article: **only when the call stack is empty may the event loop push the next callback**. Nothing "interrupts" a running function to run another callback. That is run-to-completion.

If recursion never stops, the stack grows to the engine's limit and you get `RangeError: Maximum call stack size exceeded` (a stack overflow).
:::

```js
function greet(name) {
  console.log(`Hello ${name}`) // stack: global → main → greet → console.log
}

function main() {
  greet('An')                  // stack: global → main → greet
}                              // after return: global → main

main()                         // after return: global, then empty

// A blocking loop: nothing else can run until it finishes, not even a click handler
const end = Date.now() + 3000
while (Date.now() < end) {}    // the page is frozen for 3 seconds
```

:::vi
## 4. Web APIs: chuyện gì xảy ra khi gọi setTimeout, fetch, addEventListener

Đây là phần nhiều người bỏ qua nhất. Hãy đi chậm qua từng API:

**`setTimeout(cb, 1000)`**
1. Luồng JS gọi hàm `setTimeout`. Hàm này thuộc trình duyệt, không thuộc engine. Nó ghi nhận "sau 1000ms, xếp `cb` vào task queue" rồi **return ngay** một id. Tổng cộng mất vài micro giây.
2. Luồng JS chạy tiếp các dòng sau đó.
3. Bộ đếm thời gian của trình duyệt chạy độc lập. Hết 1000ms, nó **xếp `cb` vào task queue**. Lưu ý: xếp vào hàng, chưa chạy.
4. `cb` chỉ chạy khi event loop lấy nó ra, tức là khi stack rỗng và các task đứng trước nó đã xong. Vì vậy con số 1000 là **thời gian chờ tối thiểu**, không phải thời điểm chính xác. Nếu lúc đó luồng chính đang bận một vòng lặp 3 giây, `cb` sẽ chạy trễ khoảng 3 giây.

**`fetch(url)`**
1. `fetch` tạo một Promise đang chờ (pending), giao request cho tầng network của trình duyệt (chạy ở luồng hoặc tiến trình khác), rồi return Promise ngay.
2. Network gửi request và chờ phản hồi, hoàn toàn không dùng luồng JS.
3. Khi có response header, trình duyệt **resolve Promise**. Việc resolve làm các callback `.then` đã đăng ký được xếp vào **microtask queue**.

**`button.addEventListener('click', handler)`**
1. Luồng JS chỉ lưu lại `handler` trong danh sách listener của `button`.
2. Khi người dùng click, luồng xử lý input của trình duyệt nhận sự kiện, rồi xếp một task "dispatch sự kiện click" vào task queue.
3. Khi task đó chạy, trình duyệt gọi lần lượt từng listener.

Tóm lại, Web APIs nhận việc, làm ở chỗ khác, và khi xong thì trả kết quả về bằng cách **xếp callback vào một trong hai loại hàng đợi**: task queue (timer, sự kiện, message) hoặc microtask queue (Promise).
:::
:::en
## 4. Web APIs: what happens when you call setTimeout, fetch, addEventListener

This is the part most people skip. Let's walk through each API slowly:

**`setTimeout(cb, 1000)`**
1. The JS thread calls `setTimeout`. That function belongs to the browser, not the engine. It records "after 1000ms, queue `cb` as a task" and **returns an id immediately**. It takes a few microseconds.
2. The JS thread continues with the following lines.
3. The browser's timer runs independently. After 1000ms it **puts `cb` in the task queue**. Note: queued, not run.
4. `cb` only runs when the event loop takes it out, i.e. when the stack is empty and the tasks ahead of it are done. So 1000 is a **minimum delay**, not an exact time. If the main thread is busy with a 3-second loop at that point, `cb` runs about 3 seconds late.

**`fetch(url)`**
1. `fetch` creates a pending Promise, hands the request to the browser's network layer (on another thread or process), and returns the Promise immediately.
2. The network layer sends the request and waits for the response, without using the JS thread at all.
3. When the response headers arrive, the browser **resolves the Promise**. Resolving it queues the registered `.then` callbacks in the **microtask queue**.

**`button.addEventListener('click', handler)`**
1. The JS thread just stores `handler` in `button`'s listener list.
2. When the user clicks, the browser's input handling receives the event and queues a "dispatch click event" task in the task queue.
3. When that task runs, the browser calls each listener in turn.

In short, Web APIs take the job, do it elsewhere, and when done they hand back the result by **queuing a callback in one of two kinds of queue**: a task queue (timers, events, messages) or the microtask queue (Promises).
:::

:::vi
## 5. Thuật toán event loop theo chuẩn HTML

Chuẩn HTML mô tả event loop của trình duyệt. Bỏ qua các chi tiết phụ, mỗi vòng lặp gồm các bước sau:

1. **Chọn một task queue có việc và lấy task cũ nhất trong đó.** Trình duyệt có **nhiều** task queue, phân theo nguồn (timer, input của người dùng, network, `postMessage`...). Chuẩn cho phép trình duyệt tự chọn hàng nào trước, nên thực tế input của người dùng thường được ưu tiên để trang phản hồi nhanh. Trong cùng một hàng, thứ tự luôn là vào trước ra trước.
2. **Chạy task đó cho tới khi call stack rỗng.**
3. **Microtask checkpoint:** chạy microtask cho tới khi microtask queue **rỗng hẳn**. Microtask sinh ra trong lúc này cũng được chạy luôn ở bước này.
4. **Cập nhật hiển thị (nếu đến lúc):** trình duyệt chỉ vẽ khi có cơ hội render, thường khớp với tần số màn hình. Nếu đến lúc, nó chạy các callback `requestAnimationFrame`, rồi tính style, layout và paint. Nếu chưa đến lúc hoặc không có gì thay đổi, bước này bị bỏ qua.
5. **Nếu rảnh:** có thể chạy `requestIdleCallback`. Sau đó quay lại bước 1.

Hai quy tắc rút ra cần thuộc lòng:
- **Mỗi vòng chỉ chạy một task, nhưng chạy hết sạch microtask.**
- **Render chỉ xảy ra giữa các task, không bao giờ xảy ra giữa một task đang chạy.** Vì vậy nếu bạn đổi style của một phần tử 100 lần trong cùng một task, người dùng chỉ thấy kết quả cuối cùng.

Bản thân script ban đầu (toàn bộ code đồng bộ trong file) cũng là một task. Đó là lý do mọi callback bất đồng bộ đều chạy sau khi script chạy xong.
:::
:::en
## 5. The event loop algorithm, per the HTML standard

The HTML standard describes the browser's event loop. Leaving out minor details, each iteration goes like this:

1. **Pick a task queue that has work and take its oldest task.** Browsers have **several** task queues, split by source (timers, user input, networking, `postMessage`...). The standard lets the browser choose which queue goes first, so in practice user input is often prioritized to keep pages responsive. Within one queue, the order is always first in, first out.
2. **Run that task until the call stack is empty.**
3. **Microtask checkpoint:** run microtasks until the microtask queue is **completely empty**. Microtasks created during this step also run in this step.
4. **Update the rendering (if it's time):** the browser only paints at rendering opportunities, usually matching the display refresh rate. If it's time, it runs `requestAnimationFrame` callbacks, then style, layout and paint. If it isn't time, or nothing changed, this step is skipped.
5. **If idle:** it may run `requestIdleCallback`. Then back to step 1.

Two rules to memorize:
- **One task per iteration, but the microtask queue is drained completely.**
- **Rendering only happens between tasks, never in the middle of a running task.** So if you change an element's style 100 times within one task, the user only sees the final result.

The initial script itself (all the synchronous code in the file) is also a task. That's why every async callback runs after the script finishes.
:::

```mermaid
flowchart TD
    A["Pick a task queue, take its oldest task"] --> B["Run the task until the call stack is empty"]
    B --> C{"Microtask queue empty?"}
    C -- "No" --> D["Run the next microtask (new ones join the queue)"]
    D --> C
    C -- "Yes" --> E{"Rendering opportunity?"}
    E -- "Yes" --> F["requestAnimationFrame callbacks"]
    F --> G["Style, then Layout, then Paint"]
    G --> H{"Tasks waiting?"}
    E -- "No" --> H
    H -- "Yes" --> A
    H -- "No" --> I["Idle: requestIdleCallback, wait for work"]
    I --> A
```

:::vi
## 6. Đi qua một ví dụ, từng bước một

Ví dụ kinh điển dưới đây trộn code đồng bộ, timer, Promise và `queueMicrotask`. Hãy đoán output trước khi đọc giải thích.
:::
:::en
## 6. Walking through an example, step by step

The classic example below mixes synchronous code, a timer, Promises and `queueMicrotask`. Try to predict the output before reading the explanation.
:::

```js
console.log('1: sync')

setTimeout(() => console.log('2: timeout'), 0)

Promise.resolve()
  .then(() => console.log('3: microtask A'))
  .then(() => console.log('4: microtask B'))

queueMicrotask(() => console.log('5: queueMicrotask'))

console.log('6: sync')

// Output:
// 1: sync
// 6: sync
// 3: microtask A
// 5: queueMicrotask
// 4: microtask B
// 2: timeout
```

:::vi
Trạng thái các hàng đợi qua từng bước:

| Bước | Việc đang chạy | In ra | Microtask queue sau bước | Task queue sau bước |
|---|---|---|---|---|
| 1 | `console.log('1')` | 1 | trống | trống |
| 2 | `setTimeout(..., 0)` | | trống | `[timeout]` (sau khoảng 0ms) |
| 3 | `Promise.resolve().then(A)` | | `[A]` | `[timeout]` |
| 4 | `.then(B)` | | `[A]` (B chưa vào vì Promise của A chưa resolve) | `[timeout]` |
| 5 | `queueMicrotask(5)` | | `[A, 5]` | `[timeout]` |
| 6 | `console.log('6')`, script kết thúc | 6 | `[A, 5]` | `[timeout]` |
| 7 | Checkpoint: chạy A | 3 | `[5, B]` (A xong, Promise của nó resolve nên B vào cuối hàng) | `[timeout]` |
| 8 | Chạy 5 | 5 | `[B]` | `[timeout]` |
| 9 | Chạy B | 4 | trống | `[timeout]` |
| 10 | Vòng mới: lấy task timeout | 2 | trống | trống |

Điểm then chốt ở bước 4 và bước 7: viết `.then(A).then(B)` liền nhau **không** có nghĩa là xếp cả A và B vào hàng ngay. `.then(B)` được gắn vào Promise do `.then(A)` trả về. B chỉ được xếp hàng khi A chạy xong và Promise đó resolve. Trong lúc đó, `5` đã đứng trong hàng từ trước, nên chạy trước B.
:::
:::en
State of the queues after each step:

| Step | Running | Prints | Microtask queue after | Task queue after |
|---|---|---|---|---|
| 1 | `console.log('1')` | 1 | empty | empty |
| 2 | `setTimeout(..., 0)` | | empty | `[timeout]` (after ~0ms) |
| 3 | `Promise.resolve().then(A)` | | `[A]` | `[timeout]` |
| 4 | `.then(B)` | | `[A]` (B isn't queued: A's promise hasn't resolved) | `[timeout]` |
| 5 | `queueMicrotask(5)` | | `[A, 5]` | `[timeout]` |
| 6 | `console.log('6')`, script ends | 6 | `[A, 5]` | `[timeout]` |
| 7 | Checkpoint: run A | 3 | `[5, B]` (A done, its promise resolves, B joins the end) | `[timeout]` |
| 8 | Run 5 | 5 | `[B]` | `[timeout]` |
| 9 | Run B | 4 | empty | `[timeout]` |
| 10 | New iteration: take the timeout task | 2 | empty | empty |

The key is steps 4 and 7: writing `.then(A).then(B)` back to back does **not** queue both A and B right away. `.then(B)` is attached to the promise returned by `.then(A)`. B is only queued when A finishes and that promise resolves. Meanwhile `5` was already in the queue, so it runs before B.
:::

```mermaid
sequenceDiagram
    participant S as Call stack
    participant W as Web APIs
    participant M as Microtask queue
    participant T as Task queue
    S->>S: log 1
    S->>W: setTimeout(cb, 0)
    W-->>T: timer fires, queue cb
    S->>M: queue A
    S->>M: queue 5
    S->>S: log 6, script task ends
    Note over S,M: stack empty, microtask checkpoint
    M->>S: run A, log 3
    S->>M: A's promise resolves, queue B
    M->>S: run 5, log 5
    M->>S: run B, log 4
    Note over S,T: microtasks drained, maybe render
    T->>S: next task: run cb, log 2
```

:::vi
## 7. Microtask sâu hơn: Promise và await thực sự được xếp hàng thế nào

**Promise reaction job.** Khi một Promise chuyển sang fulfilled hoặc rejected, với mỗi callback `.then`/`.catch` đã đăng ký, engine tạo một job và nhờ môi trường chủ xếp vào microtask queue. Nếu bạn gọi `.then` trên một Promise **đã** resolve sẵn, job được xếp hàng ngay lúc gọi `.then`. Callback không bao giờ chạy đồng bộ, kể cả khi Promise đã xong từ lâu. Nhờ vậy hành vi luôn nhất quán.

**Executor chạy đồng bộ.** Hàm truyền vào `new Promise((resolve) => { ... })` chạy **ngay lập tức**, đồng bộ, trong task hiện tại. Chỉ các callback `.then` mới bất đồng bộ.

**`async/await` là cú pháp cho Promise.** Một hàm `async`:
1. Chạy đồng bộ cho tới `await` đầu tiên.
2. Tại `await x`, nó tạm dừng, trả quyền điều khiển cho nơi gọi, và đăng ký "khi `x` resolve thì chạy tiếp phần sau". Với engine hiện đại, `await` một Promise gốc chỉ tốn **một** lượt microtask để tiếp tục.
3. Phần code sau `await` chạy như một microtask.
4. Bản thân hàm `async` luôn trả về một Promise.

**Trả về Promise từ trong `.then` tốn thêm lượt.** Nếu callback `.then` return một Promise (hoặc một thenable), Promise ngoài không resolve ngay. Engine phải xếp thêm một job để gọi `.then` của Promise được trả về, rồi thêm một job nữa để chuyển kết quả. Tổng cộng chậm hơn **hai lượt microtask** so với return một giá trị thường. Chi tiết này hiếm khi gây bug, nhưng là câu hỏi "đoán output" hay gặp ở cấp cao hơn.
:::
:::en
## 7. Microtasks in depth: how Promises and await are actually queued

**Promise reaction jobs.** When a Promise becomes fulfilled or rejected, for each registered `.then`/`.catch` callback the engine creates a job and asks the host to queue it as a microtask. If you call `.then` on a promise that is **already** resolved, the job is queued at the moment you call `.then`. The callback never runs synchronously, even if the promise settled long ago. That keeps behavior consistent.

**The executor runs synchronously.** The function passed to `new Promise((resolve) => { ... })` runs **immediately**, synchronously, inside the current task. Only `.then` callbacks are asynchronous.

**`async/await` is syntax over Promises.** An `async` function:
1. Runs synchronously until the first `await`.
2. At `await x`, it pauses, returns control to its caller, and registers "when `x` resolves, continue with the rest". In modern engines, awaiting a native promise takes just **one** microtask turn to resume.
3. The code after `await` runs as a microtask.
4. The `async` function itself always returns a Promise.

**Returning a Promise from inside `.then` costs extra turns.** If a `.then` callback returns a Promise (or any thenable), the outer promise doesn't resolve immediately. The engine queues one extra job to call the returned promise's `.then`, and one more to pass the result along. That's **two microtask turns** later than returning a plain value. It rarely causes bugs, but it's a common "predict the output" question at higher levels.
:::

```js
async function run() {
  console.log('B: inside run, before await') // synchronous
  await null
  console.log('D: after await')              // microtask
}

console.log('A: start')
run()
console.log('C: end')
// A, B, C, D

// Returning a promise from .then delays the chain by two extra turns
Promise.resolve()
  .then(() => { console.log('a1'); return Promise.resolve() })
  .then(() => console.log('a2'))

Promise.resolve()
  .then(() => console.log('b1'))
  .then(() => console.log('b2'))
  .then(() => console.log('b3'))
  .then(() => console.log('b4'))
// a1, b1, b2, b3, a2, b4
```

:::vi
Giải thích đoạn thứ hai: ban đầu hàng đợi là `[a1, b1]`. Chạy `a1`, nó return một Promise, nên engine xếp một job phụ "gọi `.then` của Promise đó": hàng thành `[b1, job phụ]`. Chạy `b1` thì `b2` vào hàng. Chạy job phụ, nó lại xếp một job chuyển kết quả. Chạy `b2` thì `b3` vào hàng. Chạy job chuyển kết quả, lúc này Promise ngoài mới resolve và `a2` vào hàng, **sau** `b3`. Vì vậy `a2` in sau `b3`.
:::
:::en
Explaining the second part: the queue starts as `[a1, b1]`. Running `a1` returns a promise, so the engine queues a helper job "call that promise's `.then`": the queue becomes `[b1, helper]`. Running `b1` queues `b2`. Running the helper queues a job that passes the result along. Running `b2` queues `b3`. Running the pass-along job finally resolves the outer promise and queues `a2`, **after** `b3`. That's why `a2` prints after `b3`.
:::

:::vi
## 8. Một chi tiết tinh tế: click thật và `element.click()` khác nhau

Microtask checkpoint không chỉ xảy ra sau mỗi task. Theo chuẩn HTML, nó còn xảy ra **mỗi khi một callback do trình duyệt gọi kết thúc và call stack rỗng**. Hệ quả thú vị với hai listener trên cùng một nút:

- **Người dùng click thật:** trình duyệt gọi listener 1. Listener 1 xong thì stack rỗng, nên microtask của listener 1 chạy ngay. Sau đó mới đến listener 2.
- **Gọi `button.click()` từ code:** listener 1 chạy xong nhưng stack **chưa rỗng**, vì đoạn code gọi `button.click()` vẫn đang nằm trên stack. Microtask phải chờ tới khi cả listener 2 chạy xong và đoạn script đó kết thúc.

Cùng một code, thứ tự output khác nhau tùy cách kích hoạt sự kiện. Đây là lý do test tự động gọi `.click()` đôi khi không tái hiện được bug mà người dùng thật gặp.
:::
:::en
## 8. A subtle detail: a real click vs `element.click()`

Microtask checkpoints don't only happen after each task. Per the HTML standard, they also happen **whenever a browser-invoked callback finishes and the call stack is empty**. That has an interesting consequence with two listeners on the same button:

- **A real user click:** the browser calls listener 1. When it finishes, the stack is empty, so listener 1's microtasks run right away. Only then does listener 2 run.
- **Calling `button.click()` from code:** listener 1 finishes but the stack is **not empty**, because the code that called `button.click()` is still on it. Microtasks wait until listener 2 has also run and that script has finished.

Same code, different output order depending on how the event was triggered. That's why automated tests calling `.click()` sometimes can't reproduce a bug real users hit.
:::

```js
const button = document.querySelector('button')
button.addEventListener('click', () => {
  Promise.resolve().then(() => console.log('microtask 1'))
  console.log('listener 1')
})
button.addEventListener('click', () => {
  Promise.resolve().then(() => console.log('microtask 2'))
  console.log('listener 2')
})

// Real click:       listener 1, microtask 1, listener 2, microtask 2
// button.click():   listener 1, listener 2, microtask 1, microtask 2
```

:::vi
## 9. Event loop và việc vẽ khung hình

Vì render chỉ xảy ra giữa các task, ta rút ra vài hệ quả quan trọng cho giao diện:

**Đổi style nhiều lần trong một task chỉ vẽ một lần.** Đoạn code đặt `box.style.left = '0px'` rồi ngay sau đó `box.style.left = '100px'` sẽ không tạo animation nào. Trình duyệt chỉ thấy giá trị cuối khi đến bước render.

**`requestAnimationFrame` chạy đúng trước khi vẽ.** Callback rAF chạy ở bước 4, ngay trước style và layout của khung hình tiếp theo. Đó là chỗ lý tưởng để cập nhật animation: mỗi khung hình đúng một lần, và tự tạm dừng khi tab bị ẩn để tiết kiệm pin.

**`setTimeout` không đồng bộ với màn hình.** Một animation dùng `setTimeout(step, 16)` có thể chạy hai lần giữa hai khung hình, hoặc lỡ một khung hình, gây giật.

**Microtask chạy trước render.** Nếu một microtask liên tục tự xếp microtask mới, microtask queue không bao giờ rỗng, trình duyệt không bao giờ tới bước render, và trang treo hẳn. Một vòng `setTimeout` tự gọi lại thì khác: mỗi vòng chỉ một task, nên giữa các lần trình duyệt vẫn render và xử lý input.

**Timer bị giới hạn.** `setTimeout(fn, 0)` nghĩa là "chạy sớm nhất có thể ở một task sau", không phải 0ms. Theo chuẩn HTML, khi timer lồng nhau quá 5 cấp, thời gian chờ tối thiểu bị nâng lên 4ms. Tab chạy nền còn có thể bị giới hạn chậm hơn rất nhiều.
:::
:::en
## 9. The event loop and painting frames

Because rendering only happens between tasks, a few important UI consequences follow:

**Changing styles many times in one task paints once.** Code that sets `box.style.left = '0px'` and right after `box.style.left = '100px'` produces no animation. The browser only sees the final value when it reaches the render step.

**`requestAnimationFrame` runs right before painting.** rAF callbacks run in step 4, just before the style and layout of the next frame. That's the ideal place to update animations: exactly once per frame, and paused automatically when the tab is hidden to save battery.

**`setTimeout` isn't synchronized with the display.** An animation driven by `setTimeout(step, 16)` may run twice between two frames, or miss a frame, causing jank.

**Microtasks run before rendering.** If a microtask keeps queuing new microtasks, the microtask queue never empties, the browser never reaches the render step, and the page hangs completely. A self-rescheduling `setTimeout` loop is different: one task per iteration, so the browser still renders and handles input in between.

**Timers are clamped.** `setTimeout(fn, 0)` means "as soon as possible in a later task", not 0ms. Per the HTML standard, once timers are nested more than 5 levels deep, the minimum delay is raised to 4ms. Background tabs may be throttled far more.
:::

```js
// ❌ No visible animation: both writes happen in one task, only the last is painted
box.style.transform = 'translateX(0)'
box.style.transform = 'translateX(100px)'

// ✅ Smooth animation: one update per frame, right before paint
function animate(start) {
  return function frame(now) {
    const progress = Math.min((now - start) / 500, 1)
    box.style.transform = `translateX(${progress * 100}px)`
    if (progress < 1) requestAnimationFrame(frame)
  }
}
requestAnimationFrame((now) => animate(now)(now))

// ✅ Split heavy work so the browser can paint and handle input between chunks
async function processInChunks(items, handle, chunkSize = 500) {
  for (let i = 0; i < items.length; i += chunkSize) {
    items.slice(i, i + chunkSize).forEach(handle)
    await new Promise((resolve) => setTimeout(resolve, 0)) // yield: a new task, so rendering can happen
  }
}
```

:::vi
Lưu ý trong `processInChunks`: phải nhường bằng **task** (`setTimeout`, `MessageChannel`, hoặc `scheduler.yield()` ở trình duyệt hỗ trợ), không phải bằng microtask. `await Promise.resolve()` chỉ tạo microtask, mà microtask chạy trước render, nên trang vẫn đơ như cũ. Với việc tính toán thật sự nặng (xử lý ảnh, parse file lớn), cách đúng là chuyển hẳn sang **Web Worker**, một luồng riêng có event loop riêng và không chạm được vào DOM.
:::
:::en
Note in `processInChunks`: you must yield with a **task** (`setTimeout`, `MessageChannel`, or `scheduler.yield()` where supported), not a microtask. `await Promise.resolve()` only creates a microtask, and microtasks run before rendering, so the page stays frozen. For genuinely heavy computation (image processing, parsing large files), the right move is a **Web Worker**: a separate thread with its own event loop and no DOM access.
:::

:::vi
## 10. Node.js: cùng ý tưởng, khác cấu trúc

Node.js dùng V8 để chạy JS, nhưng event loop do thư viện **libuv** cung cấp. Thay vì "một task rồi render", vòng lặp của Node đi qua các **phase** cố định, mỗi phase có hàng đợi callback riêng:

1. **timers:** callback của `setTimeout`, `setInterval` đã đến hạn.
2. **pending callbacks:** một số callback I/O của hệ thống bị hoãn từ vòng trước.
3. **idle, prepare:** dùng nội bộ.
4. **poll:** lấy sự kiện I/O mới (đọc file, socket) và chạy callback của chúng. Nếu không có việc gì, Node chờ ở đây.
5. **check:** callback của `setImmediate`.
6. **close callbacks:** ví dụ sự kiện `close` của socket.

Giữa **mỗi callback** (từ Node 11 trở đi), Node xả hai hàng đợi theo thứ tự: hàng `process.nextTick` trước, rồi hàng Promise microtask. Vì vậy `process.nextTick` luôn chạy trước `Promise.then`.

**`setTimeout(fn, 0)` hay `setImmediate(fn)` chạy trước?** Nếu gọi ở module chính, thứ tự **không xác định**: nó phụ thuộc vào việc timer đã đến hạn hay chưa khi vòng lặp bắt đầu. Nếu gọi bên trong một callback I/O, `setImmediate` **luôn** chạy trước, vì sau phase poll là phase check, còn timers phải đợi vòng sau.
:::
:::en
## 10. Node.js: same idea, different structure

Node.js uses V8 to run JS, but its event loop comes from the **libuv** library. Instead of "one task, then render", Node's loop goes through fixed **phases**, each with its own callback queue:

1. **timers:** due `setTimeout` and `setInterval` callbacks.
2. **pending callbacks:** some system I/O callbacks deferred from the previous iteration.
3. **idle, prepare:** internal use.
4. **poll:** fetch new I/O events (file reads, sockets) and run their callbacks. If there's nothing to do, Node waits here.
5. **check:** `setImmediate` callbacks.
6. **close callbacks:** e.g. a socket's `close` event.

Between **every callback** (since Node 11), Node drains two queues in order: the `process.nextTick` queue first, then the Promise microtask queue. So `process.nextTick` always runs before `Promise.then`.

**Which runs first, `setTimeout(fn, 0)` or `setImmediate(fn)`?** Called from the main module, the order is **non-deterministic**: it depends on whether the timer is already due when the loop starts. Called inside an I/O callback, `setImmediate` **always** runs first, because the check phase comes right after poll, while timers must wait for the next iteration.
:::

```mermaid
flowchart TD
    T["timers: setTimeout, setInterval"] --> P["pending callbacks"]
    P --> I["idle, prepare (internal)"]
    I --> PO["poll: run I/O callbacks, wait for I/O"]
    PO --> C["check: setImmediate"]
    C --> CL["close callbacks"]
    CL --> T
    N["After EVERY callback: drain process.nextTick queue, then Promise microtasks"]
```

```js
const fs = require('node:fs')

fs.readFile(__filename, () => {
  setTimeout(() => console.log('timeout'), 0)
  setImmediate(() => console.log('immediate'))
  process.nextTick(() => console.log('nextTick'))
  Promise.resolve().then(() => console.log('promise'))
})
// Inside an I/O callback the order is always:
// nextTick, promise, immediate, timeout
```

:::vi
## 11. Lỗi hay gặp

- **Nghĩ `setTimeout(fn, 1000)` chạy đúng sau 1 giây.** Đó chỉ là thời gian tối thiểu. Luồng chính bận thì callback chạy trễ.
- **Nghĩ `async` làm code chạy song song.** `async/await` chỉ giúp *chờ* mà không chặn. Code tính toán nặng trong hàm `async` vẫn chặn luồng chính y như hàm thường.
- **Nhường luồng bằng microtask.** `await Promise.resolve()` không cho trình duyệt render. Phải nhường bằng task hoặc dùng Web Worker.
- **Quên executor của `new Promise` chạy đồng bộ.** Code nặng đặt trong executor vẫn chặn ngay lập tức.
- **Đo thời gian bằng `setTimeout`.** Dùng `performance.now()` để đo, và `requestAnimationFrame` cho animation.
- **Vòng lặp Promise tự gọi lại vô hạn** (ví dụ polling bằng `.then` đệ quy mà không có `setTimeout` xen giữa): treo trang vì microtask không bao giờ hết.
:::
:::en
## 11. Common mistakes

- **Thinking `setTimeout(fn, 1000)` runs exactly after 1 second.** It's only a minimum. If the main thread is busy, the callback runs late.
- **Thinking `async` makes code run in parallel.** `async/await` only lets you *wait* without blocking. Heavy computation inside an `async` function still blocks the main thread like any other function.
- **Yielding with a microtask.** `await Promise.resolve()` doesn't let the browser render. Yield with a task or use a Web Worker.
- **Forgetting the `new Promise` executor runs synchronously.** Heavy code inside the executor blocks immediately.
- **Measuring time with `setTimeout`.** Use `performance.now()` to measure and `requestAnimationFrame` for animation.
- **A Promise loop that reschedules itself forever** (e.g. polling via recursive `.then` without a `setTimeout` in between): hangs the page because microtasks never run out.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. JavaScript là đơn luồng, vậy sao nó xử lý bất đồng bộ được? / JS is single-threaded, so how does it do async?</summary>

:::vi
Luồng JS chỉ chạy code. Việc chờ, như timer hay network, do môi trường chủ làm song song: Web APIs trong trình duyệt, hoặc libuv trong Node. Khi xong, callback được xếp vào hàng đợi. Event loop đưa callback lên call stack mỗi khi stack rỗng, theo quy tắc: một task, rồi xả hết microtask, rồi có thể render. Nói gọn: JS đơn luồng, nhưng môi trường chạy JS thì không.
:::
:::en
The JS thread only runs code. The waiting, like timers or networking, is done in parallel by the host: Web APIs in the browser, or libuv in Node. When done, the callback is queued. The event loop pushes callbacks onto the call stack whenever it's empty, following the rule: one task, then drain all microtasks, then maybe render. In short: JS is single-threaded, but its runtime isn't.
:::

</details>

<details>
<summary>Q2. Microtask và macrotask khác nhau thế nào? / Microtask vs macrotask?</summary>

:::vi
Macrotask (task) gồm `setTimeout`, `setInterval`, sự kiện DOM, `postMessage`, I/O. Mỗi vòng event loop chạy một task. Microtask gồm callback của Promise, phần sau `await`, `queueMicrotask`, `MutationObserver`. Chúng được chạy hết sạch sau mỗi task, và sau mỗi callback khi stack rỗng, luôn trước khi render. Vì vậy microtask luôn được ưu tiên, và một vòng microtask vô hạn có thể làm treo trang.
:::
:::en
Macrotasks (tasks) include `setTimeout`, `setInterval`, DOM events, `postMessage`, I/O. One task runs per event loop iteration. Microtasks include Promise callbacks, the code after `await`, `queueMicrotask`, `MutationObserver`. They're drained completely after each task, and after each callback once the stack is empty, always before rendering. So microtasks always take priority, and an infinite microtask loop can hang the page.
:::

</details>

<details>
<summary>Q3. Đoán output / Predict the output</summary>

```js
setTimeout(() => console.log(1))
new Promise((resolve) => {
  console.log(2)
  resolve()
}).then(() => console.log(3))
console.log(4)
```

:::vi
Đáp án: `2 4 3 1`. Executor của `new Promise` chạy đồng bộ nên `2` in ngay. Tiếp theo `4` là code đồng bộ. Script xong thì xả microtask: `3`. Cuối cùng vòng sau lấy task timer: `1`.
:::
:::en
Answer: `2 4 3 1`. The `new Promise` executor runs synchronously, so `2` prints immediately. Then `4` is synchronous. When the script finishes, microtasks drain: `3`. Finally the next iteration takes the timer task: `1`.
:::

</details>

<details>
<summary>Q4. Vì sao vòng lặp Promise vô hạn làm treo trang, còn setTimeout vô hạn thì không? / Why does an infinite Promise loop hang the page but an infinite setTimeout loop doesn't?</summary>

:::vi
Microtask queue phải rỗng trước khi trình duyệt render. Promise tự sinh liên tục khiến hàng không bao giờ rỗng, nên trình duyệt không bao giờ tới bước vẽ hay xử lý input. `setTimeout` là task: mỗi vòng chỉ chạy một cái, giữa các vòng trình duyệt vẫn render và nhận click.
:::
:::en
The microtask queue must be empty before the browser renders. A Promise that keeps scheduling itself means the queue never empties, so the browser never reaches the paint step or handles input. `setTimeout` is a task: one per iteration, so the browser still renders and receives clicks in between.
:::

</details>

<details>
<summary>Q5. Làm sao xử lý 1 triệu phần tử mà không đơ giao diện? / How do you process a million items without freezing the UI?</summary>

:::vi
Có ba hướng. Một là chia nhỏ thành từng lô và nhường luồng giữa các lô bằng một **task** (`setTimeout`, `MessageChannel`, `scheduler.yield()`), để trình duyệt có cơ hội render và xử lý input. Lưu ý không nhường bằng microtask. Hai là chuyển phần tính toán sang **Web Worker**, chạy trên luồng riêng và gửi kết quả về bằng `postMessage`. Ba là giảm khối lượng việc: ví dụ chỉ render phần đang hiển thị (virtualization). Tôi sẽ đo bằng tab Performance để thấy long task trước và sau khi sửa.
:::
:::en
Three approaches. First, split the work into chunks and yield between them with a **task** (`setTimeout`, `MessageChannel`, `scheduler.yield()`) so the browser can render and handle input. Don't yield with a microtask. Second, move the computation to a **Web Worker**, which runs on its own thread and sends results back via `postMessage`. Third, reduce the work: e.g. only render what's visible (virtualization). I'd measure with the Performance panel to see long tasks before and after the fix.
:::

</details>

<details>
<summary>Q6. Trong Node.js, process.nextTick, Promise và setImmediate chạy theo thứ tự nào? / In Node.js, what order do process.nextTick, Promise and setImmediate run in?</summary>

:::vi
Sau mỗi callback, Node xả hàng `process.nextTick` trước, rồi đến Promise microtask. `setImmediate` thuộc phase check của vòng lặp, nên chạy sau cả hai. So với `setTimeout(fn, 0)`: ở module chính thì thứ tự không xác định; bên trong callback I/O thì `setImmediate` luôn chạy trước, vì phase check đến ngay sau phase poll.
:::
:::en
After each callback, Node drains the `process.nextTick` queue first, then Promise microtasks. `setImmediate` belongs to the loop's check phase, so it runs after both. Compared with `setTimeout(fn, 0)`: from the main module the order is non-deterministic; inside an I/O callback `setImmediate` always runs first, because the check phase comes right after the poll phase.
:::

</details>

:::vi
## 13. Tóm tắt

- JS chạy trên một luồng với đảm bảo run-to-completion. Việc chờ do môi trường chủ (trình duyệt, Node) làm ở chỗ khác.
- Event loop thuộc môi trường chủ, không thuộc engine. Trình duyệt theo chuẩn HTML, Node theo libuv.
- Mỗi vòng ở trình duyệt: **1 task → xả sạch microtask → (nếu đến lúc) rAF, style, layout, paint**.
- Promise, `await`, `queueMicrotask` là microtask. Executor của `new Promise` và phần trước `await` đầu tiên chạy đồng bộ.
- Render chỉ xảy ra giữa các task. Animation dùng `requestAnimationFrame`. Việc nặng thì chia nhỏ và nhường bằng task, hoặc dùng Web Worker.
- Node: các phase timers → poll → check; `process.nextTick` chạy trước Promise.
:::
:::en
## 13. Summary

- JS runs on one thread with a run-to-completion guarantee. The host (browser, Node) does the waiting elsewhere.
- The event loop belongs to the host, not the engine. Browsers follow the HTML standard; Node uses libuv.
- Each browser iteration: **1 task → drain all microtasks → (when due) rAF, style, layout, paint**.
- Promises, `await` and `queueMicrotask` are microtasks. The `new Promise` executor and the code before the first `await` run synchronously.
- Rendering only happens between tasks. Use `requestAnimationFrame` for animation. Split heavy work and yield with a task, or use a Web Worker.
- Node: phases timers → poll → check; `process.nextTick` runs before Promises.
:::
