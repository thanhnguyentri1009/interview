---
title_vi: "TypeScript nâng cao: generics, utility types, narrowing"
title_en: "Advanced TypeScript: generics, utility types, narrowing"
summary_vi: Từ "biết thêm type cho biến" đến dùng hệ thống type để mô hình hóa nghiệp vụ và chặn bug từ lúc viết code. Bài này giải thích compiler kiểm tra kiểu thế nào (type là tập hợp, structural typing), generic được suy luận ra sao, control flow analysis thu hẹp kiểu qua từng dòng, và từng bước đánh giá conditional, mapped, infer, template literal type, cùng utility types, công cụ và các bẫy thường gặp.
summary_en: From "adding types to variables" to using the type system to model your domain and stop bugs as you type. This explains how the compiler checks types (types as sets, structural typing), how generics are inferred, how control flow analysis narrows types line by line, and evaluates conditional, mapped, infer and template literal types step by step, plus utility types, tools and common traps.
tags: typescript, generics, types, interview
---

:::vi
## 1. Vấn đề: type "có cho có" không bảo vệ được gì

Ở cấp Junior, TypeScript thường được dùng để mô tả hình dạng dữ liệu: `interface User { id: string; name: string }`. Điều đó hữu ích, nhưng nhiều codebase vẫn đầy lỗ hổng:

- `any` rải khắp nơi, hoặc `as SomeType` để "cho qua", khiến compiler im lặng thay vì cảnh báo.
- Trạng thái được mô hình bằng nhiều boolean (`isLoading`, `isError`, `data?`) cho phép những tổ hợp vô lý như vừa loading vừa có lỗi.
- Hàm dùng chung (`groupBy`, `fetchJson`, component `Table`) trả về `any` nên mất type ở mọi nơi gọi.
- Thêm một giá trị mới vào union mà không ai được nhắc phải xử lý nó.

Ở cấp Middle, mục tiêu là **làm cho trạng thái sai không thể biểu diễn được** ("make illegal states unrepresentable") và để type tự chảy qua các hàm tổng quát, giảm việc viết type bằng tay. Muốn làm được, bạn cần hiểu compiler "nghĩ" thế nào: kiểu là gì, khi nào một kiểu gán được cho kiểu khác, compiler suy luận và thu hẹp kiểu ra sao.

Kiến thức nền xem [TypeScript cơ bản](#/frontend/junior/typescript-basics).
:::
:::en
## 1. The problem: types "for show" protect nothing

At Junior level, TypeScript is mostly used to describe data shapes: `interface User { id: string; name: string }`. That helps, but many codebases are still full of holes:

- `any` everywhere, or `as SomeType` to "make it compile", so the compiler stays silent instead of warning.
- State modelled with several booleans (`isLoading`, `isError`, `data?`), allowing nonsense combinations like loading and errored at once.
- Shared helpers (`groupBy`, `fetchJson`, a `Table` component) return `any`, so types are lost at every call site.
- A new member gets added to a union and nobody is reminded to handle it.

At Mid level, the goal is to **make illegal states unrepresentable** and let types flow through generic functions, so you write fewer types by hand. To do that you need to understand how the compiler "thinks": what a type is, when one type is assignable to another, and how the compiler infers and narrows types.

For the basics, see [TypeScript basics](#/frontend/junior/typescript-basics).
:::

:::vi
## 2. Compiler làm gì với code của bạn

Lệnh `tsc` (hoặc language service trong editor) xử lý code qua các bước:

1. **Parse**: đọc file thành cây cú pháp (AST).
2. **Bind**: tạo bảng ký hiệu (biến, hàm, kiểu nào được khai báo ở đâu) và dựng **đồ thị luồng điều khiển** (control flow graph) cho từng hàm: các nhánh `if`, `switch`, `return`, phép gán. Đồ thị này là nền tảng của narrowing ở mục 5.
3. **Check**: với mỗi biểu thức, tính kiểu của nó và kiểm tra mọi chỗ gán, gọi hàm, truy cập thuộc tính. Đây là nơi lỗi kiểu được báo.
4. **Emit**: xuất ra JavaScript bằng cách **xóa toàn bộ chú thích kiểu** (type erasure), cộng thêm việc chuyển cú pháp mới về cú pháp cũ nếu được cấu hình.

Bước 4 là điều cần nhớ xuyên suốt: **type không tồn tại lúc runtime**. `const user = (await res.json()) as User` sau khi emit chỉ còn `const user = await res.json()`; không có dòng nào kiểm tra dữ liệu thật. Dữ liệu từ bên ngoài (API, `localStorage`, form) phải được validate bằng code chạy thật, ví dụ Zod (xem [validate hai phía](#/fullstack/junior/shared-validation)).

Cũng vì vậy mà các công cụ như esbuild, SWC, hay Node.js chạy TS trực tiếp (type stripping) có thể "biên dịch" TS cực nhanh: chúng chỉ làm bước 1 và 4, bỏ qua bước 3. Việc kiểm tra kiểu vẫn phải chạy riêng (`tsc --noEmit` trong CI).
:::
:::en
## 2. What the compiler does with your code

`tsc` (or the language service in your editor) processes code in stages:

1. **Parse**: read the file into a syntax tree (AST).
2. **Bind**: build a symbol table (which variables, functions and types are declared where) and a **control flow graph** for each function: `if` and `switch` branches, `return`s, assignments. This graph is the foundation of narrowing in section 5.
3. **Check**: compute the type of every expression and verify every assignment, call and property access. This is where type errors are reported.
4. **Emit**: output JavaScript by **erasing all type annotations** (type erasure), plus downleveling newer syntax if configured.

Step 4 is the thing to keep in mind throughout: **types don't exist at runtime**. `const user = (await res.json()) as User` becomes just `const user = await res.json()` after emit; no line checks the real data. External data (APIs, `localStorage`, forms) must be validated by code that actually runs, e.g. Zod (see [validating on both sides](#/fullstack/junior/shared-validation)).

That's also why tools like esbuild, SWC, or Node.js running TS directly (type stripping) can "compile" TS so fast: they only do steps 1 and 4 and skip step 3. Type checking still has to run separately (`tsc --noEmit` in CI).
:::

```mermaid
flowchart LR
    SRC["source.ts"] --> P["Parse: AST"]
    P --> B["Bind: symbols, control flow graph"]
    B --> C["Check: compute types, report errors"]
    B --> E["Emit: erase types, output JS"]
    C --> ERR["Type errors (editor, CI)"]
    E --> JS["source.js: no types at runtime"]
    ST["esbuild / SWC / type stripping"] -. "skip Check" .-> E
```

:::vi
## 3. Type là tập hợp giá trị: assignability và structural typing

Cách nghĩ đúng nhất về kiểu trong TypeScript: **một kiểu là một tập hợp các giá trị**.

- `string` là tập mọi chuỗi; `'admin'` (literal type) là tập chỉ có một phần tử.
- `A | B` (union) là **hợp** của hai tập; `A & B` (intersection) là **giao**.
- `unknown` là tập chứa mọi giá trị (đỉnh); `never` là **tập rỗng** (đáy).
- "A gán được cho B" (A is assignable to B) nghĩa là **A là tập con của B**. `'admin'` gán được cho `string`; `string` không gán được cho `'admin'`.

Với object, TypeScript dùng **structural typing**: kiểu được xác định bởi **hình dạng** (các thuộc tính), không phải bởi tên. `{ id: string; name: string; age: number }` gán được cho `{ id: string; name: string }`, vì mọi object có đủ ba trường thì cũng có đủ hai trường. Nghe ngược đời nhưng đúng theo tập hợp: kiểu có **nhiều** thuộc tính hơn mô tả **ít** giá trị hơn, nên là tập con.

Một ngoại lệ có chủ đích: **excess property check**. Khi bạn gán trực tiếp một **object literal mới** (`const u: User = { id: '1', name: 'An', emial: 'x' }`), compiler báo lỗi thuộc tính thừa, vì gần như chắc chắn đó là lỗi gõ. Nếu object đi qua một biến trung gian, kiểm tra này không áp dụng.

Ứng dụng của mô hình tập hợp:

| Biểu thức | Theo tập hợp | Kết quả |
|---|---|---|
| `string \| never` | hợp với tập rỗng | `string` |
| `string & number` | giao của hai tập rời nhau | `never` |
| `'a' \| 'b'` gán cho `string`? | tập con | ✅ |
| `{ a: 1 } & { b: 2 }` | object có cả `a` và `b` | `{ a: 1; b: 2 }` |
| `unknown` gán cho `string`? | tập lớn hơn không là tập con | ❌ phải narrow trước |

Còn `any` thì **không phải tập nào cả**: nó là lối thoát khỏi hệ thống, vừa gán được cho mọi thứ vừa nhận mọi thứ. Đó là lý do nó lây lan và nguy hiểm.
:::
:::en
## 3. Types are sets of values: assignability and structural typing

The most accurate way to think about TypeScript types: **a type is a set of values**.

- `string` is the set of all strings; `'admin'` (a literal type) is a set with one element.
- `A | B` (union) is the **union** of the two sets; `A & B` (intersection) is the **intersection**.
- `unknown` is the set containing every value (the top); `never` is the **empty set** (the bottom).
- "A is assignable to B" means **A is a subset of B**. `'admin'` is assignable to `string`; `string` isn't assignable to `'admin'`.

For objects, TypeScript uses **structural typing**: a type is defined by its **shape** (properties), not its name. `{ id: string; name: string; age: number }` is assignable to `{ id: string; name: string }`, because every object with all three fields also has the two. It sounds backwards but it's right in set terms: a type with **more** properties describes **fewer** values, so it's a subset.

One deliberate exception: the **excess property check**. When you assign a **fresh object literal** directly (`const u: User = { id: '1', name: 'An', emial: 'x' }`), the compiler flags the extra property, because it's almost certainly a typo. If the object goes through an intermediate variable, this check doesn't apply.

Applying the set model:

| Expression | In set terms | Result |
|---|---|---|
| `string \| never` | union with the empty set | `string` |
| `string & number` | intersection of disjoint sets | `never` |
| `'a' \| 'b'` assignable to `string`? | subset | ✅ |
| `{ a: 1 } & { b: 2 }` | objects having both `a` and `b` | `{ a: 1; b: 2 }` |
| `unknown` assignable to `string`? | a bigger set isn't a subset | ❌ narrow first |

`any`, on the other hand, **isn't a set at all**: it's an escape hatch from the system, assignable to everything and accepting everything. That's why it spreads and why it's dangerous.
:::

```mermaid
flowchart TD
    U["unknown (all values)"] --> S["string"]
    U --> N["number"]
    U --> O["object types"]
    S --> SL["'admin' | 'user'"]
    SL --> A["'admin'"]
    O --> UB["object with id, name"]
    UB --> UF["object with id, name, age"]
    A --> NV["never (empty set)"]
    N --> NV
    UF --> NV
```

:::vi
Sơ đồ trên vẽ quan hệ "là tập con của" theo chiều mũi tên đi xuống: kiểu ở dưới gán được cho mọi kiểu ở trên nó. Lưu ý `{ id, name, age }` nằm **dưới** `{ id, name }`, và `never` nằm dưới mọi kiểu (tập rỗng là tập con của mọi tập).
:::
:::en
The diagram above draws "is a subset of" with arrows pointing down: a type lower down is assignable to every type above it. Note that `{ id, name, age }` sits **below** `{ id, name }`, and `never` sits below every type (the empty set is a subset of every set).
:::

:::vi
## 4. Generics: tham số cho kiểu, và compiler suy luận chúng thế nào

**Generic** là tham số cho kiểu, giống như tham số cho hàm. Thay vì viết `firstString`, `firstNumber`, ta viết `first<T>(arr: T[]): T | undefined`.

**Suy luận (inference) diễn ra thế nào.** Khi bạn gọi `first([1, 2])` mà không ghi `<number>`:

1. Compiler tính kiểu của từng đối số: `[1, 2]` có kiểu `number[]`.
2. Nó so khớp kiểu đối số với kiểu tham số khai báo: `number[]` với `T[]`, rút ra một **ứng viên** `T = number`.
3. Nếu có nhiều ứng viên (từ nhiều tham số), compiler chọn một kiểu chung cho chúng; nếu không có kiểu chung hợp lệ thì báo lỗi.
4. Kiểm tra ứng viên với **constraint** (`extends`), rồi thay T vào kiểu trả về: `number | undefined`.

**Literal widening.** `first(['a', 'b'])` cho `T = string`, không phải `'a' | 'b'`: khi suy luận cho vị trí có thể thay đổi, compiler "nới" literal thành kiểu cơ sở. Quy tắc tương tự với biến: `let x = 'a'` có kiểu `string`, `const x = 'a'` có kiểu `'a'`. Muốn giữ literal, dùng `as const` ở nơi gọi, hoặc từ TS 5.0, khai báo **const type parameter** `<const T extends readonly string[]>(x: T)`: gọi với `['a', 'b']` cho `T = readonly ['a', 'b']`.

**Constraint** (`extends`) giới hạn T phải có một hình dạng nhất định: `<T extends { id: string }>` nghĩa là "T là bất kỳ tập con nào của `{ id: string }`". Trong thân hàm ta được dùng `item.id`, và ở nơi gọi T vẫn giữ nguyên kiểu cụ thể (có cả `name`, `age`...).

**`keyof` và indexed access**: `keyof T` là union các key của T; `T[K]` là kiểu giá trị tại key K. Kết hợp: `getProp<T, K extends keyof T>(obj: T, key: K): T[K]`. Gọi `getProp(user, 'age')`: bước 2 cho `T = { id: string; age: number }` và `K = 'age'` (K giữ literal vì constraint là union các literal), nên kiểu trả về là `T['age'] = number`.

**`NoInfer<T>`** (từ TS 5.4) bảo compiler **không** lấy ứng viên từ vị trí đó, hữu ích khi một tham số chỉ nên được kiểm tra theo T suy ra từ tham số khác.

**Nguyên tắc dùng generic tốt:**

- Type parameter nên xuất hiện **ít nhất hai lần** (ví dụ ở input và output) để liên kết chúng. Nếu chỉ xuất hiện một lần, `unknown` là đủ.
- Để compiler tự suy luận ở nơi gọi; chỉ truyền tường minh (`useState<User | null>(null)`) khi giá trị ban đầu không đủ thông tin.
- Generic component trong React: `function List<T>(props: ListProps<T>)`. Trong file `.tsx`, arrow function generic cần viết `<T,>` để parser không nhầm với JSX.
:::
:::en
## 4. Generics: type parameters, and how the compiler infers them

A **generic** is a parameter for a type, just like a parameter for a function. Instead of `firstString` and `firstNumber`, you write `first<T>(arr: T[]): T | undefined`.

**How inference works.** When you call `first([1, 2])` without writing `<number>`:

1. The compiler computes each argument's type: `[1, 2]` is `number[]`.
2. It matches argument types against the declared parameter types: `number[]` against `T[]`, yielding a **candidate** `T = number`.
3. With several candidates (from several parameters), it picks a common type; if there's no valid common type, it errors.
4. It checks the candidate against the **constraint** (`extends`), then substitutes T into the return type: `number | undefined`.

**Literal widening.** `first(['a', 'b'])` gives `T = string`, not `'a' | 'b'`: when inferring for a position that could change, the compiler "widens" literals to their base type. The same rule applies to variables: `let x = 'a'` is `string`, `const x = 'a'` is `'a'`. To keep literals, use `as const` at the call site, or since TS 5.0 declare a **const type parameter** `<const T extends readonly string[]>(x: T)`: calling it with `['a', 'b']` gives `T = readonly ['a', 'b']`.

A **constraint** (`extends`) requires T to have a certain shape: `<T extends { id: string }>` means "T is any subset of `{ id: string }`". Inside the function you may use `item.id`, and at the call site T keeps its specific type (with `name`, `age`…).

**`keyof` and indexed access**: `keyof T` is the union of T's keys; `T[K]` is the value type at key K. Together: `getProp<T, K extends keyof T>(obj: T, key: K): T[K]`. Calling `getProp(user, 'age')`: step 2 gives `T = { id: string; age: number }` and `K = 'age'` (K keeps the literal because its constraint is a union of literals), so the return type is `T['age'] = number`.

**`NoInfer<T>`** (since TS 5.4) tells the compiler **not** to take candidates from that position, useful when one parameter should only be checked against the T inferred from another.

**Using generics well:**

- A type parameter should appear **at least twice** (say, in the input and the output) to link them. If it appears only once, `unknown` is enough.
- Let the compiler infer at call sites; pass explicitly (`useState<User | null>(null)`) only when the initial value lacks information.
- Generic React components: `function List<T>(props: ListProps<T>)`. In a `.tsx` file, a generic arrow function needs `<T,>` so the parser doesn't mistake it for JSX.
:::

```tsx
// Constraint + keyof: key must exist, return type follows it
function getProp<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key]
}
const user = { id: 'u1', age: 30 }
const age = getProp(user, 'age') // number
// getProp(user, 'email')        // ❌ Argument of type '"email"' is not assignable

// Literal widening vs const type parameter (TS 5.0+)
function asList<T extends readonly string[]>(x: T) { return x }
function asTuple<const T extends readonly string[]>(x: T) { return x }
const l1 = asList(['a', 'b'])  // string[]
const l2 = asTuple(['a', 'b']) // readonly ["a", "b"]

// Generic helper: the result type follows the input
function groupBy<T, K extends PropertyKey>(items: T[], getKey: (item: T) => K): Record<K, T[]> {
  return items.reduce((acc, item) => {
    const key = getKey(item)
    ;(acc[key] ??= []).push(item)
    return acc
  }, {} as Record<K, T[]>)
}

// Generic React component: rows and columns stay in sync
type Column<T> = { key: keyof T; header: string; render?: (row: T) => React.ReactNode }

function Table<T extends { id: string }>({ rows, columns }: { rows: T[]; columns: Column<T>[] }) {
  return (
    <table>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            {columns.map((c) => (
              <td key={String(c.key)}>{c.render ? c.render(row) : String(row[c.key])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
```

:::vi
## 5. Narrowing: control flow analysis thu hẹp kiểu qua từng dòng

**Narrowing** là việc compiler biết một biến có kiểu hẹp hơn kiểu khai báo **tại một điểm cụ thể trong code**. Cơ chế bên dưới:

1. Ở bước bind, compiler dựng đồ thị luồng điều khiển: mỗi `if`, `switch`, `return`, `throw`, phép gán là một nút.
2. Khi cần kiểu của biến `x` tại một dòng, compiler **đi ngược** đồ thị từ dòng đó về chỗ khai báo, gặp mỗi điều kiện kiểm tra (`typeof x === 'string'`, `x === null`, `'kind' in x`...) thì lọc union theo nhánh đang đứng.
3. Nhánh `true` của `typeof x === 'string'` giữ lại các thành viên là `string`; nhánh `false` loại chúng đi.
4. Ở điểm hai nhánh nhập lại, kiểu là **hợp** của kiểu từ mỗi nhánh. Nhánh nào kết thúc bằng `return`/`throw` thì không đóng góp gì cho phần sau.
5. Một **phép gán** đặt lại kiểu của biến thành kiểu của giá trị được gán (vẫn trong giới hạn kiểu khai báo).

Theo dõi hàm dưới đây, với `input: string | number | null`:

| Dòng | Điều kiện trên đường đi | Kiểu của `input` |
|---|---|---|
| đầu hàm | không có | `string \| number \| null` |
| trong `if (input === null)` | `input === null` đúng | `null` |
| sau khối đó (khối có `return`) | `input === null` sai | `string \| number` |
| trong `if (typeof input === 'number')` | thêm: là number | `number` |
| sau khối `number` (có `return`) | thêm: không phải number | `string` |

Các dạng kiểm tra compiler hiểu: `typeof`, `instanceof`, `in`, so sánh `===`/`!==` với literal, truthiness (`if (user)`), `Array.isArray`, và **type predicate** tự viết (`x is User`). Compiler **tin** predicate của bạn, viết sai là nói dối nó. Từ TS 5.5, compiler tự suy luận predicate cho một số hàm đơn giản, như callback `filter(x => x !== null)`. **Assertion function** (`asserts cond`) narrow phần code sau lời gọi.

**Giới hạn cần biết:** narrowing của biến `let` có thể bị mất trong callback, vì callback có thể chạy sau khi biến bị gán lại. TS 5.4 cải thiện điều này: giữ narrowing trong closure tạo ra **sau lần gán cuối cùng**. Narrowing thuộc tính (`obj.x`) cũng bị reset khi gọi hàm có thể làm thay đổi `obj`, tùy trường hợp. Khi gặp, gán giá trị đã narrow vào một `const` cục bộ.
:::
:::en
## 5. Narrowing: control flow analysis refines types line by line

**Narrowing** is the compiler knowing a variable has a narrower type than its declared type **at a specific point in the code**. The mechanism underneath:

1. During binding, the compiler builds the control flow graph: every `if`, `switch`, `return`, `throw` and assignment is a node.
2. When it needs the type of `x` at some line, the compiler **walks backwards** through the graph from that line to the declaration, and at each check (`typeof x === 'string'`, `x === null`, `'kind' in x`…) filters the union according to the branch it's on.
3. The `true` branch of `typeof x === 'string'` keeps the `string` members; the `false` branch removes them.
4. Where two branches join, the type is the **union** of each branch's type. A branch ending in `return`/`throw` contributes nothing to what follows.
5. An **assignment** resets the variable's type to the assigned value's type (within the declared type).

Follow the function below, with `input: string | number | null`:

| Line | Conditions on the path | Type of `input` |
|---|---|---|
| function start | none | `string \| number \| null` |
| inside `if (input === null)` | `input === null` true | `null` |
| after that block (it `return`s) | `input === null` false | `string \| number` |
| inside `if (typeof input === 'number')` | plus: is number | `number` |
| after the `number` block (it `return`s) | plus: not number | `string` |

Checks the compiler understands: `typeof`, `instanceof`, `in`, `===`/`!==` against literals, truthiness (`if (user)`), `Array.isArray`, and your own **type predicates** (`x is User`). The compiler **trusts** your predicate; a wrong one lies to it. Since TS 5.5 it infers predicates for some simple functions, such as the callback in `filter(x => x !== null)`. An **assertion function** (`asserts cond`) narrows the code after the call.

**Limits to know:** narrowing of a `let` variable can be lost inside callbacks, since the callback might run after the variable is reassigned. TS 5.4 improved this: narrowing is kept in closures created **after the last assignment**. Property narrowing (`obj.x`) can also be reset by calls that might mutate `obj`, depending on the case. When that happens, copy the narrowed value into a local `const`.
:::

```mermaid
flowchart TD
    S["input: string | number | null"] --> C1{"input === null ?"}
    C1 -- "true: null" --> R1["return 'empty'"]
    C1 -- "false: string | number" --> C2{"typeof input === 'number' ?"}
    C2 -- "true: number" --> R2["return input.toFixed(2)"]
    C2 -- "false: string" --> R3["return input.trim()"]
```

```ts
function format(input: string | number | null): string {
  if (input === null) return 'empty'                    // input: null
  if (typeof input === 'number') return input.toFixed(2) // input: number
  return input.trim()                                   // input: string
}
```

:::vi
## 6. Discriminated union và exhaustiveness

**Discriminated union** (tagged union) là ứng dụng quan trọng nhất của narrowing: mỗi biến thể có một trường chung với **giá trị literal khác nhau** (thường là `type`, `kind`, `status`). Kiểm tra trường đó là compiler lọc union về đúng một biến thể, nên biết chính xác các trường còn lại.

Theo mô hình tập hợp, kiểu `BadState = { isLoading: boolean; error?: string; data?: User[] }` chứa 2 × 2 × 2 = 8 tổ hợp, trong đó phần lớn vô nghĩa (vừa loading vừa có data vừa có lỗi). `RemoteData<T>` dưới đây chỉ chứa đúng 4 trạng thái hợp lệ: các trạng thái sai **không thể biểu diễn**.

**Exhaustiveness checking** dựa trên cùng cơ chế lọc ở mục 5. Trong `switch (state.status)`, mỗi `case` lọc bớt một biến thể khỏi union. Tới nhánh `default`, nếu đã xử lý hết, union bị lọc sạch thành `never` (tập rỗng), và gán cho tham số kiểu `never` hợp lệ. Nếu sau này ai đó thêm `{ status: 'refreshing' }` mà quên xử lý, ở `default` kiểu còn lại là `{ status: 'refreshing' }`, không gán được cho `never`, và compiler báo lỗi ngay tại dòng đó. "Quên xử lý case mới" chuyển từ bug runtime thành lỗi biên dịch.
:::
:::en
## 6. Discriminated unions and exhaustiveness

A **discriminated union** (tagged union) is the most important application of narrowing: every variant has a shared field with a **different literal value** (usually `type`, `kind` or `status`). Check that field and the compiler filters the union down to one variant, so it knows exactly which other fields exist.

In set terms, `BadState = { isLoading: boolean; error?: string; data?: User[] }` contains 2 × 2 × 2 = 8 combinations, most of them nonsense (loading with data and an error). `RemoteData<T>` below contains exactly the 4 valid states: invalid states **can't be represented**.

**Exhaustiveness checking** relies on the same filtering mechanism from section 5. In `switch (state.status)`, each `case` filters one variant out of the union. By `default`, if everything was handled, the union is filtered down to `never` (the empty set), and assigning it to a `never` parameter is valid. If someone later adds `{ status: 'refreshing' }` and forgets to handle it, the leftover type at `default` is `{ status: 'refreshing' }`, which isn't assignable to `never`, and the compiler errors right at that line. "Forgot the new case" turns from a runtime bug into a compile error.
:::

```ts
// ❌ Booleans allow impossible states: isLoading && error && data all at once
type BadState = { isLoading: boolean; error?: string; data?: User[] }

// ✅ Discriminated union: only valid combinations exist
type RemoteData<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'success'; data: T }

function assertNever(x: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(x)}`)
}

function render(state: RemoteData<User[]>): string {
  switch (state.status) {
    case 'idle':
      return 'Nothing yet'          // remaining after: loading | error | success
    case 'loading':
      return 'Loading...'           // remaining after: error | success
    case 'error':
      return `Error: ${state.error}` // state.error exists only here
    case 'success':
      return `${state.data.length} users` // state.data exists only here
    default:
      return assertNever(state)     // remaining: never ✅ (compile error if a status is unhandled)
  }
}

// Type predicate for unknown input (still validate real API data with a schema library)
interface User { id: string; name: string }
function isUser(x: unknown): x is User {
  return typeof x === 'object' && x !== null &&
    typeof (x as Record<string, unknown>).id === 'string' &&
    typeof (x as Record<string, unknown>).name === 'string'
}
```

:::vi
## 7. Conditional type và `infer`: đánh giá từng bước

**Conditional type** `T extends U ? X : Y` là toán tử ba ngôi cho kiểu: "nếu T là tập con của U thì X, không thì Y".

**Phân phối (distributive).** Khi phần bên trái là một **type parameter trần** (chỉ `T`, không bọc gì) và T được thay bằng một union, compiler áp dụng conditional cho **từng thành viên** rồi hợp kết quả lại. Đánh giá `Exclude<'a' | 'b' | 'c', 'a'>` với định nghĩa `type Exclude<T, U> = T extends U ? never : T`:

| Bước | Thành viên | `extends 'a'`? | Kết quả |
|---|---|---|---|
| 1 | `'a'` | có | `never` |
| 2 | `'b'` | không | `'b'` |
| 3 | `'c'` | không | `'c'` |
| hợp | | | `never \| 'b' \| 'c'` = `'b' \| 'c'` |

Bước cuối dùng đúng quy tắc tập hợp: hợp với tập rỗng không đổi gì. Hai hệ quả hay bị hỏi:

- **`never` cho ra `never`**: `never` là union rỗng, phân phối qua không thành viên nào nên kết quả là `never`, bất kể nhánh X hay Y.
- **Tắt phân phối** bằng cách bọc cả hai vế: `[T] extends [U] ? X : Y`. Lúc này `T` không còn "trần", union được xét như một khối.

**`infer`** khai báo một biến kiểu **ngay trong vế `extends`**, để compiler "bắt" phần tương ứng khi so khớp. Đánh giá `ReturnType<typeof fetchUser>` với `fetchUser: (id: string) => Promise<User>` và `type ReturnType<F> = F extends (...args: any) => infer R ? R : never`:

1. So khớp `(id: string) => Promise<User>` với khuôn `(...args: any) => infer R`.
2. Phần tham số khớp (`any` nhận mọi thứ).
3. Vị trí kiểu trả về khớp `Promise<User>` với `infer R`, nên `R = Promise<User>`.
4. Điều kiện đúng, trả về nhánh `R`: `Promise<User>`. Lồng thêm `Awaited<...>` để gỡ Promise: `User`.

Nếu khuôn không khớp (F không phải hàm), lấy nhánh `never`.
:::
:::en
## 7. Conditional types and `infer`: step-by-step evaluation

A **conditional type** `T extends U ? X : Y` is a ternary for types: "if T is a subset of U then X, otherwise Y".

**Distribution.** When the left side is a **naked type parameter** (just `T`, unwrapped) and T is instantiated with a union, the compiler applies the conditional to **each member** and unions the results. Evaluating `Exclude<'a' | 'b' | 'c', 'a'>` with `type Exclude<T, U> = T extends U ? never : T`:

| Step | Member | `extends 'a'`? | Result |
|---|---|---|---|
| 1 | `'a'` | yes | `never` |
| 2 | `'b'` | no | `'b'` |
| 3 | `'c'` | no | `'c'` |
| union | | | `never \| 'b' \| 'c'` = `'b' \| 'c'` |

The last step uses exactly the set rule: a union with the empty set changes nothing. Two consequences that come up in interviews:

- **`never` yields `never`**: `never` is the empty union, distributing over zero members, so the result is `never` regardless of the X or Y branch.
- **Turn distribution off** by wrapping both sides: `[T] extends [U] ? X : Y`. Now `T` is no longer "naked" and the union is considered as a whole.

**`infer`** declares a type variable **inside the `extends` clause** so the compiler "captures" the matching part during matching. Evaluating `ReturnType<typeof fetchUser>` with `fetchUser: (id: string) => Promise<User>` and `type ReturnType<F> = F extends (...args: any) => infer R ? R : never`:

1. Match `(id: string) => Promise<User>` against the pattern `(...args: any) => infer R`.
2. The parameters match (`any` accepts everything).
3. The return position matches `Promise<User>` against `infer R`, so `R = Promise<User>`.
4. The condition holds, so the `R` branch is returned: `Promise<User>`. Wrap in `Awaited<...>` to unwrap the Promise: `User`.

If the pattern doesn't match (F isn't a function), the `never` branch is taken.
:::

```mermaid
flowchart TD
    IN["IsString applied to: string | number"] --> D{"Left side a naked type parameter?"}
    D -- "Yes: distribute" --> M1["string extends string ? 'yes' : 'no'"]
    D -- "Yes: distribute" --> M2["number extends string ? 'yes' : 'no'"]
    M1 --> R1["'yes'"]
    M2 --> R2["'no'"]
    R1 --> U["Union of results: 'yes' | 'no'"]
    R2 --> U
    D -- "No, wrapped in tuple" --> W["(string | number) extends string ? ... as one block"]
    W --> R3["'no'"]
```

:::vi
## 8. Mapped type, key remapping và template literal type

**Mapped type** `{ [K in Keys]: ... }` duyệt qua một union các key và tạo một thuộc tính cho mỗi key. Đánh giá `Partial<User>` với `type Partial<T> = { [K in keyof T]?: T[K] }` và `User = { id: string; name: string }`:

1. `keyof User` = `'id' | 'name'`.
2. Với `K = 'id'`: tạo thuộc tính `id?: User['id']` = `id?: string`.
3. Với `K = 'name'`: tạo `name?: string`.
4. Kết quả: `{ id?: string; name?: string }`.

Mapped type dạng `[K in keyof T]` được gọi là **homomorphic**: nó **giữ nguyên modifier** của T (`readonly`, `?`) trừ khi bạn thêm hoặc bỏ bằng `+`/`-` (ví dụ `-?` trong `Required`, `-readonly`). Khi T là một union, homomorphic mapped type cũng phân phối qua từng thành viên.

**Key remapping** bằng `as` (từ TS 4.1) đổi tên hoặc lọc key: mỗi key được đưa qua biểu thức sau `as`; nếu ra `never` thì key bị **bỏ**. Đây là cách lọc thuộc tính theo kiểu giá trị.

**Template literal type** tạo kiểu chuỗi từ kiểu khác. Khi bên trong có union, kết quả là **tích Descartes** của mọi tổ hợp: `` `${'sm' | 'lg'}-${'red' | 'blue'}` `` cho 4 thành viên. Kết hợp với `Capitalize`, `Uppercase`... rất hợp cho tên event, route, CSS class. Cẩn thận: tổ hợp của nhiều union lớn có thể sinh ra rất nhiều thành viên và làm compiler chậm.

Cảnh báo thực tế: type-level programming rất mạnh nhưng dễ thành code khó đọc, thông báo lỗi khó hiểu, và compiler chậm. Trong code ứng dụng, ưu tiên kiểu đơn giản; để dành các kỹ thuật này cho thư viện dùng chung hoặc chỗ thật sự mang lại an toàn.
:::
:::en
## 8. Mapped types, key remapping and template literal types

A **mapped type** `{ [K in Keys]: ... }` iterates over a union of keys and creates one property per key. Evaluating `Partial<User>` with `type Partial<T> = { [K in keyof T]?: T[K] }` and `User = { id: string; name: string }`:

1. `keyof User` = `'id' | 'name'`.
2. For `K = 'id'`: create `id?: User['id']` = `id?: string`.
3. For `K = 'name'`: create `name?: string`.
4. Result: `{ id?: string; name?: string }`.

A mapped type of the form `[K in keyof T]` is called **homomorphic**: it **preserves T's modifiers** (`readonly`, `?`) unless you add or remove them with `+`/`-` (e.g. `-?` in `Required`, `-readonly`). When T is a union, a homomorphic mapped type also distributes over each member.

**Key remapping** with `as` (since TS 4.1) renames or filters keys: each key goes through the expression after `as`; if it yields `never`, the key is **dropped**. That's how you filter properties by value type.

**Template literal types** build string types from other types. With unions inside, the result is the **Cartesian product** of all combinations: `` `${'sm' | 'lg'}-${'red' | 'blue'}` `` gives 4 members. Combined with `Capitalize`, `Uppercase` and friends, they're great for event names, routes and CSS classes. Careful: combining several large unions can produce a huge number of members and slow the compiler.

A practical warning: type-level programming is powerful but easily becomes unreadable code, cryptic error messages and a slow compiler. In application code, prefer simple types; save these techniques for shared libraries or places where they genuinely add safety.
:::

```ts
// infer: extract parts of a type
type ElementOf<T> = T extends readonly (infer E)[] ? E : never
type A = ElementOf<string[]> // string

// Distribution over unions, and how to switch it off
type ToArray<T> = T extends unknown ? T[] : never
type B = ToArray<string | number>       // string[] | number[]
type ToArrayNoDist<T> = [T] extends [unknown] ? T[] : never
type C = ToArrayNoDist<string | number> // (string | number)[]

// Mapped type + key remapping + template literal
type Getters<T> = {
  [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K]
}
type UserGetters = Getters<{ name: string; age: number }>
// { getName: () => string; getAge: () => number }

// Filtering keys: remap to never to drop them
type FunctionKeysOnly<T> = { [K in keyof T as T[K] extends Function ? K : never]: T[K] }
type Api = FunctionKeysOnly<{ id: string; load(): void; save(x: number): void }>
// { load(): void; save(x: number): void }

// Template literal Cartesian product
type Size = 'sm' | 'lg'
type Tone = 'red' | 'blue'
type ButtonClass = `btn-${Size}-${Tone}` // 'btn-sm-red' | 'btn-sm-blue' | 'btn-lg-red' | 'btn-lg-blue'

// Deep readonly (recursive mapped type)
type DeepReadonly<T> = T extends (...args: any[]) => any
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T

// Event map: handler payload type follows the event name
type Events = { login: { userId: string }; logout: undefined }
function on<E extends keyof Events>(event: E, handler: (payload: Events[E]) => void) {
  /* ... */
}
on('login', (p) => console.log(p.userId)) // p: { userId: string }
```

:::vi
## 9. Utility types có sẵn và nguyên tắc một nguồn sự thật

Mọi utility type có sẵn đều được xây từ mapped type và conditional type ở hai mục trên. Biết cách chúng được định nghĩa giúp bạn đoán đúng hành vi ở các trường hợp biên.
:::
:::en
## 9. Built-in utility types and a single source of truth

Every built-in utility type is built from the mapped and conditional types of the last two sections. Knowing how they're defined lets you predict their behaviour in edge cases.
:::

| Utility | Ý nghĩa / Meaning | Xây từ / Built from |
|---|---|---|
| `Partial<T>` / `Required<T>` | Mọi trường optional / bắt buộc · All fields optional / required | mapped, `?` / `-?` |
| `Readonly<T>` | Mọi trường readonly (nông) · All fields readonly (shallow) | mapped, `readonly` |
| `Pick<T, K>` / `Omit<T, K>` | Chọn / bỏ một số key · Keep / drop some keys | mapped / `Pick` + `Exclude` |
| `Record<K, V>` | Object có key K, value V · Object with keys K and values V | mapped |
| `Exclude<U, X>` / `Extract<U, X>` | Bỏ / giữ thành viên của union · Remove / keep union members | conditional, distributive |
| `NonNullable<T>` | Bỏ `null` và `undefined` · Remove `null` and `undefined` | `T & {}` |
| `ReturnType<F>` / `Parameters<F>` | Kiểu trả về / tham số của hàm · A function's return / parameter types | conditional + `infer` |
| `Awaited<T>` | Kiểu sau khi `await` (gỡ Promise lồng nhau) · The type after `await` (unwraps nested Promises) | recursive conditional + `infer` |
| `NoInfer<T>` | Chặn suy luận từ vị trí này (từ TS 5.4) · Block inference from this position (since TS 5.4) | intrinsic |

:::vi
Cách dùng thực tế: `type UpdateUserInput = Partial<Omit<User, 'id' | 'createdAt'>>` cho API update; `ReturnType<typeof createStore>` để lấy kiểu từ hàm thay vì khai báo lại. Nguyên tắc: **một nguồn sự thật** (single source of truth), các kiểu khác được **dẫn xuất** từ nó, sửa một chỗ là mọi nơi cập nhật theo.

**`Omit` không an toàn tuyệt đối**: `Omit<User, 'emial'>` (gõ sai) không báo lỗi, vì K của `Omit` chỉ ràng buộc là `keyof any` (bất kỳ string, number, symbol). Bên trong, `Exclude<keyof User, 'emial'>` không loại được gì nên kết quả là nguyên `User`. Muốn chặt hơn, tự viết `StrictOmit<T, K extends keyof T> = Omit<T, K>`.

**`Omit` trên union** cũng hay gây bất ngờ: `Omit` không phân phối, nên `Omit<A | B, 'x'>` chỉ giữ các key **chung** của A và B, làm mất discriminated union. Khi cần, viết phiên bản phân phối: `type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never`.
:::
:::en
In practice: `type UpdateUserInput = Partial<Omit<User, 'id' | 'createdAt'>>` for an update API; `ReturnType<typeof createStore>` to take a type from a function instead of declaring it again. The principle: **one source of truth**, with other types **derived** from it, so a single change updates everything.

**`Omit` isn't fully safe**: `Omit<User, 'emial'>` (a typo) doesn't error, because `Omit`'s K is only constrained to `keyof any` (any string, number or symbol). Inside, `Exclude<keyof User, 'emial'>` removes nothing, so the result is all of `User`. For a stricter version, write `StrictOmit<T, K extends keyof T> = Omit<T, K>`.

**`Omit` on a union** is another surprise: `Omit` doesn't distribute, so `Omit<A | B, 'x'>` keeps only the keys **common** to A and B, destroying a discriminated union. When needed, write a distributive version: `type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never`.
:::

:::vi
## 10. Các công cụ và cấu hình nên biết

**`unknown` thay vì `any`**: `any` tắt kiểm tra và **lây lan** (gán `any` vào đâu thì chỗ đó cũng mất type). `unknown` là tập mọi giá trị nên muốn dùng phải narrow trước. Dữ liệu từ `JSON.parse`, `catch (e)`, API bên ngoài nên coi là `unknown`.

**`as const`**: giữ giá trị literal và readonly, tắt widening: `const ROLES = ['admin', 'user'] as const`, rồi `type Role = (typeof ROLES)[number]` ra `'admin' | 'user'`. Một nguồn sự thật cho cả giá trị runtime lẫn kiểu.

**`satisfies`** (từ TS 4.9): kiểm tra giá trị khớp kiểu (là tập con) mà **không thay** kiểu đã suy luận. So với annotation `const x: T = ...` (kiểu của x bị nới thành T, mất chi tiết) và `as T` (gần như bỏ qua kiểm tra, chỉ lỗi khi hai kiểu hoàn toàn không liên quan), `satisfies` vừa kiểm tra vừa giữ chi tiết.

**Type assertion `as`** chỉ nên dùng khi bạn thật sự biết nhiều hơn compiler. `as unknown as X` đi qua đỉnh của hệ thống để ép sang bất kỳ kiểu nào, gần như luôn là dấu hiệu thiết kế có vấn đề. Toán tử non-null `!` cũng là một dạng assertion.

**Branded type**: theo structural typing, `UserId` và `OrderId` cùng là `string` thì gán lẫn được. Thêm một thuộc tính giả để chúng khác hình dạng: `type UserId = string & { readonly __brand: 'UserId' }`. Thuộc tính này không tồn tại lúc runtime; giá trị chỉ được tạo qua hàm kiểm tra hoặc `as` ở một chỗ duy nhất.

**tsconfig quan trọng**: `strict: true` (gồm `strictNullChecks`, `noImplicitAny`...), `noUncheckedIndexedAccess` (`arr[i]` và `record[key]` trả về `T | undefined`, bắt được nhiều bug thật), `exactOptionalPropertyTypes` (phân biệt "không có key" với "key có giá trị undefined").
:::
:::en
## 10. Tools and settings worth knowing

**`unknown` instead of `any`**: `any` switches checking off and **spreads** (wherever an `any` is assigned, types are lost). `unknown` is the set of all values, so you must narrow before using it. Treat data from `JSON.parse`, `catch (e)` and external APIs as `unknown`.

**`as const`**: keeps literal values and makes them readonly, turning widening off: `const ROLES = ['admin', 'user'] as const`, then `type Role = (typeof ROLES)[number]` gives `'admin' | 'user'`. One source of truth for both the runtime value and the type.

**`satisfies`** (since TS 4.9): checks that a value fits a type (is a subset) **without replacing** the inferred type. Compared with an annotation `const x: T = ...` (x's type widens to T, losing detail) and `as T` (mostly skips checking, erroring only when the types are completely unrelated), `satisfies` checks and keeps the detail.

**Type assertions with `as`** belong only where you truly know more than the compiler. `as unknown as X` goes through the top of the system to force any type, and is almost always a sign of a design problem. The non-null operator `!` is another kind of assertion.

**Branded types**: under structural typing, `UserId` and `OrderId` that are both `string` are interchangeable. Add a fake property so their shapes differ: `type UserId = string & { readonly __brand: 'UserId' }`. That property doesn't exist at runtime; values are created only through a validating function or an `as` in one single place.

**Important tsconfig flags**: `strict: true` (includes `strictNullChecks`, `noImplicitAny`…), `noUncheckedIndexedAccess` (`arr[i]` and `record[key]` return `T | undefined`, catching real bugs), `exactOptionalPropertyTypes` (distinguishes "key missing" from "key present with undefined").
:::

```ts
// satisfies: checked against the type, but specific types are preserved
type Route = { path: string; auth: boolean }
const routes = {
  home: { path: '/', auth: false },
  dashboard: { path: '/dashboard', auth: true },
} satisfies Record<string, Route>

routes.dashboard.path   // ✅ known key, autocomplete works
// routes.settings      // ❌ error: key doesn't exist (an annotation would have allowed any string key)

// as const: one source of truth for values and type
const ROLES = ['admin', 'editor', 'viewer'] as const
type Role = (typeof ROLES)[number] // 'admin' | 'editor' | 'viewer'

// Branded IDs
type UserId = string & { readonly __brand: 'UserId' }
type OrderId = string & { readonly __brand: 'OrderId' }
function getUser(id: UserId) { /* ... */ }
const orderId = 'o_1' as OrderId
// getUser(orderId) // ❌ OrderId is not assignable to UserId

// unknown in catch blocks
try {
  JSON.parse('{bad')
} catch (e: unknown) {
  const message = e instanceof Error ? e.message : String(e)
  console.error(message)
}
```

:::vi
## 11. Lỗi hay gặp

- Dùng `any` hoặc `as` để "sửa" lỗi compiler thay vì sửa kiểu cho đúng.
- Tin rằng type bảo vệ dữ liệu runtime: `const user = (await res.json()) as User` không kiểm tra gì cả, vì type bị xóa khi emit.
- Mô hình trạng thái bằng nhiều boolean/optional thay vì discriminated union.
- Viết lại cùng một kiểu ở nhiều nơi thay vì dẫn xuất (`Pick`, `Omit`, `ReturnType`, `typeof`).
- Generic thừa: `function log<T>(x: T): void` (T chỉ xuất hiện một lần, `unknown` là đủ).
- Quên rằng conditional type phân phối qua union và cho `never` khi đầu vào là `never`; quên `Omit` không phân phối.
- Quên rằng `Readonly<T>` chỉ nông, và `readonly` chỉ là ràng buộc lúc biên dịch.
- Dùng `enum` mà không hiểu nó sinh code runtime (numeric enum còn có reverse mapping); nhiều team chọn union literal hoặc object `as const`. Chế độ chỉ xóa type (như `erasableSyntaxOnly` hay type stripping của Node.js) không hỗ trợ `enum`.
- Type-level quá phức tạp khiến cả team không đọc được và compiler chậm.
:::
:::en
## 11. Common mistakes

- Using `any` or `as` to "fix" compiler errors instead of fixing the types.
- Believing types protect runtime data: `const user = (await res.json()) as User` checks nothing, since types are erased on emit.
- Modelling state with several booleans/optionals instead of a discriminated union.
- Re-declaring the same type in several places instead of deriving it (`Pick`, `Omit`, `ReturnType`, `typeof`).
- Pointless generics: `function log<T>(x: T): void` (T appears once; `unknown` is enough).
- Forgetting that conditional types distribute over unions and give `never` for a `never` input; forgetting that `Omit` doesn't distribute.
- Forgetting that `Readonly<T>` is shallow and that `readonly` is only a compile-time constraint.
- Using `enum` without realising it emits runtime code (numeric enums even get a reverse mapping); many teams prefer literal unions or `as const` objects. Erase-only modes (such as `erasableSyntaxOnly` or Node.js type stripping) don't support `enum`.
- Type-level code so clever that the team can't read it and the compiler slows down.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. any, unknown và never khác nhau thế nào? / What's the difference between any, unknown and never?</summary>

:::vi
Nghĩ theo tập hợp: `unknown` là tập mọi giá trị, nên gán gì vào cũng được nhưng muốn dùng thì phải narrow trước bằng `typeof`, `instanceof` hay type guard; em dùng nó cho dữ liệu bên ngoài và biến trong `catch`. `never` là tập rỗng: hàm luôn throw trả về `never`, `string & number` là `never`, và đó là thứ còn lại khi union bị thu hẹp hết, nên em dùng nó để kiểm tra exhaustiveness. `any` thì không phải tập nào cả, nó tắt kiểm tra: gán được cho mọi thứ, nhận mọi thứ, và lây sang các biến khác.
:::
:::en
Think in sets: `unknown` is the set of all values, so anything can be assigned to it but you must narrow it with `typeof`, `instanceof` or a type guard before use; I use it for external data and `catch` variables. `never` is the empty set: a function that always throws returns `never`, `string & number` is `never`, and it's what's left when a union is fully narrowed, so I use it for exhaustiveness checks. `any` isn't a set at all; it turns checking off: assignable to everything, accepting everything, and spreading to other variables.
:::

</details>

<details>
<summary>Q2. Discriminated union là gì và exhaustiveness check hoạt động thế nào? / What is a discriminated union and how does the exhaustiveness check work?</summary>

:::vi
Đó là union mà mỗi biến thể có một trường chung với giá trị literal khác nhau, ví dụ `status`. Control flow analysis lọc union theo từng nhánh: trong `case 'success'` chỉ còn biến thể success nên mới truy cập được `data`. Mỗi `case` loại bớt một biến thể, nên tới `default` nếu đã xử lý hết thì kiểu còn lại là `never`, và truyền vào hàm nhận `never` hợp lệ. Thêm trạng thái mới mà quên xử lý thì kiểu ở `default` là biến thể đó, không gán được cho `never`, compiler báo lỗi ngay. Lợi ích kèm theo là trạng thái vô lý như vừa loading vừa có lỗi không thể biểu diễn.
:::
:::en
It's a union where every variant shares a field with a different literal value, such as `status`. Control flow analysis filters the union per branch: inside `case 'success'` only the success variant remains, so `data` is accessible. Each `case` removes one variant, so by `default`, if everything is handled, the leftover type is `never` and passing it to a function taking `never` is valid. Add a new status and forget it, and the leftover type at `default` is that variant, which isn't assignable to `never`, so the compiler errors right there. A side benefit is that impossible states like loading-and-errored can't be represented.
:::

</details>

<details>
<summary>Q3. Hãy tự viết Pick, Partial và ReturnType / Implement Pick, Partial and ReturnType yourself</summary>

```ts
type MyPartial<T> = { [K in keyof T]?: T[K] }
type MyPick<T, K extends keyof T> = { [P in K]: T[P] }
type MyReturnType<F> = F extends (...args: any[]) => infer R ? R : never
```

:::vi
`Partial` là mapped type homomorphic duyệt mọi key của T và thêm modifier `?`; vì homomorphic nên `readonly` có sẵn được giữ lại. `Pick` duyệt chỉ những key trong K, với K ràng buộc là `keyof T` để không chọn key không tồn tại. `ReturnType` dùng conditional type kèm `infer`: compiler so khớp F với khuôn hàm, nếu khớp thì kiểu ở vị trí trả về được bắt vào R, không thì trả `never`.
:::
:::en
`Partial` is a homomorphic mapped type over every key of T adding the `?` modifier; being homomorphic, it keeps any existing `readonly`. `Pick` iterates only over the keys in K, with K constrained to `keyof T` so you can't pick a key that doesn't exist. `ReturnType` uses a conditional type with `infer`: the compiler matches F against a function pattern, and if it matches, the return-position type is captured as R, otherwise `never`.
:::

</details>

<details>
<summary>Q4. satisfies khác gì annotation và as? / How does satisfies differ from an annotation and from as?</summary>

:::vi
Annotation `const x: T = value` kiểm tra value là tập con của T, nhưng sau đó x mang kiểu T, nên mất chi tiết như key cụ thể hay giá trị literal. `as T` gần như bỏ qua kiểm tra, chỉ lỗi khi hai kiểu hoàn toàn không liên quan, nên có thể che bug. `satisfies T` kiểm tra value khớp T nhưng giữ nguyên kiểu đã suy luận. Với config route, `satisfies Record<string, Route>` cho em vừa kiểm tra từng route đúng hình dạng, vừa autocomplete đúng các key đã khai báo.
:::
:::en
An annotation `const x: T = value` checks that value is a subset of T, but then x has type T, losing detail like specific keys or literal values. `as T` mostly skips checking, erroring only when the types are completely unrelated, so it can hide bugs. `satisfies T` checks that value fits T but keeps the inferred type. For a route config, `satisfies Record<string, Route>` gives me a shape check on every route and autocomplete on the exact keys I declared.
:::

</details>

<details>
<summary>Q5. Đoán kiểu / Predict the types</summary>

```ts
type IsString<T> = T extends string ? 'yes' : 'no'
type R1 = IsString<string | number>
type R2 = IsString<never>
type R3 = [string | number] extends [string] ? 'yes' : 'no'
type R4 = keyof ({ a: 1; b: 2 } | { a: 3; c: 4 })
```

:::vi
`R1` là `'yes' | 'no'`: T là type parameter trần nên conditional phân phối, `string` cho `'yes'`, `number` cho `'no'`, rồi hợp lại. `R2` là `never`: `never` là union rỗng, phân phối qua không thành viên nào. `R3` là `'no'`: không có type parameter nào nên không phân phối, và `string | number` không phải tập con của `string`. `R4` là `'a'`: một giá trị kiểu union chỉ chắc chắn có các key chung của mọi thành viên, nên `keyof` của union là giao các tập key.
:::
:::en
`R1` is `'yes' | 'no'`: T is a naked type parameter so the conditional distributes, `string` gives `'yes'`, `number` gives `'no'`, then they're unioned. `R2` is `never`: `never` is the empty union, distributing over zero members. `R3` is `'no'`: there's no type parameter so nothing distributes, and `string | number` isn't a subset of `string`. `R4` is `'a'`: a value of a union type is only guaranteed to have the keys common to every member, so `keyof` of a union is the intersection of the key sets.
:::

</details>

<details>
<summary>Q6. Vì sao object có thừa thuộc tính lúc báo lỗi, lúc không? / Why does an object with extra properties sometimes error and sometimes not?</summary>

```ts
interface Point { x: number; y: number }
const p1: Point = { x: 1, y: 2, z: 3 } // ❌ error
const tmp = { x: 1, y: 2, z: 3 }
const p2: Point = tmp                   // ✅ ok
```

:::vi
Theo structural typing, `{ x, y, z }` là tập con của `Point` nên về nguyên tắc gán được, đó là lý do `p2` hợp lệ. Nhưng TypeScript có thêm excess property check, chỉ áp dụng cho object literal mới được gán trực tiếp vào chỗ có kiểu khai báo, vì lúc đó thuộc tính thừa gần như chắc chắn là lỗi gõ và sẽ bị mất ngay. Khi object đi qua biến trung gian, nó có thể được dùng ở chỗ khác với đủ thuộc tính, nên compiler không kiểm tra thừa nữa.
:::
:::en
Under structural typing, `{ x, y, z }` is a subset of `Point`, so in principle it's assignable, which is why `p2` is fine. But TypeScript adds an excess property check that only applies to fresh object literals assigned directly to a typed location, because there an extra property is almost certainly a typo and would be lost immediately. When the object goes through an intermediate variable, it might be used elsewhere with all its properties, so the compiler no longer checks for extras.
:::

</details>

:::vi
## 13. Tóm tắt

- Compiler parse → bind (đồ thị luồng điều khiển) → check → emit; type bị xóa lúc emit, nên dữ liệu bên ngoài phải validate bằng code chạy thật.
- Kiểu là tập giá trị: union là hợp, intersection là giao, `unknown` là đỉnh, `never` là tập rỗng; gán được nghĩa là tập con; object dùng structural typing.
- Generic được suy luận bằng cách so khớp đối số với tham số; literal bị widen trừ khi dùng `as const` hoặc const type parameter.
- Narrowing là control flow analysis lọc union theo từng nhánh; discriminated union + `never` làm trạng thái sai không biểu diễn được và bắt case bị quên.
- Conditional type phân phối qua union khi T trần (`never` cho `never`); `infer` bắt một phần kiểu khi so khớp.
- Mapped type duyệt key, homomorphic giữ modifier, `as` đổi tên hoặc lọc key; template literal tạo tích Descartes.
- Dẫn xuất kiểu từ một nguồn sự thật; `unknown` thay `any`, `satisfies` thay `as`; bật `strict` và `noUncheckedIndexedAccess`.
:::
:::en
## 13. Summary

- The compiler parses → binds (control flow graph) → checks → emits; types are erased on emit, so external data must be validated by code that runs.
- Types are sets of values: union is union, intersection is intersection, `unknown` is the top, `never` the empty set; assignable means subset; objects use structural typing.
- Generics are inferred by matching arguments against parameters; literals widen unless you use `as const` or a const type parameter.
- Narrowing is control flow analysis filtering unions per branch; discriminated unions + `never` make illegal states unrepresentable and catch forgotten cases.
- Conditional types distribute over unions when T is naked (`never` gives `never`); `infer` captures part of a type during matching.
- Mapped types iterate keys, homomorphic ones keep modifiers, `as` renames or filters keys; template literals form Cartesian products.
- Derive types from one source of truth; `unknown` over `any`, `satisfies` over `as`; enable `strict` and `noUncheckedIndexedAccess`.
:::
