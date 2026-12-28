---
title_vi: TypeScript cơ bản
title_en: TypeScript basics
summary_vi: TypeScript thêm hệ thống kiểu tĩnh vào JavaScript để bắt lỗi trước khi chạy. Bài này giải thích trình biên dịch làm gì từ lúc đọc code đến lúc xuất JavaScript, cái gì bị xoá và cái gì còn lại, checker suy ra kiểu và thu hẹp kiểu theo luồng điều khiển ra sao, structural typing, rồi đi qua interface và type, union, generic, any và unknown, và cách dùng với React.
summary_en: TypeScript adds a static type system to JavaScript to catch bugs before the code runs. This explains what the compiler does from reading code to emitting JavaScript, what gets erased and what survives, how the checker infers types and narrows them through control flow, structural typing, then covers interface vs type, unions, generics, any vs unknown, and using it with React.
tags: typescript, javascript, react, interview
---

:::vi
## 1. Vì sao cần TypeScript?

JavaScript là ngôn ngữ **kiểu động**: biến có thể giữ bất kỳ kiểu nào, và lỗi kiểu chỉ lộ ra **lúc chạy**, thường là trên máy người dùng: `Cannot read properties of undefined`, `x.map is not a function`, gõ sai tên thuộc tính `user.adress`.

**TypeScript** là một siêu tập (superset) của JavaScript: mọi code JS hợp lệ về cú pháp đều là TS, cộng thêm **chú thích kiểu (type annotation)**. Trình biên dịch (`tsc`) hoặc editor kiểm tra kiểu lúc viết code, rồi **xoá hết thông tin kiểu** để ra JavaScript thuần.

Lợi ích thực tế:
- Bắt lỗi sớm: truyền sai tham số, quên xử lý `null`, gõ sai tên.
- Autocomplete và "go to definition" chính xác trong editor (editor chạy chính trình kiểm tra kiểu của TS ở chế độ nền).
- Refactor an toàn: đổi tên một trường, compiler chỉ ra mọi chỗ cần sửa.
- Kiểu đóng vai trò tài liệu sống cho API và component.

Điều cần nhớ: **kiểu chỉ tồn tại lúc biên dịch**. Lúc chạy không còn gì, nên TypeScript **không** kiểm tra dữ liệu từ API hay từ người dùng. Muốn kiểm tra lúc chạy phải dùng thư viện như Zod (xem [validate hai phía](#/fullstack/junior/shared-validation)). Phần 2 giải thích vì sao.
:::
:::en
## 1. Why TypeScript?

JavaScript is **dynamically typed**: a variable can hold anything, and type errors only show up **at run time**, often on the user's machine: `Cannot read properties of undefined`, `x.map is not a function`, a typo like `user.adress`.

**TypeScript** is a superset of JavaScript: any syntactically valid JS is TS, plus **type annotations**. The compiler (`tsc`) or your editor checks types as you write, then **strips all type information** to emit plain JavaScript.

Practical benefits:
- Catch bugs early: wrong arguments, unhandled `null`, typos.
- Accurate autocomplete and "go to definition" in the editor (the editor runs TypeScript's own checker in the background).
- Safe refactoring: rename a field and the compiler lists every place to fix.
- Types act as living documentation for APIs and components.

Remember: **types exist only at compile time**. Nothing remains at run time, so TypeScript does **not** validate data from an API or from users. Runtime checks need a library such as Zod (see [validating on both sides](#/fullstack/junior/shared-validation)). Section 2 explains why.
:::

:::vi
## 2. Trình biên dịch làm gì: kiểm tra và xuất là hai việc tách rời

Khi `tsc` xử lý một dự án, nó đi qua các giai đoạn sau:

1. **Scanner và parser:** đọc mã nguồn, tách thành token, dựng **cây cú pháp (AST)**. Lỗi cú pháp (thiếu ngoặc) được báo ở đây.
2. **Binder:** đi qua AST, tạo **symbol** cho mỗi khai báo (biến, hàm, interface...), xác định scope, và dựng **đồ thị luồng điều khiển** (control flow graph): ghi lại các nhánh `if`, `return`, `throw`, vòng lặp. Đồ thị này là nền tảng cho narrowing ở phần 5.
3. **Checker:** phần lớn nhất và chậm nhất. Nó tính kiểu cho từng biểu thức, so sánh kiểu ở mỗi phép gán, mỗi lời gọi hàm, và sinh ra lỗi kiểu. Checker làm việc "lười": chỉ tính kiểu khi có ai cần đến.
4. **Emitter:** sinh ra file `.js` bằng cách **xoá cú pháp kiểu** và, nếu cần, hạ cú pháp mới xuống phiên bản cũ hơn theo `target` (ví dụ đổi optional chaining thành điều kiện). Nó cũng có thể sinh file `.d.ts` chứa kiểu cho người dùng thư viện.

Điểm mấu chốt: **emitter không cần kết quả của checker**. Mặc định `tsc` vẫn xuất JavaScript dù có lỗi kiểu (trừ khi bật `noEmitOnError`). Lỗi kiểu là lời cảnh báo cho lập trình viên, không phải thứ được nhúng vào code chạy.

Điều này dẫn tới một sự thật quan trọng trong dự án frontend: **Vite, esbuild, SWC hay Babel không kiểm tra kiểu**. Chúng chỉ làm bước 4: xoá kiểu từng file một cách cực nhanh. Vì vậy dev server vẫn chạy dù code có lỗi kiểu, và bạn phải chạy `tsc --noEmit` (trong CI hoặc trước khi commit) để thật sự kiểm tra. Cũng vì các công cụ này xử lý **từng file riêng lẻ**, không nhìn thấy file khác, nên có tuỳ chọn `isolatedModules`: nó báo lỗi những cú pháp mà muốn xoá đúng thì phải biết thông tin ở file khác (ví dụ re-export một thứ mà không biết đó là kiểu hay giá trị; khi đó dùng `export type`).
:::
:::en
## 2. What the compiler does: checking and emitting are separate jobs

When `tsc` processes a project, it goes through these stages:

1. **Scanner and parser:** read the source, split it into tokens, build an **abstract syntax tree (AST)**. Syntax errors (a missing bracket) are reported here.
2. **Binder:** walk the AST, create a **symbol** for each declaration (variable, function, interface...), work out scopes, and build the **control flow graph**: recording `if` branches, `return`, `throw`, loops. This graph is the foundation of narrowing in section 5.
3. **Checker:** the largest and slowest part. It computes the type of each expression, compares types at every assignment and function call, and produces type errors. The checker is "lazy": it computes a type only when something needs it.
4. **Emitter:** produce `.js` files by **erasing type syntax** and, if needed, lowering newer syntax to an older version per `target` (e.g. turning optional chaining into conditionals). It can also produce `.d.ts` files holding types for library consumers.

The crux: **the emitter doesn't need the checker's results**. By default `tsc` emits JavaScript even when there are type errors (unless `noEmitOnError` is on). Type errors are warnings for the developer, not something baked into the running code.

That leads to an important fact in frontend projects: **Vite, esbuild, SWC and Babel don't type-check**. They only do step 4: strip types file by file, very fast. So the dev server keeps running even with type errors, and you must run `tsc --noEmit` (in CI or before committing) to actually check. And because these tools process **each file in isolation**, without seeing other files, there's the `isolatedModules` option: it flags syntax that can't be erased correctly without information from other files (e.g. re-exporting something without knowing whether it's a type or a value; use `export type` then).
:::

```mermaid
flowchart LR
    SRC["user.ts"] --> P["Scanner and parser: AST"]
    P --> B["Binder: symbols, scopes, control flow graph"]
    B --> C["Checker: compute and compare types"]
    C --> ERR["Type errors in editor or CI"]
    B --> E["Emitter: erase types, lower syntax"]
    E --> JS["user.js runs in browser"]
    V["Vite, esbuild, SWC"] --> E2["Per-file type stripping only, no checker"]
    E2 --> JS
```

:::vi
### Cái gì bị xoá, cái gì còn lại

Phần lớn cú pháp TypeScript là **chỉ có ở tầng kiểu** và biến mất hoàn toàn: chú thích kiểu, `interface`, `type`, tham số generic `<T>`, `as`, dấu `!`, `import type`. Nhưng có vài tính năng TypeScript **sinh ra code chạy thật**, nên không xoá được: `enum` (sinh ra một object), `namespace`, và *parameter properties* (`constructor(private name: string)` sinh ra phép gán `this.name = name`). Đây là lý do một số team tránh `enum` và dùng union literal thay thế, và vì sao chế độ "chỉ xoá kiểu" mới hơn của một số công cụ (ví dụ Node.js chạy trực tiếp file `.ts`) không hỗ trợ các cú pháp này.

Ví dụ ngay dưới đây cho thấy file TypeScript và JavaScript được xuất ra cạnh nhau. Để ý `as User` biến mất không để lại dấu vết: lúc chạy không có gì kiểm tra rằng dữ liệu thật sự là `User`.
:::
:::en
### What gets erased and what survives

Most TypeScript syntax is **type-level only** and disappears completely: annotations, `interface`, `type`, generic parameters `<T>`, `as`, `!`, `import type`. But a few TypeScript features **produce real runtime code**, so they can't be erased: `enum` (emits an object), `namespace`, and *parameter properties* (`constructor(private name: string)` emits `this.name = name`). That's why some teams avoid `enum` in favour of literal unions, and why newer "strip types only" modes in some tools (e.g. Node.js running `.ts` files directly) don't support these constructs.

The example right below shows a TypeScript file next to the JavaScript it emits. Notice `as User` vanishes without a trace: at run time nothing checks that the data really is a `User`.
:::

```ts
// user.ts (input)
interface User { id: number; name: string }
type Role = 'admin' | 'member'
enum Level { Low, High }

export async function loadUser(id: number): Promise<User> {
  const res = await fetch(`/api/users/${id}`)
  return (await res.json()) as User
}
export const defaultRole: Role = 'member'
export const level = Level.High
```

```js
// user.js (emitted): interface, type alias, annotations and `as` are gone
var Level;
(function (Level) {
  Level[Level["Low"] = 0] = "Low";
  Level[Level["High"] = 1] = "High";
})(Level || (Level = {}));                 // enum survives as a real object

export async function loadUser(id) {
  const res = await fetch(`/api/users/${id}`)
  return (await res.json())                 // no runtime check of the shape
}
export const defaultRole = 'member'
export const level = Level.High
```

:::vi
## 3. Structural typing: so hình dạng, không so tên

Java hay C# dùng **nominal typing**: hai class khác tên là hai kiểu khác nhau dù giống hệt nhau. TypeScript dùng **structural typing**: một giá trị gán được vào kiểu `T` nếu nó **có đủ các thuộc tính** mà `T` yêu cầu, với kiểu phù hợp. Tên không quan trọng. Thiết kế này khớp với cách JavaScript thực sự hoạt động: code JS chỉ quan tâm object có thuộc tính cần dùng hay không.

Khi checker kiểm tra `const p: Point = value`, nó làm:
1. Lấy danh sách thuộc tính bắt buộc của `Point` (`x: number`, `y: number`).
2. Với mỗi thuộc tính, kiểm tra `value` có thuộc tính đó không và kiểu của nó có gán được vào kiểu yêu cầu không (đệ quy nếu là object lồng nhau).
3. Thuộc tính **thừa** trên `value` thì bỏ qua: một object `{ x, y, z }` vẫn là một `Point` hợp lệ.

Có một ngoại lệ đáng nhớ: **excess property check**. Nếu bạn gán trực tiếp một **object literal mới viết** (`const p: Point = { x: 1, y: 2, z: 3 }`), TS báo lỗi thuộc tính thừa `z`. Lý do: object literal này không ai khác dùng, nên thuộc tính thừa gần như chắc chắn là gõ nhầm (ví dụ `{ colour: 'red' }` thay vì `color`). Nhưng nếu object đã được gán vào một biến trước rồi mới truyền vào, kiểm tra này không áp dụng, vì biến đó có thể được dùng ở chỗ khác cần thuộc tính kia.
:::
:::en
## 3. Structural typing: compare shapes, not names

Java and C# use **nominal typing**: two classes with different names are different types even if identical. TypeScript uses **structural typing**: a value is assignable to type `T` if it **has every property** `T` requires, with compatible types. Names don't matter. This design matches how JavaScript actually works: JS code only cares whether an object has the properties it uses.

When the checker verifies `const p: Point = value`, it:
1. Gets the required properties of `Point` (`x: number`, `y: number`).
2. For each, checks that `value` has it and that its type is assignable to the required type (recursively for nested objects).
3. Ignores **extra** properties on `value`: an object `{ x, y, z }` is still a valid `Point`.

One exception worth remembering: the **excess property check**. If you directly assign a **freshly written object literal** (`const p: Point = { x: 1, y: 2, z: 3 }`), TS reports the extra `z`. The reason: nobody else uses that literal, so an extra property is almost certainly a typo (e.g. `{ colour: 'red' }` instead of `color`). But if the object was first stored in a variable and then passed in, the check doesn't apply, since that variable may be used elsewhere where the property matters.
:::

```ts
type Point = { x: number; y: number }

class Vector { constructor(public x: number, public y: number) {} }
const p1: Point = new Vector(1, 2) // ✅ structural: Vector has x and y

const p3d = { x: 1, y: 2, z: 3 }
const p2: Point = p3d             // ✅ extra z is fine on a non-fresh object
// const p4: Point = { x: 1, y: 2, z: 3 } // ❌ excess property 'z' on a fresh literal
```

:::vi
## 4. Kiểu cơ bản và type inference: checker suy ra kiểu thế nào

Các kiểu nguyên thuỷ: `string`, `number`, `boolean`, `null`, `undefined`, `bigint`, `symbol`. Mảng: `string[]` hoặc `Array<string>`. Tuple (mảng có độ dài và kiểu từng vị trí cố định): `[string, number]`. Object: mô tả bằng `type` hoặc `interface`.

**Type inference:** TypeScript tự suy ra kiểu khi có thể. Checker dùng vài quy tắc chính:

1. **Từ giá trị khởi tạo.** `let n = 5` suy ra `number`.
2. **Literal và widening.** `const s = 'a'` có kiểu literal `'a'` vì `const` không bao giờ đổi. `let s = 'a'` bị **mở rộng (widen)** thành `string`, vì `let` có thể được gán chuỗi khác sau này. Thuộc tính của object cũng bị mở rộng: `{ status: 'idle' }` có kiểu `{ status: string }`, đó là lý do đôi khi cần `as const`.
3. **Kiểu chung của mảng.** `[1, 'a']` suy ra `(string | number)[]`: checker hợp các kiểu phần tử lại.
4. **Contextual typing (suy ra từ ngữ cảnh).** Trong `users.map((u) => u.name)`, bạn không chú thích `u`, nhưng checker biết `map` của `User[]` nhận callback có tham số `User`, nên `u` là `User`. Kiểu chảy **từ chỗ dùng vào trong hàm**.
5. **Kiểu trả về.** Không chú thích thì checker hợp kiểu của mọi câu `return`.
6. **Suy ra tham số generic.** Gọi `first([1, 2])` thì checker so `T[]` với `number[]` và suy ra `T = number`.

Thông lệ tốt: chú thích **tham số hàm** và **kiểu trả về của hàm public**, để TS suy ra biến cục bộ. Chú thích kiểu trả về giúp lỗi được báo **ngay trong hàm** thay vì lan ra mọi chỗ gọi.

Một số kiểu đặc biệt:
- **`any`:** tắt kiểm tra kiểu hoàn toàn, và "lây": `any.foo` cũng là `any`.
- **`unknown`:** "chưa biết kiểu gì", an toàn hơn `any` vì bắt buộc phải thu hẹp trước khi dùng.
- **`void`:** hàm không trả về giá trị có ý nghĩa.
- **`never`:** kiểu rỗng, không có giá trị nào. Xuất hiện khi hàm luôn ném lỗi, hoặc khi narrowing đã loại hết mọi khả năng.

Bật **`strict: true`** trong `tsconfig.json`. Quan trọng nhất trong đó là `strictNullChecks`: không có nó, `null` và `undefined` gán được vào mọi kiểu và TS bỏ qua loại lỗi phổ biến nhất.
:::
:::en
## 4. Basic types and type inference: how the checker infers

Primitive types: `string`, `number`, `boolean`, `null`, `undefined`, `bigint`, `symbol`. Arrays: `string[]` or `Array<string>`. Tuples (fixed length and per-position types): `[string, number]`. Objects: described with `type` or `interface`.

**Type inference:** TypeScript infers types where it can. The checker uses a few main rules:

1. **From the initializer.** `let n = 5` infers `number`.
2. **Literals and widening.** `const s = 'a'` has the literal type `'a'` because a `const` never changes. `let s = 'a'` is **widened** to `string`, because a `let` may be assigned another string later. Object properties are widened too: `{ status: 'idle' }` has type `{ status: string }`, which is why you sometimes need `as const`.
3. **Best common type for arrays.** `[1, 'a']` infers `(string | number)[]`: the checker unions the element types.
4. **Contextual typing.** In `users.map((u) => u.name)` you don't annotate `u`, but the checker knows `map` on `User[]` takes a callback with a `User` parameter, so `u` is `User`. The type flows **from where the function is used into the function**.
5. **Return types.** Without an annotation, the checker unions the types of all `return` statements.
6. **Generic argument inference.** Calling `first([1, 2])`, the checker matches `T[]` against `number[]` and infers `T = number`.

Good practice: annotate **function parameters** and **return types of public functions**, and let TS infer locals. A return-type annotation makes errors appear **inside the function** instead of spreading to every call site.

Special types:
- **`any`:** turns type checking off entirely, and it "spreads": `any.foo` is `any` too.
- **`unknown`:** "type not known yet", safer than `any` because you must narrow it before use.
- **`void`:** a function that returns nothing meaningful.
- **`never`:** the empty type with no values. It shows up when a function always throws, or when narrowing has ruled out every possibility.

Turn on **`strict: true`** in `tsconfig.json`. The most important part is `strictNullChecks`: without it, `null` and `undefined` are assignable to every type and TS misses the most common class of bugs.
:::

```ts
let a = 'idle'            // string (widened)
const b = 'idle'          // 'idle' (literal)
const cfg = { status: 'idle' }           // { status: string }
const cfg2 = { status: 'idle' } as const // { readonly status: 'idle' }
const mixed = [1, 'a']    // (string | number)[]

const users: User[] = []
const names = users.map((u) => u.name)   // u: User by contextual typing; names: string[]

// Annotate inputs and public outputs; let locals be inferred
function formatPrice(amount: number, currency: string = 'VND'): string {
  const formatter = new Intl.NumberFormat('vi-VN', { style: 'currency', currency }) // inferred
  return formatter.format(amount)
}

type User = {
  id: number
  name: string
  email?: string // optional: string | undefined
  readonly createdAt: Date // can't be reassigned
}
```

:::vi
## 5. Narrowing: checker theo dõi kiểu dọc theo luồng điều khiển

**Union** (`A | B`) nghĩa là giá trị thuộc một trong các kiểu. Trước khi dùng thuộc tính riêng của từng kiểu, phải **thu hẹp (narrowing)**. Cơ chế bên dưới gọi là **control flow analysis**: dùng đồ thị luồng điều khiển mà binder đã dựng, checker tính kiểu của biến **tại từng điểm trong code**, không phải một kiểu cố định cho cả hàm. Cụ thể:

1. Tại điểm khai báo, biến có kiểu đã khai báo (ví dụ `string | number | null`).
2. Gặp một **type guard** (`typeof x === 'string'`, `x === null`, `'id' in x`, `x instanceof Date`, `Array.isArray(x)`), luồng chia làm hai nhánh. Trong nhánh "đúng", kiểu được lọc chỉ còn các thành viên thoả điều kiện; trong nhánh "sai", các thành viên đó bị loại.
3. Nếu một nhánh kết thúc bằng `return` hoặc `throw`, nhánh đó không chảy tiếp xuống dưới. Vì vậy sau `if (x === null) return`, phần code còn lại thấy `x` không còn `null`.
4. Ở điểm hai nhánh gặp lại nhau, kiểu là **hợp** của kiểu ở mỗi nhánh.
5. Một **phép gán** đặt lại kiểu của biến theo giá trị mới gán.

Bảng ngay sau code theo dõi kiểu của `input` qua từng dòng. Sơ đồ sau đó vẽ các nhánh.

**Discriminated union** là trường hợp đặc biệt rất mạnh: mỗi thành viên có một trường chung với giá trị literal khác nhau (thường là `status`, `type` hay `kind`). So sánh `state.status === 'success'` lọc union chỉ còn thành viên có `status: 'success'`, nên `state.data` truy cập được. Sau khi mọi `case` đã xử lý, kiểu còn lại là `never`; gán nó vào biến kiểu `never` ở nhánh `default` tạo ra **exhaustive check**: thêm trạng thái mới mà quên xử lý thì kiểu còn lại không còn là `never` và compiler báo lỗi.

**Giới hạn cần biết:** narrowing của biến `let` có thể bị mất bên trong callback, vì callback có thể chạy sau khi biến bị gán lại. Biến `const` không bị vấn đề này. Các bản TypeScript gần đây (từ 5.4) giữ narrowing trong closure khi biến không bị gán lại sau đó, nhưng ở bản cũ hơn bạn sẽ gặp lỗi kiểu này. Ngoài ra **type predicate** (`function isUser(x): x is User`) cho phép tự viết type guard, nhưng checker **tin bạn hoàn toàn**: nếu thân hàm kiểm tra sai, kiểu cũng sai.
:::
:::en
## 5. Narrowing: the checker tracks types along control flow

A **union** (`A | B`) means the value is one of the types. Before using a member-specific property, you must **narrow** it. The mechanism underneath is **control flow analysis**: using the control flow graph the binder built, the checker computes a variable's type **at each point in the code**, not one fixed type for the whole function. Specifically:

1. At the declaration, the variable has its declared type (e.g. `string | number | null`).
2. At a **type guard** (`typeof x === 'string'`, `x === null`, `'id' in x`, `x instanceof Date`, `Array.isArray(x)`), the flow splits in two. In the "true" branch, the type is filtered to the members satisfying the condition; in the "false" branch, those members are removed.
3. If a branch ends with `return` or `throw`, it doesn't flow onwards. So after `if (x === null) return`, the rest of the code sees `x` without `null`.
4. Where two branches rejoin, the type is the **union** of the types from each branch.
5. An **assignment** resets the variable's type to that of the newly assigned value.

The table right after the code tracks the type of `input` line by line. The diagram after it draws the branches.

A **discriminated union** is a very powerful special case: each member has a shared field with a distinct literal value (usually `status`, `type` or `kind`). Comparing `state.status === 'success'` filters the union to the member with `status: 'success'`, so `state.data` is accessible. After every `case` is handled, the remaining type is `never`; assigning it to a `never` variable in the `default` branch creates an **exhaustive check**: add a new status and forget to handle it, and the remaining type is no longer `never`, so the compiler errors.

**A limitation to know:** narrowing of a `let` variable may be lost inside a callback, because the callback could run after the variable is reassigned. `const` variables don't have this problem. Recent TypeScript versions (since 5.4) preserve narrowing in closures when the variable isn't reassigned afterwards, but older versions will give you this error. Also, a **type predicate** (`function isUser(x): x is User`) lets you write your own type guard, but the checker **trusts you completely**: if the function body checks the wrong thing, the type is wrong too.
:::

```ts
function describe(input: string | number | null): string {
  // line 1: input is string | number | null
  if (input === null) {
    return 'nothing'          // line 2: input is null here
  }
  // line 3: input is string | number (null branch returned)
  if (typeof input === 'string') {
    return input.toUpperCase() // line 4: input is string
  }
  // line 5: input is number
  return input.toFixed(2)
}

type RequestState<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: string }

function render(state: RequestState<User[]>): string {
  switch (state.status) {
    case 'loading':
      return 'Loading...'
    case 'success':
      return `${state.data.length} users` // `data` is available only here
    case 'error':
      return `Error: ${state.error}`
    default: {
      const unreachable: never = state // compile error if a case is missing
      return unreachable
    }
  }
}

// unknown forces a check; any would silently allow anything
const data: unknown = JSON.parse('{"id":1}')
// data.id            ❌ error: 'data' is of type 'unknown'
if (typeof data === 'object' && data !== null && 'id' in data) {
  console.log(data.id) // ✅ narrowed
}
```

| Dòng / Line | Điều kiện đã biết / Known condition | Kiểu của / Type of `input` |
|---|---|---|
| 1 | (chưa có / none) | `string \| number \| null` |
| 2 | `input === null` | `null` |
| 3 | không null (nhánh null đã return) / not null (null branch returned) | `string \| number` |
| 4 | `typeof input === 'string'` | `string` |
| 5 | không null, không string / neither null nor string | `number` |

```mermaid
flowchart TD
    S["input: string or number or null"] --> G1{"input === null?"}
    G1 -- "true" --> N["input: null, return"]
    G1 -- "false" --> R1["input: string or number"]
    R1 --> G2{"typeof input === string?"}
    G2 -- "true" --> STR["input: string, return"]
    G2 -- "false" --> NUM["input: number"]
    NUM --> END["return toFixed"]
```

:::vi
## 6. interface và type khác nhau thế nào?

Cả hai đều mô tả hình dạng object và trong phần lớn trường hợp dùng thay nhau được. Vì TypeScript là structural, một `interface User` và một `type User` có cùng thuộc tính là **tương thích hoàn toàn** với nhau. Khác biệt nằm ở khả năng biểu đạt và ở declaration merging, như bảng dưới.

Quy tắc thực tế: chọn một quy ước và thống nhất trong team. Nhiều team dùng `interface` cho object (props, model) và `type` cho union và kiểu phức tạp hơn. Declaration merging của `interface` hữu ích khi mở rộng kiểu của thư viện (ví dụ thêm thuộc tính vào `Window`), nhưng cũng có thể gây bất ngờ nếu vô tình trùng tên với một kiểu toàn cục.
:::
:::en
## 6. interface vs type

Both describe object shapes and are interchangeable in most cases. Because TypeScript is structural, an `interface User` and a `type User` with the same properties are **fully compatible**. The differences are in expressiveness and declaration merging, as the table below shows.

A practical rule: pick a convention and stay consistent within the team. Many teams use `interface` for objects (props, models) and `type` for unions and more complex types. Interface declaration merging is useful for augmenting library types (e.g. adding a property to `Window`), but it can surprise you if a name accidentally collides with a global type.
:::

| | `interface` | `type` |
|---|---|---|
| Mô tả object / Object shapes | ✅ | ✅ |
| Union, tuple, kiểu nguyên thuỷ / Unions, tuples, primitives | ❌ | ✅ (xem `type Id` bên dưới / see `type Id` below) |
| Mở rộng / Extending | `extends` | Intersection `&` |
| Gộp khai báo (declaration merging) | ✅ Khai báo trùng tên sẽ gộp lại / Same-name declarations merge | ❌ Báo lỗi trùng tên / Duplicate name error |
| Mapped / conditional types | ❌ | ✅ |

```ts
interface Animal {
  name: string
}
interface Dog extends Animal {
  breed: string
}

type Point2 = { x: number; y: number }
type Point3D = Point2 & { z: number }

type Id = string | number // only `type` can do this
type Status = 'idle' | 'loading' | 'success' | 'error' // union of string literals

// Declaration merging: augmenting a global type
declare global {
  interface Window { analytics?: { track(event: string): void } }
}
```

:::vi
## 7. Generic cơ bản và utility types

**Generic** cho phép viết hàm hoặc kiểu làm việc với nhiều kiểu mà vẫn giữ được thông tin kiểu, như "tham số cho kiểu". Thay vì `function first(arr: any[]): any` (mất kiểu), viết `function first<T>(arr: T[]): T | undefined`. Khi bạn gọi `first([1, 2, 3])`, checker làm:

1. So kiểu đối số `number[]` với kiểu tham số `T[]`.
2. Suy ra `T = number` (quy tắc 6 ở phần 4).
3. Thay `T` vào kiểu trả về: `number | undefined`.

Khi xuất JavaScript, `<T>` biến mất: chỉ còn một hàm `first(arr)` duy nhất. Generic thuần tuý là công cụ của checker để **giữ liên kết giữa đầu vào và đầu ra**; không có bản sao hàm nào được sinh ra cho từng kiểu, và lúc chạy không thể hỏi "T là gì".

Bạn dùng generic hằng ngày dù không để ý: `Array<string>`, `Promise<User>`, `useState<User | null>(null)`.

Một số **utility type** có sẵn hay dùng:
- `Partial<T>`: mọi trường thành optional (hợp với dữ liệu update).
- `Required<T>`, `Readonly<T>`.
- `Pick<T, 'a' | 'b'>`, `Omit<T, 'password'>`: chọn hoặc bỏ trường.
- `Record<K, V>`: object có key kiểu K, value kiểu V.
- `ReturnType<typeof fn>`, `Awaited<T>`.

Utility type cũng là generic, viết bằng chính hệ thống kiểu (mapped types). Ràng buộc generic (`<T extends ...>`), conditional types, mapped types được đi sâu ở bài [TypeScript nâng cao](#/frontend/middle/typescript-advanced).
:::
:::en
## 7. Basic generics and utility types

**Generics** let you write functions or types that work with many types while keeping type information, like "parameters for types". Instead of `function first(arr: any[]): any` (type lost), write `function first<T>(arr: T[]): T | undefined`. When you call `first([1, 2, 3])`, the checker:

1. Matches the argument type `number[]` against the parameter type `T[]`.
2. Infers `T = number` (rule 6 in section 4).
3. Substitutes `T` into the return type: `number | undefined`.

When JavaScript is emitted, `<T>` disappears: there's a single `first(arr)` function. Generics are purely a checker tool to **keep the link between input and output**; no copies of the function are generated per type, and at run time you can't ask "what is T".

You use generics daily without noticing: `Array<string>`, `Promise<User>`, `useState<User | null>(null)`.

Common built-in **utility types**:
- `Partial<T>`: every field optional (good for update payloads).
- `Required<T>`, `Readonly<T>`.
- `Pick<T, 'a' | 'b'>`, `Omit<T, 'password'>`: select or drop fields.
- `Record<K, V>`: an object with keys of type K and values of type V.
- `ReturnType<typeof fn>`, `Awaited<T>`.

Utility types are generics too, written in the type system itself (mapped types). Constrained generics (`<T extends ...>`), conditional types and mapped types are covered in [Advanced TypeScript](#/frontend/middle/typescript-advanced).
:::

```ts
function first<T>(arr: T[]): T | undefined {
  return arr[0]
}
const n = first([1, 2, 3]) // T inferred as number -> number | undefined
const s = first(['a'])     // string | undefined

type UserUpdate = Partial<Omit<User, 'id' | 'createdAt'>>
type PublicUser = Pick<User, 'id' | 'name'>
const byId: Record<number, PublicUser> = {}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  return res.json() as Promise<T> // ⚠️ a promise to the compiler, not a runtime check
}
```

:::vi
## 8. TypeScript với React

- **Props:** khai báo kiểu cho props, có thể dùng `interface` hoặc `type`. Thông lệ hiện nay là gõ kiểu trực tiếp cho tham số thay vì dùng `React.FC`.
- **`children`:** kiểu `React.ReactNode` (mọi thứ render được).
- **State:** TS tự suy ra từ giá trị đầu, nên giá trị đầu là `null` thì kiểu bị suy ra là `null` và bạn không gán được `User` sau đó; mảng rỗng `[]` cũng không đủ thông tin. Phải chỉ rõ: `useState<User | null>(null)`, `useState<Todo[]>([])`.
- **Event:** `React.ChangeEvent<HTMLInputElement>`, `React.FormEvent<HTMLFormElement>`, `React.MouseEvent<HTMLButtonElement>`. Viết handler inline (`onChange={(e) => ...}`) thì contextual typing tự suy ra kiểu của `e`.
- **Ref:** `useRef<HTMLInputElement>(null)`.
- Kế thừa thuộc tính HTML gốc: `React.ComponentProps<'button'>` hoặc `React.ButtonHTMLAttributes<HTMLButtonElement>`.
:::
:::en
## 8. TypeScript with React

- **Props:** declare a type for props with `interface` or `type`. The current convention is typing the parameter directly rather than using `React.FC`.
- **`children`:** type it as `React.ReactNode` (anything renderable).
- **State:** inferred from the initial value, so an initial `null` infers `null` and you can't assign a `User` later; an empty `[]` doesn't carry enough information either. Be explicit: `useState<User | null>(null)`, `useState<Todo[]>([])`.
- **Events:** `React.ChangeEvent<HTMLInputElement>`, `React.FormEvent<HTMLFormElement>`, `React.MouseEvent<HTMLButtonElement>`. With an inline handler (`onChange={(e) => ...}`), contextual typing infers `e` for you.
- **Refs:** `useRef<HTMLInputElement>(null)`.
- Inheriting native HTML attributes: `React.ComponentProps<'button'>` or `React.ButtonHTMLAttributes<HTMLButtonElement>`.
:::

```tsx
type ButtonProps = React.ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary'
  loading?: boolean
}

function Button({ variant = 'primary', loading = false, children, ...rest }: ButtonProps) {
  return (
    <button className={`btn btn-${variant}`} disabled={loading || rest.disabled} {...rest}>
      {loading ? 'Loading…' : children}
    </button>
  )
}

function NameInput() {
  const [name, setName] = useState('')
  const [user, setUser] = useState<User | null>(null) // explicit: null alone would infer `null`
  const inputRef = useRef<HTMLInputElement>(null)
  return <input ref={inputRef} value={name} onChange={(e) => setName(e.target.value)} /> // e inferred
}
```

:::vi
## 9. Lỗi hay gặp

- **Dùng `any` tràn lan** hoặc `// @ts-ignore` để "cho qua lỗi". Nếu thật sự chưa biết kiểu, dùng `unknown` rồi narrowing.
- **Lạm dụng `as` (type assertion)**: `as User` chỉ bảo checker "tin tôi đi" và bị xoá khi xuất code. Dữ liệu API sai cấu trúc vẫn lọt qua và crash lúc chạy.
- **Non-null assertion `!` bừa bãi**: `user!.name` tắt kiểm tra null; nếu sai vẫn crash.
- **Tắt `strict`** để đỡ lỗi, khiến TS gần như vô dụng.
- **Nghĩ TS kiểm tra dữ liệu lúc chạy**: không, phải validate ở biên (API response, form, localStorage).
- **Nghĩ dev server chạy được là không có lỗi kiểu**: Vite và esbuild chỉ xoá kiểu; chạy `tsc --noEmit` trong CI.
- **Viết type predicate sai**: checker tin hàm `x is User` hoàn toàn, kiểm tra thiếu là kiểu sai.
- **Viết kiểu quá phức tạp** khi kiểu đơn giản đủ dùng; code kiểu khó đọc cũng là nợ kỹ thuật.
- **Định nghĩa trùng kiểu ở nhiều nơi** thay vì suy ra từ một nguồn (`Pick`, `Omit`, `typeof`, `z.infer`).
:::
:::en
## 9. Common mistakes

- **Sprinkling `any`** or `// @ts-ignore` to "make the error go away". If you truly don't know the type, use `unknown` and narrow.
- **Overusing `as` (type assertions)**: `as User` just tells the checker "trust me" and is erased on emit. Malformed API data still slips through and crashes at run time.
- **Careless non-null assertions `!`**: `user!.name` disables the null check; if you're wrong it still crashes.
- **Turning off `strict`** to silence errors, which makes TS nearly useless.
- **Believing TS validates data at run time**: it doesn't; validate at the boundaries (API responses, forms, localStorage).
- **Assuming a running dev server means no type errors**: Vite and esbuild only strip types; run `tsc --noEmit` in CI.
- **Writing a wrong type predicate**: the checker fully trusts an `x is User` function, so an incomplete check means a wrong type.
- **Over-engineering types** when simple ones would do; unreadable type code is tech debt too.
- **Duplicating types in many places** instead of deriving from one source (`Pick`, `Omit`, `typeof`, `z.infer`).
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. any và unknown khác nhau thế nào? / What's the difference between any and unknown?</summary>

:::vi
Cả hai đều nhận mọi giá trị. Nhưng `any` tắt kiểm tra kiểu: bạn gọi thuộc tính hay hàm gì cũng được, lỗi chỉ lộ lúc chạy, và `any` còn "lây" sang các biến khác vì mọi thao tác trên `any` cũng ra `any`. `unknown` thì bắt buộc phải thu hẹp kiểu bằng `typeof`, `instanceof` hay một type guard trước khi dùng, nên checker vẫn bảo vệ bạn. Tôi dùng `unknown` cho dữ liệu chưa tin cậy như kết quả `JSON.parse`, giá trị trong `catch`, hay response API trước khi validate.
:::
:::en
Both accept any value. But `any` switches off type checking: you can access any property or call anything, errors only surface at run time, and `any` "spreads" because every operation on `any` yields `any`. `unknown` forces you to narrow with `typeof`, `instanceof` or a type guard before use, so the checker still protects you. I use `unknown` for untrusted data like `JSON.parse` output, values in `catch`, or API responses before validation.
:::

</details>

<details>
<summary>Q2. TypeScript có đảm bảo dữ liệu từ API đúng kiểu không? / Does TypeScript guarantee that API data has the right type?</summary>

:::vi
Không. Kiểm tra kiểu và xuất code là hai việc tách rời: emitter xoá mọi cú pháp kiểu, kể cả `as User`, nên lúc chạy không có gì kiểm tra cả. Viết `res.json() as User` chỉ là lời hứa với checker. Nếu backend đổi cấu trúc, code vẫn biên dịch được nhưng crash trên máy người dùng. Muốn an toàn, tôi validate ở biên bằng thư viện như Zod, và suy ra kiểu TypeScript từ chính schema đó bằng `z.infer` để chỉ có một nguồn sự thật.
:::
:::en
No. Type checking and emitting are separate: the emitter erases all type syntax, including `as User`, so nothing checks at run time. Writing `res.json() as User` is just a promise to the checker. If the backend changes the shape, the code still compiles but crashes on the user's machine. To be safe I validate at the boundary with a library like Zod, and derive the TypeScript type from that schema with `z.infer` so there's a single source of truth.
:::

</details>

<details>
<summary>Q3. Narrowing hoạt động thế nào? Cho ví dụ. / How does narrowing work? Give an example.</summary>

:::vi
Checker dùng đồ thị luồng điều khiển để tính kiểu của biến tại từng điểm trong code. Mỗi type guard như `typeof x === 'string'`, `x === null`, `'id' in x` chia luồng thành hai nhánh, nhánh đúng chỉ giữ các kiểu thoả điều kiện, nhánh sai loại chúng đi. Nhánh kết thúc bằng `return` hay `throw` không chảy tiếp, nên sau `if (x === null) return` thì `x` không còn `null`. Discriminated union dùng một trường literal chung như `status` để `switch`, và khi mọi trường hợp đã xử lý thì kiểu còn lại là `never`, dùng để kiểm tra đủ trường hợp. Lưu ý narrowing của biến `let` có thể mất trong callback ở các bản TS cũ.
:::
:::en
The checker uses the control flow graph to compute a variable's type at each point in the code. Each type guard, like `typeof x === 'string'`, `x === null` or `'id' in x`, splits the flow: the true branch keeps only the types satisfying the condition, the false branch removes them. A branch ending in `return` or `throw` doesn't flow on, so after `if (x === null) return`, `x` no longer includes `null`. Discriminated unions `switch` on a shared literal field like `status`, and once every case is handled the remaining type is `never`, which enables exhaustiveness checks. Note that narrowing of `let` variables can be lost inside callbacks in older TS versions.
:::

</details>

<details>
<summary>Q4. Vì sao dev server Vite vẫn chạy dù code có lỗi kiểu? / Why does the Vite dev server still run when the code has type errors?</summary>

:::vi
Vì Vite dùng esbuild chỉ để xoá cú pháp kiểu từng file, không chạy checker của TypeScript. Kiểm tra kiểu chậm vì cần nhìn toàn bộ dự án, còn xoá kiểu một file thì rất nhanh, nên các công cụ build tách hai việc ra. Lỗi kiểu chỉ hiện trong editor, nơi TS language service chạy nền. Vì vậy dự án cần bước `tsc --noEmit` trong CI hoặc pre-commit, và bật `isolatedModules` để tránh cú pháp mà công cụ xử lý từng file không xoá đúng được.
:::
:::en
Because Vite uses esbuild only to strip type syntax per file; it doesn't run TypeScript's checker. Type checking is slow since it needs the whole project, while stripping one file is very fast, so build tools split the two jobs. Type errors only show in the editor, where the TS language service runs in the background. So projects need a `tsc --noEmit` step in CI or pre-commit, and `isolatedModules` on to avoid syntax that per-file tools can't erase correctly.
:::

</details>

<details>
<summary>Q5. interface và type khác nhau thế nào, bạn chọn cái nào? / interface vs type: which do you choose?</summary>

:::vi
Với object, hai cái gần như tương đương, và vì TypeScript so sánh theo cấu trúc nên chúng tương thích với nhau. Khác biệt chính: `type` biểu diễn được union, tuple, kiểu nguyên thuỷ, mapped và conditional types; `interface` hỗ trợ declaration merging, nghĩa là khai báo cùng tên sẽ gộp lại, hữu ích khi mở rộng kiểu của thư viện hay `Window`. `interface` mở rộng bằng `extends`, `type` dùng intersection `&`. Tôi theo quy ước của team; nếu tự chọn thì dùng `interface` cho object và `type` cho union.
:::
:::en
For objects they're nearly equivalent, and since TypeScript compares structurally they're compatible with each other. The main differences: `type` can express unions, tuples, primitives, mapped and conditional types; `interface` supports declaration merging, where same-name declarations combine, handy for augmenting library types or `Window`. `interface` extends with `extends`, `type` uses intersection `&`. I follow the team's convention; if it's my call, `interface` for objects and `type` for unions.
:::

</details>

<details>
<summary>Q6. Generic là gì, vì sao không dùng any cho nhanh? / What are generics and why not just use any?</summary>

:::vi
Generic là tham số cho kiểu, giúp một hàm hay kiểu làm việc với nhiều kiểu mà vẫn giữ liên kết giữa đầu vào và đầu ra. Với `first<T>(arr: T[]): T | undefined`, gọi với mảng `number` thì checker suy ra `T = number` và trả về `number | undefined`. Nếu dùng `any`, kết quả là `any`, mất autocomplete và mất kiểm tra ở mọi chỗ dùng sau đó. Generic không tốn gì lúc chạy vì `<T>` bị xoá khi xuất code. Ví dụ quen thuộc là `useState<T>`, `Promise<T>`, `Array<T>`.
:::
:::en
Generics are type parameters: they let a function or type work with many types while keeping the link between input and output. With `first<T>(arr: T[]): T | undefined`, calling it with a `number` array makes the checker infer `T = number` and return `number | undefined`. With `any`, the result is `any` and you lose autocomplete and checking everywhere downstream. Generics cost nothing at run time since `<T>` is erased on emit. Familiar examples are `useState<T>`, `Promise<T>` and `Array<T>`.
:::

</details>

:::vi
## 11. Tóm tắt

- TypeScript = JavaScript + kiểu tĩnh; trình biên dịch gồm parser, binder, checker, emitter, và kiểm tra kiểu tách rời với xuất code.
- Kiểu, `interface`, `as`, generic bị xoá khi xuất; `enum`, `namespace`, parameter properties sinh code thật. Lúc chạy không có gì kiểm tra dữ liệu.
- Vite, esbuild, SWC chỉ xoá kiểu; cần `tsc --noEmit` để thật sự kiểm tra.
- Structural typing: so hình dạng, không so tên; object literal mới viết bị kiểm tra thuộc tính thừa.
- Inference: từ giá trị khởi tạo, widening với `let`, contextual typing, suy ra tham số generic từ đối số.
- Narrowing là control flow analysis: type guard chia nhánh, `return` cắt nhánh; discriminated union cộng `never` cho exhaustive check.
- Bật `strict`; ưu tiên `unknown` thay `any`; hạn chế `as` và `!`; với React gõ kiểu props, `useState<T>`, event và ref.
:::
:::en
## 11. Summary

- TypeScript = JavaScript + static types; the compiler has a parser, binder, checker and emitter, and type checking is separate from emitting.
- Types, `interface`, `as` and generics are erased on emit; `enum`, `namespace` and parameter properties produce real code. Nothing checks data at run time.
- Vite, esbuild and SWC only strip types; you need `tsc --noEmit` to actually check.
- Structural typing compares shapes, not names; fresh object literals get excess property checks.
- Inference: from initializers, widening for `let`, contextual typing, generic arguments inferred from call arguments.
- Narrowing is control flow analysis: type guards split branches, `return` cuts them; discriminated unions plus `never` give exhaustive checks.
- Enable `strict`; prefer `unknown` over `any`; limit `as` and `!`; in React type props, `useState<T>`, events and refs.
:::
