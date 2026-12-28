---
title_vi: "Web API nâng cao: Web Worker, Service Worker, PWA, Observer"
title_en: "Advanced Web APIs: Web Workers, Service Workers, PWA, Observers"
summary_vi: Những API giúp ứng dụng web làm được nhiều hơn mà không làm đơ giao diện. Bài này đi vào cơ chế bên dưới - Web Worker và structured clone/transfer, Service Worker như một proxy mạng với vòng đời install/waiting/activate, PWA, và chính xác các Observer (Intersection, Resize, Mutation) chạy ở đâu trong một vòng event loop.
summary_en: APIs that let web apps do more without freezing the UI. This article goes into the mechanisms underneath - Web Workers and structured clone/transfer, Service Workers as a network proxy with the install/waiting/activate lifecycle, PWAs, and exactly where the Observers (Intersection, Resize, Mutation) run within an event loop iteration.
tags: browser, web-worker, service-worker, pwa, performance, interview
---

:::vi
## 1. Vấn đề: một main thread phải gánh mọi thứ

Như đã biết ở bài [Event loop](#/frontend/junior/event-loop), JS trên trang chạy trên **main thread**, cũng chính là luồng xử lý input, tính style, layout và paint. Một vòng lặp tính toán 300ms nghĩa là 300ms người dùng click không có phản hồi, animation đứng hình và INP (Interaction to Next Paint) tăng vọt. `async/await` không cứu được tình huống này: nó chỉ giúp *chờ* mà không chặn, còn bản thân phép tính vẫn chạy trên đúng luồng đó.

Ngoài chuyện hiệu năng, trang web truyền thống còn thiếu vài khả năng mà app native có sẵn: chạy khi mất mạng, nhận push notification, được cài lên màn hình chính. Và có những việc rất phổ biến nhưng hay bị làm sai: lazy-load ảnh khi cuộn tới, phản ứng khi một phần tử đổi kích thước, theo dõi khi DOM bị code bên thứ ba sửa.

Bài này đi qua các API giải quyết từng vấn đề trên. Ở cấp middle, người phỏng vấn không chỉ hỏi "API này dùng để làm gì" mà hỏi **nó chạy thế nào bên dưới**: dữ liệu được chuyển giữa các luồng ra sao, vì sao Service Worker mới lại "không chịu" kích hoạt, và callback của Observer được gọi vào thời điểm nào trong một khung hình.
:::
:::en
## 1. The problem: one main thread carries everything

As covered in [Event loop](#/frontend/junior/event-loop), page JS runs on the **main thread**, which is also the thread that handles input, computes style, layout and paints. A 300ms computation loop means 300ms where clicks get no response, animations freeze and INP (Interaction to Next Paint) shoots up. `async/await` doesn't help here: it only lets you *wait* without blocking, while the computation itself still runs on that same thread.

Beyond performance, traditional web pages lack a few things native apps take for granted: working offline, receiving push notifications, being installed on the home screen. And some very common tasks are often done badly: lazy-loading images as they scroll into view, reacting to an element changing size, noticing when third-party code edits the DOM.

This article covers the APIs that solve each of these. At mid level, interviewers don't just ask "what is this API for", they ask **how it works underneath**: how data moves between threads, why a new Service Worker "refuses" to activate, and exactly when in a frame an Observer callback is called.
:::

:::vi
## 2. Web Worker: chuyện gì xảy ra khi gọi `new Worker()`

**Web Worker** chạy một file JS trên một luồng nền riêng. Điều quan trọng cần hiểu: worker không phải "một hàm chạy song song" mà là **một môi trường JS hoàn chỉnh thứ hai**. Khi bạn gọi `new Worker(url)`, trình duyệt làm lần lượt:

1. Tạo một **luồng hệ điều hành** mới (hoặc lấy từ pool, tùy trình duyệt).
2. Trên luồng đó, tạo một **realm** mới: global object riêng (`self`, kiểu `DedicatedWorkerGlobalScope`), heap riêng, call stack riêng và **event loop riêng**. Không có `window`, không có `document`.
3. Tải file script theo URL (cùng origin), parse và chạy nó từ đầu như một script bình thường.
4. Thiết lập một **kênh message** hai chiều giữa main thread và worker. Đây là con đường giao tiếp duy nhất (ngoài shared memory, nói ở dưới).

Vì heap tách rời, hai bên **không thể trỏ tới cùng một object**. Đây là thiết kế có chủ đích: không có shared state thì không có race condition, không cần lock, và đảm bảo run-to-completion của main thread vẫn nguyên vẹn. Cái giá là mọi dữ liệu muốn qua bên kia phải được **sao chép** hoặc **chuyển quyền sở hữu**.

Vì sao worker không được truy cập DOM? Vì DOM của trình duyệt không được thiết kế thread-safe. Nếu worker sửa DOM trong lúc main thread đang tính layout, trình duyệt sẽ phải khóa toàn bộ cây DOM. Thay vào đó, worker tính toán rồi gửi kết quả về để main thread cập nhật giao diện. Nếu thật sự cần vẽ từ worker, `OffscreenCanvas` cho phép chuyển quyền điều khiển một canvas sang worker.

Worker vẫn có rất nhiều API: `fetch`, `IndexedDB`, timer, `WebSocket`, `crypto`, `importScripts` (worker cổ điển) hoặc `import` (module worker).
:::
:::en
## 2. Web Workers: what happens when you call `new Worker()`

A **Web Worker** runs a JS file on its own background thread. The key thing to understand: a worker isn't "a function running in parallel", it's **a complete second JS environment**. When you call `new Worker(url)`, the browser does the following:

1. Creates a new **OS thread** (or takes one from a pool, depending on the browser).
2. On that thread, creates a new **realm**: its own global object (`self`, a `DedicatedWorkerGlobalScope`), its own heap, its own call stack and **its own event loop**. No `window`, no `document`.
3. Fetches the script at that URL (same origin), parses it and runs it from the top like a normal script.
4. Sets up a two-way **message channel** between the main thread and the worker. That's the only way to communicate (apart from shared memory, covered below).

Because the heaps are separate, the two sides **can never point to the same object**. This is deliberate: no shared state means no race conditions, no locks, and the main thread's run-to-completion guarantee stays intact. The price is that any data crossing over has to be **copied** or have its **ownership transferred**.

Why can't workers touch the DOM? Because the browser's DOM isn't designed to be thread-safe. If a worker edited the DOM while the main thread was computing layout, the browser would need to lock the whole tree. Instead, the worker computes and sends results back for the main thread to apply. If you really need to draw from a worker, `OffscreenCanvas` lets you hand control of a canvas to it.

Workers still have plenty of APIs: `fetch`, `IndexedDB`, timers, `WebSocket`, `crypto`, `importScripts` (classic workers) or `import` (module workers).
:::

:::vi
## 3. postMessage bên dưới: structured clone, transfer và shared memory

Khi gọi `worker.postMessage(data)`, dữ liệu đi qua thuật toán **structured clone**. Cụ thể:

1. **Serialize (đồng bộ, trên luồng gửi):** trình duyệt duyệt đệ quy toàn bộ đồ thị object của `data` và ghi nó thành một dạng trung gian độc lập với heap. Thuật toán nhớ các object đã gặp, nên **tham chiếu vòng** và object được tham chiếu nhiều lần vẫn được giữ đúng cấu trúc. Nếu gặp thứ không clone được (function, DOM node, symbol), nó ném `DataCloneError` ngay lúc gọi `postMessage`.
2. **Xếp hàng:** dữ liệu đã serialize được gắn vào một task `message` và xếp vào task queue của worker. `postMessage` return ngay.
3. **Deserialize (trên luồng nhận):** khi event loop của worker lấy task đó ra, nó dựng lại một bản sao hoàn toàn mới trong heap của worker rồi gọi `onmessage`.

Hệ quả thực tế: **bước 1 tốn thời gian tỉ lệ với kích thước dữ liệu và chạy trên luồng gửi**. Gửi một mảng object khổng lồ từ main thread nghĩa là main thread phải tự serialize nó, có thể chính là một long task. Ngoài ra prototype không được giữ: một instance của class `User` sang bên kia chỉ còn là object thường, mất method. Các kiểu được hỗ trợ gồm object, array, `Map`, `Set`, `Date`, `RegExp`, `Blob`, `File`, `ArrayBuffer`, typed array, `Error` (ở trình duyệt hiện đại) và vài kiểu khác.

**Transfer** tránh việc sao chép cho các object kiểu bộ nhớ thô: `worker.postMessage(buffer, [buffer])`. Thay vì copy từng byte, trình duyệt chuyển **vùng nhớ bên dưới** sang worker và **detach** `ArrayBuffer` ở phía gửi: `byteLength` của nó trở thành 0 và mọi truy cập đều thất bại. Chi phí gần như không đổi bất kể buffer lớn cỡ nào. Ngoài `ArrayBuffer`, các đối tượng như `MessagePort`, `ImageBitmap`, `OffscreenCanvas` cũng transfer được.

| Thời điểm / Moment | `buffer.byteLength` ở main | Worker nhận được / Worker has |
|---|---|---|
| Trước `postMessage` / Before | 8 000 000 | chưa có / nothing |
| `postMessage(buffer)` (clone) | 8 000 000 (vẫn dùng được / still usable) | bản sao 8 MB, mất thời gian copy / an 8 MB copy, costs copy time |
| `postMessage(buffer, [buffer])` (transfer) | 0 (detached) | chính vùng nhớ đó, gần như tức thì / the same memory, near instant |

**SharedArrayBuffer** đi xa hơn: cả hai luồng cùng nhìn thấy **một vùng nhớ**, không copy, không transfer. Lúc này race condition quay lại, nên phải dùng `Atomics` (`Atomics.add`, `Atomics.wait`, `Atomics.notify`) để đọc ghi an toàn. Vì shared memory cho phép tạo bộ đếm thời gian độ phân giải rất cao, thứ có thể bị lợi dụng cho các tấn công kiểu Spectre, trình duyệt chỉ bật `SharedArrayBuffer` khi trang ở trạng thái **cross-origin isolated** (gửi header `Cross-Origin-Opener-Policy: same-origin` và `Cross-Origin-Embedder-Policy: require-corp`). Bạn có thể kiểm tra bằng `self.crossOriginIsolated`.

Sơ đồ dưới đây so sánh đường đi của dữ liệu khi clone và khi transfer.
:::
:::en
## 3. postMessage underneath: structured clone, transfer and shared memory

When you call `worker.postMessage(data)`, the data goes through the **structured clone** algorithm. Concretely:

1. **Serialize (synchronously, on the sending thread):** the browser walks the whole object graph of `data` recursively and writes it into an intermediate, heap-independent form. The algorithm remembers objects it has seen, so **circular references** and objects referenced multiple times keep their structure. If it hits something it can't clone (a function, a DOM node, a symbol), it throws `DataCloneError` right at the `postMessage` call.
2. **Queue:** the serialized data is attached to a `message` task queued on the worker's task queue. `postMessage` returns immediately.
3. **Deserialize (on the receiving thread):** when the worker's event loop picks up that task, it rebuilds a brand-new copy in the worker's heap and calls `onmessage`.

The practical consequence: **step 1 costs time proportional to the data size, and it runs on the sending thread**. Posting a huge array of objects from the main thread means the main thread serializes it itself, which may be a long task on its own. Prototypes aren't preserved either: an instance of a `User` class arrives as a plain object without its methods. Supported types include objects, arrays, `Map`, `Set`, `Date`, `RegExp`, `Blob`, `File`, `ArrayBuffer`, typed arrays, `Error` (in modern browsers) and a few others.

**Transfer** avoids copying for raw-memory objects: `worker.postMessage(buffer, [buffer])`. Instead of copying every byte, the browser hands the **underlying memory** to the worker and **detaches** the `ArrayBuffer` on the sending side: its `byteLength` becomes 0 and any access fails. The cost is roughly constant no matter how large the buffer is. Besides `ArrayBuffer`, objects like `MessagePort`, `ImageBitmap` and `OffscreenCanvas` are transferable.

**SharedArrayBuffer** goes further: both threads see **one region of memory**, with no copy and no transfer. Race conditions come back, so you use `Atomics` (`Atomics.add`, `Atomics.wait`, `Atomics.notify`) to read and write safely. Because shared memory makes it possible to build very high-resolution timers, which can be abused for Spectre-style attacks, browsers only enable `SharedArrayBuffer` when the page is **cross-origin isolated** (served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`). You can check with `self.crossOriginIsolated`.

The diagram below compares the data path for cloning and for transferring.
:::

```mermaid
sequenceDiagram
    participant M as Main thread
    participant Q as Worker task queue
    participant W as Worker thread
    M->>M: postMessage(rows) serializes the whole graph
    M->>Q: queue message task with serialized copy
    Q->>W: worker event loop runs the task
    W->>W: deserialize into a new object in the worker heap
    W->>W: onmessage parses rows
    Note over M,W: transfer path below, no byte copy
    M->>Q: postMessage(buffer, [buffer]) moves the memory
    M->>M: buffer is detached, byteLength is 0
    Q->>W: worker receives the same memory block
    W-->>M: postMessage(result) back to main
```

:::vi
## 4. Ví dụ: parse CSV trong worker và dòng thời gian của main thread

Đoạn code dưới đây chuyển việc parse sang worker. Hãy theo dõi main thread làm gì theo thời gian:

| Thời điểm / Time | Main thread | Worker |
|---|---|---|
| t=0 | Người dùng chọn file, gọi `postMessage(file)`. `File` chỉ là handle trỏ tới dữ liệu trên đĩa, clone rất rẻ | rảnh / idle |
| t≈1ms | Rảnh: xử lý input, vẽ spinner | Nhận task, bắt đầu đọc file |
| t=1–800ms | Vẫn rảnh: cuộn, click đều mượt | Đọc và parse, chiếm 100% một nhân CPU |
| t≈800ms | Nhận task `message`, cập nhật state, render 20 dòng xem trước | Gửi `{ count, preview }`: chỉ một object nhỏ nên clone nhanh |

Lưu ý dòng cuối: worker chỉ gửi về **bản tóm tắt**, không gửi cả triệu dòng. Nếu gửi cả triệu dòng, main thread sẽ phải deserialize chúng, và long task quay trở lại ở bước nhận. Đây là lỗi thiết kế hay gặp nhất khi dùng worker.

Khi nào **không** nên dùng worker: việc nhỏ chỉ vài ms. Chi phí tạo worker (tạo luồng, realm, tải và parse script) cộng với chi phí clone dữ liệu có thể lớn hơn phần tiết kiệm được. Worker đáng dùng khi việc tốn hàng chục, hàng trăm ms trở lên, hoặc khi cần chạy liên tục (ví dụ xử lý dữ liệu realtime). Nếu tạo worker thường xuyên, hãy giữ một worker sống lâu (hoặc một pool nhỏ) thay vì tạo mới mỗi lần, và gọi `worker.terminate()` khi không còn cần.

Có ba loại worker: **Dedicated Worker** (thuộc về một trang), **Shared Worker** (dùng chung giữa các tab cùng origin, hỗ trợ không đồng đều giữa trình duyệt) và **Service Worker** với vai trò rất khác ở phần sau.
:::
:::en
## 4. Example: parsing CSV in a worker, and the main thread's timeline

The code below moves parsing into a worker. Follow what the main thread does over time:

| Time | Main thread | Worker |
|---|---|---|
| t=0 | User picks a file, calls `postMessage(file)`. A `File` is just a handle to data on disk, so cloning it is cheap | idle |
| t≈1ms | Free: handles input, draws a spinner | Receives the task, starts reading the file |
| t=1–800ms | Still free: scrolling and clicks stay smooth | Reads and parses, using 100% of one CPU core |
| t≈800ms | Receives the `message` task, updates state, renders a 20-row preview | Posts `{ count, preview }`: one small object, so cloning is quick |

Note the last row: the worker sends back a **summary**, not a million rows. If it sent a million rows, the main thread would have to deserialize them and the long task would come back at the receiving step. This is the most common design mistake with workers.

When **not** to use a worker: tiny jobs of a few ms. The cost of creating a worker (thread, realm, fetching and parsing the script) plus cloning data can exceed what you save. Workers pay off for work taking tens or hundreds of ms or more, or work that runs continuously (e.g. processing real-time data). If you need workers often, keep one long-lived worker (or a small pool) instead of creating one each time, and call `worker.terminate()` when it's no longer needed.

There are three kinds of workers: **Dedicated Workers** (owned by one page), **Shared Workers** (shared across same-origin tabs, with uneven browser support) and **Service Workers**, which play a very different role, covered next.
:::

```js
// main.js — Vite/webpack understand this `new URL(..., import.meta.url)` pattern
const worker = new Worker(new URL('./csv.worker.js', import.meta.url), { type: 'module' })

export function parseCsvInWorker(file) {
  return new Promise((resolve, reject) => {
    worker.onmessage = (e) => resolve(e.data)
    worker.onerror = reject
    worker.postMessage(file) // File objects can be structured-cloned cheaply
  })
}

// csv.worker.js — no DOM here
self.onmessage = async (e) => {
  const text = await e.data.text()
  const rows = text.split('\n').map((line) => line.split(','))
  // Send back a small summary, not millions of rows
  self.postMessage({ count: rows.length, preview: rows.slice(0, 20) })
}

// Transferring a large buffer instead of copying it:
// worker.postMessage(buffer, [buffer])  // `buffer` is now detached on this side
// buffer.byteLength === 0
```

:::vi
## 5. Service Worker: một proxy mạng nằm giữa trang và internet

**Service Worker (SW)** là một loại worker đặc biệt đóng vai trò **proxy mạng có thể lập trình** cho mọi trang thuộc **scope** của nó. Nó không gắn với một trang cụ thể nào: nó được đăng ký cho một origin và một đường dẫn, và trình duyệt **khởi động nó khi có sự kiện** (một request, một push message) rồi **dừng nó** khi rảnh một lúc.

Hãy xem chuyện gì xảy ra khi một trang đã được SW kiểm soát gửi request `GET /assets/app.3f9a.js`:

1. Trình duyệt thấy trang này có **controller** (một SW đang active), nên không gửi request thẳng ra mạng.
2. Nếu SW đang ngủ, trình duyệt khởi động nó: tạo luồng, chạy lại toàn bộ `sw.js` từ đầu. Vì vậy **mọi biến global trong SW có thể bị reset bất cứ lúc nào**; state cần lưu phải nằm trong Cache Storage hoặc IndexedDB.
3. Trình duyệt dispatch sự kiện `fetch` vào SW, kèm object `Request`.
4. Code của bạn quyết định. Nếu gọi `event.respondWith(promise)`, response trong promise đó sẽ được trả cho trang. Nếu không gọi, request đi tiếp như thể không có SW.
5. Nếu code gọi `caches.match(request)`, nó tra **Cache Storage**: một kho key-value (Request → Response) do bạn tự quản lý hoàn toàn, không tự hết hạn theo header.
6. Nếu code gọi `fetch(request)` bên trong SW, request này mới đi xuống **HTTP cache** của trình duyệt, rồi tới mạng.

Bước 5 và 6 giải thích một điểm hay bị hỏi: **SW nằm phía trước HTTP cache**. Một SW cache-first có thể trả nội dung cũ bất kể header `Cache-Control` nói gì, vì nó trả lời trước khi HTTP cache được hỏi tới (xem thêm [HTTP cache và CDN](#/frontend/middle/http-caching-frontend)).

Những ràng buộc khác:
- **Chỉ chạy trên HTTPS** (trừ `localhost` khi phát triển), vì một proxy chặn được mọi request là thứ quá nguy hiểm nếu bị chèn qua mạng không mã hóa.
- **Scope mặc định** là thư mục chứa file SW. `/sw.js` kiểm soát cả site; `/js/sw.js` chỉ kiểm soát các URL bắt đầu bằng `/js/`. Muốn mở rộng scope lên trên thư mục chứa file phải có header `Service-Worker-Allowed`.
- Không có DOM; giao tiếp với các trang qua `postMessage` và `clients.matchAll()`.

Sơ đồ dưới đây thể hiện đường đi của request khi có SW.
:::
:::en
## 5. Service Workers: a network proxy between the page and the internet

A **Service Worker (SW)** is a special worker acting as a **programmable network proxy** for every page within its **scope**. It isn't tied to any particular page: it's registered for an origin and a path, and the browser **starts it when there's an event** (a request, a push message) and **stops it** after it has been idle for a while.

Here's what happens when a page controlled by a SW requests `GET /assets/app.3f9a.js`:

1. The browser sees the page has a **controller** (an active SW), so it doesn't send the request straight to the network.
2. If the SW is asleep, the browser starts it: creates a thread and runs the whole `sw.js` from the top again. That's why **any global variable in a SW can be reset at any moment**; state that must persist belongs in Cache Storage or IndexedDB.
3. The browser dispatches a `fetch` event to the SW with the `Request` object.
4. Your code decides. If it calls `event.respondWith(promise)`, the response from that promise goes back to the page. If it doesn't, the request continues as if there were no SW.
5. If your code calls `caches.match(request)`, it looks in **Cache Storage**: a key-value store (Request → Response) that you manage entirely yourself and that doesn't expire based on headers.
6. If your code calls `fetch(request)` inside the SW, only then does the request go down to the browser's **HTTP cache**, and then the network.

Steps 5 and 6 explain a common interview point: **the SW sits in front of the HTTP cache**. A cache-first SW can serve stale content no matter what `Cache-Control` says, because it answers before the HTTP cache is even consulted (see also [HTTP caching and CDNs](#/frontend/middle/http-caching-frontend)).

Other constraints:
- **HTTPS only** (except `localhost` in development), because a proxy that can intercept every request would be far too dangerous if injected over an unencrypted network.
- The **default scope** is the directory containing the SW file. `/sw.js` controls the whole site; `/js/sw.js` only controls URLs starting with `/js/`. Widening the scope above the file's directory requires the `Service-Worker-Allowed` header.
- No DOM; it talks to pages via `postMessage` and `clients.matchAll()`.

The diagram below shows a request's path when a SW is present.
:::

```mermaid
flowchart LR
    P["Page (controlled)"] -->|"GET request"| SW{"Service Worker fetch event"}
    SW -->|"respondWith cached"| CS[("Cache Storage")]
    SW -->|"fetch(request)"| HC[("HTTP cache")]
    SW -.->|"no respondWith"| HC
    HC -->|"miss or revalidate"| CDN["CDN / origin server"]
    CS -->|"Response"| P
    HC -->|"Response"| SW
    CDN -->|"Response"| HC
```

:::vi
## 6. Vòng đời Service Worker: vì sao bản mới phải "chờ"

Đây là phần người phỏng vấn thích hỏi nhất, vì nó gây ra lỗi "đã deploy mà người dùng vẫn thấy bản cũ". Một SW đi qua các trạng thái sau (sơ đồ ngay dưới):

1. **Register:** trang gọi `navigator.serviceWorker.register('/sw.js')`. Trình duyệt tải file và so sánh **từng byte** với bản đang cài. Nếu giống hệt, không có gì xảy ra. Nếu khác (hoặc chưa có), một phiên bản mới bắt đầu cài đặt.
2. **Installing:** sự kiện `install` chạy **một lần cho mỗi phiên bản**. Thường dùng để precache các file cốt lõi. `event.waitUntil(promise)` giữ SW ở trạng thái này cho tới khi promise xong; nếu promise reject, phiên bản này bị loại bỏ và bản cũ vẫn tiếp tục chạy.
3. **Installed / waiting:** nếu đang có một SW cũ kiểm soát ít nhất một tab, bản mới **đứng chờ**.
4. **Activating:** khi không còn tab nào do bản cũ kiểm soát, bản mới chạy sự kiện `activate`, thường dùng để xóa cache cũ.
5. **Activated:** bản mới bắt đầu nhận sự kiện `fetch`. Bản cũ chuyển sang **redundant** và bị bỏ đi.

**Vì sao phải chờ?** Hãy tưởng tượng tab đang chạy HTML và JS của bản v1. HTML này sẽ còn lazy-load các chunk của v1. Nếu SW v2 lập tức tiếp quản và đã xóa cache v1, request tới chunk v1 sẽ thất bại, hoặc trang nhận chunk v2 không tương thích. Quy tắc "chỉ một phiên bản kiểm soát các tab tại một thời điểm" đảm bảo một trang chạy từ đầu đến cuối với cùng một phiên bản SW.

Một điểm bất ngờ: **reload một tab thường không đủ** để kích hoạt bản mới. Khi reload, trang mới được yêu cầu trước khi trang cũ bị hủy hẳn, nên trong khoảnh khắc đó vẫn có một client dùng bản cũ, và trang mới lại được bản cũ kiểm soát. Phải đóng tất cả các tab (hoặc điều hướng tất cả ra khỏi scope).

**Khi nào trình duyệt kiểm tra bản mới?** Khi gọi `register()` với một script URL khác hoặc khi gọi `registration.update()`, khi điều hướng tới một trang trong scope, và khi có sự kiện chức năng (như push) mà lần kiểm tra trước đã quá lâu. Trình duyệt hiện đại mặc định bỏ qua HTTP cache khi kiểm tra chính file `sw.js`, nhưng vẫn nên phục vụ nó với `Cache-Control: no-cache` cho chắc.

Hai công cụ để rút ngắn vòng đời:
- `self.skipWaiting()` (trong SW): bỏ qua bước waiting, kích hoạt ngay. Rủi ro chính là kịch bản mismatch phiên bản ở trên.
- `clients.claim()` (trong `activate`): ngay lập tức kiểm soát các trang đang mở mà trước đó chưa có controller. Không có nó, trang được tải **trước** khi SW cài lần đầu sẽ không bị kiểm soát cho tới lần điều hướng sau.

Bảng dưới theo dõi một lần deploy v2 khi người dùng đang mở 2 tab:

| Bước / Step | Sự kiện / Event | Tab A, B được kiểm soát bởi / controlled by | SW v2 |
|---|---|---|---|
| 1 | Deploy v2, người dùng điều hướng trong tab A / user navigates in tab A | v1 | tải về, khác byte, `installing` / fetched, bytes differ |
| 2 | `install` của v2 precache xong / v2 finishes precaching | v1 | `installed`, **waiting** |
| 3 | Người dùng reload tab A / user reloads tab A | v1 (vẫn là v1 / still v1) | waiting |
| 4 | Đóng tab A, B vẫn mở / tab A closed, B open | B: v1 | waiting |
| 5 | Đóng tab B / tab B closed | không còn tab / none | `activating`, chạy `activate` |
| 6 | Mở lại trang / reopen the site | v2 | `activated` |

Mẫu an toàn được dùng phổ biến: khi phát hiện có SW đang waiting, hiển thị "Đã có bản cập nhật, tải lại?". Khi người dùng đồng ý, trang gửi message để SW gọi `skipWaiting()`, rồi reload trang khi nhận sự kiện `controllerchange`. Lúc này trang reload chủ động nên không có mã cũ nào còn chạy.
:::
:::en
## 6. The Service Worker lifecycle: why the new version has to "wait"

This is interviewers' favorite part, because it causes the "we deployed but users still see the old version" bug. A SW goes through these states (diagram right below):

1. **Register:** the page calls `navigator.serviceWorker.register('/sw.js')`. The browser fetches the file and compares it **byte by byte** with the installed one. If identical, nothing happens. If different (or there's none yet), a new version starts installing.
2. **Installing:** the `install` event runs **once per version**. It's typically used to precache core files. `event.waitUntil(promise)` keeps the SW in this state until the promise settles; if it rejects, this version is discarded and the old one keeps running.
3. **Installed / waiting:** if an old SW controls at least one tab, the new one **waits**.
4. **Activating:** once no tabs are controlled by the old version, the new one runs its `activate` event, usually to delete old caches.
5. **Activated:** the new version starts receiving `fetch` events. The old one becomes **redundant** and is discarded.

**Why wait?** Picture a tab running v1's HTML and JS. That HTML will still lazy-load v1 chunks. If SW v2 took over instantly and had already deleted the v1 cache, requests for v1 chunks would fail, or the page would get incompatible v2 chunks. The rule "only one version controls the tabs at a time" guarantees a page runs start to finish against the same SW version.

A surprising detail: **reloading a tab usually isn't enough** to activate the new version. On reload, the new page is requested before the old one is fully torn down, so at that moment there's still a client using the old version, and the new page gets controlled by the old version again. You have to close every tab (or navigate them all out of scope).

**When does the browser check for a new version?** When `register()` is called with a different script URL or `registration.update()` is called, on navigation to a page in scope, and on functional events (like push) if the last check was long enough ago. Modern browsers bypass the HTTP cache by default when checking `sw.js` itself, but serving it with `Cache-Control: no-cache` is still a good safeguard.

Two tools shorten the lifecycle:
- `self.skipWaiting()` (in the SW): skip waiting and activate immediately. The main risk is the version mismatch scenario above.
- `clients.claim()` (in `activate`): immediately take control of open pages that had no controller. Without it, a page loaded **before** the SW's first install isn't controlled until its next navigation.

The table below tracks a v2 deploy while the user has 2 tabs open:

| Step | Event | Tabs A, B controlled by | SW v2 |
|---|---|---|---|
| 1 | v2 deployed, user navigates in tab A | v1 | fetched, bytes differ, `installing` |
| 2 | v2's `install` finishes precaching | v1 | `installed`, **waiting** |
| 3 | User reloads tab A | v1 (still v1) | waiting |
| 4 | Tab A closed, B still open | B: v1 | waiting |
| 5 | Tab B closed | none | `activating`, runs `activate` |
| 6 | User reopens the site | v2 | `activated` |

A widely used safe pattern: when you detect a waiting SW, show "An update is available, reload?". When the user agrees, the page messages the SW to call `skipWaiting()`, then reloads on the `controllerchange` event. The reload is deliberate, so no old code is left running.
:::

```mermaid
stateDiagram-v2
    [*] --> Installing : register, new bytes
    Installing --> Redundant : install promise rejects
    Installing --> Waiting : install ok, old SW controls tabs
    Installing --> Activating : install ok, no old SW
    Waiting --> Activating : all old tabs closed or skipWaiting
    Activating --> Activated : activate event done
    Activated --> Redundant : replaced by newer version
    Redundant --> [*]
```

```js
// app.js — detect a waiting SW and let the user decide when to switch
const reg = await navigator.serviceWorker.register('/sw.js')

function promptUpdate(waiting) {
  if (confirm('A new version is available. Reload?')) {
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }
}

if (reg.waiting) promptUpdate(reg.waiting)
reg.addEventListener('updatefound', () => {
  const sw = reg.installing
  sw?.addEventListener('statechange', () => {
    // installed + an existing controller = a new version is waiting
    if (sw.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(sw)
  })
})

let reloading = false
navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (reloading) return
  reloading = true
  location.reload()
})

// sw.js
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})
```

:::vi
## 7. Chiến lược cache trong Service Worker

Vì Cache Storage hoàn toàn do bạn kiểm soát, bạn phải chọn chiến lược cho từng loại tài nguyên. Nguyên tắc chọn: tài nguyên có **tên file chứa hash** (`app.3f9a.js`) không bao giờ đổi nội dung, nên cache-first an toàn tuyệt đối. **HTML** thì ngược lại: nó là điểm vào trỏ tới các file hash mới, nên nếu cache-first cho HTML, người dùng sẽ kẹt mãi ở bản cũ. Vì vậy HTML gần như luôn dùng network-first, có fallback offline.

Trong đoạn `sw.js` bên dưới, chú ý `res.clone()`: body của một `Response` là một stream và **chỉ đọc được một lần**. Muốn vừa trả cho trang vừa lưu vào cache, phải clone trước. Và chú ý tên cache có version: `activate` xóa mọi cache không khớp với version hiện tại, nên dung lượng không phình mãi.

Trên thực tế nhiều team dùng **Workbox** (hoặc plugin PWA của bundler) để sinh SW: nó tự sinh danh sách precache có hash, xử lý các chiến lược và các trường hợp biên (response lỗi, request khác origin không đọc được body) mà code viết tay hay làm sai.
:::
:::en
## 7. Caching strategies in a Service Worker

Because Cache Storage is entirely under your control, you choose a strategy per resource type. The rule of thumb: resources with a **hash in the filename** (`app.3f9a.js`) never change content, so cache-first is completely safe. **HTML** is the opposite: it's the entry point that references the new hashed files, so cache-first HTML leaves users stuck on the old version forever. That's why HTML almost always uses network-first with an offline fallback.

In the `sw.js` below, note `res.clone()`: a `Response` body is a stream and **can only be read once**. To both return it to the page and store it in the cache, you clone first. Also note the versioned cache name: `activate` deletes every cache that doesn't match the current version, so storage doesn't grow forever.

In practice many teams use **Workbox** (or a bundler's PWA plugin) to generate the SW: it generates a hashed precache list, implements the strategies and handles edge cases (error responses, cross-origin requests whose body you can't read) that hand-written code tends to get wrong.
:::

| Chiến lược / Strategy | Cách làm / How | Hợp với / Good for |
|---|---|---|
| Cache first | Có cache thì trả, không thì đi mạng / Serve cache if present, else network | Asset có hash, font / Hashed assets, fonts |
| Network first | Đi mạng, lỗi thì trả cache / Network, fall back to cache | HTML, dữ liệu cần mới / HTML, data that should be fresh |
| Stale-while-revalidate | Trả cache ngay, cập nhật cache ngầm / Serve cache, refresh in background | Avatar, dữ liệu chịu được hơi cũ / Avatars, data that tolerates staleness |
| Network only / Cache only | Chỉ một nguồn / One source only | API thanh toán; app shell đã precache / Payment APIs; a precached shell |

```js
// sw.js — precache the app shell, then cache-first for assets, network-first for pages
const VERSION = 'v3'
const PRECACHE = ['/', '/offline.html', '/assets/app.css']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)))
})

self.addEventListener('activate', (event) => {
  // Delete caches from previous versions, then control already-open pages
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  if (request.mode === 'navigate') {
    // Pages: network first so users get fresh HTML, fall back offline
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')))
    return
  }

  if (new URL(request.url).pathname.startsWith('/assets/')) {
    // Hashed assets: cache first
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone() // a body can only be read once
              caches.open(VERSION).then((c) => c.put(request, copy))
            }
            return res
          }),
      ),
    )
  }
})
```

:::vi
## 8. PWA: ứng dụng web cài được

**PWA (Progressive Web App)** không phải một API mà là một tập kỹ thuật giúp web app hoạt động gần giống app native:

- **HTTPS**.
- **Web App Manifest** (`manifest.webmanifest`, liên kết bằng `<link rel="manifest">`): tên, icon, màu chủ đạo, `start_url`, `display: "standalone"` (mở không có thanh địa chỉ).
- **Service Worker**: cho phép chạy offline và tải nhanh.

Khi đủ điều kiện, trình duyệt cho phép người dùng "cài" app. Cơ chế bên dưới khá đơn giản: hệ điều hành tạo một shortcut mở `start_url` trong một cửa sổ trình duyệt không có giao diện trình duyệt, dùng icon và màu trong manifest cho màn hình khởi động. App vẫn chạy trên engine của trình duyệt, cùng storage và cùng SW với site.

Điều kiện và trải nghiệm cài đặt **khác nhau giữa trình duyệt và hệ điều hành**: Chromium có thể hiện lời nhắc cài đặt (sự kiện `beforeinstallprompt` chỉ có ở Chromium), còn trên iOS Safari người dùng cài qua menu Chia sẻ, và web push trên iOS chỉ hoạt động với app đã thêm vào màn hình chính (từ iOS 16.4).

PWA hợp với công cụ nội bộ, thương mại điện tử, trang tin tức cần tải nhanh và chịu được mạng chập chờn. Nếu cần API phần cứng hoặc hệ điều hành sâu mà web chưa có, native hoặc React Native vẫn là lựa chọn tốt hơn.
:::
:::en
## 8. PWA: installable web apps

A **PWA (Progressive Web App)** isn't a single API but a set of techniques that make a web app behave close to a native one:

- **HTTPS**.
- A **Web App Manifest** (`manifest.webmanifest`, linked with `<link rel="manifest">`): name, icons, theme color, `start_url`, `display: "standalone"` (opens without the address bar).
- A **Service Worker**: offline support and fast loading.

When the criteria are met, the browser lets users "install" the app. The mechanism underneath is simple: the OS creates a shortcut that opens `start_url` in a browser window without browser chrome, using the manifest's icons and colors for the splash screen. The app still runs on the browser engine, sharing storage and the SW with the site.

Criteria and install UX **differ across browsers and operating systems**: Chromium can show an install prompt (the `beforeinstallprompt` event is Chromium-only), while on iOS Safari users install via the Share menu, and web push on iOS only works for apps added to the home screen (since iOS 16.4).

PWAs fit internal tools, e-commerce and news sites that need fast loads and resilience on flaky networks. If you need deep hardware or OS APIs the web doesn't offer, native or React Native is still the better choice.
:::

```json
{
  "name": "Shop Online",
  "short_name": "Shop",
  "start_url": "/",
  "display": "standalone",
  "theme_color": "#0f172a",
  "background_color": "#ffffff",
  "icons": [
    { "src": "/icons/192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

:::vi
## 9. Observer: callback được gọi lúc nào trong một khung hình

Trước đây, muốn biết một phần tử đã cuộn vào màn hình, người ta nghe `scroll` rồi gọi `getBoundingClientRect()` liên tục. Cách này có hai vấn đề. Một: handler chạy trên main thread hàng chục lần mỗi giây khi cuộn. Hai: nếu trước đó code vừa đổi DOM, `getBoundingClientRect()` buộc trình duyệt **tính layout đồng bộ ngay lập tức** (forced synchronous layout, xem [Trình duyệt render trang](#/frontend/middle/browser-rendering)). Observer giải quyết bằng cách đảo ngược quan hệ: **trình duyệt tự tính, vào thời điểm nó vốn đã có số liệu layout**, và chỉ gọi bạn khi có thay đổi đáng quan tâm.

Để hiểu "thời điểm" đó, quay lại bước "cập nhật hiển thị" của event loop. Theo chuẩn HTML, trong bước này, sau các callback `requestAnimationFrame` và sau khi tính style/layout, trình duyệt lần lượt:

1. **Xử lý ResizeObserver:** thu thập các phần tử đang được quan sát mà kích thước đã đổi, gọi callback **ngay trong bước render, trước paint**. Nếu callback lại làm đổi layout, trình duyệt tính layout lại và lặp, nhưng mỗi vòng chỉ xử lý các phần tử nằm **sâu hơn** trong cây DOM so với vòng trước. Các thay đổi không được xử lý sẽ bị hoãn sang khung sau và trình duyệt báo lỗi "ResizeObserver loop completed with undelivered notifications". Quy tắc độ sâu này đảm bảo vòng lặp luôn kết thúc, không treo trang.
2. **Cập nhật IntersectionObserver:** với mỗi observer, tính tỉ lệ giao nhau của từng phần tử với root, so với lần trước xem có vượt qua một `threshold` nào không. Nếu có, ghi lại một entry và **xếp một task** để gọi callback. Nghĩa là callback chạy ở một task sau, không phải ngay trong khung hình đó: đây là chủ đích, vì IntersectionObserver được thiết kế cho những việc không cần chính xác từng khung hình.
3. **Paint.**

**MutationObserver** thì hoàn toàn khác: nó không liên quan tới render. Mỗi lần DOM bị sửa, trình duyệt ghi một `MutationRecord` vào hàng chờ của observer và xếp **một microtask** (chỉ một, dù có bao nhiêu thay đổi). Callback nhận cả lô record khi microtask đó chạy, tức là ngay sau khi đoạn script đang sửa DOM kết thúc, trước khi trình duyệt vẽ. Thêm 1000 node trong một vòng lặp chỉ gọi callback một lần với 1000 record.

Sơ đồ dưới đây đặt từng loại callback vào đúng vị trí của nó trong một vòng event loop.
:::
:::en
## 9. Observers: when exactly their callbacks run within a frame

In the past, to know when an element scrolled into view, people listened to `scroll` and called `getBoundingClientRect()` constantly. That has two problems. First, the handler runs on the main thread dozens of times per second while scrolling. Second, if code has just changed the DOM, `getBoundingClientRect()` forces the browser to **compute layout synchronously, right now** (forced synchronous layout, see [How browsers render](#/frontend/middle/browser-rendering)). Observers flip the relationship: **the browser does the computation, at the moment it already has layout data anyway**, and only calls you when something relevant changed.

To understand that "moment", go back to the event loop's "update the rendering" step. Per the HTML standard, within this step, after `requestAnimationFrame` callbacks and after style/layout, the browser:

1. **Processes ResizeObservers:** gathers observed elements whose size changed and calls the callbacks **right inside the render step, before paint**. If a callback changes layout again, the browser recomputes layout and loops, but each round only handles elements **deeper** in the DOM tree than the previous round. Changes that couldn't be delivered are deferred to the next frame and the browser reports the error "ResizeObserver loop completed with undelivered notifications". This depth rule guarantees the loop terminates instead of hanging the page.
2. **Updates IntersectionObservers:** for each observer, computes each target's intersection ratio with the root and compares it with the previous one to see if it crossed a `threshold`. If so, it records an entry and **queues a task** to call the callback. So the callback runs in a later task, not within that frame: by design, since IntersectionObserver is meant for work that doesn't need frame-exact timing.
3. **Paints.**

**MutationObserver** is completely different: it has nothing to do with rendering. Every time the DOM is modified, the browser appends a `MutationRecord` to the observer's queue and queues **one microtask** (just one, however many changes there are). The callback receives the whole batch of records when that microtask runs, i.e. right after the script that modified the DOM finishes, before the browser paints. Adding 1000 nodes in a loop calls the callback once with 1000 records.

The diagram below places each kind of callback where it belongs in an event loop iteration.
:::

```mermaid
flowchart TD
    A["Task runs, script mutates DOM"] --> B["Microtask checkpoint"]
    B --> MO["MutationObserver callback with batched records"]
    MO --> C{"Rendering opportunity?"}
    C -- "No" --> A
    C -- "Yes" --> R["requestAnimationFrame callbacks"]
    R --> L["Style and Layout"]
    L --> RO["ResizeObserver callbacks, re-layout if needed, deeper nodes only"]
    RO --> IO["Compute intersections, queue IntersectionObserver task"]
    IO --> P["Paint"]
    P --> N["Later task: IntersectionObserver callback"]
    N --> A
```

:::vi
### Dùng từng Observer khi nào

**IntersectionObserver:** lazy-load ảnh/component, infinite scroll, đo lượt hiển thị quảng cáo, animation khi cuộn tới. Các option quan trọng: `root` (mặc định là viewport), `rootMargin` (mở rộng vùng kiểm tra để tải trước, ví dụ `'300px'`), `threshold` (tỉ lệ hiển thị kích hoạt callback, có thể là mảng như `[0, 0.5, 1]`). Lưu ý: ngay sau khi gọi `observe()`, callback luôn được gọi một lần với trạng thái ban đầu, kể cả khi phần tử chưa hiển thị. Vì vậy phải kiểm tra `entry.isIntersecting` chứ đừng coi mỗi lần gọi là "đã hiện".

**ResizeObserver:** phản ứng khi kích thước **một phần tử** đổi, không chỉ cửa sổ. Hợp cho chart cần vẽ lại, textarea tự giãn, component tự điều chỉnh theo không gian của nó. Nếu chỉ cần đổi style theo kích thước container, CSS container queries thường đơn giản hơn và không cần JS. Tránh đổi kích thước chính phần tử đang quan sát trong callback, vì đó là con đường dẫn tới lỗi vòng lặp ở trên.

**MutationObserver:** tích hợp với code bên thứ ba sửa DOM mà bạn không kiểm soát (widget chat, công cụ A/B test). Trong app React thông thường hiếm khi cần, vì React đã biết khi nào nó cập nhật DOM. Chỉ quan sát đúng phần cần (`childList`, `attributes`, `subtree`) vì `subtree: true` trên `document.body` sẽ ghi record cho mọi thay đổi trên trang.

**PerformanceObserver:** theo dõi các entry hiệu năng như long task, LCP, layout shift, resource timing. Thư viện `web-vitals` được xây trên nó.

Một observer **giữ tham chiếu** tới callback và (với ResizeObserver, MutationObserver) tới các phần tử đang quan sát. Luôn `unobserve`/`disconnect` khi component unmount, nếu không closure trong callback sẽ giữ cả state cũ trong bộ nhớ (xem [Memory leak](#/frontend/middle/js-memory)).
:::
:::en
### When to use each Observer

**IntersectionObserver:** lazy-loading images/components, infinite scroll, ad impression tracking, scroll-triggered animations. The key options: `root` (defaults to the viewport), `rootMargin` (grow the area to preload early, e.g. `'300px'`), `threshold` (the visibility ratio that triggers the callback, can be an array like `[0, 0.5, 1]`). Note: right after `observe()`, the callback always fires once with the initial state, even if the element isn't visible. So check `entry.isIntersecting` instead of treating every call as "it's visible".

**ResizeObserver:** reacting to **an element's** size changing, not just the window's. Good for charts that must redraw, auto-growing textareas, components that adapt to their own space. If you only need to restyle based on container size, CSS container queries are often simpler and need no JS. Avoid resizing the observed element itself in the callback, as that's the road to the loop error above.

**MutationObserver:** integrating with third-party code that edits DOM you don't control (chat widgets, A/B testing tools). In a typical React app it's rarely needed, since React already knows when it updates the DOM. Observe only what you need (`childList`, `attributes`, `subtree`), because `subtree: true` on `document.body` records every change on the page.

**PerformanceObserver:** watches performance entries such as long tasks, LCP, layout shifts and resource timing. The `web-vitals` library is built on it.

An observer **holds references** to its callback and (for ResizeObserver and MutationObserver) to the observed elements. Always `unobserve`/`disconnect` on unmount, or the callback's closure keeps old state alive in memory (see [Memory leaks](#/frontend/middle/js-memory)).
:::

```tsx
import { useEffect, useRef } from 'react'

// Infinite scroll: load more when the sentinel gets within 300px of the viewport
export function useInfiniteScroll(onLoadMore: () => void, enabled: boolean) {
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !enabled) return

    const observer = new IntersectionObserver(
      (entries) => {
        // The first call reports the initial state, so always check isIntersecting
        if (entries[0].isIntersecting) onLoadMore()
      },
      { rootMargin: '300px' },
    )
    observer.observe(el)
    return () => observer.disconnect() // cleanup on unmount or when deps change
  }, [onLoadMore, enabled])

  return sentinelRef // attach to <div ref={sentinelRef} /> at the end of the list
}

// MutationObserver batches: one callback, many records
const mo = new MutationObserver((records) => console.log('records:', records.length))
mo.observe(document.body, { childList: true })
for (let i = 0; i < 1000; i++) document.body.append(document.createElement('span'))
console.log('loop done')
// loop done
// records: 1000   (one microtask after the script finishes)
```

:::vi
## 10. Vài API khác nên biết

- **BroadcastChannel:** gửi message giữa các tab, iframe, worker cùng origin. Ví dụ: đăng xuất ở một tab thì các tab khác cũng đăng xuất. Dữ liệu cũng đi qua structured clone.
- **IndexedDB:** database bất đồng bộ trong trình duyệt cho dữ liệu lớn, có cấu trúc, dùng được trong worker và SW. API gốc dài dòng nên thường bọc bằng thư viện như `idb` hoặc Dexie. Thao tác nằm trong transaction; transaction tự commit khi không còn request nào đang chờ, nên `await` một việc không liên quan (như `fetch`) giữa chừng sẽ làm transaction đóng sớm.
- **requestIdleCallback:** chạy việc không gấp khi trình duyệt rảnh (bước cuối của vòng event loop). Safari hỗ trợ hạn chế nên cần kiểm tra trước khi dựa vào nó.
- **Page Visibility API** (`document.visibilityState`, sự kiện `visibilitychange`): tạm dừng polling, video khi tab bị ẩn; cũng là thời điểm đáng tin cậy để gửi analytics (kèm `navigator.sendBeacon`), thay vì `unload` vốn không chạy ổn định trên mobile.
- **AbortController:** hủy `fetch`, và còn gỡ nhiều event listener cùng lúc qua option `signal`.
:::
:::en
## 10. Other APIs worth knowing

- **BroadcastChannel:** send messages between same-origin tabs, iframes and workers. Example: log out in one tab and the others log out too. The data also goes through structured clone.
- **IndexedDB:** an asynchronous in-browser database for large, structured data, usable in workers and SWs. The raw API is verbose, so people usually wrap it with libraries like `idb` or Dexie. Operations run inside transactions; a transaction auto-commits when no requests are pending, so `await`ing something unrelated (like a `fetch`) mid-transaction closes it early.
- **requestIdleCallback:** run non-urgent work when the browser is idle (the last step of the event loop iteration). Safari support has been limited, so check before relying on it.
- **Page Visibility API** (`document.visibilityState`, the `visibilitychange` event): pause polling and video when the tab is hidden; it's also the reliable moment to send analytics (with `navigator.sendBeacon`), rather than `unload`, which doesn't fire reliably on mobile.
- **AbortController:** cancel `fetch`, and also remove many event listeners at once via the `signal` option.
:::

:::vi
## 11. Lỗi hay gặp

- **Truy cập `document`, `window` trong worker.** Worker là realm riêng, không có DOM.
- **Gửi object khổng lồ qua lại mà không transfer.** Serialize chạy trên luồng gửi, nên main thread vẫn bị chặn; chi phí copy có thể lớn hơn chính phép tính.
- **Worker trả về toàn bộ kết quả lớn.** Main thread lại phải deserialize; hãy trả bản tóm tắt, chia lô, hoặc ghi vào IndexedDB.
- **Giữ state trong biến global của Service Worker** và bất ngờ khi nó mất: SW bị dừng và khởi động lại, chạy lại script từ đầu.
- **Gọi `skipWaiting()` vô điều kiện**, gây lệch phiên bản giữa trang đang chạy và SW mới.
- **SW cache-first cho cả HTML**, khiến người dùng kẹt mãi ở bản cũ.
- **Đặt SW ở `/js/sw.js`** rồi thắc mắc vì sao nó không chặn được request của `/`.
- **Quên `disconnect()` observer** khi unmount, hoặc coi lần callback đầu tiên của IntersectionObserver là "đã hiển thị".
- **Đổi kích thước chính phần tử đang quan sát trong ResizeObserver**, gây lỗi vòng lặp.
:::
:::en
## 11. Common mistakes

- **Accessing `document` or `window` inside a worker.** A worker is a separate realm with no DOM.
- **Posting huge objects back and forth without transferring.** Serialization runs on the sending thread, so the main thread is still blocked; copying can cost more than the computation.
- **The worker returning the whole large result.** The main thread then has to deserialize it; return a summary, batch it, or write to IndexedDB.
- **Keeping state in Service Worker globals** and being surprised when it disappears: the SW was stopped and restarted, re-running the script from the top.
- **Calling `skipWaiting()` unconditionally**, causing version mismatches between running pages and the new SW.
- **A cache-first SW for HTML too**, leaving users stuck on the old version forever.
- **Putting the SW at `/js/sw.js`** and wondering why it can't intercept requests for `/`.
- **Forgetting to `disconnect()` observers** on unmount, or treating IntersectionObserver's first callback as "it's visible".
- **Resizing the observed element inside a ResizeObserver callback**, triggering the loop error.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Web Worker và Service Worker khác nhau thế nào? / Web Worker vs Service Worker?</summary>

:::vi
Cả hai đều chạy trên luồng nền, có realm và event loop riêng, không truy cập được DOM. Web Worker thuộc về trang tạo ra nó, sống cùng trang đó, dùng để đưa tính toán nặng ra khỏi main thread, và giao tiếp qua `postMessage` với structured clone hoặc transfer. Service Worker không gắn với trang nào: nó được đăng ký cho một scope, đứng giữa các trang và mạng như một proxy, chặn request qua sự kiện `fetch`, và là nền tảng cho cache, offline, push. Nó có vòng đời install, waiting, activate riêng, bắt buộc HTTPS, và trình duyệt có thể dừng nó bất cứ lúc nào, nên không được giữ state trong bộ nhớ.
:::
:::en
Both run on background threads with their own realm and event loop, and neither can touch the DOM. A Web Worker belongs to the page that created it, lives with that page, and is used to move heavy computation off the main thread, communicating via `postMessage` with structured clone or transfer. A Service Worker isn't tied to a page: it's registered for a scope, sits between pages and the network as a proxy, intercepts requests via the `fetch` event, and powers caching, offline support and push. It has its own install, waiting and activate lifecycle, requires HTTPS, and the browser can stop it at any time, so it must not keep state in memory.
:::

</details>

<details>
<summary>Q2. Deploy bản mới nhưng người dùng vẫn thấy bản cũ, trang có Service Worker. Vì sao và xử lý thế nào? / You deployed but users still see the old version, and the site has a Service Worker. Why, and how do you fix it?</summary>

:::vi
SW mới đã cài nhưng đang ở trạng thái waiting, vì vẫn còn tab dùng bản cũ, mà reload một tab thường không đủ để chuyển phiên bản. Trong lúc đó SW cũ tiếp tục trả nội dung từ cache cũ. Nếu SW cũ còn cache-first cho HTML thì người dùng kẹt lâu hơn nữa, vì SW nằm trước HTTP cache nên header không giúp được. Cách xử lý: HTML dùng network-first; phát hiện SW mới qua `registration.waiting` hoặc sự kiện `updatefound`, hiện thông báo cập nhật; khi người dùng đồng ý thì gửi message để SW gọi `skipWaiting`, rồi reload khi có `controllerchange`. Ngoài ra phục vụ `sw.js` với `no-cache` và xóa cache cũ trong `activate`.
:::
:::en
The new SW is installed but waiting, because tabs still use the old one, and reloading a tab usually isn't enough to switch versions. Meanwhile the old SW keeps serving content from the old cache. If the old SW is also cache-first for HTML, users stay stuck even longer, and since the SW sits in front of the HTTP cache, headers don't help. The fix: use network-first for HTML; detect the new SW via `registration.waiting` or the `updatefound` event and show an update notice; when the user accepts, message the SW to call `skipWaiting`, then reload on `controllerchange`. Also serve `sw.js` with `no-cache` and clean old caches in `activate`.
:::

</details>

<details>
<summary>Q3. Làm sao parse file CSV 100MB trên trình duyệt mà không làm đơ giao diện? / How would you parse a 100MB CSV in the browser without freezing the UI?</summary>

:::vi
Tôi đưa việc parse vào Web Worker để main thread rảnh cho input và vẽ. Gửi object `File` sang worker: nó chỉ là handle nên clone rất rẻ. Worker đọc theo stream bằng `file.stream()` thay vì nạp cả 100MB vào bộ nhớ, parse dần và gửi tiến độ về để hiện progress bar. Điểm quan trọng là không gửi ngược cả triệu dòng về main thread, vì deserialize ở phía nhận cũng là một long task. Tôi sẽ gửi bản tóm tắt và chia lô, dùng `ArrayBuffer` transfer nếu dữ liệu là dạng nhị phân, hoặc ghi thẳng vào IndexedDB rồi main thread đọc theo trang. Phía UI thì dùng danh sách ảo hóa (virtualization) nếu cần hiển thị nhiều dòng.
:::
:::en
I'd move parsing into a Web Worker so the main thread stays free for input and painting. Send the `File` object to the worker: it's just a handle, so cloning is cheap. The worker reads it as a stream via `file.stream()` instead of loading all 100MB into memory, parses incrementally, and posts progress back for a progress bar. The key point is not to send a million rows back to the main thread, because deserializing on the receiving side is a long task too. I'd send a summary and batches, transfer `ArrayBuffer`s if the data is binary, or write straight to IndexedDB and have the main thread read it page by page. On the UI side, a virtualized list if many rows need displaying.
:::

</details>

<details>
<summary>Q4. Vì sao IntersectionObserver tốt hơn nghe sự kiện scroll để lazy-load? / Why is IntersectionObserver better than a scroll listener for lazy-loading?</summary>

:::vi
Với `scroll` listener, handler chạy trên main thread rất nhiều lần khi cuộn, và mỗi lần gọi `getBoundingClientRect` có thể ép trình duyệt tính layout đồng bộ, gây giật và làm INP xấu đi. IntersectionObserver để trình duyệt tự tính giao nhau trong bước render, khi nó vốn đã có số liệu layout, và chỉ xếp một task gọi callback khi tỉ lệ hiển thị vượt qua threshold. Code cũng gọn hơn, có `rootMargin` để tải trước. Chỉ cần nhớ callback đầu tiên báo trạng thái ban đầu nên phải kiểm tra `isIntersecting`. Với ảnh đơn thuần, thuộc tính `loading="lazy"` có sẵn còn đơn giản hơn.
:::
:::en
With a `scroll` listener, the handler runs on the main thread many times while scrolling, and each `getBoundingClientRect` call can force a synchronous layout, causing jank and worse INP. IntersectionObserver lets the browser compute intersections during the render step, when it already has layout data, and only queues a task to call you when visibility crosses a threshold. The code is simpler too, with `rootMargin` for preloading. Just remember the first callback reports the initial state, so check `isIntersecting`. For plain images, the built-in `loading="lazy"` attribute is even simpler.
:::

</details>

<details>
<summary>Q5. Đoán output: MutationObserver và Promise / Predict the output: MutationObserver and Promise</summary>

```js
const mo = new MutationObserver(() => console.log('mutation'))
mo.observe(document.body, { attributes: true })

setTimeout(() => console.log('timeout'))
document.body.setAttribute('data-a', '1')
Promise.resolve().then(() => console.log('promise'))
document.body.setAttribute('data-b', '2')
console.log('sync')
```

:::vi
Đáp án: `sync`, `mutation`, `promise`, `timeout`. Lần `setAttribute` đầu tiên xếp một microtask để báo cho MutationObserver. Sau đó `.then` xếp microtask của Promise. Lần `setAttribute` thứ hai chỉ thêm record vào hàng chờ, không xếp thêm microtask. Script kết thúc, microtask chạy theo thứ tự xếp hàng: callback của observer (nhận 2 record, in `mutation` một lần), rồi `promise`. Cuối cùng là task của `setTimeout`.
:::
:::en
Answer: `sync`, `mutation`, `promise`, `timeout`. The first `setAttribute` queues a microtask to notify the MutationObserver. Then `.then` queues the Promise microtask. The second `setAttribute` only appends a record; it doesn't queue another microtask. When the script finishes, microtasks run in queue order: the observer callback (receiving 2 records, printing `mutation` once), then `promise`. Finally the `setTimeout` task.
:::

</details>

<details>
<summary>Q6. Một PWA cần những gì? / What does a PWA need?</summary>

:::vi
Tối thiểu cần HTTPS, Web App Manifest với tên, icon, `start_url`, `display`, và một Service Worker để tải nhanh và chạy offline. Khi đó trình duyệt cho phép cài lên màn hình chính và mở như một app độc lập, nhưng bên dưới vẫn chạy trên engine trình duyệt với cùng storage. Lưu ý trải nghiệm cài đặt và các tính năng như push khác nhau giữa trình duyệt, đặc biệt trên iOS, nên cần kiểm tra trên các nền tảng mục tiêu.
:::
:::en
At minimum: HTTPS, a Web App Manifest with name, icons, `start_url` and `display`, and a Service Worker for fast loads and offline support. Browsers then let users install it to the home screen and open it like a standalone app, though underneath it still runs on the browser engine with the same storage. Install UX and features like push differ across browsers, especially on iOS, so test on your target platforms.
:::

</details>

:::vi
## 13. Tóm tắt

- Web Worker là một realm JS thứ hai với heap và event loop riêng, không có DOM. Dữ liệu qua lại bằng structured clone (serialize trên luồng gửi), transfer (chuyển vùng nhớ, phía gửi bị detach) hoặc SharedArrayBuffer (cần cross-origin isolation).
- Service Worker là proxy mạng lập trình được, nằm **trước** HTTP cache, có thể bị dừng bất cứ lúc nào nên không giữ state trong bộ nhớ.
- Vòng đời SW: install → waiting → activate → fetch. Bản mới chờ cho tới khi không còn tab dùng bản cũ, để một trang luôn chạy với một phiên bản. Dùng `skipWaiting` có kiểm soát.
- HTML dùng network-first, asset có hash dùng cache-first, cache đặt version và dọn trong `activate`.
- PWA = HTTPS + manifest + Service Worker; hỗ trợ khác nhau giữa các nền tảng.
- ResizeObserver chạy trong bước render trước paint, IntersectionObserver được tính trong bước render nhưng callback chạy ở task sau, MutationObserver gom record vào một microtask.
- Luôn `disconnect` observer và `terminate` worker khi không còn cần.
:::
:::en
## 13. Summary

- A Web Worker is a second JS realm with its own heap and event loop and no DOM. Data crosses via structured clone (serialized on the sending thread), transfer (memory moves, the sender's copy is detached) or SharedArrayBuffer (requires cross-origin isolation).
- A Service Worker is a programmable network proxy sitting **in front of** the HTTP cache; it can be stopped at any time, so it keeps no in-memory state.
- SW lifecycle: install → waiting → activate → fetch. A new version waits until no tab uses the old one, so a page always runs against one version. Use `skipWaiting` deliberately.
- HTML is network-first, hashed assets are cache-first, caches are versioned and cleaned in `activate`.
- PWA = HTTPS + manifest + Service Worker; support differs across platforms.
- ResizeObserver runs inside the render step before paint, IntersectionObserver is computed in the render step but its callback runs in a later task, MutationObserver batches records into one microtask.
- Always `disconnect` observers and `terminate` workers when no longer needed.
:::
