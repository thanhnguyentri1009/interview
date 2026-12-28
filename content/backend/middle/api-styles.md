---
title_vi: REST vs GraphQL vs gRPC
title_en: REST vs GraphQL vs gRPC
summary_vi: "Ba cách phổ biến để thiết kế API, mỗi cách giải quyết một vấn đề khác nhau. Bài này so sánh REST, GraphQL và gRPC, đi vào cơ chế bên trong (server GraphQL thực thi resolver ra sao, N+1 và DataLoader, Protobuf mã hóa từng byte, lời gọi gRPC trên các frame HTTP/2, load balancing), kèm ví dụ code và cách chọn cho từng tình huống."
summary_en: "Three popular ways to design APIs, each solving a different problem. This compares REST, GraphQL and gRPC and goes into the mechanics (how a GraphQL server executes resolvers, N+1 and DataLoader, Protobuf encoding byte by byte, a gRPC call on HTTP/2 frames, load balancing), with code examples and guidance for choosing in each situation."
tags: api, rest, graphql, grpc, protobuf, architecture, backend, interview
---

:::vi
## 1. Vì sao có nhiều kiểu API?

Mọi API đều trả lời câu hỏi: client lấy và thay đổi dữ liệu trên server như thế nào? Ba kiểu phổ biến nhất trả lời khác nhau:

- **REST:** mô hình theo **tài nguyên** (resource). Mỗi tài nguyên có một URL, thao tác bằng các method HTTP chuẩn. Đơn giản, tận dụng hạ tầng web (cache, proxy, CDN). Đã trình bày ở [Thiết kế REST API](#/backend/fresher/rest-api).
- **GraphQL:** một **ngôn ngữ truy vấn** cho API. Client gửi một truy vấn mô tả **đúng dữ liệu cần**, qua một endpoint duy nhất, server trả về đúng hình dạng đó.
- **gRPC:** framework **RPC** (gọi hàm từ xa) của Google, dùng **Protocol Buffers** để định nghĩa hợp đồng và mã hóa nhị phân, chạy trên **HTTP/2**. Client gọi `orderService.GetOrder(...)` như gọi hàm cục bộ.

Mỗi kiểu ra đời để giải quyết một nỗi đau: GraphQL được Facebook phát triển cho ứng dụng mobile cần lấy dữ liệu phức tạp mà không gọi quá nhiều request; gRPC phát triển từ hệ thống RPC nội bộ của Google cho giao tiếp giữa hàng nghìn service. Ở cấp Middle, câu hỏi phỏng vấn không phải "cái nào tốt nhất" mà là "**khi nào dùng cái nào và vì sao**".
:::
:::en
## 1. Why are there several API styles?

Every API answers one question: how does a client read and change data on a server? The three most popular styles answer differently:

- **REST:** a **resource**-oriented model. Each resource has a URL and is manipulated with standard HTTP methods. Simple, and leverages web infrastructure (caches, proxies, CDNs). Covered in [REST API design](#/backend/fresher/rest-api).
- **GraphQL:** a **query language** for APIs. The client sends a query describing **exactly the data it needs** to a single endpoint, and the server returns that exact shape.
- **gRPC:** Google's **RPC** (remote procedure call) framework, using **Protocol Buffers** to define contracts and encode data in binary, over **HTTP/2**. The client calls `orderService.GetOrder(...)` like a local function.

Each was created for a specific pain: Facebook built GraphQL for mobile apps needing complex data without too many requests; gRPC grew out of Google's internal RPC system for communication among thousands of services. At Middle level, the interview question isn't "which is best" but "**when do you use which, and why**".
:::

:::vi
## 2. REST: điểm mạnh và giới hạn

**Điểm mạnh:**
- **Đơn giản, phổ biến:** ai cũng hiểu, gọi được bằng `curl` hay trình duyệt, mọi ngôn ngữ đều có thư viện HTTP.
- **HTTP caching tự nhiên:** `GET /products/42` cache được ở trình duyệt, CDN, reverse proxy bằng `Cache-Control`, `ETag`. Đây là lợi thế lớn cho API công khai, dữ liệu đọc nhiều.
- **Tận dụng ngữ nghĩa HTTP:** status code, method idempotent, hạ tầng giám sát và bảo mật đều hiểu.
- **Công cụ trưởng thành:** OpenAPI để mô tả hợp đồng, sinh tài liệu và client. Xem [Hợp đồng API giữa FE và BE](#/fullstack/junior/api-contract).

**Giới hạn:**
- **Over-fetching:** `GET /users/42` trả 30 trường trong khi màn hình chỉ cần tên và avatar.
- **Under-fetching và nhiều round-trip:** màn hình chi tiết đơn hàng cần đơn hàng, khách hàng, danh sách sản phẩm, trạng thái giao hàng, tức 4 request nối tiếp nhau. Trên mạng di động có độ trễ cao, mỗi round-trip đều đáng kể.
- **Endpoint phình ra theo màn hình:** để tránh nhiều request, team tạo endpoint riêng cho từng màn hình (`/mobile/home-feed`), làm API khó bảo trì. Mô hình BFF là một cách tổ chức việc này, xem [Backend for Frontend](#/fullstack/senior/bff).
- **Hợp đồng lỏng** nếu không dùng OpenAPI: kiểu dữ liệu chỉ nằm trong tài liệu.
:::
:::en
## 2. REST: strengths and limits

**Strengths:**
- **Simple and ubiquitous:** everyone understands it, you can call it with `curl` or a browser, and every language has an HTTP library.
- **Natural HTTP caching:** `GET /products/42` can be cached by browsers, CDNs and reverse proxies via `Cache-Control` and `ETag`. A big advantage for public, read-heavy APIs.
- **Uses HTTP semantics:** status codes, idempotent methods, and monitoring and security infrastructure all understand them.
- **Mature tooling:** OpenAPI to describe contracts and generate docs and clients. See [API contracts between FE and BE](#/fullstack/junior/api-contract).

**Limits:**
- **Over-fetching:** `GET /users/42` returns 30 fields when the screen needs a name and an avatar.
- **Under-fetching and many round trips:** an order detail screen needs the order, the customer, the line items and the shipping status: 4 chained requests. On high-latency mobile networks every round trip hurts.
- **Endpoints multiply per screen:** to avoid many requests, teams add screen-specific endpoints (`/mobile/home-feed`), making the API hard to maintain. The BFF pattern is one way to organize this; see [Backend for Frontend](#/fullstack/senior/bff).
- **Loose contracts** without OpenAPI: types live only in documentation.
:::

:::vi
## 3. GraphQL: client quyết định dữ liệu

GraphQL có một **schema** định kiểu chặt chẽ mô tả mọi dữ liệu và thao tác. Ba loại thao tác: **query** (đọc), **mutation** (ghi), **subscription** (nhận cập nhật realtime, thường qua WebSocket). Mỗi trường trong schema có một **resolver**, là hàm trả về dữ liệu cho trường đó.

**Điểm mạnh:**
- **Lấy đúng dữ liệu cần, trong một request**, kể cả dữ liệu lồng nhau từ nhiều nguồn. Rất hợp với nhiều loại client (web, iOS, Android) có nhu cầu khác nhau.
- **Schema là hợp đồng có kiểu**, hỗ trợ introspection: công cụ như GraphiQL tự gợi ý, sinh type TypeScript cho client.
- **Tiến hóa không cần version:** thêm trường mới không ảnh hưởng client cũ (client chỉ nhận trường nó yêu cầu); trường cũ đánh dấu `@deprecated` rồi gỡ khi không còn ai dùng.
- **Gộp nhiều service phía sau** thành một graph thống nhất (federation).

**Điểm yếu và rủi ro:**
- **N+1 trong resolver:** truy vấn 50 bài viết kèm tác giả, resolver `author` chạy 50 lần, mỗi lần một query database. Giải pháp chuẩn là **DataLoader**: gom các lời gọi trong cùng một tick thành một batch query `WHERE id IN (...)`, kèm cache trong phạm vi request.
- **Truy vấn độc hại hoặc quá đắt:** client có thể gửi truy vấn lồng rất sâu (`posts { author { posts { author { ... } } } }`) làm sập server. Cần **giới hạn độ sâu**, **tính độ phức tạp (cost analysis)**, timeout, và với API nội bộ có thể chỉ cho phép **persisted queries** (danh sách truy vấn được đăng ký trước).
- **Caching HTTP khó hơn:** mọi thứ thường là `POST /graphql`, nên CDN và cache HTTP không dùng được trực tiếp. Phải cache ở client (Apollo Client, Relay có normalized cache), ở resolver, hoặc dùng persisted query qua `GET`.
- **Xử lý lỗi khác REST:** server thường trả `200 OK` kể cả khi có lỗi, lỗi nằm trong mảng `errors` của response, có thể kèm **dữ liệu một phần**. Monitoring dựa trên status code không còn đủ.
- **Phân quyền ở mức trường:** vì client chọn trường tùy ý, kiểm tra quyền phải làm ở tầng resolver hoặc business logic, không chỉ ở mức endpoint.
- **Độ phức tạp ở server** cao hơn REST; với API CRUD đơn giản thường là quá tay.
:::
:::en
## 3. GraphQL: the client decides the data

GraphQL has a strongly typed **schema** describing all data and operations. There are three operation types: **query** (read), **mutation** (write), **subscription** (real-time updates, usually over WebSocket). Each schema field has a **resolver**, a function returning that field's data.

**Strengths:**
- **Fetch exactly what's needed in one request**, including nested data from several sources. Great for multiple clients (web, iOS, Android) with different needs.
- **The schema is a typed contract** with introspection: tools like GraphiQL autocomplete, and client TypeScript types can be generated.
- **Evolution without versions:** new fields don't affect old clients (they only get what they ask for); old fields are marked `@deprecated` and removed once unused.
- **Unify many backend services** into one graph (federation).

**Weaknesses and risks:**
- **N+1 in resolvers:** query 50 posts with authors and the `author` resolver runs 50 times, one database query each. The standard fix is **DataLoader**: batch calls made in the same tick into one `WHERE id IN (...)` query, with per-request caching.
- **Malicious or expensive queries:** a client can send very deep queries (`posts { author { posts { author { ... } } } }`) that take the server down. You need **depth limits**, **cost analysis**, timeouts, and for internal APIs perhaps only **persisted queries** (a pre-registered allowlist).
- **HTTP caching is harder:** everything is usually `POST /graphql`, so CDNs and HTTP caches don't apply directly. Cache on the client (Apollo Client and Relay have normalized caches), in resolvers, or use persisted queries over `GET`.
- **Error handling differs from REST:** servers usually return `200 OK` even on errors, which go in the response's `errors` array, possibly alongside **partial data**. Status-code-based monitoring isn't enough.
- **Field-level authorization:** since clients pick arbitrary fields, permission checks belong in resolvers or business logic, not just at the endpoint.
- **More server complexity** than REST; often overkill for a simple CRUD API.
:::

```graphql
# Schema (SDL)
type Order {
  id: ID!
  status: OrderStatus!
  total: Int!
  customer: Customer!
  items: [OrderItem!]!
}
type Query { order(id: ID!): Order }
type Mutation { cancelOrder(id: ID!): Order! }

# Client query: one request, exactly the fields the screen needs
query OrderScreen {
  order(id: "991") {
    status
    total
    customer { name }
    items { quantity product { name thumbnailUrl } }
  }
}
```

```ts
// Resolvers with DataLoader to avoid N+1 (one loader instance per request)
import DataLoader from 'dataloader'

export const createLoaders = (db: Db) => ({
  customerById: new DataLoader<number, Customer>(async (ids) => {
    const rows = await db.query('SELECT * FROM customers WHERE id = ANY($1)', [ids])
    const byId = new Map(rows.map((r: Customer) => [r.id, r]))
    return ids.map((id) => byId.get(id) ?? new Error(`customer ${id} not found`)) // same order as ids
  }),
})

export const resolvers = {
  Query: {
    order: (_: unknown, { id }: { id: string }, ctx: Ctx) => ctx.services.orders.getForUser(Number(id), ctx.user),
  },
  Order: {
    // Called once per order, but DataLoader batches all calls in the same tick into one query
    customer: (order: Order, _: unknown, ctx: Ctx) => ctx.loaders.customerById.load(order.customerId),
  },
}
```

:::vi
### Bên trong: server GraphQL thực thi một truy vấn thế nào

Khi nhận `POST /graphql` với truy vấn `OrderScreen` ở trên, server làm ba pha:
1. **Parse:** biến chuỗi truy vấn thành cây cú pháp (AST). Sai cú pháp thì dừng ở đây.
2. **Validate:** đối chiếu AST với schema: trường `customer` có tồn tại trên `Order` không, tham số `id` có đúng kiểu `ID!` không, có chọn trường con cho kiểu object không. Đây cũng là chỗ gắn các luật giới hạn độ sâu hay chi phí, vì lúc này server đã biết toàn bộ hình dạng truy vấn **trước khi chạy bất kỳ resolver nào**.
3. **Execute:** đi cây truy vấn từ gốc xuống. Với mỗi trường, gọi resolver của nó, truyền vào **kết quả của trường cha** (tham số thứ nhất, thường gọi là `parent`). Nếu resolver trả về Promise, executor chờ rồi mới đi tiếp xuống con. Trường không có resolver riêng dùng resolver mặc định: đọc thuộc tính cùng tên trên object cha.

Điểm quan trọng: executor **không biết** resolver làm gì bên trong. Nó chỉ biết gọi hàm theo cây. Mỗi resolver được viết độc lập, chỉ thấy một object cha, nên tự nhiên sinh ra N+1.

**Đếm số query khi không có DataLoader.** Truy vấn `posts(first: 3) { title author { name } }`:

| Bước | Executor gọi | Query database | Tổng |
|---|---|---|---|
| 1 | `Query.posts` | `SELECT * FROM posts LIMIT 3` | 1 |
| 2 | `Post.author` cho post 1 (authorId 7) | `SELECT * FROM users WHERE id = 7` | 2 |
| 3 | `Post.author` cho post 2 (authorId 9) | `SELECT * FROM users WHERE id = 9` | 3 |
| 4 | `Post.author` cho post 3 (authorId 7) | `SELECT * FROM users WHERE id = 7` (lại lần nữa) | 4 |
| 5 | `User.name` ×3 | không, resolver mặc định đọc thuộc tính | 4 |

Với 100 bài là 101 query. Thêm một tầng lồng (`author { posts { ... } }`) thì nhân lên tiếp.

**DataLoader sửa thế nào, từng bước.** Ý tưởng là **trì hoãn** việc truy vấn tới khi biết hết các khóa cần lấy trong cùng một "đợt":
1. Executor gọi `Post.author` cho cả ba post. Mỗi lời gọi `loader.load(id)` **không truy vấn ngay**: nó ghi `id` vào hàng đợi khóa và trả về một Promise chưa resolve. Khóa trùng (7 hai lần) dùng chung một Promise nhờ cache trong loader.
2. Lần đầu có khóa vào hàng, DataLoader **lên lịch** chạy hàm batch ở cuối lượt hiện tại của event loop (sau khi phần code đồng bộ đang chạy kết thúc), dựa vào cơ chế microtask/`process.nextTick` của Node (xem [Event loop](#/frontend/junior/event-loop)).
3. Vì executor gọi resolver của các phần tử anh em trong cùng một lượt, đến khi hàm batch chạy, hàng đợi đã có `[7, 9]`.
4. Hàm batch chạy **một** query `WHERE id = ANY([7, 9])`, rồi trả mảng kết quả **đúng thứ tự** khóa. DataLoader resolve từng Promise tương ứng.
5. Executor nhận các `author`, đi tiếp xuống `name`.

Kết quả: 2 query thay vì 4 (hoặc 101). Vì sao loader phải tạo mới **cho mỗi request**: cache của nó giữ object theo khóa. Dùng chung giữa các request thì người dùng B có thể nhận dữ liệu đã cache (và đã kiểm tra quyền) cho người dùng A, đồng thời dữ liệu cũ không bao giờ hết hạn.
:::
:::en
### Underneath: how a GraphQL server executes a query

When it receives `POST /graphql` with the `OrderScreen` query above, the server runs three phases:
1. **Parse:** turn the query string into a syntax tree (AST). Syntax errors stop here.
2. **Validate:** check the AST against the schema: does `customer` exist on `Order`, is `id` of type `ID!`, are subfields selected for object types. This is also where depth or cost limits plug in, because the server now knows the full shape of the query **before running any resolver**.
3. **Execute:** walk the query tree from the root. For each field, call its resolver, passing **the parent field's result** (the first argument, usually called `parent`). If a resolver returns a Promise, the executor waits before descending into its children. Fields without a custom resolver use the default one: read the same-named property on the parent object.

The key point: the executor **doesn't know** what a resolver does inside. It just calls functions along the tree. Each resolver is written independently and only sees one parent object, so N+1 arises naturally.

**Counting queries without DataLoader.** The query `posts(first: 3) { title author { name } }`:

| Step | Executor calls | Database query | Total |
|---|---|---|---|
| 1 | `Query.posts` | `SELECT * FROM posts LIMIT 3` | 1 |
| 2 | `Post.author` for post 1 (authorId 7) | `SELECT * FROM users WHERE id = 7` | 2 |
| 3 | `Post.author` for post 2 (authorId 9) | `SELECT * FROM users WHERE id = 9` | 3 |
| 4 | `Post.author` for post 3 (authorId 7) | `SELECT * FROM users WHERE id = 7` (again) | 4 |
| 5 | `User.name` ×3 | none, the default resolver reads a property | 4 |

With 100 posts that's 101 queries. Add another nesting level (`author { posts { ... } }`) and it multiplies again.

**How DataLoader fixes it, step by step.** The idea is to **defer** querying until all the keys for one "wave" are known:
1. The executor calls `Post.author` for all three posts. Each `loader.load(id)` call **doesn't query yet**: it pushes `id` onto a key queue and returns a pending Promise. Duplicate keys (7 twice) share one Promise thanks to the loader's cache.
2. When the first key is queued, DataLoader **schedules** the batch function for the end of the current event loop turn (after the currently running synchronous code finishes), using Node's microtask/`process.nextTick` machinery (see [Event loop](#/frontend/junior/event-loop)).
3. Because the executor calls resolvers for sibling items in the same turn, by the time the batch function runs the queue holds `[7, 9]`.
4. The batch function runs **one** query `WHERE id = ANY([7, 9])` and returns results **in key order**. DataLoader resolves each corresponding Promise.
5. The executor receives the `author`s and continues down to `name`.

Result: 2 queries instead of 4 (or 101). Why a loader must be created **per request**: its cache holds objects by key. Shared across requests, user B could receive data cached (and permission-checked) for user A, and stale data would never expire.
:::

```mermaid
sequenceDiagram
    participant E as GraphQL executor
    participant L as DataLoader (per request)
    participant DB as Database
    E->>DB: Query.posts, SELECT posts LIMIT 3
    DB-->>E: posts with authorId 7, 9, 7
    E->>L: load(7)
    L-->>E: pending promise A
    E->>L: load(9)
    L-->>E: pending promise B
    E->>L: load(7)
    L-->>E: same promise A (cached key)
    Note over L: end of tick, batch fires with keys 7 and 9
    L->>DB: SELECT users WHERE id = ANY(7, 9)
    DB-->>L: two rows
    L-->>E: resolve A and B in key order
    E->>E: resolve name fields, build response
```

:::vi
## 4. gRPC: hợp đồng chặt, nhị phân, HTTP/2

Với gRPC, bạn định nghĩa service và message trong file **`.proto`**, rồi dùng công cụ sinh code (`protoc` hoặc các plugin/công cụ như Buf) để tạo **client stub và server interface có kiểu** cho nhiều ngôn ngữ. Client gọi hàm, thư viện lo việc mã hóa, gửi qua mạng, giải mã.

**Điểm mạnh:**
- **Hiệu năng:** Protobuf là định dạng **nhị phân**, gọn hơn và parse nhanh hơn JSON. **HTTP/2** cho phép nhiều lời gọi song song trên **một kết nối** (multiplexing), nén header.
- **Hợp đồng chặt và sinh code:** đổi `.proto` là compiler báo lỗi ở mọi nơi dùng sai. Rất hợp với hệ thống nhiều service viết bằng nhiều ngôn ngữ.
- **Streaming:** bốn kiểu gọi: unary (một request, một response), server streaming, client streaming, bidirectional streaming.
- **Tính năng sẵn có:** deadline/timeout truyền qua các service, hủy lời gọi, metadata, mã lỗi chuẩn (`NOT_FOUND`, `INVALID_ARGUMENT`, `UNAVAILABLE`, `DEADLINE_EXCEEDED`…).
- **Tương thích ngược của Protobuf:** field được nhận diện bằng **số thứ tự (field number)**, không phải tên. Thêm field mới an toàn; **không được đổi số hoặc dùng lại số** của field đã xóa (đánh dấu `reserved`).

**Điểm yếu:**
- **Trình duyệt không gọi trực tiếp được** gRPC chuẩn, vì trình duyệt không cho JavaScript kiểm soát đủ các frame HTTP/2 (như trailer). Phải dùng **gRPC-Web** qua một proxy (ví dụ Envoy), hoặc các giải pháp như Connect, hoặc một gateway chuyển đổi sang REST/JSON.
- **Khó debug bằng mắt:** payload nhị phân, không `curl` thẳng được; cần công cụ như `grpcurl` và server reflection.
- **Load balancing cần chú ý:** vì một kết nối HTTP/2 tồn tại lâu và chứa nhiều lời gọi, load balancer tầng 4 (TCP) sẽ dồn mọi lời gọi của một client vào một server. Cần load balancing tầng 7 hoặc phía client (service mesh thường lo việc này).
- **Không có HTTP caching** như REST.
:::
:::en
## 4. gRPC: strict contracts, binary, HTTP/2

With gRPC you define services and messages in a **`.proto`** file, then use code generation (`protoc` or plugins/tools like Buf) to produce **typed client stubs and server interfaces** for many languages. The client calls a function; the library handles encoding, transport and decoding.

**Strengths:**
- **Performance:** Protobuf is a **binary** format, more compact and faster to parse than JSON. **HTTP/2** multiplexes many concurrent calls over **one connection** and compresses headers.
- **Strict contracts and codegen:** change the `.proto` and the compiler flags every incorrect use. Ideal for many services written in many languages.
- **Streaming:** four call types: unary (one request, one response), server streaming, client streaming, bidirectional streaming.
- **Built-in features:** deadlines/timeouts propagated across services, cancellation, metadata, standard status codes (`NOT_FOUND`, `INVALID_ARGUMENT`, `UNAVAILABLE`, `DEADLINE_EXCEEDED`…).
- **Protobuf backward compatibility:** fields are identified by **field number**, not name. Adding fields is safe; **never change or reuse the number** of a removed field (mark it `reserved`).

**Weaknesses:**
- **Browsers can't call standard gRPC directly**, because they don't give JavaScript enough control over HTTP/2 frames (such as trailers). You need **gRPC-Web** through a proxy (e.g. Envoy), alternatives like Connect, or a gateway translating to REST/JSON.
- **Hard to eyeball:** binary payloads, no plain `curl`; you need tools like `grpcurl` and server reflection.
- **Load balancing needs care:** since one long-lived HTTP/2 connection carries many calls, a layer-4 (TCP) load balancer sends all of a client's calls to one server. You need layer-7 or client-side load balancing (service meshes usually handle this).
- **No HTTP caching** like REST.
:::

```protobuf
// order.proto
syntax = "proto3";
package shop.v1;

service OrderService {
  rpc GetOrder (GetOrderRequest) returns (Order);
  rpc WatchOrderStatus (GetOrderRequest) returns (stream OrderStatusUpdate); // server streaming
}

message GetOrderRequest { int64 id = 1; }

message Order {
  int64 id = 1;
  string status = 2;
  int64 total = 3;
  repeated OrderItem items = 4;
  reserved 5;               // a removed field: its number must never be reused
  string currency = 6;      // added later: old clients simply ignore it
}

message OrderItem { int64 product_id = 1; int32 quantity = 2; }
message OrderStatusUpdate { string status = 1; int64 at_unix_ms = 2; }
```

```ts
// Client call with @grpc/grpc-js (stubs generated or loaded from the .proto)
const client = new OrderServiceClient('orders.internal:50051', credentials.createSsl())

client.getOrder(
  { id: 991 },
  { deadline: Date.now() + 500 }, // fail fast instead of hanging if the server is slow
  (err, order) => {
    if (err?.code === status.NOT_FOUND) return handleMissing()
    if (err) throw err
    console.log(order.status)
  },
)
```

:::vi
### Bên trong: một lời gọi gRPC trên dây

**Protobuf mã hóa thế nào.** Mỗi field được ghi thành cặp **(tag, giá trị)**. Tag là một số gộp `(field_number << 3) | wire_type`, trong đó wire type cho biết cách đọc giá trị: 0 là varint (số nguyên độ dài thay đổi), 2 là length-delimited (chuỗi, bytes, message lồng nhau, kèm độ dài phía trước). Lấy message `GetUserReply { int32 id = 1; string name = 2; }` với `id = 150, name = "An"`:

| Phần | Byte | Giải thích |
|---|---|---|
| Tag field 1 | `08` | `(1 << 3) \| 0` = 8, wire type varint |
| Giá trị 150 | `96 01` | varint: 7 bit mỗi byte, bit cao = "còn byte tiếp" |
| Tag field 2 | `12` | `(2 << 3) \| 2` = 18, length-delimited |
| Độ dài | `02` | 2 byte |
| "An" | `41 6E` | UTF-8 |

Tổng cộng 7 byte. JSON tương đương `{"id":150,"name":"An"}` là 22 byte, và parser phải đọc từng ký tự, so khớp tên trường, chuyển chuỗi "150" thành số. Bảng này cũng giải thích quy tắc tương thích: trên dây **không có tên trường**, chỉ có số. Đổi tên an toàn ở tầng dây; đổi số hoặc dùng lại số cũ thì client cũ sẽ đọc byte mới theo nghĩa cũ. Gặp tag lạ, parser đọc wire type để biết bỏ qua bao nhiêu byte, nhờ vậy client cũ bỏ qua được field mới.

**Lời gọi đi trên HTTP/2 thế nào.** HTTP/2 chia kết nối thành nhiều **stream** độc lập, mỗi stream là một chuỗi **frame** có gắn stream id. Một lời gọi unary `GetOrder` là một stream:
1. Client gửi frame **HEADERS**: `:method POST`, `:path /shop.v1.OrderService/GetOrder`, `content-type: application/grpc`, `te: trailers`, và `grpc-timeout` nếu có deadline. Tên service và method nằm trong path, nên proxy tầng 7 định tuyến được theo method.
2. Client gửi frame **DATA** chứa message, đóng gói kiểu **length-prefixed**: 1 byte cờ nén, 4 byte độ dài, rồi đến byte Protobuf. Frame cuối gắn cờ END_STREAM.
3. Server trả **HEADERS** (`:status 200`), rồi **DATA** chứa message trả về.
4. Server kết thúc bằng một frame HEADERS nữa gọi là **trailers**, chứa `grpc-status` (0 là OK) và `grpc-message`. Trạng thái thật của lời gọi nằm ở đây, **sau** phần thân, nên một lời gọi lỗi vẫn có `:status 200`.

Bước 4 là lý do trình duyệt không gọi gRPC chuẩn trực tiếp: `fetch` không cho JavaScript đọc trailers hay điều khiển frame. gRPC-Web chuyển trạng thái vào phần thân để proxy dịch lại.

**Multiplexing và hệ quả với load balancing.** Nhiều stream đan xen frame trên cùng một kết nối TCP, nên lời gọi chậm không chặn lời gọi nhanh ở tầng HTTP (khác HTTP/1.1, nơi mỗi kết nối chỉ xử lý một request tại một thời điểm). Tuy nhiên mất gói TCP vẫn làm mọi stream trên kết nối đó chờ (head-of-line blocking ở tầng TCP, thứ HTTP/3 giải quyết bằng QUIC). Và vì client giữ **một kết nối lâu dài**, load balancer chỉ nhìn kết nối TCP sẽ chọn backend **một lần** cho cả nghìn lời gọi.
:::
:::en
### Underneath: a gRPC call on the wire

**How Protobuf encodes.** Each field is written as a **(tag, value)** pair. The tag is the combined number `(field_number << 3) | wire_type`, where the wire type says how to read the value: 0 is varint (variable-length integer), 2 is length-delimited (strings, bytes, nested messages, prefixed by a length). Take `GetUserReply { int32 id = 1; string name = 2; }` with `id = 150, name = "An"`:

| Part | Bytes | Explanation |
|---|---|---|
| Field 1 tag | `08` | `(1 << 3) \| 0` = 8, varint wire type |
| Value 150 | `96 01` | varint: 7 bits per byte, high bit = "more bytes follow" |
| Field 2 tag | `12` | `(2 << 3) \| 2` = 18, length-delimited |
| Length | `02` | 2 bytes |
| "An" | `41 6E` | UTF-8 |

Seven bytes in total. The equivalent JSON `{"id":150,"name":"An"}` is 22 bytes, and the parser must read character by character, match field names and convert the string "150" into a number. The table also explains the compatibility rules: on the wire **there are no field names**, only numbers. Renaming is wire-safe; changing or reusing a number makes old clients read new bytes with the old meaning. On an unknown tag, the parser uses the wire type to know how many bytes to skip, which is how old clients ignore new fields.

**How the call travels over HTTP/2.** HTTP/2 splits a connection into many independent **streams**, each a sequence of **frames** tagged with a stream id. A unary `GetOrder` call is one stream:
1. The client sends a **HEADERS** frame: `:method POST`, `:path /shop.v1.OrderService/GetOrder`, `content-type: application/grpc`, `te: trailers`, and `grpc-timeout` if there's a deadline. Service and method are in the path, so layer-7 proxies can route per method.
2. The client sends **DATA** frames with the message in **length-prefixed** form: 1 compression-flag byte, 4 length bytes, then the Protobuf bytes. The last frame carries END_STREAM.
3. The server replies with **HEADERS** (`:status 200`), then **DATA** with the response message.
4. The server finishes with another HEADERS frame called **trailers**, holding `grpc-status` (0 is OK) and `grpc-message`. The call's real status lives here, **after** the body, so a failed call still has `:status 200`.

Step 4 is why browsers can't call standard gRPC directly: `fetch` doesn't let JavaScript read trailers or control frames. gRPC-Web moves the status into the body so a proxy can translate.

**Multiplexing and its effect on load balancing.** Many streams interleave frames on one TCP connection, so a slow call doesn't block a fast one at the HTTP layer (unlike HTTP/1.1, where a connection handles one request at a time). A lost TCP packet still stalls every stream on that connection, though (head-of-line blocking at the TCP layer, which HTTP/3 solves with QUIC). And because the client keeps **one long-lived connection**, a load balancer that only sees TCP connections picks a backend **once** for thousands of calls.
:::

```mermaid
sequenceDiagram
    participant C as gRPC client
    participant S as gRPC server
    Note over C,S: One HTTP/2 connection, stream id 1
    C->>S: HEADERS POST /shop.v1.OrderService/GetOrder, grpc-timeout 500m
    C->>S: DATA flag 0, length 3, protobuf bytes, END_STREAM
    S->>C: HEADERS status 200, content-type application/grpc
    S->>C: DATA length-prefixed Order message
    S->>C: HEADERS trailers grpc-status 0, END_STREAM
    Note over C,S: Stream 3 and 5 can interleave frames on the same connection
```

:::vi
Sơ đồ dưới đây cho thấy hệ quả với load balancing. Load balancer tầng 4 cân bằng **kết nối**, nên mọi lời gọi của client A dồn vào một pod. Load balancer tầng 7 (hoặc sidecar của service mesh, hoặc client-side load balancing) hiểu HTTP/2, nên cân bằng từng **lời gọi**.
:::
:::en
The diagram below shows the load-balancing consequence. A layer-4 load balancer balances **connections**, so all of client A's calls land on one pod. A layer-7 load balancer (or a service mesh sidecar, or client-side load balancing) understands HTTP/2 and balances individual **calls**.
:::

```mermaid
flowchart LR
    subgraph L4["Layer 4: per connection"]
        CA["Client A, 1 HTTP/2 connection, 1000 calls"] --> LB4["TCP load balancer"]
        LB4 -- "all 1000 calls" --> P1["Pod 1 overloaded"]
        LB4 -. "nothing" .-> P2["Pod 2 idle"]
    end
    subgraph L7["Layer 7: per call"]
        CB["Client B, 1 HTTP/2 connection, 1000 calls"] --> LB7["L7 proxy or mesh sidecar"]
        LB7 -- "about 500 calls" --> Q1["Pod 1"]
        LB7 -- "about 500 calls" --> Q2["Pod 2"]
    end
```

:::vi
## 5. So sánh tổng hợp
:::
:::en
## 5. Side-by-side comparison
:::

| Tiêu chí / Criterion | REST | GraphQL | gRPC |
|---|---|---|---|
| Mô hình / Model | Tài nguyên + method HTTP / Resources + HTTP methods | Schema + truy vấn do client viết / Schema + client-written queries | Service + hàm (RPC) / Services + procedures (RPC) |
| Định dạng / Format | Thường JSON / Usually JSON | JSON | Protobuf (nhị phân / binary) |
| Transport | HTTP/1.1 hoặc / or HTTP/2 | HTTP (thường / usually `POST`), WebSocket cho / for subscriptions | HTTP/2 |
| Hợp đồng / Contract | Tùy chọn (OpenAPI) / Optional (OpenAPI) | Schema bắt buộc / Required schema | `.proto` bắt buộc / Required `.proto` |
| Over/under-fetching | Thường gặp / Common | Client chọn trường / Client picks fields | Do thiết kế message / Depends on message design |
| HTTP caching | ✅ tự nhiên / natural | ⚠️ khó / hard | ❌ |
| Trình duyệt / Browser | ✅ | ✅ | ⚠️ cần gRPC-Web / needs gRPC-Web |
| Streaming | Hạn chế (SSE, WebSocket riêng) / Limited (separate SSE, WebSocket) | Subscription | ✅ bốn kiểu / four modes |
| Versioning | URL/header version / URL or header versioning | Thêm trường, `@deprecated` / Add fields, `@deprecated` | Field number, package version |
| Debug | ✅ dễ / easy | Trung bình / Medium | Cần công cụ / Needs tooling |
| Phù hợp / Best for | API công khai, CRUD, đọc nhiều cần cache / Public APIs, CRUD, cacheable reads | Nhiều client, UI phức tạp, gộp nhiều nguồn / Many clients, complex UIs, aggregating sources | Service-to-service nội bộ, độ trễ thấp, streaming / Internal service-to-service, low latency, streaming |

:::vi
## 6. Chọn thế nào trong thực tế

- **API công khai cho đối tác/bên thứ ba:** REST (kèm OpenAPI) là lựa chọn an toàn nhất: ai cũng gọi được, dễ tài liệu hóa, cache được. GraphQL công khai cũng có (GitHub cung cấp cả REST và GraphQL), nhưng đòi hỏi kiểm soát chi phí truy vấn kỹ.
- **Backend cho ứng dụng web/mobile có giao diện phức tạp, nhiều loại client:** GraphQL hoặc REST kèm BFF. GraphQL đáng giá khi số màn hình và client lớn, team frontend muốn tự chủ; REST + BFF đơn giản hơn khi team nhỏ.
- **Giao tiếp nội bộ giữa microservice:** gRPC khi cần hiệu năng, hợp đồng chặt giữa nhiều ngôn ngữ, streaming. REST nội bộ vẫn hoàn toàn ổn nếu tải vừa phải và team quen thuộc. Với giao tiếp bất đồng bộ thì dùng [message queue](#/backend/middle/message-queue).
- **Kết hợp là bình thường:** nhiều hệ thống dùng gRPC giữa các service, một lớp GraphQL hoặc REST ở rìa cho client, và message queue cho sự kiện.

Dù chọn kiểu nào, các vấn đề nền tảng vẫn giống nhau: xác thực và phân quyền, rate limiting (xem [Rate limiting và idempotency](#/backend/middle/rate-limiting)), idempotency cho thao tác ghi, timeout và retry, tương thích ngược (xem [Versioning API](#/backend/middle/api-versioning)), quan sát (log, metric, trace).
:::
:::en
## 6. Choosing in practice

- **Public APIs for partners/third parties:** REST (with OpenAPI) is the safest choice: anyone can call it, it's easy to document, and it's cacheable. Public GraphQL exists too (GitHub offers both REST and GraphQL), but demands careful query-cost control.
- **Backends for web/mobile apps with complex UIs and many client types:** GraphQL, or REST with a BFF. GraphQL pays off with many screens and clients and frontend teams wanting autonomy; REST + BFF is simpler for small teams.
- **Internal microservice communication:** gRPC when you need performance, strict contracts across languages, or streaming. Internal REST is perfectly fine at moderate load with a team that knows it. For asynchronous communication, use a [message queue](#/backend/middle/message-queue).
- **Mixing is normal:** many systems use gRPC between services, a GraphQL or REST layer at the edge for clients, and a message queue for events.

Whatever you choose, the fundamentals don't change: authentication and authorization, rate limiting (see [Rate limiting and idempotency](#/backend/middle/rate-limiting)), idempotency for writes, timeouts and retries, backward compatibility (see [API versioning](#/backend/middle/api-versioning)), and observability (logs, metrics, traces).
:::

:::vi
## 7. Lỗi hay gặp

- Chọn GraphQL vì "đang hot" cho một API CRUD đơn giản, rồi phải xử lý N+1, giới hạn truy vấn, caching mà không thu được lợi ích gì.
- GraphQL không có DataLoader, giới hạn độ sâu hay cost analysis.
- Chỉ kiểm tra quyền ở resolver gốc, quên các trường lồng nhau trả dữ liệu nhạy cảm.
- Monitoring GraphQL bằng status code trong khi mọi lỗi đều là `200`.
- gRPC: dùng lại field number đã xóa, làm client cũ đọc sai dữ liệu.
- gRPC: không đặt deadline, một service chậm làm treo cả chuỗi lời gọi.
- gRPC sau load balancer tầng 4, mọi lời gọi dồn vào một instance.
- REST: thiết kế endpoint theo động từ (`/getUserOrders`), status code sai, không có hợp đồng rõ ràng.
:::
:::en
## 7. Common mistakes

- Choosing GraphQL because it's "trendy" for a simple CRUD API, then wrestling with N+1, query limits and caching for no real benefit.
- GraphQL without DataLoader, depth limits or cost analysis.
- Checking permissions only in root resolvers, forgetting nested fields that expose sensitive data.
- Monitoring GraphQL by status code when every error is a `200`.
- gRPC: reusing a removed field number, making old clients misread data.
- gRPC: no deadlines, so one slow service hangs the whole call chain.
- gRPC behind a layer-4 load balancer, so all calls pile onto one instance.
- REST: verb-based endpoints (`/getUserOrders`), wrong status codes, no clear contract.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. GraphQL giải quyết vấn đề gì của REST, và cái giá là gì? / What REST problems does GraphQL solve, and at what cost?</summary>

:::vi
GraphQL giải quyết over-fetching và under-fetching: client chỉ định đúng các trường cần, kể cả dữ liệu lồng nhau, và nhận tất cả trong một request, thay vì nhiều request nối tiếp hoặc nhận thừa dữ liệu. Nó cũng có schema có kiểu làm hợp đồng và cho phép thêm trường mà không cần version. Cái giá là server phức tạp hơn: phải xử lý N+1 trong resolver bằng DataLoader, chống truy vấn quá đắt bằng giới hạn độ sâu và cost analysis, mất HTTP caching tự nhiên vì mọi thứ đi qua một endpoint `POST`, xử lý lỗi và monitoring khác vì lỗi thường trả `200`, và phân quyền phải làm ở mức trường.
:::
:::en
GraphQL solves over-fetching and under-fetching: the client specifies exactly the fields it needs, nested data included, and gets it all in one request instead of several chained requests or excess data. It also provides a typed schema as a contract and lets you add fields without versioning. The cost is server complexity: handling N+1 in resolvers with DataLoader, guarding against expensive queries with depth limits and cost analysis, losing natural HTTP caching because everything goes through one `POST` endpoint, different error handling and monitoring since errors usually return `200`, and authorization done at field level.
:::

</details>

<details>
<summary>Q2. Vì sao gRPC nhanh hơn REST/JSON? / Why is gRPC faster than REST/JSON?</summary>

:::vi
Có hai lý do chính. Một là Protobuf: định dạng nhị phân, không lặp lại tên trường như JSON mà dùng số thứ tự field, nên payload nhỏ hơn và việc mã hóa, giải mã nhanh hơn, tốn ít CPU hơn so với parse JSON. Hai là HTTP/2: multiplexing nhiều lời gọi song song trên một kết nối lâu dài, không phải mở kết nối mới hay chịu head-of-line blocking ở tầng HTTP như HTTP/1.1, cùng với nén header. Nhưng tôi sẽ nói thêm: mức chênh lệch thực tế phụ thuộc vào payload và hệ thống, và với phần lớn API thì thời gian chủ yếu nằm ở database chứ không ở serialize, nên lý do chọn gRPC thường là hợp đồng chặt, sinh code và streaming nhiều hơn là tốc độ thuần.
:::
:::en
Two main reasons. First, Protobuf: a binary format that uses field numbers instead of repeating field names like JSON, so payloads are smaller and encoding/decoding is faster and cheaper on CPU than parsing JSON. Second, HTTP/2: multiplexing many concurrent calls over one long-lived connection, with no new connections per call or HTTP-level head-of-line blocking as in HTTP/1.1, plus header compression. I'd add, though, that the real-world gap depends on payloads and the system, and for most APIs the time is dominated by the database rather than serialization, so gRPC is usually chosen for strict contracts, codegen and streaming more than raw speed.
:::

</details>

<details>
<summary>Q3. Truy vấn GraphQL lấy 100 bài viết kèm tác giả làm database nhận 101 query. Sửa thế nào? / A GraphQL query for 100 posts with authors hits the database 101 times. How do you fix it?</summary>

:::vi
Đây là N+1 trong resolver: resolver `posts` chạy một query, sau đó resolver `author` chạy riêng cho từng bài, mỗi lần một query. Cách sửa chuẩn là DataLoader: resolver `author` gọi `loaders.userById.load(post.authorId)`, DataLoader gom mọi lời gọi `load` trong cùng một tick event loop thành một lần gọi hàm batch, chạy một query `WHERE id = ANY($1)`, rồi trả kết quả đúng thứ tự cho từng lời gọi. Kết quả là 2 query thay vì 101. Loader phải được tạo mới cho mỗi request để cache không rò rỉ dữ liệu giữa các người dùng. Một cách khác là ở resolver `posts` nhìn trước các trường được yêu cầu và JOIN sẵn, nhưng DataLoader đơn giản và tổng quát hơn.
:::
:::en
That's N+1 in resolvers: the `posts` resolver runs one query, then the `author` resolver runs separately per post, one query each. The standard fix is DataLoader: the `author` resolver calls `loaders.userById.load(post.authorId)`, DataLoader collects all `load` calls made in the same event-loop tick into one batch function call, runs a single `WHERE id = ANY($1)` query, and returns results in the right order to each caller. That's 2 queries instead of 101. Loaders must be created per request so their cache doesn't leak data between users. Alternatively the `posts` resolver can look ahead at the requested fields and JOIN up front, but DataLoader is simpler and more general.
:::

</details>

<details>
<summary>Q4. Bạn thiết kế API cho hệ thống thương mại điện tử có web, app mobile và 15 microservice phía sau. Chọn kiểu nào ở đâu? / Designing APIs for an e-commerce system with web, mobile and 15 backend microservices: which style where?</summary>

:::vi
Tôi sẽ chia theo từng ranh giới. Giữa các microservice nội bộ, các lời gọi đồng bộ dùng gRPC để có hợp đồng chặt qua file `.proto`, sinh code cho nhiều ngôn ngữ, có deadline và hiệu năng tốt; các luồng bất đồng bộ như đơn hàng đã tạo hay thanh toán thành công đi qua message queue. Ở rìa cho web và mobile, tôi đặt một lớp GraphQL hoặc BFF: GraphQL nếu có nhiều màn hình phức tạp và nhiều loại client cần dữ liệu khác nhau, nó gộp dữ liệu từ nhiều service trong một request; REST với BFF riêng cho web và mobile nếu team nhỏ và muốn đơn giản. API cho đối tác như đơn vị vận chuyển hay webhook thanh toán thì dùng REST với OpenAPI vì dễ tích hợp nhất. Dữ liệu công khai đọc nhiều như danh mục sản phẩm thì cần cache được qua CDN, nên REST `GET` hoặc persisted query qua `GET` sẽ phù hợp.
:::
:::en
I'd decide per boundary. Between internal microservices, synchronous calls use gRPC for strict `.proto` contracts, multi-language codegen, deadlines and good performance; asynchronous flows like order created or payment succeeded go through a message queue. At the edge for web and mobile, I'd put a GraphQL layer or BFFs: GraphQL if there are many complex screens and client types with different data needs, since it aggregates data from several services in one request; REST with separate web and mobile BFFs if the team is small and wants simplicity. Partner-facing APIs, like shipping providers or payment webhooks, use REST with OpenAPI because they're easiest to integrate. Public read-heavy data like the product catalog must be CDN-cacheable, so REST `GET`s or persisted queries over `GET` fit.
:::

</details>

<details>
<summary>Q5. Thay đổi nào trong file .proto là an toàn, thay đổi nào phá vỡ tương thích? / Which .proto changes are safe and which break compatibility?</summary>

:::vi
An toàn: thêm field mới với số chưa từng dùng, vì client cũ bỏ qua field lạ và client mới thấy giá trị mặc định khi server cũ không gửi; thêm method mới vào service; đổi tên field, vì trên dây chỉ dùng số, dù đổi tên vẫn làm hỏng code đã sinh và JSON mapping. Phá vỡ: đổi số của field, đổi kiểu field sang kiểu không tương thích, dùng lại số của field đã xóa, vì client cũ sẽ hiểu dữ liệu mới theo nghĩa cũ. Khi xóa field phải đánh dấu `reserved` cả số lẫn tên để không ai dùng lại. Với thay đổi lớn thì tạo package version mới như `shop.v2` và chạy song song một thời gian. Công cụ như `buf breaking` có thể kiểm tra tự động trong CI.
:::
:::en
Safe: adding a field with a never-used number, since old clients ignore unknown fields and new clients see defaults when old servers don't send it; adding a new method to a service; renaming a field, since the wire format only uses numbers, though a rename still breaks generated code and JSON mapping. Breaking: changing a field's number, changing its type to an incompatible one, reusing a deleted field's number, since old clients will interpret new data with the old meaning. When deleting a field, mark both its number and name `reserved` so nobody reuses them. For big changes, create a new package version like `shop.v2` and run both for a while. Tools like `buf breaking` can check this automatically in CI.
:::

</details>

:::vi
## 9. Tóm tắt

- REST: theo tài nguyên, đơn giản, tận dụng HTTP caching; dễ over/under-fetching.
- GraphQL: client chọn đúng dữ liệu trong một request, schema có kiểu; phải xử lý N+1 (DataLoader), chi phí truy vấn, caching và phân quyền mức trường.
- gRPC: Protobuf nhị phân trên HTTP/2, hợp đồng `.proto` và sinh code, streaming, deadline; trình duyệt cần gRPC-Web, load balancing cần tầng 7.
- REST cho API công khai và dữ liệu cần cache; GraphQL/BFF cho nhiều client với UI phức tạp; gRPC cho giao tiếp nội bộ giữa service.
- Kết hợp nhiều kiểu là bình thường; các vấn đề nền tảng (auth, rate limit, timeout, tương thích ngược) luôn phải giải quyết.
:::
:::en
## 9. Summary

- REST: resource-oriented, simple, leverages HTTP caching; prone to over/under-fetching.
- GraphQL: clients fetch exactly what they need in one request with a typed schema; you must handle N+1 (DataLoader), query cost, caching and field-level authorization.
- gRPC: binary Protobuf over HTTP/2, `.proto` contracts and codegen, streaming, deadlines; browsers need gRPC-Web, load balancing needs layer 7.
- REST for public APIs and cacheable data; GraphQL/BFF for many clients with complex UIs; gRPC for internal service-to-service calls.
- Mixing styles is normal; the fundamentals (auth, rate limiting, timeouts, backward compatibility) always need solving.
:::
