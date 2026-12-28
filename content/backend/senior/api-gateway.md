---
title_vi: API gateway và service mesh
title_en: API gateways and service meshes
summary_vi: API gateway quản lý traffic đi vào hệ thống (north-south), service mesh quản lý traffic giữa các service (east-west). Bài này đi từng bước qua chuỗi bộ lọc của gateway, đặt logic nào ở đâu, cách sidecar chặn traffic và làm mTLS, retry nhân lên và ngân sách timeout, cùng cái giá về độ trễ, vận hành và điểm lỗi tập trung.
summary_en: An API gateway manages traffic entering the system (north-south); a service mesh manages traffic between services (east-west). This walks step by step through the gateway filter chain, which logic belongs where, how sidecars intercept traffic and do mTLS, retry amplification and timeout budgets, and the cost in latency, operations and centralized failure points.
tags: api-gateway, service-mesh, istio, envoy, microservices, interview
---

:::vi
## 1. Vấn đề: những việc lặp lại ở mọi service

Khi có 30 service, mỗi service đều phải làm những việc giống nhau: xác thực token, rate limit, ghi log truy cập, CORS, TLS, timeout và retry khi gọi service khác, mã hóa traffic nội bộ, phát metric, thêm trace header. Nếu mỗi team tự làm bằng thư viện riêng của ngôn ngữ riêng:
- Hành vi không nhất quán (service A retry 3 lần, B retry 10 lần, C không có timeout).
- Một lỗ hổng bảo mật phải sửa ở 30 chỗ.
- Client bên ngoài phải biết địa chỉ của 30 service và gọi nhiều lần cho một màn hình.

Hai lớp hạ tầng sinh ra để gom các việc này lại:
- **API gateway**: đứng ở **rìa** hệ thống, là cổng duy nhất cho traffic từ client bên ngoài đi vào (**north-south traffic**).
- **Service mesh**: một lớp mạng nằm **giữa các service**, xử lý traffic nội bộ (**east-west traffic**).

Chúng bổ sung cho nhau, không thay thế nhau.
:::
:::en
## 1. The problem: the same chores in every service

With 30 services, each has to do the same things: validate tokens, rate limit, write access logs, handle CORS and TLS, apply timeouts and retries when calling other services, encrypt internal traffic, emit metrics, add trace headers. If every team builds this with its own library in its own language:
- Behaviour is inconsistent (service A retries 3 times, B retries 10, C has no timeout).
- A security hole has to be fixed in 30 places.
- External clients must know 30 service addresses and make many calls per screen.

Two infrastructure layers exist to consolidate these chores:
- **API gateway**: sits at the **edge**, the single entry point for traffic from external clients (**north-south traffic**).
- **Service mesh**: a network layer **between services**, handling internal traffic (**east-west traffic**).

They complement each other; one doesn't replace the other.
:::

:::vi
## 2. API gateway làm gì

Các chức năng thường gặp:
- **Routing**: `/api/orders/*` → Order service, `/api/users/*` → User service. Client chỉ biết một domain.
- **Xác thực ở rìa**: kiểm tra JWT (chữ ký, hạn, issuer) hoặc gọi auth service, rồi chuyển thông tin danh tính đã xác minh vào header cho service phía sau. Service phía sau không phải tự parse token từ internet.
- **Rate limiting và quota** theo API key, user, IP (xem [Rate limiting](#/backend/middle/rate-limiting)).
- **TLS termination**, CORS, nén, giới hạn kích thước request.
- **Biến đổi request/response**: đổi giao thức (REST bên ngoài → gRPC bên trong), thêm/bỏ header.
- **Aggregation**: gộp nhiều lời gọi nội bộ thành một response. Cần cẩn thận vì đây là lúc gateway bắt đầu chứa logic nghiệp vụ.
- **Quan sát**: access log, metric theo route, khởi tạo trace.
- **Triển khai dần**: canary theo phần trăm, định tuyến theo header.

Sản phẩm phổ biến: Kong, NGINX, Envoy (làm gateway), Traefik, AWS API Gateway, Google Apigee, Azure API Management. Trong Kubernetes, Ingress controller và **Gateway API** (chuẩn mới hơn của Kubernetes cho định tuyến) đảm nhận một phần vai trò này.
:::
:::en
## 2. What an API gateway does

Common functions:
- **Routing**: `/api/orders/*` → Order service, `/api/users/*` → User service. Clients only know one domain.
- **Authentication at the edge**: validate JWTs (signature, expiry, issuer) or call an auth service, then pass verified identity in headers to the services behind. Backend services don't parse tokens straight from the internet.
- **Rate limiting and quotas** per API key, user or IP (see [Rate limiting](#/backend/middle/rate-limiting)).
- **TLS termination**, CORS, compression, request size limits.
- **Request/response transformation**: protocol translation (external REST → internal gRPC), adding/removing headers.
- **Aggregation**: combining several internal calls into one response. Be careful: this is where gateways start to accumulate business logic.
- **Observability**: access logs, per-route metrics, starting traces.
- **Gradual rollout**: percentage canaries, header-based routing.

Popular products: Kong, NGINX, Envoy (as a gateway), Traefik, AWS API Gateway, Google Apigee, Azure API Management. In Kubernetes, Ingress controllers and the **Gateway API** (Kubernetes' newer routing standard) cover part of this role.
:::

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: orders-route
spec:
  parentRefs:
    - name: public-gateway        # the shared edge Gateway
  hostnames: ["api.example.com"]
  rules:
    - matches:
        - path: { type: PathPrefix, value: /orders }
      backendRefs:                 # 90/10 canary between two versions
        - name: orders-v1
          port: 80
          weight: 90
        - name: orders-v2
          port: 80
          weight: 10
```

:::vi
### Bên trong: một request đi qua gateway từng bước

Theo dõi `POST https://api.example.com/orders` từ app mobile, kèm `Authorization: Bearer <JWT>`. Gateway là một reverse proxy chạy một **chuỗi bộ lọc (filter chain)** theo thứ tự cấu hình:

1. **Kết nối và TLS:** client mở TCP, bắt tay TLS. Gateway dùng SNI (tên miền trong ClientHello) để chọn chứng chỉ, giải mã. Từ đây gateway đọc được toàn bộ HTTP. Đây là **TLS termination**: phía sau, gateway có thể mở kết nối mới (lý tưởng là TLS/mTLS lần nữa) tới service.
2. **Kiểm tra rẻ trước:** giới hạn kích thước header và body, danh sách IP bị chặn, method hợp lệ. Lý do đặt đầu tiên: từ chối càng sớm càng tốn ít tài nguyên, và không cho request rác chạm tới các bước đắt hơn.
3. **Khớp route:** so host và path với bảng route (thường ưu tiên khớp chính xác, rồi prefix dài nhất). `/orders` khớp route `orders-route`, xác định upstream và các chính sách gắn với route đó.
4. **Xác thực:** kiểm tra chữ ký JWT bằng public key lấy từ JWKS endpoint của identity provider (key được **cache** theo `kid`, không gọi mạng mỗi request), kiểm tra `exp`, `iss`, `aud`. Lỗi thì trả `401` ngay tại đây.
5. **Rate limit:** giờ đã biết danh tính, đếm theo user hoặc API key. Bộ đếm có thể nằm cục bộ trong từng instance gateway (nhanh, nhưng giới hạn thực tế nhân theo số instance) hoặc ở một dịch vụ dùng chung như Redis (chính xác, thêm một lượt gọi mạng). Vượt giới hạn trả `429`.
6. **Chuẩn hóa header:** **xóa** mọi header danh tính do client tự gửi (`X-User-Id`, `X-Roles`...), rồi gắn header danh tính đã xác minh, `X-Request-Id`, trace header. Bước xóa thường bị quên, và quên nó nghĩa là client có thể tự xưng là bất kỳ ai.
7. **Chọn backend:** tra danh sách instance khỏe của Order service (từ service discovery), chọn một theo thuật toán cân bằng tải, áp timeout của route, gửi request.
8. **Trên đường về:** ghi access log và metric (route, status, độ trễ), thêm header CORS hoặc bảo mật, nén nếu cần, trả cho client.

Trạng thái của request ở vài điểm then chốt:

| Sau bước | Header quan trọng | Ghi chú |
|---|---|---|
| Client gửi | `Authorization: Bearer eyJ...`, `X-User-Id: 1` (client tự thêm để thử) | không đáng tin |
| 4. Xác thực | như trên, gateway biết `sub = 42` | token hợp lệ |
| 6. Chuẩn hóa | `X-User-Id: 42`, `X-Request-Id: 7f3a...`, `traceparent: 00-...` | `X-User-Id: 1` của client đã bị xóa |
| 7. Tới service | như trên, qua mTLS | service chỉ tin header này vì chắc chắn nó đến từ gateway |
:::
:::en
### Underneath: a request through the gateway, step by step

Follow `POST https://api.example.com/orders` from a mobile app carrying `Authorization: Bearer <JWT>`. The gateway is a reverse proxy running a **filter chain** in configured order:

1. **Connection and TLS:** the client opens TCP and does the TLS handshake. The gateway uses SNI (the hostname in the ClientHello) to choose a certificate and decrypts. From here the gateway can read the full HTTP request. This is **TLS termination**: behind it, the gateway may open a new connection (ideally TLS/mTLS again) to the service.
2. **Cheap checks first:** header and body size limits, IP deny lists, allowed methods. Why first: rejecting early costs the least, and junk requests never reach the more expensive steps.
3. **Route matching:** match host and path against the route table (typically exact matches first, then longest prefix). `/orders` matches `orders-route`, which determines the upstream and the policies attached to that route.
4. **Authentication:** verify the JWT signature with a public key from the identity provider's JWKS endpoint (keys are **cached** by `kid`, not fetched per request), and check `exp`, `iss`, `aud`. On failure, return `401` right here.
5. **Rate limiting:** now that identity is known, count per user or API key. The counter may live locally in each gateway instance (fast, but the effective limit multiplies by the instance count) or in a shared service like Redis (accurate, one more network hop). Over the limit returns `429`.
6. **Header normalization:** **strip** any identity headers the client sent itself (`X-User-Id`, `X-Roles`...), then attach verified identity headers, `X-Request-Id`, and trace headers. The strip step is often forgotten, and forgetting it means clients can claim to be anyone.
7. **Pick a backend:** look up healthy Order service instances (from service discovery), choose one via the load-balancing algorithm, apply the route's timeout, and send the request.
8. **On the way back:** write the access log and metrics (route, status, latency), add CORS or security headers, compress if needed, and return to the client.

The request's state at a few key points:

| After step | Key headers | Note |
|---|---|---|
| Client sends | `Authorization: Bearer eyJ...`, `X-User-Id: 1` (added by the client as a probe) | untrusted |
| 4. Authentication | same, gateway knows `sub = 42` | token valid |
| 6. Normalization | `X-User-Id: 42`, `X-Request-Id: 7f3a...`, `traceparent: 00-...` | the client's `X-User-Id: 1` is gone |
| 7. At the service | same, over mTLS | the service trusts this header only because it surely came from the gateway |
:::

```mermaid
sequenceDiagram
    participant App as Mobile app
    participant GW as API gateway
    participant IdP as "JWKS (cached)"
    participant RL as Rate limit store
    participant SD as Service discovery
    participant OS as Order service
    App->>GW: TLS handshake, POST /orders with Bearer token
    GW->>GW: size limits, IP rules, match orders-route
    GW->>IdP: get key by kid (only on cache miss)
    GW->>GW: verify signature, exp, iss, aud
    GW->>RL: increment counter for user 42
    RL-->>GW: 37 of 100 this minute
    GW->>GW: strip client X-User-Id, add verified identity and trace headers
    GW->>SD: healthy endpoints for orders
    GW->>OS: forward over mTLS, timeout 3s
    OS-->>GW: 201 Created
    GW-->>App: 201, access log and metrics recorded
```

:::vi
**Vì sao thứ tự bộ lọc quan trọng.** Xét rate limit: nếu chỉ có rate limit **sau** xác thực, kẻ tấn công gửi hàng triệu token rác, mỗi cái buộc gateway kiểm tra chữ ký (tốn CPU) mà không bao giờ bị đếm, vì chưa có danh tính để đếm. Nếu chỉ có rate limit **trước** xác thực theo IP, người dùng sau cùng một NAT công ty bị chặn oan, còn limit theo gói cước của từng khách hàng thì không làm được. Cấu hình hợp lý thường có **hai tầng**: limit thô theo IP trước xác thực để bảo vệ chính gateway, và limit theo danh tính sau xác thực để thực thi quota.
:::
:::en
**Why filter order matters.** Take rate limiting: with rate limiting only **after** authentication, an attacker sends millions of junk tokens, each forcing a signature check (CPU-heavy) and never counted, since there's no identity to count against. With rate limiting only **before** authentication, by IP, users behind the same corporate NAT get blocked unfairly, and per-customer plan quotas are impossible. A sensible setup usually has **two tiers**: a coarse per-IP limit before authentication to protect the gateway itself, and a per-identity limit after authentication to enforce quotas.
:::

:::vi
## 3. Gateway nên mỏng: logic nào đặt ở đâu

Nguyên tắc quan trọng nhất: **gateway xử lý mối quan tâm chung (cross-cutting), không xử lý nghiệp vụ.** Khi gateway bắt đầu có "nếu user là VIP thì gọi thêm service X và gộp field Y", nó trở thành một monolith mới mà mọi team phải xếp hàng để sửa, và một thay đổi lỗi ở đó làm sập toàn bộ API.

| Đặt ở gateway / At the gateway | Đặt ở service / In the service |
|---|---|
| Xác thực token có hợp lệ không / Is the token valid? | Phân quyền: user này có được sửa đơn #42 không / Authorization: may this user edit order #42? |
| Rate limit theo API key / Rate limit per API key | Quy tắc nghiệp vụ, validate dữ liệu nghiệp vụ / Business rules, domain validation |
| Routing, TLS, CORS | Gộp dữ liệu phức tạp cho từng màn hình (→ BFF) / Screen-specific aggregation (→ BFF) |
| Access log, metric chung / Access logs, common metrics | Log nghiệp vụ / Business logs |

Lưu ý phân quyền theo tài nguyên (object-level authorization) phải ở service, vì chỉ service biết đơn #42 thuộc về ai. Chỉ kiểm tra ở gateway là nguồn gốc của lỗ hổng IDOR. Xem thêm [Phân quyền quy mô lớn](#/backend/senior/authz-at-scale).

Khi mỗi loại client (web, mobile, đối tác) cần dữ liệu gộp khác nhau, thay vì nhồi vào gateway chung, dùng mô hình **Backend for Frontend**: mỗi client có một lớp backend mỏng riêng do team frontend tương ứng sở hữu. Chi tiết ở bài [BFF](#/fullstack/senior/bff).

**Gateway là điểm lỗi tập trung**: mọi request đi qua nó. Cần chạy nhiều instance trên nhiều zone, tự động scale, cấu hình được quản lý như code và review cẩn thận, và có cơ chế rollback cấu hình nhanh. Một regex định tuyến sai có thể làm hỏng toàn bộ API trong vài giây.
:::
:::en
## 3. Keep the gateway thin: what goes where

The most important principle: **the gateway handles cross-cutting concerns, not business logic.** Once the gateway has "if the user is VIP, also call service X and merge field Y", it becomes a new monolith every team queues up to change, and one bad change there takes down the entire API.

| Đặt ở gateway / At the gateway | Đặt ở service / In the service |
|---|---|
| Xác thực token có hợp lệ không / Is the token valid? | Phân quyền: user này có được sửa đơn #42 không / Authorization: may this user edit order #42? |
| Rate limit theo API key / Rate limit per API key | Quy tắc nghiệp vụ, validate dữ liệu nghiệp vụ / Business rules, domain validation |
| Routing, TLS, CORS | Gộp dữ liệu phức tạp cho từng màn hình (→ BFF) / Screen-specific aggregation (→ BFF) |
| Access log, metric chung / Access logs, common metrics | Log nghiệp vụ / Business logs |

Resource-level (object-level) authorization must live in the service, because only the service knows who owns order #42. Checking only at the gateway is the root of IDOR vulnerabilities. See also [Authorization at scale](#/backend/senior/authz-at-scale).

When each client type (web, mobile, partners) needs different aggregated data, rather than stuffing it into the shared gateway, use **Backend for Frontend**: each client gets its own thin backend owned by the matching frontend team. Details in [BFF](#/fullstack/senior/bff).

**The gateway is a centralized failure point**: every request passes through it. Run multiple instances across zones, autoscale, manage configuration as code with careful review, and be able to roll back config fast. One bad routing regex can break the whole API within seconds.
:::

:::vi
## 4. Service mesh: data plane và control plane

Service mesh tách các chức năng mạng ra khỏi code ứng dụng. Kiến trúc gồm hai phần:

- **Data plane**: các proxy nằm trên đường đi của mọi request giữa các service. Mô hình kinh điển là **sidecar**: mỗi pod có thêm một container proxy (thường là Envoy). Traffic vào và ra của app được chuyển hướng qua proxy (bằng iptables hoặc cơ chế tương tự), nên app chỉ cần gọi `http://payments` bằng HTTP thường.
- **Control plane**: nơi bạn khai báo chính sách (timeout, retry, mTLS, phân quyền giữa service, định tuyến) và phân phối cấu hình xuống mọi proxy; đồng thời cấp và xoay vòng chứng chỉ.

Các mesh phổ biến: **Istio** (dùng Envoy), **Linkerd** (proxy riêng viết bằng Rust), Consul Connect. Istio có thêm chế độ **ambient** không dùng sidecar trong mỗi pod: proxy L4 dùng chung trên mỗi node và proxy L7 tùy chọn, nhằm giảm chi phí tài nguyên. Một số giải pháp dựa trên eBPF (như Cilium) cũng cung cấp nhiều chức năng mesh ở tầng kernel.

Mesh mang lại, mà không cần sửa code:
- **mTLS tự động** giữa mọi service: mã hóa và xác thực danh tính service (zero trust trong mạng nội bộ).
- **Chính sách phân quyền giữa service**: "chỉ Order service được gọi `POST /charges` của Payment".
- **Resilience đồng nhất**: timeout, retry, circuit breaking/outlier detection (xem [Resilience](#/backend/senior/resilience)).
- **Load balancing L7** theo từng request, giải quyết vấn đề gRPC/HTTP/2 giữ kết nối lâu bị lệch tải.
- **Traffic shifting**: canary, mirror traffic, fault injection để test.
- **Telemetry đồng nhất**: metric RED cho mọi cặp service, span cho mỗi bước nhảy. Nhưng app **vẫn phải propagate trace header** từ request vào sang request ra; proxy không tự biết hai request đó liên quan.
:::
:::en
## 4. Service mesh: data plane and control plane

A service mesh moves networking concerns out of application code. Its architecture has two parts:

- **Data plane**: proxies sitting in the path of every request between services. The classic model is the **sidecar**: each pod gets an extra proxy container (usually Envoy). The app's inbound and outbound traffic is redirected through the proxy (via iptables or similar), so the app just calls `http://payments` over plain HTTP.
- **Control plane**: where you declare policy (timeouts, retries, mTLS, service-to-service authorization, routing) and push configuration to every proxy; it also issues and rotates certificates.

Popular meshes: **Istio** (uses Envoy), **Linkerd** (its own Rust proxy), Consul Connect. Istio also has an **ambient** mode without a per-pod sidecar: a shared per-node L4 proxy plus optional L7 proxies, to cut resource overhead. Some eBPF-based solutions (such as Cilium) also provide many mesh features at the kernel level.

Without code changes, a mesh gives you:
- **Automatic mTLS** between all services: encryption plus service identity (zero trust inside the network).
- **Service-to-service authorization**: "only Order service may call Payment's `POST /charges`".
- **Uniform resilience**: timeouts, retries, circuit breaking/outlier detection (see [Resilience](#/backend/senior/resilience)).
- **Per-request L7 load balancing**, fixing the skew of long-lived gRPC/HTTP/2 connections.
- **Traffic shifting**: canaries, traffic mirroring, fault injection for testing.
- **Uniform telemetry**: RED metrics for every service pair, a span per hop. But the app **must still propagate trace headers** from the incoming request to outgoing ones; the proxy can't know the two requests are related.
:::

```yaml
apiVersion: networking.istio.io/v1
kind: VirtualService
metadata:
  name: payments
spec:
  hosts: ["payments"]
  http:
    - timeout: 2s                 # total budget, including retries
      retries:
        attempts: 2
        perTryTimeout: 600ms
        retryOn: connect-failure,refused-stream,unavailable,503
      route:
        - destination: { host: payments }
---
apiVersion: networking.istio.io/v1
kind: DestinationRule
metadata:
  name: payments
spec:
  host: payments
  trafficPolicy:
    outlierDetection:             # eject misbehaving pods (circuit-breaker-like)
      consecutive5xxErrors: 5
      interval: 10s
      baseEjectionTime: 30s
      maxEjectionPercent: 50
---
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata:
  name: payments-allow-orders
spec:
  selector:
    matchLabels: { app: payments }
  action: ALLOW
  rules:
    - from:
        - source:
            principals: ["cluster.local/ns/shop/sa/orders"]   # mTLS identity
      to:
        - operation: { methods: ["POST"], paths: ["/charges"] }
```

:::vi
### Bên trong: một lời gọi đi qua hai sidecar

Lấy Istio ở chế độ sidecar làm ví dụ. Order service gọi `POST http://payments/charges`:
1. **Lúc pod khởi động**, một init container (hoặc plugin CNI) cài quy tắc iptables trong network namespace của pod: mọi traffic TCP đi ra bị chuyển tới cổng outbound của Envoy (15001), mọi traffic đi vào bị chuyển tới cổng inbound (15006). App không biết gì về việc này.
2. **App gọi** `payments:80`. DNS trả địa chỉ của Kubernetes Service. Kết nối TCP bị iptables chặn và chuyển cho Envoy cạnh app.
3. **Envoy bên gửi** đọc request HTTP, tra cấu hình đã nhận từ control plane (istiod): route nào, timeout và retry bao nhiêu, danh sách pod Payment khỏe. Nó chọn **một pod cụ thể** (cân bằng tải theo từng request, không phải theo kết nối).
4. **mTLS:** Envoy bên gửi mở kết nối TLS tới Envoy của pod Payment, trình chứng chỉ của mình. Chứng chỉ mang danh tính dạng SPIFFE, ví dụ `spiffe://cluster.local/ns/shop/sa/orders`, gắn với **service account** chứ không gắn với IP. Hai bên xác thực lẫn nhau.
5. **Envoy bên nhận** kiểm tra danh tính bên gửi với `AuthorizationPolicy` (ví dụ chính sách ở trên: chỉ `sa/orders` được `POST /charges`). Không khớp thì trả `403` mà request không bao giờ tới app.
6. **Chuyển cho app** qua localhost, dạng HTTP thường. App Payment xử lý và trả lời; response đi ngược lại qua hai proxy, mỗi proxy ghi metric và span.

Chứng chỉ của từng workload do control plane cấp qua một API phân phối secret, có thời hạn ngắn và được **xoay vòng tự động**. Đây là điểm mà tự làm mTLS bằng tay gần như không duy trì nổi ở quy mô hàng trăm service.

Vì sao danh tính gắn với service account thay vì IP? Trong Kubernetes, IP của pod thay đổi mỗi lần pod khởi động lại và được tái sử dụng. Chính sách kiểu "IP 10.1.2.3 được gọi Payment" sẽ sai ngay khi pod đó chết và một pod khác nhận IP. Danh tính mật mã đi theo workload, bất kể nó chạy ở đâu.
:::
:::en
### Underneath: one call through two sidecars

Take Istio in sidecar mode as the example. The Order service calls `POST http://payments/charges`:
1. **At pod startup**, an init container (or a CNI plugin) installs iptables rules in the pod's network namespace: all outbound TCP is redirected to Envoy's outbound port (15001), and all inbound traffic to the inbound port (15006). The app knows nothing about this.
2. **The app calls** `payments:80`. DNS returns the Kubernetes Service address. The TCP connection is intercepted by iptables and handed to the Envoy next to the app.
3. **The sending Envoy** reads the HTTP request and consults the configuration it received from the control plane (istiod): which route, what timeout and retries, which Payment pods are healthy. It picks **a specific pod** (balancing per request, not per connection).
4. **mTLS:** the sending Envoy opens a TLS connection to the Payment pod's Envoy and presents its certificate. The certificate carries a SPIFFE-style identity, e.g. `spiffe://cluster.local/ns/shop/sa/orders`, tied to the **service account**, not to an IP. Both sides authenticate each other.
5. **The receiving Envoy** checks the caller's identity against `AuthorizationPolicy` (e.g. the policy above: only `sa/orders` may `POST /charges`). If it doesn't match, it returns `403` and the request never reaches the app.
6. **Hand-off to the app** over localhost as plain HTTP. The Payment app handles it and replies; the response travels back through both proxies, each recording metrics and spans.

Each workload's certificate is issued by the control plane through a secret-distribution API, is short-lived, and is **rotated automatically**. That's the part that is nearly impossible to sustain by hand across hundreds of services.

Why tie identity to the service account instead of the IP? In Kubernetes, pod IPs change on every restart and get reused. A policy like "IP 10.1.2.3 may call Payment" becomes wrong the moment that pod dies and another takes its IP. A cryptographic identity follows the workload wherever it runs.
:::

```mermaid
sequenceDiagram
    participant OA as Order app
    participant OE as Order sidecar Envoy
    participant CP as Control plane istiod
    participant PE as Payment sidecar Envoy
    participant PA as Payment app
    CP-->>OE: routes, endpoints, policies, short-lived cert
    CP-->>PE: routes, endpoints, policies, short-lived cert
    OA->>OE: POST payments/charges, plain HTTP, intercepted by iptables
    OE->>OE: pick pod, apply timeout and retry policy
    OE->>PE: mTLS, presents identity sa/orders
    PE->>PE: verify cert, check AuthorizationPolicy
    PE->>PA: forward on localhost
    PA-->>PE: 200
    PE-->>OE: 200 over mTLS
    OE-->>OA: 200, metrics and span emitted on both sides
```

:::vi
## 5. Cái giá của service mesh

Mesh không miễn phí, và đây là phần phân biệt câu trả lời senior:

- **Độ trễ**: mỗi lời gọi giữa hai service đi qua hai proxy (sidecar bên gửi và bên nhận), thêm một lượng nhỏ độ trễ cho mỗi bước nhảy, thường ở mức dưới mili-giây đến vài mili-giây tùy cấu hình và tải. Với chuỗi gọi sâu, phần cộng dồn đáng kể; hãy đo trên hệ thống của bạn thay vì tin con số quảng cáo.
- **Tài nguyên**: mỗi pod thêm một proxy tốn CPU và RAM. Ví dụ tính nhanh: 1.000 pod × 50 MB RAM cho mỗi sidecar = khoảng 50 GB RAM chỉ cho proxy (con số 50 MB là giả định minh họa; thực tế phụ thuộc cấu hình và kích thước mesh). Đây là động lực của các mô hình không sidecar.
- **Độ phức tạp vận hành**: control plane là một hệ phân tán cần nâng cấp, theo dõi; lỗi cấu hình mesh có thể làm hỏng traffic của toàn cluster; debug khó hơn vì có thêm tầng ở giữa ("lỗi 503 này do app hay do proxy?").
- **Retry trùng tầng**: nếu app đã retry mà mesh cũng retry, retry nhân lên. Phải quyết định một nơi chịu trách nhiệm.
- **Đường cong học tập** cho cả team.

Khi nào nên dùng mesh: nhiều service (hàng chục trở lên), nhiều ngôn ngữ, yêu cầu mTLS/zero trust hoặc compliance, cần canary và traffic policy đồng nhất, và có team platform đủ năng lực vận hành. Khi nào chưa nên: vài service, một ngôn ngữ (thư viện chung là đủ), chưa có team platform.
:::
:::en
## 5. The cost of a service mesh

A mesh isn't free, and this part separates a senior answer:

- **Latency**: every call between two services passes through two proxies (sender and receiver sidecars), adding a small amount per hop, typically sub-millisecond to a few milliseconds depending on configuration and load. Across deep call chains it adds up; measure on your own system rather than trusting marketing numbers.
- **Resources**: every pod gets a proxy consuming CPU and RAM. A quick calculation: 1,000 pods × 50 MB RAM per sidecar = about 50 GB of RAM just for proxies (50 MB is an illustrative assumption; actual usage depends on configuration and mesh size). This is what drives sidecar-less designs.
- **Operational complexity**: the control plane is a distributed system to upgrade and monitor; a mesh misconfiguration can break traffic cluster-wide; debugging gets harder with an extra layer in the middle ("is this 503 from the app or the proxy?").
- **Duplicate retries**: if the app retries and the mesh retries too, retries multiply. Decide which one owns it.
- **A learning curve** for the whole team.

When a mesh makes sense: many services (dozens or more), multiple languages, mTLS/zero-trust or compliance requirements, a need for uniform canary and traffic policy, and a platform team able to run it. When not yet: a handful of services, one language (a shared library is enough), no platform team.
:::

:::vi
### Retry nhân lên và ngân sách timeout: tính bằng con số

**Retry nhân theo cấp số.** Chuỗi gọi: gateway → BFF → Order → Payment. Giả sử mỗi tầng (gateway, sidecar của BFF, sidecar của Order) đều cấu hình "thử tối đa 3 lần". Payment bị quá tải và trả lỗi cho mọi request:

| Tầng | Số lần nó gọi xuống tầng dưới cho một request gốc |
|---|---|
| Gateway → BFF | 3 |
| BFF → Order | 3 × 3 = 9 |
| Order → Payment | 9 × 3 = **27** |

Một request của người dùng thành 27 request đập vào đúng service đang quá tải, nhân với hàng nghìn người dùng đang bấm lại. Retry, vốn để chống lỗi tạm thời, trở thành cơ chế khuếch đại sự cố (**retry storm**). Cách xử lý: chỉ retry ở **một** tầng (thường là tầng gần nơi lỗi nhất, nơi biết thao tác có idempotent không), dùng **retry budget** (chỉ cho phép retry chiếm một tỷ lệ nhỏ tổng request), backoff có jitter, và circuit breaker / outlier detection để ngừng gửi tới backend đang hỏng.

**Ngân sách timeout phải giảm dần theo chiều sâu.** Nếu gateway timeout 3 giây nhưng BFF chờ Order tới 5 giây, thì sau giây thứ 3 gateway đã trả `504` cho client, còn BFF và Order vẫn tiếp tục làm việc cho một request **không còn ai chờ**. Quy tắc: timeout ở mỗi tầng trong phải nhỏ hơn tầng ngoài, tính cả số lần retry (ví dụ trong cấu hình Istio ở trên, `timeout: 2s` là ngân sách tổng, `perTryTimeout: 600ms` cho mỗi lần thử). Tốt hơn nữa là **truyền deadline** theo request (gRPC làm sẵn bằng `grpc-timeout`), để mỗi tầng biết còn bao nhiêu thời gian và bỏ cuộc sớm.
:::
:::en
### Retry amplification and timeout budgets: by the numbers

**Retries multiply geometrically.** The call chain: gateway → BFF → Order → Payment. Suppose every layer (the gateway, the BFF's sidecar, the Order's sidecar) is configured for "up to 3 attempts". Payment is overloaded and fails every request:

| Hop | Calls it makes downstream for one original request |
|---|---|
| Gateway → BFF | 3 |
| BFF → Order | 3 × 3 = 9 |
| Order → Payment | 9 × 3 = **27** |

One user request becomes 27 requests hammering exactly the service that's overloaded, multiplied by thousands of users hitting reload. Retries, meant to absorb transient errors, become an incident amplifier (a **retry storm**). The fix: retry at **one** layer only (usually the one closest to the failure, which knows whether the operation is idempotent), use a **retry budget** (retries may only be a small fraction of total requests), back off with jitter, and use circuit breaking / outlier detection to stop sending to a failing backend.

**Timeout budgets must shrink with depth.** If the gateway times out at 3 seconds but the BFF waits up to 5 seconds for Order, then after second 3 the gateway has already returned `504` to the client, while the BFF and Order keep working on a request **nobody is waiting for**. The rule: each inner layer's timeout must be smaller than the outer one's, retries included (e.g. in the Istio config above, `timeout: 2s` is the total budget and `perTryTimeout: 600ms` is per attempt). Better still, **propagate a deadline** with the request (gRPC does this with `grpc-timeout`), so each layer knows how much time is left and gives up early.
:::

```mermaid
flowchart LR
    U["1 user request"] --> G["Gateway, 3 attempts"]
    G -- "3 calls" --> B["BFF sidecar, 3 attempts each"]
    B -- "9 calls" --> O["Order sidecar, 3 attempts each"]
    O -- "27 calls" --> P["Payment, already overloaded"]
    P -. "fix: retry at one layer, retry budget, circuit breaker" .-> O
```

:::vi
## 6. Lỗi hay gặp

- **Nhồi logic nghiệp vụ vào gateway**, biến nó thành monolith mới và nút cổ chai của mọi team.
- **Chỉ phân quyền ở gateway**, tin mọi request nội bộ: một service bị xâm nhập là truy cập được mọi thứ; lỗi IDOR.
- **Service phía sau tin header danh tính mà không đảm bảo chỉ gateway mới gửi được nó**: kẻ tấn công gọi thẳng service (nếu lộ ra ngoài) và tự gắn `X-User-Id`. Cần mTLS hoặc chặn mạng để chỉ gateway gọi được, hoặc gateway chuyển tiếp token đã ký để service tự kiểm tra.
- **Một gateway duy nhất không dự phòng**, hoặc cấu hình gateway sửa tay không qua review.
- **Áp mesh cho 5 service** vì "đang hot", rồi tốn nhiều công vận hành hơn lợi ích.
- **Retry ở app, ở mesh và ở gateway cùng lúc.**
- **Timeout gateway ngắn hơn timeout nội bộ** theo chiều sai (xem [Resilience](#/backend/senior/resilience)).
:::
:::en
## 6. Common mistakes

- **Stuffing business logic into the gateway**, turning it into a new monolith and every team's bottleneck.
- **Authorizing only at the gateway** and trusting all internal requests: one compromised service can reach everything; IDOR bugs.
- **Backends trusting identity headers without guaranteeing only the gateway can send them**: an attacker calls a service directly (if exposed) and sets `X-User-Id` themselves. Use mTLS or network policy so only the gateway can call it, or have the gateway forward a signed token the service verifies.
- **A single gateway with no redundancy**, or gateway config edited by hand without review.
- **Adopting a mesh for 5 services** because it's trendy, then spending more on operations than it returns.
- **Retries in the app, the mesh and the gateway all at once.**
- **Gateway timeouts ordered the wrong way** relative to internal timeouts (see [Resilience](#/backend/senior/resilience)).
:::

:::vi
## 7. Câu hỏi phỏng vấn
:::
:::en
## 7. Interview questions
:::

<details>
<summary>Q1. API gateway và service mesh khác nhau thế nào? Có cần cả hai không? / How do an API gateway and a service mesh differ? Do you need both?</summary>

:::vi
Gateway xử lý traffic north-south ở rìa: client bên ngoài vào hệ thống, tập trung vào xác thực người dùng, rate limit theo API key, routing công khai, TLS, quản lý API cho đối tác. Mesh xử lý traffic east-west giữa các service: mTLS, phân quyền giữa service, retry và timeout đồng nhất, load balancing L7, telemetry. Hệ thống nhiều service thường có cả hai; hệ nhỏ thường chỉ cần gateway cộng thư viện chung trong service. Hai thứ có thể dùng chung công nghệ, ví dụ Envoy làm cả gateway lẫn sidecar.
:::
:::en
A gateway handles north-south traffic at the edge: external clients entering the system, focusing on user authentication, per-API-key rate limiting, public routing, TLS and partner API management. A mesh handles east-west traffic between services: mTLS, service-to-service authorization, uniform retries and timeouts, L7 load balancing and telemetry. Systems with many services usually have both; small ones usually need just a gateway plus a shared library in services. They can share technology, e.g. Envoy as both the gateway and the sidecar.
:::

</details>

<details>
<summary>Q2. Gateway đã xác thực JWT. Service phía sau có cần kiểm tra gì nữa không? / The gateway already validates the JWT. Does the backend service still need to check anything?</summary>

:::vi
Có. Gateway trả lời "đây là ai" nhưng service phải trả lời "người này có được làm việc này với tài nguyên này không", vì chỉ service biết đơn hàng thuộc về ai. Ngoài ra service phải chắc chắn thông tin danh tính đến từ gateway thật: hoặc mạng chỉ cho gateway gọi tới (mTLS, network policy), hoặc service tự xác minh token đã ký được chuyển tiếp. Theo tinh thần zero trust, tôi không tin một request chỉ vì nó đến từ mạng nội bộ.
:::
:::en
Yes. The gateway answers "who is this", but the service must answer "may this person do this to this resource", because only the service knows who owns the order. The service must also be sure the identity really came from the gateway: either the network only lets the gateway reach it (mTLS, network policy), or the service verifies a forwarded signed token itself. In a zero-trust mindset, I don't trust a request just because it came from the internal network.
:::

</details>

<details>
<summary>Q3. Sidecar proxy hoạt động thế nào? / How does a sidecar proxy work?</summary>

:::vi
Mỗi pod có thêm một container proxy, thường là Envoy. Khi pod khởi động, quy tắc iptables (hoặc cơ chế tương tự) chuyển hướng mọi traffic vào và ra của app qua proxy. App gọi `http://payments` như thường; proxy bên gửi tra cấu hình từ control plane để chọn pod đích, áp timeout và retry, mở kết nối mTLS tới proxy bên nhận; proxy bên nhận kiểm tra chứng chỉ và chính sách phân quyền rồi chuyển request cho app qua localhost. Control plane phân phối cấu hình và chứng chỉ cho mọi proxy. Cái giá là thêm hai bước nhảy mỗi lời gọi và tài nguyên cho mỗi pod.
:::
:::en
Each pod gets an extra proxy container, usually Envoy. At pod startup, iptables rules (or similar) redirect all of the app's inbound and outbound traffic through the proxy. The app calls `http://payments` normally; the sending proxy uses config from the control plane to pick a destination pod, applies timeouts and retries, and opens an mTLS connection to the receiving proxy; the receiving proxy checks the certificate and authorization policy, then hands the request to the app over localhost. The control plane distributes config and certificates to every proxy. The cost is two extra hops per call and resources per pod.
:::

</details>

<details>
<summary>Q4. Team muốn thêm logic "gộp dữ liệu cho trang chủ mobile" vào API gateway. Bạn nghĩ sao? / A team wants to add "aggregate data for the mobile home screen" to the API gateway. Your view?</summary>

:::vi
Tôi sẽ phản đối việc đặt nó vào gateway chung. Đó là logic gắn với một màn hình của một client, thay đổi theo nhịp của team mobile; đặt vào gateway sẽ khiến gateway chứa logic nghiệp vụ, mọi thay đổi phải qua team platform, và lỗi ở đó ảnh hưởng mọi client. Tôi đề xuất BFF cho mobile: một service mỏng do team mobile sở hữu, gọi song song các service, có timeout và fallback cho từng phần, nằm sau gateway. Gateway vẫn chỉ lo xác thực, rate limit và routing.
:::
:::en
I'd push back on putting it in the shared gateway. It's logic tied to one screen of one client and changes at the mobile team's pace; putting it in the gateway gives the gateway business logic, routes every change through the platform team, and lets a bug there affect every client. I'd propose a mobile BFF: a thin service owned by the mobile team, calling services in parallel with per-part timeouts and fallbacks, sitting behind the gateway. The gateway keeps doing only authentication, rate limiting and routing.
:::

</details>

<details>
<summary>Q5. Khi nào bạn khuyên KHÔNG dùng service mesh? / When would you advise against a service mesh?</summary>

:::vi
Khi hệ thống có ít service, dùng một hoặc hai ngôn ngữ, chưa có yêu cầu mTLS bắt buộc, và không có team platform để vận hành control plane. Khi đó thư viện chung (timeout, retry, tracing) cộng network policy của Kubernetes và gateway ở rìa là đủ, rẻ hơn nhiều. Mesh thêm độ trễ mỗi bước nhảy, tài nguyên cho proxy và một hệ phân tán nữa phải nâng cấp và debug. Tôi sẽ xem lại khi số service và yêu cầu bảo mật tăng lên.
:::
:::en
When there are few services, one or two languages, no mandatory mTLS requirement, and no platform team to run the control plane. Then a shared library (timeouts, retries, tracing) plus Kubernetes network policies and an edge gateway is enough and much cheaper. A mesh adds per-hop latency, proxy resources and one more distributed system to upgrade and debug. I'd revisit as the number of services and the security requirements grow.
:::

</details>

:::vi
## 8. Tóm tắt

- Gateway: cổng vào north-south; routing, xác thực, rate limit, TLS, quan sát ở rìa.
- Giữ gateway mỏng: không logic nghiệp vụ; gộp dữ liệu theo client thì dùng BFF.
- Phân quyền theo tài nguyên luôn nằm ở service; đừng tin request chỉ vì nó ở mạng nội bộ.
- Service mesh: data plane (proxy, thường là sidecar Envoy) và control plane (chính sách, chứng chỉ).
- Mesh mang lại mTLS, phân quyền giữa service, resilience và telemetry đồng nhất mà không sửa code.
- Cái giá: độ trễ mỗi bước nhảy, tài nguyên, độ phức tạp vận hành; chỉ dùng khi quy mô xứng đáng.
:::
:::en
## 8. Summary

- Gateway: the north-south entry point; routing, authentication, rate limiting, TLS and observability at the edge.
- Keep the gateway thin: no business logic; per-client aggregation belongs in a BFF.
- Resource-level authorization always lives in the service; don't trust a request just because it's internal.
- Service mesh: a data plane (proxies, usually Envoy sidecars) and a control plane (policy, certificates).
- A mesh gives mTLS, service-to-service authorization, uniform resilience and telemetry without code changes.
- The cost: per-hop latency, resources and operational complexity; adopt it only when scale justifies it.
:::
