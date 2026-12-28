---
title_vi: Chuẩn hóa code và quy trình nhiều team
title_en: Code standards and process across teams
summary_vi: "Khi frontend có nhiều team, mỗi team một kiểu viết code, một cách test, một quy trình review thì chi phí phối hợp tăng vọt. Bài này bàn về việc chuẩn hóa cái gì và không chuẩn hóa cái gì (kèm khung quyết định), cách chuẩn được phân phối qua package cấu hình có version, cơ chế baseline và ratchet để đưa quy tắc mới vào codebase cũ, vòng đời một RFC, quy trình ngoại lệ, và cách đưa chuẩn mới vào mà không biến thành bộ máy quan liêu."
summary_en: "When a frontend spans many teams, each with its own code style, testing approach and review process, coordination costs explode. This covers what to standardize and what not to (with a decision framework), how standards are distributed through versioned config packages, the baseline-and-ratchet mechanism for bringing new rules into old code, the lifecycle of an RFC, the exception process, and introducing standards without creating bureaucracy."
tags: leadership, standards, code-quality, process, frontend, lead, interview
---

:::vi
## 1. Vấn đề: tự do của từng team và chi phí của cả tổ chức

Ở công ty nhỏ, một team frontend tự thống nhất với nhau trong một buổi chiều. Khi có năm, mười team, mỗi team tự quyết thì sau một thời gian:

- Dev chuyển team mất vài tuần chỉ để quen lại cách tổ chức thư mục, thư viện state, cách viết test.
- Code review giữa các team (khi sửa code dùng chung) biến thành tranh luận về style.
- Mỗi repo một cấu hình ESLint, TypeScript, CI; nâng cấp một công cụ phải làm lại mười lần.
- Lỗi bảo mật hoặc accessibility đã được một team sửa vẫn tồn tại ở các team khác.
- Chất lượng không đồng đều: có team test kỹ, có team không có test nào.

Nhưng chuẩn hóa quá mức cũng có hại: mọi thay đổi phải qua hội đồng, team mất quyền chủ động, người giỏi thấy bị bó buộc và các chuẩn trở nên lỗi thời mà không ai dám sửa.

Vai trò của Lead là tìm điểm cân bằng: **chuẩn hóa những gì có lợi ích lan tỏa, tự động hóa việc tuân thủ, và để team tự do ở phần còn lại**. Bài này đi qua bốn cơ chế giúp làm được điều đó: một khung quyết định để phân loại chuẩn, một kênh phân phối chuẩn bằng package có version, một cơ chế đưa quy tắc mới vào codebase cũ mà không làm đỏ CI của ai, và một quy trình ra quyết định (RFC, ngoại lệ, rà soát) để chuẩn sống được lâu. Nguyên tắc chung về clean code xem [Clean code và đặt tên](#/cs-foundations/junior/clean-code); quy trình review và release xuyên suốt fullstack xem [Quy trình phát triển](#/fullstack/lead/engineering-process).
:::
:::en
## 1. The problem: team autonomy versus organizational cost

In a small company, one frontend team aligns in an afternoon. With five or ten teams each deciding for themselves, over time:

- Developers changing teams spend weeks relearning folder structure, state libraries and testing style.
- Cross-team code review (when touching shared code) turns into style arguments.
- Each repo has its own ESLint, TypeScript and CI config; upgrading one tool means doing it ten times.
- A security or accessibility bug fixed by one team lives on in the others.
- Quality is uneven: one team tests thoroughly, another has no tests at all.

But over-standardizing hurts too: every change goes through a committee, teams lose autonomy, strong engineers feel constrained, and standards go stale because nobody dares change them.

The lead's job is finding the balance: **standardize what has spreading benefits, automate compliance, and leave teams free elsewhere**. This article walks through four mechanisms that make that possible: a decision framework for classifying standards, a distribution channel for standards via versioned packages, a mechanism for introducing new rules into old code without turning anyone's CI red, and a decision process (RFCs, exceptions, reviews) that keeps standards alive. For general clean-code principles see [Clean code and naming](#/cs-foundations/junior/clean-code); for review and release process across the stack see [Development process](#/fullstack/lead/engineering-process).
:::

:::vi
## 2. Chuẩn hóa cái gì, không chuẩn hóa cái gì: khung quyết định

Một cách phân loại thực dụng là chia thành ba mức:

**Bắt buộc (must)**: những thứ mà nếu mỗi team làm một kiểu thì gây hại cho người dùng hoặc cho cả tổ chức.
- Bảo mật: xử lý token, CSP, không dùng `dangerouslySetInnerHTML` khi chưa sanitize, quét dependency.
- Accessibility tối thiểu (ví dụ mức WCAG mà công ty cam kết).
- Ngôn ngữ và cấu hình nền: TypeScript với `strict`, định dạng code tự động.
- Design system cho các component đã có (không tự làm lại Button, Modal).
- Giám sát lỗi, gắn release, quy ước log.
- Ngân sách hiệu năng cho các trang chính.

**Khuyến nghị (should, golden path)**: lựa chọn mặc định đã được hỗ trợ tốt, team có thể chọn khác nếu có lý do và tự chịu chi phí.
- Thư viện data fetching, state, form, test.
- Cấu trúc thư mục theo tính năng (xem [Kiến trúc frontend quy mô lớn](#/frontend/senior/frontend-architecture)).
- Template dự án mới.

**Tự do (could)**: thuộc quyền của team.
- Cách chia nhỏ component bên trong tính năng, quy ước đặt tên nội bộ không ảnh hưởng ra ngoài, nhịp sprint, cách tổ chức daily.

**Khung quyết định từng bước**, theo sơ đồ dưới. Khi có đề xuất "chuẩn hóa X", đi qua các câu hỏi theo thứ tự:
1. **Nếu hai team làm khác nhau ở X, ai bị thiệt?** Chỉ là sở thích của người đề xuất thì dừng ở đây: X thuộc mức tự do.
2. **Thiệt hại có rơi vào người dùng, pháp lý hoặc bảo mật không?** (một trang không đạt a11y, một lỗ XSS). Có thì X là ứng viên bắt buộc.
3. **Hay thiệt hại rơi vào chi phí phối hợp giữa các team?** (dev chuyển team phải học lại, code dùng chung khó review, phải nâng cấp mười lần). Có thì X là ứng viên khuyến nghị.
4. **Máy có kiểm tra được X không?** Một quy tắc bắt buộc mà không kiểm tra tự động được thì sẽ không được tuân thủ đều. Hoặc đầu tư để kiểm tra được (lint rule, test, script CI), hoặc hạ xuống mức khuyến nghị và dựa vào review.
5. **Chi phí áp dụng có tương xứng không?** Ước lượng số chỗ cần sửa, có codemod được không, ảnh hưởng tới roadmap các team. Một chuẩn đúng nhưng đòi ba tháng công của mỗi team cần lộ trình, không phải một mệnh lệnh.

Điểm quan trọng: khung này không chỉ để quyết định, mà còn để **giải thích**. Khi một team hỏi "vì sao cái này bắt buộc?", câu trả lời phải là một câu cụ thể từ bước 2 hay 3, không phải "vì Lead muốn vậy".
:::
:::en
## 2. What to standardize, and what not to: a decision framework

A pragmatic classification uses three levels:

**Mandatory (must)**: things where per-team variation harms users or the whole organization.
- Security: token handling, CSP, no `dangerouslySetInnerHTML` without sanitizing, dependency scanning.
- Minimum accessibility (e.g. the WCAG level the company commits to).
- Language and base config: TypeScript with `strict`, automatic formatting.
- The design system for components that exist (no rebuilding Button or Modal).
- Error monitoring, release tagging, logging conventions.
- Performance budgets for key pages.

**Recommended (should, the golden path)**: well-supported defaults; a team may choose otherwise with a reason and owns the extra cost.
- Data fetching, state, form and testing libraries.
- Feature-based folder structure (see [Large-scale frontend architecture](#/frontend/senior/frontend-architecture)).
- The new-project template.

**Free (could)**: the team's call.
- How components are split inside a feature, internal naming conventions that don't leak out, sprint cadence, how stand-ups run.

**The decision framework, step by step**, per the diagram below. When someone proposes "standardize X", walk through these questions in order:
1. **If two teams do X differently, who loses?** If it's only the proposer's taste, stop here: X is free.
2. **Does the harm land on users, legal or security?** (a page failing a11y, an XSS hole). If so, X is a mandatory candidate.
3. **Or does the harm land on cross-team coordination cost?** (transferring devs relearning, shared code hard to review, upgrading ten times). If so, X is a recommended candidate.
4. **Can a machine check X?** A mandatory rule that can't be checked automatically won't be followed consistently. Either invest in making it checkable (a lint rule, a test, a CI script) or downgrade it to recommended and rely on review.
5. **Is the adoption cost proportionate?** Estimate the number of places to change, whether a codemod can do it, the impact on team roadmaps. A correct standard that costs each team three months needs a roadmap, not a decree.

The key point: this framework isn't only for deciding, it's for **explaining**. When a team asks "why is this mandatory?", the answer must be a concrete sentence from step 2 or 3, not "because the lead wants it".
:::

```mermaid
flowchart TD
    A["Proposal: standardize X"] --> B{"Who loses if teams differ?"}
    B -- "Nobody, just taste" --> F["Free: team decides"]
    B -- "Users, legal, security" --> M["Mandatory candidate"]
    B -- "Cross-team coordination" --> S["Recommended candidate"]
    M --> C{"Machine-checkable?"}
    C -- "Yes" --> D{"Adoption cost proportionate?"}
    C -- "No, and cannot invest" --> S
    D -- "Yes" --> E["Mandatory, enforced in CI"]
    D -- "No" --> R["Mandatory with phased roadmap"]
    S --> G["Golden path plus exception process"]
```

| Mức / Level | Ví dụ / Examples | Cách đảm bảo / How it's enforced |
|---|---|---|
| Bắt buộc / Must | TypeScript strict, bảo mật, a11y tối thiểu, design system / TypeScript strict, security, baseline a11y, design system | CI chặn merge / CI blocks the merge |
| Khuyến nghị / Should | Thư viện data, state, test; template dự án / Data, state, test libraries; project template | Golden path, tài liệu, ngoại lệ phải ghi lý do / Golden path, docs, exceptions need a written reason |
| Tự do / Could | Cách chia component nội bộ, quy trình team / Internal component split, team rituals | Không kiểm tra / Not checked |

:::vi
## 3. Tự động hóa: chuẩn được phân phối thế nào

Một chuẩn chỉ nằm trong wiki sẽ bị quên. Một chuẩn chạy trong CI thì tự duy trì. Nguyên tắc: **những gì máy kiểm tra được thì để máy kiểm tra**, để con người review tập trung vào thiết kế, logic và trải nghiệm.

**Các lớp kiểm tra:**
- **Formatter** (Prettier hoặc công cụ tương tự): chấm dứt mọi tranh luận về dấu chấm phẩy và thụt lề. Chạy khi commit (lint-staged) và trong CI.
- **Linter**: quy tắc đúng sai, không phải sở thích: hooks rules, a11y (`eslint-plugin-jsx-a11y`), cấm import xuyên ranh giới, cấm API nguy hiểm.
- **Type check**: `tsc --noEmit` trong CI.
- **Test và coverage** cho phần thay đổi, không nhất thiết đặt ngưỡng coverage toàn repo cứng nhắc.
- **Ngân sách kích thước bundle**, kiểm tra a11y tự động trên các trang chính, quét dependency có lỗ hổng.
- **Commit và PR convention** (ví dụ Conventional Commits) nếu dùng để tự sinh changelog.

**Cơ chế phân phối: cấu hình dùng chung là một sản phẩm có version.** Thay vì mỗi repo copy cấu hình, nhóm platform (hoặc council) xuất bản các package như `@acme/eslint-config`, `@acme/tsconfig`, `@acme/prettier-config`. Một thay đổi chuẩn đi qua các bước sau (sơ đồ dưới):
1. Ai đó mở PR vào repo cấu hình chung, ví dụ thêm một quy tắc bảo mật. PR ghi rõ lý do và link tới RFC nếu là thay đổi lớn.
2. **CI của repo cấu hình chạy quy tắc mới trên một vài repo đại diện** (hoặc toàn bộ, nếu là monorepo) để biết trước sẽ có bao nhiêu vi phạm. Không ai muốn phát hiện điều đó sau khi đã release.
3. Release theo **semantic versioning**, áp dụng cho chuẩn: thay đổi có thể làm đỏ CI của người dùng (thêm quy tắc ở mức error, bật một cờ `strict` mới) là **major**; thêm quy tắc ở mức warning là **minor**; sửa lỗi cấu hình là **patch**. Kèm changelog có hướng dẫn sửa và codemod nếu có.
4. **Bot cập nhật dependency** (Renovate, Dependabot) tự mở PR nâng version ở mọi repo. Bản minor và patch có thể tự merge khi CI xanh; bản major cần team xem xét và có thời hạn.
5. Một dashboard theo dõi repo nào đang ở version nào. Repo bị tụt lại quá xa là tín hiệu cần hỏi thăm: team quá tải, hay chuẩn mới không phù hợp với họ?

Ưu điểm của mô hình này là **lan tỏa có kiểm soát**: một sửa đổi đến được mười repo mà không cần ai copy tay, nhưng mỗi team vẫn thấy rõ cái gì thay đổi và có cơ hội phản hồi. Trong monorepo, bước 4 biến mất (mọi package dùng chung cấu hình ngay lập tức), nên bước 2 và cơ chế baseline ở phần 4 càng quan trọng.

**Mẫu (template, scaffolding)**: lệnh tạo dự án hoặc tính năng mới với cấu hình chuẩn sẵn. Đường dễ nhất phải là đường đúng: nếu golden path đòi nửa ngày cấu hình còn đường tắt chỉ mất năm phút, mọi người sẽ đi đường tắt.
:::
:::en
## 3. Automation: how standards are distributed

A standard that lives only in a wiki gets forgotten. A standard that runs in CI maintains itself. Principle: **let machines check what machines can check**, so human review focuses on design, logic and user experience.

**Layers of checks:**
- **A formatter** (Prettier or similar): ends all arguments about semicolons and indentation. Runs on commit (lint-staged) and in CI.
- **A linter**: rules about correctness, not taste: hooks rules, a11y (`eslint-plugin-jsx-a11y`), no cross-boundary imports, no dangerous APIs.
- **Type checking**: `tsc --noEmit` in CI.
- **Tests and coverage** for changed code, not necessarily a rigid repo-wide coverage threshold.
- **Bundle size budgets**, automated a11y checks on key pages, scanning dependencies for vulnerabilities.
- **Commit and PR conventions** (e.g. Conventional Commits) if you generate changelogs from them.

**The distribution mechanism: shared config is a versioned product.** Instead of each repo copying config, the platform group (or council) publishes packages like `@acme/eslint-config`, `@acme/tsconfig`, `@acme/prettier-config`. A standards change goes through these steps (diagram below):
1. Someone opens a PR against the shared config repo, e.g. adding a security rule. The PR states the reason and links an RFC for big changes.
2. **The config repo's CI runs the new rule against a few representative repos** (or everything, in a monorepo) to learn in advance how many violations there will be. Nobody wants to discover that after the release.
3. Release with **semantic versioning**, applied to standards: a change that can turn consumers' CI red (a new rule at error level, a new `strict` flag) is **major**; a new rule at warning level is **minor**; a config bug fix is a **patch**. Ship a changelog with fix instructions and a codemod if there is one.
4. **A dependency update bot** (Renovate, Dependabot) opens upgrade PRs in every repo. Minor and patch releases can auto-merge when CI is green; majors need the team's review and come with a deadline.
5. A dashboard tracks which repo is on which version. A repo falling far behind is a signal to check in: is the team overloaded, or does the new standard not fit them?

The strength of this model is **controlled propagation**: one change reaches ten repos with nobody copying by hand, yet each team clearly sees what changed and has a chance to push back. In a monorepo, step 4 disappears (every package picks up the shared config immediately), which makes step 2 and the baseline mechanism in section 4 all the more important.

**Templates and scaffolding**: a command that creates a new project or feature with the standard setup. The easiest path must be the right path: if the golden path takes half a day of setup and the shortcut five minutes, people will take the shortcut.
:::

```mermaid
sequenceDiagram
    participant Dev as Proposer
    participant Cfg as Shared config repo
    participant Bot as Update bot
    participant Repo as Team repos
    participant Dash as Version dashboard
    Dev->>Cfg: PR adding a rule, linked RFC
    Cfg->>Repo: dry run on representative repos, count violations
    Cfg->>Cfg: release with semver, changelog and codemod
    Bot->>Repo: open upgrade PR in every repo
    Repo-->>Bot: minor auto-merged when CI is green
    Repo-->>Dash: report current config version
    Dash-->>Dev: repos lagging behind, follow up
```

```js
// @acme/eslint-config — shared, versioned, consumed by every frontend repo
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import jsxA11y from 'eslint-plugin-jsx-a11y'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // Security standard: raw HTML must go through the sanitizing wrapper
      'no-restricted-syntax': ['error', {
        selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
        message: 'Use <SafeHtml> from @acme/ui, which sanitizes input.',
      }],
      // Design system standard: no direct imports from the deprecated legacy kit
      'no-restricted-imports': ['error', { paths: [{ name: '@acme/legacy-ui', message: 'Use @acme/ui instead.' }] }],
    },
  },
)
```

:::vi
## 4. Đưa quy tắc mới vào codebase cũ: baseline và ratchet

Đây là nơi nhiều nỗ lực chuẩn hóa thất bại. Bật một quy tắc mới thành error trên codebase có 3.000 vi phạm thì CI của mười team đỏ cùng lúc, mọi người tắt quy tắc bằng comment `eslint-disable` hàng loạt, và chuẩn mất uy tín ngay từ ngày đầu. Cơ chế thay thế là **baseline cộng ratchet** (bánh cóc: chỉ quay một chiều):

1. **Đo**: chạy quy tắc ở chế độ báo cáo trên toàn bộ codebase, ghi lại danh sách vi phạm hiện có theo file. Đây là **baseline**, được commit vào repo (một file JSON, hoặc dùng tính năng có sẵn của công cụ; nhiều linter và type checker có cơ chế tương tự, hoặc tự viết script so sánh).
2. **Chặn vi phạm mới**: CI so sánh kết quả hiện tại với baseline. Vi phạm đã có trong baseline thì cho qua; **vi phạm mới** (file mới, hoặc số vi phạm trong một file tăng lên) thì fail. Từ ngày này, tình hình không thể xấu đi.
3. **Siết dần (ratchet)**: khi ai đó sửa bớt vi phạm, baseline được cập nhật xuống theo. Không bao giờ được cập nhật baseline **lên** mà không có review riêng. Số vi phạm chỉ có thể giảm.
4. **Giảm chủ động**: codemod sửa tự động phần lớn những gì sửa được bằng máy; phần còn lại theo quy tắc "hướng đạo sinh": chạm vào file nào thì dọn file đó. Dashboard công khai số vi phạm còn lại theo từng repo và team.
5. **Chuyển thành error**: khi baseline về 0 (hoặc vài trường hợp có lý do được ghi rõ bằng disable kèm giải thích), xoá baseline và bật quy tắc ở mức error.

Ưu điểm: không có ngày "big bang", không team nào bị chặn công việc vì nợ cũ của người khác, và tiến độ đo được. Nhược điểm cần quản lý: baseline có thể bị coi là "cho phép vĩnh viễn" nếu không ai theo dõi, nên phải có người sở hữu và mốc thời gian dự kiến.

Bảng sau sơ đồ cho thấy một quy tắc đi qua vòng đời này trong thực tế.
:::
:::en
## 4. Bringing new rules into old code: baseline and ratchet

This is where many standardization efforts fail. Flip a new rule to error on a codebase with 3,000 violations and ten teams' CI goes red at once, people mass-disable the rule with `eslint-disable` comments, and the standard loses credibility on day one. The alternative is **baseline plus ratchet** (a ratchet only turns one way):

1. **Measure**: run the rule in report mode over the whole codebase and record the existing violations per file. This is the **baseline**, committed to the repo (a JSON file, or the tool's own feature; many linters and type checkers have something similar, or you write a comparison script).
2. **Block new violations**: CI compares current results with the baseline. Violations already in the baseline pass; **new violations** (a new file, or more violations in a file than before) fail. From that day on, things can't get worse.
3. **Ratchet**: when someone fixes violations, the baseline is updated downward. It is never updated **upward** without a separate review. The count can only go down.
4. **Active burn-down**: codemods fix most of what machines can fix; the rest follows the "boy scout rule": touch a file, clean that file. A public dashboard shows remaining violations per repo and team.
5. **Flip to error**: when the baseline reaches zero (or a few justified cases remain, disabled with a written explanation), delete the baseline and enable the rule at error level.

Benefits: no big-bang day, no team blocked by someone else's old debt, and measurable progress. A drawback to manage: the baseline can come to be seen as "permanently allowed" if nobody watches it, so it needs an owner and a target date.

The table after the diagram shows a rule going through this lifecycle in practice.
:::

```mermaid
stateDiagram-v2
    [*] --> Measured: run in report mode
    Measured --> Baselined: commit baseline file
    Baselined --> Ratcheting: CI blocks new violations
    Ratcheting --> Ratcheting: fixes lower the baseline
    Ratcheting --> Enforced: baseline reaches zero
    Enforced --> [*]: rule is a plain error
```

| Tuần / Week | Hành động / Action | Vi phạm còn lại / Remaining violations |
|---|---|---|
| 0 | RFC được chấp nhận, đo trên 10 repo / RFC accepted, measured across 10 repos | 3.000 / 3,000 |
| 1 | Baseline commit, CI chặn vi phạm mới / Baseline committed, CI blocks new ones | 3.000 / 3,000 |
| 2 | Codemod sửa phần tự động được / Codemod fixes the automatable part | ~800 |
| 3–10 | Dọn dần khi chạm vào file, dashboard theo team / Clean as files are touched, per-team dashboard | ~800 → ~40 |
| 11 | 40 chỗ còn lại: sửa tay hoặc disable có giải thích / Last 40: fixed by hand or disabled with a reason | 0 |
| 12 | Xoá baseline, quy tắc thành error / Baseline deleted, rule becomes an error | 0 |

:::vi
## 5. Quy trình ra chuẩn và thay đổi chuẩn

Chuẩn do một người áp đặt thường bị chống đối hoặc lờ đi. Chuẩn do các team cùng xây thì được bảo vệ. Một mô hình phổ biến:

**Nhóm chuyên môn (guild, chapter, frontend council)**: đại diện kỹ thuật từ mỗi team, họp định kỳ (ví dụ hai tuần một lần). Nhiệm vụ: duy trì radar công nghệ (xem [Chọn công nghệ và lộ trình nâng cấp](#/frontend/lead/frontend-strategy)), duyệt RFC, chia sẻ bài học, sở hữu cấu hình dùng chung.

**Vòng đời một RFC nhẹ** cho thay đổi ảnh hưởng nhiều team, theo sơ đồ dưới:
1. **Draft**: ai cũng có thể viết RFC ngắn (một đến ba trang): vấn đề kèm bằng chứng (sự cố, số liệu), đề xuất, các lựa chọn khác đã cân nhắc, chi phí chuyển đổi cho mỗi team, cách đo thành công. Người viết nên trao đổi sơ bộ với vài team bị ảnh hưởng nhiều nhất trước khi công khai, để tránh bất ngờ.
2. **Comment**: thời gian góp ý cố định (ví dụ một hoặc hai tuần), công khai cho mọi người. Người viết trả lời mọi góp ý, cập nhật bản đề xuất.
3. **Decision**: người quyết định được xác định rõ **từ đầu** (council, hoặc Lead frontend). Đồng thuận là mục tiêu, nhưng không bắt buộc nhất trí tuyệt đối; khi bế tắc thì có người chốt, theo tinh thần "không đồng ý nhưng cam kết thực hiện". Kết quả có thể là chấp nhận, chấp nhận có sửa đổi, hoãn, hoặc từ chối, và luôn kèm lý do.
4. **Record**: kết quả ghi thành ADR hoặc cập nhật tài liệu chuẩn, kèm kế hoạch triển khai: version cấu hình nào, baseline hay chặn ngay, mốc thời gian.
5. **Rollout và review**: triển khai qua kênh ở phần 3 và 4. Sau một khoảng thời gian định trước (ví dụ ba tháng), kiểm tra lại chỉ số thành công đã ghi trong RFC: chuẩn có giải quyết được vấn đề không?

**Quy trình ngoại lệ**: team được phép đi lệch golden path nếu ghi lý do (một đoạn trong README hoặc ADR của team): đi lệch điểm nào, vì sao, chi phí thêm ai chịu, khi nào xem xét lại. Với chuẩn bắt buộc, ngoại lệ cần council duyệt và thường có thời hạn. Điều này giữ chuẩn linh hoạt và cho council tín hiệu khi chuẩn không còn phù hợp: **nhiều team cùng xin ngoại lệ một điểm nghĩa là chuẩn cần sửa**, không phải các team đều sai.

**Chuẩn phải có ngày xem xét lại.** Mỗi năm rà soát một lần: quy tắc nào không còn ý nghĩa, công cụ nào đã có thứ tốt hơn, ngoại lệ nào đã thành phổ biến.

**Tránh council thành nút thắt**: chỉ những gì ảnh hưởng nhiều team mới cần RFC; thay đổi nhỏ (sửa lỗi cấu hình, thêm quy tắc warning hiển nhiên) đi qua PR bình thường với CODEOWNERS của repo cấu hình. Đặt ngưỡng rõ ràng cho "cái gì cần RFC" trong tài liệu.
:::
:::en
## 5. How standards are made and changed

Standards imposed by one person tend to be resisted or ignored. Standards built together by the teams get defended. A common model:

**A guild, chapter or frontend council**: technical representatives from each team meeting regularly (e.g. every two weeks). Responsibilities: maintain the tech radar (see [Choosing technology and upgrade roadmaps](#/frontend/lead/frontend-strategy)), review RFCs, share lessons, own the shared config.

**The lifecycle of a lightweight RFC** for changes affecting many teams, per the diagram below:
1. **Draft**: anyone can write a short RFC (one to three pages): the problem with evidence (incidents, numbers), the proposal, alternatives considered, migration cost per team, how success is measured. The author should talk informally with the few most-affected teams before going public, to avoid surprises.
2. **Comment**: a fixed, public comment period (e.g. one or two weeks). The author responds to every comment and updates the proposal.
3. **Decision**: a decision-maker identified **up front** (the council, or the frontend lead). Consensus is the goal, but unanimity isn't required; when deadlocked, someone decides, in the spirit of "disagree and commit". The outcome may be accept, accept with changes, defer, or reject, always with reasons.
4. **Record**: the outcome is recorded as an ADR or an update to the standards docs, with a rollout plan: which config version, baseline or block immediately, timeline.
5. **Rollout and review**: roll out through the channels in sections 3 and 4. After a preset period (e.g. three months), check the success metrics written in the RFC: did the standard solve the problem?

**The exception process**: a team may deviate from the golden path if it writes down why (a paragraph in its README or a team ADR): which point, why, who carries the extra cost, when it'll be revisited. For mandatory standards, exceptions need council approval and usually expire. This keeps standards flexible and gives the council a signal when a standard no longer fits: **many teams requesting the same exception means the standard needs fixing**, not that all those teams are wrong.

**Standards need a review date.** Once a year, review them: which rules no longer make sense, which tools now have better alternatives, which exceptions have become common.

**Keep the council from becoming a bottleneck**: only changes affecting many teams need an RFC; small changes (config bug fixes, obvious warning-level rules) go through a normal PR with the config repo's CODEOWNERS. Document a clear threshold for "what needs an RFC".
:::

```mermaid
flowchart LR
    A["Draft with evidence"] --> B["Public comment period"]
    B --> C{"Decision by named owner"}
    C -- "Accept" --> D["Record as ADR with rollout plan"]
    C -- "Revise" --> A
    C -- "Reject or defer" --> X["Record reasons"]
    D --> E["Rollout via config release and baseline"]
    E --> F["Review success metrics after set period"]
    F -- "Not working" --> A
```

:::vi
## 6. Code review như một công cụ chuẩn hóa văn hóa

Review là nơi chuẩn được truyền đạt hằng ngày. Một vài quy ước giúp review giữa nhiều team suôn sẻ:

- **Hướng dẫn review viết ra**: review tìm gì (đúng đắn, thiết kế, khả năng bảo trì, test, a11y, bảo mật), không tìm gì (style, máy đã kiểm tra).
- **Nhãn mức độ cho bình luận**, ví dụ tiền tố `nit:` (nhỏ, không chặn), `suggestion:`, `blocking:`. Người được review biết cái nào phải sửa.
- **CODEOWNERS** theo thư mục để code dùng chung luôn có người hiểu nó review.
- **PR nhỏ** và có mô tả: mục đích, ảnh chụp hoặc video cho thay đổi UI, cách kiểm thử.
- **Thời gian phản hồi kỳ vọng** (ví dụ trong một ngày làm việc), có người dự phòng, để review không thành nút thắt.

Review cũng là **cảm biến** cho bộ chuẩn: nếu cùng một loại bình luận lặp lại ở nhiều PR (ví dụ "nhớ thêm label cho input"), đó là ứng viên để biến thành lint rule hoặc thành component trong design system. Mỗi bình luận lặp lại là một quy tắc chưa được tự động hóa.

Mục tiêu của review là **chia sẻ hiểu biết và nâng chất lượng**, không phải chứng tỏ ai giỏi hơn. Lead làm gương bằng cách viết bình luận tôn trọng, giải thích lý do và khen điều làm tốt.
:::
:::en
## 6. Code review as a tool for standardizing culture

Review is where standards are passed on daily. A few conventions make cross-team review go smoothly:

- **Written review guidelines**: what reviews look for (correctness, design, maintainability, tests, a11y, security) and what they don't (style, which machines already check).
- **Severity labels on comments**, e.g. prefixes like `nit:` (minor, non-blocking), `suggestion:`, `blocking:`. The author knows what must change.
- **CODEOWNERS** per folder so shared code is always reviewed by someone who understands it.
- **Small PRs** with a description: the purpose, screenshots or video for UI changes, how it was tested.
- **An expected response time** (e.g. within one working day), with backups, so review doesn't become a bottleneck.

Review is also a **sensor** for the standards: if the same kind of comment recurs across many PRs (say "remember to label this input"), it's a candidate for a lint rule or a design system component. Every recurring comment is a rule not yet automated.

The goal of review is **sharing knowledge and raising quality**, not proving who's smarter. The lead sets the example with respectful comments that explain the reasoning and praise what's done well.
:::

:::vi
## 7. Đo lường và tình huống thực tế

Chuẩn hóa có hiệu quả không? Đo bằng tín hiệu thực tế thay vì cảm giác:
- Thời gian để dev mới hoặc dev chuyển team có PR đầu tiên được merge.
- Số repo đang dùng phiên bản cấu hình chung mới nhất.
- Số vi phạm còn lại so với baseline của các quy tắc đang được đưa vào.
- Số ngoại lệ đang mở và tuổi của chúng.
- Tỷ lệ màn hình dùng design system, tỷ lệ trang đạt ngân sách hiệu năng.
- Chỉ số DORA như lead time và change failure rate (xem [Đo lường hiệu quả engineering](#/cs-foundations/lead/engineering-metrics)).
- Khảo sát định kỳ về trải nghiệm phát triển (developer experience).

**Tình huống: sáp nhập hai đội frontend sau khi mua lại một công ty.** Hai stack, hai bộ quy ước. Không ép chuyển đổi ngay. Bước một: thống nhất các điểm "bắt buộc" có lợi ngay (bảo mật, giám sát lỗi, CI cơ bản), áp dụng bằng baseline để không chặn đội mới. Bước hai: đội hình council chung có đại diện cả hai bên, cùng viết golden path cho dự án mới. Bước ba: chuyển đổi dần phần cũ khi có lý do kinh doanh (tính năng mới chạm vào, chi phí duy trì song song rõ ràng). Lắng nghe đội mới: đôi khi cách của họ tốt hơn và nên trở thành chuẩn chung, và việc chấp nhận điều đó công khai tạo niềm tin hơn bất kỳ tài liệu nào.

**Tình huống: một team liên tục vi phạm chuẩn.** Trước tiên tìm hiểu nguyên nhân: chuẩn không phù hợp với ngữ cảnh của họ? Thiếu thời gian? Không biết? Mỗi nguyên nhân có cách xử lý khác: sửa chuẩn hoặc cấp ngoại lệ, cùng product dành năng lực, hoặc đào tạo và cặp đôi. Chỉ dùng cơ chế chặn cứng (CI) cho các điểm bắt buộc thật sự.

**Tình huống: một sự cố bảo mật vừa xảy ra** (ví dụ XSS qua một trường hiển thị HTML thô). Đây là lúc chuẩn bắt buộc được chấp nhận dễ nhất, nhưng cũng dễ phản ứng thái quá. Cách làm: sửa sự cố trước; viết postmortem không đổ lỗi; từ nguyên nhân gốc rút ra quy tắc kiểm tra được (cấm `dangerouslySetInnerHTML` ngoài wrapper sanitize, như cấu hình ở phần 3); vì là bảo mật nên có thể chặn ngay ở mức error cho code mới, và dùng baseline có thời hạn ngắn cho code cũ.
:::
:::en
## 7. Measurement and realistic scenarios

Is standardization working? Measure with real signals rather than feelings:
- Time for a new or transferring developer to get their first PR merged.
- Number of repos on the latest shared config version.
- Remaining violations versus the baseline for rules being introduced.
- Number of open exceptions and how old they are.
- Share of screens using the design system, share of pages within performance budgets.
- DORA metrics like lead time and change failure rate (see [Measuring engineering effectiveness](#/cs-foundations/lead/engineering-metrics)).
- Regular developer experience surveys.

**Scenario: merging two frontend teams after an acquisition.** Two stacks, two sets of conventions. Don't force a migration immediately. Step one: align on the "mandatory" points with immediate benefit (security, error monitoring, basic CI), applied with baselines so the new team isn't blocked. Step two: form a joint council with representatives from both sides and write the golden path for new projects together. Step three: migrate old parts gradually when there's a business reason (a new feature touches them, the cost of running both is clear). Listen to the new team: sometimes their way is better and should become the shared standard, and accepting that publicly builds more trust than any document.

**Scenario: one team keeps violating standards.** First find out why: does the standard not fit their context? Lack of time? Not aware? Each cause has a different remedy: fix the standard or grant an exception, secure capacity with product, or train and pair. Use hard blocks (CI) only for the genuinely mandatory points.

**Scenario: a security incident just happened** (e.g. XSS through a field rendering raw HTML). This is when a mandatory standard is easiest to accept, but also when overreaction is likely. The approach: fix the incident first; write a blameless postmortem; derive a checkable rule from the root cause (ban `dangerouslySetInnerHTML` outside the sanitizing wrapper, as configured in section 3); because it's security, block it at error level for new code immediately, and use a short-deadline baseline for old code.
:::

:::vi
## 8. Lỗi hay gặp

- **Chuẩn hóa sở thích** (style, cách đặt tên nội bộ) bằng tranh luận thay vì để formatter quyết.
- **Viết tài liệu chuẩn dài mà không tự động hóa**: không ai đọc, không ai tuân thủ.
- **Bật quy tắc mới thành error ngay** trên codebase cũ, làm đỏ CI và tạo phản ứng tiêu cực.
- **Baseline không có chủ và không có hạn**, trở thành giấy phép vĩnh viễn cho nợ cũ.
- **Release cấu hình chung mà không phân biệt major/minor**, khiến bot tự merge một thay đổi làm đỏ CI cả tổ chức.
- **Council biến thành nút thắt**: mọi quyết định nhỏ đều phải chờ họp.
- **Không có cơ chế ngoại lệ**, nên team lách chuẩn một cách âm thầm.
- **Chuẩn không bao giờ được xem xét lại** và trở nên lỗi thời.
- **Lead tự viết hết chuẩn** thay vì để các team cùng sở hữu.
:::
:::en
## 8. Common mistakes

- **Standardizing taste** (style, internal naming) through debate instead of letting the formatter decide.
- **Long standards documents without automation**: nobody reads or follows them.
- **Turning new rules into errors immediately** on an old codebase, turning CI red and creating backlash.
- **Baselines with no owner and no deadline**, becoming a permanent licence for old debt.
- **Releasing shared config without distinguishing major from minor**, so a bot auto-merges a change that turns the whole organization's CI red.
- **The council becomes a bottleneck**: every small decision waits for a meeting.
- **No exception mechanism**, so teams quietly work around the standards.
- **Standards that are never reviewed** and go stale.
- **The lead writes all the standards alone** instead of letting teams co-own them.
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. Bạn quyết định chuẩn hóa điểm nào và để team tự do điểm nào? / How do you decide what to standardize and what to leave to teams?</summary>

:::vi
Tôi hỏi: nếu hai team làm khác nhau ở điểm này thì ai bị thiệt và thiệt bao nhiêu. Những gì ảnh hưởng người dùng, pháp lý hay bảo mật, như accessibility tối thiểu, xử lý HTML thô, TypeScript strict, design system, giám sát lỗi, thì là ứng viên bắt buộc; nếu máy kiểm tra được thì chặn trong CI, nếu không thì phải đầu tư để kiểm tra được hoặc hạ xuống khuyến nghị. Những gì chủ yếu ảnh hưởng chi phí phối hợp, như thư viện state hay test, là golden path, được đi lệch nếu ghi lý do. Phần còn lại như cách chia component nội bộ hay quy trình team thì team tự quyết. Tôi cũng ước lượng chi phí áp dụng: chuẩn đúng nhưng đắt thì cần lộ trình. Và tôi luôn có thể giải thích bằng một câu cụ thể vì sao một điểm là bắt buộc.
:::
:::en
I ask: if two teams do this differently, who loses and how much? Things affecting users, legal or security, like baseline accessibility, raw HTML handling, TypeScript strict, the design system and error monitoring, are mandatory candidates; if a machine can check them they're blocked in CI, otherwise I invest in making them checkable or downgrade them to recommended. Things mainly affecting coordination cost, like state or test libraries, are the golden path; teams can deviate with a written reason. The rest, like internal component structure or team rituals, is the team's call. I also estimate adoption cost: a correct but expensive standard needs a roadmap. And I can always explain in one concrete sentence why something is mandatory.
:::

</details>

<details>
<summary>Q2. Bạn đưa một quy tắc lint mới vào mười repo đang có hàng nghìn vi phạm như thế nào? / How do you roll out a new lint rule to ten repos with thousands of existing violations?</summary>

:::vi
Quy tắc đi qua RFC trước để các team hiểu và đồng ý vì sao cần nó. Sau đó tôi chạy thử trên các repo để đếm vi phạm, rồi release trong package cấu hình chung. Mỗi repo commit một baseline vi phạm hiện có, CI chỉ chặn vi phạm mới; baseline chỉ được giảm, không bao giờ tăng nếu không có review riêng, giống một bánh cóc. Nếu có thể, tôi viết codemod để sửa tự động phần lớn. Phần còn lại các team dọn khi chạm vào file, với dashboard công khai theo từng repo. Baseline có người sở hữu và mốc thời gian. Khi về 0, xoá baseline và chuyển quy tắc thành error, đó là một bản major của package cấu hình.
:::
:::en
The rule goes through an RFC first so teams understand and agree on why it's needed. Then I dry-run it on the repos to count violations and release it in the shared config package. Each repo commits a baseline of existing violations, and CI only blocks new ones; the baseline can only go down, never up without a separate review, like a ratchet. Where possible I write a codemod to fix most of them automatically. Teams clean the rest as they touch files, with a public per-repo dashboard. The baseline has an owner and a target date. At zero, the baseline is deleted and the rule becomes an error, released as a major version of the config package.
:::

</details>

<details>
<summary>Q3. Một team phàn nàn rằng chuẩn chung làm họ chậm. Bạn xử lý thế nào? / A team complains the shared standards slow them down. How do you respond?</summary>

:::vi
Tôi lắng nghe cụ thể: chuẩn nào, chậm ở đâu, có số liệu không. Có ba khả năng. Chuẩn không phù hợp với ngữ cảnh của họ, thì cho ngoại lệ có ghi lý do và thời hạn xem xét lại, và nếu nhiều team cùng xin ngoại lệ một điểm thì sửa chuẩn qua RFC. Chuẩn đúng nhưng công cụ hỗ trợ kém, ví dụ CI chậm hay template thiếu, thì đó là việc của nhóm platform cần cải thiện. Hoặc chuẩn đúng và cái giá là có chủ đích, như a11y hay bảo mật, thì tôi giải thích lợi ích và rủi ro, và giúp họ làm hiệu quả hơn. Tôi coi phản hồi này là dữ liệu quý, không phải sự chống đối.
:::
:::en
I listen for specifics: which standard, slow where, any numbers? There are three possibilities. The standard doesn't fit their context: grant an exception with a written reason and a review date, and if many teams request the same exception, change the standard through an RFC. The standard is right but tooling is poor, like slow CI or a weak template: that's work for the platform group. Or the standard is right and the cost is intentional, as with a11y or security: I explain the benefits and risks and help them do it more efficiently. I treat this feedback as valuable data, not resistance.
:::

</details>

<details>
<summary>Q4. Làm sao để code review giữa nhiều team không thành nút thắt hoặc tranh cãi? / How do you keep cross-team code review from becoming a bottleneck or a battleground?</summary>

:::vi
Đầu tiên, đẩy hết những gì máy làm được sang máy: formatter, linter, type check, test, để review không bàn chuyện style. Thứ hai, có hướng dẫn review viết ra, kèm nhãn mức độ cho bình luận như `nit`, `suggestion`, `blocking`. Thứ ba, CODEOWNERS rõ ràng và kỳ vọng thời gian phản hồi, ví dụ trong một ngày làm việc, có người dự phòng. Thứ tư, khuyến khích PR nhỏ có mô tả tốt. Tôi cũng theo dõi bình luận lặp lại để biến chúng thành lint rule hay component. Cuối cùng, Lead làm gương về giọng điệu: giải thích lý do, khen điều làm tốt, và chuyển tranh luận dài sang trao đổi trực tiếp hoặc RFC thay vì kéo dài trong PR.
:::
:::en
First, push everything machines can do to machines: formatter, linter, type check, tests, so reviews don't discuss style. Second, written review guidelines with severity labels like `nit`, `suggestion`, `blocking`. Third, clear CODEOWNERS and a response-time expectation, say within one working day, with backups. Fourth, encourage small, well-described PRs. I also watch for recurring comments and turn them into lint rules or components. Finally, the lead sets the tone: explain reasoning, praise good work, and move long debates to a conversation or an RFC instead of dragging them out in the PR.
:::

</details>

<details>
<summary>Q5. Bạn phân phối cấu hình chung cho nhiều repo thế nào để không làm vỡ CI của mọi người? / How do you distribute shared config to many repos without breaking everyone's CI?</summary>

:::vi
Tôi coi cấu hình chung là một sản phẩm có version: các package như `eslint-config`, `tsconfig` được release theo semantic versioning, trong đó thay đổi có thể làm đỏ CI là major, thêm quy tắc warning là minor. Trước khi release, CI của repo cấu hình chạy thử trên vài repo đại diện để biết trước số vi phạm. Bot cập nhật dependency mở PR ở mọi repo; minor và patch tự merge khi CI xanh, major thì team xem xét với thời hạn và changelog kèm hướng dẫn hoặc codemod. Một dashboard theo dõi version của từng repo, repo tụt lại là tín hiệu để hỏi thăm. Quy tắc mới lớn thì đi cùng baseline để không chặn ai vì nợ cũ.
:::
:::en
I treat shared config as a versioned product: packages like `eslint-config` and `tsconfig` are released with semantic versioning, where a change that can turn CI red is major and a new warning-level rule is minor. Before release, the config repo's CI dry-runs against a few representative repos to know the violation count in advance. A dependency bot opens PRs in every repo; minors and patches auto-merge when CI is green, majors get team review with a deadline and a changelog with instructions or a codemod. A dashboard tracks each repo's version, and lagging repos are a signal to check in. Big new rules ship with a baseline so nobody is blocked by old debt.
:::

</details>

:::vi
## 10. Tóm tắt

- Chuẩn hóa để giảm chi phí phối hợp, nhưng quá mức thì giết sự chủ động.
- Khung quyết định: ai bị thiệt nếu khác nhau, thiệt hại rơi vào người dùng hay phối hợp, máy kiểm tra được không, chi phí áp dụng có tương xứng không.
- Ba mức: bắt buộc (CI chặn), khuyến nghị (golden path, ngoại lệ có lý do), tự do.
- Cấu hình chung là sản phẩm có version: chạy thử trước, semver cho chuẩn, bot cập nhật, dashboard version.
- Quy tắc mới vào codebase cũ: đo, baseline, chặn vi phạm mới, ratchet giảm dần, rồi mới thành error; baseline phải có chủ và hạn.
- RFC có vòng đời rõ: draft, góp ý, quyết định bởi người được chỉ định, ghi ADR, triển khai, kiểm tra lại chỉ số.
- Ngoại lệ là tín hiệu; nhiều ngoại lệ cùng điểm nghĩa là chuẩn cần sửa. Chuẩn có ngày xem xét lại.
- Review có hướng dẫn, nhãn mức độ, CODEOWNERS; bình luận lặp lại là quy tắc chưa tự động hóa.
:::
:::en
## 10. Summary

- Standardize to reduce coordination costs, but overdo it and you kill autonomy.
- Decision framework: who loses if teams differ, does the harm land on users or on coordination, can a machine check it, is the adoption cost proportionate.
- Three levels: mandatory (CI blocks), recommended (golden path, exceptions with a reason), free.
- Shared config is a versioned product: dry runs first, semver for standards, update bots, a version dashboard.
- New rules on old code: measure, baseline, block new violations, ratchet down, then make it an error; baselines need an owner and a deadline.
- RFCs have a clear lifecycle: draft, comment, decision by a named owner, ADR, rollout, metric review.
- Exceptions are signals; many exceptions on one point mean the standard needs fixing. Standards have a review date.
- Reviews have guidelines, severity labels, CODEOWNERS; a recurring comment is a rule not yet automated.
:::
