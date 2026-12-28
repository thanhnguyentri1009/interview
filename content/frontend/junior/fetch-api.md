---
title_vi: Gọi API, xử lý lỗi và loading state
title_en: Calling APIs, error and loading states
summary_vi: Gọi API thì ai cũng làm được, nhưng xử lý đúng loading, lỗi mạng, lỗi HTTP, request bị huỷ và race condition mới là điều phân biệt một Junior vững. Bài này đi qua vòng đời của một lời gọi fetch (header đến trước, body là stream đến sau), vì sao fetch không reject với 404, AbortController hoạt động thế nào, race condition diễn ra theo từng bước, và cách tổ chức trong React.
summary_en: Anyone can call an API; handling loading, network errors, HTTP errors, cancelled requests and race conditions correctly is what marks a solid Junior. This walks through the lifecycle of a fetch call (headers first, body as a stream later), why fetch doesn't reject on 404, how AbortController works, how a race condition unfolds step by step, and how to structure it in React.
tags: javascript, fetch, api, react, interview
---

:::vi
## 1. Vấn đề cần giải quyết

Một request mạng có thể: thành công, trả về lỗi 4xx/5xx, mất mạng giữa chừng, chậm 30 giây, hoặc trả về sau khi người dùng đã chuyển trang. Code "happy path" chỉ xử lý trường hợp đầu tiên, nên trong thực tế người dùng gặp:

- Màn hình trắng mãi vì không có trạng thái loading hay lỗi.
- Hiển thị dữ liệu của tìm kiếm **cũ** vì request cũ trả về sau request mới (race condition).
- Cập nhật state trên component đã unmount, hoặc tệ hơn là hiển thị dữ liệu sai.
- Lỗi 500 bị coi như thành công vì `fetch` không reject với lỗi HTTP, rồi app crash khi đọc `data.items` của một object lỗi.

Một Junior cần biết gọi API **đầy đủ**: mỗi request có ba trạng thái giao diện (loading, success, error), cộng thêm trạng thái rỗng (empty), và phải huỷ được. Để làm đúng, cần hiểu `fetch` thực sự làm gì từ lúc gọi đến lúc có dữ liệu, vì phần lớn lỗi ở trên đến từ việc hiểu sai vòng đời đó.
:::
:::en
## 1. The problem

A network request can succeed, return a 4xx/5xx, lose the connection midway, take 30 seconds, or come back after the user has navigated away. "Happy path" code only handles the first case, so in production users see:

- A blank screen forever because there's no loading or error state.
- Results from an **older** search because an old request returned after a newer one (a race condition).
- State updates on an unmounted component, or worse, wrong data on screen.
- A 500 treated as success because `fetch` doesn't reject on HTTP errors, and then the app crashes reading `data.items` from an error object.

A Junior should call APIs **completely**: every request has three UI states (loading, success, error), plus an empty state, and it must be cancellable. Doing that right requires understanding what `fetch` actually does from the moment you call it to the moment you have data, because most of the bugs above come from misunderstanding that lifecycle.
:::

:::vi
## 2. Vòng đời của một lời gọi fetch

`fetch(url, options)` là API có sẵn trong trình duyệt (và trong Node.js từ phiên bản 18). Khi bạn viết `const res = await fetch('/api/users')`, chuyện sau xảy ra:

1. **Tạo `Request`.** `fetch` gộp URL và options (method, headers, body, `signal`, `credentials`...) thành một object `Request`, rồi **trả về ngay một Promise đang pending**. Luồng JS chạy tiếp, không chờ.
2. **Kiểm tra chính sách.** Trình duyệt xác định request có cùng origin không. Nếu khác origin và không phải "simple request" (ví dụ có header `Content-Type: application/json` hay header `Authorization`), trình duyệt gửi trước một request **preflight** `OPTIONS` để hỏi server có cho phép không (xem [CORS](#/fullstack/fresher/cors)).
3. **Kết nối và gửi.** Tầng network của trình duyệt (chạy ngoài luồng JS) phân giải DNS, mở hoặc tái sử dụng kết nối TCP/TLS, gửi request. Nếu server trả về redirect (301, 302...), mặc định `fetch` tự đi theo, và `res.redirected`, `res.url` cho biết URL cuối.
4. **Header về: Promise của `fetch` resolve.** Ngay khi nhận được dòng trạng thái và header, trình duyệt tạo object `Response` (có `status`, `ok`, `headers`) và resolve Promise. Lúc này **body có thể chưa về hết**. Một file 50MB vẫn cho bạn `res.status` gần như ngay lập tức.
5. **Body là một stream.** `res.body` là một `ReadableStream`. Gọi `res.json()` nghĩa là: đọc stream tới hết, giải mã byte thành chuỗi UTF-8, rồi `JSON.parse`. Đây là Promise thứ hai, và có thể reject riêng (body không phải JSON hợp lệ, hoặc mạng đứt giữa lúc tải body).
6. **Body chỉ đọc được một lần.** Sau khi stream đã bị đọc, `res.bodyUsed` là `true` và gọi `res.json()` lần nữa sẽ ném `TypeError`. Muốn đọc hai lần, gọi `res.clone()` **trước** khi đọc.

Vì vậy một lời gọi fetch luôn có **hai chỗ chờ**: chờ header (`await fetch`) và chờ body (`await res.json()`). Sơ đồ dưới đây cho thấy hai mốc đó.
:::
:::en
## 2. The lifecycle of a fetch call

`fetch(url, options)` is built into browsers (and into Node.js since version 18). When you write `const res = await fetch('/api/users')`, this happens:

1. **Create a `Request`.** `fetch` combines the URL and options (method, headers, body, `signal`, `credentials`...) into a `Request` object and **immediately returns a pending Promise**. The JS thread moves on without waiting.
2. **Check policy.** The browser determines whether the request is same-origin. If it's cross-origin and not a "simple request" (e.g. it has `Content-Type: application/json` or an `Authorization` header), the browser first sends an `OPTIONS` **preflight** to ask whether the server allows it (see [CORS](#/fullstack/fresher/cors)).
3. **Connect and send.** The browser's network layer (outside the JS thread) resolves DNS, opens or reuses a TCP/TLS connection, and sends the request. If the server answers with a redirect (301, 302...), `fetch` follows it by default; `res.redirected` and `res.url` tell you the final URL.
4. **Headers arrive: the `fetch` Promise resolves.** As soon as the status line and headers are received, the browser creates the `Response` object (with `status`, `ok`, `headers`) and resolves the Promise. At this point **the body may not have arrived yet**. A 50MB file still gives you `res.status` almost immediately.
5. **The body is a stream.** `res.body` is a `ReadableStream`. Calling `res.json()` means: read the stream to the end, decode the bytes as UTF-8, then `JSON.parse`. That's a second Promise, and it can reject on its own (invalid JSON, or the connection dropping while the body downloads).
6. **A body can be read only once.** Once the stream has been consumed, `res.bodyUsed` is `true` and calling `res.json()` again throws a `TypeError`. To read it twice, call `res.clone()` **before** reading.

So a fetch call always has **two waits**: waiting for headers (`await fetch`) and waiting for the body (`await res.json()`). The diagram below shows those two milestones.
:::

```mermaid
sequenceDiagram
    participant JS as JS thread
    participant Net as Browser network layer
    participant S as Server
    JS->>Net: fetch of /api/users
    Net-->>JS: returns pending Promise immediately
    Net->>S: HTTP request (after preflight if needed)
    S-->>Net: status line and headers
    Net-->>JS: Promise resolves with Response, status and ok known
    S-->>Net: body chunks stream in
    JS->>Net: res.json starts reading the stream
    Net-->>JS: body complete, JSON.parse, second Promise resolves
```

:::vi
## 3. Vì sao fetch không reject khi gặp 404 hay 500

**`fetch` chỉ reject khi có lỗi mạng**: mất kết nối, DNS lỗi, bị CORS chặn, request bị abort. Với HTTP 404 hay 500, Promise vẫn **fulfilled** bình thường. Bạn phải tự kiểm tra `response.ok` (true khi status 200–299) hoặc `response.status`.

Thiết kế này có lý do. Từ góc nhìn của tầng HTTP, một response 404 là một **giao tiếp thành công**: client gửi request, server nhận, hiểu, và trả lời đàng hoàng rằng "tài nguyên không có". Response đó có status, header, và thường có body mô tả lỗi (`{ "message": "User not found" }`) mà bạn rất cần đọc. Nếu `fetch` reject, bạn sẽ khó truy cập body đó. Còn lỗi mạng thì khác: **không có response nào cả**, nên không có gì để trả về ngoài một lỗi.

Còn một chi tiết về bảo mật: khi request bị CORS chặn, JS chỉ nhận được một `TypeError` chung chung như "Failed to fetch", không có status hay lý do. Đó là cố ý: nếu JS ở trang của kẻ xấu đọc được chi tiết response của một origin khác, nó có thể dò thông tin của người dùng. Lý do thật chỉ hiện trong console của DevTools.

Bảng dưới tóm tắt hai Promise của fetch đi về đâu trong từng tình huống:
:::
:::en
## 3. Why fetch doesn't reject on 404 or 500

**`fetch` only rejects on network failure**: lost connection, DNS error, blocked by CORS, aborted. For HTTP 404 or 500 the Promise still **fulfils** normally. You must check `response.ok` (true for status 200–299) or `response.status` yourself.

There's a reason for this design. From the HTTP layer's point of view, a 404 response is a **successful exchange**: the client sent a request, the server received it, understood it, and properly answered "that resource doesn't exist". That response has a status, headers, and usually a body describing the error (`{ "message": "User not found" }`) that you really want to read. If `fetch` rejected, that body would be awkward to get at. A network error is different: **there is no response at all**, so there's nothing to return but an error.

There's also a security detail: when a request is blocked by CORS, JS only gets a generic `TypeError` like "Failed to fetch", with no status or reason. That's deliberate: if JS on a malicious page could read the details of another origin's response, it could probe the user's information. The real reason only shows up in the DevTools console.

The table below summarizes where fetch's two Promises go in each situation:
:::

| Tình huống / Situation | `await fetch()` | `res.ok` | `await res.json()` |
|---|---|---|---|
| 200 + JSON hợp lệ / valid JSON | ✅ resolve | `true` | ✅ dữ liệu / data |
| 404 + JSON lỗi / error JSON | ✅ resolve | `false` | ✅ object lỗi / error object |
| 500 + trang HTML lỗi / HTML error page | ✅ resolve | `false` | ❌ `SyntaxError` (không phải JSON / not JSON) |
| 204 No Content | ✅ resolve | `true` | ❌ `SyntaxError` (body rỗng / empty body) |
| Mất mạng, DNS lỗi / Offline, DNS failure | ❌ `TypeError` | | |
| Bị CORS chặn / Blocked by CORS | ❌ `TypeError` (không có chi tiết / no details) | | |
| `abort()` trước khi header về / before headers | ❌ `AbortError` | | |
| `abort()` khi đang tải body / during body | ✅ resolve | | ❌ `AbortError` |

:::vi
Từ bảng này ta viết được một wrapper đúng: kiểm tra `res.ok`, đọc body lỗi một cách an toàn (có thể không phải JSON), xử lý riêng 204, và ném một lỗi có kèm `status` để nơi gọi phân loại được.

Vài điều khác cần nhớ khi gửi request:
- Gửi JSON phải tự `JSON.stringify` và đặt header `Content-Type: application/json`. Gửi `FormData` thì **không** đặt Content-Type, để trình duyệt tự thêm `multipart/form-data` kèm chuỗi boundary phân tách các phần.
- Cookie: mặc định `credentials: 'same-origin'`. Gọi API khác origin mà cần cookie thì đặt `credentials: 'include'`, và server phải trả `Access-Control-Allow-Credentials: true` cùng một origin cụ thể (không được dùng `*`).
- `fetch` **không có timeout** mặc định: nếu server treo, Promise có thể pending rất lâu. Dùng `AbortSignal.timeout(ms)` hoặc `AbortController` tự hẹn giờ.
:::
:::en
From this table we can write a correct wrapper: check `res.ok`, read the error body safely (it may not be JSON), handle 204 separately, and throw an error carrying the `status` so callers can classify it.

A few more things to remember when sending requests:
- To send JSON you `JSON.stringify` it and set `Content-Type: application/json` yourself. When sending `FormData`, **don't** set Content-Type; let the browser add `multipart/form-data` with the boundary string that separates the parts.
- Cookies: the default is `credentials: 'same-origin'`. For a cross-origin API that needs cookies, set `credentials: 'include'`, and the server must reply with `Access-Control-Allow-Credentials: true` and a specific origin (not `*`).
- `fetch` has **no timeout** by default: if the server hangs, the Promise can stay pending for a very long time. Use `AbortSignal.timeout(ms)` or an `AbortController` with your own timer.
:::

```ts
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {      // wait 1: headers
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init.headers,
    },
  })

  if (!res.ok) {
    // The error body may be JSON, HTML or empty: never let parsing crash here
    const text = await res.text().catch(() => '')
    let body: unknown
    try { body = JSON.parse(text) } catch { body = text }
    const message = (body as { message?: string })?.message ?? res.statusText
    throw new ApiError(res.status, message, body)
  }

  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>               // wait 2: body stream
}

// Usage
const user = await api<User>('/users/42')
await api('/users/42', { method: 'PATCH', body: JSON.stringify({ name: 'An' }) })
await api('/report', { signal: AbortSignal.timeout(10_000) }) // TimeoutError after 10s
```

:::vi
## 4. AbortController: huỷ request hoạt động thế nào

`AbortController` gồm hai phần: **controller** (người ra lệnh huỷ) và **signal** (tín hiệu được truyền cho người làm việc). Tách đôi như vậy để bạn có thể đưa `signal` cho nhiều nơi mà chỉ người giữ controller mới huỷ được. Cơ chế từng bước:

1. `const controller = new AbortController()` tạo controller kèm `controller.signal`, ban đầu `signal.aborted === false`.
2. Truyền `signal` vào `fetch(url, { signal })`. Bên trong, `fetch` đăng ký lắng nghe sự kiện `abort` trên signal đó.
3. Gọi `controller.abort()`: signal chuyển `aborted = true`, lưu `signal.reason`, và phát sự kiện `abort`.
4. `fetch` nhận sự kiện, yêu cầu tầng network dừng request, và **reject** Promise tương ứng với một `DOMException` tên `AbortError`. Nếu header đã về và bạn đang đọc body, thì Promise của `res.json()` reject.
5. Gọi `abort()` lần nữa không có tác dụng gì. Một signal đã abort thì dùng lại cho request mới sẽ bị reject ngay, nên mỗi request (mỗi lần effect chạy) cần controller mới.

Hai biến thể hay dùng: `AbortSignal.timeout(ms)` tạo một signal tự abort sau `ms` mili giây, và lỗi có tên `TimeoutError` thay vì `AbortError`, nhờ đó phân biệt được "người dùng huỷ" với "quá thời gian". Ở trình duyệt mới còn có `AbortSignal.any([a, b])` để gộp nhiều signal.

**Điều quan trọng thường bị hiểu sai: abort chỉ dừng phía client.** Nếu request đã tới server, server vẫn có thể xử lý xong. Huỷ một POST tạo đơn hàng không đảm bảo đơn không được tạo. Abort dùng để **ngừng quan tâm** tới kết quả, không phải để hoàn tác hành động.
:::
:::en
## 4. AbortController: how cancellation works

An `AbortController` has two parts: the **controller** (who issues the cancel) and the **signal** (handed to whoever does the work). The split lets you give the `signal` to many places while only the controller's owner can cancel. Step by step:

1. `const controller = new AbortController()` creates a controller with `controller.signal`, initially `signal.aborted === false`.
2. Pass the `signal` into `fetch(url, { signal })`. Internally, `fetch` listens for the `abort` event on that signal.
3. Call `controller.abort()`: the signal flips to `aborted = true`, stores `signal.reason`, and fires the `abort` event.
4. `fetch` receives the event, tells the network layer to stop the request, and **rejects** the corresponding Promise with a `DOMException` named `AbortError`. If headers have already arrived and you're reading the body, the `res.json()` Promise rejects instead.
5. Calling `abort()` again does nothing. A signal that's already aborted makes any new request using it reject immediately, so each request (each effect run) needs a fresh controller.

Two common variants: `AbortSignal.timeout(ms)` creates a signal that aborts itself after `ms` milliseconds, with an error named `TimeoutError` instead of `AbortError`, so you can tell "user cancelled" apart from "took too long". Newer browsers also have `AbortSignal.any([a, b])` to combine signals.

**An important, often misunderstood point: abort only stops the client side.** If the request already reached the server, the server may still finish processing it. Aborting a POST that creates an order doesn't guarantee the order wasn't created. Abort means **stop caring** about the result, not undo the action.
:::

:::vi
## 5. fetch hay axios?
:::
:::en
## 5. fetch or axios?
:::

| | fetch | axios |
|---|---|---|
| Cài đặt / Install | Có sẵn / Built in | Thư viện ngoài / Extra dependency |
| Lỗi HTTP 4xx/5xx | Không reject, tự kiểm tra `ok` / Doesn't reject; check `ok` | Reject mặc định / Rejects by default |
| Parse JSON | Gọi `res.json()` / Call `res.json()` | Tự động, ở `response.data` / Automatic, in `response.data` |
| Interceptor | Không có, tự viết wrapper / None; write a wrapper | Có sẵn cho request và response / Built in |
| Timeout | Qua `AbortSignal` / Via `AbortSignal` | Tuỳ chọn `timeout` / `timeout` option |
| Huỷ request | `AbortController` | `AbortController` (option `signal`) |
| Theo dõi tiến độ upload / Upload progress | Hạn chế / Limited | Có (dùng XHR bên dưới trong trình duyệt) / Yes (uses XHR in browsers) |

:::vi
Cả hai đều ổn. **Interceptor** của axios thực chất là một chuỗi hàm: request interceptor chạy trước khi gửi (ví dụ gắn header `Authorization`), response interceptor chạy sau khi có kết quả (ví dụ gặp 401 thì gọi refresh token rồi gửi lại request gốc). Với fetch, bạn làm đúng việc đó trong hàm wrapper `api()` của mình. Nhiều team chọn `fetch` cộng wrapper để không thêm dependency; team khác chọn axios vì tiện. Điều quan trọng là **có một lớp gọi API chung**, không rải `fetch` khắp component: đổi base URL, thêm header hay đổi cách xử lý 401 chỉ phải sửa một chỗ.
:::
:::en
Both are fine. Axios **interceptors** are really a chain of functions: request interceptors run before sending (e.g. attach an `Authorization` header), response interceptors run after the result comes back (e.g. on a 401, call refresh-token and resend the original request). With fetch, you do exactly that inside your own `api()` wrapper. Many teams use `fetch` plus a wrapper to avoid a dependency; others pick axios for convenience. What matters is **having one shared API layer** rather than scattering `fetch` across components: changing the base URL, adding a header or changing 401 handling then touches one place.
:::

:::vi
## 6. Race condition: diễn ra thế nào, từng bước

Hai request chạy song song trên mạng, và **không có gì đảm bảo request gửi trước sẽ về trước**: request sau có thể trúng cache của server, request trước có thể kẹt ở một truy vấn chậm. Xét ô tìm kiếm, người dùng gõ "rea" rồi "react", và code **không** huỷ request cũ:

Bảng ngay sau phần này lần theo state qua từng thời điểm.

Ở t3, ô input ghi "react" nhưng danh sách là của "rea". Lỗi không do server, mà do code chấp nhận **mọi** kết quả về sau cùng.

Cách sửa với `useEffect`: React gọi hàm cleanup của lần chạy trước **trước khi** chạy effect mới (và khi unmount). Đặt `controller.abort()` trong cleanup, thì ở t1, trước khi gửi B, React gọi cleanup của lần chạy A, A bị abort, Promise của A reject với `AbortError`, và ta bỏ qua lỗi đó. Ở t3 không còn gì để ghi đè. Một cách thay thế là cờ `let ignore = false` đặt thành `true` trong cleanup: request A vẫn chạy hết nhưng kết quả bị bỏ qua. Abort tốt hơn vì giải phóng kết nối.

**Chế độ StrictMode khi dev:** React (từ 18) cố ý mount, unmount rồi mount lại component một lần khi dev để lộ ra effect thiếu cleanup. Vì vậy bạn sẽ thấy trong tab Network một request bị "canceled" ngay đầu. Đó là dấu hiệu cleanup đang hoạt động đúng, không phải bug.
:::
:::en
## 6. Race conditions: how they unfold, step by step

Two requests travel the network concurrently, and **nothing guarantees the one sent first comes back first**: the later one may hit a server cache, the earlier one may get stuck in a slow query. Consider a search box where the user types "rea" then "react", and the code does **not** cancel the old request. The table right after this section traces the state.

At t3, the input says "react" but the list belongs to "rea". The server isn't at fault; the code accepted **whichever** result arrived last.

The fix with `useEffect`: React calls the previous run's cleanup function **before** running the effect again (and on unmount). Put `controller.abort()` in the cleanup, and at t1, before sending B, React runs the cleanup of run A, A is aborted, A's Promise rejects with `AbortError`, and we ignore that error. At t3 there's nothing left to overwrite. An alternative is a `let ignore = false` flag set to `true` in cleanup: request A still completes but its result is discarded. Abort is better because it frees the connection.

**StrictMode in dev:** React (since 18) deliberately mounts, unmounts and remounts components once in development to expose effects missing a cleanup. So you'll see one "canceled" request in the Network tab right at the start. That's a sign your cleanup works, not a bug.
:::

| Thời điểm / Time | Sự kiện / Event | State `query` | State `users` hiển thị / shown |
|---|---|---|---|
| t0 | Gõ / type "rea", effect gửi / sends A | `rea` | `[]` (loading) |
| t1 | Gõ / type "react", effect gửi / sends B | `react` | `[]` (loading) |
| t2 | B về nhanh / B returns fast → `setUsers(B)` | `react` | kết quả / results of "react" ✅ |
| t3 | A về chậm / A returns late → `setUsers(A)` | `react` | kết quả / results of "rea" ❌ |

```mermaid
sequenceDiagram
    participant U as User
    participant E as useEffect
    participant N as Network
    U->>E: query becomes rea
    E->>N: request A with signal A
    U->>E: query becomes react
    E->>E: cleanup of run A calls abort
    N-->>E: A rejects with AbortError, ignored
    E->>N: request B with signal B
    N-->>E: B resolves
    E->>U: setUsers with results of react
```

:::vi
## 7. Loading, error, empty trong React: một state machine nhỏ

Giữ state bằng một biến `status` (`'idle' | 'loading' | 'success' | 'error'`) thay vì nhiều boolean rời rạc. Ba boolean `isLoading`, `isError`, `isSuccess` cho ra 8 tổ hợp, nhưng chỉ 4 tổ hợp có nghĩa; 4 tổ hợp còn lại (như vừa loading vừa error) là bug đang chờ xảy ra. Một biến `status` biến các tổ hợp vô lý thành **không thể biểu diễn được**. Các chuyển trạng thái hợp lệ được vẽ ở sơ đồ dưới.

Hai việc bắt buộc trong effect:
1. **Huỷ request khi component unmount hoặc dependency đổi**, bằng `AbortController` trong cleanup (phần 6).
2. **Bỏ qua `AbortError`**: đó là do ta chủ động huỷ, không phải lỗi thật cần hiện cho người dùng. Nếu quên, người dùng gõ nhanh sẽ thấy thông báo lỗi nhấp nháy.

Trạng thái **empty** không phải một status riêng mà là `success` với dữ liệu rỗng, nhưng phải có giao diện riêng: một danh sách trống không có lời giải thích trông y như đang lỗi.
:::
:::en
## 7. Loading, error and empty in React: a small state machine

Keep state in a single `status` (`'idle' | 'loading' | 'success' | 'error'`) instead of several separate booleans. Three booleans `isLoading`, `isError`, `isSuccess` give 8 combinations, but only 4 make sense; the other 4 (like loading and error at once) are bugs waiting to happen. A single `status` makes impossible combinations **unrepresentable**. The valid transitions are drawn in the diagram below.

Two things the effect must do:
1. **Cancel the request when the component unmounts or a dependency changes**, with an `AbortController` in cleanup (section 6).
2. **Ignore `AbortError`**: we cancelled on purpose; it's not a real error to show the user. Forget this and fast typists will see error messages flicker.

**Empty** isn't a separate status but `success` with empty data, and it needs its own UI: an empty list with no explanation looks exactly like a failure.
:::

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> loading: query set
    loading --> success: response ok
    loading --> error: network or HTTP error
    loading --> loading: query changes, old request aborted
    success --> loading: refetch or new query
    error --> loading: retry
    success --> [*]
```

```tsx
type Status = 'idle' | 'loading' | 'success' | 'error'

function UserSearch({ query }: { query: string }) {
  const [users, setUsers] = useState<User[]>([])
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!query) return
    const controller = new AbortController()   // fresh controller per run
    setStatus('loading')
    setError(null)

    const params = new URLSearchParams({ q: query })
    api<User[]>(`/users?${params}`, { signal: controller.signal })
      .then((data) => {
        setUsers(data)
        setStatus('success')
      })
      .catch((err) => {
        if (err.name === 'AbortError') return // cancelled on purpose
        setError(err instanceof ApiError && err.status === 404 ? 'Not found' : 'Something went wrong')
        setStatus('error')
      })

    return () => controller.abort() // runs on unmount and before the next run
  }, [query, reloadKey])

  if (status === 'loading') return <Spinner />
  if (status === 'error') return <ErrorMessage text={error!} onRetry={() => setReloadKey((k) => k + 1)} />
  if (status === 'success' && users.length === 0) return <p>No users match “{query}”.</p>
  return <UserList users={users} />
}
```

:::vi
## 8. Phân loại lỗi và retry

**Phân loại lỗi để hiển thị đúng thông điệp:**
- **Lỗi mạng / timeout** (`TypeError`, `TimeoutError`): "Không có kết nối, thử lại" kèm nút Retry.
- **400/422:** lỗi dữ liệu nhập, hiện ngay cạnh trường bị sai.
- **401:** phiên hết hạn, thử refresh token hoặc chuyển về trang đăng nhập (xem [đăng nhập end-to-end](#/fullstack/junior/auth-end-to-end)).
- **403:** không có quyền, hiện thông báo thay vì nút bị lỗi.
- **404:** không tìm thấy tài nguyên.
- **429:** quá nhiều request, chờ rồi thử lại (server có thể gửi header `Retry-After`).
- **5xx:** lỗi server, thông điệp chung và cho phép thử lại; đừng in nguyên stack trace ra giao diện.

**Retry có chừng mực.** Chỉ retry lỗi có khả năng tạm thời: lỗi mạng, 5xx, 429. Độ trễ tăng theo cấp số nhân (exponential backoff): ví dụ 500ms, 1s, 2s, 4s, cộng thêm một khoảng ngẫu nhiên (jitter). Jitter quan trọng vì nếu server sập và một nghìn client cùng retry đúng sau 1 giây, chúng tạo ra một đợt tải dồn dập đúng lúc server vừa hồi phục. Không retry 4xx khác vì gửi lại y hệt cũng không khác. Cẩn thận với request **không idempotent** như POST tạo đơn hàng: request có thể đã tới server rồi mới đứt kết nối, nên retry có thể tạo hai đơn; chỉ retry khi backend hỗ trợ idempotency key.

**Trải nghiệm loading tốt:** skeleton thay cho spinner toàn trang; giữ dữ liệu cũ trong lúc tải lại; vô hiệu hoá nút submit khi đang gửi để tránh double-submit.
:::
:::en
## 8. Classifying errors and retrying

**Classify errors to show the right message:**
- **Network error / timeout** (`TypeError`, `TimeoutError`): "You're offline, try again" with a Retry button.
- **400/422:** invalid input; show it next to the offending field.
- **401:** session expired; try a token refresh or redirect to login (see [end-to-end login](#/fullstack/junior/auth-end-to-end)).
- **403:** no permission; show a message instead of a broken button.
- **404:** the resource doesn't exist.
- **429:** too many requests; wait and retry (the server may send a `Retry-After` header).
- **5xx:** server error; a generic message with a retry option; never dump a stack trace into the UI.

**Retry sensibly.** Only retry errors that are likely temporary: network errors, 5xx, 429. Delays grow exponentially (exponential backoff), e.g. 500ms, 1s, 2s, 4s, plus some randomness (jitter). Jitter matters because if the server goes down and a thousand clients all retry exactly 1 second later, they create a spike right as the server recovers. Don't retry other 4xx, since resending the same thing won't change anything. Be careful with **non-idempotent** requests like a POST that creates an order: the request may have reached the server before the connection dropped, so a retry can create two orders; only retry if the backend supports an idempotency key.

**Good loading UX:** skeletons instead of a full-page spinner; keep showing old data while refetching; disable the submit button while sending to prevent double submits.
:::

```ts
const RETRYABLE = (err: unknown) =>
  err instanceof TypeError ||                                  // network failure
  (err instanceof ApiError && (err.status >= 500 || err.status === 429))

export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn()
    } catch (err) {
      if (i >= attempts - 1 || !RETRYABLE(err)) throw err
      const delay = 500 * 2 ** i + Math.random() * 250           // backoff + jitter
      await new Promise((r) => setTimeout(r, delay))
    }
  }
}

// Only for idempotent calls (GET, or POST with an idempotency key)
const products = await withRetry(() => api<Product[]>('/products'))
```

:::vi
## 9. Trong dự án thật: dùng thư viện data fetching

Tự viết `useEffect` cho mỗi request rất lặp lại và vẫn thiếu nhiều thứ: cache, khử trùng lặp request giống nhau, retry, tự làm mới khi quay lại tab, phân trang. Vì vậy dự án React thực tế thường dùng **TanStack Query (React Query)**, **SWR**, hoặc **RTK Query**. Chúng coi dữ liệu từ server là "server state", khác với state giao diện (chi tiết ở bài [quản lý state](#/frontend/middle/state-management)).

Cơ chế cốt lõi của TanStack Query, đủ để trả lời phỏng vấn:
1. Mỗi query có một **key** (`['users', query]`). Cache là một map từ key sang dữ liệu và trạng thái.
2. Component gọi `useQuery` với key nào thì **đăng ký** (subscribe) vào entry đó. Hai component cùng key chỉ tạo **một** request.
3. Khi key đổi (người dùng gõ thêm), component chuyển sang entry mới. Kết quả của key cũ, dù về muộn, chỉ ghi vào entry của key cũ, nên **race condition biến mất theo thiết kế**. Thư viện còn truyền `signal` cho `queryFn` để huỷ request không còn ai cần.
4. Dữ liệu có thời hạn "tươi" (`staleTime`). Hết hạn thì lần sau dùng, thư viện hiển thị dữ liệu cũ ngay và tải lại ngầm (stale-while-revalidate).

Ở cấp Junior, bạn nên hiểu cách tự viết bằng `useEffect` (người phỏng vấn hay yêu cầu), và biết vì sao team dùng thư viện.
:::
:::en
## 9. In real projects: use a data-fetching library

Hand-writing `useEffect` for every request is repetitive and still misses a lot: caching, deduplicating identical requests, retries, refetching when the tab regains focus, pagination. So real React projects usually use **TanStack Query (React Query)**, **SWR**, or **RTK Query**. They treat server data as "server state", distinct from UI state (more in [state management](#/frontend/middle/state-management)).

TanStack Query's core mechanism, enough for an interview:
1. Each query has a **key** (`['users', query]`). The cache is a map from key to data and status.
2. A component calling `useQuery` with a key **subscribes** to that entry. Two components with the same key cause only **one** request.
3. When the key changes (the user types more), the component switches to the new entry. A late result for the old key only writes into the old key's entry, so **race conditions disappear by design**. The library also passes a `signal` to `queryFn` to cancel requests nobody needs anymore.
4. Data has a freshness window (`staleTime`). Once stale, the next use shows the cached data immediately and refetches in the background (stale-while-revalidate).

At Junior level you should be able to hand-write the `useEffect` version (interviewers often ask for it) and explain why teams use a library instead.
:::

```tsx
// The same search with TanStack Query: caching, dedup, retries and cancellation built in
import { useQuery } from '@tanstack/react-query'

function UserSearch({ query }: { query: string }) {
  const { data = [], isPending, isError, error } = useQuery({
    queryKey: ['users', query],
    queryFn: ({ signal }) => api<User[]>(`/users?q=${encodeURIComponent(query)}`, { signal }),
    enabled: query.length > 0,
  })
  // render based on isPending / isError / data
}
```

:::vi
## 10. Lỗi hay gặp

- **Không kiểm tra `res.ok`**, coi lỗi 500 là thành công rồi crash khi đọc dữ liệu.
- **Gọi `res.json()` trên mọi response lỗi**: server trả trang HTML lỗi thì `SyntaxError` che mất lỗi thật.
- **Đọc body hai lần** (`res.json()` rồi `res.text()`): lần thứ hai ném `TypeError`. Dùng `res.clone()` nếu cần.
- **Quên huỷ request**, gây race condition và set state sau unmount.
- **Dùng lại một controller đã abort** cho request mới: request bị reject ngay.
- **Hiện lỗi `AbortError`** cho người dùng mỗi khi họ gõ nhanh.
- **Tưởng abort huỷ được hành động phía server.**
- **Nhiều boolean** `isLoading`, `isError`, `isSuccess` không đồng bộ, tạo trạng thái vô lý.
- **Không có trạng thái rỗng**: danh sách trống trông giống như đang lỗi.
- **Ghép query string bằng tay** mà không `encodeURIComponent`; dùng `URLSearchParams`.
- **Gọi API trực tiếp trong thân component** (ngoài effect hoặc event handler): mỗi lần render gửi request, kết quả set state gây render lại, thành vòng lặp vô hạn.
- **Lưu token trong code** hoặc log nguyên response chứa dữ liệu nhạy cảm ra console.
:::
:::en
## 10. Common mistakes

- **Not checking `res.ok`**, treating a 500 as success and then crashing while reading the data.
- **Calling `res.json()` on every error response**: when the server returns an HTML error page, the `SyntaxError` hides the real error.
- **Reading the body twice** (`res.json()` then `res.text()`): the second throws a `TypeError`. Use `res.clone()` if needed.
- **Forgetting to cancel requests**, causing race conditions and state updates after unmount.
- **Reusing an aborted controller** for a new request: it rejects immediately.
- **Showing `AbortError`** to users whenever they type quickly.
- **Believing abort undoes the server-side action.**
- **Several booleans** `isLoading`, `isError`, `isSuccess` that drift out of sync and create impossible states.
- **No empty state**: an empty list looks like a failure.
- **Building query strings by hand** without `encodeURIComponent`; use `URLSearchParams`.
- **Calling an API directly in the component body** (outside an effect or event handler): every render sends a request, the result sets state, which re-renders, an infinite loop.
- **Hard-coding tokens** or logging whole responses containing sensitive data to the console.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. fetch có reject khi server trả về 404 hay 500 không? Vì sao? / Does fetch reject on a 404 or 500? Why?</summary>

:::vi
Không. `fetch` chỉ reject khi không có response nào: mất kết nối, DNS lỗi, bị CORS chặn hoặc request bị huỷ. Với 404 hay 500, về mặt HTTP đó vẫn là một trao đổi thành công: server đã trả lời, có status, header và thường có body mô tả lỗi, nên Promise fulfilled với `Response` có `ok` bằng false để bạn đọc được body đó. Vì vậy tôi luôn kiểm tra `res.ok` trong một wrapper chung, đọc body lỗi một cách an toàn vì nó có thể là HTML, và ném lỗi tự định nghĩa có kèm status. Axios thì khác, mặc định reject với status ngoài khoảng 2xx.
:::
:::en
No. `fetch` only rejects when there's no response at all: lost connection, DNS failure, a CORS block or an abort. A 404 or 500 is still a successful HTTP exchange: the server answered with a status, headers and usually a body describing the error, so the Promise fulfils with a `Response` whose `ok` is false, letting you read that body. So I always check `res.ok` in a shared wrapper, read the error body safely since it might be HTML, and throw a custom error carrying the status. Axios differs: by default it rejects for any status outside 2xx.
:::

</details>

<details>
<summary>Q2. Race condition khi gọi API là gì và xử lý thế nào? / What is a race condition when fetching and how do you handle it?</summary>

:::vi
Request chạy song song và không có gì đảm bảo request gửi trước về trước. Ô tìm kiếm gõ "a" rồi "ab" tạo hai request; nếu "a" về sau, nó ghi đè kết quả của "ab" và màn hình sai. Cách xử lý là trong `useEffect`, mỗi lần chạy tạo một `AbortController` mới và gọi `abort()` trong cleanup. React chạy cleanup của lần trước trước khi chạy lần mới, nên request cũ bị huỷ trước khi request mới được gửi, và tôi bỏ qua `AbortError`. Thay thế là cờ `ignore`. Kết hợp debounce để giảm số request. React Query giải quyết theo thiết kế vì kết quả được ghi theo query key.
:::
:::en
Requests run concurrently and nothing guarantees the first one sent returns first. Typing "a" then "ab" fires two requests; if "a" returns later, it overwrites the "ab" results and the screen is wrong. The fix: in `useEffect`, each run creates a fresh `AbortController` and calls `abort()` in cleanup. React runs the previous cleanup before the next run, so the old request is cancelled before the new one is sent, and I ignore the `AbortError`. An alternative is an `ignore` flag. Add debouncing to reduce requests. React Query solves it by design because results are stored per query key.
:::

</details>

<details>
<summary>Q3. `await fetch()` resolve lúc nào, và vì sao cần `await res.json()` nữa? / When does `await fetch()` resolve, and why do we need `await res.json()` too?</summary>

:::vi
Promise của `fetch` resolve ngay khi trình duyệt nhận được dòng trạng thái và header, lúc đó body có thể vẫn đang tải. Body là một `ReadableStream`; `res.json()` đọc stream tới hết, giải mã UTF-8 rồi `JSON.parse`, nên là một bước bất đồng bộ thứ hai và có thể lỗi riêng, ví dụ body không phải JSON hay mạng đứt giữa chừng. Nhờ tách đôi, ta biết status sớm để quyết định có đọc body không, và có thể đọc dần stream để hiện tiến độ tải. Body chỉ đọc được một lần, muốn đọc lại phải `clone()` trước.
:::
:::en
The `fetch` Promise resolves as soon as the browser receives the status line and headers, while the body may still be downloading. The body is a `ReadableStream`; `res.json()` reads it to the end, decodes UTF-8 and runs `JSON.parse`, so it's a second async step that can fail on its own, e.g. non-JSON body or a dropped connection. The split lets us learn the status early to decide whether to read the body, and to read the stream incrementally for download progress. A body can be read only once; to read it again, `clone()` first.
:::

</details>

<details>
<summary>Q4. Hãy viết một component tải danh sách sản phẩm với đầy đủ trạng thái. / Write a component that loads products with all its states.</summary>

:::vi
Tôi sẽ có state `status` với các giá trị loading, success, error, cộng `data` và `error`. Trong `useEffect` tạo `AbortController`, gọi API qua wrapper có kiểm tra `res.ok`, set dữ liệu hoặc lỗi, bỏ qua `AbortError`, và trả về cleanup gọi `abort()`. Khi render: loading thì hiện skeleton, error thì hiện thông báo kèm nút thử lại, success mà mảng rỗng thì hiện trạng thái rỗng, còn lại hiện danh sách. Nút thử lại tăng một biến `reloadKey` nằm trong dependency của effect. Trong dự án thật tôi sẽ dùng React Query để có cache và retry.
:::
:::en
I'd keep a `status` state (loading, success, error) plus `data` and `error`. In `useEffect` I create an `AbortController`, call the API through a wrapper that checks `res.ok`, set data or error, ignore `AbortError`, and return a cleanup that calls `abort()`. When rendering: loading shows a skeleton, error shows a message with a retry button, success with an empty array shows an empty state, otherwise the list. The retry button bumps a `reloadKey` in the effect's dependencies. In a real project I'd use React Query for caching and retries.
:::

</details>

<details>
<summary>Q5. Khi nào nên retry một request thất bại? / When should you retry a failed request?</summary>

:::vi
Chỉ retry khi lỗi có khả năng tạm thời: lỗi mạng, timeout, 5xx, 429. Dùng exponential backoff có jitter, tức là chờ tăng dần cộng một khoảng ngẫu nhiên để hàng loạt client không retry cùng lúc khi server vừa hồi phục, và giới hạn số lần. Không retry 400, 401, 403, 404 vì gửi lại cũng không khác. Với request không idempotent như POST tạo đơn hàng, request có thể đã tới server trước khi kết nối đứt, nên chỉ retry khi backend hỗ trợ idempotency key, nếu không có thể tạo trùng.
:::
:::en
Only retry errors that are likely temporary: network errors, timeouts, 5xx, 429. Use exponential backoff with jitter, growing delays plus randomness so many clients don't retry in lockstep right as the server recovers, and cap the attempts. Don't retry 400, 401, 403 or 404 since resending won't change anything. For non-idempotent requests like a POST creating an order, the request may have reached the server before the connection dropped, so only retry if the backend supports an idempotency key; otherwise you may create duplicates.
:::

</details>

<details>
<summary>Q6. Vì sao dự án thường dùng React Query thay vì tự viết useEffect? / Why do projects use React Query instead of hand-written useEffect?</summary>

:::vi
Tự viết `useEffect` phải lặp lại logic loading, lỗi, huỷ request ở mọi nơi, và vẫn thiếu cache, khử trùng lặp, retry, làm mới khi focus lại tab, hay đồng bộ dữ liệu sau khi mutation. React Query giữ một cache theo query key; component subscribe vào key, nên nhiều component cùng key chỉ gửi một request, kết quả muộn của key cũ không ghi đè được key mới, và dữ liệu cũ hiển thị ngay trong khi tải lại ngầm. Code component ngắn gọn hơn nhiều.
:::
:::en
Hand-written `useEffect` repeats loading, error and cancellation logic everywhere and still lacks caching, deduplication, retries, refetch on window focus, and syncing after mutations. React Query keeps a cache keyed by query key; components subscribe to keys, so several components with the same key send one request, a late result for an old key can't overwrite the new one, and cached data shows instantly while refetching in the background. Component code gets much shorter.
:::

</details>

:::vi
## 12. Tóm tắt

- `fetch` có hai chỗ chờ: Promise đầu resolve khi header về, body là stream đọc bằng `res.json()` và chỉ đọc được một lần.
- `fetch` chỉ reject khi không có response (mạng, CORS, abort); 404/500 vẫn fulfilled, luôn kiểm tra `res.ok`.
- Có một lớp API chung: gắn header, đọc body lỗi an toàn, xử lý 204, ném lỗi kèm status.
- `AbortController` phát sự kiện abort cho signal, fetch reject với `AbortError`; abort chỉ dừng phía client.
- Race condition xảy ra vì request về không theo thứ tự gửi; huỷ request cũ trong cleanup của effect.
- Dùng một biến `status` như state machine; có trạng thái empty riêng; bỏ qua `AbortError`.
- Retry chỉ lỗi tạm thời, có backoff và jitter; dự án thật dùng TanStack Query, SWR hoặc RTK Query.
:::
:::en
## 12. Summary

- `fetch` has two waits: the first Promise resolves when headers arrive; the body is a stream read with `res.json()`, readable only once.
- `fetch` only rejects when there's no response (network, CORS, abort); 404/500 still fulfil, so always check `res.ok`.
- Have one shared API layer: headers, safe error-body parsing, 204 handling, errors carrying the status.
- `AbortController` fires an abort event on the signal and fetch rejects with `AbortError`; abort only stops the client side.
- Race conditions happen because responses don't arrive in send order; abort the old request in the effect's cleanup.
- Use a single `status` as a state machine, give empty its own UI, and ignore `AbortError`.
- Retry only transient errors with backoff and jitter; real projects use TanStack Query, SWR or RTK Query.
:::
