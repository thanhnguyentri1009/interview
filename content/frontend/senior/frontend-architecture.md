---
title_vi: Kiến trúc frontend quy mô lớn
title_en: Large-scale frontend architecture
summary_vi: "Khi codebase frontend có hàng trăm nghìn dòng và nhiều team cùng sửa, vấn đề không còn là chọn framework mà là ranh giới module, hướng phụ thuộc, phân loại state và cách giữ kiến trúc không bị mục. Bài này giải thích cơ chế bên dưới: vì sao coupling làm chi phí thay đổi tăng vọt, vòng phụ thuộc gây lỗi ra sao khi module được đánh giá, cache server state hoạt động thế nào, và cách ép quy tắc bằng công cụ."
summary_en: "When a frontend codebase reaches hundreds of thousands of lines and many teams touch it, the problem is no longer the framework but module boundaries, dependency direction, state classification and keeping the architecture from rotting. This article explains the mechanisms underneath: why coupling makes the cost of change explode, how cycles break during module evaluation, how a server-state cache works, and how to enforce rules with tools."
tags: architecture, frontend, react, scalability, senior, interview
---

:::vi
## 1. Vấn đề: vì sao frontend lớn bị "mục"?

Một app React nhỏ tổ chức kiểu `components/`, `hooks/`, `utils/`, `services/` chạy rất ổn. Khi app lên vài trăm màn hình và ba bốn team cùng làm, các triệu chứng quen thuộc xuất hiện:

- **Sửa một chỗ, vỡ chỗ khác.** Component `Button` trong `components/` bị 200 nơi import, ai cũng thêm một prop cho trường hợp riêng của mình.
- **Không ai biết code thuộc về ai.** Thư mục `utils/` thành bãi rác, file `helpers.ts` 3000 dòng.
- **Phụ thuộc vòng (circular dependency)**: module checkout import từ profile, profile lại import ngược từ checkout. Bundler vẫn build được, nhưng lúc chạy có biến `undefined` hoặc `ReferenceError` khó hiểu.
- **Build và test chậm dần**, vì mọi thứ dính vào nhau nên đổi một file là phải chạy lại gần như toàn bộ.
- **State lộn xộn**: dữ liệu server bị copy vào global store rồi lệch với server; một store khổng lồ mà mọi màn hình đều subscribe.

Gốc rễ của tất cả là **coupling (độ kết dính giữa các module) không được kiểm soát**. Hãy nghĩ codebase như một đồ thị: mỗi file là một đỉnh, mỗi câu `import` là một cạnh có hướng. Khi bạn sửa file X, mọi file *phụ thuộc vào X* (trực tiếp hoặc gián tiếp) đều có thể bị ảnh hưởng. Tập hợp đó gọi là **blast radius** (bán kính ảnh hưởng) của thay đổi.

Với n module không có quy tắc, số cạnh có thể lên tới khoảng n². Khi đồ thị dày đặc, blast radius của gần như mọi file là "cả app". Đó là lý do chi phí thay đổi tăng nhanh hơn kích thước codebase: thêm 10% code có thể làm số đường lan truyền thay đổi tăng nhiều hơn 10%.

Kiến trúc frontend ở cấp Senior là trả lời câu hỏi: **làm sao để nhiều người sửa code song song mà blast radius của mỗi thay đổi vẫn nhỏ?** Câu trả lời xoay quanh ba thứ: ranh giới (boundary), hướng phụ thuộc, và cơ chế tự động giữ các quy tắc đó.
:::
:::en
## 1. The problem: why do large frontends rot?

A small React app organized as `components/`, `hooks/`, `utils/`, `services/` works fine. When the app grows to hundreds of screens and three or four teams work on it, familiar symptoms appear:

- **Fix one thing, break another.** A `Button` in `components/` is imported in 200 places, and everyone adds a prop for their own special case.
- **Nobody knows who owns what.** `utils/` becomes a dumping ground, with a 3000-line `helpers.ts`.
- **Circular dependencies**: checkout imports from profile, and profile imports back from checkout. The bundler still builds, but at run time you get baffling `undefined` values or `ReferenceError`s.
- **Builds and tests slow down**, because everything is entangled, so changing one file reruns almost everything.
- **Messy state**: server data copied into a global store and drifting from the server; one giant store every screen subscribes to.

The root of all of this is **uncontrolled coupling** between modules. Think of the codebase as a graph: every file is a node, every `import` a directed edge. When you change file X, every file that *depends on X* (directly or transitively) may be affected. That set is the change's **blast radius**.

With n modules and no rules, the number of edges can approach n². Once the graph is dense, the blast radius of nearly every file is "the whole app". That's why the cost of change grows faster than the codebase: adding 10% more code can add more than 10% more paths along which changes propagate.

Senior-level frontend architecture answers one question: **how do many people change code in parallel while keeping each change's blast radius small?** The answer revolves around three things: boundaries, dependency direction, and mechanisms that enforce those rules automatically.
:::

:::vi
## 2. Coupling và cohesion: cơ chế lan truyền thay đổi

Hai khái niệm nền tảng:

- **Cohesion (độ gắn kết)**: những thứ thay đổi cùng nhau có nằm cùng nhau không. Code của tính năng checkout (component, hook, API, type) thường thay đổi cùng một PR. Nếu chúng nằm rải ở năm thư mục, mỗi thay đổi phải chạm năm nơi.
- **Coupling (độ phụ thuộc)**: một module biết bao nhiêu về module khác. Import một hàm qua public API là coupling thấp; import thẳng vào file nội bộ rồi dựa vào cấu trúc object bên trong là coupling cao.

Mục tiêu là **cohesion cao bên trong module, coupling thấp giữa các module**. Đi qua một ví dụ cụ thể để thấy khác biệt. Giả sử backend đổi field `total_amount` thành `amount`:

| Bước | Codebase tổ chức theo loại file | Codebase theo feature có mapping tại biên |
|---|---|---|
| 1. Tìm chỗ dùng field | `grep` ra 14 file trong `components/`, `utils/`, `store/` | Chỉ hàm `toOrder` trong `features/orders/api` đọc DTO |
| 2. Sửa | 14 file, 3 team review | 1 dòng, team orders review |
| 3. Kiểm tra ảnh hưởng | Không chắc, vì `utils/format.ts` cũng được checkout dùng | Model `Order` không đổi, nên mọi nơi dùng `Order` không bị ảnh hưởng |
| 4. Test chạy lại | Gần như toàn bộ, vì `utils/` bị mọi thứ import | Chỉ test của orders (với công cụ affected trong monorepo) |

Hai chỉ số giúp đo coupling của một module:

- **Fan-in** (số module import nó): fan-in cao nghĩa là module rất ổn định hoặc rất nguy hiểm khi sửa. `shared/ui/Button` có fan-in cao là bình thường, *miễn là* nó ổn định và không biết gì về business.
- **Fan-out** (số module nó import): fan-out cao nghĩa là module dễ vỡ, vì bất kỳ dependency nào đổi cũng kéo nó theo.

Nguyên tắc rút ra (thường gọi là **Stable Dependencies Principle**): **hãy phụ thuộc về phía thứ ổn định hơn mình**. Code business thay đổi hằng tuần nên phụ thuộc vào UI kit và tiện ích ít thay đổi, chứ không bao giờ ngược lại. Toàn bộ cấu trúc tầng ở phần sau chỉ là cách hiện thực hóa nguyên tắc này.
:::
:::en
## 2. Coupling and cohesion: how change propagates

Two foundational concepts:

- **Cohesion**: do things that change together live together? Checkout code (components, hooks, API calls, types) usually changes in the same PR. If it's spread across five folders, every change touches five places.
- **Coupling**: how much one module knows about another. Importing a function through a public API is low coupling; importing an internal file and relying on the shape of its inner objects is high coupling.

The goal is **high cohesion inside a module, low coupling between modules**. Walk through a concrete example to see the difference. Suppose the backend renames the field `total_amount` to `amount`:

| Step | Codebase organized by file type | Feature-based codebase with boundary mapping |
|---|---|---|
| 1. Find usages | `grep` finds 14 files across `components/`, `utils/`, `store/` | Only `toOrder` in `features/orders/api` reads the DTO |
| 2. Change | 14 files, 3 teams review | 1 line, the orders team reviews |
| 3. Check impact | Unsure, because `utils/format.ts` is also used by checkout | The `Order` model is unchanged, so nothing that uses `Order` is affected |
| 4. Tests rerun | Nearly everything, since everything imports `utils/` | Only orders tests (with an affected-graph tool in a monorepo) |

Two metrics measure a module's coupling:

- **Fan-in** (how many modules import it): high fan-in means the module is either very stable or very dangerous to change. `shared/ui/Button` having high fan-in is normal, *as long as* it's stable and knows nothing about the business.
- **Fan-out** (how many modules it imports): high fan-out means the module is fragile, because any dependency changing drags it along.

The resulting principle (often called the **Stable Dependencies Principle**): **depend in the direction of things more stable than you**. Business code that changes weekly should depend on a rarely changing UI kit and utilities, never the reverse. The whole layer structure below is just a way of putting this principle into practice.
:::

:::vi
## 3. Tổ chức theo tính năng và quy tắc tầng

Nguyên tắc đầu tiên: **nhóm code theo domain/tính năng, không theo loại kỹ thuật**. Mọi thứ của "checkout" nằm chung một chỗ. Xóa tính năng là xóa một thư mục. Team sở hữu tính năng thì sở hữu một thư mục.

Một cấu trúc phổ biến chia code thành các **tầng (layer)**, từ hay thay đổi nhất ở trên đến ổn định nhất ở dưới:

- **app**: khởi tạo, routing, provider, cấu hình toàn cục. Được import mọi thứ.
- **pages/routes**: ghép các feature lại thành màn hình. Mỏng, ít logic.
- **features**: từng domain (checkout, catalog, profile). **Feature không import trực tiếp feature khác.**
- **entities** (tùy chọn): model dùng chung giữa nhiều feature, ví dụ `User`, `Product`.
- **shared**: UI kit, tiện ích, API client. **Không biết gì về business.**

Quy tắc cốt lõi có hai vế: **tầng trên được import tầng dưới, không bao giờ ngược lại**, và **module cùng tầng không import lẫn nhau**. Vế thứ hai quan trọng không kém: nếu cho phép feature import feature, đồ thị giữa các feature lại thành n² cạnh như cũ.

Vì sao hai quy tắc này loại bỏ được vòng phụ thuộc? Vì nếu mọi cạnh chỉ đi từ tầng cao xuống tầng thấp hơn hẳn, đồ thị là một **DAG** (đồ thị có hướng không chu trình) theo định nghĩa: không có đường nào quay lên được. Sơ đồ dưới thể hiện các hướng import được phép (mũi tên liền) và bị cấm (mũi tên đứt).

Đây cũng là tinh thần của Feature-Sliced Design, một phương pháp có tên gọi cụ thể, nhưng ý tưởng thì không phụ thuộc vào phương pháp nào.
:::
:::en
## 3. Organizing by feature, and the layer rules

First principle: **group code by domain/feature, not by technical kind**. Everything for "checkout" lives together. Deleting the feature means deleting one folder. A team that owns a feature owns one folder.

A common structure splits code into **layers**, from most frequently changing at the top to most stable at the bottom:

- **app**: bootstrapping, routing, providers, global config. May import anything.
- **pages/routes**: compose features into screens. Thin, little logic.
- **features**: one per domain (checkout, catalog, profile). **A feature never imports another feature directly.**
- **entities** (optional): models shared across features, e.g. `User`, `Product`.
- **shared**: UI kit, utilities, API client. **Knows nothing about the business.**

The core rule has two halves: **upper layers import lower layers, never the reverse**, and **modules on the same layer don't import each other**. The second half matters just as much: if features may import features, the graph between features is back to n² edges.

Why do these two rules eliminate cycles? Because if every edge goes from a layer to a strictly lower one, the graph is a **DAG** (directed acyclic graph) by construction: no path can climb back up. The diagram below shows allowed import directions (solid arrows) and forbidden ones (dashed arrows).

This is also the spirit of Feature-Sliced Design, a named methodology, but the idea doesn't depend on any one methodology.
:::

```mermaid
flowchart TD
    App["app: providers, router"] --> Pages["pages: compose features"]
    Pages --> Cart["features/cart"]
    Pages --> Catalog["features/catalog"]
    Cart --> Entities["entities: User, Product"]
    Catalog --> Entities
    Entities --> Shared["shared: ui, lib, api client"]
    Cart --> Shared
    Catalog --> Shared
    Catalog -. "forbidden: same layer" .-> Cart
    Shared -. "forbidden: upward" .-> Catalog
```

```text
src/
  app/            # providers, router, error boundaries, config
  pages/
    product/      # composes catalog + cart features
  features/
    catalog/
      api/        # queries and mutations for this domain
      ui/         # components private to the feature
      model/      # hooks, state, business rules
      index.ts    # public API: the only allowed import path
    cart/
  entities/
    user/
  shared/
    ui/           # design-system components
    lib/          # pure utilities
    api/          # http client, auth interceptors
```

:::vi
## 4. Public API và chuyện gì xảy ra với vòng phụ thuộc

Mỗi feature có **public API**: một file `index.ts` export những gì bên ngoài được dùng. Mọi thứ còn lại là private. Team sở hữu có thể đổi tên file, tách component, đổi cấu trúc state bên trong mà không phá ai, vì hợp đồng duy nhất là những gì `index.ts` export.

**Vòng phụ thuộc gây lỗi như thế nào?** Để hiểu, cần biết ES module được nạp ra sao. Quá trình có ba pha:

1. **Construction (dựng đồ thị):** đọc file entry, tìm mọi `import`, tải và parse đệ quy cho tới khi có toàn bộ đồ thị module.
2. **Linking (liên kết):** tạo "khe" cho mỗi binding được export và nối các import vào đúng khe đó. Lúc này chưa có giá trị nào; binding khai báo bằng `let`, `const`, `class` ở trạng thái chưa khởi tạo (TDZ, temporal dead zone).
3. **Evaluation (đánh giá):** chạy code top-level của từng module theo thứ tự **duyệt sâu, hậu thứ tự (post-order DFS)**: module con được chạy xong trước module cha. Mỗi module chỉ chạy một lần.

Khi có vòng A → B → A, thuật toán DFS đi từ A sang B, rồi thấy A "đang được xử lý" nên **không quay lại A**. B chạy trước trong khi A chưa chạy dòng nào. Theo dõi trạng thái với ví dụ ở đoạn code bên dưới (entry là `checkout.ts`):

| Bước | Đang chạy | `TAX_RATE` của checkout | Kết quả |
|---|---|---|---|
| 1 | Bắt đầu đánh giá `checkout.ts`, gặp import `profile.ts` nên đi sâu vào trước | chưa khởi tạo (TDZ) | |
| 2 | `profile.ts` import lại `checkout.ts`: đã "đang xử lý", bỏ qua | TDZ | |
| 3 | Chạy top-level của `profile.ts`: `const label = formatTax(TAX_RATE)` | TDZ | **ReferenceError**: không truy cập được `TAX_RATE` trước khi khởi tạo |
| 3' | Nếu `profile.ts` chỉ dùng `TAX_RATE` *bên trong một hàm* gọi sau này | TDZ lúc này, nhưng không ai đọc | Không lỗi |
| 4 | Quay lại chạy `checkout.ts`: gán `TAX_RATE = 0.1` | 0.1 | |

Hai kết luận quan trọng. Thứ nhất, vòng phụ thuộc chỉ nổ khi có code **chạy ngay ở top-level** đọc giá trị của module kia. Vì vậy nó thường "đang chạy bình thường" rồi bỗng vỡ khi ai đó thêm một dòng top-level, hoặc đổi thứ tự import làm entry khác đi. Thứ hai, triệu chứng phụ thuộc định dạng module: với ESM thật là `ReferenceError`; với CommonJS (hoặc code đã được chuyển sang CommonJS) bạn nhận một object `exports` đang làm dở, nên giá trị là `undefined` thay vì lỗi. Cách hiển thị cụ thể còn tùy bundler. Kiến trúc tầng loại bỏ cả lớp lỗi này từ gốc.

**Cái giá của barrel file.** `index.ts` re-export là cách hiện thực public API, nhưng một barrel re-export *mọi thứ* (nhất là ở `shared`) có hai tác hại. Một: khi import một hàm, bundler hoặc dev server phải nạp và phân tích mọi module mà barrel trỏ tới; nếu có module có side effect (code chạy khi import), tree-shaking không dám bỏ nó. Hai: barrel dễ tạo vòng phụ thuộc ngầm, vì `a.ts` import từ `index.ts`, mà `index.ts` lại re-export `a.ts`. Thực tế tốt: barrel nhỏ ở cấp feature (đó là public API), còn `shared` cho import theo đường dẫn con rõ ràng và khai báo `sideEffects` trong `package.json` khi là package.
:::
:::en
## 4. Public APIs, and what actually happens with a cycle

Each feature has a **public API**: an `index.ts` exporting what outsiders may use. Everything else is private. The owning team can rename files, split components and restructure internal state without breaking anyone, because the only contract is what `index.ts` exports.

**How does a cycle break things?** To understand it, you need to know how ES modules load. There are three phases:

1. **Construction:** read the entry file, find every `import`, fetch and parse recursively until the whole module graph is known.
2. **Linking:** create a "slot" for each exported binding and wire each import to that slot. No values exist yet; bindings declared with `let`, `const` or `class` are uninitialized (the TDZ, temporal dead zone).
3. **Evaluation:** run each module's top-level code in **depth-first post-order**: a dependency finishes before the module that imports it. Each module runs exactly once.

With a cycle A → B → A, the DFS goes from A into B, sees A is "in progress" and **doesn't go back into A**. B runs first while A hasn't run a single line. Track the state with the example in the code below (the entry is `checkout.ts`):

| Step | Running | checkout's `TAX_RATE` | Result |
|---|---|---|---|
| 1 | Start evaluating `checkout.ts`; it imports `profile.ts`, so go deeper first | uninitialized (TDZ) | |
| 2 | `profile.ts` imports `checkout.ts` back: already "in progress", skip | TDZ | |
| 3 | Run `profile.ts` top level: `const label = formatTax(TAX_RATE)` | TDZ | **ReferenceError**: cannot access `TAX_RATE` before initialization |
| 3' | If `profile.ts` only reads `TAX_RATE` *inside a function* called later | TDZ now, but nobody reads it | No error |
| 4 | Back to `checkout.ts`: assign `TAX_RATE = 0.1` | 0.1 | |

Two important conclusions. First, a cycle only blows up when some **top-level code** reads the other module's value. That's why it "works fine" for months and suddenly breaks when someone adds a top-level line, or reorders imports so the entry changes. Second, the symptom depends on the module format: with real ESM it's a `ReferenceError`; with CommonJS (or code compiled down to CommonJS) you get a half-filled `exports` object, so the value is `undefined` instead of an error. The exact behavior also depends on the bundler. The layer architecture removes this whole class of bugs at the root.

**The cost of barrel files.** A re-exporting `index.ts` is how you implement a public API, but a barrel that re-exports *everything* (especially in `shared`) does two kinds of harm. One: to import a single function, the bundler or dev server must load and analyze every module the barrel points to; if any of them has side effects (code that runs on import), tree-shaking can't safely drop it. Two: barrels easily create hidden cycles, because `a.ts` imports from `index.ts`, which re-exports `a.ts`. Good practice: small barrels at the feature level (that is the public API), while `shared` is imported via explicit subpaths, with `sideEffects` declared in `package.json` when it's a package.
:::

```ts
// features/checkout/checkout.ts (entry in this example)
import { profileLabel } from '../profile/profile'
export const TAX_RATE = 0.1
export function formatTax(rate: number) { return `${rate * 100}%` }
console.log(profileLabel)

// features/profile/profile.ts
import { TAX_RATE, formatTax } from '../checkout/checkout'
// ❌ Top-level read during evaluation: checkout.ts hasn't run yet
//    ESM: ReferenceError (TDZ). CommonJS output: undefined.
export const profileLabel = formatTax(TAX_RATE)

// ✅ Deferred read: by the time this runs, checkout.ts has finished evaluating
export const getProfileLabel = () => formatTax(TAX_RATE)
// Note: formatTax itself is a hoisted function declaration, so calling it works;
// TAX_RATE is a const binding, so reading it early throws.
```

:::vi
## 5. Ép quy tắc bằng công cụ, không bằng lời nhắc

Quy tắc kiến trúc chỉ viết trong wiki sẽ bị vi phạm trong vòng vài tuần, không phải vì dev cẩu thả mà vì khi deadline gấp, import thẳng là đường ngắn nhất. Senior phải biến quy tắc thành **kiểm tra tự động chạy trong CI**.

**Một lint rule về import hoạt động thế nào?** Các rule như `no-restricted-imports` hay plugin boundaries đều làm theo các bước:

1. Parse file thành AST, tìm mọi node `ImportDeclaration` (và `import()` động, `require` tùy rule).
2. Lấy chuỗi đường dẫn (`'@/features/cart/ui/CartIcon'`). Rule đơn giản so khớp chuỗi đó với pattern glob. Plugin mạnh hơn còn **resolve** đường dẫn ra file thật (qua alias của tsconfig) để biết file đích thuộc tầng nào.
3. Xác định "phần tử" của file nguồn và file đích (ví dụ nguồn là `features/catalog`, đích là `features/cart`).
4. Tra bảng quy tắc: cặp (catalog → cart) có được phép không. Nếu không, báo lỗi kèm thông điệp hướng dẫn.

Vì `no-restricted-imports` chỉ so chuỗi, nó không bắt được đường dẫn tương đối kiểu `../../cart/ui`. Đó là lý do nên kết hợp với quy tắc "cấm import tương đối vượt ra khỏi feature" hoặc dùng plugin có resolve.

Bộ công cụ thường dùng:

- **ESLint `no-restricted-imports`**, `eslint-plugin-boundaries`, `import/no-cycle`: cấm import xuyên feature, deep import, vòng phụ thuộc. Lưu ý `import/no-cycle` phải duyệt đồ thị nên có thể chậm trên repo lớn.
- **dependency-cruiser**: mô tả quy tắc phụ thuộc dạng cấu hình, chạy trên toàn đồ thị và vẽ đồ thị.
- **Monorepo tool** (Nx có module boundary rules dựa trên tag; với Turborepo thì tách package riêng): khi mỗi feature là một package, ranh giới được ép ở mức package, và package manager không cho import package chưa khai báo trong dependency. Xem [Micro-frontends và monorepo](#/frontend/senior/micro-frontends).
- **Trường `exports` trong `package.json`**: chỉ những đường dẫn liệt kê mới import được; deep import bị resolver từ chối.
- **CODEOWNERS**: mỗi thư mục có team chịu trách nhiệm review, để thay đổi `shared/` luôn có người giữ cửa.
:::
:::en
## 5. Enforce rules with tools, not reminders

Architecture rules that live only in a wiki get violated within weeks, not because developers are careless but because under deadline pressure a direct import is the shortest path. A senior turns the rules into **automated checks in CI**.

**How does an import lint rule work?** Rules like `no-restricted-imports` or the boundaries plugins all follow these steps:

1. Parse the file into an AST and find every `ImportDeclaration` node (and dynamic `import()` or `require`, depending on the rule).
2. Take the path string (`'@/features/cart/ui/CartIcon'`). A simple rule matches that string against glob patterns. Stronger plugins also **resolve** the path to the real file (through tsconfig aliases) to know which layer the target belongs to.
3. Determine the "element" of the source and target files (e.g. source is `features/catalog`, target is `features/cart`).
4. Look up the rule table: is the pair (catalog → cart) allowed? If not, report an error with a guiding message.

Because `no-restricted-imports` only matches strings, it misses relative paths like `../../cart/ui`. That's why you pair it with a "no relative imports leaving the feature" rule or use a resolving plugin.

The usual toolkit:

- **ESLint `no-restricted-imports`**, `eslint-plugin-boundaries`, `import/no-cycle`: forbid cross-feature imports, deep imports and cycles. Note that `import/no-cycle` has to walk the graph, so it can be slow on large repos.
- **dependency-cruiser**: describe dependency rules as config, run them over the whole graph, and render the graph.
- **Monorepo tools** (Nx has tag-based module boundary rules; with Turborepo you split into packages): when each feature is a package, boundaries are enforced at the package level, and the package manager won't let you import a package you haven't declared as a dependency. See [Micro-frontends and monorepos](#/frontend/senior/micro-frontends).
- **The `exports` field in `package.json`**: only the listed paths can be imported; deep imports are rejected by the resolver.
- **CODEOWNERS**: each folder has a team responsible for reviews, so changes to `shared/` always have a gatekeeper.
:::

```js
// eslint.config.js (flat config)
export default [
  {
    files: ['src/features/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          // A feature must not reach into another feature at all
          { group: ['@/features/*'], message: 'Compose features in pages/, or move shared code to entities/.' },
          { group: ['@/pages/*', '@/app/*'], message: 'Features must not depend on upper layers.' },
        ],
      }],
    },
  },
  {
    files: ['src/pages/**', 'src/app/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          // Pages may use features, but only through their public index.ts
          { group: ['@/features/*/*'], message: 'Import from the feature public API (index.ts) only.' },
        ],
      }],
    },
  },
  {
    files: ['src/shared/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@/features/*', '@/pages/*', '@/entities/*'], message: 'shared/ must not depend on business code.' }],
      }],
    },
  },
]
```

:::vi
## 6. Khi hai feature cần nói chuyện với nhau

Ranh giới cứng sẽ sớm gặp tình huống thật: trang sản phẩm (catalog) cần biết sản phẩm đã có trong giỏ (cart) chưa, và nút "thêm vào giỏ" nằm trong thẻ sản phẩm. Có ba cách, theo thứ tự ưu tiên:

1. **Ghép ở tầng trên (composition).** Page import cả hai feature qua public API, đọc trạng thái giỏ từ hook của cart, truyền xuống component của catalog qua prop (`inCart`, `onAddToCart`). Catalog không biết cart tồn tại; nó chỉ nhận một callback. Đây là inversion of control ở mức component.
2. **Đẩy phần chung xuống tầng thấp hơn.** Nếu năm feature cùng cần "giỏ có gì", đưa type `CartItem` và hook đọc giỏ xuống `entities/cart`. Logic thay đổi giỏ (mutation, khuyến mãi) vẫn ở feature.
3. **Giao tiếp qua kênh trung gian có hợp đồng.** Với server state, cả hai dùng chung một query key nên cache tự đồng bộ (xem phần 7). Với sự kiện thuần client, dùng event bus nhỏ có type rõ ràng. Cách này linh hoạt nhất nhưng khó lần theo nhất: đọc code không thấy ai nghe sự kiện, nên chỉ dùng khi hai cách trên không hợp.

Sơ đồ dưới đây mô tả cách 1 khi người dùng bấm "thêm vào giỏ": luồng điều khiển đi qua page, catalog không bao giờ gọi thẳng cart.
:::
:::en
## 6. When two features need to talk

Hard boundaries soon meet a real case: the product page (catalog) needs to know whether a product is already in the cart, and the "add to cart" button lives on the product card. There are three options, in order of preference:

1. **Compose in the upper layer.** The page imports both features through their public APIs, reads the cart state from cart's hook, and passes it down to catalog's component as props (`inCart`, `onAddToCart`). Catalog doesn't know cart exists; it just receives a callback. This is inversion of control at the component level.
2. **Push the shared part down a layer.** If five features need "what's in the cart", move the `CartItem` type and a read hook down to `entities/cart`. Logic that changes the cart (mutations, promotions) stays in the feature.
3. **Communicate through an intermediary with a contract.** For server state, both use the same query key so the cache keeps them in sync (see section 7). For purely client-side events, use a small, typed event bus. This is the most flexible but hardest to trace: reading the code, you can't see who listens to an event, so use it only when the first two don't fit.

The diagram below shows option 1 when the user clicks "add to cart": control flows through the page, and catalog never calls cart directly.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant P as ProductPage (pages)
    participant C as ProductCard (catalog)
    participant K as useCart (cart public API)
    participant Q as Query cache
    P->>K: read cart items
    K->>Q: subscribe to cart key
    P->>C: render with inCart and onAddToCart props
    U->>C: click Add to cart
    C->>P: call onAddToCart(productId)
    P->>K: addItem(productId)
    K->>Q: mutate, then invalidate cart key
    Q-->>K: refetched cart
    K-->>P: re-render with new items
    P->>C: inCart is now true
```

:::vi
## 7. Phân loại state: phần lớn "global state" thực ra là cache

Một trong những quyết định kiến trúc có ảnh hưởng lớn nhất là **phân loại state đúng**. Câu hỏi cho từng mẩu dữ liệu: *ai là nguồn sự thật của nó?* Nếu server là nguồn sự thật, thứ bạn giữ ở client chỉ là **bản sao có thể đã cũ**, tức là cache, và cần các cơ chế của cache: hết hạn, làm mới, loại bỏ. Nếu URL là nguồn sự thật, nó phải đọc từ URL. Chỉ khi chính client là nguồn sự thật thì mới là "client state" đúng nghĩa.
:::
:::en
## 7. Classify state: most "global state" is actually a cache

One of the most impactful architectural decisions is **classifying state correctly**. The question for each piece of data: *who is its source of truth?* If the server is, what you hold on the client is just a **possibly stale copy**, i.e. a cache, and it needs cache mechanics: expiry, refresh, eviction. If the URL is, read it from the URL. Only when the client itself is the source of truth is it "client state" in the true sense.
:::

| Loại / Kind | Nguồn sự thật / Source of truth | Ví dụ / Example | Công cụ / Tool |
|---|---|---|---|
| Server state | Server | Danh sách đơn hàng, profile / Orders, profile | TanStack Query, SWR, RTK Query, Apollo |
| URL state | URL | Bộ lọc, trang, tab / Filters, page, tab | Router search params |
| Form state | Form đang nhập / The draft | Input, lỗi validate / Inputs, validation errors | React Hook Form, Formik |
| Local UI state | Component | Modal mở/đóng / Modal open/closed | `useState` |
| Global client state | Client | Theme, phiên đăng nhập, giỏ offline / Theme, session, offline cart | Context, Zustand, Redux |

:::vi
**Cache server state hoạt động thế nào bên dưới?** Lấy TanStack Query làm ví dụ (các thư viện khác có cơ chế tương tự):

1. Có một **QueryCache** chung cho cả app, là một map từ query key (đã được hash ổn định) sang một object `Query` chứa data, lỗi, trạng thái và promise đang chạy.
2. Mỗi lần component gọi `useQuery`, thư viện tạo một **observer** và đăng ký nó vào `Query` tương ứng. Query biết có bao nhiêu observer đang nghe.
3. Khi observer mount: nếu chưa có data, hoặc data đã **stale** (quá `staleTime`, mặc định là 0), nó kích hoạt fetch. Nếu Query **đang có một fetch chạy dở**, observer mới dùng lại chính promise đó thay vì gửi request thứ hai. Đây là **dedup**.
4. Khi có data cũ nhưng đã stale, observer trả ngay data cũ để render, đồng thời fetch lại ở nền, có kết quả thì cập nhật: **stale-while-revalidate**.
5. Khi observer cuối cùng unmount, Query trở thành "inactive". Sau `gcTime` (mặc định 5 phút; ở v4 tên là `cacheTime`), nó bị xóa khỏi cache.
6. Mutation xong thì gọi `invalidateQueries(key)`: đánh dấu stale và refetch các query đang có observer, nên mọi màn hình dùng key đó cập nhật cùng lúc.

Theo dõi một kịch bản: header và trang đơn hàng cùng dùng key `['orders', 'list', 1]`, `staleTime` 30 giây.

| Thời điểm | Sự kiện | Trạng thái Query | Số request |
|---|---|---|---|
| t=0 | Header mount, cache trống | fetching, 1 observer | 1 |
| t=10ms | OrdersPage mount, cùng key | vẫn fetching, dùng chung promise, 2 observer | 1 (dedup) |
| t=200ms | Response về | success, fresh; cả hai component render | 1 |
| t=20s | Người dùng chuyển tab rồi quay lại | vẫn fresh (dưới 30s), không refetch | 1 |
| t=40s | Quay lại tab lần nữa | stale: trả data cũ ngay, refetch nền | 2 |
| t=41s | Rời trang, cả hai unmount | inactive, bắt đầu đếm gcTime | 2 |
| t=41s + gcTime | Không ai dùng lại | bị xóa khỏi cache | 2 |

So sánh với việc tự viết trong Redux: bạn phải tự làm từng dòng trong bảng trên (cờ loading, dedup, hết hạn, refetch khi focus, dọn rác), và thường làm thiếu, dẫn tới data cũ hoặc gọi API trùng. Khi tách server state ra, phần global state còn lại thường nhỏ đến bất ngờ. Chi tiết các thư viện xem [Quản lý state](#/frontend/middle/state-management).

Quy tắc Senior: **state sống ở chỗ thấp nhất có thể** và **mỗi dữ liệu chỉ có một nguồn sự thật**. Đưa filter vào URL giúp share link, back/forward chạy đúng mà không cần store. Sơ đồ dưới là quy trình quyết định nhanh.
:::
:::en
**How does a server-state cache work underneath?** Take TanStack Query as the example (other libraries work similarly):

1. There is one **QueryCache** for the whole app: a map from a (stably hashed) query key to a `Query` object holding data, error, status and the in-flight promise.
2. Each time a component calls `useQuery`, the library creates an **observer** and subscribes it to the matching `Query`. The query knows how many observers are listening.
3. When an observer mounts: if there's no data, or the data is **stale** (older than `staleTime`, which defaults to 0), it triggers a fetch. If the query **already has a fetch in flight**, the new observer reuses that very promise instead of sending a second request. That's **dedup**.
4. When there's old but stale data, the observer returns it immediately for rendering while refetching in the background, then updates: **stale-while-revalidate**.
5. When the last observer unmounts, the query becomes "inactive". After `gcTime` (5 minutes by default; called `cacheTime` in v4) it's removed from the cache.
6. After a mutation, `invalidateQueries(key)` marks matching queries stale and refetches the ones with observers, so every screen using that key updates at once.

Track a scenario: the header and the orders page both use the key `['orders', 'list', 1]` with a 30-second `staleTime`.

| Time | Event | Query state | Requests |
|---|---|---|---|
| t=0 | Header mounts, cache empty | fetching, 1 observer | 1 |
| t=10ms | OrdersPage mounts, same key | still fetching, shares the promise, 2 observers | 1 (dedup) |
| t=200ms | Response arrives | success, fresh; both components render | 1 |
| t=20s | User switches tabs and comes back | still fresh (under 30s), no refetch | 1 |
| t=40s | Returns to the tab again | stale: old data shown immediately, background refetch | 2 |
| t=41s | Leaves the page, both unmount | inactive, gcTime countdown starts | 2 |
| t=41s + gcTime | Nobody uses it again | removed from cache | 2 |

Compare with hand-rolling this in Redux: you'd have to implement every row of that table yourself (loading flags, dedup, expiry, refetch on focus, garbage collection), and you usually miss some, leading to stale data or duplicate API calls. Once server state moves out, the remaining global state is often surprisingly small. For the libraries themselves see [State management](#/frontend/middle/state-management).

Senior rule: **state lives as low as possible**, and **each piece of data has one source of truth**. Putting filters in the URL makes links shareable and back/forward work, with no store. The diagram below is a quick decision procedure.
:::

```mermaid
flowchart TD
    S["New piece of state"] --> Q1{"Does the server own it?"}
    Q1 -- "Yes" --> SQ["Server cache: TanStack Query, SWR"]
    Q1 -- "No" --> Q2{"Should it survive reload or be shareable by link?"}
    Q2 -- "Yes" --> URL["URL search params"]
    Q2 -- "No" --> Q3{"Is it a form draft?"}
    Q3 -- "Yes" --> F["Form library"]
    Q3 -- "No" --> Q4{"Used by distant components?"}
    Q4 -- "No" --> L["useState in the lowest common parent"]
    Q4 -- "Yes" --> G["Global client store with selectors"]
```

:::vi
## 8. Tầng dữ liệu và ranh giới với backend

Đừng để component gọi `fetch` trực tiếp rải rác khắp nơi. Một tầng dữ liệu tốt có:

- **API client dùng chung** (`shared/api`): base URL, auth header, refresh token, retry, và chuẩn hóa mọi lỗi về một kiểu duy nhất để UI xử lý thống nhất.
- **Type sinh từ hợp đồng**: OpenAPI, GraphQL schema hoặc tRPC để frontend và backend không lệch. Xem [Hợp đồng API](#/fullstack/junior/api-contract).
- **Mapping tại biên**: chuyển DTO của server sang model của UI ở đúng một chỗ, như bảng ở phần 2 đã cho thấy.
- **BFF** khi frontend phải gọi quá nhiều service hoặc cần dữ liệu đã tổng hợp sẵn. Xem [BFF](#/fullstack/senior/bff).

**Một ví dụ vì sao API client phải nằm ở một chỗ: refresh token khi nhiều request cùng hết hạn.** Giả sử access token hết hạn và trang dashboard đang gửi đồng thời 5 request. Nếu mỗi component tự xử lý 401, sẽ có 5 lần gọi `/auth/refresh`. Với hệ thống dùng **refresh token rotation** (mỗi refresh token chỉ dùng được một lần), lần gọi thứ hai trở đi dùng token đã bị thu hồi, server có thể coi đó là dấu hiệu token bị đánh cắp và đăng xuất người dùng. Cơ chế đúng là **single-flight**:

1. Request A nhận 401. Client thấy chưa có refresh nào đang chạy, nên tạo một promise refresh và lưu lại.
2. Request B, C, D, E lần lượt nhận 401. Client thấy đã có promise refresh, nên **chờ chính promise đó** thay vì tạo cái mới.
3. Refresh xong: token mới được lưu, promise được xóa.
4. Cả 5 request được gửi lại với token mới.
5. Nếu refresh thất bại, cả 5 cùng nhận lỗi, và client chuyển người dùng về trang đăng nhập đúng một lần.

Logic này chỉ đúng khi mọi request đi qua cùng một client. Sơ đồ và code dưới đây minh họa.
:::
:::en
## 8. The data layer and the backend boundary

Don't let components call `fetch` directly all over the place. A good data layer has:

- **A shared API client** (`shared/api`): base URL, auth header, token refresh, retries, and every error normalized into one type so the UI handles errors uniformly.
- **Types generated from the contract**: OpenAPI, a GraphQL schema or tRPC, so frontend and backend don't drift. See [API contracts](#/fullstack/junior/api-contract).
- **Mapping at the boundary**: convert server DTOs to UI models in exactly one place, as the table in section 2 showed.
- **A BFF** when the frontend must call too many services or needs pre-aggregated data. See [BFF](#/fullstack/senior/bff).

**An example of why the API client must live in one place: refreshing the token when many requests expire together.** Suppose the access token expires while the dashboard fires 5 requests at once. If each component handles 401 on its own, `/auth/refresh` is called 5 times. With **refresh token rotation** (each refresh token is single-use), the second and later calls present a revoked token, and the server may treat that as evidence of theft and log the user out. The correct mechanism is **single-flight**:

1. Request A gets a 401. The client sees no refresh in progress, so it creates a refresh promise and stores it.
2. Requests B, C, D, E get 401s. The client sees a refresh promise already exists, so they **await that same promise** instead of creating new ones.
3. The refresh completes: the new token is stored and the promise cleared.
4. All 5 requests are retried with the new token.
5. If the refresh fails, all 5 fail together, and the client redirects to login exactly once.

This logic is only correct if every request goes through the same client. The diagram and code below illustrate it.
:::

```mermaid
sequenceDiagram
    participant A as Request A
    participant B as Request B
    participant H as Shared http client
    participant S as Auth server
    A->>H: GET /orders returns 401
    H->>S: POST /auth/refresh (single flight starts)
    B->>H: GET /profile returns 401
    Note over H: refresh already in flight, B awaits the same promise
    S-->>H: new access token
    H->>H: store token, clear promise
    H-->>A: retry GET /orders with new token
    H-->>B: retry GET /profile with new token
```

```ts
// shared/api/http.ts
let refreshing: Promise<string> | null = null

async function refreshToken(): Promise<string> {
  // Single-flight: concurrent 401s share one refresh call
  refreshing ??= fetch('/auth/refresh', { method: 'POST', credentials: 'include' })
    .then(async (res) => {
      if (!res.ok) throw new AuthError('refresh failed')
      const { accessToken } = await res.json()
      tokenStore.set(accessToken)
      return accessToken as string
    })
    .finally(() => { refreshing = null })
  return refreshing
}

export async function request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${tokenStore.get()}` },
  })
  if (res.status === 401 && !retried) {
    await refreshToken()
    return request<T>(path, init, true) // retry once with the new token
  }
  if (!res.ok) throw await toApiError(res) // one normalized error type for the whole app
  return res.json() as Promise<T>
}
```

```ts
// features/orders/api/orders.ts
import { useQuery } from '@tanstack/react-query'
import { request } from '@/shared/api'
import type { OrderDto } from '@/shared/api/generated' // generated from OpenAPI

export interface Order { id: string; total: number; placedAt: Date; status: 'paid' | 'shipped' | 'cancelled' }

// The only place that knows the server's shape
const toOrder = (dto: OrderDto): Order => ({
  id: dto.id,
  total: dto.total_amount,
  placedAt: new Date(dto.created_at),
  status: dto.status,
})

export const orderKeys = {
  all: ['orders'] as const,
  list: (page: number) => [...orderKeys.all, 'list', page] as const,
}

export function useOrders(page: number) {
  return useQuery({
    queryKey: orderKeys.list(page),
    queryFn: async () => (await request<OrderDto[]>(`/orders?page=${page}`)).map(toOrder),
    staleTime: 30_000,
  })
}

// features/orders/index.ts: public API
export { OrderList } from './ui/OrderList'
export { useOrders, orderKeys } from './api/orders'
export type { Order } from './api/orders'
```

:::vi
## 9. Các quyết định cấp hệ thống khác

**Chiến lược render theo route.** CSR, SSR, SSG, streaming hay React Server Components không phải chọn một cho cả app. Trang marketing có thể SSG, trang sản phẩm SSR để SEO, dashboard sau đăng nhập thì CSR. Kiến trúc tốt cho phép mỗi route chọn riêng. Xem [SSR, SSG và CSR](#/frontend/middle/ssr-ssg-csr).

**Code splitting và ngân sách hiệu năng.** Tách theo route là mặc định; tách thêm cho tính năng nặng (editor, chart). Vì sao ranh giới feature giúp ích ở đây: nếu feature A không import feature B, bundler có thể đặt chúng ở hai chunk độc lập; còn khi mọi thứ import lẫn nhau, một route kéo theo gần như cả app. Đặt **performance budget** cho kích thước bundle mỗi route và kiểm tra trong CI để kiến trúc không âm thầm phình to. Xem [Bundler và build tooling](#/frontend/senior/build-tooling).

**Xử lý lỗi theo tầng.** Error boundary của React bắt lỗi xảy ra **trong lúc render, trong lifecycle và constructor** của cây con, rồi render UI dự phòng. Nó **không** bắt lỗi trong event handler, trong code bất đồng bộ (`setTimeout`, promise), lỗi khi SSR, hay lỗi của chính boundary. Vì vậy cần ba tầng: boundary cấp app (trang lỗi chung), cấp route (một trang lỗi không làm sập cả app), cấp widget (một widget lỗi chỉ ẩn widget đó). Lỗi từ event handler và promise thì do tầng dữ liệu (kiểu lỗi chuẩn hóa) và [giám sát lỗi thực tế](#/frontend/senior/frontend-observability) xử lý.

**Cấu hình build-time và runtime.** Biến như `import.meta.env.VITE_API_URL` được bundler **thay chuỗi trực tiếp vào code** lúc build. Hệ quả: muốn đổi URL cho staging phải build lại, và bản build test xong ở staging không phải bản chạy ở production. Cách tốt hơn cho giá trị khác nhau theo môi trường: app tải một file `config.json` (hoặc server chèn vào HTML) lúc khởi động, để **một artifact build deploy được nhiều môi trường**. Feature flag cho phép merge code chưa xong vào main mà không bật cho người dùng. Xem [Feature flag](#/fullstack/senior/feature-flags).

**Kiểm thử theo kiến trúc.** Logic nghiệp vụ tách khỏi component (trong `model/`) thì test bằng unit test thuần, nhanh. Component test cho UI, ít E2E cho luồng chính. Ranh giới rõ còn cho phép CI chỉ chạy test của phần bị ảnh hưởng. Xem [Kiểm thử frontend](#/frontend/middle/frontend-testing).
:::
:::en
## 9. Other system-level decisions

**Rendering strategy per route.** CSR, SSR, SSG, streaming or React Server Components isn't one choice for the whole app. Marketing pages can be SSG, product pages SSR for SEO, the logged-in dashboard CSR. A good architecture lets each route choose. See [SSR, SSG and CSR](#/frontend/middle/ssr-ssg-csr).

**Code splitting and performance budgets.** Route-based splitting is the default; split further for heavy features (editors, charts). Why feature boundaries help here: if feature A doesn't import feature B, the bundler can put them in independent chunks; when everything imports everything, one route drags in almost the whole app. Set a **performance budget** for each route's bundle size and check it in CI so the architecture doesn't silently bloat. See [Bundlers and build tooling](#/frontend/senior/build-tooling).

**Layered error handling.** A React error boundary catches errors thrown **during rendering, in lifecycle methods and constructors** of its subtree, and renders a fallback. It does **not** catch errors in event handlers, asynchronous code (`setTimeout`, promises), server-side rendering, or the boundary itself. So you need three tiers: an app-level boundary (generic error page), route-level (one broken page doesn't crash the app), and widget-level (a broken widget only hides itself). Errors from event handlers and promises are handled by the data layer (the normalized error type) and by [real-user error monitoring](#/frontend/senior/frontend-observability).

**Build-time vs runtime config.** Variables like `import.meta.env.VITE_API_URL` are **substituted into the code as literal strings** by the bundler at build time. Consequence: changing the URL for staging means rebuilding, and the build you tested on staging isn't the one running in production. A better approach for per-environment values: the app loads a `config.json` (or the server injects it into the HTML) at startup, so **one build artifact deploys to many environments**. Feature flags let you merge unfinished code into main without exposing it. See [Feature flags](#/fullstack/senior/feature-flags).

**Testing aligned with the architecture.** Business logic separated from components (in `model/`) is tested with fast, plain unit tests. Component tests for UI, a few E2E tests for critical flows. Clear boundaries also let CI run only the tests of affected parts. See [Frontend testing](#/frontend/middle/frontend-testing).
:::

:::vi
## 10. Lộ trình chuyển đổi một codebase đã rối

Hiếm khi được làm lại từ đầu. Lộ trình thực tế dựa trên cơ chế **ratchet (bánh cóc)**: số vi phạm chỉ được giảm, không bao giờ tăng.

1. **Đo hiện trạng**: vẽ đồ thị phụ thuộc (dependency-cruiser, Madge), đếm vòng phụ thuộc, tìm **hotspot** là file vừa bị import nhiều vừa thay đổi nhiều (lấy tần suất thay đổi từ lịch sử git). Hotspot là nơi coupling gây đau nhất.
2. **Thống nhất cấu trúc đích** và ghi lại bằng ADR, kèm lý do. Xem [ADR](#/cs-foundations/lead/adr).
3. **Bật lint rule kèm baseline**: chạy rule một lần, lưu danh sách vi phạm hiện có vào file. CI so sánh: vi phạm mới (không có trong baseline) thì fail; vi phạm cũ được sửa thì cập nhật baseline nhỏ lại. Code mới phải tuân thủ ngay, nợ cũ không tăng thêm.
4. **Di chuyển dần theo tính năng**, ưu tiên hotspot và tính năng sắp có thay đổi lớn (đằng nào cũng phải sửa). Dùng codemod (jscodeshift, ts-morph) để đổi đường import hàng loạt; mỗi PR nhỏ, có thể revert.
5. **Chuyển rule sang error, xóa baseline** khi số vi phạm về 0.

Ví dụ diễn biến số liệu một codebase thật có thể trông như sau: tuần 0 có 40 vòng và 600 import xuyên feature; vì baseline chặn vi phạm mới, con số chỉ đi xuống khi các team chạm vào code. Báo tiến độ bằng biểu đồ số vi phạm còn lại giúp ban quản lý thấy giá trị mà không cần "dừng làm tính năng". Liên quan: [Chuyển đổi hệ thống legacy](#/frontend/lead/legacy-migration).
:::
:::en
## 10. Migration path for a tangled codebase

You rarely get to start over. A realistic path relies on a **ratchet**: the violation count may only go down, never up.

1. **Measure the current state**: graph dependencies (dependency-cruiser, Madge), count cycles, find **hotspots**, files that are both heavily imported and frequently changed (change frequency comes from git history). Hotspots are where coupling hurts most.
2. **Agree on the target structure** and record it, with reasons, in an ADR. See [ADRs](#/cs-foundations/lead/adr).
3. **Enable lint rules with a baseline**: run the rules once and save the existing violations to a file. CI compares: a new violation (not in the baseline) fails; a fixed old one shrinks the baseline. New code must comply immediately; old debt can't grow.
4. **Migrate feature by feature**, prioritizing hotspots and features about to change heavily (you have to touch them anyway). Use codemods (jscodeshift, ts-morph) for bulk import-path changes; keep each PR small and revertible.
5. **Flip rules to errors and delete the baseline** once violations reach zero.

The numbers in a real codebase might look like this: week 0 has 40 cycles and 600 cross-feature imports; because the baseline blocks new violations, the counts only go down as teams touch the code. Reporting progress as a chart of remaining violations shows management the value without "stopping feature work". Related: [Migrating legacy systems](#/frontend/lead/legacy-migration).
:::

:::vi
## 11. Lỗi hay gặp

- **Abstraction quá sớm**: tạo "framework nội bộ" khi mới có hai use case. Lặp lại hai lần còn rẻ hơn một abstraction sai, vì abstraction sai buộc mọi use case sau phải uốn theo nó.
- **Thư mục `shared` phình to** vì ai cũng ngại quyết định code thuộc về đâu. `shared` chỉ chứa thứ thực sự không có domain; nếu một hàm nhắc tới "order", nó không thuộc `shared`.
- **Copy server state vào Redux** rồi tự viết loading/error/cache, dẫn tới data cũ và bug đồng bộ (xem bảng ở phần 7).
- **Kiến trúc chỉ trên giấy**: không lint, không CODEOWNERS, nên sau vài tháng lại rối.
- **Dùng micro-frontends để giải quyết vấn đề tổ chức code**: micro-frontends giải quyết vấn đề *deploy độc lập giữa các team*, và đi kèm chi phí runtime lớn. Nếu vấn đề chỉ là code rối, module boundary tốt trong một repo là đủ.
- **Barrel file export mọi thứ ở `shared`**: làm tree-shaking kém, dev server chậm và sinh vòng phụ thuộc ngầm (phần 4).
- **Xử lý 401 ở từng component**: gây refresh token trùng lặp, có thể đăng xuất người dùng khi dùng token rotation (phần 8).
:::
:::en
## 11. Common mistakes

- **Premature abstraction**: building an "internal framework" with only two use cases. Duplicating twice is cheaper than a wrong abstraction, because a wrong abstraction forces every later use case to bend around it.
- **A bloated `shared` folder** because nobody wants to decide where code belongs. `shared` should only hold things with genuinely no domain; if a function mentions "order", it doesn't belong in `shared`.
- **Copying server state into Redux** and hand-writing loading/error/caching, leading to stale data and sync bugs (see the table in section 7).
- **Architecture only on paper**: no lint, no CODEOWNERS, so it's tangled again within months.
- **Reaching for micro-frontends to fix code organization**: micro-frontends solve *independent deployment between teams*, at a large runtime cost. If the problem is just tangled code, good module boundaries in one repo are enough.
- **Barrel files re-exporting everything in `shared`**: worse tree-shaking, a slower dev server and hidden cycles (section 4).
- **Handling 401 in each component**: duplicate token refreshes, which can log users out under token rotation (section 8).
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Bạn sẽ tổ chức thư mục cho một app frontend lớn nhiều team như thế nào? / How would you structure a large multi-team frontend codebase?</summary>

:::vi
Tôi tổ chức theo tính năng, không theo loại file, để những thứ thay đổi cùng nhau nằm cùng nhau. Có các tầng app, pages, features, entities, shared với quy tắc phụ thuộc một chiều: tầng trên import tầng dưới, module cùng tầng không import nhau. Nhờ vậy đồ thị phụ thuộc là một DAG, không có vòng, và code hay thay đổi luôn phụ thuộc vào code ổn định hơn. Mỗi feature có `index.ts` làm public API. Quy tắc được ép bằng ESLint boundary rule, kiểm tra vòng phụ thuộc trong CI, kèm CODEOWNERS theo thư mục. Khi hai feature cần nói chuyện, tôi ghép chúng ở tầng page hoặc đẩy phần chung xuống entities.
:::
:::en
I organize by feature, not by file type, so things that change together live together. There are app, pages, features, entities and shared layers with a one-way rule: upper layers import lower ones, and modules on the same layer don't import each other. That makes the dependency graph a DAG with no cycles, and frequently changing code always depends on more stable code. Each feature has an `index.ts` as its public API. The rules are enforced with ESLint boundary rules and cycle checks in CI, plus CODEOWNERS per folder. When two features need to talk, I compose them in the page layer or push the shared part down to entities.
:::

</details>

<details>
<summary>Q2. Khi nào dùng global store, khi nào không? / When do you use a global store and when not?</summary>

:::vi
Tôi hỏi nguồn sự thật của dữ liệu là ai. Server sở hữu thì đó là cache, dùng TanStack Query hoặc SWR để có sẵn dedup, stale-while-revalidate, invalidation và dọn rác, không copy vào store. Cần share link hoặc giữ khi reload thì để trên URL. Form draft dùng thư viện form. State chỉ một nhánh cây dùng thì `useState` ở cha chung thấp nhất. Chỉ phần còn lại, state client thật sự dùng chung ở các chỗ xa nhau như session, theme, giỏ offline, mới vào store, và tôi chọn store có subscribe theo selector để component chỉ re-render khi phần nó đọc thay đổi.
:::
:::en
I ask who the data's source of truth is. If the server owns it, it's a cache, so TanStack Query or SWR, which give dedup, stale-while-revalidate, invalidation and garbage collection for free; I don't copy it into a store. If it must be shareable by link or survive reload, it goes in the URL. Form drafts use a form library. State used by one branch of the tree is `useState` in the lowest common parent. Only what's left, genuinely shared client state used in distant places like the session, theme or an offline cart, goes in a store, and I pick one with selector subscriptions so components only re-render when the slice they read changes.
:::

</details>

<details>
<summary>Q3. Một biến import từ module khác lúc thì có giá trị, lúc thì undefined hoặc ném ReferenceError. Bạn nghi gì và xử lý ra sao? / An imported variable is sometimes defined and sometimes undefined or throws a ReferenceError. What do you suspect and how do you fix it?</summary>

:::vi
Tôi nghi vòng phụ thuộc. Khi đánh giá ES module, engine chạy theo thứ tự duyệt sâu hậu thứ tự; trong vòng A → B → A, B chạy trước khi A chạy dòng nào. Nếu top-level của B đọc một `const` của A, với ESM là ReferenceError do TDZ, với output CommonJS là `undefined` vì object exports còn trống. Nó "lúc có lúc không" vì thứ tự phụ thuộc vào module nào được nạp trước, ví dụ entry khác nhau giữa các route. Tôi xác nhận bằng `import/no-cycle` hoặc dependency-cruiser, rồi phá vòng: tách phần dùng chung xuống module thấp hơn, hoặc đảo hướng phụ thuộc bằng cách truyền callback. Cách vá tạm là đọc giá trị lười trong hàm, nhưng gốc rễ là quy tắc tầng.
:::
:::en
I suspect a circular dependency. During ES module evaluation the engine runs modules in depth-first post-order; in a cycle A → B → A, B runs before A has executed a line. If B's top level reads a `const` from A, real ESM throws a TDZ ReferenceError and CommonJS output gives `undefined` because the exports object is still empty. It's "sometimes" because the order depends on which module loads first, e.g. a different entry per route. I confirm with `import/no-cycle` or dependency-cruiser, then break the cycle: move the shared part down to a lower module, or invert the dependency by passing a callback. A stopgap is reading the value lazily inside a function, but the real fix is the layer rule.
:::

</details>

<details>
<summary>Q4. Codebase có rất nhiều vòng phụ thuộc và thư mục utils khổng lồ. Bạn cải thiện thế nào mà không dừng phát triển tính năng? / The codebase has many cycles and a huge utils folder. How do you improve it without stopping feature work?</summary>

:::vi
Tôi bắt đầu bằng đo đạc: vẽ đồ thị phụ thuộc, liệt kê vòng, và kết hợp với lịch sử git để tìm hotspot, nơi vừa bị import nhiều vừa hay thay đổi. Sau đó thống nhất cấu trúc đích với các team bằng một ADR. Tôi bật lint rule kèm baseline: vi phạm cũ được ghi lại, vi phạm mới làm CI fail, nên nợ chỉ giảm chứ không tăng. Rồi di chuyển dần theo tính năng, ưu tiên hotspot và chỗ sắp phải sửa, dùng codemod cho việc đổi import hàng loạt, mỗi PR nhỏ và revert được. Vi phạm về 0 thì chuyển rule sang error. Tiến độ báo bằng số vòng và số import vi phạm còn lại.
:::
:::en
I start by measuring: graph the dependencies, list the cycles, and combine with git history to find hotspots, files both heavily imported and frequently changed. Then I agree on the target structure with the teams in an ADR. I enable lint rules with a baseline: old violations are recorded, new ones fail CI, so the debt can only shrink. Then I migrate feature by feature, prioritizing hotspots and areas about to change, using codemods for bulk import changes, each PR small and revertible. When violations hit zero, the rules become errors. Progress is reported as the remaining cycle and violation counts.
:::

</details>

<details>
<summary>Q5. Trang sản phẩm cần biết sản phẩm đã có trong giỏ chưa. Làm sao không vi phạm ranh giới feature? / The product page must know whether an item is in the cart. How do you do it without breaking feature boundaries?</summary>

:::vi
Cách đơn giản nhất: page import cả catalog và cart qua public API, đọc trạng thái giỏ từ hook của cart, truyền xuống thẻ sản phẩm qua prop `inCart` và callback `onAddToCart`. Catalog không biết cart tồn tại. Nếu nhiều feature cùng cần đọc giỏ, tôi đưa type và hook đọc xuống entities, còn mutation vẫn ở feature cart. Nếu giỏ là server state, mọi nơi dùng chung một query key, sau mutation thì invalidate key đó và cache tự cập nhật mọi màn hình. Tôi tránh để catalog import vào bên trong cart, vì như thế cart không refactor được nữa.
:::
:::en
The simplest way: the page imports both catalog and cart through their public APIs, reads the cart state from cart's hook, and passes an `inCart` prop and an `onAddToCart` callback down to the product card. Catalog doesn't know cart exists. If many features need to read the cart, I move the types and a read hook down to entities, while mutations stay in the cart feature. If the cart is server state, everyone uses the same query key; after a mutation I invalidate it and the cache updates every screen. I avoid catalog reaching into cart's internals, because then cart could never be refactored.
:::

</details>

<details>
<summary>Q6. Làm sao biết kiến trúc frontend đang tốt hay xấu? / How do you tell whether a frontend architecture is healthy?</summary>

:::vi
Tôi nhìn tín hiệu thực tế: số file phải sửa cho một thay đổi điển hình (đo blast radius), tần suất PR của team này làm vỡ code team khác, số vòng phụ thuộc và import vi phạm ranh giới, thời gian build và test trong CI, kích thước bundle theo route, và thời gian để dev mới có PR đầu tiên. Kiến trúc tốt là khi thay đổi ở một tính năng nằm gọn trong thư mục của nó và các team ít phải chờ nhau.
:::
:::en
I look at real signals: the number of files touched by a typical change (a proxy for blast radius), how often one team's PR breaks another team's code, the count of cycles and boundary-violating imports, CI build and test time, bundle size per route, and time for a new developer to land a first PR. A healthy architecture is one where a change to a feature stays inside its folder and teams rarely wait on each other.
:::

</details>

:::vi
## 13. Tóm tắt

- Kiến trúc frontend lớn là giữ blast radius của mỗi thay đổi nhỏ khi nhiều team cùng làm: cohesion cao trong module, coupling thấp giữa module, phụ thuộc về phía thứ ổn định hơn.
- Tổ chức theo tính năng với tầng và quy tắc một chiều; đồ thị thành DAG nên không có vòng. Mỗi module có public API.
- Vòng phụ thuộc nổ khi top-level code đọc binding của module chưa được đánh giá: ReferenceError với ESM, `undefined` với CommonJS.
- Ép quy tắc bằng ESLint, dependency-cruiser, `exports`, ranh giới package và CODEOWNERS; chuyển đổi bằng baseline kiểu bánh cóc.
- Phân loại state theo nguồn sự thật: server state là cache (dedup, stale-while-revalidate, gcTime), rồi URL, form, local; chỉ phần nhỏ là global.
- Tầng dữ liệu tập trung: API client chung (refresh token single-flight), type sinh từ hợp đồng, mapping tại biên.
- Chọn chiến lược render, error boundary và cấu hình runtime theo route và môi trường.
:::
:::en
## 13. Summary

- Large-scale frontend architecture keeps each change's blast radius small with many teams: high cohesion inside modules, low coupling between them, dependencies pointing toward more stable code.
- Organize by feature with layers and a one-way rule; the graph becomes a DAG, so no cycles. Each module has a public API.
- Cycles blow up when top-level code reads a binding of a module not yet evaluated: a ReferenceError under ESM, `undefined` under CommonJS.
- Enforce rules with ESLint, dependency-cruiser, `exports`, package boundaries and CODEOWNERS; migrate with a ratcheting baseline.
- Classify state by source of truth: server state is a cache (dedup, stale-while-revalidate, gcTime), then URL, form, local; only a small part is global.
- Centralize the data layer: a shared API client (single-flight token refresh), contract-generated types, mapping at the boundary.
- Choose rendering strategy, error boundaries and runtime config per route and environment.
:::
