---
title_vi: Mô hình MVC và cấu trúc project
title_en: The MVC pattern and project structure
summary_vi: Viết hết logic vào một file route thì chạy được, nhưng sớm thành mớ hỗn độn. Bài này giải thích MVC từ gốc gác đến cách áp dụng cho backend API, đi theo một request qua từng lớp (middleware, router, controller, service, repository), cơ chế chuỗi middleware của Express, vì sao cần lớp service, và cách tổ chức thư mục cho một project Node.js.
summary_en: Putting all logic in one route file works, but quickly becomes a mess. This explains MVC from its origins to how it applies to backend APIs, follows one request through every layer (middleware, router, controller, service, repository), how Express's middleware chain works, why a service layer is added, and how to organize folders in a Node.js project.
tags: mvc, architecture, project-structure, express, backend, interview
---

:::vi
## 1. Vấn đề: "fat route", mọi thứ dồn vào một chỗ

Project đầu tiên của nhiều người trông như thế này: một file `app.js` vài nghìn dòng, mỗi route vừa đọc `req.body`, vừa validate, vừa viết SQL, vừa tính toán nghiệp vụ, vừa gửi email, vừa định dạng response. Ban đầu thì nhanh. Nhưng khi project lớn lên:

- Cùng một logic (ví dụ "tính tổng tiền đơn hàng") bị **copy** ra nhiều route, sửa chỗ này quên chỗ kia.
- **Không test được** logic nghiệp vụ mà không khởi động cả server và database.
- Muốn đổi từ MySQL sang PostgreSQL, hay thêm một cách gọi mới (cron job, consumer của message queue) thì phải sửa khắp nơi, vì logic dính chặt vào `req` và `res`.
- Nhiều người cùng sửa một file, conflict liên tục.

Gốc của mọi vấn đề trên là một đoạn code đang **làm nhiều việc thuộc nhiều tầng khác nhau**: hiểu giao thức HTTP, hiểu quy tắc kinh doanh, hiểu cú pháp SQL. Mỗi tầng thay đổi vì những lý do khác nhau (đổi format JSON, đổi chính sách giảm giá, đổi database), nhưng vì nằm chung một chỗ nên mỗi thay đổi đều có nguy cơ làm vỡ phần còn lại.

Giải pháp là **tách trách nhiệm** (separation of concerns): mỗi phần code chỉ lo một việc và chỉ có một lý do để thay đổi. MVC là một trong những mô hình tách trách nhiệm lâu đời và phổ biến nhất.
:::
:::en
## 1. The problem: the "fat route", everything in one place

Many people's first project looks like this: one `app.js` with thousands of lines, where each route reads `req.body`, validates, writes SQL, computes business rules, sends emails and formats the response. It's fast at first. But as the project grows:

- The same logic (say, "compute the order total") gets **copied** into several routes; you fix one and forget the others.
- You **can't test** business logic without starting the whole server and database.
- Switching from MySQL to PostgreSQL, or adding a new entry point (a cron job, a message queue consumer) means edits everywhere, because the logic is glued to `req` and `res`.
- Several people edit the same file and conflicts never stop.

The root of all of these is one piece of code **doing jobs that belong to different layers**: understanding HTTP, understanding business rules, understanding SQL. Each layer changes for different reasons (a new JSON format, a new discount policy, a new database), but because they live together, every change risks breaking the rest.

The solution is **separation of concerns**: each piece of code does one job and has one reason to change. MVC is one of the oldest and most widespread separation patterns.
:::

:::vi
## 2. MVC từ đâu ra và nghĩa gốc của nó

MVC (Model – View – Controller) xuất hiện cuối những năm 1970 ở Xerox PARC, trong môi trường Smalltalk, để xây **giao diện đồ họa trên desktop**. Ý tưởng gốc:

- **Model:** dữ liệu và quy tắc của ứng dụng, hoàn toàn không biết gì về cách hiển thị.
- **View:** vẽ model lên màn hình. Trong MVC gốc, view **quan sát** (observe) model: khi model thay đổi, nó thông báo và view tự vẽ lại.
- **Controller:** nhận input của người dùng (phím, chuột) và chuyển thành thao tác trên model.

Điểm cốt lõi không phải là "ba thư mục", mà là **model độc lập với giao diện**. Nhờ vậy cùng một model có thể có nhiều view (bảng số và biểu đồ của cùng một dữ liệu), và đổi giao diện không phải sửa logic.

Khi lên web, mô hình được điều chỉnh vì HTTP là **request–response, không giữ trạng thái**: server không thể "đẩy" thay đổi của model tới view đang hiển thị trên trình duyệt. Vì vậy trong web MVC (Rails, Laravel, Spring MVC, ASP.NET MVC, Django với biến thể gọi là MTV), luồng trở thành một chiều cho mỗi request:

1. **Router** khớp method và URL, chọn controller.
2. **Controller** đọc tham số, gọi model.
3. **Model** làm việc với database, trả dữ liệu.
4. Controller đưa dữ liệu cho **view**: render template HTML (EJS, Pug, Thymeleaf, Blade, Jinja) hoặc, với REST API, serialize thành **JSON**.
5. Response được gửi đi, và mọi thứ của request đó kết thúc.

Sơ đồ dưới đây so sánh hai cách: MVC gốc có vòng thông báo từ model về view, còn web MVC chỉ đi một vòng request–response.
:::
:::en
## 2. Where MVC came from and what it originally meant

MVC (Model – View – Controller) appeared in the late 1970s at Xerox PARC, in the Smalltalk environment, for building **desktop graphical interfaces**. The original idea:

- **Model:** the application's data and rules, knowing nothing about how it's displayed.
- **View:** draws the model on screen. In original MVC, the view **observes** the model: when the model changes it notifies, and the view redraws itself.
- **Controller:** takes user input (keys, mouse) and turns it into operations on the model.

The core point isn't "three folders" but **a model independent of the UI**. That lets one model have many views (a table and a chart of the same data), and changing the UI doesn't touch the logic.

On the web the pattern was adapted, because HTTP is **request–response and stateless**: the server can't "push" model changes to a view already shown in the browser. So in web MVC (Rails, Laravel, Spring MVC, ASP.NET MVC, Django with its variant called MTV), each request flows one way:

1. The **router** matches method and URL and picks a controller.
2. The **controller** reads parameters and calls the model.
3. The **model** works with the database and returns data.
4. The controller hands the data to a **view**: renders an HTML template (EJS, Pug, Thymeleaf, Blade, Jinja) or, for a REST API, serializes it to **JSON**.
5. The response is sent, and everything about that request ends.

The diagram below compares the two: original MVC has a notification loop from model back to view, while web MVC makes a single request–response pass.
:::

```mermaid
flowchart LR
    subgraph Desktop["Original MVC (desktop GUI)"]
        U1["User input"] --> C1["Controller"]
        C1 -- "update" --> M1["Model"]
        M1 -- "notify change" --> V1["View"]
        V1 -- "read state" --> M1
    end
    subgraph Web["Web MVC (one HTTP request)"]
        R2["HTTP request"] --> RT["Router"]
        RT --> C2["Controller"]
        C2 --> M2["Model"]
        M2 --> DB[("Database")]
        C2 --> V2["View: HTML or JSON"]
        V2 --> RS["HTTP response"]
    end
```

:::vi
## 3. Một request đi qua ứng dụng Express như thế nào

Để hiểu vì sao cần chia lớp, trước hết phải thấy rõ một request thực sự đi qua những đâu. Lấy request `POST /api/v1/orders` với body `{"productId": 7, "quantity": 2}`:

1. **Tầng mạng.** Client mở kết nối TCP tới cổng server đang `listen` (chi tiết ở bài [HTTP](#/backend/fresher/http-basics)). Module `http` của Node đọc bytes, parse dòng request và header, rồi tạo hai object: `req` (request đến) và `res` (response sẽ gửi). Body lúc này **chưa** được đọc, nó vẫn là một luồng (stream) bytes.
2. **Express nhận `req`, `res`.** Ứng dụng Express thực chất là một hàm `(req, res)` được truyền cho `http.createServer`. Bên trong, nó giữ một **danh sách các layer** (middleware và route) theo đúng thứ tự bạn gọi `app.use` hay `app.get`.
3. **Middleware chung chạy lần lượt.** `express.json()` đọc hết stream body, parse JSON và gán vào `req.body`. Middleware logger ghi lại method, URL. Middleware xác thực đọc header `Authorization` hoặc cookie, kiểm tra, rồi gán `req.user`.
4. **Router khớp đường dẫn.** `app.use('/api/v1/orders', orderRouter)` khớp tiền tố; bên trong router, `post('/')` khớp phần còn lại và method.
5. **Middleware riêng của route.** Ví dụ `validate(schema)` kiểm tra `req.body`; sai thì trả 400 ngay và chuỗi dừng lại.
6. **Controller.** Đọc những gì cần từ `req`, gọi service bằng **dữ liệu thuần** (số, chuỗi, object), không truyền `req`.
7. **Service.** Áp quy tắc nghiệp vụ, gọi repository.
8. **Repository.** Sinh câu SQL, gửi tới database qua connection pool, chờ kết quả, trả về object.
9. **Đi ngược lên.** Service trả kết quả cho controller; controller chọn status code (201) và gọi `res.json(...)`, thứ serialize object thành chuỗi JSON, đặt header `Content-Type` và ghi xuống socket.
10. **Nếu có lỗi** ở bất kỳ bước nào, lỗi được chuyển qua `next(err)` tới **error-handling middleware** ở cuối chuỗi, nơi quyết định status code (404, 409, 500) và format lỗi.

Bảng sau cho thấy object `req` "lớn dần" qua từng bước. Đây là lý do thứ tự `app.use` quan trọng: middleware đặt sau không thể dùng thứ mà middleware trước chưa gán.
:::
:::en
## 3. How a request travels through an Express app

To see why layering helps, first see where a request actually goes. Take `POST /api/v1/orders` with body `{"productId": 7, "quantity": 2}`:

1. **Network layer.** The client opens a TCP connection to the port the server `listen`s on (details in [HTTP](#/backend/fresher/http-basics)). Node's `http` module reads bytes, parses the request line and headers, and creates two objects: `req` (the incoming request) and `res` (the response to send). The body has **not** been read yet; it's still a stream of bytes.
2. **Express receives `req`, `res`.** An Express app is really a function `(req, res)` handed to `http.createServer`. Internally it keeps a **list of layers** (middleware and routes) in exactly the order you called `app.use` or `app.get`.
3. **Global middleware runs in order.** `express.json()` reads the whole body stream, parses JSON and assigns `req.body`. A logger middleware records method and URL. An auth middleware reads the `Authorization` header or a cookie, verifies it, and sets `req.user`.
4. **The router matches the path.** `app.use('/api/v1/orders', orderRouter)` matches the prefix; inside the router, `post('/')` matches the rest and the method.
5. **Route-specific middleware.** For example `validate(schema)` checks `req.body`; if invalid it responds 400 right away and the chain stops.
6. **Controller.** Reads what it needs from `req` and calls the service with **plain data** (numbers, strings, objects), not with `req`.
7. **Service.** Applies business rules and calls the repository.
8. **Repository.** Builds SQL, sends it to the database through the connection pool, awaits the result, returns objects.
9. **Back up the stack.** The service returns to the controller; the controller picks a status code (201) and calls `res.json(...)`, which serializes the object to a JSON string, sets `Content-Type` and writes to the socket.
10. **If something fails** at any step, the error is passed via `next(err)` to the **error-handling middleware** at the end of the chain, which decides the status code (404, 409, 500) and the error format.

The table below shows `req` "growing" step by step. This is why the order of `app.use` matters: a later middleware can't use something an earlier one hasn't set yet.
:::

| Bước / Step | Thành phần / Component | `req` sau bước / `req` after the step | Có thể kết thúc sớm / May end early |
|---|---|---|---|
| 1 | Node `http` | `method`, `url`, `headers` (body still a stream) | — |
| 3a | `express.json()` | `+ body = { productId: 7, quantity: 2 }` | 400 if malformed JSON |
| 3b | `requireAuth` | `+ user = { id: 15, role: 'customer' }` | 401 if no or bad token |
| 4 | Router | `+ params`, `baseUrl = '/api/v1/orders'` | 404 if no route matches |
| 5 | `validate(schema)` | `body` checked (and possibly coerced) | 400 if invalid |
| 6–9 | Controller → service → repository | unchanged; result flows back as a return value | 404 / 409 via `next(err)` |
| 10 | `res.json()` | response written: `201` + JSON body | — |

:::vi
Sơ đồ tuần tự dưới đây vẽ lại toàn bộ hành trình đó, bao gồm cả nhánh lỗi. Chú ý: mỗi lớp chỉ nói chuyện với lớp ngay cạnh nó.
:::
:::en
The sequence diagram below redraws the whole journey, including the error branch. Notice that each layer only talks to the one next to it.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as Middleware chain
    participant CT as Controller
    participant S as Service
    participant R as Repository
    participant DB as Database
    C->>MW: POST /api/v1/orders
    MW->>MW: parse JSON, authenticate, validate
    MW->>CT: createOrder(req, res, next)
    CT->>S: placeOrder(userId 15, productId 7, qty 2)
    S->>R: findProduct(7)
    R->>DB: SELECT id, price, stock FROM products
    DB-->>R: row
    R-->>S: product object
    alt stock is enough
        S->>R: create order, decrement stock
        R->>DB: INSERT and UPDATE in one transaction
        DB-->>R: new order row
        R-->>S: order
        S-->>CT: order
        CT-->>C: 201 Created with JSON
    else out of stock
        S-->>CT: throws ConflictError
        CT->>MW: next(err)
        MW-->>C: 409 Conflict with error JSON
    end
```

:::vi
## 4. Bên dưới chuỗi middleware: `next()` thực sự làm gì

Middleware là chỗ nhiều fresher thấy "ma thuật" nhất, nhưng cơ chế khá đơn giản. Express giữ một mảng layer, mỗi layer gồm một đường dẫn (có thể rỗng), một method (có thể là "mọi method") và một hàm. Khi request đến, Express gọi một hàm nội bộ, tạm gọi là `next`, với chỉ số bắt đầu từ 0:

1. Lấy layer ở vị trí hiện tại. Nếu đường dẫn và method không khớp, bỏ qua và xét layer kế tiếp.
2. Nếu khớp, gọi hàm của layer với `(req, res, next)`. **Express không tự đi tiếp.** Quyền quyết định nằm trong tay hàm đó.
3. Hàm có ba lựa chọn:
   - Gọi `next()`: Express tiếp tục tìm layer khớp tiếp theo.
   - Gửi response (`res.json`, `res.send`, `res.end`): chuỗi coi như kết thúc, không ai gọi `next` nữa.
   - Gọi `next(err)`: Express **bỏ qua** mọi middleware thường và nhảy tới middleware xử lý lỗi đầu tiên, tức hàm có **bốn tham số** `(err, req, res, next)`.
4. Nếu đi hết mảng mà không ai gửi response, Express trả 404 mặc định.

Hai hệ quả thực tế:

- **Quên cả `next()` lẫn gửi response:** request treo cho tới khi client hoặc proxy timeout. Không có lỗi nào được log, rất khó debug.
- **Gọi `next()` rồi vẫn gửi response**, hoặc gửi response hai lần: lỗi kiểu "Cannot set headers after they are sent", vì header chỉ được gửi một lần.

Với hàm `async`: trong **Express 4**, nếu một handler `async` ném lỗi (Promise bị reject), Express không bắt được; bạn phải `try/catch` rồi gọi `next(err)`, hoặc dùng một wrapper. Từ **Express 5**, Promise bị reject trong handler được tự động chuyển tới `next(err)`. Đây là khác biệt theo phiên bản cần kiểm tra trong project của bạn.
:::
:::en
## 4. Under the middleware chain: what `next()` really does

Middleware is where many freshers see the most "magic", but the mechanism is simple. Express keeps an array of layers, each with a path (possibly empty), a method (possibly "any method") and a function. When a request arrives, Express calls an internal function, call it `next`, with an index starting at 0:

1. Take the layer at the current position. If path and method don't match, skip it and look at the next one.
2. If it matches, call the layer's function with `(req, res, next)`. **Express does not move on by itself.** That decision belongs to the function.
3. The function has three choices:
   - Call `next()`: Express continues to the next matching layer.
   - Send a response (`res.json`, `res.send`, `res.end`): the chain is effectively over, nobody calls `next` again.
   - Call `next(err)`: Express **skips** all regular middleware and jumps to the first error-handling middleware, i.e. a function with **four parameters** `(err, req, res, next)`.
4. If it reaches the end of the array without anyone responding, Express sends a default 404.

Two practical consequences:

- **Forgetting both `next()` and a response:** the request hangs until the client or proxy times out. Nothing is logged, which makes it very hard to debug.
- **Calling `next()` and still responding**, or responding twice: an error like "Cannot set headers after they are sent", because headers can only be sent once.

With `async` functions: in **Express 4**, if an `async` handler throws (its Promise rejects), Express doesn't catch it; you must `try/catch` and call `next(err)`, or use a wrapper. Since **Express 5**, a rejected Promise from a handler is forwarded to `next(err)` automatically. This is version-specific behaviour worth checking in your project.
:::

```mermaid
flowchart TD
    A["Request arrives, index = 0"] --> B{"Layer at index matches path and method?"}
    B -- "No" --> N["index + 1"]
    N --> E{"End of stack?"}
    E -- "No" --> B
    E -- "Yes" --> F["Default 404"]
    B -- "Yes" --> C["Call fn(req, res, next)"]
    C --> D{"What did fn do?"}
    D -- "next()" --> N
    D -- "sent a response" --> G["Done"]
    D -- "next(err)" --> H["Skip to first (err, req, res, next) handler"]
    H --> I["Error handler maps error to status and JSON"]
    D -- "nothing" --> J["Request hangs until timeout"]
```

:::vi
## 5. MVC cho backend API: vì sao thêm lớp service

Với API hiện đại, MVC "thuần" thường bộc lộ một vấn đề: logic nghiệp vụ không biết đặt đâu. Đặt trong controller thì controller phình to (**fat controller**) và logic bị gắn chặt với HTTP. Đặt trong model thì model phình to (**fat model**) và trộn lẫn truy cập dữ liệu với quy trình nghiệp vụ. Ví dụ quy trình "đặt hàng" đụng tới bốn model (product, order, inventory, user) và một dịch vụ email; nó không thuộc riêng model nào.

Vì vậy hầu hết project backend thêm một lớp **service** ở giữa, tạo thành cấu trúc phân lớp:

- **Route / Router:** khai báo URL, method, gắn middleware (xác thực, validate) và controller. Không có logic.
- **Controller (handler):** chỉ lo phần **HTTP**: đọc `req`, gọi service, chuyển kết quả thành status code và JSON. Không có SQL, không có quy tắc nghiệp vụ.
- **Service:** **logic nghiệp vụ**: "đặt hàng" nghĩa là kiểm tra tồn kho, tính tiền, tạo đơn, trừ kho, gửi email. Service không biết gì về `req`/`res`.
- **Repository / Model (data access):** chỉ lo **đọc và ghi database**. Service gọi `orderRepo.create(...)` mà không quan tâm bên dưới là SQL thô hay [ORM](#/backend/junior/orm).

**Quy tắc phụ thuộc:** lớp trên gọi lớp dưới, **không bao giờ ngược lại**. Vì sao quy tắc này quan trọng đến vậy? Hãy xem điều gì xảy ra khi vi phạm:

- Service nhận `req`: muốn gọi nó từ cron job, bạn phải giả tạo một object `req`. Test cũng phải dựng request giả.
- Repository gọi service: hai lớp phụ thuộc vòng tròn, sửa một bên dễ làm vỡ bên kia, và trong Node có thể gặp lỗi import vòng (một module nhận về `undefined` vì module kia chưa load xong).
- Controller viết SQL: đổi schema bảng phải sửa cả controller, và logic không tái sử dụng được.

Bảng dưới tóm tắt mỗi lớp được phép biết gì. Đây là thứ bạn có thể kiểm tra khi review code: chỉ cần nhìn phần `import` của một file là biết nó có vi phạm hay không.
:::
:::en
## 5. MVC for backend APIs: why add a service layer

In modern APIs, "pure" MVC often reveals a problem: there's no obvious home for business logic. Put it in the controller and the controller bloats (**fat controller**), tying the logic to HTTP. Put it in the model and the model bloats (**fat model**), mixing data access with business workflows. The "place an order" workflow, for instance, touches four models (product, order, inventory, user) and an email service; it doesn't belong to any one of them.

So most backend projects add a **service** layer in the middle, giving a layered structure:

- **Route / Router:** declares URL, method, attaches middleware (auth, validation) and the controller. No logic.
- **Controller (handler):** deals only with **HTTP**: reads `req`, calls a service, turns the result into a status code and JSON. No SQL, no business rules.
- **Service:** the **business logic**: "place an order" means check stock, compute the price, create the order, decrement stock, send an email. A service knows nothing about `req`/`res`.
- **Repository / Model (data access):** only **reads and writes the database**. The service calls `orderRepo.create(...)` without caring whether raw SQL or an [ORM](#/backend/junior/orm) sits underneath.

**The dependency rule:** upper layers call lower layers, **never the reverse**. Why does it matter so much? Look at what happens when it's broken:

- A service takes `req`: to call it from a cron job you have to fake a `req` object. Tests have to build fake requests too.
- A repository calls a service: the two layers depend on each other in a cycle, changing one easily breaks the other, and in Node you may hit circular imports (a module receives `undefined` because the other hadn't finished loading).
- A controller writes SQL: changing a table's schema means editing controllers, and the logic can't be reused.

The table below sums up what each layer is allowed to know. You can check it in code review: the `import` lines of a file tell you whether it breaks the rule.
:::

| Lớp / Layer | Biết về / Knows about | Không được biết / Must not know | Lý do thay đổi / Reason to change |
|---|---|---|---|
| Route | URL, method, middleware, controller | SQL, business rules | New endpoint, new middleware |
| Controller | `req`, `res`, status codes, service | SQL, database driver | API contract changes |
| Service | Business rules, repositories, other services | `req`, `res`, HTTP status | Business policy changes |
| Repository | SQL or ORM, table structure | HTTP, business workflows | Schema or database changes |

:::vi
Sơ đồ dưới đây cho thấy vì sao service đáng giá: **nhiều điểm vào** (HTTP, cron, queue) cùng dùng chung một service, còn phụ thuộc luôn chỉ đi xuống.
:::
:::en
The diagram below shows why the service is worth it: **many entry points** (HTTP, cron, queue) share one service, and dependencies only point downward.
:::

```mermaid
flowchart TD
    H["HTTP: route + controller"] --> S["OrderService.placeOrder"]
    CR["Cron job: retry unpaid orders"] --> S
    Q["Queue consumer: order from partner"] --> S
    T["Unit test with mocked repository"] --> S
    S --> R1["OrderRepository"]
    S --> R2["ProductRepository"]
    S --> EM["EmailService"]
    R1 --> DB[("PostgreSQL")]
    R2 --> DB
```

:::vi
## 6. Ví dụ code: tách một route "béo" thành các lớp

Trước khi tách, mọi thứ nằm trong một route. Hãy đếm xem đoạn code này có bao nhiêu lý do để thay đổi: format lỗi, quy tắc tồn kho, cách tính tiền, cú pháp SQL, nội dung email.
:::
:::en
## 6. Code: splitting a "fat" route into layers

Before the split, everything lives in one route. Count how many reasons it has to change: the error format, the stock rule, the pricing rule, the SQL syntax, the email content.
:::

```ts
// ❌ Fat route: HTTP, validation, SQL and business rules all mixed together
app.post('/orders', async (req, res) => {
  const { productId, quantity } = req.body
  if (!productId || quantity <= 0) return res.status(400).json({ error: 'invalid input' })
  const { rows } = await pool.query('SELECT * FROM products WHERE id = $1', [productId])
  if (!rows[0]) return res.status(404).json({ error: 'product not found' })
  if (rows[0].stock < quantity) return res.status(409).json({ error: 'out of stock' })
  const total = rows[0].price * quantity
  const order = await pool.query(
    'INSERT INTO orders (user_id, product_id, quantity, total) VALUES ($1,$2,$3,$4) RETURNING *',
    [req.user.id, productId, quantity, total],
  )
  await pool.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [quantity, productId])
  await sendEmail(req.user.email, 'Order placed')
  res.status(201).json(order.rows[0])
})
```

:::vi
Sau khi tách thành route → controller → service → repository, cộng với một error handler tập trung và một hàm chuyển entity thành DTO (đối tượng trả ra API):
:::
:::en
After splitting into route → controller → service → repository, plus a central error handler and a function that turns an entity into a DTO (the object exposed by the API):
:::

```ts
// src/modules/orders/order.repository.ts — data access only
export const orderRepository = {
  findProduct: (id: number) =>
    pool.query('SELECT id, price, stock FROM products WHERE id = $1', [id]).then((r) => r.rows[0]),
  create: (data: { userId: number; productId: number; quantity: number; total: number }) =>
    pool.query(
      'INSERT INTO orders (user_id, product_id, quantity, total) VALUES ($1,$2,$3,$4) RETURNING *',
      [data.userId, data.productId, data.quantity, data.total],
    ).then((r) => r.rows[0]),
  decrementStock: (productId: number, quantity: number) =>
    pool.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [quantity, productId]),
}

// src/shared/errors.ts — domain errors, no HTTP inside
export class NotFoundError extends Error {}
export class ConflictError extends Error {}

// src/modules/orders/order.service.ts — business rules, no req/res
export function createOrderService(repo: typeof orderRepository) {
  return {
    async placeOrder(userId: number, productId: number, quantity: number) {
      const product = await repo.findProduct(productId)
      if (!product) throw new NotFoundError('product not found')
      if (product.stock < quantity) throw new ConflictError('out of stock')

      // In real code, create + decrement should run in one transaction (see Transactions and ACID)
      const order = await repo.create({ userId, productId, quantity, total: product.price * quantity })
      await repo.decrementStock(productId, quantity)
      return order
    },
  }
}
export const orderService = createOrderService(orderRepository)

// src/modules/orders/order.dto.ts — the "view" of an API: choose what leaves the server
export const toOrderDto = (o: any) => ({
  id: o.id,
  productId: o.product_id,
  quantity: o.quantity,
  total: Number(o.total),
  createdAt: o.created_at.toISOString(),
})

// src/modules/orders/order.controller.ts — HTTP only
export async function createOrder(req: Request, res: Response, next: NextFunction) {
  try {
    const order = await orderService.placeOrder(req.user.id, req.body.productId, req.body.quantity)
    res.status(201).json(toOrderDto(order))
  } catch (err) {
    next(err) // needed in Express 4; Express 5 forwards rejected promises automatically
  }
}

// src/modules/orders/order.routes.ts — wiring
export const orderRouter = Router()
orderRouter.post('/', requireAuth, validate(createOrderSchema), createOrder)

// src/shared/middleware/error-handler.ts — the only place that maps errors to HTTP
export function errorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
  if (err instanceof NotFoundError) return res.status(404).json({ error: err.message })
  if (err instanceof ConflictError) return res.status(409).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: 'internal error' }) // never leak stack traces to clients
}

// src/app.ts — order matters: parsers first, routes next, error handler last
export const app = express()
app.use(express.json())
app.use('/api/v1/orders', orderRouter)
app.use(errorHandler)
```

:::vi
Chú ý service được tạo bằng hàm `createOrderService(repo)` nhận repository làm tham số. Đây là dạng đơn giản nhất của **dependency injection**: service không tự `import` database, mà nhận "thứ để đọc ghi dữ liệu" từ bên ngoài. Nhờ vậy test có thể truyền vào một repository giả:
:::
:::en
Notice the service is built by `createOrderService(repo)`, which takes the repository as a parameter. This is the simplest form of **dependency injection**: the service doesn't `import` the database itself, it receives "something that reads and writes data" from outside. That lets a test pass in a fake repository:
:::

```ts
// order.service.test.ts — no server, no database, runs in milliseconds
import { test, expect } from 'vitest'

test('rejects an order when stock is too low', async () => {
  const fakeRepo = {
    findProduct: async () => ({ id: 7, price: 100, stock: 1 }),
    create: async () => { throw new Error('should not be called') },
    decrementStock: async () => {},
  }
  const service = createOrderService(fakeRepo as any)
  await expect(service.placeOrder(15, 7, 2)).rejects.toBeInstanceOf(ConflictError)
})
```

:::vi
Cách ghép tạo đơn và trừ kho vào cùng một transaction có trong bài [Transaction và ACID](#/backend/junior/transactions-acid); xử lý lỗi tập trung chi tiết hơn có trong bài [Validate dữ liệu và xử lý lỗi](#/backend/junior/validation-errors); dependency injection bài bản có trong bài [Kiến trúc phân lớp và dependency injection](#/backend/junior/layered-architecture).

## 7. Theo dõi một request qua từng lớp, kèm dữ liệu trung gian

Giả sử sản phẩm 7 có `price = 100`, `stock = 5`. User 15 gửi `{"productId": 7, "quantity": 2}`. Dữ liệu ở mỗi lớp trông như sau. Hãy để ý **hình dạng** của dữ liệu thay đổi: từ chuỗi bytes, sang object JavaScript, sang tham số thuần, sang hàng trong database với tên cột `snake_case`, rồi quay lại thành DTO `camelCase`.
:::
:::en
Putting order creation and stock decrement into one transaction is covered in [Transactions and ACID](#/backend/junior/transactions-acid); centralized error handling in more depth in [Input validation and error handling](#/backend/junior/validation-errors); proper dependency injection in [Layered architecture and dependency injection](#/backend/junior/layered-architecture).

## 7. Following one request through each layer, with intermediate data

Say product 7 has `price = 100`, `stock = 5`. User 15 sends `{"productId": 7, "quantity": 2}`. Here's what the data looks like at each layer. Notice how its **shape** changes: from raw bytes, to a JavaScript object, to plain parameters, to a database row with `snake_case` columns, and back to a `camelCase` DTO.
:::

| Lớp / Layer | Nhận vào / Input | Trả ra / Output |
|---|---|---|
| `express.json()` | body bytes `{"productId":7,"quantity":2}` | `req.body = { productId: 7, quantity: 2 }` |
| `requireAuth` | header `Authorization: Bearer ...` | `req.user = { id: 15 }` |
| Controller | `req.user.id`, `req.body` | calls `placeOrder(15, 7, 2)` |
| Service | `(15, 7, 2)` | checks `5 >= 2` ✅, total `= 200` |
| Repository | `{ userId: 15, productId: 7, quantity: 2, total: 200 }` | row `{ id: 901, user_id: 15, product_id: 7, quantity: 2, total: '200.00', created_at: Date }` |
| Database after | `orders` has row 901, `products.stock` for id 7 | `stock = 3` |
| DTO | row 901 | `{ id: 901, productId: 7, quantity: 2, total: 200, createdAt: '...' }` |
| Response | DTO | `201 Created`, `Content-Type: application/json` |

:::vi
Nếu cùng request đó gửi với `quantity: 9`, service ném `ConflictError` ở bước kiểm tra `5 >= 9`. Controller không cần biết lỗi gì, chỉ chuyển cho `next(err)`; error handler map thành `409`. Repository `create` không bao giờ được gọi, database không đổi.

Vì sao DTO lại cần thiết? Nếu controller trả thẳng hàng database: client thấy tên cột nội bộ, kiểu `numeric` của PostgreSQL thường được driver trả về dạng chuỗi (`'200.00'`), và một ngày nào đó bảng có thêm cột nhạy cảm (ví dụ `internal_note`) thì nó tự động lộ ra API. DTO chính là "View" của MVC trong thế giới API: nơi quyết định **cái gì** được rời khỏi server và **dưới dạng nào**.
:::
:::en
If the same request is sent with `quantity: 9`, the service throws `ConflictError` at the `5 >= 9` check. The controller doesn't need to know which error it is; it passes it to `next(err)`, and the error handler maps it to `409`. The repository's `create` is never called and the database is unchanged.

Why is the DTO necessary? If the controller returned the raw database row: clients would see internal column names, PostgreSQL `numeric` values are typically returned by the driver as strings (`'200.00'`), and the day the table gains a sensitive column (say `internal_note`) it automatically leaks into the API. The DTO is MVC's "View" in the API world: the place that decides **what** leaves the server and **in what shape**.
:::

:::vi
## 8. Cấu trúc thư mục: theo lớp hay theo tính năng?

Có hai cách tổ chức chính:

**Theo lớp (layer-based / by technical role):** gom tất cả controller vào một thư mục, tất cả service vào một thư mục... Dễ hiểu cho project nhỏ. Nhưng khi có 30 tính năng, sửa một tính năng phải nhảy qua 4–5 thư mục khác nhau, và không nhìn vào đâu để biết "tính năng orders gồm những gì".

**Theo tính năng (feature-based / by module):** mỗi tính năng (users, orders, products) là một thư mục chứa đủ route, controller, service, repository, schema và test của nó. Code liên quan nằm cạnh nhau, dễ tìm, dễ xóa cả tính năng, dễ giao cho một nhóm. Đây là cách được ưa chuộng cho project vừa và lớn; NestJS cũng tổ chức theo module như vậy. Lưu ý: chia theo tính năng không thay thế việc chia lớp, mà là chia lớp **bên trong** mỗi tính năng.

Khi tính năng A cần dữ liệu của tính năng B, hãy để service A gọi **service** của B (qua hàm công khai của module B), thay vì chọc thẳng vào repository hay bảng của B. Như vậy quy tắc nghiệp vụ của B vẫn chỉ nằm ở một chỗ.

Dù chọn cách nào, những thứ dùng chung (cấu hình, kết nối database, middleware, xử lý lỗi, logger) nên nằm ở các thư mục riêng như `config/`, `shared/` hay `common/`. Ngoài ra nên tách `app.ts` (tạo và cấu hình ứng dụng) khỏi `server.ts` (gọi `listen`), để integration test có thể import `app` và gửi request vào nó (ví dụ bằng supertest) mà không mở cổng mạng thật.
:::
:::en
## 8. Folder structure: by layer or by feature?

Two main approaches:

**By layer (by technical role):** all controllers in one folder, all services in another... Easy to grasp for small projects. But with 30 features, changing one feature means jumping across 4–5 folders, and there's no single place that tells you "what the orders feature consists of".

**By feature (by module):** each feature (users, orders, products) is a folder containing its own routes, controller, service, repository, schemas and tests. Related code lives together: easy to find, easy to delete a whole feature, easy to hand to one team. This is the preferred approach for medium and large projects; NestJS organizes code into modules the same way. Note that splitting by feature doesn't replace layering; it's layering **inside** each feature.

When feature A needs feature B's data, have A's service call B's **service** (through module B's public functions) instead of reaching straight into B's repository or tables. That way B's business rules stay in one place.

Either way, shared things (configuration, database connection, middleware, error handling, logger) belong in separate folders like `config/`, `shared/` or `common/`. It's also good to separate `app.ts` (creates and configures the app) from `server.ts` (calls `listen`), so integration tests can import `app` and send requests to it (e.g. with supertest) without opening a real network port.
:::

```text
By layer                         By feature (preferred as projects grow)
src/                             src/
├── controllers/                 ├── modules/
│   ├── user.controller.ts       │   ├── users/
│   └── order.controller.ts      │   │   ├── user.routes.ts
├── services/                    │   │   ├── user.controller.ts
│   ├── user.service.ts          │   │   ├── user.service.ts
│   └── order.service.ts         │   │   ├── user.repository.ts
├── repositories/                │   │   ├── user.schema.ts      (validation)
│   ├── user.repository.ts       │   │   └── user.service.test.ts
│   └── order.repository.ts      │   └── orders/ ...
├── routes/                      ├── shared/
│   └── index.ts                 │   ├── middleware/  (auth, error handler)
├── middleware/                  │   ├── errors.ts
├── config/                      │   └── logger.ts
├── app.ts                       ├── config/          (env, db connection)
└── server.ts                    ├── app.ts           (build the app)
                                 └── server.ts        (app.listen)
```

:::vi
## 9. Trong thực tế: các framework ánh xạ MVC thế nào, và khi nào không cần nhiều lớp

Các framework lớn đều có sẵn "chỗ" cho từng lớp, chỉ khác tên gọi:

- **NestJS:** `@Controller` cho controller, `@Injectable` provider cho service, repository qua TypeORM/Prisma; DI container tự tiêm phụ thuộc.
- **Spring Boot:** `@RestController`, `@Service`, `@Repository` (thường là interface Spring Data). Cấu trúc ba lớp này gần như mặc định trong dự án Java.
- **Django:** model (ORM) là trung tâm, "view" của Django thực chất đóng vai controller, còn template là view. Logic nghiệp vụ thường nằm trong model hoặc một module service tự tạo.
- **Rails, Laravel:** controller và model (Active Record) là chính; khi logic lớn dần, cộng đồng thường thêm "service object".
- **Express, Fastify:** không ép gì cả, bạn tự tổ chức như ví dụ ở trên.

**Khi nào không cần đủ bốn lớp?** Một script nội bộ hay một prototype có năm endpoint CRUD đơn giản thì controller gọi thẳng repository là đủ; thêm service chỉ để "chuyển tiếp" mỗi lời gọi là thừa. Dấu hiệu nên tách thêm lớp: logic bắt đầu lặp lại, cần gọi cùng logic từ nhiều điểm vào, hoặc muốn unit test quy tắc nghiệp vụ. Cấu trúc nên lớn lên theo độ phức tạp, không đi trước nó quá xa.
:::
:::en
## 9. In practice: how frameworks map MVC, and when you don't need many layers

Major frameworks all have a ready "slot" for each layer, just with different names:

- **NestJS:** `@Controller` for controllers, `@Injectable` providers for services, repositories via TypeORM/Prisma; the DI container injects dependencies.
- **Spring Boot:** `@RestController`, `@Service`, `@Repository` (often a Spring Data interface). This three-layer shape is almost the default in Java projects.
- **Django:** the model (ORM) is central; Django's "view" actually plays the controller role, and templates are the view. Business logic often lives in models or a hand-made service module.
- **Rails, Laravel:** controllers and models (Active Record) are the main pieces; as logic grows, the community often adds "service objects".
- **Express, Fastify:** impose nothing; you organize it yourself as in the example above.

**When don't you need all four layers?** An internal script or a prototype with five simple CRUD endpoints is fine with controllers calling repositories directly; adding a service that only forwards each call is noise. Signs it's time to add a layer: logic starts repeating, the same logic must be called from several entry points, or you want to unit test business rules. Structure should grow with complexity, not run far ahead of it.
:::

:::vi
## 10. Lỗi hay gặp

- **Fat controller:** controller chứa SQL và quy tắc nghiệp vụ, không tái sử dụng hay test được.
- **Service phụ thuộc HTTP:** truyền `req`, `res` vào service, hoặc service gọi `res.status()` hay ném lỗi kèm status code HTTP. Service khi đó chỉ dùng được trong Express.
- **Phụ thuộc ngược:** repository gọi service, hoặc service A và B gọi vòng tròn lẫn nhau.
- **Sai thứ tự middleware:** đặt route trước `express.json()` (nên `req.body` là `undefined`), hoặc đặt error handler trước route (nên nó không bao giờ bắt được lỗi).
- **Quên gọi `next(err)` trong handler `async` ở Express 4:** lỗi thành unhandled rejection, request treo.
- **Over-engineering:** project CRUD nhỏ mà có 7 lớp, interface cho mọi thứ, mỗi thay đổi nhỏ phải sửa 6 file.
- **Trả nguyên entity database ra API:** lộ trường nội bộ như `password_hash`. Nên có bước chuyển thành DTO.
- **Thư mục `utils/` khổng lồ** chứa mọi thứ không biết đặt đâu.
- **Logic nghiệp vụ nằm trong middleware** mà lẽ ra thuộc về service, khiến luồng xử lý khó theo dõi.
:::
:::en
## 10. Common mistakes

- **Fat controllers:** controllers with SQL and business rules, impossible to reuse or test.
- **HTTP-dependent services:** passing `req` and `res` into services, or services calling `res.status()` or throwing errors that carry HTTP status codes. Such services only work inside Express.
- **Reversed dependencies:** a repository calling a service, or services A and B calling each other in a cycle.
- **Wrong middleware order:** routes registered before `express.json()` (so `req.body` is `undefined`), or the error handler registered before the routes (so it never catches anything).
- **Forgetting `next(err)` in an `async` handler on Express 4:** the error becomes an unhandled rejection and the request hangs.
- **Over-engineering:** a small CRUD project with 7 layers and an interface for everything, where every small change touches 6 files.
- **Returning raw database entities from the API:** leaks internal fields like `password_hash`. Map them to a DTO.
- **A giant `utils/` folder** holding everything that had no obvious home.
- **Business logic in middleware** that really belongs in a service, making the request flow hard to follow.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. MVC là gì? Mỗi thành phần làm gì? / What is MVC, and what does each part do?</summary>

:::vi
MVC là mô hình chia ứng dụng thành ba phần để tách trách nhiệm. Model giữ dữ liệu và quy tắc gắn với dữ liệu, thường làm việc với database. View là phần trình bày, có thể là template HTML hoặc JSON trong API. Controller nhận request, gọi model, rồi chọn view để trả về; nó là người điều phối và nên mỏng. Ý quan trọng nhất là model không phụ thuộc vào giao diện, nên có thể đổi cách hiển thị mà không sửa logic. Lợi ích là code dễ đọc, dễ bảo trì, nhiều người làm song song được.
:::
:::en
MVC splits an application into three parts to separate concerns. The Model holds data and the rules tied to it, usually working with the database. The View is the presentation, an HTML template or JSON in an API. The Controller receives the request, calls the model, and picks the view to return; it's a coordinator and should stay thin. The key idea is that the model doesn't depend on the UI, so you can change the presentation without touching the logic. The benefits are readable, maintainable code and parallel work.
:::

</details>

<details>
<summary>Q2. Logic nghiệp vụ nên đặt ở controller, model hay service? Vì sao? / Should business logic live in the controller, model or service? Why?</summary>

:::vi
Em đặt ở lớp service. Controller chỉ nên lo phần HTTP: đọc request, gọi service, map kết quả thành status code. Nếu logic nằm trong controller thì không gọi lại được từ cron job hay queue consumer, và muốn test phải giả lập cả request. Repository hay model nên chỉ lo truy cập dữ liệu. Service đứng giữa, không biết gì về HTTP, nhận dữ liệu thuần và ném lỗi nghiệp vụ, nên tái sử dụng được và unit test được bằng cách truyền vào repository giả. Quy tắc nhỏ gắn chặt với một entity, như đơn hàng ở trạng thái nào thì được hủy, vẫn có thể đặt trong model.
:::
:::en
I put it in the service layer. The controller should only handle HTTP: read the request, call the service, map the result to a status code. Logic in the controller can't be reused from a cron job or queue consumer, and testing it means faking a whole request. The repository or model should only handle data access. The service sits in between, knows nothing about HTTP, takes plain data and throws domain errors, so it's reusable and unit-testable by passing in a fake repository. Small rules tightly bound to one entity, like which order states allow cancellation, can still live in the model.
:::

</details>

<details>
<summary>Q3. Một route Express không bao giờ trả response, client cứ chờ mãi. Bạn debug thế nào? / An Express route never responds and the client waits forever. How do you debug it?</summary>

:::vi
Express không tự đi tiếp hay tự trả lời: mỗi middleware phải hoặc gọi `next()`, hoặc gửi response, hoặc gọi `next(err)`. Request treo nghĩa là có một hàm trong chuỗi không làm việc nào trong ba việc đó. Em sẽ kiểm tra theo thứ tự: một middleware tự viết có nhánh `if` quên gọi `next()`; một handler `async` ném lỗi trên Express 4 mà không có `try/catch` gọi `next(err)`, nên lỗi thành unhandled rejection; hoặc một lời gọi database đang chờ mãi vì connection pool cạn. Cách làm là thêm log ở đầu mỗi middleware hoặc dùng debugger để xem request dừng ở đâu, và bật cảnh báo unhandled rejection. Về lâu dài, nâng lên Express 5 hoặc dùng wrapper cho handler `async`, và đặt timeout cho truy vấn.
:::
:::en
Express neither moves on nor responds by itself: each middleware must call `next()`, send a response, or call `next(err)`. A hanging request means some function in the chain did none of those. I'd check in order: a custom middleware with an `if` branch that forgets `next()`; an `async` handler on Express 4 that throws without a `try/catch` calling `next(err)`, so the error becomes an unhandled rejection; or a database call waiting forever because the connection pool is exhausted. To find it, I'd log at the start of each middleware or use a debugger to see where the request stops, and watch for unhandled rejection warnings. Longer term, move to Express 5 or wrap `async` handlers, and set query timeouts.
:::

</details>

<details>
<summary>Q4. Bạn tổ chức thư mục một project Express mới thế nào? / How would you structure a new Express project?</summary>

:::vi
Em tổ chức theo tính năng: `src/modules/users`, `src/modules/orders`, mỗi module có routes, controller, service, repository, schema validate và test. Những thứ dùng chung như middleware xác thực, error handler, logger để trong `src/shared`; cấu hình và kết nối database trong `src/config` và đọc từ biến môi trường. Em tách `app.ts` tạo ứng dụng khỏi `server.ts` gọi `listen` để integration test import được app. Module này cần dữ liệu module kia thì gọi qua service của nó, không đọc thẳng bảng. Nếu project rất nhỏ thì cấu trúc theo lớp cũng ổn, quan trọng là nhất quán và các lớp không phụ thuộc ngược.
:::
:::en
I'd organize by feature: `src/modules/users`, `src/modules/orders`, each with routes, controller, service, repository, validation schemas and tests. Shared things like auth middleware, the error handler and logger go in `src/shared`; config and the database connection in `src/config`, read from environment variables. I'd split `app.ts`, which builds the app, from `server.ts`, which calls `listen`, so integration tests can import the app. When one module needs another's data it goes through that module's service, not its tables. For a very small project, layer-based is fine too; what matters is consistency and no reversed dependencies.
:::

</details>

<details>
<summary>Q5. Trong REST API thì "View" của MVC là gì? / In a REST API, what is the "View" in MVC?</summary>

:::vi
Trong API không có template HTML, nên view chính là representation trả cho client, thường là JSON. Tốt nhất là có một bước rõ ràng để biến entity thành response, gọi là DTO, serializer hay presenter: chọn trường nào được trả ra, đổi tên trường từ `snake_case` sang `camelCase`, định dạng ngày giờ, ép kiểu số. Bước này giúp không lộ trường nhạy cảm như `password_hash`, và giữ API ổn định ngay cả khi cấu trúc bảng thay đổi.
:::
:::en
An API has no HTML templates, so the view is the representation sent to the client, usually JSON. Ideally there's an explicit step that turns an entity into a response, called a DTO, serializer or presenter: choosing which fields to expose, renaming `snake_case` to `camelCase`, formatting dates, coercing numbers. It prevents leaking sensitive fields like `password_hash` and keeps the API stable even when the table structure changes.
:::

</details>

:::vi
## 12. Tóm tắt

- Tách trách nhiệm giúp code dễ đọc, dễ test, dễ thay đổi; "fat route" là dấu hiệu cần tách.
- MVC gốc sinh ra cho GUI desktop; ý cốt lõi là model độc lập với giao diện. Web MVC là một vòng request–response một chiều.
- Express là một chuỗi layer: mỗi middleware phải gọi `next()`, trả response, hoặc `next(err)` để nhảy tới error handler. Thứ tự `app.use` quyết định `req` có gì.
- Backend API thường dùng route → controller → service → repository; phụ thuộc chỉ đi xuống.
- Controller chỉ lo HTTP, service chứa logic và không biết `req`/`res`, repository chỉ lo database; DTO là "view" của API.
- Cấu trúc theo tính năng phù hợp khi project lớn; tách `app.ts` và `server.ts`.
- Đừng over-engineer: cấu trúc lớn lên theo độ phức tạp của project.
:::
:::en
## 12. Summary

- Separation of concerns makes code readable, testable and changeable; a "fat route" signals it's time to split.
- Original MVC was built for desktop GUIs; its core idea is a model independent of the UI. Web MVC is a one-way request–response pass.
- Express is a chain of layers: each middleware must call `next()`, respond, or call `next(err)` to jump to the error handler. The order of `app.use` decides what `req` contains.
- Backend APIs usually use route → controller → service → repository; dependencies only point downward.
- Controllers handle HTTP only, services hold logic and don't know `req`/`res`, repositories only talk to the database; the DTO is the API's "view".
- Feature-based structure suits growing projects; split `app.ts` from `server.ts`.
- Don't over-engineer: let structure grow with the project's complexity.
:::
