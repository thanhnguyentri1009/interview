---
title_vi: Feature flag và triển khai dần
title_en: Feature flags and gradual rollout
summary_vi: "Feature flag tách việc deploy code khỏi việc bật tính năng cho người dùng: code lên production ở trạng thái tắt, rồi được bật dần theo phần trăm, theo nhóm người dùng, và tắt ngay khi có sự cố. Bài này mổ xẻ thứ tự đánh giá quy tắc, cách hash tạo ra bucketing ổn định, cấu hình lan từ dịch vụ flag tới server và client ra sao, khoảng lệch giữa frontend và backend, quy trình rollout, failure mode và cách kiểm soát nợ kỹ thuật từ flag."
summary_en: "Feature flags decouple deploying code from turning features on for users: code ships to production switched off, then is enabled gradually by percentage or user group, and switched off instantly when something breaks. This takes apart the rule evaluation order, how hashing produces stable bucketing, how configuration propagates from the flag service to servers and clients, the frontend/backend inconsistency window, the rollout process, failure modes, and controlling the tech debt flags create."
tags: feature-flags, rollout, experimentation, deployment, fullstack, senior, interview
---

:::vi
## 1. Vấn đề: deploy và release bị buộc vào nhau

Không có feature flag, **deploy chính là release**: code lên production là mọi người dùng thấy ngay. Hệ quả:

- Tính năng lớn phải nằm trong nhánh dài hàng tuần, merge đau đớn, rủi ro dồn vào một lần deploy.
- Có lỗi thì cách duy nhất là rollback cả bản deploy, kéo theo mọi thay đổi khác.
- Không thể thử trên một nhóm nhỏ, không thể so sánh A/B, không thể bật cho một khách hàng cụ thể.
- Ngày ra mắt phụ thuộc vào ngày deploy, team marketing và kỹ thuật phải khớp từng giờ.

**Feature flag** (còn gọi feature toggle) là điều kiện trong code quyết định một nhánh logic có chạy hay không, dựa trên cấu hình có thể **thay đổi lúc chạy** mà không cần deploy. Nó cho phép **trunk-based development** (merge thường xuyên vào nhánh chính, code chưa xong nằm sau flag tắt), **triển khai dần** (1% → 10% → 50% → 100%), và **kill switch** (tắt trong vài giây khi có sự cố).

Đổi lại, flag là **độ phức tạp có chủ đích**: mỗi flag nhân đôi số đường đi của code, và thêm một hệ thống phân tán (dịch vụ flag, cache ở từng server, kết quả ở từng client) mà trạng thái có thể lệch nhau. Senior phải hiểu cơ chế bên dưới để dùng nó có kỷ luật. Bài này liên quan chặt với [CI/CD cho ứng dụng fullstack](#/fullstack/middle/ci-cd-fullstack) và [Chiến lược deploy: blue-green, canary](#/devops/middle/deploy-strategies).
:::
:::en
## 1. The problem: deploy and release are tied together

Without feature flags, **deploying is releasing**: once code reaches production, every user sees it. The consequences:

- Big features live on long branches for weeks, merges are painful, and risk piles up into one deploy.
- When something breaks, the only option is rolling back the whole deploy, along with every other change.
- You can't try it on a small group, run an A/B comparison, or enable it for one specific customer.
- Launch day depends on deploy day, and marketing and engineering must sync to the hour.

A **feature flag** (or feature toggle) is a condition in code that decides whether a branch of logic runs, based on configuration that can **change at runtime** without a deploy. It enables **trunk-based development** (merge to main often, with unfinished code behind a disabled flag), **gradual rollout** (1% → 10% → 50% → 100%), and **kill switches** (turn it off within seconds during an incident).

The price: flags are **deliberate complexity**: each one doubles the code paths, and adds a distributed system (the flag service, a cache on each server, results on each client) whose states can diverge. A senior engineer needs to understand the mechanics underneath to use them with discipline. This topic is closely tied to [CI/CD for fullstack apps](#/fullstack/middle/ci-cd-fullstack) and [Deployment strategies: blue-green, canary](#/devops/middle/deploy-strategies).
:::

:::vi
## 2. Các loại flag: vòng đời và chủ sở hữu khác nhau

Phân loại theo bài viết nổi tiếng của Pete Hodgson trên trang của Martin Fowler. Mỗi loại có tuổi thọ và cách quản lý riêng; trộn lẫn chúng là nguồn gốc của nợ kỹ thuật.
:::
:::en
## 2. Flag types: different lifecycles and owners

The taxonomy from Pete Hodgson's well-known article on Martin Fowler's site. Each type has its own lifespan and management; mixing them up is a source of tech debt.
:::

| Loại / Type | Mục đích / Purpose | Tuổi thọ / Lifespan | Ai bật tắt / Who toggles |
|---|---|---|---|
| Release | Ẩn code chưa xong, triển khai dần / Hide unfinished code, gradual rollout | Ngày đến vài tuần / Days to weeks | Kỹ sư / Engineers |
| Experiment | A/B test, đo tác động / A/B tests, measure impact | Vài tuần / Weeks | Product, data |
| Ops (kill switch) | Tắt tính năng nặng khi quá tải / Shed load during incidents | Lâu dài / Long-lived | On-call, SRE |
| Permission / entitlement | Tính năng theo gói, beta cho khách cụ thể / Plan features, beta for specific customers | Lâu dài / Long-lived | Product, sales, hệ thống billing / billing system |

:::vi
**Release flag** phải bị xoá sau khi rollout 100% ổn định. **Ops flag** và **permission flag** sống lâu, nên cần được thiết kế như một phần của hệ thống (có test, có tài liệu), và permission flag thường nên nằm trong hệ thống phân quyền hoặc billing thay vì công cụ flag chung.

Về công cụ: có nhiều dịch vụ managed (LaunchDarkly, Unleash, Flagsmith, GrowthBook...) hoặc tự xây trên database/config. **OpenFeature** là một đặc tả API trung lập với nhà cung cấp (dự án CNCF), giúp code không bị khoá vào một vendor. Cơ chế bên dưới của chúng gần giống nhau, và đó là phần còn lại của bài.
:::
:::en
**Release flags** must be deleted once a 100% rollout is stable. **Ops** and **permission flags** are long-lived, so design them as part of the system (tested, documented), and permission flags usually belong in the authorization or billing system rather than a general flag tool.

Tooling: there are many managed services (LaunchDarkly, Unleash, Flagsmith, GrowthBook...) or you can build on a database/config. **OpenFeature** is a vendor-neutral API specification (a CNCF project) that keeps code from being locked to one vendor. Their underlying mechanics are much alike, and that's the rest of this article.
:::

:::vi
## 3. Đánh giá một flag: thứ tự các quy tắc

Một flag được lưu dưới dạng **quy tắc** (rule), còn mỗi lần code hỏi "flag này có bật không" là một lần **đánh giá** (evaluation) quy tắc đó với một **ngữ cảnh** (evaluation context): tập thuộc tính của người dùng/request hiện tại như `userId`, `tenantId`, quốc gia, gói cước, phiên bản app, có phải nhân viên không.

Thứ tự đánh giá quyết định kết quả khi nhiều quy tắc cùng khớp. Thứ tự hợp lý, như sơ đồ dưới đây:
1. **Flag không tồn tại** trong cấu hình (gõ sai tên, đã bị xoá, chưa tải được) → trả **giá trị mặc định khai báo trong code**. Đây là chốt an toàn.
2. **Kill switch tắt** → `false`, bất kể mọi thứ khác. Kill switch phải thắng tất cả, vì khi có sự cố bạn cần một nút chắc chắn.
3. **Danh sách cho phép cụ thể** (user ID, tenant ID) → `true`. Dùng cho beta với khách hàng cụ thể, hoặc để QA kiểm thử.
4. **Quy tắc theo thuộc tính** (chỉ nhân viên, chỉ quốc gia X, chỉ app từ phiên bản Y trở lên).
5. **Phần trăm rollout** theo bucketing (mục 4).
6. Không quy tắc nào khớp → giá trị mặc định của flag.

Vì sao danh sách cho phép đứng **trước** phần trăm? Để khách hàng beta đã được hứa thấy tính năng luôn thấy nó, kể cả khi bạn hạ phần trăm xuống 0 vì một sự cố ở nhóm khác. Muốn tắt cả họ thì dùng kill switch.

Đánh giá phải **thuần và cục bộ**: chỉ là một hàm của (quy tắc, ngữ cảnh), chạy trong bộ nhớ, không gọi mạng. Nhờ vậy nó nhanh (gọi trong mọi request không sao), xác định (cùng đầu vào cùng kết quả), và chạy được cả khi dịch vụ flag sập.
:::
:::en
## 3. Evaluating a flag: the order of rules

A flag is stored as a **rule**, and each time code asks "is this flag on" is an **evaluation** of that rule against a **context** (evaluation context): the current user/request's attributes such as `userId`, `tenantId`, country, plan, app version, whether they're staff.

The evaluation order decides the result when several rules match. A sensible order, as in the diagram below:
1. **The flag doesn't exist** in the configuration (typo, deleted, not yet loaded) → return the **default declared in code**. This is the safety net.
2. **Kill switch off** → `false`, regardless of anything else. The kill switch must win over everything, because during an incident you need one button you can rely on.
3. **An explicit allow list** (user IDs, tenant IDs) → `true`. For betas with specific customers, or for QA.
4. **Attribute rules** (staff only, only country X, only app version Y and up).
5. **Percentage rollout** via bucketing (section 4).
6. No rule matched → the flag's default value.

Why does the allow list come **before** the percentage? So beta customers who were promised the feature always see it, even if you drop the percentage to 0 because of an incident in another group. To turn them off too, use the kill switch.

Evaluation must be **pure and local**: just a function of (rule, context), running in memory, no network calls. That makes it fast (fine to call on every request), deterministic (same inputs, same result), and able to work even while the flag service is down.
:::

```mermaid
flowchart TD
    A["evaluate(flagKey, context)"] --> B{"Rule loaded for this key?"}
    B -- "No" --> D1["Return default declared in code"]
    B -- "Yes" --> C{"Kill switch enabled?"}
    C -- "No" --> F["Return false"]
    C -- "Yes" --> E{"User or tenant in allow list?"}
    E -- "Yes" --> T["Return true"]
    E -- "No" --> G{"Attribute rule applies?"}
    G -- "Yes" --> GR["Return attribute rule result"]
    G -- "No" --> H{"Percentage rollout set and unit id present?"}
    H -- "No" --> D2["Return flag default"]
    H -- "Yes" --> I["bucket = hash(flagKey + unitId) mod 10000"]
    I --> J{"bucket below percent x 100?"}
    J -- "Yes" --> T
    J -- "No" --> F
```

:::vi
## 4. Rollout theo phần trăm: hash tạo ra bucketing ổn định thế nào

Rollout 10% không có nghĩa là "mỗi request có 10% cơ hội". Nếu tung xúc xắc mỗi request, người dùng thấy tính năng xuất hiện rồi biến mất khi refresh, và hai server khác nhau cho hai kết quả khác nhau. Cần **sticky bucketing**: cùng một người dùng luôn rơi vào cùng một nhóm, ở mọi server, mà không phải lưu "ai thuộc nhóm nào" ở đâu cả.

Cơ chế từng bước:
1. Ghép chuỗi `flagKey + ":" + unitId`, ví dụ `"new-checkout:user-123"`.
2. Đưa chuỗi qua một **hàm hash** (SHA-256, MurmurHash...). Hàm hash có hai tính chất cần thiết: **xác định** (cùng chuỗi luôn ra cùng kết quả, ở mọi máy, mọi ngôn ngữ nếu dùng cùng thuật toán) và **phân bố đều** (các chuỗi khác nhau cho kết quả trải đều, trông như ngẫu nhiên).
3. Lấy một phần của kết quả hash thành số nguyên, **chia lấy dư** cho 10.000 để được một **bucket** từ 0 đến 9.999 (độ mịn 0,01%).
4. Bật nếu `bucket < rolloutPercent × 100`. Với 10%, ngưỡng là 1.000.

Theo dõi vài người dùng (giá trị bucket chỉ để minh họa; giá trị thật do hàm hash quyết định):

| Người dùng | bucket cho `new-checkout` | 10% (< 1000) | 20% (< 2000) | bucket cho `search-v2` | 10% của `search-v2` |
|---|---|---|---|---|---|
| user-1 | 412 | ✅ | ✅ | 7310 | ❌ |
| user-2 | 1580 | ❌ | ✅ | 655 | ✅ |
| user-3 | 9021 | ❌ | ❌ | 4102 | ❌ |
| user-4 | 2777 | ❌ | ❌ | 120 | ✅ |

Ba tính chất đọc được từ bảng:
- **Xác định, không cần trạng thái**: server A và server B tính ra cùng bucket cho user-1, không cần database.
- **Tăng phần trăm không xáo trộn**: từ 10% lên 20%, ngưỡng chỉ tăng, nên user-1 vẫn ở trong; chỉ có thêm user-2. Không ai bị "rút lại" tính năng khi bạn mở rộng rollout. (Ngược lại, giảm phần trăm thì những người có bucket cao nhất bị tắt trước.)
- **`flagKey` nằm trong hash**: user-1 ở trong 10% của `new-checkout` nhưng không ở trong 10% của `search-v2`. Nếu chỉ hash `userId`, **cùng một nhóm 10% người dùng** sẽ là "chuột bạch" cho mọi tính năng: họ gánh mọi bug, và số liệu của các thí nghiệm bị trộn vào nhau.

**Chọn đúng đơn vị bucketing** (unit) quan trọng không kém:
- **Theo user**: mặc định cho sản phẩm B2C.
- **Theo tenant**: sản phẩm B2B, cả công ty phải thấy cùng giao diện; nếu không, hai đồng nghiệp hướng dẫn nhau sẽ thấy hai màn hình khác nhau.
- **Theo ID ẩn danh** (cookie hoặc thiết bị) cho người chưa đăng nhập. Khi họ đăng nhập, unit đổi từ ID ẩn danh sang `userId`, nên có thể nhảy nhóm. Cần quyết định có chấp nhận không, hoặc liên kết ID ẩn danh với tài khoản.

Với **experiment flag** còn một chi tiết: phân nhóm (assignment) không đồng nghĩa với việc người dùng thực sự thấy tính năng. Hãy ghi sự kiện **exposure** đúng lúc người dùng gặp nhánh được flag điều khiển, và phân tích trên những người đã exposure; nếu không, số liệu bị pha loãng bởi những người chưa bao giờ tới trang đó.
:::
:::en
## 4. Percentage rollout: how hashing produces stable bucketing

A 10% rollout doesn't mean "each request has a 10% chance". Roll dice per request and users see the feature appear and vanish on refresh, and two servers give two different answers. You need **sticky bucketing**: the same user always lands in the same group, on every server, without storing "who's in which group" anywhere.

The mechanism, step by step:
1. Concatenate `flagKey + ":" + unitId`, e.g. `"new-checkout:user-123"`.
2. Run the string through a **hash function** (SHA-256, MurmurHash...). A hash has the two properties we need: **deterministic** (the same string always gives the same result, on every machine and in every language using the same algorithm) and **uniformly distributed** (different strings give results spread evenly, looking random).
3. Take part of the hash as an integer and **take it modulo** 10,000 to get a **bucket** from 0 to 9,999 (0.01% granularity).
4. Enable if `bucket < rolloutPercent × 100`. For 10%, the threshold is 1,000.

Follow a few users (bucket values are illustrative; real values come from the hash function):

| User | bucket for `new-checkout` | 10% (< 1000) | 20% (< 2000) | bucket for `search-v2` | 10% of `search-v2` |
|---|---|---|---|---|---|
| user-1 | 412 | ✅ | ✅ | 7310 | ❌ |
| user-2 | 1580 | ❌ | ✅ | 655 | ✅ |
| user-3 | 9021 | ❌ | ❌ | 4102 | ❌ |
| user-4 | 2777 | ❌ | ❌ | 120 | ✅ |

Three properties visible in the table:
- **Deterministic, stateless**: server A and server B compute the same bucket for user-1, with no database.
- **Raising the percentage doesn't reshuffle**: going from 10% to 20% only raises the threshold, so user-1 stays in; only user-2 is added. Nobody has the feature "taken back" as you widen the rollout. (Conversely, lowering it turns off the highest buckets first.)
- **`flagKey` is part of the hash**: user-1 is in `new-checkout`'s 10% but not in `search-v2`'s. If you hashed only `userId`, **the same 10% of users** would be guinea pigs for every feature: they'd absorb every bug, and experiment results would contaminate each other.

**Choosing the right bucketing unit** matters just as much:
- **By user**: the default for B2C products.
- **By tenant**: B2B products, where a whole company must see the same UI; otherwise two colleagues helping each other see two different screens.
- **By anonymous ID** (cookie or device) for signed-out users. When they sign in, the unit switches from the anonymous ID to `userId`, so they may change groups. Decide whether that's acceptable, or link the anonymous ID to the account.

**Experiment flags** add one detail: assignment isn't the same as the user actually seeing the feature. Log an **exposure** event at the moment the user hits the flagged branch, and analyze only exposed users; otherwise results are diluted by people who never reached that page.
:::

```ts
// shared/flags.ts — deterministic evaluation, usable on server (and client if rules are public)
import { createHash } from 'node:crypto' // in the browser, use a small JS hash (e.g. murmurhash) instead

export type FlagRule = {
  key: string
  enabled: boolean // global kill switch
  defaultValue?: boolean
  allow?: { userIds?: string[]; tenantIds?: string[] }
  internalOnly?: boolean
  minAppVersion?: number
  rolloutPercent?: number // 0..100
  bucketBy?: 'user' | 'tenant'
}
export type EvalContext = { userId?: string; tenantId?: string; isStaff?: boolean; appVersion?: number }

function bucket(flagKey: string, unitId: string): number {
  const h = createHash('sha256').update(`${flagKey}:${unitId}`).digest()
  return h.readUInt32BE(0) % 10_000 // 0..9999 → 0.01% granularity
}

export function evaluate(rule: FlagRule | undefined, ctx: EvalContext, codeDefault = false): boolean {
  if (!rule) return codeDefault // unknown or not yet loaded → safe default from code
  if (!rule.enabled) return false // kill switch wins over everything
  if (ctx.userId && rule.allow?.userIds?.includes(ctx.userId)) return true
  if (ctx.tenantId && rule.allow?.tenantIds?.includes(ctx.tenantId)) return true
  if (rule.internalOnly) return !!ctx.isStaff
  if (rule.minAppVersion != null && (ctx.appVersion ?? 0) < rule.minAppVersion) return false
  const unit = rule.bucketBy === 'tenant' ? ctx.tenantId : ctx.userId
  if (!unit || rule.rolloutPercent == null) return rule.defaultValue ?? false
  return bucket(rule.key, unit) < rule.rolloutPercent * 100
}
```

:::vi
## 5. Cấu hình lan truyền thế nào: dịch vụ flag, server và client

Khi bạn kéo thanh rollout từ 10% lên 20% trên dashboard, thay đổi không xuất hiện ở mọi nơi cùng lúc. Theo sơ đồ dưới đây, nó đi qua các bước:

1. **Dịch vụ flag** lưu phiên bản quy tắc mới (kèm số phiên bản và audit log: ai đổi, lúc nào).
2. **SDK phía server** ở mỗi instance giữ một bản quy tắc trong bộ nhớ. Nó nhận bản mới bằng **streaming** (kết nối giữ mở, ví dụ SSE, server đẩy thay đổi gần như ngay) hoặc **polling** (hỏi lại mỗi N giây). Với polling 30 giây, các instance nhận thay đổi ở những thời điểm khác nhau trong vòng 30 giây.
3. **Client** thường nhận **kết quả** đánh giá lúc SSR hoặc lúc gọi `/api/bootstrap`, và giữ nguyên trong suốt phiên, trừ khi có SDK client tự cập nhật.
4. Mỗi request mới tới server dùng bản quy tắc mà instance đó đang có.

Hệ quả: tồn tại một **khoảng lệch** (inconsistency window) mà các thành phần đánh giá cùng một người dùng ra kết quả khác nhau. Với người dùng có bucket 1.500 (ở trong 20% nhưng không ở trong 10%):

| Thời điểm | Sự kiện | Instance A | Instance B | Tab trình duyệt của người dùng |
|---|---|---|---|---|
| t=0s | tab tải trang, nhận kết quả từ A | 10% → tắt | 10% → tắt | `newCheckout: false` |
| t=5s | admin đổi lên 20% | 10% | 10% | false |
| t=12s | A poll, nhận bản mới | 20% → **bật** | 10% → tắt | false |
| t=31s | B poll, nhận bản mới | 20% → bật | 20% → bật | false (vẫn là kết quả lúc tải trang) |
| t=40s | người dùng bấm thanh toán (UI cũ), request vào B | | flag bật → backend chạy nhánh mới | UI nhánh cũ |

Ở t=40s, UI nhánh cũ gửi request vào backend đã ở nhánh mới. Chiều ngược lại cũng xảy ra khi giảm phần trăm hoặc bật kill switch. **Không thể loại bỏ khoảng lệch này**, chỉ có thể thiết kế để nó vô hại:
- **Backend tương thích với cả hai nhánh** trong suốt thời gian rollout: API mới chấp nhận request từ UI cũ và ngược lại, hoặc dùng endpoint riêng cho nhánh mới (`/api/checkout/v2`) để request tự mang thông tin nó thuộc nhánh nào.
- **Cùng một hàm đánh giá và cùng ngữ cảnh** ở mọi nơi (một package dùng chung), để lệch chỉ do thời điểm, không do logic.
- **Ghi phiên bản cấu hình flag và kết quả đánh giá vào log/trace**, để khi điều tra biết request đó chạy nhánh nào và vì sao.
- Với kill switch cần hiệu lực nhanh, ưu tiên streaming và để backend là nơi thực thi (backend tắt là tính năng tắt, dù UI còn hiển thị nút).
:::
:::en
## 5. How configuration propagates: flag service, servers and clients

When you drag the rollout slider from 10% to 20% on the dashboard, the change doesn't appear everywhere at once. Following the diagram below, it goes through these steps:

1. The **flag service** stores the new rule version (with a version number and an audit log: who changed it, when).
2. The **server-side SDK** in each instance keeps a copy of the rules in memory. It receives the new version via **streaming** (a held-open connection, e.g. SSE, pushing changes almost instantly) or **polling** (asking again every N seconds). With 30-second polling, instances pick up the change at different moments within those 30 seconds.
3. The **client** usually receives evaluation **results** at SSR time or from `/api/bootstrap`, and keeps them for the whole session unless a client SDK updates them.
4. Each new request on a server uses whatever rule version that instance currently holds.

The consequence: there's an **inconsistency window** in which components evaluate the same user differently. For a user with bucket 1,500 (inside 20% but not 10%):

| Time | Event | Instance A | Instance B | User's browser tab |
|---|---|---|---|---|
| t=0s | tab loads, gets results from A | 10% → off | 10% → off | `newCheckout: false` |
| t=5s | admin raises to 20% | 10% | 10% | false |
| t=12s | A polls, gets the new version | 20% → **on** | 10% → off | false |
| t=31s | B polls, gets the new version | 20% → on | 20% → on | false (still the page-load result) |
| t=40s | user clicks checkout (old UI), request hits B | | flag on → backend runs new branch | old-branch UI |

At t=40s, the old-branch UI sends a request to a backend that's already on the new branch. The reverse happens when lowering the percentage or hitting the kill switch. **You can't eliminate this window**, only design it to be harmless:
- **The backend supports both branches** throughout the rollout: the new API accepts requests from the old UI and vice versa, or the new branch uses its own endpoint (`/api/checkout/v2`) so each request carries which branch it belongs to.
- **The same evaluation function and the same context** everywhere (one shared package), so divergence comes only from timing, not logic.
- **Log the flag config version and evaluation results in logs/traces**, so investigations show which branch a request ran and why.
- For kill switches that must take effect fast, prefer streaming and make the backend the enforcement point (backend off means feature off, even if the UI still shows the button).
:::

```mermaid
sequenceDiagram
    participant Admin
    participant FS as "Flag service"
    participant A as "Server instance A"
    participant B as "Server instance B"
    participant U as "Browser tab"
    U->>A: GET page (SSR)
    A-->>U: HTML + flag results, newCheckout false
    Admin->>FS: rollout 10 to 20 percent
    FS->>FS: store rules v42, audit log
    A->>FS: poll
    FS-->>A: rules v42
    Note over A,B: A on v42, B still on v41
    B->>FS: poll
    FS-->>B: rules v42
    U->>B: POST checkout from old UI
    B->>B: evaluate v42, new branch on
    Note over U,B: backend must accept requests from both UI branches
```

:::vi
## 6. Đánh giá ở đâu: server hay client

**Đánh giá ở server** (backend, BFF, SSR):
- Quy tắc và danh sách người dùng không lộ ra client.
- Có thể dùng thuộc tính nhạy cảm (gói cước, thông tin nội bộ).
- Không bị nhấp nháy giao diện vì HTML đã render đúng nhánh.

**Đánh giá ở client** (SDK trong trình duyệt/app):
- Phản ứng nhanh với thay đổi (stream cập nhật), hữu ích cho app chạy lâu.
- Nhưng nếu SDK tải cấu hình **sau** khi trang đã render, người dùng thấy giao diện cũ rồi nhảy sang mới (**flicker**), và quy tắc tải xuống client là công khai: tên tính năng chưa công bố, danh sách khách hàng beta.

**Mẫu khuyến nghị cho fullstack: đánh giá một lần ở server, truyền kết quả xuống.**
- Khi SSR hoặc khi client gọi `/api/bootstrap`, server đánh giá **các flag mà client cần** và trả về **kết quả** (`{ newCheckout: true }`), không trả quy tắc.
- Client dùng kết quả đó cho cả phiên; không tự đánh giá lại với logic khác.
- **Backend vẫn phải tự kiểm tra flag** cho mọi hành vi phía server. Flag ẩn nút trên UI không ngăn ai gọi API của tính năng chưa bật. Với permission flag, đây là vấn đề bảo mật.

**Flag và dữ liệu**: tính năng mới cần cột/bảng mới thì migration phải chạy **trước** khi bật flag, và schema phải phục vụ được cả hai nhánh (expand/contract, xem [Migration không downtime](#/backend/senior/zero-downtime-migration)). Tắt flag không quay ngược được dữ liệu đã ghi theo định dạng mới; nhánh cũ phải đọc được dữ liệu đó, hoặc chấp nhận rằng sau một điểm nhất định không thể tắt nữa.
:::
:::en
## 6. Where to evaluate: server or client

**Server-side evaluation** (backend, BFF, SSR):
- Rules and user lists aren't exposed to the client.
- Sensitive attributes (plan, internal data) can be used.
- No UI flicker, since the HTML is rendered with the right branch.

**Client-side evaluation** (an SDK in the browser/app):
- Reacts quickly to changes (streamed updates), useful for long-running apps.
- But if the SDK loads its config **after** the page renders, users see the old UI then a jump to the new one (**flicker**), and rules downloaded to the client are public: unannounced feature names, beta customer lists.

**The recommended fullstack pattern: evaluate once on the server, pass results down.**
- During SSR or when the client calls `/api/bootstrap`, the server evaluates **the flags the client needs** and returns **results** (`{ newCheckout: true }`), not rules.
- The client uses those results for the session; it doesn't re-evaluate with different logic.
- **The backend still enforces flags itself** for every server-side behaviour. Hiding a button doesn't stop anyone calling the API of an unreleased feature. For permission flags, this is a security issue.

**Flags and data**: if the feature needs new columns/tables, the migration must run **before** the flag is turned on, and the schema must serve both branches (expand/contract, see [Zero-downtime migrations](#/backend/senior/zero-downtime-migration)). Turning a flag off doesn't undo data written in the new format; the old branch must be able to read it, or you accept that past a certain point it can't be turned off.
:::

```tsx
// server (Next.js App Router layout): evaluate once, pass RESULTS (not rules) to the client
import { evaluate } from '@acme/flags'
import { getFlagRules } from '@/server/flag-store' // cached in memory, refreshed in the background
import { FlagsProvider } from './flags-provider'

const CLIENT_FLAGS = ['new-checkout', 'search-v2'] as const

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getOptionalUser()
  const { rules, version } = await getFlagRules()
  const ctx = { userId: user?.id, tenantId: user?.tenantId, isStaff: user?.isStaff }
  const flags = Object.fromEntries(CLIENT_FLAGS.map((k) => [k, evaluate(rules[k], ctx)]))
  logger.info({ flagsVersion: version, flags }, 'flags evaluated') // which branch, which config
  return (
    <html><body>
      <FlagsProvider value={flags}>{children}</FlagsProvider>
    </body></html>
  )
}
```

```ts
// server (API): the backend enforces the same flag independently
app.post('/api/checkout/v2', requireUser, async (req, res) => {
  const { rules } = await getFlagRules()
  const on = evaluate(rules['new-checkout'], { userId: req.user.id, tenantId: req.user.tenantId })
  if (!on) return res.status(404).end() // hidden in the UI is not enough
  // ...
})

// The old endpoint keeps working during rollout, so old UIs never break
app.post('/api/checkout', requireUser, legacyCheckout)
```

:::vi
## 7. Vòng đời của một release flag và quy trình rollout

Sơ đồ dưới đây là vòng đời đầy đủ của một release flag. Hai điểm hay bị bỏ qua: **đường quay lại** (từ bất kỳ mức nào về 0% qua kill switch) và **trạng thái cuối là "đã xoá khỏi code"**, không phải "100%".

**Quy trình rollout điển hình:**
1. Deploy với flag tắt. Kiểm tra không có thay đổi hành vi (so sánh metric trước và sau deploy).
2. Bật cho nhân viên nội bộ, rồi khách hàng beta trong danh sách cho phép.
3. 1% → 5% → 25% → 50% → 100%, mỗi bước chờ đủ lâu để có số liệu có ý nghĩa (ít nhất qua một chu kỳ lưu lượng cao điểm).
4. **So sánh metric giữa nhóm bật và nhóm tắt**, không phải giữa hôm nay và hôm qua: tỉ lệ lỗi, độ trễ, tỉ lệ chuyển đổi. Gắn trạng thái flag vào log, trace và sự kiện analytics để có thể tách số liệu theo nhóm. Nhóm tắt chính là nhóm đối chứng.
5. Định nghĩa trước **điều kiện dừng** (lỗi tăng quá ngưỡng, độ trễ p99 tăng) và ai có quyền tắt. Có thể tự động hoá: công cụ quan sát phát hiện vượt ngưỡng thì tự tắt flag.
6. 100% ổn định một thời gian → **xoá flag và nhánh code cũ**, deploy, rồi xoá flag khỏi dịch vụ flag (theo thứ tự này, để không có code nào hỏi một flag không tồn tại mà lại dựa vào mặc định sai).

Vì sao bắt đầu ở 1% mà không phải 10%? Vì nhiều lỗi chỉ lộ ra với lưu lượng thật (dữ liệu bẩn, tổ hợp trình duyệt lạ), và ở 1% thiệt hại của một lỗi nghiêm trọng nhỏ hơn mười lần. Nhưng 1% của một trang ít người dùng có thể quá ít để thấy gì: hãy chọn bước theo lưu lượng tuyệt đối, không theo con số đẹp.
:::
:::en
## 7. A release flag's lifecycle and the rollout process

The diagram below is the full lifecycle of a release flag. Two things are often missed: **the way back** (from any level to 0% via the kill switch) and **the final state is "removed from code"**, not "100%".

**A typical rollout:**
1. Deploy with the flag off. Verify there's no behaviour change (compare metrics before and after the deploy).
2. Enable for internal staff, then beta customers on the allow list.
3. 1% → 5% → 25% → 50% → 100%, waiting long enough at each step for meaningful data (at least one peak-traffic cycle).
4. **Compare metrics between the on and off groups**, not between today and yesterday: error rate, latency, conversion. Attach flag state to logs, traces and analytics events so data can be split by group. The off group is the control group.
5. Define **stop conditions** in advance (errors above a threshold, p99 latency up) and who may switch it off. This can be automated: observability detects a breach and turns the flag off.
6. Stable at 100% for a while → **delete the flag and the old code path**, deploy, then delete the flag from the flag service (in that order, so no code asks for a missing flag and relies on a wrong default).

Why start at 1% rather than 10%? Because many bugs only show with real traffic (dirty data, odd browser combinations), and at 1% the damage from a serious bug is ten times smaller. But 1% of a low-traffic page may be too little to see anything: choose steps by absolute traffic, not round numbers.
:::

```mermaid
stateDiagram-v2
    [*] --> Off: deployed dark
    Off --> Internal: staff only
    Internal --> Beta: allow list
    Beta --> Percent: 1, 5, 25, 50 percent
    Percent --> Full: 100 percent, metrics stable
    Internal --> Off: kill switch
    Beta --> Off: kill switch
    Percent --> Off: kill switch or auto stop
    Full --> Off: kill switch
    Full --> Removed: old path deleted, flag deleted
    Removed --> [*]
```

:::vi
## 8. Failure mode cần thiết kế

- **Dịch vụ flag sập hoặc chậm**: SDK phải đánh giá **cục bộ** từ quy tắc đã cache trong bộ nhớ, cập nhật ở nền. Không gọi mạng cho mỗi lần đánh giá. Nếu chưa từng tải được quy tắc (instance mới khởi động đúng lúc dịch vụ flag sập), dùng **giá trị mặc định an toàn** khai báo trong code: release flag mặc định tắt; kill switch mặc định là "tính năng vẫn chạy". Có thể lưu snapshot quy tắc cục bộ để khởi động được.
- **Thay đổi cấu hình sai**: bật nhầm 100% thay vì 10%, hoặc xoá nhầm flag. Cần audit log, phân quyền ai được sửa flag ở production, quy trình duyệt cho flag rủi ro cao, và khả năng hoàn tác nhanh về phiên bản trước.
- **Tổ hợp flag chưa từng được test**: 10 flag là 2¹⁰ = 1.024 tổ hợp. Không test hết được; giữ số flag đang hoạt động thấp, tránh flag phụ thuộc lẫn nhau, và test các tổ hợp thực sự tồn tại ở production.
- **Hiệu năng**: đánh giá flag trong vòng lặp nóng, hoặc SDK client tải toàn bộ cấu hình lớn. Đánh giá một lần cho mỗi request; chỉ gửi xuống client những gì cần.
- **Lộ thông tin**: quy tắc client-side tiết lộ tên tính năng chưa công bố hoặc danh sách khách hàng beta.
- **Cache CDN và flag**: nếu HTML được cache ở CDN mà nội dung khác nhau theo flag của từng người, người dùng sẽ nhận HTML của nhóm khác. Trang có nội dung theo flag cá nhân không được cache dùng chung, hoặc phải đưa nhóm flag vào cache key. Xem [Cache nhiều tầng](#/fullstack/middle/multi-layer-caching).
:::
:::en
## 8. Failure modes to design for

- **The flag service is down or slow**: the SDK must evaluate **locally** from rules cached in memory, refreshed in the background. No network call per evaluation. If rules were never loaded (a new instance starting exactly while the flag service is down), use the **safe default** declared in code: release flags default to off; kill switches default to "the feature keeps working". A local rules snapshot can let instances start.
- **Bad configuration changes**: enabling 100% instead of 10%, or deleting a flag by mistake. You need an audit log, permissions on who may edit production flags, an approval process for high-risk flags, and a fast revert to the previous version.
- **Untested flag combinations**: 10 flags are 2¹⁰ = 1,024 combinations. You can't test them all; keep active flags few, avoid flags depending on each other, and test the combinations that actually exist in production.
- **Performance**: evaluating flags in hot loops, or a client SDK downloading a huge config. Evaluate once per request; send the client only what it needs.
- **Information leaks**: client-side rules reveal unannounced feature names or beta customer lists.
- **CDN caching and flags**: if HTML is cached on a CDN while its content varies by each user's flags, users get another group's HTML. Pages with per-user flagged content mustn't be shared-cached, or the flag group must be part of the cache key. See [Multi-layer caching](#/fullstack/middle/multi-layer-caching).
:::

:::vi
## 9. Kiểm soát nợ kỹ thuật từ flag

Flag không được dọn là một trong những dạng nợ kỹ thuật phổ biến nhất: code đầy `if (flags.x)` mà không ai biết flag nào còn dùng, tắt nhầm một flag "cũ" có thể gây sự cố.

- **Mỗi flag có chủ sở hữu, loại, và ngày hết hạn dự kiến** khi tạo.
- **Tạo ticket dọn dẹp ngay khi tạo release flag**.
- **Cảnh báo flag cũ**: flag ở 100% (hoặc 0%) quá N tuần mà vẫn còn trong code. Một số công cụ báo flag không được đánh giá gần đây.
- **Đặt tên flag rõ ràng** và tìm được bằng tìm kiếm văn bản (tránh ghép chuỗi động), để xoá dễ dàng.
- **Giới hạn số flag đang hoạt động** cho mỗi team.
- **Gói logic flag ở ranh giới** (một chỗ quyết định chọn component/handler nào) thay vì rải `if` sâu trong nhiều hàm. Khi xoá flag, chỉ phải sửa một chỗ.
:::
:::en
## 9. Controlling flag tech debt

Uncleaned flags are one of the most common forms of tech debt: code full of `if (flags.x)` where nobody knows which flags are still used, and turning off an "old" one can cause an incident.

- **Every flag gets an owner, a type and an expected expiry date** at creation.
- **Create the cleanup ticket when creating a release flag**.
- **Alert on stale flags**: at 100% (or 0%) for over N weeks and still in code. Some tools report flags that haven't been evaluated recently.
- **Name flags clearly** and keep them greppable (avoid dynamically built strings), so removal is easy.
- **Cap the number of active flags** per team.
- **Put flag logic at boundaries** (one place deciding which component/handler to use) rather than scattering `if`s deep in many functions. Removing the flag then means editing one place.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Làm sao rollout 10% mà người dùng không thấy tính năng lúc có lúc không? / How do you roll out to 10% without users seeing the feature flicker on and off?</summary>

:::vi
Dùng bucketing xác định thay vì ngẫu nhiên mỗi request: băm `flagKey` cộng `userId` (hoặc `tenantId` với sản phẩm B2B) ra một số từ 0 đến 9.999, bật nếu nhỏ hơn 1.000. Hàm hash xác định nên cùng người dùng luôn ra cùng kết quả, mọi server tính giống nhau mà không cần lưu trạng thái, và khi tăng lên 20% thì ngưỡng chỉ tăng nên người cũ vẫn ở trong. Có `flagKey` trong hash để mỗi flag chọn một nhóm khác nhau. Ngoài ra, để không bị nhấp nháy khi tải trang, tôi đánh giá ở server lúc SSR hoặc trong endpoint bootstrap và truyền kết quả xuống client, thay vì để SDK client tải cấu hình sau khi trang đã hiển thị.
:::
:::en
Use deterministic bucketing instead of per-request randomness: hash `flagKey` plus `userId` (or `tenantId` for B2B) into a number from 0 to 9,999 and enable if it's below 1,000. The hash is deterministic, so the same user always gets the same result, every server agrees without storing state, and raising to 20% only raises the threshold so existing users stay in. Including `flagKey` in the hash means each flag picks a different group. And to avoid flicker on page load, I evaluate on the server during SSR or in a bootstrap endpoint and pass the results down, instead of letting a client SDK load config after the page is visible.
:::

</details>

<details>
<summary>Q2. Vì sao phải đưa flagKey vào hàm hash, chỉ hash userId có được không? / Why include flagKey in the hash? Isn't hashing userId enough?</summary>

:::vi
Nếu chỉ hash `userId`, mọi flag dùng chung một thứ tự người dùng, nên 10% đầu tiên của mọi rollout luôn là cùng một nhóm người. Họ gánh mọi tính năng chưa ổn định cùng lúc, trải nghiệm của họ tệ hơn hẳn, và các thí nghiệm A/B bị trộn: không tách được tác động của tính năng này với tính năng kia vì cùng một nhóm nhận cả hai. Đưa `flagKey` vào hash làm mỗi flag xáo người dùng theo một thứ tự riêng, các nhóm độc lập với nhau. Trường hợp duy nhất muốn hai flag dùng chung nhóm là khi chúng là hai phần của cùng một tính năng; khi đó dùng chung một "salt" có chủ đích.
:::
:::en
If you hash only `userId`, every flag shares the same ordering of users, so the first 10% of every rollout is always the same people. They absorb every unstable feature at once, their experience is much worse, and A/B experiments get mixed: you can't separate one feature's effect from another's because the same group receives both. Including `flagKey` makes each flag shuffle users in its own order, so the groups are independent. The only time you want two flags to share a group is when they're parts of one feature; then you share a "salt" deliberately.
:::

</details>

<details>
<summary>Q3. Dịch vụ feature flag bị sập. Ứng dụng của bạn hành xử thế nào? / The feature flag service goes down. How does your app behave?</summary>

:::vi
Nó vẫn chạy bình thường, vì tôi thiết kế để không phụ thuộc vào dịch vụ flag trên đường xử lý request. SDK giữ quy tắc trong bộ nhớ và đánh giá cục bộ; việc cập nhật quy tắc chạy ở nền, nếu thất bại thì tiếp tục dùng bản đã cache. Nếu instance mới khởi động mà chưa tải được quy tắc lần nào, mỗi flag có giá trị mặc định khai báo trong code: release flag mặc định tắt, kill switch mặc định là tính năng vẫn chạy. Tôi cũng cân nhắc lưu một bản snapshot quy tắc cục bộ để instance mới khởi động được, và có cảnh báo khi quy tắc không được cập nhật quá lâu.
:::
:::en
It keeps running normally, because I design it not to depend on the flag service in the request path. The SDK keeps rules in memory and evaluates locally; rule updates run in the background, and if they fail, the cached copy stays in use. If a new instance starts without ever loading rules, each flag has a default declared in code: release flags default to off, kill switches default to the feature still working. I'd also consider storing a local rules snapshot so new instances can start, and alert when rules haven't refreshed for too long.
:::

</details>

<details>
<summary>Q4. Vừa tăng rollout lên 20%, một số người dùng gặp lỗi 400 khi thanh toán dù cả hai nhánh đều đã test. Chuyện gì xảy ra? / You just raised a rollout to 20% and some users get 400 errors at checkout, though both branches were tested. What happened?</summary>

:::vi
Nhiều khả năng là khoảng lệch giữa frontend và backend. Tab của người dùng nhận kết quả flag lúc tải trang (tắt, UI cũ), nhưng backend đã nhận cấu hình mới và đánh giá ra bật, nên chạy nhánh mới và từ chối payload theo định dạng cũ. Hoặc ngược lại giữa các instance đang ở các phiên bản cấu hình khác nhau trong lúc polling. Mỗi nhánh đều đúng khi test riêng; lỗi nằm ở tổ hợp "UI nhánh A gọi backend nhánh B". Tôi xác nhận bằng log có ghi phiên bản cấu hình và kết quả flag. Sửa: backend phải chấp nhận request của cả hai nhánh trong suốt rollout, hoặc tách endpoint mới để request tự mang thông tin nhánh, và dùng cùng hàm đánh giá, cùng ngữ cảnh ở mọi nơi.
:::
:::en
Most likely the frontend/backend inconsistency window. The user's tab received flag results at page load (off, old UI), but the backend had already picked up the new config and evaluated on, so it ran the new branch and rejected the old-format payload. Or the same between instances on different config versions during polling. Each branch is correct when tested alone; the bug is the combination "UI branch A calling backend branch B". I'd confirm it from logs recording the config version and flag results. The fix: the backend must accept requests from both branches throughout the rollout, or the new branch gets its own endpoint so requests carry their branch, and the same evaluation function and context are used everywhere.
:::

</details>

<details>
<summary>Q5. Tính năng mới cần đổi schema database. Bạn kết hợp feature flag và migration thế nào? / A new feature needs a schema change. How do you combine feature flags and migrations?</summary>

:::vi
Migration luôn chạy trước khi flag được bật, và theo kiểu expand: thêm cột hoặc bảng mới mà code cũ vẫn chạy được. Trong thời gian rollout, cả hai nhánh code phải hoạt động trên cùng schema, và nếu nhánh mới ghi dữ liệu theo định dạng mới thì nhánh cũ phải đọc được, hoặc nhánh mới ghi cả hai dạng, để tắt flag không làm hỏng dữ liệu. Backend cũng phải tương thích với cả UI cũ và mới vì frontend và backend có thể đánh giá flag lệch nhau trong chốc lát. Khi flag ở 100% ổn định, tôi xoá nhánh cũ và flag, rồi mới chạy bước contract xoá cột cũ.
:::
:::en
The migration always runs before the flag is turned on, in expand style: add new columns or tables that old code tolerates. During the rollout both code paths must work on the same schema, and if the new path writes data in a new format, the old path must be able to read it, or the new path writes both formats, so turning the flag off doesn't corrupt data. The backend must also handle both old and new UIs, since frontend and backend may briefly disagree on the flag. Once the flag is stable at 100%, I delete the old path and the flag, and only then run the contract step to drop old columns.
:::

</details>

<details>
<summary>Q6. Codebase có hơn 300 flag, không ai biết flag nào còn dùng. Bạn xử lý thế nào? / The codebase has 300+ flags and nobody knows which are still used. What do you do?</summary>

:::vi
Đầu tiên lập danh mục: với mỗi flag, lấy trạng thái hiện tại ở production, lần cuối được đánh giá, lần cuối được sửa, và vị trí trong code. Flag ở 100% hoặc 0% lâu ngày và không đổi là ứng viên xoá: xoá nhánh không dùng và flag, mỗi đợt nhỏ, có review. Flag không còn được đánh giá nhưng vẫn có trong cấu hình thì xoá khỏi cấu hình. Flag sống lâu như kill switch và quyền theo gói thì gán chủ sở hữu, phân loại rõ, và chuyển permission flag sang hệ thống phân quyền hoặc billing nếu hợp lý. Sau đó đặt quy trình để không lặp lại: bắt buộc chủ sở hữu, loại và ngày hết hạn khi tạo flag, ticket dọn dẹp tự động, cảnh báo flag cũ, và giới hạn số flag đang hoạt động.
:::
:::en
First, build an inventory: for each flag, get its current production state, when it was last evaluated, last modified, and where it lives in code. Flags at 100% or 0% for a long time and unchanged are removal candidates: delete the dead branch and the flag, in small reviewed batches. Flags no longer evaluated but still configured get removed from the config. Long-lived flags like kill switches and plan entitlements get an owner and a clear type, and permission flags move to the authorization or billing system where sensible. Then add process so it doesn't recur: mandatory owner, type and expiry at creation, automatic cleanup tickets, stale-flag alerts, and a cap on active flags.
:::

</details>

:::vi
## 11. Tóm tắt

- Feature flag tách deploy khỏi release, cho phép trunk-based development, triển khai dần và kill switch; đổi lại là thêm đường đi của code và một hệ thống phân tán có thể lệch nhau.
- Bốn loại flag (release, experiment, ops, permission) có tuổi thọ và chủ sở hữu khác nhau; release flag phải được xoá.
- Đánh giá là hàm thuần, cục bộ, theo thứ tự: không có quy tắc → mặc định trong code, kill switch, allow list, thuộc tính, phần trăm.
- Bucketing ổn định: hash `flagKey + unitId` mod 10.000; xác định, tăng phần trăm không xáo trộn, mỗi flag một nhóm; chọn đúng đơn vị (user, tenant, ID ẩn danh).
- Cấu hình lan truyền không đồng thời: luôn có khoảng lệch giữa instance và giữa FE/BE, nên backend phải chấp nhận cả hai nhánh và tự thực thi flag.
- Đánh giá một lần ở server, truyền kết quả xuống client; mặc định an toàn khi dịch vụ flag sập; audit log và phân quyền cho thay đổi.
- Rollout theo bước với điều kiện dừng định trước, so sánh nhóm bật và tắt; kết thúc bằng việc xoá flag khỏi code.
:::
:::en
## 11. Summary

- Feature flags decouple deploy from release, enabling trunk-based development, gradual rollout and kill switches; the price is more code paths and a distributed system whose parts can diverge.
- Four flag types (release, experiment, ops, permission) have different lifespans and owners; release flags must be deleted.
- Evaluation is a pure, local function, in order: no rule → code default, kill switch, allow list, attributes, percentage.
- Stable bucketing: hash `flagKey + unitId` mod 10,000; deterministic, raising the percentage doesn't reshuffle, each flag picks its own group; choose the right unit (user, tenant, anonymous ID).
- Configuration doesn't propagate simultaneously: there's always a window of disagreement between instances and between FE/BE, so the backend must accept both branches and enforce flags itself.
- Evaluate once on the server and pass results to the client; safe defaults when the flag service is down; audit logs and permissions for changes.
- Roll out in steps with predefined stop conditions, comparing on and off groups; finish by deleting the flag from code.
:::
