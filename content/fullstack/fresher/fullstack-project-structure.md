---
title_vi: Cấu trúc một project fullstack
title_en: Structuring a fullstack project
summary_vi: "Nên tách frontend và backend thành hai repo, gộp vào một repo, hay dùng framework fullstack? Bài này giải thích cơ chế bên dưới: workspace của npm liên kết package thế nào, một lệnh import được resolve ra file nào, request đi qua các lớp route, service, repository ra sao, quy tắc chiều phụ thuộc, và hai process dev nói chuyện với nhau qua proxy."
summary_en: "Should frontend and backend live in two repos, one repo, or a fullstack framework? This article explains the mechanics underneath: how npm workspaces link packages, which file an import actually resolves to, how a request flows through routes, services and repositories, the dependency direction rule, and how the two dev processes talk through a proxy."
tags: fullstack, project-structure, architecture, monorepo, interview
---

:::vi
## 1. Vấn đề: code chạy được nhưng không ai tìm được gì

Một project nhỏ để mọi thứ trong vài file vẫn chạy. Nhưng khi có thêm tính năng, thêm người, các vấn đề lần lượt xuất hiện:

- Không biết logic tính giá nằm ở route, ở component hay ở một file `utils.js` dài 2000 dòng.
- Kiểu dữ liệu `User` được định nghĩa ba lần ở ba chỗ, lệch nhau. Backend đổi `fullName` thành `name`, frontend vẫn đọc `fullName` và hiển thị `undefined`, TypeScript không báo gì vì hai type không liên quan tới nhau.
- Sửa một tính năng phải mở mười thư mục khác nhau.
- Viết test cho một quy tắc nghiệp vụ phải dựng cả server Express và database thật, vì quy tắc đó nằm lẫn trong route handler.
- Người mới mất cả tuần mới dám sửa code.

Cấu trúc project không có một đáp án duy nhất, nhưng có những nguyên tắc chung: **dễ tìm, dễ đoán, ranh giới rõ ràng, chiều phụ thuộc một chiều, và các phần thay đổi cùng nhau thì nằm gần nhau**. Bài này không chỉ đưa ra một cây thư mục mẫu, mà giải thích cơ chế khiến cây đó hoạt động: công cụ liên kết các package ra sao, trình biên dịch tìm file thế nào, và vì sao chia lớp giúp test và sửa code dễ hơn.

Với Fresher, người phỏng vấn muốn thấy bài test về nhà gọn gàng, chạy được bằng vài lệnh, và bạn giải thích được vì sao mỗi thư mục tồn tại.
:::
:::en
## 1. The problem: the code runs, but nobody can find anything

A small project with everything in a few files still works. But as features and people are added, problems show up one after another:

- Nobody knows whether the pricing logic lives in a route, a component, or a 2000-line `utils.js`.
- The `User` type is defined three times in three places, drifting apart. The backend renames `fullName` to `name`, the frontend still reads `fullName` and renders `undefined`, and TypeScript says nothing because the two types are unrelated.
- Changing one feature means opening ten different folders.
- Testing a business rule requires starting an Express server and a real database, because the rule is tangled inside a route handler.
- Newcomers take a week before they dare touch the code.

There's no single right structure, but there are shared principles: **easy to find, predictable, clear boundaries, one-way dependencies, and things that change together live together**. This article doesn't just hand you a sample tree; it explains the mechanics that make the tree work: how tools link packages, how the compiler finds files, and why layering makes code easier to test and change.

For a Fresher, interviewers want a tidy take-home project that runs with a few commands, and an explanation of why each folder exists.
:::

:::vi
## 2. Ba cách tổ chức ở mức repo

**Cách 1: Hai repo riêng (polyrepo)**: `shop-web` và `shop-api`.
- Ưu: tách biệt hoàn toàn, mỗi team có quy trình, quyền truy cập, CI/CD riêng.
- Nhược: chia sẻ type và schema validation khó. Muốn dùng chung phải publish một package lên registry (npm hoặc registry nội bộ), rồi mỗi repo cài một version. Một thay đổi API cần ít nhất hai pull request ở hai repo, và phải deploy theo đúng thứ tự (thường backend trước, giữ tương thích ngược, rồi mới tới frontend).

**Cách 2: Một repo chứa cả hai (monorepo)**: thư mục `apps/web`, `apps/api`, `packages/shared`.
- Ưu: chia sẻ code (type, schema Zod, hằng số) trực tiếp, không cần publish; một pull request đổi cả API và UI, reviewer thấy toàn bộ thay đổi; lint, format, version TypeScript thống nhất.
- Nhược: cần công cụ workspace (npm, pnpm hoặc yarn workspaces, thêm Turborepo hoặc Nx khi lớn); CI phải đủ thông minh để không build lại tất cả mỗi lần. Đi sâu ở bài [monorepo](#/fullstack/middle/monorepo).

**Cách 3: Framework fullstack (Next.js, Remix/React Router, Nuxt, SvelteKit...)**: frontend và backend trong cùng một ứng dụng; route API hoặc server action nằm cạnh trang.
- Ưu: khởi đầu nhanh nhất, ít cấu hình, không lo CORS vì cùng origin, có sẵn SSR.
- Nhược: backend gắn chặt với framework và cách deploy của nó; khi có thêm app mobile, nhiều client khác, hoặc việc nặng như job nền chạy lâu, thường vẫn phải tách một backend riêng. Xem [Next.js fullstack](#/fullstack/middle/nextjs-fullstack).

Sơ đồ dưới đây tóm tắt cách chọn. Câu hỏi quyết định không phải "cái nào hiện đại hơn", mà là **ai sở hữu code, các phần có thay đổi cùng nhau không, và có bao nhiêu client**.

Gợi ý cho bài test và project cá nhân: **monorepo đơn giản với npm workspaces** hoặc **Next.js**. Cả hai đều cho thấy bạn hiểu chuyện chia sẻ type giữa hai phía.
:::
:::en
## 2. Three repo-level layouts

**Option 1: Two separate repos (polyrepo)**: `shop-web` and `shop-api`.
- Pros: fully separated; each team has its own process, permissions and CI/CD.
- Cons: sharing types and validation schemas is awkward. To share code you publish a package to a registry (npm or an internal one), and each repo installs a version. One API change needs at least two pull requests in two repos, deployed in the right order (usually backend first, backward compatible, then frontend).

**Option 2: One repo with both (monorepo)**: folders `apps/web`, `apps/api`, `packages/shared`.
- Pros: share code (types, Zod schemas, constants) directly, no publishing; one pull request changes both API and UI, so the reviewer sees the whole change; consistent lint, formatting and TypeScript version.
- Cons: needs workspace tooling (npm, pnpm or yarn workspaces, plus Turborepo or Nx as it grows); CI must be smart enough not to rebuild everything every time. Covered in depth in [monorepo](#/fullstack/middle/monorepo).

**Option 3: A fullstack framework (Next.js, Remix/React Router, Nuxt, SvelteKit...)**: frontend and backend in one application; API routes or server actions sit next to pages.
- Pros: fastest start, little config, no CORS since it's the same origin, SSR built in.
- Cons: the backend is tied to the framework and its deployment model; once you add a mobile app, more clients, or heavy work such as long-running background jobs, you often still split out a separate backend. See [Next.js fullstack](#/fullstack/middle/nextjs-fullstack).

The diagram below summarizes the choice. The deciding question isn't "which is more modern" but **who owns the code, whether the parts change together, and how many clients there are**.

Suggestion for take-home tests and personal projects: a **simple monorepo with npm workspaces** or **Next.js**. Both show you understand sharing types between the two sides.
:::

```mermaid
flowchart TD
    A{"Same team owns FE and BE?"} -- "No, separate teams and releases" --> P["Polyrepo + published shared package or OpenAPI"]
    A -- "Yes" --> B{"Other clients (mobile) or heavy backend work?"}
    B -- "No, one web app" --> F["Fullstack framework (Next.js, Remix)"]
    B -- "Yes" --> M["Monorepo: apps/web, apps/api, packages/shared"]
    F -- "later grows more clients" --> M
```

:::vi
## 3. Một monorepo mẫu và lý do của từng thư mục

Cây thư mục dưới đây là một cách hợp lý cho ứng dụng React (Vite) + Express. Không phải chuẩn bắt buộc, nhưng mỗi thư mục có lý do tồn tại:

- **`apps/`** chứa những thứ **chạy được** và được deploy: một web app, một API. Mỗi app có `package.json` riêng, dependency riêng.
- **`packages/`** chứa những thứ **được import**, không tự chạy: schema dùng chung, có thể thêm UI kit hay config ESLint dùng chung.
- **`package.json` ở gốc** khai báo `workspaces`, để công cụ biết các thư mục trên là một phần của cùng một project.
- **`.env.example`** liệt kê các biến môi trường cần có (không chứa giá trị thật), **`docker-compose.yml`** dựng Postgres, Redis cho máy local. Hai file này giúp người mới chạy được project mà không phải hỏi ai. Xem thêm [biến môi trường](#/fullstack/fresher/env-config).
:::
:::en
## 3. A sample monorepo and the reason for each folder

The tree below is a reasonable layout for a React (Vite) + Express app. It's not a mandatory standard, but every folder has a reason to exist:

- **`apps/`** holds things that **run** and get deployed: a web app, an API. Each app has its own `package.json` and its own dependencies.
- **`packages/`** holds things that **get imported** and don't run on their own: shared schemas, possibly a shared UI kit or ESLint config.
- **The root `package.json`** declares `workspaces`, so the tooling knows those folders are part of one project.
- **`.env.example`** lists the required environment variables (without real values), and **`docker-compose.yml`** starts Postgres and Redis locally. Together they let a newcomer run the project without asking anyone. See also [environment variables](#/fullstack/fresher/env-config).
:::

```text
shop/
├── package.json              # workspaces: ["apps/*", "packages/*"]
├── .env.example
├── docker-compose.yml        # local Postgres, Redis...
├── apps/
│   ├── api/                  # Express backend
│   │   ├── src/
│   │   │   ├── index.ts          # starts the HTTP server (listen)
│   │   │   ├── app.ts            # builds the Express app (importable in tests)
│   │   │   ├── config.ts         # reads + validates env
│   │   │   ├── middleware/       # auth, error handler, request logging
│   │   │   ├── modules/
│   │   │   │   ├── products/
│   │   │   │   │   ├── products.routes.ts      # HTTP: parse, validate, respond
│   │   │   │   │   ├── products.service.ts     # business rules
│   │   │   │   │   ├── products.repository.ts  # database access
│   │   │   │   │   └── products.test.ts
│   │   │   │   └── orders/
│   │   │   └── db/               # client, migrations, seed
│   │   └── package.json          # "name": "@shop/api"
│   └── web/                  # React (Vite) frontend
│       ├── vite.config.ts        # dev proxy /api -> api server
│       ├── src/
│       │   ├── main.tsx
│       │   ├── app/              # router, providers, layout
│       │   ├── features/
│       │   │   ├── products/
│       │   │   │   ├── api.ts            # calls to /api/products
│       │   │   │   ├── useProducts.ts    # data hook (loading, error, data)
│       │   │   │   ├── ProductList.tsx   # presentational
│       │   │   │   └── ProductForm.tsx
│       │   │   └── cart/
│       │   ├── components/ui/    # generic Button, Modal, Input
│       │   └── lib/              # http client, formatters
│       └── package.json          # "name": "@shop/web"
└── packages/
    └── shared/               # code used by BOTH sides
        ├── src/
        │   ├── schemas/product.ts    # Zod schemas -> validation + types
        │   └── index.ts
        └── package.json          # "name": "@shop/shared"
```

:::vi
## 4. Cơ chế workspace: `import '@shop/shared'` tìm ra file nào?

Đây là phần nhiều người dùng monorepo mà không hiểu. Khi `apps/api` viết `import { CreateProductSchema } from '@shop/shared'`, không có gì được tải từ internet. Chuyện xảy ra như sau:

1. **Khai báo workspace.** File `package.json` ở gốc có `"workspaces": ["apps/*", "packages/*"]`. Mỗi thư mục khớp mẫu này có `package.json` riêng với một `name`, ví dụ `@shop/shared`.
2. **`npm install` ở gốc.** npm đọc tất cả workspace, gom dependency của mọi app lại, cài phần lớn vào một `node_modules` chung ở gốc (gọi là hoisting, kéo lên), và với mỗi workspace nó tạo một **symlink** (liên kết tượng trưng): `node_modules/@shop/shared` trỏ tới `packages/shared`. Chỉ có **một** bản code thật; sửa `packages/shared` là mọi app thấy ngay, không cần cài lại.
3. **Khai báo phụ thuộc.** `apps/api/package.json` liệt kê `"@shop/shared"` trong `dependencies`. Việc này cho công cụ biết thứ tự build và giúp người đọc biết app dùng gì. Với npm, version của package workspace có thể ghi `"*"`; pnpm dùng cú pháp `"workspace:*"`.
4. **Resolve lúc chạy hoặc lúc bundle.** Gặp một tên trần (bare specifier) như `@shop/shared`, thuật toán resolve kiểu Node tìm `node_modules/@shop/shared` trong thư mục hiện tại, không có thì lên thư mục cha, cứ thế tới gốc. Ở gốc nó gặp symlink và đi theo tới `packages/shared`.
5. **Chọn file đầu vào.** Trong `packages/shared/package.json`, trường `exports` (nếu có) hoặc `main` cho biết file nào được import. Đây là chỗ quyết định app nhận **source TypeScript** hay **code đã build**.
6. **TypeScript kiểm tra type.** TypeScript cũng resolve theo cùng cách để tìm file khai báo type (`types` hoặc file `.ts` được trỏ tới). Nhờ vậy, khi bạn đổi schema trong `shared`, cả API lẫn web báo lỗi biên dịch ngay ở chỗ dùng sai.

Bảng dưới theo dõi các bước resolve cho `import ... from '@shop/shared'` viết trong `apps/api/src/modules/products/products.routes.ts`:
:::
:::en
## 4. How workspaces work: which file does `import '@shop/shared'` find?

This is the part many people use without understanding. When `apps/api` writes `import { CreateProductSchema } from '@shop/shared'`, nothing is downloaded from the internet. Here's what happens:

1. **Declaring workspaces.** The root `package.json` has `"workspaces": ["apps/*", "packages/*"]`. Every folder matching those patterns has its own `package.json` with a `name`, e.g. `@shop/shared`.
2. **`npm install` at the root.** npm reads all workspaces, collects every app's dependencies, installs most of them into one shared `node_modules` at the root (called hoisting), and for each workspace it creates a **symlink**: `node_modules/@shop/shared` points to `packages/shared`. There's only **one** real copy of the code; edit `packages/shared` and every app sees it immediately, no reinstall.
3. **Declaring the dependency.** `apps/api/package.json` lists `"@shop/shared"` under `dependencies`. That tells the tooling the build order and tells readers what the app uses. With npm the version of a workspace package can be `"*"`; pnpm uses the `"workspace:*"` syntax.
4. **Resolving at run or bundle time.** For a bare specifier like `@shop/shared`, Node-style resolution looks for `node_modules/@shop/shared` in the current directory, then the parent, and so on up to the root. At the root it finds the symlink and follows it to `packages/shared`.
5. **Choosing the entry file.** In `packages/shared/package.json`, the `exports` field (if present) or `main` says which file is imported. This is where you decide whether apps receive **TypeScript source** or **built code**.
6. **TypeScript checks types.** TypeScript resolves the same way to find the type declarations (`types`, or the `.ts` file pointed to). So when you change a schema in `shared`, both the API and the web app report compile errors exactly where they misuse it.

The table below traces resolution for `import ... from '@shop/shared'` written in `apps/api/src/modules/products/products.routes.ts`:
:::

| Bước / Step | Thư mục đang tìm / Looking in | Kết quả / Result |
|---|---|---|
| 1 | `apps/api/src/modules/products/node_modules` | không có / not found |
| 2 | `apps/api/src/modules/node_modules`, `apps/api/src/node_modules` | không có / not found |
| 3 | `apps/api/node_modules/@shop/shared` | không có (đã hoist) / not found (hoisted) |
| 4 | `node_modules/@shop/shared` (gốc / root) | symlink → `packages/shared` |
| 5 | `packages/shared/package.json` → `exports` | `./src/index.ts` hoặc / or `./dist/index.js` |

```mermaid
flowchart LR
    R["root package.json: workspaces"] --> I["npm install at root"]
    I --> NM["root node_modules"]
    NM --> L["@shop/shared (symlink)"]
    L --> S["packages/shared"]
    API["apps/api: import @shop/shared"] -- "walk up to node_modules" --> L
    WEB["apps/web: import @shop/shared"] -- "walk up to node_modules" --> L
    S -- "exports field picks entry file" --> E["src/index.ts or dist/index.js"]
```

:::vi
**Source hay bản build?** Có hai cách phổ biến cho package `shared`:

- **Trỏ thẳng vào source** (`"exports": "./src/index.ts"`). Vite đọc được TypeScript và tự biên dịch, nên frontend dùng được ngay. Phía API cần chạy bằng một công cụ biên dịch TypeScript lúc chạy (ví dụ `tsx`) hoặc có bước build gộp cả `shared`. Ưu điểm: không có bước build riêng cho `shared`, sửa là thấy. Nhược điểm: mọi app phải biết xử lý TypeScript.
- **Build ra `dist/`** (`"exports": "./dist/index.js"`, `"types": "./dist/index.d.ts"`). `shared` được biên dịch thành JavaScript cùng file `.d.ts`, app nào cũng dùng được như một package bình thường. Nhược điểm: phải nhớ build `shared` trước app (công cụ như Turborepo lo thứ tự này dựa trên dependency khai báo ở bước 3), và khi dev cần chạy chế độ watch.

Với bài test nhỏ, trỏ vào source là đủ và đơn giản hơn. Hành vi chính xác của việc chạy TypeScript trực tiếp phụ thuộc công cụ và version Node bạn dùng, nên hãy ghi rõ lệnh chạy trong README.

**Vì sao `shared` không được import code chỉ chạy ở một phía?** Khi Vite bundle frontend, nó đi theo mọi lệnh `import` bắt đầu từ `main.tsx`. Nếu `shared/index.ts` import Prisma hay `node:fs`, Vite sẽ cố đưa chúng vào bundle trình duyệt: hoặc build lỗi vì module Node không tồn tại trong trình duyệt, hoặc bundle phình to. Ngược lại, nếu `shared` dùng `window`, API sẽ crash lúc chạy. Quy tắc: `shared` chỉ chứa code **thuần** (schema, type, hằng số, hàm tính toán không đụng I/O).
:::
:::en
**Source or built output?** There are two common setups for the `shared` package:

- **Point straight at source** (`"exports": "./src/index.ts"`). Vite understands TypeScript and compiles it itself, so the frontend works immediately. The API side needs a runtime TypeScript runner (e.g. `tsx`) or a build step that bundles `shared` in. Pro: no separate build step for `shared`, edits show up instantly. Con: every app must be able to handle TypeScript.
- **Build to `dist/`** (`"exports": "./dist/index.js"`, `"types": "./dist/index.d.ts"`). `shared` is compiled to JavaScript plus `.d.ts` files, so any app can consume it like a normal package. Con: you must build `shared` before the apps (tools like Turborepo handle that order from the dependencies declared in step 3), and during development you need watch mode.

For a small take-home, pointing at source is enough and simpler. Exactly how running TypeScript directly behaves depends on your tool and Node version, so write the run commands clearly in the README.

**Why must `shared` never import side-specific code?** When Vite bundles the frontend it follows every `import` starting from `main.tsx`. If `shared/index.ts` imports Prisma or `node:fs`, Vite tries to put them in the browser bundle: either the build fails because Node modules don't exist in the browser, or the bundle bloats. Conversely, if `shared` uses `window`, the API crashes at runtime. Rule: `shared` contains only **pure** code (schemas, types, constants, computation that does no I/O).
:::

```json
{
  "name": "shop",
  "private": true,
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "dev": "npm run dev --workspaces --if-present",
    "build": "npm run build --workspaces --if-present",
    "test": "npm run test --workspaces --if-present"
  }
}
```

```ts
// packages/shared/src/schemas/product.ts  (pure: no fs, no db, no window)
import { z } from 'zod'

export const CreateProductSchema = z.object({
  name: z.string().trim().min(1).max(120),
  priceCents: z.number().int().nonnegative(),
})
export type CreateProductInput = z.infer<typeof CreateProductSchema>

export type Product = CreateProductInput & { id: string; createdAt: string }
```

:::vi
## 5. Chia theo tính năng hay theo loại file

Bên trong mỗi app có hai trường phái:

**Theo loại kỹ thuật (by type/layer)**: `controllers/`, `services/`, `models/`, `components/`, `hooks/`.
- Dễ hiểu với project nhỏ, giống các tutorial.
- Khi lớn, một tính năng bị rải khắp nơi: sửa "đơn hàng" phải mở `controllers/order`, `services/order`, `models/order`...

**Theo tính năng (by feature/module)**: `modules/products/`, `features/cart/`, mỗi thư mục chứa mọi thứ của tính năng đó.
- Các file thay đổi cùng nhau nằm cùng nhau; xóa một tính năng là xóa một thư mục.
- Dễ chia việc cho nhiều người, ít conflict khi merge vì mỗi người làm trong thư mục của mình.
- Cần kỷ luật để module không import lung tung vào ruột của nhau.

Hãy thử đo bằng một thay đổi cụ thể: "thêm trường `discountPercent` cho sản phẩm". Bảng dưới so sánh số chỗ phải chạm tới.
:::
:::en
## 5. Organizing by feature or by file type

Inside each app there are two schools:

**By technical type/layer**: `controllers/`, `services/`, `models/`, `components/`, `hooks/`.
- Easy to grasp in small projects; matches most tutorials.
- As it grows, one feature is scattered everywhere: changing "orders" means opening `controllers/order`, `services/order`, `models/order`...

**By feature/module**: `modules/products/`, `features/cart/`, each folder holding everything for that feature.
- Files that change together live together; deleting a feature means deleting a folder.
- Easy to split work across people, with fewer merge conflicts since each person works in their own folder.
- Requires discipline so modules don't import each other's internals.

Let's measure with a concrete change: "add a `discountPercent` field to products". The table compares how many places you touch.
:::

| Chỗ phải sửa / Place to change | Theo loại file / By type | Theo tính năng / By feature |
|---|---|---|
| Schema dùng chung / Shared schema | `packages/shared/schemas/product.ts` | `packages/shared/schemas/product.ts` |
| Migration DB | `db/migrations/` | `db/migrations/` |
| Truy cập DB / DB access | `repositories/product.repository.ts` | `modules/products/products.repository.ts` |
| Nghiệp vụ / Business rule | `services/product.service.ts` | `modules/products/products.service.ts` |
| Form + list UI | `components/ProductForm.tsx`, `components/ProductList.tsx` | `features/products/ProductForm.tsx`, `ProductList.tsx` |
| Thư mục phải mở / Folders opened | 5–6 nơi rải rác / scattered | 2 thư mục tính năng + shared + migration / 2 feature folders + shared + migration |

:::vi
Số file gần như bằng nhau, khác biệt nằm ở **khoảng cách** giữa chúng. Theo tính năng, mọi thứ của "products" nằm trong một chỗ, reviewer nhìn diff là hiểu phạm vi. Thực tế thường **kết hợp**: cấp trên chia theo tính năng, bên trong mỗi tính năng chia theo lớp (routes → service → repository). Code dùng chung thật sự (UI kit, http client, middleware) để ở thư mục chung như `components/ui`, `lib`, `middleware`.

Một quy tắc giữ ranh giới module: mỗi module chỉ cho bên ngoài dùng những gì nó chủ động export (ví dụ qua `index.ts` hoặc qua service). Module `orders` cần thông tin sản phẩm thì gọi `productsService.getById()`, không import thẳng `products.repository.ts` rồi tự query. Nếu không, khi `products` đổi cách lưu dữ liệu, `orders` vỡ theo mà không ai ngờ.
:::
:::en
The file count is nearly the same; the difference is the **distance** between files. By feature, everything about "products" sits in one place and a reviewer understands the scope from the diff. In practice we usually **combine** them: split by feature at the top, by layer inside each feature (routes → service → repository). Truly shared code (UI kit, HTTP client, middleware) goes in shared folders such as `components/ui`, `lib`, `middleware`.

A rule that keeps module boundaries intact: each module exposes only what it deliberately exports (e.g. through `index.ts` or its service). If `orders` needs product data it calls `productsService.getById()`; it doesn't import `products.repository.ts` and query directly. Otherwise, when `products` changes how it stores data, `orders` breaks unexpectedly.
:::

:::vi
## 6. Bên trong backend: một request đi qua các lớp thế nào

Chia lớp ở backend nghĩa là mỗi lớp chỉ có một trách nhiệm và chỉ biết lớp ngay dưới nó. Hãy theo một request `POST /api/products` với body `{"name":"  Áo thun ","priceCents":150000}`:

1. **`index.ts`** đã gọi `app.listen(3000)` lúc khởi động. Node nhận kết nối TCP, Express parse dòng request và header.
2. **Middleware chung** trong `app.ts` chạy theo thứ tự đăng ký: ghi log request, parse JSON body (`express.json()`), xác thực người dùng. Mỗi middleware gọi `next()` để chuyển tiếp.
3. **Route** (`products.routes.ts`) là lớp duy nhất biết `req`/`res`. Nó lấy `req.body`, validate bằng `CreateProductSchema.safeParse`. Zod vừa kiểm tra vừa **biến đổi**: `name` được `trim()` thành `"Áo thun"`. Không hợp lệ thì trả 400 ngay, không đi tiếp xuống dưới.
4. **Service** (`products.service.ts`) nhận một object đã sạch, kiểu `CreateProductInput`. Nó áp dụng quy tắc nghiệp vụ, ví dụ "tên sản phẩm không được trùng". Service không biết HTTP: nó không trả status code mà **ném lỗi có ý nghĩa** như `ConflictError`.
5. **Repository** (`products.repository.ts`) chuyển yêu cầu thành SQL hoặc lời gọi ORM, chạy trên database, và trả về object thuần.
6. **Đi ngược lên.** Service trả sản phẩm mới cho route; route chọn status `201` và gửi JSON. Nếu service ném `ConflictError`, lỗi đi tới **error middleware** ở cuối chuỗi, nơi duy nhất chuyển loại lỗi thành status code (409) và định dạng body lỗi. Xem [xử lý lỗi xuyên suốt](#/fullstack/junior/error-handling-e2e).

Trạng thái dữ liệu qua từng lớp:
:::
:::en
## 6. Inside the backend: how a request flows through the layers

Layering the backend means each layer has one responsibility and only knows the layer directly below it. Follow a `POST /api/products` request with body `{"name":"  Áo thun ","priceCents":150000}`:

1. **`index.ts`** called `app.listen(3000)` at startup. Node accepts the TCP connection, and Express parses the request line and headers.
2. **Global middleware** in `app.ts` runs in registration order: request logging, JSON body parsing (`express.json()`), authentication. Each middleware calls `next()` to pass control on.
3. **The route** (`products.routes.ts`) is the only layer that knows `req`/`res`. It takes `req.body` and validates it with `CreateProductSchema.safeParse`. Zod both checks and **transforms**: `name` is trimmed to `"Áo thun"`. If invalid, it returns 400 right away and nothing below runs.
4. **The service** (`products.service.ts`) receives a clean `CreateProductInput` object. It applies business rules, e.g. "product names must be unique". The service knows nothing about HTTP: it doesn't return status codes, it **throws meaningful errors** like `ConflictError`.
5. **The repository** (`products.repository.ts`) turns the request into SQL or an ORM call, runs it against the database, and returns plain objects.
6. **Back up the stack.** The service returns the new product to the route; the route picks status `201` and sends JSON. If the service throws `ConflictError`, the error travels to the **error middleware** at the end of the chain, the only place that maps error types to status codes (409) and formats the error body. See [error handling end to end](#/fullstack/junior/error-handling-e2e).

The state of the data at each layer:
:::

| Lớp / Layer | Nhận vào / Receives | Trả ra / Returns | Biết về / Knows about |
|---|---|---|---|
| Middleware | raw HTTP bytes | `req.body` = `{"name":"  Áo thun ","priceCents":150000}` (chưa tin / untrusted) | HTTP |
| Route | `req.body` (unknown) | gọi service với / calls service with `{name:"Áo thun", priceCents:150000}` | HTTP, schema |
| Service | `CreateProductInput` | `Product` hoặc ném / or throws `ConflictError` | business rules |
| Repository | `CreateProductInput` | row → `{id, name, priceCents, createdAt}` | SQL / ORM |
| Error middleware | `ConflictError` | `409 {"error":{"code":"CONFLICT"}}` | HTTP, error types |

```mermaid
sequenceDiagram
    participant C as Client
    participant M as Middleware
    participant R as Route
    participant S as Service
    participant D as Repository
    participant DB as Postgres
    C->>M: POST /api/products
    M->>R: req with parsed JSON body
    R->>R: CreateProductSchema.safeParse, trim name
    R->>S: create(input)
    S->>D: findByName(name)
    D->>DB: SELECT ... WHERE name = $1
    DB-->>D: no rows
    S->>D: insert(input)
    D->>DB: INSERT ... RETURNING *
    DB-->>D: new row
    D-->>S: Product
    S-->>R: Product
    R-->>C: 201 Created with JSON
```

```ts
// apps/api/src/modules/products/products.routes.ts  (HTTP only)
import { Router } from 'express'
import { CreateProductSchema } from '@shop/shared'
import { productsService } from './products.service'

export const productsRouter = Router()

productsRouter.post('/', async (req, res, next) => {
  const parsed = CreateProductSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: { code: 'VALIDATION', issues: parsed.error.issues } })
  }
  try {
    const product = await productsService.create(parsed.data)
    res.status(201).json(product)
  } catch (err) {
    next(err) // the error middleware maps ConflictError -> 409
  }
})

// apps/api/src/modules/products/products.service.ts  (no req/res here)
import type { CreateProductInput } from '@shop/shared'
import { productsRepository } from './products.repository'
import { ConflictError } from '../../errors'

export const productsService = {
  async create(input: CreateProductInput) {
    const existing = await productsRepository.findByName(input.name)
    if (existing) throw new ConflictError('Product name already exists')
    return productsRepository.insert(input)
  },
}

// apps/api/src/app.ts builds the app, index.ts only calls listen
// so tests can do: request(app).post('/api/products')... without a real port
```

:::vi
**Vì sao phải tách như vậy?**

- **Test được từng phần.** Service không phụ thuộc Express, nên unit test chỉ cần thay repository bằng một bản giả (fake) trả dữ liệu cố định, không cần server hay database. Route test được bằng `supertest` nhờ `app.ts` tách khỏi `index.ts`: test import `app` mà không mở port thật.
- **Tái sử dụng.** Cùng `productsService.create` có thể được gọi từ một job nền nhập sản phẩm từ file CSV. Nếu logic nằm trong route handler, job phải giả lập `req`/`res`, rất gượng.
- **Đổi một lớp không lan sang lớp khác.** Đổi từ query SQL viết tay sang ORM chỉ chạm repository. Đổi từ REST sang GraphQL chỉ chạm lớp route.

**Quy tắc chiều phụ thuộc:** route → service → repository, không bao giờ ngược lại. Repository không import service, service không import Express. Chiều một chiều giúp tránh import vòng (A import B, B import A), một lỗi trong Node có thể khiến một module nhận được object rỗng do module kia chưa chạy xong lúc bị import. Chi tiết về các lớp ở [kiến trúc phân lớp](#/backend/junior/layered-architecture) và [MVC](#/backend/fresher/mvc).
:::
:::en
**Why split it this way?**

- **Each part is testable.** The service doesn't depend on Express, so a unit test only needs to swap the repository for a fake returning fixed data: no server, no database. Routes can be tested with `supertest` because `app.ts` is separate from `index.ts`: the test imports `app` without opening a real port.
- **Reuse.** The same `productsService.create` can be called from a background job importing products from a CSV file. If the logic lived in the route handler, the job would have to fake `req`/`res`, which is awkward.
- **Changing one layer doesn't ripple.** Switching from hand-written SQL to an ORM only touches the repository. Switching from REST to GraphQL only touches the route layer.

**The dependency direction rule:** route → service → repository, never the other way. Repositories don't import services; services don't import Express. One-way dependencies prevent circular imports (A imports B, B imports A), which in Node can hand a module an empty object because the other module hadn't finished running when it was imported. More on layers in [layered architecture](#/backend/junior/layered-architecture) and [MVC](#/backend/fresher/mvc).
:::

:::vi
## 7. Bên trong frontend: tách dữ liệu khỏi hiển thị

Frontend cũng có các lớp tương tự, chỉ khác tên:

1. **`lib/http.ts`**: một http client duy nhất. Nó ghép base URL, gắn header chung, parse JSON, và chuyển response lỗi thành một đối tượng lỗi thống nhất. Không component nào gọi `fetch` với URL viết cứng.
2. **`features/products/api.ts`**: các hàm như `createProduct(input: CreateProductInput)`. Đây là nơi duy nhất biết đường dẫn `/api/products`. Kiểu tham số lấy từ `@shop/shared`, nên nếu backend đổi schema, chỗ gọi sai báo lỗi biên dịch.
3. **`useProducts.ts`**: hook quản lý trạng thái tải: `loading`, `error`, `data`. Có thể dùng thư viện như TanStack Query để có cache và retry.
4. **`ProductList.tsx`**, **`ProductForm.tsx`**: component hiển thị, chỉ nhận props và gọi callback. Chúng không biết dữ liệu đến từ đâu, nên dễ tái sử dụng, dễ test và dễ dựng trong Storybook.

Lợi ích giống hệt backend: đổi API (thêm header, đổi base URL) chỉ sửa một chỗ; component test được mà không cần mock mạng.
:::
:::en
## 7. Inside the frontend: separating data from presentation

The frontend has similar layers under different names:

1. **`lib/http.ts`**: a single HTTP client. It joins the base URL, attaches common headers, parses JSON, and turns error responses into one consistent error object. No component calls `fetch` with a hard-coded URL.
2. **`features/products/api.ts`**: functions like `createProduct(input: CreateProductInput)`. It's the only place that knows the `/api/products` path. The parameter type comes from `@shop/shared`, so if the backend changes the schema, wrong call sites fail to compile.
3. **`useProducts.ts`**: a hook managing load state: `loading`, `error`, `data`. A library like TanStack Query adds caching and retries.
4. **`ProductList.tsx`**, **`ProductForm.tsx`**: presentational components that only receive props and call callbacks. They don't know where data comes from, so they're easy to reuse, test and render in Storybook.

The benefit mirrors the backend: changing the API (adding a header, changing the base URL) means editing one place; components can be tested without mocking the network.
:::

```ts
// apps/web/src/lib/http.ts
export async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, body?.error)
  return body as T
}

export class ApiError extends Error {
  constructor(public status: number, public detail: unknown) {
    super(`API error ${status}`)
  }
}

// apps/web/src/features/products/api.ts
import type { CreateProductInput, Product } from '@shop/shared'
import { http } from '../../lib/http'

export const createProduct = (input: CreateProductInput) =>
  http<Product>('/products', { method: 'POST', body: JSON.stringify(input) })
```

:::vi
## 8. Chạy dev: hai process và một proxy

Khi dev monorepo React + Express, máy bạn chạy **hai process**: Vite dev server (ví dụ cổng 5173) phục vụ frontend, và API (ví dụ cổng 3000). Trình duyệt mở `http://localhost:5173`. Nếu frontend gọi thẳng `http://localhost:3000/api/products`, đó là **khác origin** (khác cổng), trình duyệt sẽ áp dụng CORS (xem [CORS](#/fullstack/fresher/cors)).

Cách gọn hơn là dùng **proxy của Vite**:

1. Code frontend gọi đường dẫn tương đối `/api/products`, nên trình duyệt gửi tới chính origin của trang: `localhost:5173`.
2. Vite dev server thấy đường dẫn khớp `/api` trong cấu hình `server.proxy`, nên **chính nó** (một process Node, không phải trình duyệt) chuyển tiếp request tới `localhost:3000`.
3. API trả response cho Vite, Vite trả lại cho trình duyệt. Trình duyệt chỉ thấy một origin duy nhất, nên không có kiểm tra CORS nào.
4. Lên production, ta tái tạo cùng bố cục: reverse proxy (Nginx) hoặc nền tảng hosting định tuyến `/api` tới API và phần còn lại tới file tĩnh. Code frontend không phải đổi gì vì vẫn dùng đường dẫn tương đối.

Đây là ví dụ rõ nhất cho thấy cấu trúc project và cách deploy liên quan nhau. Xem thêm [deploy lần đầu](#/fullstack/junior/deploy-basics).
:::
:::en
## 8. Running dev: two processes and a proxy

When developing a React + Express monorepo your machine runs **two processes**: the Vite dev server (e.g. port 5173) serving the frontend, and the API (e.g. port 3000). The browser opens `http://localhost:5173`. If the frontend calls `http://localhost:3000/api/products` directly, that's a **different origin** (different port), so the browser applies CORS (see [CORS](#/fullstack/fresher/cors)).

The tidier approach is **Vite's proxy**:

1. Frontend code calls the relative path `/api/products`, so the browser sends it to the page's own origin: `localhost:5173`.
2. The Vite dev server sees the path matches `/api` in its `server.proxy` config, so **it** (a Node process, not the browser) forwards the request to `localhost:3000`.
3. The API responds to Vite, and Vite returns it to the browser. The browser only ever sees one origin, so no CORS check happens.
4. In production we recreate the same layout: a reverse proxy (Nginx) or the hosting platform routes `/api` to the API and everything else to the static files. The frontend code doesn't change because it still uses relative paths.

This is the clearest example of how project structure and deployment are connected. See also [deploying for the first time](#/fullstack/junior/deploy-basics).
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant V as "Vite dev server :5173"
    participant A as "Express API :3000"
    B->>V: GET / (index.html, JS modules)
    V-->>B: HTML and compiled TSX
    B->>V: POST /api/products (same origin)
    V->>A: forward POST /api/products
    A-->>V: 201 JSON
    V-->>B: 201 JSON, no CORS check needed
```

```ts
// apps/web/vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000', // dev only: Vite forwards, the browser sees one origin
    },
  },
})
```

:::vi
## 9. Thực tế

- **Tách `app.ts` khỏi `index.ts`**: `app.ts` tạo app Express, `index.ts` mới gọi `listen`. Test import `app` mà không mở port thật.
- **Một nguồn sự thật cho kiểu dữ liệu**: schema dùng chung trong `packages/shared`, hoặc sinh type từ OpenAPI (xem [hợp đồng API](#/fullstack/junior/api-contract) và [validate hai phía](#/fullstack/junior/shared-validation)). Không định nghĩa tay cùng một type ở hai nơi.
- **`config.ts` đọc và validate env một lần lúc khởi động**: thiếu biến thì crash ngay với thông báo rõ ràng, thay vì lỗi khó hiểu giữa chừng. Phần còn lại của app import `config`, không đọc `process.env` rải rác.
- **README** nêu cách chạy project trong vài lệnh: cài đặt, tạo `.env` từ `.env.example`, chạy database bằng Docker Compose, chạy migration, chạy dev. Đây là thứ người chấm bài test đọc đầu tiên.
- **Script nhất quán**: `dev`, `build`, `test`, `lint` giống nhau ở mọi app, để lệnh ở gốc chạy được cho tất cả.
- **Migration và seed nằm trong repo**, chạy bằng lệnh, không sửa schema database bằng tay. Lịch sử schema được review như code.
- **Đừng thiết kế quá sớm**: project nhỏ không cần Clean Architecture đầy đủ hay mười package. Bắt đầu với routes, service, repository ở mức thư mục; tách thêm khi thấy đau, ví dụ khi một file vượt vài trăm dòng hoặc hai người liên tục conflict ở cùng chỗ.
:::
:::en
## 9. In practice

- **Split `app.ts` from `index.ts`**: `app.ts` builds the Express app; `index.ts` calls `listen`. Tests import `app` without opening a real port.
- **One source of truth for types**: shared schemas in `packages/shared`, or types generated from OpenAPI (see [API contracts](#/fullstack/junior/api-contract) and [shared validation](#/fullstack/junior/shared-validation)). Never hand-write the same type in two places.
- **`config.ts` reads and validates env once at startup**: a missing variable crashes immediately with a clear message, instead of a confusing failure later. The rest of the app imports `config` rather than reading `process.env` everywhere.
- **A README** that explains how to run the project in a few commands: install, create `.env` from `.env.example`, start the database with Docker Compose, run migrations, run dev. That's the first thing a take-home reviewer reads.
- **Consistent scripts**: `dev`, `build`, `test`, `lint` behave the same in every app, so root-level commands work for all of them.
- **Migrations and seeds live in the repo** and run via commands; never edit the database schema by hand. Schema history gets reviewed like code.
- **Don't over-design early**: a small project doesn't need full Clean Architecture or ten packages. Start with routes, service and repository as folders; split further when it hurts, e.g. when a file passes a few hundred lines or two people keep conflicting in the same spot.
:::

:::vi
## 10. Lỗi hay gặp

- **Thư mục `utils/` hay `helpers/` thành bãi rác** chứa mọi thứ không biết để đâu. Hàm chỉ một tính năng dùng thì để trong tính năng đó.
- **Route handler dài vài trăm dòng** chứa cả validate, nghiệp vụ, SQL và gửi email. Không test được nếu không dựng cả hệ thống.
- **Component React gọi `fetch` trực tiếp** với URL viết cứng ở khắp nơi; đổi base URL phải sửa hàng chục file.
- **Copy type giữa frontend và backend bằng tay**, rồi lệch nhau mà compiler không phát hiện.
- **`shared` import code server** (ORM, `fs`) làm build frontend lỗi hoặc bundle phình to.
- **Import vòng tròn** giữa các module, hoặc module này import ruột module kia.
- **Commit `node_modules`, `dist`, `.env`.** Hãy có `.gitignore` từ commit đầu tiên.
- **Mỗi app tự `npm install` riêng** trong monorepo thay vì cài ở gốc, tạo nhiều `node_modules` và lock file lệch nhau.
:::
:::en
## 10. Common mistakes

- **A `utils/` or `helpers/` folder becoming a dumping ground** for everything without a home. A function used by one feature belongs in that feature.
- **Route handlers hundreds of lines long** containing validation, business logic, SQL and email sending. Untestable without standing up the whole system.
- **React components calling `fetch` directly** with hard-coded URLs everywhere; changing the base URL means editing dozens of files.
- **Copying types between frontend and backend by hand**, then letting them drift without the compiler noticing.
- **`shared` importing server code** (ORM, `fs`), breaking the frontend build or bloating the bundle.
- **Circular imports** between modules, or one module importing another's internals.
- **Committing `node_modules`, `dist`, `.env`.** Have a `.gitignore` from the very first commit.
- **Running `npm install` separately in each app** of a monorepo instead of at the root, producing multiple `node_modules` folders and drifting lock files.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Bạn tổ chức thư mục cho project fullstack thế nào? / How do you structure a fullstack project's folders?</summary>

:::vi
Với project vừa và nhỏ, tôi dùng một monorepo có `apps/web`, `apps/api` và `packages/shared` chứa schema và type dùng chung. Trong backend, tôi chia theo module tính năng như `products`, `orders`; mỗi module có routes (chỉ lo HTTP), service (nghiệp vụ) và repository (database), phụ thuộc một chiều từ trên xuống. Trong frontend, tôi chia theo `features`, mỗi feature có phần gọi API, hook dữ liệu và component hiển thị, còn UI dùng chung để ở `components/ui`. Lý do là các file thay đổi cùng nhau nằm gần nhau, mỗi lớp test được riêng, và type giữa hai phía có một nguồn sự thật.
:::
:::en
For small to medium projects I use a monorepo with `apps/web`, `apps/api` and `packages/shared` for shared schemas and types. In the backend I split by feature module, like `products` and `orders`; each has routes (HTTP only), a service (business rules) and a repository (database), with dependencies pointing one way, downward. In the frontend I split by `features`, each with API calls, a data hook and presentational components, and generic UI lives in `components/ui`. The reasoning: files that change together live together, each layer is testable on its own, and types have a single source of truth.
:::

</details>

<details>
<summary>Q2. Monorepo và polyrepo, chọn cái nào? / Monorepo or polyrepo, which do you choose?</summary>

:::vi
Monorepo hợp khi frontend và backend do cùng một team làm và thay đổi cùng nhau: chia sẻ type trực tiếp qua workspace mà không cần publish, một PR đổi cả hai phía, công cụ thống nhất. Polyrepo hợp khi các phần do team khác nhau sở hữu, chu kỳ phát hành độc lập, hoặc cần phân quyền truy cập riêng. Monorepo lớn cần công cụ build và CI biết chỉ build phần bị ảnh hưởng; polyrepo phải giải quyết việc publish package dùng chung và phối hợp version, thứ tự deploy giữa các repo.
:::
:::en
A monorepo fits when one team owns frontend and backend and they change together: types are shared directly through workspaces without publishing, one PR changes both sides, tooling is unified. A polyrepo fits when different teams own the parts, release cycles are independent, or access must be separated. Large monorepos need build and CI tooling that only rebuilds what's affected; polyrepos must handle publishing shared packages and coordinating versions and deploy order across repos.
:::

</details>

<details>
<summary>Q3. Vì sao tách route, service và repository? / Why separate routes, services and repositories?</summary>

:::vi
Mỗi lớp có một trách nhiệm. Route xử lý HTTP: đọc request, validate, chọn status code. Service chứa nghiệp vụ và không phụ thuộc Express, nên unit test được bằng cách thay repository bằng bản giả, và tái sử dụng được từ job nền hay CLI. Repository gói việc truy cập database, nên đổi ORM hay tối ưu query không ảnh hưởng nghiệp vụ. Phụ thuộc chỉ đi một chiều route → service → repository, tránh import vòng. Project rất nhỏ có thể gộp, nhưng tách ở mức thư mục từ đầu thì rẻ.
:::
:::en
Each layer has one responsibility. Routes handle HTTP: read the request, validate, choose the status code. The service holds business logic and doesn't depend on Express, so it can be unit-tested by swapping the repository for a fake, and reused from a background job or CLI. The repository wraps database access, so changing the ORM or optimizing queries doesn't touch business logic. Dependencies go one way, route → service → repository, which avoids circular imports. A tiny project can merge them, but splitting into folders from the start is cheap.
:::

</details>

<details>
<summary>Q4. Trong monorepo, `import '@shop/shared'` hoạt động thế nào? / In a monorepo, how does `import '@shop/shared'` work?</summary>

:::vi
Package `packages/shared` có `name` là `@shop/shared`, và `package.json` gốc khai báo nó là một workspace. Khi chạy `npm install` ở gốc, npm tạo symlink `node_modules/@shop/shared` trỏ tới `packages/shared`. Lúc import, thuật toán resolve đi ngược lên các thư mục cha tìm `node_modules`, gặp symlink đó, rồi đọc `exports` hoặc `main` trong `package.json` của `shared` để biết file đầu vào. TypeScript resolve tương tự để lấy type, nên đổi schema là cả hai app báo lỗi biên dịch. Vì chỉ có một bản code thật, sửa `shared` là mọi app thấy ngay, không cần publish.
:::
:::en
`packages/shared` has the `name` `@shop/shared`, and the root `package.json` declares it as a workspace. Running `npm install` at the root makes npm create a symlink `node_modules/@shop/shared` pointing to `packages/shared`. On import, resolution walks up parent directories looking for `node_modules`, finds the symlink, then reads `exports` or `main` in `shared`'s `package.json` to find the entry file. TypeScript resolves the same way for types, so changing a schema produces compile errors in both apps. Since there's only one real copy, editing `shared` is visible to every app immediately, no publishing needed.
:::

</details>

<details>
<summary>Q5. Frontend chạy cổng 5173, API cổng 3000, bị lỗi CORS khi dev. Bạn xử lý thế nào? / Frontend on port 5173, API on 3000, CORS errors in dev. How do you fix it?</summary>

:::vi
Khác cổng là khác origin, nên trình duyệt áp dụng CORS. Cách tôi chọn là cấu hình proxy của Vite: frontend gọi đường dẫn tương đối `/api/...`, trình duyệt gửi tới chính `localhost:5173`, Vite chuyển tiếp sang `localhost:3000`. Trình duyệt chỉ thấy một origin nên không có CORS. Lên production tôi giữ cùng bố cục bằng reverse proxy định tuyến `/api` tới API, nên code frontend không đổi. Nếu frontend và API buộc phải ở hai domain khác nhau thì mới cấu hình CORS ở server với danh sách origin cụ thể.
:::
:::en
Different port means different origin, so the browser applies CORS. My choice is Vite's proxy: the frontend calls the relative path `/api/...`, the browser sends it to `localhost:5173` itself, and Vite forwards it to `localhost:3000`. The browser only sees one origin, so there's no CORS. In production I keep the same layout with a reverse proxy routing `/api` to the API, so the frontend code doesn't change. Only if frontend and API must live on different domains would I configure CORS on the server with an explicit list of origins.
:::

</details>

:::vi
## 12. Tóm tắt

- Ba cách ở mức repo: polyrepo, monorepo, framework fullstack; chọn theo ai sở hữu code, các phần có thay đổi cùng nhau không, và số client.
- Workspace của npm tạo symlink trong `node_modules` gốc trỏ tới từng package; import resolve đi ngược lên tìm `node_modules`, rồi `exports`/`main` chọn file đầu vào.
- `packages/shared` chỉ chứa code thuần (schema, type, hằng số), không import code server hay trình duyệt.
- Chia theo tính năng ở cấp trên, theo lớp bên trong. Backend: route (HTTP) → service (nghiệp vụ) → repository (database), phụ thuộc một chiều.
- Frontend: một http client, `api.ts` theo tính năng, hook dữ liệu, component hiển thị chỉ nhận props.
- Dev dùng proxy để trình duyệt chỉ thấy một origin; production tái tạo cùng bố cục bằng reverse proxy.
- README chạy được trong vài lệnh, migration nằm trong repo, đừng thiết kế quá sớm.
:::
:::en
## 12. Summary

- Three repo-level options: polyrepo, monorepo, fullstack framework; choose by who owns the code, whether parts change together, and how many clients there are.
- npm workspaces create symlinks in the root `node_modules` pointing to each package; imports resolve by walking up to `node_modules`, then `exports`/`main` picks the entry file.
- `packages/shared` holds only pure code (schemas, types, constants) and never imports server- or browser-only code.
- Split by feature at the top, by layer inside. Backend: route (HTTP) → service (business rules) → repository (database), one-way dependencies.
- Frontend: one HTTP client, per-feature `api.ts`, data hooks, presentational components that only take props.
- Dev uses a proxy so the browser sees a single origin; production recreates the layout with a reverse proxy.
- A README that runs in a few commands, migrations in the repo, and no over-design early.
:::
