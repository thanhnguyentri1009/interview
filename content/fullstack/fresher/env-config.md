---
title_vi: Biến môi trường và cấu hình
title_en: Environment variables and configuration
summary_vi: "Cùng một code chạy ở máy dev, staging và production với cấu hình khác nhau. Bài này giải thích biến môi trường thực sự đến được process như thế nào (kế thừa từ process cha, lúc khởi động), thứ tự ưu tiên khi nạp file .env, cách validate cấu hình để fail fast, và cơ chế khiến biến môi trường ở frontend bị thay thẳng vào bundle lúc build nên luôn công khai và không bao giờ được chứa secret."
summary_en: "The same code runs on a dev machine, staging and production with different settings. This explains how environment variables actually reach a process (inherited from the parent, at startup), the precedence rules when loading .env files, validating config to fail fast, and the mechanism that substitutes frontend env variables into the bundle at build time, which makes them always public and never a place for secrets."
tags: fullstack, configuration, env, security, 12-factor, interview
---

:::vi
## 1. Vấn đề: cấu hình không được nằm trong code

Ứng dụng cần những giá trị thay đổi theo nơi nó chạy: URL database, port, URL của API, khóa API của dịch vụ gửi email, mức log. Nếu viết cứng (hard-code) các giá trị này:

- Muốn đổi database phải sửa code và build lại.
- Mật khẩu database bị commit lên Git: ai có quyền đọc repo (kể cả sau này, vì Git giữ lịch sử) đều thấy.
- Dev vô tình chạy script xóa dữ liệu vào database production vì quên đổi một dòng.

Nguyên tắc được phổ biến bởi **The Twelve-Factor App**: tách cấu hình ra khỏi code và đưa vào **biến môi trường (environment variables)**. Cùng một bản build (artifact) chạy ở mọi môi trường; chỉ cấu hình là khác nhau. Một phép thử đơn giản: nếu bạn có thể public toàn bộ source code ngay bây giờ mà không lộ một mật khẩu nào, thì cấu hình đã được tách đúng.

Nhưng "biến môi trường" thực chất là gì, nó đến từ đâu, và vì sao cùng một cái tên `VITE_API_URL` lại hoạt động hoàn toàn khác giữa backend và frontend? Các mục dưới đi từ cơ chế của hệ điều hành lên tới công cụ build.
:::
:::en
## 1. The problem: configuration doesn't belong in code

An app needs values that change depending on where it runs: the database URL, the port, the API URL, the email provider's API key, the log level. If you hard-code them:

- Switching databases means editing code and rebuilding.
- The database password gets committed to Git: anyone who can read the repo (even later, since Git keeps history) can see it.
- A developer accidentally runs a destructive script against the production database because they forgot to change one line.

The principle popularized by **The Twelve-Factor App**: separate config from code and put it in **environment variables**. The same build artifact runs in every environment; only the configuration differs. A simple test: if you could make the whole codebase public right now without leaking a single password, config is properly separated.

But what actually is an "environment variable", where does it come from, and why does the same kind of name behave completely differently on the backend and the frontend? The sections below go from the operating system's mechanism up to the build tools.
:::

:::vi
## 2. Biến môi trường đến được process như thế nào

**Biến môi trường** là một danh sách các chuỗi `KEY=value` mà hệ điều hành gắn với **mỗi process**. Cơ chế, từng bước:

1. Khi một process tạo process con (ví dụ shell chạy `node server.js`), nó truyền cho process con một **bản sao** danh sách biến môi trường của mình. Trên Linux/macOS, đây là tham số môi trường của lời gọi hệ thống `execve`; process cha có thể truyền nguyên bản sao hoặc một danh sách đã sửa.
2. Process con nhận danh sách đó **một lần, lúc khởi động**. Từ đó hai bên độc lập: process cha đổi biến sau khi con đã chạy thì con **không thấy**; con đổi `process.env.X` thì chỉ ảnh hưởng chính nó và các process con nó tạo sau đó.
3. Trong Node.js, `process.env` là một object đặc biệt phản ánh danh sách này. Mọi giá trị **luôn là string** (gán số vào sẽ bị chuyển thành string) hoặc `undefined` nếu không có.

Hệ quả thực tế:
- **Đổi biến môi trường phải khởi động lại process.** Sửa cấu hình trên nền tảng hosting rồi không restart thì server đang chạy vẫn dùng giá trị cũ.
- Trong shell, `X=1` chỉ tạo **biến shell**; phải `export X=1` thì nó mới vào môi trường của các process con. Cú pháp `X=1 node app.js` đặt biến chỉ cho đúng một lệnh đó.
- Mở terminal mới sau khi sửa `~/.zshrc` mới thấy biến mới, vì terminal cũ đã khởi động với danh sách cũ.

**Ai đặt biến ở từng môi trường?** Máy dev: shell của bạn, hoặc thư viện đọc file `.env`. CI: hệ thống CI tiêm biến (thường từ phần cấu hình secret) vào process chạy job. Container: Docker hoặc Kubernetes đặt biến khi khởi động process chính của container. Nền tảng hosting: bảng cấu hình biến của nền tảng, được tiêm khi khởi động instance. Ở mọi nơi, nguyên lý giống nhau: **ai khởi động process thì người đó quyết định môi trường của nó**.
:::
:::en
## 2. How environment variables reach a process

An **environment variable** is an entry in a list of `KEY=value` strings that the operating system attaches to **each process**. The mechanism, step by step:

1. When a process starts a child (e.g. a shell running `node server.js`), it gives the child a **copy** of its environment list. On Linux/macOS this is the environment argument of the `execve` system call; the parent can pass its copy unchanged or a modified list.
2. The child receives that list **once, at startup**. From then on they're independent: if the parent changes a variable after the child started, the child **doesn't see it**; if the child changes `process.env.X`, it affects only itself and children it starts afterwards.
3. In Node.js, `process.env` is a special object reflecting this list. Values are **always strings** (assigning a number converts it to a string) or `undefined` if absent.

Practical consequences:
- **Changing an env variable requires restarting the process.** Edit config on your hosting platform without a restart and the running server keeps the old value.
- In a shell, `X=1` only creates a **shell variable**; you need `export X=1` for it to enter children's environments. The syntax `X=1 node app.js` sets it for that one command only.
- After editing `~/.zshrc` you need a new terminal to see the change, since the old one started with the old list.

**Who sets the variables in each environment?** Dev machine: your shell, or a library reading a `.env` file. CI: the CI system injects variables (often from its secrets settings) into the job's process. Containers: Docker or Kubernetes sets them when starting the container's main process. Hosting platforms: the platform's variables panel, injected when an instance starts. Everywhere the principle is the same: **whoever starts the process decides its environment**.
:::

```mermaid
flowchart TD
    OS["Platform / container runtime / your shell"] -->|"copy of env at start"| NODE["node server.js"]
    NODE -->|"reads once"| PE["process.env, all values are strings"]
    NODE -->|"copy of env at spawn"| CHILD["child process, e.g. a worker or a script"]
    CHG["Change a variable later in the platform"] -.->|"not seen until restart"| NODE
    DOT["dotenv or --env-file at startup"] -->|"fills missing keys"| PE
```

:::vi
### Các môi trường và file `.env`

**Các môi trường thường gặp:**
- **development**: máy lập trình viên, database local, log chi tiết.
- **test**: chạy test tự động, database riêng có thể xóa bất kỳ lúc nào.
- **staging**: giống production nhất có thể, để kiểm thử trước khi phát hành.
- **production**: người dùng thật, dữ liệu thật.

**File `.env`**: gõ biến môi trường trên terminal mỗi lần rất bất tiện, nên khi dev ta viết vào file `.env`. File này **không phải tính năng của hệ điều hành**: hệ điều hành không biết gì về nó. Chính chương trình của bạn, khi khởi động, đọc file, phân tích từng dòng `KEY=value`, rồi ghi vào `process.env`. Thư viện `dotenv` làm việc này; từ Node.js 20.6 có thêm cờ `--env-file=.env` làm sẵn ở mức runtime.

**Thứ tự ưu tiên** là điều hay gây nhầm lẫn: theo mặc định, `dotenv` **không ghi đè** biến đã tồn tại trong môi trường. Nghĩa là nếu môi trường thật đã có `PORT=8080` thì dòng `PORT=3000` trong `.env` bị bỏ qua. Đây là chủ ý: nền tảng (môi trường thật) luôn thắng file tiện lợi lúc dev. Vite có quy tắc tương tự, với nhiều file:

| Nguồn (Vite) | Khi nào được nạp | Ưu tiên |
|---|---|---|
| `.env` | mọi mode | thấp nhất |
| `.env.local` | mọi mode, bị git bỏ qua | cao hơn `.env` |
| `.env.[mode]` (ví dụ `.env.production`) | chỉ mode đó | cao hơn file chung |
| `.env.[mode].local` | chỉ mode đó, bị git bỏ qua | cao hơn `.env.[mode]` |
| Biến đã có trong môi trường khi chạy Vite | luôn | cao nhất |

Trên production, biến thường được cấu hình qua nền tảng hosting, container orchestrator hoặc secret manager, không dùng file `.env` commit trong repo.

**Config và secret khác nhau:**
- *Config* thường: port, mức log, URL công khai. Lộ ra không nguy hiểm.
- *Secret*: mật khẩu database, khóa API, khóa ký JWT. Lộ ra là sự cố bảo mật.

Biến môi trường cũng **không phải nơi cất secret hoàn hảo**: mọi process con kế thừa chúng (kể cả script bên thứ ba bạn gọi), công cụ báo lỗi hoặc crash dump có thể chụp lại, và ai có quyền xem cấu hình container (ví dụ `docker inspect`) đều thấy. Với hệ thống nhạy cảm, secret manager thường cung cấp secret dưới dạng **file được mount** hoặc qua API lúc khởi động, và có khả năng rotate (xem [Quản lý secret](#/devops/middle/secrets)).
:::
:::en
### Environments and `.env` files

**Common environments:**
- **development**: the developer's machine, a local database, verbose logs.
- **test**: automated test runs, a separate database that can be wiped anytime.
- **staging**: as close to production as possible, for testing before release.
- **production**: real users, real data.

**`.env` files**: typing env variables in the terminal every time is tedious, so in development we write them into a `.env` file. This file **isn't an operating system feature**: the OS knows nothing about it. Your own program, at startup, reads the file, parses each `KEY=value` line and writes it into `process.env`. The `dotenv` library does this; since Node.js 20.6 a `--env-file=.env` flag does it at the runtime level.

**Precedence** is a common source of confusion: by default `dotenv` **doesn't overwrite** variables already in the environment. So if the real environment already has `PORT=8080`, the `PORT=3000` line in `.env` is ignored. That's deliberate: the platform (the real environment) always beats a dev convenience file. Vite has a similar rule, across several files:

| Source (Vite) | When loaded | Priority |
|---|---|---|
| `.env` | every mode | lowest |
| `.env.local` | every mode, git-ignored | above `.env` |
| `.env.[mode]` (e.g. `.env.production`) | that mode only | above the generic files |
| `.env.[mode].local` | that mode only, git-ignored | above `.env.[mode]` |
| Variables already in the environment when Vite runs | always | highest |

In production, variables are usually configured through the hosting platform, container orchestrator or a secret manager, not a `.env` file committed to the repo.

**Config vs secrets:**
- Plain *config*: port, log level, public URLs. Harmless if exposed.
- *Secrets*: database passwords, API keys, JWT signing keys. Exposure is a security incident.

Env variables are **not a perfect secret store** either: every child process inherits them (including third-party scripts you invoke), error reporters or crash dumps may capture them, and anyone who can view container config (e.g. `docker inspect`) can see them. For sensitive systems, secret managers often deliver secrets as **mounted files** or through an API at startup, with rotation support (see [Secrets management](#/devops/middle/secrets)).
:::

:::vi
## 3. Backend: đọc và validate cấu hình một lần

Thay vì rải `process.env.X` khắp code, hãy đọc **một lần ở một chỗ**, validate, chuyển kiểu, rồi export một object có kiểu rõ ràng. Luồng khởi động đúng:

1. Process khởi động với môi trường do nền tảng cung cấp.
2. (Chỉ khi dev) nạp `.env` vào những key còn thiếu.
3. Module `config` đọc `process.env`, validate bằng schema: kiểm tra biến bắt buộc, chuyển `'3000'` thành `3000`, `'false'` thành `false`, tách danh sách.
4. Thiếu hoặc sai: in lỗi rõ ràng (tên biến, không in giá trị secret) và **thoát ngay** (fail fast).
5. Đúng: export object `config` bất biến, có type; phần còn lại của app chỉ import object này.

Vì sao fail fast quan trọng? Không validate, app vẫn khởi động "thành công" với `undefined`, vượt qua health check, nhận traffic, rồi lỗi khó hiểu ở request đầu tiên cần gửi email, có thể là vài giờ sau khi deploy. Fail fast biến lỗi cấu hình thành lỗi **deploy thất bại**, được phát hiện ngay và rollback tự động.

Thứ tự import cũng quan trọng: nếu một module đọc `process.env.DATABASE_URL` ở **top-level** và được import **trước** khi `dotenv` chạy, nó thấy `undefined`. Dùng `--env-file` (nạp trước khi bất kỳ code nào chạy) hoặc gom mọi truy cập vào module `config` tránh được lỗi này.
:::
:::en
## 3. Backend: read and validate config once

Instead of scattering `process.env.X` across the code, read it **once, in one place**, validate it, convert types, and export a typed object. The correct startup flow:

1. The process starts with the environment the platform provides.
2. (Dev only) load `.env` into any missing keys.
3. The `config` module reads `process.env` and validates it against a schema: required variables present, `'3000'` converted to `3000`, `'false'` to `false`, lists split.
4. Missing or invalid: print a clear error (variable names, never secret values) and **exit immediately** (fail fast).
5. Valid: export an immutable, typed `config` object; the rest of the app imports only this.

Why does failing fast matter? Without validation, the app starts "successfully" with `undefined`, passes health checks, takes traffic, then fails mysteriously on the first request that sends an email, maybe hours after deploying. Failing fast turns a config error into a **failed deploy**, caught immediately and rolled back automatically.

Import order matters too: if a module reads `process.env.DATABASE_URL` at the **top level** and is imported **before** `dotenv` runs, it sees `undefined`. Using `--env-file` (loaded before any code runs), or funnelling all access through the `config` module, avoids this.
:::

```mermaid
sequenceDiagram
    participant P as Platform or shell
    participant N as Node process
    participant D as env file loader (dev only)
    participant C as config module
    participant A as App
    P->>N: start with env list
    N->>D: --env-file or dotenv
    D->>N: fill keys that are missing, never override
    N->>C: import config
    C->>C: validate schema, coerce strings to numbers and booleans
    alt invalid or missing
        C-->>P: print variable names, exit 1, deploy fails
    else valid
        C->>A: frozen typed config
        A->>A: listen on config.PORT
    end
```

```bash
# .env.example: committed to Git, documents every variable, no real secrets
NODE_ENV=development
PORT=3000
DATABASE_URL=postgres://user:password@localhost:5432/app_dev
JWT_SECRET=change-me
CORS_ORIGINS=http://localhost:5173
```

```bash
# .gitignore
.env
.env.*.local
```

```ts
// server/src/config.ts
import { z } from 'zod'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000), // env values are strings
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'), // no default for secrets
  CORS_ORIGINS: z.string().default('').transform((s) => s.split(',').filter(Boolean)),
  DEBUG: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'), // 'false' is truthy as a string
})

const parsed = EnvSchema.safeParse(process.env)
if (!parsed.success) {
  // field names and messages only, never the values
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors)
  process.exit(1) // fail fast
}

export const config = Object.freeze(parsed.data)
// usage elsewhere: import { config } from './config'; app.listen(config.PORT)
```

```json
{
  "scripts": {
    "dev": "node --env-file=.env --watch dist/index.js",
    "start": "node dist/index.js"
  }
}
```

:::vi
Chú ý script `start` của production **không** nạp `.env`: ở đó biến được nền tảng cung cấp trực tiếp.

## 4. Frontend: biến môi trường bị "nướng" vào bundle

Đây là điểm khác biệt quan trọng nhất và hay bị hỏi nhất. Backend là một process chạy trên server, có `process.env` thật như mục 2. Code frontend thì chạy **trong trình duyệt của người dùng**: trình duyệt không có biến môi trường của server, và không có cách nào để file JS "hỏi" server biến đó lúc chạy nếu bạn không tự làm.

Vậy `import.meta.env.VITE_API_URL` hoạt động thế nào? **Công cụ build thay thế văn bản**. Từng bước với Vite:

1. Bạn chạy `vite build` trên máy dev hoặc CI. Đây là một process Node, nên nó **có** biến môi trường thật, cộng với các file `.env*` theo bảng ở mục 2.
2. Vite lọc: chỉ những biến có **tiền tố** `VITE_` (cấu hình được) được đưa vào client.
3. Trong lúc bundle, mỗi chỗ code viết `import.meta.env.VITE_API_URL` được **thay thế tĩnh** bằng chuỗi literal, ví dụ `"https://api.example.com"`.
4. File JS đầu ra chứa nguyên văn chuỗi đó. Nó được upload lên CDN và **mọi người dùng tải về**.
5. Lúc chạy trên trình duyệt không còn "biến" nào cả, chỉ có một hằng số trong code.

Next.js làm tương tự với `process.env.NEXT_PUBLIC_*` trong code client: giá trị được inline lúc build. Vì đây là thay thế văn bản tĩnh, truy cập động như `process.env[name]` **không** được thay thế. Phía server của Next.js (server component, route handler chạy trên Node) thì đọc được biến không tiền tố như một process bình thường, nhưng với trang được render tĩnh lúc build thì giá trị cũng đã bị "đóng băng" lúc build.

Hệ quả:
- **Không bao giờ đặt secret vào biến môi trường của frontend.** Biến `VITE_*` không phải "biến môi trường" theo nghĩa bảo mật; nó là **hằng số công khai**. Mở DevTools, tab Sources, tìm chuỗi là thấy.
- Tiền tố tồn tại để chống lộ **vô tình**: biến không có tiền tố như `DATABASE_URL` không được đưa vào bundle dù nằm cùng file `.env`. Nhưng tiền tố không làm biến được bảo vệ; thêm `VITE_` vào là bạn chủ động công bố nó.
- Vì giá trị được nướng lúc build, **đổi biến phải build lại**. Bản build cho staging chứa URL staging vĩnh viễn.
- Giá trị *công khai* thì để ở frontend được: URL của API, publishable key của cổng thanh toán, DSN của công cụ theo dõi lỗi. Những key này được thiết kế để lộ ra và được giới hạn bằng domain hoặc quyền.

Nếu frontend cần gọi một dịch vụ yêu cầu khóa bí mật, hãy để **backend gọi hộ** (backend giữ khóa), frontend chỉ gọi backend; backend kiểm tra người dùng có quyền trước khi dùng khóa.
:::
:::en
Note that the production `start` script does **not** load `.env`: there, the platform provides the variables directly.

## 4. Frontend: env variables are baked into the bundle

This is the most important difference and the most frequently asked point. The backend is a process on a server with a real `process.env`, as in section 2. Frontend code runs **in the user's browser**: the browser has no access to the server's environment, and a JS file has no way to "ask" for it at runtime unless you build that yourself.

So how does `import.meta.env.VITE_API_URL` work? **The build tool does text substitution**. Step by step with Vite:

1. You run `vite build` on a dev machine or in CI. That's a Node process, so it **does** have real env variables, plus the `.env*` files per the table in section 2.
2. Vite filters: only variables with the `VITE_` **prefix** (configurable) are exposed to the client.
3. While bundling, every place the code says `import.meta.env.VITE_API_URL` is **statically replaced** with a string literal, e.g. `"https://api.example.com"`.
4. The output JS file contains that string verbatim. It's uploaded to a CDN and **every user downloads it**.
5. At runtime in the browser there's no "variable" left, just a constant in the code.

Next.js does the same with `process.env.NEXT_PUBLIC_*` in client code: values are inlined at build time. Because it's static text substitution, dynamic access like `process.env[name]` is **not** replaced. The server side of Next.js (server components, route handlers running on Node) can read unprefixed variables like any process, but for pages rendered statically at build time, those values are also frozen at build time.

Consequences:
- **Never put secrets in frontend env variables.** A `VITE_*` variable isn't an "environment variable" in the security sense; it's a **public constant**. Open DevTools, the Sources tab, search for the string and there it is.
- The prefix exists to prevent **accidental** exposure: an unprefixed variable like `DATABASE_URL` doesn't reach the bundle even if it's in the same `.env` file. But the prefix doesn't protect anything; adding `VITE_` means you're deliberately publishing it.
- Because values are baked in at build time, **changing a variable requires a rebuild**. A staging build contains the staging URL forever.
- *Public* values are fine on the frontend: the API URL, a payment provider's publishable key, an error tracker's DSN. Those are designed to be exposed and are restricted by domain or permissions.

If the frontend needs a service that requires a secret key, let the **backend call it** (the backend holds the key); the frontend only calls the backend, which checks the user is allowed before using the key.
:::

```mermaid
flowchart LR
    subgraph Build["Build machine or CI (has real env)"]
        E[".env files + process env"] --> F{"Has VITE_ prefix?"}
        F -- "No, e.g. DATABASE_URL" --> DROP["Not exposed to client code"]
        F -- "Yes" --> SUB["Replace import.meta.env.VITE_API_URL with a string literal"]
        SUB --> OUT["assets/index-abc123.js contains the literal text"]
    end
    OUT --> CDN["CDN"]
    CDN --> U1["Every user's browser"]
    U1 --> DEV["DevTools Sources: anyone can search for the value"]
```

```bash
# client/.env.development
VITE_API_URL=http://localhost:3000
# client/.env.production
VITE_API_URL=https://api.example.com
# ❌ never: VITE_STRIPE_SECRET_KEY=sk_live_...  (it would ship to every browser)
```

```ts
// client/src/config.ts
const apiUrl = import.meta.env.VITE_API_URL
if (!apiUrl) throw new Error('VITE_API_URL is not set')

export const clientConfig = {
  apiUrl,
  isDev: import.meta.env.DEV, // built-in Vite flags
}
```

```ts
// client/src/vite-env.d.ts: give the variables types
interface ImportMetaEnv {
  readonly VITE_API_URL: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
```

:::vi
## 5. Một bản build cho nhiều môi trường: cấu hình lúc chạy

Nướng giá trị lúc build mâu thuẫn với nguyên tắc "một artifact, nhiều môi trường": bạn phải build riêng cho staging và production, và bản đã kiểm thử ở staging **không phải** là bản lên production. Có ba cách xử lý:

1. **Gọi API bằng đường dẫn tương đối.** Frontend gọi `/api/...`; reverse proxy ở mỗi môi trường chuyển tới backend tương ứng. Frontend không cần biết URL API, và bạn còn tránh được CORS (xem [CORS](#/fullstack/fresher/cors)).
2. **Tải file cấu hình lúc khởi động.** Server (hoặc bước khởi động container) sinh `/config.json` từ biến môi trường thật của nó. Frontend `fetch('/config.json')` trước khi render. Đổi giá trị chỉ cần đổi biến và khởi động lại server, không build lại.
3. **Server tiêm cấu hình vào HTML.** Khi phục vụ `index.html`, server chèn `<script>window.__CONFIG__ = {...}</script>`. Không tốn thêm request, nhưng cần một server có logic thay vì CDN tĩnh thuần.

Dù chọn cách nào, mọi thứ gửi xuống trình duyệt vẫn **công khai**; cấu hình lúc chạy giải quyết vấn đề build lại, không giải quyết vấn đề secret. Đánh đổi: cách 2 thêm một request trước khi app render được (cần cache hợp lý), và cấu hình không còn được kiểm tra lúc build nên phải validate lúc chạy.
:::
:::en
## 5. One build for many environments: runtime config

Baking values in at build time conflicts with "one artifact, many environments": you must build separately for staging and production, and the build tested in staging is **not** the one that goes to production. Three ways to handle it:

1. **Call the API with a relative path.** The frontend calls `/api/...`; each environment's reverse proxy forwards to its backend. The frontend needn't know the API URL, and you avoid CORS too (see [CORS](#/fullstack/fresher/cors)).
2. **Fetch a config file at startup.** The server (or the container's startup step) generates `/config.json` from its real env variables. The frontend calls `fetch('/config.json')` before rendering. Changing a value just means changing the variable and restarting the server, no rebuild.
3. **The server injects config into the HTML.** When serving `index.html`, the server inserts `<script>window.__CONFIG__ = {...}</script>`. No extra request, but it needs a server with logic rather than a purely static CDN.

Whichever you choose, everything sent to the browser is still **public**; runtime config solves the rebuild problem, not the secrets problem. Trade-offs: option 2 adds a request before the app can render (cache it sensibly), and config is no longer checked at build time, so validate it at runtime.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Static server or container
    participant API as Backend
    Note over S: same JS bundle in staging and production
    S->>S: on start, write config.json from its own env
    B->>S: GET index.html and app.js
    B->>S: GET /config.json
    S-->>B: apiUrl and public keys for this environment
    B->>B: validate config, then render app
    B->>API: requests to configured apiUrl or relative /api
```

```ts
// Runtime config: same build everywhere, values decided by the server at start
type RuntimeConfig = { apiUrl: string; sentryDsn?: string }

export async function loadConfig(): Promise<RuntimeConfig> {
  const res = await fetch('/config.json', { cache: 'no-cache' })
  const cfg = (await res.json()) as Partial<RuntimeConfig>
  if (!cfg.apiUrl) throw new Error('config.json is missing apiUrl')
  return cfg as RuntimeConfig // everything here is public: never put secrets in it
}
```

:::vi
## 6. Thực tế

- **Commit `.env.example`, không commit `.env`.** File mẫu giúp người mới biết cần những biến gì; cập nhật nó mỗi khi thêm biến (có thể kiểm tra trong CI rằng schema và file mẫu khớp nhau).
- **Lỡ commit secret thì coi như đã lộ**: phải **đổi (rotate) secret ngay**. Xóa file ở commit sau không đủ vì lịch sử Git vẫn còn, và repo có thể đã bị clone hoặc quét tự động; có bot liên tục quét các repo công khai để tìm khóa.
- **Mỗi môi trường một bộ secret riêng.** Không dùng chung khóa giữa staging và production; lộ staging không được kéo theo production.
- **Đặt tên rõ ràng**, có đơn vị: `SESSION_TTL_SECONDS` thay vì `TTL`.
- **Cẩn thận với kiểu dữ liệu**: `process.env.DEBUG = 'false'` là một string *truthy*. `if (process.env.DEBUG)` sẽ luôn đúng. Hãy parse tường minh.
- **Không log toàn bộ `process.env`** hay object config, vì log thường được gửi đi nhiều nơi. Công cụ báo lỗi cũng nên được cấu hình để không gửi biến môi trường.
- **Feature flag đơn giản** có thể dùng biến môi trường, nhưng mỗi lần đổi phải khởi động lại (backend) hoặc build lại (frontend); muốn bật/tắt tức thì cần hệ thống feature flag thật (xem [Feature flag](#/fullstack/senior/feature-flags)).
- **Docker**: truyền biến qua `-e`, `--env-file` hoặc `environment:` trong compose, lúc **chạy** container; không `COPY .env` vào image và không dùng `ENV`/`ARG` cho secret trong Dockerfile, vì giá trị nằm lại trong các layer của image và ai có image là đọc được.
:::
:::en
## 6. In practice

- **Commit `.env.example`, not `.env`.** The sample file tells newcomers which variables they need; update it whenever you add one (CI can check that the schema and the sample match).
- **A committed secret should be treated as leaked**: **rotate it immediately**. Deleting the file in a later commit isn't enough because Git history keeps it, and the repo may already have been cloned or scanned; bots continuously scan public repos for keys.
- **One set of secrets per environment.** Don't share keys between staging and production; a staging leak mustn't expose production.
- **Name things clearly**, with units: `SESSION_TTL_SECONDS` rather than `TTL`.
- **Watch the types**: `process.env.DEBUG = 'false'` is a *truthy* string. `if (process.env.DEBUG)` is always true. Parse explicitly.
- **Don't log the whole `process.env`** or the config object; logs are shipped to many places. Configure error reporters not to send environment variables either.
- **Simple feature flags** can use env variables, but each change needs a restart (backend) or a rebuild (frontend); toggling instantly needs a real feature flag system (see [Feature flags](#/fullstack/senior/feature-flags)).
- **Docker**: pass variables via `-e`, `--env-file` or `environment:` in compose at container **run** time; don't `COPY .env` into the image and don't use `ENV`/`ARG` for secrets in the Dockerfile, since the values stay in the image layers and anyone with the image can read them.
:::

:::vi
## 7. Lỗi hay gặp

- Đặt secret vào `VITE_*` hoặc `NEXT_PUBLIC_*` rồi nghĩ rằng "biến môi trường thì an toàn".
- Đổi biến môi trường của frontend trên hosting nhưng không build lại, rồi thắc mắc vì sao không có tác dụng.
- Đổi biến của backend nhưng không restart process.
- Đọc `process.env.PORT` như number mà không chuyển kiểu, hoặc so sánh `'false'` như boolean.
- Thiếu biến nhưng app vẫn chạy với giá trị `undefined`, lỗi chỉ lộ ra lúc gặp đúng code path đó.
- Nạp `dotenv` *sau* khi đã import module đọc `process.env` ở top-level, nên module đó thấy `undefined`.
- Ngạc nhiên vì `.env` "không có tác dụng": biến đã tồn tại trong môi trường thật (ví dụ export trong shell) và `dotenv` không ghi đè.
- Đặt giá trị mặc định nguy hiểm cho secret, như `JWT_SECRET ?? 'secret'`: production quên cấu hình là dùng luôn khóa ai cũng đoán được.
- Dùng truy cập động `import.meta.env[key]` hoặc `process.env[name]` ở client và nhận `undefined`, vì công cụ build chỉ thay thế được truy cập viết tĩnh.
:::
:::en
## 7. Common mistakes

- Putting secrets in `VITE_*` or `NEXT_PUBLIC_*` and assuming "env variables are safe".
- Changing a frontend env variable on the host without rebuilding, then wondering why nothing changed.
- Changing a backend variable without restarting the process.
- Treating `process.env.PORT` as a number without converting it, or comparing `'false'` as a boolean.
- A missing variable leaves the app running with `undefined`, and the bug only surfaces when that exact code path runs.
- Loading `dotenv` *after* importing a module that reads `process.env` at the top level, so that module sees `undefined`.
- Being surprised that `.env` "has no effect": the variable already exists in the real environment (e.g. exported in the shell) and `dotenv` doesn't override it.
- Dangerous defaults for secrets, like `JWT_SECRET ?? 'secret'`: if production forgets to configure it, you're using a key anyone could guess.
- Using dynamic access like `import.meta.env[key]` or `process.env[name]` on the client and getting `undefined`, because build tools can only replace statically written access.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. Vì sao dùng biến môi trường thay vì hard-code cấu hình? / Why use environment variables instead of hard-coded config?</summary>

:::vi
Để cùng một code, thậm chí cùng một bản build, chạy được ở nhiều môi trường mà chỉ đổi cấu hình. Nó cũng giữ secret như mật khẩu database ra khỏi source code và lịch sử Git. Mỗi môi trường có bộ giá trị riêng nên giảm nguy cơ dev vô tình đụng vào dữ liệu production. Cơ chế này phổ quát: mọi hệ điều hành, container runtime và nền tảng hosting đều truyền biến môi trường cho process lúc khởi động. Đây là một nguyên tắc trong Twelve-Factor App.
:::
:::en
So the same code, even the same build, can run in many environments by changing only configuration. It also keeps secrets like database passwords out of source code and Git history. Each environment has its own values, which lowers the risk of a developer accidentally touching production data. The mechanism is universal: every OS, container runtime and hosting platform passes env variables to a process at startup. It's one of the Twelve-Factor App principles.
:::

</details>

<details>
<summary>Q2. Có thể để API key trong biến môi trường của React/Vite không? / Can you keep an API key in a React/Vite environment variable?</summary>

:::vi
Chỉ khi đó là key công khai, được thiết kế để lộ ra, như publishable key hay key bị giới hạn theo domain. Lúc build, Vite thay mỗi chỗ `import.meta.env.VITE_X` bằng chuỗi literal, nên giá trị nằm nguyên văn trong file JS mà mọi người dùng tải về; mở DevTools là đọc được. Tiền tố `VITE_` chỉ để tránh lộ nhầm các biến khác, không bảo vệ biến có tiền tố. Với secret key thì phải để backend giữ và gọi dịch vụ đó thay frontend, sau khi kiểm tra quyền của người dùng.
:::
:::en
Only if it's a public key designed to be exposed, like a publishable key or one restricted by domain. At build time Vite replaces every `import.meta.env.VITE_X` with a string literal, so the value sits verbatim in a JS file every user downloads; DevTools shows it. The `VITE_` prefix only prevents accidental exposure of other variables; it doesn't protect prefixed ones. Secret keys must stay on the backend, which calls the service on the frontend's behalf after checking the user's permissions.
:::

</details>

<details>
<summary>Q3. Bạn lỡ commit file .env có mật khẩu production lên GitHub. Làm gì tiếp? / You accidentally committed a .env with production passwords to GitHub. What now?</summary>

:::vi
Việc đầu tiên là coi như secret đã lộ và đổi ngay: đổi mật khẩu database, thu hồi và tạo lại API key, đổi khóa ký JWT, rồi cập nhật cấu hình production và restart các service để chúng nhận giá trị mới. Sau đó mới dọn: thêm `.env` vào `.gitignore`, xóa khỏi repo, và nếu cần thì viết lại lịch sử Git bằng công cụ chuyên dụng, nhưng việc này không thay được bước đổi secret vì repo có thể đã bị clone hoặc quét. Cuối cùng kiểm tra log xem có truy cập bất thường không, và bật secret scanning để phòng lần sau.
:::
:::en
First, assume the secrets are compromised and rotate them right away: change the database password, revoke and reissue API keys, rotate the JWT signing key, then update production config and restart services so they pick up the new values. Only then clean up: add `.env` to `.gitignore`, remove it from the repo, and if needed rewrite Git history with a dedicated tool, though that never replaces rotation since the repo may already be cloned or scanned. Finally, check logs for unusual access and enable secret scanning to prevent a repeat.
:::

</details>

<details>
<summary>Q4. Đổi `VITE_API_URL` trên server hosting nhưng app vẫn gọi URL cũ. Vì sao? / You changed `VITE_API_URL` on the host but the app still calls the old URL. Why?</summary>

:::vi
Vì biến môi trường của Vite được thay vào code lúc build, không phải lúc chạy. Bản JS đang được phục vụ vẫn chứa chuỗi URL cũ như một hằng số. Phải chạy build lại và deploy bản mới. Nếu muốn đổi cấu hình mà không build lại, có thể cho frontend tải `/config.json` do server sinh từ biến môi trường lúc khởi động, cho server tiêm cấu hình vào HTML, hoặc gọi API bằng đường dẫn tương đối và để reverse proxy định tuyến.
:::
:::en
Because Vite env variables are substituted into the code at build time, not at runtime. The JS currently being served still contains the old URL as a constant. You need to rebuild and redeploy. To change config without rebuilding, the frontend can fetch a `/config.json` the server generates from its env at startup, the server can inject config into the HTML, or the app can call the API with a relative path and let a reverse proxy route it.
:::

</details>

<details>
<summary>Q5. Vì sao nên validate biến môi trường lúc khởi động? / Why validate environment variables at startup?</summary>

:::vi
Để fail fast. Nếu thiếu `DATABASE_URL` hay `JWT_SECRET` quá ngắn, app nên dừng ngay với thông báo rõ ràng, thay vì khởi động "thành công", qua health check, nhận traffic rồi lỗi khó hiểu khi gặp request đầu tiên dùng tới biến đó, hoặc tệ hơn là chạy với giá trị mặc định không an toàn. Lỗi cấu hình khi đó biến thành deploy thất bại, được phát hiện và rollback ngay. Validate bằng schema như Zod còn chuyển kiểu từ string sang number hay boolean và cho ta một object config có type đầy đủ.
:::
:::en
To fail fast. If `DATABASE_URL` is missing or `JWT_SECRET` is too short, the app should stop immediately with a clear message, rather than start "successfully", pass health checks, take traffic and fail mysteriously on the first request needing the variable, or worse, run with an insecure default. A config error then becomes a failed deploy, caught and rolled back at once. Validating with a schema like Zod also converts strings to numbers or booleans and gives a fully typed config object.
:::

</details>

<details>
<summary>Q6. Đổi biến môi trường trên nền tảng hosting nhưng backend vẫn dùng giá trị cũ. Vì sao? / You changed an env variable on the hosting platform but the backend still uses the old value. Why?</summary>

:::vi
Vì process nhận bản sao danh sách biến môi trường một lần lúc khởi động; sau đó nó độc lập với nơi đã khởi động nó. Process đang chạy không thấy thay đổi cho tới khi được khởi động lại. Nhiều nền tảng tự restart hoặc deploy lại khi đổi biến, nhưng không phải tất cả. Ngoài ra cần kiểm tra thứ tự ưu tiên: nếu code còn nạp file `.env` và file đó lại ghi đè, hoặc giá trị được đọc ở nơi khác, kết quả có thể khác với kỳ vọng. Cách chắc chắn là restart và log tên các biến đã nạp (không log giá trị secret) lúc khởi động.
:::
:::en
Because a process receives a copy of the environment list once, at startup; after that it's independent of whatever started it. The running process doesn't see changes until it's restarted. Many platforms restart or redeploy automatically when a variable changes, but not all. Also check precedence: if the code still loads a `.env` file configured to override, or the value is read somewhere else, the result can differ from what you expect. The reliable approach is to restart and log the names of loaded variables (never secret values) at startup.
:::

</details>

:::vi
## 9. Tóm tắt

- Cấu hình thay đổi theo môi trường thì đưa vào biến môi trường, không hard-code.
- Biến môi trường là bản sao mà process nhận **một lần lúc khởi động** từ process cha; đổi biến thì phải restart. `process.env` chỉ chứa string.
- File `.env` do chính chương trình đọc; theo mặc định không ghi đè biến đã có trong môi trường thật. Vite có thứ tự ưu tiên theo mode và `.local`.
- Backend: đọc một lần, validate, chuyển kiểu, fail fast; không đặt mặc định cho secret.
- Frontend: công cụ build thay thế văn bản lúc build, giá trị nằm nguyên văn trong bundle công khai. Chỉ biến có tiền tố (`VITE_`, `NEXT_PUBLIC_`) mới vào client; không bao giờ chứa secret; đổi phải build lại.
- Muốn một bản build cho nhiều môi trường: đường dẫn tương đối, `/config.json` lúc chạy, hoặc tiêm cấu hình vào HTML; vẫn là dữ liệu công khai.
- Commit `.env.example`, không commit `.env`; lỡ commit secret thì rotate ngay; mỗi môi trường một bộ secret; không log secret.
:::
:::en
## 9. Summary

- Config that varies by environment goes in env variables, not hard-coded.
- Env variables are a copy a process receives **once, at startup** from its parent; changing them requires a restart. `process.env` only holds strings.
- A `.env` file is read by your own program; by default it doesn't override variables already in the real environment. Vite has precedence by mode and `.local`.
- Backend: read once, validate, convert types, fail fast; no defaults for secrets.
- Frontend: build tools substitute text at build time, so values sit verbatim in a public bundle. Only prefixed variables (`VITE_`, `NEXT_PUBLIC_`) reach the client; never secrets; changes need a rebuild.
- For one build across environments: relative paths, a runtime `/config.json`, or config injected into the HTML; still public data.
- Commit `.env.example`, never `.env`; rotate any committed secret immediately; separate secrets per environment; never log secrets.
:::
