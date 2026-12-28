---
title_vi: "Chuyển đổi hệ thống legacy: rewrite hay refactor"
title_en: "Migrating legacy systems: rewrite or refactor"
summary_vi: "\"Viết lại từ đầu\" là một trong những quyết định rủi ro nhất trong phần mềm. Bài này đưa ra khung quyết định giữa rewrite, refactor và chuyển đổi dần (strangler fig), cơ chế chạy song song cũ và mới ở frontend (một request đi qua proxy thế nào, cầu nối giữa hai app, ai sở hữu state), vòng đời chuyển một lát cắt với cổng kiểm soát ở từng bước, cách chọn thứ tự, đo tiến độ, quản lý rủi ro và giữ niềm tin của lãnh đạo suốt một dự án kéo dài nhiều quý."
summary_en: "\"Rewrite it from scratch\" is one of the riskiest decisions in software. This gives a decision framework for rewrite versus refactor versus incremental migration (strangler fig), the mechanics of running old and new side by side on the frontend (how a request flows through the proxy, the bridge between two apps, who owns state), the lifecycle of migrating one slice with gates at each stage, choosing the order, measuring progress, managing risk and keeping leadership's trust through a multi-quarter project."
tags: leadership, legacy, migration, refactoring, architecture, lead, interview
---

:::vi
## 1. Vấn đề: vì sao "viết lại" hấp dẫn và nguy hiểm

Mọi đội kỹ thuật đều từng nhìn vào một codebase cũ (jQuery trộn với Backbone, AngularJS, một app React class component không có test, một app server-render bằng template cũ) và nghĩ: "viết lại từ đầu sẽ nhanh hơn sửa".

Sức hấp dẫn là có thật: code cũ khó đọc, tính năng mới tốn gấp mấy lần, tuyển người biết công nghệ cũ khó, dev chán nản. Nhưng các dự án rewrite toàn bộ thường thất bại hoặc trễ rất xa vì:

- **Code cũ chứa kiến thức ẩn.** Hàng trăm "if kỳ lạ" là bản sửa cho các trường hợp biên mà không ai ghi lại. Viết lại sẽ đánh mất chúng và tái tạo lại các bug đã sửa từ lâu.
- **Mục tiêu di động.** Trong lúc viết lại, sản phẩm cũ vẫn phải nhận tính năng mới. Hệ thống mới phải đuổi theo một mục tiêu không đứng yên.
- **Không giao được giá trị trong thời gian dài.** Nhiều tháng không có gì cho người dùng, lãnh đạo mất kiên nhẫn, dự án bị cắt giữa chừng và để lại hai hệ thống.
- **Ước lượng sai** vì không ai thực sự biết hệ thống cũ làm những gì.
- **Hiệu ứng "phiên bản thứ hai"**: đội muốn sửa mọi điều chưa hài lòng cùng lúc, phạm vi phình to.

Ngược lại, "cứ sửa từ từ" mà không có hướng đi thì cũng thất bại: code mới viết theo cách cũ, nợ kỹ thuật tiếp tục tích lũy. Vai trò của Lead là chọn **chiến lược phù hợp**, chia nó thành các bước **mỗi bước đều giao giá trị**, thiết kế **cơ chế kỹ thuật** để cũ và mới sống chung an toàn, và quản lý rủi ro cùng kỳ vọng. Góc nhìn backend của bài toán tương tự xem [Từ monolith sang microservices](#/backend/lead/monolith-to-microservices).
:::
:::en
## 1. The problem: why "rewrite" is tempting and dangerous

Every engineering team has looked at an old codebase (jQuery mixed with Backbone, AngularJS, an untested React class-component app, a server-rendered app on an old template engine) and thought: "rewriting from scratch would be faster than fixing this".

The temptation is real: old code is hard to read, new features cost several times more, hiring for the old stack is hard, developers are demoralized. But full rewrites often fail or run very late because:

- **Old code holds hidden knowledge.** Hundreds of "weird ifs" are fixes for edge cases nobody documented. A rewrite loses them and reintroduces long-fixed bugs.
- **A moving target.** During the rewrite, the old product still needs new features. The new system chases a target that won't stand still.
- **No value delivered for a long time.** Months with nothing for users, leadership loses patience, the project is cut midway and leaves two systems.
- **Bad estimates**, because nobody truly knows everything the old system does.
- **The "second-system effect"**: the team wants to fix every grievance at once, and scope balloons.

Conversely, "just fix it gradually" with no direction also fails: new code gets written the old way and debt keeps piling up. The lead's job is choosing the **right strategy**, breaking it into steps that **each deliver value**, designing the **technical mechanisms** that let old and new coexist safely, and managing risk and expectations. For the backend version of this problem see [From monolith to microservices](#/backend/lead/monolith-to-microservices).
:::

:::vi
## 2. Ba chiến lược và khung quyết định

**Refactor tại chỗ (in-place refactoring).** Giữ nguyên nền tảng, cải thiện cấu trúc dần dần: thêm test, tách module, thêm TypeScript từng file, thay thư viện từng phần. Phù hợp khi nền tảng (framework, ngôn ngữ) vẫn còn được hỗ trợ và vấn đề nằm ở cấu trúc code. Rủi ro thấp nhất, nhưng không giải quyết được nếu chính framework đã chết.

**Chuyển đổi dần (strangler fig pattern).** Tên gọi do Martin Fowler đặt, lấy hình ảnh cây đa bóp nghẹt cây chủ: hệ thống mới mọc lên **xung quanh** hệ thống cũ, thay thế từng phần, cho đến khi phần cũ có thể gỡ bỏ. Cũ và mới chạy song song trong production suốt quá trình. Phù hợp khi cần đổi nền tảng nhưng không thể dừng sản phẩm. Đây là lựa chọn mặc định hợp lý cho hầu hết hệ thống lớn.

**Viết lại toàn bộ (big-bang rewrite).** Xây hệ thống mới song song rồi chuyển một lần. Chỉ hợp lý khi: hệ thống **nhỏ** (vài tuần đến một hai tháng công), phạm vi đã rõ và ổn định, hoặc nền tảng cũ thật sự không thể chạy song song với cái mới, hoặc sản phẩm đang được định nghĩa lại hoàn toàn (khi đó thực chất là sản phẩm mới).

**Đi qua quyết định theo thứ tự** (sơ đồ và bảng ngay sau):
1. **Vấn đề thật là gì?** Viết ra bằng số: tính năng chậm bao nhiêu, bao nhiêu sự cố, lỗ hổng nào không được vá. Nếu không nêu được, có thể vấn đề là sở thích, và câu trả lời là chưa cần chuyển đổi.
2. **Nền tảng cũ còn sống không?** Framework còn được hỗ trợ và vá bảo mật thì refactor tại chỗ thường đủ, rẻ và an toàn nhất.
3. **Có tách được thành lát cắt chạy song song không?** (theo route, theo widget). Có thì strangler fig.
4. **Nếu không tách được**, hệ thống có đủ nhỏ và có thể đóng băng tính năng trong thời gian viết lại không? Có thì rewrite chấp nhận được, với một ngày chuyển đổi được tập dượt kỹ.
5. **Nếu không thỏa điều nào**, đừng bắt đầu bằng chuyển đổi: đầu tư trước vào việc **làm cho tách được** (thêm test đặc tả, tách module, đưa ra lớp API rõ ràng), rồi quay lại bước 3.
:::
:::en
## 2. Three strategies and a decision framework

**In-place refactoring.** Keep the platform and improve the structure gradually: add tests, extract modules, add TypeScript file by file, replace libraries piece by piece. Fits when the platform (framework, language) is still supported and the problem is code structure. Lowest risk, but no help if the framework itself is dead.

**Incremental migration (the strangler fig pattern).** Named by Martin Fowler after the fig that grows around its host tree: the new system grows **around** the old one, replacing it piece by piece until the old part can be removed. Old and new run side by side in production throughout. Fits when you must change platform but can't stop the product. It's the sensible default for most large systems.

**Full rewrite (big bang).** Build a new system in parallel and switch over once. Only reasonable when the system is **small** (weeks to a month or two of effort), the scope is clear and stable, the old platform genuinely can't coexist with the new one, or the product is being completely redefined (in which case it's really a new product).

**Walk through the decision in order** (diagram and table right after):
1. **What's the real problem?** Write it down in numbers: how much slower features are, how many incidents, which vulnerabilities go unpatched. If you can't, the problem may be taste, and the answer is no migration yet.
2. **Is the old platform alive?** If the framework is still supported and patched, in-place refactoring is usually enough, and cheapest and safest.
3. **Can it be cut into slices that run side by side?** (by route, by widget). If so, strangler fig.
4. **If it can't be sliced**, is the system small enough, and can features be frozen during the rewrite? If so, a rewrite is acceptable, with a well-rehearsed cutover day.
5. **If none of these hold**, don't start with migration: first invest in **making it sliceable** (characterization tests, module extraction, a clear API layer), then return to step 3.
:::

```mermaid
flowchart TD
    A["Quantify the problem"] --> B{"Real cost in numbers?"}
    B -- "No" --> Z["Do not migrate yet"]
    B -- "Yes" --> C{"Old platform supported?"}
    C -- "Yes" --> R["In-place refactor"]
    C -- "No" --> D{"Can slice by route or widget?"}
    D -- "Yes" --> S["Strangler fig"]
    D -- "No" --> E{"Small and can freeze features?"}
    E -- "Yes" --> W["Rewrite with rehearsed cutover"]
    E -- "No" --> P["Make it sliceable first"]
    P --> D
```

| Câu hỏi / Question | Nghiêng về / Points toward |
|---|---|
| Framework cũ còn được hỗ trợ, bảo mật được vá? / Is the old framework still supported and patched? | Có → refactor tại chỗ / Yes → in-place refactor |
| Có thể chạy cũ và mới song song (theo route, theo widget)? / Can old and new run side by side (by route, by widget)? | Có → strangler fig / Yes → strangler fig |
| Hệ thống nhỏ, phạm vi rõ, có thể đóng băng tính năng vài tuần? / Small system, clear scope, can freeze features for weeks? | Có → rewrite có thể chấp nhận / Yes → a rewrite may be acceptable |
| Sản phẩm phải tiếp tục nhận tính năng mới trong suốt quá trình? / Must the product keep shipping features throughout? | Có → tránh big bang / Yes → avoid big bang |
| Có test hoặc cách kiểm chứng hành vi cũ? / Are there tests or ways to verify old behavior? | Không → viết test đặc tả trước / No → write characterization tests first |

:::vi
## 3. Strangler fig cho frontend: các kỹ thuật cụ thể

**Chia theo route (dễ và an toàn nhất).** Reverse proxy hoặc CDN định tuyến `/account/*` sang app mới, phần còn lại vẫn vào app cũ. Chuyển từng nhóm route. Giữa các vùng là điều hướng tải lại trang, chấp nhận được trong giai đoạn chuyển tiếp. Cần chia sẻ: session (cookie cùng domain), header/footer (tạm thời làm hai bản giống nhau hoặc dùng chung qua Web Component), design token để giao diện không lệch.

**Nhúng component mới vào trang cũ.** Mount một "đảo" React vào một phần tử DOM của trang jQuery hoặc AngularJS. Chuyển dần từ lá (widget nhỏ) lên gốc. Cần một cầu nối (bridge) để trao đổi dữ liệu và sự kiện giữa hai thế giới.

**Bọc phần cũ trong phần mới (ngược lại).** App mới làm shell và routing, các màn hình cũ được nhúng vào (qua iframe hoặc mount trực tiếp nếu được). Hữu ích khi muốn có trải nghiệm điều hướng mới ngay.

**Micro-frontends** là phiên bản có cấu trúc hơn của các kỹ thuật trên, thường dùng tạm trong quá trình chuyển đổi rồi gỡ đi khi xong. Xem [Micro-frontends và monorepo](#/frontend/senior/micro-frontends).

**Với nâng cấp trong cùng framework** (ví dụ class component → hooks, hoặc lên major mới), nhiều framework hỗ trợ chạy song song API cũ và mới, nên chiến lược là refactor dần theo file kèm codemod.

**Nguyên tắc quan trọng:**
- **Đóng băng phần cũ**: từ một ngày nhất định, tính năng mới chỉ viết ở hệ thống mới. Nếu không, phần cũ không bao giờ ngừng lớn lên.
- **Xác định rõ điểm kết thúc**: phần cũ được gỡ bỏ thật sự. Một chuyển đổi bỏ dở ở mức 70% để lại **hai** hệ thống phải bảo trì, tệ hơn lúc đầu.
- **Lớp chống hỏng (anti-corruption layer)**: phần mới không phụ thuộc trực tiếp vào cấu trúc dữ liệu và global của phần cũ; mọi giao tiếp đi qua một adapter, để khi gỡ phần cũ chỉ cần gỡ adapter.
:::
:::en
## 3. Strangler fig on the frontend: concrete techniques

**Split by route (easiest and safest).** A reverse proxy or CDN routes `/account/*` to the new app while everything else still goes to the old one. Move route groups one at a time. Moving between areas is a full page load, acceptable during the transition. You need to share the session (same-domain cookies), header/footer (two identical versions for a while, or shared via a Web Component), and design tokens so the UI doesn't drift.

**Embed new components in old pages.** Mount a React "island" into a DOM element of a jQuery or AngularJS page. Migrate from the leaves (small widgets) up to the root. You need a bridge to exchange data and events between the two worlds.

**Wrap the old inside the new (the reverse).** The new app becomes the shell and router, and old screens are embedded (via iframe, or mounted directly where possible). Useful when you want the new navigation experience right away.

**Micro-frontends** are a more structured version of these techniques, often used temporarily during the migration and removed when it's done. See [Micro-frontends and monorepos](#/frontend/senior/micro-frontends).

**For upgrades within the same framework** (e.g. class components → hooks, or a new major), many frameworks support old and new APIs side by side, so the strategy is file-by-file refactoring with codemods.

**Key principles:**
- **Freeze the old part**: from a set date, new features are built only in the new system. Otherwise the old part never stops growing.
- **Define a real end point**: the old part is actually removed. A migration abandoned at 70% leaves **two** systems to maintain, worse than at the start.
- **An anti-corruption layer**: the new part doesn't depend directly on the old part's data structures and globals; all communication goes through an adapter, so removing the old part means removing the adapter.
:::

:::vi
## 4. Cơ chế bên dưới: một request đi qua hệ thống song song thế nào

Hiểu đường đi của một request giúp bạn thấy chỗ nào có thể hỏng. Với chia theo route kèm phát hành theo tỷ lệ, khi người dùng mở `/account/orders` (sơ đồ dưới):

1. **Trình duyệt gửi request** kèm cookie session của domain (ví dụ `app.example.com`). Vì cả hai app nằm sau **cùng một domain**, cookie được gửi như nhau dù request cuối cùng tới app nào. Nếu tách thành hai subdomain, phải đặt cookie cho domain cha và cẩn thận với thuộc tính `SameSite`, CORS.
2. **Proxy hoặc CDN tra bảng định tuyến.** `/account/*` đã được đánh dấu là "đang chuyển": 10% người dùng sang app mới.
3. **Chọn nhánh một cách ổn định (sticky).** Proxy không chọn ngẫu nhiên mỗi request, vì người dùng sẽ nhảy qua lại giữa hai giao diện. Thay vào đó nó **băm (hash) user id hoặc một cookie định danh** ra một số từ 0 đến 99; nhỏ hơn 10 thì sang app mới. Cùng người dùng luôn rơi vào cùng nhánh, và tăng tỷ lệ từ 10 lên 50 chỉ chuyển thêm người, không đảo ai về lại. Thường proxy cũng ghi một cookie đánh dấu nhánh để các tầng sau và analytics biết.
4. **App được chọn render trang**, đọc session từ cookie (cả hai app phải hiểu cùng một định dạng session hoặc cùng gọi một API xác thực), dùng chung design token và header.
5. **Đo theo nhánh**: mọi sự kiện lỗi, Web Vitals, chuyển đổi đều được gắn nhãn `variant=legacy` hay `variant=new`, để so sánh hai nhóm người dùng tương đương.
6. **Đường lùi**: nếu chỉ số nhánh mới xấu đi, đặt tỷ lệ về 0 ở proxy hoặc feature flag; lần request tiếp theo mọi người quay lại app cũ, không cần deploy.

**Cầu nối khi nhúng đảo component vào trang cũ.** Ở kỹ thuật nhúng, hai thế giới chạy **trong cùng một trang**, nên vấn đề là ai sở hữu gì. Các quy tắc giúp tránh lỗi khó tìm:
- **Vòng đời do trang chủ (host) điều khiển.** Code cũ gọi `mount` khi phần tử xuất hiện và **phải** gọi `unmount` trước khi thay DOM (ví dụ khi AngularJS render lại một view). Nếu không, React root vẫn giữ listener và state trên một nút đã bị gỡ: rò bộ nhớ và handler chạy hai lần.
- **Mỗi mẩu state có đúng một chủ.** Giỏ hàng nằm trong store cũ thì đảo mới chỉ đọc qua adapter và gửi yêu cầu thay đổi bằng sự kiện; không để hai bên cùng giữ một bản sao rồi lệch nhau. Khi chuyển quyền sở hữu sang phía mới, làm một lần, rõ ràng.
- **Giao tiếp qua hợp đồng hẹp**: dữ liệu vào qua props hoặc `data-*`, sự kiện ra qua `CustomEvent` có tên quy ước (như ví dụ code dưới). Không đọc biến global của app cũ, không import file của nó.
- **Cô lập CSS**: CSS toàn cục của app cũ có thể đè lên component mới và ngược lại. Dùng CSS Modules hay tiền tố class, hoặc Shadow DOM nếu chấp nhận được hạn chế của nó.
- **Một bản runtime**: tránh tải hai phiên bản React hay hai bản polyfill trong cùng trang; kiểm tra kích thước bundle khi thêm mỗi đảo.
:::
:::en
## 4. The mechanics underneath: how a request flows through the side-by-side system

Understanding a request's path shows you where things can break. With route splitting plus a percentage rollout, when a user opens `/account/orders` (diagram below):

1. **The browser sends the request** with the domain's session cookie (e.g. `app.example.com`). Because both apps sit behind **the same domain**, the cookie is sent the same way whichever app ends up serving it. If you split into two subdomains, you must set the cookie on the parent domain and watch out for `SameSite` and CORS.
2. **The proxy or CDN consults its routing table.** `/account/*` is marked "migrating": 10% of users go to the new app.
3. **Choose the branch stably (sticky).** The proxy doesn't pick randomly per request, or users would bounce between two UIs. Instead it **hashes the user id or an identifying cookie** to a number from 0 to 99; below 10 goes to the new app. The same user always lands in the same branch, and raising the share from 10 to 50 only moves more people over without flipping anyone back. Usually the proxy also writes a cookie marking the branch, so later layers and analytics know.
4. **The chosen app renders the page**, reading the session from the cookie (both apps must understand the same session format or call the same auth API), using the shared design tokens and header.
5. **Measure per branch**: every error event, Web Vitals sample and conversion is tagged `variant=legacy` or `variant=new`, so two equivalent user groups can be compared.
6. **The way back**: if the new branch's metrics worsen, set the share to 0 at the proxy or feature flag; on the next request everyone is back on the old app, no deploy needed.

**The bridge when embedding islands in old pages.** With embedding, the two worlds run **in the same page**, so the question is who owns what. Rules that prevent hard-to-find bugs:
- **The host controls the lifecycle.** Old code calls `mount` when the element appears and **must** call `unmount` before replacing the DOM (e.g. when AngularJS re-renders a view). Otherwise the React root keeps listeners and state on a detached node: memory leaks and handlers firing twice.
- **Each piece of state has exactly one owner.** If the cart lives in the old store, the new island reads it through the adapter and requests changes via events; don't let both sides hold a copy that drifts apart. When ownership moves to the new side, do it once, explicitly.
- **Communicate through a narrow contract**: data in via props or `data-*`, events out via `CustomEvent` with conventional names (as in the code below). Don't read the old app's globals or import its files.
- **Isolate CSS**: the old app's global CSS can override the new component and vice versa. Use CSS Modules or class prefixes, or Shadow DOM if its limitations are acceptable.
- **One runtime**: avoid loading two React versions or two polyfill sets in the same page; check bundle size as each island is added.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant P as Proxy or CDN
    participant N as New app
    participant L as Legacy app
    participant M as Metrics
    B->>P: GET /account/orders with session cookie
    P->>P: route table says migrating at 10 percent
    P->>P: hash user id to bucket 0 to 99, sticky
    alt bucket below 10
        P->>N: forward request
        N-->>B: page, variant new
    else bucket 10 or above
        P->>L: forward request
        L-->>B: page, variant legacy
    end
    B->>M: errors and Web Vitals tagged by variant
```

```tsx
// Mounting a new React widget inside a legacy page, behind a small bridge
// legacy page: <div id="cart-widget" data-user-id="42"></div>
import { createRoot, type Root } from 'react-dom/client'
import { CartWidget } from './features/cart'

const roots = new Map<Element, Root>()

export function mountCartWidget(el: Element) {
  const root = createRoot(el)
  root.render(
    <CartWidget
      userId={(el as HTMLElement).dataset.userId!}
      // Anti-corruption layer: the new code never touches legacy globals directly
      onCheckout={() => window.dispatchEvent(new CustomEvent('legacy:navigate', { detail: '/checkout' }))}
    />,
  )
  roots.set(el, root)
}

export function unmountCartWidget(el: Element) {
  roots.get(el)?.unmount() // legacy code calls this before it replaces the DOM
  roots.delete(el)
}

// Exposed once for the legacy code to call
;(window as any).NewUI = { mountCartWidget, unmountCartWidget }
```

```nginx
# Route-level strangler: migrated areas go to the new app, the rest to legacy
location /account/  { proxy_pass http://new-frontend; }
location /settings/ { proxy_pass http://new-frontend; }
location /          { proxy_pass http://legacy-app; }
```

:::vi
## 5. Lập kế hoạch: hiểu hệ thống cũ và chọn thứ tự

**Bước 0: hiểu hệ thống cũ.**
- Kiểm kê: danh sách route, màn hình, tính năng, tích hợp bên ngoài (analytics, thanh toán, chat), các script bên thứ ba.
- Dữ liệu sử dụng: màn hình nào nhiều người dùng, màn hình nào gần như không ai vào (ứng viên để **xóa** thay vì chuyển đổi, một cách giảm phạm vi rất hiệu quả).
- Hotspot: phần nào thay đổi thường xuyên nhất và gây lỗi nhiều nhất (từ lịch sử git và hệ thống bug).
- **Test đặc tả (characterization test)**: test ghi lại hành vi **hiện tại** của các luồng quan trọng, kể cả hành vi "kỳ lạ", để làm lưới an toàn khi chuyển đổi.

**Viết test đặc tả thế nào.** Khác với test thông thường (khẳng định hành vi **đúng**), test đặc tả khẳng định hành vi **đang có**:
1. Chọn một luồng quan trọng, ví dụ tính tổng giỏ hàng có mã giảm giá.
2. Chạy hệ thống cũ với các đầu vào đại diện, đặc biệt là trường hợp biên (giỏ rỗng, mã hết hạn, sản phẩm hết hàng), và **ghi lại** output thực tế: số tiền hiển thị, thông báo lỗi, điều hướng.
3. Viết test (thường là E2E chạy được trên cả app cũ lẫn app mới, vì chúng tương tác qua giao diện chứ không qua code) khẳng định đúng các output đó.
4. Gặp hành vi trông như bug thì **không sửa ngay**: đánh dấu, hỏi product. Nếu đó là bug thật, sửa có chủ đích và cập nhật test; nếu là quy tắc nghiệp vụ không ai ghi lại, bạn vừa cứu được một mẩu kiến thức ẩn.
5. Chạy cùng bộ test trên app mới. Test xanh trên cả hai là điều kiện để chuyển lưu lượng.

**Thứ tự chuyển đổi**: thường bắt đầu với một phần **có giá trị kinh doanh rõ nhưng rủi ro vừa phải** để chứng minh cách tiếp cận và xây hạ tầng chung (auth, design system, deploy). Sau đó ưu tiên các hotspot: nơi chuyển đổi đem lại lợi ích ngay cho tốc độ phát triển. Phần ổn định, ít thay đổi có thể để sau cùng, hoặc đóng băng và không bao giờ chuyển nếu sắp bị bỏ.

Một cách thực dụng để xếp hạng các lát cắt là chấm điểm từng ứng viên theo vài tiêu chí rồi thảo luận, không phải để máy quyết. Bảng sau cho ví dụ; con số là điểm tương đối do đội tự đánh giá.

**Mỗi bước giao giá trị**: kết hợp chuyển đổi với việc sản phẩm đã cần làm. "Trang thanh toán cần thiết kế lại cho mobile, ta làm nó trên nền tảng mới" dễ được ủng hộ hơn nhiều so với "dành một quý để chuyển trang thanh toán".
:::
:::en
## 5. Planning: understanding the old system and choosing the order

**Step 0: understand the old system.**
- Inventory: routes, screens, features, external integrations (analytics, payments, chat), third-party scripts.
- Usage data: which screens are heavily used and which almost nobody visits (candidates for **deletion** instead of migration, a very effective way to cut scope).
- Hotspots: which parts change most often and cause the most bugs (from git history and the bug tracker).
- **Characterization tests**: tests that capture the **current** behavior of critical flows, "weird" behavior included, as a safety net during migration.

**How to write characterization tests.** Unlike normal tests (which assert **correct** behavior), characterization tests assert **existing** behavior:
1. Pick a critical flow, e.g. computing a cart total with a discount code.
2. Run the old system with representative inputs, especially edge cases (empty cart, expired code, out-of-stock item), and **record** the actual outputs: amounts shown, error messages, navigation.
3. Write tests (usually E2E that can run against both the old and new app, since they interact through the UI rather than the code) asserting exactly those outputs.
4. When behavior looks like a bug, **don't fix it right away**: flag it and ask product. If it's a real bug, fix it deliberately and update the test; if it's an undocumented business rule, you've just rescued a piece of hidden knowledge.
5. Run the same suite against the new app. Green on both is the precondition for shifting traffic.

**Migration order**: usually start with a part that has **clear business value but moderate risk**, to prove the approach and build shared infrastructure (auth, design system, deployment). Then prioritize hotspots, where migrating immediately improves development speed. Stable, rarely changed parts can go last, or be frozen and never migrated if they're due to be retired.

A pragmatic way to rank slices is to score each candidate on a few criteria and then discuss, not to let the numbers decide. The table below is an example; the numbers are relative scores the team assigns itself.

**Every step delivers value**: pair migration with work the product already needs. "Checkout needs a mobile redesign, so we'll build it on the new platform" gets support far more easily than "let's spend a quarter migrating checkout".
:::

| Lát cắt / Slice | Lưu lượng / Traffic | Tần suất thay đổi / Change frequency | Rủi ro / Risk | Có việc product sẵn? / Product work planned? | Quyết định / Decision |
|---|---|---|---|---|---|
| Trang tài khoản / Account pages | Trung bình / Medium | Cao / High | Thấp / Low | Có, thiết kế lại / Yes, redesign | Làm đầu tiên / First |
| Thanh toán / Checkout | Cao / High | Cao / High | Cao / High | Có, mobile / Yes, mobile | Thứ hai, sau khi hạ tầng ổn / Second, once infra is proven |
| Báo cáo admin cũ / Old admin reports | Rất thấp / Very low | Thấp / Low | Thấp / Low | Không / No | Xóa sau khi hỏi product / Delete after asking product |
| Trang trợ giúp tĩnh / Static help pages | Trung bình / Medium | Rất thấp / Very low | Thấp / Low | Không / No | Để cuối / Last |

:::vi
## 6. Vòng đời chuyển một lát cắt và cách đo tiến độ

Mỗi lát cắt (một nhóm route hay một widget) đi qua cùng một chuỗi trạng thái, và **mỗi bước chuyển có một cổng kiểm soát** rõ ràng thay vì cảm giác "chắc ổn rồi" (sơ đồ dưới):

1. **Inventory**: liệt kê mọi hành vi, tích hợp, sự kiện analytics của lát cắt. Cổng: danh sách được product xác nhận.
2. **Characterized**: có test đặc tả cho các luồng chính. Cổng: test xanh trên app cũ.
3. **Built**: app mới có lát cắt, chạy ở môi trường staging. Cổng: test đặc tả xanh trên app mới; sự kiện analytics khớp tên và thuộc tính (nếu không, dashboard kinh doanh sẽ "tụt" giả khi chuyển).
4. **Canary**: một phần nhỏ người dùng thật (ví dụ nội bộ, rồi vài phần trăm). Cổng: tỷ lệ lỗi, Web Vitals, chuyển đổi của nhánh mới không kém nhánh cũ sau một khoảng thời gian định trước.
5. **Ramp**: tăng dần tỷ lệ. Cổng tương tự ở mỗi nấc; xấu đi thì quay về nấc trước.
6. **Full**: 100% lưu lượng sang app mới, app cũ vẫn còn để lùi. Cổng: ổn định qua một chu kỳ kinh doanh (ví dụ một kỳ cao điểm cuối tháng).
7. **Deleted**: **xóa code cũ** của lát cắt đó, gỡ route khỏi proxy, gỡ adapter nếu không còn ai dùng. Chỉ bước này mới thực sự giảm chi phí; trước đó bạn đang trả tiền cho hai hệ thống.

Điểm hay bị bỏ qua là bước 7. Nhiều đội dừng ở "Full" và chuyển sang lát cắt tiếp, để lại code cũ "phòng khi cần". Kết quả là phần cũ không bao giờ nhỏ đi. Hãy coi "Deleted" là định nghĩa của "xong".

**Đo tiến độ bằng con số công khai:**
- Phần trăm route/màn hình (hoặc lưu lượng truy cập) đã chạy trên hệ thống mới, và số lát cắt ở từng trạng thái.
- Số dòng hoặc số module của hệ thống cũ **đã xóa** và còn lại.
- Chỉ số chất lượng trước và sau: Core Web Vitals, tỷ lệ lỗi, thời gian giao một tính năng điển hình.
- Ngày dự kiến gỡ bỏ hoàn toàn phần cũ, cập nhật mỗi tháng.

**Phát hành an toàn**: feature flag hoặc định tuyến theo tỷ lệ phần trăm như phần 4, so sánh chỉ số giữa cũ và mới, có thể chuyển ngược ngay lập tức. Xem [Feature flag](#/fullstack/senior/feature-flags).
:::
:::en
## 6. The lifecycle of migrating one slice, and measuring progress

Every slice (a route group or a widget) goes through the same sequence of states, and **each transition has an explicit gate** instead of a "seems fine" feeling (diagram below):

1. **Inventory**: list every behavior, integration and analytics event of the slice. Gate: the list is confirmed by product.
2. **Characterized**: characterization tests exist for the main flows. Gate: green on the old app.
3. **Built**: the new app has the slice, running in staging. Gate: characterization tests green on the new app; analytics events match in name and properties (otherwise business dashboards "drop" falsely at cutover).
4. **Canary**: a small share of real users (internal first, then a few percent). Gate: the new branch's error rate, Web Vitals and conversion are no worse than the old branch's after a preset period.
5. **Ramp**: raise the share step by step. The same gate at each step; if things worsen, go back a step.
6. **Full**: 100% of traffic on the new app, with the old app still there for rollback. Gate: stable through one business cycle (e.g. a month-end peak).
7. **Deleted**: **delete the old code** for that slice, remove the route from the proxy, remove the adapter if nothing uses it. Only this step actually cuts cost; until then you're paying for two systems.

The step most often skipped is 7. Many teams stop at "Full" and move to the next slice, leaving old code "just in case". The result is that the old part never shrinks. Treat "Deleted" as the definition of "done".

**Measure progress with public numbers:**
- Percentage of routes/screens (or traffic) served by the new system, and the number of slices in each state.
- Lines or modules of the old system **deleted** and remaining.
- Quality before and after: Core Web Vitals, error rates, time to ship a typical feature.
- The projected date for fully removing the old part, updated monthly.

**Safe releases**: feature flags or percentage routing as in section 4, comparing metrics between old and new, with instant rollback. See [Feature flags](#/fullstack/senior/feature-flags).
:::

```mermaid
stateDiagram-v2
    [*] --> Inventory
    Inventory --> Characterized: product confirms scope
    Characterized --> Built: tests green on legacy
    Built --> Canary: tests green on new, analytics match
    Canary --> Ramp: metrics not worse
    Ramp --> Canary: metrics regress
    Ramp --> Full: all steps passed
    Full --> Deleted: stable through a business cycle
    Deleted --> [*]
```

:::vi
## 7. Con người và giao tiếp

Dự án chuyển đổi kéo dài nhiều quý thất bại vì con người nhiều hơn vì kỹ thuật.

**Với lãnh đạo và product**: trình bày bằng ngôn ngữ kinh doanh. Chi phí hiện tại của hệ thống cũ (tính năng mất bao lâu, bao nhiêu sự cố, rủi ro bảo mật, khó tuyển dụng), lợi ích có thể đo được, và quan trọng nhất là **kế hoạch giao giá trị dần dần** thay vì "cho chúng tôi một năm". Cập nhật tiến độ định kỳ bằng các con số ở trên. Nói rõ rủi ro và các điểm có thể dừng lại mà vẫn có lợi: vì mỗi lát cắt đi tới "Deleted" là một phần chi phí đã giảm thật, dự án có thể tạm dừng giữa chừng mà không lãng phí.

**Với đội**: tránh chia thành "đội làm đồ mới vui vẻ" và "đội bảo trì đồ cũ chán nản". Luân chuyển người, để mọi người cùng học nền tảng mới và cùng chịu trách nhiệm phần cũ. Những người hiểu hệ thống cũ nhất là tài sản quý nhất: họ biết các trường hợp biên, nên mời họ viết test đặc tả và review lát cắt mới. Ghi nhận công khai các cột mốc chuyển đổi, đặc biệt là những lần xóa code.

**Ghi lại quyết định** bằng ADR: vì sao chọn chiến lược này, các lựa chọn đã loại, điều kiện xem xét lại. Dự án dài sẽ có người mới tham gia và người cũ rời đi. Xem [ADR](#/cs-foundations/lead/adr).

**Biết khi nào dừng hoặc đổi hướng**: đặt trước điều kiện xem xét lại (ví dụ "nếu sau ba quý chưa tới 30% route"). Khi chạm điều kiện, đánh giá lại trung thực. Đôi khi phần còn lại ít giá trị đến mức nên đóng băng và bọc lại, thay vì cố chuyển nốt.
:::
:::en
## 7. People and communication

Multi-quarter migrations fail more often because of people than technology.

**With leadership and product**: speak business. The current cost of the old system (how long features take, how many incidents, security risk, hiring difficulty), the measurable benefits, and most importantly a **plan that delivers value incrementally** instead of "give us a year". Report progress regularly with the numbers above. Be explicit about risks and the points where you could stop and still be better off: since every slice that reaches "Deleted" is cost actually removed, the project can pause midway without waste.

**With the team**: avoid splitting into "the fun new-stack team" and "the demoralized legacy-maintenance team". Rotate people so everyone learns the new platform and shares responsibility for the old one. The people who understand the old system best are the most valuable assets: they know the edge cases, so invite them to write characterization tests and review new slices. Celebrate migration milestones publicly, especially code deletions.

**Record decisions** in ADRs: why this strategy, which options were rejected, the conditions for revisiting. A long project will see people join and leave. See [ADRs](#/cs-foundations/lead/adr).

**Know when to stop or change course**: set the revisit condition up front (e.g. "if fewer than 30% of routes have moved after three quarters"). When it triggers, reassess honestly. Sometimes the remainder is so low-value that it should be frozen and wrapped instead of migrated.
:::

:::vi
## 8. Tình huống thực tế

**Tình huống: app AngularJS lớn, framework đã hết hỗ trợ, đội 15 người, sản phẩm vẫn phải ra tính năng.**
1. Đánh giá: AngularJS đã ngừng hỗ trợ chính thức nên có rủi ro bảo mật và tuyển dụng; refactor tại chỗ không giải quyết được. Rewrite big bang quá rủi ro vì phải ra tính năng liên tục. App chia được theo route, nên chọn strangler fig.
2. Hạ tầng: chọn framework mới qua quy trình ở [Chọn công nghệ và lộ trình nâng cấp](#/frontend/lead/frontend-strategy), dựng định tuyến ở reverse proxy có hỗ trợ chia theo tỷ lệ, chia sẻ session qua cookie cùng domain, design token dùng chung, gắn nhãn variant cho giám sát lỗi và analytics.
3. Bắt đầu: một khu vực có giá trị và có kế hoạch thiết kế lại sẵn, ví dụ trang tài khoản. Viết E2E test đặc tả trước, chạy được trên cả hai app.
4. Quy tắc: từ quý sau, mọi tính năng mới viết trên nền tảng mới; sửa lỗi nhỏ vẫn làm trên cái cũ.
5. Dùng dữ liệu sử dụng để xóa các màn hình gần như không ai dùng, sau khi xác nhận với product.
6. Mỗi lát cắt đi qua vòng đời ở phần 6, và chỉ được tính là "xong" khi code cũ đã bị xóa.
7. Báo cáo hằng tháng: phần trăm lưu lượng trên hệ thống mới, số lát cắt theo trạng thái, Web Vitals, tỷ lệ lỗi, ngày dự kiến gỡ AngularJS.

**Đoạn ADR mẫu:**
:::
:::en
## 8. A realistic scenario

**Scenario: a large AngularJS app, the framework is end-of-life, a 15-person team, and the product must keep shipping.**
1. Assess: AngularJS is no longer officially supported, so there's security and hiring risk; in-place refactoring won't fix that. A big-bang rewrite is too risky given continuous feature work. The app can be sliced by route, so choose strangler fig.
2. Infrastructure: pick the new framework via the process in [Choosing technology and upgrade roadmaps](#/frontend/lead/frontend-strategy), set up routing at a reverse proxy that supports percentage splits, share the session via same-domain cookies, share design tokens, tag error monitoring and analytics with the variant.
3. Start: a valuable area that already has a redesign planned, e.g. the account pages. Write characterization E2E tests first, runnable against both apps.
4. Rule: from next quarter, every new feature is built on the new platform; small bug fixes still happen in the old one.
5. Use usage data to delete screens almost nobody uses, after confirming with product.
6. Each slice goes through the lifecycle in section 6, and only counts as "done" once its old code is deleted.
7. Monthly report: percentage of traffic on the new system, slices per state, Web Vitals, error rates, the projected AngularJS removal date.

**A sample ADR excerpt:**
:::

```markdown
# ADR-014: Migrate the customer web app from AngularJS incrementally (strangler fig)

## Status
Accepted

## Context
AngularJS no longer receives official support. Feature delivery in the legacy app is slow,
and we cannot pause feature work for a full rewrite.

## Decision
Migrate route group by route group behind the reverse proxy. New features are built only
in the new app from Q3. Old and new share session cookies and design tokens.

## Alternatives considered
- Full rewrite: rejected; requires a feature freeze and carries high delivery risk.
- Stay and patch: rejected; security and hiring risk keep growing.

## Consequences
- Two apps run in production during the migration; header/footer exist in both for a while.
- Success metric: legacy app serves 0% of traffic and is deleted.
- Revisit if fewer than 30% of routes have moved after three quarters.
```

:::vi
## 9. Lỗi hay gặp

- **Chọn big-bang rewrite cho hệ thống lớn** đang phải tiếp tục ra tính năng.
- **Không đóng băng phần cũ**: tính năng mới vẫn được thêm vào hệ thống cũ, nên phần cần chuyển không bao giờ giảm.
- **Bỏ dở giữa chừng**, để lại hai hệ thống cùng phải bảo trì.
- **Dừng ở 100% lưu lượng mà không xóa code cũ**, nên chi phí không giảm.
- **Chia lưu lượng ngẫu nhiên theo request** thay vì sticky theo người dùng, khiến người dùng nhảy qua lại giữa hai giao diện.
- **Hai bên cùng giữ một mẩu state** khi nhúng đảo component, hoặc quên `unmount` khi trang cũ thay DOM.
- **Quên đồng bộ sự kiện analytics**, nên dashboard kinh doanh tụt giả khi chuyển lưu lượng.
- **Chuyển đổi mọi thứ, kể cả thứ không ai dùng**, thay vì xóa.
- **Không có test đặc tả**, nên các trường hợp biên của hệ thống cũ bị mất.
- **Thêm phạm vi** ("tiện thì thiết kế lại luôn") vào mỗi bước chuyển đổi, làm mọi thứ trễ.
- **Báo cáo tiến độ bằng cảm tính** thay vì con số, mất niềm tin của lãnh đạo.
:::
:::en
## 9. Common mistakes

- **Choosing a big-bang rewrite for a large system** that must keep shipping features.
- **Not freezing the old part**: new features keep landing in the old system, so the migration backlog never shrinks.
- **Abandoning it midway**, leaving two systems to maintain.
- **Stopping at 100% traffic without deleting the old code**, so cost never drops.
- **Splitting traffic randomly per request** instead of sticky per user, so users bounce between two UIs.
- **Both sides holding the same piece of state** when embedding islands, or forgetting to `unmount` when the old page replaces the DOM.
- **Forgetting to align analytics events**, so business dashboards drop falsely when traffic shifts.
- **Migrating everything, including things nobody uses**, instead of deleting them.
- **No characterization tests**, so the old system's edge cases get lost.
- **Adding scope** ("while we're at it, let's redesign") to every migration step, delaying everything.
- **Reporting progress by gut feeling** instead of numbers, losing leadership's trust.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Khi nào bạn chọn viết lại toàn bộ thay vì chuyển đổi dần? / When would you choose a full rewrite over incremental migration?</summary>

:::vi
Rất hiếm. Tôi chỉ cân nhắc viết lại toàn bộ khi hệ thống đủ nhỏ để làm trong vài tuần đến một hai tháng, phạm vi rõ và có thể đóng băng tính năng trong thời gian đó, hoặc khi nền tảng cũ thật sự không thể chạy song song với cái mới, hoặc sản phẩm đang được định nghĩa lại đến mức thực chất là sản phẩm mới. Với hệ thống lớn đang phải ra tính năng liên tục, tôi chọn strangler fig: hệ thống mới mọc quanh cái cũ, thay từng phần, mỗi bước giao giá trị, và luôn có thể dừng lại mà vẫn tốt hơn lúc đầu. Nếu hệ thống chưa tách được thành lát cắt, tôi đầu tư trước vào việc làm cho nó tách được thay vì nhảy sang rewrite.
:::
:::en
Rarely. I'd only consider a full rewrite when the system is small enough to do in weeks to a month or two, the scope is clear and features can be frozen during that time, or the old platform genuinely can't run alongside the new one, or the product is being redefined so much that it's really a new product. For a large system that must keep shipping, I choose strangler fig: the new system grows around the old one, replacing it piece by piece, each step delivering value, and we can always stop and still be better off than at the start. If the system can't be sliced yet, I first invest in making it sliceable rather than jumping to a rewrite.
:::

</details>

<details>
<summary>Q2. Mô tả cách bạn chạy song song app cũ và app mới ở frontend. / Describe how you'd run an old and a new frontend app side by side.</summary>

:::vi
Cách an toàn nhất là chia theo route ở reverse proxy hoặc CDN: các nhóm route đã chuyển đi tới app mới, còn lại vào app cũ. Hai app nằm sau cùng domain nên dùng chung cookie session, dùng chung design token để giao diện không lệch, header và footer tạm thời có hai bản giống nhau. Khi chuyển một nhóm route, proxy chia theo tỷ lệ bằng cách băm user id để mỗi người luôn ở cùng một nhánh, mọi chỉ số được gắn nhãn variant để so sánh, và đặt tỷ lệ về 0 là lùi ngay không cần deploy. Nếu cần chuyển một widget trong trang cũ, tôi mount một đảo React qua lớp bridge: trang cũ điều khiển mount và unmount, mỗi mẩu state chỉ có một chủ, giao tiếp qua props và CustomEvent, không đọc global của app cũ.
:::
:::en
The safest approach is splitting by route at the reverse proxy or CDN: migrated route groups go to the new app, everything else to the old one. Both apps sit behind the same domain so they share the session cookie, and they share design tokens so the UI doesn't drift; header and footer temporarily exist in two identical versions. When a route group moves, the proxy splits by percentage by hashing the user id so each person stays in the same branch, every metric is tagged with the variant for comparison, and setting the share to 0 rolls back instantly without a deploy. To migrate a widget inside an old page, I mount a React island through a bridge: the old page controls mount and unmount, each piece of state has one owner, communication goes through props and CustomEvents, and nothing reads the old app's globals.
:::

</details>

<details>
<summary>Q3. Lãnh đạo hỏi: "Vì sao phải đầu tư vào chuyển đổi khi app vẫn đang chạy?" Bạn trả lời thế nào? / Leadership asks: "Why invest in migration when the app still works?" How do you answer?</summary>

:::vi
Tôi trả lời bằng chi phí và rủi ro cụ thể. Ví dụ: một tính năng điển hình hiện mất bao lâu so với trước đây, bao nhiêu sự cố mỗi quý bắt nguồn từ phần cũ, framework đã hết hỗ trợ nên lỗ hổng bảo mật không còn được vá, tuyển người cho công nghệ cũ khó và lâu. Rồi tôi đưa ra kế hoạch không đòi một khoản đầu tư lớn một lần: chuyển đổi gắn với các tính năng sản phẩm vốn đã cần làm, mỗi bước giao giá trị, có số liệu tiến độ hằng tháng, và có các điểm có thể dừng mà vẫn có lợi vì mỗi lát cắt đã xóa code cũ là chi phí đã giảm thật. Như vậy lãnh đạo thấy đây là quản lý rủi ro kinh doanh chứ không phải sở thích kỹ thuật.
:::
:::en
I answer with concrete costs and risks. For example: how long a typical feature takes now versus before, how many incidents per quarter originate in the old code, the framework is end-of-life so security vulnerabilities no longer get patched, and hiring for the old stack is slow and hard. Then I present a plan that doesn't need one big upfront investment: migration tied to product features that are needed anyway, each step delivering value, monthly progress numbers, and points where we could stop and still benefit, because each slice whose old code is deleted is cost truly removed. That way leadership sees business risk management, not an engineering hobby.
:::

</details>

<details>
<summary>Q4. Sau ba quý, dự án chuyển đổi mới đi được 30% và đội bắt đầu mệt mỏi. Bạn làm gì? / Three quarters in, the migration is only 30% done and the team is tiring. What do you do?</summary>

:::vi
Tôi đánh giá lại một cách trung thực, và lý tưởng là điều kiện xem xét lại này đã được ghi trong ADR từ đầu. Đầu tiên tìm nguyên nhân chậm: phạm vi phình do thêm thiết kế lại, phần cũ vẫn nhận tính năng mới, hạ tầng chung chưa xong, các lát cắt kẹt ở trạng thái 100% mà chưa xóa code cũ, hay ước lượng ban đầu sai. Sau đó xem lại phần còn lại bằng dữ liệu: phần nào ít người dùng có thể xóa, phần nào ổn định có thể đóng băng và bọc lại thay vì chuyển. Tôi cắt phạm vi thừa, siết quy tắc đóng băng phần cũ, gắn các bước tiếp theo với tính năng sản phẩm để có thêm động lực. Với đội, tôi luân chuyển công việc, ghi nhận các cột mốc đã đạt, và cập nhật lãnh đạo bằng kế hoạch mới có số liệu, thay vì giấu tình hình.
:::
:::en
I reassess honestly, and ideally this revisit condition was written in the ADR from the start. First I find why it's slow: scope creep from redesigns, the old part still receiving features, shared infrastructure not finished, slices stuck at 100% traffic without their old code deleted, or a bad initial estimate. Then I review what's left with data: which low-usage parts can be deleted, which stable parts can be frozen and wrapped instead of migrated. I cut unnecessary scope, enforce the freeze on the old part, and tie the next steps to product features for momentum. For the team, I rotate work and celebrate milestones reached, and I update leadership with a revised plan backed by numbers instead of hiding the situation.
:::

</details>

<details>
<summary>Q5. Làm sao bạn biết một lát cắt đã sẵn sàng chuyển 100% lưu lượng? / How do you know a slice is ready for 100% of traffic?</summary>

:::vi
Tôi không dựa vào cảm giác mà dựa vào các cổng đã định trước. Trước khi có người dùng thật: test đặc tả ghi lại hành vi app cũ phải xanh trên app mới, và sự kiện analytics phải khớp tên và thuộc tính. Sau đó canary với người dùng nội bộ rồi vài phần trăm, chia sticky theo người dùng, so sánh tỷ lệ lỗi, Web Vitals và chuyển đổi giữa nhánh mới và nhánh cũ trong một khoảng thời gian định trước. Tăng dần tỷ lệ, mỗi nấc đều qua cùng cổng, xấu đi thì lùi về nấc trước. Khi đã 100%, tôi giữ app cũ làm đường lùi qua ít nhất một chu kỳ kinh doanh như kỳ cao điểm, rồi mới xóa code cũ, vì chỉ khi xóa thì lát cắt mới thật sự xong.
:::
:::en
I rely on predefined gates, not gut feeling. Before any real users: characterization tests recording the old app's behavior must be green on the new app, and analytics events must match in name and properties. Then a canary with internal users and a few percent, sticky per user, comparing error rate, Web Vitals and conversion between the new and old branches over a preset period. Ramp up step by step, each step passing the same gates, rolling back a step if things worsen. Once at 100%, I keep the old app as the rollback path through at least one business cycle such as a peak period, and only then delete the old code, because a slice is only truly done when its old code is gone.
:::

</details>

:::vi
## 11. Tóm tắt

- Rewrite toàn bộ hấp dẫn nhưng rủi ro: mất kiến thức ẩn, mục tiêu di động, lâu không có giá trị.
- Khung quyết định: lượng hóa vấn đề, nền tảng còn sống không, tách được lát cắt không, nhỏ và đóng băng được không; nếu không tách được thì làm cho tách được trước.
- Ba chiến lược: refactor tại chỗ, strangler fig (mặc định hợp lý cho hệ thống lớn), big-bang rewrite (chỉ khi nhỏ và phạm vi rõ).
- Cơ chế song song: cùng domain để chung cookie, proxy chia sticky bằng hash user id, chỉ số gắn nhãn variant, lùi bằng cách đặt tỷ lệ về 0.
- Đảo component trong trang cũ: host điều khiển vòng đời, mỗi state một chủ, hợp đồng hẹp qua props và CustomEvent, cô lập CSS.
- Test đặc tả khẳng định hành vi đang có, chạy trên cả hai app; hành vi lạ thì hỏi trước khi sửa.
- Mỗi lát cắt đi qua inventory, characterized, built, canary, ramp, full, deleted với cổng ở từng bước; chỉ "deleted" mới là xong.
- Giao tiếp bằng ngôn ngữ kinh doanh, đo tiến độ bằng con số công khai, ghi ADR có điều kiện xem xét lại, tránh chia đội "đồ mới" và "đồ cũ".
:::
:::en
## 11. Summary

- Full rewrites are tempting but risky: lost hidden knowledge, a moving target, a long time without value.
- Decision framework: quantify the problem, is the platform alive, can it be sliced, is it small and can features freeze; if it can't be sliced, make it sliceable first.
- Three strategies: in-place refactoring, strangler fig (the sensible default for large systems), big-bang rewrite (only when small with clear scope).
- Side-by-side mechanics: same domain for a shared cookie, a proxy splitting sticky by user id hash, metrics tagged by variant, rollback by setting the share to 0.
- Islands in old pages: the host controls the lifecycle, one owner per piece of state, a narrow contract via props and CustomEvents, isolated CSS.
- Characterization tests assert existing behavior and run against both apps; ask before fixing odd behavior.
- Each slice goes through inventory, characterized, built, canary, ramp, full, deleted, with gates at each step; only "deleted" means done.
- Communicate in business terms, measure progress with public numbers, write ADRs with revisit conditions, avoid splitting the team into "new stack" and "legacy".
:::
