---
title_vi: Xây một ứng dụng CRUD hoàn chỉnh
title_en: Building a complete CRUD app
summary_vi: CRUD (Create, Read, Update, Delete) là bài tập kinh điển và cũng là phần lớn công việc thật. Bài này theo chân một thao tác từ cú click trên React, qua HTTP, Express, ORM, tới câu SQL trong PostgreSQL rồi quay về giao diện; giải thích ý nghĩa của từng method và status code, cách đồng bộ UI sau khi ghi, và những chi tiết khiến một CRUD "chạy được" khác một CRUD "làm đúng".
summary_en: CRUD (Create, Read, Update, Delete) is the classic exercise and also most of real-world work. This article follows a single action from a click in React, through HTTP, Express and the ORM, down to the SQL statement in PostgreSQL and back to the UI; it explains what each method and status code means, how to sync the UI after a write, and the details that separate a CRUD that "works" from one done right.
tags: fullstack, crud, rest, react, express, interview
---

:::vi
## 1. Vấn đề: CRUD trông đơn giản nhưng dễ làm ẩu

Hầu hết ứng dụng doanh nghiệp là CRUD: quản lý sản phẩm, đơn hàng, nhân viên, bài viết. **CRUD** là viết tắt của bốn thao tác cơ bản trên dữ liệu: **C**reate (tạo), **R**ead (đọc), **U**pdate (sửa), **D**elete (xóa). Vì quá quen thuộc nên CRUD là bài tập phỏng vấn và bài test về nhà phổ biến nhất cho Fresher.

Người phỏng vấn không chấm "có chạy không" mà chấm:
- API có đúng chuẩn REST, đúng status code không? Bạn có giải thích được *vì sao* xóa dùng `DELETE` mà không dùng `GET` không?
- Server có validate dữ liệu, có xử lý trường hợp không tìm thấy, có chặn người dùng sửa dữ liệu của người khác không?
- Giao diện có trạng thái loading, lỗi, danh sách rỗng không? Sau khi tạo, sửa, xóa, danh sách có cập nhật đúng không?
- Code có tách lớp rõ ràng hay nhồi hết vào một file?

Để trả lời tốt, bạn cần hình dung được **một thao tác đi qua những đâu** và mỗi lớp chịu trách nhiệm gì. Bài này dùng ví dụ **quản lý công việc (task)** với Express + PostgreSQL (qua Prisma ORM) ở server và React ở client. Chi tiết từng phía có ở các bài [REST API](#/backend/fresher/rest-api), [SQL cơ bản](#/backend/fresher/sql-basics), [ORM](#/backend/junior/orm) và [React cơ bản](#/frontend/junior/react-basics). Hành trình mạng bên dưới (DNS, TCP, TLS) có ở bài [mô hình client-server](#/fullstack/fresher/client-server).
:::
:::en
## 1. The problem: CRUD looks simple but is easy to do sloppily

Most business applications are CRUD: managing products, orders, employees, posts. **CRUD** stands for the four basic operations on data: **C**reate, **R**ead, **U**pdate and **D**elete. Because it's so familiar, CRUD is the most common interview exercise and take-home test for Freshers.

Interviewers don't grade "does it run" but:
- Does the API follow REST conventions and use the right status codes? Can you explain *why* deleting uses `DELETE` and not `GET`?
- Does the server validate data, handle the not-found case, and stop users from editing other people's data?
- Does the UI have loading, error and empty states? After create, update and delete, does the list update correctly?
- Is the code layered clearly, or is everything crammed into one file?

To answer well you need a mental picture of **where a single action travels** and what each layer is responsible for. This article uses a **task manager** example with Express + PostgreSQL (via the Prisma ORM) on the server and React on the client. Single-side depth is in [REST API](#/backend/fresher/rest-api), [SQL basics](#/backend/fresher/sql-basics), [ORM](#/backend/junior/orm) and [React basics](#/frontend/junior/react-basics). The network journey underneath (DNS, TCP, TLS) is in [the client-server model](#/fullstack/fresher/client-server).
:::

:::vi
## 2. Bức tranh tổng thể: một thao tác đi qua những lớp nào

Một ứng dụng CRUD fullstack gồm các lớp xếp chồng. Mỗi lớp chỉ nói chuyện với lớp ngay cạnh nó và chỉ lo một việc:

1. **Component React**: hiển thị dữ liệu, nhận thao tác của người dùng, giữ *state* (trạng thái) của màn hình: danh sách, đang tải, lỗi.
2. **Module API phía client**: biết URL, method, header; chuyển object JS thành JSON, gửi bằng `fetch`, và biến response lỗi thành `Error` có nghĩa. Component không cần biết những chi tiết này.
3. **HTTP qua mạng**: request gồm method, URL, header và body. Đây là "hợp đồng" giữa hai phía.
4. **Express middleware và router**: parse body JSON, tìm handler khớp với method + đường dẫn.
5. **Handler (controller)**: đọc input, validate, gọi lớp dữ liệu, chọn status code.
6. **ORM (Prisma)**: dịch lời gọi hàm như `prisma.task.create(...)` thành câu SQL có tham số, gửi qua connection tới database, rồi chuyển các dòng kết quả thành object JS.
7. **PostgreSQL**: kiểm tra ràng buộc, ghi dữ liệu bền vững, trả kết quả.

Vì sao phải tách lớp như vậy? Vì mỗi lớp thay đổi vì những lý do khác nhau. Đổi giao diện không nên phải sửa SQL; đổi từ Prisma sang ORM khác không nên phải sửa component. Tách lớp còn giúp test từng phần riêng. Sơ đồ dưới đây cho thấy chiều đi của request và chiều về của response.
:::
:::en
## 2. The big picture: which layers one action passes through

A fullstack CRUD app is a stack of layers. Each layer talks only to its neighbours and has one job:

1. **React component**: renders data, takes user actions, holds the screen's *state*: the list, loading, error.
2. **Client API module**: knows URLs, methods and headers; turns JS objects into JSON, sends them with `fetch`, and turns error responses into meaningful `Error`s. Components don't need to know any of this.
3. **HTTP over the network**: a request has a method, URL, headers and a body. This is the "contract" between the two sides.
4. **Express middleware and router**: parse the JSON body and find the handler matching the method + path.
5. **Handler (controller)**: reads input, validates it, calls the data layer, picks the status code.
6. **ORM (Prisma)**: translates a call like `prisma.task.create(...)` into a parameterized SQL statement, sends it over a connection to the database, and turns result rows into JS objects.
7. **PostgreSQL**: checks constraints, stores data durably, returns results.

Why layer things like this? Because each layer changes for different reasons. Changing the UI shouldn't require touching SQL; switching from Prisma to another ORM shouldn't require touching components. Layers also let you test each part separately. The diagram below shows the request going down and the response coming back.
:::

```mermaid
flowchart LR
    subgraph Browser["Browser"]
        C["React component (state)"] --> A["API module (fetch, JSON)"]
    end
    subgraph Server["Node.js server"]
        M["express.json middleware"] --> R["Router: method + path"]
        R --> H["Handler: validate, status code"]
        H --> O["Prisma ORM"]
    end
    A -- "HTTP request" --> M
    O -- "parameterized SQL" --> D[("PostgreSQL")]
    D -- "rows" --> O
    H -- "HTTP response (status + JSON)" --> A
    A -- "data or Error" --> C
```

:::vi
## 3. Ánh xạ CRUD qua ba lớp và ý nghĩa của HTTP method

Mỗi thao tác CRUD có một "hình dạng" ở từng lớp:
:::
:::en
## 3. Mapping CRUD across three layers, and what HTTP methods mean

Each CRUD operation has a "shape" in every layer:
:::

| Thao tác / Operation | SQL | REST endpoint | Success status | UI |
|---|---|---|---|---|
| Create | `INSERT` | `POST /api/tasks` | `201 Created` | Create form |
| Read (list) | `SELECT ... LIMIT` | `GET /api/tasks` | `200 OK` | List |
| Read (one) | `SELECT ... WHERE id` | `GET /api/tasks/:id` | `200 OK` | Detail page |
| Update | `UPDATE` | `PATCH /api/tasks/:id` (or `PUT`) | `200 OK` | Edit form, toggle |
| Delete | `DELETE` | `DELETE /api/tasks/:id` | `204 No Content` | Delete button + confirm |

:::vi
Bảng trên không phải quy ước tùy tiện. Chuẩn HTTP gán cho mỗi method hai tính chất, và cả hạ tầng web (trình duyệt, proxy, cache, crawler, thư viện retry) dựa vào chúng:

- **Safe (an toàn)**: method chỉ đọc, không được thay đổi dữ liệu trên server. `GET` và `HEAD` là safe. Vì vậy trình duyệt được phép *prefetch* link, crawler của công cụ tìm kiếm được phép đi theo mọi link `GET`, cache được phép trả bản lưu sẵn. Nếu bạn làm `GET /tasks/5/delete`, một crawler đi ngang hay tính năng prefetch có thể xóa dữ liệu mà không ai bấm gì.
- **Idempotent (lũy đẳng)**: gửi một lần hay gửi N lần giống hệt nhau thì **trạng thái cuối trên server** như nhau. `GET`, `PUT`, `DELETE` là idempotent. `DELETE /tasks/5` lần một xóa bản ghi, lần hai không còn gì để xóa (có thể trả `404`), nhưng trạng thái cuối vẫn là "task 5 không tồn tại". Nhờ tính chất này, client hoặc proxy có thể **gửi lại an toàn** khi mạng chập chờn và không biết request trước đã tới hay chưa.
- `POST` **không** idempotent: gửi hai lần là tạo hai task. Đây là gốc của lỗi double submit (xem phần 9).
- `PATCH` không được chuẩn đảm bảo idempotent. `PATCH { done: true }` thực tế lặp lại vẫn ra cùng kết quả, nhưng `PATCH { increment: 1 }` thì không.

**`PUT` và `PATCH` khác nhau thế nào?** `PUT` nghĩa là "thay thế toàn bộ resource bằng nội dung này". Nếu body thiếu trường `done`, về lý thuyết server phải coi `done` là bị xóa hoặc về mặc định. `PATCH` nghĩa là "chỉ sửa những trường tôi gửi". Form sửa vài trường hay nút toggle thường dùng `PATCH` vì client không cần gửi lại toàn bộ object, và không vô tình ghi đè trường mà người khác vừa sửa.

**Status code** là cách server nói kết quả bằng con số mà mọi client đều hiểu, không cần đọc body:
- `200 OK`: thành công, body chứa dữ liệu. `201 Created`: đã tạo resource mới; nên kèm header `Location` trỏ tới URL của nó. `204 No Content`: thành công, không có body (hay dùng cho `DELETE`).
- `400 Bad Request`: dữ liệu gửi lên sai. `401`: chưa đăng nhập. `403`: đã đăng nhập nhưng không có quyền. `404`: không tìm thấy. `409 Conflict`: xung đột, ví dụ trùng mã duy nhất.
- `500`: lỗi phía server mà client không làm gì được.

Phân biệt 4xx và 5xx quan trọng vì nó quyết định **ai phải sửa**: 4xx là client gửi sai, retry nguyên request cũng vô ích; 5xx là server lỗi, thử lại sau có thể thành công. Hệ thống monitoring cũng thường chỉ cảnh báo khi tỉ lệ 5xx tăng.

Một vài quy ước còn lại: **URL là danh từ số nhiều**, hành động nằm ở method (`POST /api/tasks`, không phải `POST /api/createTask`); **ID do server sinh**; **danh sách luôn có giới hạn**, không bao giờ trả cả bảng (phân trang nói kỹ ở [phân trang end-to-end](#/fullstack/junior/pagination-e2e)).
:::
:::en
The table isn't arbitrary convention. The HTTP standard gives each method two properties, and the whole web infrastructure (browsers, proxies, caches, crawlers, retry libraries) relies on them:

- **Safe**: the method only reads and must not change server data. `GET` and `HEAD` are safe. That's why browsers may *prefetch* links, search engine crawlers may follow every `GET` link, and caches may serve stored copies. If you build `GET /tasks/5/delete`, a passing crawler or a prefetch feature can delete data without anyone clicking anything.
- **Idempotent**: sending a request once or N identical times leaves the **same final state on the server**. `GET`, `PUT` and `DELETE` are idempotent. `DELETE /tasks/5` deletes the record the first time; the second time there's nothing to delete (it may return `404`), but the final state is still "task 5 doesn't exist". Thanks to this property, a client or proxy can **safely resend** when the network is flaky and it doesn't know whether the previous request arrived.
- `POST` is **not** idempotent: send it twice, get two tasks. That's the root of the double-submit bug (see section 9).
- `PATCH` isn't guaranteed idempotent by the standard. `PATCH { done: true }` in practice gives the same result when repeated, but `PATCH { increment: 1 }` doesn't.

**How do `PUT` and `PATCH` differ?** `PUT` means "replace the whole resource with this content". If the body lacks the `done` field, in theory the server should treat `done` as removed or reset to its default. `PATCH` means "change only the fields I send". Edit forms touching a few fields and toggle buttons usually use `PATCH`, because the client doesn't have to resend the whole object and won't accidentally overwrite a field someone else just changed.

**Status codes** are how the server states the outcome as a number every client understands without reading the body:
- `200 OK`: success, body holds data. `201 Created`: a new resource was created; ideally with a `Location` header pointing to its URL. `204 No Content`: success, no body (common for `DELETE`).
- `400 Bad Request`: the submitted data is wrong. `401`: not logged in. `403`: logged in but not allowed. `404`: not found. `409 Conflict`: a conflict, such as a duplicate unique code.
- `500`: a server-side failure the client can't do anything about.

Distinguishing 4xx from 5xx matters because it says **who has to fix it**: 4xx means the client sent something wrong, so retrying the same request is pointless; 5xx means the server failed, so retrying later may work. Monitoring systems also typically alert only when the 5xx rate rises.

The remaining conventions: **URLs are plural nouns** and the action is the method (`POST /api/tasks`, not `POST /api/createTask`); **the server generates IDs**; **lists are always bounded**, never the whole table (pagination is covered in [pagination end to end](#/fullstack/junior/pagination-e2e)).
:::

:::vi
## 4. Lớp dữ liệu: schema và chuyện gì xảy ra khi INSERT

Bắt đầu từ dữ liệu, vì dữ liệu sống lâu hơn mọi giao diện. Mỗi bảng nên có khóa chính, ràng buộc `NOT NULL`, và thời điểm tạo/cập nhật. Ràng buộc trong database là **tuyến phòng thủ cuối cùng**: dù code validate có bug hay có một script khác ghi thẳng vào bảng, database vẫn từ chối dữ liệu vô lý.

Khi server gửi `INSERT INTO tasks (title) VALUES ($1) RETURNING *` với tham số `'Học SQL'`, PostgreSQL làm đại khái theo thứ tự:

1. **Parse và plan**: đọc câu lệnh, xác định bảng và cột. Giá trị `'Học SQL'` được gửi **tách riêng** khỏi câu lệnh (đó là ý nghĩa của `$1`), nên dù người dùng gõ `'); DROP TABLE tasks; --` thì nó cũng chỉ là một chuỗi bình thường. Đây là lý do ORM và query có tham số chống được **SQL injection**.
2. **Điền giá trị mặc định**: cột `id` kiểu `SERIAL` lấy số tiếp theo từ một **sequence** (bộ đếm riêng của database); `done` thành `false`; `created_at`, `updated_at` thành `now()`.
3. **Kiểm tra ràng buộc**: `title` có `NULL` không, có dài quá 200 ký tự không; khóa chính có trùng không (kiểm tra qua index của khóa chính). Vi phạm thì cả câu lệnh bị từ chối, không có dòng nào được ghi.
4. **Ghi dòng mới** vào bảng và index, đồng thời ghi vào **WAL** (write-ahead log, nhật ký ghi trước) để nếu máy sập thì vẫn khôi phục được.
5. **Commit**: nếu không ở trong transaction tường minh, mỗi câu lệnh tự commit. Từ lúc này dữ liệu bền vững và các kết nối khác nhìn thấy nó.
6. **`RETURNING *`** trả lại chính dòng vừa ghi, kèm `id` và các giá trị mặc định do database sinh. Nhờ vậy server không cần chạy thêm một câu `SELECT`.

Một hệ quả hay bị hỏi: sequence **không quay lui** khi câu lệnh hoặc transaction thất bại. Nếu lần insert thứ ba bị lỗi ràng buộc sau khi đã lấy số 3, lần sau sẽ nhận số 4. ID có "lỗ hổng" là bình thường; đừng dùng ID để đếm số bản ghi.
:::
:::en
## 4. The data layer: schema, and what happens on INSERT

Start from the data, because data outlives every UI. Every table should have a primary key, `NOT NULL` constraints and created/updated timestamps. Database constraints are **the last line of defence**: even if your validation code has a bug or another script writes straight into the table, the database still rejects nonsense.

When the server sends `INSERT INTO tasks (title) VALUES ($1) RETURNING *` with the parameter `'Learn SQL'`, PostgreSQL roughly does this, in order:

1. **Parse and plan**: read the statement, resolve the table and columns. The value `'Learn SQL'` is sent **separately** from the statement (that's what `$1` means), so even if a user types `'); DROP TABLE tasks; --` it's just an ordinary string. That's why ORMs and parameterized queries prevent **SQL injection**.
2. **Fill in defaults**: the `SERIAL` column `id` takes the next number from a **sequence** (a counter object inside the database); `done` becomes `false`; `created_at` and `updated_at` become `now()`.
3. **Check constraints**: is `title` `NULL`, is it longer than 200 characters; is the primary key duplicated (checked through the primary key index). Any violation rejects the whole statement and no row is written.
4. **Write the new row** to the table and its indexes, and record it in the **WAL** (write-ahead log) so it can be recovered if the machine crashes.
5. **Commit**: outside an explicit transaction, each statement commits on its own. From now on the data is durable and other connections can see it.
6. **`RETURNING *`** sends back the row just written, including the `id` and defaults the database generated. So the server doesn't need an extra `SELECT`.

A frequently asked consequence: sequences **don't roll back** when a statement or transaction fails. If the third insert fails a constraint after taking number 3, the next one gets 4. Gaps in IDs are normal; never use IDs to count records.
:::

```sql
CREATE TABLE tasks (
  id          SERIAL PRIMARY KEY,
  title       VARCHAR(200) NOT NULL,
  done        BOOLEAN      NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- What the server effectively sends for "create a task" (value bound separately as $1)
INSERT INTO tasks (title) VALUES ($1) RETURNING *;
-- → id=1, title='Learn SQL', done=false, created_at=..., updated_at=...
```

```prisma
// prisma/schema.prisma (the same table described for the Prisma ORM)
model Task {
  id        Int      @id @default(autoincrement())
  title     String   @db.VarChar(200)
  done      Boolean  @default(false)
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  @@map("tasks")
}
```

:::vi
Lưu ý `@updatedAt` của Prisma: giá trị này do **Prisma** gán mỗi khi bạn update qua Prisma, không phải do database tự cập nhật. Nếu ai đó sửa bảng bằng SQL trực tiếp, `updated_at` sẽ không đổi trừ khi bạn tự viết trigger.
:::
:::en
Note Prisma's `@updatedAt`: **Prisma** sets this value whenever you update through Prisma; the database doesn't update it by itself. If someone edits the table with raw SQL, `updated_at` won't change unless you add a trigger yourself.
:::

:::vi
## 5. Lớp API: request đi qua Express như thế nào

Express xử lý mỗi request bằng một **chuỗi middleware** theo đúng thứ tự bạn gọi `app.use`. Mỗi middleware là một hàm `(req, res, next)`: nó có thể đọc hoặc sửa `req`, trả response luôn, hoặc gọi `next()` để chuyển cho hàm tiếp theo. Với request `POST /api/tasks` mang body `{"title":"Học SQL"}`:

1. **Node.js nhận byte từ socket** và parse phần đầu thành method, URL, header. Body chưa được đọc: nó vẫn là một luồng (stream) byte.
2. **`express.json()`** kiểm tra header `Content-Type`. Nếu là `application/json`, nó đọc hết body (có giới hạn kích thước, ở đây 100kb để chặn payload khổng lồ), `JSON.parse`, rồi gán kết quả vào `req.body`. Nếu `Content-Type` không khớp, nó bỏ qua và `req.body` rỗng (object rỗng ở Express 4, `undefined` ở Express 5). Đây là lý do client **phải** gửi header `Content-Type: application/json`. Nếu JSON sai cú pháp, middleware gọi `next(err)` với lỗi 400.
3. **`app.use('/api/tasks', tasks)`** khớp tiền tố đường dẫn và giao cho router con. Trong router, đường dẫn còn lại là `/`.
4. **Router** duyệt các route đã khai báo theo thứ tự, tìm route khớp **cả method lẫn đường dẫn**: `tasks.post('/')`. Với `GET /api/tasks/5`, route `/:id` khớp và `req.params.id` là chuỗi `'5'` (luôn là string, phải tự chuyển sang số).
5. **Handler** validate, gọi Prisma, chọn status và gửi response. Gọi `res.json()` sẽ đặt `Content-Type`, serialize object và kết thúc response.
6. **Nếu có lỗi bất ngờ** (database sập), handler gọi `next(e)`. Express bỏ qua các middleware thường và nhảy tới **error handler**, loại middleware có bốn tham số `(err, req, res, next)`. Nó log chi tiết ở server và trả thông điệp chung chung cho client.

Một chi tiết theo phiên bản: ở **Express 4**, nếu handler `async` ném lỗi mà bạn không bắt, Promise bị reject nhưng Express không biết, request bị treo tới khi timeout. Vì thế code dưới đây bọc `try/catch` và gọi `next(e)`. Từ **Express 5**, Promise bị reject được tự động chuyển tới error handler.

Ở dự án thật, phần truy cập dữ liệu nên tách ra service/repository (xem [kiến trúc phân lớp](#/backend/junior/layered-architecture)); ở đây gộp lại cho ngắn.
:::
:::en
## 5. The API layer: how a request travels through Express

Express handles each request with a **middleware chain**, in exactly the order you called `app.use`. Each middleware is a function `(req, res, next)`: it can read or modify `req`, send a response right away, or call `next()` to pass control on. For `POST /api/tasks` carrying the body `{"title":"Learn SQL"}`:

1. **Node.js receives bytes from the socket** and parses the head into method, URL and headers. The body hasn't been read: it's still a byte stream.
2. **`express.json()`** checks the `Content-Type` header. If it's `application/json`, it reads the whole body (with a size limit, 100kb here, to block huge payloads), runs `JSON.parse`, and assigns the result to `req.body`. If `Content-Type` doesn't match, it skips the request and `req.body` stays empty (an empty object in Express 4, `undefined` in Express 5). That's why the client **must** send `Content-Type: application/json`. If the JSON is malformed, the middleware calls `next(err)` with a 400 error.
3. **`app.use('/api/tasks', tasks)`** matches the path prefix and hands over to the sub-router. Inside the router, the remaining path is `/`.
4. **The router** walks its routes in declaration order looking for one that matches **both method and path**: `tasks.post('/')`. For `GET /api/tasks/5`, route `/:id` matches and `req.params.id` is the string `'5'` (always a string; you must convert it).
5. **The handler** validates, calls Prisma, picks the status and sends the response. `res.json()` sets `Content-Type`, serializes the object and ends the response.
6. **On an unexpected error** (the database is down), the handler calls `next(e)`. Express skips the ordinary middleware and jumps to the **error handler**, the kind of middleware with four parameters `(err, req, res, next)`. It logs details on the server and returns a generic message to the client.

A version-specific detail: in **Express 4**, if an `async` handler throws and you don't catch it, the Promise rejects but Express never finds out, and the request hangs until it times out. That's why the code below wraps handlers in `try/catch` and calls `next(e)`. Since **Express 5**, rejected Promises are forwarded to the error handler automatically.

In a real project, data access should move into a service/repository (see [layered architecture](#/backend/junior/layered-architecture)); it's inlined here for brevity.
:::

```ts
// server/src/routes/tasks.ts
import { Router } from 'express'
import { prisma } from '../db'

export const tasks = Router()

function parseId(raw: string) {
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

function validateTitle(title: unknown) {
  if (typeof title !== 'string' || title.trim().length === 0) return 'title is required'
  if (title.length > 200) return 'title must be at most 200 characters'
  return null
}

// READ list (bounded)
tasks.get('/', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 100)
    const items = await prisma.task.findMany({ orderBy: { id: 'desc' }, take: limit })
    res.json({ items })
  } catch (e) { next(e) }
})

// READ one
tasks.get('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'invalid id' })
    const task = await prisma.task.findUnique({ where: { id } })
    if (!task) return res.status(404).json({ error: 'task not found' })
    res.json(task)
  } catch (e) { next(e) }
})

// CREATE
tasks.post('/', async (req, res, next) => {
  try {
    const error = validateTitle(req.body?.title)
    if (error) return res.status(400).json({ error })
    const task = await prisma.task.create({ data: { title: req.body.title.trim() } })
    res.status(201).location(`/api/tasks/${task.id}`).json(task)
  } catch (e) { next(e) }
})

// UPDATE (partial): only whitelisted fields are copied
tasks.patch('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'invalid id' })

    const data: { title?: string; done?: boolean } = {}
    if ('title' in req.body) {
      const error = validateTitle(req.body.title)
      if (error) return res.status(400).json({ error })
      data.title = req.body.title.trim()
    }
    if ('done' in req.body) {
      if (typeof req.body.done !== 'boolean') return res.status(400).json({ error: 'done must be boolean' })
      data.done = req.body.done
    }

    const { count } = await prisma.task.updateMany({ where: { id }, data })
    if (count === 0) return res.status(404).json({ error: 'task not found' })
    res.json(await prisma.task.findUnique({ where: { id } }))
  } catch (e) { next(e) }
})

// DELETE
tasks.delete('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id)
    if (!id) return res.status(400).json({ error: 'invalid id' })
    const { count } = await prisma.task.deleteMany({ where: { id } })
    if (count === 0) return res.status(404).json({ error: 'task not found' })
    res.status(204).end()
  } catch (e) { next(e) }
})
```

```ts
// server/src/app.ts
import express from 'express'
import { tasks } from './routes/tasks'

export const app = express()
app.use(express.json({ limit: '100kb' }))  // 1. parse JSON bodies first
app.use('/api/tasks', tasks)               // 2. then route

// 3. central error handler (4 params): log details, return a generic message
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err)
  res.status(500).json({ error: 'internal server error' })
})
```

:::vi
Vì sao update và delete dùng `updateMany`/`deleteMany` rồi kiểm tra `count`? `prisma.task.update` và `delete` **ném lỗi** khi không tìm thấy bản ghi; bạn sẽ phải bắt mã lỗi riêng của Prisma để đổi thành `404`. Dùng phiên bản `Many` với điều kiện theo `id` trả về số dòng bị ảnh hưởng, nên `count === 0` nghĩa là không tìm thấy. Câu SQL tương ứng là `UPDATE tasks SET ... WHERE id = $1`; database trả về số dòng đã sửa, và đó chính là thứ ta kiểm tra. Cách này còn mở rộng tự nhiên khi thêm điều kiện chủ sở hữu: `WHERE id = $1 AND user_id = $2` (phần 10).
:::
:::en
Why do update and delete use `updateMany`/`deleteMany` and check `count`? `prisma.task.update` and `delete` **throw** when the record isn't found, so you'd have to catch Prisma's specific error code and convert it into `404`. The `Many` versions filtered by `id` return the number of affected rows, so `count === 0` means not found. The underlying SQL is `UPDATE tasks SET ... WHERE id = $1`; the database reports how many rows it changed, and that's exactly what we check. It also extends naturally when you add an ownership condition: `WHERE id = $1 AND user_id = $2` (section 10).
:::

:::vi
## 6. Đi theo một thao tác "Tạo task" từ đầu đến cuối

Ghép các lớp lại, đây là toàn bộ hành trình khi người dùng gõ "Học SQL" và bấm **Add**. Sơ đồ tuần tự bên dưới và bảng trạng thái theo dõi cùng một chuỗi sự kiện.

1. Trình duyệt phát sự kiện `submit`. Handler gọi `e.preventDefault()` để chặn hành vi mặc định của form (tải lại cả trang), rồi `setSaving(true)` để disable nút.
2. Module API gọi `fetch('.../api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"title":"Học SQL"}' })`. `fetch` trả về một Promise ngay; luồng JS rảnh để React vẽ lại nút ở trạng thái "Saving…".
3. Nếu frontend và API khác origin (ví dụ `localhost:5173` và `localhost:3000`), request `POST` với `Content-Type: application/json` khiến trình duyệt gửi **preflight `OPTIONS`** trước. Server phải trả đúng header CORS thì request thật mới được gửi (xem [CORS](#/fullstack/fresher/cors)).
4. Request tới server. `express.json` parse body, router chọn `tasks.post('/')`.
5. Handler validate `title`: hợp lệ. Gọi `prisma.task.create`.
6. Prisma lấy một connection từ **pool** (tập kết nối mở sẵn tới database, tránh tốn thời gian bắt tay mỗi lần), gửi `INSERT ... RETURNING`.
7. PostgreSQL làm các bước ở phần 4, trả về dòng có `id = 42`.
8. Handler trả `201 Created`, header `Location: /api/tasks/42`, body là task vừa tạo.
9. Ở client, Promise của `fetch` resolve. `res.ok` là `true` (status 200–299), module API parse JSON.
10. Component gọi `setTasks(prev => [created, ...prev])`, `setTitle('')`, `setSaving(false)`. React gom các lần cập nhật state trong cùng một event handler và vẽ lại một lần: task mới hiện ở đầu danh sách, ô nhập trống, nút bật lại.
:::
:::en
## 6. Following a "Create task" action from start to finish

Putting the layers together, here's the whole journey when a user types "Learn SQL" and clicks **Add**. The sequence diagram below and the state table track the same chain of events.

1. The browser fires a `submit` event. The handler calls `e.preventDefault()` to stop the form's default behaviour (a full page reload), then `setSaving(true)` to disable the button.
2. The API module calls `fetch('.../api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"title":"Learn SQL"}' })`. `fetch` returns a Promise immediately; the JS thread is free for React to re-render the button as "Saving…".
3. If the frontend and API are on different origins (e.g. `localhost:5173` and `localhost:3000`), a `POST` with `Content-Type: application/json` makes the browser send a **preflight `OPTIONS`** first. The server must answer with the right CORS headers before the real request is sent (see [CORS](#/fullstack/fresher/cors)).
4. The request reaches the server. `express.json` parses the body, the router picks `tasks.post('/')`.
5. The handler validates `title`: valid. It calls `prisma.task.create`.
6. Prisma borrows a connection from the **pool** (a set of already-open database connections, so you don't pay the handshake cost every time) and sends `INSERT ... RETURNING`.
7. PostgreSQL performs the steps from section 4 and returns the row with `id = 42`.
8. The handler responds `201 Created` with `Location: /api/tasks/42` and the created task as the body.
9. On the client, the `fetch` Promise resolves. `res.ok` is `true` (status 200–299), and the API module parses the JSON.
10. The component calls `setTasks(prev => [created, ...prev])`, `setTitle('')`, `setSaving(false)`. React batches state updates made in the same event handler and re-renders once: the new task appears at the top, the input is cleared, the button is enabled again.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant C as React component
    participant B as Browser fetch
    participant S as Express server
    participant D as PostgreSQL
    U->>C: click Add
    C->>C: preventDefault, saving = true
    C->>B: tasksApi.create("Learn SQL")
    B->>S: OPTIONS preflight (only if cross-origin)
    S-->>B: 204 with CORS headers
    B->>S: POST /api/tasks with JSON body
    S->>S: express.json parses body, router matches
    S->>S: validate title
    S->>D: INSERT INTO tasks ... RETURNING
    D-->>S: row id 42
    S-->>B: 201 Created, Location /api/tasks/42
    B-->>C: Promise resolves with task 42
    C->>C: setTasks, setTitle, saving = false
    C-->>U: re-render shows new task
```

| Bước / Step | `saving` | `title` (input) | `tasks` (state) | Network | DB rows |
|---|---|---|---|---|---|
| Before click | false | "Learn SQL" | `[41]` | idle | 41 |
| 1. submit | true | "Learn SQL" | `[41]` | idle | 41 |
| 2–4. fetch sent | true | "Learn SQL" | `[41]` | POST in flight | 41 |
| 7. INSERT commits | true | "Learn SQL" | `[41]` | waiting for response | 41, 42 |
| 9. 201 received | true | "Learn SQL" | `[41]` | done | 41, 42 |
| 10. re-render | false | "" | `[42, 41]` | idle | 41, 42 |

:::vi
Hàng thứ tư của bảng đáng chú ý: có một khoảng thời gian database **đã có** task 42 nhưng UI **chưa biết**. Nếu đúng lúc đó mạng rớt và response không về, client sẽ hiển thị lỗi dù bản ghi đã được tạo. Người dùng bấm lại thì tạo bản thứ hai. Đây là lý do idempotency key ở câu hỏi Q4 tồn tại.
:::
:::en
The fourth row is worth noticing: there's a window where the database **already has** task 42 but the UI **doesn't know yet**. If the network drops right then and the response never arrives, the client shows an error even though the record was created. The user clicks again and creates a second one. That's why the idempotency key in Q4 exists.
:::

:::vi
## 7. Lớp giao diện: state của màn hình là một máy trạng thái

Phía client nên gom các lời gọi API vào một module riêng. Hàm `request` dưới đây giải quyết hai điều mà `fetch` không tự làm:

- `fetch` **chỉ reject khi lỗi mạng** (mất kết nối, DNS lỗi, CORS bị chặn). Response `404` hay `500` vẫn là "thành công" đối với `fetch`: Promise resolve với `res.ok === false`. Nếu không kiểm tra `res.ok`, code sẽ coi `{ error: 'task not found' }` như dữ liệu hợp lệ.
- Response `204` không có body, gọi `res.json()` sẽ ném lỗi parse. Vì vậy phải xử lý riêng.

Màn hình danh sách luôn ở một trong vài trạng thái, và mỗi trạng thái phải có giao diện riêng. Quên trạng thái nào thì người dùng thấy màn hình trắng hoặc dữ liệu sai. Sơ đồ trạng thái bên dưới liệt kê chúng:

- **loading**: đang tải lần đầu, hiện spinner hoặc skeleton.
- **error**: tải thất bại, hiện thông báo và nút thử lại.
- **empty**: tải thành công nhưng không có gì, hiện "Chưa có task nào" (khác hẳn với lỗi!).
- **ready**: có dữ liệu. Từ đây người dùng tạo, sửa, xóa; mỗi thao tác ghi có trạng thái con "saving".

Về `useEffect` tải dữ liệu: ở chế độ development với `<StrictMode>` (React 18 trở lên), React cố ý chạy effect hai lần khi mount để giúp bạn phát hiện effect thiếu cleanup. Bạn sẽ thấy hai request `GET` trong tab Network ở dev; production chỉ có một. Đây không phải bug của bạn, nhưng là lý do nên có cờ `cancelled` để bỏ qua kết quả của lần chạy đã bị hủy.
:::
:::en
## 7. The UI layer: screen state is a state machine

On the client, collect API calls in their own module. The `request` function below handles two things `fetch` doesn't do for you:

- `fetch` **only rejects on network failures** (no connection, DNS failure, blocked by CORS). A `404` or `500` response is still "success" as far as `fetch` is concerned: the Promise resolves with `res.ok === false`. Without checking `res.ok`, your code would treat `{ error: 'task not found' }` as valid data.
- A `204` response has no body, and calling `res.json()` on it throws a parse error. So it needs special handling.

A list screen is always in one of a few states, and each needs its own UI. Forget one and users see a blank screen or wrong data. The state diagram below lists them:

- **loading**: first load in progress; show a spinner or skeleton.
- **error**: the load failed; show a message and a retry button.
- **empty**: the load succeeded but there's nothing; show "No tasks yet" (very different from an error!).
- **ready**: there's data. From here users create, update and delete; each write has a "saving" sub-state.

About the data-loading `useEffect`: in development with `<StrictMode>` (React 18 and later), React deliberately runs effects twice on mount to help you catch effects missing cleanup. You'll see two `GET` requests in the Network tab in dev; production has one. It isn't your bug, but it's a reason to keep a `cancelled` flag that ignores results from a run that was torn down.
:::

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> Error: fetch failed or not ok
    Loading --> Empty: 200 with no items
    Loading --> Ready: 200 with items
    Error --> Loading: retry
    Empty --> Saving: create
    Ready --> Saving: create, update or delete
    Saving --> Ready: write succeeded
    Saving --> Empty: last item deleted
    Saving --> Ready: write failed, show error, keep data
```

```ts
// client/src/api/tasks.ts
export type Task = { id: number; title: string; done: boolean }

const BASE = `${import.meta.env.VITE_API_URL}/api/tasks`

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    // fetch resolved, but the server said no: turn it into an Error
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? `HTTP ${res.status}`)
  }
  return res.status === 204 ? (undefined as T) : res.json() // 204 has no body
}

export const tasksApi = {
  list: () => request<{ items: Task[] }>(BASE).then((r) => r.items),
  create: (title: string) => request<Task>(BASE, { method: 'POST', body: JSON.stringify({ title }) }),
  update: (id: number, patch: Partial<Omit<Task, 'id'>>) =>
    request<Task>(`${BASE}/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  remove: (id: number) => request<void>(`${BASE}/${id}`, { method: 'DELETE' }),
}
```

```tsx
// client/src/pages/TasksPage.tsx
import { useEffect, useState, type FormEvent } from 'react'
import { tasksApi, type Task } from '../api/tasks'

export function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false // ignore results if the component unmounted (or StrictMode re-ran the effect)
    tasksApi.list()
      .then((items) => { if (!cancelled) setTasks(items) })
      .catch((e) => { if (!cancelled) setError(e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  async function handleCreate(e: FormEvent) {
    e.preventDefault()             // no full page reload
    if (!title.trim() || saving) return
    setSaving(true)                // disables the button: prevents double submit
    try {
      const created = await tasksApi.create(title)
      setTasks((prev) => [created, ...prev]) // use the server's response (it has the real id)
      setTitle('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  // Optimistic toggle: update first, roll back on failure
  async function toggle(task: Task) {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)))
    try {
      await tasksApi.update(task.id, { done: !task.done })
    } catch (e) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t))) // restore the old version
      setError((e as Error).message)
    }
  }

  async function remove(id: number) {
    if (!confirm('Delete this task?')) return
    try {
      await tasksApi.remove(id)
      setTasks((prev) => prev.filter((t) => t.id !== id))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (loading) return <p>Loading…</p>

  return (
    <main>
      <form onSubmit={handleCreate}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
        <button disabled={saving}>{saving ? 'Saving…' : 'Add'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {tasks.length === 0 ? (
        <p>No tasks yet.</p>
      ) : (
        <ul>
          {tasks.map((t) => (
            <li key={t.id}>
              <input type="checkbox" checked={t.done} onChange={() => toggle(t)} />
              {t.title}
              <button onClick={() => remove(t.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
```

:::vi
Vì sao `key={t.id}` mà không phải index? React dùng `key` để ghép phần tử của lần render trước với lần render sau. Nếu dùng index và bạn chèn task mới lên đầu, task cũ ở vị trí 0 giờ có key 1, React tưởng mọi phần tử đều "đổi nội dung" và có thể giữ nhầm state nội bộ (ví dụ checkbox đang focus, ô input đang gõ dở) cho phần tử khác. `id` ổn định nên React ghép đúng.
:::
:::en
Why `key={t.id}` and not the index? React uses `key` to match elements from the previous render with the next one. With indexes, inserting a new task at the top shifts the old task at position 0 to key 1; React thinks every element "changed content" and may attach internal state (a focused checkbox, a half-typed input) to the wrong item. The `id` is stable, so React matches correctly.
:::

:::vi
## 8. Đồng bộ UI sau khi ghi: ba chiến lược

Sau mỗi lần tạo, sửa, xóa, state trên client phải phản ánh đúng database. Có ba cách, mỗi cách đánh đổi khác nhau:

1. **Dùng response của server** (như `handleCreate`): chờ server trả về object đã lưu, rồi chèn hoặc thay vào state. Ưu điểm: có ID thật, có giá trị mặc định và dữ liệu đã chuẩn hóa (ví dụ `title` đã `trim`). Nhược điểm: người dùng chờ một vòng request.
2. **Fetch lại danh sách**: sau khi ghi xong gọi lại `GET /api/tasks`. Đơn giản nhất và luôn khớp với server, kể cả những thay đổi do người khác làm. Nhược điểm: thêm một request, danh sách dài thì tốn. Thư viện như TanStack Query làm việc này bằng cách "invalidate" query rồi tự fetch lại.
3. **Optimistic update** (như `toggle`): cập nhật UI **trước**, gửi request sau, nếu lỗi thì **hoàn tác**. Cảm giác tức thì, phù hợp thao tác nhỏ và hầu như luôn thành công (tick, like). Nhược điểm: phải viết code rollback, và có lúc người dùng thấy trạng thái "nhảy ngược".

Bảng dưới đây theo dõi một lần toggle optimistic **bị lỗi** để thấy rollback hoạt động thế nào:
:::
:::en
## 8. Syncing the UI after a write: three strategies

After every create, update and delete, client state must reflect the database. There are three ways, each with different trade-offs:

1. **Use the server's response** (like `handleCreate`): wait for the server to return the saved object, then insert or replace it in state. Pros: you get the real ID, defaults and normalized data (e.g. a trimmed `title`). Cons: the user waits a round trip.
2. **Refetch the list**: after the write, call `GET /api/tasks` again. The simplest option and always matches the server, including changes made by others. Cons: an extra request, costly for long lists. Libraries like TanStack Query do this by "invalidating" a query and refetching automatically.
3. **Optimistic update** (like `toggle`): update the UI **first**, send the request after, and **roll back** on failure. Feels instant; fits small actions that almost always succeed (checkboxes, likes). Cons: you must write rollback code, and users occasionally see the state "jump back".

The table below traces an optimistic toggle that **fails**, to show how rollback works:
:::

| Time | Event | Checkbox on screen | Request | DB `done` |
|---|---|---|---|---|
| t0 | initial | ☐ | none | false |
| t1 | user clicks, `setTasks` flips `done` | ☑ (instant) | PATCH sent | false |
| t2 | server returns 500 (DB timeout) | ☑ | failed | false |
| t3 | catch block restores old task, shows error | ☐ | none | false |

:::vi
Điểm mấu chốt ở bước t3: code rollback khôi phục **object `task` cũ đã được giữ lại từ trước** chứ không "đảo ngược lần nữa". Nếu người dùng bấm hai lần liên tiếp và lần đầu thất bại, "đảo ngược" có thể ra trạng thái sai, còn khôi phục bản đã chụp thì luôn đúng với dữ liệu trước thao tác đó.

Một vấn đề khác chiến lược 1 và 3 không giải quyết: hai người cùng sửa một task. A mở form lúc tiêu đề là "X", B sửa thành "Y", rồi A lưu "Z" và ghi đè thay đổi của B mà không ai hay (**lost update**). Cách phổ biến là thêm cột `version`, client gửi kèm version đã đọc, server chạy `UPDATE ... WHERE id = $1 AND version = $2`; nếu `count === 0` thì trả `409 Conflict`. Kỹ thuật này gọi là **optimistic locking**, chi tiết ở [kiểm soát đồng thời](#/backend/middle/concurrency-control).
:::
:::en
The key at step t3: the rollback restores **the old `task` object captured beforehand**, rather than "flipping again". If a user clicks twice quickly and the first request fails, "flipping back" could land in the wrong state, while restoring the snapshot always matches the data from before that action.

Another problem strategies 1 and 3 don't solve: two people editing the same task. A opens the form when the title is "X", B changes it to "Y", then A saves "Z" and silently overwrites B's change (a **lost update**). The common fix is a `version` column: the client sends the version it read, the server runs `UPDATE ... WHERE id = $1 AND version = $2`, and if `count === 0` it returns `409 Conflict`. This is called **optimistic locking**; details in [concurrency control](#/backend/middle/concurrency-control).
:::

:::vi
## 9. Double submit: vì sao xảy ra và chặn ở đâu

Double submit là khi cùng một thao tác tạo được gửi hai lần. Nguyên nhân không chỉ là người dùng bấm nhanh:

1. Người dùng bấm hai lần trước khi React kịp vẽ lại nút ở trạng thái disabled.
2. Request đầu tới server và được lưu, nhưng response bị mất (mạng di động chuyển trạm). Client báo lỗi, người dùng bấm lại.
3. Một thư viện HTTP hoặc proxy tự động retry request `POST` khi timeout.

Vì `POST` không idempotent, mỗi lần đều tạo một bản ghi mới. Phòng thủ nhiều lớp:

- **Client**: disable nút và kiểm tra cờ `saving` ngay đầu handler (như code trên). Chặn được trường hợp 1 nhưng không chặn được 2 và 3.
- **Database**: nếu dữ liệu có khóa tự nhiên (mã đơn hàng, email), đặt ràng buộc `UNIQUE`; lần thứ hai bị từ chối và server trả `409`.
- **Idempotency key**: client sinh một UUID cho **mỗi lần submit** (không phải mỗi lần gửi request), gửi trong header như `Idempotency-Key`. Server lưu key cùng kết quả; nếu gặp lại key đó thì trả lại kết quả cũ thay vì tạo mới. Cách này chặn được cả ba trường hợp và là cách các cổng thanh toán thường làm.
:::
:::en
## 9. Double submits: why they happen and where to stop them

A double submit is when the same create action is sent twice. It isn't only users clicking fast:

1. The user clicks twice before React has re-rendered the button as disabled.
2. The first request reaches the server and is saved, but the response is lost (a phone switching cell towers). The client shows an error and the user clicks again.
3. An HTTP library or proxy automatically retries a `POST` on timeout.

Because `POST` isn't idempotent, each one creates a new record. Defend in layers:

- **Client**: disable the button and check the `saving` flag at the very start of the handler (as in the code above). Stops case 1, not cases 2 and 3.
- **Database**: if the data has a natural key (an order code, an email), add a `UNIQUE` constraint; the second insert is rejected and the server returns `409`.
- **Idempotency key**: the client generates a UUID **per submission** (not per request attempt) and sends it in a header such as `Idempotency-Key`. The server stores the key with the result; if it sees the key again, it returns the stored result instead of creating a new record. This stops all three cases and is what payment gateways commonly do.
:::

:::vi
## 10. Bảo mật tối thiểu: validate, whitelist, kiểm tra chủ sở hữu

Mọi thứ đến từ client đều có thể bị giả mạo. Người dùng không cần giao diện của bạn: họ có thể gửi request bằng `curl` hay sửa request trong DevTools. Vì vậy validate ở client chỉ để **trải nghiệm tốt**, còn validate ở server mới là để **đúng và an toàn** (xem [validation dùng chung](#/fullstack/junior/shared-validation)).

**Mass assignment.** Đoạn `prisma.task.update({ where: { id }, data: req.body })` trông gọn, nhưng nếu bảng có cột `userId` hay `isPinnedByAdmin`, kẻ xấu chỉ cần thêm trường đó vào body là sửa được. Cách phòng: chỉ copy trường được phép (như handler `PATCH` ở trên), hoặc dùng schema như Zod, vốn bỏ đi các trường không khai báo.

**IDOR (Insecure Direct Object Reference).** Ứng dụng thật có nhiều người dùng. Nếu handler chỉ lọc `WHERE id = $1`, người dùng A đổi URL từ `/api/tasks/42` thành `/api/tasks/43` là đọc hoặc xóa được task của B. Cách sửa là **luôn kèm điều kiện chủ sở hữu** lấy từ session đã xác thực, không lấy từ body hay query:

- `findFirst({ where: { id, userId: req.user.id } })`
- `deleteMany({ where: { id, userId: req.user.id } })`, nếu `count === 0` thì trả `404`.

Trả `404` thay vì `403` cho task của người khác là lựa chọn phổ biến: nó không tiết lộ rằng task 43 có tồn tại. Cơ chế đăng nhập và `req.user` được giải thích ở [xác thực end-to-end](#/fullstack/junior/auth-end-to-end).

**Không lộ chi tiết lỗi.** Error handler trả `"internal server error"` chứ không trả `err.message` hay stack trace, vì chúng có thể chứa tên bảng, câu SQL hay đường dẫn file, giúp kẻ tấn công dò hệ thống.
:::
:::en
## 10. Minimum security: validate, whitelist, check ownership

Anything coming from the client can be forged. Users don't need your UI: they can send requests with `curl` or edit them in DevTools. So client-side validation is for **good UX**, while server-side validation is for **correctness and safety** (see [shared validation](#/fullstack/junior/shared-validation)).

**Mass assignment.** `prisma.task.update({ where: { id }, data: req.body })` looks neat, but if the table has a `userId` or `isPinnedByAdmin` column, an attacker just adds that field to the body and changes it. Prevention: copy only allowed fields (like the `PATCH` handler above), or use a schema like Zod, which strips undeclared fields.

**IDOR (Insecure Direct Object Reference).** Real apps have many users. If a handler only filters `WHERE id = $1`, user A changes the URL from `/api/tasks/42` to `/api/tasks/43` and reads or deletes B's task. The fix is to **always include an ownership condition** taken from the authenticated session, never from the body or query:

- `findFirst({ where: { id, userId: req.user.id } })`
- `deleteMany({ where: { id, userId: req.user.id } })`, returning `404` if `count === 0`.

Returning `404` instead of `403` for someone else's task is a common choice: it doesn't reveal that task 43 exists. Login and `req.user` are explained in [auth end to end](#/fullstack/junior/auth-end-to-end).

**Don't leak error details.** The error handler returns `"internal server error"`, not `err.message` or a stack trace, since those may contain table names, SQL or file paths that help an attacker map the system.
:::

:::vi
## 11. Lỗi hay gặp

- **Dùng `GET` để xóa** (`GET /delete/5`): vi phạm tính safe, crawler hoặc prefetch có thể xóa dữ liệu.
- **Trả `200` kèm `{ success: false }` khi lỗi**; trả `500` khi chỉ là không tìm thấy. Client, monitoring và cache đều hiểu sai.
- **Không kiểm tra `res.ok`** ở client, coi body lỗi là dữ liệu vì nghĩ `fetch` sẽ reject khi gặp 404.
- **Gọi `res.json()` trên response `204`** và nhận lỗi parse khó hiểu.
- **Quên header `Content-Type: application/json`**, khiến `req.body` ở server rỗng dù client có gửi body.
- **`GET /api/tasks` trả toàn bộ bảng** không giới hạn: chạy tốt với 10 dòng, sập với 1 triệu dòng.
- **Quên trạng thái rỗng và lỗi trên UI**: màn hình trắng khi API hỏng, hoặc "không có dữ liệu" khi thực ra là lỗi.
- **Dùng index mảng làm `key`** cho danh sách có thêm, xóa.
- **Tin dữ liệu từ client**: không validate kiểu, độ dài; nhận `id` hay `userId` từ body thay vì từ URL và session.
- **Để lộ stack trace hoặc lỗi SQL** trong response 500.
:::
:::en
## 11. Common mistakes

- **Using `GET` to delete** (`GET /delete/5`): violates safety; crawlers or prefetching can delete data.
- **Returning `200` with `{ success: false }` on errors**; returning `500` for a plain not-found. Clients, monitoring and caches all misread it.
- **Not checking `res.ok`** on the client, treating an error body as data because you assumed `fetch` rejects on 404.
- **Calling `res.json()` on a `204` response** and getting a confusing parse error.
- **Forgetting `Content-Type: application/json`**, so `req.body` on the server is empty even though the client sent a body.
- **`GET /api/tasks` returning the whole table** with no limit: fine with 10 rows, falls over with a million.
- **Forgetting empty and error states in the UI**: a blank screen when the API fails, or "no data" when it's actually an error.
- **Using the array index as `key`** for a list with inserts and deletes.
- **Trusting client data**: no type or length validation; taking `id` or `userId` from the body instead of the URL and session.
- **Leaking stack traces or SQL errors** in 500 responses.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Thiết kế REST endpoint cho CRUD sản phẩm. / Design REST endpoints for product CRUD.</summary>

:::vi
Tôi dùng resource `products` số nhiều: `GET /products` lấy danh sách có phân trang và lọc qua query string, `GET /products/:id` lấy một sản phẩm, `POST /products` tạo mới trả `201` kèm header `Location`, `PATCH /products/:id` sửa một phần trả `200`, `DELETE /products/:id` trả `204`. Lỗi validate trả `400`, chưa đăng nhập `401`, không có quyền `403`, không tìm thấy `404`, trùng mã sản phẩm `409`. Tôi chọn method theo tính chất của nó: `GET` là safe nên chỉ đọc, `PUT`/`DELETE` là idempotent nên client retry an toàn, còn `POST` thì không nên cần chống tạo trùng.
:::
:::en
I'd use a plural `products` resource: `GET /products` for a paginated, filterable list via query string, `GET /products/:id` for one product, `POST /products` to create, returning `201` with a `Location` header, `PATCH /products/:id` for partial updates returning `200`, and `DELETE /products/:id` returning `204`. Validation errors return `400`, not logged in `401`, not allowed `403`, not found `404`, a duplicate product code `409`. I pick methods for their properties: `GET` is safe so it only reads, `PUT`/`DELETE` are idempotent so clients can retry safely, while `POST` isn't, so it needs duplicate protection.
:::

</details>

<details>
<summary>Q2. Sau khi tạo mới, làm sao để danh sách trên UI được cập nhật? / After creating an item, how do you update the list in the UI?</summary>

:::vi
Có ba cách. Một là lấy object server trả về trong response và chèn vào state: nhanh, có ID thật và dữ liệu đã chuẩn hóa. Hai là gọi lại API danh sách: đơn giản và luôn đồng bộ, kể cả thay đổi của người khác, nhưng tốn thêm một request. Ba là optimistic update: thêm vào UI ngay với ID tạm, khi server trả về thì thay bằng bản thật, nếu lỗi thì khôi phục bản chụp trước đó và báo lỗi. Với thư viện như TanStack Query, tôi thường invalidate query danh sách để nó tự fetch lại; với thao tác nhỏ như tick checkbox thì dùng optimistic.
:::
:::en
Three ways. First, take the object the server returns and insert it into state: fast, with the real ID and normalized data. Second, refetch the list: simple and always in sync, including other people's changes, but costs an extra request. Third, optimistic update: add it to the UI immediately with a temporary ID, swap in the real one when the server replies, and on failure restore the earlier snapshot and show an error. With a library like TanStack Query I usually invalidate the list query so it refetches; for small actions like ticking a checkbox I go optimistic.
:::

</details>

<details>
<summary>Q3. Mass assignment và IDOR là gì, phòng tránh thế nào? / What are mass assignment and IDOR, and how do you prevent them?</summary>

:::vi
Mass assignment là khi server lấy nguyên `req.body` ghi thẳng vào database. Kẻ tấn công chỉ cần thêm trường như `role: "admin"` hay `ownerId` là sửa được thứ không được phép. Cách phòng: chỉ copy trường được phép, hoặc dùng schema như Zod bỏ trường không khai báo. IDOR là khi server tìm bản ghi chỉ theo ID trên URL mà không kiểm tra chủ sở hữu, nên đổi ID là truy cập được dữ liệu người khác. Cách phòng: mọi query đều kèm `user_id` lấy từ session đã xác thực, và trả `404` nếu không khớp. Điểm chung: không bao giờ tin những gì client tự khai.
:::
:::en
Mass assignment is when the server writes `req.body` straight into the database. An attacker just adds a field like `role: "admin"` or `ownerId` and changes things they shouldn't. Prevention: copy only allowed fields, or use a schema like Zod that strips undeclared fields. IDOR is when the server looks up a record only by the ID in the URL without checking ownership, so changing the ID exposes someone else's data. Prevention: every query includes the `user_id` from the authenticated session, returning `404` when it doesn't match. The common thread: never trust what the client claims about itself.
:::

</details>

<details>
<summary>Q4. Người dùng bấm nút "Lưu" hai lần, tạo ra hai bản ghi. Bạn sửa thế nào? / A user double-clicks "Save" and two records are created. How do you fix it?</summary>

:::vi
Ở client, tôi disable nút, hiện trạng thái "Đang lưu" và kiểm tra cờ `saving` ngay đầu handler. Nhưng client thôi chưa đủ: request có thể đã được lưu mà response bị mất, người dùng bấm lại; hoặc thư viện tự retry khi timeout. Vì `POST` không idempotent, mỗi lần đều tạo bản ghi mới. Ở server, nếu dữ liệu có khóa tự nhiên thì đặt ràng buộc unique và trả `409`; tổng quát hơn là idempotency key: client sinh một UUID cho mỗi lần submit, gửi trong header, server lưu key cùng kết quả và trả lại kết quả cũ khi gặp key trùng.
:::
:::en
On the client I disable the button, show a "Saving" state and check the `saving` flag at the start of the handler. But the client alone isn't enough: the request may have been saved while the response was lost, so the user clicks again; or a library retries on timeout. Since `POST` isn't idempotent, each attempt creates a record. On the server, if the data has a natural key I add a unique constraint and return `409`; more generally I use an idempotency key: the client generates a UUID per submission and sends it in a header, and the server stores the key with the result and returns the stored result when it sees a duplicate.
:::

</details>

<details>
<summary>Q5. Đoạn code này có bug gì? / What's the bug in this code?</summary>

```ts
async function deleteTask(id: number) {
  try {
    await fetch(`/api/tasks/${id}`, { method: 'DELETE' })
    setTasks((prev) => prev.filter((t) => t.id !== id))
  } catch {
    alert('Delete failed')
  }
}
```

:::vi
`fetch` chỉ reject khi lỗi mạng. Nếu server trả `403` hay `500`, Promise vẫn resolve, nên code xóa task khỏi UI dù trên server task vẫn còn; người dùng tải lại trang sẽ thấy nó quay về. Phải kiểm tra `res.ok` và ném lỗi nếu không ổn, tốt nhất là gom vào một hàm `request` dùng chung như module API ở trên. Thêm nữa, với `404` có thể coi là thành công vì trạng thái cuối mong muốn (task không tồn tại) đã đạt được, đây chính là tính idempotent của `DELETE`.
:::
:::en
`fetch` only rejects on network errors. If the server returns `403` or `500`, the Promise still resolves, so the code removes the task from the UI even though it still exists on the server; reloading the page brings it back. You must check `res.ok` and throw when it's false, ideally in a shared `request` helper like the API module above. Also, a `404` can reasonably be treated as success, since the desired final state (the task doesn't exist) is reached; that's `DELETE`'s idempotency at work.
:::

</details>

<details>
<summary>Q6. Xóa mềm và xóa cứng khác nhau thế nào? / Soft delete vs hard delete?</summary>

:::vi
Xóa cứng là `DELETE` thật, dữ liệu mất hẳn. Xóa mềm là đánh dấu, ví dụ đặt `deleted_at = now()`, dữ liệu vẫn còn. Xóa mềm cho phép khôi phục, giữ lịch sử và tránh làm hỏng các bản ghi liên quan qua khóa ngoại, nhưng mọi query đọc phải nhớ lọc `deleted_at IS NULL`, ràng buộc unique phức tạp hơn (ví dụ email đã "xóa" vẫn chiếm chỗ, phải dùng partial unique index) và bảng phình to. Cũng cần lưu ý yêu cầu pháp lý về xóa dữ liệu cá nhân, khi đó có thể phải xóa thật.
:::
:::en
A hard delete is a real `DELETE`; the data is gone. A soft delete marks the row, for example `deleted_at = now()`, and the data remains. Soft delete allows restoring, keeps history and avoids breaking related records via foreign keys, but every read query must remember `deleted_at IS NULL`, unique constraints get trickier (a "deleted" email still occupies the value, so you need a partial unique index) and the table grows. Also keep in mind legal requirements for erasing personal data, which may require a real delete.
:::

</details>

:::vi
## 13. Tóm tắt

- Một thao tác CRUD đi qua: component → module API → HTTP → middleware/router → handler → ORM → database, rồi quay về. Mỗi lớp chỉ lo một việc.
- Method có ý nghĩa: `GET` safe, `PUT`/`DELETE` idempotent, `POST` không idempotent nên cần chống tạo trùng. Status code nói ai phải sửa: 4xx client, 5xx server.
- Database là tuyến phòng thủ cuối: ràng buộc, query có tham số, `RETURNING` để lấy dữ liệu do database sinh.
- `fetch` không reject với 404/500: luôn kiểm tra `res.ok`; `204` không có body.
- Màn hình là máy trạng thái: loading, error, empty, ready, saving. Đồng bộ sau khi ghi bằng response, fetch lại, hoặc optimistic có rollback.
- Server validate mọi input, whitelist trường được sửa, lọc theo chủ sở hữu lấy từ session, không lộ chi tiết lỗi.
:::
:::en
## 13. Summary

- A CRUD action travels: component → API module → HTTP → middleware/router → handler → ORM → database, and back. Each layer has one job.
- Methods carry meaning: `GET` is safe, `PUT`/`DELETE` are idempotent, `POST` isn't, so it needs duplicate protection. Status codes say who must fix it: 4xx the client, 5xx the server.
- The database is the last line of defence: constraints, parameterized queries, `RETURNING` to get database-generated values.
- `fetch` doesn't reject on 404/500: always check `res.ok`; `204` has no body.
- A screen is a state machine: loading, error, empty, ready, saving. Sync after writes via the response, a refetch, or optimistic updates with rollback.
- The server validates all input, whitelists editable fields, filters by the owner from the session, and doesn't leak error details.
:::
