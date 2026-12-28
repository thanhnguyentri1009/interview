---
title_vi: "HTTP: method, status code, header"
title_en: "HTTP: methods, status codes, headers"
summary_vi: Mọi API web đều nói chuyện bằng HTTP. Bài này đi từ lúc client mở kết nối (DNS, TCP, TLS) tới cách server đọc từng byte của request, rồi giải thích method, status code, header, cache có điều kiện và khác biệt giữa HTTP/1.1, HTTP/2, HTTP/3, kèm lý do đằng sau từng quy tắc.
summary_en: Every web API speaks HTTP. This article goes from the moment a client opens a connection (DNS, TCP, TLS) to how the server reads each byte of a request, then explains methods, status codes, headers, conditional caching and the differences between HTTP/1.1, HTTP/2 and HTTP/3, with the reasoning behind every rule.
tags: http, api, backend, interview
---

:::vi
## 1. Vấn đề HTTP giải quyết

Hai chương trình chạy trên hai máy khác nhau (trình duyệt và server, hay app mobile và API, hay service A và service B) cần trao đổi dữ liệu. Mạng chỉ cho chúng một thứ: một **dòng byte** đi qua lại. Dòng byte không có khái niệm "tôi muốn lấy danh sách user" hay "lỗi rồi, bạn không có quyền". Hai bên cần một **ngôn ngữ chung** quy định: ai nói trước, nói theo định dạng nào, làm sao biết một tin nhắn đã kết thúc, và kết quả được báo lại ra sao.

**HTTP** (HyperText Transfer Protocol) chính là ngôn ngữ đó. Nó theo mô hình **request – response**: client gửi một request, server trả về **đúng một** response cho request đó. Server không bao giờ tự gửi gì khi client chưa hỏi (muốn server chủ động đẩy dữ liệu thì phải dùng thứ khác như WebSocket hay SSE).

HTTP có ba đặc điểm thiết kế quan trọng, và gần như mọi quy tắc trong bài đều suy ra từ chúng:

- **Dạng văn bản, dễ đọc** (ở HTTP/1.1): bạn có thể mở terminal và gõ tay một request. Điều này giúp HTTP dễ debug và được mọi ngôn ngữ hỗ trợ.
- **Stateless (không trạng thái):** mỗi request tự chứa đủ thông tin để xử lý. Server không bắt buộc phải nhớ request trước. Nhờ vậy bạn có thể đặt 10 server sau một load balancer và request nào đến server nào cũng được.
- **Có ngữ nghĩa chuẩn:** method (`GET`, `POST`...) và status code (`404`, `500`...) có ý nghĩa thống nhất. Nhờ vậy các thành phần trung gian như proxy, CDN, cache của trình duyệt, thư viện retry có thể hiểu và xử lý request **mà không cần biết gì về nghiệp vụ của bạn**.

Ý cuối là lý do bạn phải dùng method và status code cho đúng: chúng không phải để "cho đẹp", mà là hợp đồng với hàng loạt phần mềm bạn không viết.
:::
:::en
## 1. The problem HTTP solves

Two programs on two different machines (a browser and a server, a mobile app and an API, service A and service B) need to exchange data. The network gives them exactly one thing: a **stream of bytes** going back and forth. A byte stream has no notion of "I want the list of users" or "error, you're not allowed". Both sides need a **shared language** that says who speaks first, in what format, how to tell where a message ends, and how the outcome is reported.

**HTTP** (HyperText Transfer Protocol) is that language. It follows a **request–response** model: the client sends a request and the server returns **exactly one** response to it. The server never sends anything unasked (for server push you need something else, such as WebSocket or SSE).

HTTP has three important design traits, and nearly every rule in this article follows from them:

- **Textual and readable** (in HTTP/1.1): you can open a terminal and type a request by hand. That makes HTTP easy to debug and supported by every language.
- **Stateless:** each request carries everything needed to process it. The server isn't required to remember previous requests. That's why you can put 10 servers behind a load balancer and any request can go to any of them.
- **Standard semantics:** methods (`GET`, `POST`...) and status codes (`404`, `500`...) have agreed meanings. Intermediaries such as proxies, CDNs, the browser cache and retry libraries can understand and handle requests **without knowing anything about your business logic**.

That last point is why methods and status codes must be used correctly: they aren't decoration, they're a contract with a whole ecosystem of software you didn't write.
:::

:::vi
## 2. HTTP nằm ở đâu: các tầng bên dưới

HTTP không tự chuyển byte qua mạng. Nó đứng trên vai các giao thức khác, mỗi tầng giải quyết một việc:

1. **DNS** đổi tên miền (`api.example.com`) thành địa chỉ IP (`93.184.215.14`). Máy tính chỉ định tuyến được theo IP.
2. **IP** đưa từng gói tin (packet) từ máy này tới máy kia, nhưng không đảm bảo gói tới nơi, không đảm bảo đúng thứ tự.
3. **TCP** biến các gói tin rời rạc đó thành một **dòng byte tin cậy, đúng thứ tự**: đánh số thứ tự từng byte, gửi lại gói bị mất, sắp xếp lại gói tới lộn xộn. HTTP/1.1 và HTTP/2 chạy trên TCP.
4. **TLS** mã hóa dòng byte đó và xác thực server bằng **chứng chỉ (certificate)**. HTTP chạy trên TLS gọi là **HTTPS**.
5. **HTTP** định nghĩa nội dung của dòng byte: request trông thế nào, response trông thế nào.

Vì sao cần chia tầng? Vì mỗi tầng có thể thay đổi độc lập. HTTP không cần biết gói tin đi qua Wi-Fi hay cáp quang; TCP không cần biết bên trên là HTTP hay giao thức database. Riêng HTTP/3 thay TCP bằng **QUIC** chạy trên UDP (xem mục 10).
:::
:::en
## 2. Where HTTP sits: the layers underneath

HTTP doesn't move bytes across the network by itself. It stands on other protocols, each solving one problem:

1. **DNS** turns a domain name (`api.example.com`) into an IP address (`93.184.215.14`). Machines can only route by IP.
2. **IP** carries individual packets from one machine to another, but guarantees neither delivery nor order.
3. **TCP** turns those loose packets into a **reliable, ordered byte stream**: it numbers every byte, resends lost packets and reorders packets that arrive out of order. HTTP/1.1 and HTTP/2 run over TCP.
4. **TLS** encrypts that byte stream and authenticates the server with a **certificate**. HTTP over TLS is called **HTTPS**.
5. **HTTP** defines what goes inside the byte stream: what a request and a response look like.

Why layers? Because each one can change independently. HTTP doesn't care whether packets travel over Wi-Fi or fiber; TCP doesn't care whether HTTP or a database protocol sits on top. HTTP/3 is the exception that replaces TCP with **QUIC** over UDP (see section 10).
:::

```mermaid
flowchart TB
    App["Your code: fetch, axios, Express handler"] --> HTTP["HTTP: methods, status codes, headers, body"]
    HTTP --> TLS["TLS: encryption + server certificate"]
    TLS --> TCP["TCP: reliable ordered byte stream"]
    TCP --> IP["IP: route packets between machines"]
    IP --> Link["Wi-Fi, Ethernet, fiber"]
    DNS["DNS: api.example.com to IP address"] -.-> TCP
```

:::vi
## 3. Vòng đời một request HTTPS, từng bước

Giả sử app gọi `fetch('https://api.example.com/users/42')` lần đầu tiên, chưa có kết nối nào sẵn. Đây là những gì thực sự xảy ra:

1. **Phân tích URL.** Client tách ra: scheme `https` (nên dùng TLS, cổng mặc định 443), host `api.example.com`, path `/users/42`.
2. **DNS lookup.** Client hỏi DNS resolver "IP của `api.example.com` là gì?". Kết quả thường được cache ở nhiều nơi (trình duyệt, hệ điều hành, resolver) theo thời gian sống TTL, nên lần sau gần như không tốn thời gian.
3. **TCP handshake (bắt tay 3 bước).** Client gửi `SYN`, server trả `SYN-ACK`, client gửi `ACK`. Mục đích: hai bên thống nhất số thứ tự ban đầu để đánh số byte. Tốn **1 RTT** (round-trip time: thời gian một gói đi và về) trước khi gửi được dữ liệu.
4. **TLS handshake.** Client gửi `ClientHello` (các thuật toán hỗ trợ, khóa tạm thời). Server trả `ServerHello` kèm **certificate**. Client kiểm tra certificate: có được một CA (Certificate Authority) đáng tin ký không, còn hạn không, có đúng tên miền không. Hai bên tính ra một khóa phiên chung để mã hóa. Với TLS 1.3 bước này tốn **1 RTT**, TLS 1.2 tốn 2 RTT.
5. **Gửi HTTP request.** Giờ mới tới HTTP: client ghi các byte của request (dòng đầu, header, body) vào kênh TLS.
6. **Server xử lý.** Server đọc byte, parse request, chạy code của bạn (có thể gọi database), tạo response (mục 5 mô tả chi tiết).
7. **Nhận response.** Client đọc status code và header, rồi đọc body cho tới khi đủ số byte.
8. **Giữ kết nối.** Với HTTP/1.1, kết nối mặc định được giữ lại (**keep-alive**) để request sau dùng tiếp, bỏ qua được bước 2 đến 4.

Bảng dưới đây ước lượng thời gian với một RTT giả định 50ms (con số minh họa, thực tế tùy mạng):

| Bước | Tốn | Thời điểm sau bước (ms) | Lần gọi sau (kết nối đã mở) |
|---|---|---|---|
| DNS (chưa cache) | ~1 RTT | 50 | bỏ qua |
| TCP handshake | 1 RTT | 100 | bỏ qua |
| TLS 1.3 handshake | 1 RTT | 150 | bỏ qua |
| Request + response | 1 RTT + thời gian server xử lý | 200 + xử lý | 50 + xử lý |

Bài học rút ra: **chi phí mở kết nối thường lớn hơn chính request**. Đây là lý do server nên bật keep-alive, client nên tái sử dụng kết nối (một HTTP client dùng chung, không tạo mới mỗi lần gọi), và vì sao HTTP/2, HTTP/3 tập trung giảm số RTT.
:::
:::en
## 3. The lifecycle of an HTTPS request, step by step

Say an app calls `fetch('https://api.example.com/users/42')` for the first time, with no open connection. Here's what actually happens:

1. **Parse the URL.** The client splits out the scheme `https` (use TLS, default port 443), the host `api.example.com` and the path `/users/42`.
2. **DNS lookup.** The client asks a DNS resolver "what's the IP of `api.example.com`?". The answer is usually cached at several levels (browser, OS, resolver) for its TTL, so next time it costs almost nothing.
3. **TCP handshake (3-way).** The client sends `SYN`, the server replies `SYN-ACK`, the client sends `ACK`. Purpose: both sides agree on initial sequence numbers to number the bytes. It costs **1 RTT** (round-trip time: how long a packet takes to go there and back) before any data can flow.
4. **TLS handshake.** The client sends `ClientHello` (supported algorithms, an ephemeral key). The server replies with `ServerHello` plus its **certificate**. The client checks the certificate: is it signed by a trusted CA (Certificate Authority), still valid, issued for this domain? Both sides derive a shared session key for encryption. With TLS 1.3 this takes **1 RTT**; TLS 1.2 takes 2.
5. **Send the HTTP request.** Only now does HTTP start: the client writes the request bytes (start line, headers, body) into the TLS channel.
6. **The server processes it.** It reads the bytes, parses the request, runs your code (maybe querying a database) and builds a response (section 5 covers this in detail).
7. **Receive the response.** The client reads the status code and headers, then reads the body until it has all the bytes.
8. **Keep the connection.** In HTTP/1.1 the connection is kept open by default (**keep-alive**) so the next request can reuse it, skipping steps 2 to 4.

The table below estimates timing with an assumed 50ms RTT (illustrative numbers; real networks vary):

| Step | Cost | Elapsed after step (ms) | Next call (connection open) |
|---|---|---|---|
| DNS (not cached) | ~1 RTT | 50 | skipped |
| TCP handshake | 1 RTT | 100 | skipped |
| TLS 1.3 handshake | 1 RTT | 150 | skipped |
| Request + response | 1 RTT + server time | 200 + server time | 50 + server time |

The lesson: **opening a connection often costs more than the request itself**. That's why servers should enable keep-alive, clients should reuse connections (one shared HTTP client, not a new one per call), and why HTTP/2 and HTTP/3 focus on cutting round trips.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant D as DNS resolver
    participant S as Server
    C->>D: IP of api.example.com?
    D-->>C: 93.184.215.14
    C->>S: TCP SYN
    S-->>C: SYN-ACK
    C->>S: ACK
    C->>S: TLS ClientHello
    S-->>C: ServerHello + certificate + Finished
    C->>S: TLS Finished + GET /users/42
    Note over S: parse, route, run handler, query DB
    S-->>C: HTTP/1.1 200 OK + JSON body
    Note over C,S: connection kept alive for the next request
```

:::vi
## 4. Định dạng message: server biết request kết thúc ở đâu?

Một request HTTP/1.1 là văn bản, mỗi dòng kết thúc bằng `CRLF` (hai ký tự `\r\n`):

1. **Dòng đầu (request line):** `METHOD path version`, ví dụ `POST /api/users HTTP/1.1`.
2. **Header:** mỗi dòng `Tên: giá trị`. Tên header không phân biệt hoa thường. Header `Host` là **bắt buộc** ở HTTP/1.1, vì một địa chỉ IP có thể phục vụ nhiều tên miền và server cần biết bạn muốn tên nào.
3. **Một dòng trống** (`\r\n` đứng riêng): đánh dấu hết header.
4. **Body** (không bắt buộc).

Câu hỏi then chốt: TCP chỉ là dòng byte liên tục, nhiều request có thể đi nối nhau trên cùng một kết nối. Vậy server biết body dài bao nhiêu bằng cách nào? Có hai cách:

- **`Content-Length: 39`**: body dài đúng 39 byte. Server đọc đúng 39 byte rồi coi như hết request; byte thứ 40 là đầu request tiếp theo.
- **`Transfer-Encoding: chunked`**: dùng khi chưa biết trước độ dài (ví dụ server stream dữ liệu). Body được gửi thành từng khúc, mỗi khúc có độ dài ở đầu, và một khúc độ dài 0 báo kết thúc.

Nếu không có body (như `GET` thông thường), dòng trống chính là điểm kết thúc. Response có cấu trúc giống hệt, chỉ khác dòng đầu là **status line**: `HTTP/1.1 201 Created`.

Vì sao chi tiết này quan trọng với một backend developer? Vì khi proxy và server **hiểu khác nhau** về chỗ kết thúc của request (ví dụ một bên tin `Content-Length`, bên kia tin `Transfer-Encoding`), kẻ tấn công có thể "giấu" một request thứ hai bên trong body. Lỗ hổng này gọi là **HTTP request smuggling**. Đây cũng là lý do bạn không nên tự viết parser HTTP mà nên dùng server đã được kiểm chứng.
:::
:::en
## 4. Message format: how does the server know where a request ends?

An HTTP/1.1 request is text, each line terminated by `CRLF` (the two characters `\r\n`):

1. **Request line:** `METHOD path version`, e.g. `POST /api/users HTTP/1.1`.
2. **Headers:** one `Name: value` per line. Header names are case-insensitive. The `Host` header is **mandatory** in HTTP/1.1, because one IP address can serve many domains and the server needs to know which one you want.
3. **An empty line** (a lone `\r\n`): marks the end of the headers.
4. **Body** (optional).

The key question: TCP is just a continuous byte stream, and several requests can travel back to back on one connection. So how does the server know how long the body is? Two ways:

- **`Content-Length: 39`**: the body is exactly 39 bytes. The server reads exactly 39 bytes and considers the request complete; byte 40 starts the next request.
- **`Transfer-Encoding: chunked`**: used when the length isn't known up front (e.g. the server is streaming). The body is sent in chunks, each prefixed by its length, and a zero-length chunk marks the end.

Without a body (like a typical `GET`), the empty line itself is the end. A response has the same structure; only the first line differs, the **status line**: `HTTP/1.1 201 Created`.

Why does a backend developer care? Because when a proxy and a server **disagree** about where a request ends (one trusts `Content-Length`, the other `Transfer-Encoding`), an attacker can hide a second request inside the body. That vulnerability is called **HTTP request smuggling**. It's also why you shouldn't hand-roll an HTTP parser; use a battle-tested server.
:::

```http
POST /api/users HTTP/1.1
Host: api.example.com
Content-Type: application/json
Authorization: Bearer eyJhbGciOi...
Content-Length: 39

{"name": "An", "email": "an@mail.com"}
```

```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: /api/users/42
Content-Length: 48

{"id": 42, "name": "An", "email": "an@mail.com"}
```

:::vi
## 5. Bên trong server: từ byte tới handler của bạn

Khi bạn viết `app.post('/api/users', handler)` trong Express, rất nhiều việc diễn ra trước khi `handler` được gọi:

1. **Accept kết nối.** Hệ điều hành nhận kết nối TCP trên cổng server đang lắng nghe. Phía trước thường có reverse proxy hoặc load balancer (Nginx, cloud LB) làm luôn phần TLS, rồi chuyển tiếp request dạng HTTP thường vào app.
2. **Parse.** HTTP server của runtime (ví dụ module `http` của Node.js) đọc byte, tách request line, header, và biết độ dài body nhờ `Content-Length` hoặc chunked. Kết quả là một object request có `method`, `url`, `headers`.
3. **Middleware.** Framework chạy lần lượt các middleware: ghi log, đọc cookie, parse body JSON thành object (`express.json()`), kiểm tra token. Một middleware có thể dừng chuỗi bằng cách trả response luôn, ví dụ `401` khi thiếu token.
4. **Routing.** Framework so khớp **cặp method + path** với bảng route. Cùng path `/api/users` nhưng `GET` và `POST` là hai handler khác nhau. Khớp path nhưng sai method thì đúng chuẩn nên trả `405 Method Not Allowed`; không khớp path nào thì `404`.
5. **Handler.** Code nghiệp vụ của bạn chạy: validate, gọi database, tính toán.
6. **Serialize response.** Bạn gọi `res.status(201).json(user)`: framework đổi object thành chuỗi JSON, tự đặt `Content-Type: application/json` và `Content-Length`, rồi ghi status line, header, body xuống socket.
7. **Lỗi không bắt được** sẽ rơi vào error handler, thường trả `500`.

Hiểu chuỗi này giúp debug: request bị `401` trước khi tới handler là do middleware auth; `req.body` là `undefined` thường do thiếu middleware parse body hoặc client quên header `Content-Type: application/json`.
:::
:::en
## 5. Inside the server: from bytes to your handler

When you write `app.post('/api/users', handler)` in Express, a lot happens before `handler` is called:

1. **Accept the connection.** The OS accepts a TCP connection on the port the server listens on. In front there's usually a reverse proxy or load balancer (Nginx, a cloud LB) that also terminates TLS and forwards the request into the app as plain HTTP.
2. **Parse.** The runtime's HTTP server (e.g. Node.js's `http` module) reads the bytes, splits the request line and headers, and knows the body length from `Content-Length` or chunking. The result is a request object with `method`, `url` and `headers`.
3. **Middleware.** The framework runs middleware in order: logging, cookie parsing, parsing a JSON body into an object (`express.json()`), token checks. A middleware can stop the chain by responding immediately, e.g. `401` for a missing token.
4. **Routing.** The framework matches the **method + path pair** against the route table. Same path `/api/users`, but `GET` and `POST` are different handlers. A matching path with the wrong method should, per the spec, get `405 Method Not Allowed`; no matching path gets `404`.
5. **Handler.** Your business code runs: validation, database calls, computation.
6. **Serialize the response.** You call `res.status(201).json(user)`: the framework turns the object into a JSON string, sets `Content-Type: application/json` and `Content-Length`, then writes the status line, headers and body to the socket.
7. **Uncaught errors** fall through to an error handler, usually producing `500`.

Knowing this chain helps debugging: a `401` before your handler runs comes from the auth middleware; `req.body` being `undefined` usually means the body-parsing middleware is missing or the client forgot `Content-Type: application/json`.
:::

```mermaid
flowchart LR
    A["TCP connection (TLS ended at proxy)"] --> B["HTTP parser: request line, headers, body length"]
    B --> C["Middleware: log, cookies, JSON body, auth"]
    C -- "missing token" --> X["401 response"]
    C --> D{"Route match on method + path"}
    D -- "no path" --> N["404"]
    D -- "path ok, wrong method" --> M["405"]
    D -- "match" --> H["Handler: validate, DB, logic"]
    H --> R["Serialize: status line, headers, JSON body"]
    H -- "throws" --> E["Error handler: 500"]
```

:::vi
## 6. HTTP method: safe và idempotent thực sự để làm gì

Method cho biết client muốn **làm gì** với tài nguyên ở đường dẫn đó. Hai tính chất cần nắm chắc:

- **Safe:** client không yêu cầu thay đổi gì trên server (chỉ đọc). Hệ quả: trình duyệt được phép prefetch, crawler được phép đi theo link `GET` mà không sợ phá dữ liệu. Nếu bạn làm endpoint `GET /users/42/delete`, một crawler hay tính năng prefetch có thể vô tình xóa user.
- **Idempotent:** gọi 1 lần hay 10 lần thì **trạng thái cuối cùng** trên server như nhau. Hệ quả: khi mạng lỗi, client, proxy hoặc thư viện có thể **tự động gửi lại** mà không gây hại.

Vì sao idempotent quan trọng đến vậy? Hãy xem tình huống: client gửi request, server xử lý xong, nhưng response bị mất trên đường về (mất mạng, timeout). Client **không thể biết** server đã xử lý hay chưa. Lựa chọn duy nhất an toàn là gửi lại, nhưng chỉ an toàn nếu request idempotent.

| Lần gửi | `PUT /users/42 {"name":"An"}` | `POST /orders {"item":"A"}` | `POST /orders` + `Idempotency-Key: k1` |
|---|---|---|---|
| Lần 1, response bị mất | user 42 tên "An" | 1 đơn hàng | 1 đơn hàng, server lưu key `k1` → đơn #1 |
| Lần 2 (retry) | vẫn tên "An" ✅ | **2 đơn hàng** ❌ | thấy `k1` đã có, trả lại kết quả đơn #1 ✅ |
| Lần 3 (retry) | vẫn tên "An" ✅ | **3 đơn hàng** ❌ | vẫn chỉ 1 đơn ✅ |

Cột cuối cho thấy cách làm `POST` an toàn khi retry: client sinh một **idempotency key** duy nhất (thường là UUID) cho mỗi thao tác và gửi kèm. Server lưu key cùng kết quả lần đầu; gặp lại key thì trả kết quả cũ thay vì xử lý lại. Nhiều cổng thanh toán dùng cơ chế này.

**Vì sao `DELETE` vẫn idempotent dù lần hai trả `404`?** Idempotent nói về *trạng thái server*, không nói về *response*. Sau 1 lần hay 10 lần, tài nguyên đều đã bị xóa.

**Vì sao `PATCH` thường không idempotent?** Vì PATCH mô tả một *thay đổi*, mà thay đổi có thể là tương đối: `{"op": "increment", "field": "count"}` gọi hai lần sẽ tăng hai lần. PATCH kiểu "đặt `name` = An" thì lại idempotent. Chuẩn không đảm bảo, nên client không được tự giả định.

Lưu ý: safe và idempotent là **lời hứa** của chuẩn. Server của bạn phải **tự giữ lời hứa** đó; framework không ngăn bạn viết `GET` có xóa dữ liệu.
:::
:::en
## 6. HTTP methods: what safe and idempotent are really for

The method says **what** the client wants to do with the resource at that path. Two properties to know cold:

- **Safe:** the client asks for no change on the server (read-only). Consequence: browsers may prefetch and crawlers may follow `GET` links without fear of destroying data. If you build `GET /users/42/delete`, a crawler or a prefetch feature can delete the user by accident.
- **Idempotent:** calling it once or 10 times leaves the server in the **same final state**. Consequence: on a network error, clients, proxies and libraries can **retry automatically** without harm.

Why does idempotency matter so much? Picture this: the client sends a request, the server finishes processing, but the response is lost on the way back (network drop, timeout). The client **cannot know** whether the server processed it. The only safe option is to resend, and that's only safe if the request is idempotent.

| Attempt | `PUT /users/42 {"name":"An"}` | `POST /orders {"item":"A"}` | `POST /orders` + `Idempotency-Key: k1` |
|---|---|---|---|
| 1st, response lost | user 42 named "An" | 1 order | 1 order, server stores key `k1` → order #1 |
| 2nd (retry) | still "An" ✅ | **2 orders** ❌ | sees `k1`, returns order #1's result ✅ |
| 3rd (retry) | still "An" ✅ | **3 orders** ❌ | still 1 order ✅ |

The last column shows how to make `POST` retry-safe: the client generates a unique **idempotency key** (usually a UUID) per operation and sends it along. The server stores the key with the first result; when the key shows up again it returns the stored result instead of reprocessing. Many payment gateways use this mechanism.

**Why is `DELETE` still idempotent if the second call returns `404`?** Idempotency is about *server state*, not the *response*. After 1 call or 10, the resource is gone.

**Why is `PATCH` usually not idempotent?** Because PATCH describes a *change*, and changes can be relative: `{"op": "increment", "field": "count"}` sent twice increments twice. A PATCH like "set `name` to An" happens to be idempotent. The spec doesn't guarantee it, so clients must not assume it.

Note: safe and idempotent are **promises** in the spec. Your server must **keep** them; no framework stops you from writing a `GET` that deletes data.
:::

| Method | Mục đích / Purpose | Safe | Idempotent | Body |
|---|---|---|---|---|
| `GET` | Đọc tài nguyên / Read a resource | ✅ | ✅ | Không / No |
| `POST` | Tạo mới, hoặc hành động bất kỳ / Create, or any action | ❌ | ❌ | Có / Yes |
| `PUT` | Thay thế toàn bộ tài nguyên / Replace the whole resource | ❌ | ✅ | Có / Yes |
| `PATCH` | Sửa một phần / Partial update | ❌ | ❌ (thường / usually) | Có / Yes |
| `DELETE` | Xóa / Delete | ❌ | ✅ | Thường không / Usually no |
| `HEAD` | Như GET nhưng chỉ lấy header / GET without the body | ✅ | ✅ | Không / No |
| `OPTIONS` | Hỏi server hỗ trợ gì (CORS preflight) / Ask what's supported (CORS preflight) | ✅ | ✅ | Không / No |

:::vi
## 7. Status code: ai đọc nó và đọc để làm gì

Status code là con số 3 chữ số đặt ở dòng đầu response. Chữ số đầu cho biết **nhóm**, và nhóm quyết định hành vi tự động của các phần mềm trung gian:

- **2xx (thành công):** cache có thể lưu response `200` của `GET`; client coi là xong.
- **3xx (chuyển hướng):** trình duyệt và nhiều HTTP client **tự động** đi theo header `Location`. `304 Not Modified` bảo client dùng bản cache sẵn có.
- **4xx (lỗi phía client):** request có vấn đề; gửi lại y nguyên thì vẫn lỗi. Thư viện retry thường **không** retry 4xx (trừ `429`, có thể kèm header `Retry-After` báo bao lâu nữa thử lại).
- **5xx (lỗi phía server):** không phải lỗi của client; thử lại sau có thể thành công. Thư viện retry và load balancer dựa vào nhóm này. Monitoring cũng thường cảnh báo dựa trên tỉ lệ 5xx.

Đó là lý do trả `200 OK` kèm `{"success": false}` là sai: cache có thể lưu lỗi, monitoring báo mọi thứ ổn, thư viện retry không biết cần thử lại. Status code để **máy** đọc, body để **người** (và code client) hiểu chi tiết.

Cách chọn status code cho một lỗi có thể đi theo thứ tự câu hỏi trong sơ đồ dưới đây. Thứ tự này phản ánh cách server kiểm tra: xác thực trước, phân quyền sau, rồi mới đến dữ liệu và nghiệp vụ.

Một vài chi tiết hay bị hỏi:
- **`401` và `403`:** `401 Unauthorized` thực chất nghĩa là *chưa xác thực* (thiếu, sai, hết hạn token), đăng nhập lại có thể giải quyết; chuẩn yêu cầu response 401 kèm header `WWW-Authenticate`. `403 Forbidden` là *đã biết bạn là ai nhưng không có quyền*. Một số API cố ý trả `404` thay vì `403` để không tiết lộ tài nguyên có tồn tại.
- **`301`/`302` và `307`/`308`:** khi gặp 301/302 với request `POST`, trình duyệt có thể đổi thành `GET` (hành vi lịch sử). `307` (tạm thời) và `308` (vĩnh viễn) đảm bảo **giữ nguyên method và body**.
- **`400` và `422`:** `400` khi request sai cú pháp (JSON hỏng); `422 Unprocessable Content` khi cú pháp đúng nhưng dữ liệu không hợp lệ về nghiệp vụ. Nhiều team dùng `400` cho cả hai; quan trọng là thống nhất.
- **`502`/`503`/`504`** thường do proxy hoặc load balancer sinh ra, không phải code của bạn: `502` là upstream trả về thứ không hợp lệ (hoặc app sập), `504` là upstream trả lời quá chậm, `503` là tạm thời không phục vụ được.
:::
:::en
## 7. Status codes: who reads them and why

The status code is the 3-digit number on the response's first line. The first digit gives the **class**, and the class drives automatic behavior in intermediaries:

- **2xx (success):** caches may store a `200` response to `GET`; clients treat it as done.
- **3xx (redirection):** browsers and many HTTP clients **automatically** follow the `Location` header. `304 Not Modified` tells the client to use its cached copy.
- **4xx (client error):** the request is at fault; resending it unchanged fails again. Retry libraries usually **don't** retry 4xx (except `429`, which may carry a `Retry-After` header saying when to try again).
- **5xx (server error):** not the client's fault; retrying later may succeed. Retry libraries and load balancers rely on this class, and monitoring typically alerts on the 5xx rate.

That's why returning `200 OK` with `{"success": false}` is wrong: caches may store the error, monitoring says all is well, and retry libraries don't know to retry. The status code is for **machines**; the body is for **humans** (and client code) to understand the details.

Choosing a status code for an error can follow the order of questions in the diagram below. The order mirrors how a server checks: authentication first, then authorization, then the data and business rules.

A few details that interviewers like:
- **`401` vs `403`:** `401 Unauthorized` really means *not authenticated* (missing, invalid or expired token); logging in again may fix it, and the spec requires a 401 response to include a `WWW-Authenticate` header. `403 Forbidden` means *we know who you are, but you're not allowed*. Some APIs deliberately return `404` instead of `403` to avoid revealing that a resource exists.
- **`301`/`302` vs `307`/`308`:** on a 301/302 for a `POST`, browsers may switch to `GET` (historical behavior). `307` (temporary) and `308` (permanent) guarantee the **method and body are kept**.
- **`400` vs `422`:** `400` for syntactically broken requests (malformed JSON); `422 Unprocessable Content` for well-formed but semantically invalid data. Many teams use `400` for both; consistency is what matters.
- **`502`/`503`/`504`** are usually produced by a proxy or load balancer, not your code: `502` means the upstream returned something invalid (or the app crashed), `504` means the upstream answered too slowly, `503` means temporarily unable to serve.
:::

```mermaid
flowchart TD
    A["Request arrives"] --> B{"Valid syntax, parseable body?"}
    B -- "No" --> R400["400 Bad Request"]
    B -- "Yes" --> C{"Credentials present and valid?"}
    C -- "No" --> R401["401 Unauthorized"]
    C -- "Yes" --> D{"Allowed to do this?"}
    D -- "No" --> R403["403 Forbidden"]
    D -- "Yes" --> E{"Resource exists?"}
    E -- "No" --> R404["404 Not Found"]
    E -- "Yes" --> F{"Business rules pass?"}
    F -- "Conflict with current state" --> R409["409 Conflict"]
    F -- "Invalid values" --> R422["422 Unprocessable Content"]
    F -- "Yes" --> OK["200 / 201 / 204"]
```

| Code | Khi nào dùng / When to use |
|---|---|
| `200 OK` | Thành công, có body / Success with a body |
| `201 Created` | Tạo mới thành công, nên kèm header `Location` / Resource created, ideally with a `Location` header |
| `204 No Content` | Thành công, không có body (thường cho DELETE) / Success without a body (often DELETE) |
| `301` / `308` | Chuyển hướng vĩnh viễn (308 giữ method) / Permanent redirect (308 keeps the method) |
| `302` / `307` | Chuyển hướng tạm thời (307 giữ method) / Temporary redirect (307 keeps the method) |
| `304 Not Modified` | Client dùng bản cache được / Client can use its cached copy |
| `400 Bad Request` | Request sai định dạng / Malformed request |
| `401 Unauthorized` | **Chưa xác thực**: thiếu hoặc sai token / **Not authenticated**: missing or invalid token |
| `403 Forbidden` | **Đã xác thực nhưng không có quyền** / **Authenticated but not allowed** |
| `404 Not Found` | Không tìm thấy tài nguyên / Resource not found |
| `405 Method Not Allowed` | Path đúng nhưng method không hỗ trợ / Path exists but the method isn't supported |
| `409 Conflict` | Xung đột trạng thái, ví dụ email đã tồn tại / State conflict, e.g. email already taken |
| `422 Unprocessable Content` | Đúng cú pháp nhưng sai nghiệp vụ / Well-formed but semantically invalid |
| `429 Too Many Requests` | Vượt rate limit / Rate limit exceeded |
| `500 Internal Server Error` | Lỗi không lường trước ở server / Unexpected server error |
| `502 Bad Gateway` | Proxy nhận response lỗi từ server phía sau / Proxy got a bad response upstream |
| `503 Service Unavailable` | Server quá tải hoặc đang bảo trì / Overloaded or under maintenance |
| `504 Gateway Timeout` | Proxy chờ server phía sau quá lâu / Proxy timed out waiting upstream |

:::vi
## 8. Header: metadata điều khiển hành vi

Header là nơi chứa **metadata**: thông tin về request/response, không phải dữ liệu chính. Ba nhóm cơ chế quan trọng nhất:

**Content negotiation (thương lượng định dạng).** Client gửi `Accept: application/json` để nói "tôi muốn JSON". Khi gửi body, client đặt `Content-Type: application/json` để nói "body này là JSON". Server đọc `Content-Type` để biết dùng parser nào: thiếu hoặc sai header này là lý do phổ biến khiến server không đọc được body. Response cũng có `Content-Type` để client biết cách đọc.

**Xác thực.** `Authorization: Bearer <token>` gửi token theo mỗi request (vì HTTP stateless). Cookie là cơ chế khác: server gửi `Set-Cookie: sid=abc; HttpOnly; Secure`, trình duyệt lưu lại và **tự động** gửi `Cookie: sid=abc` ở các request sau tới cùng domain. Chi tiết so sánh có ở bài [Authentication và session vs token](#/backend/fresher/auth-basics).

**Cache có điều kiện với ETag.** Đây là ví dụ đẹp về cách header phối hợp với status code:

1. Lần đầu client gọi `GET /users/42`. Server trả `200`, body đầy đủ, kèm `ETag: "v7"` (một mã đại diện cho phiên bản hiện tại, ví dụ hash nội dung) và `Cache-Control: no-cache` (được lưu, nhưng phải hỏi lại server trước khi dùng).
2. Client lưu response cùng ETag.
3. Lần sau client gửi `GET /users/42` kèm `If-None-Match: "v7"`, nghĩa là "nếu phiên bản vẫn là v7 thì đừng gửi lại body".
4. Server so sánh: nếu dữ liệu không đổi, trả `304 Not Modified` **không có body**. Client dùng bản đã lưu. Nếu dữ liệu đã đổi, trả `200` với body mới và ETag mới.

Kết quả: vẫn đảm bảo dữ liệu mới nhất, nhưng tiết kiệm băng thông khi không có gì thay đổi. Một số giá trị `Cache-Control` hay gặp: `max-age=3600` (dùng bản cache trong 3600 giây không cần hỏi lại), `no-cache` (được lưu nhưng phải xác nhận lại), `no-store` (không được lưu, dùng cho dữ liệu nhạy cảm), `private` (chỉ trình duyệt được lưu, CDN thì không).
:::
:::en
## 8. Headers: metadata that controls behavior

Headers carry **metadata**: information about the request/response rather than the main data. The three most important mechanisms:

**Content negotiation.** The client sends `Accept: application/json` to say "I want JSON". When sending a body, it sets `Content-Type: application/json` to say "this body is JSON". The server reads `Content-Type` to choose a parser: a missing or wrong header is a common reason the server can't read the body. The response has its own `Content-Type` so the client knows how to read it.

**Authentication.** `Authorization: Bearer <token>` sends a token with every request (because HTTP is stateless). Cookies are a different mechanism: the server sends `Set-Cookie: sid=abc; HttpOnly; Secure`, the browser stores it and **automatically** sends `Cookie: sid=abc` on later requests to the same domain. The comparison is covered in [Authentication and sessions vs tokens](#/backend/fresher/auth-basics).

**Conditional caching with ETag.** A neat example of headers working with status codes:

1. The client first calls `GET /users/42`. The server returns `200` with the full body, plus `ETag: "v7"` (a tag for the current version, e.g. a content hash) and `Cache-Control: no-cache` (may be stored, but must be revalidated with the server before use).
2. The client stores the response with its ETag.
3. Next time the client sends `GET /users/42` with `If-None-Match: "v7"`, meaning "if it's still version v7, don't send the body again".
4. The server compares: if unchanged, it returns `304 Not Modified` **with no body** and the client uses its stored copy. If changed, it returns `200` with the new body and a new ETag.

Result: data is always fresh, but bandwidth is saved when nothing changed. Common `Cache-Control` values: `max-age=3600` (use the cached copy for 3600 seconds without asking), `no-cache` (may store, must revalidate), `no-store` (must not store, for sensitive data), `private` (only the browser may store it, not a CDN).
:::

```mermaid
sequenceDiagram
    participant C as Client cache
    participant S as Server
    C->>S: GET /users/42
    S-->>C: 200 OK, ETag v7, full body
    Note over C: store body with ETag v7
    C->>S: GET /users/42, If-None-Match v7
    Note over S: current version still v7
    S-->>C: 304 Not Modified, no body
    Note over C: reuse stored body
    C->>S: GET /users/42, If-None-Match v7
    Note over S: user was updated, now v8
    S-->>C: 200 OK, ETag v8, new body
```

| Header | Ý nghĩa / Meaning |
|---|---|
| `Host` | Tên miền đích, bắt buộc ở HTTP/1.1 / Target domain, mandatory in HTTP/1.1 |
| `Content-Type` | Định dạng body: `application/json`, `multipart/form-data`… / Body format |
| `Content-Length` | Độ dài body tính bằng byte / Body length in bytes |
| `Accept` | Client muốn nhận định dạng nào / Formats the client accepts |
| `Authorization` | Thông tin xác thực, thường là `Bearer <token>` / Credentials, usually `Bearer <token>` |
| `Cookie` / `Set-Cookie` | Gửi cookie lên / server đặt cookie mới / Send cookies / server sets a cookie |
| `Cache-Control` | Quy tắc cache: `no-store`, `max-age=3600`… / Caching rules |
| `ETag` / `If-None-Match` | Phiên bản tài nguyên, dùng để trả `304` / Resource version, enables `304` |
| `Location` | URL của tài nguyên mới tạo hoặc đích chuyển hướng / New resource URL or redirect target |
| `Retry-After` | Bao lâu nữa nên thử lại (với 429, 503) / When to retry (with 429, 503) |
| `Access-Control-Allow-Origin` | Cho phép origin nào gọi API (CORS) / Which origins may call the API (CORS) |

:::vi
## 9. Stateless nghĩa là gì trong thực tế

"Stateless" thường bị hiểu sai thành "server không lưu gì cả". Thực ra nó nghĩa là **giao thức** không có khái niệm phiên: request thứ hai trên cùng kết nối không tự động "nhớ" request thứ nhất. Server vẫn có database, vẫn có thể lưu session; chỉ là client phải **gửi kèm định danh** (cookie session id, hoặc token) trong mỗi request để server tra lại.

Vì sao thiết kế như vậy? Hãy so sánh hai cách khi có 3 server sau load balancer:

| Cách | Request 1 vào server A | Request 2 vào server B | Kết quả |
|---|---|---|---|
| Server nhớ trạng thái trong RAM theo kết nối | A nhớ "đây là An" | B không biết gì | ❌ lỗi, trừ khi ép mọi request của An vào A (sticky session) |
| Mỗi request mang token, session lưu ở nơi dùng chung (Redis/DB) hoặc token tự chứa thông tin | A đọc token → An | B đọc token → An | ✅ server nào cũng xử lý được |

Đây chính là lý do HTTP scale ngang dễ: thêm server là xong, không cần đồng bộ trạng thái giữa chúng.
:::
:::en
## 9. What stateless means in practice

"Stateless" is often misread as "the server stores nothing". It actually means the **protocol** has no notion of a session: a second request on the same connection doesn't automatically "remember" the first. The server still has a database and may still keep sessions; the client just has to **send an identifier** (a session id cookie or a token) with every request so the server can look things up.

Why this design? Compare two approaches with 3 servers behind a load balancer:

| Approach | Request 1 hits server A | Request 2 hits server B | Result |
|---|---|---|---|
| Server keeps state in RAM per connection | A remembers "this is An" | B knows nothing | ❌ broken, unless every An request is pinned to A (sticky sessions) |
| Every request carries a token; sessions live in shared storage (Redis/DB) or the token is self-contained | A reads token → An | B reads token → An | ✅ any server can handle it |

That's why HTTP scales horizontally so easily: add servers and you're done, no state to sync between them.
:::

:::vi
## 10. HTTP/1.1, HTTP/2, HTTP/3: cùng ngữ nghĩa, khác cách vận chuyển

Điều quan trọng nhất: **method, status code, header có ý nghĩa giống hệt nhau ở cả ba phiên bản**. Code Express của bạn không cần đổi. Cái thay đổi là cách các byte được đóng gói và gửi đi.

**HTTP/1.1.** Dạng văn bản. Trên một kết nối, tại một thời điểm chỉ có **một** request đang chờ response; request sau phải đợi request trước xong. Một response chậm chặn mọi thứ phía sau: hiện tượng **head-of-line blocking** ở tầng HTTP. Để tải song song, trình duyệt mở nhiều kết nối tới cùng một host (thường khoảng 6), mỗi kết nối lại tốn handshake.

**HTTP/2.** Dạng **nhị phân**, chia message thành các **frame** nhỏ. Mỗi request/response là một **stream** có id riêng, và frame của nhiều stream được **xen kẽ (multiplex)** trên **một** kết nối TCP. Header được nén (HPACK), vì các request liên tiếp thường lặp lại header giống nhau. Nhưng vẫn còn một vấn đề: TCP đảm bảo đúng thứ tự cho cả kết nối, nên khi **một gói tin bị mất**, TCP giữ lại mọi dữ liệu phía sau để chờ gửi lại, kể cả của các stream không liên quan. Head-of-line blocking chuyển xuống tầng TCP.

**HTTP/3.** Chạy trên **QUIC**, một giao thức trên UDP. QUIC tự lo việc tin cậy và thứ tự **cho từng stream riêng**, nên mất gói ở stream này không chặn stream khác. QUIC tích hợp TLS 1.3 vào handshake của nó, nên thiết lập kết nối mới nhanh hơn so với TCP rồi mới tới TLS.

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| Định dạng | văn bản | nhị phân (frame) | nhị phân (frame) |
| Vận chuyển | TCP | TCP | QUIC trên UDP |
| Nhiều request song song trên 1 kết nối | không (mở nhiều kết nối) | có (multiplex stream) | có |
| Head-of-line blocking | tầng HTTP | tầng TCP khi mất gói | không giữa các stream |
| Nén header | không | HPACK | QPACK |

Với backend developer ở cấp fresher, thường proxy phía trước (Nginx, CDN, load balancer) nói HTTP/2 hoặc HTTP/3 với trình duyệt, rồi nói HTTP/1.1 với app của bạn bên trong mạng nội bộ.
:::
:::en
## 10. HTTP/1.1, HTTP/2, HTTP/3: same semantics, different transport

The most important point: **methods, status codes and headers mean exactly the same in all three versions**. Your Express code doesn't change. What changes is how the bytes are framed and sent.

**HTTP/1.1.** Text-based. On one connection, only **one** request awaits a response at a time; the next request waits for the previous one to finish. One slow response blocks everything behind it: **head-of-line blocking** at the HTTP layer. To load in parallel, browsers open several connections to the same host (typically around 6), each paying for its own handshake.

**HTTP/2.** **Binary**, splitting messages into small **frames**. Each request/response is a **stream** with its own id, and frames from many streams are **interleaved (multiplexed)** on **one** TCP connection. Headers are compressed (HPACK), since consecutive requests tend to repeat the same headers. One problem remains: TCP guarantees order for the whole connection, so when **one packet is lost**, TCP holds back all data behind it until the resend arrives, including data for unrelated streams. Head-of-line blocking moves down to the TCP layer.

**HTTP/3.** Runs on **QUIC**, a protocol on top of UDP. QUIC handles reliability and ordering **per stream**, so a lost packet on one stream doesn't block the others. QUIC builds TLS 1.3 into its own handshake, so setting up a new connection is faster than TCP followed by TLS.

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
|---|---|---|---|
| Format | text | binary (frames) | binary (frames) |
| Transport | TCP | TCP | QUIC over UDP |
| Parallel requests on 1 connection | no (open several connections) | yes (multiplexed streams) | yes |
| Head-of-line blocking | HTTP layer | TCP layer on packet loss | not across streams |
| Header compression | none | HPACK | QPACK |

For a fresher backend developer, the usual setup is a front proxy (Nginx, CDN, load balancer) speaking HTTP/2 or HTTP/3 to browsers, and HTTP/1.1 to your app inside the private network.
:::

:::vi
## 11. Ví dụ: một endpoint đúng chuẩn

Endpoint Express dưới đây trả status code phù hợp cho từng trường hợp, theo đúng thứ tự kiểm tra ở mục 7: dữ liệu đầu vào, xung đột nghiệp vụ, rồi mới tạo. Lưu ý kiểm tra "email đã tồn tại" bằng một query riêng có thể bị race condition khi hai request đến cùng lúc; cách chắc chắn là đặt **unique constraint** trong database và bắt lỗi vi phạm.
:::
:::en
## 11. Example: a well-behaved endpoint

The Express endpoint below returns the right status code for each case, in the checking order from section 7: input data, business conflicts, then creation. Note that checking "email already exists" with a separate query can race when two requests arrive together; the robust approach is a **unique constraint** in the database and catching the violation.
:::

```js
app.use(express.json()) // parses JSON bodies when Content-Type is application/json

app.post('/api/users', async (req, res) => {
  const { name, email } = req.body ?? {}

  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' })
  }

  try {
    const user = await db.users.create({ name, email })
    return res.status(201).location(`/api/users/${user.id}`).json(user)
  } catch (err) {
    if (err.code === 'UNIQUE_VIOLATION') { // driver-specific code, e.g. '23505' in PostgreSQL
      return res.status(409).json({ error: 'email already registered' })
    }
    logger.error(err)
    return res.status(500).json({ error: 'internal error' }) // never leak stack traces
  }
})

app.delete('/api/users/:id', async (req, res) => {
  await db.users.deleteById(req.params.id) // idempotent: deleting twice leaves the same state
  return res.status(204).end()
})
```

```bash
# See the raw exchange, including headers, with curl -v
curl -v -X POST https://api.example.com/api/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"An","email":"an@mail.com"}'
```

:::vi
## 12. Lỗi hay gặp

- **Trả `200` cho mọi thứ**, để lỗi trong body. Phá vỡ cache, monitoring, retry.
- **Dùng `GET` cho thao tác thay đổi dữ liệu.** Prefetch, crawler hoặc người dùng bấm lại có thể kích hoạt thao tác ngoài ý muốn.
- **Retry `POST` không có idempotency key.** Mạng chập chờn sinh đơn hàng, thanh toán trùng.
- **Nhầm `401` và `403`.** Client sẽ xử lý sai: chuyển về trang đăng nhập khi đáng lẽ phải báo "không có quyền".
- **Quên `Content-Type: application/json`** khi gửi JSON, khiến server không parse được body.
- **Đặt dữ liệu nhạy cảm trong URL** (token, mật khẩu trong query string). URL bị ghi vào log server, log proxy, lịch sử trình duyệt.
- **Tạo kết nối mới cho mỗi request** từ service này sang service khác, tốn handshake mỗi lần. Dùng một HTTP client có connection pool.
- **Trả stack trace trong response `500`.** Lộ cấu trúc code cho kẻ tấn công; hãy log ở server, trả thông báo chung cho client.
:::
:::en
## 12. Common mistakes

- **Returning `200` for everything**, with the error in the body. Breaks caching, monitoring and retries.
- **Using `GET` for state-changing operations.** Prefetching, crawlers or a user reloading can trigger them unintentionally.
- **Retrying `POST` without an idempotency key.** A flaky network creates duplicate orders or payments.
- **Mixing up `401` and `403`.** The client then reacts wrongly: redirecting to login when it should say "not allowed".
- **Forgetting `Content-Type: application/json`** when sending JSON, so the server can't parse the body.
- **Putting sensitive data in the URL** (tokens, passwords in the query string). URLs end up in server logs, proxy logs and browser history.
- **Opening a new connection per request** between services, paying for a handshake every time. Use one HTTP client with a connection pool.
- **Returning stack traces in `500` responses.** It exposes code structure to attackers; log on the server and return a generic message.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. 401 và 403 khác nhau thế nào? / 401 vs 403?</summary>

:::vi
`401` nghĩa là server **không biết bạn là ai**: thiếu token, token sai hoặc hết hạn. Đăng nhập lại (hoặc refresh token) có thể giải quyết, và chuẩn yêu cầu response 401 kèm header `WWW-Authenticate`. `403` nghĩa là server **biết bạn là ai nhưng bạn không có quyền**; đăng nhập lại không giúp gì. Tên `Unauthorized` của 401 dễ gây nhầm, thực chất nó nghĩa là "unauthenticated". Trong code, kiểm tra xác thực luôn đi trước kiểm tra quyền, nên một request thiếu token phải nhận 401 chứ không phải 403.
:::
:::en
`401` means the server **doesn't know who you are**: missing, invalid or expired token. Logging in again (or refreshing the token) may fix it, and the spec requires a 401 response to include a `WWW-Authenticate` header. `403` means the server **knows who you are but you're not allowed**; logging in again won't help. The name `Unauthorized` is misleading; it really means "unauthenticated". In code, authentication is checked before authorization, so a request without a token gets 401, not 403.
:::

</details>

<details>
<summary>Q2. PUT và PATCH khác nhau thế nào? / PUT vs PATCH?</summary>

:::vi
`PUT` gửi **toàn bộ** biểu diễn mới của tài nguyên để thay thế; trường nào thiếu coi như bị xóa hoặc về mặc định. Gửi cùng một PUT nhiều lần cho cùng kết quả, nên nó idempotent và có thể retry an toàn. `PATCH` chỉ gửi **những trường cần sửa**. PATCH không được chuẩn đảm bảo idempotent, vì thay đổi có thể là tương đối, ví dụ "tăng `count` thêm 1". Trong thực tế, PATCH tiện cho form sửa một vài trường; PUT phù hợp khi client luôn có toàn bộ tài nguyên.
:::
:::en
`PUT` sends the **entire** new representation to replace the resource; missing fields are cleared or reset. Sending the same PUT repeatedly gives the same result, so it's idempotent and safe to retry. `PATCH` sends **only the fields to change**. The spec doesn't guarantee PATCH is idempotent, because a change can be relative, e.g. "increment `count` by 1". In practice PATCH suits forms that edit a few fields; PUT fits when the client always holds the whole resource.
:::

</details>

<details>
<summary>Q3. GET và POST khác nhau thế nào? / GET vs POST?</summary>

:::vi
`GET` dùng để đọc: safe, idempotent, có thể cache, có thể prefetch, tham số nằm trong URL (sẽ bị lưu vào lịch sử trình duyệt và log, nên không được chứa dữ liệu nhạy cảm). `POST` dùng để tạo hoặc thực hiện hành động: không safe, không idempotent, dữ liệu nằm trong body, mặc định không được cache, và trình duyệt sẽ hỏi lại trước khi gửi lại form. Lưu ý: dữ liệu trong body POST không hề "bảo mật hơn" nếu không có HTTPS; cả hai đều là văn bản thường trên đường truyền nếu không mã hóa.
:::
:::en
`GET` is for reading: safe, idempotent, cacheable, prefetchable, with parameters in the URL (which end up in browser history and logs, so never put sensitive data there). `POST` is for creating or performing actions: not safe, not idempotent, data in the body, not cached by default, and browsers ask before resubmitting a form. Note: a POST body isn't "more secure" without HTTPS; both travel as plain text if unencrypted.
:::

</details>

<details>
<summary>Q4. Điều gì xảy ra khi gõ một URL vào trình duyệt? / What happens when you type a URL into the browser?</summary>

:::vi
(1) Trình duyệt phân tích URL: scheme, host, path. (2) Phân giải DNS để lấy IP, thường trúng cache. (3) Mở kết nối TCP bằng bắt tay 3 bước, tốn 1 RTT. (4) Nếu là HTTPS, bắt tay TLS: server gửi certificate, trình duyệt kiểm tra CA, hạn và tên miền, hai bên thống nhất khóa phiên (TLS 1.3 tốn 1 RTT). (5) Gửi HTTP request `GET /`. (6) Server (thường qua reverse proxy) xử lý và trả response. (7) Trình duyệt parse HTML, phát hiện CSS/JS/ảnh và tải tiếp (tái sử dụng kết nối), dựng DOM và CSSOM, layout rồi paint. Có thể nhấn mạnh rằng các bước 2 đến 4 chỉ tốn ở lần đầu nhờ cache DNS và keep-alive.
:::
:::en
(1) The browser parses the URL: scheme, host, path. (2) DNS resolution gets the IP, often from cache. (3) A TCP connection opens via the 3-way handshake, costing 1 RTT. (4) For HTTPS, the TLS handshake: the server sends its certificate, the browser checks the CA, validity and domain, and both agree on a session key (TLS 1.3 takes 1 RTT). (5) The HTTP request `GET /` is sent. (6) The server (often behind a reverse proxy) processes it and responds. (7) The browser parses the HTML, discovers CSS/JS/images and fetches them (reusing connections), builds the DOM and CSSOM, lays out and paints. Worth stressing that steps 2 to 4 are mostly paid only the first time, thanks to DNS caching and keep-alive.
:::

</details>

<details>
<summary>Q5. Client gọi API thanh toán bị timeout, có nên gọi lại không? / A payment API call timed out. Should the client retry?</summary>

:::vi
Timeout không cho biết server đã xử lý hay chưa: có thể request chưa tới, cũng có thể server đã trừ tiền nhưng response bị mất. Thanh toán thường là `POST`, không idempotent, nên retry mù quáng có thể trừ tiền hai lần. Cách đúng: client sinh một idempotency key cho mỗi lần thanh toán và gửi kèm ở mọi lần thử; server lưu key cùng kết quả, gặp lại key thì trả kết quả cũ. Kết hợp retry có giới hạn số lần và backoff (chờ tăng dần), chỉ retry khi lỗi mạng, timeout hoặc 5xx, không retry 4xx (trừ 429).
:::
:::en
A timeout doesn't tell you whether the server processed the request: it may never have arrived, or the server may have charged the card and the response got lost. Payments are usually `POST`, not idempotent, so blind retries can charge twice. The right approach: the client generates an idempotency key per payment and sends it on every attempt; the server stores the key with the result and returns the stored result on a repeat. Combine with a bounded number of retries and backoff (increasing waits), retrying only on network errors, timeouts or 5xx, never on 4xx (except 429).
:::

</details>

<details>
<summary>Q6. Server biết body của request dài bao nhiêu bằng cách nào? / How does the server know how long a request body is?</summary>

:::vi
TCP chỉ là dòng byte liên tục, nên HTTP/1.1 phải tự đánh dấu ranh giới. Header kết thúc bằng một dòng trống. Sau đó, hoặc header `Content-Length` cho biết chính xác số byte của body, hoặc `Transfer-Encoding: chunked` gửi body thành từng khúc có độ dài ở đầu, kết thúc bằng khúc dài 0. Không có cả hai thì request không có body. Nếu proxy và server diễn giải khác nhau hai header này, có thể dẫn tới lỗ hổng request smuggling. HTTP/2 và HTTP/3 dùng frame nhị phân có độ dài sẵn nên không gặp vấn đề này theo cách tương tự.
:::
:::en
TCP is just a continuous byte stream, so HTTP/1.1 must mark boundaries itself. Headers end with an empty line. After that, either `Content-Length` gives the exact byte count of the body, or `Transfer-Encoding: chunked` sends the body in length-prefixed chunks, ending with a zero-length chunk. With neither, the request has no body. If a proxy and a server interpret these two headers differently, it can lead to request smuggling. HTTP/2 and HTTP/3 use length-prefixed binary frames, so they don't have this problem in the same way.
:::

</details>

:::vi
## 14. Tóm tắt

- HTTP là giao thức request–response, stateless, có ngữ nghĩa chuẩn, chạy trên TCP + TLS (HTTP/3 chạy trên QUIC). Luôn dùng HTTPS.
- Một request mới tốn DNS, TCP handshake, TLS handshake trước khi gửi được byte HTTP đầu tiên; keep-alive và tái sử dụng kết nối giúp bỏ qua chi phí này.
- Message HTTP/1.1 = dòng đầu + header + dòng trống + body; độ dài body xác định bằng `Content-Length` hoặc chunked.
- **Safe** cho phép prefetch, **idempotent** cho phép retry; `POST` cần idempotency key để retry an toàn.
- Status code là hợp đồng với cache, proxy, retry và monitoring: 2xx thành công, 4xx lỗi client, 5xx lỗi server. Đừng trả 200 cho lỗi; phân biệt rõ 401 và 403.
- Header điều khiển hành vi: `Content-Type`, `Authorization`, cookie, `Cache-Control`, `ETag` với `304`.
- HTTP/2 và HTTP/3 giữ nguyên ngữ nghĩa, chỉ đổi cách vận chuyển để giảm head-of-line blocking và số RTT.
:::
:::en
## 14. Summary

- HTTP is a stateless request–response protocol with standard semantics, running over TCP + TLS (HTTP/3 runs over QUIC). Always use HTTPS.
- A fresh request pays for DNS, the TCP handshake and the TLS handshake before the first HTTP byte; keep-alive and connection reuse skip that cost.
- An HTTP/1.1 message = start line + headers + empty line + body; body length comes from `Content-Length` or chunking.
- **Safe** enables prefetching, **idempotent** enables retries; `POST` needs an idempotency key to be retried safely.
- Status codes are a contract with caches, proxies, retry logic and monitoring: 2xx success, 4xx client fault, 5xx server fault. Never return 200 for errors; know 401 vs 403.
- Headers control behavior: `Content-Type`, `Authorization`, cookies, `Cache-Control`, `ETag` with `304`.
- HTTP/2 and HTTP/3 keep the semantics and only change the transport, reducing head-of-line blocking and round trips.
:::
