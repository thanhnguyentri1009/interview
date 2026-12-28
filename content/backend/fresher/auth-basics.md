---
title_vi: Authentication vs authorization, session vs token
title_en: Authentication vs authorization, sessions vs tokens
summary_vi: Bạn là ai và bạn được làm gì là hai câu hỏi khác nhau. Bài này phân biệt authentication và authorization, mổ xẻ cách cookie, session và token thực sự chạy qua từng request trên HTTP stateless, cơ chế của CSRF, session fixation và SameSite, chuỗi middleware kiểm tra quyền, và các mô hình phân quyền cơ bản.
summary_en: Who you are and what you may do are different questions. This separates authentication from authorization, takes apart how cookies, sessions and tokens actually travel through each request over stateless HTTP, the mechanics of CSRF, session fixation and SameSite, the permission-checking middleware chain, and basic authorization models.
tags: auth, security, session, jwt, cookie, backend, interview
---

:::vi
## 1. Hai câu hỏi khác nhau

- **Authentication (xác thực, viết tắt AuthN):** *Bạn là ai?* Hệ thống kiểm tra danh tính, thường qua mật khẩu, mã OTP, vân tay, tài khoản Google.
- **Authorization (phân quyền, viết tắt AuthZ):** *Bạn được làm gì?* Khi đã biết bạn là ai, hệ thống kiểm tra bạn có quyền xem đơn hàng này, xóa bài viết kia hay không.

Ví dụ đời thường: ở sân bay, quầy check-in kiểm tra hộ chiếu (authentication); thẻ lên máy bay quyết định bạn được vào khu nào, ngồi ghế nào (authorization). Authentication luôn diễn ra trước, vì không biết bạn là ai thì không thể quyết định bạn được làm gì.

Thực tế, authentication thường chỉ xảy ra **một lần** lúc đăng nhập (kiểm tra mật khẩu là việc tốn kém), sau đó server cấp một **bằng chứng** để các request sau chứng minh "tôi chính là người vừa đăng nhập". Còn authorization xảy ra ở **mọi request**, với từng hành động và từng tài nguyên cụ thể.

Trên HTTP, hai khái niệm này gắn với hai status code: **`401 Unauthorized`** nghĩa là chưa xác thực được (thiếu, sai hoặc hết hạn bằng chứng đăng nhập), còn **`403 Forbidden`** nghĩa là đã biết bạn là ai nhưng bạn không có quyền. Tên `401 Unauthorized` là một sự đặt tên nhầm lịch sử: ý nghĩa thực của nó là "unauthenticated". Xem thêm bài [HTTP cơ bản](#/backend/fresher/http-basics).
:::
:::en
## 1. Two different questions

- **Authentication (AuthN):** *Who are you?* The system verifies identity, usually with a password, an OTP code, a fingerprint or a Google account.
- **Authorization (AuthZ):** *What are you allowed to do?* Once it knows who you are, the system checks whether you may view this order or delete that post.

Everyday analogy: at the airport, check-in verifies your passport (authentication); your boarding pass decides which areas you can enter and which seat is yours (authorization). Authentication always comes first, since you can't decide what someone may do without knowing who they are.

In practice, authentication usually happens **once**, at login (checking a password is expensive), after which the server issues a **credential** so later requests can prove "I'm the person who just logged in". Authorization, on the other hand, happens on **every request**, for each specific action and resource.

Over HTTP these map to two status codes: **`401 Unauthorized`** means not authenticated (missing, bad or expired credentials), while **`403 Forbidden`** means we know who you are but you lack permission. The name `401 Unauthorized` is a historical misnomer: what it really means is "unauthenticated". See [HTTP basics](#/backend/fresher/http-basics).
:::

:::vi
## 2. Bài toán: HTTP không nhớ gì cả

HTTP là **stateless**: mỗi request độc lập, server xử lý xong là quên. Thậm chí hai request liên tiếp của cùng một người có thể đi qua hai kết nối TCP khác nhau, tới hai server khác nhau phía sau load balancer. Không có khái niệm "kết nối này là của user An" ở tầng giao thức.

Hãy xem server nhìn thấy gì. Sau khi bạn gửi đúng mật khẩu ở `POST /login`, request tiếp theo đến như sau:

```
GET /profile HTTP/1.1
Host: shop.example
Accept: application/json
```

Không có gì trong đó nói rằng bạn vừa đăng nhập. Gửi lại mật khẩu ở mọi request thì vừa nguy hiểm (mật khẩu đi qua mạng và nằm trong bộ nhớ liên tục) vừa chậm (mỗi lần phải chạy hàm hash mật khẩu tốn hàng trăm mili-giây, xem [Lưu mật khẩu an toàn](#/backend/fresher/password-hashing)).

Giải pháp: sau khi đăng nhập thành công, server cấp cho client một **bằng chứng** (credential) để gửi kèm các request sau. Bằng chứng này phải có hai tính chất: **không đoán được** và **không giả mạo được**. Có hai cách tiếp cận chính, khác nhau ở chỗ *thông tin "ai đang đăng nhập" nằm ở đâu*:
1. **Session:** thông tin nằm ở **server** (session store). Client chỉ giữ một **session ID** ngẫu nhiên, giống tấm vé gửi xe: tấm vé tự nó không có giá trị, nó chỉ là chìa khóa để tra sổ của bãi xe.
2. **Token:** thông tin nằm **trong chính token** (phổ biến nhất là **JWT**), có chữ ký để không ai sửa được. Giống hộ chiếu: tự mang đủ thông tin, ai có cách kiểm tra con dấu thì tin được mà không cần gọi về cơ quan cấp.
:::
:::en
## 2. The problem: HTTP remembers nothing

HTTP is **stateless**: each request stands alone, and the server forgets it once it's handled. Two consecutive requests from the same person may even arrive on two different TCP connections, at two different servers behind a load balancer. The protocol has no notion of "this connection belongs to user An".

Look at what the server sees. After you send the right password to `POST /login`, the next request arrives like this (see the block above): nothing in it says you just logged in. Resending the password on every request would be dangerous (the password constantly crosses the network and sits in memory) and slow (each time the server must run a password hash costing hundreds of milliseconds, see [Storing passwords safely](#/backend/fresher/password-hashing)).

The solution: after a successful login, the server gives the client a **credential** to attach to later requests. It must have two properties: **unguessable** and **unforgeable**. There are two main approaches, differing in *where the "who is logged in" information lives*:
1. **Session:** the information lives on the **server** (a session store). The client only holds a random **session ID**, like a parking ticket: worthless by itself, just a key for looking up the parking lot's ledger.
2. **Token:** the information lives **inside the token** (most commonly a **JWT**), signed so nobody can alter it. Like a passport: it carries everything, and anyone who can verify the stamp can trust it without calling the issuing office.
:::

:::vi
## 3. Cookie hoạt động thế nào bên dưới

Trước khi đi vào session, cần hiểu **cookie**, vì đây là cách vận chuyển bằng chứng phổ biến nhất trên web. Cookie đơn giản là một cặp `tên=giá trị` mà server yêu cầu trình duyệt lưu lại và tự động gửi lại về sau.

Cơ chế từng bước:
1. Server trả về response có header `Set-Cookie: sid=abc123; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`.
2. Trình duyệt lưu cookie vào **cookie jar** (kho cookie) của nó, gắn với domain đã trả về (`shop.example`), kèm các thuộc tính và thời điểm hết hạn.
3. Mỗi khi trình duyệt chuẩn bị gửi **bất kỳ** request nào, nó duyệt cookie jar và chọn ra các cookie thỏa điều kiện: domain khớp, path khớp, chưa hết hạn, nếu có `Secure` thì request phải là HTTPS, và điều kiện `SameSite` (xem mục 7) cho phép.
4. Các cookie được chọn được ghép vào **một** header: `Cookie: sid=abc123; theme=dark`. Chỉ có tên và giá trị được gửi, các thuộc tính thì không.
5. Server đọc header `Cookie`, tách ra từng cặp.

Điểm mấu chốt ở bước 3: việc gửi cookie là **tự động**, code JavaScript của trang không cần làm gì. Đây vừa là ưu điểm (tiện, JS không cần chạm vào bằng chứng) vừa là gốc rễ của tấn công CSRF (trang khác cũng có thể khiến trình duyệt gửi request kèm cookie của bạn).

Ý nghĩa các thuộc tính quan trọng:
- **`HttpOnly`:** `document.cookie` không đọc được cookie này. Nếu trang bị XSS (kẻ tấn công chèn được script), script đó cũng không lấy được session ID để mang đi nơi khác.
- **`Secure`:** chỉ gửi qua HTTPS, để bằng chứng không bị nghe lén trên mạng.
- **`SameSite`:** kiểm soát việc gửi cookie khi request xuất phát từ site khác.
- **`Max-Age` / `Expires`:** thời hạn. Không có hai thuộc tính này thì cookie là **session cookie** của trình duyệt, thường mất khi đóng trình duyệt (dù một số trình duyệt khôi phục lại khi mở phiên cũ).
- **`Domain`:** nếu đặt `Domain=example.com` thì cookie được gửi cho cả các subdomain. Không đặt thì chỉ gửi đúng host đã trả về, an toàn hơn.
:::
:::en
## 3. How cookies work underneath

Before sessions, we need to understand **cookies**, since they're the most common way to carry credentials on the web. A cookie is simply a `name=value` pair that the server asks the browser to store and send back automatically later.

Step by step:
1. The server responds with a header `Set-Cookie: sid=abc123; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`.
2. The browser stores the cookie in its **cookie jar**, tied to the domain that sent it (`shop.example`), along with its attributes and expiry time.
3. Every time the browser is about to send **any** request, it scans the cookie jar and selects cookies that qualify: matching domain, matching path, not expired, HTTPS if the cookie is `Secure`, and allowed by the `SameSite` rule (see section 7).
4. The selected cookies are joined into **one** header: `Cookie: sid=abc123; theme=dark`. Only names and values are sent, never the attributes.
5. The server reads the `Cookie` header and splits it into pairs.

The crux is step 3: sending cookies is **automatic**; the page's JavaScript does nothing. That's both an advantage (convenient, JS never touches the credential) and the root of CSRF attacks (another site can make the browser send a request carrying your cookie).

What the key attributes mean:
- **`HttpOnly`:** `document.cookie` can't read this cookie. If the page has an XSS bug (an attacker manages to inject script), that script still can't grab the session ID and take it elsewhere.
- **`Secure`:** sent only over HTTPS, so the credential can't be sniffed on the network.
- **`SameSite`:** controls sending the cookie when a request originates from another site.
- **`Max-Age` / `Expires`:** lifetime. Without them the cookie is a browser **session cookie**, usually dropped when the browser closes (though some browsers restore it when reopening the previous session).
- **`Domain`:** setting `Domain=example.com` sends the cookie to all subdomains too. Leaving it out sends it only to the exact host that set it, which is safer.
:::

:::vi
## 4. Session-based authentication, từng bước

Sơ đồ dưới đây cho thấy toàn bộ vòng đời một session: đăng nhập, dùng, rồi đăng xuất.

1. Client gửi `POST /login` với email và mật khẩu.
2. Server tìm user theo email, so mật khẩu với hash trong database.
3. Server sinh một **session ID** bằng bộ sinh số ngẫu nhiên an toàn mật mã (CSPRNG), đủ dài (thường 128 bit ngẫu nhiên trở lên) để không thể đoán hay dò. **Không** dùng `Math.random()`, ID tuần tự hay hash của user ID, vì những thứ đó đoán được.
4. Server lưu `sessionId → { userId, role, createdAt }` vào **session store** (bộ nhớ, Redis, hoặc bảng trong database), kèm thời gian hết hạn.
5. Server trả `Set-Cookie: sid=<sessionId>; HttpOnly; Secure; SameSite=Lax`.
6. Các request sau, trình duyệt tự gửi `Cookie: sid=<sessionId>`.
7. Middleware session đọc `sid`, tra store. Có dữ liệu thì gắn vào request (`req.session.userId`); không có (hết hạn, bị xóa, ID bịa) thì coi như chưa đăng nhập.
8. Logout: server **xóa bản ghi trong store** và yêu cầu trình duyệt xóa cookie. Kể cả khi ai đó còn giữ bản sao cookie cũ, nó trỏ tới một bản ghi không còn tồn tại, nên vô dụng.

Một chi tiết hay gặp: thư viện như `express-session` còn **ký** giá trị cookie bằng một secret (cookie có dạng `s:<id>.<chữ ký>`). Chữ ký giúp server loại bỏ ngay các cookie bị sửa mà không cần tra store. Nhưng bảo mật chính vẫn đến từ việc ID ngẫu nhiên và dữ liệu nằm ở server.
:::
:::en
## 4. Session-based authentication, step by step

The diagram below shows a session's whole life: login, use, then logout.

1. The client sends `POST /login` with email and password.
2. The server finds the user by email and checks the password against the hash in the database.
3. The server generates a **session ID** with a cryptographically secure random number generator (CSPRNG), long enough (typically 128 random bits or more) that it can't be guessed or brute-forced. **Don't** use `Math.random()`, sequential IDs or a hash of the user ID: those are predictable.
4. The server stores `sessionId → { userId, role, createdAt }` in a **session store** (memory, Redis or a database table) with an expiry.
5. The server responds with `Set-Cookie: sid=<sessionId>; HttpOnly; Secure; SameSite=Lax`.
6. On later requests, the browser automatically sends `Cookie: sid=<sessionId>`.
7. The session middleware reads `sid` and looks it up. If found, it attaches the data to the request (`req.session.userId`); if not (expired, deleted, made-up ID), the request is treated as anonymous.
8. Logout: the server **deletes the store record** and tells the browser to clear the cookie. Even if someone kept a copy of the old cookie, it points at a record that no longer exists, so it's useless.

A common detail: libraries like `express-session` also **sign** the cookie value with a secret (the cookie looks like `s:<id>.<signature>`). The signature lets the server reject tampered cookies without a store lookup. But the real security still comes from the ID being random and the data living on the server.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant R as "Session store (Redis)"
    participant D as Database
    B->>S: POST /login with email and password
    S->>D: find user by email
    D-->>S: user row with password_hash
    S->>S: verify password, generate random sid
    S->>R: SET sess-k9X2 to userId 42 with TTL
    S-->>B: 200 plus Set-Cookie sid=k9X2 HttpOnly
    B->>S: GET /orders with Cookie sid=k9X2
    S->>R: GET sess-k9X2
    R-->>S: userId 42, role user
    S-->>B: 200 orders of user 42
    B->>S: POST /logout with Cookie sid=k9X2
    S->>R: DEL sess-k9X2
    S-->>B: 204 plus clear cookie
    B->>S: GET /orders with old cookie copy
    S->>R: GET sess-k9X2
    R-->>S: not found
    S-->>B: 401 Unauthorized
```

:::vi
Trạng thái của session store qua từng thời điểm:

| Thời điểm | Sự kiện | Session store | Kết quả request |
|---|---|---|---|
| t0 | Chưa đăng nhập | trống | `GET /orders` → 401 |
| t1 | Đăng nhập điện thoại | `k9X2 → user 42` | 200, nhận cookie `k9X2` |
| t2 | Đăng nhập laptop | `k9X2 → 42`, `p7Lq → 42` | 200, nhận cookie `p7Lq` |
| t3 | Admin khóa user 42, xóa mọi session của 42 | trống | cả hai thiết bị → 401 ngay ở request kế tiếp |

Dòng t3 cho thấy ưu điểm lớn nhất: **server kiểm soát hoàn toàn**. "Đăng xuất khỏi mọi thiết bị" hay khóa tài khoản có hiệu lực **ngay lập tức** (để làm được việc này, store cần thêm một chỉ mục `userId → danh sách sid`). Nhược điểm: mỗi request tốn một lượt tra store (với Redis thường chỉ khoảng dưới một mili-giây trong cùng mạng nội bộ, nhưng vẫn là một phụ thuộc). Khi có nhiều server sau load balancer, store **phải dùng chung**: nếu lưu trong RAM của từng server, request đến server A thì thấy session, đến server B thì không, người dùng bị "đăng xuất" ngẫu nhiên.
:::
:::en
The session store's state over time:

| Time | Event | Session store | Request result |
|---|---|---|---|
| t0 | Not logged in | empty | `GET /orders` → 401 |
| t1 | Log in on phone | `k9X2 → user 42` | 200, cookie `k9X2` issued |
| t2 | Log in on laptop | `k9X2 → 42`, `p7Lq → 42` | 200, cookie `p7Lq` issued |
| t3 | Admin locks user 42, deletes all of 42's sessions | empty | both devices → 401 on their next request |

Row t3 shows the biggest advantage: **the server is fully in control**. "Sign out of all devices" or locking an account takes effect **immediately** (to do this, the store also needs an index `userId → list of sids`). The downside: each request costs a store lookup (with Redis on the same internal network, typically well under a millisecond, but still a dependency). With several servers behind a load balancer, the store **must be shared**: if it lives in each server's RAM, a request hitting server A sees the session, one hitting server B doesn't, and users get "logged out" at random.
:::

:::vi
## 5. Token-based authentication (JWT), từng bước

JWT (JSON Web Token) gồm ba phần nối bằng dấu chấm: `header.payload.signature`. Header và payload là JSON được mã hóa **Base64URL** (chỉ là encoding, ai cũng giải được). Signature là chữ ký trên hai phần đầu.

Luồng cấp và kiểm tra:
1. Client đăng nhập, server kiểm tra mật khẩu như trên.
2. Server dựng payload, ví dụ `{ "sub": "42", "role": "user", "exp": 1767000000 }` (`exp` là thời điểm hết hạn tính bằng giây Unix).
3. Server tính `signature = HMAC-SHA256(secret, base64url(header) + "." + base64url(payload))` với thuật toán HS256, hoặc ký bằng private key với RS256/ES256.
4. Client lưu token, gửi kèm mỗi request, thường qua `Authorization: Bearer <token>` (hoặc trong cookie).
5. Mỗi request, server **tính lại** chữ ký từ header và payload nhận được, rồi so với chữ ký đi kèm. Khớp nghĩa là token do chính server (người có secret) tạo ra và **không bị sửa một byte nào**. Nếu kẻ tấn công đổi `"role": "user"` thành `"admin"`, payload thay đổi nên chữ ký tính lại không khớp nữa, mà họ không có secret để ký lại.
6. Server kiểm tra `exp` (và các claim khác như `iss`, `aud` nếu dùng), rồi tin `sub` là user ID. **Không cần tra database hay store**.

Điều cực kỳ quan trọng: JWT thông thường chỉ được **ký**, **không được mã hóa**. Ai có token cũng đọc được payload. Vì vậy **không bao giờ** đặt mật khẩu hay dữ liệu nhạy cảm vào JWT. Ngoài ra server phải **cố định thuật toán được chấp nhận** khi verify, không tin trường `alg` trong header của token, nếu không có thể bị tấn công kiểu `alg: none`.
:::
:::en
## 5. Token-based authentication (JWT), step by step

A JWT (JSON Web Token) has three parts joined by dots: `header.payload.signature`. Header and payload are JSON encoded as **Base64URL** (just an encoding, anyone can decode it). The signature is computed over the first two parts.

Issuing and verifying:
1. The client logs in; the server checks the password as before.
2. The server builds a payload, e.g. `{ "sub": "42", "role": "user", "exp": 1767000000 }` (`exp` is the expiry time in Unix seconds).
3. The server computes `signature = HMAC-SHA256(secret, base64url(header) + "." + base64url(payload))` for HS256, or signs with a private key for RS256/ES256.
4. The client stores the token and sends it with every request, usually as `Authorization: Bearer <token>` (or in a cookie).
5. On each request, the server **recomputes** the signature from the received header and payload and compares it with the attached one. A match means the token was created by the server (whoever holds the secret) and **not a single byte was changed**. If an attacker changes `"role": "user"` to `"admin"`, the payload changes, so the recomputed signature no longer matches, and they lack the secret to re-sign it.
6. The server checks `exp` (and other claims like `iss`, `aud` if used), then trusts `sub` as the user ID. **No database or store lookup needed.**

Crucially: a regular JWT is only **signed**, **not encrypted**. Anyone holding it can read the payload. So **never** put passwords or sensitive data in a JWT. The server must also **pin the accepted algorithm** when verifying rather than trusting the token's own `alg` header field, or it may fall to attacks like `alg: none`.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant A as "API server"
    participant D as Database
    C->>A: POST /login with email and password
    A->>D: find user, verify password
    A->>A: build payload sub 42 exp, sign with secret
    A-->>C: 200 with token header.payload.signature
    C->>A: GET /orders with Authorization Bearer token
    A->>A: recompute signature, compare, check exp
    A-->>C: 200 orders of user 42
    C->>A: GET /orders with tampered payload role admin
    A->>A: recomputed signature does not match
    A-->>C: 401 Unauthorized
```

:::vi
**Cái giá của stateless: khó thu hồi.** Vì server không lưu gì, nó không có chỗ nào để "xóa" một token. Xét timeline với access token hạn 15 phút:

| Thời điểm | Sự kiện | Token cũ còn dùng được? |
|---|---|---|
| 10:00 | Đăng nhập, cấp token `exp = 10:15` | Có |
| 10:05 | User bấm đăng xuất, client xóa token khỏi bộ nhớ | Có, nếu ai đó đã sao chép được nó |
| 10:07 | Admin khóa tài khoản | Vẫn có: chữ ký vẫn hợp lệ |
| 10:15 | Token hết hạn | Không |

Cửa sổ rủi ro chính là thời hạn của token. Muốn chặn ngay thì phải có **danh sách đen** (lưu ID của token bị thu hồi, claim `jti`) hoặc kiểm tra trạng thái user trong database, nhưng như vậy lại quay về việc tra store ở mỗi request. Cách phổ biến là dùng **access token ngắn hạn** (vài phút) kèm **refresh token** dài hạn được lưu ở server và có thể thu hồi: thu hồi refresh token thì tối đa vài phút sau người dùng mất quyền. Chi tiết về refresh token và OAuth 2.0 có trong bài [JWT và OAuth 2.0](#/backend/junior/jwt-oauth).
:::
:::en
**The price of statelessness: revocation is hard.** Since the server stores nothing, there's nowhere to "delete" a token. Consider a timeline with a 15-minute access token:

| Time | Event | Old token still usable? |
|---|---|---|
| 10:00 | Log in, token issued with `exp = 10:15` | Yes |
| 10:05 | User clicks logout, client deletes the token from memory | Yes, if someone already copied it |
| 10:07 | Admin locks the account | Still yes: the signature is still valid |
| 10:15 | Token expires | No |

The risk window is the token's lifetime. To block immediately you need a **denylist** (storing IDs of revoked tokens, the `jti` claim) or a user-status check in the database, which brings back a lookup per request. The common approach is a **short-lived access token** (minutes) plus a long-lived **refresh token** stored server-side and revocable: revoke the refresh token and the user loses access within minutes at most. Refresh tokens and OAuth 2.0 are covered in [JWT and OAuth 2.0](#/backend/junior/jwt-oauth).
:::

| Tiêu chí / Aspect | Session | Token (JWT) |
|---|---|---|
| Trạng thái lưu ở đâu / Where state lives | Server (session store) | Trong token, phía client / In the token, client-side |
| Mỗi request / Per request | Tra session store / Store lookup | Tính lại chữ ký / Recompute the signature |
| Thu hồi, đăng xuất / Revocation, logout | Ngay lập tức: xóa session / Immediate: delete the session | Chờ hết hạn hoặc denylist / Wait for expiry or a denylist |
| Scale nhiều server / Multiple servers | Cần store dùng chung (Redis) / Needs a shared store | Chỉ cần chia sẻ key verify / Only the verification key is shared |
| Nội dung lộ ra client / What the client sees | Chỉ ID ngẫu nhiên / Only a random ID | Toàn bộ payload (đọc được) / The whole (readable) payload |
| Hợp với / Good for | Web app cùng domain / Same-domain web apps | Mobile, API, service-to-service |

:::vi
## 6. Cookie và token không đối lập nhau

Một nhầm lẫn rất phổ biến là đặt "cookie vs token" thành hai lựa chọn. Thực ra đây là hai trục khác nhau:
- **Loại bằng chứng:** session ID (tham chiếu tới dữ liệu ở server) hay token tự chứa (JWT).
- **Cách vận chuyển và lưu trữ phía client:** cookie (trình duyệt tự gửi) hay header `Authorization` (code client tự gắn, token lưu trong bộ nhớ JS hoặc `localStorage`).

Bạn hoàn toàn có thể đặt JWT trong cookie `HttpOnly`. Lựa chọn nơi lưu là đánh đổi giữa hai loại tấn công:
- **`localStorage` / bộ nhớ JS:** mọi script chạy trên trang đọc được. Có lỗ hổng XSS là token bị gửi về máy kẻ tấn công và dùng được ở bất cứ đâu cho tới khi hết hạn. Đổi lại, trình duyệt không tự gửi nên không bị CSRF.
- **Cookie `HttpOnly`:** script không đọc được, nên XSS không lấy cắp được bằng chứng (dù vẫn có thể gửi request *từ chính trang đó* trong lúc người dùng mở trang). Đổi lại, vì tự động gửi nên phải chống CSRF.

Với web app, cookie `HttpOnly; Secure; SameSite` thường là lựa chọn an toàn hơn, vì CSRF có cách phòng thủ rõ ràng còn XSS khó loại bỏ hoàn toàn. Mobile app không có cookie jar kiểu trình duyệt, nên thường gửi token qua header và lưu trong kho bảo mật của hệ điều hành.
:::
:::en
## 6. Cookies and tokens aren't opposites

A very common confusion is framing "cookies vs tokens" as two options. They're actually two different axes:
- **Kind of credential:** a session ID (a reference to server-side data) or a self-contained token (JWT).
- **How the client carries and stores it:** a cookie (sent automatically by the browser) or the `Authorization` header (attached by client code, token kept in JS memory or `localStorage`).

You can absolutely put a JWT in an `HttpOnly` cookie. Where you store it is a trade-off between two kinds of attack:
- **`localStorage` / JS memory:** any script on the page can read it. An XSS hole means the token gets shipped to the attacker and is usable anywhere until it expires. On the other hand, the browser doesn't send it automatically, so CSRF doesn't apply.
- **`HttpOnly` cookie:** scripts can't read it, so XSS can't steal the credential (though it can still send requests *from that page* while the user has it open). On the other hand, since it's sent automatically, you must defend against CSRF.

For web apps, an `HttpOnly; Secure; SameSite` cookie is usually the safer choice, because CSRF has clear defenses while XSS is hard to eliminate completely. Mobile apps have no browser-style cookie jar, so they typically send tokens in a header and keep them in the OS's secure storage.
:::

:::vi
## 7. CSRF và SameSite: cơ chế tấn công và cách chặn

**CSRF (Cross-Site Request Forgery)** khai thác đúng bước 3 ở mục 3: trình duyệt tự gửi cookie. Kịch bản từng bước:
1. Bạn đăng nhập `bank.example`, trình duyệt giữ cookie `sid`.
2. Bạn mở một tab khác vào `evil.example`.
3. Trang `evil.example` chứa một form ẩn `<form method="POST" action="https://bank.example/transfer">` với số tiền và tài khoản đích, và một đoạn script tự submit form.
4. Trình duyệt gửi `POST bank.example/transfer`. Nếu không có cơ chế chặn, nó **đính kèm cookie `sid` của bạn**, vì request đi tới `bank.example`.
5. Server ngân hàng thấy cookie hợp lệ, tưởng là bạn, và chuyển tiền.

Kẻ tấn công không cần đọc được cookie, cũng không cần đọc được response. Họ chỉ cần trình duyệt *gửi* request thay họ.

**SameSite** chặn ở bước 4. "Site" ở đây là domain có thể đăng ký (ví dụ `example.com`, bao gồm cả `api.example.com` và `www.example.com`), không phải origin đầy đủ. Khi request xuất phát từ một site khác với site của cookie:
- **`Strict`:** không bao giờ gửi cookie. An toàn nhất, nhưng người dùng bấm link từ email vào trang của bạn cũng sẽ thấy như chưa đăng nhập ở request đầu tiên.
- **`Lax`:** chỉ gửi khi đó là điều hướng cấp cao nhất (người dùng bấm link, thanh địa chỉ đổi) bằng method an toàn như `GET`. Form `POST` ngầm, `fetch`, `<img>`, `<iframe>` từ site khác thì không kèm cookie. Đây là lý do **không bao giờ để `GET` thay đổi dữ liệu**.
- **`None`:** luôn gửi (bắt buộc kèm `Secure`), dùng khi thật sự cần cookie cross-site như widget nhúng.

Chrome và các trình duyệt dựa trên Chromium coi cookie không khai báo `SameSite` là `Lax`, nhưng không phải trình duyệt nào cũng làm vậy, nên hãy **luôn đặt rõ ràng**. Vì SameSite coi các subdomain là cùng site, một subdomain bị chiếm quyền vẫn có thể tấn công; ứng dụng nhạy cảm nên thêm **CSRF token** (một giá trị ngẫu nhiên server gắn vào form và kiểm tra khi submit, trang khác không đọc được) hoặc kiểm tra header `Origin`.
:::
:::en
## 7. CSRF and SameSite: how the attack works and how to stop it

**CSRF (Cross-Site Request Forgery)** exploits exactly step 3 of section 3: the browser sends cookies automatically. Step by step:
1. You log in to `bank.example`; the browser holds a `sid` cookie.
2. You open another tab on `evil.example`.
3. `evil.example` contains a hidden `<form method="POST" action="https://bank.example/transfer">` with an amount and destination account, plus a script that auto-submits it.
4. The browser sends `POST bank.example/transfer`. Without a defense, it **attaches your `sid` cookie**, since the request goes to `bank.example`.
5. The bank's server sees a valid cookie, assumes it's you, and transfers the money.

The attacker never needs to read the cookie, nor the response. They only need the browser to *send* the request for them.

**SameSite** stops this at step 4. "Site" here means the registrable domain (e.g. `example.com`, covering `api.example.com` and `www.example.com`), not the full origin. When a request originates from a different site than the cookie's:
- **`Strict`:** never send the cookie. Safest, but a user clicking a link from an email into your site will look logged out on that first request.
- **`Lax`:** send only on top-level navigations (the user clicks a link, the address bar changes) with a safe method like `GET`. Hidden `POST` forms, `fetch`, `<img>`, `<iframe>` from another site carry no cookie. This is why **`GET` must never change data**.
- **`None`:** always send (requires `Secure`), for when you genuinely need cross-site cookies, like embedded widgets.

Chrome and Chromium-based browsers treat a cookie with no `SameSite` attribute as `Lax`, but not every browser does, so **always set it explicitly**. Because SameSite treats subdomains as the same site, a compromised subdomain can still attack; sensitive apps should add a **CSRF token** (a random value the server embeds in the form and checks on submit, which other sites can't read) or check the `Origin` header.
:::

```mermaid
sequenceDiagram
    participant U as "User browser"
    participant E as evil.example
    participant K as bank.example
    U->>K: POST /login
    K-->>U: Set-Cookie sid SameSite=Lax
    U->>E: open evil page in another tab
    E-->>U: page with hidden auto-submit form
    U->>K: cross-site POST /transfer
    Note over U,K: Without SameSite the browser attaches sid and the transfer succeeds
    Note over U,K: With SameSite=Lax no cookie is sent, so the server returns 401
```

:::vi
## 8. Session fixation: vì sao phải đổi session ID sau khi đăng nhập

Một lỗ hổng tinh tế khác của session là **session fixation** (cố định session). Kịch bản:
1. Kẻ tấn công vào trang, nhận một session ID ẩn danh, ví dụ `sid=AAA`.
2. Họ tìm cách khiến nạn nhân dùng chính `sid=AAA` (qua một subdomain họ kiểm soát đặt cookie cho domain cha, hoặc ở hệ thống cũ nhận session ID từ URL).
3. Nạn nhân đăng nhập. Nếu server chỉ ghi `userId` vào session **hiện có**, bản ghi `AAA` giờ trỏ tới tài khoản nạn nhân.
4. Kẻ tấn công vẫn giữ `sid=AAA`, nên giờ đã đăng nhập dưới danh nghĩa nạn nhân.

Cách chặn rất đơn giản: **ngay khi đăng nhập thành công, tạo session ID mới** (`req.session.regenerate()` trong Express) và hủy ID cũ. ID mà kẻ tấn công biết trở nên vô dụng. Quy tắc tương tự áp dụng khi thay đổi mức quyền (ví dụ vào khu vực admin) và khi đổi mật khẩu.
:::
:::en
## 8. Session fixation: why the session ID must change after login

Another subtle session vulnerability is **session fixation**. The scenario:
1. The attacker visits the site and gets an anonymous session ID, say `sid=AAA`.
2. They trick the victim into using that same `sid=AAA` (via a subdomain they control setting a cookie for the parent domain, or, in older systems, a session ID accepted from the URL).
3. The victim logs in. If the server just writes `userId` into the **existing** session, record `AAA` now points at the victim's account.
4. The attacker still holds `sid=AAA`, so they're now logged in as the victim.

The fix is simple: **issue a new session ID right after a successful login** (`req.session.regenerate()` in Express) and discard the old one. The ID the attacker knows becomes worthless. The same rule applies when privilege changes (e.g. entering an admin area) and when the password changes.
:::

:::vi
## 9. Chuỗi kiểm tra trong một request

Trong code, authentication và authorization thường được tổ chức thành một chuỗi middleware chạy trước handler. Mỗi bước có thể dừng request với một status code riêng, như sơ đồ dưới đây:

1. **Đọc bằng chứng:** parse cookie hoặc header `Authorization`.
2. **Xác định danh tính:** tra session store hoặc verify JWT. Thất bại → `401`.
3. **Kiểm tra vai trò (role):** endpoint này có yêu cầu `admin` không? Thiếu → `403`.
4. **Kiểm tra quyền trên tài nguyên cụ thể:** đơn hàng `123` có thuộc user này không? Không → thường trả `404` để không tiết lộ tài nguyên tồn tại (hoặc `403`).
5. **Handler** chạy logic nghiệp vụ.

Thứ tự này có lý do: không biết bạn là ai thì không thể kiểm tra vai trò; có vai trò "user" vẫn chưa đủ để xem đơn hàng của *người khác*. Bước 4 thường phải nằm trong handler hoặc service, vì nó cần tải tài nguyên từ database.
:::
:::en
## 9. The checks inside one request

In code, authentication and authorization are usually organized as a chain of middleware running before the handler. Each step can stop the request with its own status code, as in the diagram below:

1. **Read the credential:** parse the cookie or the `Authorization` header.
2. **Establish identity:** look up the session store or verify the JWT. Failure → `401`.
3. **Check the role:** does this endpoint require `admin`? Missing → `403`.
4. **Check permission on the specific resource:** does order `123` belong to this user? No → usually `404` so as not to reveal the resource exists (or `403`).
5. **The handler** runs the business logic.

The order has a reason: you can't check a role without knowing who someone is, and having the "user" role still isn't enough to view *someone else's* order. Step 4 usually lives in the handler or service, because it needs to load the resource from the database.
:::

```mermaid
flowchart TD
    A["Incoming request"] --> B["Parse Cookie or Authorization header"]
    B --> C{"Valid session or JWT?"}
    C -- "No" --> X1["401 Unauthorized"]
    C -- "Yes" --> D{"Required role present?"}
    D -- "No" --> X2["403 Forbidden"]
    D -- "Yes" --> E["Load resource from database"]
    E --> F{"Resource owned by user?"}
    F -- "No" --> X3["404 Not Found (or 403)"]
    F -- "Yes" --> G["Handler runs business logic"]
```

:::vi
## 10. Ví dụ code: session với Express

Dưới đây là đăng nhập bằng session dùng `express-session`, kèm middleware kiểm tra đăng nhập (authentication), kiểm tra vai trò và quyền sở hữu (authorization), đúng theo chuỗi ở mục 9. Trong production, session store nên là Redis thay vì bộ nhớ mặc định (bộ nhớ mặc định mất hết khi restart và không chia sẻ được giữa các server).
:::
:::en
## 10. Code: sessions with Express

Below is session login using `express-session`, with middleware for checking login (authentication) and for roles and ownership (authorization), following the chain from section 9. In production the session store should be Redis rather than the default in-memory store (which is wiped on restart and can't be shared across servers).
:::

```ts
import express from 'express'
import session from 'express-session'
import bcrypt from 'bcrypt'

declare module 'express-session' {
  interface SessionData { userId: number; role: 'user' | 'admin' }
}

const app = express()
app.use(express.json())
app.use(session({
  secret: process.env.SESSION_SECRET!,   // signs the session ID cookie
  resave: false,
  saveUninitialized: false,              // don't create sessions for anonymous visitors
  // store: new RedisStore({ client: redis }),  // shared store for multiple servers
  cookie: { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 },
}))

app.post('/login', async (req, res, next) => {
  const { email, password } = req.body ?? {}
  const user = await db.users.findByEmail(email)
  // Same message for "no such user" and "wrong password": don't reveal which emails exist
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'invalid email or password' })
  }
  // New session ID after login prevents session fixation
  req.session.regenerate((err) => {
    if (err) return next(err)
    req.session.userId = user.id
    req.session.role = user.role
    res.json({ id: user.id, name: user.name })
  })
})

// Authentication: are you logged in?
function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!req.session.userId) return res.status(401).json({ error: 'login required' })
  next()
}

// Authorization: do you have the role?
const requireRole = (role: 'admin') =>
  (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.session.role !== role) return res.status(403).json({ error: 'forbidden' })
    next()
  }

app.get('/me', requireAuth, async (req, res) => {
  res.json(await db.users.publicProfile(req.session.userId!))
})

// Ownership check: authorization is often about *this* resource, not just a role
app.get('/orders/:id', requireAuth, async (req, res) => {
  const order = await db.orders.findById(Number(req.params.id))
  if (!order || order.userId !== req.session.userId) return res.status(404).json({ error: 'not found' })
  res.json(order)
})

app.delete('/admin/users/:id', requireAuth, requireRole('admin'), async (req, res) => {
  await db.users.delete(Number(req.params.id))
  res.status(204).end()
})

app.post('/logout', (req, res) => {
  // Delete the server-side record first; clearing the cookie alone is not a logout
  req.session.destroy(() => res.clearCookie('connect.sid').status(204).end())
})
```

:::vi
## 11. Mô hình phân quyền cơ bản

- **RBAC (Role-Based Access Control):** gán **vai trò** cho user (`admin`, `editor`, `viewer`), mỗi vai trò có một tập quyền (`post:create`, `post:delete`...). Code kiểm tra *quyền* chứ không kiểm tra tên vai trò thì dễ mở rộng hơn: thêm vai trò mới chỉ cần gán tập quyền, không phải sửa mọi chỗ `if (role === 'admin')`. Đơn giản và phổ biến nhất.
- **Kiểm tra quyền sở hữu (ownership):** user chỉ được sửa bài viết *của mình*. RBAC không tự giải quyết được việc này, vì vai trò "user" là như nhau với mọi người; phải kiểm tra `resource.ownerId === currentUser.id`. Quên bước này dẫn tới lỗi **IDOR** (Insecure Direct Object Reference): đổi ID trên URL là xem được dữ liệu người khác. Cách chắc chắn nhất là đưa điều kiện sở hữu vào chính câu query (`WHERE id = $1 AND user_id = $2`), để không thể quên.
- **ABAC (Attribute-Based Access Control):** quyết định dựa trên thuộc tính của user, tài nguyên và ngữ cảnh (phòng ban, giờ làm việc, địa điểm...). Linh hoạt hơn nhưng phức tạp hơn; được bàn kỹ trong bài [Phân quyền quy mô lớn](#/backend/senior/authz-at-scale).

Nguyên tắc vàng: **luôn kiểm tra quyền ở backend**. Ẩn nút "Xóa" trên giao diện chỉ là trải nghiệm người dùng, không phải bảo mật; ai cũng có thể gọi API trực tiếp bằng curl hay Postman. Và mặc định nên là **từ chối** (deny by default): endpoint mới quên gắn middleware thì phải bị chặn, chứ không phải mở toang.
:::
:::en
## 11. Basic authorization models

- **RBAC (Role-Based Access Control):** assign **roles** to users (`admin`, `editor`, `viewer`); each role has a set of permissions (`post:create`, `post:delete`...). Checking *permissions* rather than role names in code scales better: adding a role just means assigning a permission set, not editing every `if (role === 'admin')`. The simplest and most common model.
- **Ownership checks:** users may only edit *their own* posts. RBAC can't express this on its own, because the "user" role is the same for everyone; you must check `resource.ownerId === currentUser.id`. Forgetting it causes **IDOR** (Insecure Direct Object Reference): change the ID in the URL and you see someone else's data. The most reliable approach is to put the ownership condition into the query itself (`WHERE id = $1 AND user_id = $2`), so it can't be forgotten.
- **ABAC (Attribute-Based Access Control):** decisions based on attributes of the user, the resource and the context (department, working hours, location...). More flexible but more complex; covered in [Authorization at scale](#/backend/senior/authz-at-scale).

Golden rule: **always enforce permissions on the backend**. Hiding the "Delete" button in the UI is user experience, not security; anyone can call the API directly with curl or Postman. And the default should be **deny**: a new endpoint someone forgot to protect should be blocked, not wide open.
:::

:::vi
## 12. Lỗi hay gặp

- Nhầm lẫn 401 và 403, hoặc trả 200 kèm `{ error }` khi không có quyền.
- Chỉ kiểm tra quyền ở frontend.
- Chỉ kiểm tra đã đăng nhập mà quên kiểm tra tài nguyên có thuộc về user không (IDOR).
- Báo lỗi khác nhau cho "email không tồn tại" và "sai mật khẩu", giúp kẻ tấn công dò ra email nào đã đăng ký.
- Session ID sinh bằng `Math.random()` hoặc tuần tự.
- Lưu session trong RAM của từng server khi chạy nhiều instance.
- Cookie session thiếu `HttpOnly`, `Secure`, `SameSite`.
- Không tạo session ID mới sau khi đăng nhập (session fixation).
- Logout chỉ xóa cookie phía client mà không xóa session ở server.
- Dùng `GET` cho thao tác thay đổi dữ liệu, mở đường cho CSRF kể cả khi có `SameSite=Lax`.
- Đặt dữ liệu nhạy cảm vào JWT vì tưởng nó được mã hóa; không cố định thuật toán khi verify.
- JWT không có hạn sử dụng, hoặc hạn quá dài mà không có cách thu hồi.
- Không giới hạn số lần đăng nhập sai (rate limit), tạo điều kiện cho tấn công dò mật khẩu.
:::
:::en
## 12. Common mistakes

- Mixing up 401 and 403, or returning 200 with `{ error }` when access is denied.
- Checking permissions only in the frontend.
- Checking that the user is logged in but not that the resource belongs to them (IDOR).
- Different errors for "no such email" and "wrong password", letting attackers discover which emails are registered.
- Session IDs generated with `Math.random()` or sequentially.
- Keeping sessions in each server's RAM when running multiple instances.
- Session cookies without `HttpOnly`, `Secure`, `SameSite`.
- Not issuing a new session ID after login (session fixation).
- Logout that only clears the client cookie without deleting the server-side session.
- Using `GET` for state-changing actions, which opens the door to CSRF even with `SameSite=Lax`.
- Putting sensitive data in a JWT believing it's encrypted; not pinning the algorithm when verifying.
- JWTs without expiry, or with very long expiry and no way to revoke.
- No limit on failed login attempts (rate limiting), inviting password-guessing attacks.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Authentication và authorization khác nhau thế nào? / What's the difference between authentication and authorization?</summary>

:::vi
Authentication trả lời câu "bạn là ai", tức là xác minh danh tính qua mật khẩu, OTP hay đăng nhập bằng Google. Authorization trả lời câu "bạn được làm gì", tức là kiểm tra quyền với một hành động hay tài nguyên cụ thể. Authentication diễn ra trước và thường chỉ một lần lúc đăng nhập, sau đó request mang bằng chứng; authorization diễn ra ở mọi request. Trên HTTP, thất bại ở authentication trả 401, còn đã xác thực mà không có quyền thì trả 403.
:::
:::en
Authentication answers "who are you", verifying identity via password, OTP or Google sign-in. Authorization answers "what may you do", checking permission for a specific action or resource. Authentication comes first and usually happens once at login, after which requests carry a credential; authorization happens on every request. Over HTTP, failed authentication returns 401, while authenticated-but-not-allowed returns 403.
:::

</details>

<details>
<summary>Q2. So sánh session và JWT. Khi nào dùng cái nào? / Compare sessions and JWTs. When would you use each?</summary>

:::vi
Session lưu trạng thái ở server, client chỉ giữ một session ID ngẫu nhiên trong cookie. Ưu điểm là thu hồi tức thì: xóa bản ghi trong store là đăng xuất hay khóa tài khoản có hiệu lực ngay; nhược điểm là mỗi request phải tra store và nhiều server phải dùng store chung như Redis. JWT là token tự chứa, có chữ ký; server chỉ tính lại chữ ký và kiểm tra hạn, nên stateless, dễ scale, hợp với mobile và service-to-service. Nhược điểm là không thu hồi được trước khi hết hạn nếu không thêm denylist, và payload đọc được vì chỉ ký chứ không mã hóa. Với web app thông thường cùng domain, em chọn session với cookie HttpOnly. Với API cho mobile hoặc nhiều client, em dùng access token ngắn hạn kèm refresh token có thể thu hồi.
:::
:::en
Sessions keep state on the server; the client only holds a random session ID in a cookie. The upside is instant revocation: delete the store record and logout or account locking takes effect immediately; the downside is a store lookup per request and a shared store like Redis across servers. A JWT is a self-contained, signed token; the server just recomputes the signature and checks expiry, so it's stateless, scales easily, and suits mobile and service-to-service calls. The downsides are that it can't be revoked before expiry without adding a denylist, and its payload is readable because it's signed, not encrypted. For a typical same-domain web app I'd pick sessions with an HttpOnly cookie. For an API serving mobile or many clients, short-lived access tokens with revocable refresh tokens.
:::

</details>

<details>
<summary>Q3. Nên lưu token ở localStorage hay cookie? / Should tokens go in localStorage or a cookie?</summary>

:::vi
Đây là đánh đổi giữa XSS và CSRF. localStorage tiện nhưng mọi JavaScript chạy trên trang đều đọc được, nên nếu có lỗ hổng XSS thì token bị gửi đi và dùng được ở bất cứ đâu tới khi hết hạn. Cookie có `HttpOnly` thì JavaScript không đọc được, nên XSS không lấy cắp được token, nhưng vì trình duyệt tự gửi cookie nên phải chống CSRF bằng `SameSite`, không dùng GET để thay đổi dữ liệu, và có thể thêm CSRF token. Với web app, em ưu tiên cookie `HttpOnly; Secure; SameSite=Lax`. Dù chọn cách nào, chống XSS vẫn là việc bắt buộc.
:::
:::en
It's a trade-off between XSS and CSRF. localStorage is convenient, but any JavaScript on the page can read it, so an XSS hole lets the token be shipped off and used anywhere until it expires. An `HttpOnly` cookie can't be read by JavaScript, so XSS can't steal it, but since the browser sends cookies automatically you must defend against CSRF with `SameSite`, never changing data via GET, and possibly a CSRF token. For web apps I prefer an `HttpOnly; Secure; SameSite=Lax` cookie. Either way, preventing XSS is still mandatory.
:::

</details>

<details>
<summary>Q4. User A gọi GET /orders/123 và xem được đơn của user B. Lỗi gì, sửa thế nào? / User A calls GET /orders/123 and sees user B's order. What's the bug and the fix?</summary>

:::vi
Đây là lỗi IDOR, một dạng lỗi phân quyền: server chỉ kiểm tra user đã đăng nhập mà không kiểm tra đơn hàng có thuộc về user đó không. Cách sửa là kiểm tra quyền sở hữu ở backend, tốt nhất là đưa vào câu query: `WHERE id = $1 AND user_id = $2` với `user_id` lấy từ session hay token, **không** lấy từ tham số client gửi lên. Nếu không thuộc về user thì trả 404 (để không tiết lộ đơn hàng tồn tại) hoặc 403. Dùng UUID thay cho ID tuần tự chỉ làm khó đoán hơn, không thay thế được việc kiểm tra quyền. Em cũng sẽ rà các endpoint khác có cùng kiểu truy cập theo ID.
:::
:::en
That's an IDOR bug, a kind of broken authorization: the server checks the user is logged in but not that the order belongs to them. The fix is an ownership check on the backend, ideally inside the query: `WHERE id = $1 AND user_id = $2`, with `user_id` taken from the session or token, **not** from a parameter the client sends. If it isn't theirs, return 404 (to avoid revealing the order exists) or 403. Switching to UUIDs only makes IDs harder to guess; it doesn't replace the permission check. I'd also audit other endpoints with the same access-by-ID pattern.
:::

</details>

<details>
<summary>Q5. CSRF là gì và SameSite chặn nó thế nào? / What is CSRF and how does SameSite stop it?</summary>

:::vi
CSRF là khi một trang khác khiến trình duyệt của nạn nhân gửi request tới trang của mình, ví dụ một form POST ẩn tự submit tới `/transfer`. Vì trình duyệt tự đính kèm cookie theo domain đích, server thấy cookie hợp lệ và tưởng là người dùng thật. Kẻ tấn công không cần đọc cookie hay response. `SameSite=Lax` khiến trình duyệt không gửi cookie trên request cross-site, trừ điều hướng cấp cao nhất bằng method an toàn như GET; `Strict` thì không gửi bao giờ. Vì vậy GET không được thay đổi dữ liệu. Vì "site" tính theo domain đăng ký nên subdomain vẫn là cùng site; với thao tác nhạy cảm em thêm CSRF token hoặc kiểm tra header `Origin`.
:::
:::en
CSRF is when another site makes the victim's browser send a request to your site, e.g. a hidden auto-submitting POST form targeting `/transfer`. Because the browser attaches cookies based on the destination domain, the server sees a valid cookie and assumes it's the real user. The attacker never needs to read the cookie or the response. `SameSite=Lax` makes the browser omit the cookie on cross-site requests, except top-level navigations with a safe method like GET; `Strict` never sends it. That's why GET must never change data. Because "site" means the registrable domain, subdomains count as the same site; for sensitive actions I'd add a CSRF token or check the `Origin` header.
:::

</details>

<details>
<summary>Q6. Làm sao để HTTP stateless mà vẫn biết user đã đăng nhập? / How does a stateless protocol know the user is logged in?</summary>

:::vi
Mỗi request tự mang bằng chứng đăng nhập. Sau khi đăng nhập thành công, server cấp một session ID lưu trong cookie hoặc một token; trình duyệt tự gửi cookie qua header `Cookie`, còn token thường được client gắn vào header `Authorization`. Server đọc bằng chứng đó ở mỗi request: với session thì tra session store, với JWT thì tính lại chữ ký và kiểm tra hạn dùng. Như vậy giao thức vẫn stateless, mỗi request vẫn độc lập, chỉ là trong request có đủ thông tin để nhận diện người dùng; trạng thái nằm ở store (session) hoặc trong token.
:::
:::en
Each request carries its own proof of login. After a successful login the server issues a session ID stored in a cookie, or a token; the browser sends cookies automatically in the `Cookie` header, while tokens are usually attached by the client in the `Authorization` header. The server reads that proof on every request: for sessions it looks up the session store, for JWTs it recomputes the signature and checks expiry. The protocol stays stateless and each request independent; the request simply contains enough to identify the user, and the state lives in the store (sessions) or in the token.
:::

</details>

:::vi
## 14. Tóm tắt

- Authentication = bạn là ai (401), thường một lần lúc đăng nhập; authorization = bạn được làm gì (403), ở mọi request.
- HTTP stateless nên mỗi request phải mang bằng chứng: session ID (dữ liệu ở server) hoặc token tự chứa có chữ ký.
- Cookie được trình duyệt tự gửi theo domain; đó là sự tiện lợi và cũng là gốc của CSRF. Dùng `HttpOnly`, `Secure`, `SameSite` đặt rõ ràng.
- Session: ID ngẫu nhiên từ CSPRNG, thu hồi tức thì, cần store dùng chung khi scale; đổi ID sau đăng nhập để chống session fixation.
- JWT: server tính lại chữ ký để phát hiện sửa đổi, không cần tra store, nhưng khó thu hồi; chỉ ký chứ không mã hóa; dùng access token ngắn hạn kèm refresh token.
- Phân quyền luôn ở backend, mặc định từ chối, gồm cả vai trò (RBAC) lẫn quyền sở hữu tài nguyên (chống IDOR).
:::
:::en
## 14. Summary

- Authentication = who you are (401), usually once at login; authorization = what you may do (403), on every request.
- HTTP is stateless, so every request must carry a credential: a session ID (data on the server) or a signed self-contained token.
- Browsers send cookies automatically by domain; that's the convenience and also the root of CSRF. Use `HttpOnly`, `Secure`, and an explicit `SameSite`.
- Sessions: random IDs from a CSPRNG, instant revocation, a shared store to scale; rotate the ID after login to prevent session fixation.
- JWTs: the server recomputes the signature to detect tampering with no store lookup, but revocation is hard; signed, not encrypted; use short-lived access tokens with refresh tokens.
- Enforce permissions on the backend, deny by default, covering both roles (RBAC) and resource ownership (prevent IDOR).
:::
