---
title_vi: Tư duy platform và API governance
title_en: Platform thinking and API governance
summary_vi: Khi tổ chức có hàng chục team và hàng trăm API, vấn đề không còn là viết một service tốt mà là làm sao để mọi team cùng đi nhanh mà không tạo ra hỗn loạn. Bài này bàn về platform như một sản phẩm, golden path, API governance nhẹ nhưng hiệu quả, và cách đo xem platform có thực sự giúp ích.
summary_en: When an organization has dozens of teams and hundreds of APIs, the problem is no longer writing one good service but letting every team move fast without creating chaos. This covers the platform as a product, golden paths, lightweight but effective API governance, and how to measure whether a platform actually helps.
tags: platform, api-governance, architecture, developer-experience, leadership, lead
---

:::vi
## 1. Vấn đề: tăng trưởng tạo ra hỗn loạn

Một công ty có 3 team backend thì mọi người ngồi chung một phòng, thống nhất bằng lời nói. Khi lên 30 team, những triệu chứng sau xuất hiện:

- **Mỗi team tự giải lại cùng một bài toán:** cách xác thực service-to-service, cách log, cách deploy, cách cấu hình retry. Ba mươi cách làm, ba mươi bộ bug khác nhau.
- **API không nhất quán:** team A dùng `camelCase`, team B dùng `snake_case`; một API phân trang bằng `page`, cái khác bằng `cursor`, cái thứ ba bằng `offset`; ba định dạng lỗi khác nhau. Team frontend và đối tác phải viết code đặc thù cho từng API.
- **Tải nhận thức (cognitive load) quá lớn:** một developer muốn ra một service mới phải hiểu Kubernetes, Terraform, cấu hình CI, secret management, dashboard giám sát, trước khi viết dòng logic nghiệp vụ đầu tiên.
- **Không ai biết cái gì đang tồn tại:** service nào sở hữu dữ liệu khách hàng? API nào đã deprecated? Ai trực khi service X lỗi lúc 2 giờ sáng?

Phản ứng tự nhiên là **tập trung hóa**: lập một "hội đồng kiến trúc" duyệt mọi thiết kế, hoặc một team hạ tầng làm mọi thứ theo ticket. Cả hai đều biến thành **nút thắt cổ chai**: team sản phẩm chờ hàng tuần để được duyệt hay được cấp database.

**Tư duy platform** là cách thứ ba: thay vì kiểm soát bằng phê duyệt, hãy làm cho **cách đúng trở thành cách dễ nhất**.
:::
:::en
## 1. The problem: growth creates chaos

A company with 3 backend teams sits in one room and agrees by talking. At 30 teams, these symptoms appear:

- **Every team re-solves the same problems:** service-to-service auth, logging, deployment, retry configuration. Thirty approaches, thirty different sets of bugs.
- **Inconsistent APIs:** team A uses `camelCase`, team B `snake_case`; one API paginates with `page`, another with `cursor`, a third with `offset`; three error formats. Frontend teams and partners write special-case code for each API.
- **Excessive cognitive load:** a developer launching a new service must understand Kubernetes, Terraform, CI config, secret management and monitoring dashboards before writing the first line of business logic.
- **Nobody knows what exists:** which service owns customer data? Which APIs are deprecated? Who's on call when service X fails at 2 a.m.?

The natural reaction is **centralization**: an "architecture review board" approving every design, or an infrastructure team doing everything via tickets. Both become **bottlenecks**: product teams wait weeks for approval or for a database.

**Platform thinking** is a third way: instead of controlling through approval, make **the right way the easiest way**.
:::

:::vi
## 2. Platform là một sản phẩm, developer là khách hàng

**Internal developer platform** là tập hợp công cụ, dịch vụ và tài liệu tự phục vụ (self-service) mà team sản phẩm dùng để xây, chạy và vận hành phần mềm. Sách *Team Topologies* (Matthew Skelton và Manuel Pais) mô tả mô hình này: **stream-aligned team** (team sản phẩm, đi theo một dòng giá trị nghiệp vụ) được hỗ trợ bởi **platform team**, với mục tiêu chính là **giảm tải nhận thức** cho team sản phẩm.

Điểm mấu chốt: platform phải được làm **như một sản phẩm**, không phải như một dự án hạ tầng.

- **Có khách hàng thật:** các team sản phẩm. Phỏng vấn họ, quan sát họ mất thời gian ở đâu, ưu tiên theo nỗi đau thật, không theo công nghệ mà platform team thấy thú vị.
- **Tự nguyện sử dụng là thước đo:** nếu phải ép mọi team dùng thì platform chưa đủ tốt. Platform tốt thắng vì nó **nhanh hơn** việc tự làm.
- **Có tài liệu, có onboarding, có hỗ trợ, có roadmap và có thông báo khi thay đổi,** như một sản phẩm cho khách hàng bên ngoài.
- **Thinnest viable platform:** bắt đầu từ thứ nhỏ nhất có ích, có thể chỉ là một trang wiki với template và quy ước. Không bắt đầu bằng việc xây một cổng nội bộ hoành tráng trong 12 tháng.

**Golden path** (hoặc "paved road"): một con đường được hỗ trợ đầy đủ để làm một việc phổ biến. Ví dụ "tạo một service HTTP mới": chạy một lệnh hoặc bấm một nút trong developer portal → nhận repo có sẵn cấu trúc chuẩn, CI/CD, Dockerfile, health check, log có cấu trúc, metric và trace đã kết nối, dashboard và alert mặc định, đăng ký vào service catalog có owner. Từ con số 0 đến deploy lên staging trong vài chục phút thay vì vài tuần.

Golden path là **khuyến nghị, không phải bắt buộc**. Team có lý do chính đáng có thể đi đường khác, nhưng phải tự chịu chi phí vận hành và vẫn phải đáp ứng một số **tiêu chuẩn tối thiểu không thương lượng** (bảo mật, khả năng quan sát, có owner). Phân biệt rõ hai thứ này là chìa khóa: quá ít bắt buộc thì hỗn loạn, quá nhiều thì team mất quyền tự chủ và chậm lại.
:::
:::en
## 2. The platform is a product, developers are the customers

An **internal developer platform** is the set of self-service tools, services and documentation that product teams use to build, run and operate software. The book *Team Topologies* (Matthew Skelton and Manuel Pais) describes this model: **stream-aligned teams** (product teams following one business value stream) supported by a **platform team**, whose main goal is **reducing the product teams' cognitive load**.

The crux: the platform must be run **as a product**, not as an infrastructure project.

- **It has real customers:** the product teams. Interview them, observe where they lose time, prioritize by real pain, not by technology the platform team finds exciting.
- **Voluntary adoption is the measure:** if every team must be forced to use it, the platform isn't good enough yet. A good platform wins because it's **faster** than doing it yourself.
- **Docs, onboarding, support, a roadmap and change announcements,** just like a product for external customers.
- **Thinnest viable platform:** start with the smallest useful thing, perhaps just a wiki page with templates and conventions. Don't start by building a grand internal portal over 12 months.

**Golden path** (or "paved road"): a fully supported way to do a common task. For example "create a new HTTP service": run one command or click one button in the developer portal → get a repo with the standard structure, CI/CD, Dockerfile, health checks, structured logging, metrics and tracing wired up, default dashboards and alerts, and a service catalog entry with an owner. From zero to deployed on staging in tens of minutes instead of weeks.

A golden path is **recommended, not mandatory**. Teams with good reasons may go another way, but they carry the operational cost themselves and must still meet a few **non-negotiable minimum standards** (security, observability, ownership). Separating these two clearly is key: too few mandates and you get chaos; too many and teams lose autonomy and slow down.
:::

:::vi
### Golden path hoạt động thế nào bên dưới, và bài toán "ngày thứ hai"

Tạo service mới chỉ là **ngày thứ nhất**. Câu hỏi quyết định chất lượng một platform là **ngày thứ hai**: khi chuẩn thay đổi (vá một lỗ hổng nghiêm trọng trong thư viện log, nâng runtime, đổi cách thu thập trace), làm sao 200 service đã tạo từ golden path nhận được thay đổi đó?

Khi developer bấm "tạo service", platform thường làm tuần tự:
1. Lấy một **template có phiên bản** (ví dụ `http-service@v7`), điền tham số (tên, team sở hữu, ngôn ngữ).
2. Tạo repo, đẩy code khung, bật branch protection và pipeline CI dùng chung.
3. Cấp tài nguyên qua IaC: namespace, secret, database nếu cần, quyền truy cập tối thiểu.
4. Đăng ký vào service catalog với owner, kênh on-call, link dashboard.
5. Chạy deploy đầu tiên lên staging để chứng minh đường đi thông suốt.

Có ba cơ chế chính để đưa thay đổi về sau tới các service đã tạo, mỗi cái một đánh đổi:

| Cơ chế | Cách hoạt động | Ưu điểm | Nhược điểm |
|---|---|---|---|
| Sao chép template (copy một lần) | code khung được chép vào repo, từ đó tự tiến hóa | team toàn quyền | lệch chuẩn nhanh; vá lỗi phải làm tay ở từng repo |
| Phụ thuộc có phiên bản + bot cập nhật | logic chung nằm trong thư viện, base image, pipeline template; bot tự mở pull request nâng phiên bản | thay đổi lan tỏa qua PR có test, team vẫn kiểm soát lúc merge | cần test tốt ở mỗi repo; PR bị bỏ quên |
| Platform quản lý runtime | phần chung chạy ngoài code của team (sidecar, agent, base image do platform build lại, mesh) | thay đổi một chỗ, áp cho tất cả | platform gánh rủi ro: một lỗi ảnh hưởng mọi service |

Thực tế thường kết hợp: bảo mật và observability cơ bản do platform quản lý ở runtime, phần còn lại qua phụ thuộc có phiên bản và bot. Một chỉ số đáng theo dõi là **độ trễ của chuẩn**: bao nhiêu phần trăm service đang chạy phiên bản template hoặc thư viện chung trong vòng N tháng gần nhất. Khi có sự cố bảo mật, con số này quyết định bạn vá xong trong một ngày hay một quý.
:::
:::en
### How a golden path works underneath, and the "day two" problem

Creating a new service is only **day one**. The question that decides a platform's quality is **day two**: when the standard changes (patching a critical flaw in the logging library, upgrading the runtime, changing how traces are collected), how do the 200 services created from the golden path get that change?

When a developer clicks "create service", the platform typically runs, in order:
1. Take a **versioned template** (e.g. `http-service@v7`) and fill in parameters (name, owning team, language).
2. Create the repo, push the skeleton, enable branch protection and the shared CI pipeline.
3. Provision resources through IaC: namespace, secrets, a database if needed, least-privilege access.
4. Register in the service catalog with owner, on-call channel and dashboard links.
5. Run the first deploy to staging to prove the path works end to end.

There are three main mechanisms for getting later changes into existing services, each with a trade-off:

| Mechanism | How it works | Upside | Downside |
|---|---|---|---|
| Copy the template (one-time) | the skeleton is copied into the repo and evolves on its own from there | full team control | drifts from the standard fast; fixes must be done by hand in every repo |
| Versioned dependencies + update bots | shared logic lives in libraries, base images, pipeline templates; bots open pull requests to bump versions | changes spread via tested PRs, teams still control the merge | needs good tests in each repo; PRs get ignored |
| Platform-managed runtime | the shared part runs outside the team's code (sidecars, agents, platform-rebuilt base images, a mesh) | change once, applies everywhere | the platform carries the risk: one bug hits every service |

In practice they're combined: baseline security and observability managed by the platform at runtime, the rest via versioned dependencies and bots. A metric worth tracking is **standards lag**: what share of services run a template or shared-library version from the last N months. During a security incident, that number decides whether you're patched in a day or a quarter.
:::

:::vi
## 3. API governance: nhất quán mà không thành nút thắt

**API governance** là tập quy tắc và quy trình giúp các API trong tổ chức nhất quán, an toàn và tiến hóa được. Governance kiểu cũ là "gửi thiết kế cho hội đồng, chờ duyệt". Governance hiện đại dựa trên ba trụ cột:

**1. Hướng dẫn thiết kế API (API style guide) ngắn và cụ thể.** Không phải tài liệu 80 trang không ai đọc, mà là các quyết định đã chốt cho những câu hỏi lặp đi lặp lại:
- Quy ước đặt tên (tài nguyên số nhiều, `camelCase` cho trường JSON).
- Phân trang: một kiểu duy nhất (ví dụ cursor-based, xem [Phân trang, lọc, sắp xếp](#/backend/junior/pagination-filtering)).
- Định dạng lỗi chuẩn (ví dụ theo RFC 9457 Problem Details), mã lỗi có thể đọc bằng máy.
- Định dạng thời gian (ISO 8601, UTC), tiền tệ (số nguyên đơn vị nhỏ nhất + mã tiền tệ), ID (chuỗi, không lộ ID tăng dần).
- Chính sách versioning và deprecation (xem [Versioning API và tương thích ngược](#/backend/middle/api-versioning)).
- Xác thực, idempotency cho thao tác ghi quan trọng, rate limit headers.

Mỗi quy tắc nên kèm **lý do**: developer tuân thủ tốt hơn nhiều khi hiểu vì sao.

**2. Tự động hóa thay cho con người.** Mọi quy tắc kiểm tra được bằng máy thì nên để máy kiểm tra:
- **API-first:** spec (OpenAPI, `.proto`, GraphQL schema) được viết và review trước hoặc cùng lúc với code, và nằm trong repo.
- **Linter cho spec** trong CI (ví dụ Spectral cho OpenAPI với bộ quy tắc của tổ chức) phát hiện vi phạm style guide ngay trên pull request.
- **Phát hiện breaking change tự động** bằng cách so sánh spec với phiên bản trên nhánh chính; breaking change bị chặn trừ khi được chấp thuận rõ ràng.
- **Sinh code, SDK, tài liệu từ spec**, nên spec luôn đúng vì nó là nguồn gốc.

**3. Con người chỉ cho những quyết định thực sự khó.** Review thiết kế bởi con người dành cho: API công khai cho đối tác, API ảnh hưởng nhiều team, mô hình dữ liệu lõi (khách hàng, thanh toán). Thay "hội đồng duyệt" bằng **nhóm tư vấn** (API guild hoặc nhóm champion từ các team) có cam kết thời gian phản hồi, ví dụ trong vòng hai ngày làm việc. Một quy trình nhẹ hay dùng là **ADR/RFC**: viết đề xuất ngắn, mời góp ý có thời hạn, ghi lại quyết định và lý do.
:::
:::en
## 3. API governance: consistency without bottlenecks

**API governance** is the set of rules and processes that keep an organization's APIs consistent, secure and evolvable. Old-style governance is "submit the design to a board and wait". Modern governance rests on three pillars:

**1. A short, concrete API style guide.** Not an 80-page document nobody reads, but settled decisions for recurring questions:
- Naming conventions (plural resources, `camelCase` JSON fields).
- Pagination: a single style (e.g. cursor-based, see [Pagination, filtering and sorting](#/backend/junior/pagination-filtering)).
- A standard error format (e.g. RFC 9457 Problem Details) with machine-readable error codes.
- Time format (ISO 8601, UTC), money (integer minor units + currency code), IDs (strings, never exposing sequential IDs).
- Versioning and deprecation policy (see [API versioning and backward compatibility](#/backend/middle/api-versioning)).
- Authentication, idempotency for important writes, rate limit headers.

Each rule should come with its **reason**: developers comply much better when they understand why.

**2. Automation instead of people.** Every rule a machine can check, a machine should check:
- **API-first:** the spec (OpenAPI, `.proto`, GraphQL schema) is written and reviewed before or alongside the code, and lives in the repo.
- **A spec linter** in CI (e.g. Spectral for OpenAPI with the organization's ruleset) flags style-guide violations right on the pull request.
- **Automatic breaking-change detection** by diffing the spec against the main branch; breaking changes are blocked unless explicitly approved.
- **Generate code, SDKs and docs from the spec**, so the spec stays correct because it's the origin.

**3. People only for genuinely hard decisions.** Human design review is for: public partner APIs, APIs affecting many teams, core data models (customers, payments). Replace the "approval board" with an **advisory group** (an API guild or champions from each team) with a response-time commitment, e.g. within two working days. A common lightweight process is **ADRs/RFCs**: write a short proposal, invite time-boxed feedback, record the decision and its rationale.
:::

```yaml
# .spectral.yaml: organization ruleset, run in CI on every pull request
extends: ["spectral:oas"]
rules:
  paths-kebab-case:
    description: Paths use kebab-case, e.g. /payment-methods
    severity: error
    given: $.paths[*]~
    then:
      function: pattern
      functionOptions:
        match: "^(/[a-z0-9-{}]+)+$"
  operation-must-have-owner:
    description: Every operation declares an owning team (x-owner) for routing incidents
    severity: error
    given: $.paths[*][get,post,put,patch,delete]
    then:
      field: x-owner
      function: truthy
  error-responses-use-problem-json:
    description: 4xx/5xx responses use application/problem+json (RFC 9457)
    severity: warn
    given: $.paths[*][*].responses[?(@property >= 400)].content
    then:
      field: application/problem+json
      function: truthy
```

:::vi
### Cơ chế bên trong: một pull request đi qua pipeline governance

"Tự động hóa thay cho con người" cụ thể trông như sau. Team Thanh toán mở pull request đổi `GET /payments` trong spec OpenAPI: đổi tên trường `amount` thành `total` và thêm endpoint `POST /payment-methods`. Pipeline chạy các bước:
1. **Lint spec** bằng bộ quy tắc của tổ chức (như file Spectral ở trên): kiểm tra tên đường dẫn, `x-owner`, định dạng lỗi.
2. **Diff với spec trên nhánh chính** bằng công cụ phát hiện breaking change. Đổi tên trường trong response bị phân loại là breaking.
3. **Tra service catalog** xem ai đang tiêu thụ API này (từ khai báo phụ thuộc, contract test, hoặc dữ liệu trace), để biết phạm vi ảnh hưởng.
4. **Chạy contract test** của các consumer đã đăng ký (nếu tổ chức dùng consumer-driven contract).
5. **Quyết định:** không có breaking change thì merge bình thường sau code review của chính team. Có breaking change thì chặn, trừ khi PR mang nhãn ngoại lệ được nhóm tư vấn API chấp thuận, kèm kế hoạch version hoặc expand/contract.
6. **Sau merge:** sinh lại SDK và tài liệu từ spec, cập nhật catalog.

Trạng thái kiểm tra của PR ví dụ:

| Kiểm tra | Kết quả | Lý do |
|---|---|---|
| Lint: `paths-kebab-case` | ✅ | `/payment-methods` đúng quy ước |
| Lint: `operation-must-have-owner` | ❌ | endpoint mới thiếu `x-owner` |
| Breaking change | ❌ | `amount` bị xóa khỏi response `GET /payments` |
| Consumer bị ảnh hưởng | 3 service, 1 app mobile | tra từ catalog |
| Contract test | ❌ 2 consumer | đọc trường `amount` |

Developer nhận phản hồi **trong vài phút, ngay trên PR**, với lý do cụ thể, thay vì chờ một cuộc họp hội đồng tuần sau. Họ sửa bằng cách thêm `x-owner`, giữ `amount` và thêm `total` song song (expand/contract). PR qua mọi kiểm tra và merge mà không cần ai ngoài team duyệt. Con người chỉ xuất hiện khi máy không thể quyết định thay.
:::
:::en
### Underneath: a pull request through the governance pipeline

Here's what "automation instead of people" concretely looks like. The Payments team opens a pull request changing `GET /payments` in the OpenAPI spec: renaming the `amount` field to `total` and adding a `POST /payment-methods` endpoint. The pipeline runs:
1. **Lint the spec** with the organization's ruleset (like the Spectral file above): path naming, `x-owner`, error format.
2. **Diff against the main-branch spec** with a breaking-change detector. Renaming a response field is classified as breaking.
3. **Query the service catalog** for who consumes this API (from declared dependencies, contract tests, or trace data), to know the blast radius.
4. **Run the contract tests** of registered consumers (if the organization uses consumer-driven contracts).
5. **Decide:** no breaking change means a normal merge after the team's own code review. A breaking change blocks, unless the PR carries an exception label approved by the API advisory group, with a versioning or expand/contract plan.
6. **After merge:** regenerate SDKs and docs from the spec, update the catalog.

The example PR's check status:

| Check | Result | Reason |
|---|---|---|
| Lint: `paths-kebab-case` | ✅ | `/payment-methods` follows the convention |
| Lint: `operation-must-have-owner` | ❌ | the new endpoint lacks `x-owner` |
| Breaking change | ❌ | `amount` removed from the `GET /payments` response |
| Affected consumers | 3 services, 1 mobile app | looked up in the catalog |
| Contract tests | ❌ 2 consumers | they read `amount` |

The developer gets feedback **within minutes, right on the PR**, with concrete reasons, instead of waiting for next week's board meeting. They fix it by adding `x-owner` and keeping `amount` alongside the new `total` (expand/contract). The PR passes every check and merges without anyone outside the team approving it. People only step in when a machine can't decide.
:::

```mermaid
flowchart TD
    PR["Pull request changes API spec"] --> L["Lint with org ruleset"]
    L --> D["Diff against main branch spec"]
    D --> BC{"Breaking change?"}
    BC -- "No" --> CR["Team code review, merge"]
    BC -- "Yes" --> CAT["Catalog lookup: who consumes it"]
    CAT --> CT["Run consumer contract tests"]
    CT --> EX{"Approved exception with migration plan?"}
    EX -- "No" --> BLK["Blocked: use expand and contract or a new version"]
    EX -- "Yes, advisory group" --> CR
    CR --> GEN["Regenerate SDKs and docs, update catalog"]
```

:::vi
## 4. Service catalog, ownership và các tiêu chuẩn tối thiểu

Khi có hàng trăm service, **service catalog** (ví dụ Backstage, một dự án mã nguồn mở do Spotify khởi xướng, hoặc công cụ tương tự) trả lời những câu hỏi cơ bản: service này làm gì, **team nào sở hữu**, ai trực, API nằm đâu, phụ thuộc vào gì, tài liệu và dashboard ở đâu, đang ở giai đoạn nào (thử nghiệm, production, deprecated).

**Ownership rõ ràng** là tiêu chuẩn không thương lượng quan trọng nhất. Mọi service, mọi API, mọi topic Kafka, mọi bảng dữ liệu dùng chung phải có **đúng một team** sở hữu. Thứ "ai cũng sở hữu" trong thực tế là không ai sở hữu.

Nhiều tổ chức dùng **scorecard** (hoặc "production readiness checklist") để khuyến khích chất lượng mà không cần duyệt thủ công: service được chấm theo tiêu chí như có owner và on-call, có health check, có SLO và alert, không có dependency có lỗ hổng nghiêm trọng, đã lên phiên bản runtime được hỗ trợ, có runbook. Scorecard công khai tạo động lực tự nhiên và cho lãnh đạo thấy bức tranh rủi ro toàn tổ chức.

Một trường hợp đặc biệt cần governance chặt hơn: **dữ liệu dùng chung và sự kiện (event)**. Schema của sự kiện trên Kafka cũng là API, cũng cần registry, kiểm tra tương thích và owner. Event bị đổi schema âm thầm có thể làm hỏng hàng chục consumer mà producer không hề biết.
:::
:::en
## 4. Service catalogs, ownership and minimum standards

With hundreds of services, a **service catalog** (e.g. Backstage, an open-source project started by Spotify, or similar tools) answers basic questions: what does this service do, **which team owns it**, who's on call, where's its API, what does it depend on, where are its docs and dashboards, what lifecycle stage is it in (experimental, production, deprecated).

**Clear ownership** is the single most important non-negotiable standard. Every service, API, Kafka topic and shared data table must have **exactly one** owning team. Something "everyone owns" is, in practice, owned by no one.

Many organizations use **scorecards** (or a "production readiness checklist") to encourage quality without manual approval: services are scored on criteria like having an owner and on-call, health checks, SLOs and alerts, no dependencies with critical vulnerabilities, a supported runtime version, a runbook. Public scorecards create natural motivation and show leadership the organization-wide risk picture.

A special case needing stricter governance: **shared data and events**. A Kafka event schema is also an API and also needs a registry, compatibility checks and an owner. An event whose schema changes silently can break dozens of consumers the producer never knew about.
:::

:::vi
Một API (hoặc một event schema) cũng có **vòng đời**, và governance tốt gắn quy tắc khác nhau cho từng giai đoạn thay vì một bộ quy tắc cho mọi thứ. Sơ đồ dưới đây là vòng đời phổ biến; catalog ghi lại giai đoạn hiện tại, và pipeline dùng nó để quyết định mức kiểm tra: API `experimental` được phép thay đổi phá vỡ (consumer biết trước), API `stable` thì không, API `deprecated` chỉ nhận vá lỗi và phải có header `Sunset`.
:::
:::en
An API (or an event schema) also has a **lifecycle**, and good governance attaches different rules to each stage instead of one rulebook for everything. The diagram below shows a common lifecycle; the catalog records the current stage, and the pipeline uses it to decide how strict to be: an `experimental` API may change in breaking ways (consumers know that up front), a `stable` one may not, and a `deprecated` one gets only fixes and must send a `Sunset` header.
:::

```mermaid
stateDiagram-v2
    [*] --> Draft: RFC or spec PR
    Draft --> Experimental: published to early consumers
    Experimental --> Stable: design review for public or shared APIs
    Experimental --> Draft: breaking changes allowed here
    Stable --> Deprecated: successor available, sunset date announced
    Deprecated --> Retired: usage near zero or sunset date reached
    Retired --> [*]
```

:::vi
## 5. Khung ra quyết định: platform hóa cái gì, khi nào?

Không phải mọi thứ đều nên đưa vào platform. Một khung đơn giản:

1. **Có ít nhất ba team đang giải cùng một bài toán không?** Một team thì để họ tự làm. Hai team thì quan sát. Ba team trở lên làm cùng một việc theo ba cách khác nhau là tín hiệu nên chuẩn hóa. (Platform hóa quá sớm thường tạo ra trừu tượng sai, vì chưa đủ ví dụ để thấy phần chung thật sự.)
2. **Đó có phải là việc khác biệt hóa sản phẩm không?** Logic định giá, gợi ý sản phẩm là khác biệt của doanh nghiệp, để team sản phẩm làm. Deploy, log, xác thực, gửi email là việc "nặng nhọc nhưng không khác biệt" (undifferentiated heavy lifting), là ứng viên tốt cho platform.
3. **Mua, dùng mã nguồn mở hay tự xây?** Với hầu hết nhu cầu (CI/CD, observability, feature flag, service catalog), đã có sản phẩm tốt. Tự xây chỉ khi nhu cầu thực sự đặc thù hoặc chi phí mua ở quy mô của bạn vượt xa chi phí tự xây và vận hành, nhớ tính cả chi phí con người duy trì lâu dài.
4. **Chi phí và lợi ích ước lượng được không?** Ví dụ, giả sử mỗi service mới mất trung bình 2 tuần kỹ sư để dựng hạ tầng, và tổ chức tạo 30 service mới mỗi năm: đó là 60 tuần kỹ sư mỗi năm. Một golden path giảm xuống 2 ngày tiết kiệm khoảng 30 × (10 − 2) = 240 ngày, tức khoảng 48 tuần kỹ sư (tính 5 ngày làm việc mỗi tuần). Nếu xây và duy trì golden path tốn ít hơn thế, cộng lợi ích về nhất quán và bảo mật, thì đáng làm. Những con số này là giả định minh họa; hãy đo số liệu thật của tổ chức bạn.

**Đo xem platform có hiệu quả:** tỉ lệ team tự nguyện áp dụng; thời gian từ ý tưởng đến service đầu tiên chạy trên production; các chỉ số DORA (tần suất deploy, lead time cho thay đổi, tỉ lệ thay đổi gây lỗi, thời gian khôi phục); khảo sát trải nghiệm developer định kỳ; số ticket gửi tới platform team (giảm dần nghĩa là self-service đang hoạt động).
:::
:::en
## 5. A decision framework: what to platformize, and when?

Not everything belongs in the platform. A simple framework:

1. **Are at least three teams solving the same problem?** One team: let them do it. Two: observe. Three or more doing the same thing three different ways signals it's time to standardize. (Platformizing too early often produces the wrong abstraction, because there aren't enough examples yet to see what's truly common.)
2. **Does it differentiate the product?** Pricing logic and recommendations are the business's differentiators; leave them to product teams. Deployment, logging, authentication and sending email are "undifferentiated heavy lifting", good platform candidates.
3. **Buy, open source, or build?** For most needs (CI/CD, observability, feature flags, service catalogs) good products exist. Build only when the need is truly specific or the cost of buying at your scale far exceeds building and operating it yourself, remembering to count the long-term people cost of maintenance.
4. **Can you estimate cost and benefit?** For example, assume each new service takes 2 engineer-weeks on average to set up infrastructure, and the organization creates 30 new services a year: that's 60 engineer-weeks a year. A golden path that cuts it to 2 days saves about 30 × (10 − 2) = 240 days, about 48 engineer-weeks (at 5 working days per week). If building and maintaining the golden path costs less than that, plus the consistency and security benefits, it's worth it. These are illustrative assumptions; measure your own organization's numbers.

**Measuring platform effectiveness:** the rate of voluntary adoption; time from idea to a first service running in production; the DORA metrics (deployment frequency, lead time for changes, change failure rate, time to restore service); periodic developer experience surveys; tickets sent to the platform team (a decline means self-service is working).
:::

:::vi
## 6. Tình huống thực tế: chuẩn hóa API ở tổ chức đã có 150 API không nhất quán

Bạn được giao làm lead kiến trúc cho một công ty có khoảng 25 team và 150 API nội bộ lẫn công khai, mỗi cái một kiểu. Cách tiếp cận hợp lý:

1. **Khảo sát hiện trạng (2–4 tuần):** thu thập spec hiện có (hoặc sinh từ traffic), lập danh mục và owner. Tìm những mâu thuẫn gây đau nhất thực tế, thường là định dạng lỗi, phân trang và xác thực, bằng cách hỏi team frontend, mobile và đối tác.
2. **Viết style guide phiên bản đầu, ngắn:** khoảng mười quyết định quan trọng nhất, soạn cùng đại diện các team (để họ cảm thấy đây là của họ, không phải bị áp đặt), qua một vòng RFC có thời hạn.
3. **Áp dụng cho cái mới trước:** linter chạy trong CI ở chế độ cảnh báo, rồi chuyển sang chặn cho **API mới**. Golden path cho service mới sinh sẵn API theo chuẩn.
4. **Không ép viết lại cái cũ:** API cũ chỉ được nâng chuẩn khi có lý do khác để động vào (ra version mới, thay đổi lớn). Ưu tiên API công khai và API được nhiều team dùng nhất. Có thể dùng API gateway để chuẩn hóa một số khía cạnh ở rìa (xác thực, rate limit, định dạng lỗi) mà không sửa service.
5. **Đo và công bố:** tỉ lệ API đạt chuẩn theo thời gian, số vi phạm mới; ăn mừng các team làm tốt.

Điều quan trọng nhất về mặt tổ chức: lead kiến trúc **không phải người duyệt mọi thứ** mà là người thiết lập cơ chế để các team tự đưa ra quyết định đúng. Quyền lực đến từ việc công cụ tốt và lý lẽ rõ ràng, không đến từ chữ ký phê duyệt.
:::
:::en
## 6. A realistic scenario: standardizing an organization with 150 inconsistent APIs

You're the architecture lead at a company with about 25 teams and 150 internal and public APIs, each its own style. A sensible approach:

1. **Survey the current state (2–4 weeks):** collect existing specs (or generate them from traffic), build a catalog with owners. Find the inconsistencies that hurt most in practice, usually error formats, pagination and authentication, by asking frontend, mobile and partner teams.
2. **Write a short first style guide:** around the ten most important decisions, drafted with representatives from the teams (so they feel ownership rather than imposition), through a time-boxed RFC round.
3. **Apply it to new work first:** the linter runs in CI in warning mode, then switches to blocking for **new APIs**. The golden path for new services generates compliant APIs out of the box.
4. **Don't force rewrites of the old:** old APIs are brought up to standard only when there's another reason to touch them (a new version, a major change). Prioritize public APIs and those used by the most teams. An API gateway can normalize some aspects at the edge (auth, rate limiting, error format) without changing services.
5. **Measure and publish:** the share of compliant APIs over time, new violations; celebrate teams that do well.

The most important organizational point: the architecture lead **isn't the person who approves everything** but the person who sets up mechanisms for teams to make good decisions themselves. Authority comes from good tools and clear reasoning, not from sign-offs.
:::

:::vi
## 7. Lỗi hay gặp

- Xây platform theo sở thích công nghệ của platform team, không theo nỗi đau của team sản phẩm.
- Ép buộc dùng platform trước khi nó đủ tốt, khiến team sản phẩm oán giận và tìm cách lách.
- Platform team biến thành "team nhận ticket", làm thủ công thay vì xây self-service.
- Style guide dài, chung chung, không có lý do và không được kiểm tra tự động: không ai đọc.
- Hội đồng kiến trúc duyệt mọi thay đổi, trở thành nút thắt.
- Trừu tượng hóa quá sớm từ một ví dụ duy nhất, tạo ra framework nội bộ cứng nhắc mà mọi team phải vật lộn.
- Bỏ quên event schema và dữ liệu dùng chung trong governance.
:::
:::en
## 7. Common mistakes

- Building the platform around the platform team's technology interests rather than product teams' pain.
- Mandating the platform before it's good enough, so product teams resent it and work around it.
- The platform team turning into a "ticket team", doing manual work instead of building self-service.
- A long, generic style guide with no reasons and no automated checks: nobody reads it.
- An architecture board approving every change, becoming a bottleneck.
- Abstracting too early from a single example, producing a rigid internal framework every team struggles with.
- Leaving event schemas and shared data out of governance.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. Làm sao để các team thống nhất chuẩn API mà không tạo ra nút thắt phê duyệt? / How do you get teams to share API standards without creating an approval bottleneck?</summary>

:::vi
Tôi dựa vào ba thứ. Thứ nhất, một style guide ngắn với các quyết định cụ thể kèm lý do, soạn cùng đại diện các team. Thứ hai, tự động hóa: spec nằm trong repo, linter và kiểm tra breaking change chạy trong CI, golden path sinh API đúng chuẩn từ đầu, nên phần lớn việc tuân thủ xảy ra mà không cần ai duyệt. Thứ ba, review của con người chỉ dành cho API công khai, API dùng chung nhiều team và mô hình dữ liệu lõi, bởi một nhóm tư vấn có cam kết thời gian phản hồi. Mục tiêu là làm cho cách đúng trở thành cách dễ nhất.
:::
:::en
I rely on three things. First, a short style guide of concrete decisions with reasons, drafted with team representatives. Second, automation: specs live in the repo, linting and breaking-change checks run in CI, and the golden path generates compliant APIs from the start, so most compliance happens without anyone approving anything. Third, human review only for public APIs, APIs shared by many teams and core data models, by an advisory group with a response-time commitment. The goal is to make the right way the easiest way.
:::

</details>

<details>
<summary>Q2. Platform team nên ưu tiên xây gì đầu tiên? / What should a platform team build first?</summary>

:::vi
Tôi không bắt đầu từ công nghệ mà từ việc đo nỗi đau của team sản phẩm: phỏng vấn, xem họ mất thời gian ở đâu, ví dụ dựng service mới mất bao lâu, deploy có bao nhiêu bước thủ công, có bao nhiêu ticket gửi cho team hạ tầng. Thường thứ có giá trị nhất ban đầu là một golden path cho loại service phổ biến nhất: template có sẵn CI/CD, observability và cấu hình bảo mật. Bắt đầu nhỏ nhất có thể, chọn một hai team sẵn sàng thử nghiệm, lặp lại theo phản hồi, và đo thời gian từ ý tưởng tới production trước và sau.
:::
:::en
I don't start from technology but from measuring product teams' pain: interview them, see where time goes, e.g. how long it takes to stand up a new service, how many manual deploy steps there are, how many tickets go to the infrastructure team. Usually the most valuable first thing is a golden path for the most common service type: a template with CI/CD, observability and security configuration built in. Start as small as possible, pick one or two willing pilot teams, iterate on feedback, and measure idea-to-production time before and after.
:::

</details>

<details>
<summary>Q3. Một team muốn dùng database khác với chuẩn của công ty. Bạn quyết định thế nào? / A team wants a different database from the company standard. How do you decide?</summary>

:::vi
Tôi hỏi nhu cầu cụ thể là gì và liệu chuẩn hiện tại có thực sự không đáp ứng được không, ví dụ họ cần time-series hay graph mà PostgreSQL xử lý kém ở quy mô của họ. Nếu lý do chính đáng, golden path là khuyến nghị chứ không phải luật: họ được đi đường riêng, nhưng phải chịu chi phí vận hành, gồm backup, on-call, nâng cấp, và vẫn đáp ứng tiêu chuẩn tối thiểu về bảo mật, giám sát, ownership. Tôi ghi lại quyết định bằng ADR. Nếu sau này thêm vài team cần cùng loại database đó, đó là tín hiệu để platform team cân nhắc hỗ trợ chính thức.
:::
:::en
I'd ask what the concrete need is and whether the current standard truly can't meet it, e.g. they need time-series or graph capabilities that PostgreSQL handles poorly at their scale. If the reason is sound, the golden path is a recommendation, not a law: they can go their own way, but they carry the operational cost, including backups, on-call and upgrades, and must still meet the minimum standards for security, monitoring and ownership. I'd record the decision in an ADR. If several more teams later need the same database, that's a signal for the platform team to consider supporting it officially.
:::

</details>

<details>
<summary>Q4. Làm sao biết platform nội bộ đang tạo ra giá trị? / How do you know an internal platform is creating value?</summary>

:::vi
Tôi nhìn vào hành vi và kết quả, không chỉ số tính năng. Tỉ lệ team tự nguyện dùng là chỉ số mạnh nhất. Sau đó là thời gian từ ý tưởng tới service đầu tiên trên production, các chỉ số DORA như tần suất deploy và lead time trước và sau khi áp dụng, số ticket thủ công gửi tới platform team giảm dần, và khảo sát trải nghiệm developer định kỳ. Nếu có thể, quy ra thời gian kỹ sư tiết kiệm được để so với chi phí của platform team. Nếu các team vẫn né platform, tôi coi đó là phản hồi về sản phẩm chứ không phải lỗi của họ.
:::
:::en
I look at behavior and outcomes, not feature counts. The voluntary adoption rate is the strongest signal. Then idea-to-first-production-service time, DORA metrics like deployment frequency and lead time before and after adoption, a declining number of manual tickets to the platform team, and periodic developer experience surveys. Where possible, convert it into engineering time saved and compare with the platform team's cost. If teams still avoid the platform, I treat that as product feedback, not their fault.
:::

</details>

:::vi
## 9. Tóm tắt

- Khi tổ chức lớn lên, kiểm soát bằng phê duyệt tạo nút thắt; tư duy platform làm cho cách đúng trở thành cách dễ nhất.
- Platform là sản phẩm: khách hàng là developer, thước đo là tự nguyện áp dụng, bắt đầu từ thinnest viable platform.
- Golden path là khuyến nghị; một số ít tiêu chuẩn tối thiểu (bảo mật, observability, ownership) là bắt buộc.
- API governance = style guide ngắn có lý do + tự động hóa trong CI (lint, breaking change) + review con người chỉ cho quyết định khó.
- Service catalog và ownership rõ ràng; event schema cũng là API.
- Platform hóa khi nhiều team cùng giải một bài toán không khác biệt; đo bằng adoption, DORA và thời gian tiết kiệm.
:::
:::en
## 9. Summary

- As organizations grow, control through approval creates bottlenecks; platform thinking makes the right way the easiest way.
- The platform is a product: developers are the customers, voluntary adoption is the measure, and you start with the thinnest viable platform.
- Golden paths are recommendations; a few minimum standards (security, observability, ownership) are mandatory.
- API governance = a short style guide with reasons + automation in CI (linting, breaking changes) + human review only for hard decisions.
- Service catalogs and clear ownership; event schemas are APIs too.
- Platformize when several teams solve the same undifferentiated problem; measure with adoption, DORA and time saved.
:::
