---
title_vi: Chọn công nghệ và lộ trình nâng cấp
title_en: Choosing technology and upgrade roadmaps
summary_vi: "Ở cấp Lead, câu hỏi không còn là \"React hay Vue tốt hơn\" mà là \"công nghệ nào phù hợp với đội, sản phẩm và 3 năm tới, và làm sao giữ nó luôn được cập nhật\". Bài này mổ xẻ cách phân loại quyết định theo khả năng đảo ngược, khung chấm điểm có trọng số và cách kiểm tra độ nhạy, quy trình RFC, PoC, ADR từng bước, vòng đời công nghệ trên tech radar, vì sao chi phí nâng cấp tăng theo cấp số, và playbook nâng cấp major không làm đứng sản phẩm."
summary_en: "At lead level the question is no longer \"is React better than Vue\" but \"which technology fits our team, product and the next three years, and how do we keep it current\". This article takes apart classifying decisions by reversibility, weighted scoring and sensitivity checks, the RFC, PoC and ADR process step by step, the technology lifecycle on a tech radar, why upgrade cost compounds, and a playbook for major upgrades that doesn't stall the product."
tags: leadership, strategy, frontend, architecture, tech-debt, lead, interview
---

:::vi
## 1. Vấn đề: quyết định công nghệ là quyết định kinh doanh

Một lựa chọn công nghệ frontend sai hiếm khi làm sản phẩm chết ngay. Nó gây hại chậm rãi: tuyển người khó hơn, mỗi tính năng tốn thêm vài ngày, thư viện ngừng được bảo trì, bản nâng cấp bị hoãn mãi rồi trở thành dự án "viết lại" tốn cả năm. Ngược lại, chạy theo công nghệ mới mỗi năm cũng tốn kém: đội liên tục học lại, codebase có ba cách làm cùng một việc, và không ai thật sự giỏi cách nào.

Ở cấp Lead, bạn chịu trách nhiệm về **hệ quả dài hạn** của các lựa chọn này. Có hai việc tách biệt nhưng liên quan chặt:

1. **Chọn công nghệ** bằng một quy trình minh bạch, với tiêu chí phù hợp bối cảnh, không dựa trên sở thích cá nhân hay độ hot trên mạng.
2. **Giữ công nghệ hiện có khỏe mạnh**: nâng cấp đều đặn, loại bỏ dần thứ lỗi thời, để không bao giờ phải "viết lại từ đầu".

Điểm chung của hai việc: cả hai đều là **quản lý rủi ro theo thời gian**. Một quyết định tốt hôm nay có thể thành gánh nặng sau ba năm nếu không ai chăm sóc nó. Bài này đi từ cách phân loại quyết định, qua cách đánh giá và quy trình, tới cơ chế nâng cấp. Chiến lược kỹ thuật và tech debt nói chung xem [Chiến lược kỹ thuật và tech debt](#/cs-foundations/lead/tech-strategy); cách ghi lại quyết định xem [Architecture Decision Records](#/cs-foundations/lead/adr).
:::
:::en
## 1. The problem: technology choices are business decisions

A wrong frontend technology choice rarely kills a product overnight. It hurts slowly: hiring gets harder, every feature costs a few extra days, libraries stop being maintained, upgrades get postponed until they become a year-long "rewrite" project. Conversely, chasing new technology every year is expensive too: the team keeps relearning, the codebase ends up with three ways of doing the same thing, and nobody is really good at any of them.

At lead level you own the **long-term consequences** of these choices. There are two separate but tightly linked jobs:

1. **Choose technology** through a transparent process with criteria that fit the context, not personal taste or online hype.
2. **Keep existing technology healthy**: upgrade regularly and retire obsolete things gradually, so you never have to "rewrite from scratch".

What they have in common: both are **risk management over time**. A good decision today can become a burden three years later if nobody looks after it. This article goes from classifying decisions, through evaluation and process, to upgrade mechanics. For technical strategy and tech debt in general see [Technical strategy and tech debt](#/cs-foundations/lead/tech-strategy); for recording decisions see [Architecture Decision Records](#/cs-foundations/lead/adr).
:::

:::vi
## 2. Bước đầu tiên: phân loại quyết định trước khi đánh giá

Sai lầm phổ biến nhất không phải là chọn sai công nghệ, mà là **dùng sai mức quy trình**. Chọn framework UI chỉ qua một cuộc họp, nhưng lại bắt viết RFC để thêm một thư viện định dạng ngày. Vì vậy trước khi đánh giá bất kỳ lựa chọn nào, hãy phân loại quyết định theo hai trục:

**Trục 1: khả năng đảo ngược.** Nếu sau sáu tháng thấy sai, đổi lại tốn bao nhiêu? Cách ước lượng cụ thể: đếm xem công nghệ đó **lan vào bao nhiêu file**. Thư viện ngày tháng bọc sau một module `formatDate` chỉ chạm vào một file; đổi thư viện là sửa một file. Framework UI thì có mặt trong mọi component; đổi nó gần như viết lại. Mô hình state toàn app, meta-framework (quyết định routing, data loading, cách deploy), ngôn ngữ (JS hay TypeScript) cũng thuộc nhóm khó đảo ngược.

**Trục 2: phạm vi ảnh hưởng (blast radius).** Quyết định chỉ ảnh hưởng một team, hay ảnh hưởng nhiều team, design system dùng chung, hạ tầng deploy, khả năng luân chuyển người?

Kết hợp hai trục cho ra bốn ô, mỗi ô một mức quy trình:

1. **Dễ đảo ngược, một team**: team tự quyết trong ngày. Chỉ cần nằm trong danh sách được phép của radar, qua kiểm tra license và bảo mật.
2. **Dễ đảo ngược, nhiều team**: một đề xuất ngắn trong kênh chung, vài ngày góp ý. Thường là thư viện dùng chung mà các team cần thống nhất để chia sẻ code.
3. **Khó đảo ngược, một team**: cần PoC và ADR của team, Lead review. Ví dụ một team chọn thư viện canvas cho một sản phẩm lớn.
4. **Khó đảo ngược, nhiều team**: quy trình đầy đủ: RFC, PoC có giới hạn thời gian, thu thập ý kiến, ADR, kế hoạch thí điểm.

Một mẹo quan trọng: **có thể chủ động biến quyết định khó đảo ngược thành dễ đảo ngược** bằng một lớp bọc (adapter). Gọi API qua một module `apiClient` thay vì gọi thẳng thư viện HTTP khắp nơi; dùng analytics qua một hàm `track()` thay vì gọi SDK của nhà cung cấp trực tiếp. Lớp bọc tốn một chút công sức ban đầu, nhưng hạ quyết định từ ô 4 xuống ô 2.
:::
:::en
## 2. Step one: classify the decision before evaluating it

The most common mistake isn't picking the wrong technology, it's **applying the wrong amount of process**. The UI framework gets chosen in one meeting, while adding a date-formatting library requires an RFC. So before evaluating any option, classify the decision on two axes:

**Axis 1: reversibility.** If it turns out wrong in six months, how much does it cost to undo? A concrete way to estimate: count **how many files the technology spreads into**. A date library wrapped behind a `formatDate` module touches one file; swapping the library means editing one file. The UI framework is in every component; swapping it is nearly a rewrite. The app-wide state model, the meta-framework (which decides routing, data loading and deployment) and the language (JS or TypeScript) are also hard to reverse.

**Axis 2: blast radius.** Does the decision affect one team, or many teams, the shared design system, deployment infrastructure, the ability to move people between teams?

Combining the axes gives four cells, each with its own level of process:

1. **Reversible, one team**: the team decides the same day. It only needs to be allowed by the radar and pass license and security checks.
2. **Reversible, many teams**: a short proposal in a shared channel, a few days of comments. Usually a shared library teams need to agree on so they can share code.
3. **Hard to reverse, one team**: a PoC and a team ADR, reviewed by the lead. For example a team picking a canvas library for a large product.
4. **Hard to reverse, many teams**: the full process: RFC, time-boxed PoC, stakeholder input, ADR, pilot plan.

An important trick: **you can deliberately turn a hard-to-reverse decision into a reversible one** with a wrapper (adapter). Call APIs through an `apiClient` module instead of calling the HTTP library everywhere; send analytics through a `track()` function instead of calling the vendor SDK directly. The wrapper costs a little effort up front, but moves the decision from cell 4 down to cell 2.
:::

:::vi
Sơ đồ dưới đây là cách định tuyến một đề xuất công nghệ vào đúng mức quy trình. Câu hỏi "có bọc được không" được đặt trước, vì nó thường rẻ hơn cả quy trình đầy đủ.
:::
:::en
The diagram below routes a technology proposal to the right level of process. The "can we wrap it" question comes first, because it's often cheaper than running the full process.
:::

```mermaid
flowchart TD
    A["New technology proposal"] --> B{"Spreads into many files?"}
    B -- "Yes" --> C{"Can a thin wrapper contain it?"}
    C -- "Yes" --> D["Wrap it, treat as reversible"]
    C -- "No" --> E{"Affects several teams?"}
    B -- "No" --> D
    D --> F{"Affects several teams?"}
    F -- "No" --> G["Team decides, radar and license check"]
    F -- "Yes" --> H["Short proposal, few days of comments"]
    E -- "No" --> I["Team PoC and ADR, lead reviews"]
    E -- "Yes" --> J["Full process: RFC, PoC, input, ADR, pilot"]
```

:::vi
## 3. Khung tiêu chí: đánh giá cái gì

Bắt đầu bằng **vấn đề**, không bằng giải pháp. "Trang sản phẩm cần được search engine index tốt và LCP dưới ngưỡng trên mobile tầm trung" là một vấn đề; "chúng ta nên dùng framework X" là một giải pháp đang đi tìm vấn đề. Viết vấn đề ra trước giúp loại ngay những lựa chọn không giải quyết nó, và giúp phát hiện khi lựa chọn "không làm gì" đã đủ tốt.

Các nhóm tiêu chí thường dùng cho frontend:

**Phù hợp với vấn đề.** Mô hình render (CSR, SSR, SSG, xem [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)), hiệu năng trên thiết bị mục tiêu, accessibility, i18n. Tích hợp với hệ thống hiện có: backend, auth, design system, hạ tầng deploy.

**Con người.** Kỹ năng hiện tại của đội và chi phí học. Thị trường tuyển dụng ở nơi công ty tuyển. Trải nghiệm phát triển: tooling, type safety, tốc độ phản hồi khi dev.

**Rủi ro và bền vững.** Độ trưởng thành và hệ sinh thái. Ai đứng sau và mô hình tài chính: công ty lớn, quỹ, cộng đồng tình nguyện; có lock-in vào một nhà cung cấp không. Chính sách phát hành: tần suất major, có hướng dẫn migration và codemod không, lịch sử breaking change. License và tốc độ vá lỗ hổng.

**Chi phí tổng thể.** Chi phí chuyển đổi, chi phí vận hành (SSR cần server hoặc edge runtime, khác với static hosting trên CDN), chi phí bảo trì dài hạn.

Vì sao "con người" thường nặng ký hơn dân kỹ thuật nghĩ? Vì chi phí lớn nhất của một codebase là **thời gian của người đọc và sửa nó**. Một framework nhanh hơn một chút nhưng chỉ hai người trong đội hiểu sâu sẽ tạo ra nút thắt: mọi bug khó đều đợi hai người đó, và khi họ nghỉ việc thì kiến thức đi theo.
:::
:::en
## 3. The criteria framework: what to evaluate

Start from the **problem**, not the solution. "Product pages need to be indexed well by search engines and keep LCP under the threshold on mid-range phones" is a problem; "we should use framework X" is a solution looking for a problem. Writing the problem down first eliminates options that don't solve it, and reveals when "do nothing" is already good enough.

Common criteria groups for frontend:

**Fit for the problem.** Rendering model (CSR, SSR, SSG, see [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)), performance on target devices, accessibility, i18n. Integration with what exists: backend, auth, design system, deployment infrastructure.

**People.** The team's current skills and learning cost. The hiring market where the company recruits. Developer experience: tooling, type safety, feedback speed during development.

**Risk and sustainability.** Maturity and ecosystem. Who's behind it and how it's funded: a large company, a foundation, volunteers; is there lock-in to a single vendor? Release policy: major release frequency, migration guides and codemods, history of breaking changes. License and speed of vulnerability fixes.

**Total cost.** Migration cost, operating cost (SSR needs servers or an edge runtime, unlike static hosting on a CDN), long-term maintenance.

Why does "people" usually weigh more than engineers expect? Because the biggest cost of a codebase is **the time of the people reading and changing it**. A slightly faster framework that only two people on the team understand deeply creates a bottleneck: every hard bug waits for those two, and when they leave, the knowledge leaves with them.
:::

:::vi
## 4. Chấm điểm có trọng số và kiểm tra độ nhạy

Bảng chấm điểm có trọng số biến một cuộc tranh luận cảm tính thành các con số có thể bàn bạc. Cách làm từng bước:

1. **Thống nhất danh sách tiêu chí** với những người bị ảnh hưởng, *trước* khi ai đó nói tên một framework. Nếu làm sau, mỗi người sẽ chọn tiêu chí có lợi cho lựa chọn mình thích.
2. **Gán trọng số 1 đến 5** cho từng tiêu chí, dựa trên vấn đề đã viết ở trên.
3. **Chấm điểm 1 đến 5** cho từng lựa chọn, mỗi điểm kèm một câu bằng chứng (kết quả PoC, số liệu, tài liệu), không chấm theo cảm giác.
4. **Nhân và cộng**: tổng có trọng số = tổng của (trọng số × điểm).
5. **Kiểm tra độ nhạy**: thay đổi trọng số của tiêu chí gây tranh cãi nhất và xem người thắng có đổi không.

Với bảng dưới đây, lựa chọn A được 5×4 + 4×5 + 3×5 + 4×5 + 3×3 + 3×3 = 93; lựa chọn B được 5×5 + 4×2 + 3×3 + 4×3 + 3×4 + 3×4 = 78.
:::
:::en
## 4. Weighted scoring and sensitivity checks

A weighted scoring table turns an emotional debate into numbers people can discuss. Step by step:

1. **Agree on the list of criteria** with the people affected, *before* anyone names a framework. Done afterwards, everyone picks criteria that favor the option they already like.
2. **Assign a weight from 1 to 5** to each criterion, based on the problem written above.
3. **Score each option from 1 to 5**, each score with one sentence of evidence (PoC results, data, documentation), not gut feeling.
4. **Multiply and sum**: the weighted total = the sum of (weight × score).
5. **Run a sensitivity check**: change the weight of the most disputed criterion and see whether the winner changes.

For the table below, option A gets 5×4 + 4×5 + 3×5 + 4×5 + 3×3 + 3×3 = 93; option B gets 5×5 + 4×2 + 3×3 + 4×3 + 3×4 + 3×4 = 78.
:::

| Tiêu chí / Criterion | Trọng số / Weight | Lựa chọn A / Option A | Lựa chọn B / Option B |
|---|---|---|---|
| Đáp ứng yêu cầu SSR và SEO / Meets SSR and SEO needs | 5 | 4 | 5 |
| Kỹ năng đội hiện tại / Current team skills | 4 | 5 | 2 |
| Tuyển dụng / Hiring market | 3 | 5 | 3 |
| Độ trưởng thành, hệ sinh thái / Maturity, ecosystem | 4 | 5 | 3 |
| Chi phí vận hành / Operating cost | 3 | 3 | 4 |
| Khả năng đảo ngược, lock-in / Reversibility, lock-in | 3 | 3 | 4 |
| **Tổng có trọng số / Weighted total** | | **93** | **78** |

:::vi
Kiểm tra độ nhạy trên ví dụ này. Giả sử người ủng hộ B cho rằng "kỹ năng hiện tại" không quan trọng vì đội sẽ học được. Hạ trọng số của nó từ 4 xuống 1:

| Kịch bản | Tổng A | Tổng B | Người thắng |
|---|---|---|---|
| Trọng số gốc | 93 | 78 | A |
| "Kỹ năng hiện tại" từ 4 xuống 1 | 93 − 15 = 78 | 78 − 6 = 72 | A |
| Thêm: "SSR và SEO" từ 5 lên 8 | 78 + 12 = 90 | 72 + 15 = 87 | A, sát nút |

Kết luận đọc từ bảng: A thắng ngay cả khi đổi trọng số theo hướng có lợi cho B, nên quyết định **bền vững**. Nếu người thắng đổi chỉ khi thay một trọng số nhỏ, quyết định **mong manh**: lúc đó cần thêm dữ liệu (một PoC sâu hơn ở đúng tiêu chí đó) thay vì tranh luận tiếp.

Bảng này **không phải để máy móc chọn người thắng**. Giá trị thật của nó: buộc nhóm thống nhất tiêu chí trước khi tranh luận giải pháp, và làm lý do lựa chọn minh bạch với người đến sau. Nếu kết quả trái với trực giác của cả nhóm, đó là tín hiệu **có tiêu chí bị thiếu**: hãy hỏi "điều gì khiến chúng ta vẫn thấy B tốt hơn?" và thêm nó vào bảng một cách công khai.
:::
:::en
A sensitivity check on this example. Suppose B's supporters argue "current skills" don't matter because the team will learn. Drop its weight from 4 to 1:

| Scenario | A total | B total | Winner |
|---|---|---|---|
| Original weights | 93 | 78 | A |
| "Current skills" from 4 to 1 | 93 − 15 = 78 | 78 − 6 = 72 | A |
| Also: "SSR and SEO" from 5 to 8 | 78 + 12 = 90 | 72 + 15 = 87 | A, narrowly |

Reading the table: A wins even when weights move in B's favor, so the decision is **robust**. If the winner flipped after changing one small weight, the decision would be **fragile**: then you need more data (a deeper PoC on exactly that criterion) rather than more debate.

This table **isn't there to mechanically pick a winner**. Its real value: it forces the group to agree on criteria before arguing about solutions, and makes the rationale transparent to whoever comes later. If the result contradicts everyone's intuition, that's a sign **a criterion is missing**: ask "what makes us still feel B is better?" and add it to the table openly.
:::

:::vi
## 5. Quy trình cho quyết định khó đảo ngược, từng bước

Với ô 4 (khó đảo ngược, nhiều team), một quy trình nhẹ nhưng đủ:

1. **Viết RFC ngắn** (hai đến bốn trang): vấn đề, ràng buộc, các lựa chọn (luôn có "không làm gì"), tiêu chí và trọng số, câu hỏi cần PoC trả lời. Ghi rõ **ai là người quyết định** và hạn chót, ngay từ đầu. Không có hai thứ này, RFC sẽ trôi mãi.
2. **PoC có giới hạn thời gian** (ví dụ hai tuần). Làm một **lát cắt thật** của sản phẩm, không phải "hello world": một trang có đăng nhập, gọi API thật, dùng vài component của design system, có form và một danh sách dữ liệu lớn. Những phần khó thật sự (auth, SSR với dữ liệu cá nhân hóa, tích hợp design system) mới là nơi lựa chọn lộ điểm yếu.
3. **Đặt tiêu chí dừng trước khi làm PoC**: ví dụ "JS tải lần đầu của trang sản phẩm không vượt ngân sách hiện tại", "tích hợp auth hiện có trong ba ngày". Đặt trước để tránh việc hợp lý hóa kết quả sau khi đã có cảm tình với lựa chọn.
4. **Thu thập ý kiến** từ những người bị ảnh hưởng: các team frontend, backend, DevOps, security, đôi khi product. Mục tiêu là phát hiện rủi ro, không phải bỏ phiếu. Một câu hỏi hiệu quả: "Điều gì khiến đề xuất này thất bại sau một năm?"
5. **Quyết định và ghi ADR**: bối cảnh, quyết định, các lựa chọn bị loại kèm lý do, hệ quả chấp nhận, và **điều kiện để xem xét lại** (ví dụ "nếu framework ngừng phát hành bản vá bảo mật" hoặc "nếu chi phí hosting SSR vượt mức X").
6. **Thí điểm**: một team, một khu vực sản phẩm, một quý. Có mốc đánh giá với số liệu thật (lỗi production, Web Vitals, tốc độ giao tính năng, phản hồi của dev).
7. **Mở rộng hoặc rút lui**: nếu thí điểm đạt, cập nhật radar sang Adopt và viết golden path. Nếu không, rút lui là một kết quả hợp lệ, không phải thất bại; ADR được cập nhật với bài học.

Sơ đồ tuần tự dưới đây cho thấy ai làm gì theo thời gian. Lưu ý vòng phản hồi: PoC có thể khiến RFC phải sửa, và đó là điều tốt.
:::
:::en
## 5. The process for hard-to-reverse decisions, step by step

For cell 4 (hard to reverse, many teams), a lightweight but sufficient process:

1. **Write a short RFC** (two to four pages): the problem, constraints, options (always including "do nothing"), criteria and weights, and the questions the PoC must answer. State **who decides** and the deadline, from the start. Without those two things, RFCs drift forever.
2. **A time-boxed PoC** (say two weeks). Build a **real slice** of the product, not "hello world": a page with login, real API calls, a few design-system components, a form and a large data list. The genuinely hard parts (auth, SSR with personalized data, design-system integration) are where an option shows its weaknesses.
3. **Set exit criteria before starting the PoC**: e.g. "initial JS for the product page stays within the current budget", "integrate the existing auth in three days". Setting them first prevents rationalizing the results after you've grown fond of an option.
4. **Gather input** from the people affected: frontend teams, backend, DevOps, security, sometimes product. The goal is to surface risks, not to vote. An effective question: "What would make this proposal fail a year from now?"
5. **Decide and write an ADR**: context, decision, rejected options with reasons, accepted consequences, and **conditions for revisiting** (e.g. "if the framework stops shipping security patches" or "if SSR hosting cost exceeds X").
6. **Pilot**: one team, one product area, one quarter. Review checkpoints with real data (production errors, Web Vitals, feature delivery speed, developer feedback).
7. **Expand or withdraw**: if the pilot succeeds, move it to Adopt on the radar and write the golden path. If not, withdrawing is a valid outcome, not a failure; the ADR gets updated with the lessons.

The sequence diagram below shows who does what over time. Note the feedback loop: the PoC may force the RFC to change, and that's a good thing.
:::

```mermaid
sequenceDiagram
    participant P as Proposer
    participant L as Frontend lead
    participant T as Affected teams
    participant D as Pilot team
    P->>L: RFC with problem, options, criteria
    L->>P: confirm decider, deadline, PoC questions
    P->>P: time-boxed PoC on a real slice
    P->>L: PoC results vs exit criteria
    L->>T: share RFC and results for comments
    T-->>L: risks and concerns
    L->>P: revise RFC if needed
    L->>L: decide and write ADR
    L->>D: start pilot with review checkpoints
    D-->>L: data after one quarter
    L->>T: adopt and publish golden path, or withdraw
```

:::vi
## 6. Tech radar và vòng đời của một công nghệ

**Tech radar** truyền đạt trạng thái công nghệ trong tổ chức. Mô hình phổ biến (do Thoughtworks phổ biến) có bốn vòng: **Adopt** (chuẩn mặc định cho việc mới), **Trial** (đang dùng thử ở dự án thật có kiểm soát), **Assess** (đáng tìm hiểu, chưa dùng production), **Hold** (không dùng cho việc mới; loại bỏ dần nếu đang dùng).

Radar chỉ hữu ích khi mỗi lần chuyển vòng có **điều kiện rõ ràng**, nếu không nó thành danh sách sở thích. Một bộ điều kiện thực tế:

- **Assess → Trial**: có RFC được chấp thuận, có team thí điểm và người chịu trách nhiệm.
- **Trial → Adopt**: thí điểm đạt tiêu chí đã đặt trước; có tài liệu golden path, template, và ít nhất hai người ngoài team thí điểm đã dùng thành công.
- **Adopt → Hold**: có lựa chọn thay thế đã ở Adopt, hoặc công nghệ có rủi ro (ngừng bảo trì, sắp hết hỗ trợ, lỗ hổng lặp lại).
- **Hold → Retired**: không còn code production nào dùng; xóa khỏi cấu hình dùng chung, thêm quy tắc lint chặn import.

Vì sao Hold quan trọng hơn Adopt? Vì **mỗi công nghệ đang chạy song song là một chi phí cố định**: phải nâng cấp, phải vá bảo mật, dev mới phải học. Tổ chức chỉ thêm vào mà không bao giờ loại ra sẽ có năm thư viện state sau vài năm. Vòng Hold kèm kế hoạch loại bỏ (ai, khi nào, theo chiến lược nào) là cách duy nhất để con số này giảm.

Sơ đồ trạng thái dưới đây tóm tắt vòng đời. Lưu ý mũi tên từ Trial thẳng về Retired: thí điểm thất bại thì rút luôn, không cần đi qua Adopt.
:::
:::en
## 6. The tech radar and a technology's lifecycle

A **tech radar** communicates the status of technologies in the organization. The common model (popularized by Thoughtworks) has four rings: **Adopt** (the default for new work), **Trial** (being tried on a real project under control), **Assess** (worth exploring, not in production yet), **Hold** (don't use for new work; phase out where in use).

A radar is only useful when every ring change has **clear conditions**; otherwise it becomes a list of preferences. A practical set:

- **Assess → Trial**: an approved RFC, a pilot team and an accountable owner.
- **Trial → Adopt**: the pilot met its pre-set criteria; there's golden-path documentation, a template, and at least two people outside the pilot team have used it successfully.
- **Adopt → Hold**: a replacement has reached Adopt, or the technology carries risk (unmaintained, nearing end of support, recurring vulnerabilities).
- **Hold → Retired**: no production code uses it anymore; remove it from shared config and add a lint rule blocking imports.

Why does Hold matter more than Adopt? Because **every technology running in parallel is a fixed cost**: it must be upgraded and patched, and new developers must learn it. An organization that only ever adds and never removes ends up with five state libraries after a few years. A Hold ring with a removal plan (who, when, which strategy) is the only way that number goes down.

The state diagram below summarizes the lifecycle. Note the arrow from Trial straight to Retired: a failed pilot is withdrawn without passing through Adopt.
:::

```mermaid
stateDiagram-v2
    [*] --> Assess: someone proposes it
    Assess --> Trial: RFC approved, pilot owner
    Assess --> [*]: not worth it
    Trial --> Adopt: pilot meets criteria, golden path written
    Trial --> Retired: pilot fails, withdraw
    Adopt --> Hold: replacement adopted or risk found
    Hold --> Retired: no production usage left
    Retired --> [*]
```

:::vi
## 7. Vì sao chi phí nâng cấp tăng theo cấp số

Phần lớn chi phí công nghệ không nằm ở lần chọn ban đầu, mà ở **việc giữ nó cập nhật** trong nhiều năm. Nguyên tắc nổi tiếng "nâng cấp nhỏ và thường xuyên rẻ hơn nâng cấp lớn và hiếm" có cơ chế cụ thể đằng sau, không chỉ là lời khuyên:

1. **Thay đổi chồng lên nhau.** Mỗi bản minor có vài thay đổi. Nhảy ba major cùng lúc nghĩa là hàng chục breaking change xảy ra cùng một lúc; khi test đỏ, bạn không biết lỗi đến từ thay đổi nào.
2. **Ràng buộc peer dependency lan truyền.** Thư viện router bản mới yêu cầu framework bản mới; thư viện form bản mới yêu cầu router bản mới; thư viện test yêu cầu Node bản mới. Một package bị kẹt ở bản cũ sẽ **kéo cả chuỗi** kẹt theo. Từ npm 7, xung đột peer dependency làm cài đặt báo lỗi thay vì chỉ cảnh báo, nên chuỗi kẹt hiện ra rất rõ.
3. **Thông tin migration biến mất dần.** Hướng dẫn migration, câu trả lời trên diễn đàn, codemod thường được viết cho bước nhảy từ bản liền trước. Càng tụt xa, càng ít tài liệu cho đúng bước nhảy của bạn.
4. **Bản vá bảo mật chỉ có ở bản mới.** Khi một lỗ hổng được công bố, bản vá thường chỉ có cho các nhánh còn được hỗ trợ. Lúc đó nâng cấp không còn là lựa chọn mà là việc gấp, làm dưới áp lực.

Hãy xem một dòng thời gian điển hình của một ứng dụng bị bỏ quên:

| Thời điểm | Trạng thái | Chi phí nâng cấp nếu làm lúc này |
|---|---|---|
| Năm 0 | Framework, router, test lib đều ở bản mới nhất | Vài giờ mỗi bản minor, bot tự tạo PR |
| Năm 1 | Chậm một major, team hoãn vì "đang chạy deadline" | Vài ngày: đọc migration guide, chạy codemod |
| Năm 2 | Chậm hai major; thư viện form cũ không hỗ trợ framework mới | Vài tuần: phải thay luôn thư viện form |
| Năm 3 | Bản đang dùng hết hỗ trợ; một lỗ hổng được công bố | Một dự án nhiều tháng, làm gấp, rủi ro cao |

Bài học: chi phí không tăng tuyến tính theo thời gian, mà tăng theo **số lượng ràng buộc bị kẹt cùng nhau**. Vì vậy việc của Lead là giữ tổ chức ở hàng đầu tiên của bảng bằng cơ chế, không bằng ý chí.
:::
:::en
## 7. Why upgrade cost compounds

Most of a technology's cost isn't the initial choice but **keeping it current** for years. The well-known principle "small, frequent upgrades are cheaper than large, rare ones" has a concrete mechanism behind it; it isn't just advice:

1. **Changes stack up.** Each minor release has a few changes. Jumping three majors at once means dozens of breaking changes land together; when tests go red, you can't tell which change caused it.
2. **Peer dependency constraints propagate.** The new router version requires the new framework version; the new form library requires the new router; the test library requires a newer Node. One package stuck on an old version **drags the whole chain** with it. Since npm 7, peer dependency conflicts make installs fail instead of just warning, so the stuck chain becomes very visible.
3. **Migration knowledge fades.** Migration guides, forum answers and codemods are usually written for the jump from the previous version. The further behind you are, the less documentation exists for your exact jump.
4. **Security fixes only land on new versions.** When a vulnerability is disclosed, the fix is usually only released for supported branches. At that point upgrading is no longer optional but urgent, done under pressure.

Here's a typical timeline of a neglected app:

| Time | State | Cost of upgrading at that point |
|---|---|---|
| Year 0 | Framework, router, test library all on latest | Hours per minor release, the bot opens the PRs |
| Year 1 | One major behind, postponed "because of the deadline" | Days: read the migration guide, run codemods |
| Year 2 | Two majors behind; the old form library doesn't support the new framework | Weeks: the form library must be replaced too |
| Year 3 | The version in use is out of support; a vulnerability is disclosed | A multi-month project, rushed, high risk |

The lesson: cost doesn't grow linearly with time, it grows with **the number of constraints stuck together**. So the lead's job is to keep the organization on the first row of that table through mechanisms, not willpower.
:::

:::vi
## 8. Cơ chế nâng cấp đều đặn

Những cơ chế dưới đây biến việc nâng cấp từ "dự án" thành "thói quen":

- **Bot cập nhật dependency** (Renovate, Dependabot): tự tạo PR, gom nhóm package liên quan (ví dụ `react` và `react-dom` phải lên cùng nhau), tự merge bản patch khi CI xanh, đặt lịch để không làm ngập đội. Có thể đặt thời gian chờ sau khi một bản được phát hành (Renovate có `minimumReleaseAge`) để tránh nhận ngay một bản lỗi hoặc bị thu hồi.
- **Test và CI đủ tin cậy** để dám merge. Không có test thì không ai dám nhấn merge cho PR nâng cấp, và bot chỉ tạo ra một danh sách PR bị bỏ rơi.
- **Năng lực bảo trì cố định**: thống nhất với product một tỷ lệ thời gian mỗi sprint hoặc mỗi quý cho nâng cấp và tech debt. Lý do: xin từng lần thì lần nào cũng thua tính năng mới, vì lợi ích của nâng cấp là phòng ngừa, khó thấy.
- **Chính sách phiên bản** viết ra: ví dụ "framework chính ở major mới nhất hoặc liền trước", "Node theo một bản LTS còn được hỗ trợ". Theo dõi lịch hết hỗ trợ của các thành phần quan trọng trên một trang chung.
- **Người sở hữu** cho từng dependency quan trọng (framework, router, build tool, design system), chịu trách nhiệm theo dõi bản phát hành và đề xuất lịch nâng cấp.
:::
:::en
## 8. Mechanisms for steady upgrades

These mechanisms turn upgrading from a "project" into a "habit":

- **Dependency update bots** (Renovate, Dependabot): open PRs automatically, group related packages (e.g. `react` and `react-dom` must move together), auto-merge patches when CI is green, and run on a schedule so they don't flood the team. You can also wait a while after a release (Renovate has `minimumReleaseAge`) to avoid picking up a broken or unpublished release right away.
- **Tests and CI trustworthy enough** to merge with confidence. Without tests nobody dares press merge on an upgrade PR, and the bot just produces a list of abandoned PRs.
- **Fixed maintenance capacity**: agree with product on a share of each sprint or quarter for upgrades and tech debt. Why: asking case by case, the upgrade always loses to a new feature, because its benefit is preventive and hard to see.
- **A written version policy**: e.g. "the main framework on the latest or previous major", "Node on a supported LTS release". Track end-of-support dates for critical components on a shared page.
- **An owner** for each critical dependency (framework, router, build tool, design system), responsible for watching releases and proposing an upgrade schedule.
:::

```json
// renovate.json — steady, low-noise dependency upgrades
{
  "extends": ["config:recommended"],
  "schedule": ["before 9am on monday"],
  "prConcurrentLimit": 5,
  "minimumReleaseAge": "3 days",
  "packageRules": [
    { "matchUpdateTypes": ["patch"], "automerge": true },
    { "matchPackageNames": ["@testing-library/**", "vitest"], "groupName": "test tooling" },
    { "matchPackageNames": ["react", "react-dom", "@types/react", "@types/react-dom"], "groupName": "react" },
    { "matchUpdateTypes": ["major"], "labels": ["major-upgrade"], "automerge": false }
  ]
}
```

:::vi
## 9. Playbook nâng cấp một major lớn

Với bản major lớn của framework hoặc meta-framework, lập kế hoạch như một dự án nhỏ. Thứ tự các bước có lý do, không nên đảo:

1. **Kiểm kê**: đọc hướng dẫn migration, liệt kê breaking change thật sự ảnh hưởng codebase (tìm bằng grep hoặc công cụ, không đoán). Liệt kê các thư viện đi kèm và xem chúng đã hỗ trợ bản mới chưa.
2. **Xử lý cảnh báo deprecation ở bản hiện tại trước.** Nhiều framework cảnh báo trước một major những gì sẽ bị gỡ. Sửa chúng khi vẫn ở bản cũ nghĩa là mỗi thay đổi nhỏ, phát hành riêng, dễ kiểm tra.
3. **Nâng thư viện đi kèm lên bản hỗ trợ cả cũ lẫn mới.** Đây là điểm chặn phổ biến nhất. Nếu một thư viện không có bản như vậy, đó là lúc quyết định thay nó, và việc thay là một dự án riêng.
4. **Chạy codemod chính thức** nếu có, review kết quả như review code người viết.
5. **Nâng cấp trên nhánh sống ngắn**, hoặc tốt hơn là các bước tương thích ngược ngay trên main. Nhánh sống hàng tháng sẽ xung đột liên tục với code mới của các team khác.
6. **Phát hành dần**: canary cho một phần nhỏ người dùng hoặc một vài route trước, theo dõi tỷ lệ lỗi và Web Vitals (xem [Giám sát lỗi và hiệu năng thực tế](#/frontend/senior/frontend-observability)), có đường lui rõ ràng.

Ví dụ một lộ trình thực tế cho ứng dụng chậm hai major, mỗi giai đoạn đều phát hành được:

| Giai đoạn | Việc chính | Phát hành? | Đường lui |
|---|---|---|---|
| 1 | Sửa toàn bộ cảnh báo deprecation ở bản hiện tại | Có, nhiều PR nhỏ | Revert từng PR |
| 2 | Thay thư viện form không còn bảo trì | Có, theo từng màn hình | Màn hình cũ vẫn chạy thư viện cũ |
| 3 | Lên major kế tiếp, chạy codemod | Có, canary | Deploy lại bản trước |
| 4 | Lặp lại 1 đến 3 cho major mới nhất | Có, canary | Deploy lại bản trước |
| 5 | Bật Renovate cho mọi package, đặt chính sách phiên bản | Không áp dụng | Không áp dụng |

Giai đoạn 5 hay bị quên nhưng quan trọng nhất: nếu không có nó, hai năm sau bạn lại đứng đúng chỗ này.
:::
:::en
## 9. A playbook for a big major upgrade

For a big major of the framework or meta-framework, plan it like a small project. The order of the steps has reasons; don't shuffle it:

1. **Inventory**: read the migration guide and list the breaking changes that actually affect your codebase (find them with grep or tooling, don't guess). List the companion libraries and check whether they support the new version yet.
2. **Fix deprecation warnings on the current version first.** Many frameworks warn a major ahead about what will be removed. Fixing them while still on the old version means each change is small, shipped separately and easy to verify.
3. **Upgrade companion libraries to versions that support both old and new.** This is the most common blocker. If a library has no such version, that's when you decide to replace it, and replacing it is a separate project.
4. **Run official codemods** where available, and review their output like human-written code.
5. **Upgrade on a short-lived branch**, or better, in backward-compatible steps directly on main. A branch that lives for months conflicts constantly with other teams' new code.
6. **Roll out gradually**: canary to a small share of users or a few routes first, watching error rates and Web Vitals (see [Error and real-user monitoring](#/frontend/senior/frontend-observability)), with a clear way back.

A realistic roadmap for an app two majors behind, every phase shippable:

| Phase | Main work | Shipped? | Rollback |
|---|---|---|---|
| 1 | Fix every deprecation warning on the current version | Yes, many small PRs | Revert individual PRs |
| 2 | Replace the unmaintained form library | Yes, screen by screen | Old screens keep the old library |
| 3 | Move to the next major, run codemods | Yes, canary | Redeploy the previous build |
| 4 | Repeat 1 to 3 for the latest major | Yes, canary | Redeploy the previous build |
| 5 | Enable Renovate for every package, set a version policy | N/A | N/A |

Phase 5 is often forgotten but matters most: without it, two years later you're standing in exactly the same place.
:::

:::vi
Sơ đồ dưới đây là vòng lặp của mỗi giai đoạn. Điểm mấu chốt là nhánh "lỗi tăng": mỗi bước đủ nhỏ để quay lui rẻ, nên đội dám tiến lên.
:::
:::en
The diagram below is the loop each phase runs through. The key is the "errors rise" branch: each step is small enough that rolling back is cheap, so the team dares to move forward.
:::

```mermaid
flowchart TD
    A["Inventory breaking changes and blockers"] --> B["Fix deprecations on current version"]
    B --> C["Upgrade companion libraries"]
    C --> D["Bump major and run codemods"]
    D --> E{"CI green?"}
    E -- "No" --> D
    E -- "Yes" --> F["Canary release"]
    F --> G{"Errors or Web Vitals worse?"}
    G -- "Yes" --> H["Roll back, investigate"]
    H --> D
    G -- "No" --> I["Full rollout"]
    I --> J["Turn on bot and version policy"]
```

:::vi
## 10. Truyền đạt với stakeholder

Đừng nói "cần nâng cấp vì version cũ". Với người không làm kỹ thuật, câu đó nghe như "chúng tôi muốn thời gian để làm việc chúng tôi thích". Hãy dịch sang ngôn ngữ của họ: **rủi ro, chi phí, cơ hội**. Một bản trình bày một trang hiệu quả thường có bốn phần:

1. **Rủi ro cụ thể, có ngày tháng**: "Bản framework đang dùng hết hỗ trợ bảo mật vào tháng X. Sau ngày đó, lỗ hổng mới sẽ không được vá."
2. **Chi phí đang trả âm thầm**: "Mỗi tính năng có form tốn thêm khoảng hai ngày vì workaround cho thư viện cũ; quý trước có N tính năng như vậy." Dùng số liệu thật của đội, đừng ước chừng cho đẹp.
3. **Cơ hội bị chặn**: tính năng sản phẩm đang muốn làm nhưng cần bản mới (ví dụ một cơ chế render hoặc thư viện chỉ hỗ trợ bản mới).
4. **Đề xuất có giới hạn**: bao nhiêu người, bao nhiêu sprint, chia giai đoạn nào, mỗi giai đoạn giao được gì, và cơ chế để không phải xin lại lần nữa.

Một nguyên tắc nữa: **so sánh với chi phí của việc chờ**, không phải với số không. Lựa chọn thật không phải "nâng cấp hay không tốn gì", mà là "nâng cấp bây giờ với chi phí X, hay nâng cấp sau một năm với chi phí lớn hơn nhiều và dưới áp lực".
:::
:::en
## 10. Communicating with stakeholders

Don't say "we need to upgrade because the version is old". To non-engineers that sounds like "we want time to do what we enjoy". Translate into their language: **risk, cost, opportunity**. An effective one-page brief usually has four parts:

1. **A specific, dated risk**: "The framework version we use loses security support in month X. After that, new vulnerabilities won't be patched."
2. **The cost being paid silently**: "Every feature with a form costs about two extra days because of workarounds for the old library; last quarter there were N such features." Use the team's real numbers, don't round them to look good.
3. **Blocked opportunities**: product features you want that need the new version (e.g. a rendering mechanism or library that only supports the new version).
4. **A bounded proposal**: how many people, how many sprints, which phases, what each phase delivers, and the mechanism that avoids asking again.

One more principle: **compare against the cost of waiting**, not against zero. The real choice isn't "upgrade or pay nothing", it's "upgrade now at cost X, or upgrade in a year at a much higher cost and under pressure".
:::

:::vi
## 11. Tình huống thực tế

**Tình huống A: một team muốn dùng framework mới cho dự án tiếp theo.** Đừng cấm ngay, cũng đừng đồng ý ngay. Phân loại trước: framework là quyết định khó đảo ngược, và nếu dự án sẽ dùng design system chung thì ảnh hưởng nhiều team, tức là ô 4. Hỏi: vấn đề nào framework hiện tại không giải quyết được? Ai bảo trì sau khi người đề xuất chuyển đi? Design system chung có chạy được trên framework mới không, hay phải làm bản thứ hai? Nếu lợi ích thật, đưa vào Trial với phạm vi giới hạn và tiêu chí đánh giá sau một quý.

**Tình huống B: ứng dụng chính ở bản framework đã hết hỗ trợ.** Kiểm kê điểm chặn (thư viện không tương thích, API bị gỡ), ước lượng theo từng nhóm, đề xuất lộ trình nhiều giai đoạn như bảng ở phần 9, mỗi giai đoạn phát hành được. Trình bày với lãnh đạo bằng rủi ro bảo mật và chi phí cơ hội. Nếu khoảng cách quá lớn đến mức nâng cấp tại chỗ không khả thi, cân nhắc chiến lược chuyển đổi dần như ở [Chuyển đổi hệ thống legacy](#/frontend/lead/legacy-migration).

**Tình huống C: mỗi team một bộ công cụ** (ba thư viện state, hai thư viện test). Không ép thống nhất toàn bộ ngay, vì chuyển đổi code đang chạy tốt mà không có lý do kinh doanh là chi phí thuần. Chọn chuẩn cho dự án mới qua radar, đưa các lựa chọn còn lại vào Hold, thêm quy tắc lint cảnh báo khi import chúng ở code mới, và chỉ chuyển đổi khi chạm vào code đó hoặc khi chi phí duy trì song song đã rõ. Phối hợp với [chuẩn hóa code và quy trình nhiều team](#/frontend/lead/frontend-standards).
:::
:::en
## 11. Realistic scenarios

**Scenario A: a team wants a new framework for its next project.** Don't forbid it outright, and don't approve it outright. Classify first: a framework is hard to reverse, and if the project uses the shared design system it affects many teams, so it's cell 4. Ask: what problem can't the current framework solve? Who maintains it after the proposer moves on? Does the shared design system work on the new framework, or would we need a second one? If the benefit is real, put it in Trial with a limited scope and evaluation criteria after one quarter.

**Scenario B: the main app is on an end-of-life framework version.** Inventory the blockers (incompatible libraries, removed APIs), estimate per group, and propose a multi-phase roadmap like the table in section 9, every phase shippable. Present it to leadership in terms of security risk and opportunity cost. If the gap is so large that an in-place upgrade isn't feasible, consider incremental migration as in [Migrating legacy systems](#/frontend/lead/legacy-migration).

**Scenario C: every team has its own toolset** (three state libraries, two test libraries). Don't force full standardization immediately, because migrating working code without a business reason is pure cost. Pick the standard for new projects via the radar, move the others to Hold, add a lint rule that warns when new code imports them, and migrate only when touching that code or when the cost of running both is clear. Coordinate with [code standards and process across teams](#/frontend/lead/frontend-standards).
:::

:::vi
## 12. Lỗi hay gặp

- **Chọn theo độ hot** hoặc theo sở thích của người có tiếng nói lớn nhất, không có tiêu chí viết ra.
- **Chọn tiêu chí sau khi đã có ứng viên yêu thích**, nên bảng chấm điểm chỉ hợp thức hóa một quyết định có sẵn.
- **PoC dạng "hello world"** không chạm tới phần khó thật sự (auth, design system, dữ liệu lớn), và không có tiêu chí dừng đặt trước.
- **Dùng sai mức quy trình**: nặng nề cho thư viện nhỏ, sơ sài cho framework chính.
- **Không ghi lại lý do và điều kiện xem xét lại**: hai năm sau không ai biết vì sao chọn, nên hoặc không dám đổi, hoặc đổi mà lặp lại sai lầm cũ.
- **Chỉ thêm, không bao giờ loại**: radar không có vòng Hold thực sự, số công nghệ song song tăng mãi.
- **Hoãn nâng cấp vô thời hạn**, hoặc nâng cấp kiểu big bang nhiều major trên một nhánh sống hàng tháng.
- **Nói với lãnh đạo bằng ngôn ngữ kỹ thuật** thay vì rủi ro, chi phí và cơ hội.
:::
:::en
## 12. Common mistakes

- **Choosing by hype**, or by the loudest person's preference, without written criteria.
- **Picking criteria after a favorite has emerged**, so the scoring table merely rubber-stamps an existing decision.
- **"Hello world" PoCs** that never touch the hard parts (auth, design system, large data), with no exit criteria set in advance.
- **The wrong amount of process**: heavy for a small library, sketchy for the main framework.
- **Not recording the rationale and revisit conditions**: two years later nobody knows why, so people either don't dare change it or change it and repeat old mistakes.
- **Only adding, never removing**: the radar has no real Hold ring, and the number of parallel technologies grows forever.
- **Postponing upgrades indefinitely**, or big-bang upgrades of several majors on a branch that lives for months.
- **Talking to leadership in technical terms** instead of risk, cost and opportunity.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Bạn chọn framework frontend cho một sản phẩm mới như thế nào? / How do you choose a frontend framework for a new product?</summary>

:::vi
Tôi bắt đầu từ vấn đề sản phẩm viết ra cụ thể: có cần SEO và SSR không, thiết bị và mạng của người dùng, mức độ tương tác, i18n. Tôi thống nhất tiêu chí và trọng số với nhóm **trước** khi bàn tên framework: phù hợp vấn đề, con người (kỹ năng đội, tuyển dụng), rủi ro (độ trưởng thành, ai đứng sau, chính sách nâng cấp, lock-in) và chi phí vận hành. Sau đó làm PoC có giới hạn thời gian trên một lát cắt thật, có auth, design system và dữ liệu lớn, với tiêu chí dừng đặt trước. Tôi chấm điểm có bằng chứng và kiểm tra độ nhạy: nếu đổi trọng số gây tranh cãi mà người thắng vẫn giữ nguyên thì quyết định bền vững. Cuối cùng ghi ADR kèm các lựa chọn bị loại và điều kiện xem xét lại, rồi thí điểm. Thường thì lựa chọn "nhàm chán" mà đội đã giỏi lại thắng, trừ khi có yêu cầu nó không đáp ứng được.
:::
:::en
I start from a concrete written product problem: do we need SEO and SSR, what devices and networks users have, how interactive it is, i18n. I agree on criteria and weights with the group **before** anyone discusses framework names: fit, people (team skills, hiring), risk (maturity, who's behind it, upgrade policy, lock-in) and operating cost. Then a time-boxed PoC on a real slice with auth, the design system and large data, with exit criteria set in advance. I score with evidence and run a sensitivity check: if changing the disputed weights doesn't change the winner, the decision is robust. Finally I write an ADR with rejected options and revisit conditions, then pilot. Often the "boring" choice the team already knows well wins, unless there's a requirement it can't meet.
:::

</details>

<details>
<summary>Q2. Một kỹ sư giỏi trong đội rất muốn chuyển sang một framework mới. Bạn xử lý thế nào? / A strong engineer on your team really wants to move to a new framework. How do you handle it?</summary>

:::vi
Tôi coi đó là năng lượng tích cực cần định hướng, không phải dập tắt. Tôi đề nghị họ viết RFC ngắn: vấn đề hiện tại là gì, framework mới giải quyết thế nào, chi phí chuyển đổi, ảnh hưởng tới design system, các team khác và tuyển dụng. Tôi giúp họ đặt tiêu chí và câu hỏi PoC trước. Nếu lập luận thuyết phục, chúng tôi làm PoC có giới hạn thời gian hoặc thử ở phạm vi nhỏ, ít rủi ro, ở vòng Trial. Nếu không, tôi giải thích lý do dựa trên tiêu chí chứ không phải ý kiến cá nhân, ghi lại để lần sau có điều kiện xem xét lại, và tìm cách khác để họ phát triển, ví dụ dẫn dắt cải tiến hiệu năng hoặc tooling trong stack hiện tại.
:::
:::en
I treat it as positive energy to channel, not to crush. I ask them to write a short RFC: the current problem, how the new framework solves it, migration cost, impact on the design system, other teams and hiring. I help them set criteria and PoC questions up front. If the case is convincing, we run a time-boxed PoC or a small, low-risk trial in the Trial ring. If not, I explain the reasoning against the criteria rather than personal opinion, record it with conditions for revisiting, and find another way for them to grow, such as leading performance or tooling improvements in the current stack.
:::

</details>

<details>
<summary>Q3. Ứng dụng đang chậm hai major so với framework hiện tại. Bạn lập lộ trình và thuyết phục lãnh đạo thế nào? / The app is two majors behind. How do you plan the upgrade and convince leadership?</summary>

:::vi
Tôi kiểm kê trước: breaking change ảnh hưởng tới code, thư viện nào chưa tương thích, mức độ phủ test. Lộ trình đi từng major, mỗi giai đoạn phát hành được: sửa cảnh báo deprecation ở bản hiện tại, nâng hoặc thay thư viện đi kèm, chạy codemod, nâng cấp, phát hành canary có theo dõi lỗi và Web Vitals, có đường lui. Tôi giải thích vì sao không làm big bang: các thay đổi chồng lên nhau sẽ không tìm được nguyên nhân lỗi. Với lãnh đạo, tôi trình bày bằng rủi ro có ngày tháng (hết hỗ trợ bảo mật), chi phí đang trả âm thầm có số liệu, tính năng bị chặn, và so với chi phí của việc chờ thêm một năm. Tôi đề xuất năng lực cụ thể theo giai đoạn, kèm cơ chế như Renovate và tỷ lệ thời gian bảo trì cố định để không lặp lại.
:::
:::en
I inventory first: the breaking changes that affect our code, which libraries aren't compatible yet, and test coverage. The roadmap goes one major at a time, every phase shippable: fix deprecation warnings on the current version, upgrade or replace companion libraries, run codemods, upgrade, canary release watching errors and Web Vitals, with a way back. I explain why not big bang: stacked changes make failures untraceable. To leadership I present a dated risk (end of security support), the silent cost with real numbers, blocked features, and compare against the cost of waiting another year. I propose specific capacity per phase plus mechanisms like Renovate and a fixed maintenance share so it doesn't happen again.
:::

</details>

<details>
<summary>Q4. Khi nào một quyết định công nghệ cần ADR và PoC, khi nào team tự quyết? / When does a technology decision need an ADR and a PoC, and when can a team just decide?</summary>

:::vi
Tôi dùng hai trục: khả năng đảo ngược và phạm vi ảnh hưởng. Ước lượng khả năng đảo ngược bằng cách hỏi công nghệ đó lan vào bao nhiêu file. Dễ đảo ngược và một team, như thư viện định dạng ngày sau một lớp bọc, thì team tự quyết trong ngày, chỉ cần nằm trong radar và qua kiểm tra license, bảo mật. Khó đảo ngược và nhiều team, như framework UI, meta-framework, mô hình state toàn app, build tool, thì cần RFC, PoC, thu thập ý kiến và ADR. Hai ô ở giữa có quy trình vừa phải. Tôi cũng tìm cách hạ mức bằng lớp bọc, ví dụ bọc SDK analytics sau một hàm `track()`. Như vậy tổ chức nhanh ở chỗ không cần thận trọng, và cẩn thận ở chỗ sai một lần rất đắt.
:::
:::en
I use two axes: reversibility and blast radius. I estimate reversibility by asking how many files the technology spreads into. Reversible and one team, like a date library behind a wrapper, is the team's call the same day, as long as it's allowed by the radar and passes license and security checks. Hard to reverse and many teams, like the UI framework, meta-framework, app-wide state model or build tool, needs an RFC, a PoC, stakeholder input and an ADR. The two middle cells get a moderate process. I also look for ways to lower the level with a wrapper, e.g. putting the analytics SDK behind a `track()` function. That keeps the organization fast where caution isn't needed and careful where one mistake is very expensive.
:::

</details>

<details>
<summary>Q5. Tổ chức có ba thư viện state management. Bạn làm gì? / The organization has three state management libraries. What do you do?</summary>

:::vi
Tôi không ép chuyển đổi toàn bộ ngay, vì viết lại code đang chạy tốt không có lý do kinh doanh là chi phí thuần. Trước tiên tôi tìm hiểu vì sao có ba: có thể mỗi thư viện giải quyết một loại state khác nhau (server state, UI state toàn cục), và khi đó chuẩn đúng có thể là "mỗi loại một thư viện" chứ không phải "một thư viện". Sau đó tôi đưa ra chuẩn qua RFC, cập nhật radar: một lựa chọn ở Adopt cho dự án mới, các lựa chọn còn lại ở Hold kèm quy tắc lint cảnh báo ở code mới. Code cũ được chuyển khi chạm vào hoặc khi chi phí duy trì rõ ràng, ví dụ thư viện đó sắp không tương thích với major mới của framework. Tôi theo dõi số chỗ dùng thư viện Hold giảm dần theo quý.
:::
:::en
I don't force a full migration right away, because rewriting working code without a business reason is pure cost. First I find out why there are three: each might handle a different kind of state (server state, global UI state), in which case the right standard may be "one library per kind" rather than "one library". Then I propose the standard through an RFC and update the radar: one option in Adopt for new projects, the others in Hold with a lint rule warning on new code. Old code migrates when touched or when the cost of keeping it is clear, e.g. the library won't be compatible with the framework's next major. I track usages of Hold libraries going down quarter by quarter.
:::

</details>

:::vi
## 14. Tóm tắt

- Quyết định công nghệ là quyết định kinh doanh dài hạn; bắt đầu từ vấn đề viết ra, không từ giải pháp.
- Phân loại theo khả năng đảo ngược và phạm vi ảnh hưởng để chọn đúng mức quy trình; dùng lớp bọc để hạ mức.
- Chốt tiêu chí và trọng số trước khi bàn giải pháp, chấm điểm có bằng chứng, kiểm tra độ nhạy.
- Quyết định khó đảo ngược: RFC có người quyết và hạn chót, PoC trên lát cắt thật với tiêu chí dừng đặt trước, ADR, thí điểm.
- Tech radar cần điều kiện chuyển vòng rõ ràng; vòng Hold kèm kế hoạch loại bỏ quan trọng không kém Adopt.
- Chi phí nâng cấp tăng theo số ràng buộc bị kẹt cùng nhau; giữ đều đặn bằng bot, test, năng lực cố định và chính sách phiên bản.
- Major lớn: deprecation trước, thư viện đi kèm, codemod, canary có đường lui; truyền đạt bằng rủi ro, chi phí, cơ hội.
:::
:::en
## 14. Summary

- Technology choices are long-term business decisions; start from a written problem, not a solution.
- Classify by reversibility and blast radius to pick the right level of process; use wrappers to lower the level.
- Fix criteria and weights before discussing solutions, score with evidence, run a sensitivity check.
- Hard-to-reverse decisions: an RFC with a decider and a deadline, a PoC on a real slice with pre-set exit criteria, an ADR, a pilot.
- A tech radar needs clear ring-change conditions; a Hold ring with a removal plan matters as much as Adopt.
- Upgrade cost grows with the number of constraints stuck together; stay current with bots, tests, fixed capacity and a version policy.
- Big majors: deprecations first, companion libraries, codemods, canary with a way back; communicate in risk, cost and opportunity.
:::
