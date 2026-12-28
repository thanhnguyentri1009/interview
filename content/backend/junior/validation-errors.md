---
title_vi: Validate dữ liệu và xử lý lỗi
title_en: Input validation and error handling
summary_vi: Mọi dữ liệu từ bên ngoài đều không đáng tin, và mọi hệ thống đều sẽ gặp lỗi. Bài này giải thích ba tầng kiểm tra dữ liệu và vì sao cần cả ba, thư viện schema thực sự làm gì khi parse, phân loại lỗi, cơ chế Express chuyển lỗi qua chuỗi middleware (và vì sao Express 4 bỏ sót lỗi async), xây error handler tập trung, map lỗi ra status code và format response nhất quán.
summary_en: All external input is untrusted, and every system eventually fails. This article explains the three layers of data checks and why you need all of them, what a schema library actually does when parsing, error classification, how Express passes errors along the middleware chain (and why Express 4 misses async errors), building a centralized error handler, mapping errors to status codes, and consistent error responses.
tags: validation, error-handling, zod, express, api, backend, interview
---

:::vi
## 1. Vấn đề: tin dữ liệu đầu vào và xử lý lỗi tùy hứng

Hai thói quen gây ra rất nhiều bug và lỗ hổng ở backend:

**Tin dữ liệu từ client.** Frontend có validate form đi nữa thì ai cũng có thể gọi API trực tiếp bằng curl hay Postman, gửi bất cứ thứ gì: `quantity: -5`, `email: 123`, `price: "abc"`, chuỗi dài 10 MB, hay thêm trường `"role": "admin"`. Không validate ở backend dẫn tới dữ liệu rác trong database, crash vì `undefined`, lỗi nghiệp vụ (đặt -5 sản phẩm để được hoàn tiền), và lỗ hổng bảo mật (injection, mass assignment).

**Xử lý lỗi tùy hứng.** Mỗi route tự `try/catch` theo một kiểu: chỗ trả `500`, chỗ trả `200` kèm `{"error": ...}`, chỗ in stack trace ra cho client, chỗ nuốt lỗi im lặng. Kết quả là frontend không biết xử lý thế nào, monitoring không thấy lỗi, và kẻ tấn công đọc được chi tiết hệ thống từ stack trace.

Nguyên tắc nền tảng: **validate ở biên** (ngay khi dữ liệu vượt qua **ranh giới tin cậy**, tức là đi từ thế giới bên ngoài vào code của bạn), và **xử lý lỗi ở một chỗ tập trung** với format thống nhất. Hai việc này liên quan chặt với nhau: validate thất bại cũng chỉ là một loại lỗi, và nó nên đi qua cùng một đường ống với mọi lỗi khác.
:::
:::en
## 1. The problem: trusting input and ad-hoc error handling

Two habits cause a great many backend bugs and vulnerabilities:

**Trusting client data.** Even if the frontend validates its forms, anyone can call the API directly with curl or Postman and send anything: `quantity: -5`, `email: 123`, `price: "abc"`, a 10 MB string, or an extra `"role": "admin"` field. Without backend validation you get garbage in the database, crashes on `undefined`, business bugs (ordering -5 items to get a refund), and security holes (injection, mass assignment).

**Ad-hoc error handling.** Each route does its own `try/catch`: one returns `500`, another `200` with `{"error": ...}`, another prints the stack trace to the client, another silently swallows the error. The frontend doesn't know how to react, monitoring doesn't see the errors, and attackers learn system details from stack traces.

The foundational rules: **validate at the edge** (the moment data crosses the **trust boundary**, going from the outside world into your code), and **handle errors in one central place** with a consistent format. The two are closely linked: a failed validation is just another kind of error and should flow through the same pipeline as every other error.
:::

:::vi
## 2. Validate cái gì, ở đâu: ba tầng kiểm tra

Có thể phân thành ba tầng kiểm tra, mỗi tầng bắt một loại sai khác nhau và không tầng nào thay được tầng khác:

1. **Cú pháp và kiểu dữ liệu (syntactic)**: đúng kiểu không, có trường bắt buộc không, độ dài, định dạng email, UUID, ngày tháng, số nằm trong khoảng. Chỉ cần nhìn chính request, không cần biết gì về trạng thái hệ thống. Làm ở **biên**, ngay khi request vào (middleware hoặc đầu controller), bằng **schema**. Thất bại thì `400 Bad Request`.
2. **Ngữ nghĩa và nghiệp vụ (semantic / business rules)**: sản phẩm còn hàng không, email đã tồn tại chưa, đơn hàng có ở trạng thái cho phép hủy không. Cần đọc database, nên làm trong **service**. Thất bại thì `409 Conflict`, `422 Unprocessable Content`, hoặc `404`.
3. **Ràng buộc database**: `NOT NULL`, `UNIQUE`, `CHECK`, foreign key. Đây là **lưới an toàn cuối cùng**, và là tầng duy nhất đúng kể cả khi có nhiều request chạy đồng thời. Tầng 2 kiểm tra rồi mới ghi; giữa lúc kiểm tra và lúc ghi, một request khác có thể đã thay đổi dữ liệu (mục 7 minh họa). Database kiểm tra ràng buộc **ngay tại lúc ghi**, bên trong cơ chế khóa của nó, nên không có khe hở đó. Nó cũng bảo vệ dữ liệu khỏi script chạy tay hay service khác ghi thẳng vào bảng.

Vì sao làm theo thứ tự này? Tầng 1 rẻ nhất (không I/O) và loại phần lớn request rác trước khi chúng tốn một truy vấn database. Tầng 2 cho thông báo lỗi thân thiện trong trường hợp thường gặp. Tầng 3 bảo đảm tính đúng trong trường hợp hiếm. Sơ đồ dưới vẽ lại đường đi của một request qua ba tầng.
:::
:::en
## 2. What to validate and where: three layers of checks

There are three layers of checks; each catches a different kind of problem and none replaces the others:

1. **Syntax and types (syntactic)**: correct types, required fields present, lengths, email/UUID/date formats, numbers within range. This only needs the request itself, nothing about system state. Do it at the **edge**, as soon as the request arrives (middleware or the top of the controller), with a **schema**. Failure means `400 Bad Request`.
2. **Semantics and business rules**: is the product in stock, is the email taken, is the order in a cancellable state. This needs the database, so it lives in the **service**. Failure means `409 Conflict`, `422 Unprocessable Content`, or `404`.
3. **Database constraints**: `NOT NULL`, `UNIQUE`, `CHECK`, foreign keys. The **final safety net**, and the only layer that's correct even with concurrent requests. Layer 2 checks and then writes; between the check and the write, another request may have changed the data (section 7 illustrates this). The database checks constraints **at the moment of writing**, inside its locking machinery, so there's no such gap. It also protects data from manual scripts or other services writing straight to the table.

Why this order? Layer 1 is cheapest (no I/O) and rejects most junk before it costs a database query. Layer 2 gives friendly messages in the common case. Layer 3 guarantees correctness in the rare case. The diagram below traces a request through the three layers.
:::

```mermaid
flowchart TD
    R["Untrusted request: body, params, query, headers"] --> L1{"Layer 1: schema parse at the edge"}
    L1 -- "fails" --> E400["400 VALIDATION_FAILED with field details"]
    L1 -- "ok: typed, coerced, unknown keys stripped" --> L2{"Layer 2: business rules in service"}
    L2 -- "not found" --> E404["404 NOT_FOUND"]
    L2 -- "state conflict or rule broken" --> E409["409 or 422 with domain code"]
    L2 -- "ok" --> L3{"Layer 3: DB constraints at write time"}
    L3 -- "unique or FK violation" --> E409b["409 ALREADY_EXISTS"]
    L3 -- "ok" --> OK["201 or 200"]
```

:::vi
Các nguyên tắc khi validate:

- **Whitelist, không blacklist**: khai báo rõ những gì được chấp nhận, loại bỏ mọi trường không khai báo. Blacklist luôn thiếu: hôm nay bạn chặn `role`, ngày mai có người thêm cột `isVerified` vào bảng và quên cập nhật danh sách chặn.
- **Parse, don't validate**: sau khi validate, dùng dữ liệu **đã được parse** (đúng kiểu, đã chuyển đổi, đã loại trường thừa), không dùng lại `req.body` gốc. Một hàm validate chỉ trả `true/false` để code phía sau vẫn cầm object gốc chưa sạch; một hàm parse trả về object mới mà kiểu dữ liệu của nó chứng minh đã được kiểm tra.
- **Giới hạn kích thước**: độ dài chuỗi, số phần tử mảng, kích thước body (`express.json({ limit: '100kb' })`), giới hạn `limit` khi phân trang. Không có giới hạn, một request 50MB có thể làm process tốn RAM và CPU để parse JSON, chặn event loop.
- **Validate cả `params`, `query`, header** chứ không chỉ body. `req.query.page` luôn là chuỗi (hoặc mảng nếu client gửi `?page=1&page=2`!), không phải số.
- Validate ở frontend là để **trải nghiệm người dùng**; validate ở backend là để **đúng và an toàn**. Có thể chia sẻ cùng một schema cho cả hai phía, xem bài [Validate hai phía và chia sẻ schema](#/fullstack/junior/shared-validation).
:::
:::en
Principles for validation:

- **Allow-list, not block-list**: declare exactly what's accepted and drop every undeclared field. Block-lists always fall behind: today you block `role`, tomorrow someone adds an `isVerified` column and forgets to update the list.
- **Parse, don't validate**: after validating, use the **parsed** data (correct types, coerced, extra fields removed), not the original `req.body`. A validator that only returns `true/false` leaves later code holding the unclean original; a parser returns a new object whose type proves it was checked.
- **Limit sizes**: string lengths, array lengths, body size (`express.json({ limit: '100kb' })`), the pagination `limit`. Without limits, a 50MB request can make the process burn RAM and CPU parsing JSON, blocking the event loop.
- **Validate `params`, `query` and headers too**, not just the body. `req.query.page` is always a string (or an array if the client sends `?page=1&page=2`!), never a number.
- Frontend validation is for **user experience**; backend validation is for **correctness and safety**. You can share one schema between both sides; see [Validating on both sides and sharing schemas](#/fullstack/junior/shared-validation).
:::

:::vi
## 3. Thư viện schema thực sự làm gì

Thư viện schema phổ biến trong Node.js/TypeScript: **Zod**, Joi, Yup, Valibot, class-validator (hay dùng với NestJS). Java có Bean Validation (`@NotNull`, `@Email`, `@Valid`), Python có Pydantic (FastAPI dùng sẵn). Zod có ưu điểm là suy ra luôn **type TypeScript** từ schema, nên không phải khai báo hai lần.

Một schema là một **cây mô tả**: object chứa các field, mỗi field là một schema con (string, number, object lồng, mảng). Khi gọi `schema.safeParse(input)`, thư viện:

1. **Đi qua cây** từ gốc. Ở mỗi nút, kiểm tra kiểu của giá trị tương ứng trong input (`typeof`, `Array.isArray`…).
2. **Chạy các kiểm tra của nút** theo thứ tự khai báo: `.int()`, `.min(1)`, `.max(100)`, `.regex(...)`.
3. **Biến đổi** nếu được yêu cầu: `.trim()` cắt khoảng trắng, `z.coerce.number()` chuyển chuỗi `"20"` thành số `20`, `.default(1)` điền giá trị khi thiếu.
4. **Ghi lại lỗi kèm đường dẫn** (`shippingAddress.phone`) thay vì dừng ở lỗi đầu tiên, để client nhận được *mọi* trường sai trong một lần.
5. **Dựng một object mới** chỉ gồm các field đã khai báo. Với `z.object`, key lạ bị bỏ đi theo mặc định (dùng `.strict()` nếu muốn báo lỗi khi có key lạ).
6. Trả về `{ success: true, data }` hoặc `{ success: false, error }`.

Theo dõi một body cụ thể đi qua schema ở dưới:

| Input | Bước / Step | Kết quả / Outcome |
|---|---|---|
| `"productId": 5` | number, int, positive | ✅ `5` |
| `"quantity": "3"` | number: nhận chuỗi / got a string | ❌ issue `quantity: Expected number` |
| `"note": "  giao giờ hành chính  "` | string, trim, max 500 | ✅ `"giao giờ hành chính"` |
| `"shippingAddress.phone": "abc"` | regex | ❌ issue `shippingAddress.phone: Invalid` |
| `"role": "admin"` | key không khai báo / undeclared key | bị bỏ / stripped |
| Tổng / Total | 2 issue | `success: false`, `400` liệt kê cả hai / listing both |

Lưu ý: `quantity: "3"` trong body JSON bị từ chối vì JSON phân biệt số và chuỗi; client gửi sai kiểu là lỗi của client. Ngược lại, với `query` và `params`, mọi thứ *luôn* là chuỗi, nên mới cần `z.coerce`.
:::
:::en
## 3. What a schema library actually does

Popular schema libraries in Node.js/TypeScript: **Zod**, Joi, Yup, Valibot, class-validator (common with NestJS). Java has Bean Validation (`@NotNull`, `@Email`, `@Valid`), Python has Pydantic (built into FastAPI). Zod's advantage is inferring the **TypeScript type** from the schema, so you don't declare things twice.

A schema is a **description tree**: an object has fields, each field is a child schema (string, number, nested object, array). When you call `schema.safeParse(input)`, the library:

1. **Walks the tree** from the root. At each node it checks the type of the corresponding input value (`typeof`, `Array.isArray`…).
2. **Runs the node's checks** in declaration order: `.int()`, `.min(1)`, `.max(100)`, `.regex(...)`.
3. **Transforms** where asked: `.trim()` strips whitespace, `z.coerce.number()` turns the string `"20"` into the number `20`, `.default(1)` fills in missing values.
4. **Records errors with paths** (`shippingAddress.phone`) instead of stopping at the first, so the client gets *every* invalid field at once.
5. **Builds a new object** with only the declared fields. With `z.object`, unknown keys are dropped by default (use `.strict()` to reject them instead).
6. Returns `{ success: true, data }` or `{ success: false, error }`.

Follow a concrete body through the schema below:

| Input | Bước / Step | Kết quả / Outcome |
|---|---|---|
| `"productId": 5` | number, int, positive | ✅ `5` |
| `"quantity": "3"` | number: nhận chuỗi / got a string | ❌ issue `quantity: Expected number` |
| `"note": "  giao giờ hành chính  "` | string, trim, max 500 | ✅ `"giao giờ hành chính"` |
| `"shippingAddress.phone": "abc"` | regex | ❌ issue `shippingAddress.phone: Invalid` |
| `"role": "admin"` | key không khai báo / undeclared key | bị bỏ / stripped |
| Tổng / Total | 2 issue | `success: false`, `400` liệt kê cả hai / listing both |

Note: `quantity: "3"` in a JSON body is rejected because JSON distinguishes numbers from strings; sending the wrong type is the client's mistake. With `query` and `params`, by contrast, everything is *always* a string, which is why `z.coerce` exists.
:::

```ts
import { z } from 'zod'

export const createOrderSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(100),
  note: z.string().trim().max(500).optional(),
  shippingAddress: z.object({
    line1: z.string().min(1).max(200),
    city: z.string().min(1).max(100),
    phone: z.string().regex(/^\+?[0-9]{9,15}$/),
  }),
}) // z.object strips unknown keys by default -> "role": "admin" is silently dropped

export type CreateOrderInput = z.infer<typeof createOrderSchema> // the TS type, for free

// Query strings are always strings: coerce them
export const listOrdersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'paid', 'cancelled']).optional(),
})

// Reusable middleware: validate, then replace with the parsed value
export const validateBody = (schema: z.ZodTypeAny) =>
  (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      return next(new ValidationError(
        result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      ))
    }
    req.body = result.data // parsed, typed, unknown fields removed
    next()
  }

router.post('/orders', requireAuth, validateBody(createOrderSchema), createOrder)
```

:::vi
## 4. Phân loại lỗi

Không phải lỗi nào cũng giống nhau. Phân biệt rõ giúp quyết định cách xử lý:

**Lỗi vận hành (operational errors)**: những tình huống **dự đoán được** trong một hệ thống bình thường: input sai, không tìm thấy, không có quyền, xung đột dữ liệu, dịch vụ bên ngoài timeout, mất kết nối database tạm thời. Cách xử lý: trả status code phù hợp với thông báo rõ ràng, có thể retry với lỗi tạm thời.

**Lỗi lập trình (programmer errors / bugs)**: `Cannot read properties of undefined`, gọi sai hàm, quên `await`, logic sai. Đây là **bug**, không thể "xử lý" ở runtime một cách có ý nghĩa. Cách xử lý: trả `500` với thông báo chung chung, **log đầy đủ** (stack trace, request ID) để sửa code. Với lỗi nghiêm trọng làm trạng thái process không còn đáng tin (như `uncaughtException` trong Node.js, khi một hàm đã dừng giữa chừng và có thể để lại kết nối mở, lock chưa nhả, biến dở dang), cách an toàn là log rồi **thoát process** và để process manager (Docker, Kubernetes, PM2) khởi động lại một process sạch.

Cách làm phổ biến: định nghĩa một lớp **`AppError`** cơ sở mang `statusCode`, `code` (mã máy đọc được) và cờ `isOperational`, rồi các lớp con như `ValidationError`, `NotFoundError`, `ConflictError`, `ForbiddenError`. Service **ném** các lỗi này; error handler tập trung **chuyển** chúng thành HTTP response. Nhờ vậy service không phải biết gì về HTTP: cùng một hàm `cancelOrder` có thể được gọi từ REST controller, từ một background job hay một CLI, mỗi nơi tự quyết định hiển thị lỗi thế nào. Xem thêm [Kiến trúc phân lớp](#/backend/junior/layered-architecture).
:::
:::en
## 4. Classifying errors

Not all errors are alike. Distinguishing them decides how to handle them:

**Operational errors**: **foreseeable** situations in a healthy system: bad input, not found, forbidden, data conflicts, an external service timing out, a temporarily lost database connection. Handle them by returning an appropriate status with a clear message, possibly retrying transient ones.

**Programmer errors (bugs)**: `Cannot read properties of undefined`, calling the wrong function, a missing `await`, wrong logic. These are **bugs** and can't be meaningfully "handled" at runtime. Return a generic `500` and **log everything** (stack trace, request ID) so the code gets fixed. For severe errors that leave the process state untrustworthy (like Node.js's `uncaughtException`, when a function stopped halfway and may have left a connection open, a lock held, a variable half-updated), the safe move is to log and **exit**, letting the process manager (Docker, Kubernetes, PM2) start a clean process.

A common approach: define a base **`AppError`** class carrying `statusCode`, `code` (machine-readable) and an `isOperational` flag, with subclasses like `ValidationError`, `NotFoundError`, `ConflictError`, `ForbiddenError`. Services **throw** these; a central error handler **translates** them into HTTP responses. The service then knows nothing about HTTP: the same `cancelOrder` can be called from a REST controller, a background job or a CLI, each deciding how to present the error. See also [Layered architecture](#/backend/junior/layered-architecture).
:::

| Tình huống / Situation | Lớp lỗi / Error class | Status | `code` |
|---|---|---|---|
| Body sai schema / Body fails the schema | `ValidationError` | `400` | `VALIDATION_FAILED` |
| Chưa đăng nhập, token sai / Not logged in, bad token | `UnauthorizedError` | `401` | `UNAUTHENTICATED` |
| Không có quyền / Not allowed | `ForbiddenError` | `403` | `FORBIDDEN` |
| Không tìm thấy / Not found | `NotFoundError` | `404` | `NOT_FOUND` |
| Email đã tồn tại, trạng thái không hợp lệ / Email taken, invalid state | `ConflictError` | `409` | `EMAIL_TAKEN`, `ORDER_NOT_CANCELLABLE` |
| Vi phạm quy tắc nghiệp vụ / Business rule violated | `BusinessRuleError` | `422` | `INSUFFICIENT_STOCK` |
| Vượt rate limit / Rate limited | `RateLimitError` | `429` | `RATE_LIMITED` |
| Dịch vụ ngoài lỗi / Upstream failure | `UpstreamError` | `502` / `503` | `PAYMENT_PROVIDER_UNAVAILABLE` |
| Bug, lỗi không lường trước / Bug, unexpected | (bất kỳ / any) | `500` | `INTERNAL_ERROR` |

:::vi
## 5. Express chuyển lỗi qua chuỗi middleware thế nào

Để viết error handler đúng, cần hiểu Express xử lý một request ra sao. Ứng dụng Express là một **danh sách các layer** (middleware và route) theo thứ tự bạn đăng ký. Với mỗi request:

1. Express duyệt danh sách từ đầu, chạy từng layer có path khớp. Mỗi layer quyết định gửi response, hoặc gọi `next()` để chuyển sang layer kế tiếp.
2. Khi một layer gọi **`next(err)`** với một đối số, Express chuyển sang **chế độ lỗi**: nó **bỏ qua** mọi layer bình thường và chỉ dừng ở layer nào là **error middleware**.
3. Express nhận diện error middleware bằng **số tham số** của hàm: hàm có đúng **bốn tham số** `(err, req, res, next)` là error middleware. Đây là lý do phải khai báo đủ bốn tham số, kể cả khi không dùng `next`.
4. Nếu handler **ném lỗi đồng bộ** (`throw` trong hàm thường), Express bắt được bằng `try/catch` quanh lời gọi handler, rồi tự gọi `next(err)`.
5. Nếu không có error middleware nào, Express dùng handler mặc định: trả `500` và, ngoài production, in cả stack trace.

**Vấn đề với async ở Express 4**: một hàm `async` không ném lỗi theo kiểu đồng bộ. Khi `await` bên trong bị reject, hàm async **trả về một Promise bị reject**. `try/catch` của Express ở bước 4 chỉ bắt được lỗi ném ra *trong lúc gọi* hàm; lúc đó hàm đã trả về Promise một cách bình thường. Express 4 bỏ qua giá trị trả về của handler, nên không ai gắn `.catch` vào Promise đó. Hậu quả: lỗi không tới error handler, Node phát sự kiện `unhandledRejection`. Hậu quả tiếp theo phụ thuộc vào cấu hình: từ Node 15, chế độ mặc định `--unhandled-rejections=throw` biến nó thành lỗi chưa bắt và **làm sập cả process**, trừ khi app đã đăng ký handler `process.on("unhandledRejection")`. Nếu có handler đó (hoặc chạy Node cũ hơn), process sống nhưng client không nhận được response nên request **treo đến khi timeout**. **Express 5** sửa việc này: nếu handler trả về Promise bị reject, Express tự gọi `next(err)`. Với Express 4, phải bọc handler (`asyncHandler` bên dưới) hoặc dùng thư viện như `express-async-errors`. Sơ đồ dưới so sánh hai trường hợp.
:::
:::en
## 5. How Express passes errors along the middleware chain

To write a correct error handler, you need to know how Express processes a request. An Express app is a **list of layers** (middleware and routes) in registration order. For each request:

1. Express walks the list from the top, running each layer whose path matches. Each layer either sends a response or calls `next()` to move on.
2. When a layer calls **`next(err)`** with an argument, Express switches to **error mode**: it **skips** every normal layer and stops only at an **error middleware**.
3. Express recognizes error middleware by the function's **parameter count**: a function with exactly **four parameters** `(err, req, res, next)` is error middleware. That's why you must declare all four, even if `next` is unused.
4. If a handler **throws synchronously** (`throw` in a regular function), Express catches it with a `try/catch` around the handler call and calls `next(err)` itself.
5. With no error middleware at all, Express uses its default handler: `500`, plus the stack trace outside production.

**The async problem in Express 4**: an `async` function doesn't throw synchronously. When an `await` inside it rejects, the async function **returns a rejected Promise**. Express's `try/catch` from step 4 only catches errors thrown *during the call*; by then the function has returned a Promise normally. Express 4 ignores handlers' return values, so nobody attaches a `.catch` to that Promise. The result: the error never reaches the error handler, Node emits an `unhandledRejection` event. What happens next depends on setup: since Node 15 the default `--unhandled-rejections=throw` mode turns it into an uncaught error that **crashes the whole process**, unless the app registered a `process.on("unhandledRejection")` handler. With such a handler (or on older Node), the process survives but the client gets no response, so the request **hangs until timeout**. **Express 5** fixes this: if a handler returns a rejected Promise, Express calls `next(err)` itself. With Express 4, wrap handlers (`asyncHandler` below) or use a library like `express-async-errors`. The diagram below compares the two cases.
:::

```mermaid
sequenceDiagram
    participant C as "Client"
    participant E as "Express router"
    participant H as "async route handler"
    participant EH as "errorHandler (4 args)"
    C->>E: GET /users/42
    E->>H: call handler
    H-->>E: returns a Promise
    Note over H: await db call rejects later
    alt Express 4 without wrapper
        Note over E: return value ignored, nobody catches
        Note over C: no response, request hangs until timeout
    else Express 5 or asyncHandler wrapper
        E->>EH: next(err)
        EH-->>C: 500 INTERNAL_ERROR with requestId
    end
```

:::vi
## 6. Error handler tập trung trong Express

Với cơ chế ở mục 5, thiết kế trở nên rõ ràng: mọi lỗi (validate, nghiệp vụ, database, bug) đều được đẩy về `next(err)`, và **một** error middleware bốn tham số, đăng ký **sau** mọi route, quyết định response. Error handler làm ba việc theo thứ tự: dịch lỗi cấp thấp đã biết (ví dụ lỗi unique violation của PostgreSQL, mã `23505`) thành `AppError`; nếu là lỗi vận hành thì trả status và body theo format chung; nếu không thì coi là bug, log đầy đủ và trả `500` chung chung.
:::
:::en
## 6. A centralized error handler in Express

Given section 5's mechanism, the design is clear: every error (validation, business, database, bug) is pushed to `next(err)`, and **one** four-parameter error middleware, registered **after** all routes, decides the response. The handler does three things in order: translate known low-level errors (e.g. PostgreSQL's unique violation, code `23505`) into `AppError`s; for operational errors, return the status and body in the shared format; otherwise treat it as a bug, log everything and return a generic `500`.
:::

```ts
// shared/errors.ts
export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown,
    public isOperational = true,
  ) {
    super(message)
    this.name = new.target.name
  }
}
export class ValidationError extends AppError {
  constructor(details: { field: string; message: string }[]) {
    super(400, 'VALIDATION_FAILED', 'Request is invalid', details)
  }
}
export class NotFoundError extends AppError {
  constructor(resource: string) { super(404, 'NOT_FOUND', `${resource} not found`) }
}
export class ConflictError extends AppError {
  constructor(code: string, message: string) { super(409, code, message) }
}

// Express 4 only: forward async rejections to next()
export const asyncHandler = (fn: RequestHandler): RequestHandler =>
  (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
```

```ts
// shared/middleware/error-handler.ts — registered LAST: app.use(errorHandler)
const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505' // PostgreSQL

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return _next(err) // response already started: let Express close it

  // Translate known low-level errors into AppErrors
  if (isUniqueViolation(err)) err = new ConflictError('ALREADY_EXISTS', 'Resource already exists')
  if (err instanceof SyntaxError && 'body' in err) err = new AppError(400, 'INVALID_JSON', 'Malformed JSON body')

  if (err instanceof AppError && err.isOperational) {
    req.log.warn({ err, code: err.code }, 'handled error')
    return res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, details: err.details, requestId: req.id },
    })
  }

  // Unknown error = bug: log everything, reveal nothing
  req.log.error({ err }, 'unhandled error')
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId: req.id },
  })
}

// 404 for unknown routes, registered after all routers but before errorHandler
app.use((req, res, next) => next(new NotFoundError('Route')))
app.use(errorHandler)

// Last-resort process handlers: log, then exit and let the orchestrator restart
process.on('unhandledRejection', (reason) => { logger.fatal({ reason }, 'unhandledRejection'); process.exit(1) })
process.on('uncaughtException', (err) => { logger.fatal({ err }, 'uncaughtException'); process.exit(1) })
```

```ts
// The service throws domain errors and stays HTTP-agnostic
export async function cancelOrder(userId: number, orderId: number) {
  const order = await orderRepo.findById(orderId)
  if (!order || order.userId !== userId) throw new NotFoundError('Order') // don't reveal others' orders
  if (order.status === 'shipped') throw new ConflictError('ORDER_NOT_CANCELLABLE', 'Shipped orders cannot be cancelled')
  return orderRepo.update(orderId, { status: 'cancelled' })
}
```

:::vi
## 7. Race condition: vì sao tầng 3 không thể thiếu

Kịch bản: hai request đăng ký cùng email `an@mail.com` đến gần như cùng lúc (người dùng bấm nút hai lần, hoặc client retry). Service làm "kiểm tra rồi ghi" (check-then-act): `SELECT` xem email có chưa, chưa có thì `INSERT`. Với Node.js, hai request xen kẽ nhau tại mỗi `await`, nên thứ tự thực tế có thể như sơ đồ dưới.
:::
:::en
## 7. Race conditions: why layer 3 is indispensable

Scenario: two sign-up requests for `an@mail.com` arrive almost simultaneously (a double-click, or a client retry). The service does "check, then act": `SELECT` to see if the email exists, and `INSERT` if not. In Node.js the two requests interleave at every `await`, so the actual order can be as in the diagram below.
:::

```mermaid
sequenceDiagram
    participant A as "Request A"
    participant B as "Request B"
    participant DB as "Database"
    A->>DB: SELECT user by email an@mail.com
    DB-->>A: no rows
    B->>DB: SELECT user by email an@mail.com
    DB-->>B: no rows
    A->>DB: INSERT an@mail.com
    DB-->>A: ok
    B->>DB: INSERT an@mail.com
    alt no UNIQUE constraint
        DB-->>B: ok, duplicate account created
    else UNIQUE constraint on email
        DB-->>B: error 23505 unique violation
        Note over B: error handler maps it to 409 ALREADY_EXISTS
    end
```

:::vi
Cả hai request đều vượt qua tầng 2 một cách "đúng đắn": tại thời điểm mỗi bên `SELECT`, email thật sự chưa tồn tại. Không có cách nào sửa bằng code ứng dụng thuần túy mà không thêm một cơ chế đồng bộ dùng chung; và cơ chế đơn giản, đáng tin nhất chính là ràng buộc `UNIQUE` của database, được kiểm tra nguyên tử tại lúc ghi. Bước `SELECT` ở tầng 2 vẫn có ích: trong 99,9% trường hợp nó trả thông báo "email đã được dùng" thân thiện mà không cần dựa vào lỗi database. Trường hợp hiếm còn lại, error handler dịch mã `23505` thành `409`, và client vẫn nhận được một lỗi có nghĩa thay vì `500`. Xem thêm [Transaction và ACID](#/backend/junior/transactions-acid).
:::
:::en
Both requests pass layer 2 "correctly": at the moment each one ran its `SELECT`, the email genuinely didn't exist. There's no fix in pure application code without adding some shared synchronization; and the simplest, most reliable mechanism is the database's `UNIQUE` constraint, checked atomically at write time. The layer-2 `SELECT` is still useful: 99.9% of the time it returns a friendly "email already in use" without relying on a database error. In the rare remaining case, the error handler maps code `23505` to `409`, so the client still gets a meaningful error rather than `500`. See also [Transactions and ACID](#/backend/junior/transactions-acid).
:::

:::vi
## 8. Thực tế: response lỗi tốt trông thế nào

- **Status code đúng** + **`code` máy đọc được** (frontend dựa vào `code` để hiển thị thông báo phù hợp hoặc chuyển ngôn ngữ, không phải dựa vào chuỗi `message`, vì message có thể được sửa câu chữ bất cứ lúc nào).
- **`message`** cho con người đọc; **`details`** cho lỗi theo từng trường để frontend tô đỏ đúng ô nhập.
- **`requestId`** (hay trace ID) để người dùng báo lỗi và đội vận hành tìm đúng dòng log.
- **Không bao giờ** lộ stack trace, câu SQL, đường dẫn file, phiên bản thư viện ra response production. Những chi tiết đó giúp kẻ tấn công biết bạn dùng gì và lỗ hổng nào có thể khai thác.
- **Format giống nhau ở mọi endpoint.** Có thể theo chuẩn **Problem Details** (RFC 9457) với `Content-Type: application/problem+json`.
- **Log đúng mức**: lỗi 4xx thường là `warn` hoặc `info` (lỗi của client), lỗi 5xx là `error` và nên kích hoạt cảnh báo. Xem thêm bài [Logging có cấu trúc](#/backend/junior/logging).
- **Thông báo lỗi không tiết lộ quá nhiều**: đăng nhập sai nên nói "email hoặc mật khẩu không đúng", không nói "email không tồn tại"; truy cập đơn hàng của người khác nên trả `404` như thể nó không tồn tại.

Cách hiển thị lỗi này ở giao diện được bàn trong bài [Xử lý lỗi xuyên suốt từ backend đến giao diện](#/fullstack/junior/error-handling-e2e).
:::
:::en
## 8. In practice: what a good error response looks like

- **The right status code** + **a machine-readable `code`** (the frontend relies on `code` to show the right message or translate it, not on the `message` string, whose wording can change at any time).
- **`message`** for humans; **`details`** for per-field errors so the frontend highlights the right inputs.
- **`requestId`** (or trace ID) so users can report problems and operators can find the right log lines.
- **Never** leak stack traces, SQL, file paths or library versions in production responses. Those details tell attackers what you run and which vulnerabilities might apply.
- **The same format on every endpoint.** You can follow **Problem Details** (RFC 9457) with `Content-Type: application/problem+json`.
- **Log at the right level**: 4xx errors are usually `warn` or `info` (client mistakes), 5xx are `error` and should trigger alerts. See [Structured logging](#/backend/junior/logging).
- **Don't reveal too much**: a failed login should say "invalid email or password", not "email not found"; accessing someone else's order should return `404` as if it didn't exist.

How to display these errors in the UI is covered in [Error handling end to end, from backend to UI](#/fullstack/junior/error-handling-e2e).
:::

:::vi
## 9. Lỗi hay gặp

- Chỉ validate ở frontend.
- Dùng thẳng `req.body` để ghi database (mass assignment: client tự gửi `role`, `isVerified`, `balance`).
- Quên rằng `req.query` toàn là chuỗi: `'10' > '9'` là `false` khi so sánh chuỗi.
- `try/catch` ở mọi route rồi trả lỗi mỗi chỗ một kiểu.
- **Nuốt lỗi**: `catch (e) {}` trống, hoặc chỉ `console.log` rồi tiếp tục như không có gì.
- Trả `500` cho lỗi do client (input sai), làm nhiễu cảnh báo và che giấu lỗi thật.
- Gửi `err.message` hay `err.stack` của lỗi không xác định thẳng cho client.
- Express 4: quên bọc handler `async`, lỗi bị reject không tới error handler, request treo đến khi timeout.
- Khai báo error middleware với ba tham số, khiến Express coi nó là middleware thường và bỏ qua khi có lỗi.
- Gọi `res.json()` hai lần (một trong `try`, một trong `catch`), gây lỗi "headers already sent".
- Chỉ kiểm tra "email đã tồn tại chưa" bằng code mà không có ràng buộc `UNIQUE` trong database.
:::
:::en
## 9. Common mistakes

- Validating only on the frontend.
- Writing `req.body` straight to the database (mass assignment: the client sends `role`, `isVerified`, `balance`).
- Forgetting `req.query` values are strings: `'10' > '9'` is `false` as a string comparison.
- `try/catch` in every route, each returning errors differently.
- **Swallowing errors**: an empty `catch (e) {}`, or a `console.log` and carrying on.
- Returning `500` for client mistakes (bad input), creating alert noise and hiding real failures.
- Sending `err.message` or `err.stack` of unknown errors to the client.
- Express 4: forgetting to wrap `async` handlers, so rejections never reach the error handler and requests hang until timeout.
- Declaring error middleware with three parameters, so Express treats it as normal middleware and skips it on errors.
- Calling `res.json()` twice (once in `try`, once in `catch`), causing "headers already sent".
- Checking "does this email exist" in code without a `UNIQUE` constraint in the database.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Frontend đã validate rồi, backend có cần validate nữa không? / The frontend already validates. Does the backend need to?</summary>

:::vi
Bắt buộc phải có. Validate ở frontend chỉ để trải nghiệm người dùng tốt hơn, báo lỗi ngay mà không cần gọi server. Nhưng frontend nằm ngoài ranh giới tin cậy: ai cũng có thể bỏ qua nó và gọi API trực tiếp bằng curl hay Postman, hoặc client cũ có thể gửi dữ liệu khác. Backend là nơi duy nhất bảo đảm dữ liệu đúng và an toàn. Em thường dùng chung một schema, ví dụ Zod, cho cả hai phía để không phải viết hai lần, và vẫn có ràng buộc trong database làm lớp bảo vệ cuối, vì nó là lớp duy nhất đúng khi có request đồng thời.
:::
:::en
Absolutely. Frontend validation only improves user experience by reporting errors without a server round trip. But the frontend sits outside the trust boundary: anyone can bypass it and call the API with curl or Postman, and old clients may send different data. The backend is the only place that guarantees data is correct and safe. I usually share one schema, e.g. Zod, between both sides to avoid writing it twice, and keep database constraints as the final layer, since that's the only layer that stays correct under concurrent requests.
:::

</details>

<details>
<summary>Q2. Bạn thiết kế xử lý lỗi cho một API Express thế nào? / How would you design error handling for an Express API?</summary>

:::vi
Em định nghĩa một lớp `AppError` có `statusCode`, `code` và cờ operational, cùng các lớp con như `ValidationError`, `NotFoundError`, `ConflictError`. Service chỉ ném các lỗi này, không biết gì về HTTP. Validate đầu vào bằng middleware schema ở biên, lỗi được đẩy về `next(err)`. Có một error handler bốn tham số đăng ký cuối cùng, vì Express nhận diện error middleware qua số tham số và chỉ nhảy tới nó khi có `next(err)`. Trong đó em dịch lỗi cấp thấp đã biết như unique violation thành 409; nếu là `AppError` thì trả status và body theo format chung gồm `code`, `message`, `details`, `requestId`; nếu là lỗi không xác định thì log đầy đủ ở mức error và trả 500 chung chung. Với Express 4 em bọc handler async để lỗi reject tới được error handler. Cuối cùng là handler cho `unhandledRejection` và `uncaughtException` để log rồi thoát process.
:::
:::en
I define an `AppError` class with `statusCode`, `code` and an operational flag, plus subclasses like `ValidationError`, `NotFoundError`, `ConflictError`. Services only throw these and know nothing about HTTP. Input is validated by schema middleware at the edge, with failures pushed to `next(err)`. One four-parameter error handler is registered last, since Express identifies error middleware by parameter count and only jumps to it on `next(err)`. It translates known low-level errors such as unique violations into 409; for `AppError`s it returns the status and a shared body of `code`, `message`, `details`, `requestId`; for unknown errors it logs everything at error level and returns a generic 500. With Express 4 I wrap async handlers so rejections reach the error handler. Finally, handlers for `unhandledRejection` and `uncaughtException` log and exit the process.
:::

</details>

<details>
<summary>Q3. 400, 409 và 422 khác nhau thế nào? / What's the difference between 400, 409 and 422?</summary>

:::vi
400 dùng khi request sai về hình thức: JSON hỏng, thiếu trường bắt buộc, sai kiểu dữ liệu, tức là thất bại ở bước validate schema, chỉ cần nhìn request là biết. 409 dùng khi request hợp lệ nhưng xung đột với trạng thái hiện tại của tài nguyên, ví dụ email đã tồn tại, hoặc hủy một đơn đã giao; cùng request đó lúc khác có thể thành công. 422 dùng khi request đúng cú pháp nhưng vi phạm quy tắc ngữ nghĩa, ví dụ ngày kết thúc trước ngày bắt đầu hoặc không đủ hàng. Thực tế ranh giới giữa 400 và 422 không thống nhất giữa các đội; quan trọng là chọn một quy ước, ghi vào tài liệu và áp dụng nhất quán, kèm `code` rõ ràng trong body.
:::
:::en
400 is for malformed requests: broken JSON, missing required fields, wrong types, i.e. failing schema validation, detectable from the request alone. 409 is for valid requests that conflict with the resource's current state, such as an email already taken or cancelling a shipped order; the same request might succeed at another time. 422 is for syntactically valid requests that break semantic rules, like an end date before the start date or insufficient stock. In practice the 400/422 boundary varies between teams; what matters is choosing a convention, documenting it and applying it consistently, with a clear `code` in the body.
:::

</details>

<details>
<summary>Q4. Đoán xem: route async sau ném lỗi trong Express 4. Chuyện gì xảy ra? / Predict: this async route throws in Express 4. What happens?</summary>

:::vi
Trong Express 4, hàm async ném lỗi nghĩa là Promise nó trả về bị reject, chứ không phải một lỗi ném ra đồng bộ. Express bọc lời gọi handler bằng `try/catch`, nhưng lời gọi đã kết thúc bình thường bằng việc trả về Promise, và Express 4 bỏ qua giá trị trả về đó. Lỗi không tới error handler; Node.js báo `unhandledRejection`, và client không nhận được response nên request treo đến khi timeout. Tùy cấu hình, process có thể bị dừng vì unhandled rejection. Cách sửa: bọc bằng `asyncHandler` để `.catch(next)`, dùng `express-async-errors`, hoặc nâng lên Express 5, nơi Promise bị reject được tự động chuyển tới error handler.
:::
:::en
In Express 4, an async function that throws returns a rejected Promise rather than throwing synchronously. Express wraps the handler call in `try/catch`, but the call finished normally by returning the Promise, and Express 4 ignores that return value. The error never reaches the error handler; Node.js reports an `unhandledRejection`, and the client gets no response, so the request hangs until timeout. Depending on configuration, the process may even exit on the unhandled rejection. Fixes: wrap with `asyncHandler` to `.catch(next)`, use `express-async-errors`, or upgrade to Express 5, which forwards rejected Promises to the error handler automatically.
:::

```ts
app.get('/users/:id', async (req, res) => {
  const user = await db.users.findById(req.params.id) // throws: connection refused
  res.json(user)
})
```

</details>

<details>
<summary>Q5. Hai request đăng ký cùng một email đến cùng lúc. Code kiểm tra "email đã tồn tại" có đủ không? / Two sign-ups with the same email arrive simultaneously. Is an "email exists" check in code enough?</summary>

:::vi
Không đủ. Cả hai request có thể cùng chạy câu SELECT kiểm tra trước khi request nào kịp INSERT, nên cả hai đều thấy email chưa tồn tại và cùng ghi. Đây là race condition kiểu check-then-act, và nó xảy ra cả với Node.js đơn luồng vì hai request xen kẽ nhau tại các `await`. Cách đúng là có ràng buộc `UNIQUE` trên cột email trong database; database kiểm tra nguyên tử tại lúc ghi, nên request thứ hai bị từ chối với lỗi unique violation, ví dụ mã `23505` trong PostgreSQL, và error handler chuyển nó thành 409. Bước kiểm tra trong code vẫn hữu ích để trả thông báo thân thiện trong trường hợp thường gặp, nhưng ràng buộc database mới là thứ đảm bảo tính đúng.
:::
:::en
No. Both requests can run the checking SELECT before either INSERTs, so both see no existing email and both write. This is a check-then-act race, and it happens even in single-threaded Node.js because requests interleave at `await`s. The right fix is a `UNIQUE` constraint on the email column; the database checks it atomically at write time, so the second request is rejected with a unique violation, e.g. code `23505` in PostgreSQL, which the error handler maps to 409. The code-level check is still useful for a friendly message in the common case, but the database constraint is what guarantees correctness.
:::

</details>

<details>
<summary>Q6. "Parse, don't validate" nghĩa là gì? / What does "parse, don't validate" mean?</summary>

:::vi
Nghĩa là thay vì một hàm chỉ trả `true` hoặc `false` rồi để code phía sau tiếp tục dùng object gốc, ta dùng một hàm parse nhận dữ liệu thô và trả về một object mới đã đúng kiểu, đã chuyển đổi và đã loại bỏ trường thừa, hoặc báo lỗi. Ví dụ `schema.safeParse(req.body)` của Zod trả `data` chỉ gồm các field đã khai báo, chuỗi đã được trim, query string đã được chuyển thành số. Code phía sau chỉ làm việc với `data`, nên không thể vô tình dùng trường `role` mà client nhét vào, và kiểu TypeScript suy ra từ schema chứng minh dữ liệu đã được kiểm tra. Với validate thuần túy, rất dễ có chỗ quên kiểm tra hoặc vẫn đọc `req.body` gốc.
:::
:::en
It means that instead of a function returning just `true` or `false` while later code keeps using the original object, you use a parser that takes raw data and returns a new object that's correctly typed, coerced and stripped of extra fields, or reports an error. For example, Zod's `schema.safeParse(req.body)` returns `data` with only declared fields, trimmed strings and query strings converted to numbers. Later code works only with `data`, so it can't accidentally use a `role` field the client slipped in, and the TypeScript type inferred from the schema proves the data was checked. With plain validation it's easy to forget a check somewhere or keep reading the original `req.body`.
:::

</details>

:::vi
## 11. Tóm tắt

- Mọi dữ liệu từ bên ngoài đều không đáng tin: validate ngay tại ranh giới tin cậy bằng schema, whitelist, rồi dùng dữ liệu đã parse.
- Ba tầng: schema (400), quy tắc nghiệp vụ trong service (409/422/404), ràng buộc database là lớp duy nhất đúng khi có request đồng thời.
- Thư viện schema đi qua cây mô tả, kiểm tra, biến đổi, gom mọi lỗi kèm đường dẫn và dựng object mới chỉ gồm field đã khai báo.
- Phân biệt lỗi vận hành (trả status phù hợp) và lỗi lập trình (500, log đầy đủ, có thể thoát process).
- Express chuyển sang chế độ lỗi khi `next(err)` và chỉ dừng ở middleware bốn tham số; Express 4 không bắt Promise bị reject, Express 5 thì có.
- Service ném lỗi domain; một error handler tập trung map lỗi ra HTTP với format thống nhất có `code`, `message`, `details`, `requestId`, không lộ stack trace.
:::
:::en
## 11. Summary

- All external data is untrusted: validate at the trust boundary with a schema, allow-list fields, then use the parsed data.
- Three layers: schema (400), business rules in the service (409/422/404), and database constraints as the only layer correct under concurrency.
- A schema library walks its description tree, checks, transforms, collects every error with its path, and builds a new object with only declared fields.
- Distinguish operational errors (appropriate status) from programmer errors (500, full logging, possibly exit the process).
- Express enters error mode on `next(err)` and stops only at four-parameter middleware; Express 4 doesn't catch rejected Promises, Express 5 does.
- Services throw domain errors; one central error handler maps them to HTTP with a consistent format of `code`, `message`, `details`, `requestId`, without leaking stack traces.
:::
