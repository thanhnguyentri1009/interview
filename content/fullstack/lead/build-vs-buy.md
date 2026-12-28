---
title_vi: Build hay buy và chọn tech stack
title_en: Build vs buy and choosing a tech stack
summary_vi: "Tự xây hệ thống auth, thanh toán, tìm kiếm hay dùng dịch vụ có sẵn? Chọn tech stack nào cho một sản phẩm mới? Bài này đưa ra khung quyết định từng bước: phân loại năng lực lõi, tính tổng chi phí sở hữu (TCO) nhiều năm với một ví dụ có số, ma trận chấm điểm có trọng số, đánh giá lock-in và khả năng đảo ngược, PoC, ADR với ngưỡng xem xét lại, và các tình huống thực tế."
summary_en: "Build your own auth, payments or search, or use an existing service? Which tech stack for a new product? This gives a step-by-step decision framework: classifying core competency, computing multi-year total cost of ownership (TCO) with a worked example, a weighted scoring matrix, assessing lock-in and reversibility, PoCs, ADRs with review thresholds, and realistic scenarios."
tags: leadership, architecture, strategy, vendor, tech-stack, fullstack, lead, interview
---

:::vi
## 1. Vấn đề: mọi dòng code tự viết đều là khoản nợ phải trả

Kỹ sư thường thích tự xây: thú vị, kiểm soát hoàn toàn, "dịch vụ kia đắt quá, tự làm trong hai tuần là xong". Nhưng hai tuần để có phiên bản đầu tiên chỉ là phần nổi. Phần chìm là nhiều năm bảo trì: vá bảo mật, xử lý trường hợp biên, mở rộng quy mô, trực sự cố, đào tạo người mới, và chi phí cơ hội của những tính năng sản phẩm không được làm vì đội bận duy trì hệ thống tự xây.

Ngược lại, mua mọi thứ cũng có giá: chi phí tăng theo quy mô, bị khóa vào nhà cung cấp, không tùy biến được đúng chỗ tạo khác biệt, và rủi ro nhà cung cấp đổi giá, ngừng dịch vụ hoặc gặp sự cố.

Ở cấp Lead, bạn được kỳ vọng ra quyết định **build hay buy** và **chọn tech stack** bằng lập luận có cấu trúc, trình bày được cho cả kỹ sư lẫn lãnh đạo tài chính, và quan trọng không kém: **biết khi nào phải xem lại quyết định**. Bài này đi qua khung quyết định theo thứ tự bạn sẽ thực sự áp dụng. Phần chọn công nghệ frontend chi tiết xem [Chọn công nghệ và lộ trình nâng cấp](#/frontend/lead/frontend-strategy); quản lý chi phí cloud xem [FinOps](#/devops/lead/finops).
:::
:::en
## 1. The problem: every line you write is a debt you'll keep paying

Engineers often like building: it's fun, you control everything, and "that service is too expensive, we can build it in two weeks". But two weeks to a first version is the tip of the iceberg. Underneath are years of maintenance: security patches, edge cases, scaling, on-call, onboarding, and the opportunity cost of product features not built because the team is busy maintaining a homegrown system.

Buying everything has its price too: costs that grow with scale, vendor lock-in, no customization exactly where you need to differentiate, and the risk of the vendor changing prices, shutting down or having outages.

At Lead level you're expected to make **build vs buy** and **tech stack** decisions with structured reasoning that works for both engineers and finance leadership, and just as importantly, **to know when to revisit a decision**. This article walks through the framework in the order you'd actually apply it. For detailed frontend technology choices see [Choosing technology and upgrade roadmaps](#/frontend/lead/frontend-strategy); for cloud cost management see [FinOps](#/devops/lead/finops).
:::

:::vi
## 2. Khung quyết định tổng thể

Sơ đồ dưới đây là thứ tự các câu hỏi. Mỗi câu hỏi loại bớt lựa chọn trước khi bạn tốn công cho câu hỏi đắt hơn:

1. **Có phải năng lực lõi không?** Lõi thì nghiêng hẳn về tự xây (mục 3).
2. **Có ràng buộc cứng không?** Pháp lý (dữ liệu phải ở trong nước), bảo mật, tuân thủ ngành. Ràng buộc cứng loại vendor không đáp ứng ngay lập tức, không cần chấm điểm.
3. **Lập danh sách ngắn** 2 đến 4 phương án: tự xây, mã nguồn mở tự vận hành, dịch vụ managed của mã nguồn mở đó, một hai vendor thương mại.
4. **Tính TCO nhiều năm ở quy mô dự kiến** (mục 4) và **chấm điểm có trọng số** các tiêu chí không quy ra tiền được (mục 5).
5. **Đánh giá lock-in và khả năng đảo ngược** (mục 6): quyết định càng khó đảo ngược thì càng cần bằng chứng.
6. **PoC có giới hạn thời gian** với phần khó nhất.
7. **Quyết định và ghi ADR**, kèm ngưỡng xem xét lại và kế hoạch thoát.

Thứ tự này có lý do: câu hỏi "lõi hay không" và "ràng buộc cứng" rẻ, trả lời trong một cuộc họp; TCO và PoC đắt, chỉ làm cho các phương án còn sống sót.
:::
:::en
## 2. The overall decision framework

The diagram below shows the order of questions. Each one eliminates options before you spend effort on a more expensive question:

1. **Is it a core competency?** If core, lean strongly towards building (section 3).
2. **Are there hard constraints?** Legal (data must stay in-country), security, industry compliance. Hard constraints eliminate non-compliant vendors immediately, no scoring needed.
3. **Build a shortlist** of 2 to 4 options: build, self-hosted open source, a managed service of that open source, one or two commercial vendors.
4. **Compute multi-year TCO at projected scale** (section 4) and **weighted-score** the criteria that can't be priced (section 5).
5. **Assess lock-in and reversibility** (section 6): the harder a decision is to reverse, the more evidence it needs.
6. **A time-boxed PoC** of the hardest part.
7. **Decide and write an ADR**, with review thresholds and an exit plan.

The order is deliberate: "core or not" and "hard constraints" are cheap questions answered in one meeting; TCO and PoCs are expensive, so only surviving options get them.
:::

```mermaid
flowchart TD
    A["Need: a capability, e.g. search"] --> B{"Core differentiator for us?"}
    B -- "Yes" --> C["Lean build: invest best people"]
    B -- "No" --> D{"Hard constraints: data residency, compliance?"}
    D --> E["Drop options that fail constraints"]
    E --> F["Shortlist: build, self-host OSS, managed OSS, vendors"]
    C --> F
    F --> G["3-year TCO at projected scale"]
    F --> H["Weighted score: fit, lock-in, security, support"]
    G --> I{"Clear winner?"}
    H --> I
    I -- "No" --> J["Time-boxed PoC on the hardest part"]
    J --> I
    I -- "Yes" --> K["ADR: decision, review threshold, exit plan"]
    K --> L["Revisit when a threshold is crossed"]
```

:::vi
## 3. Câu hỏi đầu tiên: đây có phải năng lực lõi không?

Phân loại mỗi thành phần theo mức độ nó **tạo ra khác biệt cạnh tranh**:

- **Lõi (core, differentiating)**: thứ khiến khách hàng chọn bạn thay vì đối thủ. Với một app giao đồ ăn là thuật toán điều phối tài xế; với một sàn thương mại điện tử ngách là trải nghiệm tìm kiếm và gợi ý đặc thù. **Nên tự xây** và đầu tư người giỏi nhất.
- **Hỗ trợ (supporting)**: cần thiết, đặc thù một phần cho nghiệp vụ, nhưng không tạo khác biệt. Ví dụ: hệ thống quản trị nội bộ, báo cáo. Có thể xây đơn giản hoặc dùng công cụ low-code, framework admin.
- **Hàng hóa (commodity, generic)**: mọi công ty đều cần và giống nhau: xác thực, gửi email, thanh toán, giám sát lỗi, lưu trữ file, CI. **Nên mua hoặc dùng mã nguồn mở** trừ khi có lý do rất đặc biệt.

Cách phân loại này tương ứng với core domain, supporting subdomain và generic subdomain trong [Domain-Driven Design](#/cs-foundations/senior/ddd).

Một phép thử thực tế để phân loại: **"Nếu đối thủ dùng đúng giải pháp này, khách hàng có nhận ra khác biệt không?"** Nếu đối thủ dùng cùng dịch vụ gửi email với bạn, không khách hàng nào quan tâm: đó là hàng hóa. Nếu đối thủ có cùng thuật toán xếp hạng sản phẩm, lợi thế của bạn biến mất: đó là lõi.

Lưu ý: "lõi" là của **công ty bạn**, không phải của ngành. Thanh toán là hàng hóa với hầu hết công ty, nhưng là lõi của một công ty fintech xử lý thanh toán. Và phân loại thay đổi theo thời gian: thứ từng là lõi có thể thành hàng hóa khi thị trường có dịch vụ tốt, và ngược lại, một phần "hàng hóa" có thể thành lõi khi sản phẩm đi sâu vào đó (ví dụ tìm kiếm của một sàn thương mại điện tử khi danh mục lớn lên).
:::
:::en
## 3. The first question: is this a core competency?

Classify each component by how much **competitive differentiation** it creates:

- **Core (differentiating)**: what makes customers choose you over competitors. For a food delivery app, the driver dispatch algorithm; for a niche e-commerce marketplace, its specialized search and recommendations. **Build it** and put your best people on it.
- **Supporting**: necessary and partly business-specific, but not differentiating. E.g. internal admin tools, reporting. Build something simple, or use low-code tools and admin frameworks.
- **Commodity (generic)**: every company needs it and it's the same everywhere: authentication, email, payments, error monitoring, file storage, CI. **Buy it or use open source** unless there's a very special reason.

This maps to the core domain, supporting subdomain and generic subdomain of [Domain-Driven Design](#/cs-foundations/senior/ddd).

A practical test for classifying: **"If a competitor used exactly this solution, would customers notice any difference?"** If a competitor uses the same email service as you, no customer cares: commodity. If a competitor had the same product-ranking algorithm, your advantage would vanish: core.

Note: "core" is relative to **your company**, not the industry. Payments are a commodity for most companies but core for a fintech that processes payments. And classifications change over time: what was core can become a commodity once the market offers good services, and conversely a "commodity" can become core as the product goes deep into it (e.g. a marketplace's search as its catalog grows).
:::

:::vi
## 4. Tổng chi phí sở hữu (TCO), với một ví dụ có số

So sánh "giá thuê bao dịch vụ" với "lương hai kỹ sư trong hai tuần" là so sánh sai. Phải so sánh **tổng chi phí sở hữu trong vài năm** (ví dụ 3 năm), gồm các hạng mục:
:::
:::en
## 4. Total cost of ownership (TCO), with a worked example

Comparing "the service's subscription price" with "two engineers' salary for two weeks" is the wrong comparison. Compare **total cost of ownership over several years** (e.g. 3 years), covering:
:::

| Hạng mục / Item | Tự xây / Build | Mua / Buy |
|---|---|---|
| Chi phí ban đầu / Upfront | Thời gian kỹ sư thiết kế, xây, kiểm thử / Engineering time to design, build, test | Tích hợp, cấu hình, di chuyển dữ liệu / Integration, configuration, data migration |
| Chi phí định kỳ / Recurring | Hạ tầng, bảo trì, vá bảo mật, nâng cấp / Infrastructure, maintenance, security patches, upgrades | Phí thuê bao, phí theo lượng dùng, tăng giá / Subscription, usage fees, price increases |
| Vận hành / Operations | Trực sự cố, giám sát, mở rộng quy mô / On-call, monitoring, scaling | Theo dõi SLA, xử lý khi vendor sự cố / Watching the SLA, handling vendor outages |
| Tuân thủ / Compliance | Tự đạt chuẩn (ví dụ PCI DSS cho dữ liệu thẻ) / Achieve it yourself (e.g. PCI DSS for card data) | Phần lớn do vendor đảm nhận, cần kiểm tra / Largely on the vendor, needs verification |
| Con người / People | Kiến thức tập trung vào vài người, rủi ro khi họ rời đi / Knowledge concentrated in a few people | Kỹ năng phổ biến, tài liệu của vendor / Common skills, vendor docs |
| Chi phí cơ hội / Opportunity cost | Tính năng lõi không được làm / Core features not built | Thấp hơn / Lower |
| Chi phí thoát / Exit cost | Thấp / Low | Có thể cao (lock-in) / Can be high (lock-in) |

:::vi
**Một ví dụ tính từng bước** cho hệ thống xác thực của một sản phẩm đang tăng trưởng. Mọi con số dưới đây là **giả định để minh họa phương pháp**, không phải giá thật của vendor nào; khi làm thật, hãy lấy báo giá và lương thực tế của bạn. Đơn vị là "đơn vị tiền" (ĐV), quy ước chi phí một kỹ sư toàn thời gian (FTE) là 100 ĐV mỗi năm.

Bước 1, **dự báo quy mô**: năm 1 có 50 nghìn người dùng hoạt động hằng tháng (MAU), năm 2 là 150 nghìn, năm 3 là 400 nghìn.

Bước 2, **chi phí tự xây**: xây ban đầu 2 kỹ sư trong 3 tháng (0,5 FTE-năm = 50 ĐV); thêm SSO doanh nghiệp và MFA ở năm 2 (0,3 FTE-năm = 30 ĐV); bảo trì, vá bảo mật, trực sự cố khoảng 0,3 FTE mỗi năm (30 ĐV/năm); hạ tầng 5 ĐV/năm; một đợt kiểm thử bảo mật bên ngoài mỗi năm 10 ĐV.

Bước 3, **chi phí mua**: tích hợp ban đầu 0,1 FTE-năm (10 ĐV); phí giả định 0,2 ĐV cho mỗi nghìn MAU mỗi tháng; quản lý vendor 0,05 FTE mỗi năm (5 ĐV/năm).

Bước 4, **cộng theo năm**:

| Năm | Tự xây | Mua |
|---|---|---|
| 1 | 50 + 30 + 5 + 10 = 95 | 10 + (50 × 0,2 × 12 = 120) + 5 = 135 |
| 2 | 30 + 30 + 5 + 10 = 75 | (150 × 0,2 × 12 = 360) + 5 = 365 |
| 3 | 30 + 5 + 10 = 45 | (400 × 0,2 × 12 = 960) + 5 = 965 |
| **Tổng 3 năm** | **215** | **1.465** |

Bước 5, **thêm chi phí cơ hội**: 0,8 FTE-năm trong năm đầu dồn vào auth là 0,8 FTE-năm không làm sản phẩm lõi. Với startup tìm product-market fit, giá trị của thời gian đó có thể lớn hơn mọi con số trong bảng, và không cộng thẳng vào bảng được; phải trình bày riêng như một rủi ro kinh doanh.

Bước 6, **đọc kết quả, không chỉ đọc tổng**: với các giả định này, mua rẻ hơn khi nhỏ và đắt hơn nhiều khi lớn, vì phí theo MAU tăng tuyến tính còn chi phí tự xây gần như cố định. Điểm hòa vốn nằm đâu đó trong năm 1. Nhưng một Lead sẽ không kết luận "tự xây" ngay, mà hỏi: con số giá theo MAU có đàm phán được ở quy mô lớn không (thường có bậc giá), rủi ro bảo mật của auth tự viết được định giá chưa, và có lựa chọn thứ ba không (thư viện auth mã nguồn mở, tự vận hành một identity server mã nguồn mở). Kết luận hợp lý thường là: **mua để đi nhanh lúc đầu, giữ đường thoát (xuất được người dùng và password hash), và đặt ngưỡng xem xét lại** khi chi phí vượt một mức.

Bài học về phương pháp: **chi phí theo quy mô** là lý do phổ biến nhất khiến quyết định "buy" bị xem lại sau vài năm. Luôn tính TCO ở quy mô **dự kiến**, và thử độ nhạy: nếu tăng trưởng chỉ bằng một nửa dự báo, hoặc gấp đôi, kết luận có đổi không?
:::
:::en
**A worked example, step by step**, for the authentication system of a growing product. Every number below is **an assumption to illustrate the method**, not any vendor's real price; when doing it for real, use actual quotes and salaries. The unit is "money units" (MU), with one full-time engineer (FTE) costing 100 MU per year.

Step 1, **project scale**: year 1 has 50 thousand monthly active users (MAU), year 2 has 150 thousand, year 3 has 400 thousand.

Step 2, **build costs**: initial build by 2 engineers for 3 months (0.5 FTE-years = 50 MU); enterprise SSO and MFA in year 2 (0.3 FTE-years = 30 MU); maintenance, security patches and on-call around 0.3 FTE per year (30 MU/year); infrastructure 5 MU/year; one external security test per year at 10 MU.

Step 3, **buy costs**: initial integration 0.1 FTE-years (10 MU); an assumed fee of 0.2 MU per thousand MAU per month; vendor management 0.05 FTE per year (5 MU/year).

Step 4, **sum by year**:

| Year | Build | Buy |
|---|---|---|
| 1 | 50 + 30 + 5 + 10 = 95 | 10 + (50 × 0.2 × 12 = 120) + 5 = 135 |
| 2 | 30 + 30 + 5 + 10 = 75 | (150 × 0.2 × 12 = 360) + 5 = 365 |
| 3 | 30 + 5 + 10 = 45 | (400 × 0.2 × 12 = 960) + 5 = 965 |
| **3-year total** | **215** | **1,465** |

Step 5, **add opportunity cost**: 0.8 FTE-years in year one spent on auth is 0.8 FTE-years not spent on the core product. For a startup searching for product-market fit, that time may be worth more than every number in the table, and it can't simply be added to it; present it separately as a business risk.

Step 6, **read the result, not just the total**: under these assumptions, buying is cheaper when small and much more expensive when large, because per-MAU fees grow linearly while build costs are nearly fixed. Break-even falls somewhere in year 1. But a Lead wouldn't jump to "build"; they'd ask: is the per-MAU price negotiable at scale (there are usually tiers), has the security risk of homegrown auth been priced in, and is there a third option (an open-source auth library, a self-hosted open-source identity server)? A sensible conclusion is often: **buy to move fast early, keep an exit path (users and password hashes exportable), and set a review threshold** for when costs cross a level.

The methodological lesson: **cost at scale** is the most common reason "buy" decisions get revisited after a few years. Always compute TCO at **projected** scale, and run a sensitivity check: if growth is half the forecast, or double, does the conclusion change?
:::

:::vi
## 5. Ma trận chấm điểm có trọng số

Không phải mọi thứ đều quy ra tiền được: độ phù hợp chức năng, chất lượng hỗ trợ, rủi ro bảo mật, trải nghiệm của đội. **Ma trận chấm điểm có trọng số** biến các yếu tố đó thành một so sánh minh bạch. Các bước:

1. **Chọn tiêu chí** từ yêu cầu (không từ tính năng của vendor yêu thích).
2. **Gán trọng số trước khi chấm**, tổng 100, và thống nhất với các bên liên quan. Làm theo thứ tự này để tránh vô thức chỉnh trọng số cho phương án mình đã thích.
3. **Chấm từng phương án** theo thang 1–5 cho mỗi tiêu chí, kèm **bằng chứng** (kết quả PoC, tài liệu, báo giá), không phải cảm giác.
4. **Nhân và cộng**: điểm tổng = tổng của (trọng số × điểm) / 5, ra thang 100.
5. **Đọc độ chênh**: chênh vài điểm nghĩa là hai phương án ngang nhau, khi đó yếu tố quyết định nên là khả năng đảo ngược và chi phí thoát.

Ví dụ cho bài toán tìm kiếm sản phẩm (điểm minh họa):

| Tiêu chí / Criterion | Trọng số / Weight | Tự vận hành OSS / Self-host OSS | Managed OSS | Vendor SaaS |
|---|---|---|---|---|
| Phù hợp chức năng (ranking tùy biến) / Functional fit (custom ranking) | 30 | 5 | 5 | 3 |
| TCO 3 năm / 3-year TCO | 25 | 4 | 3 | 2 |
| Gánh vận hành cho đội / Operational burden | 20 | 2 | 4 | 5 |
| Lock-in và đường thoát / Lock-in and exit | 15 | 5 | 4 | 2 |
| Bảo mật, tuân thủ / Security, compliance | 10 | 3 | 4 | 4 |
| **Điểm tổng / Total (of 100)** | 100 | (150+100+40+75+30)/5 = **79** | (150+75+80+60+40)/5 = **81** | (90+50+100+30+40)/5 = **62** |

Tự vận hành và managed gần như ngang nhau; vendor SaaS bị loại vì độ phù hợp chức năng và lock-in. Giữa hai phương án còn lại, managed OSS cho phép **chuyển sang tự vận hành sau** với cùng phần mềm nếu chi phí tăng, nên đó là lựa chọn dễ đảo ngược hơn. Ma trận không quyết định thay bạn; nó làm lộ ra giả định để mọi người tranh luận đúng chỗ.
:::
:::en
## 5. The weighted scoring matrix

Not everything can be priced: functional fit, support quality, security risk, team experience. A **weighted scoring matrix** turns those into a transparent comparison. The steps:

1. **Pick criteria** from the requirements (not from your favourite vendor's feature list).
2. **Assign weights before scoring**, totalling 100, agreed with stakeholders. This order avoids unconsciously tuning weights towards the option you already like.
3. **Score each option** 1–5 per criterion, with **evidence** (PoC results, docs, quotes), not gut feel.
4. **Multiply and sum**: total = sum of (weight × score) / 5, on a 100-point scale.
5. **Read the gap**: a few points apart means the options are even, and then reversibility and exit cost should decide.

An example for product search (illustrative scores):

| Tiêu chí / Criterion | Trọng số / Weight | Tự vận hành OSS / Self-host OSS | Managed OSS | Vendor SaaS |
|---|---|---|---|---|
| Phù hợp chức năng (ranking tùy biến) / Functional fit (custom ranking) | 30 | 5 | 5 | 3 |
| TCO 3 năm / 3-year TCO | 25 | 4 | 3 | 2 |
| Gánh vận hành cho đội / Operational burden | 20 | 2 | 4 | 5 |
| Lock-in và đường thoát / Lock-in and exit | 15 | 5 | 4 | 2 |
| Bảo mật, tuân thủ / Security, compliance | 10 | 3 | 4 | 4 |
| **Điểm tổng / Total (of 100)** | 100 | (150+100+40+75+30)/5 = **79** | (150+75+80+60+40)/5 = **81** | (90+50+100+30+40)/5 = **62** |

Self-hosting and managed are nearly tied; the SaaS vendor drops out on functional fit and lock-in. Between the remaining two, managed OSS lets you **move to self-hosting later** with the same software if costs grow, so it's the more reversible choice. The matrix doesn't decide for you; it exposes the assumptions so people argue about the right things.
:::

:::vi
## 6. Lock-in, khả năng đảo ngược và rủi ro vendor

**Quyết định một chiều và hai chiều.** Một cách nghĩ hữu ích (được Jeff Bezos phổ biến): quyết định "cửa hai chiều" có thể đảo ngược rẻ, nên ra nhanh; quyết định "cửa một chiều" đảo ngược rất đắt, nên cần bằng chứng nhiều hơn. Chọn thư viện gửi email sau một interface là cửa hai chiều. Chọn database chính, hay chọn nhà cung cấp auth mà không xuất được password hash, gần như là cửa một chiều.

**Vendor lock-in** có nhiều mức độ. Đánh giá:
- **Dữ liệu**: có xuất được toàn bộ dữ liệu ở định dạng chuẩn không? (Với auth: có xuất được password hash không, ở thuật toán nào? Nếu không, chuyển đi nghĩa là bắt mọi người dùng đặt lại mật khẩu.)
- **API**: chuẩn mở (OpenID Connect, SQL, API tương thích S3, OpenTelemetry) hay API độc quyền?
- **Mức độ thấm vào code**: SDK của vendor được gọi ở hàng trăm chỗ, hay chỉ qua một lớp adapter?

**Giảm lock-in mà không tốn quá nhiều:**
- Bọc vendor sau một **interface của riêng bạn** (ports and adapters) cho các tích hợp quan trọng: gửi email, thanh toán, lưu file. Code nghiệp vụ gọi `PaymentGateway`, không gọi trực tiếp SDK. Khi đổi vendor, chỉ viết adapter mới, rồi chuyển lưu lượng dần qua [feature flag](#/fullstack/senior/feature-flags).
- Ưu tiên vendor hỗ trợ **chuẩn mở**.
- Lưu bản sao các dữ liệu quan trọng phía mình (ví dụ trạng thái đơn hàng, không chỉ tin vào dashboard của vendor).
- Nhưng **đừng trừu tượng hóa quá mức**: viết lớp "hỗ trợ mọi cloud" cho mọi thứ thường tốn kém hơn chính rủi ro lock-in và khiến bạn mất các tính năng tốt nhất của vendor. Chỉ bọc những chỗ có xác suất đổi vendor thật sự.

**Rủi ro vendor**: tình hình tài chính, lịch sử sự cố, SLA và mức bồi thường, nơi lưu trữ dữ liệu (yêu cầu pháp lý về địa điểm lưu dữ liệu), chứng chỉ bảo mật (ví dụ SOC 2, ISO 27001), quy trình thông báo khi có sự cố bảo mật. Với dịch vụ quan trọng, cần **kế hoạch khi vendor sập**: chế độ suy giảm (degraded mode), hàng đợi để xử lý lại sau, hoặc vendor dự phòng.

**Mã nguồn mở tự vận hành** là lựa chọn thứ ba giữa build và buy: không mất phí license, không lock-in vào vendor, nhưng bạn tự chịu chi phí vận hành. Thường có thêm phương án managed cho cùng phần mềm, giúp chuyển đổi giữa tự vận hành và mua dễ hơn. Cần kiểm tra license (một số dự án đã đổi license theo hướng hạn chế hơn trong những năm gần đây).
:::
:::en
## 6. Lock-in, reversibility and vendor risk

**One-way and two-way decisions.** A useful framing (popularized by Jeff Bezos): "two-way door" decisions can be reversed cheaply, so make them fast; "one-way door" decisions are very expensive to reverse, so they need more evidence. Choosing an email library behind an interface is a two-way door. Choosing your main database, or an auth provider that won't export password hashes, is close to a one-way door.

**Vendor lock-in** comes in degrees. Assess:
- **Data**: can you export all of it in a standard format? (For auth: can you export password hashes, and in which algorithm? If not, moving means forcing every user to reset their password.)
- **API**: open standards (OpenID Connect, SQL, S3-compatible APIs, OpenTelemetry) or proprietary?
- **Code penetration**: is the vendor SDK called in hundreds of places, or only through an adapter layer?

**Reducing lock-in without overspending:**
- Wrap vendors behind **your own interface** (ports and adapters) for important integrations: email, payments, file storage. Business code calls `PaymentGateway`, never the SDK directly. Switching vendors then means writing a new adapter and shifting traffic gradually via a [feature flag](#/fullstack/senior/feature-flags).
- Prefer vendors supporting **open standards**.
- Keep your own copy of important data (e.g. order status, rather than trusting only the vendor's dashboard).
- But **don't over-abstract**: a "works on any cloud" layer for everything usually costs more than the lock-in risk itself and loses the vendor's best features. Only wrap where a vendor switch is genuinely likely.

**Vendor risk**: financial health, incident history, SLA and compensation, data location (legal data residency requirements), security certifications (e.g. SOC 2, ISO 27001), security incident notification process. For critical services, have **a plan for when the vendor is down**: a degraded mode, a queue to reprocess later, or a fallback vendor.

**Self-hosted open source** is a third option between build and buy: no license fees, no vendor lock-in, but you carry the operational cost. There's often a managed offering of the same software, making it easier to move between self-hosting and buying. Check the license (some projects have moved to more restrictive licenses in recent years).
:::

```ts
// Port: the business code depends on this, never on a vendor SDK
export interface PaymentGateway {
  createCharge(input: { orderId: string; amountMinor: number; currency: string; idempotencyKey: string }): Promise<{ chargeId: string; status: 'succeeded' | 'pending' | 'failed' }>
  refund(chargeId: string, amountMinor?: number): Promise<void>
}

// Adapter: the only file that knows about the vendor
export class VendorXPaymentGateway implements PaymentGateway {
  constructor(private client: VendorXClient) {}
  async createCharge(input: Parameters<PaymentGateway['createCharge']>[0]) {
    const res = await this.client.charges.create(
      { amount: input.amountMinor, currency: input.currency, metadata: { orderId: input.orderId } },
      { idempotencyKey: input.idempotencyKey },
    )
    return { chargeId: res.id, status: mapStatus(res.status) }
  }
  async refund(chargeId: string, amountMinor?: number) {
    await this.client.refunds.create({ charge: chargeId, amount: amountMinor })
  }
}
```

:::vi
## 7. Chọn tech stack cho sản phẩm mới

Nguyên tắc nổi tiếng **"Choose boring technology"** (Dan McKinley): mỗi tổ chức chỉ có một số "token đổi mới" hạn chế. Hãy tiêu chúng vào nơi tạo khác biệt, còn lại dùng công nghệ "nhàm chán", đã được hiểu rõ, có câu trả lời cho mọi lỗi thường gặp. Lý do bên dưới: mỗi công nghệ mới mang theo những failure mode chưa ai trong đội gặp, và chi phí vận hành của nó (giám sát, nâng cấp, trực sự cố, tuyển người) là **cố định** dù bạn dùng nó nhiều hay ít.

**Tiêu chí chọn stack, theo thứ tự thường quyết định nhất:**
1. **Đội hiện tại biết gì** và thị trường tuyển dụng ở nơi bạn tuyển.
2. **Phù hợp với bài toán**: ứng dụng CRUD nhiều form khác với hệ thống realtime, khác với xử lý dữ liệu nặng.
3. **Hệ sinh thái**: thư viện cho auth, ORM, queue, test, giám sát.
4. **Hạ tầng và vận hành**: đội có năng lực vận hành gì (serverless, container, Kubernetes)?
5. **Số lượng ngôn ngữ và công nghệ**: ít hơn thường tốt hơn. Một stack fullstack TypeScript (React + Node.js) cho phép chia sẻ type và logic validate giữa client và server (xem [Validation dùng chung](#/fullstack/junior/shared-validation)) và luân chuyển người dễ hơn; đổi lại có thể không tối ưu cho tác vụ tính toán nặng.

**Một stack khởi đầu hợp lý cho đa số sản phẩm web** thường gồm: một framework web phổ biến mà đội thành thạo, một database quan hệ (PostgreSQL hoặc MySQL), cache và queue khi thật sự cần, dịch vụ managed cho auth, email, thanh toán, giám sát lỗi, và một nền tảng deploy đơn giản. **Bắt đầu bằng modular monolith**, chưa cần microservices (xem [Kiểu kiến trúc](#/cs-foundations/senior/architecture-styles)).

**Khi muốn đưa một công nghệ mới vào**, đi qua các bước: viết rõ vấn đề mà stack hiện tại không giải quyết được (không phải "công nghệ X đang hot"); thử trên một phạm vi nhỏ, dễ gỡ bỏ; đặt tiêu chí thành công đo được và thời hạn đánh giá; chỉ mở rộng khi đạt tiêu chí, và có người chịu trách nhiệm vận hành nó lâu dài. Ghi lại quyết định stack bằng [ADR](#/cs-foundations/lead/adr), kèm điều kiện xem xét lại.
:::
:::en
## 7. Choosing a tech stack for a new product

The well-known principle **"Choose boring technology"** (Dan McKinley): every organization has a limited number of "innovation tokens". Spend them where you differentiate, and use "boring", well-understood technology elsewhere, where every common failure already has an answer. The reasoning underneath: each new technology brings failure modes nobody on the team has seen, and its operational cost (monitoring, upgrades, on-call, hiring) is **fixed** whether you use it a lot or a little.

**Stack criteria, roughly in order of how often they decide:**
1. **What the current team knows**, and the hiring market where you hire.
2. **Fit for the problem**: a form-heavy CRUD app differs from a real-time system, which differs from heavy data processing.
3. **Ecosystem**: libraries for auth, ORM, queues, testing, monitoring.
4. **Infrastructure and operations**: what can the team operate (serverless, containers, Kubernetes)?
5. **Number of languages and technologies**: fewer is usually better. A fullstack TypeScript stack (React + Node.js) lets you share types and validation between client and server (see [Shared validation](#/fullstack/junior/shared-validation)) and move people around more easily; the trade-off is it may not be optimal for heavy computation.

**A sensible starting stack for most web products** usually includes: a popular web framework the team knows well, a relational database (PostgreSQL or MySQL), cache and queues only when truly needed, managed services for auth, email, payments and error monitoring, and a simple deployment platform. **Start with a modular monolith**, not microservices (see [Architecture styles](#/cs-foundations/senior/architecture-styles)).

**When you want to introduce a new technology**, go through these steps: state the problem the current stack can't solve (not "technology X is hot"); try it in a small, easily removable scope; set measurable success criteria and an evaluation date; expand only if the criteria are met and someone owns operating it long-term. Record the stack decision in an [ADR](#/cs-foundations/lead/adr) with conditions for revisiting.
:::

:::vi
## 8. PoC, ADR và tình huống thực tế

**PoC (proof of concept) đúng cách:**
- **Giới hạn thời gian** (ví dụ một đến hai tuần) và mục tiêu rõ: trả lời một câu hỏi cụ thể, không phải "thử xem sao".
- **Chọn phần khó nhất và rủi ro nhất**, không phải phần demo đẹp: luồng SSO doanh nghiệp với IdP của khách hàng, webhook thanh toán khi bị retry, xuất dữ liệu ra khỏi vendor.
- **Định nghĩa trước tiêu chí đạt/không đạt**. PoC kết thúc với một trong ba kết luận: đạt, không đạt, hoặc cần thêm thông tin cụ thể nào.
- Code PoC thường **bị vứt đi**; đừng để nó lặng lẽ thành production.

**ADR cho quyết định build/buy** nên có: bối cảnh và ràng buộc, các phương án đã xét, TCO và ma trận chấm điểm, quyết định, hệ quả (gồm rủi ro chấp nhận), **ngưỡng xem xét lại** (ví dụ "chi phí vượt X mỗi tháng", "cần tính năng Y mà vendor không có", "vendor đổi điều khoản dữ liệu") và **kế hoạch thoát** tóm tắt.

**Tình huống A: startup giai đoạn đầu cần đăng nhập, gồm cả Google và email.** Đây là hàng hóa. Dùng dịch vụ auth managed hoặc thư viện auth mã nguồn mở trưởng thành của framework. Không tự viết lưu mật khẩu và quản lý phiên từ đầu. Kiểm tra khả năng xuất người dùng và password hash để giữ đường thoát, đặt ngưỡng xem xét lại theo MAU như ví dụ TCO ở mục 4. Kiến thức auth nền tảng xem [Auth end-to-end](#/fullstack/junior/auth-end-to-end).

**Tình huống B: công ty đã lớn, hóa đơn dịch vụ tìm kiếm tăng mạnh theo lượng truy vấn.** Trước khi nói "tự xây", tìm nguyên nhân tăng (tăng trưởng thật, dùng lãng phí như gọi tìm kiếm cho mỗi phím gõ không debounce, hay vendor đổi giá) vì tối ưu cách dùng đôi khi giải quyết phần lớn. Rồi tính TCO thực tế: chi phí hiện tại và dự báo, so với tự vận hành một search engine mã nguồn mở (hạ tầng, ít nhất một phần thời gian của kỹ sư có kinh nghiệm, trực sự cố). Nếu tìm kiếm đã trở thành năng lực lõi (cần ranking tùy biến sâu), tự vận hành có thể hợp lý. Chuyển đổi dần: chạy song song, so sánh kết quả tìm kiếm giữa hai hệ thống (shadow traffic), chuyển lưu lượng từng phần qua feature flag, giữ vendor cũ tới khi hệ thống mới ổn định.

**Tình huống C: kỹ sư đề xuất tự xây hệ thống feature flag "vì đơn giản lắm".** Phiên bản đầu đơn giản thật, nhưng sau đó sẽ cần: targeting theo nhóm người dùng, phần trăm rollout ổn định, audit log, giao diện cho product, SDK cho nhiều nền tảng, độ trễ thấp và không làm sập app khi dịch vụ flag lỗi. So với các dịch vụ hoặc dự án mã nguồn mở hiện có, thường không đáng tự xây trừ khi nhu cầu rất đơn giản và ổn định. Cách phản hồi tốt của Lead: không bác bỏ, mà cùng kỹ sư liệt kê yêu cầu 12 tháng tới và ước lượng chi phí bảo trì, để chính họ thấy bức tranh đầy đủ.
:::
:::en
## 8. PoCs, ADRs and real scenarios

**Doing a PoC (proof of concept) right:**
- **Time-boxed** (e.g. one to two weeks) with a clear goal: answer one specific question, not "let's see".
- **Pick the hardest, riskiest part**, not the pretty demo: an enterprise SSO flow with the customer's IdP, payment webhooks under retries, exporting data out of the vendor.
- **Define pass/fail criteria up front**. A PoC ends with one of three conclusions: pass, fail, or a specific piece of missing information.
- PoC code is usually **thrown away**; don't let it quietly become production.

**An ADR for a build/buy decision** should include: context and constraints, options considered, TCO and the scoring matrix, the decision, consequences (including accepted risks), **review thresholds** (e.g. "cost exceeds X per month", "we need feature Y the vendor lacks", "the vendor changes its data terms") and a short **exit plan**.

**Scenario A: an early-stage startup needs sign-in, with Google and email.** This is a commodity. Use a managed auth service or the framework's mature open-source auth library. Don't hand-write password storage and session management. Verify you can export users and password hashes to keep an exit path, and set an MAU-based review threshold as in section 4's TCO example. Auth fundamentals are in [Auth end to end](#/fullstack/junior/auth-end-to-end).

**Scenario B: a larger company's search bill grows sharply with query volume.** Before saying "build", find the cause (genuine growth, wasteful usage like searching on every keystroke without debouncing, or a vendor price change), since optimizing usage sometimes solves most of it. Then compute real TCO: current and projected cost versus self-hosting an open-source search engine (infrastructure, at least part of an experienced engineer's time, on-call). If search has become core (deep custom ranking), self-hosting may make sense. Migrate gradually: run both in parallel, compare results between systems (shadow traffic), shift traffic in stages via a feature flag, and keep the old vendor until the new system is stable.

**Scenario C: an engineer proposes building a feature flag system "because it's simple".** The first version is simple, but next you'll need: user-group targeting, stable percentage rollouts, audit logs, a UI for product, SDKs for several platforms, low latency and not crashing the app when the flag service fails. Compared with existing services or open-source projects, it's usually not worth building unless needs are very simple and stable. A good Lead response: don't dismiss it; list the next 12 months of requirements together and estimate maintenance cost, so the engineer sees the full picture themselves.
:::

:::vi
## 9. Lỗi hay gặp

- **So sánh giá thuê bao với chi phí xây ban đầu**, bỏ qua bảo trì, vận hành và chi phí cơ hội.
- **Tự xây thứ hàng hóa** (auth, thanh toán, mã hóa) vì "thú vị" hoặc vì nghĩ mình làm tốt hơn.
- **Mua thứ là năng lực lõi** rồi bị giới hạn đúng ở chỗ cần khác biệt.
- **Không tính chi phí ở quy mô lớn** và không thử độ nhạy, bị sốc hóa đơn khi sản phẩm tăng trưởng.
- **Gán trọng số sau khi đã chấm điểm**, biến ma trận thành công cụ hợp thức hóa lựa chọn có sẵn.
- **Không kiểm tra đường thoát** (xuất dữ liệu) trước khi ký hợp đồng.
- **Trừu tượng hóa mọi vendor** để "phòng khi đổi", tốn nhiều hơn chính rủi ro lock-in.
- **Không ghi ngưỡng xem xét lại**, nên quyết định cũ sống mãi dù bối cảnh đã đổi.
- **Chọn stack theo xu hướng** hoặc dùng quá nhiều ngôn ngữ, cơ sở dữ liệu cho một đội nhỏ.
:::
:::en
## 9. Common mistakes

- **Comparing subscription price with initial build cost**, ignoring maintenance, operations and opportunity cost.
- **Building commodities** (auth, payments, cryptography) because it's "fun" or you think you'll do it better.
- **Buying a core competency** and then being limited exactly where you need to differentiate.
- **Not costing at scale** and not running sensitivity checks, then getting bill shock as the product grows.
- **Assigning weights after scoring**, turning the matrix into a way to justify a choice already made.
- **Not checking the exit path** (data export) before signing.
- **Abstracting every vendor** "in case we switch", costing more than the lock-in risk itself.
- **Not recording review thresholds**, so old decisions live forever after the context has changed.
- **Choosing a stack by trend** or using too many languages and databases for a small team.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Bạn quyết định build hay buy như thế nào? / How do you decide between build and buy?</summary>

:::vi
Tôi đi theo thứ tự từ câu hỏi rẻ tới câu hỏi đắt. Trước tiên: thành phần này có phải năng lực lõi tạo khác biệt không; phép thử là nếu đối thủ dùng đúng giải pháp này thì khách hàng có nhận ra không. Sau đó loại các phương án vi phạm ràng buộc cứng như nơi lưu dữ liệu hay tuân thủ. Với danh sách ngắn còn lại, tôi tính TCO ba năm ở quy mô dự kiến, gồm bảo trì, vận hành, tuân thủ và chi phí cơ hội, có thử độ nhạy theo tăng trưởng; và chấm điểm có trọng số cho những yếu tố không quy ra tiền, với trọng số chốt trước khi chấm. Tôi đánh giá lock-in và khả năng đảo ngược: quyết định càng một chiều càng cần bằng chứng. Nếu chưa rõ thì PoC có giới hạn thời gian với phần khó nhất. Cuối cùng ghi ADR với ngưỡng xem xét lại và kế hoạch thoát.
:::
:::en
I go from cheap questions to expensive ones. First: is this a differentiating core competency; the test is whether customers would notice if a competitor used exactly this solution. Then I drop options that violate hard constraints like data residency or compliance. For the remaining shortlist, I compute three-year TCO at projected scale, including maintenance, operations, compliance and opportunity cost, with a sensitivity check on growth; and I weighted-score the factors that can't be priced, with weights fixed before scoring. I assess lock-in and reversibility: the more one-way the decision, the more evidence it needs. If it's still unclear, a time-boxed PoC of the hardest part. Finally, an ADR with review thresholds and an exit plan.
:::

</details>

<details>
<summary>Q2. Làm sao giảm rủi ro vendor lock-in mà không tốn quá nhiều công? / How do you reduce vendor lock-in without overspending effort?</summary>

:::vi
Tôi chỉ bọc những tích hợp quan trọng và có khả năng đổi thật sự, như thanh toán, email, lưu file, sau một interface của riêng mình, để code nghiệp vụ không gọi trực tiếp SDK của vendor; khi đổi chỉ cần adapter mới và chuyển lưu lượng dần bằng feature flag. Tôi ưu tiên vendor hỗ trợ chuẩn mở như OpenID Connect, API tương thích S3, OpenTelemetry. Trước khi ký, tôi kiểm tra khả năng xuất toàn bộ dữ liệu, với auth là cả password hash. Tôi giữ bản sao dữ liệu quan trọng phía mình. Nhưng tôi không viết lớp trừu tượng "chạy trên mọi cloud" cho mọi thứ, vì cái giá thường lớn hơn rủi ro và làm mất các tính năng tốt nhất của vendor.
:::
:::en
I only wrap integrations that matter and might genuinely change, like payments, email and file storage, behind my own interface so business code never calls the vendor SDK directly; switching then means a new adapter and gradually shifting traffic with a feature flag. I prefer vendors supporting open standards like OpenID Connect, S3-compatible APIs and OpenTelemetry. Before signing, I verify full data export, including password hashes for auth. I keep my own copy of important data. But I don't build a "runs on any cloud" abstraction for everything, because the cost usually exceeds the risk and loses the vendor's best features.
:::

</details>

<details>
<summary>Q3. Bạn chọn tech stack nào cho một sản phẩm web mới với đội 5 người, và vì sao? / What stack would you choose for a new web product with a 5-person team, and why?</summary>

:::vi
Tôi chọn những gì đội đã thành thạo, theo nguyên tắc choose boring technology, vì chi phí vận hành mỗi công nghệ là cố định và đội 5 người không gánh nổi nhiều. Nếu đội mạnh TypeScript, tôi chọn một stack fullstack TypeScript với một framework phổ biến, PostgreSQL làm database chính, chia sẻ type và validation giữa client và server. Kiến trúc là modular monolith, deploy trên nền tảng đơn giản mà đội vận hành được. Auth, email, thanh toán và giám sát lỗi dùng dịch vụ managed hoặc thư viện trưởng thành. Cache và queue chỉ thêm khi có nhu cầu đo được. Tôi để dành "token đổi mới" cho đúng phần tạo khác biệt của sản phẩm, và ghi lại quyết định bằng ADR kèm điều kiện xem xét lại.
:::
:::en
I'd choose what the team already knows well, following choose boring technology, because each technology's operational cost is fixed and a 5-person team can't carry many. If the team is strong in TypeScript, a fullstack TypeScript stack with a popular framework, PostgreSQL as the main database, sharing types and validation between client and server. Architecture: a modular monolith on a simple deployment platform the team can run. Auth, email, payments and error monitoring via managed services or mature libraries. Cache and queues only when there's a measured need. I'd save the "innovation tokens" for the part of the product that differentiates, and record the decision in an ADR with conditions for revisiting.
:::

</details>

<details>
<summary>Q4. Hóa đơn của một dịch vụ bên thứ ba tăng gấp ba trong một năm. Lãnh đạo hỏi có nên tự xây không. Bạn trả lời thế nào? / A third-party service bill tripled in a year. Leadership asks whether to build it in-house. How do you answer?</summary>

:::vi
Tôi không trả lời ngay có hay không. Đầu tiên tôi tìm hiểu vì sao tăng: do lượng dùng tăng hợp lý, do dùng lãng phí có thể tối ưu, hay do vendor đổi giá; đôi khi tối ưu cách dùng hoặc đàm phán lại bậc giá đã giải quyết phần lớn. Sau đó tôi tính TCO ba năm của các phương án ở quy mô dự báo: tiếp tục mua, managed của một giải pháp mã nguồn mở, tự vận hành, hoặc tự xây, gồm hạ tầng, số kỹ sư để xây và duy trì, trực sự cố, rủi ro và chi phí cơ hội, có thử độ nhạy. Tôi cũng xét thành phần này có đang trở thành năng lực lõi không. Tôi trình bày các phương án với con số, rủi ro và đề xuất; nếu chuyển đổi thì làm dần, chạy song song, so sánh kết quả, có đường lùi, và ghi ADR với ngưỡng xem xét lại.
:::
:::en
I don't answer yes or no immediately. First I find out why it grew: legitimate usage growth, wasteful usage that can be optimized, or a vendor price change; sometimes optimizing usage or renegotiating tiers solves most of it. Then I compute three-year TCO for the options at projected scale: keep buying, a managed open-source option, self-hosting, or building, covering infrastructure, engineers to build and maintain, on-call, risk and opportunity cost, with a sensitivity check. I also consider whether this component is becoming core. I present the options with numbers, risks and a recommendation; if we switch, it's gradual, run in parallel with result comparison and a way back, recorded in an ADR with review thresholds.
:::

</details>

<details>
<summary>Q5. Hai phương án có điểm ma trận gần bằng nhau. Bạn quyết định thế nào? / Two options score almost the same in the matrix. How do you decide?</summary>

:::vi
Khi chênh lệch nhỏ hơn độ không chắc chắn của chính các điểm số, ma trận đã làm xong việc của nó: cho thấy hai phương án tương đương với các giả định hiện tại. Lúc đó tôi chọn theo khả năng đảo ngược và chi phí thoát: phương án nào cho phép đổi ý rẻ hơn nếu giả định sai, ví dụ managed của mã nguồn mở có thể chuyển sang tự vận hành với cùng phần mềm. Nếu vẫn ngang, tôi xem tiêu chí nào có trọng số lớn mà điểm dựa trên cảm tính, và làm một PoC nhỏ để có bằng chứng cho đúng tiêu chí đó. Tôi cũng hỏi đội sẽ vận hành nó thích phương án nào, vì sự cam kết của người vận hành ảnh hưởng kết quả thật. Quyết định và lý do được ghi vào ADR.
:::
:::en
When the gap is smaller than the uncertainty in the scores themselves, the matrix has done its job: it shows the options are equivalent under current assumptions. Then I decide on reversibility and exit cost: which option makes changing our mind cheaper if an assumption is wrong, e.g. a managed open-source offering that can move to self-hosting with the same software. If still tied, I look for a heavily weighted criterion whose scores rest on gut feel, and run a small PoC to get evidence for exactly that criterion. I also ask the team who'll operate it which they prefer, since the operators' commitment affects real outcomes. The decision and reasoning go into an ADR.
:::

</details>

:::vi
## 11. Tóm tắt

- Code tự viết là khoản nợ dài hạn; mua cũng có giá: chi phí theo quy mô và lock-in.
- Đi theo thứ tự: lõi hay không, ràng buộc cứng, danh sách ngắn, TCO và ma trận có trọng số, lock-in và khả năng đảo ngược, PoC, ADR.
- Phân loại lõi, hỗ trợ, hàng hóa bằng phép thử "khách hàng có nhận ra nếu đối thủ dùng y hệt không".
- TCO nhiều năm ở quy mô dự kiến, gồm vận hành, tuân thủ và chi phí cơ hội; thử độ nhạy theo tăng trưởng.
- Ma trận chấm điểm: chốt trọng số trước khi chấm, chấm bằng bằng chứng; khi ngang nhau, chọn phương án dễ đảo ngược hơn.
- Giảm lock-in có chọn lọc bằng interface của mình và chuẩn mở; luôn kiểm tra đường thoát dữ liệu.
- Chọn stack "nhàm chán" mà đội thành thạo, ít công nghệ, bắt đầu bằng modular monolith; ghi ADR với ngưỡng xem xét lại.
:::
:::en
## 11. Summary

- Code you write is a long-term debt; buying has a price too: cost at scale and lock-in.
- Follow the order: core or not, hard constraints, shortlist, TCO and a weighted matrix, lock-in and reversibility, PoC, ADR.
- Classify core, supporting and commodity with the test "would customers notice if a competitor used exactly this?".
- Multi-year TCO at projected scale, including operations, compliance and opportunity cost; run a sensitivity check on growth.
- Scoring matrix: fix weights before scoring and score with evidence; when tied, choose the more reversible option.
- Reduce lock-in selectively with your own interfaces and open standards; always verify the data exit path.
- Choose a "boring" stack the team knows, with few technologies, starting as a modular monolith; record ADRs with review thresholds.
:::
