---
title_vi: Kiểu dữ liệu, so sánh == và ===
title_en: Data types, == vs ===
summary_vi: "Vì sao [] == false lại là true, còn NaN không bằng chính nó? Bài này giải thích 8 kiểu dữ liệu của JavaScript, primitive và reference trong bộ nhớ, typeof, truthy/falsy, rồi đi từng bước qua các thuật toán ép kiểu thật sự đằng sau: ToPrimitive, ToNumber, toán tử +, và thuật toán so sánh == của chuẩn ECMAScript."
summary_en: "Why is [] == false true, and why isn't NaN equal to itself? This covers JavaScript's 8 data types, primitives vs references in memory, typeof, truthy/falsy, then walks step by step through the actual coercion algorithms behind them: ToPrimitive, ToNumber, the + operator, and the ECMAScript == comparison algorithm."
tags: javascript, fundamentals, interview
---

:::vi
## 1. Vấn đề

JavaScript là ngôn ngữ **kiểu động** (dynamically typed): biến không gắn với kiểu, **giá trị** mới có kiểu. Cùng một biến có thể chứa số, rồi chứa chuỗi. JavaScript còn **tự ép kiểu** (type coercion) khi bạn trộn các kiểu khác nhau trong một phép toán hoặc so sánh.

Sự linh hoạt này sinh ra những kết quả nổi tiếng:
- `'5' + 1` ra `'51'`, nhưng `'5' - 1` ra `4`.
- `0 == ''` là `true`, `null == 0` là `false`, nhưng `null >= 0` lại là `true`.
- `[] == false` là `true`, nhưng `if ([])` vẫn chạy.
- `NaN === NaN` là `false`.

Trông như ngẫu nhiên, nhưng thực ra mỗi kết quả là đầu ra của một **thuật toán được viết rõ trong chuẩn ECMAScript**. Khi biết các bước của thuật toán, bạn đoán được mọi câu "đoán output" mà không cần học thuộc. Đây là nhóm câu hỏi gần như chắc chắn gặp ở vòng phỏng vấn fresher, vì nó cho thấy bạn hiểu ngôn ngữ hay chỉ copy code.
:::
:::en
## 1. The problem

JavaScript is **dynamically typed**: variables don't have types, **values** do. The same variable can hold a number, then a string. JavaScript also **coerces types automatically** when you mix types in an operation or comparison.

That flexibility produces some famous results:
- `'5' + 1` gives `'51'`, but `'5' - 1` gives `4`.
- `0 == ''` is `true`, `null == 0` is `false`, yet `null >= 0` is `true`.
- `[] == false` is `true`, yet `if ([])` still runs.
- `NaN === NaN` is `false`.

They look random, but each result is the output of an **algorithm written out precisely in the ECMAScript spec**. Once you know the algorithm's steps, you can answer any "predict the output" question without memorizing. This is a near-certain topic in fresher interviews, because it shows whether you understand the language or just copy code.
:::

:::vi
## 2. Tám kiểu dữ liệu

JavaScript có **7 kiểu primitive** và **1 kiểu object**:
:::
:::en
## 2. Eight data types

JavaScript has **7 primitive types** and **1 object type**:
:::

| Kiểu / Type | Ví dụ / Example | Ghi chú / Notes |
|---|---|---|
| `string` | `'hello'`, `` `hi ${name}` `` | Chuỗi bất biến / Immutable text |
| `number` | `42`, `3.14`, `NaN`, `Infinity` | Số thực dấu phẩy động 64-bit, cả số nguyên lẫn thập phân / 64-bit floating point, integers and decimals alike |
| `bigint` | `123n` | Số nguyên lớn tùy ý / Arbitrarily large integers |
| `boolean` | `true`, `false` | |
| `undefined` | `undefined` | Chưa được gán giá trị / Not assigned a value |
| `null` | `null` | Cố ý "không có giá trị" / Intentionally "no value" |
| `symbol` | `Symbol('id')` | Giá trị duy nhất, hay dùng làm key / Unique value, often used as a key |
| `object` | `{}`, `[]`, `function(){}`, `new Date()` | Mọi thứ còn lại / Everything else |

:::vi
Một số điểm cần nắm:
- **Array và function đều là object.** Không có kiểu "array" riêng.
- **`number` chỉ có một kiểu** cho cả số nguyên và thập phân, theo chuẩn dấu phẩy động 64-bit (IEEE 754). Số nguyên chỉ chính xác tới `Number.MAX_SAFE_INTEGER` (2^53 − 1); lớn hơn thì dùng `bigint`. Phần 9 giải thích vì sao `0.1 + 0.2` không bằng `0.3`.
- **`undefined` vs `null`**: `undefined` là "chưa có", do JavaScript tự gán (biến khai báo chưa gán, tham số không truyền, thuộc tính không tồn tại, hàm không `return`). `null` là "không có" do **lập trình viên cố ý** gán.
- **`NaN`** ("Not a Number") thực ra có kiểu `number`. Nó là kết quả của phép toán số không hợp lệ như `Number('abc')` hay `0 / 0`, và là giá trị duy nhất **không bằng chính nó**.
:::
:::en
Key points:
- **Arrays and functions are objects.** There's no separate "array" type.
- **`number` is a single type** for integers and decimals, using 64-bit floating point (IEEE 754). Integers are only exact up to `Number.MAX_SAFE_INTEGER` (2^53 − 1); beyond that, use `bigint`. Section 9 explains why `0.1 + 0.2` isn't `0.3`.
- **`undefined` vs `null`**: `undefined` means "not yet", assigned automatically by JavaScript (declared but unassigned variables, missing parameters, nonexistent properties, functions without `return`). `null` means "nothing", assigned **deliberately by the programmer**.
- **`NaN`** ("Not a Number") actually has type `number`. It results from invalid numeric operations like `Number('abc')` or `0 / 0`, and it's the only value **not equal to itself**.
:::

:::vi
## 3. Primitive và reference: chuyện gì xảy ra trong bộ nhớ

Đây là khác biệt quan trọng nhất của bài, và ảnh hưởng tới React, state, so sánh object sau này.

Hình dung đơn giản: mỗi biến là một **ô nhớ** có tên. Với primitive, ô đó chứa **chính giá trị**. Với object, bản thân object nằm ở một vùng nhớ khác (heap), còn ô của biến chỉ chứa **tham chiếu** (giống một địa chỉ) trỏ tới object đó. (Engine thực tế tối ưu phức tạp hơn, nhưng mô hình này dự đoán đúng hành vi.)

Theo dõi từng dòng của đoạn code ở dưới:
:::
:::en
## 3. Primitives and references: what happens in memory

This is the most important distinction in the article, and it affects React, state and object comparison later on.

A simple mental model: each variable is a named **slot**. For a primitive, the slot holds **the value itself**. For an object, the object lives elsewhere in memory (the heap) and the variable's slot only holds a **reference** (like an address) pointing to it. (Real engines optimize in more complex ways, but this model predicts the behaviour correctly.)

Follow each line of the code below:
:::

```js
let a = 10                    // line 1
let b = a                     // line 2
b = 20                        // line 3
const user = { name: 'An' }   // line 4
const alias = user            // line 5
alias.name = 'Bình'           // line 6
const copy = { name: 'Bình' } // line 7
```

| Sau dòng / After line | `a` | `b` | `user` | `alias` | `copy` | Heap |
|---|---|---|---|---|---|---|
| 1 | 10 | | | | | |
| 2 | 10 | 10 (bản sao / a copy) | | | | |
| 3 | 10 | 20 | | | | |
| 4 | 10 | 20 | → #1 | | | #1 `{ name: 'An' }` |
| 5 | 10 | 20 | → #1 | → #1 (cùng địa chỉ / same address) | | #1 `{ name: 'An' }` |
| 6 | 10 | 20 | → #1 | → #1 | | #1 `{ name: 'Bình' }` |
| 7 | 10 | 20 | → #1 | → #1 | → #2 | #1 `{ name: 'Bình' }`, #2 `{ name: 'Bình' }` |

:::vi
Đọc bảng:
- Dòng 2 sao chép **giá trị** 10, nên đổi `b` ở dòng 3 không ảnh hưởng `a`.
- Dòng 5 sao chép **tham chiếu** #1, nên `user` và `alias` là hai cái tên cho **cùng một object**. Dòng 6 sửa object #1, và `user.name` cũng là `'Bình'`.
- `user === alias` là `true` (cùng #1). `user === copy` là `false` dù nội dung giống hệt, vì #1 và #2 là hai object khác nhau. `===` với object so **địa chỉ**, không so nội dung. Đó cũng là lý do `{} === {}` là `false`.
- Primitive còn **bất biến**: `str.toUpperCase()` luôn trả về chuỗi mới, không sửa chuỗi cũ. Không có cách nào "sửa" số 10 thành 11, chỉ có thể gán giá trị khác vào ô.

**Khi truyền vào hàm**: JavaScript luôn **truyền theo giá trị**, tức sao chép nội dung ô nhớ của đối số vào tham số. Với object, nội dung đó là tham chiếu. Vì vậy hàm có thể **sửa nội dung** object (người gọi thấy thay đổi, vì cùng trỏ #1), nhưng **gán lại** tham số thành object khác chỉ đổi ô nhớ của tham số, không ảnh hưởng biến bên ngoài.

Sơ đồ dưới đây vẽ trạng thái sau dòng 7.
:::
:::en
Reading the table:
- Line 2 copies the **value** 10, so changing `b` on line 3 doesn't affect `a`.
- Line 5 copies the **reference** #1, so `user` and `alias` are two names for **the same object**. Line 6 modifies object #1, and `user.name` is `'Bình'` too.
- `user === alias` is `true` (both #1). `user === copy` is `false` despite identical contents, because #1 and #2 are different objects. `===` on objects compares **addresses**, not contents. That's also why `{} === {}` is `false`.
- Primitives are also **immutable**: `str.toUpperCase()` always returns a new string and never changes the old one. There's no way to "modify" the number 10 into 11; you can only put a different value in the slot.

**When passing to functions**: JavaScript always **passes by value**, i.e. copies the argument slot's contents into the parameter. For objects, those contents are a reference. So a function can **modify the object's contents** (the caller sees it, since both point to #1), but **reassigning** the parameter to another object only changes the parameter's slot and doesn't affect the outer variable.

The diagram below shows the state after line 7.
:::

```mermaid
flowchart LR
    subgraph Slots["Variable slots"]
        A["a = 10"]
        B["b = 20"]
        U["user = ref #1"]
        AL["alias = ref #1"]
        C["copy = ref #2"]
    end
    subgraph Heap["Heap"]
        O1["#1 name Binh"]
        O2["#2 name Binh"]
    end
    U --> O1
    AL --> O1
    C --> O2
```

```js
function rename(obj) {
  obj.name = 'Chi'       // follows the reference: mutates the caller's object #1
  obj = { name: 'Dũng' } // only changes the local parameter's slot
}
rename(user)
console.log(user.name) // 'Chi'
console.log(user === alias, user === copy) // true false
```

:::vi
## 4. typeof và cách kiểm tra kiểu

`typeof` trả về chuỗi tên kiểu, nhưng có hai ngoại lệ phải nhớ:
- `typeof null` là `'object'`. Đây là **lỗi lịch sử** từ phiên bản đầu của JavaScript và không thể sửa vì sẽ làm hỏng code cũ.
- `typeof function(){}` là `'function'`, dù function là object.

Vì `typeof [] === 'object'`, muốn kiểm tra mảng phải dùng `Array.isArray()`. Kiểm tra `null` thì so sánh trực tiếp `value === null`. Kiểm tra `NaN` thì dùng `Number.isNaN()`, không dùng `value === NaN` (luôn `false`). Hàm toàn cục cũ `isNaN()` **ép kiểu trước** (chạy ToNumber, phần 6) nên `isNaN('abc')` cũng ra `true`, dễ gây nhầm.
:::
:::en
## 4. typeof and type checks

`typeof` returns the type's name as a string, with two exceptions to remember:
- `typeof null` is `'object'`. It's a **historical bug** from JavaScript's first version that can't be fixed without breaking old code.
- `typeof function(){}` is `'function'`, even though functions are objects.

Since `typeof [] === 'object'`, check arrays with `Array.isArray()`. Check `null` with `value === null`. Check `NaN` with `Number.isNaN()`, never `value === NaN` (always `false`). The old global `isNaN()` **coerces first** (runs ToNumber, section 6), so `isNaN('abc')` is also `true`, which is misleading.
:::

```js
typeof 'hi'        // 'string'
typeof 42          // 'number'
typeof NaN         // 'number'
typeof 10n         // 'bigint'
typeof true        // 'boolean'
typeof undefined   // 'undefined'
typeof Symbol()    // 'symbol'
typeof null        // 'object'   ⚠️ historical bug
typeof {}          // 'object'
typeof []          // 'object'   ⚠️ use Array.isArray
typeof (() => {})  // 'function'

Array.isArray([])        // true
Number.isNaN(NaN)        // true
Number.isNaN('abc')      // false
isNaN('abc')             // true ⚠️ coerces 'abc' to NaN first
```

:::vi
## 5. Truthy và falsy: ToBoolean

Khi cần một boolean (trong `if`, `while`, `!`, `&&`, `||`, toán tử ba ngôi), JavaScript chạy phép chuyển **ToBoolean**. Đây là phép chuyển đơn giản nhất: chỉ là tra bảng, **không gọi method nào** của object. Chỉ có một danh sách nhỏ giá trị **falsy**:

`false`, `0`, `-0`, `0n`, `''` (chuỗi rỗng), `null`, `undefined`, `NaN`.

**Mọi thứ khác đều truthy**, kể cả `'0'`, `'false'`, `' '` (chuỗi có dấu cách), `[]`, `{}`. Với object, ToBoolean luôn trả `true` mà không nhìn vào bên trong. Mảng rỗng là truthy là bẫy rất hay gặp: `if (items)` không kiểm tra được mảng rỗng, phải dùng `if (items.length > 0)`.

Ghi nhớ điểm này: **ToBoolean khác với `== true`**. `if ([])` dùng ToBoolean (truthy), còn `[] == true` dùng thuật toán `==` ở phần 7, đi qua ToNumber, và cho kết quả hoàn toàn khác.
:::
:::en
## 5. Truthy and falsy: ToBoolean

When a boolean is needed (in `if`, `while`, `!`, `&&`, `||`, the ternary), JavaScript runs **ToBoolean**. It's the simplest conversion: a table lookup that **calls no methods** on objects. There's only a short list of **falsy** values:

`false`, `0`, `-0`, `0n`, `''` (empty string), `null`, `undefined`, `NaN`.

**Everything else is truthy**, including `'0'`, `'false'`, `' '` (a space), `[]`, `{}`. For objects, ToBoolean always returns `true` without looking inside. Empty arrays being truthy is a very common trap: `if (items)` doesn't detect an empty array; use `if (items.length > 0)`.

Remember this: **ToBoolean is not the same as `== true`**. `if ([])` uses ToBoolean (truthy), while `[] == true` uses the `==` algorithm of section 7, goes through ToNumber, and gives a completely different result.
:::

:::vi
## 6. Ba phép chuyển nền tảng: ToPrimitive, ToNumber, ToString

Mọi phép ép kiểu phức tạp đều được ghép từ ba phép chuyển nhỏ.

**ToPrimitive(object, hint)**: biến một object thành primitive. `hint` là gợi ý kiểu mong muốn: `"number"`, `"string"` hoặc `"default"`. Các bước:
1. Nếu giá trị đã là primitive, trả về luôn.
2. Nếu object có method `Symbol.toPrimitive`, gọi nó với hint và dùng kết quả. (Date có method này, nên với hint `"default"` Date ưu tiên chuyển thành chuỗi.)
3. Nếu không, với hint `"number"` hoặc `"default"`: gọi `valueOf()` trước; nếu kết quả là primitive thì dùng, không thì gọi `toString()`. Với hint `"string"`: thứ tự ngược lại, `toString()` trước.
4. Nếu cả hai đều không trả về primitive, ném `TypeError`.

Với object và mảng thông thường, `valueOf()` trả về **chính object đó** (không phải primitive), nên thực tế luôn rơi xuống `toString()`:
:::
:::en
## 6. Three foundational conversions: ToPrimitive, ToNumber, ToString

Every complicated coercion is assembled from three small conversions.

**ToPrimitive(object, hint)**: turns an object into a primitive. The `hint` is the preferred type: `"number"`, `"string"` or `"default"`. The steps:
1. If the value is already a primitive, return it.
2. If the object has a `Symbol.toPrimitive` method, call it with the hint and use the result. (Date has one, so with hint `"default"` a Date prefers becoming a string.)
3. Otherwise, for hint `"number"` or `"default"`: call `valueOf()` first; if it returns a primitive, use it, else call `toString()`. For hint `"string"`: the reverse, `toString()` first.
4. If neither returns a primitive, throw a `TypeError`.

For plain objects and arrays, `valueOf()` returns **the object itself** (not a primitive), so in practice it always falls through to `toString()`:
:::

| Giá trị / Value | `valueOf()` | Primitive? | `toString()` | Kết quả ToPrimitive / Result |
|---|---|---|---|---|
| `[]` | `[]` | không / no | `''` | `''` |
| `[1]` | `[1]` | không / no | `'1'` | `'1'` |
| `[1, 2]` | `[1, 2]` | không / no | `'1,2'` | `'1,2'` |
| `{}` | `{}` | không / no | `'[object Object]'` | `'[object Object]'` |
| `new Date(0)` (hint default) | (bỏ qua, dùng `Symbol.toPrimitive` / skipped, uses `Symbol.toPrimitive`) | | chuỗi ngày / a date string | chuỗi ngày / a date string |

```mermaid
flowchart TD
    A["ToPrimitive(value, hint)"] --> B{"Already a primitive?"}
    B -- "Yes" --> R["Return it"]
    B -- "No" --> C{"Has Symbol.toPrimitive?"}
    C -- "Yes" --> D["Call it with hint, e.g. Date"]
    C -- "No" --> E{"hint is string?"}
    E -- "No, number or default" --> F["Try valueOf, then toString"]
    E -- "Yes" --> G["Try toString, then valueOf"]
    F --> H{"Got a primitive?"}
    G --> H
    D --> H
    H -- "Yes" --> R2["Return that primitive"]
    H -- "No" --> X["Throw TypeError"]
```

:::vi
**ToNumber** biến một giá trị thành số:
- `undefined` → `NaN`; `null` → `0`; `true` → `1`; `false` → `0`.
- String: bỏ khoảng trắng hai đầu; chuỗi rỗng → `0`; chuỗi là một số hợp lệ → số đó (`' 42 '` → `42`, `'0x1A'` → `26`); còn lại → `NaN` (`'42px'` → `NaN`, khác với `parseInt` chỉ đọc phần đầu).
- Object: ToPrimitive với hint `"number"`, rồi ToNumber kết quả. Vì vậy `[]` → `''` → `0`; `[5]` → `'5'` → `5`; `[1, 2]` → `'1,2'` → `NaN`; `{}` → `'[object Object]'` → `NaN`.

**ToString** biến một giá trị thành chuỗi: `null` → `'null'`, `undefined` → `'undefined'`, `true` → `'true'`, số → dạng thập phân (`-0` → `'0'`), object → ToPrimitive với hint `"string"` rồi ToString.

**Toán tử `+`** được định nghĩa như sau:
1. ToPrimitive **cả hai vế** với hint `"default"`.
2. Nếu **một trong hai** kết quả là string: ToString cả hai và **nối chuỗi**.
3. Ngược lại: ToNumber cả hai và **cộng số**.

Các toán tử `-`, `*`, `/`, `%` không có bước 2: luôn ToNumber cả hai vế. Đó là toàn bộ lý do `'5' + 1` là `'51'` còn `'5' - 1` là `4`. Theo dõi vài biểu thức:
:::
:::en
**ToNumber** turns a value into a number:
- `undefined` → `NaN`; `null` → `0`; `true` → `1`; `false` → `0`.
- Strings: trim whitespace; empty → `0`; a valid number → that number (`' 42 '` → `42`, `'0x1A'` → `26`); anything else → `NaN` (`'42px'` → `NaN`, unlike `parseInt`, which reads a prefix).
- Objects: ToPrimitive with hint `"number"`, then ToNumber the result. So `[]` → `''` → `0`; `[5]` → `'5'` → `5`; `[1, 2]` → `'1,2'` → `NaN`; `{}` → `'[object Object]'` → `NaN`.

**ToString** turns a value into a string: `null` → `'null'`, `undefined` → `'undefined'`, `true` → `'true'`, numbers → decimal form (`-0` → `'0'`), objects → ToPrimitive with hint `"string"`, then ToString.

**The `+` operator** is defined like this:
1. ToPrimitive **both sides** with hint `"default"`.
2. If **either** result is a string: ToString both and **concatenate**.
3. Otherwise: ToNumber both and **add**.

The `-`, `*`, `/`, `%` operators have no step 2: they always ToNumber both sides. That's the whole reason `'5' + 1` is `'51'` while `'5' - 1` is `4`. Follow a few expressions:
:::

| Biểu thức / Expression | Sau ToPrimitive / After ToPrimitive | Có string? / Any string? | Thao tác / Operation | Kết quả / Result |
|---|---|---|---|---|
| `'5' + 1` | `'5'`, `1` | có / yes | `'5'` nối / concat `'1'` | `'51'` |
| `'5' - 1` | (không có bước này / no such step) | | `5 - 1` | `4` |
| `1 + 2 + '3'` | trái sang phải / left to right: `1 + 2` trước / first | không / no | `3`, rồi / then `3 + '3'` | `'33'` |
| `true + 1` | `true`, `1` | không / no | `1 + 1` | `2` |
| `[] + []` | `''`, `''` | có / yes | `''` nối / concat `''` | `''` |
| `[] + {}` | `''`, `'[object Object]'` | có / yes | nối / concat | `'[object Object]'` |
| `[1, 2] + 3` | `'1,2'`, `3` | có / yes | `'1,2'` nối / concat `'3'` | `'1,23'` |

:::vi
## 7. Thuật toán so sánh == từng bước

`===` (**strict equality**) không ép kiểu: khác kiểu là `false` ngay; cùng kiểu thì so giá trị (primitive) hoặc tham chiếu (object); riêng `NaN` không bằng gì cả.

`==` (**loose equality**) chạy thuật toán mà chuẩn gọi là **IsLooselyEqual(x, y)**. Rút gọn, các bước theo đúng thứ tự:
1. Nếu `x` và `y` **cùng kiểu**: trả về `x === y`.
2. Nếu một bên là `null` và bên kia là `undefined`: trả về `true`.
3. Nếu một bên là **number**, bên kia là **string**: chuyển string bằng ToNumber, rồi so lại.
4. (BigInt với string: chuyển string thành BigInt rồi so.)
5. Nếu một bên là **boolean**: chuyển boolean bằng ToNumber (`true` → 1, `false` → 0), rồi **chạy lại thuật toán** từ đầu.
6. Nếu một bên là **object**, bên kia là string, number, bigint hoặc symbol: chuyển object bằng ToPrimitive, rồi chạy lại thuật toán.
7. (Number với BigInt: so sánh giá trị toán học.)
8. Mọi trường hợp còn lại: trả về `false`.

Ba hệ quả quan trọng:
- Bước 2 và 8 nghĩa là `null` và `undefined` chỉ `==` với nhau (và với chính chúng). `null == 0` đi qua bước 2 (không khớp), không có bước nào khác áp dụng cho `null`, nên rơi xuống bước 8: `false`.
- Bước 5 đứng **trước** bước 6: boolean luôn bị đổi thành số **trước khi** object bị đổi thành primitive. Đây là lý do so sánh bất kỳ thứ gì với `true`/`false` bằng `==` gần như không bao giờ cho kết quả như trực giác.
- `NaN` ở bước 1 hay bước 3 đều dẫn tới `NaN === ...`, luôn `false`.

Sơ đồ dưới đây vẽ thuật toán; mỗi lần chuyển kiểu thì quay lại đầu.
:::
:::en
## 7. The == comparison algorithm, step by step

`===` (**strict equality**) never coerces: different types are `false` immediately; same type compares values (primitives) or references (objects); `NaN` equals nothing.

`==` (**loose equality**) runs an algorithm the spec calls **IsLooselyEqual(x, y)**. Simplified, the steps in order:
1. If `x` and `y` are the **same type**: return `x === y`.
2. If one is `null` and the other `undefined`: return `true`.
3. If one is a **number** and the other a **string**: convert the string with ToNumber and compare again.
4. (BigInt vs string: convert the string to a BigInt and compare.)
5. If either is a **boolean**: convert it with ToNumber (`true` → 1, `false` → 0), then **run the algorithm again** from the top.
6. If one is an **object** and the other a string, number, bigint or symbol: convert the object with ToPrimitive, then run the algorithm again.
7. (Number vs BigInt: compare mathematical values.)
8. Anything else: return `false`.

Three important consequences:
- Steps 2 and 8 mean `null` and `undefined` only `==` each other (and themselves). `null == 0` passes step 2 (no match), no other step applies to `null`, so it falls to step 8: `false`.
- Step 5 comes **before** step 6: booleans are always turned into numbers **before** objects are turned into primitives. That's why comparing anything to `true`/`false` with `==` almost never matches intuition.
- `NaN` at step 1 or step 3 leads to `NaN === ...`, which is always `false`.

The diagram below draws the algorithm; every conversion loops back to the top.
:::

```mermaid
flowchart TD
    S["x == y"] --> A{"Same type?"}
    A -- "Yes" --> A1["Return x === y"]
    A -- "No" --> B{"null and undefined?"}
    B -- "Yes" --> B1["Return true"]
    B -- "No" --> C{"number and string?"}
    C -- "Yes" --> C1["ToNumber the string"]
    C1 --> S
    C -- "No" --> D{"Either is boolean?"}
    D -- "Yes" --> D1["ToNumber the boolean"]
    D1 --> S
    D -- "No" --> E{"Object vs string, number, bigint or symbol?"}
    E -- "Yes" --> E1["ToPrimitive the object"]
    E1 --> S
    E -- "No" --> F["Return false"]
```

:::vi
Giờ áp dụng thuật toán cho các câu hỏi kinh điển. Mỗi dòng là một lượt chạy thuật toán:
:::
:::en
Now apply the algorithm to the classic questions. Each row is one pass through the algorithm:
:::

| Biểu thức / Expression | Lượt / Pass | Bước áp dụng / Step applied | Biểu thức mới / New expression |
|---|---|---|---|
| `[] == false` | 1 | 5: boolean → number | `[] == 0` |
| | 2 | 6: object → primitive | `'' == 0` |
| | 3 | 3: string → number | `0 == 0` |
| | 4 | 1: cùng kiểu / same type | **`true`** |
| `[] == ![]` | 0 | `![]`: ToBoolean(`[]`) là / is `true`, phủ định / negated | `[] == false` |
| | 1–4 | như trên / as above | **`true`** |
| `[1] == 1` | 1 | 6: `[1]` → `'1'` | `'1' == 1` |
| | 2 | 3: `'1'` → `1` | **`true`** |
| `'' == '0'` | 1 | 1: cùng kiểu string / both strings | `'' === '0'` → **`false`** |
| `0 == ''` | 1 | 3: `''` → `0` | **`true`** |
| `null == 0` | 1 | không bước nào khớp / no step matches | 8 → **`false`** |
| `null == undefined` | 1 | 2 | **`true`** |
| `'true' == true` | 1 | 5: `true` → `1` | `'true' == 1` |
| | 2 | 3: `'true'` → `NaN` | `NaN == 1` → **`false`** |

:::vi
Hai dòng đáng chú ý nhất:
- `[] == ![]` là `true`: vế phải dùng **ToBoolean** (mảng truthy nên `![]` là `false`), còn so sánh dùng **ToNumber**. Hai phép chuyển khác nhau cho hai câu trả lời "ngược nhau" về cùng một mảng.
- `'' == '0'` là `false` trong khi `0 == ''` và `0 == '0'` đều `true`: `==` **không có tính bắc cầu**. Hai chuỗi cùng kiểu nên so trực tiếp ở bước 1, không có ép kiểu nào.

**Còn `null >= 0` thì sao?** Toán tử so sánh `<`, `>`, `<=`, `>=` **không dùng** thuật toán `==`. Chúng chạy ToPrimitive với hint `"number"`; nếu cả hai là string thì so theo thứ tự ký tự, ngược lại thì ToNumber cả hai. `null` thành `0`, nên `null >= 0` là `0 >= 0`, tức `true`. Trong khi `null == 0` là `false` vì bước 8. Cùng một cặp giá trị, hai thuật toán, hai kết quả. (Tương tự, `'10' < '9'` là `true` vì cả hai là string, so ký tự `'1'` với `'9'`.)

**`Object.is(a, b)`** giống `===` trừ hai trường hợp: `Object.is(NaN, NaN)` là `true`, `Object.is(0, -0)` là `false`. React dùng cách so sánh này để quyết định state có thay đổi hay không. Còn `includes` dùng SameValueZero: như `Object.is` nhưng coi `0` và `-0` bằng nhau, nên `[NaN].includes(NaN)` là `true`.
:::
:::en
The two most notable rows:
- `[] == ![]` is `true`: the right side uses **ToBoolean** (arrays are truthy, so `![]` is `false`), while the comparison uses **ToNumber**. Two different conversions give two "opposite" answers about the same array.
- `'' == '0'` is `false` while `0 == ''` and `0 == '0'` are both `true`: `==` **is not transitive**. Two strings are the same type, so step 1 compares them directly with no coercion.

**What about `null >= 0`?** The relational operators `<`, `>`, `<=`, `>=` **don't use** the `==` algorithm. They run ToPrimitive with hint `"number"`; if both are strings they compare character by character, otherwise they ToNumber both. `null` becomes `0`, so `null >= 0` is `0 >= 0`, i.e. `true`. Meanwhile `null == 0` is `false` because of step 8. Same pair of values, two algorithms, two results. (Similarly, `'10' < '9'` is `true` because both are strings, comparing `'1'` with `'9'`.)

**`Object.is(a, b)`** is like `===` except in two cases: `Object.is(NaN, NaN)` is `true`, and `Object.is(0, -0)` is `false`. React uses this comparison to decide whether state changed. `includes` uses SameValueZero: like `Object.is` but treating `0` and `-0` as equal, so `[NaN].includes(NaN)` is `true`.
:::

```js
// + concatenates if a string is involved after ToPrimitive
'5' + 1        // '51'
1 + 2 + '3'    // '33'  — left to right: 3 + '3'
'3' + 1 + 2    // '312'
'5' - 1        // 4
'5' * '2'      // 10
true + 1       // 2
[] + []        // ''
[] + {}        // '[object Object]'

// == coerces step by step, === doesn't
0 == ''              // true  ('' -> 0)
0 == '0'             // true
'' == '0'            // false (both strings, no coercion)
null == undefined    // true
null == 0            // false (null only equals undefined)
null >= 0            // true  ⚠️ relational ops use ToNumber: null -> 0
[] == false          // true  (false -> 0, [] -> '' -> 0)
[1] == 1             // true  ([1] -> '1' -> 1)
NaN == NaN           // false
Object.is(NaN, NaN)  // true

0 === ''             // false
null === undefined   // false

// Explicit conversion: say what you mean
Number('42')         // 42
Number('')           // 0
Number('42px')       // NaN
parseInt('42px', 10) // 42 — parses a prefix
String(123)          // '123'
Boolean('false')     // true ⚠️ non-empty string
!!0                  // false
```

:::vi
## 8. Thực tế: viết code không phụ thuộc vào ép kiểu ngầm

- **Luôn dùng `===` và `!==`**. Hầu hết style guide và cấu hình ESLint phổ biến (rule `eqeqeq`) đều yêu cầu điều này. Lý do không phải "`==` sai", mà vì thuật toán ở phần 7 quá nhiều bước để người đọc code đoán nhanh.
- Ngoại lệ chấp nhận được: `value == null` để kiểm tra **cùng lúc** `null` hoặc `undefined`. Nhờ bước 2 và 8, nó đúng với đúng hai giá trị đó và không gì khác. Một số team cho phép, số khác thích viết rõ `value === null || value === undefined`.
- **Ép kiểu tường minh** khi nhận dữ liệu từ input, URL, localStorage (luôn là string): `Number()`, `parseInt(x, 10)`, `String()`, `Boolean()`. Biết sự khác nhau: `Number('42px')` là `NaN` (cả chuỗi phải là số), còn `parseInt('42px', 10)` là `42` (đọc phần đầu).
- Cẩn thận với `||` cho giá trị mặc định: `||` dùng ToBoolean nên `count || 10` thay cả `0` bằng `10`. Dùng `??` (chỉ thay `null`/`undefined`) khi `0` và `''` là giá trị hợp lệ; xem bài [Object và ES6+](#/frontend/fresher/js-objects-es6).
- So sánh nội dung object/array thì phải tự so từng phần tử hoặc dùng thư viện, vì `===` chỉ so tham chiếu.
- [TypeScript](#/frontend/junior/typescript-basics) bắt được nhiều lỗi kiểu ngay lúc viết code, nhưng không thay đổi hành vi runtime: bạn vẫn cần hiểu những quy tắc này, nhất là với dữ liệu từ bên ngoài.
:::
:::en
## 8. In practice: write code that doesn't depend on implicit coercion

- **Always use `===` and `!==`**. Most style guides and common ESLint configs (the `eqeqeq` rule) require it. Not because "`==` is wrong", but because the section 7 algorithm has too many steps for readers to predict quickly.
- An acceptable exception: `value == null` to check for `null` **or** `undefined` at once. Thanks to steps 2 and 8, it matches exactly those two values and nothing else. Some teams allow it; others prefer `value === null || value === undefined`.
- **Convert explicitly** for data from inputs, URLs and localStorage (always strings): `Number()`, `parseInt(x, 10)`, `String()`, `Boolean()`. Know the difference: `Number('42px')` is `NaN` (the whole string must be numeric), while `parseInt('42px', 10)` is `42` (it reads a prefix).
- Beware `||` for defaults: `||` uses ToBoolean, so `count || 10` replaces `0` with `10` too. Use `??` (which only replaces `null`/`undefined`) when `0` and `''` are valid; see [Objects and ES6+](#/frontend/fresher/js-objects-es6).
- To compare object/array contents, compare element by element or use a library, since `===` only compares references.
- [TypeScript](#/frontend/junior/typescript-basics) catches many type errors as you write, but doesn't change runtime behaviour: you still need these rules, especially for external data.
:::

:::vi
## 9. Vì sao 0.1 + 0.2 !== 0.3

`number` lưu theo dấu phẩy động nhị phân 64-bit. Số được biểu diễn dưới dạng tổng các lũy thừa của 2 (1/2, 1/4, 1/8...). Một số như 0,5 = 1/2 biểu diễn chính xác; nhưng 0,1 trong hệ nhị phân là một dãy **vô hạn tuần hoàn** (0,0001100110011...), giống như 1/3 = 0,333... trong hệ thập phân. Máy phải cắt bớt ở một số bit nhất định, nên giá trị lưu thực sự của `0.1` là một số **rất gần** 0,1 nhưng không bằng. Tương tự với `0.2`. Cộng hai số đã làm tròn cho kết quả `0.30000000000000004`, trong khi `0.3` được làm tròn về một số hơi khác. Hai số đó không bằng nhau, nên `===` trả `false`.

Đây không phải lỗi riêng của JavaScript: mọi ngôn ngữ dùng số dấu phẩy động chuẩn IEEE 754 (Java `double`, Python `float`...) đều cho kết quả này. Cách xử lý:
- So sánh với sai số: `Math.abs(a - b) < Number.EPSILON` cho các số cỡ quanh 1 (với số lớn hơn cần sai số tương đối lớn hơn).
- **Tiền tệ**: lưu theo đơn vị nhỏ nhất (đồng, cent) dưới dạng số nguyên, chỉ định dạng khi hiển thị (`Intl.NumberFormat`).
- Hiển thị: `(0.1 + 0.2).toFixed(2)` trả về chuỗi `'0.30'`.
:::
:::en
## 9. Why 0.1 + 0.2 !== 0.3

`number` is stored as 64-bit binary floating point. Numbers are represented as sums of powers of 2 (1/2, 1/4, 1/8...). A number like 0.5 = 1/2 is exact; but 0.1 in binary is an **infinite repeating** sequence (0.0001100110011...), like 1/3 = 0.333... in decimal. The machine must cut it off after a fixed number of bits, so the value actually stored for `0.1` is **very close** to 0.1 but not equal. Same for `0.2`. Adding two rounded numbers gives `0.30000000000000004`, while `0.3` rounds to a slightly different number. They're not equal, so `===` returns `false`.

This isn't specific to JavaScript: every language using standard IEEE 754 floating point (Java `double`, Python `float`...) gives the same result. How to handle it:
- Compare with a tolerance: `Math.abs(a - b) < Number.EPSILON` for numbers around 1 (larger numbers need a larger, relative tolerance).
- **Money**: store the smallest unit (đồng, cents) as integers and format only for display (`Intl.NumberFormat`).
- Display: `(0.1 + 0.2).toFixed(2)` returns the string `'0.30'`.
:::

:::vi
## 10. Lỗi hay gặp

- `if (arr)` để kiểm tra mảng rỗng (mảng rỗng là truthy).
- Cộng giá trị từ `<input>` mà quên chuyển sang number: `'1' + '2'` ra `'12'`.
- Dùng `typeof x === 'object'` để kiểm tra object, quên mất `null` và array.
- So sánh `x === NaN` thay vì `Number.isNaN(x)`; dùng `isNaN` toàn cục với chuỗi.
- So sánh với boolean bằng `==` (`if (value == true)`), bị bước 5 đổi boolean thành số.
- Nghĩ `==` có tính bắc cầu.
- So sánh số thập phân trực tiếp: `0.1 + 0.2 === 0.3` là `false`.
- `parseInt` không truyền radix, hoặc dùng `parseInt` cho số thập phân; dùng `||` khi `0` là giá trị hợp lệ.
- Gán object cho biến khác rồi sửa, tưởng là đang sửa một bản sao.
:::
:::en
## 10. Common mistakes

- `if (arr)` to check for an empty array (empty arrays are truthy).
- Adding values from `<input>` without converting: `'1' + '2'` gives `'12'`.
- Using `typeof x === 'object'` to detect objects, forgetting `null` and arrays.
- Comparing `x === NaN` instead of `Number.isNaN(x)`; using the global `isNaN` on strings.
- Comparing with booleans using `==` (`if (value == true)`), where step 5 turns the boolean into a number.
- Assuming `==` is transitive.
- Comparing decimals directly: `0.1 + 0.2 === 0.3` is `false`.
- `parseInt` without a radix, or for decimals; using `||` when `0` is valid.
- Assigning an object to another variable and mutating it, thinking it's a copy.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. JavaScript có những kiểu dữ liệu nào? Primitive và object khác nhau thế nào? / What data types does JavaScript have, and how do primitives differ from objects?</summary>

:::vi
Có tám kiểu: bảy primitive là string, number, bigint, boolean, undefined, null, symbol; và object. Array, function, Date đều là object. Biến primitive chứa chính giá trị, gán sang biến khác là sao chép giá trị, và primitive bất biến. Biến object chỉ chứa tham chiếu tới object nằm trong heap, nên gán sang biến khác thì hai biến cùng trỏ một object, sửa qua biến này thì biến kia thấy. `===` với object so tham chiếu, nên hai object cùng nội dung vẫn không bằng nhau. Một điểm hay hỏi là `typeof null` trả về `'object'`, đây là lỗi lịch sử của ngôn ngữ.
:::
:::en
There are eight: seven primitives, string, number, bigint, boolean, undefined, null, symbol; and object. Arrays, functions and Dates are objects. A primitive variable holds the value itself, assignment copies the value, and primitives are immutable. An object variable only holds a reference to an object on the heap, so assigning it to another variable makes both point to one object, and changes through one are visible through the other. `===` on objects compares references, so two objects with identical contents aren't equal. A common follow-up: `typeof null` returns `'object'`, a historical bug in the language.
:::

</details>

<details>
<summary>Q2. == và === khác nhau thế nào? Bạn dùng cái nào? / What's the difference between == and ===, and which do you use?</summary>

:::vi
`===` không ép kiểu: khác kiểu là false ngay, cùng kiểu thì so giá trị hoặc tham chiếu. `==` chạy thuật toán IsLooselyEqual: cùng kiểu thì như `===`; null và undefined bằng nhau và không bằng gì khác; number với string thì đổi string sang số; có boolean thì đổi boolean sang số trước; object với primitive thì đổi object bằng ToPrimitive; mỗi lần đổi lại chạy lại từ đầu. Vì nhiều bước như vậy nên kết quả khó đoán, như `[] == false` là true. Tôi luôn dùng `===` và bật rule `eqeqeq`; ngoại lệ duy nhất tôi thấy chấp nhận được là `x == null` để bắt cả null lẫn undefined, nếu team đồng ý.
:::
:::en
`===` never coerces: different types are false immediately, same types compare values or references. `==` runs IsLooselyEqual: same type behaves like `===`; null and undefined equal each other and nothing else; number vs string converts the string to a number; a boolean is converted to a number first; object vs primitive converts the object with ToPrimitive; each conversion restarts the algorithm. With that many steps, results are hard to predict, like `[] == false` being true. I always use `===` and enable `eqeqeq`; the only exception I find acceptable is `x == null` to catch both null and undefined, if the team agrees.
:::

</details>

<details>
<summary>Q3. Đoán output / Predict the output</summary>

```js
console.log(1 + '2' + 3)
console.log(1 + 2 + '3')
console.log('10' - '4')
console.log([] == ![])
console.log(null == 0, null >= 0)
```

:::vi
- `'123'`: `1 + '2'` có string nên nối thành `'12'`, rồi `'12' + 3` nối tiếp.
- `'33'`: tính từ trái sang, `1 + 2 = 3` là phép cộng số, rồi `3 + '3'` có string nên nối.
- `6`: toán tử `-` luôn ToNumber cả hai vế.
- `true`: `![]` là `false` vì ToBoolean của mảng là true. Sau đó `[] == false`: boolean đổi thành 0, `[]` qua ToPrimitive thành `''`, `''` đổi thành 0, nên `0 == 0`.
- `false true`: với `==`, null chỉ bằng undefined nên rơi xuống bước cuối trả false. Nhưng `>=` không dùng thuật toán `==`, nó ToNumber cả hai, null thành 0, nên `0 >= 0` là true.
:::
:::en
- `'123'`: `1 + '2'` involves a string so it concatenates to `'12'`, then `'12' + 3` concatenates again.
- `'33'`: left to right, `1 + 2 = 3` is numeric addition, then `3 + '3'` involves a string so it concatenates.
- `6`: `-` always ToNumbers both sides.
- `true`: `![]` is `false` because ToBoolean of an array is true. Then `[] == false`: the boolean becomes 0, `[]` goes through ToPrimitive to `''`, `''` becomes 0, so `0 == 0`.
- `false true`: with `==`, null only equals undefined, so it falls to the last step and returns false. But `>=` doesn't use the `==` algorithm; it ToNumbers both, null becomes 0, so `0 >= 0` is true.
:::

</details>

<details>
<summary>Q4. Giải thích vì sao [] + {} ra '[object Object]'. / Explain why [] + {} gives '[object Object]'.</summary>

:::vi
Toán tử `+` trước hết chạy ToPrimitive cả hai vế với hint default. Với mảng và object thường, `valueOf()` trả về chính object, không phải primitive, nên chuyển sang `toString()`: mảng rỗng thành chuỗi rỗng, object thành `'[object Object]'`. Sau bước đó có ít nhất một vế là string, nên `+` nối chuỗi thay vì cộng số: `''` nối `'[object Object]'`. Tương tự `[1, 2] + 3` ra `'1,23'` vì mảng thành `'1,2'`.
:::
:::en
The `+` operator first runs ToPrimitive on both sides with hint default. For plain arrays and objects, `valueOf()` returns the object itself, not a primitive, so it falls through to `toString()`: the empty array becomes an empty string, the object becomes `'[object Object]'`. After that at least one side is a string, so `+` concatenates instead of adding: `''` joined with `'[object Object]'`. Likewise `[1, 2] + 3` gives `'1,23'` because the array becomes `'1,2'`.
:::

</details>

<details>
<summary>Q5. null và undefined khác nhau thế nào? / What's the difference between null and undefined?</summary>

:::vi
`undefined` nghĩa là chưa có giá trị, do JavaScript tự gán: biến khai báo mà chưa gán, tham số không được truyền, truy cập thuộc tính không tồn tại, hay hàm không return. `null` là giá trị lập trình viên cố ý gán để nói "không có gì", ví dụ chưa chọn user nào. `typeof undefined` là `'undefined'`, còn `typeof null` là `'object'` do lỗi lịch sử. `null == undefined` là true theo một bước riêng của thuật toán `==`, nhưng `null === undefined` là false. Khi chuyển sang số, null thành 0 còn undefined thành NaN, nên `null + 1` là 1 còn `undefined + 1` là NaN.
:::
:::en
`undefined` means no value yet, assigned automatically by JavaScript: declared but unassigned variables, missing parameters, nonexistent properties, functions without return. `null` is a value the programmer deliberately assigns to mean "nothing", e.g. no user selected yet. `typeof undefined` is `'undefined'`, while `typeof null` is `'object'` due to a historical bug. `null == undefined` is true by a dedicated step of the `==` algorithm, but `null === undefined` is false. Converted to numbers, null becomes 0 and undefined becomes NaN, so `null + 1` is 1 and `undefined + 1` is NaN.
:::

</details>

<details>
<summary>Q6. Kể các giá trị falsy. Vì sao 0.1 + 0.2 !== 0.3? / List the falsy values. Why is 0.1 + 0.2 !== 0.3?</summary>

:::vi
Falsy gồm `false`, `0`, `-0`, `0n`, chuỗi rỗng, `null`, `undefined` và `NaN`. Mọi giá trị khác đều truthy, kể cả `[]`, `{}`, chuỗi `'0'` hay `'false'`, nên kiểm tra mảng rỗng tôi dùng `arr.length === 0`. Còn 0.1 + 0.2: number là dấu phẩy động nhị phân 64-bit, và 0.1, 0.2 là dãy nhị phân vô hạn tuần hoàn nên bị làm tròn khi lưu; tổng của hai số đã làm tròn là `0.30000000000000004`, khác với giá trị làm tròn của 0.3. Tôi so sánh bằng sai số như `Math.abs(a - b) < Number.EPSILON` cho số nhỏ, và với tiền tệ thì lưu đơn vị nhỏ nhất dưới dạng số nguyên.
:::
:::en
Falsy values are `false`, `0`, `-0`, `0n`, the empty string, `null`, `undefined` and `NaN`. Everything else is truthy, including `[]`, `{}`, `'0'` and `'false'`, so I check empty arrays with `arr.length === 0`. As for 0.1 + 0.2: numbers are 64-bit binary floating point, and 0.1 and 0.2 are infinite repeating binary fractions, rounded when stored; the sum of two rounded numbers is `0.30000000000000004`, which differs from the rounded value of 0.3. I compare with a tolerance like `Math.abs(a - b) < Number.EPSILON` for small numbers, and store money as integers in the smallest unit.
:::

</details>

:::vi
## 12. Tóm tắt

- 7 primitive (string, number, bigint, boolean, undefined, null, symbol) + object; `typeof null === 'object'`, dùng `Array.isArray`, `Number.isNaN`.
- Primitive: ô biến chứa giá trị, sao chép theo giá trị. Object: ô biến chứa tham chiếu tới heap; `===` so tham chiếu; hàm sửa được nội dung object nhưng gán lại tham số thì không ảnh hưởng bên ngoài.
- ToBoolean chỉ tra bảng 8 giá trị falsy; `[]` và `{}` truthy. ToPrimitive gọi `valueOf` rồi `toString`; ToNumber: `''` → 0, `null` → 0, `undefined` → NaN.
- `+`: ToPrimitive hai vế, có string thì nối chuỗi, không thì cộng số; `-`, `*`, `/` luôn ToNumber.
- `==`: cùng kiểu → `===`; null/undefined chỉ bằng nhau; number vs string → số; boolean → số trước; object → primitive; không bắc cầu. `<`, `>=` dùng thuật toán khác (ToNumber).
- Luôn dùng `===`; ép kiểu tường minh; `??` thay `||` khi 0 và `''` hợp lệ; số thập phân so bằng sai số, tiền lưu số nguyên.
:::
:::en
## 12. Summary

- 7 primitives (string, number, bigint, boolean, undefined, null, symbol) + object; `typeof null === 'object'`, use `Array.isArray`, `Number.isNaN`.
- Primitives: the slot holds the value, copied by value. Objects: the slot holds a heap reference; `===` compares references; functions can mutate an object's contents, but reassigning a parameter doesn't affect the outside.
- ToBoolean is a lookup of 8 falsy values; `[]` and `{}` are truthy. ToPrimitive calls `valueOf` then `toString`; ToNumber: `''` → 0, `null` → 0, `undefined` → NaN.
- `+`: ToPrimitive both sides, concatenate if any is a string, otherwise add; `-`, `*`, `/` always ToNumber.
- `==`: same type → `===`; null/undefined only equal each other; number vs string → number; boolean → number first; object → primitive; not transitive. `<`, `>=` use a different algorithm (ToNumber).
- Always use `===`; convert explicitly; `??` instead of `||` when 0 and `''` are valid; compare decimals with a tolerance, store money as integers.
:::
