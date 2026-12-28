---
title_vi: "Observability: log, metric, trace"
title_en: "Observability: logs, metrics, traces"
summary_vi: Monitoring trả lời "hệ thống có đang hỏng không", observability trả lời "vì sao nó hỏng" kể cả khi đó là lỗi chưa ai lường trước. Bài này mổ xẻ cách trace context đi qua header traceparent và dựng thành cây span, đường đi của telemetry qua OpenTelemetry Collector, cách counter và histogram thực sự được lưu và tính rate, percentile, vì sao cardinality làm nổ hệ thống metric, sampling, SLO, error budget và alert theo burn rate.
summary_en: Monitoring answers "is the system broken?"; observability answers "why?", even for failures nobody anticipated. This takes apart how trace context travels in the traceparent header and becomes a span tree, the telemetry path through the OpenTelemetry Collector, how counters and histograms are really stored and turned into rates and percentiles, why cardinality blows up metric systems, sampling, SLOs, error budgets and burn-rate alerting.
tags: observability, monitoring, opentelemetry, prometheus, sre, interview
---

:::vi
## 1. Vấn đề: "hệ thống chậm" nhưng chậm ở đâu?

3 giờ sáng, alert: tỉ lệ lỗi checkout tăng lên 8%. Request đi qua API gateway, Order service, Inventory, Payment, một Kafka topic và hai database. Không có công cụ phù hợp, on-call phải SSH vào từng máy, `grep` log, đoán. Mỗi phút là doanh thu mất đi.

**Monitoring** là theo dõi các chỉ số đã biết trước (CPU, tỉ lệ lỗi) và cảnh báo khi vượt ngưỡng. Nó trả lời *có chuyện gì không*. **Observability** là khả năng hiểu trạng thái bên trong hệ thống chỉ từ dữ liệu nó phát ra, kể cả với câu hỏi chưa từng nghĩ tới ("lỗi chỉ xảy ra với user dùng app iOS bản cũ, gọi qua region Singapore, khi giỏ có hơn 20 món?").

Ba loại dữ liệu (telemetry) chính:
- **Log**: bản ghi rời rạc về sự kiện, chi tiết nhất, đắt nhất.
- **Metric**: con số tổng hợp theo thời gian, rẻ nhất, dùng cho dashboard và alert.
- **Trace**: hành trình của một request qua nhiều service, cho biết thời gian đi đâu.

Mỗi loại trả lời một câu hỏi khác nhau, và giá trị thật nằm ở việc **liên kết** chúng: metric bất thường → trace mẫu của request chậm → log của đúng request đó. Để liên kết được, bạn cần hiểu mỗi loại được tạo, truyền và lưu như thế nào. Đó là nội dung các phần sau.
:::
:::en
## 1. The problem: "the system is slow", but where?

3 a.m., an alert: the checkout error rate climbed to 8%. Requests flow through an API gateway, Order service, Inventory, Payment, a Kafka topic and two databases. Without the right tools, on-call SSHes into each machine, `grep`s logs and guesses. Every minute is lost revenue.

**Monitoring** tracks indicators known in advance (CPU, error rate) and alerts on thresholds. It answers *is something wrong?*. **Observability** is the ability to understand a system's internal state purely from the data it emits, even for questions nobody thought of in advance ("errors only hit users on an old iOS build, via the Singapore region, with more than 20 items in the cart?").

The three main kinds of telemetry:
- **Logs**: discrete event records, the most detailed and the most expensive.
- **Metrics**: numeric aggregates over time, the cheapest, used for dashboards and alerts.
- **Traces**: a request's journey across services, showing where the time went.

Each answers a different question, and the real value lies in **linking** them: an anomalous metric → a sample trace of a slow request → the logs of exactly that request. To link them, you need to understand how each is produced, transported and stored. That's what the following sections cover.
:::

:::vi
## 2. Trace từ bên trong: span, context và cây span

Một **trace** là một cây các **span**. Mỗi span là một đơn vị công việc (một HTTP handler, một query SQL, một lời gọi tới service khác) gồm:
- `trace_id` (16 byte, chung cho cả trace) và `span_id` (8 byte, riêng span này),
- `parent_span_id` (span cha, rỗng nếu là span gốc),
- tên, thời điểm bắt đầu, thời điểm kết thúc, trạng thái (OK/ERROR),
- attribute (ví dụ `http.route`, `db.statement`) và event (ví dụ exception).

**Trong một process**, SDK phải biết "span nào đang hoạt động" để span mới tự nhận nó làm cha. Nó giữ một **context** gắn với luồng thực thi hiện tại: ở Node.js dựa trên `AsyncLocalStorage` (context đi theo cả qua `await` và callback), ở Java là ThreadLocal, ở Go là `context.Context` truyền tường minh. Khi thư viện auto-instrumentation của `pg` bắt đầu một query, nó đọc context hiện tại, thấy span `POST /checkout` đang hoạt động, và tạo span `SELECT orders` làm con.

**Giữa các process**, context phải đi theo request. Chuẩn **W3C Trace Context** dùng header `traceparent`:

`traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`

Bốn phần ngăn bởi dấu gạch: version (`00`), trace-id (32 ký tự hex), parent-id (16 ký tự hex, là `span_id` của span **phía gọi**), và flags (`01` nghĩa là trace này được lấy mẫu). Header phụ `tracestate` chứa dữ liệu riêng của từng vendor.

Trình tự truyền context khi Gateway gọi Order, Order gọi Inventory:
1. Gateway nhận request không có `traceparent`, nên tạo trace mới: `trace_id = 4bf9...`, span gốc `A`. Quyết định lấy mẫu ở đây (flags = 01).
2. Gateway tạo span client `B` (con của A) cho lời gọi tới Order, và **inject** header `traceparent: 00-4bf9...-<B>-01`.
3. Order nhận request, instrumentation HTTP **extract** header, tạo span server `C` với cha là `B`, cùng `trace_id`.
4. Trong `C`, Order query DB (span `D`, con của C) và gọi Inventory (span client `E`, inject `traceparent` với parent-id = E).
5. Inventory extract, tạo span `F` con của `E`. Cứ thế tiếp tục.
6. Mỗi service **tự gửi** span của mình về backend một cách độc lập. Backend gom theo `trace_id` và dựng cây theo `parent_span_id`.

Bước 6 giải thích vì sao trace hay "thiếu mảnh": nếu một service không gửi span (chưa instrument, hoặc lấy mẫu khác), cây bị hổng ở giữa; nếu một service không truyền header, cây **đứt** thành hai trace riêng.
:::
:::en
## 2. Traces from the inside: spans, context and the span tree

A **trace** is a tree of **spans**. Each span is a unit of work (an HTTP handler, an SQL query, a call to another service) with:
- a `trace_id` (16 bytes, shared by the whole trace) and a `span_id` (8 bytes, unique to this span),
- a `parent_span_id` (empty for the root span),
- a name, start time, end time, status (OK/ERROR),
- attributes (e.g. `http.route`, `db.statement`) and events (e.g. an exception).

**Within a process**, the SDK must know "which span is active" so a new span picks it as its parent automatically. It keeps a **context** attached to the current flow of execution: in Node.js via `AsyncLocalStorage` (the context follows across `await` and callbacks), in Java a ThreadLocal, in Go an explicitly passed `context.Context`. When the `pg` auto-instrumentation starts a query, it reads the current context, sees that span `POST /checkout` is active, and creates span `SELECT orders` as its child.

**Across processes**, the context must travel with the request. The **W3C Trace Context** standard uses the `traceparent` header (example above).

Four dash-separated parts: version (`00`), trace-id (32 hex characters), parent-id (16 hex characters, the `span_id` of the **calling** span), and flags (`01` means this trace is sampled). A companion `tracestate` header carries vendor-specific data.

The propagation sequence when Gateway calls Order and Order calls Inventory:
1. Gateway receives a request without `traceparent`, so it starts a new trace: `trace_id = 4bf9...`, root span `A`. The sampling decision is made here (flags = 01).
2. Gateway creates client span `B` (child of A) for the call to Order and **injects** `traceparent: 00-4bf9...-<B>-01`.
3. Order receives it; the HTTP instrumentation **extracts** the header and creates server span `C` with parent `B`, same `trace_id`.
4. Inside `C`, Order queries the DB (span `D`, child of C) and calls Inventory (client span `E`, injecting `traceparent` with parent-id = E).
5. Inventory extracts and creates span `F`, child of `E`. And so on.
6. Each service **sends its own spans** to the backend independently. The backend groups them by `trace_id` and builds the tree from `parent_span_id`.

Step 6 explains why traces often have "missing pieces": if a service doesn't send spans (not instrumented, or sampled differently), the tree has a hole in the middle; if a service doesn't forward the header, the tree **breaks** into two separate traces.
:::

```mermaid
sequenceDiagram
    participant G as Gateway
    participant O as Order service
    participant I as Inventory
    participant BE as Trace backend
    Note over G: no traceparent, new trace 4bf9, root span A
    G->>O: POST /checkout with traceparent 00-4bf9-B-01
    Note over O: extract, server span C with parent B
    O->>O: span D, SELECT orders, parent C
    O->>I: GET /stock with traceparent 00-4bf9-E-01
    Note over I: extract, span F with parent E
    I-->>O: 200
    O-->>G: 200
    I-->>BE: export span F
    O-->>BE: export spans C, D, E
    G-->>BE: export spans A, B
    Note over BE: group by trace_id, build tree by parent id
```

:::vi
Kết quả backend dựng được cho một request checkout chậm, dạng bảng (cột "bắt đầu" tính từ đầu trace):
:::
:::en
What the backend reconstructs for one slow checkout request, as a table (the "start" column is relative to the trace start):
:::

| Span | Cha / Parent | Service | Tên / Name | Bắt đầu / Start | Thời lượng / Duration |
|---|---|---|---|---|---|
| A | | gateway | `POST /checkout` | 0 ms | 940 ms |
| B | A | gateway | `HTTP POST order` | 5 ms | 930 ms |
| C | B | order | `POST /checkout` | 8 ms | 925 ms |
| D | C | order | `SELECT orders` | 10 ms | 12 ms |
| E | C | order | `HTTP GET inventory` | 25 ms | 60 ms |
| F | E | inventory | `GET /stock` | 27 ms | 55 ms |
| G | C | order | `HTTP POST payment` | 90 ms | 835 ms |
| H | G | payment | `UPDATE accounts` | 95 ms | 820 ms |

```mermaid
flowchart TD
    A["A gateway POST /checkout 940ms"] --> B["B client call to order 930ms"]
    B --> C["C order POST /checkout 925ms"]
    C --> D["D SELECT orders 12ms"]
    C --> E["E client call to inventory 60ms"]
    E --> F["F inventory GET /stock 55ms"]
    C --> G["G client call to payment 835ms"]
    G --> H["H payment UPDATE accounts 820ms"]
```

:::vi
Đọc cây từ trên xuống, đi theo nhánh dài nhất (**critical path**): A → B → C → G → H. 820 trong 940ms nằm ở một câu `UPDATE accounts` bên Payment. Không cần SSH vào đâu cả: bước tiếp theo là xem attribute của span H (câu SQL, số dòng) và log có cùng `trace_id` bên Payment, có thể là chờ khóa dòng. Lưu ý khoảng trống giữa các span cũng mang thông tin: nếu C bắt đầu ở 8ms nhưng span con đầu tiên ở 300ms, thời gian đó nằm trong code chưa được instrument của Order (CPU, GC, chờ pool connection).
:::
:::en
Read the tree top-down along the longest branch (the **critical path**): A → B → C → G → H. 820 of 940ms sits in one `UPDATE accounts` in Payment. No SSH needed: next, look at span H's attributes (the SQL, row count) and Payment's logs with the same `trace_id`; it may be waiting on a row lock. Gaps between spans carry information too: if C starts at 8ms but its first child starts at 300ms, that time was spent in Order's uninstrumented code (CPU, GC, waiting for a pool connection).
:::

:::vi
## 3. Đường đi của telemetry: SDK, Collector, backend

**OpenTelemetry (OTel)** là chuẩn mở, trung lập với vendor, gồm API, SDK cho nhiều ngôn ngữ, thư viện auto-instrumentation (HTTP, gRPC, driver database phổ biến) và **Collector**. Lợi ích chính: instrument một lần, đổi backend không phải sửa code.

Một span đi từ code tới màn hình như sau:
1. Code (hoặc auto-instrumentation) gọi `startSpan`, rồi `span.end()`.
2. Khi span kết thúc, SDK đưa nó qua **sampler** (đã quyết định lúc bắt đầu) và vào **BatchSpanProcessor**: một hàng đợi trong bộ nhớ, gom span thành lô và gửi định kỳ, để không tạo một request mạng cho mỗi span. Hàng đợi có giới hạn: nếu đầy (backend chậm), span bị **bỏ** thay vì làm app chậm hay hết bộ nhớ. Telemetry không được phép kéo sập ứng dụng.
3. **Exporter** gửi lô qua giao thức **OTLP** (gRPC hoặc HTTP) tới Collector, thường chạy như sidecar, agent trên node, hoặc cụm gateway.
4. **Collector** là pipeline gồm receiver → processor → exporter. Processor làm các việc như gom lô, lọc attribute nhạy cảm, gắn thêm thông tin hạ tầng (pod, node), và **tail sampling** (phần 6).
5. Collector gửi trace tới backend trace (Jaeger, Tempo, vendor), metric tới Prometheus hoặc backend metric, log tới hệ log.

Lợi ích của việc có Collector ở giữa: app chỉ cần biết một địa chỉ; đổi backend, thêm lọc dữ liệu, đổi tỉ lệ lấy mẫu đều làm ở Collector mà không deploy lại app.
:::
:::en
## 3. The telemetry path: SDK, Collector, backend

**OpenTelemetry (OTel)** is an open, vendor-neutral standard comprising an API, SDKs for many languages, auto-instrumentation libraries (HTTP, gRPC, popular database drivers) and the **Collector**. The main benefit: instrument once, switch backends without code changes.

A span travels from code to screen like this:
1. Code (or auto-instrumentation) calls `startSpan`, then `span.end()`.
2. When the span ends, the SDK passes it through the **sampler** (decided at start) into the **BatchSpanProcessor**: an in-memory queue that batches spans and sends them periodically, so there isn't one network request per span. The queue is bounded: if it fills up (slow backend), spans are **dropped** rather than slowing the app or exhausting memory. Telemetry must never take down the application.
3. The **exporter** sends batches over **OTLP** (gRPC or HTTP) to a Collector, typically running as a sidecar, a node agent, or a gateway cluster.
4. The **Collector** is a pipeline of receivers → processors → exporters. Processors batch, strip sensitive attributes, attach infrastructure info (pod, node), and do **tail sampling** (section 6).
5. The Collector sends traces to a trace backend (Jaeger, Tempo, a vendor), metrics to Prometheus or a metrics backend, logs to a log system.

The benefit of a Collector in the middle: apps only know one address; switching backends, adding filtering or changing sampling rates all happen in the Collector without redeploying apps.
:::

```mermaid
flowchart LR
    subgraph App["Order service process"]
        I["Auto-instrumentation and manual spans"] --> S["Sampler"]
        S --> BP["BatchSpanProcessor, bounded queue"]
        BP --> EX["OTLP exporter"]
    end
    EX -- "OTLP" --> R["Collector receiver"]
    subgraph Col["OpenTelemetry Collector"]
        R --> PR["Processors: batch, redact, k8s attributes, tail sampling"]
        PR --> E1["Trace exporter"]
        PR --> E2["Metrics exporter"]
    end
    E1 --> T[("Trace backend")]
    E2 --> M[("Metrics backend")]
    P["Prometheus"] -- "scrape /metrics every 15s" --> App
```

```ts
// tracing.ts — load before the app (e.g. node --import ./tracing.js app.js)
import { NodeSDK } from '@opentelemetry/sdk-node'
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'

const sdk = new NodeSDK({
  serviceName: 'order-service',
  traceExporter: new OTLPTraceExporter({ url: 'http://otel-collector:4318/v1/traces' }),
  instrumentations: [getNodeAutoInstrumentations()], // http, express, pg, ... spans automatically
})
sdk.start()
```

```ts
// Manual span for business logic + trace_id in logs
import { trace, SpanStatusCode } from '@opentelemetry/api'
import pino from 'pino'

const tracer = trace.getTracer('order-service')
const log = pino()

export async function checkout(cartId: string, items: number) {
  return tracer.startActiveSpan('checkout', async (span) => {
    span.setAttribute('cart.items', items) // detail on the span, NOT a metric label
    const { traceId, spanId } = span.spanContext()
    const reqLog = log.child({ trace_id: traceId, span_id: spanId })
    try {
      reqLog.info({ cartId }, 'checkout started')
      // ... call inventory, payment (auto-instrumented HTTP injects traceparent)
      return { ok: true }
    } catch (err) {
      span.recordException(err as Error)
      span.setStatus({ code: SpanStatusCode.ERROR })
      reqLog.error({ err, cartId }, 'checkout failed')
      throw err
    } finally {
      span.end()
    }
  })
}
```

:::vi
## 4. Metric từ bên trong: counter, gauge, histogram và cách tính rate

Metric là chuỗi số theo thời gian, xác định bởi **tên + bộ label**, ví dụ `http_requests_total{service="order", route="/orders", status="500"}`. Mỗi tổ hợp label khác nhau là một **time series** riêng.

**Mô hình pull của Prometheus.** App giữ các con số trong bộ nhớ và phơi chúng ở endpoint `/metrics` dạng văn bản. Prometheus định kỳ (khoảng thời gian scrape do bạn cấu hình, 15 giây là giá trị phổ biến) gọi endpoint đó, gắn timestamp và lưu mỗi giá trị như một **sample** của series tương ứng. Vì vậy metric rẻ: tăng một counter chỉ là một phép cộng trong bộ nhớ, dù có một nghìn hay một triệu request; chi phí lưu trữ tỉ lệ với **số series**, không tỉ lệ với lưu lượng.

**Counter** chỉ tăng (tổng request, tổng lỗi) và về 0 khi process khởi động lại. Giá trị tuyệt đối vô nghĩa; thứ ta cần là tốc độ tăng, qua `rate()`. Ví dụ các sample cách nhau 15 giây, có một lần pod restart:
:::
:::en
## 4. Metrics from the inside: counters, gauges, histograms and computing rates

A metric is a numeric time series identified by **name + label set**, e.g. `http_requests_total{service="order", route="/orders", status="500"}`. Every distinct label combination is its own **time series**.

**Prometheus's pull model.** The app keeps numbers in memory and exposes them on a `/metrics` endpoint as text. Prometheus periodically (a scrape interval you configure; 15 seconds is common) calls that endpoint, timestamps the values and stores each one as a **sample** of its series. That's why metrics are cheap: incrementing a counter is an in-memory addition whether there are a thousand requests or a million; storage cost scales with **the number of series**, not with traffic.

A **counter** only goes up (total requests, total errors) and resets to 0 when the process restarts. Its absolute value is meaningless; what we want is how fast it grows, via `rate()`. Example samples 15 seconds apart, with one pod restart:
:::

| Thời điểm / Time | Giá trị / Value | Mức tăng / Increase | Ghi chú / Note |
|---|---|---|---|
| t = 0s | 1000 | | |
| t = 15s | 1150 | 150 | |
| t = 30s | 1300 | 150 | |
| t = 45s | 30 | 30 | giảm nghĩa là reset, coi như tăng từ 0 / a drop means reset, counted from 0 |
| t = 60s | 180 | 150 | |

:::vi
Tổng mức tăng 480 trong 60 giây, nên `rate(http_requests_total[1m])` xấp xỉ 8 request/giây (Prometheus còn ngoại suy ở hai đầu cửa sổ nên số thực tế có thể lệch chút). Điểm quan trọng: `rate()` tự xử lý reset, nên **luôn rate trước rồi mới sum** (`sum(rate(x[5m]))`). Nếu sum các counter của nhiều pod trước rồi mới rate, một pod restart làm tổng giảm, bị hiểu nhầm thành reset của cả tổng, cho ra con số sai.

**Gauge** lên xuống (số connection đang mở, độ dài queue, bộ nhớ). Chỉ là giá trị tại thời điểm scrape, nên một đột biến ngắn giữa hai lần scrape có thể không bao giờ được thấy.

**Histogram** dùng cho độ trễ. Thay vì lưu từng giá trị, app duy trì một tập counter, mỗi counter đếm số quan sát **nhỏ hơn hoặc bằng** một ngưỡng (`le`, "less or equal"), cộng thêm `_sum` và `_count`. Các bucket là **tích lũy**. Giả sử trong 5 phút có 1000 request:
:::
:::en
Total increase is 480 over 60 seconds, so `rate(http_requests_total[1m])` is about 8 requests/second (Prometheus also extrapolates at the window edges, so the real figure may differ slightly). The key point: `rate()` handles resets itself, so **always rate first, then sum** (`sum(rate(x[5m]))`). If you sum counters across pods first and rate afterwards, one pod restarting makes the total drop, which is misread as a reset of the whole sum and yields a wrong number.

A **gauge** goes up and down (open connections, queue length, memory). It's just the value at scrape time, so a short spike between two scrapes may never be seen.

A **histogram** is for latency. Instead of storing each value, the app maintains a set of counters, each counting observations **less than or equal to** a threshold (`le`), plus `_sum` and `_count`. Buckets are **cumulative**. Say 1000 requests over 5 minutes:
:::

| Bucket | Số quan sát tích lũy / Cumulative count | Riêng bucket này / In this bucket only |
|---|---|---|
| `le="0.1"` | 600 | 600 |
| `le="0.25"` | 900 | 300 |
| `le="0.5"` | 980 | 80 |
| `le="1"` | 995 | 15 |
| `le="+Inf"` | 1000 | 5 |

:::vi
`histogram_quantile(0.95, ...)` tính p95 thế nào?
1. Hạng cần tìm: 0,95 × 1000 = 950.
2. Tìm bucket đầu tiên có số tích lũy ≥ 950: đó là `le="0.5"` (980). Bucket liền trước là `le="0.25"` (900).
3. Giả định các quan sát phân bố **đều** trong bucket (0,25; 0,5]: vị trí trong bucket là (950 − 900) / (980 − 900) = 0,625.
4. p95 ≈ 0,25 + 0,625 × (0,5 − 0,25) ≈ **0,406 giây**.

Hệ quả: percentile từ histogram là **ước lượng**, độ chính xác phụ thuộc cách chọn bucket. Nếu SLO là "dưới 300ms", phải có bucket biên đúng 0,3, nếu không mọi thứ giữa 0,25 và 0,5 bị nội suy. Ưu điểm lớn: vì bucket là counter, bạn có thể **cộng bucket của mọi pod** rồi mới tính percentile toàn service (`histogram_quantile(0.95, sum by (le) (rate(..._bucket[5m])))`). Ngược lại, lấy p95 của từng pod rồi tính trung bình là **sai về toán học**: percentile không cộng trung bình được. (Prometheus còn có loại `summary` tính percentile ngay trong app, chính xác hơn cho một instance nhưng không gộp được giữa các instance; và native histogram ở các bản mới, bucket tự động. Hãy kiểm tra phiên bản bạn dùng.)

**Dùng percentile, không dùng trung bình.** Trung bình 100ms có thể che giấu việc 1% request mất 5 giây. Một trang gọi 20 backend song song thì xác suất ít nhất một lời gọi rơi vào nhóm 1% chậm nhất là 1 − 0,99^20 ≈ 18%: p99 của backend trở thành trải nghiệm thường gặp của user.

**Chọn metric nào?** **RED** cho service: Rate, Errors, Duration. **USE** cho tài nguyên: Utilization, Saturation (mức xếp hàng, chờ), Errors. Google SRE gọi bốn tín hiệu vàng: latency, traffic, errors, saturation.
:::
:::en
How does `histogram_quantile(0.95, ...)` compute p95?
1. Target rank: 0.95 × 1000 = 950.
2. Find the first bucket whose cumulative count is ≥ 950: that's `le="0.5"` (980). The bucket before it is `le="0.25"` (900).
3. Assume observations are spread **evenly** within (0.25, 0.5]: the position within the bucket is (950 − 900) / (980 − 900) = 0.625.
4. p95 ≈ 0.25 + 0.625 × (0.5 − 0.25) ≈ **0.406 seconds**.

Consequence: histogram percentiles are **estimates**, and accuracy depends on bucket choice. If the SLO is "under 300ms", you need a bucket boundary exactly at 0.3, otherwise everything between 0.25 and 0.5 is interpolated. The big advantage: since buckets are counters, you can **sum buckets across all pods** before computing a service-wide percentile (`histogram_quantile(0.95, sum by (le) (rate(..._bucket[5m])))`). Conversely, taking each pod's p95 and averaging them is **mathematically wrong**: percentiles don't average. (Prometheus also has the `summary` type, computing percentiles in the app, more precise for one instance but not aggregatable across instances; and native histograms in newer versions, with automatic buckets. Check the version you run.)

**Use percentiles, not averages.** A 100ms average can hide 1% of requests taking 5 seconds. A page calling 20 backends in parallel has a 1 − 0.99^20 ≈ 18% chance that at least one call lands in the slowest 1%: the backend's p99 becomes a common user experience.

**Which metrics?** **RED** for services: Rate, Errors, Duration. **USE** for resources: Utilization, Saturation (queueing, waiting), Errors. Google SRE's four golden signals: latency, traffic, errors, saturation.
:::

:::vi
## 5. Cardinality: vì sao một label làm sập hệ thống metric

Mỗi series tốn bộ nhớ trong backend metric (Prometheus giữ các series đang hoạt động trong bộ nhớ, cùng index để tìm theo label). Số series của một metric là **tích** số giá trị của từng label, nhân thêm số bucket nếu là histogram:

- `http_request_duration_seconds` với 50 route × 5 method × 10 status × 20 instance = 50.000 tổ hợp. Với 12 bucket cộng `_sum`, `_count` là 14 series mỗi tổ hợp: khoảng **700.000 series** cho một metric. Đã đáng kể.
- Thêm label `user_id` với 1 triệu user: nhân thêm 1 triệu lần. Không hệ nào chịu được.

Những gì không bao giờ được làm label: `user_id`, `order_id`, email, URL đầy đủ có ID (`/orders/12345` phải được chuẩn hóa thành route template `/orders/:id`), thông báo lỗi tự do, timestamp. Triệu chứng của cardinality bùng nổ: bộ nhớ Prometheus tăng vọt sau một deploy, query dashboard chậm, hóa đơn vendor tăng đột ngột. Hãy theo dõi số series theo từng metric để phát hiện sớm.

Dữ liệu chi tiết theo từng user hay từng đơn thuộc về **log và trace**: chúng lưu mỗi sự kiện như một bản ghi, nên chi phí tỉ lệ với lưu lượng, không bị nhân theo tổ hợp. Một cầu nối hữu ích là **exemplar**: gắn `trace_id` mẫu vào một sample của histogram, để từ điểm nhọn trên biểu đồ độ trễ nhảy thẳng tới một trace cụ thể mà không biến `trace_id` thành label.
:::
:::en
## 5. Cardinality: why one label can take down a metrics system

Every series costs memory in the metrics backend (Prometheus keeps active series in memory, plus an index to find them by label). A metric's series count is the **product** of each label's distinct values, times the number of buckets for a histogram:

- `http_request_duration_seconds` with 50 routes × 5 methods × 10 statuses × 20 instances = 50,000 combinations. With 12 buckets plus `_sum` and `_count`, that's 14 series per combination: about **700,000 series** for one metric. Already significant.
- Add a `user_id` label with 1 million users: multiply by 1 million. No system can handle that.

Never use as labels: `user_id`, `order_id`, email, full URLs containing IDs (`/orders/12345` must be normalized to the route template `/orders/:id`), free-form error messages, timestamps. Symptoms of a cardinality explosion: Prometheus memory jumps after a deploy, dashboards get slow, the vendor bill spikes. Track series count per metric to catch it early.

Per-user or per-order detail belongs in **logs and traces**: they store each event as a record, so cost scales with traffic, not with combinations. A useful bridge is the **exemplar**: attach a sample `trace_id` to a histogram sample, so you can jump from a spike on the latency chart straight to a specific trace without making `trace_id` a label.
:::

:::vi
## 6. Log và sampling: giữ cái gì, bỏ cái gì

**Log** phải **có cấu trúc** (JSON) với các field chuẩn: `timestamp`, `level`, `service`, `trace_id`, `span_id`, `tenant_id`, `message`, và ngữ cảnh nghiệp vụ. Nền tảng ở bài [Logging](#/backend/junior/logging). Ở quy mô lớn:
- **Chi phí**: 2.000 request/giây, mỗi request 5 dòng log × 500 byte = 5 MB/giây ≈ **432 GB/ngày**. Giữ 30 ngày là gần 13 TB, chưa tính index. Vì vậy: chỉ log những gì có giá trị, tắt `DEBUG` ở production, sampling log của request thành công nhưng giữ 100% log lỗi, phân tầng lưu trữ (nóng vài ngày, lạnh rẻ hơn lâu hơn).
- **`trace_id` trong mọi dòng log** là cầu nối log với trace. Logger nên tự lấy nó từ context hiện tại (như code ở phần 3), không bắt developer truyền tay.
- **Không log dữ liệu nhạy cảm**: mật khẩu, token, số thẻ, dữ liệu cá nhân. Lọc ở tầng logger hoặc Collector.
- **Log sự kiện, không log luồng điều khiển**: "Payment declined, reason=insufficient_funds" có giá trị; "entering function X" thì không.

**Sampling trace** vì không thể lưu mọi trace ở traffic cao:
- **Head-based**: quyết định ngay khi request bắt đầu ở service đầu tiên (ví dụ giữ 5% theo `trace_id`), rồi ghi vào flags của `traceparent`. Các service sau dùng sampler **parent-based**: tôn trọng quyết định của cha, nên cả trace được giữ hoặc bỏ cùng nhau. Rẻ, nhưng quyết định trước khi biết request có lỗi hay chậm, nên 95% trace lỗi hiếm bị bỏ.
- **Tail-based**: Collector giữ tạm mọi span của một trace trong bộ nhớ, chờ một khoảng (ví dụ vài giây sau span cuối), rồi quyết định: giữ mọi trace có lỗi hoặc chậm hơn ngưỡng, lấy mẫu ít trace bình thường. Hữu ích hơn nhiều, nhưng tốn bộ nhớ và **mọi span của một trace phải tới cùng một instance Collector** (cần một tầng cân bằng theo `trace_id` phía trước).

Khi tính tỉ lệ lỗi hay độ trễ, luôn dùng **metric** (đếm 100% request), không đếm từ trace đã lấy mẫu, vì tail sampling cố tình giữ nhiều trace lỗi hơn, làm số liệu từ trace bị lệch.
:::
:::en
## 6. Logs and sampling: what to keep, what to drop

**Logs** must be **structured** (JSON) with standard fields: `timestamp`, `level`, `service`, `trace_id`, `span_id`, `tenant_id`, `message`, plus business context. Basics in [Logging](#/backend/junior/logging). At scale:
- **Cost**: 2,000 requests/s, 5 log lines per request × 500 bytes = 5 MB/s ≈ **432 GB/day**. Keeping 30 days is nearly 13 TB, before indexes. So: log only what's valuable, disable `DEBUG` in production, sample logs of successful requests but keep 100% of errors, and tier storage (hot for a few days, cheaper cold storage for longer).
- **`trace_id` in every log line** links logs to traces. The logger should take it from the current context (as in the section 3 code), not rely on developers passing it by hand.
- **Never log sensitive data**: passwords, tokens, card numbers, personal data. Filter in the logger or the Collector.
- **Log events, not control flow**: "Payment declined, reason=insufficient_funds" is valuable; "entering function X" isn't.

**Trace sampling**, because you can't keep every trace at high traffic:
- **Head-based**: decided when the request starts at the first service (e.g. keep 5% by `trace_id`), then recorded in the `traceparent` flags. Downstream services use a **parent-based** sampler that respects the parent's decision, so the whole trace is kept or dropped together. Cheap, but decided before knowing whether the request fails or is slow, so 95% of rare error traces are dropped.
- **Tail-based**: the Collector buffers all spans of a trace in memory, waits a while (e.g. a few seconds after the last span), then decides: keep every trace with an error or above a latency threshold, sample a few normal ones. Much more useful, but memory-hungry, and **all spans of a trace must reach the same Collector instance** (requiring a `trace_id`-aware load-balancing tier in front).

When computing error rates or latency, always use **metrics** (which count 100% of requests), not sampled traces, because tail sampling deliberately keeps more error traces, skewing trace-derived numbers.
:::

:::vi
## 7. SLI, SLO, error budget và alert theo burn rate

- **SLI (Service Level Indicator)**: chỉ số đo trải nghiệm user, ví dụ "tỉ lệ request checkout thành công và dưới 500ms".
- **SLO (Service Level Objective)**: mục tiêu cho SLI trong một cửa sổ, ví dụ 99,9% trong 30 ngày.
- **SLA**: cam kết hợp đồng với khách hàng (có phạt), thường lỏng hơn SLO nội bộ.
- **Error budget** = 100% − SLO. Với 99,9% trong 30 ngày: 0,1% × 30 × 24 × 60 ≈ **43 phút** được phép hỏng (hoặc 0,1% số request). Còn budget thì team được deploy nhanh, thử nghiệm; hết budget thì ưu tiên ổn định.

**Alert theo triệu chứng, không theo nguyên nhân.** "CPU 90%" có thể không ảnh hưởng ai. "Error budget đang cháy nhanh" thì luôn đáng xử lý.

**Burn rate** = tỉ lệ lỗi hiện tại / tỉ lệ lỗi cho phép. Với SLO 99,9%, tỉ lệ cho phép là 0,1%. Nếu đang lỗi 1,44%, burn rate là 14,4: cứ tiếp tục thế thì 30 ngày budget cạn sau 30/14,4 ≈ 2,1 ngày. Tính ngược: trong 1 giờ với burn rate 14,4, bạn tiêu 14,4 × (1 / 720 giờ) ≈ **2% budget tháng**. Bảng dưới cho thấy cùng một sự cố trông thế nào ở các mức:
:::
:::en
## 7. SLIs, SLOs, error budgets and burn-rate alerts

- **SLI (Service Level Indicator)**: a measure of user experience, e.g. "the fraction of checkout requests that succeed in under 500ms".
- **SLO (Service Level Objective)**: a target for the SLI over a window, e.g. 99.9% over 30 days.
- **SLA**: a contractual commitment with penalties, usually looser than the internal SLO.
- **Error budget** = 100% − SLO. For 99.9% over 30 days: 0.1% × 30 × 24 × 60 ≈ **43 minutes** of allowed failure (or 0.1% of requests). With budget left, teams ship fast and experiment; once it's spent, stability comes first.

**Alert on symptoms, not causes.** "CPU at 90%" may affect nobody. "The error budget is burning fast" is always worth acting on.

**Burn rate** = current error rate / allowed error rate. With a 99.9% SLO the allowed rate is 0.1%. At a 1.44% error rate, the burn rate is 14.4: if it continues, the 30-day budget is gone in 30/14.4 ≈ 2.1 days. Working backwards: one hour at burn rate 14.4 consumes 14.4 × (1 / 720 hours) ≈ **2% of the monthly budget**. The table shows what the same scale looks like at different levels:
:::

| Tỉ lệ lỗi / Error rate | Burn rate | Budget 30 ngày cạn sau / 30-day budget gone in | Hành động / Action |
|---|---|---|---|
| 0,1% / 0.1% | 1 | 30 ngày / 30 days | bình thường / normal |
| 0,6% / 0.6% | 6 | 5 ngày / 5 days | ticket, cửa sổ 6h / ticket, 6h window |
| 1,44% / 1.44% | 14,4 / 14.4 | khoảng 2 ngày / about 2 days | gọi on-call, cửa sổ 1h / page, 1h window |
| 10% | 100 | khoảng 7 giờ / about 7 hours | gọi on-call ngay / page immediately |

:::vi
Vì sao cần **hai cửa sổ** (ví dụ 1 giờ và 5 phút, như rule YAML bên dưới)? Cửa sổ dài một mình thì sau khi sự cố đã hết, tỉ lệ lỗi trung bình 1 giờ vẫn cao thêm cả giờ, alert không chịu tắt. Cửa sổ ngắn một mình thì một đợt lỗi 2 phút cũng gọi người dậy. Yêu cầu cả hai cùng vượt ngưỡng: alert bật khi sự cố đủ lớn và **vẫn đang diễn ra**, và tắt nhanh khi nó hết.

Nguyên tắc alert tốt: mỗi alert gọi người phải **cần hành động ngay** và có **runbook**. Những thứ không gấp thì thành ticket. Alert ồn ào khiến on-call quen tay bỏ qua, và một ngày bỏ qua đúng cái quan trọng.
:::
:::en
Why **two windows** (e.g. 1 hour and 5 minutes, as in the YAML rule below)? A long window alone keeps the 1-hour average high for up to an hour after the incident ends, so the alert won't clear. A short window alone pages someone for a 2-minute blip. Requiring both to exceed the threshold means the alert fires when the incident is big enough and **still ongoing**, and clears quickly once it's over.

Principles of good alerting: every paging alert must **need action now** and have a **runbook**. Non-urgent things become tickets. Noisy alerts train on-call to ignore them, and one day they ignore the important one.
:::

```yaml
groups:
  - name: checkout-slo
    rules:
      - alert: CheckoutErrorBudgetFastBurn
        # 99.9% SLO → budget 0.001; burn rate 14.4 over both 1h and 5m windows
        expr: |
          (
            sum(rate(http_requests_total{service="checkout",status=~"5.."}[1h]))
            / sum(rate(http_requests_total{service="checkout"}[1h]))
          ) > (14.4 * 0.001)
          and
          (
            sum(rate(http_requests_total{service="checkout",status=~"5.."}[5m]))
            / sum(rate(http_requests_total{service="checkout"}[5m]))
          ) > (14.4 * 0.001)
        labels:
          severity: page
        annotations:
          summary: "Checkout is burning its error budget fast"
          runbook: "https://runbooks.example.com/checkout-errors"
```

:::vi
## 8. Lỗi hay gặp

- **Đưa ID hoặc URL thô vào label metric**, làm nổ cardinality và chi phí.
- **Dùng trung bình** cho độ trễ thay vì histogram và percentile; bucket không có biên trùng ngưỡng SLO.
- **Tính percentile từng instance rồi lấy trung bình**, hoặc **sum counter rồi mới rate**.
- **Trace đứt** khi đi qua queue hoặc thread pool vì không propagate context.
- **Log không có `trace_id`**, nên không nối được với trace.
- **Tính tỉ lệ lỗi từ trace đã lấy mẫu** thay vì từ metric.
- **Alert theo mọi chỉ số nguyên nhân** (CPU, RAM) gây alert fatigue.
- **Không có SLO**, nên không có tiêu chí khách quan để quyết định "nên dừng tính năng để sửa độ ổn định chưa".
:::
:::en
## 8. Common mistakes

- **IDs or raw URLs as metric labels**, exploding cardinality and cost.
- **Averages** for latency instead of histograms and percentiles; no bucket boundary at the SLO threshold.
- **Averaging per-instance percentiles**, or **summing counters before rate**.
- **Broken traces** across queues or thread pools because context isn't propagated.
- **Logs without `trace_id`**, so they can't be joined with traces.
- **Computing error rates from sampled traces** instead of metrics.
- **Alerting on every cause metric** (CPU, RAM), causing alert fatigue.
- **No SLOs**, so there's no objective basis for "should we pause features to fix reliability?".
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. Phân biệt log, metric và trace. Khi nào dùng cái nào? / Distinguish logs, metrics and traces. When do you use each?</summary>

:::vi
Metric là số tổng hợp, chi phí tỉ lệ với số series chứ không với lưu lượng, dùng để alert và xem xu hướng: biết có vấn đề và từ lúc nào. Trace là cây span của một request qua nhiều service, cho biết thời gian nằm ở đâu: khoanh vùng vấn đề. Log là chi tiết sự kiện, chi phí tỉ lệ với lưu lượng: hiểu chính xác chuyện gì đã xảy ra. Quy trình điển hình là alert từ metric, mở trace mẫu của request lỗi hoặc chậm (qua exemplar hoặc tail sampling), rồi từ `trace_id` tìm log tương ứng.
:::
:::en
Metrics are aggregates whose cost scales with series count, not traffic, used for alerting and trends: knowing there's a problem and since when. A trace is a request's span tree across services, showing where the time went: narrowing the problem down. Logs are event detail whose cost scales with traffic: understanding exactly what happened. The typical flow: alert from metrics, open a sample trace of a failing or slow request (via exemplars or tail sampling), then use its `trace_id` to find the matching logs.
:::

</details>

<details>
<summary>Q2. Giải thích cách trace context đi từ service này sang service khác. / Explain how trace context travels from one service to another.</summary>

:::vi
Trong một process, SDK giữ span đang hoạt động trong context gắn với luồng thực thi, như `AsyncLocalStorage` ở Node, nên span mới tự nhận nó làm cha. Khi gọi ra ngoài, instrumentation tạo span client và inject header `traceparent` gồm version, trace-id, parent-id là span id của span client, và flags lấy mẫu. Service nhận extract header, tạo span server với cùng trace-id và cha là span client đó. Mỗi service tự export span của mình; backend gom theo trace-id và dựng cây theo parent id. Nếu một chặng không truyền header, chẳng hạn qua Kafka mà không đặt header vào message, trace đứt làm hai.
:::
:::en
Within a process, the SDK keeps the active span in a context tied to the execution flow, like `AsyncLocalStorage` in Node, so new spans pick it as their parent. On an outgoing call, instrumentation creates a client span and injects a `traceparent` header with the version, trace-id, a parent-id equal to the client span's id, and sampling flags. The receiving service extracts it and creates a server span with the same trace-id whose parent is that client span. Each service exports its own spans; the backend groups them by trace-id and builds the tree from parent ids. If one hop doesn't forward the header, say through Kafka without putting it in message headers, the trace splits in two.
:::

</details>

<details>
<summary>Q3. p99 tăng gấp đôi sau deploy nhưng trung bình không đổi. Bạn điều tra thế nào? / p99 doubled after a deploy but the average didn't change. How do you investigate?</summary>

:::vi
Trung bình không đổi nghĩa là chỉ một nhóm nhỏ request bị chậm. Tôi chia p99 theo route, instance, version để xem tập trung ở đâu, nhớ là gộp bucket histogram trước rồi mới tính percentile. Sau đó lấy trace của các request chậm, qua exemplar trên biểu đồ hoặc tail sampling, và đi theo critical path xem span nào dài ra: query mới thiếu index, lời gọi thêm tới service khác, hay khoảng trống giữa các span do GC hoặc chờ pool. So sánh với trace cùng route trước deploy. Nếu ảnh hưởng SLO thì rollback trước, điều tra sau.
:::
:::en
An unchanged average means only a small group of requests got slower. I'd break p99 down by route, instance and version to see where it concentrates, remembering to sum histogram buckets before computing the percentile. Then grab traces of slow requests, via exemplars on the chart or tail sampling, and follow the critical path to see which span grew: a new query missing an index, an extra call to another service, or gaps between spans from GC or pool waits. Compare with traces of the same route before the deploy. If it threatens the SLO, roll back first and investigate after.
:::

</details>

<details>
<summary>Q4. Vì sao không nên đưa user_id vào label của Prometheus? / Why shouldn't user_id be a Prometheus label?</summary>

:::vi
Mỗi tổ hợp label là một time series riêng, giữ trong bộ nhớ cùng index; số series là tích số giá trị của các label, nhân thêm số bucket nếu là histogram. Một metric độ trễ vốn đã vài trăm nghìn series, nhân thêm một triệu user là không hệ nào chịu nổi: bộ nhớ tăng vọt, query chậm, có thể sập. Metric dành cho chiều có số giá trị giới hạn như route template, status, region. Phân tích theo từng user thì dùng log có cấu trúc hoặc attribute trên span, vốn có chi phí tỉ lệ với lưu lượng; muốn nối từ biểu đồ sang request cụ thể thì dùng exemplar.
:::
:::en
Each label combination is a separate time series held in memory with an index; the series count is the product of each label's distinct values, times the bucket count for histograms. A latency metric is already hundreds of thousands of series; multiplying by a million users is beyond any system: memory spikes, queries crawl, it may crash. Metrics are for bounded dimensions like route template, status, region. Per-user analysis belongs in structured logs or span attributes, whose cost scales with traffic; to jump from a chart to a specific request, use exemplars.
:::

</details>

<details>
<summary>Q5. Thiết kế alert cho một service có SLO 99,9%. / Design alerting for a service with a 99.9% SLO.</summary>

:::vi
Error budget là 0,1%, khoảng 43 phút mỗi 30 ngày. Tôi alert theo burn rate nhiều cửa sổ: burn rate 14,4, tức tiêu khoảng 2% budget trong 1 giờ, trên cửa sổ 1 giờ và xác nhận bằng cửa sổ 5 phút thì gọi on-call; burn rate khoảng 6 trên cửa sổ 6 giờ thì tạo ticket. Cửa sổ ngắn giúp alert tự tắt nhanh khi sự cố hết, cửa sổ dài lọc các đợt lỗi ngắn. Mỗi alert có runbook. Chỉ số nguyên nhân như CPU chỉ để trên dashboard, trừ những thứ chắc chắn dẫn tới sự cố như disk sắp đầy.
:::
:::en
The error budget is 0.1%, about 43 minutes per 30 days. I'd alert on multi-window burn rate: burn rate 14.4, about 2% of the budget in an hour, over a 1-hour window confirmed by a 5-minute window pages on-call; burn rate around 6 over a 6-hour window opens a ticket. The short window lets alerts clear quickly when the incident ends; the long window filters out short blips. Every alert has a runbook. Cause metrics like CPU stay on dashboards, except things that will certainly cause an incident, like a disk about to fill.
:::

</details>

<details>
<summary>Q6. Trace bị đứt khi đi qua Kafka. Vì sao và sửa thế nào? / Traces break when crossing Kafka. Why, and how do you fix it?</summary>

:::vi
Trace context được truyền qua HTTP header nhờ instrumentation, nhưng khi publish message thì context không tự đi theo nếu client Kafka chưa được instrument. Cách sửa: producer inject `traceparent` vào header của message, OTel có propagator làm việc này và có instrumentation cho một số client Kafka; consumer extract header và tạo span con, hoặc span có link tới span của producer. Với xử lý theo lô, dùng span link vì một span xử lý nhiều message thuộc nhiều trace khác nhau.
:::
:::en
Trace context crosses HTTP via instrumentation, but publishing a message doesn't carry it unless the Kafka client is instrumented. The fix: the producer injects `traceparent` into the message headers; OTel has propagators for this and instrumentation for some Kafka clients. The consumer extracts it and creates a child span, or a span linked to the producer's span. For batch processing, use span links, since one span handles many messages belonging to different traces.
:::

</details>

:::vi
## 10. Tóm tắt

- Monitoring biết có lỗi; observability giúp hiểu vì sao, nhờ liên kết metric, trace và log.
- Trace là cây span: context giữ trong process (AsyncLocalStorage, ThreadLocal) và truyền giữa process qua `traceparent`; mỗi service tự export, backend dựng cây theo parent id.
- OTel: SDK gom span theo lô có giới hạn, gửi OTLP tới Collector; Collector lọc, gắn thông tin và tail sampling trước khi gửi backend.
- Metric rẻ vì chi phí theo số series: rate trước rồi sum; histogram là counter tích lũy theo bucket, percentile là nội suy, gộp bucket trước rồi tính.
- Cardinality = tích số giá trị label; ID thuộc về log, trace và exemplar.
- SLO và error budget biến độ tin cậy thành con số; alert theo burn rate hai cửa sổ, mỗi alert có runbook.
:::
:::en
## 10. Summary

- Monitoring knows something is wrong; observability explains why, by linking metrics, traces and logs.
- A trace is a span tree: context is held in-process (AsyncLocalStorage, ThreadLocal) and passed between processes via `traceparent`; each service exports its own spans and the backend builds the tree from parent ids.
- OTel: the SDK batches spans in a bounded queue and sends OTLP to a Collector, which filters, enriches and tail-samples before forwarding to backends.
- Metrics are cheap because cost follows series count: rate first, then sum; histograms are cumulative bucket counters, percentiles are interpolated, sum buckets first.
- Cardinality = the product of label values; IDs belong in logs, traces and exemplars.
- SLOs and error budgets turn reliability into numbers; alert on two-window burn rate, every alert with a runbook.
:::
