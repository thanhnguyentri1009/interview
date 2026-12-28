---
title_vi: "Phân quyền quy mô lớn: RBAC, ABAC, SSO"
title_en: "Authorization at scale: RBAC, ABAC, SSO"
summary_vi: Vài câu if kiểm tra role là đủ cho ứng dụng nhỏ, nhưng sẽ vỡ khi có nhiều tenant, nhiều service và khách hàng doanh nghiệp đòi SSO. Bài này so sánh RBAC, ABAC và ReBAC kèm cách từng loại được đánh giá (duyệt đồ thị tuple, dấu vết policy), tách quyết định ra policy engine, độ tươi và zookie, bài toán lọc danh sách, và luồng SSO với OIDC (PKCE), SAML và SCIM.
summary_en: A few if-statements checking roles work for a small app, but break with many tenants, many services and enterprise customers demanding SSO. This compares RBAC, ABAC and ReBAC with how each is evaluated (tuple graph traversal, policy traces), moving decisions into a policy engine, freshness and zookies, the list-filtering problem, and SSO flows with OIDC (PKCE), SAML and SCIM.
tags: authorization, rbac, abac, sso, oidc, security, interview
---

:::vi
## 1. Vấn đề: phân quyền rải rác trong code

Ứng dụng bắt đầu với `if (user.role === 'admin')`. Vài năm sau:
- Có 400 chỗ kiểm tra quyền rải khắp 20 service, mỗi chỗ viết một kiểu.
- Khách hàng doanh nghiệp muốn role tùy chỉnh: "kế toán chi nhánh Hà Nội chỉ xem hóa đơn dưới 50 triệu của chi nhánh mình".
- Câu hỏi của auditor "ai có quyền xem dữ liệu lương?" không ai trả lời được mà không đọc code.
- Nhân viên nghỉ việc nhưng tài khoản trong ứng dụng vẫn hoạt động vì quản lý user tách rời hệ thống nhân sự của khách hàng.
- Một endpoint quên kiểm tra quyền sở hữu và lộ dữ liệu của tenant khác (IDOR).

Phân quyền ở quy mô lớn cần trả lời bốn câu hỏi thiết kế: **mô hình** nào để diễn đạt quyền (RBAC, ABAC, ReBAC), quyết định được **đưa ra ở đâu** (trong code, thư viện chung, hay dịch vụ riêng), **dữ liệu** phân quyền nằm ở đâu và đồng bộ ra sao, và **danh tính** đến từ đâu (SSO). Phân biệt authentication và authorization ở bài [cơ bản](#/backend/fresher/auth-basics); JWT và OAuth ở bài [JWT và OAuth 2.0](#/backend/junior/jwt-oauth).
:::
:::en
## 1. The problem: authorization scattered through the code

An app starts with `if (user.role === 'admin')`. A few years later:
- There are 400 permission checks across 20 services, each written differently.
- Enterprise customers want custom roles: "branch accountants in Hanoi may only view invoices under 50 million from their own branch".
- An auditor asks "who can view payroll data?" and nobody can answer without reading the code.
- Employees leave, but their accounts in the app stay active because user management is disconnected from the customer's HR system.
- One endpoint forgets an ownership check and leaks another tenant's data (IDOR).

Authorization at scale means answering four design questions: which **model** expresses permissions (RBAC, ABAC, ReBAC), **where** decisions are made (inline code, a shared library, or a dedicated service), where authorization **data** lives and how it's synced, and where **identity** comes from (SSO). Authentication vs authorization is covered in [the basics](#/backend/fresher/auth-basics); JWT and OAuth in [JWT and OAuth 2.0](#/backend/junior/jwt-oauth).
:::

:::vi
## 2. RBAC: quyền theo vai trò

**RBAC (Role-Based Access Control)**: quyền (permission) gắn với vai trò (role), user được gán vai trò. User → Role → Permission. Ví dụ role `billing_admin` có `invoice:read`, `invoice:create`, `invoice:refund`.

Thiết kế đúng:
- Code kiểm tra **permission**, không kiểm tra role: `can(user, 'invoice:refund')` thay vì `user.role === 'admin'`. Nhờ đó thêm role mới hay chỉnh role không phải sửa code.
- Trong hệ **multi-tenant**, việc gán role phải có phạm vi (scope): user A là `admin` ở tenant X nhưng chỉ là `viewer` ở tenant Y. Bảng gán role cần cột `tenant_id` (và có thể phạm vi nhỏ hơn như project). Xem [kiến trúc multi-tenant](#/fullstack/senior/multi-tenant).
- Có thể có **phân cấp role** (manager kế thừa quyền của member).

Hạn chế của RBAC: **role explosion**. Khi quyền phụ thuộc vào thuộc tính ("chỉ chi nhánh của mình", "chỉ dưới 50 triệu", "chỉ trong giờ làm việc"), RBAC thuần phải tạo role cho mọi tổ hợp: `accountant_hanoi_under_50m`... Số role bùng nổ và không quản lý nổi. RBAC cũng không diễn đạt tự nhiên được quyền trên từng đối tượng cụ thể ("tôi chia sẻ tài liệu này cho An").
:::
:::en
## 2. RBAC: permissions by role

**RBAC (Role-Based Access Control)**: permissions attach to roles, and users are assigned roles. User → Role → Permission. The `billing_admin` role has `invoice:read`, `invoice:create`, `invoice:refund`.

Doing it right:
- Code checks **permissions**, not roles: `can(user, 'invoice:refund')` rather than `user.role === 'admin'`. Adding or adjusting roles then needs no code changes.
- In a **multi-tenant** system, role assignments must be scoped: user A is `admin` in tenant X but only `viewer` in tenant Y. The assignment table needs a `tenant_id` column (and possibly narrower scopes like project). See [multi-tenant architecture](#/fullstack/senior/multi-tenant).
- Roles may be **hierarchical** (manager inherits member's permissions).

RBAC's limitation: **role explosion**. When permissions depend on attributes ("own branch only", "under 50 million only", "business hours only"), pure RBAC needs a role per combination: `accountant_hanoi_under_50m`... The role count explodes and becomes unmanageable. RBAC also can't naturally express permissions on individual objects ("I shared this document with An").
:::

```sql
-- Tenant-scoped RBAC
CREATE TABLE permissions (key TEXT PRIMARY KEY);                 -- 'invoice:refund'
CREATE TABLE roles (
  id         BIGSERIAL PRIMARY KEY,
  tenant_id  BIGINT,                 -- NULL = built-in role shared by all tenants
  name       TEXT NOT NULL,
  UNIQUE (tenant_id, name)
);
CREATE TABLE role_permissions (
  role_id        BIGINT REFERENCES roles(id),
  permission_key TEXT REFERENCES permissions(key),
  PRIMARY KEY (role_id, permission_key)
);
CREATE TABLE role_assignments (
  user_id   BIGINT NOT NULL,
  tenant_id BIGINT NOT NULL,         -- the scope of this assignment
  role_id   BIGINT NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, tenant_id, role_id)
);

-- Effective permissions of a user inside one tenant
SELECT DISTINCT rp.permission_key
FROM role_assignments ra
JOIN role_permissions rp ON rp.role_id = ra.role_id
WHERE ra.user_id = $1 AND ra.tenant_id = $2;
```

:::vi
## 3. ABAC và ReBAC

**ABAC (Attribute-Based Access Control)**: quyết định dựa trên **thuộc tính** của chủ thể (phòng ban, chi nhánh, cấp bậc), tài nguyên (chủ sở hữu, chi nhánh, số tiền, mức độ mật), hành động, và ngữ cảnh (thời gian, IP, thiết bị có được quản lý không). Policy dạng: "cho phép `invoice:approve` nếu `user.branch == invoice.branch` và `invoice.amount < user.approval_limit`". Linh hoạt hơn nhiều, không bùng nổ role. Cái giá: khó trả lời ngược "ai có quyền với tài nguyên X?", khó audit, và policy phức tạp dễ sai.

**ReBAC (Relationship-Based Access Control)**: quyền suy ra từ **quan hệ** giữa các đối tượng, dạng đồ thị. "An là editor của tài liệu D vì An là thành viên của nhóm G, và G là editor của thư mục F chứa D." Mô hình này nổi tiếng nhờ bài báo **Zanzibar** của Google mô tả hệ thống phân quyền dùng chung cho các sản phẩm như Drive. Các triển khai mã nguồn mở lấy cảm hứng: OpenFGA, SpiceDB, Ory Keto. Phù hợp cho chia sẻ tài liệu, phân cấp tổ chức/thư mục, cộng tác.

Thực tế thường **kết hợp**: RBAC cho quyền chức năng thô (ai được vào trang quản trị billing), ReBAC hoặc kiểm tra sở hữu cho quyền trên từng đối tượng, ABAC cho các điều kiện ngữ cảnh (hạn mức, giờ làm việc, mức độ mật).
:::
:::en
## 3. ABAC and ReBAC

**ABAC (Attribute-Based Access Control)**: decisions are based on **attributes** of the subject (department, branch, level), the resource (owner, branch, amount, classification), the action, and context (time, IP, whether the device is managed). A policy reads: "allow `invoice:approve` if `user.branch == invoice.branch` and `invoice.amount < user.approval_limit`". Far more flexible, with no role explosion. The cost: it's hard to answer the reverse question "who can access resource X?", hard to audit, and complex policies are easy to get wrong.

**ReBAC (Relationship-Based Access Control)**: permissions derive from **relationships** between objects, as a graph. "An is an editor of document D because An belongs to group G, and G is an editor of folder F, which contains D." The model is known from Google's **Zanzibar** paper, describing the shared authorization system behind products like Drive. Open-source implementations inspired by it: OpenFGA, SpiceDB, Ory Keto. It suits document sharing, org/folder hierarchies and collaboration.

In practice you **combine** them: RBAC for coarse functional permissions (who can open the billing admin area), ReBAC or ownership checks for per-object permissions, ABAC for contextual conditions (limits, business hours, classification).
:::

```text
model
  schema 1.1

type user

type organization
  relations
    define admin: [user]
    define member: [user] or admin

type folder
  relations
    define org: [organization]
    define editor: [user] or admin from org
    define viewer: [user] or editor or member from org

type document
  relations
    define parent: [folder]
    define owner: [user]
    define editor: [user] or owner or editor from parent
    define viewer: [user] or editor or viewer from parent
```

:::vi
Mô hình trên viết bằng DSL của OpenFGA: quyền `viewer` của tài liệu được suy ra từ người được chia sẻ trực tiếp, người có quyền editor, hoặc người có quyền viewer ở thư mục cha, và thư mục lại kế thừa từ tổ chức. Ứng dụng ghi các "tuple" quan hệ (`document:d1#parent@folder:f1`, `organization:acme#member@user:an`) và hỏi `check(user:an, viewer, document:d1)`.
:::
:::en
The model above is in OpenFGA's DSL: a document's `viewer` permission derives from direct shares, anyone with editor, or anyone who can view the parent folder, and the folder in turn inherits from the organization. The app writes relationship "tuples" (`document:d1#parent@folder:f1`, `organization:acme#member@user:an`) and asks `check(user:an, viewer, document:d1)`.
:::

:::vi
### Bên trong: một lệnh `check` của ReBAC được tính thế nào

Hệ ReBAC lưu **tuple** quan hệ dạng `đối_tượng#quan_hệ@chủ_thể` và một **mô hình** (như trên) nói quan hệ nào suy ra từ quan hệ nào. Lệnh `check` là một phép **duyệt đồ thị** theo các luật viết lại trong mô hình. Giả sử có bốn tuple:

| Tuple | Ý nghĩa |
|---|---|
| `organization:acme#member@user:binh` | Bình là thành viên Acme |
| `folder:f1#org@organization:acme` | thư mục f1 thuộc Acme |
| `document:d1#parent@folder:f1` | tài liệu d1 nằm trong f1 |
| `document:d1#owner@user:an` | An sở hữu d1 |

Hỏi `check(user:binh, viewer, document:d1)`. Engine mở rộng định nghĩa `viewer: [user] or editor or viewer from parent` thành ba nhánh:
1. **Nhánh `[user]` (gán trực tiếp):** có tuple `document:d1#viewer@user:binh` không? Không. Nhánh này sai.
2. **Nhánh `editor`:** tính `editor` của d1 = `[user] or owner or editor from parent`.
   - Gán trực tiếp: không. `owner`: chủ sở hữu là `user:an`, không phải Bình.
   - `editor from parent`: đọc tuple `document:d1#parent` được `folder:f1`, rồi tính đệ quy `folder:f1#editor` = `[user] or admin from org`. Không có gán trực tiếp; `org` của f1 là `acme`, Bình không phải `admin` của Acme. Nhánh sai.
3. **Nhánh `viewer from parent`:** đọc parent được `folder:f1`, tính `folder:f1#viewer` = `[user] or editor or member from org`.
   - Gán trực tiếp: không. `editor` của f1: đã tính ở bước 2, sai (engine thường cache kết quả con trong một lần check).
   - `member from org`: `org` của f1 là `acme`, tính `organization:acme#member` = `[user] or admin`. Có tuple `organization:acme#member@user:binh`. **Đúng.**
4. Một nhánh của phép `or` đúng là đủ: kết quả **allow**. Engine thực tế chạy các nhánh song song và dừng ngay khi có nhánh đúng.

Ba hệ quả thiết kế rút ra từ cách tính này:
- **Độ sâu đồ thị là chi phí.** Mỗi tầng thư mục lồng nhau là thêm một lượt đọc tuple. Engine đặt giới hạn độ sâu đệ quy để chống vòng lặp và truy vấn quá đắt.
- **Ghi rẻ, đọc tốn hơn.** Chia sẻ thư mục cho cả tổ chức chỉ là ghi **một** tuple, thay vì ghi quyền cho từng tài liệu. Đổi lại mỗi lần check phải suy luận.
- **Câu hỏi ngược** ("Bình xem được những gì?") cần duyệt theo chiều ngược lại, đắt hơn check nhiều. Đó là lý do bài toán lọc danh sách ở mục 5 khó.
:::
:::en
### Underneath: how a ReBAC `check` is computed

A ReBAC system stores relationship **tuples** of the form `object#relation@subject` plus a **model** (like the one above) saying which relations derive from which. A `check` is a **graph traversal** following the model's rewrite rules. Suppose there are four tuples:

| Tuple | Meaning |
|---|---|
| `organization:acme#member@user:binh` | Binh is a member of Acme |
| `folder:f1#org@organization:acme` | folder f1 belongs to Acme |
| `document:d1#parent@folder:f1` | document d1 is in f1 |
| `document:d1#owner@user:an` | An owns d1 |

Ask `check(user:binh, viewer, document:d1)`. The engine expands `viewer: [user] or editor or viewer from parent` into three branches:
1. **The `[user]` branch (direct assignment):** is there a tuple `document:d1#viewer@user:binh`? No. False.
2. **The `editor` branch:** compute d1's `editor` = `[user] or owner or editor from parent`.
   - Direct: no. `owner`: the owner is `user:an`, not Binh.
   - `editor from parent`: read the `document:d1#parent` tuple to get `folder:f1`, then recursively compute `folder:f1#editor` = `[user] or admin from org`. No direct assignment; f1's `org` is `acme`, and Binh isn't Acme's `admin`. False.
3. **The `viewer from parent` branch:** read the parent, `folder:f1`, and compute `folder:f1#viewer` = `[user] or editor or member from org`.
   - Direct: no. f1's `editor`: already computed in step 2, false (engines usually cache sub-results within one check).
   - `member from org`: f1's `org` is `acme`; compute `organization:acme#member` = `[user] or admin`. The tuple `organization:acme#member@user:binh` exists. **True.**
4. One true branch of an `or` is enough: the result is **allow**. Real engines run branches in parallel and stop as soon as one succeeds.

Three design consequences follow from this:
- **Graph depth is cost.** Each nested folder level adds another tuple read. Engines cap recursion depth to prevent cycles and runaway queries.
- **Writes are cheap, reads cost more.** Sharing a folder with a whole organization writes **one** tuple instead of granting access on every document. In exchange, every check has to reason.
- **The reverse question** ("what can Binh see?") needs traversal in the opposite direction, far more expensive than a check. That's why the list-filtering problem in section 5 is hard.
:::

```mermaid
flowchart TD
    C["check binh viewer document:d1"] --> V1["d1 viewer: direct tuple?"]
    C --> V2["d1 editor"]
    C --> V3["viewer from parent: folder:f1 viewer"]
    V1 --> N1["No"]
    V2 --> E1["direct or owner: owner is an, No"]
    V2 --> E2["editor from parent: f1 editor, admin from org acme, No"]
    V3 --> F1["f1 viewer direct: No"]
    V3 --> F2["f1 editor: cached, No"]
    V3 --> F3["member from org: acme member binh"]
    F3 --> Y["Tuple exists: ALLOW"]
```

:::vi
## 4. Quyết định ở đâu: PEP, PDP và policy engine

Kiến trúc chuẩn tách hai vai trò:
- **PEP (Policy Enforcement Point)**: nơi chặn request và thi hành quyết định: middleware, gateway, hay đoạn code trong service.
- **PDP (Policy Decision Point)**: nơi đánh giá policy và trả lời allow/deny. Có thể là thư viện trong process, sidecar, hoặc dịch vụ tập trung.

**Policy-as-code**: thay vì if/else rải rác, policy được viết bằng ngôn ngữ riêng, lưu trong git, review, test và deploy như code. Ví dụ: **OPA** (Open Policy Agent) với ngôn ngữ Rego, **Cedar** (do AWS phát triển, dùng trong Amazon Verified Permissions). Lợi ích: một nơi để đọc và audit, test policy độc lập, thay đổi policy không cần deploy lại service.

Các đánh đổi khi chọn vị trí PDP:
- **Thư viện hoặc sidecar cạnh service**: độ trễ rất thấp (gọi local), không phụ thuộc mạng; nhưng phải phân phối policy và dữ liệu tới từng nơi.
- **Dịch vụ tập trung** (như hệ kiểu Zanzibar): một nguồn dữ liệu quan hệ thống nhất; nhưng mọi request thêm một lời gọi mạng, và nếu dịch vụ này chết thì... mọi thứ bị từ chối (hoặc tệ hơn, bị cho phép nếu ai đó cài fail-open).

**Fail-closed** là mặc định đúng cho phân quyền: không lấy được quyết định thì từ chối. Để không biến PDP thành điểm sập toàn hệ thống, cần chạy nhiều instance, cache quyết định ngắn hạn, và timeout chặt.

**Độ tươi và cache**: cache quyết định giúp nhanh, nhưng khi thu hồi quyền (đuổi việc, gỡ chia sẻ), quyền cũ còn hiệu lực tới khi cache hết hạn. Zanzibar giải quyết bằng token nhất quán ("zookie"): khi ghi thay đổi quyền, client nhận token và có thể yêu cầu kiểm tra ít nhất mới bằng thời điểm đó. Ở mức đơn giản hơn: TTL ngắn cho cache quyết định và chủ động xóa cache khi có thay đổi quan trọng.

**Đừng nhồi quyền vào JWT**: đưa danh sách permission vào access token khiến token phình to, và quyền chỉ cập nhật khi token được cấp lại. Token nên chứa danh tính và vài claim ổn định (tenant, có thể vài role thô); quyền chi tiết tra lúc kiểm tra.
:::
:::en
## 4. Where decisions are made: PEP, PDP and policy engines

The standard architecture separates two roles:
- **PEP (Policy Enforcement Point)**: where the request is intercepted and the decision enforced: middleware, a gateway, or code inside the service.
- **PDP (Policy Decision Point)**: where policy is evaluated and allow/deny returned. It can be an in-process library, a sidecar, or a central service.

**Policy-as-code**: instead of scattered if/else, policies are written in a dedicated language, kept in git, reviewed, tested and deployed like code. Examples: **OPA** (Open Policy Agent) with the Rego language, and **Cedar** (developed by AWS, used in Amazon Verified Permissions). Benefits: one place to read and audit, policies tested in isolation, and policy changes without redeploying services.

Trade-offs in placing the PDP:
- **A library or sidecar next to the service**: very low latency (local call), no network dependency; but policy and data must be distributed to every location.
- **A central service** (e.g. a Zanzibar-style system): one unified source of relationship data; but every request adds a network call, and if the service dies... everything is denied (or worse, allowed, if someone configured fail-open).

**Fail-closed** is the right default for authorization: no decision means deny. To keep the PDP from becoming a system-wide outage point, run multiple instances, cache decisions briefly, and use tight timeouts.

**Freshness and caching**: caching decisions makes things fast, but when access is revoked (someone is fired, a share is removed) the old permission survives until the cache expires. Zanzibar addresses this with consistency tokens ("zookies"): a permission write returns a token, and later checks can demand results at least as fresh as that point. More simply: short TTLs on decision caches, and active invalidation on important changes.

**Don't stuff permissions into the JWT**: putting a permission list in the access token bloats it, and permissions only update when a new token is issued. Tokens should carry identity and a few stable claims (tenant, maybe a couple of coarse roles); fine-grained permissions are looked up at check time.
:::

```text
package invoices.authz

import rego.v1

default allow := false

allow if {   # coarse permission from roles, scoped to the tenant
  input.action == "invoice:read"
  input.resource.tenant_id == input.user.tenant_id
  "invoice:read" in input.user.permissions
}

allow if {   # attribute-based approval rule
  input.action == "invoice:approve"
  input.resource.tenant_id == input.user.tenant_id
  input.resource.branch == input.user.branch
  input.resource.amount < input.user.approval_limit
  input.resource.created_by != input.user.id      # no self-approval
}
```

```ts
// PEP in a service: ask the PDP (OPA sidecar here), fail closed, check every object
type Decision = { result?: boolean }

async function isAllowed(input: unknown): Promise<boolean> {
  try {
    const res = await fetch('http://localhost:8181/v1/data/invoices/authz/allow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input }),
      signal: AbortSignal.timeout(50),
    })
    if (!res.ok) return false
    const body = (await res.json()) as Decision
    return body.result === true
  } catch {
    return false // fail closed
  }
}

export async function approveInvoice(user: AuthUser, invoiceId: string) {
  const invoice = await invoices.findById(invoiceId) // load the object first...
  if (!invoice) throw new NotFound()
  const ok = await isAllowed({ user, action: 'invoice:approve', resource: invoice }) // ...then decide on it
  if (!ok) throw new NotFound() // don't reveal existence across tenants
  await audit.log({ actor: user.id, action: 'invoice:approve', resource: invoiceId })
  return invoices.approve(invoiceId)
}

type AuthUser = { id: string; tenant_id: string; branch: string; approval_limit: number; permissions: string[] }
declare const invoices: { findById(id: string): Promise<any>; approve(id: string): Promise<void> }
declare const audit: { log(e: object): Promise<void> }
declare class NotFound extends Error {}
```

:::vi
### Bên trong: PDP đánh giá một quyết định ABAC

Code ở trên thể hiện luồng PEP → PDP. Theo dõi chi tiết một lần duyệt hóa đơn: user Chi (chi nhánh HN, hạn mức duyệt 50 triệu) duyệt hóa đơn INV-7 (chi nhánh HN, 32 triệu, do Dũng tạo):
1. **PEP** (hàm `approveInvoice`) xác thực xong danh tính, **nạp đối tượng** INV-7 từ database. Thứ tự này quan trọng: quyết định phải dựa trên thuộc tính thật của đối tượng, không dựa trên những gì client gửi lên.
2. PEP gom **input**: thuộc tính chủ thể (tenant, branch, approval_limit, permissions), hành động, thuộc tính tài nguyên. Những thuộc tính không có sẵn được lấy từ các nguồn khác; trong thuật ngữ chuẩn, nơi cung cấp thuộc tính gọi là **PIP** (Policy Information Point), ví dụ hệ thống nhân sự cho hạn mức duyệt.
3. **PDP** (OPA) đánh giá. `default allow := false` nghĩa là không luật nào khớp thì từ chối. Các luật `allow if { ... }` là phép **hoặc** giữa các luật, và các điều kiện trong một luật là phép **và**.
4. PDP trả `{ "result": true }`. PEP thi hành, ghi audit log, rồi thực hiện hành động.

Bảng dưới là "dấu vết" đánh giá luật thứ hai cho trường hợp này:

| Điều kiện | Giá trị | Kết quả |
|---|---|---|
| `input.action == "invoice:approve"` | `"invoice:approve"` | ✅ |
| cùng tenant | `t1 == t1` | ✅ |
| cùng chi nhánh | `HN == HN` | ✅ |
| `amount < approval_limit` | `32.000.000 < 50.000.000` | ✅ |
| `created_by != user.id` | `dung != chi` | ✅ |
| **Luật thứ hai** | tất cả đúng | **allow** |

Nếu hóa đơn là 60 triệu, dòng thứ tư sai, luật thứ hai sai, luật thứ nhất không khớp vì hành động khác, kết quả rơi về mặc định `false`. Vì policy là dữ liệu có cấu trúc, bạn **viết test** cho nó như cho code (OPA có `opa test`), và câu hỏi của auditor "ai được duyệt hóa đơn trên 50 triệu?" được trả lời bằng cách đọc policy, không phải đọc 20 service.

**Độ tươi: "new enemy problem".** Bài báo Zanzibar nêu một kịch bản cụ thể cho thấy vì sao cache quyết định nguy hiểm:
1. Alice gỡ quyền của Bob khỏi thư mục F.
2. Alice thêm một tài liệu nhạy cảm mới vào F.
3. Nếu lần kiểm tra quyền của Bob trên tài liệu mới dùng dữ liệu ACL **cũ hơn bước 1** (từ cache, hoặc từ replica chưa kịp cập nhật), Bob xem được nội dung mà theo thứ tự thời gian anh ta không bao giờ được thấy.

Zanzibar giải quyết bằng **zookie**: khi nội dung được sửa, ứng dụng lấy một token nhất quán gắn với thời điểm đó và lưu cùng nội dung. Lần check sau gửi kèm zookie, yêu cầu hệ thống đánh giá trên dữ liệu **ít nhất mới bằng** thời điểm đó, nên chắc chắn đã thấy việc gỡ quyền ở bước 1. Các hệ mã nguồn mở như SpiceDB có cơ chế tương tự (consistency token theo request).
:::
:::en
### Underneath: how the PDP evaluates an ABAC decision

The code above shows the PEP → PDP flow. Follow one approval in detail: user Chi (branch HN, approval limit 50 million) approves invoice INV-7 (branch HN, 32 million, created by Dung):
1. The **PEP** (the `approveInvoice` function), with identity already authenticated, **loads the object** INV-7 from the database. The order matters: the decision must rest on the object's real attributes, not on whatever the client sent.
2. The PEP assembles the **input**: subject attributes (tenant, branch, approval_limit, permissions), the action, resource attributes. Attributes not at hand come from other sources; in standard terminology the attribute source is the **PIP** (Policy Information Point), e.g. the HR system for approval limits.
3. The **PDP** (OPA) evaluates. `default allow := false` means deny if no rule matches. Separate `allow if { ... }` rules combine with **or**, and the conditions inside one rule combine with **and**.
4. The PDP returns `{ "result": true }`. The PEP enforces it, writes the audit log, and performs the action.

The table below is the evaluation "trace" of the second rule for this case:

| Condition | Value | Result |
|---|---|---|
| `input.action == "invoice:approve"` | `"invoice:approve"` | ✅ |
| same tenant | `t1 == t1` | ✅ |
| same branch | `HN == HN` | ✅ |
| `amount < approval_limit` | `32,000,000 < 50,000,000` | ✅ |
| `created_by != user.id` | `dung != chi` | ✅ |
| **Second rule** | all true | **allow** |

If the invoice were 60 million, the fourth row fails, the second rule fails, the first rule doesn't match because the action differs, and the result falls back to the default `false`. Because the policy is structured data, you **write tests** for it like code (OPA has `opa test`), and the auditor's question "who can approve invoices over 50 million?" is answered by reading the policy, not 20 services.

**Freshness: the "new enemy problem".** The Zanzibar paper describes a concrete scenario showing why cached decisions are dangerous:
1. Alice removes Bob's access to folder F.
2. Alice adds a new sensitive document to F.
3. If the check for Bob on the new document uses ACL data **older than step 1** (from a cache, or a replica that hasn't caught up), Bob sees content that, in time order, he should never have seen.

Zanzibar solves it with a **zookie**: when content is modified, the application obtains a consistency token tied to that moment and stores it with the content. Later checks send the zookie, asking the system to evaluate on data **at least as fresh as** that moment, which guarantees the removal in step 1 is visible. Open-source systems like SpiceDB have a similar mechanism (per-request consistency tokens).
:::

```mermaid
sequenceDiagram
    participant Alice
    participant App
    participant Z as "Authz service (ReBAC)"
    participant Bob
    Alice->>App: remove Bob from folder F
    App->>Z: delete tuple folder F viewer Bob
    Alice->>App: add new doc D to folder F
    App->>Z: write tuple D parent F
    Z-->>App: zookie z2 (consistency token)
    App->>App: store z2 with document D
    Bob->>App: open document D
    App->>Z: check Bob viewer D, at least as fresh as z2
    Z-->>App: deny, removal is visible at z2
    App-->>Bob: 404
```

:::vi
## 5. Bài toán lọc danh sách

Kiểm tra "user có xem được hóa đơn #42 không" thì dễ. Khó hơn nhiều: "**liệt kê** 20 hóa đơn mới nhất mà user xem được", trong hàng triệu hóa đơn. Lấy hết rồi kiểm tra từng cái thì không chạy nổi; lấy 20 rồi lọc thì có thể còn 3 và phân trang vỡ.

Các cách:
- **Đẩy điều kiện vào query**: dịch policy thành mệnh đề `WHERE` (`tenant_id = $1 AND branch = $2`). Hiệu quả nhất khi policy đơn giản. OPA có tính năng partial evaluation để sinh điều kiện còn lại từ policy.
- **Row-Level Security** của PostgreSQL: database tự áp điều kiện cho mọi query, là lưới an toàn tốt cho cô lập tenant, kể cả khi developer quên điều kiện trong code.
- **ReBAC ListObjects**: hệ ReBAC trả về danh sách ID đối tượng user truy cập được, rồi query theo danh sách đó. Ổn khi danh sách không quá lớn.
- **Phi chuẩn hóa ACL vào search index**: lưu danh sách nhóm/người được xem trong document của Elasticsearch và lọc theo đó; phải đồng bộ khi quyền thay đổi.
:::
:::en
## 5. The list-filtering problem

Checking "can this user view invoice #42" is easy. Much harder: "**list** the 20 most recent invoices this user can view", among millions. Fetching everything and checking each won't scale; fetching 20 then filtering may leave 3 and break pagination.

Options:
- **Push conditions into the query**: translate the policy into a `WHERE` clause (`tenant_id = $1 AND branch = $2`). Most efficient when policies are simple. OPA's partial evaluation can generate the residual conditions from a policy.
- **PostgreSQL Row-Level Security**: the database applies the condition to every query, a good safety net for tenant isolation even when a developer forgets the condition in code.
- **ReBAC ListObjects**: the ReBAC system returns the IDs the user can access, then you query by those IDs. Works while the list isn't huge.
- **Denormalize ACLs into the search index**: store allowed groups/users in the Elasticsearch document and filter on them; keep it in sync when permissions change.
:::

```sql
-- Row-Level Security as a tenant-isolation safety net
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON invoices
  USING (tenant_id = current_setting('app.tenant_id')::bigint);

-- Per request, inside the transaction (SET LOCAL resets at commit/rollback,
-- which matters with pooled connections):
-- BEGIN; SET LOCAL app.tenant_id = '42'; SELECT ... FROM invoices ...; COMMIT;
-- Note: table owners and superusers bypass RLS unless FORCE ROW LEVEL SECURITY is set,
-- so the app should connect as a non-owner role.
```

:::vi
## 6. SSO: OIDC, SAML và SCIM

Khách hàng doanh nghiệp muốn nhân viên đăng nhập bằng tài khoản công ty (Microsoft Entra ID, Okta, Google Workspace) thay vì mật khẩu riêng cho ứng dụng của bạn. Đó là **SSO (Single Sign-On)**: ứng dụng của bạn là **Service Provider (SP)** hoặc **Relying Party (RP)**, tin tưởng **Identity Provider (IdP)** của khách hàng xác thực người dùng.

Hai giao thức chính:
- **OIDC (OpenID Connect)**: lớp danh tính xây trên OAuth 2.0. Luồng authorization code (kèm PKCE): chuyển hướng user tới IdP, IdP trả code, backend đổi code lấy **ID token** (JWT chứa danh tính: `sub`, `email`, `iss`, `aud`) và access token. Hiện đại, dùng JSON, phù hợp cả web và mobile.
- **SAML 2.0**: chuẩn cũ hơn dựa trên XML, rất phổ biến trong doanh nghiệp. IdP gửi một **assertion** XML đã ký về endpoint ACS của SP. Phải xác minh chữ ký, `Audience`, thời hạn, `InResponseTo`; lịch sử có nhiều lỗ hổng do xử lý XML signature sai, nên **dùng thư viện uy tín, không tự viết**.

Những điểm thiết kế ở quy mô lớn:
- **Định tuyến tới đúng IdP**: mỗi tenant có IdP riêng. Thường xác định theo domain email (`@acme.com` → IdP của Acme) hoặc theo subdomain của tenant.
- **Không tin email để liên kết tài khoản một cách mù quáng**: định danh ổn định là cặp `(issuer, sub)`. Chỉ cho một IdP xác nhận các domain mà tenant đó đã chứng minh sở hữu; nếu không, kẻ tấn công cấu hình một IdP bất kỳ trả email của người khác và chiếm tài khoản.
- **Provisioning**: **JIT (Just-In-Time)** tạo user ở lần đăng nhập đầu. Nhưng JIT không xử lý việc **nghỉ việc**: user bị khóa ở IdP vẫn còn session và tài khoản trong ứng dụng. **SCIM** là chuẩn API để IdP chủ động tạo, cập nhật, vô hiệu hóa user và nhóm trong ứng dụng của bạn. Khi nhận lệnh vô hiệu hóa, phải thu hồi session và refresh token ngay.
- **Map nhóm sang role**: nhóm từ IdP (claim `groups` hoặc qua SCIM) được ánh xạ sang role trong ứng dụng, do admin của tenant cấu hình.
- **Session**: SSO đăng nhập một lần không có nghĩa đăng xuất ở IdP sẽ đăng xuất ở mọi ứng dụng; single logout phức tạp và thường không đáng tin. Giữ session ứng dụng có thời hạn hợp lý và kiểm tra lại định kỳ.
- **Lối thoát khẩn cấp**: nếu IdP của khách hàng cấu hình sai, admin của họ bị khóa ngoài. Cần quy trình khôi phục được kiểm soát chặt.
:::
:::en
## 6. SSO: OIDC, SAML and SCIM

Enterprise customers want employees to sign in with their company account (Microsoft Entra ID, Okta, Google Workspace) rather than a separate password for your app. That's **SSO (Single Sign-On)**: your app is the **Service Provider (SP)** or **Relying Party (RP)**, trusting the customer's **Identity Provider (IdP)** to authenticate users.

Two main protocols:
- **OIDC (OpenID Connect)**: an identity layer on top of OAuth 2.0. With the authorization code flow (plus PKCE): redirect the user to the IdP, the IdP returns a code, the backend exchanges it for an **ID token** (a JWT carrying identity: `sub`, `email`, `iss`, `aud`) and an access token. Modern, JSON-based, fits both web and mobile.
- **SAML 2.0**: an older XML-based standard, very common in enterprises. The IdP posts a signed XML **assertion** to the SP's ACS endpoint. You must verify the signature, `Audience`, validity window and `InResponseTo`; there's a long history of vulnerabilities from mishandled XML signatures, so **use a reputable library, never roll your own**.

Design points at scale:
- **Routing to the right IdP**: each tenant has its own IdP. Usually resolved by email domain (`@acme.com` → Acme's IdP) or by the tenant's subdomain.
- **Don't blindly link accounts by email**: the stable identifier is the `(issuer, sub)` pair. Only let an IdP assert domains its tenant has proven it owns; otherwise an attacker configures any IdP to return someone else's email and takes over their account.
- **Provisioning**: **JIT (Just-In-Time)** creates the user on first login. But JIT doesn't handle **offboarding**: a user disabled at the IdP still has a session and an account in your app. **SCIM** is a standard API that lets the IdP actively create, update and deactivate users and groups in your app. On deactivation, revoke sessions and refresh tokens immediately.
- **Group-to-role mapping**: IdP groups (a `groups` claim or via SCIM) map to app roles, configured by the tenant's admin.
- **Sessions**: signing in once doesn't mean logging out at the IdP logs you out everywhere; single logout is complex and often unreliable. Keep app sessions to a sensible lifetime and re-validate periodically.
- **A break-glass path**: if a customer misconfigures their IdP, their admins are locked out. You need a tightly controlled recovery procedure.
:::

:::vi
### Đi qua từng bước: đăng nhập OIDC với authorization code và PKCE

Sơ đồ dưới đây là luồng mà ứng dụng của bạn (Relying Party) thực hiện với IdP của tenant. Mỗi tham số ngẫu nhiên tồn tại để chặn một kiểu tấn công cụ thể:
1. User nhập email `chi@acme.com`. Ứng dụng tra domain đã xác minh, biết tenant Acme dùng IdP nào.
2. Ứng dụng sinh ba giá trị ngẫu nhiên, lưu trong session phía server: **`state`** (chống CSRF trên callback: kẻ tấn công không thể khiến trình duyệt bạn hoàn tất đăng nhập bằng code của họ), **`nonce`** (gắn ID token với đúng lần đăng nhập này, chống phát lại token cũ), và **`code_verifier`**. Từ verifier tính `code_challenge = BASE64URL(SHA256(code_verifier))`.
3. Chuyển hướng trình duyệt tới endpoint `/authorize` của IdP kèm `client_id`, `redirect_uri`, `scope=openid email profile`, `state`, `nonce`, `code_challenge`.
4. IdP xác thực người dùng (mật khẩu, MFA, chính sách thiết bị: tất cả là việc của IdP), rồi chuyển hướng về `redirect_uri` kèm `code` và `state`.
5. Ứng dụng so `state` với giá trị trong session. Khác là dừng.
6. Backend gọi endpoint `/token` của IdP (kênh server với server) với `code` và `code_verifier`. IdP băm verifier, so với challenge đã nhận ở bước 3. Kẻ chặn được `code` trên đường redirect cũng không đổi được nó, vì không có verifier: đó là tác dụng của **PKCE**.
7. IdP trả **ID token** (JWT). Ứng dụng xác minh: chữ ký bằng JWKS của IdP, `iss` đúng issuer đã cấu hình **cho tenant này**, `aud` là `client_id` của mình, `exp` còn hạn, `nonce` khớp.
8. Tìm user theo cặp `(iss, sub)`; nếu chưa có và tenant cho phép JIT thì tạo. Ánh xạ nhóm sang role. Tạo session **mới** của ứng dụng.

Bước 7 với điều kiện "issuer của tenant này" là chỗ ngăn một tenant dùng IdP của mình để đăng nhập vào tài khoản của tenant khác.
:::
:::en
### Step by step: OIDC login with authorization code and PKCE

The diagram below is the flow your application (the Relying Party) runs with the tenant's IdP. Each random parameter exists to block a specific attack:
1. The user enters `chi@acme.com`. The app looks up the verified domain and learns which IdP tenant Acme uses.
2. The app generates three random values and stores them in the server-side session: **`state`** (CSRF protection on the callback: an attacker can't make your browser complete a login with their code), **`nonce`** (binds the ID token to this exact login, preventing replay of old tokens), and **`code_verifier`**. From the verifier it computes `code_challenge = BASE64URL(SHA256(code_verifier))`.
3. Redirect the browser to the IdP's `/authorize` endpoint with `client_id`, `redirect_uri`, `scope=openid email profile`, `state`, `nonce`, `code_challenge`.
4. The IdP authenticates the user (password, MFA, device policy: all the IdP's job), then redirects back to `redirect_uri` with `code` and `state`.
5. The app compares `state` with the session value. Mismatch means stop.
6. The backend calls the IdP's `/token` endpoint (server to server) with `code` and `code_verifier`. The IdP hashes the verifier and compares it with the challenge from step 3. Someone who intercepted `code` on the redirect still can't redeem it without the verifier: that's what **PKCE** buys.
7. The IdP returns the **ID token** (a JWT). The app verifies: signature via the IdP's JWKS, `iss` equals the issuer configured **for this tenant**, `aud` is its own `client_id`, `exp` not passed, `nonce` matches.
8. Look the user up by `(iss, sub)`; if absent and the tenant allows JIT, create them. Map groups to roles. Create a **new** application session.

Step 7's "issuer for this tenant" condition is what stops one tenant from using its own IdP to log into another tenant's accounts.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant RP as Your app (RP)
    participant IdP as Tenant IdP
    B->>RP: login with chi at acme.com
    RP->>RP: find IdP by verified domain, create state, nonce, code_verifier
    RP-->>B: redirect to IdP authorize with state, nonce, code_challenge
    B->>IdP: authorize request
    IdP->>IdP: authenticate user, MFA
    IdP-->>B: redirect to callback with code and state
    B->>RP: callback with code and state
    RP->>RP: state matches session
    RP->>IdP: token request with code and code_verifier
    IdP->>IdP: SHA256 of verifier equals challenge
    IdP-->>RP: ID token and access token
    RP->>RP: verify signature, iss for tenant, aud, exp, nonce
    RP->>RP: find user by iss and sub, map groups, new session
    RP-->>B: set session cookie
```

:::vi
## 7. Lỗi hay gặp

- **Kiểm tra role thay vì permission** trong code, nên mỗi lần đổi mô hình role là sửa code khắp nơi.
- **Chỉ kiểm tra ở gateway hoặc ở UI**: ẩn nút không phải là phân quyền; service phải tự kiểm tra trên từng đối tượng.
- **Quên phạm vi tenant**: `SELECT * FROM invoices WHERE id = $1` mà không có `tenant_id`, lộ dữ liệu chéo tenant.
- **Trả 403 cho tài nguyên của tenant khác**, tiết lộ rằng ID đó tồn tại; thường nên trả 404.
- **Nhồi permission vào JWT** sống lâu, nên thu hồi quyền không có hiệu lực ngay.
- **Fail-open** khi dịch vụ phân quyền lỗi.
- **Không có audit log** cho thay đổi quyền và hành động nhạy cảm, nên không trả lời được auditor.
- **Liên kết tài khoản SSO theo email** không xác minh domain; chỉ dùng JIT mà không có SCIM nên nhân viên nghỉ việc vẫn truy cập được.
:::
:::en
## 7. Common mistakes

- **Checking roles instead of permissions** in code, so every change to the role model means edits everywhere.
- **Checking only at the gateway or in the UI**: hiding a button isn't authorization; the service must check every object itself.
- **Forgetting the tenant scope**: `SELECT * FROM invoices WHERE id = $1` with no `tenant_id`, leaking data across tenants.
- **Returning 403 for another tenant's resource**, revealing that the ID exists; 404 is usually better.
- **Stuffing permissions into long-lived JWTs**, so revocation doesn't take effect promptly.
- **Failing open** when the authorization service errors.
- **No audit log** for permission changes and sensitive actions, so auditors get no answers.
- **Linking SSO accounts by email** without domain verification; JIT only with no SCIM, so departed employees keep access.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. RBAC, ABAC, ReBAC khác nhau thế nào và khi nào dùng cái nào? / How do RBAC, ABAC and ReBAC differ and when do you use each?</summary>

:::vi
RBAC gán quyền qua vai trò, đơn giản, dễ audit, hợp cho quyền chức năng như "ai được quản lý billing", nhưng bùng nổ role khi quyền phụ thuộc thuộc tính. ABAC quyết định dựa trên thuộc tính của user, tài nguyên và ngữ cảnh, linh hoạt cho quy tắc như hạn mức duyệt hay cùng chi nhánh, nhưng khó audit ngược. ReBAC suy quyền từ quan hệ dạng đồ thị, hợp cho chia sẻ tài liệu, thư mục, tổ chức lồng nhau. Thực tế tôi kết hợp: RBAC theo tenant cho quyền thô, kiểm tra sở hữu hoặc ReBAC cho từng đối tượng, ABAC cho điều kiện ngữ cảnh.
:::
:::en
RBAC grants permissions via roles; it's simple, easy to audit, and fits functional permissions like "who can manage billing", but roles explode when permissions depend on attributes. ABAC decides on attributes of the user, resource and context; it's flexible for rules like approval limits or same-branch access, but hard to audit in reverse. ReBAC derives permissions from a relationship graph and fits document sharing, folders and nested organizations. In practice I combine them: tenant-scoped RBAC for coarse permissions, ownership checks or ReBAC per object, ABAC for contextual conditions.
:::

</details>

<details>
<summary>Q2. Có nên đưa danh sách permission vào JWT không? / Should you put the permission list in the JWT?</summary>

:::vi
Thường là không. Token phình to theo số permission, có thể vượt giới hạn kích thước header; và quan trọng hơn, quyền chỉ cập nhật khi token được cấp lại, nên thu hồi quyền bị trễ bằng tuổi thọ token. Tôi để token chứa danh tính, tenant và có thể vài role thô ổn định, còn quyền chi tiết tra từ dịch vụ phân quyền hoặc cache ngắn hạn lúc kiểm tra. Nếu bắt buộc đưa vào token thì giữ access token sống ngắn.
:::
:::en
Usually not. Tokens grow with the number of permissions and can exceed header size limits; more importantly, permissions only update when a new token is issued, so revocation lags by the token's lifetime. I keep identity, tenant and perhaps a few stable coarse roles in the token, and look up fine-grained permissions from the authorization service or a short-lived cache at check time. If they must go in the token, keep access tokens short-lived.
:::

</details>

<details>
<summary>Q3. Làm sao liệt kê "các tài liệu tôi xem được" khi quyền được tính qua nhiều tầng chia sẻ? / How do you list "documents I can view" when permissions flow through layers of sharing?</summary>

:::vi
Không thể lấy hết rồi kiểm tra từng cái. Với hệ ReBAC, tôi dùng API kiểu ListObjects để lấy ID các tài liệu user xem được rồi query theo danh sách đó, phù hợp khi số lượng vừa phải. Với quy mô lớn hơn, phi chuẩn hóa: lưu danh sách nhóm và user được xem vào search index, cập nhật bất đồng bộ khi quyền đổi, rồi lọc trong index; khi mở chi tiết vẫn kiểm tra lại quyền chính xác để chặn trường hợp index chưa cập nhật. Với policy đơn giản, đẩy điều kiện thẳng vào `WHERE` hoặc dùng Row-Level Security.
:::
:::en
You can't fetch everything and check each one. With a ReBAC system, I'd use a ListObjects-style API to get the IDs the user can view and query by them, fine at moderate sizes. At larger scale, denormalize: store the allowed groups and users in the search index, update it asynchronously when permissions change, and filter in the index; when opening a document, still do an exact check to catch a stale index. For simple policies, push the condition straight into `WHERE` or use Row-Level Security.
:::

</details>

<details>
<summary>Q4. Khách hàng doanh nghiệp yêu cầu SSO. Bạn thiết kế những gì? / An enterprise customer requires SSO. What do you design?</summary>

:::vi
Hỗ trợ OIDC và SAML qua thư viện hoặc dịch vụ identity uy tín. Mỗi tenant cấu hình IdP riêng; định tuyến đăng nhập theo domain email đã xác minh hoặc subdomain. Định danh user bằng cặp issuer và subject, không liên kết mù quáng theo email. Provisioning bằng JIT cho lần đầu và SCIM để IdP tạo, cập nhật, vô hiệu hóa user và nhóm; khi vô hiệu hóa thì thu hồi session và refresh token ngay. Ánh xạ nhóm IdP sang role do admin tenant cấu hình. Cho phép tenant bắt buộc SSO, tắt đăng nhập mật khẩu, kèm quy trình break-glass. Ghi audit log cho đăng nhập và thay đổi cấu hình.
:::
:::en
Support OIDC and SAML through a reputable library or identity service. Each tenant configures its own IdP; route logins by verified email domain or subdomain. Identify users by the issuer and subject pair, never blindly by email. Provision with JIT on first login and SCIM so the IdP can create, update and deactivate users and groups; on deactivation, revoke sessions and refresh tokens immediately. Map IdP groups to roles, configured by the tenant admin. Let tenants enforce SSO and disable password login, with a break-glass procedure. Audit-log logins and configuration changes.
:::

</details>

<details>
<summary>Q5. Dịch vụ phân quyền tập trung bị chậm. Bạn xử lý thế nào để không làm sập toàn hệ thống? / The central authorization service is slow. How do you keep it from taking everything down?</summary>

:::vi
Vẫn giữ fail-closed, nhưng giảm phụ thuộc: chạy nhiều instance nhiều zone; timeout chặt ở phía gọi để không treo; cache quyết định ngắn hạn ở phía service hoặc dùng PDP cục bộ (sidecar OPA với dữ liệu được đồng bộ) cho các quyết định phổ biến; gộp nhiều kiểm tra thành một lời gọi batch. Với dữ liệu ít nhạy cảm có thể chấp nhận quyết định cache cũ hơn một chút khi PDP lỗi, nhưng chỉ khi đã đánh giá rủi ro rõ ràng, còn hành động nhạy cảm như chuyển tiền thì luôn từ chối. Và theo dõi độ trễ PDP như một SLO riêng.
:::
:::en
Stay fail-closed but reduce the dependency: run multiple instances across zones; use tight caller-side timeouts so nothing hangs; cache decisions briefly in the service or use a local PDP (an OPA sidecar with synced data) for common decisions; batch several checks into one call. For low-sensitivity data you might accept a slightly stale cached decision when the PDP fails, but only after an explicit risk assessment; sensitive actions like money transfers always get denied. And track PDP latency as its own SLO.
:::

</details>

:::vi
## 9. Tóm tắt

- Code kiểm tra permission, không kiểm tra role; mọi phân quyền trong hệ multi-tenant phải có phạm vi tenant.
- RBAC cho quyền thô, ABAC cho điều kiện theo thuộc tính, ReBAC cho quan hệ và chia sẻ; thực tế kết hợp.
- Tách PEP và PDP; policy-as-code (OPA, Cedar) để review, test, audit; mặc định fail-closed.
- Lọc danh sách là bài toán khó: đẩy điều kiện vào query, Row-Level Security, ListObjects, hoặc ACL trong search index.
- Đừng nhồi quyền chi tiết vào JWT; cân bằng cache và độ tươi khi thu hồi quyền.
- SSO: OIDC/SAML bằng thư viện uy tín, định danh theo issuer + subject, SCIM để vô hiệu hóa kịp thời.
:::
:::en
## 9. Summary

- Code checks permissions, not roles; in multi-tenant systems every authorization is tenant-scoped.
- RBAC for coarse permissions, ABAC for attribute conditions, ReBAC for relationships and sharing; combine them in practice.
- Separate PEP and PDP; policy-as-code (OPA, Cedar) for review, testing and audit; fail closed by default.
- List filtering is hard: push conditions into queries, Row-Level Security, ListObjects, or ACLs in the search index.
- Don't stuff fine-grained permissions into JWTs; balance caching against freshness on revocation.
- SSO: OIDC/SAML through reputable libraries, identity by issuer + subject, SCIM for timely deactivation.
:::
