---
title_vi: "Object và cú pháp ES6+: destructuring, spread, optional chaining"
title_en: "Objects and ES6+ syntax: destructuring, spread, optional chaining"
summary_vi: Object là cấu trúc dữ liệu dùng nhiều nhất trong JavaScript. Bài này giải thích object nằm trong bộ nhớ thế nào (tham chiếu), engine thực hiện destructuring, spread, optional chaining và ?? theo từng bước ra sao, vì sao spread chỉ là shallow copy, và vì sao React cần cập nhật bất biến.
summary_en: Objects are JavaScript's most-used data structure. This explains how objects live in memory (references), how the engine evaluates destructuring, spread, optional chaining and ?? step by step, why spread is only a shallow copy, and why React needs immutable updates.
tags: javascript, es6, objects, fundamentals, interview
---

:::vi
## 1. Vấn đề

Dữ liệu trong ứng dụng frontend hầu như đều ở dạng object: response từ API, props của component, state, cấu hình. Code JavaScript kiểu cũ làm việc với object khá dài dòng: phải viết `user.address && user.address.city` để tránh lỗi, `Object.assign({}, a, b)` để gộp, và gán từng biến một khi muốn lấy dữ liệu ra.

Các phiên bản từ ES2015 (thường gọi chung là **ES6+**) thêm nhiều cú pháp giúp việc này gọn hơn hẳn: destructuring, spread, optional chaining, nullish coalescing, template literal. Đây là những thứ bạn sẽ đọc và viết **mỗi ngày** trong React hay bất kỳ codebase hiện đại nào.

Nhưng cú pháp gọn cũng che đi cái engine thực sự làm. Phần lớn bug liên quan tới object không nằm ở cú pháp mà ở **hành vi**: sửa bản copy mà bản gốc cũng đổi, `0` bị thay bằng giá trị mặc định, React không re-render dù đã "sửa state". Nhà tuyển dụng biết điều đó, nên họ hỏi: spread có copy sâu không, `??` khác `||` thế nào, `const` có làm object bất biến không. Để trả lời chắc chắn, ta cần hiểu từ gốc: **object nằm ở đâu trong bộ nhớ và biến thực sự chứa cái gì**.
:::
:::en
## 1. The problem

Almost all data in a frontend app is shaped as objects: API responses, component props, state, configuration. Older-style JavaScript was verbose with objects: you wrote `user.address && user.address.city` to avoid errors, `Object.assign({}, a, b)` to merge, and assigned variables one by one to pull data out.

Versions since ES2015 (commonly called **ES6+**) added syntax that makes this much shorter: destructuring, spread, optional chaining, nullish coalescing, template literals. You'll read and write these **every day** in React or any modern codebase.

But concise syntax also hides what the engine actually does. Most object-related bugs aren't about syntax but about **behaviour**: you change a copy and the original changes too, a `0` gets replaced by a default, React doesn't re-render even though you "updated the state". Interviewers know this, so they ask: does spread deep-copy, how does `??` differ from `||`, does `const` make an object immutable. To answer confidently you need the foundation: **where objects live in memory and what a variable actually holds**.
:::

```js
// Older, more verbose style
var name = user.name;
var city = user.address && user.address.city;
var settings = Object.assign({}, defaults, options); // before object spread existed
```

:::vi
## 2. Object nằm trong bộ nhớ thế nào: giá trị và tham chiếu

Đây là mô hình tư duy quan trọng nhất của cả bài. Engine thực tế tối ưu phức tạp hơn nhiều, nhưng mô hình dưới đây dự đoán đúng hành vi của code:

- **Primitive** (`number`, `string`, `boolean`, `null`, `undefined`, `bigint`, `symbol`) là giá trị bất biến. Biến chứa primitive được coi như chứa **chính giá trị đó**. Gán `b = a` là sao chép giá trị; sau đó `a` và `b` độc lập.
- **Object** (gồm cả mảng, function, `Date`, `Map`...) được tạo trong vùng nhớ gọi là **heap**. Biến **không chứa object**, nó chứa một **tham chiếu (reference)**, có thể hình dung như địa chỉ trỏ tới object trong heap.

Hệ quả, đi từng bước với đoạn code bên dưới:

1. `const a = { x: 1 }`: engine cấp một object mới trong heap (gọi là `#1`), biến `a` giữ tham chiếu tới `#1`.
2. `const b = a`: **không** có object mới nào được tạo. `b` nhận bản sao của **tham chiếu**, nên giờ cả `a` và `b` cùng trỏ `#1`.
3. `b.x = 2`: engine đi theo tham chiếu của `b`, tới `#1`, sửa thuộc tính `x`. Vì `a` cũng trỏ `#1`, đọc `a.x` ra `2`.
4. `const c = { x: 2 }`: object mới `#2`, dù nội dung giống hệt `#1`.
5. `a === b` là `true` vì so sánh **tham chiếu** (cùng `#1`). `a === c` là `false` vì `#1` và `#2` là hai object khác nhau. `===` với object không bao giờ so sánh nội dung.

| Bước | Lệnh | Heap | a | b | c |
|---|---|---|---|---|---|
| 1 | `const a = { x: 1 }` | `#1 = { x: 1 }` | → #1 | | |
| 2 | `const b = a` | `#1 = { x: 1 }` | → #1 | → #1 | |
| 3 | `b.x = 2` | `#1 = { x: 2 }` | → #1 | → #1 | |
| 4 | `const c = { x: 2 }` | `#1 = { x: 2 }`, `#2 = { x: 2 }` | → #1 | → #1 | → #2 |

Truyền object vào hàm cũng vậy: tham số nhận bản sao của tham chiếu. Hàm sửa thuộc tính thì bên ngoài thấy thay đổi; nhưng nếu hàm **gán lại** tham số (`obj = {}`) thì chỉ biến cục bộ trỏ sang object khác, bên ngoài không bị ảnh hưởng. Người ta gọi kiểu này là "pass by sharing": JavaScript luôn truyền theo giá trị, chỉ là với object thì giá trị đó là một tham chiếu.

**Vì sao thiết kế như vậy?** Object có thể rất lớn (một response API vài nghìn phần tử). Nếu mỗi lần gán hay truyền vào hàm đều sao chép toàn bộ, chương trình sẽ chậm và tốn bộ nhớ. Sao chép tham chiếu chỉ tốn chi phí cố định, bất kể object to cỡ nào. Cái giá là bạn phải tự ý thức về việc **nhiều biến có thể cùng trỏ một object**.

Sơ đồ sau thể hiện trạng thái sau bước 4. Hãy giữ hình ảnh này trong đầu, vì mọi phần sau (spread, freeze, React state) đều quy về nó.
:::
:::en
## 2. How objects live in memory: values and references

This is the most important mental model in the article. Real engines optimize in far more complex ways, but the model below predicts the behaviour of your code correctly:

- **Primitives** (`number`, `string`, `boolean`, `null`, `undefined`, `bigint`, `symbol`) are immutable values. A variable holding a primitive can be thought of as holding **the value itself**. `b = a` copies the value; afterwards `a` and `b` are independent.
- **Objects** (including arrays, functions, `Date`, `Map`...) are created in a memory area called the **heap**. A variable **doesn't contain the object**; it holds a **reference**, which you can picture as an address pointing to the object in the heap.

The consequences, step by step through the code below:

1. `const a = { x: 1 }`: the engine allocates a new object in the heap (call it `#1`), and `a` holds a reference to `#1`.
2. `const b = a`: **no** new object is created. `b` receives a copy of the **reference**, so both `a` and `b` now point to `#1`.
3. `b.x = 2`: the engine follows `b`'s reference to `#1` and modifies its `x` property. Since `a` also points to `#1`, reading `a.x` gives `2`.
4. `const c = { x: 2 }`: a new object `#2`, even though its contents are identical to `#1`.
5. `a === b` is `true` because it compares **references** (both `#1`). `a === c` is `false` because `#1` and `#2` are different objects. `===` on objects never compares contents.

| Step | Statement | Heap | a | b | c |
|---|---|---|---|---|---|
| 1 | `const a = { x: 1 }` | `#1 = { x: 1 }` | → #1 | | |
| 2 | `const b = a` | `#1 = { x: 1 }` | → #1 | → #1 | |
| 3 | `b.x = 2` | `#1 = { x: 2 }` | → #1 | → #1 | |
| 4 | `const c = { x: 2 }` | `#1 = { x: 2 }`, `#2 = { x: 2 }` | → #1 | → #1 | → #2 |

Passing an object to a function works the same way: the parameter receives a copy of the reference. If the function modifies a property, the caller sees it; but if the function **reassigns** the parameter (`obj = {}`), only the local variable points somewhere else and the caller is unaffected. This is called "pass by sharing": JavaScript always passes by value, it's just that for objects the value is a reference.

**Why this design?** Objects can be huge (an API response with thousands of items). Copying the whole thing on every assignment or function call would be slow and memory-hungry. Copying a reference costs the same regardless of object size. The price is that you must stay aware that **several variables can point to the same object**.

The diagram shows the state after step 4. Keep this picture in mind: everything that follows (spread, freeze, React state) comes back to it.
:::

```mermaid
flowchart LR
    subgraph Vars["Variables"]
        A["a"]
        B["b"]
        C["c"]
    end
    subgraph Heap["Heap"]
        O1["#1 object, x = 2"]
        O2["#2 object, x = 2"]
    end
    A -- "reference" --> O1
    B -- "reference" --> O1
    C -- "reference" --> O2
```

```js
const a = { x: 1 }
const b = a          // copies the reference, not the object
b.x = 2
console.log(a.x)     // 2
const c = { x: 2 }
console.log(a === b) // true: same object
console.log(a === c) // false: same contents, different objects

function rename(user) {
  user.name = 'Bình' // visible outside: mutates the shared object
  user = { name: 'Chi' } // NOT visible outside: only rebinds the local parameter
}
const u = { name: 'An' }
rename(u)
console.log(u.name)  // 'Bình'
```

:::vi
## 3. Làm việc với object: truy cập, tạo, duyệt

**Truy cập thuộc tính.** Khi gặp `obj.name` hoặc `obj[expr]`, engine làm như sau:

1. Tính ra **key**. Với dấu chấm, key là chữ viết sau dấu chấm, cố định. Với ngoặc vuông, engine **tính biểu thức** trong ngoặc, rồi chuyển kết quả thành chuỗi (trừ khi là `symbol`). Vì vậy `obj[1]` và `obj['1']` là cùng một thuộc tính.
2. Tìm key trong các thuộc tính **của chính object**. Có thì trả về giá trị.
3. Không có thì tìm tiếp lên **prototype**, rồi prototype của prototype (chi tiết ở bài [Prototype và class](#/frontend/junior/prototype-class)).
4. Đi hết chuỗi mà không thấy thì trả về `undefined`, **không** báo lỗi.

Còn nếu bản thân `obj` là `null` hoặc `undefined` thì không có gì để tìm, engine ném `TypeError: Cannot read properties of undefined`. Đó là lý do `user.address.city` nổ khi `address` thiếu: `user.address` ra `undefined` (bước 4, không lỗi), rồi đọc `.city` trên `undefined` mới lỗi.

Hệ quả thực tế: `user.key` tìm thuộc tính có tên là chữ "key", còn `user[key]` tìm thuộc tính có tên bằng **giá trị** của biến `key`. Key có ký tự đặc biệt như `'first-name'` cũng bắt buộc dùng ngoặc vuông.

**Cú pháp viết tắt khi tạo object:**

- **Shorthand property**: `{ name, age }` thay cho `{ name: name, age: age }`.
- **Shorthand method**: `{ greet() { ... } }` thay cho `greet: function () { ... }`.
- **Computed key**: `{ [fieldName]: value }`, key được tính từ biểu thức lúc tạo object. Rất hay dùng khi cập nhật form: `{ ...form, [e.target.name]: e.target.value }`.

**Thứ tự key.** Nhiều người nghĩ thứ tự key trong object là ngẫu nhiên. Thực ra chuẩn quy định rõ cho `Object.keys` và các hàm tương tự: các key dạng **số nguyên** (như `'2'`, `'10'`) đứng trước, xếp tăng dần; tiếp theo là các key chuỗi khác theo **thứ tự được thêm vào**; `symbol` không xuất hiện trong `Object.keys`. Vì vậy object `{ b: 1, 10: 1, a: 1, 2: 1 }` có `Object.keys` là `['2', '10', 'b', 'a']`. Đừng dùng object khi thứ tự là dữ liệu quan trọng với key dạng số; dùng mảng hoặc `Map`.

**Duyệt object:**

- `Object.keys(obj)`, `Object.values(obj)`, `Object.entries(obj)` trả về **mảng** các thuộc tính *của chính object* và *enumerable*, nên dùng được `map`, `filter`. `Object.fromEntries(entries)` làm ngược lại: biến mảng cặp `[key, value]` thành object. Cặp `entries` → `map` → `fromEntries` là cách chuẩn để "map" một object.
- `for...in` duyệt key, **kể cả key kế thừa từ prototype**, nên ít dùng. `for...of` không dùng trực tiếp được với object thường vì object không phải **iterable** (không có `Symbol.iterator`); phải dùng với `Object.entries(obj)`.

**Kiểm tra key tồn tại:** `'name' in obj` (tính cả prototype), `Object.hasOwn(obj, 'name')` (chỉ key của chính nó). So sánh `obj.name !== undefined` không phân biệt được "không có key" và "có key nhưng giá trị là undefined".

**`const` và `Object.freeze`.** Quay lại mô hình ở mục 2: `const` khóa **biến**, tức là khóa mũi tên, không cho trỏ sang chỗ khác. Object ở đầu mũi tên vẫn sửa được. `Object.freeze(obj)` thì ngược lại: khóa **chính object** (không thêm, sửa, xóa thuộc tính). Trong strict mode (mặc định trong ES module và class), ghi vào object bị freeze ném `TypeError`; ngoài strict mode thì lặng lẽ bị bỏ qua. Freeze chỉ là **shallow**: object lồng bên trong là object khác trong heap, không bị khóa.
:::
:::en
## 3. Working with objects: access, creation, iteration

**Property access.** When the engine sees `obj.name` or `obj[expr]`, it does this:

1. Work out the **key**. With dot notation, the key is the literal name after the dot. With brackets, the engine **evaluates the expression** inside and converts the result to a string (unless it's a `symbol`). That's why `obj[1]` and `obj['1']` are the same property.
2. Look for the key among the object's **own** properties. If found, return its value.
3. If not, continue up the **prototype**, then the prototype's prototype (details in [Prototypes and classes](#/frontend/junior/prototype-class)).
4. If the whole chain has no such key, return `undefined`, **not** an error.

If `obj` itself is `null` or `undefined` there's nothing to search, and the engine throws `TypeError: Cannot read properties of undefined`. That's why `user.address.city` blows up when `address` is missing: `user.address` is `undefined` (step 4, no error), and then reading `.city` on `undefined` is the error.

In practice: `user.key` looks up a property literally named "key", while `user[key]` looks up the property whose name is the **value** of the variable `key`. Keys with special characters like `'first-name'` also require brackets.

**Shorthand when creating objects:**

- **Shorthand properties**: `{ name, age }` instead of `{ name: name, age: age }`.
- **Shorthand methods**: `{ greet() { ... } }` instead of `greet: function () { ... }`.
- **Computed keys**: `{ [fieldName]: value }`, where the key is computed from an expression when the object is created. Very common for form updates: `{ ...form, [e.target.name]: e.target.value }`.

**Key order.** Many people think object key order is random. In fact the spec defines it for `Object.keys` and friends: **integer-like** keys (such as `'2'`, `'10'`) come first in ascending order; then other string keys in **insertion order**; `symbol` keys don't appear in `Object.keys`. So `{ b: 1, 10: 1, a: 1, 2: 1 }` has `Object.keys` equal to `['2', '10', 'b', 'a']`. Don't rely on objects when order matters and keys are numeric; use an array or a `Map`.

**Iterating objects:**

- `Object.keys(obj)`, `Object.values(obj)` and `Object.entries(obj)` return **arrays** of the object's *own*, *enumerable* properties, so you can use `map` and `filter`. `Object.fromEntries(entries)` does the reverse: turns an array of `[key, value]` pairs into an object. `entries` → `map` → `fromEntries` is the standard way to "map" over an object.
- `for...in` iterates keys **including inherited ones from the prototype**, so it's rarely used. `for...of` doesn't work directly on plain objects because they aren't **iterable** (no `Symbol.iterator`); use it with `Object.entries(obj)`.

**Checking a key exists:** `'name' in obj` (includes the prototype chain), `Object.hasOwn(obj, 'name')` (own keys only). Comparing `obj.name !== undefined` can't tell "no key" apart from "key whose value is undefined".

**`const` and `Object.freeze`.** Back to the model in section 2: `const` locks the **variable**, i.e. the arrow, so it can't point elsewhere. The object at the end of the arrow can still change. `Object.freeze(obj)` is the opposite: it locks **the object itself** (no adding, changing or deleting properties). In strict mode (the default in ES modules and classes), writing to a frozen object throws a `TypeError`; outside strict mode the write is silently ignored. Freeze is **shallow**: a nested object is a different object in the heap and isn't locked.
:::

```js
const field = 'email'
const age = 25

const user = {
  name: 'An',
  age,                       // shorthand property
  [field]: 'an@example.com', // computed key
  greet() {                  // shorthand method
    return `Hi, I'm ${this.name}`
  },
}

user['email']           // 'an@example.com'
user[field]             // same
user.field              // undefined: looks for a key literally called "field"

Object.keys({ b: 1, 10: 1, a: 1, 2: 1 }) // ['2', '10', 'b', 'a']

// Iterate and transform: entries -> map -> fromEntries
const prices = { keyboard: 800, mouse: 300 }
const discounted = Object.fromEntries(
  Object.entries(prices).map(([item, price]) => [item, price * 0.9]),
)
// { keyboard: 720, mouse: 270 }

const config = Object.freeze({ theme: 'dark', layout: { cols: 2 } })
// config.theme = 'light' // ❌ TypeError in strict mode, ignored otherwise
config.layout.cols = 3    // ⚠️ allowed: freeze is shallow
// config = {}            // ❌ TypeError: Assignment to constant variable
```

:::vi
## 4. Destructuring: engine thực sự làm gì

**Destructuring** (phân rã) là cú pháp "mở" object hoặc mảng, lấy giá trị ra thành các biến riêng. Nó chỉ là cách viết gọn cho một loạt phép đọc thuộc tính, và hiểu đúng thứ tự các phép đọc đó sẽ giải thích mọi quy tắc "khó nhớ".

**Với object pattern** `const { name: userName, role = 'guest' } = user`, engine làm:

1. Tính vế phải **một lần**, được một giá trị (ở đây là tham chiếu tới `user`).
2. Nếu giá trị đó là `null` hoặc `undefined`, ném `TypeError` ngay. Lý do: không có object nào để đọc thuộc tính.
3. Với từng mục trong pattern, theo thứ tự từ trái sang phải:
   - Đọc thuộc tính theo **tên key** (`user.name`). Phép đọc này đi qua cả prototype như mục 3.
   - Nếu kết quả **đúng bằng `undefined`** và có giá trị mặc định, lúc đó mới **tính** biểu thức mặc định và dùng nó. Giá trị `null`, `0`, `''` không kích hoạt mặc định.
   - Gán kết quả vào biến đích (`userName`, không phải `name`, khi có đổi tên).
4. Nếu có `...rest`, tạo **object mới** chứa các thuộc tính của chính object (enumerable) chưa được lấy ở trên.

Hai hệ quả ít người để ý: biểu thức mặc định **chỉ được tính khi cần** (`{ a = expensive() }` không gọi `expensive` nếu `a` có giá trị), và mặc định có thể dùng biến đứng trước nó (`const { w, h = w } = size`).

**Với array pattern** `const [first, , third = 'n/a'] = list`, cơ chế khác hẳn: engine không đọc `list[0]`, `list[2]` mà lấy **iterator** của vế phải (`list[Symbol.iterator]()`) rồi gọi `next()` lần lượt cho từng vị trí, kể cả vị trí bị bỏ trống. Vì vậy array destructuring dùng được với mọi iterable (chuỗi, `Map`, `Set`), nhưng `const [a] = {}` ném `TypeError` vì object thường không iterable.

**Lồng nhau**: `const { address: { city } } = user` nghĩa là "đọc `user.address`, rồi áp pattern `{ city }` lên kết quả". Nếu `user.address` là `undefined`, bước 2 của pattern bên trong ném lỗi. Cách phòng: `const { address: { city } = {} } = user`.

Bảng dưới theo dõi từng bước cho ví dụ trong code, với `user.role` là `null`:

| Bước | Mục trong pattern | Giá trị đọc được | Có dùng mặc định? | Biến sau bước |
|---|---|---|---|---|
| 1 | `name: userName` | `'Bình'` | không có mặc định | `userName = 'Bình'` |
| 2 | `role = 'guest'` | `null` | không, vì `null !== undefined` | `role = null` |
| 3 | `nickname = userName` | `undefined` | có, tính `userName` | `nickname = 'Bình'` |
| 4 | `address: { city }` | object address | không | `city = 'Đà Nẵng'` |
| 5 | `...rest` | các key còn lại: `id`, `password` | | `rest = { id: 7, password: 'secret' }` |

**Trong tham số hàm**, destructuring chạy y hệt, với vế phải là đối số được truyền vào: `function Card({ title, price = 0 }) {}`. Đây là cách React component nhận props. Gọi `f()` không truyền gì nghĩa là vế phải là `undefined`, và bước 2 ném lỗi. Vì vậy cần mặc định cho cả object: `function f({ a } = {})`. Thứ tự lúc này là: đối số `undefined` → dùng `{}` → destructure `{}` → `a` là `undefined`.

Sơ đồ sau tóm tắt thuật toán cho mỗi mục trong object pattern.
:::
:::en
## 4. Destructuring: what the engine actually does

**Destructuring** is syntax for "unpacking" an object or array into separate variables. It's just shorthand for a series of property reads, and knowing the order of those reads explains every rule that seems "hard to remember".

**For an object pattern** `const { name: userName, role = 'guest' } = user`, the engine:

1. Evaluates the right-hand side **once**, getting one value (here a reference to `user`).
2. If that value is `null` or `undefined`, throws a `TypeError` immediately. Reason: there's no object to read properties from.
3. For each entry in the pattern, left to right:
   - Reads the property by **key name** (`user.name`). This read goes through the prototype chain as in section 3.
   - If the result is **exactly `undefined`** and there's a default, only then does it **evaluate** the default expression and use it. `null`, `0`, `''` don't trigger the default.
   - Assigns the result to the target variable (`userName`, not `name`, when renamed).
4. If there's a `...rest`, creates a **new object** holding the remaining own enumerable properties that weren't picked above.

Two consequences few people notice: default expressions are **evaluated only when needed** (`{ a = expensive() }` doesn't call `expensive` if `a` has a value), and a default can refer to a variable declared earlier in the pattern (`const { w, h = w } = size`).

**For an array pattern** `const [first, , third = 'n/a'] = list`, the mechanism is quite different: the engine doesn't read `list[0]` and `list[2]`; it gets the right-hand side's **iterator** (`list[Symbol.iterator]()`) and calls `next()` once per position, including skipped ones. That's why array destructuring works on any iterable (strings, `Map`, `Set`), but `const [a] = {}` throws a `TypeError`: plain objects aren't iterable.

**Nesting**: `const { address: { city } } = user` means "read `user.address`, then apply the pattern `{ city }` to the result". If `user.address` is `undefined`, step 2 of the inner pattern throws. The guard: `const { address: { city } = {} } = user`.

The table traces each step for the example in the code, where `user.role` is `null`:

| Step | Pattern entry | Value read | Default used? | Variables after step |
|---|---|---|---|---|
| 1 | `name: userName` | `'Bình'` | no default | `userName = 'Bình'` |
| 2 | `role = 'guest'` | `null` | no, because `null !== undefined` | `role = null` |
| 3 | `nickname = userName` | `undefined` | yes, evaluates `userName` | `nickname = 'Bình'` |
| 4 | `address: { city }` | address object | no | `city = 'Đà Nẵng'` |
| 5 | `...rest` | remaining keys: `id`, `password` | | `rest = { id: 7, password: 'secret' }` |

**In function parameters**, destructuring works exactly the same, with the passed argument as the right-hand side: `function Card({ title, price = 0 }) {}`. That's how React components receive props. Calling `f()` with nothing means the right-hand side is `undefined`, and step 2 throws. So default the whole object: `function f({ a } = {})`. The order is then: argument `undefined` → use `{}` → destructure `{}` → `a` is `undefined`.

The diagram summarizes the algorithm for each entry of an object pattern.
:::

```mermaid
flowchart TD
    S["Evaluate right-hand side once"] --> N{"null or undefined?"}
    N -- "Yes" --> E["Throw TypeError"]
    N -- "No" --> R["Next pattern entry: read obj[key], prototype chain included"]
    R --> U{"Value is exactly undefined?"}
    U -- "Yes, and a default exists" --> D["Evaluate the default expression now"]
    U -- "No" --> V["Use the value as is, even null or 0"]
    D --> B["Bind to target variable (renamed if given)"]
    V --> B
    B --> M{"More entries?"}
    M -- "Yes" --> R
    M -- "No" --> RS["If ...rest: new object with remaining own keys"]
```

```js
const user = {
  id: 7,
  name: 'Bình',
  password: 'secret',
  address: { city: 'Đà Nẵng' },
  role: null,
}

const { name: userName, role = 'guest', nickname = userName, address: { city }, ...rest } = user
// userName = 'Bình', role = null (default not used for null),
// nickname = 'Bình', city = 'Đà Nẵng', rest = { id: 7, password: 'secret' }

const { password, ...publicUser } = user // publicUser has no password

const [first, , third = 'n/a'] = ['a', 'b'] // uses the iterator, not indexes
// first = 'a', third = 'n/a'
const [ch1, ch2] = 'hi'                     // works: strings are iterable
// const [x] = {}                           // ❌ TypeError: {} is not iterable

let a = 1, b = 2;
[a, b] = [b, a] // swap: the right side builds a new array first, then destructures it

// Guard nested and missing arguments with defaults
function createButton({ label = 'OK', variant = 'primary' } = {}) {
  return `<button class="${variant}">${label}</button>`
}
createButton()                  // works
createButton({ label: 'Save' }) // variant falls back to 'primary'
```

:::vi
## 5. Spread và rest: sao chép nông nghĩa là gì

Cùng là ba dấu chấm `...`, nhưng hai vai trò ngược nhau:

- **Rest** gom nhiều thứ **vào** một: trong tham số hàm (`...args`) và destructuring (`...others`). Xuất hiện ở chỗ **khai báo**.
- **Spread** trải một thứ **ra** thành nhiều: trong lời gọi hàm (`Math.max(...nums)`), mảng (`[...a, ...b]`), object (`{ ...a, ...b }`). Xuất hiện ở chỗ **sử dụng**.

**Object spread hoạt động thế nào.** Với `const copy = { ...original, name: 'Chi' }`, engine:

1. Tạo một object **mới, rỗng** trong heap.
2. Lấy danh sách thuộc tính **của chính** `original` mà **enumerable** (theo thứ tự key ở mục 3, kể cả key `symbol`). Thuộc tính kế thừa từ prototype **không** được copy, và object mới có prototype là `Object.prototype` thông thường, không phải prototype của bản gốc. Vì vậy spread một instance của class sẽ mất các method của class.
3. Với từng thuộc tính, **đọc giá trị** (nếu là getter thì getter được gọi) rồi định nghĩa thuộc tính cùng tên trên object mới với **đúng giá trị đó**. Nếu giá trị là primitive, đó là bản sao giá trị. Nếu là object, đó là bản sao **tham chiếu**, object lồng bên trong không bị sao chép.
4. Tiếp tục với các phần tử phía sau (`name: 'Chi'`). Key trùng thì **giá trị sau ghi đè giá trị trước**. Vì vậy `{ ...defaults, ...options }` cho option của người dùng thắng mặc định.

Bước 3 chính là định nghĩa của **shallow copy (sao chép nông)**: chỉ cấp đầu tiên là mới. Theo dõi ví dụ trong code bên dưới:

| Bước | Lệnh | Heap | Ảnh hưởng tới `original` |
|---|---|---|---|
| 1 | `original = { name, address, tags }` | `#1` gốc, `#2` address, `#3` tags | |
| 2 | `copy = { ...original }` | `#4` mới, `#4.address → #2`, `#4.tags → #3` | chưa |
| 3 | `copy.name = 'Bình'` | sửa `#4.name` | không, `name` là primitive trong `#4` |
| 4 | `copy.address.city = 'Huế'` | đi theo `#4.address` tới `#2`, sửa `#2` | **có**, vì `#1.address` cũng là `#2` |
| 5 | `copy.tags.push('be')` | sửa `#3` | **có** |
| 6 | `copy.address = { city: 'Vinh' }` | `#5` mới, `#4.address → #5` | không, chỉ đổi mũi tên trong `#4` |

Bước 4 và bước 6 trông giống nhau nhưng khác hẳn bản chất: bước 4 **sửa object được chia sẻ**, bước 6 **thay mũi tên** trong object copy. `Object.assign({}, original)` cũng shallow y như vậy. Khác biệt nhỏ: `Object.assign` dùng phép gán (gọi setter nếu object đích có), còn spread định nghĩa thuộc tính mới.

**Array spread** khác object spread ở bước 2: nó dùng **iterator**, giống array destructuring. Vì vậy `[...'abc']`, `[...new Set(arr)]` chạy được, còn `[...{ a: 1 }]` ném lỗi. Ngược lại object spread chấp nhận gần như mọi thứ: `{ ...null }` và `{ ...undefined }` cho object rỗng chứ không lỗi.

**Deep copy (sao chép sâu):**

- `structuredClone(obj)`: hàm có sẵn trong trình duyệt hiện đại và Node.js. Nó đi đệ quy qua toàn bộ đồ thị object, tạo object mới ở **mọi** cấp, xử lý được `Date`, `Map`, `Set` và tham chiếu vòng (nhờ ghi nhớ object nào đã copy). Giới hạn: không copy được function (ném lỗi `DataCloneError`) hay DOM node, và instance của class tự viết trở thành object thường, mất prototype.
- `JSON.parse(JSON.stringify(obj))`: cách cũ, đi qua bước chuyển thành chuỗi nên **làm mất dữ liệu**: `Date` thành chuỗi, `undefined` và function bị bỏ, `Map`/`Set` thành `{}`, tham chiếu vòng thì ném lỗi.
- Khi cập nhật state, thường **không** cần deep copy toàn bộ. Chỉ cần spread **từng cấp trên đường đi tới chỗ thay đổi** (mục 7 giải thích vì sao như vậy là đủ và còn tốt hơn).

Sơ đồ dưới đây vẽ trạng thái sau bước 2: hai object cấp đầu khác nhau, nhưng cùng trỏ vào một `address` và một `tags`.
:::
:::en
## 5. Spread and rest: what a shallow copy really means

The same three dots `...` play two opposite roles:

- **Rest** gathers many things **into** one: in function parameters (`...args`) and destructuring (`...others`). It appears where things are **declared**.
- **Spread** expands one thing **out** into many: in function calls (`Math.max(...nums)`), arrays (`[...a, ...b]`) and objects (`{ ...a, ...b }`). It appears where things are **used**.

**How object spread works.** For `const copy = { ...original, name: 'Chi' }`, the engine:

1. Creates a **new, empty** object in the heap.
2. Takes the list of `original`'s **own**, **enumerable** properties (in the key order from section 3, `symbol` keys included). Properties inherited from the prototype are **not** copied, and the new object's prototype is the ordinary `Object.prototype`, not the original's. So spreading a class instance loses the class's methods.
3. For each property, **reads the value** (calling the getter if it's a getter) and defines a property with the same name on the new object holding **exactly that value**. If the value is a primitive, that's a copy of the value. If it's an object, that's a copy of the **reference**: the nested object itself isn't copied.
4. Continues with later entries (`name: 'Chi'`). On duplicate keys, **the later value overwrites the earlier one**. So `{ ...defaults, ...options }` lets the user's options beat the defaults.

Step 3 is the very definition of a **shallow copy**: only the top level is new. Follow the example in the code below:

| Step | Statement | Heap | Affects `original`? |
|---|---|---|---|
| 1 | `original = { name, address, tags }` | `#1` original, `#2` address, `#3` tags | |
| 2 | `copy = { ...original }` | new `#4`, `#4.address → #2`, `#4.tags → #3` | not yet |
| 3 | `copy.name = 'Bình'` | changes `#4.name` | no, `name` is a primitive inside `#4` |
| 4 | `copy.address.city = 'Huế'` | follows `#4.address` to `#2`, changes `#2` | **yes**, `#1.address` is also `#2` |
| 5 | `copy.tags.push('be')` | changes `#3` | **yes** |
| 6 | `copy.address = { city: 'Vinh' }` | new `#5`, `#4.address → #5` | no, only an arrow inside `#4` moves |

Steps 4 and 6 look alike but are fundamentally different: step 4 **mutates a shared object**, step 6 **replaces an arrow** in the copy. `Object.assign({}, original)` is shallow in exactly the same way. A small difference: `Object.assign` uses assignment (invoking setters on the target if any), while spread defines new properties.

**Array spread** differs from object spread at step 2: it uses the **iterator**, like array destructuring. So `[...'abc']` and `[...new Set(arr)]` work, while `[...{ a: 1 }]` throws. Object spread, on the other hand, accepts almost anything: `{ ...null }` and `{ ...undefined }` give an empty object rather than an error.

**Deep copying:**

- `structuredClone(obj)`: built into modern browsers and Node.js. It walks the whole object graph recursively, creating new objects at **every** level, and handles `Date`, `Map`, `Set` and circular references (by remembering which objects it has already copied). Limits: it can't copy functions (throws a `DataCloneError`) or DOM nodes, and instances of your own classes become plain objects, losing their prototype.
- `JSON.parse(JSON.stringify(obj))`: the old way, which goes through a string and therefore **loses data**: `Date` becomes a string, `undefined` and functions are dropped, `Map`/`Set` become `{}`, and circular references throw.
- For state updates you usually **don't** need a full deep copy. Just spread **each level along the path to the change** (section 7 explains why that's enough, and even better).

The diagram shows the state after step 2: two different top-level objects that point to the same `address` and the same `tags`.
:::

```mermaid
flowchart LR
    O["original"] --> H1["#1 name An"]
    C["copy"] --> H4["#4 name An"]
    H1 -- "address" --> AD["#2 address, city Ha Noi"]
    H4 -- "address" --> AD
    H1 -- "tags" --> TG["#3 tags array"]
    H4 -- "tags" --> TG
```

```js
const original = { name: 'An', address: { city: 'Hà Nội' }, tags: ['fe'] }

// Shallow copy: top level is new, nested objects are shared
const copy = { ...original }
copy.name = 'Bình'           // original.name still 'An'
copy.address.city = 'Huế'    // ⚠️ original.address.city is now 'Huế' too
copy.tags.push('be')         // ⚠️ original.tags is now ['fe', 'be']
copy.address = { city: 'Vinh' } // replaces the reference in copy only

console.log(copy.tags === original.tags) // true: same array

// Deep copy
const deep = structuredClone(original)
deep.address.city = 'Cần Thơ' // original unaffected
// structuredClone({ fn() {} }) // ❌ DataCloneError: functions can't be cloned

// Merge with defaults: later keys win
const defaults = { theme: 'light', pageSize: 20 }
const settings = { ...defaults, ...{ theme: 'dark' } } // { theme: 'dark', pageSize: 20 }

// Spread in calls and arrays (iterator based)
Math.max(...[3, 9, 4])            // 9
const unique = [...new Set([1, 1, 2])] // [1, 2]
const safe = { ...null }          // {} : object spread ignores null/undefined
```

:::vi
## 6. Optional chaining và nullish coalescing: đánh giá từng bước

**Optional chaining `?.`** giải quyết đúng lỗi ở mục 3: đọc thuộc tính trên `null`/`undefined`. Với `a?.b`, engine:

1. Tính `a`.
2. Nếu `a` là `null` hoặc `undefined`, **dừng toàn bộ chuỗi** và trả về `undefined`. Không chỉ bỏ qua `.b` mà bỏ qua **mọi thứ phía sau trong cùng chuỗi**. Đây gọi là **short-circuit**.
3. Ngược lại, đọc `a.b` như bình thường.

"Toàn bộ chuỗi" là chi tiết quan trọng. Với `user?.address.city`, nếu `user` là `undefined` thì kết quả là `undefined`, `.city` không bao giờ được đọc nên không lỗi. Nhưng nếu `user` tồn tại mà `address` là `undefined`, phép đọc `.city` vẫn ném lỗi, vì `?.` chỉ bảo vệ chỗ nó đứng. Mỗi `?.` chỉ kiểm tra **giá trị ngay bên trái nó**.

Các dạng khác: `obj?.[key]` cho ngoặc vuông, `fn?.(args)` cho lời gọi hàm (chỉ gọi nếu `fn` không phải `null`/`undefined`; khi bị short-circuit, **đối số cũng không được tính**). `?.` không dùng được ở vế trái phép gán: `user?.name = 'x'` là lỗi cú pháp.

**Nullish coalescing `a ?? b`**:

1. Tính `a`.
2. Nếu `a` là `null` hoặc `undefined`, tính `b` và trả về `b`.
3. Ngược lại trả về `a`, và `b` **không được tính**.

So với `||`: `a || b` trả về `b` khi `a` là **bất kỳ giá trị falsy nào**: `false`, `0`, `-0`, `0n`, `''`, `null`, `undefined`, `NaN` (xem [các giá trị falsy](#/frontend/fresher/js-types)). Trước khi có `??`, mọi người dùng `||` để đặt mặc định, và bị bug với `0`, `''`, `false` là giá trị hợp lệ. `??` ra đời để tách bạch hai ý: "không có dữ liệu" (`null`/`undefined`) khác với "dữ liệu là số 0".

| `a` | `a \|\| 'x'` | `a ?? 'x'` |
|---|---|---|
| `undefined` | `'x'` | `'x'` |
| `null` | `'x'` | `'x'` |
| `0` | `'x'` ⚠️ | `0` |
| `''` | `'x'` ⚠️ | `''` |
| `false` | `'x'` ⚠️ | `false` |
| `NaN` | `'x'` | `NaN` |
| `'An'` | `'An'` | `'An'` |

Chuẩn **cấm** viết lẫn `??` với `||` hoặc `&&` mà không có ngoặc: `a ?? b || c` là `SyntaxError`. Phải viết `(a ?? b) || c` hoặc `a ?? (b || c)`. Lý do là hai cách hiểu cho kết quả khác nhau, và người thiết kế ngôn ngữ chọn bắt bạn nói rõ thay vì đặt ra một thứ tự ưu tiên dễ gây nhầm.

**Toán tử gán logic** (ES2021): `a ??= b` nghĩa là `a ?? (a = b)`, tức là chỉ gán khi `a` là `null`/`undefined`, và **không gán gì** nếu `a` đã có giá trị. Tương tự `a ||= b` và `a &&= b`.

Theo dõi biểu thức `order.customer?.address?.city ?? 'Chưa có'` với `order.customer` là `null`:

| Bước | Đang tính | Giá trị | Hành động |
|---|---|---|---|
| 1 | `order.customer` | `null` | `?.` thấy `null` |
| 2 | short-circuit | `undefined` | bỏ qua `.address?.city` |
| 3 | `undefined ?? 'Chưa có'` | | vế trái nullish nên tính vế phải |
| 4 | kết quả | `'Chưa có'` | |

Sơ đồ dưới đây vẽ đúng luồng đó cho trường hợp tổng quát.
:::
:::en
## 6. Optional chaining and nullish coalescing: step-by-step evaluation

**Optional chaining `?.`** fixes exactly the error from section 3: reading a property on `null`/`undefined`. For `a?.b`, the engine:

1. Evaluates `a`.
2. If `a` is `null` or `undefined`, **stops the whole chain** and returns `undefined`. It doesn't just skip `.b`; it skips **everything after it in the same chain**. This is called **short-circuiting**.
3. Otherwise, reads `a.b` as usual.

"The whole chain" is the important detail. With `user?.address.city`, if `user` is `undefined` the result is `undefined` and `.city` is never read, so no error. But if `user` exists and `address` is `undefined`, reading `.city` still throws, because `?.` only guards the spot where it stands. Each `?.` only checks **the value immediately to its left**.

Other forms: `obj?.[key]` for brackets, `fn?.(args)` for calls (calls only if `fn` isn't `null`/`undefined`; when it short-circuits, **the arguments aren't evaluated either**). `?.` can't appear on the left of an assignment: `user?.name = 'x'` is a syntax error.

**Nullish coalescing `a ?? b`**:

1. Evaluates `a`.
2. If `a` is `null` or `undefined`, evaluates `b` and returns it.
3. Otherwise returns `a`, and `b` is **never evaluated**.

Compared with `||`: `a || b` returns `b` when `a` is **any falsy value**: `false`, `0`, `-0`, `0n`, `''`, `null`, `undefined`, `NaN` (see [falsy values](#/frontend/fresher/js-types)). Before `??` existed, people used `||` for defaults and got bugs when `0`, `''` or `false` were valid values. `??` was introduced to separate two ideas: "no data" (`null`/`undefined`) is different from "the data is zero".

| `a` | `a \|\| 'x'` | `a ?? 'x'` |
|---|---|---|
| `undefined` | `'x'` | `'x'` |
| `null` | `'x'` | `'x'` |
| `0` | `'x'` ⚠️ | `0` |
| `''` | `'x'` ⚠️ | `''` |
| `false` | `'x'` ⚠️ | `false` |
| `NaN` | `'x'` | `NaN` |
| `'An'` | `'An'` | `'An'` |

The spec **forbids** mixing `??` with `||` or `&&` without parentheses: `a ?? b || c` is a `SyntaxError`. You must write `(a ?? b) || c` or `a ?? (b || c)`. The two readings give different results, and the language designers chose to make you say which one you mean rather than define a precedence that invites mistakes.

**Logical assignment** (ES2021): `a ??= b` means `a ?? (a = b)`: it assigns only when `a` is `null`/`undefined`, and **doesn't assign at all** if `a` already has a value. Likewise `a ||= b` and `a &&= b`.

Tracing `order.customer?.address?.city ?? 'Not set'` when `order.customer` is `null`:

| Step | Evaluating | Value | Action |
|---|---|---|---|
| 1 | `order.customer` | `null` | `?.` sees `null` |
| 2 | short-circuit | `undefined` | skips `.address?.city` |
| 3 | `undefined ?? 'Not set'` | | left side is nullish, evaluate the right |
| 4 | result | `'Not set'` | |

The diagram draws that flow for the general case.
:::

```mermaid
flowchart TD
    A["Evaluate order.customer"] --> Q1{"null or undefined?"}
    Q1 -- "Yes" --> SC["Short-circuit the whole chain: undefined"]
    Q1 -- "No" --> B["Read .address"]
    B --> Q2{"null or undefined?"}
    Q2 -- "Yes" --> SC
    Q2 -- "No" --> C["Read .city"]
    C --> NC{"Result null or undefined?"}
    SC --> NC
    NC -- "Yes" --> F["Evaluate and return the fallback"]
    NC -- "No" --> R["Return the value, fallback never evaluated"]
```

```js
const order = { id: 1, quantity: 0, note: '', customer: null }

order.customer?.name          // undefined, no TypeError
order.customer.name           // ❌ TypeError: Cannot read properties of null
order.customer?.address.city  // undefined: the whole chain short-circuits

order.quantity || 1           // 1 ⚠️ valid 0 replaced
order.quantity ?? 1           // 0 ✅
order.note || 'No note'       // 'No note'
order.note ?? 'No note'       // ''
// order.note ?? 'x' || 'y'   // ❌ SyntaxError: add parentheses

const props = {}
props.onClose?.(console.log('never runs')) // arguments are not evaluated either

const cache = {}
cache.users ??= []            // initialise only if missing
cache.users.push('An')

const total = 1_250_000       // numeric separators
const message = `Order #${order.id}
Total: ${total.toLocaleString('vi-VN')} ₫`
```

:::vi
## 7. Vì sao React cần cập nhật bất biến

Phần này nối mọi thứ ở trên lại. Khi bạn gọi `setUser(nextUser)`, React so sánh state cũ và mới bằng `Object.is`, về cơ bản là so sánh **tham chiếu** như `===` ở mục 2. Nếu tham chiếu không đổi, React coi như state không đổi và có thể bỏ qua việc render lại. `React.memo`, `useMemo`, `useEffect` cũng dựa trên so sánh tham chiếu để quyết định có làm lại việc hay không (xem [React cơ bản](#/frontend/junior/react-basics)).

Vì vậy hai cách "sửa state" sau có kết quả rất khác nhau:

1. **Mutate**: `user.address.city = 'Huế'; setUser(user)`. Object vẫn là `#1`, `Object.is(cũ, mới)` là `true`, React có thể không render lại. Tệ hơn, giá trị cũ cũng đã bị sửa, nên những thứ cần so sánh "trước và sau" không còn bản "trước" để so.
2. **Cập nhật bất biến**: `setUser({ ...user, address: { ...user.address, city: 'Huế' } })`. Đi từng bước:
   - Tạo object address mới `#5`, copy các key của `#2`, ghi đè `city`.
   - Tạo object user mới `#6`, copy các key của `#1` (tham chiếu `tags` vẫn trỏ `#3`), ghi đè `address` bằng `#5`.
   - `#1` và `#2` không hề bị đụng tới.

Kết quả gọi là **structural sharing (chia sẻ cấu trúc)**: những nhánh **trên đường đi** tới chỗ thay đổi được tạo mới (`#6`, `#5`), còn các nhánh không đổi (`#3`) được dùng lại. Đây là lý do không cần deep copy:

- **Rẻ hơn**: chỉ tạo vài object nhỏ, thay vì copy cả cây dữ liệu.
- **So sánh nhanh**: muốn biết `tags` có đổi không, chỉ cần `prev.tags === next.tags`, một phép so sánh tham chiếu, không phải duyệt cả mảng. Deep copy phá vỡ điều này vì làm **mọi** tham chiếu đều mới, khiến mọi component memo đều tưởng dữ liệu đã đổi.

Khi state lồng quá sâu, viết spread nhiều cấp trở nên rối và dễ sai. Có hai hướng: làm phẳng cấu trúc state, hoặc dùng thư viện như **Immer** (cho phép viết như đang mutate một bản nháp, rồi tự tạo object mới theo đúng kiểu structural sharing).

Sơ đồ sau vẽ trạng thái sau khi cập nhật: hai đường mới (`#6`, `#5`) và một nhánh dùng chung (`#3`).
:::
:::en
## 7. Why React needs immutable updates

This section ties everything together. When you call `setUser(nextUser)`, React compares the old and new state with `Object.is`, which is essentially a **reference** comparison like the `===` from section 2. If the reference hasn't changed, React treats the state as unchanged and may skip re-rendering. `React.memo`, `useMemo` and `useEffect` also rely on reference comparison to decide whether to redo work (see [React basics](#/frontend/junior/react-basics)).

So these two ways of "updating state" have very different results:

1. **Mutation**: `user.address.city = 'Huế'; setUser(user)`. The object is still `#1`, `Object.is(old, next)` is `true`, and React may not re-render. Worse, the old value has been modified too, so anything that needs to compare "before and after" no longer has a "before".
2. **Immutable update**: `setUser({ ...user, address: { ...user.address, city: 'Huế' } })`. Step by step:
   - Create a new address object `#5`, copy `#2`'s keys, override `city`.
   - Create a new user object `#6`, copy `#1`'s keys (the `tags` reference still points to `#3`), override `address` with `#5`.
   - `#1` and `#2` are never touched.

The result is called **structural sharing**: the branches **along the path** to the change are new (`#6`, `#5`), while unchanged branches (`#3`) are reused. This is why you don't need a deep copy:

- **Cheaper**: only a few small objects are created instead of copying the whole data tree.
- **Fast comparison**: to know whether `tags` changed, `prev.tags === next.tags` is enough, a single reference comparison rather than walking the array. A deep copy breaks this by making **every** reference new, so every memoized component thinks its data changed.

When state is deeply nested, multi-level spreads become messy and error-prone. Two ways out: flatten the state shape, or use a library like **Immer** (which lets you write code as if mutating a draft, then produces new objects with exactly this structural sharing).

The diagram shows the state after the update: two new nodes on the path (`#6`, `#5`) and one shared branch (`#3`).
:::

```mermaid
flowchart LR
    PREV["prev state"] --> U1["#1 user"]
    NEXT["next state"] --> U6["#6 user (new)"]
    U1 -- "address" --> A2["#2 address, city Ha Noi"]
    U6 -- "address" --> A5["#5 address (new), city Hue"]
    U1 -- "tags" --> T3["#3 tags (shared)"]
    U6 -- "tags" --> T3
```

```js
function updateCity(user, city) {
  return {
    ...user,                              // new top level, shares tags
    address: { ...user.address, city },   // new address, only city overridden
  }
}

const prev = { name: 'An', address: { city: 'Hà Nội', zip: '100000' }, tags: ['fe'] }
const next = updateCity(prev, 'Huế')

prev === next                 // false -> React sees a change
prev.address === next.address // false -> the changed branch is new
prev.tags === next.tags       // true  -> untouched branch is shared
prev.address.city             // 'Hà Nội': the original is intact
```

:::vi
## 8. Thực tế

- **Destructure props và tham số** để code rõ ràng và thấy ngay hàm cần dữ liệu gì, nhưng đừng destructure quá sâu trong một dòng làm khó đọc. Hai cấp thường là giới hạn hợp lý.
- **Cập nhật state bằng spread, copy từng cấp trên đường đi** tới chỗ thay đổi. Nếu phải spread từ ba cấp trở lên, đó là tín hiệu nên làm phẳng state hoặc dùng Immer.
- **Dùng `??` cho giá trị mặc định** khi "không có dữ liệu" khác với `0`, `''`, `false`. Chỉ dùng `||` khi bạn thực sự muốn thay mọi giá trị falsy (ví dụ chuỗi rỗng cũng coi là chưa nhập).
- **Dùng `?.` cho dữ liệu thật sự có thể thiếu** (response API, props tùy chọn, callback tùy chọn). Đừng rải `?.` khắp nơi: nếu theo logic một giá trị **phải** tồn tại, để code báo lỗi sớm sẽ dễ tìm bug hơn là lặng lẽ ra `undefined` rồi hỏng ở chỗ khác.
- **Dùng `structuredClone`** khi cần deep copy thật (ví dụ lưu bản nháp form để so sánh hoặc hoàn tác), thay vì mẹo JSON.
- **Loại bỏ trường nhạy cảm bằng rest**: `const { password, ...safe } = user` rồi chỉ gửi `safe` đi.
- **Chọn đúng cấu trúc**: object cho bản ghi có key cố định; `Map` khi key là dữ liệu động, không phải chuỗi, hoặc cần thêm xóa thường xuyên; `Set` cho tập giá trị không trùng.
:::
:::en
## 8. In practice

- **Destructure props and parameters** so code is clear and shows at a glance what data a function needs, but don't destructure too deeply in one line. Two levels is usually a sensible limit.
- **Update state with spread, copying each level along the path** to the change. If you need spreads three or more levels deep, that's a signal to flatten the state or use Immer.
- **Use `??` for defaults** when "no data" is different from `0`, `''`, `false`. Only use `||` when you really want to replace every falsy value (e.g. an empty string also counts as "not entered").
- **Use `?.` for data that can genuinely be missing** (API responses, optional props, optional callbacks). Don't sprinkle `?.` everywhere: if a value **must** exist by your logic, failing early makes the bug easier to find than silently producing `undefined` that breaks something elsewhere.
- **Use `structuredClone`** when you really need a deep copy (e.g. keeping a draft of a form to compare or undo), instead of the JSON trick.
- **Strip sensitive fields with rest**: `const { password, ...safe } = user`, then only send `safe`.
- **Pick the right structure**: objects for records with fixed keys; `Map` when keys are dynamic data, non-strings, or frequently added and removed; `Set` for collections of unique values.
:::

:::vi
## 9. Lỗi hay gặp

- **Nghĩ spread là deep copy**, sửa object lồng bên trong bản copy và vô tình sửa luôn state gốc (bước 4 ở bảng mục 5).
- **Mutate state rồi gọi setState với chính object đó**: tham chiếu không đổi nên React có thể không render lại.
- **Dùng `||` cho giá trị mặc định** khiến `0`, `''`, `false` bị thay thế.
- **Viết `obj.key` khi key nằm trong biến** (phải là `obj[key]`).
- **Destructure lồng nhau từ dữ liệu có thể `undefined`** mà không có mặc định, hoặc destructure tham số mà quên `= {}`.
- **Nghĩ mặc định trong destructuring áp dụng cho `null`**: API trả `null` thì mặc định không chạy.
- **Nghĩ `const` làm object bất biến**, hoặc nghĩ `Object.freeze` đóng băng cả object lồng bên trong.
- **Thứ tự spread sai**: `{ ...options, ...defaults }` khiến mặc định ghi đè lựa chọn của người dùng.
- **Spread một instance của class** rồi ngạc nhiên vì mất method: spread không copy prototype.
- **Dùng `JSON.parse(JSON.stringify())`** với dữ liệu có `Date` rồi bị đổi thành chuỗi.
:::
:::en
## 9. Common mistakes

- **Thinking spread is a deep copy**, then mutating a nested object in the copy and accidentally mutating the original state (step 4 in the table in section 5).
- **Mutating state and calling setState with the same object**: the reference is unchanged, so React may not re-render.
- **Using `||` for defaults**, so `0`, `''`, `false` get replaced.
- **Writing `obj.key` when the key is in a variable** (it must be `obj[key]`).
- **Nested destructuring of data that may be `undefined`** without defaults, or destructuring a parameter and forgetting `= {}`.
- **Thinking destructuring defaults apply to `null`**: if the API returns `null`, the default doesn't kick in.
- **Thinking `const` makes an object immutable**, or that `Object.freeze` freezes nested objects too.
- **Wrong spread order**: `{ ...options, ...defaults }` lets defaults overwrite the user's choices.
- **Spreading a class instance** and being surprised the methods are gone: spread doesn't copy the prototype.
- **Using `JSON.parse(JSON.stringify())`** on data with a `Date` and having it turned into a string.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Spread operator có copy sâu không? Làm deep copy thế nào? / Does the spread operator deep-copy? How do you deep-copy?</summary>

:::vi
Không, spread chỉ là shallow copy. Nó tạo object mới ở cấp đầu và copy từng giá trị thuộc tính sang. Với primitive thì đó là bản sao thật, nhưng với object lồng bên trong thì thứ được copy chỉ là tham chiếu, nên bản copy và bản gốc cùng trỏ vào một object lồng. Sửa bên trong bản copy sẽ ảnh hưởng bản gốc. Muốn deep copy tôi dùng `structuredClone`: nó đi đệ quy, tạo object mới ở mọi cấp, xử lý được Date, Map, Set và tham chiếu vòng, nhưng không copy được function và làm mất prototype của class. Cách `JSON.parse(JSON.stringify())` làm mất Date, undefined, function nên tôi tránh. Còn khi cập nhật state thì tôi chỉ spread từng cấp trên đường tới chỗ thay đổi, vừa rẻ vừa giữ được structural sharing.
:::
:::en
No, spread is only a shallow copy. It creates a new top-level object and copies each property value across. For primitives that's a real copy, but for nested objects what gets copied is just the reference, so the copy and the original point to the same nested object. Changing something inside the copy affects the original. For a deep copy I use `structuredClone`: it walks recursively, creates new objects at every level, and handles Date, Map, Set and circular references, but it can't copy functions and drops class prototypes. `JSON.parse(JSON.stringify())` loses Dates, undefined and functions, so I avoid it. For state updates I only spread each level on the path to the change, which is cheap and keeps structural sharing.
:::

</details>

<details>
<summary>Q2. ?? khác || thế nào? / How does ?? differ from ||?</summary>

:::vi
`||` trả về vế phải khi vế trái là bất kỳ giá trị falsy nào, gồm cả `0`, chuỗi rỗng, `false` và `NaN`. `??` chỉ trả về vế phải khi vế trái là `null` hoặc `undefined`. Cả hai đều short-circuit: nếu không cần thì vế phải không được tính. Ví dụ số lượng là `0` thì `quantity || 1` ra `1`, sai, còn `quantity ?? 1` giữ `0`. Nên khi đặt giá trị mặc định cho trường hợp "không có dữ liệu" tôi dùng `??`. Thêm một chi tiết: không được viết lẫn `??` với `||` mà không có ngoặc, đó là lỗi cú pháp.
:::
:::en
`||` returns the right side when the left is any falsy value, including `0`, the empty string, `false` and `NaN`. `??` only returns the right side when the left is `null` or `undefined`. Both short-circuit: the right side isn't evaluated unless needed. If quantity is `0`, `quantity || 1` gives `1`, which is wrong, while `quantity ?? 1` keeps `0`. So for "no data" defaults I use `??`. One more detail: you can't mix `??` with `||` without parentheses; it's a syntax error.
:::

</details>

<details>
<summary>Q3. Đoán output / Predict the output</summary>

```js
const a = { x: 1, nested: { y: 1 } }
const b = { ...a }
b.x = 2
b.nested.y = 2
console.log(a.x, a.nested.y)

const { z = 10, w = 10 } = { z: null, w: undefined }
console.log(z, w)

const user = { profile: null }
console.log(user.profile?.name.first)
```

:::vi
Dòng đầu in `1 2`. `x` là primitive ở cấp đầu nên `b.x` độc lập, nhưng `nested` được copy theo tham chiếu nên `b.nested` và `a.nested` là cùng một object, sửa `b.nested.y` cũng là sửa `a.nested.y`. Dòng hai in `null 10`: giá trị mặc định trong destructuring chỉ áp dụng khi giá trị đọc được đúng bằng `undefined`, còn `null` được coi là giá trị hợp lệ. Dòng ba in `undefined` mà không lỗi: `?.` thấy `profile` là `null` nên short-circuit cả chuỗi, `.first` không bao giờ được đọc.
:::
:::en
The first line prints `1 2`. `x` is a top-level primitive, so `b.x` is independent, but `nested` is copied by reference, so `b.nested` and `a.nested` are the same object and changing `b.nested.y` changes `a.nested.y`. The second prints `null 10`: destructuring defaults only apply when the value read is exactly `undefined`; `null` counts as a real value. The third prints `undefined` without an error: `?.` sees that `profile` is `null` and short-circuits the whole chain, so `.first` is never read.
:::

</details>

<details>
<summary>Q4. const có làm object bất biến không? / Does const make an object immutable?</summary>

:::vi
Không. Biến chứa tham chiếu tới object, và `const` chỉ khóa tham chiếu đó, tức là không cho gán biến sang giá trị khác. Bản thân object trong heap vẫn thêm, sửa, xóa thuộc tính được. Muốn khóa object thì dùng `Object.freeze`: ghi vào sẽ ném lỗi trong strict mode hoặc bị bỏ qua ngoài strict mode. Nhưng freeze chỉ đóng băng cấp đầu, object lồng bên trong là object riêng nên vẫn sửa được. Trong thực tế, bất biến thường đến từ quy ước code, luôn tạo object mới khi cập nhật, cùng với TypeScript `readonly`, chứ không phải từ `const`.
:::
:::en
No. The variable holds a reference to the object, and `const` only locks that reference, i.e. the variable can't be reassigned. The object in the heap can still have properties added, changed or deleted. To lock the object you use `Object.freeze`: writes throw in strict mode or are ignored outside it. But freeze only freezes the top level; nested objects are separate objects and stay mutable. In practice, immutability comes from conventions, always creating new objects when updating, plus TypeScript's `readonly`, not from `const`.
:::

</details>

<details>
<summary>Q5. Viết hàm cập nhật city của user mà không sửa object gốc, và giải thích vì sao React cần điều đó / Write a function that updates a user's city without mutating the original, and explain why React needs this</summary>

```js
function updateCity(user, city) {
  return {
    ...user,
    address: { ...user.address, city },
  }
}

const u1 = { name: 'An', address: { city: 'Hà Nội', zip: '100000' } }
const u2 = updateCity(u1, 'Huế')
// u1.address.city is still 'Hà Nội'; u2.address.zip is kept
```

:::vi
Tôi spread `user` để có object mới ở cấp đầu, rồi spread tiếp `user.address` để có object address mới, chỉ ghi đè `city`. Nếu chỉ spread cấp đầu rồi gán `copy.address.city = ...` thì vẫn sửa vào object address của bản gốc vì hai bên dùng chung tham chiếu. React cần điều này vì nó so sánh state cũ và mới bằng `Object.is`, tức là so tham chiếu. Nếu tôi mutate rồi set lại cùng object, tham chiếu không đổi và React có thể bỏ qua render. Cách trên tạo tham chiếu mới cho các cấp bị thay đổi và giữ nguyên các nhánh khác, nên các component memo chỉ render lại khi phần dữ liệu của chúng thật sự đổi.
:::
:::en
I spread `user` to get a new top-level object, then spread `user.address` to get a new address object, overriding only `city`. If I only spread the top level and then set `copy.address.city = ...`, I'd still be mutating the original's address object, because both share the reference. React needs this because it compares old and new state with `Object.is`, i.e. by reference. If I mutate and set the same object, the reference doesn't change and React may skip rendering. The version above creates new references for the changed levels and keeps the other branches, so memoized components only re-render when their part of the data actually changed.
:::

</details>

<details>
<summary>Q6. Rest và spread khác nhau thế nào? / What's the difference between rest and spread?</summary>

:::vi
Cùng cú pháp ba chấm nhưng ngược chiều nhau. Rest gom nhiều giá trị vào một, xuất hiện ở chỗ khai báo: tham số hàm `...args` hay destructuring `const { a, ...others } = obj`, và luôn phải đứng cuối. Spread trải một mảng hay object ra thành nhiều phần tử, xuất hiện ở chỗ sử dụng: `fn(...args)`, `[...arr]`, `{ ...obj }`. Một khác biệt nữa: spread trong mảng và lời gọi hàm dùng iterator nên cần iterable, còn spread object copy các thuộc tính enumerable của chính object và bỏ qua `null`/`undefined`. Mẹo nhớ: bên trái dấu bằng hoặc trong tham số là rest, bên phải hoặc khi gọi là spread.
:::
:::en
Same three-dot syntax, opposite directions. Rest gathers many values into one and appears where things are declared: function parameters `...args` or destructuring `const { a, ...others } = obj`, and it must come last. Spread expands an array or object into individual items and appears where things are used: `fn(...args)`, `[...arr]`, `{ ...obj }`. Another difference: spread in arrays and calls uses the iterator, so it needs an iterable, while object spread copies the object's own enumerable properties and ignores `null`/`undefined`. A memory trick: on the left of `=` or in parameters it's rest; on the right or in calls it's spread.
:::

</details>

:::vi
## 11. Tóm tắt

- Biến chứa primitive giữ chính giá trị; biến chứa object giữ **tham chiếu**. Gán và truyền object chỉ copy tham chiếu, `===` so sánh tham chiếu.
- Key trong biến thì dùng `obj[key]`; đọc key không tồn tại ra `undefined`, đọc tiếp trên `undefined` mới ném lỗi. `Object.entries`/`fromEntries` để biến đổi object.
- Destructuring là chuỗi phép đọc theo thứ tự; mặc định chỉ áp dụng cho `undefined` và chỉ được tính khi cần; vế phải `null`/`undefined` thì ném lỗi; array pattern dùng iterator.
- Spread/`Object.assign` là shallow copy: object mới ở cấp đầu, object lồng vẫn dùng chung. Deep copy dùng `structuredClone`.
- `?.` short-circuit cả chuỗi khi gặp `null`/`undefined`; `??` chỉ thay `null`/`undefined`, khác `||`.
- `const` khóa biến, `Object.freeze` khóa object nhưng chỉ cấp đầu.
- React so sánh state bằng tham chiếu: cập nhật bất biến, spread từng cấp trên đường đi để có structural sharing.
:::
:::en
## 11. Summary

- A variable holding a primitive holds the value itself; one holding an object holds a **reference**. Assigning and passing objects copies only the reference, and `===` compares references.
- Use `obj[key]` when the key is in a variable; reading a missing key gives `undefined`, and reading further on `undefined` is what throws. Use `Object.entries`/`fromEntries` to transform objects.
- Destructuring is an ordered series of reads; defaults apply only to `undefined` and are evaluated only when needed; a `null`/`undefined` right side throws; array patterns use the iterator.
- Spread/`Object.assign` make shallow copies: a new top level, shared nested objects. Use `structuredClone` for deep copies.
- `?.` short-circuits the whole chain on `null`/`undefined`; `??` only replaces `null`/`undefined`, unlike `||`.
- `const` locks the variable; `Object.freeze` locks the object, but only its top level.
- React compares state by reference: update immutably, spreading each level along the path, to get structural sharing.
:::
