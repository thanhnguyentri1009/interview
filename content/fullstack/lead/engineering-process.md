---
title_vi: "Quy trình phát triển: code review, release, on-call"
title_en: "Development process: code review, releases, on-call"
summary_vi: "Quy trình tốt giúp đội giao nhanh mà vẫn ổn định; quy trình tệ biến mọi thứ thành chờ đợi hoặc sự cố. Bài này thiết kế ba trụ cột của quy trình phát triển ở cấp Lead: code review hiệu quả (với phân rã lead time để thấy thời gian thực sự mất ở đâu), pipeline release an toàn từng bước với canary và rollback, và on-call bền vững với cảnh báo theo error budget, vòng đời sự cố và postmortem không đổ lỗi."
summary_en: "A good process lets a team ship fast and stay stable; a bad one turns everything into waiting or incidents. This designs the three pillars of a development process at lead level: effective code review (with a lead-time breakdown showing where time really goes), a step-by-step safe release pipeline with canaries and rollback, and sustainable on-call with error-budget alerting, the incident lifecycle and blameless postmortems."
tags: leadership, process, code-review, release, on-call, incident, fullstack, lead, interview
---

:::vi
## 1. Vấn đề: tốc độ và ổn định không phải đánh đổi bắt buộc

Nhiều đội tin rằng muốn ổn định thì phải chậm: release mỗi tháng một lần, mọi thay đổi phải qua ba người duyệt, đóng băng code một tuần trước release. Kết quả thường ngược lại: mỗi release gom rất nhiều thay đổi nên rủi ro cao hơn, khi có lỗi thì khó biết thay đổi nào gây ra, và áp lực "phải kịp chuyến tàu" làm người ta vội vàng.

Nghiên cứu DORA (DevOps Research and Assessment) qua nhiều năm khảo sát cho thấy các đội hiệu quả cao thường **vừa deploy thường xuyên hơn vừa có tỷ lệ thay đổi gây lỗi thấp hơn và khôi phục nhanh hơn**. Tốc độ và ổn định có thể đi cùng nhau khi quy trình được thiết kế để **mỗi thay đổi nhỏ, được kiểm tra tự động, phát hành dần và dễ hoàn tác**. Các chỉ số cụ thể xem [Đo lường hiệu quả engineering (DORA)](#/cs-foundations/lead/engineering-metrics).

Lead chịu trách nhiệm thiết kế quy trình đó cho đội. Bài này đi qua ba trụ cột: **code review**, **release**, và **on-call cùng quản lý sự cố**, và giải thích vì sao từng quy tắc tồn tại, để bạn bảo vệ được nó trước đội và điều chỉnh được khi bối cảnh khác. Pipeline CI/CD cụ thể xem [CI/CD cho fullstack](#/fullstack/middle/ci-cd-fullstack); chuẩn hóa nhiều team frontend xem [Chuẩn hóa code và quy trình nhiều team](#/frontend/lead/frontend-standards).
:::
:::en
## 1. The problem: speed and stability aren't a forced trade-off

Many teams believe stability requires slowness: release monthly, three approvers per change, a code freeze a week before release. The result is often the opposite: each release bundles many changes so risk is higher, when something breaks it's hard to know which change caused it, and the pressure to "make the train" makes people rush.

Years of DORA (DevOps Research and Assessment) surveys show that high-performing teams typically **deploy more often and also have lower change failure rates and faster recovery**. Speed and stability can coexist when the process is designed so that **each change is small, automatically checked, released gradually and easy to undo**. For the specific metrics see [Measuring engineering effectiveness (DORA)](#/cs-foundations/lead/engineering-metrics).

The Lead is responsible for designing that process. This article covers three pillars: **code review**, **releases**, and **on-call with incident management**, and explains why each rule exists, so you can defend it to the team and adapt it when the context differs. For the CI/CD pipeline itself see [CI/CD for fullstack](#/fullstack/middle/ci-cd-fullstack); for standardizing across frontend teams see [Code and process standards across teams](#/frontend/lead/frontend-standards).
:::

:::vi
## 2. Vì sao thay đổi nhỏ an toàn hơn: cơ chế bên dưới

Trước khi đặt quy tắc, cần hiểu vì sao "nhỏ và thường xuyên" thắng "lớn và hiếm". Có ba cơ chế:

**1. Xác suất lỗi cộng dồn theo kích thước lô.** Giả sử mỗi thay đổi độc lập có 2% khả năng gây lỗi ở production (con số minh họa). Một release gom 1 thay đổi có 2% khả năng có lỗi. Một release gom 30 thay đổi có xác suất ít nhất một lỗi xấp xỉ 1 − 0,98³⁰ ≈ 45%. Tổng số lỗi trong một tháng có thể như nhau, nhưng release lớn biến gần **mọi** lần release thành một sự kiện có lỗi.

**2. Thời gian tìm nguyên nhân tăng theo kích thước lô.** Release có 1 thay đổi lỗi thì nguyên nhân hiển nhiên, rollback ngay. Release có 30 thay đổi lỗi thì phải điều tra: thay đổi nào? Tương tác giữa hai thay đổi? Trong lúc đó, người dùng tiếp tục bị ảnh hưởng. Đây là lý do thời gian khôi phục (một chỉ số DORA) tốt lên khi tần suất deploy tăng.

**3. Rollback lô lớn kéo theo thiệt hại phụ.** Rollback một release 30 thay đổi để gỡ 1 lỗi nghĩa là gỡ cả 29 tính năng và bản sửa lỗi khác, có thể đã được thông báo cho khách hàng. Đội ngần ngại rollback, nên chọn "sửa tiến" (fix forward) dưới áp lực, thường tạo thêm lỗi.

Hệ quả: mọi quy tắc ở các mục sau đều phục vụ một mục tiêu: **làm cho thay đổi nhỏ trở nên rẻ** (review nhanh, pipeline tự động, deploy một nút) và **làm cho mỗi thay đổi dễ hoàn tác** (feature flag, migration tương thích ngược, rollback đã thử).
:::
:::en
## 2. Why small changes are safer: the mechanisms underneath

Before setting rules, understand why "small and frequent" beats "large and rare". There are three mechanisms:

**1. Failure probability compounds with batch size.** Suppose each independent change has a 2% chance of causing a production problem (an illustrative number). A one-change release has a 2% chance of a problem. A 30-change release has roughly 1 − 0.98³⁰ ≈ 45% chance of at least one. The monthly total of bugs may be the same, but large releases make nearly **every** release an incident.

**2. Time to find the cause grows with batch size.** A one-change release that breaks has an obvious cause; roll back immediately. A 30-change release that breaks needs investigation: which change? An interaction between two? Meanwhile users keep suffering. That's why time to restore (a DORA metric) improves as deploy frequency rises.

**3. Rolling back a large batch causes collateral damage.** Rolling back a 30-change release to remove one bug removes 29 other features and fixes, possibly already announced to customers. Teams hesitate to roll back and choose to "fix forward" under pressure, which often adds bugs.

The consequence: every rule in the following sections serves one goal: **make small changes cheap** (fast reviews, automated pipelines, one-click deploys) and **make each change easy to undo** (feature flags, backward-compatible migrations, tested rollbacks).
:::

:::vi
## 3. Code review: mục tiêu, nguyên tắc, và thời gian thực sự mất ở đâu

**Code review để làm gì?** Theo thứ tự quan trọng:
1. **Chia sẻ hiểu biết**: ít nhất hai người hiểu mỗi phần code, giảm rủi ro "chỉ một người biết".
2. **Phát hiện vấn đề thiết kế và logic** mà test không bắt được: thiết kế khó mở rộng, trường hợp biên bị bỏ sót, rủi ro bảo mật, vấn đề hiệu năng.
3. **Giữ codebase nhất quán** và dễ bảo trì.

Code review **không** phải công cụ chính để tìm bug (đó là việc của test) hay để tranh luận style (đó là việc của formatter và linter).

**Phân rã lead time của một thay đổi.** Lead time cho thay đổi là khoảng từ commit tới khi chạy ở production. Khi đội than "giao chậm", hãy đo từng đoạn thay vì đoán. Một ví dụ điển hình (số minh họa cho một PR trung bình của một đội):

| Đoạn | Thời gian | Bản chất |
|---|---|---|
| Viết code tới mở PR | 1 ngày | làm việc |
| Mở PR tới review đầu tiên | 1,5 ngày | **chờ** |
| Sửa theo review, chờ review lại | 1 ngày | phần lớn là chờ |
| Duyệt tới merge (CI chạy, chờ rebase) | 0,5 ngày | chờ |
| Merge tới deploy production | 3 ngày (chờ đợt release hằng tuần) | **chờ** |
| **Tổng** | **7 ngày**, trong đó khoảng 1 ngày là làm việc thật | |

Nhìn bảng sẽ thấy: tối ưu tốc độ gõ code gần như vô nghĩa; hai đòn bẩy lớn nhất là **thời gian chờ review** và **thời gian chờ deploy**. Cũng thấy vì sao PR lớn tệ: PR 1.500 dòng nằm chờ lâu hơn (không ai muốn mở), nhận review hời hợt, và nhiều vòng sửa hơn.

**Nguyên tắc cho người viết PR:**
- **PR nhỏ**, một mục đích. Tách refactor ra khỏi thay đổi hành vi, để người review không phải tìm một thay đổi logic giữa 400 dòng đổi tên.
- **Mô tả rõ**: vì sao thay đổi, thay đổi gì, cách kiểm tra, ảnh chụp cho UI, rủi ro và cách rollback.
- Tự review diff của mình trước khi nhờ người khác.

**Nguyên tắc cho người review:**
- **Phản hồi nhanh**: đặt kỳ vọng rõ (ví dụ phản hồi đầu tiên trong một ngày làm việc). Review của đồng đội thường quan trọng hơn bắt đầu việc mới của mình, vì nó gỡ tắc cho người khác.
- **Phân biệt mức độ**: dùng tiền tố như `blocking:`, `suggestion:`, `nit:`, `question:` để người viết biết cái nào bắt buộc sửa.
- **Review code, không review người**. Hỏi thay vì ra lệnh ("Nếu danh sách rỗng thì sao?"), giải thích lý do, và khen cái làm tốt.
- **Tiêu chuẩn là "code tốt hơn trước"**, không phải "hoàn hảo theo ý tôi". Đừng chặn PR vì sở thích cá nhân.

**Ai review?** CODEOWNERS cho phần code nhạy cảm (thanh toán, auth, hạ tầng). Một người duyệt là đủ cho hầu hết thay đổi; yêu cầu hai người cho phần rủi ro cao. Luân phiên người review để chia sẻ hiểu biết, tránh một người thành nút thắt.
:::
:::en
## 3. Code review: goals, principles, and where time really goes

**What is code review for?** In order of importance:
1. **Sharing knowledge**: at least two people understand each part of the code, reducing "only one person knows" risk.
2. **Catching design and logic problems** tests won't: designs that won't extend, missed edge cases, security risks, performance issues.
3. **Keeping the codebase consistent** and maintainable.

Code review is **not** the main tool for finding bugs (that's tests) or debating style (that's formatters and linters).

**Breaking down a change's lead time.** Lead time for changes runs from commit to running in production. When a team complains "we ship slowly", measure each segment rather than guessing. A typical example (illustrative numbers for a team's average PR):

| Segment | Time | Nature |
|---|---|---|
| Writing code to opening the PR | 1 day | work |
| PR opened to first review | 1.5 days | **waiting** |
| Addressing review, waiting for re-review | 1 day | mostly waiting |
| Approved to merged (CI, waiting to rebase) | 0.5 days | waiting |
| Merged to production deploy | 3 days (waiting for the weekly release) | **waiting** |
| **Total** | **7 days**, of which about 1 day is real work | |

The table shows that optimizing typing speed is nearly pointless; the two biggest levers are **review wait time** and **deploy wait time**. It also shows why large PRs hurt: a 1,500-line PR waits longer (nobody wants to open it), gets shallow review, and needs more rounds.

**Principles for PR authors:**
- **Small PRs** with one purpose. Separate refactors from behaviour changes, so reviewers don't have to hunt for a logic change among 400 lines of renames.
- **Clear descriptions**: why, what changed, how to test, screenshots for UI, risks and how to roll back.
- Review your own diff before asking others.

**Principles for reviewers:**
- **Respond quickly**: set a clear expectation (e.g. a first response within one working day). Reviewing a teammate's work is often more important than starting your own next task, because it unblocks someone else.
- **Signal severity**: prefixes like `blocking:`, `suggestion:`, `nit:`, `question:` tell the author what must change.
- **Review the code, not the person**. Ask rather than command ("What happens if the list is empty?"), explain why, and praise what's done well.
- **The bar is "better than before"**, not "perfect by my taste". Don't block PRs on personal preference.

**Who reviews?** CODEOWNERS for sensitive code (payments, auth, infrastructure). One approver is enough for most changes; require two for high-risk areas. Rotate reviewers to spread knowledge and avoid one person becoming a bottleneck.
:::

```markdown
<!-- .github/pull_request_template.md -->
## Why
<!-- The problem or ticket. What outcome does this change serve? -->

## What changed
<!-- Short summary. Call out anything reviewers should look at closely. -->

## How to test
<!-- Steps, test data, screenshots or a video for UI changes. -->

## Risk and rollout
- [ ] Behind a feature flag: `flag-name` / not needed
- [ ] DB migration is backward compatible (expand → migrate → contract)
- [ ] Rollback plan: revert / turn off flag / other: ...
- [ ] Logs, metrics or alerts added for the new path
```

:::vi
## 4. Pipeline release, từng bước

**Trunk-based development**: mọi người merge vào nhánh chính (main) thường xuyên, ít nhất mỗi ngày hoặc vài ngày, qua các nhánh ngắn hạn. Code chưa hoàn chỉnh nằm sau [feature flag](#/fullstack/senior/feature-flags). Ưu điểm: ít conflict lớn, main luôn phản ánh thực tế, phù hợp với deploy liên tục. Ngược lại là **nhánh tính năng sống lâu** (hàng tuần, hàng tháng): merge đau đớn, tích hợp muộn. Các mô hình như GitFlow có nhánh develop và release riêng vẫn hợp lý cho phần mềm phát hành theo phiên bản (thư viện, app cài đặt), nhưng thường nặng nề cho web app deploy liên tục. Kỹ năng Git cụ thể xem [Git nâng cao](#/cs-foundations/junior/git-advanced).

**Tách deploy khỏi release.** **Deploy** là đưa code lên production; **release** là bật tính năng cho người dùng. Nhờ feature flag, deploy có thể diễn ra nhiều lần mỗi ngày mà người dùng không thấy gì; release là quyết định sản phẩm, có thể bật dần và tắt ngay.

Sơ đồ dưới đây là đường đi của một thay đổi, với các điểm có thể dừng và quay lại:
1. **PR mở**: CI chạy các **cổng tự động** (quality gates): lint, type check, unit và integration test, build, quét bảo mật dependency, kiểm tra migration. Không có cổng nào phụ thuộc vào "nhớ làm".
2. **Review và merge** vào main.
3. **Build artifact một lần** (ví dụ container image có tag theo commit). Mọi môi trường sau đó dùng **đúng artifact này**, để thứ được test là thứ được deploy.
4. **Deploy staging và smoke test** tự động.
5. **Canary**: phiên bản mới nhận một phần nhỏ lưu lượng (hoặc vài máy chủ). Hệ thống so sánh chỉ số của canary với phiên bản đang chạy (baseline) trong một khoảng thời gian: tỷ lệ lỗi, độ trễ p99, và nếu có, chỉ số nghiệp vụ như tỷ lệ checkout thành công.
6. **Quyết định tự động**: chỉ số canary xấu hơn baseline quá ngưỡng thì **tự rollback**; ổn thì mở rộng dần tới 100%. Blue-green là biến thể chuyển lưu lượng một lần và giữ môi trường cũ để quay lại nhanh. Chi tiết kỹ thuật ở [Chiến lược deploy](#/devops/middle/deploy-strategies).
7. **Release bằng feature flag**: bật tính năng theo phần trăm người dùng, độc lập với deploy.

Vì sao so sánh canary với **baseline cùng thời điểm** mà không so với "hôm qua"? Vì lưu lượng, giờ cao điểm, một sự cố của bên thứ ba đều làm chỉ số dao động. Chỉ khi hai nhóm chạy song song trên cùng loại lưu lượng, chênh lệch mới phản ánh phiên bản mới.

**Rollback phải nhanh và đã được thử.** Mặc định khi có sự cố do release: **rollback trước, điều tra sau**. Database migration phải tương thích ngược (expand, migrate, contract) để rollback code không làm hỏng dữ liệu; xem [Migration không downtime](#/backend/senior/zero-downtime-migration). Một test flaky trong pipeline phải được sửa hoặc cách ly ngay: nó làm mọi người mất niềm tin vào CI và bắt đầu bấm chạy lại mà không đọc lỗi, tức là cổng tự động mất tác dụng.

**Nhịp release:** web app thường hướng tới deploy liên tục hoặc nhiều lần mỗi ngày. Mobile app bị ràng buộc bởi quy trình duyệt của store và người dùng không cập nhật ngay, nên thường có **release train** định kỳ, kết hợp feature flag phía server và cơ chế bắt buộc cập nhật khi cần; xem [Phát hành mobile](#/mobile/senior/mobile-release).
:::
:::en
## 4. The release pipeline, step by step

**Trunk-based development**: everyone merges into the main branch often, at least daily or every few days, via short-lived branches. Unfinished code sits behind [feature flags](#/fullstack/senior/feature-flags). Benefits: few big conflicts, main always reflects reality, and it suits continuous deployment. The opposite is **long-lived feature branches** (weeks or months): painful merges, late integration. Models like GitFlow with separate develop and release branches still suit versioned software (libraries, installed apps) but are usually heavy for continuously deployed web apps. Git skills are in [Advanced Git](#/cs-foundations/junior/git-advanced).

**Separate deploy from release.** **Deploy** puts code on production; **release** turns a feature on for users. With feature flags, you can deploy many times a day with users seeing nothing; release becomes a product decision, rolled out gradually and switched off instantly.

The diagram below shows a change's path, with the points where it can stop and go back:
1. **PR opened**: CI runs the **automated quality gates**: lint, type check, unit and integration tests, build, dependency security scan, migration checks. No gate depends on "remembering to".
2. **Review and merge** into main.
3. **Build the artifact once** (e.g. a container image tagged by commit). Every later environment uses **exactly this artifact**, so what was tested is what gets deployed.
4. **Deploy to staging and smoke test** automatically.
5. **Canary**: the new version receives a small share of traffic (or a few servers). The system compares the canary's metrics with the running version (the baseline) over a time window: error rate, p99 latency, and where available business metrics like checkout success rate.
6. **Automated decision**: if the canary is worse than baseline beyond a threshold, **roll back automatically**; if healthy, expand gradually to 100%. Blue-green is a variant that switches traffic at once and keeps the old environment for a fast way back. Technical details in [Deployment strategies](#/devops/middle/deploy-strategies).
7. **Release via feature flag**: turn the feature on by user percentage, independent of deploys.

Why compare the canary with a **concurrent baseline** rather than "yesterday"? Because traffic, peak hours and third-party incidents all make metrics fluctuate. Only when two groups run side by side on the same kind of traffic does the difference reflect the new version.

**Rollback must be fast and tested.** The default during a release-caused incident: **roll back first, investigate later**. Database migrations must be backward compatible (expand, migrate, contract) so rolling back code doesn't corrupt data; see [Zero-downtime migrations](#/backend/senior/zero-downtime-migration). A flaky test in the pipeline must be fixed or quarantined immediately: it makes people lose trust in CI and start re-running without reading failures, which disables the automated gate.

**Release cadence:** web apps usually aim for continuous or multiple daily deploys. Mobile apps are constrained by store review and users not updating immediately, so they often run a periodic **release train**, combined with server-side feature flags and forced-update mechanisms when needed; see [Mobile releases](#/mobile/senior/mobile-release).
:::

```mermaid
flowchart LR
    A["PR opened"] --> B["CI gates: lint, types, tests, scan, migration check"]
    B -- "fail" --> A
    B -- "pass" --> C["Review + merge to main"]
    C --> D["Build artifact once, tag by commit"]
    D --> E["Staging deploy + smoke tests"]
    E -- "fail" --> X["Stop, fix forward in a new PR"]
    E -- "pass" --> F["Canary: small traffic share"]
    F --> G{"Canary vs baseline within thresholds?"}
    G -- "No" --> R["Automatic rollback"]
    G -- "Yes" --> H["Expand to 100 percent"]
    H --> I["Release: feature flag rollout to users"]
    I -- "problem" --> K["Turn flag off"]
```

:::vi
## 5. On-call bền vững và cảnh báo theo error budget

**"You build it, you run it"**: đội xây hệ thống cũng trực nó. Điều này tạo động lực viết code dễ vận hành, nhưng chỉ bền vững khi on-call được thiết kế cẩn thận. On-call tệ (bị gọi liên tục vì cảnh báo vô nghĩa, không có hướng dẫn, không được bù đắp) là nguyên nhân hàng đầu khiến kỹ sư giỏi kiệt sức và rời đi.

**Thiết kế lịch trực:**
- Luân phiên đủ người để mỗi người không trực quá dày (ví dụ một tuần trong vài tuần); có **người trực chính và người dự phòng**.
- **Chính sách leo thang (escalation)** rõ: sau bao lâu không phản hồi thì gọi người tiếp theo; khi nào gọi Lead, khi nào gọi team khác.
- **Bàn giao** đầu và cuối ca: sự cố đang mở, thay đổi rủi ro sắp tới.
- **Bù đắp**: thời gian nghỉ bù hoặc phụ cấp theo chính sách công ty; được giảm tải công việc dự án trong tuần trực.
- Người mới **trực kèm (shadow)** trước khi trực chính.

**Chất lượng cảnh báo** quyết định chất lượng cuộc sống của người trực:
- Mỗi cảnh báo gọi người phải **cần hành động ngay** và **có thể hành động được**. Cái gì chỉ cần xem vào giờ hành chính thì tạo ticket, không gọi điện.
- Cảnh báo dựa trên **triệu chứng người dùng cảm nhận** (tỷ lệ lỗi, độ trễ vượt SLO) hơn là nguyên nhân nội bộ (CPU cao nhưng người dùng không bị ảnh hưởng).
- Mỗi cảnh báo có **runbook**: kiểm tra gì, các bước giảm thiểu, khi nào leo thang.

**Cảnh báo theo tốc độ đốt error budget (burn rate).** Đây là cơ chế giúp phân biệt "cần gọi người lúc 3 giờ sáng" với "xem vào sáng mai". Các bước:
1. Đặt **SLO**, ví dụ 99,9% request thành công trong cửa sổ 30 ngày.
2. **Error budget** là phần được phép thất bại: 0,1% request trong 30 ngày.
3. **Burn rate** = tỷ lệ lỗi hiện tại / tỷ lệ lỗi cho phép. Burn rate 1 nghĩa là đốt đúng hết budget sau đúng 30 ngày. Burn rate 14,4 nghĩa là đốt nhanh gấp 14,4 lần: duy trì trong 1 giờ đã tiêu khoảng 2% budget của cả tháng (14,4 × 1/720 giờ).
4. Đặt hai loại cảnh báo, theo cách tiếp cận trong tài liệu SRE của Google: **burn rate cao trên cửa sổ ngắn** (ví dụ 14,4 trong 1 giờ, tức tỷ lệ lỗi 1,44%) thì **gọi người ngay**, vì cứ đà đó budget cạn trong khoảng hai ngày; **burn rate thấp trên cửa sổ dài** (ví dụ 1 đến 3 trong vài ngày) thì **tạo ticket**, vì có vấn đề âm ỉ nhưng không khẩn cấp.
5. Thường kết hợp thêm một cửa sổ ngắn hơn để cảnh báo tự tắt nhanh khi sự cố đã hết.

Cơ chế này giải quyết hai vấn đề cùng lúc: một đợt lỗi 0,5% trong 2 phút không đánh thức ai (nó không đe dọa SLO), còn tỷ lệ lỗi 2% kéo dài thì gọi ngay dù chưa ai phàn nàn. Xem [SRE](#/devops/senior/sre) về SLO và error budget.

**Đo sức khỏe on-call**: số lần bị gọi mỗi ca, số lần bị gọi ngoài giờ, tỷ lệ cảnh báo cần hành động thật. Lead theo dõi các con số này và dành năng lực sửa gốc rễ khi chúng xấu đi.
:::
:::en
## 5. Sustainable on-call and error-budget alerting

**"You build it, you run it"**: the team that builds a system also runs it. This motivates operable code, but it's only sustainable when on-call is designed carefully. Bad on-call (constant pages from meaningless alerts, no guidance, no compensation) is a leading cause of good engineers burning out and leaving.

**Designing the rotation:**
- Enough people that no one is on call too often (e.g. one week in several), with a **primary and a secondary**.
- A clear **escalation policy**: how long before paging the next person; when to page the Lead, when to page another team.
- **Handovers** at the start and end of each shift: open incidents, risky changes coming up.
- **Compensation**: time off in lieu or an allowance per company policy, and reduced project load during on-call weeks.
- New members **shadow** before going primary.

**Alert quality** determines the on-call engineer's quality of life:
- Every paging alert must **need action now** and **be actionable**. Anything that only needs a look during business hours becomes a ticket, not a phone call.
- Alert on **user-visible symptoms** (error rate, latency breaching the SLO) rather than internal causes (high CPU with no user impact).
- Every alert has a **runbook**: what to check, mitigation steps, when to escalate.

**Alerting on error-budget burn rate.** This mechanism separates "page someone at 3 a.m." from "look at it tomorrow morning". The steps:
1. Set an **SLO**, e.g. 99.9% of requests succeed over a 30-day window.
2. The **error budget** is the allowed failure: 0.1% of requests over 30 days.
3. **Burn rate** = current error rate / allowed error rate. A burn rate of 1 exhausts the budget in exactly 30 days. A burn rate of 14.4 burns 14.4 times faster: sustained for 1 hour it spends about 2% of the month's budget (14.4 × 1/720 hours).
4. Set two kinds of alert, following the approach in Google's SRE material: a **high burn rate over a short window** (e.g. 14.4 over 1 hour, i.e. a 1.44% error rate) **pages immediately**, because at that pace the budget is gone in about two days; a **low burn rate over a long window** (e.g. 1 to 3 over several days) **creates a ticket**, because something is smouldering but not urgent.
5. An additional shorter window is often combined so the alert clears quickly once the incident is over.

This solves two problems at once: a 2-minute blip of 0.5% errors wakes no one (it doesn't threaten the SLO), while a sustained 2% error rate pages immediately even before anyone complains. See [SRE](#/devops/senior/sre) for SLOs and error budgets.

**Measure on-call health**: pages per shift, out-of-hours pages, the share of alerts that needed real action. The Lead tracks these and allocates capacity to root-cause fixes when they worsen.
:::

:::vi
## 6. Vòng đời sự cố và vai trò

**Phân loại mức độ** giúp mọi người phản ứng tương xứng. Ví dụ một thang đơn giản (mỗi công ty tự định nghĩa):
:::
:::en
## 6. The incident lifecycle and roles

**Severity levels** help people respond proportionately. An example of a simple scale (each company defines its own):
:::

| Mức / Level | Ví dụ / Example | Phản ứng / Response |
|---|---|---|
| SEV1 | Toàn bộ hệ thống sập, mất dữ liệu, sự cố bảo mật / Full outage, data loss, security breach | Gọi ngay, incident commander, cập nhật trạng thái công khai / Page now, incident commander, public status updates |
| SEV2 | Tính năng chính lỗi với nhiều người dùng (ví dụ thanh toán) / A key feature broken for many users (e.g. checkout) | Gọi người trực, cập nhật nội bộ định kỳ / Page on-call, regular internal updates |
| SEV3 | Lỗi một phần, có cách vòng / Partial failure with a workaround | Xử lý trong giờ hành chính / Handle during business hours |
| SEV4 | Ảnh hưởng nhỏ, thẩm mỹ / Minor or cosmetic impact | Ticket thông thường / Normal ticket |

:::vi
Một sự cố đi qua các giai đoạn trong sơ đồ dưới đây. Mỗi giai đoạn có một câu hỏi riêng, và lỗi phổ biến nhất là **nhảy cóc** từ "phát hiện" sang "tìm nguyên nhân gốc" mà bỏ qua "giảm thiểu":

1. **Phát hiện (detect)**: cảnh báo kích hoạt hoặc khách hàng báo. Thời gian từ lúc sự cố bắt đầu tới lúc phát hiện là thước đo chất lượng giám sát. Khách hàng báo trước cảnh báo nghĩa là giám sát có lỗ hổng.
2. **Phân loại (triage)**: người trực xác nhận, đánh giá mức độ, quyết định có cần mở sự cố chính thức và gọi thêm người không.
3. **Giảm thiểu (mitigate)**: câu hỏi duy nhất là "làm sao ngừng ảnh hưởng tới người dùng nhanh nhất?": rollback, tắt flag, chuyển lưu lượng, tăng tài nguyên, chặn một client gây tải. **Chưa cần biết nguyên nhân gốc**. Rollback một release đáng ngờ khi chưa chắc nó là thủ phạm vẫn thường đúng, vì nó rẻ và dễ đảo ngược.
4. **Khôi phục (resolve)**: hệ thống ổn định, chỉ số về bình thường, dữ liệu bị ảnh hưởng được xử lý.
5. **Postmortem**: tìm nguyên nhân gốc và các yếu tố góp phần, khi đã hết áp lực.
6. **Hành động khắc phục** được theo dõi tới khi xong. Đây là bước biến sự cố thành cải tiến.

**Vai trò trong sự cố lớn:**
- **Incident commander (IC)**: điều phối, ra quyết định, không trực tiếp sửa. Giữ mọi người tập trung vào giảm thiểu trước. IC không cần là người giỏi kỹ thuật nhất; người giỏi nhất nên ở vai trò xử lý.
- **Người xử lý kỹ thuật**: điều tra và thực hiện biện pháp.
- **Người truyền thông**: cập nhật cho stakeholder, hỗ trợ khách hàng, trang trạng thái theo nhịp cố định (ví dụ mỗi 30 phút, kể cả khi "chưa có gì mới"), để người khác không làm phiền người đang sửa.
- Một **kênh riêng** cho sự cố, ghi lại dòng thời gian khi đang diễn ra; dòng thời gian này là nguyên liệu cho postmortem.

Quy trình chi tiết xem [Quản lý sự cố](#/devops/senior/incident-management).
:::
:::en
An incident moves through the stages in the diagram below. Each stage has its own question, and the most common mistake is **skipping** from "detect" straight to "find the root cause" without "mitigate":

1. **Detect**: an alert fires or a customer reports it. The time from incident start to detection measures monitoring quality. Customers reporting before alerts fire means monitoring has a gap.
2. **Triage**: on-call acknowledges, assesses severity, and decides whether to open a formal incident and bring in more people.
3. **Mitigate**: the only question is "how do we stop the user impact fastest?": roll back, turn off a flag, shift traffic, add capacity, block a client causing load. **You don't need the root cause yet**. Rolling back a suspicious release before you're sure it's the culprit is often right, because it's cheap and reversible.
4. **Resolve**: the system is stable, metrics are normal, affected data has been handled.
5. **Postmortem**: find the root cause and contributing factors, once the pressure is off.
6. **Action items** are tracked to completion. This is the step that turns an incident into an improvement.

**Roles in a major incident:**
- **Incident commander (IC)**: coordinates and decides, doesn't do the fixing. Keeps everyone focused on mitigation first. The IC needn't be the strongest engineer; the strongest should be hands-on.
- **Technical responders**: investigate and carry out mitigations.
- **Communications lead**: updates stakeholders, customer support and the status page on a fixed cadence (e.g. every 30 minutes, even when "nothing new"), so others don't interrupt the people fixing it.
- A **dedicated channel** per incident, recording the timeline as it happens; that timeline feeds the postmortem.

The detailed process is in [Incident management](#/devops/senior/incident-management).
:::

```mermaid
stateDiagram-v2
    [*] --> Detected: alert or customer report
    Detected --> Triaged: on-call acknowledges, sets severity
    Triaged --> Mitigating: SEV1 or SEV2, IC assigned
    Triaged --> Ticket: SEV3 or SEV4
    Mitigating --> Mitigating: try rollback, flag off, shift traffic
    Mitigating --> Resolved: user impact stopped, metrics normal
    Resolved --> Postmortem: within days, blameless
    Postmortem --> Actions: owners and due dates
    Actions --> [*]: all actions done
    Ticket --> [*]
```

:::vi
## 7. Postmortem không đổ lỗi

**Postmortem không đổ lỗi (blameless)** sau mọi sự cố đáng kể. Nguyên tắc: sự cố là kết quả của **hệ thống** (quy trình, công cụ, thiết kế cho phép lỗi xảy ra), không phải của một cá nhân bất cẩn. Nếu một người có thể gây ra sự cố bằng một lệnh, câu hỏi đúng là "vì sao hệ thống cho phép điều đó?". Khi mọi người không sợ bị phạt, họ kể sự thật đầy đủ, kể cả những điều khiến họ trông không tốt, và tổ chức học được. Khi họ sợ, thông tin quan trọng nhất bị giấu đi.

**Tìm nguyên nhân bằng cách hỏi "vì sao" nhiều lớp**, và dừng ở các yếu tố hệ thống chứ không dừng ở con người. Ví dụ với sự cố checkout trong mẫu bên dưới:
- Vì sao checkout lỗi? Validation mới từ chối địa chỉ không có mã bưu chính.
- Vì sao validation đó được deploy? Test chỉ có dữ liệu địa chỉ của một quốc gia.
- Vì sao lỗi ảnh hưởng nhiều người dùng trước khi bị phát hiện? Service này không có bước canary, release thẳng 100%.
- Vì sao mất 12 phút để nghi ngờ release? Không có liên kết giữa thời điểm deploy và dashboard lỗi.

Mỗi câu trả lời là một **yếu tố góp phần**, và mỗi yếu tố có thể sinh một hành động. Sự cố thực tế hiếm khi có một nguyên nhân duy nhất.

Một postmortem tốt có: tóm tắt ảnh hưởng (bao lâu, bao nhiêu người dùng), dòng thời gian, nguyên nhân gốc và các yếu tố góp phần, điều gì làm tốt, điều gì may mắn (may mắn là lỗ hổng chưa bị khai thác), và **hành động cụ thể có người chịu trách nhiệm và hạn chót**. Hành động không được theo dõi đến khi xong thì postmortem chỉ là nghi thức. Ưu tiên hành động thay đổi hệ thống (thêm canary, thêm fixture, cảnh báo mới) hơn hành động dựa vào trí nhớ con người ("lần sau cẩn thận hơn").
:::
:::en
## 7. Blameless postmortems

Run a **blameless postmortem** after every significant incident. The principle: incidents are outcomes of the **system** (processes, tools, designs that allowed the error), not of one careless person. If one person could cause an incident with one command, the right question is "why did the system allow that?". When people don't fear punishment, they tell the full truth, including what makes them look bad, and the organization learns. When they're afraid, the most important information gets hidden.

**Find causes by asking "why" through several layers**, stopping at system factors rather than at people. For the checkout incident in the template below:
- Why did checkout fail? New validation rejected addresses without a postal code.
- Why was that validation deployed? Tests only had address data for one country.
- Why did it affect many users before detection? This service had no canary stage and released straight to 100%.
- Why did it take 12 minutes to suspect the release? Nothing linked deploy times to the error dashboard.

Each answer is a **contributing factor**, and each can produce an action. Real incidents rarely have a single cause.

A good postmortem has: an impact summary (how long, how many users), a timeline, root cause and contributing factors, what went well, where we got lucky (luck is a hole not yet exploited), and **concrete actions with owners and due dates**. Actions not tracked to completion turn the postmortem into ritual. Prefer actions that change the system (add a canary, add fixtures, a new alert) over actions relying on human memory ("be more careful next time").
:::

```markdown
# Postmortem: Checkout errors after release 2024-xx-xx (SEV2)

## Impact
~40 minutes of elevated checkout failures for a share of users on the web app.

## Timeline (UTC)
- 10:02 Release deployed to 100% (no canary stage for this service)
- 10:09 Alert: checkout error rate above SLO threshold; on-call acknowledges
- 10:21 Release identified as likely cause; rollback started
- 10:42 Error rate back to normal

## Root cause and contributing factors
- New validation rejected addresses without a postal code, valid in some countries.
- Contributing: no canary for this service; test data only covered one country;
  deploy markers not shown on the error dashboard.

## What went well / where we got lucky
- Alert fired within minutes; rollback worked first time.

## Action items
| Action | Owner | Due |
|---|---|---|
| Add canary stage to the checkout service pipeline | @owner-a | +2 weeks |
| Add multi-country address fixtures to integration tests | @owner-b | +1 week |
| Show deploy markers on the checkout error dashboard | @owner-c | +1 week |
| Alert on checkout conversion drop, not only error rate | @owner-c | +3 weeks |
```

:::vi
## 8. Cải tiến quy trình liên tục, với một tình huống thực tế

Quy trình không phải thứ thiết kế một lần. Lead nên:
- **Đo** bằng các chỉ số DORA (tần suất deploy, lead time cho thay đổi, tỷ lệ thay đổi gây lỗi, thời gian khôi phục), cộng với thời gian chờ review và sức khỏe on-call. Dùng để tìm nút thắt, **không dùng để so sánh hay xếp hạng cá nhân**, vì khi chỉ số thành mục tiêu, người ta sẽ tối ưu con số thay vì kết quả (ví dụ chia nhỏ PR vô nghĩa để tăng "số deploy").
- **Retrospective** định kỳ về chính quy trình: bước nào gây chờ đợi, bước nào không còn giá trị.
- **Thay đổi từng bước** và đo lại. Đừng thay toàn bộ quy trình cùng lúc, vì sẽ không biết thay đổi nào có tác dụng.
- **Tự động hóa** mọi bước lặp lại có thể tự động: tạo changelog, kiểm tra migration, dọn feature flag cũ.

**Tình huống: đội 8 người deploy hai tuần một lần, mỗi lần deploy là một buổi tối căng thẳng và thường có sự cố.** Theo mục 2, vấn đề gốc là kích thước lô: mỗi đợt gom hàng chục thay đổi. Lộ trình cải thiện theo thứ tự, mỗi bước tạo điều kiện cho bước sau:
1. **Đo baseline**: tần suất deploy, tỷ lệ deploy gây sự cố, thời gian khôi phục, phân rã lead time như bảng ở mục 3.
2. **Làm CI đáng tin**: sửa hoặc cách ly test flaky. Không có bước này, deploy thường xuyên chỉ là deploy lỗi thường xuyên.
3. **Tự động hóa deploy** thành một lệnh hoặc một nút, có rollback một bước đã được thử trên staging.
4. **Chuyển sang trunk-based** với feature flag, để code chưa xong không chặn deploy.
5. **Tăng tần suất dần**: từ hai tuần xuống hằng tuần, rồi hằng ngày. Mỗi lần ít thay đổi hơn nên ít rủi ro hơn và dễ tìm nguyên nhân hơn.
6. **Thêm canary và cảnh báo theo SLO**, để lỗi được phát hiện ở phần nhỏ lưu lượng.
7. **Postmortem cho mỗi sự cố** và theo dõi hành động.

Báo cáo tiến độ bằng các chỉ số DORA trước và sau, và bằng điều đội cảm nhận: buổi tối deploy căng thẳng biến mất.
:::
:::en
## 8. Continuous process improvement, with a real scenario

A process isn't designed once. A Lead should:
- **Measure** with the DORA metrics (deploy frequency, lead time for changes, change failure rate, time to restore), plus review wait time and on-call health. Use them to find bottlenecks, **not to compare or rank individuals**, because once a metric becomes a target people optimize the number rather than the outcome (e.g. splitting PRs pointlessly to raise "deploy count").
- Run regular **retrospectives** on the process itself: which steps cause waiting, which no longer add value.
- **Change one step at a time** and measure again. Don't replace the whole process at once, or you won't know what worked.
- **Automate** every repeatable step: changelog generation, migration checks, cleaning up old feature flags.

**Scenario: an 8-person team deploys every two weeks; each deploy is a stressful evening and often causes incidents.** Per section 2, the root problem is batch size: each deploy bundles dozens of changes. An improvement roadmap in order, each step enabling the next:
1. **Measure a baseline**: deploy frequency, share of deploys causing incidents, time to restore, a lead-time breakdown like the table in section 3.
2. **Make CI trustworthy**: fix or quarantine flaky tests. Without this, frequent deploys just mean frequent broken deploys.
3. **Automate deploys** into one command or button, with a one-step rollback tested on staging.
4. **Move to trunk-based** development with feature flags, so unfinished code doesn't block deploys.
5. **Raise frequency gradually**: from fortnightly to weekly, then daily. Each deploy carries fewer changes, so less risk and easier diagnosis.
6. **Add canaries and SLO-based alerts**, so problems are caught on a small slice of traffic.
7. **Postmortem every incident** and track the actions.

Report progress with DORA metrics before and after, and with what the team feels: the stressful deploy evenings disappear.
:::

:::vi
## 9. Lỗi hay gặp

- **PR khổng lồ** và review chậm nhiều ngày, khiến lead time phình to.
- **Tối ưu phần "làm việc"** trong khi phần lớn lead time là chờ review và chờ deploy.
- **Review tập trung vào style** trong khi bỏ qua thiết kế và rủi ro.
- **Nhánh tính năng sống hàng tuần**, merge đau đớn và tích hợp muộn.
- **Release gom nhiều thay đổi** ít khi, rủi ro cao và khó tìm nguyên nhân khi lỗi.
- **Build lại artifact ở mỗi môi trường**, nên thứ được test không phải thứ được deploy.
- **Không có rollback đã được thử**, hoặc migration không tương thích ngược khiến không rollback được.
- **Cảnh báo ồn ào** theo nguyên nhân nội bộ thay vì theo SLO và burn rate, dẫn tới mệt mỏi và bỏ qua cảnh báo thật.
- **Đi tìm nguyên nhân gốc trước khi giảm thiểu** trong lúc sự cố đang diễn ra.
- **Postmortem đổ lỗi cá nhân**, hoặc có postmortem nhưng không ai làm các hành động đã đề ra.
- **Dùng chỉ số DORA để xếp hạng người**, khiến mọi người tối ưu con số.
:::
:::en
## 9. Common mistakes

- **Huge PRs** and reviews that take days, inflating lead time.
- **Optimizing the "work" part** while most lead time is waiting for review and deploys.
- **Reviews focused on style** while design and risk are ignored.
- **Feature branches living for weeks**, with painful merges and late integration.
- **Infrequent releases bundling many changes**: high risk and hard to diagnose.
- **Rebuilding the artifact per environment**, so what was tested isn't what was deployed.
- **No tested rollback**, or non-backward-compatible migrations that make rollback impossible.
- **Noisy alerts** on internal causes rather than SLOs and burn rate, causing fatigue and missed real alerts.
- **Hunting for the root cause before mitigating** while the incident is ongoing.
- **Postmortems that blame individuals**, or postmortems whose actions nobody completes.
- **Using DORA metrics to rank people**, so everyone optimizes the numbers.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Bạn thiết lập quy trình code review cho đội như thế nào? / How do you set up a code review process for a team?</summary>

:::vi
Tôi bắt đầu từ mục tiêu: chia sẻ hiểu biết, bắt lỗi thiết kế và rủi ro, giữ codebase nhất quán. Mọi thứ máy kiểm tra được như format, lint, type, test thì để CI làm, để review tập trung vào thiết kế và logic. Tôi khuyến khích PR nhỏ, một mục đích, có template mô tả lý do, cách test, rủi ro và rollback. Người review cam kết phản hồi đầu tiên trong một ngày làm việc và dùng nhãn mức độ như blocking, suggestion, nit. Một người duyệt cho thay đổi thường, hai người và CODEOWNERS cho phần nhạy cảm như thanh toán hay auth. Tôi đo thời gian chờ review như một phần của lead time, vì thường đó là đoạn chờ lớn nhất, và làm gương bằng cách review tôn trọng, giải thích lý do.
:::
:::en
I start from the goals: sharing knowledge, catching design problems and risks, keeping the codebase consistent. Everything a machine can check, like formatting, lint, types and tests, goes to CI so reviews focus on design and logic. I encourage small, single-purpose PRs with a template covering why, how to test, risks and rollback. Reviewers commit to a first response within one working day and use severity labels like blocking, suggestion, nit. One approver for normal changes; two plus CODEOWNERS for sensitive areas like payments or auth. I measure review wait time as part of lead time, since it's usually the biggest waiting segment, and lead by example with respectful reviews that explain the reasoning.
:::

</details>

<details>
<summary>Q2. Làm sao để deploy nhiều lần mỗi ngày mà vẫn an toàn? / How do you deploy many times a day and stay safe?</summary>

:::vi
Mấu chốt là kích thước lô: mỗi thay đổi nhỏ thì xác suất một release có lỗi thấp, nguyên nhân dễ thấy và rollback không kéo theo thiệt hại phụ. Đội làm trunk-based với nhánh ngắn hạn, code chưa xong nằm sau feature flag, nên deploy tách khỏi release. Pipeline có các cổng tự động, build artifact một lần và dùng cùng artifact cho mọi môi trường. Deploy qua canary, so sánh tỷ lệ lỗi và độ trễ với baseline chạy song song, tự rollback nếu vượt ngưỡng. Migration theo kiểu expand và contract để rollback code luôn an toàn, và rollback là một bước đã được thử. Cảnh báo theo SLO và burn rate giúp phát hiện sớm mà không ồn.
:::
:::en
The key is batch size: with small changes, each release is unlikely to break, the cause is obvious, and rollback causes no collateral damage. The team works trunk-based with short-lived branches and unfinished code behind feature flags, so deploy is separate from release. The pipeline has automated gates, builds the artifact once and uses it in every environment. Deploys go through a canary compared with a concurrent baseline on error rate and latency, rolling back automatically beyond thresholds. Migrations follow expand and contract so rolling back code is always safe, and rollback is a tested single step. SLO and burn-rate alerting catches problems early without noise.
:::

</details>

<details>
<summary>Q3. Đội than phiền on-call quá mệt, bị gọi nhiều lần mỗi đêm. Bạn xử lý thế nào? / The team complains on-call is exhausting, with several pages a night. What do you do?</summary>

:::vi
Trước mắt tôi xem dữ liệu: cảnh báo nào gọi nhiều nhất, bao nhiêu phần trăm thực sự cần hành động. Cảnh báo không cần hành động ngay thì chuyển thành ticket hoặc xóa; cảnh báo theo nguyên nhân nội bộ như CPU thì đổi sang theo triệu chứng người dùng. Tôi chuyển các cảnh báo chính sang mô hình burn rate của error budget: burn rate cao trên cửa sổ ngắn thì gọi người, burn rate thấp trên cửa sổ dài thì tạo ticket, nên những đợt lỗi ngắn không đe dọa SLO không đánh thức ai. Mỗi cảnh báo còn lại phải có runbook. Sau đó tôi dành năng lực sprint để sửa gốc rễ các sự cố lặp lại, và xem lại lịch trực: đủ người chưa, có dự phòng, bù đắp và giảm tải trong tuần trực không. Tôi theo dõi số lần bị gọi mỗi ca theo thời gian để chứng minh tình hình cải thiện.
:::
:::en
First I look at the data: which alerts page most, and what share actually needed action. Alerts not needing immediate action become tickets or get deleted; alerts on internal causes like CPU switch to user-visible symptoms. I move the main alerts to error-budget burn rate: a high burn rate over a short window pages, a low burn rate over a long window creates a ticket, so short blips that don't threaten the SLO wake no one. Every remaining alert gets a runbook. Then I allocate sprint capacity to fixing recurring incidents at the root, and review the rotation: enough people, a secondary, compensation and reduced load during on-call weeks. I track pages per shift over time to show the improvement.
:::

</details>

<details>
<summary>Q4. Đang có sự cố SEV1, đội đang tranh luận nguyên nhân. Là incident commander, bạn làm gì? / A SEV1 is underway and the team is debating the cause. As incident commander, what do you do?</summary>

:::vi
Tôi kéo mọi người về câu hỏi của giai đoạn hiện tại: không phải "vì sao" mà là "làm sao ngừng ảnh hưởng người dùng nhanh nhất". Tôi hỏi có gì thay đổi gần đây: release, flag, cấu hình, lưu lượng. Nếu có release trong khung thời gian đó, tôi quyết định rollback ngay dù chưa chắc chắn, vì rollback rẻ và đảo ngược được; tương tự với tắt flag mới bật. Tôi giao việc rõ: một người thực hiện rollback, một người theo dõi chỉ số, một người tiếp tục điều tra song song nhưng không chặn biện pháp giảm thiểu. Tôi chỉ định người truyền thông cập nhật theo nhịp cố định để người khác không làm phiền đội xử lý, và đảm bảo dòng thời gian được ghi lại. Nguyên nhân gốc sẽ được tìm trong postmortem khi hết áp lực.
:::
:::en
I pull everyone back to the current stage's question: not "why" but "how do we stop user impact fastest". I ask what changed recently: releases, flags, config, traffic. If a release falls in that window, I decide to roll back now even without certainty, because rollback is cheap and reversible; the same for a recently enabled flag. I assign clearly: one person executes the rollback, one watches metrics, one keeps investigating in parallel without blocking mitigation. I appoint a communications lead to update on a fixed cadence so nobody interrupts the responders, and make sure the timeline is recorded. The root cause will be found in the postmortem once the pressure is off.
:::

</details>

<details>
<summary>Q5. Một kỹ sư chạy nhầm lệnh xóa dữ liệu trên production. Bạn xử lý sau sự cố thế nào? / An engineer ran a data-deleting command on production by mistake. How do you handle the aftermath?</summary>

:::vi
Trong lúc sự cố, ưu tiên là khôi phục: dừng thiệt hại, khôi phục từ backup, thông báo cho người bị ảnh hưởng. Sau đó tôi tổ chức postmortem không đổ lỗi. Câu hỏi không phải "ai làm" mà là "vì sao hệ thống cho phép một lệnh nhầm gây hậu quả lớn như vậy": vì sao có quyền ghi trực tiếp vào production, vì sao không có bước xác nhận hay chế độ chỉ đọc mặc định, vì sao production và staging dễ nhầm, backup có được kiểm tra khôi phục định kỳ không. Hành động khắc phục là thay đổi hệ thống: quyền tối thiểu, truy cập production qua công cụ có kiểm soát và audit, phân biệt rõ môi trường, thử khôi phục backup định kỳ. Mỗi hành động có người chịu trách nhiệm và hạn chót. Tôi cũng nói chuyện riêng với kỹ sư đó để chắc họ không bị áp lực, vì họ là người đã giúp tổ chức tìm ra lỗ hổng.
:::
:::en
During the incident, recovery comes first: stop the damage, restore from backup, notify those affected. Then I run a blameless postmortem. The question isn't "who did it" but "why did the system let one mistaken command do so much damage": why was there direct write access to production, why no confirmation step or read-only default, why are production and staging easy to confuse, are backups regularly restore-tested. The corrective actions change the system: least privilege, production access through controlled and audited tooling, clearly distinguished environments, periodic restore drills. Each action has an owner and a due date. I also talk privately with the engineer to make sure they're not under pressure, since they helped the organization find the hole.
:::

</details>

:::vi
## 11. Tóm tắt

- Tốc độ và ổn định đi cùng nhau vì lô nhỏ giảm xác suất release lỗi, rút ngắn thời gian tìm nguyên nhân và làm rollback rẻ.
- Phân rã lead time để thấy thời gian thực sự mất ở chờ review và chờ deploy; PR nhỏ, phản hồi nhanh, nhãn mức độ, giọng điệu tôn trọng.
- Pipeline: cổng tự động, build artifact một lần, staging, canary so với baseline song song, tự rollback, release bằng feature flag.
- On-call bền vững: lịch trực đủ người, leo thang rõ, runbook, bù đắp; cảnh báo theo burn rate của error budget.
- Sự cố đi qua phát hiện, phân loại, giảm thiểu, khôi phục, postmortem, hành động; giảm thiểu trước, tìm nguyên nhân sau.
- Postmortem không đổ lỗi, hỏi "vì sao" tới yếu tố hệ thống, hành động có người chịu trách nhiệm và hạn chót.
- Cải tiến từng bước, đo bằng DORA, không dùng chỉ số để xếp hạng cá nhân.
:::
:::en
## 11. Summary

- Speed and stability coexist because small batches lower the chance a release breaks, shorten diagnosis and make rollback cheap.
- Break down lead time to see that time is really lost waiting for review and deploys; small PRs, fast responses, severity labels, respectful tone.
- Pipeline: automated gates, build the artifact once, staging, canary against a concurrent baseline, automatic rollback, release via feature flags.
- Sustainable on-call: enough people, clear escalation, runbooks, compensation; alert on error-budget burn rate.
- Incidents go through detect, triage, mitigate, resolve, postmortem, actions; mitigate first, find causes later.
- Blameless postmortems ask "why" down to system factors, with actions that have owners and due dates.
- Improve one step at a time, measure with DORA, and never use metrics to rank individuals.
:::
