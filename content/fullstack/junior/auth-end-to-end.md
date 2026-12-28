---
title_vi: "Đăng nhập end-to-end: cookie, token, refresh"
title_en: "End-to-end login: cookies, tokens, refresh"
summary_vi: Đăng nhập là nơi frontend và backend gặp nhau nhiều nhất và cũng dễ sai nhất về bảo mật. Bài này đi trọn luồng từ form login đến refresh token, so sánh session cookie với access/refresh token, httpOnly cookie với localStorage, và cách xoay vòng refresh token.
summary_en: Login is where frontend and backend meet most and where security mistakes are most common. This article walks the full flow from the login form to token refresh, comparing session cookies with access/refresh tokens, httpOnly cookies with localStorage, and refresh token rotation.
tags: fullstack, authentication, cookies, jwt, refresh-token, security, interview
---

:::vi
## 1. Vấn đề: đăng nhập là chuyện của cả hai phía

Ở backend, bạn đã biết băm mật khẩu ([password hashing](#/backend/fresher/password-hashing)) và phát JWT ([JWT và OAuth](#/backend/junior/jwt-oauth)). Ở frontend, bạn đã biết cookie và localStorage ([lưu trữ trên trình duyệt](#/frontend/junior/browser-storage)). Nhưng ghép lại thành một luồng chạy đúng và an toàn thì có rất nhiều câu hỏi:

- Sau khi login, token được lưu ở đâu trên trình duyệt?
- Mỗi request sau đó mang danh tính đi bằng cách nào?
- Access token hết hạn giữa chừng thì sao? Người dùng có bị đá ra không?
- Đăng xuất có thật sự vô hiệu hóa phiên không?
- Refresh token bị đánh cắp thì phát hiện bằng cách nào?
- Khi tải lại trang, làm sao biết người dùng còn đăng nhập?

Bài này trả lời các câu hỏi đó từ góc nhìn "đường nối" giữa React và Node.js.
:::
:::en
## 1. The problem: login involves both sides

On the backend you already know how to hash passwords ([password hashing](#/backend/fresher/password-hashing)) and issue JWTs ([JWT and OAuth](#/backend/junior/jwt-oauth)). On the frontend you know cookies and localStorage ([browser storage](#/frontend/junior/browser-storage)). But wiring them into a flow that is correct and secure raises many questions:

- After login, where is the token stored in the browser?
- How does each subsequent request carry the identity?
- What happens when the access token expires mid-session? Does the user get kicked out?
- Does logout really invalidate the session?
- How do you detect a stolen refresh token?
- On page reload, how do you know the user is still logged in?

This article answers them from the "seam" between React and Node.js.
:::

:::vi
## 2. Hai mô hình chính

**Mô hình A: Session cookie (stateful)**
1. Client gửi email + mật khẩu.
2. Server kiểm tra, tạo bản ghi session (trong Redis/DB) với một **session ID ngẫu nhiên**, trả về qua `Set-Cookie`.
3. Trình duyệt tự gửi cookie trong mọi request sau; server tra session ID để biết người dùng.
4. Logout: server xóa session, có hiệu lực ngay.

**Mô hình B: Access token + refresh token (thường là JWT)**
1. Client đăng nhập, server trả **access token** sống ngắn (thường vài phút đến khoảng 15 phút) và **refresh token** sống dài (vài ngày đến vài tuần).
2. Mỗi request gửi access token. Server **verify chữ ký**, không cần tra DB.
3. Access token hết hạn → client dùng refresh token gọi `/auth/refresh` để lấy access token mới.
4. Refresh token được lưu và theo dõi ở server, để có thể thu hồi.

Vì sao cần hai token? Access token stateless thì **không thu hồi được** trước khi hết hạn. Cho nó sống ngắn để giới hạn thiệt hại nếu bị lộ; còn refresh token sống dài nhưng **được server kiểm tra mỗi lần dùng**, nên thu hồi được.

| | Session cookie | Access + refresh token |
|---|---|---|
| Trạng thái ở server | Có (session store) | Access: không; refresh: có |
| Thu hồi ngay | Dễ | Access token sống tới khi hết hạn |
| Mỗi request tra DB/Redis | Có | Không (chỉ verify chữ ký) |
| Hợp với | Web app cùng site, đa số trường hợp | Nhiều client (mobile, SPA khác domain), nhiều service |
| Độ phức tạp | Thấp | Cao hơn (refresh, rotation, race condition) |

Với một web app thông thường có frontend và backend cùng site, **session cookie là lựa chọn đơn giản và an toàn**. JWT không "hiện đại hơn" hay "an toàn hơn", nó chỉ giải quyết bài toán khác (không cần tra state, nhiều client, nhiều service).
:::
:::en
## 2. The two main models

**Model A: Session cookie (stateful)**
1. The client sends email + password.
2. The server verifies them, creates a session record (in Redis/DB) with a **random session ID**, and returns it via `Set-Cookie`.
3. The browser sends the cookie automatically on every later request; the server looks up the session ID to identify the user.
4. Logout: the server deletes the session, effective immediately.

**Model B: Access token + refresh token (often JWT)**
1. The client logs in; the server returns a short-lived **access token** (typically a few minutes up to around 15) and a long-lived **refresh token** (days to weeks).
2. Each request carries the access token. The server **verifies the signature** without a DB lookup.
3. When the access token expires, the client calls `/auth/refresh` with the refresh token to get a new one.
4. Refresh tokens are stored and tracked on the server so they can be revoked.

Why two tokens? A stateless access token **can't be revoked** before it expires. Keeping it short-lived limits the damage if it leaks; the refresh token lives longer but **is checked by the server on every use**, so it can be revoked.

| | Session cookie | Access + refresh token |
|---|---|---|
| Server-side state | Yes (session store) | Access: no; refresh: yes |
| Immediate revocation | Easy | Access token lives until expiry |
| DB/Redis lookup per request | Yes | No (signature check only) |
| Fits | Same-site web apps, most cases | Many clients (mobile, cross-domain SPA), many services |
| Complexity | Low | Higher (refresh, rotation, race conditions) |

For a typical web app whose frontend and backend share a site, **a session cookie is the simple and secure choice**. JWTs aren't "more modern" or "more secure"; they solve a different problem (no state lookup, many clients, many services).
:::

:::vi
## 3. Bên trong một lần đăng nhập: từng bước, từng header

Phần này đi chậm qua mô hình B (access token trong bộ nhớ, refresh token trong cookie httpOnly), vì nó có nhiều bước nhất. Mô hình session cookie chính là phiên bản rút gọn: bỏ access token, cookie chứa session ID thay cho refresh token.

**Bước 1. Frontend gửi thông tin đăng nhập.** Form gọi `event.preventDefault()` để trình duyệt không tự submit và tải lại trang, rồi `fetch('POST /api/auth/login')` với body JSON `{ email, password }`. Mật khẩu đi dưới dạng **plain text bên trong kết nối TLS**. Không cần (và không nên) tự băm mật khẩu ở client: nếu client gửi hash, thì chính hash đó trở thành "mật khẩu", lộ hash là đăng nhập được. TLS mới là thứ bảo vệ mật khẩu trên đường truyền, nên login bắt buộc chạy trên HTTPS.

**Bước 2. Backend kiểm tra mật khẩu.** Server tìm user theo email, rồi gọi `bcrypt.compare(password, user.passwordHash)`. Chuỗi hash bcrypt chứa sẵn thuật toán, **cost** và **salt**. `compare` lấy salt và cost từ đó, băm lại mật khẩu vừa nhận, rồi so sánh kết quả. Việc băm được thiết kế cố ý chậm để kẻ tấn công không thể thử hàng tỷ mật khẩu mỗi giây nếu lấy được database. Nếu không có user hoặc sai mật khẩu, trả về **cùng một** thông báo lỗi để không lộ email nào đã đăng ký.

**Bước 3. Backend tạo refresh token.** Lấy 32 byte ngẫu nhiên từ bộ sinh số ngẫu nhiên an toàn mật mã (`crypto.randomBytes`), mã hóa base64url. Server chỉ lưu **SHA-256 của token** cùng `userId`, `familyId` (một ID mới cho mỗi lần đăng nhập) và `expiresAt`. Vì sao SHA-256 mà không phải bcrypt như mật khẩu? Mật khẩu do người đặt nên ít ngẫu nhiên, phải băm chậm để chống đoán. Token 256 bit ngẫu nhiên thì không thể đoán, nên hash nhanh là đủ. Hash này còn phải **tra cứu được**: khi client gửi token lên, server băm lại rồi tìm theo hash. bcrypt có salt ngẫu nhiên nên không tra theo kiểu đó được.

**Bước 4. Backend ký access token.** JWT gồm ba phần nối bằng dấu chấm: `header.payload.signature`. Header ghi thuật toán (ví dụ `HS256`), payload chứa các claim như `sub` (user ID), `iat` (thời điểm phát), `exp` (thời điểm hết hạn). Hai phần này chỉ được **mã hóa base64url, không bị mã hóa bí mật**: ai cũng đọc được. Signature là `HMAC-SHA256(secret, base64url(header) + "." + base64url(payload))`. Chỉ người giữ `secret` mới tạo được chữ ký đúng.

**Bước 5. Server trả response.** Response có header `Set-Cookie: refresh_token=...; Path=/api/auth; Max-Age=1209600; HttpOnly; Secure; SameSite=Lax` và body `{ accessToken, user }`. Hai token đi hai đường khác nhau có chủ ý: refresh token sống dài nên đặt nơi JS không đọc được; access token cần gắn vào header nên trả trong body.

**Bước 6. Trình duyệt lưu cookie.** Trình duyệt đưa cookie vào **cookie jar** của nó, định danh bằng bộ (tên, domain, path). Code JS không nhìn thấy cookie này (`document.cookie` không trả về nó). Lưu ý: với request khác origin, trình duyệt chỉ lưu cookie từ response khi `fetch` có `credentials: 'include'` và server trả `Access-Control-Allow-Credentials: true`. Với request cùng origin, giá trị mặc định `credentials: 'same-origin'` đã đủ.

**Bước 7. Frontend giữ access token trong biến.** Gán vào một biến trong module, không ghi vào localStorage. Reload là mất, và đó là điều ta muốn: lúc reload, app sẽ lấy lại bằng refresh token (mục 8).

**Bước 8. Các request sau.** `GET /api/orders` mang header `Authorization: Bearer <jwt>`. Cookie `refresh_token` **không** đi kèm, vì `Path=/api/auth` không khớp `/api/orders`. Nhờ đó refresh token chỉ xuất hiện trên đường truyền khi thật sự cần, giảm chỗ có thể bị lộ (ví dụ log của các route khác).

**Bước 9. Middleware verify JWT.** Server tách token thành ba phần, tính lại HMAC của `header.payload` bằng secret của mình, so với signature. Khớp nghĩa là payload không bị sửa. Sau đó kiểm tra `exp` còn hạn, rồi gán `req.user`. Toàn bộ không cần tra database, đó là lý do JWT nhanh, nhưng cũng là lý do nó **không thu hồi được**: server không có chỗ nào để "gạch tên" một token đã ký.

Trình duyệt quyết định có gắn một cookie vào request hay không bằng cách kiểm tra lần lượt:
1. **Domain** của request có khớp domain của cookie không (cookie không có thuộc tính `Domain` chỉ gửi cho đúng host đã đặt nó).
2. **Path** của request có bắt đầu bằng `Path` của cookie không.
3. Cookie có `Secure` thì request phải là HTTPS.
4. Cookie còn hạn (`Max-Age`/`Expires`).
5. **SameSite**: request này có phải cross-site không. "Site" ở đây là scheme cộng domain đăng ký được (ví dụ `https://app.com`), nên `app.com` và `api.app.com` là **cùng site** dù khác origin. Nếu cross-site, `Strict` không gửi, `Lax` chỉ gửi khi người dùng điều hướng cấp cao nhất bằng GET, `None` thì gửi.

Sơ đồ dưới đây tóm tắt bước 1 đến bước 9.
:::
:::en
## 3. Inside a login: step by step, header by header

This section walks slowly through model B (access token in memory, refresh token in an httpOnly cookie), since it has the most steps. The session cookie model is the reduced version: drop the access token, and the cookie carries a session ID instead of a refresh token.

**Step 1. The frontend sends the credentials.** The form calls `event.preventDefault()` so the browser doesn't submit and reload the page, then `fetch('POST /api/auth/login')` with a JSON body `{ email, password }`. The password travels as **plain text inside the TLS connection**. You don't (and shouldn't) hash it on the client: if the client sends a hash, that hash becomes the "password", and leaking it is enough to log in. TLS is what protects the password in transit, so login must run over HTTPS.

**Step 2. The backend checks the password.** The server looks the user up by email and calls `bcrypt.compare(password, user.passwordHash)`. A bcrypt hash string embeds the algorithm, the **cost** and the **salt**. `compare` reads the salt and cost from it, hashes the received password again, and compares the results. Hashing is deliberately slow so an attacker who steals the database can't try billions of passwords per second. If the user doesn't exist or the password is wrong, return the **same** error message so you don't reveal which emails are registered.

**Step 3. The backend creates a refresh token.** Take 32 bytes from a cryptographically secure random generator (`crypto.randomBytes`) and encode them as base64url. The server stores only the **SHA-256 of the token**, with `userId`, a `familyId` (a new ID per login) and `expiresAt`. Why SHA-256 instead of bcrypt as for passwords? Human-chosen passwords have little randomness, so they need slow hashing to resist guessing. A 256-bit random token can't be guessed, so a fast hash is enough. The hash also has to be **searchable**: when the client sends the token, the server hashes it and looks it up by hash. bcrypt uses a random salt, so it can't be looked up that way.

**Step 4. The backend signs the access token.** A JWT is three parts joined by dots: `header.payload.signature`. The header names the algorithm (e.g. `HS256`); the payload holds claims like `sub` (user ID), `iat` (issued at) and `exp` (expiry). These two parts are only **base64url-encoded, not encrypted**: anyone can read them. The signature is `HMAC-SHA256(secret, base64url(header) + "." + base64url(payload))`. Only whoever holds `secret` can produce a valid signature.

**Step 5. The server responds.** The response carries `Set-Cookie: refresh_token=...; Path=/api/auth; Max-Age=1209600; HttpOnly; Secure; SameSite=Lax` and the body `{ accessToken, user }`. The two tokens take different paths on purpose: the long-lived refresh token goes where JS can't read it; the access token must be attached to a header, so it comes in the body.

**Step 6. The browser stores the cookie.** The browser puts the cookie in its **cookie jar**, keyed by (name, domain, path). JS code can't see it (`document.cookie` doesn't return it). Note: for cross-origin requests, the browser only stores cookies from the response if `fetch` used `credentials: 'include'` and the server sent `Access-Control-Allow-Credentials: true`. For same-origin requests the default `credentials: 'same-origin'` is enough.

**Step 7. The frontend keeps the access token in a variable.** It's assigned to a module variable, not written to localStorage. A reload loses it, and that's intended: on reload the app gets a new one with the refresh token (section 8).

**Step 8. Subsequent requests.** `GET /api/orders` carries `Authorization: Bearer <jwt>`. The `refresh_token` cookie is **not** attached, because `Path=/api/auth` doesn't match `/api/orders`. So the refresh token only goes over the wire when it's actually needed, which reduces where it can leak (for example, other routes' logs).

**Step 9. Middleware verifies the JWT.** The server splits the token into its three parts, recomputes the HMAC of `header.payload` with its own secret, and compares it with the signature. A match means the payload wasn't tampered with. Then it checks that `exp` hasn't passed and sets `req.user`. None of this touches the database, which is why JWTs are fast, and also why they **can't be revoked**: the server has nowhere to "cross out" a token it already signed.

The browser decides whether to attach a cookie to a request by checking, in order:
1. Does the request's **domain** match the cookie's domain (a cookie without a `Domain` attribute is sent only to the exact host that set it)?
2. Does the request **path** start with the cookie's `Path`?
3. If the cookie is `Secure`, is the request HTTPS?
4. Is the cookie still valid (`Max-Age`/`Expires`)?
5. **SameSite**: is this request cross-site? "Site" here means scheme plus registrable domain (e.g. `https://app.com`), so `app.com` and `api.app.com` are the **same site** even though they're different origins. If it is cross-site, `Strict` doesn't send, `Lax` sends only on top-level GET navigations, `None` sends.

The diagram below summarizes steps 1 to 9.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant FE as React app
    participant B as Browser cookie jar
    participant API as Express API
    participant DB as Database
    U->>FE: submit email and password
    FE->>API: POST /api/auth/login over HTTPS
    API->>DB: find user by email
    DB-->>API: user with bcrypt hash
    API->>API: bcrypt.compare, sign JWT, random refresh token
    API->>DB: store sha256 of refresh token with familyId
    API-->>B: Set-Cookie refresh_token HttpOnly Path=/api/auth
    API-->>FE: 200 with accessToken in body
    FE->>FE: keep accessToken in memory
    FE->>API: GET /api/orders with Authorization Bearer
    Note over B,API: refresh cookie not sent, path does not match
    API->>API: verify HMAC signature and exp, no DB lookup
    API-->>FE: 200 orders
```

```ts
// What a JWT actually contains (decode with base64url, no secret needed)
// eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 . eyJzdWIiOiJ1XzQyIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE3MDAwMDA5MDB9 . <signature>
const header = { alg: 'HS256', typ: 'JWT' }
const payload = { sub: 'u_42', iat: 1700000000, exp: 1700000900 } // exp - iat = 900s = 15 minutes
// signature = HMAC-SHA256(secret, base64url(header) + '.' + base64url(payload))
// Change one character of the payload (e.g. sub: 'u_1') and the recomputed HMAC no longer matches
```

:::vi
## 4. Lưu token ở đâu: httpOnly cookie hay localStorage?

Đây là câu hỏi phỏng vấn kinh điển. Hai mối đe dọa cần cân nhắc là **XSS** và **CSRF**.

**localStorage / sessionStorage:**
- JavaScript đọc được, nên **bất kỳ script nào chạy trên trang** (do lỗi XSS, hoặc một thư viện npm bị chèn mã độc) cũng đọc và gửi token đi được. Kẻ tấn công mang token về dùng từ máy họ, kể cả sau khi người dùng đóng tab.
- Không tự động gửi kèm request nên không bị CSRF.

**Cookie với `HttpOnly`:**
- JavaScript **không đọc được** (`document.cookie` không thấy), nên XSS không lấy cắp được token. XSS vẫn có thể gửi request *thay* người dùng khi họ đang mở trang, nhưng không mang token đi được.
- Trình duyệt tự gửi cookie, nên phải chống **CSRF**: dùng `SameSite=Lax` hoặc `Strict`, và với các thao tác quan trọng có thể thêm CSRF token hoặc kiểm tra header `Origin`.

Các thuộc tính cookie cần nắm:

| Thuộc tính | Tác dụng |
|---|---|
| `HttpOnly` | JS không đọc được → chống đánh cắp qua XSS |
| `Secure` | Chỉ gửi qua HTTPS |
| `SameSite=Lax` | Không gửi trong request cross-site, trừ điều hướng cấp cao nhất bằng GET (bấm link). Là mặc định ở nhiều trình duyệt hiện đại khi không ghi rõ |
| `SameSite=Strict` | Không bao giờ gửi trong request cross-site, kể cả bấm link từ trang khác |
| `SameSite=None` | Luôn gửi, bắt buộc kèm `Secure`; chỉ dùng khi thật sự cần cross-site |
| `Path` | Chỉ gửi cho đường dẫn này, ví dụ `Path=/api/auth` cho refresh token |
| `Max-Age` / `Expires` | Thời gian sống; không có thì là session cookie, mất khi đóng trình duyệt |

**Khuyến nghị phổ biến cho web app:** refresh token (hoặc session ID) trong cookie `HttpOnly; Secure; SameSite=Lax` (hoặc `Strict`), giới hạn `Path`. Access token có thể cũng nằm trong cookie httpOnly, hoặc **chỉ giữ trong bộ nhớ JS** (biến, React state), mất khi reload, rồi lấy lại bằng `/auth/refresh`. Dù chọn gì, **chống XSS vẫn là ưu tiên số một** (CSP, không dùng `dangerouslySetInnerHTML` với dữ liệu người dùng), vì XSS phá được gần như mọi cơ chế. Xem [bảo mật frontend](#/frontend/middle/frontend-security).
:::
:::en
## 4. Where to store tokens: httpOnly cookie or localStorage?

This is a classic interview question. The two threats to weigh are **XSS** and **CSRF**.

**localStorage / sessionStorage:**
- Readable by JavaScript, so **any script running on the page** (via an XSS bug, or a compromised npm package) can read the token and send it away. The attacker then uses it from their own machine, even after the user closes the tab.
- Not sent automatically, so not vulnerable to CSRF.

**Cookie with `HttpOnly`:**
- JavaScript **can't read it** (`document.cookie` doesn't show it), so XSS can't steal the token. XSS can still send requests *as* the user while the page is open, but can't carry the token away.
- The browser sends it automatically, so you must defend against **CSRF**: use `SameSite=Lax` or `Strict`, and for sensitive actions consider a CSRF token or checking the `Origin` header.

Cookie attributes to know:

| Attribute | Effect |
|---|---|
| `HttpOnly` | Not readable by JS → protects against theft via XSS |
| `Secure` | Sent only over HTTPS |
| `SameSite=Lax` | Not sent on cross-site requests, except top-level GET navigations (clicking a link). The default in many modern browsers when unspecified |
| `SameSite=Strict` | Never sent on cross-site requests, not even when following a link from another site |
| `SameSite=None` | Always sent; requires `Secure`; use only when you truly need cross-site |
| `Path` | Sent only for this path, e.g. `Path=/api/auth` for the refresh token |
| `Max-Age` / `Expires` | Lifetime; without it, it's a session cookie that disappears when the browser closes |

**Common recommendation for web apps:** keep the refresh token (or session ID) in an `HttpOnly; Secure; SameSite=Lax` (or `Strict`) cookie with a restricted `Path`. The access token can also live in an httpOnly cookie, or **only in JS memory** (a variable, React state), lost on reload and recovered via `/auth/refresh`. Whatever you choose, **preventing XSS remains priority one** (CSP, no `dangerouslySetInnerHTML` with user data), because XSS defeats almost every mechanism. See [frontend security](#/frontend/middle/frontend-security).
:::

:::vi
## 5. Refresh token rotation và phát hiện tái sử dụng

**Rotation (xoay vòng)**: mỗi lần dùng refresh token để lấy access token mới, server **cấp luôn một refresh token mới và vô hiệu hóa cái cũ**. Mỗi refresh token chỉ dùng được một lần.

**Phát hiện tái sử dụng (reuse detection)**: các refresh token sinh ra từ cùng một lần đăng nhập thuộc một "family". Nếu server thấy một refresh token **đã dùng rồi** được gửi lại, nghĩa là có hai bên đang giữ nó: người dùng thật và kẻ trộm. Server không biết ai là ai, nên **thu hồi toàn bộ family**, buộc đăng nhập lại. Kẻ trộm mất quyền truy cập dù họ dùng token trước.

Cách lưu ở server: lưu **hash** của refresh token (không lưu bản gốc, giống mật khẩu), kèm `userId`, `familyId`, `expiresAt`, `usedAt`/`revokedAt`. Refresh token nên là chuỗi ngẫu nhiên đủ dài (ví dụ 32 byte từ `crypto.randomBytes`), không nhất thiết là JWT.

Một chi tiết thực tế: khi người dùng mở nhiều tab, hai tab có thể cùng gọi refresh gần như đồng thời với cùng một token, và tab thứ hai bị coi là "tái sử dụng". Cách xử lý thường gặp: ở client chỉ cho một request refresh chạy tại một thời điểm (chia sẻ promise); ở server có thể cho phép một khoảng ân hạn rất ngắn cho token vừa bị xoay.
:::
:::en
## 5. Refresh token rotation and reuse detection

**Rotation**: every time a refresh token is used to get a new access token, the server **also issues a new refresh token and invalidates the old one**. Each refresh token works exactly once.

**Reuse detection**: refresh tokens descending from the same login form a "family". If the server sees an **already-used** refresh token presented again, two parties hold it: the real user and a thief. The server can't tell which is which, so it **revokes the whole family** and forces a new login. The thief loses access even if they used the token first.

Server-side storage: store a **hash** of the refresh token (not the raw value, just like passwords), along with `userId`, `familyId`, `expiresAt`, `usedAt`/`revokedAt`. A refresh token should be a long random string (e.g. 32 bytes from `crypto.randomBytes`); it doesn't need to be a JWT.

A practical detail: with several tabs open, two tabs may call refresh almost simultaneously with the same token, and the second one looks like "reuse". Common fixes: on the client, allow only one refresh request at a time (share the promise); on the server, optionally allow a very short grace period for a just-rotated token.
:::

:::vi
### Đi qua một kịch bản bị đánh cắp

Giả sử An đăng nhập lúc 9:00 và nhận refresh token `R1`. Kẻ tấn công bằng cách nào đó lấy được bản sao của `R1` (ví dụ từ một máy dùng chung). Bảng dưới đây theo dõi trạng thái các bản ghi trong bảng `refresh_tokens` (cùng `familyId = F`) sau từng sự kiện:

| Thời điểm | Sự kiện | Server kiểm tra | Trạng thái bản ghi sau sự kiện | Kết quả |
|---|---|---|---|---|
| 9:00 | An đăng nhập | Mật khẩu đúng | `R1`: active | An có `R1` |
| 9:15 | Kẻ trộm gửi `R1` lên `/refresh` | `R1` active, chưa dùng | `R1`: used; `R2`: active | Kẻ trộm có `R2` và access token mới |
| 9:16 | Access token của An hết hạn, app gửi `R1` | `R1` **đã used** → tái sử dụng | `R1`, `R2`: **revoked** | An nhận 401, phải đăng nhập lại |
| 9:20 | Kẻ trộm gửi `R2` | `R2` revoked | không đổi | Kẻ trộm bị từ chối |
| 9:21 | An đăng nhập lại | Mật khẩu đúng | family mới `G`: `R3` active | An dùng tiếp bình thường |

Hãy để ý hai điều. Thứ nhất, kẻ trộm đã "thắng" lượt đầu và dùng được hệ thống trong vài phút, giới hạn bởi tuổi thọ access token. Rotation không ngăn được việc này, nó chỉ **phát hiện và cắt** sớm. Thứ hai, server thu hồi cả `R2`, token mà An chưa từng thấy. Nếu chỉ từ chối `R1`, kẻ trộm sẽ tiếp tục dùng `R2` mãi. Đó là lý do phải gom token theo family.

Nếu An không bao giờ mở lại app thì sao? Kẻ trộm cứ xoay vòng `R2`, `R3`... và không ai gửi token cũ lên. Reuse detection chỉ hoạt động khi người dùng thật quay lại. Vì vậy vẫn cần thêm **thời hạn tuyệt đối** cho family (ví dụ bắt đăng nhập lại sau 30 ngày dù vẫn refresh đều), và thu hồi toàn bộ khi người dùng đổi mật khẩu.

### Vì sao phải dùng transaction

Endpoint `/refresh` làm ba việc: đọc bản ghi, đánh dấu `usedAt`, tạo token mới. Nếu hai request cùng token đến gần như đồng thời và cả hai cùng **đọc** lúc `usedAt` còn rỗng, cả hai đều qua kiểm tra và cùng tạo token mới: family bị "tách nhánh", và reuse detection bị qua mặt. Cách sửa: dùng một câu `UPDATE ... SET used_at = now() WHERE id = ? AND used_at IS NULL` và kiểm tra số dòng bị ảnh hưởng. Chỉ request nào cập nhật được đúng 1 dòng mới được phát token mới. Database đảm bảo phép cập nhật có điều kiện này là nguyên tử với một dòng.

Vòng đời của một bản ghi refresh token có thể vẽ thành máy trạng thái:
:::
:::en
### Walking through a theft scenario

Say An logs in at 9:00 and receives refresh token `R1`. An attacker somehow gets a copy of `R1` (say, from a shared machine). The table tracks the records in the `refresh_tokens` table (all with `familyId = F`) after each event:

| Time | Event | Server check | Records after the event | Outcome |
|---|---|---|---|---|
| 9:00 | An logs in | Password correct | `R1`: active | An holds `R1` |
| 9:15 | Thief sends `R1` to `/refresh` | `R1` active, unused | `R1`: used; `R2`: active | Thief gets `R2` and a new access token |
| 9:16 | An's access token expires, app sends `R1` | `R1` **already used** → reuse | `R1`, `R2`: **revoked** | An gets 401 and must log in again |
| 9:20 | Thief sends `R2` | `R2` revoked | unchanged | Thief is rejected |
| 9:21 | An logs in again | Password correct | new family `G`: `R3` active | An continues normally |

Notice two things. First, the thief "won" the first round and used the system for a few minutes, bounded by the access token's lifetime. Rotation doesn't prevent that; it **detects and cuts it off** early. Second, the server also revokes `R2`, a token An never saw. If it only rejected `R1`, the thief would keep using `R2` forever. That's why tokens are grouped into families.

What if An never opens the app again? The thief keeps rotating `R2`, `R3`... and nobody ever presents an old token. Reuse detection only works when the real user comes back. So you still want an **absolute lifetime** for the family (e.g. force a new login after 30 days even with regular refreshes), and revoke everything when the user changes their password.

### Why you need a transaction

The `/refresh` endpoint does three things: read the record, set `usedAt`, issue a new token. If two requests with the same token arrive almost simultaneously and both **read** while `usedAt` is still empty, both pass the check and both issue a new token: the family "forks" and reuse detection is bypassed. The fix: use a single `UPDATE ... SET used_at = now() WHERE id = ? AND used_at IS NULL` and check the affected row count. Only the request that updated exactly one row gets a new token. The database guarantees that this conditional update on a single row is atomic.

The lifecycle of one refresh token record can be drawn as a state machine:
:::

```mermaid
stateDiagram-v2
    [*] --> Active: issued at login or rotation
    Active --> Used: presented to /refresh, new token issued
    Active --> Revoked: logout, password change, family revoked
    Active --> Expired: expiresAt passed
    Used --> Revoked: same token presented again, revoke family
    Used --> [*]
    Revoked --> [*]
    Expired --> [*]
```

:::vi
Sơ đồ tuần tự dưới đây cho thấy cùng kịch bản đó từ góc nhìn các bên tham gia: một lần refresh hợp lệ có xoay vòng, rồi một lần tái sử dụng bị phát hiện.
:::
:::en
The sequence diagram below shows the same scenario from the participants' side: a valid refresh with rotation, then a detected reuse.
:::

```mermaid
sequenceDiagram
    participant T as Thief
    participant A as Real user app
    participant API as Auth API
    participant DB as refresh_tokens
    T->>API: POST /api/auth/refresh with R1
    API->>DB: UPDATE R1 set used_at where used_at is null
    DB-->>API: 1 row updated
    API->>DB: insert R2 in family F
    API-->>T: new access token and cookie R2
    A->>API: POST /api/auth/refresh with R1
    API->>DB: UPDATE R1 set used_at where used_at is null
    DB-->>API: 0 rows, R1 already used
    API->>DB: revoke every token in family F
    API-->>A: 401 reuse detected, clear cookie
    T->>API: POST /api/auth/refresh with R2
    API-->>T: 401 revoked
```

:::vi
## 6. Code phía server (Express)
:::
:::en
## 6. Server code (Express)
:::

```ts
// server/src/modules/auth/auth.routes.ts
import { Router } from 'express'
import crypto from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { config } from '../../config'
import { db } from '../../db'

export const auth = Router()

const ACCESS_TTL_SECONDS = 15 * 60
const REFRESH_TTL_MS = 14 * 24 * 60 * 60 * 1000
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

function signAccess(userId: string) {
  return jwt.sign({ sub: userId }, config.JWT_SECRET, { expiresIn: ACCESS_TTL_SECONDS })
}

async function issueRefresh(userId: string, familyId: string) {
  const token = crypto.randomBytes(32).toString('base64url')
  await db.refreshToken.create({
    data: { tokenHash: sha256(token), userId, familyId, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
  })
  return token
}

function setRefreshCookie(res: import('express').Response, token: string) {
  res.cookie('refresh_token', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api/auth', // only sent to refresh/logout endpoints
    maxAge: REFRESH_TTL_MS,
  })
}

auth.post('/login', async (req, res) => {
  const { email, password } = req.body ?? {}
  const user = typeof email === 'string' ? await db.user.findUnique({ where: { email } }) : null
  // same message for "no such user" and "wrong password" to avoid account enumeration
  if (!user || !(await bcrypt.compare(String(password ?? ''), user.passwordHash))) {
    return res.status(401).json({ error: 'invalid email or password' })
  }
  const refresh = await issueRefresh(user.id, crypto.randomUUID())
  setRefreshCookie(res, refresh)
  res.json({ accessToken: signAccess(user.id), user: { id: user.id, email: user.email } })
})

auth.post('/refresh', async (req, res) => {
  const raw = req.cookies?.refresh_token
  if (!raw) return res.status(401).json({ error: 'no refresh token' })

  const stored = await db.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } })
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    return res.status(401).json({ error: 'invalid refresh token' })
  }
  // atomic claim: only one request can flip usedAt from null to now
  const claimed = await db.refreshToken.updateMany({
    where: { id: stored.id, usedAt: null },
    data: { usedAt: new Date() },
  })
  if (claimed.count !== 1) {
    // reuse detected: someone else already used this token -> kill the whole family
    await db.refreshToken.updateMany({ where: { familyId: stored.familyId }, data: { revokedAt: new Date() } })
    res.clearCookie('refresh_token', { path: '/api/auth' })
    return res.status(401).json({ error: 'refresh token reuse detected' })
  }
  const next = await issueRefresh(stored.userId, stored.familyId) // rotation
  setRefreshCookie(res, next)
  res.json({ accessToken: signAccess(stored.userId) })
})

auth.post('/logout', async (req, res) => {
  const raw = req.cookies?.refresh_token
  if (raw) {
    const stored = await db.refreshToken.findUnique({ where: { tokenHash: sha256(raw) } })
    if (stored) {
      await db.refreshToken.updateMany({ where: { familyId: stored.familyId }, data: { revokedAt: new Date() } })
    }
  }
  res.clearCookie('refresh_token', { path: '/api/auth' })
  res.status(204).end()
})
```

```ts
// server/src/middleware/requireAuth.ts
import type { RequestHandler } from 'express'
import jwt from 'jsonwebtoken'
import { config } from '../config'

export const requireAuth: RequestHandler = (req, res, next) => {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return res.status(401).json({ error: 'missing token' })
  try {
    const payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as { sub: string }
    req.user = { id: payload.sub }
    next()
  } catch {
    res.status(401).json({ error: 'invalid or expired token' }) // client will try /auth/refresh
  }
}
```

:::vi
Ghi chú: cần `cookie-parser` để đọc `req.cookies`. Code trên giản lược; phép "claim" bằng `updateMany` có điều kiện `usedAt: null` là chỗ chống race condition đã nói ở mục 5; ở production nên bọc cả việc claim và tạo token mới trong một transaction, và thêm rate limit cho `/login` để chống dò mật khẩu.

## 7. Code phía client (React)

Client giữ access token trong bộ nhớ, tự gắn vào header, và khi gặp `401` thì gọi refresh **một lần** rồi thử lại request. Nhiều request cùng gặp 401 sẽ chờ chung một promise refresh.
:::
:::en
Note: you need `cookie-parser` to read `req.cookies`. The code above is simplified; the conditional `updateMany` with `usedAt: null` is the race-condition guard from section 5; in production, wrap the claim and the new token's creation in one transaction, and add rate limiting to `/login` against password guessing.

## 7. Client code (React)

The client keeps the access token in memory, attaches it to the header, and on a `401` calls refresh **once** and retries the request. Several requests hitting 401 together wait on a single shared refresh promise.
:::

```ts
// client/src/lib/http.ts
const API = import.meta.env.VITE_API_URL
let accessToken: string | null = null // memory only: not in localStorage
let refreshing: Promise<boolean> | null = null

export const setAccessToken = (t: string | null) => { accessToken = t }

async function refresh(): Promise<boolean> {
  // dedupe: concurrent 401s share one refresh call
  refreshing ??= fetch(`${API}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (res) => {
      if (!res.ok) return false
      setAccessToken((await res.json()).accessToken)
      return true
    })
    .catch(() => false)
    .finally(() => { refreshing = null })
  return refreshing
}

export async function http(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
  const headers = new Headers(init.headers)
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  const res = await fetch(`${API}${path}`, { ...init, headers, credentials: 'include' })

  if (res.status === 401 && !retried && (await refresh())) {
    return http(path, init, true) // retry once with the new token
  }
  if (res.status === 401) window.dispatchEvent(new Event('auth:logout')) // let the app redirect to /login
  return res
}

// on app start (page reload): try to restore the session silently
export const restoreSession = () => refresh()
```

```tsx
// client/src/app/AuthProvider.tsx (simplified)
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { restoreSession } from '../lib/http'

type AuthState = { status: 'loading' | 'authenticated' | 'anonymous' }
const AuthContext = createContext<AuthState>({ status: 'loading' })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  useEffect(() => {
    restoreSession().then((ok) => setState({ status: ok ? 'authenticated' : 'anonymous' }))
    const onLogout = () => setState({ status: 'anonymous' })
    window.addEventListener('auth:logout', onLogout)
    return () => window.removeEventListener('auth:logout', onLogout)
  }, [])

  if (state.status === 'loading') return <p>Loading…</p> // avoid flashing the login page
  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
```

:::vi
## 8. Khi access token hết hạn giữa chừng: dòng thời gian phía client

Giả sử dashboard mở lúc 9:00 và cùng lúc gọi ba API: `/orders`, `/profile`, `/stats`. Access token hết hạn lúc 9:15. Lúc 9:16 người dùng bấm "làm mới", ba request lại cùng đi. Theo dõi hàm `http()` ở trên:

| Bước | Việc xảy ra | `accessToken` | `refreshing` |
|---|---|---|---|
| 1 | Ba request đi với token cũ `A1` | `A1` (hết hạn) | `null` |
| 2 | `/orders` nhận 401 trước, gọi `refresh()` | `A1` | promise P (đang chạy) |
| 3 | `/profile` và `/stats` nhận 401, gọi `refresh()` | `A1` | vẫn là P: `??=` thấy P đã có nên **không** tạo request mới |
| 4 | `/api/auth/refresh` trả 200, cookie xoay sang `R2` | `A2` | P resolve `true`, `finally` đặt lại `null` |
| 5 | Ba request được gửi lại, mỗi cái đúng một lần, với `A2` | `A2` | `null` |
| 6 | Ba request trả 200, giao diện cập nhật | `A2` | `null` |

Nếu không chia sẻ promise, bước 3 sẽ gửi thêm hai request refresh cùng mang `R1`. Request đầu xoay `R1` thành `R2`; hai request sau mang `R1` đã dùng nên bị coi là **tái sử dụng**, và server thu hồi cả family: người dùng thật bị đăng xuất vì chính app của mình. Đây là lỗi rất hay gặp khi mới cài đặt rotation.

Lưu ý promise dùng chung này chỉ có tác dụng **trong một tab**. Hai tab là hai bản JS riêng, mỗi tab có biến `refreshing` riêng. Nếu cả hai cùng refresh, server cần khoảng ân hạn ngắn đã nhắc ở mục 5, hoặc các tab phối hợp qua `BroadcastChannel` hay Web Locks API để chỉ một tab refresh.

Cờ `retried` chặn vòng lặp vô hạn: request đã thử lại mà vẫn 401 thì không refresh nữa. Bản thân request refresh cũng đi bằng `fetch` trực tiếp, không qua `http()`, nên 401 của nó không bao giờ kích hoạt một lần refresh khác.

**Khi tải lại trang**, mọi biến JS mất hết. Trình tự khôi phục:
1. React mount `AuthProvider` với trạng thái `loading`, chưa render route nào.
2. `restoreSession()` gọi `/api/auth/refresh`. Trình duyệt tự gắn cookie `refresh_token` vì path khớp.
3. Nếu thành công: có access token mới, trạng thái thành `authenticated`, render app.
4. Nếu 401 (hết hạn, bị thu hồi): trạng thái `anonymous`, router chuyển tới `/login`.

Trạng thái `loading` ở bước 1 là thứ ngăn hiện tượng trang login "nháy" lên trong tích tắc trước khi phiên được khôi phục. Sơ đồ dưới đây là logic của `http()`.
:::
:::en
## 8. When the access token expires mid-session: the client-side timeline

Say a dashboard opens at 9:00 and calls three APIs at once: `/orders`, `/profile`, `/stats`. The access token expires at 9:15. At 9:16 the user clicks "refresh" and the three requests go out again. Follow the `http()` function above:

| Step | What happens | `accessToken` | `refreshing` |
|---|---|---|---|
| 1 | Three requests go out with the old token `A1` | `A1` (expired) | `null` |
| 2 | `/orders` gets 401 first and calls `refresh()` | `A1` | promise P (in flight) |
| 3 | `/profile` and `/stats` get 401 and call `refresh()` | `A1` | still P: `??=` sees P already exists, so **no** new request |
| 4 | `/api/auth/refresh` returns 200, the cookie rotates to `R2` | `A2` | P resolves `true`, `finally` resets it to `null` |
| 5 | The three requests are retried, each exactly once, with `A2` | `A2` | `null` |
| 6 | The three requests return 200, the UI updates | `A2` | `null` |

Without the shared promise, step 3 would send two more refresh requests carrying `R1`. The first rotates `R1` into `R2`; the other two carry an already-used `R1`, so they count as **reuse** and the server revokes the whole family: the real user gets logged out by their own app. This is a very common bug when rotation is first introduced.

Note that the shared promise only works **within one tab**. Two tabs are two separate JS instances, each with its own `refreshing` variable. If both refresh at once, the server needs the short grace period mentioned in section 5, or the tabs coordinate through `BroadcastChannel` or the Web Locks API so only one of them refreshes.

The `retried` flag prevents an infinite loop: a retried request that still gets 401 doesn't refresh again. The refresh request itself goes through `fetch` directly, not `http()`, so its own 401 never triggers another refresh.

**On page reload**, every JS variable is gone. The restore sequence:
1. React mounts `AuthProvider` in the `loading` state and renders no routes yet.
2. `restoreSession()` calls `/api/auth/refresh`. The browser attaches the `refresh_token` cookie automatically because the path matches.
3. On success: a new access token, state becomes `authenticated`, the app renders.
4. On 401 (expired, revoked): state becomes `anonymous`, the router goes to `/login`.

The `loading` state in step 1 is what prevents the login page from "flashing" for a moment before the session is restored. The diagram below is the logic of `http()`.
:::

```mermaid
flowchart TD
    A["http(path) called"] --> B["Attach Authorization Bearer accessToken"]
    B --> C["fetch with credentials include"]
    C --> D{"Status 401?"}
    D -- "No" --> E["Return response"]
    D -- "Yes" --> F{"Already retried?"}
    F -- "Yes" --> L["Dispatch auth:logout, go to /login"]
    F -- "No" --> G{"Refresh already in flight?"}
    G -- "Yes" --> H["Await the shared promise"]
    G -- "No" --> I["POST /api/auth/refresh, store the promise"]
    I --> H
    H --> J{"Refresh succeeded?"}
    J -- "Yes" --> K["Retry once with the new token"]
    K --> C
    J -- "No" --> L
```

:::vi
## 9. Thực tế

- **Ẩn route ở frontend không phải là bảo mật.** `ProtectedRoute` chỉ là UX; dữ liệu phải được backend bảo vệ bằng kiểm tra quyền ở từng endpoint.
- **Thông báo lỗi login chung chung**: "Email hoặc mật khẩu không đúng" để không lộ email nào đã đăng ký.
- **Rate limit và khóa tạm** cho endpoint login, quên mật khẩu.
- **Đổi mật khẩu hoặc phát hiện bất thường** → thu hồi mọi refresh token của user.
- **Không đặt dữ liệu nhạy cảm trong JWT payload**: payload chỉ được mã hóa base64url, ai cũng giải mã được.
- **Cố định thuật toán khi verify JWT** (ví dụ `algorithms: ['HS256']`) để tránh tấn công đổi thuật toán.
- **Nếu frontend và API khác site**, cookie cần `SameSite=None; Secure` và CORS có credentials (xem [CORS](#/fullstack/fresher/cors)); nhưng tốt nhất là đưa API về cùng site (ví dụ `app.com` và `api.app.com`) hoặc qua reverse proxy cùng origin.
- **Cân nhắc dịch vụ hoặc thư viện auth có sẵn** cho sản phẩm thật; tự viết auth là nơi rất dễ mắc lỗi tinh vi.
:::
:::en
## 9. In practice

- **Hiding routes on the frontend isn't security.** A `ProtectedRoute` is just UX; data must be protected by the backend with permission checks on every endpoint.
- **Generic login errors**: "Invalid email or password", so you don't reveal which emails are registered.
- **Rate limiting and temporary lockout** on login and password-reset endpoints.
- **Password change or detected anomaly** → revoke all of the user's refresh tokens.
- **No sensitive data in the JWT payload**: it's only base64url-encoded; anyone can decode it.
- **Pin the algorithm when verifying JWTs** (e.g. `algorithms: ['HS256']`) to prevent algorithm-confusion attacks.
- **If the frontend and API are on different sites**, cookies need `SameSite=None; Secure` and CORS with credentials (see [CORS](#/fullstack/fresher/cors)); but it's better to keep the API on the same site (e.g. `app.com` and `api.app.com`) or behind a same-origin reverse proxy.
- **Consider an existing auth service or library** for real products; hand-rolled auth is where subtle bugs thrive.
:::

:::vi
## 10. Lỗi hay gặp

- Lưu access token sống dài (vài ngày) trong localStorage, không có refresh, không thu hồi được.
- Refresh token không xoay vòng, không lưu ở server: bị lộ là kẻ tấn công dùng đến khi hết hạn.
- Logout chỉ xóa token ở client, server vẫn chấp nhận refresh token cũ.
- Nhiều request cùng gặp 401 và mỗi cái tự gọi refresh, làm token xoay vòng chồng chéo và tự kích hoạt reuse detection.
- Vòng lặp vô hạn: request `/auth/refresh` bị 401 lại kích hoạt refresh.
- Cookie thiếu `Secure` hoặc `HttpOnly`; dùng `SameSite=None` khi không cần.
- Kiểm tra quyền chỉ ở frontend, backend tin `role` gửi từ client.
- Khi reload trang, app hiện trang login trong tích tắc trước khi khôi phục phiên (nên có trạng thái "loading").
:::
:::en
## 10. Common mistakes

- Storing a long-lived (days) access token in localStorage with no refresh and no way to revoke it.
- Refresh tokens that aren't rotated or tracked server-side: once leaked, the attacker uses them until expiry.
- Logout that only deletes the token on the client while the server still accepts the old refresh token.
- Several requests hitting 401 and each calling refresh on its own, causing overlapping rotations that trigger reuse detection.
- An infinite loop: a 401 from `/auth/refresh` itself triggering another refresh.
- Cookies missing `Secure` or `HttpOnly`; using `SameSite=None` when it isn't needed.
- Checking permissions only on the frontend, with the backend trusting a `role` sent by the client.
- On reload, the app flashes the login page before restoring the session (have a "loading" state).
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Lưu JWT ở localStorage hay cookie? / Should you store a JWT in localStorage or a cookie?</summary>

:::vi
Tôi ưu tiên cookie `HttpOnly; Secure; SameSite=Lax` cho token sống dài như refresh token, vì JavaScript không đọc được nên XSS không lấy cắp mang đi được. Đổi lại, cookie tự gửi nên phải chống CSRF, và `SameSite` cùng kiểm tra `Origin` hoặc CSRF token giải quyết phần lớn. localStorage không bị CSRF nhưng bất kỳ script nào trên trang cũng đọc được token. Access token sống ngắn có thể giữ trong bộ nhớ. Dù cách nào thì chống XSS vẫn quan trọng nhất, vì XSS vẫn có thể gửi request thay người dùng.
:::
:::en
I prefer an `HttpOnly; Secure; SameSite=Lax` cookie for long-lived tokens like the refresh token, because JavaScript can't read it, so XSS can't steal it. The trade-off is that cookies are sent automatically, so you need CSRF protection; `SameSite` plus an `Origin` check or CSRF token covers most of it. localStorage avoids CSRF, but any script on the page can read the token. A short-lived access token can be kept in memory. Either way, preventing XSS matters most, because XSS can still send requests as the user.
:::

</details>

<details>
<summary>Q2. Vì sao cần cả access token và refresh token? / Why have both an access token and a refresh token?</summary>

:::vi
Access token được verify bằng chữ ký nên không cần tra database, nhanh, nhưng không thu hồi được trước khi hết hạn. Vì vậy cho nó sống ngắn, khoảng vài phút, để nếu lộ thì thiệt hại nhỏ. Refresh token sống dài để người dùng không phải đăng nhập lại liên tục, và mỗi lần dùng đều được server kiểm tra với bản lưu trong database, nên thu hồi được khi logout, đổi mật khẩu hay phát hiện bị đánh cắp. Kết hợp hai cái cho cả hiệu năng lẫn khả năng kiểm soát.
:::
:::en
The access token is verified by signature, so no database lookup and it's fast, but it can't be revoked before expiry. So it's kept short-lived, a few minutes, limiting damage if it leaks. The refresh token is long-lived so users don't log in constantly, and every use is checked against the server's stored record, so it can be revoked on logout, password change or theft. Together they give both performance and control.
:::

</details>

<details>
<summary>Q3. Refresh token rotation là gì và nó giúp phát hiện token bị đánh cắp thế nào? / What is refresh token rotation and how does it detect theft?</summary>

:::vi
Rotation là mỗi lần dùng refresh token thì server cấp một refresh token mới và đánh dấu cái cũ đã dùng, nên mỗi token chỉ dùng được một lần. Nếu kẻ trộm và người dùng cùng giữ một token, sớm muộn một bên sẽ gửi token đã bị dùng. Server thấy token đã dùng xuất hiện lại thì biết có tái sử dụng và thu hồi cả family token của phiên đó, buộc đăng nhập lại. Cần xử lý trường hợp nhiều tab refresh đồng thời để không tự khóa người dùng thật.
:::
:::en
Rotation means every time a refresh token is used, the server issues a new one and marks the old one as used, so each token works only once. If a thief and the user both hold a token, sooner or later one of them presents an already-used token. The server sees that reuse and revokes the whole token family for that session, forcing a new login. You need to handle multiple tabs refreshing concurrently so the real user doesn't lock themselves out.
:::

</details>

<details>
<summary>Q4. Access token hết hạn khi người dùng đang thao tác. Frontend xử lý thế nào? / The access token expires while the user is working. How does the frontend handle it?</summary>

:::vi
Tôi đặt logic trong HTTP client chung. Khi một request nhận 401, client gọi `/auth/refresh` với refresh token trong cookie httpOnly, lấy access token mới rồi thử lại request gốc đúng một lần. Nếu nhiều request cùng bị 401, chúng chờ chung một promise refresh thay vì mỗi cái gọi một lần. Nếu refresh cũng thất bại thì xóa trạng thái đăng nhập và chuyển về trang login, nếu được thì giữ lại đường dẫn hiện tại để quay lại sau. Request refresh không được tự kích hoạt refresh để tránh vòng lặp.
:::
:::en
I put the logic in the shared HTTP client. When a request gets a 401, the client calls `/auth/refresh` with the refresh token from the httpOnly cookie, gets a new access token and retries the original request exactly once. If several requests get 401 together, they wait on one shared refresh promise instead of each calling it. If refresh fails too, I clear the auth state and redirect to login, ideally remembering the current path to return to. The refresh request itself must never trigger a refresh, to avoid loops.
:::

</details>

<details>
<summary>Q5. Logout với JWT hoạt động thế nào nếu JWT là stateless? / How does logout work with JWTs if they're stateless?</summary>

:::vi
Ở client, xóa access token trong bộ nhớ và gọi endpoint logout để server xóa cookie. Ở server, thu hồi refresh token, hoặc cả family, trong database, nên không thể lấy access token mới nữa. Access token đã phát vẫn hợp lệ đến khi hết hạn, đó là lý do nó phải sống ngắn. Nếu cần thu hồi tức thì, có thể dùng denylist theo `jti` trong Redis hoặc lưu "phiên bản token" của user, nhưng khi đó đã mất một phần lợi ích stateless; lúc ấy cũng nên cân nhắc dùng session luôn.
:::
:::en
On the client, clear the in-memory access token and call the logout endpoint so the server clears the cookie. On the server, revoke the refresh token, or its whole family, in the database, so no new access tokens can be obtained. Already-issued access tokens remain valid until expiry, which is why they must be short-lived. For instant revocation you can keep a denylist by `jti` in Redis or a per-user "token version", but that gives up part of the stateless benefit; at that point consider plain sessions.
:::

</details>

<details>
<summary>Q6. Session cookie hay JWT, bạn chọn cái nào cho một web app? / Session cookies or JWTs, which would you pick for a web app?</summary>

:::vi
Với web app thông thường mà frontend và backend cùng site, tôi chọn session cookie: đơn giản, thu hồi ngay khi logout, không phải lo refresh và rotation; chi phí tra Redis mỗi request thường không đáng kể. Tôi cân nhắc access/refresh token khi có nhiều loại client như mobile app, khi API phục vụ nhiều domain, hoặc khi nhiều service cần tự xác minh danh tính mà không gọi về một session store chung. Lựa chọn dựa trên bài toán, không phải vì JWT nghe hiện đại hơn.
:::
:::en
For a typical web app where frontend and backend share a site, I'd choose session cookies: simple, instantly revocable on logout, no refresh or rotation to worry about; the per-request Redis lookup is usually negligible. I'd consider access/refresh tokens when there are several kinds of clients like mobile apps, when the API serves many domains, or when many services need to verify identity without calling a shared session store. The choice depends on the problem, not on JWTs sounding more modern.
:::

</details>

:::vi
## 12. Tóm tắt

- Hai mô hình: session cookie (đơn giản, thu hồi ngay) và access + refresh token (stateless, hợp nhiều client).
- Access token sống ngắn; refresh token sống dài, lưu hash ở server, thu hồi được.
- Ưu tiên cookie `HttpOnly; Secure; SameSite` cho token sống dài; localStorage dễ bị lấy cắp qua XSS.
- Cookie cần chống CSRF; mọi cách lưu đều cần chống XSS.
- Refresh token rotation + reuse detection: dùng lại token cũ → thu hồi cả family.
- Client: gắn token tự động, gặp 401 thì refresh một lần (chia sẻ promise) rồi retry; khôi phục phiên khi reload.
- Bảo vệ dữ liệu ở backend; ẩn route ở frontend chỉ là UX.
:::
:::en
## 12. Summary

- Two models: session cookies (simple, instantly revocable) and access + refresh tokens (stateless, suits many clients).
- Access tokens are short-lived; refresh tokens are long-lived, stored hashed on the server and revocable.
- Prefer `HttpOnly; Secure; SameSite` cookies for long-lived tokens; localStorage is exposed to theft via XSS.
- Cookies need CSRF defenses; every storage choice needs XSS defenses.
- Refresh token rotation + reuse detection: replaying an old token → revoke the whole family.
- Client: attach tokens automatically, on 401 refresh once (shared promise) then retry; restore the session on reload.
- Protect data on the backend; hiding routes on the frontend is only UX.
:::
