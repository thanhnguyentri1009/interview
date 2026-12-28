---
title_vi: CI/CD cho ứng dụng fullstack
title_en: CI/CD for fullstack apps
summary_vi: "Pipeline cho ứng dụng fullstack khó hơn pipeline cho một service đơn lẻ: frontend, backend và database phải được thay đổi theo đúng thứ tự, trong khi người dùng vẫn đang dùng phiên bản cũ. Bài này mổ xẻ pipeline như một đồ thị job, cách cache và artifact hoạt động, preview environment, migration expand/contract qua từng bước, thứ tự deploy, version skew ở trình duyệt và rollback."
summary_en: "A pipeline for a fullstack app is harder than one for a single service: frontend, backend and database must change in the right order while users are still on the old version. This takes apart the pipeline as a job graph, how caching and artifacts work, preview environments, expand/contract migrations step by step, deploy order, browser version skew and rollback."
tags: ci-cd, github-actions, deployment, migrations, fullstack, devops, interview
---

:::vi
## 1. Vấn đề: ba thứ thay đổi, không bao giờ cùng lúc

Một tính năng fullstack thường chạm tới ba nơi: **schema database**, **backend API**, và **frontend**. Trên máy dev, cả ba đổi cùng lúc: bạn sửa code, chạy migration, reload trang là xong. Trên production thì không có khoảnh khắc "cùng lúc" nào cả:

- Migration chạy trước hoặc sau khi code mới lên, không bao giờ "đồng thời". Giữa hai thời điểm đó, code cũ chạy trên schema mới (hoặc ngược lại).
- Khi deploy kiểu rolling, trong vài phút có cả instance backend cũ và mới cùng nhận request. Hai request liên tiếp của cùng một người dùng có thể rơi vào hai phiên bản khác nhau.
- Trình duyệt người dùng đang giữ JavaScript của phiên bản cũ, có khi vài ngày nếu họ không đóng tab.
- CDN có thể còn cache HTML cũ trỏ tới file JS đã bị xoá.

Vì vậy mục tiêu của CI/CD fullstack không chỉ là "tự động build và deploy" mà là **đưa thay đổi lên production an toàn, lặp lại được, và quay lui được**, trong khi **mọi tổ hợp phiên bản cũ/mới đang cùng tồn tại vẫn hoạt động**. Bảng dưới đây cho thấy trong một lần deploy bình thường, hệ thống đi qua những tổ hợp nào. Mỗi dòng là một trạng thái có thật mà người dùng có thể gặp, và pipeline phải đảm bảo không dòng nào gây lỗi.

Khái niệm CI/CD cơ bản và cú pháp pipeline có ở [CI/CD là gì](#/devops/fresher/ci-basics) và [Pipeline với GitHub Actions / GitLab CI](#/devops/junior/github-actions). Bài này tập trung vào những gì riêng của ứng dụng fullstack.
:::
:::en
## 1. The problem: three things change, never at once

A fullstack feature usually touches three places: the **database schema**, the **backend API**, and the **frontend**. On a dev machine all three change together: edit the code, run the migration, reload the page, done. In production there is no "together" moment:

- Migrations run before or after the new code ships, never "simultaneously". Between those two moments, old code runs on the new schema (or the other way round).
- During a rolling deploy, old and new backend instances serve requests side by side for minutes. Two consecutive requests from the same user can land on different versions.
- Users' browsers hold the old version's JavaScript, sometimes for days if they never close the tab.
- A CDN may still serve cached HTML pointing to JS files that were deleted.

So the goal of fullstack CI/CD isn't just "build and deploy automatically" but **getting changes to production safely, repeatably and reversibly**, while **every combination of old and new versions that coexist keeps working**. The table below shows which combinations a system passes through during an ordinary deploy. Every row is a real state a user can hit, and the pipeline must make sure none of them breaks.

CI/CD basics and pipeline syntax are in [What CI/CD is](#/devops/fresher/ci-basics) and [Pipelines with GitHub Actions / GitLab CI](#/devops/junior/github-actions). This article focuses on what is specific to fullstack apps.
:::

| Thời điểm / Moment | Schema | Backend instances | Browser JS |
|---|---|---|---|
| Before deploy | v1 | all v1 | v1 |
| Migration done | v2 | all v1 | v1 |
| Rolling deploy halfway | v2 | v1 + v2 | v1 (some new visitors v2) |
| Backend done | v2 | all v2 | v1 + v2 |
| Days later | v2 | all v2 | mostly v2, a few old tabs v1 |

:::vi
## 2. Pipeline thực chất là gì: một đồ thị job chạy trên máy tạm

Trước khi bàn thứ tự các bước, cần hiểu một pipeline CI (GitHub Actions, GitLab CI...) thực sự chạy như thế nào bên dưới. Khi bạn push một commit hoặc mở PR:

1. **Sự kiện kích hoạt.** Nền tảng Git phát ra một event (`push`, `pull_request`). Hệ thống CI đọc file cấu hình pipeline **tại đúng commit đó**, nên mỗi nhánh có thể có pipeline khác nhau.
2. **Dựng đồ thị job.** Mỗi `job` là một nút. Khai báo `needs` (GitHub Actions) hay `stage`/`needs` (GitLab) tạo cạnh phụ thuộc. Job không phụ thuộc nhau thì chạy song song. Kết quả là một **DAG** (đồ thị có hướng không chu trình).
3. **Mỗi job nhận một runner sạch.** Với runner do nền tảng quản lý, mỗi job thường chạy trên một máy ảo hoặc container mới, trống trơn. Không có gì từ job trước còn lại: không có `node_modules`, không có file build. Đây là lý do pipeline lặp lại được (không phụ thuộc "máy ai đó còn file cũ"), nhưng cũng là lý do nó chậm nếu không cache.
4. **Chạy từng step tuần tự trong job.** Checkout code, cài runtime, cài dependency, chạy lệnh. Một step trả exit code khác 0 thì job thất bại và các step sau bị bỏ qua (trừ step có điều kiện như `if: failure()`).
5. **Truyền dữ liệu giữa các job** phải đi qua một kênh tường minh: **artifact** (upload file ở job A, download ở job B) hoặc **cache**. Hai thứ này khác nhau: artifact là *đầu ra* của lần chạy này và phải chính xác; cache là *tối ưu tốc độ*, mất cũng không sai, chỉ chậm.
6. **Báo trạng thái về PR.** Mỗi job gửi status check về commit. Branch protection có thể bắt buộc một số check phải xanh mới được merge.

Hiểu bước 3 và 5 giúp giải thích hầu hết các quyết định tối ưu pipeline: vì runner luôn sạch, ta phải cache thông minh; vì job tách biệt, ta phải build một lần rồi chuyển artifact thay vì build lại ở mỗi job.

Sơ đồ dưới đây là DAG của pipeline CI cho một PR trong monorepo fullstack. Các nút cùng hàng chạy song song; E2E chỉ bắt đầu khi build và các kiểm tra nhanh đều đã qua.
:::
:::en
## 2. What a pipeline really is: a job graph on throwaway machines

Before discussing step order, you need to understand how a CI pipeline (GitHub Actions, GitLab CI...) actually runs underneath. When you push a commit or open a PR:

1. **Trigger event.** The Git platform emits an event (`push`, `pull_request`). The CI system reads the pipeline config **at that exact commit**, so each branch can have a different pipeline.
2. **Build the job graph.** Each `job` is a node. Declaring `needs` (GitHub Actions) or `stage`/`needs` (GitLab) adds dependency edges. Jobs that don't depend on each other run in parallel. The result is a **DAG** (directed acyclic graph).
3. **Each job gets a clean runner.** With platform-hosted runners, each job usually runs on a fresh, empty VM or container. Nothing from a previous job is left: no `node_modules`, no build output. That's what makes pipelines repeatable (no "it works because someone's machine still has old files"), and also what makes them slow without caching.
4. **Steps run sequentially within a job.** Checkout, set up the runtime, install dependencies, run commands. A step with a non-zero exit code fails the job and later steps are skipped (except conditional ones like `if: failure()`).
5. **Passing data between jobs** needs an explicit channel: **artifacts** (upload a file in job A, download it in job B) or **cache**. They're different: an artifact is an *output* of this run and must be exact; a cache is a *speed optimization*, and losing it is never wrong, just slower.
6. **Report status to the PR.** Each job posts a status check on the commit. Branch protection can require certain checks to be green before merging.

Steps 3 and 5 explain most pipeline optimization decisions: because runners are always clean, you must cache cleverly; because jobs are isolated, you build once and pass the artifact on instead of rebuilding in every job.

The diagram below is the CI DAG for a PR in a fullstack monorepo. Nodes on the same level run in parallel; E2E only starts once the build and the fast checks have passed.
:::

```mermaid
flowchart TD
    E["pull_request event"] --> I["install deps (cached store)"]
    I --> L["lint + typecheck"]
    I --> U["unit tests FE + BE"]
    I --> IT["API integration tests + Postgres service"]
    I --> C["contract / OpenAPI diff"]
    I --> B["build web + api"]
    B --> E2E["E2E critical flows on built output"]
    L --> E2E
    U --> E2E
    IT --> E2E
    C --> E2E
    E2E --> S["required status checks green"]
    S --> M["merge allowed"]
```

:::vi
## 3. Từng bước CI và lý do của thứ tự

Nguyên tắc sắp xếp là **thất bại nhanh và rẻ**: bước tốn ít thời gian và bắt được nhiều lỗi chạy trước; bước đắt chạy sau và chỉ khi các bước trước đã qua. Đi qua từng bước:

1. **Cài dependency từ lockfile** (`npm ci`, `pnpm install --frozen-lockfile`). Cờ "frozen" bắt buộc cài **đúng** phiên bản trong lockfile và thất bại nếu `package.json` và lockfile lệch nhau. Không có nó, CI có thể âm thầm cài một bản patch mới hơn máy dev, và bạn test một thứ khác với thứ dev đã chạy.
2. **Kiểm tra tĩnh**: lint, format, type-check. Chỉ mất chừng vài chục giây đến vài phút nhưng bắt được cả lớp lỗi (gọi sai kiểu dữ liệu API, import thiếu). Với fullstack, type-check đặc biệt giá trị khi frontend và backend dùng chung type: đổi kiểu trả về ở backend sẽ làm type-check frontend đỏ ngay trong PR đó.
3. **Unit test** cho cả frontend và backend. Không cần mạng, không cần database, nên nhanh và ổn định.
4. **Integration test backend với database thật.** CI dựng một container PostgreSQL (service container), chạy **toàn bộ migration từ đầu**, rồi chạy test gọi API thật xuống database. Bước này chứng minh hai điều mà unit test không chứng minh được: migration áp dụng được trên database trống, và query SQL thật sự chạy đúng.
5. **Contract check.** So sánh spec OpenAPI (hoặc schema GraphQL) của PR với nhánh chính để phát hiện thay đổi phá vỡ: xoá trường, đổi kiểu, thêm tham số bắt buộc. Đây là lưới an toàn cho tình huống ở phần 1, nơi frontend cũ vẫn gọi backend mới. Xem [Test fullstack](#/fullstack/middle/fullstack-testing).
6. **Build.** Với monorepo, chỉ build phần bị ảnh hưởng bởi thay đổi ([Monorepo](#/fullstack/middle/monorepo)). Đầu ra build được upload làm artifact để job E2E dùng lại, không build lần hai.
7. **E2E test** một bộ nhỏ luồng quan trọng (đăng nhập, thanh toán, tạo dữ liệu chính) chạy trên **bản build thật**, không phải dev server. Dev server có hành vi khác (không minify, không chia chunk giống production), nên lỗi build-only sẽ lọt qua.
8. **Bảo mật**: quét dependency có lỗ hổng đã biết, quét secret bị commit nhầm. Bước này độc lập nên có thể chạy song song với mọi thứ.

**Cache hoạt động thế nào.** Cache trong CI là kho key-value: key thường là hash của lockfile (cộng hệ điều hành, phiên bản runtime), value là thư mục store của package manager. Đầu job, CI tìm key khớp; nếu có (cache hit) thì giải nén, `install` chỉ cần liên kết file nên rất nhanh. Nếu lockfile đổi, hash đổi, key không khớp (cache miss), `install` tải lại từ registry và cuối job lưu cache mới. Đây là lý do nên cache **store** của package manager thay vì `node_modules`: store chứa các gói theo nội dung, an toàn để dùng lại giữa các lần cài khác nhau.

Task runner của monorepo (Turborepo, Nx) thêm một tầng cache nữa: **cache theo task**. Key là hash của input của task (file nguồn, dependency, biến môi trường khai báo); nếu đã từng chạy với đúng input đó, nó lấy lại output và log thay vì chạy lại. Remote cache cho phép CI và máy dev chia sẻ kết quả.
:::
:::en
## 3. Each CI step and why the order matters

The ordering principle is **fail fast and cheap**: steps that take little time and catch a lot go first; expensive ones go later and only run once the earlier ones pass. Step by step:

1. **Install dependencies from the lockfile** (`npm ci`, `pnpm install --frozen-lockfile`). The "frozen" flag forces installing **exactly** the versions in the lockfile and fails if `package.json` and the lockfile disagree. Without it, CI may silently install a newer patch than the dev machine, and you test something different from what the developer ran.
2. **Static checks**: lint, format, type-check. They take tens of seconds to a few minutes but catch whole classes of bugs (using an API response with the wrong type, a missing import). In fullstack apps, type-checking is especially valuable when frontend and backend share types: changing a backend return type turns the frontend type-check red in the same PR.
3. **Unit tests** for frontend and backend. No network, no database, so fast and stable.
4. **Backend integration tests against a real database.** CI starts a PostgreSQL container (a service container), runs **all migrations from scratch**, then runs tests that call the real API down to the database. This proves two things unit tests can't: migrations apply on an empty database, and the SQL actually works.
5. **Contract check.** Compare the PR's OpenAPI spec (or GraphQL schema) with the main branch to detect breaking changes: removed fields, changed types, new required parameters. It's the safety net for the section 1 situation where an old frontend still calls the new backend. See [Fullstack testing](#/fullstack/middle/fullstack-testing).
6. **Build.** In a monorepo, build only what the change affects ([Monorepos](#/fullstack/middle/monorepo)). The build output is uploaded as an artifact for the E2E job to reuse, not built twice.
7. **E2E tests**: a small set of critical flows (login, checkout, creating the main entity) against the **real build**, not a dev server. Dev servers behave differently (no minification, different chunking), so build-only bugs would slip through.
8. **Security**: scan dependencies for known vulnerabilities, scan for accidentally committed secrets. It's independent, so it can run in parallel with everything else.

**How caching works.** A CI cache is a key-value store: the key is usually a hash of the lockfile (plus OS and runtime version), the value is the package manager's store directory. At the start of a job, CI looks for a matching key; on a cache hit it restores it and `install` only has to link files, which is fast. If the lockfile changes, the hash changes, the key doesn't match (cache miss), `install` downloads from the registry and the job saves a new cache at the end. That's why you cache the package manager's **store** rather than `node_modules`: the store holds packages by content and is safe to reuse across different installs.

Monorepo task runners (Turborepo, Nx) add another layer: **task-level caching**. The key is a hash of the task's inputs (source files, dependencies, declared env vars); if the task already ran with exactly those inputs, the runner replays the output and logs instead of running it again. A remote cache lets CI and developer machines share results.
:::

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]

jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }   # cache key derived from the lockfile hash
      - run: pnpm install --frozen-lockfile
      - run: pnpm turbo run lint typecheck test --affected

  api-integration:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env: { POSTGRES_PASSWORD: test }
        ports: ['5432:5432']
        options: >-
          --health-cmd pg_isready --health-interval 5s --health-retries 10
    env:
      DATABASE_URL: postgres://postgres:test@localhost:5432/postgres
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter api migrate:up      # migrations must apply cleanly from zero
      - run: pnpm --filter api test:integration

  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm turbo run build
      - uses: actions/upload-artifact@v4       # hand the exact build to the e2e job
        with: { name: build, path: 'apps/*/dist' }

  e2e:
    needs: [checks, api-integration, build]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - uses: actions/download-artifact@v4
        with: { name: build, path: apps }
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm e2e                           # starts api + web from the built output, runs critical flows
      - uses: actions/upload-artifact@v4
        if: failure()
        with: { name: playwright-report, path: apps/web/playwright-report }
```

:::vi
## 4. CD: build một lần, đưa artifact qua các môi trường

Sau khi merge, phần CD đưa thay đổi lên các môi trường. Nguyên tắc trung tâm là **build một lần, deploy nhiều nơi** (build once, deploy many). Cụ thể nó diễn ra thế nào:

1. **Build ra artifact bất biến.** Với backend, đó là một Docker image gắn tag theo commit SHA (`api:3f9a1c2`). Registry còn gán cho image một **digest** (hash nội dung, dạng `sha256:...`). Tag có thể bị ghi đè, digest thì không; deploy theo digest đảm bảo chạy đúng từng byte đã test. Với frontend tĩnh, artifact là thư mục build đã upload lên storage theo prefix phiên bản.
2. **Deploy artifact đó lên staging** với cấu hình staging (biến môi trường, secret). Chạy smoke test và, nếu có, E2E trên staging.
3. **Promote (thăng cấp) cùng artifact đó lên production**, chỉ đổi cấu hình. Không build lại. Nếu build lại cho production, bạn đang deploy một thứ chưa từng được test: dependency có thể đã thay đổi, base image có thể đã được cập nhật, và lỗi "staging chạy được, production thì không" trở nên không thể giải thích.
4. **Chạy migration** như một job riêng, trước khi code mới nhận traffic (theo nguyên tắc ở phần 6).
5. **Deploy backend, rồi frontend** (với thay đổi thêm tính năng).
6. **Smoke test production và theo dõi metric** trong một khoảng thời gian; tự động hoặc thủ công rollback nếu tỉ lệ lỗi tăng.

**Migration chạy ở đâu?** Thường là một job riêng trong pipeline trước bước deploy, hoặc một job chạy một lần trong cluster (ví dụ Kubernetes Job). Không nên để mỗi instance app tự chạy migration khi khởi động. Lý do: với 10 instance khởi động cùng lúc, cả 10 cùng thử chạy migration và tranh nhau (trừ khi công cụ migration có khoá, nhiều công cụ dùng advisory lock hoặc bảng khoá); thêm nữa, một migration lỗi làm mọi instance không khởi động được, biến lỗi schema thành sự cố sập toàn bộ service.

Sơ đồ dưới đây theo dõi một commit từ lúc merge đến lúc ổn định trên production. Chú ý cùng một digest image đi qua cả staging và production.
:::
:::en
## 4. CD: build once, promote the artifact through environments

After merge, CD moves the change through environments. The central principle is **build once, deploy many**. Here's how it actually plays out:

1. **Build an immutable artifact.** For the backend, a Docker image tagged with the commit SHA (`api:3f9a1c2`). The registry also gives the image a **digest** (a content hash, `sha256:...`). Tags can be overwritten, digests can't; deploying by digest guarantees you run exactly the bytes you tested. For a static frontend, the artifact is the build folder uploaded to storage under a version prefix.
2. **Deploy that artifact to staging** with staging config (env vars, secrets). Run smoke tests and, if you have them, E2E against staging.
3. **Promote the same artifact to production**, changing only configuration. No rebuild. If you rebuild for production, you deploy something never tested: dependencies may have shifted, the base image may have been updated, and "works on staging, broken in production" becomes inexplicable.
4. **Run migrations** as a separate job, before the new code takes traffic (following the rules in section 6).
5. **Deploy the backend, then the frontend** (for additive changes).
6. **Smoke-test production and watch metrics** for a while; roll back automatically or manually if the error rate climbs.

**Where do migrations run?** Usually as a separate pipeline job before the deploy step, or a one-off job in the cluster (e.g. a Kubernetes Job). Don't have every app instance run migrations on startup. Why: with 10 instances booting at once, all 10 try to migrate and race each other (unless the migration tool takes a lock; many use an advisory lock or a lock table); and a failing migration stops every instance from starting, turning a schema bug into a full outage.

The diagram below follows one commit from merge to settled in production. Note that the same image digest travels through both staging and production.
:::

```mermaid
sequenceDiagram
    participant G as Git main
    participant CI as CI pipeline
    participant R as Image registry
    participant S as Staging
    participant DB as Prod database
    participant P as Production
    G->>CI: merge commit 3f9a1c2
    CI->>CI: build image once
    CI->>R: push api 3f9a1c2 with digest
    CI->>S: deploy digest with staging config
    S-->>CI: smoke tests pass
    CI->>DB: run migration job (expand only)
    DB-->>CI: migration ok
    CI->>P: rolling deploy same digest
    P-->>CI: health checks pass
    CI->>P: upload new web assets, then switch index.html
    Note over CI,P: watch error rate and latency, roll back if needed
```

:::vi
## 5. Preview environment: vòng đời một môi trường tạm

**Preview environment** (môi trường xem trước) là một bản deploy tạm cho mỗi PR, có URL riêng. Với frontend tĩnh hoặc Next.js trên nền tảng như Vercel, Netlify, việc này gần như có sẵn. Khó khăn thật nằm ở **backend và dữ liệu**. Vòng đời của một preview đầy đủ đi qua các bước:

1. **PR mở:** pipeline build artifact của PR, tạo một namespace hoặc môi trường riêng đặt tên theo số PR (`pr-482`).
2. **Cấp dữ liệu:** tạo database riêng. Có hai cách. Một là **database branching**: một số dịch vụ PostgreSQL managed có thể tạo "nhánh" database nhanh từ một snapshot nhờ copy-on-write, nên nhánh ban đầu không tốn thêm dung lượng. Hai là dựng container database rồi chạy migration và seed dữ liệu giả.
3. **Chạy migration của PR** trên database đó. Nếu migration lỗi, bạn biết ngay trên preview chứ không phải trên staging.
4. **Deploy backend và frontend**, nối frontend với backend của chính PR qua cấu hình runtime. Đăng URL lên PR.
5. **Mỗi lần push thêm:** cập nhật lại môi trường (build, migrate, deploy). Nếu migration không chạy lại được trên dữ liệu cũ, đơn giản nhất là tạo lại database.
6. **PR đóng hoặc merge:** huỷ toàn bộ: app, database, DNS. Nếu bỏ quên bước này, chi phí tăng dần theo số PR.

Các câu hỏi thiết kế cần trả lời:
- **Preview frontend trỏ tới backend nào?** Trỏ vào staging dùng chung thì đơn giản và rẻ, nhưng PR có thay đổi API sẽ không test được. Backend riêng cho mỗi PR thì đầy đủ nhưng tốn hơn. Nhiều team chọn kết hợp: chỉ tạo backend riêng khi PR chạm vào code backend.
- **Bảo mật:** preview không được dùng dữ liệu production thật hoặc secret production, và nên có bảo vệ truy cập (đăng nhập, IP allowlist), vì URL preview dễ bị chia sẻ ra ngoài.

Lợi ích lớn: designer, PM và QA xem được thay đổi trước khi merge, và E2E test chạy trên môi trường giống thật thay vì trên runner CI.
:::
:::en
## 5. Preview environments: the life of a temporary environment

A **preview environment** is a temporary deployment per PR with its own URL. For static frontends or Next.js on platforms like Vercel or Netlify, this is close to built in. The real difficulty is **the backend and data**. A complete preview goes through these steps:

1. **PR opened:** the pipeline builds the PR's artifact and creates a dedicated namespace or environment named after the PR number (`pr-482`).
2. **Provision data:** create a dedicated database. Two options. One is **database branching**: some managed PostgreSQL services can create a database "branch" quickly from a snapshot using copy-on-write, so a fresh branch takes no extra storage. The other is starting a database container, then running migrations and seeding fake data.
3. **Run the PR's migrations** on that database. If a migration fails, you find out on the preview, not on staging.
4. **Deploy backend and frontend**, wiring the frontend to the PR's own backend via runtime config. Post the URL on the PR.
5. **On every new push:** update the environment (build, migrate, deploy). If migrations can't re-run on the existing data, the simplest fix is recreating the database.
6. **PR closed or merged:** tear everything down: app, database, DNS. Forget this and costs creep up with every PR.

Design questions you must answer:
- **Which backend does the preview frontend talk to?** A shared staging is simple and cheap, but PRs that change the API can't be tested. A backend per PR is complete but costs more. Many teams combine them: only spin up a dedicated backend when the PR touches backend code.
- **Security:** previews must not use real production data or production secrets, and should have access protection (login, IP allowlist), because preview URLs get shared around easily.

The big win: designers, PMs and QA can see changes before merge, and E2E tests run against a realistic environment instead of a CI runner.
:::

```mermaid
stateDiagram-v2
    [*] --> Provisioning: PR opened
    Provisioning --> Migrating: namespace and DB branch created
    Migrating --> Live: migrations applied, apps deployed
    Migrating --> Failed: migration error
    Live --> Migrating: new commit pushed
    Failed --> Migrating: fix pushed
    Live --> TearingDown: PR closed or merged
    Failed --> TearingDown: PR closed
    TearingDown --> [*]
```

:::vi
## 6. Migration và thứ tự deploy: expand/contract từng bước

Quy tắc vàng: **mỗi bước deploy phải tương thích với phiên bản ngay trước và ngay sau nó**. Nhìn lại bảng ở phần 1: luôn có lúc code cũ chạy trên schema mới, và lúc backend cũ cùng chạy với backend mới. Từ đó suy ra:

**Migration phải tương thích ngược với code đang chạy.** Migration chạy trước khi code mới lên, nên code cũ phải chạy được trên schema mới. Đổi tên cột `name` thành `full_name` trong một bước sẽ làm code cũ gãy ngay: mọi câu `SELECT name` trả lỗi "column does not exist". Cách làm là **expand/contract** (mở rộng rồi thu hẹp), chia thay đổi phá vỡ thành nhiều bước không phá vỡ:

1. **Expand:** thêm cột mới `full_name`, cho phép NULL. Code cũ không biết cột này, vẫn chạy bình thường.
2. **Ghi kép:** deploy code ghi vào cả hai cột, vẫn đọc cột cũ.
3. **Backfill:** chép dữ liệu cũ sang cột mới theo lô (ví dụ mỗi lần vài nghìn dòng), để không giữ khoá lâu và không tạo một transaction khổng lồ.
4. **Chuyển đọc:** deploy code đọc từ cột mới, vẫn ghi cả hai để nếu phải rollback về bước 2, dữ liệu vẫn đúng.
5. **Ngừng ghi cột cũ.**
6. **Contract:** khi chắc chắn không còn code nào (kể cả job nền, báo cáo) dùng cột cũ, xoá nó ở một lần deploy sau.

Bảng trạng thái dưới đây cho thấy ở mỗi bước, phiên bản code trước đó vẫn chạy được trên schema hiện tại. Đó chính là điều kiện để rollback an toàn bất cứ lúc nào. Chi tiết kỹ thuật (khoá bảng, tạo index không khoá...) ở [Migration schema không downtime](#/backend/senior/zero-downtime-migration).

**Backend trước, frontend sau** với thay đổi thêm tính năng: API mới phải có sẵn trước khi UI gọi nó, và API mới phải tương thích ngược để frontend cũ (đang nằm trong tab của người dùng) vẫn chạy. Khi **gỡ** một tính năng thì ngược lại: gỡ frontend trước, đợi client cũ hết (theo dõi log xem endpoint cũ còn được gọi không), rồi mới gỡ API. Đây cùng là expand/contract, chỉ áp dụng cho API thay vì schema.

**Feature flag tách deploy khỏi release**: code mới lên production nhưng tắt, bật dần sau khi kiểm tra. Nhờ đó thứ tự deploy bớt căng: frontend có thể deploy cùng lúc với backend, vì phần UI mới chỉ hiện khi flag bật, mà flag chỉ bật khi backend đã sẵn sàng. Xem [Feature flag và triển khai dần](#/fullstack/senior/feature-flags).
:::
:::en
## 6. Migrations and deploy order: expand/contract step by step

The golden rule: **each deploy step must be compatible with the version just before and just after it**. Look back at the section 1 table: there is always a moment when old code runs on the new schema, and a moment when old and new backends run together. From that:

**Migrations must be backward-compatible with the running code.** Migrations run before the new code ships, so old code must work on the new schema. Renaming column `name` to `full_name` in one step breaks the old code instantly: every `SELECT name` fails with "column does not exist". The approach is **expand/contract**, splitting a breaking change into several non-breaking steps:

1. **Expand:** add the new `full_name` column, nullable. Old code doesn't know about it and keeps working.
2. **Dual write:** deploy code that writes to both columns and still reads the old one.
3. **Backfill:** copy old data into the new column in batches (a few thousand rows at a time, say), so you don't hold locks for long or build one giant transaction.
4. **Switch reads:** deploy code that reads from the new column and still writes both, so that rolling back to step 2 keeps data correct.
5. **Stop writing the old column.**
6. **Contract:** once you're sure no code (including background jobs and reports) uses the old column, drop it in a later deploy.

The state table below shows that at every step, the previous code version still runs on the current schema. That is exactly the condition for being able to roll back safely at any moment. The technical details (table locks, non-blocking index creation...) are in [Zero-downtime schema migrations](#/backend/senior/zero-downtime-migration).

**Backend first, frontend second** for additive changes: the new API must exist before the UI calls it, and it must be backward-compatible so the old frontend (still sitting in users' tabs) keeps working. When **removing** a feature it's the reverse: remove the frontend first, wait for old clients to drain (check logs for calls to the old endpoint), then remove the API. It's the same expand/contract idea applied to the API instead of the schema.

**Feature flags decouple deploy from release**: new code ships to production switched off, then is turned on gradually after verification. That relaxes deploy ordering: the frontend can ship together with the backend, because the new UI only shows when the flag is on, and the flag only goes on once the backend is ready. See [Feature flags and gradual rollout](#/fullstack/senior/feature-flags).
:::

| Bước / Step | Schema | Code reads | Code writes | Previous code still works? |
|---|---|---|---|---|
| 0. Start | `name` | `name` | `name` | — |
| 1. Expand | `name`, `full_name` NULL | `name` | `name` | ✅ ignores new column |
| 2. Dual write | same | `name` | both | ✅ v0 only writes `name`, backfill fixes gaps |
| 3. Backfill | same, data copied | `name` | both | ✅ |
| 4. Switch reads | same | `full_name` | both | ✅ v2 reads `name`, still filled |
| 5. Stop old writes | same | `full_name` | `full_name` | ⚠️ v4 still works; v2 would read stale `name` |
| 6. Contract | `full_name` | `full_name` | `full_name` | ✅ v5 never touches `name` |

```mermaid
flowchart LR
    A["Expand: add full_name nullable"] --> B["Deploy dual write"]
    B --> C["Backfill in batches"]
    C --> D["Deploy read from full_name"]
    D --> E["Stop writing name"]
    E --> F["Contract: drop name"]
    B -. "rollback safe" .-> A
    D -. "rollback safe" .-> B
```

:::vi
## 7. Những vấn đề riêng của frontend khi deploy

Backend chỉ có một nơi chạy: server của bạn. Frontend thì chạy trong hàng nghìn trình duyệt bạn không kiểm soát. Đó là nguồn gốc của các lỗi deploy chỉ frontend mới có.

**Version skew và lỗi tải chunk.** Hãy đi qua cơ chế từng bước:

1. Hôm qua, người dùng mở trang. Trình duyệt tải `index.html` phiên bản v1, trong đó tham chiếu `main.v1hash.js`. File này chứa bảng ánh xạ: route `/settings` thì tải `settings.aaa111.js`.
2. Sáng nay bạn deploy v2. Bundler sinh file mới với hash mới (`settings.bbb222.js`) vì nội dung thay đổi. Nếu bước deploy **thay thế toàn bộ thư mục** asset, file `settings.aaa111.js` biến mất.
3. Người dùng (vẫn tab cũ) bấm vào Settings. Code v1 trong bộ nhớ gọi `import('./settings.aaa111.js')`.
4. Server trả 404 (hoặc tệ hơn, trả `index.html` với status 200 do cấu hình SPA fallback, làm trình duyệt cố parse HTML như JS). Dynamic import bị reject, trang lỗi trắng.

Cách xử lý, theo lớp:
- **Giữ lại asset cũ** một thời gian: upload asset mới bên cạnh, không xoá thư mục cũ ngay. Vì tên file có hash, file cũ và mới không bao giờ trùng tên nên chúng cùng tồn tại được.
- **Cấu hình fallback đúng**: request tới `/assets/*` không tồn tại phải trả 404 thật, không trả `index.html`.
- **Bắt lỗi tải chunk ở client** và reload trang một lần để nhận v2, có cờ chống vòng lặp reload.
- **Giữ API tương thích ngược**, vì code v1 trong tab cũ vẫn gọi API.

**Cache: asset có hash và HTML.** Asset có hash trong tên file (`app.3f9a1c.js`) được cache rất lâu với `Cache-Control: public, max-age=31536000, immutable`: nội dung đổi thì tên đổi, nên không bao giờ có chuyện cache cũ sai. Còn `index.html` (tên cố định) phải dùng `no-cache` hoặc max-age rất ngắn, vì nó là "con trỏ" tới phiên bản hiện tại. Nếu HTML bị cache lâu ở CDN, người dùng sẽ không thấy bản mới cho tới khi cache hết hạn. Xem [HTTP cache và CDN cho frontend](#/frontend/middle/http-caching-frontend).

**Thứ tự upload.** Upload asset mới lên CDN/storage **trước**, rồi mới chuyển HTML sang trỏ tới chúng. Làm ngược lại thì có một khoảng thời gian HTML mới trỏ tới file chưa tồn tại, và mọi người dùng mới đều nhận trang lỗi. Với CDN, sau khi đổi HTML có thể cần purge (xoá cache) đường dẫn HTML.

**Biến môi trường lúc build.** Biến public của frontend (như `NEXT_PUBLIC_*`, `VITE_*`) được bundler **thay thế bằng chuỗi cố định** trong bundle lúc build. Bundle build cho staging chứa sẵn chuỗi URL staging. Điều này mâu thuẫn trực tiếp với "build một lần, deploy nhiều nơi". Giải pháp: cấu hình runtime (frontend tải `config.json` theo môi trường khi khởi động, hoặc server chèn một đoạn cấu hình vào HTML khi phục vụ), hoặc chấp nhận build riêng mỗi môi trường từ cùng commit và lockfile, hiểu rõ đánh đổi. Xem [Biến môi trường và cấu hình](#/fullstack/fresher/env-config).
:::
:::en
## 7. Frontend-specific deploy problems

The backend runs in one place: your servers. The frontend runs in thousands of browsers you don't control. That is the source of deploy bugs only frontends have.

**Version skew and chunk load errors.** Let's walk through the mechanism:

1. Yesterday a user opened the page. The browser loaded `index.html` v1, which references `main.v1hash.js`. That file contains a mapping: route `/settings` loads `settings.aaa111.js`.
2. This morning you deploy v2. The bundler emits new files with new hashes (`settings.bbb222.js`) because the content changed. If the deploy **replaces the whole asset folder**, `settings.aaa111.js` disappears.
3. The user (still on the old tab) clicks Settings. The v1 code in memory calls `import('./settings.aaa111.js')`.
4. The server returns 404 (or worse, returns `index.html` with status 200 because of an SPA fallback rule, so the browser tries to parse HTML as JS). The dynamic import rejects and the page goes blank.

Fixes, in layers:
- **Keep old assets** for a while: upload new assets alongside, don't delete the old folder right away. Because filenames are hashed, old and new files never collide, so they can coexist.
- **Configure the fallback correctly**: a request to a missing `/assets/*` file must return a real 404, not `index.html`.
- **Catch chunk load errors on the client** and reload once to pick up v2, with a guard against reload loops.
- **Keep the API backward-compatible**, because v1 code in old tabs still calls it.

**Caching: hashed assets vs HTML.** Assets with a hash in the filename (`app.3f9a1c.js`) are cached for a very long time with `Cache-Control: public, max-age=31536000, immutable`: if the content changes, the name changes, so a cached copy is never wrong. But `index.html` (fixed name) must use `no-cache` or a very short max-age, because it is the "pointer" to the current version. If HTML is cached long at the CDN, users won't see the new release until the cache expires. See [HTTP caching and CDNs for the frontend](#/frontend/middle/http-caching-frontend).

**Upload order.** Upload new assets to the CDN/storage **first**, then switch HTML to point to them. Do it the other way and there's a window where new HTML references files that don't exist yet, and every new visitor gets a broken page. With a CDN you may also need to purge the HTML path after switching.

**Build-time environment variables.** Public frontend variables (like `NEXT_PUBLIC_*`, `VITE_*`) are **replaced with literal strings** in the bundle at build time. A bundle built for staging has the staging URL baked in. That directly contradicts "build once, deploy many". Solutions: runtime configuration (the frontend loads a per-environment `config.json` at startup, or the server injects a config snippet into the HTML when serving it), or accept a build per environment from the same commit and lockfile, understanding the trade-off. See [Environment variables and configuration](#/fullstack/fresher/env-config).
:::

```ts
// Client: recover from a deleted chunk after a deploy (works with React.lazy / dynamic import)
export function lazyWithReload<T>(load: () => Promise<T>): () => Promise<T> {
  return async () => {
    const key = 'reloaded-after-chunk-error'
    try {
      const mod = await load()
      sessionStorage.removeItem(key) // a successful load resets the guard
      return mod
    } catch (err) {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1') // guard against reload loops
        window.location.reload()
      }
      throw err
    }
  }
}

// const Settings = React.lazy(lazyWithReload(() => import('./pages/Settings')))

// Runtime config instead of build-time env: same bundle in every environment
export async function loadConfig(): Promise<{ apiUrl: string }> {
  const res = await fetch('/config.json', { cache: 'no-store' })
  if (!res.ok) throw new Error(`config load failed: ${res.status}`)
  return res.json()
}
```

:::vi
## 8. Rollback và quan sát sau deploy

**Rollback code dễ, rollback dữ liệu khó.** Quay về image cũ chỉ là đổi digest đang chạy, mất vài giây đến vài phút. Nhưng nếu migration đã xoá cột hoặc biến đổi dữ liệu, image cũ không chạy được nữa, và dữ liệu đã ghi bởi phiên bản mới có thể không đọc được bởi phiên bản cũ. Đây là lý do expand/contract quan trọng: ở mọi thời điểm, phiên bản trước vẫn chạy được trên schema hiện tại, nên rollback chỉ là rollback code. Nhiều team chọn **roll forward** (sửa nhanh và deploy tiếp) thay vì viết migration "down", vì migration down hiếm khi được test và có thể làm mất dữ liệu.

**Một rollback tự động hoạt động thế nào**, ví dụ với canary:
1. Phiên bản mới nhận một phần nhỏ traffic (ví dụ vài phần trăm).
2. Hệ thống so sánh metric của canary với phiên bản ổn định: tỉ lệ lỗi 5xx, độ trễ p95/p99, các metric nghiệp vụ.
3. Nếu canary tệ hơn ngưỡng đã đặt trong một khoảng thời gian, traffic được chuyển hết về phiên bản cũ và deploy bị đánh dấu thất bại.
4. Nếu ổn, tăng dần tỉ lệ cho tới 100%.

Xem [Chiến lược deploy](#/devops/middle/deploy-strategies) cho blue-green, canary và rolling.

**Gắn phiên bản vào mọi thứ**: header response, log, error tracking, metric đều ghi commit SHA. Phía frontend, gửi phiên bản bundle kèm báo cáo lỗi. Khi lỗi tăng, bạn biết ngay phiên bản nào gây ra, và có thể phân biệt "lỗi từ tab cũ chạy v1" với "lỗi của v2".

**Smoke test tự động sau deploy**: gọi health check, đăng nhập bằng tài khoản test, đi qua một luồng chính. Health check nên kiểm tra cả kết nối database và các phụ thuộc thiết yếu, không chỉ trả "ok" cố định.

**Secret**: lưu trong secret manager của CI hoặc cloud, không đặt trong repo; dùng xác thực OIDC giữa CI và cloud thay cho key dài hạn khi nền tảng hỗ trợ. Với OIDC, CI xin một token ngắn hạn cho đúng lần chạy đó, cloud kiểm tra token (repo nào, nhánh nào) rồi cấp quyền tạm, nên không có key nào bị lộ nếu log bị rò. Xem [Quản lý secret](#/devops/middle/secrets).
:::
:::en
## 8. Rollback and post-deploy observation

**Rolling back code is easy, rolling back data is hard.** Going back to the old image is just switching the running digest, seconds to minutes. But if a migration dropped a column or transformed data, the old image no longer works, and data written by the new version may be unreadable by the old one. That's why expand/contract matters: at every point the previous version still runs on the current schema, so a rollback is only a code rollback. Many teams prefer **rolling forward** (quick fix and redeploy) over writing "down" migrations, because down migrations are rarely tested and can lose data.

**How an automated rollback works**, e.g. with a canary:
1. The new version gets a small slice of traffic (a few percent, say).
2. The system compares the canary's metrics with the stable version: 5xx error rate, p95/p99 latency, business metrics.
3. If the canary is worse than the configured threshold for some period, all traffic shifts back to the old version and the deploy is marked failed.
4. If it's healthy, the share increases step by step to 100%.

See [Deploy strategies](#/devops/middle/deploy-strategies) for blue-green, canary and rolling.

**Stamp the version on everything**: response headers, logs, error tracking and metrics all record the commit SHA. On the frontend, send the bundle version with error reports. When errors spike, you know which version did it, and you can tell "errors from old tabs running v1" apart from "bugs in v2".

**Automated post-deploy smoke tests**: hit the health check, log in with a test account, walk one main flow. The health check should verify the database connection and essential dependencies, not just return a hard-coded "ok".

**Secrets**: keep them in the CI or cloud secret manager, not the repo; use OIDC federation between CI and cloud instead of long-lived keys where the platform supports it. With OIDC, CI requests a short-lived token for that specific run, the cloud verifies the token (which repo, which branch) and grants temporary permissions, so no key leaks if logs do. See [Secrets management](#/devops/middle/secrets).
:::

:::vi
## 9. Lỗi hay gặp

- **Build lại artifact cho từng môi trường** rồi deploy bản chưa từng được test.
- **Migration phá vỡ trong một bước** (đổi tên, xoá cột, thêm cột `NOT NULL` không có default) trong khi code cũ còn chạy.
- **Để mỗi instance tự chạy migration khi khởi động**, dẫn tới tranh chấp và sập toàn bộ nếu migration lỗi.
- **Deploy frontend trước backend** khi frontend cần API mới.
- **Xoá asset cũ ngay khi deploy**, hoặc SPA fallback trả `index.html` cho file JS thiếu, làm người dùng đang mở tab gặp lỗi tải chunk.
- **Cache `index.html` lâu ở CDN**, người dùng không nhận được bản mới.
- **Cache `node_modules` với key không gắn lockfile**, dẫn tới cài lệch phiên bản khó giải thích.
- **E2E test chạy mọi thứ, mất 40 phút, hay flaky**, khiến team bỏ qua kết quả. Giữ E2E cho luồng quan trọng, đẩy phần còn lại xuống tầng test thấp hơn.
- **Không có cách rollback** đã được tập dượt; đến lúc cần mới phát hiện không quay lại được.
:::
:::en
## 9. Common mistakes

- **Rebuilding artifacts per environment** and deploying something never tested.
- **Breaking migrations in one step** (rename, drop column, add a `NOT NULL` column without a default) while old code is still running.
- **Letting every instance run migrations on startup**, causing races and a full outage if the migration fails.
- **Deploying the frontend before the backend** when the frontend needs a new API.
- **Deleting old assets on deploy**, or an SPA fallback returning `index.html` for missing JS files, so users with open tabs hit chunk load errors.
- **Caching `index.html` for long at the CDN**, so users never get the new release.
- **Caching `node_modules` with a key not tied to the lockfile**, leading to mysterious version mismatches.
- **E2E suites that test everything, take 40 minutes and flake**, so the team ignores them. Keep E2E for critical flows and push the rest to lower test levels.
- **No rehearsed rollback**; you discover you can't go back exactly when you need to.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Bạn cần đổi tên cột "name" thành "full_name" trên bảng users đang có traffic. Bạn deploy thế nào? / You need to rename column "name" to "full_name" on a live users table. How do you deploy it?</summary>

:::vi
Tôi không đổi tên trực tiếp vì code đang chạy sẽ gãy ngay khi migration xong. Tôi làm theo expand/contract qua nhiều lần deploy. Lần 1: thêm cột `full_name` nullable, rồi deploy code ghi vào cả hai cột, vẫn đọc cột cũ. Sau đó chạy backfill theo lô để chép dữ liệu cũ mà không khoá bảng lâu. Lần 2: code đọc từ `full_name`, vẫn ghi cả hai để có thể rollback. Lần 3: ngừng ghi cột cũ. Lần 4: khi chắc chắn không còn gì dùng `name`, kể cả job nền và báo cáo, mới xoá cột. Ở mọi bước, phiên bản trước đó vẫn chạy được trên schema hiện tại nên rollback chỉ là rollback code. API trả về cho frontend cũng giữ tương thích, ví dụ trả cả hai trường trong giai đoạn chuyển tiếp, vì tab cũ vẫn đọc trường cũ.
:::
:::en
I don't rename directly because running code would break the moment the migration finishes. I use expand/contract across several deploys. Deploy 1: add a nullable `full_name` column, then deploy code that writes to both and still reads the old one. Then a batched backfill copies existing data without long table locks. Deploy 2: code reads from `full_name`, still writes both so rollback works. Deploy 3: stop writing the old column. Deploy 4: once nothing uses `name`, including background jobs and reports, drop it. At every step the previous version still runs on the current schema, so a rollback is only a code rollback. The API response stays compatible too, for example returning both fields during the transition, since old tabs still read the old field.
:::

</details>

<details>
<summary>Q2. Sau mỗi lần deploy, một số người dùng gặp lỗi "Loading chunk failed". Vì sao và sửa thế nào? / After each deploy, some users get "Loading chunk failed". Why, and how do you fix it?</summary>

:::vi
Người dùng đang mở trang từ phiên bản cũ; JS chính trong bộ nhớ của họ chứa bảng ánh xạ tới các chunk có hash cũ. Deploy mới xoá các file đó, nên khi họ chuyển sang route lazy-load, trình duyệt tải chunk cũ và nhận 404, hoặc nhận `index.html` nếu SPA fallback cấu hình sai. Cách sửa: giữ lại asset của vài phiên bản trước (upload thêm, không thay thế toàn bộ thư mục, tên có hash nên không đụng nhau), cấu hình để file asset thiếu trả 404 thật, đảm bảo `index.html` không bị cache lâu để người dùng mới nhận bản mới, và ở client bắt lỗi tải chunk để reload trang một lần, có cờ chống vòng lặp reload. Tôi cũng gửi phiên bản bundle kèm báo cáo lỗi để biết lỗi đến từ tab cũ.
:::
:::en
Users have a page open from the old version; the main JS in memory holds a mapping to chunks with old hashes. The new deploy deleted those files, so when they navigate to a lazy-loaded route the browser requests the old chunk and gets a 404, or `index.html` if the SPA fallback is misconfigured. The fix: keep assets from the last few versions (upload alongside rather than replacing the whole folder; hashed names never collide), make missing asset files return a real 404, make sure `index.html` isn't cached long so new visitors get the new build, and on the client catch chunk load errors and reload once, with a guard against reload loops. I'd also send the bundle version with error reports so I can tell errors come from old tabs.
:::

</details>

<details>
<summary>Q3. "Build once, deploy many" là gì và gặp khó gì với frontend? / What is "build once, deploy many", and what makes it hard for frontends?</summary>

:::vi
Là nguyên tắc tạo một artifact bất biến từ một commit, ví dụ một image định danh bằng digest, rồi đưa đúng artifact đó qua staging và production, chỉ thay cấu hình. Như vậy thứ lên production chính là thứ đã được test, từng byte. Với backend thì dễ vì cấu hình đọc từ biến môi trường lúc chạy. Với frontend, biến public bị bundler thay thành chuỗi cố định lúc build, nên bundle staging chứa URL staging. Tôi xử lý bằng cấu hình runtime: frontend tải `config.json` theo môi trường hoặc server chèn cấu hình vào HTML khi phục vụ. Nếu không làm được thì build riêng từng môi trường nhưng từ cùng commit và cùng lockfile, và chấp nhận rủi ro nhỏ hơn.
:::
:::en
It's the principle of producing one immutable artifact from a commit, such as an image identified by digest, and promoting that exact artifact through staging and production, changing only configuration. That way what ships is byte-for-byte what was tested. For backends it's easy because config comes from environment variables at runtime. For frontends, the bundler replaces public variables with literal strings at build time, so a staging bundle contains staging URLs. I solve it with runtime config: the frontend loads a per-environment `config.json`, or the server injects config into the HTML when serving it. If that's not possible, build per environment from the same commit and lockfile, and accept the smaller risk.
:::

</details>

<details>
<summary>Q4. Pipeline CI của monorepo mất 35 phút. Bạn tối ưu thế nào? / A monorepo CI pipeline takes 35 minutes. How do you speed it up?</summary>

:::vi
Đầu tiên đo xem thời gian nằm ở đâu, theo từng job và từng step. Sau đó: chỉ chạy task cho package bị ảnh hưởng và dùng remote cache của task runner, để task có cùng hash input không chạy lại; cache store của package manager theo hash lockfile; tách job song song (lint, unit test, integration test, E2E chạy riêng) để thời gian tổng bằng nhánh dài nhất của DAG thay vì tổng các bước; build một lần rồi truyền artifact cho E2E thay vì build lại; shard bộ E2E ra nhiều máy; đẩy test xuống tầng thấp hơn khi có thể (nhiều E2E thực ra chỉ cần component test hoặc API test); sửa hoặc cách ly test flaky vì retry cũng tốn thời gian. Mục tiêu là PR nhận phản hồi đủ nhanh để dev không phải chờ.
:::
:::en
First, measure where the time goes, per job and per step. Then: run tasks only for affected packages and use the task runner's remote cache so tasks with the same input hash don't rerun; cache the package manager's store keyed by the lockfile hash; split into parallel jobs (lint, unit, integration and E2E separately) so total time equals the longest path through the DAG rather than the sum of steps; build once and pass the artifact to E2E instead of rebuilding; shard the E2E suite across machines; push tests down a level where possible (many E2E tests really only need component or API tests); fix or quarantine flaky tests since retries cost time too. The goal is PR feedback fast enough that developers don't sit waiting.
:::

</details>

<details>
<summary>Q5. Vì sao không nên để app tự chạy migration khi khởi động? / Why shouldn't the app run migrations on startup?</summary>

:::vi
Có ba lý do. Một, khi rolling deploy hoặc autoscale, nhiều instance khởi động cùng lúc và cùng cố chạy migration; nếu công cụ không có khoá, chúng tranh nhau và có thể áp dụng một migration hai lần hoặc lỗi giữa chừng. Hai, nếu migration lỗi, mọi instance mới đều không khởi động được, và nếu instance cũ đã bị thay thế thì service sập hẳn. Ba, migration lâu (backfill, tạo index) làm app khởi động chậm, health check có thể thất bại và orchestrator giết container giữa chừng. Tôi chạy migration như một job riêng trong pipeline, trước bước deploy, với log và kết quả rõ ràng, và migration đó phải tương thích với code đang chạy.
:::
:::en
Three reasons. One, during a rolling deploy or autoscaling, many instances boot at once and all try to migrate; if the tool has no lock, they race and may apply a migration twice or fail halfway. Two, if the migration fails, every new instance fails to start, and once the old instances are replaced the service is down. Three, long migrations (backfills, index builds) slow startup, so health checks may fail and the orchestrator kills the container mid-migration. I run migrations as a separate pipeline job before the deploy step, with clear logs and results, and the migration must be compatible with the running code.
:::

</details>

:::vi
## 11. Tóm tắt

- Fullstack deploy nghĩa là database, backend và frontend thay đổi ở các thời điểm khác nhau: mọi bước phải tương thích với bước trước và sau.
- Pipeline là một DAG job chạy trên runner sạch: cache theo hash lockfile, truyền artifact giữa job, kiểm tra rẻ trước, E2E trên bản build thật sau.
- Build một artifact bất biến (định danh bằng digest) và promote qua các môi trường; cẩn thận với biến build-time của frontend.
- Migration chạy như job riêng, theo expand/contract; backend trước frontend khi thêm, frontend trước backend khi gỡ.
- Giữ asset cũ, không cache lâu `index.html`, upload asset trước HTML, và xử lý lỗi tải chunk ở client.
- Rollback code dễ, rollback dữ liệu khó: thiết kế để phiên bản trước luôn chạy được, gắn phiên bản vào log và metric.
:::
:::en
## 11. Summary

- Fullstack deploys mean database, backend and frontend change at different moments: every step must be compatible with the one before and after.
- A pipeline is a DAG of jobs on clean runners: cache by lockfile hash, pass artifacts between jobs, cheap checks first, E2E on the real build later.
- Build one immutable artifact (identified by digest) and promote it through environments; watch out for frontend build-time variables.
- Run migrations as a separate job using expand/contract; backend before frontend when adding, frontend before backend when removing.
- Keep old assets, don't cache `index.html` long, upload assets before HTML, and handle chunk load errors on the client.
- Rolling back code is easy, rolling back data is hard: design so the previous version always works, and stamp the version on logs and metrics.
:::
