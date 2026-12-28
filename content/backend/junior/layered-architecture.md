---
title_vi: Kiến trúc phân lớp và dependency injection
title_en: Layered architecture and dependency injection
summary_vi: "Vì sao code backend nên chia thành controller, service, repository; một request thực sự đi qua các lớp thế nào; dữ liệu và lỗi đi qua ranh giới ra sao; dependency injection là gì, composition root lắp ráp object graph theo thứ tự nào, DI container như NestJS resolve dependency bên trong ra sao, và vì sao service singleton phải stateless."
summary_en: "Why backend code is split into controllers, services and repositories; how a request actually travels through the layers; how data and errors cross the boundaries; what dependency injection is, in what order a composition root builds the object graph, how a DI container like NestJS resolves dependencies internally, and why singleton services must be stateless."
tags: architecture, dependency-injection, nestjs, design, backend, interview
---

:::vi
## 1. Vấn đề: "fat controller"

Code backend mới viết thường trông như đoạn code dưới đây: một route handler vừa đọc `req.body`, vừa validate, vừa viết SQL, vừa kiểm tra quyền, vừa đổi trạng thái, vừa gửi email, vừa format response. Lúc đầu viết rất nhanh, nhưng khi project lớn dần thì các vấn đề xuất hiện:

- **Logic bị lặp lại.** Hủy đơn hàng có ở API web, ở API cho app mobile, ở job tự hủy đơn quá hạn, ở trang admin. Mỗi nơi copy một bản. Đến khi thêm quy tắc "đơn đã đóng gói thì không được hủy", bạn phải sửa bốn chỗ và gần như chắc chắn quên một chỗ.
- **Không test được logic riêng lẻ.** Muốn kiểm tra quy tắc "chỉ chủ đơn mới được hủy", bạn phải dựng server HTTP, có database thật với dữ liệu mẫu, và cấu hình email giả. Test chậm, dễ vỡ, nên rốt cuộc không ai viết.
- **Khó thay đổi.** Đổi từ MySQL sang PostgreSQL, hay đổi nhà cung cấp email, phải sửa ở mọi handler có chứa SQL hoặc lời gọi email.
- **Khó đọc.** Một hàm 300 dòng trộn lẫn ba loại suy nghĩ khác nhau: chuyện HTTP (status code, header), chuyện nghiệp vụ (ai được làm gì), chuyện lưu trữ (bảng nào, cột nào).

Gốc rễ của cả bốn vấn đề là **một đoạn code mang nhiều lý do để thay đổi**. Đổi format response, đổi quy tắc nghiệp vụ, đổi database: cả ba đều chạm vào cùng một hàm.

**Kiến trúc phân lớp** (layered architecture) giải quyết bằng cách chia code theo **trách nhiệm**. Mỗi lớp chỉ lo một loại việc và chỉ có một lý do để thay đổi. Đây là bước tiến hóa tự nhiên từ [MVC](#/backend/fresher/mvc): phần "Model" của MVC được tách tiếp thành service (nghiệp vụ) và repository (truy cập dữ liệu).
:::
:::en
## 1. The problem: the "fat controller"

Early backend code often looks like the snippet below: one route handler reads `req.body`, validates, writes SQL, checks permissions, changes state, sends email and formats the response. It's very quick to write at first, but as the project grows the problems show up:

- **Logic gets duplicated.** Cancelling an order exists in the web API, the mobile app's API, a job that auto-cancels stale orders, and the admin panel. Each has its own copy. When you add the rule "packed orders can't be cancelled", you must edit four places and you will almost certainly forget one.
- **Logic can't be tested in isolation.** To check the rule "only the owner can cancel", you need an HTTP server, a real database with seed data, and a fake email setup. Tests are slow and brittle, so in the end nobody writes them.
- **Change is hard.** Switching from MySQL to PostgreSQL, or changing email providers, means editing every handler that contains SQL or email calls.
- **Hard to read.** A 300-line function mixes three different kinds of thinking: HTTP concerns (status codes, headers), business concerns (who may do what), and storage concerns (which table, which column).

The root of all four problems is **one piece of code having many reasons to change**. Changing the response format, changing a business rule, changing the database: all three touch the same function.

**Layered architecture** fixes this by splitting code by **responsibility**. Each layer handles one kind of concern and has one reason to change. It's the natural evolution of [MVC](#/backend/fresher/mvc): MVC's "Model" is split further into services (business logic) and repositories (data access).
:::

```ts
// ❌ A fat controller: HTTP, business rules, SQL and email in one function
app.post('/api/orders/:id/cancel', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'invalid id' })

  const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [id])
  const order = rows[0]
  if (!order) return res.status(404).json({ error: 'not found' })
  if (order.user_id !== req.user.id) return res.status(403).json({ error: 'forbidden' })
  if (order.status === 'shipped') return res.status(409).json({ error: 'already shipped' })

  await pool.query("UPDATE orders SET status = 'cancelled' WHERE id = $1", [id])
  await ses.sendEmail({ to: order.email, subject: 'Order cancelled' })
  res.status(204).end()
})
```

:::vi
## 2. Ba lớp phổ biến và trách nhiệm của từng lớp

**1. Controller (presentation / API layer)**: lo chuyện **giao tiếp HTTP**.
- Đọc và validate input (params, query, body), lấy thông tin user mà middleware xác thực đã gắn vào request.
- Chuyển input thành tham số thuần (số, chuỗi, object) rồi gọi service.
- Chuyển kết quả của service thành response với status code và format phù hợp.
- **Không** chứa quy tắc nghiệp vụ, **không** viết SQL.

**2. Service (business / application layer)**: lo chuyện **nghiệp vụ**.
- Chứa quy tắc: "không đặt hàng khi hết hàng", "khách VIP giảm 10%", "chỉ chủ đơn mới được hủy".
- Điều phối nhiều repository và dịch vụ ngoài (email, thanh toán), quản lý transaction.
- **Không biết gì về HTTP**: không nhận `req`, không trả `res`, không biết status code. Nhờ vậy cùng một service dùng được cho REST API, GraphQL, CLI, background job.

**3. Repository (data access layer)**: lo chuyện **lưu trữ dữ liệu**.
- Đóng gói câu SQL hoặc lời gọi ORM sau các hàm có tên theo ý nghĩa: `findById`, `findByEmail`, `save`.
- Chuyển dòng dữ liệu của database (cột `user_id`, kiểu `timestamptz`) thành object mà phần còn lại của ứng dụng dùng (`userId`, `Date`).
- **Không** chứa quy tắc nghiệp vụ.

**Quy tắc phụ thuộc:** lớp trên gọi lớp dưới, **không có chiều ngược lại**. Controller → Service → Repository → Database. Repository không gọi service; service không import Express.

Vì sao quy tắc một chiều quan trọng? Vì nó quyết định **thay đổi lan đi đâu**. Nếu service import Express, thì nâng cấp Express hay thêm GraphQL đều có thể làm vỡ service. Nếu chỉ controller biết HTTP, thì thay đổi về HTTP dừng lại ở controller. Mỗi lớp là một bức tường chắn thay đổi: lớp dưới thay đổi cách cài đặt mà giữ nguyên chữ ký hàm thì lớp trên không cần biết.

Sơ đồ dưới đây cho thấy mỗi lớp nhận gì, trả gì, và mũi tên phụ thuộc chỉ đi xuống. Để ý background job và CLI cũng gọi thẳng vào service: đó chính là lợi ích của việc service không biết HTTP.
:::
:::en
## 2. The three common layers and what each owns

**1. Controller (presentation / API layer)**: owns **HTTP communication**.
- Reads and validates input (params, query, body), and gets the user that the auth middleware attached to the request.
- Turns input into plain arguments (numbers, strings, objects) and calls the service.
- Turns the service's result into a response with the right status code and format.
- Contains **no** business rules and **no** SQL.

**2. Service (business / application layer)**: owns **business logic**.
- Holds rules: "no orders when out of stock", "VIP customers get 10% off", "only the order's owner can cancel it".
- Orchestrates repositories and external services (email, payments), and manages transactions.
- **Knows nothing about HTTP**: takes no `req`, returns no `res`, knows no status codes. So the same service works for REST, GraphQL, a CLI or a background job.

**3. Repository (data access layer)**: owns **data storage**.
- Hides SQL or ORM calls behind meaningfully named methods: `findById`, `findByEmail`, `save`.
- Converts database rows (a `user_id` column, a `timestamptz` type) into the objects the rest of the app uses (`userId`, `Date`).
- Contains **no** business rules.

**Dependency rule:** upper layers call lower layers, **never the reverse**. Controller → Service → Repository → Database. Repositories don't call services; services don't import Express.

Why does the one-way rule matter? Because it decides **where change spreads**. If the service imports Express, then upgrading Express or adding GraphQL can break the service. If only the controller knows HTTP, HTTP changes stop at the controller. Each layer is a wall against change: if a lower layer changes its implementation but keeps its method signatures, the layer above doesn't need to know.

The diagram below shows what each layer takes and returns, and that dependency arrows only point down. Note that a background job and a CLI also call the service directly: that's the payoff of a service that doesn't know HTTP.
:::

```mermaid
flowchart TD
    HTTP["HTTP request"] --> C["Controller: parse, validate, map to response"]
    JOB["Background job"] --> S
    CLI["CLI command"] --> S
    C -- "plain args: orderId, userId" --> S["Service: business rules, transactions"]
    S -- "findById, updateStatus" --> R["Repository: SQL or ORM"]
    S -- "orderCancelled" --> N["Notifier: email client"]
    R --> DB[("PostgreSQL")]
    N --> EXT["Email provider API"]
```

:::vi
## 3. Một request thực sự đi qua các lớp thế nào

Lấy request `POST /api/orders/42/cancel` của user có id 7. Đây là những gì xảy ra theo đúng thứ tự:

1. **Express nhận request** và chạy chuỗi middleware. Middleware `authenticate` đọc token, kiểm tra, rồi gắn `req.user = { id: 7 }`. Nếu token sai, chuỗi dừng ở đây với 401 và controller không bao giờ chạy.
2. **Controller chạy.** Nó đọc `req.params.id` (đang là **chuỗi** `"42"`, vì mọi thứ trong URL đều là chuỗi), chuyển thành số 42 và kiểm tra là số nguyên hợp lệ. Input sai thì trả 400 ngay, không làm phiền service.
3. **Controller gọi `service.cancel(42, 7)`.** Từ điểm này trở xuống, không còn khái niệm request, header hay status code. Chỉ còn hai con số.
4. **Service gọi `orders.findById(42)`.** Nó không biết dữ liệu nằm ở PostgreSQL, MongoDB hay trong bộ nhớ.
5. **Repository chạy SQL** `SELECT ... WHERE id = $1`, nhận về dòng `{ id: 42, user_id: 7, status: 'paid' }`, và chuyển thành object `{ id: 42, userId: 7, status: 'paid' }`.
6. **Service áp dụng quy tắc** lần lượt: đơn có tồn tại không, có phải của user 7 không, đã giao chưa. Cả ba qua.
7. **Service ra lệnh ghi**: `orders.updateStatus(42, 'cancelled')`, rồi `notifier.orderCancelled(order)`.
8. **Service return** (không có giá trị). Controller nhận được "thành công" và chọn status **204 No Content**.

Bảng dưới cho thấy dữ liệu ở mỗi bước trông như thế nào. Điểm cần nhìn: mỗi lớp nói một "ngôn ngữ" riêng, và việc dịch giữa các ngôn ngữ xảy ra đúng ở ranh giới.

| Bước | Lớp | Dữ liệu đang cầm |
|---|---|---|
| 1 | Middleware | `req.headers.authorization` → `req.user = { id: 7 }` |
| 2 | Controller | `req.params.id = "42"` (chuỗi) → `42` (số) |
| 3 | Controller → Service | `cancel(42, 7)`: chỉ còn tham số thuần |
| 5 | Repository | dòng DB `{ user_id: 7, status: 'paid' }` → `Order { userId: 7, status: 'paid' }` |
| 6 | Service | quyết định nghiệp vụ: được hủy |
| 7 | Repository | `UPDATE orders SET status = 'cancelled' ...` |
| 8 | Controller | `undefined` → `204 No Content` |

Nếu ở bước 6 đơn hàng đã giao, service **ném** `ConflictError`. Lỗi đó bay ngược lên qua controller (controller không bắt) tới **error middleware**, nơi duy nhất biết rằng `ConflictError` nghĩa là HTTP 409. Phần 5 sẽ đi sâu vào đường đi của lỗi.
:::
:::en
## 3. How a request actually travels through the layers

Take a `POST /api/orders/42/cancel` request from user 7. Here is what happens, in order:

1. **Express receives the request** and runs the middleware chain. The `authenticate` middleware reads the token, verifies it, and sets `req.user = { id: 7 }`. If the token is bad, the chain stops here with a 401 and the controller never runs.
2. **The controller runs.** It reads `req.params.id` (a **string** `"42"`, since everything in a URL is a string), converts it to the number 42 and checks that it's a valid integer. Bad input gets a 400 immediately without bothering the service.
3. **The controller calls `service.cancel(42, 7)`.** From here down there's no notion of request, header or status code. Just two numbers.
4. **The service calls `orders.findById(42)`.** It doesn't know whether the data lives in PostgreSQL, MongoDB or memory.
5. **The repository runs SQL** `SELECT ... WHERE id = $1`, gets back the row `{ id: 42, user_id: 7, status: 'paid' }`, and converts it into the object `{ id: 42, userId: 7, status: 'paid' }`.
6. **The service applies its rules** in turn: does the order exist, does it belong to user 7, has it shipped. All three pass.
7. **The service issues the writes**: `orders.updateStatus(42, 'cancelled')`, then `notifier.orderCancelled(order)`.
8. **The service returns** (no value). The controller sees "success" and picks status **204 No Content**.

The table below shows what the data looks like at each step. The point to notice: each layer speaks its own "language", and translation between languages happens exactly at the boundaries.

| Step | Layer | Data in hand |
|---|---|---|
| 1 | Middleware | `req.headers.authorization` → `req.user = { id: 7 }` |
| 2 | Controller | `req.params.id = "42"` (string) → `42` (number) |
| 3 | Controller → Service | `cancel(42, 7)`: only plain arguments remain |
| 5 | Repository | DB row `{ user_id: 7, status: 'paid' }` → `Order { userId: 7, status: 'paid' }` |
| 6 | Service | business decision: cancellable |
| 7 | Repository | `UPDATE orders SET status = 'cancelled' ...` |
| 8 | Controller | `undefined` → `204 No Content` |

If at step 6 the order had already shipped, the service **throws** a `ConflictError`. That error flies back up through the controller (which doesn't catch it) to the **error middleware**, the only place that knows `ConflictError` means HTTP 409. Section 5 looks closely at how errors travel.
:::

```mermaid
sequenceDiagram
    participant E as Express
    participant A as Auth middleware
    participant C as OrderController
    participant S as OrderService
    participant R as OrderRepository
    participant D as PostgreSQL
    E->>A: POST /api/orders/42/cancel
    A->>C: req.user set to id 7
    C->>C: parse "42" into 42
    C->>S: cancel(42, 7)
    S->>R: findById(42)
    R->>D: SELECT by id
    D-->>R: row with user_id 7, status paid
    R-->>S: Order object
    S->>S: check exists, owner, not shipped
    S->>R: updateStatus(42, cancelled)
    R->>D: UPDATE orders
    S-->>C: returns
    C-->>E: 204 No Content
```

:::vi
## 4. Ví dụ: tách endpoint ở trên thành ba lớp

Đây là cùng chức năng với fat controller ở phần 1, sau khi tách. Đọc từ dưới lên: repository chỉ biết SQL, service chỉ biết quy tắc, controller chỉ biết HTTP.

Có hai chi tiết thiết kế đáng chú ý. Thứ nhất, repository được khai báo bằng một **interface** (`OrderRepository`) và một class cài đặt (`PgOrderRepository`). Service chỉ nhắc đến interface. Thứ hai, service ném các **lỗi nghiệp vụ** có tên rõ ràng (`NotFoundError`, `ForbiddenError`, `ConflictError`) thay vì chọn status code.
:::
:::en
## 4. Example: splitting the endpoint above into three layers

This is the same feature as the fat controller in section 1, after the split. Read it bottom-up: the repository only knows SQL, the service only knows rules, the controller only knows HTTP.

Two design details are worth noticing. First, the repository is declared as an **interface** (`OrderRepository`) plus an implementing class (`PgOrderRepository`). The service only mentions the interface. Second, the service throws named **domain errors** (`NotFoundError`, `ForbiddenError`, `ConflictError`) instead of choosing status codes.
:::

```ts
// order.repository.ts: data access only
export interface OrderRepository {
  findById(id: number): Promise<Order | null>
  updateStatus(id: number, status: OrderStatus): Promise<void>
}

export class PgOrderRepository implements OrderRepository {
  constructor(private db: Pool) {}

  async findById(id: number): Promise<Order | null> {
    const { rows } = await this.db.query(
      'SELECT id, user_id, email, status FROM orders WHERE id = $1',
      [id],
    )
    if (!rows[0]) return null
    const r = rows[0]
    // translate the DB row shape into the app's Order shape
    return { id: r.id, userId: r.user_id, email: r.email, status: r.status }
  }

  async updateStatus(id: number, status: OrderStatus): Promise<void> {
    await this.db.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [id, status])
  }
}
```

```ts
// order.service.ts: business rules, no HTTP
export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}
export class ConflictError extends Error {}

export interface Notifier {
  orderCancelled(order: Order): Promise<void>
}

export class OrderService {
  constructor(private orders: OrderRepository, private notifier: Notifier) {}

  async cancel(orderId: number, userId: number): Promise<void> {
    const order = await this.orders.findById(orderId)
    if (!order) throw new NotFoundError('order not found')
    if (order.userId !== userId) throw new ForbiddenError('not your order')
    if (order.status === 'shipped') throw new ConflictError('shipped orders cannot be cancelled')

    await this.orders.updateStatus(orderId, 'cancelled')
    await this.notifier.orderCancelled(order)
  }
}
```

```ts
// order.controller.ts: HTTP in, HTTP out
export class OrderController {
  constructor(private service: OrderService) {}

  // arrow function so `this` stays bound when Express calls it
  cancel = async (req: Request, res: Response) => {
    const id = Number(req.params.id)
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid id' })

    await this.service.cancel(id, req.user.id)
    res.status(204).end()
  }
}
```

:::vi
Một chi tiết nhỏ nhưng hay gây bug: `cancel` trong controller được viết dạng **arrow function** gán vào thuộc tính. Khi bạn truyền `orderController.cancel` cho Express, Express gọi nó như một hàm rời, không qua object. Nếu viết dạng method thường, `this` bên trong sẽ là `undefined` và `this.service` ném lỗi. Arrow function giữ `this` của lúc tạo object.
:::
:::en
A small detail that often causes bugs: the controller's `cancel` is an **arrow function** assigned to a property. When you pass `orderController.cancel` to Express, Express calls it as a detached function, not through the object. With a regular method, `this` inside would be `undefined` and `this.service` would throw. An arrow function keeps the `this` from when the object was created.
:::

:::vi
## 5. Lỗi đi qua các lớp như thế nào

Đây là phần nhiều người làm sai nhất khi mới chia lớp. Câu hỏi: ai quyết định status code?

**Nguyên tắc:** service mô tả **điều gì đã xảy ra** theo ngôn ngữ nghiệp vụ ("không tìm thấy", "không phải của bạn", "xung đột trạng thái"). Việc dịch sang HTTP là chuyện của tầng HTTP, và nên làm ở **một chỗ duy nhất**: error middleware.

Cơ chế từng bước khi service ném `ConflictError`:

1. Trong `service.cancel`, dòng `throw new ConflictError(...)` chạy. Vì `cancel` là hàm `async`, việc ném lỗi biến thành **Promise bị reject**.
2. Trong controller, `await this.service.cancel(...)` nhận Promise bị reject, nên chính dòng `await` đó ném lỗi lại. Controller không có `try/catch`, nên hàm `cancel` của controller cũng trả về Promise bị reject. Dòng `res.status(204)` không bao giờ chạy.
3. **Express 5** tự bắt Promise bị reject của handler và gọi `next(err)`. Với **Express 4**, Express không tự làm việc này: Promise bị reject sẽ thành unhandled rejection và request treo cho tới timeout. Phải bọc handler bằng hàm wrapper gọi `.catch(next)`, hoặc dùng thư viện như `express-async-errors`.
4. `next(err)` khiến Express bỏ qua mọi middleware thường còn lại và nhảy tới middleware có **bốn tham số** `(err, req, res, next)`. Express nhận diện error middleware chính bằng số tham số đó.
5. Error middleware kiểm tra `err instanceof ConflictError` và trả 409. Lỗi không nhận ra (bug, database sập) được log đầy đủ và trả 500 với thông điệp chung chung, không để lộ chi tiết nội bộ.

Vì sao không để service ném lỗi kèm status code (`throw new HttpError(409, ...)`)? Vì khi cùng service đó được gọi từ một background job, "409" không có nghĩa gì cả. Job cần biết "đơn đã giao" để bỏ qua, chứ không cần biết mã HTTP. Lỗi nghiệp vụ có tên thì mọi nơi gọi đều hiểu được và tự dịch theo cách của mình.

Sơ đồ dưới đây vẽ đường đi đó. Xem thêm chi tiết về thiết kế lỗi ở [Validate dữ liệu và xử lý lỗi](#/backend/junior/validation-errors).
:::
:::en
## 5. How errors travel through the layers

This is the part people most often get wrong when they first split into layers. The question: who decides the status code?

**The principle:** the service describes **what happened** in business terms ("not found", "not yours", "state conflict"). Translating that into HTTP is the HTTP layer's job, and it should happen in **one place**: the error middleware.

The mechanism, step by step, when the service throws `ConflictError`:

1. Inside `service.cancel`, the line `throw new ConflictError(...)` runs. Because `cancel` is `async`, the throw becomes a **rejected Promise**.
2. In the controller, `await this.service.cancel(...)` receives the rejected Promise, so that `await` line rethrows. The controller has no `try/catch`, so the controller's `cancel` also returns a rejected Promise. The `res.status(204)` line never runs.
3. **Express 5** catches a handler's rejected Promise and calls `next(err)` for you. **Express 4** doesn't: the rejection becomes an unhandled rejection and the request hangs until it times out. You must wrap handlers in a function that calls `.catch(next)`, or use a library such as `express-async-errors`.
4. `next(err)` makes Express skip every remaining normal middleware and jump to a middleware with **four parameters** `(err, req, res, next)`. Express recognizes error middleware by that parameter count.
5. The error middleware checks `err instanceof ConflictError` and returns 409. Unrecognized errors (bugs, a database outage) are logged in full and answered with a generic 500, without leaking internal details.

Why not have the service throw errors carrying a status code (`throw new HttpError(409, ...)`)? Because when the same service is called from a background job, "409" means nothing. The job needs to know "the order already shipped" so it can skip it, not an HTTP code. Named domain errors are understood by every caller, and each caller translates them its own way.

The diagram below traces that path. See [Input validation and error handling](#/backend/junior/validation-errors) for error design in more depth.
:::

```mermaid
flowchart TD
    S["Service throws ConflictError"] --> P["async function: rejected Promise"]
    P --> C["Controller: await rethrows, no catch"]
    C --> X{"Express version"}
    X -- "Express 5" --> N["next(err) called automatically"]
    X -- "Express 4" --> W["needs wrapper calling catch(next)"]
    W --> N
    N --> M["Error middleware (err, req, res, next)"]
    M --> K{"Known domain error?"}
    K -- "ConflictError" --> R409["409 with message"]
    K -- "NotFoundError" --> R404["404 with message"]
    K -- "unknown" --> R500["log full error, 500 generic"]
```

```ts
// One central mapping from domain errors to HTTP, for every route
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof NotFoundError) return res.status(404).json({ error: err.message })
  if (err instanceof ForbiddenError) return res.status(403).json({ error: err.message })
  if (err instanceof ConflictError) return res.status(409).json({ error: err.message })
  logger.error({ err }, 'unhandled error')
  res.status(500).json({ error: 'internal error' })
})

// Express 4 only: forward async rejections to next()
const asyncHandler =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next)
```

:::vi
## 6. Dependency injection (DI): cơ chế cốt lõi

Để ý: `OrderService` **không tự tạo** repository hay notifier. Nó **nhận chúng qua constructor**. Đó là **dependency injection**: một đối tượng không tự khởi tạo những thứ nó phụ thuộc vào (dependency), mà được **truyền vào từ bên ngoài**.

So sánh hai cách viết:

- **Không có DI:** trong file service viết `import { pool } from './db'` rồi dùng trực tiếp. Ngay khi file được import, nó kéo theo kết nối database thật. Service bị **dính chặt** vào PostgreSQL; muốn test phải có database, hoặc phải dùng trò mock cả module (`jest.mock('./db')`), vốn phụ thuộc vào đường dẫn file và dễ vỡ khi đổi cấu trúc thư mục.
- **Có DI:** service chỉ biết **interface** `OrderRepository`: "một thứ có `findById` và `updateStatus`". Production truyền `PgOrderRepository`; test truyền một fake lưu trong bộ nhớ. Service không thay đổi một dòng nào.

**Dependency Inversion.** DI là cách phổ biến nhất để thực hiện nguyên tắc **Dependency Inversion** (chữ D trong [SOLID](#/cs-foundations/junior/solid)): module cấp cao (nghiệp vụ) không phụ thuộc vào module cấp thấp (database), mà cả hai cùng phụ thuộc vào **abstraction** (interface). "Đảo ngược" ở đây nghĩa là gì? Không có DI, mũi tên import đi từ service xuống code PostgreSQL. Có DI, interface `OrderRepository` thuộc về phía service (service định nghĩa nó cần gì), và `PgOrderRepository` phải **import interface đó để cài đặt**. Mũi tên phụ thuộc ở mức mã nguồn bị đảo: code database giờ phụ thuộc vào thứ do tầng nghiệp vụ định nghĩa, trong khi lúc chạy, service vẫn gọi xuống database như cũ.

Sơ đồ dưới đây so sánh hai hướng mũi tên. Hãy nhìn vào việc mũi tên từ `PgOrderRepository` đi **lên** tới interface.

**TypeScript làm việc này thế nào?** TypeScript dùng **structural typing**: một object được coi là `OrderRepository` nếu nó có đủ các method đúng kiểu, không cần khai báo `implements`. Vì vậy một object literal `{ findById: async () => ..., updateStatus: async () => {} }` trong test được chấp nhận ngay. Cần nhớ: interface chỉ tồn tại lúc biên dịch và **biến mất hoàn toàn khi chạy**. Chi tiết này quan trọng khi nói về DI container ở phần 8.

**Ba kiểu inject:**
- Qua **constructor**: phổ biến nhất và nên dùng. Dependency bắt buộc phải có ngay khi object được tạo, nên không bao giờ có trạng thái "object đã tạo nhưng thiếu dependency". Có thể đánh dấu `readonly` để không ai thay giữa chừng.
- Qua **setter/property**: cho dependency tùy chọn. Nhược điểm: object có thể bị dùng trước khi được gán.
- Qua **tham số hàm**: khi dependency thay đổi theo từng lần gọi, ví dụ truyền transaction `tx` vào hàm repository (xem phần 10).

**Lợi ích:**
- **Dễ test:** thay dependency bằng stub, mock hoặc fake. Xem [Unit test và integration test](#/backend/junior/backend-testing).
- **Dễ thay thế:** đổi nhà cung cấp email chỉ cần viết class mới cài đặt interface `Notifier` và đổi một dòng ở composition root.
- **Phụ thuộc rõ ràng:** nhìn constructor là biết class cần gì. Constructor có 8 tham số là tín hiệu class đang làm quá nhiều việc, nên tách ra.
:::
:::en
## 6. Dependency injection (DI): the core mechanism

Notice that `OrderService` **doesn't create** its repository or notifier. It **receives them through the constructor**. That's **dependency injection**: an object doesn't instantiate the things it depends on (its dependencies); they are **passed in from outside**.

Compare the two styles:

- **Without DI:** the service file does `import { pool } from './db'` and uses it directly. As soon as the file is imported, it drags in a real database connection. The service is **welded** to PostgreSQL; testing needs a database, or whole-module mocking tricks (`jest.mock('./db')`), which depend on file paths and break easily when folders move.
- **With DI:** the service only knows the `OrderRepository` **interface**: "something with `findById` and `updateStatus`". Production passes `PgOrderRepository`; tests pass an in-memory fake. Not a single line of the service changes.

**Dependency Inversion.** DI is the most common way to apply the **Dependency Inversion** principle (the D in [SOLID](#/cs-foundations/junior/solid)): high-level modules (business logic) don't depend on low-level modules (the database); both depend on an **abstraction** (an interface). What is "inverted"? Without DI, the import arrow points from the service down to PostgreSQL code. With DI, the `OrderRepository` interface belongs to the service side (the service defines what it needs), and `PgOrderRepository` must **import that interface to implement it**. The source-code dependency arrow is reversed: database code now depends on something the business layer defines, while at runtime the service still calls down into the database as before.

The diagram below compares the two arrow directions. Look at how the arrow from `PgOrderRepository` points **up** to the interface.

**How does TypeScript handle this?** TypeScript uses **structural typing**: an object counts as an `OrderRepository` if it has all the methods with matching types, no `implements` needed. So an object literal `{ findById: async () => ..., updateStatus: async () => {} }` in a test is accepted as is. Keep in mind: interfaces exist only at compile time and **vanish completely at runtime**. That detail matters when we get to DI containers in section 8.

**Three injection styles:**
- **Constructor**: the most common and preferred. Required dependencies must be present when the object is created, so there's never an "object created but missing a dependency" state. You can mark them `readonly` so nobody swaps them midway.
- **Setter/property**: for optional dependencies. Downside: the object can be used before the setter is called.
- **Method parameter**: when the dependency changes per call, e.g. passing a transaction `tx` into a repository method (see section 10).

**Benefits:**
- **Testability:** swap dependencies for stubs, mocks or fakes. See [Unit and integration testing](#/backend/junior/backend-testing).
- **Replaceability:** changing email providers just means a new class implementing `Notifier` and one changed line in the composition root.
- **Explicit dependencies:** the constructor tells you what a class needs. Eight constructor parameters is a signal the class does too much and should be split.
:::

```mermaid
flowchart LR
    subgraph Without["Without DI"]
        S1["OrderService"] -- "imports" --> P1["pg Pool (concrete)"]
    end
    subgraph With["With DI"]
        S2["OrderService"] -- "depends on" --> I["OrderRepository interface"]
        PG["PgOrderRepository"] -- "implements" --> I
        FK["InMemoryOrderRepository (tests)"] -- "implements" --> I
    end
```

:::vi
## 7. Composition root: ai tạo object, theo thứ tự nào

Nếu không class nào tự tạo dependency, thì ai tạo? Câu trả lời là **composition root**: một chỗ duy nhất, thường ở điểm khởi động ứng dụng (`main.ts`), tạo mọi object và nối chúng lại. Toàn bộ các object và quan hệ giữa chúng gọi là **object graph** (đồ thị object).

Với project nhỏ và vừa, làm bằng tay ("pure DI") là đủ và rất dễ hiểu. Thứ tự tạo bị ràng buộc bởi constructor: một object chỉ tạo được khi mọi dependency của nó đã tồn tại. Vì vậy ta luôn tạo **từ lá lên gốc**:

| Bước | Tạo | Cần có sẵn | Object đã tồn tại sau bước |
|---|---|---|---|
| 1 | `Pool` | cấu hình `DATABASE_URL` | pool |
| 2 | `SesClient` | thông tin xác thực AWS | pool, ses |
| 3 | `PgOrderRepository` | pool | pool, ses, orderRepo |
| 4 | `EmailNotifier` | ses | ..., notifier |
| 5 | `OrderService` | orderRepo, notifier | ..., orderService |
| 6 | `OrderController` | orderService | ..., orderController |
| 7 | Đăng ký route | orderController | ứng dụng sẵn sàng nhận request |

Hai điều quan trọng rút ra:
- **Mọi object được tạo một lần, lúc khởi động**, rồi dùng chung cho mọi request. Pool kết nối database chỉ có một, thay vì mỗi request mở kết nối mới. Đây chính là "singleton" mà không cần framework.
- **Chỉ composition root biết các class cụ thể.** Service không biết `PgOrderRepository` tồn tại. Muốn đổi sang `MongoOrderRepository`, bạn chỉ sửa bước 3.

Nếu thiếu cấu hình (ví dụ không có `DATABASE_URL`), lỗi xảy ra ngay lúc khởi động, ở bước 1, thay vì ở request đầu tiên của khách hàng. Đó là một lợi ích phụ đáng giá: **fail fast**.
:::
:::en
## 7. The composition root: who creates objects, and in what order

If no class creates its own dependencies, who does? The **composition root**: a single place, usually at application startup (`main.ts`), that creates every object and wires them together. All the objects and the links between them are called the **object graph**.

For small and medium projects, doing this by hand ("pure DI") is enough and very easy to follow. The creation order is forced by the constructors: an object can only be created once all its dependencies exist. So we always build **from the leaves up to the root**:

| Step | Create | Needs | Objects existing after the step |
|---|---|---|---|
| 1 | `Pool` | `DATABASE_URL` config | pool |
| 2 | `SesClient` | AWS credentials | pool, ses |
| 3 | `PgOrderRepository` | pool | pool, ses, orderRepo |
| 4 | `EmailNotifier` | ses | ..., notifier |
| 5 | `OrderService` | orderRepo, notifier | ..., orderService |
| 6 | `OrderController` | orderService | ..., orderController |
| 7 | Register routes | orderController | app ready for requests |

Two important takeaways:
- **Every object is created once, at startup**, and shared by all requests. There's one database pool instead of a new connection per request. That's a "singleton" without any framework.
- **Only the composition root knows the concrete classes.** The service doesn't know `PgOrderRepository` exists. To switch to `MongoOrderRepository`, you only edit step 3.

If config is missing (say there's no `DATABASE_URL`), the failure happens right at startup, in step 1, rather than on a customer's first request. That's a valuable side benefit: **fail fast**.
:::

```ts
// main.ts: the composition root, built leaves first
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const ses = new SesClient()
const orderRepo = new PgOrderRepository(pool)
const notifier = new EmailNotifier(ses)
const orderService = new OrderService(orderRepo, notifier)
const orderController = new OrderController(orderService)

app.post('/api/orders/:id/cancel', authenticate, orderController.cancel)
app.listen(3000)
```

```ts
// In a unit test, the same service gets fakes instead: no database, no network
class InMemoryOrderRepository implements OrderRepository {
  constructor(private data = new Map<number, Order>()) {}
  async findById(id: number) { return this.data.get(id) ?? null }
  async updateStatus(id: number, status: OrderStatus) {
    const o = this.data.get(id)
    if (o) this.data.set(id, { ...o, status })
  }
}

test('cannot cancel a shipped order', async () => {
  const repo = new InMemoryOrderRepository(new Map([[1, { id: 1, userId: 7, email: 'a@x.io', status: 'shipped' }]]))
  const sent: Order[] = []
  const service = new OrderService(repo, { orderCancelled: async (o) => { sent.push(o) } })

  await expect(service.cancel(1, 7)).rejects.toBeInstanceOf(ConflictError)
  expect(sent).toHaveLength(0) // no email for a failed cancel
})
```

:::vi
## 8. DI container: bên trong nó làm gì

Khi số class lên tới hàng trăm, việc lắp tay trở nên dài dòng và dễ sai thứ tự. **DI container** (còn gọi là IoC container, "Inversion of Control": framework gọi code của bạn thay vì code của bạn tự lắp mọi thứ) tự động hóa phần 7. **NestJS** (Node.js), **Spring** (Java), **ASP.NET Core** (C#) đều có container tích hợp.

Container không có phép màu. Nó làm đúng những gì bạn làm tay, theo ba giai đoạn:

**Giai đoạn 1: đăng ký (registration).** Bạn khai báo với container các **provider**: "khi ai cần token X, hãy tạo bằng class Y". Token là khóa để tra cứu, thường là chính class.

**Giai đoạn 2: đọc metadata về dependency.** Container phải biết constructor của `OrderService` cần những gì. Trong NestJS, đây là chỗ TypeScript giúp: khi bật tùy chọn `emitDecoratorMetadata`, TypeScript sinh thêm code lưu **kiểu của các tham số constructor** cho những class có decorator (như `@Injectable()`), dưới key metadata `design:paramtypes`, nhờ thư viện `reflect-metadata`. Lúc chạy, NestJS đọc metadata này và biết `OrderService` cần `[OrderRepository, Notifier]`.

Đây là lý do của một quy tắc hay làm người mới bối rối: **interface TypeScript không dùng làm token được**. Interface biến mất khi biên dịch, nên metadata chỉ ghi được `Object`, không có thông tin gì. Giải pháp là dùng **abstract class** (vẫn tồn tại lúc chạy) hoặc một **token** riêng (chuỗi hoặc `Symbol`) kèm `@Inject(TOKEN)`.

**Giai đoạn 3: resolve đệ quy.** Khi cần một instance, container:
1. Tra cache: instance của token này đã có chưa? Có thì trả luôn (với singleton).
2. Chưa có thì đọc danh sách dependency của class.
3. **Resolve từng dependency trước** bằng chính quy trình này (đệ quy). Đây chính là "tạo từ lá lên gốc" của phần 7, nhưng tự động.
4. Gọi `new Class(...deps)`, lưu vào cache, trả về.
5. Nếu trong lúc đệ quy gặp lại một token đang resolve dở, đó là **phụ thuộc vòng**. Container báo lỗi (NestJS có `forwardRef` để xử lý vài trường hợp, nhưng thường đó là dấu hiệu nên thiết kế lại).

Ví dụ resolve `OrderController`, theo dõi trạng thái cache:

| Bước | Hành động | Cache sau bước |
|---|---|---|
| 1 | cần `OrderController`, thấy nó cần `OrderService` | trống |
| 2 | cần `OrderService`, thấy nó cần `OrderRepository`, `Notifier` | trống |
| 3 | cần `OrderRepository` → provider nói dùng `PgOrderRepository`, cần `Pool`, tạo `Pool` | Pool |
| 4 | tạo `PgOrderRepository(pool)` | Pool, OrderRepository |
| 5 | cần `Notifier` → tạo `EmailNotifier` (và dependency của nó) | ..., Notifier |
| 6 | quay về bước 2, tạo `OrderService(repo, notifier)` | ..., OrderService |
| 7 | quay về bước 1, tạo `OrderController(service)` | ..., OrderController |

Bảng này giống hệt bảng ở phần 7, chỉ khác là không ai viết tay thứ tự. Sơ đồ dưới đây vẽ thuật toán resolve.
:::
:::en
## 8. DI containers: what happens inside

With hundreds of classes, manual wiring gets verbose and easy to get wrong. A **DI container** (also called an IoC container, "Inversion of Control": the framework calls your code instead of your code assembling everything) automates section 7. **NestJS** (Node.js), **Spring** (Java) and **ASP.NET Core** (C#) all have built-in containers.

There's no magic in a container. It does exactly what you did by hand, in three phases:

**Phase 1: registration.** You declare **providers** to the container: "whenever someone needs token X, create it with class Y". A token is a lookup key, usually the class itself.

**Phase 2: reading dependency metadata.** The container must know what `OrderService`'s constructor needs. In NestJS this is where TypeScript helps: with the `emitDecoratorMetadata` option on, TypeScript emits extra code that records **the types of constructor parameters** for decorated classes (such as `@Injectable()`), under the metadata key `design:paramtypes`, via the `reflect-metadata` library. At runtime NestJS reads this metadata and learns that `OrderService` needs `[OrderRepository, Notifier]`.

That explains a rule that confuses newcomers: **TypeScript interfaces can't be used as tokens**. Interfaces disappear at compile time, so the metadata can only record `Object`, which carries no information. The fix is an **abstract class** (which still exists at runtime) or a dedicated **token** (a string or a `Symbol`) together with `@Inject(TOKEN)`.

**Phase 3: recursive resolution.** When an instance is needed, the container:
1. Checks the cache: is there already an instance for this token? If so, return it (for singletons).
2. Otherwise, reads the class's dependency list.
3. **Resolves each dependency first** using this same procedure (recursion). That's section 7's "leaves first", automated.
4. Calls `new Class(...deps)`, stores it in the cache, returns it.
5. If during recursion it meets a token that is still being resolved, that's a **circular dependency**. The container raises an error (NestJS offers `forwardRef` for some cases, but it's usually a sign the design should change).

Example: resolving `OrderController`, tracking the cache:

| Step | Action | Cache after |
|---|---|---|
| 1 | need `OrderController`, it needs `OrderService` | empty |
| 2 | need `OrderService`, it needs `OrderRepository`, `Notifier` | empty |
| 3 | need `OrderRepository` → provider says use `PgOrderRepository`, which needs `Pool`, create `Pool` | Pool |
| 4 | create `PgOrderRepository(pool)` | Pool, OrderRepository |
| 5 | need `Notifier` → create `EmailNotifier` (and its deps) | ..., Notifier |
| 6 | back to step 2, create `OrderService(repo, notifier)` | ..., OrderService |
| 7 | back to step 1, create `OrderController(service)` | ..., OrderController |

This table is the same as the one in section 7; the only difference is that nobody wrote the order by hand. The diagram below shows the resolution algorithm.
:::

```mermaid
flowchart TD
    A["resolve(token)"] --> B{"Singleton already in cache?"}
    B -- "Yes" --> Z["return cached instance"]
    B -- "No" --> C{"Token already being resolved?"}
    C -- "Yes" --> ERR["error: circular dependency"]
    C -- "No" --> D["look up provider: which class?"]
    D --> E["read constructor param types (metadata)"]
    E --> F["resolve(each param) recursively"]
    F --> G["new Class(...deps)"]
    G --> H["store in cache"]
    H --> Z
```

```ts
// NestJS: abstract classes survive compilation, so they can be provider tokens
export abstract class OrderRepository {
  abstract findById(id: number): Promise<Order | null>
  abstract updateStatus(id: number, status: OrderStatus): Promise<void>
}

@Injectable()
export class PgOrderRepository extends OrderRepository { /* ... */ }

@Injectable()
export class OrderService {
  // types recorded in design:paramtypes, read by the container at runtime
  constructor(
    private readonly orders: OrderRepository,
    @Inject(NOTIFIER) private readonly notifier: Notifier, // interface: needs an explicit token
  ) {}
}

export const NOTIFIER = Symbol('NOTIFIER')

@Module({
  controllers: [OrderController],
  providers: [
    OrderService,
    { provide: OrderRepository, useClass: PgOrderRepository }, // bind abstraction -> implementation
    { provide: NOTIFIER, useClass: EmailNotifier },
  ],
})
export class OrderModule {}
```

:::vi
## 9. Scope của object và lỗi singleton giữ trạng thái

Container thường quản lý **phạm vi sống (scope)** của object:

- **Singleton:** một instance cho cả ứng dụng. Đây là mặc định trong NestJS và Spring. Phù hợp với service không giữ trạng thái theo request: hầu hết service, repository, client.
- **Request-scoped:** mỗi request một instance mới, dùng khi thật sự cần ngữ cảnh của request. Trong NestJS, scope này **lan ngược lên** chuỗi phụ thuộc: một controller phụ thuộc vào provider request-scoped cũng trở thành request-scoped, nghĩa là cả chuỗi bị tạo lại ở mỗi request, tốn chi phí hơn.
- **Transient:** mỗi lần inject tạo mới một instance (Spring gọi là `prototype`).

**Vì sao singleton giữ trạng thái gây lỗi?** Node.js chạy một luồng, nhưng **xen kẽ nhiều request tại các điểm `await`** (xem [Event loop](#/frontend/junior/event-loop)). Mỗi lần một request `await` database, request khác có thể chạy. Giả sử service viết thế này:

```
this.currentUserId = userId
await this.orders.findById(orderId)
if (order.userId !== this.currentUserId) ...
```

Diễn biến khi request A (user 7) và request B (user 9) đến gần như cùng lúc:

| Thời điểm | Đang chạy | Hành động | `this.currentUserId` |
|---|---|---|---|
| t1 | A | gán `currentUserId = 7`, rồi `await` database | 7 |
| t2 | B | gán `currentUserId = 9`, rồi `await` database | 9 |
| t3 | A | database trả về, A so sánh với `this.currentUserId` | **9** ❌ |
| t4 | B | database trả về, B so sánh | 9 |

Ở t3, request A kiểm tra quyền bằng id của user B. Kết quả có thể là A bị từ chối sai, hoặc tệ hơn, A được thao tác trên dữ liệu của B. Lỗi này **không bao giờ xuất hiện khi test thủ công từng request một**, chỉ xuất hiện dưới tải thật. Ở Java/Spring, điều tương tự xảy ra vì nhiều thread dùng chung bean singleton cùng lúc.

Cách đúng: giữ service **stateless**, truyền dữ liệu của request qua **tham số hàm**. Khi thực sự cần ngữ cảnh xuyên suốt (ví dụ request id cho log), dùng `AsyncLocalStorage` của Node.js, cơ chế gắn dữ liệu theo từng chuỗi async, hoặc request-scoped provider. Sơ đồ dưới đây vẽ lại timeline trên.
:::
:::en
## 9. Object scope and the stateful singleton bug

Containers usually manage object **scope**:

- **Singleton:** one instance for the whole app. The default in NestJS and Spring. Fits services that hold no per-request state: most services, repositories and clients.
- **Request-scoped:** a new instance per request, for when you truly need request context. In NestJS this scope **bubbles up** the dependency chain: a controller depending on a request-scoped provider also becomes request-scoped, so the whole chain is rebuilt on every request, which costs more.
- **Transient:** a new instance for every injection (Spring calls it `prototype`).

**Why does a stateful singleton break?** Node.js runs one thread, but it **interleaves many requests at `await` points** (see [Event loop](#/frontend/junior/event-loop)). Each time a request `await`s the database, another request can run. Suppose a service is written like this:

```
this.currentUserId = userId
await this.orders.findById(orderId)
if (order.userId !== this.currentUserId) ...
```

What happens when request A (user 7) and request B (user 9) arrive almost together:

| Time | Running | Action | `this.currentUserId` |
|---|---|---|---|
| t1 | A | sets `currentUserId = 7`, then `await`s the database | 7 |
| t2 | B | sets `currentUserId = 9`, then `await`s the database | 9 |
| t3 | A | database returns, A compares with `this.currentUserId` | **9** ❌ |
| t4 | B | database returns, B compares | 9 |

At t3, request A checks permissions using user B's id. A may be wrongly rejected, or worse, allowed to act on B's data. This bug **never shows up when you test requests one at a time by hand**; it only appears under real load. In Java/Spring the same happens because many threads use a singleton bean at the same time.

The fix: keep services **stateless** and pass request data as **method parameters**. When you genuinely need context that flows through everything (e.g. a request id for logs), use Node.js's `AsyncLocalStorage`, which attaches data to each async call chain, or a request-scoped provider. The diagram below redraws that timeline.
:::

```mermaid
sequenceDiagram
    participant A as Request A (user 7)
    participant S as Singleton OrderService
    participant B as Request B (user 9)
    participant D as Database
    A->>S: currentUserId = 7
    S->>D: findById for A (await)
    B->>S: currentUserId = 9
    S->>D: findById for B (await)
    D-->>S: order for A
    Note over S: A compares with currentUserId which is now 9
    D-->>S: order for B
```

:::vi
## 10. Transaction thuộc về lớp nào và truyền xuống ra sao

**Transaction thuộc về service**, vì chỉ service biết một nghiệp vụ gồm những bước ghi nào phải thành công hoặc thất bại cùng nhau. Ví dụ "đặt hàng" gồm trừ tồn kho, tạo đơn và ghi lịch sử thanh toán. Nếu mỗi hàm repository tự mở và commit transaction riêng, thì khi bước 3 lỗi, bước 1 và 2 đã commit xong: tồn kho bị trừ mà không có đơn hàng.

Cơ chế cần hiểu: một transaction trong PostgreSQL gắn với **một kết nối (connection)** cụ thể. Các lệnh `BEGIN`, `UPDATE`, `INSERT`, `COMMIT` phải chạy trên **cùng một connection** thì mới thuộc cùng transaction. Pool có nhiều connection; nếu mỗi repository tự lấy connection từ pool, các lệnh rơi vào connection khác nhau và không còn là một transaction. Vì vậy service lấy một connection, mở transaction, rồi **truyền connection đó xuống** cho các repository qua tham số hàm. Đây là kiểu "inject qua tham số hàm" ở phần 6.

Các bước:
1. Service lấy một connection từ pool và chạy `BEGIN`.
2. Gọi từng repository, truyền connection `tx` vào.
3. Tất cả thành công thì `COMMIT`; có lỗi thì `ROLLBACK` và ném lỗi tiếp.
4. Luôn trả connection về pool trong `finally`, nếu không pool sẽ cạn dần.

ORM thường có hàm tiện ích làm sẵn các bước này (ví dụ `prisma.$transaction(async (tx) => ...)`), nhưng cơ chế bên dưới là như vậy. Chi tiết về ACID ở [Transaction và ACID](#/backend/junior/transactions-acid).
:::
:::en
## 10. Which layer owns transactions, and how they're passed down

**Transactions belong in the service**, because only the service knows which writes make up one business operation that must succeed or fail together. For example, "place order" means decrementing stock, creating the order and recording the payment. If each repository method opened and committed its own transaction, then when step 3 fails, steps 1 and 2 are already committed: stock is gone with no order.

The mechanism to understand: a PostgreSQL transaction is tied to **one specific connection**. `BEGIN`, `UPDATE`, `INSERT` and `COMMIT` must run on **the same connection** to belong to the same transaction. A pool holds many connections; if each repository grabbed its own connection from the pool, the statements would land on different connections and stop being one transaction. So the service acquires one connection, opens the transaction, and **passes that connection down** to the repositories as a method parameter. That's the "method parameter injection" from section 6.

The steps:
1. The service acquires a connection from the pool and runs `BEGIN`.
2. It calls each repository, passing the `tx` connection.
3. If everything succeeds, `COMMIT`; on any error, `ROLLBACK` and rethrow.
4. Always release the connection back to the pool in `finally`, or the pool slowly runs dry.

ORMs usually offer a helper that does these steps (e.g. `prisma.$transaction(async (tx) => ...)`), but this is the mechanism underneath. ACID details are in [Transactions and ACID](#/backend/junior/transactions-acid).
:::

```ts
export class CheckoutService {
  constructor(
    private pool: Pool,
    private stock: StockRepository,
    private orders: OrderRepository,
  ) {}

  async placeOrder(userId: number, items: CartItem[]): Promise<number> {
    const tx = await this.pool.connect()      // 1. one connection for the whole operation
    try {
      await tx.query('BEGIN')
      for (const item of items) {
        await this.stock.decrement(tx, item.productId, item.qty) // 2. same connection passed down
      }
      const orderId = await this.orders.create(tx, userId, items)
      await tx.query('COMMIT')                 // 3. all or nothing
      return orderId
    } catch (err) {
      await tx.query('ROLLBACK')
      throw err
    } finally {
      tx.release()                             // 4. always give the connection back
    }
  }
}
```

:::vi
## 11. Thực tế: đừng quá tay

- **Tổ chức theo tính năng (feature/module), không chỉ theo lớp.** Thay vì thư mục `controllers/`, `services/`, `repositories/` mỗi thư mục chứa hàng trăm file, nhiều team chia `orders/`, `users/`, `payments/`, mỗi thư mục có controller, service, repository riêng. Code của một tính năng nằm gần nhau, khi sửa một tính năng bạn chỉ mở một thư mục, và sau này dễ tách thành service riêng.
- **Không phải mọi thứ đều cần interface.** Tạo interface cho mọi class "phòng khi sau này cần" chỉ thêm file và thêm một bước nhảy khi đọc code. Tạo interface khi thực sự có nhiều cài đặt hoặc cần thay trong test: thường là repository và client gọi dịch vụ ngoài (email, thanh toán). Service gọi service khác thì thường inject thẳng class.
- **Service mỏng không có gì sai.** Với CRUD đơn giản, service chỉ gọi thẳng repository. Vẫn nên giữ lớp service cho nhất quán: khi quy tắc nghiệp vụ xuất hiện sau này, đã có chỗ để đặt, và team không phải đoán "endpoint này có service không".
- **Repository không phải nơi để lộ ORM.** Nếu repository trả thẳng object của ORM có lazy loading, service có thể vô tình kích hoạt query khi truy cập thuộc tính, gây [N+1 query](#/backend/junior/orm). Trả object thuần hoặc load sẵn những gì cần.
- **Khi nghiệp vụ phức tạp**, kiến trúc phân lớp truyền thống có điểm yếu: nếu không dùng interface, tầng nghiệp vụ vẫn phụ thuộc vào tầng dữ liệu. [Clean Architecture và Hexagonal](#/backend/middle/clean-architecture) đẩy ý tưởng Dependency Inversion đến cùng, đặt domain ở trung tâm và mọi thứ khác phụ thuộc vào nó.
:::
:::en
## 11. In practice: don't overdo it

- **Organize by feature (module), not only by layer.** Instead of `controllers/`, `services/`, `repositories/` folders each holding hundreds of files, many teams use `orders/`, `users/`, `payments/`, each with its own controller, service and repository. A feature's code lives together, changing one feature means opening one folder, and extracting it into a separate service later is easier.
- **Not everything needs an interface.** Creating an interface for every class "just in case" only adds files and one more hop when reading code. Add one when there really are several implementations or you need to swap it in tests: usually repositories and clients for external services (email, payments). A service that calls another service usually injects the class directly.
- **Thin services are fine.** For simple CRUD, the service just calls the repository. Keep the service layer anyway for consistency: when business rules show up later there's a place for them, and the team doesn't have to guess "does this endpoint have a service".
- **The repository isn't the place to leak the ORM.** If a repository returns ORM objects with lazy loading, the service can trigger queries just by reading a property, causing [N+1 queries](#/backend/junior/orm). Return plain objects or eagerly load what's needed.
- **When business logic gets complex**, classic layering has a weakness: without interfaces, the business layer still depends on the data layer. [Clean and Hexagonal Architecture](#/backend/middle/clean-architecture) take Dependency Inversion all the way, putting the domain at the center with everything else depending on it.
:::

:::vi
## 12. Lỗi hay gặp

- **Service nhận `req`/`res` hoặc ném lỗi kèm status code**, khiến nó dính vào HTTP và không dùng lại được cho job hay CLI.
- **Controller gọi thẳng repository "cho nhanh"**, bỏ qua quy tắc nghiệp vụ ở service. Lần sau ai đó thêm quy tắc vào service, endpoint này lọt lưới.
- **Logic nghiệp vụ lọt vào repository**: `findActiveVipCustomersEligibleForDiscount` chứa luôn quy tắc giảm giá trong câu SQL. Quy tắc thay đổi thì phải sửa SQL, và không test được nếu không có database.
- **Service singleton giữ trạng thái của request trong thuộc tính** (phần 9).
- **Import trực tiếp instance database trong service**, khiến không thể test nếu không có database.
- **Mỗi repository tự mở transaction riêng**, làm mất tính nguyên tử của cả nghiệp vụ (phần 10).
- **Phụ thuộc vòng** (A cần B, B cần A): dấu hiệu chia trách nhiệm sai. Nên tách phần dùng chung ra service thứ ba mà cả hai cùng phụ thuộc.
- **Quên rằng interface TypeScript biến mất lúc chạy** và dùng nó làm token trong NestJS, dẫn tới lỗi container không resolve được dependency.
- **Tạo quá nhiều lớp trừu tượng** cho một ứng dụng CRUD nhỏ.
:::
:::en
## 12. Common mistakes

- **Services taking `req`/`res` or throwing errors with status codes**, coupling them to HTTP so they can't be reused by jobs or a CLI.
- **Controllers calling repositories directly "to save time"**, bypassing business rules in the service. Next time someone adds a rule to the service, this endpoint slips through.
- **Business logic leaking into repositories**: `findActiveVipCustomersEligibleForDiscount` with the discount rule baked into SQL. When the rule changes you edit SQL, and you can't test it without a database.
- **Singleton services holding request state in properties** (section 9).
- **Importing the database instance directly in services**, making them untestable without a database.
- **Each repository opening its own transaction**, losing atomicity for the operation as a whole (section 10).
- **Circular dependencies** (A needs B, B needs A): a sign responsibilities are split wrong. Extract the shared part into a third service both depend on.
- **Forgetting TypeScript interfaces vanish at runtime** and using one as a NestJS token, so the container can't resolve the dependency.
- **Too many abstraction layers** for a small CRUD app.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Controller, service, repository mỗi lớp làm gì? / What does each of controller, service and repository do?</summary>

:::vi
Controller lo phần HTTP: đọc và validate input, lấy user từ middleware, chuyển thành tham số thuần, gọi service, rồi trả response với status code phù hợp. Service chứa logic nghiệp vụ: các quy tắc, kiểm tra quyền theo nghiệp vụ, điều phối nhiều repository, quản lý transaction, và không biết gì về HTTP. Repository đóng gói truy cập dữ liệu: SQL hoặc ORM, chuyển dòng dữ liệu thành object, không chứa quy tắc nghiệp vụ. Phụ thuộc chỉ đi một chiều từ trên xuống, nên thay đổi ở một lớp ít lan sang lớp khác. Nhờ vậy cùng một service dùng lại được cho API, job hay CLI, và test được nghiệp vụ mà không cần HTTP hay database.
:::
:::en
The controller handles HTTP: reads and validates input, gets the user from middleware, turns it into plain arguments, calls the service, and returns a response with the right status code. The service holds business logic: rules, business-level permission checks, orchestrating repositories, managing transactions, and it knows nothing about HTTP. The repository encapsulates data access: SQL or ORM, mapping rows to objects, with no business rules. Dependencies flow one way, top to bottom, so changes in one layer rarely spread to others. That lets the same service be reused by the API, jobs or a CLI, and business logic can be tested without HTTP or a database.
:::

</details>

<details>
<summary>Q2. Dependency injection là gì? Vì sao nó giúp test dễ hơn? / What is dependency injection and why does it make testing easier?</summary>

:::vi
Dependency injection là việc một class không tự tạo những thứ nó phụ thuộc mà nhận chúng từ bên ngoài, thường qua constructor. Ví dụ `OrderService` nhận một `OrderRepository` thay vì tự import kết nối database. Khi test, tôi truyền vào một fake repository lưu dữ liệu trong bộ nhớ hoặc một mock, nên test chạy nhanh, không cần database, và tôi dựng được mọi tình huống như "không tìm thấy đơn hàng" hay "đơn đã giao" chỉ bằng dữ liệu trong Map. Ở production, composition root hoặc DI container truyền vào cài đặt thật. Nó cũng là cách thực hiện nguyên tắc Dependency Inversion trong SOLID: service phụ thuộc vào interface do chính nó định nghĩa, còn code database cài đặt interface đó.
:::
:::en
Dependency injection means a class doesn't create what it depends on but receives it from outside, usually through the constructor. For example, `OrderService` takes an `OrderRepository` instead of importing a database connection. In tests I pass an in-memory fake repository or a mock, so tests are fast, need no database, and I can set up any scenario like "order not found" or "already shipped" just with data in a Map. In production, the composition root or DI container passes the real implementation. It's also how you apply SOLID's Dependency Inversion principle: the service depends on an interface it defines itself, and the database code implements that interface.
:::

</details>

<details>
<summary>Q3. Code này vi phạm điều gì và bạn sẽ sửa thế nào? / What does this code violate and how would you fix it?</summary>

```ts
export class UserService {
  async updateEmail(req: Request, res: Response) {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } })
    if (await prisma.user.findUnique({ where: { email: req.body.email } })) {
      return res.status(409).json({ error: 'email taken' })
    }
    await prisma.user.update({ where: { id: user!.id }, data: { email: req.body.email } })
    res.json({ ok: true })
  }
}
```

:::vi
Service đang dính vào HTTP: nhận `req`/`res` và tự chọn status code, nên không dùng lại được từ job hay CLI và khó test. Nó cũng gọi trực tiếp instance `prisma` toàn cục thay vì nhận qua DI, nên test cần database thật. Tôi sửa thành `updateEmail(userId: number, email: string)`, trả về user hoặc ném `ConflictError`; controller đọc `req`, validate email, gọi service, và error middleware ánh xạ `ConflictError` thành 409. Truy cập dữ liệu chuyển vào `UserRepository` được inject qua constructor. Thêm nữa, kiểm tra trùng email bằng một lần `findUnique` rồi mới update có race condition: hai request cùng lúc đều thấy email chưa ai dùng và cùng update. Nên có unique constraint trong database, và repository bắt lỗi vi phạm unique rồi chuyển thành `ConflictError`.
:::
:::en
The service is coupled to HTTP: it takes `req`/`res` and picks status codes itself, so it can't be reused from a job or CLI and is hard to test. It also uses the global `prisma` instance instead of receiving it through DI, so tests need a real database. I'd change it to `updateEmail(userId: number, email: string)`, returning the user or throwing `ConflictError`; the controller reads `req`, validates the email and calls the service, and the error middleware maps `ConflictError` to 409. Data access moves into a `UserRepository` injected via the constructor. Also, checking for a duplicate email with `findUnique` before updating has a race condition: two concurrent requests both see the email as free and both update. There should be a unique constraint in the database, and the repository should catch the unique-violation error and turn it into a `ConflictError`.
:::

</details>

<details>
<summary>Q4. Singleton service trong NestJS/Spring có thể gây lỗi gì? / What bug can a singleton service cause in NestJS/Spring?</summary>

:::vi
Mặc định provider là singleton, nghĩa là mọi request dùng chung một instance. Nếu service lưu dữ liệu của request vào thuộc tính, ví dụ `this.currentUserId = userId` rồi dùng sau một lệnh `await`, thì trong lúc request A đang chờ database, request B có thể chạy và ghi đè giá trị. Khi A chạy tiếp, nó đọc id của B: lẫn dữ liệu giữa người dùng, thậm chí lộ dữ liệu. Ở Node.js điều này xảy ra vì các request xen kẽ tại điểm `await`; ở Spring vì nhiều thread dùng chung bean. Lỗi này không thấy khi test thủ công, chỉ thấy dưới tải. Cách đúng là giữ service stateless, truyền dữ liệu request qua tham số, hoặc dùng `AsyncLocalStorage` hay request-scoped provider khi thực sự cần.
:::
:::en
Providers are singletons by default, so every request shares one instance. If the service stores request data in a property, e.g. `this.currentUserId = userId`, and uses it after an `await`, then while request A waits on the database, request B can run and overwrite the value. When A resumes it reads B's id: data mixed between users, or even leaked. In Node.js this happens because requests interleave at `await` points; in Spring because many threads share the bean. You won't see it testing by hand, only under load. The fix is to keep services stateless, pass request data as parameters, or use `AsyncLocalStorage` or a request-scoped provider when truly needed.
:::

</details>

<details>
<summary>Q5. Transaction nên đặt ở lớp nào? / Which layer should own transactions?</summary>

:::vi
Ở lớp service. Transaction bao quanh một đơn vị nghiệp vụ, ví dụ "đặt hàng" gồm trừ tồn kho, tạo đơn và ghi thanh toán, và chỉ service biết những bước nào phải thành công hoặc thất bại cùng nhau. Nếu mỗi hàm repository tự có transaction, mỗi bước commit riêng và không đảm bảo được tính nguyên tử. Về cơ chế, transaction gắn với một connection, nên service lấy một connection từ pool, chạy `BEGIN`, truyền connection đó xuống các repository, rồi `COMMIT` hoặc `ROLLBACK`, và luôn trả connection về pool trong `finally`. Xem thêm [Transaction và ACID](#/backend/junior/transactions-acid).
:::
:::en
In the service layer. A transaction wraps one business operation, e.g. "place order" means decrementing stock, creating the order and recording the payment, and only the service knows which steps must succeed or fail together. If each repository method had its own transaction, each step would commit separately and atomicity would be lost. Mechanically, a transaction is tied to one connection, so the service acquires a connection from the pool, runs `BEGIN`, passes that connection down to the repositories, then `COMMIT`s or `ROLLBACK`s, and always releases the connection in `finally`. See also [Transactions and ACID](#/backend/junior/transactions-acid).
:::

</details>

<details>
<summary>Q6. Vì sao NestJS không inject được bằng interface TypeScript? / Why can't NestJS inject by a TypeScript interface?</summary>

:::vi
Container của NestJS biết constructor cần gì nhờ metadata `design:paramtypes` mà TypeScript sinh ra khi bật `emitDecoratorMetadata`. Metadata này lưu giá trị tồn tại lúc chạy, tức là class. Interface chỉ tồn tại lúc biên dịch và bị xóa hoàn toàn, nên metadata chỉ ghi được `Object`, và container không biết phải tìm provider nào. Cách giải quyết là dùng abstract class làm token, vì class vẫn còn sau khi biên dịch, hoặc tạo token riêng bằng chuỗi hay `Symbol`, đăng ký `{ provide: TOKEN, useClass: Impl }` và đánh dấu tham số bằng `@Inject(TOKEN)`.
:::
:::en
NestJS's container learns what a constructor needs from the `design:paramtypes` metadata that TypeScript emits when `emitDecoratorMetadata` is on. That metadata stores runtime values, i.e. classes. An interface exists only at compile time and is erased completely, so the metadata can only record `Object`, and the container doesn't know which provider to look up. The fix is to use an abstract class as the token, since classes survive compilation, or create a dedicated token with a string or `Symbol`, register `{ provide: TOKEN, useClass: Impl }`, and mark the parameter with `@Inject(TOKEN)`.
:::

</details>

:::vi
## 14. Tóm tắt

- Chia code theo trách nhiệm: controller lo HTTP, service lo nghiệp vụ, repository lo dữ liệu. Dữ liệu được "dịch" đúng ở ranh giới giữa các lớp.
- Phụ thuộc chỉ đi từ trên xuống; service không biết gì về HTTP, ném lỗi nghiệp vụ và để error middleware ánh xạ sang status code.
- Dependency injection: nhận dependency từ bên ngoài, ưu tiên qua constructor. Service phụ thuộc vào interface, cài đặt thật được truyền vào.
- Composition root tạo object graph từ lá lên gốc, một lần lúc khởi động. DI container (NestJS, Spring) làm việc đó tự động bằng cách đọc metadata và resolve đệ quy.
- Service singleton phải stateless, vì các request xen kẽ tại điểm `await` (hoặc chạy song song trên nhiều thread).
- Transaction đặt ở service, chạy trên một connection và truyền connection đó xuống repository.
- Tổ chức theo tính năng, chỉ tạo abstraction khi cần thật sự.
:::
:::en
## 14. Summary

- Split code by responsibility: controllers handle HTTP, services handle business logic, repositories handle data. Data is "translated" exactly at the boundaries between layers.
- Dependencies flow top-down only; services know nothing about HTTP, throw domain errors, and let the error middleware map them to status codes.
- Dependency injection: receive dependencies from outside, preferably via the constructor. The service depends on an interface; the real implementation is passed in.
- A composition root builds the object graph leaves first, once at startup. DI containers (NestJS, Spring) do it automatically by reading metadata and resolving recursively.
- Singleton services must be stateless, because requests interleave at `await` points (or run in parallel on many threads).
- Transactions live in the service, run on one connection, and that connection is passed down to repositories.
- Organize by feature and add abstractions only when truly needed.
:::
