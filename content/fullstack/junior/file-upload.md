---
title_vi: Upload file và lưu trữ (S3)
title_en: File uploads and storage (S3)
summary_vi: "Upload ảnh đại diện nghe đơn giản nhưng chạm tới đủ thứ, từ multipart/form-data, giới hạn dung lượng, kiểm tra loại file đến object storage và presigned URL. Bài này mổ xẻ từng bước: body multipart trông thế nào và server parse nó theo luồng ra sao, presigned URL được ký và kiểm tra thế nào, luồng upload thẳng lên S3 với các bước validate và vòng đời bản ghi, cùng những lỗ hổng bảo mật cần tránh."
summary_en: "Uploading an avatar sounds simple but touches everything, from multipart/form-data, size limits and file-type checks to object storage and presigned URLs. This dissects each step: what a multipart body looks like and how servers parse it as a stream, how presigned URLs are signed and verified, the direct-to-S3 flow with its validation steps and record lifecycle, and the security holes to avoid."
tags: fullstack, file-upload, s3, presigned-url, security, interview
---

:::vi
## 1. Vấn đề: file khác JSON ở mọi khía cạnh

Gửi JSON vài KB thì dễ. File thì khác:

- **Lớn**: ảnh vài MB, video vài GB. Đọc toàn bộ vào RAM của server có thể làm server hết bộ nhớ; mười người upload video cùng lúc là đủ.
- **Nhị phân**: không nhét vào JSON được nếu không mã hóa base64 (làm dữ liệu to thêm khoảng một phần ba, và phải giữ cả chuỗi trong bộ nhớ để parse).
- **Nguy hiểm**: người dùng có thể gửi file thực thi đội lốt ảnh, file HTML/SVG chứa script, file "bom nén", hoặc tên file kiểu `../../etc/passwd`.
- **Lưu ở đâu**: ổ đĩa của server không phù hợp khi có nhiều instance (upload vào instance A, request sau rơi vào instance B không thấy file), container bị thay là mất file, và khó backup.

Vì vậy hệ thống thật thường lưu file trong **object storage** (Amazon S3, Google Cloud Storage, Cloudflare R2, MinIO tự host…), database chỉ lưu **metadata** (key, kích thước, loại, người sở hữu, trạng thái).
:::
:::en
## 1. The problem: files differ from JSON in every way

Sending a few KB of JSON is easy. Files are different:

- **Large**: images of several MB, videos of several GB. Reading the whole thing into server RAM can exhaust memory; ten users uploading videos at once is enough.
- **Binary**: can't go into JSON without base64 encoding (which inflates the data by about a third, and the whole string must be held in memory to parse).
- **Dangerous**: users may send executables disguised as images, HTML/SVG files containing scripts, "zip bombs", or file names like `../../etc/passwd`.
- **Where to keep them**: the server's disk doesn't work with multiple instances (upload to instance A, the next request hits instance B which doesn't have the file), files vanish when a container is replaced, and backups are awkward.

So real systems usually store files in **object storage** (Amazon S3, Google Cloud Storage, Cloudflare R2, self-hosted MinIO…) and keep only **metadata** in the database (key, size, type, owner, status).
:::

:::vi
## 2. `multipart/form-data` trông thế nào và được parse ra sao

**`multipart/form-data`** là định dạng body cho phép gửi nhiều phần trong một request, mỗi phần có header riêng. Đây là cách form HTML và `FormData` gửi file. Body thật trông như sau (rút gọn):
:::
:::en
## 2. What `multipart/form-data` looks like and how it's parsed

**`multipart/form-data`** is a body format for sending several parts in one request, each with its own headers. It's how HTML forms and `FormData` send files. A real body looks like this (abridged):
:::

```http
POST /api/me/avatar HTTP/1.1
Content-Type: multipart/form-data; boundary=----WebKitFormBoundary7MA4YWxk

------WebKitFormBoundary7MA4YWxk
Content-Disposition: form-data; name="caption"

Holiday photo
------WebKitFormBoundary7MA4YWxk
Content-Disposition: form-data; name="avatar"; filename="me.png"
Content-Type: image/png

<raw PNG bytes: 89 50 4E 47 0D 0A 1A 0A ...>
------WebKitFormBoundary7MA4YWxk--
```

:::vi
Các điểm quan trọng:

1. **`boundary`** là một chuỗi ngẫu nhiên do trình duyệt chọn, khai báo trong header `Content-Type`. Mỗi phần bắt đầu bằng `--` cộng boundary; boundary có thêm `--` ở cuối đánh dấu kết thúc body. Server **chỉ biết các phần bắt đầu ở đâu nhờ boundary trong header**. Đó là lý do bạn **không được tự đặt** `Content-Type: multipart/form-data` khi gửi `FormData`: header tự đặt thiếu `boundary`, và server không thể tách các phần.
2. Mỗi phần có `Content-Disposition` với `name` (tên trường) và với file thì có `filename`, cùng `Content-Type` của phần đó. **Cả `filename` lẫn `Content-Type` đều do client tự khai**: trình duyệt đoán loại từ đuôi file, còn kẻ tấn công thì viết gì cũng được.
3. Dữ liệu file là **byte thô**, không mã hóa, nên không bị phình như base64.

**Parse theo luồng (streaming).** Server không cần nhận hết body rồi mới xử lý. Thư viện như `busboy` (nền của `multer`) đọc request như một stream: nó quét từng chunk tìm boundary, phát sự kiện "bắt đầu field", "bắt đầu file", rồi đẩy byte của file ra một stream con. Ứng dụng quyết định đẩy stream đó đi đâu: vào bộ nhớ, ra đĩa tạm, hoặc thẳng lên S3. Nhờ vậy giới hạn kích thước được **ép trong lúc nhận**: khi số byte đã đếm vượt `fileSize`, parser dừng và báo lỗi, không cần chờ hết 5 GB mới biết. Trên mỗi tầng phía trước (reverse proxy như Nginx với `client_max_body_size`, load balancer) cũng nên có giới hạn, để request quá lớn bị từ chối trước khi chạm tới Node.

| Chiến lược lưu tạm | Bộ nhớ | Phù hợp |
|---|---|---|
| `memoryStorage` (buffer trong RAM) | Bằng kích thước file, mỗi request | File nhỏ có giới hạn chặt (avatar 2 MB) cần xử lý ngay |
| Đĩa tạm (`diskStorage`) | Nhỏ | File vừa, cần xử lý bằng công cụ đọc file; nhớ xóa file tạm |
| Stream thẳng lên S3 | Nhỏ (chỉ buffer từng phần) | File lớn đi qua server mà không lưu tạm |
:::
:::en
The key points:

1. **`boundary`** is a random string chosen by the browser and declared in the `Content-Type` header. Each part starts with `--` plus the boundary; the boundary with a trailing `--` marks the end of the body. The server **only knows where parts begin because of the boundary in the header**. That's why you **must not set** `Content-Type: multipart/form-data` yourself when sending `FormData`: the hand-written header lacks `boundary`, and the server can't split the parts.
2. Each part has a `Content-Disposition` with `name` (the field name) and, for files, a `filename`, plus that part's `Content-Type`. **Both `filename` and `Content-Type` are declared by the client**: browsers guess the type from the extension, and attackers can write anything.
3. File data is **raw bytes**, unencoded, so there's no base64 inflation.

**Streaming parsing.** The server needn't receive the whole body before processing it. Libraries like `busboy` (which underlies `multer`) read the request as a stream: they scan each chunk for the boundary, emit "field started" and "file started" events, and push the file's bytes into a child stream. The app decides where that stream goes: memory, a temp file, or straight to S3. This lets size limits be **enforced while receiving**: once the byte count passes `fileSize`, the parser stops and errors, without waiting for all 5 GB. Each layer in front (a reverse proxy like Nginx with `client_max_body_size`, the load balancer) should have a limit too, so oversized requests are rejected before reaching Node.

| Temporary storage strategy | Memory | Fits |
|---|---|---|
| `memoryStorage` (buffer in RAM) | The file size, per request | Small, tightly limited files needing immediate processing (2 MB avatar) |
| Temp disk (`diskStorage`) | Small | Medium files processed by file-based tools; remember to delete temp files |
| Stream straight to S3 | Small (buffers one part at a time) | Large files passing through the server without temp storage |
:::

```mermaid
flowchart LR
    C["Browser FormData"] -->|"chunks over TCP"| PX["Reverse proxy: body size limit"]
    PX --> BB["busboy parser scans for boundary"]
    BB -->|"field event"| F["Text fields"]
    BB -->|"file event"| FS["File byte stream"]
    FS --> LIM{"Byte count above fileSize?"}
    LIM -- "Yes" --> ERR["Abort, 413 Payload Too Large"]
    LIM -- "No" --> DEST["Memory buffer, temp disk, or stream to S3"]
    DEST --> VAL["Validate real content, then store"]
```

:::vi
## 3. Object storage và hai kiến trúc upload

**Object storage**: lưu "object" theo **bucket** + **key** (giống đường dẫn, ví dụ `avatars/u_42/3f9a.webp`). Không có thư mục thật (dấu `/` chỉ là một ký tự trong key), không sửa một phần object được (muốn đổi phải ghi đè cả object), nhưng gần như không giới hạn dung lượng, độ bền cao, rẻ, và phục vụ qua HTTP (có thể đặt CDN phía trước). Mỗi object có metadata đi kèm như `Content-Type`, `Content-Length`, và được trả về trong header khi tải.

**Hai kiến trúc upload:**

| | Qua server (proxy) | Thẳng lên S3 (presigned URL) |
|---|---|---|
| Luồng | Client → server → S3 | Client xin URL từ server → client PUT lên S3 → báo server |
| Băng thông/CPU server | Tốn: mọi byte đi qua server | Gần như không |
| Kiểm soát nội dung | Kiểm tra được trước khi lưu | Kiểm tra sau khi upload xong |
| Phù hợp | File nhỏ, cần xử lý ngay (resize avatar) | File lớn, nhiều upload, serverless (thường giới hạn kích thước request) |
| Độ phức tạp | Thấp | Cao hơn: hai bước, CORS cho bucket, dọn file mồ côi |
:::
:::en
## 3. Object storage and the two upload architectures

**Object storage**: stores "objects" by **bucket** + **key** (path-like, e.g. `avatars/u_42/3f9a.webp`). There are no real folders (the `/` is just a character in the key) and no partial edits (changing an object means overwriting it), but practically unlimited capacity, high durability, low cost, and served over HTTP (with a CDN in front if you like). Each object carries metadata like `Content-Type` and `Content-Length`, returned as headers on download.

**Two upload architectures:**

| | Through the server (proxy) | Direct to S3 (presigned URL) |
|---|---|---|
| Flow | Client → server → S3 | Client asks server for URL → client PUTs to S3 → tells server |
| Server bandwidth/CPU | High: every byte passes through | Almost none |
| Content control | Can inspect before storing | Inspect after the upload finishes |
| Fits | Small files needing immediate processing (avatar resize) | Large files, many uploads, serverless (which often caps request size) |
| Complexity | Low | Higher: two steps, bucket CORS, orphaned-file cleanup |
:::

:::vi
## 4. Cách 1: upload qua server với multer

Frontend gửi `FormData` và để trình duyệt tự đặt `Content-Type` kèm boundary. Server nhận file vào bộ nhớ (file nhỏ, có giới hạn), **decode và encode lại** ảnh để chứng minh đó thật sự là ảnh, rồi ghi lên S3 với key do server sinh.
:::
:::en
## 4. Option 1: upload through the server with multer

The frontend sends `FormData` and lets the browser set `Content-Type` with the boundary. The server receives the file into memory (small, limited), **decodes and re-encodes** the image to prove it really is one, then writes it to S3 under a server-generated key.
:::

```tsx
// client/src/features/profile/AvatarUpload.tsx
import { useState, type ChangeEvent } from 'react'

const MAX_BYTES = 2 * 1024 * 1024
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp']

export function AvatarUpload() {
  const [error, setError] = useState<string | null>(null)

  async function onChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    // client-side checks are for UX only; the server re-checks everything
    if (!ALLOWED.includes(file.type)) return setError('Only JPEG, PNG or WebP')
    if (file.size > MAX_BYTES) return setError('Max 2 MB')

    const form = new FormData()
    form.append('avatar', file) // field name must match upload.single('avatar')
    // no Content-Type header: the browser adds multipart/form-data with the boundary
    const res = await fetch('/api/me/avatar', { method: 'POST', body: form, credentials: 'include' })
    setError(res.ok ? null : (await res.json()).error)
  }

  return (
    <>
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onChange} />
      {error && <p role="alert">{error}</p>}
    </>
  )
}
```

```ts
// server/src/modules/profile/avatar.routes.ts
import { Router } from 'express'
import multer from 'multer'
import crypto from 'node:crypto'
import sharp from 'sharp'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { requireAuth } from '../../middleware/requireAuth'
import { db } from '../../db'

const s3 = new S3Client({}) // region/credentials from env or the instance role
const upload = multer({
  storage: multer.memoryStorage(), // fine for small files; use disk/streaming for large ones
  limits: { fileSize: 2 * 1024 * 1024, files: 1 }, // enforced while streaming
})

export const avatar = Router()

avatar.post('/me/avatar', requireAuth, upload.single('avatar'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file is required' })

    // Do NOT trust req.file.mimetype or the filename: both come from the client.
    // Decoding with an image library proves it's really an image and normalizes it.
    let output: Buffer
    try {
      output = await sharp(req.file.buffer)
        .rotate()                       // respect EXIF orientation
        .resize(512, 512, { fit: 'cover' })
        .webp({ quality: 80 })          // re-encoding also drops metadata such as GPS location
        .toBuffer()
    } catch {
      return res.status(400).json({ error: 'not a valid image' })
    }

    const key = `avatars/${req.user.id}/${crypto.randomUUID()}.webp` // server-generated key
    await s3.send(new PutObjectCommand({
      Bucket: process.env.S3_BUCKET, Key: key, Body: output, ContentType: 'image/webp',
    }))
    await db.user.update({ where: { id: req.user.id }, data: { avatarKey: key } })
    res.status(201).json({ key })
  } catch (e) { next(e) }
})
// multer throws a MulterError with code 'LIMIT_FILE_SIZE' when the limit is exceeded;
// map it to 413 Payload Too Large in the error handler.
```

:::vi
## 5. Presigned URL hoạt động thế nào

**Presigned URL** là một URL có **chữ ký** cho phép **một thao tác cụ thể** (ví dụ `PUT` vào đúng một key) trong **thời gian ngắn**. Client dùng nó để upload thẳng lên S3 mà không cần biết credential nào. Cơ chế ký (với S3 là Signature Version 4), từng bước:

1. Server có credential S3 (access key ID và secret access key, thường lấy từ role của instance chứ không ghi trong code).
2. Server dựng một **mô tả chuẩn hóa** (canonical request) của request được phép: method (`PUT`), bucket và key, thời điểm ký, thời hạn (`X-Amz-Expires`), và danh sách **signed headers** (ví dụ `host`, và `content-type` nếu bạn chỉ định).
3. Server tính **HMAC-SHA256** của mô tả đó bằng một khóa dẫn xuất từ secret key. Kết quả là chữ ký, gắn vào query string cùng access key ID và các tham số trên.
4. **Không có lời gọi mạng nào tới S3** ở bước này: ký thuần là phép tính cục bộ. Vì vậy tạo presigned URL rất nhanh và rẻ.
5. Khi client gửi request tới URL đó, S3 dựng lại mô tả chuẩn hóa **từ request thực tế** nhận được, tính lại HMAC bằng secret key mà nó biết, và so sánh. Khớp và chưa hết hạn thì cho phép; lệch bất kỳ thứ gì đã ký (method khác, key khác, `Content-Type` khác) thì trả `403` (thường kèm mã `SignatureDoesNotMatch`).

Hệ quả thực tế:
- Client **không thể sửa** key hay method mà không làm hỏng chữ ký, nên server hoàn toàn quyết định file được ghi vào đâu.
- Nếu server ký kèm `ContentType`, client **phải gửi đúng header đó**; đây là nguồn lỗi `403` hay gặp nhất.
- URL là một **bearer token**: ai có URL đều dùng được cho tới khi hết hạn. Giữ thời hạn ngắn (vài phút) và không log URL đầy đủ.
- Nếu credential dùng để ký là credential tạm thời (ví dụ của role), URL không thể sống lâu hơn credential đó, dù `expiresIn` lớn hơn.
- Presigned `PUT` **không giới hạn kích thước**: chữ ký không bao gồm độ dài body trừ khi bạn ký kèm. Muốn ép giới hạn lúc upload, dùng **presigned POST** với policy có điều kiện `content-length-range` (và có thể ràng buộc tiền tố key, loại nội dung).
:::
:::en
## 5. How presigned URLs work

A **presigned URL** is a **signed** URL permitting **one specific operation** (e.g. `PUT` to exactly one key) for a **short time**. The client uses it to upload straight to S3 without knowing any credentials. The signing mechanism (Signature Version 4 for S3), step by step:

1. The server holds S3 credentials (an access key ID and secret access key, usually from the instance's role rather than written in code).
2. The server builds a **canonical description** (canonical request) of the allowed request: method (`PUT`), bucket and key, the signing time, the lifetime (`X-Amz-Expires`), and the list of **signed headers** (e.g. `host`, plus `content-type` if you specify it).
3. The server computes an **HMAC-SHA256** of that description with a key derived from the secret key. The result is the signature, put in the query string along with the access key ID and the parameters above.
4. **No network call to S3** happens here: signing is a purely local computation. That's why creating presigned URLs is fast and cheap.
5. When the client sends a request to the URL, S3 rebuilds the canonical description **from the actual request** it received, recomputes the HMAC with the secret key it knows, and compares. If it matches and hasn't expired, it's allowed; any difference in what was signed (another method, another key, another `Content-Type`) gets a `403` (typically with the code `SignatureDoesNotMatch`).

Practical consequences:
- The client **can't change** the key or method without breaking the signature, so the server fully decides where the file goes.
- If the server signs a `ContentType`, the client **must send exactly that header**; this is the most common source of `403`s.
- The URL is a **bearer token**: anyone holding it can use it until it expires. Keep lifetimes short (minutes) and don't log full URLs.
- If the signing credentials are temporary (e.g. from a role), the URL can't outlive them, even with a larger `expiresIn`.
- A presigned `PUT` **doesn't limit size**: the signature doesn't cover the body length unless you sign it. To enforce limits during upload, use a **presigned POST** with a policy containing a `content-length-range` condition (and optionally constraints on the key prefix and content type).
:::

```mermaid
flowchart TD
    subgraph Server["Your server: local computation, no call to S3"]
        R["Allowed request: PUT, bucket, key, content-type, expires 300s"] --> CR["Canonical request string"]
        CR --> H["HMAC-SHA256 with key derived from secret"]
        H --> URL["URL with X-Amz-Signature, Credential, Expires"]
    end
    URL --> CL["Client sends PUT with file"]
    CL --> S3["S3 rebuilds canonical request from what it received"]
    S3 --> CMP{"Signature matches and not expired?"}
    CMP -- "Yes" --> OK["Object stored"]
    CMP -- "No: other key, method or content-type" --> DENY["403 SignatureDoesNotMatch or AccessDenied"]
```

:::vi
## 6. Cách 2: luồng upload thẳng lên S3 với validate

Luồng đầy đủ, mỗi bước có một lớp kiểm tra:

1. **Xin URL.** Client gọi `POST /api/uploads` với loại và kích thước dự kiến. Server: xác thực người dùng, kiểm tra quyền và hạn mức (ví dụ tổng dung lượng của người dùng), kiểm tra loại trong **allowlist** và kích thước trong giới hạn, **tự sinh key ngẫu nhiên** dưới một prefix tạm, lưu bản ghi `pending`, trả presigned URL sống vài phút.
2. **Upload.** Client `PUT` file thẳng lên S3 với đúng `Content-Type` đã ký, theo dõi tiến trình. Bucket phải cấu hình **CORS** cho phép origin của frontend gọi `PUT` với header `Content-Type`, vì đây là request cross-origin có preflight (xem [CORS](#/fullstack/fresher/cors)).
3. **Xác nhận.** Client gọi `POST /api/uploads/:id/complete`. Server không tin lời client: gọi `HeadObject` kiểm tra object **tồn tại** và **kích thước thật** trong giới hạn; đọc vài KB đầu của object (`GetObject` với header `Range`) để kiểm tra **magic bytes** khớp loại đã khai.
4. **Xử lý bất đồng bộ.** Đánh dấu `uploaded`, đẩy job quét virus, tạo thumbnail, chuyển object sang prefix chính thức (xem [Background jobs](#/backend/junior/background-jobs)). Thay vì chờ client gọi `complete`, có thể dùng **sự kiện của S3** (thông báo khi có object mới) để kích hoạt bước này; nhiều hệ thống dùng cả hai.
5. **Sẵn sàng hoặc từ chối.** Đạt mọi kiểm tra thì `ready` và gắn vào dữ liệu nghiệp vụ (tin nhắn, hồ sơ). Không đạt thì `rejected` và **xóa object**.
6. **Dọn dẹp.** Bản ghi `pending` quá hạn (người dùng bỏ đi) và object dưới prefix tạm được xóa bằng **lifecycle rule** của bucket hoặc job định kỳ.

Vì sao cần bước 3 và 5? Server không thấy file đi qua, nên mọi thứ client khai (loại, kích thước, "đã xong") đều chưa được chứng minh. Bước xác nhận biến lời khai thành sự thật đã kiểm tra, trước khi file được người khác nhìn thấy.
:::
:::en
## 6. Option 2: the direct-to-S3 flow with validation

The full flow, each step adding a check:

1. **Request a URL.** The client calls `POST /api/uploads` with the intended type and size. The server authenticates the user, checks permissions and quota (e.g. the user's total storage), checks the type against an **allowlist** and the size against the limit, **generates a random key** under a temporary prefix, stores a `pending` record and returns a presigned URL valid for a few minutes.
2. **Upload.** The client `PUT`s the file straight to S3 with exactly the signed `Content-Type`, tracking progress. The bucket needs a **CORS** configuration allowing the frontend origin to `PUT` with a `Content-Type` header, since this is a cross-origin request with a preflight (see [CORS](#/fullstack/fresher/cors)).
3. **Confirm.** The client calls `POST /api/uploads/:id/complete`. The server doesn't take its word: it calls `HeadObject` to check the object **exists** and its **real size** is within the limit, and reads the first few KB (`GetObject` with a `Range` header) to check the **magic bytes** match the declared type.
4. **Process asynchronously.** Mark it `uploaded` and queue a virus scan, thumbnail generation, and a move to the permanent prefix (see [Background jobs](#/backend/junior/background-jobs)). Instead of waiting for the client's `complete` call, **S3 event notifications** (fired when a new object appears) can trigger this; many systems use both.
5. **Ready or rejected.** If every check passes, mark it `ready` and attach it to business data (a message, a profile). Otherwise mark it `rejected` and **delete the object**.
6. **Clean up.** Stale `pending` records (users who left) and objects under the temporary prefix are deleted by a bucket **lifecycle rule** or a scheduled job.

Why steps 3 and 5? The server never sees the file, so everything the client declares (type, size, "done") is unproven. Confirmation turns claims into verified facts before anyone else can see the file.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant API as App server
    participant DB as Database
    participant S3 as S3 bucket
    participant W as Worker
    C->>API: POST /uploads, type and size
    API->>API: auth, quota, allowlist, size limit
    API->>DB: insert pending record with server key
    API-->>C: presigned PUT URL, 5 min
    C->>S3: PUT file with signed Content-Type
    S3-->>C: 200
    C->>API: POST /uploads/id/complete
    API->>S3: HeadObject and ranged GET of first bytes
    API->>API: check real size and magic bytes
    API->>DB: status uploaded
    API->>W: enqueue scan and thumbnail
    W->>DB: status ready, or rejected and delete object
```

```ts
// server/src/modules/uploads/uploads.routes.ts
import { Router } from 'express'
import crypto from 'node:crypto'
import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { fileTypeFromBuffer } from 'file-type'
import { requireAuth } from '../../middleware/requireAuth'
import { db } from '../../db'
import { queue } from '../../jobs'

const s3 = new S3Client({})
const BUCKET = process.env.S3_BUCKET!
const MAX_BYTES = 50 * 1024 * 1024
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' }

export const uploads = Router()

uploads.post('/uploads', requireAuth, async (req, res) => {
  const { contentType, size } = req.body ?? {}
  if (!EXT[contentType]) return res.status(400).json({ error: 'unsupported file type' })
  if (!Number.isInteger(size) || size <= 0 || size > MAX_BYTES) return res.status(400).json({ error: 'invalid size' })

  // never use the user's filename as the key: avoids collisions, path tricks, overwriting others' files
  const key = `tmp/${req.user.id}/${crypto.randomUUID()}.${EXT[contentType]}`
  const record = await db.upload.create({ data: { key, ownerId: req.user.id, contentType, size, status: 'pending' } })

  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }), // client must send this exact type
    { expiresIn: 300 }, // seconds
  )
  res.status(201).json({ id: record.id, url })
})

uploads.post('/uploads/:id/complete', requireAuth, async (req, res) => {
  const record = await db.upload.findUnique({ where: { id: req.params.id } })
  if (!record || record.ownerId !== req.user.id || record.status !== 'pending') return res.status(404).json({ error: 'not found' })

  const reject = async (error: string) => {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: record.key })).catch(() => {})
    await db.upload.update({ where: { id: record.id }, data: { status: 'rejected' } })
    return res.status(400).json({ error })
  }

  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: record.key }))
    if ((head.ContentLength ?? 0) > MAX_BYTES) return reject('file too large') // presigned PUT doesn't cap size

    // Read only the first bytes to check the real format
    const first = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: record.key, Range: 'bytes=0-4099' }))
    const bytes = await first.Body!.transformToByteArray()
    const detected = await fileTypeFromBuffer(bytes)
    if (detected?.mime !== record.contentType) return reject('file content does not match its type')
  } catch {
    return res.status(400).json({ error: 'upload not found in storage' })
  }

  await db.upload.update({ where: { id: record.id }, data: { status: 'uploaded' } })
  await queue.add('process-upload', { uploadId: record.id }) // scan, thumbnail, move to permanent prefix
  res.json({ id: record.id, status: 'uploaded' })
})
```

```ts
// client/src/lib/upload.ts
export async function uploadFile(file: File, onProgress?: (pct: number) => void) {
  const init = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ contentType: file.type, size: file.size }),
  })
  if (!init.ok) throw new Error((await init.json()).error)
  const { id, url } = await init.json()

  // XMLHttpRequest because fetch has no simple upload-progress event
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('Content-Type', file.type) // must match what was signed
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`S3 ${xhr.status}`)))
    xhr.onerror = () => reject(new Error('network error'))
    xhr.send(file)
  })

  const done = await fetch(`/api/uploads/${id}/complete`, { method: 'POST', credentials: 'include' })
  if (!done.ok) throw new Error('could not finalize upload')
  return id
}
```

:::vi
### Vòng đời bản ghi upload

Mỗi bản ghi upload là một máy trạng thái nhỏ. Viết rõ các trạng thái giúp mọi chỗ khác trong hệ thống biết khi nào được phép dùng file: **chỉ `ready` mới được hiển thị** cho người khác hoặc gắn vào dữ liệu nghiệp vụ. Mỗi chuyển trạng thái nên là một cập nhật có điều kiện (ví dụ chỉ chuyển từ `pending` sang `uploaded`), để hai lời gọi `complete` đồng thời không xử lý một file hai lần.
:::
:::en
### The upload record lifecycle

Each upload record is a small state machine. Making the states explicit tells the rest of the system when a file may be used: **only `ready` may be shown** to others or attached to business data. Each transition should be a conditional update (e.g. only from `pending` to `uploaded`), so two concurrent `complete` calls don't process the same file twice.
:::

```mermaid
stateDiagram-v2
    [*] --> Pending: "presigned URL issued"
    Pending --> Uploaded: "complete called, size and magic bytes OK"
    Pending --> Rejected: "size or type mismatch, object deleted"
    Pending --> Expired: "no complete in time, lifecycle rule deletes"
    Uploaded --> Ready: "virus scan clean, thumbnail done"
    Uploaded --> Rejected: "scan failed, object deleted"
    Ready --> [*]
    Rejected --> [*]
    Expired --> [*]
```

:::vi
## 7. Bảo mật: không tin bất cứ thứ gì client gửi

- **Không tin MIME type từ client.** `file.type` ở trình duyệt và `Content-Type` của từng part chỉ dựa trên đuôi file hoặc do client tự đặt. Hãy kiểm tra nội dung thật: đọc **magic bytes** (vài byte đầu đặc trưng cho từng định dạng, ví dụ PNG bắt đầu bằng `89 50 4E 47`) bằng thư viện như `file-type`, hoặc tốt hơn với ảnh là **decode và encode lại** bằng thư viện xử lý ảnh. Magic bytes chỉ chứng minh phần đầu file; một file có thể hợp lệ ở đầu nhưng chứa dữ liệu lạ phía sau, nên encode lại an toàn hơn với ảnh.
- **Không dùng tên file của người dùng làm key/đường dẫn.** Sinh key ngẫu nhiên phía server. Tên gốc chỉ lưu vào database để hiển thị, sau khi đã làm sạch (bỏ ký tự điều khiển, giới hạn độ dài).
- **Giới hạn kích thước ở mọi tầng**: reverse proxy, body parser, multer, presigned POST, và kiểm tra lại sau upload. Với file nén hoặc ảnh, cũng giới hạn **kích thước sau giải nén** hoặc số pixel, vì một file nhỏ có thể giải nén thành rất lớn.
- **Allowlist loại file**, không dùng denylist. Cẩn thận với **SVG** và **HTML**: chúng có thể chứa JavaScript. Nếu phục vụ chúng từ domain chính của bạn, đó là XSS (xem [Bảo mật frontend](#/frontend/middle/frontend-security)).
- **Phục vụ file người dùng từ domain riêng** (ví dụ `usercontent.example.com` hoặc CDN), để script trong file độc hại không chạy cùng origin với ứng dụng và không đọc được cookie của nó. Đặt `Content-Type` đúng, và với file tải về thì dùng `Content-Disposition: attachment` cùng `X-Content-Type-Options: nosniff` để trình duyệt không tự "đoán" loại.
- **Bucket để private mặc định.** File riêng tư thì cấp **presigned GET URL** ngắn hạn sau khi kiểm tra quyền, thay vì để bucket public.
- **Không đưa credential lưu trữ xuống frontend.** Presigned URL tồn tại chính là để client không bao giờ cần access key (xem [Quản lý secret](#/devops/middle/secrets)).
- **Quét virus** với file được chia sẻ cho người khác (tài liệu, tệp đính kèm).
- **Xóa metadata** (EXIF có thể chứa vị trí GPS) khi phục vụ ảnh công khai.
:::
:::en
## 7. Security: trust nothing the client sends

- **Don't trust the client's MIME type.** The browser's `file.type` and each part's `Content-Type` are based on the file extension or set by the client. Check the actual content: read the **magic bytes** (the format-specific first bytes, e.g. PNG starts with `89 50 4E 47`) with a library like `file-type`, or better for images, **decode and re-encode** with an image library. Magic bytes only prove the start of the file; a file can look valid at the top and carry odd data further in, so re-encoding is safer for images.
- **Never use the user's filename as the key/path.** Generate random keys server-side. Store the original name in the database for display only, after sanitizing it (strip control characters, limit length).
- **Limit size at every layer**: reverse proxy, body parser, multer, presigned POST, and re-check after upload. For archives or images, also limit the **decompressed size** or pixel count, since a small file can expand enormously.
- **Allowlist file types**; don't denylist. Be careful with **SVG** and **HTML**: they can contain JavaScript. Serving them from your main domain is XSS (see [Frontend security](#/frontend/middle/frontend-security)).
- **Serve user files from a separate domain** (e.g. `usercontent.example.com` or a CDN), so scripts in a malicious file don't run on the app's origin or read its cookies. Set the correct `Content-Type`, and for downloads use `Content-Disposition: attachment` plus `X-Content-Type-Options: nosniff` so the browser doesn't "guess" the type.
- **Keep buckets private by default.** For private files, issue short-lived **presigned GET URLs** after checking permissions, instead of making the bucket public.
- **Never ship storage credentials to the frontend.** Presigned URLs exist precisely so the client never needs an access key (see [Secrets management](#/devops/middle/secrets)).
- **Scan for malware** when files are shared with other users (documents, attachments).
- **Strip metadata** (EXIF may contain GPS location) when serving images publicly.
:::

:::vi
## 8. Thực tế

- **File mồ côi**: người dùng xin presigned URL rồi bỏ đi, hoặc upload xong nhưng không lưu form. Upload vào prefix tạm (`tmp/`) và dùng **lifecycle rule** của bucket để tự xóa object ở đó sau một thời gian; khi file thành `ready` thì chuyển sang prefix chính thức. Kèm job định kỳ dọn bản ghi `pending` quá hạn.
- **File lớn**: dùng **multipart upload** của S3: (1) server khởi tạo upload và nhận `UploadId`, (2) cấp presigned URL cho từng phần, (3) client upload các phần song song, phần nào lỗi thì chỉ upload lại phần đó, mỗi phần trả về một `ETag`, (4) server gọi "complete" với danh sách phần và `ETag` để S3 ghép thành một object. Theo tài liệu của S3, một lần `PUT` đơn lẻ giới hạn ở 5 GB, nên file lớn hơn bắt buộc phải dùng multipart; các phần (trừ phần cuối) phải có kích thước tối thiểu. Multipart dang dở cũng tốn dung lượng, nên đặt lifecycle rule hủy multipart upload chưa hoàn tất.
- **Xử lý nặng (resize video, tạo thumbnail)** nên chạy bất đồng bộ ở background job, không giữ request chờ.
- **Hiển thị**: lưu `key` trong DB, không lưu URL đầy đủ; tạo URL khi trả response (URL CDN cho file công khai, presigned GET cho file riêng tư). Như vậy đổi CDN hay domain không phải sửa dữ liệu.
- **UX**: preview ảnh bằng `URL.createObjectURL(file)` trước khi upload (nhớ `URL.revokeObjectURL` khi xong để giải phóng bộ nhớ), thanh tiến trình, cho phép hủy (`xhr.abort()`), thông báo lỗi rõ ràng về loại và dung lượng.
- **Môi trường dev**: dùng MinIO hoặc LocalStack chạy trong Docker để giả lập S3.
:::
:::en
## 8. In practice

- **Orphaned files**: users request a presigned URL and leave, or upload but never save the form. Upload under a temporary prefix (`tmp/`) and use a bucket **lifecycle rule** to delete objects there after a while; once a file is `ready`, move it to the permanent prefix. Add a scheduled job to clean up stale `pending` records.
- **Large files**: use S3 **multipart upload**: (1) the server starts an upload and gets an `UploadId`, (2) issues a presigned URL per part, (3) the client uploads parts in parallel, retrying only failed parts, each returning an `ETag`, (4) the server calls "complete" with the list of parts and `ETag`s so S3 assembles one object. Per S3's documentation a single `PUT` is limited to 5 GB, so larger files must use multipart; parts (except the last) have a minimum size. Unfinished multipart uploads also consume storage, so add a lifecycle rule that aborts incomplete multipart uploads.
- **Heavy processing (video transcoding, thumbnails)** should run asynchronously in a background job rather than holding the request open.
- **Display**: store the `key` in the DB, not the full URL; build the URL when responding (a CDN URL for public files, a presigned GET for private ones). Then switching CDN or domain doesn't require a data migration.
- **UX**: preview images with `URL.createObjectURL(file)` before uploading (call `URL.revokeObjectURL` afterwards to free memory), show a progress bar, allow cancelling (`xhr.abort()`), and give clear errors about type and size.
- **Development**: use MinIO or LocalStack in Docker to emulate S3.
:::

:::vi
## 9. Lỗi hay gặp

- Tự đặt `Content-Type: multipart/form-data` khi gửi `FormData`, làm mất `boundary`.
- Gửi file dưới dạng base64 trong JSON: tốn thêm dung lượng và RAM.
- Chỉ kiểm tra đuôi file hoặc `mimetype`, cho phép upload `shell.php.jpg` hay HTML đội lốt ảnh.
- Lưu file vào ổ đĩa local của server rồi scale lên nhiều instance, hoặc deploy lại container là mất file.
- Để bucket public để "cho dễ", lộ toàn bộ tài liệu riêng tư.
- Đưa AWS access key vào code frontend để upload trực tiếp (thay vì presigned URL).
- Ký presigned URL với `ContentType` nhưng client gửi header khác (hoặc không gửi), nhận `403` và tưởng là lỗi quyền.
- Quên cấu hình CORS cho bucket, nên `PUT` từ trình duyệt bị chặn dù URL đúng.
- Presigned URL sống quá lâu, hoặc tin client khi nó báo "upload xong" mà không kiểm tra object.
- Đọc file lớn vào bộ nhớ với `memoryStorage` và không có giới hạn kích thước.
- Hiển thị file ngay khi client báo xong, trước khi quét và xác thực xong.
:::
:::en
## 9. Common mistakes

- Setting `Content-Type: multipart/form-data` manually when sending `FormData`, losing the `boundary`.
- Sending files as base64 in JSON: extra size and memory.
- Checking only the extension or `mimetype`, allowing `shell.php.jpg` or HTML disguised as an image.
- Storing files on the server's local disk, then scaling to multiple instances, or losing files when a container is redeployed.
- Making the bucket public "for convenience", exposing every private document.
- Putting AWS access keys in frontend code to upload directly (instead of presigned URLs).
- Signing a presigned URL with a `ContentType` while the client sends a different header (or none), getting a `403` and assuming it's a permissions problem.
- Forgetting bucket CORS, so browser `PUT`s are blocked even though the URL is right.
- Presigned URLs that live too long, or trusting the client's "upload done" without checking the object.
- Reading large files into memory with `memoryStorage` and no size limit.
- Showing a file as soon as the client reports completion, before scanning and verification finish.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Presigned URL là gì, hoạt động thế nào và vì sao dùng nó? / What is a presigned URL, how does it work and why use it?</summary>

:::vi
Đó là URL đến object storage có chữ ký, cho phép đúng một thao tác trên đúng một key trong thời gian ngắn. Server tạo chữ ký cục bộ bằng HMAC trên mô tả chuẩn hóa của request (method, key, thời hạn, các header được ký) với secret key của nó, không cần gọi S3. Khi client dùng URL, S3 dựng lại mô tả từ request thực tế, tính lại chữ ký và so sánh; lệch key, method hay content-type là bị từ chối. Nhờ vậy client upload hoặc tải thẳng với S3 mà không đi qua server, tiết kiệm băng thông và CPU, và không bao giờ thấy credential. Server vẫn kiểm soát vì nó quyết định ai được cấp URL, key nào, loại gì, sống bao lâu. Lưu ý URL là bearer token và presigned PUT không giới hạn kích thước, nên phải kiểm tra sau upload hoặc dùng presigned POST.
:::
:::en
It's a signed URL to object storage permitting exactly one operation on exactly one key for a short time. The server creates the signature locally, with an HMAC over a canonical description of the request (method, key, lifetime, signed headers) using its secret key, without calling S3. When the client uses the URL, S3 rebuilds the description from the actual request, recomputes the signature and compares; a different key, method or content type is rejected. So clients upload or download directly with S3, bypassing the server, saving bandwidth and CPU, and never seeing credentials. The server stays in control because it decides who gets a URL, for which key, which type and for how long. Note the URL is a bearer token and a presigned PUT doesn't limit size, so check after upload or use a presigned POST.
:::

</details>

<details>
<summary>Q2. Làm sao kiểm tra file người dùng upload có đúng là ảnh? / How do you verify an uploaded file is really an image?</summary>

:::vi
Không tin đuôi file hay MIME type do client gửi, vì đều giả được: trong body multipart, `filename` và `Content-Type` của từng phần đều do client tự khai. Tôi kiểm tra nội dung thật: đọc magic bytes ở đầu file bằng thư viện như `file-type` và so với allowlist. Với ảnh, cách chắc nhất là decode và encode lại bằng thư viện như `sharp`: file không phải ảnh sẽ lỗi khi decode, và bản encode lại loại bỏ dữ liệu thừa phía sau và metadata như GPS. Đồng thời giới hạn kích thước file và số pixel, sinh tên file ngẫu nhiên, và không cho phép SVG nếu không làm sạch.
:::
:::en
I don't trust the extension or client-provided MIME type; both can be faked, since in a multipart body each part's `filename` and `Content-Type` are declared by the client. I check the real content: read the magic bytes at the start of the file with a library like `file-type` and compare against an allowlist. For images, the surest way is to decode and re-encode with a library like `sharp`: a non-image fails to decode, and re-encoding strips trailing data and metadata like GPS. Alongside that, I limit file size and pixel count, generate random filenames and don't allow SVG unless it's sanitized.
:::

</details>

<details>
<summary>Q3. Upload qua server hay upload thẳng lên S3, chọn khi nào? / Upload through the server or directly to S3, when do you choose which?</summary>

:::vi
Qua server khi file nhỏ và cần xử lý ngay, ví dụ avatar cần resize và kiểm tra trước khi lưu; đơn giản, kiểm soát hoàn toàn, và parser theo luồng ép được giới hạn kích thước trong lúc nhận. Thẳng lên S3 khi file lớn hoặc lượt upload nhiều, hoặc chạy serverless có giới hạn kích thước request; server chỉ cấp presigned URL và xác nhận sau. Đổi lại phải xử lý thêm bước xác nhận, CORS của bucket, kiểm tra kích thước và magic bytes sau upload, vòng đời bản ghi và dọn file mồ côi.
:::
:::en
Through the server when files are small and need immediate processing, like an avatar that must be resized and checked before storing; it's simple, fully controlled, and a streaming parser enforces size limits while receiving. Directly to S3 when files are large or uploads are frequent, or on serverless platforms with request size limits; the server just issues presigned URLs and confirms afterwards. The cost is an extra confirmation step, bucket CORS, post-upload size and magic-byte checks, a record lifecycle and orphaned-file cleanup.
:::

</details>

<details>
<summary>Q4. Thiết kế tính năng đính kèm tài liệu riêng tư cho từng người dùng. / Design private document attachments per user.</summary>

:::vi
Bucket để private. Khi upload, server kiểm tra quyền và hạn mức, sinh key ngẫu nhiên dưới prefix tạm, cấp presigned PUT ngắn hạn có ký content-type, lưu bản ghi `pending` với owner, kích thước, loại. Sau khi client báo xong, server kiểm tra object thật bằng HeadObject và đọc vài KB đầu để so magic bytes, rồi đánh dấu `uploaded` và đẩy job quét virus; chỉ khi sạch mới chuyển sang `ready` và prefix chính thức, không đạt thì xóa object. Khi tải về, client gọi API; server kiểm tra người này có quyền với tài liệu không, rồi trả presigned GET sống vài phút, kèm `Content-Disposition: attachment`, phục vụ từ domain riêng. Lifecycle rule dọn object trong prefix tạm và multipart upload dang dở.
:::
:::en
Keep the bucket private. On upload, the server checks permissions and quota, generates a random key under a temporary prefix, issues a short-lived presigned PUT with a signed content type, and stores a `pending` record with owner, size and type. After the client reports completion, the server checks the actual object with HeadObject and reads the first few KB to compare magic bytes, then marks it `uploaded` and queues a virus scan; only when clean does it become `ready` under the permanent prefix, otherwise the object is deleted. For downloads, the client calls the API; the server checks the user may access the document and returns a presigned GET valid for a few minutes, with `Content-Disposition: attachment`, served from a separate domain. Lifecycle rules clean up the temporary prefix and unfinished multipart uploads.
:::

</details>

<details>
<summary>Q5. Vì sao gửi FormData mà server báo không đọc được file? / Why does the server fail to read the file when you send FormData?</summary>

:::vi
Lỗi hay gặp nhất là tự đặt header `Content-Type: multipart/form-data`. Body multipart chia các phần bằng một chuỗi boundary, và server chỉ biết chuỗi đó qua tham số `boundary` trong header `Content-Type`. Trình duyệt chỉ tự sinh tham số này khi bạn để trống header. Các nguyên nhân khác: tên trường trong `form.append` không khớp với `upload.single('...')` ở server, server không có middleware parse multipart, hoặc file vượt giới hạn kích thước ở proxy hay ở multer.
:::
:::en
The most common cause is setting `Content-Type: multipart/form-data` manually. A multipart body separates parts with a boundary string, and the server only knows that string from the `boundary` parameter in the `Content-Type` header. The browser only generates it when you leave the header unset. Other causes: the field name in `form.append` doesn't match `upload.single('...')` on the server, no multipart parsing middleware, or the file exceeds a size limit at the proxy or in multer.
:::

</details>

<details>
<summary>Q6. Upload lên presigned URL bị 403. Bạn kiểm tra gì? / An upload to a presigned URL returns 403. What do you check?</summary>

:::vi
Vì S3 tính lại chữ ký từ request thực tế, tôi kiểm tra mọi thứ đã được ký có khớp không. Thường gặp nhất là `Content-Type` client gửi khác với giá trị đã ký, hoặc không gửi. Tiếp theo là URL đã hết hạn, kể cả khi credential tạm thời dùng để ký hết hạn trước `expiresIn`; method khác (ký PUT nhưng gửi POST); URL bị sửa hoặc encode lại; đồng hồ server ký bị lệch nhiều. Ngoài chữ ký, role của server phải có quyền ghi vào bucket và key đó, vì URL chỉ mang quyền của credential đã ký nó. Nếu trình duyệt báo lỗi CORS thay vì 403 thì kiểm tra cấu hình CORS của bucket.
:::
:::en
Since S3 recomputes the signature from the actual request, I check that everything signed matches. Most often the client's `Content-Type` differs from the signed value, or isn't sent. Next: the URL has expired, including when the temporary credentials used to sign expire before `expiresIn`; a different method (signed PUT, sent POST); the URL was modified or re-encoded; or the signing server's clock is badly skewed. Beyond the signature, the server's role must be allowed to write to that bucket and key, because the URL only carries the permissions of the credentials that signed it. If the browser reports a CORS error instead of a 403, I check the bucket's CORS configuration.
:::

</details>

:::vi
## 11. Tóm tắt

- File gửi bằng `multipart/form-data`: các phần ngăn bằng boundary khai trong header, nên phải để trình duyệt tự đặt `Content-Type`. `filename` và loại của từng phần đều do client khai.
- Server parse multipart theo luồng và ép giới hạn kích thước trong lúc nhận; giới hạn cả ở proxy.
- Lưu file ở object storage, database chỉ lưu metadata, key và trạng thái.
- Presigned URL được ký cục bộ bằng HMAC; S3 tính lại từ request thực tế, nên key, method, content-type không sửa được. Presigned PUT không giới hạn kích thước.
- Luồng upload thẳng: xin URL (kiểm quyền, allowlist, key ngẫu nhiên) → PUT lên S3 → xác nhận (kích thước thật, magic bytes) → xử lý bất đồng bộ → `ready` hoặc xóa. Chỉ `ready` mới được hiển thị.
- Không tin MIME type, tên file hay kích thước do client khai; allowlist loại file; cẩn thận SVG/HTML; phục vụ file người dùng từ domain riêng; bucket private.
- Dọn file mồ côi và multipart dang dở bằng lifecycle rule; file lớn dùng multipart upload.
:::
:::en
## 11. Summary

- Files are sent as `multipart/form-data`: parts are separated by a boundary declared in the header, so let the browser set `Content-Type`. Each part's `filename` and type are declared by the client.
- Servers parse multipart as a stream and enforce size limits while receiving; limit at the proxy too.
- Store files in object storage; the database keeps only metadata, the key and the status.
- Presigned URLs are signed locally with an HMAC; S3 recomputes it from the actual request, so key, method and content type can't be changed. A presigned PUT doesn't limit size.
- The direct flow: request a URL (permissions, allowlist, random key) → PUT to S3 → confirm (real size, magic bytes) → process asynchronously → `ready` or delete. Only `ready` files may be shown.
- Don't trust client-declared MIME type, filename or size; allowlist file types; beware of SVG/HTML; serve user files from a separate domain; keep buckets private.
- Clean up orphaned files and unfinished multipart uploads with lifecycle rules; use multipart upload for large files.
:::
