---
title_vi: Tách monolith thành microservices
title_en: Breaking a monolith into microservices
summary_vi: Tách monolith là một trong những quyết định đắt và rủi ro nhất mà một lead có thể đưa ra. Bài này bàn khi nào nên và không nên tách, cách tìm và kiểm chứng ranh giới service, strangler fig vận hành thế nào ở lớp định tuyến, bài toán khó nhất là tách dữ liệu (các pha chuyển quyền sở hữu, vì sao dual write nguy hiểm và CDC hoạt động ra sao), và cách dẫn dắt tổ chức qua một cuộc chuyển đổi kéo dài nhiều năm.
summary_en: Breaking up a monolith is one of the most expensive and risky decisions a lead can make. This covers when to split and when not to, finding and validating service boundaries, how the strangler fig works at the routing layer, the hardest problem of splitting data (the phases of transferring ownership, why dual writes are dangerous and how CDC works), and leading an organization through a multi-year transition.
tags: microservices, monolith, migration, architecture, ddd, lead
---

:::vi
## 1. Câu hỏi đầu tiên: có nên tách không?

Microservices không phải là "phiên bản nâng cấp" của monolith. Nó là một **đánh đổi**: bạn nhận được khả năng deploy độc lập, scale độc lập, và ranh giới sở hữu rõ ràng giữa các team; đổi lại bạn phải trả bằng **độ phức tạp của hệ thống phân tán**: lời gọi mạng có thể lỗi hoặc chậm, không còn transaction xuyên suốt, debug một request đi qua mười service, nhất quán dữ liệu cuối cùng, và chi phí vận hành tăng vọt (CI/CD, observability, service discovery cho hàng chục service). Các cơ chế giao tiếp và hạ tầng được bàn ở [Microservices](#/backend/senior/microservices); bài này tập trung vào **quá trình chuyển đổi**.

Một cách nghĩ hữu ích: trong monolith, một lời gọi hàm giữa hai module tốn nano giây, không bao giờ "mất", và nằm trong cùng transaction. Khi tách, chính lời gọi đó trở thành một request mạng tốn mili giây, có thể timeout, có thể thành công ở phía bên kia mà bên gọi không biết, và không còn rollback chung. Mỗi ranh giới service bạn vẽ là một chỗ bạn **chủ động** chấp nhận những rủi ro này. Vì vậy chỉ nên vẽ ranh giới ở nơi lợi ích lớn hơn rõ rệt.

**Lý do chính đáng để tách:**
- **Nút thắt tổ chức:** 80 kỹ sư cùng làm trên một codebase, mỗi lần release phải phối hợp nhiều team, một thay đổi nhỏ của team A phải chờ chuyến release chung, test hồi quy mất cả ngày. Đây là lý do phổ biến và mạnh nhất.
- **Yêu cầu scale khác biệt rõ rệt:** một phần (xử lý ảnh, tìm kiếm) cần tài nguyên gấp hàng chục lần phần còn lại.
- **Yêu cầu khác biệt về độ tin cậy, bảo mật, tuân thủ:** phần thanh toán cần cô lập để giới hạn phạm vi kiểm toán; một phần lỗi không được kéo sập phần còn lại.
- **Công nghệ khác biệt thực sự cần thiết:** một phần cần thư viện ML chỉ có ở Python.

**Lý do không chính đáng:**
- "Microservices là xu hướng", "công ty lớn đều dùng".
- "Code monolith rối quá." Code rối tách ra thành service vẫn rối, chỉ là rối qua mạng: một **distributed monolith** tệ hơn monolith gốc.
- Team nhỏ (dưới khoảng vài chục kỹ sư) chưa gặp nút thắt tổ chức thật.
- Sản phẩm còn đang tìm product-market fit, nghiệp vụ thay đổi liên tục: ranh giới vẽ hôm nay sẽ sai vào tháng sau, và di chuyển ranh giới giữa các service đắt hơn nhiều so với giữa các module.

**Lựa chọn trung gian thường bị bỏ qua: modular monolith.** Một codebase, một lần deploy, nhưng chia thành module có ranh giới rõ ràng: mỗi module có API công khai, dữ liệu riêng (schema riêng trong cùng database), và các module không được truy cập bảng của nhau. Kiểm tra ranh giới tự động bằng công cụ phân tích phụ thuộc trong CI. Modular monolith giải quyết phần lớn vấn đề "code rối" với một phần nhỏ chi phí, và nếu sau này thật sự cần tách, mỗi module đã là một ứng viên sẵn sàng: ranh giới đã được kiểm chứng trong thực tế mà chưa phải trả giá của mạng. Sơ đồ dưới tóm tắt khung quyết định.
:::
:::en
## 1. The first question: should you split at all?

Microservices aren't an "upgraded version" of a monolith. They're a **trade-off**: you gain independent deployment, independent scaling and clear ownership boundaries between teams; you pay with the **complexity of a distributed system**: network calls can fail or be slow, there's no end-to-end transaction, debugging a request means following it through ten services, data becomes eventually consistent, and operational cost soars (CI/CD, observability, service discovery for dozens of services). Communication mechanisms and infrastructure are covered in [Microservices](#/backend/senior/microservices); this article focuses on **the transition itself**.

A useful way to think about it: in a monolith, a function call between two modules costs nanoseconds, never "gets lost", and runs inside the same transaction. After splitting, that same call becomes a network request costing milliseconds, which can time out, can succeed on the other side without the caller knowing, and has no shared rollback. Every service boundary you draw is a place where you **deliberately** accept these risks. So draw boundaries only where the benefit is clearly larger.

**Good reasons to split:**
- **An organizational bottleneck:** 80 engineers in one codebase, every release coordinated across teams, team A's small change waiting for the shared release train, regression testing taking a full day. This is the most common and strongest reason.
- **Clearly different scaling needs:** one part (image processing, search) needs tens of times the resources of the rest.
- **Different reliability, security or compliance requirements:** payments need isolation to limit audit scope; one part failing must not take down the rest.
- **A genuinely necessary different technology:** one part needs ML libraries only available in Python.

**Bad reasons:**
- "Microservices are the trend", "big companies use them".
- "The monolith code is a mess." Messy code split into services is still messy, just messy over the network: a **distributed monolith** is worse than the original.
- A small team (under a few dozen engineers) that hasn't hit a real organizational bottleneck.
- A product still searching for product-market fit with constantly changing business rules: boundaries drawn today will be wrong next month, and moving boundaries between services is far more expensive than between modules.

**The often-overlooked middle ground: the modular monolith.** One codebase, one deployment, but divided into modules with clear boundaries: each module has a public API, its own data (its own schema in the same database), and modules may not touch each other's tables. Enforce boundaries automatically with dependency analysis in CI. A modular monolith solves most "messy code" problems at a fraction of the cost, and if you truly need to split later, each module is a ready candidate whose boundary has been proven in practice without paying the network's price. The diagram below summarizes the decision framework.
:::

```mermaid
flowchart TD
    A["Pain with the current monolith"] --> B{"Concrete, measurable problem?"}
    B -- no --> X["Do not split, fix practices first"]
    B -- yes --> C{"Org bottleneck, divergent scaling, or isolation need?"}
    C -- no --> M["Modular monolith: enforce module boundaries"]
    C -- yes --> D{"Domain stable and boundaries proven as modules?"}
    D -- no --> M
    D -- yes --> E{"CI/CD, observability, tracing in place?"}
    E -- no --> F["Build the platform foundation first"]
    E -- yes --> G["Extract one low-coupling capability with strangler fig"]
    M --> D
    F --> G
```

:::vi
## 2. Tìm ranh giới service

Ranh giới sai là sai lầm đắt nhất, vì nó tạo ra các service phải gọi nhau liên tục và phải deploy cùng nhau, tức là có mọi chi phí của microservices mà không có lợi ích.

**Nguyên tắc: ranh giới theo năng lực nghiệp vụ (business capability), không theo tầng kỹ thuật.** "User service, Order service, Payment service" theo nghiệp vụ là đúng hướng; "Database service, Validation service, Notification-template service" theo kỹ thuật thường là sai, vì mọi tính năng đều phải chạm vào tất cả chúng.

**Bounded context từ Domain-Driven Design** là công cụ tốt nhất. Một bounded context là phạm vi mà trong đó một mô hình và ngôn ngữ nghiệp vụ nhất quán. Dấu hiệu nhận biết: cùng một từ mang nghĩa khác nhau ở các bộ phận khác nhau. "Sản phẩm" với bộ phận catalog là mô tả, ảnh, thuộc tính; với kho là SKU, vị trí, số lượng tồn; với kế toán là giá vốn và thuế. Đó là ba context, và cố ép chúng vào một model `Product` duy nhất chính là lý do monolith trở nên rối. **Event Storming** (hội thảo cùng chuyên gia nghiệp vụ, liệt kê các sự kiện nghiệp vụ trên dòng thời gian rồi nhóm lại) là kỹ thuật thực hành phổ biến để tìm các context này.

**Kiểm chứng ranh giới bằng dữ liệu, không chỉ bằng sơ đồ:**
- **Mức độ gắn kết khi thay đổi:** phân tích lịch sử git, những file nào thường thay đổi cùng nhau trong một commit/PR? Cách làm: với mỗi cặp module, đếm số PR chạm cả hai so với số PR chạm ít nhất một. Hai module mà phần lớn PR đều chạm cả hai thì không nên tách thành hai service, vì mỗi thay đổi sẽ thành hai lần deploy phải phối hợp.
- **Đồ thị phụ thuộc code** và **truy cập bảng:** module nào đọc/ghi bảng nào. Một bảng bị mười module ghi là dấu hiệu ranh giới chưa rõ. Có thể lấy dữ liệu này từ log truy vấn của database hoặc từ việc instrument tầng truy cập dữ liệu.
- **Tần suất gọi qua ranh giới:** nếu ranh giới dự kiến bị cắt ngang bởi một lời gọi chạy hàng chục lần trong mỗi request, sau khi tách nó sẽ thành hàng chục request mạng, tức là cộng dồn độ trễ và xác suất lỗi.
- **Định luật Conway:** kiến trúc hệ thống có xu hướng phản chiếu cấu trúc giao tiếp của tổ chức. Ranh giới service nên khớp với ranh giới team; nếu không, hãy cân nhắc thay đổi tổ chức trước hoặc cùng lúc (gọi là "Inverse Conway Maneuver").

**Kích thước:** không có con số dòng code đúng. Tiêu chí thực tế: một service do **một team** sở hữu hoàn toàn và team đó có thể thay đổi, deploy nó **độc lập** trong phần lớn trường hợp. Bắt đầu với service lớn hơn bạn nghĩ; tách nhỏ thêm dễ hơn gộp lại.
:::
:::en
## 2. Finding service boundaries

Wrong boundaries are the most expensive mistake, because they produce services that call each other constantly and must deploy together: all the cost of microservices with none of the benefit.

**The principle: boundaries by business capability, not technical layer.** "User service, Order service, Payment service" by business is the right direction; "Database service, Validation service, Notification-template service" by technology is usually wrong, because every feature has to touch all of them.

**Bounded contexts from Domain-Driven Design** are the best tool. A bounded context is a scope within which one model and business language are consistent. The telltale sign: the same word means different things in different departments. "Product" to the catalog team means description, images, attributes; to the warehouse it's SKU, location, stock level; to accounting it's cost and tax. Those are three contexts, and forcing them into a single `Product` model is exactly why monoliths get messy. **Event Storming** (a workshop with domain experts listing business events on a timeline and then grouping them) is a popular practical technique for finding these contexts.

**Validate boundaries with data, not just diagrams:**
- **Change coupling:** analyse git history: which files change together in the same commit/PR? Method: for each pair of modules, count PRs touching both versus PRs touching at least one. Two modules where most PRs touch both shouldn't become two services, since every change would become two coordinated deployments.
- **Code dependency graph** and **table access:** which modules read/write which tables. A table written by ten modules signals an unclear boundary. You can get this from the database's query logs or by instrumenting the data-access layer.
- **Call frequency across the boundary:** if a proposed boundary is crossed by a call made dozens of times per request, after splitting it becomes dozens of network requests, compounding latency and failure probability.
- **Conway's law:** system architecture tends to mirror the organization's communication structure. Service boundaries should match team boundaries; if they don't, consider changing the organization first or at the same time (the "Inverse Conway Maneuver").

**Size:** there's no correct line count. The practical test: one service is fully owned by **one team**, which can change and deploy it **independently** most of the time. Start with services bigger than you think; splitting further is easier than merging back.
:::

:::vi
## 3. Strangler fig: thay thế từng phần, không viết lại toàn bộ

"Viết lại toàn bộ hệ thống mới từ đầu rồi chuyển một lần" (big bang rewrite) là chiến lược có rủi ro rất cao: trong một hai năm viết lại, hệ thống cũ vẫn phải nhận tính năng mới nên mục tiêu liên tục di chuyển; không có giá trị nào tới tay người dùng cho tới ngày chuyển; và ngày chuyển là một canh bạc lớn. (So sánh rewrite và refactor ở quy mô hệ thống frontend ở [Chuyển đổi hệ thống legacy](#/frontend/lead/legacy-migration).)

**Strangler fig pattern** (Martin Fowler đặt tên theo loài cây đa bóp cổ, mọc quanh cây chủ rồi dần thay thế nó) làm ngược lại:

1. **Đặt một lớp định tuyến** (API gateway, reverse proxy, hoặc ngay trong monolith) phía trước monolith. Ban đầu mọi request vẫn đi vào monolith. Bước này tự nó đã có giá trị: lần đầu tiên bạn có một điểm kiểm soát duy nhất cho mọi traffic, đo được từng endpoint.
2. **Chọn một năng lực**, xây nó thành service mới.
3. **Chuyển dần traffic** của năng lực đó sang service mới: theo endpoint, theo phần trăm người dùng, theo nhóm khách hàng, có thể quay lại ngay nếu có vấn đề.
4. **Xóa code cũ** trong monolith khi service mới đã chạy ổn định. Bước này hay bị bỏ quên, để lại hai bản logic cùng tồn tại mãi.
5. Lặp lại. Monolith co dần; có thể nó không bao giờ biến mất hoàn toàn, và điều đó cũng ổn.

**Cơ chế ở lớp định tuyến.** Lớp định tuyến quyết định cho mỗi request: path này, người dùng này, đi monolith hay service mới. Để chuyển một cách an toàn, quyết định thường dựa trên hash ổn định của user ID (ví dụ `hash(userId) mod 100 < phần_trăm`), để cùng một người dùng luôn đi cùng một nhánh, tránh trải nghiệm nhảy qua nhảy lại giữa hai hệ thống. Bảng dưới là một lịch chuyển đổi điển hình cho endpoint `/notifications`:

| Giai đoạn / Phase | Traffic tới service mới / Traffic to new service | Điều kiện để sang giai đoạn sau / Gate to next phase | Quay lại / Rollback |
|---|---|---|---|
| Shadow | 0% thật, 100% bản sao / 0% real, 100% mirrored | Kết quả khớp monolith trên 99,9% mẫu / Matches monolith on 99.9% of samples | Tắt mirror / Disable mirror |
| Nội bộ / Internal | Nhân viên công ty / Employees only | Không có lỗi mới trong 1 tuần / No new errors for 1 week | Đổi cấu hình route / Flip route config |
| Canary | 5% người dùng / 5% of users | Tỷ lệ lỗi và p99 không tệ hơn monolith / Error rate and p99 no worse | Về 0% trong vài giây / Back to 0% in seconds |
| Mở rộng / Ramp | 25%, 50%, 100% | Ổn định qua một chu kỳ cao điểm / Stable through a peak cycle | Về mức trước / Back one step |
| Dọn dẹp / Cleanup | 100%, xóa code cũ / 100%, delete old code | — | Không còn đường lui / No way back |

Con số và thời lượng trong bảng chỉ là ví dụ; điểm mấu chốt là mỗi bước có **cổng kiểm tra đo được** và **đường quay lại rẻ**. Sơ đồ dưới cho thấy lớp định tuyến ở giữa quá trình.
:::
:::en
## 3. Strangler fig: replace piece by piece, don't rewrite everything

"Rewrite the whole system from scratch and switch over in one go" (a big bang rewrite) is a very high-risk strategy: during the year or two of rewriting, the old system still needs new features, so the target keeps moving; no value reaches users until cutover day; and cutover day is a big gamble. (Rewrite versus refactor at the scale of a frontend system is compared in [Migrating legacy systems](#/frontend/lead/legacy-migration).)

The **strangler fig pattern** (named by Martin Fowler after the fig that grows around a host tree and gradually replaces it) does the opposite:

1. **Put a routing layer** (API gateway, reverse proxy, or inside the monolith itself) in front of the monolith. Initially all requests still go to the monolith. This step has value on its own: for the first time you have a single control point for all traffic, measurable per endpoint.
2. **Pick one capability** and build it as a new service.
3. **Gradually shift that capability's traffic** to the new service: by endpoint, by percentage of users, by customer segment, with an immediate way back if something goes wrong.
4. **Delete the old code** in the monolith once the new service is stable. This step is often forgotten, leaving two copies of the logic forever.
5. Repeat. The monolith shrinks; it may never disappear entirely, and that's fine.

**The mechanism at the routing layer.** For each request the routing layer decides: this path, this user, monolith or new service. To shift safely, the decision is usually based on a stable hash of the user ID (e.g. `hash(userId) mod 100 < percentage`), so the same user always takes the same branch instead of bouncing between two systems. The table below is a typical cutover schedule for the `/notifications` endpoint:

| Giai đoạn / Phase | Traffic tới service mới / Traffic to new service | Điều kiện để sang giai đoạn sau / Gate to next phase | Quay lại / Rollback |
|---|---|---|---|
| Shadow | 0% thật, 100% bản sao / 0% real, 100% mirrored | Kết quả khớp monolith trên 99,9% mẫu / Matches monolith on 99.9% of samples | Tắt mirror / Disable mirror |
| Nội bộ / Internal | Nhân viên công ty / Employees only | Không có lỗi mới trong 1 tuần / No new errors for 1 week | Đổi cấu hình route / Flip route config |
| Canary | 5% người dùng / 5% of users | Tỷ lệ lỗi và p99 không tệ hơn monolith / Error rate and p99 no worse | Về 0% trong vài giây / Back to 0% in seconds |
| Mở rộng / Ramp | 25%, 50%, 100% | Ổn định qua một chu kỳ cao điểm / Stable through a peak cycle | Về mức trước / Back one step |
| Dọn dẹp / Cleanup | 100%, xóa code cũ / 100%, delete old code | — | Không còn đường lui / No way back |

The numbers and durations are only examples; the point is that every step has a **measurable gate** and a **cheap way back**. The diagram below shows the routing layer midway through the process.
:::

```mermaid
flowchart LR
    U["Clients"] --> R["Routing layer: API gateway or proxy"]
    R -- "/orders, /catalog, /payments" --> M["Monolith (shrinking)"]
    R -- "/notifications for 25 percent of users by hash" --> N["Notification service (new)"]
    R -- "/notifications for the rest" --> M
    R -. "mirror copy, response discarded" .-> S["Search service (shadow run)"]
    M --> MDB[("Monolith DB")]
    N --> NDB[("Notification DB")]
    MDB -- "CDC events" --> NDB
```

:::vi
**Chọn service đầu tiên thế nào?** Không chọn phần lõi phức tạp nhất. Chọn phần có **ít phụ thuộc vào phần còn lại**, có **giá trị rõ ràng** khi tách (ví dụ phần đang là nút thắt deploy hay cần scale riêng), và **đủ nhỏ** để hoàn thành trong vài tháng. Service đầu tiên còn có mục đích thứ hai quan trọng không kém: **xây nền móng** gồm pipeline CI/CD, observability, service template, cách xác thực service-to-service. Những thứ này phải có trước khi tách service thứ hai, thứ ba. Ứng viên điển hình: notification, tìm kiếm, xử lý ảnh, báo cáo.

**Các kỹ thuật hỗ trợ:**
- **Branch by abstraction:** trong monolith, đặt một interface trước phần cần thay thế, các chỗ gọi dùng interface; ban đầu implementation là code cũ, sau đó thêm implementation gọi service mới, chuyển đổi bằng feature flag. Cách này cho phép chuyển cả những lời gọi *nội bộ* trong monolith, thứ mà lớp định tuyến HTTP không nhìn thấy.
- **Parallel run / shadow traffic:** gửi request tới cả cách cũ và cách mới, so sánh kết quả, nhưng chỉ dùng kết quả cũ. Phát hiện khác biệt trước khi người dùng thấy. Đặc biệt giá trị với logic tính toán (giá, thuế, phí). Lưu ý chỉ shadow các thao tác đọc hoặc tính toán thuần; shadow một thao tác ghi có tác dụng phụ (gửi email, trừ tiền) sẽ làm nó xảy ra hai lần.
- **Anti-corruption layer:** lớp dịch giữa model mới sạch sẽ và model cũ rối rắm của monolith, để model cũ không "lây" vào service mới.
:::
:::en
**How to choose the first service?** Not the most complex core. Choose something with **few dependencies on the rest**, **clear value** from extraction (e.g. it's a deployment bottleneck or needs separate scaling), and **small enough** to finish in a few months. The first service has a second, equally important purpose: **building the foundation**: CI/CD pipelines, observability, a service template, service-to-service authentication. These must exist before the second and third services. Typical candidates: notifications, search, image processing, reporting.

**Supporting techniques:**
- **Branch by abstraction:** inside the monolith, put an interface in front of the part to be replaced and make callers use it; initially the implementation is the old code, then add one that calls the new service, switched by a feature flag. This lets you move *internal* calls within the monolith too, which an HTTP routing layer can't see.
- **Parallel run / shadow traffic:** send requests to both the old and new paths, compare results, but use only the old result. Differences surface before users see them. Especially valuable for calculation logic (prices, taxes, fees). Only shadow reads or pure computations; shadowing a write with side effects (sending email, charging money) makes it happen twice.
- **Anti-corruption layer:** a translation layer between the clean new model and the monolith's tangled old one, so the old model doesn't "infect" the new service.
:::

:::vi
## 4. Bài toán khó nhất: tách dữ liệu

Tách code tương đối dễ. Tách **database dùng chung** mới là phần chiếm nhiều thời gian và rủi ro nhất. Nếu service mới vẫn đọc/ghi thẳng vào bảng của monolith, bạn chưa thực sự tách: mọi thay đổi schema vẫn phải phối hợp, và hai bên vẫn khóa chặt vào nhau.

**Nguyên tắc đích:** mỗi service **sở hữu dữ liệu của mình**; service khác chỉ truy cập qua API hoặc sự kiện, không bao giờ qua bảng.

**Vì sao không "ghi cả hai nơi" (dual write)?** Cách trực quan nhất để giữ hai database đồng bộ là code ghi vào database cũ rồi ghi tiếp vào database mới. Nhưng hai lần ghi vào hai hệ thống khác nhau **không thể nguyên tử**: process có thể chết giữa hai lần ghi, lần ghi thứ hai có thể lỗi mạng, hoặc hai request đồng thời có thể ghi vào hai nơi theo thứ tự ngược nhau (A rồi B ở database cũ, B rồi A ở database mới), để lại hai bản dữ liệu lệch nhau một cách âm thầm. Đây cùng một vấn đề với "commit rồi mới đẩy job" trong bài [Background job](#/backend/junior/background-jobs).

**CDC (Change Data Capture)** là cách thay thế phổ biến. Thay vì code ứng dụng ghi hai nơi, một công cụ (Debezium là ví dụ quen thuộc) **đọc log giao dịch của database**: WAL của PostgreSQL, binlog của MySQL. Mọi thay đổi đã commit đều nằm trong log đó, đúng thứ tự commit. Công cụ CDC biến mỗi thay đổi thành một sự kiện (thường đẩy vào Kafka), và phía bên kia áp dụng các sự kiện theo thứ tự. Vì log là nguồn sự thật của chính database, CDC không bỏ sót thay đổi đã commit và không thấy thay đổi đã rollback. Đổi lại, có **độ trễ** (thường ngắn nhưng không bằng 0) và sự kiện ở mức "dòng X của bảng Y đổi", chưa phải sự kiện nghiệp vụ; thường cần một lớp dịch.

**Lộ trình tách dữ liệu điển hình cho một năng lực:**
1. **Xác định quyền sở hữu:** bảng nào thuộc về năng lực này. Bảng bị nhiều phần ghi phải được làm rõ ai là chủ duy nhất; phần còn lại phải chuyển sang gọi API của chủ sở hữu.
2. **Service mới đọc/ghi qua monolith trước:** monolith vẫn là chủ của dữ liệu, service mới gọi API của monolith. Cách này cho phép chuyển logic trước khi chuyển dữ liệu.
3. **Tạo database riêng và đồng bộ:** service mới có database riêng; dữ liệu được sao chép từ monolith (bằng CDC), ban đầu chỉ để đọc và đối soát.
4. **Chuyển quyền ghi:** service mới trở thành nơi ghi chính (source of truth); monolith nhận dữ liệu qua sự kiện hoặc gọi API của service. Đây là bước rủi ro nhất: chuẩn bị đối soát hai chiều, feature flag để quay lại, và thực hiện theo từng nhóm người dùng nếu có thể.
5. **Cắt đồng bộ ngược và xóa bảng cũ** khi không còn ai dùng.

Bảng dưới theo dõi ai đọc, ai ghi và dữ liệu chảy theo chiều nào ở mỗi pha:
:::
:::en
## 4. The hardest problem: splitting the data

Splitting code is relatively easy. Splitting the **shared database** is what takes the most time and carries the most risk. If the new service still reads/writes the monolith's tables directly, you haven't really split: every schema change still needs coordination, and the two remain locked together.

**The target principle:** each service **owns its data**; other services access it only through APIs or events, never through tables.

**Why not "write to both places" (dual writes)?** The most intuitive way to keep two databases in sync is code that writes to the old database and then the new one. But two writes to two different systems **cannot be atomic**: the process can die between them, the second write can fail on the network, or two concurrent requests can write to the two places in opposite orders (A then B in the old database, B then A in the new one), silently leaving two diverging copies. It's the same problem as "commit, then enqueue" in [Background jobs](#/backend/junior/background-jobs).

**CDC (Change Data Capture)** is the common alternative. Instead of application code writing twice, a tool (Debezium is a well-known example) **reads the database's transaction log**: PostgreSQL's WAL, MySQL's binlog. Every committed change is in that log, in commit order. The CDC tool turns each change into an event (often pushed to Kafka), and the other side applies events in order. Since the log is the database's own source of truth, CDC never misses a committed change and never sees a rolled-back one. The costs: some **lag** (usually short but not zero), and events at the level of "row X of table Y changed" rather than business events, so a translation layer is often needed.

**A typical data-splitting path for one capability:**
1. **Establish ownership:** which tables belong to this capability. Tables written by several parts need a single clear owner; the others must switch to calling the owner's API.
2. **The new service reads/writes via the monolith first:** the monolith still owns the data, and the new service calls the monolith's API. This lets you move logic before moving data.
3. **Create a separate database and sync:** the new service gets its own database; data is replicated from the monolith (via CDC), initially for reads and reconciliation only.
4. **Move write ownership:** the new service becomes the source of truth; the monolith receives data via events or by calling the service's API. This is the riskiest step: prepare two-way reconciliation, a feature flag to roll back, and do it per user segment where possible.
5. **Cut the reverse sync and drop the old tables** once nobody uses them.

The table below tracks who reads, who writes and which way data flows in each phase:
:::

| Pha / Phase | Nơi ghi chính / Source of truth | Service mới đọc từ / New service reads from | Đồng bộ / Sync | Quay lại / Rollback |
|---|---|---|---|---|
| 2. Qua monolith / Via monolith | Monolith DB | API của monolith / Monolith API | — | Dễ / Easy |
| 3. Bản sao / Replica | Monolith DB | DB riêng (bản sao) / Own DB (replica) | Monolith → mới qua CDC / to new via CDC | Dễ / Easy |
| 4. Chuyển quyền ghi / Write cutover | DB của service mới / New service DB | DB riêng / Own DB | Mới → monolith qua sự kiện / New to monolith via events | Có, nhờ đồng bộ ngược / Yes, via reverse sync |
| 5. Hoàn tất / Done | DB của service mới / New service DB | DB riêng / Own DB | Không / None | Không / No |

:::vi
Sơ đồ trạng thái dưới tóm tắt các pha và các đường quay lại. Để ý rằng quay lại chỉ rẻ khi còn đồng bộ theo cả hai chiều; vì vậy pha 4 nên kéo dài đủ lâu (qua vài chu kỳ cao điểm, qua một kỳ chốt sổ cuối tháng nếu dữ liệu liên quan tài chính) trước khi cắt đồng bộ ngược.
:::
:::en
The state diagram below summarizes the phases and the rollback paths. Note that rolling back is only cheap while sync still runs in both directions; so phase 4 should last long enough (through several peak cycles, through a month-end close if the data is financial) before cutting the reverse sync.
:::

```mermaid
stateDiagram-v2
    [*] --> SharedTables
    SharedTables --> ViaMonolithAPI: single owner defined, callers use API
    ViaMonolithAPI --> ReplicaViaCDC: new DB, CDC from monolith, reconcile
    ReplicaViaCDC --> ViaMonolithAPI: reconciliation fails
    ReplicaViaCDC --> NewServiceOwnsWrites: flag flip per segment
    NewServiceOwnsWrites --> ReplicaViaCDC: rollback via reverse sync
    NewServiceOwnsWrites --> Done: reverse sync cut, old tables dropped
    Done --> [*]
```

:::vi
**Những thứ mất đi khi tách dữ liệu, và cách thay thế:**
- **JOIN giữa các bảng của các service khác nhau:** thay bằng gọi API ghép dữ liệu (API composition), hoặc mỗi service giữ **bản sao chỉ đọc** của dữ liệu nó cần (nhận qua sự kiện), hoặc một read model riêng cho các màn hình tổng hợp (xem [Event sourcing và CQRS](#/backend/senior/event-sourcing-cqrs)). Mỗi cách có giá: API composition cộng dồn độ trễ và phụ thuộc vào mọi service phải sống; bản sao thì cũ đi một khoảng bằng độ trễ của sự kiện.
- **Transaction ACID xuyên nhiều bảng:** thay bằng saga và outbox, chấp nhận nhất quán cuối cùng (xem [Giao dịch phân tán: saga, outbox](#/backend/senior/distributed-transactions)). Hãy thận trọng: nếu hai phần **luôn** cần nhất quán mạnh trong cùng một transaction, đó là dấu hiệu chúng nên nằm chung một service.
- **Foreign key và ràng buộc toàn vẹn:** chuyển thành kiểm tra ở tầng ứng dụng và job đối soát định kỳ.
- **Báo cáo tổng hợp từ một database:** chuyển sang data warehouse nhận dữ liệu từ mọi service (CDC lại hữu ích ở đây).

Thay đổi schema trong suốt quá trình cần tuân theo kỹ thuật expand/contract để không có downtime (xem [Migration schema không downtime](#/backend/senior/zero-downtime-migration)).
:::
:::en
**What you lose when splitting data, and the replacements:**
- **JOINs across different services' tables:** replace with API composition, or have each service keep a **read-only copy** of the data it needs (fed by events), or a dedicated read model for aggregate screens (see [Event sourcing and CQRS](#/backend/senior/event-sourcing-cqrs)). Each has a cost: API composition adds latency and depends on every service being up; copies are stale by the event lag.
- **ACID transactions across tables:** replace with sagas and an outbox, accepting eventual consistency (see [Distributed transactions: saga, outbox](#/backend/senior/distributed-transactions)). Be careful: if two parts **always** need strong consistency in one transaction, that's a sign they belong in the same service.
- **Foreign keys and integrity constraints:** become application-level checks plus periodic reconciliation jobs.
- **Aggregate reports from one database:** move to a data warehouse fed by every service (CDC helps here too).

Schema changes throughout must follow the expand/contract technique to avoid downtime (see [Zero-downtime schema migrations](#/backend/senior/zero-downtime-migration)).
:::

:::vi
## 5. Dẫn dắt cuộc chuyển đổi: chiến lược, con số và con người

**Điều kiện tiên quyết trước khi tách service thứ hai** (thường gọi là "microservice prerequisites"): deploy tự động hoàn toàn; observability gồm log tập trung, metric, và distributed tracing (xem [Observability](#/backend/senior/observability)); khả năng tạo service mới nhanh từ template; cơ chế timeout, retry, circuit breaker chuẩn (xem [Resilience](#/backend/senior/resilience)). Thiếu những thứ này, mỗi service mới làm tăng gánh nặng vận hành nhanh hơn lợi ích nó mang lại.

**Đặt mục tiêu bằng kết quả, không bằng số service.** "Tách thành 40 microservices" là mục tiêu tồi. Mục tiêu tốt gắn với lý do ban đầu: "mỗi team deploy độc lập ít nhất hàng ngày" (hiện tại một lần mỗi hai tuần), "lead time từ merge đến production dưới một giờ", "sự cố ở phần báo cáo không ảnh hưởng tới đặt hàng". Đo các chỉ số DORA (tần suất deploy, lead time, tỷ lệ thay đổi gây lỗi, thời gian khôi phục) trước, trong và sau. Thêm một chỉ số riêng cho cuộc chuyển đổi: **tỷ lệ deploy cần phối hợp nhiều service**; nếu nó tăng, bạn đang tạo distributed monolith.

**Ước lượng thời gian và chi phí thực tế.** Ví dụ (giả định): monolith có 12 năng lực nghiệp vụ được xác định là ứng viên tách. Kinh nghiệm từ service đầu tiên cho thấy tách một năng lực cỡ trung bình, gồm cả tách dữ liệu, mất khoảng 4 tháng với một team 4 người, tức 16 tháng-người. Nếu làm hết 12 năng lực: 12 × 16 = 192 tháng-người, khoảng **16 năm-người**. Với 3 team làm song song, mỗi team một năng lực một lúc, là 12 / 3 × 4 = **16 tháng** lịch, và đó là chưa tính việc các team vẫn phải giao tính năng mới. Con số này thường khiến ban lãnh đạo bất ngờ, và nó là lý do để **không tách hết**: chỉ tách những năng lực mang lại lợi ích rõ ràng (thường là vài cái gây đau nhất), phần còn lại giữ trong một monolith đã được module hóa.

**Chi phí vận hành tăng theo số service.** Mỗi service thêm vào là thêm một pipeline, một bộ dashboard và cảnh báo, một lịch trực, một bộ dependency cần cập nhật bảo mật. Nếu không có nền móng chung, chi phí này tăng gần như tuyến tính theo số service và ăn dần vào năng lực mà việc tách lẽ ra phải giải phóng.

**Không đóng băng tính năng.** Nói với doanh nghiệp "dừng tính năng mới một năm để tái kiến trúc" hầu như không bao giờ được chấp nhận, và cũng không nên. Cách bền vững là dành một tỉ lệ năng lực cố định (ví dụ 20–30%) cho chuyển đổi, và ưu tiên tách những phần **sắp có nhiều tính năng mới**: viết tính năng mới thẳng trong service mới thay vì thêm vào monolith rồi tách sau.

**Con người và tổ chức:**
- Tổ chức lại team theo năng lực nghiệp vụ, mỗi team sở hữu trọn vẹn service của mình, kể cả vận hành và trực sự cố ("you build it, you run it").
- Một team platform nhỏ cung cấp nền móng chung, để các team sản phẩm không phải tự xây CI/CD và observability (xem [Tư duy platform](#/backend/lead/platform-thinking)).
- Truyền đạt **vì sao** đang làm việc này và tiến độ theo các chỉ số kết quả. Một cuộc chuyển đổi nhiều năm mất động lực nếu mọi người chỉ thấy công việc mà không thấy lợi ích.
- Sẵn sàng **dừng lại** khi lợi ích cận biên không còn xứng với chi phí. Hoàn thành không có nghĩa là monolith biến mất.
:::
:::en
## 5. Leading the transition: strategy, numbers and people

**Prerequisites before extracting a second service** (often called "microservice prerequisites"): fully automated deployment; observability with centralized logs, metrics and distributed tracing (see [Observability](#/backend/senior/observability)); the ability to create a new service quickly from a template; standard timeouts, retries and circuit breakers (see [Resilience](#/backend/senior/resilience)). Without these, each new service adds operational burden faster than it adds benefit.

**Set outcome goals, not service counts.** "Split into 40 microservices" is a bad goal. Good goals tie back to the original reason: "each team deploys independently at least daily" (currently once every two weeks), "lead time from merge to production under an hour", "an incident in reporting doesn't affect ordering". Measure the DORA metrics (deployment frequency, lead time, change failure rate, time to restore) before, during and after. Add one metric specific to the transition: **the share of deployments that need multiple services coordinated**; if it rises, you're building a distributed monolith.

**Estimate time and cost realistically.** An example (hypothetical): the monolith has 12 business capabilities identified as extraction candidates. Experience from the first service shows that extracting an average capability, including its data, takes about 4 months for a team of 4, i.e. 16 person-months. Doing all 12: 12 × 16 = 192 person-months, roughly **16 person-years**. With 3 teams in parallel, each on one capability at a time, that's 12 / 3 × 4 = **16 calendar months**, not counting that teams still have to ship features. This number usually surprises leadership, and it's the argument for **not splitting everything**: extract only capabilities with clear benefit (usually the few that hurt most), and keep the rest in a modularized monolith.

**Operational cost grows with the number of services.** Every additional service means another pipeline, another set of dashboards and alerts, another on-call rotation, another dependency set to patch for security. Without a shared foundation, this cost grows almost linearly with service count and eats into the capacity the split was supposed to free up.

**Don't freeze features.** Telling the business "no new features for a year while we re-architect" is almost never accepted, nor should it be. The sustainable approach dedicates a fixed share of capacity (e.g. 20–30%) to the transition and prioritizes extracting parts **about to receive many new features**: build new features directly in the new service instead of adding them to the monolith and extracting later.

**People and organization:**
- Reorganize teams around business capabilities, each fully owning its services, including operations and on-call ("you build it, you run it").
- A small platform team provides the shared foundation so product teams don't each build CI/CD and observability (see [Platform thinking](#/backend/lead/platform-thinking)).
- Communicate **why** you're doing this, and report progress in outcome metrics. A multi-year transition loses momentum if people see only the work and never the benefit.
- Be ready to **stop** when the marginal benefit no longer justifies the cost. Done doesn't mean the monolith is gone.
:::

:::vi
## 6. Lỗi hay gặp

- Tách vì xu hướng, không có vấn đề cụ thể cần giải quyết và không có chỉ số thành công.
- Big bang rewrite thay vì strangler fig.
- Tách theo tầng kỹ thuật, hoặc tách quá nhỏ (nanoservice), tạo ra chuỗi gọi đồng bộ dài và các service phải deploy cùng nhau: distributed monolith.
- Tách code nhưng vẫn dùng chung database.
- Đồng bộ hai database bằng dual write trong code ứng dụng thay vì CDC hoặc outbox.
- Tách trước khi có CI/CD, observability và distributed tracing.
- Chọn phần lõi phức tạp nhất làm service đầu tiên.
- Shadow cả những thao tác ghi có tác dụng phụ, khiến chúng xảy ra hai lần.
- Cắt đồng bộ ngược quá sớm, mất đường quay lại đúng lúc phát hiện lỗi.
- Quên bước xóa code cũ, để hai bản logic cùng tồn tại.
- Ranh giới service không khớp ranh giới team, khiến mọi thay đổi vẫn cần nhiều team phối hợp.
- Đặt mục tiêu "loại bỏ hoàn toàn monolith" thay vì mục tiêu kết quả.
:::
:::en
## 6. Common mistakes

- Splitting because of the trend, with no concrete problem to solve and no success metrics.
- A big bang rewrite instead of a strangler fig.
- Splitting by technical layer, or too finely (nanoservices), creating long synchronous call chains and services that must deploy together: a distributed monolith.
- Splitting the code while still sharing the database.
- Syncing two databases with dual writes in application code instead of CDC or an outbox.
- Splitting before having CI/CD, observability and distributed tracing.
- Choosing the most complex core as the first service.
- Shadowing writes with side effects, making them happen twice.
- Cutting the reverse sync too early, losing the way back just when a bug surfaces.
- Forgetting to delete the old code, leaving two copies of the logic.
- Service boundaries that don't match team boundaries, so every change still needs multiple teams.
- Setting "eliminate the monolith completely" as the goal instead of outcomes.
:::

:::vi
## 7. Câu hỏi phỏng vấn
:::
:::en
## 7. Interview questions
:::

<details>
<summary>Q1. CTO muốn chuyển monolith sang microservices. Bạn trả lời thế nào? / The CTO wants to move the monolith to microservices. How do you respond?</summary>

:::vi
Tôi bắt đầu bằng câu hỏi: chúng ta đang muốn giải quyết vấn đề gì? Nếu là deploy chậm vì nhiều team giẫm chân nhau, một phần cần scale riêng, hay cần cô lập lỗi, thì microservices có thể là câu trả lời. Nếu là code rối, modular monolith thường giải quyết với chi phí thấp hơn nhiều, và còn là bước kiểm chứng ranh giới trước khi tách thật. Tôi sẽ đo hiện trạng bằng các chỉ số như tần suất deploy, lead time, tần suất sự cố lan rộng, đặt mục tiêu theo kết quả, và ước lượng chi phí thực tế bằng tháng-người để ban lãnh đạo thấy quy mô. Nếu quyết định tách, tôi đề xuất strangler fig: xây nền móng CI/CD và observability, tách một năng lực ít phụ thuộc trước, đo lợi ích, rồi mới mở rộng. Và chỉ tách những phần đáng tách.
:::
:::en
I start with a question: what problem are we trying to solve? If it's slow deployments because teams step on each other, one part needing separate scaling, or fault isolation, microservices may be the answer. If it's messy code, a modular monolith usually solves it far more cheaply, and also validates boundaries before a real split. I'd measure the current state with deployment frequency, lead time and how often incidents spread, set outcome goals, and estimate the real cost in person-months so leadership sees the scale. If we decide to split, I'd propose a strangler fig: build the CI/CD and observability foundation, extract one low-coupling capability first, measure the benefit, then expand. And split only what's worth splitting.
:::

</details>

<details>
<summary>Q2. Distributed monolith là gì và làm sao tránh? / What is a distributed monolith and how do you avoid it?</summary>

:::vi
Đó là hệ thống đã tách thành nhiều service nhưng vẫn gắn chặt như monolith: phải deploy cùng nhau, một thay đổi kéo theo sửa nhiều service, chuỗi gọi đồng bộ dài nên một service chậm làm chậm tất cả, hoặc dùng chung database. Nó có mọi chi phí của hệ thống phân tán mà không có lợi ích deploy độc lập. Để tránh: ranh giới theo bounded context và kiểm chứng bằng phân tích thay đổi cùng nhau trong git và tần suất gọi qua ranh giới; mỗi service sở hữu dữ liệu riêng; ưu tiên giao tiếp bất đồng bộ bằng sự kiện cho các luồng không cần phản hồi ngay; giữ hợp đồng API tương thích ngược để deploy độc lập được; và theo dõi chỉ số "bao nhiêu phần trăm deploy cần phối hợp nhiều service".
:::
:::en
It's a system split into many services that's still coupled like a monolith: services must deploy together, one change requires editing several services, long synchronous call chains mean one slow service slows everything, or they share a database. It has all the costs of a distributed system without the benefit of independent deployment. To avoid it: draw boundaries by bounded context and validate them with git change-coupling analysis and cross-boundary call frequency; give each service its own data; prefer asynchronous events for flows that don't need an immediate response; keep API contracts backward compatible so services deploy independently; and track "what percentage of deployments need multiple services coordinated".
:::

</details>

<details>
<summary>Q3. Hai bảng orders và inventory đang được nhiều module dùng chung. Bạn tách dữ liệu thế nào? / Tables orders and inventory are shared by many modules. How do you split the data?</summary>

:::vi
Trước hết xác định chủ sở hữu duy nhất: orders thuộc service đặt hàng, inventory thuộc service kho. Các module khác đang ghi trực tiếp phải chuyển sang gọi API của chủ sở hữu, việc này có thể làm ngay trong monolith bằng cách đóng gói truy cập bảng sau một module API. Sau đó service mới có database riêng, đồng bộ dữ liệu từ monolith bằng CDC đọc WAL hoặc binlog, chạy đối soát. Khi ổn định thì chuyển quyền ghi sang service mới theo từng nhóm người dùng, giữ đồng bộ ngược và feature flag để quay lại. Luồng đặt hàng trước đây trừ kho trong cùng transaction giờ phải thành saga: đặt giữ hàng, xác nhận hoặc hoàn tác, dùng outbox để không mất sự kiện. Các màn hình cần JOIN hai bảng chuyển sang API composition hoặc read model riêng. Nếu nghiệp vụ thực sự đòi hỏi trừ kho và tạo đơn luôn nhất quán tức thì, tôi sẽ cân nhắc lại liệu hai phần này có nên tách không.
:::
:::en
First establish a single owner: orders belong to the ordering service, inventory to the warehouse service. Other modules writing directly must switch to the owner's API, which can be done inside the monolith by encapsulating table access behind a module API. Then the new service gets its own database, synced from the monolith by CDC reading the WAL or binlog, with reconciliation running. Once stable, move write ownership to the new service segment by segment, keeping reverse sync and a feature flag for rollback. The order flow that used to decrement stock in the same transaction becomes a saga: reserve stock, then confirm or compensate, with an outbox so events aren't lost. Screens that joined the two tables move to API composition or a dedicated read model. If the business truly requires order creation and stock decrement to be instantly consistent, I'd reconsider whether these two should be split at all.
:::

</details>

<details>
<summary>Q4. Bạn chọn service đầu tiên để tách theo tiêu chí nào? / What criteria do you use to choose the first service to extract?</summary>

:::vi
Ba tiêu chí. Một là ít phụ thuộc: ít bảng dùng chung, ít lời gọi qua lại với phần còn lại, để rủi ro thấp. Hai là giá trị rõ ràng: nó đang là nút thắt deploy, cần scale riêng, hay sắp có nhiều tính năng mới, để có kết quả cho thấy với doanh nghiệp. Ba là đủ nhỏ để xong trong vài tháng. Notification, tìm kiếm, xử lý ảnh thường là ứng viên tốt. Ngoài ra service đầu tiên phải được dùng để xây nền móng: pipeline, observability, template, xác thực giữa các service, và để đo chi phí thật của một lần tách, làm cơ sở ước lượng cho các lần sau. Tôi tránh chọn phần lõi như thanh toán hay đặt hàng làm service đầu tiên, vì khi đó team vừa học cách làm microservices vừa chịu rủi ro lớn nhất.
:::
:::en
Three criteria. First, low coupling: few shared tables and few calls back and forth with the rest, for low risk. Second, clear value: it's a deployment bottleneck, needs separate scaling, or is about to get many new features, so there's a visible result for the business. Third, small enough to finish in a few months. Notifications, search and image processing are typical candidates. The first service must also be used to build the foundation: pipelines, observability, templates, service-to-service auth, and to measure the real cost of one extraction as the basis for estimating the rest. I avoid choosing a core part like payments or ordering first, because the team would be learning microservices while carrying the biggest risk.
:::

</details>

<details>
<summary>Q5. Vì sao không dùng dual write để đồng bộ database cũ và mới? CDC khác gì? / Why not use dual writes to sync the old and new databases? How is CDC different?</summary>

:::vi
Dual write là code ứng dụng ghi vào database cũ rồi ghi tiếp vào database mới. Hai lần ghi vào hai hệ thống không thể nguyên tử: process chết giữa chừng, lần ghi thứ hai lỗi mạng, hoặc hai request đồng thời ghi vào hai nơi theo thứ tự ngược nhau, và hai bản dữ liệu lệch nhau mà không ai biết cho tới khi đối soát. CDC thì đọc log giao dịch của chính database nguồn, như WAL của PostgreSQL hay binlog của MySQL, biến mỗi thay đổi đã commit thành sự kiện theo đúng thứ tự commit, rồi phía bên kia áp dụng. Vì log là nguồn sự thật của database, CDC không bỏ sót thay đổi đã commit và không thấy thay đổi bị rollback. Đổi lại có độ trễ, sự kiện ở mức dòng dữ liệu nên thường cần lớp dịch sang sự kiện nghiệp vụ, và thêm một hệ thống phải vận hành. Nếu cần sự kiện nghiệp vụ ngay từ đầu, transactional outbox là lựa chọn thay thế.
:::
:::en
A dual write is application code writing to the old database and then the new one. Two writes to two systems can't be atomic: the process dies in between, the second write fails on the network, or two concurrent requests write to the two places in opposite orders, and the copies diverge with nobody noticing until reconciliation. CDC instead reads the source database's own transaction log, such as PostgreSQL's WAL or MySQL's binlog, turns each committed change into an event in commit order, and the other side applies it. Since the log is the database's source of truth, CDC never misses committed changes and never sees rolled-back ones. The costs are lag, row-level events that usually need translating into business events, and one more system to operate. If you need business events from the start, a transactional outbox is the alternative.
:::

</details>

<details>
<summary>Q6. Sau 18 tháng chuyển đổi, làm sao bạn biết nó đang thành công và khi nào nên dừng? / After 18 months of migration, how do you know it's succeeding and when to stop?</summary>

:::vi
Tôi so với các mục tiêu kết quả đã đặt từ đầu, không phải số service đã tách. Các câu hỏi: tần suất deploy của từng team có tăng không, lead time có giảm không, tỷ lệ thay đổi gây lỗi và thời gian khôi phục có tốt lên không, sự cố ở một phần có còn lan sang phần khác không. Tôi cũng theo dõi tín hiệu xấu: tỷ lệ deploy cần phối hợp nhiều service tăng, độ trễ p99 của các luồng chính tăng vì chuỗi gọi dài, chi phí hạ tầng và số giờ trực tăng nhanh hơn lợi ích. Nên dừng khi những năng lực gây đau nhất đã được tách và chỉ số đã đạt, còn các năng lực còn lại có lợi ích cận biên thấp hơn chi phí ước lượng. Khi đó phần còn lại giữ trong monolith đã module hóa, và điều đó là một kết quả tốt chứ không phải thất bại.
:::
:::en
I compare against the outcome goals set at the start, not the number of services extracted. The questions: has each team's deployment frequency risen, has lead time fallen, have change failure rate and time to restore improved, do incidents in one part still spread to others. I also watch for bad signals: a rising share of deployments needing multi-service coordination, p99 latency of key flows growing because of long call chains, infrastructure cost and on-call hours growing faster than the benefit. It's time to stop when the most painful capabilities have been extracted and the metrics are met, while the remaining capabilities offer less marginal benefit than their estimated cost. The rest stays in a modularized monolith, and that's a good outcome, not a failure.
:::

</details>

:::vi
## 8. Tóm tắt

- Microservices là đánh đổi: deploy và scale độc lập, đổi lấy độ phức tạp phân tán. Tách vì vấn đề cụ thể, thường là nút thắt tổ chức.
- Modular monolith là lựa chọn trung gian mạnh và là bước kiểm chứng ranh giới nếu sau này cần tách.
- Ranh giới theo năng lực nghiệp vụ và bounded context, kiểm chứng bằng phân tích thay đổi cùng nhau và tần suất gọi, khớp với ranh giới team.
- Strangler fig thay big bang: lớp định tuyến chia traffic theo hash ổn định, mỗi bước có cổng đo được và đường quay lại rẻ, cuối cùng xóa code cũ.
- Tách dữ liệu là phần khó nhất: không dual write, dùng CDC hoặc outbox; chuyển quyền ghi qua từng pha, giữ đồng bộ ngược đủ lâu; thay JOIN và transaction bằng API composition, read model, saga.
- Xây nền móng trước, đặt mục tiêu theo kết quả, ước lượng chi phí thật, không đóng băng tính năng, và chỉ tách những gì đáng tách.
:::
:::en
## 8. Summary

- Microservices are a trade-off: independent deployment and scaling in exchange for distributed complexity. Split to solve a concrete problem, usually an organizational bottleneck.
- A modular monolith is a strong middle ground and a way to validate boundaries before any later split.
- Draw boundaries by business capability and bounded context, validate them with change-coupling analysis and call frequency, and match them to team boundaries.
- Strangler fig over big bang: a routing layer splits traffic by stable hash, every step has a measurable gate and a cheap rollback, and the old code is finally deleted.
- Splitting data is the hardest part: no dual writes, use CDC or an outbox; move write ownership in phases and keep reverse sync long enough; replace JOINs and transactions with API composition, read models and sagas.
- Build the foundation first, set outcome goals, estimate real costs, don't freeze features, and split only what's worth splitting.
:::
