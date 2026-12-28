---
title_vi: Prototype, kế thừa và class
title_en: Prototypes, inheritance and classes
summary_vi: JavaScript không kế thừa theo class như Java mà theo prototype; cú pháp class chỉ là lớp vỏ bên trên. Bài này đi từng bước qua thuật toán tra cứu thuộc tính trên prototype chain, việc gán thuộc tính thực sự làm gì, `new` và `class`/`extends`/`super` tạo ra những object nào, class field và private field nằm ở đâu, và `instanceof` hoạt động thế nào.
summary_en: JavaScript doesn't inherit through classes like Java; it uses prototypes, and class syntax sits on top. This article walks step by step through the property lookup algorithm on the prototype chain, what assignment really does, which objects `new` and `class`/`extends`/`super` create, where class fields and private fields live, and how `instanceof` works.
tags: javascript, prototype, class, oop, interview
---

:::vi
## 1. Vấn đề: chia sẻ hành vi giữa các object

Giả sử bạn tạo 10.000 object `user`, mỗi object có method `greet`. Nếu mỗi object chứa một bản copy riêng của hàm `greet`, bạn có 10.000 hàm giống hệt nhau trong bộ nhớ. Ta muốn **dữ liệu** riêng cho từng object, nhưng **hành vi** thì dùng chung.

Các ngôn ngữ như Java giải quyết bằng class: object là thể hiện của class, method nằm ở class, và quan hệ giữa class được cố định lúc biên dịch. JavaScript chọn cách đơn giản hơn: **không có khái niệm class ở tầng runtime, chỉ có object**. Mỗi object có một liên kết ẩn tới một object khác gọi là **prototype** của nó. Khi truy cập thuộc tính không có trên object, JavaScript đi theo liên kết đó để tìm tiếp. "Kế thừa" chỉ là việc nối các object thành chuỗi.

Từ ES2015, JavaScript có từ khoá `class`, nhưng bên dưới vẫn là prototype. Vì vậy người phỏng vấn thích hỏi: "class trong JS có phải class thật không?", "prototype chain là gì?", và "`new` làm gì?". Để trả lời chắc, ta cần biết engine làm gì ở từng bước.
:::
:::en
## 1. The problem: sharing behaviour between objects

Say you create 10,000 `user` objects, each with a `greet` method. If each object holds its own copy of `greet`, you have 10,000 identical functions in memory. We want **data** per object but **behaviour** shared.

Languages like Java solve this with classes: objects are instances of a class, methods live on the class, and class relationships are fixed at compile time. JavaScript chose something simpler: **there are no classes at run time, only objects**. Every object has a hidden link to another object called its **prototype**. When you access a property the object doesn't have, JavaScript follows that link and keeps looking. "Inheritance" is just chaining objects together.

Since ES2015 JavaScript has a `class` keyword, but underneath it's still prototypes. That's why interviewers like asking "are JS classes real classes?", "what is the prototype chain?" and "what does `new` do?". To answer confidently, we need to know what the engine does at each step.
:::

:::vi
## 2. Tra cứu thuộc tính: đi lên prototype chain

Mỗi object có một slot nội bộ `[[Prototype]]` trỏ tới object khác (hoặc `null`). Khi đọc `obj.x`, engine chạy thao tác nội bộ `[[Get]]`:

1. Tìm `x` trong các thuộc tính **của chính** `obj` (own property).
2. Nếu có và là **data property** (thuộc tính giữ giá trị), trả về giá trị đó. Nếu là **accessor** (getter), gọi getter với `this` là **object ban đầu** (`obj`), không phải object chứa getter.
3. Nếu không có, chuyển sang `obj.[[Prototype]]` và lặp lại bước 1–2 trên object đó, nhưng vẫn nhớ `obj` là "người nhận" (receiver) ban đầu.
4. Gặp `null` mà vẫn không thấy thì trả về `undefined` (không ném lỗi).

Chuỗi liên kết đó gọi là **prototype chain**. Ví dụ một mảng: `arr` → `Array.prototype` (chứa `map`, `filter`, `push`...) → `Object.prototype` (chứa `toString`, `hasOwnProperty`...) → `null`. Đó là lý do mảng nào cũng gọi được `.map` mà không cần tự định nghĩa.

**`this` trong method được tìm thấy trên prototype.** Khi gọi `rabbit.describe()`, engine tìm `describe` theo chuỗi và thấy nó trên `animal`. Nhưng `this` được quyết định bởi **cách gọi** (`rabbit.` đứng trước dấu chấm), không phải nơi hàm nằm. Vì vậy trong `describe`, `this` là `rabbit`, và `this.name` lại bắt đầu một lượt tra cứu mới từ `rabbit`. Đây chính là cơ chế cho phép một hàm duy nhất phục vụ 10.000 object với dữ liệu khác nhau.

Bảng ngay sau code cho thấy các lượt tra cứu khi gọi `rabbit.describe()`.
:::
:::en
## 2. Property lookup: walking up the prototype chain

Every object has an internal `[[Prototype]]` slot pointing to another object (or `null`). When you read `obj.x`, the engine runs the internal `[[Get]]` operation:

1. Look for `x` among `obj`'s **own** properties.
2. If found and it's a **data property** (holds a value), return it. If it's an **accessor** (getter), call the getter with `this` set to **the original object** (`obj`), not the object holding the getter.
3. If not found, move to `obj.[[Prototype]]` and repeat steps 1–2 there, still remembering `obj` as the original "receiver".
4. If `null` is reached without finding it, return `undefined` (no error).

That chain of links is the **prototype chain**. For an array: `arr` → `Array.prototype` (has `map`, `filter`, `push`...) → `Object.prototype` (has `toString`, `hasOwnProperty`...) → `null`. That's why every array can call `.map` without defining it.

**`this` in a method found on a prototype.** When you call `rabbit.describe()`, the engine walks the chain and finds `describe` on `animal`. But `this` is decided by **how the function is called** (`rabbit.` before the dot), not where it lives. So inside `describe`, `this` is `rabbit`, and `this.name` starts a fresh lookup from `rabbit`. That's the mechanism that lets one function serve 10,000 objects with different data.

The table right after the code shows the lookups when calling `rabbit.describe()`.
:::

```js
const animal = {
  eats: true,
  describe() {
    return `${this.name} eats: ${this.eats}`
  },
}

const rabbit = Object.create(animal) // rabbit.[[Prototype]] = animal
rabbit.name = 'Thỏ'

rabbit.describe() // "Thỏ eats: true"  -> describe found on animal, `this` is rabbit
rabbit.hasOwnProperty('name') // true
rabbit.hasOwnProperty('eats') // false (inherited)
Object.hasOwn(rabbit, 'name') // true  -> modern alternative

const arr = [1, 2]
Object.getPrototypeOf(arr) === Array.prototype // true
Object.getPrototypeOf(Array.prototype) === Object.prototype // true
Object.getPrototypeOf(Object.prototype) // null
```

| Lượt / Lookup | Bắt đầu từ / Starts at | Tìm ở / Checked | Kết quả / Result |
|---|---|---|---|
| `rabbit.describe` | `rabbit` | `rabbit` ❌ → `animal` ✅ | hàm / function `describe` |
| gọi / call | | | `this = rabbit` (do cách gọi / from call site) |
| `this.name` | `rabbit` | `rabbit` ✅ | `'Thỏ'` |
| `this.eats` | `rabbit` | `rabbit` ❌ → `animal` ✅ | `true` |
| `rabbit.toString` | `rabbit` | `rabbit` ❌ → `animal` ❌ → `Object.prototype` ✅ | hàm / function |
| `rabbit.fly` | `rabbit` | ... → `Object.prototype` ❌ → `null` | `undefined` |

:::vi
## 3. Gán thuộc tính: không đi lên chuỗi (thường là vậy)

Đọc thì đi theo chuỗi, nhưng **gán** `obj.x = 1` chạy thao tác `[[Set]]` với quy tắc khác:

1. Nếu `obj` có own property `x` là data property ghi được, sửa giá trị đó. Xong.
2. Nếu không có, engine **vẫn tra lên chuỗi** để xem có ai định nghĩa `x` không:
   - Tìm thấy một **setter** trên prototype: gọi setter đó với `this = obj`. Không tạo own property nào.
   - Tìm thấy data property `x` nhưng **không ghi được** (`writable: false`): phép gán thất bại (lặng lẽ ở sloppy mode, ném `TypeError` ở strict mode).
   - Còn lại (không thấy, hoặc thấy data property ghi được): **tạo own property `x` trên `obj`**. Prototype không bị đụng tới.

Trường hợp cuối là phổ biến nhất, và nó tạo ra hiện tượng **shadowing**: `rabbit.eats = false` tạo own property `eats` trên `rabbit`, từ đó mọi lần đọc `rabbit.eats` dừng ở `rabbit` và không còn thấy `animal.eats` nữa. `delete rabbit.eats` gỡ own property đi, và giá trị kế thừa lại "lộ ra".

**Bẫy với dữ liệu mutable trên prototype.** `a.members.push('An')` **không phải** phép gán `a.members = ...`. Đó là phép *đọc* `a.members` (đi lên chuỗi, lấy ra mảng nằm trên prototype) rồi gọi `push` để sửa mảng đó. Không có own property nào được tạo, nên mọi instance cùng thấy thay đổi. Đây là đáp án của câu đoán output Q4 ở cuối bài.

**Cách thao tác prototype:** `Object.getPrototypeOf(obj)` / `Object.setPrototypeOf(obj, proto)` là cách chuẩn; `obj.__proto__` là cách cũ, vẫn chạy ở trình duyệt nhưng không khuyến khích; `Object.create(proto)` tạo object mới với prototype chỉ định, và `Object.create(null)` tạo object **không có prototype**, hữu ích làm dictionary thuần vì không có khóa kế thừa nào như `toString` hay `constructor` gây nhầm lẫn.
:::
:::en
## 3. Assignment: it doesn't walk up the chain (usually)

Reads follow the chain, but **assignment** `obj.x = 1` runs the `[[Set]]` operation with different rules:

1. If `obj` has a writable own data property `x`, update it. Done.
2. If not, the engine **still looks up the chain** to see whether anyone defines `x`:
   - A **setter** is found on a prototype: call it with `this = obj`. No own property is created.
   - A data property `x` is found but it's **non-writable** (`writable: false`): the assignment fails (silently in sloppy mode, `TypeError` in strict mode).
   - Otherwise (nothing found, or a writable data property found): **create an own property `x` on `obj`**. The prototype isn't touched.

The last case is by far the most common, and it produces **shadowing**: `rabbit.eats = false` creates an own `eats` on `rabbit`, and from then on every read of `rabbit.eats` stops at `rabbit` and never sees `animal.eats`. `delete rabbit.eats` removes the own property, and the inherited value "shows through" again.

**The trap with mutable data on a prototype.** `a.members.push('An')` is **not** an assignment `a.members = ...`. It's a *read* of `a.members` (walking up the chain, fetching the array on the prototype) followed by a `push` call that mutates that array. No own property is created, so every instance sees the change. That's the answer to prediction question Q4 at the end.

**Working with prototypes:** `Object.getPrototypeOf(obj)` / `Object.setPrototypeOf(obj, proto)` are the standard way; `obj.__proto__` is legacy, still works in browsers but is discouraged; `Object.create(proto)` creates a new object with the given prototype, and `Object.create(null)` makes an object **with no prototype**, useful as a pure dictionary since no inherited keys like `toString` or `constructor` cause confusion.
:::

```js
rabbit.eats = false // [[Set]]: creates an own property, animal is untouched
animal.eats         // true
delete rabbit.eats
rabbit.eats         // true again: the inherited value shows through

const withSetter = {
  set nickname(v) { this._nick = v.trim() }, // setter on the prototype
}
const user = Object.create(withSetter)
user.nickname = '  An  ' // calls the inherited setter with this = user
Object.hasOwn(user, 'nickname') // false: no own property created
user._nick                      // 'An'
```

:::vi
## 4. Constructor function, `.prototype` và từ khoá new

Trước hết phân biệt hai khái niệm rất dễ nhầm:
- `[[Prototype]]` (hay `__proto__`): có trên **mọi object**, là "cha" mà object tra cứu lên.
- Thuộc tính `.prototype`: chỉ có trên **hàm** dùng được với `new` (không có trên arrow function và method). Đây là một object bình thường, sẽ được gán làm `[[Prototype]]` cho các object tạo ra bằng `new` hàm đó. Mặc định nó có sẵn một thuộc tính `constructor` trỏ ngược về hàm.

Trước ES2015, "class" được viết bằng **constructor function** cộng với `.prototype`. Khi gọi `new User('An')`, JavaScript làm bốn bước:

1. **Tạo một object rỗng mới.**
2. **Đặt `[[Prototype]]` của object đó là `User.prototype`** (đọc giá trị của thuộc tính `.prototype` tại thời điểm gọi).
3. **Gọi `User` với `this` trỏ tới object mới**, truyền các tham số. Code trong hàm gán dữ liệu riêng: `this.name = 'An'`.
4. **Chọn giá trị trả về:** nếu hàm `return` một object thì trả object đó (object mới bị bỏ đi); nếu trả giá trị nguyên thủy hoặc không return gì thì trả object mới tạo.

Method đặt trên `User.prototype` được **mọi instance dùng chung**, đúng mục tiêu ở phần 1. Method gán trong constructor (`this.greet = function...`) thì mỗi instance có một bản riêng. Bảng sau code theo dõi trạng thái qua từng bước của `new User('An')`, và sơ đồ ngay sau đó vẽ lại toàn bộ các object và liên kết được tạo ra.
:::
:::en
## 4. Constructor functions, `.prototype` and the new keyword

First, two easily confused things:
- `[[Prototype]]` (or `__proto__`): exists on **every object**; it's the "parent" the object looks things up on.
- The `.prototype` property: exists only on **functions usable with `new`** (not on arrow functions or methods). It's an ordinary object that becomes the `[[Prototype]]` of objects created with `new` on that function. By default it has a `constructor` property pointing back to the function.

Before ES2015, a "class" was written as a **constructor function** plus `.prototype`. Calling `new User('An')` does four things:

1. **Create a new empty object.**
2. **Set its `[[Prototype]]` to `User.prototype`** (reading the `.prototype` property's value at call time).
3. **Call `User` with `this` bound to the new object**, passing the arguments. The function body assigns per-instance data: `this.name = 'An'`.
4. **Pick the return value:** if the function `return`s an object, return that (the new object is discarded); if it returns a primitive or nothing, return the new object.

Methods on `User.prototype` are **shared by every instance**, exactly the goal from section 1. Methods assigned in the constructor (`this.greet = function...`) give each instance its own copy. The table after the code tracks the state through each step of `new User('An')`, and the diagram right after it redraws all the objects and links that get created.
:::

```js
function User(name) {
  this.name = name // per-instance data
}
User.prototype.greet = function () {
  return `Hi, I'm ${this.name}` // shared method
}

const a = new User('An')
const b = new User('Bình')
a.greet === b.greet // true: one function, shared
a instanceof User // true
User.prototype.constructor === User // true

// A simplified re-implementation of `new`
function myNew(Ctor, ...args) {
  const obj = Object.create(Ctor.prototype)          // steps 1 + 2
  const result = Ctor.apply(obj, args)               // step 3
  return result !== null && (typeof result === 'object' || typeof result === 'function')
    ? result
    : obj                                            // step 4
}
```

| Bước / Step | Object mới / New object | `[[Prototype]]` | `this` |
|---|---|---|---|
| 1 | `{}` | `Object.prototype` (tạm / temporary) | |
| 2 | `{}` | `User.prototype` | |
| 3 | `{ name: 'An' }` | `User.prototype` | object mới / the new object |
| 4 | trả về / returned → `a` | `User.prototype` | |

```mermaid
flowchart LR
    a["a: own name = An"] -- "[[Prototype]]" --> UP["User.prototype: greet, constructor"]
    b["b: own name = Binh"] -- "[[Prototype]]" --> UP
    UP -- "[[Prototype]]" --> OP["Object.prototype: toString, hasOwnProperty"]
    OP -- "[[Prototype]]" --> N["null"]
    U["function User"] -- ".prototype" --> UP
    UP -- ".constructor" --> U
    U -- "[[Prototype]]" --> FP["Function.prototype: call, apply, bind"]
```

:::vi
Đọc sơ đồ theo hai loại mũi tên. Mũi tên `[[Prototype]]` là đường tra cứu khi đọc thuộc tính. Mũi tên `.prototype` chỉ là một thuộc tính bình thường của hàm `User`, được `new` dùng ở bước 2. Bản thân hàm `User` cũng là một object, nên nó cũng có `[[Prototype]]` riêng là `Function.prototype`: đó là lý do mọi hàm đều gọi được `.call`, `.apply`, `.bind`.

**`instanceof` hoạt động thế nào.** `a instanceof User` không hỏi "a có được tạo bởi User không". Nó lấy `User.prototype`, rồi đi lên chuỗi `[[Prototype]]` của `a` từng bậc; gặp `User.prototype` thì trả `true`, gặp `null` thì trả `false`. Hệ quả: nếu sau khi tạo `a` bạn gán `User.prototype = {}` mới, `a instanceof User` trở thành `false`, dù `a` vẫn y nguyên. Một hệ quả khác: mảng tạo trong một iframe có `Array.prototype` của iframe đó, nên `arr instanceof Array` ở trang cha trả `false`. Vì vậy dùng `Array.isArray(arr)` để kiểm tra mảng.
:::
:::en
Read the diagram by its two kinds of arrows. `[[Prototype]]` arrows are the lookup path for property reads. The `.prototype` arrow is just an ordinary property of the `User` function, used by `new` in step 2. The `User` function is itself an object, so it has its own `[[Prototype]]`, `Function.prototype`: that's why every function can call `.call`, `.apply` and `.bind`.

**How `instanceof` works.** `a instanceof User` doesn't ask "was a created by User". It takes `User.prototype`, then walks `a`'s `[[Prototype]]` chain one step at a time; if it meets `User.prototype` it returns `true`, if it reaches `null` it returns `false`. Consequence: if after creating `a` you assign a new `User.prototype = {}`, `a instanceof User` becomes `false`, even though `a` hasn't changed. Another consequence: an array created in an iframe has that iframe's `Array.prototype`, so `arr instanceof Array` in the parent page returns `false`. That's why you check arrays with `Array.isArray(arr)`.
:::

:::vi
## 5. Cú pháp class: engine tạo ra những gì

`class` là cách viết gọn và rõ ràng hơn cho cùng cơ chế trên. Khi engine gặp khai báo `class User { ... }` ở ví dụ dưới, nó tạo ra:

1. **Một hàm `User`** có thân là `constructor`. `typeof User === 'function'`.
2. **Object `User.prototype`**, và mỗi method thường (`greet`, `checkPassword`, getter `displayName`) được định nghĩa trên đó dưới dạng **không enumerable**.
3. **Thành viên `static`** (`count`, `fromJSON`) được đặt trực tiếp trên hàm `User`.
4. **Class field** (`#password`, và các field công khai như `count = 0` nếu không có `static`) **không** nằm trên prototype. Chúng là danh sách "việc cần làm" được chạy **mỗi lần tạo instance**, tạo own property (hoặc private slot) trên từng object. Thời điểm chạy: với class gốc, ngay khi object được tạo, trước thân constructor; với class con, ngay sau khi `super()` trả về.

Điểm 4 giải thích một câu hỏi hay gặp: viết `handleClick = () => {...}` dạng field (phổ biến trong React class component) thì mỗi instance có **một hàm riêng**, gắn sẵn `this` vì arrow function lấy `this` của lúc field được khởi tạo, tức là instance. Đổi lại, hàm không còn được chia sẻ qua prototype như method thường.

**Private field `#password`** thật sự private: engine gắn vào mỗi instance một slot ẩn mà chỉ code nằm trong thân class mới truy cập được; viết `admin.#password` ở ngoài class là **lỗi cú pháp**, phát hiện ngay lúc parse. Private field không nằm trên prototype chain, không bị `Object.keys` hay `JSON.stringify` nhìn thấy. Khác với quy ước `_secret` chỉ là "xin đừng đụng vào".

Ngoài ra class có vài khác biệt thật so với constructor function, nên gọi nó là "chỉ là đường cú pháp" không hoàn toàn đúng:
- Code trong class luôn ở **strict mode**.
- Gọi class mà **không có `new`** ném `TypeError`.
- Method không enumerable (không hiện trong `for...in`).
- Khai báo class **không được hoisting như function**: dùng trước khi khai báo sẽ lỗi (temporal dead zone, giống `let`).
:::
:::en
## 5. Class syntax: what the engine creates

`class` is a cleaner, clearer way to write the same mechanism. When the engine meets the `class User { ... }` declaration in the example below, it creates:

1. **A function `User`** whose body is the `constructor`. `typeof User === 'function'`.
2. **The object `User.prototype`**, and each ordinary method (`greet`, `checkPassword`, the `displayName` getter) is defined on it as **non-enumerable**.
3. **`static` members** (`count`, `fromJSON`) placed directly on the `User` function.
4. **Class fields** (`#password`, and public fields like `count = 0` without `static`) do **not** live on the prototype. They're a list of "things to do" that runs **each time an instance is created**, creating own properties (or private slots) on each object. When: in a base class, as soon as the object is created, before the constructor body; in a subclass, right after `super()` returns.

Point 4 answers a common question: writing `handleClick = () => {...}` as a field (popular in React class components) gives each instance **its own function**, with `this` pre-bound because the arrow function captures the `this` at field initialization, i.e. the instance. The trade-off is that the function is no longer shared through the prototype like an ordinary method.

**The private field `#password`** is truly private: the engine attaches a hidden slot to each instance that only code inside the class body can access; writing `admin.#password` outside the class is a **syntax error**, caught at parse time. Private fields aren't on the prototype chain and aren't seen by `Object.keys` or `JSON.stringify`. Unlike the `_secret` convention, which just means "please don't touch".

Classes also have real differences from constructor functions, so calling them "just syntactic sugar" isn't quite right:
- Class bodies always run in **strict mode**.
- Calling a class **without `new`** throws a `TypeError`.
- Methods are non-enumerable (they don't show up in `for...in`).
- Class declarations **aren't hoisted like functions**: using one before its declaration throws (temporal dead zone, like `let`).
:::

```js
class User {
  static count = 0 // on the User function itself
  #password        // private slot on each instance

  constructor(name, password) {
    this.name = name
    this.#password = password
    User.count++
  }

  greet() {
    return `Hi, I'm ${this.name}` // lives on User.prototype, non-enumerable
  }

  checkPassword(input) {
    return input === this.#password // ⚠️ demo only: never store plain passwords
  }

  get displayName() {
    return this.name.toUpperCase()
  }

  static fromJSON(json) {
    const { name, password } = JSON.parse(json)
    return new User(name, password)
  }
}

class Admin extends User {
  role = 'admin' // field: runs right after super() returns

  constructor(name, password, permissions) {
    // console.log(this) here -> ReferenceError: `this` is not initialized yet
    super(name, password) // the base constructor creates the object
    this.permissions = permissions
  }

  greet() {
    return `${super.greet()} (admin)` // override + call parent
  }
}

const admin = new Admin('Chi', 'x', ['delete'])
admin.greet() // "Hi, I'm Chi (admin)"
admin instanceof User // true
typeof User // "function": a class is still a function
Object.keys(admin) // ['name', 'role', 'permissions']: no #password, no methods
// admin.#password       // SyntaxError outside the class
```

:::vi
## 6. `extends` và `super`: hai chuỗi được nối

`class Admin extends User` nối **hai** chuỗi prototype cùng lúc, như sơ đồ dưới:

1. `Admin.prototype.[[Prototype]] = User.prototype`: instance của `Admin` tra cứu được method của `User`. Đây là chuỗi "kế thừa method instance".
2. `Admin.[[Prototype]] = User`: bản thân hàm `Admin` tra cứu lên hàm `User`, nên `Admin.fromJSON` và `Admin.count` dùng được. Đây là lý do static member cũng được kế thừa.

**Vì sao phải gọi `super()` trước khi dùng `this`.** Với class con, engine **không tự tạo object** ở bước 1 của `new` như constructor function. Trong constructor của `Admin`, `this` ở trạng thái chưa khởi tạo. Gọi `super(name, password)` mới chạy constructor của `User`, và chính constructor gốc (ở cuối chuỗi) tạo ra object, đặt `[[Prototype]]` của nó là `Admin.prototype` (nhờ biết `new.target` là `Admin`), rồi trả về. Lúc đó `this` trong `Admin` mới được gắn với object, và field `role` mới được khởi tạo. Thiết kế này tồn tại để kế thừa được các kiểu có sẵn như `Error`, `Array`, `Map`: những object này cần được tạo bởi chính constructor gốc để có cấu trúc nội bộ đặc biệt (ví dụ mảng có `length` tự cập nhật). Constructor function kiểu cũ không làm được điều này một cách đúng đắn.

**`super.greet()` tìm method ở đâu.** Mỗi method trong class nhớ object chứa nó (gọi là *home object*, ở đây là `Admin.prototype`). `super.greet` nghĩa là: bắt đầu tra cứu từ `[[Prototype]]` của home object, tức `User.prototype`, rồi gọi hàm tìm được với `this` hiện tại (vẫn là `admin`). Vì dựa vào home object chứ không dựa vào `this`, `super` hoạt động đúng cả khi chuỗi kế thừa có nhiều tầng.

Bảng sau sơ đồ theo dõi quá trình `new Admin('Chi', 'x', ['delete'])`.
:::
:::en
## 6. `extends` and `super`: two chains get linked

`class Admin extends User` links **two** prototype chains at once, as the diagram below shows:

1. `Admin.prototype.[[Prototype]] = User.prototype`: `Admin` instances can look up `User`'s methods. That's the "instance method inheritance" chain.
2. `Admin.[[Prototype]] = User`: the `Admin` function itself looks up to the `User` function, so `Admin.fromJSON` and `Admin.count` work. That's why static members are inherited too.

**Why you must call `super()` before using `this`.** In a subclass, the engine **doesn't create the object** in step 1 of `new` the way it does for a constructor function. Inside `Admin`'s constructor, `this` is uninitialized. Calling `super(name, password)` runs `User`'s constructor, and the base constructor (at the end of the chain) is what creates the object, sets its `[[Prototype]]` to `Admin.prototype` (because it knows `new.target` is `Admin`), and returns it. Only then is `this` in `Admin` bound to the object, and only then is the `role` field initialized. This design exists so built-ins like `Error`, `Array` and `Map` can be subclassed: those objects must be created by the base constructor itself to get their special internal structure (e.g. an array's self-updating `length`). Old-style constructor functions couldn't do this properly.

**Where `super.greet()` looks.** Every class method remembers the object it's defined on (its *home object*, here `Admin.prototype`). `super.greet` means: start the lookup at the home object's `[[Prototype]]`, i.e. `User.prototype`, then call the function found with the current `this` (still `admin`). Because it relies on the home object rather than on `this`, `super` works correctly even with multi-level inheritance.

The table after the diagram traces `new Admin('Chi', 'x', ['delete'])`.
:::

```mermaid
flowchart LR
    admin["admin instance"] -- "[[Prototype]]" --> AP["Admin.prototype: greet"]
    AP -- "[[Prototype]]" --> UP["User.prototype: greet, checkPassword"]
    UP -- "[[Prototype]]" --> OP["Object.prototype"]
    A["function Admin"] -- "[[Prototype]]" --> U["function User: count, fromJSON"]
    U -- "[[Prototype]]" --> FP["Function.prototype"]
    A -. ".prototype" .-> AP
    U -. ".prototype" .-> UP
```

| Bước / Step | Đang chạy / Running | `this` | Own properties của object / Object's own props |
|---|---|---|---|
| 1 | Constructor `Admin` bắt đầu / starts | chưa khởi tạo / uninitialized | (chưa có object / no object yet) |
| 2 | `super(...)` → constructor `User` | object mới, prototype = `Admin.prototype` / new object | `#password` slot |
| 3 | Thân `User`: `this.name`, `this.#password`, `User.count++` | object đó / that object | `name`, `#password` |
| 4 | `super()` trả về, field của `Admin` chạy / returns, `Admin` fields run | object đó / that object | `name`, `#password`, `role` |
| 5 | Phần còn lại của `Admin`: `this.permissions` / rest of `Admin` | object đó / that object | `name`, `#password`, `role`, `permissions` |

:::vi
## 7. Trong thực tế frontend

- **Composition hơn inheritance.** Chuỗi kế thừa sâu (`Animal → Mammal → Dog → ServiceDog`) khó thay đổi: sửa lớp cha có thể làm hỏng mọi lớp con, và muốn biết `dog.speak()` thực sự chạy hàm nào phải lần qua bốn object. Trong frontend hiện đại, nhất là React, ta ghép hành vi bằng hàm, custom hook và component lồng nhau thay vì kế thừa. Chính tài liệu React cũng khuyên dùng composition.
- **Class vẫn hữu ích** cho: lỗi tuỳ chỉnh (`class ApiError extends Error`), SDK/service có trạng thái (một API client giữ base URL và token), cấu trúc dữ liệu, và code dạng OOP như game hoặc editor.
- **Không sửa prototype của object có sẵn** (`Array.prototype.myFn = ...`). Gọi là "monkey patching": mọi mảng trong toàn bộ trang, kể cả của thư viện khác, đều thấy thay đổi qua chuỗi tra cứu. Nó có thể xung đột với thư viện khác hoặc với method mà chuẩn JavaScript thêm vào sau này. Đã từng có những trường hợp tên method chuẩn mới phải đổi vì trùng với thư viện cũ đã patch prototype.
- **Hiệu năng:** engine tối ưu việc tra cứu bằng cách giả định "hình dạng" của object và prototype ổn định. Đổi prototype của object đã tạo (`Object.setPrototypeOf`) phá giả định đó và có thể làm code chậm đi; tốt nhất là xác định prototype khi tạo object.

Phần hiểu sâu về các nguyên lý OOP có ở bài [OOP](#/cs-foundations/fresher/oop), còn chuyện engine tối ưu object ra sao ở bài [JavaScript engine](#/frontend/senior/js-engine).
:::
:::en
## 7. In frontend practice

- **Composition over inheritance.** Deep inheritance chains (`Animal → Mammal → Dog → ServiceDog`) are hard to change: modifying a parent can break every child, and finding out which function `dog.speak()` really runs means walking four objects. In modern frontend work, especially React, we combine behaviour with functions, custom hooks and nested components instead of inheritance. React's own docs recommend composition.
- **Classes are still useful** for: custom errors (`class ApiError extends Error`), stateful SDKs/services (an API client holding a base URL and token), data structures, and OOP-style code like games or editors.
- **Don't modify built-in prototypes** (`Array.prototype.myFn = ...`). This is "monkey patching": every array on the page, including other libraries', sees the change through the lookup chain. It can clash with other libraries or with methods the JavaScript standard adds later. There have been cases where a new standard method had to be renamed because an old library had patched a prototype with the same name.
- **Performance:** engines optimize lookups by assuming objects' and prototypes' "shapes" stay stable. Changing an existing object's prototype (`Object.setPrototypeOf`) breaks that assumption and can slow code down; decide the prototype when creating the object.

OOP principles are covered in [OOP](#/cs-foundations/fresher/oop), and how engines optimize objects in [JavaScript engines](#/frontend/senior/js-engine).
:::

```js
// A typical, legitimate use of class in a frontend codebase
class ApiError extends Error {
  constructor(status, message) {
    super(message)      // Error's constructor creates the real error object (with stack)
    this.name = 'ApiError'
    this.status = status
  }
}

try {
  throw new ApiError(404, 'Not found')
} catch (e) {
  if (e instanceof ApiError && e.status === 404) showNotFound()
}

// Field arrow function: one function per instance, `this` always bound
class Counter {
  count = 0
  increment = () => { this.count++ } // safe to pass as a callback
}
const c = new Counter()
const fn = c.increment
fn() // c.count === 1
```

:::vi
## 8. Lỗi hay gặp

- **Quên `super()`** trong constructor lớp con, hoặc dùng `this` trước `super()`: `ReferenceError`, vì object chưa được constructor gốc tạo ra.
- **Truyền method làm callback và mất `this`** (xem bài [closure và this](#/frontend/junior/closure-this)): `this` được quyết định bởi cách gọi, không bởi nơi hàm nằm.
- **Dùng arrow function cho method trên prototype**: `User.prototype.greet = () => this.name` sẽ không có `this` của instance.
- **Nhầm `__proto__` với `.prototype`.**
- **Dùng `for...in` trên object** và vô tình duyệt cả thuộc tính kế thừa enumerable. Dùng `Object.keys`, `Object.entries` (chỉ own property) hoặc kiểm tra `Object.hasOwn`.
- **Đặt dữ liệu kiểu mảng/object lên prototype**: `push` là đọc rồi sửa, không phải gán, nên mọi instance dùng chung một mảng.
- **Dùng `instanceof` để kiểm tra mảng** qua iframe hoặc giữa nhiều bản của cùng một thư viện; dùng `Array.isArray` hoặc kiểm tra theo hình dạng dữ liệu.
- **Kế thừa quá sâu** khi composition đơn giản hơn.
:::
:::en
## 8. Common mistakes

- **Forgetting `super()`** in a subclass constructor, or using `this` before `super()`: `ReferenceError`, because the base constructor hasn't created the object yet.
- **Passing a method as a callback and losing `this`** (see [closures and this](#/frontend/junior/closure-this)): `this` is decided by how a function is called, not where it lives.
- **Using an arrow function for a prototype method**: `User.prototype.greet = () => this.name` won't get the instance as `this`.
- **Confusing `__proto__` with `.prototype`.**
- **Using `for...in` on objects** and accidentally iterating enumerable inherited properties. Use `Object.keys`, `Object.entries` (own properties only) or check `Object.hasOwn`.
- **Putting arrays/objects on the prototype**: `push` is a read-then-mutate, not an assignment, so every instance shares one array.
- **Using `instanceof` to check arrays** across iframes or between several copies of the same library; use `Array.isArray` or check the data's shape.
- **Inheriting too deeply** when composition would be simpler.
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. Prototype chain là gì? / What is the prototype chain?</summary>

:::vi
Mỗi object trong JavaScript có một liên kết ẩn `[[Prototype]]` tới một object khác. Khi đọc một thuộc tính không có trên object, engine đi theo liên kết đó, rồi tiếp tục lên trên cho tới khi gặp `null` thì trả `undefined`. Chuỗi đó là prototype chain. Mảng gọi được `.map` vì `map` nằm trên `Array.prototype`, và gọi được `.toString` vì cuối chuỗi là `Object.prototype`. Khi method được tìm thấy trên prototype, `this` vẫn là object ban đầu vì `this` do cách gọi quyết định. Phép gán thì thường không đi lên chuỗi mà tạo own property, che giá trị kế thừa.
:::
:::en
Every JavaScript object has a hidden `[[Prototype]]` link to another object. When you read a property the object doesn't have, the engine follows that link and keeps going up until it hits `null`, then returns `undefined`. That chain is the prototype chain. Arrays can call `.map` because `map` lives on `Array.prototype`, and `.toString` because the chain ends at `Object.prototype`. When a method is found on a prototype, `this` is still the original object because the call site decides `this`. Assignment usually doesn't walk the chain; it creates an own property that shadows the inherited one.
:::

</details>

<details>
<summary>Q2. Từ khoá new làm những gì? / What does the new keyword do?</summary>

:::vi
Với constructor function, bốn bước: tạo một object rỗng; đặt prototype của nó là giá trị hiện tại của `Constructor.prototype`; gọi constructor với `this` là object mới; cuối cùng trả về object đó, trừ khi constructor tự trả về một object khác. Tôi có thể viết lại bằng `Object.create(Ctor.prototype)` rồi `Ctor.apply(obj, args)`. Với class con thì khác một chút: object không được tạo ở bước đầu mà do constructor gốc tạo ra khi gọi `super()`, đó là lý do phải gọi `super()` trước khi dùng `this`.
:::
:::en
For a constructor function, four steps: create an empty object; set its prototype to the current value of `Constructor.prototype`; call the constructor with `this` set to the new object; finally return that object, unless the constructor returns a different object itself. I could re-implement it with `Object.create(Ctor.prototype)` and `Ctor.apply(obj, args)`. Subclasses differ slightly: the object isn't created up front but by the base constructor when `super()` is called, which is why you must call `super()` before using `this`.
:::

</details>

<details>
<summary>Q3. Class trong JavaScript có phải class thật như Java không? / Are JavaScript classes real classes like in Java?</summary>

:::vi
Không hẳn. `class` tạo ra một hàm, method nằm trên `.prototype` dưới dạng không enumerable, static nằm trên chính hàm, và `extends` nối hai chuỗi prototype: một cho instance, một cho static. Ở runtime vẫn chỉ có object nối với nhau. Tuy vậy nó không chỉ là đường cú pháp thuần, vì có vài khác biệt thật: luôn strict mode, bắt buộc gọi bằng `new`, class con để constructor gốc tạo object nên kế thừa được `Error` hay `Array`, và private field `#` thật sự private. So với Java, JavaScript không có interface hay abstract class ở cấp ngôn ngữ; TypeScript bổ sung các khái niệm đó ở mức kiểu.
:::
:::en
Not exactly. `class` creates a function, methods go on `.prototype` as non-enumerable, statics go on the function itself, and `extends` links two prototype chains: one for instances, one for statics. At run time there are still only linked objects. It's not purely sugar, though: always strict mode, must be called with `new`, subclasses let the base constructor create the object so `Error` or `Array` can be extended, and `#` private fields are truly private. Compared to Java, JavaScript has no interfaces or abstract classes at the language level; TypeScript adds those at the type level.
:::

</details>

<details>
<summary>Q4. Đoán output / Predict the output</summary>

```js
function Team() {}
Team.prototype.members = []

const a = new Team()
const b = new Team()
a.members.push('An')
b.members.push('Bình')

console.log(a.members.length, b.members.length, a.hasOwnProperty('members'))
```

:::vi
Kết quả: `2 2 false`. `a.members.push(...)` không phải phép gán: đó là phép đọc `a.members`, không có own property nên engine đi lên `Team.prototype` và lấy ra **một** mảng duy nhất, rồi `push` sửa mảng đó. `b` cũng đọc ra đúng mảng đó. Không có own property nào được tạo. Cách đúng là khởi tạo `this.members = []` trong constructor, hoặc dùng class field `members = []`, để mỗi instance có mảng riêng.
:::
:::en
Output: `2 2 false`. `a.members.push(...)` isn't an assignment: it's a read of `a.members`; there's no own property, so the engine walks up to `Team.prototype` and gets **one** shared array, then `push` mutates it. `b` reads the very same array. No own property is created. The fix is initializing `this.members = []` in the constructor, or using a class field `members = []`, so each instance gets its own array.
:::

</details>

<details>
<summary>Q5. Method khai báo thường và arrow function dạng class field khác nhau thế nào? / How does a regular method differ from an arrow function class field?</summary>

:::vi
Method thường được định nghĩa một lần trên `ClassName.prototype` và mọi instance dùng chung qua prototype chain; `this` phụ thuộc cách gọi, nên truyền `obj.method` làm callback sẽ mất `this`. Arrow function dạng field, như `handleClick = () => {}`, được tạo lại mỗi lần khởi tạo instance và gắn thành own property, với `this` cố định là instance, nên truyền làm callback an toàn. Đổi lại mỗi instance tốn một hàm riêng, không override được qua `super` như method, và không nằm trên prototype nên khó mock trong test hơn.
:::
:::en
A regular method is defined once on `ClassName.prototype` and shared by every instance through the prototype chain; `this` depends on the call site, so passing `obj.method` as a callback loses `this`. An arrow function field like `handleClick = () => {}` is created anew at each instance's initialization as an own property, with `this` fixed to the instance, so it's safe as a callback. The trade-off: one function per instance, it can't be reached through `super` like a method, and since it's not on the prototype it's harder to mock in tests.
:::

</details>

<details>
<summary>Q6. Vì sao React ưu tiên composition thay vì inheritance? / Why does React favour composition over inheritance?</summary>

:::vi
Kế thừa gắn chặt lớp con với chi tiết của lớp cha, chuỗi càng sâu càng khó thay đổi và khó biết method thực sự đến từ tầng nào. Với giao diện, ta thường cần ghép nhiều hành vi độc lập, như có tooltip, có loading, có quyền truy cập, mà kế thừa đơn chỉ cho một cha. Composition qua `children`, props, và custom hook cho phép ghép những mảnh nhỏ một cách linh hoạt và dễ test hơn.
:::
:::en
Inheritance couples a subclass to its parent's internals; the deeper the chain, the harder it is to change and to see which level a method really comes from. UIs usually need to combine several independent behaviours, like having a tooltip, a loading state and permission checks, while single inheritance gives you one parent. Composition through `children`, props and custom hooks lets you combine small pieces flexibly and test them more easily.
:::

</details>

:::vi
## 10. Tóm tắt

- Ở runtime chỉ có object; mỗi object có `[[Prototype]]`, đọc thuộc tính thì đi theo chuỗi tới `null`, `this` do cách gọi quyết định.
- Gán thuộc tính thường tạo own property (shadowing); chỉ setter hoặc thuộc tính không ghi được trên chuỗi mới thay đổi điều đó.
- `.prototype` chỉ có trên hàm và trở thành prototype của object tạo bằng `new`; `instanceof` đi lên chuỗi tìm `.prototype` đó.
- `new`: tạo object, nối prototype, gọi constructor với `this`, trả object (trừ khi constructor trả object khác).
- `class` tạo hàm, method trên prototype, static trên hàm; field và private field được tạo trên từng instance.
- `extends` nối hai chuỗi (instance và static); class con phải gọi `super()` trước khi dùng `this` vì constructor gốc tạo object.
- Ưu tiên composition; không sửa prototype có sẵn; không đặt dữ liệu mutable lên prototype.
:::
:::en
## 10. Summary

- At run time there are only objects; each has a `[[Prototype]]`, property reads walk the chain to `null`, and the call site decides `this`.
- Assignment usually creates an own property (shadowing); only a setter or a non-writable property on the chain changes that.
- `.prototype` exists only on functions and becomes the prototype of objects made with `new`; `instanceof` walks the chain looking for it.
- `new`: create an object, link the prototype, call the constructor with `this`, return the object (unless the constructor returns another object).
- `class` creates a function, methods on the prototype, statics on the function; fields and private fields are created on each instance.
- `extends` links two chains (instances and statics); a subclass must call `super()` before `this` because the base constructor creates the object.
- Prefer composition; don't modify built-in prototypes; don't put mutable data on a prototype.
:::
