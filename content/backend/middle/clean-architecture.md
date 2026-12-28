---
title_vi: Clean Architecture và Hexagonal
title_en: Clean and Hexagonal Architecture
summary_vi: "Clean Architecture và Hexagonal (Ports and Adapters) cùng một ý tưởng cốt lõi: logic nghiệp vụ không được phụ thuộc vào framework, database hay HTTP. Bài này mổ xẻ Dependency Rule ở mức import và ở mức runtime, đi từng bước một request qua driving adapter, use case, domain và driven adapter, cách composition root lắp ráp hệ thống, cách đặt transaction bằng Unit of Work, cách test, và khi nào kiến trúc này là quá mức cần thiết."
summary_en: "Clean Architecture and Hexagonal (Ports and Adapters) share one core idea: business logic must not depend on frameworks, databases or HTTP. This article takes apart the Dependency Rule at the import level and at runtime, walks a request step by step through the driving adapter, use case, domain and driven adapter, shows how the composition root assembles the system, how to place transactions with a Unit of Work, how to test, and when the architecture is overkill."
tags: architecture, clean-architecture, hexagonal, ddd, design, interview
---

:::vi
## 1. Vấn đề: logic nghiệp vụ bị chôn trong framework

Trong một codebase "bình thường" sau hai năm, logic tính giá đơn hàng có thể nằm rải rác: một phần trong controller Express, một phần trong hook của ORM, một phần trong câu SQL, và một phần gọi thẳng SDK của cổng thanh toán. Hệ quả:

- **Khó test:** muốn test quy tắc "khách VIP được giảm 10% nếu đơn trên 1 triệu" phải dựng database, mock HTTP request, mock SDK thanh toán. Test chậm, dễ vỡ, nên người ta viết ít test.
- **Khó thay đổi hạ tầng:** đổi ORM, đổi cổng thanh toán, hay thêm một kênh mới (CLI, consumer của message queue, GraphQL) đều phải viết lại cả logic, vì logic dính vào `req`, `res` và model của ORM.
- **Khó hiểu:** đọc code không thấy nghiệp vụ, chỉ thấy framework. Câu hỏi "khi nào một đơn được hủy?" không có câu trả lời ở một chỗ.

Kiến trúc phân lớp truyền thống (controller → service → repository, xem [Kiến trúc phân lớp và DI](#/backend/junior/layered-architecture)) đã cải thiện phần nào. Nhưng nó có một điểm yếu: tầng service thường **phụ thuộc trực tiếp** vào tầng dữ liệu (import model của ORM, gọi `prisma.order.update`). Database nằm ở "đáy", và mọi thứ phía trên, kể cả nghiệp vụ, phụ thuộc vào nó. Đổi schema là sửa service.

**Hexagonal Architecture** (Alistair Cockburn, còn gọi là Ports and Adapters) và **Clean Architecture** (Robert C. Martin) giải quyết bằng cách **đảo chiều phụ thuộc**: nghiệp vụ nằm ở trung tâm và không biết gì về thế giới bên ngoài; thế giới bên ngoài phụ thuộc vào nghiệp vụ. Onion Architecture (Jeffrey Palermo) cũng cùng ý tưởng. Ba cái tên khác nhau về cách vẽ và thuật ngữ, nhưng chung một nguyên tắc. Bài này dùng chúng gần như thay thế cho nhau.
:::
:::en
## 1. The problem: business logic buried in the framework

In a "normal" codebase two years in, the order pricing logic may be scattered: part in an Express controller, part in an ORM hook, part in a SQL query, and part calling a payment gateway SDK directly. The consequences:

- **Hard to test:** testing the rule "VIP customers get 10% off orders over 1 million" requires a database, mocked HTTP requests and a mocked payment SDK. Tests are slow and brittle, so people write few of them.
- **Hard to change infrastructure:** switching ORMs or payment gateways, or adding a new entry point (CLI, message queue consumer, GraphQL), means rewriting the logic, because it is tangled with `req`, `res` and ORM models.
- **Hard to understand:** reading the code shows the framework, not the business. The question "when can an order be cancelled?" has no single place with the answer.

Traditional layered architecture (controller → service → repository, see [Layered architecture and DI](#/backend/junior/layered-architecture)) helps somewhat. But it has a weakness: the service layer usually **depends directly** on the data layer (importing ORM models, calling `prisma.order.update`). The database sits at the "bottom", and everything above it, business logic included, depends on it. Changing the schema means editing services.

**Hexagonal Architecture** (Alistair Cockburn, also called Ports and Adapters) and **Clean Architecture** (Robert C. Martin) solve this by **inverting dependencies**: the business logic sits at the center and knows nothing about the outside world; the outside world depends on the business logic. Onion Architecture (Jeffrey Palermo) shares the idea. The three names differ in diagrams and vocabulary, but share one principle. This article uses them almost interchangeably.
:::

:::vi
## 2. Dependency Rule và các vòng tròn

Clean Architecture thường được vẽ bằng các vòng tròn đồng tâm, từ trong ra ngoài:

1. **Entities (domain):** đối tượng và quy tắc nghiệp vụ cốt lõi, đúng bất kể ứng dụng là web hay mobile: `Order`, `Money`, quy tắc "không thể hủy đơn đã giao". Đây là phần ít thay đổi nhất.
2. **Use cases (application):** các kịch bản cụ thể của ứng dụng, điều phối entity: `PlaceOrder`, `CancelOrder`. Đây là nơi định nghĩa ứng dụng **làm được gì**. Use case cũng là nơi khai báo các **port** nó cần từ bên ngoài.
3. **Interface adapters:** chuyển đổi giữa định dạng của use case và định dạng của thế giới ngoài: controller, presenter, repository implementation, mapper.
4. **Frameworks and drivers:** Express, NestJS, driver PostgreSQL, Kafka client, SDK bên thứ ba. Phần thay đổi nhiều nhất và ít mang giá trị nghiệp vụ nhất.

**Dependency Rule:** mũi tên phụ thuộc trong source code **chỉ được hướng vào trong**. Code ở vòng trong không được `import` bất cứ thứ gì từ vòng ngoài, kể cả tên một class, một kiểu dữ liệu của framework, hay một enum do ORM sinh ra.

Vì sao lại là "vào trong"? Vì quy tắc ổn định nên nằm ở chỗ ít bị kéo theo thay đổi nhất. Khi A import B, mỗi thay đổi ở B có thể buộc A phải sửa hoặc build lại. Nếu domain import Express, nâng cấp Express có thể làm vỡ domain. Đảo lại, nếu Express adapter import domain, thì nâng cấp Express chỉ ảnh hưởng adapter. Hướng phụ thuộc quyết định **thay đổi lan theo chiều nào**.

Sơ đồ dưới đây vẽ các vòng thành khối và mũi tên import. Chú ý mọi mũi tên đều chỉ về phía domain.
:::
:::en
## 2. The Dependency Rule and the circles

Clean Architecture is usually drawn as concentric circles, from the inside out:

1. **Entities (domain):** core business objects and rules, true whether the app is web or mobile: `Order`, `Money`, the rule "a delivered order can't be cancelled". This changes least.
2. **Use cases (application):** the application's specific scenarios, orchestrating entities: `PlaceOrder`, `CancelOrder`. This is where you define **what the application can do**. Use cases also declare the **ports** they need from outside.
3. **Interface adapters:** translating between use-case formats and outside-world formats: controllers, presenters, repository implementations, mappers.
4. **Frameworks and drivers:** Express, NestJS, the PostgreSQL driver, a Kafka client, third-party SDKs. This changes most and carries the least business value.

**The Dependency Rule:** source code dependencies **may only point inward**. Code in an inner circle must not `import` anything from an outer circle, not even a framework's class name, a framework type, or an ORM-generated enum.

Why "inward"? Because stable rules should live where they are least dragged along by change. When A imports B, any change in B can force A to be edited or rebuilt. If the domain imports Express, upgrading Express can break the domain. Flip it, and if the Express adapter imports the domain, upgrading Express only affects the adapter. Dependency direction decides **which way change propagates**.

The diagram below draws the circles as blocks with import arrows. Note that every arrow points toward the domain.
:::

```mermaid
flowchart LR
    subgraph FW["Frameworks and drivers"]
        EX["Express"]
        PG["pg driver"]
        SDK["Stripe SDK"]
    end
    subgraph AD["Interface adapters"]
        CTRL["OrderController"]
        REPO["PostgresOrderRepository"]
        PAY["StripePaymentGateway"]
    end
    subgraph APP["Application"]
        UC["PlaceOrder use case"]
        PORTS["Ports: OrderRepository, PaymentGateway"]
    end
    subgraph DOM["Domain"]
        ORD["Order, Money"]
    end
    CTRL -- imports --> EX
    CTRL -- imports --> UC
    REPO -- imports --> PG
    REPO -- implements --> PORTS
    PAY -- imports --> SDK
    PAY -- implements --> PORTS
    UC -- imports --> PORTS
    UC -- imports --> ORD
    PORTS -- imports --> ORD
```

:::vi
## 3. Đảo chiều phụ thuộc: luồng import và luồng gọi đi ngược nhau

Đây là chỗ nhiều người thấy mâu thuẫn: use case cần lưu đơn hàng vào database, mà database ở vòng ngoài. Làm sao gọi ra ngoài mà không phụ thuộc ra ngoài?

Câu trả lời là **Dependency Inversion Principle** (chữ D trong SOLID). Cơ chế cụ thể gồm bốn bước:

1. **Vòng trong định nghĩa interface** mô tả thứ nó cần, bằng ngôn ngữ nghiệp vụ: `OrderRepository` với `save(order)` và `findById(id)`. File interface nằm trong `application/ports/`, tức là thuộc vòng trong.
2. **Use case chỉ import interface đó**, nhận nó qua constructor. Use case không biết, và không thể biết, ai implement nó.
3. **Vòng ngoài implement interface**: `PostgresOrderRepository implements OrderRepository`. Để implement, file này phải import `OrderRepository` và `Order` từ vòng trong. Đây chính là mũi tên phụ thuộc hướng vào trong.
4. **Composition root** (thường là `main.ts`) lúc khởi động tạo `PostgresOrderRepository` và truyền vào constructor của `PlaceOrder`. Đây là dependency injection.

Kết quả là hai đồ thị khác nhau:

| | Đồ thị import (compile time) | Đồ thị gọi (runtime) |
|---|---|---|
| Use case và repository | `PostgresOrderRepository` → `OrderRepository` (adapter phụ thuộc port) | `PlaceOrder` → `PostgresOrderRepository.save` (use case gọi adapter) |
| Ai biết ai | Use case không biết Postgres tồn tại | Lúc chạy, lời gọi đi qua interface tới object Postgres thật |
| Thay Postgres bằng Mongo | Viết adapter mới, sửa một dòng ở composition root | Use case gọi adapter mới mà không đổi một dòng code |

Trong TypeScript, interface bị xóa khi biên dịch, nên "gọi qua interface" lúc runtime đơn giản là gọi method trên object được truyền vào. Interface chỉ tồn tại để type checker ép buộc hợp đồng và để công cụ kiểm tra import thấy đúng hướng. Trong Java hay C#, interface tồn tại cả lúc chạy, nhưng ý tưởng giống hệt.

Điểm mấu chốt: **chủ sở hữu interface là bên dùng nó, không phải bên implement nó**. Nếu `OrderRepository` nằm trong thư mục `infrastructure/` cạnh Postgres, thì use case phải import từ infrastructure, và quy tắc bị phá dù code vẫn "dùng interface".
:::
:::en
## 3. Inverting dependencies: imports and calls go opposite ways

This is where many people see a contradiction: the use case needs to save an order to the database, which lives in an outer circle. How do you call outward without depending outward?

The answer is the **Dependency Inversion Principle** (the D in SOLID). The concrete mechanism has four steps:

1. **The inner circle defines an interface** describing what it needs, in business language: `OrderRepository` with `save(order)` and `findById(id)`. The interface file lives in `application/ports/`, i.e. in the inner circle.
2. **The use case imports only that interface**, receiving it through its constructor. The use case doesn't know, and can't know, who implements it.
3. **The outer circle implements the interface**: `PostgresOrderRepository implements OrderRepository`. To do that, this file must import `OrderRepository` and `Order` from the inner circle. That is the inward-pointing dependency arrow.
4. **The composition root** (usually `main.ts`) creates `PostgresOrderRepository` at startup and passes it to `PlaceOrder`'s constructor. That is dependency injection.

The result is two different graphs:

| | Import graph (compile time) | Call graph (runtime) |
|---|---|---|
| Use case and repository | `PostgresOrderRepository` → `OrderRepository` (adapter depends on port) | `PlaceOrder` → `PostgresOrderRepository.save` (use case calls adapter) |
| Who knows whom | The use case doesn't know Postgres exists | At runtime the call goes through the interface to the real Postgres object |
| Swap Postgres for Mongo | Write a new adapter, change one line in the composition root | The use case calls the new adapter without changing a line |

In TypeScript, interfaces are erased at compile time, so "calling through an interface" at runtime is simply calling a method on the object that was passed in. The interface exists so the type checker enforces the contract and import-checking tools see the right direction. In Java or C# interfaces exist at runtime too, but the idea is identical.

The key point: **the interface is owned by the side that uses it, not the side that implements it**. If `OrderRepository` lives in `infrastructure/` next to Postgres, the use case must import from infrastructure, and the rule is broken even though the code "uses an interface".
:::

:::vi
## 4. Hexagonal: port và adapter

Hexagonal diễn đạt cùng ý tưởng bằng hình lục giác: ứng dụng ở giữa, xung quanh là các **port** (cổng), và **adapter** cắm vào các port đó. Hình lục giác không có ý nghĩa sáu mặt; nó chỉ để vẽ nhiều cổng thay vì hình "trên-dưới" của kiến trúc phân lớp.

- **Driving (primary) port:** cách thế giới bên ngoài **gọi vào** ứng dụng. Thường là interface hoặc class của use case: `PlaceOrderUseCase.execute(command)`.
- **Driving adapter:** thứ gọi vào port: HTTP controller, GraphQL resolver, CLI command, consumer của message queue, cron job, và cả **test**.
- **Driven (secondary) port:** thứ ứng dụng **cần từ bên ngoài**, do ứng dụng định nghĩa: `OrderRepository`, `PaymentGateway`, `Clock`, `EventPublisher`.
- **Driven adapter:** implementation cụ thể: `PostgresOrderRepository`, `StripePaymentGateway`, `InMemoryOrderRepository` cho test, `FixedClock` cho test.

Phân biệt driving và driven dựa vào **ai khởi xướng cuộc gọi**. Với driving side, adapter gọi vào ứng dụng, nên adapter phụ thuộc port một cách tự nhiên. Với driven side, ứng dụng gọi ra ngoài, nên cần đảo chiều phụ thuộc như mục 3.

Điểm hay của cách nhìn này: **HTTP và database bình đẳng**, đều chỉ là adapter ở rìa. Thêm kênh gọi mới (một consumer Kafka cũng gọi `PlaceOrder`) chỉ là thêm một driving adapter, không sửa nghiệp vụ. Sơ đồ dưới đây cho thấy ứng dụng với hai phía: driving bên trái, driven bên phải.

Nguyên tắc đặt tên port: port mô tả nhu cầu **theo ngôn ngữ nghiệp vụ**, không theo công nghệ. `PaymentGateway.charge(amount, customer)` là tốt; `StripeClient.createPaymentIntent(...)` trong domain là rò rỉ chi tiết hạ tầng. Một port tốt cũng nên **nhỏ** và vừa đủ cho nhu cầu của use case, thay vì sao chép toàn bộ API của thư viện bên dưới.
:::
:::en
## 4. Hexagonal: ports and adapters

Hexagonal expresses the same idea with a hexagon: the application in the middle, **ports** around it, and **adapters** plugged into those ports. The hexagon's six sides mean nothing; it's just a shape that allows drawing many ports instead of the "top-to-bottom" picture of layered architecture.

- **Driving (primary) port:** how the outside world **calls into** the application. Usually a use case interface or class: `PlaceOrderUseCase.execute(command)`.
- **Driving adapter:** whatever calls the port: an HTTP controller, a GraphQL resolver, a CLI command, a message queue consumer, a cron job, and also **tests**.
- **Driven (secondary) port:** what the application **needs from outside**, defined by the application: `OrderRepository`, `PaymentGateway`, `Clock`, `EventPublisher`.
- **Driven adapter:** a concrete implementation: `PostgresOrderRepository`, `StripePaymentGateway`, `InMemoryOrderRepository` for tests, `FixedClock` for tests.

Driving versus driven is decided by **who initiates the call**. On the driving side the adapter calls into the application, so the adapter naturally depends on the port. On the driven side the application calls out, so dependencies must be inverted as in section 3.

The appeal of this view: **HTTP and the database are equals**, both just adapters at the edge. Adding a new entry point (a Kafka consumer that also calls `PlaceOrder`) is just another driving adapter, with no change to the business logic. The diagram below shows the application with its two sides: driving on the left, driven on the right.

Port naming rule: a port describes a need **in business language**, not in technology terms. `PaymentGateway.charge(amount, customer)` is good; `StripeClient.createPaymentIntent(...)` inside the domain leaks infrastructure detail. A good port is also **small**, just enough for the use case's needs, rather than mirroring the whole API of the library underneath.
:::

```mermaid
flowchart LR
    HTTP["HTTP controller"] --> DP["Driving port: PlaceOrder.execute"]
    KAFKA["Kafka consumer"] --> DP
    CLI["CLI command"] --> DP
    TEST["Unit test"] --> DP
    subgraph CORE["Application core"]
        DP --> UCX["Use case logic"]
        UCX --> DOMX["Domain: Order rules"]
        UCX --> P1["Port: OrderRepository"]
        UCX --> P2["Port: PaymentGateway"]
        UCX --> P3["Port: Clock"]
    end
    PGA["PostgresOrderRepository"] -. implements .-> P1
    MEM["InMemoryOrderRepository"] -. implements .-> P1
    STR["StripePaymentGateway"] -. implements .-> P2
    SYS["SystemClock"] -. implements .-> P3
```

:::vi
## 5. Một request đi qua hệ thống, từng bước

Lý thuyết dễ hiểu hơn khi theo dõi một request cụ thể: `POST /orders` với body `{ customerId: "c1", items: [{ sku: "A", price: 1200000, qty: 1 }] }`, khách `c1` là VIP.

1. **Express nhận request** và gọi handler trong `OrderController` (driving adapter). Ở đây `req.body` còn là JSON thô, chưa ai tin tưởng nó.
2. **Adapter validate hình dạng** bằng schema (ví dụ Zod): đủ trường chưa, `qty` có phải số nguyên dương không. Sai thì trả `400` ngay, use case không bao giờ thấy dữ liệu rác. Sau đó adapter dựng một **command** thuần: `{ customerId, items }`, không còn `req`, header hay cookie.
3. **Adapter gọi driving port** `placeOrder.execute(command)`. Từ dòng này trở vào, không có gì biết đây là HTTP.
4. **Use case gọi domain** `Order.place(id, customerId, items)`. Entity kiểm tra bất biến (invariant): đơn phải có ít nhất một sản phẩm. Vi phạm thì ném `DomainError`.
5. **Use case hỏi port** `customers.isVip("c1")`. Lúc chạy, đây là `HttpCustomerDirectory` gọi sang service khách hàng; trong test, là một object trả `true`.
6. **Domain tính tiền** `order.total(true)`: tổng 1.200.000 ≥ 1.000.000 nên giảm 10%, còn 1.080.000. Quy tắc nằm trong entity, không nằm trong SQL hay controller.
7. **Use case gọi port** `payments.charge(1080000, "c1", orderId)`. Adapter Stripe dịch sang API của Stripe, đổi lỗi Stripe thành lỗi của port (ví dụ `PaymentDeclined`), để use case không phải biết mã lỗi của Stripe.
8. **Domain chuyển trạng thái** `order.markPaid()`: kiểm tra đơn đang `pending` rồi mới cho chuyển.
9. **Use case gọi port** `orders.save(order)`. `PostgresOrderRepository` map entity thành các dòng bảng `orders`, `order_items` và ghi trong một transaction.
10. **Use case trả kết quả** thuần `{ orderId }`. Adapter dịch sang HTTP: `201 Created` với JSON. Nếu use case ném `DomainError`, adapter dịch thành `422`; `PaymentDeclined` thành `402` hoặc `422` tùy quy ước API.

Bảng dưới đây theo dõi **dữ liệu đổi hình dạng** qua từng ranh giới. Đây là lý do có mapping: mỗi tầng có model riêng phù hợp với trách nhiệm của nó.

| Bước | Tầng | Dữ liệu ở dạng nào |
|---|---|---|
| 1 | Framework | `req.body`: JSON chưa kiểm tra |
| 2–3 | Driving adapter | `PlaceOrderCommand`: object thuần đã validate hình dạng |
| 4–8 | Domain | `Order` entity: có hành vi, bất biến, trạng thái `pending` rồi `paid` |
| 9 | Driven adapter | Các dòng `orders`, `order_items`: kiểu cột, khóa ngoại |
| 10 | Driving adapter | Response DTO `{ orderId }` và mã `201` |

Sơ đồ sequence dưới đây tóm tắt mười bước trên theo thời gian.
:::
:::en
## 5. One request through the system, step by step

The theory is easier to follow with a concrete request: `POST /orders` with body `{ customerId: "c1", items: [{ sku: "A", price: 1200000, qty: 1 }] }`, where customer `c1` is VIP.

1. **Express receives the request** and calls the handler in `OrderController` (driving adapter). At this point `req.body` is raw JSON that nobody trusts yet.
2. **The adapter validates the shape** with a schema (e.g. Zod): are all fields present, is `qty` a positive integer. If not, it returns `400` right away, and the use case never sees garbage. Then the adapter builds a plain **command**: `{ customerId, items }`, with no `req`, headers or cookies left.
3. **The adapter calls the driving port** `placeOrder.execute(command)`. From this line inward, nothing knows this is HTTP.
4. **The use case calls the domain** `Order.place(id, customerId, items)`. The entity checks its invariants: an order needs at least one item. A violation throws a `DomainError`.
5. **The use case asks a port** `customers.isVip("c1")`. At runtime this is `HttpCustomerDirectory` calling the customer service; in a test, an object returning `true`.
6. **The domain computes the price** `order.total(true)`: 1,200,000 ≥ 1,000,000, so 10% off, giving 1,080,000. The rule lives in the entity, not in SQL or the controller.
7. **The use case calls a port** `payments.charge(1080000, "c1", orderId)`. The Stripe adapter translates to Stripe's API and maps Stripe's errors to port errors (e.g. `PaymentDeclined`), so the use case never needs Stripe's error codes.
8. **The domain transitions state** `order.markPaid()`: it checks the order is `pending` before allowing it.
9. **The use case calls a port** `orders.save(order)`. `PostgresOrderRepository` maps the entity to rows in `orders` and `order_items` and writes them in one transaction.
10. **The use case returns a plain result** `{ orderId }`. The adapter translates to HTTP: `201 Created` with JSON. If the use case throws a `DomainError`, the adapter maps it to `422`; `PaymentDeclined` to `402` or `422` depending on the API's conventions.

The table below tracks how **the data changes shape** across each boundary. That's why mapping exists: each layer has a model suited to its responsibility.

| Step | Layer | Shape of the data |
|---|---|---|
| 1 | Framework | `req.body`: unchecked JSON |
| 2–3 | Driving adapter | `PlaceOrderCommand`: plain, shape-validated object |
| 4–8 | Domain | `Order` entity: behavior, invariants, state `pending` then `paid` |
| 9 | Driven adapter | `orders`, `order_items` rows: column types, foreign keys |
| 10 | Driving adapter | Response DTO `{ orderId }` and status `201` |

The sequence diagram below summarizes those ten steps over time.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant H as OrderController
    participant U as PlaceOrder
    participant D as Order entity
    participant CD as CustomerDirectory adapter
    participant P as Payment adapter
    participant R as Postgres repository
    C->>H: POST /orders JSON
    H->>H: validate shape, build command
    H->>U: execute(command)
    U->>D: Order.place(id, customer, items)
    U->>CD: isVip(c1)
    CD-->>U: true
    U->>D: total(true)
    D-->>U: 1080000
    U->>P: charge(1080000, c1, orderId)
    P-->>U: chargeId
    U->>D: markPaid()
    U->>R: save(order)
    R-->>U: ok
    U-->>H: orderId
    H-->>C: 201 Created
```

:::vi
## 6. Cấu trúc thư mục và code

Cấu trúc dưới đây ánh xạ trực tiếp các vòng: `domain/` và `application/` là lõi, `infrastructure/` chứa driven adapter, `interfaces/` chứa driving adapter, `main.ts` là composition root. Quy tắc import có thể kiểm tra chỉ bằng đường dẫn: `domain/` không import gì ngoài chính nó; `application/` chỉ import `domain/`; hai thư mục còn lại import được lõi nhưng lõi không bao giờ import chúng.
:::
:::en
## 6. Folder layout and code

The layout below maps directly onto the circles: `domain/` and `application/` are the core, `infrastructure/` holds driven adapters, `interfaces/` holds driving adapters, and `main.ts` is the composition root. The import rule can be checked from paths alone: `domain/` imports nothing but itself; `application/` imports only `domain/`; the other two may import the core, but the core never imports them.
:::

```
src/
  domain/                 # entities, value objects, domain errors: no imports from outside
    order.ts
    money.ts
  application/            # use cases + the ports they need
    ports/
      order-repository.ts
      payment-gateway.ts
      unit-of-work.ts
      clock.ts
    place-order.ts
  infrastructure/         # driven adapters
    postgres-order-repository.ts
    postgres-unit-of-work.ts
    stripe-payment-gateway.ts
  interfaces/             # driving adapters
    http/order-controller.ts
    queue/order-consumer.ts
  main.ts                 # composition root: wires adapters into use cases
```

```ts
// domain/order.ts: pure TypeScript, no framework, no ORM
export class Order {
  private constructor(
    readonly id: string,
    readonly customerId: string,
    private items: OrderItem[],
    private status: 'pending' | 'paid' | 'cancelled',
  ) {}

  static place(id: string, customerId: string, items: OrderItem[]): Order {
    if (items.length === 0) throw new DomainError('order must have at least one item')
    return new Order(id, customerId, items, 'pending')
  }

  // Used by repositories to rebuild an entity from storage without re-running creation rules
  static rehydrate(s: { id: string; customerId: string; items: OrderItem[]; status: Order['status'] }) {
    return new Order(s.id, s.customerId, s.items, s.status)
  }

  total(isVip: boolean): Money {
    const subtotal = Money.sum(this.items.map((i) => i.price.times(i.qty)))
    // Business rule lives here, testable without any infrastructure
    return isVip && subtotal.gte(Money.vnd(1_000_000)) ? subtotal.percentOff(10) : subtotal
  }

  markPaid() {
    if (this.status !== 'pending') throw new DomainError(`cannot pay an order that is ${this.status}`)
    this.status = 'paid'
  }

  snapshot() {
    return { id: this.id, customerId: this.customerId, items: [...this.items], status: this.status }
  }
}

// application/ports/*.ts: defined by the application, in business terms
export interface OrderRepository { save(order: Order): Promise<void>; findById(id: string): Promise<Order | null> }
export interface PaymentGateway { charge(amount: Money, customerId: string, idempotencyKey: string): Promise<{ chargeId: string }> }
export interface CustomerDirectory { isVip(customerId: string): Promise<boolean> }

// application/place-order.ts: the use case orchestrates; it knows ports, not adapters
export class PlaceOrder {
  constructor(
    private orders: OrderRepository,
    private payments: PaymentGateway,
    private customers: CustomerDirectory,
    private ids: () => string,
  ) {}

  async execute(cmd: { customerId: string; items: OrderItem[] }): Promise<{ orderId: string }> {
    const order = Order.place(this.ids(), cmd.customerId, cmd.items)
    const amount = order.total(await this.customers.isVip(cmd.customerId))
    await this.payments.charge(amount, cmd.customerId, order.id)
    order.markPaid()
    await this.orders.save(order)
    return { orderId: order.id }
  }
}
```

```ts
// infrastructure/postgres-order-repository.ts: the adapter maps between domain and rows
export class PostgresOrderRepository implements OrderRepository {
  constructor(private db: Queryable) {} // a pool, or a single client inside a transaction

  async save(order: Order) {
    const s = order.snapshot()
    await this.db.query(
      `INSERT INTO orders (id, customer_id, status) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
      [s.id, s.customerId, s.status],
    )
    // ... upsert order_items
  }

  async findById(id: string) {
    const { rows } = await this.db.query('SELECT * FROM orders WHERE id = $1', [id])
    if (rows.length === 0) return null
    const items = await this.loadItems(id)
    return Order.rehydrate({ id: rows[0].id, customerId: rows[0].customer_id, items, status: rows[0].status })
  }
}

// interfaces/http/order-controller.ts: the HTTP adapter translates HTTP ↔ use case
export const orderRoutes = (placeOrder: PlaceOrder) =>
  express.Router().post('/orders', async (req, res) => {
    const parsed = PlaceOrderBody.safeParse(req.body)  // validation of transport shape
    if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues })
    try {
      const result = await placeOrder.execute(parsed.data)
      res.status(201).json(result)
    } catch (e) {
      if (e instanceof DomainError) return res.status(422).json({ error: e.message })
      throw e
    }
  })

// main.ts: the composition root, the ONLY place that knows every concrete class
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const placeOrder = new PlaceOrder(
  new PostgresOrderRepository(pool),
  new StripePaymentGateway(process.env.STRIPE_KEY!),
  new HttpCustomerDirectory(process.env.CUSTOMER_SVC_URL!),
  () => crypto.randomUUID(),
)
app.use(orderRoutes(placeOrder))

// test: the same use case with in-memory adapters, no DB, no network
it('gives VIP customers 10% off orders over 1M', async () => {
  const payments = new FakePaymentGateway()
  const uc = new PlaceOrder(new InMemoryOrderRepository(), payments, { isVip: async () => true }, () => 'o1')
  await uc.execute({ customerId: 'c1', items: [item(1_200_000, 1)] })
  expect(payments.charged[0].amount).toEqual(Money.vnd(1_080_000))
})
```

:::vi
## 7. Composition root: nơi duy nhất biết tất cả

Nếu không ai trong lõi biết class cụ thể, thì ai tạo ra chúng? Đó là **composition root**: một điểm duy nhất, gần entry point của tiến trình nhất, nơi mọi object được khởi tạo và nối với nhau. Cách nó làm việc lúc khởi động:

1. Đọc cấu hình (biến môi trường, file config).
2. Tạo tài nguyên hạ tầng dùng chung: connection pool, HTTP client, Kafka producer.
3. Tạo driven adapter, truyền tài nguyên vào: `new PostgresOrderRepository(pool)`.
4. Tạo use case, truyền adapter vào qua constructor.
5. Tạo driving adapter, truyền use case vào: router Express, consumer Kafka.
6. Bắt đầu nhận request.

Mỗi tiến trình có thể có composition root riêng: API server nối Express với `PlaceOrder`, worker nối Kafka consumer với cùng `PlaceOrder`, test nối adapter giả. Cùng lõi, ba cách lắp.

Có thể nối bằng tay như ví dụ (đơn giản, dễ đọc, lỗi hiện ra lúc biên dịch) hoặc dùng DI container (NestJS, InversifyJS, tsyringe). Container tiện khi đồ thị lớn, nhưng có cái giá: decorator như `@Injectable()` đặt lên use case nghĩa là lõi import framework DI. Nhiều team chấp nhận điều này, một số giữ lõi sạch bằng cách khai báo provider ở tầng ngoài. Dù chọn gì, nguyên tắc vẫn là: **chỉ composition root được gọi `new` trên adapter**. Nếu use case tự `new PostgresOrderRepository()`, nó đã phụ thuộc Postgres và không còn test được bằng adapter giả.
:::
:::en
## 7. The composition root: the only place that knows everything

If nobody in the core knows concrete classes, who creates them? The **composition root**: a single place, as close to the process entry point as possible, where every object is instantiated and wired together. What it does at startup:

1. Read configuration (environment variables, config files).
2. Create shared infrastructure resources: connection pool, HTTP client, Kafka producer.
3. Create driven adapters, passing resources in: `new PostgresOrderRepository(pool)`.
4. Create use cases, passing adapters in through constructors.
5. Create driving adapters, passing use cases in: Express routers, Kafka consumers.
6. Start accepting requests.

Each process can have its own composition root: the API server wires Express to `PlaceOrder`, a worker wires a Kafka consumer to the same `PlaceOrder`, tests wire fake adapters. Same core, three assemblies.

You can wire by hand as in the example (simple, readable, mistakes show up at compile time) or use a DI container (NestJS, InversifyJS, tsyringe). A container helps when the graph is large, but has a cost: decorators like `@Injectable()` on use cases mean the core imports a DI framework. Many teams accept that; some keep the core clean by declaring providers in the outer layer. Whatever you choose, the principle stays: **only the composition root calls `new` on adapters**. If a use case does `new PostgresOrderRepository()` itself, it depends on Postgres and can no longer be tested with a fake adapter.
:::

:::vi
## 8. Transaction thuộc về đâu: Unit of Work

Use case thường là ranh giới transaction: "đặt hàng" phải lưu `orders`, `order_items` và trừ tồn kho một cách atomic. Nhưng use case không được biết `BEGIN/COMMIT` của PostgreSQL, và các repository riêng lẻ mỗi cái lấy một connection khác nhau từ pool thì không thể chung một transaction.

Giải pháp phổ biến là port **Unit of Work**. Cơ chế:

1. Application định nghĩa port: `UnitOfWork.run<T>(work: (repos) => Promise<T>): Promise<T>`, trong đó `repos` là tập repository dùng chung một transaction.
2. Use case gọi `uow.run(async ({ orders, stock }) => { ... })`. Nó chỉ biết "các thao tác trong callback là một đơn vị".
3. Adapter `PostgresUnitOfWork` implement: lấy **một** client từ pool, chạy `BEGIN`, tạo các repository gắn với **chính client đó**, gọi callback.
4. Callback xong không lỗi thì `COMMIT`; ném lỗi thì `ROLLBACK`. Cuối cùng luôn trả client về pool.

Điểm quan trọng ở bước 3: repository phải nhận connection đang trong transaction, không tự lấy từ pool. Đó là lý do `PostgresOrderRepository` ở trên nhận `Queryable` (có thể là pool hoặc một client), xem thêm [Connection pool](#/backend/middle/connection-pooling).

Ví dụ `PlaceOrder` có một vấn đề tinh tế cần nêu khi phỏng vấn: gọi cổng thanh toán rồi mới lưu đơn. Nếu lưu thất bại thì tiền đã bị trừ mà không có đơn. Unit of Work không cứu được, vì cổng thanh toán là hệ thống ngoài, nằm ngoài transaction database. Kiến trúc không tự giải quyết tính nhất quán; bạn vẫn cần idempotency key, trạng thái trung gian, hoặc outbox (xem [Giao dịch phân tán](#/backend/senior/distributed-transactions)). Thứ tự an toàn hơn được minh họa ở sơ đồ dưới.
:::
:::en
## 8. Where transactions belong: Unit of Work

The use case is usually the transaction boundary: "place order" must save `orders`, `order_items` and decrement stock atomically. But the use case mustn't know PostgreSQL's `BEGIN/COMMIT`, and separate repositories each grabbing a different connection from the pool can't share a transaction.

The common solution is a **Unit of Work** port. The mechanism:

1. The application defines the port: `UnitOfWork.run<T>(work: (repos) => Promise<T>): Promise<T>`, where `repos` is a set of repositories sharing one transaction.
2. The use case calls `uow.run(async ({ orders, stock }) => { ... })`. It only knows "the operations in this callback are one unit".
3. The `PostgresUnitOfWork` adapter implements it: take **one** client from the pool, run `BEGIN`, build repositories bound to **that same client**, call the callback.
4. If the callback finishes without error, `COMMIT`; if it throws, `ROLLBACK`. Always release the client back to the pool at the end.

The key point in step 3: repositories must receive the connection that is inside the transaction, not take their own from the pool. That's why `PostgresOrderRepository` above accepts a `Queryable` (a pool or a single client); see also [Connection pooling](#/backend/middle/connection-pooling).

The `PlaceOrder` example has a subtle issue worth raising in an interview: it charges the payment gateway before saving the order. If the save fails, money is taken with no order. A Unit of Work can't save you, because the payment gateway is an external system outside the database transaction. The architecture doesn't solve consistency by itself; you still need an idempotency key, an intermediate state, or an outbox (see [Distributed transactions](#/backend/senior/distributed-transactions)). A safer ordering is shown in the diagram below.
:::

```ts
// application/ports/unit-of-work.ts
export interface UnitOfWork {
  run<T>(work: (repos: { orders: OrderRepository; stock: StockRepository }) => Promise<T>): Promise<T>
}

// infrastructure/postgres-unit-of-work.ts
export class PostgresUnitOfWork implements UnitOfWork {
  constructor(private pool: Pool) {}
  async run<T>(work: (repos: { orders: OrderRepository; stock: StockRepository }) => Promise<T>) {
    const client = await this.pool.connect()        // ONE connection for the whole unit
    try {
      await client.query('BEGIN')
      const result = await work({
        orders: new PostgresOrderRepository(client),  // bound to the same client
        stock: new PostgresStockRepository(client),
      })
      await client.query('COMMIT')
      return result
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }
}
```

```mermaid
flowchart TD
    A["1. uow.run: save order as pending, reserve stock"] --> B{"Commit ok?"}
    B -- "No" --> X["Return error, nothing charged"]
    B -- "Yes" --> C["2. payments.charge with idempotencyKey = orderId"]
    C --> D{"Charge result"}
    D -- "Declined" --> E["3a. uow.run: mark order failed, release stock"]
    D -- "Success" --> F["3b. uow.run: mark order paid"]
    D -- "Timeout or crash" --> G["Order stays pending"]
    G --> H["Reconciliation job retries charge with same key"]
    H --> D
```

:::vi
## 9. Test theo kiến trúc

Lợi ích rõ nhất của kiến trúc này là chiến lược test tách bạch theo tầng:

| Tầng test | Kiểm tra cái gì | Dùng gì thay hạ tầng | Tốc độ |
|---|---|---|---|
| Domain unit test | Bất biến, tính toán, chuyển trạng thái của entity | Không cần gì, chỉ là object thuần | Rất nhanh |
| Use case test | Điều phối: gọi port nào, thứ tự, xử lý lỗi | Adapter giả trong bộ nhớ (`InMemoryOrderRepository`, `FakePaymentGateway`) | Nhanh |
| Adapter integration test | Adapter có đúng hợp đồng port không: SQL đúng, map đúng | Database thật (ví dụ trong container) | Chậm hơn |
| End-to-end | Toàn bộ lắp ráp qua composition root | Hệ thống thật hoặc gần thật | Chậm nhất, ít nhất |

Một kỹ thuật hữu ích là **contract test cho port**: viết một bộ test cho `OrderRepository` (lưu rồi đọc lại được, `findById` trả `null` khi không có) và chạy nó với **cả** `InMemoryOrderRepository` lẫn `PostgresOrderRepository`. Nhờ vậy adapter giả dùng trong use case test được đảm bảo hành xử giống adapter thật, tránh tình huống test xanh nhưng production đỏ.

Phân biệt **fake** và **mock**: fake là implementation đơn giản nhưng hoạt động thật (map trong bộ nhớ); mock ghi lại lời gọi để kiểm tra. Test use case bằng fake thường bền hơn, vì nó kiểm tra kết quả chứ không ràng buộc vào chi tiết gọi hàm.
:::
:::en
## 9. Testing along the architecture

The clearest benefit of this architecture is a test strategy split cleanly by layer:

| Test layer | What it checks | What replaces infrastructure | Speed |
|---|---|---|---|
| Domain unit test | Entity invariants, calculations, state transitions | Nothing, plain objects | Very fast |
| Use case test | Orchestration: which ports are called, order, error handling | In-memory fake adapters (`InMemoryOrderRepository`, `FakePaymentGateway`) | Fast |
| Adapter integration test | Does the adapter honor the port's contract: correct SQL, correct mapping | A real database (e.g. in a container) | Slower |
| End-to-end | The full assembly via the composition root | The real or near-real system | Slowest, fewest |

A useful technique is a **port contract test**: write one test suite for `OrderRepository` (save then read back, `findById` returns `null` when missing) and run it against **both** `InMemoryOrderRepository` and `PostgresOrderRepository`. That guarantees the fake used in use case tests behaves like the real adapter, avoiding green tests with a red production.

Distinguish **fakes** from **mocks**: a fake is a simple but working implementation (an in-memory map); a mock records calls for assertions. Use case tests with fakes are usually more robust, because they check outcomes rather than binding to call details.
:::

:::vi
## 10. Những câu hỏi thực tế khi áp dụng

**Validation ở đâu?** Validation **hình dạng dữ liệu** (trường bắt buộc, kiểu, định dạng email) ở adapter, vì nó phụ thuộc giao thức: JSON có kiểu khác message Kafka. Validation **quy tắc nghiệp vụ** (không đặt quá 10 sản phẩm khuyến mãi) ở domain, để mọi kênh gọi vào đều được bảo vệ như nhau. Nếu đặt quy tắc nghiệp vụ trong controller HTTP, consumer Kafka sẽ bỏ qua nó.

**Có được dùng decorator của ORM trên entity không?** Theo đúng Dependency Rule thì không: entity có `@Entity()` của TypeORM là domain phụ thuộc framework. Trong thực tế nhiều team chấp nhận đánh đổi này để bớt code mapping, nhất là khi model domain và schema gần như trùng nhau. Đây là quyết định có ý thức, nên ghi lại lý do; điều không nên là để domain gọi thẳng query builder.

**DTO và mapping:** mỗi ranh giới có model riêng (request DTO, domain entity, persistence row, response DTO), như bảng ở mục 5. Đó là chi phí thật: nhiều code mapping hơn. Đổi lại, thay đổi schema database không lan tới API và ngược lại. Không cần DTO riêng ở mọi ranh giới nếu chúng giống hệt nhau; tách khi chúng bắt đầu khác.

**Đọc dữ liệu thì sao?** Không phải mọi request đều cần đi qua entity. Một màn hình báo cáo chỉ đọc có thể dùng một **query port** trả thẳng DTO đọc, thậm chí viết SQL tối ưu trong adapter, bỏ qua domain. Entity tồn tại để bảo vệ bất biến khi **ghi**; khi chỉ đọc, ép mọi thứ qua entity thường chỉ làm chậm. Đây là ý tưởng nền của CQRS (xem [Event sourcing và CQRS](#/backend/senior/event-sourcing-cqrs)).

**Quan hệ với DDD:** Clean/Hexagonal nói về **hướng phụ thuộc**; Domain-Driven Design nói về **cách mô hình hóa nghiệp vụ** (aggregate, value object, bounded context, ubiquitous language). Hai thứ thường đi cùng nhau, vì cùng đặt domain ở trung tâm, nhưng dùng cái này không bắt buộc dùng cái kia.
:::
:::en
## 10. Practical questions when applying it

**Where does validation go?** **Shape** validation (required fields, types, email format) belongs in the adapter, since it depends on the protocol: JSON is typed differently from a Kafka message. **Business rule** validation (no more than 10 promotional items) belongs in the domain, so every entry point is protected the same way. Put a business rule in the HTTP controller, and the Kafka consumer skips it.

**May entities carry ORM decorators?** Strictly by the Dependency Rule, no: an entity with TypeORM's `@Entity()` is a domain that depends on a framework. In practice many teams accept this trade-off to cut mapping code, especially when the domain model and the schema are nearly identical. It's a conscious decision, so record why; what you shouldn't do is let the domain call a query builder directly.

**DTOs and mapping:** each boundary has its own model (request DTO, domain entity, persistence row, response DTO), as in the table in section 5. That's a real cost: more mapping code. In exchange, database schema changes don't leak into the API and vice versa. You don't need a separate DTO at every boundary if they are identical; split them when they start to diverge.

**What about reads?** Not every request needs to go through an entity. A read-only report screen can use a **query port** that returns read DTOs directly, even with hand-tuned SQL in the adapter, bypassing the domain. Entities exist to protect invariants on **writes**; for reads, forcing everything through entities usually just slows things down. This is the seed idea of CQRS (see [Event sourcing and CQRS](#/backend/senior/event-sourcing-cqrs)).

**Relationship to DDD:** Clean/Hexagonal is about **dependency direction**; Domain-Driven Design is about **how to model the business** (aggregates, value objects, bounded contexts, ubiquitous language). They often go together since both put the domain at the center, but using one doesn't require the other.
:::

:::vi
## 11. Khi nào nên và không nên dùng

**Nên dùng khi:**
- Nghiệp vụ phức tạp và sống lâu: tài chính, bảo hiểm, logistics, đặt chỗ; nơi quy tắc nghiệp vụ là tài sản chính.
- Nhiều kênh gọi vào cùng một nghiệp vụ (REST, gRPC, queue, batch job).
- Hạ tầng có khả năng thay đổi thật sự (nhiều nhà cung cấp thanh toán, chuyển từ monolith sang service).
- Cần test nghiệp vụ nhanh và nhiều, không phụ thuộc môi trường.

**Không nên (hoặc chỉ áp dụng nhẹ) khi:**
- Ứng dụng chủ yếu là CRUD: nhận form, validate, lưu, trả về. Bốn tầng và ba lớp mapping cho một thao tác `INSERT` là lãng phí; framework như NestJS, Rails, Django với cấu trúc mặc định thường hiệu quả hơn.
- Prototype, MVP cần ra mắt nhanh để kiểm chứng ý tưởng.
- Team nhỏ chưa quen với khái niệm, dễ tạo ra những interface chỉ có đúng một implementation mà không mang lại lợi ích.

Lý lẽ "để sau này dễ đổi database" thường yếu: trong thực tế rất ít dự án đổi database. Lý do mạnh hơn để dùng kiến trúc này là **test được nghiệp vụ một cách độc lập** và **giữ cho logic nghiệp vụ dễ đọc**. Cách tiếp cận thực dụng: bắt đầu đơn giản, tách port cho những thứ thực sự có lợi (thanh toán, gửi thông báo, thời gian, dịch vụ ngoài), và đưa logic phức tạp vào domain khi nó xuất hiện. Kiến trúc có thể áp dụng **theo từng module**: module thanh toán dùng hexagonal đầy đủ, module quản lý banner dùng CRUD đơn giản.

Để giữ Dependency Rule không bị phá theo thời gian, hãy kiểm tra tự động: công cụ như `dependency-cruiser` hay quy tắc ESLint giới hạn import (ví dụ `no-restricted-imports`) có thể chặn `domain/` import từ `infrastructure/` ngay trong CI. Quy tắc viết trên wiki sẽ bị quên; quy tắc làm đỏ CI thì không.
:::
:::en
## 11. When to use it and when not to

**Use it when:**
- The business logic is complex and long-lived: finance, insurance, logistics, booking; where business rules are the main asset.
- Many entry points call the same business logic (REST, gRPC, queues, batch jobs).
- Infrastructure is genuinely likely to change (multiple payment providers, moving from a monolith to services).
- You need many fast business tests independent of the environment.

**Don't (or apply it lightly) when:**
- The app is mostly CRUD: receive a form, validate, save, return. Four layers and three mappings for one `INSERT` is waste; frameworks like NestJS, Rails or Django with their default structure are usually more effective.
- It's a prototype or MVP that must ship fast to validate an idea.
- A small team new to the concepts tends to produce interfaces with exactly one implementation that add no value.

The argument "so we can switch databases later" is usually weak: very few projects actually switch databases. The stronger reasons are **testing business logic in isolation** and **keeping business logic readable**. A pragmatic approach: start simple, introduce ports where they truly pay off (payments, notifications, time, external services), and move complex logic into the domain as it appears. The architecture can be applied **per module**: the payments module goes fully hexagonal, the banner management module stays simple CRUD.

To keep the Dependency Rule from eroding over time, check it automatically: tools like `dependency-cruiser` or an ESLint import restriction rule (e.g. `no-restricted-imports`) can block `domain/` from importing `infrastructure/` in CI. A rule on a wiki gets forgotten; a rule that turns CI red doesn't.
:::

:::vi
## 12. Lỗi hay gặp

- Tạo đủ thư mục `domain/application/infrastructure` nhưng domain vẫn import Prisma client hoặc `express.Request`.
- Đặt interface repository trong `infrastructure/`: có interface nhưng phụ thuộc vẫn hướng ra ngoài.
- **Anemic domain model:** entity chỉ có getter/setter, mọi quy tắc nằm trong use case. Kiến trúc đúng hình thức nhưng nghiệp vụ vẫn rải rác.
- Port đặt theo công nghệ (`RedisCachePort`, `S3Port`) thay vì theo nhu cầu (`FileStorage`, `RateCache`).
- Interface cho mọi class, kể cả những thứ không bao giờ có implementation thứ hai và không cần thay bằng fake.
- Use case gọi use case khác lồng nhau sâu, tạo ra đồ thị phụ thuộc rối. Logic dùng chung nên chuyển xuống domain service.
- Repository tự lấy connection từ pool trong khi use case cần transaction, khiến các thao tác "trong cùng transaction" thực ra chạy trên các connection khác nhau.
- Để lỗi của thư viện (lỗi Stripe, lỗi `pg`) rò thẳng vào use case thay vì dịch thành lỗi của port.
- Quên rằng kiến trúc không giải quyết tính nhất quán phân tán: vẫn cần idempotency, outbox, transaction đúng chỗ.
:::
:::en
## 12. Common mistakes

- Creating the `domain/application/infrastructure` folders while the domain still imports the Prisma client or `express.Request`.
- Putting repository interfaces in `infrastructure/`: there is an interface, but dependencies still point outward.
- **Anemic domain model:** entities with only getters/setters and every rule in use cases. Architecturally correct on paper, but the business logic is still scattered.
- Ports named after technology (`RedisCachePort`, `S3Port`) rather than needs (`FileStorage`, `RateCache`).
- Interfaces for every class, including ones that will never have a second implementation and never need a fake.
- Use cases calling other use cases deeply nested, creating a tangled dependency graph. Shared logic belongs in a domain service.
- Repositories taking their own connection from the pool while the use case needs a transaction, so operations "in the same transaction" actually run on different connections.
- Letting library errors (Stripe errors, `pg` errors) leak straight into the use case instead of translating them into port errors.
- Forgetting that the architecture doesn't solve distributed consistency: you still need idempotency, outboxes, transactions in the right place.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Dependency Rule là gì? Làm sao use case lưu được dữ liệu mà không phụ thuộc vào database? / What is the Dependency Rule? How does a use case save data without depending on the database?</summary>

:::vi
Dependency Rule nói rằng phụ thuộc trong source code chỉ hướng vào trong: domain và use case không import gì từ framework, database hay HTTP. Để lưu dữ liệu, tầng application định nghĩa một interface như `OrderRepository` theo ngôn ngữ nghiệp vụ, và interface đó thuộc về application chứ không thuộc infrastructure. Tầng infrastructure viết `PostgresOrderRepository` implement interface đó, nên nó import từ trong ra. Composition root lúc khởi động tạo implementation và tiêm vào use case. Luồng gọi lúc chạy đi từ use case ra database, nhưng phụ thuộc source code thì ngược lại, từ adapter vào interface. Đó là Dependency Inversion.
:::
:::en
The Dependency Rule says source code dependencies only point inward: domain and use cases import nothing from frameworks, databases or HTTP. To save data, the application layer defines an interface like `OrderRepository` in business terms, and that interface belongs to the application, not to infrastructure. The infrastructure layer writes `PostgresOrderRepository` implementing it, so it imports from the inside. The composition root creates the implementation at startup and injects it into the use case. At runtime calls flow from the use case out to the database, but the source dependency goes the other way, from the adapter to the interface. That's Dependency Inversion.
:::

</details>

<details>
<summary>Q2. Khác biệt giữa kiến trúc phân lớp truyền thống và Hexagonal là gì? / How does traditional layered architecture differ from Hexagonal?</summary>

:::vi
Trong kiến trúc phân lớp truyền thống, phụ thuộc đi từ trên xuống: controller phụ thuộc service, service phụ thuộc repository và thường phụ thuộc trực tiếp vào model của ORM, nên database nằm ở "đáy" và nghiệp vụ phụ thuộc vào nó. Trong Hexagonal, nghiệp vụ ở trung tâm và định nghĩa port; cả HTTP lẫn database đều là adapter ở rìa và phụ thuộc vào nghiệp vụ. Hệ quả là nghiệp vụ test được với adapter giả trong bộ nhớ, thêm kênh gọi mới hoặc thay hạ tầng không chạm vào domain. Nếu kiến trúc phân lớp dùng interface cho repository đặt ở tầng service thì nó đã tiến rất gần Hexagonal.
:::
:::en
In traditional layered architecture, dependencies flow downward: the controller depends on the service, the service depends on the repository and often directly on ORM models, so the database is at the "bottom" and the business logic depends on it. In Hexagonal, the business logic is at the center and defines ports; both HTTP and the database are adapters at the edge that depend on the business logic. As a result, the business logic can be tested with in-memory fake adapters, and adding entry points or swapping infrastructure doesn't touch the domain. A layered architecture whose repository interfaces live in the service layer is already very close to Hexagonal.
:::

</details>

<details>
<summary>Q3. Một dự án CRUD quản trị nội bộ có nên dùng Clean Architecture không? / Should an internal CRUD admin project use Clean Architecture?</summary>

:::vi
Thường là không, hoặc chỉ ở mức nhẹ. Nếu phần lớn thao tác là nhận form, validate rồi lưu, thì nhiều tầng, nhiều interface và mapping chỉ thêm code mà không thêm giá trị; cấu trúc mặc định của framework là đủ và giúp team đi nhanh. Tôi sẽ giữ vài nguyên tắc rẻ: tách logic nghiệp vụ khỏi controller, bọc dịch vụ bên ngoài sau một interface để test, và đặt kiểm tra import tự động. Nếu sau này một phần nghiệp vụ trở nên phức tạp, như tính lương hay duyệt nhiều cấp, thì áp dụng hexagonal đầy đủ cho riêng module đó.
:::
:::en
Usually not, or only lightly. If most operations are receive a form, validate and save, then many layers, interfaces and mappings add code without adding value; the framework's default structure is enough and keeps the team fast. I'd keep a few cheap principles: business logic out of controllers, external services behind an interface for testing, and automated import checks. If part of the domain later becomes complex, like payroll or multi-level approvals, apply full hexagonal to just that module.
:::

</details>

<details>
<summary>Q4. Trong ví dụ PlaceOrder, nếu lưu đơn thất bại sau khi đã trừ tiền thì sao? Kiến trúc có giúp gì không? / In the PlaceOrder example, what if saving fails after charging? Does the architecture help?</summary>

:::vi
Kiến trúc không tự giải quyết vấn đề nhất quán này: thanh toán là hệ thống ngoài, không nằm trong transaction của database, nên Unit of Work cũng không bao được nó. Cách xử lý: lưu đơn ở trạng thái `pending` trước trong một transaction, rồi mới gọi thanh toán với idempotency key là order ID, sau đó cập nhật `paid` trong transaction thứ hai. Nếu bước cuối lỗi hoặc tiến trình chết, retry an toàn nhờ idempotency key, và một job đối soát xử lý các đơn kẹt ở `pending`. Hoặc dùng outbox để phát sự kiện và xử lý thanh toán bất đồng bộ. Điều kiến trúc giúp được là logic này nằm rõ ràng ở một use case, và có thể test mọi kịch bản lỗi bằng adapter giả mô phỏng thanh toán bị từ chối, timeout hay repository lỗi.
:::
:::en
The architecture doesn't solve this consistency problem by itself: the payment provider is an external system outside the database transaction, so a Unit of Work can't cover it either. The fix: save the order as `pending` first in one transaction, then charge with the order ID as the idempotency key, then update to `paid` in a second transaction. If the last step fails or the process dies, retrying is safe thanks to the idempotency key, and a reconciliation job handles orders stuck in `pending`. Or use an outbox to emit an event and process payment asynchronously. What the architecture does help with is that this logic sits clearly in one use case, and every failure scenario can be tested with fake adapters simulating a declined payment, a timeout or a failing repository.
:::

</details>

<details>
<summary>Q5. Làm sao để nhiều repository cùng chạy trong một transaction mà use case không biết SQL? / How do several repositories share one transaction without the use case knowing SQL?</summary>

:::vi
Dùng port Unit of Work. Use case gọi `uow.run(callback)` và nhận các repository qua tham số của callback. Adapter Postgres lấy một client duy nhất từ pool, chạy `BEGIN`, tạo các repository gắn với chính client đó rồi gọi callback; xong thì `COMMIT`, lỗi thì `ROLLBACK`, cuối cùng luôn `release` client. Điểm hay bị sai là repository tự lấy connection từ pool: khi đó mỗi câu lệnh chạy trên một connection khác và không thuộc transaction nào chung. Một cách khác là truyền transaction ngầm qua AsyncLocalStorage, tiện hơn nhưng khó thấy hơn khi đọc code.
:::
:::en
Use a Unit of Work port. The use case calls `uow.run(callback)` and receives repositories as the callback's parameters. The Postgres adapter takes a single client from the pool, runs `BEGIN`, builds repositories bound to that client and calls the callback; on success `COMMIT`, on error `ROLLBACK`, and always `release` the client at the end. The usual mistake is repositories taking their own connection from the pool: then each statement runs on a different connection and they share no transaction. An alternative is passing the transaction implicitly via AsyncLocalStorage, more convenient but harder to see when reading the code.
:::

</details>

:::vi
## 14. Tóm tắt

- Clean, Hexagonal và Onion cùng một ý tưởng: nghiệp vụ ở trung tâm, không phụ thuộc framework, database, HTTP.
- Dependency Rule: phụ thuộc source code chỉ hướng vào trong; thực hiện bằng Dependency Inversion (interface thuộc về bên dùng) và DI. Đồ thị import và đồ thị gọi đi ngược chiều nhau.
- Port do ứng dụng định nghĩa theo ngôn ngữ nghiệp vụ; driving adapter (HTTP, queue, CLI, test) gọi vào, driven adapter (DB, thanh toán) được gọi ra.
- Một request đổi hình dạng qua từng ranh giới: JSON thô, command, entity, row, response DTO.
- Composition root là nơi duy nhất biết mọi class cụ thể; transaction qua port Unit of Work dùng một connection duy nhất.
- Kiến trúc không giải quyết nhất quán với hệ thống ngoài: vẫn cần trạng thái trung gian, idempotency, đối soát hoặc outbox.
- Đáng giá cho nghiệp vụ phức tạp và sống lâu; quá mức cho CRUD đơn giản. Áp dụng theo module và kiểm tra import tự động trong CI.
:::
:::en
## 14. Summary

- Clean, Hexagonal and Onion share one idea: business logic at the center, independent of frameworks, databases, HTTP.
- The Dependency Rule: source dependencies only point inward; implemented with Dependency Inversion (the interface belongs to its user) and DI. The import graph and the call graph point in opposite directions.
- Ports are defined by the application in business language; driving adapters (HTTP, queues, CLI, tests) call in, driven adapters (DB, payments) are called out to.
- A request changes shape at each boundary: raw JSON, command, entity, rows, response DTO.
- The composition root is the only place that knows every concrete class; transactions go through a Unit of Work port using a single connection.
- The architecture doesn't solve consistency with external systems: you still need intermediate states, idempotency, reconciliation or an outbox.
- Worth it for complex, long-lived domains; overkill for simple CRUD. Apply per module and enforce imports automatically in CI.
:::
