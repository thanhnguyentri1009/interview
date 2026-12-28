---
title_vi: "Frontend system design: autocomplete, news feed, chat"
title_en: "Frontend system design: autocomplete, news feed, chat"
summary_vi: "Vòng frontend system design kiểm tra khả năng thiết kế một tính năng phức tạp từ yêu cầu đến component, dữ liệu, API, tối ưu và accessibility. Bài này đưa ra một khung trả lời có cấu trúc rồi áp dụng chi tiết vào ba đề kinh điển, mỗi đề có sơ đồ và cơ chế được mổ xẻ từng bước: debounce, hủy request và cache trong autocomplete; chuẩn hóa dữ liệu, phân trang cursor và virtualization trong news feed; outbox, ack, seq và kết nối lại trong chat."
summary_en: "The frontend system design round tests whether you can design a complex feature from requirements to components, data, APIs, optimizations and accessibility. This gives a structured answer framework and applies it in detail to three classic prompts, each with diagrams and mechanisms dissected step by step: debouncing, request cancellation and caching in autocomplete; data normalization, cursor pagination and virtualization in a news feed; the outbox, acks, sequence numbers and reconnection in chat."
tags: system-design, frontend, interview, architecture, performance, senior
---

:::vi
## 1. Vòng frontend system design kiểm tra điều gì?

Khác với system design backend (sharding, load balancer, database), vòng **frontend system design** tập trung vào **phía client**: cấu trúc component, luồng dữ liệu, state, giao tiếp với server, hiệu năng trên thiết bị thật, khả năng dùng ngoài điều kiện lý tưởng (mạng chậm, offline), và accessibility. Đề thường mở: "Thiết kế ô tìm kiếm có gợi ý", "Thiết kế news feed như Facebook", "Thiết kế ứng dụng chat".

Người phỏng vấn không tìm một đáp án đúng duy nhất. Họ chấm:
- Bạn có **làm rõ yêu cầu** trước khi lao vào giải pháp không.
- Bạn có **cấu trúc** câu trả lời và quản lý thời gian không.
- Bạn có nêu **trade-off** và lý do chọn không.
- Bạn có đi **đủ sâu** ở phần quan trọng nhất của đề: với autocomplete là xử lý request theo thời gian; với feed là render danh sách dài; với chat là realtime và đồng bộ. "Đủ sâu" nghĩa là giải thích được cơ chế từng bước, không chỉ gọi tên kỹ thuật.

Phương pháp chung cho system design xem [System design: phương pháp tiếp cận](#/cs-foundations/senior/system-design-basics); thiết kế end-to-end có cả backend xem [Thiết kế sản phẩm fullstack](#/fullstack/senior/fullstack-system-design).
:::
:::en
## 1. What does the frontend system design round test?

Unlike backend system design (sharding, load balancers, databases), the **frontend system design** round focuses on **the client**: component structure, data flow, state, communication with the server, performance on real devices, behavior in non-ideal conditions (slow networks, offline) and accessibility. Prompts are open-ended: "Design a search box with suggestions", "Design a news feed like Facebook's", "Design a chat app".

The interviewer isn't looking for one right answer. They assess whether:
- You **clarify requirements** before jumping into solutions.
- You **structure** the answer and manage time.
- You state **trade-offs** and the reasons for your choices.
- You go **deep enough** on the part that matters most: request handling over time for autocomplete, long-list rendering for a feed, realtime and sync for chat. "Deep enough" means explaining the mechanism step by step, not just naming techniques.

For the general system design method see [System design: how to approach it](#/cs-foundations/senior/system-design-basics); for end-to-end design including the backend see [Designing a fullstack product](#/fullstack/senior/fullstack-system-design).
:::

:::vi
## 2. Khung trả lời 5 bước

Với một buổi khoảng 45 đến 60 phút, phân bổ thời gian gần như sau:

1. **Yêu cầu (khoảng 5 đến 10 phút)**: chức năng (người dùng làm được gì), phi chức năng (hiệu năng, thiết bị, mạng, offline, quốc tế hóa, accessibility), phạm vi (cái gì **không** làm). Hỏi về quy mô: bao nhiêu item, tần suất cập nhật, bao nhiêu người dùng đồng thời trong một phòng chat.
2. **Kiến trúc và component (khoảng 10 phút)**: vẽ sơ đồ khối: các component UI, controller/store, lớp dữ liệu (cache, API client, kết nối realtime), server. Nói rõ **ai sở hữu state nào**: state của server (dữ liệu được cache), state của UI (đang mở, đang highlight), state của URL.
3. **Data model và API (khoảng 10 phút)**: hình dạng dữ liệu phía client (chuẩn hóa thế nào), API giữa client và server (REST, GraphQL, WebSocket, SSE), phân trang, định dạng lỗi.
4. **Tối ưu (khoảng 10 đến 15 phút)**: hiệu năng mạng, render, bộ nhớ; trải nghiệm khi mạng kém. Đây là phần đào sâu: chọn một hai cơ chế quan trọng nhất và giải thích từng bước.
5. **Accessibility và edge cases (khoảng 5 phút)**: bàn phím, screen reader, i18n/RTL, lỗi, race condition, bảo mật (XSS).

Mẹo: nói to suy nghĩ, viết yêu cầu ra bảng, và hỏi người phỏng vấn muốn đào sâu phần nào. Sơ đồ khối ở bước 2 thường có cùng một hình dạng cho mọi đề, như dưới đây; khác biệt nằm ở lớp dữ liệu và kênh giao tiếp.
:::
:::en
## 2. A 5-step answer framework

For a 45–60 minute session, roughly allocate:

1. **Requirements (about 5–10 min)**: functional (what users can do), non-functional (performance, devices, network, offline, i18n, accessibility), scope (what you will **not** build). Ask about scale: how many items, how often data changes, how many concurrent users in a chat room.
2. **Architecture and components (about 10 min)**: draw a block diagram: UI components, controller/store, data layer (cache, API client, realtime connection), server. State clearly **who owns which state**: server state (cached data), UI state (open, highlighted), URL state.
3. **Data model and API (about 10 min)**: the client-side data shape (how it's normalized), the client–server API (REST, GraphQL, WebSocket, SSE), pagination, error format.
4. **Optimizations (about 10–15 min)**: network, rendering and memory performance; experience on bad networks. This is the deep dive: pick the one or two most important mechanisms and explain them step by step.
5. **Accessibility and edge cases (about 5 min)**: keyboard, screen readers, i18n/RTL, errors, race conditions, security (XSS).

Tips: think out loud, write requirements on the board, and ask which part the interviewer wants to go deep on. The block diagram in step 2 usually has the same shape for every prompt, as below; the differences lie in the data layer and the communication channel.
:::

```mermaid
flowchart LR
    subgraph UI["UI components"]
        V["View components"]
        C["Controller: UI state"]
    end
    subgraph Data["Client data layer"]
        S["Normalized store / query cache"]
        A["API client: dedupe, cancel, retry"]
        RT["Realtime channel (optional)"]
        L["Local persistence (optional)"]
    end
    V <--> C
    C <--> S
    S <--> A
    S <--> RT
    S <--> L
    A <--> SRV["Server APIs"]
    RT <--> SRV
```

:::vi
## 3. Case 1: Autocomplete (typeahead)

**Yêu cầu.** Người dùng gõ, hiện tối đa khoảng 5 đến 10 gợi ý; chọn bằng chuột hoặc bàn phím; gợi ý có thể là text hoặc rich (ảnh, danh mục). Phi chức năng: phản hồi nhanh khi gõ, không gửi request thừa, chạy tốt trên mobile, accessibility đầy đủ. Cần hỏi: dữ liệu nhỏ có thể lọc ở client hay phải gọi server? Component có tái sử dụng cho nhiều nơi không (khi đó cần API cấu hình được)?

**Kiến trúc.**
- `Autocomplete` (controller): giữ query, trạng thái mở/đóng, chỉ số đang được highlight.
- `Input`: ô nhập. `ResultsList` + `ResultItem`: danh sách gợi ý, item tùy biến qua prop `renderItem`.
- **Cache**: `Map<query, results>` trong bộ nhớ, có giới hạn kích thước.
- **Data source**: hàm `fetchSuggestions(query, { signal })` được truyền vào, để component không phụ thuộc API cụ thể.

**Data model và API.** `GET /suggestions?q=iph&limit=8` trả về `{ query, items: [{ id, label, type, thumbnailUrl }] }`. Trả kèm `query` để client kiểm tra kết quả có khớp query hiện tại không. Response nên cache được ở CDN với thời gian ngắn, vì query phổ biến lặp lại giữa rất nhiều người dùng.
:::
:::en
## 3. Case 1: Autocomplete (typeahead)

**Requirements.** As the user types, show up to about 5–10 suggestions; select by mouse or keyboard; suggestions may be text or rich (images, categories). Non-functional: fast feedback while typing, no wasted requests, works well on mobile, fully accessible. Ask: is the data small enough to filter on the client, or must we call a server? Is the component reused in many places (then it needs a configurable API)?

**Architecture.**
- `Autocomplete` (controller): holds the query, open/closed state and highlighted index.
- `Input`: the text field. `ResultsList` + `ResultItem`: the suggestion list, items customizable via a `renderItem` prop.
- **Cache**: an in-memory, size-bounded `Map<query, results>`.
- **Data source**: a `fetchSuggestions(query, { signal })` function passed in, so the component doesn't depend on a specific API.

**Data model and API.** `GET /suggestions?q=iph&limit=8` returns `{ query, items: [{ id, label, type, thumbnailUrl }] }`. Echoing `query` lets the client check whether a result matches the current query. Responses should be cacheable at the CDN for a short time, since popular queries repeat across many users.
:::

:::vi
### Phần đào sâu: xử lý request theo thời gian

Ba cơ chế phối hợp với nhau, và cách tốt nhất để giải thích là đi theo dòng thời gian người dùng gõ "iphone", rồi xóa một ký tự:

1. **Debounce** (khoảng 200 đến 300 ms): mỗi phím bấm hủy hẹn giờ cũ và đặt hẹn giờ mới. Chỉ khi người dùng ngừng gõ đủ lâu, hẹn giờ mới kịp chạy và request mới được gửi. Gõ liền "iphone" sinh 6 phím nhưng chỉ có thể 1 hoặc 2 request.
2. **Hủy request cũ** bằng `AbortController`: khi một request mới sắp được gửi, request trước đó (nếu chưa xong) bị hủy. Điều này chống **race condition**: response không về theo thứ tự gửi, nên nếu "ip" về sau "iph", nó sẽ đè kết quả đúng. Lớp phòng thủ thứ hai là so `response.query` với query hiện tại, phòng trường hợp request không hủy được (ví dụ đã được xử lý xong ở server).
3. **Cache theo query**: kết quả được lưu theo query đã chuẩn hóa (trim, lowercase). Khi người dùng xóa ký tự, query cũ có sẵn trong cache và hiện ngay, không cần mạng.

| Thời điểm | Sự kiện | Hẹn giờ debounce | Request đang bay | Cache | Hiển thị |
|---|---|---|---|---|---|
| 0 ms | gõ "i" | không (dưới 2 ký tự) | không | trống | trống |
| 120 ms | gõ "p" → "ip" | đặt, hết hạn ở 370 ms | không | trống | trống |
| 370 ms | hẹn giờ chạy | | `ip` | trống | spinner |
| 450 ms | gõ "h" → "iph" | đặt, hết hạn ở 700 ms | `ip` | trống | spinner |
| 700 ms | hẹn giờ chạy | | hủy `ip`, gửi `iph` | trống | spinner |
| 820 ms | response `iph` về | | không | `iph` | kết quả `iph` |
| 2000 ms | gõ tiếp tới "iphone", dừng | ... | `iphone` | `iph`, `iphone` | kết quả `iphone` |
| 3000 ms | backspace → "iphon" | | gửi `iphon` sau debounce | ... | giữ kết quả cũ, mờ nhẹ |
| 3500 ms | backspace về "iph" | | không | có `iph` | `iph` ngay lập tức |

Các tối ưu bổ sung: **độ dài tối thiểu** (2 ký tự) tránh query quá rộng; **prefetch** gợi ý phổ biến khi focus vào ô trống; **giữ kết quả cũ** trong lúc chờ (thay vì xóa trắng gây nháy); **giới hạn cache** bằng LRU và thời gian sống; danh sách dài thì **virtualize**; highlight phần khớp bằng cách tách chuỗi thành các node text, **không dùng `innerHTML`** với dữ liệu server (XSS).

**IME (tiếng Việt, tiếng Nhật).** Khi gõ bằng bộ gõ, mỗi ký tự trung gian cũng phát sự kiện `input`. Bắt `compositionstart`/`compositionend` (hoặc kiểm tra `event.isComposing`) và chỉ tìm kiếm khi đã soạn xong ký tự, nếu không bạn sẽ gửi query như "vie" thay vì "việ".
:::
:::en
### The deep dive: handling requests over time

Three mechanisms work together, and the best way to explain them is to follow the timeline of a user typing "iphone" and then deleting a character:

1. **Debounce** (about 200–300 ms): each keystroke cancels the old timer and sets a new one. Only when the user pauses long enough does a timer fire and a request go out. Typing "iphone" quickly produces 6 keystrokes but maybe 1 or 2 requests.
2. **Cancel old requests** with `AbortController`: when a new request is about to go out, the previous one (if unfinished) is aborted. This prevents **race conditions**: responses don't arrive in send order, so if "ip" arrives after "iph", it overwrites the right results. The second line of defence is comparing `response.query` with the current query, in case a request couldn't be cancelled (e.g. the server already handled it).
3. **Cache per query**: results are stored by normalized query (trimmed, lowercased). When the user deletes a character, the earlier query is already cached and shows instantly, with no network.

| Time | Event | Debounce timer | In-flight request | Cache | Display |
|---|---|---|---|---|---|
| 0 ms | type "i" | none (under 2 chars) | none | empty | empty |
| 120 ms | type "p" → "ip" | set, due at 370 ms | none | empty | empty |
| 370 ms | timer fires | | `ip` | empty | spinner |
| 450 ms | type "h" → "iph" | set, due at 700 ms | `ip` | empty | spinner |
| 700 ms | timer fires | | abort `ip`, send `iph` | empty | spinner |
| 820 ms | `iph` response arrives | | none | `iph` | `iph` results |
| 2000 ms | keep typing to "iphone", pause | ... | `iphone` | `iph`, `iphone` | `iphone` results |
| 3000 ms | backspace → "iphon" | | send `iphon` after debounce | ... | keep old results, slightly dimmed |
| 3500 ms | backspace back to "iph" | | none | has `iph` | `iph` instantly |

Extra optimizations: a **minimum length** (2 characters) avoids overly broad queries; **prefetch** popular suggestions when an empty field gets focus; **keep stale results** while waiting (instead of blanking, which flickers); **bound the cache** with an LRU and a TTL; **virtualize** long lists; highlight the matching part by splitting the string into text nodes, **never `innerHTML`** with server data (XSS).

**IME (Vietnamese, Japanese).** When typing through an input method, every intermediate character also fires `input`. Listen to `compositionstart`/`compositionend` (or check `event.isComposing`) and only search once the character is composed, otherwise you'll send queries like "vie" instead of "việ".
:::

```mermaid
sequenceDiagram
    participant U as User
    participant AC as Autocomplete controller
    participant CA as Query cache
    participant API as Suggestions API
    U->>AC: types ip
    AC->>AC: debounce 250ms
    AC->>API: GET q=ip (controller 1)
    U->>AC: types iph before response
    AC->>AC: debounce 250ms
    AC->>API: abort controller 1, GET q=iph (controller 2)
    API-->>AC: results for iph
    AC->>CA: store iph
    AC-->>U: render iph results
    U->>AC: backspace, then retypes h
    AC->>CA: lookup iph
    CA-->>AC: hit
    AC-->>U: render instantly, no request
```

:::vi
**Accessibility và edge cases.** Theo pattern combobox của WAI-ARIA: input có `role="combobox"`, `aria-expanded`, `aria-controls` trỏ tới listbox, `aria-autocomplete="list"`, và `aria-activedescendant` trỏ tới id của option đang highlight. Điểm tinh tế: **focus thật luôn ở input** (để người dùng gõ tiếp được); phím ↑/↓ chỉ đổi `aria-activedescendant`, và screen reader đọc option đó như thể nó được focus. Danh sách có `role="listbox"`, mỗi item `role="option"` và `aria-selected`. Enter chọn, Esc đóng. Thông báo số kết quả qua vùng `aria-live` (có debounce để không đọc liên tục). Edge cases: không có kết quả, lỗi mạng (hiện thông báo, không crash), bàn phím ảo trên mobile che danh sách.
:::
:::en
**Accessibility and edge cases.** Follow the WAI-ARIA combobox pattern: the input has `role="combobox"`, `aria-expanded`, `aria-controls` pointing to the listbox, `aria-autocomplete="list"`, and `aria-activedescendant` pointing at the highlighted option's id. The subtle part: **real focus stays on the input** (so the user can keep typing); ↑/↓ only change `aria-activedescendant`, and screen readers announce that option as if it were focused. The list has `role="listbox"`, each item `role="option"` with `aria-selected`. Enter selects, Esc closes. Announce the result count via an `aria-live` region (debounced so it doesn't chatter). Edge cases: no results, network errors (show a message, don't crash), the mobile on-screen keyboard covering the list.
:::

```ts
// Core of an autocomplete data layer: debounce + cancel + cache
type Item = { id: string; label: string }

export function createSuggestionSource(fetchFn: (q: string, signal: AbortSignal) => Promise<Item[]>) {
  const cache = new Map<string, Item[]>()   // bound this with an LRU in production
  let controller: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let latest = ''

  return function search(query: string, onResult: (items: Item[]) => void, onError: (e: unknown) => void) {
    clearTimeout(timer)                      // debounce: every keystroke resets the timer
    const q = query.trim().toLowerCase()
    latest = q
    if (q.length < 2) return onResult([])

    const cached = cache.get(q)
    if (cached) return onResult(cached)      // instant on backspace

    timer = setTimeout(async () => {
      controller?.abort()                    // drop the in-flight, now-stale request
      controller = new AbortController()
      try {
        const items = await fetchFn(q, controller.signal)
        cache.set(q, items)
        if (q === latest) onResult(items)    // second guard against out-of-order responses
      } catch (e) {
        if ((e as Error).name !== 'AbortError') onError(e)
      }
    }, 250)
  }
}
```

:::vi
## 4. Case 2: News feed

**Yêu cầu.** Danh sách bài đăng cuộn vô hạn; mỗi bài có tác giả, nội dung text, ảnh/video, số like và comment; người dùng like, comment, tạo bài mới. Phi chức năng: tải trang đầu nhanh, cuộn mượt với hàng nghìn bài, tiết kiệm dữ liệu trên mobile, có thể có bài mới xuất hiện. Hỏi: có cần SEO không (feed sau đăng nhập thì thường không)? Cập nhật realtime hay chỉ khi kéo để làm mới?

**Kiến trúc.**
- `FeedPage` → `FeedList` (virtualized) → `PostCard` (`PostHeader`, `PostMedia`, `PostActions`, `CommentPreview`) + `Composer` ở đầu.
- **Store chuẩn hóa**: `posts` và `users` theo id; feed chỉ là mảng id.
- **Data layer**: query cache (TanStack Query hoặc tương tự) cho phân trang và mutation.
- Kênh cập nhật (tùy chọn): polling định kỳ hoặc SSE báo "có N bài mới".

**Vì sao chuẩn hóa?** Cùng một người dùng xuất hiện ở hàng trăm bài (tác giả, người comment). Nếu lưu lồng nhau `{ post: { author: {...} } }`, khi họ đổi avatar bạn phải tìm và sửa mọi bản sao; quên một chỗ là UI không nhất quán. Chuẩn hóa thành `{ posts: { [id]: Post }, users: { [id]: User }, feed: { ids: string[], nextCursor } }`: mỗi thực thể có đúng **một bản**, bài chỉ giữ `authorId`. Một bài được like ở trang chi tiết thì feed cũng cập nhật, vì cả hai đọc cùng `posts[id]`. Component chỉ subscribe vào `posts[id]` của mình, nên like một bài chỉ render lại đúng `PostCard` đó (xem [React re-render](#/frontend/middle/react-rendering)).

**Phân trang bằng cursor**, không dùng offset: `GET /feed?cursor=abc&limit=20` → `{ items, nextCursor }`. Ví dụ cụ thể: trang 1 lấy bài 1–20 (mới nhất). Trong lúc người dùng đọc, có 3 bài mới. Với offset, `offset=20&limit=20` giờ trả về các bài mà trước đó là 18–37, nên 3 bài cuối của trang 1 bị lặp lại. Với cursor (ví dụ "các bài cũ hơn bài 20"), trang 2 luôn bắt đầu đúng sau bài 20, bất kể có bao nhiêu bài mới. Cursor cũng nhanh hơn ở database vì không phải đếm và bỏ qua N dòng. Xem [Phân trang end-to-end](#/fullstack/junior/pagination-e2e).

Mutation: `POST /posts/:id/like` (idempotent theo user, gọi hai lần vẫn chỉ một like), `POST /posts`.
:::
:::en
## 4. Case 2: News feed

**Requirements.** An infinitely scrolling list of posts; each post has an author, text, images/video, like and comment counts; users can like, comment and create posts. Non-functional: fast first load, smooth scrolling through thousands of posts, data-efficient on mobile, new posts may arrive. Ask: is SEO needed (usually not for a logged-in feed)? Realtime updates or only pull-to-refresh?

**Architecture.**
- `FeedPage` → `FeedList` (virtualized) → `PostCard` (`PostHeader`, `PostMedia`, `PostActions`, `CommentPreview`) + a `Composer` at the top.
- A **normalized store**: `posts` and `users` by id; the feed is just an array of ids.
- **Data layer**: a query cache (TanStack Query or similar) for pagination and mutations.
- An update channel (optional): periodic polling or SSE announcing "N new posts".

**Why normalize?** The same user appears in hundreds of posts (as author, as commenter). Stored nested as `{ post: { author: {...} } }`, changing their avatar means finding and fixing every copy; miss one and the UI is inconsistent. Normalize into `{ posts: { [id]: Post }, users: { [id]: User }, feed: { ids: string[], nextCursor } }`: every entity has exactly **one copy**, and posts only hold an `authorId`. A post liked on its detail page updates in the feed too, since both read the same `posts[id]`. Components subscribe only to their own `posts[id]`, so liking one post re-renders just that `PostCard` (see [React re-renders](#/frontend/middle/react-rendering)).

**Cursor pagination**, not offsets: `GET /feed?cursor=abc&limit=20` → `{ items, nextCursor }`. A concrete example: page 1 fetches posts 1–20 (newest). While the user reads, 3 new posts arrive. With offsets, `offset=20&limit=20` now returns what used to be posts 18–37, so the last 3 posts of page 1 repeat. With a cursor ("posts older than post 20"), page 2 always starts right after post 20, however many posts arrived. Cursors are also faster in the database since there's no counting and skipping N rows. See [End-to-end pagination](#/fullstack/junior/pagination-e2e).

Mutations: `POST /posts/:id/like` (idempotent per user: calling twice still means one like), `POST /posts`.
:::

:::vi
### Phần đào sâu: virtualization từng bước

Feed có thể có hàng nghìn bài; render tất cả nghĩa là hàng chục nghìn DOM node, tốn bộ nhớ, làm mọi lần tính style và layout chậm đi, và làm INP xấu. **Virtualization** (windowing) chỉ render những bài nằm trong viewport cộng một khoảng đệm (overscan). Cơ chế:

1. Container cuộn có một phần tử bên trong với **tổng chiều cao** bằng tổng chiều cao (ước lượng) của mọi bài, để thanh cuộn có kích thước đúng.
2. Mỗi bài có một **vị trí** (offset từ đầu danh sách) tính bằng tổng chiều cao các bài phía trên. Với chiều cao không cố định, ban đầu dùng **ước lượng** (ví dụ 400px), rồi **đo thật** bằng `ResizeObserver` sau khi bài được render và cập nhật lại.
3. Khi cuộn, từ `scrollTop` và chiều cao viewport, tìm bài đầu tiên và cuối cùng giao với vùng nhìn thấy (tìm nhị phân trên mảng offset), cộng overscan vài bài mỗi phía.
4. Chỉ render các bài trong khoảng đó, đặt mỗi bài ở đúng vị trí bằng `transform: translateY(offset)` (hoặc spacer phía trên và phía dưới).

Ví dụ: viewport cao 800px, mọi bài ước lượng 400px, overscan 2 bài.

| `scrollTop` | Bài nhìn thấy | Bài được render (có overscan) | Số DOM node bài |
|---|---|---|---|
| 0 | 0–1 | 0–3 | 4 |
| 2000 | 5–6 | 3–8 | 6 |
| 40000 | 100–101 | 98–103 | 6 |

Dù người dùng cuộn tới bài thứ 100 hay thứ 1000, DOM chỉ có khoảng 6 bài.

**Phần khó: giữ vị trí cuộn ổn định.** Giả sử người dùng đang đọc bài 50. Bài 48 phía trên (ước lượng 400px) được đo lại là 700px vì ảnh tải xong. Nếu không làm gì, mọi thứ bên dưới bị đẩy xuống 300px và nội dung người dùng đang đọc "nhảy". Cách xử lý: khi chiều cao của một bài **phía trên** điểm neo thay đổi, cộng chênh lệch vào `scrollTop` cùng lúc. Trình duyệt có **scroll anchoring** (`overflow-anchor`) làm việc này tự động cho layout thông thường, nhưng với layout tự quản lý bằng transform thì thư viện virtualization phải tự làm. **Đặt sẵn tỷ lệ khung cho ảnh** (`aspect-ratio`, hoặc width/height từ API) giảm vấn đề này rất nhiều, và cũng chống CLS.

Đánh đổi của virtualization: bài ngoài viewport **không có trong DOM**, nên Ctrl+F của trình duyệt không tìm thấy, và screen reader không biết tổng số bài (bổ sung `aria-setsize`/`aria-posinset`). Một bước nhẹ hơn là `content-visibility: auto`: DOM vẫn đầy đủ nhưng trình duyệt bỏ qua layout và paint của phần ngoài màn hình.
:::
:::en
### The deep dive: virtualization step by step

A feed can hold thousands of posts; rendering them all means tens of thousands of DOM nodes, more memory, slower style and layout on every update, and a worse INP. **Virtualization** (windowing) renders only the posts in the viewport plus a buffer (overscan). The mechanism:

1. The scroll container has an inner element whose **total height** equals the sum of all posts' (estimated) heights, so the scrollbar is sized correctly.
2. Each post has a **position** (offset from the top of the list) equal to the sum of the heights above it. With variable heights you start with an **estimate** (say 400px), then **measure** with a `ResizeObserver` once the post renders, and update.
3. On scroll, from `scrollTop` and the viewport height, find the first and last posts intersecting the visible area (binary search over the offset array), plus a few posts of overscan on each side.
4. Render only the posts in that range, positioning each with `transform: translateY(offset)` (or spacers above and below).

Example: an 800px viewport, every post estimated at 400px, overscan of 2 posts.

| `scrollTop` | Visible posts | Rendered posts (with overscan) | Post DOM nodes |
|---|---|---|---|
| 0 | 0–1 | 0–3 | 4 |
| 2000 | 5–6 | 3–8 | 6 |
| 40000 | 100–101 | 98–103 | 6 |

Whether the user scrolls to post 100 or post 1000, the DOM holds about 6 posts.

**The hard part: keeping the scroll position stable.** Say the user is reading post 50. Post 48 above it (estimated 400px) is re-measured at 700px because its image loaded. If you do nothing, everything below shifts down 300px and the content the user is reading "jumps". The fix: when a post **above** the anchor point changes height, add the difference to `scrollTop` in the same frame. Browsers have **scroll anchoring** (`overflow-anchor`) that does this automatically for normal layout, but with self-managed transform layout the virtualization library must do it itself. **Reserving image aspect ratios** (`aspect-ratio`, or width/height from the API) reduces this a lot, and also prevents CLS.

The trade-offs of virtualization: posts outside the viewport **aren't in the DOM**, so the browser's Ctrl+F can't find them, and screen readers don't know the total count (add `aria-setsize`/`aria-posinset`). A lighter step is `content-visibility: auto`: the DOM stays complete but the browser skips layout and paint for off-screen parts.
:::

```mermaid
flowchart TD
    SC["scroll event, scrollTop = 2000"] --> RANGE["Binary search offsets: visible posts 5 to 6"]
    RANGE --> OS["Add overscan: render posts 3 to 8"]
    OS --> POS["Position each with translateY(offset)"]
    POS --> MEA["ResizeObserver measures real heights"]
    MEA --> DIFF{"Height changed for a post above the anchor?"}
    DIFF -- "Yes" --> ADJ["Update offsets and add the delta to scrollTop"]
    DIFF -- "No" --> UPD["Update offsets only"]
    ADJ --> TOT["Recompute total height for the scrollbar"]
    UPD --> TOT
    SEN["Sentinel near end visible (IntersectionObserver)"] --> NEXT["Fetch next page by cursor, append ids"]
    NEXT --> TOT
```

:::vi
**Các tối ưu khác của feed.**
- **Render trang đầu**: SSR hoặc ít nhất là skeleton ngay lập tức; dữ liệu trang đầu nhúng sẵn hoặc gọi song song với tải JS (xem [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)).
- **Infinite scroll** bằng `IntersectionObserver` trên một phần tử sentinel ở cuối, với `rootMargin` lớn để tải trang tiếp theo trước khi người dùng chạm đáy (khoảng 1 đến 2 màn hình). Có nút "Tải thêm" dự phòng, và chặn gọi trùng khi một trang đang tải.
- **Media**: lazy load ảnh (`loading="lazy"`), ảnh responsive (`srcset`), đặt sẵn tỷ lệ khung; video chỉ tự phát khi trong viewport và tắt tiếng.
- **Optimistic update** cho like: (1) lưu lại trạng thái cũ, (2) cập nhật `posts[id]` ngay (tăng số, đổi icon), (3) gọi API, (4) thành công thì giữ (có thể ghi đè bằng số thật từ server), lỗi thì khôi phục trạng thái cũ và báo cho người dùng.
- **Bài mới**: không chèn thẳng lên đầu làm nhảy nội dung người dùng đang đọc; hiện nút "N bài mới" để người dùng chủ động.
- **Bộ nhớ**: giới hạn số trang giữ trong cache; khi quay lại từ trang chi tiết, khôi phục vị trí cuộn từ cache thay vì tải lại từ đầu.

**Accessibility và edge cases.** Mỗi bài là `<article>` có heading; dùng `role="feed"` với `aria-setsize`/`aria-posinset` khi phù hợp; người dùng bàn phím phải đi tới được footer (infinite scroll có thể khiến footer không bao giờ chạm tới, nên đặt link quan trọng ở chỗ khác). Thông báo trạng thái tải bằng `aria-live`. Edge cases: bài bị xóa khi đang hiển thị, nội dung người dùng chứa HTML (escape, sanitize), mạng mất giữa chừng (hiện lỗi ở cuối danh sách kèm nút thử lại), trùng bài giữa các trang (dedupe theo id khi nối mảng).
:::
:::en
**Other feed optimizations.**
- **First render**: SSR, or at least an immediate skeleton; first-page data embedded or fetched in parallel with the JS (see [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)).
- **Infinite scroll** with an `IntersectionObserver` on a sentinel element at the end, with a large `rootMargin` so the next page loads before the user hits the bottom (about 1–2 screens ahead). Keep a "Load more" fallback, and block duplicate calls while a page is loading.
- **Media**: lazy-load images (`loading="lazy"`), responsive images (`srcset`), reserved aspect ratios; autoplay video only when in view, and muted.
- **Optimistic like**: (1) remember the old state, (2) update `posts[id]` immediately (bump the count, switch the icon), (3) call the API, (4) on success keep it (optionally overwrite with the server's real count), on error restore the old state and tell the user.
- **New posts**: don't insert them at the top and shift what the user is reading; show an "N new posts" button so the user chooses.
- **Memory**: cap the number of pages kept in cache; when returning from a detail page, restore the scroll position from cache instead of reloading from the top.

**Accessibility and edge cases.** Each post is an `<article>` with a heading; use `role="feed"` with `aria-setsize`/`aria-posinset` where appropriate; keyboard users must be able to reach the footer (infinite scroll can make it unreachable, so put important links elsewhere). Announce loading state via `aria-live`. Edge cases: a post deleted while displayed, user content containing HTML (escape, sanitize), the network dropping mid-scroll (show an error at the end of the list with a retry button), duplicates across pages (dedupe by id when appending).
:::

```ts
// Infinite feed: cursor pagination + sentinel-based prefetch
import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

type Page = { items: Post[]; nextCursor: string | null }

export function useFeed() {
  return useInfiniteQuery({
    queryKey: ['feed'],
    queryFn: ({ pageParam, signal }) =>
      fetch(`/api/feed?limit=20${pageParam ? `&cursor=${pageParam}` : ''}`, { signal }).then((r) => r.json() as Promise<Page>),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    maxPages: 10, // bound memory; older pages are refetched if the user scrolls back
  })
}

export function useLoadMoreSentinel(onVisible: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!enabled || !ref.current) return
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && onVisible(), {
      rootMargin: '1500px 0px', // start loading well before the bottom
    })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [onVisible, enabled])
  return ref
}
```

:::vi
## 5. Case 3: Ứng dụng chat

**Yêu cầu.** Danh sách hội thoại (1-1 và nhóm), xem lịch sử tin nhắn, gửi tin nhắn text và ảnh, nhận tin nhắn mới theo thời gian thực, trạng thái đã gửi/đã nhận/đã đọc, đang gõ, online. Phi chức năng: độ trễ thấp, không mất tin nhắn, đúng thứ tự, hoạt động khi mạng chập chờn, nhiều tab cùng mở. Hỏi: có cần offline (đọc lịch sử, soạn tin khi mất mạng) không? Có mã hóa đầu cuối không (ảnh hưởng lớn đến thiết kế, thường để ngoài phạm vi)?

**Kiến trúc.**
- UI: `ConversationList`, `ChatWindow` → `MessageList` (virtualized, neo ở dưới), `MessageBubble`, `Composer`, `TypingIndicator`.
- **Connection manager**: một kết nối WebSocket duy nhất cho cả app, tự kết nối lại, heartbeat, phân phối sự kiện tới store.
- **Store**: `conversations`, `messagesByConversation`, `outbox` (tin chờ gửi), `presence`.
- **Lưu trữ local** (tùy chọn): IndexedDB để mở app thấy ngay lịch sử và giữ outbox khi tải lại trang.

**Data model và API.**
- Message: `{ id, clientId, conversationId, senderId, body, createdAt, status, seq }`.
- `clientId` do client sinh (UUID) khi tạo tin: dùng để **khử trùng (dedupe)** khi gửi lại và để ghép tin "đang gửi" với bản xác nhận từ server.
- `seq`: số thứ tự tăng dần **theo hội thoại** do server cấp, dùng để sắp xếp và phát hiện thiếu tin (nhận seq 41 rồi 43 nghĩa là thiếu 42).
- REST cho lịch sử: `GET /conversations/:id/messages?before=<cursor>&limit=50`. WebSocket cho realtime: client gửi `{ type: 'send', clientId, conversationId, body }`, server trả `{ type: 'ack', clientId, id, seq }` và đẩy `{ type: 'message', ... }`, `{ type: 'typing' }`, `{ type: 'read', upToSeq }`.

**Vì sao WebSocket?** Chat cần hai chiều, độ trễ thấp, nhiều loại sự kiện. SSE đơn giản hơn nhưng chỉ server → client (gửi tin qua HTTP POST thì vẫn được, và đó là một thiết kế hợp lệ). Long polling là phương án dự phòng. So sánh chi tiết xem [Realtime](#/fullstack/middle/realtime).

**Vì sao dùng `seq` của server mà không dùng `createdAt` của client?** Đồng hồ các máy lệch nhau, có thể vài giây hoặc hơn; hai người gửi gần như cùng lúc sẽ hiện thứ tự khác nhau trên mỗi máy. Server là nơi duy nhất thấy mọi tin của một hội thoại theo một thứ tự, nên nó cấp `seq` và mọi client sắp theo đó.
:::
:::en
## 5. Case 3: Chat application

**Requirements.** A conversation list (1:1 and groups), message history, sending text and images, receiving new messages in real time, sent/delivered/read status, typing indicators, presence. Non-functional: low latency, no lost messages, correct ordering, resilience to flaky networks, multiple open tabs. Ask: is offline needed (read history, compose while offline)? End-to-end encryption (a big design impact, usually out of scope)?

**Architecture.**
- UI: `ConversationList`, `ChatWindow` → `MessageList` (virtualized, bottom-anchored), `MessageBubble`, `Composer`, `TypingIndicator`.
- **Connection manager**: a single WebSocket for the whole app, auto-reconnect, heartbeats, dispatching events to the store.
- **Store**: `conversations`, `messagesByConversation`, `outbox` (pending messages), `presence`.
- **Local persistence** (optional): IndexedDB so history appears instantly on open and the outbox survives reloads.

**Data model and API.**
- Message: `{ id, clientId, conversationId, senderId, body, createdAt, status, seq }`.
- `clientId` is generated by the client (a UUID) on creation: it **deduplicates** retries and matches the "sending" message with the server's confirmation.
- `seq`: a **per-conversation** increasing number assigned by the server, used for ordering and gap detection (receiving seq 41 then 43 means 42 is missing).
- REST for history: `GET /conversations/:id/messages?before=<cursor>&limit=50`. WebSocket for realtime: the client sends `{ type: 'send', clientId, conversationId, body }`, the server replies `{ type: 'ack', clientId, id, seq }` and pushes `{ type: 'message', ... }`, `{ type: 'typing' }`, `{ type: 'read', upToSeq }`.

**Why WebSocket?** Chat needs bidirectional, low-latency communication with many event types. SSE is simpler but server → client only (sending via HTTP POST still works, and that's a valid design). Long polling is the fallback. For a detailed comparison see [Realtime](#/fullstack/middle/realtime).

**Why the server's `seq` rather than the client's `createdAt`?** Device clocks drift, by seconds or more; two people sending at almost the same moment would see different orders on each device. The server is the only place that sees every message of a conversation in one order, so it assigns `seq` and every client sorts by it.
:::

:::vi
### Phần đào sâu: gửi tin tin cậy với outbox, ack và kết nối lại

Mỗi tin đi qua một **máy trạng thái** như sơ đồ dưới đây. Luồng gửi:

1. Người dùng bấm gửi. Client sinh `clientId`, thêm tin vào store với `status: 'sending'` (hiện ngay, **optimistic**), và đưa vào **outbox** (lưu cả IndexedDB nếu cần sống sót khi tải lại trang).
2. Nếu socket đang mở, client gửi `{ type: 'send', clientId, ... }` và đặt hẹn giờ chờ ack.
3. Server nhận, kiểm tra `clientId` đã thấy chưa. Nếu **đã thấy** (đây là lần gửi lại), server không tạo tin mới mà trả lại ack cũ: đây là **idempotency**. Nếu chưa, server lưu tin, cấp `id` và `seq`, trả ack, và đẩy tin tới các thành viên khác.
4. Client nhận ack: xóa khỏi outbox, thay bản tạm bằng `id` và `seq` thật, `status: 'sent'`.
5. Hết hẹn giờ mà không có ack (gói tin mất, server chậm): gửi lại với **cùng `clientId`**, tăng số lần thử. Quá số lần thì `status: 'failed'`, hiện "gửi lỗi, bấm để thử lại".

Theo dõi một tin khi mạng rớt giữa chừng:

| Bước | Sự kiện | Outbox | Trạng thái tin | Server |
|---|---|---|---|---|
| 1 | bấm gửi "Hi" (`clientId=c1`) | `[c1]` | sending | |
| 2 | gửi qua socket | `[c1]` | sending | nhận c1, lưu `seq=42`, gửi ack |
| 3 | mạng rớt, ack bị mất | `[c1]` | sending | đã có c1 |
| 4 | socket đóng, kết nối lại sau backoff | `[c1]` | sending | |
| 5 | flush outbox: gửi lại c1 | `[c1]` | sending | thấy c1 đã có, trả lại ack cũ `seq=42` |
| 6 | nhận ack | trống | sent, `seq=42` | không có tin trùng |

Nếu không có `clientId`, bước 5 sẽ tạo tin thứ hai và người nhận thấy "Hi" hai lần.

**Chiều nhận và đồng bộ sau khi kết nối lại.** Trong lúc mất kết nối, client lỡ các tin người khác gửi. Sau khi kết nối lại, với mỗi hội thoại đang mở, client gửi `seq` lớn nhất đã biết (ví dụ `lastSeq=40`); server trả mọi tin có `seq > 40`. Khi đang kết nối mà nhận được tin `seq=43` trong khi tin gần nhất là `41`, client biết đã thiếu `42` và chủ động lấy bù. Mọi tin được dedupe theo `id` khi thêm vào store, nên nhận một tin hai lần (qua realtime và qua đồng bộ) cũng chỉ hiện một lần.

**Kết nối lại có backoff và jitter.** Nếu server khởi động lại, hàng chục nghìn client mất kết nối cùng lúc. Nếu tất cả thử lại ngay, hoặc sau đúng 1s, 2s, 4s như nhau, chúng tạo các "đợt sóng" dồn dập vào server vừa khởi động (thundering herd). **Exponential backoff** tăng khoảng chờ sau mỗi lần thất bại (1s, 2s, 4s... tới một mức trần), và **jitter** chọn ngẫu nhiên trong khoảng đó để các client tản ra theo thời gian.

**Phát hiện kết nối chết**: một kết nối TCP có thể "chết" mà không có sự kiện `close` (đổi Wi-Fi sang 4G, máy ngủ). Heartbeat ping/pong định kỳ: không nhận pong trong thời hạn thì coi như chết và kết nối lại. Lắng nghe thêm `online`/`offline` và `visibilitychange` để kiểm tra ngay khi người dùng quay lại.
:::
:::en
### The deep dive: reliable sending with an outbox, acks and reconnection

Each message moves through a **state machine** as in the diagram below. The send flow:

1. The user hits send. The client generates a `clientId`, adds the message to the store with `status: 'sending'` (shown immediately, **optimistic**), and puts it in the **outbox** (also persisted to IndexedDB if it must survive reloads).
2. If the socket is open, the client sends `{ type: 'send', clientId, ... }` and starts an ack timer.
3. The server receives it and checks whether it has seen this `clientId`. If **seen** (this is a retry), it doesn't create a new message but returns the original ack: this is **idempotency**. If not, it stores the message, assigns `id` and `seq`, returns an ack, and pushes the message to the other members.
4. The client receives the ack: removes it from the outbox, replaces the temporary entry with the real `id` and `seq`, `status: 'sent'`.
5. If the timer expires with no ack (lost packet, slow server): resend with **the same `clientId`**, incrementing the attempt count. Past the limit, `status: 'failed'`, showing "failed, tap to retry".

Following one message when the network drops mid-way:

| Step | Event | Outbox | Message status | Server |
|---|---|---|---|---|
| 1 | send "Hi" (`clientId=c1`) | `[c1]` | sending | |
| 2 | sent over the socket | `[c1]` | sending | receives c1, stores `seq=42`, sends ack |
| 3 | network drops, ack lost | `[c1]` | sending | has c1 |
| 4 | socket closes, reconnects after backoff | `[c1]` | sending | |
| 5 | flush outbox: resend c1 | `[c1]` | sending | sees c1 exists, returns original ack `seq=42` |
| 6 | ack received | empty | sent, `seq=42` | no duplicate |

Without a `clientId`, step 5 would create a second message and the recipient would see "Hi" twice.

**Receiving and catching up after reconnecting.** While disconnected, the client misses messages others sent. After reconnecting, for each open conversation the client sends its highest known `seq` (e.g. `lastSeq=40`); the server returns every message with `seq > 40`. While connected, if a message with `seq=43` arrives when the latest known is `41`, the client knows `42` is missing and fetches it. Every message is deduped by `id` when added to the store, so receiving one twice (via realtime and via catch-up) still shows it once.

**Reconnecting with backoff and jitter.** If the server restarts, tens of thousands of clients disconnect at once. If they all retry immediately, or after exactly the same 1s, 2s, 4s, they hit the freshly started server in synchronized waves (a thundering herd). **Exponential backoff** grows the wait after each failure (1s, 2s, 4s… up to a cap), and **jitter** picks a random point in that range so clients spread out over time.

**Detecting dead connections**: a TCP connection can "die" without any `close` event (switching from Wi-Fi to 4G, the device sleeping). Periodic ping/pong heartbeats: no pong within the deadline means dead, so reconnect. Also listen to `online`/`offline` and `visibilitychange` to check immediately when the user comes back.
:::

```mermaid
stateDiagram-v2
    [*] --> Sending: "user sends, added to outbox"
    Sending --> Sent: "ack with id and seq"
    Sending --> Sending: "ack timeout, retry same clientId"
    Sending --> Failed: "max attempts reached"
    Failed --> Sending: "user taps retry"
    Sent --> Delivered: "recipient device received"
    Delivered --> Read: "read event with upToSeq"
    Read --> [*]
```

```mermaid
sequenceDiagram
    participant C as Chat client
    participant WS as WebSocket server
    participant DB as Message store
    C->>WS: send clientId c1, body Hi
    WS->>DB: insert c1, assign seq 42
    WS--xC: ack lost, connection drops
    Note over C: backoff with jitter, reconnect
    C->>WS: resume, lastSeq 40 for this conversation
    WS-->>C: missed messages seq 41 and 42
    C->>WS: resend clientId c1 from outbox
    WS->>DB: c1 already exists
    WS-->>C: original ack, id and seq 42
    C->>C: dedupe by id, clear outbox
```

:::vi
**Các tối ưu khác của chat.**
- **Danh sách tin nhắn**: virtualized, neo ở dưới cùng; khi tải lịch sử cũ ở trên phải **giữ vị trí cuộn** (cùng cơ chế cộng chênh lệch chiều cao như feed, nhưng theo chiều ngược); chỉ tự cuộn xuống khi người dùng đang ở cuối, nếu không thì hiện nút "tin nhắn mới".
- **Typing indicator**: throttle sự kiện (ví dụ tối đa một lần mỗi vài giây), tự hết hạn phía người nhận nếu không có sự kiện mới, vì sự kiện "ngừng gõ" có thể không bao giờ tới (người gửi mất mạng).
- **Nhiều tab**: tránh mỗi tab một WebSocket (tốn tài nguyên server, trạng thái lệch nhau) bằng cách dùng SharedWorker giữ một kết nối chung, hoặc `BroadcastChannel` để một tab "leader" giữ kết nối và chuyển sự kiện cho các tab khác; ít nhất phải đồng bộ trạng thái đã đọc giữa các tab.
- **Ảnh**: upload trực tiếp lên storage qua presigned URL, hiện preview cục bộ (`URL.createObjectURL`) trong lúc tải, nén ảnh ở client. Tin nhắn chỉ chứa key của file. Xem [Upload file](#/fullstack/junior/file-upload).

**Accessibility và edge cases.** Vùng tin nhắn mới dùng `aria-live="polite"` (chỉ thông báo tin mới, không đọc lại toàn bộ lịch sử); Composer có label; Enter gửi, Shift+Enter xuống dòng (cẩn thận với IME: Enter khi đang soạn ký tự không được gửi tin); đảm bảo focus hợp lý khi đổi hội thoại. Edge cases: tin đến không theo thứ tự hoặc trùng lặp (sắp theo `seq`, dedupe theo `id`/`clientId`), nội dung chứa link và HTML (escape, không render HTML thô), tin quá dài, người dùng bị xóa khỏi nhóm khi đang mở chat, thông báo khi tab ẩn (Notification API, cần xin quyền).
:::
:::en
**Other chat optimizations.**
- **Message list**: virtualized and bottom-anchored; when loading older history above, **preserve the scroll position** (the same add-the-height-delta mechanism as the feed, in the opposite direction); auto-scroll only if the user is already at the bottom, otherwise show a "new messages" button.
- **Typing indicator**: throttle the events (e.g. at most once every few seconds) and expire them on the receiver's side if no new event arrives, since a "stopped typing" event may never come (the sender lost their connection).
- **Multiple tabs**: avoid one WebSocket per tab (wasted server resources, diverging state) by holding one shared connection in a SharedWorker, or using `BroadcastChannel` so a "leader" tab holds the connection and relays events to the others; at minimum, sync read state across tabs.
- **Images**: upload directly to storage via a presigned URL, show a local preview (`URL.createObjectURL`) while uploading, compress on the client. The message only carries the file's key. See [File upload](#/fullstack/junior/file-upload).

**Accessibility and edge cases.** New messages go in an `aria-live="polite"` region (announcing only new messages, not re-reading the history); the composer has a label; Enter sends, Shift+Enter adds a newline (careful with IME: Enter while composing must not send); keep focus sensible when switching conversations. Edge cases: out-of-order or duplicate messages (sort by `seq`, dedupe by `id`/`clientId`), content with links and HTML (escape, never render raw HTML), very long messages, the user removed from a group while the chat is open, notifications while the tab is hidden (Notification API, requires permission).
:::

```ts
// Outbox with idempotent retries: the heart of reliable chat sending
type Outgoing = { clientId: string; conversationId: string; body: string; attempts: number }

class ChatClient {
  private outbox = new Map<string, Outgoing>()
  constructor(private socket: { send(data: string): void; isOpen(): boolean }, private store: ChatStore) {}

  send(conversationId: string, body: string) {
    const msg: Outgoing = { clientId: crypto.randomUUID(), conversationId, body, attempts: 0 }
    this.store.addOptimistic({ ...msg, status: 'sending', createdAt: Date.now() })
    this.outbox.set(msg.clientId, msg)
    this.flush()
  }

  onAck(ack: { clientId: string; id: string; seq: number }) {
    this.outbox.delete(ack.clientId)
    this.store.confirm(ack.clientId, ack.id, ack.seq) // replace the temporary entry
  }

  // Called on (re)connect and by a retry timer
  flush() {
    if (!this.socket.isOpen()) return
    for (const msg of this.outbox.values()) {
      if (msg.attempts >= 5) { this.store.markFailed(msg.clientId); this.outbox.delete(msg.clientId); continue }
      msg.attempts++
      // Same clientId on every retry: the server dedupes, so no double messages
      this.socket.send(JSON.stringify({ type: 'send', clientId: msg.clientId, conversationId: msg.conversationId, body: msg.body }))
    }
  }
}

// Reconnect delay: exponential backoff with full jitter, capped
function reconnectDelay(attempt: number, baseMs = 1000, capMs = 30_000) {
  const max = Math.min(capMs, baseMs * 2 ** attempt)
  return Math.random() * max // spread clients out to avoid a thundering herd
}
```

:::vi
## 6. Lỗi hay gặp trong vòng phỏng vấn

- **Nhảy vào code hoặc vẽ component ngay** mà không hỏi yêu cầu và phạm vi.
- **Nói về backend quá nhiều** (database, sharding) trong khi đề là frontend; chỉ nêu API contract cần thiết.
- **Liệt kê kỹ thuật mà không gắn với vấn đề**: "dùng memo, dùng virtualization" mà không nói vì sao, khi nào cần, và nó hoạt động thế nào.
- **Bỏ quên race condition, lỗi mạng, trạng thái loading/empty/error.**
- **Không nghĩ tới thời gian**: request không về theo thứ tự, ack có thể mất, đồng hồ client lệch.
- **Quên accessibility**, trong khi đây là điểm phân biệt rõ ứng viên Senior.
- **Không nêu trade-off**: mọi lựa chọn (offset hay cursor, WebSocket hay SSE, chuẩn hóa hay không, virtualization hay `content-visibility`) đều nên đi kèm lý do.
- **Quản lý thời gian kém**: mất 30 phút ở phần yêu cầu và không kịp đào sâu.
:::
:::en
## 6. Common mistakes in the interview

- **Jumping into code or components** without asking about requirements and scope.
- **Talking too much about the backend** (databases, sharding) when the prompt is frontend; state only the API contract you need.
- **Listing techniques without tying them to problems**: "use memo, use virtualization" without saying why, when, and how it works.
- **Forgetting race conditions, network errors, and loading/empty/error states.**
- **Not thinking about time**: responses arrive out of order, acks get lost, client clocks drift.
- **Forgetting accessibility**, which clearly distinguishes senior candidates.
- **Not stating trade-offs**: every choice (offset vs cursor, WebSocket vs SSE, normalized or not, virtualization vs `content-visibility`) should come with a reason.
- **Poor time management**: 30 minutes on requirements and no time for the deep dive.
:::

:::vi
## 7. Câu hỏi phỏng vấn
:::
:::en
## 7. Interview questions
:::

<details>
<summary>Q1. Trong autocomplete, làm sao tránh kết quả cũ đè lên kết quả mới? / In autocomplete, how do you prevent stale results from overwriting new ones?</summary>

:::vi
Đây là race condition: response không về theo thứ tự gửi, nên request của "ip" có thể về sau request của "iph". Tôi kết hợp hai lớp. Một là hủy request cũ bằng `AbortController` mỗi khi sắp gửi request mới, vừa tránh đè kết quả vừa đỡ tốn băng thông. Hai là khi nhận response thì so sánh query của nó với query hiện tại, không khớp thì bỏ qua, phòng trường hợp request không hủy được. Cùng với debounce khoảng 250 ms để chỉ gửi khi người dùng ngừng gõ, và cache theo query để backspace hiện ngay, số request giảm đáng kể và giao diện luôn đúng.
:::
:::en
It's a race condition: responses don't arrive in send order, so the "ip" request can return after the "iph" one. I combine two layers. First, abort the previous request with `AbortController` whenever a new one is about to go out, which both prevents overwrites and saves bandwidth. Second, when a response arrives, compare its query with the current one and ignore it if they differ, in case a request couldn't be cancelled. Together with a ~250 ms debounce so requests only go out when the user pauses, and a per-query cache so backspace is instant, requests drop significantly and the UI stays correct.
:::

</details>

<details>
<summary>Q2. Vì sao feed nên dùng phân trang cursor thay vì offset? / Why should a feed use cursor pagination instead of offsets?</summary>

:::vi
Feed thay đổi liên tục, bài mới chèn lên đầu. Với offset, nếu có 3 bài mới giữa lúc tải trang 1 và trang 2, thì `offset=20` trả về các bài trước đó là 18 tới 37, nên 3 bài cuối trang 1 lặp lại; nếu bài bị xóa thì bị sót. Cursor trỏ tới vị trí cụ thể, ví dụ "các bài cũ hơn bài cuối cùng đã thấy", nên trang tiếp theo luôn bắt đầu đúng chỗ. Cursor cũng hiệu quả hơn ở database vì không phải đếm và bỏ qua N dòng. Đổi lại không nhảy tới trang bất kỳ được, nhưng feed cuộn vô hạn không cần điều đó.
:::
:::en
A feed changes constantly, with new posts inserted at the top. With offsets, if 3 posts arrive between loading page 1 and page 2, `offset=20` returns what used to be posts 18 to 37, so the last 3 posts of page 1 repeat; deletions cause gaps. A cursor points to a specific position, like "posts older than the last one seen", so the next page always starts in the right place. It's also more efficient in the database since there's no counting and skipping N rows. The trade-off is no jumping to an arbitrary page, which an infinite feed doesn't need.
:::

</details>

<details>
<summary>Q3. Virtualization hoạt động thế nào và khó ở đâu với feed có chiều cao không cố định? / How does virtualization work, and what's hard about variable-height feed items?</summary>

:::vi
Container có một phần tử bên trong cao bằng tổng chiều cao ước lượng của mọi item để thanh cuộn đúng. Mỗi item có offset bằng tổng chiều cao các item phía trên. Khi cuộn, từ `scrollTop` và chiều cao viewport, tìm nhị phân item đầu và cuối đang nhìn thấy, cộng thêm vài item overscan, rồi chỉ render những item đó và đặt vị trí bằng `translateY`. DOM luôn chỉ có vài item dù danh sách có hàng nghìn. Với chiều cao không cố định, phải ước lượng trước rồi đo thật bằng ResizeObserver và cập nhật offset. Khó nhất là giữ vị trí cuộn: khi item phía trên điểm người dùng đang đọc cao lên, ví dụ ảnh vừa tải, phải cộng chênh lệch vào `scrollTop` ngay trong cùng khung hình, nếu không nội dung nhảy. Đặt sẵn tỷ lệ khung cho ảnh giảm vấn đề này rất nhiều. Đánh đổi là item ngoài viewport không có trong DOM, nên Ctrl+F và screen reader bị ảnh hưởng.
:::
:::en
The container has an inner element as tall as the sum of all items' estimated heights so the scrollbar is right. Each item's offset is the sum of the heights above it. On scroll, from `scrollTop` and the viewport height, binary-search the first and last visible items, add a few overscan items, render only those and position them with `translateY`. The DOM holds only a handful of items even with thousands in the list. With variable heights, you estimate first, measure with a ResizeObserver and update offsets. The hardest part is keeping the scroll position: when an item above where the user is reading grows, say an image loads, you must add the delta to `scrollTop` in the same frame or the content jumps. Reserving image aspect ratios reduces this a lot. The trade-off is that off-screen items aren't in the DOM, which affects Ctrl+F and screen readers.
:::

</details>

<details>
<summary>Q4. Trong ứng dụng chat, làm sao đảm bảo tin nhắn không bị mất hoặc gửi trùng khi mạng chập chờn? / In a chat app, how do you make sure messages aren't lost or duplicated on a flaky network?</summary>

:::vi
Mỗi tin có `clientId` do client sinh ra. Tin được hiện ngay với trạng thái đang gửi và nằm trong outbox, có thể lưu trong IndexedDB để sống sót khi tải lại trang. Client gửi lại khi không nhận được ack trong thời hạn hoặc sau khi kết nối lại, luôn dùng cùng `clientId`; server dùng nó làm khóa idempotency, nếu đã thấy thì trả lại ack cũ chứ không tạo tin mới. Khi nhận ack, client thay bản tạm bằng id và seq thật. Chiều nhận thì server cấp seq tăng dần theo hội thoại; sau khi kết nối lại, client gửi seq lớn nhất đã biết để lấy phần bị lỡ, và khi seq bị nhảy thì biết đã thiếu tin để lấy bù. Client dedupe theo id nên tin nhận hai lần cũng chỉ hiện một lần. Kết nối lại dùng exponential backoff có jitter để không dồn tải vào server.
:::
:::en
Each message has a client-generated `clientId`. It's shown immediately as sending and kept in an outbox, possibly persisted to IndexedDB to survive reloads. The client resends when no ack arrives in time or after reconnecting, always with the same `clientId`; the server uses it as an idempotency key and, if it has seen it, returns the original ack instead of creating a new message. On ack, the client replaces the temporary entry with the real id and seq. For receiving, the server assigns a per-conversation increasing seq; after reconnecting the client sends its highest known seq to fetch what it missed, and when seq jumps it knows a message is missing and fetches it. The client dedupes by id, so a message received twice shows once. Reconnection uses exponential backoff with jitter so clients don't stampede the server.
:::

</details>

<details>
<summary>Q5. WebSocket, SSE hay polling cho chat và cho thông báo "có bài mới" trong feed? / WebSocket, SSE or polling for chat, and for "new posts" notifications in a feed?</summary>

:::vi
Với chat tôi chọn WebSocket vì cần hai chiều, độ trễ thấp, và có nhiều loại sự kiện như tin nhắn, đang gõ, đã đọc. Cái giá là phải tự lo kết nối lại, heartbeat, đồng bộ sau khi mất kết nối, và hạ tầng giữ kết nối lâu. Với thông báo "có N bài mới" trong feed, tần suất thấp và chỉ một chiều, nên SSE hoặc thậm chí polling mỗi một hai phút là đủ, đơn giản hơn, đi qua HTTP thông thường, dễ cache và dễ scale hơn. Tôi chọn công cụ đơn giản nhất đáp ứng yêu cầu độ trễ.
:::
:::en
For chat I'd pick WebSocket: it needs bidirectional, low-latency communication with many event types like messages, typing and read receipts. The cost is handling reconnection, heartbeats, catch-up sync after disconnects, and infrastructure for long-lived connections. For a feed's "N new posts" notice, the frequency is low and it's one-way, so SSE or even polling every minute or two is enough: simpler, plain HTTP, easier to cache and scale. I choose the simplest tool that meets the latency requirement.
:::

</details>

<details>
<summary>Q6. Vì sao nên chuẩn hóa dữ liệu feed phía client? / Why normalize feed data on the client?</summary>

:::vi
Cùng một thực thể xuất hiện ở nhiều nơi: một người dùng là tác giả của nhiều bài và comment ở nhiều bài khác, một bài hiện cả trong feed lẫn trang chi tiết. Nếu lưu lồng nhau, mỗi lần cập nhật phải tìm và sửa mọi bản sao, sót một chỗ là UI không nhất quán. Chuẩn hóa lưu mỗi thực thể đúng một bản theo id, feed chỉ là mảng id và bài chỉ giữ `authorId`. Khi like một bài hay người dùng đổi avatar, chỉ sửa một chỗ và mọi nơi đọc chỗ đó đều cập nhật. Thêm lợi ích hiệu năng: component chỉ subscribe vào đúng thực thể của mình, nên cập nhật một bài chỉ render lại một `PostCard`. Đổi lại phải ghép dữ liệu khi đọc và dọn thực thể không còn dùng, nên với dữ liệu đơn giản, ít trùng lặp thì không cần.
:::
:::en
The same entity appears in many places: a user authors many posts and comments on others, a post shows both in the feed and on its detail page. Stored nested, every update means finding and fixing every copy, and missing one leaves the UI inconsistent. Normalization stores each entity exactly once by id, the feed is just an array of ids and posts hold only an `authorId`. Liking a post or changing an avatar updates one place, and everything reading it updates. There's a performance bonus: components subscribe only to their own entity, so updating one post re-renders a single `PostCard`. The cost is joining data on read and evicting unused entities, so for simple data with little duplication it isn't needed.
:::

</details>

:::vi
## 8. Tóm tắt

- Khung 5 bước: yêu cầu → kiến trúc/component → data model và API → tối ưu (đào sâu cơ chế) → accessibility và edge cases.
- Autocomplete: debounce để chỉ gửi khi ngừng gõ, hủy request và so query để chống race condition, cache theo query cho backspace tức thì, combobox ARIA với focus ở input và `aria-activedescendant`, xử lý IME.
- News feed: dữ liệu chuẩn hóa (một bản mỗi thực thể), phân trang cursor (không trùng, không sót khi có bài mới), virtualization chỉ render vùng nhìn thấy và cộng chênh lệch vào `scrollTop` để giữ vị trí, optimistic update có hoàn tác.
- Chat: một WebSocket, outbox với `clientId` idempotent, ack và gửi lại, `seq` của server để sắp xếp và phát hiện thiếu tin, đồng bộ theo `lastSeq` sau khi kết nối lại, backoff có jitter, heartbeat.
- Luôn nghĩ tới thời gian (thứ tự response, ack mất, đồng hồ lệch), nêu trade-off và lý do, và quản lý thời gian để kịp đào sâu phần quan trọng nhất.
:::
:::en
## 8. Summary

- 5-step framework: requirements → architecture/components → data model and API → optimizations (deep-dive mechanisms) → accessibility and edge cases.
- Autocomplete: debounce so requests go out only on pauses, cancel requests and compare queries to beat race conditions, a per-query cache for instant backspace, an ARIA combobox with focus on the input and `aria-activedescendant`, IME handling.
- News feed: normalized data (one copy per entity), cursor pagination (no duplicates or gaps as posts arrive), virtualization rendering only the visible window and adding height deltas to `scrollTop` to hold position, optimistic updates with rollback.
- Chat: one WebSocket, an outbox with idempotent `clientId`s, acks and retries, server `seq` for ordering and gap detection, `lastSeq` catch-up after reconnecting, backoff with jitter, heartbeats.
- Always think about time (response order, lost acks, clock drift), state trade-offs and reasons, and manage time so you can go deep on what matters most.
:::
