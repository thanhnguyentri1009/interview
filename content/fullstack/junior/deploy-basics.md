---
title_vi: Deploy ứng dụng lần đầu
title_en: Deploying an app for the first time
summary_vi: Code chạy ngon trên máy mình nhưng đưa lên Internet thì cần gì? Bài này đi qua các bước deploy một ứng dụng React + Node.js + PostgreSQL, từ build, chọn nơi chạy, tên miền và HTTPS, migration database đến kiểm tra sau deploy và rollback.
summary_en: The code runs fine on your machine, but what does it take to put it on the internet? This article walks through deploying a React + Node.js + PostgreSQL app, from building and choosing where to run it, to domains and HTTPS, database migrations, post-deploy checks and rollback.
tags: fullstack, deploy, hosting, docker, https, interview
---

:::vi
## 1. Vấn đề: "chạy được trên máy em"

Trên máy dev, bạn chạy `npm run dev` cho frontend, `npm run dev` cho backend, database Postgres trong Docker, mọi thứ ở `localhost`. Khi deploy, nhiều thứ thay đổi:

- Frontend phải được **build** thành file tĩnh, không chạy dev server.
- Backend chạy liên tục, tự khởi động lại khi crash, đọc cấu hình từ biến môi trường của môi trường production.
- Database là một dịch vụ riêng, có backup, schema được cập nhật bằng **migration**.
- Người dùng truy cập bằng **tên miền** qua **HTTPS**, không phải `localhost:3000`.
- Khi có lỗi, bạn cần **log** để biết chuyện gì xảy ra, và cách **quay lại** phiên bản cũ.

Người phỏng vấn Junior thường hỏi "bạn đã deploy project nào chưa, deploy thế nào?". Bài này cho bạn bức tranh đầy đủ để trả lời tự tin.
:::
:::en
## 1. The problem: "works on my machine"

On your dev machine you run `npm run dev` for the frontend, `npm run dev` for the backend, Postgres in Docker, everything on `localhost`. When you deploy, a lot changes:

- The frontend must be **built** into static files; no dev server.
- The backend runs continuously, restarts when it crashes, and reads config from the production environment's variables.
- The database is a separate service with backups, and its schema is updated via **migrations**.
- Users reach the app through a **domain name** over **HTTPS**, not `localhost:3000`.
- When things break, you need **logs** to see what happened and a way to **roll back** to the previous version.

Junior interviewers often ask "have you deployed a project, and how?". This article gives you the full picture to answer confidently.
:::

:::vi
## 2. Các mảnh ghép của một bản deploy

| Thành phần | Ở dev | Ở production |
|---|---|---|
| Frontend | Vite dev server, hot reload | File tĩnh (HTML/JS/CSS) trên static hosting hoặc CDN |
| Backend | `tsx watch`, nodemon | `node dist/index.js` do platform/process manager quản lý |
| Database | Postgres trong Docker | Managed database (có backup, cập nhật bảo mật) |
| Cấu hình | File `.env` | Biến môi trường trên platform, secret manager |
| Địa chỉ | `localhost:5173`, `localhost:3000` | `app.example.com`, `api.example.com` hoặc chung domain |
| Bảo mật kết nối | HTTP | HTTPS (TLS certificate) |

**Các lựa chọn nơi chạy, từ dễ đến khó:**

1. **PaaS / nền tảng managed**: đẩy code hoặc Docker image lên, nền tảng lo build, chạy, HTTPS, scale cơ bản. Ví dụ các nền tảng như Vercel, Netlify (mạnh về frontend), Render, Railway, Fly.io, Heroku (backend). Nhanh nhất cho lần đầu.
2. **Container trên cloud**: chạy Docker image trên dịch vụ container của AWS, GCP, Azure. Linh hoạt hơn, cần hiểu thêm về mạng và quyền.
3. **VPS tự quản**: thuê một máy chủ Linux, tự cài Node, Nginx, certificate, firewall, cập nhật bảo mật. Học được nhiều nhất, nhưng mọi thứ là việc của bạn.

Với project đầu tiên, PaaS cho frontend + PaaS cho backend + managed Postgres là đủ và hợp lý. Tên dịch vụ, gói miễn phí và giá thay đổi thường xuyên, nên hãy kiểm tra tài liệu hiện tại của từng nền tảng.
:::
:::en
## 2. The pieces of a deployment

| Component | In dev | In production |
|---|---|---|
| Frontend | Vite dev server, hot reload | Static files (HTML/JS/CSS) on static hosting or a CDN |
| Backend | `tsx watch`, nodemon | `node dist/index.js` managed by the platform/process manager |
| Database | Postgres in Docker | Managed database (backups, security patches) |
| Config | `.env` file | Platform env variables, secret manager |
| Address | `localhost:5173`, `localhost:3000` | `app.example.com`, `api.example.com`, or one shared domain |
| Transport security | HTTP | HTTPS (TLS certificate) |

**Where to run it, from easy to hard:**

1. **PaaS / managed platforms**: push code or a Docker image; the platform handles build, run, HTTPS and basic scaling. Examples include Vercel and Netlify (frontend-focused), and Render, Railway, Fly.io, Heroku (backend). Fastest for a first deploy.
2. **Containers on a cloud**: run a Docker image on AWS, GCP or Azure container services. More flexible; requires understanding networking and permissions.
3. **A self-managed VPS**: rent a Linux server and install Node, Nginx, certificates, a firewall and security updates yourself. You learn the most, but everything is your job.

For a first project, PaaS for the frontend + PaaS for the backend + managed Postgres is enough and sensible. Service names, free tiers and pricing change often, so check each platform's current docs.
:::

:::vi
## 3. Đường đi của một request trong production

Trước khi bàn từng bước deploy, hãy xem người dùng gõ `https://example.com/products/42` thì chuyện gì xảy ra với hạ tầng bạn sắp dựng. Hiểu đường đi này giúp bạn biết lỗi nằm ở đâu khi "trang không vào được".

1. **Phân giải DNS.** Trình duyệt cần địa chỉ IP của `example.com`. Nó xem cache của chính nó, rồi cache của hệ điều hành. Nếu không có, nó hỏi **recursive resolver** (thường của nhà mạng hoặc dịch vụ như 1.1.1.1, 8.8.8.8). Resolver chưa có trong cache thì hỏi lần lượt root server, server của `.com`, rồi **authoritative name server** của tên miền (nơi bạn khai báo bản ghi DNS, ví dụ ở nhà cung cấp tên miền). Câu trả lời kèm **TTL**: số giây mà mọi tầng được phép cache. Đó là lý do đổi bản ghi DNS không có hiệu lực ngay: những ai đã cache bản cũ sẽ dùng nó tới khi hết TTL. Mẹo thực tế: hạ TTL xuống vài phút một thời gian trước khi chuyển hạ tầng.
2. **Kết nối TCP** tới IP đó, cổng 443.
3. **TLS handshake.** Trình duyệt gửi tên miền muốn vào trong phần mở rộng **SNI**, để một server phục vụ nhiều tên miền biết phải trả certificate nào. Server gửi certificate. Trình duyệt kiểm tra ba điều: certificate có được ký bởi một chuỗi dẫn về **CA gốc** mà trình duyệt tin không; tên miền trong certificate có khớp `example.com` không; certificate còn hạn không. Sai một điều là trình duyệt hiện trang cảnh báo đỏ. Sau đó hai bên thỏa thuận khóa phiên và mọi dữ liệu từ đây được mã hóa.
4. **Reverse proxy hoặc load balancer nhận request.** Đây là Nginx trên VPS, hoặc lớp router của PaaS. Nó thường là nơi **kết thúc TLS** (TLS termination): giải mã request, rồi chuyển tiếp tới app bằng HTTP thường trong mạng nội bộ. Nó quyết định đích dựa trên đường dẫn: `/api/*` tới backend, phần còn lại tới file tĩnh.
5. **Đường file tĩnh.** `/products/42` không phải file thật, nên quy tắc fallback trả `index.html`. Trình duyệt tải HTML, thấy `<script src="/assets/index-a1b2c3.js">`, tải tiếp JS (thường từ CDN hoặc cache), React Router đọc URL và render trang sản phẩm.
6. **Đường API.** JS gọi `GET /api/products/42`. Proxy chuyển tới `http://127.0.0.1:3000`, kèm các header `X-Forwarded-For` (IP thật của người dùng) và `X-Forwarded-Proto: https`. Với app, request đến từ proxy nên `req.ip` là IP của proxy và giao thức là `http`. Bật `trust proxy` là bảo Express "tin các header X-Forwarded-* do proxy gửi", để `req.ip`, `req.protocol` đúng, và cookie `Secure` được đặt bình thường. Chỉ bật khi app thật sự đứng sau proxy, nếu không người dùng tự gửi `X-Forwarded-For` giả để lách rate limit theo IP.
7. **Backend xử lý** (query Postgres qua connection pool) và trả JSON ngược lại theo cùng đường.

Sơ đồ dưới đây cho thấy các thành phần trên đường đi. Khi debug, hãy hỏi request đã dừng ở bước nào: không phân giải được tên (DNS), cảnh báo certificate (TLS), 502 Bad Gateway (proxy không nối được tới app: app chết hoặc sai port), 404 khi F5 (thiếu fallback), hay lỗi từ chính app.
:::
:::en
## 3. The path of a request in production

Before going through the deploy steps, look at what happens to the infrastructure you're about to build when a user types `https://example.com/products/42`. Knowing this path tells you where to look when "the site won't load".

1. **DNS resolution.** The browser needs the IP address of `example.com`. It checks its own cache, then the operating system's. If there's nothing, it asks a **recursive resolver** (usually the ISP's, or a service like 1.1.1.1 or 8.8.8.8). A resolver without a cached answer asks the root servers, then the `.com` servers, then the domain's **authoritative name server** (where you configured your DNS records, e.g. at your registrar). The answer comes with a **TTL**: how many seconds every layer may cache it. That's why DNS changes aren't instant: anyone who cached the old record keeps using it until the TTL runs out. Practical tip: lower the TTL to a few minutes some time before you move infrastructure.
2. **TCP connection** to that IP on port 443.
3. **TLS handshake.** The browser sends the hostname it wants in the **SNI** extension, so a server hosting many domains knows which certificate to present. The server sends its certificate. The browser checks three things: is it signed through a chain leading to a **root CA** the browser trusts; does the name in the certificate match `example.com`; is it still valid. If any check fails, the browser shows a red warning page. Then both sides agree on session keys and everything from here on is encrypted.
4. **A reverse proxy or load balancer receives the request.** That's Nginx on a VPS, or the PaaS's routing layer. It's usually where **TLS terminates**: it decrypts the request and forwards it to the app over plain HTTP on the internal network. It picks the destination by path: `/api/*` to the backend, everything else to static files.
5. **The static path.** `/products/42` isn't a real file, so the fallback rule returns `index.html`. The browser loads the HTML, sees `<script src="/assets/index-a1b2c3.js">`, fetches the JS (often from a CDN or cache), and React Router reads the URL and renders the product page.
6. **The API path.** The JS calls `GET /api/products/42`. The proxy forwards it to `http://127.0.0.1:3000` with `X-Forwarded-For` (the user's real IP) and `X-Forwarded-Proto: https`. From the app's point of view the request comes from the proxy, so `req.ip` is the proxy's IP and the protocol is `http`. Enabling `trust proxy` tells Express "trust the X-Forwarded-* headers the proxy sends", so `req.ip` and `req.protocol` are correct and `Secure` cookies get set normally. Only enable it when the app really sits behind a proxy; otherwise users can send a fake `X-Forwarded-For` to dodge IP-based rate limits.
7. **The backend handles it** (querying Postgres through a connection pool) and the JSON goes back along the same path.

The diagram below shows the components along the way. When debugging, ask where the request stopped: the name doesn't resolve (DNS), a certificate warning (TLS), 502 Bad Gateway (the proxy can't reach the app: it crashed or listens on the wrong port), 404 on F5 (missing fallback), or an error from the app itself.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant R as DNS resolver
    participant NS as Authoritative DNS
    participant P as Reverse proxy
    participant S as Static files
    participant API as Node.js API
    participant DB as Postgres
    B->>R: IP of example.com
    R->>NS: query A record, if not cached
    NS-->>R: 203.0.113.10 with TTL
    R-->>B: 203.0.113.10
    B->>P: TCP and TLS handshake with SNI example.com
    P-->>B: certificate, browser validates chain and name
    B->>P: GET /products/42
    P->>S: no such file, fallback
    S-->>B: index.html, then hashed JS from /assets
    B->>P: GET /api/products/42
    P->>API: forward over HTTP with X-Forwarded headers
    API->>DB: SELECT product
    DB-->>API: row
    API-->>B: 200 JSON via proxy
```

:::vi
## 4. Chuẩn bị code cho production

**Frontend**: `npm run build` sinh thư mục `dist/` chứa file tĩnh đã tối ưu (minify, chia chunk, tên file có hash để cache lâu dài). Biến `VITE_*` được nướng vào lúc build, nên phải đặt đúng giá trị production **trước khi build** (xem [biến môi trường](#/fullstack/fresher/env-config)).

Với SPA dùng client-side routing, cần cấu hình **fallback**: mọi đường dẫn không phải file thật đều trả `index.html`. Nếu không, người dùng vào thẳng `/products/42` hoặc bấm F5 sẽ gặp 404.

**Backend** cần:
- Đọc `PORT` từ biến môi trường (nhiều platform tự cấp port), lắng nghe trên `0.0.0.0` khi chạy trong container.
- Build TypeScript sang JavaScript, chạy bằng `node`, không chạy `ts-node`/dev server.
- Endpoint **health check** (ví dụ `GET /health`) để platform biết app còn sống.
- Xử lý **graceful shutdown**: khi nhận `SIGTERM`, ngừng nhận request mới, xử lý xong request đang chạy, đóng kết nối DB rồi mới thoát. Platform gửi tín hiệu này khi deploy bản mới.
- Log ra **stdout/stderr** dạng có cấu trúc; platform thu thập log từ đó (xem [logging](#/backend/junior/logging)).
- Bật `trust proxy` nếu đứng sau load balancer, để đọc đúng IP người dùng và giao thức HTTPS.
:::
:::en
## 4. Preparing the code for production

**Frontend**: `npm run build` produces a `dist/` folder of optimized static files (minified, chunked, hashed file names for long-term caching). `VITE_*` variables are baked in at build time, so set the production values **before building** (see [environment variables](#/fullstack/fresher/env-config)).

A SPA with client-side routing needs a **fallback**: every path that isn't a real file returns `index.html`. Otherwise users who open `/products/42` directly or press F5 get a 404.

**The backend** needs:
- To read `PORT` from the environment (many platforms assign it) and listen on `0.0.0.0` inside a container.
- To compile TypeScript to JavaScript and run with `node`, not `ts-node` or a dev server.
- A **health check** endpoint (e.g. `GET /health`) so the platform knows the app is alive.
- **Graceful shutdown**: on `SIGTERM`, stop accepting new requests, finish in-flight ones, close DB connections, then exit. Platforms send this signal when deploying a new version.
- Structured logs to **stdout/stderr**; the platform collects them from there (see [logging](#/backend/junior/logging)).
- `trust proxy` enabled when behind a load balancer, so the real client IP and HTTPS protocol are read correctly.
:::

```ts
// server/src/index.ts
import { app } from './app'
import { prisma } from './db'
import { config } from './config'

app.set('trust proxy', 1) // behind one proxy/load balancer
app.get('/health', (_req, res) => res.json({ status: 'ok' }))

const server = app.listen(config.PORT, '0.0.0.0', () => {
  console.log(JSON.stringify({ level: 'info', msg: 'server started', port: config.PORT }))
})

async function shutdown(signal: string) {
  console.log(JSON.stringify({ level: 'info', msg: 'shutting down', signal }))
  server.close(async () => {       // stop accepting, wait for in-flight requests
    await prisma.$disconnect()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10_000).unref() // force exit if it hangs
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
```

```dockerfile
# server/Dockerfile (multi-stage: build tools stay out of the final image)
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
```

:::vi
Chạy dưới user `node` (không phải root) giảm thiệt hại nếu app bị khai thác. Không `COPY .env` vào image. Chi tiết Docker ở [Docker cho backend](#/backend/junior/docker-for-backend).

## 5. Database: migration là một bước deploy

Schema database phải đi cùng code. Dùng công cụ migration (Prisma Migrate, Knex, Flyway…) để mỗi thay đổi schema là một file trong repo, chạy tuần tự, có lịch sử.

Quy trình thường gặp: **chạy migration trước, rồi mới khởi động code mới**. Nhiều platform có bước "release/pre-deploy command" để làm việc này, ví dụ `npx prisma migrate deploy`.

Vì code cũ có thể vẫn đang chạy trong lúc migration xong (và khi rollback, code cũ chạy với schema mới), migration nên **tương thích ngược**: thêm cột mới cho phép `NULL` hoặc có giá trị mặc định thì an toàn; xóa hay đổi tên cột đang dùng thì phải tách nhiều lần deploy. Kỹ thuật đầy đủ ở [migration không downtime](#/backend/senior/zero-downtime-migration).

Luôn bật **backup tự động** cho database production, và thử khôi phục ít nhất một lần, vì backup chưa từng khôi phục thử thì chưa chắc dùng được.
:::
:::en
Running as the `node` user (not root) limits damage if the app is compromised. Don't `COPY .env` into the image. Docker details in [Docker for backend](#/backend/junior/docker-for-backend).

## 5. The database: migrations are a deploy step

The database schema must travel with the code. Use a migration tool (Prisma Migrate, Knex, Flyway…) so every schema change is a file in the repo, applied in order, with history.

The usual process: **run migrations first, then start the new code**. Many platforms have a "release/pre-deploy command" step for this, e.g. `npx prisma migrate deploy`.

Because old code may still be running when the migration finishes (and after a rollback, old code runs against the new schema), migrations should be **backward compatible**: adding a nullable column or one with a default is safe; dropping or renaming a column in use must be split across several deploys. The full technique is in [zero-downtime migrations](#/backend/senior/zero-downtime-migration).

Always enable **automatic backups** for the production database and test a restore at least once; a backup you've never restored isn't proven to work.
:::

:::vi
## 6. Tên miền, HTTPS và kết nối frontend với backend

**DNS**: trỏ tên miền tới nơi chạy app bằng bản ghi `A` (tới địa chỉ IP) hoặc `CNAME` (tới một tên miền khác mà platform cung cấp). Thay đổi DNS có thể mất một lúc mới lan truyền do cache theo TTL.

**HTTPS**: bắt buộc. Platform thường tự cấp certificate miễn phí (thường qua Let's Encrypt). Trên VPS, dùng Certbot hoặc reverse proxy có hỗ trợ tự động như Caddy. Chuyển hướng HTTP sang HTTPS, và cookie đăng nhập phải có `Secure`.

**Frontend gọi backend thế nào**, hai cách:
- **Chung origin qua reverse proxy/rewrite**: `example.com` phục vụ frontend, `example.com/api/*` được chuyển tới backend. Không cần CORS, cookie đơn giản nhất.
- **Hai subdomain**: `app.example.com` và `api.example.com`. Cần CORS cho đúng origin (xem [CORS](#/fullstack/fresher/cors)); cookie vẫn là same-site nên `SameSite=Lax` dùng được.
:::
:::en
## 6. Domains, HTTPS and connecting frontend to backend

**DNS**: point your domain at where the app runs with an `A` record (to an IP address) or a `CNAME` (to another hostname the platform gives you). DNS changes can take a while to propagate because of TTL-based caching.

**HTTPS**: mandatory. Platforms usually issue free certificates automatically (often via Let's Encrypt). On a VPS, use Certbot or a reverse proxy with automatic HTTPS such as Caddy. Redirect HTTP to HTTPS, and login cookies must be `Secure`.

**How the frontend calls the backend**, two ways:
- **Same origin via a reverse proxy/rewrite**: `example.com` serves the frontend and `example.com/api/*` is forwarded to the backend. No CORS, simplest cookies.
- **Two subdomains**: `app.example.com` and `api.example.com`. Requires CORS for the exact origin (see [CORS](#/fullstack/fresher/cors)); cookies are still same-site, so `SameSite=Lax` works.
:::

```nginx
# Nginx on a VPS: one domain, SPA fallback + API proxy
server {
  listen 443 ssl;
  server_name example.com;
  # ssl_certificate / ssl_certificate_key managed by certbot

  root /var/www/app/dist;
  client_max_body_size 10m;

  location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable"; # hashed file names
  }

  location / {
    try_files $uri /index.html; # SPA fallback
  }
}
```

:::vi
## 7. HTTPS từ đâu ra: certificate được cấp thế nào

Platform "tự bật HTTPS" nghe như phép màu, nhưng bên dưới là giao thức **ACME**, giao thức mà Let's Encrypt dùng (Certbot, Caddy và hầu hết PaaS đều nói chuyện bằng nó). Vấn đề cần giải quyết: CA phải chắc chắn bạn **thật sự kiểm soát** `example.com` trước khi ký certificate cho tên đó. Cách kiểm tra phổ biến nhất là **HTTP-01 challenge**:

1. Client ACME trên server của bạn tạo một cặp khóa tài khoản và gửi yêu cầu cấp certificate cho `example.com`.
2. CA trả về một **token** ngẫu nhiên và yêu cầu: "hãy phục vụ nội dung này tại `http://example.com/.well-known/acme-challenge/<token>`".
3. Client ghi file đó (hoặc cấu hình proxy trả về nó) rồi báo CA là đã sẵn sàng.
4. CA tự phân giải DNS của `example.com` và gọi tới URL trên qua **cổng 80**. Nếu nội dung đúng, nghĩa là người yêu cầu điều khiển được server mà tên miền đang trỏ tới.
5. Client gửi **CSR** (certificate signing request) chứa public key của server. CA ký và trả về certificate cùng chuỗi trung gian.
6. Server cài certificate. Let's Encrypt cấp certificate thời hạn ngắn (từ lâu là 90 ngày), nên client phải **tự gia hạn** định kỳ, lặp lại các bước trên.

Từ quy trình này suy ra các lỗi thực tế: DNS chưa trỏ về server (hoặc chưa hết TTL) thì bước 4 thất bại; firewall chặn cổng 80 cũng thất bại, kể cả khi bạn chỉ định phục vụ HTTPS; quên cơ chế tự gia hạn thì vài tháng sau trang bỗng báo certificate hết hạn. Muốn certificate wildcard (`*.example.com`) thì phải dùng **DNS-01 challenge**: thay vì phục vụ file, bạn tạo một bản ghi TXT `_acme-challenge.example.com` chứa giá trị CA yêu cầu, thường làm tự động qua API của nhà cung cấp DNS.

Sơ đồ dưới đây là luồng HTTP-01.
:::
:::en
## 7. Where HTTPS comes from: how certificates are issued

A platform "turning on HTTPS automatically" sounds like magic, but underneath is the **ACME** protocol, used by Let's Encrypt (Certbot, Caddy and most PaaS platforms speak it). The problem it solves: the CA must be sure you **actually control** `example.com` before signing a certificate for that name. The most common check is the **HTTP-01 challenge**:

1. The ACME client on your server creates an account key pair and requests a certificate for `example.com`.
2. The CA returns a random **token** and asks: "serve this content at `http://example.com/.well-known/acme-challenge/<token>`".
3. The client writes that file (or configures the proxy to return it) and tells the CA it's ready.
4. The CA resolves `example.com` itself and calls that URL over **port 80**. If the content matches, whoever made the request controls the server the domain points to.
5. The client sends a **CSR** (certificate signing request) containing the server's public key. The CA signs it and returns the certificate with the intermediate chain.
6. The server installs the certificate. Let's Encrypt issues short-lived certificates (90 days for a long time), so the client must **renew automatically** on a schedule, repeating the steps above.

Real-world failures follow directly from this flow: if DNS doesn't point to the server yet (or the old TTL hasn't expired), step 4 fails; a firewall blocking port 80 also fails it, even if you only intend to serve HTTPS; forget automatic renewal and a few months later the site suddenly shows an expired certificate. For a wildcard certificate (`*.example.com`) you need the **DNS-01 challenge**: instead of serving a file, you create a TXT record at `_acme-challenge.example.com` with the value the CA asks for, usually automated through your DNS provider's API.

The diagram below shows the HTTP-01 flow.
:::

```mermaid
sequenceDiagram
    participant C as ACME client on server
    participant CA as Let's Encrypt
    participant DNS as DNS
    C->>CA: new order for example.com
    CA-->>C: challenge token
    C->>C: serve token at /.well-known/acme-challenge
    C->>CA: ready, please validate
    CA->>DNS: resolve example.com
    DNS-->>CA: server IP
    CA->>C: GET token over port 80
    C-->>CA: expected content
    C->>CA: CSR with server public key
    CA-->>C: signed certificate and chain
    Note over C: install, schedule automatic renewal
```

:::vi
## 8. Chuyện gì xảy ra trong một lần deploy

Khi bạn bấm deploy (hoặc merge vào `main`), phần lớn PaaS và orchestrator làm theo kiểu **rolling**: dựng bản mới bên cạnh bản cũ, chỉ chuyển traffic khi bản mới khỏe. Trình tự điển hình:

1. **Build**: lấy code theo một commit, chạy `npm ci` và `npm run build`, đóng thành image gắn tag commit SHA. Build xảy ra **một lần**; cùng một image chạy ở staging rồi production, nên thứ đã test là thứ được chạy.
2. **Release / pre-deploy**: chạy `prisma migrate deploy`. Nếu migration lỗi, deploy dừng ở đây, bản cũ vẫn phục vụ bình thường.
3. **Khởi động instance mới** với biến môi trường production. Process đọc `PORT`, kết nối database, bắt đầu lắng nghe.
4. **Health check**: platform gọi `/health` cho tới khi trả 200. Instance không bao giờ khỏe (crash vì thiếu biến môi trường, sai port) thì không nhận traffic, và bản cũ vẫn chạy. Đây là lý do health check quan trọng: nó biến "deploy lỗi" thành "deploy không thành công" thay vì "sập trang".
5. **Chuyển traffic**: router bắt đầu gửi request mới tới instance mới.
6. **Rút bản cũ**: platform gửi `SIGTERM` cho process cũ. Process ngừng nhận kết nối mới, xử lý nốt request đang dở (graceful shutdown), đóng kết nối DB rồi thoát. Quá thời gian chờ, platform gửi `SIGKILL` và process bị dừng ngay, không dọn dẹp gì được.

Bảng dưới đây theo dõi trạng thái hệ thống qua từng bước, cho một app có một instance:

| Bước | Instance v1 | Instance v2 | Schema DB | Traffic đi tới |
|---|---|---|---|---|
| Trước deploy | chạy | chưa có | cũ | v1 |
| 2. Migration | chạy | chưa có | **mới** | v1 (code cũ + schema mới) |
| 3. Khởi động v2 | chạy | đang khởi động | mới | v1 |
| 4. Health check OK | chạy | khỏe | mới | v1 |
| 5. Chuyển traffic | đang rút | chạy | mới | v2 |
| 6. SIGTERM v1 | thoát sau khi xong request | chạy | mới | v2 |
| Rollback (nếu cần) | chạy lại | dừng | **vẫn mới** | v1 (code cũ + schema mới) |

Hai dòng có chữ "code cũ + schema mới" giải thích vì sao migration phải **tương thích ngược**: luôn có khoảng thời gian code cũ chạy trên schema mới, và rollback code không kéo schema lùi lại. Ví dụ đổi tên cột `name` thành `full_name` trong một lần: ngay sau bước 2, v1 vẫn `SELECT name` và lỗi hàng loạt. Cách an toàn là chia nhiều lần deploy: thêm cột mới, ghi cả hai, chuyển đọc sang cột mới, cuối cùng mới xóa cột cũ.

Frontend cũng có một khoảng "giao thời". Người dùng đang mở tab với `index.html` cũ, và khi họ chuyển trang, router lazy-load chunk `/assets/ProductPage-9f8e7d.js` của bản cũ. Nếu lần deploy đã xóa sạch file cũ, request đó trả 404 và trang trắng. Vì vậy nhiều nền tảng hosting giữ lại asset của các bản trước, và app nên bắt lỗi tải chunk để reload trang.
:::
:::en
## 8. What happens during a deploy

When you click deploy (or merge into `main`), most PaaS platforms and orchestrators do a **rolling** deploy: bring up the new version beside the old one and only switch traffic when the new one is healthy. The typical sequence:

1. **Build**: check out a commit, run `npm ci` and `npm run build`, package an image tagged with the commit SHA. The build happens **once**; the same image runs in staging and then production, so what you tested is what runs.
2. **Release / pre-deploy**: run `prisma migrate deploy`. If the migration fails, the deploy stops here and the old version keeps serving.
3. **Start the new instance** with production env variables. The process reads `PORT`, connects to the database and starts listening.
4. **Health check**: the platform calls `/health` until it returns 200. An instance that never becomes healthy (crashes on a missing env variable, wrong port) never receives traffic, and the old version keeps running. That's why health checks matter: they turn "a broken deploy" into "a deploy that didn't go through" instead of "the site is down".
5. **Switch traffic**: the router starts sending new requests to the new instance.
6. **Retire the old one**: the platform sends `SIGTERM` to the old process. It stops accepting new connections, finishes in-flight requests (graceful shutdown), closes DB connections and exits. If it overruns the grace period, the platform sends `SIGKILL` and the process stops immediately with no chance to clean up.

The table tracks the system's state through each step, for an app with one instance:

| Step | Instance v1 | Instance v2 | DB schema | Traffic goes to |
|---|---|---|---|---|
| Before deploy | running | none | old | v1 |
| 2. Migration | running | none | **new** | v1 (old code + new schema) |
| 3. Start v2 | running | starting | new | v1 |
| 4. Health check OK | running | healthy | new | v1 |
| 5. Switch traffic | draining | running | new | v2 |
| 6. SIGTERM v1 | exits after finishing requests | running | new | v2 |
| Rollback (if needed) | running again | stopped | **still new** | v1 (old code + new schema) |

The two rows saying "old code + new schema" explain why migrations must be **backward compatible**: there's always a window where old code runs against the new schema, and rolling back the code doesn't roll the schema back. Say you rename column `name` to `full_name` in one go: right after step 2, v1 still runs `SELECT name` and fails everywhere. The safe way splits it over several deploys: add the new column, write to both, switch reads to the new one, and only then drop the old column.

The frontend has a transition window too. A user has a tab open with the old `index.html`, and when they navigate, the router lazy-loads the old build's chunk `/assets/ProductPage-9f8e7d.js`. If the deploy wiped the old files, that request 404s and the page goes blank. That's why many hosting platforms keep previous builds' assets around, and the app should catch chunk-load errors and reload the page.
:::

```mermaid
sequenceDiagram
    participant CI as CI or platform
    participant DB as Postgres
    participant V2 as New instance v2
    participant LB as Router
    participant V1 as Old instance v1
    CI->>CI: build image tagged with commit SHA
    CI->>DB: prisma migrate deploy
    Note over V1,DB: v1 still serving, old code on new schema
    CI->>V2: start with production env
    LB->>V2: GET /health
    V2-->>LB: 200 ok
    LB->>V2: route new requests
    CI->>V1: SIGTERM
    V1->>V1: stop accepting, finish in-flight requests
    V1->>DB: close connections
    V1-->>CI: exit 0
```

:::vi
## 9. Sau khi deploy: kiểm tra và rollback

**Checklist sau deploy (smoke test):**
- Trang chủ tải được, không lỗi trong Console; không còn request tới `localhost`.
- Đăng nhập, một luồng chính (tạo/xem dữ liệu) chạy được.
- `/health` trả OK; log không có lỗi bất thường.
- HTTPS hợp lệ, HTTP chuyển hướng sang HTTPS.

**Rollback**: luôn biết cách quay về bản trước. PaaS thường có nút redeploy bản cũ; với Docker thì chạy lại image tag trước đó. Vì vậy hãy gắn **tag theo phiên bản hoặc commit SHA** cho image, không chỉ dùng `latest`. Migration database khó rollback hơn code, đó là lý do migration phải tương thích ngược.

**Tự động hóa**: sau lần deploy tay đầu tiên, nên chuyển sang CI/CD: mỗi lần merge vào `main` thì chạy test, build, deploy tự động (xem [GitHub Actions](#/devops/junior/github-actions) và [CI/CD fullstack](#/fullstack/middle/ci-cd-fullstack)).

**Theo dõi**: tối thiểu cần log tập trung, công cụ theo dõi lỗi phía frontend và backend, và cảnh báo khi app chết (uptime monitor gọi `/health` định kỳ).
:::
:::en
## 9. After deploying: verification and rollback

**Post-deploy checklist (smoke test):**
- The home page loads with no Console errors; no requests to `localhost` remain.
- Login and one core flow (create/view data) work.
- `/health` returns OK; logs show nothing unusual.
- HTTPS is valid and HTTP redirects to HTTPS.

**Rollback**: always know how to return to the previous version. PaaS platforms usually let you redeploy an old release; with Docker, run the previous image tag. So tag images with a **version or commit SHA**, not just `latest`. Database migrations are harder to roll back than code, which is why they must be backward compatible.

**Automation**: after the first manual deploy, move to CI/CD: every merge to `main` runs tests, builds and deploys automatically (see [GitHub Actions](#/devops/junior/github-actions) and [fullstack CI/CD](#/fullstack/middle/ci-cd-fullstack)).

**Monitoring**: at minimum, centralized logs, error tracking on frontend and backend, and an alert when the app goes down (an uptime monitor calling `/health` periodically).
:::

:::vi
## 10. Lỗi hay gặp

- Frontend production vẫn gọi `http://localhost:3000` vì quên đặt `VITE_API_URL` trước khi build.
- F5 ở trang con bị 404 do thiếu SPA fallback.
- Backend lắng nghe port cố định `3000` hoặc chỉ `127.0.0.1` trong container, platform không kết nối được.
- Quên chạy migration, app mới crash vì thiếu cột.
- Mixed content: trang HTTPS gọi API bằng `http://`, trình duyệt chặn.
- CORS cấu hình cho `localhost` nhưng quên origin production.
- Chạy `npm run dev` trên server production, hoặc cài cả devDependencies vào image.
- Không có backup database, hoặc commit secret production vào repo.
- Chỉ có tag `latest`, không biết bản cũ là bản nào để rollback.
:::
:::en
## 10. Common mistakes

- The production frontend still calls `http://localhost:3000` because `VITE_API_URL` wasn't set before building.
- F5 on a nested page returns 404 because there's no SPA fallback.
- The backend listens on a hard-coded port `3000` or only on `127.0.0.1` in a container, so the platform can't reach it.
- Forgetting to run migrations, so the new app crashes on a missing column.
- Mixed content: an HTTPS page calls the API over `http://` and the browser blocks it.
- CORS configured for `localhost` but not for the production origin.
- Running `npm run dev` on the production server, or installing devDependencies into the image.
- No database backups, or production secrets committed to the repo.
- Only a `latest` tag, with no idea which image was the previous version for rollback.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Kể lại cách bạn deploy một ứng dụng React + Node.js. / Walk me through how you'd deploy a React + Node.js app.</summary>

:::vi
Frontend tôi build bằng `npm run build` với biến môi trường production, đưa thư mục `dist` lên static hosting hoặc CDN, cấu hình fallback về `index.html` cho client-side routing. Backend tôi build TypeScript, đóng gói Docker image hoặc đẩy lên PaaS, cấu hình biến môi trường như `DATABASE_URL`, secret, CORS origin. Database dùng managed Postgres có backup; mỗi lần deploy chạy `migrate deploy` trước khi khởi động code mới. Tên miền trỏ qua DNS, HTTPS do platform cấp. Sau deploy tôi smoke test luồng chính, xem log, và biết cách rollback về bản trước. Sau đó tôi tự động hóa bằng CI/CD.
:::
:::en
For the frontend, I run `npm run build` with production env variables, upload `dist` to static hosting or a CDN, and configure an `index.html` fallback for client-side routing. For the backend, I compile TypeScript and package a Docker image or push to a PaaS, configuring env variables like `DATABASE_URL`, secrets and the CORS origin. The database is managed Postgres with backups; each deploy runs `migrate deploy` before starting the new code. The domain points via DNS and the platform issues HTTPS. After deploying I smoke-test the main flows, check logs and know how to roll back. Then I automate it with CI/CD.
:::

</details>

<details>
<summary>Q2. Vào thẳng `/products/42` trên SPA bị 404, vì sao? / Opening `/products/42` directly on a SPA returns 404. Why?</summary>

:::vi
Vì SPA chỉ có một file `index.html`; đường dẫn `/products/42` do router phía client xử lý sau khi JavaScript tải. Khi người dùng vào thẳng hoặc F5, trình duyệt hỏi server file `/products/42`, mà file đó không tồn tại nên static server trả 404. Cách sửa là cấu hình fallback: mọi đường dẫn không khớp file thật thì trả `index.html`, ví dụ `try_files $uri /index.html` trong Nginx hay rewrite rule trên nền tảng hosting.
:::
:::en
Because a SPA has a single `index.html`; the `/products/42` path is handled by the client-side router after JavaScript loads. When a user opens it directly or presses F5, the browser asks the server for `/products/42`, which doesn't exist, so the static server returns 404. The fix is a fallback: any path that doesn't match a real file returns `index.html`, e.g. `try_files $uri /index.html` in Nginx or a rewrite rule on the hosting platform.
:::

</details>

<details>
<summary>Q3. Graceful shutdown là gì, vì sao cần? / What is graceful shutdown and why does it matter?</summary>

:::vi
Khi deploy bản mới hoặc scale xuống, platform gửi tín hiệu `SIGTERM` cho process cũ. Graceful shutdown nghĩa là app bắt tín hiệu đó, ngừng nhận kết nối mới, chờ các request đang xử lý chạy xong, đóng kết nối database và queue, rồi mới thoát. Nếu không, các request đang dở bị cắt ngang, người dùng gặp lỗi, thậm chí dữ liệu ghi dở dang. Nên đặt thêm timeout để process không treo mãi.
:::
:::en
When deploying a new version or scaling down, the platform sends `SIGTERM` to the old process. Graceful shutdown means the app catches it, stops accepting new connections, waits for in-flight requests to finish, closes database and queue connections, and then exits. Otherwise in-progress requests are cut off, users see errors, and writes may be left half-done. Add a timeout so the process doesn't hang forever.
:::

</details>

<details>
<summary>Q4. Deploy xong, app báo lỗi khắp nơi. Bạn làm gì? / After a deploy, the app is erroring everywhere. What do you do?</summary>

:::vi
Ưu tiên đầu tiên là giảm ảnh hưởng tới người dùng: nếu lỗi nghiêm trọng thì rollback về bản trước ngay, điều tra sau. Sau đó xem log và công cụ theo dõi lỗi để tìm nguyên nhân: thiếu biến môi trường, migration chưa chạy hoặc không tương thích, sai URL API, CORS. So sánh những gì thay đổi giữa hai bản. Nếu migration đã chạy thì cân nhắc kỹ, vì rollback code phải còn chạy được với schema mới. Sửa xong thì thêm kiểm tra vào CI hoặc checklist để lần sau không lặp lại.
:::
:::en
The first priority is limiting user impact: if it's serious, roll back to the previous version immediately and investigate afterwards. Then check logs and error tracking for the cause: missing env variables, a migration not run or incompatible, a wrong API URL, CORS. Compare what changed between the two versions. If a migration already ran, be careful, since the rolled-back code must still work with the new schema. After fixing, add a check to CI or the checklist so it doesn't happen again.
:::

</details>

<details>
<summary>Q5. Vì sao file JS sau khi build có hash trong tên? / Why do built JS files have a hash in their names?</summary>

:::vi
Hash được tính từ nội dung file, nên nội dung đổi thì tên đổi. Nhờ vậy có thể cache các file này rất lâu với `Cache-Control: max-age=31536000, immutable`, trình duyệt và CDN không cần hỏi lại. Khi deploy bản mới, `index.html` tham chiếu tới tên file mới, nên người dùng tự động tải bản mới. Riêng `index.html` thì không được cache lâu, thường để `no-cache`, nếu không người dùng sẽ kẹt ở bản cũ.
:::
:::en
The hash is derived from the file's content, so new content means a new name. That lets these files be cached for a very long time with `Cache-Control: max-age=31536000, immutable`; browsers and CDNs never need to revalidate. When you deploy, `index.html` references the new file names, so users get the new version automatically. `index.html` itself must not be cached long, usually `no-cache`, or users get stuck on the old version.
:::

</details>

:::vi
## 12. Tóm tắt

- Frontend build thành file tĩnh với biến production đặt trước khi build; cần SPA fallback.
- Backend chạy bản đã build, đọc `PORT` và cấu hình từ biến môi trường, có `/health`, graceful shutdown, log ra stdout.
- Database managed có backup; migration chạy trước code mới và phải tương thích ngược.
- Tên miền qua DNS, bắt buộc HTTPS; chung origin qua reverse proxy là cách đơn giản nhất.
- Smoke test sau deploy, biết cách rollback, tag image theo phiên bản.
- Lần đầu có thể deploy tay trên PaaS, sau đó tự động hóa bằng CI/CD và thêm monitoring.
:::
:::en
## 12. Summary

- The frontend is built into static files with production variables set before the build; it needs a SPA fallback.
- The backend runs the built output, reads `PORT` and config from env variables, has `/health`, graceful shutdown and logs to stdout.
- A managed database with backups; migrations run before the new code and must be backward compatible.
- A domain via DNS, HTTPS mandatory; a same-origin reverse proxy is the simplest setup.
- Smoke-test after deploying, know how to roll back, tag images by version.
- Start with a manual deploy on a PaaS, then automate with CI/CD and add monitoring.
:::
