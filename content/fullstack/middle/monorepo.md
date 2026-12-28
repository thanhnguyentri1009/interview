---
title_vi: Monorepo và chia sẻ type FE/BE
title_en: Monorepos and sharing types between FE/BE
summary_vi: "Đặt frontend, backend và code dùng chung vào một repo giúp đổi API và UI trong cùng một commit, và để TypeScript bắt lỗi lệch hợp đồng ngay khi build. Bài này mổ xẻ cách workspace liên kết package, cách task runner dựng task graph, băm input và lấy kết quả từ remote cache, cách tính phần bị ảnh hưởng, các cách chia sẻ type (Zod, tRPC, OpenAPI) và những cái bẫy: lộ code server, cache sai, version skew."
summary_en: "Putting frontend, backend and shared code in one repo lets you change an API and its UI in one commit, and lets TypeScript catch contract drift at build time. This takes apart how workspaces link packages, how task runners build a task graph, hash inputs and restore results from a remote cache, how affected projects are computed, ways to share types (Zod, tRPC, OpenAPI) and the traps: leaking server code, wrong cache hits, version skew."
tags: monorepo, typescript, pnpm, turborepo, nx, trpc, fullstack, interview
---

:::vi
## 1. Vấn đề: hai repo, hai sự thật

Khi frontend và backend nằm ở hai repo, mỗi bên có định nghĩa riêng về hình dạng dữ liệu. Backend đổi `user.fullName` thành `user.name`, frontend không biết cho đến khi người dùng thấy chữ `undefined` trên màn hình. Thêm một trường vào API cần: PR ở repo backend, publish, PR ở repo frontend, cập nhật type bằng tay. Logic validation (email hợp lệ, mật khẩu đủ dài) bị viết hai lần và dần khác nhau.

**Monorepo** là một repo chứa nhiều project (app và package) có quan hệ với nhau. Monorepo **không** có nghĩa là monolith: các app vẫn build và deploy riêng. Lợi ích chính cho fullstack:

- **Thay đổi nguyên tử**: đổi API, cập nhật client và test trong cùng một PR, review cùng lúc.
- **Type dùng chung**: một nguồn định nghĩa duy nhất cho DTO, schema; đổi ở backend thì build frontend báo lỗi ngay.
- **Công cụ thống nhất**: cùng cấu hình lint, TypeScript, test.

Cái giá: công cụ phức tạp hơn, CI phải đủ thông minh để không build lại mọi thứ mỗi lần, và ranh giới giữa các package phải được giữ kỷ luật. Phần lớn bài này giải thích **công cụ làm gì bên dưới**, vì khi CI chậm hoặc cache trả kết quả sai, bạn cần hiểu cơ chế mới sửa được.
:::
:::en
## 1. The problem: two repos, two truths

When frontend and backend live in separate repos, each side has its own idea of the data's shape. The backend renames `user.fullName` to `user.name`, and the frontend finds out when users see `undefined` on screen. Adding a field to an API takes: a PR in the backend repo, a publish, a PR in the frontend repo, manually updated types. Validation logic (valid email, password length) gets written twice and slowly diverges.

A **monorepo** is one repository containing multiple related projects (apps and packages). A monorepo is **not** a monolith: apps still build and deploy separately. The main fullstack benefits:

- **Atomic changes**: change the API, update the client and the tests in one PR, reviewed together.
- **Shared types**: a single source of truth for DTOs and schemas; change the backend and the frontend build fails immediately.
- **Unified tooling**: the same lint, TypeScript and test configuration.

The cost: more complex tooling, CI that must be smart enough not to rebuild everything every time, and package boundaries that need discipline. Most of this article explains **what the tools do underneath**, because when CI is slow or the cache returns wrong results, you need to understand the mechanism to fix it.
:::

```text
acme/
├─ apps/
│  ├─ web/          # Next.js or Vite React app
│  └─ api/          # Node API (Express/Fastify/Nest)
├─ packages/
│  ├─ contracts/    # Zod schemas + inferred types: the FE/BE contract
│  ├─ ui/           # shared React components
│  └─ config/       # shared eslint / tsconfig presets
├─ pnpm-workspace.yaml
└─ turbo.json
```

:::vi
## 2. Workspace: package manager liên kết các package thế nào

**Workspace** (pnpm, npm, Yarn đều hỗ trợ) cho phép nhiều `package.json` trong một repo, và package này phụ thuộc package kia bằng tên, ví dụ `"@acme/contracts": "workspace:*"` trong pnpm. Khi bạn chạy `pnpm install` ở gốc repo, các bước diễn ra như sau:

1. **Tìm các package của workspace** theo glob trong `pnpm-workspace.yaml` (`apps/*`, `packages/*`), đọc tên và dependency của từng `package.json`.
2. **Phân giải dependency.** Với dependency `workspace:*`, pnpm biết đây là package nội bộ và **không tải từ registry**. Với dependency ngoài (`zod`, `react`), nó chọn phiên bản thỏa mãn range và ghi kết quả vào **một lockfile duy nhất** ở gốc repo.
3. **Lưu file của dependency ngoài vào store dùng chung** (content-addressable store: mỗi file được lưu theo hash nội dung, nên hai project dùng cùng một bản `zod` chỉ tốn một bản trên đĩa), rồi tạo **hard link** từ store vào thư mục ẩn `node_modules/.pnpm`.
4. **Tạo symlink.** Trong `apps/web/node_modules/@acme/contracts` là một symlink trỏ thẳng về `packages/contracts`. Sửa file trong `contracts` là `web` thấy ngay, không cần publish.
5. **Chỉ link dependency đã khai báo.** `apps/web/node_modules` chỉ chứa symlink tới những package mà `web` khai báo. Đây là lý do pnpm được ưa chuộng: nó chặn **phantom dependency** (import được một thư viện chỉ vì package khác cài nó, rồi gãy khi package kia gỡ). npm và Yarn classic "kéo phẳng" (hoist) mọi thứ lên `node_modules` gốc nên lỗi này lọt qua.

Khi `web` viết `import { Todo } from '@acme/contracts'`, Node hoặc bundler đi theo symlink tới `packages/contracts/package.json` và đọc trường **`exports`** để biết file nào ứng với import đó (thường có điều kiện `types` cho TypeScript và `import`/`default` cho runtime). TypeScript chỉ tôn trọng `exports` khi `moduleResolution` là `bundler`, `node16` hoặc `nodenext`; với cấu hình cũ, nó có thể tìm sai file type.
:::
:::en
## 2. Workspaces: how the package manager links packages

**Workspaces** (supported by pnpm, npm and Yarn) allow multiple `package.json` files in one repo, with packages depending on each other by name, e.g. `"@acme/contracts": "workspace:*"` in pnpm. When you run `pnpm install` at the repo root, these steps happen:

1. **Find the workspace packages** using the globs in `pnpm-workspace.yaml` (`apps/*`, `packages/*`), reading each `package.json`'s name and dependencies.
2. **Resolve dependencies.** For a `workspace:*` dependency, pnpm knows it's internal and **doesn't download it from the registry**. For external dependencies (`zod`, `react`), it picks a version satisfying the range and records the result in **a single lockfile** at the repo root.
3. **Store external dependencies' files in a shared store** (a content-addressable store: each file is stored by its content hash, so two projects using the same `zod` cost one copy on disk), then **hard-link** them from the store into the hidden `node_modules/.pnpm` directory.
4. **Create symlinks.** `apps/web/node_modules/@acme/contracts` is a symlink pointing straight at `packages/contracts`. Edit a file in `contracts` and `web` sees it immediately, no publishing.
5. **Link only declared dependencies.** `apps/web/node_modules` only contains symlinks to packages `web` declares. That's why pnpm is popular: it blocks **phantom dependencies** (importing a library just because another package installed it, then breaking when that package drops it). npm and Yarn classic hoist everything into the root `node_modules`, so that bug slips through.

When `web` writes `import { Todo } from '@acme/contracts'`, Node or the bundler follows the symlink to `packages/contracts/package.json` and reads its **`exports`** field to learn which file matches that import (usually with a `types` condition for TypeScript and `import`/`default` for runtime). TypeScript only honours `exports` when `moduleResolution` is `bundler`, `node16` or `nodenext`; with older settings it may find the wrong type files.
:::

```yaml
packages: # pnpm-workspace.yaml
  - 'apps/*'
  - 'packages/*'
```

```json
// packages/contracts/package.json: consumed from source ("just-in-time" package)
{
  "name": "@acme/contracts",
  "private": true,
  "type": "module",
  "sideEffects": false,
  "exports": {
    ".": { "types": "./src/index.ts", "default": "./src/index.ts" }
  },
  "dependencies": { "zod": "^3.23.0" }
}
```

:::vi
## 3. Task graph: từ package graph tới thứ tự chạy

**Task runner** (Turborepo, Nx, hoặc tương đương) không tự biết `web` cần `contracts`. Nó suy ra từ các `package.json` mà workspace đã đọc, rồi dựng hai đồ thị:

1. **Package graph**: mỗi package là một nút, mỗi dependency nội bộ là một cạnh. `web → contracts`, `web → ui`, `api → contracts`, `ui → config`.
2. **Task graph**: mỗi nút là một cặp (package, task), ví dụ `web#build`. Cạnh đến từ cấu hình. Trong Turborepo, `"dependsOn": ["^build"]` nghĩa là "trước khi chạy `build` của package này, chạy `build` của **mọi package nó phụ thuộc**" (dấu `^` là "các dependency"). `"dependsOn": ["build"]` không có `^` nghĩa là task `build` của **chính package đó** phải xong trước.
3. **Sắp xếp topo (topological sort)**: task nào không còn chờ ai thì chạy được. Task runner chạy song song mọi task sẵn sàng, tới giới hạn concurrency.
4. Khi một task xong, các task đang chờ nó được "mở khóa". Nếu một task lỗi, mặc định các task phụ thuộc vào nó không chạy.

Đồ thị phải **không có chu trình**. Nếu `api` import `web` và `web` import `api`, không có thứ tự hợp lệ nào, và task runner báo lỗi. Đó là lý do phụ thuộc vòng giữa package là lỗi cấu trúc, không chỉ là "code xấu".

Sơ đồ dưới đây là task graph khi chạy `turbo run build test` với cấu hình ở dưới. Chú ý `api#build` và `ui#build` chạy song song được vì không phụ thuộc nhau.
:::
:::en
## 3. The task graph: from package graph to execution order

A **task runner** (Turborepo, Nx, or similar) doesn't magically know `web` needs `contracts`. It derives that from the `package.json` files the workspace read, then builds two graphs:

1. **The package graph**: each package is a node, each internal dependency an edge. `web → contracts`, `web → ui`, `api → contracts`, `ui → config`.
2. **The task graph**: each node is a (package, task) pair, e.g. `web#build`. Edges come from configuration. In Turborepo, `"dependsOn": ["^build"]` means "before running this package's `build`, run the `build` of **every package it depends on**" (the `^` means "dependencies"). `"dependsOn": ["build"]` without `^` means **this same package's** `build` must finish first.
3. **Topological sort**: any task no longer waiting on anything can run. The runner executes all ready tasks in parallel, up to a concurrency limit.
4. When a task finishes, tasks waiting on it are "unlocked". If a task fails, by default the tasks depending on it don't run.

The graph must be **acyclic**. If `api` imports `web` and `web` imports `api`, there is no valid order and the runner errors. That's why circular dependencies between packages are a structural bug, not just "bad code".

The diagram below is the task graph for `turbo run build test` with the configuration below. Note that `api#build` and `ui#build` can run in parallel because they don't depend on each other.
:::

```json
// turbo.json (Turborepo 2.x shape; check the docs for your version)
{
  "globalDependencies": ["tsconfig.base.json"],
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "inputs": ["src/**", "package.json", "tsconfig.json"],
      "outputs": ["dist/**", ".next/**", "!.next/cache/**"],
      "env": ["NEXT_PUBLIC_API_URL"]
    },
    "test": { "dependsOn": ["build"], "outputs": [] },
    "typecheck": { "dependsOn": ["^build"], "outputs": [] }
  }
}
```

```mermaid
flowchart BT
    CB["contracts#build"]
    CFG["config#build"]
    UB["ui#build"]
    AB["api#build"]
    WB["web#build"]
    AT["api#test"]
    WT["web#test"]
    CFG --> UB
    CB --> AB
    CB --> WB
    UB --> WB
    AB --> AT
    WB --> WT
```

:::vi
## 4. Hashing và cache: vì sao lần chạy thứ hai mất 1 giây

Ý tưởng cốt lõi: nếu **mọi đầu vào** của một task giống hệt lần trước, thì đầu ra cũng giống hệt, nên không cần chạy lại. Task runner biến "mọi đầu vào" thành một chuỗi hash. Với mỗi task, theo thứ tự:

1. **Tính hash của task.** Input thường gồm:
   - hash nội dung các file của package khớp với `inputs` (mặc định là các file được git theo dõi trong package);
   - **hash của các task mà nó phụ thuộc** (vì vậy đổi `contracts` làm đổi hash của `web#build` theo dây chuyền);
   - phiên bản đã phân giải của dependency ngoài, lấy từ lockfile;
   - giá trị các biến môi trường được khai báo (`env`) và file toàn cục (`globalDependencies`);
   - chính cấu hình của task (lệnh, `outputs`...).
2. **Tra cache cục bộ** (một thư mục trên máy) theo hash đó.
3. **Nếu không có, tra remote cache** (dịch vụ lưu trữ dùng chung giữa máy dev và CI). Đây là lý do một nhánh vừa được CI build xong thì máy bạn kéo về chạy gần như tức thì.
4. **Cache hit**: tải artifact về, **khôi phục các file trong `outputs`** đúng chỗ, và **phát lại log** của lần chạy gốc. Lệnh thật không chạy.
5. **Cache miss**: chạy lệnh thật, rồi nén các file khớp `outputs` cùng log, lưu vào cache cục bộ và đẩy lên remote cache (nếu được phép ghi).

Hai hệ quả quan trọng:
- **Cache chỉ đúng khi khai báo input đầy đủ.** Nếu build của `web` đọc `NEXT_PUBLIC_API_URL` mà bạn không khai báo nó trong `env`, hash giống nhau giữa staging và production, và cache có thể trả về bundle staging cho production. Turborepo 2 mặc định bật "strict env mode": biến môi trường không khai báo bị lọc khỏi môi trường của task, để lỗi này lộ ra sớm thay vì âm thầm.
- **Cache chỉ có ích khi khai báo output đúng.** Quên khai báo `outputs` thì cache hit nhưng thư mục `dist` không được khôi phục, và task sau gãy vì thiếu file.

Remote cache là dữ liệu dùng chung, nên ai ghi được vào đó là ai đó có thể đầu độc bản build của người khác. Thông thường chỉ CI trên nhánh tin cậy được ghi, còn máy dev và PR từ fork chỉ được đọc.
:::
:::en
## 4. Hashing and caching: why the second run takes one second

The core idea: if **every input** of a task is identical to last time, the output is identical too, so there's no need to run it again. The task runner turns "every input" into a hash string. For each task, in order:

1. **Compute the task hash.** Inputs usually include:
   - content hashes of the package's files matching `inputs` (by default, git-tracked files in the package);
   - **the hashes of the tasks it depends on** (so changing `contracts` changes `web#build`'s hash in a chain);
   - resolved versions of external dependencies, from the lockfile;
   - values of declared environment variables (`env`) and global files (`globalDependencies`);
   - the task's own configuration (command, `outputs`...).
2. **Look up the local cache** (a directory on the machine) by that hash.
3. **If absent, look up the remote cache** (shared storage between dev machines and CI). That's why a branch CI just built runs almost instantly when you pull it.
4. **Cache hit**: download the artifact, **restore the files listed in `outputs`** in place, and **replay the logs** from the original run. The real command doesn't run.
5. **Cache miss**: run the real command, then archive the files matching `outputs` along with the logs, store them in the local cache and upload them to the remote cache (if allowed to write).

Two important consequences:
- **The cache is only correct if inputs are fully declared.** If `web`'s build reads `NEXT_PUBLIC_API_URL` and you don't declare it in `env`, staging and production produce the same hash, and the cache may hand the staging bundle to production. Turborepo 2 enables "strict env mode" by default: undeclared environment variables are filtered out of the task's environment, so this bug surfaces early instead of silently.
- **The cache is only useful if outputs are declared correctly.** Forget `outputs` and you get a cache hit but `dist` isn't restored, so the next task breaks on missing files.

The remote cache is shared data, so whoever can write to it can poison someone else's build. Typically only CI on trusted branches may write, while dev machines and PRs from forks are read-only.
:::

```mermaid
flowchart TD
    A["Task web#build is ready"] --> B["Hash: file contents, dependency task hashes, lockfile, env, config"]
    B --> C{"Local cache has hash?"}
    C -- "Yes" --> H["Restore outputs, replay logs"]
    C -- "No" --> D{"Remote cache has hash?"}
    D -- "Yes" --> E["Download artifact to local cache"]
    E --> H
    D -- "No" --> F["Run the real command"]
    F --> G["Archive outputs and logs, save locally, upload if allowed"]
    H --> I["Unlock dependent tasks"]
    G --> I
```

:::vi
## 5. Đi qua ba PR: cái gì chạy, cái gì lấy từ cache

Giả sử nhánh `main` đã được CI build đầy đủ và mọi kết quả nằm trong remote cache. Ba PR khác nhau chạy `turbo run build test`:

| PR sửa gì | Hash thay đổi | Chạy thật | Lấy từ cache |
|---|---|---|---|
| A: một file CSS trong `apps/web` | `web#build`, `web#test` | `web#build`, `web#test` | `contracts#build`, `config#build`, `ui#build`, `api#build`, `api#test` |
| B: thêm trường vào schema trong `packages/contracts` | `contracts#build` → kéo theo `api#build`, `web#build`, `api#test`, `web#test` | 5 task đó | `config#build`, `ui#build` |
| C: chỉ sửa `README.md` ở gốc (không nằm trong `inputs` nào) | không có | không có | tất cả 7 task |

Nhìn bảng sẽ thấy vì sao sửa package hợp đồng "đắt" nhất: nó nằm ở đáy đồ thị, nên hash của nó lan lên mọi thứ phía trên. Đây cũng là lý do nên giữ `contracts` nhỏ và ổn định.

**Affected** là một cơ chế khác bổ sung cho cache: thay vì tính hash cho mọi package rồi phát hiện cache hit, task runner **không thèm xét** package không liên quan. Các bước:
1. Lấy danh sách file thay đổi bằng git diff giữa nhánh hiện tại và một mốc (ví dụ `origin/main`).
2. Ánh xạ mỗi file vào package chứa nó. File ở gốc repo được xử lý riêng (ví dụ lockfile hay file trong `globalDependencies` thường làm mọi package bị coi là ảnh hưởng).
3. Đi **ngược** package graph để thêm mọi package phụ thuộc vào package đã đổi.
4. Chỉ chạy task cho tập đó. Với Turborepo là filter dạng `--filter=...[origin/main]`, với Nx là `nx affected -t test`.

Cache trả lời "task này đã chạy với đúng input này chưa"; affected trả lời "task này có cần xét không". Kết hợp cả hai, một PR sửa CSS không bao giờ chạy test backend.
:::
:::en
## 5. Walking through three PRs: what runs and what comes from cache

Assume `main` has been fully built by CI and every result is in the remote cache. Three different PRs run `turbo run build test`:

| What the PR changes | Hashes that change | Actually runs | From cache |
|---|---|---|---|
| A: one CSS file in `apps/web` | `web#build`, `web#test` | `web#build`, `web#test` | `contracts#build`, `config#build`, `ui#build`, `api#build`, `api#test` |
| B: adds a field to a schema in `packages/contracts` | `contracts#build` → pulls in `api#build`, `web#build`, `api#test`, `web#test` | those 5 tasks | `config#build`, `ui#build` |
| C: only `README.md` at the root (in no `inputs`) | none | nothing | all 7 tasks |

The table shows why changing the contract package is the "most expensive": it sits at the bottom of the graph, so its hash propagates to everything above. That's also why `contracts` should stay small and stable.

**Affected** is a separate mechanism that complements caching: instead of hashing every package and discovering cache hits, the runner **doesn't consider** unrelated packages at all. The steps:
1. List changed files with a git diff between the current branch and a base (e.g. `origin/main`).
2. Map each file to the package containing it. Root files are handled specially (e.g. the lockfile or files in `globalDependencies` usually mark every package as affected).
3. Walk the package graph **in reverse** to add every package that depends on a changed one.
4. Run tasks only for that set. In Turborepo that's a filter like `--filter=...[origin/main]`; in Nx it's `nx affected -t test`.

Caching answers "has this task already run with exactly these inputs"; affected answers "does this task need considering at all". Combined, a CSS-only PR never runs backend tests.
:::

:::vi
## 6. Internal package và TypeScript

**Internal package** có hai kiểu, và lựa chọn ảnh hưởng trực tiếp tới task graph:

- **Build trước**: package tự compile ra `dist/` kèm file `.d.ts`; `exports` trỏ vào `dist`. App dùng output đó, nên `web#build` thật sự cần `contracts#build` chạy trước (đúng nghĩa `^build`). Rõ ràng, cache hiệu quả, nhưng lúc dev phải chạy build ở chế độ watch.
- **Dùng source trực tiếp** ("just-in-time", như `package.json` ở mục 2): `exports` trỏ thẳng vào file `.ts`, bundler của app tự compile. Đơn giản cho dev, không có bước build cho package, nhưng mọi app tiêu thụ phải compile được TypeScript, và mỗi app type-check lại cả source của package nên chậm dần khi repo lớn.

**TypeScript project references** (`composite: true` và mảng `references` trong `tsconfig`) giải quyết vấn đề type-check chậm: mỗi project được check riêng, sinh ra file `.d.ts` và một file `.tsbuildinfo` ghi lại trạng thái. Lần sau, `tsc --build` so sánh và chỉ check lại project có thay đổi; project phụ thuộc dùng `.d.ts` thay vì đọc lại toàn bộ source.
:::
:::en
## 6. Internal packages and TypeScript

**Internal packages** come in two styles, and the choice directly shapes the task graph:

- **Pre-built**: the package compiles itself to `dist/` with `.d.ts` files; `exports` points at `dist`. Apps consume that output, so `web#build` genuinely needs `contracts#build` first (exactly what `^build` means). Clear and cache-friendly, but in dev you run builds in watch mode.
- **Consumed from source** ("just-in-time", like the `package.json` in section 2): `exports` points straight at `.ts` files, and the app's bundler compiles them. Simple in dev with no package build step, but every consuming app must compile TypeScript, and each app re-type-checks the package source, which slows down as the repo grows.

**TypeScript project references** (`composite: true` and a `references` array in `tsconfig`) address slow type-checking: each project is checked separately, emitting `.d.ts` files and a `.tsbuildinfo` file recording its state. Next time, `tsc --build` compares and re-checks only changed projects; dependent projects use the `.d.ts` instead of re-reading all the source.
:::

:::vi
## 7. Các cách chia sẻ type giữa FE và BE

**Cách 1: package type chung (chỉ `interface`).** Đơn giản nhất nhưng yếu nhất: type chỉ tồn tại lúc compile. Backend vẫn có thể trả sai, và dữ liệu từ client gửi lên không được kiểm tra lúc chạy.

**Cách 2: schema runtime làm nguồn sự thật (Zod hoặc tương đương).** Định nghĩa schema một lần, suy ra type bằng `z.infer`. Backend dùng schema để validate request; frontend dùng cùng schema cho form và để parse response. Chi tiết ở bài [Validate hai phía và chia sẻ schema](#/fullstack/junior/shared-validation).

**Cách 3: tRPC (RPC có type end-to-end).** Client import **type** của router backend (không import code), và mọi lời gọi được suy ra type tự động: tên procedure, input, output. Cơ chế: `typeof appRouter` là một type khổng lồ mô tả cây procedure; client là một Proxy, mỗi lần bạn gọi `trpc.todo.create.mutate(x)` nó ghép đường dẫn `todo.create` thành một HTTP request, còn TypeScript dùng type của router để kiểm tra `x` và kết quả. Hạn chế: gắn chặt với TypeScript, không phải API công khai cho client ngôn ngữ khác, và FE/BE thường phải deploy gần như đồng thời.

**Cách 4: OpenAPI (hoặc GraphQL schema) + codegen.** Hợp đồng là file spec độc lập ngôn ngữ; sinh type và client cho frontend từ spec, thường như một task trong task graph (`contracts#codegen` chạy trước `web#build`). Phù hợp khi backend không phải TypeScript, khi có client mobile hoặc đối tác, hoặc khi hai team tách biệt. Xem [Hợp đồng API giữa FE và BE](#/fullstack/junior/api-contract).

Quy tắc gợi ý: cùng team, cùng TypeScript, chỉ có web client thì Zod chung hoặc tRPC; có nhiều client hoặc nhiều ngôn ngữ thì OpenAPI/GraphQL.
:::
:::en
## 7. Ways to share types between FE and BE

**Option 1: a shared types package (just `interface`s).** Simplest but weakest: types exist only at compile time. The backend can still return the wrong thing, and data sent by the client isn't checked at runtime.

**Option 2: a runtime schema as the source of truth (Zod or similar).** Define the schema once and infer types with `z.infer`. The backend uses the schema to validate requests; the frontend uses the same schema for forms and to parse responses. Details in [Validating on both sides and sharing schemas](#/fullstack/junior/shared-validation).

**Option 3: tRPC (end-to-end typed RPC).** The client imports the backend router's **type** (not its code), and every call is typed automatically: procedure names, inputs, outputs. The mechanism: `typeof appRouter` is a huge type describing the procedure tree; the client is a Proxy, so when you call `trpc.todo.create.mutate(x)` it joins the path `todo.create` into an HTTP request, while TypeScript uses the router type to check `x` and the result. Limits: tied to TypeScript, not a public API for clients in other languages, and FE/BE usually need to deploy close together.

**Option 4: OpenAPI (or a GraphQL schema) + codegen.** The contract is a language-neutral spec file; frontend types and clients are generated from it, typically as a task in the task graph (`contracts#codegen` before `web#build`). Fits when the backend isn't TypeScript, when there are mobile or partner clients, or when two teams are separate. See [API contracts between FE and BE](#/fullstack/junior/api-contract).

A rule of thumb: same team, all TypeScript, web-only client, use shared Zod or tRPC; many clients or languages, use OpenAPI/GraphQL.
:::

```ts
// packages/contracts/src/todo.ts — pure, no server or browser dependencies
import { z } from 'zod'

export const CreateTodo = z.object({
  title: z.string().trim().min(1).max(200),
  dueDate: z.coerce.date().optional(),
})
export type CreateTodo = z.infer<typeof CreateTodo>

export const Todo = CreateTodo.extend({
  id: z.string().uuid(),
  done: z.boolean(),
  createdAt: z.coerce.date(), // JSON has no Date: coerce on the way in
})
export type Todo = z.infer<typeof Todo>
```

```ts
// apps/api/src/routes/todos.ts — backend validates with the same schema
import { CreateTodo, Todo } from '@acme/contracts'

app.post('/todos', async (req, res) => {
  const input = CreateTodo.safeParse(req.body)
  if (!input.success) return res.status(400).json({ errors: input.error.flatten() })
  const row = await todos.insert({ ...input.data, userId: req.user.id })
  res.status(201).json(Todo.parse(row)) // parse output too: strips fields not in the contract
})
```

```ts
// apps/web/src/api/todos.ts — frontend parses responses at runtime as well
import { CreateTodo, Todo } from '@acme/contracts'

export async function createTodo(input: CreateTodo): Promise<Todo> {
  const res = await fetch('/api/todos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new ApiError(res.status, await res.json())
  return Todo.parse(await res.json()) // catches a deployed backend that doesn't match the types
}
```

```ts
// The tRPC alternative: the client imports only the router's TYPE
// apps/api/src/router.ts
export const appRouter = router({
  todo: router({
    create: protectedProcedure.input(CreateTodo).mutation(({ ctx, input }) => createTodoFor(ctx.user, input)),
  }),
})
export type AppRouter = typeof appRouter

// apps/web/src/trpc.ts
import type { AppRouter } from '@acme/api/router' // `import type` is erased at build time: no server code shipped
```

:::vi
## 8. Type an toàn lúc build không có nghĩa là an toàn lúc chạy

Đây là điểm người phỏng vấn ở mức middle hay hỏi: "Có type dùng chung rồi, sao còn lỗi?"

- **Version skew**: frontend và backend được build từ cùng commit, nhưng **không chạy cùng lúc**. Trong lúc deploy, có thể frontend mới gọi backend cũ, hoặc tab trình duyệt mở từ hôm qua gọi backend mới. App mobile cũ có thể chạy hàng tháng. Type không bảo vệ được điều này; chỉ có **thay đổi tương thích ngược** mới bảo vệ được. Xem [Versioning API và tương thích ngược](#/backend/middle/api-versioning).
- **Ranh giới JSON**: `Date` thành chuỗi, `bigint` không serialize được, `undefined` biến mất. Type `Date` ở frontend là sai nếu không parse lại. Schema có `coerce` giải quyết điều này.
- **Dữ liệu từ ngoài**: request từ client là dữ liệu không tin cậy, type chỉ là lời hứa. Luôn validate ở backend.

Ví dụ cụ thể: đổi tên `fullName` thành `name` an toàn theo kiểu **expand/contract** qua ba lần deploy:
1. **Expand**: backend trả **cả hai** trường `fullName` và `name`, chấp nhận cả hai khi nhận vào. Deploy backend.
2. **Migrate**: frontend chuyển sang đọc `name`. Deploy frontend. Chờ đến khi client cũ hết lưu hành (tab cũ đã reload, app mobile cũ dưới ngưỡng chấp nhận được, đo bằng log hoặc header phiên bản client).
3. **Contract**: backend bỏ `fullName`. Deploy backend.

Sơ đồ dưới đây cho thấy vì sao làm trong **một** lần deploy lại gãy: luôn có một khoảng thời gian hai phiên bản cùng tồn tại.

**Ranh giới package** cũng là ranh giới bảo mật:
- `packages/contracts` phải **thuần**: không import database client, không đọc `process.env`, không import thư viện chỉ chạy trên Node. Nếu frontend import nó, toàn bộ cây import đó vào bundle.
- Chia rõ: `contracts` (chung), `server-*` (chỉ backend), `ui` (chỉ frontend). Dùng quy tắc lint (hạn chế import theo đường dẫn, hoặc module boundary của Nx) để chặn frontend import package server.
- Với tRPC, luôn dùng `import type` khi frontend tham chiếu router.
:::
:::en
## 8. Build-time type safety is not runtime safety

This is something middle-level interviewers like to ask: "You have shared types, so why are there still bugs?"

- **Version skew**: frontend and backend are built from the same commit but **don't run at the same time**. During a deploy, the new frontend may hit the old backend, or a browser tab opened yesterday may hit the new backend. Old mobile apps can run for months. Types can't protect against this; only **backward-compatible changes** can. See [API versioning and backward compatibility](#/backend/middle/api-versioning).
- **The JSON boundary**: `Date` becomes a string, `bigint` doesn't serialize, `undefined` disappears. A `Date` type on the frontend is a lie unless you parse it back. Schemas with `coerce` handle this.
- **External data**: client requests are untrusted; types are only a promise. Always validate on the backend.

A concrete example: renaming `fullName` to `name` safely with **expand/contract** over three deploys:
1. **Expand**: the backend returns **both** `fullName` and `name`, and accepts both on input. Deploy the backend.
2. **Migrate**: the frontend switches to reading `name`. Deploy the frontend. Wait until old clients are gone (old tabs reloaded, old mobile versions below an acceptable threshold, measured via logs or a client-version header).
3. **Contract**: the backend drops `fullName`. Deploy the backend.

The diagram below shows why doing it in **one** deploy breaks: there's always a window where two versions coexist.

**Package boundaries** are also security boundaries:
- `packages/contracts` must be **pure**: no database client imports, no `process.env` reads, no Node-only libraries. If the frontend imports it, that whole import tree lands in the bundle.
- Split clearly: `contracts` (shared), `server-*` (backend only), `ui` (frontend only). Use lint rules (path-based import restrictions, or Nx module boundaries) to stop the frontend importing server packages.
- With tRPC, always use `import type` when the frontend references the router.
:::

```mermaid
sequenceDiagram
    participant T as "Browser tab (old JS)"
    participant N as "Browser tab (new JS)"
    participant B as "Backend"
    Note over B: single deploy renames fullName to name
    T->>B: GET /users/me
    B-->>T: name only, old JS reads fullName, shows undefined
    Note over B: expand/contract instead
    T->>B: GET /users/me
    B-->>T: fullName and name, old JS still works
    N->>B: GET /users/me
    B-->>N: fullName and name, new JS reads name
    Note over T,B: contract only after old clients are gone
```

:::vi
## 9. Thực tế: CI và vận hành

- **CI dùng affected + remote cache**: không có điều này, mỗi PR sửa một dòng CSS cũng chạy toàn bộ test backend. Đặt quyền ghi remote cache chỉ cho CI ở nhánh tin cậy. Xem thêm [CI/CD cho ứng dụng fullstack](#/fullstack/middle/ci-cd-fullstack).
- **Gỡ lỗi cache**: khi nghi cache sai hoặc miss bất thường, dùng chế độ chạy thử và tóm tắt của task runner (ví dụ `--dry` hoặc `--summarize` trong Turborepo) để xem từng input đã góp vào hash. So sánh hai bản tóm tắt sẽ chỉ ra file hay biến môi trường nào khác nhau.
- **Deploy độc lập**: mỗi app có pipeline deploy riêng, chỉ kích hoạt khi app đó (hoặc package nó phụ thuộc) thay đổi; dùng chính cơ chế affected để quyết định.
- **Một phiên bản cho mỗi dependency** (single version policy) giúp tránh hai bản React trong cùng repo; pnpm catalogs hoặc một script kiểm tra có thể giúp.
- **Ownership**: file `CODEOWNERS` gán người review cho từng thư mục, để team backend được báo khi ai đó sửa `contracts`.
- **Khi nào không nên monorepo**: các team ít chia sẻ code, dùng ngôn ngữ khác nhau hoàn toàn, hoặc cần phân quyền truy cập mã nguồn chặt giữa các team. Khi đó polyrepo cộng một package hợp đồng được publish có version có thể hợp lý hơn.

Monorepo ở quy mô nhiều team frontend có bài riêng: [Micro-frontends và monorepo](#/frontend/senior/micro-frontends).
:::
:::en
## 9. In practice: CI and operations

- **CI uses affected + remote cache**: without them, a one-line CSS PR runs the full backend test suite. Give remote-cache write access only to CI on trusted branches. See also [CI/CD for fullstack apps](#/fullstack/middle/ci-cd-fullstack).
- **Debugging the cache**: when you suspect a wrong hit or an unexpected miss, use the runner's dry-run and summary modes (e.g. `--dry` or `--summarize` in Turborepo) to see every input that went into the hash. Diffing two summaries points at the file or environment variable that differs.
- **Independent deploys**: each app has its own deploy pipeline, triggered only when that app (or a package it depends on) changes; use the same affected mechanism to decide.
- **One version per dependency** (single version policy) avoids two copies of React in one repo; pnpm catalogs or a check script help.
- **Ownership**: a `CODEOWNERS` file assigns reviewers per directory, so the backend team is notified when someone edits `contracts`.
- **When not to use a monorepo**: teams that share little code, use entirely different languages, or need strict source-access separation between teams. Then polyrepos plus a published, versioned contract package may fit better.

Monorepos across many frontend teams have their own article: [Micro-frontends and monorepos](#/frontend/senior/micro-frontends).
:::

:::vi
## 10. Lỗi hay gặp

- **Package `shared` thành bãi rác**: helper backend, component React, hằng số... trộn chung, khiến frontend kéo theo code server và mọi PR đều "chạm" vào đáy đồ thị. Chia package theo mục đích và môi trường chạy.
- **Chỉ chia sẻ `interface`, không validate runtime**, rồi tin rằng dữ liệu luôn đúng type.
- **Đổi tên trường trong contract** và nghĩ rằng vì type check qua là an toàn, quên mất client cũ đang chạy.
- **Không cấu hình cache/affected**, CI chậm dần đến mức mọi người né chạy test.
- **Khai báo thiếu input cho cache** (biến môi trường, file cấu hình ngoài package), dẫn tới cache trả về output sai môi trường.
- **Khai báo thiếu output**: cache hit nhưng file không được khôi phục.
- **Phụ thuộc vòng** giữa các package, làm task graph không sắp xếp được.
- **Cho mọi người ghi remote cache**, kể cả PR từ fork.
:::
:::en
## 10. Common mistakes

- **A `shared` package that becomes a junk drawer**: backend helpers, React components, constants... all mixed, so the frontend pulls in server code and every PR "touches" the bottom of the graph. Split packages by purpose and runtime.
- **Sharing only `interface`s with no runtime validation**, then trusting data always matches the type.
- **Renaming a field in the contract** and assuming it's safe because type-checking passes, forgetting old clients still running.
- **No cache/affected setup**, so CI slows until people avoid running tests.
- **Undeclared cache inputs** (environment variables, config files outside the package), so the cache returns output built for the wrong environment.
- **Undeclared outputs**: a cache hit, but the files aren't restored.
- **Circular dependencies** between packages, making the task graph impossible to order.
- **Letting everyone write to the remote cache**, including PRs from forks.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Monorepo khác monolith thế nào? Lợi ích cho fullstack là gì? / How is a monorepo different from a monolith? What does it give a fullstack team?</summary>

:::vi
Monolith là cách deploy: một ứng dụng chạy như một khối. Monorepo là cách tổ chức mã nguồn: nhiều project trong một repo, nhưng vẫn build và deploy riêng. Với fullstack, lợi ích lớn nhất là thay đổi API và UI trong cùng một PR, chia sẻ schema và type từ một nguồn duy nhất để build frontend gãy ngay khi backend đổi hợp đồng, và dùng chung cấu hình công cụ. Đổi lại phải đầu tư vào task runner, cache và CI chỉ chạy phần bị ảnh hưởng.
:::
:::en
A monolith is a deployment shape: one application running as one unit. A monorepo is a source organization: many projects in one repo, still built and deployed separately. For fullstack, the biggest wins are changing API and UI in one PR, sharing schemas and types from a single source so the frontend build breaks the moment the backend changes the contract, and shared tooling config. In exchange you invest in a task runner, caching and CI that runs only what's affected.
:::

</details>

<details>
<summary>Q2. Remote cache của Turborepo/Nx hoạt động thế nào? / How does a Turborepo/Nx remote cache work?</summary>

:::vi
Với mỗi task, task runner tính một hash từ mọi input: nội dung file của package, hash của các task nó phụ thuộc, phiên bản dependency trong lockfile, biến môi trường đã khai báo và cấu hình task. Nó tra hash trong cache cục bộ, rồi remote cache. Hit thì tải artifact, khôi phục các file `outputs` và phát lại log, không chạy lệnh. Miss thì chạy lệnh, nén output và log, lưu cục bộ và đẩy lên remote. Vì hash của task phụ thuộc vào hash của dependency, đổi package ở đáy đồ thị làm mọi task phía trên miss. Điều kiện để đúng là khai báo đủ input, nhất là biến môi trường, và chỉ cho nguồn tin cậy ghi vào cache.
:::
:::en
For each task, the runner computes a hash from every input: the package's file contents, the hashes of tasks it depends on, dependency versions from the lockfile, declared environment variables and the task config. It looks the hash up in the local cache, then the remote cache. On a hit it downloads the artifact, restores the `outputs` files and replays the logs without running the command. On a miss it runs the command, archives outputs and logs, stores them locally and uploads them. Because a task's hash includes its dependencies' hashes, changing a package at the bottom of the graph makes every task above it miss. Correctness requires fully declared inputs, especially environment variables, and only trusted sources writing to the cache.
:::

</details>

<details>
<summary>Q3. FE và BE đã dùng chung type, tại sao production vẫn lỗi vì lệch dữ liệu? / FE and BE share types, so why does production still break from data mismatches?</summary>

:::vi
Vì type chỉ kiểm tra lúc build, trong khi hai phía chạy ở các thời điểm khác nhau. Lúc deploy, frontend mới có thể gọi backend cũ hoặc ngược lại; tab đang mở và app mobile cũ dùng phiên bản cũ rất lâu. Ngoài ra JSON làm mất kiểu: `Date` thành chuỗi. Cách xử lý: validate runtime bằng schema ở cả hai phía, thay đổi API theo hướng tương thích ngược theo kiểu expand, migrate, contract qua nhiều lần deploy, và với thay đổi phá vỡ thật sự thì version API.
:::
:::en
Because types are only checked at build time, while the two sides run at different times. During a deploy, a new frontend may call an old backend or vice versa; open tabs and old mobile apps stay on old versions for a long time. JSON also loses types: `Date` becomes a string. The fix: runtime validation with schemas on both sides, backward-compatible API changes following expand, migrate, contract across several deploys, and for genuinely breaking changes, versioning the API.
:::

</details>

<details>
<summary>Q4. tRPC hay OpenAPI codegen? Bạn chọn thế nào? / tRPC or OpenAPI codegen? How do you choose?</summary>

:::vi
tRPC khi cả FE và BE đều TypeScript, cùng monorepo, cùng team, và client chỉ là web app của mình: trải nghiệm dev rất tốt, không cần bước codegen, đổi server là client báo lỗi ngay. OpenAPI khi có client khác ngôn ngữ (mobile native, đối tác), backend không phải TypeScript, hoặc cần một API công khai có tài liệu và version rõ ràng. OpenAPI cũng phù hợp khi team FE và BE tách biệt, vì spec là hợp đồng trung lập để hai bên thống nhất trước.
:::
:::en
tRPC when FE and BE are both TypeScript, in one monorepo, one team, and the only client is our own web app: great developer experience, no codegen step, server changes surface instantly in the client. OpenAPI when there are clients in other languages (native mobile, partners), the backend isn't TypeScript, or you need a public API with clear docs and versioning. OpenAPI also suits separate FE and BE teams, because the spec is a neutral contract both sides can agree on first.
:::

</details>

<details>
<summary>Q5. Production hiển thị URL API của staging, dù code đúng. Nghi cache, bạn điều tra thế nào? / Production shows the staging API URL even though the code is right. You suspect the cache. How do you investigate?</summary>

:::vi
Giả thuyết đầu tiên: build frontend nhúng `NEXT_PUBLIC_API_URL` vào bundle lúc build, nhưng biến này không được khai báo là input của task, nên hash build cho staging và production giống nhau và production nhận artifact staging từ remote cache. Tôi chạy chế độ tóm tắt của task runner cho cả hai môi trường và so sánh danh sách input của `web#build`: nếu hash trùng mà giá trị biến khác thì đã rõ. Sửa: khai báo biến trong `env` của task (hoặc bật strict env mode để biến không khai báo không lọt vào build), rồi build lại production không dùng cache. Về lâu dài, cân nhắc đọc cấu hình kiểu này lúc runtime thay vì nhúng lúc build.
:::
:::en
First hypothesis: the frontend build inlines `NEXT_PUBLIC_API_URL` into the bundle at build time, but the variable isn't declared as a task input, so the staging and production build hashes are equal and production got the staging artifact from the remote cache. I run the runner's summary mode for both environments and compare `web#build`'s input list: equal hashes with different variable values confirms it. Fix: declare the variable in the task's `env` (or enable strict env mode so undeclared variables can't leak into the build), then rebuild production without the cache. Longer term, consider reading this kind of config at runtime instead of inlining it at build time.
:::

</details>

<details>
<summary>Q6. Bundle frontend đột nhiên tăng gấp đôi sau khi import một hàm từ packages/shared. Bạn điều tra thế nào? / The frontend bundle suddenly doubles after importing one function from packages/shared. How do you investigate?</summary>

:::vi
Tôi dùng bundle analyzer để xem module nào được kéo vào. Nguyên nhân thường gặp là file trong `shared` import một thư viện nặng hoặc code server (database client, SDK cloud), và vì module có side effect hoặc package không đánh dấu `sideEffects: false` nên tree-shaking không loại được. Cách sửa: tách hàm thuần ra package hoặc entry point riêng (ví dụ `@acme/shared/validation`), giữ `contracts` không phụ thuộc môi trường, thêm `server-only` hoặc quy tắc lint chặn frontend import code server, và thêm kiểm tra kích thước bundle vào CI.
:::
:::en
I run a bundle analyzer to see which modules got pulled in. The usual cause is a file in `shared` importing a heavy library or server code (a database client, a cloud SDK), and because the module has side effects or the package isn't marked `sideEffects: false`, tree-shaking can't drop it. The fix: move the pure function into its own package or entry point (e.g. `@acme/shared/validation`), keep `contracts` environment-free, add `server-only` or lint rules that block the frontend from importing server code, and add a bundle-size check to CI.
:::

</details>

:::vi
## 12. Tóm tắt

- Monorepo là cách tổ chức mã nguồn, không phải cách deploy; các app vẫn deploy độc lập.
- Workspace dùng symlink cho package nội bộ và một lockfile chung; pnpm chỉ link dependency đã khai báo nên chặn phantom dependency.
- Task runner dựng task graph từ package graph và `dependsOn`, chạy theo thứ tự topo, song song khi được.
- Hash của task gồm file, hash của task phụ thuộc, lockfile, env và cấu hình; hit thì khôi phục output và log, miss thì chạy và lưu lên remote cache.
- Affected dùng git diff và đi ngược đồ thị để bỏ qua package không liên quan; kết hợp với cache để CI nhanh.
- Type an toàn lúc build không chống được version skew: thay đổi theo expand, migrate, contract và validate runtime.
- Giữ package hợp đồng nhỏ, thuần, nằm ở đáy đồ thị; chặn frontend import code server.
:::
:::en
## 12. Summary

- A monorepo is a source organization, not a deployment model; apps still deploy independently.
- Workspaces symlink internal packages and share one lockfile; pnpm links only declared dependencies, blocking phantom dependencies.
- The task runner builds a task graph from the package graph and `dependsOn`, running in topological order and in parallel where possible.
- A task hash covers files, dependency task hashes, the lockfile, env and config; a hit restores outputs and logs, a miss runs and uploads to the remote cache.
- Affected uses a git diff and walks the graph in reverse to skip unrelated packages; combined with caching it keeps CI fast.
- Build-time type safety doesn't prevent version skew: change via expand, migrate, contract and validate at runtime.
- Keep the contract package small, pure and at the bottom of the graph; block frontend imports of server code.
:::
