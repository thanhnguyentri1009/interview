---
title_vi: "Microservices: giao tiếp, service discovery"
title_en: "Microservices: communication, service discovery"
summary_vi: Microservices giải quyết bài toán tổ chức nhiều team hơn là bài toán kỹ thuật, và đổi lại bằng mạng không tin cậy. Bài này đi qua ranh giới service, đường đi thật của một lời gọi giữa hai service trong Kubernetes, cách registry và health check giữ danh sách instance đúng, ngân sách timeout và retry, cascading failure diễn ra thế nào, và giao tiếp bất đồng bộ với consumer idempotent.
summary_en: Microservices solve an organizational problem more than a technical one, and pay for it with an unreliable network. This covers service boundaries, the actual path of a call between two services in Kubernetes, how registries and health checks keep the instance list correct, timeout and retry budgets, how cascading failure unfolds, and asynchronous communication with idempotent consumers.
tags: microservices, architecture, service-discovery, grpc, kafka, interview
---

:::vi
## 1. Vấn đề: vì sao (và khi nào) tách service?

Một monolith có 5 developer chạy rất tốt. Khi có 80 developer cùng sửa một codebase, mọi thứ chậm lại: một lần deploy gom thay đổi của 10 team, một lỗi ở module báo cáo làm sập luồng thanh toán, build và test mất cả giờ, và không ai dám nâng cấp framework.

**Microservices** chia hệ thống thành các service nhỏ, mỗi service:
- sở hữu một **năng lực nghiệp vụ** (đặt hàng, thanh toán, tồn kho),
- có **database riêng** mà service khác không truy cập trực tiếp,
- được **deploy độc lập**, do một team sở hữu.

Lợi ích thật sự là **độc lập**: team tự deploy, tự chọn nhịp phát hành, scale riêng phần nóng, cô lập lỗi. Cái giá là mọi lời gọi hàm trước đây giờ thành lời gọi qua mạng. Một lời gọi hàm trong process mất cỡ nano giây và gần như không bao giờ "thất bại một nửa". Một lời gọi qua mạng mất từ dưới một mili-giây đến vô hạn, và có thể kết thúc ở ba trạng thái: thành công, thất bại, hoặc **không biết** (timeout: B có thể đã xử lý xong, chỉ là câu trả lời không về). Trạng thái thứ ba là gốc rễ của hầu hết độ khó trong bài này.

Câu trả lời senior: **không bắt đầu bằng microservices**. Bắt đầu bằng một modular monolith có ranh giới module rõ ràng; tách service khi có lý do cụ thể (team bị chặn nhau, nhu cầu scale khác hẳn, yêu cầu cô lập bảo mật). Lộ trình tách chi tiết ở bài [Tách monolith thành microservices](#/backend/lead/monolith-to-microservices).
:::
:::en
## 1. The problem: why (and when) split into services?

A monolith with 5 developers works great. With 80 developers editing one codebase, everything slows down: one deploy bundles changes from 10 teams, a bug in the reporting module takes down checkout, build and test take an hour, and nobody dares upgrade the framework.

**Microservices** split the system into small services, each of which:
- owns a **business capability** (ordering, payments, inventory),
- has its **own database** that other services don't access directly,
- is **deployed independently**, owned by one team.

The real benefit is **independence**: teams deploy on their own, pick their release cadence, scale hot spots separately, and isolate failures. The cost is that every former function call becomes a network call. An in-process call takes nanoseconds and almost never "half fails". A network call takes anywhere from under a millisecond to forever, and can end in three states: success, failure, or **unknown** (a timeout: B may have finished the work; the answer just didn't come back). That third state is the root of most of the difficulty in this article.

The senior answer: **don't start with microservices**. Start with a modular monolith with clear module boundaries; split services when there's a concrete reason (teams blocking each other, very different scaling needs, security isolation). The detailed migration path is in [Breaking a monolith into microservices](#/backend/lead/monolith-to-microservices).
:::

:::vi
## 2. Ranh giới service

Cắt sai ranh giới là lỗi đắt nhất, vì sửa lại nghĩa là di chuyển dữ liệu giữa các database. Nguyên tắc:

- **Cắt theo nghiệp vụ (bounded context trong DDD)**, không cắt theo tầng kỹ thuật. "User service, Order service" hợp lý; "Database service, Validation service" là sai.
- **High cohesion, low coupling**: những thứ thay đổi cùng nhau nằm cùng service. Nếu mỗi tính năng mới đều phải sửa và deploy đồng thời 3 service, ranh giới đang sai, bạn có một **distributed monolith**: mọi nhược điểm của cả hai mô hình.
- **Database per service**: service khác muốn dữ liệu phải gọi API hoặc nghe event. Chia sẻ database là cách nhanh nhất để mất tính độc lập, vì schema trở thành hợp đồng ngầm: một lần đổi tên cột làm vỡ service khác mà team sở hữu không hề biết.

Dấu hiệu distributed monolith: phải deploy theo thứ tự cố định, một request đi qua chuỗi 6 service gọi đồng bộ, các service dùng chung một thư viện model và phải nâng cấp cùng lúc.
:::
:::en
## 2. Service boundaries

Cutting boundaries wrong is the most expensive mistake, because fixing it means moving data between databases. Principles:

- **Cut by business capability (a DDD bounded context)**, not by technical layer. "User service, Order service" makes sense; "Database service, Validation service" doesn't.
- **High cohesion, low coupling**: things that change together live together. If every new feature requires changing and deploying 3 services at once, the boundaries are wrong and you have a **distributed monolith**: the downsides of both models.
- **Database per service**: other services get data through an API or events. Sharing a database is the fastest way to lose independence, because the schema becomes an implicit contract: renaming one column breaks another service without its owner ever knowing.

Signs of a distributed monolith: deploys must happen in a fixed order, a request flows through a chain of 6 synchronous calls, services share a model library and must upgrade together.
:::

:::vi
## 3. Đường đi thật của một lời gọi giữa hai service

Order service gọi `http://payments/charge` trong Kubernetes. Trông như một dòng code, nhưng bên dưới có khoảng chục bước:

1. **Phân giải tên.** Thư viện HTTP hỏi DNS tên `payments`. File `/etc/resolv.conf` của pod có danh sách search domain, nên resolver thử `payments.<namespace>.svc.cluster.local` và hỏi **CoreDNS** (DNS nội bộ của cluster).
2. **CoreDNS trả về ClusterIP**, một IP ảo ổn định của Service, ví dụ `10.96.12.34`. IP này không gắn với máy nào; nó chỉ tồn tại như một quy tắc chuyển tiếp.
3. **Mở kết nối TCP tới ClusterIP.** Gói tin rời container và đi qua các quy tắc mà **kube-proxy** đã cài trên node (iptables hoặc IPVS, tùy cấu hình). Quy tắc này **DNAT**: đổi địa chỉ đích từ ClusterIP thành IP của một pod cụ thể, ví dụ `10.244.3.7:8080`, chọn gần như ngẫu nhiên trong các pod đang `ready`.
4. **Danh sách pod đó lấy từ đâu?** Control plane theo dõi các pod khớp `selector` của Service, và chỉ đưa vào **EndpointSlice** những pod có readiness probe đang đạt. kube-proxy trên mọi node nghe thay đổi của EndpointSlice và cập nhật quy tắc.
5. **Gói tin tới pod đích** (có thể ở node khác, qua mạng overlay của CNI). TCP handshake hoàn tất; nếu dùng mTLS qua service mesh thì còn thêm TLS handshake giữa hai sidecar.
6. **Payments xử lý** và trả response theo đường ngược lại.

Ba hệ quả quan trọng rút ra từ trình tự này:
- **Load balancing xảy ra lúc mở kết nối, không phải mỗi request.** Ở bước 3, việc chọn pod chỉ diễn ra khi tạo kết nối TCP mới. Với HTTP/1.1 keep-alive hoặc gRPC trên HTTP/2 (một kết nối dùng cho hàng nghìn request), mọi request đi tới cùng một pod. Thêm pod mới khi scale cũng không nhận tải cho tới khi client mở kết nối mới. Giải pháp: load balancing phía client (headless Service trả về IP từng pod, client tự chia request), service mesh cân bằng ở tầng L7, hoặc giới hạn tuổi kết nối.
- **DNS bị cache.** Nếu client (hoặc runtime như JVM) cache kết quả DNS lâu, nó có thể giữ địa chỉ cũ. Với ClusterIP thì ít vấn đề vì IP ổn định, nhưng với headless Service (IP từng pod) thì cache dài nghĩa là gọi vào pod đã chết.
- **Readiness quyết định ai nhận traffic.** Pod đang khởi động (chưa nạp xong cache, chưa kết nối DB) mà báo ready sớm thì nhận request và trả lỗi.

Sơ đồ dưới đây vẽ các bước trên theo thời gian.
:::
:::en
## 3. The actual path of a call between two services

Order service calls `http://payments/charge` in Kubernetes. It looks like one line of code, but underneath there are about a dozen steps:

1. **Name resolution.** The HTTP library asks DNS for `payments`. The pod's `/etc/resolv.conf` lists search domains, so the resolver tries `payments.<namespace>.svc.cluster.local` and asks **CoreDNS** (the cluster's internal DNS).
2. **CoreDNS returns the ClusterIP**, a stable virtual IP for the Service, e.g. `10.96.12.34`. This IP isn't bound to any machine; it exists only as a forwarding rule.
3. **Open a TCP connection to the ClusterIP.** The packet leaves the container and passes through rules **kube-proxy** has installed on the node (iptables or IPVS, depending on configuration). The rule **DNATs** it: rewrites the destination from the ClusterIP to a specific pod's IP, e.g. `10.244.3.7:8080`, chosen roughly at random among `ready` pods.
4. **Where does that pod list come from?** The control plane watches pods matching the Service's `selector` and only puts pods whose readiness probe is passing into the **EndpointSlice**. kube-proxy on every node watches EndpointSlice changes and updates its rules.
5. **The packet reaches the target pod** (possibly on another node, via the CNI overlay network). The TCP handshake completes; with mTLS through a service mesh there's also a TLS handshake between the two sidecars.
6. **Payments processes it** and the response travels back the same way.

Three important consequences of this sequence:
- **Load balancing happens when a connection opens, not per request.** In step 3 the pod is chosen only when a new TCP connection is created. With HTTP/1.1 keep-alive or gRPC over HTTP/2 (one connection for thousands of requests), every request goes to the same pod. New pods added by scaling get no load until clients open new connections. Fixes: client-side load balancing (a headless Service returns individual pod IPs and the client spreads requests), a service mesh balancing at L7, or capping connection age.
- **DNS gets cached.** If a client (or a runtime like the JVM) caches DNS results for a long time it can hold stale addresses. With a ClusterIP that's rarely a problem since the IP is stable, but with a headless Service (per-pod IPs) a long cache means calling dead pods.
- **Readiness decides who gets traffic.** A starting pod (cache not warmed, DB not connected) that reports ready too early receives requests and returns errors.

The diagram below lays out these steps over time.
:::

```mermaid
sequenceDiagram
    participant O as Order pod
    participant D as CoreDNS
    participant K as kube-proxy rules on node
    participant P as Payments pod 10.244.3.7
    participant CP as Control plane
    CP-->>K: EndpointSlice lists ready pods
    O->>D: resolve payments
    D-->>O: ClusterIP 10.96.12.34
    O->>K: TCP SYN to 10.96.12.34 port 80
    K->>P: DNAT to 10.244.3.7 port 8080
    P-->>O: SYN-ACK, connection open
    O->>P: POST /charge
    P-->>O: 200 OK
    O->>P: next request reuses same connection, same pod
```

:::vi
## 4. Service discovery: registry, health check và vòng đời instance

Phần 3 là một hiện thực cụ thể của **service discovery**. Tổng quát, discovery gồm hai phần: **registry** (danh sách instance đang sống của mỗi service) và cơ chế để client tra cứu. Có ba kiểu:

- **Client-side discovery**: client hỏi registry (Consul, Eureka) lấy danh sách instance, cache lại, rồi tự chọn instance cho từng request (tự load balance, có thể theo round-robin hoặc theo số request đang chờ). Ít bước nhảy, cân bằng theo request; nhưng mỗi ngôn ngữ cần thư viện client.
- **Server-side discovery**: client gọi một địa chỉ cố định (load balancer hoặc proxy), proxy tra registry và chuyển tiếp. Client đơn giản; thêm một bước nhảy.
- **DNS-based**: như Kubernetes ở phần 3. Có sẵn, không cần thư viện, nhưng chịu các giới hạn của DNS và của cân bằng theo kết nối.

Registry chỉ đáng tin khi nó **biết instance nào đã chết**. Vòng đời của một instance trong registry:

1. **Đăng ký**: instance khởi động xong, tự đăng ký (Consul, Eureka) hoặc được platform phát hiện (Kubernetes thấy pod mới).
2. **Kiểm tra sức khỏe**: registry gọi health endpoint định kỳ, hoặc instance gửi heartbeat. Chỉ instance đạt mới được trả cho client.
3. **Phát hiện hỏng**: vài lần kiểm tra thất bại liên tiếp (hoặc heartbeat quá hạn) thì instance bị đánh dấu không khỏe và rút khỏi danh sách. Ngưỡng này là đánh đổi: quá nhạy thì một đợt GC dài cũng bị rút; quá chậm thì client gọi vào instance chết lâu hơn.
4. **Hủy đăng ký**: khi tắt có chủ đích, instance phải tự rút trước khi dừng nhận request.

**Bẫy lúc tắt pod trong Kubernetes.** Khi pod bị xóa (deploy bản mới, scale down), hai việc xảy ra **song song**: kubelet gửi SIGTERM cho container, và control plane rút pod khỏi EndpointSlice rồi kube-proxy trên các node cập nhật quy tắc. Việc thứ hai cần thời gian để lan tới mọi node. Nếu app thoát ngay khi nhận SIGTERM, trong khoảng thời gian đó các node khác vẫn DNAT kết nối mới vào pod đã chết, gây lỗi kết nối rải rác mỗi lần deploy. Cách xử lý: một `preStop` hook chờ vài giây, rồi app ngừng nhận kết nối mới, hoàn tất các request đang dở, và mới thoát.
:::
:::en
## 4. Service discovery: registries, health checks and the instance lifecycle

Section 3 is one concrete implementation of **service discovery**. In general, discovery has two parts: a **registry** (the list of live instances per service) and a way for clients to look it up. There are three styles:

- **Client-side discovery**: the client asks a registry (Consul, Eureka) for the instance list, caches it, and picks an instance per request itself (its own load balancing, round-robin or least outstanding requests). Fewer hops and per-request balancing; but every language needs a client library.
- **Server-side discovery**: the client calls a fixed address (a load balancer or proxy) that consults the registry and forwards. Simple clients; one more hop.
- **DNS-based**: like Kubernetes in section 3. Built in, no library, but subject to DNS limitations and connection-level balancing.

A registry is only trustworthy if it **knows which instances are dead**. An instance's lifecycle in the registry:

1. **Register**: once started, the instance registers itself (Consul, Eureka) or the platform discovers it (Kubernetes sees a new pod).
2. **Health checking**: the registry calls a health endpoint periodically, or the instance sends heartbeats. Only passing instances are returned to clients.
3. **Failure detection**: several consecutive failed checks (or an overdue heartbeat) mark the instance unhealthy and remove it from the list. The threshold is a trade-off: too sensitive and a long GC pause gets an instance pulled; too slow and clients keep calling a dead instance longer.
4. **Deregister**: on a deliberate shutdown, the instance must remove itself before it stops accepting requests.

**The pod shutdown trap in Kubernetes.** When a pod is deleted (a new deploy, a scale-down), two things happen **in parallel**: the kubelet sends SIGTERM to the container, and the control plane removes the pod from the EndpointSlice, after which kube-proxy on each node updates its rules. The second takes time to reach every node. If the app exits as soon as it gets SIGTERM, other nodes keep DNATing new connections to the dead pod during that window, causing scattered connection errors on every deploy. The fix: a `preStop` hook that waits a few seconds, then the app stops accepting new connections, finishes in-flight requests, and only then exits.
:::

:::vi
Sơ đồ trạng thái dưới đây là vòng đời một pod nhìn từ góc độ "có nhận traffic hay không".
:::
:::en
The state diagram below shows a pod's lifecycle from the point of view of "does it receive traffic".
:::

```mermaid
stateDiagram-v2
    [*] --> Starting: container started
    Starting --> Ready: readiness probe passes
    Ready --> NotReady: readiness fails, removed from EndpointSlice
    NotReady --> Ready: probe passes again
    Ready --> Terminating: pod deleted
    Terminating --> Draining: preStop sleep while endpoints propagate
    Draining --> [*]: in-flight requests done, process exits
    Ready --> Restarting: liveness fails
    Restarting --> Starting
```

```yaml
apiVersion: v1
kind: Service       # stable DNS name; readiness decides who receives traffic
metadata:
  name: payments
spec:
  selector:
    app: payments
  ports:
    - port: 80
      targetPort: 8080
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payments
spec:
  replicas: 3
  selector:
    matchLabels: { app: payments }
  template:
    metadata:
      labels: { app: payments }
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: app
          image: registry.example.com/payments:1.4.2
          ports: [{ containerPort: 8080 }]
          readinessProbe:          # not ready → removed from the Service endpoints
            httpGet: { path: /ready, port: 8080 }
            periodSeconds: 5
          livenessProbe:           # failing → container restarted; keep it cheap, no DB calls
            httpGet: { path: /live, port: 8080 }
            periodSeconds: 10
          lifecycle:
            preStop:               # give endpoint removal time to propagate before SIGTERM
              exec: { command: ["sleep", "5"] }
```

:::vi
Một lưu ý về probe: liveness chỉ nên kiểm tra "process còn chạy được không", không gọi DB. Nếu liveness gọi DB và DB chậm, Kubernetes sẽ restart **mọi** pod cùng lúc, biến sự cố DB thành sự cố toàn service. Readiness có thể kiểm tra phụ thuộc thiết yếu, nhưng cũng cẩn thận: mọi pod cùng not-ready nghĩa là Service không còn endpoint nào.
:::
:::en
A note on probes: liveness should only check "can the process still run", without calling the DB. If liveness calls the DB and the DB is slow, Kubernetes restarts **every** pod at once, turning a DB incident into a whole-service outage. Readiness may check essential dependencies, but carefully: all pods going not-ready means the Service has no endpoints at all.
:::

:::vi
## 5. Giao tiếp đồng bộ: REST, gRPC và cái giá của chuỗi gọi

Giao tiếp **đồng bộ** (request/response): A gọi B và chờ kết quả. Dễ hiểu, dễ debug, phù hợp khi A **cần câu trả lời ngay** để trả lời người dùng.

- **REST/JSON**: phổ biến, dễ dùng từ mọi ngôn ngữ, debug bằng curl.
- **gRPC**: HTTP/2 và Protocol Buffers, hợp đồng chặt bằng file `.proto`, sinh code client, hỗ trợ streaming và truyền deadline sang service sau. Thường dùng nội bộ. So sánh chi tiết ở [REST vs GraphQL vs gRPC](#/backend/middle/api-styles).

Vấn đề cốt lõi là **temporal coupling**: A chỉ sống khi B sống. Độ sẵn sàng của chuỗi gọi đồng bộ là **tích** độ sẵn sàng các mắt xích. Mỗi service đạt 99,9% và một request đi qua 5 service: 0,999^5 ≈ 0,995. Downtime cho phép mỗi tháng (30 ngày) tăng từ khoảng 43 phút lên khoảng 3,6 giờ. Độ trễ cũng cộng dồn, và độ trễ đuôi tệ hơn nữa: nếu một request gọi song song tới 10 service và mỗi service có 1% request chậm, thì xác suất request đó gặp ít nhất một lời gọi chậm là 1 − 0,99^10 ≈ 9,6%.

**Ngân sách timeout (deadline).** Timeout phải giảm dần theo chiều sâu. Gateway cho cả request 2 giây; nếu Order service cũng chờ Payments 2 giây thì khi Payments chậm, gateway đã bỏ cuộc trong khi Order vẫn chờ, tốn tài nguyên cho một câu trả lời không ai nhận. Cách đúng là truyền **deadline** (thời điểm hết hạn tuyệt đối) theo request, mỗi tầng chỉ dùng phần còn lại:
:::
:::en
## 5. Synchronous communication: REST, gRPC and the cost of call chains

**Synchronous** communication (request/response): A calls B and waits. Easy to understand and debug; fits when A **needs the answer right now** to respond to the user.

- **REST/JSON**: ubiquitous, usable from any language, debuggable with curl.
- **gRPC**: HTTP/2 and Protocol Buffers, strict contracts via `.proto` files, generated clients, streaming, and deadline propagation to downstream services. Common internally. Detailed comparison in [REST vs GraphQL vs gRPC](#/backend/middle/api-styles).

The core issue is **temporal coupling**: A is only up when B is up. The availability of a synchronous chain is the **product** of its links. Each service at 99.9% and a request crossing 5 services: 0.999^5 ≈ 0.995. Allowed downtime per 30-day month grows from about 43 minutes to about 3.6 hours. Latency adds up too, and tail latency is worse still: if a request fans out to 10 services in parallel and each has 1% slow requests, the chance that request hits at least one slow call is 1 − 0.99^10 ≈ 9.6%.

**Timeout budgets (deadlines).** Timeouts must shrink with depth. The gateway gives the whole request 2 seconds; if Order service also waits 2 seconds for Payments, then when Payments is slow the gateway has already given up while Order keeps waiting, spending resources on an answer nobody will receive. The right way is to propagate a **deadline** (an absolute expiry time) with the request, each hop using only what's left:
:::

| Tầng / Hop | Thời gian đã dùng / Elapsed | Còn lại / Remaining | Hành động / Action |
|---|---|---|---|
| Gateway nhận request / receives | 0 ms | 2000 ms | deadline = now + 2000 |
| Order service | 150 ms | 1850 ms | gọi Inventory với 1850 / call Inventory with 1850 |
| Inventory trả về / returns | 400 ms | 1600 ms | |
| Order gọi Payments / calls Payments | 420 ms | 1580 ms | Payments chậm / Payments is slow |
| Hết hạn / Deadline hit | 2000 ms | 0 | mọi tầng cùng hủy, giải phóng tài nguyên / all hops cancel together |

:::vi
**Retry nhân lên theo tầng.** Giả sử ba tầng A → B → C, mỗi tầng retry 3 lần (tổng 4 lần thử) khi tầng dưới lỗi. Khi C chết, một request gốc tạo ra 4 lần gọi B, mỗi lần B gọi C 4 lần, tức **16 lần gọi C**; thêm một tầng nữa là 64. Đúng lúc C đang quá tải, nó nhận lưu lượng gấp hàng chục lần: retry biến sự cố nhỏ thành sự cố lớn (retry storm). Quy tắc: chỉ retry ở **một** tầng (thường là tầng gần client nhất hoặc gần lỗi nhất), có backoff với jitter, có **retry budget** (ví dụ retry không quá 10% tổng số request), và chỉ retry thao tác idempotent. Chi tiết về circuit breaker và bulkhead ở [Resilience](#/backend/senior/resilience).
:::
:::en
**Retries multiply across layers.** Say three layers A → B → C, each retrying 3 times (4 attempts total) when the layer below fails. When C dies, one original request makes 4 calls to B, each of which calls C 4 times: **16 calls to C**; one more layer makes it 64. Right when C is overloaded, it receives tens of times the traffic: retries turn a small incident into a big one (a retry storm). Rules: retry at only **one** layer (usually closest to the client or closest to the failure), with backoff and jitter, under a **retry budget** (e.g. retries at most 10% of total requests), and only for idempotent operations. Circuit breakers and bulkheads are covered in [Resilience](#/backend/senior/resilience).
:::

:::vi
## 6. Cascading failure diễn ra thế nào

Hãy theo dõi cách một service chậm (không chết) kéo sập cả hệ thống. Order service có pool 200 worker (thread hoặc connection tới Payments), nhận 100 request/giây, bình thường Payments trả lời trong 50ms.

1. **Bình thường**: mỗi giây 100 request, mỗi request giữ worker 50ms, nên trung bình chỉ khoảng 5 worker bận (định luật Little: số đang xử lý = tốc độ đến × thời gian xử lý).
2. **Payments chậm lại 5 giây** (DB của nó bị khóa). Bây giờ số worker cần = 100 × 5 = 500, vượt pool 200.
3. **Sau khoảng 2 giây**, cả 200 worker đều đang chờ Payments. Request mới tới Order phải xếp hàng hoặc bị từ chối, **kể cả những request không liên quan tới Payments** (xem danh sách đơn, xem chi tiết).
4. **Health check của Order** cũng phải chờ worker, nên timeout. Readiness thất bại, pod bị rút khỏi Service; tải dồn sang các pod còn lại, chúng cạn worker nhanh hơn.
5. **Các service gọi Order** (gateway, Cart) giờ cũng chờ Order, và cạn worker theo cùng cơ chế. Sự cố lan ngược lên.
6. **Retry** ở các tầng trên làm tải tăng thêm đúng lúc hệ thống yếu nhất.

Điểm mấu chốt: **service chậm nguy hiểm hơn service chết**. Service chết trả lỗi ngay (connection refused), worker được giải phóng ngay. Service chậm giữ worker. Các cơ chế chặn chuỗi trên: timeout ngắn theo deadline (bước 2 chỉ giữ worker tối đa vài trăm mili-giây), **bulkhead** (giới hạn riêng số worker được dùng cho Payments, ví dụ 50, để phần còn lại vẫn phục vụ các tính năng khác), **circuit breaker** (lỗi vượt ngưỡng thì ngừng gọi Payments một lúc, trả lỗi hoặc fallback ngay), và **load shedding** (từ chối sớm khi hàng đợi quá dài).
:::
:::en
## 6. How cascading failure unfolds

Let's follow how one slow (not dead) service brings down the whole system. Order service has a pool of 200 workers (threads, or connections to Payments), receives 100 requests/second, and Payments normally answers in 50ms.

1. **Normal**: 100 requests per second, each holding a worker for 50ms, so on average only about 5 workers are busy (Little's law: in-flight = arrival rate × time in system).
2. **Payments slows to 5 seconds** (its DB is locked). Now the workers needed = 100 × 5 = 500, exceeding the pool of 200.
3. **After about 2 seconds**, all 200 workers are waiting on Payments. New requests to Order must queue or be rejected, **even those unrelated to Payments** (listing orders, viewing details).
4. **Order's health check** also has to wait for a worker, so it times out. Readiness fails and pods are pulled from the Service; load shifts to the remaining pods, which run out of workers faster.
5. **Services calling Order** (the gateway, Cart) now wait on Order and run out of workers by the same mechanism. The failure propagates upstream.
6. **Retries** at upper layers add load exactly when the system is weakest.

The key insight: **a slow service is more dangerous than a dead one**. A dead service fails immediately (connection refused), releasing the worker at once. A slow service holds workers. The mechanisms that break this chain: short deadline-based timeouts (step 2 then holds a worker for at most a few hundred milliseconds), **bulkheads** (a separate cap on workers used for Payments, say 50, so the rest still serve other features), **circuit breakers** (above an error threshold, stop calling Payments for a while and fail or fall back immediately), and **load shedding** (reject early when the queue is too long).
:::

```mermaid
flowchart TD
    A["Payments DB locked, latency 50ms to 5s"] --> B["Order workers held 100x longer"]
    B --> C["Order pool of 200 exhausted in about 2s"]
    C --> D["Unrelated Order endpoints queue or fail"]
    C --> E["Order health checks time out"]
    E --> F["Pods removed, load shifts to fewer pods"]
    F --> C
    D --> G["Gateway and Cart wait on Order"]
    G --> H["Upstream pools exhausted"]
    H --> I["Retries add more load"]
    I --> C
```

:::vi
## 7. Giao tiếp bất đồng bộ: event, message và giao nhận "ít nhất một lần"

Giao tiếp **bất đồng bộ**: service phát message vào broker (Kafka, RabbitMQ, SQS) và không chờ. Hai kiểu:

- **Command** ("hãy gửi email này"): gửi tới một người nhận cụ thể, thường qua queue.
- **Event** ("đơn hàng #123 đã được đặt"): thông báo một sự thật đã xảy ra; ai quan tâm thì subscribe. Người phát không biết ai nghe.

Ưu điểm: consumer có thể tạm chết mà producer vẫn chạy (message chờ trong broker); thêm consumer mới không cần sửa producer; broker hấp thụ đột biến tải. Nhược điểm: **eventual consistency**, khó theo dõi luồng xử lý, và thứ tự chỉ được đảm bảo trong phạm vi hẹp (ví dụ một partition Kafka, nên event của cùng một đơn hàng phải dùng cùng key).

**Vì sao message bị giao trùng?** Trình tự xử lý của consumer:
1. Broker giao message M cho consumer.
2. Consumer xử lý: trừ tồn kho trong DB, commit.
3. Consumer báo broker "đã xong" (ack, hoặc commit offset ở Kafka).

Nếu consumer sập giữa bước 2 và 3, broker không nhận được ack và giao lại M cho consumer khác. Bước 2 chạy hai lần. Không thể làm bước 2 và 3 nguyên tử (DB và broker là hai hệ riêng), nên lựa chọn thực tế là **at-least-once** cộng consumer **idempotent**: ghi `event_id` vào bảng `processed_events` **trong cùng transaction** với tác động nghiệp vụ; lần giao thứ hai thấy id đã có thì bỏ qua. Đổi thứ tự (ack trước, xử lý sau) cho at-most-once: không trùng nhưng có thể mất.

Vấn đề đối xứng ở phía producer: ghi DB rồi publish là hai thao tác riêng, có thể một cái thành công một cái thất bại (**dual write**). Cách giải là **transactional outbox**, trình bày ở [Giao dịch phân tán](#/backend/senior/distributed-transactions). Kiến thức nền về broker ở [Message queue](#/backend/middle/message-queue).
:::
:::en
## 7. Asynchronous communication: events, messages and at-least-once delivery

**Asynchronous** communication: a service publishes a message to a broker (Kafka, RabbitMQ, SQS) and doesn't wait. Two kinds:

- **Command** ("send this email"): addressed to one specific receiver, usually through a queue.
- **Event** ("order #123 was placed"): announces a fact; whoever cares subscribes. The publisher doesn't know who listens.

Pros: consumers can be down while producers keep running (messages wait in the broker); new consumers need no producer changes; the broker absorbs load spikes. Cons: **eventual consistency**, harder-to-follow flows, and ordering only within a narrow scope (e.g. one Kafka partition, so events of the same order must share a key).

**Why do messages arrive twice?** A consumer's processing sequence:
1. The broker delivers message M to the consumer.
2. The consumer processes it: decrements stock in the DB, commits.
3. The consumer tells the broker "done" (an ack, or an offset commit in Kafka).

If the consumer crashes between steps 2 and 3, the broker never gets the ack and redelivers M to another consumer. Step 2 runs twice. Steps 2 and 3 can't be made atomic (the DB and the broker are separate systems), so the practical choice is **at-least-once** plus an **idempotent** consumer: record the `event_id` in a `processed_events` table **in the same transaction** as the business effect; the second delivery finds the id and skips. Reversing the order (ack first, process after) gives at-most-once: no duplicates, but possible loss.

The symmetric problem on the producer side: writing the DB and then publishing are two separate operations, and one can succeed while the other fails (**dual write**). The fix is the **transactional outbox**, covered in [Distributed transactions](#/backend/senior/distributed-transactions). Broker basics are in [Message queues](#/backend/middle/message-queue).
:::

```mermaid
sequenceDiagram
    participant B as Broker
    participant C1 as Consumer 1
    participant C2 as Consumer 2
    participant DB as Inventory DB
    B->>C1: deliver M (event_id e-77)
    C1->>DB: BEGIN, insert e-77 into processed_events, reserve stock, COMMIT
    Note over C1: crashes before ack
    B->>C2: ack timeout, redeliver M
    C2->>DB: BEGIN, insert e-77 conflicts, ROLLBACK
    C2->>B: ack, stock reserved only once
```

```ts
// Idempotent consumer: at-least-once delivery means the same event can arrive twice.
// Record processed event IDs in the same transaction as the side effect.
import { Pool } from 'pg'

const db = new Pool()

type OrderPlaced = { eventId: string; orderId: string; items: { sku: string; qty: number }[] }

export async function handleOrderPlaced(evt: OrderPlaced) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const inserted = await client.query(
      `INSERT INTO processed_events (event_id) VALUES ($1)
       ON CONFLICT (event_id) DO NOTHING`,
      [evt.eventId],
    )
    if (inserted.rowCount === 0) {
      await client.query('ROLLBACK') // already handled: skip safely
      return
    }
    for (const it of evt.items) {
      await client.query(
        'UPDATE stock SET reserved = reserved + $1 WHERE sku = $2',
        [it.qty, it.sku],
      )
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err // let the broker redeliver
  } finally {
    client.release()
  }
}
```

:::vi
## 8. Thực tế: chọn đồng bộ hay bất đồng bộ, và hợp đồng giữa service

Quy tắc thực dụng:
- Cần câu trả lời để phản hồi user ngay → đồng bộ, có deadline và fallback.
- Thông báo "việc đã xảy ra" cho các bên khác (gửi email, cập nhật search index, tính điểm thưởng) → event bất đồng bộ.
- Quy trình nhiều bước kéo dài (đặt hàng → thanh toán → giao hàng) → saga, điều phối bằng event hoặc orchestrator.

Một kỹ thuật giảm phụ thuộc đồng bộ: service giữ **bản sao cục bộ** dữ liệu nó cần từ service khác, cập nhật qua event. Ví dụ Order service lưu tên và giá sản phẩm tại thời điểm đặt thay vì gọi Catalog mỗi lần hiển thị đơn. Khi Catalog chết, trang đơn hàng vẫn hiển thị.

**Hợp đồng API và event** phải tiến hóa tương thích ngược, vì producer và consumer deploy độc lập và luôn có lúc bản cũ và bản mới cùng chạy: chỉ thêm field tùy chọn, không đổi nghĩa field cũ, dùng schema registry cho event, và contract test giữa các service (xem [versioning API](#/backend/middle/api-versioning)).

Nền tảng bắt buộc trước khi có nhiều service: CI/CD tự động cho từng service, [observability](#/backend/senior/observability) với distributed tracing và correlation ID, và quy ước chung (log format, health endpoint, cách xử lý lỗi, graceful shutdown). Phần mạng chung như mTLS, retry, cân bằng L7 có thể đẩy xuống tầng hạ tầng (xem [API gateway và service mesh](#/backend/senior/api-gateway)).
:::
:::en
## 8. In practice: choosing sync or async, and contracts between services

Practical rules:
- Need an answer to respond to the user now → synchronous, with a deadline and a fallback.
- Announcing "this happened" to others (send an email, update a search index, award points) → asynchronous event.
- Long multi-step processes (order → payment → shipping) → a saga, coordinated by events or an orchestrator.

A technique for reducing synchronous dependencies: a service keeps a **local copy** of data it needs from another service, updated via events. For instance Order service stores the product name and price at order time instead of calling Catalog every time an order is displayed. When Catalog is down, the order page still renders.

**API and event contracts** must evolve backward-compatibly, because producers and consumers deploy independently and old and new versions always overlap for a while: only add optional fields, never change the meaning of existing ones, use a schema registry for events, and contract-test between services (see [API versioning](#/backend/middle/api-versioning)).

Prerequisites before having many services: automated CI/CD per service, [observability](#/backend/senior/observability) with distributed tracing and correlation IDs, and shared conventions (log format, health endpoints, error handling, graceful shutdown). Shared networking concerns like mTLS, retries and L7 balancing can be pushed into infrastructure (see [API gateways and service meshes](#/backend/senior/api-gateway)).
:::

:::vi
## 9. Lỗi hay gặp

- **Tách quá nhỏ** (nano-service): 30 service cho 6 developer, mỗi tính năng chạm 5 repo.
- **Dùng chung database** giữa các service, nên vẫn không deploy độc lập được.
- **Chuỗi gọi đồng bộ dài** không có timeout, hoặc timeout tầng dưới dài hơn tầng trên.
- **Retry ở mọi tầng**, nhân lưu lượng lên hàng chục lần đúng lúc hệ thống yếu nhất.
- **Liveness probe gọi DB**, khiến sự cố DB làm restart toàn bộ pod.
- **App thoát ngay khi nhận SIGTERM**, gây lỗi kết nối rải rác mỗi lần deploy.
- **gRPC qua ClusterIP** mà không có cân bằng theo request, một pod gánh gần hết tải.
- **Consumer không idempotent**: message bị giao lại thì trừ tiền hai lần.
- **Không có tracing**: lỗi xảy ra ở đâu trong 8 service không ai biết.
:::
:::en
## 9. Common mistakes

- **Splitting too fine** (nano-services): 30 services for 6 developers, every feature touches 5 repos.
- **Sharing a database** between services, so they still can't deploy independently.
- **Long synchronous call chains** without timeouts, or with downstream timeouts longer than upstream ones.
- **Retrying at every layer**, multiplying traffic tens of times right when the system is weakest.
- **A liveness probe that calls the DB**, so a DB incident restarts every pod.
- **Exiting immediately on SIGTERM**, causing scattered connection errors on every deploy.
- **gRPC through a ClusterIP** without per-request balancing, so one pod carries most of the load.
- **Non-idempotent consumers**: a redelivered message charges twice.
- **No tracing**: nobody knows where in 8 services an error happened.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Khi nào bạn KHÔNG nên dùng microservices? / When should you NOT use microservices?</summary>

:::vi
Khi team còn nhỏ, sản phẩm còn đang tìm hướng và ranh giới nghiệp vụ chưa rõ, hoặc khi chưa có nền tảng vận hành (CI/CD, monitoring, tracing). Lúc đó microservices chỉ thêm chi phí mạng, vận hành và debug mà không đem lại lợi ích độc lập nào, vì vẫn là một team deploy mọi thứ. Tôi sẽ chọn modular monolith với ranh giới module rõ, để sau này tách khi thực sự có team bị chặn nhau hoặc phần cần scale riêng.
:::
:::en
When the team is small, the product is still finding its direction and business boundaries are unclear, or when there's no operational foundation (CI/CD, monitoring, tracing). Then microservices only add network, operational and debugging cost with no independence benefit, since one team still deploys everything. I'd choose a modular monolith with clear module boundaries, and split later when teams genuinely block each other or a part needs to scale separately.
:::

</details>

<details>
<summary>Q2. Order service cần thông tin user để hiển thị đơn. Gọi User service mỗi lần hay làm cách khác? / Order service needs user info to show an order. Call User service every time, or something else?</summary>

:::vi
Tùy độ tươi cần thiết. Nếu chỉ cần tên và địa chỉ giao hàng tại thời điểm đặt, tôi lưu snapshot vào đơn hàng: đó là dữ liệu lịch sử, không nên đổi khi user đổi tên. Nếu cần dữ liệu hiện tại, Order service giữ bản sao cục bộ cập nhật qua event `UserUpdated`, chấp nhận lệch vài giây. Gọi đồng bộ mỗi lần chỉ hợp lý khi cần dữ liệu tươi tuyệt đối, và khi đó phải có deadline, cache ngắn và fallback để trang đơn hàng không sập khi User service chậm.
:::
:::en
It depends on freshness needs. If I only need the name and shipping address at order time, I store a snapshot on the order: it's historical data that shouldn't change when the user renames themselves. If I need current data, Order service keeps a local copy updated via `UserUpdated` events, accepting a few seconds of lag. Calling synchronously every time only makes sense for absolutely fresh data, and then it needs a deadline, a short cache and a fallback so the order page doesn't break when User service is slow.
:::

</details>

<details>
<summary>Q3. Giải thích service discovery trong Kubernetes, từ dòng code gọi tới pod đích. / Explain service discovery in Kubernetes, from the calling line of code to the target pod.</summary>

:::vi
Client gọi `http://payments`. Resolver dùng search domain trong `resolv.conf`, hỏi CoreDNS và nhận ClusterIP của Service. Khi mở kết nối tới ClusterIP, quy tắc iptables hoặc IPVS do kube-proxy cài trên node DNAT kết nối tới IP của một pod. Danh sách pod nằm trong EndpointSlice, chỉ gồm pod khớp selector và đang đạt readiness probe; kube-proxy theo dõi nó để cập nhật quy tắc. Hai lưu ý: việc chọn pod xảy ra theo kết nối, nên gRPC giữ kết nối lâu có thể dồn tải vào một pod, cần cân bằng phía client hoặc service mesh; và khi pod tắt, việc rút khỏi endpoint lan tới các node cần thời gian, nên dùng `preStop` chờ vài giây và graceful shutdown.
:::
:::en
The client calls `http://payments`. The resolver applies the search domains in `resolv.conf`, asks CoreDNS and gets the Service's ClusterIP. When a connection to the ClusterIP opens, iptables or IPVS rules installed by kube-proxy on the node DNAT it to a pod IP. The pod list lives in the EndpointSlice and only includes pods matching the selector and passing readiness; kube-proxy watches it to update its rules. Two caveats: the pod is chosen per connection, so long-lived gRPC connections can pile load onto one pod, which needs client-side balancing or a mesh; and when a pod shuts down, endpoint removal takes time to reach all nodes, so use a `preStop` delay and graceful shutdown.
:::

</details>

<details>
<summary>Q4. Một request đi qua 5 service, mỗi service 99,9% uptime. Uptime tổng là bao nhiêu và bạn cải thiện thế nào? / A request crosses 5 services at 99.9% each. What's the overall uptime and how do you improve it?</summary>

:::vi
Khoảng 0,999 mũ 5, xấp xỉ 99,5%, tức downtime tháng tăng từ khoảng 43 phút lên khoảng 3,6 giờ. Để cải thiện: rút ngắn chuỗi đồng bộ, chuyển các bước không cần ngay sang event bất đồng bộ, giữ bản sao dữ liệu cục bộ thay vì gọi, thêm fallback hoặc graceful degradation (thiếu gợi ý sản phẩm thì vẫn hiển thị trang), và deadline với circuit breaker, bulkhead để một service chậm không kéo cả chuỗi.
:::
:::en
About 0.999 to the 5th, roughly 99.5%, so monthly downtime grows from about 43 minutes to about 3.6 hours. To improve: shorten synchronous chains, move steps that aren't needed immediately to async events, keep local data copies instead of calling, add fallbacks or graceful degradation (no recommendations, but the page still renders), and deadlines with circuit breakers and bulkheads so one slow service doesn't drag down the chain.
:::

</details>

<details>
<summary>Q5. Payments chậm lại 5 giây và cả hệ thống sập theo, dù Payments không chết. Giải thích và đề xuất. / Payments slows to 5 seconds and the whole system goes down, though Payments never died. Explain and propose fixes.</summary>

:::vi
Theo định luật Little, số request đang chờ bằng tốc độ đến nhân thời gian xử lý. Payments chậm gấp 100 lần thì các service gọi nó cần gấp 100 lần worker; pool cạn trong vài giây, và mọi endpoint của service đó đều chờ, kể cả endpoint không liên quan. Health check cũng timeout nên pod bị rút, tải dồn vào pod còn lại; các tầng trên cạn worker theo, và retry đổ thêm dầu vào lửa. Đề xuất: deadline truyền theo request để không chờ quá phần thời gian còn lại; bulkhead giới hạn riêng số worker cho Payments; circuit breaker ngừng gọi khi tỉ lệ lỗi hoặc chậm vượt ngưỡng, trả fallback như "thanh toán đang xử lý"; retry chỉ ở một tầng có budget; và load shedding khi hàng đợi dài.
:::
:::en
By Little's law, in-flight requests equal arrival rate times processing time. Payments getting 100 times slower means its callers need 100 times the workers; pools run dry in seconds, and every endpoint of the calling service waits, even unrelated ones. Health checks time out too, so pods get pulled and load piles onto the rest; upstream layers exhaust their workers the same way, and retries pour fuel on the fire. Fixes: deadlines propagated with the request so nobody waits longer than the remaining budget; a bulkhead capping workers for Payments; a circuit breaker that stops calling above an error or latency threshold and returns a fallback like "payment processing"; retries at one layer only, under a budget; and load shedding when queues grow.
:::

</details>

<details>
<summary>Q6. Thế nào là distributed monolith và làm sao phát hiện? / What is a distributed monolith and how do you spot one?</summary>

:::vi
Là hệ thống chia thành nhiều service nhưng vẫn coupling chặt như monolith: phải deploy cùng lúc theo thứ tự, dùng chung database hoặc thư viện model, mỗi tính năng sửa nhiều service, chuỗi gọi đồng bộ dài. Nó có cái khó của hệ phân tán mà không có lợi ích độc lập. Cách phát hiện: thống kê tần suất các service phải đổi cùng nhau trong một tính năng, xem có deploy nào bắt buộc theo thứ tự không, xem trace có chuỗi gọi dài không. Cách sửa thường là gộp các service luôn đổi cùng nhau, hoặc vẽ lại ranh giới theo nghiệp vụ.
:::
:::en
It's a system split into many services that are still as tightly coupled as a monolith: deploys must happen together in order, they share a database or model library, every feature changes several services, call chains are long and synchronous. It has the pain of distribution without the independence. To spot it: measure how often services must change together for one feature, check for deploys that must follow an order, look for long call chains in traces. The fix is usually merging services that always change together, or redrawing boundaries around business capabilities.
:::

</details>

:::vi
## 11. Tóm tắt

- Microservices chủ yếu giải bài toán tổ chức: team độc lập deploy và scale độc lập; cái giá là lời gọi qua mạng có trạng thái "không biết".
- Cắt theo nghiệp vụ, mỗi service sở hữu database riêng; tránh distributed monolith.
- Trong Kubernetes: DNS → ClusterIP → kube-proxy DNAT tới pod ready trong EndpointSlice; cân bằng theo kết nối, nên gRPC cần cân bằng phía client hoặc mesh.
- Registry chỉ đúng khi có health check; tắt pod phải có `preStop` và graceful shutdown; liveness không gọi DB.
- Chuỗi đồng bộ: độ sẵn sàng nhân với nhau, deadline giảm dần theo tầng, retry chỉ ở một tầng; service chậm gây cascading failure qua cạn worker.
- Bất đồng bộ là at-least-once: consumer idempotent, producer dùng outbox.
:::
:::en
## 11. Summary

- Microservices mainly solve an organizational problem: independent teams deploy and scale independently; the cost is network calls with an "unknown" outcome.
- Cut by business capability, each service owning its database; avoid the distributed monolith.
- In Kubernetes: DNS → ClusterIP → kube-proxy DNAT to a ready pod in the EndpointSlice; balancing is per connection, so gRPC needs client-side balancing or a mesh.
- A registry is only correct with health checks; pod shutdown needs `preStop` and graceful shutdown; liveness must not call the DB.
- Synchronous chains: availability multiplies, deadlines shrink with depth, retries at one layer only; slow services cause cascading failure through worker exhaustion.
- Async is at-least-once: idempotent consumers, and an outbox on the producer side.
:::
