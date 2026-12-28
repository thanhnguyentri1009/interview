---
title_vi: Unit test và integration test cho API
title_en: Unit and integration testing for APIs
summary_vi: "Test giúp bạn dám sửa code mà không sợ làm hỏng thứ khác. Bài này giải thích test runner thực sự chạy test thế nào, mock hoạt động ra sao bên trong, một request Supertest đi qua app và database thật như thế nào, cách cô lập dữ liệu giữa các test, và vì sao test bị flaky."
summary_en: "Tests let you change code without fear of breaking something else. This article explains how a test runner actually executes tests, how mocks work inside, how a Supertest request travels through the app and a real database, how to isolate data between tests, and why tests become flaky."
tags: testing, unit-test, integration-test, nodejs, backend, interview
---

:::vi
## 1. Vấn đề: vì sao backend cần test tự động?

Không có test, mỗi lần sửa code bạn phải tự gọi lại từng API bằng Postman để chắc không hỏng gì. Với 5 endpoint thì còn làm được; với 80 endpoint, mỗi cái có trường hợp thành công, input sai, chưa đăng nhập, không có quyền, thì chắc chắn bạn sẽ bỏ sót. Lỗi lọt lên production, và lần sau bạn ngại sửa code cũ vì "đụng vào là hỏng".

Test tự động giải quyết đúng nỗi sợ đó:

- **Phát hiện lỗi sớm:** bug bị bắt trong CI trước khi merge, khi bối cảnh còn nóng và chi phí sửa thấp nhất, thay vì khách hàng phát hiện.
- **Tự tin refactor:** đổi cấu trúc code mà test vẫn xanh nghĩa là hành vi quan sát được không đổi. Đây là lý do số một để viết test.
- **Tài liệu sống:** đọc test là biết hàm hay endpoint được kỳ vọng làm gì, kể cả trường hợp biên. Khác với tài liệu viết tay, test sai thì CI đỏ, nên nó không thể lỗi thời mà không ai biết.
- **Thiết kế tốt hơn:** code khó test thường là code dính chặt vào nhau (tự `import` database, gọi `new Date()` khắp nơi, logic trộn với I/O). Muốn test được, bạn buộc phải tách chúng ra.

Ở cấp Junior, nhà tuyển dụng mong bạn viết được unit test và integration test cho code của mình, hiểu khi nào dùng loại nào, mock đúng cách, và giải thích được vì sao một test lúc xanh lúc đỏ. Để làm được điều đó, cần hiểu công cụ test **chạy như thế nào**, không chỉ thuộc cú pháp `expect`.
:::
:::en
## 1. The problem: why does a backend need automated tests?

Without tests, every change means manually calling each API in Postman to make sure nothing broke. With 5 endpoints that's doable; with 80 endpoints, each with a success case, invalid input, unauthenticated, forbidden, you will definitely miss something. Bugs reach production, and next time you're afraid to touch old code because "touching it breaks it".

Automated tests address exactly that fear:

- **Early bug detection:** bugs are caught in CI before merge, while the context is fresh and fixing is cheapest, not by customers.
- **Confidence to refactor:** if you restructure code and tests stay green, observable behaviour is unchanged. This is the number one reason to write tests.
- **Living documentation:** reading the tests tells you what a function or endpoint is expected to do, edge cases included. Unlike hand-written docs, a wrong test turns CI red, so it can't silently go stale.
- **Better design:** hard-to-test code is usually tightly coupled (importing the database directly, calling `new Date()` everywhere, logic mixed with I/O). To make it testable, you're forced to separate those concerns.

At Junior level, interviewers expect you to write unit and integration tests for your own code, know when each fits, mock properly, and explain why a test flips between green and red. To do that you need to understand **how the tooling runs**, not just the `expect` syntax.
:::

:::vi
## 2. Các loại test và chọn loại nào

- **Unit test:** kiểm tra một đơn vị nhỏ (một hàm, một class) **tách biệt** khỏi thế giới bên ngoài. Không database, không mạng, không file. Toàn bộ chạy trong bộ nhớ của một process, nên mỗi test chỉ tốn vài mili-giây và có thể có hàng nghìn test.
- **Integration test:** kiểm tra nhiều thành phần **chạy cùng nhau thật sự**: router HTTP, middleware, service, repository và một database thật. Chậm hơn (phải mở connection, chạy SQL thật) nhưng bắt được lỗi mà unit test không thể thấy: câu SQL sai, migration thiếu cột, middleware xác thực đặt sai thứ tự, JSON serialize sai kiểu ngày tháng.
- **End-to-end (E2E) test:** kiểm tra cả hệ thống từ góc nhìn người dùng (giao diện, nhiều service). Chậm và dễ flaky nhất, chỉ nên có ít, cho các luồng quan trọng. Xem [Test fullstack](#/fullstack/middle/fullstack-testing).

**Kim tự tháp test** gợi ý: nhiều unit test ở đáy, ít integration test hơn ở giữa, rất ít E2E ở đỉnh. Lý do là chi phí: càng lên cao, test càng chậm, càng khó tìm nguyên nhân khi fail. Tuy vậy, với backend kiểu CRUD mà phần lớn logic là đọc ghi database, nhiều team chọn **nhiều integration test hơn** (mô hình "testing trophy"). Lý do: nếu một service chỉ gọi repository rồi trả kết quả, unit test với repository bị mock hoàn toàn chỉ kiểm tra rằng mock trả về đúng thứ bạn cấu hình, gần như không có giá trị.

Quy tắc thực dụng, thể hiện trong sơ đồ dưới: **logic nghiệp vụ thuần** (tính giá, kiểm tra điều kiện, chuyển trạng thái) thì unit test; **mọi thứ chạm vào database hoặc HTTP** thì integration test; **dịch vụ bên ngoài** thì thay bằng fake ở ranh giới.
:::
:::en
## 2. Types of tests and which one to pick

- **Unit test:** checks one small unit (a function, a class) **in isolation** from the outside world. No database, no network, no files. It all runs in one process's memory, so each test takes milliseconds and you can have thousands.
- **Integration test:** checks several components **actually running together**: HTTP router, middleware, service, repository and a real database. Slower (connections to open, real SQL to run), but it catches bugs unit tests can't see: wrong SQL, a migration missing a column, auth middleware in the wrong order, dates serialized to JSON the wrong way.
- **End-to-end (E2E) test:** checks the whole system from a user's perspective (UI, several services). The slowest and most flaky, so keep only a few for critical flows. See [Fullstack testing](#/fullstack/middle/fullstack-testing).

The **test pyramid** suggests many unit tests at the bottom, fewer integration tests in the middle, very few E2E at the top. The reason is cost: the higher you go, the slower the tests and the harder it is to find the cause of a failure. Still, for CRUD-heavy backends where most logic is reading and writing the database, many teams deliberately write **more integration tests** (the "testing trophy" shape). The reason: if a service just calls a repository and returns the result, a unit test with a fully mocked repository only checks that the mock returns what you configured, which is nearly worthless.

The practical rule, shown in the diagram below: **pure business logic** (pricing, rule checks, state transitions) gets unit tests; **anything touching the database or HTTP** gets integration tests; **external services** are replaced with fakes at the boundary.
:::

```mermaid
flowchart TD
    A["Code to test"] --> B{"Pure logic, no I/O?"}
    B -- "Yes" --> U["Unit test, no doubles needed"]
    B -- "No" --> C{"Touches our DB or HTTP layer?"}
    C -- "Yes" --> I["Integration test with real DB in Docker"]
    C -- "No, calls a third party" --> D{"Do we own that service?"}
    D -- "No" --> F["Fake it at the boundary: nock, msw, fake client"]
    D -- "Yes, but slow or flaky" --> S["Stub it in unit tests, cover it in a few integration tests"]
    I --> E["Keep a few E2E tests for critical flows"]
```

:::vi
## 3. Bên trong test runner: một lần chạy `vitest` diễn ra thế nào

Vitest và Jest có cách tổ chức rất giống nhau. Hiểu luồng chạy giúp bạn giải thích được nhiều hiện tượng "kỳ lạ" như test chạy riêng thì pass mà chạy cả bộ thì fail. Khi bạn gõ `npx vitest run`:

1. **Tìm file test.** Runner quét thư mục theo pattern cấu hình (mặc định các file như `*.test.ts`, `*.spec.ts`).
2. **Phân phối file cho các worker.** Mỗi file test được chạy trong một worker (thread hoặc child process, tùy cấu hình pool). Theo mặc định, mỗi file có **môi trường module riêng**: biến toàn cục và module đã import ở file A không lẫn sang file B. Các file khác nhau có thể chạy **song song** trên nhiều worker.
3. **Thu thập (collect).** Worker import file test. Lúc này các lời gọi `describe` và `it` chưa chạy test nào cả; chúng chỉ **đăng ký** test và hook vào một cây. Code nằm trực tiếp trong thân `describe` (ngoài `it` và hook) chạy ngay ở bước này.
4. **Chạy theo cây.** Với mỗi khối `describe`: chạy `beforeAll` một lần, rồi với **từng** test: `beforeEach` → thân test → `afterEach`. Cuối khối chạy `afterAll`. Trong một file, các test chạy **tuần tự** theo mặc định.
5. **Quyết định pass hay fail.** Một test fail khi thân hàm **ném lỗi** (mỗi `expect` sai sẽ ném một `AssertionError`) hoặc khi **Promise nó trả về bị reject**. Nếu hàm test trả về Promise, runner `await` Promise đó trước khi coi test là xong. Nếu không ném lỗi và không trả Promise, test được coi là pass **ngay khi hàm return**.
6. **Báo cáo.** Worker gửi kết quả về process chính để in và tính exit code. Exit code khác 0 làm CI đỏ.

Bước 5 là chìa khóa của câu hỏi phỏng vấn kinh điển "quên `await` thì sao". Bước 2 và 4 giải thích hai loại phụ thuộc giữa các test: trong cùng file, test sau thấy được trạng thái mà test trước để lại (biến dùng chung, dữ liệu trong database); giữa các file chạy song song, nếu cùng dùng **một database**, chúng có thể giẫm lên dữ liệu của nhau.

Sơ đồ sau cho thấy thứ tự hook với một `describe` có hai test.
:::
:::en
## 3. Inside the test runner: what a `vitest` run actually does

Vitest and Jest are organized very similarly. Understanding the flow explains many "weird" effects, such as a test passing alone but failing in the full suite. When you type `npx vitest run`:

1. **Find test files.** The runner scans directories using the configured pattern (by default files like `*.test.ts`, `*.spec.ts`).
2. **Distribute files to workers.** Each test file runs in a worker (a thread or child process, depending on the pool setting). By default each file gets **its own module environment**: globals and modules imported in file A don't leak into file B. Different files may run **in parallel** across workers.
3. **Collect.** The worker imports the test file. At this point `describe` and `it` calls don't run any test; they only **register** tests and hooks into a tree. Code placed directly in a `describe` body (outside `it` and hooks) runs right now.
4. **Run the tree.** For each `describe` block: run `beforeAll` once, then for **each** test: `beforeEach` → test body → `afterEach`. At the end of the block, run `afterAll`. Within a file, tests run **sequentially** by default.
5. **Decide pass or fail.** A test fails when its body **throws** (every failing `expect` throws an `AssertionError`) or when **the Promise it returns rejects**. If the test function returns a Promise, the runner `await`s it before considering the test done. If nothing throws and no Promise is returned, the test is considered passed **as soon as the function returns**.
6. **Report.** Workers send results back to the main process, which prints them and sets the exit code. A non-zero exit code turns CI red.

Step 5 is the key to the classic interview question "what if you forget `await`". Steps 2 and 4 explain two kinds of coupling between tests: within one file, a later test sees the state an earlier one left behind (shared variables, database rows); across files running in parallel, if they share **one database**, they can trample each other's data.

The diagram below shows the hook order for a `describe` with two tests.
:::

```mermaid
sequenceDiagram
    participant R as Runner
    participant H as Hooks
    participant T as Tests
    R->>H: beforeAll (once per describe)
    R->>H: beforeEach
    R->>T: run test 1, await its Promise
    R->>H: afterEach
    R->>H: beforeEach
    R->>T: run test 2, await its Promise
    R->>H: afterEach
    R->>H: afterAll (once per describe)
    Note over R,T: A test fails only if it throws or its returned Promise rejects
```

:::vi
## 4. Cấu trúc một test tốt: Arrange – Act – Assert

Mỗi test nên có ba phần rõ ràng: **Arrange** (chuẩn bị dữ liệu, dependency), **Act** (gọi đúng một hành động cần test), **Assert** (kiểm tra kết quả). Một test chỉ nên kiểm tra **một hành vi**, và tên test mô tả hành vi đó bằng ngôn ngữ nghiệp vụ, ví dụ "từ chối đơn hàng khi hết hàng" chứ không phải "test createOrder 2". Khi test đó đỏ trong CI, chỉ đọc tên là biết hành vi nào bị hỏng.

Một test tốt có tính chất **FIRST**:
- **Fast:** nhanh, để dev chạy thường xuyên. Test chậm thì người ta lười chạy.
- **Independent:** không phụ thuộc test khác hay thứ tự chạy. Nhớ bước 4 ở trên: test chạy tuần tự trong file, nên test phụ thuộc thứ tự sẽ fail khi bạn chạy riêng nó bằng `it.only`, hoặc khi runner xáo thứ tự.
- **Repeatable:** chạy bao nhiêu lần cũng ra cùng kết quả, không phụ thuộc giờ hệ thống, múi giờ hay mạng.
- **Self-validating:** tự báo pass hay fail bằng assertion, không cần người đọc log.
- **Timely:** viết cùng lúc với code, khi bạn còn nhớ các trường hợp biên.

Tại sao "một hành vi mỗi test"? Vì `expect` đầu tiên sai sẽ ném lỗi và dừng test, các assertion phía sau không chạy. Nếu một test kiểm tra năm hành vi, bạn chỉ thấy lỗi đầu tiên, sửa xong mới thấy lỗi thứ hai.
:::
:::en
## 4. Anatomy of a good test: Arrange – Act – Assert

Every test should have three clear parts: **Arrange** (set up data and dependencies), **Act** (perform the single action under test), **Assert** (check the outcome). A test should check **one behaviour**, and its name should describe that behaviour in business terms, like "rejects an order when out of stock" rather than "test createOrder 2". When it turns red in CI, the name alone tells you which behaviour broke.

Good tests are **FIRST**:
- **Fast:** so developers run them often. Slow tests don't get run.
- **Independent:** no reliance on other tests or run order. Remember step 4 above: tests run sequentially within a file, so an order-dependent test fails when you run it alone with `it.only`, or when the runner shuffles the order.
- **Repeatable:** same result every time, regardless of the clock, time zone or network.
- **Self-validating:** pass/fail decided by assertions, no human reading logs.
- **Timely:** written alongside the code, while you still remember the edge cases.

Why "one behaviour per test"? Because the first failing `expect` throws and stops the test, so later assertions never run. If one test checks five behaviours, you only see the first failure, and only after fixing it do you see the second.
:::

:::vi
## 5. Test double: mock thực ra là gì bên trong

Để unit test được, service phải nhận dependency từ bên ngoài (qua constructor) thay vì tự `import` database. Đây chính là lợi ích của [dependency injection](#/backend/junior/layered-architecture). Trong test, ta truyền vào một **test double** (bản giả) có cùng "hình dạng" với dependency thật.

Các loại test double hay bị gọi chung là "mock", nhưng phân biệt được sẽ ghi điểm:
- **Stub:** trả về dữ liệu cố định để test chạy được (`findById` luôn trả một sản phẩm). Ta không quan tâm nó được gọi thế nào.
- **Mock / spy:** **ghi lại** cách nó được gọi, để assert "đã gọi `sendEmail` đúng một lần với tham số X". Spy thường bọc hàm thật và vẫn gọi hàm thật; mock thay thế hoàn toàn.
- **Fake:** một bản cài đặt đơn giản nhưng **chạy thật**, ví dụ repository lưu trong `Map` thay vì database. Fake có logic, nên test dùng fake ít phụ thuộc vào chi tiết gọi hàm hơn.

**`vi.fn()` hoạt động thế nào?** Nó không có phép màu gì. `vi.fn()` trả về một hàm bình thường, kèm một object trạng thái gắn vào nó (`mock.calls`, `mock.results`). Mỗi lần được gọi, hàm này:
1. Đẩy mảng tham số vào `mock.calls`.
2. Xem có cài đặt nào được cấu hình không (`mockResolvedValue`, `mockReturnValue`, `mockImplementation`); nếu có thì chạy, nếu không thì trả `undefined`.
3. Ghi kết quả (giá trị trả về hoặc lỗi ném ra) vào `mock.results`.

Matcher như `toHaveBeenCalledWith(99)` chỉ đơn giản là duyệt `mock.calls` và so sánh sâu (deep equal) với tham số mong đợi. Vì trạng thái này **tích lũy** qua các lần gọi, nếu dùng chung một mock giữa các test mà không reset, test sau sẽ thấy lời gọi của test trước. Đó là lý do có `vi.resetAllMocks()` trong `beforeEach`: nó xóa `mock.calls` và cả cài đặt đã cấu hình.

**Module mock** (`vi.mock('./mailer')`, `jest.mock(...)`) là kỹ thuật khác: runner chặn việc import module đó và trả về bản giả. Lời gọi `vi.mock` được **đưa lên đầu file (hoisting)** trước mọi `import`, vì module phải được thay trước khi code cần test import nó. Cách này tiện khi code chưa dùng dependency injection, nhưng ràng test vào đường dẫn file, nên refactor di chuyển file là test gãy. Khi có thể, inject dependency vẫn rõ ràng hơn.
:::
:::en
## 5. Test doubles: what a mock really is inside

To unit test a service, it must receive its dependencies from outside (via the constructor) rather than importing the database itself. That's the payoff of [dependency injection](#/backend/junior/layered-architecture). In the test we pass in a **test double** with the same "shape" as the real dependency.

Test doubles are loosely all called "mocks", but distinguishing them scores points:
- **Stub:** returns canned data so the test can run (`findById` always returns a product). We don't care how it was called.
- **Mock / spy:** **records** how it was called, so you can assert "`sendEmail` was called exactly once with X". A spy usually wraps the real function and still calls it; a mock replaces it entirely.
- **Fake:** a simple but **working** implementation, e.g. a repository backed by a `Map` instead of a database. A fake has logic, so tests using it depend less on call details.

**How does `vi.fn()` work?** There's no magic. `vi.fn()` returns an ordinary function with a state object attached (`mock.calls`, `mock.results`). Every time it's called, the function:
1. Pushes the argument array onto `mock.calls`.
2. Checks whether an implementation was configured (`mockResolvedValue`, `mockReturnValue`, `mockImplementation`); if so it runs it, otherwise it returns `undefined`.
3. Records the outcome (return value or thrown error) in `mock.results`.

A matcher like `toHaveBeenCalledWith(99)` simply walks `mock.calls` and deep-compares against the expected arguments. Because this state **accumulates** across calls, if you share one mock between tests without resetting it, a later test sees the earlier test's calls. That's why `vi.resetAllMocks()` sits in `beforeEach`: it clears `mock.calls` and the configured implementations.

**Module mocking** (`vi.mock('./mailer')`, `jest.mock(...)`) is a different technique: the runner intercepts the import of that module and hands back a fake. The `vi.mock` call is **hoisted to the top of the file** above every `import`, because the module must be replaced before the code under test imports it. It's handy when the code doesn't use dependency injection, but it ties the test to file paths, so a refactor that moves a file breaks the test. When you can, injecting dependencies is clearer.
:::

```ts
// order.service.ts
export interface ProductRepo { findById(id: number): Promise<{ id: number; stock: number; price: number } | null> }
export interface OrderRepo { create(o: { productId: number; qty: number; total: number }): Promise<{ id: number }> }
export interface Mailer { sendOrderConfirmation(orderId: number): Promise<void> }

export class OutOfStockError extends Error {}

export class OrderService {
  constructor(private products: ProductRepo, private orders: OrderRepo, private mailer: Mailer) {}

  async placeOrder(productId: number, qty: number) {
    if (qty <= 0) throw new RangeError('qty must be positive')
    const product = await this.products.findById(productId)
    if (!product) throw new Error('product not found')
    if (product.stock < qty) throw new OutOfStockError()

    const order = await this.orders.create({ productId, qty, total: product.price * qty })
    await this.mailer.sendOrderConfirmation(order.id)
    return order
  }
}
```

```ts
// order.service.test.ts (Vitest; Jest is almost identical with jest.fn())
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { OrderService, OutOfStockError } from './order.service'

describe('OrderService.placeOrder', () => {
  const products = { findById: vi.fn() }
  const orders = { create: vi.fn() }
  const mailer = { sendOrderConfirmation: vi.fn() }
  let service: OrderService

  beforeEach(() => {
    vi.resetAllMocks()                      // wipe recorded calls and configured return values
    service = new OrderService(products, orders, mailer)
  })

  it('creates the order with the correct total and sends a confirmation', async () => {
    // Arrange
    products.findById.mockResolvedValue({ id: 1, stock: 10, price: 50_000 })
    orders.create.mockResolvedValue({ id: 99 })
    // Act
    const order = await service.placeOrder(1, 3)
    // Assert
    expect(order).toEqual({ id: 99 })
    expect(orders.create).toHaveBeenCalledWith({ productId: 1, qty: 3, total: 150_000 })
    expect(mailer.sendOrderConfirmation).toHaveBeenCalledWith(99)
  })

  it('rejects the order when stock is insufficient and creates nothing', async () => {
    products.findById.mockResolvedValue({ id: 1, stock: 2, price: 50_000 })

    await expect(service.placeOrder(1, 3)).rejects.toBeInstanceOf(OutOfStockError)
    expect(orders.create).not.toHaveBeenCalled()
    expect(mailer.sendOrderConfirmation).not.toHaveBeenCalled()
  })

  it.each([0, -1])('rejects a non-positive quantity (%i)', async (qty) => {
    await expect(service.placeOrder(1, qty)).rejects.toThrow(RangeError)
  })
})
```

:::vi
Theo dõi trạng thái các mock trong test đầu tiên, từng bước:

| Bước | Việc xảy ra | `products.findById.mock.calls` | `orders.create.mock.calls` | `mailer...mock.calls` |
|---|---|---|---|---|
| 1 | `beforeEach`: reset, tạo service mới | `[]` | `[]` | `[]` |
| 2 | Arrange: cấu hình giá trị trả về | `[]` | `[]` | `[]` |
| 3 | `placeOrder(1, 3)`: qty hợp lệ, gọi `findById(1)` | `[[1]]` | `[]` | `[]` |
| 4 | stock 10 ≥ 3, gọi `create` với total 150000 | `[[1]]` | `[[{productId:1, qty:3, total:150000}]]` | `[]` |
| 5 | Gọi `sendOrderConfirmation(99)` | `[[1]]` | như trên | `[[99]]` |
| 6 | Assert duyệt các mảng trên | | | |

Ở test thứ hai, nếu thiếu bước reset, `orders.create.mock.calls` vẫn còn phần tử từ test 1 và `expect(orders.create).not.toHaveBeenCalled()` sẽ fail, dù code đúng. Đó là ví dụ điển hình của test phụ thuộc lẫn nhau.

Chú ý thêm: test kiểm tra **kết quả và tác động quan sát được** (order trả về, đã tạo order với total đúng, không gửi email khi lỗi), không kiểm tra chi tiết bên trong như "đã gọi hàm private nào". Test bám vào chi tiết cài đặt sẽ gãy mỗi lần refactor dù hành vi không đổi, và khi đó test trở thành gánh nặng thay vì lưới an toàn.
:::
:::en
Tracking the mocks' state through the first test, step by step:

| Step | What happens | `products.findById.mock.calls` | `orders.create.mock.calls` | `mailer...mock.calls` |
|---|---|---|---|---|
| 1 | `beforeEach`: reset, build a new service | `[]` | `[]` | `[]` |
| 2 | Arrange: configure return values | `[]` | `[]` | `[]` |
| 3 | `placeOrder(1, 3)`: qty valid, calls `findById(1)` | `[[1]]` | `[]` | `[]` |
| 4 | stock 10 ≥ 3, calls `create` with total 150000 | `[[1]]` | `[[{productId:1, qty:3, total:150000}]]` | `[]` |
| 5 | Calls `sendOrderConfirmation(99)` | `[[1]]` | same | `[[99]]` |
| 6 | Assertions walk the arrays above | | | |

In the second test, without the reset step, `orders.create.mock.calls` would still hold the entry from test 1, and `expect(orders.create).not.toHaveBeenCalled()` would fail even though the code is correct. That's a textbook case of tests depending on each other.

Note also that the tests check **outcomes and observable effects** (the returned order, an order created with the right total, no email on failure), not internals like "which private method was called". Tests tied to implementation details break on every refactor even when behaviour is unchanged, and then they become a burden instead of a safety net.
:::

:::vi
## 6. Integration test với Supertest: một request đi qua những đâu

**Supertest** gửi request HTTP vào app Express trong cùng process test. Cơ chế cụ thể:

1. Bạn gọi `request(app)`, với `app` là app Express (một hàm xử lý request). Nếu server chưa lắng nghe, Supertest tự tạo một HTTP server và **bind vào một cổng tạm (ephemeral port)** do hệ điều hành cấp, chỉ trên máy local.
2. `.post('/api/orders').set(...).send({...})` chỉ **xây dựng** request. Chưa có gì được gửi.
3. Khi bạn `await` (hoặc gọi `.then`), request thật được gửi qua TCP loopback tới cổng tạm đó.
4. Request đi qua **toàn bộ stack thật**: parse JSON, middleware xác thực, validate, controller, service, repository, rồi SQL tới database test.
5. Response quay về, Supertest parse body (JSON thành object) và resolve Promise với `res` chứa `status`, `headers`, `body`. Server tạm được đóng lại.

Để làm được bước 1, hãy tách việc **tạo app** (`createApp()`) khỏi việc **`listen`** trên cổng thật (`server.ts` chỉ gọi `createApp().listen(3000)`). Nếu file app tự `listen` khi được import, test sẽ mở cổng 3000, và hai worker chạy song song sẽ báo lỗi cổng đã dùng.

Về database, có ba lựa chọn:
- **Database thật cùng loại chạy trong Docker** (PostgreSQL bằng `docker compose`, service container trong CI, hoặc thư viện **Testcontainers** khởi động container ngay trong code test): sát production nhất, nên ưu tiên. Xem [Docker cho backend](#/backend/junior/docker-for-backend).
- **SQLite in-memory thay cho PostgreSQL:** nhanh nhưng khác cú pháp và hành vi (kiểu dữ liệu, JSON, cách khóa), dễ thành "test xanh, production đỏ".
- **Mock repository:** khi đó không còn là integration test với database nữa.

Sơ đồ dưới đây là luồng của test "trả 201 và giảm tồn kho".
:::
:::en
## 6. Integration tests with Supertest: where a request travels

**Supertest** sends HTTP requests into an Express app inside the test process. The concrete mechanism:

1. You call `request(app)`, where `app` is the Express app (a request handler function). If it isn't already listening, Supertest creates an HTTP server and **binds it to an ephemeral port** assigned by the OS, on localhost only.
2. `.post('/api/orders').set(...).send({...})` only **builds** the request. Nothing is sent yet.
3. When you `await` it (or call `.then`), the real request goes over TCP loopback to that port.
4. The request passes through **the whole real stack**: JSON parsing, auth middleware, validation, controller, service, repository, then SQL to the test database.
5. The response comes back, Supertest parses the body (JSON to object) and resolves the Promise with `res` holding `status`, `headers`, `body`. The temporary server is closed.

To make step 1 work, separate **building the app** (`createApp()`) from **`listen`ing** on a real port (`server.ts` only calls `createApp().listen(3000)`). If the app file listens on import, tests open port 3000, and two workers running in parallel fail with "address already in use".

For the database there are three options:
- **A real database of the same kind in Docker** (PostgreSQL via `docker compose`, a CI service container, or the **Testcontainers** library starting a container from test code): closest to production, the one to prefer. See [Docker for backend](#/backend/junior/docker-for-backend).
- **In-memory SQLite instead of PostgreSQL:** fast, but different syntax and behaviour (types, JSON, locking), which leads to "green in tests, red in production".
- **A mocked repository:** then it's no longer an integration test with the database.

The diagram below is the flow of the "returns 201 and decrements stock" test.
:::

```mermaid
sequenceDiagram
    participant T as Test
    participant S as Supertest
    participant A as "Express app"
    participant D as "Test Postgres"
    T->>D: beforeEach TRUNCATE and seed product stock 5
    T->>S: request(app).post orders, send body
    S->>A: bind ephemeral port, send HTTP over loopback
    A->>A: json parser, auth, validation
    A->>D: BEGIN, UPDATE stock, INSERT order, COMMIT
    D-->>A: ok
    A-->>S: 201 with JSON body
    S-->>T: res with status and body
    T->>D: SELECT stock, expect 3
```

```ts
// app.ts: build the app, don't listen
export function createApp(deps: { db: Db }) {
  const app = express()
  app.use(express.json())
  app.use('/api/orders', authMiddleware, ordersRouter(deps))
  app.use(errorHandler)
  return app
}

// server.ts: the only place that opens a real port
createApp({ db }).listen(Number(process.env.PORT ?? 3000))
```

```ts
// orders.api.test.ts
import request from 'supertest'
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { createApp } from '../src/app'
import { db, migrate } from '../src/db' // points at TEST_DATABASE_URL, never at dev or prod
import { testToken } from './helpers'

const app = createApp({ db })

beforeAll(async () => { await migrate() })
beforeEach(async () => {
  await db.query('TRUNCATE orders, products RESTART IDENTITY CASCADE')
  await db.query(`INSERT INTO products (id, name, stock, price) VALUES (1, 'Keyboard', 5, 500000)`)
})
afterAll(async () => { await db.end() }) // otherwise open connections keep the process alive

describe('POST /api/orders', () => {
  it('returns 201 and decrements stock', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${testToken({ userId: 7 })}`)
      .send({ productId: 1, qty: 2 })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ productId: 1, qty: 2, total: 1_000_000 })

    const { rows } = await db.query('SELECT stock FROM products WHERE id = 1')
    expect(rows[0].stock).toBe(3) // verify the side effect in the database
  })

  it('returns 400 for an invalid body', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${testToken({ userId: 7 })}`)
      .send({ productId: 'abc' })
    expect(res.status).toBe(400)
  })

  it('returns 401 without a token', async () => {
    const res = await request(app).post('/api/orders').send({ productId: 1, qty: 1 })
    expect(res.status).toBe(401)
  })
})
```

:::vi
Một bộ integration test cho mỗi endpoint thường bao gồm: trường hợp thành công (kiểm tra status, body **và** dữ liệu trong database), input không hợp lệ (400), chưa xác thực (401), không có quyền (403, ví dụ sửa đơn hàng của người khác), không tìm thấy (404), và xung đột (409) nếu có. Vì sao phải kiểm tra cả database? Vì một endpoint có thể trả 201 với body đẹp nhưng quên commit, hoặc ghi sai cột. Response chỉ là lời khai của API; dòng trong database mới là bằng chứng.

`afterAll(() => db.end())` cũng không phải thủ tục thừa: connection pool còn mở giữ cho event loop của Node bận, nên process test không tự thoát, và runner phải báo treo hoặc bị ép kết thúc.
:::
:::en
A set of integration tests per endpoint typically covers: the success path (check status, body **and** the data in the database), invalid input (400), unauthenticated (401), forbidden (403, e.g. editing someone else's order), not found (404), and conflict (409) where relevant. Why check the database too? Because an endpoint can return 201 with a nice body yet forget to commit, or write the wrong column. The response is the API's testimony; the database row is the evidence.

`afterAll(() => db.end())` isn't a formality either: an open connection pool keeps Node's event loop busy, so the test process doesn't exit on its own, and the runner has to report a hang or force-quit.
:::

:::vi
## 7. Cô lập dữ liệu giữa các test: TRUNCATE hay transaction rollback

Mỗi test phải bắt đầu từ **trạng thái sạch và biết trước**. Có hai kỹ thuật chính, mỗi cái có cơ chế và giới hạn riêng.

**Cách 1: `TRUNCATE` rồi seed trước mỗi test** (như ví dụ trên).
1. `TRUNCATE orders, products RESTART IDENTITY CASCADE` xóa toàn bộ dòng của các bảng. Nó nhanh hơn `DELETE` vì không xóa từng dòng. `RESTART IDENTITY` đặt lại bộ đếm id về đầu, nên test có thể tin rằng sản phẩm đầu tiên có `id = 1`. `CASCADE` xóa luôn bảng tham chiếu qua foreign key.
2. Insert dữ liệu mẫu cần cho test.
3. Test chạy, code ghi và commit thật như production.

Ưu điểm: code bên trong được dùng transaction của chính nó, kể cả nhiều connection. Nhược điểm: chậm hơn khi có nhiều bảng, và nếu nhiều file test chạy song song trên **cùng một database**, file A truncate ngay giữa lúc file B đang chạy. Cách xử lý: mỗi worker một database hoặc schema riêng, hoặc tắt song song cho integration test.

**Cách 2: bọc mỗi test trong một transaction rồi rollback.**
1. `beforeEach`: lấy một connection, chạy `BEGIN`.
2. Inject **chính connection đó** vào app để mọi query của test đi qua nó.
3. Test chạy; các thay đổi chỉ tồn tại trong transaction chưa commit, các connection khác không thấy.
4. `afterEach`: `ROLLBACK`. Database quay về đúng như trước `BEGIN`, không cần xóa gì.

Ưu điểm: rất nhanh, và tự cô lập. Giới hạn: nếu code tự gọi `COMMIT` hoặc mở transaction riêng, hoặc dùng connection khác từ pool, thay đổi sẽ lọt ra ngoài hoặc test không thấy dữ liệu của chính nó. Một số ORM hỗ trợ transaction lồng nhau bằng savepoint để giảm vấn đề này, nhưng bạn đang không test đúng hành vi commit của production. Xem [Transaction và ACID](#/backend/junior/transactions-acid) để hiểu vì sao dữ liệu chưa commit vô hình với connection khác.

Sơ đồ sau so sánh vòng đời của hai cách.
:::
:::en
## 7. Isolating data between tests: TRUNCATE or transaction rollback

Each test must start from a **clean, known state**. There are two main techniques, each with its own mechanism and limits.

**Option 1: `TRUNCATE` then seed before each test** (as in the example above).
1. `TRUNCATE orders, products RESTART IDENTITY CASCADE` removes every row from those tables. It's faster than `DELETE` because it doesn't delete row by row. `RESTART IDENTITY` resets the id counters, so a test can rely on the first product having `id = 1`. `CASCADE` also clears tables referencing them via foreign keys.
2. Insert the seed data the test needs.
3. The test runs, and the code writes and commits for real, just like production.

Pros: the code under test can use its own transactions, even several connections. Cons: slower with many tables, and if several test files run in parallel against **the same database**, file A truncates right in the middle of file B. Remedies: one database or schema per worker, or disable parallelism for integration tests.

**Option 2: wrap each test in a transaction and roll back.**
1. `beforeEach`: take a connection, run `BEGIN`.
2. Inject **that very connection** into the app so all of the test's queries go through it.
3. The test runs; its changes exist only inside the uncommitted transaction, invisible to other connections.
4. `afterEach`: `ROLLBACK`. The database returns to exactly how it was before `BEGIN`, nothing to delete.

Pros: very fast and self-isolating. Limits: if the code calls `COMMIT` itself, opens its own transaction, or uses another connection from the pool, changes leak out or the test can't see its own data. Some ORMs support nested transactions via savepoints to soften this, but you're no longer testing production's real commit behaviour. See [Transactions and ACID](#/backend/junior/transactions-acid) for why uncommitted data is invisible to other connections.

The diagram below compares the lifecycle of both approaches.
:::

```mermaid
flowchart LR
    subgraph TR["Option 1: TRUNCATE"]
        A1["beforeEach: TRUNCATE tables"] --> A2["Seed rows"]
        A2 --> A3["Test runs, code COMMITs for real"]
        A3 --> A4["Rows stay until next TRUNCATE"]
    end
    subgraph RB["Option 2: Rollback"]
        B1["beforeEach: BEGIN on one connection"] --> B2["Inject that connection into app"]
        B2 --> B3["Test runs, nothing committed"]
        B3 --> B4["afterEach: ROLLBACK, DB unchanged"]
    end
```

:::vi
**Dịch vụ bên ngoài** (payment gateway, gửi email, API đối tác) thì không gọi thật trong integration test: chậm, tốn tiền, có thể gửi email thật, và fail khi mạng chập chờn. Mock chúng ở **ranh giới HTTP**: thư viện như `nock` hoặc `msw` chặn request đi ra từ HTTP client của Node và trả response bạn định nghĩa, nên code của bạn vẫn chạy nguyên vẹn tới tận lời gọi HTTP. Hoặc inject một fake client qua dependency injection. Cả hai cách đều cho phép test luôn trường hợp đối tác trả 500 hay timeout, điều mà dịch vụ thật không cho bạn chủ động tạo ra.
:::
:::en
**External services** (payment gateways, email, partner APIs) aren't called for real in integration tests: slow, costly, might send real emails, and fail when the network hiccups. Mock them at the **HTTP boundary**: libraries like `nock` or `msw` intercept outgoing requests from Node's HTTP client and return responses you define, so your code runs intact all the way to the HTTP call. Or inject a fake client via dependency injection. Both let you also test the partner returning 500 or timing out, which the real service won't let you trigger on demand.
:::

:::vi
## 8. Flaky test: vì sao test lúc xanh lúc đỏ, và fake timer hoạt động thế nào

**Flaky test** là test lúc pass lúc fail mà code không đổi. Nó nguy hiểm hơn vẻ ngoài: team quen với việc "chạy lại cho xanh", rồi một ngày bỏ qua luôn một lỗi thật. Nguyên nhân thường gặp, kèm cơ chế:

- **Phụ thuộc thời gian thật.** Code gọi `new Date()` để kiểm tra "voucher hết hạn sau 24 giờ". Test chạy lúc 23:59:59 và đoạn kiểm tra chạy lúc 00:00:00, kết quả đổi. Hoặc CI chạy ở múi giờ UTC còn máy dev ở UTC+7.
- **Phụ thuộc thứ tự hoặc dữ liệu dùng chung.** Như mục 3: test sau thấy dữ liệu test trước để lại.
- **Chờ bất đồng bộ sai.** Test `setTimeout(..., 100)` rồi hy vọng job nền đã xong. Máy CI bận hơn máy dev, 100ms không đủ.
- **Gọi mạng thật.** Dịch vụ ngoài chậm hoặc chết là test đỏ.
- **Song song trên cùng tài nguyên.** Hai worker cùng truncate một database.

**Fake timer** sửa nhóm lỗi thời gian. `vi.useFakeTimers()` (Jest: `jest.useFakeTimers()`) thay `setTimeout`, `setInterval` và `Date` bằng bản giả do runner điều khiển:
1. Đồng hồ giả bắt đầu ở thời điểm bạn chọn (`vi.setSystemTime(...)`) và **không tự chạy**.
2. `setTimeout(cb, 5000)` không đăng ký với Node thật, mà chỉ lưu `cb` vào một danh sách kèm thời điểm hết hạn.
3. `vi.advanceTimersByTime(5000)` dịch đồng hồ giả lên 5 giây và **gọi đồng bộ** mọi callback đã đến hạn, theo thứ tự.
4. `vi.useRealTimers()` trả lại hàm thật.

Nhờ vậy, test "hết hạn sau 24 giờ" chạy trong vài mili-giây và luôn cho cùng kết quả. Cách còn sạch hơn là **inject một clock** (`now: () => Date`) vào service, để test truyền thời điểm cố định mà không cần chặn hàm toàn cục.
:::
:::en
## 8. Flaky tests: why tests flip between green and red, and how fake timers work

A **flaky test** passes and fails without code changes. It's more dangerous than it looks: the team learns to "rerun until green", and one day waves through a real failure. Common causes, with their mechanism:

- **Depending on real time.** Code calls `new Date()` to check "the voucher expires after 24 hours". The test starts at 23:59:59 and the check runs at 00:00:00, and the result changes. Or CI runs in UTC while the dev machine is in UTC+7.
- **Order dependence or shared data.** As in section 3: a later test sees data an earlier one left behind.
- **Waiting for async work incorrectly.** The test does `setTimeout(..., 100)` and hopes the background job is done. The CI machine is busier than your laptop, and 100ms isn't enough.
- **Real network calls.** The external service is slow or down, and the test is red.
- **Parallel runs on a shared resource.** Two workers truncating the same database.

**Fake timers** fix the time-related group. `vi.useFakeTimers()` (Jest: `jest.useFakeTimers()`) replaces `setTimeout`, `setInterval` and `Date` with fakes controlled by the runner:
1. The fake clock starts at a time you choose (`vi.setSystemTime(...)`) and **does not advance on its own**.
2. `setTimeout(cb, 5000)` doesn't register with Node's real timers; it just stores `cb` in a list with its due time.
3. `vi.advanceTimersByTime(5000)` moves the fake clock forward 5 seconds and **synchronously calls** every callback now due, in order.
4. `vi.useRealTimers()` restores the real functions.

So the "expires after 24 hours" test runs in milliseconds and always gives the same result. An even cleaner approach is to **inject a clock** (`now: () => Date`) into the service, so the test passes a fixed time without patching globals.
:::

```ts
// voucher.test.ts: deterministic time with fake timers
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isVoucherValid } from './voucher'

describe('isVoucherValid', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-01-01T00:00:00Z')) // fake clock frozen here
  })
  afterEach(() => vi.useRealTimers())

  it('is valid just before 24 hours', () => {
    const voucher = { issuedAt: new Date() }      // 2025-01-01T00:00:00Z
    vi.advanceTimersByTime(24 * 3600_000 - 1)      // clock moves, instantly
    expect(isVoucherValid(voucher)).toBe(true)
  })

  it('expires at exactly 24 hours', () => {
    const voucher = { issuedAt: new Date() }
    vi.advanceTimersByTime(24 * 3600_000)
    expect(isVoucherValid(voucher)).toBe(false)
  })
})
```

:::vi
## 9. Thực tế: coverage, CI và tổ chức test

- **Code coverage** đo phần trăm dòng hoặc nhánh được test chạy qua. Cơ chế: công cụ (ví dụ V8 coverage hoặc Istanbul) ghi nhận mỗi dòng, mỗi nhánh `if` đã thực thi khi chạy test. Vì nó chỉ đo **"đã chạy qua"**, một test gọi hàm mà không có `expect` vẫn tăng coverage. Coverage hữu ích để tìm **vùng chưa được test**, không phải để chứng minh test tốt. Đừng chạy theo con số 100%.
- **Chạy trong CI** ở mỗi pull request: unit test trước (nhanh, fail sớm), rồi integration test với database dạng service container. Không cho merge khi test đỏ. Thứ tự này giúp phản hồi nhanh: lỗi logic hiện ra sau vài giây thay vì phải chờ cả bộ integration.
- **Test cũng là code:** giữ chúng dễ đọc, dùng hàm factory tạo dữ liệu mẫu (`makeUser({ role: 'admin' })`) thay vì copy-paste object dài. Khi thêm một cột bắt buộc, bạn chỉ sửa factory một chỗ.
- **Sửa flaky test ngay**, hoặc tạm cách ly nó kèm ticket, nhưng không để nó đỏ ngẫu nhiên trong bộ chính.
:::
:::en
## 9. In practice: coverage, CI and organizing tests

- **Code coverage** measures the percentage of lines or branches executed by tests. Mechanism: a tool (e.g. V8 coverage or Istanbul) records each line and each `if` branch executed during the run. Because it only measures **"was executed"**, a test that calls a function with no `expect` still raises coverage. Coverage helps find **untested areas**; it doesn't prove the tests are good. Don't chase 100%.
- **Run in CI** on every pull request: unit tests first (fast, fail early), then integration tests with the database as a service container. Block merges on red. This order gives fast feedback: a logic bug shows up in seconds instead of after the whole integration suite.
- **Tests are code too:** keep them readable, use factory helpers for test data (`makeUser({ role: 'admin' })`) rather than copy-pasting long objects. When a required column is added, you fix the factory in one place.
- **Fix flaky tests immediately**, or quarantine them with a ticket, but don't let them randomly fail in the main suite.
:::

:::vi
## 10. Lỗi hay gặp

- **Mock mọi thứ, kể cả thứ đang muốn test**, khiến test chỉ kiểm tra rằng mock trả về đúng cái mock được cấu hình.
- **Test dùng chung dữ liệu và phụ thuộc thứ tự chạy**; chạy riêng một test thì fail. Thường do quên reset mock hoặc quên dọn database.
- **Chỉ test happy path**, bỏ qua lỗi, input biên, quyền truy cập. Phần lớn bug thật nằm ở các nhánh lỗi.
- **Integration test chạy trên database dev** hoặc, tệ hơn, production. `TRUNCATE` trên database sai là mất dữ liệu thật. Hãy để code test từ chối chạy nếu tên database không phải database test.
- **Assert quá lỏng** (`expect(res.status).toBeLessThan(500)`) hoặc **quá chặt** (so sánh nguyên response gồm cả `createdAt` thay đổi mỗi lần). Dùng `toMatchObject` cho các trường quan trọng.
- **Quên `await` một promise trong test**, khiến test pass trước khi assertion chạy (xem mục 3, bước 5).
- **App tự `listen` khi import**, làm các worker tranh nhau cùng một cổng.
:::
:::en
## 10. Common mistakes

- **Mocking everything, including the thing under test**, so the test only verifies that the mock returns what it was told to.
- **Tests sharing data and depending on run order**; running one alone fails. Usually a forgotten mock reset or database cleanup.
- **Testing only the happy path**, skipping errors, edge inputs and permissions. Most real bugs live in the error branches.
- **Integration tests running against the dev database** or, worse, production. `TRUNCATE` on the wrong database destroys real data. Make test setup refuse to run unless the database name is the test one.
- **Assertions too loose** (`expect(res.status).toBeLessThan(500)`) or **too strict** (comparing the whole response including a `createdAt` that changes every run). Use `toMatchObject` for the fields that matter.
- **Forgetting to `await` a promise in a test**, so it passes before the assertion runs (see section 3, step 5).
- **The app listening on import**, so workers fight over the same port.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Unit test và integration test khác nhau thế nào? / What's the difference between unit and integration tests?</summary>

:::vi
Unit test kiểm tra một đơn vị nhỏ như một hàm hay một service, tách biệt khỏi database, mạng và file bằng cách thay dependency bằng mock hoặc stub. Nó chạy hoàn toàn trong bộ nhớ nên rất nhanh và chỉ ra chính xác chỗ sai. Integration test kiểm tra nhiều thành phần chạy cùng nhau thật, ví dụ gọi endpoint HTTP đi qua middleware, service xuống database thật. Nó chậm hơn nhưng bắt được lỗi ở chỗ ghép nối: SQL sai, migration thiếu, middleware sai thứ tự. Tôi dùng unit test cho logic nghiệp vụ thuần như tính giá, giảm giá, và integration test cho các endpoint đọc ghi database.
:::
:::en
A unit test checks a small unit like one function or service, isolated from the database, network and files by replacing dependencies with mocks or stubs. It runs entirely in memory, so it's very fast and pinpoints the failure. An integration test checks several components running together for real, such as calling an HTTP endpoint that goes through middleware and the service to a real database. It's slower but catches bugs at the seams: wrong SQL, missing migrations, middleware order. I use unit tests for pure business logic like pricing and discounts, and integration tests for endpoints that read and write the database.
:::

</details>

<details>
<summary>Q2. Khi nào nên mock và khi nào không? / When should you mock and when shouldn't you?</summary>

:::vi
Nên mock những thứ chậm, không ổn định hoặc nằm ngoài quyền kiểm soát: payment gateway, dịch vụ gửi email, API bên thứ ba, đồng hồ hệ thống. Mock chúng ở ranh giới, ví dụ chặn HTTP bằng `nock` hoặc `msw`, hoặc inject fake client. Không nên mock chính thứ đang test, và hạn chế mock database khi test tầng repository, vì khi đó câu SQL không bao giờ được kiểm tra. Dấu hiệu mock quá nhiều là phần cấu hình mock dài hơn phần test và test gãy mỗi khi refactor. Khi đó nên chuyển sang integration test với database thật trong Docker.
:::
:::en
Mock things that are slow, unreliable or outside your control: payment gateways, email services, third-party APIs, the system clock. Mock them at the boundary, e.g. intercept HTTP with `nock` or `msw`, or inject a fake client. Don't mock the thing under test, and avoid mocking the database when testing the repository layer, since then the SQL is never verified. A sign of over-mocking is mock setup longer than the test itself and tests that break on every refactor. Then it's better to switch to integration tests against a real database in Docker.
:::

</details>

<details>
<summary>Q3. Làm sao để integration test với database không ảnh hưởng lẫn nhau? / How do you keep database integration tests from affecting each other?</summary>

:::vi
Dùng một database riêng cho test, thường là container PostgreSQL tạo mới trong CI. Chạy migration một lần lúc bắt đầu. Trước mỗi test, đưa database về trạng thái biết trước: `TRUNCATE` các bảng rồi seed dữ liệu cần thiết, hoặc bọc mỗi test trong một transaction và rollback ở cuối. Cách rollback nhanh vì không phải xóa gì, nhưng chỉ đúng khi mọi query đi qua cùng một connection và code không tự commit; nếu code tự quản lý transaction hoặc dùng nhiều connection thì dùng TRUNCATE. Mỗi test tự tạo dữ liệu của mình, không dựa vào dữ liệu test khác để lại. Nếu chạy các file song song, cho mỗi worker một schema hoặc database riêng để chúng không truncate dữ liệu của nhau.
:::
:::en
Use a dedicated test database, typically a fresh PostgreSQL container in CI. Run migrations once at the start. Before each test, reset to a known state: `TRUNCATE` tables and seed what's needed, or wrap each test in a transaction and roll back at the end. Rollback is fast because nothing has to be deleted, but it's only correct if every query goes through the same connection and the code doesn't commit on its own; if the code manages its own transactions or uses several connections, use TRUNCATE. Each test creates its own data and never relies on leftovers from another. When files run in parallel, give each worker its own schema or database so they don't truncate each other's data.
:::

</details>

<details>
<summary>Q4. Đoạn test này có lỗi gì? / What's wrong with this test?</summary>

```ts
it('creates a user', () => {
  request(app).post('/users').send({ email: 'a@b.com' }).then((res) => {
    expect(res.status).toBe(201)
  })
})
```

:::vi
Hàm test không `await` và không `return` promise, nên nó trả về `undefined` ngay. Test runner chỉ chờ khi hàm test trả về Promise, nên nó coi test là xong và báo pass trước khi request hoàn thành. Assertion nếu fail sẽ xảy ra sau đó, không được tính cho test này (có thể hiện thành lỗi lạc chỗ ở test khác hoặc bị bỏ qua). Sửa bằng cách khai báo `async` và `await request(app)...`, hoặc `return` promise. Ngoài ra test nên kiểm tra thêm body và dữ liệu đã thực sự được lưu vào database, không chỉ status code.
:::
:::en
The test function neither `await`s nor `return`s the promise, so it returns `undefined` immediately. The runner only waits when the test function returns a Promise, so it considers the test done and reports a pass before the request completes. If the assertion fails, it happens later and isn't attributed to this test (it may show up as a stray error in another test or be ignored). Fix it by making the test `async` and using `await request(app)...`, or by returning the promise. The test should also check the body and that the data was actually saved, not just the status code.
:::

</details>

<details>
<summary>Q5. Coverage 90% có nghĩa là code đã được test tốt không? / Does 90% coverage mean the code is well tested?</summary>

:::vi
Không hẳn. Coverage chỉ cho biết dòng code đã được **chạy qua** khi test, không cho biết kết quả có được **kiểm tra** hay không. Một test gọi hàm mà không có assertion vẫn tăng coverage. Coverage cũng không đo được việc bỏ sót trường hợp biên như input rỗng, số âm hay lỗi đồng thời. Tôi dùng coverage để tìm phần code quan trọng chưa có test, chứ không dùng như mục tiêu. Mutation testing (ví dụ Stryker) là cách đo chất lượng test tốt hơn: nó cố tình sửa code, ví dụ đổi `>` thành `>=`, và xem test có phát hiện ra không.
:::
:::en
Not necessarily. Coverage only shows which lines were **executed** during tests, not whether results were **checked**. A test that calls a function with no assertion still raises coverage. Coverage also can't measure missing edge cases like empty input, negative numbers or concurrency issues. I use coverage to find important untested code, not as a target. Mutation testing (e.g. Stryker) measures test quality better: it deliberately alters code, such as changing `>` to `>=`, and checks whether the tests notice.
:::

</details>

<details>
<summary>Q6. Một test pass trên máy bạn nhưng thỉnh thoảng fail trên CI. Bạn điều tra thế nào? / A test passes locally but sometimes fails in CI. How do you investigate?</summary>

:::vi
Tôi coi đó là flaky test và tìm nguồn không xác định. Đầu tiên chạy riêng test đó nhiều lần, rồi chạy cả file theo thứ tự khác: nếu chạy riêng thì pass mà chạy chung thì fail, nguyên nhân là dữ liệu hoặc mock dùng chung chưa được reset. Tiếp theo kiểm tra thời gian: code có dùng `new Date()` hay múi giờ không, CI thường chạy UTC. Rồi kiểm tra các chỗ chờ bằng `setTimeout` cố định, vì máy CI chậm hơn; thay bằng `await` đúng Promise hoặc fake timer. Cuối cùng kiểm tra song song: các worker có dùng chung một database hay cổng không. Sau khi tìm ra, sửa tận gốc, không thêm retry để che lỗi.
:::
:::en
I treat it as a flaky test and look for the source of non-determinism. First, run that test alone many times, then run the file in a different order: if it passes alone but fails in the suite, shared data or mocks aren't being reset. Next, check time: does the code use `new Date()` or time zones? CI often runs in UTC. Then look for fixed `setTimeout` waits, since CI machines are slower; replace them with awaiting the right Promise or fake timers. Finally, check parallelism: do workers share one database or port? Once found, fix the root cause rather than adding retries to hide it.
:::

</details>

:::vi
## 12. Tóm tắt

- Unit test cho logic thuần, tách biệt và rất nhanh; integration test cho phần ghép nối với database và HTTP; dịch vụ ngoài thì fake ở ranh giới.
- Test runner đăng ký test trước rồi chạy theo thứ tự hook; test chỉ fail khi ném lỗi hoặc Promise trả về bị reject, nên luôn `await`.
- `vi.fn()` chỉ là hàm ghi lại lời gọi vào `mock.calls`; reset nó trước mỗi test để các test không phụ thuộc nhau.
- Supertest bind app vào cổng tạm và gửi request thật qua toàn bộ stack; tách `createApp()` khỏi `listen`.
- Cô lập dữ liệu bằng TRUNCATE và seed, hoặc transaction rollback khi mọi query đi chung một connection.
- Flaky test thường do thời gian, thứ tự, chờ cố định, mạng hoặc tài nguyên dùng chung; dùng fake timer hoặc inject clock.
- Coverage là công cụ tìm chỗ thiếu, không phải mục tiêu.
:::
:::en
## 12. Summary

- Unit tests for pure logic, isolated and very fast; integration tests for the seams with the database and HTTP; external services faked at the boundary.
- The runner registers tests first, then runs them in hook order; a test fails only if it throws or its returned Promise rejects, so always `await`.
- `vi.fn()` is just a function recording calls in `mock.calls`; reset it before each test so tests don't depend on each other.
- Supertest binds the app to an ephemeral port and sends a real request through the whole stack; separate `createApp()` from `listen`.
- Isolate data with TRUNCATE and seed, or transaction rollback when every query shares one connection.
- Flaky tests usually come from time, order, fixed waits, network or shared resources; use fake timers or inject a clock.
- Coverage finds gaps; it isn't a goal.
:::
