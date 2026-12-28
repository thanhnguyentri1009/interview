---
title_vi: Kiến trúc multi-tenant
title_en: Multi-tenant architecture
summary_vi: "Một sản phẩm SaaS phục vụ hàng nghìn công ty trên cùng một hệ thống, và lỗi tệ nhất có thể xảy ra là công ty A nhìn thấy dữ liệu của công ty B. Bài này so sánh các mô hình cô lập (database riêng, schema riêng, bảng chung), đi từng bước qua việc xác định và truyền tenant từ request đến database, cách PostgreSQL Row-Level Security được áp vào từng query, cạm bẫy với connection pool, noisy neighbor và lộ trình chuyển một tenant giữa các mô hình."
summary_en: "A SaaS product serves thousands of companies on one system, and the worst possible bug is company A seeing company B's data. This compares isolation models (database per tenant, schema per tenant, shared tables), walks step by step through resolving and propagating the tenant from request to database, how PostgreSQL Row-Level Security is applied to each query, the connection pool trap, noisy neighbors, and moving a tenant between models."
tags: multi-tenant, saas, architecture, postgresql, rls, security, fullstack, senior, interview
---

:::vi
## 1. Vấn đề: nhiều khách hàng, một hệ thống

**Tenant** là một đơn vị khách hàng có dữ liệu tách biệt: một công ty, một tổ chức, một workspace. **Multi-tenant** nghĩa là nhiều tenant dùng chung một bản triển khai phần mềm, thay vì mỗi khách một bản cài riêng (single-tenant).

Lý do làm multi-tenant là kinh tế: một lần deploy phục vụ mọi khách, chi phí hạ tầng chia đều, nâng cấp một lần cho tất cả. Nhưng nó đặt ra các câu hỏi khó:

- **Cô lập dữ liệu**: làm sao đảm bảo **không bao giờ** có query trả dữ liệu của tenant khác, kể cả khi dev quên một điều kiện `WHERE`?
- **Cô lập hiệu năng**: một tenant lớn chạy báo cáo nặng có làm chậm mọi tenant khác không (noisy neighbor)?
- **Tuỳ biến**: tenant muốn domain riêng, logo riêng, tính năng riêng theo gói cước.
- **Vận hành**: migration cho 5.000 database? Khôi phục dữ liệu của **một** tenant từ backup? Xoá sạch dữ liệu khi tenant huỷ hợp đồng?
- **Tuân thủ**: khách hàng lớn yêu cầu dữ liệu nằm ở một khu vực địa lý, hoặc tách biệt vật lý.

Điều khiến multi-tenant khó không phải là một kỹ thuật cụ thể, mà là **tenant là một chiều đi xuyên qua mọi thứ**: request, query, cache, job, file, log, search index. Chỉ cần một chỗ quên mang theo tenant là có rò rỉ. Ở mức senior, câu hỏi không phải "làm multi-tenant thế nào" mà là **chọn mức cô lập nào cho phân khúc khách hàng nào, bảo vệ ra sao để một lỗi đơn lẻ không thành sự cố lộ dữ liệu, và chuyển đổi thế nào khi nhu cầu thay đổi**.
:::
:::en
## 1. The problem: many customers, one system

A **tenant** is a customer unit with isolated data: a company, an organization, a workspace. **Multi-tenant** means many tenants share one deployment of the software, instead of each customer getting their own installation (single-tenant).

The reason to go multi-tenant is economics: one deploy serves every customer, infrastructure cost is shared, upgrades happen once for everyone. But it raises hard questions:

- **Data isolation**: how do you guarantee a query **never** returns another tenant's data, even when a developer forgets a `WHERE` condition?
- **Performance isolation**: does one big tenant running heavy reports slow everyone else (noisy neighbor)?
- **Customization**: tenants want custom domains, their own logo, features by pricing plan.
- **Operations**: migrations across 5,000 databases? Restoring **one** tenant's data from backup? Fully deleting data when a tenant leaves?
- **Compliance**: large customers require data to stay in a region, or be physically separated.

What makes multi-tenancy hard isn't any single technique: it's that **the tenant is a dimension that cuts through everything**: requests, queries, caches, jobs, files, logs, search indexes. Forget to carry it in one place and you have a leak. At senior level the question isn't "how to do multi-tenancy" but **which isolation level for which customer segment, how to protect it so a single bug doesn't become a data breach, and how to migrate when needs change**.
:::

:::vi
## 2. Ba mô hình cô lập dữ liệu

Thuật ngữ phổ biến (dùng trong tài liệu SaaS của các nhà cung cấp cloud) là **silo**, **bridge**, **pool**. Điểm khác nhau cốt lõi là **ranh giới cô lập nằm ở đâu**: ở mức database server (silo), ở mức namespace trong database (bridge), hay ở mức từng dòng dữ liệu (pool).
:::
:::en
## 2. Three data isolation models

Common terminology (used in cloud providers' SaaS guidance) is **silo**, **bridge**, **pool**. The core difference is **where the isolation boundary sits**: at the database server (silo), at a namespace inside a database (bridge), or at each individual row (pool).
:::

| | Silo: DB riêng / DB per tenant | Bridge: schema riêng / schema per tenant | Pool: bảng chung + tenant_id / shared tables + tenant_id |
|---|---|---|---|
| Ranh giới / Boundary | Database (hoặc cluster) / Database (or cluster) | Schema | Từng dòng / Each row |
| Cô lập / Isolation | Mạnh nhất / Strongest | Trung bình / Medium | Logic, dựa vào code hoặc RLS / Logical, relies on code or RLS |
| Chi phí mỗi tenant / Cost per tenant | Cao / High | Trung bình / Medium | Thấp nhất / Lowest |
| Số tenant hợp lý / Practical tenant count | Ít (chục, trăm) / Few (tens, hundreds) | Vừa / Moderate | Rất nhiều / Very many |
| Migration | Chạy N lần / Run N times | Chạy N lần / Run N times | Một lần / Once |
| Backup/restore một tenant / one tenant | Dễ / Easy | Khá dễ / Fairly easy | Khó / Hard |
| Noisy neighbor | Gần như không / Almost none | Có (chung DB) / Yes (shared DB) | Có / Yes |
| Báo cáo xuyên tenant / Cross-tenant analytics | Khó / Hard | Khó / Hard | Dễ / Easy |

:::vi
**Silo** hợp với khách hàng doanh nghiệp lớn, trả nhiều tiền, có yêu cầu tuân thủ chặt hoặc dữ liệu ở khu vực riêng. Ưu điểm lớn nhất: một lỗi quên `WHERE` không thể lộ dữ liệu sang tenant khác, vì kết nối đã trỏ vào database chỉ chứa một tenant. Cái giá là vận hành: mỗi tenant mới là một database phải tạo, migrate, giám sát, backup, và mỗi database giữ kết nối riêng trong pool của ứng dụng.

**Bridge** (schema riêng trong cùng database, ví dụ PostgreSQL schema) cô lập tên bảng nhưng chung tài nguyên. Ứng dụng chọn schema bằng `search_path`, nên cũng gặp cạm bẫy giống RLS với connection pool (phần 6). Khi số schema lên tới hàng nghìn, catalog của database phình to (mỗi bảng, mỗi index của mỗi schema là một dòng trong catalog), migration chậm, và một số công cụ gặp khó. Thường là giải pháp trung gian.

**Pool** là mặc định cho SaaS có nhiều tenant nhỏ (gói miễn phí, SMB). Mọi bảng có cột `tenant_id`, mọi query phải lọc theo nó. Rủi ro lớn nhất là **một query quên lọc** làm lộ dữ liệu, nên cần nhiều lớp bảo vệ (phần 5 và 6).

**Mô hình lai (tiered)** là thực tế phổ biến nhất: tenant gói thường ở pool, tenant enterprise được chuyển sang silo. Thiết kế ngay từ đầu sao cho code không quan tâm tenant đang ở đâu: một **tenant catalog** ánh xạ `tenantId → nơi lưu dữ liệu (connection string, schema, region, shard)`, và tầng truy cập dữ liệu tra catalog để chọn kết nối. Sơ đồ dưới đây cho thấy cùng một code ứng dụng phục vụ cả hai loại tenant.
:::
:::en
**Silo** suits large enterprise customers who pay a lot and have strict compliance or data residency needs. Its biggest advantage: a forgotten `WHERE` can't leak data to another tenant, because the connection already points at a database that holds only one tenant. The cost is operations: every new tenant is a database to create, migrate, monitor and back up, and each database keeps its own connections in the app's pool.

**Bridge** (a schema per tenant in one database, e.g. PostgreSQL schemas) isolates table names but shares resources. The app picks the schema via `search_path`, so it hits the same connection pool trap as RLS (section 6). With thousands of schemas the database catalog bloats (every table and index of every schema is a catalog row), migrations slow down, and some tools struggle. It's usually a middle ground.

**Pool** is the default for SaaS with many small tenants (free tiers, SMBs). Every table has a `tenant_id` column and every query must filter by it. The biggest risk is **one query forgetting the filter** and leaking data, so you need multiple layers of protection (sections 5 and 6).

**A hybrid (tiered) model** is the most common reality: regular-plan tenants live in the pool, enterprise tenants get moved to silos. Design from the start so code doesn't care where a tenant lives: a **tenant catalog** maps `tenantId → data location (connection string, schema, region, shard)`, and the data access layer consults it to pick a connection. The diagram below shows the same application code serving both kinds of tenant.
:::

```mermaid
flowchart LR
    U["Request: acme.app.com"] --> MW["Tenant middleware"]
    MW --> CAT[("Tenant catalog")]
    CAT -- "acme: plan=pro, store=pool-1" --> DAL["Data access layer"]
    MW --> DAL
    DAL -- "pool tenants" --> P[("Shared DB pool-1: tenant_id + RLS")]
    DAL -- "enterprise tenants" --> S1[("Silo DB: bigcorp")]
    DAL -- "EU residency" --> S2[("Silo DB EU: eucorp")]
```

:::vi
## 3. Xác định tenant: từng bước ở đầu request

**Tenant resolution** là bước đầu tiên của mọi request có liên quan tới dữ liệu. Có ba nguồn thông tin tenant phổ biến:

- **Subdomain**: `acme.app.com`. Thân thiện, hỗ trợ domain riêng (`app.acme.com` qua CNAME). Cookie nên gắn với đúng host (không đặt `Domain=.app.com`) để phiên của tenant này không gửi kèm sang subdomain của tenant khác.
- **Đường dẫn**: `app.com/t/acme/...`. Đơn giản, không cần wildcard DNS/TLS.
- **Claim trong token/phiên**: sau khi đăng nhập, phiên ghi `tenantId`. Người dùng thuộc nhiều tenant thì chọn tenant đang làm việc.

Quy trình đầy đủ cho một request `GET acme.app.com/api/projects`:

1. **Đọc định danh tenant** từ host. Với domain riêng, tra bảng `custom_domains` theo nguyên host thay vì cắt subdomain.
2. **Tra tenant catalog** (thường có cache trong bộ nhớ vài chục giây) để lấy `tenantId`, trạng thái (active, suspended), gói cước và nơi lưu dữ liệu. Tenant không tồn tại hoặc bị khoá thì trả 404/403 ngay.
3. **Xác thực người dùng** từ cookie hoặc token, ra `userId`.
4. **Kiểm tra membership**: `userId` có thực sự thuộc `tenantId` không, với vai trò gì. Đây là bước quyết định.
5. **Thiết lập ngữ cảnh** `{ tenantId, userId, role }` cho toàn bộ phần còn lại của request.
6. Mọi truy cập dữ liệu sau đó đọc tenant **từ ngữ cảnh**, không bao giờ từ tham số do client gửi.

Vì sao bước 4 quan trọng? Vì **tenant phải được xác thực, không chỉ được khai báo**. Nếu server tin header `X-Tenant-Id: acme` hay subdomain mà không kiểm tra membership, người dùng của tenant B chỉ cần đổi header hoặc gõ `acme.app.com` (cookie của họ có thể vẫn hợp lệ nếu đặt cho cả domain cha) là đọc được dữ liệu của acme. Đây là dạng IDOR ở mức tenant (xem [Bảo mật end-to-end](#/fullstack/senior/fullstack-security)). Sơ đồ tuần tự dưới đây cho thấy các điểm có thể dừng request.
:::
:::en
## 3. Resolving the tenant: step by step at the start of a request

**Tenant resolution** is the first step of every data-touching request. There are three common sources of tenant information:

- **Subdomain**: `acme.app.com`. Friendly, and supports custom domains (`app.acme.com` via CNAME). Cookies should be scoped to the exact host (don't set `Domain=.app.com`) so one tenant's session isn't sent along to another tenant's subdomain.
- **Path**: `app.com/t/acme/...`. Simple, no wildcard DNS/TLS needed.
- **A claim in the token/session**: after login, the session records `tenantId`. Users belonging to several tenants pick the one they're working in.

The full procedure for a request `GET acme.app.com/api/projects`:

1. **Read the tenant identifier** from the host. For custom domains, look up the whole host in a `custom_domains` table instead of splitting off the subdomain.
2. **Look up the tenant catalog** (usually cached in memory for tens of seconds) to get `tenantId`, status (active, suspended), plan and data location. Unknown or suspended tenants get a 404/403 immediately.
3. **Authenticate the user** from the cookie or token, yielding `userId`.
4. **Check membership**: does `userId` really belong to `tenantId`, and with what role? This is the decisive step.
5. **Establish context** `{ tenantId, userId, role }` for the rest of the request.
6. All later data access reads the tenant **from context**, never from a client-supplied parameter.

Why does step 4 matter? Because **the tenant must be authenticated, not just declared**. If the server trusts an `X-Tenant-Id: acme` header or the subdomain without checking membership, a user from tenant B just changes the header or types `acme.app.com` (their cookie may still be valid if it was set for the parent domain) and reads acme's data. That's tenant-level IDOR (see [End-to-end security](#/fullstack/senior/fullstack-security)). The sequence diagram below shows where a request can be stopped.
:::

```mermaid
sequenceDiagram
    participant C as Browser
    participant M as Tenant middleware
    participant K as Tenant catalog
    participant A as Auth
    participant D as Handler and DB
    C->>M: GET acme.app.com/api/projects
    M->>K: lookup host acme
    K-->>M: tenantId T1, active, store pool-1
    M->>A: verify session cookie
    A-->>M: userId U7
    M->>K: is U7 a member of T1
    alt not a member
        K-->>M: no
        M-->>C: 403
    else member
        K-->>M: yes, role editor
        M->>D: run handler inside context T1, U7
        D-->>C: 200 projects of T1 only
    end
```

:::vi
## 4. Truyền tenant xuyên suốt: AsyncLocalStorage và các "lối thoát"

Sau khi xác định, tenant phải đi theo request xuống mọi tầng. Truyền tham số `tenantId` qua từng hàm vừa rườm rà vừa dễ quên. Trong Node.js, cách chuẩn là **`AsyncLocalStorage`**. Cơ chế bên dưới:

1. `als.run(ctx, fn)` gắn `ctx` vào **async context** hiện tại rồi gọi `fn`.
2. Mỗi khi code bên trong tạo một thao tác bất đồng bộ (Promise, timer, callback I/O), Node ghi nhận thao tác đó "sinh ra" từ context nào, và khi callback của nó chạy, context cũ được khôi phục.
3. Vì vậy ở bất kỳ độ sâu nào, sau bao nhiêu `await`, `als.getStore()` vẫn trả đúng `ctx` của request này, dù hàng trăm request khác đang xen kẽ trên cùng một luồng (xem [Event loop](#/frontend/junior/event-loop) để hiểu vì sao các request xen kẽ nhau).
4. Gọi `getStore()` **ngoài** mọi `run()` trả `undefined`. Hàm `currentTenant()` bên dưới khi đó ném lỗi: **fail closed**, không bao giờ mặc định là "mọi tenant".

Phần khó là những chỗ tenant **thoát ra khỏi** request, nơi async context không đi theo:

- **Background job và message**: job chạy ở process khác, lúc khác. Mỗi job/message phải mang `tenantId` trong payload, và worker gọi `als.run({ tenantId }, ...)` trước khi xử lý. Job không có tenant là lỗi, nên từ chối nó thay vì chạy "không tenant".
- **Cache key**: `tenant:{id}:dashboard`. Quên tiền tố tenant là cách lộ dữ liệu rất phổ biến: tenant A gọi trước, kết quả được cache với key `dashboard`, tenant B gọi sau và nhận dữ liệu của A. Cách an toàn là cho tầng cache tự thêm tiền tố từ ngữ cảnh. Với CDN, response có dữ liệu tenant phải là `private` hoặc có tenant trong cache key.
- **Log, metric, trace**: gắn `tenantId` để điều tra sự cố theo khách hàng và tính chi phí theo tenant.
- **File storage**: đường dẫn object theo tenant (`s3://bucket/{tenantId}/...`), và URL ký sẵn chỉ được tạo sau khi kiểm tra object thuộc tenant hiện tại.
- **Search index**: lọc theo tenant ở mọi truy vấn (tốt nhất là tầng search tự chèn filter), hoặc index riêng cho tenant lớn.
- **Webhook và tích hợp bên ngoài**: callback đến từ bên thứ ba không có phiên người dùng; tenant phải được suy ra từ dữ liệu đã lưu (ví dụ ID đơn hàng thuộc tenant nào), không từ tham số trong URL.

**Phía frontend**: giao diện tải cấu hình tenant (tên, logo, màu, tính năng được bật theo gói) khi khởi động, thường từ một endpoint công khai theo subdomain. Tính năng theo gói phải được kiểm tra **ở server**; ẩn nút trên UI chỉ là trải nghiệm. Có thể kết hợp với [Feature flag](#/fullstack/senior/feature-flags) để bật tính năng theo tenant.
:::
:::en
## 4. Propagating the tenant: AsyncLocalStorage and the escape routes

Once resolved, the tenant must follow the request into every layer. Passing a `tenantId` parameter through every function is verbose and easy to forget. In Node.js the standard tool is **`AsyncLocalStorage`**. The mechanism underneath:

1. `als.run(ctx, fn)` attaches `ctx` to the current **async context** and calls `fn`.
2. Whenever code inside creates an async operation (a Promise, a timer, an I/O callback), Node records which context it was "born" in, and when its callback runs, that context is restored.
3. So at any depth, after any number of `await`s, `als.getStore()` still returns this request's `ctx`, even though hundreds of other requests are interleaving on the same thread (see [Event loop](#/frontend/junior/event-loop) for why requests interleave).
4. Calling `getStore()` **outside** any `run()` returns `undefined`. The `currentTenant()` function below then throws: **fail closed**, never default to "all tenants".

The hard part is the places where the tenant **escapes** the request and async context doesn't follow:

- **Background jobs and messages**: the job runs in another process, at another time. Each job/message must carry `tenantId` in its payload, and the worker calls `als.run({ tenantId }, ...)` before processing. A job without a tenant is a bug, so reject it instead of running it "tenantless".
- **Cache keys**: `tenant:{id}:dashboard`. Forgetting the tenant prefix is a very common leak: tenant A calls first, the result is cached under `dashboard`, tenant B calls next and gets A's data. The safe approach is for the cache layer to add the prefix from context automatically. On a CDN, responses with tenant data must be `private` or include the tenant in the cache key.
- **Logs, metrics, traces**: tag `tenantId` to investigate incidents per customer and attribute cost per tenant.
- **File storage**: per-tenant object paths (`s3://bucket/{tenantId}/...`), and presigned URLs only issued after checking the object belongs to the current tenant.
- **Search indexes**: filter by tenant in every query (ideally the search layer injects the filter), or use separate indexes for large tenants.
- **Webhooks and external integrations**: callbacks from third parties have no user session; the tenant must be derived from stored data (e.g. which tenant owns this order ID), not from a URL parameter.

**On the frontend**: the UI loads tenant config (name, logo, colors, features enabled by plan) at startup, usually from a public endpoint keyed by subdomain. Plan-gated features must be enforced **on the server**; hiding a button is just UX. This pairs well with [Feature flags](#/fullstack/senior/feature-flags) for per-tenant enablement.
:::

```ts
// server/tenant-context.ts — resolve, verify membership, and carry the tenant through the request
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Request, Response, NextFunction } from 'express'

type Ctx = { tenantId: string; userId: string; role: string }
const als = new AsyncLocalStorage<Ctx>()

export function currentTenant(): Ctx {
  const ctx = als.getStore()
  if (!ctx) throw new Error('No tenant context') // fail closed: never default to "all tenants"
  return ctx
}

export async function tenantMiddleware(req: Request, res: Response, next: NextFunction) {
  const tenant = await tenantCatalog.byHost(req.hostname) // subdomain or custom domain, cached
  if (!tenant || tenant.status !== 'active') return res.status(404).end()

  // Authenticated, not just declared: the user must belong to this tenant
  const membership = await memberships.find(tenant.id, req.user.id)
  if (!membership) return res.status(403).end()

  als.run({ tenantId: tenant.id, userId: req.user.id, role: membership.role }, () => next())
}

// worker.ts — jobs carry the tenant explicitly and re-enter the context
export async function handleJob(job: { tenantId?: string; type: string; payload: unknown }) {
  if (!job.tenantId) throw new Error('Job without tenantId') // reject, don't guess
  return als.run({ tenantId: job.tenantId, userId: 'system', role: 'system' }, () => dispatch(job))
}

// cache.ts — the tenant prefix is added for you, so nobody can forget it
export const tenantCache = {
  get: (key: string) => redis.get(`tenant:${currentTenant().tenantId}:${key}`),
  set: (key: string, v: string, ttl: number) =>
    redis.set(`tenant:${currentTenant().tenantId}:${key}`, v, 'EX', ttl),
}
```

:::vi
## 5. Row-Level Security: database áp policy vào từng query như thế nào

Với bảng chung, dựa vào việc "mọi dev nhớ thêm `WHERE tenant_id = ?`" là không đủ. Lớp đầu tiên là tầng truy cập dữ liệu tự chèn điều kiện tenant. Lớp cuối cùng, nằm ngay trong database, là **Row-Level Security (RLS)** của PostgreSQL. Hiểu cách nó chạy giúp bạn tránh được các lỗ hổng tinh vi.

**Thiết lập:** `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` bật RLS cho bảng; `CREATE POLICY` định nghĩa biểu thức `USING` (dòng nào được *nhìn thấy*) và `WITH CHECK` (dòng mới hoặc dòng sau khi sửa có *hợp lệ* không). Nếu bảng bật RLS mà **không có policy nào** áp dụng cho role, mặc định là **từ chối hết**: không đọc được dòng nào.

**Khi một query chạy, theo thứ tự:**

1. **Kiểm tra quyền bảng** (`GRANT SELECT ...`) như bình thường. RLS không thay thế GRANT, nó bổ sung.
2. **Quyết định RLS có áp dụng không**: superuser và role có `BYPASSRLS` bỏ qua RLS. **Chủ sở hữu bảng** cũng bỏ qua, trừ khi bảng bật `FORCE ROW LEVEL SECURITY`. Đây là lý do app phải kết nối bằng một role riêng, không phải role chạy migration.
3. **Viết lại query (rewrite)**: với `SELECT`, `UPDATE`, `DELETE`, PostgreSQL ghép biểu thức `USING` của các policy phù hợp vào điều kiện lọc của bảng. Nhiều policy permissive được nối bằng `OR`; policy restrictive được nối bằng `AND`. Query `SELECT * FROM projects` thực chất trở thành `SELECT * FROM projects WHERE tenant_id = current_setting('app.tenant_id')::uuid`.
4. **Security barrier**: điều kiện policy được đánh giá **trước** các điều kiện do người dùng viết, trừ khi hàm trong điều kiện người dùng được đánh dấu `LEAKPROOF`. Lý do: nếu planner chạy một hàm tùy ý của người dùng trên dòng của tenant khác trước khi lọc, hàm đó có thể làm lộ giá trị (ví dụ qua thông báo lỗi). Đổi lại, đôi khi planner không đẩy được điều kiện xuống index như bạn mong đợi.
5. **Lập kế hoạch và thực thi**: `current_setting()` là hàm `STABLE`, nên giá trị cố định trong suốt một câu lệnh và planner dùng được nó làm điều kiện quét index. Với index bắt đầu bằng `tenant_id`, policy gần như là một điều kiện lọc index bình thường.
6. **Với ghi dữ liệu**: `INSERT` kiểm tra `WITH CHECK` trên dòng mới; `UPDATE` vừa dùng `USING` để chọn dòng được phép sửa, vừa kiểm tra `WITH CHECK` trên giá trị mới. Vi phạm `WITH CHECK` **báo lỗi** (`new row violates row-level security policy`), không âm thầm bỏ qua. Ngược lại, `USING` chỉ âm thầm lọc: `UPDATE` một dòng của tenant khác trả về "0 dòng bị ảnh hưởng", không báo lỗi.

Sơ đồ dưới đây tóm tắt đường đi của một câu lệnh qua RLS.
:::
:::en
## 5. Row-Level Security: how the database applies a policy to every query

With shared tables, relying on "every developer remembers `WHERE tenant_id = ?`" isn't enough. The first layer is a data access layer that injects the tenant condition. The last layer, inside the database itself, is PostgreSQL **Row-Level Security (RLS)**. Understanding how it runs helps you avoid subtle holes.

**Setup:** `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` turns RLS on for a table; `CREATE POLICY` defines a `USING` expression (which rows are *visible*) and a `WITH CHECK` expression (whether a new or modified row is *valid*). If a table has RLS enabled but **no policy** applies to the role, the default is **deny all**: no rows are visible.

**When a query runs, in order:**

1. **Table privileges are checked** (`GRANT SELECT ...`) as usual. RLS doesn't replace GRANT, it adds to it.
2. **Decide whether RLS applies**: superusers and roles with `BYPASSRLS` skip RLS. **The table owner** also skips it unless the table has `FORCE ROW LEVEL SECURITY`. That's why the app must connect as a dedicated role, not the role that runs migrations.
3. **Rewrite the query**: for `SELECT`, `UPDATE` and `DELETE`, PostgreSQL merges the `USING` expressions of the matching policies into the table's filter. Multiple permissive policies are combined with `OR`; restrictive policies are combined with `AND`. The query `SELECT * FROM projects` effectively becomes `SELECT * FROM projects WHERE tenant_id = current_setting('app.tenant_id')::uuid`.
4. **Security barrier**: policy conditions are evaluated **before** user-written conditions, unless the functions in the user's conditions are marked `LEAKPROOF`. The reason: if the planner ran an arbitrary user function on another tenant's rows before filtering, that function could leak values (e.g. through an error message). The trade-off is that the planner sometimes can't push conditions into an index the way you'd expect.
5. **Plan and execute**: `current_setting()` is a `STABLE` function, so its value is fixed for the duration of a statement and the planner can use it as an index scan condition. With an index that starts with `tenant_id`, the policy behaves almost like an ordinary index filter.
6. **For writes**: `INSERT` checks `WITH CHECK` against the new row; `UPDATE` uses `USING` to pick which rows may be modified and also checks `WITH CHECK` against the new values. A `WITH CHECK` violation **raises an error** (`new row violates row-level security policy`), it isn't silently skipped. By contrast, `USING` only filters silently: an `UPDATE` targeting another tenant's row reports "0 rows affected", not an error.

The diagram below summarizes a statement's path through RLS.
:::

```mermaid
flowchart TD
    Q["Statement from app role"] --> G{"GRANT allows table access?"}
    G -- "No" --> E1["permission denied error"]
    G -- "Yes" --> B{"Superuser, BYPASSRLS, or owner without FORCE?"}
    B -- "Yes" --> RAW["Runs with NO row filter"]
    B -- "No" --> P{"Any policy for this role and command?"}
    P -- "No" --> DENY["Default deny: zero rows visible"]
    P -- "Yes" --> RW["Rewrite: add USING as security barrier filter"]
    RW --> W{"INSERT or UPDATE?"}
    W -- "No" --> OUT["Only current tenant rows returned"]
    W -- "Yes" --> WC{"New row passes WITH CHECK?"}
    WC -- "No" --> E2["Error: new row violates row-level security policy"]
    WC -- "Yes" --> OK["Write succeeds"]
```

```sql
-- Pool model with RLS as the safety net
CREATE TABLE projects (
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  PRIMARY KEY (tenant_id, id)          -- tenant first: every lookup is tenant-scoped and indexed
);

CREATE TABLE tasks (
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  title      text NOT NULL,
  PRIMARY KEY (tenant_id, id),
  -- composite FK: a task can only point at a project of the SAME tenant
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id)
);

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;   -- apply even to the table owner

CREATE POLICY tenant_isolation ON projects
  USING (tenant_id = current_setting('app.tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);  -- also blocks writing rows for another tenant

-- The app connects as a role that is not the owner and has no BYPASSRLS
CREATE ROLE app_user LOGIN NOBYPASSRLS;
GRANT SELECT, INSERT, UPDATE, DELETE ON projects, tasks TO app_user;
```

:::vi
**Khi biến tenant chưa được đặt thì sao?** Policy ở trên dùng `current_setting('app.tenant_id')` không có tham số thứ hai, nên query **báo lỗi** thay vì trả hết dữ liệu. Có hai trường hợp: nếu biến chưa từng được đặt trong phiên, `current_setting` báo lỗi "unrecognized configuration parameter"; nếu kết nối đã từng dùng `SET LOCAL` hoặc `set_config(..., true)` ở một transaction trước, sau khi transaction kết thúc biến trở về **chuỗi rỗng**, và phép ép kiểu `''::uuid` báo lỗi. Cả hai đều là fail closed, đúng điều ta muốn. Nếu viết `current_setting('app.tenant_id', true)` (missing_ok), biến thiếu trả `NULL`, điều kiện so sánh với `NULL` không bao giờ đúng, nên query trả **0 dòng** một cách im lặng. Vẫn an toàn về dữ liệu, nhưng khó phát hiện bug hơn: màn hình trống thay vì lỗi rõ ràng.

**Policy chạy trên mọi dòng được quét**, nên chi phí của nó phụ thuộc vào biểu thức. Một so sánh với `current_setting` là rẻ. Một policy kiểu `tenant_id IN (SELECT tenant_id FROM memberships WHERE user_id = ...)` thì chạy thêm một subquery, cần đo bằng `EXPLAIN ANALYZE`.
:::
:::en
**What if the tenant variable isn't set?** The policy above uses `current_setting('app.tenant_id')` without a second argument, so the query **raises an error** instead of returning everything. There are two cases: if the variable was never set in the session, `current_setting` raises "unrecognized configuration parameter"; if the connection used `SET LOCAL` or `set_config(..., true)` in an earlier transaction, the variable reverts to an **empty string** once that transaction ends, and the `''::uuid` cast fails. Both are fail-closed, which is what we want. If you write `current_setting('app.tenant_id', true)` (missing_ok), a missing variable returns `NULL`, a comparison with `NULL` is never true, so the query silently returns **zero rows**. Still safe for data, but bugs are harder to spot: an empty screen instead of a clear error.

**The policy runs on every scanned row**, so its cost depends on the expression. A comparison with `current_setting` is cheap. A policy like `tenant_id IN (SELECT tenant_id FROM memberships WHERE user_id = ...)` runs an extra subquery and needs measuring with `EXPLAIN ANALYZE`.
:::

:::vi
## 6. Cạm bẫy connection pool: khi chính RLS làm lộ dữ liệu

Ứng dụng không mở kết nối mới cho mỗi request; nó mượn một kết nối từ **connection pool** rồi trả lại (xem [Connection pooling](#/backend/middle/connection-pooling)). Biến cấu hình như `app.tenant_id` gắn với **kết nối (phiên)**, không gắn với request. Nếu đặt ở mức phiên bằng `SET app.tenant_id = ...` (hoặc `set_config(..., false)`), giá trị đó sống tiếp sau khi request trả kết nối về pool.

Theo dõi kịch bản lỗi với một pool chỉ có một kết nối C1, request của tenant B có một code path quên đặt tenant:

| Bước | Sự kiện | `app.tenant_id` trên C1 (dùng `SET`) | `app.tenant_id` trên C1 (dùng `SET LOCAL`) |
|---|---|---|---|
| 1 | Request A mượn C1, đặt tenant A | A | A (trong transaction) |
| 2 | Request A chạy query, commit, trả C1 | A (vẫn còn!) | chuỗi rỗng |
| 3 | Request B mượn C1, code path quên đặt tenant | A | chuỗi rỗng |
| 4 | Request B chạy `SELECT * FROM projects` | ❌ trả dữ liệu **của tenant A** | ✅ lỗi ép kiểu, không lộ gì |

Ở bước 4 cột thứ ba, RLS hoạt động "đúng" theo nghĩa đen: nó lọc theo biến, chỉ là biến sai. Đó là lý do quy tắc là **đặt biến cục bộ trong transaction** (`SET LOCAL` hoặc `set_config(name, value, true)`), và mọi truy cập bảng tenant phải nằm trong transaction đó. Khi `COMMIT` hoặc `ROLLBACK`, biến tự biến mất.

**Pooler ngoài (ví dụ PgBouncer ở chế độ transaction)** làm vấn đề nặng hơn: hai câu lệnh liên tiếp của cùng một request, nếu không nằm trong cùng transaction, có thể chạy trên **hai kết nối server khác nhau**. `SET` ở mức phiên khi đó có thể rơi vào kết nối của request khác. `SET LOCAL` bên trong transaction vẫn an toàn vì pooler giữ nguyên một kết nối server cho đến hết transaction. Mô hình bridge dùng `SET search_path` cũng chịu đúng cạm bẫy này. Sơ đồ tuần tự dưới đây minh họa cách làm đúng.
:::
:::en
## 6. The connection pool trap: when RLS itself leaks data

The app doesn't open a new connection per request; it borrows one from a **connection pool** and returns it (see [Connection pooling](#/backend/middle/connection-pooling)). A config variable such as `app.tenant_id` belongs to the **connection (session)**, not to the request. Set at session level with `SET app.tenant_id = ...` (or `set_config(..., false)`), the value lives on after the request returns the connection to the pool.

Follow the failure scenario with a pool of a single connection C1, where tenant B's request goes through a code path that forgets to set the tenant:

| Step | Event | `app.tenant_id` on C1 (using `SET`) | `app.tenant_id` on C1 (using `SET LOCAL`) |
|---|---|---|---|
| 1 | Request A borrows C1, sets tenant A | A | A (inside the transaction) |
| 2 | Request A queries, commits, returns C1 | A (still there!) | empty string |
| 3 | Request B borrows C1, code path forgets to set tenant | A | empty string |
| 4 | Request B runs `SELECT * FROM projects` | ❌ returns **tenant A's** data | ✅ cast error, nothing leaks |

In step 4, third column, RLS works "correctly" in the literal sense: it filters by the variable, the variable is just wrong. That's why the rule is to **set the variable locally inside a transaction** (`SET LOCAL` or `set_config(name, value, true)`), with all tenant-table access inside that transaction. On `COMMIT` or `ROLLBACK` the variable disappears.

**An external pooler (e.g. PgBouncer in transaction mode)** makes it worse: two consecutive statements of the same request, if not in the same transaction, may run on **two different server connections**. A session-level `SET` might then land on another request's connection. `SET LOCAL` inside a transaction stays safe because the pooler keeps one server connection until the transaction ends. The bridge model using `SET search_path` has exactly the same trap. The sequence diagram below shows the correct pattern.
:::

```mermaid
sequenceDiagram
    participant R as Request for tenant A
    participant P as Connection pool
    participant DB as PostgreSQL
    R->>P: acquire connection
    P-->>R: C1
    R->>DB: BEGIN
    R->>DB: set_config app.tenant_id A local=true
    R->>DB: SELECT from projects
    Note over DB: RLS filter tenant_id = A
    DB-->>R: rows of tenant A
    R->>DB: COMMIT
    Note over DB: local setting discarded on C1
    R->>P: release C1
    Note over P: next borrower sees no tenant, fails closed
```

```ts
// server/db.ts — set the tenant per transaction so pooled connections never leak it
export async function withTenantTx<T>(fn: (tx: PoolClient) => Promise<T>): Promise<T> {
  const { tenantId } = currentTenant()        // throws if there is no context
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // third argument true = local to this transaction, reset on COMMIT/ROLLBACK
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId])
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

// Usage: even "SELECT * FROM projects" only returns the current tenant's rows
// const projects = await withTenantTx((tx) => tx.query('SELECT id, name FROM projects'))
```

:::vi
## 7. Phòng thủ nhiều lớp cho mô hình pool

RLS là lưới an toàn, không phải lớp duy nhất. Mỗi lớp bắt một loại lỗi khác nhau:

1. **Xác thực membership ở middleware** (phần 3): chặn người dùng đổi tenant bằng header hoặc subdomain.
2. **Tầng truy cập dữ liệu tự chèn điều kiện tenant**: repository hoặc extension của ORM lấy tenant từ ngữ cảnh và thêm điều kiện vào mọi query. Dev không viết query thô lên bảng tenant. Lớp này cũng giúp query dùng đúng index ngay cả khi không có RLS.
3. **RLS** (phần 5, 6): bắt các query lọt khỏi lớp 2, như script thủ công, query thô viết vội, hay bug trong ORM extension.
4. **Khoá chính, unique và khoá ngoại bao gồm `tenant_id`**: `UNIQUE (tenant_id, email)` thay vì `UNIQUE (email)` (nếu không, người dùng tenant A đăng ký email trùng sẽ nhận lỗi tiết lộ rằng email đó tồn tại ở tenant khác); khoá ngoại composite `(tenant_id, project_id)` ngăn một task của tenant A trỏ tới project của tenant B, kể cả khi ai đó đoán được ID.
5. **Test tự động cho cô lập**: tạo hai tenant, đăng nhập tenant A, gọi mọi endpoint với ID của tenant B, kỳ vọng 404. Liệt kê endpoint tự động từ router để endpoint mới không bị bỏ sót. Chạy trong CI.
6. **Giám sát**: log cảnh báo khi phát hiện truy cập bị từ chối bất thường từ một người dùng, dấu hiệu dò ID.

Vì sao trả **404** thay vì 403 khi truy cập tài nguyên của tenant khác? Vì 403 xác nhận rằng tài nguyên tồn tại, đủ để kẻ tấn công liệt kê ID. Với RLS, kết quả tự nhiên đã là "không tìm thấy dòng nào", nên 404 cũng là cách triển khai đơn giản nhất.
:::
:::en
## 7. Defense in depth for the pool model

RLS is a safety net, not the only layer. Each layer catches a different kind of mistake:

1. **Membership verification in middleware** (section 3): stops users switching tenants via a header or subdomain.
2. **A data access layer that injects the tenant condition**: a repository or ORM extension reads the tenant from context and adds the condition to every query. Developers don't write raw queries against tenant tables. This layer also makes queries use the right index even without RLS.
3. **RLS** (sections 5, 6): catches queries that slip past layer 2, such as manual scripts, hastily written raw queries, or a bug in the ORM extension.
4. **Primary keys, unique constraints and foreign keys that include `tenant_id`**: `UNIQUE (tenant_id, email)` instead of `UNIQUE (email)` (otherwise a tenant A user registering a duplicate email gets an error revealing that the email exists in another tenant); a composite foreign key `(tenant_id, project_id)` stops a tenant A task pointing at a tenant B project, even if someone guesses the ID.
5. **Automated isolation tests**: create two tenants, log in as A, call every endpoint with B's IDs, expect 404. Enumerate endpoints from the router so new ones aren't missed. Run in CI.
6. **Monitoring**: alert on unusual numbers of denied accesses from one user, a sign of ID probing.

Why return **404** rather than 403 for another tenant's resource? Because 403 confirms the resource exists, which is enough to enumerate IDs. With RLS the natural result is already "no row found", so 404 is also the simplest implementation.
:::

:::vi
## 8. Noisy neighbor, hạn mức và chi phí

Trong mô hình chung tài nguyên, một tenant có thể chiếm phần lớn CPU database, hàng đợi job, hoặc băng thông. Hãy xem cơ chế của vấn đề qua hàng đợi job:

**Kịch bản (số liệu giả định để minh họa):** 10 worker, mỗi job mất 1 giây. Tenant X đẩy 36.000 job export lúc 9:00. Hàng đợi FIFO thuần túy nghĩa là job của tenant Y xếp sau cả 36.000 job, phải chờ khoảng 36.000 / 10 = 3.600 giây, tức một giờ, chỉ để gửi một email đặt lại mật khẩu.

**Hàng đợi công bằng** sửa điều này bằng cách lập lịch theo tenant thay vì theo thời điểm vào hàng:

1. Mỗi tenant có một hàng con riêng (hoặc một key riêng trong Redis).
2. Bộ lập lịch đi vòng (round-robin, có thể có trọng số theo gói cước) qua các tenant đang có job, mỗi lượt lấy một job.
3. Thêm **giới hạn đồng thời theo tenant**: tenant X tối đa 3 worker cùng lúc, dù có bao nhiêu job.
4. Kết quả: job của Y chờ tối đa khoảng một lượt vòng, vài giây, còn X vẫn tiến triển đều với 3 worker.

Các biện pháp khác:

- **Rate limit và quota theo tenant**, không chỉ theo người dùng hay IP: số request mỗi phút, số job đồng thời, dung lượng lưu trữ, theo gói cước. Xem [Rate limiting](#/backend/middle/rate-limiting).
- **Giới hạn ở database**: `statement_timeout` cho role của ứng dụng để một query chạy quá lâu bị huỷ thay vì giữ tài nguyên; truy vấn báo cáo có giới hạn riêng.
- **Tách workload nặng**: báo cáo và export chạy trên read replica hoặc kho dữ liệu riêng, không trên primary. Export theo lô với phân trang keyset thay vì một query khổng lồ.
- **Giám sát theo tenant**: gắn `tenantId` vào metric để biết tenant nào tiêu tốn bao nhiêu tài nguyên, định giá đúng và phát hiện bất thường.
- **Shard theo tenant**: khi một database không đủ, phân tenant ra nhiều database/cluster. Tenant là khoá shard tự nhiên vì hầu hết query nằm trong một tenant. Tenant catalog cho biết tenant ở shard nào. Xem [Scale hệ thống](#/backend/senior/scaling).
:::
:::en
## 8. Noisy neighbors, quotas and cost

With shared resources, one tenant can consume most of the database CPU, the job queue, or bandwidth. Let's look at the mechanism through the job queue:

**Scenario (illustrative numbers, assumed):** 10 workers, each job takes 1 second. Tenant X enqueues 36,000 export jobs at 9:00. A plain FIFO queue means tenant Y's job sits behind all 36,000, waiting about 36,000 / 10 = 3,600 seconds, an hour, just to send a password reset email.

**Fair queuing** fixes this by scheduling per tenant instead of by arrival time:

1. Each tenant has its own sub-queue (or its own key in Redis).
2. The scheduler cycles (round-robin, optionally weighted by plan) through tenants that have pending jobs, taking one job per turn.
3. Add a **per-tenant concurrency limit**: tenant X gets at most 3 workers at a time, however many jobs it has.
4. Result: Y's job waits at most about one rotation, a few seconds, while X still makes steady progress on 3 workers.

Other countermeasures:

- **Per-tenant rate limits and quotas**, not just per user or IP: requests per minute, concurrent jobs, storage, by pricing plan. See [Rate limiting](#/backend/middle/rate-limiting).
- **Database limits**: a `statement_timeout` for the app role so a runaway query is cancelled instead of hogging resources; reporting queries get their own limits.
- **Isolate heavy workloads**: reports and exports run on a read replica or a separate data store, not the primary. Export in batches with keyset pagination instead of one giant query.
- **Per-tenant monitoring**: tag metrics with `tenantId` to know how much each tenant consumes, price correctly and spot anomalies.
- **Shard by tenant**: when one database isn't enough, spread tenants across databases/clusters. The tenant is a natural shard key since most queries stay within one tenant. The tenant catalog says which shard holds which tenant. See [Scaling](#/backend/senior/scaling).
:::

:::vi
## 9. Vận hành và lộ trình chuyển đổi

**Migration**: với pool, một lần là xong nhưng bảng rất lớn, phải theo kỹ thuật không downtime ([Migration không downtime](#/backend/senior/zero-downtime-migration)). Với silo/bridge, migration chạy N lần: cần công cụ điều phối chạy theo đợt (trước hết vài tenant nội bộ, rồi 10%, rồi toàn bộ), theo dõi tenant nào ở phiên bản schema nào, dừng khi tỷ lệ lỗi tăng, và code phải chạy được với cả schema cũ và mới trong lúc chuyển (expand/contract).

**Vòng đời tenant**: tạo tenant mới phải tự động (provisioning), đặc biệt với silo. Xoá tenant phải xoá **mọi nơi**: database, file, cache, search index, backup theo chính sách lưu trữ, và hệ thống bên thứ ba. Danh sách "mọi nơi" chỉ đầy đủ nếu phần 4 được làm nghiêm túc: nơi nào có dữ liệu tenant thì nơi đó có `tenant_id`.

**Chuyển một tenant từ pool sang silo** (khách hàng nâng lên enterprise) là kịch bản phổ biến. Thứ tự các bước được chọn để thời gian gián đoạn chỉ còn vài phút chỉ đọc:

1. **Tạo silo**: database mới, chạy schema hiện tại, cùng phiên bản migration với pool.
2. **Sao chép lần đầu**: copy dữ liệu của tenant (lọc theo `tenant_id`). Việc này có thể mất hàng giờ, nhưng tenant vẫn hoạt động bình thường trên pool.
3. **Đồng bộ thay đổi tiếp diễn** bằng CDC (đọc WAL) hoặc ghi kép, cho đến khi độ trễ gần bằng 0.
4. **Cutover**: đặt tenant ở chế độ chỉ đọc, chờ phần thay đổi cuối cùng được đồng bộ, so sánh số dòng và checksum theo bảng.
5. **Chuyển hướng**: cập nhật tenant catalog trỏ sang silo; xoá cache catalog và cache dữ liệu của tenant; tắt chỉ đọc.
6. **Giữ đường lui**: giữ dữ liệu cũ trong pool một thời gian để có thể quay lại, rồi xoá.

Việc này chỉ khả thi nếu ngay từ đầu **mọi bảng có `tenant_id`** (kể cả trong silo, để cùng một code và cùng một script chạy được ở cả hai nơi) và **code không giả định vị trí lưu**. Thêm `tenant_id` vào một hệ thống đã chạy nhiều năm là một dự án lớn, nên quyết định này nên có từ ngày đầu. Sơ đồ trạng thái dưới đây mô tả vòng đời của quá trình chuyển, kể cả nhánh quay lại.

**Báo cáo xuyên tenant** (cho nội bộ: doanh thu, sử dụng) nên chạy trên kho dữ liệu riêng được đổ dữ liệu từ mọi tenant, không truy vấn trực tiếp vào database sản phẩm.
:::
:::en
## 9. Operations and migration paths

**Migrations**: in the pool, once is enough but tables are huge, so use zero-downtime techniques ([Zero-downtime migrations](#/backend/senior/zero-downtime-migration)). In silo/bridge, migrations run N times: you need tooling to roll them out in waves (a few internal tenants first, then 10%, then everyone), track which tenant is at which schema version, halt when error rates climb, and code that works with both old and new schemas during the rollout (expand/contract).

**Tenant lifecycle**: creating a tenant must be automated (provisioning), especially for silos. Deleting a tenant must delete it **everywhere**: database, files, cache, search indexes, backups per the retention policy, and third-party systems. The list of "everywhere" is only complete if section 4 was taken seriously: wherever tenant data lives, it carries `tenant_id`.

**Moving a tenant from pool to silo** (a customer upgrading to enterprise) is a common scenario. The order of steps is chosen so the disruption shrinks to a few minutes of read-only:

1. **Create the silo**: a new database with the current schema, at the same migration version as the pool.
2. **Initial copy**: copy the tenant's data (filtered by `tenant_id`). This may take hours, but the tenant keeps working normally on the pool.
3. **Sync ongoing changes** via CDC (reading the WAL) or dual writes, until lag is near zero.
4. **Cutover**: put the tenant in read-only mode, wait for the last changes to sync, compare row counts and checksums per table.
5. **Redirect**: update the tenant catalog to point to the silo; clear catalog caches and the tenant's data cache; lift read-only.
6. **Keep a way back**: keep the old data in the pool for a while to allow rollback, then delete it.

This is only feasible if from the start **every table has `tenant_id`** (even in silos, so the same code and scripts run in both places) and **code makes no assumptions about storage location**. Retrofitting `tenant_id` into a system that has run for years is a major project, so this decision belongs on day one. The state diagram below describes the lifecycle of the move, including the rollback branch.

**Cross-tenant reporting** (internal: revenue, usage) should run on a separate data warehouse fed from all tenants, not by querying product databases directly.
:::

```mermaid
stateDiagram-v2
    [*] --> InPool
    InPool --> Copying: silo created, initial copy starts
    Copying --> Syncing: initial copy done, CDC running
    Syncing --> ReadOnly: lag near zero
    ReadOnly --> Verifying: final changes synced
    Verifying --> Syncing: counts mismatch, lift read-only and retry
    Verifying --> InSilo: catalog switched, caches cleared
    InSilo --> InPool: rollback within retention window
    InSilo --> [*]: old pool data deleted
```

:::vi
## 10. Lỗi hay gặp

- **Tin tenant do client khai báo** (header, subdomain, tham số) mà không kiểm tra membership.
- **Cache key không có tenant**, hoặc CDN cache response có dữ liệu tenant mà không đặt `private`.
- **Đặt biến tenant ở mức phiên** (`SET`, `set_config(..., false)`) với connection pool, làm request sau chạy với tenant của request trước.
- **App kết nối bằng role chủ bảng** mà không bật `FORCE ROW LEVEL SECURITY`: RLS tồn tại trên giấy nhưng không có tác dụng.
- **Job không mang tenant**, worker chạy query không có ngữ cảnh và hoặc lỗi, hoặc tệ hơn là chạy trên toàn bộ dữ liệu bằng role bỏ qua RLS.
- **Unique constraint toàn cục** (`UNIQUE (email)`), vừa sai nghiệp vụ vừa lộ thông tin qua thông báo lỗi.
- **Không có index bắt đầu bằng `tenant_id`**, khiến mọi query và policy RLS quét quá nhiều dòng khi bảng lớn.
:::
:::en
## 10. Common mistakes

- **Trusting a client-declared tenant** (header, subdomain, parameter) without checking membership.
- **Cache keys without the tenant**, or a CDN caching tenant data without `private`.
- **Setting the tenant variable at session level** (`SET`, `set_config(..., false)`) with a connection pool, so the next request runs as the previous request's tenant.
- **The app connecting as the table owner** without `FORCE ROW LEVEL SECURITY`: RLS exists on paper but does nothing.
- **Jobs without a tenant**: the worker runs queries without context and either fails or, worse, runs over all data with a role that bypasses RLS.
- **Global unique constraints** (`UNIQUE (email)`): wrong for the business and leaks information through error messages.
- **No index starting with `tenant_id`**, so every query and RLS policy scans too many rows once tables grow.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Bạn chọn database riêng, schema riêng hay bảng chung cho một SaaS mới? / Do you choose database-per-tenant, schema-per-tenant or shared tables for a new SaaS?</summary>

:::vi
Tôi hỏi về số lượng và kích thước tenant, yêu cầu tuân thủ, và khả năng vận hành của team. Với SaaS mới nhắm tới nhiều khách nhỏ và vừa, tôi chọn bảng chung có `tenant_id` vì chi phí thấp, migration một lần, và dễ báo cáo; bảo vệ bằng nhiều lớp gồm kiểm tra membership, tầng dữ liệu tự lọc, Row-Level Security và test cô lập. Nhưng tôi thiết kế sẵn tenant catalog và để code không giả định nơi lưu, để sau này khách enterprise cần cô lập vật lý hoặc dữ liệu ở khu vực riêng thì chuyển họ sang database riêng mà không phải viết lại ứng dụng. Nếu ngay từ đầu chỉ có vài chục khách lớn với yêu cầu tuân thủ chặt, tôi chọn database riêng.
:::
:::en
I ask about tenant count and size, compliance requirements, and the team's operational capacity. For a new SaaS targeting many small and medium customers, I pick shared tables with `tenant_id`: low cost, one-time migrations, easy reporting; protected by layers including membership checks, a self-filtering data layer, Row-Level Security and isolation tests. But I build in a tenant catalog and keep code agnostic about storage location, so when an enterprise customer later needs physical isolation or regional data, I can move them to their own database without rewriting the app. If from day one it's a few dozen large customers with strict compliance, I'd go database-per-tenant.
:::

</details>

<details>
<summary>Q2. Làm sao đảm bảo một query không bao giờ trả dữ liệu của tenant khác? / How do you ensure a query never returns another tenant's data?</summary>

:::vi
Không dựa vào một lớp duy nhất. Thứ nhất, tenant được xác định và xác thực ở đầu request: người dùng phải là thành viên của tenant đó, không tin header client gửi. Thứ hai, tenant được giữ trong ngữ cảnh request (`AsyncLocalStorage`) và tầng truy cập dữ liệu tự chèn điều kiện tenant vào mọi query. Thứ ba, PostgreSQL Row-Level Security làm lưới an toàn: app kết nối bằng role không phải chủ bảng, không có `BYPASSRLS`, đặt tenant bằng `set_config` cục bộ trong transaction để không rò qua connection pool, và bật `FORCE ROW LEVEL SECURITY`. Thứ tư, khoá chính, unique và khoá ngoại bao gồm `tenant_id`. Thứ năm, test tự động trong CI dùng hai tenant và thử truy cập chéo trên mọi endpoint. Ngoài database, tôi kiểm tra cả cache key, file storage, search index và background job đều mang tenant.
:::
:::en
Not with a single layer. First, the tenant is resolved and authenticated at the start of the request: the user must be a member, and I don't trust a client-sent header. Second, the tenant lives in request context (`AsyncLocalStorage`) and the data access layer injects the tenant condition into every query. Third, PostgreSQL Row-Level Security is the safety net: the app connects as a non-owner role without `BYPASSRLS`, sets the tenant with a transaction-local `set_config` so it can't leak across pooled connections, and `FORCE ROW LEVEL SECURITY` is on. Fourth, primary keys, unique constraints and foreign keys include `tenant_id`. Fifth, automated CI tests use two tenants and attempt cross-access on every endpoint. Beyond the database, I check that cache keys, file storage, search indexes and background jobs all carry the tenant.
:::

</details>

<details>
<summary>Q3. Một tenant lớn chạy export dữ liệu làm toàn bộ khách hàng khác bị chậm. Bạn xử lý ngắn hạn và dài hạn thế nào? / One large tenant's data export slows down every other customer. What do you do short and long term?</summary>

:::vi
Ngắn hạn: giới hạn hoặc tạm dừng job export đó, chuyển nó sang chạy trên read replica, và thông báo cho khách hàng. Dài hạn: đặt quota và giới hạn đồng thời theo tenant cho job nặng, dùng hàng đợi công bằng (round-robin theo tenant) để một tenant không chiếm hết worker, đặt `statement_timeout`, chạy export và báo cáo trên replica hoặc kho dữ liệu riêng, export theo lô có phân trang keyset thay vì một query khổng lồ, và giám sát tài nguyên theo tenant để phát hiện sớm. Nếu tenant đó liên tục lớn hơn hẳn phần còn lại, đó là ứng viên để chuyển sang database riêng, có thể kèm gói cước cao hơn.
:::
:::en
Short term: throttle or pause that export job, move it to a read replica, and inform the customer. Long term: per-tenant quotas and concurrency limits for heavy jobs, fair queuing (round-robin per tenant) so one tenant can't take all workers, a `statement_timeout`, exports and reports on a replica or separate data store, batched exports with keyset pagination instead of one giant query, and per-tenant resource monitoring for early detection. If that tenant is consistently much larger than the rest, it's a candidate for its own database, possibly with a higher-tier plan.
:::

</details>

<details>
<summary>Q4. Dùng RLS với connection pool có cạm bẫy gì? / What's the pitfall of using RLS with a connection pool?</summary>

:::vi
Kết nối trong pool được dùng lại giữa các request. Nếu tôi đặt biến tenant bằng `SET app.tenant_id = ...` ở mức phiên và quên reset, request tiếp theo lấy kết nối đó có thể chạy với tenant của request trước, tức là chính RLS làm lộ dữ liệu. Với pooler ở chế độ transaction còn tệ hơn, vì các câu lệnh ngoài transaction có thể rơi vào kết nối server khác. Cách đúng là đặt biến cục bộ trong transaction, bằng `SET LOCAL` hoặc `set_config(name, value, true)`, để nó tự mất khi commit hoặc rollback, và mọi truy cập bảng tenant đều phải nằm trong transaction đó. Ngoài ra policy dùng `current_setting` nên khi biến chưa được đặt, query sẽ lỗi thay vì trả hết dữ liệu: biến chưa từng được đặt trong phiên thì `current_setting` báo lỗi, còn nếu kết nối đã từng dùng `SET LOCAL` thì biến trở về chuỗi rỗng và phép ép kiểu `''::uuid` báo lỗi; và role của ứng dụng không được là chủ bảng hoặc có `BYPASSRLS`.
:::
:::en
Pooled connections are reused across requests. If I set the tenant with session-level `SET app.tenant_id = ...` and forget to reset it, the next request that gets that connection may run as the previous request's tenant, meaning RLS itself leaks data. With a transaction-mode pooler it's worse, because statements outside a transaction may land on a different server connection. The right approach is a transaction-local setting, via `SET LOCAL` or `set_config(name, value, true)`, so it vanishes on commit or rollback, with all tenant-table access inside that transaction. Also, the policy uses `current_setting`, so when the variable isn't set the query fails rather than returning everything: if it was never set in the session, `current_setting` raises an error, and if the connection used `SET LOCAL` before, the value reverts to an empty string and the `''::uuid` cast fails; and the app role must not own the tables or have `BYPASSRLS`.
:::

</details>

<details>
<summary>Q5. Một khách hàng enterprise đang ở pool muốn có database riêng. Bạn chuyển họ thế nào mà gần như không downtime? / An enterprise customer in the pool wants their own database. How do you move them with near-zero downtime?</summary>

:::vi
Tôi tạo database silo với cùng phiên bản schema, sao chép dữ liệu của tenant theo `tenant_id` trong khi tenant vẫn chạy bình thường, rồi bật CDC để đồng bộ các thay đổi tiếp diễn cho đến khi độ trễ gần 0. Khi cutover, tôi đặt tenant ở chế độ chỉ đọc vài phút, chờ thay đổi cuối cùng, so sánh số dòng và checksum, rồi cập nhật tenant catalog trỏ sang silo và xoá cache. Nếu kiểm tra lệch thì quay lại pha đồng bộ. Tôi giữ dữ liệu cũ một thời gian để có đường lui. Điều kiện tiên quyết là code chọn kết nối qua catalog và mọi bảng đều có `tenant_id`; nếu không có hai điều đó, đây là một dự án viết lại chứ không phải một thao tác vận hành.
:::
:::en
I create a silo database at the same schema version, copy the tenant's data by `tenant_id` while the tenant keeps running normally, then turn on CDC to sync ongoing changes until lag is near zero. At cutover I put the tenant in read-only mode for a few minutes, wait for the final changes, compare row counts and checksums, then point the tenant catalog at the silo and clear caches. If verification mismatches, I go back to the sync phase. I keep the old data for a while as a way back. The prerequisite is that code picks connections via the catalog and every table has `tenant_id`; without those two, this is a rewrite project, not an operational task.
:::

</details>

:::vi
## 12. Tóm tắt

- Ba mô hình: silo (DB riêng), bridge (schema riêng), pool (bảng chung + `tenant_id`); thực tế thường là lai theo phân khúc khách hàng, điều phối qua tenant catalog.
- Tenant phải được xác thực (người dùng là thành viên), không chỉ được khai báo; truyền qua `AsyncLocalStorage`, và mang theo tường minh vào job, cache key, log, storage, search.
- RLS ghép `USING` vào mọi query như một security barrier, `WITH CHECK` chặn ghi sai tenant bằng lỗi; owner và `BYPASSRLS` bỏ qua RLS trừ khi `FORCE`.
- Đặt biến tenant cục bộ trong transaction; biến ở mức phiên với connection pool khiến chính RLS làm lộ dữ liệu.
- Phòng thủ nhiều lớp: membership, tầng dữ liệu tự lọc, RLS, khoá có `tenant_id`, test cô lập trong CI.
- Chống noisy neighbor bằng hàng đợi công bằng, quota, `statement_timeout`, tách workload nặng, shard theo tenant.
- Có `tenant_id` trên mọi bảng từ ngày đầu; đó là điều kiện để chuyển tenant giữa các mô hình về sau.
:::
:::en
## 12. Summary

- Three models: silo (DB per tenant), bridge (schema per tenant), pool (shared tables + `tenant_id`); reality is usually a hybrid by customer segment, routed through a tenant catalog.
- The tenant must be authenticated (the user is a member), not just declared; propagate it with `AsyncLocalStorage` and carry it explicitly into jobs, cache keys, logs, storage and search.
- RLS merges `USING` into every query as a security barrier, and `WITH CHECK` blocks wrong-tenant writes with an error; owners and `BYPASSRLS` skip RLS unless `FORCE` is set.
- Set the tenant variable locally inside a transaction; a session-level variable with a connection pool makes RLS itself leak data.
- Defense in depth: membership, a self-filtering data layer, RLS, keys including `tenant_id`, isolation tests in CI.
- Fight noisy neighbors with fair queues, quotas, `statement_timeout`, isolated heavy workloads, and sharding by tenant.
- Put `tenant_id` on every table from day one; it's what lets you move tenants between models later.
:::
