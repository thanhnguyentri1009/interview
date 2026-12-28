---
title_vi: Thiết kế REST API
title_en: REST API design
summary_vi: REST là phong cách thiết kế API phổ biến nhất. Bài này giải thích các ràng buộc của REST và lý do của từng ràng buộc, cách đặt URL cho resource, ngữ nghĩa safe và idempotent của method (và vì sao retry phụ thuộc vào nó), cách server đi từ request đến status code, cơ chế cache và chống ghi đè bằng ETag, format lỗi, phân trang và versioning.
summary_en: REST is the most common style for designing APIs. This article explains REST's constraints and the reason behind each, how to name resource URLs, the safe and idempotent semantics of methods (and why retries depend on them), how a server gets from a request to a status code, caching and lost-update prevention with ETags, error formats, pagination and versioning.
tags: rest, api, backend, http, interview
---

:::vi
## 1. Vấn đề: API không nhất quán thì ai cũng khổ

Hãy tưởng tượng một API có các endpoint như `/getUser?id=1`, `/createNewUser`, `/user/delete/1`, `/UpdateUserInfo`. Mỗi endpoint đặt tên một kiểu, endpoint thì trả `200` kèm `{"error": true}`, endpoint thì trả `500` cho lỗi nhập liệu. Frontend phải đọc tài liệu (hoặc code backend) cho từng endpoint, và mỗi người thêm endpoint mới lại nghĩ ra một kiểu mới.

Tệ hơn, những thứ nằm *giữa* client và server cũng bị đánh lừa. Một proxy thấy `GET` sẽ nghĩ request đó an toàn để cache hoặc gửi lại. Hệ thống monitoring đếm tỷ lệ lỗi dựa trên status `5xx`. Thư viện HTTP ở client tự retry những method nó cho là idempotent. Khi API dùng sai method và status, tất cả các cơ chế này hoạt động sai theo.

**REST** (REpresentational State Transfer) là một **phong cách kiến trúc** do Roy Fielding mô tả năm 2000. Nó không phải thư viện hay giao thức, mà là một bộ nguyên tắc. Trong thực tế, khi nói "REST API" người ta thường nghĩ đến: dữ liệu được tổ chức thành **resource** có URL riêng, thao tác bằng **HTTP method**, kết quả báo bằng **status code**, dữ liệu trao đổi thường là JSON. Lợi ích lớn nhất là **tính dễ đoán**, cho cả con người lẫn phần mềm trung gian.

Bài này giả định bạn đã nắm method, status code và header trong bài [HTTP cơ bản](#/backend/fresher/http-basics).
:::
:::en
## 1. The problem: inconsistent APIs hurt everyone

Imagine an API with endpoints like `/getUser?id=1`, `/createNewUser`, `/user/delete/1`, `/UpdateUserInfo`. Each is named differently; one returns `200` with `{"error": true}`, another returns `500` for bad input. The frontend has to read the docs (or the backend code) for every endpoint, and everyone adding an endpoint invents a new convention.

Worse, the things *between* client and server get fooled too. A proxy that sees `GET` assumes it's safe to cache or resend. Monitoring counts error rates from `5xx` statuses. HTTP client libraries automatically retry methods they consider idempotent. When an API misuses methods and statuses, all these mechanisms misbehave along with it.

**REST** (REpresentational State Transfer) is an **architectural style** described by Roy Fielding in 2000. It isn't a library or protocol but a set of principles. In practice, "REST API" usually means: data is organized into **resources** with their own URLs, manipulated with **HTTP methods**, results reported with **status codes**, and payloads usually in JSON. The biggest benefit is **predictability**, for both humans and intermediary software.

This article assumes you know methods, status codes and headers from [HTTP basics](#/backend/fresher/http-basics).
:::

:::vi
## 2. Các ràng buộc của REST và vì sao có chúng

Fielding mô tả REST bằng một loạt ràng buộc. Mỗi ràng buộc tồn tại để đạt một mục tiêu cụ thể, và hiểu mục tiêu đó giúp bạn trả lời phỏng vấn tốt hơn nhiều so với học thuộc tên:

- **Client–server**: client và server tách biệt, giao tiếp qua một giao diện thống nhất. *Mục tiêu*: frontend và backend phát triển, deploy độc lập; một backend phục vụ được web, mobile, đối tác.
- **Stateless**: mỗi request phải mang đủ thông tin để server xử lý (ví dụ token xác thực). Server không giữ "phiên hội thoại" của client trong bộ nhớ giữa các request. *Mục tiêu*: request nào đến server nào cũng được, nên thêm server sau load balancer là scale được; server chết giữa chừng thì request sau đến server khác vẫn chạy.
- **Cacheable**: response phải cho biết có được cache hay không (qua `Cache-Control`, `ETag`). *Mục tiêu*: giảm tải và độ trễ, vì một response được cache ở trình duyệt hay CDN là một request không bao giờ đến server.
- **Uniform interface**: giao diện thống nhất, gồm xác định resource bằng URL, thao tác qua **representation** (JSON là *một* representation của resource, có thể có XML hay CSV), và message tự mô tả (method, status, `Content-Type`). *Mục tiêu*: phần mềm trung gian hiểu được ý nghĩa của request mà không cần biết gì về nghiệp vụ của bạn.
- **Layered system**: client không cần biết mình đang nói chuyện trực tiếp với server hay qua proxy, CDN, load balancer, API gateway. *Mục tiêu*: chèn thêm lớp (cache, bảo mật) mà không sửa client.

Ràng buộc **HATEOAS** (response chứa link tới các hành động tiếp theo) là một phần của REST "chuẩn", nhưng rất ít API thực tế áp dụng đầy đủ. Bạn nên biết tên và ý nghĩa của nó, nhưng không cần coi đó là điều bắt buộc.
:::
:::en
## 2. REST's constraints and why they exist

Fielding describes REST as a set of constraints. Each exists to achieve a specific goal, and knowing the goal makes for much better interview answers than memorizing names:

- **Client–server**: client and server are separate and communicate through a uniform interface. *Goal*: frontend and backend evolve and deploy independently; one backend serves web, mobile and partners.
- **Stateless**: each request carries everything the server needs to process it (such as an auth token). The server keeps no in-memory "conversation" with the client between requests. *Goal*: any request can go to any server, so adding servers behind a load balancer scales; if a server dies, the next request goes elsewhere and still works.
- **Cacheable**: responses must say whether they can be cached (via `Cache-Control`, `ETag`). *Goal*: less load and latency, since a response cached in the browser or a CDN is a request that never reaches the server.
- **Uniform interface**: identify resources by URL, manipulate them through **representations** (JSON is *one* representation of a resource; there could be XML or CSV), and use self-descriptive messages (method, status, `Content-Type`). *Goal*: intermediaries understand a request's meaning without knowing anything about your business.
- **Layered system**: the client doesn't need to know whether it's talking to the server directly or through a proxy, CDN, load balancer or API gateway. *Goal*: insert layers (caching, security) without changing clients.

The **HATEOAS** constraint (responses contain links to next actions) is part of "textbook" REST, but very few real APIs implement it fully. Know the name and idea, but don't treat it as mandatory.
:::

:::vi
## 3. Resource và cách đặt URL

**Resource** là "danh từ" trong hệ thống: user, order, product, comment. URL xác định resource, còn method xác định hành động. Tách hai vai trò này là điều làm API dễ đoán: chỉ cần biết danh sách resource và 5 method là đoán được hầu hết endpoint. Quy ước phổ biến:

- Dùng **danh từ số nhiều**, không dùng động từ: `/users`, không phải `/getUsers`.
- **Collection** và **item**: `/users` là danh sách, `/users/42` là một user cụ thể.
- **Quan hệ lồng nhau** khi resource con thuộc về resource cha: `/users/42/orders`. Không nên lồng quá 2 cấp; `/users/42/orders/7/items/3` thì nên rút gọn thành `/orders/7/items/3`, vì một khi đã có ID của order thì ID của user là thừa (và còn phải kiểm tra hai ID có khớp nhau không).
- Chữ thường, ngăn cách bằng gạch ngang: `/order-items`.
- **Lọc, sắp xếp, phân trang** dùng query string: `/products?category=phone&sort=-price&page=2`. Query string mô tả "phần nào của collection", không phải một resource khác.
- Hành động không khớp CRUD (ví dụ hủy đơn hàng) có hai cách: coi như cập nhật trạng thái (`PATCH /orders/7` với `{"status": "cancelled"}`), hoặc dùng sub-resource dạng hành động (`POST /orders/7/cancel`). Cách thứ hai được chấp nhận rộng rãi khi hành động có logic riêng.
:::
:::en
## 3. Resources and URL naming

A **resource** is a "noun" in the system: user, order, product, comment. The URL identifies the resource; the method says what to do. Separating these roles is what makes an API predictable: knowing the list of resources and five methods lets you guess most endpoints. Common conventions:

- Use **plural nouns**, not verbs: `/users`, not `/getUsers`.
- **Collection** and **item**: `/users` is the list, `/users/42` is one user.
- **Nesting** when a child belongs to a parent: `/users/42/orders`. Avoid more than 2 levels; `/users/42/orders/7/items/3` should become `/orders/7/items/3`, because once you have the order ID the user ID is redundant (and you'd have to check the two match).
- Lowercase, hyphen-separated: `/order-items`.
- **Filtering, sorting, pagination** go in the query string: `/products?category=phone&sort=-price&page=2`. The query string describes "which part of the collection", not a different resource.
- Actions that don't fit CRUD (e.g. cancelling an order) have two options: treat it as a status update (`PATCH /orders/7` with `{"status": "cancelled"}`), or use an action sub-resource (`POST /orders/7/cancel`). The second is widely accepted when the action has its own logic.
:::

| Method + URL | Ý nghĩa / Meaning | Status thành công / Success status |
|---|---|---|
| `GET /users` | Lấy danh sách user / List users | `200` |
| `GET /users/42` | Lấy user 42 / Get user 42 | `200` (hoặc / or `404`) |
| `POST /users` | Tạo user mới / Create a user | `201` + `Location` |
| `PUT /users/42` | Thay thế toàn bộ user 42 / Replace user 42 | `200` hoặc / or `204` |
| `PATCH /users/42` | Sửa một phần user 42 / Partially update user 42 | `200` |
| `DELETE /users/42` | Xóa user 42 / Delete user 42 | `204` |
| `GET /users/42/orders` | Đơn hàng của user 42 / Orders of user 42 | `200` |

```text
❌ Bad                              ✅ Good
GET  /getAllUsers                   GET    /users
POST /createUser                    POST   /users
GET  /user/delete?id=42             DELETE /users/42
POST /updateUserEmail               PATCH  /users/42
GET  /users/42/orders/7/items/3     GET    /orders/7/items/3
```

:::vi
## 4. Safe và idempotent: ngữ nghĩa quyết định retry

Đây là phần mà nhiều người học thuộc nhưng ít ai hiểu tác dụng thực tế. Chuẩn HTTP định nghĩa hai tính chất cho method:

- **Safe**: request không làm thay đổi trạng thái trên server (về mặt ý nghĩa). `GET`, `HEAD`, `OPTIONS` là safe.
- **Idempotent**: gửi cùng một request **1 lần hay N lần** thì trạng thái cuối cùng trên server **như nhau**. `GET`, `PUT`, `DELETE` là idempotent; `POST` và `PATCH` thì không được bảo đảm.

Vì sao điều này quan trọng? Vì **mạng không đáng tin**. Hãy xem một kịch bản thường gặp:

1. Client gửi request.
2. Server nhận, xử lý xong, ghi vào database.
3. Response trên đường về thì kết nối bị đứt (mất sóng, timeout của load balancer).
4. Client không nhận được gì. Nó **không biết** bước 2 đã xảy ra hay chưa.
5. Client (hoặc thư viện HTTP, hoặc proxy) gửi lại request.

Bước 5 an toàn hay không hoàn toàn phụ thuộc vào method. Bảng dưới theo dõi trạng thái database khi request bị gửi hai lần:
:::
:::en
## 4. Safe and idempotent: semantics that decide retries

Many people memorize this part but few understand its practical effect. The HTTP standard defines two properties for methods:

- **Safe**: the request doesn't change server state (semantically). `GET`, `HEAD`, `OPTIONS` are safe.
- **Idempotent**: sending the same request **once or N times** leaves the server in **the same** final state. `GET`, `PUT`, `DELETE` are idempotent; `POST` and `PATCH` aren't guaranteed to be.

Why does it matter? Because **networks are unreliable**. Consider a common scenario:

1. The client sends a request.
2. The server receives it, finishes processing, writes to the database.
3. The response is on its way back when the connection drops (lost signal, load balancer timeout).
4. The client receives nothing. It **doesn't know** whether step 2 happened.
5. The client (or HTTP library, or proxy) resends the request.

Whether step 5 is safe depends entirely on the method. The table below tracks the database when a request is sent twice:
:::

| Request (gửi 2 lần / sent twice) | Sau lần 1 / After 1st | Sau lần 2 / After 2nd | Idempotent? |
|---|---|---|---|
| `PUT /users/42 {"name":"An","email":"an@x.vn"}` | user 42 = An, an@x.vn | user 42 = An, an@x.vn | ✅ |
| `DELETE /users/42` | user 42 bị xóa / deleted | vẫn bị xóa (trả `404` hoặc `204`) / still deleted | ✅ |
| `PATCH /accounts/7 {"balance": 500}` | balance = 500 | balance = 500 | ✅ (trường hợp này / this case) |
| `PATCH /accounts/7 {"op":"increment","by":100}` | balance = 600 | balance = 700 ⚠️ | ❌ |
| `POST /orders {"productId":5}` | 1 đơn hàng / 1 order | 2 đơn hàng ⚠️ / 2 orders | ❌ |

:::vi
Để ý `DELETE` lần hai có thể trả `404` thay vì `204`: idempotent nói về **trạng thái server**, không phải response giống hệt nhau. Và `PATCH` idempotent hay không tùy vào nội dung: "đặt giá trị bằng X" thì idempotent, "tăng thêm X" thì không.

Với `POST` tạo đơn hàng hay thanh toán, gửi trùng là mất tiền thật. Cách giải quyết phổ biến là **idempotency key**: client sinh một ID ngẫu nhiên cho mỗi *ý định* (một lần bấm nút "Đặt hàng"), gửi kèm header `Idempotency-Key`. Server lưu kết quả theo key; gặp lại key đã xử lý thì trả lại kết quả cũ thay vì tạo đơn mới. Chi tiết trong bài [Rate limiting và idempotency](#/backend/middle/rate-limiting).

Còn **safe** quan trọng vì crawler, prefetch của trình duyệt, và link preview trong ứng dụng chat đều tự động gửi `GET`. Nếu `GET /users/5/delete` xóa dữ liệu, một con bot đi qua là mất dữ liệu.
:::
:::en
Note that a second `DELETE` may return `404` instead of `204`: idempotency is about **server state**, not identical responses. And whether `PATCH` is idempotent depends on its content: "set the value to X" is, "increment by X" isn't.

For a `POST` that creates an order or payment, a duplicate costs real money. The common fix is an **idempotency key**: the client generates a random ID for each *intent* (one click of "Place order") and sends it in an `Idempotency-Key` header. The server stores the result by key; seeing a key it has already processed, it returns the stored result instead of creating a new order. Details in [Rate limiting and idempotency](#/backend/middle/rate-limiting).

**Safety** matters because crawlers, browser prefetching and link previews in chat apps all send `GET` automatically. If `GET /users/5/delete` deletes data, one passing bot wipes it.
:::

:::vi
## 5. Đường đi của một request: từ URL đến status code

Khi request `POST /api/v1/products` đến một server Express hay framework tương tự, nó đi qua một chuỗi bước. Mỗi bước có thể dừng lại và trả một status code riêng, nên hiểu chuỗi này là cách nhanh nhất để chọn đúng status:

1. **Routing**: framework so method + path với bảng route. Không có path nào khớp thì `404`. Path khớp nhưng method không được hỗ trợ thì về lý thuyết là `405 Method Not Allowed` (nhiều framework mặc định trả `404`, phải tự cấu hình).
2. **Parse body**: middleware đọc header `Content-Type`. Không phải `application/json` mà endpoint chỉ nhận JSON thì `415 Unsupported Media Type`; JSON sai cú pháp thì `400`.
3. **Xác thực (authentication)**: không có token hoặc token hết hạn thì `401 Unauthorized` ("tôi không biết bạn là ai").
4. **Validate dữ liệu**: thiếu trường, sai kiểu thì `400` (một số API dùng `422` cho lỗi ngữ nghĩa). Xem [Validate dữ liệu](#/backend/junior/validation-errors).
5. **Phân quyền (authorization)**: biết bạn là ai, nhưng bạn không có quyền với resource này thì `403 Forbidden`. Một số API trả `404` thay vì `403` để không tiết lộ resource có tồn tại.
6. **Logic nghiệp vụ**: resource không tồn tại thì `404`; xung đột trạng thái (email đã tồn tại, đơn đã giao không hủy được) thì `409 Conflict`.
7. **Thành công**: `200` (có body), `201` + header `Location` (tạo mới), `204` (không có body).
8. Bất kỳ exception nào không lường trước được middleware xử lý lỗi bắt lại và trả `500`, không lộ stack trace.

Thứ tự này có lý do: kiểm tra rẻ (routing, parse) trước, kiểm tra cần database (phân quyền, nghiệp vụ) sau; và xác thực đứng trước validate để người lạ không dò được cấu trúc API qua thông báo lỗi validate. Sơ đồ dưới vẽ lại chuỗi này.
:::
:::en
## 5. A request's path: from URL to status code

When `POST /api/v1/products` reaches an Express server or similar framework, it passes through a chain of steps. Each step can stop and return its own status code, so understanding the chain is the quickest way to pick the right status:

1. **Routing**: the framework matches method + path against the route table. No matching path means `404`. A matching path with an unsupported method is in theory `405 Method Not Allowed` (many frameworks return `404` by default unless configured).
2. **Body parsing**: middleware reads the `Content-Type` header. Something other than `application/json` on a JSON-only endpoint means `415 Unsupported Media Type`; malformed JSON means `400`.
3. **Authentication**: no token or an expired one means `401 Unauthorized` ("I don't know who you are").
4. **Validation**: missing fields or wrong types mean `400` (some APIs use `422` for semantic errors). See [Validation](#/backend/junior/validation-errors).
5. **Authorization**: we know who you are, but you have no rights to this resource: `403 Forbidden`. Some APIs return `404` instead of `403` to avoid revealing the resource exists.
6. **Business logic**: the resource doesn't exist means `404`; a state conflict (email already taken, a shipped order can't be cancelled) means `409 Conflict`.
7. **Success**: `200` (with a body), `201` + a `Location` header (created), `204` (no body).
8. Any unexpected exception is caught by error-handling middleware and returned as `500`, without leaking the stack trace.

The order has reasons: cheap checks (routing, parsing) first, checks needing the database (authorization, business rules) later; and authentication before validation so strangers can't probe the API's structure through validation messages. The diagram below redraws the chain.
:::

```mermaid
flowchart TD
    A["Incoming request"] --> B{"Route matches method and path?"}
    B -- no --> E404["404 Not Found or 405"]
    B -- yes --> C{"Body parses with expected Content-Type?"}
    C -- no --> E400a["400 or 415"]
    C -- yes --> D{"Valid credentials?"}
    D -- no --> E401["401 Unauthorized"]
    D -- yes --> F{"Input passes validation?"}
    F -- no --> E400b["400 Bad Request with field errors"]
    F -- yes --> G{"Allowed to act on this resource?"}
    G -- no --> E403["403 Forbidden"]
    G -- yes --> H{"Resource exists and state allows it?"}
    H -- missing --> E404b["404 Not Found"]
    H -- conflict --> E409["409 Conflict"]
    H -- ok --> S["200, 201 with Location, or 204"]
```

:::vi
## 6. Cache và chống ghi đè bằng ETag

Ràng buộc "cacheable" được hiện thực bằng header. Cơ chế quan trọng nhất là **ETag**: một chuỗi định danh *phiên bản* của representation, ví dụ hash của nội dung hoặc số version của dòng trong database.

**Conditional GET (tiết kiệm băng thông)**:

1. Lần đầu, client gọi `GET /products/101`. Server trả `200`, body, kèm `ETag: "v7"`.
2. Client lưu body và ETag.
3. Lần sau, client gọi lại với header `If-None-Match: "v7"`.
4. Server tính ETag hiện tại. Nếu vẫn là `"v7"`, trả `304 Not Modified` **không có body**. Client dùng bản đã lưu.
5. Nếu sản phẩm đã đổi (ETag thành `"v8"`), server trả `200` với body mới và ETag mới.

**Conditional PUT/PATCH (chống lost update)**: hai người cùng mở trang sửa sản phẩm 101, cùng thấy `"v7"`. A lưu trước, sản phẩm thành `"v8"`. B lưu sau; nếu không có cơ chế gì, thay đổi của A bị B ghi đè mất mà không ai biết. Với ETag, B gửi `If-Match: "v7"`; server thấy phiên bản hiện tại là `"v8"`, từ chối với `412 Precondition Failed`, và frontend báo B tải lại. Đây chính là **optimistic locking** ở tầng HTTP (xem [Optimistic và pessimistic locking](#/backend/middle/concurrency-control)). Sơ đồ dưới minh họa cả hai luồng.
:::
:::en
## 6. Caching and lost-update prevention with ETags

The "cacheable" constraint is implemented with headers. The most important mechanism is the **ETag**: a string identifying a *version* of the representation, such as a content hash or the row's version number in the database.

**Conditional GET (saving bandwidth)**:

1. The first time, the client calls `GET /products/101`. The server returns `200`, the body, and `ETag: "v7"`.
2. The client stores the body and ETag.
3. Next time, it calls again with `If-None-Match: "v7"`.
4. The server computes the current ETag. If it's still `"v7"`, it returns `304 Not Modified` **with no body**. The client uses its stored copy.
5. If the product changed (ETag now `"v8"`), the server returns `200` with the new body and ETag.

**Conditional PUT/PATCH (preventing lost updates)**: two people open the edit page for product 101 and both see `"v7"`. A saves first and the product becomes `"v8"`. B saves next; without any mechanism, B silently overwrites A's change. With ETags, B sends `If-Match: "v7"`; the server sees the current version is `"v8"`, rejects with `412 Precondition Failed`, and the frontend tells B to reload. This is **optimistic locking** at the HTTP level (see [Optimistic and pessimistic locking](#/backend/middle/concurrency-control)). The diagram below shows both flows.
:::

```mermaid
sequenceDiagram
    participant A as "Client A"
    participant B as "Client B"
    participant S as "API server"
    A->>S: GET /products/101
    S-->>A: 200 with body, ETag v7
    A->>S: GET /products/101 with If-None-Match v7
    S-->>A: 304 Not Modified, no body
    B->>S: GET /products/101
    S-->>B: 200 with body, ETag v7
    A->>S: PATCH /products/101 with If-Match v7
    S-->>A: 200, new ETag v8
    B->>S: PATCH /products/101 with If-Match v7
    S-->>B: 412 Precondition Failed, reload first
```

:::vi
## 7. Format request và response

**Body JSON nhất quán.** Chọn một kiểu đặt tên (`camelCase` phổ biến với frontend JavaScript, `snake_case` cũng hay gặp) và dùng thống nhất trong toàn API. Ngày giờ dùng chuẩn **ISO 8601** kèm múi giờ (`2026-01-15T08:30:00Z`), không dùng chuỗi tự chế như `15/01/2026`, vì `01/02` là mùng 1 tháng 2 hay 2 tháng 1 tùy người đọc. Tiền nên gửi dạng chuỗi hoặc số nguyên theo đơn vị nhỏ nhất, vì `number` trong JavaScript là số thực dấu phẩy động.

**Có bọc (envelope) hay không?** Có hai trường phái: trả thẳng object (`{"id": 42, ...}`) hoặc bọc trong `{"data": ...}`. Danh sách thường được bọc để có chỗ đặt thông tin phân trang (`meta`). Chọn một kiểu và giữ nhất quán.

**Không trả nguyên object từ database.** Định nghĩa rõ representation trả ra (DTO), để không lộ `password_hash` hay trường nội bộ, và để đổi schema database mà không phá API.

**Lỗi có cấu trúc.** Response lỗi phải có status code đúng, và body mô tả lỗi theo một format chung. Có một chuẩn tên là **Problem Details** (RFC 9457, trước đây là RFC 7807) với `Content-Type: application/problem+json` và các trường `type`, `title`, `status`, `detail`. Không bắt buộc dùng chuẩn này, nhưng format lỗi phải giống nhau ở mọi endpoint, có một `code` máy đọc được để frontend xử lý (frontend không nên so sánh chuỗi `message`), và không bao giờ lộ stack trace.
:::
:::en
## 7. Request and response formats

**Consistent JSON bodies.** Pick one naming style (`camelCase` is common with JavaScript frontends; `snake_case` is also widespread) and use it across the whole API. Use **ISO 8601** dates with time zone (`2026-01-15T08:30:00Z`), not homemade strings like `15/01/2026`, because whether `01/02` is 1 February or 2 January depends on the reader. Money is best sent as a string or an integer in the smallest unit, since JavaScript's `number` is floating point.

**Envelope or not?** Two schools: return the object directly (`{"id": 42, ...}`) or wrap it in `{"data": ...}`. Lists are usually wrapped to make room for pagination info (`meta`). Pick one and stay consistent.

**Don't return raw database objects.** Define the representation you return (a DTO), so you don't leak `password_hash` or internal fields, and so you can change the database schema without breaking the API.

**Structured errors.** Error responses need the right status code and a body in a shared format. There's a standard called **Problem Details** (RFC 9457, formerly RFC 7807) with `Content-Type: application/problem+json` and fields `type`, `title`, `status`, `detail`. You don't have to use it, but the error format must be the same on every endpoint, include a machine-readable `code` for the frontend (which shouldn't compare `message` strings), and never leak stack traces.
:::

```json
// GET /products?category=phone&page=2&limit=20  ->  200 OK
{
  "data": [
    { "id": 101, "name": "Phone A", "price": "499.00", "createdAt": "2026-01-15T08:30:00Z" }
  ],
  "meta": { "page": 2, "limit": 20, "total": 134 }
}

// POST /users with an invalid email  ->  400 Bad Request
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request body is invalid",
    "details": [{ "field": "email", "message": "must be a valid email" }]
  }
}
```

:::vi
## 8. Ví dụ code: một resource hoàn chỉnh với Express

Ví dụ dưới đây làm CRUD cho `products`, minh họa đúng method, status code, phân trang, ETag và format lỗi. Để ý handler `PATCH` chỉ nhận các trường được phép (chống mass assignment) và kiểm tra `If-Match`. Phần validate chi tiết và xử lý lỗi tập trung được bàn kỹ trong bài [Validate dữ liệu và xử lý lỗi](#/backend/junior/validation-errors).
:::
:::en
## 8. Code example: a complete resource with Express

The example below implements CRUD for `products`, showing correct methods, status codes, pagination, ETags and error format. Note that the `PATCH` handler only accepts allowed fields (preventing mass assignment) and checks `If-Match`. Detailed validation and centralized error handling are covered in [Input validation and error handling](#/backend/junior/validation-errors).
:::

```ts
import express from 'express'
import { db } from './db' // your data-access layer

const app = express()
app.use(express.json())

const notFound = (res: express.Response) =>
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Product not found' } })
const etagOf = (p: { id: number; version: number }) => `"${p.id}-${p.version}"`

// List with filtering + pagination
app.get('/api/v1/products', async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(100, Number(req.query.limit) || 20) // cap the page size
  const category = typeof req.query.category === 'string' ? req.query.category : undefined

  const { rows, total } = await db.products.list({ category, offset: (page - 1) * limit, limit })
  res.json({ data: rows, meta: { page, limit, total } })
})

app.get('/api/v1/products/:id', async (req, res) => {
  const product = await db.products.findById(Number(req.params.id))
  if (!product) return notFound(res)
  const etag = etagOf(product)
  if (req.get('If-None-Match') === etag) return res.status(304).end() // client copy is fresh
  res.set('ETag', etag).json({ data: product })
})

app.post('/api/v1/products', async (req, res) => {
  const { name, price } = req.body ?? {}
  if (typeof name !== 'string' || typeof price !== 'number' || price < 0) {
    return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'name and a non-negative price are required' } })
  }
  const product = await db.products.create({ name, price })
  res.status(201).location(`/api/v1/products/${product.id}`).json({ data: product })
})

app.patch('/api/v1/products/:id', async (req, res) => {
  const current = await db.products.findById(Number(req.params.id))
  if (!current) return notFound(res)
  const ifMatch = req.get('If-Match')
  if (ifMatch && ifMatch !== etagOf(current)) {
    return res.status(412).json({ error: { code: 'STALE_VERSION', message: 'Product was modified, reload first' } })
  }
  const { name, price } = req.body ?? {} // allow-list: never pass req.body straight through
  // The update should also check the version in SQL: UPDATE ... WHERE id = $1 AND version = $2
  const updated = await db.products.update(current.id, { name, price }, current.version)
  if (!updated) return res.status(412).json({ error: { code: 'STALE_VERSION', message: 'Concurrent update' } })
  res.set('ETag', etagOf(updated)).json({ data: updated })
})

app.delete('/api/v1/products/:id', async (req, res) => {
  const deleted = await db.products.delete(Number(req.params.id))
  if (!deleted) return notFound(res)
  res.status(204).end()
})
```

:::vi
## 9. Phân trang, lọc và versioning

**Phân trang** là bắt buộc với mọi endpoint trả danh sách có thể lớn. Không có phân trang, một ngày nào đó `GET /orders` sẽ trả về một triệu dòng, server phải nạp cả triệu dòng vào RAM để serialize, và sập. Hai cách phổ biến, khác nhau ở cách database tìm trang:

- **Offset/page**: `?page=3&limit=20` thành `ORDER BY id LIMIT 20 OFFSET 40`. Database vẫn phải **đọc và bỏ đi** 40 dòng đầu rồi mới trả 20 dòng. Trang 5.000 nghĩa là đọc và bỏ 100.000 dòng. Thêm nữa, nếu có dòng mới chèn vào đầu danh sách giữa hai lần gọi, mọi dòng bị đẩy lùi một vị trí, và client thấy một dòng bị lặp ở trang sau.
- **Cursor (keyset)**: `?cursor=<id cuối>&limit=20` thành `WHERE id < :cursor ORDER BY id DESC LIMIT 20`. Database dùng index nhảy thẳng tới vị trí cursor rồi đọc 20 dòng, nhanh như nhau ở trang nào. Dòng mới chèn vào không làm lệch vì vị trí được neo theo giá trị, không theo số thứ tự. Đổi lại không nhảy thẳng đến trang 50 được.

Luôn đặt **giới hạn tối đa** cho `limit`. Chi tiết xem bài [Phân trang, lọc, sắp xếp trong API](#/backend/junior/pagination-filtering).

**Versioning**: khi phải thay đổi API theo cách phá vỡ client cũ (đổi tên trường, xóa trường, đổi kiểu dữ liệu), cần một version mới, vì app mobile cũ còn chạy trên máy người dùng hàng tháng sau khi bạn deploy. Cách phổ biến nhất là đặt version trong URL: `/api/v1/...`. Một số API dùng header thay thế. Thêm trường mới vào response thường **không** cần version mới, vì client tốt sẽ bỏ qua trường lạ. Xem thêm [Versioning API và tương thích ngược](#/backend/middle/api-versioning).
:::
:::en
## 9. Pagination, filtering and versioning

**Pagination** is mandatory for any endpoint returning a potentially large list. Without it, one day `GET /orders` returns a million rows, the server loads all of them into RAM to serialize, and falls over. Two common approaches, differing in how the database finds the page:

- **Offset/page**: `?page=3&limit=20` becomes `ORDER BY id LIMIT 20 OFFSET 40`. The database still has to **read and discard** the first 40 rows before returning 20. Page 5,000 means reading and discarding 100,000 rows. Also, if a row is inserted at the top between two calls, every row shifts by one and the client sees a duplicate on the next page.
- **Cursor (keyset)**: `?cursor=<last id>&limit=20` becomes `WHERE id < :cursor ORDER BY id DESC LIMIT 20`. The database uses the index to jump straight to the cursor and reads 20 rows, equally fast on any page. New inserts don't shift anything because the position is anchored to a value, not a row number. The trade-off: no jumping straight to page 50.

Always enforce a **maximum** `limit`. Details in [Pagination, filtering and sorting in APIs](#/backend/junior/pagination-filtering).

**Versioning**: when a change breaks existing clients (renaming or removing a field, changing a type), you need a new version, because old mobile apps keep running on users' phones for months after you deploy. The most common approach puts the version in the URL: `/api/v1/...`. Some APIs use a header instead. Adding a new field to a response usually does **not** need a new version, since well-behaved clients ignore unknown fields. See [API versioning and backward compatibility](#/backend/middle/api-versioning).
:::

:::vi
## 10. Lỗi hay gặp

- **Động từ trong URL**: `/createOrder`, `/deleteUser/5`. Method đã nói lên hành động rồi.
- **Dùng GET để thay đổi dữ liệu**: `GET /users/5/delete`. Crawler, prefetch của trình duyệt hay một lần retry có thể vô tình xóa dữ liệu.
- **Trả 200 cho mọi thứ**, lỗi để trong body. Hỏng monitoring, cache và retry.
- **Nhầm 401 và 403**: 401 là chưa xác thực được, 403 là đã biết bạn là ai nhưng không có quyền.
- **Format không nhất quán**: endpoint này `created_at`, endpoint kia `createdAt`; chỗ này bọc `data`, chỗ kia không.
- **Trả nguyên object từ database**: lộ `password_hash`, trường nội bộ. Luôn chọn trường để trả ra (DTO).
- **Mass assignment**: `db.update(id, req.body)` cho phép client tự gửi `{"role": "admin"}`. Chỉ nhận các trường được phép.
- **Không phân trang** endpoint danh sách, hoặc cho `limit` không giới hạn.
- **POST không có cơ chế chống trùng** ở các thao tác tiền bạc, dù client hay retry.
- **Lộ ID tuần tự mà không kiểm tra quyền**: đổi `/orders/100` thành `/orders/101` là xem được đơn của người khác (lỗi IDOR). Luôn kiểm tra tài nguyên có thuộc về user hiện tại không.
:::
:::en
## 10. Common mistakes

- **Verbs in URLs**: `/createOrder`, `/deleteUser/5`. The method already states the action.
- **Using GET to change data**: `GET /users/5/delete`. A crawler, browser prefetch or a retry can delete data by accident.
- **Returning 200 for everything**, with errors in the body. It breaks monitoring, caching and retries.
- **Mixing up 401 and 403**: 401 means not authenticated; 403 means we know who you are but you lack permission.
- **Inconsistent formats**: `created_at` here, `createdAt` there; wrapped in `data` here, not there.
- **Returning raw database objects**: leaking `password_hash` and internal fields. Always choose the fields you expose (a DTO).
- **Mass assignment**: `db.update(id, req.body)` lets the client send `{"role": "admin"}`. Accept only allowed fields.
- **No pagination** on list endpoints, or an unbounded `limit`.
- **No duplicate protection on POST** for money-related operations, even though clients retry.
- **Exposing sequential IDs without authorization checks**: changing `/orders/100` to `/orders/101` shows someone else's order (an IDOR bug). Always check the resource belongs to the current user.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. REST là gì? Một API thế nào thì được gọi là RESTful? / What is REST, and what makes an API RESTful?</summary>

:::vi
REST là một phong cách kiến trúc, không phải giao thức. Một API RESTful tổ chức dữ liệu thành resource, mỗi resource có URL riêng; dùng HTTP method để biểu thị hành động (GET đọc, POST tạo, PUT/PATCH sửa, DELETE xóa); dùng status code để báo kết quả; và stateless, tức là mỗi request mang đủ thông tin như token, server không lưu trạng thái phiên trong bộ nhớ giữa các request, nhờ vậy scale ngang dễ. Response nên cho biết có cache được không qua `Cache-Control` hay `ETag`. Mục đích của các quy ước này là để cả con người lẫn proxy, CDN, thư viện HTTP hiểu được ý nghĩa request mà không cần biết nghiệp vụ. Trên thực tế hầu hết API "REST" không áp dụng HATEOAS, nhưng vẫn được gọi là REST.
:::
:::en
REST is an architectural style, not a protocol. A RESTful API organizes data into resources, each with its own URL; uses HTTP methods for actions (GET reads, POST creates, PUT/PATCH update, DELETE deletes); reports results with status codes; and is stateless: each request carries what's needed, such as a token, and the server keeps no in-memory session state between requests, which makes horizontal scaling easy. Responses should state cacheability via `Cache-Control` or `ETag`. The point of these conventions is that both humans and proxies, CDNs and HTTP libraries understand a request's meaning without knowing the business. In practice most "REST" APIs don't implement HATEOAS but are still called REST.
:::

</details>

<details>
<summary>Q2. Idempotent là gì? PUT và POST khác nhau thế nào về mặt này? / What is idempotency? How do PUT and POST differ here?</summary>

:::vi
Một method idempotent nghĩa là gửi một lần hay nhiều lần thì trạng thái cuối trên server như nhau. `PUT /users/42` với body đầy đủ là idempotent: gửi lại thì user 42 vẫn mang đúng giá trị đó. `POST /orders` không idempotent: mỗi lần gửi tạo thêm một đơn. Điều này quan trọng vì khi mạng đứt lúc response đang về, client không biết request đã được xử lý chưa và thường gửi lại. Với method idempotent, gửi lại an toàn; với POST thì có thể tạo đơn hoặc trừ tiền hai lần. Cách giải quyết là idempotency key: client gửi một ID duy nhất cho mỗi ý định, server lưu kết quả theo key và trả lại kết quả cũ nếu gặp lại. Cần lưu ý idempotent nói về trạng thái, không phải response: DELETE lần hai có thể trả 404.
:::
:::en
An idempotent method means sending it once or many times leaves the server in the same final state. `PUT /users/42` with a full body is idempotent: resending leaves user 42 with exactly those values. `POST /orders` isn't: each send creates another order. This matters because when the connection drops while the response is coming back, the client doesn't know whether the request was processed and often resends it. With idempotent methods that's safe; with POST it might create an order or charge money twice. The fix is an idempotency key: the client sends a unique ID per intent, and the server stores the result by key and returns the stored result when it sees the key again. Note that idempotency is about state, not responses: a second DELETE may return 404.
:::

</details>

<details>
<summary>Q3. Thiết kế API cho một blog có bài viết và bình luận. / Design an API for a blog with posts and comments.</summary>

:::vi
Hai resource chính là `posts` và `comments`. `GET /posts?page=1&limit=20` lấy danh sách có phân trang; `GET /posts/{id}` lấy một bài; `POST /posts` tạo bài, trả `201` kèm `Location`; `PATCH /posts/{id}` sửa; `DELETE /posts/{id}` xóa, trả `204`. Bình luận thuộc về bài viết nên `GET /posts/{id}/comments` và `POST /posts/{id}/comments`. Khi sửa hoặc xóa một bình luận thì đã biết ID của nó, nên dùng `PATCH /comments/{id}` và `DELETE /comments/{id}` cho gọn. Em sẽ nói thêm: chỉ tác giả mới được sửa hoặc xóa (trả `403` nếu không phải), lỗi validate trả `400` với format lỗi thống nhất, có thể lọc bằng `?author=...` hoặc `?tag=...`, và danh sách bình luận dùng cursor pagination vì bình luận mới liên tục được thêm vào.
:::
:::en
The two main resources are `posts` and `comments`. `GET /posts?page=1&limit=20` lists with pagination; `GET /posts/{id}` gets one; `POST /posts` creates, returning `201` with `Location`; `PATCH /posts/{id}` updates; `DELETE /posts/{id}` deletes, returning `204`. Comments belong to posts, so `GET /posts/{id}/comments` and `POST /posts/{id}/comments`. To edit or delete a comment you already know its ID, so `PATCH /comments/{id}` and `DELETE /comments/{id}` keep it short. I'd add: only the author may edit or delete (`403` otherwise), validation errors return `400` with a consistent error format, filtering via `?author=...` or `?tag=...`, and comment lists use cursor pagination because new comments keep arriving.
:::

</details>

<details>
<summary>Q4. Vì sao không nên dùng GET để xóa dữ liệu? / Why shouldn't GET be used to delete data?</summary>

:::vi
GET được định nghĩa là safe, tức là không thay đổi dữ liệu. Rất nhiều thứ dựa vào giả định đó: trình duyệt có thể prefetch link, crawler của công cụ tìm kiếm đi theo mọi link, ứng dụng chat tự gọi link để tạo preview, proxy và CDN có thể cache hoặc gửi lại request GET, và client thường tự retry GET khi lỗi mạng. Nếu `GET /users/5/delete` xóa dữ liệu thì bất kỳ thứ nào ở trên cũng có thể xóa nhầm. Ngoài ra URL của GET bị lưu vào lịch sử và log, và GET dễ bị tấn công CSRF chỉ bằng một thẻ `<img>`.
:::
:::en
GET is defined as safe, meaning it doesn't change data. Many things rely on that: browsers may prefetch links, search crawlers follow every link, chat apps fetch links to build previews, proxies and CDNs may cache or resend GETs, and clients often retry GETs on network errors. If `GET /users/5/delete` deletes data, any of these can delete by accident. GET URLs also end up in history and logs, and GET is trivially exploitable via CSRF with a single `<img>` tag.
:::

</details>

<details>
<summary>Q5. Stateless trong REST nghĩa là gì? Vậy đăng nhập thì sao? / What does stateless mean in REST? How does login work then?</summary>

:::vi
Stateless nghĩa là server không phụ thuộc vào trạng thái lưu trong bộ nhớ từ request trước để hiểu request hiện tại. Mỗi request phải tự mang thông tin xác thực, ví dụ header `Authorization: Bearer <token>` hoặc cookie chứa session ID. Dữ liệu nghiệp vụ vẫn nằm trong database bình thường; "stateless" nói về trạng thái phiên giao tiếp. Với session ID, trạng thái phiên được lưu ở một kho dùng chung như Redis chứ không phải trong RAM của một server cụ thể, nên request vẫn đến được bất kỳ server nào. Lợi ích là scale ngang dễ dàng và một server chết không làm mất phiên của người dùng. Xem thêm bài [Authentication và session vs token](#/backend/fresher/auth-basics).
:::
:::en
Stateless means the server doesn't rely on in-memory state from previous requests to understand the current one. Each request carries its own credentials, such as an `Authorization: Bearer <token>` header or a cookie with a session ID. Business data still lives in the database as usual; "stateless" is about conversation state. With session IDs, session state lives in a shared store like Redis rather than in one server's RAM, so requests can still hit any server. The benefits are easy horizontal scaling and no lost sessions when a server dies. See [Authentication and sessions vs tokens](#/backend/fresher/auth-basics).
:::

</details>

<details>
<summary>Q6. Hủy một đơn hàng thì nên thiết kế endpoint thế nào? / How would you design an endpoint to cancel an order?</summary>

:::vi
Có hai lựa chọn hợp lý. Một là coi hủy là cập nhật trạng thái: `PATCH /orders/{id}` với body `{"status": "cancelled"}`. Hai là dùng endpoint hành động: `POST /orders/{id}/cancel`. Em thích cách thứ hai khi hủy đơn có logic riêng như hoàn tiền, trả hàng về kho, gửi email, vì nó thể hiện rõ ý định và dễ kiểm tra quyền riêng. Dù chọn cách nào, nếu đơn đã giao rồi không hủy được thì trả `409 Conflict` kèm mã lỗi rõ ràng. Hủy một đơn đã hủy nên trả thành công hoặc 409 một cách nhất quán, để client retry không gặp bất ngờ. Không dùng `DELETE` vì đơn hàng vẫn tồn tại, chỉ đổi trạng thái.
:::
:::en
There are two reasonable options. One treats cancelling as a status update: `PATCH /orders/{id}` with `{"status": "cancelled"}`. The other is an action endpoint: `POST /orders/{id}/cancel`. I prefer the second when cancellation has its own logic, such as refunds, restocking or emails, because it states intent clearly and is easy to authorize separately. Either way, if a shipped order can't be cancelled, return `409 Conflict` with a clear error code. Cancelling an already cancelled order should consistently return success or 409, so client retries hold no surprises. Don't use `DELETE`, because the order still exists; only its status changes.
:::

</details>

:::vi
## 12. Tóm tắt

- REST là phong cách kiến trúc: resource có URL, thao tác bằng HTTP method, kết quả bằng status code, stateless; mỗi ràng buộc phục vụ scale, cache hoặc phần mềm trung gian.
- URL dùng danh từ số nhiều, không dùng động từ; lồng tối đa khoảng 2 cấp; lọc và phân trang qua query string.
- Safe và idempotent quyết định retry có an toàn không; POST cần idempotency key cho thao tác quan trọng.
- Status code đi theo chuỗi xử lý: 404/405, 400/415, 401, 400, 403, 404/409, rồi 200/201/204; lỗi bất ngờ là 500.
- ETag cho phép conditional GET (304) và chống ghi đè (412).
- Format JSON và format lỗi phải nhất quán; không lộ trường nội bộ hay stack trace; chỉ nhận trường được phép.
- Mọi endpoint danh sách đều phải phân trang có giới hạn; version trong URL khi có thay đổi phá vỡ tương thích; luôn kiểm tra quyền sở hữu tài nguyên.
:::
:::en
## 12. Summary

- REST is an architectural style: resources with URLs, HTTP methods for actions, status codes for results, statelessness; each constraint serves scaling, caching or intermediaries.
- URLs use plural nouns, not verbs; nest at most about 2 levels; filter and paginate via the query string.
- Safety and idempotency decide whether retries are safe; important POSTs need an idempotency key.
- Status codes follow the processing chain: 404/405, 400/415, 401, 400, 403, 404/409, then 200/201/204; unexpected errors are 500.
- ETags enable conditional GETs (304) and lost-update prevention (412).
- JSON and error formats must be consistent; never leak internal fields or stack traces; accept only allowed fields.
- Every list endpoint needs bounded pagination; version in the URL for breaking changes; always check resource ownership.
:::
