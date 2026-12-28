---
title_vi: React Server Components và Next.js App Router
title_en: React Server Components and the Next.js App Router
summary_vi: "Server Component không phải là SSR. Bài này mổ xẻ cách bundler chia đồ thị module tại ranh giới 'use client', RSC payload được tạo và stream thế nào, lần tải đầu và điều hướng phía client diễn ra theo thứ tự nào, Suspense stream nội dung ra sao, Server Action được gọi qua mạng thế nào, cùng các quy tắc truyền props, cấu trúc App Router và lỗi bảo mật hay gặp."
summary_en: "Server Components are not SSR. This takes apart how the bundler splits the module graph at the 'use client' boundary, how the RSC payload is produced and streamed, the order of events on first load and on client navigation, how Suspense streams content, how a Server Action call travels over the network, plus prop rules, App Router conventions and common security mistakes."
tags: react, rsc, nextjs, app-router, server-actions, interview
---

:::vi
## 1. Vấn đề: SSR vẫn gửi toàn bộ code về client

Với SSR truyền thống (xem [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)), server render ra HTML, nhưng client vẫn phải tải **toàn bộ code component** để hydrate. Một trang blog render markdown bằng thư viện nặng, định dạng ngày bằng thư viện khác, thì mọi thư viện đó đều nằm trong bundle, dù phần lớn nội dung **không bao giờ tương tác**. Người dùng trả tiền (băng thông, thời gian parse và thực thi JS) cho code chỉ dùng một lần để tạo ra HTML mà họ đã có sẵn.

Vấn đề thứ hai là lấy dữ liệu: component client phải gọi API qua mạng, thường tạo **waterfall** (render cha → fetch → render con → fetch tiếp, mỗi bước một vòng mạng từ trình duyệt), và ta phải viết thêm API endpoint chỉ để phục vụ UI.

**React Server Components (RSC)** giải quyết cả hai: một số component **chỉ chạy trên server** (lúc có request hoặc lúc build), có thể truy cập trực tiếp database, file, secret, và **code của chúng không bao giờ được gửi về trình duyệt**. Chỉ **kết quả render** của chúng được gửi đi, dưới một định dạng dữ liệu riêng.

RSC được ổn định ở mức React trong **React 19**, nhưng cần framework hoặc bundler tích hợp (Next.js App Router là phổ biến nhất). Bài này dùng Next.js làm ví dụ; những chi tiết thuộc riêng Next.js, nhất là về cache, thay đổi giữa các phiên bản lớn và sẽ được ghi chú.
:::
:::en
## 1. The problem: SSR still ships all the code

With classic SSR (see [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)), the server renders HTML, but the client still downloads **all component code** to hydrate. A blog page that renders markdown with a heavy library and formats dates with another ships all those libraries in the bundle, even though most of the content **never becomes interactive**. Users pay (bandwidth, JS parse and execution time) for code used once to produce HTML they already have.

The second problem is data fetching: client components call APIs over the network, often creating **waterfalls** (render parent → fetch → render child → fetch again, each step a network round trip from the browser), and you write extra API endpoints purely to serve the UI.

**React Server Components (RSC)** address both: some components **run only on the server** (at request time or build time), can access databases, files and secrets directly, and **their code is never sent to the browser**. Only their **rendered output** is, in a dedicated data format.

RSC became stable at the React level in **React 19**, but it needs an integrated framework or bundler (the Next.js App Router is the most common). This article uses Next.js for examples; details specific to Next.js, especially around caching, change between major versions and are flagged.
:::

:::vi
## 2. Server Component và Client Component

Trong App Router, **mọi component mặc định là Server Component**. Muốn một component chạy ở client (dùng state, effect, event handler, API trình duyệt), file đó phải bắt đầu bằng directive `'use client'`.

Điểm hay bị nhầm: **Client Component vẫn được SSR**. "Client" nghĩa là "code được gửi về và hydrate ở trình duyệt", không phải "chỉ render ở trình duyệt". Còn "Server Component" nghĩa là "chỉ chạy ở server, không bao giờ hydrate".
:::
:::en
## 2. Server Components and Client Components

In the App Router, **every component is a Server Component by default**. For a component to run on the client (state, effects, event handlers, browser APIs), its file must start with the `'use client'` directive.

The common confusion: **Client Components are still SSR'd**. "Client" means "its code is shipped and hydrated in the browser", not "rendered only in the browser". "Server Component" means "runs only on the server, never hydrated".
:::

| | Server Component | Client Component |
|---|---|---|
| Chạy ở / Runs on | Server (request hoặc build) / Server (request or build) | Server (SSR ra HTML) + trình duyệt / Server (SSR to HTML) + browser |
| Code gửi về client / Code shipped | ❌ | ✅ |
| `async`/`await` trực tiếp / Direct `async`/`await` | ✅ | ❌ (dùng thư viện fetch hoặc `use`) / ❌ (use a fetching lib or `use`) |
| DB, file, secret | ✅ | ❌ |
| `useState`, `useEffect`, onClick | ❌ | ✅ |
| `window`, `localStorage` | ❌ | ✅ (trong effect/handler / in effects/handlers) |

:::vi
## 3. Ranh giới `'use client'`: bundler chia đồ thị module thế nào

`'use client'` không đánh dấu một component, mà đánh dấu một **điểm cắt trong đồ thị import**. Khi build, bundler (webpack hoặc Turbopack trong Next.js) làm như sau:

1. Bắt đầu từ các entry phía server (`page.tsx`, `layout.tsx`...), đi theo các câu lệnh `import` để dựng **đồ thị module server**.
2. Khi gặp một module có `'use client'` ở đầu file, bundler **không** đưa code của nó vào đồ thị server theo cách thông thường. Thay vào đó, phía server nhận một **client reference**: một object nhỏ mang thông tin "module X, export Y, nằm trong chunk Z".
3. Module `'use client'` đó trở thành **entry của đồ thị client**. Mọi thứ nó import (thư viện UI, hook, component khác) đi vào bundle client, **kể cả khi các file được import không có `'use client'`**. Directive chỉ cần ở điểm vào.
4. Để SSR được Client Component, server cũng có một bản build của các module client (chạy trong môi trường SSR), nhưng chúng thuộc một "layer" riêng, tách khỏi Server Component.

Từ đó rút ra hai quy tắc:

- **Đặt `'use client'` ở lá.** Đặt nó ở layout gốc thì cả cây phía dưới thành đồ thị client, mất toàn bộ lợi ích RSC.
- **Client Component không thể import Server Component.** Một file bị import từ phía client sẽ nằm trong đồ thị client, tức là trở thành code client (và lỗi nếu dùng thứ chỉ có trên server). Cách duy nhất để "đặt" Server Component bên trong Client Component là truyền nó qua props (mục 6).

Sơ đồ dưới đây minh họa một trang bài viết: các ô bên trái chỉ tồn tại trên server; khi gặp `like-button.tsx`, đồ thị rẽ sang phía client và mang theo mọi thứ nó import.
:::
:::en
## 3. The `'use client'` boundary: how the bundler splits the module graph

`'use client'` doesn't mark a component; it marks **a cut point in the import graph**. At build time the bundler (webpack or Turbopack in Next.js) does this:

1. Starting from the server entries (`page.tsx`, `layout.tsx`…), it follows `import` statements to build the **server module graph**.
2. When it meets a module with `'use client'` at the top, it does **not** pull that module's code into the server graph the usual way. Instead, the server side gets a **client reference**: a small object saying "module X, export Y, lives in chunk Z".
3. That `'use client'` module becomes **an entry of the client graph**. Everything it imports (UI libraries, hooks, other components) goes into the client bundle, **even if those imported files have no `'use client'`**. The directive is only needed at the entry point.
4. To SSR Client Components, the server also has a build of the client modules (run in the SSR environment), but they belong to a separate "layer" from Server Components.

Two rules follow:

- **Put `'use client'` at the leaves.** Put it in the root layout and the entire tree below becomes the client graph, losing all of RSC's benefits.
- **A Client Component can't import a Server Component.** A file imported from the client side lands in the client graph, i.e. becomes client code (and errors if it uses server-only features). The only way to "place" a Server Component inside a Client Component is to pass it as a prop (section 6).

The diagram below shows a post page: the boxes on the left exist only on the server; at `like-button.tsx` the graph crosses to the client side, taking everything it imports along.
:::

```mermaid
flowchart LR
    subgraph Server["Server module graph (never shipped)"]
        P["page.tsx (Server Component)"]
        DB["lib/db.ts + 'server-only'"]
        MK["marked (markdown lib)"]
        P --> DB
        P --> MK
    end
    subgraph Client["Client module graph (bundled for browser)"]
        LB["like-button.tsx ('use client')"]
        IC["icons.tsx (no directive)"]
        AN["animation lib"]
        LB --> IC
        LB --> AN
    end
    P -- "import becomes a client reference" --> LB
```

:::vi
Kết quả build cho trang này:

| Module | Đồ thị server (RSC) | Bundle client | Ghi chú |
|---|---|---|---|
| `page.tsx` | ✅ | ❌ | chạy một lần mỗi request, chỉ gửi kết quả |
| `lib/db.ts` | ✅ | ❌ | `server-only` khiến build lỗi nếu bị kéo sang client |
| `marked` | ✅ | ❌ | thư viện nặng không tốn byte nào ở trình duyệt |
| `like-button.tsx` | client reference | ✅ | entry của đồ thị client |
| `icons.tsx`, animation lib | ❌ | ✅ | vào client vì được `like-button` import |

**`server-only`** là package có tác dụng ngược với `'use client'`: import nó vào module chứa truy vấn database hay secret, nếu module đó vô tình rơi vào đồ thị client, build sẽ báo lỗi thay vì âm thầm đóng gói code server cho trình duyệt.
:::
:::en
The build result for this page:

| Module | Server (RSC) graph | Client bundle | Notes |
|---|---|---|---|
| `page.tsx` | ✅ | ❌ | runs once per request, only its output is sent |
| `lib/db.ts` | ✅ | ❌ | `server-only` makes the build fail if it's pulled to the client |
| `marked` | ✅ | ❌ | the heavy library costs zero bytes in the browser |
| `like-button.tsx` | client reference | ✅ | an entry of the client graph |
| `icons.tsx`, animation lib | ❌ | ✅ | in the client because `like-button` imports them |

**`server-only`** is a package that acts as the opposite of `'use client'`: import it into modules containing database queries or secrets, and if such a module accidentally lands in the client graph the build fails instead of silently bundling server code for the browser.
:::

:::vi
## 4. RSC payload: kết quả render được gửi đi dưới dạng gì

Khi có request, React gọi các Server Component (kể cả `async`, `await` dữ liệu ngay trong thân hàm), và thay vì tạo HTML, nó **serialize cây element** thành **RSC payload**: một định dạng dạng dòng (line-based), stream được. Bên trong payload có ba loại nội dung:

1. **Kết quả render của Server Component**: các element như `div`, `h1`, text. Bản thân hàm Server Component biến mất; chỉ còn cây element nó trả về.
2. **Tham chiếu tới Client Component**: thay cho code, payload ghi "ở vị trí này có component từ module X, chunk Z", kèm **props đã serialize**.
3. **Chỗ trống cho nội dung chưa xong**: nếu một phần bị bọc trong `<Suspense>` và đang chờ dữ liệu, payload ghi một tham chiếu tới một "hàng" sẽ được gửi sau. Khi dữ liệu xong, server stream thêm hàng đó.

Một hình dung đơn giản hóa (**chỉ để minh họa, không phải định dạng chính xác**, vốn là chi tiết nội bộ và có thể thay đổi):

```text
1: module ref -> like-button.tsx#LikeButton, chunk "client-abc"
0: ["article", {}, ["h1", {}, "Hello RSC"], [ref 1, {"postId": "p1", "initialLikes": 3}], [suspense, fallback "Loading...", hole 2]]
2: ["section", {}, "12 comments ..."]      <- streamed later, when the comments query resolves
```

Vì props của Client Component phải được ghi vào payload rồi dựng lại ở trình duyệt, **chúng phải serialize được**: chuỗi, số, boolean, `null`, `undefined`, mảng, object thuần, `Date`, `Map`, `Set`, `BigInt`, typed array, Promise, element JSX, và tham chiếu Server Function. **Không** truyền được hàm thường, instance class, hay object có method: không có cách nào ghi "code của một closure" thành dữ liệu.

Hệ quả bảo mật: payload được nhúng vào HTML ở lần tải đầu và được tải về khi điều hướng, nên **mọi prop truyền sang Client Component đều là công khai**. Truyền cả object `user` từ database là đưa mọi trường của nó (có thể gồm cả hash mật khẩu) cho bất kỳ ai mở page source.
:::
:::en
## 4. The RSC payload: what form the rendered output takes

On a request, React calls the Server Components (including `async` ones that `await` data right in the function body), and instead of producing HTML it **serializes the element tree** into the **RSC payload**: a line-based, streamable format. The payload contains three kinds of content:

1. **Server Component output**: elements like `div`, `h1`, text. The Server Component function itself disappears; only the element tree it returned remains.
2. **References to Client Components**: instead of code, the payload says "at this position there's a component from module X, chunk Z", plus its **serialized props**.
3. **Holes for unfinished content**: if a part is wrapped in `<Suspense>` and still waiting for data, the payload records a reference to a "row" that will arrive later. When the data is ready, the server streams that row.

A simplified picture (**illustrative only, not the exact format**, which is an internal detail and may change):

```text
1: module ref -> like-button.tsx#LikeButton, chunk "client-abc"
0: ["article", {}, ["h1", {}, "Hello RSC"], [ref 1, {"postId": "p1", "initialLikes": 3}], [suspense, fallback "Loading...", hole 2]]
2: ["section", {}, "12 comments ..."]      <- streamed later, when the comments query resolves
```

Because Client Component props have to be written into the payload and rebuilt in the browser, **they must be serializable**: strings, numbers, booleans, `null`, `undefined`, arrays, plain objects, `Date`, `Map`, `Set`, `BigInt`, typed arrays, Promises, JSX elements, and Server Function references. You **can't** pass ordinary functions, class instances or objects with methods: there's no way to write "a closure's code" as data.

The security consequence: the payload is embedded in the HTML on first load and fetched on navigation, so **every prop passed to a Client Component is public**. Passing a whole `user` record from the database hands every field (possibly including the password hash) to anyone who opens the page source.
:::

:::vi
## 5. Lần tải đầu và điều hướng phía client: từng bước

**Lần tải đầu (người dùng gõ URL hoặc F5):**

1. Trình duyệt gửi `GET /posts/hello`.
2. Server chạy cây Server Component cho route đó (layout → page), `await` dữ liệu, tạo RSC payload. Phần nào bọc `<Suspense>` mà chưa xong thì để lại chỗ trống.
3. Cùng lúc, Next.js đưa payload vào bước **SSR**: React DOM server dựng HTML từ payload, gọi các Client Component (bản build phía server) để có HTML ban đầu của chúng.
4. Server bắt đầu **stream HTML** về: phần shell (layout, nội dung đã sẵn, fallback của Suspense) đi trước. Trong HTML có nhúng các đoạn script chứa RSC payload và thẻ `<script>` tải chunk của Client Component.
5. Trình duyệt hiển thị HTML ngay khi nhận được, trước khi có JS (nhanh cho FCP/LCP).
6. Khi một phần Suspense xong trên server, server stream thêm một đoạn HTML (ẩn) kèm một script nhỏ để chèn nó vào đúng chỗ fallback, cùng phần payload tương ứng. Người dùng thấy nội dung "lấp đầy" dần mà không cần JS của trang đã tải xong.
7. JS của client tải xong. React đọc payload nhúng sẵn để dựng lại cây, rồi **hydrate**: gắn event handler và state vào DOM có sẵn, **chỉ cho Client Component**. Phần Server Component không có code để hydrate, nó chỉ là DOM tĩnh trong cây React.

**Điều hướng phía client (bấm `<Link>` sang `/posts/other`):**

1. Router phía client chặn click, gửi request tới server yêu cầu **RSC payload** của route mới (không phải HTML). Next.js có thể đã prefetch trước khi link xuất hiện trong viewport, tùy cấu hình và phiên bản.
2. Server chỉ render những **segment thay đổi**. Layout dùng chung giữa hai route không cần render lại.
3. Payload stream về. React **ghép** cây mới vào cây hiện có: layout dùng chung giữ nguyên, và Client Component nằm trong đó **giữ nguyên state** (ô tìm kiếm trong sidebar vẫn giữ chữ đang gõ).
4. Nếu payload tham chiếu tới Client Component chưa có trên trình duyệt, router tải chunk tương ứng.
5. Không có HTML mới, không tải lại trang, không hydrate lại toàn bộ.

Hai sơ đồ dưới đây vẽ hai luồng này.
:::
:::en
## 5. First load and client navigation: step by step

**First load (user types the URL or refreshes):**

1. The browser sends `GET /posts/hello`.
2. The server runs the route's Server Component tree (layout → page), `await`s data and produces the RSC payload. Unfinished parts wrapped in `<Suspense>` are left as holes.
3. Meanwhile Next.js feeds the payload into **SSR**: React DOM server builds HTML from the payload, calling the Client Components (their server build) to get their initial HTML.
4. The server starts **streaming HTML**: the shell (layout, ready content, Suspense fallbacks) goes first. The HTML contains inline scripts carrying the RSC payload and `<script>` tags loading the Client Component chunks.
5. The browser displays the HTML as soon as it arrives, before any JS (fast FCP/LCP).
6. When a Suspense part finishes on the server, the server streams an extra (hidden) HTML chunk plus a tiny script that swaps it into the fallback's place, along with the matching payload part. The user sees content "fill in" without waiting for the page's JS.
7. Client JS finishes loading. React reads the embedded payload to rebuild the tree, then **hydrates**: attaches event handlers and state to the existing DOM, **only for Client Components**. Server Component parts have no code to hydrate; they're just static DOM in the React tree.

**Client navigation (clicking a `<Link>` to `/posts/other`):**

1. The client router intercepts the click and asks the server for the new route's **RSC payload** (not HTML). Next.js may have prefetched it when the link entered the viewport, depending on configuration and version.
2. The server renders only the **segments that changed**. Layouts shared by both routes don't need re-rendering.
3. The payload streams back. React **merges** the new tree into the existing one: shared layouts stay, and Client Components inside them **keep their state** (a search box in the sidebar keeps what you typed).
4. If the payload references Client Components the browser doesn't have yet, the router loads their chunks.
5. No new HTML, no page reload, no full re-hydration.

The two diagrams below draw these flows.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Next.js server
    participant RSC as RSC renderer
    participant SSR as SSR renderer
    B->>S: GET /posts/hello
    S->>RSC: render layout and page (Server Components)
    RSC-->>SSR: RSC payload stream, with Suspense holes
    SSR-->>B: stream HTML shell, fallbacks, inline payload
    Note over B: paint HTML before any JS
    RSC-->>SSR: comments query resolves, hole filled
    SSR-->>B: stream hidden HTML chunk and swap script
    B->>B: load client chunks
    B->>B: hydrate Client Components only
```

```mermaid
sequenceDiagram
    participant U as User
    participant R as Client router
    participant S as Next.js server
    U->>R: click Link to /posts/other
    R->>S: request RSC payload for changed segments
    S-->>R: stream payload (no HTML)
    R->>R: load any missing client chunks
    R->>R: merge tree, shared layout and its state preserved
    R-->>U: new page visible, URL updated
```

:::vi
## 6. Quy tắc kết hợp: truyền Server Component qua `children`

Client Component không import được Server Component, nhưng **có thể nhận Server Component qua `children` hoặc một prop JSX**. Lý do nó hoạt động nằm ngay ở payload: Server Component cha render cả hai, Server Component con được render trên server **trước**, và thứ truyền vào Client Component chỉ là **cây element đã render** (dữ liệu serialize được). Client Component không biết, và không cần biết, phần đó đến từ đâu; nó chỉ quyết định đặt "lỗ" đó ở đâu, khi nào.

Đây là pattern quan trọng nhất của RSC: bọc giao diện tương tác (tab, modal, sidebar thu gọn) quanh nội dung render ở server. Trong ví dụ dưới, `Collapsible` là client, nhưng đoạn HTML từ markdown bên trong được render ở server và thư viện `marked` không bao giờ tới trình duyệt.

**Context Provider** là Client Component. Đặt Provider vào một file `'use client'` riêng rồi bọc `children` trong layout; các Server Component bên trong vẫn là Server Component (nhưng không đọc được context, vì context là cơ chế runtime của cây client).
:::
:::en
## 6. Composition: passing Server Components through `children`

A Client Component can't import a Server Component, but it **can receive one via `children` or a JSX prop**. Why that works is right there in the payload: a parent Server Component renders both, the child Server Component is rendered on the server **first**, and what gets passed to the Client Component is just **an already-rendered element tree** (serializable data). The Client Component doesn't know, or need to know, where that part came from; it only decides where and when to place the "slot".

This is the most important RSC pattern: wrap interactive UI (tabs, modals, collapsible sidebars) around server-rendered content. In the example below `Collapsible` is a client component, but the markdown HTML inside it is rendered on the server and the `marked` library never reaches the browser.

**Context Providers** are Client Components. Put the Provider in its own `'use client'` file and wrap `children` in the layout; Server Components inside stay Server Components (but can't read the context, since context is a runtime mechanism of the client tree).
:::

```tsx
// app/posts/[slug]/page.tsx  (Server Component: no directive needed)
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { db } from '@/lib/db' // lib/db.ts imports 'server-only'
import { marked } from 'marked' // heavy library stays on the server
import { LikeButton } from './like-button'
import { Collapsible } from './collapsible'
import { Comments } from './comments'

// Next.js 15+: params is a Promise
export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = await db.post.findUnique({ where: { slug } }) // direct DB access
  if (!post) notFound()

  return (
    <article>
      <h1>{post.title}</h1>
      {/* Only serializable, public-safe props cross the boundary */}
      <LikeButton postId={post.id} initialLikes={post.likes} />
      {/* A server-rendered subtree passed as children into a Client Component */}
      <Collapsible title="Full text">
        {/* Sanitize the HTML (e.g. DOMPurify) if post.body can contain untrusted input */}
        <div dangerouslySetInnerHTML={{ __html: marked(post.body) }} />
      </Collapsible>
      {/* Slow part streams later; the rest of the page is not blocked */}
      <Suspense fallback={<p>Loading comments…</p>}>
        <Comments postId={post.id} />
      </Suspense>
    </article>
  )
}
```

```tsx
// app/posts/[slug]/collapsible.tsx
'use client'
import { useState } from 'react'

export function Collapsible({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section>
      <button onClick={() => setOpen((o) => !o)}>{title}</button>
      {open && children}
    </section>
  )
}
```

:::vi
## 7. Streaming, waterfall và dedupe dữ liệu

**Suspense là đơn vị stream.** Một Server Component `async` đang `await` sẽ "treo" (suspend). Nếu nó nằm trong `<Suspense>`, React gửi fallback ngay và tiếp tục render phần còn lại; khi Promise xong, phần đó được stream sau (bước 6 ở mục 5). Nếu không có Suspense nào bọc, cả route phải chờ nó. Trong App Router, `loading.tsx` chính là một `<Suspense>` tự động bọc quanh `page`.

**Waterfall trên server vẫn là waterfall.** Server gần database hơn nên mỗi vòng nhanh hơn, nhưng chuỗi tuần tự vẫn cộng dồn:

| Cách viết | Thứ tự | Thời gian (ví dụ: user 100ms, posts 300ms) |
|---|---|---|
| `await getUser()` rồi `await getPosts()` trong cùng component | tuần tự | ~400ms |
| `Promise.all([getUser(), getPosts()])` | song song | ~300ms |
| Layout `await getUser()`, page con `await getPosts()` | phụ thuộc framework: Next.js render layout và page song song, nhưng component lồng nhau trong cùng page thì tuần tự | thay đổi |
| `getPosts()` trong component con bọc `<Suspense>` | shell gửi đi sau ~100ms, posts stream sau | shell ~100ms, đủ ~300ms |

Bạn cũng có thể bắt đầu một Promise trong Server Component (không `await`), truyền nó xuống Client Component, và đọc bằng `use()` bên trong Suspense: dữ liệu bắt đầu tải trên server sớm nhất có thể.

**Dedupe trong một request.** React cung cấp `cache()`: bọc một hàm lấy dữ liệu, các lời gọi với cùng tham số **trong cùng một request** chỉ thực thi một lần. Nhờ vậy layout, page và `generateMetadata` có thể cùng gọi `getUser(id)` mà chỉ tốn một query. `cache()` chỉ sống trong phạm vi một request.

**Cache giữa các request** (Data Cache, Full Route Cache, revalidate) là của **Next.js**, không phải của React, và mặc định đã thay đổi qua các phiên bản: Next.js 13–14 cache `fetch` mặc định, Next.js 15 chuyển sang không cache mặc định, và các phiên bản sau đó tiếp tục hướng tới cache tường minh (opt-in). Khi phỏng vấn, hãy nói rõ phiên bản bạn đang mô tả.
:::
:::en
## 7. Streaming, waterfalls and data deduplication

**Suspense is the unit of streaming.** An `async` Server Component that is `await`ing suspends. If it's inside `<Suspense>`, React sends the fallback immediately and keeps rendering the rest; when the Promise resolves, that part streams later (step 6 in section 5). Without any Suspense around it, the whole route waits for it. In the App Router, `loading.tsx` is just a `<Suspense>` automatically wrapped around `page`.

**A waterfall on the server is still a waterfall.** The server is closer to the database so each hop is faster, but sequential chains still add up:

| How it's written | Order | Time (e.g. user 100ms, posts 300ms) |
|---|---|---|
| `await getUser()` then `await getPosts()` in one component | sequential | ~400ms |
| `Promise.all([getUser(), getPosts()])` | parallel | ~300ms |
| Layout `await getUser()`, child page `await getPosts()` | framework-dependent: Next.js renders layouts and pages in parallel, but nested components within a page are sequential | varies |
| `getPosts()` in a child component wrapped in `<Suspense>` | shell sent after ~100ms, posts stream later | shell ~100ms, complete ~300ms |

You can also start a Promise in a Server Component (without `await`), pass it to a Client Component, and read it with `use()` inside Suspense: the data starts loading on the server as early as possible.

**Dedupe within a request.** React provides `cache()`: wrap a data function and calls with the same arguments **within one request** execute only once. So the layout, page and `generateMetadata` can all call `getUser(id)` for a single query. `cache()` only lives for the duration of one request.

**Cross-request caching** (the Data Cache, Full Route Cache, revalidation) belongs to **Next.js**, not React, and its defaults have changed across versions: Next.js 13–14 cached `fetch` by default, Next.js 15 switched to no caching by default, and later versions continue toward explicit (opt-in) caching. In an interview, say which version you're describing.
:::

```tsx
// lib/queries.ts
import 'server-only'
import { cache } from 'react'
import { db } from './db'

// Called from layout, page and generateMetadata in the same request -> one DB query
export const getUser = cache(async (id: string) => db.user.findUnique({ where: { id } }))

// Start both queries together instead of awaiting one after the other
export async function getDashboard(userId: string) {
  const [user, orders] = await Promise.all([getUser(userId), db.order.findMany({ where: { userId } })])
  return { user, orders }
}
```

:::vi
## 8. Server Actions (Server Functions): một lời gọi đi qua mạng thế nào

**Server Function** là hàm `async` đánh dấu `'use server'` (ở đầu file, hoặc ở đầu thân hàm bên trong Server Component). Nó chạy trên server nhưng có thể được gọi từ client. React 19 gọi chung là **Server Functions**; "Server Action" là khi dùng cho mutation, form `action`, hoặc trong `startTransition`.

Cơ chế, đối xứng với `'use client'`:

1. Khi build, bundler thấy `'use server'` và gán cho mỗi hàm export một **ID** khó đoán. Code của hàm ở lại đồ thị server.
2. Phía client không nhận code, mà nhận một **server reference**: một hàm proxy biết ID đó.
3. Khi người dùng submit form (hoặc code gọi `addComment(...)`), proxy gửi một request **POST** tới chính URL của trang, mang ID của action và tham số đã serialize (với form là `FormData`).
4. Server tra ID, deserialize tham số, chạy hàm thật.
5. Server trả về kết quả của hàm, và nếu action gọi `revalidatePath`/`revalidateTag`, trả về luôn **RSC payload mới** của route trong cùng response. Client cập nhật UI trong một vòng mạng.
6. Nếu JS chưa tải xong, `<form action={serverAction}>` vẫn submit được như form HTML thường (**progressive enhancement**), vì React render form với các trường ẩn mô tả action.

Kết hợp với `useActionState`, `useFormStatus`, `useOptimistic` (React 19) để hiển thị trạng thái đang gửi và cập nhật lạc quan.

⚠️ **Bước 3 nói lên tất cả: mỗi Server Action là một endpoint POST công khai.** ID chỉ khó đoán, không phải bí mật bảo vệ quyền truy cập; nó có trong bundle client. Bất kỳ ai cũng có thể gọi action với tham số tùy ý, không chỉ qua form của bạn. Trong mỗi action phải: **xác thực người dùng, kiểm tra quyền trên đúng bản ghi, và validate input** (ví dụ bằng Zod), giống hệt một API route. Với action viết inline trong Server Component và dùng biến từ scope ngoài (closure), Next.js mã hóa các giá trị đó khi gửi qua client (từ Next.js 14), nhưng đừng dựa vào điều này để giữ bí mật: không đưa secret vào closure của action.
:::
:::en
## 8. Server Actions (Server Functions): how a call travels over the network

A **Server Function** is an `async` function marked `'use server'` (at the top of a file, or at the top of a function body inside a Server Component). It runs on the server but can be called from the client. React 19 calls them **Server Functions** in general; "Server Action" is the term when used for mutations, a form `action`, or inside `startTransition`.

The mechanism, symmetric to `'use client'`:

1. At build time the bundler sees `'use server'` and assigns each exported function a hard-to-guess **ID**. The function's code stays in the server graph.
2. The client doesn't get the code but a **server reference**: a proxy function that knows that ID.
3. When the user submits the form (or code calls `addComment(...)`), the proxy sends a **POST** request to the page's own URL carrying the action ID and the serialized arguments (`FormData` for forms).
4. The server looks up the ID, deserializes the arguments and runs the real function.
5. The server returns the function's result, and if the action called `revalidatePath`/`revalidateTag`, also the route's **new RSC payload** in the same response. The client updates its UI in one round trip.
6. If JS hasn't loaded yet, `<form action={serverAction}>` still submits like a normal HTML form (**progressive enhancement**), because React renders the form with hidden fields describing the action.

Pair them with `useActionState`, `useFormStatus` and `useOptimistic` (React 19) for pending states and optimistic updates.

⚠️ **Step 3 says it all: every Server Action is a public POST endpoint.** The ID is only hard to guess, not an access-control secret; it's in the client bundle. Anyone can call the action with arbitrary arguments, not just through your form. In every action you must **authenticate the user, check authorization on that specific record, and validate input** (e.g. with Zod), exactly as in an API route. For actions written inline in a Server Component that use outer-scope variables (closures), Next.js encrypts those values when they round-trip through the client (since Next.js 14), but don't rely on that to keep secrets: don't put secrets in an action's closure.
:::

```mermaid
sequenceDiagram
    participant F as Form in browser
    participant P as Server reference proxy
    participant S as Next.js server
    participant A as addComment on server
    F->>P: submit FormData
    P->>S: POST page URL with action ID and serialized args
    S->>A: look up ID, run function
    A->>A: auth check, authorization, Zod validation, DB write
    A->>S: revalidatePath
    S-->>P: action result plus fresh RSC payload
    P-->>F: update UI in one round trip
```

```tsx
// app/posts/actions.ts
'use server'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'

const CommentInput = z.object({ postId: z.string().uuid(), body: z.string().min(1).max(2000) })

export async function addComment(_prev: { error?: string }, formData: FormData) {
  const session = await auth()
  if (!session) return { error: 'Please sign in' } // authenticate

  const parsed = CommentInput.safeParse(Object.fromEntries(formData)) // validate
  if (!parsed.success) return { error: 'Invalid comment' }

  // authorId comes from the session, never from the form
  await db.comment.create({ data: { ...parsed.data, authorId: session.userId } })
  revalidatePath(`/posts/${parsed.data.postId}`)
  return {}
}
```

```tsx
// app/posts/[slug]/comment-form.tsx
'use client'
import { useActionState } from 'react'
import { addComment } from '../actions'

export function CommentForm({ postId }: { postId: string }) {
  const [state, formAction, isPending] = useActionState(addComment, {})
  return (
    <form action={formAction}>
      <input type="hidden" name="postId" value={postId} />
      <textarea name="body" required />
      <button disabled={isPending}>{isPending ? 'Sending…' : 'Comment'}</button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  )
}
```

:::vi
## 9. App Router: cấu trúc file

App Router dùng thư mục làm route và các **file đặc biệt** trong mỗi thư mục (gọi là segment):

- `page.tsx`: UI của route, làm route có thể truy cập.
- `layout.tsx`: UI bọc các route con, **giữ nguyên khi điều hướng** giữa các trang con (không render lại, giữ state), đúng như bước 3 của luồng điều hướng ở mục 5.
- `loading.tsx`: tự động bọc `page` trong `<Suspense>`, hiển thị ngay khi điều hướng trong lúc dữ liệu đang tải.
- `error.tsx`: error boundary cho segment đó (phải là Client Component, vì error boundary cần state).
- `not-found.tsx`: UI khi gọi `notFound()`.
- `route.ts`: route handler (endpoint GET/POST...) khi cần endpoint thật cho bên ngoài gọi (webhook, mobile app). Server Action chỉ dành cho UI của chính app.

Ngoài ra có route group `(marketing)` để tổ chức mà không ảnh hưởng URL, dynamic segment `[id]`, và các tính năng nâng cao như parallel routes, intercepting routes. Thứ tự lồng nhau khi render một segment là: `layout` bọc `error` boundary, bọc `loading` (Suspense), bọc `page`. Vì vậy lỗi trong `page` được `error.tsx` cùng cấp bắt, nhưng lỗi trong `layout` cùng cấp thì phải do `error.tsx` của segment cha bắt.
:::
:::en
## 9. The App Router: file conventions

The App Router uses folders as routes and **special files** inside each folder (called a segment):

- `page.tsx`: the route's UI; makes the route publicly accessible.
- `layout.tsx`: UI wrapping child routes, **preserved across navigation** between them (not re-rendered, state kept), exactly step 3 of the navigation flow in section 5.
- `loading.tsx`: automatically wraps `page` in `<Suspense>`, shown immediately on navigation while data loads.
- `error.tsx`: an error boundary for that segment (must be a Client Component, since error boundaries need state).
- `not-found.tsx`: UI shown when `notFound()` is called.
- `route.ts`: a route handler (GET/POST… endpoint) when you need a real endpoint for outside callers (webhooks, mobile apps). Server Actions are only for the app's own UI.

There are also route groups like `(marketing)` to organize files without affecting the URL, dynamic segments like `[id]`, and advanced features such as parallel and intercepting routes. The nesting order when rendering a segment is: `layout` wraps the `error` boundary, which wraps `loading` (Suspense), which wraps `page`. So an error in `page` is caught by the same segment's `error.tsx`, but an error in that segment's `layout` must be caught by the parent segment's `error.tsx`.
:::

:::vi
## 10. Khi nào RSC phù hợp, khi nào không

**Phù hợp**: trang nhiều nội dung, ít tương tác (blog, docs, trang sản phẩm, e-commerce), trang cần SEO, khi muốn giảm bundle và đơn giản hóa lấy dữ liệu, khi team làm fullstack trong cùng repo (xem [Fullstack với Next.js](#/fullstack/middle/nextjs-fullstack)).

**Cân nhắc kỹ**: app rất tương tác như editor, canvas, bảng tính (phần lớn sẽ là Client Component, lợi ích ít); team cần frontend tách biệt hoàn toàn với backend riêng; hạ tầng không chạy được server Node/edge (dù có thể build tĩnh một phần).

**Trade-off cần nói được khi phỏng vấn**: mô hình tư duy phức tạp hơn (hai đồ thị module trong một codebase, ranh giới serialize), cache khó đoán nếu không nắm rõ phiên bản, phụ thuộc framework, debug trải dài cả server và client, mỗi lần điều hướng cần server (không như SPA thuần có thể chạy hoàn toàn trên CDN), và rủi ro bảo mật mới (lộ dữ liệu qua props, Server Action không kiểm tra quyền).
:::
:::en
## 10. When RSC fits and when it doesn't

**Good fit**: content-heavy, low-interactivity pages (blogs, docs, product pages, e-commerce), SEO-sensitive pages, when you want smaller bundles and simpler data fetching, when a team works fullstack in one repo (see [Fullstack with Next.js](#/fullstack/middle/nextjs-fullstack)).

**Think twice**: highly interactive apps like editors, canvases or spreadsheets (mostly Client Components anyway, so little gain); teams that need a fully separate frontend with its own backend; infrastructure that can't run a Node/edge server (though parts can be built statically).

**Trade-offs to articulate in interviews**: a more complex mental model (two module graphs in one codebase, a serialization boundary), caching that's hard to predict unless you know your version, framework lock-in, debugging that spans server and client, navigations that need a server (unlike a pure SPA that can run entirely from a CDN), and new security risks (leaking data via props, Server Actions without authorization checks).
:::

:::vi
## 11. Lỗi hay gặp

- **Đặt `'use client'` ở layout gốc** hoặc file dùng chung: cả cây thành đồ thị client, mất lợi ích RSC.
- **Truyền cả object lớn từ database** (có cả `passwordHash`, email nội bộ) xuống Client Component: mọi prop được serialize vào payload và **người dùng đọc được**. Chỉ truyền đúng trường cần.
- **Server Action không kiểm tra auth/quyền/input**, tin rằng "chỉ form của mình gọi được", hoặc tin `userId` trong hidden input.
- **Truyền hàm thường làm prop** từ Server sang Client Component: lỗi serialize. Dùng Server Action hoặc chuyển logic xuống client.
- **Dùng `useState`/`useEffect` trong Server Component**, hoặc import thư viện chỉ chạy ở trình duyệt vào Server Component.
- **Import module chứa secret vào Client Component**: biến môi trường không có tiền tố `NEXT_PUBLIC_` sẽ không có giá trị ở client, nhưng code và logic vẫn bị lộ; dùng `server-only` để chặn từ lúc build (xem [Biến môi trường](#/fullstack/fresher/env-config)).
- **Waterfall vì `await` tuần tự** trong khi các request độc lập; không dùng Suspense cho phần chậm.
- **Nhầm RSC với SSR**: SSR là tạo HTML; RSC là việc component nào chạy ở đâu và code nào được gửi đi. Hai thứ thường dùng cùng nhau nhưng độc lập.
:::
:::en
## 11. Common mistakes

- **Putting `'use client'` in the root layout** or a shared file: the whole tree becomes the client graph, losing RSC's benefits.
- **Passing whole database objects** (including `passwordHash` or internal emails) to Client Components: every prop is serialized into the payload and **users can read it**. Pass only the fields needed.
- **Server Actions without auth/authorization/input checks**, assuming "only my form can call it", or trusting a `userId` from a hidden input.
- **Passing plain functions as props** from Server to Client Components: a serialization error. Use a Server Action or move the logic to the client.
- **Using `useState`/`useEffect` in a Server Component**, or importing browser-only libraries into one.
- **Importing secret-bearing modules into Client Components**: env vars without the `NEXT_PUBLIC_` prefix are empty on the client, but code and logic still leak; use `server-only` to catch it at build time (see [Environment variables](#/fullstack/fresher/env-config)).
- **Waterfalls from sequential `await`s** on independent requests; no Suspense around slow parts.
- **Confusing RSC with SSR**: SSR produces HTML; RSC is about which components run where and what code ships. They're often used together but are independent.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. React Server Components khác SSR thế nào? / How do React Server Components differ from SSR?</summary>

:::vi
SSR là kỹ thuật tạo HTML trên server cho lần tải đầu, nhưng mọi component vẫn được gửi code về client để hydrate. RSC là mô hình mà một số component chỉ chạy trên server, code của chúng không bao giờ gửi về client, và kết quả render được serialize thành RSC payload, trong đó Client Component chỉ là tham chiếu tới module kèm props. Ở lần tải đầu, payload được dùng để SSR ra HTML và được nhúng vào trang để hydrate; khi điều hướng, client chỉ tải payload của segment thay đổi và ghép vào cây, giữ state của layout. Hai thứ bổ sung cho nhau: Server Component lẫn Client Component đều được SSR, nhưng chỉ Client Component cần JS để hydrate.
:::
:::en
SSR is a technique for producing HTML on the server for the initial load, but every component's code is still shipped for hydration. RSC is a model where some components run only on the server, their code never ships, and their output is serialized into an RSC payload in which Client Components are just module references plus props. On first load the payload is used to SSR HTML and is embedded for hydration; on navigation the client fetches only the payload for changed segments and merges it into the tree, keeping layout state. They complement each other: both Server and Client Components get SSR'd, but only Client Components need JS to hydrate.
:::

</details>

<details>
<summary>Q2. 'use client' thực sự làm gì? Đặt nó ở đâu? / What does 'use client' actually do, and where should it go?</summary>

:::vi
Nó là điểm cắt trong đồ thị import: bundler thay module đó bằng một client reference ở phía server, và biến module đó thành entry của bundle client; mọi thứ nó import đều vào bundle client dù không có directive. Nó không có nghĩa là component chỉ render ở trình duyệt, vì Client Component vẫn được SSR. Em đặt nó càng gần lá càng tốt, chỉ ở component thật sự cần state, effect, event handler hay API trình duyệt, để phần còn lại vẫn là Server Component và không tốn JS.
:::
:::en
It's a cut point in the import graph: the bundler replaces that module with a client reference on the server side and makes it an entry of the client bundle; everything it imports goes into the client bundle even without the directive. It doesn't mean the component renders only in the browser, since Client Components are still SSR'd. I place it as close to the leaves as possible, only on components that truly need state, effects, event handlers or browser APIs, so the rest stays as Server Components and costs no JS.
:::

</details>

<details>
<summary>Q3. Làm sao dùng một Server Component bên trong Client Component (ví dụ Modal)? / How do you use a Server Component inside a Client Component, such as a Modal?</summary>

:::vi
Không import trực tiếp được, vì import từ file `'use client'` sẽ kéo nó vào đồ thị client. Cách đúng là để một Server Component cha render cả hai và truyền Server Component vào Client Component qua `children` hoặc một prop JSX. Server Component được render trên server trước, và thứ đi vào payload chỉ là cây element đã render, nên Client Component nhận nó như một "lỗ" và chỉ quyết định hiển thị ở đâu, khi nào.
:::
:::en
You can't import it directly, because importing from a `'use client'` file pulls it into the client graph. The right way is to have a parent Server Component render both and pass the Server Component into the Client Component via `children` or a JSX prop. The Server Component renders on the server first, and what goes into the payload is just the rendered element tree, so the Client Component receives it as a "slot" and only decides where and when to show it.
:::

</details>

<details>
<summary>Q4. Server Action có rủi ro bảo mật gì? Em viết nó thế nào cho an toàn? / What are the security risks of Server Actions, and how do you write them safely?</summary>

:::vi
Bên dưới, client chỉ có một proxy mang ID của action, và gọi action là gửi POST tới server với ID và tham số. ID có trong bundle client, nên mỗi Server Action là một endpoint công khai, ai cũng có thể gọi với tham số bất kỳ. Rủi ro phổ biến là quên kiểm tra đăng nhập, không kiểm tra quyền sở hữu tài nguyên dẫn tới IDOR, và tin tưởng input. Em xử lý như một API route: xác thực session trong action, kiểm tra user có quyền với đúng bản ghi đó, validate input bằng schema như Zod, lấy `userId` từ session chứ không từ form, và chỉ trả về dữ liệu cần thiết.
:::
:::en
Underneath, the client only holds a proxy carrying the action's ID, and calling the action sends a POST with that ID and the arguments. The ID is in the client bundle, so every Server Action is a public endpoint anyone can call with arbitrary arguments. Common risks are forgetting the auth check, skipping ownership checks (leading to IDOR), and trusting input. I treat it like an API route: verify the session inside the action, check the user may act on that specific record, validate input with a schema like Zod, take the `userId` from the session rather than the form, and return only what's needed.
:::

</details>

<details>
<summary>Q5. Đoán lỗi: đoạn code này có vấn đề gì? / Spot the problem in this code.</summary>

```tsx
// app/profile/page.tsx (Server Component)
export default async function Profile() {
  const user = await db.user.findUnique({ where: { id: await currentUserId() } })
  return <ProfileCard user={user} onSave={(data) => db.user.update({ where: { id: user.id }, data })} />
}
// profile-card.tsx starts with 'use client'
```

:::vi
Có hai vấn đề. Thứ nhất, `onSave` là hàm thường nên không serialize được vào RSC payload, sẽ lỗi; cần chuyển thành Server Action trong file `'use server'`, và trong đó kiểm tra session, validate input. Thứ hai, truyền nguyên object `user` từ database sẽ ghi mọi trường, có thể gồm hash mật khẩu, vào payload mà người dùng đọc được; chỉ nên chọn các trường cần hiển thị.
:::
:::en
Two problems. First, `onSave` is a plain function, so it can't be serialized into the RSC payload and will error; it should become a Server Action in a `'use server'` file that checks the session and validates input. Second, passing the whole `user` record writes every field, possibly including the password hash, into a payload users can read; select only the fields to display.
:::

</details>

<details>
<summary>Q6. Trang dashboard mất 2 giây mới hiện gì đó. Em tối ưu thế nào với RSC? / A dashboard takes 2 seconds to show anything. How would you optimize it with RSC?</summary>

:::vi
Trước tiên em tìm xem thời gian nằm ở đâu: thường là nhiều `await` tuần tự trong Server Component, hoặc một query chậm chặn cả route vì không có Suspense. Sau đó: gom các query độc lập bằng `Promise.all`; tách widget chậm thành component riêng bọc `<Suspense>` với skeleton, để shell và các phần nhanh được stream ngay; dùng `cache()` để không query trùng giữa layout, page và metadata; và cân nhắc cache dữ liệu ít thay đổi bằng cơ chế cache của phiên bản Next.js đang dùng. Cuối cùng em kiểm tra bundle client để chắc không có `'use client'` đặt quá cao làm hydrate chậm.
:::
:::en
First I'd find where the time goes: usually several sequential `await`s in Server Components, or one slow query blocking the whole route because there's no Suspense. Then: group independent queries with `Promise.all`; move slow widgets into their own components wrapped in `<Suspense>` with skeletons so the shell and fast parts stream immediately; use `cache()` to avoid duplicate queries across layout, page and metadata; and consider caching rarely changing data with the caching mechanism of the Next.js version in use. Finally I'd check the client bundle to make sure no `'use client'` placed too high is slowing hydration.
:::

</details>

:::vi
## 13. Tóm tắt

- RSC: component chỉ chạy trên server, code không gửi về client, truy cập trực tiếp dữ liệu. Mặc định trong App Router là Server Component.
- `'use client'` là điểm cắt trong đồ thị import: module thành client reference ở server và entry của bundle client; đặt ở lá.
- RSC payload là cây element đã serialize: output của Server Component, tham chiếu tới Client Component kèm props, và chỗ trống cho phần Suspense stream sau.
- Lần tải đầu: payload → SSR HTML stream → hydrate chỉ Client Component. Điều hướng: chỉ tải payload, ghép cây, giữ state layout.
- Props qua ranh giới phải serialize được và là công khai; truyền Server Component vào Client Component qua `children`.
- Server Action là POST công khai mang ID: luôn xác thực, phân quyền, validate.
- Tránh waterfall bằng `Promise.all` và `<Suspense>`; `cache()` dedupe trong một request; cache giữa request là của Next.js và tùy phiên bản.
:::
:::en
## 13. Summary

- RSC: components that run only on the server, ship no code, and access data directly. The App Router defaults to Server Components.
- `'use client'` is a cut point in the import graph: the module becomes a client reference on the server and an entry of the client bundle; place it at the leaves.
- The RSC payload is a serialized element tree: Server Component output, Client Component references with props, and holes for Suspense content streamed later.
- First load: payload → streamed SSR HTML → hydrate Client Components only. Navigation: fetch only the payload, merge the tree, keep layout state.
- Props crossing the boundary must be serializable and are public; pass Server Components into Client Components via `children`.
- A Server Action is a public POST carrying an ID: always authenticate, authorize and validate.
- Avoid waterfalls with `Promise.all` and `<Suspense>`; `cache()` dedupes within a request; cross-request caching belongs to Next.js and depends on the version.
:::
