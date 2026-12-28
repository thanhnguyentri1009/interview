---
title_vi: "Hàm và array methods: map, filter, reduce"
title_en: "Functions and array methods: map, filter, reduce"
summary_vi: Hàm trong JavaScript là giá trị, có thể truyền đi như dữ liệu. Bài này giải thích các cách khai báo hàm, higher-order function, và mổ xẻ từng bước cách map, filter, reduce, find, some, sort thực sự duyệt mảng - kèm bảng trạng thái sau mỗi vòng lặp, tự viết lại map và reduce, và những bẫy như sort() mặc định hay map(parseInt).
summary_en: In JavaScript, functions are values you can pass around like data. This covers ways to declare functions and higher-order functions, then takes apart step by step how map, filter, reduce, find, some and sort actually iterate - with state tables after each iteration, hand-written map and reduce, and traps like the default sort() and map(parseInt).
tags: javascript, functions, arrays, fundamentals, interview
---

:::vi
## 1. Vấn đề

Xử lý danh sách là việc frontend làm suốt ngày: lọc sản phẩm còn hàng, đổi dữ liệu API sang dạng cần hiển thị, tính tổng giỏ hàng, tìm user theo id, render danh sách trong React. Viết tất cả bằng vòng `for` thì được, nhưng code dài, phải tự quản lý biến đếm, mảng tạm, và rất dễ vô tình sửa mảng gốc.

Các **array method** như `map`, `filter`, `reduce` giúp diễn đạt **ý định** thay vì **cách làm**: "lấy những sản phẩm còn hàng" thay vì "tạo mảng rỗng, chạy i từ 0, nếu ... thì push". Nhưng bên trong, chúng vẫn **là một vòng lặp**. Khi bạn hiểu vòng lặp đó chạy thế nào, truyền gì cho callback, và trả về gì, những câu hỏi "đoán output" trong phỏng vấn trở nên dễ, và bạn tránh được các bẫy như `map(parseInt)` hay quên `return` trong `reduce`.

Chúng hoạt động được là nhờ một đặc điểm của JavaScript: **hàm là giá trị**, có thể truyền vào hàm khác. Vì vậy bài này đi từ hàm trước, rồi tới array methods.
:::
:::en
## 1. The problem

Processing lists is what frontend code does all day: filter products in stock, reshape API data for display, total a cart, find a user by id, render lists in React. You can write it all with `for` loops, but the code gets long, you manage counters and temporary arrays yourself, and it's easy to mutate the original array by accident.

**Array methods** like `map`, `filter` and `reduce` let you express **intent** rather than **mechanics**: "take the products in stock" instead of "create an empty array, run i from 0, if ... then push". But underneath, they **are still a loop**. Once you understand how that loop runs, what it passes to the callback and what it returns, "predict the output" interview questions become easy, and you avoid traps like `map(parseInt)` or forgetting `return` in `reduce`.

They work thanks to one JavaScript trait: **functions are values** you can pass into other functions. So this article covers functions first, then array methods.
:::

:::vi
## 2. Các cách khai báo hàm

**Function declaration**: `function add(a, b) { return a + b }`. Được **hoisting toàn bộ**, gọi được cả trước dòng khai báo (xem [scope và hoisting](#/frontend/fresher/js-scope-hoisting)).

**Function expression**: `const add = function (a, b) { return a + b }`. Hàm là một giá trị gán vào biến; chỉ dùng được sau dòng gán.

**Arrow function**: `const add = (a, b) => a + b`. Cú pháp ngắn gọn, và có những khác biệt quan trọng:
- Một tham số thì bỏ được ngoặc: `x => x * 2`. Thân là một biểu thức thì **tự động return**, không cần `return` và `{}`.
- Có `{}` thì đó là **thân hàm**, phải viết `return` tường minh; không viết thì hàm trả về `undefined`.
- Trả về object literal phải bọc ngoặc tròn: `() => ({ id: 1 })`. Viết `() => { id: 1 }` thì `{}` bị hiểu là thân hàm (và `id:` là một label), kết quả là `undefined`.
- **Không có `this` riêng**: lấy `this` từ phạm vi bao quanh. Đây là lý do arrow function hợp với callback nhưng không hợp làm method của object. Chi tiết ở bài [Closure và this](#/frontend/junior/closure-this).
- Không có `arguments` riêng, không dùng được với `new`.

**Tham số:**
- **Default parameter**: `function greet(name = 'bạn')`. Giá trị mặc định chỉ dùng khi đối số là `undefined` (không truyền hoặc truyền `undefined`), **không** áp dụng khi truyền `null`.
- **Rest parameter**: `function sum(...nums)` gom mọi đối số còn lại thành một **mảng thật**, thay cho `arguments` kiểu cũ.
- JavaScript **không kiểm tra số lượng đối số**: truyền thừa thì phần thừa bị bỏ qua (trừ khi hàm đọc chúng), truyền thiếu thì tham số thiếu là `undefined`. Chi tiết này chính là gốc của bẫy `map(parseInt)` ở phần 7.
:::
:::en
## 2. Ways to declare functions

**Function declaration**: `function add(a, b) { return a + b }`. **Fully hoisted**, callable even before the line it's declared on (see [scope and hoisting](#/frontend/fresher/js-scope-hoisting)).

**Function expression**: `const add = function (a, b) { return a + b }`. The function is a value assigned to a variable; usable only after the assignment.

**Arrow function**: `const add = (a, b) => a + b`. A shorter syntax with important differences:
- With one parameter you can drop the parentheses: `x => x * 2`. If the body is a single expression it **returns implicitly**, no `return` or `{}` needed.
- With `{}` it's a **function body** and you must write `return` explicitly; otherwise the function returns `undefined`.
- To return an object literal, wrap it in parentheses: `() => ({ id: 1 })`. Writing `() => { id: 1 }` makes `{}` a function body (and `id:` a label), so the result is `undefined`.
- **No own `this`**: it takes `this` from the surrounding scope. That's why arrows suit callbacks but not object methods. Details in [Closures and this](#/frontend/junior/closure-this).
- No own `arguments`, and can't be used with `new`.

**Parameters:**
- **Default parameters**: `function greet(name = 'friend')`. The default only applies when the argument is `undefined` (omitted or passed `undefined`), **not** when passing `null`.
- **Rest parameters**: `function sum(...nums)` collects remaining arguments into a **real array**, replacing the old `arguments`.
- JavaScript **doesn't check argument counts**: extra arguments are ignored (unless the function reads them), missing ones are `undefined`. This detail is the root of the `map(parseInt)` trap in section 7.
:::

```js
// Declaration — hoisted
console.log(square(3)) // 9
function square(n) {
  return n * n
}

// Arrow — implicit return
const double = (n) => n * 2
const toUser = (name) => ({ name, createdAt: Date.now() }) // wrap object in ()

// Default and rest parameters
function greet(name = 'friend', ...tags) {
  return `Hi ${name} [${tags.join(', ')}]`
}
greet()               // 'Hi friend []'
greet(undefined, 'a') // 'Hi friend [a]'
greet(null)           // 'Hi null []' — null does not trigger the default
```

:::vi
## 3. Hàm là giá trị: higher-order function

JavaScript coi hàm là **first-class value** (giá trị hạng nhất): một hàm là một **object** trong bộ nhớ, và tên hàm chỉ là một biến **tham chiếu** tới object đó. Vì vậy hàm có thể gán vào biến khác, truyền làm đối số, trả về từ hàm khác, lưu trong mảng hay object.

- **Callback**: hàm được truyền vào hàm khác để **hàm kia** gọi sau. `button.addEventListener('click', handleClick)` hay `items.map(formatItem)`.
- **Higher-order function** (hàm bậc cao): hàm **nhận** hàm làm đối số hoặc **trả về** một hàm. `map`, `filter`, `reduce`, `setTimeout`, `addEventListener` đều là higher-order function.

Điểm mấu chốt về quyền điều khiển: khi bạn viết `items.map(formatItem)`, **bạn không gọi** `formatItem`. Bạn trao nó cho `map`, và `map` quyết định gọi nó bao nhiêu lần, với đối số gì, và làm gì với kết quả. Vì vậy phải biết `map` truyền gì vào (phần 4), nếu không callback có thể nhận những đối số nó không ngờ tới.

Lưu ý: `items.map(format)` là truyền hàm; `items.map(format())` là **gọi** hàm ngay và truyền **kết quả** của nó, một lỗi rất hay gặp.

Một khái niệm đi kèm là **pure function** (hàm thuần): với cùng đầu vào luôn trả về cùng đầu ra, và **không gây side effect** (không sửa biến bên ngoài, không gọi API, không sửa đối số). Callback truyền vào `map`, `filter` nên là pure: dễ đoán, dễ test, và React cũng dựa trên giả định này.
:::
:::en
## 3. Functions are values: higher-order functions

JavaScript treats functions as **first-class values**: a function is an **object** in memory, and its name is just a variable **referencing** that object. So a function can be assigned to another variable, passed as an argument, returned from another function, stored in arrays or objects.

- **Callback**: a function passed to another function for **that function** to call later. `button.addEventListener('click', handleClick)` or `items.map(formatItem)`.
- **Higher-order function**: a function that **takes** a function as an argument or **returns** one. `map`, `filter`, `reduce`, `setTimeout`, `addEventListener` are all higher-order functions.

The key point about control: when you write `items.map(formatItem)`, **you don't call** `formatItem`. You hand it to `map`, and `map` decides how many times to call it, with which arguments, and what to do with the result. So you must know what `map` passes in (section 4), or the callback may receive arguments it doesn't expect.

Note: `items.map(format)` passes the function; `items.map(format())` **calls** it immediately and passes its **result**, a very common mistake.

A related concept is the **pure function**: same input always gives the same output, and **no side effects** (no mutating outer variables, no API calls, no mutating arguments). Callbacks given to `map` and `filter` should be pure: predictable, testable, and React relies on this assumption too.
:::

```js
// A higher-order function that returns a function
function multiplyBy(factor) {
  return (n) => n * factor
}
const triple = multiplyBy(3)
triple(5) // 15

// Pure vs impure
const addTax = (price) => price * 1.1          // ✅ pure
let total = 0
const addToTotal = (price) => (total += price) // ❌ side effect on outer variable
```

:::vi
## 4. map và filter từ bên trong

Chuẩn ECMAScript mô tả `map` như một thuật toán. Rút gọn lại, khi gọi `arr.map(callback)`:

1. Đọc `arr.length` **một lần**, lưu vào `len`.
2. Tạo một **mảng mới** `A` có độ dài `len`.
3. Cho `k` chạy từ `0` tới `len - 1`:
   1. Nếu vị trí `k` **tồn tại** trong mảng (không phải "lỗ" trong mảng thưa), gọi `callback(arr[k], k, arr)`.
   2. Lấy **giá trị trả về** của callback, gán vào `A[k]`.
4. Trả về `A`. Mảng gốc không bị đụng tới (trừ khi chính callback sửa nó).

Ba hệ quả quan trọng:
- Callback luôn nhận **ba đối số**: phần tử, chỉ số, và cả mảng. Bạn thường chỉ khai báo tham số đầu, phần còn lại bị bỏ qua, nhưng chúng **vẫn được truyền**.
- Mảng kết quả luôn **cùng độ dài** với mảng gốc. Nếu callback không `return`, phần tử đó là `undefined`, không bị bỏ đi.
- Độ dài được chốt ở bước 1: `push` thêm phần tử trong lúc `map` chạy không làm vòng lặp dài thêm.

`filter` gần như giống hệt, khác ở bước 3.2: nếu giá trị trả về là **truthy** thì `push` **phần tử gốc** (không phải giá trị trả về) vào mảng mới; nếu falsy thì bỏ qua. Vì vậy mảng kết quả có thể ngắn hơn, và callback chỉ cần trả về true/false.

Theo dõi `prices.map((p) => p * 1.1)` với `prices = [100, 250, 40]`:
:::
:::en
## 4. map and filter from the inside

The ECMAScript spec describes `map` as an algorithm. Simplified, when you call `arr.map(callback)`:

1. Read `arr.length` **once** and store it in `len`.
2. Create a **new array** `A` of length `len`.
3. For `k` from `0` to `len - 1`:
   1. If index `k` **exists** in the array (not a "hole" in a sparse array), call `callback(arr[k], k, arr)`.
   2. Take the callback's **return value** and store it in `A[k]`.
4. Return `A`. The original array is untouched (unless the callback itself mutates it).

Three important consequences:
- The callback always receives **three arguments**: the element, the index, and the whole array. You usually declare only the first and ignore the rest, but they **are still passed**.
- The result always has the **same length** as the original. If the callback doesn't `return`, that slot is `undefined`; it isn't dropped.
- The length is fixed in step 1: `push`ing elements while `map` runs doesn't extend the loop.

`filter` is almost identical, differing in step 3.2: if the return value is **truthy**, it pushes **the original element** (not the return value) into the new array; if falsy, it skips it. So the result can be shorter, and the callback only needs to return true/false.

Follow `prices.map((p) => p * 1.1)` with `prices = [100, 250, 40]`:
:::

| Vòng / Iteration | `k` | Callback nhận / Callback receives | Trả về / Returns | Mảng kết quả sau vòng / Result after |
|---|---|---|---|---|
| (bắt đầu / start) | | | | `[ , , ]` (len = 3) |
| 1 | 0 | `(100, 0, prices)` | 110 | `[110, , ]` |
| 2 | 1 | `(250, 1, prices)` | 275 | `[110, 275, ]` |
| 3 | 2 | `(40, 2, prices)` | 44 | `[110, 275, 44]` |

:::vi
Và `products.filter((p) => p.stock > 0)` với ba sản phẩm (tồn kho 5, 0, 2):
:::
:::en
And `products.filter((p) => p.stock > 0)` with three products (stock 5, 0, 2):
:::

| Vòng / Iteration | Phần tử / Element | `p.stock > 0` | Hành động / Action | Mảng kết quả / Result |
|---|---|---|---|---|
| 1 | Keyboard (5) | true | giữ phần tử gốc / keep original element | `[Keyboard]` |
| 2 | Mouse (0) | false | bỏ qua / skip | `[Keyboard]` |
| 3 | Monitor (2) | true | giữ / keep | `[Keyboard, Monitor]` |

:::vi
Lưu ý quan trọng: mảng kết quả chứa **cùng các object** với mảng gốc (cùng tham chiếu), không phải bản sao. `filter` và `map` tạo mảng mới, nhưng nếu callback sửa `p.stock = 0` thì object trong mảng gốc cũng bị sửa. Đây là nguồn bug phổ biến trong React (phần 8).

Sơ đồ dưới đây là vòng lặp chung của `map` và `filter`, chỉ khác nhau ở bước xử lý giá trị trả về.
:::
:::en
Important: the result array holds **the same objects** as the original (same references), not copies. `filter` and `map` create a new array, but if the callback does `p.stock = 0`, the object in the original array changes too. This is a common source of React bugs (section 8).

The diagram below is the shared loop of `map` and `filter`; they differ only in how the return value is handled.
:::

```mermaid
flowchart TD
    A["Read length once, create new array"] --> B["k = 0"]
    B --> C{"k less than length?"}
    C -- "No" --> Z["Return the new array"]
    C -- "Yes" --> D{"Index k exists, not a hole?"}
    D -- "No" --> I["k = k + 1"]
    D -- "Yes" --> E["result = callback(element, k, array)"]
    E --> F{"Which method?"}
    F -- "map" --> G["new array at k = result"]
    F -- "filter" --> H{"result truthy?"}
    H -- "Yes" --> H1["push the original element"]
    H -- "No" --> I
    G --> I
    H1 --> I
    I --> C
```

```js
// Hand-written versions: the real ones follow the same idea (plus edge cases)
function myMap(arr, callback) {
  const len = arr.length                 // step 1: length read once
  const result = new Array(len)          // step 2
  for (let k = 0; k < len; k++) {
    if (k in arr) {                      // skip holes in sparse arrays
      result[k] = callback(arr[k], k, arr) // three arguments, always
    }
  }
  return result
}

function myFilter(arr, callback) {
  const result = []
  for (let k = 0; k < arr.length; k++) {
    if (k in arr && callback(arr[k], k, arr)) result.push(arr[k]) // push the ELEMENT
  }
  return result
}
```

:::vi
## 5. reduce từ bên trong: accumulator đi qua từng vòng

`reduce` gộp cả mảng thành **một giá trị** bất kỳ: số, chuỗi, object, mảng. Thuật toán khi gọi `arr.reduce(callback, initialValue)`:

1. Nếu có `initialValue`: đặt `acc = initialValue`, bắt đầu từ `k = 0`.
2. Nếu **không** có `initialValue`: lấy phần tử đầu tiên làm `acc`, bắt đầu từ `k = 1`. Nếu mảng rỗng, không có phần tử nào để lấy, nên **ném TypeError**.
3. Với mỗi `k`: `acc = callback(acc, arr[k], k, arr)`. Giá trị callback **trả về** trở thành `acc` cho vòng sau.
4. Hết mảng, trả về `acc`.

Bước 3 là chỗ người mới hay sai: `reduce` không tự "giữ" accumulator. Nếu callback quên `return`, vòng sau nhận `acc = undefined`.

Tính tổng giỏ hàng: `cart.reduce((sum, item) => sum + item.price * item.qty, 0)` với ba món:
:::
:::en
## 5. reduce from the inside: the accumulator travels through each iteration

`reduce` folds the whole array into **one value** of any kind: number, string, object, array. The algorithm when calling `arr.reduce(callback, initialValue)`:

1. With an `initialValue`: set `acc = initialValue`, start at `k = 0`.
2. **Without** an `initialValue`: take the first element as `acc` and start at `k = 1`. If the array is empty there's nothing to take, so it **throws a TypeError**.
3. For each `k`: `acc = callback(acc, arr[k], k, arr)`. Whatever the callback **returns** becomes `acc` for the next iteration.
4. At the end, return `acc`.

Step 3 is where beginners slip: `reduce` doesn't "keep" the accumulator for you. If the callback forgets to `return`, the next iteration receives `acc = undefined`.

Totalling a cart: `cart.reduce((sum, item) => sum + item.price * item.qty, 0)` with three items:
:::

| Vòng / Iteration | `sum` vào / `sum` in | Phần tử / Item | `price * qty` | Trả về = `sum` mới / Returns = new `sum` |
|---|---|---|---|---|
| (khởi tạo / initial) | | | | 0 |
| 1 | 0 | Keyboard 800 000 × 1 | 800 000 | 800 000 |
| 2 | 800 000 | Mouse 300 000 × 2 | 600 000 | 1 400 000 |
| 3 | 1 400 000 | Cable 50 000 × 3 | 150 000 | **1 550 000** |

:::vi
**Nếu bỏ giá trị khởi tạo** (`cart.reduce((sum, item) => sum + item.price * item.qty)`), bước 2 lấy **object Keyboard** làm `acc`:
:::
:::en
**If you drop the initial value** (`cart.reduce((sum, item) => sum + item.price * item.qty)`), step 2 takes **the Keyboard object** as `acc`:
:::

| Vòng / Iteration | `sum` vào / `sum` in | Phần tử / Item | Trả về / Returns |
|---|---|---|---|
| (khởi tạo / initial) | | | `{ name: 'Keyboard', ... }` (một object / an object) |
| 1 (k = 1) | object Keyboard | Mouse | `"[object Object]600000"` ⚠️ object + số thành nối chuỗi / object + number concatenates |
| 2 (k = 2) | `"[object Object]600000"` | Cable | `"[object Object]600000150000"` |

:::vi
Không có lỗi nào được ném ra, chỉ có một chuỗi vô nghĩa (cơ chế object + số thành chuỗi được giải thích ở bài [Kiểu dữ liệu và so sánh](#/frontend/fresher/js-types)). Và với giỏ hàng rỗng thì ném TypeError. Vì vậy quy tắc: **luôn truyền `initialValue`**, cùng kiểu với kết quả bạn muốn (`0` cho tổng, `{}` cho object nhóm, `[]` cho mảng).

**reduce thành object** (nhóm theo danh mục): accumulator là một object được truyền qua từng vòng và được bổ sung dần:
:::
:::en
No error is thrown, just a meaningless string (how object + number turns into a string is explained in [Data types and comparison](#/frontend/fresher/js-types)). And an empty cart throws a TypeError. Hence the rule: **always pass an `initialValue`**, of the same type as the result you want (`0` for a sum, `{}` for a grouping object, `[]` for an array).

**Reducing into an object** (grouping by category): the accumulator is an object passed through each iteration and filled in gradually:
:::

| Vòng / Iteration | Sản phẩm / Product | `groups` sau vòng / after |
|---|---|---|
| (khởi tạo / initial) | | `{}` |
| 1 | Keyboard (gear) | `{ gear: [Keyboard] }` |
| 2 | Mouse (gear) | `{ gear: [Keyboard, Mouse] }` |
| 3 | Monitor (display) | `{ gear: [Keyboard, Mouse], display: [Monitor] }` |

```mermaid
flowchart LR
    I["initialValue 0"] --> C1["callback(0, Keyboard) returns 800000"]
    C1 --> C2["callback(800000, Mouse) returns 1400000"]
    C2 --> C3["callback(1400000, Cable) returns 1550000"]
    C3 --> R["reduce returns 1550000"]
```

```js
function myReduce(arr, callback, ...rest) {
  let k = 0
  let acc
  if (rest.length > 0) {
    acc = rest[0]                                   // initialValue given
  } else {
    if (arr.length === 0) throw new TypeError('Reduce of empty array with no initial value')
    acc = arr[0]                                    // first element becomes acc
    k = 1
  }
  for (; k < arr.length; k++) {
    if (k in arr) acc = callback(acc, arr[k], k, arr) // the RETURN value is the new acc
  }
  return acc
}
```

:::vi
`reduce` rất mạnh nhưng dễ khó đọc. Nếu một `map` + `filter` diễn đạt được thì thường dễ hiểu hơn. Nhiều trình duyệt hiện đại còn có `Object.groupBy` cho đúng việc nhóm ở trên; hãy kiểm tra môi trường bạn cần hỗ trợ trước khi dùng.
:::
:::en
`reduce` is powerful but easily hard to read. If `map` + `filter` can express it, that's usually clearer. Many modern browsers also offer `Object.groupBy` for exactly the grouping above; check the environments you must support before relying on it.
:::

:::vi
## 6. Tìm kiếm, dừng sớm và chuỗi method

**`find`, `some`, `every` dừng sớm.** Khác với `map`/`filter` luôn duyệt hết, ba method này dừng ngay khi biết đáp án:
- `find(fn)`: trả về phần tử **đầu tiên** mà callback trả về truthy, rồi dừng. Không có thì `undefined`. `findIndex(fn)` trả về chỉ số, không có thì `-1`. Có thêm `findLast`/`findLastIndex` tìm từ cuối.
- `some(fn)`: dừng và trả về `true` ở phần tử đầu tiên thỏa mãn. Duyệt hết mà không có thì `false`.
- `every(fn)`: dừng và trả về `false` ở phần tử đầu tiên **không** thỏa mãn. Duyệt hết thì `true`. Vì vậy `[].every(fn)` là `true`: không có phần tử nào vi phạm.

Ví dụ `users.some((u) => u.role === 'admin')` với mảng 10.000 user mà admin nằm ở vị trí thứ 2: callback chỉ chạy **2 lần**. Còn `users.filter((u) => u.role === 'admin').length > 0` chạy đủ 10.000 lần và tạo một mảng tạm. Đó là lý do dùng `find` thay cho `filter(...)[0]`, `some` thay cho `filter(...).length > 0`.

**`includes(value)`** so sánh theo SameValueZero nên tìm được cả `NaN`; `indexOf(value)` dùng `===` nên không tìm được `NaN`.

**Chuỗi method** hoạt động vì mỗi method trả về một **mảng mới**, và method tiếp theo được gọi trên mảng đó. Dữ liệu đi qua từng "trạm", mỗi trạm duyệt **toàn bộ** mảng của trạm trước rồi mới chuyển sang trạm sau (không phải từng phần tử đi hết chuỗi rồi mới tới phần tử kế tiếp). Sơ đồ dưới đây cho thấy mảng ở từng trạm của ví dụ trong code.
:::
:::en
## 6. Searching, stopping early and method chains

**`find`, `some` and `every` stop early.** Unlike `map`/`filter`, which always visit everything, these stop as soon as they know the answer:
- `find(fn)`: returns the **first** element for which the callback is truthy, then stops. None found: `undefined`. `findIndex(fn)` returns the index, or `-1`. There's also `findLast`/`findLastIndex` searching from the end.
- `some(fn)`: stops and returns `true` at the first matching element. Visits everything and finds none: `false`.
- `every(fn)`: stops and returns `false` at the first element that **doesn't** match. Visits everything: `true`. That's why `[].every(fn)` is `true`: no element violates it.

For example `users.some((u) => u.role === 'admin')` on 10,000 users where the admin is second: the callback runs **twice**. `users.filter((u) => u.role === 'admin').length > 0` runs 10,000 times and builds a temporary array. That's why you use `find` instead of `filter(...)[0]` and `some` instead of `filter(...).length > 0`.

**`includes(value)`** compares with SameValueZero so it finds `NaN`; `indexOf(value)` uses `===` so it can't.

**Method chains** work because each method returns a **new array**, and the next method is called on it. Data passes through "stations"; each station processes the **whole** array from the previous one before the next station starts (not each element going through the whole chain before the next element). The diagram below shows the array at each station for the example in the code.
:::

```mermaid
flowchart LR
    A["products: Keyboard 800k stock 5, Mouse 300k stock 0, Monitor 4.5M stock 2"] --> B["filter stock > 0"]
    B --> C["Keyboard, Monitor"]
    C --> D["filter price < 1M"]
    D --> E["Keyboard"]
    E --> F["map to name"]
    F --> G["'Keyboard'"]
```

```js
const products = [
  { id: 1, name: 'Keyboard', price: 800_000, stock: 5, category: 'gear' },
  { id: 2, name: 'Mouse', price: 300_000, stock: 0, category: 'gear' },
  { id: 3, name: 'Monitor', price: 4_500_000, stock: 2, category: 'display' },
]

const names = products.map((p) => p.name)            // ['Keyboard', 'Mouse', 'Monitor']
const inStock = products.filter((p) => p.stock > 0)  // Keyboard, Monitor
const totalValue = products.reduce((sum, p) => sum + p.price * p.stock, 0)

const byCategory = products.reduce((groups, p) => {
  ;(groups[p.category] ??= []).push(p)
  return groups                                      // forget this and the next acc is undefined
}, {})

products.find((p) => p.id === 3)?.name // 'Monitor' — stops at the 3rd element
products.some((p) => p.stock === 0)    // true — stops at the 2nd element
products.every((p) => p.price > 0)     // true — has to visit all 3

const cheapInStockNames = products
  .filter((p) => p.stock > 0)          // 3 callbacks → 2 elements
  .filter((p) => p.price < 1_000_000)  // 2 callbacks → 1 element
  .map((p) => p.name)                  // 1 callback  → ['Keyboard']
```

:::vi
**Các method khác cần biết:**
- `forEach(fn)`: chỉ để chạy side effect, **trả về `undefined`**. Không `break` được (muốn dừng sớm thì dùng `for...of`, `some` hoặc `find`), và **không chờ `await`**: nó gọi callback `async`, nhận về một Promise, bỏ Promise đó đi và chạy vòng tiếp theo ngay.
- `slice(start, end)`: cắt ra **mảng mới**, không sửa mảng gốc.
- `splice(start, deleteCount, ...items)`: **sửa trực tiếp** mảng gốc (xóa/chèn), trả về các phần tử bị xóa.
- `flat(depth)`, `flatMap(fn)`: làm phẳng mảng lồng nhau.
- `join(separator)`, `Array.from(iterable, mapFn)`, `concat`.

**Hiệu năng**: chuỗi `filter().map()` duyệt mảng nhiều lần và tạo mảng tạm. Với vài nghìn phần tử thì không đáng kể, ưu tiên code dễ đọc. Chỉ tối ưu (gộp thành một `reduce` hay vòng `for`) khi đo được là chậm.
:::
:::en
**Other methods to know:**
- `forEach(fn)`: only for side effects, **returns `undefined`**. You can't `break` (to stop early use `for...of`, `some` or `find`), and it **doesn't wait for `await`**: it calls the `async` callback, gets a Promise back, discards it and runs the next iteration immediately.
- `slice(start, end)`: copies out a **new array**, leaving the original alone.
- `splice(start, deleteCount, ...items)`: **mutates** the original (remove/insert) and returns the removed elements.
- `flat(depth)`, `flatMap(fn)`: flatten nested arrays.
- `join(separator)`, `Array.from(iterable, mapFn)`, `concat`.

**Performance**: a `filter().map()` chain loops several times and creates temporary arrays. For a few thousand elements it doesn't matter; favour readability. Only optimize (merge into one `reduce` or a `for` loop) when you've measured it's slow.
:::

:::vi
## 7. sort và map(parseInt): hai bẫy kinh điển

**`sort()` không có hàm so sánh.** Thuật toán mặc định:
1. Chuyển **mọi phần tử thành chuỗi** (`undefined` luôn bị đẩy xuống cuối).
2. So sánh các chuỗi theo từng ký tự, dựa trên mã UTF-16 của ký tự, từ trái sang phải. Ký tự đầu tiên khác nhau quyết định thứ tự.
3. **Sửa mảng gốc** và trả về chính mảng đó.

Vì vậy `[10, 9, 1, 100].sort()`:
:::
:::en
## 7. sort and map(parseInt): two classic traps

**`sort()` without a comparator.** The default algorithm:
1. Convert **every element to a string** (`undefined` is always moved to the end).
2. Compare strings character by character, by UTF-16 code unit, left to right. The first differing character decides.
3. **Mutate the original array** and return that same array.

So `[10, 9, 1, 100].sort()`:
:::

| So sánh / Comparison | Chuỗi / Strings | Ký tự quyết định / Deciding character | Kết quả / Result |
|---|---|---|---|
| 10 với / vs 9 | `"10"` vs `"9"` | `'1'` (mã / code 49) < `'9'` (57) | `"10"` đứng trước / comes first |
| 1 với / vs 10 | `"1"` vs `"10"` | `"1"` là tiền tố của `"10"` / is a prefix of `"10"` | `"1"` đứng trước / comes first |
| 10 với / vs 100 | `"10"` vs `"100"` | tiền tố / prefix | `"10"` đứng trước / comes first |
| 100 với / vs 9 | `"100"` vs `"9"` | `'1'` < `'9'` | `"100"` đứng trước / comes first |

:::vi
Kết quả `[1, 10, 100, 9]`: đúng theo thứ tự từ điển của chuỗi, sai theo số. Cách sửa là truyền **hàm so sánh** `(a, b) => ...`: trả về số âm nếu `a` đứng trước, dương nếu `b` đứng trước, `0` nếu coi như bằng nhau. Sắp số tăng dần: `(a, b) => a - b` (ví dụ so 10 với 9: 10 − 9 = 1 dương, nên 9 đứng trước). Sắp chuỗi có dấu tiếng Việt: `(a, b) => a.localeCompare(b, 'vi')`. Thuật toán sắp xếp cụ thể do engine chọn, nhưng từ ES2019 chuẩn yêu cầu `sort` phải **ổn định** (stable): các phần tử "bằng nhau" giữ nguyên thứ tự ban đầu, nên sắp danh sách theo giá rồi các món cùng giá vẫn giữ thứ tự cũ.

**`['1', '7', '11'].map(parseInt)`.** `parseInt(string, radix)` nhận tham số thứ hai là **cơ số**. `map` luôn truyền ba đối số `(element, index, array)`, nên `index` rơi vào vị trí `radix`:
:::
:::en
The result `[1, 10, 100, 9]`: correct in string dictionary order, wrong numerically. The fix is passing a **comparator** `(a, b) => ...`: return a negative number if `a` goes first, positive if `b` goes first, `0` if they're equal. Ascending numbers: `(a, b) => a - b` (comparing 10 and 9: 10 − 9 = 1, positive, so 9 goes first). Strings with Vietnamese diacritics: `(a, b) => a.localeCompare(b, 'vi')`. The exact sorting algorithm is up to the engine, but since ES2019 the spec requires `sort` to be **stable**: "equal" elements keep their original order, so after sorting by price, items with the same price stay in their previous order.

**`['1', '7', '11'].map(parseInt)`.** `parseInt(string, radix)` takes a **radix** as its second parameter. `map` always passes three arguments `(element, index, array)`, so `index` lands in the `radix` slot:
:::

| Vòng / Iteration | Lời gọi thực sự / Actual call | Giải thích / Explanation | Kết quả / Result |
|---|---|---|---|
| 1 | `parseInt('1', 0, arr)` | radix 0 được coi như không truyền, dùng cơ số 10 / radix 0 is treated as absent, base 10 | 1 |
| 2 | `parseInt('7', 1, arr)` | radix 1 không hợp lệ (phải từ 2 tới 36) / radix 1 is invalid (must be 2 to 36) | NaN |
| 3 | `parseInt('11', 2, arr)` | `"11"` trong hệ nhị phân / `"11"` in binary | 3 |

:::vi
Kết quả `[1, NaN, 3]`. Đối số thứ ba (`arr`) bị `parseInt` bỏ qua. Bài học chung: chỉ truyền thẳng một hàm có sẵn vào `map` khi chắc chắn nó chỉ dùng đối số đầu tiên. Viết rõ `map((s) => parseInt(s, 10))` hoặc dùng `map(Number)` (vì `Number` chỉ đọc một đối số).
:::
:::en
The result is `[1, NaN, 3]`. The third argument (`arr`) is ignored by `parseInt`. The general lesson: only pass a built-in function straight into `map` when you're sure it uses just the first argument. Write `map((s) => parseInt(s, 10))` explicitly, or use `map(Number)` (since `Number` reads only one argument).
:::

:::vi
## 8. Mutate hay không mutate?

Đây là điểm phỏng vấn hay hỏi và là nguồn bug lớn, nhất là trong React, nơi state phải được thay **bằng mảng mới** để React nhận ra thay đổi: React so sánh state cũ và mới bằng `Object.is`, tức so **tham chiếu**. `push` vào mảng cũ rồi set lại chính mảng đó thì tham chiếu không đổi, React có thể bỏ qua việc render lại.
:::
:::en
## 8. Mutate or not?

This comes up in interviews and causes many bugs, especially in React, where state must be replaced **with a new array** for React to notice: React compares old and new state with `Object.is`, i.e. by **reference**. Pushing into the old array and setting that same array again leaves the reference unchanged, so React may skip re-rendering.
:::

| Sửa mảng gốc / Mutates | Trả về mảng mới / Returns a new array |
|---|---|
| `push`, `pop`, `shift`, `unshift` | `concat`, `[...arr, x]` |
| `splice` | `slice`, `toSpliced` |
| `sort` | `toSorted` |
| `reverse` | `toReversed` |
| `fill`, `copyWithin` | `map`, `filter`, `with(index, value)` |

:::vi
Các method `toSorted`, `toReversed`, `toSpliced`, `with` được thêm trong ES2023, có trên các trình duyệt hiện đại. Với môi trường cũ, sao chép trước: `[...arr].sort(...)`.

Nhớ lại phần 4: `map` và `filter` tạo mảng **mới**, nhưng các phần tử bên trong vẫn là **cùng object**. Mảng mới chứa object cũ không đủ nếu bạn sửa object: `todos.map((t) => { t.done = true; return t })` tạo mảng mới chứa đúng các object cũ đã bị sửa, nên state trước đó cũng bị đổi theo. Cách đúng là tạo object mới cho phần tử thay đổi: `todos.map((t) => (t.id === id ? { ...t, done: true } : t))`.
:::
:::en
`toSorted`, `toReversed`, `toSpliced` and `with` were added in ES2023 and exist in modern browsers. For older targets, copy first: `[...arr].sort(...)`.

Recall section 4: `map` and `filter` create a **new** array, but the elements inside are still **the same objects**. A new array of old objects isn't enough if you mutate the objects: `todos.map((t) => { t.done = true; return t })` builds a new array holding the very same, now-mutated objects, so the previous state changes too. The correct way is a new object for the changed element: `todos.map((t) => (t.id === id ? { ...t, done: true } : t))`.
:::

```js
const scores = [10, 9, 1, 100]

scores.sort()                                  // [1, 10, 100, 9] ⚠️ string order, and scores is now mutated
const asc = scores.toSorted((a, b) => a - b)   // [1, 9, 10, 100], scores untouched
const desc = [...scores].sort((a, b) => b - a) // copy first on older targets

// React-style immutable updates
const todos = [{ id: 1, done: false }, { id: 2, done: false }]
const added   = [...todos, { id: 3, done: false }]
const removed = todos.filter((t) => t.id !== 1)
const toggled = todos.map((t) => (t.id === 2 ? { ...t, done: !t.done } : t)) // new object for the changed item

;['1', '7', '11'].map(parseInt) // [1, NaN, 3] ⚠️
;['1', '7', '11'].map(Number)   // [1, 7, 11]
```

:::vi
## 9. Thực tế và lỗi hay gặp

**Chọn method nào?**
- Muốn mảng mới cùng độ dài → `map`. Muốn bớt phần tử → `filter`. Muốn một giá trị duy nhất → `reduce`.
- Muốn tìm một phần tử → `find`, không dùng `filter(...)[0]`.
- Muốn câu trả lời có/không → `some`/`every`/`includes`.
- Chỉ chạy side effect, không cần kết quả → `forEach` hoặc `for...of`. Đừng dùng `map` rồi bỏ kết quả.
- Cần `await` tuần tự từng phần tử → `for...of`. Cần chạy song song → `Promise.all(items.map(async ...))`; xem [Promise và async/await](#/frontend/junior/promise-async).

**Lỗi hay gặp:**
- Quên `return` trong callback có `{}`: `arr.map((x) => { x * 2 })` ra mảng toàn `undefined`.
- Quên `return acc` trong `reduce`, vòng sau nhận `undefined`.
- Gọi `reduce` không có giá trị khởi tạo.
- Dùng `sort()` cho số mà không có hàm so sánh; hoặc `sort` trực tiếp mảng state/props.
- Sửa object bên trong callback của `map` thay vì tạo object mới.
- Truyền thẳng hàm có tham số thứ hai (`parseInt`) vào `map`.
- Dùng `forEach` với `async` callback rồi tưởng code chờ xong; muốn `break` khỏi `forEach`.
- Nhầm `slice` và `splice`; viết `map(format())` thay vì `map(format)`.
:::
:::en
## 9. In practice and common mistakes

**Which method?**
- A new array of the same length → `map`. Fewer elements → `filter`. A single value → `reduce`.
- Find one element → `find`, not `filter(...)[0]`.
- A yes/no answer → `some`/`every`/`includes`.
- Only side effects, no result needed → `forEach` or `for...of`. Don't use `map` and discard the result.
- `await` each element in sequence → `for...of`. In parallel → `Promise.all(items.map(async ...))`; see [Promises and async/await](#/frontend/junior/promise-async).

**Common mistakes:**
- Forgetting `return` in a callback with `{}`: `arr.map((x) => { x * 2 })` gives an array of `undefined`.
- Forgetting `return acc` in `reduce`, so the next iteration receives `undefined`.
- Calling `reduce` without an initial value.
- Using `sort()` on numbers without a comparator; or sorting state/props arrays in place.
- Mutating objects inside a `map` callback instead of creating new ones.
- Passing a function with a second parameter (`parseInt`) straight to `map`.
- Using `forEach` with an `async` callback and assuming it waits; trying to `break` out of `forEach`.
- Mixing up `slice` and `splice`; writing `map(format())` instead of `map(format)`.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. map, filter, reduce và forEach khác nhau thế nào? / How do map, filter, reduce and forEach differ?</summary>

:::vi
Cả bốn đều duyệt mảng và gọi callback với phần tử, chỉ số và mảng. `map` lấy giá trị trả về của callback đặt vào mảng mới cùng độ dài. `filter` giữ lại phần tử gốc khi callback trả về truthy, nên mảng mới có thể ngắn hơn. `reduce` truyền một accumulator qua từng vòng, giá trị callback trả về là accumulator của vòng sau, cuối cùng ra một giá trị duy nhất; tôi luôn truyền giá trị khởi tạo. `forEach` chỉ chạy callback để tạo side effect và trả về undefined, không break được, không chờ await. Ba method đầu không sửa mảng gốc, nhưng phần tử bên trong vẫn là cùng object.
:::
:::en
All four loop over the array and call the callback with the element, index and array. `map` puts the callback's return value into a new array of the same length. `filter` keeps the original element when the callback returns truthy, so the new array may be shorter. `reduce` carries an accumulator through each iteration, the callback's return value becoming the next accumulator, ending with a single value; I always pass an initial value. `forEach` just runs the callback for side effects and returns undefined, can't break and doesn't await. The first three don't mutate the original array, but the elements inside are still the same objects.
:::

</details>

<details>
<summary>Q2. Arrow function khác function thường thế nào? / How do arrow functions differ from regular functions?</summary>

:::vi
Arrow function có cú pháp ngắn hơn và tự return khi thân là một biểu thức; có `{}` thì phải `return` tường minh, và trả object phải bọc ngoặc tròn. Khác biệt quan trọng nhất là nó không có `this` riêng mà lấy `this` từ phạm vi bao quanh, nên hợp làm callback nhưng không nên dùng làm method của object. Ngoài ra nó không có `arguments`, không dùng được với `new`, và không được hoisting như function declaration vì nó chỉ là giá trị gán vào biến.
:::
:::en
Arrow functions are shorter and return implicitly when the body is an expression; with `{}` you must `return` explicitly, and returning an object needs parentheses. The most important difference is they have no own `this` and take it from the surrounding scope, so they suit callbacks but shouldn't be object methods. They also have no `arguments`, can't be used with `new`, and aren't hoisted like function declarations since they're just values assigned to variables.
:::

</details>

<details>
<summary>Q3. Đoán output / Predict the output</summary>

```js
console.log([10, 1, 5, 100].sort())
console.log(['1', '7', '11'].map(parseInt))
console.log([1, 2, 3].map((n) => { n * 2 }))
console.log([].reduce((a, b) => a + b, 0))
```

:::vi
- `[1, 10, 100, 5]`: không có hàm so sánh nên `sort` chuyển thành chuỗi và so theo ký tự; `'1'` đứng trước `'5'`.
- `[1, NaN, 3]`: `map` truyền index làm radix. `parseInt('1', 0)` coi radix 0 như mặc định nên ra 1; `parseInt('7', 1)` là NaN vì radix 1 không hợp lệ; `parseInt('11', 2)` là 3 theo hệ nhị phân.
- `[undefined, undefined, undefined]`: có `{}` mà không có `return`, nhưng `map` vẫn giữ nguyên độ dài.
- `0`: mảng rỗng nhưng có giá trị khởi tạo nên trả về chính nó. Nếu bỏ số `0` thì ném TypeError.
:::
:::en
- `[1, 10, 100, 5]`: no comparator, so `sort` converts to strings and compares characters; `'1'` comes before `'5'`.
- `[1, NaN, 3]`: `map` passes the index as the radix. `parseInt('1', 0)` treats radix 0 as the default, giving 1; `parseInt('7', 1)` is NaN since radix 1 is invalid; `parseInt('11', 2)` is 3 in binary.
- `[undefined, undefined, undefined]`: `{}` without `return`, yet `map` keeps the length.
- `0`: empty array with an initial value, so it returns that value. Drop the `0` and it throws a TypeError.
:::

</details>

<details>
<summary>Q4. Hãy tự viết lại Array.prototype.map. / Implement Array.prototype.map yourself.</summary>

```js
Array.prototype.myMap = function (callback, thisArg) {
  if (typeof callback !== 'function') throw new TypeError(callback + ' is not a function')
  const len = this.length
  const result = new Array(len)
  for (let k = 0; k < len; k++) {
    if (k in this) result[k] = callback.call(thisArg, this[k], k, this)
  }
  return result
}
```

:::vi
Tôi đọc độ dài một lần ở đầu, tạo mảng kết quả cùng độ dài, rồi lặp: với mỗi chỉ số tồn tại thì gọi callback với ba đối số phần tử, chỉ số, mảng, kèm `thisArg` nếu có, và gán giá trị trả về vào cùng vị trí. Kiểm tra `k in this` để bỏ qua lỗ trong mảng thưa giống bản gốc. Không sửa mảng gốc, trả về mảng mới. Trong code thật thì không nên thêm method vào `Array.prototype`; ở đây chỉ để minh họa.
:::
:::en
I read the length once at the start, create a result array of that length, then loop: for each existing index I call the callback with three arguments, element, index and array, plus `thisArg` if given, and store the return value at the same position. The `k in this` check skips holes in sparse arrays like the real one. It doesn't mutate the original and returns a new array. In real code you shouldn't add methods to `Array.prototype`; this is just an illustration.
:::

</details>

<details>
<summary>Q5. Những method nào sửa mảng gốc? Vì sao điều đó quan trọng trong React? / Which methods mutate the array, and why does it matter in React?</summary>

:::vi
`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill` đều sửa mảng gốc. Còn `map`, `filter`, `slice`, `concat`, spread và các method mới `toSorted`, `toReversed`, `toSpliced`, `with` trả về mảng mới. Khi cập nhật state, React so sánh tham chiếu bằng `Object.is`, nên nếu tôi `push` vào mảng state cũ rồi set lại chính mảng đó, tham chiếu không đổi và component có thể không render lại. Tôi luôn tạo mảng mới, và với phần tử thay đổi thì tạo object mới bằng spread, vì `map` chỉ tạo mảng mới chứ không sao chép object bên trong.
:::
:::en
`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse` and `fill` mutate. `map`, `filter`, `slice`, `concat`, spread and the newer `toSorted`, `toReversed`, `toSpliced`, `with` return new arrays. When updating state, React compares references with `Object.is`, so if I `push` into the old state array and set the same array, the reference is unchanged and the component may not re-render. I always create a new array, and for changed elements a new object via spread, since `map` makes a new array but doesn't copy the objects inside.
:::

</details>

<details>
<summary>Q6. Dùng reduce để đếm số lần xuất hiện của mỗi từ / Use reduce to count occurrences of each word</summary>

```js
const words = ['react', 'vue', 'react', 'svelte', 'vue', 'react']

const counts = words.reduce((acc, word) => {
  acc[word] = (acc[word] ?? 0) + 1
  return acc
}, {})
// { react: 3, vue: 2, svelte: 1 }
```

:::vi
Tôi bắt đầu với object rỗng làm giá trị khởi tạo. Mỗi vòng, tăng bộ đếm của từ hiện tại, dùng `?? 0` để xử lý lần đầu gặp từ đó, rồi return accumulator vì giá trị trả về chính là accumulator của vòng sau. Sau vòng 1 là `{ react: 1 }`, vòng 2 `{ react: 1, vue: 1 }`, vòng 3 `{ react: 2, vue: 1 }`, cứ thế. Quên `return` là lỗi phổ biến nhất với `reduce`. Nếu muốn giữ thứ tự chèn và key bất kỳ, có thể dùng `Map` thay cho object.
:::
:::en
I start with an empty object as the initial value. Each iteration increments the current word's counter, using `?? 0` for the first occurrence, then returns the accumulator, because the return value is the next iteration's accumulator. After iteration 1 it's `{ react: 1 }`, then `{ react: 1, vue: 1 }`, then `{ react: 2, vue: 1 }`, and so on. Forgetting `return` is the most common `reduce` bug. To keep insertion order with arbitrary keys, a `Map` works instead of an object.
:::

</details>

:::vi
## 11. Tóm tắt

- Ba cách khai báo hàm: declaration (hoisted), expression, arrow (không có `this` riêng, return ngầm khi không có `{}`).
- Hàm là giá trị; higher-order function nhận hoặc trả về hàm; khi truyền callback, method mới là bên gọi nó và quyết định đối số.
- `map`: đọc độ dài một lần, gọi callback với `(element, index, array)`, đặt giá trị trả về vào mảng mới cùng độ dài; `filter` giữ phần tử gốc khi callback truthy.
- `reduce`: giá trị callback trả về là accumulator vòng sau; không có `initialValue` thì phần tử đầu làm accumulator và mảng rỗng ném TypeError.
- `find`/`some`/`every` dừng sớm; `forEach` không break, không await; chuỗi method xử lý xong từng trạm rồi mới sang trạm sau.
- `sort()` mặc định so chuỗi theo mã ký tự và sửa mảng gốc; `map(parseInt)` biến index thành radix; dùng `toSorted`, spread và object mới khi cần bất biến.
:::
:::en
## 11. Summary

- Three ways to declare functions: declaration (hoisted), expression, arrow (no own `this`, implicit return without `{}`).
- Functions are values; higher-order functions take or return functions; when you pass a callback, the method is the caller and decides the arguments.
- `map`: reads the length once, calls the callback with `(element, index, array)`, puts return values in a new array of the same length; `filter` keeps the original element when the callback is truthy.
- `reduce`: the callback's return value is the next accumulator; without `initialValue` the first element becomes the accumulator and an empty array throws a TypeError.
- `find`/`some`/`every` stop early; `forEach` can't break or await; method chains finish each station before the next.
- The default `sort()` compares strings by character code and mutates; `map(parseInt)` turns the index into a radix; use `toSorted`, spread and new objects for immutability.
:::
