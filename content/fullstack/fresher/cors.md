---
title_vi: CORS là gì và vì sao bị chặn
title_en: What CORS is and why requests get blocked
summary_vi: "\"Blocked by CORS policy\" là lỗi mà hầu như ai làm fullstack cũng gặp. Bài này giải thích từng bước: same-origin policy bảo vệ điều gì, trình duyệt quyết định một request là simple hay cần preflight ra sao, nó kiểm tra những header nào trong response, credentials và cookie làm thay đổi luật thế nào, và vì sao CORS là cơ chế của trình duyệt chứ không phải lớp bảo mật của server."
summary_en: "\"Blocked by CORS policy\" is an error nearly every fullstack developer hits. This walks step by step through what the same-origin policy protects, how the browser decides whether a request is simple or needs a preflight, which response headers it checks, how credentials and cookies change the rules, and why CORS is a browser mechanism rather than a server-side security layer."
tags: fullstack, cors, browser, security, http, interview
---

:::vi
## 1. Vấn đề: "chạy trên Postman nhưng trình duyệt báo lỗi"

Bạn có frontend chạy ở `http://localhost:5173` và API ở `http://localhost:3000`. Gọi API bằng Postman hay `curl` thì chạy tốt, nhưng gọi bằng `fetch` trên trình duyệt thì console báo lỗi như bên dưới.

Lý do: trình duyệt áp dụng **same-origin policy**, còn Postman thì không. CORS là cách server **nói với trình duyệt** rằng nó cho phép một origin khác đọc response. Điểm mấu chốt cần nắm ngay từ đầu: **server không chặn gì cả**. Server trả response như bình thường; chính trình duyệt nhìn vào các header trong response rồi quyết định có đưa response đó cho JavaScript hay không.

Để hiểu tại sao lại có cơ chế kỳ lạ này, ta cần đi từ vấn đề gốc: trình duyệt tự động gửi kèm cookie.
:::
:::en
## 1. The problem: "it works in Postman but the browser complains"

Your frontend runs at `http://localhost:5173` and your API at `http://localhost:3000`. Calling the API with Postman or `curl` works fine, but calling it with `fetch` in the browser logs an error like the one below.

The reason: the browser enforces the **same-origin policy**; Postman doesn't. CORS is how the server **tells the browser** that it allows another origin to read the response. The key point to grasp from the start: **the server doesn't block anything**. It returns its response as usual; the browser looks at the response headers and decides whether to hand that response to JavaScript.

To see why this odd mechanism exists, start from the root problem: browsers attach cookies automatically.
:::

```
Access to fetch at 'http://localhost:3000/api/tasks' from origin 'http://localhost:5173'
has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present...
```

:::vi
## 2. Origin và same-origin policy

**Origin** = **scheme + host + port**. Hai URL cùng origin khi cả ba thành phần giống hệt nhau. Port mặc định được tính: `https://app.com` và `https://app.com:443` là cùng origin.

| URL so với `https://app.com` | Cùng origin? | Lý do |
|---|---|---|
| `https://app.com/users` | ✅ | Chỉ khác path |
| `http://app.com` | ❌ | Khác scheme |
| `https://api.app.com` | ❌ | Khác host (subdomain cũng tính là khác) |
| `https://app.com:8443` | ❌ | Khác port |

**Same-origin policy (SOP)**: mặc định, JavaScript trên trang thuộc origin A **không được đọc response** từ origin B.

Vì sao cần? Hãy xem kịch bản tấn công nếu không có SOP:

1. Bạn đăng nhập `bank.com`; trình duyệt lưu cookie phiên của `bank.com`.
2. Bạn mở một tab khác vào `evil.com`.
3. Script trên `evil.com` gọi `fetch('https://bank.com/api/balance')`.
4. Trình duyệt thấy request tới `bank.com` nên **tự động gắn cookie** của `bank.com`. Với server ngân hàng, đây là một request hợp lệ từ chính bạn.
5. Server trả số dư và lịch sử giao dịch. Nếu không có SOP, script của `evil.com` đọc được và gửi về máy chủ của kẻ tấn công.

SOP chặn ở bước 5: response vẫn về tới trình duyệt, nhưng JavaScript của `evil.com` không được đọc. Cookie không phải thứ duy nhất: trang còn có thể gọi tới các máy trong mạng nội bộ của bạn (router, công cụ nội bộ chỉ truy cập được từ mạng công ty), và SOP cũng ngăn đọc chúng.

Lưu ý tinh tế: SOP chủ yếu chặn việc **đọc** response. Nhiều request cross-origin vẫn được **gửi đi**: form submit, thẻ `<img>`, `<script>`, simple request bằng `fetch`. Đó là lý do CSRF vẫn tồn tại và cần biện pháp riêng (xem [bảo mật frontend](#/frontend/middle/frontend-security)).

**CORS (Cross-Origin Resource Sharing)** là cơ chế để server **nới lỏng** SOP một cách có kiểm soát, bằng các header `Access-Control-*` trong response. Mặc định là "cấm đọc"; CORS là danh sách ngoại lệ do chính server chủ dữ liệu cấp.
:::
:::en
## 2. Origins and the same-origin policy

**Origin** = **scheme + host + port**. Two URLs share an origin only when all three match exactly. Default ports count: `https://app.com` and `https://app.com:443` are the same origin.

| URL compared with `https://app.com` | Same origin? | Why |
|---|---|---|
| `https://app.com/users` | ✅ | Only the path differs |
| `http://app.com` | ❌ | Different scheme |
| `https://api.app.com` | ❌ | Different host (a subdomain counts as different) |
| `https://app.com:8443` | ❌ | Different port |

**Same-origin policy (SOP)**: by default, JavaScript on a page from origin A **cannot read responses** from origin B.

Why? Consider the attack without SOP:

1. You log in to `bank.com`; the browser stores `bank.com`'s session cookie.
2. You open another tab on `evil.com`.
3. A script on `evil.com` calls `fetch('https://bank.com/api/balance')`.
4. The browser sees a request to `bank.com` and **automatically attaches** `bank.com`'s cookie. To the bank's server, it's a valid request from you.
5. The server returns your balance and transaction history. Without SOP, `evil.com`'s script could read it and send it to the attacker's server.

SOP blocks step 5: the response still reaches the browser, but `evil.com`'s JavaScript can't read it. Cookies aren't the only concern: a page could also call machines on your internal network (routers, internal tools only reachable from the company network), and SOP stops it from reading those too.

A subtle point: SOP mainly blocks **reading** responses. Many cross-origin requests are still **sent**: form submits, `<img>`, `<script>`, simple `fetch` requests. That's why CSRF still exists and needs its own defenses (see [frontend security](#/frontend/middle/frontend-security)).

**CORS (Cross-Origin Resource Sharing)** is the mechanism that lets a server **relax** SOP in a controlled way, using `Access-Control-*` response headers. The default is "no reading"; CORS is a list of exceptions granted by the server that owns the data.
:::

:::vi
## 3. Trình duyệt quyết định: simple request hay preflight?

Mỗi khi JavaScript gọi `fetch` hoặc `XMLHttpRequest` tới origin khác, trình duyệt tự gắn header `Origin: <origin của trang>` (JavaScript không sửa được header này) rồi chạy một thuật toán để quyết định gửi thẳng hay phải hỏi trước.

**Simple request** (trong chuẩn Fetch gọi là request không cần preflight) phải thỏa **tất cả** điều kiện:

1. Method là `GET`, `HEAD` hoặc `POST`.
2. Chỉ có các header nằm trong danh sách an toàn (**CORS-safelisted request headers**): `Accept`, `Accept-Language`, `Content-Language`, `Content-Type` (với điều kiện bên dưới), cùng một vài header đặc biệt khác. Các header do trình duyệt tự đặt (`User-Agent`, `Cookie`, `Origin`...) không tính.
3. `Content-Type` (nếu có) là một trong ba giá trị: `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`.
4. Với `XMLHttpRequest`: không gắn listener cho sự kiện upload (`xhr.upload.onprogress`). Với `fetch`: body không phải là stream.

Vì sao lại là đúng những điều kiện này? Đây chính là những gì **một form HTML hoặc thẻ `<img>` vốn đã gửi được** từ trước khi có CORS. Server trên Internet đã phải đối mặt với chúng từ lâu, nên cho `fetch` gửi chúng cũng không mở thêm lỗ hổng nào. Ngược lại, một request `DELETE` hoặc có `Content-Type: application/json` là thứ trước đây trang web **không gửi được** sang origin khác; một server cũ có thể ngầm dựa vào điều đó để "an toàn", nên trình duyệt phải hỏi ý trước.

Hệ quả thực tế, hay gây bất ngờ:

| Request | Preflight? | Vì sao |
|---|---|---|
| `fetch(url)` (GET, không header thêm) | Không | Thỏa mọi điều kiện |
| `POST` với `FormData` | Không | `multipart/form-data` là giá trị an toàn |
| `POST` với `Content-Type: application/json` | **Có** | JSON không nằm trong ba giá trị an toàn |
| `GET` có header `Authorization: Bearer ...` | **Có** | `Authorization` không phải header an toàn |
| `GET` có header `traceparent` hoặc `X-Request-Id` | **Có** | Header tùy chỉnh |
| `PATCH`, `PUT`, `DELETE` | **Có** | Method không an toàn |
:::
:::en
## 3. The browser decides: simple request or preflight?

Whenever JavaScript calls `fetch` or `XMLHttpRequest` to another origin, the browser adds an `Origin: <page origin>` header (JavaScript can't change it) and runs an algorithm to decide whether to send directly or ask first.

A **simple request** (the Fetch standard just calls it one that doesn't need a preflight) must satisfy **all** of these:

1. The method is `GET`, `HEAD` or `POST`.
2. It only has headers on the safe list (**CORS-safelisted request headers**): `Accept`, `Accept-Language`, `Content-Language`, `Content-Type` (with the condition below), plus a few special cases. Headers the browser sets itself (`User-Agent`, `Cookie`, `Origin`…) don't count.
3. The `Content-Type` (if any) is one of three values: `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`.
4. For `XMLHttpRequest`: no upload event listeners (`xhr.upload.onprogress`). For `fetch`: the body isn't a stream.

Why exactly these conditions? They're what **an HTML form or `<img>` tag could already send** before CORS existed. Servers on the internet have faced those for a long time, so letting `fetch` send them opens no new hole. A `DELETE`, or a request with `Content-Type: application/json`, is something pages previously **couldn't send** cross-origin; an older server might implicitly rely on that for "safety", so the browser must ask first.

The practical consequences, which often surprise people:

| Request | Preflight? | Why |
|---|---|---|
| `fetch(url)` (GET, no extra headers) | No | Meets every condition |
| `POST` with `FormData` | No | `multipart/form-data` is a safe value |
| `POST` with `Content-Type: application/json` | **Yes** | JSON isn't one of the three safe values |
| `GET` with `Authorization: Bearer ...` | **Yes** | `Authorization` isn't a safe header |
| `GET` with a `traceparent` or `X-Request-Id` header | **Yes** | Custom header |
| `PATCH`, `PUT`, `DELETE` | **Yes** | Unsafe method |
:::

```mermaid
flowchart TD
    A["JS calls fetch to another origin"] --> B{"Method is GET, HEAD or POST?"}
    B -- "No" --> P["Send OPTIONS preflight first"]
    B -- "Yes" --> C{"Only safelisted headers?"}
    C -- "No, e.g. Authorization" --> P
    C -- "Yes" --> D{"Content-Type is form, multipart or text/plain?"}
    D -- "No, e.g. application/json" --> P
    D -- "Yes" --> S["Simple request: send directly with Origin header"]
    P --> OK{"Preflight approved?"}
    OK -- "Yes" --> R["Send real request"]
    OK -- "No" --> X["Real request never sent, fetch rejects"]
    S --> CHK["Check CORS headers on response"]
    R --> CHK
```

:::vi
## 4. Preflight từng bước

Khi cần preflight, trình duyệt tự tạo một request `OPTIONS` (JavaScript không thấy và không điều khiển được nó) để mô tả request thật sắp gửi:
:::
:::en
## 4. The preflight step by step

When a preflight is needed, the browser builds an `OPTIONS` request on its own (JavaScript neither sees nor controls it) describing the real request it's about to send:
:::

```http
OPTIONS /api/tasks/5 HTTP/1.1
Origin: https://app.com
Access-Control-Request-Method: PATCH
Access-Control-Request-Headers: authorization, content-type
```

```http
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: https://app.com
Access-Control-Allow-Methods: GET, POST, PATCH, DELETE
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Allow-Credentials: true
Access-Control-Max-Age: 600
Vary: Origin
```

:::vi
Trình duyệt kiểm tra response preflight theo thứ tự:

1. **Status phải là 2xx** (thường `204`). Preflight bị redirect, hoặc trả `401`/`404`/`500`, đều tính là thất bại, dù header có đúng.
2. **`Access-Control-Allow-Origin`** phải khớp origin của trang (hoặc `*` nếu request không mang credentials).
3. Nếu request thật mang credentials: **`Access-Control-Allow-Credentials: true`**.
4. **Method** trong `Access-Control-Request-Method` phải có trong `Access-Control-Allow-Methods` (các method simple `GET`, `HEAD`, `POST` luôn được coi là cho phép).
5. **Mọi header** trong `Access-Control-Request-Headers` phải có trong `Access-Control-Allow-Headers` (so sánh không phân biệt hoa thường). Wildcard `*` được chấp nhận khi không có credentials, nhưng theo chuẩn Fetch, `*` **không bao phủ `Authorization`**: header này phải được liệt kê tường minh.
6. Đạt hết thì trình duyệt **lưu kết quả vào preflight cache** trong `Access-Control-Max-Age` giây, rồi gửi request thật. Trượt bất kỳ bước nào thì request thật **không bao giờ được gửi** và `fetch` reject.

**Preflight cache.** Cache được tra theo origin của trang, URL đích, và chế độ credentials, cho từng method và header đã được duyệt. Nếu không có `Max-Age`, mặc định chỉ là vài giây; trình duyệt cũng đặt mức trần riêng (Chromium giới hạn ở 2 giờ), nên giá trị rất lớn sẽ bị cắt bớt. Vì cache theo **URL**, một API REST với `/tasks/1`, `/tasks/2`... vẫn có preflight riêng cho mỗi URL lần đầu gặp. Đây là lý do nhiều team chọn tránh hẳn cross-origin (mục 7).

**Preflight không mang credentials.** Request `OPTIONS` không kèm cookie và không có header `Authorization`, vì chính nó đang hỏi xem có được gửi những thứ đó không. Nếu middleware xác thực của bạn chạy trước CORS và trả `401` cho request không có token, mọi preflight đều thất bại. Đây là một trong những lỗi CORS phổ biến nhất.
:::
:::en
The browser checks the preflight response in order:

1. **The status must be 2xx** (usually `204`). A redirected preflight, or a `401`/`404`/`500`, counts as a failure even if the headers are right.
2. **`Access-Control-Allow-Origin`** must match the page's origin (or be `*` if the request carries no credentials).
3. If the real request carries credentials: **`Access-Control-Allow-Credentials: true`**.
4. The **method** in `Access-Control-Request-Method` must be in `Access-Control-Allow-Methods` (the simple methods `GET`, `HEAD`, `POST` are always considered allowed).
5. **Every header** in `Access-Control-Request-Headers` must be in `Access-Control-Allow-Headers` (case-insensitive). A `*` wildcard is accepted without credentials, but per the Fetch standard `*` **doesn't cover `Authorization`**: that header must be listed explicitly.
6. If everything passes, the browser **stores the result in the preflight cache** for `Access-Control-Max-Age` seconds and sends the real request. If any step fails, the real request is **never sent** and `fetch` rejects.

**The preflight cache.** Entries are keyed by the page's origin, the target URL and the credentials mode, for each approved method and header. Without `Max-Age`, the default is only a few seconds; browsers also impose their own cap (Chromium caps it at 2 hours), so very large values get clamped. Because it's keyed by **URL**, a REST API with `/tasks/1`, `/tasks/2`… still gets a separate preflight for each URL the first time. That's one reason many teams avoid cross-origin entirely (section 7).

**Preflights carry no credentials.** The `OPTIONS` request has no cookies and no `Authorization` header, since it's asking whether those may be sent. If your auth middleware runs before CORS and returns `401` for requests without a token, every preflight fails. This is one of the most common CORS bugs.
:::

```mermaid
sequenceDiagram
    participant JS as Page JS on app.com
    participant BR as Browser
    participant API as api.app.com
    JS->>BR: fetch PATCH /tasks/5 with JSON and Authorization
    BR->>BR: not simple, check preflight cache, miss
    BR->>API: OPTIONS /tasks/5, Origin, Request-Method PATCH
    API-->>BR: 204 with Allow-Origin, Allow-Methods, Allow-Headers, Max-Age 600
    BR->>BR: validate, store in preflight cache for 600s
    BR->>API: PATCH /tasks/5 with Authorization and body
    API-->>BR: 200 with Allow-Origin app.com
    BR->>BR: check Allow-Origin on real response
    BR-->>JS: resolve with readable Response
    Note over BR,API: within 600s the next PATCH to this URL skips the OPTIONS
```

:::vi
## 5. Kiểm tra response thật và các header quan trọng

Dù là simple request hay request sau preflight, **response thật cũng phải được kiểm tra**. Thuật toán của trình duyệt:

1. Đọc `Access-Control-Allow-Origin` của response.
2. Nếu request **không** mang credentials: hợp lệ khi giá trị là `*` hoặc đúng bằng origin của trang.
3. Nếu request **có** credentials: giá trị phải **đúng bằng** origin của trang (`*` bị từ chối), **và** `Access-Control-Allow-Credentials` phải là `true`.
4. Hợp lệ thì JavaScript nhận `Response` đọc được. Không hợp lệ thì `fetch` reject với `TypeError` chung chung.

Chú ý bước 4: **JavaScript không bao giờ biết lý do cụ thể**, kể cả status code. Thông báo chi tiết chỉ hiện trong console của DevTools. Đây là chủ ý: nếu JavaScript biết request thất bại vì CORS hay vì `404`, kẻ tấn công có thể dùng sự khác biệt đó để dò xem một URL có tồn tại hay không, ví dụ dò máy trong mạng nội bộ.

Ngay cả khi response được phép, JavaScript chỉ đọc được một số header "an toàn" của response (`Cache-Control`, `Content-Language`, `Content-Length`, `Content-Type`, `Expires`, `Last-Modified`, `Pragma`). Muốn đọc header khác như `X-Total-Count` hay `ETag`, server phải liệt kê trong `Access-Control-Expose-Headers`.

| Header (response) | Dùng ở | Ý nghĩa |
|---|---|---|
| `Access-Control-Allow-Origin` | preflight và response thật | Origin được phép đọc, hoặc `*` (không dùng với credentials) |
| `Access-Control-Allow-Credentials` | preflight và response thật | `true` nếu cho phép cookie và xác thực |
| `Access-Control-Allow-Methods` | preflight | Method được phép |
| `Access-Control-Allow-Headers` | preflight | Header request được phép (`*` không bao phủ `Authorization`) |
| `Access-Control-Max-Age` | preflight | Số giây cache kết quả preflight |
| `Access-Control-Expose-Headers` | response thật | Header response nào JS được đọc thêm |
| `Vary: Origin` | mọi response có CORS động | Báo cho cache rằng response phụ thuộc header `Origin` |

**`mode: 'no-cors'` không phải cách sửa.** Nhiều người thử thêm `mode: 'no-cors'` và thấy lỗi biến mất. Thực tế trình duyệt chỉ cho gửi simple request và trả về một **opaque response**: status `0`, không đọc được body hay header. Lỗi biến mất vì bạn đã tự từ bỏ quyền đọc dữ liệu. Chế độ này chỉ hữu ích cho những việc như gửi beacon không cần đọc kết quả, hoặc để service worker cache tài nguyên.
:::
:::en
## 5. Checking the real response, and the key headers

Whether it's a simple request or one after a preflight, **the real response is also checked**. The browser's algorithm:

1. Read the response's `Access-Control-Allow-Origin`.
2. If the request carries **no** credentials: valid when the value is `*` or exactly the page's origin.
3. If the request **does** carry credentials: the value must be **exactly** the page's origin (`*` is rejected), **and** `Access-Control-Allow-Credentials` must be `true`.
4. If valid, JavaScript gets a readable `Response`. If not, `fetch` rejects with a generic `TypeError`.

Note step 4: **JavaScript never learns the specific reason**, not even the status code. The detailed message only appears in the DevTools console. This is deliberate: if JavaScript could tell a CORS failure from a `404`, an attacker could use the difference to probe whether a URL exists, e.g. scanning machines on an internal network.

Even when the response is allowed, JavaScript can only read a few "safe" response headers (`Cache-Control`, `Content-Language`, `Content-Length`, `Content-Type`, `Expires`, `Last-Modified`, `Pragma`). To read others such as `X-Total-Count` or `ETag`, the server must list them in `Access-Control-Expose-Headers`.

| Header (response) | Used on | Meaning |
|---|---|---|
| `Access-Control-Allow-Origin` | preflight and real response | The origin allowed to read, or `*` (not with credentials) |
| `Access-Control-Allow-Credentials` | preflight and real response | `true` to allow cookies and credentials |
| `Access-Control-Allow-Methods` | preflight | Allowed methods |
| `Access-Control-Allow-Headers` | preflight | Allowed request headers (`*` doesn't cover `Authorization`) |
| `Access-Control-Max-Age` | preflight | Seconds to cache the preflight result |
| `Access-Control-Expose-Headers` | real response | Extra response headers JS may read |
| `Vary: Origin` | any response with dynamic CORS | Tells caches the response depends on the `Origin` header |

**`mode: 'no-cors'` is not a fix.** People try `mode: 'no-cors'` and see the error disappear. What actually happens: the browser only allows simple requests and returns an **opaque response**: status `0`, no readable body or headers. The error goes away because you've given up reading the data. This mode is only useful for things like fire-and-forget beacons, or letting a service worker cache resources.
:::

```mermaid
flowchart TD
    R["Response arrives in the browser"] --> A{"Request has credentials?"}
    A -- "No" --> B{"Allow-Origin is * or equals page origin?"}
    A -- "Yes" --> C{"Allow-Origin equals page origin exactly?"}
    C -- "No, missing or *" --> FAIL["fetch rejects with TypeError, details only in console"]
    C -- "Yes" --> D{"Allow-Credentials is true?"}
    D -- "No" --> FAIL
    D -- "Yes" --> OK["JS gets readable Response"]
    B -- "Yes" --> OK
    B -- "No" --> FAIL
    OK --> E["Only safelisted response headers plus Expose-Headers are visible"]
```

:::vi
## 6. Credentials: cookie và CORS

Mặc định, `fetch` cross-origin **không gửi cookie** (chế độ `credentials: 'same-origin'`). Muốn gửi, client phải bật `credentials: 'include'` (với axios là `withCredentials: true`), và phía server phải đáp ứng đủ:

- `Access-Control-Allow-Credentials: true`, ở cả preflight lẫn response thật;
- `Access-Control-Allow-Origin` là **một origin cụ thể**, **không được là `*`**;
- Trong preflight có credentials, `*` ở `Allow-Methods` và `Allow-Headers` cũng không còn là wildcard mà bị hiểu theo nghĩa đen; phải liệt kê cụ thể.

Vì sao luật chặt như vậy? `*` nghĩa là "mọi trang web". Nếu `*` + credentials được chấp nhận, mọi trang trên Internet có thể gọi API kèm cookie đăng nhập của người dùng và đọc kết quả, tức là quay lại đúng kịch bản tấn công ngân hàng ở mục 2. Bắt buộc ghi origin cụ thể buộc server phải chủ động quyết định tin ai.

**Cookie còn có luật riêng**, độc lập với CORS. CORS chỉ quyết định response có được đọc không; còn cookie có được **gửi kèm** hay không do thuộc tính `SameSite` của cookie quyết định:
- Nếu frontend và API là hai **site** khác nhau, cookie cần `SameSite=None; Secure` mới được gửi kèm request cross-site.
- "Site" khác "origin": site xấp xỉ là scheme cộng tên miền đăng ký được (eTLD+1). `app.com` và `api.app.com` là **khác origin** (cần CORS) nhưng **cùng site** (cookie `SameSite=Lax` vẫn được gửi).
- Nhiều trình duyệt đang hạn chế cookie bên thứ ba, nên đặt API cùng site với frontend (ví dụ `api.app.com` cho `app.com`) là lựa chọn ổn định hơn.

**Nhiều origin được phép.** `Access-Control-Allow-Origin` chỉ chứa được **một** giá trị. Khi cần cho phép nhiều origin, server làm từng bước:
1. Đọc header `Origin` của request.
2. So với một **allowlist** cố định, so sánh chuỗi chính xác (không dùng `includes` hay regex lỏng, vì `https://app.com.evil.com` sẽ lọt qua).
3. Khớp thì trả lại đúng origin đó; không khớp thì không trả header CORS.
4. Luôn thêm `Vary: Origin`. Nếu thiếu, CDN có thể cache response có `Allow-Origin: https://a.com` rồi trả nó cho request từ `https://b.com`, khiến `b.com` bị chặn một cách khó hiểu, hoặc ngược lại.
:::
:::en
## 6. Credentials: cookies and CORS

By default, a cross-origin `fetch` **doesn't send cookies** (the `credentials: 'same-origin'` mode). To send them, the client must set `credentials: 'include'` (in axios, `withCredentials: true`), and the server must provide all of:

- `Access-Control-Allow-Credentials: true`, on both the preflight and the real response;
- `Access-Control-Allow-Origin` set to **one specific origin**, **not `*`**;
- In a credentialed preflight, `*` in `Allow-Methods` and `Allow-Headers` is no longer a wildcard either but taken literally; list them explicitly.

Why so strict? `*` means "every website". If `*` + credentials were accepted, every page on the internet could call the API with the user's session cookie and read the result: exactly the bank attack from section 2. Requiring a specific origin forces the server to decide explicitly whom it trusts.

**Cookies have their own rules**, independent of CORS. CORS only decides whether the response may be read; whether a cookie is **sent** at all is decided by its `SameSite` attribute:
- If the frontend and API are different **sites**, the cookie needs `SameSite=None; Secure` to be sent on cross-site requests.
- "Site" isn't "origin": a site is roughly the scheme plus the registrable domain (eTLD+1). `app.com` and `api.app.com` are **different origins** (CORS needed) but the **same site** (a `SameSite=Lax` cookie is still sent).
- Many browsers are restricting third-party cookies, so hosting the API on the same site as the frontend (e.g. `api.app.com` for `app.com`) is the more robust choice.

**Multiple allowed origins.** `Access-Control-Allow-Origin` can hold only **one** value. To allow several origins, the server does this step by step:
1. Read the request's `Origin` header.
2. Compare it against a fixed **allowlist** using exact string matching (not `includes` or a loose regex, or `https://app.com.evil.com` slips through).
3. On a match, echo that exact origin; otherwise send no CORS headers.
4. Always add `Vary: Origin`. Without it, a CDN may cache a response carrying `Allow-Origin: https://a.com` and serve it to a request from `https://b.com`, so `b.com` gets mysteriously blocked, or vice versa.
:::

:::vi
## 7. Code: cấu hình đúng ở cả hai phía

Phía server với Express và package `cors`. Chú ý thứ tự: middleware CORS đứng **trước** middleware xác thực, để preflight được trả lời mà không cần token.
:::
:::en
## 7. Code: configuring both sides correctly

Server side with Express and the `cors` package. Note the order: the CORS middleware comes **before** the auth middleware, so preflights are answered without a token.
:::

```ts
// server/src/app.ts
import express from 'express'
import cors from 'cors'

const allowlist = (process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean)
// e.g. CORS_ORIGINS=https://app.com,http://localhost:5173

const app = express()

app.use(
  cors({
    origin(origin, callback) {
      // requests without Origin (curl, server-to-server, same-origin GET) are not a CORS concern
      if (!origin || allowlist.includes(origin)) return callback(null, true) // exact match against the list
      return callback(null, false) // no CORS headers -> the browser blocks reading
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Total-Count'],
    maxAge: 600,
  }),
)
// the cors middleware answers OPTIONS preflights and sets Vary: Origin for dynamic origins

app.use(express.json())
app.use(requireAuth) // after CORS: preflights never reach this

declare function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction): void
```

```ts
// client: send cookies to a cross-origin API
const res = await fetch('https://api.app.com/api/me', {
  credentials: 'include',
})
const total = res.headers.get('X-Total-Count') // readable only because it's exposed
```

:::vi
Cách thứ hai, thường gọn hơn: **tránh cross-origin luôn**. Khi dev, dùng proxy của dev server để frontend gọi `/api` cùng origin; dev server chuyển tiếp request sang backend ở phía server, nơi không có SOP. Khi production, cho reverse proxy (Nginx, hoặc rewrite của nền tảng hosting) phục vụ cả frontend lẫn `/api` dưới một domain. Không cross-origin thì không cần CORS, không có preflight, không có độ trễ thêm, và cookie là first-party. Lưu ý: proxy dev và proxy production nên giống nhau, nếu không bạn sẽ chỉ gặp lỗi CORS khi đã deploy (xem [Biến môi trường và cấu hình](#/fullstack/fresher/env-config)).
:::
:::en
A second, often simpler approach: **avoid cross-origin entirely**. In development, use the dev server's proxy so the frontend calls `/api` on the same origin; the dev server forwards the request to the backend on the server side, where there's no SOP. In production, have a reverse proxy (Nginx, or your hosting platform's rewrites) serve both the frontend and `/api` under one domain. No cross-origin means no CORS, no preflight, no extra latency, and first-party cookies. Note: keep the dev and production setups alike, or you'll only see CORS errors after deploying (see [Environment variables and config](#/fullstack/fresher/env-config)).
:::

```ts
// vite.config.ts: during development, /api is forwarded to the backend
import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
```

:::vi
## 8. CORS không phải lớp bảo mật phía server

Đây là hiểu lầm phổ biến nhất, và là điểm người phỏng vấn hay xoáy vào:

- **CORS do trình duyệt thực thi.** Server chỉ gửi header; trình duyệt quyết định có cho JavaScript đọc response hay không. `curl`, Postman, script Python, server khác **bỏ qua CORS hoàn toàn**: chúng không gửi preflight và không đọc header `Access-Control-*`.
- Vì vậy CORS **không bảo vệ API khỏi kẻ tấn công**. Ai cũng gọi được API của bạn ngoài trình duyệt, và tự đặt header `Origin` tùy ý. API vẫn phải có xác thực, phân quyền, rate limit (xem [Bảo mật backend](#/backend/middle/backend-security)).
- CORS bảo vệ **người dùng**: ngăn trang web lạ dùng phiên đăng nhập (cookie) hoặc vị trí mạng của người dùng để đọc dữ liệu của họ. Kẻ tấn công gọi bằng `curl` thì không có cookie của nạn nhân, nên không lấy được gì.
- Server **vẫn xử lý** simple request bị chặn. Sơ đồ dưới cho thấy: một `POST` dạng form từ `evil.com` vẫn tới server, kèm cookie nếu `SameSite` cho phép, và server vẫn thực hiện chuyển tiền; trình duyệt chỉ chặn `evil.com` đọc kết quả. Đó là lý do cần chống CSRF (cookie `SameSite`, CSRF token, kiểm tra header `Origin` ở server), không trông vào CORS.
- `Access-Control-Allow-Origin: *` cho API công khai không dùng cookie (ví dụ API dữ liệu mở, font, ảnh công khai) là hoàn toàn ổn. Nguy hiểm là khi **phản chiếu mọi `Origin`** kèm `Allow-Credentials: true`: mọi trang web đều đọc được dữ liệu của người dùng đã đăng nhập.
:::
:::en
## 8. CORS is not a server-side security layer

This is the most common misconception, and interviewers love to probe it:

- **CORS is enforced by the browser.** The server only sends headers; the browser decides whether JavaScript may read the response. `curl`, Postman, Python scripts and other servers **ignore CORS completely**: they send no preflight and don't read `Access-Control-*` headers.
- So CORS **doesn't protect your API from attackers**. Anyone can call it outside a browser and set any `Origin` header they like. The API still needs authentication, authorization and rate limiting (see [Backend security](#/backend/middle/backend-security)).
- CORS protects **users**: it stops unknown websites from using a user's session (cookies) or network position to read that user's data. An attacker using `curl` doesn't have the victim's cookies, so gets nothing.
- The server **still processes** a blocked simple request. The diagram below shows it: a form-style `POST` from `evil.com` still reaches the server, with cookies if `SameSite` allows, and the server still makes the transfer; the browser only stops `evil.com` from reading the result. That's why you need CSRF defenses (`SameSite` cookies, CSRF tokens, checking the `Origin` header on the server), not CORS.
- `Access-Control-Allow-Origin: *` is perfectly fine for a public API that doesn't use cookies (e.g. an open data API, fonts, public images). The danger is **reflecting any `Origin`** together with `Allow-Credentials: true`: then every website can read logged-in users' data.
:::

```mermaid
sequenceDiagram
    participant E as Script on evil.com
    participant BR as Victim browser
    participant B as bank.com API
    participant C as Attacker with curl
    E->>BR: fetch POST /transfer, form-encoded, credentials include
    BR->>B: simple request, no preflight, cookie sent if SameSite allows
    B->>B: processes the transfer
    B-->>BR: 200 without Allow-Origin for evil.com
    BR-->>E: TypeError, cannot read response
    Note over B: side effect already happened, so CSRF defenses are needed
    C->>B: GET /balance with forged Origin header
    B-->>C: 401, no victim cookie, CORS never involved
```

:::vi
## 9. Lỗi hay gặp

- Dùng `Allow-Origin: *` cùng `credentials: 'include'`: trình duyệt chặn.
- Chỉ cấu hình CORS cho `GET`/`POST` mà quên `OPTIONS`: preflight trả 404, hoặc 401 do middleware xác thực chặn. Preflight không mang cookie hay `Authorization`, nên phải được trả lời trước bước xác thực.
- Server lỗi 500 hoặc proxy/gateway trả trang lỗi không có header CORS: console báo "lỗi CORS" trong khi lỗi thật là 500 hoặc 502. Luôn xem tab Network để thấy status thật.
- Sai một ký tự trong origin: có dấu `/` ở cuối (`https://app.com/`), sai `http`/`https`, thiếu port, hoặc so sánh bằng regex lỏng cho lọt origin giả.
- Thiếu `Vary: Origin` khi trả origin động: CDN cache nhầm và lỗi chỉ xuất hiện "thỉnh thoảng".
- Liệt kê `Allow-Headers: *` rồi gửi `Authorization`: `*` không bao phủ `Authorization`.
- Quên `Expose-Headers` rồi thắc mắc vì sao `res.headers.get('X-Total-Count')` trả `null`.
- Thêm `mode: 'no-cors'` hoặc cài extension "tắt CORS" để "sửa lỗi": chỉ che bug, người dùng thật vẫn bị, hoặc bạn mất luôn dữ liệu.
- Nghĩ rằng thêm header CORS ở **frontend** sẽ giải quyết. Header CORS phải nằm trong **response của server**.
- Bật CORS rộng rãi rồi tưởng thế là API an toàn hoặc không an toàn: CORS không thay thế xác thực.
:::
:::en
## 9. Common mistakes

- Using `Allow-Origin: *` together with `credentials: 'include'`: the browser blocks it.
- Configuring CORS for `GET`/`POST` but forgetting `OPTIONS`: the preflight gets a 404, or a 401 from auth middleware. Preflights carry no cookies or `Authorization`, so they must be answered before authentication.
- A server 500, or a proxy/gateway error page, without CORS headers: the console says "CORS error" while the real problem is a 500 or 502. Always check the Network tab for the real status.
- A one-character origin mismatch: a trailing `/` (`https://app.com/`), `http` vs `https`, a missing port, or a loose regex that lets a fake origin through.
- Missing `Vary: Origin` with dynamic origins: the CDN caches the wrong variant and the error appears "only sometimes".
- Sending `Allow-Headers: *` and then an `Authorization` header: `*` doesn't cover `Authorization`.
- Forgetting `Expose-Headers` and wondering why `res.headers.get('X-Total-Count')` returns `null`.
- Adding `mode: 'no-cors'` or a "disable CORS" extension to "fix" it: that only hides the bug, real users still hit it, or you lose the data entirely.
- Thinking that adding CORS headers on the **frontend** helps. CORS headers belong in the **server's response**.
- Opening CORS widely and believing that makes the API secure or insecure: CORS doesn't replace authentication.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. CORS là gì, vì sao cần nó? / What is CORS and why do we need it?</summary>

:::vi
Trình duyệt có same-origin policy: JavaScript ở origin này không đọc được response từ origin khác. Lý do là trình duyệt tự gắn cookie của trang đích vào request, nên nếu không chặn thì một trang độc hại có thể gọi API ngân hàng bằng phiên đăng nhập của người dùng và đọc dữ liệu. CORS là cơ chế để server cho phép có kiểm soát một số origin được đọc response, bằng các header như `Access-Control-Allow-Origin`. Origin gồm scheme, host và port; khác bất kỳ phần nào là cross-origin.
:::
:::en
Browsers have the same-origin policy: JavaScript from one origin can't read responses from another. The reason is that the browser attaches the target site's cookies to requests, so without that block a malicious page could call a bank API with the user's session and read the data. CORS lets a server allow specific origins to read responses in a controlled way, via headers like `Access-Control-Allow-Origin`. An origin is scheme, host and port; any difference makes it cross-origin.
:::

</details>

<details>
<summary>Q2. Preflight request là gì, khi nào xảy ra? / What is a preflight request and when does it happen?</summary>

:::vi
Preflight là request `OPTIONS` mà trình duyệt tự gửi trước request thật, mô tả method và header sắp dùng qua `Access-Control-Request-Method` và `Access-Control-Request-Headers`. Nó xảy ra khi request cross-origin không phải simple: method ngoài `GET`, `HEAD`, `POST`; `Content-Type` ngoài ba giá trị form, multipart và text/plain, ví dụ `application/json`; hoặc có header không an toàn như `Authorization` hay header tùy chỉnh. Lý do là những request này trước đây trang web không gửi được sang origin khác, nên trình duyệt phải hỏi server trước. Response preflight phải có status 2xx và các header `Allow-Origin`, `Allow-Methods`, `Allow-Headers` phù hợp thì request thật mới được gửi. `Access-Control-Max-Age` cho phép cache kết quả theo URL, có giới hạn trần tùy trình duyệt.
:::
:::en
A preflight is an `OPTIONS` request the browser sends automatically before the real request, describing the method and headers via `Access-Control-Request-Method` and `Access-Control-Request-Headers`. It happens when a cross-origin request isn't simple: a method other than `GET`, `HEAD`, `POST`; a `Content-Type` other than the form, multipart and text/plain values, e.g. `application/json`; or an unsafe header like `Authorization` or a custom header. The reason is that pages couldn't send such requests cross-origin before, so the browser must ask the server first. The preflight response needs a 2xx status and suitable `Allow-Origin`, `Allow-Methods` and `Allow-Headers` headers before the real request is sent. `Access-Control-Max-Age` lets the result be cached per URL, up to a browser-specific cap.
:::

</details>

<details>
<summary>Q3. Gọi API bằng Postman được nhưng trình duyệt báo lỗi CORS. Vì sao, sửa thế nào? / The API works in Postman but the browser shows a CORS error. Why, and how do you fix it?</summary>

:::vi
Vì CORS do trình duyệt thực thi, Postman không áp dụng same-origin policy và không gửi preflight. Trước tiên tôi xem tab Network: request nào thất bại, preflight hay request thật, và status thật là gì, vì một lỗi 500 hay 401 không có header CORS cũng hiện thành lỗi CORS. Cách sửa là ở server: trả header CORS cho đúng origin của frontend, trả lời preflight `OPTIONS` trước middleware xác thực, liệt kê đủ method và header, nếu dùng cookie thì bật `Allow-Credentials` và không dùng `*`. Hoặc tránh cross-origin bằng proxy để frontend và API chung một origin.
:::
:::en
Because CORS is enforced by the browser; Postman doesn't apply the same-origin policy or send preflights. First I check the Network tab: which request failed, the preflight or the real one, and what the real status is, since a 500 or 401 without CORS headers also shows up as a CORS error. The fix is on the server: return CORS headers for the frontend's exact origin, answer the `OPTIONS` preflight before auth middleware, list all methods and headers, and if cookies are used, enable `Allow-Credentials` and don't use `*`. Or avoid cross-origin with a proxy so the frontend and API share one origin.
:::

</details>

<details>
<summary>Q4. CORS có bảo vệ API khỏi bị gọi trái phép không? / Does CORS protect an API from unauthorized calls?</summary>

:::vi
Không. CORS chỉ là chỉ dẫn cho trình duyệt; bất kỳ client nào ngoài trình duyệt như `curl` hay script đều bỏ qua nó và có thể giả header `Origin`. Ngay cả trong trình duyệt, simple request bị chặn vẫn đến được server và được xử lý, chỉ là JS không đọc được response, nên một POST dạng form vẫn có thể gây tác dụng phụ. CORS bảo vệ người dùng khỏi việc trang lạ đọc dữ liệu bằng phiên của họ. Bảo vệ API phải dựa vào xác thực, phân quyền, rate limit và chống CSRF.
:::
:::en
No. CORS is just an instruction to the browser; any non-browser client like `curl` or a script ignores it and can forge the `Origin` header. Even in the browser, a blocked simple request still reaches the server and gets processed; JS just can't read the response, so a form-style POST can still cause side effects. CORS protects users from foreign pages reading data with their session. Protecting the API relies on authentication, authorization, rate limiting and CSRF defenses.
:::

</details>

<details>
<summary>Q5. Vì sao không dùng được `Access-Control-Allow-Origin: *` khi gửi cookie? / Why can't you use `Access-Control-Allow-Origin: *` with cookies?</summary>

:::vi
Vì nếu cho phép thì mọi trang web trên Internet đều có thể gọi API kèm cookie đăng nhập của người dùng và đọc được kết quả, tức là vô hiệu hóa same-origin policy. Trình duyệt bắt buộc khi có credentials thì `Allow-Origin` phải đúng bằng origin của trang và `Allow-Credentials` phải là `true`. Nếu cần nhiều origin, server so `Origin` chính xác với allowlist rồi trả lại đúng origin đó kèm `Vary: Origin` để cache không trả nhầm. Không được phản chiếu mọi origin một cách mù quáng vì như vậy cũng nguy hiểm như dùng `*`.
:::
:::en
Because then every website on the internet could call the API with the user's session cookie and read the result, which defeats the same-origin policy. With credentials, browsers require `Allow-Origin` to equal the page's origin exactly and `Allow-Credentials` to be `true`. For multiple origins, the server matches `Origin` exactly against an allowlist and echoes that origin with `Vary: Origin` so caches don't mix them up. Blindly reflecting any origin is just as dangerous as `*`.
:::

</details>

<details>
<summary>Q6. Thêm `mode: 'no-cors'` thì hết lỗi. Vậy đã sửa xong chưa? / Adding `mode: 'no-cors'` makes the error go away. Is it fixed?</summary>

:::vi
Chưa. Với `no-cors`, trình duyệt chỉ cho gửi simple request và trả về opaque response có status 0, không đọc được body hay header. Lỗi biến mất vì code đã từ bỏ việc đọc dữ liệu, nên mọi xử lý dựa trên response sẽ hỏng âm thầm. Chế độ này chỉ hợp với request kiểu gửi đi không cần kết quả hoặc để service worker cache tài nguyên. Cách sửa thật là cấu hình CORS đúng ở server hoặc dùng proxy cùng origin.
:::
:::en
No. With `no-cors`, the browser only allows simple requests and returns an opaque response with status 0 and no readable body or headers. The error disappears because the code gave up reading the data, so anything depending on the response silently breaks. The mode only suits fire-and-forget requests or letting a service worker cache resources. The real fix is configuring CORS correctly on the server or using a same-origin proxy.
:::

</details>

:::vi
## 11. Tóm tắt

- Origin = scheme + host + port; khác bất kỳ phần nào là cross-origin.
- Same-origin policy chặn JS **đọc** response cross-origin vì trình duyệt tự gắn cookie; CORS là cách server nới lỏng có kiểm soát.
- Trình duyệt tự quyết định: simple request (method, header, Content-Type giống form HTML) gửi thẳng; còn lại cần preflight `OPTIONS` với status 2xx và header phù hợp, kết quả được cache theo URL trong `Max-Age`.
- Response thật cũng được kiểm tra; thất bại thì JS chỉ nhận `TypeError` không chi tiết. Header response ngoài danh sách an toàn cần `Expose-Headers`.
- Cookie cross-origin cần `credentials: 'include'`, `Allow-Credentials: true`, origin cụ thể (không `*`), `Vary: Origin`, và thuộc tính `SameSite` phù hợp.
- CORS do trình duyệt thực thi, không phải lớp bảo mật của server; simple request bị chặn vẫn được xử lý. Vẫn cần xác thực, phân quyền và chống CSRF.
- Cách gọn nhất thường là cho frontend và API chung origin qua proxy.
:::
:::en
## 11. Summary

- Origin = scheme + host + port; any difference makes it cross-origin.
- The same-origin policy blocks JS from **reading** cross-origin responses because browsers attach cookies automatically; CORS lets the server relax it in a controlled way.
- The browser decides: simple requests (method, headers and Content-Type like an HTML form) go straight out; others need an `OPTIONS` preflight with a 2xx status and suitable headers, cached per URL for `Max-Age`.
- The real response is checked too; on failure JS only gets an uninformative `TypeError`. Response headers outside the safe list need `Expose-Headers`.
- Cross-origin cookies need `credentials: 'include'`, `Allow-Credentials: true`, a specific origin (no `*`), `Vary: Origin`, and suitable `SameSite` attributes.
- CORS is enforced by the browser and isn't a server-side security layer; blocked simple requests are still processed. You still need authentication, authorization and CSRF defenses.
- The simplest fix is often to serve the frontend and API from one origin via a proxy.
:::
