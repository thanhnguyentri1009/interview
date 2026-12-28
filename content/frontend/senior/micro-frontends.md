---
title_vi: Micro-frontends và monorepo
title_en: Micro-frontends and monorepos
summary_vi: "Micro-frontends cho phép nhiều team deploy độc lập từng phần của một giao diện, đổi lại là độ phức tạp vận hành, trùng lặp dependency và rủi ro UX không đồng nhất. Bài này mổ xẻ cơ chế bên trong của Module Federation (container, share scope, thương lượng version), import map, cách shell dùng manifest để deploy và rollback độc lập, các failure mode thường gặp, và cách monorepo tính phần bị ảnh hưởng và cache task."
summary_en: "Micro-frontends let many teams deploy parts of one UI independently, at the price of operational complexity, duplicated dependencies and an inconsistent UX. This article takes apart how Module Federation works inside (containers, share scopes, version negotiation), import maps, how a shell uses a manifest for independent deploys and rollbacks, the usual failure modes, and how monorepo tools compute affected packages and cache tasks."
tags: architecture, micro-frontends, monorepo, module-federation, senior, interview
---

:::vi
## 1. Vấn đề: khi một frontend trở thành nút thắt tổ chức

Micro-frontends là **giải pháp cho vấn đề tổ chức, không phải vấn đề kỹ thuật**. Hãy tưởng tượng một trang thương mại điện tử có 8 team: tìm kiếm, trang sản phẩm, giỏ hàng, thanh toán, tài khoản... Tất cả cùng một repo, một pipeline, một lần deploy. Triệu chứng:

- Một team muốn ra bản sửa lỗi gấp phải chờ cả release train của toàn bộ app.
- Một PR lỗi của team A chặn deploy của team B, vì pipeline chung đỏ.
- Nâng cấp React hoặc router là dự án "toàn công ty" vì mọi thứ phải lên cùng lúc.
- Ai cũng sợ chạm vào phần không phải của mình, vì không biết nó ảnh hưởng tới đâu.

Để thấy vì sao đây là nút thắt, hãy nhìn vào **xác suất**: nếu mỗi team có một khả năng nhỏ làm hỏng build trong một ngày, thì khi có 8 team cùng đẩy vào một pipeline, khả năng *ít nhất một team* làm đỏ pipeline tăng lên theo số team. Mỗi lần đỏ, cả 8 team cùng chờ. Chi phí phối hợp tăng nhanh hơn số người.

**Micro-frontends** chia giao diện thành nhiều phần, mỗi phần do một team sở hữu **từ đầu đến cuối** (thường cả backend tương ứng), có pipeline riêng và **deploy độc lập**. Lúc chạy, các phần được ghép lại thành một trải nghiệm thống nhất. Ý tưởng giống microservices ở backend, và mang theo cả những cái giá tương tự. So sánh với kiến trúc backend xem [Kiểu kiến trúc](#/cs-foundations/senior/architecture-styles).

Câu hỏi Senior cần hỏi trước tiên: **vấn đề có thật sự là deploy độc lập không?** Nếu vấn đề chỉ là code lộn xộn, ranh giới module tốt trong một repo (xem [Kiến trúc frontend quy mô lớn](#/frontend/senior/frontend-architecture)) rẻ hơn nhiều. Micro-frontends không làm code sạch hơn; chúng chỉ biến ranh giới thành ranh giới *lúc chạy*, nơi mọi lỗi hợp đồng chỉ lộ ra ở production.
:::
:::en
## 1. The problem: when one frontend becomes an organizational bottleneck

Micro-frontends are **a solution to an organizational problem, not a technical one**. Picture an e-commerce site with 8 teams: search, product page, cart, checkout, account... All in one repo, one pipeline, one deploy. Symptoms:

- A team wanting to ship an urgent fix has to wait for the whole app's release train.
- A broken PR from team A blocks team B's deploy, because the shared pipeline is red.
- Upgrading React or the router is a "company-wide" project because everything must move at once.
- Everyone is afraid to touch code that isn't theirs, because nobody knows how far a change reaches.

To see why this becomes a bottleneck, think in **probabilities**: if each team has a small chance of breaking the build on a given day, then with 8 teams pushing into one pipeline, the chance that *at least one* turns it red grows with the number of teams. Every red build makes all 8 teams wait. Coordination cost grows faster than headcount.

**Micro-frontends** split the UI into parts, each owned **end to end** by one team (often including the matching backend), with its own pipeline and **independent deploys**. At run time the parts are composed into one coherent experience. It's the microservices idea applied to the frontend, and it brings similar costs. For the backend comparison see [Architecture styles](#/cs-foundations/senior/architecture-styles).

The first question a senior asks: **is independent deployment really the problem?** If the problem is just messy code, good module boundaries in one repo (see [Large-scale frontend architecture](#/frontend/senior/frontend-architecture)) are far cheaper. Micro-frontends don't make code cleaner; they turn boundaries into *run-time* boundaries, where every contract mistake only shows up in production.
:::

:::vi
## 2. Cách chia: theo domain, không theo kỹ thuật

Chia micro-frontends **theo dọc (vertical split)**, mỗi phần là một vùng nghiệp vụ: `/search`, `/product`, `/checkout`, `/account`. Mỗi team sở hữu cả một route hoặc một nhóm route. Đây là cách chia ít ràng buộc nhất vì các phần hiếm khi cùng hiện trên một màn hình: chỉ cần thống nhất "path nào thuộc ai" và cách chuyển giữa các vùng.

Chia **theo ngang (horizontal split)** là nhiều micro-frontend cùng xuất hiện trên một trang: header của team platform, widget gợi ý của team recommendation, nút "mua ngay" của team checkout. Linh hoạt hơn nhưng khó hơn nhiều, vì trên cùng một trang giờ có nhiều chủ sở hữu cùng tranh nhau: layout (ai quyết định chiều cao để tránh layout shift?), thứ tự tải (widget nào được ưu tiên?), state chung (ai biết user đã đăng nhập?) và ngân sách hiệu năng của cả trang.

Một sai lầm hay gặp là chia theo kỹ thuật ("micro-frontend cho component dùng chung", "micro-frontend cho form"). Khi đó mọi tính năng đều phải sửa nhiều phần và deploy phối hợp, mất hết lợi ích. Quy tắc kiểm tra: **một tính năng nghiệp vụ điển hình có nằm gọn trong một micro-frontend không?** Nếu phần lớn tính năng chạm hai ba phần, ranh giới đang sai. Phần dùng chung như design system nên là **thư viện có version**, không phải micro-frontend: xem [Xây dựng design system](#/frontend/senior/design-system).
:::
:::en
## 2. How to split: by domain, not by technology

Split micro-frontends **vertically**, each part a business area: `/search`, `/product`, `/checkout`, `/account`. Each team owns a route or a group of routes. This is the least coupled split because the parts rarely share a screen: you only need to agree on "which path belongs to whom" and how to move between areas.

A **horizontal split** puts several micro-frontends on the same page: the platform team's header, the recommendation team's widget, the checkout team's "buy now" button. More flexible but much harder, because one page now has several owners competing over layout (who decides the height to avoid layout shift?), load order (which widget gets priority?), shared state (who knows the user is logged in?) and the page-wide performance budget.

A common mistake is splitting by technology ("a micro-frontend for shared components", "a micro-frontend for forms"). Then every feature touches several parts and needs coordinated deploys, losing all the benefit. A simple test: **does a typical business feature fit inside one micro-frontend?** If most features touch two or three parts, the boundary is wrong. Shared things like the design system should be **versioned libraries**, not micro-frontends: see [Building a design system](#/frontend/senior/design-system).
:::

:::vi
## 3. Các cách tích hợp

Có nhiều cách ghép các phần lại. Khác biệt cốt lõi giữa chúng là **lúc nào** việc ghép xảy ra (build, server, hay trình duyệt) và **mức cô lập** giữa các phần. Ghép càng muộn thì càng độc lập, nhưng lỗi càng lộ ra muộn.
:::
:::en
## 3. Integration approaches

There are several ways to compose the parts. The core difference is **when** composition happens (build time, on the server, or in the browser) and **how isolated** the parts are. The later you compose, the more independent the parts, but the later errors surface.
:::

| Cách / Approach | Deploy độc lập? / Independent deploy? | Ưu / Pros | Nhược / Cons |
|---|---|---|---|
| Build-time (npm package) | ❌ App shell phải build lại / Shell must rebuild | Đơn giản, tối ưu bundle tốt, type-safe / Simple, well-optimized, type-safe | Thực chất là monolith có version / Really a versioned monolith |
| Server/edge composition (SSI, ESI, gộp HTML ở edge) / Server or edge composition | ✅ | Tốt cho SEO và tải lần đầu / Good for SEO and first load | Hạ tầng phức tạp, tương tác phía client khó / Complex infra, client interactivity is hard |
| Run-time JS (Module Federation, import maps, single-spa) | ✅ | Linh hoạt, chia sẻ dependency lúc chạy / Flexible, shares deps at run time | Lỗi version lúc chạy, khó debug / Run-time version conflicts, hard to debug |
| iframe | ✅ | Cô lập hoàn toàn (CSS, JS, lỗi) / Full isolation (CSS, JS, failures) | Khó responsive, khó deep link, khó a11y, chậm / Awkward sizing, deep links, a11y, slow |
| Web Components | ✅ (khi tải lúc chạy / when loaded at run time) | Chuẩn trình duyệt, không phụ thuộc framework / Browser standard, framework-agnostic | SSR và truyền dữ liệu phức tạp còn hạn chế / SSR and rich data passing are limited |
| Liên kết giữa các app riêng (link-based) / Separate apps linked by URL | ✅ | Đơn giản nhất, cô lập nhất / Simplest, most isolated | Tải lại toàn trang khi chuyển vùng / Full page reload between areas |

:::vi
Phương án đơn giản nhất thường bị đánh giá thấp. Nếu chia theo route, **mỗi vùng là một app riêng sau reverse proxy**: proxy định tuyến `/checkout/*` tới app checkout, `/search/*` tới app search, chuyển vùng bằng link thường. Mất đi chuyển trang mượt giữa các vùng (trình duyệt tải lại trang, khởi động lại JS), nhưng gần như không có độ phức tạp tích hợp: không có dependency chia sẻ lúc chạy, không có lỗi lệch version. Với nhiều sản phẩm, một lần tải lại khi chuyển từ "tìm kiếm" sang "thanh toán" là chấp nhận được.

Khi cần nhiều phần trên cùng một trang và chuyển trang kiểu SPA, ta cần tích hợp lúc chạy. Hai cơ chế chính là **Module Federation** và **import map**; hai phần tiếp theo giải thích chúng hoạt động thế nào bên dưới.
:::
:::en
The simplest option is often underrated. If you split by route, **each area is a separate app behind a reverse proxy**: the proxy routes `/checkout/*` to the checkout app and `/search/*` to the search app, and moving between areas is a normal link. You lose seamless transitions between areas (the browser reloads the page and restarts the JS), but there's almost no integration complexity: no run-time shared dependencies, no version mismatches. For many products, one reload when going from "search" to "checkout" is acceptable.

When you need several parts on one page and SPA-style navigation, you need run-time integration. The two main mechanisms are **Module Federation** and **import maps**; the next two sections explain how they work underneath.
:::

:::vi
## 4. Module Federation bên trong: container, remoteEntry và share scope

**Module Federation** có từ webpack 5, hiện cũng có cho Rspack và cho Vite qua plugin. Một app là **host** (shell), các app khác là **remote**. Mỗi remote khi build sinh ra một file đặc biệt, thường tên `remoteEntry.js`, gọi là **container entry**. Container này là một object có hai hàm quan trọng:

- `init(shareScope)`: nhận một **share scope**, tức một "sổ đăng ký" chung chứa các thư viện dùng chung (React, react-dom...) mà các bên có thể cung cấp, kèm version của từng bản.
- `get(name)`: trả về một Promise của **factory** cho module được expose, ví dụ `./CheckoutPage`. Gọi factory mới thực sự chạy code module.

Khi host chạy `import('checkout/CheckoutPage')`, runtime của webpack làm lần lượt:

1. **Khởi tạo share scope của host.** Host ghi vào share scope `default` các thư viện shared mà nó mang theo, ví dụ "react 18.2.0, có thể tải từ chunk X của host". Lúc này chưa tải React, chỉ đăng ký.
2. **Tải container của remote.** Runtime chèn thẻ `<script>` trỏ tới URL `remoteEntry.js` của checkout. File này nhỏ: nó chỉ chứa bảng tra module expose và danh sách shared của remote, chưa chứa code trang.
3. **Gọi `container.init(shareScope)`.** Remote ghi các thư viện shared *của nó* vào cùng share scope, ví dụ "react 18.3.1, tải từ chunk Y của checkout". Giờ share scope có hai ứng viên cho `react`.
4. **Gọi `container.get('./CheckoutPage')`.** Remote tải các chunk riêng của trang checkout (code nghiệp vụ). Với mỗi import tới thư viện shared bên trong, nó không dùng bản của mình ngay mà **hỏi share scope** bản nào sẽ được dùng.
5. **Thương lượng version** (phần 5): share scope chọn một bản React duy nhất theo cấu hình `singleton`, `requiredVersion`, `strictVersion`.
6. **Gọi factory**, nhận module, React render `CheckoutPage` như một component bình thường.

Điểm cần hiểu: host và remote được build **ở hai pipeline khác nhau, không biết gì về nhau lúc build**. Mọi thứ nối với nhau lúc chạy qua hai hợp đồng: tên module expose (`./CheckoutPage`) và share scope. Đó vừa là sức mạnh (deploy độc lập) vừa là điểm yếu (không trình biên dịch nào kiểm tra hợp đồng giúp bạn).

Sơ đồ dưới đây cho thấy trình tự trên theo thời gian.
:::
:::en
## 4. Module Federation inside: containers, remoteEntry and the share scope

**Module Federation** was introduced in webpack 5 and is now also available for Rspack and for Vite via plugins. One app is the **host** (shell); the others are **remotes**. Each remote's build emits a special file, usually named `remoteEntry.js`, called the **container entry**. The container is an object with two key functions:

- `init(shareScope)`: receives a **share scope**, a shared "registry" of common libraries (React, react-dom...) that the parties can provide, with the version of each copy.
- `get(name)`: returns a Promise of a **factory** for an exposed module, e.g. `./CheckoutPage`. Calling the factory is what actually runs the module code.

When the host runs `import('checkout/CheckoutPage')`, the webpack runtime does the following in order:

1. **Initialize the host's share scope.** The host registers the shared libraries it ships into the `default` share scope, e.g. "react 18.2.0, loadable from host chunk X". Nothing is downloaded yet; it's only registered.
2. **Load the remote's container.** The runtime injects a `<script>` tag pointing at checkout's `remoteEntry.js` URL. The file is small: it only holds the exposed-module lookup table and the remote's shared list, not the page code.
3. **Call `container.init(shareScope)`.** The remote registers *its* shared libraries into the same share scope, e.g. "react 18.3.1, loadable from checkout chunk Y". The scope now has two candidates for `react`.
4. **Call `container.get('./CheckoutPage')`.** The remote downloads the checkout page's own chunks (business code). For every import of a shared library inside them, it doesn't use its own copy straight away; it **asks the share scope** which copy to use.
5. **Negotiate versions** (section 5): the share scope picks a single React according to `singleton`, `requiredVersion` and `strictVersion`.
6. **Call the factory**, receive the module, and React renders `CheckoutPage` like any other component.

The key insight: host and remote are built **in two different pipelines that know nothing about each other at build time**. Everything is wired up at run time through two contracts: the exposed module name (`./CheckoutPage`) and the share scope. That's both the strength (independent deploys) and the weakness (no compiler checks the contract for you).

The diagram below shows that sequence over time.
:::

```mermaid
sequenceDiagram
    participant H as Host runtime
    participant S as Share scope
    participant C as Checkout CDN
    participant R as Remote container
    H->>S: register host shared libs (react 18.2.0)
    H->>C: load remoteEntry.js
    C-->>R: container script evaluated
    H->>R: init(shareScope)
    R->>S: register remote shared libs (react 18.3.1)
    H->>R: get CheckoutPage
    R->>C: fetch checkout page chunks
    R->>S: which react to use?
    S-->>R: one negotiated copy
    R-->>H: module factory
    H->>H: call factory, render CheckoutPage
```

```js
// webpack.config.js of the "checkout" remote
const { ModuleFederationPlugin } = require('webpack').container

module.exports = {
  plugins: [
    new ModuleFederationPlugin({
      name: 'checkout',
      filename: 'remoteEntry.js',
      exposes: {
        './CheckoutPage': './src/CheckoutPage', // the public contract of this team
      },
      shared: {
        react: { singleton: true, requiredVersion: '^18.0.0' },
        'react-dom': { singleton: true, requiredVersion: '^18.0.0' },
      },
    }),
  ],
}
```

```js
// src/index.js of an app that consumes shared modules (webpack 5)
// Shared modules are loaded asynchronously by default, so the real app code
// must sit behind an async boundary. Importing React synchronously here would fail with
// "Shared module is not available for eager consumption".
import('./bootstrap')
```

:::vi
Đoạn `import('./bootstrap')` ở trên là một chi tiết hay bị hỏi. Vì share scope chỉ quyết định dùng bản React nào **sau khi** các container đã đăng ký xong, code dùng React không được chạy ngay từ entry đồng bộ. Một dynamic import tạo ra "ranh giới bất đồng bộ" cho runtime kịp khởi tạo share scope. Cách khác là đánh dấu thư viện `eager: true`, khi đó nó bị nhét thẳng vào entry: không cần ranh giới nhưng entry nặng hơn và luôn dùng bản của chính app đó.
:::
:::en
The `import('./bootstrap')` above is a frequently asked detail. Because the share scope only decides which React to use **after** the containers have registered, code that uses React must not run straight from the synchronous entry. A dynamic import creates an "async boundary" so the runtime has time to initialize the share scope. The alternative is marking a library `eager: true`, which bundles it directly into the entry: no boundary needed, but the entry is heavier and always uses that app's own copy.
:::

:::vi
## 5. Thương lượng version trong share scope: ví dụ từng bước

Đây là phần gây nhiều sự cố production nhất. Với một thư viện shared, các tùy chọn chính của webpack là:

- `singleton: true`: cả trang chỉ được có **một** bản. Bắt buộc với React, vì hai bản React trên cùng một cây làm hook vỡ ("Invalid hook call"): hook lưu state trong biến nội bộ của *bản React đang render*, component gọi hook từ bản kia sẽ không tìm thấy.
- `requiredVersion`: dải semver mà bên này chấp nhận.
- `strictVersion: true`: nếu bản được chọn không thỏa dải, **ném lỗi** thay vì chỉ cảnh báo.

Với singleton, runtime chọn bản **cao nhất** đã được đăng ký trong share scope tại thời điểm thư viện được dùng lần đầu, rồi kiểm tra từng bên có thỏa `requiredVersion` không. Không phải singleton thì mỗi bên lấy bản cao nhất thỏa dải của mình, nếu không có thì dùng bản tự mang theo (chấp nhận tải trùng).

Kịch bản: shell có React 18.2.0, remote `checkout` có 18.3.1, remote `legacy-account` vẫn khai báo `requiredVersion: '^17.0.0'`. Theo dõi trạng thái:

| Bước | Sự kiện | Ứng viên react trong share scope | Bản được dùng | Hậu quả |
|---|---|---|---|---|
| 1 | Shell khởi động | 18.2.0 (shell) | chưa chọn | |
| 2 | User vào `/checkout`, `init` của checkout | 18.2.0, 18.3.1 | chưa chọn | |
| 3 | Code đầu tiên import react | 18.2.0, 18.3.1 | **18.3.1** (cao nhất) | Shell chạy trên 18.3.1, thỏa `^18` của shell |
| 4 | User vào `/account`, `init` của legacy-account | thêm 17.0.2 | vẫn 18.3.1 (đã chốt) | Không thỏa `^17`: cảnh báo trong console |
| 4' | Như bước 4 nhưng legacy-account bật `strictVersion` | | | Ném lỗi khi tải, error boundary hiện fallback |

Hai bài học. Thứ nhất, **bản nào được chọn phụ thuộc vào thứ tự container nào được `init` trước lần dùng đầu tiên**. Nếu user vào thẳng `/checkout` thì có thể chạy trên một bản khác với khi đi từ trang chủ. Đây là loại bug "chỉ xảy ra với một số người dùng" rất khó tái hiện. Thứ hai, chế độ cảnh báo nghĩa là remote cũ âm thầm chạy trên major mới mà không ai test; vì vậy cần **chính sách version** toàn tổ chức (ví dụ mọi remote cùng major React, shell công bố lịch nâng cấp) và cân nhắc `strictVersion` để lỗi lộ ra sớm thay vì hỏng ngầm.

Lưu đồ sau tóm tắt quyết định cho một thư viện singleton.
:::
:::en
## 5. Version negotiation in the share scope: a step-by-step example

This is where most production incidents come from. For a shared library, webpack's main options are:

- `singleton: true`: the page may have only **one** copy. Mandatory for React, because two Reacts in one tree break hooks ("Invalid hook call"): hooks keep state in internal variables of *the React that is rendering*, so a component calling hooks from the other copy can't find them.
- `requiredVersion`: the semver range this party accepts.
- `strictVersion: true`: if the chosen copy doesn't satisfy the range, **throw** instead of just warning.

For singletons, the runtime picks the **highest** version registered in the share scope at the moment the library is first used, then checks each party's `requiredVersion`. For non-singletons, each party takes the highest version that satisfies its range, falling back to its own bundled copy if none does (accepting a duplicate download).

Scenario: the shell has React 18.2.0, the `checkout` remote has 18.3.1, and the `legacy-account` remote still declares `requiredVersion: '^17.0.0'`. Track the state:

| Step | Event | react candidates in share scope | Copy in use | Consequence |
|---|---|---|---|---|
| 1 | Shell boots | 18.2.0 (shell) | not chosen | |
| 2 | User opens `/checkout`, checkout's `init` | 18.2.0, 18.3.1 | not chosen | |
| 3 | First code imports react | 18.2.0, 18.3.1 | **18.3.1** (highest) | Shell runs on 18.3.1, satisfies its `^18` |
| 4 | User opens `/account`, legacy-account's `init` | adds 17.0.2 | still 18.3.1 (locked) | Doesn't satisfy `^17`: console warning |
| 4' | Same as 4 but legacy-account sets `strictVersion` | | | Throws on load, error boundary shows fallback |

Two lessons. First, **which copy is chosen depends on which containers were `init`ed before the first use**. A user landing directly on `/checkout` may run a different version than one coming from the home page. That's the kind of "only some users" bug that is very hard to reproduce. Second, warn-only mode means an old remote silently runs on a new major nobody tested; you need an organization-wide **version policy** (e.g. every remote on the same React major, the shell publishes an upgrade schedule) and should consider `strictVersion` so failures surface early instead of breaking quietly.

The flowchart below summarizes the decision for a singleton library.
:::

```mermaid
flowchart TD
    A["Remote imports a shared lib"] --> B{"Already loaded on the page?"}
    B -- "Yes" --> C["Reuse the loaded copy"]
    B -- "No" --> D["Pick highest version registered in share scope"]
    D --> E["Load and lock that copy"]
    C --> F{"Satisfies this remote's requiredVersion?"}
    E --> F
    F -- "Yes" --> G["Run normally"]
    F -- "No" --> H{"strictVersion?"}
    H -- "No" --> I["Console warning, run on untested version"]
    H -- "Yes" --> J["Throw, error boundary shows fallback"]
```

:::vi
## 6. Import map và các cách tích hợp lúc chạy khác

**Import map** là chuẩn của trình duyệt: một thẻ `<script type="importmap">` chứa JSON ánh xạ **bare specifier** (tên như `react` hay `@shop/checkout`) sang URL. Khi trình duyệt gặp `import '@shop/checkout'` trong một ES module, nó tra bảng này để biết tải file nào. Cơ chế:

1. Shell (hoặc server) sinh import map, thường từ manifest phiên bản (phần 7).
2. Trình duyệt đọc import map trước khi tải module nào.
3. Mỗi `import` được phân giải qua bảng; các module cùng specifier dùng chung một bản vì trình duyệt cache module theo URL đã phân giải.

So với Module Federation: import map dựa hẳn vào ESM gốc của trình duyệt nên không cần runtime riêng, nhưng **không có thương lượng version**: chia sẻ React nghĩa là mọi bên phải dùng đúng URL React mà import map chỉ định, ai lệch thì tự chịu. Framework **single-spa** là một ví dụ dùng import map (hoặc loader như SystemJS) để đăng ký các "application" và mount/unmount chúng theo route.

**Web Components** cho phép mỗi team đóng gói phần của mình thành custom element (`<checkout-page>`), host chỉ cần chèn thẻ. Shadow DOM cô lập CSS thật sự. Hạn chế: truyền dữ liệu phức tạp phải qua property thay vì attribute chuỗi, SSR cho Shadow DOM vẫn phức tạp hơn so với component thường.

**iframe** cô lập hoàn toàn: mỗi phần có `window`, DOM, CSS và event loop riêng. Lỗi trong iframe không làm vỡ trang ngoài. Cái giá: kích thước phải đồng bộ thủ công, deep link và nút back phải đồng bộ qua `postMessage`, công cụ hỗ trợ đọc màn hình phải đi qua ranh giới khung, và mỗi iframe tải lại framework riêng.
:::
:::en
## 6. Import maps and other run-time options

An **import map** is a browser standard: a `<script type="importmap">` tag with JSON mapping **bare specifiers** (names like `react` or `@shop/checkout`) to URLs. When the browser sees `import '@shop/checkout'` in an ES module, it looks up the table to know which file to fetch. The mechanism:

1. The shell (or server) generates the import map, usually from the version manifest (section 7).
2. The browser reads the import map before loading any module.
3. Each `import` is resolved through the table; modules with the same specifier share one copy because the browser caches modules by resolved URL.

Compared with Module Federation: import maps rely entirely on native browser ESM, so no custom runtime is needed, but there's **no version negotiation**: sharing React means every party must use exactly the React URL the map points to, and anyone who drifts is on their own. The **single-spa** framework is one example that uses import maps (or a loader such as SystemJS) to register "applications" and mount/unmount them by route.

**Web Components** let each team package its part as a custom element (`<checkout-page>`), and the host just inserts the tag. Shadow DOM gives real CSS isolation. Limits: rich data has to go through properties rather than string attributes, and SSR with Shadow DOM is still more involved than with regular components.

**iframes** isolate completely: each part has its own `window`, DOM, CSS and event loop. An error inside an iframe can't break the outer page. The price: sizing must be synced by hand, deep links and the back button must be synced via `postMessage`, assistive technology has to cross the frame boundary, and each iframe loads its own framework again.
:::

```html
<!-- Generated by the shell from the version manifest -->
<script type="importmap">
{
  "imports": {
    "react": "https://cdn.example.com/shared/react@18.3.1/index.js",
    "@shop/checkout": "https://cdn.example.com/checkout/4.12.0/main.js",
    "@shop/search": "https://cdn.example.com/search/2.7.3/main.js"
  }
}
</script>
<script type="module">
  import { mount } from '@shop/checkout' // resolved through the map above
  mount(document.getElementById('app'))
</script>
```

:::vi
## 7. Deploy và rollback độc lập: vai trò của manifest

"Deploy độc lập" nghe đơn giản nhưng có một câu hỏi khó: **shell biết URL của phiên bản remote mới bằng cách nào mà không phải build lại?** Nếu URL `remoteEntry.js` được hard-code trong cấu hình build của shell, mỗi lần remote đổi URL là shell phải build lại, mất tính độc lập. Có hai cách phổ biến:

- **URL cố định, nội dung thay đổi**: `remoteEntry.js` luôn ở `/checkout/remoteEntry.js`, mỗi deploy ghi đè. Đơn giản nhưng phụ thuộc cache: file này phải có cache rất ngắn hoặc `no-cache`, còn các chunk bên trong có hash trong tên nên cache lâu được. Rollback = deploy lại bản cũ.
- **Manifest phiên bản**: mỗi bản build của remote được tải lên một thư mục bất biến (`/checkout/4.12.0/`). Một file manifest nhỏ (JSON, hoặc một dịch vụ) ghi "checkout đang dùng 4.12.0". Shell đọc manifest lúc khởi động rồi nạp remote động.

Luồng deploy với manifest, từng bước:

1. Pipeline của team checkout build bản 4.13.0, chạy test và contract test.
2. Tải lên thư mục bất biến `/checkout/4.13.0/` trên CDN. Chưa người dùng nào thấy, vì manifest vẫn trỏ 4.12.0.
3. Chạy smoke test E2E bằng cách ép shell dùng 4.13.0 (ví dụ qua một header hoặc cookie ghi đè manifest).
4. Canary: manifest trả 4.13.0 cho một phần nhỏ người dùng, phần còn lại vẫn 4.12.0.
5. Theo dõi tỷ lệ lỗi gắn tag `mf=checkout, version=4.13.0` (xem [Giám sát lỗi và hiệu năng thực tế](#/frontend/senior/frontend-observability)).
6. Ổn thì đưa lên 100%; có vấn đề thì **rollback bằng cách sửa manifest về 4.12.0**. Không build, không chờ CDN purge các chunk, vì bản cũ vẫn nằm nguyên trên CDN.

Sơ đồ sau cho thấy các thành phần và đường đi của một lần deploy.
:::
:::en
## 7. Independent deploys and rollbacks: the role of the manifest

"Independent deploys" sounds simple but hides a hard question: **how does the shell learn the new remote version's URL without being rebuilt?** If the `remoteEntry.js` URL is hard-coded in the shell's build config, every URL change forces a shell rebuild and independence is gone. There are two common approaches:

- **Fixed URL, changing content**: `remoteEntry.js` always lives at `/checkout/remoteEntry.js` and each deploy overwrites it. Simple, but cache-dependent: this file needs a very short cache or `no-cache`, while the chunks it references have hashes in their names and can be cached long. Rollback = redeploy the old build.
- **Version manifest**: each remote build is uploaded to an immutable folder (`/checkout/4.12.0/`). A small manifest (a JSON file, or a service) says "checkout is on 4.12.0". The shell reads the manifest at startup and loads remotes dynamically.

The deploy flow with a manifest, step by step:

1. The checkout team's pipeline builds 4.13.0 and runs tests and contract tests.
2. It uploads to the immutable folder `/checkout/4.13.0/` on the CDN. No user sees it yet, because the manifest still points to 4.12.0.
3. Run E2E smoke tests by forcing the shell onto 4.13.0 (e.g. via a header or cookie that overrides the manifest).
4. Canary: the manifest serves 4.13.0 to a small share of users, the rest stay on 4.12.0.
5. Watch the error rate tagged `mf=checkout, version=4.13.0` (see [Error and real-user monitoring](#/frontend/senior/frontend-observability)).
6. If healthy, go to 100%; if not, **roll back by changing the manifest to 4.12.0**. No build, no waiting for a CDN purge of chunks, because the old build is still sitting on the CDN.

The diagram below shows the components and the path of a deploy.
:::

```mermaid
flowchart LR
    subgraph CI["Checkout team pipeline"]
        B["Build 4.13.0"] --> T["Unit and contract tests"]
    end
    T --> U["Upload to immutable folder /checkout/4.13.0/"]
    U --> CDN[("CDN: all versions kept")]
    T --> M["Update manifest: canary then 100 percent"]
    M --> MF[("Version manifest")]
    Shell["Shell in the browser"] -- "1. read at startup" --> MF
    Shell -- "2. load remoteEntry of chosen version" --> CDN
    Shell -- "3. report errors tagged mf and version" --> Mon["Monitoring"]
    Mon -- "error spike: revert manifest" --> M
```

```ts
// Shell: load remotes from a manifest at run time (Module Federation runtime API style)
type Manifest = Record<string, { url: string; version: string }>

async function loadRemoteModule<T>(remote: string, module: string): Promise<T> {
  const manifest: Manifest = await fetch('/mf-manifest.json', { cache: 'no-store' }).then((r) => r.json())
  const { url } = manifest[remote]

  await withTimeout(loadScript(url), 5000)              // inject <script src=".../remoteEntry.js">
  const container = (window as any)[remote]              // the container registers itself under its name
  await __webpack_init_sharing__('default')              // host registers its shared libs
  await container.init(__webpack_share_scopes__.default) // remote registers its shared libs
  const factory = await container.get(module)            // e.g. './CheckoutPage'
  return factory()
}
```

:::vi
Đoạn code trên dùng trực tiếp API cấp thấp của webpack 5 để minh họa từng bước. Trong thực tế, runtime Module Federation thế hệ mới (gói `@module-federation/enhanced`, hay được gọi là Module Federation 2.0) cung cấp sẵn hàm đăng ký remote và nạp module động, kèm manifest và plugin runtime; tên API cụ thể nên tra tài liệu đúng phiên bản bạn dùng.

Dù dùng cách nào, shell luôn bọc remote bằng error boundary và Suspense, để một remote hỏng chỉ làm hỏng vùng của nó:
:::
:::en
The code above uses webpack 5's low-level API directly to illustrate each step. In practice, the newer Module Federation runtime (the `@module-federation/enhanced` package, often called Module Federation 2.0) provides ready-made functions for registering remotes and loading modules dynamically, along with manifests and runtime plugins; check the docs for your exact version for the specific API names.

Whatever the mechanism, the shell always wraps remotes in an error boundary and Suspense, so a broken remote only breaks its own area:
:::

```tsx
// In the shell (host): load the remote lazily, isolate its failures
import { lazy, Suspense } from 'react'
import { ErrorBoundary } from 'react-error-boundary'

const CheckoutPage = lazy(() => import('checkout/CheckoutPage'))

export function CheckoutRoute() {
  return (
    <ErrorBoundary fallback={<p>Checkout is temporarily unavailable.</p>}>
      <Suspense fallback={<PageSkeleton />}>
        <CheckoutPage />
      </Suspense>
    </ErrorBoundary>
  )
}
```

:::vi
## 8. Những vấn đề phải giải quyết khi chạy thật

**Giao tiếp giữa các phần.** Giữ ở mức tối thiểu và qua **hợp đồng rõ ràng**: URL (nguồn sự thật tốt nhất, vì nó sống sót qua reload và chia sẻ được), props/attributes khi host render remote, hoặc custom event trên `window` cho thông báo kiểu "giỏ hàng đã thay đổi". Tránh chia sẻ một global store giữa các team: mỗi lần team A đổi hình dạng state, team B vỡ lúc chạy mà không có lỗi build nào báo trước. Đó đúng là coupling ẩn ta muốn tránh.

Có một chi tiết cơ chế với custom event: `dispatchEvent` chạy **đồng bộ** các listener ngay trong lời gọi, và nếu remote nghe sự kiện chưa tải xong thì nó lỡ mất sự kiện. Vì vậy với state cần đọc lại (số lượng giỏ hàng), bên phát nên đồng thời lưu giá trị hiện tại ở chỗ đọc được (URL, API, hoặc một hàm `getSnapshot` trong package hợp đồng), còn event chỉ là tín hiệu "có thay đổi".

**CSS cô lập.** CSS là toàn cục theo mặc định: một rule `.button {}` của team A áp lên nút của team B. Dùng CSS Modules (đổi tên class lúc build thành tên duy nhất), CSS-in-JS có prefix, hoặc Shadow DOM. Design token và component từ [design system](#/frontend/senior/design-system) giữ giao diện thống nhất.

**Routing.** Shell sở hữu routing cấp cao nhất (vùng nào ở path nào), mỗi micro-frontend sở hữu route con bên trong vùng của mình. Hai router cùng nghe `popstate` mà không thống nhất ai xử lý path nào sẽ dẫn tới render đôi hoặc vòng lặp điều hướng.

**Auth và dữ liệu chung.** Session thường dựa trên cookie cùng domain để mọi phần dùng chung; thông tin user lấy qua một API hoặc được shell truyền xuống.

**Hiệu năng.** Mỗi remote là thêm ít nhất một request cho `remoteEntry.js` rồi mới tới chunk, tức là một chuỗi request nối tiếp (waterfall). Biện pháp: preload `remoteEntry.js` của route kế tiếp khi rảnh, ngân sách hiệu năng cho cả trang, theo dõi Core Web Vitals gắn tag theo từng micro-frontend.

**Khả năng chịu lỗi.** Remote không tải được (CDN lỗi, deploy hỏng) không được làm trắng cả trang: error boundary, timeout khi tải script, fallback có nghĩa (link sang trang cũ, nút thử lại).

**Kiểm thử tích hợp.** Deploy độc lập nghĩa là tổ hợp phiên bản lúc chạy có thể chưa bao giờ được test cùng nhau. Cần contract test cho phần expose (props nhận vào, event phát ra) và smoke test E2E trên môi trường thật sau mỗi deploy.
:::
:::en
## 8. Problems you must solve in production

**Communication between parts.** Keep it minimal and behind **explicit contracts**: the URL (the best source of truth, since it survives reloads and can be shared), props/attributes when the host renders a remote, or custom events on `window` for notifications like "cart changed". Avoid a global store shared across teams: every time team A changes the state's shape, team B breaks at run time with no build error to warn anyone. That's exactly the hidden coupling you were trying to escape.

There's a mechanical detail with custom events: `dispatchEvent` runs listeners **synchronously** inside the call, and a remote that hasn't finished loading misses the event entirely. So for state that must be re-readable (the cart count), the publisher should also keep the current value somewhere readable (the URL, an API, or a `getSnapshot` function in the contracts package), and treat the event only as a "something changed" signal.

**CSS isolation.** CSS is global by default: team A's `.button {}` rule applies to team B's buttons. Use CSS Modules (class names rewritten to unique names at build time), prefixed CSS-in-JS, or Shadow DOM. Design tokens and components from the [design system](#/frontend/senior/design-system) keep the UI consistent.

**Routing.** The shell owns top-level routing (which area lives at which path); each micro-frontend owns the sub-routes inside its area. Two routers both listening to `popstate` without agreeing who handles which path leads to double renders or navigation loops.

**Auth and shared data.** Sessions are usually same-domain cookies so every part can use them; user info comes from an API or is passed down by the shell.

**Performance.** Each remote adds at least one request for `remoteEntry.js` before its chunks, i.e. a chain of sequential requests (a waterfall). Mitigations: preload the next route's `remoteEntry.js` when idle, a page-wide performance budget, Core Web Vitals tagged per micro-frontend.

**Fault tolerance.** A remote that fails to load (CDN issue, bad deploy) must not blank the page: error boundaries, a timeout on script loading, meaningful fallbacks (a link to the old page, a retry button).

**Integration testing.** Independent deploys mean the run-time combination of versions may never have been tested together. You need contract tests for what's exposed (props accepted, events emitted) and E2E smoke tests against the real environment after every deploy.
:::

```ts
// Minimal cross-micro-frontend messaging with a typed contract
// shared-contracts package (versioned, owned jointly)
export interface CartChangedDetail { itemCount: number }
export const CART_CHANGED = 'mf:cart-changed' as const

// checkout team: publish (listeners run synchronously inside dispatchEvent)
window.dispatchEvent(new CustomEvent<CartChangedDetail>(CART_CHANGED, { detail: { itemCount: 3 } }))

// header team: subscribe, and read the current value on mount so a late load misses nothing
renderBadge(await getCartCount())
window.addEventListener(CART_CHANGED, (e) => {
  const { itemCount } = (e as CustomEvent<CartChangedDetail>).detail
  renderBadge(itemCount)
})
```

:::vi
## 9. Monorepo: không phải đối lập với micro-frontends

Monorepo (nhiều package/app trong một repo) và micro-frontends giải quyết hai trục khác nhau: **nơi code sống** và **cách deploy**. Có thể có monorepo mà mỗi app vẫn deploy độc lập; cũng có thể có polyrepo mà vẫn là một frontend nguyên khối ghép từ npm package.

Lợi ích của monorepo:
- **Thay đổi nguyên tử (atomic change)**: sửa API của design system và mọi nơi dùng nó trong một PR, CI kiểm tra tất cả cùng lúc.
- **Một phiên bản dependency** cho cả repo, tránh mỗi app một bản React, giúp chính sách version ở phần 5 dễ thực thi.
- **Chia sẻ cấu hình** (tsconfig, ESLint, test) và tooling.
- **Hiển thị**: thấy được ai dùng code của mình.

Cái giá: nếu mỗi PR build và test cả repo, CI chậm dần theo số package. Các công cụ như **Nx, Turborepo** (kết hợp với workspace của pnpm, npm hoặc yarn) giải quyết bằng hai cơ chế:

**Tính phần bị ảnh hưởng (affected).**
1. Đọc `package.json` của từng package để dựng **đồ thị phụ thuộc** (package nào import package nào).
2. So sánh với nhánh gốc để lấy danh sách file đổi, ánh xạ file sang package chứa nó.
3. Đi ngược đồ thị: package bị đổi, cộng mọi package phụ thuộc (trực tiếp hoặc gián tiếp) vào nó.
4. Chỉ chạy build/test/lint cho tập đó.

**Cache task theo hash nội dung.**
1. Trước khi chạy một task, công cụ tính **hash** từ: nội dung các file đầu vào của package, hash của các package nó phụ thuộc, cấu hình task, các biến môi trường được khai báo.
2. Tra hash trong cache cục bộ, rồi cache từ xa (remote cache dùng chung giữa máy dev và CI).
3. Trúng cache: khôi phục thư mục output (ví dụ `dist/`) và log, bỏ qua việc chạy. Trượt: chạy thật rồi lưu kết quả theo hash.

Vì hash của một package bao gồm hash của dependency, đổi `packages/ui` làm thay đổi hash của mọi app dùng nó, nên chúng chạy lại; app không liên quan trúng cache. Đó là lý do khai báo `outputs` và biến môi trường đúng là bắt buộc: thiếu một biến môi trường trong hash nghĩa là cache có thể trả về bản build cho môi trường khác.

Ví dụ: repo có `ui`, `utils`, `app-checkout` (dùng `ui`), `app-search` (dùng `ui` và `utils`). PR chỉ sửa `utils`:

| Package | Đổi trực tiếp? | Phụ thuộc vào thứ bị đổi? | Kết quả |
|---|---|---|---|
| `utils` | có | | chạy lại |
| `ui` | không | không | trúng cache |
| `app-search` | không | có (`utils`) | chạy lại, deploy lại |
| `app-checkout` | không | không | trúng cache, **không deploy** |

Sơ đồ đồ thị phụ thuộc của ví dụ:
:::
:::en
## 9. Monorepos: not the opposite of micro-frontends

Monorepos (many packages/apps in one repo) and micro-frontends address two different axes: **where code lives** and **how it deploys**. You can have a monorepo where each app still deploys independently, or a polyrepo that's still a monolithic frontend assembled from npm packages.

Benefits of a monorepo:
- **Atomic changes**: change the design system's API and every caller in one PR, with CI checking everything together.
- **One version of each dependency** across the repo, avoiding one React per app and making the version policy from section 5 easy to enforce.
- **Shared config** (tsconfig, ESLint, tests) and tooling.
- **Visibility**: you can see who uses your code.

The price: if every PR builds and tests the whole repo, CI slows down as packages grow. Tools like **Nx and Turborepo** (on top of pnpm, npm or yarn workspaces) solve this with two mechanisms:

**Affected detection.**
1. Read each package's `package.json` to build a **dependency graph** (which package imports which).
2. Diff against the base branch to get changed files, and map each file to its package.
3. Walk the graph backwards: the changed packages plus every package depending on them, directly or transitively.
4. Run build/test/lint only for that set.

**Content-hash task caching.**
1. Before running a task, the tool computes a **hash** from the package's input files, the hashes of the packages it depends on, the task config, and declared environment variables.
2. Look the hash up in the local cache, then the remote cache (shared between developer machines and CI).
3. Hit: restore the output folder (e.g. `dist/`) and logs, skip the work. Miss: run it for real and store the result under that hash.

Because a package's hash includes its dependencies' hashes, changing `packages/ui` changes the hash of every app using it, so they rerun; unrelated apps hit the cache. That's why declaring `outputs` and environment variables correctly is mandatory: an environment variable missing from the hash means the cache may hand back a build made for a different environment.

Example: a repo with `ui`, `utils`, `app-checkout` (uses `ui`), `app-search` (uses `ui` and `utils`). A PR changes only `utils`:

| Package | Changed directly? | Depends on something changed? | Result |
|---|---|---|---|
| `utils` | yes | | reruns |
| `ui` | no | no | cache hit |
| `app-search` | no | yes (`utils`) | reruns, redeploys |
| `app-checkout` | no | no | cache hit, **no deploy** |

The dependency graph for this example:
:::

```mermaid
flowchart BT
    U["utils (changed)"]:::changed
    UI["ui"]
    S["app-search (affected)"]:::changed
    C["app-checkout (cache hit)"]
    U --> S
    UI --> S
    UI --> C
    classDef changed fill:#fde2e1,stroke:#c0392b
```

```json
// turbo.json: tasks depend on their dependencies' builds and are cached
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"], "env": ["API_URL"] },
    "test": { "dependsOn": ["^build"] },
    "lint": {}
  }
}
```

:::vi
Với ví dụ trên, `"dependsOn": ["^build"]` nghĩa là "trước khi build package này, build mọi package nó phụ thuộc" (dấu `^` chỉ dependency). Kết hợp với affected, mỗi app trong monorepo có pipeline deploy riêng chỉ kích hoạt khi app đó hoặc dependency của nó thay đổi. Chi tiết thao tác xem [Monorepo](#/fullstack/middle/monorepo). Ngoài tooling, monorepo cần CODEOWNERS để mỗi thư mục có chủ duyệt PR, và quy tắc ranh giới (ví dụ app không được import nội bộ của app khác) được lint ép buộc.
:::
:::en
In the config above, `"dependsOn": ["^build"]` means "before building this package, build every package it depends on" (the `^` refers to dependencies). Combined with affected detection, each app in the monorepo gets its own deploy pipeline that only triggers when that app or one of its dependencies changes. For hands-on details see [Monorepo](#/fullstack/middle/monorepo). Beyond tooling, a monorepo needs CODEOWNERS so every folder has an owner approving PRs, and boundary rules (e.g. an app may not import another app's internals) enforced by lint.
:::

:::vi
## 10. Khung quyết định

Micro-frontends **đáng cân nhắc** khi:
- Nhiều team cùng làm một sản phẩm và việc phối hợp release là nút thắt **đo được** (thời gian chờ release, số lần pipeline chung bị chặn).
- Các vùng nghiệp vụ tách biệt rõ, ít chia sẻ state.
- Cần chuyển dần từ framework cũ sang framework mới (strangler pattern: phần mới viết bằng công nghệ mới, phần cũ thay dần). Xem [Chuyển đổi hệ thống legacy](#/frontend/lead/legacy-migration).
- Tổ chức có năng lực platform để duy trì shell, manifest, tooling, design system và chính sách version.

**Không nên** khi: team nhỏ, sản phẩm còn đang tìm hướng (ranh giới domain thay đổi liên tục, mà đổi ranh giới lúc chạy đắt hơn nhiều so với đổi ranh giới module), hoặc vấn đề thực chất là chất lượng code. Khi đó modular monolith trong monorepo, có ranh giới rõ, là lựa chọn tốt hơn.

Lộ trình an toàn, mỗi bước chỉ làm khi bước trước không còn đủ:
1. **Modular monolith**: một app, thư mục theo domain, lint chặn import chéo.
2. **Monorepo với package và ownership rõ**: mỗi domain là package, CODEOWNERS, affected build.
3. **Tách deploy** cho vùng thật sự cần, bắt đầu từ vùng ít phụ thuộc nhất, dùng cách tích hợp đơn giản nhất đáp ứng được (link giữa app riêng trước, Module Federation sau).
:::
:::en
## 10. Decision framework

Micro-frontends are **worth considering** when:
- Several teams work on one product and release coordination is a **measurable** bottleneck (release wait time, how often the shared pipeline is blocked).
- Business areas are clearly separated with little shared state.
- You need to move gradually from an old framework to a new one (the strangler pattern: new parts use the new stack, old parts are replaced over time). See [Migrating legacy systems](#/frontend/lead/legacy-migration).
- The organization has the platform capacity to maintain the shell, manifest, tooling, design system and version policy.

**Avoid** them when the team is small, the product is still finding its shape (domain boundaries keep moving, and moving a run-time boundary costs far more than moving a module boundary), or the real problem is code quality. Then a modular monolith in a monorepo with clear boundaries is the better choice.

A safe path, taking each step only when the previous one stops being enough:
1. **Modular monolith**: one app, folders by domain, lint blocking cross-imports.
2. **Monorepo with clear packages and ownership**: each domain a package, CODEOWNERS, affected builds.
3. **Split deploys** for the areas that genuinely need it, starting with the least coupled one, using the simplest integration that works (separate linked apps first, Module Federation later).
:::

:::vi
## 11. Lỗi hay gặp

- **Chia quá nhỏ**: mỗi widget một micro-frontend, khiến chi phí tích hợp (request, version, test) vượt lợi ích.
- **Chia theo kỹ thuật** thay vì theo domain.
- **Không thống nhất dependency dùng chung**: trang tải ba bản React, bundle phình to, hook lỗi "Invalid hook call".
- **Quên ranh giới bất đồng bộ** khi dùng shared module, dẫn tới lỗi "Shared module is not available for eager consumption".
- **Cache sai `remoteEntry.js`**: đặt cache dài cho file có URL cố định, người dùng kẹt ở bản cũ trỏ tới chunk đã bị xóa.
- **Global store dùng chung giữa các team**: coupling ẩn, deploy độc lập trên danh nghĩa.
- **Bỏ qua UX tổng thể**: mỗi phần một kiểu loading, một kiểu lỗi, focus và điều hướng bàn phím rối giữa các vùng.
- **Không có fallback và không gắn tag** tên, version micro-frontend vào log lỗi, nên không biết team nào gây lỗi.
:::
:::en
## 11. Common mistakes

- **Splitting too fine**: one micro-frontend per widget, so integration costs (requests, versions, tests) exceed the benefits.
- **Splitting by technology** rather than by domain.
- **No agreement on shared dependencies**: the page loads three Reacts, bundles bloat, and hooks fail with "Invalid hook call".
- **Forgetting the async boundary** with shared modules, leading to "Shared module is not available for eager consumption".
- **Caching `remoteEntry.js` wrong**: a long cache on a fixed-URL file leaves users stuck on an old version that points to deleted chunks.
- **A global store shared across teams**: hidden coupling, independent deploys in name only.
- **Ignoring the overall UX**: each part with its own loading and error style, focus and keyboard navigation broken between areas.
- **No fallbacks and no tagging** of errors with the micro-frontend name and version, so nobody knows which team caused them.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Khi nào bạn khuyên dùng micro-frontends, khi nào không? / When would you recommend micro-frontends, and when not?</summary>

:::vi
Micro-frontends giải quyết vấn đề tổ chức: nhiều team cần deploy độc lập và phối hợp release đang là nút thắt đo được. Tôi khuyên dùng khi có nhiều team, domain tách biệt rõ, và có người duy trì shell, manifest cùng chính sách version. Nó cũng hữu ích khi chuyển dần từ framework cũ theo strangler pattern. Tôi không khuyên dùng cho team nhỏ, sản phẩm còn đổi ranh giới domain liên tục, hoặc khi vấn đề chỉ là code rối, vì cái giá là phức tạp vận hành, lỗi lệch version lúc chạy, khó giữ UX đồng nhất. Lúc đó modular monolith trong monorepo với ranh giới rõ là đủ, và tôi chỉ tách deploy khi bước đó không còn đáp ứng được.
:::
:::en
Micro-frontends solve an organizational problem: many teams need independent deploys and release coordination is a measurable bottleneck. I recommend them when there are many teams, clearly separated domains, and someone to maintain the shell, the manifest and a version policy. They also help with gradual migration off an old framework via the strangler pattern. I don't recommend them for small teams, products whose domain boundaries keep moving, or when the problem is just messy code, because the cost is operational complexity, run-time version mismatches and a harder-to-keep-consistent UX. A modular monolith in a monorepo with clear boundaries is enough then, and I'd only split deploys once that stops working.
:::

</details>

<details>
<summary>Q2. Giải thích Module Federation hoạt động thế nào lúc chạy. / Explain how Module Federation works at run time.</summary>

:::vi
Mỗi remote build ra một container entry, thường là `remoteEntry.js`, có hai hàm `init` và `get`. Khi host import một module của remote, runtime đăng ký các thư viện shared của host vào share scope, tải `remoteEntry.js`, gọi `init(shareScope)` để remote đăng ký thư viện shared của nó, rồi gọi `get('./Module')` để nhận factory. Khi code remote import React, nó hỏi share scope; với singleton, runtime chọn bản cao nhất đã đăng ký và kiểm tra `requiredVersion`, lệch thì cảnh báo hoặc ném lỗi nếu bật `strictVersion`. Vì share scope phải được khởi tạo trước khi dùng thư viện shared, app cần ranh giới bất đồng bộ như `import('./bootstrap')`. Điểm yếu là hợp đồng chỉ được kiểm tra lúc chạy, và bản được chọn có thể phụ thuộc thứ tự nạp remote.
:::
:::en
Each remote builds a container entry, usually `remoteEntry.js`, exposing `init` and `get`. When the host imports a remote module, the runtime registers the host's shared libraries in the share scope, loads `remoteEntry.js`, calls `init(shareScope)` so the remote registers its shared libraries, then calls `get('./Module')` to get a factory. When remote code imports React, it asks the share scope; for singletons the runtime picks the highest registered version and checks `requiredVersion`, warning on mismatch or throwing if `strictVersion` is on. Because the share scope must be initialized before shared libraries are used, apps need an async boundary like `import('./bootstrap')`. The weakness is that the contract is only checked at run time, and the chosen version can depend on the order remotes were loaded.
:::

</details>

<details>
<summary>Q3. So sánh Module Federation, import map, iframe và tích hợp build-time. / Compare Module Federation, import maps, iframes and build-time integration.</summary>

:::vi
Build-time là đưa mỗi phần thành npm package rồi shell build lại: đơn giản, bundle tối ưu, type-safe, nhưng không deploy độc lập được. iframe cô lập hoàn toàn cả CSS, JS và lỗi, nhưng khó responsive, khó deep link, khó accessibility và giao tiếp phải qua `postMessage`. Import map dùng ESM gốc của trình duyệt để ánh xạ tên module sang URL, không cần runtime riêng nhưng không có thương lượng version. Module Federation tải code remote lúc chạy và thương lượng dependency qua share scope, nên deploy độc lập mà vẫn chia sẻ được một bản React; đổi lại có lỗi lệch version lúc chạy và khó debug hơn.
:::
:::en
Build-time means each part is an npm package and the shell rebuilds: simple, optimized, type-safe, but no independent deploys. iframes give full isolation of CSS, JS and failures, but sizing, deep linking and accessibility are hard and communication goes through `postMessage`. Import maps use native browser ESM to map module names to URLs, with no custom runtime but no version negotiation either. Module Federation loads remote code at run time and negotiates dependencies through the share scope, so you get independent deploys while still sharing one React; the price is run-time version mismatches and harder debugging.
:::

</details>

<details>
<summary>Q4. Các micro-frontend giao tiếp với nhau thế nào? / How do micro-frontends communicate?</summary>

:::vi
Càng ít càng tốt và qua hợp đồng rõ ràng. Ưu tiên URL làm nguồn sự thật vì nó sống sót qua reload và chia sẻ được. Khi host render remote thì truyền props hoặc attributes. Với thông báo kiểu "giỏ hàng thay đổi" thì dùng custom event có type định nghĩa trong một package hợp đồng có version. Vì listener chạy đồng bộ lúc dispatch và remote tải muộn sẽ lỡ sự kiện, giá trị hiện tại phải đọc lại được qua API hoặc hàm snapshot; event chỉ là tín hiệu. Tôi tránh global store dùng chung vì nó tạo coupling ẩn và phá vỡ deploy độc lập.
:::
:::en
As little as possible, through explicit contracts. I prefer the URL as the source of truth because it survives reloads and can be shared. When the host renders a remote, it passes props or attributes. For notifications like "cart changed", I use custom events typed in a versioned contracts package. Since listeners run synchronously at dispatch and a late-loading remote misses the event, the current value must be re-readable through an API or a snapshot function; the event is just a signal. I avoid a shared global store because it creates hidden coupling and breaks independent deploys.
:::

</details>

<details>
<summary>Q5. Một remote vừa deploy bị lỗi làm trang chủ trắng xóa. Bạn thiết kế thế nào để chuyện này không lặp lại? / A freshly deployed remote blanked the home page. How do you design so this doesn't recur?</summary>

:::vi
Thứ nhất, cô lập lỗi: mỗi remote bọc trong error boundary có fallback, và việc tải `remoteEntry.js` có timeout, lỗi thì hiện fallback thay vì vỡ cả trang. Thứ hai, rollback nhanh và độc lập: mỗi bản build nằm trong thư mục bất biến trên CDN, shell đọc manifest phiên bản, rollback chỉ là sửa manifest, không build lại. Thứ ba, chặn trước: contract test cho phần expose, smoke test E2E bằng cách ép shell dùng bản mới trước khi mở cho người dùng, rồi canary cho một phần nhỏ. Cuối cùng, gắn tên và version remote vào log lỗi để cảnh báo tự động theo từng remote và biết ngay team nào cần xử lý.
:::
:::en
First, isolate failures: every remote is wrapped in an error boundary with a fallback, and loading `remoteEntry.js` has a timeout, so a failure shows the fallback instead of breaking the page. Second, fast independent rollback: every build sits in an immutable folder on the CDN and the shell reads a version manifest, so rollback is a manifest change with no rebuild. Third, prevention: contract tests for what's exposed, E2E smoke tests that force the shell onto the new version before users see it, then a canary to a small share of users. Finally, tag errors with the remote's name and version so alerts fire per remote and we immediately know which team needs to act.
:::

</details>

<details>
<summary>Q6. Monorepo có nghĩa là không deploy độc lập được? / Does a monorepo mean you can't deploy independently?</summary>

:::vi
Không. Monorepo nói về nơi code sống, deploy độc lập nói về pipeline. Công cụ như Nx hay Turborepo dựng đồ thị phụ thuộc giữa các package, so với nhánh gốc để tìm package bị đổi và mọi package phụ thuộc vào chúng, rồi chỉ build, test, deploy tập đó. Kết quả task được cache theo hash của file đầu vào, hash dependency và biến môi trường, nên app không liên quan trúng cache và không deploy. Monorepo còn giúp thay đổi nguyên tử, ví dụ sửa API của design system và mọi nơi dùng nó trong một PR, và giữ một phiên bản dependency thống nhất.
:::
:::en
No. A monorepo is about where code lives; independent deploys are about pipelines. Tools like Nx or Turborepo build a dependency graph of packages, diff against the base branch to find changed packages plus everything depending on them, and build, test and deploy only that set. Task results are cached by a hash of input files, dependency hashes and environment variables, so unrelated apps hit the cache and don't deploy. A monorepo also enables atomic changes, like changing the design system's API and all callers in one PR, and keeps a single version of each dependency.
:::

</details>

:::vi
## 13. Tóm tắt

- Micro-frontends giải quyết vấn đề tổ chức (deploy độc lập nhiều team), không phải vấn đề code. Chia theo domain, ưu tiên chia dọc theo route.
- Module Federation nối host và remote lúc chạy qua container (`init`, `get`) và share scope; hợp đồng chỉ được kiểm tra lúc chạy.
- Với singleton, runtime chọn bản cao nhất đã đăng ký khi dùng lần đầu; thứ tự nạp ảnh hưởng kết quả, nên cần chính sách version và cân nhắc `strictVersion`.
- Deploy độc lập thật sự cần manifest phiên bản và thư mục bất biến trên CDN: canary và rollback chỉ là sửa manifest.
- Phải giải quyết: giao tiếp tối thiểu qua hợp đồng, CSS cô lập, error boundary, timeout, gắn tag lỗi theo remote, test tích hợp.
- Monorepo là trục khác: affected build và cache theo hash giúp mỗi app vẫn deploy độc lập.
- Lộ trình an toàn: modular monolith, rồi monorepo, rồi tách deploy cho vùng thật sự cần.
:::
:::en
## 13. Summary

- Micro-frontends solve an organizational problem (independent deploys for many teams), not a code problem. Split by domain, preferably vertically by route.
- Module Federation wires host and remote together at run time through containers (`init`, `get`) and a share scope; the contract is only checked at run time.
- For singletons, the runtime picks the highest registered version at first use; load order affects the outcome, so you need a version policy and should consider `strictVersion`.
- Truly independent deploys need a version manifest and immutable CDN folders: canary and rollback are just manifest changes.
- You must handle minimal contract-based communication, CSS isolation, error boundaries, timeouts, per-remote error tagging and integration tests.
- Monorepos are a different axis: affected builds and hash-based caching keep each app independently deployable.
- A safe path: modular monolith, then monorepo, then independent deploys only where truly needed.
:::
