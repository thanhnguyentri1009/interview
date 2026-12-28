---
title_vi: JWT và OAuth 2.0
title_en: JWT and OAuth 2.0
summary_vi: JWT là định dạng token có chữ ký, OAuth 2.0 là khung ủy quyền cho phép ứng dụng truy cập tài nguyên thay người dùng. Bài này mổ xẻ cách server kiểm tra một JWT từng bước, vì sao JWT khó thu hồi, access và refresh token với rotation và reuse detection, cơ chế của các lỗ hổng như alg none và nhầm lẫn thuật toán, luồng Authorization Code với PKCE qua từng request, và OpenID Connect.
summary_en: A JWT is a signed token format; OAuth 2.0 is an authorization framework that lets apps access resources on a user's behalf. This article takes apart how a server verifies a JWT step by step, why JWTs are hard to revoke, access and refresh tokens with rotation and reuse detection, how attacks like alg none and algorithm confusion work, the Authorization Code flow with PKCE request by request, and OpenID Connect.
tags: jwt, oauth, openid-connect, auth, security, backend, interview
---

:::vi
## 1. Hai khái niệm hay bị trộn lẫn

Người mới thường nói "dùng OAuth hay dùng JWT?" như thể đó là hai lựa chọn thay thế nhau. Thực ra chúng ở hai tầng khác nhau:

- **JWT** (JSON Web Token, RFC 7519) là một **định dạng** token: một chuỗi chứa dữ liệu JSON kèm chữ ký. Nó có thể dùng ở bất cứ đâu cần một token tự chứa thông tin.
- **OAuth 2.0** (RFC 6749) là một **khung ủy quyền** (authorization framework): quy định cách một ứng dụng xin và nhận quyền truy cập tài nguyên của người dùng ở một hệ thống khác, mà **không cần biết mật khẩu** của người dùng. OAuth không bắt buộc token phải là JWT; nhiều hệ thống dùng token ngẫu nhiên (opaque).
- **OpenID Connect** (OIDC) là một lớp **xác thực** xây trên OAuth 2.0, dùng cho "Đăng nhập bằng Google/Facebook/GitHub". OIDC luôn dùng JWT cho **ID token**.

Câu hỏi thực sự mà JWT trả lời là: **làm sao một server tin được một token mà không cần tra database?** Với session truyền thống, server nhận một session ID ngẫu nhiên và phải tra kho session để biết đó là ai. Với JWT, thông tin "đây là user 42, quyền user, hết hạn lúc X" nằm ngay trong token, và chữ ký chứng minh thông tin đó do chính server cấp và chưa bị sửa. Toàn bộ ưu điểm và nhược điểm của JWT đều xuất phát từ đặc điểm này.

Bài này giả định bạn đã nắm khác biệt giữa session và token trong bài [Authentication vs authorization, session vs token](#/backend/fresher/auth-basics).
:::
:::en
## 1. Two concepts that get mixed up

Beginners often ask "should we use OAuth or JWT?" as if they were alternatives. They actually live at different layers:

- **JWT** (JSON Web Token, RFC 7519) is a token **format**: a string containing JSON data plus a signature. It can be used anywhere you need a self-contained token.
- **OAuth 2.0** (RFC 6749) is an **authorization framework**: it defines how an application requests and receives access to a user's resources on another system **without knowing the user's password**. OAuth doesn't require JWTs; many systems use random (opaque) tokens.
- **OpenID Connect** (OIDC) is an **authentication** layer built on OAuth 2.0, used for "Sign in with Google/Facebook/GitHub". OIDC always uses a JWT for the **ID token**.

The real question a JWT answers is: **how can a server trust a token without looking anything up in a database?** With a classic session, the server receives a random session ID and must consult the session store to know who it is. With a JWT, the information "this is user 42, role user, expires at X" is inside the token, and the signature proves the server itself issued it and nobody changed it. Every strength and weakness of JWTs follows from this.

This article assumes you know the difference between sessions and tokens from [Authentication vs authorization, sessions vs tokens](#/backend/fresher/auth-basics).
:::

:::vi
## 2. Cấu trúc một JWT

Một JWT gồm ba phần, mã hóa **Base64URL**, nối bằng dấu chấm: `header.payload.signature`.

- **Header**: thuật toán ký và loại token, ví dụ `{"alg": "HS256", "typ": "JWT"}`, có thể kèm `kid` (key ID).
- **Payload**: các **claim**, tức là thông tin về chủ thể. Có các claim đăng ký sẵn:
  - `sub` (subject): định danh người dùng.
  - `exp` (expiration): thời điểm hết hạn, tính bằng giây Unix.
  - `iat` (issued at), `nbf` (not before).
  - `iss` (issuer): ai cấp token; `aud` (audience): token dành cho ai.
  - `jti`: ID riêng của token, hữu ích để thu hồi.
  Ngoài ra có thể thêm claim tùy ý như `role`.
- **Signature**: chữ ký tính trên chuỗi `base64url(header) + "." + base64url(payload)`. Với **HS256**: `HMAC-SHA256(chuỗi đó, secret)`.

**Base64URL** là Base64 thay `+` bằng `-`, `/` bằng `_` và bỏ dấu `=` ở cuối, để token đặt được trong URL và header mà không cần escape. Nó là **encoding, không phải mã hóa**: header và payload **ai cũng giải mã đọc được**, không cần key. Chữ ký chỉ đảm bảo **toàn vẹn và nguồn gốc**: nếu ai đó sửa `"role": "user"` thành `"admin"`, chữ ký không còn khớp và server từ chối. JWT ký như vậy gọi là **JWS**. Loại JWT mã hóa nội dung là **JWE**, ít gặp hơn nhiều. Vì vậy: **không đặt dữ liệu nhạy cảm vào payload**.
:::
:::en
## 2. The structure of a JWT

A JWT has three **Base64URL**-encoded parts joined by dots: `header.payload.signature`.

- **Header**: the signing algorithm and token type, e.g. `{"alg": "HS256", "typ": "JWT"}`, possibly with a `kid` (key ID).
- **Payload**: the **claims**, information about the subject. Registered claims include:
  - `sub` (subject): the user's identifier.
  - `exp` (expiration): expiry time in Unix seconds.
  - `iat` (issued at), `nbf` (not before).
  - `iss` (issuer): who issued it; `aud` (audience): who it's meant for.
  - `jti`: a unique token ID, useful for revocation.
  You can add custom claims such as `role`.
- **Signature**: computed over the string `base64url(header) + "." + base64url(payload)`. For **HS256**: `HMAC-SHA256(that string, secret)`.

**Base64URL** is Base64 with `+` replaced by `-`, `/` by `_`, and trailing `=` removed, so the token fits in URLs and headers without escaping. It's **encoding, not encryption**: **anyone can decode and read** the header and payload without a key. The signature only guarantees **integrity and origin**: if someone changes `"role": "user"` to `"admin"`, the signature no longer matches and the server rejects it. A signed JWT like this is a **JWS**. A JWT with encrypted content is a **JWE**, far less common. Hence: **never put sensitive data in the payload**.
:::

```text
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MiIsInJvbGUiOiJ1c2VyIiwiZXhwIjoxNzY4NDY2MjAwfQ.<signature>
|-------------- header ---------------|------------------------ payload ------------------------|

header  -> {"alg":"HS256","typ":"JWT"}
payload -> {"sub":"42","role":"user","exp":1768466200}
```

:::vi
## 3. Server kiểm tra một JWT thế nào

Khi request mang header `Authorization: Bearer <token>` tới, một thư viện như `jsonwebtoken` làm các bước sau. Hiểu từng bước giúp bạn thấy mỗi lỗ hổng ở mục 6 chen vào chỗ nào:

1. **Tách** token theo dấu chấm thành ba phần. Không đủ ba phần thì từ chối.
2. **Giải mã header** để đọc `alg` (và `kid`). Lưu ý: tới đây header **chưa được xác minh**, nó do người gửi viết. Vì vậy server phải so `alg` với **danh sách thuật toán server cho phép**, không được để header quyết định.
3. **Chọn key**: với HS256 là secret của server; với RS256/ES256 là public key, tìm theo `kid` trong bộ key (JWKS) của issuer.
4. **Tính lại chữ ký** trên đúng chuỗi `phần1.phần2` mà token mang tới:
   - HS256: tính `HMAC-SHA256(phần1.phần2, secret)` rồi so với phần 3 (bằng phép so sánh constant-time).
   - RS256: dùng public key "mở" chữ ký ở phần 3 để kiểm tra nó khớp với SHA-256 của `phần1.phần2`. Chỉ ai giữ private key mới tạo được chữ ký như vậy.
5. **Chỉ khi chữ ký đúng**, mới giải mã và tin payload.
6. **Kiểm tra claim**: `exp` chưa qua (thường cho phép lệch đồng hồ vài giây), `nbf` đã tới, `iss` đúng issuer mong đợi, `aud` có chứa service của mình.
7. Lấy `sub`, `role`… gắn vào request. **Không có bước tra database nào.**

Bước 7 là điểm mạnh: mỗi service kiểm tra token chỉ bằng CPU, không cần gọi auth server hay database, nên rất hợp với nhiều service và scale ngang. Nhưng nó cũng là gốc của nhược điểm lớn nhất: **server không có chỗ nào để hỏi "token này còn hiệu lực không?"**. Token đã ký thì hợp lệ tới `exp`, kể cả khi user đã đăng xuất, đổi mật khẩu hay bị khóa. Mục 5 giải quyết vấn đề này. Sơ đồ dưới tóm tắt các bước.
:::
:::en
## 3. How a server verifies a JWT

When a request arrives with `Authorization: Bearer <token>`, a library such as `jsonwebtoken` performs these steps. Knowing each step shows you exactly where each attack in section 6 slips in:

1. **Split** the token on dots into three parts. Anything but three parts is rejected.
2. **Decode the header** to read `alg` (and `kid`). Note: at this point the header is **not yet verified**; the sender wrote it. So the server must check `alg` against **the list of algorithms the server allows**, never let the header decide.
3. **Pick the key**: for HS256 it's the server's secret; for RS256/ES256 it's a public key, looked up by `kid` in the issuer's key set (JWKS).
4. **Recompute the signature** over the exact `part1.part2` string the token carries:
   - HS256: compute `HMAC-SHA256(part1.part2, secret)` and compare with part 3 (in constant time).
   - RS256: use the public key to check that the signature in part 3 matches the SHA-256 of `part1.part2`. Only the private key holder can produce such a signature.
5. **Only if the signature is valid** decode and trust the payload.
6. **Check claims**: `exp` hasn't passed (usually allowing a few seconds of clock skew), `nbf` has arrived, `iss` is the expected issuer, `aud` includes this service.
7. Attach `sub`, `role`… to the request. **No database lookup anywhere.**

Step 7 is the strength: each service verifies tokens with CPU alone, without calling the auth server or a database, which suits many services and horizontal scaling. It's also the root of the biggest weakness: **the server has nowhere to ask "is this token still valid?"**. A signed token is valid until `exp`, even if the user logged out, changed their password or was banned. Section 5 deals with this. The diagram below sums up the steps.
:::

```mermaid
flowchart TD
    A["Bearer token received"] --> B{"Three dot-separated parts?"}
    B -- no --> R["401 Unauthorized"]
    B -- yes --> C{"Header alg in server allow-list?"}
    C -- no --> R
    C -- yes --> D["Select key: HMAC secret, or public key by kid from JWKS"]
    D --> E{"Recomputed signature matches?"}
    E -- no --> R
    E -- yes --> F{"exp, nbf, iss, aud all valid?"}
    F -- no --> R
    F -- yes --> G["Trust claims, attach user to request, no DB lookup"]
```

:::vi
### Thuật toán ký: đối xứng và bất đối xứng

- **HS256 (HMAC, đối xứng)**: cùng một secret để ký và kiểm tra. Đơn giản, nhanh, phù hợp khi chỉ một service vừa cấp vừa kiểm tra token. Nhược điểm: service nào kiểm tra được thì cũng **giả mạo được** token, vì cùng một secret. Có mười service thì secret nằm ở mười nơi.
- **RS256 / ES256 (bất đối xứng)**: auth server ký bằng **private key** và giữ nó ở một nơi duy nhất; các service khác kiểm tra bằng **public key**. Lộ public key không sao. Public key được công bố qua một **JWKS endpoint** (JSON Web Key Set), và `kid` trong header cho biết dùng key nào.

**Xoay vòng key (key rotation)** nhờ `kid` diễn ra không gián đoạn: auth server tạo key mới, công bố cả key cũ và mới trong JWKS, bắt đầu ký token mới bằng key mới. Service kiểm tra gặp `kid` lạ thì tải lại JWKS (thường có cache). Khi mọi token ký bằng key cũ đã hết hạn, gỡ key cũ khỏi JWKS.
:::
:::en
### Signing algorithms: symmetric and asymmetric

- **HS256 (HMAC, symmetric)**: one secret both signs and verifies. Simple and fast, fine when a single service both issues and verifies tokens. The downside: any service that can verify can also **forge** tokens, since it's the same secret. Ten services means the secret lives in ten places.
- **RS256 / ES256 (asymmetric)**: the auth server signs with a **private key** kept in one place; other services verify with the **public key**. Leaking the public key is harmless. It's published via a **JWKS endpoint** (JSON Web Key Set), and the header's `kid` says which key to use.

**Key rotation** via `kid` happens without downtime: the auth server creates a new key, publishes both old and new in the JWKS, and starts signing new tokens with the new key. A verifying service that sees an unknown `kid` refetches the JWKS (usually cached). Once all tokens signed with the old key have expired, the old key is removed from the JWKS.
:::

:::vi
## 4. Ví dụ code: cấp và kiểm tra JWT trong Express

Ví dụ dùng thư viện `jsonwebtoken`. Chú ý: luôn chỉ định **danh sách thuật toán được chấp nhận** khi verify (bước 2 ở mục 3), và kiểm tra `iss`, `aud`. Refresh token ở đây là một chuỗi ngẫu nhiên (opaque), không phải JWT, vì nó cần được tra và thu hồi ở server, nên không có lý do gì để nó tự chứa thông tin.
:::
:::en
## 4. Code example: issuing and verifying JWTs in Express

The example uses the `jsonwebtoken` library. Note: always specify the **list of accepted algorithms** when verifying (step 2 in section 3), and check `iss` and `aud`. The refresh token here is an opaque random string, not a JWT, because it must be looked up and revoked on the server, so there's no reason for it to be self-contained.
:::

```ts
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET! // long, random, from a secret manager
const ISSUER = 'https://api.example.com'

function issueAccessToken(user: { id: number; role: string }) {
  return jwt.sign({ role: user.role }, ACCESS_SECRET, {
    algorithm: 'HS256',
    subject: String(user.id),
    issuer: ISSUER,
    audience: 'example-web',
    expiresIn: '15m',
  })
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

async function issueRefreshToken(userId: number, familyId: string) {
  const token = crypto.randomBytes(32).toString('base64url') // opaque, not a JWT
  await db.refreshTokens.create({
    userId, familyId, hash: sha256(token), // store only the hash
    expiresAt: new Date(Date.now() + 30 * 864e5),
  })
  return token
}

// Middleware: verify the access token on every protected request
function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return res.status(401).json({ error: 'missing token' })
  try {
    const payload = jwt.verify(token, ACCESS_SECRET, {
      algorithms: ['HS256'],   // never let the token choose its own algorithm
      issuer: ISSUER,
      audience: 'example-web',
      clockTolerance: 5,       // seconds of allowed clock skew
    }) as jwt.JwtPayload
    req.user = { id: Number(payload.sub), role: payload.role }
    next()
  } catch {
    return res.status(401).json({ error: 'invalid or expired token' })
  }
}

// Refresh with rotation and reuse detection
app.post('/auth/refresh', async (req, res) => {
  const token = req.cookies.refresh_token
  if (!token) return res.status(401).end()
  const stored = await db.refreshTokens.findByHash(sha256(token))

  if (!stored || stored.expiresAt < new Date()) return res.status(401).end()
  if (stored.revokedAt) {
    await db.refreshTokens.revokeFamily(stored.familyId) // reuse -> assume theft
    return res.status(401).end()
  }
  await db.refreshTokens.revoke(stored.id)
  const user = await db.users.findById(stored.userId)
  res.cookie('refresh_token', await issueRefreshToken(user.id, stored.familyId), {
    httpOnly: true, secure: true, sameSite: 'strict', path: '/auth/refresh',
  })
  res.json({ accessToken: issueAccessToken(user) })
})
```

:::vi
## 5. Access token, refresh token và rotation

Vì JWT không thu hồi được (mục 3), giải pháp phổ biến là dùng **hai loại token** với hai vai trò khác nhau:

- **Access token**: sống **ngắn** (thường vài phút đến khoảng 15 phút), gửi kèm mọi request API, được kiểm tra không cần database. Bị lộ thì thiệt hại giới hạn trong thời gian ngắn.
- **Refresh token**: sống **dài** (ngày, tuần), chỉ dùng để gọi `/auth/refresh` lấy access token mới. Nó **được lưu ở server** (dạng hash), nên **thu hồi được**: đăng xuất, đổi mật khẩu, khóa tài khoản đều xóa refresh token.

Đây là một sự thỏa hiệp có tính toán: 99% request (gọi API) không cần database cho việc xác thực, chỉ khoảng mỗi 15 phút mới có một lần tra database (refresh). Đổi lại, khi thu hồi, user vẫn có thể dùng access token cũ tối đa 15 phút.

**Refresh token rotation**: mỗi lần dùng refresh token, server cấp một refresh token **mới** và vô hiệu hóa cái cũ. Các token sinh ra nối tiếp nhau từ một lần đăng nhập thuộc cùng một **family**. Nếu một refresh token **đã bị vô hiệu hóa** lại được gửi tới, chỉ có hai khả năng: kẻ tấn công đang dùng token đánh cắp, hoặc người dùng thật đang dùng token cũ sau khi kẻ tấn công đã dùng trước. Server không biết ai là ai, nên thu hồi **toàn bộ family** (**reuse detection**), buộc cả hai đăng nhập lại; chỉ người dùng thật làm được. Bảng dưới theo dõi trạng thái khi refresh token R1 bị đánh cắp:
:::
:::en
## 5. Access tokens, refresh tokens and rotation

Since JWTs can't be revoked (section 3), the common solution uses **two kinds of token** with different roles:

- **Access token**: **short-lived** (typically minutes, up to about 15), sent with every API request, verified without a database. If it leaks, the damage window is short.
- **Refresh token**: **long-lived** (days, weeks), used only to call `/auth/refresh` for a new access token. It's **stored on the server** (as a hash), so it **can be revoked**: logout, password change and account bans all delete refresh tokens.

It's a calculated compromise: 99% of requests (API calls) need no database for authentication; only roughly every 15 minutes is there a database lookup (refresh). The cost: after revocation, a user can still use their old access token for up to 15 minutes.

**Refresh token rotation**: each use of a refresh token yields a **new** one and invalidates the old. Tokens descended from one login belong to the same **family**. If an **already invalidated** refresh token shows up, there are only two possibilities: an attacker is using a stolen token, or the real user is using an old one after the attacker used it first. The server can't tell which, so it revokes the **entire family** (**reuse detection**), forcing both to log in again, which only the real user can do. The table below tracks state when refresh token R1 is stolen:
:::

| Bước / Step | Ai gửi gì / Who sends what | Trạng thái family F trong DB / Family F state in DB | Kết quả / Result |
|---|---|---|---|
| 1 | User đăng nhập / User logs in | R1 active | User có / has A1 + R1 |
| 2 | Kẻ tấn công trộm R1 / Attacker steals R1 | R1 active | — |
| 3 | Kẻ tấn công gửi R1 / Attacker sends R1 | R1 revoked, R2 active | Kẻ tấn công có / Attacker gets A2 + R2 |
| 4 | User gửi R1 (access hết hạn) / User sends R1 (access expired) | R1 đã revoked: reuse! / R1 already revoked: reuse! | Thu hồi cả family / Revoke whole family |
| 5 | Kẻ tấn công gửi R2 / Attacker sends R2 | R2 revoked | `401`, kẻ tấn công bị loại / attacker locked out |
| 6 | User đăng nhập lại / User logs in again | Family G mới / New family G | Bình thường / Normal |

:::vi
Sơ đồ dưới vẽ lại luồng refresh bình thường và lúc phát hiện reuse.
:::
:::en
The diagram below redraws the normal refresh flow and the moment reuse is detected.
:::

```mermaid
sequenceDiagram
    participant U as "User browser"
    participant X as "Attacker"
    participant A as "Auth server"
    participant DB as "Refresh token store"
    U->>A: POST /auth/refresh with R1 cookie
    A->>DB: find hash of R1, active
    A->>DB: revoke R1, insert R2 in same family
    A-->>U: new access token A2, cookie R2
    X->>A: POST /auth/refresh with stolen R1
    A->>DB: find hash of R1, already revoked
    A->>DB: revoke every token in the family
    A-->>X: 401
    U->>A: POST /auth/refresh with R2
    A-->>U: 401, please log in again
```

:::vi
**Lưu ở đâu trên web?** Refresh token nên nằm trong cookie `HttpOnly; Secure; SameSite`, giới hạn `Path` về endpoint refresh, để JavaScript (và do đó mã XSS) không đọc được và nó không bị gửi kèm mọi request. Access token có thể giữ trong bộ nhớ JavaScript (biến, không phải `localStorage`, vì `localStorage` tồn tại lâu và mọi script trên trang đều đọc được) hoặc cũng trong cookie `HttpOnly`. Luồng đăng nhập end-to-end có trong bài [Đăng nhập end-to-end](#/fullstack/junior/auth-end-to-end).

**Nếu cần thu hồi access token ngay lập tức** (ví dụ khóa tài khoản bị chiếm), có hai cách thêm lại một chút trạng thái: một denylist các `jti` đã thu hồi trong Redis với TTL bằng thời gian sống còn lại của token; hoặc một `tokenVersion` trên user, nhúng vào token và tăng khi cần thu hồi, token mang version cũ bị từ chối. Cả hai đều cần tra cứu mỗi request, tức là đánh đổi một phần lợi ích stateless.
:::
:::en
**Where to store them on the web?** The refresh token belongs in an `HttpOnly; Secure; SameSite` cookie with `Path` limited to the refresh endpoint, so JavaScript (and therefore XSS code) can't read it and it isn't sent with every request. The access token can live in JavaScript memory (a variable, not `localStorage`, which persists and is readable by every script on the page) or also in an `HttpOnly` cookie. The end-to-end login flow is in [End-to-end login](#/fullstack/junior/auth-end-to-end).

**If you need to revoke access tokens immediately** (e.g. locking a compromised account), two approaches add back a little state: a denylist of revoked `jti`s in Redis with a TTL equal to the token's remaining lifetime; or a `tokenVersion` on the user, embedded in the token and bumped on revocation, so tokens with an old version are rejected. Both need a lookup per request, trading away part of the stateless benefit.
:::

:::vi
## 6. Lỗ hổng JWT hay gặp và cơ chế của chúng

- **`alg: none`**: chuẩn JWT định nghĩa một "thuật toán" tên `none` cho token không ký. Kẻ tấn công lấy một token thật, sửa payload thành `"role": "admin"`, đổi header thành `"alg": "none"`, xóa phần chữ ký. Ở bước 2 của mục 3, một thư viện cũ đọc `alg` từ header và làm theo: "không cần chữ ký", nên bỏ qua bước 4. Token giả được chấp nhận.
- **Nhầm lẫn thuật toán (algorithm confusion)**: server dùng RS256, nên cấu hình "key kiểm tra" là public key (một chuỗi PEM công khai). Kẻ tấn công đổi header thành `HS256` và tính `HMAC-SHA256(phần1.phần2, chuỗi public key)`. Nếu thư viện để header chọn thuật toán, ở bước 4 nó dùng HMAC với "key kiểm tra", chính là chuỗi public key đó, và chữ ký khớp. Kẻ tấn công đã ký được token chỉ bằng thông tin công khai.

Cả hai lỗi có chung gốc rễ: **để dữ liệu chưa được xác minh (header) quyết định cách xác minh**. Cách chống: **luôn cố định `algorithms`** khi verify, và dùng thư viện cập nhật (các bản mới của nhiều thư viện đã chặn những trường hợp này theo mặc định).

- **Secret yếu**: với HS256, kẻ tấn công có một token thật là có đủ dữ liệu để dò secret offline: thử từng secret ứng viên, tính HMAC, so với chữ ký. Secret ngắn hoặc dễ đoán (`secret`, `123456`) rơi rất nhanh. Dùng secret ngẫu nhiên đủ dài (ví dụ 32 byte từ bộ sinh ngẫu nhiên an toàn).
- **Chỉ decode mà không verify**: dùng `jwt.decode()` (chỉ làm bước 1 và đọc payload) thay vì `jwt.verify()`.
- **Không có `exp`**, hoặc access token sống nhiều ngày.
- **Không kiểm tra `aud`/`iss`**: nếu hai ứng dụng dùng chung một auth server, token cấp cho ứng dụng A (ví dụ một app nội bộ ít quan trọng) bị mang sang dùng ở ứng dụng B.
- **Dữ liệu nhạy cảm trong payload**, hoặc payload quá lớn khiến mọi request nặng thêm.
- **Tin quyền trong token quá lâu**: user bị hạ quyền nhưng token cũ vẫn ghi `role: admin` đến khi hết hạn. Đây là lý do access token phải ngắn hạn, và với thao tác nhạy cảm, nên kiểm tra lại quyền từ database.
:::
:::en
## 6. Common JWT vulnerabilities and how they work

- **`alg: none`**: the JWT spec defines an "algorithm" called `none` for unsigned tokens. An attacker takes a real token, edits the payload to `"role": "admin"`, sets the header to `"alg": "none"` and drops the signature. At step 2 of section 3, an old library reads `alg` from the header and obeys: "no signature needed", skipping step 4. The forged token is accepted.
- **Algorithm confusion**: the server uses RS256, so its "verification key" is configured as the public key (a public PEM string). The attacker changes the header to `HS256` and computes `HMAC-SHA256(part1.part2, the public key string)`. If the library lets the header pick the algorithm, at step 4 it runs HMAC with the "verification key", which is that very public key string, and the signature matches. The attacker has signed a token using only public information.

Both bugs share a root cause: **letting unverified data (the header) decide how verification happens**. The defence: **always pin `algorithms`** when verifying, and keep libraries updated (recent versions of many libraries block these cases by default).

- **Weak secrets**: with HS256, an attacker holding one real token has everything needed to brute-force the secret offline: try candidate secrets, compute the HMAC, compare with the signature. Short or guessable secrets (`secret`, `123456`) fall quickly. Use a long random secret (e.g. 32 bytes from a secure random generator).
- **Decoding without verifying**: using `jwt.decode()` (which only does step 1 and reads the payload) instead of `jwt.verify()`.
- **No `exp`**, or access tokens that live for days.
- **Not checking `aud`/`iss`**: if two apps share an auth server, a token issued for app A (say a low-importance internal tool) gets replayed against app B.
- **Sensitive data in the payload**, or a payload so large every request gets heavier.
- **Trusting permissions in the token too long**: a user is demoted but the old token still says `role: admin` until it expires. That's why access tokens must be short-lived, and sensitive operations should recheck permissions in the database.
:::

:::vi
## 7. OAuth 2.0: ủy quyền mà không đưa mật khẩu

**Bài toán**: một ứng dụng in ảnh muốn đọc ảnh trong Google Photos của bạn. Cách tệ: bạn đưa mật khẩu Google cho ứng dụng đó, và nó có toàn quyền tài khoản của bạn mãi mãi, bạn không thu hồi được nếu không đổi mật khẩu. OAuth giải quyết bằng cách để Google cấp cho ứng dụng một **access token** với **phạm vi giới hạn** (scope, ví dụ chỉ đọc ảnh), **có thời hạn** và **thu hồi được**, sau khi bạn đồng ý trên trang của chính Google.

**Bốn vai trò**:
- **Resource owner**: người dùng, chủ sở hữu dữ liệu.
- **Client**: ứng dụng muốn truy cập (app in ảnh). Client được chia thành **confidential** (có backend giữ được `client_secret`) và **public** (SPA, app mobile: mọi thứ trong code đều có thể bị trích xuất, nên không giữ được secret).
- **Authorization server**: nơi xác thực người dùng và cấp token (Google Accounts).
- **Resource server**: API chứa dữ liệu (Google Photos API), kiểm tra access token.

**Các luồng (grant type) cần biết**:
- **Authorization Code + PKCE**: luồng chuẩn cho ứng dụng có người dùng (web, mobile, SPA). Chi tiết ở dưới.
- **Client Credentials**: service gọi service, không có người dùng. Client dùng `client_id` + `client_secret` đổi trực tiếp lấy token.
- **Device Code**: cho thiết bị khó nhập liệu như smart TV: thiết bị hiện mã, người dùng xác nhận trên điện thoại.
- **Không nên dùng nữa**: **Implicit** (trả token thẳng trên URL fragment, dễ lộ qua lịch sử trình duyệt, referrer, extension) và **Resource Owner Password** (client nhận mật khẩu người dùng, đi ngược mục đích của OAuth). Khuyến nghị bảo mật hiện hành cho OAuth 2.0 (RFC 9700) và bản nháp OAuth 2.1 đều loại bỏ hai luồng này.
:::
:::en
## 7. OAuth 2.0: delegation without handing over passwords

**The problem**: a photo-printing app wants to read your Google Photos. The bad way: give the app your Google password, and it has full control of your account forever, with no way to revoke short of changing your password. OAuth solves this by having Google issue the app an **access token** with **limited scope** (e.g. read photos only), **an expiry**, and **revocability**, after you consent on Google's own page.

**Four roles**:
- **Resource owner**: the user who owns the data.
- **Client**: the app wanting access (the printing app). Clients are **confidential** (a backend that can keep a `client_secret`) or **public** (SPAs, mobile apps: anything in their code can be extracted, so they can't keep secrets).
- **Authorization server**: authenticates the user and issues tokens (Google Accounts).
- **Resource server**: the API holding the data (Google Photos API), which checks access tokens.

**Grant types to know**:
- **Authorization Code + PKCE**: the standard flow for apps with users (web, mobile, SPA). Details below.
- **Client Credentials**: service-to-service, no user. The client exchanges `client_id` + `client_secret` directly for a token.
- **Device Code**: for input-constrained devices like smart TVs: the device shows a code, the user confirms on their phone.
- **No longer recommended**: **Implicit** (returns the token directly in the URL fragment, leaking via browser history, referrers, extensions) and **Resource Owner Password** (the client receives the user's password, defeating OAuth's purpose). The current OAuth 2.0 security best practice (RFC 9700) and the OAuth 2.1 draft both drop these two flows.
:::

:::vi
### Luồng Authorization Code với PKCE, từng request

1. Client tạo một chuỗi ngẫu nhiên **`code_verifier`** (43–128 ký tự), tính **`code_challenge = BASE64URL(SHA256(code_verifier))`**, và một giá trị **`state`** ngẫu nhiên. Cả hai giá trị gốc được giữ lại (trong session phía server hoặc bộ nhớ của app).
2. Client chuyển hướng trình duyệt tới `/authorize` của authorization server với `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method=S256`.
3. Người dùng đăng nhập **trên trang của authorization server** và đồng ý cấp quyền. Client không bao giờ thấy mật khẩu. Authorization server ghi nhớ `code_challenge` gắn với code sắp cấp.
4. Authorization server chuyển hướng về `redirect_uri?code=...&state=...`. `code` này ngắn hạn (thường vài chục giây đến vài phút) và chỉ dùng được một lần. Client kiểm tra `state` khớp với giá trị đã tạo, để chắc rằng chính mình đã khởi động luồng này (chống CSRF: kẻ tấn công không thể nhét code của tài khoản họ vào phiên của bạn).
5. Client gọi **back-channel** (gọi HTTP trực tiếp, không qua trình duyệt) tới token endpoint, gửi `code` + `code_verifier` + `redirect_uri` (+ `client_secret` nếu là confidential client).
6. Authorization server tính `BASE64URL(SHA256(code_verifier))`, so với `code_challenge` đã lưu ở bước 3, kiểm tra `redirect_uri` khớp, rồi trả **access token** (và có thể refresh token, ID token).

**Vì sao cần PKCE?** Ở bước 4, `code` đi qua trình duyệt: nó có thể nằm trong lịch sử, log của proxy, hoặc trên mobile bị một app độc hại đăng ký cùng URL scheme chặn mất. Với public client không có `client_secret`, chỉ cần `code` là đổi được token. PKCE thêm một bí mật **chỉ tồn tại trong client và không bao giờ đi qua trình duyệt**: `code_verifier`. Kẻ chặn được `code` chỉ thấy `code_challenge` (ở bước 2), và vì SHA-256 một chiều, không suy ra được `code_verifier`. PKCE ban đầu dành cho public client, nay được khuyến nghị cho mọi client vì nó còn chống được việc chèn code bị đánh cắp vào phiên khác. Sơ đồ dưới vẽ lại toàn bộ luồng.
:::
:::en
### The Authorization Code flow with PKCE, request by request

1. The client generates a random **`code_verifier`** (43–128 characters), computes **`code_challenge = BASE64URL(SHA256(code_verifier))`**, and a random **`state`**. Both originals are kept (in a server-side session or the app's memory).
2. The client redirects the browser to the authorization server's `/authorize` with `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method=S256`.
3. The user logs in **on the authorization server's page** and consents. The client never sees the password. The authorization server remembers the `code_challenge` attached to the code it's about to issue.
4. The authorization server redirects to `redirect_uri?code=...&state=...`. The code is short-lived (typically tens of seconds to a few minutes) and single-use. The client checks that `state` matches what it generated, to be sure it started this flow itself (CSRF protection: an attacker can't slip a code for their own account into your session).
5. The client makes a **back-channel** call (a direct HTTP call, not via the browser) to the token endpoint with `code` + `code_verifier` + `redirect_uri` (+ `client_secret` for confidential clients).
6. The authorization server computes `BASE64URL(SHA256(code_verifier))`, compares it with the `code_challenge` stored in step 3, checks `redirect_uri` matches, and returns an **access token** (and possibly a refresh token and ID token).

**Why PKCE?** In step 4 the `code` travels through the browser: it may sit in history or proxy logs, or on mobile be intercepted by a malicious app registered for the same URL scheme. For a public client with no `client_secret`, the `code` alone is enough to get a token. PKCE adds a secret that **exists only inside the client and never passes through the browser**: the `code_verifier`. Whoever intercepts the `code` has only seen the `code_challenge` (in step 2), and since SHA-256 is one-way, they can't derive the `code_verifier`. PKCE was designed for public clients, but is now recommended for all clients because it also prevents injecting a stolen code into another session. The diagram below redraws the full flow.
:::

```mermaid
sequenceDiagram
    participant B as "Browser"
    participant C as "Client app"
    participant AS as "Authorization server"
    participant RS as "Resource server"
    B->>C: click Sign in with X
    Note over C: create code_verifier, code_challenge, state
    C-->>B: 302 to AS authorize with code_challenge and state
    B->>AS: GET /authorize
    AS-->>B: login and consent page
    B->>AS: credentials and consent
    Note over AS: store code_challenge with the new code
    AS-->>B: 302 to redirect_uri with code and state
    B->>C: GET /callback with code and state
    Note over C: verify state matches
    C->>AS: POST /token with code and code_verifier (back channel)
    Note over AS: check SHA256 of verifier equals stored challenge
    AS-->>C: access token, refresh token, id token
    C->>RS: GET /photos with Bearer access token
    RS-->>C: data
```

:::vi
## 8. OpenID Connect: OAuth cho việc đăng nhập

OAuth 2.0 chỉ nói về **ủy quyền** (client được truy cập gì), không chuẩn hóa cách biết **người dùng là ai**. Dùng access token để suy ra danh tính là một sai lầm kinh điển: access token dành cho resource server, client không được giả định gì về định dạng của nó, và một access token cấp cho ứng dụng khác cũng có thể bị đem tới "đăng nhập" vào ứng dụng của bạn.

**OpenID Connect** bổ sung:
- Scope **`openid`** (cùng `profile`, `email`) để yêu cầu thông tin danh tính.
- **ID token**: một JWT do authorization server ký, chứa `sub` (ID người dùng, duy nhất trong phạm vi issuer), `iss`, `aud` (chính là `client_id` của bạn), `exp`, `iat`, `nonce`, và có thể có email, tên.
- **UserInfo endpoint** để lấy thêm thông tin người dùng.
- **Discovery** (`/.well-known/openid-configuration`) để tự tìm các endpoint và JWKS.

Client **phải kiểm tra** ID token theo đúng quy trình ở mục 3: chữ ký bằng public key từ JWKS của issuer, `iss` đúng issuer, `aud` là `client_id` của mình (chống dùng ID token cấp cho app khác), `exp` chưa qua, và `nonce` khớp giá trị client đã gửi ở bước authorize (chống replay một ID token cũ). Khi lưu người dùng, định danh đúng là cặp `(iss, sub)`, không phải email, vì email có thể đổi hoặc chưa được xác minh.

Phân biệt: **ID token** cho client biết *ai* đã đăng nhập; **access token** dùng để gọi API. Không gửi ID token tới API như access token.

Trong thực tế, đừng tự cài đặt OAuth/OIDC từ đầu: dùng thư viện đã được kiểm chứng (Passport, Auth.js, openid-client, Spring Security) hoặc dịch vụ identity (Auth0, Keycloak, Cognito, Firebase Auth...).
:::
:::en
## 8. OpenID Connect: OAuth for signing in

OAuth 2.0 only covers **authorization** (what the client may access); it doesn't standardize how to learn **who the user is**. Inferring identity from an access token is a classic mistake: access tokens are meant for resource servers, clients shouldn't assume anything about their format, and an access token issued to another app could be brought over to "sign in" to yours.

**OpenID Connect** adds:
- The **`openid`** scope (with `profile`, `email`) to request identity information.
- The **ID token**: a JWT signed by the authorization server containing `sub` (the user's ID, unique within the issuer), `iss`, `aud` (your `client_id`), `exp`, `iat`, `nonce`, and possibly email and name.
- A **UserInfo endpoint** for more user details.
- **Discovery** (`/.well-known/openid-configuration`) to find endpoints and the JWKS automatically.

The client **must validate** the ID token following section 3: the signature with the public key from the issuer's JWKS, `iss` is the right issuer, `aud` is its own `client_id` (so ID tokens issued to other apps are rejected), `exp` hasn't passed, and `nonce` matches the value the client sent in the authorize step (preventing replay of an old ID token). When storing users, the correct identifier is the pair `(iss, sub)`, not the email, which can change or be unverified.

The distinction: the **ID token** tells the client *who* signed in; the **access token** is for calling APIs. Don't send ID tokens to APIs as if they were access tokens.

In practice, don't implement OAuth/OIDC from scratch: use well-tested libraries (Passport, Auth.js, openid-client, Spring Security) or an identity service (Auth0, Keycloak, Cognito, Firebase Auth...).
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. JWT gồm những phần nào? Có an toàn để lưu thông tin nhạy cảm không? / What are the parts of a JWT? Is it safe for sensitive data?</summary>

:::vi
JWT có ba phần mã hóa Base64URL nối bằng dấu chấm: header chứa thuật toán, payload chứa các claim như `sub`, `exp`, `role`, và signature tính trên hai phần đầu. Base64URL chỉ là encoding nên ai có token cũng đọc được header và payload. Chữ ký chỉ đảm bảo token không bị sửa và do đúng bên giữ key cấp: server tính lại chữ ký trên hai phần đầu và so sánh. Vì vậy không đặt mật khẩu, số thẻ hay dữ liệu cá nhân nhạy cảm vào payload. Nếu thật sự cần giấu nội dung thì phải dùng JWE, nhưng thường đơn giản hơn là chỉ để ID trong token và tra dữ liệu ở server.
:::
:::en
A JWT has three Base64URL parts joined by dots: a header with the algorithm, a payload with claims like `sub`, `exp`, `role`, and a signature over the first two. Base64URL is just encoding, so anyone holding the token can read the header and payload. The signature only guarantees the token wasn't modified and was issued by the key holder: the server recomputes the signature over the first two parts and compares. So never put passwords, card numbers or sensitive personal data in the payload. If content truly must be hidden, use JWE, but it's usually simpler to keep just an ID in the token and look data up on the server.
:::

</details>

<details>
<summary>Q2. Làm sao đăng xuất hoặc thu hồi JWT trước khi hết hạn? / How do you log out or revoke a JWT before it expires?</summary>

:::vi
Bản thân JWT không thu hồi được vì server kiểm tra nó chỉ bằng chữ ký, không tra cứu gì. Các cách thường dùng: để access token sống rất ngắn, vài phút, và dùng refresh token lưu hash ở server; khi đăng xuất thì xóa refresh token, access token cũ sẽ tự hết hạn sau ít phút. Kèm theo đó là refresh token rotation với reuse detection để phát hiện token bị đánh cắp. Nếu cần chặn ngay lập tức, giữ một denylist các `jti` đã thu hồi trong Redis với TTL bằng thời gian sống còn lại của token; hoặc lưu một `tokenVersion` trên user và tăng nó khi đổi mật khẩu, token mang version cũ bị từ chối. Cả hai cách đều thêm tra cứu ở server, nên đó là sự đánh đổi với tính stateless.
:::
:::en
A JWT itself can't be revoked because the server verifies it by signature alone, without any lookup. Common approaches: keep access tokens very short-lived, minutes, and use refresh tokens whose hashes are stored on the server; on logout delete the refresh token, and the old access token expires within minutes. Add refresh token rotation with reuse detection to catch stolen tokens. For immediate blocking, keep a denylist of revoked `jti`s in Redis with a TTL equal to the token's remaining lifetime; or store a `tokenVersion` on the user and bump it on password change so tokens with the old version are rejected. Both add server-side lookups, a trade-off against statelessness.
:::

</details>

<details>
<summary>Q3. Refresh token rotation và reuse detection hoạt động thế nào? / How do refresh token rotation and reuse detection work?</summary>

:::vi
Mỗi lần client dùng refresh token để lấy access token mới, server vô hiệu hóa refresh token đó và cấp một refresh token mới, các token nối tiếp nhau từ một lần đăng nhập thuộc cùng một family. Bình thường, mỗi refresh token chỉ được dùng đúng một lần. Nếu server nhận một refresh token đã bị vô hiệu hóa, nghĩa là có hai bên đang giữ token của cùng một phiên: kẻ tấn công đã đánh cắp nó và một trong hai đã dùng trước. Server không phân biệt được ai là người thật, nên thu hồi toàn bộ family, buộc đăng nhập lại; kẻ tấn công không có mật khẩu nên bị loại. Server chỉ lưu hash của refresh token, và refresh token nằm trong cookie HttpOnly, Secure, SameSite, giới hạn path.
:::
:::en
Each time the client uses a refresh token for a new access token, the server invalidates it and issues a new refresh token; tokens descended from one login form a family. Normally each refresh token is used exactly once. If the server receives an already invalidated refresh token, two parties hold tokens for the same session: an attacker stole one, and one of them used it first. The server can't tell who's genuine, so it revokes the whole family and forces a new login; the attacker lacks the password and is locked out. The server stores only hashes, and the refresh token lives in an HttpOnly, Secure, SameSite cookie with a restricted path.
:::

</details>

<details>
<summary>Q4. OAuth 2.0 là authentication hay authorization? OpenID Connect thêm gì? / Is OAuth 2.0 authentication or authorization? What does OpenID Connect add?</summary>

:::vi
OAuth 2.0 là authorization: nó cho phép một ứng dụng được cấp quyền truy cập giới hạn vào tài nguyên của người dùng ở hệ thống khác mà không cần mật khẩu. Nó không chuẩn hóa việc cho client biết người dùng là ai, và dùng access token để suy ra danh tính là sai vì token đó dành cho resource server. OpenID Connect là lớp authentication xây trên OAuth: thêm scope `openid`, ID token là JWT có chữ ký chứa `sub`, `iss`, `aud`, `nonce`, endpoint UserInfo và discovery. Nút "Đăng nhập bằng Google" thực chất là OIDC. Client phải kiểm tra chữ ký qua JWKS, `iss`, `aud` bằng `client_id` của mình, `exp` và `nonce`, rồi định danh người dùng bằng cặp `iss` và `sub`.
:::
:::en
OAuth 2.0 is authorization: it lets an app gain limited access to a user's resources on another system without the password. It doesn't standardize telling the client who the user is, and inferring identity from an access token is wrong because that token is meant for the resource server. OpenID Connect is an authentication layer on OAuth: it adds the `openid` scope, an ID token that's a signed JWT with `sub`, `iss`, `aud`, `nonce`, plus a UserInfo endpoint and discovery. "Sign in with Google" is really OIDC. The client must check the signature via JWKS, `iss`, `aud` equal to its `client_id`, `exp` and `nonce`, then identify the user by the `iss` and `sub` pair.
:::

</details>

<details>
<summary>Q5. Giải thích luồng Authorization Code và vì sao cần PKCE. / Explain the Authorization Code flow and why PKCE is needed.</summary>

:::vi
Client tạo `code_verifier` ngẫu nhiên và `code_challenge` là SHA-256 của nó, rồi chuyển hướng người dùng tới authorization server kèm `client_id`, `redirect_uri`, `scope`, `state` và `code_challenge`. Người dùng đăng nhập và đồng ý ngay trên trang của authorization server, server lưu `code_challenge` gắn với code. Server chuyển hướng về `redirect_uri` kèm một `code` ngắn hạn, dùng một lần, và `state`; client kiểm tra `state` để chống CSRF. Sau đó client gọi token endpoint qua back-channel, gửi `code` cùng `code_verifier`; server băm verifier, so với challenge đã lưu, rồi trả access token. PKCE cần vì `code` đi qua trình duyệt hoặc URL scheme trên mobile nên có thể bị chặn, và public client không có secret để chứng minh mình. `code_verifier` không bao giờ đi qua trình duyệt, và SHA-256 một chiều nên kẻ chặn được challenge cũng không suy ra được verifier. Hiện nay PKCE được khuyến nghị cho mọi loại client.
:::
:::en
The client generates a random `code_verifier` and a `code_challenge` that is its SHA-256, then redirects the user to the authorization server with `client_id`, `redirect_uri`, `scope`, `state` and `code_challenge`. The user logs in and consents on the authorization server's page, which stores the `code_challenge` with the code. It redirects back to `redirect_uri` with a short-lived, single-use `code` and the `state`; the client checks `state` against CSRF. The client then calls the token endpoint over the back channel with `code` and `code_verifier`; the server hashes the verifier, compares it with the stored challenge, and returns an access token. PKCE is needed because the `code` passes through the browser or a mobile URL scheme and can be intercepted, and public clients have no secret to prove themselves. The `code_verifier` never touches the browser, and SHA-256 is one-way, so intercepting the challenge doesn't reveal the verifier. PKCE is now recommended for every client type.
:::

</details>

<details>
<summary>Q6. HS256 và RS256 khác nhau thế nào? Tấn công nhầm lẫn thuật toán là gì? / HS256 vs RS256, and what is an algorithm confusion attack?</summary>

:::vi
HS256 là HMAC đối xứng: cùng một secret dùng để ký và kiểm tra, nên bất kỳ service nào kiểm tra được cũng giả mạo được token. RS256 là bất đối xứng: auth server ký bằng private key, các service khác kiểm tra bằng public key công bố qua JWKS, lộ public key không sao, và `kid` giúp xoay vòng key. Em chọn RS256 hoặc ES256 khi có nhiều service hoặc bên thứ ba cần kiểm tra token. Tấn công nhầm lẫn thuật toán xảy ra khi server dùng RS256 nhưng thư viện để header của token chọn thuật toán: kẻ tấn công đổi `alg` thành HS256 và ký HMAC bằng chính chuỗi public key, server dùng public key làm secret HMAC nên chữ ký khớp. Gốc rễ, giống lỗi `alg: none`, là để dữ liệu chưa xác minh quyết định cách xác minh; cách chống là luôn cố định danh sách `algorithms` khi verify.
:::
:::en
HS256 is symmetric HMAC: one secret signs and verifies, so any service that can verify can forge. RS256 is asymmetric: the auth server signs with a private key and others verify with the public key published via JWKS; leaking the public key is harmless, and `kid` enables key rotation. I pick RS256 or ES256 when multiple services or third parties verify tokens. Algorithm confusion happens when the server uses RS256 but the library lets the token's header pick the algorithm: the attacker sets `alg` to HS256 and signs an HMAC with the public key string itself, and the server uses that public key as the HMAC secret, so the signature matches. The root cause, as with `alg: none`, is letting unverified data decide how verification works; the defence is always pinning the `algorithms` list when verifying.
:::

</details>

:::vi
## 10. Tóm tắt

- JWT là định dạng token có chữ ký; OAuth 2.0 là khung ủy quyền; OIDC là lớp xác thực trên OAuth.
- JWT = header.payload.signature; payload đọc được bởi bất kỳ ai, chữ ký chỉ chống sửa đổi và chứng minh nguồn gốc.
- Server kiểm tra JWT bằng cách tính lại chữ ký và kiểm tra claim, không tra database: nhanh, nhưng không thu hồi được.
- Access token ngắn hạn + refresh token lưu hash ở server, có rotation và reuse detection theo family.
- Khi verify: cố định thuật toán (chống `alg: none` và nhầm lẫn thuật toán), kiểm tra `exp`, `iss`, `aud`; dùng secret mạnh hoặc khóa bất đối xứng qua JWKS.
- OAuth: Authorization Code + PKCE cho ứng dụng có người dùng, Client Credentials cho service-to-service; bỏ Implicit và Password grant.
- ID token cho biết ai đăng nhập (kiểm tra `aud` và `nonce`), access token để gọi API; dùng thư viện hoặc dịch vụ identity đã kiểm chứng.
:::
:::en
## 10. Summary

- A JWT is a signed token format; OAuth 2.0 is an authorization framework; OIDC is an authentication layer on OAuth.
- JWT = header.payload.signature; anyone can read the payload, and the signature only prevents tampering and proves origin.
- Servers verify JWTs by recomputing the signature and checking claims, without a database: fast, but not revocable.
- Short-lived access tokens + refresh tokens stored as hashes on the server, with rotation and family-based reuse detection.
- When verifying: pin algorithms (against `alg: none` and algorithm confusion), check `exp`, `iss`, `aud`; use strong secrets or asymmetric keys via JWKS.
- OAuth: Authorization Code + PKCE for apps with users, Client Credentials for service-to-service; drop Implicit and Password grants.
- The ID token says who signed in (check `aud` and `nonce`), the access token calls APIs; use well-tested libraries or identity services.
:::
