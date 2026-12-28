---
title_vi: Promise và async/await
title_en: Promises and async/await
summary_vi: Promise là một máy trạng thái nhỏ đại diện cho giá trị sẽ có trong tương lai. Bài này mổ xẻ bên trong nó - các trạng thái, hàm resolve và cơ chế "nhận nuôi" thenable, vì sao mỗi .then tạo Promise mới, lỗi lan truyền qua chuỗi ra sao, unhandled rejection được phát hiện thế nào, async/await được dịch ngược thành Promise ra sao, cùng các combinator và cách chạy tuần tự hay song song.
summary_en: A Promise is a small state machine standing for a value that will exist in the future. This article opens it up - its states, the resolve functions and how thenables are adopted, why every .then creates a new promise, how errors propagate through a chain, how unhandled rejections are detected, how async/await desugars into Promises, plus the combinators and sequential versus parallel execution.
tags: javascript, async, promise, interview
---

:::vi
## 1. Vấn đề: callback hell và inversion of control

Trước Promise, code bất đồng bộ dùng **callback**: truyền một hàm vào để được gọi khi việc xong. Khi các bước phụ thuộc nhau, code lồng sâu dần (gọi là **callback hell** hay "pyramid of doom"). Nhưng độ lồng chỉ là triệu chứng bề ngoài. Các vấn đề thật nằm sâu hơn:

- **Mỗi tầng phải tự xử lý lỗi.** Quy ước `(err, data)` của Node buộc bạn viết `if (err) return handle(err)` ở mọi tầng. Quên một chỗ là lỗi bị nuốt mất, không ai biết.
- **`try/catch` vô dụng.** Callback chạy ở một lượt event loop khác, khi khối `try` bên ngoài đã kết thúc từ lâu.
- **Inversion of control (đảo ngược quyền điều khiển).** Bạn giao callback cho thư viện khác và phải *tin* rằng nó gọi đúng một lần, không gọi hai lần, không gọi đồng bộ lúc thì bất đồng bộ lúc khác, và không nuốt exception.
- **Không có cách chuẩn để kết hợp.** Muốn "chạy 3 việc song song, chờ tất cả" bạn phải tự viết bộ đếm. Muốn "cái nào xong trước" lại phải tự viết.

**Promise** (chuẩn hóa trong ES2015) giải quyết bằng một ý tưởng đơn giản: thay vì đưa callback *vào* hàm, hàm trả *ra* một **object** đại diện cho kết quả tương lai. Bạn giữ object đó, truyền đi, nối chuỗi, gom lỗi về một chỗ. Quyền điều khiển quay về tay bạn, và các đảm bảo (chỉ settle một lần, callback luôn bất đồng bộ) do chính ngôn ngữ thực thi chứ không phụ thuộc thư viện. **async/await** (ES2017) là cú pháp xây trên Promise, cho phép viết tuần tự như code đồng bộ.

Bài này không giải thích lại hàng đợi microtask và event loop; nếu chưa rõ, hãy đọc [Event loop](#/frontend/junior/event-loop) trước. Ở đây ta tập trung vào chính Promise: nó lưu gì bên trong, mỗi lệnh làm gì với trạng thái đó, theo thứ tự nào.
:::
:::en
## 1. The problem: callback hell and inversion of control

Before Promises, async code used **callbacks**: pass a function to be called when the work is done. When steps depend on each other, the code nests deeper and deeper (**callback hell**, the "pyramid of doom"). But nesting is only the visible symptom. The real problems go deeper:

- **Every level handles errors itself.** Node's `(err, data)` convention forces `if (err) return handle(err)` at every level. Miss one and the error silently disappears.
- **`try/catch` is useless.** The callback runs in a later event loop turn, long after the surrounding `try` block has exited.
- **Inversion of control.** You hand your callback to someone else's library and have to *trust* it to call it exactly once, never twice, never synchronously one time and asynchronously the next, and not to swallow exceptions.
- **No standard way to compose.** "Run three things in parallel and wait for all" means writing your own counter. "Whichever finishes first" means writing another one.

A **Promise** (standardized in ES2015) fixes this with a simple idea: instead of passing a callback *into* a function, the function hands *back* an **object** representing the future result. You keep that object, pass it around, chain it, and funnel errors to one place. Control returns to you, and the guarantees (settles only once, callbacks always async) are enforced by the language itself rather than by each library. **async/await** (ES2017) is syntax on top of Promises that lets you write sequential code that reads like synchronous code.

This article doesn't re-explain the microtask queue or the event loop; if those are unclear, read [Event loop](#/frontend/junior/event-loop) first. Here we focus on the Promise itself: what it stores inside, what each operation does to that state, and in what order.
:::

```js
// Callback style: nesting grows with every dependent step, errors handled at each level
getUser(id, (err, user) => {
  if (err) return handle(err)
  getOrders(user.id, (err, orders) => {
    if (err) return handle(err)
    getInvoice(orders[0].id, (err, invoice) => {
      if (err) return handle(err)
      render(invoice)
    })
  })
})

// Promise chain: flat, one error handler
getUser(id)
  .then((user) => getOrders(user.id))
  .then((orders) => getInvoice(orders[0].id))
  .then(render)
  .catch(handle)

// async/await: reads top to bottom, normal try/catch
async function showInvoice(id) {
  try {
    const user = await getUser(id)
    const orders = await getOrders(user.id)
    render(await getInvoice(orders[0].id))
  } catch (err) {
    handle(err)
  }
}
```

:::vi
## 2. Bên trong một Promise: máy trạng thái với hai danh sách chờ

Chuẩn ECMAScript mô tả mỗi Promise bằng vài **internal slot** (ô dữ liệu ẩn, code JS không đọc trực tiếp được). Hiểu các ô này là hiểu gần hết hành vi của Promise:

| Slot | Ý nghĩa |
|---|---|
| `[[PromiseState]]` | `pending`, `fulfilled` hoặc `rejected` |
| `[[PromiseResult]]` | giá trị (khi fulfilled) hoặc lý do lỗi (khi rejected); khi pending thì chưa có |
| `[[PromiseFulfillReactions]]` | danh sách các handler chờ trường hợp thành công |
| `[[PromiseRejectReactions]]` | danh sách các handler chờ trường hợp thất bại |
| `[[PromiseIsHandled]]` | đã từng có ai gắn handler chưa; dùng để phát hiện unhandled rejection |

Ba trạng thái:

- **pending:** đang chờ, chưa có kết quả.
- **fulfilled:** thành công, có **value**.
- **rejected:** thất bại, có **reason** (thường là một `Error`).

Fulfilled hoặc rejected được gọi chung là **settled**. Quy tắc quan trọng nhất: **chuyển trạng thái chỉ xảy ra một lần, và chỉ từ pending**. Khi chuyển, engine làm đúng ba việc theo thứ tự:

1. Ghi kết quả vào `[[PromiseResult]]` và đổi `[[PromiseState]]`.
2. Lấy danh sách reaction tương ứng (fulfill hoặc reject), với **mỗi** reaction tạo một **Promise reaction job** và đưa vào microtask queue, theo đúng thứ tự đã đăng ký.
3. Xóa cả hai danh sách reaction. Chúng không còn cần nữa vì từ giờ, ai gọi `.then` sẽ được xếp job ngay lập tức.

Vì sao thiết kế "settle một lần"? Vì đó chính là đảm bảo mà callback không có. Một Promise đã fulfilled với `42` sẽ là `42` mãi mãi, ai hỏi lúc nào cũng nhận cùng kết quả. Bạn có thể cache một Promise, đưa nó cho mười chỗ khác nhau cùng chờ, mà không sợ kết quả thay đổi giữa chừng.

Vì sao callback luôn chạy qua microtask, kể cả khi Promise đã settled từ lâu? Để tránh lỗi kiểu "Zalgo": một API lúc gọi callback đồng bộ, lúc bất đồng bộ, khiến thứ tự code không đoán được. Với Promise, code sau `.then(...)` luôn chạy *trước* handler, không có ngoại lệ.

Sơ đồ dưới đây tóm tắt máy trạng thái này: chỉ có hai lối ra khỏi pending, và không có đường quay lại.
:::
:::en
## 2. Inside a Promise: a state machine with two waiting lists

The ECMAScript spec describes every Promise through a few **internal slots** (hidden fields JS code can't read directly). Understand these slots and you understand most of how Promises behave:

| Slot | Meaning |
|---|---|
| `[[PromiseState]]` | `pending`, `fulfilled` or `rejected` |
| `[[PromiseResult]]` | the value (when fulfilled) or the reason (when rejected); empty while pending |
| `[[PromiseFulfillReactions]]` | list of handlers waiting for success |
| `[[PromiseRejectReactions]]` | list of handlers waiting for failure |
| `[[PromiseIsHandled]]` | whether anyone has ever attached a handler; used to detect unhandled rejections |

The three states:

- **pending:** waiting, no result yet.
- **fulfilled:** succeeded, with a **value**.
- **rejected:** failed, with a **reason** (usually an `Error`).

Fulfilled or rejected is called **settled**. The single most important rule: **a state transition happens once, and only out of pending**. When it happens, the engine does exactly three things, in order:

1. Store the result in `[[PromiseResult]]` and update `[[PromiseState]]`.
2. Take the matching reaction list (fulfill or reject) and, for **each** reaction, create a **Promise reaction job** and put it in the microtask queue, in registration order.
3. Clear both reaction lists. They're no longer needed: from now on, anyone calling `.then` gets a job queued immediately.

Why "settle once"? Because that's exactly the guarantee callbacks lacked. A promise fulfilled with `42` stays `42` forever and everyone who asks, whenever they ask, gets the same answer. You can cache a promise, hand it to ten different consumers, and never worry about the result changing underneath them.

Why do callbacks always go through a microtask, even when the promise settled long ago? To avoid the "Zalgo" problem: an API that calls back synchronously sometimes and asynchronously other times makes execution order unpredictable. With Promises, code written after `.then(...)` always runs *before* the handler, no exceptions.

The diagram below summarizes this state machine: only two ways out of pending, and no way back.
:::

```mermaid
stateDiagram-v2
    [*] --> Pending: "new Promise(executor)"
    Pending --> Fulfilled: "resolve(value) with a non-thenable"
    Pending --> Rejected: "reject(reason) or executor throws"
    Pending --> Pending: "resolve(thenable) - now locked in, follows it"
    Fulfilled --> [*]
    Rejected --> [*]
    note right of Fulfilled
        Settled. State and result never change.
        Each reaction becomes a microtask job.
    end note
```

:::vi
## 3. `new Promise` từng bước: executor và cặp hàm resolve/reject

Khi bạn viết `new Promise(executor)`, engine làm như sau:

1. Tạo object Promise mới với `[[PromiseState]] = pending`, hai danh sách reaction rỗng.
2. Tạo **một cặp hàm** `resolve` và `reject` gắn riêng với Promise này. Cặp hàm chia sẻ một cờ chung `alreadyResolved = false`.
3. **Gọi executor ngay lập tức, đồng bộ**, truyền vào `resolve` và `reject`.
4. Nếu executor ném exception, engine bắt lấy và gọi `reject(exception)`. (Nếu trước đó đã gọi `resolve` rồi thì lệnh reject này bị bỏ qua nhờ cờ chung.)
5. Trả object Promise về cho nơi gọi `new`.

Cờ `alreadyResolved` giải thích vì sao gọi `resolve` lần hai, hay gọi `reject` sau `resolve`, đều không có tác dụng: lần gọi đầu đã bật cờ, mọi lần sau thoát ra ngay. Ngôn ngữ tự thực thi quy tắc "chỉ một lần", bạn không cần tự kiểm tra.

**Phân biệt "resolved" và "fulfilled".** Đây là chỗ nhiều người dùng lẫn lộn. *Resolved* nghĩa là "số phận đã được quyết định": cờ đã bật, không ai thay đổi được nữa. *Fulfilled* là một trạng thái cụ thể. Hai thứ trùng nhau khi bạn `resolve(42)`, nhưng **khác nhau** khi bạn `resolve(anotherPromise)`: lúc đó Promise đã resolved (bị khóa vào `anotherPromise`) nhưng vẫn **pending**, chờ `anotherPromise` settle rồi copy kết quả.

**Hàm `resolve(x)` thực sự làm gì.** Đây là thuật toán trung tâm của Promise, áp dụng cả khi bạn gọi `resolve`, khi một handler `.then` return, và khi `await`:

1. Nếu `x` chính là Promise đang được resolve: reject với `TypeError` (tránh tự chờ chính mình mãi mãi).
2. Nếu `x` không phải object hay function (số, chuỗi, `undefined`...): **fulfill** ngay với `x`.
3. Đọc `x.then`. Nếu việc đọc này ném lỗi (ví dụ một getter ném): reject với lỗi đó.
4. Nếu `x.then` không phải function: `x` là object thường, **fulfill** với `x`.
5. Nếu `x.then` là function: `x` là một **thenable**. Engine **không** gọi `x.then` ngay mà xếp một job (`PromiseResolveThenableJob`) vào microtask queue. Khi job chạy, nó gọi `x.then(resolveFn, rejectFn)` với một cặp resolve/reject mới của Promise ngoài. Promise ngoài "nhận nuôi" (adopt) kết quả của `x`.

Vì sao lại kiểm tra `then` theo kiểu "duck typing" thay vì `instanceof Promise`? Để các thư viện Promise khác nhau (Bluebird, jQuery Deferred cũ, Promise từ iframe khác) dùng chung được với nhau. Bất kỳ object nào có method `then` đều được đối xử như một Promise. Mặt trái: một object vô tình có method tên `then` sẽ bị gọi một cách bất ngờ khi bạn `resolve` hoặc `await` nó.

Vì sao bước 5 lại xếp job thay vì gọi ngay? Để `x.then` (có thể là code của bên thứ ba) không bao giờ chạy đồng bộ giữa code của bạn. Cái giá là thêm lượt microtask; đây là nguồn gốc của hiện tượng "return Promise trong `.then` chậm hơn hai lượt" được phân tích trong bài event loop.

Sơ đồ dưới đây là thuật toán resolve dưới dạng cây quyết định.
:::
:::en
## 3. `new Promise` step by step: the executor and the resolve/reject pair

When you write `new Promise(executor)`, the engine does this:

1. Create a new Promise object with `[[PromiseState]] = pending` and two empty reaction lists.
2. Create **a pair of functions**, `resolve` and `reject`, bound to this particular promise. The pair shares one flag, `alreadyResolved = false`.
3. **Call the executor immediately and synchronously**, passing `resolve` and `reject`.
4. If the executor throws, the engine catches it and calls `reject(exception)`. (If `resolve` had already been called, this reject is ignored thanks to the shared flag.)
5. Return the Promise object to whoever called `new`.

The `alreadyResolved` flag is why calling `resolve` a second time, or calling `reject` after `resolve`, does nothing: the first call flipped the flag, and every later call returns immediately. The language enforces "only once" for you.

**"Resolved" is not "fulfilled".** People mix these up constantly. *Resolved* means "its fate is decided": the flag is set and nothing can change it any more. *Fulfilled* is a specific state. They coincide when you `resolve(42)`, but they **differ** when you `resolve(anotherPromise)`: the promise is then resolved (locked onto `anotherPromise`) yet still **pending**, waiting for `anotherPromise` to settle so it can copy the result.

**What `resolve(x)` actually does.** This is the core algorithm of Promises, and it applies when you call `resolve`, when a `.then` handler returns, and when you `await`:

1. If `x` is the very promise being resolved: reject with a `TypeError` (otherwise it would wait on itself forever).
2. If `x` isn't an object or function (number, string, `undefined`...): **fulfill** with `x` right away.
3. Read `x.then`. If reading it throws (say, a throwing getter): reject with that error.
4. If `x.then` isn't a function: `x` is an ordinary object, so **fulfill** with `x`.
5. If `x.then` is a function: `x` is a **thenable**. The engine does **not** call `x.then` right away; it queues a job (`PromiseResolveThenableJob`) in the microtask queue. When that job runs, it calls `x.then(resolveFn, rejectFn)` with a fresh resolve/reject pair for the outer promise. The outer promise "adopts" `x`'s result.

Why check for `then` by duck typing instead of `instanceof Promise`? So that different promise implementations (Bluebird, old jQuery Deferreds, a Promise from another iframe) interoperate. Any object with a `then` method is treated like a promise. The downside: an object that happens to have a method called `then` gets called unexpectedly when you `resolve` or `await` it.

Why does step 5 queue a job instead of calling right away? So that `x.then`, possibly third-party code, never runs synchronously in the middle of your code. The cost is extra microtask turns; this is where "returning a promise from `.then` is two turns slower" comes from, as analyzed in the event loop article.

The diagram below is the resolve algorithm as a decision tree.
:::

```mermaid
flowchart TD
    A["resolve(x) called"] --> B{"alreadyResolved?"}
    B -- "yes" --> Z["ignore the call"]
    B -- "no" --> C["set alreadyResolved = true"]
    C --> D{"x is the same promise?"}
    D -- "yes" --> R1["reject with TypeError"]
    D -- "no" --> E{"x is an object or function?"}
    E -- "no" --> F1["fulfill with x"]
    E -- "yes" --> G["read x.then"]
    G -- "getter throws" --> R2["reject with that error"]
    G --> H{"then is callable?"}
    H -- "no" --> F2["fulfill with x"]
    H -- "yes" --> J["queue microtask that calls x.then(resolve2, reject2)"]
    J --> K["outer promise adopts x's eventual result"]
```

```js
// The executor runs synchronously; only reactions are async
const p = new Promise((resolve, reject) => {
  console.log('executor')   // prints immediately
  resolve('first')
  resolve('second')         // ignored: alreadyResolved
  reject(new Error('late')) // ignored too
  throw new Error('after')  // caught by the engine, but also ignored
})
p.then((v) => console.log(v)) // 'first'

// "resolved" but still pending: locked onto another promise
const slow = new Promise((r) => setTimeout(() => r('done'), 1000))
const follower = new Promise((resolve) => resolve(slow)) // pending for ~1s

// Any object with a then method is adopted (duck typing)
const thenable = { then(onOk) { onOk(7) } }
Promise.resolve(thenable).then((v) => console.log(v)) // 7

// Wrapping a callback API: the legitimate use of new Promise
function readFileAsync(path) {
  return new Promise((resolve, reject) => {
    fs.readFile(path, 'utf8', (err, data) => (err ? reject(err) : resolve(data)))
  })
}
```

:::vi
## 4. `.then` bên trong: mỗi lần gọi tạo một Promise mới

`p.then(onFulfilled, onRejected)` trông như chỉ "đăng ký callback", nhưng thực ra nó làm nhiều hơn:

1. Tạo một **Promise mới** (gọi là `derived`) cùng cặp resolve/reject của nó. Đây là thứ `.then` trả về.
2. Đóng gói `onFulfilled` cùng resolve/reject của `derived` thành một **fulfill reaction**; tương tự `onRejected` thành một **reject reaction**. Nếu handler không phải function (bỏ trống, hoặc truyền nhầm giá trị), reaction được đánh dấu là "đi thẳng" (pass-through).
3. Xem trạng thái hiện tại của `p`:
   - `pending`: thêm hai reaction vào hai danh sách của `p`, chờ.
   - `fulfilled`: xếp ngay một job cho fulfill reaction với giá trị của `p`.
   - `rejected`: xếp ngay một job cho reject reaction với lý do của `p`.
4. Đặt `p.[[PromiseIsHandled]] = true`.
5. Trả về `derived`.

Khi một **reaction job** chạy (ở lượt microtask), nó quyết định số phận của `derived`:

1. Nếu handler là pass-through: fulfill reaction thì resolve `derived` với chính giá trị đó; reject reaction thì reject `derived` với chính lý do đó. Kết quả "trượt" nguyên vẹn sang Promise kế tiếp.
2. Nếu có handler: gọi handler với giá trị/lý do.
   - Handler **return** `v` bình thường: gọi `resolve(v)` của `derived`, tức là chạy lại thuật toán resolve ở mục 3. Nếu `v` là thenable, `derived` sẽ chờ nó.
   - Handler **ném lỗi** `e`: reject `derived` với `e`.

Từ hai thuật toán trên rút ra bốn quy tắc chaining mà bài cũ chỉ liệt kê, giờ bạn thấy rõ nguyên nhân:

| Handler làm gì | `derived` sẽ | Vì sao |
|---|---|---|
| return giá trị thường | fulfilled với giá trị đó | resolve với non-thenable thì fulfill |
| return một Promise | chờ Promise đó, lấy kết quả của nó | resolve với thenable thì adopt |
| ném lỗi | rejected với lỗi đó | reaction job bắt exception và reject |
| không return gì | fulfilled với `undefined` | hàm JS không return thì trả `undefined` |

Hệ quả: một chuỗi `.then().then().then()` thực chất là **một danh sách liên kết các Promise**, mỗi Promise được quyết định bởi handler của mắt xích trước. Đó cũng là lý do `.then(B)` viết liền sau `.then(A)` không chạy B ngay: B gắn vào `derived` của A, và `derived` đó chỉ settle sau khi A chạy xong.

Theo dõi chuỗi dưới đây. Giả sử `fetchUser()` trả về Promise `p0` fulfill với `{ id: 1 }` sau 100ms, và `fetchProfile` trả về Promise fulfill với `'profile-1'` sau 50ms nữa.
:::
:::en
## 4. `.then` inside: every call creates a new promise

`p.then(onFulfilled, onRejected)` looks like it merely "registers a callback", but it does more:

1. Create a **new promise** (call it `derived`) along with its resolve/reject pair. This is what `.then` returns.
2. Bundle `onFulfilled` with `derived`'s resolve/reject into a **fulfill reaction**, and likewise `onRejected` into a **reject reaction**. If a handler isn't a function (omitted, or a value passed by mistake), the reaction is marked pass-through.
3. Look at `p`'s current state:
   - `pending`: append both reactions to `p`'s lists and wait.
   - `fulfilled`: immediately queue a job for the fulfill reaction with `p`'s value.
   - `rejected`: immediately queue a job for the reject reaction with `p`'s reason.
4. Set `p.[[PromiseIsHandled]] = true`.
5. Return `derived`.

When a **reaction job** runs (in a microtask turn), it decides `derived`'s fate:

1. If the handler is pass-through: a fulfill reaction resolves `derived` with the same value; a reject reaction rejects `derived` with the same reason. The outcome "falls through" untouched to the next promise.
2. Otherwise, call the handler with the value/reason.
   - The handler **returns** `v` normally: call `derived`'s `resolve(v)`, which runs the resolve algorithm from section 3. If `v` is a thenable, `derived` waits for it.
   - The handler **throws** `e`: reject `derived` with `e`.

These two algorithms produce the four chaining rules people usually just memorize; now you can see where they come from:

| Handler does | `derived` becomes | Why |
|---|---|---|
| returns a plain value | fulfilled with it | resolving with a non-thenable fulfills |
| returns a promise | waits for it, adopts its result | resolving with a thenable adopts |
| throws | rejected with that error | the reaction job catches and rejects |
| returns nothing | fulfilled with `undefined` | a JS function without return yields `undefined` |

Consequence: a `.then().then().then()` chain is really **a linked list of promises**, each decided by the handler of the link before it. That's also why `.then(B)` written right after `.then(A)` doesn't run B immediately: B is attached to A's `derived`, which only settles after A has run.

Follow the chain below. Assume `fetchUser()` returns promise `p0`, which fulfills with `{ id: 1 }` after 100ms, and `fetchProfile` returns a promise that fulfills with `'profile-1'` 50ms later.
:::

```js
const p1 = fetchUser()                          // p0 inside; p1 is p0 here
const p2 = p1.then((user) => fetchProfile(user.id)) // handler returns a promise
const p3 = p2.then((profile) => profile.toUpperCase())
const p4 = p3.then((text) => { console.log(text) }) // returns nothing
```

:::vi
| Thời điểm | Sự kiện | p1 | p2 | p3 | p4 |
|---|---|---|---|---|---|
| 0ms (đồng bộ) | ba lệnh `.then` chạy, mỗi lệnh tạo một Promise và gắn reaction | pending | pending | pending | pending |
| 100ms | `p1` fulfill, xếp job cho handler của `p2` | fulfilled `{id:1}` | pending | pending | pending |
| 100ms (microtask) | handler 1 chạy, return Promise `q`; `p2` bị khóa vào `q` | fulfilled | pending (theo `q`) | pending | pending |
| 150ms | `q` fulfill với `'profile-1'`, qua job adopt, `p2` fulfill | fulfilled | fulfilled `'profile-1'` | pending | pending |
| 150ms (microtask) | handler 2 chạy, return `'PROFILE-1'` | fulfilled | fulfilled | fulfilled `'PROFILE-1'` | pending |
| 150ms (microtask) | handler 3 chạy, log, return `undefined` | fulfilled | fulfilled | fulfilled | fulfilled `undefined` |

Để ý dòng thứ ba: `p2` không fulfill với *object Promise* `q`, mà chờ và lấy giá trị bên trong `q`. Một Promise **không bao giờ** fulfill với một thenable; đó là lý do không tồn tại "Promise lồng Promise" trong JavaScript.
:::
:::en
| Time | Event | p1 | p2 | p3 | p4 |
|---|---|---|---|---|---|
| 0ms (sync) | three `.then` calls run, each creates a promise and attaches reactions | pending | pending | pending | pending |
| 100ms | `p1` fulfills, queues a job for `p2`'s handler | fulfilled `{id:1}` | pending | pending | pending |
| 100ms (microtask) | handler 1 runs, returns promise `q`; `p2` locks onto `q` | fulfilled | pending (following `q`) | pending | pending |
| 150ms | `q` fulfills with `'profile-1'`; via the adopt job, `p2` fulfills | fulfilled | fulfilled `'profile-1'` | pending | pending |
| 150ms (microtask) | handler 2 runs, returns `'PROFILE-1'` | fulfilled | fulfilled | fulfilled `'PROFILE-1'` | pending |
| 150ms (microtask) | handler 3 runs, logs, returns `undefined` | fulfilled | fulfilled | fulfilled | fulfilled `undefined` |

Note row three: `p2` does not fulfill with the *promise object* `q`; it waits and takes the value inside `q`. A promise **never** fulfills with a thenable, which is why there is no such thing as a "promise of a promise" in JavaScript.
:::

:::vi
## 5. Lỗi lan truyền qua chuỗi như thế nào

Bây giờ áp dụng quy tắc pass-through vào trường hợp lỗi. `.catch(fn)` không có gì đặc biệt: nó **chính là** `.then(undefined, fn)`. Còn `.then(fn)` chỉ có fulfill handler, nên reject reaction của nó là pass-through.

Vậy khi một Promise trong chuỗi bị reject, lý do lỗi đi qua từng mắt xích: mỗi `.then(fn)` không có reject handler sẽ reject Promise của mình với **cùng lý do**, cho tới khi gặp một mắt xích có reject handler. Handler đó chạy, và kết quả của nó quyết định phần còn lại: return bình thường thì chuỗi **trở lại trạng thái thành công**; ném lỗi (hoặc ném lại) thì lỗi tiếp tục trôi.

Đi qua ví dụ dưới đây. Giả sử `step2` ném `Error('boom')`.
:::
:::en
## 5. How errors propagate through a chain

Now apply the pass-through rule to failures. `.catch(fn)` is nothing special: it **is** `.then(undefined, fn)`. And `.then(fn)` has only a fulfill handler, so its reject reaction is pass-through.

So when a promise in the chain rejects, the reason travels down link by link: each `.then(fn)` without a reject handler rejects its own promise with **the same reason**, until it reaches a link that has a reject handler. That handler runs, and what it does decides the rest: returning normally puts the chain **back on the success track**; throwing (or rethrowing) sends the error further down.

Walk through the example below. Assume `step2` throws `Error('boom')`.
:::

```js
start()                         // p0: fulfilled with 1
  .then(step1)                  // p1
  .then(step2)                  // p2: step2 throws Error('boom')
  .then(step3)                  // p3: skipped
  .catch((err) => {             // p4: handles it
    report(err)
    return 'fallback'
  })
  .then((v) => console.log(v))  // p5: logs 'fallback'
  .finally(() => setLoading(false)) // p6
```

:::vi
| Mắt xích | Handler chạy? | Kết quả Promise của mắt xích |
|---|---|---|
| `then(step1)` | có | fulfilled với kết quả step1 |
| `then(step2)` | có, ném lỗi | **rejected** `boom` |
| `then(step3)` | không (pass-through) | rejected `boom` (chuyển tiếp) |
| `catch(...)` | có, return `'fallback'` | **fulfilled** `'fallback'` |
| `then(log)` | có | fulfilled `undefined` |
| `finally(...)` | có | fulfilled `undefined` (giữ nguyên kết quả trước đó) |

Sơ đồ dưới đây cho thấy hai "đường ray": đường thành công và đường lỗi. `.then` chỉ có handler ở đường thành công, `.catch` chỉ có handler ở đường lỗi, và mỗi handler có thể chuyển sang đường kia.

Ba chi tiết hay bị hỏi:

- **`.then(onOk, onErr)` khác `.then(onOk).catch(onErr)`.** Ở dạng thứ nhất, hai handler gắn vào **cùng** một Promise, nên `onErr` **không** bắt được lỗi do chính `onOk` ném ra. Ở dạng thứ hai, `.catch` gắn vào Promise do `.then(onOk)` trả về, nên nó bắt được cả lỗi của Promise gốc lẫn lỗi trong `onOk`.
- **`.finally(fn)`** gọi `fn` không tham số, dù thành công hay thất bại, rồi **giữ nguyên** kết quả trước đó (value hoặc reason trôi tiếp). Nếu `fn` return một Promise, chuỗi chờ Promise đó xong rồi mới đi tiếp. Ngoại lệ duy nhất: nếu `fn` ném lỗi hoặc trả về Promise bị reject, lỗi mới đó thay thế kết quả cũ.
- **Ném giá trị không phải `Error`** (`throw 'oops'`, `reject('fail')`) vẫn hợp lệ nhưng mất stack trace. Luôn reject bằng `Error` để debug được.
:::
:::en
| Link | Handler runs? | That link's promise |
|---|---|---|
| `then(step1)` | yes | fulfilled with step1's result |
| `then(step2)` | yes, throws | **rejected** `boom` |
| `then(step3)` | no (pass-through) | rejected `boom` (forwarded) |
| `catch(...)` | yes, returns `'fallback'` | **fulfilled** `'fallback'` |
| `then(log)` | yes | fulfilled `undefined` |
| `finally(...)` | yes | fulfilled `undefined` (keeps the previous result) |

The diagram below shows the two "tracks": success and error. `.then` only has a handler on the success track, `.catch` only on the error track, and each handler can switch tracks.

Three details interviewers like:

- **`.then(onOk, onErr)` is not `.then(onOk).catch(onErr)`.** In the first form both handlers attach to the **same** promise, so `onErr` does **not** catch an error thrown by `onOk` itself. In the second form, `.catch` attaches to the promise returned by `.then(onOk)`, so it catches both the original rejection and errors thrown inside `onOk`.
- **`.finally(fn)`** calls `fn` with no arguments on success or failure, then **passes the previous result through** unchanged (the value or reason continues). If `fn` returns a promise, the chain waits for it before moving on. The one exception: if `fn` throws or returns a rejected promise, that new error replaces the old result.
- **Throwing non-`Error` values** (`throw 'oops'`, `reject('fail')`) is legal but loses the stack trace. Always reject with an `Error` so it can be debugged.
:::

```mermaid
flowchart LR
    S0["start: fulfilled"] --> S1["then step1: ok"]
    S1 --> S2["then step2: throws"]
    S2 -. "rejected boom" .-> E3["then step3: skipped, pass-through"]
    E3 -. "rejected boom" .-> C4["catch: returns fallback"]
    C4 --> S5["then log: ok"]
    S5 --> F6["finally: result passes through"]
```

:::vi
## 6. Unhandled rejection: engine phát hiện lỗi bị bỏ quên ra sao

Với code đồng bộ, exception không ai bắt sẽ hiện lên console. Với Promise, lỗi được *lưu* trong `[[PromiseResult]]`, nên nếu không ai gắn handler, nó có thể biến mất im lặng. Để tránh điều đó, engine và môi trường chủ phối hợp như sau:

1. Khi một Promise bị reject mà `[[PromiseIsHandled]]` là `false`, engine báo cho môi trường chủ: "Promise này vừa reject mà chưa có ai xử lý".
2. Môi trường chủ **không báo lỗi ngay**, vì handler có thể được gắn ngay sau đó trong cùng đoạn code đồng bộ. Trình duyệt đưa Promise vào một danh sách chờ và chỉ kiểm tra lại sau khi microtask queue được xả xong.
3. Nếu đến lúc kiểm tra mà vẫn chưa có handler, trình duyệt phát sự kiện **`unhandledrejection`** trên `window` và in lỗi ra console.
4. Nếu sau đó mới có người gắn `.catch`, engine báo lại "Promise này đã được xử lý", và trình duyệt phát sự kiện **`rejectionhandled`**.

Node.js cũng theo dõi tương tự. Từ Node 15, chế độ mặc định là coi unhandled rejection như một exception không được bắt: **process bị dừng**. Đây là lý do một `fetch` quên `catch` trong script Node có thể làm sập cả server.

Hệ quả thực tế:

- Mỗi chuỗi Promise phải kết thúc bằng một chỗ xử lý lỗi, hoặc được `await` bên trong `try/catch`, hoặc được return lên cho nơi gọi xử lý.
- "Bắn rồi quên" (gọi một hàm async mà không `await`, không `.catch`) là nguồn unhandled rejection phổ biến nhất.
- Gắn handler **muộn** (ví dụ trong một `setTimeout`) vẫn khiến cảnh báo xuất hiện trước, vì lúc kiểm tra chưa có handler.
- Nên có một listener `unhandledrejection` toàn cục làm lưới an toàn, gửi lỗi lên công cụ giám sát. Nó không thay thế cho việc xử lý lỗi đúng chỗ.
:::
:::en
## 6. Unhandled rejections: how forgotten errors are detected

With synchronous code, an uncaught exception shows up in the console. With Promises, the error is *stored* in `[[PromiseResult]]`, so if nobody attaches a handler it could vanish silently. To prevent that, the engine and host cooperate:

1. When a promise rejects while `[[PromiseIsHandled]]` is `false`, the engine tells the host: "this promise just rejected and nobody is handling it".
2. The host **doesn't report immediately**, since a handler may be attached right after in the same synchronous code. The browser puts the promise on a pending list and only checks again after the microtask queue has been drained.
3. If there's still no handler at check time, the browser fires an **`unhandledrejection`** event on `window` and logs the error to the console.
4. If someone attaches a `.catch` later, the engine reports "this promise is now handled", and the browser fires a **`rejectionhandled`** event.

Node.js tracks this too. Since Node 15, the default mode treats an unhandled rejection like an uncaught exception: **the process exits**. That's why one `fetch` with a missing `catch` in a Node script can take down a whole server.

Practical consequences:

- Every promise chain must end in error handling, or be `await`ed inside `try/catch`, or be returned to a caller that handles it.
- "Fire and forget" (calling an async function with no `await` and no `.catch`) is the most common source of unhandled rejections.
- Attaching a handler **late** (e.g. inside a `setTimeout`) still triggers the warning first, because there was no handler at check time.
- Keep a global `unhandledrejection` listener as a safety net that reports to your monitoring tool. It doesn't replace handling errors where they belong.
:::

```js
// Safety net: report anything that slipped through
window.addEventListener('unhandledrejection', (event) => {
  reportError(event.reason) // send to your monitoring service
})

// ❌ Fire and forget: if save() rejects, nobody handles it
function onClick() {
  save(form)
}

// ✅ Handle where you can act on it
async function onClickSafe() {
  try {
    await save(form)
  } catch (err) {
    showToast('Save failed')
    reportError(err)
  }
}

// ⚠️ try/catch cannot catch a promise you didn't await
try {
  save(form)        // the rejection happens later, after try has exited
} catch (err) {}    // never runs for async failures
```

:::vi
## 7. async/await được dịch ngược thành Promise ra sao

`async/await` không thêm khả năng mới nào vào ngôn ngữ; mọi thứ nó làm đều viết lại được bằng Promise. Cách dễ hình dung nhất: một hàm `async` là một **hàm có thể tạm dừng** (giống generator), cộng với một "bộ điều khiển" tự động nối từng `await` bằng `.then`.

Khi gọi một hàm `async`, theo thứ tự:

1. Engine tạo một Promise kết quả (gọi là `resultPromise`) cùng cặp resolve/reject.
2. Thân hàm bắt đầu chạy **đồng bộ** trên call stack hiện tại, như hàm thường.
3. Gặp `await expr`:
   1. Tính `expr`, rồi chuyển nó thành Promise (tương đương `Promise.resolve(expr)`; nếu đã là Promise gốc thì dùng luôn, nếu là thenable thì được adopt).
   2. Gắn reaction lên Promise đó: "khi fulfilled thì tiếp tục hàm với giá trị; khi rejected thì tiếp tục hàm bằng cách **ném** lý do tại vị trí `await`".
   3. **Lưu lại** toàn bộ trạng thái hàm (biến cục bộ, vị trí đang dừng), rời khỏi call stack, trả quyền điều khiển cho nơi gọi. Lần `await` đầu tiên, nơi gọi nhận `resultPromise` (đang pending).
4. Khi Promise được chờ settle, reaction job chạy ở lượt microtask, khôi phục hàm và chạy tiếp tới `await` kế tiếp hoặc tới cuối hàm.
5. `return v` thì gọi `resolve(v)` của `resultPromise` (nên return một Promise thì `resultPromise` sẽ adopt nó). Exception không bắt trong thân hàm thì gọi `reject(e)`.

Từ đó suy ra các hành vi quan trọng:

- Hàm async **luôn trả Promise**, kể cả khi nó ném lỗi ngay dòng đầu. Lỗi đó không ném ra ở nơi gọi mà thành Promise bị reject.
- `await` **không chặn luồng chính**. Nó chỉ tạm dừng *hàm này*; event loop tiếp tục chạy việc khác.
- `await` một Promise bị reject sẽ **ném** ngay tại dòng đó, vì vậy `try/catch` bao quanh `await` hoạt động như với code đồng bộ.
- `await` trên giá trị thường (`await 5`) vẫn tạm dừng hàm ít nhất một lượt microtask.
- `await` chỉ dùng được trong hàm `async`, hoặc ở top-level của **ES module** (top-level await; xem [Module](#/frontend/junior/es-modules)).

Đoạn code dưới đây viết cùng một hàm theo hai cách để thấy sự tương đương. Bảng sau đó theo dõi lời gọi `loadName(1)` khi `getUser` mất 100ms.
:::
:::en
## 7. How async/await desugars into Promises

`async/await` adds no new capability to the language; everything it does can be rewritten with Promises. The easiest mental model: an `async` function is a **pausable function** (like a generator), plus a "driver" that automatically links each `await` with `.then`.

When you call an `async` function, in order:

1. The engine creates a result promise (call it `resultPromise`) with its resolve/reject pair.
2. The body starts running **synchronously** on the current call stack, like a normal function.
3. On `await expr`:
   1. Evaluate `expr` and turn it into a promise (equivalent to `Promise.resolve(expr)`: a native promise is used as is, a thenable gets adopted).
   2. Attach reactions to that promise: "when fulfilled, resume the function with the value; when rejected, resume it by **throwing** the reason at the `await`".
   3. **Save** the function's whole state (locals, where it paused), leave the call stack, and return control to the caller. On the first `await`, the caller receives `resultPromise` (still pending).
4. When the awaited promise settles, the reaction job runs in a microtask turn, restores the function and runs it to the next `await` or to the end.
5. `return v` calls `resultPromise`'s `resolve(v)` (so returning a promise makes `resultPromise` adopt it). An exception not caught in the body calls `reject(e)`.

The important behaviors follow directly:

- An async function **always returns a promise**, even if it throws on its first line. That error doesn't throw at the call site; it becomes a rejected promise.
- `await` **does not block the main thread**. It only pauses *this function*; the event loop keeps running other work.
- Awaiting a rejected promise **throws** right on that line, which is why `try/catch` around `await` works just like with sync code.
- Awaiting a plain value (`await 5`) still pauses the function for at least one microtask turn.
- `await` only works inside `async` functions, or at the top level of an **ES module** (top-level await; see [Modules](#/frontend/junior/es-modules)).

The code below writes the same function both ways so you can see the equivalence. The table after it traces the call `loadName(1)` when `getUser` takes 100ms.
:::

```js
// async/await version
async function loadName(id) {
  console.log('start')               // sync, runs during the call
  try {
    const user = await getUser(id)   // pause #1
    return user.name.toUpperCase()   // resolves resultPromise
  } catch (err) {
    return 'unknown'                 // rejection of getUser lands here
  }
}

// Roughly equivalent Promise version
function loadNamePromise(id) {
  return new Promise((resolve) => {
    console.log('start')
    Promise.resolve(getUser(id))
      .then((user) => resolve(user.name.toUpperCase()))
      .catch(() => resolve('unknown'))
  })
}

const result = loadName(1)
console.log('after call', result)    // Promise { <pending> }
```

:::vi
| Thời điểm | Call stack | Trạng thái `loadName` | `resultPromise` | Console |
|---|---|---|---|---|
| 0ms | `loadName` | chạy đồng bộ | pending | `start` |
| 0ms | `loadName` gọi `getUser` | gặp `await`, lưu trạng thái, rời stack | pending | |
| 0ms | script chính | không có trên stack | pending | `after call Promise {<pending>}` |
| 0–100ms | rảnh, xử lý việc khác | đang treo, chờ Promise của `getUser` | pending | |
| 100ms (microtask) | `loadName` được khôi phục | `user` có giá trị, chạy `return` | **fulfilled** `'AN'` | |

Nếu `getUser` reject, ở dòng cuối hàm được khôi phục bằng cách **ném** lỗi tại `await`, nhảy vào `catch`, return `'unknown'`, và `resultPromise` vẫn fulfilled.

Một bẫy liên quan: **`return promise` và `return await promise` trong `try`**. Nếu viết `try { return fetchData() } catch {}`, hàm return ngay một Promise chưa xong, rời khỏi khối `try`; khi Promise đó reject, `catch` không còn tác dụng và lỗi đi thẳng ra `resultPromise`. Viết `return await fetchData()` thì hàm chờ ngay trong `try`, nên `catch` bắt được. Ngoài khối `try`, hai cách cho kết quả như nhau.
:::
:::en
| Time | Call stack | `loadName` state | `resultPromise` | Console |
|---|---|---|---|---|
| 0ms | `loadName` | running synchronously | pending | `start` |
| 0ms | `loadName` calls `getUser` | hits `await`, saves state, leaves the stack | pending | |
| 0ms | main script | not on the stack | pending | `after call Promise {<pending>}` |
| 0–100ms | idle, other work runs | suspended, waiting on `getUser`'s promise | pending | |
| 100ms (microtask) | `loadName` restored | `user` has a value, runs `return` | **fulfilled** `'AN'` | |

If `getUser` rejects, in the last row the function is resumed by **throwing** the error at the `await`, jumps into `catch`, returns `'unknown'`, and `resultPromise` still fulfills.

A related trap: **`return promise` vs `return await promise` inside `try`**. With `try { return fetchData() } catch {}`, the function immediately returns an unfinished promise and leaves the `try` block; when that promise rejects, the `catch` no longer applies and the error goes straight to `resultPromise`. With `return await fetchData()` the function waits inside the `try`, so `catch` catches it. Outside a `try` block, both behave the same.
:::

:::vi
## 8. Tuần tự hay song song: Promise bắt đầu chạy khi nào?

Điều quan trọng cần nhớ: **Promise không "chạy" công việc**. Công việc (request mạng, timer) bắt đầu ngay khi bạn **gọi hàm** tạo ra Promise. Promise chỉ là cái hộp chờ kết quả. `await` cũng không khởi động gì cả, nó chỉ chờ.

Vì vậy thời điểm bạn *gọi hàm* quyết định tuần tự hay song song:

- `const a = await fetchA(); const b = await fetchB()`: `fetchB` chỉ được **gọi** sau khi `a` có kết quả. Tổng thời gian khoảng `tA + tB`.
- `const pa = fetchA(); const pb = fetchB(); await pa; await pb`: cả hai request đã bay đi từ đầu. Tổng thời gian khoảng `max(tA, tB)`.
- `await Promise.all([fetchA(), fetchB()])`: tương tự cách hai, nhưng gọn hơn và an toàn hơn. Ở cách hai, nếu `pb` reject trong lúc vẫn đang `await pa`, `pb` chưa có handler nên có thể bị báo unhandled rejection; `Promise.all` gắn handler cho tất cả ngay lập tức.

Sơ đồ dưới đây so sánh hai cách trên cùng một trục thời gian. Chỉ dùng tuần tự khi bước sau thực sự cần kết quả bước trước (ví dụ cần `user.id` để lấy đơn hàng).

**`await` trong `forEach` không chờ.** `forEach` gọi callback, nhận về một Promise (vì callback là hàm async), và **bỏ qua** nó. Vòng lặp kết thúc ngay sau khi các callback chạy tới `await` đầu tiên. Dùng `for...of` khi muốn tuần tự, `Promise.all(items.map(...))` khi muốn song song.

**Song song có giới hạn.** `Promise.all` cho 1.000 request cùng lúc có thể làm quá tải server, bị rate limit, hoặc nghẽn ở trình duyệt (trình duyệt giới hạn số kết nối đồng thời tới một host với HTTP/1.1). Giải pháp là một "pool" giữ tối đa N request đang chạy, như hàm `mapWithLimit` ở câu hỏi phỏng vấn bên dưới.
:::
:::en
## 8. Sequential or parallel: when does a promise start?

The key fact: **a promise doesn't "run" the work**. The work (network request, timer) starts the moment you **call the function** that creates the promise. The promise is just a box waiting for the result. `await` doesn't start anything either; it only waits.

So when you *call the function* decides sequential versus parallel:

- `const a = await fetchA(); const b = await fetchB()`: `fetchB` is only **called** after `a` has a result. Total time is about `tA + tB`.
- `const pa = fetchA(); const pb = fetchB(); await pa; await pb`: both requests are in flight from the start. Total time is about `max(tA, tB)`.
- `await Promise.all([fetchA(), fetchB()])`: same as the second, but shorter and safer. In the second form, if `pb` rejects while you're still awaiting `pa`, `pb` has no handler yet and may be reported as an unhandled rejection; `Promise.all` attaches handlers to all of them immediately.

The diagram below compares both on the same timeline. Only go sequential when the next step genuinely needs the previous result (e.g. you need `user.id` to fetch orders).

**`await` inside `forEach` doesn't wait.** `forEach` calls the callback, gets back a promise (the callback is async), and **ignores** it. The loop finishes as soon as every callback reaches its first `await`. Use `for...of` for sequential, `Promise.all(items.map(...))` for parallel.

**Bounded parallelism.** `Promise.all` over 1,000 requests at once can overload the server, hit rate limits, or queue up in the browser (browsers cap concurrent connections per host over HTTP/1.1). The fix is a "pool" that keeps at most N requests in flight, like `mapWithLimit` in the interview questions below.
:::

```mermaid
sequenceDiagram
    participant C as "Async function"
    participant A as "API A (100ms)"
    participant B as "API B (100ms)"
    Note over C,B: Sequential, about 200ms
    C->>A: call fetchA
    A-->>C: response A at 100ms
    C->>B: call fetchB only now
    B-->>C: response B at 200ms
    Note over C,B: Parallel with Promise.all, about 100ms
    C->>A: call fetchA
    C->>B: call fetchB right away
    A-->>C: response A at 100ms
    B-->>C: response B at 100ms
```

```js
// ❌ Sequential by accident: total ≈ tA + tB
async function loadSlow() {
  const user = await fetchUser()
  const settings = await fetchSettings()
  return { user, settings }
}

// ✅ Parallel: total ≈ max(tA, tB)
async function loadFast() {
  const [user, settings] = await Promise.all([fetchUser(), fetchSettings()])
  return { user, settings }
}

// ❌ forEach ignores the promises returned by an async callback
ids.forEach(async (id) => {
  await save(id)
})
console.log('done?') // runs before any save finishes

// ✅ Sequential on purpose (each save needs the previous one to finish)
for (const id of ids) {
  await save(id)
}

// ✅ Parallel
await Promise.all(ids.map((id) => save(id)))
```

:::vi
## 9. Các combinator: all, allSettled, race, any và cách chúng hoạt động

Cả bốn hàm đều nhận một iterable, gọi `Promise.resolve` trên từng phần tử (nên truyền giá trị thường cũng được), gắn handler vào từng cái, và trả về **một** Promise mới. Khác nhau ở chỗ khi nào Promise mới settle.

Hiểu `Promise.all` từ bên trong giúp trả lời hầu hết câu hỏi về combinator. Thuật toán, đơn giản hóa:

1. Tạo Promise kết quả, một mảng `values` rỗng và một bộ đếm `remaining`.
2. Với phần tử thứ `i`: `Promise.resolve(item).then(onOk_i, rejectResult)`, tăng `remaining`.
   - `onOk_i(v)` ghi `values[i] = v` (theo **vị trí đầu vào**, không theo thứ tự xong), giảm `remaining`; nếu về 0 thì fulfill Promise kết quả với `values`.
   - `rejectResult` là hàm reject của Promise kết quả. Cái reject **đầu tiên** thắng; các lần gọi sau bị bỏ qua nhờ cờ `alreadyResolved`.
3. Nếu iterable rỗng, fulfill ngay với `[]`.

Từ thuật toán, các tính chất tự hiện ra: kết quả giữ đúng thứ tự đầu vào dù cái nào xong trước; fail-fast vì chỉ cần một lần gọi `rejectResult`; và **các Promise còn lại vẫn chạy tiếp** sau khi `all` đã reject, vì không có gì báo cho chúng dừng. Promise không có cơ chế hủy; muốn hủy request thật sự phải dùng `AbortController` (xem [Gọi API](#/frontend/junior/fetch-api)).
:::
:::en
## 9. The combinators: all, allSettled, race, any and how they work

All four take an iterable, call `Promise.resolve` on each element (so plain values are fine), attach handlers to each, and return **one** new promise. They differ in when that promise settles.

Understanding `Promise.all` from the inside answers most combinator questions. The algorithm, simplified:

1. Create the result promise, an empty `values` array and a `remaining` counter.
2. For element `i`: `Promise.resolve(item).then(onOk_i, rejectResult)`, and increment `remaining`.
   - `onOk_i(v)` stores `values[i] = v` (by **input position**, not completion order), decrements `remaining`, and when it hits 0 fulfills the result promise with `values`.
   - `rejectResult` is the result promise's reject function. The **first** rejection wins; later calls are ignored thanks to the `alreadyResolved` flag.
3. If the iterable is empty, fulfill immediately with `[]`.

The properties fall out of the algorithm: results keep input order no matter which finishes first; it's fail-fast because a single call to `rejectResult` is enough; and **the remaining promises keep running** after `all` has rejected, because nothing tells them to stop. Promises have no cancellation; to really cancel a request you need `AbortController` (see [Calling APIs](#/frontend/junior/fetch-api)).
:::

| Hàm / Method | Fulfilled khi / Fulfils when | Rejected khi / Rejects when | Iterable rỗng / Empty input |
|---|---|---|---|
| `Promise.all` | tất cả fulfilled; mảng kết quả theo thứ tự đầu vào / all fulfil; results in input order | **ngay khi một cái** reject (fail-fast) / as soon as **one** rejects | fulfilled `[]` |
| `Promise.allSettled` | khi tất cả settled; mảng `{status, value}` hoặc `{status, reason}` / when all settle | không bao giờ / never | fulfilled `[]` |
| `Promise.race` | cái **đầu tiên settled** là fulfilled / the **first to settle** fulfils | cái đầu tiên settled là rejected / the first to settle rejects | pending mãi mãi / pending forever |
| `Promise.any` | cái **đầu tiên fulfilled** / the **first to fulfil** | tất cả reject, lỗi là `AggregateError` / all reject, with `AggregateError` | rejected `AggregateError` |

:::vi
Trình tự của `Promise.all([A, B, C])` khi B reject trước khi A và C xong được minh họa trong sơ đồ dưới đây: kết quả đã reject từ lúc B lỗi, nhưng A và C vẫn chạy hết.

Chọn hàm nào:

- Cần tất cả, thiếu một là vô nghĩa (ví dụ trang chi tiết cần cả sản phẩm lẫn giá): `all`.
- Hiện từng phần, cái nào lỗi thì báo riêng (ví dụ dashboard nhiều widget): `allSettled`.
- Đặt timeout cho một thao tác: `race` với một Promise reject sau N mili-giây. Lưu ý `race` chỉ *thôi chờ*, request gốc vẫn chạy, nên với `fetch` hãy dùng `AbortSignal` để thực sự dừng.
- Lấy nguồn nào trả lời thành công trước (nhiều mirror, nhiều CDN): `any`. Khác `race` ở chỗ một nguồn lỗi nhanh không làm cả nhóm thất bại.

`allSettled` (ES2020) và `any` (ES2021) mới hơn `all` và `race`; với trình duyệt rất cũ có thể cần polyfill.
:::
:::en
The sequence for `Promise.all([A, B, C])` when B rejects before A and C finish is shown in the diagram below: the result rejects the moment B fails, but A and C still run to completion.

Which to choose:

- You need everything and partial results are useless (e.g. a detail page needing both product and price): `all`.
- Show what you can and report failures individually (e.g. a dashboard of widgets): `allSettled`.
- A timeout for an operation: `race` against a promise that rejects after N milliseconds. Note `race` only *stops waiting*; the original request keeps going, so with `fetch` use an `AbortSignal` to actually stop it.
- Take whichever source succeeds first (several mirrors or CDNs): `any`. Unlike `race`, one source failing fast doesn't fail the whole group.

`allSettled` (ES2020) and `any` (ES2021) are newer than `all` and `race`; very old browsers may need a polyfill.
:::

```mermaid
sequenceDiagram
    participant Caller
    participant All as "Promise.all"
    participant A
    participant B
    participant C
    Caller->>All: Promise.all with A, B, C
    All->>A: attach then
    All->>B: attach then
    All->>C: attach then
    B-->>All: rejects with error
    All-->>Caller: rejects immediately with B's error
    A-->>All: fulfills later, ignored
    C-->>All: fulfills later, ignored
    Note over A,C: A and C were never cancelled
```

```js
// A minimal Promise.all, to show the mechanism
function promiseAll(items) {
  return new Promise((resolve, reject) => {
    const values = []
    let remaining = 0
    let index = 0
    for (const item of items) {
      const i = index++
      remaining++
      Promise.resolve(item).then((v) => {
        values[i] = v                 // keep input order
        if (--remaining === 0) resolve(values)
      }, reject)                      // first rejection wins
    }
    if (remaining === 0) resolve(values) // empty input
  })
}

// Timeout via race: stops waiting, does not stop the work
function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

const results = await Promise.allSettled([loadSales(), loadUsers(), loadAlerts()])
results.forEach((r) => {
  if (r.status === 'fulfilled') renderWidget(r.value)
  else showWidgetError(r.reason)
})
```

:::vi
## 10. Lỗi hay gặp

- **Quên `return` trong `.then`.** Handler gọi một hàm async nhưng không return, nên `derived` fulfill ngay với `undefined`; chuỗi không chờ, và nếu Promise bên trong reject thì đó là unhandled rejection.
- **Quên `await`.** `const data = fetchData()` cho ra một Promise chứ không phải dữ liệu. `if (fetchData())` luôn đúng vì Promise là object truthy.
- **`try/catch` quanh Promise không được await.** Lỗi xảy ra sau khi khối `try` đã kết thúc.
- **`return promise` trong `try` thay vì `return await`.** `catch` của hàm không bắt được lỗi đó (mục 7).
- **`await` trong `forEach`, `map` không có `Promise.all`, hay `filter` với callback async.** `filter(async ...)` luôn giữ mọi phần tử, vì callback trả về Promise, mà Promise là truthy.
- **Nuốt lỗi.** `.catch(() => {})` khiến bug biến mất không dấu vết. Ít nhất hãy log, hoặc ném lại sau khi xử lý.
- **Bọc Promise thừa** (anti-pattern "explicit construction"): `new Promise((res) => fetch(url).then(res))`. Vừa thừa, vừa **làm mất lỗi**: nếu `fetch` reject, không ai gọi `reject`, Promise ngoài pending mãi mãi. Chỉ dùng `new Promise` khi bọc API kiểu callback.
- **Chạy tuần tự những việc độc lập**, làm trang chậm gấp nhiều lần.
- **Nghĩ `async` làm code chạy song song.** JavaScript vẫn đơn luồng. Async chỉ giúp không đứng chờ I/O; vòng lặp tính toán nặng trong hàm async vẫn làm đơ giao diện.
:::
:::en
## 10. Common mistakes

- **Forgetting `return` in `.then`.** The handler calls an async function but doesn't return it, so `derived` fulfills immediately with `undefined`; the chain doesn't wait, and if the inner promise rejects it becomes an unhandled rejection.
- **Forgetting `await`.** `const data = fetchData()` gives you a promise, not data. `if (fetchData())` is always true because a promise is a truthy object.
- **`try/catch` around a promise you didn't await.** The error happens after the `try` block has exited.
- **`return promise` inside `try` instead of `return await`.** The function's `catch` won't see that error (section 7).
- **`await` inside `forEach`, `map` without `Promise.all`, or `filter` with an async callback.** `filter(async ...)` keeps every element, because the callback returns a promise, and promises are truthy.
- **Swallowing errors.** `.catch(() => {})` makes bugs vanish without a trace. At least log, or rethrow after handling.
- **Wrapping promises unnecessarily** (the "explicit construction" anti-pattern): `new Promise((res) => fetch(url).then(res))`. It's redundant and it **loses errors**: if `fetch` rejects, nobody calls `reject`, so the outer promise stays pending forever. Only use `new Promise` to wrap callback-style APIs.
- **Running independent work sequentially**, making the page several times slower.
- **Thinking `async` makes code parallel.** JavaScript is still single-threaded. Async avoids idle waiting on I/O; a heavy computation loop in an async function still freezes the UI.
:::

```js
fetchUser()
  .then((user) => {
    fetchProfile(user.id) // ❌ not returned: chain doesn't wait, errors escape
  })
  .then((profile) => console.log(profile)) // undefined

fetchUser()
  .then((user) => fetchProfile(user.id)) // ✅ returned, so the chain waits
  .then((profile) => console.log(profile))
  .catch((err) => {
    console.error(err)
    return null // recovered: the next .then receives null
  })
  .finally(() => setLoading(false))

// ❌ filter with an async predicate keeps everything (promises are truthy)
const active = users.filter(async (u) => await isActive(u.id))

// ✅ resolve the checks first, then filter synchronously
const flags = await Promise.all(users.map((u) => isActive(u.id)))
const activeUsers = users.filter((_, i) => flags[i])
```

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Promise là gì, có những trạng thái nào? "Resolved" có phải là "fulfilled" không? / What is a Promise and what are its states? Is "resolved" the same as "fulfilled"?</summary>

:::vi
Promise là một object đại diện cho kết quả tương lai của một thao tác bất đồng bộ. Nó có ba trạng thái: pending, fulfilled, rejected; đã settled thì không đổi nữa. Bên trong nó giữ kết quả và hai danh sách handler; khi settle, mỗi handler thành một microtask job. "Resolved" không đồng nghĩa với "fulfilled": resolved nghĩa là số phận đã được khóa lại. Nếu tôi `resolve` bằng một Promise khác, Promise của tôi đã resolved nhưng vẫn pending cho tới khi Promise kia settle, rồi lấy đúng kết quả đó, có thể là rejected.
:::
:::en
A Promise is an object standing for the eventual result of an async operation. It has three states, pending, fulfilled and rejected, and never changes once settled. Internally it holds the result and two lists of handlers; on settling, each handler becomes a microtask job. "Resolved" isn't the same as "fulfilled": resolved means its fate is locked in. If I `resolve` with another promise, mine is resolved but still pending until the other settles, and then takes exactly that outcome, which could be a rejection.
:::

</details>

<details>
<summary>Q2. Đoán output / Predict the output</summary>

```js
async function f() {
  console.log(1)
  await null
  console.log(2)
}
console.log(3)
f().then(() => console.log(4))
Promise.resolve().then(() => console.log(5))
console.log(6)
```

:::vi
Đáp án: `3 1 6 2 5 4`.

Code đồng bộ in `3`, rồi gọi `f` in `1` (trước `await` là đồng bộ). `await null` xếp phần còn lại của `f` vào microtask queue và trả về Promise của `f`; `.then(4)` gắn vào Promise đó nhưng chưa xếp hàng vì nó còn pending. `5` được xếp microtask, rồi in `6`. Xả microtask: phần còn lại của `f` in `2`, hàm kết thúc nên Promise của nó fulfill và xếp `4` vào **cuối** hàng, sau `5`. Vì vậy in `5` rồi `4`.
:::
:::en
Answer: `3 1 6 2 5 4`.

Sync code prints `3`, then calling `f` prints `1` (everything before `await` is sync). `await null` queues the rest of `f` as a microtask and returns `f`'s promise; `.then(4)` attaches to it but isn't queued since that promise is still pending. `5` gets queued, and `6` prints. Draining microtasks: the rest of `f` prints `2`, the function finishes so its promise fulfills and queues `4` at the **end** of the queue, after `5`. So `5` prints, then `4`.
:::

</details>

<details>
<summary>Q3. Promise.all và Promise.allSettled khác nhau thế nào? Khi all reject thì các request khác ra sao? / Promise.all vs allSettled? What happens to the other requests when all rejects?</summary>

:::vi
`Promise.all` reject ngay khi có một Promise reject (lần reject đầu tiên thắng), và chỉ fulfill khi tất cả thành công, với mảng kết quả theo thứ tự đầu vào. `allSettled` luôn chờ tất cả xong và trả về `{status, value}` hoặc `{status, reason}` cho từng cái, không bao giờ reject. Khi `all` reject, các request còn lại **vẫn chạy tiếp** vì Promise không có cơ chế hủy; kết quả của chúng chỉ bị bỏ qua. Muốn dừng thật, tôi truyền cùng một `AbortSignal` cho tất cả các `fetch` và gọi `abort()` trong `catch`.
:::
:::en
`Promise.all` rejects as soon as one promise rejects (the first rejection wins) and only fulfills when all succeed, with results in input order. `allSettled` always waits for everything and returns `{status, value}` or `{status, reason}` for each; it never rejects. When `all` rejects, the other requests **keep running** because promises have no cancellation; their results are simply ignored. To actually stop them, I pass one shared `AbortSignal` to every `fetch` and call `abort()` in the `catch`.
:::

</details>

<details>
<summary>Q4. `.then(onOk, onErr)` khác `.then(onOk).catch(onErr)` thế nào? / How does `.then(onOk, onErr)` differ from `.then(onOk).catch(onErr)`?</summary>

:::vi
Ở dạng đầu, cả hai handler gắn vào cùng một Promise, nên `onErr` chỉ bắt được lỗi của Promise gốc; nếu chính `onOk` ném lỗi, lỗi đó làm reject Promise do `.then` trả về, và nếu không có gì phía sau thì thành unhandled rejection. Ở dạng sau, `.catch` gắn vào Promise mới do `.then(onOk)` trả về, nên nó bắt cả lỗi gốc (trượt qua nhờ pass-through) lẫn lỗi trong `onOk`. Dạng sau là lựa chọn mặc định; dạng đầu chỉ dùng khi tôi cố ý muốn xử lý riêng lỗi của bước trước mà không bắt lỗi của `onOk`.
:::
:::en
In the first form both handlers attach to the same promise, so `onErr` only catches the original promise's rejection; if `onOk` itself throws, that rejects the promise returned by `.then`, and with nothing after it, it's an unhandled rejection. In the second form, `.catch` attaches to the new promise returned by `.then(onOk)`, so it catches both the original error (passed through) and errors in `onOk`. The second form is the default choice; I'd use the first only when I deliberately want to handle the previous step's failure without catching `onOk`'s errors.
:::

</details>

<details>
<summary>Q5. Bạn có 100 ID cần gọi API. Làm thế nào cho nhanh mà không làm quá tải server? / You have 100 IDs to fetch. How do you make it fast without overloading the server?</summary>

:::vi
`for...of` với `await` thì an toàn nhưng chậm (tổng thời gian cộng dồn). `Promise.all` cho cả 100 cùng lúc thì nhanh nhưng có thể làm quá tải server hoặc bị rate limit. Cách cân bằng là **giới hạn số request đồng thời**: một pool N "worker", mỗi worker lấy ID tiếp theo khi xong việc, nên luôn có tối đa N request đang bay. Kết quả ghi theo index để giữ thứ tự. Nếu có thể, tốt nhất là đề xuất backend làm API batch nhận nhiều ID trong một request.
:::
:::en
`for...of` with `await` is safe but slow (times add up). `Promise.all` on all 100 is fast but can overload the server or hit rate limits. The balanced approach is **limiting concurrency**: a pool of N "workers", each taking the next ID when it finishes, so at most N requests are in flight. Results are stored by index to keep order. If possible, the best fix is asking the backend for a batch endpoint that accepts many IDs in one request.
:::

```js
async function mapWithLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++            // safe: no other code runs between read and increment
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
```

</details>

<details>
<summary>Q6. async/await có khác gì Promise không? Khi nào vẫn dùng .then? / Is async/await different from Promises? When would you still use .then?</summary>

:::vi
async/await không thay thế Promise mà được xây trên Promise: hàm async luôn trả về Promise, mỗi `await` tương đương gắn một `.then` rồi tạm dừng hàm cho tới khi Promise settle, và rejection biến thành exception ném tại chỗ `await`. Ưu điểm là đọc tuần tự, dùng được `try/catch`, vòng lặp, điều kiện bình thường, và stack trace thường dễ đọc hơn. Tôi vẫn dùng `.then` cho chuỗi ngắn một dòng, khi muốn gắn xử lý mà không tạm dừng hàm hiện tại, hoặc khi kết hợp với combinator như `Promise.all(items.map(...))`.
:::
:::en
async/await doesn't replace Promises; it's built on them: an async function always returns a promise, each `await` is like attaching a `.then` and pausing the function until the promise settles, and a rejection becomes an exception thrown at the `await`. The benefits are sequential-looking code with normal `try/catch`, loops and conditionals, and usually more readable stack traces. I still use `.then` for short one-line chains, when I want to attach a handler without pausing the current function, or alongside combinators like `Promise.all(items.map(...))`.
:::

</details>

:::vi
## 12. Tóm tắt

- Promise là máy trạng thái: pending → fulfilled hoặc rejected, chỉ một lần. Khi settle, mỗi handler đã đăng ký thành một microtask job; handler gắn sau đó được xếp hàng ngay.
- Executor chạy đồng bộ; cặp `resolve/reject` chia chung một cờ nên chỉ lần gọi đầu có tác dụng. "Resolved" là đã khóa số phận, chưa chắc đã fulfilled.
- `resolve(x)` với thenable sẽ adopt kết quả của `x` (qua một microtask); Promise không bao giờ fulfill với một Promise.
- Mỗi `.then/.catch` tạo **Promise mới**, được quyết định bởi handler: return thì fulfill (hoặc adopt), throw thì reject, thiếu handler thì kết quả trôi qua nguyên vẹn.
- Rejection không ai xử lý sẽ gây `unhandledrejection` (trình duyệt) hoặc dừng process (Node 15+). Luôn kết thúc chuỗi bằng xử lý lỗi.
- `async/await` là Promise + hàm tạm dừng được: luôn trả Promise, `await` ném lỗi khi rejected; dùng `return await` trong `try`.
- Công việc bắt đầu khi *gọi hàm*, không phải khi `await`. Việc độc lập dùng `Promise.all`; số lượng lớn thì giới hạn đồng thời; Promise không tự hủy, dùng `AbortController`.
:::
:::en
## 12. Summary

- A Promise is a state machine: pending → fulfilled or rejected, exactly once. On settling, every registered handler becomes a microtask job; handlers attached later are queued immediately.
- The executor runs synchronously; `resolve/reject` share one flag, so only the first call counts. "Resolved" means its fate is locked in, not necessarily fulfilled.
- `resolve(x)` with a thenable adopts `x`'s result (via a microtask); a promise never fulfills with a promise.
- Every `.then/.catch` creates a **new promise**, decided by the handler: return fulfills (or adopts), throw rejects, a missing handler passes the outcome through unchanged.
- An unhandled rejection fires `unhandledrejection` (browsers) or exits the process (Node 15+). Always end a chain with error handling.
- `async/await` is Promises plus pausable functions: always returns a promise, `await` throws on rejection; use `return await` inside `try`.
- Work starts when you *call the function*, not when you `await`. Independent work goes through `Promise.all`; large batches need a concurrency limit; promises can't cancel themselves, so use `AbortController`.
:::
