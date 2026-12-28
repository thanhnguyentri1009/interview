---
title_vi: Validate hai phía và chia sẻ schema (Zod)
title_en: Validating on both sides and sharing schemas (Zod)
summary_vi: Validate ở frontend để người dùng sửa lỗi nhanh, validate ở backend để bảo vệ dữ liệu. Bài này mổ xẻ cách một schema Zod thực sự parse dữ liệu (duyệt cây schema, coerce, gom issue theo path), cách TypeScript suy ra type từ schema, luồng lỗi từ server về đúng ô input, và những gì không thể chia sẻ.
summary_en: Validate on the frontend so users can fix mistakes quickly, and on the backend to protect your data. This article takes apart how a Zod schema actually parses data (walking the schema tree, coercion, collecting issues by path), how TypeScript infers types from a schema, how server errors travel back to the right input, and what can't be shared.
tags: fullstack, validation, zod, typescript, forms, interview
---

:::vi
## 1. Vấn đề: một quy tắc, hai nơi, ba phiên bản

Form đăng ký yêu cầu mật khẩu ít nhất 8 ký tự. Frontend kiểm tra `>= 8`. Sau đó yêu cầu đổi thành 10, backend sửa, frontend quên. Kết quả: người dùng điền 9 ký tự, form báo hợp lệ, bấm gửi thì server trả lỗi khó hiểu.

Ngược lại, nếu chỉ validate ở frontend, ai đó dùng `curl` gửi thẳng email rỗng, tuổi âm, chuỗi dài một triệu ký tự vào database. Nếu chỉ validate ở backend, người dùng phải gửi form rồi chờ mới biết mình điền sai.

Hai phía validate vì **hai mục đích khác nhau**:
- **Frontend**: trải nghiệm người dùng. Báo lỗi ngay, đúng chỗ, không tốn request. Không phải bảo mật, vì có thể bị vượt qua.
- **Backend**: tính đúng đắn và bảo mật. Đây là **ranh giới tin cậy (trust boundary)**: điểm mà dữ liệu từ thế giới bên ngoài đi vào hệ thống của bạn. Bắt buộc, không bao giờ bỏ.

Mục tiêu của bài: **định nghĩa quy tắc một lần**, dùng ở cả hai phía, hiểu thư viện schema làm gì bên dưới khi nó "parse", và biết rõ phần nào chỉ backend làm được. Chi tiết validate ở backend có ở bài [validation và xử lý lỗi](#/backend/junior/validation-errors), còn form ở frontend có ở [form trong React](#/frontend/junior/react-forms).
:::
:::en
## 1. The problem: one rule, two places, three versions

A sign-up form requires passwords of at least 8 characters. The frontend checks `>= 8`. Later the rule becomes 10; the backend is updated, the frontend forgotten. Result: a user types 9 characters, the form says it's valid, and on submit the server returns a confusing error.

Conversely, if you validate only on the frontend, someone uses `curl` to send an empty email, a negative age or a million-character string straight into the database. If you validate only on the backend, users must submit and wait before learning they made a mistake.

The two sides validate for **different purposes**:
- **Frontend**: user experience. Instant, in-place errors with no request. Not security, since it can be bypassed.
- **Backend**: correctness and security. This is the **trust boundary**: the point where data from the outside world enters your system. Mandatory, never skipped.

The goal of this article: **define the rules once**, use them on both sides, understand what the schema library does underneath when it "parses", and know exactly which parts only the backend can do. Backend validation in depth is in [validation and errors](#/backend/junior/validation-errors), and frontend forms in [React forms](#/frontend/junior/react-forms).
:::

:::vi
## 2. Dữ liệu đi qua những lớp kiểm tra nào

Trước khi nói về Zod, hãy nhìn toàn bộ đường đi của một giá trị từ ô input tới database. Mỗi lớp có một việc riêng, và **không lớp nào thay được lớp sau nó**:

1. **Trình duyệt (HTML)**: `type="email"`, `required`, `maxlength`. Rẻ, nhưng giao diện lỗi khó tùy biến, nên nhiều form tắt bằng `noValidate` và để thư viện form lo.
2. **Schema ở client**: chạy khi rời ô hoặc khi submit. Báo lỗi theo từng trường, chặn request vô ích. Đây là lớp **UX**.
3. **Mạng**: từ đây trở đi mọi thứ có thể bị giả mạo. Request có thể đến từ `curl`, từ script, từ bản app cũ chưa cập nhật.
4. **Schema ở server**: parse body, loại trường thừa, chuyển kiểu. Đây là lớp **ranh giới tin cậy**: sau lớp này code bên trong được phép tin vào hình dạng dữ liệu.
5. **Business rule ở service**: những quy tắc cần trạng thái hệ thống: email đã tồn tại chưa, tồn kho đủ không, người này có quyền sửa đơn này không.
6. **Ràng buộc database**: `NOT NULL`, `UNIQUE`, `CHECK`, foreign key. Lớp cuối cùng, bắt được cả race condition mà tầng ứng dụng bỏ sót.

Sơ đồ dưới đây cho thấy lớp nào dùng chung schema và lớp nào chỉ có ở server. Phần chia sẻ được là lớp 2 và lớp 4; lớp 5 và 6 luôn chỉ ở backend.
:::
:::en
## 2. Which checks the data passes through

Before talking about Zod, look at the full path of a value from an input field to the database. Each layer has its own job, and **no layer replaces the one after it**:

1. **Browser (HTML)**: `type="email"`, `required`, `maxlength`. Cheap, but error UI is hard to customize, so many forms disable it with `noValidate` and let the form library handle it.
2. **Client schema**: runs on blur or submit. Per-field errors, blocks pointless requests. This is the **UX** layer.
3. **Network**: from here on anything can be forged. The request may come from `curl`, a script, or an outdated app version.
4. **Server schema**: parses the body, strips extra fields, converts types. This is the **trust boundary**: after it, inner code may trust the shape of the data.
5. **Business rules in the service**: rules needing system state: is the email taken, is there enough stock, may this user edit this order.
6. **Database constraints**: `NOT NULL`, `UNIQUE`, `CHECK`, foreign keys. The last layer, catching even race conditions the application misses.

The diagram below shows which layers share the schema and which exist only on the server. The shareable parts are layers 2 and 4; layers 5 and 6 are always backend-only.
:::

```mermaid
flowchart LR
    subgraph Browser["Browser (untrusted)"]
        H["HTML attributes: required, maxlength"]
        C["Client schema via form resolver"]
    end
    subgraph Server["Server (trusted)"]
        S["Server schema: parse, strip, coerce"]
        B["Service rules: email taken, permissions"]
        D["DB constraints: UNIQUE, NOT NULL, CHECK"]
    end
    P["packages/shared: SignUpSchema"]
    H --> C
    C -- "HTTP request (can be forged)" --> S
    S --> B --> D
    P -. "imported by" .-> C
    P -. "imported by" .-> S
```

:::vi
## 3. Schema là gì bên dưới: một cây các parser

**Schema validation** là mô tả "hình dạng" dữ liệu hợp lệ một cách khai báo, rồi để thư viện kiểm tra dữ liệu thật theo mô tả đó, thay vì viết hàng loạt câu `if`. **Zod** là thư viện như vậy cho TypeScript, chạy được ở cả trình duyệt và Node.js.

Điều quan trọng cần hiểu: mỗi lần bạn gọi `z.string()`, `z.object({...})`, `.min(10)`, Zod **không kiểm tra gì cả**. Nó chỉ tạo ra một **object mô tả** (bên trong gọi là definition), lưu kiểu cần kiểm tra và danh sách các check. Các lời gọi nối nhau (`.trim().toLowerCase().email()`) trả về schema **mới** có thêm check, không sửa schema cũ: schema là bất biến (immutable). Kết quả là một **cây**: `z.object` là nút gốc, mỗi trường là một nút con, nút con có thể là object khác, mảng, union...

Việc kiểm tra chỉ xảy ra khi gọi `parse(input)` hoặc `safeParse(input)`. Lúc đó Zod **duyệt cây từ gốc xuống**, mang theo một **path** (đường dẫn tới giá trị đang xét, ví dụ `['address', 'city']`) và một danh sách **issue** dùng chung.

Với mỗi nút, quy trình gần như giống nhau:
1. **Kiểm tra kiểu gốc.** `z.string()` hỏi `typeof input === 'string'`. Sai kiểu thì ghi issue `invalid_type` và **dừng nhánh này**: không có ý nghĩa kiểm tra độ dài của một con số.
2. **Chạy lần lượt các check theo thứ tự khai báo.** Với string: `trim` và `toLowerCase` *thay đổi* giá trị đang xét, rồi `email` kiểm tra trên giá trị đã đổi. Một check thất bại ghi issue (`too_small`, `invalid_string`...) nhưng **không dừng** các check khác. Nhờ vậy một trường có thể báo nhiều lỗi cùng lúc.
3. **Trả kết quả cho nút cha**: giá trị đã xử lý, kèm trạng thái "sạch", "có lỗi nhưng đã kiểm tra hết" hoặc "hỏng hẳn" (sai kiểu).

Với `z.object`, các bước là:
1. Kiểm tra input có phải object thường (không phải `null`, không phải mảng). Không phải thì issue `invalid_type` ở path hiện tại.
2. **Duyệt các key đã khai báo trong shape**, với mỗi key gọi schema con với path nối thêm tên key. Key thiếu thì schema con nhận `undefined`: nếu nó không phải `.optional()`, sẽ ra issue `invalid_type` (required).
3. **Key không khai báo**: mặc định bị **bỏ đi (strip)**, không báo lỗi. Đây chính là thứ chống **mass assignment**: body gửi thêm `role: "admin"` thì output không có `role`. Muốn báo lỗi khi có key lạ thì dùng chế độ strict (`.strict()` ở Zod v3, `z.strictObject` ở Zod v4); `.passthrough()` (v3) hay `z.looseObject` (v4) thì giữ lại key lạ, đừng dùng cho request ghi dữ liệu.
4. Gom output của các key thành một **object mới**. Input gốc không bị sửa.

Sau cùng, **refinement** gắn bằng `.refine` trên object (ví dụ so sánh hai mật khẩu) chạy trên output của object. Chi tiết dễ gây bất ngờ: nếu phần object có lỗi kiểu (thiếu trường, sai kiểu), refinement cấp object **bị bỏ qua**, vì hàm của bạn không thể chạy an toàn trên dữ liệu sai hình dạng; còn lỗi dạng `too_small` hay email sai thì không chặn nó. Đây là hành vi của Zod v3; Zod v4 giữ nguyên tắc tương tự nhưng chi tiết có điều chỉnh, nên đừng viết UI phụ thuộc vào thứ tự xuất hiện của lỗi cross-field.

**`parse` khác `safeParse` ở cách báo kết quả**, không ở cách kiểm tra: `parse` ném `ZodError` chứa mảng `issues`; `safeParse` trả `{ success: true, data }` hoặc `{ success: false, error }`. Nếu schema có refine hoặc transform `async`, phải dùng `parseAsync` / `safeParseAsync`.
:::
:::en
## 3. What a schema is underneath: a tree of parsers

**Schema validation** means declaratively describing the "shape" of valid data and letting a library check real data against it, instead of writing piles of `if` statements. **Zod** is such a library for TypeScript, running in both the browser and Node.js.

The key thing to understand: every time you call `z.string()`, `z.object({...})` or `.min(10)`, Zod **checks nothing**. It just creates a **descriptor object** (internally called a definition) holding the expected type and a list of checks. Chained calls (`.trim().toLowerCase().email()`) return a **new** schema with an extra check rather than mutating the old one: schemas are immutable. The result is a **tree**: `z.object` is the root, each field a child node, and children can be other objects, arrays, unions...

Checking only happens when you call `parse(input)` or `safeParse(input)`. Zod then **walks the tree top-down**, carrying a **path** (the location of the current value, e.g. `['address', 'city']`) and a shared list of **issues**.

For each node, the procedure is roughly the same:
1. **Check the base type.** `z.string()` asks `typeof input === 'string'`. A wrong type records an `invalid_type` issue and **stops this branch**: there's no point checking the length of a number.
2. **Run the checks in declaration order.** For strings, `trim` and `toLowerCase` *change* the current value, then `email` checks the changed value. A failing check records an issue (`too_small`, `invalid_string`...) but **doesn't stop** the other checks, so one field can report several errors at once.
3. **Return the result to the parent**: the processed value, plus a status of "clean", "has issues but fully checked", or "broken" (wrong type).

For `z.object`, the steps are:
1. Check the input is a plain object (not `null`, not an array). If not, an `invalid_type` issue at the current path.
2. **Walk the keys declared in the shape**, calling each child schema with the key appended to the path. A missing key means the child receives `undefined`: unless it's `.optional()`, that's an `invalid_type` (required) issue.
3. **Undeclared keys**: **stripped** by default, with no error. This is what prevents **mass assignment**: a body with an extra `role: "admin"` yields output without `role`. To reject unknown keys use strict mode (`.strict()` in Zod v3, `z.strictObject` in Zod v4); `.passthrough()` (v3) or `z.looseObject` (v4) keeps them, so don't use those for write requests.
4. Assemble the keys' outputs into a **new object**. The original input is not modified.

Finally, a **refinement** attached with `.refine` on the object (e.g. comparing two passwords) runs on the object's output. A surprising detail: if the object part has type errors (missing field, wrong type), the object-level refinement **is skipped**, since your function can't safely run on wrongly shaped data; issues like `too_small` or a bad email don't block it. That's Zod v3 behaviour; Zod v4 follows a similar principle with adjusted details, so don't build UI that depends on when cross-field errors appear.

**`parse` and `safeParse` differ in how they report**, not in how they check: `parse` throws a `ZodError` containing an `issues` array; `safeParse` returns `{ success: true, data }` or `{ success: false, error }`. If the schema has `async` refinements or transforms, use `parseAsync` / `safeParseAsync`.
:::

```mermaid
flowchart TD
    R["z.object (root, path = [])"] --> E["email: z.string, path = [email]"]
    R --> N["displayName: z.string, path = [displayName]"]
    R --> P["password: z.string, path = [password]"]
    R --> A["age: optional of coerce number, path = [age]"]
    R --> X["unknown keys (role, isAdmin): stripped"]
    E --> E1["type check, then trim, toLowerCase, email"]
    A --> A1["undefined: skip. else Number(value), int, min 13"]
    R --> RF["refine on object output: password equals confirmPassword"]
```

:::vi
## 4. Đi qua một lần parse, từng bước

Đây là schema dùng xuyên suốt bài. Lưu ý cách tổ chức: một schema **gốc không có refine** (`UserBase`), từ đó dẫn xuất schema cho API và schema cho form.
:::
:::en
## 4. Walking through one parse, step by step

This is the schema used throughout the article. Note the structure: a **base schema without refinements** (`UserBase`), from which the API schema and the form schema are derived.
:::

```ts
// packages/shared/src/schemas/user.ts
import { z } from 'zod'

// Base object: no .refine here, so .pick/.omit/.extend stay available
export const UserBase = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  displayName: z.string().trim().min(2, 'At least 2 characters').max(50),
  password: z.string().min(10, 'At least 10 characters').max(128),
  age: z.coerce.number().int().min(13, 'You must be at least 13').optional(),
})

// What the API accepts: exactly the base fields
export const SignUpRequestSchema = UserBase

// What the form holds: base + confirmation, with a cross-field rule
export const SignUpFormSchema = UserBase.extend({
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'], // attach the error to this field
})

export type SignUpFormInput = z.input<typeof SignUpFormSchema>   // what the inputs hold
export type SignUpFormOutput = z.output<typeof SignUpFormSchema> // after parsing
export type SignUpRequest = z.output<typeof SignUpRequestSchema> // what the server works with

// Field-level error format shared by API and UI
export type FieldErrors = Record<string, string[]>
```

:::vi
Giả sử form gửi input sau vào `SignUpFormSchema.safeParse`:

`{ email: '  An@Mail.COM ', displayName: 'A', password: 'correct-horse-1', confirmPassword: 'correct-horse-2', age: '12', role: 'admin' }`

Trạng thái sau từng bước:

| Bước | Nút đang xét (path) | Việc Zod làm | Giá trị sau bước | Issue mới |
|---|---|---|---|---|
| 1 | object `[]` | input là object thường → OK | | |
| 2 | `[email]` | typeof string ✓ → trim → toLowerCase → email ✓ | `'an@mail.com'` | |
| 3 | `[displayName]` | string ✓ → trim → min 2 ✗ → max 50 ✓ | `'A'` | `too_small` |
| 4 | `[password]` | string ✓ → min 10 ✓ → max 128 ✓ | `'correct-horse-1'` | |
| 5 | `[age]` | không phải `undefined` → `Number('12')` = 12 → int ✓ → min 13 ✗ | `12` | `too_small` |
| 6 | `[confirmPassword]` | string ✓ | `'correct-horse-2'` | |
| 7 | key `role` | không có trong shape → bỏ | (không có) | |
| 8 | refine trên object | không có lỗi kiểu nên refine chạy: hai mật khẩu khác nhau ✗ | | `custom` tại `[confirmPassword]` |

Kết quả: `success: false`, `error.issues` có 3 phần tử, mỗi phần tử có dạng `{ code, path, message }` cùng vài trường phụ tùy loại (ví dụ `minimum`). Gọi `error.flatten()` sẽ nhóm theo phần tử đầu của path:

`{ formErrors: [], fieldErrors: { displayName: ['At least 2 characters'], age: ['You must be at least 13'], confirmPassword: ['Passwords do not match'] } }`

Issue có path rỗng `[]` rơi vào `formErrors` (lỗi cấp form). Ở Zod v4, cách được khuyến nghị là hàm `z.flattenError(error)`; `.flatten()` vẫn còn nhưng bị đánh dấu deprecated. Đây chính là định dạng mà server sẽ gửi về và form sẽ gắn vào từng ô.

Ba điều rút ra từ bảng:
- **Coerce là chuyển kiểu mù.** `z.coerce.number()` gọi `Number(value)` rồi mới kiểm tra. `Number('')` là `0`, `Number(null)` là `0`, `Number('abc')` là `NaN` (bị từ chối). Vì vậy ô tuổi để trống trong HTML form gửi `''`, bị coerce thành `0`, và người dùng nhận lỗi "phải từ 13 tuổi" dù họ không điền gì. Cách sửa: tiền xử lý chuỗi rỗng thành `undefined` (`z.preprocess`) hoặc để thư viện form trả số (`valueAsNumber`).
- **Output khác input.** Email đã được chuẩn hóa, `age` đã là số, `role` biến mất. Server phải dùng **output**, không dùng lại `req.body` gốc.
- **Một lần parse báo tất cả lỗi.** Người dùng sửa một lần, không phải submit năm lần để thấy năm lỗi.
:::
:::en
Suppose the form passes this input to `SignUpFormSchema.safeParse`:

`{ email: '  An@Mail.COM ', displayName: 'A', password: 'correct-horse-1', confirmPassword: 'correct-horse-2', age: '12', role: 'admin' }`

State after each step:

| Step | Node (path) | What Zod does | Value after step | New issue |
|---|---|---|---|---|
| 1 | object `[]` | input is a plain object → OK | | |
| 2 | `[email]` | typeof string ✓ → trim → toLowerCase → email ✓ | `'an@mail.com'` | |
| 3 | `[displayName]` | string ✓ → trim → min 2 ✗ → max 50 ✓ | `'A'` | `too_small` |
| 4 | `[password]` | string ✓ → min 10 ✓ → max 128 ✓ | `'correct-horse-1'` | |
| 5 | `[age]` | not `undefined` → `Number('12')` = 12 → int ✓ → min 13 ✗ | `12` | `too_small` |
| 6 | `[confirmPassword]` | string ✓ | `'correct-horse-2'` | |
| 7 | key `role` | not in the shape → stripped | (absent) | |
| 8 | refine on object | no type errors, so it runs: passwords differ ✗ | | `custom` at `[confirmPassword]` |

Result: `success: false`, and `error.issues` holds 3 entries, each shaped `{ code, path, message }` plus a few type-specific fields (e.g. `minimum`). Calling `error.flatten()` groups them by the first path element:

`{ formErrors: [], fieldErrors: { displayName: ['At least 2 characters'], age: ['You must be at least 13'], confirmPassword: ['Passwords do not match'] } }`

Issues with an empty path `[]` land in `formErrors` (form-level errors). In Zod v4 the recommended way is the `z.flattenError(error)` function; `.flatten()` still exists but is deprecated. This is exactly the format the server will send back and the form will attach to each input.

Three takeaways from the table:
- **Coercion is blind conversion.** `z.coerce.number()` calls `Number(value)` before checking. `Number('')` is `0`, `Number(null)` is `0`, `Number('abc')` is `NaN` (rejected). So an empty age field in an HTML form sends `''`, gets coerced to `0`, and the user sees "must be at least 13" without having typed anything. The fix: preprocess empty strings to `undefined` (`z.preprocess`) or have the form library return numbers (`valueAsNumber`).
- **Output differs from input.** The email is normalized, `age` is a number, `role` is gone. The server must use the **output**, never the raw `req.body` again.
- **One parse reports every error.** Users fix everything at once instead of submitting five times to discover five errors.
:::

:::vi
## 5. Type được suy ra từ schema thế nào

TypeScript chỉ tồn tại lúc compile: khi build ra JavaScript, mọi type bị xóa. Khai báo `req.body as SignUpRequest` chỉ là **lời hứa với compiler**, dữ liệu thật vẫn có thể là bất cứ thứ gì. Zod lấp khoảng trống này bằng cách để **cùng một object** vừa kiểm tra lúc chạy, vừa mang type lúc compile.

Cơ chế bên dưới:
1. Mỗi class schema là generic, mang theo hai type ẩn: **output** (type sau khi parse) và **input** (type mà nó chấp nhận). `z.string()` có output là `string`.
2. Mỗi method trả về schema có type mới. `.optional()` biến output thành `T | undefined`. `.transform(fn)` biến output thành type trả về của `fn`. `z.coerce.number()` có output `number`, còn input thì rộng hơn (ở Zod v4 là `unknown`).
3. `z.object(shape)` dùng **mapped type** của TypeScript để duyệt từng key của shape và lấy output của từng schema con. Key có output chứa `undefined` được đánh dấu là key tùy chọn (`age?:`).
4. `.refine` không đổi type (nó chỉ kiểm tra), còn `.extend` gộp shape mới vào shape cũ.
5. `z.infer<typeof S>` (đồng nghĩa `z.output`) chỉ đơn giản là **đọc type output ẩn** của `S`; `z.input<typeof S>` đọc type input.

Với schema ở trên, hai type khác nhau ở đúng những chỗ có chuyển đổi:

| Trường | `z.input<typeof SignUpFormSchema>` | `z.output<typeof SignUpFormSchema>` |
|---|---|---|
| `email` | `string` | `string` (đã trim, lowercase, nhưng type vẫn là string) |
| `age` | rộng hơn `number` (tùy phiên bản: `unknown` hoặc `any`), tùy chọn | `number \| undefined`, tùy chọn |
| `confirmPassword` | `string` | `string` |
| `role` | không có | không có |

Vì vậy form nên được type theo **input** (giá trị thô trong các ô), còn hàm xử lý sau khi parse và server dùng **output**. Nhầm hai type này là nguồn của nhiều lỗi type khó hiểu khi dùng transform.

Hệ quả hay nhất: khi bạn đổi `min(10)` thành `min(12)`, cả form lẫn API đổi theo; khi bạn thêm trường `phone`, compiler chỉ ra mọi chỗ ở frontend và backend chưa xử lý trường mới.
:::
:::en
## 5. How types are inferred from a schema

TypeScript exists only at compile time: when you build to JavaScript, every type is erased. Declaring `req.body as SignUpRequest` is just **a promise to the compiler**; the real data can still be anything. Zod fills that gap by having **the same object** check at runtime and carry types at compile time.

The mechanism underneath:
1. Every schema class is generic, carrying two hidden types: **output** (the type after parsing) and **input** (the type it accepts). `z.string()` has output `string`.
2. Each method returns a schema with a new type. `.optional()` makes the output `T | undefined`. `.transform(fn)` makes the output `fn`'s return type. `z.coerce.number()` has output `number` while its input is wider (`unknown` in Zod v4).
3. `z.object(shape)` uses a TypeScript **mapped type** to walk each key of the shape and take each child schema's output. Keys whose output includes `undefined` become optional keys (`age?:`).
4. `.refine` doesn't change the type (it only checks), and `.extend` merges the new shape into the old one.
5. `z.infer<typeof S>` (an alias of `z.output`) simply **reads `S`'s hidden output type**; `z.input<typeof S>` reads the input type.

For the schema above, the two types differ exactly where conversions happen:

| Field | `z.input<typeof SignUpFormSchema>` | `z.output<typeof SignUpFormSchema>` |
|---|---|---|
| `email` | `string` | `string` (trimmed and lowercased, but still a string type) |
| `age` | wider than `number` (`unknown` or `any` depending on version), optional | `number \| undefined`, optional |
| `confirmPassword` | `string` | `string` |
| `role` | absent | absent |

So the form should be typed by the **input** (raw values in the inputs), while post-parse handlers and the server use the **output**. Mixing them up causes many confusing type errors once transforms are involved.

The best consequence: change `min(10)` to `min(12)` and both the form and the API follow; add a `phone` field and the compiler points at every place in the frontend and backend that doesn't handle it yet.
:::

:::vi
## 6. Backend: middleware validate dùng schema chung

Server parse `req.body` bằng schema, chỉ dùng **dữ liệu đã parse** (không dùng lại `req.body` gốc), và trả lỗi theo từng trường với định dạng mà frontend hiểu được. Thứ tự trong một request:

1. Middleware parse JSON (`express.json()` với giới hạn kích thước) biến chuỗi body thành object. Body quá lớn bị từ chối **trước khi** tới schema, vì validate một chuỗi một triệu ký tự đã là tốn tài nguyên.
2. `validateBody(schema)` gọi `safeParse`. Thất bại thì trả `400` với `fieldErrors` và **dừng chuỗi middleware** (không gọi `next()`).
3. Thành công thì thay `req.body` bằng output đã làm sạch rồi gọi `next()`.
4. Handler chạy business rule cần database (email trùng), rồi ghi dữ liệu.
5. Nếu database từ chối vì ràng buộc `UNIQUE` (hai request đăng ký cùng email đến gần như cùng lúc, cả hai đều qua bước 4), handler bắt lỗi đó và cũng trả `409` với cùng định dạng.
:::
:::en
## 6. Backend: validation middleware using the shared schema

The server parses `req.body` with the schema, uses only the **parsed data** (never the raw `req.body` again), and returns per-field errors in a format the frontend understands. The order within a request:

1. The JSON middleware (`express.json()` with a size limit) turns the body string into an object. Oversized bodies are rejected **before** reaching the schema, since validating a million-character string is already wasted work.
2. `validateBody(schema)` calls `safeParse`. On failure it returns `400` with `fieldErrors` and **ends the middleware chain** (no `next()`).
3. On success it replaces `req.body` with the cleaned output and calls `next()`.
4. The handler runs business rules that need the database (duplicate email), then writes.
5. If the database rejects the insert on a `UNIQUE` constraint (two sign-ups with the same email arrive almost simultaneously and both pass step 4), the handler catches that and also returns `409` in the same format.
:::

```ts
// apps/api/src/middleware/validate.ts
import type { RequestHandler } from 'express'
import type { ZodTypeAny } from 'zod'

export const validateBody = (schema: ZodTypeAny): RequestHandler => (req, res, next) => {
  const result = schema.safeParse(req.body)
  if (!result.success) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Invalid input',
      fieldErrors: result.error.flatten().fieldErrors, // { email: ['Invalid email address'], ... }
    })
  }
  req.body = result.data // cleaned: trimmed, lowercased, unknown keys stripped
  next()
}
```

```ts
// apps/api/src/modules/auth/signup.routes.ts
import express, { Router } from 'express'
import bcrypt from 'bcrypt'
import { SignUpRequestSchema, type SignUpRequest } from '@shop/shared'
import { validateBody } from '../../middleware/validate'
import { db, isUniqueViolation } from '../../db'

export const signup = Router()
const emailTaken = { code: 'EMAIL_TAKEN', message: 'Email already registered',
  fieldErrors: { email: ['This email is already registered'] } }

signup.post('/signup', express.json({ limit: '10kb' }), validateBody(SignUpRequestSchema),
  async (req, res, next) => {
    try {
      const { email, displayName, password, age } = req.body as SignUpRequest

      // rule only the server can check: it needs the database
      if (await db.user.findUnique({ where: { email } })) return res.status(409).json(emailTaken)

      const user = await db.user.create({
        data: { email, displayName, age, passwordHash: await bcrypt.hash(password, 12) },
        // role, isAdmin, ownerId are never taken from the client
      })
      res.status(201).json({ id: user.id, email: user.email })
    } catch (e) {
      if (isUniqueViolation(e)) return res.status(409).json(emailTaken) // race: DB is the final guard
      next(e)
    }
  })
```

:::vi
Lưu ý server dùng `SignUpRequestSchema`, không có `confirmPassword`: việc nhập lại mật khẩu là chuyện UX của form, server không cần biết. Frontend chỉ gửi các trường mà API khai báo. Nếu bạn vẫn muốn server kiểm tra `confirmPassword` (ví dụ API công khai cho nhiều client), hãy dùng chung `SignUpFormSchema` ở server. Cả hai cách đều đúng, miễn là có quyết định rõ ràng.

## 7. Frontend: cùng schema cho form React, và đường đi của lỗi

Với React Hook Form, `zodResolver` (từ package `@hookform/resolvers`) cho phép dùng thẳng schema Zod. Bên dưới, mỗi lần form cần validate (theo `mode`, ví dụ khi rời ô với `onBlur`, và luôn khi submit):

1. React Hook Form gom giá trị hiện tại của mọi ô đã `register` thành một object.
2. Resolver gọi `schema.safeParseAsync(values)` (dùng bản async để hỗ trợ refine async).
3. Nếu có issue, resolver chuyển mỗi issue thành một mục lỗi theo **path nối bằng dấu chấm** (`['address', 'city']` thành `address.city`) và trả về object `errors`. Thường chỉ lấy issue đầu tiên của mỗi trường.
4. React Hook Form lưu `errors` vào `formState`, re-render để ô tương ứng hiện thông báo. Khi submit mà có lỗi, nó cũng focus vào ô lỗi đầu tiên (mặc định).
5. Nếu không có issue, `handleSubmit` gọi `onSubmit` với **output đã parse** (đã trim, đã chuyển kiểu) theo mặc định của `zodResolver`. Vì thế các phiên bản React Hook Form gần đây cho khai báo kiểu thứ ba của `useForm` là kiểu sau khi transform; chi tiết typing phụ thuộc phiên bản thư viện.

Lỗi chỉ server biết (email đã tồn tại) đi đường khác: request trả `409` kèm `fieldErrors`, code của bạn gọi `setError` cho từng trường, và nó hiện ra **y hệt** lỗi client. Sơ đồ dưới đây cho thấy cả hai đường.
:::
:::en
Note the server uses `SignUpRequestSchema`, without `confirmPassword`: retyping the password is a form UX concern the server doesn't need. The frontend sends only the fields the API declares. If you still want the server to check `confirmPassword` (say, a public API with many clients), share `SignUpFormSchema` with the server. Both are valid, as long as the decision is explicit.

## 7. Frontend: the same schema for a React form, and how errors travel

With React Hook Form, `zodResolver` (from the `@hookform/resolvers` package) lets you use the Zod schema directly. Underneath, every time the form needs to validate (according to `mode`, e.g. on blur with `onBlur`, and always on submit):

1. React Hook Form collects the current values of every `register`ed input into one object.
2. The resolver calls `schema.safeParseAsync(values)` (the async variant, to support async refinements).
3. If there are issues, the resolver turns each into an error entry keyed by the **dot-joined path** (`['address', 'city']` becomes `address.city`) and returns an `errors` object. Usually only the first issue per field is kept.
4. React Hook Form stores `errors` in `formState` and re-renders so the matching input shows its message. On a failed submit it also focuses the first invalid input (by default).
5. With no issues, `handleSubmit` calls `onSubmit` with the **parsed output** (trimmed, converted), which is `zodResolver`'s default. That's why recent React Hook Form versions let you declare the post-transform type as `useForm`'s third type parameter; typing details depend on the library version.

Errors only the server knows (email taken) take a different route: the request returns `409` with `fieldErrors`, your code calls `setError` for each field, and they appear **exactly** like client errors. The diagram below shows both routes.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant F as "React Hook Form"
    participant Z as "zodResolver + schema"
    participant A as "API middleware"
    participant D as Database
    U->>F: blur email field
    F->>Z: safeParseAsync(values)
    Z-->>F: issues mapped to errors by path
    F-->>U: show message under input
    U->>F: submit
    F->>Z: safeParseAsync(values)
    Z-->>F: success, parsed output
    F->>A: POST /api/signup with request fields
    A->>A: safeParse with the same base schema
    A->>D: find user by email
    D-->>A: already exists
    A-->>F: 409 with fieldErrors.email
    F->>F: setError for email
    F-->>U: show server error under email input
```

```tsx
// apps/web/src/features/auth/SignUpForm.tsx
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  SignUpFormSchema, type SignUpFormInput, type SignUpFormOutput, type FieldErrors,
} from '@shop/shared'

export function SignUpForm() {
  const {
    register, handleSubmit, setError,
    formState: { errors, isSubmitting },
  } = useForm<SignUpFormInput, unknown, SignUpFormOutput>({
    resolver: zodResolver(SignUpFormSchema),
    mode: 'onBlur',
  })

  async function onSubmit({ confirmPassword, ...request }: SignUpFormOutput) {
    const res = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request), // only the fields the API declares
    })
    if (res.ok) return // navigate to the next step

    const body: { message?: string; fieldErrors?: FieldErrors } = await res.json().catch(() => ({}))
    if (body.fieldErrors) {
      // map server field errors back onto the form inputs
      for (const [field, messages] of Object.entries(body.fieldErrors)) {
        setError(field as keyof SignUpFormInput, { message: messages[0] })
      }
    } else {
      setError('root', { message: body.message ?? 'Something went wrong, please try again' })
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <label>
        Email
        <input type="email" autoComplete="email" {...register('email')} aria-invalid={!!errors.email} />
      </label>
      {errors.email && <p role="alert">{errors.email.message}</p>}

      <label>
        Password
        <input type="password" autoComplete="new-password" {...register('password')} />
      </label>
      {errors.password && <p role="alert">{errors.password.message}</p>}

      <label>
        Confirm password
        <input type="password" autoComplete="new-password" {...register('confirmPassword')} />
      </label>
      {errors.confirmPassword && <p role="alert">{errors.confirmPassword.message}</p>}

      {/* displayName and age inputs omitted for brevity */}
      {errors.root && <p role="alert">{errors.root.message}</p>}
      <button disabled={isSubmitting}>{isSubmitting ? 'Creating account…' : 'Sign up'}</button>
    </form>
  )
}
```

:::vi
Điểm mấu chốt để `setError` hoạt động: **tên key trong `fieldErrors` của server phải trùng tên trường trong form**. Đây là lý do định dạng lỗi là một phần của [hợp đồng API](#/fullstack/junior/api-contract), không phải chi tiết tùy ý của từng endpoint. Với trường lồng nhau, server có thể trả path nối bằng dấu chấm (`address.city`) để khớp cách React Hook Form đặt tên.

## 8. Cái gì chia sẻ được, cái gì không

| Loại quy tắc | Ví dụ | Frontend | Backend |
|---|---|---|---|
| Kiểu, bắt buộc, độ dài, định dạng | email hợp lệ, 2–50 ký tự | ✅ (chia sẻ) | ✅ (chia sẻ) |
| Quan hệ giữa các trường | mật khẩu nhập lại khớp | ✅ (chia sẻ) | ✅ nếu cần |
| Cần dữ liệu trong DB | email đã tồn tại, tồn kho đủ | ⚠️ chỉ gợi ý (gọi API kiểm tra) | ✅ bắt buộc |
| Phân quyền | người này được sửa đơn này không | ❌ | ✅ bắt buộc |
| Giá trị do server quyết định | giá tiền, `ownerId`, `role` | ❌ không nhận từ client | ✅ tự tính |
| Giới hạn hệ thống | rate limit, kích thước request | ❌ | ✅ |

Một số lưu ý khi chia sẻ:
- **Dẫn xuất, đừng viết lại.** Dùng `.pick`, `.omit`, `.extend` để tạo schema form, schema tạo mới, schema cập nhật (`.partial()` cho PATCH) từ một schema gốc. Lưu ý: gọi các hàm này trên schema **gốc chưa có `.refine`**, rồi mới gắn `.refine` vào schema dẫn xuất, như `UserBase` ở trên. Ở Zod v3, `.refine` trên object trả về `ZodEffects` nên không còn `.pick`/`.omit`; ở Zod v4 thì việc này bị chặn hoặc làm mất refinement.
- **Thông báo lỗi và đa ngôn ngữ**: nếu ứng dụng có nhiều ngôn ngữ, có thể để schema trả **mã lỗi** làm message, rồi UI dịch mã đó, thay vì viết cứng câu tiếng Anh trong schema. Server cũng trả mã, frontend dịch.
- **Kích thước bundle**: schema dùng chung đi vào bundle frontend. Đừng để package dùng chung import thư viện chỉ server cần (ORM, bcrypt), nếu không bundler sẽ kéo cả chúng vào trình duyệt hoặc build lỗi.
- **Phiên bản client cũ**: app mobile hay tab mở lâu chạy schema cũ. Khi siết quy tắc (min 10 thành 12), server là bên quyết định cuối; client cũ sẽ nhận lỗi `400` từ server, nên UI phải hiển thị được lỗi server cho mọi trường, không chỉ trường "chỉ server biết".
- **Validate cả response** (tùy chọn): ở frontend có thể `parse` dữ liệu API trả về ở các ranh giới quan trọng, để lỗi lệch hợp đồng lộ ra sớm với thông báo rõ thay vì `undefined` ở giữa UI.
- **Khác ngôn ngữ**: nếu backend không phải TypeScript, chia sẻ qua JSON Schema hoặc OpenAPI và sinh code ở mỗi phía; cùng ý tưởng một nguồn sự thật.
:::
:::en
The key to making `setError` work: **the keys in the server's `fieldErrors` must match the form's field names**. That's why the error format is part of the [API contract](#/fullstack/junior/api-contract), not an arbitrary per-endpoint detail. For nested fields, the server can return dot-joined paths (`address.city`) to match React Hook Form's naming.

## 8. What can be shared and what can't

| Rule type | Example | Frontend | Backend |
|---|---|---|---|
| Type, required, length, format | valid email, 2–50 chars | ✅ (shared) | ✅ (shared) |
| Cross-field | password confirmation matches | ✅ (shared) | ✅ if needed |
| Needs DB data | email taken, enough stock | ⚠️ hint only (call a check API) | ✅ mandatory |
| Authorization | may this user edit this order | ❌ | ✅ mandatory |
| Server-decided values | price, `ownerId`, `role` | ❌ never accepted from client | ✅ computed |
| System limits | rate limits, request size | ❌ | ✅ |

Notes on sharing:
- **Derive, don't rewrite.** Use `.pick`, `.omit`, `.extend` to build the form schema, the create schema and the update schema (`.partial()` for PATCH) from one base. Note: call them on the **base schema without `.refine`**, then attach `.refine` to the derived schema, like `UserBase` above. In Zod v3, `.refine` on an object returns a `ZodEffects`, which has no `.pick`/`.omit`; in Zod v4 it is rejected or drops the refinement.
- **Messages and i18n**: in a multilingual app, let schemas use **error codes** as messages and have the UI translate them, instead of hard-coding English sentences in the schema. The server returns codes too, and the frontend translates.
- **Bundle size**: shared schemas ship in the frontend bundle. Don't let the shared package import server-only libraries (ORM, bcrypt), or the bundler will drag them into the browser or fail the build.
- **Old client versions**: mobile apps and long-open tabs run old schemas. When you tighten a rule (min 10 to 12), the server has the final say; old clients will get a `400` from the server, so the UI must be able to show server errors for every field, not only the "server-only" ones.
- **Validate responses too** (optional): on the frontend you can `parse` API data at important boundaries, so contract drift surfaces early with a clear message instead of an `undefined` deep in the UI.
- **Different languages**: if the backend isn't TypeScript, share through JSON Schema or OpenAPI and generate code on each side; same single-source-of-truth idea.
:::

:::vi
## 9. Lỗi hay gặp

- Chỉ validate ở frontend, hoặc tắt validate ở backend "vì frontend đã làm rồi".
- Validate xong nhưng vẫn dùng `req.body` gốc, nên trường thừa (`role`, `isAdmin`) vẫn lọt vào database.
- Dùng `.passthrough()` hoặc schema lỏng cho request ghi dữ liệu, mở cửa cho mass assignment.
- Copy quy tắc sang hai nơi bằng tay, để rồi lệch nhau.
- Gắn `.refine` vào schema gốc rồi mới cố `.pick`/`.omit` từ nó.
- Dùng `z.coerce.number()` cho ô có thể để trống: chuỗi rỗng thành `0` và sinh lỗi khó hiểu.
- Server trả lỗi validate dạng chuỗi chung chung, frontend không biết gắn vào trường nào.
- Dựa vào kiểm tra trùng lặp ở tầng ứng dụng mà không có ràng buộc `UNIQUE` trong database.
- Hiện lỗi đỏ ngay khi người dùng vừa gõ ký tự đầu tiên; nên validate khi rời ô (`onBlur`) hoặc khi submit.
- Quên `coerce` cho query string và form data: mọi thứ đến từ URL đều là string.
:::
:::en
## 9. Common mistakes

- Validating only on the frontend, or disabling backend validation "because the frontend already does it".
- Validating but then using the raw `req.body`, so extra fields (`role`, `isAdmin`) still reach the database.
- Using `.passthrough()` or loose schemas for write requests, inviting mass assignment.
- Copying rules by hand into two places, then letting them drift.
- Attaching `.refine` to the base schema and then trying to `.pick`/`.omit` from it.
- Using `z.coerce.number()` for a field that may be empty: the empty string becomes `0` and produces a confusing error.
- The server returning a generic validation string, so the frontend can't attach it to a field.
- Relying on application-level duplicate checks without a database `UNIQUE` constraint.
- Showing red errors as soon as the user types the first character; validate on blur or on submit instead.
- Forgetting `coerce` for query strings and form data: everything from a URL is a string.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Đã validate ở frontend rồi, sao backend còn phải validate? / If the frontend validates, why must the backend validate too?</summary>

:::vi
Vì frontend chạy trên máy người dùng và có thể bị vượt qua hoàn toàn: sửa JavaScript, tắt validate, hoặc gọi thẳng API bằng `curl`. Validate ở frontend chỉ để UX tốt, báo lỗi nhanh. Backend là ranh giới tin cậy, bảo vệ tính toàn vẹn dữ liệu và bảo mật, nên bắt buộc validate mọi input. Ngoài ra có những quy tắc chỉ backend kiểm tra được như trùng email hay phân quyền, và client cũ có thể đang chạy quy tắc cũ.
:::
:::en
Because the frontend runs on the user's machine and can be bypassed entirely: edit the JavaScript, disable validation, or call the API directly with `curl`. Frontend validation exists for good UX and fast feedback. The backend is the trust boundary protecting data integrity and security, so it must validate every input. Some rules, like duplicate emails or permissions, can only be checked on the backend anyway, and old clients may still run old rules.
:::

</details>

<details>
<summary>Q2. Làm sao chia sẻ quy tắc validate giữa frontend và backend? / How do you share validation rules between frontend and backend?</summary>

:::vi
Tôi định nghĩa một schema gốc bằng Zod trong package dùng chung, không có refine, rồi dẫn xuất schema cho API và cho form bằng `.extend`, `.omit`. Backend dùng schema trong middleware để parse `req.body`, thay body bằng output đã làm sạch và trả lỗi theo từng trường. Frontend dùng cùng schema với React Hook Form qua `zodResolver`. Type TypeScript suy ra bằng `z.input` cho form và `z.output` cho phía sau parse. Khi quy tắc đổi, chỉ sửa một chỗ. Nếu frontend và backend khác ngôn ngữ thì chia sẻ qua JSON Schema hoặc OpenAPI.
:::
:::en
I define a base Zod schema in a shared package, without refinements, and derive the API and form schemas with `.extend` and `.omit`. The backend uses the schema in middleware to parse `req.body`, replaces the body with the cleaned output and returns per-field errors. The frontend uses the same schema with React Hook Form via `zodResolver`. Types are inferred with `z.input` for the form and `z.output` for post-parse code. When a rule changes, I edit one place. If frontend and backend use different languages, sharing goes through JSON Schema or OpenAPI.
:::

</details>

<details>
<summary>Q3. Server báo "email đã tồn tại", hiển thị lỗi đó dưới ô email thế nào? / The server says "email already taken". How do you show that under the email field?</summary>

:::vi
Thống nhất định dạng lỗi trong hợp đồng API, ví dụ `{ code, message, fieldErrors: { email: [...] } }` với status `409` hoặc `400`, và key trong `fieldErrors` trùng tên trường của form. Ở frontend, khi submit thất bại, tôi đọc `fieldErrors` và gọi `setError` của React Hook Form cho từng trường, nên lỗi hiện đúng dưới ô email như lỗi phía client. Lỗi không gắn với trường nào thì đặt vào `root` và hiện ở đầu form. Có thể thêm kiểm tra email khi rời ô bằng API riêng để báo sớm, nhưng server vẫn kiểm tra lại khi submit, và ràng buộc `UNIQUE` bắt trường hợp hai request đến cùng lúc.
:::
:::en
Agree on an error format in the API contract, e.g. `{ code, message, fieldErrors: { email: [...] } }` with status `409` or `400`, with `fieldErrors` keys matching the form's field names. On the frontend, when submit fails, I read `fieldErrors` and call React Hook Form's `setError` for each field, so the error appears under the email input just like client-side errors. Errors not tied to a field go to `root` and show at the top of the form. You can add an on-blur email check via a dedicated API for earlier feedback, but the server still re-checks on submit, and a `UNIQUE` constraint catches two simultaneous requests.
:::

</details>

<details>
<summary>Q4. TypeScript đã có type rồi, sao còn cần Zod? / TypeScript already has types, why do you need Zod?</summary>

:::vi
Type của TypeScript bị xóa khi compile, nên lúc chạy không có gì kiểm tra dữ liệu đến từ mạng, form hay file. Khai báo `req.body` là `SignUpRequest` chỉ là lời hứa với compiler. Zod kiểm tra lúc chạy, và mỗi schema mang type output ẩn mà `z.infer` đọc ra, nên một object là nguồn sự thật cho cả hai. Nói ngắn gọn: TypeScript bảo vệ code khỏi lỗi của lập trình viên, Zod bảo vệ code khỏi dữ liệu bên ngoài.
:::
:::en
TypeScript types are erased at compile time, so nothing checks data from the network, forms or files at runtime. Declaring `req.body` as `SignUpRequest` is just a promise to the compiler. Zod checks at runtime, and each schema carries a hidden output type that `z.infer` reads, so one object is the source of truth for both. In short: TypeScript protects code from developer mistakes, Zod protects it from outside data.
:::

</details>

<details>
<summary>Q5. Validate xong vẫn bị người dùng tự nâng quyền admin. Lỗi ở đâu? / Validation passes, yet a user grants themselves admin. Where's the bug?</summary>

:::vi
Nhiều khả năng server validate nhưng vẫn ghi `req.body` gốc vào database, hoặc schema dùng chế độ giữ trường thừa (`passthrough`, `looseObject`), nên `role: "admin"` lọt qua. Đây là lỗi mass assignment. `z.object` mặc định strip key không khai báo, nhưng chỉ có tác dụng nếu bạn dùng output. Cách sửa: chỉ dùng dữ liệu đã parse, schema chỉ khai báo các trường người dùng được phép sửa, các trường như `role`, `ownerId` luôn do server đặt, và thêm test gửi trường thừa để chắc chắn nó bị loại bỏ.
:::
:::en
Most likely the server validates but still writes the raw `req.body` to the database, or the schema keeps extra keys (`passthrough`, `looseObject`), so `role: "admin"` slips through. That's mass assignment. `z.object` strips undeclared keys by default, but that only helps if you use the output. The fix: use only parsed data, declare only the fields users may edit, always have the server set fields like `role` and `ownerId`, and add a test that sends extra fields to make sure they're stripped.
:::

</details>

<details>
<summary>Q6. Ô tuổi để trống nhưng form báo "phải từ 13 tuổi". Vì sao? / The age field is empty but the form says "must be at least 13". Why?</summary>

:::vi
Ô input HTML luôn cho giá trị chuỗi, ô trống là `''`. Schema dùng `z.coerce.number()`, mà coerce gọi `Number('')` ra `0` trước khi kiểm tra, nên `.optional()` không có tác dụng (giá trị là `''` chứ không phải `undefined`), và `0` không qua `min(13)`. Cách sửa: tiền xử lý chuỗi rỗng thành `undefined` bằng `z.preprocess`, hoặc để thư viện form trả số và `undefined` khi trống (`valueAsNumber` cho ra `NaN` với ô trống, nên vẫn cần xử lý). Bài học: coerce là chuyển kiểu mù, phải biết chính xác giá trị thô trông như thế nào.
:::
:::en
HTML inputs always yield strings; an empty field is `''`. The schema uses `z.coerce.number()`, which calls `Number('')` and gets `0` before checking, so `.optional()` doesn't help (the value is `''`, not `undefined`), and `0` fails `min(13)`. The fix: preprocess empty strings to `undefined` with `z.preprocess`, or have the form library produce numbers and `undefined` when empty (`valueAsNumber` yields `NaN` for an empty field, so that still needs handling). The lesson: coercion is blind conversion, so know exactly what the raw value looks like.
:::

</details>

:::vi
## 11. Tóm tắt

- Frontend validate vì UX, backend validate vì đúng đắn và bảo mật; backend là bắt buộc, database constraint là lớp cuối.
- Schema là cây mô tả bất biến; `parse` duyệt cây, mang theo path, gom mọi issue, strip key lạ và trả về object mới.
- Coerce và transform đổi giá trị trước khi kiểm tra: input type khác output type, form dùng `z.input`, server dùng `z.output`.
- Dùng một schema gốc không refine, dẫn xuất các biến thể bằng `.pick`/`.omit`/`.extend`, rồi mới gắn refine.
- Backend chỉ dùng dữ liệu đã parse; quy tắc cần database, phân quyền, giá trị do server quyết định thì chỉ backend làm.
- Thống nhất định dạng lỗi theo trường (key trùng tên trường form) để `setError` gắn lỗi server vào đúng ô.
:::
:::en
## 11. Summary

- The frontend validates for UX, the backend for correctness and security; the backend is mandatory and database constraints are the last layer.
- A schema is an immutable descriptor tree; `parse` walks it carrying a path, collects every issue, strips unknown keys and returns a new object.
- Coercion and transforms change values before checking: the input type differs from the output type, so forms use `z.input` and servers use `z.output`.
- Keep one base schema without refinements, derive variants with `.pick`/`.omit`/`.extend`, then attach refinements.
- The backend uses only parsed data; rules needing the database, authorization and server-decided values are backend-only.
- Agree on a per-field error format (keys matching form field names) so `setError` puts server errors on the right input.
:::
