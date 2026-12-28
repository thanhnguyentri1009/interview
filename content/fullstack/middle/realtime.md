---
title_vi: "Realtime: WebSocket, SSE, polling"
title_en: "Realtime: WebSocket, SSE, polling"
summary_vi: "HTTP vốn là client hỏi, server trả lời. Muốn server chủ động đẩy dữ liệu (chat, thông báo, giá cổ phiếu) thì có bốn lựa chọn: polling, long polling, Server-Sent Events và WebSocket. Bài này mổ xẻ cơ chế từng loại trên đường truyền (định dạng event-stream, cơ chế reconnect của EventSource, handshake Upgrade và frame của WebSocket), cách viết cả hai phía, cách thiết kế để không mất tin khi kết nối đứt, và cách scale lên nhiều server bằng pub/sub."
summary_en: "HTTP is client asks, server answers. To let the server push data (chat, notifications, stock prices) there are four options: polling, long polling, Server-Sent Events and WebSockets. This article takes apart how each works on the wire (the event-stream format, EventSource's reconnection, the WebSocket Upgrade handshake and frames), shows both sides in code, explains how to design so messages survive dropped connections, and how to scale across servers with pub/sub."
tags: websocket, sse, polling, realtime, fullstack, scaling, interview
---

:::vi
## 1. Vấn đề: server muốn nói trước

Trong HTTP thông thường, chỉ client mới mở đầu cuộc nói chuyện: client gửi request, server trả response, xong. Server không có cách nào "gọi" trình duyệt khi có tin nhắn mới, vì trình duyệt không lắng nghe trên cổng nào cả, và thường nằm sau NAT hoặc firewall. Muốn server đẩy được dữ liệu, **client phải mở sẵn một đường đi** và giữ nó, hoặc hỏi đủ thường xuyên.

Nhiều tính năng cần đúng điều đó: chat, thông báo, trạng thái đơn hàng, dashboard giám sát, cộng tác chỉnh sửa, tiến độ một job dài. Có bốn kỹ thuật chính, từ đơn giản đến phức tạp:

1. **Short polling**: client hỏi định kỳ, ví dụ mỗi 5 giây.
2. **Long polling**: client hỏi, server **giữ request** cho đến khi có dữ liệu mới (hoặc hết thời gian chờ) rồi mới trả lời; client nhận xong hỏi tiếp ngay.
3. **Server-Sent Events (SSE)**: client mở một response HTTP kéo dài, server ghi từng sự kiện vào đó theo định dạng `text/event-stream`. Một chiều: server tới client.
4. **WebSocket**: bắt đầu bằng một request HTTP có header `Upgrade: websocket`, sau đó chính kết nối TCP đó được chuyển sang giao thức WebSocket: **hai chiều**, gửi message dạng text hoặc binary bất cứ lúc nào.

Chọn sai sẽ trả giá: dùng WebSocket cho một thanh thông báo cập nhật mỗi phút là phức tạp hoá; dùng polling 1 giây cho 100.000 người dùng nghĩa là khoảng 100.000 request mỗi giây, phần lớn chỉ để nghe "không có gì mới", tức là tự DDoS server của mình. Để chọn đúng, cần hiểu từng kỹ thuật thực sự làm gì trên đường truyền.
:::
:::en
## 1. The problem: the server wants to speak first

In plain HTTP, only the client starts a conversation: the client sends a request, the server sends a response, done. The server has no way to "call" the browser when a new message arrives, because the browser isn't listening on any port and usually sits behind NAT or a firewall. For the server to push data, **the client has to open a path in advance** and keep it open, or ask often enough.

Many features need exactly that: chat, notifications, order status, monitoring dashboards, collaborative editing, progress of a long job. There are four main techniques, from simple to complex:

1. **Short polling**: the client asks periodically, e.g. every 5 seconds.
2. **Long polling**: the client asks, and the server **holds the request** until there's new data (or a timeout), then answers; the client immediately asks again.
3. **Server-Sent Events (SSE)**: the client opens a long-lived HTTP response, and the server writes events into it in the `text/event-stream` format. One-way: server to client.
4. **WebSocket**: starts as an HTTP request with an `Upgrade: websocket` header, after which that same TCP connection switches to the WebSocket protocol: **bidirectional**, text or binary messages at any time.

Picking wrong costs you: WebSocket for a notification badge that updates once a minute is overengineering; 1-second polling for 100,000 users means roughly 100,000 requests per second, most of them just to hear "nothing new", which is DDoSing your own server. To choose well you need to understand what each technique actually does on the wire.
:::

:::vi
## 2. Short polling và long polling: cơ chế từng bước

**Short polling** đơn giản đến mức không có cơ chế gì đặc biệt:

1. Client gọi `GET /api/notifications?since=42`.
2. Server truy vấn database, trả ngay danh sách (thường là rỗng) cùng con trỏ mới.
3. Client đặt `setTimeout` 5 giây rồi lặp lại bước 1.

Độ trễ tối đa bằng chu kỳ (một sự kiện vừa xảy ra ngay sau lần hỏi phải đợi gần trọn 5 giây), còn chi phí tỉ lệ với **số client × tần suất**, bất kể có dữ liệu mới hay không. Đổi lại, mỗi request là một request HTTP bình thường: đi qua mọi proxy, cache được, chạy được trên serverless, và server không phải giữ trạng thái kết nối nào.

**Long polling** đảo ngược chỗ chờ: thay vì client chờ giữa các lần hỏi, **server chờ trước khi trả lời**.

1. Client gọi `GET /api/notifications?since=42`.
2. Server kiểm tra: nếu đã có sự kiện mới hơn 42, trả ngay.
3. Nếu chưa, server **không trả lời**, mà đăng ký request này vào danh sách chờ (ví dụ một listener trên kênh pub/sub) và đặt một timer, ví dụ 25 giây.
4. Khi có sự kiện, server trả response chứa sự kiện và gỡ listener. Nếu timer hết trước, server trả response rỗng (ví dụ `204`).
5. Client nhận response xong **gửi request mới ngay lập tức**, quay về bước 1.

Vì sao timeout chỉ khoảng 20–30 giây mà không giữ mãi? Vì proxy, load balancer và chính trình duyệt đều có timeout cho request không có phản hồi; trả lời rỗng trước các giới hạn đó giúp kết nối không bị cắt ngang một cách khó hiểu. Điểm yếu của long polling: giữa lúc nhận response và lúc request mới đến server có một khe hở nhỏ, sự kiện xảy ra trong khe hở này chỉ không bị mất nếu client gửi kèm con trỏ `since`. Ngoài ra mỗi sự kiện tốn trọn một vòng request/response với đầy đủ header. Ngày nay long polling chủ yếu là phương án dự phòng khi môi trường chặn WebSocket.

Bảng dưới so sánh một khoảng 30 giây có hai sự kiện xảy ra ở giây 7 và giây 21:
:::
:::en
## 2. Short polling and long polling: the mechanism step by step

**Short polling** is so simple there's no special mechanism:

1. The client calls `GET /api/notifications?since=42`.
2. The server queries the database and immediately returns the list (usually empty) plus a new cursor.
3. The client sets a 5-second `setTimeout` and repeats step 1.

Worst-case latency equals the interval (an event that happens just after a poll waits almost the full 5 seconds), and cost scales with **clients × frequency** regardless of whether there's anything new. In return, every request is an ordinary HTTP request: it passes through any proxy, can be cached, runs on serverless, and the server keeps no connection state.

**Long polling** moves the waiting: instead of the client waiting between polls, **the server waits before answering**.

1. The client calls `GET /api/notifications?since=42`.
2. The server checks: if there are events newer than 42, it answers immediately.
3. If not, the server **doesn't answer**. It registers this request in a waiting list (e.g. a listener on a pub/sub channel) and sets a timer, say 25 seconds.
4. When an event arrives, the server responds with it and removes the listener. If the timer fires first, it sends an empty response (e.g. `204`).
5. As soon as the client gets a response, it **sends a new request right away**, back to step 1.

Why a 20–30 second timeout rather than holding forever? Proxies, load balancers and the browser itself all time out requests that get no response; answering empty before those limits keeps the connection from being cut mysteriously. Long polling's weak spot: between receiving a response and the next request reaching the server there's a small gap, and events in that gap are only safe if the client sends the `since` cursor. Also, each event costs a full request/response round trip with all its headers. Today long polling is mostly a fallback for environments that block WebSockets.

The table compares a 30-second window with two events, at second 7 and second 21:
:::

| Giây / Second | Short polling (5s) | Long polling (25s timeout) |
|---|---|---|
| 0 | request → `[]` | request mở, server chờ / request open, server waits |
| 5 | request → `[]` | vẫn chờ / still waiting |
| 7 | (sự kiện A xảy ra / event A happens) | response `[A]` ngay, request mới mở / responds `[A]` at once, new request opens |
| 10 | request → `[A]` (trễ 3s / 3s late) | chờ / waiting |
| 15, 20 | request → `[]` | chờ / waiting |
| 21 | (sự kiện B / event B) | response `[B]` ngay / responds `[B]` at once |
| 25, 30 | request → `[B]` (trễ 4s / 4s late), `[]` | chờ / waiting |
| Tổng / Total | 7 request, 5 rỗng / 7 requests, 5 empty | 3 request, 0 rỗng / 3 requests, 0 empty |

:::vi
## 3. Server-Sent Events: định dạng và cơ chế reconnect

SSE là một response HTTP **không bao giờ kết thúc** (cho đến khi một bên đóng). Server gửi header `Content-Type: text/event-stream` rồi giữ kết nối và ghi dần từng đoạn text. Định dạng rất đơn giản, mỗi sự kiện gồm vài dòng `trường: giá trị` và kết thúc bằng **một dòng trống**:

- `data:` nội dung. Nhiều dòng `data:` liên tiếp được nối lại bằng ký tự xuống dòng.
- `event:` tên loại sự kiện. Không có thì mặc định là `message`.
- `id:` ID của sự kiện. Trình duyệt ghi nhớ ID cuối cùng đã nhận.
- `retry:` số mili giây trình duyệt nên chờ trước khi kết nối lại.
- Dòng bắt đầu bằng `:` là comment, bị bỏ qua. Thường dùng làm heartbeat.

Phía trình duyệt, `EventSource` lo toàn bộ vòng đời. Nó có ba trạng thái `readyState`: `CONNECTING` (0), `OPEN` (1), `CLOSED` (2). Cơ chế cụ thể:

1. `new EventSource(url)` gửi một `GET` với header `Accept: text/event-stream`. Trạng thái `CONNECTING`.
2. Nếu server trả `200` với đúng content type, trạng thái chuyển `OPEN` và sự kiện `open` được bắn.
3. Trình duyệt đọc stream theo từng dòng. Mỗi khi gặp dòng trống, nó gom các trường đã đọc thành một sự kiện và dispatch tới listener tương ứng với `event:`. Nếu có `id:`, nó cập nhật "last event ID".
4. Khi kết nối đứt (mạng mất, server restart, proxy cắt), trình duyệt bắn sự kiện `error`, chuyển về `CONNECTING`, chờ khoảng thời gian `retry` (giá trị mặc định do trình duyệt chọn, thường vài giây), rồi **tự gửi lại request** kèm header `Last-Event-ID` bằng ID cuối cùng đã nhận.
5. Server đọc `Last-Event-ID`, gửi bù các sự kiện sau ID đó, rồi tiếp tục stream như bình thường.
6. Có hai trường hợp trình duyệt **ngừng thử lại** và chuyển hẳn sang `CLOSED`: server trả status khác `200` (ví dụ `401`, `500`) hoặc content type sai; và server trả `204 No Content`, đây là cách server chủ động bảo client "đừng kết nối lại nữa". Khi đó ứng dụng phải tự quyết định có tạo `EventSource` mới hay không.

Vì sao SSE hữu ích dù chỉ một chiều? Vì phần lớn tính năng "realtime" chỉ cần server đẩy xuống; client gửi lên đã có request HTTP thường (POST tạo tin nhắn), vốn có sẵn xác thực, validate, rate limit. SSE vẫn là HTTP nên đi qua proxy, load balancer và HTTP/2 tốt. Hạn chế: chỉ truyền text UTF-8 (binary phải mã hoá base64), và `EventSource` không cho đặt header tuỳ ý, nên thường xác thực bằng cookie. Trên HTTP/1.1, trình duyệt giới hạn số kết nối đồng thời tới một origin (khoảng 6), nên mở SSE ở nhiều tab có thể làm nghẽn các request khác; HTTP/2 ghép nhiều stream trên một kết nối nên giảm vấn đề này.

Sơ đồ dưới đây theo dõi một phiên SSE bị đứt giữa chừng và tự phục hồi.
:::
:::en
## 3. Server-Sent Events: the format and the reconnection mechanism

SSE is an HTTP response that **never ends** (until one side closes it). The server sends `Content-Type: text/event-stream`, then keeps the connection and writes text chunks over time. The format is very simple: each event is a few `field: value` lines, terminated by **a blank line**:

- `data:` the payload. Consecutive `data:` lines are joined with a newline.
- `event:` the event type. Defaults to `message` if absent.
- `id:` the event ID. The browser remembers the last ID it received.
- `retry:` how many milliseconds the browser should wait before reconnecting.
- A line starting with `:` is a comment and is ignored. Commonly used as a heartbeat.

In the browser, `EventSource` manages the whole lifecycle. It has three `readyState` values: `CONNECTING` (0), `OPEN` (1), `CLOSED` (2). The mechanism:

1. `new EventSource(url)` sends a `GET` with `Accept: text/event-stream`. State `CONNECTING`.
2. If the server replies `200` with the right content type, the state becomes `OPEN` and an `open` event fires.
3. The browser reads the stream line by line. On each blank line it assembles the fields read so far into an event and dispatches it to the listener matching `event:`. If there was an `id:`, it updates the "last event ID".
4. When the connection drops (network loss, server restart, a proxy cutting it), the browser fires `error`, goes back to `CONNECTING`, waits the `retry` delay (the default is browser-chosen, typically a few seconds), then **resends the request on its own** with a `Last-Event-ID` header carrying the last ID received.
5. The server reads `Last-Event-ID`, replays the events after it, then continues streaming normally.
6. There are two cases where the browser **stops retrying** and moves to `CLOSED` for good: the server returns a status other than `200` (e.g. `401`, `500`) or the wrong content type; and the server returns `204 No Content`, which is how a server deliberately tells the client "don't reconnect". The application then has to decide whether to create a new `EventSource`.

Why is SSE useful despite being one-way? Because most "realtime" features only need server push; the client already sends data with ordinary HTTP requests (a POST to create a message), which come with auth, validation and rate limiting for free. SSE is still HTTP, so it passes through proxies, load balancers and HTTP/2 nicely. Limits: text only, UTF-8 (binary must be base64-encoded), and `EventSource` can't set custom headers, so auth is usually via cookies. Over HTTP/1.1, browsers limit concurrent connections per origin (around 6), so SSE in many tabs can starve other requests; HTTP/2 multiplexes streams over one connection, which mitigates this.

The diagram follows an SSE session that drops midway and recovers on its own.
:::

```mermaid
sequenceDiagram
    participant B as Browser EventSource
    participant S as Server
    participant D as Event store
    B->>S: GET /stream, Accept text/event-stream
    S-->>B: 200, Content-Type text/event-stream
    S-->>B: id 41, event notification, data
    S-->>B: id 42, event notification, data
    Note over B,S: connection drops, browser remembers last id 42
    B->>B: fire error, state CONNECTING, wait retry delay
    B->>S: GET /stream with Last-Event-ID 42
    S->>D: load events after 42
    D-->>S: events 43, 44
    S-->>B: id 43, then id 44 (replay)
    S-->>B: comment ping every 25s (heartbeat)
```

```text
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache

retry: 5000

id: 43
event: notification
data: {"text":"Order shipped"}

: ping

id: 44
event: notification
data: {"text":"Line one"}
data: {"text":"payload may span lines"}

```

```ts
// server/sse.ts — SSE endpoint with Express
import express from 'express'
import { requireUser } from './auth'
import { subscribe, getEventsSince } from './notifications'

const app = express()

app.get('/api/notifications/stream', requireUser, async (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform', // stop proxies from buffering/compressing
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // tell Nginx not to buffer this response
  })

  const send = (e: { id: string; type: string; data: unknown }) => {
    res.write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`)
  }

  // Subscribe BEFORE replaying, then dedupe on the client by id,
  // so an event published during the replay query isn't lost
  const unsubscribe = subscribe(req.user.id, send)

  // Replay anything the client missed while disconnected
  const lastId = req.header('Last-Event-ID')
  if (lastId) for (const e of await getEventsSince(req.user.id, lastId)) send(e)

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000) // comment line keeps idle proxies from closing

  req.on('close', () => {
    clearInterval(heartbeat)
    unsubscribe()
  })
})
```

```tsx
// client/useNotifications.ts — EventSource reconnects on its own
import { useEffect, useState } from 'react'

type Notification = { id: string; text: string }

export function useNotifications() {
  const [items, setItems] = useState<Notification[]>([])
  const [status, setStatus] = useState<'connecting' | 'open' | 'closed'>('connecting')

  useEffect(() => {
    const es = new EventSource('/api/notifications/stream', { withCredentials: true })
    es.onopen = () => setStatus('open')
    es.addEventListener('notification', (e) => {
      const n: Notification = JSON.parse((e as MessageEvent).data)
      // Dedupe: a replay may deliver an event we already have
      setItems((prev) => (prev.some((p) => p.id === n.id) ? prev : [n, ...prev]))
    })
    es.onerror = () => {
      // CONNECTING means the browser is retrying; CLOSED means it gave up (e.g. 401)
      setStatus(es.readyState === EventSource.CLOSED ? 'closed' : 'connecting')
    }
    return () => es.close()
  }, [])

  return { items, status }
}
```

:::vi
## 4. WebSocket: handshake Upgrade và frame

WebSocket (RFC 6455) giải bài toán khác: một kênh **hai chiều, độ trễ thấp, chi phí mỗi message rất nhỏ**. Nó cần đi qua hạ tầng web sẵn có (cổng 80/443, proxy), nên được thiết kế để bắt đầu như một request HTTP rồi "lột xác". Các bước của handshake:

1. Trình duyệt mở kết nối TCP (và TLS nếu là `wss://`) tới server.
2. Trình duyệt gửi một request `GET` với các header đặc biệt: `Connection: Upgrade`, `Upgrade: websocket`, `Sec-WebSocket-Version: 13`, `Sec-WebSocket-Key` (16 byte ngẫu nhiên mã hoá base64), và `Origin`. Cookie của domain đó cũng được gửi kèm tự động.
3. Server kiểm tra request: Origin có hợp lệ không, cookie hay ticket có xác thực được user không. Đây là **thời điểm duy nhất** còn ở dạng HTTP, nên mọi việc xác thực và từ chối (trả `401`, `403`) nên làm tại đây.
4. Nếu chấp nhận, server trả `101 Switching Protocols` kèm `Sec-WebSocket-Accept`. Giá trị này là base64 của SHA-1 tính trên chuỗi `Sec-WebSocket-Key` nối với một GUID cố định trong RFC. Mục đích không phải bảo mật: nó chứng minh bên kia thực sự hiểu giao thức WebSocket, không phải một server hay proxy HTTP vô tình trả lời.
5. Từ byte tiếp theo, kết nối TCP **không còn nói HTTP nữa**. Hai bên trao đổi **frame** WebSocket.

Mỗi frame có header nhỏ (vài byte) gồm: bit `FIN` (đây có phải frame cuối của message không, vì một message lớn có thể chia thành nhiều frame), **opcode** cho biết loại frame, bit `MASK`, độ dài payload. Các opcode quan trọng:

- `0x1` text (UTF-8), `0x2` binary, `0x0` frame tiếp nối.
- `0x8` close: mang mã đóng (ví dụ `1000` là đóng bình thường, `1001` là "going away" khi server tắt hoặc tab đóng). Mã `1006` không bao giờ được gửi trên đường truyền; trình duyệt báo nó khi kết nối mất mà không có close frame.
- `0x9` ping và `0xA` pong: frame điều khiển để kiểm tra kết nối còn sống. Bên nhận ping phải trả pong. Trình duyệt tự trả pong, nhưng API `WebSocket` của trình duyệt **không cho JavaScript gửi ping**, nên nếu client muốn tự phát hiện kết nối chết thì phải làm heartbeat ở tầng ứng dụng (gửi một message `{type:"ping"}`).

Frame từ client lên server **bắt buộc được mask** bằng một khoá 4 byte ngẫu nhiên (XOR payload). Lý do: ngăn trang độc hại tạo ra chuỗi byte trông giống một request HTTP hợp lệ, có thể đầu độc cache của các proxy trung gian không hiểu WebSocket. Frame từ server xuống thì không mask.

So với HTTP, sau handshake mỗi message chỉ tốn vài byte header thay vì hàng trăm byte header HTTP, và không cần vòng request/response, nên đây là lựa chọn tốt khi client gửi nhiều và liên tục: chat có trạng thái "đang gõ", game, cộng tác realtime. Cái giá: vì không còn là HTTP, bạn mất mọi thứ HTTP cho miễn phí: không có status code cho từng message, không có cache, middleware xác thực theo request không còn áp dụng, phải tự thiết kế định dạng message, reconnect, heartbeat, và hạ tầng (load balancer, proxy) phải hỗ trợ kết nối lâu dài.
:::
:::en
## 4. WebSocket: the Upgrade handshake and frames

WebSocket (RFC 6455) solves a different problem: a **bidirectional, low-latency channel with tiny per-message overhead**. It has to traverse existing web infrastructure (ports 80/443, proxies), so it's designed to start as an HTTP request and then shed that skin. The handshake steps:

1. The browser opens a TCP connection (plus TLS for `wss://`) to the server.
2. The browser sends a `GET` with special headers: `Connection: Upgrade`, `Upgrade: websocket`, `Sec-WebSocket-Version: 13`, `Sec-WebSocket-Key` (16 random bytes, base64-encoded), and `Origin`. Cookies for that domain are attached automatically.
3. The server checks the request: is the Origin allowed, does the cookie or ticket identify a user? This is the **only moment** the exchange is still HTTP, so all authentication and rejection (`401`, `403`) belongs here.
4. If it accepts, the server replies `101 Switching Protocols` with `Sec-WebSocket-Accept`. That value is the base64 of a SHA-1 over the `Sec-WebSocket-Key` concatenated with a fixed GUID from the RFC. Its purpose isn't security: it proves the other side genuinely speaks WebSocket and isn't an HTTP server or proxy answering by accident.
5. From the next byte on, the TCP connection **no longer speaks HTTP**. Both sides exchange WebSocket **frames**.

Each frame has a small header (a few bytes): a `FIN` bit (is this the last frame of the message, since a large message can be split across frames), an **opcode** giving the frame type, a `MASK` bit, and the payload length. The important opcodes:

- `0x1` text (UTF-8), `0x2` binary, `0x0` continuation.
- `0x8` close: carries a close code (e.g. `1000` normal closure, `1001` "going away" when a server shuts down or a tab closes). Code `1006` is never sent on the wire; the browser reports it when the connection was lost without a close frame.
- `0x9` ping and `0xA` pong: control frames to check the connection is alive. The receiver of a ping must answer with a pong. Browsers answer pongs automatically, but the browser `WebSocket` API **doesn't let JavaScript send pings**, so if the client wants to detect a dead connection itself it needs an application-level heartbeat (a `{type:"ping"}` message).

Client-to-server frames **must be masked** with a random 4-byte key (XOR over the payload). The reason: to stop a malicious page from producing byte sequences that look like a valid HTTP request, which could poison the cache of intermediary proxies that don't understand WebSocket. Server-to-client frames are not masked.

Compared with HTTP, after the handshake each message costs only a few header bytes instead of hundreds of bytes of HTTP headers, with no request/response round trip, so it's a good fit when the client sends a lot, continuously: chat with "typing" indicators, games, real-time collaboration. The price: since it's no longer HTTP, you lose everything HTTP gave you for free: no status code per message, no caching, per-request auth middleware no longer applies, and you design the message format, reconnection and heartbeats yourself, while your infrastructure (load balancers, proxies) must support long-lived connections.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    B->>S: TCP and TLS handshake
    B->>S: GET /ws with Upgrade websocket, Sec-WebSocket-Key, Origin, Cookie
    S->>S: check Origin and session, reject with 401 or 403 if invalid
    S-->>B: 101 Switching Protocols, Sec-WebSocket-Accept
    Note over B,S: same TCP connection now carries WebSocket frames
    B->>S: text frame (masked) chat.send
    S-->>B: text frame chat.ack
    S-->>B: text frame chat.new from another user
    S->>B: ping frame
    B-->>S: pong frame (automatic)
    S-->>B: close frame 1001 going away
    B-->>S: close frame echo, then TCP closes
```

```ts
// server/ws.ts — WebSocket with the `ws` library, auth during the upgrade
import { WebSocketServer, type WebSocket } from 'ws'
import type { Server } from 'node:http'
import { sessionFromCookie } from './auth'

export function attachWs(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 }) // cap message size

  server.on('upgrade', async (req, socket, head) => {
    // Still HTTP here: the only place to reject cleanly
    if (req.headers.origin !== process.env.APP_ORIGIN) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      return socket.destroy()
    }
    const user = await sessionFromCookie(req.headers.cookie)
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      return socket.destroy()
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, user))
  })

  wss.on('connection', (ws: WebSocket & { alive?: boolean }, user: { id: string }) => {
    ws.alive = true
    ws.on('pong', () => (ws.alive = true))
    ws.on('message', (raw) => {
      const msg = safeParse(raw.toString()) // validate every incoming message
      if (msg?.type === 'chat.send') handleChat(user, msg, ws)
    })
  })

  // Heartbeat: drop connections that stopped answering pings (dead mobile networks, sleeping laptops)
  setInterval(() => {
    for (const ws of wss.clients as Set<WebSocket & { alive?: boolean }>) {
      if (!ws.alive) { ws.terminate(); continue }
      ws.alive = false
      ws.ping()
    }
  }, 30_000)
}
```

```ts
// client/ws-client.ts — reconnect with exponential backoff and jitter
export function connect(url: string, onMessage: (m: unknown) => void) {
  let attempt = 0
  let ws: WebSocket
  let closedByUser = false

  const open = () => {
    ws = new WebSocket(url)
    ws.onopen = () => {
      attempt = 0
      ws.send(JSON.stringify({ type: 'resume', lastSeq: getLastSeq() })) // ask for missed messages
    }
    ws.onmessage = (e) => onMessage(JSON.parse(e.data))
    ws.onclose = (e) => {
      if (closedByUser || e.code === 4401) return // app-defined code: auth failed, don't retry blindly
      const delay = Math.min(30_000, 1000 * 2 ** attempt++) * (0.5 + Math.random() / 2)
      setTimeout(open, delay) // jitter avoids every client reconnecting at the same instant
    }
  }
  open()
  return {
    send: (m: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m)),
    close: () => { closedByUser = true; ws.close(1000) },
  }
}
```

:::vi
## 5. So sánh và cách chọn

Sau khi hiểu cơ chế, bảng so sánh trở nên dễ giải thích: mọi khác biệt đều xuất phát từ việc kỹ thuật đó còn là HTTP hay không, và ai giữ kết nối.
:::
:::en
## 5. Comparison and how to choose

Once you understand the mechanisms, the comparison table explains itself: every difference comes from whether the technique is still HTTP, and who holds the connection.
:::

| | Short polling | Long polling | SSE | WebSocket |
|---|---|---|---|---|
| Chiều / Direction | Client hỏi / Client asks | Client hỏi, server giữ / Client asks, server holds | Server → client | Hai chiều / Both ways |
| Độ trễ / Latency | Tối đa = chu kỳ / Up to the interval | Thấp / Low | Thấp / Low | Thấp nhất / Lowest |
| Hạ tầng / Infra | HTTP thường / Plain HTTP | Request kéo dài / Long requests | Response kéo dài / Long responses | Giao thức riêng sau `101` / Own protocol after `101` |
| Reconnect | Không cần / N/A | Tự viết / Manual | Có sẵn + `Last-Event-ID` / Built in | Tự viết / Manual |
| Dữ liệu / Data | Bất kỳ / Any | Bất kỳ / Any | Text UTF-8 | Text và binary / Text and binary |
| Serverless | ✅ | ⚠️ giới hạn thời gian / time limits | ⚠️ giới hạn thời gian / time limits | ❌ cần dịch vụ riêng / needs a dedicated service |

:::vi
Quy trình chọn của tôi là ba câu hỏi theo thứ tự. Thứ nhất, **chấp nhận trễ bao nhiêu?** Nếu vài giây đến vài chục giây là ổn và số người dùng vừa phải, short polling là đủ, kèm `ETag` hoặc con trỏ `since` để response rỗng rất rẻ. Thứ hai, **dữ liệu đi chiều nào?** Nếu chỉ server đẩy xuống, chọn SSE. Thứ ba, **client có gửi liên tục, nhiều message nhỏ không?** Nếu có, như con trỏ chuột trong công cụ cộng tác hoặc trạng thái game, mới cần WebSocket. Sơ đồ dưới đây tóm tắt quyết định đó.
:::
:::en
My selection process is three questions in order. First, **how much delay is acceptable?** If seconds to tens of seconds is fine and the user count is moderate, short polling is enough, with an `ETag` or a `since` cursor so empty responses are cheap. Second, **which way does data flow?** If only the server pushes, choose SSE. Third, **does the client send continuously, many small messages?** Only then, as with cursors in a collaboration tool or game state, do you need WebSocket. The diagram summarizes that decision.
:::

```mermaid
flowchart TD
    A["New realtime feature"] --> B{"Delay of several seconds acceptable?"}
    B -- "Yes" --> P["Short polling with since cursor or ETag"]
    B -- "No" --> C{"Client sends frequent small messages?"}
    C -- "No, mostly server push" --> D{"Infra holds long HTTP responses?"}
    D -- "Yes" --> SSE["SSE with Last-Event-ID replay"]
    D -- "No, e.g. plain serverless" --> M["Managed realtime service or polling"]
    C -- "Yes" --> E{"Can run always-on servers?"}
    E -- "Yes" --> WS["WebSocket with heartbeat, backoff, pub/sub"]
    E -- "No" --> M
```

:::vi
## 6. Kết nối sẽ đứt: thiết kế cho việc mất và lặp tin

Kết nối realtime **chắc chắn sẽ đứt**: mạng di động chuyển trạm, laptop ngủ, server deploy lại, load balancer cắt kết nối idle. Tệ hơn, TCP có thể **không báo lỗi trong thời gian dài** khi mạng biến mất đột ngột: không có gói FIN hay RST nào được gửi, nên cả hai phía vẫn tưởng kết nối còn sống cho đến khi thử gửi dữ liệu và chờ hết thời gian retransmit. Vì vậy thiết kế đúng là coi realtime như **đường nhanh**, còn **nguồn sự thật nằm ở database**:

1. Mỗi sự kiện được **lưu vào database trước**, với một số thứ tự tăng dần theo từng kênh hoặc từng user (`seq`).
2. Sau khi lưu, server mới đẩy sự kiện qua kết nối realtime (trực tiếp hoặc qua pub/sub).
3. Client ghi nhớ `seq` lớn nhất đã xử lý.
4. Khi reconnect, client gửi `lastSeq` (SSE làm việc này tự động bằng `Last-Event-ID`). Server đọc các sự kiện có `seq > lastSeq` và gửi bù. Nếu khoảng thiếu quá lớn (ví dụ hơn vài trăm sự kiện hoặc dữ liệu cũ đã bị xoá), server bảo client **tải lại toàn bộ** qua API thường.
5. Client **khử trùng theo ID/`seq`**: sự kiện có thể đến hai lần, một lần qua replay, một lần qua stream trực tiếp. Nếu nhận được `seq` lớn hơn `lastSeq + 1`, client biết có **lỗ hổng** và yêu cầu gửi bù.

Thứ tự: trong một kết nối WebSocket hay một stream SSE, message đến đúng thứ tự gửi (vì đi trên một kết nối TCP). Nhưng giữa nhiều server hoặc sau reconnect thì không có đảm bảo; `seq` vừa dùng để sắp xếp vừa dùng để phát hiện lỗ hổng.

Theo dõi một kịch bản cụ thể: client đang ở `lastSeq = 41` thì mạng đứt trong lúc server tạo ra các sự kiện 42, 43.

| Bước | Sự kiện | `lastSeq` của client | Client hiển thị |
|---|---|---|---|
| 1 | Nhận 41 qua stream | 41 | ..., 41 |
| 2 | Mạng đứt; server lưu 42, 43 vào DB, publish nhưng không ai nhận | 41 | ..., 41 (đang "reconnecting") |
| 3 | Reconnect, gửi `lastSeq=41`; server subscribe kênh trước, rồi đọc DB | 41 | ..., 41 |
| 4 | Trong lúc đọc DB, sự kiện 44 được publish và đẩy xuống ngay | 41 → 44? | Client thấy 44 > 42, biết thiếu 42–43, giữ 44 trong buffer |
| 5 | Replay gửi 42, 43, 44 | 44 | ..., 41, 42, 43, 44 |
| 6 | 44 đến lần thứ hai (từ replay) | 44 | Bỏ qua vì trùng |

Bước 3 cho thấy vì sao phải **subscribe trước rồi mới đọc DB**: nếu làm ngược lại, sự kiện xảy ra giữa lúc đọc DB xong và lúc subscribe sẽ rơi vào khe hở và mất. Subscribe trước có thể gây trùng, nhưng trùng thì khử được, còn mất thì không.

Các quy tắc còn lại:
- **Heartbeat**: proxy và load balancer thường cắt kết nối im lặng sau một khoảng thời gian (con số tuỳ hạ tầng, thường tính bằng chục giây đến vài phút). Gửi ping định kỳ ngắn hơn khoảng đó để giữ kết nối, và dùng việc không nhận được pong để phát hiện kết nối chết.
- **Backoff có jitter khi reconnect**: khi server restart, hàng chục nghìn client cùng reconnect một lúc (thundering herd). Exponential backoff (1s, 2s, 4s... có trần) nhân thêm hệ số ngẫu nhiên giúp trải đều tải.
- **Gửi từ client lên**: với tin nhắn quan trọng, client tạo `clientMessageId`, hiển thị lạc quan (optimistic), và server xác nhận (ack). Không nhận ack trong một thời gian thì gửi lại; server dùng `clientMessageId` làm khoá idempotency để không lưu trùng.

Sơ đồ trạng thái dưới đây là vòng đời kết nối mà client nên cài đặt; UI hiển thị theo trạng thái này (ví dụ banner "Đang kết nối lại...").
:::
:::en
## 6. Connections will drop: design for lost and duplicate messages

Realtime connections **will drop**: mobile networks switch towers, laptops sleep, servers redeploy, load balancers cut idle connections. Worse, TCP may **not report an error for a long time** when the network vanishes abruptly: no FIN or RST packet is sent, so both sides believe the connection is alive until they try to send and wait out the retransmission timeouts. The right design therefore treats realtime as **the fast path**, with **the source of truth in the database**:

1. Every event is **saved to the database first**, with an increasing sequence number per channel or per user (`seq`).
2. Only after saving does the server push the event over the realtime connection (directly or via pub/sub).
3. The client remembers the highest `seq` it has processed.
4. On reconnect, the client sends `lastSeq` (SSE does this automatically via `Last-Event-ID`). The server reads events with `seq > lastSeq` and replays them. If the gap is too large (say more than a few hundred events, or old data has been purged), the server tells the client to **do a full reload** through the normal API.
5. The client **deduplicates by ID/`seq`**: an event may arrive twice, once via replay and once via the live stream. If it receives a `seq` greater than `lastSeq + 1`, the client knows there's a **gap** and asks for a replay.

Ordering: within one WebSocket connection or one SSE stream, messages arrive in the order sent (they ride one TCP connection). Across servers or after a reconnect there's no guarantee; `seq` serves both to order and to detect gaps.

Follow a concrete scenario: the client is at `lastSeq = 41` when the network drops while the server produces events 42 and 43.

| Step | Event | Client `lastSeq` | Client shows |
|---|---|---|---|
| 1 | Receives 41 via the stream | 41 | ..., 41 |
| 2 | Network drops; server saves 42, 43 to the DB, publishes, nobody receives | 41 | ..., 41 ("reconnecting") |
| 3 | Reconnects with `lastSeq=41`; server subscribes first, then reads the DB | 41 | ..., 41 |
| 4 | While the DB read runs, event 44 is published and pushed immediately | 41 → 44? | Client sees 44 > 42, knows 42–43 are missing, buffers 44 |
| 5 | Replay sends 42, 43, 44 | 44 | ..., 41, 42, 43, 44 |
| 6 | 44 arrives a second time (from the replay) | 44 | Ignored as a duplicate |

Step 3 shows why you must **subscribe first, then read the DB**: done the other way round, an event that occurs between finishing the DB read and subscribing falls into the gap and is lost. Subscribing first can cause duplicates, but duplicates can be removed; losses can't be recovered.

The remaining rules:
- **Heartbeats**: proxies and load balancers often close silent connections after a while (the figure depends on the infrastructure, typically tens of seconds to a few minutes). Ping more often than that to keep the connection alive, and treat a missing pong as a dead connection.
- **Backoff with jitter on reconnect**: when a server restarts, tens of thousands of clients reconnect at once (thundering herd). Exponential backoff (1s, 2s, 4s... with a cap) multiplied by a random factor spreads the load.
- **Client-to-server sends**: for important messages, the client generates a `clientMessageId`, shows it optimistically, and the server acknowledges (ack). If no ack arrives in time, resend; the server uses `clientMessageId` as an idempotency key to avoid storing duplicates.

The state diagram below is the connection lifecycle a client should implement; the UI renders from this state (e.g. a "Reconnecting..." banner).
:::

```mermaid
stateDiagram-v2
    [*] --> Connecting
    Connecting --> Open: handshake ok
    Connecting --> Backoff: network error
    Connecting --> Failed: auth rejected
    Open --> Resyncing: send resume with lastSeq
    Resyncing --> Live: replay done
    Resyncing --> FullReload: gap too large
    FullReload --> Live: refetch via REST
    Live --> Backoff: close or missed heartbeat
    Backoff --> Connecting: wait with jitter
    Failed --> [*]
```

:::vi
## 7. Scale lên nhiều server

Một server Node có thể giữ rất nhiều kết nối mở vì phần lớn thời gian chúng nằm yên; giới hạn thực tế thường là bộ nhớ cho mỗi kết nối (buffer, object người dùng), file descriptor của hệ điều hành và CPU khi broadcast. Vấn đề lớn hơn xuất hiện khi có **nhiều instance**: user A kết nối vào server 1, user B ở server 2. Khi A gửi tin cho B, server 1 chỉ biết các socket nó đang giữ, nên B không nhận được gì.

Cách phổ biến là thêm một kênh **pub/sub** chung (Redis Pub/Sub, NATS, Kafka...). Luồng đi của một tin nhắn:

1. A gửi `chat.send` qua WebSocket tới server 1 (hoặc POST qua HTTP).
2. Server 1 kiểm tra quyền, **lưu tin vào database** và nhận lại `seq`.
3. Server 1 publish sự kiện lên kênh `room:42` (hoặc `user:B`).
4. Redis chuyển message tới **mọi server đang subscribe** kênh đó. Server 2 subscribe `room:42` vì nó đang giữ kết nối của B.
5. Server 2 tra bảng local "kênh → các socket" và ghi frame xuống socket của B.
6. Server 1 gửi `chat.ack` cho A kèm `seq`, để A thay tin nhắn lạc quan bằng bản chính thức.

Lưu ý quan trọng: Redis Pub/Sub là **fire-and-forget**. Nó không lưu message; server nào không subscribe đúng lúc đó (đang restart, vừa mất kết nối Redis) sẽ không bao giờ nhận được. Vì vậy cơ chế gửi bù từ database ở phần 6 vẫn bắt buộc. Nếu cần hàng đợi có lưu trữ, có thể dùng Redis Streams hoặc Kafka, đổi lại phức tạp hơn.

Các mối quan tâm hạ tầng khác:
- **Load balancer**: phải hỗ trợ chuyển tiếp request Upgrade và có idle timeout đủ dài (hoặc heartbeat ngắn hơn timeout đó). Một kết nối WebSocket đã gắn cố định với một server. Long polling hoặc thư viện có fallback qua nhiều request HTTP cần **sticky session** để các request của một client về cùng server.
- **Deploy**: khi tắt một instance, mọi kết nối trên đó đứt cùng lúc. Nên drain dần: ngừng nhận kết nối mới, gửi close frame `1001` rải rác theo thời gian, deploy rolling từng instance.
- **Serverless**: các hàm serverless thông thường không giữ được kết nối lâu. Nếu deploy trên nền tảng đó, dùng dịch vụ realtime managed (API Gateway WebSocket, Pusher, Ably, hoặc tương đương) hoặc một service riêng chạy liên tục.
- **Tách service realtime**: ở quy mô lớn, thường tách một "gateway" chỉ giữ kết nối và đẩy message, còn business logic ở các service khác. Gateway nhận sự kiện qua message queue, nên deploy business logic không làm đứt kết nối của người dùng.

**Socket.IO** là thư viện phổ biến, nhưng lưu ý nó dùng **giao thức riêng** bên trên WebSocket (có fallback sang long polling, room, ack, reconnect). Client WebSocket thuần không nói chuyện được với server Socket.IO và ngược lại. Khi chạy nhiều instance, Socket.IO cũng cần một adapter (ví dụ adapter Redis) cho đúng vai trò pub/sub vừa mô tả.
:::
:::en
## 7. Scaling to multiple servers

A single Node server can hold a lot of open connections because they're idle most of the time; practical limits are usually per-connection memory (buffers, user objects), OS file descriptors, and CPU when broadcasting. The bigger problem appears with **multiple instances**: user A is connected to server 1, user B to server 2. When A messages B, server 1 only knows the sockets it holds, so B receives nothing.

The common approach is a shared **pub/sub** channel (Redis Pub/Sub, NATS, Kafka...). The path of one message:

1. A sends `chat.send` over the WebSocket to server 1 (or POSTs it over HTTP).
2. Server 1 checks permissions, **saves the message to the database** and gets back its `seq`.
3. Server 1 publishes the event on channel `room:42` (or `user:B`).
4. Redis delivers the message to **every server subscribed** to that channel. Server 2 is subscribed to `room:42` because it holds B's connection.
5. Server 2 looks up its local "channel → sockets" map and writes a frame to B's socket.
6. Server 1 sends `chat.ack` to A with the `seq`, so A replaces its optimistic message with the official one.

Important: Redis Pub/Sub is **fire-and-forget**. It doesn't store messages; a server that isn't subscribed at that moment (restarting, briefly disconnected from Redis) will never get them. So the database replay from section 6 is still mandatory. If you need a durable queue, Redis Streams or Kafka can provide one, at the cost of more complexity.

Other infrastructure concerns:
- **Load balancer**: must forward the Upgrade request and have a long enough idle timeout (or a heartbeat shorter than it). A WebSocket connection is pinned to one server. Long polling, or libraries that fall back to multiple HTTP requests, need **sticky sessions** so a client's requests hit the same server.
- **Deploys**: shutting down an instance drops every connection on it at once. Drain gradually: stop accepting new connections, send `1001` close frames spread over time, deploy rolling one instance at a time.
- **Serverless**: typical serverless functions can't hold long connections. On such platforms, use a managed realtime service (API Gateway WebSockets, Pusher, Ably, or similar) or a separate always-on service.
- **A dedicated realtime service**: at scale, it's common to split out a "gateway" that only holds connections and pushes messages, with business logic in other services. The gateway receives events through a message queue, so deploying business logic doesn't drop users' connections.

**Socket.IO** is a popular library, but note it uses **its own protocol** on top of WebSocket (with long-polling fallback, rooms, acks, reconnection). A plain WebSocket client can't talk to a Socket.IO server and vice versa. With multiple instances, Socket.IO also needs an adapter (e.g. the Redis adapter) to play exactly the pub/sub role described here.
:::

```mermaid
flowchart LR
    A["Client A"] -- "chat.send" --> S1["Server 1"]
    S1 -- "1. insert, get seq" --> DB[("Database")]
    S1 -- "2. publish room:42" --> R["Redis Pub/Sub"]
    R -- "3. deliver" --> S1
    R -- "3. deliver" --> S2["Server 2"]
    S2 -- "4. push frame" --> B["Client B"]
    S1 -- "ack with seq" --> A
    B -. "on reconnect: resume lastSeq" .-> S2
    S2 -. "replay seq > lastSeq" .-> DB
```

```ts
// Fan-out across instances with Redis Pub/Sub (ioredis)
import Redis from 'ioredis'

const pub = new Redis(process.env.REDIS_URL!)
const sub = new Redis(process.env.REDIS_URL!) // a subscribing connection can't run other commands
const local = new Map<string, Set<(e: unknown) => void>>() // channel -> listeners on THIS instance

sub.on('message', (channel, payload) => {
  for (const fn of local.get(channel) ?? []) fn(JSON.parse(payload))
})

export function subscribe(channel: string, fn: (e: unknown) => void) {
  if (!local.has(channel)) { local.set(channel, new Set()); sub.subscribe(channel) }
  local.get(channel)!.add(fn)
  return () => {
    const set = local.get(channel)!
    set.delete(fn)
    if (set.size === 0) { local.delete(channel); sub.unsubscribe(channel) }
  }
}

export async function publish(channel: string, event: { type: string; data: unknown }) {
  const seq = await saveEvent(channel, event) // persist first: the DB is the source of truth for replay
  await pub.publish(channel, JSON.stringify({ ...event, seq }))
  return seq
}
```

:::vi
## 8. Bảo mật

- **Xác thực khi bắt tay**: API `WebSocket` của trình duyệt không cho đặt header `Authorization`. Các cách thường dùng: cookie phiên (kèm kiểm tra header `Origin` để chống **Cross-Site WebSocket Hijacking**: WebSocket không bị ràng buộc bởi CORS, trang độc hại có thể mở kết nối tới server của bạn và trình duyệt vẫn tự đính cookie), một ticket ngắn hạn dùng một lần lấy qua API rồi đưa vào query string, hoặc gửi token trong message đầu tiên (khi đó server phải đóng kết nối nếu không nhận được token trong vài giây). Tránh đặt token dài hạn trong URL vì URL thường bị ghi vào log.
- **Phân quyền theo từng message và kênh**: kết nối đã xác thực không có nghĩa được subscribe mọi phòng chat. Kiểm tra quyền mỗi khi join kênh hoặc gửi tin, giống như kiểm tra IDOR với REST.
- **Validate mọi message đến** như với request HTTP (schema, kiểu dữ liệu), giới hạn kích thước message (`maxPayload`) và tần suất gửi theo từng kết nối.
- **Phiên hết hạn**: kết nối có thể sống lâu hơn session. Cần cơ chế đóng kết nối khi người dùng đăng xuất hoặc bị thu hồi quyền, ví dụ publish một sự kiện `session.revoked` để server đang giữ kết nối đó đóng nó.
- **Luôn dùng `wss://`** (TLS): ngoài lý do bảo mật, nhiều proxy trung gian can thiệp vào traffic không mã hoá và làm hỏng handshake Upgrade.
:::
:::en
## 8. Security

- **Authenticate at the handshake**: the browser `WebSocket` API can't set an `Authorization` header. Common options: the session cookie (plus an `Origin` check against **Cross-Site WebSocket Hijacking**: WebSockets aren't governed by CORS, so a malicious page can open a connection to your server and the browser still attaches cookies), a short-lived single-use ticket fetched via the API and put in the query string, or sending a token in the first message (the server must then close the connection if no token arrives within a few seconds). Avoid long-lived tokens in URLs since URLs often end up in logs.
- **Authorize per message and channel**: an authenticated connection doesn't mean access to every chat room. Check permissions on every channel join or send, just like IDOR checks in REST.
- **Validate every incoming message** as you would an HTTP request (schema, types), and cap message size (`maxPayload`) and send rate per connection.
- **Session expiry**: a connection can outlive its session. Have a way to close connections when the user logs out or loses access, e.g. publish a `session.revoked` event so the server holding that connection closes it.
- **Always use `wss://`** (TLS): besides security, many intermediary proxies tamper with unencrypted traffic and break the Upgrade handshake.
:::

:::vi
## 9. Lỗi hay gặp

- **Chọn WebSocket theo phản xạ** khi chỉ cần server đẩy một chiều; SSE hoặc polling đơn giản hơn nhiều và giữ được mọi lợi ích của HTTP.
- **Không có cơ chế gửi bù**, coi realtime là nguồn sự thật: mất tin mỗi lần mạng chập chờn.
- **Đọc DB rồi mới subscribe** khi resume: sự kiện trong khe hở bị mất vĩnh viễn.
- **Reconnect ngay lập tức không backoff**, khiến server vừa khởi động lại bị dồn tải và sập tiếp.
- **Quên heartbeat**: kết nối chết vẫn nằm trong bộ nhớ, server tưởng người dùng còn online.
- **Proxy buffer response SSE** (ví dụ Nginx mặc định buffer response từ upstream), làm sự kiện đến chậm hoặc dồn cục. Cần tắt buffering cho endpoint đó; middleware nén cũng có thể gây hiệu ứng tương tự.
- **Chạy nhiều instance mà không có pub/sub**: tin nhắn chỉ đến người dùng kết nối cùng server. Lỗi này thường không thấy ở môi trường dev chỉ có một instance.
- **Không dọn listener khi kết nối đóng**: memory leak và gửi vào socket đã chết.
- **Tạo `EventSource`/`WebSocket` trong component mà không đóng khi unmount**: mỗi lần render lại mở thêm một kết nối.
:::
:::en
## 9. Common mistakes

- **Reaching for WebSocket by reflex** when you only need one-way server push; SSE or polling is much simpler and keeps all the benefits of HTTP.
- **No replay mechanism**, treating realtime as the source of truth: messages are lost whenever the network flickers.
- **Reading the DB before subscribing** on resume: events in the gap are lost for good.
- **Reconnecting immediately with no backoff**, hammering a server that just restarted until it falls over again.
- **Forgetting heartbeats**: dead connections linger in memory and the server thinks users are still online.
- **A proxy buffering the SSE response** (e.g. Nginx buffers upstream responses by default), so events arrive late or in bursts. Disable buffering for that endpoint; compression middleware can cause the same effect.
- **Running multiple instances without pub/sub**: messages only reach users on the same server. This bug often doesn't show up in a single-instance dev environment.
- **Not cleaning up listeners when a connection closes**: memory leaks and writes to dead sockets.
- **Creating an `EventSource`/`WebSocket` in a component without closing it on unmount**: every re-mount opens another connection.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Bạn chọn giữa polling, SSE và WebSocket thế nào? / How do you choose between polling, SSE and WebSocket?</summary>

:::vi
Tôi hỏi ba câu: chấp nhận trễ bao nhiêu, dữ liệu đi một chiều hay hai chiều, và hạ tầng có giữ được kết nối lâu không. Nếu dữ liệu đổi chậm, chấp nhận trễ vài giây đến vài chục giây, thì polling là đơn giản nhất, cache được và chạy cả trên serverless. Nếu server cần đẩy ngay nhưng client chỉ thỉnh thoảng gửi lên, như thông báo, tiến độ job, feed, thì SSE: vẫn là HTTP, `EventSource` có sẵn reconnect và gửi `Last-Event-ID` để server gửi bù. Nếu client gửi liên tục và cần độ trễ thấp hai chiều như chat có trạng thái đang gõ, game, cộng tác, thì WebSocket, chấp nhận tự lo định dạng message, reconnect, heartbeat và scale bằng pub/sub.
:::
:::en
I ask three questions: how much delay is acceptable, is data one-way or two-way, and can the infrastructure hold long connections. If data changes slowly and a delay of seconds to tens of seconds is fine, polling is the simplest, cacheable, and even runs on serverless. If the server needs to push immediately but the client only occasionally sends, like notifications, job progress or feeds, I use SSE: it's still HTTP, and `EventSource` reconnects on its own and sends `Last-Event-ID` so the server can replay. If the client sends continuously and needs low latency both ways, like chat with typing indicators, games or collaboration, I use WebSocket and accept owning the message format, reconnection, heartbeats and scaling with pub/sub.
:::

</details>

<details>
<summary>Q2. Mô tả handshake của WebSocket. Vì sao nó bắt đầu bằng HTTP? / Describe the WebSocket handshake. Why does it start as HTTP?</summary>

:::vi
Client gửi một `GET` thường với `Connection: Upgrade`, `Upgrade: websocket`, `Sec-WebSocket-Key` ngẫu nhiên và `Sec-WebSocket-Version: 13`, kèm `Origin` và cookie. Nếu chấp nhận, server trả `101 Switching Protocols` với `Sec-WebSocket-Accept`, là base64 của SHA-1 trên key nối với một GUID cố định, để chứng minh server thực sự hiểu WebSocket. Sau đó cùng kết nối TCP đó chuyển sang trao đổi frame: text, binary, ping, pong, close; frame từ client phải được mask. Bắt đầu bằng HTTP để đi qua được cổng 80/443, proxy và load balancer sẵn có, và để tận dụng cookie, Origin cho việc xác thực. Vì handshake là lúc duy nhất còn là HTTP, tôi làm xác thực và kiểm tra Origin ngay ở đó.
:::
:::en
The client sends an ordinary `GET` with `Connection: Upgrade`, `Upgrade: websocket`, a random `Sec-WebSocket-Key` and `Sec-WebSocket-Version: 13`, along with `Origin` and cookies. If it accepts, the server replies `101 Switching Protocols` with `Sec-WebSocket-Accept`, the base64 of a SHA-1 over the key concatenated with a fixed GUID, proving the server really speaks WebSocket. Then the same TCP connection switches to exchanging frames: text, binary, ping, pong, close; client frames must be masked. It starts as HTTP so it can pass through ports 80/443 and existing proxies and load balancers, and so it can use cookies and Origin for auth. Since the handshake is the only moment it's still HTTP, I do authentication and the Origin check right there.
:::

</details>

<details>
<summary>Q3. Ứng dụng chat chạy 3 instance sau load balancer. Tin nhắn đôi khi không tới người nhận. Vì sao và sửa thế nào? / A chat app runs 3 instances behind a load balancer. Messages sometimes don't reach the recipient. Why, and how do you fix it?</summary>

:::vi
Nhiều khả năng người gửi và người nhận kết nối vào hai instance khác nhau, và instance của người gửi chỉ phát tin cho các socket nó đang giữ. "Đôi khi" là vì thỉnh thoảng hai người tình cờ cùng instance. Cách sửa là thêm lớp pub/sub chung như Redis: khi có tin, lưu vào database rồi publish lên kênh của phòng hoặc người nhận; instance nào đang giữ kết nối của người nhận sẽ subscribe kênh đó và đẩy xuống. Vì Redis Pub/Sub không lưu tin, tôi vẫn giữ số thứ tự cho mỗi tin để khi client reconnect sẽ gửi `lastSeq` và nhận bù từ database. Nếu có dùng long polling fallback thì cần thêm sticky session ở load balancer.
:::
:::en
Most likely sender and recipient are connected to different instances, and the sender's instance only broadcasts to sockets it holds. "Sometimes" is because the two users occasionally land on the same instance. The fix is a shared pub/sub layer like Redis: when a message arrives, save it to the database and publish to the room's or recipient's channel; whichever instance holds the recipient's connection subscribes to that channel and pushes it down. Since Redis Pub/Sub doesn't store messages, I still keep a sequence number per message so a reconnecting client sends `lastSeq` and gets the gap from the database. If there's a long-polling fallback, the load balancer also needs sticky sessions.
:::

</details>

<details>
<summary>Q4. Làm sao xác thực một kết nối WebSocket từ trình duyệt? / How do you authenticate a WebSocket connection from the browser?</summary>

:::vi
API WebSocket của trình duyệt không cho đặt header Authorization, nên có vài cách. Nếu cùng site, dùng cookie phiên được gửi kèm request upgrade, và bắt buộc kiểm tra header Origin để chống Cross-Site WebSocket Hijacking, vì WebSocket không bị CORS chặn: trang độc hại cũng mở được kết nối và trình duyệt sẽ tự đính cookie. Nếu khác domain, tôi cho client gọi một API đã xác thực để lấy ticket ngắn hạn dùng một lần, rồi đưa ticket vào query string khi kết nối; server đổi ticket ra user và huỷ nó. Sau khi kết nối, vẫn phải kiểm tra quyền cho từng kênh và đóng kết nối khi phiên hết hạn hoặc bị thu hồi.
:::
:::en
The browser WebSocket API can't set an Authorization header, so there are a few options. Same site: use the session cookie sent with the upgrade request, and always check the Origin header to prevent Cross-Site WebSocket Hijacking, because WebSockets aren't blocked by CORS: a malicious page can open a connection too and the browser will attach the cookie. Cross-domain: the client calls an authenticated API to get a short-lived single-use ticket and puts it in the query string when connecting; the server exchanges it for a user and invalidates it. After connecting, I still authorize each channel and close the connection when the session expires or is revoked.
:::

</details>

<details>
<summary>Q5. Server deploy lại và 50.000 client mất kết nối cùng lúc. Chuyện gì xảy ra và bạn chuẩn bị thế nào? / A redeploy drops 50,000 clients at once. What happens and how do you prepare?</summary>

:::vi
Nếu client reconnect ngay lập tức, server mới sẽ nhận một làn sóng kết nối và request gửi bù cùng lúc, có thể quá tải và sập tiếp, tạo vòng lặp. Tôi chuẩn bị ở cả hai phía: client dùng exponential backoff có jitter để trải đều thời điểm reconnect; server drain dần khi tắt (ngừng nhận kết nối mới, gửi close `1001` rải rác theo thời gian), deploy rolling từng instance thay vì tất cả cùng lúc, và giới hạn tốc độ nhận kết nối mới. Endpoint gửi bù nên rẻ (đọc theo `seq` có index) và có ngưỡng: thiếu quá nhiều thì bảo client tải lại toàn bộ. Về lâu dài, tách gateway giữ kết nối khỏi service business để deploy logic không làm đứt kết nối.
:::
:::en
If clients reconnect immediately, the new servers get a wave of connections and replay requests at once, may overload and crash again, creating a loop. I prepare on both sides: clients use exponential backoff with jitter to spread reconnects; servers drain on shutdown (stop accepting new connections, send `1001` closes spread over time), deploy rolling one instance at a time instead of all at once, and rate-limit new connections. The replay path should be cheap (reading by indexed `seq`) and capped: if too much is missing, tell the client to do a full reload. Longer term, split a connection-holding gateway from the business services so deploying logic doesn't drop connections.
:::

</details>

:::vi
## 11. Tóm tắt

- Bốn lựa chọn: short polling (hỏi định kỳ), long polling (server giữ request), SSE (một chiều, HTTP thuần, `EventSource` tự reconnect với `Last-Event-ID`), WebSocket (handshake `101` rồi trao đổi frame hai chiều).
- Chọn đơn giản nhất đáp ứng yêu cầu: nhiều tính năng "realtime" chỉ cần SSE hoặc polling.
- Kết nối chắc chắn sẽ đứt và TCP có thể không báo: lưu sự kiện vào DB trước, dùng `seq`, subscribe trước rồi mới gửi bù, khử trùng ở client, heartbeat, backoff có jitter.
- Nhiều instance cần pub/sub để fan-out; Redis Pub/Sub không lưu tin nên vẫn cần cơ chế gửi bù.
- Xác thực WebSocket tại handshake bằng cookie kèm kiểm tra Origin, hoặc ticket ngắn hạn; phân quyền theo từng kênh và message.
- Serverless thường không giữ được kết nối lâu: dùng dịch vụ managed hoặc service riêng.
:::
:::en
## 11. Summary

- Four options: short polling (periodic asks), long polling (server holds the request), SSE (one-way, plain HTTP, `EventSource` auto-reconnects with `Last-Event-ID`), WebSocket (a `101` handshake, then bidirectional frames).
- Pick the simplest that meets the requirement: many "realtime" features only need SSE or polling.
- Connections will drop and TCP may not tell you: save events to the DB first, use `seq`, subscribe before replaying, dedupe on the client, heartbeats, backoff with jitter.
- Multiple instances need pub/sub for fan-out; Redis Pub/Sub doesn't store messages, so you still need replay.
- Authenticate WebSockets at the handshake with cookies plus an Origin check, or short-lived tickets; authorize per channel and message.
- Serverless usually can't hold long connections: use a managed service or a dedicated service.
:::
