---
title_vi: Mô hình client–server và vòng đời một request
title_en: The client–server model and a request’s lifecycle
summary_vi: Từ lúc người dùng bấm nút đến lúc dữ liệu hiện trên màn hình, request đi qua những đâu? Bài này đi chậm qua từng chặng, từ sự kiện trong trình duyệt, DNS, bắt tay TCP và TLS, CDN và reverse proxy, middleware và database, tới lúc response quay về và React vẽ lại, kèm cách khoanh vùng lỗi theo từng chặng.
summary_en: From the moment a user clicks a button to the moment data appears on screen, where does the request travel? This article walks slowly through every leg, from the browser event, DNS, the TCP and TLS handshakes, CDN and reverse proxy, middleware and database, to the response coming back and React re-rendering, plus how to pinpoint failures leg by leg.
tags: fullstack, client-server, http, fundamentals, interview
---

:::vi
## 1. Vấn đề: hai thế giới tách biệt

Một ứng dụng web có hai phần chạy ở **hai máy khác nhau**:

- **Client**: thường là trình duyệt chạy HTML/CSS/JavaScript trên máy người dùng (hoặc app mobile, CLI, một service khác).
- **Server**: chương trình chạy trên máy chủ, giữ dữ liệu, kiểm tra quyền, chạy logic nghiệp vụ.

Hai bên không chia sẻ bộ nhớ, không gọi hàm của nhau trực tiếp. Cách duy nhất để chúng nói chuyện là **gửi message qua mạng**, gần như luôn là HTTP. Một biến `cart` trong React chỉ tồn tại trong RAM của trình duyệt; server không hề biết nó có tồn tại trừ khi bạn gửi nó đi trong một request.

Rất nhiều bug của người mới đến từ việc quên ranh giới này: tưởng kiểm tra ở form là đủ, tưởng server "biết" người dùng đang đăng nhập, hoặc không biết request bị hỏng ở chặng nào nên sửa nhầm chỗ. Lập trình viên fullstack phải nhìn được **cả hành trình**: từ sự kiện click, qua mạng, vào server, xuống database, rồi quay ngược lại thành giao diện. Bài này đi qua hành trình đó từng chặng, đủ chi tiết để bạn biết mỗi chặng làm gì, tốn bao lâu, và hỏng thì trông như thế nào.
:::
:::en
## 1. The problem: two separate worlds

A web application has two parts running on **two different machines**:

- **Client**: usually a browser running HTML/CSS/JavaScript on the user's device (or a mobile app, a CLI, another service).
- **Server**: a program running on a host machine that owns the data, checks permissions and runs business logic.

The two sides share no memory and can't call each other's functions directly. The only way they communicate is by **sending messages over the network**, almost always HTTP. A `cart` variable in React lives only in the browser's RAM; the server has no idea it exists unless you send it in a request.

Many beginner bugs come from forgetting this boundary: assuming form validation is enough, assuming the server "knows" the user is logged in, or not knowing which leg a request broke on and fixing the wrong side. A fullstack developer has to see the **whole journey**: from the click event, across the network, into the server, down to the database, and back again as UI. This article walks that journey leg by leg, in enough detail that you know what each leg does, roughly how long it takes, and what it looks like when it breaks.
:::

:::vi
## 2. Khái niệm cốt lõi

**Mô hình client–server**: client **chủ động** gửi request, server **thụ động** lắng nghe trên một cổng (port) và trả response. Trong HTTP thông thường, server không tự "đẩy" dữ liệu xuống client; muốn đẩy thì cần WebSocket, SSE (xem bài [realtime](#/fullstack/middle/realtime)). Một request luôn đi kèm đúng một response.

**Stateless**: HTTP không nhớ request trước. Hai request liên tiếp từ cùng một người, với giao thức, là hai người lạ. Muốn server biết "bạn là ai" thì **mỗi request** phải mang theo bằng chứng: cookie chứa session ID, hoặc token trong header `Authorization`. Thiết kế này có lý do: server không phải giữ trạng thái cho từng kết nối, nên request tiếp theo có thể đi tới **bất kỳ** máy chủ nào sau load balancer mà vẫn được xử lý đúng. Chi tiết về method, header, status ở [HTTP cơ bản](#/backend/fresher/http-basics).

**Trust boundary (ranh giới tin cậy)**: mọi thứ chạy trên client đều có thể bị người dùng sửa: code JS, dữ liệu gửi lên, header, cookie. Mở DevTools, chuột phải vào request, chọn "Copy as cURL", sửa `price: 1` rồi gửi lại là xong. Vì vậy **server phải tự kiểm tra lại** mọi thứ quan trọng: validate, phân quyền, tính giá tiền. Secret như API key thanh toán **chỉ được nằm ở server**, vì mọi thứ trong bundle JS đều đọc được.

**Thin client và thick client**: trang render từ server (PHP, Rails truyền thống) thì client "mỏng", server trả về HTML hoàn chỉnh. SPA React thì phần lớn giao diện và state nằm ở client, server chủ yếu trả JSON qua API. Hành trình của request về cơ bản giống nhau, chỉ khác thứ nằm trong body response.
:::
:::en
## 2. Core concepts

**The client–server model**: the client **initiates** requests; the server **passively** listens on a port and responds. In plain HTTP the server doesn't "push" data to the client on its own; pushing needs WebSockets or SSE (see [realtime](#/fullstack/middle/realtime)). Every request gets exactly one response.

**Stateless**: HTTP doesn't remember previous requests. To the protocol, two consecutive requests from the same person are two strangers. For the server to know "who you are", **every request** must carry proof: a cookie holding a session ID, or a token in the `Authorization` header. There's a reason for this design: the server doesn't hold per-connection state, so the next request can go to **any** machine behind the load balancer and still be handled correctly. Methods, headers and status codes are covered in [HTTP basics](#/backend/fresher/http-basics).

**Trust boundary**: everything running on the client can be modified by the user: the JS code, the data sent, headers, cookies. Open DevTools, right-click a request, "Copy as cURL", change `price: 1` and resend. So **the server must re-check** everything that matters: validation, authorization, price calculation. Secrets such as a payment API key **must live only on the server**, because everything in the JS bundle is readable.

**Thin vs thick client**: server-rendered pages (traditional PHP, Rails) make the client "thin": the server returns finished HTML. A React SPA keeps most UI and state on the client, and the server mostly returns JSON through an API. The request's journey is basically the same; only the response body differs.
:::

:::vi
## 3. Bức tranh tổng thể: các chặng của một request

Ví dụ xuyên suốt bài: người dùng bấm "Thêm vào giỏ" trên một SPA React chạy ở `https://shop.com`, API nằm ở `https://api.shop.com`. Request đi qua các chặng sau, mỗi chặng do một "bên" khác nhau phụ trách:

1. **Trình duyệt**: chạy handler, tạo request, gắn cookie, kiểm tra CORS, chọn kết nối.
2. **DNS**: đổi tên miền thành địa chỉ IP.
3. **TCP + TLS**: mở đường truyền tin cậy và mã hóa tới IP đó.
4. **Hạ tầng phía trước**: CDN, load balancer, reverse proxy.
5. **App server**: middleware, route handler, logic nghiệp vụ.
6. **Database**: chạy query, trả dữ liệu.
7. **Đường về**: response đi ngược lại, trình duyệt parse, React cập nhật state và vẽ lại.

Sơ đồ dưới đây cho thấy các chặng này trên bản đồ. Đường nét đứt là những chặng chỉ xảy ra khi cần (DNS có cache, kết nối có thể dùng lại).
:::
:::en
## 3. The big picture: the legs of a request

Running example for the whole article: a user clicks "Add to cart" in a React SPA served from `https://shop.com`, whose API lives at `https://api.shop.com`. The request travels through these legs, each owned by a different party:

1. **The browser**: runs the handler, builds the request, attaches cookies, checks CORS, picks a connection.
2. **DNS**: turns the domain name into an IP address.
3. **TCP + TLS**: opens a reliable, encrypted channel to that IP.
4. **Front infrastructure**: CDN, load balancer, reverse proxy.
5. **App server**: middleware, route handler, business logic.
6. **Database**: runs the query, returns data.
7. **The way back**: the response travels back, the browser parses it, React updates state and re-renders.

The diagram below places these legs on a map. Dashed arrows are legs that only happen when needed (DNS is cached, connections can be reused).
:::

```mermaid
flowchart LR
    U["User click"] --> B["Browser: handler, fetch, cookies, CORS"]
    B -. "only if not cached" .-> D["DNS resolver"]
    B -- "TCP + TLS (or reused connection)" --> E["CDN / load balancer"]
    E --> P["Reverse proxy (Nginx)"]
    P --> A["App server: middleware, handler"]
    A --> DB[("Database")]
    DB --> A
    A -- "status, headers, JSON" --> P
    P --> E
    E --> B
    B --> R["React state update, re-render, paint"]
```

:::vi
## 4. Chặng 1: bên trong trình duyệt, trước khi một byte rời máy

Khi người dùng click, trình duyệt xếp một task "dispatch sự kiện click" vào hàng đợi; event loop chạy nó và gọi handler `onClick` của bạn (cơ chế này ở bài [event loop](#/frontend/junior/event-loop)). Từ đó:

1. **Handler cập nhật UI trước**: `setStatus('loading')`. React chưa vẽ ngay; nó gom thay đổi lại và vẽ sau khi handler chạy xong.
2. **Gọi `fetch(url, options)`**: `fetch` tạo một Promise đang chờ, giao request cho tầng network của trình duyệt (chạy ngoài luồng JS), rồi **return ngay**. Handler kết thúc, luồng JS rảnh. Trang không đơ dù request mất 2 giây.
3. **Tầng network dựng request**: gộp method, URL, header bạn đặt (`Content-Type`), và header trình duyệt tự thêm (`Origin`, `User-Agent`, `Accept-Language`...).
4. **Gắn cookie**: trình duyệt tìm cookie khớp với domain `api.shop.com` và path. Vì đây là request khác origin, cookie chỉ được gửi nếu bạn đặt `credentials: 'include'` và thuộc tính `SameSite` của cookie cho phép.
5. **Kiểm tra CORS**: `shop.com` gọi `api.shop.com` là khác origin. Với `POST` kèm `Content-Type: application/json`, trình duyệt phải gửi một request **preflight** `OPTIONS` trước để hỏi server có cho phép không. Toàn bộ thuật toán ở bài [CORS](#/fullstack/fresher/cors).
6. **Kiểm tra HTTP cache**: với `GET`, trình duyệt có thể trả kết quả từ cache mà không ra mạng. `POST` thì không được cache theo cách này.
7. **Chọn kết nối**: nếu đã có kết nối mở tới `api.shop.com` (do request trước để lại), dùng lại luôn và bỏ qua chặng 2, 3. Nếu chưa, phải đi DNS rồi bắt tay.

Điểm cần nhớ: đến bước 7, chưa có byte nào ra mạng, nhưng đã có ba chỗ có thể chặn request: lỗi JS trong handler, CORS, và cookie không được gửi.
:::
:::en
## 4. Leg 1: inside the browser, before a single byte leaves the machine

When the user clicks, the browser queues a "dispatch click event" task; the event loop runs it and calls your `onClick` handler (the mechanism is in the [event loop](#/frontend/junior/event-loop) article). From there:

1. **The handler updates the UI first**: `setStatus('loading')`. React doesn't paint immediately; it batches the change and renders after the handler finishes.
2. **It calls `fetch(url, options)`**: `fetch` creates a pending Promise, hands the request to the browser's network layer (running off the JS thread) and **returns immediately**. The handler ends and the JS thread is free. The page doesn't freeze even if the request takes 2 seconds.
3. **The network layer builds the request**: it combines the method, URL, the headers you set (`Content-Type`) and headers the browser adds itself (`Origin`, `User-Agent`, `Accept-Language`...).
4. **Cookies are attached**: the browser looks for cookies matching the `api.shop.com` domain and path. Because this is a cross-origin request, cookies are only sent if you set `credentials: 'include'` and the cookie's `SameSite` attribute allows it.
5. **CORS check**: `shop.com` calling `api.shop.com` is cross-origin. For a `POST` with `Content-Type: application/json`, the browser must first send an `OPTIONS` **preflight** asking whether the server allows it. The full algorithm is in the [CORS](#/fullstack/fresher/cors) article.
6. **HTTP cache check**: for a `GET`, the browser may answer from cache without touching the network. A `POST` isn't cached this way.
7. **Pick a connection**: if a connection to `api.shop.com` is already open (left over from an earlier request), reuse it and skip legs 2 and 3. If not, go through DNS and the handshakes.

Takeaway: by step 7 not a single byte has left the machine, yet three things could already have blocked the request: a JS error in the handler, CORS, and cookies not being sent.
:::

:::vi
## 5. Chặng 2: DNS, đổi tên thành địa chỉ

Máy tính không gửi gói tin tới "api.shop.com"; nó gửi tới một **địa chỉ IP** như `203.0.113.10`. DNS (Domain Name System) là danh bạ tra tên ra IP. Việc tra diễn ra theo tầng, cache ở mọi nơi:

1. **Cache của trình duyệt**: nếu vừa tra `api.shop.com` cách đây ít phút, dùng luôn.
2. **Cache của hệ điều hành** (và file `hosts`): nếu có, dùng luôn.
3. **Recursive resolver**: hệ điều hành hỏi resolver được cấu hình (của nhà mạng, hoặc dịch vụ công cộng). Resolver cũng có cache. Nếu chưa có, nó tự đi hỏi thay bạn:
4. Hỏi **root server**: "ai quản lý `.com`?". Root trả về danh sách server của `.com`.
5. Hỏi **TLD server của `.com`**: "ai quản lý `shop.com`?". Trả về **authoritative name server** của `shop.com` (nơi bạn cấu hình DNS, ví dụ nhà cung cấp tên miền hay Cloudflare).
6. Hỏi **authoritative server**: "IP của `api.shop.com` là gì?". Trả về bản ghi `A` (IPv4) hoặc `AAAA` (IPv6), kèm **TTL**, số giây được phép cache câu trả lời.
7. Resolver cache kết quả theo TTL, trả về cho hệ điều hành, hệ điều hành trả cho trình duyệt.

Vì có cache ở nhiều tầng, đa số request không phải đi hết 7 bước. Nhưng cũng chính vì cache mà khi bạn đổi bản ghi DNS, một số người dùng vẫn được trỏ tới IP cũ cho tới khi TTL hết hạn. Đây là lý do trước khi chuyển server, người ta thường hạ TTL xuống thấp trước vài giờ. Chi tiết về IP, gói tin và định tuyến ở [Internet hoạt động thế nào](#/cs-foundations/fresher/how-internet-works).

Lỗi ở chặng này hiện trong trình duyệt là `ERR_NAME_NOT_RESOLVED`: sai tên miền, quên cấu hình bản ghi, hoặc biến môi trường chứa URL API bị sai.
:::
:::en
## 5. Leg 2: DNS, turning a name into an address

Computers don't send packets to "api.shop.com"; they send them to an **IP address** like `203.0.113.10`. DNS (the Domain Name System) is the phone book that maps names to IPs. The lookup happens in layers, with caching everywhere:

1. **Browser cache**: if `api.shop.com` was looked up a few minutes ago, use it.
2. **OS cache** (and the `hosts` file): if present, use it.
3. **Recursive resolver**: the OS asks its configured resolver (your ISP's, or a public service). The resolver has its own cache. On a miss, it does the legwork for you:
4. Ask a **root server**: "who handles `.com`?". The root returns the `.com` servers.
5. Ask the **`.com` TLD server**: "who handles `shop.com`?". It returns the **authoritative name servers** for `shop.com` (wherever you configure DNS, e.g. your registrar or Cloudflare).
6. Ask the **authoritative server**: "what's the IP of `api.shop.com`?". It returns an `A` record (IPv4) or `AAAA` record (IPv6), plus a **TTL**: how many seconds the answer may be cached.
7. The resolver caches the result for the TTL and hands it to the OS, which hands it to the browser.

Thanks to caching at several layers, most requests never go through all 7 steps. But caching is also why, after you change a DNS record, some users keep hitting the old IP until the TTL expires. That's why people lower the TTL a few hours before moving servers. IPs, packets and routing are covered in [How the internet works](#/cs-foundations/fresher/how-internet-works).

A failure here shows in the browser as `ERR_NAME_NOT_RESOLVED`: a wrong domain, a missing record, or an environment variable holding the wrong API URL.
:::

:::vi
## 6. Chặng 3: bắt tay TCP và TLS

Có IP rồi, trình duyệt cần một kênh truyền **tin cậy** (không mất, không lộn thứ tự) và **mã hóa**. Hai lớp làm việc này:

**TCP three-way handshake** (bắt tay ba bước):
1. Client gửi `SYN`: "tôi muốn mở kết nối, số thứ tự bắt đầu của tôi là X".
2. Server trả `SYN-ACK`: "đồng ý, của tôi là Y, tôi đã nhận X".
3. Client gửi `ACK`: "đã nhận Y". Kết nối mở. Client có thể gửi dữ liệu ngay sau gói này.

Tốn **một vòng đi về (RTT, round-trip time)**. RTT là thời gian một gói đi tới server và câu trả lời quay về; vài ms trong cùng thành phố, có thể hơn 100ms nếu server ở châu lục khác.

**TLS handshake** (cho HTTPS), mô tả theo TLS 1.3:
1. Client gửi `ClientHello`: các bộ mã hóa hỗ trợ, tên miền muốn tới (SNI, để server biết trả certificate nào), và phần khóa của nó cho trao đổi khóa.
2. Server trả `ServerHello` kèm phần khóa của server, **certificate** và chữ ký chứng minh nó giữ private key của certificate đó.
3. Client kiểm tra certificate: có đúng tên miền `api.shop.com` không, còn hạn không, có được ký bởi một CA (Certificate Authority) mà trình duyệt tin không. Sai bất kỳ điều nào, trình duyệt chặn với lỗi certificate.
4. Hai bên đã cùng tính ra một khóa phiên (session key) mà kẻ nghe lén không tính được. Từ đây mọi dữ liệu HTTP được mã hóa bằng khóa này.

TLS 1.3 tốn thêm **một RTT**; TLS 1.2 cũ tốn hai. Sequence diagram dưới đây gộp cả hai lớp với request đầu tiên.
:::
:::en
## 6. Leg 3: the TCP and TLS handshakes

With an IP in hand, the browser needs a **reliable** channel (nothing lost, nothing out of order) that is also **encrypted**. Two layers handle this:

**The TCP three-way handshake**:
1. The client sends `SYN`: "I want to open a connection, my starting sequence number is X".
2. The server replies `SYN-ACK`: "agreed, mine is Y, I got your X".
3. The client sends `ACK`: "got Y". The connection is open. The client can send data right after this packet.

That costs **one round trip (RTT)**. RTT is the time for a packet to reach the server and the reply to come back: a few ms within a city, possibly over 100ms if the server is on another continent.

**The TLS handshake** (for HTTPS), described for TLS 1.3:
1. The client sends `ClientHello`: supported cipher suites, the domain it wants (SNI, so the server knows which certificate to present), and its share of the key exchange.
2. The server replies with `ServerHello` plus its key share, its **certificate**, and a signature proving it holds that certificate's private key.
3. The client checks the certificate: is it for `api.shop.com`, is it still valid, is it signed by a CA (Certificate Authority) the browser trusts? If any check fails, the browser blocks the request with a certificate error.
4. Both sides have now derived the same session key, which an eavesdropper can't compute. From here on all HTTP data is encrypted with it.

TLS 1.3 adds **one RTT**; the older TLS 1.2 added two. The sequence diagram below combines both layers with the first request.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as api.shop.com
    B->>S: TCP SYN
    S-->>B: TCP SYN-ACK
    B->>S: TCP ACK
    Note over B,S: 1 RTT, TCP connection open
    B->>S: TLS ClientHello with key share and SNI
    S-->>B: ServerHello, certificate, Finished
    Note over B: verify certificate chain and hostname
    B->>S: TLS Finished, then encrypted HTTP request
    Note over B,S: TLS 1.3 adds 1 RTT
    S-->>B: encrypted HTTP response
    Note over B,S: connection kept alive for later requests
```

:::vi
**Vì sao phải giữ kết nối (keep-alive)?** Hãy đếm RTT cho request đầu tiên tới một server cách xa, giả sử RTT là 80ms (con số minh họa):

| Giai đoạn | Số RTT | Thời gian (RTT = 80ms) | Có lặp lại ở request sau không? |
|---|---|---|---|
| DNS (cache miss) | khoảng 1 hoặc hơn | 80ms trở lên | Không, đã cache |
| TCP handshake | 1 | 80ms | Không, nếu dùng lại kết nối |
| TLS 1.3 handshake | 1 | 80ms | Không, nếu dùng lại kết nối |
| Preflight CORS `OPTIONS` | 1 | 80ms | Không, nếu preflight được cache |
| Request thật + chờ server | 1 + thời gian xử lý | 80ms + xử lý | Có |

Request đầu tiên có thể tốn khoảng 400ms **trước khi tính thời gian server xử lý**; request thứ hai trên cùng kết nối chỉ còn khoảng 80ms cộng thời gian xử lý. Vì vậy trình duyệt giữ kết nối mở để dùng lại. Với HTTP/1.1, mỗi kết nối chỉ chở một request tại một thời điểm, nên trình duyệt mở vài kết nối song song tới cùng một host. HTTP/2 cho phép nhiều request chạy xen kẽ (multiplexing) trên **một** kết nối. Chi tiết ở [Mạng chuyên sâu](#/cs-foundations/middle/networking-deep).

Bài học thực tế: giảm số vòng đi về quan trọng hơn giảm kích thước response nhỏ. Một màn hình gọi 5 API **tuần tự** trên mạng di động có RTT cao sẽ chậm thấy rõ; gọi song song bằng `Promise.all` hoặc gộp thành một endpoint sẽ nhanh hơn nhiều.
:::
:::en
**Why keep connections alive?** Count RTTs for the first request to a distant server, assuming an RTT of 80ms (an illustrative number):

| Phase | RTTs | Time (RTT = 80ms) | Repeated on the next request? |
|---|---|---|---|
| DNS (cache miss) | about 1 or more | 80ms or more | No, cached |
| TCP handshake | 1 | 80ms | No, if the connection is reused |
| TLS 1.3 handshake | 1 | 80ms | No, if the connection is reused |
| CORS `OPTIONS` preflight | 1 | 80ms | No, if the preflight is cached |
| Actual request + server wait | 1 + processing time | 80ms + processing | Yes |

The first request can spend around 400ms **before counting server processing**; a second request on the same connection needs only about 80ms plus processing. That's why browsers keep connections open for reuse. With HTTP/1.1 each connection carries one request at a time, so browsers open several parallel connections to the same host. HTTP/2 interleaves many requests (multiplexing) over **one** connection. Details in [Networking in depth](#/cs-foundations/middle/networking-deep).

The practical lesson: cutting round trips matters more than shaving a small response. A screen that calls 5 APIs **sequentially** on a high-latency mobile network feels noticeably slow; calling them in parallel with `Promise.all`, or merging them into one endpoint, is much faster.
:::

:::vi
## 7. Chặng 4: HTTP message đi qua hạ tầng phía trước

Trên kênh đã mã hóa, trình duyệt gửi một **HTTP message**. Dưới dạng văn bản (HTTP/1.1; HTTP/2 mã hóa nhị phân nhưng cùng nội dung), nó trông như khối code bên dưới: một dòng request (method, path, version), các header, một dòng trống, rồi body.

Request hiếm khi đi thẳng tới process Node.js. Ở hệ thống thật, nó đi qua vài lớp, mỗi lớp có lý do tồn tại riêng:

1. **CDN** (nếu có, ví dụ Cloudflare, CloudFront): một mạng máy chủ đặt gần người dùng. Nó kết thúc TLS ở gần người dùng (nên các RTT bắt tay ngắn), trả luôn file tĩnh từ cache, và chuyển request API về server gốc.
2. **Load balancer**: chia request cho nhiều instance của app, và ngừng gửi tới instance nào đang chết (dựa trên health check). Nhờ HTTP stateless nên instance nào nhận cũng được.
3. **Reverse proxy** (Nginx, hoặc tích hợp trong load balancer): nhận request ở cổng 443, thường kết thúc TLS ở đây, rồi chuyển tiếp bằng HTTP thường tới app đang nghe ở `localhost:3000` trong mạng nội bộ. Nó cũng giới hạn kích thước body, timeout, nén response.

Vì các lớp này đứng giữa, app server không còn thấy trực tiếp IP thật của người dùng hay việc request ban đầu là HTTPS. Proxy truyền thông tin đó qua header như `X-Forwarded-For` và `X-Forwarded-Proto`; trong Express bạn phải bật `app.set('trust proxy', ...)` thì `req.ip` và `req.secure` mới đúng. Cấu hình Nginx ở bài [Nginx](#/devops/junior/nginx).

Lỗi đặc trưng của chặng này: `502 Bad Gateway` (proxy không kết nối được tới app phía sau, ví dụ app crash hay sai port), `504 Gateway Timeout` (app trả lời quá chậm so với timeout của proxy), `413 Payload Too Large` (body vượt giới hạn của proxy).
:::
:::en
## 7. Leg 4: the HTTP message passes through front infrastructure

Over the encrypted channel, the browser sends an **HTTP message**. As text (HTTP/1.1; HTTP/2 encodes it in binary but with the same content), it looks like the code block below: a request line (method, path, version), headers, a blank line, then the body.

The request rarely goes straight to the Node.js process. In real systems it passes through several layers, each with its own reason to exist:

1. **CDN** (if any, e.g. Cloudflare, CloudFront): a network of servers close to users. It terminates TLS near the user (so handshake RTTs are short), serves static files from cache, and forwards API requests to the origin.
2. **Load balancer**: spreads requests across several app instances, and stops sending to instances that are down (based on health checks). Because HTTP is stateless, any instance can take any request.
3. **Reverse proxy** (Nginx, or built into the load balancer): receives the request on port 443, often terminates TLS there, and forwards it over plain HTTP to the app listening on `localhost:3000` on the internal network. It also enforces body size limits and timeouts, and compresses responses.

Because these layers sit in the middle, the app no longer directly sees the user's real IP or that the original request was HTTPS. Proxies pass that along in headers like `X-Forwarded-For` and `X-Forwarded-Proto`; in Express you must enable `app.set('trust proxy', ...)` for `req.ip` and `req.secure` to be correct. Nginx configuration is covered in [Nginx](#/devops/junior/nginx).

Typical failures on this leg: `502 Bad Gateway` (the proxy can't reach the app behind it, e.g. the app crashed or listens on the wrong port), `504 Gateway Timeout` (the app answered too slowly for the proxy's timeout), `413 Payload Too Large` (the body exceeds the proxy's limit).
:::

```http
POST /cart/items HTTP/1.1
Host: api.shop.com
Origin: https://shop.com
Content-Type: application/json
Cookie: sid=8f2c1e
Content-Length: 37

{"productId":"p_42","quantity":1}
```

:::vi
## 8. Chặng 5: bên trong app server

Process Node.js nhận các byte từ socket, parse thành object `req`, rồi framework (Express) đưa nó qua một **chuỗi middleware** theo đúng thứ tự bạn đăng ký bằng `app.use`. Mỗi middleware là một hàm `(req, res, next)`: nó có thể sửa `req`, tự trả response và **dừng chuỗi**, hoặc gọi `next()` để chuyển sang hàm tiếp theo. Gọi `next(err)` thì Express bỏ qua các middleware thường và nhảy thẳng tới error handler.

Với request "thêm vào giỏ", thứ tự điển hình:

1. **CORS middleware**: nếu là preflight `OPTIONS`, trả 204 kèm header cho phép và dừng. Nếu là `POST` thật, gắn header `Access-Control-Allow-Origin` vào response rồi `next()`.
2. **Body parser** (`express.json()`): đọc body, parse JSON thành `req.body`. JSON hỏng thì trả 400.
3. **Logger**: ghi method, path, gắn request ID để truy vết.
4. **Auth middleware**: đọc cookie `sid`, tra session store (hoặc verify JWT), gắn `req.user`. Không hợp lệ thì trả 401 và dừng.
5. **Route handler**: validate `req.body`, kiểm tra quyền, gọi database, trả response.
6. **Error handler** (đăng ký cuối cùng, 4 tham số): bắt mọi lỗi được `next(err)`, ghi log, trả 500 với message chung chung, không lộ stack trace.

**Node xử lý nhiều request cùng lúc thế nào khi chỉ có một luồng JS?** Khi handler `await db.query(...)`, nó gửi query qua kết nối tới database rồi nhường luồng. Trong lúc database làm việc, event loop chạy các request khác. Khi kết quả về, phần sau `await` được tiếp tục. Vì vậy Node phục vụ được rất nhiều request đồng thời miễn là handler chủ yếu **chờ I/O**; một vòng lặp tính toán nặng trong handler sẽ chặn tất cả request khác. Xem [Runtime backend](#/backend/fresher/backend-runtime).

**Connection pool**: mở kết nối mới tới database cho mỗi request rất đắt (lại bắt tay, xác thực). Thư viện database giữ sẵn một nhóm kết nối mở (pool); mỗi query mượn một kết nối rồi trả lại. Nếu pool cạn vì query chậm, request mới phải xếp hàng chờ, và người dùng thấy API chậm dù CPU rảnh. Xem [Connection pool](#/backend/middle/connection-pooling).
:::
:::en
## 8. Leg 5: inside the app server

The Node.js process receives bytes from the socket, parses them into a `req` object, and the framework (Express) passes it through a **middleware chain** in exactly the order you registered with `app.use`. Each middleware is a `(req, res, next)` function: it can modify `req`, send a response itself and **stop the chain**, or call `next()` to move to the next function. Calling `next(err)` makes Express skip regular middleware and jump straight to the error handler.

For the "add to cart" request, a typical order:

1. **CORS middleware**: if it's an `OPTIONS` preflight, reply 204 with the allow headers and stop. If it's the real `POST`, add `Access-Control-Allow-Origin` to the response and call `next()`.
2. **Body parser** (`express.json()`): reads the body and parses JSON into `req.body`. Malformed JSON gets a 400.
3. **Logger**: records method and path, attaches a request ID for tracing.
4. **Auth middleware**: reads the `sid` cookie, looks it up in the session store (or verifies a JWT), sets `req.user`. If invalid, replies 401 and stops.
5. **Route handler**: validates `req.body`, checks permissions, calls the database, sends the response.
6. **Error handler** (registered last, 4 parameters): catches anything passed to `next(err)`, logs it, returns a generic 500 without leaking the stack trace.

**How does Node handle many requests at once with a single JS thread?** When a handler does `await db.query(...)`, it sends the query over a database connection and yields the thread. While the database works, the event loop runs other requests. When the result arrives, the code after `await` resumes. So Node serves many concurrent requests as long as handlers mostly **wait on I/O**; a heavy computation loop inside a handler blocks every other request. See [Backend runtimes](#/backend/fresher/backend-runtime).

**Connection pool**: opening a new database connection per request is expensive (another handshake, authentication). The database library keeps a set of open connections (a pool); each query borrows one and returns it. If the pool runs dry because queries are slow, new requests queue up, and users see a slow API even though the CPU is idle. See [Connection pooling](#/backend/middle/connection-pooling).
:::

```mermaid
flowchart TD
    IN["Incoming request"] --> C{"CORS: is it OPTIONS preflight?"}
    C -- "Yes" --> PF["Reply 204 with allow headers, stop"]
    C -- "No" --> J["express.json: parse body"]
    J -- "invalid JSON" --> E400["400 Bad Request"]
    J --> L["Logger: request ID"]
    L --> A{"Auth: valid session?"}
    A -- "No" --> E401["401 Unauthorized"]
    A -- "Yes" --> H["Route handler: validate, authorize, query DB"]
    H -- "ok" --> OK["201 Created + JSON"]
    H -- "throws, next(err)" --> EH["Error handler: log, 500"]
```

:::vi
## 9. Chặng 6 và 7: database, rồi đường về tới màn hình

**Database**: handler gửi câu lệnh SQL, ví dụ `INSERT INTO cart_items (...) VALUES (...) RETURNING *`. Database parse câu lệnh, kiểm tra ràng buộc (khóa ngoại tới `products`, `quantity > 0` nếu có `CHECK`), ghi dữ liệu, commit, rồi trả về dòng vừa tạo. Ràng buộc ở database là lớp phòng thủ cuối: kể cả khi code quên validate, dữ liệu vô lý vẫn bị chặn.

**Server trả response**: handler gọi `res.status(201).json(item)`. Express serialize object thành chuỗi JSON, đặt `Content-Type: application/json`, `Content-Length`, rồi ghi status line, header và body xuống socket. Response đi ngược qua proxy, load balancer, CDN về trình duyệt.

**Trình duyệt nhận response**, các bước diễn ra như sau:

1. **Khi header về**, trình duyệt kiểm tra CORS lần nữa: response có `Access-Control-Allow-Origin` khớp với `https://shop.com` không (và `Access-Control-Allow-Credentials: true` nếu gửi cookie). Không khớp thì JS **không được đọc** response, dù server đã xử lý xong và đã ghi vào database.
2. Promise của `fetch` **resolve** ngay khi có header, với một object `Response`. Body có thể vẫn đang tải về. Promise chỉ reject khi lỗi mạng hoặc bị CORS chặn; **status 404 hay 500 vẫn là resolve**. Vì vậy phải tự kiểm tra `res.ok` (true khi status 200–299).
3. `await res.json()` đọc hết body và parse JSON. Đây là Promise thứ hai.
4. Code gọi `setState`. React lên lịch render lại, tính toán component nào thay đổi, cập nhật DOM.
5. Trình duyệt tính style, layout và vẽ (paint) khung hình mới. Người dùng thấy số lượng giỏ hàng tăng và spinner biến mất. Xem [Trình duyệt render trang](#/frontend/middle/browser-rendering).

Sequence diagram dưới đây ghép toàn bộ hành trình, trong trường hợp kết nối đã được mở sẵn và preflight đã được cache.
:::
:::en
## 9. Legs 6 and 7: the database, then the way back to the screen

**Database**: the handler sends a SQL statement, e.g. `INSERT INTO cart_items (...) VALUES (...) RETURNING *`. The database parses it, checks constraints (the foreign key to `products`, `quantity > 0` if there's a `CHECK`), writes the data, commits, and returns the new row. Database constraints are the last line of defense: even if the code forgot to validate, nonsensical data is still rejected.

**The server responds**: the handler calls `res.status(201).json(item)`. Express serializes the object to a JSON string, sets `Content-Type: application/json` and `Content-Length`, then writes the status line, headers and body to the socket. The response travels back through the proxy, load balancer and CDN to the browser.

**The browser receives the response**, step by step:

1. **When the headers arrive**, the browser checks CORS again: does the response carry an `Access-Control-Allow-Origin` matching `https://shop.com` (and `Access-Control-Allow-Credentials: true` if cookies were sent)? If not, JS is **not allowed to read** the response, even though the server already processed it and wrote to the database.
2. The `fetch` Promise **resolves** as soon as headers are in, with a `Response` object. The body may still be downloading. The Promise only rejects on a network failure or a CORS block; **a 404 or 500 status still resolves**. So you must check `res.ok` yourself (true for status 200–299).
3. `await res.json()` reads the whole body and parses the JSON. That's a second Promise.
4. The code calls `setState`. React schedules a re-render, works out which components changed and updates the DOM.
5. The browser computes style and layout and paints a new frame. The user sees the cart count go up and the spinner disappear. See [How browsers render](#/frontend/middle/browser-rendering).

The sequence diagram below puts the whole journey together, for the case where the connection is already open and the preflight is cached.
:::

```mermaid
sequenceDiagram
    participant UI as React UI
    participant BR as Browser network layer
    participant PX as Reverse proxy
    participant API as Express app
    participant DB as Database
    UI->>UI: onClick, setStatus loading
    UI->>BR: fetch POST /cart/items
    Note over UI: fetch returns a pending Promise, JS thread is free
    BR->>PX: HTTPS request with cookie, reused connection
    PX->>API: forward to localhost 3000 with X-Forwarded-For
    API->>API: middleware chain, auth sets req.user
    API->>DB: SELECT product, then INSERT cart item
    DB-->>API: new row
    API-->>PX: 201 Created with JSON
    PX-->>BR: response
    BR->>BR: CORS check on response headers
    BR-->>UI: Promise resolves with Response
    UI->>UI: check res.ok, await res.json, setState
    UI->>UI: React re-renders, browser paints
```

:::vi
## 10. Một dòng thời gian cụ thể

Để thấy các chặng tốn thời gian ra sao, đây là dòng thời gian **minh họa** cho lần bấm đầu tiên sau khi tải trang (chưa có kết nối tới `api.shop.com`, DNS chưa cache), với RTT 40ms và server xử lý mất 30ms. Con số thật của bạn sẽ khác; hãy đo bằng tab Network (mục Timing).

| Thời điểm | Sự việc | Trạng thái UI | Ghi chú |
|---|---|---|---|
| 0ms | Click, handler chạy, `fetch` được gọi | spinner bật sau lần render kế | `fetch` return Promise pending |
| khoảng 0–40ms | DNS tra `api.shop.com` | loading | Timing: "DNS Lookup" |
| khoảng 40–80ms | TCP handshake | loading | "Initial connection" |
| khoảng 80–120ms | TLS handshake | loading | "SSL" |
| khoảng 120–160ms | Preflight `OPTIONS` và câu trả lời 204 | loading | Hiện thành một dòng riêng trong Network |
| khoảng 160ms | Gửi `POST` thật | loading | "Request sent" |
| khoảng 160–230ms | Một RTT + 30ms server và DB | loading | "Waiting for server response" (TTFB) |
| khoảng 230ms | Header về, CORS hợp lệ, Promise resolve | loading | `res.ok === true` |
| khoảng 231ms | `res.json()` xong, `setState` | render lại | |
| khoảng 240ms | Khung hình mới được vẽ | số trong giỏ tăng | |

Lần bấm thứ hai, mọi dòng từ DNS tới preflight (nếu server trả `Access-Control-Max-Age`) biến mất, còn khoảng 70ms. Nhìn bảng này bạn hiểu vì sao "API chậm" chưa chắc là do code server: phần lớn thời gian có thể nằm ở mạng.
:::
:::en
## 10. A concrete timeline

To see how long each leg takes, here is an **illustrative** timeline for the first click after page load (no connection to `api.shop.com` yet, DNS not cached), with a 40ms RTT and 30ms of server processing. Your real numbers will differ; measure them in the Network tab (the Timing section).

| Time | Event | UI state | Notes |
|---|---|---|---|
| 0ms | Click, handler runs, `fetch` called | spinner shows on the next render | `fetch` returns a pending Promise |
| about 0–40ms | DNS lookup for `api.shop.com` | loading | Timing: "DNS Lookup" |
| about 40–80ms | TCP handshake | loading | "Initial connection" |
| about 80–120ms | TLS handshake | loading | "SSL" |
| about 120–160ms | `OPTIONS` preflight and its 204 | loading | Shows as a separate row in Network |
| about 160ms | Real `POST` sent | loading | "Request sent" |
| about 160–230ms | One RTT + 30ms server and DB | loading | "Waiting for server response" (TTFB) |
| about 230ms | Headers arrive, CORS passes, Promise resolves | loading | `res.ok === true` |
| about 231ms | `res.json()` done, `setState` | re-render | |
| about 240ms | New frame painted | cart count goes up | |

On the second click, every row from DNS through the preflight (if the server sends `Access-Control-Max-Age`) disappears, leaving about 70ms. This table shows why "the API is slow" isn't necessarily the server code's fault: most of the time may be spent on the network.
:::

:::vi
## 11. Code: hai phía của cùng một tính năng

Phía server (Express + TypeScript). Lưu ý server **không tin** giá tiền hay `userId` từ client: `userId` lấy từ session đã xác thực, giá lấy từ database.
:::
:::en
## 11. Code: both sides of one feature

Server side (Express + TypeScript). Note that the server **doesn't trust** a price or a `userId` coming from the client: the `userId` comes from the verified session and the price from the database.
:::

```ts
// server/src/app.ts
import express from 'express'
import cors from 'cors'
import { requireAuth } from './middleware/auth'
import { cartRouter } from './routes/cart'

const app = express()
app.set('trust proxy', 1)                 // behind one reverse proxy: trust X-Forwarded-* from it
app.use(cors({ origin: 'https://shop.com', credentials: true }))
app.use(express.json({ limit: '100kb' })) // parse JSON bodies, reject huge ones
app.use('/cart', requireAuth, cartRouter) // auth runs before every cart route
app.use((err, req, res, next) => {        // error handler: 4 args, registered last
  console.error(err)
  res.status(500).json({ error: 'Internal server error' })
})
app.listen(3000)

// server/src/routes/cart.ts
import { Router } from 'express'
import { db } from '../db'

export const cartRouter = Router()

cartRouter.post('/items', async (req, res, next) => {
  try {
    const { productId, quantity } = req.body ?? {}
    if (typeof productId !== 'string' || !Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ error: 'productId and a positive integer quantity are required' })
    }

    const product = await db.product.findUnique({ where: { id: productId } }) // yields the thread while waiting
    if (!product) return res.status(404).json({ error: 'product not found' })

    // userId comes from the verified session, price comes from the DB, never from req.body
    const item = await db.cartItem.create({
      data: { userId: req.user.id, productId, quantity, unitPrice: product.price },
    })
    return res.status(201).json(item)
  } catch (err) {
    next(err) // central error handler logs it and returns 500
  }
})
```

```tsx
// client/src/components/AddToCartButton.tsx
import { useState } from 'react'

export function AddToCartButton({ productId }: { productId: string }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')

  async function handleClick() {
    setStatus('loading')
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/cart/items`, {
        method: 'POST',
        credentials: 'include', // send the session cookie cross-origin
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, quantity: 1 }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`) // fetch does NOT reject on 4xx/5xx
      await res.json()
      setStatus('idle')
    } catch {
      setStatus('error') // network failure, CORS block, or a non-2xx status
    }
  }

  return (
    <button onClick={handleClick} disabled={status === 'loading'}>
      {status === 'loading' ? 'Adding…' : 'Add to cart'}
      {status === 'error' && <span role="alert"> Could not add, try again</span>}
    </button>
  )
}
```

:::vi
## 12. Debug theo vòng đời

Khi "bấm nút không có gì xảy ra", hãy đi theo từng chặng thay vì đoán mò. Mỗi chặng hỏng theo một kiểu đặc trưng:

| Triệu chứng | Chặng có thể hỏng | Công cụ |
|---|---|---|
| Không thấy request nào trong tab Network | Chặng 1: handler không chạy, lỗi JS | Console, breakpoint |
| Request đỏ, lỗi CORS trong console | Chặng 1 và 7: server thiếu header CORS | Network → xem preflight `OPTIONS` và header response |
| Request có nhưng thiếu header `Cookie` | Chặng 1: thiếu `credentials`, `SameSite` chặn | Network → Request Headers, tab Application |
| `ERR_NAME_NOT_RESOLVED` | Chặng 2: sai tên miền, DNS | Kiểm tra URL, biến môi trường, `nslookup` |
| `ERR_CONNECTION_REFUSED` / timeout | Chặng 3–4: server chết, sai port, firewall | `curl -v`, log hạ tầng |
| Lỗi certificate | Chặng 3: cert hết hạn, sai tên miền | Bấm vào ổ khóa, `curl -v` |
| `502` / `504` | Chặng 4: proxy không gọi được app hoặc app quá chậm | Log Nginx/load balancer, log app |
| `401` / `403` | Chặng 5: thiếu cookie/token hoặc không có quyền | Xem header request |
| `400` / `422` | Chặng 5: dữ liệu gửi lên sai | Xem request payload |
| `500` | Chặng 5–6: bug server hoặc lỗi DB | Log server theo request ID |
| `200` nhưng UI không đổi | Chặng 7: không cập nhật state, parse sai | React DevTools, tab Response |

Tab Network của DevTools là "hộp đen" của mọi request: URL, method, status, header gửi đi và nhận về, payload, và mục Timing chia thời gian theo đúng các chặng ở trên. Hãy tập mở nó đầu tiên. Xem thêm [DevTools](#/frontend/fresher/devtools). Một mẹo mạnh nữa: "Copy as cURL" rồi chạy request ngoài trình duyệt. Nếu `curl` thành công mà trình duyệt thất bại, vấn đề gần như chắc chắn nằm ở chặng 1 (CORS, cookie), vì `curl` không áp dụng các quy tắc đó.
:::
:::en
## 12. Debugging along the lifecycle

When "clicking the button does nothing", walk the legs instead of guessing. Each leg fails in a characteristic way:

| Symptom | Likely failing leg | Tool |
|---|---|---|
| No request in the Network tab | Leg 1: handler didn't run, JS error | Console, breakpoints |
| Red request, CORS error in console | Legs 1 and 7: server lacks CORS headers | Network → inspect the `OPTIONS` preflight and response headers |
| Request present but no `Cookie` header | Leg 1: missing `credentials`, blocked by `SameSite` | Network → Request Headers, Application tab |
| `ERR_NAME_NOT_RESOLVED` | Leg 2: wrong domain, DNS | Check the URL, env variables, `nslookup` |
| `ERR_CONNECTION_REFUSED` / timeout | Legs 3–4: server down, wrong port, firewall | `curl -v`, infra logs |
| Certificate error | Leg 3: expired cert, wrong hostname | Click the padlock, `curl -v` |
| `502` / `504` | Leg 4: proxy can't reach the app, or the app is too slow | Nginx/load balancer logs, app logs |
| `401` / `403` | Leg 5: missing cookie/token or not allowed | Inspect request headers |
| `400` / `422` | Leg 5: bad data sent | Inspect the request payload |
| `500` | Legs 5–6: server bug or DB error | Server logs by request ID |
| `200` but UI unchanged | Leg 7: state not updated, wrong parsing | React DevTools, Response tab |

The DevTools Network tab is the "black box recorder" for every request: URL, method, status, request and response headers, payload, and a Timing section that splits time along exactly the legs above. Make it the first thing you open. See also [DevTools](#/frontend/fresher/devtools). Another strong trick: "Copy as cURL" and run the request outside the browser. If `curl` succeeds while the browser fails, the problem is almost certainly in leg 1 (CORS, cookies), because `curl` doesn't apply those rules.
:::

:::vi
## 13. Thực tế và lỗi hay gặp

**Thực tế:**
- Luôn coi client là **không tin được**. Validate ở client để UX tốt, validate ở server để an toàn (xem [validate hai phía](#/fullstack/junior/shared-validation)).
- Giảm số vòng đi về: gọi song song thay vì tuần tự, gộp dữ liệu cần cho một màn hình, cache những gì cache được.
- Luôn xử lý ba trạng thái UI: **loading, success, error**. Mạng luôn có thể chậm hoặc rớt; người dùng tàu điện ngầm là người dùng thật.
- Đặt API và frontend cùng origin (ví dụ proxy `/api` qua cùng tên miền) nếu có thể: bỏ được preflight CORS và đơn giản hóa cookie.
- Gắn request ID ở middleware và trả nó về trong header response, để từ một lỗi trên trình duyệt tìm ngay được dòng log ở server.

**Lỗi hay gặp:**
- Nghĩ rằng `fetch` reject khi server trả 404/500. Thực tế `fetch` chỉ reject khi lỗi mạng hoặc bị CORS chặn; phải tự kiểm tra `res.ok`.
- Gửi giá tiền, `userId`, `role` từ client và server dùng luôn. Người dùng sửa request bằng DevTools là xong.
- Để API key bí mật trong code frontend. Mọi thứ trong bundle JS đều đọc được.
- Tưởng lỗi CORS nghĩa là request không tới server. Với request không cần preflight, server **đã xử lý** và có thể đã ghi database; trình duyệt chỉ chặn JS đọc kết quả.
- Đặt tính toán nặng (ví dụ xử lý ảnh đồng bộ) trong handler Node: chặn event loop, mọi request khác cùng chậm.
- Quên rằng `localhost` trên máy bạn khác với `localhost` trong container hay trên server.
:::
:::en
## 13. In practice and common mistakes

**In practice:**
- Always treat the client as **untrusted**. Validate on the client for good UX, on the server for safety (see [validating on both sides](#/fullstack/junior/shared-validation)).
- Cut round trips: call in parallel rather than sequentially, bundle the data one screen needs, cache what can be cached.
- Always handle three UI states: **loading, success, error**. The network can always be slow or drop; users on the subway are real users.
- Serve the API and the frontend from the same origin when you can (e.g. proxy `/api` through the same domain): no CORS preflight, simpler cookies.
- Attach a request ID in middleware and return it in a response header, so you can go from an error in the browser straight to the server log line.

**Common mistakes:**
- Thinking `fetch` rejects when the server returns 404/500. It only rejects on network failure or a CORS block; you must check `res.ok` yourself.
- Sending a price, `userId` or `role` from the client and having the server use it as-is. A user can edit the request in DevTools.
- Putting a secret API key in frontend code. Everything in the JS bundle is readable.
- Assuming a CORS error means the request never reached the server. For requests that don't need a preflight, the server **already processed** it and may have written to the database; the browser only blocks JS from reading the result.
- Doing heavy computation (e.g. synchronous image processing) in a Node handler: it blocks the event loop and slows every other request.
- Forgetting that `localhost` on your machine is not `localhost` inside a container or on a server.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Mô tả mô hình client–server. / Describe the client–server model.</summary>

:::vi
Client là bên chủ động gửi request, ví dụ trình duyệt hay app mobile; server là bên lắng nghe trên một port, xử lý và trả response. Hai bên chạy ở hai nơi khác nhau, không chia sẻ bộ nhớ, chỉ giao tiếp qua mạng, thường bằng HTTP. Client lo giao diện và tương tác, server giữ dữ liệu, xác thực, phân quyền và nghiệp vụ. HTTP là stateless nên mỗi request phải tự mang danh tính. Vì client có thể bị người dùng can thiệp nên mọi kiểm tra quan trọng phải làm lại ở server.
:::
:::en
The client initiates requests, for example a browser or a mobile app; the server listens on a port, processes them and responds. They run in different places, share no memory, and only communicate over the network, usually via HTTP. The client handles UI and interaction; the server owns data, authentication, authorization and business logic. HTTP is stateless, so each request must carry its own identity. Since the user can tamper with the client, every important check must be repeated on the server.
:::

</details>

<details>
<summary>Q2. Kể lại những gì xảy ra từ lúc bấm nút đến lúc dữ liệu hiện ra. / Walk me through what happens from a button click to the data appearing.</summary>

:::vi
Handler chạy, đặt trạng thái loading và gọi `fetch`; `fetch` trả Promise ngay và tầng network của trình duyệt lo phần còn lại. Trình duyệt dựng request, gắn cookie nếu được phép, và nếu khác origin thì có thể gửi preflight `OPTIONS`. Nếu chưa có kết nối, nó tra DNS ra IP, bắt tay TCP một RTT, bắt tay TLS (một RTT với TLS 1.3) và kiểm tra certificate. Request đi qua CDN, load balancer, reverse proxy rồi tới app server. Ở đó middleware parse body, xác thực, rồi handler validate, kiểm tra quyền, query database qua connection pool. Server trả status và JSON. Trình duyệt kiểm tra CORS trên response, Promise resolve khi có header, code kiểm tra `res.ok`, đọc JSON, `setState`, React render lại và trình duyệt vẽ khung hình mới.
:::
:::en
The handler runs, sets a loading state and calls `fetch`; `fetch` returns a Promise immediately and the browser's network layer takes over. The browser builds the request, attaches cookies if allowed, and for a cross-origin call may send an `OPTIONS` preflight. Without an open connection, it resolves DNS to an IP, does the TCP handshake (one RTT), the TLS handshake (one RTT with TLS 1.3) and verifies the certificate. The request passes through a CDN, load balancer and reverse proxy to the app server. There, middleware parses the body and authenticates, then the handler validates, checks permissions and queries the database through a connection pool. The server returns a status and JSON. The browser checks CORS on the response, the Promise resolves once headers arrive, the code checks `res.ok`, reads the JSON, calls `setState`, React re-renders and the browser paints a new frame.
:::

</details>

<details>
<summary>Q3. Vì sao không thể chỉ validate ở frontend? / Why isn't frontend validation enough?</summary>

:::vi
Vì frontend chạy trên máy người dùng: họ có thể tắt JavaScript, sửa code, hoặc gọi thẳng API bằng `curl` hay Postman mà không qua form. Validate ở frontend chỉ để phản hồi nhanh và UX tốt. Server mới là ranh giới tin cậy, nên phải validate kiểu dữ liệu, giới hạn, quyền truy cập, và tự tính các giá trị nhạy cảm như giá tiền. Ràng buộc ở database là lớp cuối cùng.
:::
:::en
Because the frontend runs on the user's machine: they can disable JavaScript, modify the code, or call the API directly with `curl` or Postman, bypassing the form. Frontend validation exists for fast feedback and good UX. The server is the trust boundary, so it must validate types, limits and access rights, and compute sensitive values such as prices itself. Database constraints are the final layer.
:::

</details>

<details>
<summary>Q4. Bấm nút mà không thấy dữ liệu, bạn debug thế nào? / You click a button and no data shows up. How do you debug it?</summary>

:::vi
Tôi khoanh vùng theo từng chặng. Đầu tiên Console: có lỗi JS hay lỗi CORS không. Sau đó tab Network: không có request thì lỗi ở handler phía client; có thì xem status. Lỗi kết nối hay DNS thì kiểm tra URL, biến môi trường, server có chạy không. 502/504 thì xem log proxy và app. 401/403 thì xem request có mang cookie hay token không. 400/422 thì xem payload. 500 thì đọc log server theo request ID. Nếu 200 mà UI không đổi thì xem response body và cách cập nhật state. Tôi cũng hay "Copy as cURL": nếu `curl` chạy được mà trình duyệt không, vấn đề nằm ở CORS hoặc cookie.
:::
:::en
I narrow it down leg by leg. First the Console: any JS or CORS errors? Then the Network tab: no request means the client handler is the problem; otherwise I look at the status. Connection or DNS errors mean checking the URL, env variables and whether the server is running. 502/504 means proxy and app logs. 401/403 means checking whether the request carries the cookie or token. 400/422 means inspecting the payload. 500 means reading server logs by request ID. If it's a 200 but the UI didn't change, I inspect the response body and the state update. I also use "Copy as cURL": if `curl` works but the browser doesn't, the issue is CORS or cookies.
:::

</details>

<details>
<summary>Q5. Stateless nghĩa là gì, và làm sao server "nhớ" người dùng đã đăng nhập? / What does stateless mean, and how does a server "remember" a logged-in user?</summary>

:::vi
Stateless nghĩa là mỗi HTTP request độc lập, giao thức không tự lưu gì giữa các request. Để nhận ra người dùng, mỗi request phải mang theo bằng chứng: hoặc cookie chứa session ID mà server tra trong session store, hoặc token như JWT gửi trong cookie hay header `Authorization`. Trạng thái đăng nhập thực chất nằm ở session store hoặc ở trong token, không nằm ở kết nối. Lợi ích là request nào cũng có thể đi tới bất kỳ instance nào sau load balancer.
:::
:::en
Stateless means each HTTP request stands alone; the protocol keeps nothing between requests. To recognize a user, every request must carry proof: either a cookie with a session ID the server looks up in a session store, or a token such as a JWT sent in a cookie or the `Authorization` header. The logged-in state really lives in the session store or inside the token, not in the connection. The benefit is that any request can go to any instance behind the load balancer.
:::

</details>

<details>
<summary>Q6. Request đầu tiên chậm hơn hẳn các request sau. Vì sao? / The first request is much slower than later ones. Why?</summary>

:::vi
Request đầu tiên phải trả chi phí thiết lập: tra DNS (chưa cache), bắt tay TCP một RTT, bắt tay TLS thêm ít nhất một RTT, và có thể thêm một preflight CORS. Với RTT cao, phần này có thể vài trăm ms trước khi server bắt đầu xử lý. Các request sau dùng lại kết nối keep-alive, DNS đã cache, preflight có thể được cache theo `Access-Control-Max-Age`, nên chỉ còn một RTT cộng thời gian xử lý. Phía server cũng có thể có "cold start": cache rỗng, connection pool chưa mở đủ, hoặc serverless function phải khởi động. Tôi sẽ xem mục Timing trong tab Network để biết thời gian nằm ở chặng nào.
:::
:::en
The first request pays the setup cost: a DNS lookup (not cached), a one-RTT TCP handshake, at least one more RTT for TLS, and possibly a CORS preflight. With high RTT, that can be a few hundred ms before the server even starts working. Later requests reuse the keep-alive connection, DNS is cached, and the preflight may be cached via `Access-Control-Max-Age`, leaving one RTT plus processing. The server side can also have a "cold start": empty caches, a connection pool not yet filled, or a serverless function booting. I'd check the Timing section in the Network tab to see which leg the time is spent on.
:::

</details>

:::vi
## 15. Tóm tắt

- Client chủ động gửi request, server lắng nghe và trả response; hai bên chỉ nói chuyện qua mạng, và HTTP stateless nên danh tính phải đi kèm mỗi request.
- Client là vùng không tin được: validate, phân quyền, tính tiền đều phải làm ở server; secret chỉ ở server.
- Các chặng: trình duyệt (handler, cookie, CORS) → DNS → TCP + TLS → CDN, load balancer, proxy → middleware, handler → database → đường về, CORS trên response, render.
- Thiết lập kết nối tốn nhiều RTT; keep-alive, HTTP/2 và giảm số vòng gọi API giúp nhanh hơn nhiều.
- Node phục vụ nhiều request trên một luồng nhờ nhường luồng khi chờ I/O; tính toán nặng trong handler chặn tất cả.
- `fetch` resolve khi có header và không reject với 4xx/5xx; phải kiểm tra `res.ok`.
- Debug bằng cách khoanh vùng theo chặng, bắt đầu từ Console, tab Network và "Copy as cURL".
:::
:::en
## 15. Summary

- The client initiates requests, the server listens and responds; they only talk over the network, and HTTP is stateless, so identity travels with every request.
- The client is untrusted: validation, authorization and pricing happen on the server; secrets live only on the server.
- The legs: browser (handler, cookies, CORS) → DNS → TCP + TLS → CDN, load balancer, proxy → middleware, handler → database → the way back, CORS on the response, render.
- Connection setup costs several RTTs; keep-alive, HTTP/2 and fewer API round trips make things much faster.
- Node serves many requests on one thread by yielding while waiting on I/O; heavy computation in a handler blocks everything.
- `fetch` resolves when headers arrive and doesn't reject on 4xx/5xx; check `res.ok`.
- Debug by narrowing down leg by leg, starting with the Console, the Network tab and "Copy as cURL".
:::
