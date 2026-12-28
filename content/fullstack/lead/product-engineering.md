---
title_vi: "Product engineering: từ ý tưởng đến vận hành"
title_en: "Product engineering: from idea to operations"
summary_vi: "Product engineering là cách làm việc trong đó kỹ sư chịu trách nhiệm về kết quả cho người dùng, không chỉ về code. Bài này đi từng bước qua vòng đời một tính năng với một ví dụ xuyên suốt: biến yêu cầu thành vấn đề, dựng cây chỉ số và chỉ số bảo vệ, cắt phạm vi theo appetite, thiết kế theo rủi ro, giao theo lát cắt dọc, ra mắt qua các cổng có tiêu chí, đọc kết quả không tự lừa mình, và vai trò của Lead ở mỗi bước."
summary_en: "Product engineering is a way of working where engineers own outcomes for users, not just code. This walks step by step through a feature's lifecycle with one running example: turning a request into a problem, building a metric tree with guardrails, scoping by appetite, risk-first design, vertical-slice delivery, launching through gated stages with exit criteria, reading results without fooling yourself, and the lead's role at each step."
tags: leadership, product, process, delivery, fullstack, lead, interview
---

:::vi
## 1. Vấn đề: giao đúng hạn nhưng không ai dùng

Một kịch bản quen thuộc: product viết spec dài, kỹ sư làm đúng từng dòng trong ba tháng, ra mắt đúng hạn, rồi chỉ số không nhúc nhích. Không ai biết vì sao, vì không ai đo trước. Kịch bản khác: tính năng chạy tốt trên staging, ra production thì sập vì không ai nghĩ tới dữ liệu thật, lưu lượng thật, và đêm đó không ai biết phải gọi ai.

Cả hai có chung gốc rễ: **kỹ sư được giao "đầu ra" (output: code, tính năng) chứ không chịu trách nhiệm "kết quả" (outcome: người dùng có nhận được giá trị không, hệ thống có chạy ổn không)**. Khi chỉ chịu trách nhiệm output, quyết định tối ưu của kỹ sư là "làm đúng spec, nhanh nhất có thể". Khi chịu trách nhiệm outcome, câu hỏi đổi thành "cách rẻ nhất để người dùng hết đau là gì, và làm sao biết nó đã hết đau?". Hai câu hỏi đó dẫn tới những quyết định rất khác nhau về phạm vi, kiến trúc và cách ra mắt.

**Product engineering** là cách làm việc trong đó kỹ sư, đặc biệt là kỹ sư fullstack, tham gia toàn bộ vòng đời: hiểu vấn đề của người dùng, góp ý về giải pháp và phạm vi, xây dựng end-to-end, đo lường, vận hành, và quyết định bước tiếp theo dựa trên dữ liệu. Kỹ sư fullstack đặc biệt hợp vai trò này vì tự mang được một ý tưởng từ giao diện đến database, nên vòng phản hồi giữa "ý tưởng" và "thứ chạy được" rất ngắn.

Ở cấp Lead, câu hỏi phỏng vấn thường là: "Kể về một tính năng bạn dẫn dắt từ đầu đến cuối", "Bạn làm gì khi spec không rõ?", "Làm sao biết tính năng thành công?". Bài này đưa ra một khung để trả lời, minh họa bằng một ví dụ xuyên suốt: tính năng **"lưu bộ lọc tìm kiếm" (saved searches)** cho một ứng dụng B2B.
:::
:::en
## 1. The problem: shipped on time, used by nobody

A familiar story: product writes a long spec, engineers build every line of it over three months, it ships on time, and the metrics don't move. Nobody knows why, because nobody measured beforehand. Another: the feature works on staging, collapses in production because nobody considered real data and real traffic, and that night nobody knows whom to call.

Both share a root cause: **engineers are assigned outputs (code, features) rather than owning outcomes (do users get value, does the system run reliably)**. When you only own output, the engineer's optimal move is "build the spec exactly, as fast as possible". When you own the outcome, the question becomes "what's the cheapest way to take the user's pain away, and how will we know it's gone?". Those two questions lead to very different decisions about scope, architecture and launch.

**Product engineering** is a way of working where engineers, especially fullstack engineers, take part in the whole lifecycle: understanding the user's problem, shaping the solution and scope, building end to end, measuring, operating, and deciding the next step from data. Fullstack engineers suit it well because they can carry an idea from the UI to the database themselves, so the loop between "idea" and "something that runs" is very short.

At lead level, interview questions often sound like: "Tell me about a feature you led end to end", "What do you do when the spec is unclear?", "How do you know a feature succeeded?". This article gives a framework for answering, illustrated by one running example: a **saved searches** feature for a B2B app.
:::

:::vi
## 2. Vòng đời một tính năng và các vòng phản hồi

Mô hình gồm sáu giai đoạn. Đây không phải thác nước: mỗi giai đoạn có một **câu hỏi phải trả lời** và một **đầu ra cụ thể**, và có những mũi tên quay ngược khi câu trả lời cho thấy giả định ban đầu sai. Sơ đồ dưới đây vẽ cả các mũi tên quay ngược đó, vì chúng mới là chỗ product engineering khác "làm theo ticket".

1. **Khám phá (discovery)**: vấn đề là gì, của ai, lớn đến đâu? Đầu ra: problem statement có bằng chứng.
2. **Định hình (shaping)**: giải pháp đủ tốt nhỏ nhất là gì, appetite bao nhiêu, cái gì **không** làm? Đầu ra: pitch hoặc brief có chỉ số thành công và non-goals.
3. **Thiết kế kỹ thuật**: xây thế nào, rủi ro ở đâu, đánh đổi gì? Đầu ra: design doc một trang, các spike đã giải quyết rủi ro lớn nhất.
4. **Giao hàng (delivery)**: chia lát cắt dọc, tích hợp liên tục, main luôn phát hành được. Đầu ra: tính năng chạy trên production sau feature flag.
5. **Ra mắt (launch)**: đưa cho người dùng qua từng cổng có tiêu chí. Đầu ra: 100% người dùng, flag được dọn.
6. **Vận hành và học**: hệ thống có ổn không, chỉ số có đạt không? Đầu ra: quyết định tiếp tục, điều chỉnh hay gỡ bỏ.

Vì sao phải có các vòng quay ngược? Vì mỗi giai đoạn sau rẻ hơn để phát hiện sai lầm của giai đoạn trước so với việc sửa sau khi ra mắt. Một spike kỹ thuật cho thấy phần realtime tốn gấp ba nên quay lại cắt phạm vi; một đợt ra mắt 5% làm hỏng chỉ số bảo vệ nên quay lại sửa; buổi đánh giá cho thấy giả thuyết sai nên quay lại khám phá.
:::
:::en
## 2. A feature's lifecycle and its feedback loops

The model has six stages. It isn't a waterfall: each stage has a **question to answer** and a **concrete output**, and there are arrows going backwards when the answer shows an earlier assumption was wrong. The diagram below draws those backward arrows, because they're what separates product engineering from "working through tickets".

1. **Discovery**: what's the problem, whose is it, how big is it? Output: a problem statement backed by evidence.
2. **Shaping**: what's the smallest good-enough solution, what's the appetite, what will we **not** do? Output: a pitch or brief with success metrics and non-goals.
3. **Technical design**: how do we build it, where are the risks, what are we trading off? Output: a one-page design doc, with spikes that retired the biggest risks.
4. **Delivery**: vertical slices, continuous integration, an always-releasable main. Output: the feature running in production behind a flag.
5. **Launch**: put it in users' hands through gates with criteria. Output: 100% of users, flag cleaned up.
6. **Operate and learn**: is the system healthy, did the metrics move? Output: a decision to continue, adjust or remove.

Why the backward loops? Because catching an earlier stage's mistake in a later stage is far cheaper than fixing it after launch. A technical spike shows the realtime part triples the effort, so you go back and cut scope; a 5% rollout breaks a guardrail, so you go back and fix it; the review shows the hypothesis was wrong, so you go back to discovery.
:::

```mermaid
flowchart LR
    D["Discovery: problem + evidence"] --> S["Shaping: appetite, metrics, non-goals"]
    S --> T["Technical design: risks, spikes"]
    T --> V["Delivery: vertical slices behind flag"]
    V --> L["Launch: gated rollout"]
    L --> O["Operate and learn: review"]
    T -- "spike shows cost too high" --> S
    L -- "guardrail breached" --> V
    O -- "hypothesis wrong" --> D
    O -- "worked, iterate" --> S
```

:::vi
## 3. Khám phá: từ "yêu cầu" đến "vấn đề"

Yêu cầu từ khách hàng hay từ sales gần như luôn đến dưới dạng **giải pháp**: "thêm nút xuất Excel", "cho lưu bộ lọc". Việc đầu tiên là dịch ngược về vấn đề. Quy trình thực tế:

1. **Ghi lại yêu cầu nguyên văn và ai yêu cầu.** Một khách hàng lớn hay hai mươi khách hàng nhỏ là hai tình huống khác nhau.
2. **Hỏi "để làm gì" cho tới khi chạm tới một công việc của người dùng.** "Xuất Excel để làm gì?" → "để gửi báo cáo cho sếp" → "sếp cần biết mỗi tuần có bao nhiêu đơn bị trễ". Nhu cầu thật là một con số hằng tuần, có thể giải quyết bằng một email tự động thay vì một file Excel.
3. **Tìm bằng chứng định lượng.** Với saved searches: log cho thấy bao nhiêu người dùng nhập lại cùng một tổ hợp bộ lọc nhiều lần trong tuần? Họ mất bao nhiêu thao tác mỗi lần? Kỹ sư thường là người lấy được số này nhanh nhất, vì biết dữ liệu nằm ở đâu.
4. **Tìm bằng chứng định tính.** Đọc ticket hỗ trợ, nghe vài cuộc phỏng vấn người dùng, xem session replay. Số liệu cho biết *cái gì* xảy ra; định tính cho biết *vì sao*.
5. **Viết problem statement một đoạn**: ai, gặp khó khăn gì, bao thường xuyên, hậu quả là gì, bằng chứng nào.

Ví dụ problem statement cho tính năng xuyên suốt: "Nhóm người dùng dùng nhiều nhất (giả định: khoảng 15% tài khoản hoạt động) mở trang tìm kiếm nhiều lần mỗi ngày và nhập lại cùng bộ lọc. Phỏng vấn cho thấy họ giữ bộ lọc trong file ghi chú để copy. Hậu quả: họ thấy sản phẩm chậm chạp và một số đã chuyển sang công cụ khác cho việc theo dõi hằng ngày."

**Vì sao kỹ sư cần có mặt ở bước này?** Vì kỹ sư thấy những phương án mà người khác không thấy: "dữ liệu này ta đã có sẵn, chỉ cần một truy vấn", "phần này nghe đơn giản nhưng đụng vào hệ thống phân quyền, sẽ tốn kém". Nếu kỹ sư chỉ nhận ticket sau khi mọi thứ đã chốt, những phương án rẻ này biến mất.
:::
:::en
## 3. Discovery: from "request" to "problem"

Requests from customers or sales almost always arrive as **solutions**: "add an Excel export button", "let us save filters". The first job is to translate back to the problem. The practical process:

1. **Write down the request verbatim and who asked.** One large customer and twenty small ones are different situations.
2. **Ask "what for" until you reach a user job.** "Export to Excel for what?" → "to send a report to my manager" → "my manager needs to know how many orders were late each week". The real need is one weekly number, which an automatic email could solve better than an Excel file.
3. **Find quantitative evidence.** For saved searches: how many users re-enter the same filter combination several times a week according to the logs? How many actions does it take them each time? Engineers are often the fastest to get this number, because they know where the data lives.
4. **Find qualitative evidence.** Read support tickets, listen to a few user interviews, watch session replays. Numbers tell you *what* happens; qualitative data tells you *why*.
5. **Write a one-paragraph problem statement**: who, what difficulty, how often, what consequence, what evidence.

A problem statement for the running example: "Our heaviest users (assumption: roughly 15% of active accounts) open the search page many times a day and re-enter the same filters. Interviews show they keep filters in a notes file to copy from. Consequence: they find the product tedious, and some have moved their daily tracking to another tool."

**Why should engineers be present at this step?** Because they see options others can't: "we already have this data, it's one query", "this sounds simple but touches the permission system, it'll be expensive". If engineers only receive tickets after everything is decided, those cheap options disappear.
:::

:::vi
## 4. Định nghĩa thành công: cây chỉ số và chỉ số bảo vệ

Định nghĩa thành công **trước khi xây** không phải thủ tục. Nếu định nghĩa sau khi có số liệu, con người gần như luôn tìm được một chỉ số nào đó "tăng" để tuyên bố thành công. Viết trước là cách tự trói tay mình để kết quả trung thực.

**Cây chỉ số (metric tree)** nối tính năng với mục tiêu kinh doanh qua từng tầng, như sơ đồ dưới. Cách dựng:

1. **Gốc: mục tiêu kinh doanh** mà lãnh đạo quan tâm, ví dụ tỷ lệ giữ chân khách hàng (retention) của tài khoản trả phí.
2. **Tầng giữa: chỉ số dẫn dắt (driver)** mà ta tin là ảnh hưởng tới gốc và thay đổi nhanh hơn gốc. Retention đo theo quý; "số người dùng quay lại từ 3 phiên mỗi tuần" đo được theo tuần.
3. **Lá: chỉ số của tính năng**, đo trực tiếp việc dùng tính năng: tỷ lệ người dùng đã lưu ít nhất một bộ lọc, số lần mở bộ lọc đã lưu mỗi tuần.
4. **Chỉ số bảo vệ (guardrail)**: thứ không được xấu đi. Với saved searches: p95 latency của API tìm kiếm, tỷ lệ lỗi, số ticket hỗ trợ.

**Vì sao cần cả ba tầng?** Chỉ số lá tăng (nhiều người lưu bộ lọc) nhưng chỉ số driver không đổi nghĩa là người dùng *dùng* tính năng nhưng nó không *thay đổi hành vi* như giả thuyết. Đó là một phát hiện quan trọng, không phải thất bại vô ích. Ngược lại, nếu chỉ nhìn gốc, ta không bao giờ biết tính năng đóng góp gì, vì retention bị hàng chục yếu tố khác tác động.

Mỗi chỉ số cần ba thông tin: **baseline** (giá trị hiện tại), **mức kỳ vọng**, và **ngày đánh giá**. Ví dụ: "Tỷ lệ power user có từ 3 phiên mỗi tuần, baseline đo được trong bốn tuần gần nhất, kỳ vọng tăng rõ rệt so với nhóm đối chứng, đánh giá sau bốn tuần ở mức 50%." Chi tiết về chỉ số sản phẩm xem [Product metrics](#/ba-pm/middle/product-metrics); về đo lường đội kỹ thuật xem [Engineering metrics](#/cs-foundations/lead/engineering-metrics).
:::
:::en
## 4. Defining success: a metric tree and guardrails

Defining success **before building** isn't bureaucracy. If you define it after seeing the data, people almost always find some metric that "went up" and declare victory. Writing it down first is how you tie your own hands so the result is honest.

A **metric tree** connects the feature to a business goal layer by layer, as in the diagram below. How to build one:

1. **Root: the business goal** leadership cares about, e.g. retention of paying accounts.
2. **Middle: driver metrics** we believe move the root and that change faster than it. Retention is measured quarterly; "users returning for 3+ sessions a week" can be measured weekly.
3. **Leaves: feature metrics** that directly measure use of the feature: share of users who saved at least one search, weekly opens of saved searches.
4. **Guardrails**: things that must not get worse. For saved searches: search API p95 latency, error rate, support tickets.

**Why all three layers?** If the leaf rises (many users save searches) but the driver doesn't move, users *use* the feature but it doesn't *change behaviour* the way the hypothesis said. That's an important finding, not a wasted effort. Conversely, if you only watch the root, you never learn what the feature contributed, because retention is pushed around by dozens of other factors.

Each metric needs three things: a **baseline** (the current value), an **expected level**, and a **review date**. For example: "Share of power users with 3+ sessions a week, baseline measured over the last four weeks, expected to rise clearly against a control group, reviewed after four weeks at 50%." For product metrics see [Product metrics](#/ba-pm/middle/product-metrics); for measuring engineering teams see [Engineering metrics](#/cs-foundations/lead/engineering-metrics).
:::

```mermaid
flowchart TD
    G["Business goal: paid account retention"] --> DR["Driver: power users with 3+ sessions per week"]
    DR --> F1["Feature: users with at least 1 saved search"]
    DR --> F2["Feature: saved search opens per week"]
    DR --> F3["Feature: digest email click rate"]
    GR["Guardrails: search p95 latency, error rate, support tickets"]
    F1 -. "must not hurt" .-> GR
    F2 -. "must not hurt" .-> GR
```

:::vi
## 5. Định hình: appetite, non-goals và kiểm chứng rẻ nhất

**Đảo câu hỏi ước lượng.** Câu hỏi truyền thống là "làm hết mất bao lâu?", và câu trả lời luôn sai vì phạm vi chưa rõ. Phương pháp Shape Up đề xuất ngược lại: đặt **appetite** (thời gian vấn đề này đáng được đầu tư), rồi hỏi "**trong X tuần, giải pháp tốt nhất ta làm được là gì?**". Thời gian cố định, phạm vi co giãn. Appetite là một quyết định kinh doanh dựa trên độ lớn của vấn đề ở bước khám phá, không phải một ước lượng kỹ thuật.

**Các bước định hình một giải pháp:**

1. **Phác thảo ở mức thô**: các màn hình chính và luồng chính, chưa phải mockup chi tiết. Đủ để thấy các thành phần, chưa đủ để khóa thiết kế.
2. **Tìm "hố thỏ" (rabbit hole)**: phần có rủi ro nuốt hết thời gian. Với saved searches: "bộ lọc đã lưu phải tương thích khi ta đổi cấu trúc bộ lọc sau này". Giải quyết ngay trên giấy: lưu kèm trường `version` và viết hàm chuyển đổi khi cần.
3. **Viết non-goals rõ ràng**: chia sẻ bộ lọc cho đồng nghiệp, thông báo push, ứng dụng mobile. Non-goals ngăn phạm vi phình dần ("tiện thể làm luôn...") và cho mọi người một câu trả lời sẵn khi có yêu cầu thêm.
4. **Chọn cách kiểm chứng giả thuyết rẻ nhất** trước khi đầu tư toàn bộ appetite.

Thang kiểm chứng từ rẻ đến đắt (bảng dưới): nếu một bước rẻ đã bác bỏ giả thuyết, ta tiết kiệm được toàn bộ các bước sau.

**Vai trò của kỹ sư khi định hình**: đề xuất phương án kỹ thuật rẻ hơn đạt phần lớn giá trị, cảnh báo sớm phần tốn kém bất ngờ ("cập nhật realtime khi có kết quả mới sẽ gấp ba công sức, email tổng hợp hằng đêm có đủ không?"), và chỉ ra rủi ro dữ liệu, bảo mật, pháp lý.
:::
:::en
## 5. Shaping: appetite, non-goals and the cheapest test

**Flip the estimation question.** The traditional question is "how long to build all of it?", and the answer is always wrong because scope is unclear. The Shape Up method does the opposite: set an **appetite** (how much time this problem deserves), then ask "**in X weeks, what's the best solution we can build?**". Time is fixed, scope flexes. Appetite is a business decision based on how big the problem looked in discovery, not a technical estimate.

**Steps to shape a solution:**

1. **Sketch at a rough level**: the main screens and the main flow, not detailed mockups. Enough to see the parts, not enough to lock the design.
2. **Find rabbit holes**: the parts that risk swallowing all the time. For saved searches: "saved filters must stay compatible when we change the filter structure later". Solve it on paper now: store a `version` field and write a converter when needed.
3. **Write explicit non-goals**: sharing searches with colleagues, push notifications, the mobile app. Non-goals stop scope creep ("while we're at it...") and give everyone a ready answer when extra requests arrive.
4. **Pick the cheapest way to test the hypothesis** before spending the whole appetite.

The validation ladder from cheap to expensive is below: if a cheap rung already disproves the hypothesis, you save every rung after it.

**The engineer's role in shaping**: propose cheaper technical options that deliver most of the value, flag surprisingly expensive parts early ("realtime updates when new results appear triple the effort, is a nightly digest enough?"), and point out data, security and legal risks.
:::

| Cách kiểm chứng / Test | Chi phí / Cost | Trả lời được / Answers | Không trả lời được / Doesn't answer |
|---|---|---|---|
| Phân tích log hiện có / Analyse existing logs | Giờ / Hours | Hành vi lặp lại có thật không / Is the repeated behaviour real | Người dùng có muốn giải pháp này không / Will users want this solution |
| Fake door (nút dẫn tới "sắp ra mắt") / Fake door ("coming soon" button) | Ngày / Days | Có ai bấm không / Does anyone click | Có dùng lâu dài không / Long-term use |
| Concierge (làm thủ công phía sau) / Concierge (manual behind the scenes) | Ngày / Days | Kết quả có giá trị không / Is the outcome valuable | Chi phí vận hành tự động / Automated operating cost |
| Prototype bấm được / Clickable prototype | Ngày / Days | Luồng có dễ hiểu không / Is the flow understandable | Hiệu năng, dữ liệu thật / Performance, real data |
| Lát cắt mỏng sau flag cho beta / Thin slice behind a flag for beta | 1–2 tuần / 1–2 weeks | Hành vi thật với dữ liệu thật / Real behaviour on real data | Tác động ở quy mô lớn / Impact at scale |

:::vi
## 6. Thiết kế kỹ thuật: xử lý rủi ro trước

**Tài liệu thiết kế một trang** cho tính năng có độ phức tạp vừa trở lên. Mục đích không phải là tài liệu, mà là buộc suy nghĩ rõ và nhận góp ý khi thay đổi còn rẻ. Mẫu cho ví dụ xuyên suốt nằm bên dưới.

**Phân loại quyết định theo khả năng đảo ngược.** Quyết định "cửa hai chiều" (tên endpoint, bố cục UI, thư viện component) đảo ngược được dễ dàng: quyết nhanh, đừng họp lâu. Quyết định "cửa một chiều" (schema dữ liệu lưu lâu dài, hợp đồng API công khai cho bên thứ ba, chọn nhà cung cấp lớn) đảo ngược rất đắt: dành thời gian, viết [ADR](#/cs-foundations/lead/adr), xin review rộng hơn. Lead giúp đội phân biệt hai loại này, vì lỗi phổ biến là đối xử với mọi thứ như cửa một chiều (chậm) hoặc mọi thứ như cửa hai chiều (nợ kỹ thuật).

**Giải quyết rủi ro lớn nhất trước, bằng spike.** Liệt kê rủi ro, xếp theo "khả năng xảy ra × thiệt hại", và làm spike có giới hạn thời gian (một đến hai ngày) cho rủi ro đứng đầu. Với saved searches, rủi ro đứng đầu là khối lượng email tổng hợp: nếu bật cho mọi người thì một đêm gửi bao nhiêu email, nhà cung cấp email có giới hạn gì? Spike trả lời bằng một truy vấn đếm và việc đọc tài liệu giới hạn của nhà cung cấp. Kết quả spike có thể quay ngược về định hình (sơ đồ ở mục 2).

**Thiết kế cho vận hành ngay từ đầu**: log có cấu trúc, metric và trace cho luồng mới; xử lý lỗi end-to-end (xem [Xử lý lỗi end-to-end](#/fullstack/junior/error-handling-e2e)); migration database tương thích ngược (xem [Migration không downtime](#/backend/senior/zero-downtime-migration)); sự kiện analytics cho từng chỉ số trong cây ở mục 4. Thêm sau khi ra mắt thì đã mất dữ liệu của giai đoạn quan trọng nhất: những ngày đầu ra mắt.
:::
:::en
## 6. Technical design: retire risk first

**A one-page design doc** for anything moderately complex or more. The point isn't the document; it's forcing clear thinking and getting feedback while change is cheap. A template for the running example is below.

**Classify decisions by reversibility.** "Two-way door" decisions (endpoint names, UI layout, component library) are easy to reverse: decide quickly, don't hold long meetings. "One-way door" decisions (long-lived data schemas, public API contracts for third parties, choosing a major vendor) are very expensive to reverse: take time, write an [ADR](#/cs-foundations/lead/adr), get wider review. The lead helps the team tell them apart, because the common failure is treating everything as one-way (slow) or everything as two-way (tech debt).

**Retire the biggest risk first, with a spike.** List the risks, rank them by "likelihood × damage", and run a time-boxed spike (one to two days) on the top one. For saved searches the top risk is digest volume: if enabled for everyone, how many emails go out in one night, and what limits does the email provider have? The spike answers with a counting query and a read of the provider's limits documentation. A spike result can loop back to shaping (the diagram in section 2).

**Design for operations from the start**: structured logs, metrics and traces for the new flow; end-to-end error handling (see [End-to-end error handling](#/fullstack/junior/error-handling-e2e)); backward-compatible database migrations (see [Zero-downtime migrations](#/backend/senior/zero-downtime-migration)); analytics events for every metric in the tree from section 4. Add them after launch and you've lost the data from the most important period: the first days.
:::

```markdown
# Design: Saved searches (one-pager)

## Problem and goal
Power users re-enter the same filters daily. Goal: raise weekly return visits of power users.
Primary metric: % of power users with ≥3 sessions/week. Guardrail: search p95 latency.

## Scope (appetite: 6 weeks)
In: save up to 20 searches, list/rename/delete, email digest opt-in.
Out (non-goals): sharing searches, push notifications, mobile app.

## Approach
- Table saved_searches(id, user_id, name, query_json, query_version, created_at). Index on user_id.
- REST: GET/POST/PATCH/DELETE /api/saved-searches. Contract in OpenAPI.
- Digest: nightly background job, idempotent per (user, day).
- Behind flag `saved-searches`, internal → 5% → 50% → 100%.

## Risks and open questions
- query_json format must survive future filter changes → query_version + converter.
- Digest volume: count emails/day and check provider limits before enabling for everyone.

## Operations
Events: search_saved, saved_search_opened, digest_clicked.
Metrics: saves/day, digest send failures. Alert: job not completed by 06:00.
Rollback: turn off flag; migration is additive, no rollback needed.
```

:::vi
## 7. Giao hàng: lát cắt dọc, tuần qua tuần

**Lát cắt dọc (vertical slice)** là một luồng mỏng xuyên qua mọi tầng (UI, API, database), chạy được end-to-end trên production sau feature flag. Ngược lại là làm theo tầng ngang: hết database, rồi hết API, rồi hết UI, ba tuần mới thấy thứ chạy được.

Vì sao lát cắt dọc thắng? Có ba cơ chế:
- **Rủi ro tích hợp lộ ra ở tuần đầu thay vì tuần cuối.** Lỗi định dạng ngày giữa frontend và backend, truy vấn chậm trên dữ liệu thật, middleware phân quyền chặn route mới: những thứ này chỉ thấy khi mọi tầng nối với nhau.
- **Luôn có thứ để ra mắt.** Nếu hết appetite, ta ra mắt phiên bản mỏng hơn thay vì ba tầng làm dở. Đây chính là "phạm vi co giãn" ở mục 5 được hiện thực hóa.
- **Ước lượng chính xác dần.** Sau lát đầu, đội đã thấy toàn bộ đường đi, nên biết phần còn lại thực sự tốn bao nhiêu.

Bảng dưới là kế hoạch sáu tuần cho saved searches, kèm trạng thái sau mỗi tuần. Chú ý tuần 4: đội phát hiện phần đổi tên tốn hơn dự kiến và **cắt** nó thay vì kéo dài thời hạn. Đó là "scope hammering": khi thời gian cố định, ta đập phạm vi cho vừa.

**Giữ main luôn phát hành được**: PR nhỏ, merge mỗi ngày, code chưa xong nằm sau [feature flag](#/fullstack/senior/feature-flags). Tránh nhánh tính năng sống hàng tuần: càng sống lâu, conflict khi merge càng lớn và rủi ro tích hợp càng dồn về cuối, đúng thứ lát cắt dọc muốn tránh.
:::
:::en
## 7. Delivery: vertical slices, week by week

A **vertical slice** is a thin path through every layer (UI, API, database) that runs end to end in production behind a feature flag. The opposite is building horizontal layers: all the database, then all the API, then all the UI, with nothing running for three weeks.

Why do vertical slices win? Three mechanisms:
- **Integration risk surfaces in week one instead of the last week.** A date format mismatch between frontend and backend, a slow query on real data, an auth middleware blocking the new route: you only see these when every layer is connected.
- **There's always something shippable.** If the appetite runs out, you ship a thinner version instead of three half-finished layers. This is the "flexible scope" from section 5 made real.
- **Estimates get more accurate.** After the first slice the team has seen the whole path, so it knows what the rest really costs.

The table below is a six-week plan for saved searches, with the state after each week. Note week 4: the team finds renaming costs more than expected and **cuts** it instead of extending the deadline. That's "scope hammering": with fixed time, you hammer scope to fit.

**Keep main always releasable**: small PRs, merged daily, unfinished code behind a [feature flag](#/fullstack/senior/feature-flags). Avoid feature branches that live for weeks: the longer they live, the bigger the merge conflicts and the more integration risk piles up at the end, exactly what vertical slicing tries to avoid.
:::

| Tuần / Week | Việc / Work | Trạng thái trên production / State in production | Phát hiện / Findings |
|---|---|---|---|
| 1 | Lát 1: nút Lưu → POST → bảng → danh sách / Slice 1: Save button → POST → table → list | Chạy sau flag, chỉ đội dùng / Running behind flag, team only | Middleware chặn route mới, sửa ngay / Middleware blocked the new route, fixed |
| 2 | Mở bộ lọc đã lưu, xóa, giới hạn 20 / Open saved search, delete, limit of 20 | Bật cho nhân viên nội bộ / On for internal staff | `query_json` cũ cần converter, đã có `query_version` / Old `query_json` needs a converter; `query_version` exists |
| 3 | Job digest hằng đêm, idempotent / Nightly digest job, idempotent | Digest chỉ gửi cho nội bộ / Digest to internal only | Ước lượng email mỗi đêm vẫn dưới giới hạn nhà cung cấp / Nightly email estimate under provider limit |
| 4 | Đổi tên, opt-in digest / Rename, digest opt-in | Đổi tên bị cắt (tốn hơn dự kiến) / Rename cut (cost more than expected) | Scope hammering: ra mắt không có đổi tên / Scope hammering: launch without rename |
| 5 | Dashboard, alert, runbook, event analytics / Dashboard, alerts, runbook, analytics events | Mở 5% / Open to 5% | Lỗi hiển thị trên một trình duyệt, sửa trong ngày / Display bug on one browser, fixed same day |
| 6 | Theo dõi, mở 50% / Monitor, open to 50% | 50%, nhóm còn lại làm đối chứng / 50%, the rest as control | Chờ ngày đánh giá / Awaiting review date |

:::vi
## 8. Ra mắt qua các cổng có tiêu chí

Ra mắt không phải là một nút bấm, mà là một chuỗi **cổng (gate)**. Mỗi cổng có tiêu chí vượt qua viết sẵn từ trước, giống như định nghĩa thành công: nếu quyết định "có mở tiếp không" lúc đang hồi hộp nhìn dashboard, người ta có xu hướng mở tiếp bất chấp tín hiệu xấu. Sơ đồ dưới đây mô tả các cổng và đường lùi.

1. **Nội bộ (dogfooding)**: bật cho nhân viên. Tiêu chí: không lỗi nghiêm trọng trong vài ngày, các luồng chính đã được dùng thật.
2. **Nhóm nhỏ (ví dụ 5%)**: tiêu chí kỹ thuật: tỷ lệ lỗi và latency của luồng mới nằm trong ngưỡng, chỉ số bảo vệ không xấu đi. Mục đích ở cổng này là tìm lỗi, chưa phải đo tác động.
3. **Mở rộng (ví dụ 50%) làm thí nghiệm**: nhóm còn lại làm đối chứng. Đây là lúc đo tác động lên chỉ số driver. Vì sao 50%? Vì cỡ mẫu càng cân bằng, thí nghiệm càng nhanh đạt độ tin cậy. Tỷ lệ chính xác tùy lưu lượng và rủi ro.
4. **Toàn bộ, rồi dọn dẹp**: xóa feature flag và code cũ. Flag sống mãi là nợ kỹ thuật: mỗi flag nhân đôi số tổ hợp trạng thái cần kiểm thử.

Ở mọi cổng, nếu chỉ số bảo vệ bị vi phạm, **tắt flag trước, điều tra sau**. Tắt flag mất vài giây và đảo ngược được; điều tra trong khi người dùng vẫn gặp lỗi thì tốn thiệt hại thật.

**Checklist trước khi ra mắt** (Lead nên biến nó thành thói quen của đội):
- Sự kiện analytics cho từng chỉ số đã được gửi và kiểm tra trên dashboard.
- Dashboard và cảnh báo cho luồng mới; runbook ngắn cho sự cố có thể xảy ra.
- Cách tắt nhanh: feature flag hoặc kế hoạch rollback **đã được thử**, không chỉ viết ra.
- Kiểm tra bảo mật và quyền riêng tư: dữ liệu mới thu thập có cần thiết không, ai được xem.
- Kiểm tra tải nếu dự kiến lưu lượng lớn (xem [Hiệu năng end-to-end](#/fullstack/senior/performance-end-to-end)).
- Hỗ trợ khách hàng và các team liên quan đã được báo trước; tài liệu cho người dùng nếu cần.
- Người trực on-call biết về bản ra mắt và cách xử lý.
:::
:::en
## 8. Launching through gates with criteria

A launch isn't a button; it's a series of **gates**. Each gate has exit criteria written in advance, just like the definition of success: if you decide "do we open further?" while anxiously watching a dashboard, people tend to push forward despite bad signals. The diagram below shows the gates and the way back.

1. **Internal (dogfooding)**: enable for employees. Criteria: no severe bugs for a few days, the main flows have been used for real.
2. **A small group (e.g. 5%)**: technical criteria: the new flow's error rate and latency within thresholds, guardrails not worse. The purpose of this gate is finding bugs, not measuring impact yet.
3. **Expand (e.g. 50%) as an experiment**: the rest serve as control. This is when you measure impact on the driver metric. Why 50%? The more balanced the groups, the faster the experiment reaches confidence. The exact split depends on traffic and risk.
4. **Everyone, then clean up**: remove the feature flag and old code. A flag that lives forever is tech debt: each flag doubles the number of state combinations to test.

At every gate, if a guardrail is breached, **turn the flag off first, investigate second**. Turning a flag off takes seconds and is reversible; investigating while users keep hitting errors costs real damage.

**Pre-launch checklist** (a lead should make this a team habit):
- Analytics events for every metric are firing and verified on a dashboard.
- Dashboards and alerts for the new flow; a short runbook for likely incidents.
- A fast off switch: a feature flag or rollback plan that **has been tested**, not just written down.
- Security and privacy review: is the newly collected data necessary, who can see it.
- Load testing if large traffic is expected (see [End-to-end performance](#/fullstack/senior/performance-end-to-end)).
- Customer support and related teams informed in advance; user docs if needed.
- On-call knows about the launch and how to handle it.
:::

```mermaid
flowchart TD
    A["Flag on for internal staff"] --> B{"No severe bugs for a few days?"}
    B -- "No" --> FIX["Flag off, fix, retry"]
    B -- "Yes" --> C["Open to 5%"]
    C --> D{"Error rate, latency, guardrails within thresholds?"}
    D -- "No" --> FIX
    D -- "Yes" --> E["Open to 50%, rest is control"]
    E --> F{"Review date: driver metric vs control?"}
    F -- "Clear win" --> G["100%, remove flag and old code"]
    F -- "No effect" --> H["Adjust or remove feature"]
    FIX --> A
```

:::vi
## 9. Vận hành và đọc kết quả mà không tự lừa mình

**"You build it, you run it"**: team xây tính năng cũng chịu trách nhiệm vận hành nó (trực on-call, xử lý sự cố, cải thiện độ tin cậy). Cơ chế ở đây là phản hồi: khi phải tự thức dậy lúc 3 giờ sáng vì lỗi của mình, đội tự nhiên viết code dễ vận hành hơn. Điều kiện là đội được trao thời gian và công cụ; xem [Quy trình phát triển: code review, release, on-call](#/fullstack/lead/engineering-process) và [SRE](#/devops/senior/sre).

**Buổi đánh giá sau ra mắt** diễn ra đúng ngày đã hẹn ở mục 4, theo thứ tự:

1. **Kiểm tra dữ liệu có đáng tin không** trước khi nhìn kết quả. Hai nhóm có đúng tỷ lệ đã định không? Nếu đặt 50/50 mà thực tế là 45/55, có thể có lỗi trong cách phân nhóm hoặc gửi sự kiện (gọi là sample ratio mismatch), và mọi kết luận sau đó đều đáng ngờ.
2. **Xem chỉ số bảo vệ.** Tính năng tốt mà làm chậm trang tìm kiếm của mọi người thì chưa phải là thắng.
3. **Xem chỉ số lá rồi chỉ số driver**, so với nhóm đối chứng, không so trước và sau. So trước và sau dễ bị nhiễu bởi mùa vụ, chiến dịch marketing hay một bản phát hành khác cùng tuần.
4. **Cảnh giác hiệu ứng mới lạ (novelty effect).** Người dùng bấm thử tính năng mới vì tò mò trong những ngày đầu. Nếu chỉ số tăng vọt rồi giảm dần, giá trị thật là mức ổn định, không phải đỉnh.
5. **Đừng "nhìn trộm" rồi dừng sớm.** Xem kết quả mỗi ngày và dừng ngay khi thấy "có ý nghĩa" làm tăng mạnh xác suất kết luận sai. Đó là lý do có ngày đánh giá cố định.
6. **Đọc định tính**: ticket hỗ trợ, phỏng vấn, session replay, để hiểu *vì sao* số liệu như vậy.
7. **Quyết định**: tiếp tục đầu tư, điều chỉnh, hay gỡ bỏ. Gỡ tính năng không hiệu quả là một kết quả tốt: nó giảm độ phức tạp, giảm bề mặt bảo trì, và giải phóng năng lực cho vấn đề khác.

Ba kịch bản kết quả thường gặp và cách đọc:

| Chỉ số lá / Leaf | Driver | Ý nghĩa / Meaning | Hành động / Action |
|---|---|---|---|
| Tăng / Up | Tăng / Up | Giả thuyết đúng / Hypothesis holds | Mở 100%, đầu tư tiếp / Go to 100%, invest further |
| Tăng / Up | Không đổi / Flat | Được dùng nhưng không đổi hành vi / Used but doesn't change behaviour | Xem lại giả thuyết, phỏng vấn người dùng / Revisit the hypothesis, interview users |
| Thấp / Low | Không đổi / Flat | Không ai tìm thấy hoặc không ai cần / Not discovered or not needed | Kiểm tra khả năng khám phá UI, nếu vẫn thấp thì gỡ / Check UI discoverability, remove if still low |
:::
:::en
## 9. Operating and reading results without fooling yourself

**"You build it, you run it"**: the team that builds a feature also operates it (on-call, incident handling, reliability work). The mechanism is feedback: when you have to wake up at 3 a.m. for your own bugs, you naturally write more operable code. The condition is that the team gets time and tools; see [Development process: code review, releases, on-call](#/fullstack/lead/engineering-process) and [SRE](#/devops/senior/sre).

**The post-launch review** happens on the date set in section 4, in this order:

1. **Check the data is trustworthy** before looking at results. Are the two groups at the intended ratio? If you set 50/50 and see 45/55, there may be a bug in assignment or event delivery (a sample ratio mismatch), and every conclusion after that is suspect.
2. **Look at guardrails.** A good feature that slows down everyone's search page isn't a win.
3. **Look at the leaf metrics, then the driver**, against the control group, not before vs after. Before/after comparisons are easily confounded by seasonality, marketing campaigns or another release the same week.
4. **Watch for the novelty effect.** Users click a new feature out of curiosity in the first days. If a metric spikes and then decays, the real value is the plateau, not the peak.
5. **Don't peek and stop early.** Checking results daily and stopping as soon as something looks "significant" greatly increases the chance of a false conclusion. That's why the review date is fixed.
6. **Read the qualitative side**: support tickets, interviews, session replays, to understand *why* the numbers look the way they do.
7. **Decide**: invest further, adjust, or remove. Removing an ineffective feature is a good outcome: it reduces complexity and maintenance surface, and frees capacity for other problems.

The three common result patterns and how to read them are in the table above.
:::

:::vi
## 10. Vai trò của Lead trong toàn bộ vòng đời

Lead không phải người làm hết các bước trên. Lead là người **dựng hệ thống để đội tự làm các bước đó**:

- **Quan hệ đối tác ba bên (PM, design, engineering).** Kỹ sư tham gia từ khám phá. Cụ thể: một kỹ sư dự buổi phỏng vấn người dùng mỗi tháng, kỹ sư review brief trước khi chốt appetite.
- **Biến câu hỏi thành phản xạ.** "Làm sao biết thành công?", "Làm sao tắt nó?", "Non-goals là gì?" xuất hiện trong mẫu brief, mẫu design doc và checklist ra mắt, để không phụ thuộc trí nhớ của ai.
- **Bảo vệ thời gian cho vận hành và nợ kỹ thuật** cùng với tính năng mới. Đội chịu trách nhiệm outcome mà không có thời gian sửa độ tin cậy thì "you run it" chỉ còn là gánh nặng.
- **Nói "không" có lý do.** Khi có yêu cầu thêm giữa chừng, Lead đưa ra lựa chọn rõ ràng: "thêm phần này thì cắt phần kia, hoặc lùi ngày đánh giá", thay vì nhận hết rồi trễ.
- **Kể kết quả bằng ngôn ngữ kinh doanh** cho lãnh đạo, kể cả khi kết quả không như kỳ vọng. Một báo cáo "giả thuyết sai, đã gỡ, tiết kiệm được N tuần cho đội" xây dựng niềm tin nhiều hơn một báo cáo luôn màu hồng.
:::
:::en
## 10. The lead's role across the lifecycle

The lead isn't the person who does every step above. The lead **builds the system so the team does those steps itself**:

- **A three-way partnership (PM, design, engineering).** Engineers join at discovery. Concretely: an engineer sits in on a user interview each month, engineers review the brief before the appetite is set.
- **Turn questions into reflexes.** "How will we know it worked?", "How do we turn it off?", "What are the non-goals?" appear in the brief template, the design doc template and the launch checklist, so they don't depend on anyone's memory.
- **Protect time for operations and tech debt** alongside new features. A team that owns outcomes but has no time to fix reliability turns "you run it" into pure burden.
- **Say "no" with reasons.** When an extra request arrives mid-cycle, the lead offers a clear choice: "adding this means cutting that, or moving the review date", instead of accepting everything and slipping.
- **Tell the outcome story in business language** to leadership, including when results fall short. A report saying "hypothesis wrong, removed, saved the team N weeks" builds more trust than one that's always rosy.
:::

:::vi
## 11. Lỗi hay gặp

- **Nhận spec như mệnh lệnh** mà không hỏi vấn đề gốc, nên xây đúng thứ được yêu cầu nhưng sai thứ cần.
- **Định nghĩa thành công sau khi có số liệu**, nên luôn tìm được một chỉ số "tăng" để tuyên bố thắng.
- **Chỉ đo chỉ số lá** (bao nhiêu người bấm) mà không đo driver, nên không biết tính năng có đổi hành vi không.
- **So trước và sau thay vì so với nhóm đối chứng**, nhầm ảnh hưởng của mùa vụ hay marketing thành ảnh hưởng của tính năng.
- **Làm theo tầng ngang**, tích hợp muộn và không có gì để demo hay ra mắt khi hết thời gian.
- **Thêm logging, metric, analytics sau khi ra mắt**, mất dữ liệu những ngày đầu.
- **Ra mắt 100% một lần**, không có cổng, không có flag, không có rollback đã thử.
- **Không bao giờ gỡ tính năng hay flag cũ**, sản phẩm và codebase phình mãi.
:::
:::en
## 11. Common mistakes

- **Treating the spec as orders** without asking about the underlying problem, building exactly what was asked but not what was needed.
- **Defining success after seeing the data**, so some metric always "went up" and victory is declared.
- **Measuring only leaf metrics** (how many clicked) without the driver, so you never learn whether behaviour changed.
- **Comparing before vs after instead of against a control group**, mistaking seasonality or marketing for the feature's effect.
- **Building in horizontal layers**, integrating late with nothing to demo or ship when time runs out.
- **Adding logging, metrics and analytics after launch**, losing data from the first days.
- **Launching to 100% at once**, with no gates, no flag, no tested rollback.
- **Never removing features or old flags**, so the product and codebase grow forever.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Kể về một tính năng bạn dẫn dắt từ ý tưởng đến vận hành. / Tell me about a feature you led from idea to operations.</summary>

:::vi
Một câu trả lời tốt đi theo vòng đời và có số liệu. Khung mẫu: "Vấn đề là người dùng bỏ ngang ở bước X, dữ liệu funnel cho thấy tỷ lệ bỏ cao bất thường ở đó, và phỏng vấn cho thấy lý do là Y. Chúng tôi đặt appetite sáu tuần, chỉ số chính là tỷ lệ hoàn tất, chỉ số bảo vệ là thời gian tải trang, ngày đánh giá là bốn tuần sau khi mở 50%. Spike tuần đầu cho thấy phần A tốn gấp ba nên tôi đề xuất cắt nó. Lát cắt dọc đầu tiên chạy trên production sau flag ngay tuần một. Cổng 5% phát hiện một lỗi trên một trình duyệt nhờ giám sát lỗi, tắt flag, sửa trong ngày. Ở cổng 50%, so với nhóm đối chứng, tỷ lệ hoàn tất tăng và chỉ số bảo vệ giữ nguyên. Bài học là..." Điều quan trọng là thể hiện bạn chịu trách nhiệm về kết quả, đưa ra đánh đổi, có cổng và đường lùi, và học từ dữ liệu, không chỉ kể công nghệ đã dùng.
:::
:::en
A good answer follows the lifecycle and has numbers. A sample shape: "Users dropped off at step X; funnel data showed unusually high abandonment there, and interviews showed the reason was Y. We set a six-week appetite, completion rate as the primary metric, page load time as a guardrail, and a review four weeks after opening to 50%. A week-one spike showed part A would triple the effort, so I proposed cutting it. The first vertical slice ran in production behind a flag in week one. The 5% gate surfaced a browser-specific bug through error monitoring: flag off, fixed the same day. At the 50% gate, against the control group, completion rose and the guardrail held. The lesson was..." What matters is showing you own outcomes, make trade-offs, have gates and a way back, and learn from data, not just listing the technology used.
:::

</details>

<details>
<summary>Q2. Product đưa một spec chi tiết nhưng bạn nghĩ nó giải quyết sai vấn đề. Bạn làm gì? / Product hands you a detailed spec, but you think it solves the wrong problem. What do you do?</summary>

:::vi
Tôi không làm theo một cách im lặng, cũng không từ chối. Tôi hẹn trao đổi với PM để hiểu vấn đề gốc và dữ liệu đằng sau, vì có thể họ biết điều tôi không biết. Nếu tôi vẫn thấy có cách tốt hơn, tôi đưa ra phương án cụ thể, thường là rẻ hơn hoặc kiểm chứng được nhanh hơn, kèm lý do và đánh đổi. Nếu chưa chắc ai đúng, tôi đề xuất leo thang kiểm chứng từ bậc rẻ nhất: phân tích log, fake door, hoặc một lát mỏng sau feature flag cho nhóm beta, với tiêu chí viết trước. Cuối cùng PM quyết định về sản phẩm; khi đã thống nhất, tôi cam kết làm tốt nhất ("disagree and commit"), và chúng tôi đặt sẵn chỉ số để cùng đánh giá sau.
:::
:::en
I don't silently build it, and I don't refuse. I set up a conversation with the PM to understand the underlying problem and the data behind it, since they may know things I don't. If I still see a better path, I propose a concrete alternative, usually cheaper or faster to validate, with reasons and trade-offs. If it's unclear who's right, I suggest climbing the validation ladder from the cheapest rung: log analysis, a fake door, or a thin slice behind a feature flag for a beta group, with criteria written in advance. Ultimately the PM owns the product decision; once we agree, I commit fully ("disagree and commit"), and we set metrics up front so we can evaluate together later.
:::

</details>

<details>
<summary>Q3. Làm sao biết một tính năng đã thành công? / How do you know a feature succeeded?</summary>

:::vi
Tôi định nghĩa trước khi xây, bằng một cây chỉ số: mục tiêu kinh doanh ở gốc, một chỉ số driver thay đổi nhanh hơn, các chỉ số của tính năng ở lá, và chỉ số bảo vệ không được xấu đi; mỗi chỉ số có baseline, mức kỳ vọng và ngày đánh giá. Sự kiện analytics được làm cùng tính năng và kiểm tra trước khi ra mắt. Để biết tác động nhân quả, tôi so với nhóm đối chứng, không so trước và sau, vì mùa vụ hay marketing dễ gây nhiễu. Đến ngày đánh giá, tôi kiểm tra dữ liệu có đáng tin không (tỷ lệ nhóm đúng như định), xem guardrail, rồi xem lá và driver, cảnh giác hiệu ứng mới lạ, rồi đọc thêm phản hồi định tính trước khi quyết định tiếp tục, điều chỉnh hay gỡ bỏ. Ra mắt đúng hạn chưa phải là thành công.
:::
:::en
I define it before building, as a metric tree: the business goal at the root, a faster-moving driver metric, feature metrics at the leaves, and guardrails that mustn't get worse; each with a baseline, expected level and review date. Analytics events are built with the feature and verified before launch. For causal impact I compare against a control group, not before vs after, since seasonality or marketing easily confound it. On the review date I check the data is trustworthy (group ratios as intended), look at guardrails, then leaves and driver, watch for the novelty effect, and read qualitative feedback before deciding to continue, adjust or remove. Shipping on time isn't success.
:::

</details>

<details>
<summary>Q4. Vì sao bạn ưu tiên lát cắt dọc thay vì làm từng tầng? / Why do you prefer vertical slices over building layer by layer?</summary>

:::vi
Làm từng tầng nghĩa là vài tuần đầu không có gì chạy end-to-end, và vấn đề tích hợp giữa frontend, API và database chỉ lộ ra ở cuối, khi sửa đã đắt và không còn thời gian. Lát cắt dọc là một luồng mỏng xuyên qua mọi tầng, chạy trên production sau feature flag từ tuần đầu. Ba lợi ích: rủi ro tích hợp và hiệu năng lộ ra sớm; luôn có một phiên bản nhỏ hơn để ra mắt nếu hết appetite, nên có thể cắt phạm vi thay vì trễ hạn; và ước lượng chính xác hơn vì đội đã thấy toàn bộ đường đi.
:::
:::en
Building layer by layer means nothing runs end to end for weeks, and integration problems between frontend, API and database surface only at the end, when they're expensive to fix and time is gone. A vertical slice is a thin path through every layer, running in production behind a flag from week one. Three benefits: integration and performance risks surface early; there's always a smaller version to ship if the appetite runs out, so you cut scope instead of slipping; and estimates get more accurate because the team has seen the whole path.
:::

</details>

<details>
<summary>Q5. Giữa chừng, sales yêu cầu thêm một phần lớn cho khách hàng quan trọng. Bạn xử lý thế nào? / Mid-cycle, sales asks for a large addition for an important customer. How do you handle it?</summary>

:::vi
Tôi không nhận ngay và không từ chối ngay. Trước hết tôi tìm hiểu vấn đề thật đằng sau yêu cầu, như ở bước khám phá: khách hàng cần đạt điều gì, hạn chót thật là khi nào, có bao nhiêu khách hàng khác cùng nhu cầu. Sau đó tôi đưa ra lựa chọn minh bạch cho PM và sales: vì appetite cố định, thêm phần này đồng nghĩa cắt phần nào trong phạm vi hiện tại, hoặc lùi ngày đánh giá, hoặc đưa nó vào chu kỳ sau. Đôi khi có phương án nhỏ hơn đáp ứng ngay, ví dụ một giải pháp thủ công tạm thời cho riêng khách hàng đó. Điều tôi tránh là âm thầm nhận thêm rồi cả hai phần đều trễ.
:::
:::en
I neither accept nor refuse on the spot. First I dig into the real problem behind the request, as in discovery: what does the customer need to achieve, what's the real deadline, how many other customers share the need. Then I give PM and sales a transparent choice: since the appetite is fixed, adding this means cutting something from the current scope, moving the review date, or putting it in the next cycle. Sometimes a smaller option meets the need right away, like a temporary manual solution for that customer. What I avoid is quietly absorbing it and having both pieces slip.
:::

</details>

:::vi
## 13. Tóm tắt

- Product engineering là chịu trách nhiệm về kết quả cho người dùng, không chỉ về code; vòng đời có sáu giai đoạn và các vòng phản hồi quay ngược.
- Khám phá: dịch yêu cầu dạng giải pháp về vấn đề, có bằng chứng định lượng và định tính.
- Định nghĩa thành công trước khi xây bằng cây chỉ số (gốc, driver, lá) và chỉ số bảo vệ, có baseline và ngày đánh giá.
- Định hình theo appetite (thời gian cố định, phạm vi co giãn), viết non-goals, kiểm chứng từ bậc rẻ nhất.
- Thiết kế: phân biệt cửa một chiều và hai chiều, spike cho rủi ro lớn nhất, thiết kế cho vận hành từ đầu.
- Giao theo lát cắt dọc, main luôn phát hành được, cắt phạm vi khi cần thay vì trễ hạn.
- Ra mắt qua các cổng có tiêu chí viết trước; đọc kết quả so với nhóm đối chứng, kiểm tra dữ liệu trước, và dám gỡ bỏ thứ không hiệu quả.
:::
:::en
## 13. Summary

- Product engineering means owning outcomes for users, not just code; the lifecycle has six stages and backward feedback loops.
- Discovery: translate solution-shaped requests back into problems, with quantitative and qualitative evidence.
- Define success before building with a metric tree (root, driver, leaves) and guardrails, each with a baseline and review date.
- Shape by appetite (fixed time, flexible scope), write non-goals, validate from the cheapest rung.
- Design: tell one-way from two-way doors, spike the biggest risk, design for operations from the start.
- Deliver in vertical slices with an always-releasable main; cut scope instead of slipping.
- Launch through gates with pre-written criteria; read results against a control group, check data quality first, and be willing to remove what doesn't work.
:::
