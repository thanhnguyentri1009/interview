---
title_vi: Xử lý lỗi xuyên suốt từ backend đến giao diện
title_en: Error handling end to end, from backend to UI
summary_vi: "Một lỗi đi qua nhiều tầng: database, service, error handler, HTTP, proxy, HTTP client ở frontend rồi mới tới state của giao diện. Bài này lần theo đường đi đó từng bước: cách Express chuyển lỗi, cách dịch lỗi database, định dạng lỗi chung, fetch reject khi nào, TimeoutError khác AbortError ra sao, ngân sách timeout giữa các tầng, Error Boundary hoạt động thế nào và khi nào nên retry."
summary_en: "An error travels through many layers: database, service, error handler, HTTP, proxy, the frontend HTTP client and finally UI state. This article follows that path step by step: how Express forwards errors, how to translate database errors, a shared error format, when fetch rejects, how TimeoutError differs from AbortError, timeout budgets across layers, how Error Boundaries work and when to retry."
tags: fullstack, error-handling, express, react, api, interview
---

:::vi
## 1. Vấn đề: lỗi bị nuốt, bị lộ, hoặc vô nghĩa

Những tình huống thường gặp khi xử lý lỗi không có chiến lược:

- Người dùng bấm "Thanh toán", spinner quay mãi vì promise bị reject mà không ai `catch`.
- Màn hình hiện `Cannot read properties of undefined (reading 'map')` vì API trả lỗi nhưng code vẫn coi đó là dữ liệu.
- Response 500 chứa nguyên stack trace và câu SQL, lộ cấu trúc hệ thống cho kẻ tấn công.
- Mỗi endpoint trả lỗi một kiểu: `{ error }`, `{ message }`, `{ errors: [] }`, hay text thuần. Frontend phải viết logic riêng cho từng chỗ.
- Có lỗi ở production nhưng không ai biết, vì không có log hay chỉ log `"Error"`.

Gốc rễ chung của các tình huống trên: mỗi tầng chỉ nghĩ về lỗi của riêng nó. Trong khi đó một lỗi thật sự là một **hành trình**. Nó sinh ra ở một tầng (ví dụ database từ chối một bản ghi trùng), rồi phải được **dịch** sang ngôn ngữ của từng tầng phía trên: lỗi driver thành lỗi nghiệp vụ, lỗi nghiệp vụ thành HTTP response, HTTP response thành một object lỗi có kiểu ở frontend, và cuối cùng thành một **state** của giao diện mà người dùng nhìn thấy. Chỉ cần một tầng làm rơi hoặc dịch sai, người dùng sẽ thấy spinner vô hạn hay một câu vô nghĩa.

Xử lý lỗi end-to-end nghĩa là ở mỗi bước của hành trình đó, lỗi được **phân loại** đúng, **ghi log** đủ để debug, **truyền qua API** theo định dạng thống nhất, và **hiển thị** thành thông điệp hữu ích kèm cách khắc phục nếu có.
:::
:::en
## 1. The problem: errors get swallowed, leaked, or meaningless

What happens without an error-handling strategy:

- A user clicks "Pay" and the spinner spins forever because a rejected promise was never caught.
- The screen shows `Cannot read properties of undefined (reading 'map')` because the API returned an error but the code treated it as data.
- A 500 response contains the full stack trace and SQL query, revealing the system's internals to attackers.
- Every endpoint returns errors differently: `{ error }`, `{ message }`, `{ errors: [] }`, or plain text. The frontend needs custom logic for each.
- Production errors happen and nobody knows, because nothing is logged, or only `"Error"` is.

The common root cause: each layer only thinks about its own errors. A real error is a **journey**. It is born in one layer (say, the database rejects a duplicate row), and must then be **translated** into the language of every layer above: a driver error into a business error, a business error into an HTTP response, an HTTP response into a typed error object on the frontend, and finally into a **UI state** the user sees. If any single layer drops it or translates it wrongly, the user gets an endless spinner or a meaningless message.

End-to-end error handling means that at every step of that journey the error is **classified** correctly, **logged** with enough detail to debug, **sent through the API** in a consistent format, and **shown** as a useful message, with a way to recover where possible.
:::

:::vi
## 2. Bản đồ hành trình của một lỗi

Sơ đồ dưới đây là toàn bộ đường đi, từ chỗ lỗi sinh ra đến chỗ người dùng thấy nó. Mỗi mũi tên là một lần **dịch** lỗi. Các phần sau sẽ đi qua từng mũi tên.

- **Database / driver** ném lỗi kỹ thuật, ví dụ Postgres trả mã SQLSTATE `23505` (vi phạm unique).
- **Repository / service** bắt các lỗi kỹ thuật *đã biết* và dịch thành lỗi nghiệp vụ (`ConflictError('EMAIL_TAKEN')`). Lỗi không biết thì để nguyên cho nổi lên.
- **Error handler** (một chỗ duy nhất) dịch lỗi nghiệp vụ thành status code và body JSON theo định dạng chung, gắn `requestId`, ghi log lỗi không lường trước.
- **Proxy / gateway** (Nginx, load balancer) có thể tự sinh lỗi của nó: `502`, `504` với body là trang HTML, không phải JSON của bạn.
- **HTTP client** ở frontend phân biệt lỗi mạng, timeout, hủy chủ động và lỗi HTTP, rồi ném ra một object lỗi có kiểu.
- **UI layer** chuyển object lỗi thành state (`error`) và quyết định hiện ở đâu, hiện gì.
:::
:::en
## 2. Map of an error's journey

The diagram below is the whole path, from where an error is born to where the user sees it. Each arrow is one **translation**. The following sections walk through every arrow.

- **Database / driver** throws a technical error, e.g. Postgres returns SQLSTATE `23505` (unique violation).
- **Repository / service** catches *known* technical errors and translates them into business errors (`ConflictError('EMAIL_TAKEN')`). Unknown errors are left to bubble up.
- **Error handler** (one single place) translates business errors into a status code and a JSON body in the shared format, attaches a `requestId`, and logs unexpected errors.
- **Proxy / gateway** (Nginx, a load balancer) may produce errors of its own: `502`, `504` with an HTML page body, not your JSON.
- **The frontend HTTP client** tells network errors, timeouts, deliberate cancellation and HTTP errors apart, and throws a typed error object.
- **The UI layer** turns the error object into state (`error`) and decides where and what to show.
:::

```mermaid
flowchart LR
    DB["DB driver error (SQLSTATE 23505)"] --> SVC["Service: translate known errors to AppError"]
    SVC --> EH["Express error handler"]
    EH -->|"status + JSON body + requestId"| PX["Proxy / load balancer"]
    EH -.->|"log unexpected errors"| LOG["Logs / error tracker"]
    PX -->|"may replace with HTML 502 / 504"| HC["Frontend HTTP client"]
    HC -->|"ApiError / NetworkError / TimeoutError"| UI["UI state: field, toast, section, page"]
    UI -.->|"render bugs"| EB["Error Boundary"]
    HC -.->|"report with requestId"| LOG
```

:::vi
## 3. Phân loại lỗi: vì sao phải phân loại trước

Phân loại đúng quyết định bốn thứ: **status code**, **có log hay không và ở mức nào**, **có retry được không**, và **hiển thị gì**. Bảng dưới là phân loại thường dùng.
:::
:::en
## 3. Classifying errors: why classification comes first

Correct classification decides four things: the **status code**, **whether and at what level to log**, **whether a retry makes sense**, and **what to show**. The table below is a common classification.
:::

| Loại / Kind | Ví dụ / Example | Status | Log | Retry? | Người dùng thấy / User sees |
|---|---|---|---|---|---|
| Dữ liệu không hợp lệ / Invalid input | malformed email | `400` / `422` | debug | ❌ | Lỗi cạnh từng ô / Field errors |
| Chưa xác thực / Not authenticated | expired token | `401` | ❌ | refresh flow | Đăng nhập lại / Log in again |
| Không có quyền / Not allowed | someone else's order | `403` | warn | ❌ | "Không có quyền" / "No permission" |
| Không tìm thấy / Not found | deleted product | `404` | ❌ | ❌ | Trang 404 / Not-found page |
| Xung đột / Conflict | email taken, stale version | `409` | ❌ | ❌ | Giải thích + gợi ý / Explanation + next step |
| Quá giới hạn / Rate limited | too many calls | `429` | maybe | ✅ after `Retry-After` | "Thử lại sau" / "Try again later" |
| Lỗi hệ thống / System error | bug, DB down | `500` | **error + stack** | ⚠️ | Thông báo chung + mã tham chiếu / Generic + reference ID |
| Dịch vụ phụ thuộc / Dependency | gateway timeout | `502` / `503` / `504` | yes | ✅ if idempotent | "Đang gặp sự cố" / "We're having trouble" |
| Lỗi mạng / Network (client) | offline, CORS, DNS | no response | frontend | ✅ if idempotent | "Kiểm tra kết nối" / "Check your connection" |

:::vi
Hai nhóm lớn cần phân biệt, vì chúng được xử lý theo hai triết lý ngược nhau:

- **Lỗi dự kiến được (operational/expected)**: thuộc luồng bình thường của ứng dụng (4xx). Hệ thống vẫn khỏe, chỉ là yêu cầu không thực hiện được. Trả thông điệp **cụ thể** cho người dùng, vì họ cần biết phải sửa gì. Không log ở mức `error`, vì nếu không, mỗi lần người dùng gõ sai email lại kích hoạt cảnh báo và đội trực sẽ quen với việc bỏ qua cảnh báo.
- **Lỗi không lường trước (programming/unexpected)**: bug, sự cố hạ tầng (5xx). Ghi log **đầy đủ** và báo động, nhưng **chỉ trả thông điệp chung** ra ngoài. Lý do: thông điệp của lỗi không lường trước thường chứa chi tiết nội bộ (tên bảng, câu SQL, đường dẫn file), và người dùng cũng không làm gì được với chúng.

Quy tắc mặc định quan trọng: **mọi lỗi chưa được phân loại đều là 500**. Không bao giờ để một lỗi lạ "lọt" ra thành 400 với `err.message` gốc.
:::
:::en
Two broad groups must be told apart, because they're handled with opposite philosophies:

- **Operational/expected errors**: part of the app's normal flow (4xx). The system is healthy; the request just can't be fulfilled. Return a **specific** message, because the user needs to know what to fix. Don't log at `error` level, or every mistyped email triggers an alert and the on-call team learns to ignore alerts.
- **Programming/unexpected errors**: bugs, infrastructure failures (5xx). Log **everything** and alert, but **return only a generic message**. The reason: messages from unexpected errors often contain internals (table names, SQL, file paths), and the user can't act on them anyway.

The key default rule: **every unclassified error is a 500**. Never let an unknown error "leak" out as a 400 carrying its raw `err.message`.
:::

:::vi
## 4. Backend bước 1: dịch lỗi database thành lỗi nghiệp vụ

Khi một câu `INSERT` vi phạm ràng buộc unique, chuyện xảy ra theo thứ tự:

1. Postgres từ chối câu lệnh, rollback câu lệnh đó và gửi về một thông báo lỗi có mã SQLSTATE `23505` (`unique_violation`) cùng tên ràng buộc, ví dụ `users_email_key`.
2. Driver (`pg`) biến thông báo đó thành một object `Error` có thuộc tính `code: '23505'` và `constraint`, rồi reject promise của câu query. ORM thường bọc thêm một lớp (Prisma dùng mã riêng `P2002` cho lỗi unique).
3. Nếu không ai bắt, lỗi này nổi lên tới error handler và trở thành 500. Điều đó **sai**: email trùng là lỗi của dữ liệu đầu vào, không phải sự cố hệ thống.
4. Vì vậy tầng repository bắt **đúng những mã đã biết** và dịch sang lỗi nghiệp vụ. Mọi mã khác được ném lại nguyên vẹn.

Vì sao không kiểm tra "email đã tồn tại chưa" bằng một câu `SELECT` trước khi `INSERT`? Vì giữa hai câu lệnh, một request khác có thể chèn cùng email (race condition). Ràng buộc unique trong database là nguồn sự thật duy nhất; câu `SELECT` trước chỉ giúp báo lỗi sớm cho đẹp, còn lỗi `23505` vẫn phải được xử lý.

Một lỗi database khác cần biết là **timeout của câu lệnh**: nếu đặt `statement_timeout`, Postgres hủy câu chạy quá lâu và trả mã `57014` (`query_canceled`). Đây là lỗi hệ thống (thường 503 hoặc 500), không phải lỗi của người dùng.
:::
:::en
## 4. Backend step 1: translating database errors into business errors

When an `INSERT` violates a unique constraint, this happens in order:

1. Postgres rejects the statement, rolls that statement back and sends an error message with SQLSTATE `23505` (`unique_violation`) plus the constraint name, e.g. `users_email_key`.
2. The driver (`pg`) turns that message into an `Error` object with `code: '23505'` and `constraint`, and rejects the query's promise. ORMs usually wrap it once more (Prisma uses its own code `P2002` for unique violations).
3. If nobody catches it, it bubbles up to the error handler and becomes a 500. That's **wrong**: a duplicate email is a problem with the input, not a system failure.
4. So the repository layer catches **exactly the codes it knows** and translates them into business errors. Every other code is rethrown untouched.

Why not check "does this email exist?" with a `SELECT` before the `INSERT`? Because between the two statements another request can insert the same email (a race condition). The unique constraint in the database is the single source of truth; the earlier `SELECT` only produces a nicer early error, and `23505` still has to be handled.

Another database error worth knowing is a **statement timeout**: with `statement_timeout` set, Postgres cancels statements that run too long and returns code `57014` (`query_canceled`). That's a system error (usually 503 or 500), not the user's fault.
:::

```ts
// apps/api/src/errors.ts
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message)
    this.name = new.target.name
  }
}
export class NotFoundError extends AppError {
  constructor(what = 'Resource') { super(404, 'NOT_FOUND', `${what} not found`) }
}
export class ForbiddenError extends AppError {
  constructor() { super(403, 'FORBIDDEN', 'You do not have permission to do this') }
}
export class ConflictError extends AppError {
  constructor(code: string, message: string, fieldErrors?: Record<string, string[]>) {
    super(409, code, message, fieldErrors)
  }
}
export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service temporarily unavailable') { super(503, 'SERVICE_UNAVAILABLE', message) }
}
```

```ts
// apps/api/src/modules/users/users.repository.ts: translate only the codes we know
import { pool } from '../../db'
import { ConflictError, ServiceUnavailableError } from '../../errors'

const PG_UNIQUE_VIOLATION = '23505'
const PG_QUERY_CANCELED = '57014'

export async function insertUser(email: string, name: string) {
  try {
    const { rows } = await pool.query(
      'INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id, email, name',
      [email, name],
    )
    return rows[0]
  } catch (err: any) {
    if (err.code === PG_UNIQUE_VIOLATION && err.constraint === 'users_email_key') {
      throw new ConflictError('EMAIL_TAKEN', 'This email is already registered', {
        email: ['This email is already registered'],
      })
    }
    if (err.code === PG_QUERY_CANCELED) throw new ServiceUnavailableError()
    throw err // unknown: let it become a 500, with the original error preserved for logs
  }
}
```

:::vi
## 5. Backend bước 2: Express chuyển lỗi tới error handler như thế nào

Để hiểu vì sao error handler phải đặt cuối và phải có đúng bốn tham số, cần biết Express xử lý một request ra sao:

1. Express giữ một **danh sách middleware và route theo thứ tự đăng ký**. Với mỗi request, nó duyệt danh sách đó; mỗi middleware gọi `next()` để chuyển sang phần tử kế tiếp.
2. Khi một middleware gọi `next(err)` với một đối số (khác chuỗi đặc biệt `'route'`), Express chuyển sang **chế độ lỗi**: nó **bỏ qua** mọi middleware thường và chỉ dừng ở middleware có **bốn tham số** `(err, req, res, next)`.
3. Express nhận ra error handler bằng **số tham số khai báo của hàm** (`fn.length === 4`). Nếu bạn viết `(err, req, res) => ...` vì không dùng `next`, Express coi nó là middleware thường và bỏ qua khi có lỗi. Đó là lý do ví dụ dưới giữ tham số `_next`.
4. Nếu lỗi được ném **đồng bộ** trong handler, Express tự bắt bằng `try/catch` bên trong và gọi `next(err)` thay bạn.
5. Với handler `async`, lỗi trở thành một **promise bị reject**. Ở **Express 4**, router không đợi promise đó, nên không ai bắt nó: request treo cho tới khi client timeout, còn Node phát sự kiện `unhandledRejection` (từ Node 15, mặc định việc này làm process crash). Phải bọc handler để gọi `.catch(next)`. Từ **Express 5**, router tự gắn `.catch(next)` cho promise trả về từ handler.
6. Nếu không có error handler nào của bạn, Express dùng handler mặc định: trả 500 và, khi không ở môi trường production, in cả stack trace vào response.
7. Nếu lỗi xảy ra **sau khi đã bắt đầu gửi response** (header đã gửi, ví dụ đang stream), không thể đổi status code nữa. Error handler phải kiểm tra `res.headersSent` và gọi `next(err)` để handler mặc định của Express đóng kết nối.

Sơ đồ dưới cho thấy một request đi qua chuỗi middleware khi handler ném lỗi: các middleware thường phía sau bị bỏ qua, chỉ error handler chạy.
:::
:::en
## 5. Backend step 2: how Express forwards errors to the error handler

To understand why the error handler must come last and must have exactly four parameters, you need to know how Express processes a request:

1. Express keeps a **list of middleware and routes in registration order**. For each request it walks that list; each middleware calls `next()` to move to the next entry.
2. When a middleware calls `next(err)` with an argument (other than the special string `'route'`), Express switches to **error mode**: it **skips** all regular middleware and only stops at middleware with **four parameters** `(err, req, res, next)`.
3. Express recognizes an error handler by the **function's declared parameter count** (`fn.length === 4`). If you write `(err, req, res) => ...` because you don't use `next`, Express treats it as regular middleware and skips it on errors. That's why the example below keeps the `_next` parameter.
4. If a handler throws **synchronously**, Express catches it with an internal `try/catch` and calls `next(err)` for you.
5. With an `async` handler, the error becomes a **rejected promise**. In **Express 4**, the router doesn't await that promise, so nobody catches it: the request hangs until the client times out, and Node emits `unhandledRejection` (since Node 15 this crashes the process by default). You must wrap handlers to call `.catch(next)`. Since **Express 5**, the router attaches `.catch(next)` to the promise a handler returns.
6. If you have no error handler, Express uses its default one: a 500, and outside production it even prints the stack trace in the response.
7. If the error happens **after the response has started** (headers sent, e.g. while streaming), the status code can't change anymore. The error handler must check `res.headersSent` and call `next(err)` so Express's default handler closes the connection.

The diagram below shows a request passing through the middleware chain when a handler throws: the regular middleware after it is skipped, and only the error handler runs.
:::

```mermaid
flowchart TD
    R["Request"] --> M1["requestId middleware"]
    M1 --> M2["auth middleware"]
    M2 --> H["route handler: cancelOrder throws ConflictError"]
    H -->|"next(err), or Express 5 catches the rejected promise"| SKIP["regular middleware: skipped in error mode"]
    SKIP --> NF["notFound (3 params): skipped"]
    NF --> EH{"errorHandler (4 params)"}
    EH -->|"ZodError"| V["400 VALIDATION_ERROR + fieldErrors"]
    EH -->|"AppError"| A["err.status + err.code"]
    EH -->|"anything else"| U["log with stack, 500 INTERNAL_ERROR"]
    EH -->|"res.headersSent"| D["delegate to Express default, close connection"]
```

:::vi
Định dạng lỗi dưới đây lấy cảm hứng từ Problem Details (RFC 9457) nhưng giản lược. Điểm cốt lõi: định dạng này nằm trong package dùng chung, nên nó là **một phần của hợp đồng API**, cả backend lẫn frontend import cùng một type.
:::
:::en
The error format below is inspired by Problem Details (RFC 9457) but simplified. The key point: it lives in a shared package, so it's **part of the API contract**; backend and frontend import the same type.
:::

```ts
// packages/shared/src/errors.ts: the error shape is part of the API contract
export type ApiErrorBody = {
  code: string                          // stable, machine-readable: 'NOT_FOUND', 'EMAIL_TAKEN'
  message: string                       // human-readable, safe to show
  fieldErrors?: Record<string, string[]>
  requestId?: string                    // for support and log lookup
}
```

```ts
// apps/api/src/middleware/errorHandler.ts
import type { ErrorRequestHandler, RequestHandler } from 'express'
import crypto from 'node:crypto'
import { ZodError } from 'zod'
import { AppError } from '../errors'
import { logger } from '../logger'

export const requestId: RequestHandler = (req, res, next) => {
  req.id = (req.get('X-Request-Id') ?? crypto.randomUUID()).slice(0, 64) // reuse an upstream ID if present
  res.setHeader('X-Request-Id', req.id)
  next()
}

// Express 4 only: forward rejected promises to next(). Not needed on Express 5.
export const asyncHandler =
  (fn: RequestHandler): RequestHandler =>
  (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next)

export const notFound: RequestHandler = (req, res) =>
  res.status(404).json({ code: 'ROUTE_NOT_FOUND', message: 'Route not found', requestId: req.id })

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err) // too late to send a JSON error

  if (err instanceof ZodError) {
    return res.status(400).json({
      code: 'VALIDATION_ERROR', message: 'Invalid input',
      fieldErrors: err.flatten().fieldErrors, requestId: req.id,
    })
  }
  if (err instanceof AppError) {
    if (err.status >= 500) logger.error({ err, requestId: req.id }, err.message)
    return res.status(err.status).json({
      code: err.code, message: err.message, fieldErrors: err.fieldErrors, requestId: req.id,
    })
  }
  // unexpected: log everything internally, reveal nothing externally
  logger.error({ err, requestId: req.id, method: req.method, path: req.path }, 'unhandled error')
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong. Please try again later.',
    requestId: req.id,
  })
}

// app.ts order: requestId -> routes -> notFound -> errorHandler (must be last)
```

```ts
// apps/api/src/modules/orders/orders.service.ts: business code just throws
import { NotFoundError, ForbiddenError, ConflictError } from '../../errors'
import { db } from '../../db'

export async function cancelOrder(orderId: string, userId: string) {
  const order = await db.order.findUnique({ where: { id: orderId } })
  if (!order) throw new NotFoundError('Order')
  if (order.userId !== userId) throw new ForbiddenError()
  if (order.status === 'SHIPPED') throw new ConflictError('ORDER_ALREADY_SHIPPED', 'Shipped orders cannot be cancelled')
  return db.order.update({ where: { id: orderId }, data: { status: 'CANCELLED' } })
}
```

:::vi
**Lưới an toàn cấp process.** Ngoài error handler, cần lắng nghe `unhandledRejection` và `uncaughtException` để **ghi log rồi thoát** cho process manager (Docker, Kubernetes, PM2) khởi động lại. Vì sao phải thoát mà không "bỏ qua cho chạy tiếp"? Vì một exception không được bắt có thể đã cắt ngang code giữa chừng: một transaction mở dở, một lock chưa nhả, một biến dùng chung đang ở trạng thái nửa vời. Process đó không còn đáng tin. Trước khi thoát, nên ngừng nhận kết nối mới và cho các request đang chạy một khoảng thời gian ngắn để hoàn tất.
:::
:::en
**A process-level safety net.** Beyond the error handler, listen for `unhandledRejection` and `uncaughtException` to **log and exit**, letting the process manager (Docker, Kubernetes, PM2) restart it. Why exit instead of "ignore and keep going"? Because an uncaught exception may have cut code off halfway: a transaction left open, a lock not released, a shared variable in a half-updated state. That process can't be trusted anymore. Before exiting, stop accepting new connections and give in-flight requests a short window to finish.
:::

:::vi
## 6. Đi qua một ví dụ: hủy một đơn đã giao

Người dùng bấm "Hủy đơn" cho đơn `o_42`, nhưng đơn đã ở trạng thái `SHIPPED`. Bảng dưới theo dõi lỗi ở từng tầng, giống cách ta theo dõi hàng đợi trong event loop.
:::
:::en
## 6. Walking through an example: cancelling a shipped order

The user clicks "Cancel order" for order `o_42`, but it's already `SHIPPED`. The table below tracks the error at each layer, the way we'd track queues in the event loop.
:::

| Bước / Step | Tầng / Layer | Dạng của lỗi / Shape of the error |
|---|---|---|
| 1 | Button `onClick` | `pending = true`, `error = null` |
| 2 | HTTP client | `fetch('POST /api/orders/o_42/cancel')`, signal = timeout 15s |
| 3 | Service | `order.status === 'SHIPPED'` → `throw new ConflictError('ORDER_ALREADY_SHIPPED', ...)` |
| 4 | Express (v5) | rejected promise → `next(err)` → skips `notFound` → `errorHandler` |
| 5 | Error handler | `AppError` → `409` + `{ code: 'ORDER_ALREADY_SHIPPED', message, requestId: 'r_7f3' }`, no `error` log |
| 6 | Proxy | passes the 409 through unchanged |
| 7 | `fetch` | **resolves** with `Response { ok: false, status: 409 }` (does not reject) |
| 8 | HTTP client | `res.json()` → body → `throw new ApiError(409, body)` |
| 9 | Button `catch` | `errorMessage(err)` → maps `code` → `error = 'This order has already shipped...'` |
| 10 | Button `finally` | `pending = false`; UI shows the message under the button, order data unchanged |

:::vi
Hai điểm then chốt. Ở bước 7, `fetch` **không reject** với 4xx/5xx; một response có status lỗi vẫn là một response hợp lệ về mặt HTTP (xem [Fetch API](#/frontend/junior/fetch-api)). Nếu HTTP client không kiểm tra `res.ok`, object lỗi sẽ chảy vào code như dữ liệu, và đó là nguồn gốc của `Cannot read properties of undefined`. Ở bước 9, frontend rẽ nhánh theo **`code`**, không theo `message`, vì backend có thể sửa câu chữ bất cứ lúc nào.

Sequence diagram dưới đây cho thấy cùng luồng đó theo thời gian, kèm nhánh khi proxy tự sinh lỗi.
:::
:::en
Two key points. At step 7, `fetch` **does not reject** on 4xx/5xx; a response with an error status is still a valid HTTP response (see [Fetch API](#/frontend/junior/fetch-api)). If the HTTP client doesn't check `res.ok`, the error object flows into the code as data, which is where `Cannot read properties of undefined` comes from. At step 9, the frontend branches on **`code`**, not `message`, because the backend may reword messages at any time.

The sequence diagram below shows the same flow over time, plus the branch where the proxy generates its own error.
:::

```mermaid
sequenceDiagram
    participant U as UI component
    participant C as HTTP client
    participant P as Proxy
    participant A as Express API
    participant S as Service
    U->>C: cancel(o_42), set pending
    C->>P: POST /api/orders/o_42/cancel
    P->>A: forward request
    A->>S: cancelOrder(o_42, userId)
    S-->>A: throw ConflictError ORDER_ALREADY_SHIPPED
    A-->>P: 409 JSON with code and requestId
    P-->>C: 409 passed through
    C-->>U: throw ApiError(409)
    U->>U: map code to message, clear pending
    Note over P,A: if the API is down or too slow
    P-->>C: 502 or 504 with an HTML body
    C-->>U: throw ApiError(5xx) with a fallback body
```

:::vi
## 7. Frontend: fetch thực sự báo lỗi thế nào

Một HTTP client tốt phải phân biệt được **bốn kết cục** khác nhau của một lời gọi, vì mỗi kết cục cần một phản ứng khác:

1. **Có response, `res.ok === true`**: thành công. Lưu ý `204 No Content` không có body, gọi `res.json()` sẽ lỗi.
2. **Có response, `res.ok === false`**: lỗi HTTP. Body *có thể* là JSON theo định dạng chung, nhưng cũng có thể là trang HTML của proxy (502, 504) hoặc rỗng. `res.json()` trên HTML sẽ ném `SyntaxError` (thông điệp kiểu `Unexpected token '<'`), nên phải parse trong `try/catch` và có body dự phòng.
3. **`fetch` reject với `TypeError`**: lỗi mạng. Mất mạng, DNS không phân giải được, server từ chối kết nối, hoặc **bị chặn bởi CORS**. Trình duyệt cố tình không cho JavaScript biết lý do cụ thể (vì lý do bảo mật, nhất là với CORS), nên tất cả đều chỉ là "failed to fetch". Chi tiết xem ở tab Network hoặc Console.
4. **`fetch` reject vì signal bị hủy**: và ở đây có hai trường hợp phải tách bạch:
   - `controller.abort()` không truyền lý do → reject với `DOMException` tên **`AbortError`**. Đây là hủy **chủ động**: component unmount, người dùng gõ tiếp nên request tìm kiếm cũ bị bỏ. Không phải lỗi, **không** hiện thông báo.
   - `AbortSignal.timeout(ms)` hết hạn → reject với `DOMException` tên **`TimeoutError`**. Đây là lỗi thật: server quá chậm. Phải báo người dùng và có thể retry.

Nếu gộp cả hai vào `name === 'AbortError'`, timeout sẽ bị coi như hủy chủ động và người dùng không thấy gì cả: spinner tắt, không thông báo, như chưa từng bấm nút. Đó là lỗi tinh vi mà code cũ hay gặp.

Một chi tiết khác: nếu người gọi tự truyền `signal` để hủy, ta vẫn muốn có timeout. Viết `init.signal ?? AbortSignal.timeout(...)` thì khi có signal của người gọi, timeout bị mất. Trình duyệt hiện đại có `AbortSignal.any([...])` để gộp nhiều signal: signal kết quả hủy khi **bất kỳ** signal nào hủy, và mang theo lý do của signal đó, nên ta vẫn phân biệt được `AbortError` với `TimeoutError`.
:::
:::en
## 7. Frontend: how fetch actually reports errors

A good HTTP client must tell apart **four different outcomes** of a call, because each needs a different reaction:

1. **A response with `res.ok === true`**: success. Note that `204 No Content` has no body, so calling `res.json()` fails.
2. **A response with `res.ok === false`**: an HTTP error. The body *may* be JSON in the shared format, but it may also be a proxy's HTML page (502, 504) or empty. `res.json()` on HTML throws a `SyntaxError` (a message like `Unexpected token '<'`), so parse inside a `try/catch` with a fallback body.
3. **`fetch` rejects with a `TypeError`**: a network error. Offline, DNS failure, connection refused, or **blocked by CORS**. The browser deliberately hides the specific reason from JavaScript (for security, especially with CORS), so they all look like "failed to fetch". The details are in the Network tab or Console.
4. **`fetch` rejects because the signal aborted**: and here two cases must be kept apart:
   - `controller.abort()` without a reason → rejects with a `DOMException` named **`AbortError`**. This is a **deliberate** cancellation: the component unmounted, the user kept typing so the old search request was dropped. Not an error; show **nothing**.
   - `AbortSignal.timeout(ms)` expires → rejects with a `DOMException` named **`TimeoutError`**. This is a real failure: the server is too slow. Tell the user, and maybe retry.

If you lump both under `name === 'AbortError'`, a timeout is treated like a deliberate cancel and the user sees nothing at all: the spinner stops, no message, as if they never clicked. It's a subtle bug common in older code.

One more detail: if the caller passes its own `signal` for cancellation, we still want a timeout. Writing `init.signal ?? AbortSignal.timeout(...)` loses the timeout whenever the caller provides a signal. Modern browsers have `AbortSignal.any([...])` to combine signals: the combined signal aborts when **any** input aborts, carrying that signal's reason, so we can still tell `AbortError` from `TimeoutError`.
:::

```ts
// apps/web/src/lib/http.ts
import type { ApiErrorBody } from '@shop/shared'

export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) {
    super(body.message)
    this.name = 'ApiError'
  }
  get code() { return this.body.code }
}
export class NetworkError extends Error { name = 'NetworkError' }
export class RequestTimeoutError extends Error { name = 'RequestTimeoutError' }

const DEFAULT_TIMEOUT_MS = 15_000

export async function http<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const timeout = AbortSignal.timeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout

  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      signal,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...init.headers },
    })
  } catch (e) {
    const name = (e as Error).name
    if (name === 'AbortError') throw e // deliberate cancel: callers ignore it
    if (name === 'TimeoutError') throw new RequestTimeoutError('The server took too long to respond. Please try again.')
    throw new NetworkError('Cannot reach the server. Check your connection and try again.') // TypeError
  }

  if (res.ok) return res.status === 204 ? (undefined as T) : res.json()

  // the error body may be our JSON format, or HTML/text from a proxy, or empty
  const body: ApiErrorBody = await res.json().catch(() => ({
    code: `HTTP_${res.status}`,
    message: res.status >= 500 ? 'The server is having trouble. Please try again.' : 'Request failed',
    requestId: res.headers.get('X-Request-Id') ?? undefined,
  }))
  throw new ApiError(res.status, body)
}
```

:::vi
## 8. Timeout xuyên các tầng: ngân sách thời gian và kết cục mập mờ

Timeout không chỉ có ở frontend. Mỗi tầng trên đường đi đều có thể có timeout riêng: client (15 giây trong ví dụ), proxy (Nginx mặc định chờ upstream đọc response 60 giây với `proxy_read_timeout`), server (timeout của request), và database (`statement_timeout`). Cách chúng xếp lồng nhau quyết định hành vi khi hệ thống chậm.

**Quy tắc: tầng trong phải có timeout ngắn hơn tầng ngoài.** Xét trường hợp sai: client chờ 15 giây, nhưng câu query chạy tối đa 60 giây.

1. Giây 0: client gửi request, server bắt đầu query.
2. Giây 15: client bỏ cuộc, hiện "server quá chậm". Người dùng bấm thử lại, sinh thêm một request nữa.
3. Server không biết client đã bỏ đi; câu query đầu vẫn chạy, chiếm một connection trong pool.
4. Giây 60: query đầu xong, server ghi response vào một kết nối mà không ai còn đọc. Công sức bị lãng phí, còn lượt retry làm tải tăng gấp đôi đúng lúc hệ thống đang chậm.

Đặt ngược lại (query tối đa 5 giây, server trả 503 khi hết hạn, client chờ 15 giây) thì server chủ động dừng việc vô ích và client nhận được một lỗi **có định dạng**, có `requestId`, thay vì tự đoán.

**Kết cục mập mờ (ambiguous outcome).** Khi client timeout hoặc mất mạng sau khi đã gửi request, client **không biết** server đã xử lý hay chưa. Với `GET` thì không sao. Với "Thanh toán" thì rất nguy hiểm: retry có thể trừ tiền hai lần, không retry có thể bỏ sót một đơn đã thành công. Cách giải quyết chuẩn là **idempotency key**: client sinh một khóa cho mỗi *ý định* thanh toán và gửi kèm mọi lần thử; server lưu kết quả theo khóa, nên lần thử thứ hai nhận lại đúng kết quả lần đầu thay vì thực hiện lại (xem [rate limiting và idempotency](#/backend/middle/rate-limiting)). Giao diện cũng nên nói thật: "Chưa xác nhận được kết quả, đang kiểm tra lại", rồi truy vấn trạng thái đơn.
:::
:::en
## 8. Timeouts across layers: time budgets and ambiguous outcomes

Timeouts aren't only a frontend thing. Every layer on the path may have its own: the client (15 seconds in the example), the proxy (Nginx waits 60 seconds by default for the upstream response with `proxy_read_timeout`), the server (request timeout), and the database (`statement_timeout`). How they nest determines what happens when the system is slow.

**Rule: inner layers must time out sooner than outer layers.** Consider the wrong setup: the client waits 15 seconds, but a query can run up to 60 seconds.

1. Second 0: the client sends the request; the server starts the query.
2. Second 15: the client gives up and shows "server too slow". The user clicks retry, creating another request.
3. The server doesn't know the client left; the first query keeps running, holding a pool connection.
4. Second 60: the first query finishes and the server writes a response to a connection nobody reads. The work was wasted, and the retry doubled the load exactly when the system was already slow.

Flip it (queries capped at 5 seconds, the server returns 503 when that expires, the client waits 15 seconds) and the server stops useless work on its own, while the client gets a **formatted** error with a `requestId` instead of guessing.

**Ambiguous outcomes.** When the client times out or loses the network after sending a request, it **doesn't know** whether the server processed it. For a `GET`, that's fine. For "Pay", it's dangerous: retrying may charge twice, not retrying may miss an order that succeeded. The standard fix is an **idempotency key**: the client generates a key per payment *intent* and sends it with every attempt; the server stores the result by key, so a second attempt gets the first result back instead of doing the work again (see [rate limiting and idempotency](#/backend/middle/rate-limiting)). The UI should also be honest: "We couldn't confirm the result yet, checking again", and then query the order status.
:::

:::vi
## 9. Từ object lỗi đến state của giao diện

Khi HTTP client đã ném ra một lỗi có kiểu, giao diện cần làm hai việc: **lưu nó vào state** và **chọn nơi hiển thị**. Mỗi thao tác bất đồng bộ trên giao diện thực chất là một state machine nhỏ, như sơ đồ dưới. Bug "spinner quay mãi" chính là state machine bị kẹt ở `loading` vì không có đường ra khi lỗi; `finally` là cách đảm bảo mọi nhánh đều thoát khỏi `loading`.

Nơi hiển thị phụ thuộc vào loại lỗi:

- **Lỗi theo trường** (`fieldErrors`) → cạnh ô nhập trong form (xem [validate hai phía](#/fullstack/junior/shared-validation)). Cùng định dạng với lỗi validate phía client, nên form xử lý được cả hai như nhau.
- **Lỗi của một hành động** (xóa thất bại, `409`) → thông báo gần nút bấm hoặc toast, **giữ nguyên dữ liệu người dùng đã nhập**.
- **Lỗi khi tải dữ liệu cho một vùng** → thay vùng đó bằng thông báo và nút "Thử lại", phần còn lại của trang vẫn dùng được.
- **`401`** → xử lý tập trung ở HTTP client: thử refresh token một lần, thất bại thì chuyển trang đăng nhập (xem [đăng nhập end-to-end](#/fullstack/junior/auth-end-to-end)).
- **`404`** cho tài nguyên chính của trang → trang "không tìm thấy".
- **Lỗi render** (bug trong component) → **Error Boundary**.

Quy tắc viết thông điệp: nói **chuyện gì đã xảy ra** và **người dùng có thể làm gì**, bằng ngôn ngữ của họ. Với lỗi 5xx, hiện `requestId` để người dùng gửi cho bộ phận hỗ trợ.
:::
:::en
## 9. From an error object to UI state

Once the HTTP client has thrown a typed error, the UI has two jobs: **store it in state** and **choose where to show it**. Every async action in a UI is really a small state machine, like the diagram below. The "spinner forever" bug is that state machine stuck in `loading` because there's no exit on error; `finally` guarantees every branch leaves `loading`.

Where to show it depends on the kind of error:

- **Field errors** (`fieldErrors`) → next to the inputs (see [validating on both sides](#/fullstack/junior/shared-validation)). Same shape as client-side validation errors, so the form handles both the same way.
- **An action's error** (delete failed, `409`) → a message near the button or a toast, **keeping whatever the user typed**.
- **An error loading data for one section** → replace that section with a message and a "Retry" button; the rest of the page stays usable.
- **`401`** → handled centrally in the HTTP client: try one token refresh, otherwise redirect to login (see [end-to-end login](#/fullstack/junior/auth-end-to-end)).
- **`404`** for the page's main resource → a "not found" page.
- **Render errors** (bugs in a component) → an **Error Boundary**.

Message-writing rule: say **what happened** and **what the user can do**, in their language. For 5xx errors, show the `requestId` so users can pass it to support.
:::

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> loading: user clicks
    loading --> success: 2xx
    loading --> fieldError: 400 or 422 with fieldErrors
    loading --> actionError: 403, 409, 5xx, NetworkError, timeout
    loading --> idle: AbortError, no message
    loading --> redirectLogin: 401 and refresh failed
    fieldError --> loading: user fixes input and resubmits
    actionError --> loading: user clicks retry
    success --> [*]
    redirectLogin --> [*]
```

```ts
// apps/web/src/lib/errorMessage.ts: one place that turns errors into user-facing text
import { ApiError, NetworkError, RequestTimeoutError } from './http'

const MESSAGES: Record<string, string> = {
  ORDER_ALREADY_SHIPPED: 'This order has already shipped and can no longer be cancelled.',
  FORBIDDEN: 'You do not have permission to do this.',
  RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
}

export function errorMessage(err: unknown): string {
  if (err instanceof NetworkError || err instanceof RequestTimeoutError) return err.message
  if (err instanceof ApiError) {
    const base = MESSAGES[err.code] ?? err.body.message
    return err.status >= 500 && err.body.requestId ? `${base} (Ref: ${err.body.requestId})` : base
  }
  return 'Something unexpected happened. Please try again.'
}
```

```tsx
// apps/web/src/features/orders/CancelOrderButton.tsx
import { useState } from 'react'
import { http } from '../../lib/http'
import { errorMessage } from '../../lib/errorMessage'

export function CancelOrderButton({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function cancel() {
    setPending(true)
    setError(null)
    try {
      await http(`/api/orders/${orderId}/cancel`, { method: 'POST' })
      onDone()
    } catch (err) {
      if ((err as Error).name === 'AbortError') return // deliberate cancel: no message
      setError(errorMessage(err)) // event handler errors are NOT caught by Error Boundaries
    } finally {
      setPending(false)           // every path leaves the loading state
    }
  }

  return (
    <div>
      <button onClick={cancel} disabled={pending}>{pending ? 'Cancelling…' : 'Cancel order'}</button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
```

:::vi
## 10. Error Boundary hoạt động thế nào bên dưới

Khi một component ném lỗi trong lúc render, React xử lý theo thứ tự:

1. React đang render cây component (render phase). Một component ném lỗi, ví dụ đọc `.map` của `undefined`.
2. React **dừng render nhánh đó** và đi ngược lên cây tìm **Error Boundary gần nhất**: component class có `static getDerivedStateFromError` hoặc `componentDidCatch`.
3. Nó gọi `getDerivedStateFromError(error)` để lấy state mới (ví dụ `{ hasError: true }`), rồi render lại boundary đó với giao diện dự phòng. Hàm này chạy trong render phase nên phải thuần, không gây side effect.
4. Sau khi commit lên DOM, React gọi `componentDidCatch(error, info)`; `info.componentStack` cho biết lỗi nằm ở component nào. Đây là chỗ gửi lỗi lên công cụ theo dõi.
5. Nếu **không có** boundary nào, React gỡ (unmount) **toàn bộ cây** khỏi root. Người dùng thấy trang trắng. React chọn cách này có chủ đích: hiển thị một giao diện hỏng (ví dụ số dư tài khoản sai) còn tệ hơn không hiển thị gì.

Vì sao boundary **không** bắt lỗi trong event handler hay promise? Vì những lỗi đó không xảy ra trong lúc React đang render. Khi `onClick` chạy, React không ở giữa quá trình dựng cây; lỗi chỉ đơn giản là một exception (hoặc promise reject) trong một hàm JavaScript bình thường, và giao diện hiện tại vẫn đúng. Do đó lỗi API trong `onClick` phải tự `try/catch` và đưa vào state như ví dụ trên. Một số thư viện fetch dữ liệu có tùy chọn ném lỗi ra trong lúc render để boundary bắt được.

Boundary cũng không bắt lỗi của chính nó (lỗi trong giao diện dự phòng sẽ nổi lên boundary cha) và không bắt lỗi khi render phía server. Từ React 19, `createRoot` nhận thêm các tùy chọn `onCaughtError` và `onUncaughtError` để báo cáo lỗi tập trung. Nên đặt boundary **theo vùng**: một cái bọc toàn app, thêm các cái nhỏ quanh widget độc lập, để một widget hỏng không kéo sập cả trang.
:::
:::en
## 10. How an Error Boundary works underneath

When a component throws during rendering, React handles it in order:

1. React is rendering the component tree (the render phase). A component throws, e.g. reading `.map` of `undefined`.
2. React **stops rendering that branch** and walks up the tree to find the **nearest Error Boundary**: a class component with `static getDerivedStateFromError` or `componentDidCatch`.
3. It calls `getDerivedStateFromError(error)` to get new state (e.g. `{ hasError: true }`) and re-renders that boundary with its fallback UI. This runs in the render phase, so it must be pure, with no side effects.
4. After committing to the DOM, React calls `componentDidCatch(error, info)`; `info.componentStack` shows which component failed. That's where you report to your error tracker.
5. If there is **no** boundary, React unmounts **the whole tree** from the root. The user sees a blank page. React does this on purpose: showing a corrupted UI (say, a wrong account balance) is worse than showing nothing.

Why doesn't a boundary catch errors in event handlers or promises? Because those errors don't happen while React is rendering. When `onClick` runs, React isn't in the middle of building the tree; the error is just an exception (or a rejected promise) in an ordinary JavaScript function, and the current UI is still correct. So API errors in an `onClick` need their own `try/catch` and go into state, as in the example above. Some data-fetching libraries have an option to rethrow errors during render so a boundary catches them.

A boundary also doesn't catch errors in itself (an error in the fallback bubbles to the parent boundary) or during server-side rendering. Since React 19, `createRoot` also accepts `onCaughtError` and `onUncaughtError` options for central reporting. Place boundaries **by region**: one around the whole app, plus smaller ones around independent widgets, so one broken widget doesn't take down the page.
:::

```tsx
// apps/web/src/app/ErrorBoundary.tsx: class component (React has no hook equivalent)
import { Component, type ReactNode } from 'react'

type Props = { children: ReactNode; fallback?: ReactNode }
export class ErrorBoundary extends Component<Props, { hasError: boolean }> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true } // render phase: pure, no side effects
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    // commit phase: send to your error tracking service here
    console.error(error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? (
        <div role="alert">
          <p>Something went wrong on this part of the page.</p>
          <button onClick={() => this.setState({ hasError: false })}>Try again</button>
        </div>
      )
    }
    return this.props.children
  }
}
```

:::vi
## 11. Retry: khi nào, bao nhiêu lần, cách nhau bao lâu

Retry chỉ có ý nghĩa khi thỏa **cả hai** điều kiện: lỗi có khả năng **tạm thời**, và request **an toàn để lặp lại**. Sơ đồ dưới là cây quyết định.

- **Tạm thời**: lỗi mạng, timeout, `502`, `503`, `504`, `429`. Lỗi `400`, `403`, `404`, `409` là kết quả xác định; gửi lại y hệt sẽ nhận lại y hệt.
- **An toàn**: `GET`, `PUT`, `DELETE` theo ngữ nghĩa HTTP là idempotent; `POST` chỉ an toàn khi có idempotency key.

**Vì sao cần backoff tăng dần và jitter?** Giả sử server khựng 2 giây và 10.000 client cùng gặp lỗi một lúc. Nếu tất cả retry ngay, server vừa hồi phục lại nhận 10.000 request trong cùng một khoảnh khắc và sập tiếp. Backoff theo cấp số nhân (chờ 0,5s, 1s, 2s...) giãn các lần thử theo thời gian; **jitter** (chọn ngẫu nhiên trong khoảng `[0, delay]`) làm các client không còn retry đồng loạt. Với `429` và `503`, nếu server gửi header `Retry-After` thì tôn trọng giá trị đó thay vì tự tính.

Bảng dưới là một chuỗi retry ví dụ với base 500ms, tối đa 3 lần thử lại:
:::
:::en
## 11. Retries: when, how many, how far apart

A retry only makes sense when **both** conditions hold: the error is likely **temporary**, and the request is **safe to repeat**. The diagram below is the decision tree.

- **Temporary**: network errors, timeouts, `502`, `503`, `504`, `429`. `400`, `403`, `404`, `409` are definitive; sending the same request again gets the same answer.
- **Safe**: `GET`, `PUT`, `DELETE` are idempotent by HTTP semantics; a `POST` is only safe with an idempotency key.

**Why exponential backoff and jitter?** Suppose the server stalls for 2 seconds and 10,000 clients hit errors at once. If they all retry immediately, the freshly recovered server receives 10,000 requests in the same instant and falls over again. Exponential backoff (wait 0.5s, 1s, 2s...) spreads attempts over time; **jitter** (pick a random value in `[0, delay]`) stops clients from retrying in lockstep. For `429` and `503`, if the server sends a `Retry-After` header, honor it instead of computing your own delay.

The table below is an example retry sequence with a 500ms base and at most 3 retries:
:::

| Lần thử / Attempt | Kết quả / Result | Backoff cap | Chờ thực tế (full jitter) / Actual wait |
|---|---|---|---|
| 1 | `503` | 500 ms | random 0–500 ms, e.g. 310 ms |
| 2 | `TimeoutError` | 1000 ms | random 0–1000 ms, e.g. 720 ms |
| 3 | `503` with `Retry-After: 2` | (ignored) | 2000 ms from the header |
| 4 | `200` | | done |

```mermaid
flowchart TD
    E["Request failed"] --> A{"AbortError?"}
    A -->|"yes"| X["Stop silently"]
    A -->|"no"| T{"Temporary? network, timeout, 502, 503, 504, 429"}
    T -->|"no"| S["Show error, no retry"]
    T -->|"yes"| I{"Idempotent? GET, PUT, DELETE, or POST with key"}
    I -->|"no"| Q["Show ambiguous-outcome message, check status"]
    I -->|"yes"| L{"Attempts left?"}
    L -->|"no"| S
    L -->|"yes"| W["Wait: Retry-After, else backoff with jitter"]
    W --> R["Retry"]
```

```ts
// apps/web/src/lib/retry.ts
import { ApiError, NetworkError, RequestTimeoutError } from './http'

const RETRYABLE_STATUS = new Set([429, 502, 503, 504])

function isRetryable(err: unknown) {
  if (err instanceof NetworkError || err instanceof RequestTimeoutError) return true
  return err instanceof ApiError && RETRYABLE_STATUS.has(err.status)
}

// only wrap idempotent calls with this
export async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3, baseMs = 500): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (attempt >= maxRetries || !isRetryable(err)) throw err
      const cap = baseMs * 2 ** attempt
      const wait = Math.random() * cap // full jitter
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}
```

:::vi
## 12. Thực tế: theo dõi lỗi và nối hai đầu

- **`code` ổn định, `message` có thể đổi.** Frontend rẽ nhánh theo `code`. Danh sách `code` là một phần của [hợp đồng API](#/fullstack/junior/api-contract); đổi tên một `code` là breaking change.
- **Một ID xuyên suốt.** Request ID (hoặc trace ID theo chuẩn W3C Trace Context, header `traceparent`) được gắn vào log backend, header response và object lỗi ở frontend. Khi người dùng gửi ảnh chụp có "Ref: r_7f3", bạn tìm được ngay toàn bộ log của request đó (xem [logging](#/backend/junior/logging)).
- **Theo dõi lỗi ở cả hai phía**: gửi lỗi frontend (từ Error Boundary, `window.onerror`, sự kiện `unhandledrejection` của trình duyệt) và backend lên công cụ theo dõi lỗi. Lỗi frontend thường lộ ra những vấn đề backend không bao giờ thấy: CORS, mất mạng, proxy trả HTML.
- **Log đúng mức độ**: 4xx ở mức `info`/`warn`, 5xx ở mức `error` kèm stack. Cảnh báo dựa trên **tỉ lệ** 5xx, không dựa trên từng lỗi lẻ.
- **Không làm mất dữ liệu người dùng** khi lỗi: giữ nội dung form, cho phép gửi lại.
:::
:::en
## 12. In practice: tracking errors and connecting both ends

- **`code` is stable, `message` may change.** The frontend branches on `code`. The list of `code`s is part of the [API contract](#/fullstack/junior/api-contract); renaming a `code` is a breaking change.
- **One ID end to end.** A request ID (or a trace ID per W3C Trace Context, the `traceparent` header) goes into backend logs, the response header and the frontend error object. When a user sends a screenshot with "Ref: r_7f3", you find all logs for that request immediately (see [logging](#/backend/junior/logging)).
- **Track errors on both sides**: send frontend errors (from Error Boundaries, `window.onerror`, the browser's `unhandledrejection` event) and backend errors to an error tracker. Frontend errors often reveal problems the backend never sees: CORS, offline users, proxies returning HTML.
- **Log at the right level**: 4xx at `info`/`warn`, 5xx at `error` with the stack. Alert on the **rate** of 5xx, not on individual errors.
- **Don't lose user data** on errors: keep the form contents and allow resubmitting.
:::

:::vi
## 13. Lỗi hay gặp

- `catch (e) {}` rỗng: lỗi biến mất, không log, không báo người dùng.
- Không có `finally`, spinner quay mãi khi request lỗi.
- Trả `200` với `{ success: false }`, hoặc `500` cho mọi lỗi kể cả dữ liệu sai.
- Trả `err.message` hoặc stack trace của lỗi không lường trước ra ngoài.
- Để lỗi `23505` của database thành 500 thay vì dịch sang `409`.
- Frontend `res.json()` mà không kiểm tra `res.ok`, rồi dùng object lỗi như dữ liệu.
- Coi `TimeoutError` như `AbortError` nên timeout bị im lặng.
- Hiện thẳng thông điệp kỹ thuật như `ECONNREFUSED` hay `Unexpected token '<'` cho người dùng.
- Nghĩ Error Boundary bắt được lỗi trong `onClick` hay trong promise.
- Đặt error handler của Express trước các route, hoặc khai báo thiếu tham số thứ tư.
- Dùng handler `async` ở Express 4 mà không bọc, khiến request treo và process crash.
- Tự động retry `POST` không có idempotency key, tạo đơn hàng trùng; hoặc retry không có backoff, tự DDoS chính mình.
:::
:::en
## 13. Common mistakes

- Empty `catch (e) {}`: the error vanishes, unlogged and unreported.
- No `finally`, so the spinner spins forever when a request fails.
- Returning `200` with `{ success: false }`, or `500` for everything including bad input.
- Returning `err.message` or the stack trace of unexpected errors to the outside.
- Letting the database's `23505` become a 500 instead of translating it to `409`.
- Calling `res.json()` on the frontend without checking `res.ok`, then using the error object as data.
- Treating `TimeoutError` like `AbortError`, so timeouts are silent.
- Showing technical messages like `ECONNREFUSED` or `Unexpected token '<'` to users.
- Believing an Error Boundary catches errors in `onClick` or in promises.
- Registering the Express error handler before the routes, or declaring it without the fourth parameter.
- Using unwrapped `async` handlers on Express 4, so requests hang and the process crashes.
- Auto-retrying a `POST` without an idempotency key, creating duplicate orders; or retrying without backoff and DDoSing yourself.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Bạn thiết kế định dạng lỗi cho API thế nào? / How do you design an API's error format?</summary>

:::vi
Dùng đúng status code để phân loại, và một body thống nhất cho mọi endpoint, ví dụ `{ code, message, fieldErrors?, requestId }`. `code` là chuỗi ổn định để frontend rẽ nhánh, `message` là câu an toàn để hiển thị, `fieldErrors` cho lỗi validate theo từng trường, `requestId` để đối chiếu log. Có thể theo chuẩn Problem Details (RFC 9457). Lỗi 5xx chỉ trả thông điệp chung, chi tiết nằm trong log. Type của body nằm trong package dùng chung và được ghi vào hợp đồng API, nên đổi `code` là breaking change.
:::
:::en
Use the right status codes for classification and one consistent body for every endpoint, e.g. `{ code, message, fieldErrors?, requestId }`. `code` is a stable string the frontend branches on, `message` is safe display text, `fieldErrors` holds per-field validation errors, and `requestId` links to logs. You can follow Problem Details (RFC 9457). 5xx errors return only a generic message; details stay in the logs. The body type lives in a shared package and is documented in the API contract, so changing a `code` is a breaking change.
:::

</details>

<details>
<summary>Q2. Tổ chức xử lý lỗi trong Express thế nào, và vì sao error handler phải có bốn tham số? / How do you organize error handling in Express, and why must the error handler take four parameters?</summary>

:::vi
Tôi định nghĩa các error class kế thừa một `AppError` có `status` và `code`. Repository dịch các lỗi database đã biết, như mã `23505`, sang `ConflictError`; code nghiệp vụ chỉ việc `throw`. Cuối chuỗi middleware có một error handler: lỗi validate trả 400 kèm lỗi theo trường, `AppError` trả status và code của nó, còn lại log đầy đủ kèm `requestId` và trả 500 chung chung. Express nhận ra error handler bằng số tham số khai báo của hàm, nên phải có đủ `(err, req, res, next)`; khi `next(err)` được gọi, Express bỏ qua mọi middleware thường để tới handler đó. Ở Express 4, promise reject trong handler async không được chuyển tự động, phải bọc để gọi `next`; Express 5 làm việc này sẵn. Thêm handler cho `unhandledRejection` để log rồi cho process khởi động lại.
:::
:::en
I define error classes extending an `AppError` with `status` and `code`. The repository translates known database errors, such as code `23505`, into a `ConflictError`; business code just `throw`s. At the end of the chain there's one error handler: validation errors become 400 with field errors, `AppError`s return their status and code, and anything else is logged fully with the `requestId` and answered with a generic 500. Express recognizes an error handler by the function's declared parameter count, so it needs all of `(err, req, res, next)`; when `next(err)` is called, Express skips all regular middleware to reach it. On Express 4, rejected promises from async handlers aren't forwarded automatically, so I wrap them to call `next`; Express 5 does it built in. I also handle `unhandledRejection` to log and let the process restart.
:::

</details>

<details>
<summary>Q3. Error Boundary bắt được những lỗi nào và không bắt được lỗi nào? Vì sao? / What does an Error Boundary catch and not catch, and why?</summary>

:::vi
Nó bắt lỗi ném ra trong lúc render, trong lifecycle method và constructor của các component con. Khi đó React dừng render nhánh lỗi, tìm boundary gần nhất, gọi `getDerivedStateFromError` để render giao diện dự phòng, rồi gọi `componentDidCatch` sau khi commit để báo cáo. Không có boundary thì cả cây bị unmount. Nó không bắt lỗi trong event handler hay code bất đồng bộ, vì những lỗi đó xảy ra ngoài quá trình render: giao diện hiện tại vẫn đúng, đó chỉ là exception trong một hàm bình thường. Nó cũng không bắt lỗi khi render phía server và lỗi của chính nó. Vì vậy lỗi API trong `onClick` phải `try/catch` và đưa vào state.
:::
:::en
It catches errors thrown during rendering, in lifecycle methods and in constructors of its children. React then stops rendering the failing branch, finds the nearest boundary, calls `getDerivedStateFromError` to render the fallback, and calls `componentDidCatch` after commit for reporting. With no boundary, the whole tree unmounts. It doesn't catch errors in event handlers or async code, because those happen outside rendering: the current UI is still valid; it's just an exception in an ordinary function. It also doesn't catch server-side rendering errors or errors in itself. So API errors in an `onClick` need a `try/catch` and go into state.
:::

</details>

<details>
<summary>Q4. Đoạn code này có bug gì? / What's the bug in this code?</summary>

```ts
try {
  const res = await fetch('/api/report', { signal: AbortSignal.timeout(10_000) })
  setData(await res.json())
} catch (e) {
  if ((e as Error).name === 'AbortError') return
  setError('Network error')
}
```

:::vi
Có hai bug. Thứ nhất, không kiểm tra `res.ok`: nếu server trả 500 với body JSON lỗi, body đó bị đưa vào `data` như dữ liệu; nếu proxy trả HTML 502, `res.json()` ném `SyntaxError` và người dùng thấy "Network error" dù mạng không có vấn đề. Thứ hai, khi `AbortSignal.timeout` hết hạn, fetch reject với `DOMException` tên `TimeoutError`, không phải `AbortError`, nên ở đây timeout rơi vào nhánh "Network error", thông điệp sai. Nếu code được "sửa" thành bỏ qua mọi lỗi liên quan đến abort thì timeout lại bị im lặng. Cách đúng: kiểm tra `res.ok` và ném `ApiError`, chỉ bỏ qua `AbortError`, xử lý `TimeoutError` riêng với thông điệp "server phản hồi quá lâu".
:::
:::en
Two bugs. First, `res.ok` isn't checked: if the server returns a 500 with a JSON error body, that body lands in `data` as if it were data; if a proxy returns an HTML 502, `res.json()` throws a `SyntaxError` and the user sees "Network error" although the network is fine. Second, when `AbortSignal.timeout` expires, fetch rejects with a `DOMException` named `TimeoutError`, not `AbortError`, so here a timeout falls into the "Network error" branch with the wrong message. If someone "fixes" it by ignoring everything abort-related, timeouts become silent instead. Correct: check `res.ok` and throw an `ApiError`, ignore only `AbortError`, and handle `TimeoutError` separately with a "server took too long" message.
:::

</details>

<details>
<summary>Q5. Người dùng báo "app bị lỗi" khi thanh toán. Bạn lần theo lỗi từ UI đến server thế nào? / A user reports "the app broke" at checkout. How do you trace it from UI to server?</summary>

:::vi
Nếu giao diện hiện mã tham chiếu `requestId`, tôi dùng nó tìm ngay log của request đó ở server, xem stack trace và ngữ cảnh. Nếu không, tôi tìm trong công cụ theo dõi lỗi phía frontend theo user và thời gian, xem đó là lỗi mạng, timeout, lỗi HTTP với status nào, hay lỗi render. Từ request ID hoặc trace ID gắn trong lỗi frontend, tôi nối sang log backend và các dịch vụ phụ thuộc như cổng thanh toán. Riêng với thanh toán, tôi kiểm tra kết cục mập mờ: client timeout nhưng server có thể đã trừ tiền, nên xem trạng thái đơn và idempotency key. Sau khi sửa, tôi xem vì sao lỗi không được phát hiện sớm hơn, có thể thêm cảnh báo theo tỉ lệ lỗi.
:::
:::en
If the UI showed a `requestId` reference, I use it to find that request's server logs, with the stack trace and context. If not, I search the frontend error tracker by user and time to see whether it was a network error, a timeout, an HTTP error with which status, or a render error. From the request ID or trace ID attached to the frontend error, I follow it to backend logs and dependencies like the payment gateway. For payments specifically, I check for an ambiguous outcome: the client timed out but the server may have charged, so I look at the order status and idempotency key. After fixing it, I look at why it wasn't detected earlier and maybe add an error-rate alert.
:::

</details>

<details>
<summary>Q6. Khi nào frontend nên tự động retry một request lỗi? / When should the frontend automatically retry a failed request?</summary>

:::vi
Chỉ khi lỗi có khả năng tạm thời và request an toàn để lặp lại. Tạm thời là lỗi mạng, timeout, `502`, `503`, `504`, hoặc `429` thì chờ theo `Retry-After`. An toàn là request idempotent như GET, PUT, DELETE, hoặc POST có idempotency key. Retry với số lần giới hạn, backoff theo cấp số nhân và jitter, để hàng nghìn client không cùng retry một lúc làm server vừa hồi phục sập lại. Không retry `400`, `401` (trừ luồng refresh token), `403`, `404`, `409` vì gửi lại cũng cho kết quả như cũ. Không bao giờ retry khi người dùng chủ động hủy (`AbortError`).
:::
:::en
Only when the error is likely temporary and the request is safe to repeat. Temporary means network errors, timeouts, `502`, `503`, `504`, or `429` with a wait per `Retry-After`. Safe means idempotent requests like GET, PUT, DELETE, or a POST with an idempotency key. Retry a limited number of times with exponential backoff and jitter, so thousands of clients don't retry at once and knock the freshly recovered server over again. Don't retry `400`, `401` (except the token refresh flow), `403`, `404` or `409`, since resending gives the same result. Never retry a deliberate cancellation (`AbortError`).
:::

</details>

:::vi
## 15. Tóm tắt

- Lỗi là một hành trình qua nhiều tầng; mỗi tầng phải **dịch** lỗi sang ngôn ngữ của tầng trên: mã database → lỗi nghiệp vụ → HTTP → object lỗi có kiểu → state giao diện.
- Phân loại: dự kiến được (4xx, thông điệp cụ thể, không log mức error) và không lường trước (5xx, log đầy đủ, thông điệp chung). Lỗi chưa phân loại mặc định là 500.
- Express: một error handler bốn tham số đặt cuối; Express 4 phải bọc handler async, Express 5 tự chuyển promise reject tới `next`.
- Frontend: `fetch` chỉ reject khi lỗi mạng hoặc bị hủy; phải tự kiểm tra `res.ok`, parse body an toàn, và tách `AbortError` (bỏ qua) khỏi `TimeoutError` (báo lỗi).
- Timeout tầng trong ngắn hơn tầng ngoài; với thao tác không idempotent, timeout là kết cục mập mờ, cần idempotency key.
- Error Boundary chỉ bắt lỗi trong lúc render; lỗi trong event handler và async phải tự đưa vào state, và `finally` đảm bảo luôn thoát khỏi loading.
- Retry chỉ với lỗi tạm thời và request idempotent, có backoff và jitter; nối hai đầu bằng một request ID.
:::
:::en
## 15. Summary

- An error is a journey through many layers; each layer must **translate** it for the one above: database code → business error → HTTP → typed error object → UI state.
- Classify: expected (4xx, specific messages, not logged as errors) vs unexpected (5xx, full logs, generic messages). Unclassified errors default to 500.
- Express: one four-parameter error handler, registered last; Express 4 needs wrapped async handlers, Express 5 forwards rejected promises to `next` itself.
- Frontend: `fetch` only rejects on network failure or abort; check `res.ok` yourself, parse bodies safely, and separate `AbortError` (ignore) from `TimeoutError` (report).
- Inner timeouts shorter than outer ones; for non-idempotent actions a timeout is an ambiguous outcome that needs an idempotency key.
- Error Boundaries only catch render errors; event handler and async errors must go into state, and `finally` guarantees you always leave loading.
- Retry only temporary errors on idempotent requests, with backoff and jitter; connect both ends with one request ID.
:::
