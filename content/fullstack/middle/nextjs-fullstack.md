---
title_vi: Fullstack với Next.js / Remix
title_en: Fullstack with Next.js / Remix
summary_vi: "Meta-framework như Next.js và Remix gộp frontend và backend vào cùng một project: route vừa render UI vừa đọc dữ liệu và xử lý mutation. Bài này đi theo một request qua Server Components, RSC payload, SSR và hydration; mổ xẻ vòng đời một Server Action; các lớp cache của Next.js và cách revalidate (có ghi rõ khác biệt theo phiên bản); mô hình loader/action của Remix; và những cái bẫy bảo mật ở ranh giới server–client."
summary_en: "Meta-frameworks like Next.js and Remix put frontend and backend in one project: a route both renders UI and loads data and handles mutations. This follows a request through Server Components, the RSC payload, SSR and hydration; takes apart a Server Action's lifecycle; covers Next.js caching layers and revalidation (flagging version differences); Remix's loader/action model; and the security traps at the server–client boundary."
tags: nextjs, remix, react, fullstack, ssr, server-actions, interview
---

:::vi
## 1. Vấn đề: SPA + API riêng có gì không ổn?

Kiến trúc kinh điển là một SPA React gọi một REST API riêng. Nó chạy được, nhưng có vài chi phí ẩn:

- **Waterfall**: trình duyệt tải HTML rỗng, tải JS, chạy React, rồi mới bắt đầu `fetch`. Nếu component con lại fetch tiếp sau khi component cha có dữ liệu, ta có chuỗi request nối đuôi nhau, mỗi request tốn một round-trip từ trình duyệt.
- **Lặp code ở hai phía**: type, validation, xử lý lỗi, logic phân quyền hiển thị phải viết hai lần và dễ lệch nhau.
- **Nhiều trạng thái loading**: mỗi component tự quản lý spinner, lỗi, retry.
- **Hai thứ để deploy và đồng bộ version**.

**Meta-framework** (Next.js, Remix, nay là React Router v7 ở "framework mode", SvelteKit, Nuxt...) giải quyết bằng cách gắn **việc tải dữ liệu và xử lý mutation vào route**, chạy trên server. Server ở gần database, nên các query nối đuôi chỉ tốn vài mili giây mạng nội bộ thay vì round-trip từ điện thoại người dùng. Server render HTML có sẵn dữ liệu và gửi về trong một lượt. Phần so sánh CSR/SSR/SSG/ISR đã có bài riêng: [CSR, SSR, SSG, ISR và Next.js](#/frontend/middle/ssr-ssg-csr). Bài này tập trung vào **đường nối giữa UI và backend** bên trong meta-framework và những gì framework thực sự làm bên dưới.

Lưu ý phiên bản: Next.js thay đổi nhanh, nhất là phần cache. Khi phỏng vấn, hãy nói rõ bạn mô tả phiên bản nào. Bài này mô tả App Router ở Next.js 13–15 và ghi chú chỗ hành vi khác nhau.
:::
:::en
## 1. The problem: what's wrong with an SPA + separate API?

The classic architecture is a React SPA calling a separate REST API. It works, but there are hidden costs:

- **Waterfalls**: the browser loads empty HTML, loads JS, runs React, and only then starts `fetch`ing. If a child component fetches again after its parent has data, you get a chain of sequential requests, each costing a round-trip from the browser.
- **Duplicated code on both sides**: types, validation, error handling, and display-level authorization logic get written twice and drift apart.
- **Many loading states**: every component manages its own spinner, errors and retries.
- **Two things to deploy and keep in version sync**.

**Meta-frameworks** (Next.js, Remix, now React Router v7 in "framework mode", SvelteKit, Nuxt...) solve this by attaching **data loading and mutation handling to routes**, running on the server. The server sits near the database, so chained queries cost a few milliseconds of internal network instead of round-trips from the user's phone. The server renders HTML with the data already in it and sends it in one go. CSR/SSR/SSG/ISR are compared in their own article: [CSR, SSR, SSG, ISR and Next.js](#/frontend/middle/ssr-ssg-csr). This one focuses on **the seam between UI and backend** inside a meta-framework and what the framework actually does underneath.

A version note: Next.js changes fast, especially around caching. In interviews, say which version you're describing. This article describes the App Router in Next.js 13–15 and flags where behaviour differs.
:::

:::vi
## 2. Hai mô hình: loader/action và Server Components/Server Actions

**Mô hình loader/action (Remix, React Router v7):**
- Mỗi route export một `loader` (chạy trên server khi có request GET tới route) và một `action` (chạy khi có form submit hoặc mutation không phải GET).
- Component đọc dữ liệu bằng `useLoaderData()`. Sau khi `action` chạy xong, framework **tự động gọi lại các loader** của trang để UI có dữ liệu mới. Đây là cách Remix tránh phải tự quản lý cache phía client.
- `<Form>` của framework hoạt động cả khi JS chưa tải: nó là một `<form>` HTML thật, POST tới server. Khi JS có rồi, framework chặn submit, gọi `fetch`, và cập nhật trang mà không reload. Đây là **progressive enhancement**.
- Các loader của route lồng nhau (nested routes) chạy **song song**, không nối đuôi, vì framework biết trước toàn bộ cây route khớp với URL.

**Mô hình Next.js App Router:**
- Component mặc định là **React Server Component (RSC)**: chạy trên server, có thể `async`, gọi database trực tiếp. Code của nó không được gửi xuống trình duyệt. Chi tiết cơ chế RSC ở bài [React Server Components và Next.js App Router](#/frontend/middle/react-server-components).
- Component có tương tác (state, event handler) đánh dấu `'use client'`.
- **Server Actions** (hàm có `'use server'`) xử lý mutation. Bạn truyền nó vào `<form action={...}>` hoặc gọi từ client component như một hàm bình thường.
- Sau mutation, gọi `revalidatePath()` hoặc `revalidateTag()` để báo framework làm mới cache liên quan.
- **Route Handlers** (`app/api/.../route.ts`) là endpoint HTTP thông thường, dùng cho webhook, API công khai, client mobile.

Pages Router cũ của Next.js dùng `getServerSideProps`/`getStaticProps` và thư mục `pages/api`. Nhiều dự án vẫn đang chạy trên nó, nên cần biết cả hai.

Điểm chung: **mỗi route là một đơn vị fullstack**: dữ liệu, mutation và UI nằm cạnh nhau, và framework lo việc truyền dữ liệu qua mạng.
:::
:::en
## 2. Two models: loader/action and Server Components/Server Actions

**The loader/action model (Remix, React Router v7):**
- Each route exports a `loader` (runs on the server for GET requests to the route) and an `action` (runs on form submits or non-GET mutations).
- Components read data with `useLoaderData()`. After an `action` finishes, the framework **automatically re-runs the page's loaders** so the UI gets fresh data. That's how Remix avoids client-side cache management.
- The framework's `<Form>` works even before JS loads: it's a real HTML `<form>` POSTing to the server. Once JS is there, the framework intercepts the submit, calls `fetch`, and updates the page without a reload. This is **progressive enhancement**.
- Loaders of nested routes run **in parallel**, not sequentially, because the framework knows the whole route tree matching the URL up front.

**The Next.js App Router model:**
- Components are **React Server Components (RSC)** by default: they run on the server, can be `async`, and can query the database directly. Their code is never sent to the browser. RSC mechanics are in [React Server Components and the Next.js App Router](#/frontend/middle/react-server-components).
- Interactive components (state, event handlers) are marked `'use client'`.
- **Server Actions** (functions marked `'use server'`) handle mutations. You pass one to `<form action={...}>` or call it from a client component like a normal function.
- After a mutation, call `revalidatePath()` or `revalidateTag()` to tell the framework to refresh related caches.
- **Route Handlers** (`app/api/.../route.ts`) are ordinary HTTP endpoints, for webhooks, public APIs and mobile clients.

The older Next.js Pages Router uses `getServerSideProps`/`getStaticProps` and a `pages/api` folder. Many projects still run on it, so know both.

What they share: **each route is a fullstack unit**: data, mutations and UI sit side by side, and the framework handles moving data over the network.
:::

:::vi
## 3. Một request vào App Router đi qua những bước nào

Người dùng gõ URL `/projects/42` (lần tải đầu, không phải chuyển trang phía client). Theo thứ tự:

1. **Middleware** (nếu có) chạy trước mọi thứ: đọc cookie, redirect người chưa đăng nhập, rewrite URL. Nó chỉ nên làm việc nhẹ.
2. **Khớp route**: framework tìm các segment khớp URL: `app/layout.tsx`, `app/projects/layout.tsx`, `app/projects/[id]/page.tsx`. Chúng tạo thành **một cây component**: layout bọc layout bọc page.
3. **Render Server Components**: React chạy cây đó trên server. Component `async` được `await`: đây là lúc query database. Khi gặp một **Client Component**, React **không chạy** nó ở bước này, mà ghi một **tham chiếu**: "ở đây là module `rename-form.tsx`, export `RenameForm`, với props này". Props phải serialize được (không truyền được function thường, class instance).
4. **Kết quả là RSC payload** (định dạng mà React gọi là Flight): một mô tả dạng dòng của cây UI đã render, gồm HTML-like elements, dữ liệu props và các tham chiếu tới Client Component. Đây là thứ thực sự đi qua ranh giới server–client.
5. **SSR ra HTML**: để trình duyệt có thứ để hiển thị ngay, server dùng RSC payload để render tiếp các Client Component thành HTML (đúng vậy, Client Component **cũng chạy trên server** một lần để tạo HTML ban đầu, chỉ là không chạy được effect và event).
6. **Streaming**: nếu có `<Suspense>`, server gửi ngay phần HTML bên ngoài boundary kèm fallback, rồi gửi tiếp các đoạn HTML khi dữ liệu bên trong sẵn sàng, trên **cùng một response**. Người dùng thấy khung trang trước, phần chậm hiện sau.
7. **Trình duyệt** nhận HTML (hiển thị ngay), RSC payload (nhúng trong các thẻ script) và tải JS của các Client Component.
8. **Hydration**: React dựng lại cây từ RSC payload, gắn event handler vào HTML có sẵn của Client Component. Code của Server Component không bao giờ có mặt trong bundle.

**Chuyển trang phía client** (bấm `<Link>` sang `/projects/43`) thì khác: trình duyệt **không** tải HTML mới. Router gửi request lấy **RSC payload** của route mới (chỉ các segment thay đổi; layout dùng chung được giữ nguyên, kể cả state của nó), rồi React hòa (reconcile) payload đó vào cây hiện tại. Payload đã tải có thể được giữ trong **router cache** phía client.

Sơ đồ dưới đây tóm tắt lần tải đầu.
:::
:::en
## 3. The steps a request takes through the App Router

A user types `/projects/42` (first load, not a client-side navigation). In order:

1. **Middleware** (if any) runs before everything: reads cookies, redirects signed-out users, rewrites URLs. It should do only light work.
2. **Route matching**: the framework finds the segments matching the URL: `app/layout.tsx`, `app/projects/layout.tsx`, `app/projects/[id]/page.tsx`. They form **one component tree**: layout wrapping layout wrapping page.
3. **Render Server Components**: React runs that tree on the server. `async` components are `await`ed: this is when database queries happen. When it reaches a **Client Component**, React **doesn't run it** at this stage; it records a **reference**: "here goes module `rename-form.tsx`, export `RenameForm`, with these props". Props must be serializable (no plain functions, no class instances).
4. **The result is the RSC payload** (a format React calls Flight): a line-based description of the rendered UI tree, including HTML-like elements, prop data and references to Client Components. This is what actually crosses the server–client boundary.
5. **SSR to HTML**: so the browser has something to show immediately, the server uses the RSC payload to render the Client Components into HTML too (yes, Client Components **also run on the server** once to produce initial HTML; they just can't run effects or handle events there).
6. **Streaming**: with `<Suspense>`, the server immediately sends the HTML outside the boundary plus the fallback, then sends more HTML chunks as the data inside becomes ready, on **the same response**. Users see the page shell first and the slow parts later.
7. **The browser** receives HTML (displayed immediately), the RSC payload (embedded in script tags), and downloads the Client Components' JS.
8. **Hydration**: React rebuilds the tree from the RSC payload and attaches event handlers to the existing Client Component HTML. Server Component code is never in the bundle.

**Client-side navigation** (clicking a `<Link>` to `/projects/43`) is different: the browser **doesn't** load new HTML. The router requests the new route's **RSC payload** (only the changed segments; shared layouts are kept, including their state), and React reconciles it into the current tree. Fetched payloads may be kept in the client-side **router cache**.

The diagram below summarizes the first load.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant M as Middleware
    participant R as "RSC render (server)"
    participant D as Database
    participant S as "SSR (server)"
    B->>M: GET /projects/42
    M->>R: authorized, render layouts + page
    R->>D: await query in async Server Component
    D-->>R: project row (selected fields)
    R->>R: Client Components become references
    R->>S: RSC payload
    S->>S: render Client Components to HTML
    S-->>B: stream HTML shell + Suspense fallbacks
    S-->>B: stream remaining chunks + inline RSC payload
    B->>B: load client JS, hydrate interactive parts
```

```tsx
// app/projects/[id]/page.tsx — Next.js App Router (Server Component)
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { db } from '@/server/db'
import { requireUser } from '@/server/auth'
import { RenameForm } from './rename-form'
import { ActivityFeed } from './activity-feed'

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  // Note: params became a Promise in Next.js 15; older versions pass a plain object.
  const { id } = await params
  const user = await requireUser()

  // Authorization is part of the query: only projects the user belongs to
  const project = await db.project.findFirst({
    where: { id, members: { some: { userId: user.id } } },
    select: { id: true, name: true, updatedAt: true }, // never pass whole DB rows to the client
  })
  if (!project) notFound()

  return (
    <main>
      <h1>{project.name}</h1>
      <RenameForm projectId={project.id} currentName={project.name} />
      {/* slow, independent data streams in later instead of blocking the whole page */}
      <Suspense fallback={<p>Loading activity…</p>}>
        <ActivityFeed projectId={project.id} />
      </Suspense>
    </main>
  )
}
```

:::vi
## 4. Vòng đời của một Server Action

Server Action trông như một lời gọi hàm, nhưng bên dưới là một request HTTP. Hiểu từng bước giúp bạn thấy vì sao nó phải được bảo vệ như một API.

**Lúc build:**
1. Compiler thấy hàm có `'use server'` (đầu file hoặc đầu hàm). Nó gán cho hàm một **action ID** và đăng ký hàm vào bảng tra cứu phía server.
2. Ở bundle client, hàm đó được thay bằng một **stub**: một hàm nhỏ biết cách gửi request kèm ID. Code thật của action không bao giờ có trong bundle.

**Lúc chạy (người dùng bấm "Rename"):**
1. Nếu JS đã tải, React chặn submit, đặt trạng thái `pending`, gom `FormData`.
2. Client gửi **POST tới URL hiện tại**, với một header chứa action ID (trong Next.js là `Next-Action`) và body là các tham số đã serialize (form data).
3. Server kiểm tra request: Next.js so sánh header `Origin` với host để chặn request từ site khác (một lớp chống CSRF), rồi tra action theo ID.
4. Server giải mã tham số và **chạy hàm**: đây là nơi code của bạn xác thực, validate, phân quyền và ghi database.
5. Nếu hàm gọi `revalidatePath`/`revalidateTag`, các mục cache liên quan bị đánh dấu là cũ.
6. **Response** mang về giá trị trả về của action, và nếu trang hiện tại bị revalidate, **kèm luôn RSC payload mới** của trang trong cùng một round-trip. Client không phải gửi thêm request để lấy dữ liệu mới.
7. React cập nhật UI: `useActionState` nhận `state` mới, cây Server Component được thay bằng payload mới.

**Nếu JS chưa tải** (mạng chậm, JS lỗi): `<form>` vẫn là form HTML thật với action trỏ về server, nên trình duyệt gửi POST thông thường và nhận lại trang đầy đủ. Đây là progressive enhancement giống Remix.

Hai điều rút ra:
- **Action ID không phải là bảo mật.** Next.js 15 làm ID khó đoán hơn và loại action không dùng khỏi build, nhưng bất kỳ action nào mà một trang dùng thì client đều biết ID của nó. Ai cũng có thể gửi POST với ID đó và **tham số tuỳ ý**. Vì vậy mỗi action phải tự xác thực, validate và phân quyền.
- **Server Action chạy tuần tự từ một client**: React xếp hàng các lời gọi action từ cùng một trang. Vì vậy dùng Server Action để đọc dữ liệu là sai chỗ: nó chậm và chặn nhau; đọc dữ liệu thuộc về Server Component hoặc loader.
:::
:::en
## 4. The lifecycle of a Server Action

A Server Action looks like a function call, but underneath it's an HTTP request. Understanding each step shows why it must be protected like an API.

**At build time:**
1. The compiler sees a function marked `'use server'` (top of file or top of function). It assigns the function an **action ID** and registers it in a server-side lookup table.
2. In the client bundle, the function is replaced by a **stub**: a small function that knows how to send a request with the ID. The action's real code is never in the bundle.

**At runtime (the user clicks "Rename"):**
1. If JS has loaded, React intercepts the submit, sets the `pending` state, and gathers the `FormData`.
2. The client sends a **POST to the current URL**, with a header carrying the action ID (in Next.js, `Next-Action`) and a body of serialized arguments (form data).
3. The server checks the request: Next.js compares the `Origin` header with the host to reject cross-site requests (a CSRF defence), then looks up the action by ID.
4. The server decodes the arguments and **runs the function**: this is where your code authenticates, validates, authorizes and writes to the database.
5. If the function calls `revalidatePath`/`revalidateTag`, the related cache entries are marked stale.
6. The **response** carries the action's return value and, if the current page was revalidated, **the page's new RSC payload too**, in the same round-trip. The client doesn't need another request for fresh data.
7. React updates the UI: `useActionState` receives the new `state`, and the Server Component tree is replaced by the new payload.

**If JS hasn't loaded** (slow network, JS error): the `<form>` is still a real HTML form whose action points at the server, so the browser sends an ordinary POST and receives a full page back. That's progressive enhancement, like Remix.

Two takeaways:
- **The action ID is not security.** Next.js 15 makes IDs harder to guess and drops unused actions from the build, but for any action a page uses, the client knows its ID. Anyone can POST with that ID and **arbitrary arguments**. So every action must authenticate, validate and authorize on its own.
- **Server Actions from one client run sequentially**: React queues action calls from the same page. That's why using Server Actions to read data is the wrong tool: it's slow and calls block each other; reads belong in Server Components or loaders.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant C as "Client stub"
    participant S as "Next.js server"
    participant D as Database
    U->>C: submit rename form
    C->>S: POST current URL, Next-Action header, form data
    S->>S: check Origin vs host, find action by ID
    S->>S: requireUser, zod safeParse
    S->>D: UPDATE where member role is owner
    D-->>S: count 1
    S->>S: revalidatePath marks page stale
    S->>S: re-render page Server Components
    S-->>C: action result + new RSC payload
    C-->>U: state ok, new name rendered
```

```ts
// app/projects/[id]/actions.ts — Server Action
'use server'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { db } from '@/server/db'
import { requireUser } from '@/server/auth'

const RenameInput = z.object({
  projectId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
})

export type RenameState = { error?: string; ok?: boolean }

export async function renameProject(_prev: RenameState, formData: FormData): Promise<RenameState> {
  // A Server Action is a public POST endpoint: authenticate, validate, authorize — every time
  const user = await requireUser()
  const parsed = RenameInput.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: 'Invalid name' }

  const { count } = await db.project.updateMany({
    where: { id: parsed.data.projectId, members: { some: { userId: user.id, role: 'owner' } } },
    data: { name: parsed.data.name },
  })
  if (count === 0) return { error: 'Not found or not allowed' }

  revalidatePath(`/projects/${parsed.data.projectId}`)
  return { ok: true }
}
```

```tsx
// app/projects/[id]/rename-form.tsx — Client Component
'use client'
import { useActionState } from 'react' // React 19; older setups used useFormState from react-dom
import { renameProject, type RenameState } from './actions'

export function RenameForm({ projectId, currentName }: { projectId: string; currentName: string }) {
  const [state, formAction, pending] = useActionState<RenameState, FormData>(renameProject, {})
  return (
    <form action={formAction}>
      <input type="hidden" name="projectId" value={projectId} />
      <input name="name" defaultValue={currentName} />
      <button disabled={pending}>{pending ? 'Saving…' : 'Rename'}</button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  )
}
```

:::vi
## 5. Cùng tính năng theo kiểu loader/action

Với Remix / React Router v7, luồng cập nhật đơn giản hơn để suy luận: action ghi, rồi framework chạy lại loader. Các bước khi submit:
1. `<Form method="post">` gửi POST tới route (bằng `fetch` nếu JS đã tải, bằng form HTML nếu chưa).
2. Server chạy `action` của route đó.
3. Nếu action trả về redirect, trình duyệt đi tới trang mới. Nếu không, framework **gọi lại các loader** của các route đang hiển thị (song song) để lấy dữ liệu mới.
4. `useLoaderData` nhận dữ liệu mới, UI render lại; `useActionData` nhận giá trị action trả về (ví dụ lỗi validation).

Không có data cache ẩn trên server: mỗi request chạy loader. Muốn cache thì đặt HTTP header (`Cache-Control`) trên response để CDN và trình duyệt cache, theo đúng cách nghĩ ở bài [Cache nhiều tầng](#/fullstack/middle/multi-layer-caching).
:::
:::en
## 5. The same feature in loader/action style

With Remix / React Router v7, the update flow is simpler to reason about: the action writes, then the framework re-runs loaders. The steps on submit:
1. `<Form method="post">` POSTs to the route (via `fetch` if JS has loaded, as an HTML form if not).
2. The server runs that route's `action`.
3. If the action returns a redirect, the browser goes to the new page. Otherwise the framework **re-runs the loaders** of the routes on screen (in parallel) to get fresh data.
4. `useLoaderData` receives the fresh data and the UI re-renders; `useActionData` receives the action's return value (e.g. validation errors).

There's no hidden server data cache: every request runs the loader. To cache, set HTTP headers (`Cache-Control`) on the response so CDNs and browsers cache it, exactly the thinking in [Multi-layer caching](#/fullstack/middle/multi-layer-caching).
:::

```tsx
// The same feature in the loader/action style (Remix / React Router v7 framework mode)
import { Form, useLoaderData, useNavigation } from 'react-router'

export async function loader({ request, params }: { request: Request; params: { id: string } }) {
  const user = await requireUser(request)
  const project = await getProjectForMember(params.id, user.id)
  if (!project) throw new Response('Not found', { status: 404 })
  return { project }
}

export async function action({ request, params }: { request: Request; params: { id: string } }) {
  const user = await requireUser(request)
  const form = await request.formData()
  const result = await renameProjectIfOwner(params.id, user.id, String(form.get('name') ?? ''))
  return result.ok ? { ok: true } : { error: result.error }
  // After the action, the framework re-runs the loaders on this page automatically
}

export default function ProjectRoute() {
  const { project } = useLoaderData<typeof loader>()
  const nav = useNavigation()
  return (
    <Form method="post">
      <input name="name" defaultValue={project.name} />
      <button disabled={nav.state === 'submitting'}>Rename</button>
    </Form>
  )
}
```

:::vi
## 6. Các lớp cache của Next.js (phụ thuộc phiên bản)

Đây là phần thay đổi nhiều nhất giữa các phiên bản. Trong App Router (13–15), tài liệu chính thức mô tả bốn lớp. Biết từng lớp nằm ở đâu và sống bao lâu là chìa khóa để debug "sửa rồi mà UI không đổi":

| Lớp / Layer | Ở đâu / Where | Cache gì / What | Sống bao lâu / Lifetime | Làm mới / Invalidate |
|---|---|---|---|---|
| Request memoization | Server, trong một request / within one request | `fetch` cùng URL và option, hoặc hàm bọc `cache()` của React / same-URL `fetch`, or functions wrapped in React `cache()` | Hết request / Until the request ends | Không cần / Not needed |
| Data Cache | Server, bền qua các request / persistent across requests | Kết quả `fetch` (và hàm bọc API cache của Next) / `fetch` results (and functions wrapped in Next's cache API) | Đến khi revalidate / Until revalidated | `revalidateTag`, `revalidatePath`, `next.revalidate` |
| Full Route Cache | Server | HTML + RSC payload của route render tĩnh / HTML + RSC payload of statically rendered routes | Đến khi deploy mới hoặc revalidate / Until redeploy or revalidation | `revalidatePath`, hoặc route động / or make the route dynamic |
| Router Cache | Trình duyệt, bộ nhớ / Browser memory | RSC payload các segment đã xem / RSC payloads of visited segments | Trong phiên, theo thời hạn / Per session, with expiry | `router.refresh()`, Server Action có revalidate / Server Action that revalidates |

**Khác biệt theo phiên bản cần nhớ:**
- **Next.js 13–14**: `fetch` trong Server Component **mặc định được cache** trong Data Cache, và route không dùng dữ liệu động (cookie, header, search params) được **render tĩnh lúc build** vào Full Route Cache. Router Cache giữ cả trang động một khoảng thời gian. Rất nhiều người bất ngờ vì "dữ liệu không cập nhật".
- **Next.js 15**: đổi mặc định: `fetch` và GET Route Handler **không cache** trừ khi bạn bật (`cache: 'force-cache'`, `next: { revalidate }`), và Router Cache mặc định không giữ segment page cho trang động.
- **Các phiên bản sau** tiếp tục đưa ra mô hình cache khai báo rõ ràng hơn (ví dụ directive `'use cache'`). Hãy đọc tài liệu đúng phiên bản dự án đang dùng thay vì nhớ mặc định.
- **Query database trực tiếp** (Prisma, Drizzle...) không đi qua `fetch`, nên không vào Data Cache theo cách của `fetch`; nhưng nếu route bị render tĩnh, kết quả query vẫn bị "đóng băng" trong Full Route Cache. Đây là cái bẫy hay gặp ở bản 13–14.

**Đi qua luồng đổi tên** (giả sử Next.js 14, route `/projects/42` có dùng `cookies()` nên là route động, dữ liệu đọc bằng `fetch` có tag `project-42`):

| Bước | Database | Data Cache (tag `project-42`) | Router Cache của người dùng |
|---|---|---|---|
| 1. Người dùng mở trang | "Alpha" | nạp "Alpha" | lưu payload "Alpha" |
| 2. Gửi action, UPDATE | "Beta" | vẫn "Alpha" | "Alpha" |
| 3a. Action **quên** revalidate | "Beta" | "Alpha": lần render sau vẫn đọc bản cũ | "Alpha" |
| 3b. Action gọi `revalidateTag('project-42')` | "Beta" | đánh dấu cũ, render lại đọc "Beta" | payload mới "Beta" đi kèm response của action |
| 4. Người dùng khác mở trang (sau 3b) | "Beta" | "Beta" | (của họ) "Beta" |

Bảng cho thấy vì sao revalidate là việc **bắt buộc** khi có cache, và vì sao response của Server Action trả kèm payload mới: để người vừa sửa thấy ngay kết quả (read-your-writes) mà không cần request thứ hai.
:::
:::en
## 6. Next.js caching layers (version-dependent)

This is what changes most between versions. In the App Router (13–15), the official docs describe four layers. Knowing where each lives and how long it lasts is the key to debugging "I changed it but the UI didn't update":

| Lớp / Layer | Ở đâu / Where | Cache gì / What | Sống bao lâu / Lifetime | Làm mới / Invalidate |
|---|---|---|---|---|
| Request memoization | Server, trong một request / within one request | `fetch` cùng URL và option, hoặc hàm bọc `cache()` của React / same-URL `fetch`, or functions wrapped in React `cache()` | Hết request / Until the request ends | Không cần / Not needed |
| Data Cache | Server, bền qua các request / persistent across requests | Kết quả `fetch` (và hàm bọc API cache của Next) / `fetch` results (and functions wrapped in Next's cache API) | Đến khi revalidate / Until revalidated | `revalidateTag`, `revalidatePath`, `next.revalidate` |
| Full Route Cache | Server | HTML + RSC payload của route render tĩnh / HTML + RSC payload of statically rendered routes | Đến khi deploy mới hoặc revalidate / Until redeploy or revalidation | `revalidatePath`, hoặc route động / or make the route dynamic |
| Router Cache | Trình duyệt, bộ nhớ / Browser memory | RSC payload các segment đã xem / RSC payloads of visited segments | Trong phiên, theo thời hạn / Per session, with expiry | `router.refresh()`, Server Action có revalidate / Server Action that revalidates |

**Version differences to remember:**
- **Next.js 13–14**: `fetch` in Server Components is **cached by default** in the Data Cache, and routes that use no dynamic data (cookies, headers, search params) are **statically rendered at build time** into the Full Route Cache. The Router Cache keeps even dynamic pages for a while. Many people are surprised that "the data doesn't update".
- **Next.js 15**: defaults changed: `fetch` and GET Route Handlers are **not cached** unless you opt in (`cache: 'force-cache'`, `next: { revalidate }`), and the Router Cache doesn't keep page segments of dynamic pages by default.
- **Later versions** keep introducing a more explicit, declarative caching model (e.g. the `'use cache'` directive). Read the docs for the exact version your project uses instead of memorizing defaults.
- **Direct database queries** (Prisma, Drizzle...) don't go through `fetch`, so they don't enter the Data Cache the way `fetch` does; but if the route is statically rendered, the query result is still "frozen" in the Full Route Cache. A classic trap in 13–14.

**Walking through the rename flow** (assume Next.js 14, route `/projects/42` uses `cookies()` so it's dynamic, and the data is read via `fetch` tagged `project-42`):

| Step | Database | Data Cache (tag `project-42`) | User's Router Cache |
|---|---|---|---|
| 1. User opens the page | "Alpha" | loads "Alpha" | stores "Alpha" payload |
| 2. Action runs, UPDATE | "Beta" | still "Alpha" | "Alpha" |
| 3a. Action **forgets** to revalidate | "Beta" | "Alpha": the next render still reads the old copy | "Alpha" |
| 3b. Action calls `revalidateTag('project-42')` | "Beta" | marked stale, re-render reads "Beta" | new "Beta" payload arrives with the action response |
| 4. Another user opens the page (after 3b) | "Beta" | "Beta" | (theirs) "Beta" |

The table shows why revalidation is **mandatory** once caching is on, and why the Server Action response carries the new payload: so the editor sees the result immediately (read-your-writes) without a second request.
:::

```mermaid
flowchart TD
    A["Request for /projects/42"] --> B{"Router Cache in browser has fresh segment?"}
    B -- "Yes" --> Z["Render from memory, no request"]
    B -- "No" --> C{"Full Route Cache has static render?"}
    C -- "Yes" --> Y["Serve stored HTML / RSC payload"]
    C -- "No" --> D["Render Server Components"]
    D --> E{"fetch result in Data Cache?"}
    E -- "Yes" --> F["Use cached data"]
    E -- "No" --> G["Call data source, store if cacheable"]
    F --> H["RSC payload + HTML to client"]
    G --> H
    R["revalidatePath / revalidateTag"] -. "marks stale" .-> C
    R -. "marks stale" .-> E
```

:::vi
## 7. Ranh giới server–client: chỗ dễ sai nhất

Trong meta-framework, file server và file client nằm cạnh nhau, dùng chung ngôn ngữ. Điều đó tiện nhưng làm **ranh giới trở nên vô hình**. Những điều cần nắm:

**Dữ liệu đi qua ranh giới phải serialize được và sẽ bị lộ.** Như mục 3 đã thấy, props của Client Component nằm nguyên trong RSC payload, tức là trong HTML gửi tới trình duyệt. Truyền cả object `user` từ database là gửi luôn `passwordHash` và trường nội bộ. Luôn `select` đúng trường cần, hoặc map sang DTO.

**Server Action và loader/action là endpoint công khai.** Một hàm chỉ được gọi từ nút "admin" vẫn có thể bị người khác gọi với tham số tuỳ ý. Mỗi action phải tự: xác thực (ai đang gọi), validate input (TypeScript không kiểm tra lúc chạy), và phân quyền theo đối tượng (người này có quyền với project *này* không). Xem thêm [Bảo mật fullstack](#/fullstack/senior/fullstack-security).

**Biến môi trường**: trong Next.js, biến có tiền tố `NEXT_PUBLIC_` được nhúng vào bundle client lúc build; các biến khác chỉ đọc được trên server. Đặt nhầm secret với tiền tố đó là lộ secret.

**Chặn import nhầm**: package `server-only` (import ở đầu file) khiến build lỗi nếu file đó bị kéo vào bundle client. Dùng cho module truy cập database, secret.

**Closure trong Server Action**: nếu định nghĩa Server Action inline bên trong Server Component và dùng biến từ scope bên ngoài, framework phải gửi giá trị đó xuống client rồi nhận lại khi gọi. Next.js mã hoá các giá trị này, nhưng nguyên tắc an toàn vẫn là: đừng tin bất kỳ giá trị nào quay về từ client, kiểm tra lại quyền trong action.
:::
:::en
## 7. The server–client boundary: where mistakes happen

In a meta-framework, server and client files sit side by side in the same language. Convenient, but it makes **the boundary invisible**. What to know:

**Data crossing the boundary must be serializable and will be exposed.** As section 3 showed, Client Component props sit verbatim in the RSC payload, i.e. in the HTML sent to the browser. Passing a whole `user` object from the database ships its `passwordHash` and internal fields too. Always `select` the fields you need, or map to a DTO.

**Server Actions and loaders/actions are public endpoints.** A function only called from an "admin" button can still be called by others with arbitrary arguments. Every action must itself: authenticate (who is calling), validate input (TypeScript doesn't check at runtime), and authorize per object (may this user touch *this* project). See also [Fullstack security](#/fullstack/senior/fullstack-security).

**Environment variables**: in Next.js, variables prefixed `NEXT_PUBLIC_` are inlined into the client bundle at build time; others are readable only on the server. Putting a secret behind that prefix leaks it.

**Blocking wrong imports**: the `server-only` package (imported at the top of a file) makes the build fail if that file gets pulled into the client bundle. Use it for modules that touch the database or secrets.

**Closures in Server Actions**: if you define a Server Action inline inside a Server Component and it uses variables from the outer scope, the framework must send those values to the client and receive them back on invocation. Next.js encrypts them, but the safe principle stands: trust nothing that comes back from the client, and re-check permissions in the action.
:::

:::vi
## 8. Thực tế: khi nào dùng, khi nào không

**Nên dùng meta-framework khi:**
- Sản phẩm chủ yếu là web, team nhỏ đến vừa, muốn một codebase và một lần deploy.
- Cần SEO và tải trang đầu nhanh (trang marketing, e-commerce, nội dung).
- Logic backend chủ yếu là CRUD quanh UI.

**Cân nhắc tách backend riêng khi:**
- Có nhiều client (mobile app, đối tác, public API). Bạn vẫn cần một API ổn định, có version; Server Action không phải là API công khai và ID của nó có thể đổi sau mỗi build.
- Backend có workload nặng: job dài, xử lý hàng đợi, WebSocket lâu dài. Các nền tảng serverless thường giới hạn thời gian chạy và không giữ kết nối lâu.
- Team backend và frontend tách biệt, release theo nhịp riêng.

Mô hình phổ biến ở quy mô vừa: Next.js đóng vai **BFF** (xem [Backend for Frontend](#/fullstack/senior/bff)): render UI và gọi các service backend phía sau, còn domain logic nằm ở backend riêng.

**Lưu ý vận hành:**
- **Runtime**: Node.js runtime có đầy đủ API Node; Edge runtime nhẹ hơn nhưng thiếu một số API Node và driver database truyền thống có thể không chạy. Middleware của Next.js trước đây chỉ chạy trên Edge runtime; hỗ trợ Node runtime cho middleware được bổ sung ở các bản gần đây, hãy kiểm tra phiên bản.
- **Kết nối database từ serverless**: mỗi instance mở connection riêng, dễ làm cạn connection của database. Dùng pooler (PgBouncer hoặc dịch vụ tương đương) hoặc driver qua HTTP. Xem [Connection pool](#/backend/middle/connection-pooling).
- **Version skew**: sau một lần deploy, tab trình duyệt cũ có thể gọi Server Action mà ID đã đổi, hoặc xin RSC payload cho bản build không còn tồn tại. Cần xử lý lỗi này ở client (thường là reload trang), và một số nền tảng hỗ trợ giữ bản build cũ một thời gian để giảm lỗi.
:::
:::en
## 8. In practice: when to use it and when not

**Use a meta-framework when:**
- The product is mainly web, the team is small to mid-sized, and you want one codebase and one deploy.
- You need SEO and a fast first load (marketing, e-commerce, content).
- Backend logic is mostly CRUD around the UI.

**Consider a separate backend when:**
- There are many clients (mobile apps, partners, public API). You still need a stable, versioned API; Server Actions aren't a public API and their IDs may change on every build.
- The backend has heavy workloads: long jobs, queue processing, long-lived WebSockets. Serverless platforms usually cap execution time and don't hold connections.
- Backend and frontend teams are separate and release on their own cadence.

A common mid-scale pattern: Next.js acts as a **BFF** (see [Backend for Frontend](#/fullstack/senior/bff)): it renders UI and calls backend services behind it, while domain logic lives in a separate backend.

**Operational notes:**
- **Runtimes**: the Node.js runtime has the full Node API; the Edge runtime is lighter but lacks some Node APIs, and traditional database drivers may not work there. Next.js middleware used to run only on the Edge runtime; Node runtime support for middleware arrived in recent versions, so check yours.
- **Database connections from serverless**: each instance opens its own connections, easily exhausting the database's limit. Use a pooler (PgBouncer or an equivalent service) or an HTTP-based driver. See [Connection pooling](#/backend/middle/connection-pooling).
- **Version skew**: after a deploy, an old browser tab may call a Server Action whose ID changed, or request an RSC payload for a build that no longer exists. Handle this on the client (usually by reloading), and some platforms can keep old builds alive for a while to reduce errors.
:::

:::vi
## 9. Lỗi hay gặp

- **Chỉ kiểm tra quyền ở UI** (ẩn nút) mà không kiểm tra trong Server Action/action. Đây là lỗ hổng IDOR kinh điển.
- **Truyền nguyên object từ database xuống Client Component**, làm lộ trường nhạy cảm qua RSC payload.
- **Waterfall phía server**: `await` tuần tự các query độc lập trong một Server Component, hoặc component cha `await` xong mới render component con cũng `await`. Dùng `Promise.all`, hoặc tách thành component con bọc `<Suspense>` để stream từng phần.
- **Đánh dấu `'use client'` quá cao** trong cây component, làm cả cây thành client, mất lợi ích của RSC và tăng bundle.
- **Không gọi revalidate sau mutation** khi có cache, khiến UI hiển thị dữ liệu cũ; hoặc ngược lại, revalidate cả site sau mỗi thay đổi nhỏ.
- **Mang giả định cache của phiên bản này sang phiên bản khác** khi nâng cấp Next.js.
- **Dùng Server Action để đọc dữ liệu**: chúng chạy tuần tự và dùng POST, không phù hợp cho việc đọc.
- **Coi Server Action như API cho mobile app**. Endpoint của nó là chi tiết nội bộ của framework.
:::
:::en
## 9. Common mistakes

- **Checking permissions only in the UI** (hiding buttons) and not inside the Server Action/action. The classic IDOR vulnerability.
- **Passing whole database objects to Client Components**, exposing sensitive fields through the RSC payload.
- **Server-side waterfalls**: `await`ing independent queries one after another in a Server Component, or a parent `await`ing before rendering a child that also `await`s. Use `Promise.all`, or split into child components wrapped in `<Suspense>` to stream them.
- **Putting `'use client'` too high** in the tree, turning the whole subtree into client code, losing RSC benefits and growing the bundle.
- **Not revalidating after a mutation** when caching is on, so the UI shows stale data; or the opposite, revalidating the whole site after every small change.
- **Carrying caching assumptions from one version to another** when upgrading Next.js.
- **Using Server Actions to read data**: they run sequentially and use POST, a poor fit for reads.
- **Treating Server Actions as an API for mobile apps**. Their endpoints are framework internals.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Server Action hoạt động thế nào bên dưới? Có cần kiểm tra quyền trong đó không? / How do Server Actions work under the hood? Do you need authorization checks inside them?</summary>

:::vi
Khi build, compiler gán cho mỗi hàm `'use server'` một action ID, đăng ký nó ở server và thay nó trong bundle client bằng một stub. Khi gọi, stub gửi POST tới URL hiện tại, kèm header chứa action ID và tham số đã serialize. Server kiểm tra Origin, tra hàm theo ID, chạy nó, và nếu có revalidate thì trả kèm RSC payload mới trong cùng response. Vì đó là endpoint HTTP thật và client biết ID, ai cũng có thể gọi với tham số bất kỳ, nên bắt buộc xác thực, validate input bằng schema và kiểm tra quyền trên đúng đối tượng ngay trong action. Ẩn nút trên giao diện không phải là bảo mật.
:::
:::en
At build time, the compiler gives each `'use server'` function an action ID, registers it on the server and replaces it in the client bundle with a stub. When called, the stub POSTs to the current URL with a header carrying the action ID and the serialized arguments. The server checks the Origin, looks up the function by ID, runs it, and if it revalidated, returns the new RSC payload in the same response. Because it's a real HTTP endpoint and the client knows the ID, anyone can call it with any arguments, so you must authenticate, validate input with a schema and authorize against the specific object inside the action. Hiding a button is not security.
:::

</details>

<details>
<summary>Q2. Server Component và Client Component khác nhau thế nào khi render? Client Component có chạy trên server không? / How do Server and Client Components differ at render time? Do Client Components run on the server?</summary>

:::vi
Server Component chỉ chạy trên server, có thể `async` và gọi database; code của nó không vào bundle. Khi React render cây trên server, gặp Client Component thì nó ghi một tham chiếu tới module cùng props đã serialize vào RSC payload. Sau đó, để có HTML ban đầu, server vẫn render Client Component thành HTML một lần (SSR), nhưng không chạy effect hay gắn event. Trên trình duyệt, JS của Client Component được tải và hydrate để có tương tác. Vì vậy Client Component chạy ở cả hai nơi, còn Server Component chỉ ở server. Hệ quả: props truyền cho Client Component phải serialize được và sẽ hiển hiện trong HTML.
:::
:::en
Server Components run only on the server, can be `async` and query the database; their code never enters the bundle. When React renders the tree on the server and reaches a Client Component, it writes a reference to the module plus serialized props into the RSC payload. Then, for initial HTML, the server still renders Client Components to HTML once (SSR) but doesn't run effects or attach events. In the browser, the Client Component's JS loads and hydrates for interactivity. So Client Components run in both places, Server Components only on the server. Consequence: props passed to Client Components must be serializable and will be visible in the HTML.
:::

</details>

<details>
<summary>Q3. So sánh mô hình loader/action của Remix với Server Components của Next.js / Compare Remix's loader/action model with Next.js Server Components</summary>

:::vi
Remix gắn dữ liệu theo route: mỗi route có một loader chạy trên server, các loader lồng nhau chạy song song, và sau mỗi action framework tự gọi lại loader để làm mới UI. Không có data cache ẩn; cache bằng HTTP header. Mô hình dễ suy luận, dựa nhiều vào chuẩn web. Next.js App Router cho phép fetch ở bất kỳ Server Component nào, gửi ít JS hơn vì code server không xuống client, và cập nhật sau mutation bằng revalidate kèm payload mới trong response của action; đổi lại phải cẩn thận với waterfall và hiểu bốn lớp cache, vốn có mặc định khác nhau giữa các phiên bản. Cả hai đều hỗ trợ form chạy được khi chưa có JS.
:::
:::en
Remix attaches data to routes: each route has a loader running on the server, nested loaders run in parallel, and after every action the framework re-runs loaders to refresh the UI. There's no hidden data cache; caching is via HTTP headers. It's easy to reason about and leans on web standards. The Next.js App Router lets any Server Component fetch, ships less JS since server code never reaches the client, and updates after mutations via revalidation with the new payload in the action response; in exchange you must watch for waterfalls and understand four cache layers whose defaults differ between versions. Both support forms that work without JS.
:::

</details>

<details>
<summary>Q4. Người dùng sửa tên project, bấm lưu thành công, nhưng trang vẫn hiển thị tên cũ. Bạn debug thế nào? / A user renames a project, the save succeeds, but the page still shows the old name. How do you debug it?</summary>

:::vi
Đầu tiên xác nhận database đã đổi thật và xác định phiên bản Next.js. Sau đó kiểm tra từng lớp: action có gọi `revalidatePath`/`revalidateTag` đúng đường dẫn hoặc tag mà trang dùng không; dữ liệu có bị cache trong Data Cache không (ở 13–14 `fetch` mặc định được cache); route có bị render tĩnh vào Full Route Cache không (trang không dùng dữ liệu động ở 13–14 sẽ tĩnh, kể cả query DB trực tiếp); Router Cache phía client có giữ payload cũ không (thử reload cứng hoặc `router.refresh()`). Cuối cùng kiểm tra CDN có cache HTML với `Cache-Control` quá dài không. Sửa đúng lớp đang giữ dữ liệu cũ, thay vì tắt cache toàn bộ.
:::
:::en
First confirm the database actually changed and identify the Next.js version. Then check each layer: does the action call `revalidatePath`/`revalidateTag` with the path or tag the page uses; is the data cached in the Data Cache (in 13–14 `fetch` is cached by default); was the route statically rendered into the Full Route Cache (pages without dynamic data in 13–14 become static, even with direct DB queries); is the client Router Cache holding the old payload (try a hard reload or `router.refresh()`). Finally check whether a CDN caches the HTML with an overly long `Cache-Control`. Fix the layer actually holding stale data rather than disabling caching everywhere.
:::

</details>

<details>
<summary>Q5. Khi nào bạn không dùng Next.js làm backend chính? / When would you not use Next.js as your main backend?</summary>

:::vi
Khi có nhiều client ngoài web cần một API ổn định và có version, khi có workload chạy lâu như xử lý hàng đợi, job nền, WebSocket giữ kết nối, hoặc khi domain logic phức tạp và team backend tách riêng. Lúc đó tôi để Next.js làm lớp UI và BFF, còn domain logic ở service riêng, giao tiếp qua API có hợp đồng rõ ràng. Tôi cũng cân nhắc nền tảng deploy: trên serverless phải xử lý giới hạn thời gian chạy và số connection database.
:::
:::en
When there are many non-web clients needing a stable, versioned API, when there are long-running workloads like queue processing, background jobs or persistent WebSockets, or when domain logic is complex and the backend team is separate. Then I keep Next.js as the UI and BFF layer and put domain logic in separate services behind a clearly contracted API. I also consider the deployment platform: on serverless you must handle execution time limits and database connection counts.
:::

</details>

<details>
<summary>Q6. Đoạn code sau có vấn đề gì? / What's wrong with this code?</summary>

```tsx
// app/settings/page.tsx
export default async function Settings() {
  const user = await db.user.findUnique({ where: { id: await currentUserId() } })
  const plan = await getPlan(user!.planId)
  const invoices = await getInvoices(user!.id)
  return <SettingsClient user={user} plan={plan} invoices={invoices} />
}
```

:::vi
Có hai vấn đề. Thứ nhất, `user` được truyền nguyên xuống Client Component, nên mọi trường (có thể gồm `passwordHash`, token, trường nội bộ) bị serialize vào RSC payload và có mặt trong HTML; phải `select` các trường cần thiết. Thứ hai, `getPlan` và `getInvoices` không phụ thuộc nhau nhưng được `await` tuần tự, tạo waterfall phía server; nên chạy song song bằng `Promise.all`, hoặc tách phần hoá đơn thành component riêng bọc `<Suspense>` để trang hiển thị và stream hoá đơn sau.
:::
:::en
Two problems. First, `user` is passed whole to a Client Component, so every field (possibly `passwordHash`, tokens, internal fields) is serialized into the RSC payload and present in the HTML; `select` only the needed fields. Second, `getPlan` and `getInvoices` are independent but `await`ed sequentially, creating a server-side waterfall; run them in parallel with `Promise.all`, or move invoices into their own component wrapped in `<Suspense>` so the page renders and streams invoices later.
:::

</details>

:::vi
## 11. Tóm tắt

- Meta-framework gắn tải dữ liệu và mutation vào route, chạy trên server gần database, giảm waterfall và lặp code giữa FE và BE.
- Một request App Router: middleware → khớp route → render Server Components (Client Component thành tham chiếu) → RSC payload → SSR ra HTML → streaming → hydration. Chuyển trang phía client chỉ tải RSC payload.
- Server Action là POST tới URL hiện tại kèm action ID; response trả kết quả cùng payload mới nếu có revalidate. ID không phải bảo mật: luôn xác thực, validate, phân quyền.
- Remix/React Router: action ghi rồi framework chạy lại loader; cache bằng HTTP header.
- Next.js có bốn lớp cache (memoization, Data Cache, Full Route Cache, Router Cache) với mặc định khác nhau giữa 13–14 và 15; debug dữ liệu cũ theo từng lớp.
- Dữ liệu qua ranh giới server–client nằm trong HTML: chỉ gửi trường cần thiết, dùng `server-only` để chặn import nhầm.
- Cần API cho nhiều client hoặc workload nặng thì tách backend, để meta-framework làm UI/BFF.
:::
:::en
## 11. Summary

- Meta-frameworks attach data loading and mutations to routes, running on the server near the database, reducing waterfalls and FE/BE duplication.
- An App Router request: middleware → route matching → render Server Components (Client Components become references) → RSC payload → SSR to HTML → streaming → hydration. Client navigation fetches only the RSC payload.
- A Server Action is a POST to the current URL with an action ID; the response returns the result plus a new payload if revalidated. The ID isn't security: always authenticate, validate, authorize.
- Remix/React Router: the action writes, then the framework re-runs loaders; caching via HTTP headers.
- Next.js has four cache layers (memoization, Data Cache, Full Route Cache, Router Cache) with defaults that differ between 13–14 and 15; debug stale data layer by layer.
- Data crossing the server–client boundary sits in the HTML: send only needed fields and use `server-only` to block wrong imports.
- If you need an API for many clients or heavy workloads, split out the backend and keep the meta-framework as UI/BFF.
:::
