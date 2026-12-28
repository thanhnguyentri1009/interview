---
title_vi: Logging có cấu trúc
title_en: Structured logging
summary_vi: "Log là thứ đầu tiên bạn mở khi production gặp sự cố. Bài này đi theo một dòng log từ lúc code gọi logger, qua lọc level, redact, ghi ra stdout, được agent thu thập và đánh index, đến lúc bạn truy vấn nó; giải thích structured log (JSON), correlation ID và cách AsyncLocalStorage giữ ngữ cảnh qua các await, những gì không bao giờ được log, và cách log để thực sự tìm ra lỗi."
summary_en: "Logs are the first thing you open when production breaks. This article follows one log line from the logger call, through level filtering, redaction, writing to stdout, collection and indexing by an agent, to the moment you query it; it explains structured (JSON) logs, correlation IDs and how AsyncLocalStorage keeps context across awaits, what must never be logged, and how to log so you can actually find bugs."
tags: logging, observability, nodejs, backend, interview
---

:::vi
## 1. Vấn đề: log kiểu console.log không đủ

Ở môi trường dev, `console.log('user created', user)` là đủ. Lên production, ứng dụng chạy trên nhiều instance, mỗi giây sinh ra hàng nghìn dòng log, và khi khách hàng báo "tôi bấm thanh toán thì bị lỗi lúc 10 giờ sáng", bạn phải tìm được **đúng những dòng log liên quan** trong hàng triệu dòng.

Log dạng văn bản tự do như `User 42 created order 991 failed: timeout` có ba vấn đề:

- **Khó tìm kiếm**: muốn lọc mọi log của user 42 thì phải viết regex, và mỗi lập trình viên viết câu log một kiểu (`user 42`, `uid=42`, `userId: 42`).
- **Khó tổng hợp**: không đếm được "bao nhiêu lỗi timeout mỗi phút theo từng endpoint" nếu dữ liệu nằm lẫn trong câu chữ.
- **Không nối được các dòng với nhau**: một request đi qua controller, service, database, gọi service khác; các dòng log của nó nằm rải rác, xen lẫn với log của hàng trăm request khác đang chạy cùng lúc. Với Node.js, các request còn xen kẽ nhau tại mỗi `await`, nên thứ tự dòng log không phản ánh request nào.

**Structured logging** giải quyết việc này: mỗi dòng log là một **bản ghi có các trường rõ ràng** (thường là JSON), để hệ thống thu thập log (ELK/OpenSearch, Grafana Loki, Datadog, CloudWatch…) có thể lọc, đếm và vẽ biểu đồ. Bạn đang viết log cho **máy đọc trước**, người đọc sau.
:::
:::en
## 1. The problem: console.log isn't enough

In development, `console.log('user created', user)` is fine. In production, the app runs on many instances producing thousands of lines per second, and when a customer reports "checkout failed at 10am", you have to find **exactly the relevant lines** among millions.

Free-text logs like `User 42 created order 991 failed: timeout` have three problems:

- **Hard to search**: filtering all logs for user 42 needs a regex, and every developer phrases things differently (`user 42`, `uid=42`, `userId: 42`).
- **Hard to aggregate**: you can't count "timeouts per minute per endpoint" when the data is buried in prose.
- **Can't connect lines**: one request passes through a controller, a service, the database and another service; its lines are scattered among those of hundreds of concurrent requests. In Node.js, requests also interleave at every `await`, so line order says nothing about which request is which.

**Structured logging** solves this: each log line is a **record with explicit fields** (usually JSON), so log systems (ELK/OpenSearch, Grafana Loki, Datadog, CloudWatch…) can filter, count and chart. You're writing logs for **machines first**, humans second.
:::

```text
Unstructured:
2025-03-01 10:02:11 ERROR Payment failed for user 42 order 991: gateway timeout after 5000ms

Structured (one JSON object per line):
{"time":"2025-03-01T10:02:11.482Z","level":"error","msg":"payment failed","userId":42,"orderId":991,"reason":"gateway_timeout","durationMs":5000,"requestId":"9f1c2a","service":"checkout"}
```

:::vi
## 2. Hành trình của một dòng log

Trước khi bàn cách viết log, hãy xem một dòng log đi qua những đâu, vì mỗi chặng giải thích một quy tắc:

1. **Code gọi logger**: `log.error({ err, orderId }, 'payment failed')`.
2. **Lọc level**: logger so level của dòng này với level tối thiểu đã cấu hình. Thấp hơn thì **bỏ ngay**, gần như không tốn gì. Đây là lý do log `debug` có thể để lại trong code.
3. **Ghép ngữ cảnh**: logger gộp các field chung (`service`, `env`) và field của child logger (`requestId`) vào bản ghi.
4. **Serialize và redact**: object được chuyển thành một dòng JSON; `Error` được chuyển thành `{type, message, stack}`; các đường dẫn cấu hình redact (như `password`) bị thay bằng `[REDACTED]`.
5. **Ghi ra stdout**: ứng dụng chỉ ghi ra stdout, **không tự gửi log đi đâu**. Theo nguyên tắc 12-factor, log là một luồng sự kiện; việc chuyển đi là của hạ tầng.
6. **Container runtime thu lại**: Docker hoặc Kubernetes ghi stdout của container vào file trên node và xoay vòng (rotate) file đó.
7. **Agent thu thập** (Fluent Bit, Vector, Promtail, agent của Datadog…) chạy trên mỗi node, đọc các file đó, gắn thêm metadata (tên pod, namespace, node), rồi gửi về hệ thống tập trung.
8. **Lưu trữ và đánh index**: Elasticsearch/OpenSearch tách JSON thành các field và đánh index để tìm nhanh theo field bất kỳ; Grafana Loki chỉ đánh index một tập nhỏ **label** (service, env, level) và lưu nội dung dòng log dạng nén, lọc nội dung lúc truy vấn. Đánh đổi: Elasticsearch tìm nhanh hơn nhưng tốn tài nguyên lưu trữ hơn; Loki rẻ hơn nhưng cần thu hẹp phạm vi bằng label trước.
9. **Truy vấn, dashboard, cảnh báo**: bạn tìm `requestId = "9f1c2a"`, hoặc đặt cảnh báo khi số dòng `level=error` của service `checkout` vượt ngưỡng.

Sơ đồ dưới vẽ lại hành trình này.
:::
:::en
## 2. The journey of a log line

Before discussing how to write logs, look at where one log line travels, because each leg explains a rule:

1. **Code calls the logger**: `log.error({ err, orderId }, 'payment failed')`.
2. **Level filter**: the logger compares the line's level with the configured minimum. Below it, the line is **dropped immediately**, at almost no cost. That's why `debug` logs can stay in the code.
3. **Merge context**: the logger adds shared fields (`service`, `env`) and the child logger's fields (`requestId`) to the record.
4. **Serialize and redact**: the object becomes one JSON line; an `Error` becomes `{type, message, stack}`; configured redaction paths (like `password`) are replaced with `[REDACTED]`.
5. **Write to stdout**: the app writes only to stdout and **doesn't ship logs anywhere itself**. Per the 12-factor principle, logs are an event stream; moving them is the infrastructure's job.
6. **The container runtime captures it**: Docker or Kubernetes writes the container's stdout to a file on the node and rotates that file.
7. **A collection agent** (Fluent Bit, Vector, Promtail, the Datadog agent…) runs on each node, reads those files, attaches metadata (pod name, namespace, node), and ships them to the central system.
8. **Storage and indexing**: Elasticsearch/OpenSearch splits JSON into fields and indexes them so you can search fast on any field; Grafana Loki indexes only a small set of **labels** (service, env, level) and stores line contents compressed, filtering contents at query time. The trade-off: Elasticsearch searches faster but costs more storage; Loki is cheaper but needs labels to narrow the scope first.
9. **Queries, dashboards, alerts**: you search `requestId = "9f1c2a"`, or alert when `level=error` lines from `checkout` exceed a threshold.

The diagram below redraws this journey.
:::

```mermaid
flowchart LR
    A["log.error(fields, msg)"] --> B{"level >= configured minimum?"}
    B -- no --> X["dropped, near zero cost"]
    B -- yes --> C["merge base and child fields"]
    C --> D["serialize to JSON, redact secrets"]
    D --> E["stdout"]
    E --> F["container runtime log file on node"]
    F --> G["agent: Fluent Bit or Vector"]
    G --> H["log store: Elasticsearch or Loki"]
    H --> I["search, dashboards, alerts"]
```

:::vi
## 3. Log level

Log level cho biết mức độ nghiêm trọng, giúp lọc bớt nhiễu và quyết định cái gì cần báo động. Bên trong, mỗi level là một **con số**; trong Pino: `trace` 10, `debug` 20, `info` 30, `warn` 40, `error` 50, `fatal` 60. Đặt level tối thiểu là `info` nghĩa là chỉ giữ dòng có số từ 30 trở lên; bước lọc ở chặng 2 chỉ là một phép so sánh số. Các level phổ biến (tên có thể hơi khác giữa các thư viện):

- **fatal**: ứng dụng không thể tiếp tục, sắp tắt (không kết nối được database lúc khởi động).
- **error**: một thao tác thất bại và cần người xem xét (thanh toán lỗi, exception không mong đợi). Mỗi log error lý tưởng nên tương ứng với một việc cần làm.
- **warn**: có gì đó bất thường nhưng hệ thống vẫn xử lý được (retry lần 2 mới thành công, dùng giá trị mặc định vì thiếu config).
- **info**: sự kiện nghiệp vụ quan trọng, bình thường (server khởi động, đơn hàng được tạo, job hoàn thành).
- **debug / trace**: chi tiết để debug, thường **tắt trên production** vì quá nhiều.

Production thường đặt level tối thiểu là `info`. Nên cho phép đổi level qua biến môi trường để bật `debug` tạm thời khi điều tra sự cố.

**Phân biệt quan trọng**: lỗi do client (validate thất bại, 404, sai mật khẩu) thường **không phải** `error`. Đó là hành vi bình thường của hệ thống, ghi ở `info` hoặc `warn`. Nếu log chúng là `error`, kênh cảnh báo (vốn đếm số dòng `error`) sẽ đầy nhiễu và mọi người sẽ bỏ qua cả lỗi thật. Xem thêm cách phân loại lỗi trong bài [Validate dữ liệu và xử lý lỗi](#/backend/junior/validation-errors).
:::
:::en
## 3. Log levels

A log level states severity, helping filter noise and decide what deserves an alert. Internally each level is a **number**; in Pino: `trace` 10, `debug` 20, `info` 30, `warn` 40, `error` 50, `fatal` 60. Setting the minimum to `info` keeps only lines numbered 30 or above; the filter in step 2 is just a numeric comparison. Common levels (names vary slightly between libraries):

- **fatal**: the app can't continue and is about to exit (can't reach the database at startup).
- **error**: an operation failed and needs a human (payment failure, unexpected exception). Ideally each error log maps to something someone must do.
- **warn**: something unusual that the system still handled (succeeded on the second retry, fell back to a default because config was missing).
- **info**: important, normal business events (server started, order created, job completed).
- **debug / trace**: detail for debugging, usually **off in production** because of volume.

Production typically sets the minimum to `info`. Make the level configurable via an environment variable so you can temporarily enable `debug` during an investigation.

**An important distinction**: client-caused failures (validation errors, 404s, wrong passwords) are usually **not** `error`. They're normal system behaviour and belong at `info` or `warn`. Logging them as `error` floods the alert channel (which counts `error` lines) and people start ignoring real errors too. See how to classify errors in [Input validation and error handling](#/backend/junior/validation-errors).
:::

:::vi
## 4. Ví dụ với Pino trong Node.js

**Pino** là thư viện logging JSON phổ biến cho Node.js (Winston là lựa chọn phổ biến khác). Pino được thiết kế để chi phí mỗi dòng log thấp: serialize nhanh, và cho phép đẩy việc định dạng hoặc gửi log sang một **worker thread** qua cơ chế transport, để thread chính (event loop) không phải làm. Điều này quan trọng vì log nằm trong hot path của mọi request.
:::
:::en
## 4. Example with Pino in Node.js

**Pino** is a popular JSON logger for Node.js (Winston is another common choice). Pino is designed to keep per-line cost low: fast serialization, and the option to push formatting or shipping onto a **worker thread** via transports, so the main thread (the event loop) doesn't do it. That matters because logging sits in every request's hot path.
:::

```ts
import pino from 'pino'

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { service: 'checkout', env: process.env.NODE_ENV },
  // Remove secrets even if someone logs a whole object by mistake
  redact: {
    paths: ['password', '*.password', 'req.headers.authorization', 'req.headers.cookie', 'cardNumber'],
    censor: '[REDACTED]',
  },
})

// Fields first, message second: the message stays constant and searchable
logger.info({ orderId: 991, userId: 42, amount: 250000 }, 'order created')

// Pass the Error object under the `err` key so the stack trace is serialized
try {
  await paymentGateway.charge(order)
} catch (err) {
  logger.error({ err, orderId: order.id }, 'payment failed')
  throw err
}
```

:::vi
Hai thói quen quan trọng trong ví dụ trên:

- **Message cố định, dữ liệu nằm trong field.** Viết `'payment failed'` kèm `{ orderId }` thay vì `` `payment failed for order ${id}` ``. Nhờ vậy có thể tìm chính xác `msg = "payment failed"` và đếm số lần xảy ra; với chuỗi ghép, mỗi dòng là một message khác nhau và không gom nhóm được.
- **Log đối tượng `Error` thật**, không phải `err.message`. Serializer của Pino biến `err` thành `type`, `message` và `stack`. Mất stack trace là mất manh mối quan trọng nhất. Nếu lỗi được bọc với `cause` (`new Error('charge failed', { cause: err })`), giữ nguyên chuỗi `cause` giúp thấy cả lỗi gốc.
:::
:::en
Two important habits in the example:

- **A constant message, data in fields.** Write `'payment failed'` with `{ orderId }` instead of `` `payment failed for order ${id}` ``. Then you can search exactly `msg = "payment failed"` and count occurrences; with interpolated strings every line is a different message and nothing groups.
- **Log the real `Error` object**, not `err.message`. Pino's serializer turns `err` into `type`, `message` and `stack`. Losing the stack trace loses your best clue. If errors are wrapped with `cause` (`new Error('charge failed', { cause: err })`), keeping the `cause` chain shows the original error too.
:::

:::vi
## 5. Correlation ID và AsyncLocalStorage

**Correlation ID** (hay request ID) là một mã duy nhất gắn với mỗi request. Mọi dòng log trong quá trình xử lý request đó đều mang mã này, nên chỉ cần tìm `requestId = "9f1c2a"` là thấy toàn bộ câu chuyện, kể cả khi hàng trăm request khác xen kẽ.

Cách làm thông thường:

1. Ở middleware đầu tiên, lấy ID từ header (ví dụ `X-Request-Id` do load balancer hoặc service gọi đến gửi) hoặc tự sinh UUID nếu chưa có.
2. Tạo một **child logger** chứa `requestId`. Child logger không sao chép logger cha; nó giữ các field riêng (Pino serialize sẵn chúng một lần) và tự thêm vào mọi dòng nó ghi.
3. Trả ID về client trong response header, để khi khách hàng báo lỗi họ có thể gửi mã này cho support.
4. Khi gọi service khác, **truyền ID qua header** để log ở service kia cũng nối được.

**Vấn đề**: làm sao một hàm sâu bên trong (`paymentService.charge`) lấy được child logger của *đúng* request đang chạy, khi Node có thể đang xử lý xen kẽ 500 request trên cùng một thread? Biến toàn cục không dùng được, vì giữa hai dòng code có `await`, một request khác có thể đã chạy và ghi đè biến đó. Truyền `log` qua tham số mọi hàm thì rất phiền.

**`AsyncLocalStorage`** (module `node:async_hooks`) giải quyết đúng việc này. Cơ chế:

1. `als.run(store, fn)` chạy `fn` với `store` là ngữ cảnh hiện tại.
2. Mỗi khi code bên trong tạo ra một thao tác bất đồng bộ (Promise, timer, callback I/O), Node **ghi nhớ ngữ cảnh đang hoạt động** lúc thao tác đó được tạo.
3. Khi thao tác đó hoàn thành và callback (hoặc phần sau `await`) chạy, Node **khôi phục đúng ngữ cảnh đã ghi nhớ**.
4. Vì vậy `als.getStore()` ở bất kỳ đâu trong chuỗi bất đồng bộ của request A luôn trả về store của A, dù giữa chừng request B đã chạy.

Bảng dưới theo dõi hai request xen kẽ trên một thread:
:::
:::en
## 5. Correlation IDs and AsyncLocalStorage

A **correlation ID** (or request ID) is a unique code attached to each request. Every log line produced while handling that request carries it, so searching `requestId = "9f1c2a"` shows the whole story, even with hundreds of other requests interleaved.

The usual approach:

1. In the first middleware, take the ID from a header (e.g. `X-Request-Id` set by the load balancer or calling service) or generate a UUID if absent.
2. Create a **child logger** carrying `requestId`. A child logger doesn't copy its parent; it holds its own fields (Pino pre-serializes them once) and adds them to every line it writes.
3. Return the ID to the client in a response header, so a customer reporting a problem can give it to support.
4. When calling another service, **pass the ID in a header** so that service's logs connect too.

**The problem**: how does a deeply nested function (`paymentService.charge`) get the child logger of the *right* request when Node may be interleaving 500 requests on one thread? A global variable won't do: between two lines of code there's an `await`, during which another request may run and overwrite it. Passing `log` as a parameter to every function is tedious.

**`AsyncLocalStorage`** (from `node:async_hooks`) solves exactly this. How it works:

1. `als.run(store, fn)` runs `fn` with `store` as the current context.
2. Whenever code inside creates an asynchronous operation (a Promise, timer, I/O callback), Node **remembers the context active** when it was created.
3. When that operation completes and its callback (or the code after `await`) runs, Node **restores exactly that remembered context**.
4. So `als.getStore()` anywhere in request A's async chain always returns A's store, even if request B ran in between.

The table below tracks two requests interleaving on one thread:
:::

| Thời điểm / Time | Code đang chạy / Running code | `als.getStore().log` có / carries | Dòng log ghi ra / Line written |
|---|---|---|---|
| t1 | A: middleware, `als.run({log: A})` | requestId A | — |
| t2 | A: `await db.findOrder()` (tạm dừng / suspends) | A | — |
| t3 | B: middleware, `als.run({log: B})` | requestId B | — |
| t4 | B: `getLogger().info('cart loaded')` | B | `{"requestId":"B","msg":"cart loaded"}` |
| t5 | A: tiếp tục sau `await` / resumes after `await` | A (được khôi phục / restored) | — |
| t6 | A: `getLogger().error('payment failed')` | A | `{"requestId":"A","msg":"payment failed"}` |

```ts
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import type { Logger } from 'pino'
import { logger } from './logger'

const als = new AsyncLocalStorage<{ log: Logger; requestId: string }>()

// Anywhere in the code: getLogger().info(...) automatically includes requestId
export const getLogger = (): Logger => als.getStore()?.log ?? logger
export const getRequestId = () => als.getStore()?.requestId

export function requestContext(req: Request, res: Response, next: NextFunction) {
  const requestId = req.header('x-request-id') ?? randomUUID()
  res.setHeader('x-request-id', requestId)

  const log = logger.child({ requestId })
  const start = process.hrtime.bigint()

  // One access-log line per request, written when the response finishes
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6
    log.info(
      { method: req.method, path: req.route?.path ?? req.path, status: res.statusCode, durationMs },
      'request completed',
    )
  })

  als.run({ log, requestId }, next)
}

// Propagate the ID when calling another service
export async function callInventory(sku: string) {
  return fetch(`http://inventory/stock/${sku}`, {
    headers: { 'x-request-id': getRequestId() ?? randomUUID() },
  })
}
```

:::vi
Lưu ý access log ở trên dùng `req.route?.path` (dạng `/orders/:id`) thay vì URL đầy đủ: vừa dễ gom nhóm theo endpoint, vừa tránh ghi query string có thể chứa dữ liệu nhạy cảm.

Khi request đi qua nhiều service, chính ID này nối log của chúng lại, như sơ đồ dưới. Ở hệ thống lớn, việc này được chuẩn hóa bằng **distributed tracing**: OpenTelemetry truyền trace ID qua header `traceparent` (chuẩn W3C Trace Context) và các thư viện logging có thể tự gắn `traceId` vào mỗi dòng log, để từ một dòng log nhảy thẳng sang trace của request. Xem bài [Observability](#/backend/senior/observability).
:::
:::en
Note that the access log uses `req.route?.path` (like `/orders/:id`) rather than the full URL: it groups by endpoint and avoids logging query strings that may contain sensitive data.

When a request crosses several services, this same ID ties their logs together, as in the diagram below. At scale this is standardized as **distributed tracing**: OpenTelemetry propagates a trace ID in the `traceparent` header (the W3C Trace Context standard), and logging libraries can stamp `traceId` on every line so you can jump from a log line straight to the request's trace. See [Observability](#/backend/senior/observability).
:::

```mermaid
sequenceDiagram
    participant C as "Client"
    participant LB as "Load balancer"
    participant CO as "checkout service"
    participant INV as "inventory service"
    participant LS as "Log store"
    C->>LB: POST /checkout
    LB->>CO: adds X-Request-Id 9f1c2a
    CO->>LS: log requestId 9f1c2a, msg checkout started
    CO->>INV: GET /stock with X-Request-Id 9f1c2a
    INV->>LS: log requestId 9f1c2a, msg stock reserved
    CO->>LS: log requestId 9f1c2a, msg payment failed, level error
    CO-->>C: 502 with header X-Request-Id 9f1c2a
    Note over LS: search requestId 9f1c2a shows lines from both services
```

:::vi
## 6. Không bao giờ log những gì?

Log thường được nhiều người truy cập (cả những người không có quyền vào database), giữ lâu, nhân bản qua nhiều hệ thống, và gửi qua bên thứ ba. Rò rỉ qua log là một lỗi bảo mật rất thật, và thường khó dọn: một mật khẩu đã lọt vào log nằm trong file trên node, trong agent, trong kho log và trong bản backup của kho log.

- **Mật khẩu, token, API key, session cookie, header `Authorization`.**
- **Số thẻ, CVV**, thông tin tài chính (chuẩn PCI DSS cấm lưu CVV).
- **Dữ liệu cá nhân (PII)** như CCCD, số điện thoại, địa chỉ, email: chỉ log khi thực sự cần và tuân thủ quy định bảo vệ dữ liệu (GDPR; ở Việt Nam là Luật Bảo vệ dữ liệu cá nhân, có hiệu lực từ 1/1/2026, trước đó là Nghị định 13/2023). Thường chỉ log `userId`.
- **Toàn bộ request/response body**: dễ kéo theo tất cả những thứ trên.

Biện pháp theo nhiều lớp: dùng tính năng **redact** của thư viện (chặng 4 ở mục 2, trước khi dữ liệu rời process), log ID thay vì cả object, có thể thêm bước lọc ở agent làm lớp thứ hai, và review code có log mới như review code bảo mật. Redact theo đường dẫn chỉ bắt được những field bạn đã liệt kê, nên thói quen "log ID, không log object" vẫn là lớp quan trọng nhất.
:::
:::en
## 6. What must never be logged?

Logs are accessed by many people (including some with no database access), kept for a long time, replicated across systems and shipped to third parties. Leaks through logs are a very real security bug, and hard to clean up: a password that reached the logs sits in files on the node, in the agent, in the log store and in the log store's backups.

- **Passwords, tokens, API keys, session cookies, the `Authorization` header.**
- **Card numbers, CVVs**, financial data (PCI DSS forbids storing CVVs).
- **Personal data (PII)** such as national ID numbers, phone numbers, addresses, emails: log only when truly needed and in line with data protection law (GDPR; in Vietnam the Personal Data Protection Law, effective 1 January 2026, preceded by Decree 13/2023). Usually just log the `userId`.
- **Whole request/response bodies**: they easily drag in all of the above.

Defend in layers: use the library's **redaction** (step 4 in section 2, before data leaves the process), log IDs rather than whole objects, optionally add a filter in the agent as a second layer, and review new logging code as you would security code. Path-based redaction only catches fields you listed, so the habit of "log IDs, not objects" remains the most important layer.
:::

:::vi
## 7. Log trong thực tế

- **Log ở ranh giới, không log ở mọi hàm.** Một dòng khi request kết thúc, một dòng khi gọi hệ thống ngoài thất bại, một dòng cho sự kiện nghiệp vụ quan trọng. Log quá nhiều tốn tiền lưu trữ (dịch vụ log thường tính phí theo dung lượng nạp vào) và che lấp thông tin quan trọng.
- **Log lỗi một lần, ở nơi xử lý nó.** Nếu mỗi tầng đều `catch`, log rồi `throw` lại, một lỗi sẽ xuất hiện 4 lần và số đếm lỗi bị nhân lên. Hãy để error handler tập trung log lỗi chưa xử lý; tầng dưới chỉ thêm ngữ cảnh (bọc lỗi với `cause`).
- **Đặt tên field thống nhất** giữa các service (`userId` chứ không lúc `user_id` lúc `uid`), nếu không thì không thể truy vấn chéo.
- **Cẩn thận với cardinality của label.** Với Loki, label phải có ít giá trị (service, env, level); đưa `requestId` hay `userId` thành label sẽ tạo hàng triệu luồng index và làm hệ thống chậm, đắt. Những giá trị đó để trong nội dung JSON.
- **Log không thay thế metric.** Muốn biết tỷ lệ lỗi hay độ trễ p99 thì dùng metric (Prometheus…): một con số đếm rẻ hơn rất nhiều so với lưu và quét hàng triệu dòng. Log để trả lời "chuyện gì đã xảy ra với request này".
- **Chi phí hiệu năng**: tránh tự tạo chuỗi lớn hay `JSON.stringify` object khổng lồ trong hot path (việc đó xảy ra *trước* bước lọc level, nên tốn kể cả khi dòng bị bỏ), và không dùng định dạng "pretty" trên production (chỉ dùng `pino-pretty` khi dev).
- **Retention**: cấu hình thời gian lưu log theo nhu cầu và quy định (ví dụ 14 đến 30 ngày cho log ứng dụng); log audit có thể cần giữ lâu hơn và tách riêng.
:::
:::en
## 7. Logging in practice

- **Log at boundaries, not in every function.** One line when a request ends, one when an external call fails, one per important business event. Too much logging costs storage (log services usually bill by ingested volume) and buries what matters.
- **Log an error once, where it's handled.** If every layer catches, logs and rethrows, one error appears 4 times and error counts are inflated. Let a central error handler log unhandled errors; lower layers only add context (wrap with `cause`).
- **Consistent field names** across services (`userId`, not sometimes `user_id` and sometimes `uid`), or cross-service queries become impossible.
- **Mind label cardinality.** In Loki, labels must have few values (service, env, level); making `requestId` or `userId` a label creates millions of index streams and makes the system slow and expensive. Keep those values in the JSON body.
- **Logs don't replace metrics.** For error rates or p99 latency, use metrics (Prometheus…): a counter is far cheaper than storing and scanning millions of lines. Logs answer "what happened to this request".
- **Performance cost**: avoid building large strings or `JSON.stringify`-ing huge objects in hot paths (that happens *before* the level check, so it costs even when the line is dropped), and don't use "pretty" output in production (use `pino-pretty` only in development).
- **Retention**: configure log retention to your needs and regulations (e.g. 14 to 30 days for application logs); audit logs may need longer retention and a separate store.
:::

:::vi
## 8. Lỗi hay gặp

- Log `error` cho lỗi validate hay 404, khiến cảnh báo vô nghĩa.
- `logger.error(err.message)`: mất stack trace và loại lỗi.
- Ghép dữ liệu vào message (`` `user ${id} failed` ``) thay vì dùng field.
- Log nguyên `req.body` hoặc `req.headers`, làm lộ mật khẩu và token.
- Nuốt lỗi: `catch (e) {}` không log gì, sau đó không ai biết vì sao dữ liệu sai.
- Không có request ID, hoặc lưu request ID trong biến toàn cục, nên log của các request xen kẽ bị gán nhầm.
- Không truyền request ID sang service khác, nên đứt mạch ở ranh giới service.
- Ghi log ra file bên trong container: file mất khi container bị thay, và có thể làm đầy ổ đĩa.
:::
:::en
## 8. Common mistakes

- Logging validation errors or 404s as `error`, making alerts meaningless.
- `logger.error(err.message)`: losing the stack trace and error type.
- Interpolating data into the message (`` `user ${id} failed` ``) instead of using fields.
- Logging the whole `req.body` or `req.headers`, leaking passwords and tokens.
- Swallowing errors: `catch (e) {}` with no log, so nobody ever learns why data went wrong.
- No request ID, or storing it in a global variable, so interleaved requests' logs get mislabelled.
- Not propagating the request ID to other services, so the trail breaks at service boundaries.
- Writing log files inside the container: they vanish when the container is replaced and can fill the disk.
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. Structured logging là gì và vì sao nên dùng? / What is structured logging and why use it?</summary>

:::vi
Structured logging là ghi mỗi dòng log thành một bản ghi có các trường rõ ràng, thường là JSON, thay vì một câu văn bản tự do. Ví dụ `{"level":"error","msg":"payment failed","orderId":991,"requestId":"..."}`. Lợi ích là hệ thống log có thể tách và đánh index theo field, nên lọc chính xác được (mọi log của `orderId` 991), đếm và vẽ biểu đồ (số lỗi theo endpoint mỗi phút), và nối các dòng log của cùng một request qua `requestId`. Với văn bản tự do thì phải dùng regex và phụ thuộc vào cách mỗi người viết câu log. Đi kèm là quy tắc message cố định, dữ liệu nằm trong field.
:::
:::en
Structured logging writes each line as a record with explicit fields, usually JSON, instead of free text. For example `{"level":"error","msg":"payment failed","orderId":991,"requestId":"..."}`. The log system can split and index by field, so you can filter precisely (all logs for `orderId` 991), count and chart (errors per endpoint per minute), and connect a request's lines via `requestId`. With free text you need regexes and depend on how each person phrased things. It goes with the rule of a constant message and data in fields.
:::

</details>

<details>
<summary>Q2. Khi nào dùng error, warn, info? Lỗi sai mật khẩu nên log level nào? / When do you use error, warn and info? What level for a wrong password?</summary>

:::vi
`error` khi một thao tác thất bại và cần người can thiệp: exception không mong đợi, gọi payment gateway lỗi. `warn` khi có điều bất thường nhưng hệ thống tự xử lý được, ví dụ phải retry mới thành công. `info` cho sự kiện nghiệp vụ bình thường. Sai mật khẩu là hành vi bình thường của người dùng nên không phải `error`; em log ở `info` hoặc `warn` kèm `userId` và IP (không kèm mật khẩu). Nếu log là `error`, cảnh báo dựa trên số dòng error sẽ đầy nhiễu. Nếu một IP sai mật khẩu hàng trăm lần thì đó là tín hiệu tấn công, nên phát hiện bằng metric hoặc rate limit chứ không phải bằng việc log mọi lần là error.
:::
:::en
`error` when an operation failed and needs a human: an unexpected exception, a failing payment gateway call. `warn` when something unusual happened but the system coped, e.g. success after a retry. `info` for normal business events. A wrong password is normal user behaviour, so not `error`; I'd log at `info` or `warn` with `userId` and IP (never the password). Logging it as `error` floods alerts based on error counts. Hundreds of failures from one IP signal an attack, which should be caught by metrics or rate limiting rather than by logging each one as an error.
:::

</details>

<details>
<summary>Q3. Khách hàng báo lỗi khi thanh toán lúc 10 giờ sáng. Bạn dùng log để điều tra thế nào? / A customer reports a checkout failure at 10am. How do you investigate with logs?</summary>

:::vi
Nếu có request ID (khách gửi lại từ màn hình lỗi hoặc support tra được), em tìm theo `requestId` để thấy toàn bộ luồng xử lý, kể cả ở các service khác nếu ID được truyền qua header. Nếu không có, em thu hẹp bằng label service `checkout` và khoảng thời gian quanh 10 giờ, rồi lọc theo `userId` hoặc `orderId`, `level >= warn`. Từ dòng lỗi, đọc stack trace và các field như `reason`, `durationMs` để biết lỗi do đâu: timeout gateway, lỗi validate hay bug; lấy `requestId` của dòng đó để xem các dòng trước nó. Sau đó em kiểm tra xem lỗi chỉ xảy ra với khách này hay nhiều người, bằng cách đếm cùng `msg` trong khoảng thời gian đó hoặc xem metric tỷ lệ lỗi. Đây là lý do cần structured log và correlation ID ngay từ đầu.
:::
:::en
If there's a request ID (the customer sends it from the error screen or support finds it), I search by `requestId` to see the whole flow, including other services if the ID was propagated in headers. If not, I narrow by the `checkout` service label and a window around 10am, then filter by `userId` or `orderId` with `level >= warn`. From the error line I read the stack trace and fields like `reason` and `durationMs` to see the cause: gateway timeout, validation or a bug; then take that line's `requestId` to see what led up to it. Next I check whether it affected only this customer or many, by counting the same `msg` in that window or looking at the error-rate metric. That's why structured logs and correlation IDs are needed from day one.
:::

</details>

<details>
<summary>Q4. Đoạn code này có vấn đề gì? / What's wrong with this code?</summary>

```ts
app.post('/login', async (req, res) => {
  logger.info('login request: ' + JSON.stringify(req.body))
  try {
    const user = await auth.login(req.body.email, req.body.password)
    res.json(user)
  } catch (e) {
    logger.error('login failed: ' + e.message)
    res.status(401).end()
  }
})
```

:::vi
Có ba vấn đề. Một, log nguyên `req.body` làm **lộ mật khẩu** vào hệ thống log; redact theo field không cứu được vì body đã bị biến thành chuỗi trước khi tới logger. Đây là lỗi bảo mật nghiêm trọng. Hai, sai mật khẩu bị log là `error`, gây nhiễu cảnh báo, và mọi exception (kể cả database sập) đều bị trả về 401, che mất lỗi thật. Ba, chỉ log `e.message` nên mất stack trace, và dữ liệu bị ghép vào chuỗi thay vì đặt trong field. Cách sửa: log `{ email }` hoặc tốt hơn là `userId` sau khi tìm thấy, phân biệt lỗi sai thông tin đăng nhập (log `info`, trả 401) với lỗi bất ngờ (để error handler log `error` kèm `{ err }`, trả 500), và bật redact cho `password`.
:::
:::en
Three problems. First, logging the whole `req.body` **leaks passwords** into the log system; field-based redaction can't help because the body is turned into a string before reaching the logger. That's a serious security bug. Second, a wrong password is logged as `error`, creating alert noise, and every exception (even a database outage) is returned as 401, hiding real failures. Third, only `e.message` is logged so the stack trace is lost, and data is concatenated into the string instead of fields. The fix: log `{ email }` or better the `userId` once found, separate invalid credentials (log `info`, return 401) from unexpected errors (let the error handler log `error` with `{ err }`, return 500), and enable redaction for `password`.
:::

</details>

<details>
<summary>Q5. Trong Node.js, làm sao mọi dòng log trong một request tự có requestId mà không truyền logger qua từng hàm? / In Node.js, how do all log lines in a request carry the requestId without passing a logger through every function?</summary>

:::vi
Dùng `AsyncLocalStorage` từ `node:async_hooks`. Middleware đầu tiên tạo child logger chứa `requestId` rồi gọi `als.run({ log }, next)`. Node ghi nhớ ngữ cảnh đang hoạt động mỗi khi một thao tác bất đồng bộ được tạo, và khôi phục đúng ngữ cảnh đó khi callback hay phần sau `await` chạy. Nhờ vậy ở bất kỳ hàm nào trong chuỗi xử lý, `als.getStore()` trả về logger của đúng request đó, dù giữa các `await` có hàng trăm request khác chạy xen kẽ trên cùng thread. Không dùng biến toàn cục được, vì request khác sẽ ghi đè nó trong lúc request hiện tại đang chờ I/O. Khi gọi service khác, em truyền ID qua header để nối log xuyên service.
:::
:::en
Use `AsyncLocalStorage` from `node:async_hooks`. The first middleware creates a child logger with the `requestId` and calls `als.run({ log }, next)`. Node remembers the active context whenever an async operation is created and restores exactly that context when the callback or the code after `await` runs. So anywhere in the processing chain, `als.getStore()` returns that request's logger, even though hundreds of other requests interleave on the same thread between `await`s. A global variable won't work, because another request would overwrite it while the current one waits on I/O. When calling other services, I pass the ID in a header to connect logs across services.
:::

</details>

<details>
<summary>Q6. Vì sao ứng dụng chạy trong container nên log ra stdout thay vì ghi file? / Why should a containerized app log to stdout rather than files?</summary>

:::vi
Container có vòng đời ngắn: khi bị restart hay thay thế, filesystem bên trong mất theo, kéo theo file log. File log cũng có thể làm đầy ổ đĩa nếu không xoay vòng. Khi log ra stdout, container runtime (Docker, Kubernetes) ghi lại và xoay vòng file trên node, rồi một agent trên node chuyển log về hệ thống tập trung kèm metadata như tên pod. Ứng dụng không cần biết log đi đâu, đổi nơi lưu không phải sửa code. Đây là một nguyên tắc của 12-factor app: coi log là một luồng sự kiện.
:::
:::en
Containers are short-lived: when restarted or replaced, their filesystem disappears along with any log files. Log files can also fill the disk without rotation. When logging to stdout, the container runtime (Docker, Kubernetes) records and rotates files on the node, and an agent on the node ships them to the central system with metadata like the pod name. The app doesn't need to know where logs go, and changing the destination needs no code change. This is a 12-factor principle: treat logs as an event stream.
:::

</details>

:::vi
## 10. Tóm tắt

- Structured log là JSON với các field rõ ràng: dễ lọc, đếm và nối với nhau; viết cho máy đọc trước.
- Một dòng log đi qua: lọc level, ghép ngữ cảnh, serialize và redact, stdout, runtime, agent, kho log có index.
- Dùng đúng level: `error` cho thứ cần người can thiệp, lỗi phía client không phải `error`.
- Message cố định, dữ liệu trong field; log đối tượng `Error` để giữ stack trace.
- Mỗi request có correlation ID, giữ qua các `await` bằng `AsyncLocalStorage`, truyền qua các service và trả về cho client.
- Không bao giờ log mật khẩu, token, số thẻ; hạn chế PII theo luật; redact và log ID thay vì object.
- Log ra stdout, để hạ tầng thu thập; log một lần ở nơi xử lý lỗi; chú ý cardinality và chi phí.
:::
:::en
## 10. Summary

- Structured logs are JSON with explicit fields: easy to filter, count and connect; written for machines first.
- A log line goes through: level filter, context merge, serialize and redact, stdout, runtime, agent, indexed log store.
- Use levels correctly: `error` for things needing a human; client-caused failures aren't `error`.
- Constant messages, data in fields; log the `Error` object to keep the stack trace.
- Every request gets a correlation ID, kept across `await`s with `AsyncLocalStorage`, propagated across services and returned to the client.
- Never log passwords, tokens or card numbers; limit PII per the law; redact and log IDs instead of objects.
- Log to stdout and let the infrastructure collect; log errors once where handled; mind cardinality and cost.
:::
