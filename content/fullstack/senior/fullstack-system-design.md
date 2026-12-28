---
title_vi: "Thiết kế sản phẩm fullstack: thương mại điện tử"
title_en: "Designing a fullstack product: e-commerce"
summary_vi: "Bài tập system design kinh điển cho fullstack senior: thiết kế một trang thương mại điện tử từ trang danh mục đến thanh toán. Bài này đi theo cách trả lời trong phỏng vấn (làm rõ yêu cầu, ước lượng, kiến trúc), rồi mổ xẻ cơ chế bên dưới: request đi qua CDN thế nào, database xử lý hai lệnh giữ hàng đồng thời ra sao, checkout idempotent từng bước, máy trạng thái của đơn hàng và các cuộc đua giữa webhook và job hết hạn, outbox, flash sale và các failure mode."
summary_en: "The classic system design exercise for senior fullstack engineers: design an e-commerce site from catalog pages to checkout. It follows how you'd answer in an interview (clarify, estimate, sketch the architecture), then takes apart the mechanisms underneath: how a request flows through the CDN, how the database handles two concurrent reservations, idempotent checkout step by step, the order state machine and the races between webhooks and expiry jobs, the outbox, flash sales and failure modes."
tags: system-design, e-commerce, architecture, inventory, checkout, caching, fullstack, senior, interview
---

:::vi
## 1. Bắt đầu: làm rõ yêu cầu

Sai lầm phổ biến nhất trong phỏng vấn system design là nhảy ngay vào vẽ hộp. Hãy dành vài phút đầu để thống nhất phạm vi. Phương pháp chung có ở [System design: phương pháp tiếp cận](#/cs-foundations/senior/system-design-basics).

**Yêu cầu chức năng (giả định cho bài này):**

- Duyệt danh mục, tìm kiếm, lọc sản phẩm.
- Trang chi tiết sản phẩm: ảnh, mô tả, biến thể (size, màu), giá, tồn kho, đánh giá.
- Giỏ hàng cho cả khách chưa đăng nhập; gộp giỏ khi đăng nhập.
- Checkout: địa chỉ, phí ship, mã giảm giá, thanh toán online.
- Theo dõi đơn hàng, email thông báo.
- Trang quản trị: quản lý sản phẩm, giá, tồn kho, đơn hàng.

**Yêu cầu phi chức năng:**

- **Đọc nhiều hơn ghi rất nhiều**: phần lớn traffic là xem sản phẩm; chỉ một tỉ lệ nhỏ đặt hàng.
- **Trang sản phẩm phải nhanh và tốt cho SEO** vì ảnh hưởng trực tiếp tới doanh thu và traffic tự nhiên.
- **Không bán quá số hàng tồn (oversell)**, không tính tiền hai lần, không mất đơn.
- **Có đợt cao điểm**: flash sale, ngày lễ, traffic có thể gấp nhiều lần bình thường trong vài phút.
- Sẵn sàng cao cho luồng duyệt và checkout; trang quản trị có thể chấp nhận thấp hơn.

**Câu hỏi nên hỏi người phỏng vấn:** quy mô (số sản phẩm, người dùng hoạt động, đơn mỗi ngày)? Một người bán hay marketplace nhiều người bán? Một quốc gia hay nhiều? Có flash sale không? Team bao nhiêu người? Câu trả lời quyết định độ phức tạp hợp lý: một team 5 người không nên bắt đầu bằng 20 microservice.

Một mẹo trình bày: nói trước với người phỏng vấn rằng bạn sẽ vẽ tổng thể nhanh, rồi **đào sâu vào hai phần khó nhất là tồn kho và thanh toán**. Đó là nơi lộ ra trình độ senior, còn phần catalog thì ai cũng vẽ được.
:::
:::en
## 1. Start by clarifying requirements

The most common system design interview mistake is jumping straight into drawing boxes. Spend the first few minutes agreeing on scope. The general method is in [System design: how to approach it](#/cs-foundations/senior/system-design-basics).

**Functional requirements (assumed for this article):**

- Browse the catalog, search, filter products.
- Product detail page: images, description, variants (size, color), price, stock, reviews.
- A cart for logged-out visitors too; merge carts on login.
- Checkout: address, shipping fee, coupon codes, online payment.
- Order tracking, email notifications.
- Admin: manage products, prices, stock, orders.

**Non-functional requirements:**

- **Far more reads than writes**: most traffic is product browsing; only a small fraction orders.
- **Product pages must be fast and SEO-friendly**, because that directly affects revenue and organic traffic.
- **No overselling**, no double charges, no lost orders.
- **Traffic peaks**: flash sales and holidays can multiply traffic within minutes.
- High availability for browsing and checkout; admin can tolerate less.

**Questions to ask the interviewer:** scale (number of products, active users, orders per day)? Single seller or multi-seller marketplace? One country or many? Flash sales? Team size? The answers decide the appropriate complexity: a 5-person team shouldn't start with 20 microservices.

A presentation tip: tell the interviewer up front that you'll sketch the whole system quickly and then **go deep on the two hardest parts, inventory and payment**. That's where senior-level judgment shows; anyone can draw the catalog.
:::

:::vi
## 2. Ước lượng sơ bộ

Ước lượng để chọn kiến trúc đúng cỡ, không cần chính xác. Ví dụ với **giả định** (nói rõ là giả định khi phỏng vấn): 1 triệu lượt truy cập mỗi ngày, mỗi lượt xem khoảng 10 trang, 2% lượt truy cập đặt hàng.

- Lượt xem trang: khoảng 10 triệu/ngày ≈ 115 trang/giây trung bình. Cao điểm giả sử gấp 10 lần: khoảng 1.000+ trang/giây.
- Đơn hàng: 20.000/ngày ≈ 0,25 đơn/giây trung bình; flash sale có thể lên hàng trăm đơn/giây trong vài phút, **dồn vào cùng vài sản phẩm**.
- Kết luận: luồng đọc cần **cache và CDN mạnh**, gần như không chạm database. Luồng ghi tổng thể nhỏ, một database quan hệ thừa sức, **trừ trường hợp tranh chấp tồn kho của sản phẩm hot**.

Vì sao tranh chấp mới là bài toán thật? Hãy làm một phép tính với **giả định**: mỗi transaction giữ khoá dòng `inventory` khoảng 5ms (từ lúc UPDATE tới lúc COMMIT). Vì các transaction trên **cùng một dòng** phải xếp hàng tuần tự, dòng đó chỉ xử lý được tối đa khoảng 1000 / 5 = 200 lượt giữ hàng mỗi giây, bất kể bạn có bao nhiêu server ứng dụng. Nếu transaction kéo dài 50ms vì gọi thêm việc khác trong lúc giữ khoá, trần rơi xuống còn khoảng 20 lượt/giây. Thêm server lúc này chỉ làm hàng chờ khoá dài hơn.

Đây là điểm quan trọng để thể hiện ở mức senior: **phần khó không phải là throughput tổng mà là tranh chấp (contention) trên một số ít dòng dữ liệu**, và thời gian giữ khoá là biến số quyết định.
:::
:::en
## 2. Back-of-the-envelope estimates

Estimate to size the architecture, not for precision. Example with **assumptions** (say they're assumptions in the interview): 1 million visits per day, about 10 page views per visit, 2% of visits place an order.

- Page views: about 10 million/day ≈ 115 pages/second on average. Assume peaks 10× that: roughly 1,000+ pages/second.
- Orders: 20,000/day ≈ 0.25 orders/second on average; a flash sale can hit hundreds of orders/second for a few minutes, **concentrated on a handful of products**.
- Conclusion: the read path needs **strong caching and a CDN**, almost never touching the database. The write path is small overall and a relational database handles it easily, **except for stock contention on hot products**.

Why is contention the real problem? Do the math with an **assumption**: each transaction holds the `inventory` row lock for about 5ms (from the UPDATE to the COMMIT). Because transactions on **the same row** must queue serially, that row can handle at most about 1000 / 5 = 200 reservations per second, no matter how many application servers you run. If the transaction stretches to 50ms because it does other work while holding the lock, the ceiling falls to about 20 per second. Adding servers then only makes the lock queue longer.

This is the key point to show at senior level: **the hard part isn't total throughput, it's contention on a few rows**, and lock hold time is the variable that decides it.
:::

:::vi
## 3. Kiến trúc tổng thể

Với team vừa phải, bắt đầu bằng **modular monolith**: một codebase backend chia module rõ ràng (catalog, cart, inventory, order, payment, notification), mỗi module sở hữu bảng của mình và chỉ gọi module khác qua interface. Phía trước là frontend Next.js đóng vai BFF (xem [Backend for Frontend](#/fullstack/senior/bff)). Tách service khi có lý do cụ thể như team riêng hoặc nhu cầu scale khác biệt. Xem [Kiểu kiến trúc](#/cs-foundations/senior/architecture-styles).

Sơ đồ dưới đây chia hệ thống thành ba con đường, mỗi con đường có yêu cầu khác nhau:

- **Luồng đọc (duyệt sản phẩm):** CDN → Next.js render (ISR hoặc SSR có cache) → catalog API có Redis cache → PostgreSQL. Tìm kiếm và lọc đi qua search engine, được đồng bộ từ catalog qua sự kiện. Xem [Full-text search](#/backend/middle/search-engine). Yêu cầu: nhanh, chịu được dữ liệu cũ vài giây.
- **Luồng ghi (đặt hàng):** đi thẳng tới backend, không qua cache, dùng transaction và idempotency. Yêu cầu: đúng tuyệt đối, chấp nhận chậm hơn một chút.
- **Luồng bất đồng bộ:** email, cập nhật search index, gửi sang kho vận đi qua **outbox** và message queue. Yêu cầu: không mất, chấp nhận trễ.

Tách ba con đường giúp mỗi phần chọn đúng công cụ: không ai muốn checkout đọc giá từ cache, cũng không ai muốn trang sản phẩm chạm database mỗi lượt xem.
:::
:::en
## 3. High-level architecture

For a moderately sized team, start with a **modular monolith**: one backend codebase with clear modules (catalog, cart, inventory, order, payment, notification), each owning its tables and calling other modules only through interfaces. In front sits a Next.js frontend acting as a BFF (see [Backend for Frontend](#/fullstack/senior/bff)). Split into services when there's a concrete reason, such as a separate team or very different scaling needs. See [Architecture styles](#/cs-foundations/senior/architecture-styles).

The diagram below splits the system into three paths, each with different requirements:

- **Read path (browsing):** CDN → Next.js render (ISR or cached SSR) → catalog API with a Redis cache → PostgreSQL. Search and filtering go through the search engine, synced from the catalog via events. See [Full-text search](#/backend/middle/search-engine). Requirement: fast, tolerates data a few seconds stale.
- **Write path (ordering):** straight to the backend, no caches, with transactions and idempotency. Requirement: strictly correct, can be slightly slower.
- **Async path:** emails, search index updates and fulfillment hand-off go through an **outbox** and a message queue. Requirement: never lost, may be delayed.

Separating the three paths lets each use the right tools: nobody wants checkout reading prices from a cache, and nobody wants product pages hitting the database on every view.
:::

```mermaid
flowchart TD
    U["Browser / mobile app"] --> CDN["CDN: assets, product HTML, images"]
    CDN -- "miss or dynamic" --> BFF["Next.js: SSR/ISR + BFF routes"]
    BFF -- "search, filters" --> SE["Search engine"]
    BFF --> API["Backend: modular monolith"]
    API --> CAT["catalog module + Redis cache"]
    API --> INV["inventory module: stock, reservations"]
    API --> ORD["order module: state machine"]
    API --> PAY["payment module"]
    CAT --> PG[("PostgreSQL")]
    INV --> PG
    ORD --> PG
    PAY -- "create session, refund" --> PSP["Payment provider"]
    PSP -- "webhook" --> PAY
    PG -- "outbox relay" --> MQ["Message queue"]
    MQ --> W["Workers: email, search index, fulfillment"]
    W --> SE
```

:::vi
## 4. Mô hình dữ liệu cho phần khó

Trước khi nói về cơ chế, cần thống nhất dữ liệu. Phần quyết định là cách biểu diễn tồn kho:

- `inventory(variant_id, on_hand, reserved)`: `on_hand` là số hàng thật trong kho, `reserved` là số đang được giữ cho các đơn chưa thanh toán. Số **có thể bán** = `on_hand - reserved`. Tách hai cột thay vì một cột `stock` để giữ hàng mà không mất thông tin: nếu khách bỏ dở, chỉ cần trừ `reserved` lại; không cần nhớ "trước đó kho có bao nhiêu".
- `reservations(order_id, variant_id, qty, status)`: mỗi dòng ghi lại ai đang giữ bao nhiêu. Job giải phóng cần biết chính xác số lượng để trả lại, và cột `status` (`held`, `committed`, `released`) giúp thao tác giải phóng **idempotent**: chạy hai lần không trả hàng hai lần.
- `orders(id, user_id, idem_key, status, total, hold_expires_at)` với **unique `(user_id, idem_key)`**: ràng buộc này là hàng rào cuối cùng chống tạo đơn trùng.
- `payment_events(provider_event_id unique, ...)`: chống xử lý trùng webhook.
- `outbox(id, type, payload, published_at)`: sự kiện chờ gửi.

Tiền lưu bằng số nguyên theo đơn vị nhỏ nhất (hoặc `numeric`), không bao giờ dùng số thực dấu phẩy động, vì phép cộng số thực sinh sai số làm tổng đơn lệch vài đồng so với provider.
:::
:::en
## 4. The data model for the hard parts

Before the mechanisms, agree on the data. The deciding piece is how stock is represented:

- `inventory(variant_id, on_hand, reserved)`: `on_hand` is the physical stock, `reserved` is what's held for unpaid orders. **Sellable** = `on_hand - reserved`. Two columns instead of one `stock` column let you hold stock without losing information: if the customer abandons, just subtract from `reserved`; no need to remember "how much there was before".
- `reservations(order_id, variant_id, qty, status)`: each row records who holds how much. The release job needs the exact quantity to give back, and the `status` column (`held`, `committed`, `released`) makes release **idempotent**: running it twice doesn't return stock twice.
- `orders(id, user_id, idem_key, status, total, hold_expires_at)` with a **unique `(user_id, idem_key)`**: this constraint is the last line of defense against duplicate orders.
- `payment_events(provider_event_id unique, ...)`: prevents processing a webhook twice.
- `outbox(id, type, payload, published_at)`: events waiting to be published.

Money is stored as integers in the smallest currency unit (or `numeric`), never floating point, because float addition introduces rounding errors that leave order totals a few units off from the provider's.
:::

```sql
CREATE TABLE inventory (
  variant_id  text PRIMARY KEY,
  on_hand     int NOT NULL CHECK (on_hand >= 0),
  reserved    int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  CHECK (reserved <= on_hand)               -- the database itself refuses to oversell
);

CREATE TABLE orders (
  id               uuid PRIMARY KEY,
  user_id          uuid NOT NULL,
  idem_key         text NOT NULL,
  status           text NOT NULL,           -- pending_payment, paid, expired, ...
  total_minor      bigint NOT NULL,         -- money in minor units, never float
  hold_expires_at  timestamptz NOT NULL,
  UNIQUE (user_id, idem_key)
);

CREATE TABLE reservations (
  order_id    uuid REFERENCES orders(id),
  variant_id  text REFERENCES inventory(variant_id),
  qty         int NOT NULL,
  status      text NOT NULL DEFAULT 'held', -- held, committed, released
  PRIMARY KEY (order_id, variant_id)
);
```

:::vi
## 5. Trang sản phẩm: request đi qua những tầng nào

Trang sản phẩm vừa cần **nhanh, cache được, tốt cho SEO**, vừa có phần **động và cá nhân**: tồn kho, giá khuyến mãi, giỏ hàng trên header, gợi ý. Giải pháp là **tách phần chung và phần động**, và hiểu chính xác request đi qua các tầng thế nào.

**Phần chung** (tên, ảnh, mô tả, giá niêm yết, đánh giá tổng hợp) được trả với header kiểu `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` (con số là ví dụ). Khi một request tới CDN:

1. CDN tính **cache key** (thường là URL, cộng các header được khai báo trong `Vary`). Vì thế phần chung tuyệt đối không được phụ thuộc cookie: nếu HTML khác nhau theo người dùng mà vẫn cache `public`, người sau sẽ thấy dữ liệu của người trước.
2. **Fresh hit** (bản cache còn trong 60 giây): trả ngay từ edge, origin không biết request này tồn tại.
3. **Stale hit** (quá 60 giây nhưng còn trong cửa sổ `stale-while-revalidate`): trả bản cũ ngay cho người dùng, đồng thời CDN gửi **một** request nền về origin để lấy bản mới. Người dùng không phải chờ, origin chỉ nhận một request cho mỗi edge.
4. **Miss**: CDN chuyển request về Next.js, Next.js gọi catalog API (Redis cache, rồi mới tới PostgreSQL), render HTML, CDN lưu lại rồi trả về.
5. **Khi admin sửa sản phẩm**: catalog ghi sự kiện `product.updated` vào outbox; worker gọi revalidate của Next.js và API purge của CDN cho đúng URL đó. Nhờ vậy có thể đặt TTL dài mà vẫn cập nhật nhanh.

Một chi tiết đáng nói: nhiều CDN có cơ chế **gộp request (request collapsing)**: khi nhiều request cùng miss một key, chỉ một request đi về origin. Không có cơ chế này (hoặc ở tầng Redis tự viết), một trang hot vừa hết hạn có thể làm hàng trăm request cùng lúc đập vào database, gọi là **cache stampede**. Chi tiết ở [Cache nhiều tầng](#/fullstack/middle/multi-layer-caching).

**Phần động** (tồn kho chính xác, giá theo người dùng, giỏ hàng, "bạn đã xem") được tải phía client sau khi trang hiển thị, qua API `private, no-store` hoặc `no-cache`, hoặc stream bằng Suspense trong một response không được cache dùng chung. Hiển thị skeleton giữ chỗ để không gây layout shift. Về các chế độ render xem [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr).

Hai quy tắc rút ra:
- **Tồn kho trên trang sản phẩm chỉ mang tính tham khảo** ("còn hàng", "sắp hết"); có thể cũ vài giây. Kiểm tra chính xác chỉ xảy ra ở checkout.
- **Giá cuối cùng luôn tính lại ở server khi checkout**, vì bản HTML khách đang xem có thể là bản stale.

**Trang danh mục và tìm kiếm**: bộ lọc tạo ra rất nhiều tổ hợp URL; chuẩn hoá thứ tự tham số để các URL tương đương dùng chung một cache key, cache các tổ hợp phổ biến, phân trang bằng cursor, giữ trạng thái bộ lọc trong URL. Xem [Phân trang end-to-end](#/fullstack/junior/pagination-e2e).
:::
:::en
## 5. The product page: which layers a request passes through

The product page must be **fast, cacheable and SEO-friendly**, yet it has **dynamic, personal parts**: stock, promotional prices, the header cart, recommendations. The solution is to **split shared from dynamic**, and to understand exactly how a request moves through the layers.

**The shared part** (name, images, description, list price, aggregate rating) is served with a header such as `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` (the numbers are examples). When a request reaches the CDN:

1. The CDN computes the **cache key** (usually the URL, plus any headers listed in `Vary`). So the shared part must never depend on cookies: if the HTML differs per user yet is cached `public`, the next visitor sees the previous visitor's data.
2. **Fresh hit** (the copy is within its 60 seconds): served from the edge; the origin never knows the request happened.
3. **Stale hit** (older than 60 seconds but inside the `stale-while-revalidate` window): the stale copy is served immediately, and the CDN sends **one** background request to the origin for a fresh copy. The user doesn't wait, and the origin gets one request per edge.
4. **Miss**: the CDN forwards to Next.js, which calls the catalog API (Redis cache first, then PostgreSQL), renders HTML; the CDN stores and returns it.
5. **When an admin edits a product**: the catalog writes a `product.updated` event to the outbox; a worker calls Next.js revalidation and the CDN purge API for exactly that URL. That lets you use long TTLs and still update quickly.

A detail worth mentioning: many CDNs do **request collapsing**: when many requests miss the same key, only one goes to the origin. Without it (or in a hand-rolled Redis layer), a hot page that just expired can send hundreds of simultaneous requests to the database, a **cache stampede**. Details in [Multi-layer caching](#/fullstack/middle/multi-layer-caching).

**The dynamic parts** (exact stock, per-user price, cart, "recently viewed") load on the client after the page shows, via `private, no-store` or `no-cache` APIs, or stream with Suspense in a response that isn't shared-cached. Use skeletons to avoid layout shift. For render modes see [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr).

Two rules follow:
- **Stock on the product page is advisory** ("in stock", "only a few left"); it may be seconds stale. The exact check happens only at checkout.
- **The final price is always recomputed on the server at checkout**, because the HTML the customer is looking at may be a stale copy.

**Category and search pages**: filters produce huge numbers of URL combinations; normalize parameter order so equivalent URLs share one cache key, cache popular combinations, paginate with cursors, and keep filter state in the URL. See [Pagination end to end](#/fullstack/junior/pagination-e2e).
:::

:::vi
## 6. Giỏ hàng

- **Khách chưa đăng nhập**: giỏ hàng gắn với một ID ẩn danh trong cookie, dữ liệu lưu ở server (Redis với TTL vài tuần, hoặc database). Có thể lưu tạm ở `localStorage` để hiển thị nhanh, nhưng nguồn sự thật nên ở server để dùng được trên nhiều tab và để phân tích giỏ hàng bị bỏ.
- **Khi đăng nhập**: gộp giỏ ẩn danh vào giỏ của tài khoản. Phải định nghĩa quy tắc (cùng sản phẩm thì cộng số lượng hay lấy giá trị lớn hơn, có giới hạn theo tồn kho không). Gộp phải idempotent vì người dùng có thể đăng nhập ở hai tab cùng lúc: cách đơn giản là gộp xong thì đánh dấu giỏ ẩn danh `merged_into = user_id`, lần gộp thứ hai thấy cờ này thì bỏ qua.
- **Giỏ hàng không giữ hàng.** Thêm vào giỏ không trừ tồn kho. Lý do: tỉ lệ bỏ giỏ thường rất cao, và nếu giữ hàng cho mọi giỏ thì kẻ xấu (hoặc người dùng bình thường) có thể khoá hết hàng mà không mua. Giá trong giỏ hiển thị theo giá hiện tại, không phải giá lúc thêm.
- **Cập nhật lạc quan (optimistic UI)** cho thêm, xoá, sửa số lượng để giao diện phản hồi ngay, rồi đồng bộ lại theo response của server.
:::
:::en
## 6. The cart

- **Logged-out visitors**: the cart is tied to an anonymous ID in a cookie, with data stored server-side (Redis with a TTL of a few weeks, or the database). You may mirror it in `localStorage` for fast display, but the source of truth should be the server, so it works across tabs and supports abandoned-cart analysis.
- **On login**: merge the anonymous cart into the account's cart. Define the rules (same product: add quantities or take the larger, cap by stock or not). The merge must be idempotent because the user may log in from two tabs at once: a simple approach is to mark the anonymous cart `merged_into = user_id` after merging, so a second merge sees the flag and skips.
- **The cart doesn't reserve stock.** Adding to cart doesn't decrement inventory. The reason: cart abandonment is typically very high, and reserving for every cart would let bad actors (or ordinary users) lock up all the stock without buying. Cart prices show current prices, not the price when added.
- **Optimistic UI** for add, remove and quantity changes so the interface responds instantly, then reconcile with the server's response.
:::

:::vi
## 7. Giữ hàng: chuyện gì xảy ra bên trong database

Mục tiêu: hai người cùng mua món hàng cuối cùng thì đúng một người thành công.

**Cách sai: đọc, kiểm tra, rồi ghi.** Code `SELECT on_hand - reserved` → nếu đủ thì `UPDATE reserved = reserved + 1`. Với kho còn 1 sản phẩm, hai transaction A và B chạy đồng thời:

| Thời điểm | Transaction A | Transaction B | `reserved` (on_hand = 1) |
|---|---|---|---|
| t1 | SELECT: còn 1 | | 0 |
| t2 | | SELECT: còn 1 | 0 |
| t3 | UPDATE reserved = 1, COMMIT | | 1 |
| t4 | | UPDATE reserved = 2, COMMIT | 2 → oversell |

Lỗi nằm ở khoảng hở giữa đọc và ghi: B quyết định dựa trên dữ liệu đã cũ ở t4. Mức isolation mặc định của PostgreSQL (READ COMMITTED) không ngăn được kịch bản này.

**Cách đúng: một câu UPDATE có điều kiện.**

```
UPDATE inventory SET reserved = reserved + :qty
WHERE variant_id = :id AND on_hand - reserved >= :qty
```

Từng bước bên trong PostgreSQL ở mức READ COMMITTED:

1. A tìm dòng, kiểm tra điều kiện (`1 - 0 >= 1`: đúng), lấy **khoá ghi trên dòng (row lock)**, tạo phiên bản dòng mới với `reserved = 1`.
2. B tìm tới cùng dòng, thấy dòng đang bị A khoá, nên **chờ**. B không đọc số liệu rồi tự quyết như ở cách sai.
3. A COMMIT, khoá được nhả.
4. B được đánh thức. Điểm mấu chốt: PostgreSQL **đánh giá lại điều kiện WHERE trên phiên bản dòng mới nhất** vừa được commit (`1 - 1 >= 1`: sai). Dòng không còn khớp, nên B cập nhật 0 dòng.
5. Ứng dụng thấy `rowCount = 0` và báo hết hàng.

| Thời điểm | Transaction A | Transaction B | `reserved` |
|---|---|---|---|
| t1 | UPDATE khớp, giữ row lock | | 0 → 1 (chưa commit) |
| t2 | | UPDATE chờ row lock | |
| t3 | COMMIT | | 1 |
| t4 | | Đánh giá lại WHERE: 0 dòng | 1 ✅ |

Kiểm tra và ghi giờ là **một thao tác nguyên tử** do database đảm bảo. Ràng buộc `CHECK (reserved <= on_hand)` là lưới an toàn thứ hai: kể cả khi có code nào đó viết sai, database vẫn từ chối. MySQL InnoDB cho kết quả tương tự vì UPDATE luôn đọc bản mới nhất đã commit và khoá dòng. Ở mức REPEATABLE READ hoặc SERIALIZABLE của PostgreSQL, B sẽ nhận lỗi serialization thay vì 0 dòng, và ứng dụng phải retry. Các lựa chọn khác như `SELECT ... FOR UPDATE` hay optimistic locking bằng cột version có ở [Ghi đồng thời: optimistic và pessimistic locking](#/backend/middle/concurrency-control).

**Giỏ có nhiều sản phẩm và deadlock.** Đơn X chứa áo rồi quần, đơn Y chứa quần rồi áo. X khoá dòng áo, Y khoá dòng quần; X chờ quần, Y chờ áo: **deadlock**. PostgreSQL phát hiện và huỷ một trong hai transaction, nhưng khách đó nhận lỗi vô lý. Cách chữa: luôn khoá theo **thứ tự cố định**, ví dụ sắp xếp dòng theo `variant_id` trước khi UPDATE. Khi mọi transaction cùng đi theo một thứ tự, không thể có vòng chờ. Tất cả dòng nằm trong một transaction: một dòng thiếu hàng thì rollback toàn bộ và báo khách sản phẩm nào hết.
:::
:::en
## 7. Reserving stock: what happens inside the database

The goal: when two people buy the last unit, exactly one succeeds.

**The wrong way: read, check, then write.** The code runs `SELECT on_hand - reserved` → if enough, `UPDATE reserved = reserved + 1`. With 1 unit left, transactions A and B run concurrently:

| Time | Transaction A | Transaction B | `reserved` (on_hand = 1) |
|---|---|---|---|
| t1 | SELECT: 1 left | | 0 |
| t2 | | SELECT: 1 left | 0 |
| t3 | UPDATE reserved = 1, COMMIT | | 1 |
| t4 | | UPDATE reserved = 2, COMMIT | 2 → oversold |

The bug is the gap between read and write: at t4, B acts on stale data. PostgreSQL's default isolation (READ COMMITTED) doesn't prevent this.

**The right way: one conditional UPDATE.**

```
UPDATE inventory SET reserved = reserved + :qty
WHERE variant_id = :id AND on_hand - reserved >= :qty
```

Step by step inside PostgreSQL at READ COMMITTED:

1. A finds the row, checks the condition (`1 - 0 >= 1`: true), takes the **row lock**, and creates a new row version with `reserved = 1`.
2. B reaches the same row, sees it locked by A, and **waits**. B does not read a number and decide on its own as in the wrong version.
3. A commits and releases the lock.
4. B wakes up. The crux: PostgreSQL **re-evaluates the WHERE condition against the newest committed row version** (`1 - 1 >= 1`: false). The row no longer matches, so B updates 0 rows.
5. The application sees `rowCount = 0` and reports out of stock.

| Time | Transaction A | Transaction B | `reserved` |
|---|---|---|---|
| t1 | UPDATE matches, holds row lock | | 0 → 1 (uncommitted) |
| t2 | | UPDATE waits for row lock | |
| t3 | COMMIT | | 1 |
| t4 | | Re-evaluates WHERE: 0 rows | 1 ✅ |

Check and write are now **one atomic operation** guaranteed by the database. The `CHECK (reserved <= on_hand)` constraint is a second safety net: even if some code is written wrong, the database refuses. MySQL InnoDB behaves similarly, because an UPDATE always reads the latest committed version and locks the row. At PostgreSQL's REPEATABLE READ or SERIALIZABLE, B would get a serialization error instead of 0 rows, and the application must retry. Alternatives such as `SELECT ... FOR UPDATE` or optimistic locking with a version column are in [Concurrent writes: optimistic and pessimistic locking](#/backend/middle/concurrency-control).

**Multi-item carts and deadlocks.** Order X contains a shirt then trousers; order Y contains trousers then a shirt. X locks the shirt row, Y locks the trousers row; X waits for trousers, Y waits for the shirt: a **deadlock**. PostgreSQL detects it and aborts one transaction, but that customer gets a nonsensical error. The fix: always lock in a **fixed order**, e.g. sort lines by `variant_id` before updating. When every transaction follows the same order, a wait cycle is impossible. All lines live in one transaction: if one line is short, roll back everything and tell the customer which product ran out.
:::

:::vi
## 8. Checkout từng bước

**Mục tiêu:** không bán quá số lượng, không tính tiền hai lần, không mất đơn, không khoá hàng quá lâu khi khách bỏ dở. Sơ đồ tuần tự dưới đây là luồng đầy đủ; từng bước được giải thích ngay sau.
:::
:::en
## 8. Checkout step by step

**Goals:** never oversell, never double-charge, never lose an order, and don't lock stock too long when customers abandon. The sequence diagram below is the full flow; each step is explained right after.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend
    participant D as PostgreSQL
    participant P as Payment provider
    participant W as Outbox worker
    C->>B: POST /checkout with Idempotency-Key
    B->>D: BEGIN, insert order pending_payment (claims key)
    B->>D: conditional UPDATE per line, sorted by variant_id
    B->>D: insert reservations and outbox row, COMMIT
    B->>P: create payment session, key = order id
    P-->>B: session url
    B-->>C: order id and redirect url
    C->>P: customer pays on provider page
    P->>B: webhook payment succeeded (signed)
    B->>D: dedupe event id, set paid where status is pending_payment
    B-->>P: 200 OK
    D-->>W: outbox row order.paid
    W->>W: send email, notify fulfillment
```

:::vi
1. **Client sinh idempotency key** (một UUID) khi trang checkout mở ra, và gửi lại **cùng key** nếu người dùng bấm lại hoặc mạng retry. Key gắn với một ý định mua, không phải một request.
2. **Server mở transaction và chèn order trước tiên**, với `status = pending_payment` và key đó. Đây là bước "nhận chỗ": nếu hai request cùng key chạy song song, request thứ hai bị chặn ở unique index `(user_id, idem_key)` cho tới khi request đầu commit, rồi nhận lỗi trùng khoá. Server bắt lỗi đó và trả về order đã có. Vì bước này đứng trước phần giữ hàng, request trùng không bao giờ chạm vào dòng `inventory`.
3. **Tính lại giá và phí từ database**, không tin bất kỳ con số nào client gửi. Mã giảm giá được kiểm tra ở đây.
4. **Giữ hàng từng dòng** bằng UPDATE có điều kiện theo thứ tự `variant_id` (mục 7), ghi `reservations`, đặt `hold_expires_at` (ví dụ 15 phút), ghi sự kiện `order.created` vào outbox, rồi **COMMIT**. Transaction này chỉ có câu lệnh database, không có lời gọi mạng: thời gian giữ khoá tính bằng mili giây.
5. **Tạo phiên thanh toán sau khi commit**, dùng order id làm idempotency key với provider. Vì sao không làm trong transaction? Gọi provider có thể mất hàng trăm mili giây hoặc treo, và suốt thời gian đó row lock của sản phẩm hot bị giữ (mục 2). Nếu bước này lỗi, order vẫn ở `pending_payment` với hàng đang giữ; client gọi lại "thanh toán" và nhờ idempotency key, provider không tạo phiên thứ hai.
6. **Khách thanh toán ở trang của provider.** Server không bao giờ chạm vào số thẻ.
7. **Webhook tới**: xác minh chữ ký, chèn `provider_event_id` vào `payment_events` (trùng thì trả 200 và dừng, vì provider có thể gửi lại một webhook nhiều lần), kiểm tra số tiền và tiền tệ khớp với order, rồi chuyển trạng thái bằng **compare-and-set**: `UPDATE orders SET status = 'paid' WHERE id = :id AND status = 'pending_payment'`. Cùng transaction đó: `on_hand -= qty`, `reserved -= qty`, reservation thành `committed`, ghi `order.paid` vào outbox. Trả 200 nhanh; việc nặng để worker làm. Chi tiết ở [Tích hợp thanh toán và webhook](#/fullstack/middle/payments-webhooks).
8. **Không bao giờ coi redirect về trang "thành công" là bằng chứng đã trả tiền.** Người dùng có thể đóng tab trước khi redirect, hoặc tự gõ URL. Trang thành công chỉ đọc trạng thái order; nguồn sự thật là webhook (và job đối soát nếu webhook mất).
:::
:::en
1. **The client generates an idempotency key** (a UUID) when the checkout page opens, and resends **the same key** if the user clicks again or the network retries. The key belongs to one purchase intent, not one request.
2. **The server opens a transaction and inserts the order first**, with `status = pending_payment` and that key. This is the "claim": if two requests with the same key run in parallel, the second blocks on the unique index `(user_id, idem_key)` until the first commits, then gets a duplicate-key error. The server catches it and returns the existing order. Because this step comes before the reservation, a duplicate request never touches the `inventory` rows.
3. **Recompute prices and fees from the database**, trusting no number the client sends. Coupons are validated here.
4. **Reserve each line** with the conditional UPDATE in `variant_id` order (section 7), write `reservations`, set `hold_expires_at` (say 15 minutes), write an `order.created` outbox event, then **COMMIT**. This transaction contains only database statements, no network calls: locks are held for milliseconds.
5. **Create the payment session after the commit**, with the order id as the provider idempotency key. Why not inside the transaction? The provider call can take hundreds of milliseconds or hang, and the hot product's row lock would be held the whole time (section 2). If this step fails, the order stays `pending_payment` with stock held; the client retries "pay", and thanks to the idempotency key the provider doesn't create a second session.
6. **The customer pays on the provider's page.** The server never touches card numbers.
7. **The webhook arrives**: verify the signature, insert `provider_event_id` into `payment_events` (on duplicate, return 200 and stop, since providers may deliver a webhook more than once), check amount and currency match the order, then transition with **compare-and-set**: `UPDATE orders SET status = 'paid' WHERE id = :id AND status = 'pending_payment'`. In the same transaction: `on_hand -= qty`, `reserved -= qty`, reservations become `committed`, and `order.paid` goes into the outbox. Return 200 quickly; heavy work goes to workers. Details in [Payment integration and webhooks](#/fullstack/middle/payments-webhooks).
8. **Never treat the redirect to the "success" page as proof of payment.** The user may close the tab before the redirect, or type the URL. The success page only reads the order's status; the source of truth is the webhook (plus a reconciliation job if webhooks are lost).
:::

```ts
// Checkout: claim the idempotency key, price on the server, reserve atomically, no network calls inside the transaction
export async function checkout(userId: string, cartId: string, idemKey: string) {
  let order
  try {
    order = await db.transaction(async (tx) => {
      const cart = await carts.load(tx, cartId, userId)
      const priced = await pricing.price(tx, cart.items, cart.couponCode) // never trust client prices

      // 1. Claim the key first: a concurrent duplicate blocks here, then fails on the unique index
      const created = await orders.insert(tx, {
        userId, idemKey, status: 'pending_payment', totalMinor: priced.totalMinor,
        holdExpiresAt: new Date(Date.now() + 15 * 60_000),
      })

      // 2. Reserve in a fixed order to avoid deadlocks
      const lines = [...priced.items].sort((a, b) => a.variantId.localeCompare(b.variantId))
      for (const line of lines) {
        const r = await tx.query(
          `UPDATE inventory SET reserved = reserved + $2
           WHERE variant_id = $1 AND on_hand - reserved >= $2`,
          [line.variantId, line.qty],
        )
        if (r.rowCount === 0) throw new OutOfStockError(line.variantId) // whole transaction rolls back
        await reservations.insert(tx, { orderId: created.id, variantId: line.variantId, qty: line.qty })
      }

      await outbox.add(tx, 'order.created', { orderId: created.id })
      return created
    })
  } catch (err) {
    if (isUniqueViolation(err)) return orders.findByIdempotencyKey(userId, idemKey) // same click retried
    throw err
  }

  // 3. Outside the transaction: the provider call may be slow, so no row lock is held during it
  const session = await psp.createSession({ orderId: order.id, amount: order.totalMinor }, { idempotencyKey: order.id })
  return { orderId: order.id, redirectUrl: session.url }
}
```

:::vi
## 9. Máy trạng thái của đơn hàng

Một order đi qua nhiều trạng thái, và **nhiều tác nhân độc lập** cùng muốn đổi trạng thái của nó: webhook của provider, job hết hạn, khách bấm huỷ, admin, hệ thống kho vận. Nếu mỗi nơi tự `SET status = ...` tuỳ ý, sớm muộn sẽ có đơn vừa `expired` vừa bị giao hàng. Vì vậy ta định nghĩa rõ **trạng thái nào được chuyển sang trạng thái nào**, như sơ đồ dưới đây, và mọi thay đổi đều phải đi qua đúng một hàm kiểm tra bảng chuyển trạng thái.
:::
:::en
## 9. The order state machine

An order passes through many states, and **several independent actors** want to change it: the provider's webhook, the expiry job, the customer clicking cancel, admins, the fulfillment system. If each one freely runs `SET status = ...`, sooner or later an order will be both `expired` and shipped. So we define explicitly **which state may move to which**, as in the diagram below, and every change goes through a single function that checks the transition table.
:::

```mermaid
stateDiagram-v2
    [*] --> pending_payment : checkout, stock reserved
    pending_payment --> paid : payment webhook
    pending_payment --> expired : hold timeout, stock released
    pending_payment --> cancelled : customer cancels, stock released
    expired --> paid : late payment, re-reserve succeeded
    expired --> refund_pending : late payment, no stock left
    paid --> fulfilling : sent to warehouse
    fulfilling --> shipped : carrier picked up
    shipped --> delivered : carrier confirms
    paid --> refund_pending : cancel before shipping
    refund_pending --> refunded : refund webhook
    delivered --> [*]
    refunded --> [*]
    cancelled --> [*]
```

:::vi
**Thực thi bằng compare-and-set.** Mỗi chuyển trạng thái là một câu `UPDATE orders SET status = :to WHERE id = :id AND status = :from`. Nếu `rowCount = 0`, nghĩa là ai đó đã đổi trạng thái trước; hàm đọc lại trạng thái hiện tại và quyết định tiếp. Database đảm bảo trong hai bên cùng chuyển từ một trạng thái, chỉ một bên thắng, đúng như cơ chế đánh giá lại WHERE ở mục 7.

**Cuộc đua kinh điển: webhook và job hết hạn tới cùng lúc.** Order hết hạn giữ hàng lúc 10:15:00. Khách trả tiền lúc 10:14:59, webhook tới lúc 10:15:02. Job hết hạn chạy lúc 10:15:01.

| Thời điểm | Sự kiện | Câu lệnh | Kết quả |
|---|---|---|---|
| 10:15:01 | Job hết hạn | `SET expired WHERE status = 'pending_payment'` | 1 dòng, trả hàng về kho |
| 10:15:02 | Webhook thành công | `SET paid WHERE status = 'pending_payment'` | 0 dòng |
| 10:15:02 | Webhook đọc lại | trạng thái là `expired` | đi nhánh "thanh toán muộn" |
| 10:15:02 | Thử giữ hàng lại | UPDATE có điều kiện | còn hàng → `paid`; hết → `refund_pending` |

Không có cơ chế này, webhook sẽ ghi đè `paid` lên một đơn mà hàng đã được trả về kho và có thể đã bán cho người khác: oversell ẩn. Có CAS, trường hợp biên này hiện ra thành một nhánh rõ ràng trong code, có metric theo dõi.

Để trường hợp này hiếm hơn: đặt thời hạn giữ hàng dài hơn thời gian sống tối đa của phiên thanh toán ở provider, hoặc chủ động huỷ phiên thanh toán khi reservation hết hạn nếu provider hỗ trợ.

**Job hết hạn hoạt động thế nào.** Chạy định kỳ, chọn từng lô order quá hạn bằng `SELECT ... WHERE status = 'pending_payment' AND hold_expires_at < now() ORDER BY hold_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED`. `SKIP LOCKED` cho phép chạy nhiều instance của job song song mà không giẫm chân nhau: dòng nào đang bị instance khác (hoặc webhook) khoá thì bỏ qua. Với mỗi order, trong cùng transaction: chuyển `expired` bằng CAS, trừ `reserved` theo từng dòng `reservations` còn `held`, rồi đánh dấu chúng `released`.
:::
:::en
**Enforce it with compare-and-set.** Each transition is `UPDATE orders SET status = :to WHERE id = :id AND status = :from`. If `rowCount = 0`, someone changed the state first; the function re-reads the current state and decides what to do. The database guarantees that when two parties transition from the same state, only one wins, exactly like the WHERE re-evaluation in section 7.

**The classic race: webhook and expiry job at the same moment.** The hold expires at 10:15:00. The customer pays at 10:14:59, the webhook arrives at 10:15:02. The expiry job runs at 10:15:01.

| Time | Event | Statement | Result |
|---|---|---|---|
| 10:15:01 | Expiry job | `SET expired WHERE status = 'pending_payment'` | 1 row, stock released |
| 10:15:02 | Success webhook | `SET paid WHERE status = 'pending_payment'` | 0 rows |
| 10:15:02 | Webhook re-reads | state is `expired` | takes the "late payment" branch |
| 10:15:02 | Try to re-reserve | conditional UPDATE | stock left → `paid`; none → `refund_pending` |

Without this, the webhook would overwrite `paid` onto an order whose stock was already returned and possibly sold to someone else: a hidden oversell. With CAS, the edge case surfaces as an explicit branch in code, tracked with a metric.

To make it rarer: set the hold longer than the provider's maximum payment session lifetime, or actively cancel the payment session when the reservation expires, if the provider supports it.

**How the expiry job works.** It runs periodically and selects batches of overdue orders with `SELECT ... WHERE status = 'pending_payment' AND hold_expires_at < now() ORDER BY hold_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED`. `SKIP LOCKED` lets several job instances run in parallel without stepping on each other: rows locked by another instance (or a webhook) are skipped. For each order, in one transaction: CAS to `expired`, subtract `reserved` for each `reservations` row still `held`, then mark them `released`.
:::

```ts
// One place that owns every status change
const ALLOWED: Record<string, string[]> = {
  pending_payment: ['paid', 'expired', 'cancelled'],
  expired: ['paid', 'refund_pending'],
  paid: ['fulfilling', 'refund_pending'],
  fulfilling: ['shipped'],
  shipped: ['delivered'],
  refund_pending: ['refunded'],
}

export async function transition(tx: Tx, orderId: string, from: string, to: string): Promise<boolean> {
  if (!ALLOWED[from]?.includes(to)) throw new Error(`illegal transition ${from} -> ${to}`)
  const r = await tx.query(
    `UPDATE orders SET status = $3 WHERE id = $1 AND status = $2`,
    [orderId, from, to],
  )
  return r.rowCount === 1 // false: someone else moved it first, caller re-reads and decides
}
```

:::vi
## 10. Outbox: vì sao không gửi email ngay trong request

Sau khi order chuyển `paid`, cần gửi email, báo kho vận, cập nhật analytics. Cách ngây thơ là commit rồi gọi luôn email service. Hai kiểu hỏng:

- **Commit xong, process chết trước khi gửi**: đơn đã trả tiền nhưng không ai báo kho. Mất sự kiện.
- **Gửi trước, rồi commit thất bại**: khách nhận email xác nhận cho một đơn không tồn tại.

Database và message queue là hai hệ thống riêng, không có transaction chung. **Outbox pattern** giải quyết bằng cách chỉ dùng một hệ thống tại thời điểm quyết định:

1. Trong **cùng transaction** với thay đổi nghiệp vụ, chèn một dòng vào bảng `outbox` (`order.paid`, payload). Hai thứ cùng commit hoặc cùng rollback.
2. Một **relay** (worker) định kỳ đọc các dòng chưa gửi (`published_at IS NULL`, có thể dùng `FOR UPDATE SKIP LOCKED` để chạy nhiều relay), đẩy lên message queue, rồi đánh dấu `published_at`.
3. Nếu relay chết sau khi đẩy nhưng trước khi đánh dấu, lần sau nó đẩy lại: **at-least-once**. Vì vậy consumer phải idempotent, ví dụ email worker lưu `event_id` đã xử lý và bỏ qua lần trùng.

Kết quả: không mất sự kiện khi đơn đã tạo, không gửi email cho đơn bị rollback, đổi lại có độ trễ nhỏ và phải chịu bản tin trùng. Xem [Giao dịch phân tán: saga, outbox](#/backend/senior/distributed-transactions).
:::
:::en
## 10. The outbox: why not send the email inside the request

After an order becomes `paid`, you need to send an email, notify fulfillment, update analytics. The naive approach commits and then calls the email service. Two failure modes:

- **Commit succeeds, the process dies before sending**: the order is paid but nobody tells the warehouse. Lost event.
- **Send first, then the commit fails**: the customer gets a confirmation for an order that doesn't exist.

The database and the message queue are separate systems with no shared transaction. The **outbox pattern** solves this by using only one system at the moment of decision:

1. In **the same transaction** as the business change, insert a row into the `outbox` table (`order.paid`, payload). Both commit or both roll back.
2. A **relay** (worker) periodically reads unpublished rows (`published_at IS NULL`, optionally with `FOR UPDATE SKIP LOCKED` so several relays can run), pushes them to the message queue, then sets `published_at`.
3. If the relay dies after pushing but before marking, it pushes again next time: **at-least-once**. So consumers must be idempotent, e.g. the email worker records processed `event_id`s and skips duplicates.

Result: no event is lost once an order exists, no email goes out for a rolled-back order, at the cost of a small delay and having to tolerate duplicates. See [Distributed transactions: saga, outbox](#/backend/senior/distributed-transactions).
:::

:::vi
## 11. Flash sale: khi hàng nghìn người cùng mua một sản phẩm

Flash sale tạo **hot row**: hàng nghìn transaction cùng cập nhật một dòng `inventory`. Như phép tính ở mục 2, dòng đó xử lý tuần tự, nên request xếp hàng chờ khoá. Chuỗi sụp đổ điển hình: độ trễ tăng → mỗi request giữ một connection database lâu hơn → connection pool cạn → các request **không liên quan** (xem trang, đăng nhập) cũng không lấy được connection → cả trang sập. Hot row ở một sản phẩm kéo đổ toàn hệ thống.

Sơ đồ dưới đây là kiến trúc giảm tải nhiều lớp; mỗi lớp loại bớt traffic trước khi tới lớp đắt hơn phía sau.
:::
:::en
## 11. Flash sales: thousands of people buying one product

A flash sale creates a **hot row**: thousands of transactions updating the same `inventory` row. As computed in section 2, the row is processed serially, so requests queue for the lock. The typical collapse: latency rises → each request holds a database connection longer → the connection pool runs dry → **unrelated** requests (browsing, login) can't get a connection either → the whole site goes down. A hot row on one product takes out the entire system.

The diagram below is a layered load-shedding architecture; each layer removes traffic before it reaches the more expensive layer behind it.
:::

```mermaid
flowchart LR
    U["Buyers"] --> CDN["CDN: product page fully cached"]
    CDN --> WR["Virtual waiting room: admit N per second"]
    WR --> RL["Rate limit per user, bot checks"]
    RL --> R["Redis Lua: check and decrement slots"]
    R -- "no slot" --> SO["Sold out response"]
    R -- "slot granted" --> Q["Queue: create order job"]
    Q --> WK["Order workers"]
    WK --> PG[("PostgreSQL: orders, inventory")]
    WK -- "job failed" --> RB["Return slot to Redis"]
```

:::vi
**Các kỹ thuật, từ đơn giản đến phức tạp:**

1. **Giữ transaction trên hot row thật ngắn.** Chỉ câu UPDATE giữ hàng và vài INSERT nằm trong transaction; tính giá trước, gọi provider sau commit (mục 8). Đây là đòn bẩy rẻ nhất vì trần throughput tỉ lệ nghịch với thời gian giữ khoá.
2. **Giới hạn concurrency vào checkout.** Một pool connection riêng (hoặc semaphore) cho checkout, để checkout có tắc thì luồng duyệt vẫn còn connection.
3. **Hàng chờ ảo (virtual waiting room)** ở biên: chỉ cho N người mỗi giây vào checkout, người khác thấy trang chờ có vị trí. Bảo vệ mọi thứ phía sau và công bằng hơn việc ai retry nhanh hơn thì thắng.
4. **Rate limit theo người dùng và chống bot**: CAPTCHA, giới hạn số lượng mỗi tài khoản. Xem [Rate limiting](#/backend/middle/rate-limiting).
5. **Cấp "suất mua" trong Redis.** Redis xử lý lệnh tuần tự trên một luồng, và một script Lua chạy nguyên khối, không lệnh nào chen giữa. Nên script "đọc số suất, nếu > 0 thì giảm" là nguyên tử, và vì chạy trong bộ nhớ, nó nhanh hơn nhiều so với một transaction có ghi đĩa. Người nhận suất được đẩy vào hàng đợi; worker tạo order trong database với tốc độ database chịu được. Đổi lại: Redis và database có thể lệch (Redis mất dữ liệu khi failover, worker lỗi giữa chừng), nên cần trả suất khi job thất bại và job đối soát so số suất đã cấp với số order thật.
6. **Chia nhỏ tồn kho (bucket)**: chia 1.000 sản phẩm thành 10 dòng, mỗi dòng 100; request vào ngẫu nhiên một dòng. Tranh chấp chia cho 10, đổi lại khi một bucket hết phải thử bucket khác, và "còn hàng" cần cộng nhiều dòng.
7. **Trang sản phẩm phục vụ hoàn toàn từ CDN** trong thời gian sale; nút "Mua" gọi API nhẹ.
8. **Load test trước** và có kế hoạch giảm tải: tắt gợi ý, review, tính năng phụ bằng kill switch (xem [Feature flag](#/fullstack/senior/feature-flags)).

Khi phỏng vấn, nói rõ đánh đổi: transaction ngắn + hàng chờ ảo + rate limit thường đủ cho đa số quy mô; Redis hay bucket chỉ khi số liệu đo được cho thấy database thật sự là giới hạn, vì mỗi lớp thêm vào là một nguồn lệch dữ liệu phải đối soát.
:::
:::en
**Techniques, from simple to complex:**

1. **Keep transactions on the hot row very short.** Only the reservation UPDATE and a few INSERTs sit in the transaction; price beforehand, call the provider after commit (section 8). This is the cheapest lever, because the throughput ceiling is inversely proportional to lock hold time.
2. **Cap concurrency into checkout.** A separate connection pool (or semaphore) for checkout, so if checkout jams, browsing still has connections.
3. **A virtual waiting room** at the edge: admit N people per second to checkout; others see a queue page with their position. It protects everything behind it and is fairer than "whoever retries fastest wins".
4. **Per-user rate limits and anti-bot measures**: CAPTCHA, per-account quantity caps. See [Rate limiting](#/backend/middle/rate-limiting).
5. **Hand out "purchase slots" in Redis.** Redis executes commands serially on one thread, and a Lua script runs as a single unit with nothing interleaved. So a script that "reads the slot count and decrements if > 0" is atomic, and since it runs in memory it's much faster than a transaction that writes to disk. Slot holders are pushed onto a queue; workers create orders in the database at a rate the database can sustain. The cost: Redis and the database can diverge (Redis loses data on failover, a worker fails midway), so you need to return slots when jobs fail and a reconciliation job comparing slots granted with real orders.
6. **Split stock into buckets**: divide 1,000 units into 10 rows of 100; requests go to a random row. Contention drops by 10×, but when a bucket is empty you must try another, and "in stock" requires summing rows.
7. **Serve product pages entirely from the CDN** during the sale; the "Buy" button calls a lightweight API.
8. **Load-test beforehand** and have a load-shedding plan: turn off recommendations, reviews and extras via kill switches (see [Feature flags](#/fullstack/senior/feature-flags)).

In the interview, be explicit about trade-offs: short transactions + a waiting room + rate limits are enough at most scales; Redis or buckets only when measurements show the database is truly the limit, because every added layer is another source of divergence you must reconcile.
:::

```lua
-- KEYS[1] = "sale:{sku}:slots", KEYS[2] = "sale:{sku}:buyers", ARGV[1] = userId
-- Runs atomically in Redis: no other command interleaves
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then
  return -1                       -- this user already has a slot
end
local left = tonumber(redis.call('GET', KEYS[1]) or '0')
if left <= 0 then
  return 0                        -- sold out
end
redis.call('DECR', KEYS[1])
redis.call('SADD', KEYS[2], ARGV[1])
return 1                          -- slot granted: enqueue the create-order job
```

:::vi
## 12. Failure mode và vận hành

- **Provider thanh toán chậm hoặc sập**: checkout hiển thị lỗi rõ ràng, reservation tự hết hạn; có thể hỗ trợ provider dự phòng. Circuit breaker và timeout để không treo request. Xem [Resilience](#/backend/senior/resilience).
- **Webhook mất hoặc đến muộn**: job đối soát hỏi provider trạng thái của các order `pending_payment` lâu, và đi qua cùng hàm `transition` như webhook, nên không có đường tắt nào bỏ qua máy trạng thái.
- **Search index lệch với database**: tìm thấy sản phẩm đã ngừng bán. Trang chi tiết luôn đọc từ catalog (nguồn sự thật); index được đồng bộ lại định kỳ.
- **Cache trả giá cũ sau khi đổi giá**: chấp nhận được ở trang danh mục trong vài phút, **không** chấp nhận ở checkout (luôn tính lại). Khi giá ở checkout khác giá khách thấy, hiển thị rõ cho khách xác nhận.
- **Worker gửi email lỗi**: outbox giữ sự kiện, retry sau; consumer idempotent nên không gửi trùng.
- **Read replica lag**: khách vừa đặt hàng mở "Đơn của tôi" không thấy đơn. Đọc từ primary ngay sau khi ghi, hoặc trả dữ liệu đơn trong response checkout. Xem [Replication và consistency](#/backend/senior/consistency-replication).
- **Job hết hạn ngừng chạy**: hàng bị giữ mãi, sản phẩm hiện "hết hàng" dù kho còn. Cần cảnh báo khi số reservation quá hạn mà vẫn `held` tăng.
- **Quan sát**: dashboard tỉ lệ chuyển đổi theo từng bước funnel (xem → giỏ → checkout → thanh toán), tỉ lệ lỗi thanh toán, số reservation hết hạn, số lần đi nhánh "thanh toán muộn", độ trễ trang sản phẩm. Funnel giảm đột ngột thường là dấu hiệu sự cố trước cả khi có lỗi kỹ thuật rõ ràng.

**Khi nào tách microservice?** Khi team lớn lên và các module có nhịp phát triển khác nhau, hoặc nhu cầu scale khác biệt (search, catalog read path). Inventory và order thường là ứng viên cuối cùng để tách, vì hiện tại chúng dùng chung một transaction (giữ hàng + tạo order). Tách ra nghĩa là transaction đó vỡ thành saga với các bước bù trừ và trạng thái trung gian. Xem [Tách monolith thành microservices](#/backend/lead/monolith-to-microservices).
:::
:::en
## 12. Failure modes and operations

- **The payment provider is slow or down**: checkout shows a clear error, reservations expire on their own; a fallback provider may be supported. Circuit breakers and timeouts keep requests from hanging. See [Resilience](#/backend/senior/resilience).
- **Lost or late webhooks**: a reconciliation job asks the provider for the status of long-`pending_payment` orders, and goes through the same `transition` function as the webhook, so there's no shortcut around the state machine.
- **Search index out of sync with the database**: discontinued products show up in search. The detail page always reads from the catalog (the source of truth); the index is resynced periodically.
- **Caches serving old prices after a price change**: acceptable on catalog pages for a few minutes, **not** at checkout (always recomputed). When the checkout price differs from what the customer saw, show it clearly for confirmation.
- **The email worker fails**: the outbox keeps the event for retry; consumers are idempotent, so no duplicates.
- **Read replica lag**: a customer who just ordered opens "My orders" and doesn't see it. Read from the primary right after writes, or return the order data in the checkout response. See [Replication and consistency](#/backend/senior/consistency-replication).
- **The expiry job stops running**: stock stays held forever, and products show "sold out" while the warehouse has stock. Alert when the number of overdue reservations still `held` grows.
- **Observability**: dashboards for funnel conversion per step (view → cart → checkout → payment), payment failure rate, expired reservations, how often the "late payment" branch runs, product page latency. A sudden funnel drop is often the first sign of an incident, before any obvious technical error.

**When to split into microservices?** When the team grows and modules move at different speeds, or have very different scaling needs (search, the catalog read path). Inventory and order are usually the last to split, because today they share one transaction (reserve + create order). Splitting them breaks that transaction into a saga with compensating steps and intermediate states. See [Breaking a monolith into microservices](#/backend/lead/monolith-to-microservices).
:::

:::vi
## 13. Lỗi hay gặp khi trả lời

- **Vẽ microservice ngay từ đầu** mà không hỏi quy mô và team.
- **Bỏ qua tranh chấp tồn kho**, chỉ nói về "scale ngang server", trong khi hot row không scale theo số server.
- **Kiểm tra tồn kho bằng đọc rồi ghi** thay vì cập nhật nguyên tử.
- **Gọi payment provider bên trong transaction giữ hàng**, kéo dài thời gian giữ khoá.
- **Tin giá từ client** hoặc từ cache khi checkout.
- **Giữ hàng ngay khi thêm vào giỏ** mà không có thời hạn.
- **Coi redirect về trang thành công là đã thanh toán** thay vì dựa vào webhook.
- **Đổi trạng thái order tuỳ ý ở nhiều nơi**, không có máy trạng thái và compare-and-set.
- **Không nói về idempotency** của checkout, webhook và consumer.
- **Không ưu tiên**: dàn trải mọi thành phần thay vì đào sâu vào hai ba quyết định khó nhất.
:::
:::en
## 13. Common mistakes when answering

- **Drawing microservices from the start** without asking about scale and team.
- **Ignoring stock contention**, only talking about "horizontally scaling servers", when a hot row doesn't scale with server count.
- **Checking stock with read-then-write** instead of an atomic update.
- **Calling the payment provider inside the reservation transaction**, stretching lock hold time.
- **Trusting prices from the client** or from a cache at checkout.
- **Reserving stock on add-to-cart** with no expiry.
- **Treating the redirect to the success page as payment** instead of relying on the webhook.
- **Changing order status ad hoc in many places**, with no state machine or compare-and-set.
- **Not mentioning idempotency** for checkout, webhooks and consumers.
- **No prioritization**: covering every component shallowly instead of going deep on the two or three hardest decisions.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Làm sao đảm bảo không bán quá số hàng tồn khi nhiều người mua cùng lúc? / How do you guarantee no overselling when many people buy at once?</summary>

:::vi
Kiểm tra và giữ hàng phải là một thao tác nguyên tử ở database, không phải đọc tồn kho rồi mới ghi. Tôi dùng câu UPDATE có điều kiện: tăng `reserved` chỉ khi `on_hand - reserved` còn đủ. Khi hai transaction cùng nhắm vào một dòng, transaction sau chờ row lock; khi transaction trước commit, PostgreSQL đánh giá lại điều kiện WHERE trên bản mới nhất, nên transaction sau cập nhật 0 dòng và tôi báo hết hàng. Thêm ràng buộc `CHECK (reserved <= on_hand)` làm lưới an toàn. Với giỏ nhiều sản phẩm, giữ hàng tất cả trong một transaction, khoá theo thứ tự `variant_id` để tránh deadlock, thiếu một dòng thì rollback. Reservation có thời hạn, job dùng `SKIP LOCKED` để giải phóng đơn quá hạn. Với flash sale, tôi giữ transaction cực ngắn, thêm hàng chờ ảo và rate limit, và chỉ chuyển sang cấp suất trong Redis khi số liệu cho thấy database là giới hạn.
:::
:::en
The check and the reservation must be one atomic database operation, not reading stock then writing. I use a conditional UPDATE: increase `reserved` only if `on_hand - reserved` is sufficient. When two transactions target the same row, the second waits for the row lock; when the first commits, PostgreSQL re-evaluates the WHERE condition on the newest version, so the second updates 0 rows and I report out of stock. A `CHECK (reserved <= on_hand)` constraint is the safety net. For multi-item carts, I reserve everything in one transaction, lock in `variant_id` order to avoid deadlocks, and roll back if any line is short. Reservations expire, and a job using `SKIP LOCKED` releases overdue ones. For flash sales, I keep transactions extremely short, add a waiting room and rate limits, and only move to Redis-based slots when data shows the database is the limit.
:::

</details>

<details>
<summary>Q2. Thanh toán thành công nhưng reservation đã hết hạn và hàng đã bán cho người khác. Hệ thống xử lý thế nào? / Payment succeeds but the reservation already expired and the stock went to someone else. What does the system do?</summary>

:::vi
Mọi thay đổi trạng thái đi qua compare-and-set, nên webhook `SET paid WHERE status = 'pending_payment'` sẽ cập nhật 0 dòng vì job đã chuyển order sang `expired`. Handler đọc lại trạng thái và đi nhánh thanh toán muộn: thử giữ hàng lại bằng cùng câu UPDATE có điều kiện. Còn hàng thì chuyển `expired → paid` bình thường. Hết hàng thì chuyển `refund_pending`, gọi API hoàn tiền với idempotency key, gửi email xin lỗi (có thể kèm mã giảm giá), và ghi lại cho bộ phận hỗ trợ; webhook hoàn tiền sau đó chuyển `refunded`. Để giảm tần suất, tôi đặt thời hạn giữ hàng dài hơn thời gian sống tối đa của phiên thanh toán, hoặc huỷ phiên khi reservation hết hạn nếu provider hỗ trợ. Quan trọng là nhánh này được thiết kế trước và có metric, không để thành lỗi thủ công.
:::
:::en
Every status change goes through compare-and-set, so the webhook's `SET paid WHERE status = 'pending_payment'` updates 0 rows because the job already moved the order to `expired`. The handler re-reads the state and takes the late-payment branch: try to re-reserve with the same conditional UPDATE. If stock is available, move `expired → paid` as usual. If not, move to `refund_pending`, call the refund API with an idempotency key, send an apology email (perhaps with a discount code), and record it for support; the refund webhook later moves it to `refunded`. To make it rarer, I set the hold longer than the provider's maximum payment session lifetime, or cancel the session when the reservation expires if the provider supports it. The key is that this branch is designed up front and tracked with metrics, not left to become a manual mess.
:::

</details>

<details>
<summary>Q3. Người dùng bấm "Đặt hàng" hai lần (hoặc mạng retry). Làm sao không tạo hai đơn? / The user clicks "Place order" twice (or the network retries). How do you avoid two orders?</summary>

:::vi
Client sinh một idempotency key khi mở trang checkout và gửi lại cùng key ở mọi lần thử. Phía server, việc đầu tiên trong transaction là chèn order với key đó, có unique index `(user_id, idem_key)`. Nếu hai request song song, request thứ hai bị chặn ở unique index cho tới khi request đầu commit, rồi nhận lỗi trùng khoá; tôi bắt lỗi đó và trả về order đã có, nên client nhận cùng một kết quả. Vì chèn order đứng trước bước giữ hàng, request trùng không chạm vào tồn kho. Lời gọi tạo phiên thanh toán dùng order id làm idempotency key với provider, nên retry cũng không tạo phiên thứ hai. Disable nút ở UI là tốt cho trải nghiệm nhưng không phải biện pháp đúng đắn, vì retry có thể đến từ mạng hoặc từ tab khác.
:::
:::en
The client generates an idempotency key when the checkout page opens and resends the same key on every attempt. On the server, the first thing in the transaction is inserting the order with that key, under a unique index `(user_id, idem_key)`. If two requests run in parallel, the second blocks on the unique index until the first commits, then gets a duplicate-key error; I catch it and return the existing order, so the client gets the same result. Because the order insert comes before the reservation, the duplicate never touches inventory. The payment session call uses the order id as the provider idempotency key, so retries don't create a second session either. Disabling the button in the UI is good UX but not a correctness measure, since retries can come from the network or another tab.
:::

</details>

<details>
<summary>Q4. Trang sản phẩm vừa cần cache ở CDN vừa có giá và tồn kho thay đổi. Bạn thiết kế thế nào? / The product page must be CDN-cached yet has changing price and stock. How do you design it?</summary>

:::vi
Tôi tách phần chung và phần động. Phần chung cho mọi người như tên, ảnh, mô tả, giá niêm yết được render ISR hoặc SSR và cache ở CDN với `s-maxage` ngắn cộng `stale-while-revalidate`, để khi hết hạn người dùng vẫn nhận bản cũ ngay còn CDN lấy bản mới ở nền. Phần này không được phụ thuộc cookie, nếu không sẽ lộ dữ liệu người này cho người khác. Khi admin sửa sản phẩm, sự kiện qua outbox kích hoạt revalidate và purge đúng URL. Phần động như tồn kho chính xác, giá cá nhân, giỏ hàng được tải phía client qua API `private`, có skeleton giữ chỗ để không layout shift. Tồn kho trên trang chỉ để tham khảo; kiểm tra chính xác và giá cuối cùng luôn tính ở server khi checkout, và nếu khác với những gì khách thấy thì hiển thị để khách xác nhận.
:::
:::en
I split shared from dynamic. The parts that are the same for everyone, like name, images, description and list price, are rendered with ISR or SSR and cached at the CDN with a short `s-maxage` plus `stale-while-revalidate`, so when it expires users still get the old copy instantly while the CDN fetches a fresh one in the background. This part must not depend on cookies, or one user's data leaks to another. When an admin edits a product, an outbox event triggers revalidation and a purge of exactly that URL. Dynamic parts like exact stock, personal pricing and the cart load on the client via `private` APIs, with skeletons to prevent layout shift. Stock on the page is advisory; the exact check and final price always happen on the server at checkout, and if they differ from what the customer saw, we show it for confirmation.
:::

</details>

<details>
<summary>Q5. Bạn chuẩn bị thế nào cho một đợt flash sale dự kiến traffic gấp 20 lần bình thường? / How do you prepare for a flash sale expected to bring 20× normal traffic?</summary>

:::vi
Trước tiên tôi nhận diện điểm nghẽn thật: không phải số server mà là hot row tồn kho và connection pool. Trước sale: load test kịch bản thật tập trung vào checkout của vài sản phẩm hot; đảm bảo trang sản phẩm và danh mục phục vụ gần như hoàn toàn từ CDN; rút transaction giữ hàng xuống chỉ còn câu lệnh database; tách pool connection cho checkout để luồng duyệt không bị kéo theo; cấu hình rate limit theo người dùng và giới hạn số lượng mỗi tài khoản; dựng hàng chờ ảo trước checkout; chuẩn bị kill switch để tắt gợi ý, review, tìm kiếm nâng cao; scale trước thay vì chờ autoscale vì traffic tăng trong vài giây; báo trước cho provider thanh toán nếu cần. Trong sale: dashboard funnel và độ trễ theo thời gian thực, người trực sẵn sàng, quy tắc rõ ràng khi nào bật giảm tải. Sau sale: đối soát đơn hàng, reservation và thanh toán, viết postmortem nếu có sự cố.
:::
:::en
First I identify the real bottleneck: not server count but the hot inventory row and the connection pool. Before the sale: load-test realistic scenarios focused on checkout for a few hot products; make sure product and category pages are served almost entirely from the CDN; trim the reservation transaction down to database statements only; give checkout its own connection pool so browsing isn't dragged down; set per-user rate limits and per-account quantity caps; put a virtual waiting room in front of checkout; prepare kill switches for recommendations, reviews and advanced search; pre-scale instead of relying on autoscaling, since traffic jumps within seconds; notify the payment provider if needed. During the sale: real-time funnel and latency dashboards, on-call ready, clear rules for when to shed load. After: reconcile orders, reservations and payments, and write a postmortem if anything went wrong.
:::

</details>

:::vi
## 15. Tóm tắt

- Bắt đầu bằng làm rõ yêu cầu và ước lượng; nói rõ giả định. Phần khó là tranh chấp trên vài dòng, và trần throughput của một hot row tỉ lệ nghịch với thời gian giữ khoá.
- Ba con đường: đọc (CDN, cache, chịu dữ liệu cũ), ghi (transaction, idempotency, đúng tuyệt đối), bất đồng bộ (outbox, at-least-once, consumer idempotent).
- Trang sản phẩm tách phần chung (cache ở CDN, `stale-while-revalidate`, purge khi sửa) và phần động (tải phía client, không cache dùng chung).
- Giữ hàng bằng UPDATE có điều kiện: database khoá dòng và đánh giá lại WHERE, khoá theo thứ tự cố định để tránh deadlock; giỏ hàng không giữ hàng.
- Checkout: nhận idempotency key trước, tính giá ở server, giữ hàng, commit, rồi mới gọi provider; webhook là nguồn sự thật, không phải redirect.
- Order là máy trạng thái thực thi bằng compare-and-set; cuộc đua webhook và job hết hạn trở thành một nhánh "thanh toán muộn" rõ ràng.
- Flash sale: transaction ngắn, hàng chờ ảo, rate limit; Redis hay bucket chỉ khi đo được database là giới hạn.
:::
:::en
## 15. Summary

- Start by clarifying requirements and estimating; state assumptions. The hard part is contention on a few rows, and a hot row's throughput ceiling is inversely proportional to lock hold time.
- Three paths: read (CDN, caches, tolerates staleness), write (transactions, idempotency, strictly correct), async (outbox, at-least-once, idempotent consumers).
- Product pages split shared parts (CDN-cached, `stale-while-revalidate`, purged on edit) from dynamic parts (client-loaded, not shared-cached).
- Reserve with a conditional UPDATE: the database locks the row and re-evaluates WHERE; lock in a fixed order to avoid deadlocks; carts don't reserve.
- Checkout: claim the idempotency key first, price on the server, reserve, commit, then call the provider; the webhook is the source of truth, not the redirect.
- The order is a state machine enforced with compare-and-set; the webhook-vs-expiry race becomes an explicit "late payment" branch.
- Flash sales: short transactions, a waiting room, rate limits; Redis or buckets only when measurements show the database is the limit.
:::
