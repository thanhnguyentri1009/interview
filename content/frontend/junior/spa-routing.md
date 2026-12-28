---
title_vi: Routing trong SPA (React Router)
title_en: SPA routing (React Router)
summary_vi: Single Page Application đổi trang mà không tải lại trình duyệt. Bài này mổ xẻ từng bước chuyện gì xảy ra khi bấm một link, History API và history stack hoạt động ra sao, vì sao reload lại bị 404 và server phải làm gì, React Router match URL với cây route thế nào, loader chạy lúc nào, cùng protected route, state trên URL và lazy load.
summary_en: A Single Page Application changes pages without a full browser reload. This article walks step by step through what happens when you click a link, how the History API and the history stack work, why reloading can give a 404 and what the server must do, how React Router matches a URL against the route tree, when loaders run, plus protected routes, URL state and lazy loading.
tags: react, routing, spa, react-router, interview
---

:::vi
## 1. Vấn đề: SPA vẫn cần URL

Trong website truyền thống (**MPA, multi-page application**), mỗi lần bấm link trình duyệt làm một **navigation thật**: gửi request mới, nhận về một trang HTML mới, hủy toàn bộ trang cũ (DOM, biến JS, state), rồi parse và vẽ lại từ đầu. Mọi thứ trong bộ nhớ của trang cũ mất sạch.

**SPA (Single Page Application)** chỉ tải một trang HTML ban đầu cùng bundle JavaScript. Sau đó, khi người dùng "chuyển trang", JavaScript tự thay phần giao diện cần đổi. Trang không bị hủy, nên:

- Chuyển trang nhanh: không tải lại CSS, JS, không parse lại HTML.
- Giữ được state: giỏ hàng, nhạc đang phát, dữ liệu đã cache vẫn còn.
- Làm được hiệu ứng chuyển cảnh, giữ header và sidebar đứng yên.

Nhưng nếu giao diện đổi mà URL không đổi, ta mất những thứ người dùng coi là hiển nhiên của web:

- Không chia sẻ được link tới một trang cụ thể (`/products/42`).
- Nút Back/Forward không quay về "trang" trước đó.
- Reload là về trang chủ.
- Không bookmark được, công cụ tìm kiếm khó index.

**Client-side routing** giải quyết bằng cách coi **URL là nguồn sự thật (source of truth)** cho việc đang hiển thị trang nào: URL đổi thì giao diện đổi theo, và mọi thay đổi trang đều đi qua URL, mà **không** làm navigation thật. Phần còn lại của bài giải thích trình duyệt cho phép làm điều đó bằng cơ chế gì, và router như React Router xây trên cơ chế đó ra sao.
:::
:::en
## 1. The problem: SPAs still need URLs

On a traditional website (an **MPA, multi-page application**), every link click triggers a **real navigation**: the browser sends a new request, receives a new HTML page, destroys the old page entirely (DOM, JS variables, state), then parses and paints from scratch. Everything in the old page's memory is gone.

A **SPA (Single Page Application)** loads one HTML page plus a JavaScript bundle up front. After that, when the user "changes page", JavaScript swaps the parts of the UI that need to change. The page is never destroyed, so:

- Navigation is fast: no reloading CSS and JS, no re-parsing HTML.
- State survives: the cart, the music player, cached data all stay.
- Transitions are possible, and the header and sidebar stay put.

But if the UI changes while the URL doesn't, we lose things users take for granted on the web:

- You can't share a link to a specific page (`/products/42`).
- Back/Forward don't return to the previous "page".
- Reloading takes you to the home page.
- No bookmarks, and search engines struggle to index it.

**Client-side routing** fixes this by treating **the URL as the source of truth** for which page is shown: when the URL changes the UI follows, and every page change goes through the URL, **without** a real navigation. The rest of this article explains which browser mechanism makes that possible, and how a router like React Router is built on top of it.
:::

:::vi
## 2. MPA và SPA: một lần bấm link, từng bước

So sánh từng bước giúp thấy rõ router thực sự "tiết kiệm" được gì.

**MPA, bấm `<a href="/products/42">`:**
1. Trình duyệt bắt sự kiện click, thấy đây là link, bắt đầu navigation.
2. Gửi `GET /products/42` lên server (có thể kèm DNS, TCP, TLS nếu chưa có kết nối).
3. Server render HTML cho trang sản phẩm và trả về.
4. Trình duyệt **unload** trang cũ: chạy `pagehide`, hủy DOM và toàn bộ heap JS.
5. Parse HTML mới, tải CSS và JS (thường từ HTTP cache), chạy lại script, vẽ trang.
6. Thêm một mục mới vào lịch sử phiên (session history).

**SPA, bấm `<Link to="/products/42">`:**
1. Listener click của router chạy trước hành vi mặc định của trình duyệt.
2. Router gọi `event.preventDefault()`: trình duyệt **không** làm navigation.
3. Router gọi `history.pushState(state, '', '/products/42')`: thanh địa chỉ đổi, lịch sử có thêm một mục, **không có request nào**.
4. Router cập nhật state nội bộ của nó (location hiện tại), khiến React render lại.
5. Router match URL mới với cây route, render các component tương ứng. Nếu trang cần dữ liệu, component (hoặc loader) gọi API, thường chỉ là một request JSON nhỏ.

Bước 4 và 5 của MPA (hủy trang và dựng lại từ đầu) biến mất hoàn toàn. Đó là toàn bộ lợi ích của SPA, và cũng là nguồn gốc của nhiều vấn đề: vì trang không bao giờ bị hủy, những gì trình duyệt từng làm hộ (cuộn lên đầu trang, đặt focus, đọc tiêu đề trang mới cho trình đọc màn hình, hiện thanh tiến trình tải) giờ router hoặc bạn phải tự làm.

Sơ đồ dưới đây đặt hai luồng cạnh nhau.
:::
:::en
## 2. MPA vs SPA: one link click, step by step

Comparing the steps shows exactly what a router "saves".

**MPA, clicking `<a href="/products/42">`:**
1. The browser catches the click, sees a link, and starts a navigation.
2. It sends `GET /products/42` to the server (plus DNS, TCP and TLS if there's no open connection).
3. The server renders HTML for the product page and returns it.
4. The browser **unloads** the old page: fires `pagehide`, destroys the DOM and the whole JS heap.
5. It parses the new HTML, loads CSS and JS (often from the HTTP cache), re-runs scripts and paints.
6. A new entry is added to the session history.

**SPA, clicking `<Link to="/products/42">`:**
1. The router's click listener runs before the browser's default action.
2. The router calls `event.preventDefault()`: the browser does **not** navigate.
3. The router calls `history.pushState(state, '', '/products/42')`: the address bar changes, history gains an entry, **no request is made**.
4. The router updates its internal state (the current location), which makes React re-render.
5. The router matches the new URL against the route tree and renders the matching components. If the page needs data, a component (or loader) calls the API, usually a small JSON request.

Steps 4 and 5 of the MPA flow (destroying the page and rebuilding from scratch) disappear entirely. That's the whole benefit of a SPA, and also the source of many problems: since the page is never destroyed, things the browser used to do for you (scrolling to the top, resetting focus, announcing the new page title to screen readers, showing a loading indicator) are now the router's job, or yours.

The diagram below puts both flows side by side.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant R as Router (JS)
    participant S as Server
    Note over U,S: MPA - real navigation
    U->>B: click a href
    B->>S: GET /products/42
    S-->>B: new HTML page
    B->>B: unload old page, parse, run scripts, paint
    Note over U,S: SPA - client-side navigation
    U->>R: click Link
    R->>R: preventDefault
    R->>B: history.pushState to /products/42
    R->>R: match routes, re-render React tree
    R->>S: GET /api/products/42 (JSON only)
    S-->>R: product data
```

:::vi
## 3. History API: history stack và ba công cụ chính

Mỗi tab có một **session history**: danh sách các mục (entry) mà Back/Forward đi qua, kèm một con trỏ chỉ mục hiện tại. Mỗi entry lưu URL, một **state object** tùy ý, và vị trí cuộn. History API cho JavaScript thao tác danh sách này **mà không làm navigation**:

**`history.pushState(state, unused, url)`**
1. Kiểm tra `url` có **cùng origin** với trang hiện tại không. Khác origin thì ném `SecurityError`: bạn không thể giả URL của trang khác.
2. Sao chép `state` bằng structured clone (nên chỉ chứa dữ liệu thuần: object, array, chuỗi, số; không chứa hàm hay DOM node). Trình duyệt có giới hạn kích thước, nên đừng nhét dữ liệu lớn.
3. **Xóa mọi entry phía trước con trỏ** (lịch sử "Forward"), thêm entry mới, dời con trỏ sang đó.
4. Đổi thanh địa chỉ. Không gửi request, không bắn sự kiện nào.

**`history.replaceState(state, unused, url)`**: giống trên nhưng **ghi đè** entry hiện tại thay vì thêm mới. Back sẽ không quay về URL cũ nữa.

**Sự kiện `popstate`**: bắn khi người dùng (hoặc code gọi `history.back()`, `history.go(n)`) di chuyển con trỏ giữa hai entry **thuộc cùng một document**. `event.state` là state của entry vừa tới. Điểm hay bị hỏi: **`pushState` và `replaceState` không bắn `popstate`**. Vì vậy router phải tự render lại sau khi tự gọi `pushState`, và chỉ dựa vào `popstate` cho Back/Forward.

Ví dụ, theo dõi history stack qua từng hành động (`*` là con trỏ):

| Bước | Hành động | History stack sau bước | Có `popstate`? |
|---|---|---|---|
| 1 | Mở `/` | `[/*]` | Không |
| 2 | Bấm link tới `/products` (pushState) | `[/, /products*]` | Không |
| 3 | Bấm link tới `/products/42` (pushState) | `[/, /products, /products/42*]` | Không |
| 4 | Bấm Back | `[/, /products*, /products/42]` | Có, router render `/products` |
| 5 | Bấm link tới `/cart` (pushState) | `[/, /products, /cart*]` | Không; `/products/42` bị xóa khỏi Forward |
| 6 | Redirect `/cart` sang `/login` (replaceState) | `[/, /products, /login*]` | Không |
| 7 | Bấm Back | `[/, /products*, /login]` | Có |

Bước 5 giải thích vì sao sau khi Back rồi đi trang khác thì nút Forward bị tắt. Bước 6 giải thích vì sao redirect nên dùng `replace`: nếu dùng push, stack sẽ là `[..., /cart, /login]`, bấm Back từ login về `/cart`, `/cart` lại redirect về login, người dùng bị kẹt.

Router còn tận dụng state object: React Router lưu kèm mỗi entry một **key** duy nhất (dùng để nhớ vị trí cuộn, phân biệt hai lần vào cùng một URL) và state bạn truyền qua `navigate(to, { state })`. Vì state gắn với entry, nó **sống qua reload** nhưng **không** đi theo khi copy link. Đừng để dữ liệu quan trọng chỉ nằm trong đó.
:::
:::en
## 3. The History API: the history stack and three main tools

Each tab has a **session history**: a list of entries that Back/Forward walk through, plus a pointer to the current entry. Each entry stores a URL, an arbitrary **state object**, and the scroll position. The History API lets JavaScript manipulate this list **without navigating**:

**`history.pushState(state, unused, url)`**
1. Checks that `url` has the **same origin** as the current page. A different origin throws a `SecurityError`: you can't fake another site's URL.
2. Copies `state` using structured clone (so it should only contain plain data: objects, arrays, strings, numbers; no functions or DOM nodes). Browsers impose a size limit, so don't stuff large data into it.
3. **Discards every entry after the pointer** (the "Forward" history), appends the new entry and moves the pointer to it.
4. Updates the address bar. No request, no event.

**`history.replaceState(state, unused, url)`**: the same, but it **overwrites** the current entry instead of adding one. Back no longer returns to the old URL.

**The `popstate` event**: fires when the user (or code calling `history.back()` or `history.go(n)`) moves the pointer between two entries **of the same document**. `event.state` is the state of the entry just reached. A frequently asked detail: **`pushState` and `replaceState` do not fire `popstate`**. So the router must re-render itself after calling `pushState`, and only relies on `popstate` for Back/Forward.

For example, track the history stack through each action (`*` is the pointer):

| Step | Action | History stack after | `popstate`? |
|---|---|---|---|
| 1 | Open `/` | `[/*]` | No |
| 2 | Click a link to `/products` (pushState) | `[/, /products*]` | No |
| 3 | Click a link to `/products/42` (pushState) | `[/, /products, /products/42*]` | No |
| 4 | Press Back | `[/, /products*, /products/42]` | Yes, the router renders `/products` |
| 5 | Click a link to `/cart` (pushState) | `[/, /products, /cart*]` | No; `/products/42` is dropped from Forward |
| 6 | Redirect `/cart` to `/login` (replaceState) | `[/, /products, /login*]` | No |
| 7 | Press Back | `[/, /products*, /login]` | Yes |

Step 5 explains why Forward is disabled after you go Back and then visit another page. Step 6 explains why redirects should use `replace`: with push the stack would be `[..., /cart, /login]`, Back from login returns to `/cart`, which redirects to login again, and the user is stuck.

Routers also use the state object: React Router stores a unique **key** with each entry (used to remember scroll positions and to tell apart two visits to the same URL) along with any state you pass via `navigate(to, { state })`. Because state is tied to the entry, it **survives a reload** but does **not** travel with a copied link. Never keep important data only there.
:::

```js
// A toy router to show the mechanism (don't use in production)
const routes = { '/': renderHome, '/about': renderAbout }

function navigate(path, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', path)
  else history.pushState({}, '', path) // change the URL, no request, no popstate
  render()                             // so we must render ourselves
}

function render() {
  const view = routes[location.pathname] ?? renderNotFound
  view(document.getElementById('app'))
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]')
  if (!a) return
  // let the browser handle new-tab / download / modified clicks
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault() // stop the real navigation
  navigate(a.getAttribute('href'))
})

window.addEventListener('popstate', render) // Back / Forward only
render()
```

:::vi
## 4. Hash routing: cách cũ vẫn còn chỗ dùng

Trước khi History API phổ biến, SPA dùng **hash routing**: URL dạng `https://site.com/#/products/42`. Cơ chế dựa trên ba sự thật về **fragment** (phần sau `#`):

1. Fragment **không bao giờ được gửi lên server**. Request luôn là `GET /`, dù fragment là gì.
2. Đổi fragment (`location.hash = '#/cart'`) chỉ là navigation trong cùng document: không tải lại trang, nhưng **vẫn tạo entry lịch sử mới**, nên Back/Forward hoạt động.
3. Trình duyệt bắn sự kiện `hashchange` mỗi khi fragment đổi.

Router chỉ cần nghe `hashchange`, đọc `location.hash` và render. Vì server chỉ thấy `/`, mọi deep link và reload đều trả về `index.html`, **không cần cấu hình server**. Đó là lý do hash routing vẫn hợp với hosting tĩnh không cho rewrite, app nhúng trong file local, hay tài liệu nội bộ. Chính trang kiến thức này dùng hash routing: `#/frontend/junior/...`.

Cái giá phải trả:
- URL kém đẹp, và `#` không còn dùng được cho mục đích gốc là nhảy tới một anchor trong trang.
- Server không biết người dùng vào trang nào, nên không thể render sẵn HTML theo URL (SSR) hay trả meta tag khác nhau cho từng trang khi chia sẻ link lên mạng xã hội.
- SEO kém hơn vì phần quan trọng của URL nằm trong fragment.

Trong React Router, đổi `createBrowserRouter` thành `createHashRouter` là chuyển sang hash routing; phần còn lại của code giữ nguyên.
:::
:::en
## 4. Hash routing: the old way still has its place

Before the History API was widespread, SPAs used **hash routing**: URLs like `https://site.com/#/products/42`. It relies on three facts about the **fragment** (the part after `#`):

1. The fragment is **never sent to the server**. The request is always `GET /`, whatever the fragment.
2. Changing the fragment (`location.hash = '#/cart'`) is a same-document navigation: no reload, but it **still creates a new history entry**, so Back/Forward work.
3. The browser fires a `hashchange` event whenever the fragment changes.

The router just listens for `hashchange`, reads `location.hash` and renders. Since the server only ever sees `/`, every deep link and reload returns `index.html`, with **no server configuration**. That's why hash routing still suits static hosting without rewrites, apps opened from local files, or internal docs. This knowledge hub itself uses hash routing: `#/frontend/junior/...`.

The price:
- Uglier URLs, and `#` can no longer serve its original purpose of jumping to an anchor on the page.
- The server doesn't know which page the user wants, so it can't pre-render HTML per URL (SSR) or return different meta tags per page when a link is shared on social media.
- Worse SEO, since the meaningful part of the URL lives in the fragment.

In React Router, swapping `createBrowserRouter` for `createHashRouter` switches to hash routing; the rest of the code stays the same.
:::

:::vi
## 5. Vì sao reload bị 404, và server phải làm gì

Đây là câu hỏi phỏng vấn kinh điển nhất của chủ đề. Hãy đi qua hai kịch bản:

**Kịch bản A, điều hướng trong app:** người dùng vào `/`, server trả `index.html`, JS khởi động. Bấm link tới `/products/42`: router dùng `pushState`, **không có request nào tới `/products/42`**. Mọi thứ chạy tốt.

**Kịch bản B, reload hoặc mở link trực tiếp:**
1. Trình duyệt làm navigation thật: gửi `GET /products/42`.
2. Server tĩnh (Nginx, S3, `serve`) tìm file `products/42` hoặc `products/42/index.html` trong thư mục build.
3. Không có file nào như vậy (build chỉ có `index.html` và thư mục `assets/`), nên trả **404**.
4. JS của app không bao giờ được tải, router không có cơ hội đọc URL.

Cách sửa là **SPA fallback** (còn gọi là history fallback): cấu hình server để **mọi đường dẫn không khớp file tĩnh thì trả `index.html`**. Thứ tự xử lý phải là:
1. Nếu URL khớp một file có thật (`/assets/index-abc123.js`, `/favicon.ico`) thì trả file đó.
2. Nếu URL là API (`/api/...`) thì chuyển cho backend, **không** fallback, để client nhận đúng JSON lỗi thay vì HTML.
3. Còn lại trả `index.html` với status 200. App khởi động, router đọc `location.pathname` và render đúng trang.

Sơ đồ dưới đây là cây quyết định của server. Nginx làm điều này bằng `try_files`; Netlify, Vercel, Cloudflare Pages, S3 + CloudFront đều có cấu hình rewrite tương tự. Dev server của Vite tự làm fallback cho bạn, nên lỗi thường chỉ lộ ra sau khi deploy.

Hai lỗi đi kèm hay gặp:
- **Đường dẫn asset tương đối.** Nếu `index.html` tham chiếu `./assets/app.js`, khi đang ở `/products/42` trình duyệt sẽ tải `/products/assets/app.js`. File này không tồn tại, fallback trả về `index.html`, và console báo lỗi kiểu `Unexpected token '<'` hoặc sai MIME type, vì trình duyệt cố chạy HTML như JavaScript. Dùng đường dẫn tuyệt đối từ gốc (`/assets/...`, mặc định của Vite) hoặc cấu hình `base` đúng khi app nằm ở thư mục con, kết hợp `basename` của router.
- **Soft 404.** Với fallback, cả URL rác như `/khong-ton-tai` cũng trả status 200. Người dùng vẫn thấy trang 404 do route `*` render, nhưng bot tìm kiếm nhận 200. Nếu SEO quan trọng, cần SSR hoặc cấu hình server biết danh sách route để trả 404 thật.
:::
:::en
## 5. Why reloading gives a 404, and what the server must do

This is the most classic interview question on the topic. Walk through two scenarios:

**Scenario A, navigating inside the app:** the user opens `/`, the server returns `index.html`, the JS boots. Clicking a link to `/products/42` uses `pushState`: **no request to `/products/42` is ever made**. Everything works.

**Scenario B, reload or opening the link directly:**
1. The browser performs a real navigation: `GET /products/42`.
2. The static server (Nginx, S3, `serve`) looks for `products/42` or `products/42/index.html` in the build folder.
3. There's no such file (the build only has `index.html` and an `assets/` folder), so it returns **404**.
4. The app's JS is never loaded, so the router never gets a chance to read the URL.

The fix is an **SPA fallback** (also called a history fallback): configure the server so that **any path that doesn't match a static file returns `index.html`**. The order matters:
1. If the URL matches a real file (`/assets/index-abc123.js`, `/favicon.ico`), serve it.
2. If the URL is an API route (`/api/...`), pass it to the backend and **don't** fall back, so the client gets a proper JSON error instead of HTML.
3. Otherwise return `index.html` with status 200. The app boots, the router reads `location.pathname` and renders the right page.

The diagram below is the server's decision tree. Nginx does it with `try_files`; Netlify, Vercel, Cloudflare Pages and S3 + CloudFront all have equivalent rewrite settings. Vite's dev server does the fallback for you, which is why the bug usually only appears after deploying.

Two related mistakes:
- **Relative asset paths.** If `index.html` references `./assets/app.js`, then at `/products/42` the browser requests `/products/assets/app.js`. That file doesn't exist, the fallback returns `index.html`, and the console shows something like `Unexpected token '<'` or a MIME type error, because the browser tries to run HTML as JavaScript. Use root-absolute paths (`/assets/...`, Vite's default) or set `base` correctly when the app lives in a subfolder, together with the router's `basename`.
- **Soft 404s.** With a fallback, even junk URLs like `/does-not-exist` return status 200. Users still see the 404 page rendered by the `*` route, but search bots receive a 200. If SEO matters, you need SSR or a server that knows the route list and returns a real 404.
:::

```mermaid
flowchart TD
    A["Request GET /some/path"] --> B{"Matches a real file in dist?"}
    B -- "Yes" --> C["Serve the file (JS, CSS, image)"]
    B -- "No" --> D{"Starts with /api?"}
    D -- "Yes" --> E["Proxy to backend, keep its status code"]
    D -- "No" --> F["Serve index.html with 200"]
    F --> G["App boots, router reads location.pathname"]
    G --> H{"Route matched?"}
    H -- "Yes" --> I["Render the page"]
    H -- "No" --> J["Render the * route (404 page, status is still 200)"]
```

```nginx
location /api/ {
  proxy_pass http://backend:3000;
}

location / {
  # 1. exact file  2. directory  3. fall back to the SPA shell
  try_files $uri $uri/ /index.html;
}
```

:::vi
## 6. React Router match URL với cây route thế nào

React Router là thư viện routing phổ biến nhất cho React. Ví dụ trong bài dùng API "data router" (`createBrowserRouter`) có từ v6.4 và tiếp tục ở v7. Ở v7, các API này import từ package `react-router`; `react-router-dom` vẫn được giữ để tương thích. v7 còn có "framework mode" (kế thừa Remix) với routing theo file và SSR; bài này chỉ nói về cách dùng như thư viện. Kiểm tra phiên bản dự án trước khi áp dụng.

**Cấu hình route là một cây.** Mỗi route có `path`, `element`, và có thể có `children`. Khi URL đổi, router làm các bước sau:

1. **Làm phẳng cây thành danh sách "nhánh"** (branch): mỗi nhánh là một đường đi từ gốc tới một route, với path ghép lại. Ví dụ `/` → `products` → `:id` ghép thành `/products/:id`.
2. **Xếp hạng các nhánh theo độ cụ thể**, không theo thứ tự bạn khai báo (đây là thay đổi từ v6 so với v5). Đại ý: segment tĩnh (`products`) được điểm cao hơn segment động (`:id`), segment động cao hơn splat (`*`), index route được cộng điểm. Nhờ vậy `/products/new` luôn thắng `/products/:id` dù khai báo sau.
3. **Thử nhánh có điểm cao nhất trước**, nhánh đầu tiên khớp toàn bộ URL thắng.
4. Kết quả là một **mảng `matches`**: mọi route trên đường đi từ gốc tới lá, kèm `params` đã trích ra.
5. **Render lồng nhau:** router render `element` của match đầu tiên (gốc). Ở đâu route cha đặt `<Outlet />`, router render match tiếp theo vào đó, và cứ thế tới lá.

Ví dụ với cây route ở phần code bên dưới, URL `/products/42` cho ra:

| Thứ tự | Route khớp | Path tích lũy | params | Render vào đâu |
|---|---|---|---|---|
| 0 | `RootLayout` | `/` | `{}` | gốc của `RouterProvider` |
| 1 | `ProductDetail` | `/products/:id` | `{ id: '42' }` | `<Outlet />` của `RootLayout` |

Còn `/products/new` khớp với cả `products/:id` lẫn `products/new` nếu cả hai tồn tại, nhưng route tĩnh có điểm cao hơn nên thắng. Và `/abc/xyz` không khớp nhánh nào cụ thể hơn, nên rơi vào `*`.

Vì sao thiết kế lồng nhau? Vì giao diện thực tế lồng nhau: layout chung chứa layout của khu vực, khu vực chứa trang. Khi chuyển từ `/products/41` sang `/products/42`, `RootLayout` vẫn là cùng một component ở cùng vị trí trong cây React, nên React **giữ nguyên** nó (không unmount, không mất state của sidebar). Chỉ phần trong `<Outlet />` thay đổi. Lưu ý hệ quả ngược: đi từ `/products/41` sang `/products/42` vẫn là **cùng một component `ProductDetail`**, React cũng giữ nguyên nó và chỉ đổi `params`. Nếu component lưu state cục bộ khởi tạo từ id cũ, state đó không tự reset; xem cách xử lý ở phần lỗi hay gặp và bài [React hooks](#/frontend/junior/react-hooks).

Sơ đồ dưới đây minh họa cây route và nhánh được chọn cho `/products/42`.
:::
:::en
## 6. How React Router matches a URL against the route tree

React Router is the most popular routing library for React. The examples use the "data router" API (`createBrowserRouter`) introduced in v6.4 and continued in v7. In v7 these APIs are imported from the `react-router` package; `react-router-dom` is kept for compatibility. v7 also has a "framework mode" (inherited from Remix) with file-based routing and SSR; this article covers library usage only. Check your project's version before applying this.

**The route config is a tree.** Each route has a `path`, an `element`, and optional `children`. When the URL changes, the router does the following:

1. **Flattens the tree into "branches"**: each branch is a path from the root to one route, with the paths joined. For example `/` → `products` → `:id` joins into `/products/:id`.
2. **Ranks the branches by specificity**, not by declaration order (a change in v6 compared with v5). Roughly: static segments (`products`) score higher than dynamic ones (`:id`), dynamic higher than splats (`*`), and index routes get a bonus. That's why `/products/new` always beats `/products/:id`, even if declared later.
3. **Tries the highest-ranked branch first**; the first branch that matches the whole URL wins.
4. The result is a **`matches` array**: every route on the path from root to leaf, with the extracted `params`.
5. **Nested rendering:** the router renders the `element` of the first match (the root). Wherever a parent places `<Outlet />`, the router renders the next match there, and so on down to the leaf.

For example, with the route tree in the code below, the URL `/products/42` yields:

| Order | Matched route | Accumulated path | params | Rendered into |
|---|---|---|---|---|
| 0 | `RootLayout` | `/` | `{}` | the root of `RouterProvider` |
| 1 | `ProductDetail` | `/products/:id` | `{ id: '42' }` | `RootLayout`'s `<Outlet />` |

`/products/new` would match both `products/:id` and `products/new` if both exist, but the static route ranks higher and wins. And `/abc/xyz` matches no more specific branch, so it falls into `*`.

Why nest at all? Because real UIs are nested: an app layout contains a section layout, which contains a page. Moving from `/products/41` to `/products/42`, `RootLayout` is still the same component at the same position in the React tree, so React **keeps** it (no unmount, the sidebar keeps its state). Only the content inside `<Outlet />` changes. Note the flip side: `/products/41` to `/products/42` is also **the same `ProductDetail` component**, so React keeps it too and only `params` changes. If the component holds local state initialised from the old id, that state doesn't reset by itself; see the common mistakes section and the [React hooks](#/frontend/junior/react-hooks) article.

The diagram below shows the route tree and the branch chosen for `/products/42`.
:::

```mermaid
flowchart TD
    Root["path / : RootLayout (has Outlet)"] --> Idx["index : Home"]
    Root --> PL["products : ProductList"]
    Root --> PN["products/new : NewProduct (static, ranks higher)"]
    Root --> PD["products/:id : ProductDetail"]
    Root --> Auth["RequireAuth (pathless layout)"]
    Auth --> Dash["dashboard : Dashboard"]
    Root --> NF["* : NotFound (lowest rank)"]
    URL(["URL /products/42"]) -.-> PD
    PD -. "rendered inside Outlet of" .-> Root
```

:::vi
## 7. Bên trong một lần bấm `<Link>` với data router

Giờ ghép tất cả lại. Với data router (`createBrowserRouter`) có `loader`, đây là chuyện xảy ra khi người dùng bấm `<Link to="/products/42">`:

1. **`<Link>` render ra thẻ `<a href="/products/42">` thật.** Nhờ vậy chuột phải "mở tab mới", copy link, và bot tìm kiếm vẫn hoạt động.
2. **Kiểm tra có nên chặn không.** Handler click chỉ can thiệp khi đó là click chuột trái, không giữ Ctrl/Cmd/Shift/Alt, và link không có `target="_blank"`. Các trường hợp khác để trình duyệt xử lý như link thường (ví dụ Cmd+click mở tab mới).
3. **`preventDefault()` rồi gọi `navigate('/products/42')`.**
4. **Match:** router tính mảng `matches` mới như phần 6.
5. **Chạy loader song song.** Router gọi `loader` của **mọi** route khớp cần tải lại cùng lúc. Trong lúc chờ, `useNavigation().state` là `"loading"`; **giao diện cũ vẫn hiển thị**, bạn có thể hiện thanh tiến trình.
6. **Khi tất cả loader xong** (hoặc một loader ném lỗi): router cập nhật URL bằng `pushState`, lưu dữ liệu, rồi render cây mới. Component đọc dữ liệu bằng `useLoaderData()`. Lỗi thì render `errorElement` gần nhất.
7. **Sau render:** `<ScrollRestoration />` (nếu có) cuộn lên đầu với trang mới, hoặc khôi phục vị trí cũ khi đi Back.

Vì sao chạy loader **trước** khi render? So sánh với cách cổ điển fetch trong `useEffect`:
- Với `useEffect`, phải render `RootLayout` xong mới chạy effect của nó, render con xong mới chạy effect của con. Nếu cha và con đều cần dữ liệu, request của con chỉ bắt đầu khi request của cha xong và cha render con: một **waterfall** (thác nước) request nối tiếp nhau.
- Với loader, router biết trước toàn bộ `matches`, nên bắn mọi request cùng lúc ngay khi bấm link. Tổng thời gian chờ bằng request chậm nhất, không phải tổng các request.

Đổi lại, loader gắn chặt việc tải dữ liệu với router, và với dữ liệu dùng chung nhiều trang, bạn vẫn cần một lớp cache như React Query (xem [quản lý state](#/frontend/middle/state-management)). Khi submit form qua `action`, sau khi action xong router mặc định **gọi lại các loader** của trang hiện tại (revalidate), để dữ liệu hiển thị luôn khớp với server mà không phải tự refetch.

Sơ đồ dưới đây là luồng trên theo thời gian.
:::
:::en
## 7. Inside a `<Link>` click with a data router

Now put it all together. With a data router (`createBrowserRouter`) using `loader`s, this is what happens when the user clicks `<Link to="/products/42">`:

1. **`<Link>` renders a real `<a href="/products/42">`.** That's why right-click "open in new tab", copying the link and search bots all still work.
2. **Decide whether to intercept.** The click handler only steps in for a left click with no Ctrl/Cmd/Shift/Alt held and no `target="_blank"`. Anything else is left to the browser as a normal link (e.g. Cmd+click opens a new tab).
3. **`preventDefault()`, then `navigate('/products/42')`.**
4. **Match:** the router computes the new `matches` array as in section 6.
5. **Run loaders in parallel.** The router calls the `loader` of **every** matched route that needs reloading at the same time. While waiting, `useNavigation().state` is `"loading"`; **the old UI stays on screen**, and you can show a progress bar.
6. **When all loaders finish** (or one throws): the router updates the URL with `pushState`, stores the data, then renders the new tree. Components read data with `useLoaderData()`. On error, the nearest `errorElement` renders.
7. **After render:** `<ScrollRestoration />` (if present) scrolls to the top for a new page, or restores the previous position on Back.

Why run loaders **before** rendering? Compare with the classic approach of fetching in `useEffect`:
- With `useEffect`, `RootLayout` must render before its effect runs, and a child must render before its effect runs. If parent and child both need data, the child's request only starts after the parent's finishes and the parent renders the child: a **waterfall** of sequential requests.
- With loaders, the router knows all `matches` up front, so it fires every request at once as soon as the link is clicked. Total wait equals the slowest request, not the sum.

The trade-off: loaders tie data loading to the router, and for data shared across many pages you still want a cache layer like React Query (see [state management](#/frontend/middle/state-management)). When a form submits through an `action`, by default the router **re-runs the loaders** of the current page afterwards (revalidation), so the displayed data matches the server without manual refetching.

The diagram below shows this flow over time.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant L as Link
    participant R as Router
    participant LD as Loaders
    participant H as History API
    participant V as React tree
    U->>L: left click
    L->>L: check button and modifier keys
    L->>R: preventDefault, navigate to /products/42
    R->>R: match routes, navigation.state = loading
    par parent and child loaders run together
        R->>LD: rootLoader()
    and
        R->>LD: productLoader with id 42
    end
    LD-->>R: data (old UI still visible meanwhile)
    R->>H: pushState /products/42
    R->>V: render new matches with loader data
    V-->>U: new page, scroll restored
```

```jsx
import {
  createBrowserRouter, RouterProvider, Outlet, NavLink, ScrollRestoration,
  useParams, useNavigate, useSearchParams, useLoaderData, useNavigation,
} from 'react-router-dom' // in v7: 'react-router'
import { lazy, Suspense } from 'react'

const Reports = lazy(() => import('./pages/Reports')) // code-split per route

function RootLayout() {
  const navigation = useNavigation()
  return (
    <>
      {navigation.state === 'loading' && <TopProgressBar />}
      <nav>
        <NavLink to="/" end>Home</NavLink>
        <NavLink to="/products">Products</NavLink>
        <NavLink to="/reports">Reports</NavLink>
      </nav>
      <main>
        <Suspense fallback={<Spinner />}>
          <Outlet /> {/* child routes render here */}
        </Suspense>
      </main>
      <ScrollRestoration />
    </>
  )
}

function ProductList() {
  const [params, setParams] = useSearchParams()
  const page = Number(params.get('page') ?? 1)
  return (
    <>
      {/* list for `page` */}
      <button onClick={() => setParams({ page: String(page + 1) })}>Next</button>
    </>
  )
}

async function productLoader({ params }) {
  const res = await fetch(`/api/products/${params.id}`)
  if (res.status === 404) throw new Response('Not found', { status: 404 })
  return res.json()
}

function ProductDetail() {
  const { id } = useParams()          // always a string (or undefined)
  const product = useLoaderData()     // data from productLoader
  const navigate = useNavigate()
  return (
    <>
      <h1>{product.name} (#{id})</h1>
      <button onClick={() => navigate(-1)}>Back</button>
    </>
  )
}

const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <Home /> },
      { path: 'products', element: <ProductList /> },
      { path: 'products/new', element: <NewProduct /> },
      { path: 'products/:id', element: <ProductDetail />, loader: productLoader },
      { path: 'reports', element: <Reports /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
```

:::vi
## 8. Các công cụ điều hướng và khi nào dùng cái nào

- **`<Link>` / `<NavLink>`:** điều hướng do người dùng bấm. `NavLink` so URL hiện tại với `to` để biết có đang active không và thêm class/`aria-current="page"`; prop `end` buộc so khớp chính xác (nếu không, link `/` sẽ active ở mọi trang vì mọi URL đều bắt đầu bằng `/`).
- **`useNavigate()`:** điều hướng bằng code, sau một hành động: lưu form xong thì chuyển trang. `navigate(-1)` tương đương `history.back()`. Không gọi trong lúc render, vì render phải thuần (pure); gọi trong event handler hoặc effect.
- **`<Navigate />`:** điều hướng **khi được render**. Dùng khi quyết định chuyển trang phụ thuộc vào dữ liệu lúc render, như redirect của protected route.
- **`redirect()` trong loader/action:** với data router, redirect ngay trong loader còn tốt hơn: quyết định xảy ra trước khi render, nên không có khoảnh khắc trang bị chặn lóe lên.
- **Đường dẫn tương đối:** trong route lồng nhau, `to="edit"` (không có `/` đầu) được tính **tương đối theo cây route**, không theo URL thô; `to="/edit"` là tuyệt đối từ gốc; `to=".."` lên route cha.

**Query string với `useSearchParams()`:** trả về một `URLSearchParams` và hàm set. Gọi hàm set sẽ tạo navigation mới (mặc định push), nên mỗi lần đổi bộ lọc là một entry lịch sử. Với ô tìm kiếm gõ liên tục, nên dùng `{ replace: true }` hoặc debounce, nếu không mỗi phím gõ là một lần bấm Back.
:::
:::en
## 8. Navigation tools and when to use which

- **`<Link>` / `<NavLink>`:** user-initiated navigation. `NavLink` compares the current URL with `to` to know whether it's active and adds a class/`aria-current="page"`; the `end` prop forces an exact match (otherwise a `/` link is active on every page, since every URL starts with `/`).
- **`useNavigate()`:** programmatic navigation after an action: after saving a form, go to another page. `navigate(-1)` is like `history.back()`. Don't call it during render, because render must be pure; call it in an event handler or effect.
- **`<Navigate />`:** navigates **when rendered**. Use it when the decision depends on data available during render, such as a protected route's redirect.
- **`redirect()` in a loader/action:** with data routers, redirecting inside the loader is even better: the decision happens before rendering, so the blocked page never flashes.
- **Relative paths:** inside nested routes, `to="edit"` (no leading `/`) resolves **relative to the route tree**, not the raw URL; `to="/edit"` is absolute from the root; `to=".."` goes to the parent route.

**Query strings with `useSearchParams()`:** returns a `URLSearchParams` and a setter. Calling the setter creates a new navigation (push by default), so each filter change is a history entry. For a search box updated on every keystroke, use `{ replace: true }` or debounce, otherwise every keystroke becomes a Back press.
:::

:::vi
## 9. Protected route, state trên URL, lazy load và cuộn trang

**Protected route** (trang cần đăng nhập): bọc các route riêng tư trong một layout route không có path (pathless) kiểm tra trạng thái đăng nhập. Luồng xử lý:
1. Nếu đang kiểm tra phiên (gọi `/me`), hiện loading. Nếu vội redirect, người đã đăng nhập sẽ thấy trang login lóe lên rồi biến mất.
2. Nếu chưa đăng nhập, render `<Navigate to="/login" replace state={{ from: location }} />`. `replace` để entry bị chặn không nằm trong lịch sử (xem bảng ở phần 3). `state.from` ghi nhớ trang người dùng định vào.
3. Nếu đã đăng nhập, render `<Outlet />`.
4. Trang login, sau khi đăng nhập thành công, đọc `location.state.from` và `navigate(from, { replace: true })`.

**Quan trọng:** chặn ở frontend chỉ là trải nghiệm người dùng. Bundle JS của trang admin vẫn tải về và đọc được, và ai cũng gọi API trực tiếp được bằng curl. Quyền truy cập dữ liệu phải được kiểm tra ở **backend** trên từng request.

**Đưa state lên URL:** bộ lọc, trang hiện tại, từ khóa, tab đang mở nên nằm trong query string thay vì `useState`. Lý do nằm ở cơ chế: `useState` sống trong bộ nhớ của component, mất khi reload và không đi theo link; còn URL được lưu trong history entry, gửi đi khi chia sẻ, và Back/Forward tự khôi phục nó. Quy tắc gợi ý: nếu người dùng mong đợi "gửi link cho đồng nghiệp thì họ thấy đúng như tôi thấy", state đó thuộc về URL. Nhớ rằng mọi giá trị từ URL đều là chuỗi và người dùng có thể sửa tay, nên phải parse và kiểm tra hợp lệ.

**Lazy load theo route:** mỗi trang là một chunk riêng qua `React.lazy` hoặc thuộc tính `lazy` của route trong data router (xem [module và dynamic import](#/frontend/junior/es-modules)). Bundle ban đầu chỉ chứa code của trang đầu tiên; code trang khác được tải khi điều hướng tới.

**Cuộn trang và focus:** với navigation thật, trình duyệt tự cuộn lên đầu trang mới và tự khôi phục vị trí khi Back. Với `pushState`, document không đổi nên vị trí cuộn giữ nguyên: bạn bấm link ở cuối trang dài, trang mới hiện ra cũng ở cuối. `<ScrollRestoration />` lưu vị trí cuộn theo key của từng entry, cuộn lên đầu với entry mới và khôi phục với entry cũ. Tương tự, nên đổi `document.title` và chuyển focus tới tiêu đề trang mới để người dùng trình đọc màn hình biết trang đã đổi (xem [accessibility](#/frontend/middle/accessibility)).
:::
:::en
## 9. Protected routes, URL state, lazy loading and scrolling

**Protected routes** (pages requiring login): wrap private routes in a pathless layout route that checks auth. The flow:
1. While the session is being checked (calling `/me`), show a loader. Redirecting too early makes logged-in users see the login page flash and disappear.
2. If not logged in, render `<Navigate to="/login" replace state={{ from: location }} />`. `replace` keeps the blocked entry out of history (see the table in section 3). `state.from` remembers where the user was going.
3. If logged in, render `<Outlet />`.
4. The login page, after a successful login, reads `location.state.from` and calls `navigate(from, { replace: true })`.

**Important:** blocking on the frontend is only UX. The admin page's JS bundle is still downloadable and readable, and anyone can call the API directly with curl. Data access must be checked by the **backend** on every request.

**Put state in the URL:** filters, current page, search terms and active tab belong in the query string rather than `useState`. The reason is mechanical: `useState` lives in a component's memory, is lost on reload and doesn't travel with a link; the URL is stored in the history entry, is sent when shared, and Back/Forward restore it automatically. Rule of thumb: if users expect "a link I send my colleague shows exactly what I see", that state belongs in the URL. Remember every URL value is a string and users can edit it by hand, so parse and validate.

**Route-level lazy loading:** each page becomes its own chunk via `React.lazy` or the route's `lazy` property in data routers (see [modules and dynamic import](#/frontend/junior/es-modules)). The initial bundle only contains the first page's code; other pages load when navigated to.

**Scroll and focus:** with a real navigation, the browser scrolls the new page to the top and restores the position on Back. With `pushState` the document doesn't change, so the scroll position stays: click a link at the bottom of a long page and the new page also appears scrolled to the bottom. `<ScrollRestoration />` stores scroll positions by each entry's key, scrolling to the top for new entries and restoring for old ones. Likewise, update `document.title` and move focus to the new page's heading so screen-reader users know the page changed (see [accessibility](#/frontend/middle/accessibility)).
:::

```jsx
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'

function RequireAuth() {
  const { user, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) return <FullPageSpinner />          // don't redirect while unsure
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  return <Outlet />
}

// In the route config (pathless layout route):
// { element: <RequireAuth />, children: [{ path: 'dashboard', element: <Dashboard /> }] }

function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from?.pathname ?? '/dashboard'

  async function onLogin(credentials) {
    await login(credentials)
    navigate(from, { replace: true }) // login page leaves history too
  }
  // ...
}

// Search box: keep the query in the URL, but don't add a history entry per keystroke
function SearchBox() {
  const [params, setParams] = useSearchParams()
  return (
    <input
      value={params.get('q') ?? ''}
      onChange={(e) => setParams({ q: e.target.value }, { replace: true })}
    />
  )
}
```

:::vi
## 10. Lỗi hay gặp

- **Dùng `<a href>` thay vì `<Link>`** cho link nội bộ: trình duyệt làm navigation thật, cả app tải lại, mất state.
- **Quên cấu hình SPA fallback** trên server: reload hoặc mở link trực tiếp bị 404. Dev server che giấu lỗi này nên phải test trên bản build.
- **Đường dẫn asset tương đối** (`./assets/...`) khiến trang lồng nhau tải nhầm `index.html` thay cho JS.
- **Gọi `navigate()` ngay trong lúc render**: phải gọi trong event handler hoặc effect; muốn redirect khi render thì dùng `<Navigate />` hoặc `redirect()` trong loader.
- **Quên `replace`** khi redirect, tạo vòng lặp với nút Back.
- **Coi `useParams` là số**: params luôn là chuỗi, phải `Number(id)` và kiểm tra hợp lệ.
- **Không reset state khi chỉ params đổi**: `/products/41` sang `/products/42` giữ nguyên component. Nếu có state cục bộ phụ thuộc id, đặt `key={id}` cho component để React tạo instance mới, hoặc đưa id vào dependency của effect.
- **Không có route 404** và `errorElement`: URL sai hoặc loader ném lỗi thì hiện trang trắng.
- **Giữ bộ lọc, phân trang trong state** thay vì URL, khiến người dùng mất bộ lọc khi reload hoặc bấm Back.
- **Chỉ bảo vệ route ở frontend** mà không kiểm tra quyền ở backend.
- **Đường dẫn tương đối nhầm lẫn** trong route lồng nhau: `to="edit"` (tương đối) khác `to="/edit"` (tuyệt đối).
:::
:::en
## 10. Common mistakes

- **Using `<a href>` instead of `<Link>`** for internal links: the browser does a real navigation, the whole app reloads, state is lost.
- **No SPA fallback on the server**: reloading or opening a deep link gives a 404. The dev server hides this, so test on the production build.
- **Relative asset paths** (`./assets/...`) make nested pages load `index.html` instead of the JS.
- **Calling `navigate()` during render**: call it in an event handler or effect; to redirect during render, use `<Navigate />` or `redirect()` in a loader.
- **Forgetting `replace`** on redirects, creating a Back-button loop.
- **Treating `useParams` values as numbers**: params are always strings; use `Number(id)` and validate.
- **Not resetting state when only params change**: `/products/41` to `/products/42` keeps the same component. If local state depends on the id, give the component `key={id}` so React creates a fresh instance, or put the id in the effect's dependencies.
- **No 404 route** or `errorElement`: a bad URL or a throwing loader shows a blank page.
- **Keeping filters and pagination in state** instead of the URL, so users lose them on reload or Back.
- **Protecting routes only on the frontend** without checking permissions on the backend.
- **Confusing relative paths** in nested routes: `to="edit"` (relative) differs from `to="/edit"` (absolute).
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Client-side routing hoạt động thế nào? / How does client-side routing work?</summary>

:::vi
Router chặn click trên link, gọi `preventDefault` để trình duyệt không làm navigation thật, rồi dùng `history.pushState` để đổi URL và thêm entry lịch sử mà không gửi request. Vì `pushState` không bắn sự kiện nào, router tự cập nhật state nội bộ, match URL mới với cấu hình route và render component tương ứng. Khi người dùng bấm Back hay Forward, trình duyệt bắn `popstate`, router nghe sự kiện đó và render lại theo URL. Cách cũ hơn là hash routing: dùng phần sau dấu `#`, vốn không gửi lên server, và sự kiện `hashchange`.
:::
:::en
The router intercepts link clicks, calls `preventDefault` so the browser doesn't perform a real navigation, and uses `history.pushState` to change the URL and add a history entry without a request. Since `pushState` fires no event, the router updates its own state, matches the new URL against the route config and renders the right components. When the user presses Back or Forward, the browser fires `popstate`, and the router listens and re-renders for the URL. The older approach is hash routing: it uses the part after `#`, which is never sent to the server, and the `hashchange` event.
:::

</details>

<details>
<summary>Q2. Deploy SPA lên server, vào trang chủ thì được nhưng reload ở /products/42 bị 404. Vì sao, sửa thế nào? / The SPA works from the home page, but reloading /products/42 gives a 404. Why, and how do you fix it?</summary>

:::vi
Khi điều hướng trong app, URL chỉ được đổi bằng History API nên không có request nào tới `/products/42`. Nhưng khi reload, trình duyệt gửi `GET /products/42` thật, server tĩnh không có file nào ở đó nên trả 404 và JS của app không bao giờ được tải. Cách sửa là SPA fallback: server trả file tĩnh nếu có, chuyển `/api` cho backend, còn lại trả `index.html`, ví dụ `try_files $uri $uri/ /index.html` trong Nginx hoặc rewrite rule trên Netlify, Vercel. App khởi động và router đọc URL để render đúng trang. Tôi cũng kiểm tra asset dùng đường dẫn tuyệt đối, nếu không trang lồng nhau sẽ tải nhầm HTML thay cho JS. Nếu không cấu hình được server thì dùng hash routing.
:::
:::en
Navigation inside the app only changes the URL via the History API, so no request to `/products/42` is ever made. On reload, the browser sends a real `GET /products/42`, the static server has no file there, returns 404, and the app's JS never loads. The fix is an SPA fallback: serve the static file if it exists, pass `/api` to the backend, otherwise return `index.html`, e.g. `try_files $uri $uri/ /index.html` in Nginx or a rewrite rule on Netlify or Vercel. The app boots and the router reads the URL to render the right page. I'd also check that assets use absolute paths, otherwise nested pages load HTML instead of JS. If you can't configure the server, use hash routing.
:::

</details>

<details>
<summary>Q3. Bạn làm protected route thế nào? Như vậy đã đủ an toàn chưa? / How do you build a protected route? Is that secure enough?</summary>

:::vi
Tôi tạo một layout route không có path như `RequireAuth`: nếu đang kiểm tra phiên thì hiện loading để tránh lóe trang login; nếu chưa đăng nhập thì render `<Navigate to="/login" replace />` kèm vị trí hiện tại trong `state`; còn lại render `<Outlet />`. `replace` giúp nút Back không đưa người dùng quay lại trang bị chặn rồi lại bị đá về login. Sau khi đăng nhập, đọc lại vị trí đó để đưa người dùng về. Với data router, tôi có thể làm việc này bằng `redirect()` trong loader để quyết định xảy ra trước khi render. Nhưng như vậy chưa đủ an toàn, vì đây chỉ là trải nghiệm: code JS vẫn tải về được và ai cũng gọi API trực tiếp được. Quyền truy cập dữ liệu phải được kiểm tra ở backend trên từng request.
:::
:::en
I make a pathless layout route like `RequireAuth`: while the session is being checked it shows a loader to avoid flashing the login page; if not logged in it renders `<Navigate to="/login" replace />` with the current location in `state`; otherwise it renders `<Outlet />`. `replace` stops Back from returning to the blocked page and bouncing to login again. After login I read that location to send the user back. With a data router I can do this with `redirect()` in a loader so the decision happens before rendering. But it isn't secure on its own, because it's just UX: the JS is still downloadable and anyone can call the API directly. Data access must be checked by the backend on every request.
:::

</details>

<details>
<summary>Q4. Bộ lọc của trang danh sách nên để trong useState hay trên URL? / Should list filters live in useState or the URL?</summary>

:::vi
Thường nên để trên URL qua query string và `useSearchParams`. `useState` chỉ sống trong bộ nhớ component, mất khi reload và không đi theo link. URL thì được lưu trong history entry: copy link gửi người khác vẫn thấy đúng bộ lọc, reload không mất, và Back quay về bộ lọc trước đó. `useState` hợp với state tạm thời không cần chia sẻ, như dropdown đang mở hay giá trị đang gõ dở trước khi debounce. Cần nhớ giá trị từ URL luôn là chuỗi và có thể bị sửa tay, nên phải parse và kiểm tra; với ô tìm kiếm thì dùng `replace` để không tạo một entry lịch sử cho mỗi phím gõ.
:::
:::en
Usually the URL, via the query string and `useSearchParams`. `useState` only lives in the component's memory, is lost on reload and doesn't travel with a link. The URL is stored in the history entry: a copied link shows the same filters, reloads keep them, and Back returns to the previous filters. `useState` suits transient state that needn't be shared, like an open dropdown or a value being typed before debouncing. URL values are always strings and can be edited by hand, so parse and validate them; for a search box use `replace` so each keystroke doesn't create a history entry.
:::

</details>

<details>
<summary>Q5. Link và thẻ a khác nhau thế nào? / How does Link differ from an a tag?</summary>

:::vi
`<Link>` vẫn render ra thẻ `<a>` có `href` thật, nên mở tab mới, copy link và SEO vẫn hoạt động. Khác biệt là khi click chuột trái thường (không giữ phím bổ trợ, không có `target="_blank"`), nó gọi `preventDefault` và điều hướng bằng History API, nên app không tải lại và giữ được state. Với Cmd/Ctrl+click nó để trình duyệt xử lý như link thường. Thẻ `<a>` thường luôn khiến trình duyệt tải lại toàn bộ trang. Với link ra trang ngoài thì dùng `<a>` bình thường.
:::
:::en
`<Link>` still renders an `<a>` with a real `href`, so opening in a new tab, copying the link and SEO all work. The difference is that on a plain left click (no modifier keys, no `target="_blank"`) it calls `preventDefault` and navigates with the History API, so the app doesn't reload and state is kept. On Cmd/Ctrl+click it lets the browser treat it as a normal link. A plain `<a>` always makes the browser reload the whole page. For external links, use a regular `<a>`.
:::

</details>

<details>
<summary>Q6. Đoán kết quả: history stack sau các thao tác / Predict the history stack after these actions</summary>

```js
// Start at /
navigate('/a')                     // push
navigate('/b')                     // push
navigate(-1)                       // back
navigate('/c', { replace: true })  // replace
navigate(-1)                       // back
// Where are we, and what does Forward lead to?
```

:::vi
Sau hai lần push: `[/, /a, /b*]`. Back: `[/, /a*, /b]`. Replace với `/c` ghi đè entry hiện tại (`/a`) và vẫn giữ `/b` phía trước? Không: theo chuẩn, chỉ `pushState` mới xóa lịch sử Forward, `replaceState` chỉ thay entry hiện tại, nên stack là `[/, /c*, /b]`. Back tiếp: `[/*, /c, /b]`, ta ở `/`. Forward sẽ tới `/c`, rồi tới `/b`. Điểm cần nói được: `/a` đã biến mất vì bị replace, và Forward vẫn còn vì replace không cắt lịch sử phía trước.
:::
:::en
After two pushes: `[/, /a, /b*]`. Back: `[/, /a*, /b]`. Replacing with `/c` overwrites the current entry (`/a`); does `/b` survive ahead of it? Yes: per the spec, only `pushState` discards Forward history, while `replaceState` just swaps the current entry, so the stack is `[/, /c*, /b]`. Back again: `[/*, /c, /b]`, we're at `/`. Forward leads to `/c`, then `/b`. The points to state: `/a` is gone because it was replaced, and Forward survives because replace doesn't truncate the entries ahead.
:::

</details>

:::vi
## 12. Tóm tắt

- SPA đổi giao diện mà không hủy trang; router coi URL là nguồn sự thật và giữ URL đồng bộ với giao diện.
- `pushState`/`replaceState` đổi URL và history stack mà không gửi request và không bắn sự kiện; `popstate` chỉ bắn khi Back/Forward. Redirect dùng `replace`.
- Reload ở deep link là request thật: cần SPA fallback trả `index.html` (trừ file tĩnh và `/api`), và asset phải dùng đường dẫn tuyệt đối. Hash routing không cần cấu hình server.
- React Router xếp hạng route theo độ cụ thể, tạo mảng `matches` và render lồng nhau qua `<Outlet />`; layout chung được giữ nguyên khi chuyển trang.
- Data router chạy loader của mọi route khớp song song trước khi render, tránh waterfall của fetch trong `useEffect`.
- Protected route chỉ là UX; quyền phải kiểm tra ở backend. State cần chia sẻ hoặc giữ qua reload nên nằm trên URL.
- Router phải tự làm những gì trình duyệt từng làm: cuộn trang, focus, tiêu đề; và lazy load từng route để giảm bundle ban đầu.
:::
:::en
## 12. Summary

- SPAs change the UI without destroying the page; the router treats the URL as the source of truth and keeps it in sync with the UI.
- `pushState`/`replaceState` change the URL and history stack without a request and without firing events; `popstate` only fires on Back/Forward. Use `replace` for redirects.
- Reloading a deep link is a real request: you need an SPA fallback returning `index.html` (except static files and `/api`), and assets must use absolute paths. Hash routing needs no server config.
- React Router ranks routes by specificity, builds a `matches` array and renders nested routes through `<Outlet />`; shared layouts are kept across navigations.
- Data routers run the loaders of all matched routes in parallel before rendering, avoiding the waterfall of fetching in `useEffect`.
- Protected routes are only UX; permissions must be checked on the backend. State that should be shareable or survive a reload belongs in the URL.
- The router must do what the browser used to: scrolling, focus, page title; and lazy-load each route to shrink the initial bundle.
:::
