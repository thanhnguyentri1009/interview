---
title_vi: "JavaScript engine: V8, JIT, hidden class"
title_en: "JavaScript engines: V8, JIT, hidden classes"
summary_vi: "JavaScript là ngôn ngữ động, vậy sao nó có thể chạy nhanh gần ngôn ngữ biên dịch? Bài này đi từng bước qua pipeline của V8: parse và lazy parsing, bytecode của Ignition và feedback vector, hidden class và chuỗi transition, inline cache, các tầng JIT và speculation, deoptimization xảy ra thế nào, elements kind, garbage collector theo thế hệ, kèm những gì thực sự hữu ích khi viết code."
summary_en: "JavaScript is a dynamic language, so how can it run close to compiled-language speed? This walks step by step through V8's pipeline: parsing and lazy parsing, Ignition bytecode and the feedback vector, hidden classes and transition chains, inline caches, the JIT tiers and speculation, how deoptimization actually happens, elements kinds and the generational garbage collector, plus what actually matters when writing code."
tags: javascript, v8, performance, jit, internals, senior, interview
---

:::vi
## 1. Vấn đề: ngôn ngữ động thì chạy chậm?

Trong C++ hay Java, compiler biết trước `point.x` nằm ở offset nào trong bộ nhớ, nên truy cập thuộc tính chỉ là một lệnh đọc. Trong JavaScript, object là "từ điển" có thể thêm, xóa thuộc tính bất cứ lúc nào, và một biến có thể là số lúc này, chuỗi lúc khác. Nếu engine thực thi đúng như ngữ nghĩa ngôn ngữ, mỗi `point.x` sẽ là một lần tra bảng băm (có khi phải đi lên cả prototype chain), mỗi `a + b` phải kiểm tra kiểu của cả hai vế rồi chọn giữa cộng số, nối chuỗi hay gọi `valueOf`. Rất chậm.

Các engine hiện đại (**V8** trong Chrome, Edge, Node.js, Deno; **SpiderMonkey** trong Firefox; **JavaScriptCore** trong Safari, Bun) giải quyết bằng một ý tưởng: **phần lớn code thực tế không động như ngôn ngữ cho phép**. Một hàm thường nhận cùng kiểu đối số, object tạo từ cùng một chỗ thường có cùng hình dạng. Engine làm bốn việc lặp đi lặp lại:

1. **Quan sát** code khi chạy (ghi lại kiểu và hình dạng đã gặp ở từng chỗ).
2. **Đoán** rằng tương lai sẽ giống quá khứ.
3. **Biên dịch** ra mã máy tối ưu cho đúng trường hợp đã đoán, kèm các kiểm tra nhỏ để phát hiện đoán sai.
4. **Quay lui (deoptimize)** an toàn về chế độ chậm nhưng đúng khi đoán sai.

Ở cấp Senior, bạn không cần thuộc từng chi tiết nội bộ (chúng thay đổi theo phiên bản), nhưng cần hiểu mô hình để: giải thích vì sao một đoạn code nóng chậm bất thường, đọc được profile, và phân biệt tối ưu nào đáng làm, tối ưu nào là mê tín. Bài này dùng V8 làm ví dụ; các engine khác có kiến trúc tương tự với tên gọi khác. Những gì trong bài mô tả V8 ở các phiên bản gần đây; tên tầng và ngưỡng cụ thể có thể khác ở phiên bản bạn dùng.
:::
:::en
## 1. The problem: aren't dynamic languages slow?

In C++ or Java, the compiler knows in advance at which memory offset `point.x` lives, so a property access is one load instruction. In JavaScript, objects are "dictionaries" whose properties can be added or deleted at any time, and a variable can be a number now and a string later. If the engine executed the language semantics literally, every `point.x` would be a hash table lookup (possibly walking the prototype chain), and every `a + b` would check both operands' types and choose between numeric addition, string concatenation or calling `valueOf`. Very slow.

Modern engines (**V8** in Chrome, Edge, Node.js and Deno; **SpiderMonkey** in Firefox; **JavaScriptCore** in Safari and Bun) solve this with one idea: **most real code isn't as dynamic as the language allows**. A function usually receives the same argument types; objects created in the same place usually have the same shape. The engine repeats four things:

1. **Observe** code as it runs (record the types and shapes seen at each site).
2. **Speculate** that the future will look like the past.
3. **Compile** optimized machine code for exactly that case, with small checks that detect a wrong guess.
4. **Bail out (deoptimize)** safely to a slow-but-correct mode when the guess is wrong.

At senior level you don't need to memorize every internal detail (they change between versions), but you need the model to: explain why a hot path is unexpectedly slow, read a profile, and tell which optimizations are worth doing and which are superstition. This article uses V8 as the example; other engines have similar architectures under different names. It describes recent V8 versions; tier names and exact thresholds may differ in the version you run.
:::

:::vi
## 2. Bức tranh tổng thể: pipeline của V8

Sơ đồ dưới đây là đường đi của một hàm từ source tới mã máy và ngược lại. Hãy để ý hai mũi tên quan trọng nhất: **type feedback** chảy từ tầng thấp lên tầng cao để tầng cao biết nên đoán gì, và **deopt** đi ngược từ mã tối ưu về interpreter khi đoán sai.

1. **Parser** biến source thành **AST** (cây cú pháp trừu tượng), nhưng chỉ cho những hàm cần ngay (mục 3).
2. **Bytecode generator** dịch AST thành **bytecode** của Ignition. AST bị bỏ đi sau đó để tiết kiệm bộ nhớ.
3. **Ignition** (interpreter) chạy bytecode và ghi type feedback vào **feedback vector** của hàm.
4. Khi hàm đủ nóng, nó được đưa lên các tầng JIT: **Sparkplug** (baseline, không tối ưu), **Maglev** (tối ưu tầng giữa), **TurboFan** (tối ưu mạnh nhất). Hai tầng tối ưu đọc feedback vector để suy đoán.
5. Mã tối ưu chứa **guard**. Guard sai thì **deopt** về Ignition, hàm tiếp tục chạy đúng và thu thập feedback mới.

Vì sao nhiều tầng? Đây là trade-off giữa **thời gian biên dịch** và **tốc độ mã sinh ra**. Code chạy một lần (phần lớn code khởi tạo trang) thì thông dịch là rẻ nhất: biên dịch tối ưu sẽ tốn thời gian hơn cả việc chạy nó. Vòng lặp chạy hàng triệu lần thì đáng bỏ vài mili giây để tối ưu mạnh. Các tầng ở giữa lấp khoảng trống: Sparkplug chỉ dịch bytecode sang mã máy gần như một-đối-một để bỏ chi phí giải mã lệnh, Maglev cho mã khá tốt với chi phí biên dịch thấp hơn nhiều so với TurboFan. Sparkplug và Maglev là các tầng được thêm vào trong vài năm gần đây; trong phỏng vấn, hiểu **nguyên lý tiered compilation** quan trọng hơn thuộc tên.
:::
:::en
## 2. The big picture: V8's pipeline

The diagram below shows a function's journey from source to machine code and back. Notice the two most important arrows: **type feedback** flows from lower tiers to higher ones so the upper tiers know what to guess, and **deopt** goes back from optimized code to the interpreter when a guess is wrong.

1. The **parser** turns source into an **AST** (abstract syntax tree), but only for functions needed right now (section 3).
2. The **bytecode generator** translates the AST into Ignition **bytecode**. The AST is then discarded to save memory.
3. **Ignition** (the interpreter) runs the bytecode and writes type feedback into the function's **feedback vector**.
4. Once a function is hot enough, it moves up the JIT tiers: **Sparkplug** (baseline, no optimization), **Maglev** (mid-tier optimizer), **TurboFan** (the strongest optimizer). The two optimizing tiers read the feedback vector to speculate.
5. Optimized code contains **guards**. When a guard fails, the code **deopts** back to Ignition; the function keeps running correctly and collects new feedback.

Why several tiers? It's a trade-off between **compile time** and **speed of the generated code**. Code that runs once (most page start-up code) is cheapest to interpret: optimizing it would cost more than running it. A loop running millions of times is worth a few milliseconds of heavy optimization. The middle tiers fill the gap: Sparkplug translates bytecode to machine code almost one-to-one just to remove instruction decoding overhead, and Maglev produces decent code for far less compile time than TurboFan. Sparkplug and Maglev were added in the last few years; in an interview, understanding **the principle of tiered compilation** matters more than memorizing names.
:::

```mermaid
flowchart LR
    SRC["JS source"] --> P["Parser: full parse or pre-parse"]
    P --> AST["AST"]
    AST --> BG["Bytecode generator"]
    BG --> IGN["Ignition interpreter"]
    IGN -- "writes" --> FV["Feedback vector: types and shapes seen"]
    IGN -- "hot" --> SP["Sparkplug: baseline code"]
    SP -- "hotter" --> MG["Maglev: mid-tier optimized"]
    MG -- "very hot" --> TF["TurboFan: highly optimized"]
    FV -. "read to speculate" .-> MG
    FV -. "read to speculate" .-> TF
    MG -- "guard fails: deopt" --> IGN
    TF -- "guard fails: deopt" --> IGN
```

:::vi
## 3. Parse: vì sao kích thước JS tốn thời gian ngay cả khi chưa chạy

Trước khi chạy được dòng nào, engine phải đọc và hiểu source. Quy trình:

1. **Scanner** đọc chuỗi ký tự, tách thành **token** (từ khóa, tên biến, toán tử, literal).
2. **Parser** dựng token thành AST và xác định **scope**: biến nào thuộc hàm nào, biến nào bị closure bên trong tham chiếu (những biến này phải được cấp phát trong một **context** trên heap thay vì trên stack, vì chúng sống lâu hơn lời gọi hàm).
3. Parse đầy đủ mọi hàm ngay từ đầu là lãng phí, vì nhiều hàm không bao giờ được gọi trong phiên làm việc. Nên V8 dùng **lazy parsing**: hàm ở cấp ngoài cùng được parse đầy đủ, còn thân các hàm bên trong chỉ được **pre-parse**: kiểm tra cú pháp (vì lỗi cú pháp phải được báo ngay khi tải script) và ghi nhận biến nào bị tham chiếu từ ngoài, nhưng không dựng AST, không sinh bytecode.
4. Khi hàm được gọi lần đầu, V8 mới **parse đầy đủ** thân hàm và sinh bytecode.

Hệ quả: một hàm bị pre-parse rồi lại được gọi ngay thì bị parse **hai lần**. V8 có heuristic để đoán hàm sẽ được gọi ngay (ví dụ hàm bọc trong dấu ngoặc kiểu IIFE) và parse đầy đủ luôn. Bạn không nên viết code để chiều heuristic này, nhưng nó giải thích vì sao **lượng JS** gửi xuống ảnh hưởng thời gian khởi động: mọi byte đều phải qua scanner, kể cả code chưa bao giờ chạy. Trên điện thoại yếu, parse và compile có thể chiếm một phần đáng kể của thời gian main thread lúc tải trang. Đây là một lý do để code splitting (xem [Bundler và build tooling](#/frontend/senior/build-tooling)).

Để giảm chi phí ở lần tải sau, trình duyệt có **code cache**: kết quả biên dịch (bytecode) của script được lưu cùng HTTP cache, lần sau có thể dùng lại thay vì parse và biên dịch lại. Điều kiện kích hoạt cụ thể phụ thuộc trình duyệt và phiên bản.
:::
:::en
## 3. Parsing: why JS size costs time even before it runs

Before running a single line, the engine must read and understand the source. The process:

1. The **scanner** reads characters and splits them into **tokens** (keywords, identifiers, operators, literals).
2. The **parser** builds the AST from tokens and resolves **scopes**: which variable belongs to which function, which variables are referenced by inner closures (those must be allocated in a heap **context** rather than on the stack, because they outlive the function call).
3. Fully parsing every function up front is wasteful, since many functions are never called in a session. So V8 uses **lazy parsing**: top-level code is fully parsed, while inner function bodies are only **pre-parsed**: syntax-checked (syntax errors must be reported when the script loads) and scanned for variables referenced from outside, but no AST is built and no bytecode generated.
4. When the function is first called, V8 **fully parses** its body and generates bytecode.

The consequence: a function that is pre-parsed and then called immediately gets parsed **twice**. V8 has heuristics to guess that a function will run immediately (for example a function wrapped in parentheses, IIFE-style) and parses it fully right away. You shouldn't write code to game this heuristic, but it explains why **the amount of JS** you ship affects start-up time: every byte passes through the scanner, even code that never runs. On low-end phones, parsing and compiling can take a significant share of main-thread time during page load. That's one reason for code splitting (see [Bundlers and build tooling](#/frontend/senior/build-tooling)).

To reduce the cost on later loads, browsers have a **code cache**: a script's compilation result (bytecode) is stored alongside the HTTP cache and can be reused next time instead of parsing and compiling again. The exact trigger conditions depend on the browser and version.
:::

:::vi
## 4. Ignition: bytecode và feedback vector

Ignition là một **register machine** có một thanh ghi đặc biệt gọi là **accumulator**: phần lớn lệnh đọc hoặc ghi accumulator, nên bytecode ngắn gọn. Với hàm `add` bên dưới, bytecode (xem bằng `node --print-bytecode`, định dạng thay đổi theo phiên bản) trông đại khái như sau:

- `Ldar a1`: nạp tham số thứ hai `b` vào accumulator.
- `Add a0, [0]`: cộng tham số thứ nhất `a` với accumulator. `[0]` là **chỉ số slot trong feedback vector** dành cho phép cộng này.
- `Return`: trả giá trị trong accumulator.

Slot `[0]` là mấu chốt. Mỗi lần lệnh `Add` chạy, Ignition cập nhật slot đó: "đã thấy hai số nguyên nhỏ", rồi có thể thêm "đã thấy số thực", "đã thấy chuỗi"... Feedback chỉ **mở rộng**, không thu hẹp: một khi đã ghi "có chuỗi" thì slot đó không quay lại "chỉ số nguyên". Tương tự, mỗi phép truy cập thuộc tính `obj.x` có một slot ghi nhận các hidden class đã gặp, và mỗi lời gọi hàm có slot ghi nhận hàm nào được gọi.

Feedback vector là "trí nhớ" mà tầng tối ưu dựa vào. Theo dõi `add` qua các lần gọi:

| Lần gọi | Đối số | Feedback slot [0] sau lời gọi | Hệ quả khi tối ưu |
|---|---|---|---|
| 1 đến 1000 | `(1, 2)`, `(5, 7)`... | SignedSmall (số nguyên nhỏ) | Sinh lệnh cộng số nguyên máy, guard "cả hai là Smi, không tràn" |
| 1001 | `(1.5, 2)` | Number | Lần tối ưu sau phải cộng số thực |
| 1002 | `('a', 1)` | Any | Không còn suy đoán được, mã tối ưu phải gọi phép cộng tổng quát |

Ý nghĩa thực tế: tầng tối ưu **chỉ nhanh bằng độ ổn định của feedback**. Một hàm tiện ích dùng chung cho cả số và chuỗi sẽ có feedback "Any" và được tối ưu kém hơn hai hàm riêng.
:::
:::en
## 4. Ignition: bytecode and the feedback vector

Ignition is a **register machine** with a special register called the **accumulator**: most instructions read or write the accumulator, which keeps bytecode compact. For the `add` function below, the bytecode (view it with `node --print-bytecode`; the format varies by version) looks roughly like this:

- `Ldar a1`: load the second parameter `b` into the accumulator.
- `Add a0, [0]`: add the first parameter `a` to the accumulator. `[0]` is the **feedback vector slot index** reserved for this addition.
- `Return`: return the value in the accumulator.

Slot `[0]` is the key. Each time `Add` runs, Ignition updates that slot: "saw two small integers", then maybe "saw a double", "saw a string"... Feedback only **widens**, never narrows: once a slot records "string", it never goes back to "integers only". Likewise, each property access `obj.x` has a slot recording the hidden classes seen, and each call site has a slot recording which function was called.

The feedback vector is the "memory" the optimizing tiers rely on. Follow `add` across calls:

| Calls | Arguments | Feedback slot [0] after | Effect on optimization |
|---|---|---|---|
| 1 to 1000 | `(1, 2)`, `(5, 7)`... | SignedSmall (small integers) | Emit a machine integer add, guard "both Smi, no overflow" |
| 1001 | `(1.5, 2)` | Number | The next optimization must add doubles |
| 1002 | `('a', 1)` | Any | No more speculation possible; optimized code must call the generic add |

The practical meaning: the optimizing tier **is only as fast as the feedback is stable**. A utility function used for both numbers and strings ends up with "Any" feedback and is optimized worse than two separate functions.
:::

```js
function add(a, b) {
  return a + b
}
// Bytecode (approximate, from `node --print-bytecode --print-bytecode-filter=add`):
//   Ldar a1          ; acc = b
//   Add a0, [0]      ; acc = a + acc, record operand types in feedback slot 0
//   Return

for (let i = 0; i < 1e6; i++) add(i, 1) // feedback: small integers only → fast integer add
add(0.5, 1)                             // feedback widens to Number
add('x', 1)                             // feedback widens to Any: optimized code must handle everything
```

:::vi
## 5. Hidden class: object thực sự được lưu thế nào

**Hidden class** (V8 gọi nội bộ là **Map**, SpiderMonkey gọi là **Shape**) mô tả "hình dạng" của object: có những thuộc tính nào, theo thứ tự nào, mỗi thuộc tính nằm ở offset nào, cùng các thuộc tính phụ (writable, enumerable...). Bản thân object chỉ chứa: một con trỏ tới hidden class, và các ô giá trị. Tên thuộc tính không lưu trong từng object mà lưu một lần trong hidden class, nên hàng nghìn object cùng hình dạng tiết kiệm được rất nhiều bộ nhớ.

Hidden class được tạo dần theo **chuỗi transition**. Theo dõi đoạn code ở mục này từng bước:

| Bước | Code | Hidden class của object | Transition tree sau bước |
|---|---|---|---|
| 1 | `const a = {}` | M0 (rỗng) | M0 |
| 2 | `a.x = 1` | M1: `x` ở offset 0 | M0 → M1 (thêm `x`) |
| 3 | `a.y = 2` | M2: `x`@0, `y`@1 | M1 → M2 (thêm `y`) |
| 4 | `const b = {}; b.x = 3; b.y = 4` | đi lại M0 → M1 → M2 | không tạo mới: **dùng chung M2** |
| 5 | `const c = {}; c.y = 5` | M3: `y`@0 | M0 có thêm nhánh → M3 (thêm `y`) |
| 6 | `c.x = 6` | M4: `y`@0, `x`@1 | M3 → M4 |

Sau bước 6, `a` và `c` có cùng tập thuộc tính nhưng **khác hidden class** (M2 và M4), vì thứ tự thêm khác nhau, và `x` nằm ở offset khác nhau. Đó là lý do thứ tự gán thuộc tính quan trọng. Sơ đồ bên dưới vẽ lại cây transition này.

Vài chi tiết khác về cách lưu:
- **In-object property**: V8 dành sẵn một số ô ngay trong object (ước lượng dựa trên constructor, ví dụ số lần gán `this.x` trong thân constructor). Thuộc tính thêm vượt quá số ô này đi vào một mảng phụ (**properties backing store**), truy cập thêm một bước gián tiếp.
- **Dictionary mode**: khi object bị `delete` thuộc tính (trừ trường hợp xóa thuộc tính thêm cuối cùng, V8 có thể xử lý nhanh), hoặc bị thêm quá nhiều thuộc tính động, V8 có thể chuyển nó sang chế độ từ điển: thuộc tính lưu trong bảng băm riêng, không còn hidden class chia sẻ, inline cache không tối ưu được. Đây là lý do lời khuyên "tránh `delete` trong code nóng". Object dùng như map với key động nên thay bằng `Map`.
- **Element** (thuộc tính có key là số nguyên, như `arr[0]`) được lưu tách riêng với **named property**, theo cơ chế elements kind ở mục 9.
:::
:::en
## 5. Hidden classes: how objects are really stored

A **hidden class** (V8 calls it a **Map** internally, SpiderMonkey a **Shape**) describes an object's "shape": which properties it has, in what order, at which offset, plus attributes (writable, enumerable...). The object itself only holds a pointer to its hidden class and the value slots. Property names aren't stored in each object but once in the hidden class, so thousands of same-shaped objects save a lot of memory.

Hidden classes are built incrementally through **transition chains**. Follow the code in this section step by step:

| Step | Code | Object's hidden class | Transition tree after |
|---|---|---|---|
| 1 | `const a = {}` | M0 (empty) | M0 |
| 2 | `a.x = 1` | M1: `x` at offset 0 | M0 → M1 (add `x`) |
| 3 | `a.y = 2` | M2: `x`@0, `y`@1 | M1 → M2 (add `y`) |
| 4 | `const b = {}; b.x = 3; b.y = 4` | walks M0 → M1 → M2 again | nothing new: **shares M2** |
| 5 | `const c = {}; c.y = 5` | M3: `y`@0 | M0 gets a new branch → M3 (add `y`) |
| 6 | `c.x = 6` | M4: `y`@0, `x`@1 | M3 → M4 |

After step 6, `a` and `c` have the same set of properties but **different hidden classes** (M2 and M4), because the insertion order differs, and `x` sits at a different offset. That's why property assignment order matters. The diagram below redraws this transition tree.

A few more storage details:
- **In-object properties**: V8 reserves some slots directly inside the object (estimated from the constructor, e.g. how many `this.x` assignments its body has). Properties added beyond that go into a side array (the **properties backing store**), which costs one extra indirection.
- **Dictionary mode**: when a property is `delete`d (except deleting the most recently added one, which V8 can handle quickly), or too many properties are added dynamically, V8 may switch the object to dictionary mode: properties live in a private hash table, there's no shared hidden class, and inline caches can't optimize. That's the reason behind "avoid `delete` in hot code". Objects used as maps with dynamic keys should be a `Map` instead.
- **Elements** (properties with integer keys, like `arr[0]`) are stored separately from **named properties**, using the elements kinds covered in section 9.
:::

```mermaid
flowchart TD
    M0["M0: empty object"] -- "add x" --> M1["M1: x at 0"]
    M1 -- "add y" --> M2["M2: x at 0, y at 1"]
    M0 -- "add y" --> M3["M3: y at 0"]
    M3 -- "add x" --> M4["M4: y at 0, x at 1"]
    A["objects a and b"] -.-> M2
    C["object c"] -.-> M4
```

```js
// Same shape: both points share one hidden class → monomorphic access in norm()
class Point {
  constructor(x, y) {
    this.x = x // always initialize all fields, in the same order
    this.y = y
  }
}
const p1 = new Point(1, 2)
const p2 = new Point(3, 4)

// ❌ Same properties, different insertion order → two hidden classes
const c = {}; c.x = 1; c.y = 2
const d = {}; d.y = 2; d.x = 1

// ❌ Adding a field later creates another hidden class for some objects only
if (Math.random() > 0.5) p1.z = 0

// ❌ delete usually pushes an object into slow dictionary mode
delete p2.x // prefer p2.x = undefined (or a new object) in hot paths

// ✅ Dynamic keys: use a Map, which is designed for frequent add/remove
const cache = new Map()
cache.set(userId, data); cache.delete(userId)
```

:::vi
## 6. Inline cache: biến hidden class thành tốc độ

Hidden class tự nó chưa làm code nhanh. Thứ làm code nhanh là **inline cache (IC)**: tại mỗi vị trí truy cập thuộc tính trong code (ví dụ `p.x` trong hàm `norm`), engine ghi nhớ "lần trước gặp hidden class M2, `x` ở offset 0". Lần sau, nếu gặp lại M2, chỉ cần **so sánh một con trỏ** rồi đọc thẳng offset, không tra cứu gì cả.

Quy trình ở một vị trí truy cập `p.x`:

1. Lần đầu chạy, IC ở trạng thái **uninitialized**. Engine tra cứu đầy đủ: lấy hidden class của `p`, tìm `x` trong descriptor, nếu không có thì đi lên prototype. Sau đó ghi vào feedback slot cặp (hidden class, cách lấy `x`).
2. Lần sau gặp cùng hidden class: chỉ so sánh rồi đọc. IC là **monomorphic**.
3. Gặp hidden class thứ hai: IC thêm một cặp nữa, thành **polymorphic**. Mỗi lần truy cập phải so lần lượt với từng hidden class đã nhớ.
4. Gặp quá nhiều hidden class (V8 giới hạn số nhỏ, con số thường được nhắc là 4): IC chuyển sang **megamorphic**, bỏ cache riêng và dùng một bảng tra cứu chung toàn cục. Vẫn nhanh hơn tra cứu từ đầu, nhưng chậm hơn hẳn monomorphic.

Quan trọng hơn tốc độ của chính IC là ảnh hưởng tới **tầng tối ưu**. Khi IC monomorphic, TurboFan có thể sinh mã: "kiểm tra hidden class là M2, rồi đọc offset 0", và nếu inline được hàm thì còn gộp nhiều kiểm tra lại thành một. Với vị trí megamorphic, TurboFan không có thông tin để suy đoán, phải sinh lời gọi tra cứu tổng quát, và mất luôn cơ hội tối ưu dây chuyền phía sau. Trạng thái IC chỉ đi một chiều theo sơ đồ dưới đây (đến khi feedback bị reset, ví dụ khi hàm bị thu hồi mã).

Đây là lý do "hãy giữ object cùng hình dạng" là lời khuyên có cơ sở cho **code nóng**: một hàm xử lý dữ liệu nhận object từ năm nguồn có năm hình dạng khác nhau sẽ megamorphic dù logic không đổi. Cách sửa thường là chuẩn hóa dữ liệu thành một hình dạng ngay khi nhận (ví dụ map response API qua một hàm tạo object với đủ trường theo cùng thứ tự).
:::
:::en
## 6. Inline caches: turning hidden classes into speed

Hidden classes alone don't make code fast. What does is the **inline cache (IC)**: at each property access site in the code (e.g. `p.x` in function `norm`), the engine remembers "last time I saw hidden class M2, `x` was at offset 0". Next time, if it sees M2 again, it just **compares one pointer** and reads the offset directly, no lookup at all.

What happens at an access site `p.x`:

1. On first execution the IC is **uninitialized**. The engine does a full lookup: take `p`'s hidden class, find `x` in its descriptors, walk the prototype if needed. Then it records the pair (hidden class, how to load `x`) in the feedback slot.
2. Next time with the same hidden class: compare and load. The IC is **monomorphic**.
3. A second hidden class appears: the IC adds another pair and becomes **polymorphic**. Each access compares against each remembered hidden class in turn.
4. Too many hidden classes (V8 caps it at a small number, commonly cited as 4): the IC goes **megamorphic**, drops its private cache and uses a global shared lookup table. Still faster than a lookup from scratch, but much slower than monomorphic.

More important than the IC's own speed is its effect on the **optimizing tier**. With a monomorphic IC, TurboFan can emit "check hidden class is M2, then load offset 0", and if it inlines functions it can merge several checks into one. At a megamorphic site TurboFan has nothing to speculate on, so it emits a generic lookup call and loses the downstream optimizations too. IC state only moves in one direction, as the diagram below shows (until feedback is reset, for example when a function's code is flushed).

That's why "keep objects the same shape" is well-founded advice for **hot code**: a data-processing function that receives objects from five sources with five different shapes goes megamorphic even though the logic is the same. The usual fix is to normalize data into one shape as soon as it arrives (e.g. map API responses through one function that builds objects with all fields in the same order).
:::

```mermaid
stateDiagram-v2
    [*] --> Uninitialized
    Uninitialized --> Monomorphic: first hidden class seen
    Monomorphic --> Polymorphic: a different hidden class
    Polymorphic --> Polymorphic: new class, still under the limit
    Polymorphic --> Megamorphic: too many hidden classes
    Monomorphic --> Monomorphic: same hidden class again
    Megamorphic --> Megamorphic: generic lookup from now on
```

```js
function norm(p) {
  return Math.sqrt(p.x * p.x + p.y * p.y) // one IC for p.x, one for p.y
}

// ✅ Monomorphic: every object comes from the same constructor
for (let i = 0; i < 1e6; i++) norm(new Point(i, i))

// ⚠️ Megamorphic: same logic, five different shapes reach the same IC
const shapes = [
  { x: 1, y: 1 }, { y: 1, x: 1 }, { x: 1, y: 1, z: 1 }, { a: 0, x: 1, y: 1 }, { x: 1, y: 1, b: 0 },
]
for (let i = 0; i < 1e6; i++) norm(shapes[i % 5])

// ✅ Fix: normalize at the boundary so the hot function sees one shape
const toPoint = (raw) => new Point(Number(raw.x), Number(raw.y))
```

:::vi
## 7. Các tầng JIT, speculation và on-stack replacement

Khi nào một hàm "đủ nóng"? V8 dùng một **ngân sách** (budget) gắn với hàm, bị trừ dần theo lượng bytecode đã chạy (lời gọi và vòng lặp đều tính). Hết ngân sách thì V8 cân nhắc đưa hàm lên tầng tiếp theo. Ngưỡng cụ thể là chi tiết nội bộ và thay đổi theo phiên bản; điều cần nhớ là quyết định dựa trên **lượng thực thi thực tế**, không dựa trên việc bạn viết gì.

Quá trình tối ưu một hàm bằng TurboFan, theo thứ tự:

1. **Đọc feedback** của hàm và các hàm nó gọi. Ví dụ "ở `p.x` chỉ thấy M2", "ở phép cộng chỉ thấy Smi", "lời gọi `helper()` luôn gọi cùng một hàm".
2. **Dựng đồ thị trung gian** (IR) từ bytecode, chèn **guard** cho mỗi giả định: CheckMaps (hidden class đúng là M2), CheckSmi, kiểm tra tràn số.
3. **Inline** các hàm nhỏ được gọi đều đặn, để các tối ưu sau nhìn được qua ranh giới hàm.
4. **Tối ưu trên đồ thị**: gộp các guard trùng nhau, loại bỏ tính toán thừa, **escape analysis** (nếu một object tạo ra mà không thoát khỏi hàm, có thể không cần cấp phát trên heap mà tách thành các biến cục bộ), đưa phép tính bất biến ra khỏi vòng lặp.
5. **Sinh mã máy** và cài vào hàm. Lời gọi tiếp theo dùng mã mới.

Việc biên dịch nặng của TurboFan phần lớn chạy trên **luồng nền**, nên main thread không phải dừng chờ; khi mã sẵn sàng thì được cài vào.

**On-stack replacement (OSR).** Bước 5 nói "lời gọi tiếp theo", vậy một vòng lặp dài chạy trong **một** lời gọi duy nhất thì sao? Nếu đợi lần gọi sau thì vòng lặp mười giây sẽ chạy toàn bộ ở interpreter. OSR giải quyết: khi vòng lặp đủ nóng, V8 biên dịch phiên bản tối ưu có điểm vào ở giữa vòng lặp, rồi **chuyển frame đang chạy** sang mã tối ưu ngay tại lần lặp hiện tại, mang theo giá trị các biến.

Speculation có giá: mỗi guard là một nhánh rẽ, và mỗi giả định sai là một lần deopt. Nhưng vì guard gần như luôn đúng (CPU dự đoán nhánh rất tốt), chi phí của nó nhỏ so với lợi ích là bỏ được toàn bộ phần xử lý tổng quát.
:::
:::en
## 7. JIT tiers, speculation and on-stack replacement

When is a function "hot enough"? V8 uses a **budget** attached to the function, decremented according to the amount of bytecode executed (both calls and loop iterations count). When the budget runs out, V8 considers moving the function to the next tier. Exact thresholds are internal and change between versions; what matters is that the decision is based on **actual execution**, not on what you wrote.

Optimizing a function with TurboFan, in order:

1. **Read the feedback** of the function and its callees. E.g. "at `p.x` only M2 was seen", "the addition only saw Smis", "the call to `helper()` always targets the same function".
2. **Build an intermediate graph** (IR) from the bytecode, inserting a **guard** for each assumption: CheckMaps (the hidden class is indeed M2), CheckSmi, overflow checks.
3. **Inline** small functions that are called consistently, so later optimizations can see across function boundaries.
4. **Optimize the graph**: merge duplicate guards, remove redundant computation, **escape analysis** (an object that never escapes the function may not need a heap allocation at all and can be split into local variables), hoist loop-invariant computation.
5. **Generate machine code** and install it on the function. The next call uses the new code.

TurboFan's heavy compilation runs mostly on a **background thread**, so the main thread doesn't stop and wait; the code is installed when ready.

**On-stack replacement (OSR).** Step 5 says "the next call", so what about a long loop running inside **a single** call? Waiting for the next call would leave a ten-second loop entirely in the interpreter. OSR solves it: when the loop gets hot, V8 compiles an optimized version with an entry point in the middle of the loop, then **switches the running frame** to optimized code at the current iteration, carrying the variable values over.

Speculation has a cost: each guard is a branch, and each wrong assumption is a deopt. But since guards are almost always true (CPUs predict such branches very well), their cost is small compared with the benefit of dropping all the generic handling.
:::

:::vi
## 8. Deoptimization: khi đoán sai thì chuyện gì xảy ra

Deopt là cơ chế an toàn giúp speculation khả thi: engine dám đoán vì luôn có đường lui. Có hai loại:

**Eager deopt** (deopt ngay): một guard trong mã tối ưu thất bại khi đang chạy. Các bước:

1. Mã tối ưu đến guard "hidden class phải là M2" nhưng object có hidden class M5.
2. Thay vì tiếp tục (sẽ đọc sai offset, trả kết quả sai), mã nhảy tới một **deopt exit** đã được chuẩn bị sẵn khi biên dịch.
3. **Deoptimizer** dùng metadata lưu cùng mã tối ưu để **dịch frame**: mã tối ưu có thể giữ biến trong thanh ghi CPU, đã inline nhiều hàm vào một frame, đã bỏ bớt object nhờ escape analysis. Deoptimizer dựng lại đúng các frame interpreter tương ứng (kể cả frame của hàm đã bị inline, và các object đã bị "xóa" phải được cấp phát lại).
4. Ignition tiếp tục chạy từ **đúng vị trí bytecode** tương ứng với chỗ guard thất bại. Chương trình không thấy gì khác ngoài việc chậm đi một chút.
5. Feedback giờ đã ghi thêm M5. Mã tối ưu cũ thường bị bỏ, và hàm có thể được tối ưu lại sau với feedback rộng hơn (polymorphic).

**Lazy deopt** (deopt trễ): mã tối ưu phụ thuộc vào một giả định **toàn cục**, ví dụ "prototype này không bị sửa" hoặc "hidden class M2 vẫn ổn định". Khi code khác vi phạm giả định đó (ví dụ gán thêm phương thức vào prototype lúc runtime), V8 đánh dấu mọi mã tối ưu phụ thuộc là không hợp lệ. Mã đang nằm trên stack sẽ bị deopt khi luồng điều khiển quay trở lại nó; lời gọi mới thì không dùng mã đó nữa.

Một lần deopt là bình thường và rẻ. Vấn đề là **deopt loop**: hàm nóng bị tối ưu, deopt, tối ưu lại, deopt lại. Mỗi vòng tốn thời gian biên dịch và chạy chậm giữa chừng. V8 có giới hạn số lần tối ưu lại; vượt quá thì có thể ngừng tối ưu hàm đó, và từ đó nó chạy ở tầng thấp. Sơ đồ dưới đây minh họa một eager deopt.

Nguyên nhân deopt thường gặp: hàm nhận đối số kiểu khác trước (chuỗi thay vì số); object có hidden class mới; số nguyên tràn khỏi phạm vi Smi hoặc phép chia ra số lẻ; mảng đổi elements kind; đọc ngoài biên mảng hoặc đọc vào lỗ. Trong Node, `node --trace-deopt app.js` in ra hàm nào bị deopt và lý do (ví dụ "wrong map", "not a Smi"); định dạng output phụ thuộc phiên bản.
:::
:::en
## 8. Deoptimization: what happens when a guess is wrong

Deopt is the safety mechanism that makes speculation viable: the engine dares to guess because it always has a way back. There are two kinds:

**Eager deopt**: a guard in optimized code fails while running. The steps:

1. Optimized code reaches the guard "hidden class must be M2" but the object has hidden class M5.
2. Instead of continuing (which would read the wrong offset and produce a wrong result), the code jumps to a **deopt exit** prepared at compile time.
3. The **deoptimizer** uses metadata stored with the optimized code to **translate the frame**: optimized code may keep variables in CPU registers, may have inlined several functions into one frame, may have removed objects through escape analysis. The deoptimizer rebuilds exactly the corresponding interpreter frames (including frames for inlined functions, and re-allocating objects that had been "elided").
4. Ignition resumes at **the exact bytecode position** matching the failed guard. The program notices nothing except being a bit slower.
5. The feedback now also records M5. The old optimized code is usually discarded, and the function may be re-optimized later with wider (polymorphic) feedback.

**Lazy deopt**: optimized code depends on a **global** assumption, e.g. "this prototype hasn't been modified" or "hidden class M2 is still stable". When other code breaks that assumption (e.g. adding a method to a prototype at runtime), V8 marks all dependent optimized code invalid. Code currently on the stack is deoptimized when control returns to it; new calls stop using that code.

One deopt is normal and cheap. The problem is a **deopt loop**: a hot function is optimized, deopts, is re-optimized, deopts again. Each round costs compile time and slow execution in between. V8 limits re-optimization attempts; past the limit it may stop optimizing that function, which then stays in a lower tier. The diagram below illustrates an eager deopt.

Common deopt causes: a function receives a different argument type (string instead of number); an object with a new hidden class; an integer overflowing the Smi range or a division producing a fraction; an array changing elements kind; out-of-bounds or hole reads. In Node, `node --trace-deopt app.js` prints which function deopted and why (e.g. "wrong map", "not a Smi"); the output format depends on the version.
:::

```mermaid
sequenceDiagram
    participant C as Caller
    participant O as Optimized code
    participant D as Deoptimizer
    participant I as Ignition
    participant F as Feedback vector
    C->>O: norm(p) where p has hidden class M5
    O->>O: guard CheckMaps expects M2 and fails
    O->>D: jump to deopt exit
    D->>D: rebuild interpreter frames from metadata
    D->>I: resume at matching bytecode offset
    I->>F: record M5 at the p.x slot
    I-->>C: return correct result, slower
    Note over I,F: later the function may be re-optimized as polymorphic
```

:::vi
## 9. Số và mảng: Smi, HeapNumber, elements kind

**Biểu diễn số.** Mọi giá trị JS trong V8 được biểu diễn bằng một từ máy (word) có gắn **tag**. Số nguyên nhỏ được lưu dưới dạng **Smi** (small integer) ngay trong từ đó, không cần cấp phát. Phạm vi Smi phụ thuộc build (ví dụ 31 bit khi bật pointer compression, như Chrome trên 64-bit). Số thực, hoặc số nguyên vượt phạm vi Smi, thường được lưu dưới dạng **HeapNumber**: một object nhỏ trên heap. Mã tối ưu có thể giữ số thực "unboxed" trong thanh ghi, nhưng khi phải lưu vào nơi tổng quát (thuộc tính, mảng thường) thì có thể phải cấp phát HeapNumber. Một vòng lặp nóng chuyển qua lại giữa số nguyên và số thực có thể gây nhiều cấp phát và deopt kiểu "not a Smi".

**Elements kind.** V8 theo dõi mảng chứa gì để chọn cách lưu tối ưu, theo một dàn (lattice) từ cụ thể đến tổng quát:

- `PACKED_SMI_ELEMENTS` (toàn số nguyên nhỏ) → `PACKED_DOUBLE_ELEMENTS` (có số thực, lưu dạng double thô liền nhau, không có HeapNumber) → `PACKED_ELEMENTS` (có object, chuỗi, lẫn lộn).
- Mỗi loại có biến thể `HOLEY_*` nếu mảng có "lỗ" (ví dụ `new Array(100)`, hoặc gán `arr[1000] = x` vào mảng ngắn). Đọc mảng holey phải kiểm tra thêm phần tử có tồn tại không, và nếu là lỗ thì về ngữ nghĩa phải tìm trên prototype chain (`Array.prototype`, `Object.prototype`).
- Chuyển đổi chỉ đi **một chiều**, theo hướng tổng quát hơn: mảng đã thành `PACKED_ELEMENTS` sẽ không quay về `SMI`, mảng đã holey không quay về packed dù bạn lấp hết lỗ.

Theo dõi một mảng:

| Bước | Code | Elements kind sau bước | Ghi chú |
|---|---|---|---|
| 1 | `const arr = [1, 2, 3]` | PACKED_SMI | nhanh nhất |
| 2 | `arr.push(4.5)` | PACKED_DOUBLE | các số được chuyển sang double thô |
| 3 | `arr.push('x')` | PACKED_ELEMENTS | mỗi phần tử là con trỏ tổng quát |
| 4 | `arr.pop()` | PACKED_ELEMENTS | không quay lại DOUBLE |
| 5 | `arr[10] = 1` | HOLEY_ELEMENTS | có lỗ từ 5 đến 9, vĩnh viễn holey |

Thực tế: những chi tiết này chỉ quan trọng trong vòng lặp xử lý dữ liệu lớn, game, xử lý ảnh, thư viện hạ tầng. Với dữ liệu số lớn, **TypedArray** (`Float64Array`, `Int32Array`...) là lựa chọn rõ ràng nhất: kiểu cố định, bộ nhớ liền nhau, không có lỗ, không đổi kind.
:::
:::en
## 9. Numbers and arrays: Smis, HeapNumbers, elements kinds

**Number representation.** Every JS value in V8 is represented as a **tagged** machine word. Small integers are stored as **Smis** (small integers) directly inside that word, with no allocation. The Smi range depends on the build (e.g. 31 bits with pointer compression, as in Chrome on 64-bit). Doubles, or integers outside the Smi range, are usually stored as **HeapNumbers**: small heap objects. Optimized code can keep doubles "unboxed" in registers, but storing them into a generic location (a property, a regular array) may require allocating a HeapNumber. A hot loop that flips between integers and doubles can cause many allocations and "not a Smi" deopts.

**Elements kinds.** V8 tracks what an array contains to pick the best storage, along a lattice from specific to general:

- `PACKED_SMI_ELEMENTS` (only small integers) → `PACKED_DOUBLE_ELEMENTS` (has doubles, stored as raw contiguous doubles, no HeapNumbers) → `PACKED_ELEMENTS` (objects, strings, mixed).
- Each has a `HOLEY_*` variant if the array has "holes" (e.g. `new Array(100)`, or assigning `arr[1000] = x` on a short array). Reading a holey array needs an extra existence check, and a hole semantically requires a lookup on the prototype chain (`Array.prototype`, `Object.prototype`).
- Transitions only go **one way**, toward more general: an array that became `PACKED_ELEMENTS` never returns to `SMI`, and a holey array never returns to packed even if you fill every hole.

Follow one array:

| Step | Code | Elements kind after | Note |
|---|---|---|---|
| 1 | `const arr = [1, 2, 3]` | PACKED_SMI | fastest |
| 2 | `arr.push(4.5)` | PACKED_DOUBLE | numbers converted to raw doubles |
| 3 | `arr.push('x')` | PACKED_ELEMENTS | each element is a generic pointer |
| 4 | `arr.pop()` | PACKED_ELEMENTS | doesn't go back to DOUBLE |
| 5 | `arr[10] = 1` | HOLEY_ELEMENTS | holes at 5 to 9, holey forever |

In practice these details only matter in loops over large data, games, image processing and infrastructure libraries. For large numeric data, **typed arrays** (`Float64Array`, `Int32Array`...) are the clearest choice: fixed type, contiguous memory, no holes, no kind changes.
:::

```js
const ints = [1, 2, 3]          // PACKED_SMI_ELEMENTS
ints.push(4.5)                  // → PACKED_DOUBLE_ELEMENTS
ints.push('x')                  // → PACKED_ELEMENTS (never goes back)

const holes = new Array(3)      // HOLEY_SMI_ELEMENTS from the start
const filled = Array.from({ length: 3 }, () => 0) // PACKED: preferred for hot numeric work

const samples = new Float64Array(1_000_000) // fixed type, contiguous, no holes

// Observe optimization in Node.js (debug flags; output format varies by version):
//   node --trace-opt --trace-deopt app.js
// --allow-natives-syntax exposes %DebugPrint(obj) to inspect maps and elements kinds (experiments only)
```

:::vi
## 10. Garbage collector: dọn bộ nhớ mà không làm giật trang

V8 quản lý bộ nhớ bằng **garbage collector theo thế hệ (generational)**, dựa trên quan sát "phần lớn object chết trẻ" (giả thuyết thế hệ): object tạm trong một hàm, mảng trung gian của `map`/`filter`, chuỗi nối tạm... sống vài micro giây rồi không còn ai tham chiếu. Heap được chia thành hai vùng chính, mỗi vùng một thuật toán phù hợp.

**Young generation và Scavenger.** Vùng young chia làm hai nửa (**semi-space**): một nửa đang dùng để cấp phát, nửa kia trống.

1. Cấp phát chỉ là **tăng một con trỏ** trong nửa đang dùng: cực rẻ.
2. Khi nửa đó đầy, **Scavenger** chạy: bắt đầu từ các **root** (stack, biến toàn cục, handle) và từ **remembered set** (danh sách các chỗ trong old generation đang trỏ vào young), nó tìm mọi object young còn sống.
3. Object còn sống được **chép** sang nửa trống (hoặc lên old generation nếu đã sống sót qua lần dọn trước). Con trỏ tới chúng được cập nhật.
4. Hai nửa đổi vai. Toàn bộ object chết bị bỏ lại mà **không tốn công xử lý**: chi phí của scavenge tỷ lệ với số object **sống**, không phải số object đã cấp phát.

Remembered set ở bước 2 có được nhờ **write barrier**: mỗi lần code gán một con trỏ vào object (ví dụ `oldObj.child = newObj`), mã máy chèn một kiểm tra nhỏ để ghi lại nếu đó là con trỏ từ old sang young. Nhờ vậy Scavenger không phải quét toàn bộ old generation.

**Old generation và Mark-Sweep-Compact.**
1. **Mark**: duyệt từ root, đánh dấu mọi object còn tới được. V8 dùng **đánh dấu ba màu** (trắng: chưa thấy, xám: đã thấy nhưng chưa duyệt con, đen: đã duyệt xong).
2. **Sweep**: vùng nhớ của object trắng (không tới được) được đưa vào danh sách trống để cấp phát lại.
3. **Compact** (khi cần): dời object để gom vùng trống, giảm phân mảnh.

**Giảm thời gian dừng.** Dừng toàn bộ JS để mark một heap vài trăm MB sẽ làm trang đơ thấy rõ. Dự án **Orinoco** của V8 đưa vào ba kỹ thuật: **incremental** (chia việc đánh dấu thành từng mẩu nhỏ xen kẽ với JS; write barrier đảm bảo object JS vừa gán không bị bỏ sót), **concurrent** (đánh dấu và quét trên luồng phụ trong khi JS vẫn chạy), **parallel** (nhiều luồng cùng làm phần việc bắt buộc phải dừng, như scavenge). V8 còn tận dụng thời gian rảnh giữa các khung hình để làm việc GC. Sơ đồ dưới đây tóm tắt vòng đời của một object.

Hệ quả thực tế: cấp phát nhiều object ngắn hạn trong vòng lặp nóng (ví dụ tạo object mới mỗi frame animation) gây scavenge dày đặc, mỗi lần một khoảng dừng ngắn trên main thread; bộ nhớ bị giữ bởi closure, listener chưa gỡ, cache không giới hạn sẽ làm old generation phình và các chu kỳ mark lớn tốn nhiều hơn. Cách tìm rò rỉ bộ nhớ xem [Bộ nhớ trong JavaScript](#/frontend/middle/js-memory); lý thuyết GC chung xem [Quản lý bộ nhớ và GC](#/cs-foundations/middle/memory-management).
:::
:::en
## 10. The garbage collector: freeing memory without janking the page

V8 manages memory with a **generational garbage collector**, based on the observation that "most objects die young" (the generational hypothesis): temporary objects inside a function, intermediate arrays from `map`/`filter`, temporary concatenated strings... live for microseconds and then nothing references them. The heap is split into two main regions, each with a suitable algorithm.

**Young generation and the Scavenger.** The young region is split into two halves (**semi-spaces**): one is used for allocation, the other is empty.

1. Allocation is just **bumping a pointer** in the active half: extremely cheap.
2. When that half is full, the **Scavenger** runs: starting from the **roots** (stack, globals, handles) and the **remembered set** (the list of places in the old generation pointing into young), it finds every live young object.
3. Live objects are **copied** to the empty half (or into the old generation if they already survived a previous collection). Pointers to them are updated.
4. The halves swap roles. All dead objects are left behind **at no cost**: a scavenge's cost is proportional to the number of **live** objects, not the number allocated.

The remembered set in step 2 comes from the **write barrier**: every time code stores a pointer into an object (e.g. `oldObj.child = newObj`), the machine code includes a small check that records it if it's an old-to-young pointer. That way the Scavenger doesn't have to scan the whole old generation.

**Old generation and Mark-Sweep-Compact.**
1. **Mark**: traverse from the roots and mark every reachable object. V8 uses **tri-color marking** (white: not seen, grey: seen but children not visited, black: fully visited).
2. **Sweep**: memory of white (unreachable) objects goes onto free lists for reuse.
3. **Compact** (when needed): move objects to coalesce free space and reduce fragmentation.

**Reducing pauses.** Stopping all JS to mark a heap of several hundred MB would visibly freeze the page. V8's **Orinoco** project introduced three techniques: **incremental** (split marking into small slices interleaved with JS; the write barrier ensures objects JS just stored aren't missed), **concurrent** (marking and sweeping on helper threads while JS keeps running), **parallel** (several threads share the work that must pause JS, like scavenging). V8 also uses idle time between frames for GC work. The diagram below summarizes an object's lifecycle.

The practical consequences: allocating many short-lived objects in a hot loop (e.g. a new object per animation frame) causes frequent scavenges, each a short pause on the main thread; memory retained by closures, un-removed listeners or unbounded caches grows the old generation and makes major mark cycles more expensive. For finding leaks see [Memory in JavaScript](#/frontend/middle/js-memory); for general GC theory see [Memory management and GC](#/cs-foundations/middle/memory-management).
:::

```mermaid
stateDiagram-v2
    [*] --> Young: allocate by pointer bump
    Young --> Dead: unreachable at scavenge
    Young --> Survivor: survives first scavenge, copied
    Survivor --> Dead: unreachable at next scavenge
    Survivor --> Old: survives again, promoted
    Old --> Old: marked reachable by mark-sweep
    Old --> Dead: unmarked, swept
    Dead --> [*]
```

:::vi
## 11. Điều gì thực sự hữu ích khi viết code?

Nguyên tắc số một: **đo trước, tối ưu sau**. Engine thay đổi liên tục; mẹo "nhanh hơn" của năm nào đó có thể vô nghĩa hoặc phản tác dụng ở phiên bản sau. Microbenchmark đặc biệt dễ sai: JIT có thể loại bỏ code không dùng kết quả (dead code elimination), hằng số có thể được tính sẵn lúc biên dịch, và một hàm được benchmark một mình có feedback monomorphic "sạch" khác hẳn khi nằm trong ứng dụng thật.

Những thói quen có cơ sở, mỗi thói quen gắn với một cơ chế ở trên, chủ yếu cho **code nóng**:

| Thói quen | Cơ chế giải thích | Điều gì hỏng nếu bỏ qua |
|---|---|---|
| Khởi tạo đủ thuộc tính trong constructor, cùng thứ tự | Hidden class dùng chung (mục 5) | Nhiều hidden class, IC polymorphic hoặc megamorphic |
| Tránh `delete` trong đường nóng, dùng `Map` cho key động | Dictionary mode (mục 5) | Mất hidden class, IC không tối ưu được |
| Giữ kiểu đối số ổn định | Feedback vector (mục 4) | Feedback "Any", deopt loop |
| Chuẩn hóa dữ liệu ở biên trước khi vào hàm nóng | Inline cache (mục 6) | Megamorphic dù logic giống nhau |
| Mảng packed, cùng kiểu; TypedArray cho số lớn | Elements kind (mục 9) | Kiểm tra lỗ, HeapNumber, chuyển kind một chiều |
| Giảm cấp phát trong vòng lặp nóng | Scavenger (mục 10) | GC dày, khoảng dừng làm lỡ frame |
| Giảm lượng JS gửi xuống | Parse và compile (mục 3) | Khởi động chậm trên máy yếu |

Với code UI thông thường, chi phí thường nằm ở DOM, layout, mạng và re-render, không phải ở hidden class. Hãy nhìn profile trước khi áp dụng bảng trên.

Công cụ: tab **Performance** và **Memory** của Chrome DevTools (xem [DevTools](#/frontend/fresher/devtools)), `node --cpu-prof`, `node --inspect`, `--trace-opt`/`--trace-deopt` để xem hàm nào được tối ưu, bị deopt và vì sao. Trên profile, dấu hiệu của vấn đề engine là: một hàm nhỏ chiếm thời gian bất thường, nhiều sự kiện GC nhỏ dày đặc, hoặc thời gian "Compile" và "Parse" lớn lúc tải trang.
:::
:::en
## 11. What actually helps when writing code?

Rule number one: **measure first, optimize second**. Engines change constantly; a "faster" trick from some year may be meaningless or counterproductive in a later version. Microbenchmarks are especially misleading: the JIT may eliminate code whose result is unused (dead code elimination), constants may be folded at compile time, and a function benchmarked alone has "clean" monomorphic feedback very different from what it sees inside a real app.

Well-founded habits, each tied to a mechanism above, mostly for **hot code**:

| Habit | Mechanism behind it | What breaks if ignored |
|---|---|---|
| Initialize all properties in the constructor, same order | Shared hidden classes (section 5) | Many hidden classes, polymorphic or megamorphic ICs |
| Avoid `delete` on hot paths, use `Map` for dynamic keys | Dictionary mode (section 5) | No hidden class, ICs can't optimize |
| Keep argument types stable | Feedback vector (section 4) | "Any" feedback, deopt loops |
| Normalize data at the boundary before hot functions | Inline caches (section 6) | Megamorphic even with identical logic |
| Packed, same-typed arrays; typed arrays for big numbers | Elements kinds (section 9) | Hole checks, HeapNumbers, one-way kind changes |
| Reduce allocation in hot loops | Scavenger (section 10) | Frequent GC, pauses that miss frames |
| Ship less JS | Parsing and compiling (section 3) | Slow start-up on weak devices |

In typical UI code the cost is usually in the DOM, layout, network and re-renders, not hidden classes. Look at the profile before applying the table above.

Tools: Chrome DevTools' **Performance** and **Memory** panels (see [DevTools](#/frontend/fresher/devtools)), `node --cpu-prof`, `node --inspect`, and `--trace-opt`/`--trace-deopt` to see which functions get optimized, deopt and why. In a profile, signs of an engine-level issue are: a small function taking unusual time, many dense small GC events, or large "Compile" and "Parse" time during page load.
:::

:::vi
## 12. Lỗi hay gặp (về hiểu biết)

- **Nghĩ JavaScript "chỉ là thông dịch"**: các engine hiện đại đều có JIT nhiều tầng, và code nóng chạy dưới dạng mã máy.
- **Tối ưu vi mô ở code không nóng**: viết code khó đọc để tiết kiệm vài nano giây ở hàm chạy một lần. Code chạy một lần thậm chí không bao giờ rời Ignition.
- **Tin microbenchmark**: kết quả có thể do JIT loại bỏ code chết, hằng số được tính sẵn, hoặc feedback sạch khác với ứng dụng thật.
- **Thuộc tên tầng compiler như chân lý bất biến**: kiến trúc tầng của V8 đã thay đổi nhiều lần (từng có Full-codegen và Crankshaft trước Ignition và TurboFan).
- **Nhầm hidden class với class của ES6**: `class` là cú pháp ngôn ngữ; hidden class là cơ chế nội bộ áp dụng cho mọi object, kể cả object literal.
- **Cho rằng GC chỉ chạy khi hết bộ nhớ**: young generation được dọn rất thường xuyên; vấn đề thường là cấp phát quá nhiều hoặc giữ tham chiếu không cần thiết.
- **Nghĩ deopt là lỗi**: deopt là cơ chế bình thường. Chỉ đáng lo khi một hàm nóng deopt lặp đi lặp lại.
:::
:::en
## 12. Common mistakes (in understanding)

- **Thinking JavaScript is "just interpreted"**: modern engines all have multi-tier JITs, and hot code runs as machine code.
- **Micro-optimizing cold code**: writing unreadable code to save nanoseconds in a function that runs once. Code that runs once may never even leave Ignition.
- **Trusting microbenchmarks**: results may come from dead code elimination, constant folding, or clean feedback that differs from the real app.
- **Treating compiler tier names as eternal truth**: V8's tier architecture has changed several times (Full-codegen and Crankshaft existed before Ignition and TurboFan).
- **Confusing hidden classes with ES6 classes**: `class` is language syntax; hidden classes are an internal mechanism that applies to every object, object literals included.
- **Assuming GC only runs when memory runs out**: the young generation is collected very often; the problem is usually over-allocation or retaining references unnecessarily.
- **Thinking a deopt is a bug**: deopts are a normal mechanism. Worry only when a hot function deopts over and over.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. JavaScript là ngôn ngữ động, vậy làm sao V8 chạy nhanh? / JavaScript is dynamic, so how does V8 run it fast?</summary>

:::vi
V8 dùng tiered compilation. Code được parse (lazy, hàm chưa gọi chỉ pre-parse) rồi biên dịch thành bytecode cho Ignition chạy. Trong lúc chạy, Ignition ghi type feedback vào feedback vector: ở mỗi phép toán và mỗi truy cập thuộc tính đã gặp kiểu và hidden class nào. Hàm nóng được đưa lên các tầng JIT, tới TurboFan, nơi nó suy đoán kiểu dựa trên feedback, inline hàm, gộp kiểm tra, escape analysis, và sinh mã máy kèm guard. Guard sai thì deoptimize về bytecode và tiếp tục đúng. Kết hợp hidden class và inline cache, truy cập thuộc tính chỉ còn một phép so sánh con trỏ và một lệnh đọc khi code đủ ổn định.
:::
:::en
V8 uses tiered compilation. Code is parsed (lazily; uncalled functions are only pre-parsed) and compiled to bytecode for Ignition. While running, Ignition writes type feedback into the feedback vector: which types and hidden classes each operation and property access has seen. Hot functions move up the JIT tiers to TurboFan, which speculates on types from that feedback, inlines functions, merges checks, does escape analysis and emits machine code with guards. A failed guard deoptimizes back to bytecode and execution continues correctly. Combined with hidden classes and inline caches, a property access becomes one pointer comparison and one load when code is stable enough.
:::

</details>

<details>
<summary>Q2. Hidden class là gì? Vì sao thứ tự gán thuộc tính lại quan trọng? / What is a hidden class? Why does property assignment order matter?</summary>

:::vi
Hidden class là cấu trúc nội bộ mô tả hình dạng object: thuộc tính nào, thứ tự nào, ở offset nào. Object chỉ giữ con trỏ tới hidden class và các ô giá trị. Thêm thuộc tính sẽ chuyển object theo chuỗi transition, nên `{}` → thêm x → thêm y và `{}` → thêm y → thêm x là hai nhánh khác nhau, cho ra hai hidden class với `x` ở offset khác nhau. Điều này quan trọng vì inline cache ở mỗi chỗ truy cập chỉ nhanh khi gặp ít hidden class: một là monomorphic, vài cái là polymorphic, quá nhiều là megamorphic, khi đó TurboFan mất thông tin để tối ưu. Vì vậy với code nóng nên khởi tạo đủ thuộc tính trong constructor theo cùng thứ tự và chuẩn hóa dữ liệu ở biên.
:::
:::en
A hidden class is an internal structure describing an object's shape: which properties, in what order, at which offset. The object only holds a pointer to it and the value slots. Adding properties moves the object along a transition chain, so `{}` → add x → add y and `{}` → add y → add x are different branches, giving two hidden classes with `x` at different offsets. It matters because the inline cache at each access site is only fast when it sees few hidden classes: one is monomorphic, a few is polymorphic, too many is megamorphic, and then TurboFan loses the information it needs to optimize. So in hot code, initialize all properties in the constructor in the same order and normalize data at the boundary.
:::

</details>

<details>
<summary>Q3. Deoptimization diễn ra thế nào và điều gì gây ra nó? / How does deoptimization work and what causes it?</summary>

:::vi
Mã tối ưu được sinh dựa trên giả định từ feedback và có guard kiểm tra giả định. Khi guard thất bại (eager deopt), mã nhảy tới deopt exit; deoptimizer dùng metadata để dựng lại các frame interpreter tương ứng, kể cả frame của hàm đã inline và object đã bị escape analysis bỏ đi, rồi Ignition chạy tiếp từ đúng vị trí bytecode. Còn lazy deopt xảy ra khi một giả định toàn cục bị phá, ví dụ prototype bị sửa, khiến mọi mã phụ thuộc bị vô hiệu. Nguyên nhân thường gặp: đối số đổi kiểu, hidden class mới, tràn Smi, mảng đổi elements kind, đọc ngoài biên. Một lần deopt không sao; deopt loop ở hàm nóng mới đáng lo. Kiểm tra bằng `--trace-deopt` trong Node.
:::
:::en
Optimized code is built on assumptions from feedback, with guards checking them. When a guard fails (eager deopt), the code jumps to a deopt exit; the deoptimizer uses metadata to rebuild the corresponding interpreter frames, including inlined functions' frames and objects elided by escape analysis, and Ignition resumes at the exact bytecode position. Lazy deopt happens when a global assumption breaks, e.g. a prototype is modified, invalidating all dependent code. Common causes: changing argument types, new hidden classes, Smi overflow, elements kind changes, out-of-bounds reads. One deopt is fine; a deopt loop in a hot function is the real concern. Check with `--trace-deopt` in Node.
:::

</details>

<details>
<summary>Q4. Giải thích GC theo thế hệ của V8 và vì sao tạo nhiều object trong animation có thể gây giật. / Explain V8's generational GC and why allocating many objects in an animation can cause jank.</summary>

:::vi
V8 dựa trên giả thuyết phần lớn object chết trẻ. Object mới được cấp phát ở young generation bằng cách tăng con trỏ. Khi vùng đầy, Scavenger tìm object sống từ root và remembered set (do write barrier duy trì), chép chúng sang semi-space còn lại hoặc thăng cấp lên old generation; object chết bị bỏ không tốn công, nên chi phí tỷ lệ với số object sống. Old generation dùng mark-sweep-compact, phần lớn chạy incremental và concurrent. Nếu mỗi frame tạo nhiều object mới, young generation đầy nhanh và scavenge chạy dày; mỗi lần vẫn dừng main thread một chút, cộng lại có thể làm lỡ ngân sách khoảng 16ms mỗi frame ở 60Hz. Giải pháp: tái sử dụng object, dùng TypedArray, và xác nhận bằng Performance panel xem có nhiều sự kiện GC trong lúc animation không.
:::
:::en
V8 relies on the hypothesis that most objects die young. New objects are allocated in the young generation by bumping a pointer. When it fills, the Scavenger finds live objects from the roots and the remembered set (maintained by the write barrier), copies them to the other semi-space or promotes them to the old generation; dead objects are left behind for free, so the cost is proportional to live objects. The old generation uses mark-sweep-compact, mostly incremental and concurrent. If each frame allocates many new objects, the young generation fills quickly and scavenges run often; each still pauses the main thread briefly, which can add up to missing the ~16ms frame budget at 60Hz. Fix: reuse objects, use typed arrays, and confirm in the Performance panel whether many GC events happen during the animation.
:::

</details>

<details>
<summary>Q5. Đoán xem: hai cách tạo mảng sau, cách nào tốt hơn cho tính toán số nóng, và vì sao? / Predict: which of these two arrays is better for hot numeric work, and why?</summary>

```js
const a = new Array(1000)
for (let i = 0; i < 1000; i++) a[i] = i * 0.5

const b = []
for (let i = 0; i < 1000; i++) b.push(i * 0.5)
```

:::vi
`b` tốt hơn. `new Array(1000)` tạo mảng có 1000 lỗ, elements kind là HOLEY ngay từ đầu, và vì chuyển đổi chỉ đi một chiều nên dù lấp đủ 1000 phần tử nó vẫn là `HOLEY_DOUBLE_ELEMENTS`: mỗi lần đọc phải kiểm tra lỗ. `b` bắt đầu rỗng, nhận `0` (Smi) rồi `0.5` nên chuyển sang `PACKED_DOUBLE_ELEMENTS` và giữ packed. Với dữ liệu số lớn và kích thước biết trước, `new Float64Array(1000)` còn tốt hơn cả hai. Nhưng cần nói thêm: chênh lệch chỉ đáng kể trong vòng lặp thực sự nóng, và nên đo trước khi đổi code.
:::
:::en
`b` is better. `new Array(1000)` creates an array with 1000 holes, so its elements kind is HOLEY from the start, and since transitions only go one way it stays `HOLEY_DOUBLE_ELEMENTS` even after all 1000 slots are filled: every read needs a hole check. `b` starts empty, receives `0` (a Smi) then `0.5`, transitions to `PACKED_DOUBLE_ELEMENTS` and stays packed. For large numeric data of known size, `new Float64Array(1000)` beats both. But add the caveat: the difference only matters in genuinely hot loops, and you should measure before changing code.
:::

</details>

<details>
<summary>Q6. Một hàm format dữ liệu chạy nhanh trong benchmark nhưng chậm trong ứng dụng thật. Bạn điều tra thế nào? / A data-formatting function is fast in a benchmark but slow in the real app. How do you investigate?</summary>

:::vi
Nghi vấn đầu tiên là feedback khác nhau: trong benchmark hàm chỉ thấy một hình dạng object và một kiểu, còn trong ứng dụng nó nhận dữ liệu từ nhiều nguồn, nên IC thành megamorphic hoặc hàm bị deopt lặp lại. Tôi sẽ ghi CPU profile trong ứng dụng thật (Performance panel hoặc `node --cpu-prof`) để xác nhận hàm đó thực sự nóng, rồi chạy với `--trace-deopt` để xem lý do deopt như "wrong map" hay "not a Smi". Nếu đúng là nhiều hình dạng, tôi chuẩn hóa dữ liệu ở biên thành một hình dạng (một constructor hoặc factory với đủ trường theo cùng thứ tự), tránh `delete`, tách hàm nếu nó nhận cả số lẫn chuỗi. Cũng kiểm tra cấp phát: nếu profile có nhiều GC nhỏ, giảm object tạm. Cuối cùng đo lại trên ứng dụng thật, không chỉ trên benchmark.
:::
:::en
My first suspect is different feedback: in the benchmark the function sees one object shape and one type, while in the app it receives data from many sources, so its ICs go megamorphic or it deopts repeatedly. I'd record a CPU profile in the real app (Performance panel or `node --cpu-prof`) to confirm the function is actually hot, then run with `--trace-deopt` to see reasons like "wrong map" or "not a Smi". If it's many shapes, I normalize data at the boundary into one shape (one constructor or factory with all fields in the same order), avoid `delete`, and split the function if it handles both numbers and strings. I'd also check allocation: if the profile shows many small GCs, reduce temporary objects. Finally, measure again in the real app, not just the benchmark.
:::

</details>

:::vi
## 14. Tóm tắt

- V8 quan sát, đoán, biên dịch tối ưu và deopt khi đoán sai. Pipeline: parser (lazy) → bytecode Ignition → Sparkplug → Maglev → TurboFan.
- Feedback vector ghi kiểu và hidden class ở từng chỗ; feedback chỉ mở rộng, và tầng tối ưu chỉ nhanh bằng độ ổn định của nó.
- Hidden class mô tả hình dạng object qua chuỗi transition; inline cache biến nó thành một phép so sánh con trỏ. Monomorphic tốt nhất, megamorphic mất tối ưu.
- Deopt dựng lại frame interpreter và chạy tiếp đúng; chỉ deopt loop ở hàm nóng là vấn đề. OSR giúp vòng lặp dài được tối ưu giữa chừng.
- Elements kind chuyển một chiều (SMI → DOUBLE → ELEMENTS, packed → holey); TypedArray cho dữ liệu số lớn.
- GC theo thế hệ: Scavenger rẻ cho object chết trẻ, mark-sweep-compact cho old generation, Orinoco giảm khoảng dừng.
- Đo trước khi tối ưu; với UI thông thường, DOM, mạng và re-render thường quan trọng hơn chi tiết engine.
:::
:::en
## 14. Summary

- V8 observes, speculates, compiles optimized code and deopts when wrong. Pipeline: parser (lazy) → Ignition bytecode → Sparkplug → Maglev → TurboFan.
- The feedback vector records types and hidden classes per site; feedback only widens, and the optimizer is only as fast as it is stable.
- Hidden classes describe object shape through transition chains; inline caches turn them into one pointer comparison. Monomorphic is best, megamorphic loses optimization.
- A deopt rebuilds interpreter frames and continues correctly; only deopt loops in hot functions are a problem. OSR lets long loops get optimized mid-run.
- Elements kinds change one way (SMI → DOUBLE → ELEMENTS, packed → holey); use typed arrays for large numeric data.
- Generational GC: a cheap Scavenger for young objects, mark-sweep-compact for the old generation, Orinoco to reduce pauses.
- Measure before optimizing; in typical UI code, DOM, network and re-renders usually matter more than engine details.
:::
