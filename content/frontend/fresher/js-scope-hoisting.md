---
title_vi: "JavaScript: scope, hoisting, var/let/const"
title_en: "JavaScript: scope, hoisting, var/let/const"
summary_vi: Vì sao dùng biến trước khi khai báo lại ra undefined, có lúc lại báo lỗi? Bài này mổ xẻ cách engine tạo execution context theo hai pha, environment record và scope chain, cách var/let/const/function được khởi tạo, temporal dead zone, binding mới mỗi vòng lặp của let, và khác biệt ở global scope. Đây là nền tảng để hiểu closure.
summary_en: Why does using a variable before declaring it sometimes give undefined and sometimes throw? This article takes apart how the engine builds execution contexts in two phases, environment records and the scope chain, how var/let/const/function are initialized, the temporal dead zone, let's per-iteration bindings, and what's special about global scope. It's the foundation for understanding closures.
tags: javascript, fundamentals, interview
---

:::vi
## 1. Vấn đề: cùng là "dùng biến trước khi khai báo", sao kết quả khác nhau?

Hãy nhìn ba đoạn code rất giống nhau:

- `console.log(a); var a = 1` in ra `undefined`.
- `console.log(b); let b = 1` ném `ReferenceError: Cannot access 'b' before initialization`.
- `console.log(c)` khi không hề khai báo `c` ném `ReferenceError: c is not defined`.

Ba thông báo khác nhau nghĩa là engine đang ở ba trạng thái khác nhau. Nếu chỉ học thuộc "var được hoist, let thì không", bạn sẽ không giải thích được trường hợp thứ hai (thật ra `let` **cũng** được hoist), và sẽ bối rối với các câu hỏi phỏng vấn kiểu "đoán output".

Để hiểu tận gốc, ta cần biết engine JavaScript (V8, SpiderMonkey, JavaScriptCore) làm gì **trước** khi chạy dòng code đầu tiên của một hàm. Câu trả lời nằm ở ba khái niệm: **execution context**, **environment record** và **scope chain**. Khi đã nắm được chúng, hoisting, TDZ, bẫy vòng lặp `var` và cả closure đều trở thành hệ quả hiển nhiên, không cần học thuộc.
:::
:::en
## 1. The problem: same "use before declare", different results

Look at three very similar snippets:

- `console.log(a); var a = 1` prints `undefined`.
- `console.log(b); let b = 1` throws `ReferenceError: Cannot access 'b' before initialization`.
- `console.log(c)` with no `c` declared anywhere throws `ReferenceError: c is not defined`.

Three different messages mean the engine is in three different states. If you only memorize "var is hoisted, let isn't", you can't explain the second case (`let` actually **is** hoisted), and "predict the output" interview questions become guesswork.

To understand it properly, you need to know what the JavaScript engine (V8, SpiderMonkey, JavaScriptCore) does **before** it runs the first line of a function. The answer lies in three concepts: **execution contexts**, **environment records** and the **scope chain**. Once you have those, hoisting, the TDZ, the `var` loop trap and even closures become obvious consequences rather than rules to memorize.
:::

:::vi
## 2. Scope là gì, và vì sao JS dùng lexical scope

**Scope** (phạm vi) là vùng code mà một tên biến có hiệu lực. JavaScript có ba loại:

- **Global scope:** khai báo ngoài mọi hàm và block. Thấy được ở mọi nơi.
- **Function scope:** khai báo trong một hàm. Chỉ thấy được bên trong hàm đó (kể cả các hàm con).
- **Block scope:** khai báo trong cặp `{ }` của `if`, `for`, `while`, `try` hoặc một block trơn. Chỉ áp dụng cho `let`, `const` và `class`. `var` **bỏ qua** block.

Scope của JS là **lexical scope** (phạm vi tĩnh, còn gọi là static scope): một hàm thấy được biến nào được quyết định bởi **vị trí hàm được viết trong source code**, không phải nơi nó được gọi. Ngược lại là **dynamic scope** (một số ngôn ngữ như Bash dùng), nơi hàm thấy biến của bên gọi nó.

Vì sao lexical scope tốt hơn? Vì chỉ cần **đọc code** là biết một tên trỏ tới biến nào, không cần chạy chương trình. Điều này giúp con người dễ hiểu code, giúp công cụ (editor, linter, bundler) phân tích được, và giúp engine tối ưu: khi parse, engine đã biết mỗi tên thuộc scope nào. Đây cũng là nền tảng của closure: hàm "nhớ" scope nơi nó được tạo ra (xem bài [Closure và this](#/frontend/junior/closure-this)).

Ví dụ dưới đây cho thấy cả ba loại scope và việc `var` rò ra khỏi block.
:::
:::en
## 2. What scope is, and why JS uses lexical scope

**Scope** is the region of code where a name is valid. JavaScript has three kinds:

- **Global scope:** declared outside every function and block. Visible everywhere.
- **Function scope:** declared inside a function. Visible only inside that function (including nested functions).
- **Block scope:** declared inside the `{ }` of an `if`, `for`, `while`, `try` or a bare block. Only applies to `let`, `const` and `class`. `var` **ignores** blocks.

JS scope is **lexical** (also called static): which variables a function can see is decided by **where the function is written in the source code**, not where it's called from. The opposite is **dynamic scope** (used by some languages such as Bash), where a function sees its caller's variables.

Why is lexical scope better? Because you can tell which variable a name refers to just by **reading the code**, without running it. That helps humans understand code, lets tools (editors, linters, bundlers) analyze it, and lets the engine optimize: at parse time it already knows which scope each name belongs to. It's also the foundation of closures: a function "remembers" the scope where it was created (see [Closures and this](#/frontend/junior/closure-this)).

The example below shows all three kinds of scope and `var` leaking out of a block.
:::

```js
const app = 'global'

function outer() {
  const a = 'outer'
  function inner() {
    const b = 'inner'
    console.log(app, a, b) // ✅ inner can see all three
  }
  inner()
  console.log(b) // ❌ ReferenceError: b is not defined
}

if (true) {
  var v = 'var ignores blocks'
  let l = 'let respects blocks'
}
console.log(v) // 'var ignores blocks'
console.log(l) // ❌ ReferenceError: l is not defined

// Lexical, not dynamic: show() sees the x where it was WRITTEN
const x = 'module x'
function show() { console.log(x) }
function caller() {
  const x = 'caller x'
  show() // 'module x', not 'caller x'
}
caller()
```

:::vi
## 3. Execution context: engine chạy một hàm theo hai pha

Mỗi khi engine bắt đầu chạy một đoạn code (toàn bộ script, một module, hoặc một lần gọi hàm), nó tạo một **execution context** (ngữ cảnh thực thi) và đẩy lên call stack. Mỗi context chứa:

- **LexicalEnvironment:** nơi chứa các binding `let`, `const`, `class` và (trong hàm) cả tham số và function declaration. Đây là "scope hiện tại".
- **VariableEnvironment:** nơi chứa các binding `var`. Ở đầu một hàm, hai thành phần này thường trỏ cùng một chỗ, nhưng khi vào một block, LexicalEnvironment đổi sang scope của block còn VariableEnvironment thì giữ nguyên. Đó chính là lý do `var` bỏ qua block.
- **Giá trị `this`** và một số thông tin khác (hàm đang chạy, realm...).

Điều quan trọng nhất: một lần gọi hàm không chạy thẳng từ dòng đầu. Engine làm việc theo **hai pha**.

**Pha 1, tạo (creation / instantiation).** Trước khi chạy câu lệnh nào, engine đã biết toàn bộ khai báo trong hàm (nó đã parse xong). Theo chuẩn ECMAScript (thủ tục *FunctionDeclarationInstantiation*), engine lần lượt:

1. Tạo một **environment record** mới cho lần gọi này và nối nó với scope bên ngoài (scope nơi hàm được **viết**, đã lưu sẵn trong hàm từ lúc tạo hàm).
2. Tạo binding cho từng **tham số** và gán giá trị đối số được truyền vào.
3. Với mỗi tên khai báo bằng `var`: tạo binding và **khởi tạo ngay bằng `undefined`** (nếu tên đó chưa có, ví dụ chưa trùng tham số).
4. Với mỗi **function declaration**: tạo binding và gán luôn **object hàm hoàn chỉnh**. Nếu trùng tên với `var`, hàm thắng ở pha này.
5. Với mỗi `let`, `const`, `class` ở cấp cao nhất của hàm: tạo binding nhưng **không khởi tạo**. Binding ở trạng thái *uninitialized*.

**Pha 2, thực thi (execution).** Engine chạy từng câu lệnh từ trên xuống. Khi gặp `var a = 1`, phần khai báo đã xử lý rồi, nên chỉ còn phép gán `a = 1`. Khi gặp `let b = 1`, binding `b` lúc này mới được **khởi tạo** với giá trị 1. Gặp `let c;` không có giá trị thì `c` được khởi tạo bằng `undefined`.

"Hoisting" chỉ là cái tên ta đặt cho hiện tượng nhìn thấy từ bên ngoài: vì binding được tạo ở pha 1, nó tồn tại từ đầu scope, **như thể** khai báo bị kéo lên đầu. Code không hề bị di chuyển.

Sơ đồ sau tóm tắt hai pha khi gọi một hàm.
:::
:::en
## 3. Execution contexts: the engine runs a function in two phases

Whenever the engine starts running a piece of code (a whole script, a module, or one function call), it creates an **execution context** and pushes it onto the call stack. Each context holds:

- **LexicalEnvironment:** where `let`, `const`, `class` bindings live, and (in functions) parameters and function declarations too. This is the "current scope".
- **VariableEnvironment:** where `var` bindings live. At the start of a function both usually point to the same place, but when execution enters a block, the LexicalEnvironment switches to the block's scope while the VariableEnvironment stays put. That's exactly why `var` ignores blocks.
- **The `this` value** plus some other bookkeeping (the running function, the realm...).

The key point: a function call doesn't simply start at line one. The engine works in **two phases**.

**Phase 1, creation (instantiation).** Before running any statement, the engine already knows every declaration in the function (it has parsed it). Per the ECMAScript spec (the *FunctionDeclarationInstantiation* procedure), the engine:

1. Creates a new **environment record** for this call and links it to the outer scope (the scope where the function was **written**, stored inside the function object when it was created).
2. Creates a binding for each **parameter** and assigns the passed argument.
3. For each name declared with `var`: creates a binding and **initializes it to `undefined` right away** (if the name doesn't already exist, e.g. as a parameter).
4. For each **function declaration**: creates a binding and assigns the **complete function object**. If the name clashes with a `var`, the function wins in this phase.
5. For each top-level `let`, `const`, `class` in the function: creates a binding but **does not initialize it**. The binding is *uninitialized*.

**Phase 2, execution.** The engine runs statements top to bottom. When it reaches `var a = 1`, the declaration was already handled, so only the assignment `a = 1` remains. When it reaches `let b = 1`, binding `b` is **initialized** only now, with the value 1. A bare `let c;` initializes `c` to `undefined`.

"Hoisting" is just the name for what this looks like from outside: because bindings are created in phase 1, they exist from the start of the scope, **as if** declarations were lifted to the top. The code isn't moved at all.

The diagram below summarizes the two phases of a function call.
:::

```mermaid
flowchart TD
    A["Call f(args)"] --> B["Create execution context, push on call stack"]
    B --> C["New environment record, outer = scope where f was written"]
    C --> D["Bind parameters to arguments"]
    D --> E["var names: create and set to undefined"]
    E --> F["function declarations: create and set to function object"]
    F --> G["let, const, class: create but leave UNINITIALIZED (TDZ)"]
    G --> H["Phase 2: run statements top to bottom"]
    H --> I["let/const line reached: initialize binding"]
    H --> J["var line reached: plain assignment"]
    I --> K["Return: pop context"]
    J --> K
```

:::vi
## 4. Đi qua một ví dụ, từng bước một

Hãy theo dõi chính xác trạng thái các binding trong một lần gọi hàm. Đọc code bên dưới trước, rồi xem bảng trạng thái.
:::
:::en
## 4. Walking through an example, step by step

Let's track the exact state of each binding during one function call. Read the code below first, then the state table.
:::

```js
function demo(p) {
  console.log(p, v, fn, typeof fn) // 1
  // console.log(t)                // would throw: t is in its TDZ
  var v = 'v-value'
  let t = 't-value'
  function fn() { return 'hi' }
  console.log(v, t, fn())          // 2
}

demo(42)
// 1 → 42 undefined [Function: fn] 'function'
// 2 → 'v-value' 't-value' 'hi'
```

:::vi
| Thời điểm | `p` | `v` | `t` | `fn` |
|---|---|---|---|---|
| Pha 1, sau bước tham số | `42` | chưa có | chưa có | chưa có |
| Pha 1, sau bước `var` | `42` | `undefined` | chưa có | chưa có |
| Pha 1, sau bước function | `42` | `undefined` | chưa có | object hàm |
| Pha 1, sau bước `let` | `42` | `undefined` | *uninitialized* (TDZ) | object hàm |
| Pha 2, `console.log` số 1 | `42` | `undefined` | TDZ | object hàm |
| Pha 2, chạy `var v = ...` | `42` | `'v-value'` | TDZ | object hàm |
| Pha 2, chạy `let t = ...` | `42` | `'v-value'` | `'t-value'` | object hàm |
| Pha 2, `console.log` số 2 | `42` | `'v-value'` | `'t-value'` | object hàm |

Từ bảng này, ba hành vi "khó hiểu" ở mục 1 được giải thích bằng trạng thái:

- **`undefined`**: binding tồn tại và đã khởi tạo bằng `undefined` (trường hợp `var`).
- **`Cannot access 'x' before initialization`**: binding tồn tại nhưng **chưa khởi tạo** (trường hợp `let`/`const`/`class` trong TDZ).
- **`x is not defined`**: đi hết scope chain mà **không có binding nào** tên đó.

Dòng `function fn() {}` ở pha 2 không làm gì cả, vì hàm đã được gán từ pha 1. Đó là lý do bạn gọi được hàm ở dòng nằm phía trên khai báo của nó.
:::
:::en
| Moment | `p` | `v` | `t` | `fn` |
|---|---|---|---|---|
| Phase 1, after parameters | `42` | doesn't exist | doesn't exist | doesn't exist |
| Phase 1, after `var` step | `42` | `undefined` | doesn't exist | doesn't exist |
| Phase 1, after function step | `42` | `undefined` | doesn't exist | function object |
| Phase 1, after `let` step | `42` | `undefined` | *uninitialized* (TDZ) | function object |
| Phase 2, `console.log` #1 | `42` | `undefined` | TDZ | function object |
| Phase 2, run `var v = ...` | `42` | `'v-value'` | TDZ | function object |
| Phase 2, run `let t = ...` | `42` | `'v-value'` | `'t-value'` | function object |
| Phase 2, `console.log` #2 | `42` | `'v-value'` | `'t-value'` | function object |

This table explains the three "confusing" behaviors from section 1 purely in terms of state:

- **`undefined`**: the binding exists and was initialized to `undefined` (the `var` case).
- **`Cannot access 'x' before initialization`**: the binding exists but is **not initialized yet** (`let`/`const`/`class` in the TDZ).
- **`x is not defined`**: the whole scope chain was searched and **no binding** with that name exists.

The `function fn() {}` line does nothing in phase 2, because the function was assigned in phase 1. That's why you can call a function on a line above its declaration.
:::

:::vi
## 5. Environment record và scope chain: engine tìm một biến như thế nào

Mỗi scope khi chạy được biểu diễn bằng một **environment record**: hiểu đơn giản là một bảng `tên → giá trị` cộng thêm một con trỏ **outer** trỏ tới environment record của scope bao ngoài. Các con trỏ outer nối nhau thành một chuỗi kết thúc ở global, gọi là **scope chain**.

Con trỏ outer được xác định thế nào? Khi một hàm được **tạo ra** (lúc engine chạy qua khai báo hoặc biểu thức hàm), engine lưu vào hàm một tham chiếu tới environment hiện tại (trong chuẩn gọi là slot `[[Environment]]`). Khi hàm được **gọi**, environment record mới của lần gọi đó lấy giá trị này làm outer. Vì outer phụ thuộc nơi hàm được tạo, không phụ thuộc nơi gọi, nên scope là lexical.

Khi code tham chiếu tới một tên, ví dụ `count`, engine làm như sau (trong chuẩn là *ResolveBinding*):

1. Tìm `count` trong environment record hiện tại (scope trong cùng, có thể là một block).
2. Không thấy thì đi theo outer sang record kế tiếp, tìm tiếp.
3. Lặp lại cho tới global environment.
4. Nếu tìm thấy nhưng binding chưa khởi tạo, ném `ReferenceError` (TDZ). Nếu thấy và đã khởi tạo, trả giá trị.
5. Nếu tới global vẫn không thấy: đọc giá trị thì ném `ReferenceError: count is not defined`. Còn **gán** giá trị thì tùy chế độ: ở sloppy mode (không có `'use strict'`), engine lặng lẽ tạo một property mới trên global object (biến global "ngầm", một nguồn bug kinh điển). Ở strict mode và trong ES module, phép gán đó ném `ReferenceError`.

Việc tìm kiếm luôn **dừng ở binding đầu tiên** khớp tên. Vì vậy biến ở scope trong **che** (shadow) biến cùng tên ở scope ngoài. Việc tìm kiếm chỉ đi **ra ngoài**, không bao giờ đi vào trong: scope ngoài không thấy được biến của scope trong.

Trong thực tế, engine không duyệt chuỗi bằng cách so chuỗi ký tự mỗi lần. Vì scope là lexical, lúc biên dịch engine đã biết phần lớn các tên nằm ở scope nào và truy cập trực tiếp. Mô hình "đi theo chuỗi" là mô hình ngữ nghĩa giúp ta dự đoán kết quả, và nó cho kết quả đúng.

Sơ đồ dưới đây vẽ scope chain của đoạn code ví dụ ngay sau đó, khi đang chạy dòng `console.log` bên trong block.
:::
:::en
## 5. Environment records and the scope chain: how the engine finds a variable

At runtime every scope is represented by an **environment record**: think of it as a `name → value` table plus an **outer** pointer to the environment record of the enclosing scope. The outer pointers link up into a chain ending at global, called the **scope chain**.

How is the outer pointer decided? When a function is **created** (when the engine runs over a function declaration or expression), the engine stores a reference to the current environment inside the function (the spec calls it the `[[Environment]]` slot). When the function is **called**, the new environment record for that call takes this value as its outer. Since outer depends on where the function was created, not where it's called, scope is lexical.

When code refers to a name, say `count`, the engine does this (the spec's *ResolveBinding*):

1. Look for `count` in the current environment record (the innermost scope, possibly a block).
2. Not found: follow outer to the next record and look again.
3. Repeat up to the global environment.
4. If found but uninitialized, throw a `ReferenceError` (TDZ). If found and initialized, return its value.
5. If not found even in global: reading it throws `ReferenceError: count is not defined`. **Assigning** to it depends on the mode: in sloppy mode (no `'use strict'`) the engine silently creates a new property on the global object (an "implicit global", a classic source of bugs). In strict mode and in ES modules, that assignment throws a `ReferenceError`.

The lookup always **stops at the first binding** with a matching name. So an inner variable **shadows** an outer one with the same name. The lookup only goes **outward**, never inward: an outer scope can't see an inner scope's variables.

In practice engines don't walk the chain comparing strings every time. Because scope is lexical, at compile time the engine already knows which scope most names belong to and accesses them directly. The "walk the chain" model is the semantic model that lets us predict results, and it gives correct answers.

The diagram below draws the scope chain for the example code right after it, while the `console.log` inside the block is running.
:::

```mermaid
flowchart BT
    B["Block env of if: label = 'big'"] -- "outer" --> F["Function env of check: n = 7, limit = 5"]
    F -- "outer" --> M["makeChecker env: limit = 5"]
    M -- "outer" --> G["Global env: makeChecker, check, label = 'none'"]
    G -- "outer" --> N["null: not found means ReferenceError"]
```

```js
let label = 'none'

function makeChecker(limit) {
  return function check(n) {
    if (n > limit) {
      const label = 'big' // shadows the global label inside this block only
      console.log(n, limit, label) // n: check env, limit: makeChecker env, label: block env
    }
    return label // 'none': the block env is gone, lookup finds the global label
  }
}

const check = makeChecker(5)
check(7) // logs 7 5 'big', returns 'none'
```

:::vi
Theo dõi lookup của dòng `console.log(n, limit, label)`:

- `n`: không có trong block env, có trong env của `check`, trả về `7`.
- `limit`: không có trong block env, không có trong env của `check`, có trong env của `makeChecker`, trả về `5`. Lưu ý `makeChecker` đã return từ lâu, nhưng env của nó vẫn còn sống vì `check` giữ tham chiếu tới nó qua `[[Environment]]`. Đây chính là **closure**.
- `label`: có ngay trong block env, trả về `'big'`, dừng tìm. `label` toàn cục bị che.

Sau khi ra khỏi block, LexicalEnvironment quay về env của `check`, nên `return label` tìm ra `label` toàn cục.
:::
:::en
Trace the lookups on the `console.log(n, limit, label)` line:

- `n`: not in the block env, found in `check`'s env, returns `7`.
- `limit`: not in the block env, not in `check`'s env, found in `makeChecker`'s env, returns `5`. Note that `makeChecker` returned long ago, yet its environment is still alive because `check` holds a reference to it via `[[Environment]]`. That is a **closure**.
- `label`: found right in the block env, returns `'big'`, lookup stops. The global `label` is shadowed.

After leaving the block, the LexicalEnvironment goes back to `check`'s env, so `return label` finds the global `label`.
:::

:::vi
## 6. Block scope: chuyện gì xảy ra khi vào một cặp ngoặc nhọn

Khi engine chạy vào một block có khai báo `let`, `const`, `class` (hoặc function declaration trong strict mode), nó làm như sau:

1. Tạo một **declarative environment record** mới cho block, với outer là LexicalEnvironment hiện tại.
2. Tạo binding cho mọi `let`/`const`/`class` trong block, ở trạng thái uninitialized. Function declaration trong block được khởi tạo luôn bằng object hàm.
3. Đặt LexicalEnvironment của context thành record mới này. **VariableEnvironment không đổi**, nên `var` trong block vẫn đi vào scope của hàm.
4. Chạy các câu lệnh trong block.
5. Ra khỏi block (kể cả khi có lỗi hay `break`): khôi phục LexicalEnvironment cũ. Record của block không còn ai trỏ tới (trừ khi có closure giữ nó) và sẽ được garbage collector thu dọn.

Vì vậy block scope có chi phí rất nhỏ và thường bị engine tối ưu đi khi không cần. Đừng ngại dùng block để giới hạn tuổi thọ của biến.

⚠️ **Function declaration trong block** là vùng có lịch sử phức tạp. Ở strict mode (và trong module), nó chỉ tồn tại trong block. Ở sloppy mode, trình duyệt có thêm quy tắc tương thích ngược (Annex B của chuẩn) khiến tên hàm cũng xuất hiện ở scope của hàm bao ngoài theo cách khá khó đoán. Lời khuyên an toàn: trong block, dùng `const f = () => {}` thay cho function declaration.
:::
:::en
## 6. Block scope: what happens when you enter a pair of braces

When the engine enters a block containing `let`, `const`, `class` (or function declarations in strict mode), it:

1. Creates a new **declarative environment record** for the block, with the current LexicalEnvironment as its outer.
2. Creates bindings for every `let`/`const`/`class` in the block, uninitialized. Function declarations in the block are initialized immediately with the function object.
3. Sets the context's LexicalEnvironment to this new record. **The VariableEnvironment doesn't change**, so a `var` inside the block still goes to the function's scope.
4. Runs the block's statements.
5. On leaving the block (even via an error or `break`): restores the old LexicalEnvironment. Nothing points to the block's record any more (unless a closure holds it), so the garbage collector can reclaim it.

So block scope is very cheap, and engines often optimize it away when it isn't needed. Don't hesitate to use blocks to limit a variable's lifetime.

⚠️ **Function declarations inside blocks** have a messy history. In strict mode (and in modules) they exist only inside the block. In sloppy mode, browsers apply extra backward-compatibility rules (Annex B of the spec) that make the function name also appear in the enclosing function's scope in fairly surprising ways. Safe advice: inside blocks, use `const f = () => {}` instead of a function declaration.
:::

:::vi
## 7. Hoisting của từng loại khai báo

Gom các bước ở mục 3 lại, ta có bảng hành vi của từng loại khai báo. Cột cuối cho biết chuyện gì xảy ra khi truy cập trước dòng khai báo.
:::
:::en
## 7. Hoisting for each kind of declaration

Putting the steps from section 3 together gives the behavior of each kind of declaration. The last column says what happens when you access it before its declaration line.
:::

| Khai báo / Declaration | Scope | Pha 1 / Phase 1 | Truy cập sớm / Early access |
|---|---|---|---|
| `var x` | Function | Tạo + `undefined` / Created + `undefined` | `undefined` |
| `let x` / `const x` | Block | Tạo, chưa khởi tạo / Created, uninitialized | ❌ `ReferenceError` (TDZ) |
| `class C {}` | Block | Tạo, chưa khởi tạo / Created, uninitialized | ❌ `ReferenceError` (TDZ) |
| `function f() {}` | Function (block in strict mode) | Tạo + object hàm / Created + function object | ✅ Gọi được / Callable |
| `var f = function () {}` | Function | Như `var` / Like `var` | `undefined`, gọi thì ❌ `TypeError: f is not a function` / calling throws `TypeError` |
| `const f = () => {}` | Block | Như `const` / Like `const` | ❌ `ReferenceError` (TDZ) |
| `import { a } from './m.js'` | Module | Liên kết trước khi chạy / Linked before running | ✅ Dùng được / Usable |

```js
console.log(a) // undefined (var: created and initialized in phase 1)
var a = 1

sayHi() // 'hi' (function declaration: full function object from phase 1)
function sayHi() { console.log('hi') }

console.log(b) // ❌ ReferenceError: Cannot access 'b' before initialization
let b = 2

greet() // ❌ ReferenceError (greet is a const in its TDZ)
const greet = () => console.log('hello')

run() // ❌ TypeError: run is not a function (run is a var holding undefined)
var run = function () {}

// Name clash: function wins in phase 1, then the var assignment runs in phase 2
console.log(typeof dup) // 'function'
var dup = 1
function dup() {}
console.log(typeof dup) // 'number'
```

:::vi
Ví dụ cuối (`dup`) đáng phân tích: ở pha 1, bước `var` tạo `dup = undefined`, rồi bước function ghi đè thành object hàm. Ở pha 2, dòng `var dup = 1` thực chất là phép gán `dup = 1`, nên sau đó `typeof dup` là `'number'`. Dòng `function dup() {}` ở pha 2 không làm gì.

Một chi tiết hay bị hỏi: **named function expression**. Trong `const f = function inner() {}`, tên `inner` chỉ tồn tại **bên trong** thân hàm (để hàm tự gọi đệ quy), không xuất hiện ở scope bên ngoài.
:::
:::en
The last example (`dup`) is worth tracing: in phase 1, the `var` step creates `dup = undefined`, then the function step overwrites it with the function object. In phase 2, the line `var dup = 1` is effectively the assignment `dup = 1`, so afterwards `typeof dup` is `'number'`. The `function dup() {}` line does nothing in phase 2.

A detail interviewers like: **named function expressions**. In `const f = function inner() {}`, the name `inner` exists only **inside** the function body (so it can call itself recursively); it doesn't appear in the outer scope.
:::

:::vi
## 8. Temporal Dead Zone: vì sao có, và nó chặn những gì

**TDZ** là khoảng thời gian từ lúc scope bắt đầu (binding được tạo ở pha 1) tới lúc dòng khai báo chạy xong (binding được khởi tạo). Chữ "temporal" (thời gian) quan trọng: TDZ tính theo **thứ tự thực thi**, không theo vị trí dòng code. Một hàm được viết phía trên `let x` vẫn dùng được `x`, miễn là nó được **gọi** sau khi `let x` đã chạy.

Vòng đời của một binding có thể mô tả bằng sơ đồ trạng thái bên dưới. Hãy so sánh nhánh `var` với nhánh `let`/`const`.
:::
:::en
## 8. The Temporal Dead Zone: why it exists and what it blocks

The **TDZ** is the time between the start of the scope (binding created in phase 1) and the moment the declaration line finishes (binding initialized). The word "temporal" matters: the TDZ is about **execution order**, not line position. A function written above `let x` can still use `x`, as long as it's **called** after `let x` has run.

A binding's lifecycle can be drawn as the state diagram below. Compare the `var` branch with the `let`/`const` branch.
:::

```mermaid
stateDiagram-v2
    [*] --> VarCreated: "phase 1, var"
    VarCreated --> VarUndefined: "initialized immediately"
    VarUndefined --> VarAssigned: "phase 2, assignment line"
    [*] --> Uninitialized: "phase 1, let / const / class"
    Uninitialized --> Uninitialized: "read or write throws ReferenceError (TDZ)"
    Uninitialized --> Initialized: "phase 2, declaration line runs"
    Initialized --> Initialized: "let can be reassigned, const cannot"
    VarAssigned --> [*]: "scope ends"
    Initialized --> [*]: "scope ends"
```

:::vi
Vì sao chuẩn ES2015 lại thiết kế TDZ thay vì cho `let` khởi tạo bằng `undefined` như `var`?

- **Với `const`, không có giá trị "trước" hợp lệ.** Nếu `const x` có thể đọc ra `undefined` trước rồi sau đó thành `5`, thì `const` không còn là hằng: cùng một tên mà có hai giá trị trong đời. TDZ đảm bảo mọi lần đọc `const` thành công đều thấy đúng một giá trị.
- **Bắt lỗi sớm.** Đọc biến trước khi gán gần như luôn là bug. `var` che giấu bug đó bằng `undefined` lặng lẽ lan đi, tới khi gây lỗi ở một chỗ xa. TDZ làm chương trình dừng ngay tại chỗ sai.
- **Ngữ nghĩa nhất quán cho shadowing.** Như ví dụ dưới đây, một khi block có `let x`, mọi `x` trong block đều chỉ về biến trong block, từ dòng đầu tiên. Không có chuyện nửa đầu block dùng `x` bên ngoài, nửa sau dùng `x` bên trong.

Hai hệ quả ít ai để ý: `typeof` **không** an toàn trong TDZ (`typeof x` ném lỗi nếu `x` đang ở TDZ, trong khi với tên chưa khai báo nó trả `'undefined'`), và giá trị mặc định của tham số cũng có TDZ (`function f(a = b, b = 1)` lỗi khi gọi `f()`, vì `b` chưa khởi tạo lúc tính `a`).
:::
:::en
Why did ES2015 design a TDZ instead of letting `let` start as `undefined` like `var`?

- **For `const`, there is no valid "before" value.** If `const x` could read as `undefined` first and `5` later, it wouldn't be a constant: one name with two values in its lifetime. The TDZ guarantees that every successful read of a `const` sees exactly one value.
- **Catching bugs early.** Reading a variable before assigning it is almost always a bug. `var` hides that bug behind a silent `undefined` that spreads until it fails somewhere far away. The TDZ stops the program right where it went wrong.
- **Consistent shadowing semantics.** As the example below shows, once a block has `let x`, every `x` in the block refers to the block's variable, from the first line. There's no situation where the first half of the block uses the outer `x` and the second half the inner one.

Two lesser-known consequences: `typeof` is **not** safe in the TDZ (`typeof x` throws if `x` is in its TDZ, while for an undeclared name it returns `'undefined'`), and default parameter values have a TDZ too (`function f(a = b, b = 1)` throws when called as `f()`, because `b` isn't initialized when `a` is evaluated).
:::

```js
let x = 'outer'
{
  console.log(x) // ❌ ReferenceError, NOT 'outer': the inner x already exists (uninitialized)
  let x = 'inner'
}

// TDZ is about time, not position
function readLater() { return value } // written above the declaration...
const value = 10
console.log(readLater()) // 10 ✅ ...but called after it ran

console.log(typeof notDeclared) // 'undefined' (no binding at all)
console.log(typeof inTdz)       // ❌ ReferenceError
let inTdz = 1

function f(a = b, b = 1) { return [a, b] }
f()     // ❌ ReferenceError: b is in its TDZ when a's default is evaluated
f(0)    // [0, 1] ✅
```

:::vi
## 9. var, let, const: so sánh đầy đủ và `const` thật sự khóa cái gì
:::
:::en
## 9. var, let, const: full comparison and what `const` really locks
:::

| | `var` | `let` | `const` |
|---|---|---|---|
| Scope | Function | Block | Block |
| Hoisting | `undefined` | TDZ | TDZ |
| Khai báo lại cùng scope / Redeclare in same scope | ✅ | ❌ `SyntaxError` | ❌ `SyntaxError` |
| Gán lại / Reassign | ✅ | ✅ | ❌ `TypeError` |
| Bắt buộc có giá trị ban đầu / Initializer required | ❌ | ❌ | ✅ |
| Property trên global object (script thường) / Global object property (classic script) | ✅ | ❌ | ❌ |
| Binding mới mỗi vòng `for` / Fresh binding per `for` iteration | ❌ | ✅ | ✅ (`for...of`/`for...in`) |

:::vi
**`const` khóa binding, không khóa giá trị.** Binding là mối nối giữa tên và một giá trị. Với giá trị nguyên thủy (số, chuỗi...), khóa binding cũng đồng nghĩa không đổi được giá trị, vì giá trị nguyên thủy vốn bất biến. Nhưng với object hay array, binding chỉ giữ một **tham chiếu** tới object nằm trên heap. `const` ngăn bạn trỏ tên sang object khác, nhưng không ngăn bạn sửa object đó. Muốn khóa nội dung thì dùng `Object.freeze`, và nhớ rằng nó chỉ đóng băng **một tầng** (shallow): object lồng bên trong vẫn sửa được.

`SyntaxError` khi khai báo lại `let` được phát hiện **lúc parse**, trước khi chạy dòng nào, vì engine đã biết hết khai báo ở bước parse. Nên cả file không chạy được, kể cả những dòng phía trên.

**Quy tắc thực tế:** mặc định dùng `const`. Dùng `let` khi thật sự cần gán lại (biến đếm, biến tích lũy). Không dùng `var` trong code mới. Lợi ích của `const` không phải hiệu năng mà là **thông tin cho người đọc**: thấy `let` là biết biến này sẽ bị gán lại ở đâu đó, cần chú ý.
:::
:::en
**`const` locks the binding, not the value.** A binding is the link between a name and a value. For primitives (numbers, strings...), locking the binding also means the value can't change, since primitives are immutable anyway. But for objects and arrays, the binding only holds a **reference** to an object on the heap. `const` stops you from pointing the name at a different object, but not from modifying that object. To lock the contents, use `Object.freeze`, and remember it's **shallow**: nested objects can still be modified.

The `SyntaxError` for redeclaring a `let` is detected **at parse time**, before any line runs, because the engine knows every declaration after parsing. So the whole file fails to run, including the lines above it.

**Rule of thumb:** use `const` by default. Use `let` only when you really need to reassign (counters, accumulators). Don't use `var` in new code. The benefit of `const` isn't performance but **information for the reader**: seeing `let` tells you this variable gets reassigned somewhere, so pay attention.
:::

```js
const user = { name: 'An', address: { city: 'Hà Nội' } }
user.name = 'Bình'  // ✅ mutating the object, not the binding
user = {}           // ❌ TypeError: Assignment to constant variable

const frozen = Object.freeze(user)
frozen.name = 'Chi'              // ignored (throws TypeError in strict mode)
frozen.address.city = 'Huế'      // ✅ still works: freeze is shallow

let count = 1
let count = 2 // ❌ SyntaxError at parse time: nothing in this file runs
```

:::vi
## 10. Bẫy kinh điển: vòng lặp với var và binding mới mỗi vòng của let

Đây là câu hỏi phỏng vấn gặp nhiều nhất về chủ đề này. Đọc code, đoán output, rồi xem giải thích cơ chế.
:::
:::en
## 10. The classic trap: loops with var, and let's per-iteration bindings

This is the most common interview question on this topic. Read the code, predict the output, then read the mechanism.
:::

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 0)
}
// 3 3 3

for (let j = 0; j < 3; j++) {
  setTimeout(() => console.log(j), 0)
}
// 0 1 2
```

:::vi
**Với `var`:** `i` nằm trong VariableEnvironment của hàm (hoặc global), nên cả vòng lặp chỉ có **một** binding `i`. Mỗi arrow function được tạo trong vòng lặp lưu `[[Environment]]` trỏ tới **cùng** environment đó. Ba callback không chạy ngay: `setTimeout` chỉ xếp chúng vào task queue, và chúng chỉ chạy khi script hiện tại đã xong (xem [Event loop](#/frontend/junior/event-loop)). Lúc đó vòng lặp đã kết thúc với `i = 3`, nên cả ba đều đọc ra `3`.

**Với `let`:** chuẩn ECMAScript quy định riêng cho vòng `for` có `let` ở phần khởi tạo. Engine làm như sau (thủ tục *CreatePerIterationEnvironment*):

1. Tạo environment cho phần khởi tạo, chạy `let j = 0`.
2. Trước vòng đầu tiên, tạo một environment **mới** cho lần lặp, **sao chép** giá trị hiện tại của `j` vào đó.
3. Kiểm tra điều kiện, chạy thân vòng lặp. Arrow function tạo ra ở đây trỏ tới environment của **lần lặp này**.
4. Cuối mỗi lần lặp, lại tạo một environment mới, sao chép giá trị `j` sang, **rồi mới** chạy `j++` trên bản sao mới.
5. Lặp lại từ bước 3 cho tới khi điều kiện sai.

Nhờ sao chép trước khi tăng, environment của lần lặp cũ giữ nguyên giá trị của nó. Bảng sau cho thấy trạng thái khi vòng lặp kết thúc:
:::
:::en
**With `var`:** `i` lives in the function's (or global) VariableEnvironment, so the whole loop has just **one** binding `i`. Each arrow function created in the loop stores an `[[Environment]]` pointing to that **same** environment. The three callbacks don't run right away: `setTimeout` only queues them as tasks, and they run once the current script has finished (see [Event loop](#/frontend/junior/event-loop)). By then the loop has ended with `i = 3`, so all three read `3`.

**With `let`:** the ECMAScript spec has a special rule for `for` loops with `let` in the initializer. The engine does this (the *CreatePerIterationEnvironment* procedure):

1. Create an environment for the initializer and run `let j = 0`.
2. Before the first iteration, create a **new** environment for the iteration and **copy** the current value of `j` into it.
3. Check the condition, run the body. Any arrow function created here points to **this iteration's** environment.
4. At the end of each iteration, create another new environment, copy `j` into it, **and only then** run `j++` on the new copy.
5. Repeat from step 3 until the condition is false.

Because the copy happens before the increment, the old iteration's environment keeps its value. The table shows the state once the loop has finished:
:::

| | `var i` | `let j` |
|---|---|---|
| Số binding / Number of bindings | 1 | 4 (j = 0, 1, 2, và / and 3 khi điều kiện sai / when the condition fails) |
| Callback 1 trỏ tới / Callback 1 points to | binding `i` (= 3) | env lần lặp 1 / iteration 1 env (j = 0) |
| Callback 2 trỏ tới / Callback 2 points to | binding `i` (= 3) | env lần lặp 2 / iteration 2 env (j = 1) |
| Callback 3 trỏ tới / Callback 3 points to | binding `i` (= 3) | env lần lặp 3 / iteration 3 env (j = 2) |
| Output | `3 3 3` | `0 1 2` |

:::vi
Sơ đồ dưới đây vẽ cùng ý đó: bên trái ba callback cùng trỏ vào một binding, bên phải mỗi callback có environment riêng.
:::
:::en
The diagram below draws the same idea: on the left, three callbacks share one binding; on the right, each callback has its own environment.
:::

```mermaid
flowchart LR
    subgraph VarLoop["for (var i ...)"]
        C1["callback 1"] --> VI["one binding i = 3"]
        C2["callback 2"] --> VI
        C3["callback 3"] --> VI
    end
    subgraph LetLoop["for (let j ...)"]
        D1["callback 1"] --> E1["iteration env j = 0"]
        D2["callback 2"] --> E2["iteration env j = 1"]
        D3["callback 3"] --> E3["iteration env j = 2"]
    end
```

:::vi
Trước khi có `let` (ES2015), cách sửa là dùng **IIFE** (hàm gọi ngay) để tạo một function scope mới cho mỗi lần lặp, truyền `i` vào làm tham số. Mỗi lần gọi IIFE tạo một environment mới có binding `j` riêng, đúng như cách `let` làm tự động. Hiểu được điều này cho thấy bạn nắm cơ chế, không chỉ thuộc lòng đáp án.

Lưu ý: binding mới mỗi vòng chỉ có ích khi có closure giữ lại environment của từng vòng. Nếu thân vòng lặp không tạo hàm nào, engine có thể tối ưu bỏ việc sao chép, nên bạn không phải lo về hiệu năng.
:::
:::en
Before `let` (ES2015), the fix was an **IIFE** (immediately invoked function expression) to create a new function scope per iteration, passing `i` in as a parameter. Each IIFE call creates a new environment with its own `j` binding, exactly what `let` does automatically. Explaining this shows you understand the mechanism, not just the memorized answer.

Note: per-iteration bindings only matter when a closure keeps an iteration's environment alive. If the loop body creates no functions, engines can optimize the copying away, so there's no performance worry.
:::

```js
// Pre-ES2015 fix: an IIFE creates a new scope (and a new j) per iteration
for (var i = 0; i < 3; i++) {
  (function (j) {
    setTimeout(() => console.log(j), 0)
  })(i)
}
// 0 1 2

// const also works in for...of / for...in: each iteration gets a fresh binding
for (const item of ['a', 'b']) {
  setTimeout(() => console.log(item), 0) // 'a', 'b'
}
// But NOT in a classic for: the j++ step would reassign a const
// for (const k = 0; k < 3; k++) {} // ❌ TypeError after the first iteration
```

:::vi
## 11. Global scope: vì sao `var` dính vào `window` còn `let` thì không

Global scope đặc biệt hơn các scope khác. Environment record của global là một record **ghép** gồm hai phần:

- **Object record:** dựa trên chính **global object** (`window` trong trình duyệt, `globalThis` ở mọi môi trường). `var` và function declaration ở cấp cao nhất của script đi vào đây, nên chúng trở thành property của `window`. Các API có sẵn như `alert`, `setTimeout`, `document` cũng nằm ở đây.
- **Declarative record:** nơi chứa `let`, `const`, `class` ở cấp cao nhất. Chúng là biến global (mọi script đều thấy) nhưng **không** là property của `window`.

Khi tra một tên ở global, engine tìm trong declarative record trước, rồi mới tới object record. Hệ quả thực tế:

1. `var name = 'x'` ở global **ghi đè** `window.name`, một property có sẵn của trình duyệt (và `window.name` luôn bị ép thành chuỗi). Đây là ví dụ thật về việc `var` global va chạm với API trình duyệt.
2. Mọi thẻ `<script>` cổ điển trên cùng một trang **dùng chung** global scope. Hai script cùng khai báo `let config` sẽ làm script thứ hai ném `SyntaxError`, còn hai `var config` thì lặng lẽ ghi đè nhau.
3. **ES module** (`<script type="module">`) có **module scope** riêng nằm giữa code của bạn và global. Ở đó, kể cả `var` cũng không thành property của `window`, và module luôn chạy ở strict mode. Đây là một lý do nữa để dùng module trong code hiện đại (xem [ES modules](#/frontend/junior/es-modules)).
:::
:::en
## 11. Global scope: why `var` sticks to `window` and `let` doesn't

Global scope is special. The global environment record is a **composite** of two parts:

- **An object record:** backed by the **global object** itself (`window` in browsers, `globalThis` everywhere). Top-level `var` and function declarations in a script go here, so they become properties of `window`. Built-in APIs like `alert`, `setTimeout` and `document` live here too.
- **A declarative record:** holds top-level `let`, `const` and `class`. They're global variables (every script sees them) but **not** properties of `window`.

When resolving a name at global level, the engine checks the declarative record first, then the object record. Practical consequences:

1. `var name = 'x'` at the top level **overwrites** `window.name`, a built-in browser property (and `window.name` is always coerced to a string). It's a real example of a global `var` colliding with a browser API.
2. All classic `<script>` tags on a page **share** the global scope. If two scripts both declare `let config`, the second throws a `SyntaxError`, while two `var config` silently overwrite each other.
3. **ES modules** (`<script type="module">`) get their own **module scope** between your code and global. There, even `var` doesn't become a `window` property, and modules always run in strict mode. One more reason to use modules in modern code (see [ES modules](#/frontend/junior/es-modules)).
:::

```mermaid
flowchart TD
    Code["Top-level code of a classic script"] --> Q{"Declared with?"}
    Q -- "var / function" --> OR["Global object record = window properties"]
    Q -- "let / const / class" --> DR["Global declarative record, not on window"]
    Q -- "nothing, sloppy-mode assignment" --> IMP["Implicit global, becomes a window property"]
    Q -- "nothing, strict mode or module" --> ERR["ReferenceError"]
    MOD["Top-level code of an ES module"] --> MS["Module scope: var, let, const all stay here"]
    MS -- "outer" --> DR
    DR -- "lookup falls back to" --> OR
```

```js
// Classic script (not a module), sloppy mode
var a = 1
let b = 2
function f() {}
console.log(window.a, window.b, typeof window.f) // 1 undefined 'function'

function leak() {
  oops = 42 // no declaration: implicit global in sloppy mode
}
leak()
console.log(window.oops) // 42 ❌ accidental global

// With 'use strict' (or inside a module), the same assignment throws:
// ReferenceError: oops is not defined
```

:::vi
## 12. Lỗi hay gặp

- **Nói "`let`/`const` không được hoist".** Sai. Chúng được tạo ở pha 1 nhưng chưa khởi tạo. Bằng chứng là ví dụ shadowing ở mục 8 ném `ReferenceError` thay vì in biến bên ngoài.
- **Nghĩ hoisting là "di chuyển code lên đầu".** Không có gì bị di chuyển. Mô hình đúng là hai pha: tạo binding, rồi chạy câu lệnh.
- **Nghĩ `const` làm object bất biến.** `const` chỉ khóa binding. Cần bất biến thì dùng `Object.freeze` (nông) hoặc cấu trúc dữ liệu bất biến.
- **Quên khai báo biến.** Ở sloppy mode, `total = 0` trong hàm tạo ra biến global ngầm. Dùng strict mode, module, và linter (quy tắc `no-undef`) để bắt lỗi này.
- **Dùng `typeof x === 'undefined'` để kiểm tra một biến `let` có thể đang ở TDZ.** `typeof` chỉ an toàn với tên chưa khai báo, không an toàn trong TDZ.
- **Gọi function expression trước dòng gán.** `var f = function(){}` gọi sớm ra `TypeError`, `const f = () => {}` gọi sớm ra `ReferenceError`. Chỉ function declaration mới gọi sớm được.
- **Dùng `var` trong vòng lặp có callback bất đồng bộ.** Kết quả là mọi callback thấy giá trị cuối cùng. Dùng `let`.
:::
:::en
## 12. Common mistakes

- **Saying "`let`/`const` aren't hoisted".** Wrong. They're created in phase 1 but left uninitialized. The proof is the shadowing example in section 8, which throws a `ReferenceError` instead of printing the outer variable.
- **Thinking hoisting "moves code to the top".** Nothing moves. The correct model is two phases: create bindings, then run statements.
- **Thinking `const` makes an object immutable.** `const` only locks the binding. For immutability use `Object.freeze` (shallow) or immutable data structures.
- **Forgetting to declare a variable.** In sloppy mode, `total = 0` inside a function creates an implicit global. Use strict mode, modules and a linter (the `no-undef` rule) to catch it.
- **Using `typeof x === 'undefined'` on a `let` that may be in its TDZ.** `typeof` is only safe for undeclared names, not inside the TDZ.
- **Calling a function expression before its assignment.** Early `var f = function(){}` calls throw `TypeError`; early `const f = () => {}` calls throw `ReferenceError`. Only function declarations can be called early.
- **Using `var` in a loop with async callbacks.** Every callback sees the final value. Use `let`.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. let và const có được hoist không? / Are let and const hoisted?</summary>

:::vi
Có. Ở pha tạo của scope, engine tạo binding cho `let`/`const` nhưng không khởi tạo chúng, trong khi `var` được khởi tạo luôn bằng `undefined`. Từ đầu scope tới dòng khai báo là temporal dead zone, truy cập vào sẽ ném `ReferenceError: Cannot access before initialization`. Bằng chứng: nếu có `let x` ở ngoài và trong block có `let x` phía dưới, thì `console.log(x)` ở đầu block ném lỗi chứ không in `x` bên ngoài, nghĩa là `x` bên trong đã tồn tại từ đầu block.
:::
:::en
Yes. In the scope's creation phase, the engine creates bindings for `let`/`const` but doesn't initialize them, whereas `var` is initialized to `undefined` right away. From the start of the scope to the declaration line is the temporal dead zone, and access there throws `ReferenceError: Cannot access before initialization`. Proof: with an outer `let x` and a `let x` further down inside a block, `console.log(x)` at the top of the block throws instead of printing the outer `x`, meaning the inner `x` already exists from the start of the block.
:::

</details>

<details>
<summary>Q2. Đoán output / Predict the output</summary>

```js
var x = 1
function f() {
  console.log(x)
  if (false) {
    var x = 2
  }
  console.log(x)
}
f()
```

:::vi
In ra `undefined` hai lần. Ở pha tạo của `f`, engine tạo binding `x = undefined` trong scope của hàm, vì `var` bỏ qua block và việc khai báo được xử lý bất kể nhánh `if` có chạy hay không. Binding này che `x` toàn cục. Phép gán `x = 2` không bao giờ chạy vì điều kiện sai, nên `x` cục bộ giữ nguyên `undefined`.
:::
:::en
It prints `undefined` twice. In `f`'s creation phase, the engine creates a binding `x = undefined` in the function scope, because `var` ignores blocks and declarations are processed whether or not the `if` branch runs. This binding shadows the global `x`. The assignment `x = 2` never runs since the condition is false, so the local `x` stays `undefined`.
:::

</details>

<details>
<summary>Q3. Function declaration và function expression khác nhau thế nào? / Function declaration vs function expression?</summary>

:::vi
`function f() {}` là declaration: ở pha tạo, binding `f` được gán luôn object hàm hoàn chỉnh, nên gọi được trước dòng khai báo. `const f = function () {}` hay `const f = () => {}` là expression: object hàm chỉ được tạo khi pha thực thi chạy tới dòng đó, và binding tuân theo quy tắc của biến chứa nó. Với `const`/`let`, gọi sớm ném `ReferenceError` (TDZ). Với `var`, `f` đang là `undefined` nên gọi sớm ném `TypeError: f is not a function`. Ngoài ra, tên của named function expression chỉ thấy được bên trong chính hàm đó.
:::
:::en
`function f() {}` is a declaration: in the creation phase, binding `f` is assigned the complete function object, so it can be called before the declaration line. `const f = function () {}` or `const f = () => {}` is an expression: the function object is only created when execution reaches that line, and the binding follows the rules of the variable holding it. With `const`/`let`, an early call throws `ReferenceError` (TDZ). With `var`, `f` is `undefined`, so an early call throws `TypeError: f is not a function`. Also, a named function expression's name is only visible inside that function.
:::

</details>

<details>
<summary>Q4. Vì sao vòng for với var in 3 3 3, còn với let in 0 1 2? / Why does a for loop with var print 3 3 3 but with let print 0 1 2?</summary>

:::vi
Với `var`, cả vòng lặp chỉ có một binding `i` trong scope của hàm. Ba callback của `setTimeout` đều là closure trỏ tới cùng environment đó, và chúng chỉ chạy sau khi vòng lặp xong, lúc `i` đã là 3. Với `let`, chuẩn quy định mỗi lần lặp có một environment mới: engine sao chép giá trị `i` sang environment mới rồi mới tăng, nên mỗi callback giữ binding của riêng lần lặp nó được tạo. Trước ES2015 người ta mô phỏng điều này bằng IIFE nhận `i` làm tham số.
:::
:::en
With `var`, the whole loop has one binding `i` in the function scope. The three `setTimeout` callbacks are closures pointing to that same environment, and they run only after the loop has finished, when `i` is already 3. With `let`, the spec gives each iteration a new environment: the engine copies `i` into the new environment before incrementing, so each callback keeps the binding of the iteration where it was created. Before ES2015 this was emulated with an IIFE taking `i` as a parameter.
:::

</details>

<details>
<summary>Q5. Vì sao không nên dùng var? / Why avoid var?</summary>

:::vi
`var` bỏ qua block scope nên biến trong `if`/`for` rò ra ngoài. Nó cho khai báo lại mà không báo lỗi, nên hai đoạn code có thể vô tình ghi đè biến của nhau. Truy cập trước khai báo ra `undefined` thay vì lỗi, nên bug bị che giấu. Ở cấp cao nhất của script, nó tạo property trên `window` và có thể đụng các property có sẵn như `window.name`. Và trong vòng lặp có callback, mọi callback dùng chung một binding. `let`/`const` khắc phục tất cả những điểm này.
:::
:::en
`var` ignores block scope, so variables in `if`/`for` leak out. It allows silent redeclaration, so two pieces of code can accidentally overwrite each other's variables. Early access gives `undefined` instead of an error, hiding bugs. At the top level of a script it creates a property on `window` and can collide with built-ins like `window.name`. And in loops with callbacks, every callback shares one binding. `let`/`const` fix all of these.
:::

</details>

<details>
<summary>Q6. Đoán output / Predict the output</summary>

```js
function test() {
  console.log(typeof foo)
  var foo = 'bar'
  function foo() {}
  console.log(typeof foo)
}
test()
```

:::vi
In ra `'function'` rồi `'string'`. Ở pha tạo, bước `var` tạo `foo = undefined`, rồi bước function declaration ghi đè `foo` thành object hàm. Nên ở dòng đầu `typeof foo` là `'function'`. Ở pha thực thi, `var foo = 'bar'` chỉ còn là phép gán, `foo` thành chuỗi. Dòng `function foo() {}` không làm gì ở pha thực thi.
:::
:::en
It prints `'function'` then `'string'`. In the creation phase, the `var` step creates `foo = undefined`, then the function declaration step overwrites `foo` with the function object. So on the first line `typeof foo` is `'function'`. In the execution phase, `var foo = 'bar'` is just an assignment, making `foo` a string. The `function foo() {}` line does nothing during execution.
:::

</details>

:::vi
## 14. Tóm tắt

- Mỗi lần chạy hàm, engine tạo execution context theo **hai pha**: pha tạo binding cho mọi khai báo, rồi pha chạy câu lệnh. "Hoisting" là hệ quả của pha tạo, không có code nào bị di chuyển.
- `var` được khởi tạo bằng `undefined` ở pha tạo; function declaration được gán object hàm; `let`/`const`/`class` được tạo nhưng **chưa khởi tạo** (TDZ).
- Scope chain là chuỗi environment record nối bằng con trỏ outer, xác định bởi **nơi hàm được viết** (lexical scope). Lookup đi từ trong ra ngoài và dừng ở binding đầu tiên.
- `var` theo function scope vì nằm trong VariableEnvironment; `let`/`const` theo block scope vì mỗi block có environment record riêng.
- `for (let ...)` tạo binding mới mỗi vòng (sao chép trước khi tăng), nên closure trong vòng lặp giữ đúng giá trị.
- Ở global, `var`/function thành property của `window`, `let`/`const` thì không; module có scope riêng.
- Mặc định `const`, cần gán lại thì `let`, không dùng `var`. `const` khóa binding, không khóa object.
:::
:::en
## 14. Summary

- For every function run, the engine builds an execution context in **two phases**: create bindings for all declarations, then run statements. "Hoisting" is a consequence of the creation phase; no code moves.
- `var` is initialized to `undefined` in the creation phase; function declarations get the function object; `let`/`const`/`class` are created but **uninitialized** (TDZ).
- The scope chain is a chain of environment records linked by outer pointers, decided by **where a function is written** (lexical scope). Lookup goes inside out and stops at the first binding.
- `var` is function-scoped because it lives in the VariableEnvironment; `let`/`const` are block-scoped because each block gets its own environment record.
- `for (let ...)` creates a fresh binding per iteration (copied before the increment), so closures in the loop keep the right value.
- At global level, `var`/functions become `window` properties while `let`/`const` don't; modules have their own scope.
- Default to `const`, use `let` to reassign, avoid `var`. `const` locks the binding, not the object.
:::
