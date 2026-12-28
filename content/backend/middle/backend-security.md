---
title_vi: "Bảo mật backend: OWASP Top 10"
title_en: "Backend security: OWASP Top 10"
summary_vi: OWASP Top 10 là danh sách các nhóm lỗ hổng web phổ biến và nguy hiểm nhất. Bài này đi qua từng nhóm từ góc nhìn backend developer, cơ chế tấn công hoạt động từng bước (IDOR, SQL injection ở tầng tokenizer, JWT algorithm confusion, session fixation, SSRF và DNS rebinding), vì sao từng biện pháp phòng thủ chặn được nó, và code phòng thủ cụ thể bằng Node.js và SQL.
summary_en: The OWASP Top 10 lists the most common and dangerous classes of web vulnerabilities. This walks through each from a backend developer's point of view, how the attacks work step by step (IDOR, SQL injection at the tokenizer, JWT algorithm confusion, session fixation, SSRF and DNS rebinding), why each defense stops them, and concrete defensive code in Node.js and SQL.
tags: security, owasp, injection, ssrf, authorization, interview
---

:::vi
## 1. OWASP Top 10 là gì và nên dùng nó thế nào?

**OWASP** (Open Worldwide Application Security Project) là tổ chức phi lợi nhuận về bảo mật ứng dụng. **OWASP Top 10** là tài liệu nhận thức (awareness document) liệt kê 10 **nhóm** rủi ro bảo mật web phổ biến nhất, được cập nhật vài năm một lần dựa trên dữ liệu từ nhiều tổ chức và khảo sát cộng đồng.

Cần hiểu đúng hai điều:
- Đây là **nhóm lỗ hổng** (category), không phải danh sách bug cụ thể. "Injection" bao gồm SQL injection, NoSQL injection, command injection, LDAP injection...
- Đây là **điểm khởi đầu**, không phải checklist bảo mật đầy đủ. Nếu cần tiêu chuẩn kiểm tra chi tiết, OWASP có ASVS (Application Security Verification Standard).

Bài này dùng danh sách **phiên bản 2021**, bản đã được sử dụng rộng rãi nhất trong phỏng vấn và tài liệu. OWASP đã phát hành phiên bản mới hơn (2025) với một số thay đổi về thứ tự và gộp/tách nhóm; Broken Access Control vẫn đứng đầu và rủi ro chuỗi cung ứng phần mềm được nhấn mạnh hơn. Khi trích dẫn thứ hạng cụ thể, hãy nói rõ bạn đang dùng bản nào. Các nhóm lỗ hổng bên dưới thì vẫn là kiến thức nền dù bảng xếp hạng thay đổi.
:::
:::en
## 1. What is the OWASP Top 10 and how should you use it?

**OWASP** (Open Worldwide Application Security Project) is a non-profit focused on application security. The **OWASP Top 10** is an awareness document listing the 10 most common **categories** of web security risk, updated every few years from data contributed by many organizations plus a community survey.

Two things to get right:
- These are **categories**, not specific bugs. "Injection" covers SQL injection, NoSQL injection, command injection, LDAP injection and more.
- It's a **starting point**, not a complete security checklist. For a detailed verification standard, OWASP publishes ASVS (Application Security Verification Standard).

This article uses the **2021 edition**, the one most widely referenced in interviews and training material. OWASP has since released a newer edition (2025) that reorders and merges/splits some categories; Broken Access Control is still first, and software supply chain risk gets more emphasis. When quoting a specific ranking, say which edition you mean. The vulnerability classes below remain core knowledge whatever the ranking.
:::

| # (2021) | Nhóm / Category | Ví dụ backend / Backend example |
|---|---|---|
| A01 | Broken Access Control | IDOR: `GET /orders/1002` xem được đơn người khác / reads someone else's order |
| A02 | Cryptographic Failures | Lưu mật khẩu bằng MD5, dữ liệu nhạy cảm không mã hóa / MD5 passwords, unencrypted sensitive data |
| A03 | Injection | SQL injection, command injection (XSS cũng thuộc nhóm này / XSS is included here) |
| A04 | Insecure Design | Reset mật khẩu bằng câu hỏi bí mật đoán được / Password reset via guessable security questions |
| A05 | Security Misconfiguration | Bật debug trên production, bucket S3 public / Debug mode in prod, public S3 bucket |
| A06 | Vulnerable and Outdated Components | Thư viện có CVE đã biết / Libraries with known CVEs |
| A07 | Identification and Authentication Failures | Không chống brute-force, session không hết hạn / No brute-force protection, sessions never expire |
| A08 | Software and Data Integrity Failures | Deserialize dữ liệu không tin cậy, CI/CD bị chèn mã / Untrusted deserialization, compromised CI/CD |
| A09 | Security Logging and Monitoring Failures | Không log lần đăng nhập thất bại, không có cảnh báo / No failed-login logs, no alerts |
| A10 | Server-Side Request Forgery (SSRF) | Server fetch URL do người dùng nhập tới metadata nội bộ / Server fetches a user URL pointing at internal metadata |

:::vi
## 2. Broken Access Control: lỗi số một

**Authentication** xác định bạn là ai; **authorization** xác định bạn được làm gì (xem [Authentication vs authorization](#/backend/fresher/auth-basics)). Broken access control là khi authorization bị thiếu hoặc sai. Các dạng phổ biến nhất:

- **IDOR** (Insecure Direct Object Reference): API nhận ID từ client và trả dữ liệu mà không kiểm tra người gọi có quyền với đối tượng đó không. Đổi `/invoices/1002` thành `/invoices/1003` là xem được hóa đơn người khác.
- **Leo thang đặc quyền theo chiều dọc:** user thường gọi được endpoint admin vì chỉ có frontend ẩn nút, backend không kiểm tra role.
- **Mass assignment:** API nhận nguyên body rồi `update(user, req.body)`, kẻ tấn công thêm `"role": "admin"` hoặc `"balance": 999999`.
- **Thiếu kiểm tra ở các method khác:** `GET` có kiểm tra nhưng `PUT`/`DELETE` trên cùng tài nguyên thì quên.

Nguyên tắc phòng thủ: **deny by default**, kiểm tra quyền ở **server cho mọi request**, và tốt nhất là đưa điều kiện sở hữu thẳng vào query để không thể quên.

Lưu ý: dùng UUID thay vì ID tăng dần giúp khó **đoán** ID hơn, nhưng **không phải** là authorization. ID có thể lộ qua log, URL chia sẻ, hoặc response khác.
:::
:::en
## 2. Broken Access Control: number one

**Authentication** establishes who you are; **authorization** establishes what you may do (see [Authentication vs authorization](#/backend/fresher/auth-basics)). Broken access control is when authorization is missing or wrong. The most common forms:

- **IDOR** (Insecure Direct Object Reference): the API takes an ID from the client and returns data without checking whether the caller has rights to that object. Changing `/invoices/1002` to `/invoices/1003` reveals someone else's invoice.
- **Vertical privilege escalation:** a regular user can call an admin endpoint because only the frontend hides the button; the backend never checks the role.
- **Mass assignment:** the API takes the whole body and does `update(user, req.body)`; the attacker adds `"role": "admin"` or `"balance": 999999`.
- **Missing checks on other methods:** `GET` is checked but `PUT`/`DELETE` on the same resource are forgotten.

Defensive principles: **deny by default**, check permissions **on the server for every request**, and ideally put the ownership condition straight into the query so it can't be forgotten.

Note: UUIDs instead of sequential IDs make IDs harder to **guess**, but they're **not** authorization. IDs leak through logs, shared URLs, or other responses.
:::

```ts
// ❌ IDOR: anyone logged in can read any invoice
app.get('/invoices/:id', auth, async (req, res) => {
  const invoice = await db.invoice.findUnique({ where: { id: req.params.id } })
  res.json(invoice)
})

// ✅ Ownership is part of the query; a miss returns 404 (don't reveal existence)
app.get('/invoices/:id', auth, async (req, res) => {
  const invoice = await db.invoice.findFirst({
    where: { id: req.params.id, accountId: req.user.accountId },
  })
  if (!invoice) return res.status(404).json({ error: 'not_found' })
  res.json(invoice)
})

// ✅ Against mass assignment: whitelist fields with a schema (zod)
const UpdateProfile = z.object({ name: z.string().max(100), avatarUrl: z.string().url() }).strict()
app.patch('/me', auth, async (req, res) => {
  const data = UpdateProfile.parse(req.body) // "role" or "balance" → validation error
  res.json(await db.user.update({ where: { id: req.user.id }, data }))
})
```

:::vi
### Bên trong: một request phải qua những lớp kiểm tra nào

Để thấy IDOR sinh ra ở đâu, hãy đi theo một request `GET /invoices/1003` từ user A (thuộc account 7), trong khi hóa đơn 1003 thuộc account 9:
1. **Xác thực (authentication):** middleware đọc cookie hoặc token, xác minh chữ ký và hạn, gắn `req.user = { id: A, accountId: 7, role: 'member' }`. Bước này chỉ trả lời "đây là A". Nó **không biết** A định truy cập gì.
2. **Kiểm tra quyền theo chức năng (function-level):** "role `member` có được gọi `GET /invoices/:id` không?" Có. Nhiều hệ thống dừng ở đây, và đây chính là lỗ hổng: quyền theo chức năng đúng, nhưng chưa ai hỏi "hóa đơn **nào**".
3. **Kiểm tra quyền theo đối tượng (object-level):** "hóa đơn 1003 có thuộc phạm vi của A không?" Đây là bước bị thiếu trong IDOR. Cách bền nhất là không làm nó như một câu `if` riêng, mà gộp vào query: `WHERE id = 1003 AND account_id = 7`. Query không tìm thấy gì, trả 404.
4. **Lọc trường (field-level):** kể cả khi được xem đối tượng, có trường nào A không được thấy (ví dụ ghi chú nội bộ) hay không được sửa (mass assignment)? Schema whitelist ở đầu vào và DTO ở đầu ra giải quyết bước này.

Vì sao gộp vào query lại tốt hơn `if (invoice.accountId !== req.user.accountId)`? Vì với `if`, mỗi endpoint mới là một cơ hội quên. Khi điều kiện nằm trong một hàm repository dùng chung (hoặc trong Row-Level Security của database), quên là điều khó làm hơn nhớ. Đây là nguyên tắc chung trong bảo mật: thiết kế sao cho **cách dễ nhất cũng là cách an toàn**.
:::
:::en
### Underneath: which checks a request must pass

To see where IDOR comes from, follow a request `GET /invoices/1003` from user A (in account 7), where invoice 1003 belongs to account 9:
1. **Authentication:** middleware reads the cookie or token, verifies signature and expiry, and sets `req.user = { id: A, accountId: 7, role: 'member' }`. This only answers "this is A". It has **no idea** what A wants to access.
2. **Function-level authorization:** "may role `member` call `GET /invoices/:id`?" Yes. Many systems stop here, and that's the hole: the function-level permission is right, but nobody has asked "**which** invoice".
3. **Object-level authorization:** "is invoice 1003 within A's scope?" This is the step missing in IDOR. The most robust way is not a separate `if` but folding it into the query: `WHERE id = 1003 AND account_id = 7`. The query finds nothing; return 404.
4. **Field-level filtering:** even when the object is visible, are there fields A mustn't see (internal notes) or mustn't change (mass assignment)? An input allowlist schema and an output DTO handle this step.

Why is folding it into the query better than `if (invoice.accountId !== req.user.accountId)`? Because with an `if`, every new endpoint is a chance to forget. When the condition lives in a shared repository function (or in database Row-Level Security), forgetting becomes harder than remembering. It's a general security principle: design so that **the easiest way is also the safe way**.
:::

```mermaid
flowchart TD
    R["GET /invoices/1003"] --> A1{"Valid session or token?"}
    A1 -- "No" --> E401["401 Unauthorized"]
    A1 -- "Yes, req.user set" --> A2{"Role may call this endpoint?"}
    A2 -- "No" --> E403["403 Forbidden"]
    A2 -- "Yes" --> A3["Query scoped by owner: WHERE id = 1003 AND account_id = 7"]
    A3 --> A4{"Row found?"}
    A4 -- "No" --> E404["404 Not Found, existence not revealed"]
    A4 -- "Yes" --> A5["Output DTO strips internal fields"]
    A5 --> OK["200 OK"]
```

:::vi
## 3. Injection: khi dữ liệu bị hiểu thành lệnh

Injection xảy ra khi dữ liệu người dùng được **nối chuỗi** vào một câu lệnh mà trình thông dịch (SQL engine, shell, MongoDB query parser) sẽ thực thi. Dữ liệu "vượt rào" thành một phần của lệnh.

**SQL injection:** `"SELECT * FROM users WHERE email = '" + email + "'"` với `email = "' OR '1'='1"` trả về mọi user. Tệ hơn, có thể dùng `UNION SELECT` để đọc bảng khác.

Phòng thủ gốc rễ là **parameterized query** (prepared statement): câu SQL và dữ liệu được gửi **riêng biệt** tới database, database parse câu lệnh trước rồi mới gắn giá trị vào, nên giá trị không bao giờ được hiểu là cú pháp SQL. Escape thủ công là cách làm dễ sai, không nên dựa vào.

Những chỗ parameter **không** dùng được: tên bảng, tên cột, hướng `ORDER BY`. Với chúng, dùng **whitelist** giá trị hợp lệ.

**NoSQL injection:** với MongoDB, nếu truyền thẳng `req.body` vào query, kẻ tấn công gửi `{"password": {"$ne": null}}` để vượt qua kiểm tra mật khẩu. Phòng thủ: validate kiểu dữ liệu (password phải là string).

**Command injection:** `exec("convert " + filename)` với `filename = "a.png; rm -rf /"`. Phòng thủ: tránh gọi shell; dùng `execFile`/`spawn` với mảng tham số (không qua shell), và validate input.
:::
:::en
## 3. Injection: when data is interpreted as code

Injection happens when user data is **concatenated** into a command that an interpreter (SQL engine, shell, MongoDB query parser) executes. The data "escapes" into being part of the command.

**SQL injection:** `"SELECT * FROM users WHERE email = '" + email + "'"` with `email = "' OR '1'='1"` returns every user. Worse, `UNION SELECT` can read other tables.

The root fix is **parameterized queries** (prepared statements): the SQL text and the data are sent to the database **separately**; the database parses the statement first and binds values afterwards, so values are never interpreted as SQL syntax. Manual escaping is error-prone and shouldn't be relied on.

Places where parameters **don't** work: table names, column names, `ORDER BY` direction. For those, use a **whitelist** of allowed values.

**NoSQL injection:** with MongoDB, passing `req.body` straight into a query lets an attacker send `{"password": {"$ne": null}}` to bypass the password check. Defense: validate types (password must be a string).

**Command injection:** `exec("convert " + filename)` with `filename = "a.png; rm -rf /"`. Defense: avoid the shell; use `execFile`/`spawn` with an argument array (no shell involved), and validate input.
:::

```ts
// ❌ SQL injection
await pool.query(`SELECT * FROM users WHERE email = '${req.query.email}'`)

// ✅ Parameterized: the value is bound, never parsed as SQL
await pool.query('SELECT id, email FROM users WHERE email = $1', [req.query.email])

// ✅ Identifiers can't be parameters → whitelist them
const SORTABLE = { created: 'created_at', price: 'price' } as const
const col = SORTABLE[req.query.sort as keyof typeof SORTABLE] ?? 'created_at'
const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC'
await pool.query(`SELECT * FROM products ORDER BY ${col} ${dir} LIMIT $1`, [20])

// ❌ Command injection via the shell
exec(`convert ${file} out.png`)
// ✅ No shell, arguments passed as an array
execFile('convert', [file, 'out.png'])
```

:::vi
### Bên trong: vì sao nối chuỗi biến dữ liệu thành lệnh

Database nhận câu SQL dưới dạng **văn bản** và phải phân tích nó trước khi chạy, giống trình biên dịch: tách token (từ khóa, tên, chuỗi, toán tử), dựng cây cú pháp, lên kế hoạch thực thi, rồi mới chạy. Injection là chuyện xảy ra ở **bước tách token**.

Theo dõi từng bước với code `"... WHERE email = '" + email + "' AND password_hash = '" + h + "'"` và input `email = admin@x.com' --`:
1. Ứng dụng nối chuỗi, ra văn bản: `SELECT * FROM users WHERE email = 'admin@x.com' --' AND password_hash = '...'`.
2. Tokenizer đọc dấu `'` mở chuỗi, đọc `admin@x.com`, gặp dấu `'` thứ hai và **đóng chuỗi**. Dấu nháy mà kẻ tấn công gõ vào đã được hiểu là cú pháp, không phải dữ liệu.
3. Tokenizer gặp `--`: bắt đầu comment, toàn bộ phần còn lại (kiểm tra mật khẩu) bị bỏ.
4. Cây cú pháp cuối cùng chỉ còn `WHERE email = 'admin@x.com'`. Đăng nhập thành admin mà không cần mật khẩu.

Ý tưởng then chốt: database **không thể phân biệt** phần nào do lập trình viên viết và phần nào do người dùng gõ, vì khi đến tay nó, tất cả chỉ là một chuỗi ký tự. Escape cố gắng "vô hiệu hóa" ký tự đặc biệt, nhưng phải đúng với từng database, từng bảng mã, từng ngữ cảnh (trong chuỗi, trong tên cột, trong `LIKE`), nên rất dễ sót.

**Parameterized query giải quyết tận gốc** bằng cách gửi lệnh và dữ liệu trên **hai kênh khác nhau**. Với PostgreSQL (extended query protocol), driver gửi các message riêng:
1. **Parse:** gửi văn bản `SELECT * FROM users WHERE email = $1`. Database tách token và dựng cây ngay lúc này, khi **chưa có dữ liệu người dùng nào**. `$1` là một nút "tham số" trong cây.
2. **Bind:** gửi giá trị cho `$1` dưới dạng byte thô kèm độ dài. Giá trị không bao giờ đi qua tokenizer, nên dấu nháy hay `--` trong đó chỉ là ký tự của chuỗi.
3. **Execute:** chạy cây đã có với giá trị đã gắn.

Cấu trúc câu lệnh đã bị "đóng băng" ở bước 1, nên không có input nào thay đổi được nó. (Một số driver ở một số chế độ tự thay tham số vào văn bản phía client; khi đó an toàn phụ thuộc vào escape của driver. Kiểm tra cấu hình driver của bạn nếu cần chắc chắn.)
:::
:::en
### Underneath: why concatenation turns data into code

The database receives SQL as **text** and must analyze it before running it, like a compiler: split it into tokens (keywords, names, strings, operators), build a syntax tree, plan execution, then run. Injection happens at the **tokenizing step**.

Step by step with the code `"... WHERE email = '" + email + "' AND password_hash = '" + h + "'"` and the input `email = admin@x.com' --`:
1. The app concatenates, producing the text: `SELECT * FROM users WHERE email = 'admin@x.com' --' AND password_hash = '...'`.
2. The tokenizer reads `'` opening a string, reads `admin@x.com`, meets the second `'` and **closes the string**. The quote the attacker typed has been interpreted as syntax, not data.
3. The tokenizer meets `--`: a comment starts, and the rest (the password check) is discarded.
4. The final syntax tree is just `WHERE email = 'admin@x.com'`. Logged in as admin without a password.

The key idea: the database **cannot tell** which parts the developer wrote and which the user typed, because by the time it sees them it's all one string of characters. Escaping tries to "neutralize" special characters, but it must be right for every database, encoding and context (inside a string, an identifier, a `LIKE` pattern), so it's easy to miss a case.

**Parameterized queries fix it at the root** by sending code and data on **two separate channels**. With PostgreSQL (the extended query protocol), the driver sends separate messages:
1. **Parse:** sends the text `SELECT * FROM users WHERE email = $1`. The database tokenizes and builds the tree now, when **no user data is present**. `$1` is a "parameter" node in the tree.
2. **Bind:** sends the value for `$1` as raw bytes with a length. The value never passes through the tokenizer, so quotes or `--` in it are just characters of a string.
3. **Execute:** runs the existing tree with the bound value.

The statement's structure was frozen at step 1, so no input can change it. (Some drivers in some modes substitute parameters into the text client-side; safety then depends on the driver's escaping. Check your driver's configuration if you need certainty.)
:::

```mermaid
sequenceDiagram
    participant App
    participant DB as PostgreSQL
    Note over App,DB: Concatenation, one channel
    App->>DB: Query text with user input inside
    DB->>DB: tokenize, user quote closes the string, comment drops the rest
    DB-->>App: rows for admin, password never checked
    Note over App,DB: Parameterized, two channels
    App->>DB: Parse SELECT ... WHERE email = $1
    DB->>DB: tree built, $1 is a placeholder node
    App->>DB: Bind $1 = raw bytes of the input
    App->>DB: Execute
    DB-->>App: no rows, the whole input was compared as one string
```

:::vi
**Không thấy output vẫn khai thác được.** Nhiều người nghĩ "endpoint không trả dữ liệu ra thì injection vô hại". Sai. Với **blind SQL injection**, kẻ tấn công hỏi database từng câu có/không: chèn `AND substring(password_hash, 1, 1) = 'a'` và quan sát response khác nhau (boolean-based), hoặc chèn một hàm làm chậm có điều kiện và đo thời gian phản hồi (time-based). Lặp lại hàng nghìn lần bằng công cụ tự động là đọc được cả bảng, từng ký tự một. Vì vậy mọi chỗ nối chuỗi đều phải sửa, không có chỗ nào "không quan trọng".

**NoSQL injection theo cùng nguyên lý, khác cú pháp.** MongoDB không parse văn bản mà nhận **object**. Nếu `req.body.password` được phép là object thay vì string, kẻ tấn công gửi `{"$ne": null}`, và object đó được hiểu là **toán tử** chứ không phải giá trị. Dữ liệu lại vượt rào thành lệnh, chỉ là qua cấu trúc JSON thay vì dấu nháy. Phòng thủ tương ứng là ép kiểu: validate mọi input là kiểu nguyên thủy mong đợi trước khi đưa vào query.
:::
:::en
**No visible output doesn't mean no exploit.** Many people think "the endpoint doesn't return data, so injection is harmless". Wrong. With **blind SQL injection**, the attacker asks the database yes/no questions: inject `AND substring(password_hash, 1, 1) = 'a'` and watch for different responses (boolean-based), or inject a conditional delay and measure response time (time-based). Repeated thousands of times by automated tools, that reads whole tables one character at a time. So every concatenation must be fixed; none is "unimportant".

**NoSQL injection follows the same principle with different syntax.** MongoDB doesn't parse text; it receives **objects**. If `req.body.password` is allowed to be an object instead of a string, the attacker sends `{"$ne": null}`, and that object is interpreted as an **operator** rather than a value. Data crosses into code again, via JSON structure instead of quotes. The matching defense is type enforcement: validate every input as the expected primitive type before it reaches a query.
:::

:::vi
## 4. Cryptographic failures, authentication failures

**Cryptographic failures** (trước đây gọi là "Sensitive Data Exposure") là lộ dữ liệu nhạy cảm do mã hóa thiếu hoặc sai:
- Truyền dữ liệu qua HTTP thường thay vì HTTPS; nên bật HSTS.
- Lưu mật khẩu bằng hash nhanh (MD5, SHA-256 không salt). Phải dùng thuật toán chậm có salt như bcrypt, scrypt, Argon2 (xem [Lưu mật khẩu an toàn](#/backend/fresher/password-hashing)).
- Tự chế thuật toán mã hóa, dùng chế độ ECB, hard-code key trong source code. Key phải nằm trong secret manager/KMS.
- Lưu số thẻ, CMND/CCCD dạng plain text trong database và backup.

**Authentication failures:**
- Không giới hạn số lần đăng nhập sai: bị brute-force và **credential stuffing** (thử danh sách email/mật khẩu bị lộ từ trang khác). Phòng: rate limit theo tài khoản và IP (xem [Rate limiting](#/backend/middle/rate-limiting)), MFA, kiểm tra mật khẩu có trong danh sách đã lộ.
- Thông báo lỗi khác nhau cho "email không tồn tại" và "sai mật khẩu" giúp kẻ tấn công dò tài khoản (user enumeration).
- Session ID không được đổi sau khi đăng nhập (session fixation), session hoặc refresh token không hết hạn, đăng xuất không thu hồi token.
- JWT: chấp nhận `alg: none`, không kiểm tra chữ ký hoặc `exp`, dùng secret yếu (xem [JWT và OAuth 2.0](#/backend/junior/jwt-oauth)).
:::
:::en
## 4. Cryptographic failures, authentication failures

**Cryptographic failures** (formerly "Sensitive Data Exposure") means leaking sensitive data through missing or wrong cryptography:
- Sending data over plain HTTP instead of HTTPS; enable HSTS.
- Storing passwords with fast hashes (MD5, unsalted SHA-256). Use slow salted algorithms like bcrypt, scrypt, Argon2 (see [Storing passwords safely](#/backend/fresher/password-hashing)).
- Home-made crypto, ECB mode, keys hard-coded in source. Keys belong in a secret manager/KMS.
- Card numbers or national ID numbers stored as plain text in the database and backups.

**Authentication failures:**
- No limit on failed logins: open to brute-force and **credential stuffing** (trying email/password lists leaked from other sites). Defend with rate limits by account and IP (see [Rate limiting](#/backend/middle/rate-limiting)), MFA, and checking passwords against known-breached lists.
- Different error messages for "email doesn't exist" and "wrong password" let attackers discover accounts (user enumeration).
- Session ID not rotated after login (session fixation), sessions or refresh tokens that never expire, logout that doesn't revoke tokens.
- JWT: accepting `alg: none`, not verifying the signature or `exp`, weak secrets (see [JWT and OAuth 2.0](#/backend/junior/jwt-oauth)).
:::

:::vi
### Bên trong ba lỗi xác thực kinh điển

**Vì sao mật khẩu phải hash chậm.** Kịch bản thật không phải là ai đó thử mật khẩu qua form đăng nhập (đã có rate limit chặn), mà là **database bị lộ** và kẻ tấn công thử offline trên máy của họ, không giới hạn số lần:
1. Họ có bảng `email, password_hash`.
2. Với mỗi mật khẩu trong danh sách phổ biến, họ tính hash và so sánh.
3. Nếu hash là SHA-256 không salt, một lần tính dùng được cho **mọi user** cùng lúc (và có sẵn bảng tra cứu tính trước). Phần cứng hiện đại tính được lượng hash nhanh khổng lồ mỗi giây.

**Salt** (chuỗi ngẫu nhiên riêng cho từng user, lưu cạnh hash) buộc họ tính lại cho **từng user**, vô hiệu bảng tra cứu sẵn. **Work factor** của bcrypt/Argon2 làm mỗi lần tính tốn có chủ đích (Argon2 còn tốn bộ nhớ, gây khó cho GPU). Server chỉ tính một lần mỗi lần đăng nhập nên chấp nhận được; kẻ tấn công phải tính hàng tỷ lần nên chi phí nhân lên tương ứng.

**JWT algorithm confusion.** JWT tự khai báo thuật toán ký trong header (`alg`). Nếu thư viện xác minh **tin vào header đó**:
1. Server ký bằng RS256: private key để ký, public key (công khai) để xác minh.
2. Kẻ tấn công tạo token với `alg: HS256` (HMAC, dùng một secret chung), và dùng **chính public key** làm secret HMAC để ký payload `{"role": "admin"}`.
3. Server gọi `verify(token, publicKey)` mà không cố định thuật toán. Thư viện đọc `alg: HS256`, dùng `publicKey` làm secret HMAC, chữ ký khớp. Token giả được chấp nhận.

Biến thể đơn giản hơn là `alg: none` (không có chữ ký). Cách chặn chung: **server quyết định thuật toán**, không phải token: luôn truyền danh sách `algorithms` được phép khi verify.

**Session fixation.**
1. Kẻ tấn công lấy một session ID hợp lệ chưa đăng nhập từ server.
2. Họ khiến nạn nhân dùng session ID đó (ví dụ qua một link nếu hệ thống nhận session ID trên URL).
3. Nạn nhân đăng nhập. Nếu server chỉ "nâng cấp" session cũ thành đã đăng nhập, session ID mà kẻ tấn công biết giờ là session của nạn nhân.

Chặn: **luôn cấp session ID mới ngay sau khi đăng nhập** (và sau khi đổi quyền), hủy ID cũ.
:::
:::en
### Underneath three classic authentication failures

**Why passwords must be hashed slowly.** The real scenario isn't someone trying passwords through the login form (rate limiting handles that); it's the **database leaking** and the attacker guessing offline on their own hardware, with no attempt limit:
1. They have a table of `email, password_hash`.
2. For each password in a list of common ones, they compute the hash and compare.
3. If the hash is unsalted SHA-256, one computation works against **every user** at once (and precomputed lookup tables exist). Modern hardware computes enormous numbers of fast hashes per second.

A **salt** (a random string per user, stored next to the hash) forces them to recompute for **each user**, defeating precomputed tables. The **work factor** of bcrypt/Argon2 makes each computation deliberately expensive (Argon2 is also memory-hard, which hampers GPUs). The server computes once per login, which is acceptable; the attacker computes billions of times, so their cost multiplies accordingly.

**JWT algorithm confusion.** A JWT declares its own signing algorithm in the header (`alg`). If the verifying library **trusts that header**:
1. The server signs with RS256: the private key signs, the (public) public key verifies.
2. The attacker crafts a token with `alg: HS256` (HMAC, a shared secret) and uses **the public key itself** as the HMAC secret to sign the payload `{"role": "admin"}`.
3. The server calls `verify(token, publicKey)` without pinning the algorithm. The library reads `alg: HS256`, uses `publicKey` as the HMAC secret, and the signature matches. The forged token is accepted.

A simpler variant is `alg: none` (no signature). The general fix: **the server decides the algorithm**, not the token; always pass an allowed `algorithms` list when verifying.

**Session fixation.**
1. The attacker obtains a valid, not-yet-authenticated session ID from the server.
2. They get the victim to use that session ID (e.g. via a link, if the system accepts session IDs in URLs).
3. The victim logs in. If the server just "upgrades" the old session to authenticated, the session ID the attacker knows is now the victim's session.

Fix: **always issue a new session ID right after login** (and after privilege changes), invalidating the old one.
:::

```ts
import jwt from 'jsonwebtoken'

// ❌ Trusts the alg header in the token
const claims = jwt.verify(token, publicKey)

// ✅ The server pins the algorithm; HS256 or none tokens are rejected
const safeClaims = jwt.verify(token, publicKey, { algorithms: ['RS256'] })

// ✅ Rotate the session ID on login (express-session)
req.session.regenerate((err) => {
  if (err) return next(err)
  req.session.userId = user.id
  res.json({ ok: true })
})
```

:::vi
## 5. SSRF: biến server thành công cụ tấn công nội bộ

**SSRF** (Server-Side Request Forgery) xảy ra khi server gửi HTTP request tới một URL do người dùng kiểm soát: tính năng "nhập URL ảnh đại diện", webhook, tạo preview link, import từ URL. Kẻ tấn công nhập URL trỏ vào **mạng nội bộ** mà từ ngoài không với tới được:

- `http://169.254.169.254/...`: dịch vụ metadata của cloud (AWS, GCP, Azure). Trên môi trường cấu hình cũ, endpoint này có thể trả credentials tạm thời của máy chủ. AWS có IMDSv2 yêu cầu token qua `PUT` trước, khiến SSRF kiểu GET đơn giản khó khai thác hơn; nên bật bắt buộc.
- `http://localhost:6379`, `http://10.0.0.5/admin`: Redis, admin panel nội bộ không có xác thực.

Phòng thủ khó hơn tưởng tượng, vì kiểm tra chuỗi URL là không đủ:
- **Resolve DNS rồi kiểm tra IP** thuộc dải private/loopback/link-local hay không; nhưng phải **kết nối đúng IP đã kiểm tra**, nếu không sẽ bị **DNS rebinding** (lần resolve đầu trả IP công khai, lần sau trả `127.0.0.1`).
- Không tự động theo **redirect**, hoặc kiểm tra lại từng bước redirect.
- Chỉ cho phép scheme `http`/`https`, cân nhắc whitelist domain nếu nghiệp vụ cho phép.
- Phòng thủ ở tầng mạng: cho dịch vụ gọi URL ngoài chạy trong mạng tách biệt, chỉ có egress ra internet qua proxy, không với tới mạng nội bộ.
:::
:::en
## 5. SSRF: turning your server into an internal attack tool

**SSRF** (Server-Side Request Forgery) happens when the server sends an HTTP request to a user-controlled URL: "avatar from URL", webhooks, link previews, import-from-URL. The attacker enters a URL pointing into the **internal network**, which is unreachable from outside:

- `http://169.254.169.254/...`: the cloud metadata service (AWS, GCP, Azure). On older configurations this endpoint can return the instance's temporary credentials. AWS's IMDSv2 requires obtaining a token via `PUT` first, which makes simple GET-based SSRF much harder to exploit; enforce it.
- `http://localhost:6379`, `http://10.0.0.5/admin`: Redis, internal admin panels without authentication.

Defending is harder than it looks, because checking the URL string isn't enough:
- **Resolve DNS, then check the IP** isn't private/loopback/link-local; but you must **connect to the exact IP you checked**, otherwise **DNS rebinding** beats you (the first lookup returns a public IP, the next returns `127.0.0.1`).
- Don't follow **redirects** automatically, or re-check every hop.
- Allow only `http`/`https` schemes; consider a domain allowlist if the feature permits.
- Network-level defense: run the URL-fetching service in an isolated network whose only egress is an internet proxy, with no route to internal systems.
:::

:::vi
### Đi qua từng bước: một cuộc tấn công SSRF và DNS rebinding

**Kịch bản cơ bản** với tính năng "avatar từ URL" chạy trên một máy ảo cloud:
1. Kẻ tấn công gửi `avatarUrl = http://169.254.169.254/<đường dẫn credentials>`.
2. Server không kiểm tra, gọi URL đó. Request xuất phát **từ bên trong** máy ảo, nên tới được dịch vụ metadata (vốn chỉ trả lời request từ chính máy đó).
3. Server lưu response làm "ảnh", hoặc trả thông báo lỗi chứa nội dung response. Kẻ tấn công đọc được credentials tạm thời của role gắn với máy và dùng chúng gọi API cloud từ bên ngoài.

Điểm mấu chốt: tường lửa bảo vệ mạng nội bộ khỏi **bên ngoài**, nhưng server của bạn đứng **bên trong**. SSRF mượn vị trí đó.

**Vì sao kiểm tra chuỗi URL không đủ.** Có vô số cách viết cùng một địa chỉ nội bộ: dạng thập phân hay thập lục phân của IP, IPv6 ánh xạ IPv4, tên miền do kẻ tấn công kiểm soát trỏ về `127.0.0.1`. Do đó phải kiểm tra **IP sau khi resolve**. Nhưng ngay cả thế vẫn có lỗ hổng thời gian, gọi là **DNS rebinding**:
1. Kẻ tấn công sở hữu `evil.example` với DNS TTL rất ngắn.
2. Server resolve `evil.example` để kiểm tra: nhận IP công khai, hợp lệ.
3. Thư viện HTTP **resolve lại lần nữa** khi thật sự kết nối. Lần này DNS trả `169.254.169.254`.
4. Server kết nối vào địa chỉ nội bộ, dù bước kiểm tra đã "pass".

Lời giải là **kiểm tra và kết nối trên cùng một IP**: resolve một lần, kiểm tra IP, rồi ép thư viện HTTP dùng đúng IP đó (code bên dưới). Redirect cũng phải đi lại toàn bộ vòng kiểm tra, vì URL công khai có thể trả `302` về địa chỉ nội bộ.

**Vì sao IMDSv2 giúp.** Với IMDSv2, muốn đọc metadata phải gửi `PUT` kèm một header đặc biệt để lấy token, rồi gửi token trong header ở request sau. Hầu hết lỗ hổng SSRF chỉ cho kẻ tấn công điều khiển **URL** của một request `GET`, không điều khiển được method và header, nên không lấy được token. Đó là lớp phòng thủ ở phía hạ tầng, bổ sung chứ không thay thế kiểm tra ở ứng dụng.
:::
:::en
### Step by step: an SSRF attack and DNS rebinding

**The basic scenario** with an "avatar from URL" feature running on a cloud VM:
1. The attacker submits `avatarUrl = http://169.254.169.254/<credentials path>`.
2. The server doesn't check and fetches it. The request originates **inside** the VM, so it reaches the metadata service (which only answers requests from that very machine).
3. The server stores the response as the "image", or returns an error message containing the response. The attacker reads the temporary credentials of the role attached to the machine and uses them to call the cloud API from outside.

The crux: firewalls protect the internal network from the **outside**, but your server stands **inside**. SSRF borrows that position.

**Why checking the URL string isn't enough.** There are countless ways to write the same internal address: decimal or hex IP forms, IPv4-mapped IPv6, an attacker-controlled domain pointing to `127.0.0.1`. So you must check **the IP after resolution**. Even then there's a timing gap called **DNS rebinding**:
1. The attacker owns `evil.example` with a very short DNS TTL.
2. The server resolves `evil.example` to check it: gets a public IP, fine.
3. The HTTP library **resolves again** when it actually connects. This time DNS returns `169.254.169.254`.
4. The server connects to the internal address even though the check "passed".

The fix is to **check and connect using the same IP**: resolve once, check the IP, then force the HTTP library to use exactly that IP (code below). Redirects must go through the whole check again, since a public URL can return a `302` to an internal address.

**Why IMDSv2 helps.** With IMDSv2, reading metadata requires a `PUT` with a special header to obtain a token, then sending the token in a header on later requests. Most SSRF bugs only let the attacker control the **URL** of a `GET`, not the method or headers, so they can't get the token. It's an infrastructure-side layer that complements, not replaces, the application check.
:::

```mermaid
sequenceDiagram
    participant Att as Attacker DNS
    participant App as App server
    participant Meta as "169.254.169.254"
    App->>Att: resolve evil.example (for validation)
    Att-->>App: 203.0.113.10, public, check passes
    App->>Att: resolve again inside the HTTP client
    Att-->>App: 169.254.169.254 (TTL expired, rebound)
    App->>Meta: GET credentials path
    Meta-->>App: temporary credentials
    Note over App,Meta: Fix - resolve once, validate, connect to that exact IP
```

```ts
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import ipaddr from 'ipaddr.js'

// Resolve once, validate, then pin the connection to the validated IP
async function safeFetch(rawUrl: string, redirectsLeft = 3): Promise<Buffer> {
  const url = new URL(rawUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme_not_allowed')

  const { address, family } = await dns.lookup(url.hostname)
  if (ipaddr.process(address).range() !== 'unicast') throw new Error('ip_not_allowed') // private, loopback, linkLocal...

  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = client.get(url, {
      lookup: (_host, _opts, cb) => cb(null, address, family), // no second DNS lookup
      timeout: 5000,
    }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        if (redirectsLeft === 0) return reject(new Error('too_many_redirects'))
        return resolve(safeFetch(new URL(res.headers.location, url).toString(), redirectsLeft - 1)) // re-validate every hop
      }
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > 5_000_000) req.destroy(new Error('too_large'))
        else chunks.push(c)
      })
      res.on('end', () => resolve(Buffer.concat(chunks)))
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}
```

:::vi
## 6. Các nhóm còn lại từ góc nhìn backend

- **Insecure Design:** lỗi nằm ở thiết kế chứ không phải code. Ví dụ: luồng "chuyển tiền" không có giới hạn và không xác thực lại; mã giảm giá dùng được vô hạn lần do không ràng buộc; OTP 4 số không giới hạn số lần thử (chỉ 10.000 khả năng). Phòng: threat modeling khi thiết kế, đặt câu hỏi "kẻ xấu sẽ lạm dụng tính năng này thế nào?".
- **Security Misconfiguration:** trả stack trace cho client, để mặc định tài khoản admin, CORS `*` kèm credentials, header bảo mật thiếu, port database mở ra internet, bucket storage public. Phòng: cấu hình qua code (IaC), môi trường production tối giản, quét cấu hình tự động.
- **Vulnerable Components:** phần lớn code của một ứng dụng hiện đại là dependency. Dùng `npm audit`, Dependabot/Renovate, quét image container, commit lockfile, và có quy trình vá khi có CVE nghiêm trọng.
- **Software and Data Integrity Failures:** deserialize dữ liệu không tin cậy (có thể dẫn tới thực thi mã trong một số ngôn ngữ/thư viện), tải script từ CDN không có Subresource Integrity, pipeline CI/CD cho phép chèn mã, auto-update không kiểm tra chữ ký. Phòng: ký và xác minh artifact, bảo vệ pipeline, chỉ deserialize định dạng an toàn như JSON vào schema rõ ràng.
- **Logging and Monitoring Failures:** không biết mình bị tấn công. Phải log các sự kiện bảo mật (đăng nhập thất bại, thay đổi quyền, truy cập bị từ chối) và có cảnh báo; nhưng **không** log mật khẩu, token, số thẻ (xem [Logging có cấu trúc](#/backend/junior/logging)).
:::
:::en
## 6. The remaining categories from a backend view

- **Insecure Design:** the flaw is in the design, not the code. Examples: a "transfer money" flow with no limits and no re-authentication; a discount code usable unlimited times because nothing constrains it; a 4-digit OTP with unlimited attempts (only 10,000 possibilities). Defense: threat modeling during design, asking "how would a bad actor abuse this feature?".
- **Security Misconfiguration:** returning stack traces to clients, default admin accounts, CORS `*` with credentials, missing security headers, database ports open to the internet, public storage buckets. Defense: configuration as code (IaC), minimal production environments, automated configuration scanning.
- **Vulnerable Components:** most of a modern app's code is dependencies. Use `npm audit`, Dependabot/Renovate, container image scanning, committed lockfiles, and a patching process for critical CVEs.
- **Software and Data Integrity Failures:** deserializing untrusted data (which can lead to code execution in some languages/libraries), loading CDN scripts without Subresource Integrity, CI/CD pipelines that allow code injection, auto-updates without signature checks. Defense: sign and verify artifacts, protect the pipeline, deserialize only safe formats like JSON into explicit schemas.
- **Logging and Monitoring Failures:** not knowing you're under attack. Log security events (failed logins, permission changes, denied access) and alert on them; but **never** log passwords, tokens or card numbers (see [Structured logging](#/backend/junior/logging)).
:::

```ts
import helmet from 'helmet'

app.use(helmet()) // sensible security headers (HSTS, X-Content-Type-Options, ...)
app.use(express.json({ limit: '100kb' })) // cap body size

// Never leak internals: log the details, return a generic message
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  logger.error({ err, path: req.path, userId: req.user?.id }, 'unhandled error')
  res.status(500).json({ error: 'internal_error', requestId: req.id })
})
```

:::vi
## 7. Tư duy phòng thủ chung

- **Defense in depth:** nhiều lớp phòng thủ chồng lên nhau (WAF, validate input, parameterized query, least privilege cho DB user). Một lớp thủng thì lớp khác vẫn chặn.
- **Least privilege:** user database của ứng dụng không cần quyền `DROP TABLE`; service đọc báo cáo chỉ cần quyền đọc trên replica.
- **Validate input ở biên, encode output theo ngữ cảnh:** validate theo whitelist (kiểu, độ dài, định dạng); khi xuất ra HTML/SQL/shell thì encode hoặc tham số hóa theo đúng ngữ cảnh đó.
- **Không tin client:** giá trị giá tiền, role, user ID trong body đều có thể bị sửa. Lấy user từ token đã xác thực, giá từ database.
- **Shift left:** SAST, quét dependency, quét secret trong CI; review code có checklist bảo mật; penetration test định kỳ.
:::
:::en
## 7. General defensive mindset

- **Defense in depth:** stacked layers (WAF, input validation, parameterized queries, least-privilege DB user). If one layer fails, another still stops the attack.
- **Least privilege:** the app's database user doesn't need `DROP TABLE`; a reporting service needs only read access on a replica.
- **Validate input at the edge, encode output for its context:** validate by allowlist (type, length, format); when emitting into HTML/SQL/shell, encode or parameterize for that specific context.
- **Never trust the client:** price, role, user ID in the body can all be tampered with. Take the user from the verified token and the price from the database.
- **Shift left:** SAST, dependency scanning, secret scanning in CI; code review with a security checklist; periodic penetration tests.
:::

:::vi
## 8. Lỗi hay gặp

- Chỉ ẩn nút trên frontend mà không kiểm tra quyền ở backend.
- Nghĩ ORM tự động chống mọi SQL injection: các hàm raw query hoặc nối chuỗi trong ORM vẫn dính.
- Validate URL bằng regex rồi coi như đã chống được SSRF.
- Trả về `403` cho tài nguyên của người khác, vô tình xác nhận tài nguyên đó tồn tại (thường nên trả `404`).
- Log toàn bộ request body, kéo theo mật khẩu và token vào hệ thống log.
- Dùng một secret JWT yếu hoặc commit file `.env` lên git.
:::
:::en
## 8. Common mistakes

- Hiding buttons in the frontend without checking permissions in the backend.
- Believing the ORM prevents all SQL injection: raw query functions or string concatenation inside the ORM are still vulnerable.
- Validating URLs with a regex and calling SSRF solved.
- Returning `403` for another user's resource, confirming it exists (usually return `404`).
- Logging whole request bodies, dragging passwords and tokens into the log system.
- A weak JWT secret, or committing the `.env` file to git.
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. Parameterized query chống SQL injection như thế nào? Có trường hợp nào nó không giúp được? / How do parameterized queries prevent SQL injection, and where don't they help?</summary>

:::vi
Câu SQL có placeholder và các giá trị được gửi riêng tới database. Database parse và lên kế hoạch cho câu lệnh trước, giá trị chỉ được gắn vào như dữ liệu, nên dù chứa dấu nháy hay `OR 1=1` thì cũng chỉ là một chuỗi để so sánh. Nó không giúp được với những phần không phải giá trị: tên bảng, tên cột, từ khóa `ASC/DESC`. Với chúng tôi dùng whitelist ánh xạ từ input sang tên cột cố định. Và nó cũng không giúp nếu ai đó vẫn nối chuỗi trong hàm raw query của ORM.
:::
:::en
The SQL has placeholders and the values are sent to the database separately. The database parses and plans the statement first; values are bound purely as data, so even if they contain quotes or `OR 1=1` they're just a string to compare. It doesn't help with parts that aren't values: table names, column names, `ASC/DESC`. For those I map input through an allowlist to fixed column names. And it doesn't help if someone still concatenates strings inside an ORM's raw query function.
:::

</details>

<details>
<summary>Q2. IDOR là gì và bạn phòng chống nó trong codebase thế nào cho bền vững? / What is IDOR and how do you prevent it sustainably across a codebase?</summary>

:::vi
IDOR là khi API dùng ID do client gửi để truy cập đối tượng mà không kiểm tra quyền sở hữu, nên đổi ID là xem được dữ liệu người khác. Để bền vững, tôi không dựa vào việc từng developer nhớ kiểm tra: đưa điều kiện tenant/owner vào tầng repository hoặc query scope mặc định, trả 404 khi không tìm thấy trong phạm vi của user, viết test tự động gọi tài nguyên của user khác cho mọi endpoint, và với hệ thống multi-tenant có thể dùng Row-Level Security của PostgreSQL làm lớp bảo vệ thứ hai. UUID giúp khó đoán hơn nhưng không thay thế được kiểm tra quyền.
:::
:::en
IDOR is when an API uses a client-supplied ID to access an object without checking ownership, so changing the ID reveals other people's data. To make prevention sustainable I don't rely on each developer remembering: put the tenant/owner condition into the repository layer or a default query scope, return 404 when the object isn't within the user's scope, write automated tests that request another user's resources for every endpoint, and in multi-tenant systems use PostgreSQL Row-Level Security as a second layer. UUIDs make guessing harder but don't replace authorization.
:::

</details>

<details>
<summary>Q3. Tính năng "tải ảnh từ URL" có rủi ro gì? Bạn thiết kế nó an toàn ra sao? / What are the risks of an "upload image from URL" feature, and how do you make it safe?</summary>

:::vi
Rủi ro chính là SSRF: người dùng nhập URL trỏ vào metadata cloud hoặc dịch vụ nội bộ, server sẽ gọi thay họ. Tôi sẽ chỉ cho phép http/https; resolve DNS, từ chối IP private, loopback, link-local, rồi kết nối đúng tới IP đã kiểm tra để tránh DNS rebinding; tắt auto-redirect hoặc kiểm tra lại từng bước; đặt timeout và giới hạn kích thước response; kiểm tra content-type và giải mã ảnh để chắc là ảnh thật. Tốt nhất là chạy phần fetch trong một worker ở mạng tách biệt chỉ ra được internet, và bật IMDSv2 trên cloud.
:::
:::en
The main risk is SSRF: the user enters a URL pointing at cloud metadata or an internal service, and the server calls it on their behalf. I'd allow only http/https; resolve DNS, reject private, loopback and link-local IPs, then connect to exactly the checked IP to avoid DNS rebinding; disable auto-redirects or re-validate each hop; set timeouts and a response size limit; check content-type and decode the image to make sure it's really an image. Ideally the fetch runs in a worker on an isolated network that can only reach the internet, and IMDSv2 is enforced in the cloud.
:::

</details>

<details>
<summary>Q4. Endpoint đăng nhập cần những biện pháp bảo vệ nào? / What protections does a login endpoint need?</summary>

:::vi
Mật khẩu hash bằng bcrypt hoặc Argon2. Rate limit theo cả tài khoản và IP để chống brute-force và credential stuffing, có thể thêm CAPTCHA sau vài lần sai. Thông báo lỗi chung "email hoặc mật khẩu không đúng" và thời gian phản hồi tương đương để tránh dò tài khoản. Hỗ trợ MFA. Sau khi đăng nhập thì tạo session ID mới, cookie `HttpOnly`, `Secure`, `SameSite`. Log và cảnh báo khi số lần thất bại tăng bất thường. Kiểm tra mật khẩu mới với danh sách mật khẩu đã lộ.
:::
:::en
Passwords hashed with bcrypt or Argon2. Rate limits by both account and IP against brute-force and credential stuffing, maybe a CAPTCHA after a few failures. A generic "email or password is incorrect" message and similar response times to prevent account enumeration. MFA support. After login, issue a new session ID with `HttpOnly`, `Secure`, `SameSite` cookies. Log and alert on unusual spikes in failures. Check new passwords against breached-password lists.
:::

</details>

<details>
<summary>Q5. Đoạn code đăng nhập MongoDB này có lỗ hổng gì? / What's the vulnerability in this MongoDB login code?</summary>

```ts
const user = await users.findOne({ email: req.body.email, password: req.body.password })
```

:::vi
Đây là NoSQL injection: nếu body là JSON, kẻ tấn công gửi `"password": {"$ne": null}` và query trở thành "mật khẩu khác null", đăng nhập được mà không cần mật khẩu. Ngoài ra code này cho thấy mật khẩu được lưu dạng plain text hoặc so sánh trực tiếp, cũng là lỗi nghiêm trọng. Sửa: validate `email` và `password` phải là string bằng schema, tìm user theo email, rồi so sánh mật khẩu bằng `bcrypt.compare` hoặc `argon2.verify` với hash đã lưu.
:::
:::en
It's NoSQL injection: with a JSON body, an attacker sends `"password": {"$ne": null}` and the query becomes "password is not null", logging in without a password. The code also implies passwords are stored in plain text or compared directly, a serious flaw on its own. Fix: validate that `email` and `password` are strings with a schema, look the user up by email, then compare with `bcrypt.compare` or `argon2.verify` against the stored hash.
:::

</details>

:::vi
## 10. Tóm tắt

- OWASP Top 10 là danh sách nhóm rủi ro để nâng nhận thức; nói rõ bản 2021 hay 2025 khi trích thứ hạng.
- Broken Access Control là lỗi phổ biến nhất: kiểm tra quyền ở server cho mọi request, đưa điều kiện sở hữu vào query.
- Injection được chặn tận gốc bằng parameterized query, whitelist cho identifier, tránh gọi shell.
- SSRF cần kiểm tra IP sau khi resolve, chống DNS rebinding và redirect, cô lập mạng.
- Mật khẩu dùng bcrypt/Argon2, secret nằm trong secret manager, mọi thứ chạy qua HTTPS.
- Bảo mật là nhiều lớp: least privilege, quét dependency, log sự kiện bảo mật nhưng không log dữ liệu nhạy cảm.
:::
:::en
## 10. Summary

- The OWASP Top 10 is an awareness list of risk categories; say whether you mean the 2021 or 2025 edition when quoting rankings.
- Broken Access Control is the most common: check permissions on the server for every request, and bake ownership into queries.
- Injection is stopped at the root with parameterized queries, allowlists for identifiers, and avoiding the shell.
- SSRF needs IP checks after resolution, protection against DNS rebinding and redirects, and network isolation.
- Passwords use bcrypt/Argon2, secrets live in a secret manager, everything runs over HTTPS.
- Security is layered: least privilege, dependency scanning, logging security events without logging sensitive data.
:::
