---
title_vi: Closure và từ khóa this
title_en: Closures and the this keyword
summary_vi: Closure giải thích vì sao một hàm "nhớ" được biến bên ngoài, còn this giải thích vì sao cùng một hàm lại thấy những object khác nhau. Bài này đi vào cơ chế bên dưới, gồm lexical environment, slot [[Environment]], cách tra cứu scope chain, binding riêng cho từng vòng lặp, cách engine xác định this tại lúc gọi, bind, arrow function và class field.
summary_en: Closures explain why a function "remembers" outer variables; this explains why the same function can see different objects. This article digs into the machinery underneath, covering lexical environments, the [[Environment]] slot, scope chain lookup, per-iteration loop bindings, how the engine picks this at call time, bind, arrow functions and class fields.
tags: javascript, closure, this, interview
---

:::vi
## 1. Vấn đề cần giải quyết

Hãy xem hai tình huống rất đời thường:

- Bạn viết một hàm `createCounter()` trả về một hàm khác. Hàm `createCounter` đã chạy xong từ lâu, vậy mà hàm con vẫn đọc và sửa được biến `count` của nó. Theo trực giác "biến cục bộ nằm trên stack, hàm return thì stack bị dọn", biến đó đáng lẽ phải "chết" rồi chứ?
- Bạn truyền `user.greet` vào `setTimeout` hoặc gán làm handler cho nút bấm, và đột nhiên `this.name` là `undefined`, dù chính hàm đó gọi kiểu `user.greet()` thì chạy đúng.

Cả hai đều xuất phát từ cách JavaScript quyết định **một hàm nhìn thấy những gì**. Có hai cơ chế khác nhau hoàn toàn:

- Với **biến**, câu trả lời là **lexical scope** và **closure**. Hàm thấy biến nào được quyết định bởi **vị trí hàm được viết** trong code, và được "đóng băng" ngay lúc hàm được tạo.
- Với **`this`**, câu trả lời là **cách hàm được gọi**. Cùng một hàm, gọi theo hai cách khác nhau sẽ có hai giá trị `this` khác nhau.

Nhầm lẫn giữa hai cơ chế này (nghĩ `this` cũng theo vị trí viết code, hoặc nghĩ closure chụp lại giá trị) là nguồn gốc của rất nhiều bug. Bài này đi từ những cấu trúc dữ liệu mà engine thực sự tạo ra, để bạn suy luận được kết quả thay vì học thuộc.

Bài này giả định bạn đã nắm scope và hoisting ở bài [scope, hoisting, var/let/const](#/frontend/fresher/js-scope-hoisting).
:::
:::en
## 1. The problem

Two everyday situations:

- You write `createCounter()` that returns another function. `createCounter` finished running long ago, yet the inner function can still read and update its `count` variable. By the intuition "locals live on the stack and the stack is cleaned up on return", shouldn't that variable be gone?
- You pass `user.greet` to `setTimeout` or use it as a click handler, and suddenly `this.name` is `undefined`, even though the very same function works fine when called as `user.greet()`.

Both come from how JavaScript decides **what a function can see**. There are two completely different mechanisms:

- For **variables**, the answer is **lexical scope** and **closures**. Which variables a function sees is decided by **where the function is written** in the source, and it's locked in the moment the function is created.
- For **`this`**, the answer is **how the function is called**. The same function called two different ways gets two different values of `this`.

Confusing the two (thinking `this` follows where code is written, or thinking a closure captures values) causes a lot of bugs. This article starts from the data structures the engine actually builds, so you can reason out the result instead of memorizing it.

This article assumes you know scope and hoisting from [scope, hoisting, var/let/const](#/frontend/fresher/js-scope-hoisting).
:::

:::vi
## 2. Lexical environment: bộ nhớ của một scope

Chuẩn ECMAScript mô tả scope bằng một cấu trúc gọi là **lexical environment** (môi trường từ vựng; trong chuẩn hiện tại gọi chung là *Environment Record*). Mỗi lexical environment có đúng hai thành phần:

1. **Environment record:** một bảng ánh xạ *tên biến → giá trị* của riêng scope đó. Ví dụ `{ count: 0 }`.
2. **Tham chiếu `outer`:** một con trỏ tới lexical environment bao ngoài. Môi trường toàn cục có `outer` là `null`.

Engine tạo lexical environment mới ở những thời điểm sau:

- **Khi chạy script hoặc module:** một môi trường toàn cục (global) hoặc môi trường module.
- **Mỗi lần gọi một hàm:** một *function environment* mới chứa tham số, biến `var`, `let`, `const` và hàm khai báo bên trong. Chú ý chữ **mỗi lần**: gọi `createCounter()` hai lần tạo ra hai môi trường độc lập.
- **Mỗi lần đi vào một block** `{ ... }` có khai báo `let`, `const` hoặc `class`: một *block environment*.

Các môi trường nối với nhau qua `outer` thành một chuỗi, gọi là **scope chain**. Điều quan trọng nhất: môi trường **là object nằm trên heap**, không phải một khung (frame) trên call stack. Call stack chỉ giữ execution context đang chạy, còn execution context đó *trỏ tới* môi trường. Khi hàm return, execution context bị pop khỏi stack, nhưng môi trường thì vẫn sống nếu còn thứ gì đó tham chiếu tới nó, giống mọi object khác. Đây chính là chìa khóa của closure.

(Về hiệu năng, engine thực tế như V8 không cấp phát mọi biến lên heap. Nó phân tích code trước, biến nào không bị hàm con nào dùng thì để trên stack cho nhanh, chỉ biến bị hàm con dùng mới được đưa vào một object "context" trên heap. Mô hình trong chuẩn vẫn là cách đúng để suy luận về kết quả.)
:::
:::en
## 2. Lexical environments: the memory of a scope

The ECMAScript spec describes scope with a structure called a **lexical environment** (the current spec calls these *Environment Records*). Each lexical environment has exactly two parts:

1. **The environment record:** a table mapping *variable name → value* for that scope alone. For example `{ count: 0 }`.
2. **An `outer` reference:** a pointer to the enclosing lexical environment. The global environment's `outer` is `null`.

The engine creates a new lexical environment at these moments:

- **When a script or module starts:** a global environment or a module environment.
- **Every time a function is called:** a new *function environment* holding the parameters, `var`, `let`, `const` and function declarations inside it. Note **every time**: calling `createCounter()` twice creates two independent environments.
- **Every time execution enters a block** `{ ... }` that declares `let`, `const` or `class`: a *block environment*.

The environments link together through `outer` into a chain, the **scope chain**. The crucial point: an environment is **an object on the heap**, not a frame on the call stack. The call stack only holds the running execution context, and that context *points to* an environment. When the function returns, its execution context is popped off the stack, but the environment lives on as long as something still references it, just like any other object. That's the key to closures.

(For performance, real engines like V8 don't put every variable on the heap. They analyze the code first: variables no inner function uses stay on the stack, and only variables used by inner functions go into a heap-allocated "context" object. The spec's model is still the right way to reason about results.)
:::

:::vi
## 3. Hàm được tạo thế nào: slot [[Environment]]

Khi engine gặp một biểu thức định nghĩa hàm (function declaration, function expression, arrow function, method), nó tạo ra một **function object**. Bên trong object này có một slot ẩn tên là **`[[Environment]]`**, được gán bằng **lexical environment đang chạy tại thời điểm hàm được tạo**. Slot này không đổi suốt đời hàm, bất kể sau này hàm được truyền đi đâu hay gọi từ đâu.

Khi hàm được **gọi**, engine làm các bước sau:

1. Tạo một function environment mới cho lần gọi này.
2. Đặt `outer` của môi trường mới = `[[Environment]]` của hàm. **Không phải** môi trường của nơi gọi hàm. Đây là định nghĩa chính xác của "lexical scope".
3. Đưa tham số và các khai báo bên trong vào environment record mới.
4. Tạo execution context trỏ tới môi trường mới, push lên call stack, chạy thân hàm.
5. Khi return, pop execution context. Môi trường mới bị thu hồi **chỉ khi** không còn ai tham chiếu tới nó.

Vậy **closure** là gì, nói chính xác? Là function object cùng với môi trường mà slot `[[Environment]]` của nó trỏ tới. Vì mọi hàm đều có slot này, **mọi hàm trong JavaScript đều là closure**. Ta chỉ "thấy" hiệu ứng khi hàm sống lâu hơn scope tạo ra nó.

Hãy đi qua `createCounter` ở phần code bên dưới, từng bước:

| Bước | Việc xảy ra | Môi trường tồn tại | Ai giữ tham chiếu |
|---|---|---|---|
| 1 | Script chạy, khai báo `createCounter` | Global `{ createCounter, a, b }` | `createCounter.[[Environment]]` = Global |
| 2 | Gọi `createCounter()` lần 1 | thêm E1 `{ count: 0 }`, outer = Global | execution context đang chạy |
| 3 | Tạo object có `increment`, `reset` | E1 | `increment.[[Environment]]` = E1, `reset.[[Environment]]` = E1 |
| 4 | Return, gán vào `a`, context bị pop | E1 vẫn sống | `a.increment`, `a.reset` vẫn trỏ tới E1 |
| 5 | Gọi `createCounter()` lần 2 | thêm E2 `{ count: 0 }`, outer = Global | `b.increment`, `b.reset` trỏ tới E2 |
| 6 | `a.increment()` | tạo E3 (rỗng), outer = E1 | `count++` tìm thấy `count` ở E1, E1 thành `{ count: 1 }` |
| 7 | `a.increment()` lần nữa | E4 (rỗng), outer = E1 | E1 thành `{ count: 2 }` |
| 8 | `b.increment()` | E5 (rỗng), outer = E2 | E2 thành `{ count: 1 }`, E1 không bị ảnh hưởng |

Bước 4 trả lời câu hỏi ở đầu bài: biến `count` không "chết" vì nó không nằm trên stack mà nằm trong E1, và E1 vẫn được hai function object giữ. Bước 8 giải thích vì sao hai counter độc lập: mỗi lần gọi `createCounter` tạo một môi trường riêng. Còn `increment` và `reset` của cùng một counter thì **dùng chung** E1, nên `reset()` thấy ngay thay đổi do `increment()` gây ra.

Sơ đồ dưới đây vẽ lại trạng thái sau bước 8.
:::
:::en
## 3. How a function is created: the [[Environment]] slot

When the engine evaluates a function definition (a declaration, function expression, arrow function or method), it creates a **function object**. That object has a hidden slot called **`[[Environment]]`**, set to **the lexical environment that is running at the moment the function is created**. The slot never changes for the life of the function, no matter where it's passed or called from later.

When the function is **called**, the engine does this:

1. Create a new function environment for this call.
2. Set the new environment's `outer` to the function's `[[Environment]]`. **Not** the environment of the caller. That is the precise definition of "lexical scope".
3. Put the parameters and inner declarations into the new environment record.
4. Create an execution context pointing at the new environment, push it on the call stack, run the body.
5. On return, pop the execution context. The new environment is reclaimed **only if** nothing references it anymore.

So what exactly is a **closure**? It's a function object together with the environment its `[[Environment]]` slot points to. Since every function has this slot, **every function in JavaScript is a closure**. We only "notice" the effect when the function outlives the scope that created it.

Let's walk through `createCounter` in the code below, step by step:

| Step | What happens | Environments alive | Who holds a reference |
|---|---|---|---|
| 1 | Script runs, declares `createCounter` | Global `{ createCounter, a, b }` | `createCounter.[[Environment]]` = Global |
| 2 | First call to `createCounter()` | adds E1 `{ count: 0 }`, outer = Global | the running execution context |
| 3 | Create the object with `increment`, `reset` | E1 | `increment.[[Environment]]` = E1, `reset.[[Environment]]` = E1 |
| 4 | Return, assign to `a`, context popped | E1 survives | `a.increment`, `a.reset` still point at E1 |
| 5 | Second call to `createCounter()` | adds E2 `{ count: 0 }`, outer = Global | `b.increment`, `b.reset` point at E2 |
| 6 | `a.increment()` | creates E3 (empty), outer = E1 | `count++` finds `count` in E1, E1 becomes `{ count: 1 }` |
| 7 | `a.increment()` again | E4 (empty), outer = E1 | E1 becomes `{ count: 2 }` |
| 8 | `b.increment()` | E5 (empty), outer = E2 | E2 becomes `{ count: 1 }`, E1 untouched |

Step 4 answers the opening question: `count` doesn't "die" because it isn't on the stack; it lives in E1, and E1 is still held by two function objects. Step 8 explains why the two counters are independent: each call to `createCounter` creates its own environment. Meanwhile `increment` and `reset` of the same counter **share** E1, so `reset()` immediately sees changes made by `increment()`.

The diagram below shows the state after step 8.
:::

```mermaid
flowchart BT
    G["Global env: createCounter, a, b"]
    E1["E1 (1st call): count = 2"]
    E2["E2 (2nd call): count = 1"]
    AI["a.increment"]
    AR["a.reset"]
    BI["b.increment"]
    E1 -- "outer" --> G
    E2 -- "outer" --> G
    AI -- "Environment slot" --> E1
    AR -- "Environment slot" --> E1
    BI -- "Environment slot" --> E2
```

```js
function createCounter() {
  let count = 0 // lives in this call's environment, private to the returned functions

  return {
    increment() {
      count++     // resolved through [[Environment]] -> this call's env
      return count
    },
    reset() {
      count = 0   // same environment, so it resets the same variable
    },
  }
}

const a = createCounter()
const b = createCounter()
a.increment() // 1
a.increment() // 2
b.increment() // 1  -> each call creates a new, separate `count`
a.reset()
a.increment() // 1
```

:::vi
## 4. Tra cứu biến qua scope chain

Khi code đọc hoặc ghi một tên biến, engine **resolve** tên đó theo thuật toán đơn giản:

1. Tìm trong environment record của môi trường hiện tại.
2. Nếu có, dùng binding đó và dừng. Biến bên trong **che (shadow)** biến cùng tên ở ngoài.
3. Nếu không có, đi theo `outer` lên môi trường bao ngoài và lặp lại bước 1.
4. Nếu đi tới tận global mà vẫn không thấy: khi **đọc**, ném `ReferenceError: x is not defined`; khi **gán** trong strict mode cũng ném `ReferenceError`, còn ở chế độ không strict thì vô tình tạo biến toàn cục mới (một lý do nên luôn dùng strict mode).

Hai hệ quả quan trọng:

- **Closure giữ binding (biến), không giữ giá trị.** Hàm con không có bản sao của `count`; mỗi lần chạy, nó tra cứu `count` qua chuỗi và đọc giá trị *hiện tại* trong record. Nếu ai đó gán lại biến, hàm con thấy giá trị mới.
- **Chuỗi được xác định lúc viết code, không lúc gọi.** Trong ví dụ `logX` bên dưới, `logX` được viết ở top-level nên `outer` của nó là global, dù nó được gọi từ bên trong `run` nơi có một `x` khác. Một số ngôn ngữ cũ dùng *dynamic scope* (tra theo nơi gọi), JavaScript thì không, ngoại trừ `this`, như ta sẽ thấy ở phần sau.

Có một trạng thái đặc biệt cần biết: binding của `let`, `const`, `class` được tạo khi vào scope nhưng chưa được khởi tạo cho tới dòng khai báo. Truy cập trong khoảng đó (gọi là **temporal dead zone**, TDZ) ném `ReferenceError`. Điều đáng chú ý là việc tra cứu **dừng lại** ở binding chưa khởi tạo đó, nó không đi tiếp ra ngoài để tìm biến cùng tên.
:::
:::en
## 4. Looking up variables through the scope chain

When code reads or writes a name, the engine **resolves** it with a simple algorithm:

1. Look in the current environment record.
2. If found, use that binding and stop. An inner variable **shadows** an outer one with the same name.
3. If not, follow `outer` to the enclosing environment and repeat step 1.
4. If it reaches the global environment without finding it: a **read** throws `ReferenceError: x is not defined`; an **assignment** also throws `ReferenceError` in strict mode, but in sloppy mode it silently creates a new global (one reason to always use strict mode).

Two important consequences:

- **A closure holds bindings (variables), not values.** The inner function has no copy of `count`; each time it runs, it looks `count` up through the chain and reads the *current* value in the record. If someone reassigns the variable, the inner function sees the new value.
- **The chain is fixed when the code is written, not when it's called.** In the `logX` example below, `logX` is written at top level, so its `outer` is global, even though it's called from inside `run` where a different `x` exists. Some older languages use *dynamic scope* (lookup by caller); JavaScript doesn't, except for `this`, as we'll see later.

One special state is worth knowing: `let`, `const` and `class` bindings are created when the scope is entered but stay uninitialized until the declaration line. Accessing them in between (the **temporal dead zone**, TDZ) throws `ReferenceError`. Notably, lookup **stops** at that uninitialized binding; it doesn't continue outward to find a same-named variable.
:::

```js
const x = 'global'

function logX() {
  console.log(x) // resolved via logX.[[Environment]] = global env
}

function run() {
  const x = 'local to run'
  logX() // prints "global": lookup follows where logX was WRITTEN, not where it's called
}
run()

// Closures see the latest value of the binding
let greeting = 'Hi'
const sayHi = () => console.log(greeting)
greeting = 'Hello'
sayHi() // "Hello", not "Hi"

// TDZ: lookup stops at the inner, uninitialized binding
const y = 1
{
  // console.log(y) // ReferenceError: the inner `y` exists but isn't initialized yet
  const y = 2
}
```

:::vi
## 5. Closure trong vòng lặp: một binding hay nhiều binding

Bẫy kinh điển "in ra 3 3 3" là bài tập hoàn hảo để áp dụng mô hình môi trường.

**Với `var`:** `var` không có block scope, nên `i` nằm trong môi trường của hàm (hoặc global) bao quanh vòng lặp. Cả vòng lặp chỉ có **một** binding `i`. Ba arrow function được tạo ở ba vòng, nhưng cả ba đều có `[[Environment]]` dẫn tới cùng một môi trường chứa `i` đó.

**Với `let`:** chuẩn ECMAScript quy định riêng cho `for (let ...)`: mỗi vòng lặp chạy trong một **môi trường mới cho từng vòng (per-iteration environment)**. Cụ thể, trước mỗi vòng engine tạo một môi trường mới, **sao chép** giá trị hiện tại của `i` sang, rồi mới chạy biểu thức tăng `i++` trên bản mới đó. Arrow function tạo trong vòng nào thì giữ môi trường của vòng đó.

Bảng dưới theo dõi hai vòng lặp. Lưu ý: callback của `setTimeout` chỉ chạy sau khi toàn bộ script xong (xem [event loop](#/frontend/junior/event-loop)), tức là sau khi vòng lặp kết thúc.

| Thời điểm | `var i` (một binding) | `let j` (binding theo vòng) |
|---|---|---|
| Vòng 1 | binding chung `i = 0`, cb1 trỏ tới nó | môi trường L0 `{ j: 0 }`, cb1 trỏ tới L0 |
| Vòng 2 | `i = 1` (cùng binding) | L1 `{ j: 1 }` (sao chép rồi tăng), cb2 trỏ tới L1 |
| Vòng 3 | `i = 2` | L2 `{ j: 2 }`, cb3 trỏ tới L2 |
| Kiểm tra điều kiện thoát | `i = 3`, dừng | L3 `{ j: 3 }`, dừng; không callback nào trỏ tới L3 |
| Callback chạy | cả ba đọc binding chung: `3 3 3` | đọc L0, L1, L2: `0 1 2` |

Trước ES6, người ta tự tạo một môi trường cho mỗi vòng bằng IIFE: `(function (i) { setTimeout(() => console.log(i)) })(i)`. Mỗi lần gọi IIFE là một function environment mới với tham số `i` riêng, đúng như cơ chế `let` làm tự động.

Cần nhớ: per-iteration binding chỉ áp dụng cho biến khai báo **trong phần đầu** của `for (let ...)`, `for...of`, `for...in`. Một biến `let` khai báo bên ngoài vòng lặp rồi được tăng bên trong thì vẫn chỉ là một binding.
:::
:::en
## 5. Closures in loops: one binding or many

The classic "prints 3 3 3" trap is a perfect exercise for the environment model.

**With `var`:** `var` has no block scope, so `i` lives in the environment of the function (or global) around the loop. The whole loop has **one** `i` binding. Three arrow functions are created in three iterations, but all three have an `[[Environment]]` that leads to the same environment holding that `i`.

**With `let`:** the spec has a special rule for `for (let ...)`: each iteration runs in a **fresh per-iteration environment**. Before each iteration the engine creates a new environment, **copies** the current value of `i` into it, and only then runs the `i++` update on that new copy. An arrow function created in an iteration keeps that iteration's environment.

The table tracks both loops. Note that `setTimeout` callbacks only run after the whole script finishes (see [event loop](#/frontend/junior/event-loop)), i.e. after the loop has ended.

| Moment | `var i` (one binding) | `let j` (per-iteration bindings) |
|---|---|---|
| Iteration 1 | shared binding `i = 0`, cb1 points at it | environment L0 `{ j: 0 }`, cb1 points at L0 |
| Iteration 2 | `i = 1` (same binding) | L1 `{ j: 1 }` (copied, then incremented), cb2 points at L1 |
| Iteration 3 | `i = 2` | L2 `{ j: 2 }`, cb3 points at L2 |
| Exit check | `i = 3`, stop | L3 `{ j: 3 }`, stop; no callback points at L3 |
| Callbacks run | all three read the shared binding: `3 3 3` | read L0, L1, L2: `0 1 2` |

Before ES6, people created an environment per iteration by hand with an IIFE: `(function (i) { setTimeout(() => console.log(i)) })(i)`. Each IIFE call is a new function environment with its own `i` parameter, exactly what `let` does automatically.

Remember: per-iteration bindings only apply to variables declared **in the head** of `for (let ...)`, `for...of` and `for...in`. A `let` declared outside the loop and incremented inside is still a single binding.
:::

```mermaid
flowchart LR
    subgraph VarLoop["for (var i ...)"]
        VI["One binding: i = 3"]
        C1["cb1"] --> VI
        C2["cb2"] --> VI
        C3["cb3"] --> VI
    end
    subgraph LetLoop["for (let j ...)"]
        L0["L0: j = 0"]
        L1["L1: j = 1"]
        L2["L2: j = 2"]
        D1["cb1"] --> L0
        D2["cb2"] --> L1
        D3["cb3"] --> L2
    end
```

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i)) // 3 3 3
}

for (let j = 0; j < 3; j++) {
  setTimeout(() => console.log(j)) // 0 1 2
}

// Still ONE binding: k is declared outside the loop head
let k = 0
while (k < 3) {
  setTimeout(() => console.log(k)) // 3 3 3
  k++
}
```

:::vi
## 6. Closure và bộ nhớ

Vì môi trường là object trên heap, quy tắc garbage collection áp dụng bình thường: môi trường còn sống chừng nào còn **có thể tới được (reachable)** từ gốc (biến toàn cục, call stack, listener đã đăng ký, timer đang chờ...). Một closure được lưu ở chỗ sống lâu sẽ giữ môi trường của nó, và mọi thứ môi trường đó tham chiếu.

Chuỗi giữ bộ nhớ điển hình: `window` → danh sách listener của `window` → hàm handler → `[[Environment]]` → môi trường chứa một mảng 50MB. Chừng nào listener chưa bị gỡ, mảng đó không bao giờ được thu hồi, kể cả khi component tạo ra nó đã bị hủy từ lâu.

Hai chi tiết thực tế (phụ thuộc vào engine, nhưng đúng với V8):

- Engine thường chỉ giữ lại những biến **thực sự được hàm con tham chiếu**. Biến không ai dùng có thể được thu hồi dù cùng scope.
- Nhưng các hàm con tạo trong **cùng một scope** thường **dùng chung một object context**. Nếu hàm A dùng biến `bigData` và hàm B (sống lâu) chỉ dùng `id`, thì B vẫn có thể vô tình giữ `bigData` vì context là chung. Ngoài ra, có `eval` trực tiếp trong scope sẽ buộc engine giữ lại tất cả biến, vì nó không biết `eval` sẽ đọc biến nào.

Cách phòng tránh: gỡ listener, `clearInterval`, `clearTimeout` khi không dùng nữa; chỉ lấy ra đúng giá trị cần (ví dụ `const { id } = bigObject`) trước khi tạo closure sống lâu; dùng `AbortController` để gỡ cả nhóm listener một lúc. Chi tiết về cách đo và tìm leak có ở bài [memory leak](#/frontend/middle/js-memory).
:::
:::en
## 6. Closures and memory

Because environments are heap objects, the normal garbage-collection rule applies: an environment stays alive as long as it is **reachable** from a root (globals, the call stack, registered listeners, pending timers...). A closure stored somewhere long-lived keeps its environment alive, and everything that environment references.

A typical retention chain: `window` → `window`'s listener list → the handler function → `[[Environment]]` → an environment holding a 50MB array. Until the listener is removed, that array is never reclaimed, even if the component that created it was destroyed long ago.

Two practical details (engine-dependent, but true for V8):

- Engines usually keep only the variables an inner function **actually references**. Unused variables in the same scope can be collected.
- But inner functions created in **the same scope** usually **share one context object**. If function A uses `bigData` and long-lived function B only uses `id`, B may still accidentally retain `bigData` because the context is shared. Also, a direct `eval` in the scope forces the engine to keep every variable, since it can't know which ones `eval` will read.

How to avoid it: remove listeners and call `clearInterval`/`clearTimeout` when they're no longer needed; extract only the value you need (e.g. `const { id } = bigObject`) before creating a long-lived closure; use `AbortController` to remove a group of listeners at once. Measuring and hunting leaks is covered in [memory leaks](#/frontend/middle/js-memory).
:::

```js
function attach(bigObject) {
  const { id } = bigObject // copy only what the long-lived closure needs

  const controller = new AbortController()
  window.addEventListener(
    'resize',
    () => console.log('resized', id), // retains `id`, not the whole bigObject
    { signal: controller.signal },
  )

  return () => controller.abort() // cleanup: removes the listener, environment becomes unreachable
}
```

:::vi
## 7. Ứng dụng thực tế của closure

Mọi ứng dụng dưới đây đều dựa trên cùng một cơ chế: một môi trường được giữ sống bởi hàm trả về, và chỉ hàm đó tới được biến bên trong.

- **Dữ liệu private / module pattern:** như `count` ở trên. Không có đường nào từ bên ngoài tới E1 ngoài các hàm được trả về. Trước khi có private field `#x` trong class, đây là cách duy nhất để có dữ liệu thật sự private.
- **Factory và partial application:** `makeAdder(10)` tạo môi trường `{ n: 10 }`; hàm trả về cộng `n` vào tham số.
- **Debounce, throttle, memoize:** cần một biến tồn tại *giữa các lần gọi* (timer id, cache). Biến cục bộ thường thì mỗi lần gọi lại mới; biến toàn cục thì bị dùng chung bởi mọi nơi. Closure cho mỗi hàm được debounce một biến riêng, sống lâu.
- **Callback và event handler:** handler nhớ dữ liệu tại lúc đăng ký (id của item, tên form...).
- **React hooks:** mỗi lần render là một lần gọi hàm component, tức một môi trường mới với props và state của lần render đó. Các handler tạo trong lần render nào thì giữ môi trường của lần đó. Nếu một `setInterval` được tạo ở render đầu và không bao giờ tạo lại, nó mãi mãi thấy state của render đầu. Đó là lỗi **stale closure**, chính là bảng vòng lặp `let` ở phần 5 nhưng với "vòng" là các lần render. Chi tiết ở bài [React hooks chuyên sâu](#/frontend/junior/react-hooks).
:::
:::en
## 7. Where closures are used

Every use below relies on the same mechanism: an environment kept alive by the returned function, reachable only through that function.

- **Private data / module pattern:** like `count` above. There's no path from outside to E1 except through the returned functions. Before private class fields `#x`, this was the only way to get truly private data.
- **Factories and partial application:** `makeAdder(10)` creates an environment `{ n: 10 }`; the returned function adds `n` to its argument.
- **Debounce, throttle, memoize:** need a variable that survives *between calls* (a timer id, a cache). A regular local is recreated on every call; a global is shared by everyone. A closure gives each debounced function its own long-lived variable.
- **Callbacks and event handlers:** the handler remembers data from registration time (an item id, a form name...).
- **React hooks:** each render is a call to the component function, i.e. a new environment with that render's props and state. Handlers created during a render keep that render's environment. If a `setInterval` is created on the first render and never recreated, it sees the first render's state forever. That's the **stale closure** bug, which is exactly the `let` loop table from section 5 with renders as the "iterations". More in [React hooks in depth](#/frontend/junior/react-hooks).
:::

```js
function debounce(fn, delay) {
  let timerId // one per debounced function, shared across all its calls
  return function (...args) {
    clearTimeout(timerId)
    timerId = setTimeout(() => fn.apply(this, args), delay) // arrow keeps the caller's `this`
  }
}

function memoize(fn) {
  const cache = new Map() // private cache, survives between calls
  return (arg) => {
    if (!cache.has(arg)) cache.set(arg, fn(arg))
    return cache.get(arg)
  }
}

const onSearch = debounce((q) => console.log('search', q), 300)
const slowSquare = memoize((n) => n * n)
```

:::vi
## 8. this: được gắn lúc gọi, không lúc viết

`this` cũng nằm trong môi trường, nhưng theo một cách khác hẳn biến. Mỗi function environment (của hàm thường, không phải arrow) có một trường riêng tên là **`[[ThisValue]]`**. Trường này **không** lấy từ `[[Environment]]`, mà được **điền vào ở bước 1 của mỗi lần gọi** (bước "tạo môi trường mới" ở phần 3), dựa trên *biểu thức gọi hàm*. Vì vậy cùng một function object có thể có `this` khác nhau ở mỗi lần gọi.

Vậy engine nhìn vào đâu để biết `this`? Khi gặp `obj.greet()`, engine đánh giá `obj.greet` thành một thứ chuẩn gọi là **Reference**, ghi nhớ hai thông tin: **base** (`obj`) và **tên thuộc tính** (`'greet'`). Sau đó:

1. Lấy hàm thật từ reference (đọc `obj.greet`).
2. Nếu reference là truy cập thuộc tính (`a.b` hoặc `a[b]`), `thisValue` = base của nó. Nếu chỉ là một tên biến trơn (`greet()`), `thisValue` = `undefined`.
3. Gọi hàm với `thisValue` đó. Bên trong, nếu hàm ở **strict mode**, `this` giữ nguyên giá trị nhận được. Nếu **không strict**, `undefined`/`null` được thay bằng global object (`window`, hoặc `globalThis` nói chung), còn giá trị nguyên thủy như `5` được bọc thành object `Number`.

Điều này giải thích "mất `this`" một cách cơ học: `const greet = user.greet` **đọc giá trị** của reference và chỉ giữ lại function object, thông tin base bị vứt bỏ. Lần gọi `greet()` sau đó là gọi theo tên biến trơn, nên rơi vào bước 2 với `undefined`. Function object không hề "thuộc về" `user`; nó chỉ được lưu như một thuộc tính của `user`.

Một số dạng biểu thức cho thấy rõ cơ chế này:

| Biểu thức | Reference còn base không? | `this` (strict mode) |
|---|---|---|
| `user.greet()` | có, base = `user` | `user` |
| `user['greet']()` | có | `user` |
| `(user.greet)()` | có (dấu ngoặc nhóm không đọc giá trị) | `user` |
| `const g = user.greet; g()` | không, đã đọc ra giá trị | `undefined` |
| `(0, user.greet)()` | không, toán tử phẩy trả về giá trị | `undefined` |
| `setTimeout(user.greet)` | không, truyền đi giá trị hàm | `undefined` (trình duyệt gọi trơn) |
| `a.b.c()` | có, base = `a.b` (chỉ phần ngay trước dấu chấm cuối) | `a.b` |
:::
:::en
## 8. this: bound at call time, not at write time

`this` also lives in the environment, but in a completely different way from variables. Every function environment (for regular functions, not arrows) has a separate field called **`[[ThisValue]]`**. That field is **not** taken from `[[Environment]]`; it's **filled in during step 1 of every call** (the "create a new environment" step from section 3), based on *the call expression*. That's why the same function object can have a different `this` on each call.

So where does the engine look to find `this`? On `obj.greet()`, the engine evaluates `obj.greet` into a spec concept called a **Reference**, which remembers two things: the **base** (`obj`) and the **property name** (`'greet'`). Then:

1. Get the actual function from the reference (read `obj.greet`).
2. If the reference is a property access (`a.b` or `a[b]`), `thisValue` = its base. If it's just a plain variable name (`greet()`), `thisValue` = `undefined`.
3. Call the function with that `thisValue`. Inside, if the function is in **strict mode**, `this` keeps the value it received. In **sloppy mode**, `undefined`/`null` is replaced by the global object (`window`, or `globalThis` in general), and a primitive like `5` is boxed into a `Number` object.

This explains "losing `this`" mechanically: `const greet = user.greet` **reads the value** of the reference and keeps only the function object; the base is thrown away. The later call `greet()` is a plain-name call, so it hits step 2 with `undefined`. The function object never "belonged" to `user`; it was merely stored as a property of `user`.

A few expression forms make the mechanism visible:

| Expression | Does the reference keep its base? | `this` (strict mode) |
|---|---|---|
| `user.greet()` | yes, base = `user` | `user` |
| `user['greet']()` | yes | `user` |
| `(user.greet)()` | yes (grouping parentheses don't read the value) | `user` |
| `const g = user.greet; g()` | no, the value was read out | `undefined` |
| `(0, user.greet)()` | no, the comma operator returns a value | `undefined` |
| `setTimeout(user.greet)` | no, the function value is passed along | `undefined` (the browser calls it plainly) |
| `a.b.c()` | yes, base = `a.b` (only the part right before the last dot) | `a.b` |
:::

:::vi
## 9. Bốn quy tắc và thứ tự ưu tiên

Từ cơ chế trên, ta tổng hợp được bốn quy tắc gắn `this` cho hàm thường, xét theo thứ tự ưu tiên từ cao xuống thấp:

1. **`new` binding:** `new Foo()` tạo một object mới (có prototype là `Foo.prototype`) và gọi `Foo` với `this` là object đó. Các bước chi tiết của `new` có ở bài [Prototype, kế thừa và class](#/frontend/junior/prototype-class).
2. **Explicit binding:** `fn.call(obj, ...)`, `fn.apply(obj, [...])`, hoặc gọi một hàm đã tạo bằng `fn.bind(obj)`. `this` là `obj`.
3. **Implicit binding:** gọi dưới dạng method `obj.fn()`. `this` là base của reference, tức object đứng ngay trước dấu chấm **tại lúc gọi**.
4. **Default binding:** gọi trơn `fn()`. Strict mode (mặc định trong ES module và trong thân class): `undefined`. Không strict: global object.

**Arrow function không tham gia bốn quy tắc này**, vì nó không có `[[ThisValue]]` riêng (xem phần 11).

Vì sao `new` thắng cả `bind`? Vì `bind` tạo ra một **bound function**, một object đặc biệt có ba slot: `[[BoundTargetFunction]]` (hàm gốc), `[[BoundThis]]` và `[[BoundArguments]]`. Khi bound function được gọi thường, nó gọi hàm gốc với `[[BoundThis]]`. Nhưng khi bị gọi bằng `new`, chuẩn quy định nó bỏ qua `[[BoundThis]]` và chuyển thẳng sang construct hàm gốc, nên `this` là object mới. Còn `bind` thắng implicit vì gọi `obj.bound()` chỉ truyền `obj` làm `thisValue` cho *bound function*, mà bound function phớt lờ giá trị đó và dùng `[[BoundThis]]`. Cũng vì vậy, **bind lần thứ hai không đổi được `this`**: bound function thứ hai truyền `this` mới cho bound function thứ nhất, và bound function thứ nhất phớt lờ nó.

Sơ đồ dưới đây là cây quyết định bạn có thể chạy trong đầu khi gặp câu hỏi "this là gì".
:::
:::en
## 9. The four rules and their precedence

From that mechanism we get four rules for binding `this` in regular functions, in order of precedence from highest to lowest:

1. **`new` binding:** `new Foo()` creates a new object (whose prototype is `Foo.prototype`) and calls `Foo` with `this` set to it. The detailed steps of `new` are in [Prototypes, inheritance and classes](#/frontend/junior/prototype-class).
2. **Explicit binding:** `fn.call(obj, ...)`, `fn.apply(obj, [...])`, or calling a function made with `fn.bind(obj)`. `this` is `obj`.
3. **Implicit binding:** called as a method, `obj.fn()`. `this` is the reference's base, the object right before the dot **at the moment of the call**.
4. **Default binding:** a plain call, `fn()`. Strict mode (the default in ES modules and class bodies): `undefined`. Sloppy mode: the global object.

**Arrow functions don't take part in these rules**, because they have no `[[ThisValue]]` of their own (see section 11).

Why does `new` beat even `bind`? Because `bind` creates a **bound function**, a special object with three slots: `[[BoundTargetFunction]]` (the original), `[[BoundThis]]` and `[[BoundArguments]]`. Called normally, a bound function calls the original with `[[BoundThis]]`. But called with `new`, the spec says it ignores `[[BoundThis]]` and constructs the original directly, so `this` is the new object. And `bind` beats implicit binding because `obj.bound()` merely passes `obj` as the `thisValue` to the *bound function*, which ignores it and uses `[[BoundThis]]`. That's also why **binding a second time can't change `this`**: the second bound function passes its new `this` to the first bound function, which ignores it.

The diagram below is the decision tree you can run in your head whenever someone asks "what is this here".
:::

```mermaid
flowchart TD
    A["How is the function called?"] --> B{"Arrow function?"}
    B -- "Yes" --> C["Use this of the enclosing scope (lexical)"]
    B -- "No" --> D{"Called with new?"}
    D -- "Yes" --> E["this = the newly created object"]
    D -- "No" --> F{"Bound function, or call / apply?"}
    F -- "Yes" --> G["this = the given object"]
    F -- "No" --> H{"Called as obj.fn()?"}
    H -- "Yes" --> I["this = obj, the base before the dot"]
    H -- "No" --> J{"Strict mode?"}
    J -- "Yes" --> K["this = undefined"]
    J -- "No" --> L["this = globalThis (window)"]
```

```js
'use strict'

const user = {
  name: 'An',
  greet() {
    return `Hi, ${this?.name}`
  },
}

user.greet()                  // "Hi, An"        -> implicit: this = user
const greet = user.greet
greet()                       // "Hi, undefined" -> default: this = undefined (strict)
greet.call({ name: 'Binh' })  // "Hi, Binh"      -> explicit

const bound = user.greet.bind(user)
setTimeout(bound, 0)          // "Hi, An"        -> bound function ignores how it's called
bound.call({ name: 'X' })     // "Hi, An"        -> call can't override [[BoundThis]]
bound.bind({ name: 'Y' })()   // "Hi, An"        -> re-binding can't either

function Person(name) {
  this.name = name
}
const BoundPerson = Person.bind({ name: 'ignored' })
const p = new BoundPerson('Chi') // new beats bind: p.name === 'Chi'
```

:::vi
## 10. call, apply, bind bên trong

- **`fn.call(thisArg, a, b)`** gọi `fn` **ngay**, đi thẳng tới bước 3 ở phần 8 với `thisValue = thisArg`, bỏ qua việc xem reference.
- **`fn.apply(thisArg, [a, b])`** giống hệt `call`, chỉ khác nhận tham số dạng mảng (hoặc array-like). Trước khi có spread `fn(...args)`, `apply` là cách duy nhất để truyền một mảng tham số có độ dài thay đổi, ví dụ `Math.max.apply(null, numbers)`.
- **`fn.bind(thisArg, a)`** **không gọi** `fn`. Nó trả về bound function với ba slot nói ở phần 9. Tham số truyền vào `bind` được gắn trước (partial application), tham số lúc gọi được nối thêm phía sau.

Một chi tiết dễ quên: với hàm **không strict**, `fn.call(null)` hay `fn.call(undefined)` vẫn cho `this` là global object, và `fn.call(5)` cho `this` là một object `Number`. Với hàm strict, `this` đúng là `null`, `undefined` hoặc `5`.

Nhiều API built-in cũng nhận một tham số `thisArg`: `array.map(callback, thisArg)`, `forEach`, `filter`... Chúng chỉ đơn giản gọi `callback.call(thisArg, item, index, array)`. Nếu bạn không truyền `thisArg`, callback hàm thường nhận `this = undefined`.

Với event listener của DOM: khi trình duyệt gọi handler đăng ký bằng `addEventListener`, nó gọi với `this` là phần tử đang gắn listener (giống `event.currentTarget`), tương đương một lời gọi `handler.call(element, event)`. Arrow function thì phớt lờ giá trị đó.
:::
:::en
## 10. call, apply and bind under the hood

- **`fn.call(thisArg, a, b)`** invokes `fn` **immediately**, jumping straight to step 3 of section 8 with `thisValue = thisArg`, skipping the reference check.
- **`fn.apply(thisArg, [a, b])`** is identical to `call` except it takes arguments as an array (or array-like). Before spread `fn(...args)` existed, `apply` was the only way to pass a variable-length argument list, e.g. `Math.max.apply(null, numbers)`.
- **`fn.bind(thisArg, a)`** **doesn't call** `fn`. It returns a bound function with the three slots from section 9. Arguments passed to `bind` are fixed up front (partial application), and arguments at call time are appended after them.

An easy-to-forget detail: for a **sloppy-mode** function, `fn.call(null)` or `fn.call(undefined)` still gives `this` = the global object, and `fn.call(5)` gives a `Number` object. For a strict function, `this` really is `null`, `undefined` or `5`.

Many built-in APIs also accept a `thisArg`: `array.map(callback, thisArg)`, `forEach`, `filter`... They simply call `callback.call(thisArg, item, index, array)`. If you don't pass `thisArg`, a regular-function callback gets `this = undefined`.

For DOM event listeners: when the browser invokes a handler registered with `addEventListener`, it calls it with `this` set to the element the listener is attached to (same as `event.currentTarget`), equivalent to `handler.call(element, event)`. Arrow functions ignore that value.
:::

```js
function introduce(greeting, punctuation) {
  return `${greeting}, I am ${this.name}${punctuation}`
}
const an = { name: 'An' }

introduce.call(an, 'Hello', '!')     // "Hello, I am An!"
introduce.apply(an, ['Hello', '!'])  // same, arguments as an array
const hiFromAn = introduce.bind(an, 'Hi') // fixes this AND the first argument
hiFromAn('?')                         // "Hi, I am An?"

// Built-ins with thisArg
const multiplier = { factor: 3 }
;[1, 2].map(function (n) { return n * this.factor }, multiplier) // [3, 6]

// DOM: regular function gets the element as this
document.querySelector('button')?.addEventListener('click', function () {
  this.classList.toggle('active') // this === event.currentTarget
})
```

:::vi
## 11. Arrow function: this theo lexical, như một biến

Arrow function **không có** `[[ThisValue]]`, `arguments`, `super` và `new.target` của riêng nó. Khi code trong arrow dùng `this`, engine làm giống hệt tra cứu biến ở phần 4: đi theo chuỗi `outer` lên trên cho tới môi trường đầu tiên **có** `this` binding (môi trường của một hàm thường, của module, hoặc global), rồi dùng `this` của môi trường đó.

Đây là góc nhìn thống nhất giúp bạn khỏi phải học thuộc: **trong arrow function, `this` cư xử như một biến bình thường được closure giữ lại**. Hệ quả:

- `call`, `apply`, `bind` không đổi được `this` của arrow (tham số `thisArg` bị phớt lờ), vì arrow không có chỗ nào để nhận nó.
- Arrow không thể dùng làm constructor: không có `[[Construct]]` và không có thuộc tính `prototype`, gọi `new` sẽ ném `TypeError`.
- Arrow là lựa chọn tự nhiên cho callback **bên trong** method: nó tự động thấy `this` của method, thay cho mẹo cũ `const self = this`.

Sơ đồ dưới đây so sánh điều xảy ra khi truyền một method thường và một arrow vào `setTimeout`.
:::
:::en
## 11. Arrow functions: lexical this, like a variable

Arrow functions have **no** `[[ThisValue]]`, `arguments`, `super` or `new.target` of their own. When code inside an arrow uses `this`, the engine does exactly what variable lookup does in section 4: it walks the `outer` chain up to the first environment that **has** a `this` binding (a regular function's environment, the module, or global) and uses that environment's `this`.

This is the unifying view that saves you from memorizing rules: **inside an arrow function, `this` behaves like an ordinary variable captured by the closure**. Consequences:

- `call`, `apply` and `bind` can't change an arrow's `this` (the `thisArg` is ignored), because the arrow has nowhere to receive it.
- Arrows can't be constructors: no `[[Construct]]` and no `prototype` property, so `new` throws a `TypeError`.
- Arrows are the natural choice for callbacks **inside** a method: they automatically see the method's `this`, replacing the old `const self = this` trick.

The diagram below compares what happens when you pass a regular method versus an arrow to `setTimeout`.
:::

```mermaid
sequenceDiagram
    participant Code as Your code
    participant Timer as Browser timer
    participant Fn as Callback
    Code->>Timer: setTimeout(user.greet, 0)
    Note over Code,Timer: only the function value travels, base user is lost
    Timer->>Fn: plain call greet()
    Fn-->>Fn: this is undefined, this.name throws
    Code->>Timer: setTimeout(() => user.greet(), 0)
    Timer->>Fn: plain call of the arrow
    Fn->>Fn: arrow runs user.greet() as a method call
    Fn-->>Fn: this is user, prints Hi An
```

:::vi
### Khi nào nên, khi nào không nên dùng arrow

- ✅ Callback trong method: `this.items.forEach((x) => this.render(x))`.
- ✅ Class field handler (phần 12).
- ❌ **Không** dùng arrow làm method của object literal: `{ name: 'An', greet: () => this.name }`. Object literal **không tạo scope**, nên tra cứu `this` đi thẳng ra môi trường chứa object, thường là module, nơi `this` là `undefined`.
- ❌ Không dùng arrow làm constructor hoặc làm method trên prototype cần `this` động.
- ❌ Không dùng arrow cho handler cần biết phần tử được gắn qua `this`. (Hoặc dùng arrow nhưng đọc `event.currentTarget`.)
- Arrow cũng không có `arguments` riêng: `arguments` bên trong arrow là của hàm thường bao ngoài. Hãy dùng rest parameter `(...args)`.
:::
:::en
### When to use arrows, and when not to

- ✅ Callbacks inside a method: `this.items.forEach((x) => this.render(x))`.
- ✅ Class field handlers (section 12).
- ❌ **Don't** use an arrow as an object literal method: `{ name: 'An', greet: () => this.name }`. An object literal **doesn't create a scope**, so the `this` lookup goes straight out to the environment containing the object, usually the module, where `this` is `undefined`.
- ❌ Don't use arrows as constructors or as prototype methods that need a dynamic `this`.
- ❌ Don't use an arrow for a handler that needs the element via `this`. (Or use an arrow and read `event.currentTarget`.)
- Arrows also have no `arguments` of their own: `arguments` inside an arrow belongs to the enclosing regular function. Use a rest parameter `(...args)`.
:::

:::vi
## 12. Class: strict mode, method trên prototype và class field

Ba điều về `this` trong class mà người phỏng vấn hay hỏi:

**Thân class luôn chạy ở strict mode.** Vì vậy method bị tách ra rồi gọi trơn sẽ có `this = undefined` và ném `TypeError` ngay khi truy cập thuộc tính, thay vì lặng lẽ sửa `window` như code cũ không strict.

**Method khai báo thường (`tick() {}`) nằm trên prototype**, dùng chung cho mọi instance. Nó là hàm thường, nên tuân theo bốn quy tắc: `timer.tick()` có `this = timer`, còn `setInterval(timer.tick)` thì mất `this`.

**Class field (`tick = () => {}`) được gán lên từng instance trong lúc khởi tạo.** Cụ thể, khi `new Timer()` chạy, sau khi object mới được tạo (với class kế thừa thì là ngay sau khi `super()` trả về), engine chạy các initializer của field theo thứ tự khai báo, **với `this` là instance mới**. Arrow function được tạo bên trong initializer đó, nên `[[Environment]]` của nó là môi trường có `this = instance`. Từ đó về sau, dù truyền đi đâu, arrow vẫn thấy đúng instance.

Đánh đổi giữa hai cách:

| | Method trên prototype | Class field arrow |
|---|---|---|
| Số bản hàm | một, dùng chung | một bản cho **mỗi** instance |
| `this` khi truyền làm callback | mất, phải `bind` | luôn đúng |
| Override ở class con, gọi `super.method()` | được | không tự nhiên: field là thuộc tính instance, không có trên prototype |
| Phù hợp | logic dùng chung, tạo nhiều instance | handler truyền đi (event, timer), số instance ít |

Với vài chục object, chi phí bộ nhớ của class field không đáng kể. Với hàng chục nghìn instance, method trên prototype tiết kiệm hơn, và bạn `bind` đúng chỗ cần truyền đi.
:::
:::en
## 12. Classes: strict mode, prototype methods and class fields

Three things about `this` in classes that interviewers like to ask:

**Class bodies always run in strict mode.** So a method that's detached and called plainly gets `this = undefined` and throws a `TypeError` as soon as it touches a property, instead of silently modifying `window` like old sloppy code.

**Regular methods (`tick() {}`) live on the prototype**, shared by every instance. They're regular functions, so they follow the four rules: `timer.tick()` has `this = timer`, while `setInterval(timer.tick)` loses `this`.

**Class fields (`tick = () => {}`) are assigned onto each instance during construction.** Concretely, when `new Timer()` runs, after the new object exists (for a derived class, right after `super()` returns), the engine runs the field initializers in declaration order **with `this` set to the new instance**. The arrow function is created inside that initializer, so its `[[Environment]]` is an environment where `this = instance`. From then on, wherever it's passed, the arrow sees the right instance.

The trade-off between the two:

| | Prototype method | Class field arrow |
|---|---|---|
| Number of function copies | one, shared | one **per** instance |
| `this` when passed as a callback | lost, needs `bind` | always correct |
| Override in a subclass, call `super.method()` | yes | awkward: the field is an instance property, not on the prototype |
| Good for | shared logic, many instances | handlers that get passed around (events, timers), few instances |

With a few dozen objects, the memory cost of class fields is negligible. With tens of thousands of instances, prototype methods are cheaper, and you `bind` exactly where you pass them along.
:::

```js
class Timer {
  seconds = 0

  // ❌ prototype method: `this` is lost when passed as a callback
  tickBroken() {
    this.seconds++
  }

  // ✅ class field arrow: created per instance during construction, this = the instance
  tick = () => {
    this.seconds++
  }

  start() {
    // setInterval(this.tickBroken, 1000)          // TypeError: class bodies are strict
    // setInterval(this.tickBroken.bind(this), 1000) // ✅ also works
    this.intervalId = setInterval(this.tick, 1000)
  }

  stop() {
    clearInterval(this.intervalId) // also releases the closure for GC
  }
}

const t = new Timer()
Object.hasOwn(t, 'tick')                    // true: on the instance
Object.hasOwn(Timer.prototype, 'tickBroken') // true: on the prototype
```

:::vi
## 13. Lỗi hay gặp

- **Truyền method làm callback mà không bind**, dẫn tới `Cannot read properties of undefined`. Nguyên nhân: reference mất base khi hàm được truyền như một giá trị.
- **Dùng arrow function làm method của object literal** rồi thắc mắc vì sao `this` sai. Object literal không tạo scope.
- **Closure trong vòng lặp với `var`** cho ra cùng một giá trị, vì chỉ có một binding.
- **Nghĩ closure chụp giá trị**: thực ra nó giữ binding. Nếu biến bị gán lại sau đó, closure thấy giá trị mới.
- **Giữ bộ nhớ ngoài ý muốn:** listener hoặc timer toàn cục giữ closure, closure giữ môi trường, môi trường giữ object lớn hoặc DOM node đã bị gỡ. Hãy gỡ listener và `clearInterval` khi không dùng nữa.
- **Nghĩ `bind` lần hai đổi được `this`**, hoặc nghĩ `call` đổi được `this` của arrow function.
- **Bind trong render** (ví dụ `onClick={this.handle.bind(this)}` trong class component) tạo hàm mới mỗi lần render. Thường không sao, nhưng có thể làm hỏng tối ưu `memo` của component con.
:::
:::en
## 13. Common mistakes

- **Passing a method as a callback without binding**, leading to `Cannot read properties of undefined`. Cause: the reference loses its base when the function is passed as a value.
- **Using an arrow function as an object literal method** and wondering why `this` is wrong. Object literals don't create a scope.
- **Closures in a `var` loop** all producing the same value, because there's only one binding.
- **Thinking a closure captures a value**: it holds the binding. If the variable is reassigned later, the closure sees the new value.
- **Unintended memory retention:** a global listener or timer holds a closure, the closure holds its environment, the environment holds a large object or a removed DOM node. Remove listeners and call `clearInterval` when they're no longer needed.
- **Thinking a second `bind` changes `this`**, or that `call` can change an arrow function's `this`.
- **Binding in render** (e.g. `onClick={this.handle.bind(this)}` in a class component) creates a new function on every render. Usually fine, but it can defeat `memo` on child components.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Closure là gì? Vì sao biến vẫn sống sau khi hàm ngoài return? / What is a closure? Why does the variable survive after the outer function returns?</summary>

:::vi
Closure là một hàm cùng với lexical environment nơi nó được tạo. Mỗi lần gọi hàm, engine tạo một môi trường mới chứa biến cục bộ, và môi trường này là object trên heap chứ không phải khung trên stack. Hàm con được tạo bên trong lưu một tham chiếu tới môi trường đó trong slot ẩn `[[Environment]]`. Khi hàm ngoài return, execution context bị pop, nhưng môi trường vẫn còn được hàm con tham chiếu nên garbage collector không thu hồi. Ví dụ thực tế là `debounce`: biến `timerId` sống trong môi trường của lần gọi `debounce`, và hàm trả về dùng chung nó giữa các lần gọi để hủy timer cũ.
:::
:::en
A closure is a function together with the lexical environment it was created in. Each function call creates a new environment holding its locals, and that environment is a heap object, not a stack frame. An inner function created there stores a reference to it in the hidden `[[Environment]]` slot. When the outer function returns, its execution context is popped, but the environment is still referenced by the inner function, so the garbage collector doesn't reclaim it. A real example is `debounce`: `timerId` lives in the environment of the `debounce` call, and the returned function shares it across calls to cancel the previous timer.
:::

</details>

<details>
<summary>Q2. Đoán output / Predict the output</summary>

```js
const obj = {
  name: 'obj',
  regular() { return this.name },
  arrow: () => this?.name,
  nested() {
    return [1].map(function () { return this?.name })[0]
  },
  nestedArrow() {
    return [1].map(() => this.name)[0]
  },
}
// Assume an ES module (strict mode, top-level this is undefined)
console.log(obj.regular(), obj.arrow(), obj.nested(), obj.nestedArrow())
```

:::vi
Kết quả: `obj undefined undefined obj`.

- `regular()`: gọi dạng method, reference có base là `obj`, nên `this` là `obj`.
- `arrow`: arrow không có `this` riêng, và object literal không tạo scope, nên tra cứu ra tới top-level của module, nơi `this` là `undefined`.
- `nested`: callback là hàm thường được `map` gọi bằng `callback.call(undefined, ...)` vì không truyền `thisArg`, nên `this` là `undefined`.
- `nestedArrow`: arrow tra cứu `this` lên môi trường của lần gọi `nestedArrow`, nơi `this` là `obj`.
:::
:::en
Output: `obj undefined undefined obj`.

- `regular()`: called as a method, the reference's base is `obj`, so `this` is `obj`.
- `arrow`: the arrow has no `this`, and an object literal doesn't create a scope, so lookup reaches module top level, where `this` is `undefined`.
- `nested`: the callback is a regular function that `map` calls with `callback.call(undefined, ...)` because no `thisArg` was passed, so `this` is `undefined`.
- `nestedArrow`: the arrow looks `this` up in the environment of the `nestedArrow` call, where `this` is `obj`.
:::

</details>

<details>
<summary>Q3. Vì sao vòng lặp var với setTimeout in ra 3 3 3? Sửa thế nào? / Why does a var loop with setTimeout print 3 3 3? How do you fix it?</summary>

:::vi
`var` có function scope nên cả vòng lặp chỉ có một binding `i`. Ba callback đều có `[[Environment]]` dẫn tới cùng binding đó, và chúng chỉ chạy sau khi script xong, lúc `i` đã là 3. Closure giữ binding chứ không chụp giá trị, nên cả ba đọc ra 3. Cách sửa tốt nhất là `let`: với `for (let ...)`, mỗi vòng có một môi trường riêng, engine sao chép giá trị sang môi trường mới trước khi tăng, nên mỗi callback giữ một `i` riêng. Cách cũ trước ES6 là bọc thân vòng lặp trong IIFE nhận `i` làm tham số, tức tự tạo một môi trường cho mỗi vòng.
:::
:::en
`var` is function-scoped, so the whole loop has one `i` binding. All three callbacks have an `[[Environment]]` leading to that binding, and they only run after the script finishes, when `i` is 3. Closures hold bindings, not values, so all three read 3. The best fix is `let`: with `for (let ...)`, each iteration gets its own environment, and the engine copies the value into the new environment before incrementing, so each callback holds its own `i`. The pre-ES6 fix was wrapping the body in an IIFE that takes `i` as a parameter, i.e. manually creating an environment per iteration.
:::

</details>

<details>
<summary>Q4. Giá trị của this được xác định thế nào? / How is the value of this determined?</summary>

:::vi
Với hàm thường, `this` được xác định ở mỗi lần gọi, theo thứ tự ưu tiên: gọi với `new` thì `this` là object mới; gọi qua `call`, `apply` hoặc qua hàm đã `bind` thì là object được chỉ định; gọi dạng `obj.method()` thì là `obj`, tức base của biểu thức truy cập thuộc tính ngay trước lời gọi; gọi trơn thì là `undefined` trong strict mode hoặc global object nếu không strict. Arrow function là ngoại lệ: nó không có `this` riêng mà tra cứu `this` từ scope bao quanh lúc định nghĩa, như một biến của closure, nên `call` hay `bind` cũng không đổi được.
:::
:::en
For regular functions, `this` is decided on each call, in order of precedence: with `new`, it's the new object; via `call`, `apply` or a bound function, it's the given object; as `obj.method()`, it's `obj`, the base of the property access right before the call; as a plain call, it's `undefined` in strict mode or the global object in sloppy mode. Arrow functions are the exception: they have no `this` and look it up in the enclosing scope where they were defined, like a closure variable, so even `call` or `bind` can't change it.
:::

</details>

<details>
<summary>Q5. call, apply và bind khác nhau thế nào? Tự viết bind được không? / call vs apply vs bind? Can you implement bind?</summary>

:::vi
`call` và `apply` gọi hàm ngay với `this` chỉ định, `call` nhận tham số rời, `apply` nhận mảng. `bind` không gọi ngay mà trả về một hàm mới có `this` và các tham số đầu được cố định vĩnh viễn; bind lại lần nữa không đổi được `this`, nhưng gọi với `new` thì `this` là object mới. Có thể tự viết bản đơn giản của `bind` bằng closure: giữ lại `fn`, `thisArg` và tham số ban đầu trong môi trường, rồi trả về hàm gọi `fn.apply(thisArg, [...boundArgs, ...args])`. Bản đầy đủ còn phải xử lý trường hợp gọi với `new` (bỏ qua `thisArg`, construct hàm gốc), như đoạn code dưới.
:::
:::en
`call` and `apply` invoke the function immediately with the given `this`; `call` takes separate arguments, `apply` takes an array. `bind` doesn't call it; it returns a new function with `this` and leading arguments fixed permanently; re-binding can't change `this`, but calling it with `new` makes `this` the new object. A simple `bind` can be written with a closure: keep `fn`, `thisArg` and the initial arguments in the environment, then return a function that calls `fn.apply(thisArg, [...boundArgs, ...args])`. A complete version also handles `new` (ignore `thisArg`, construct the original), as in the code below.
:::

```js
Function.prototype.myBind = function (thisArg, ...boundArgs) {
  const fn = this // the original function, kept in this closure's environment
  return function bound(...args) {
    if (new.target) {
      // called with `new`: ignore thisArg, construct the original
      return Reflect.construct(fn, [...boundArgs, ...args], new.target)
    }
    return fn.apply(thisArg, [...boundArgs, ...args])
  }
}
```

</details>

<details>
<summary>Q6. Component có bộ đếm dùng setInterval luôn hiển thị 1. Vì sao, sửa thế nào? / A counter component using setInterval is stuck at 1. Why, and how do you fix it?</summary>

```js
function Clock() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setCount(count + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return count
}
```

:::vi
Mỗi lần render là một lần gọi `Clock`, tạo một môi trường mới với `count` của lần render đó. Effect chỉ chạy một lần (mảng dependency rỗng), nên callback của `setInterval` được tạo trong render đầu tiên và giữ môi trường nơi `count = 0` mãi mãi. Mỗi giây nó gọi `setCount(0 + 1)`, nên giá trị đứng yên ở 1. Đây là stale closure. Cách sửa tốt nhất là dùng functional update `setCount((c) => c + 1)`, để React truyền vào giá trị mới nhất thay vì đọc từ closure cũ. Cách khác là thêm `count` vào dependency để tạo lại interval mỗi lần đổi, hoặc lưu giá trị vào `useRef`.
:::
:::en
Each render is a call to `Clock`, creating a new environment with that render's `count`. The effect runs only once (empty dependency array), so the `setInterval` callback is created during the first render and keeps the environment where `count = 0` forever. Every second it calls `setCount(0 + 1)`, so the value stays at 1. That's a stale closure. The best fix is a functional update, `setCount((c) => c + 1)`, so React passes in the latest value instead of reading it from the old closure. Alternatives are adding `count` to the dependencies to recreate the interval on each change, or keeping the value in a `useRef`.
:::

</details>

:::vi
## 15. Tóm tắt

- Mỗi lần gọi hàm tạo một **lexical environment** trên heap (record biến + `outer`). Hàm lưu môi trường nơi nó được tạo trong slot **`[[Environment]]`**; đó là closure, và mọi hàm đều có.
- Tra cứu biến đi theo chuỗi `outer` xác định **lúc viết code**. Closure giữ **binding**, không chụp giá trị.
- `for (let ...)` tạo môi trường mới cho mỗi vòng; `var` chỉ có một binding. Đây là gốc của bẫy "3 3 3" và lỗi stale closure trong React.
- Môi trường sống chừng nào còn reachable: gỡ listener, xóa timer để tránh giữ bộ nhớ.
- `this` của hàm thường được gắn **lúc gọi**: `new` > bound/`call`/`apply` > `obj.method()` > gọi trơn (`undefined` trong strict mode). Truyền method như một giá trị làm mất base, nên mất `this`.
- Arrow function không có `this` riêng: `this` trong arrow tra cứu như một biến của closure, nên `call`/`bind` không đổi được.
- Class field arrow cho `this` cố định nhưng tạo một bản hàm cho mỗi instance; method trên prototype dùng chung nhưng cần `bind` khi truyền đi.
:::
:::en
## 15. Summary

- Every function call creates a **lexical environment** on the heap (a variable record + `outer`). A function stores the environment it was created in in its **`[[Environment]]`** slot; that's a closure, and every function has one.
- Variable lookup follows the `outer` chain fixed **when the code is written**. Closures hold **bindings**, not captured values.
- `for (let ...)` creates a new environment per iteration; `var` has a single binding. That's the root of the "3 3 3" trap and of stale closures in React.
- An environment lives as long as it's reachable: remove listeners and clear timers to avoid retaining memory.
- A regular function's `this` is bound **at call time**: `new` > bound/`call`/`apply` > `obj.method()` > plain call (`undefined` in strict mode). Passing a method as a value drops the base, so it loses `this`.
- Arrow functions have no `this`: `this` inside an arrow is looked up like a closure variable, so `call`/`bind` can't change it.
- Class field arrows give a fixed `this` but create one function per instance; prototype methods are shared but need `bind` when passed along.
:::
