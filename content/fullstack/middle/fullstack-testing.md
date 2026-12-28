---
title_vi: "Test fullstack: E2E và contract testing"
title_en: "Fullstack testing: E2E and contract testing"
summary_vi: "Unit test ở frontend xanh, unit test ở backend xanh, nhưng production vẫn gãy ở chỗ hai bên nối với nhau. Bài này mổ xẻ đường nối: Playwright thực sự chờ và retry thế nào, vì sao test flaky và cách cô lập dữ liệu theo worker, luồng contract testing từ consumer qua broker đến provider và can-i-deploy, MSW chặn request ra sao, và cách chia test giữa các tầng."
summary_en: "Frontend unit tests are green, backend unit tests are green, and production still breaks where the two meet. This takes the seam apart: how Playwright actually waits and retries, why tests flake and how to isolate data per worker, the contract testing flow from consumer through broker to provider and can-i-deploy, how MSW intercepts requests, and how to split tests across levels."
tags: testing, e2e, playwright, contract-testing, pact, msw, fullstack, interview
---

:::vi
## 1. Vấn đề: lỗi nằm ở đường nối

Phần lớn bug fullstack không nằm gọn trong một phía mà ở **chỗ hai phía gặp nhau**:

- Backend đổi `price` từ số sang chuỗi `"19.99"`. Test backend vẫn xanh vì nó test đúng cái nó trả. Frontend gọi `price.toFixed(2)` và crash.
- Frontend mock API trong test bằng dữ liệu "lý tưởng" viết tay từ nửa năm trước, không còn giống response thật.
- Luồng đăng nhập chạy được từng phần, nhưng cookie không được gửi kèm vì cấu hình `SameSite` hoặc CORS.
- Migration thêm cột `NOT NULL` làm form cũ không lưu được.

Vì sao unit test không bắt được? Vì mỗi unit test **giả định** phía bên kia. Test frontend giả định response có dạng X, test backend kiểm tra backend trả dạng Y. Cả hai đều đúng với giả định của mình, nhưng không ai kiểm tra X có bằng Y không. Lỗi nằm đúng ở khoảng trống giữa hai giả định đó.

Có hai cách bổ sung cho nhau để lấp khoảng trống này:

1. **End-to-end (E2E) test**: chạy hệ thống thật (trình duyệt, frontend, backend, database) và đi qua luồng như người dùng. Bắt được mọi loại lỗi tích hợp, nhưng chậm, tốn hạ tầng và dễ flaky (lúc qua lúc trượt dù code không đổi).
2. **Contract test**: kiểm tra rằng **hợp đồng** giữa consumer (frontend) và provider (backend) được cả hai tôn trọng. Mỗi bên test **riêng**, không cần chạy cùng lúc. Nhanh và chính xác về hình dạng dữ liệu, nhưng không test hành vi nghiệp vụ hay giao diện.

Kim tự tháp kiểm thử nói chung có ở [Kim tự tháp kiểm thử](#/cs-foundations/middle/testing-pyramid). Test từng phía ở [Test frontend](#/frontend/middle/frontend-testing) và [Test API backend](#/backend/junior/backend-testing). Bài này tập trung vào đường nối.
:::
:::en
## 1. The problem: bugs live at the seam

Most fullstack bugs don't sit neatly on one side but **where the two sides meet**:

- The backend changes `price` from a number to the string `"19.99"`. Backend tests stay green because they test what it returns. The frontend calls `price.toFixed(2)` and crashes.
- The frontend mocks the API in tests with "ideal" data hand-written six months ago that no longer matches the real response.
- The login flow works in pieces, but the cookie isn't sent because of `SameSite` or CORS configuration.
- A migration adds a `NOT NULL` column and an old form can no longer save.

Why don't unit tests catch this? Because each unit test **assumes** the other side. Frontend tests assume the response has shape X; backend tests check the backend returns shape Y. Both are right about their own assumption, but nobody checks that X equals Y. The bug lives exactly in the gap between those assumptions.

Two complementary approaches close the gap:

1. **End-to-end (E2E) tests**: run the real system (browser, frontend, backend, database) and walk through flows like a user. They catch every kind of integration bug, but they're slow, need infrastructure and tend to be flaky (passing and failing with no code change).
2. **Contract tests**: verify that the **contract** between consumer (frontend) and provider (backend) is honored by both. Each side is tested **separately**, without running together. Fast and precise about data shape, but they don't test business behavior or UI.

The general testing pyramid is in [The testing pyramid](#/cs-foundations/middle/testing-pyramid). Per-side testing is in [Frontend testing](#/frontend/middle/frontend-testing) and [Backend API testing](#/backend/junior/backend-testing). This article focuses on the seam.
:::

:::vi
## 2. Bản đồ: mỗi loại test che phần nào của đường nối

Sơ đồ dưới đây là một ứng dụng fullstack điển hình và phạm vi của từng loại test. Hãy chú ý: chỉ E2E đi qua **tất cả** các mũi tên thật. Contract test che mũi tên giữa client và API nhưng bằng hai nửa riêng biệt: nửa consumer chạy với mock server, nửa provider chạy với backend thật. MSW thay thế mạng trong test frontend. Integration test backend đi từ HTTP đến database thật nhưng không có trình duyệt.

Hệ quả: mỗi loại test có một "điểm mù". Integration test backend không biết frontend parse response thế nào. Test frontend với MSW chỉ tốt bằng dữ liệu mock. Contract test không biết cookie có được gửi hay không. Chỉ E2E thấy cấu hình CORS, cookie, proxy, nhưng vì đắt nên chỉ dùng cho vài luồng.
:::
:::en
## 2. The map: which part of the seam each test covers

The diagram below shows a typical fullstack app and each test type's scope. Note that only E2E crosses **every** real arrow. Contract tests cover the arrow between client and API, but in two separate halves: the consumer half runs against a mock server, the provider half against the real backend. MSW replaces the network in frontend tests. Backend integration tests go from HTTP to a real database but have no browser.

The consequence: each test type has a blind spot. Backend integration tests don't know how the frontend parses the response. Frontend tests with MSW are only as good as the mock data. Contract tests don't know whether the cookie is sent. Only E2E sees CORS, cookies and proxy config, but since it's expensive it's used for only a few flows.
:::

```mermaid
flowchart LR
    B["Browser"] --> FE["Frontend app + API client"]
    FE -- "HTTP, cookies, CORS" --> API["Backend API"]
    API --> DB[("Database")]
    E2E["E2E (Playwright)"] -.-> B
    MSW["Component tests + MSW"] -.-> FE
    CC["Contract: consumer half vs mock server"] -.-> FE
    CP["Contract: provider half replays requests"] -.-> API
    INT["Backend integration tests"] -.-> API
    INT -.-> DB
```

:::vi
## 3. Playwright bên dưới: test runner nói chuyện với trình duyệt thế nào

Để hiểu vì sao E2E flaky và Playwright chống flaky ra sao, cần biết nó chạy thế nào:

1. **Test runner** (`@playwright/test`) chạy trong Node.js. Nó đọc config, tìm file test, rồi tạo nhiều **worker process**. Mỗi worker là một tiến trình Node riêng, chạy một phần test.
2. Mỗi worker khởi động (hoặc tái sử dụng) một **trình duyệt** thật: Chromium, Firefox hoặc WebKit. Playwright điều khiển trình duyệt qua một giao thức tự động hóa gửi trên kết nối riêng (với Chromium là Chrome DevTools Protocol; với Firefox và WebKit là bản vá giao thức do Playwright duy trì).
3. Mỗi test nhận một **browser context** mới: giống một hồ sơ trình duyệt ẩn danh, có cookie, localStorage, cache riêng. Tạo context rất rẻ so với mở trình duyệt mới, nên mỗi test được cô lập về trạng thái phía trình duyệt mà vẫn nhanh.
4. Khi bạn viết `await page.getByRole('button', { name: 'Checkout' }).click()`, lệnh không được thực hiện ngay trong Node. Runner gửi lệnh qua giao thức, phía trình duyệt **tìm phần tử tại thời điểm đó** (locator là một mô tả lười, không phải tham chiếu cố định), kiểm tra điều kiện, rồi mới click.

Điểm 4 quan trọng: test code và ứng dụng chạy ở **hai tiến trình khác nhau, bất đồng bộ với nhau**. Trong lúc test gửi lệnh, ứng dụng có thể đang fetch dữ liệu, đang render lại, đang chạy animation. Đây là gốc rễ của hầu hết flaky test: test giả định ứng dụng đã ở trạng thái nào đó, nhưng thực tế ứng dụng chưa tới.
:::
:::en
## 3. Playwright underneath: how the test runner talks to the browser

To understand why E2E tests flake and how Playwright fights it, you need to know how it runs:

1. The **test runner** (`@playwright/test`) runs in Node.js. It reads the config, finds test files, then spawns several **worker processes**. Each worker is a separate Node process running a share of the tests.
2. Each worker launches (or reuses) a real **browser**: Chromium, Firefox or WebKit. Playwright drives the browser over an automation protocol on a separate connection (for Chromium, the Chrome DevTools Protocol; for Firefox and WebKit, patched protocols Playwright maintains).
3. Each test gets a fresh **browser context**: like an incognito profile with its own cookies, localStorage and cache. Creating a context is very cheap compared with launching a browser, so every test is isolated on the browser side while staying fast.
4. When you write `await page.getByRole('button', { name: 'Checkout' }).click()`, the command doesn't execute inside Node. The runner sends it over the protocol; the browser side **finds the element at that moment** (a locator is a lazy description, not a fixed reference), checks conditions, then clicks.

Point 4 matters: the test code and the app run in **two different processes, asynchronous to each other**. While the test sends a command, the app may be fetching data, re-rendering, or animating. That's the root of most flaky tests: the test assumes the app has reached some state, but it hasn't yet.
:::

:::vi
## 4. Auto-wait và assertion tự retry: cơ chế chống flaky

**Actionability check.** Trước khi click, Playwright kiểm tra phần tử có "thao tác được" không. Với `click`, các điều kiện gồm: locator khớp đúng một phần tử, phần tử **visible**, **stable** (không đang di chuyển, tức là vị trí không đổi qua các khung hình liên tiếp), **nhận được sự kiện** (không bị phần tử khác như overlay hay spinner che), và **enabled**. Với `fill`, phần tử còn phải editable. Nếu chưa đạt, Playwright đợi rồi kiểm tra lại, cho tới khi đạt hoặc hết timeout của action.

**Web-first assertion.** `await expect(locator).toHaveText('$19.90')` không kiểm tra một lần. Nó lặp lại: tìm phần tử, đọc text, so sánh; nếu sai thì đợi một chút rồi thử lại, cho tới khi đúng hoặc hết timeout của assertion (mặc định vài giây, cấu hình được). Ngược lại, `expect(await locator.textContent()).toBe('$19.90')` đọc text **đúng một lần** rồi so sánh một giá trị tĩnh: nếu lúc đó dữ liệu chưa về, test fail.

Theo dõi một timeline cụ thể. Người dùng bấm "Add to cart", frontend gọi `POST /api/cart`, mất 300ms, rồi cập nhật badge giỏ hàng từ `0` thành `1`:

| Thời điểm | Ứng dụng | `textContent()` + `toBe` | `expect(locator).toHaveText('1')` |
|---|---|---|---|
| 0ms | click xong, request đang bay | đọc `"0"`, so với `"1"`: ❌ fail ngay | đọc `"0"`, sai, chờ rồi thử lại |
| 100ms | vẫn chờ response | (đã fail) | đọc `"0"`, thử lại |
| 300ms | response về, React re-render | | đọc `"0"` hoặc `"1"` tùy thời điểm |
| 320ms | badge hiển thị `1` | | đọc `"1"`: ✅ pass |

Trên máy dev nhanh, có thể response về trước khi `textContent()` chạy, nên test "qua". Trên CI chậm hơn, nó fail. Đó chính là flaky: kết quả phụ thuộc vào **thứ tự thời gian** giữa hai tiến trình, không phụ thuộc vào code.

**Vì sao `waitForTimeout(2000)` tệ?** Nó đoán thời gian. Nếu ứng dụng cần 2,1 giây, test fail. Nếu chỉ cần 50ms, bạn phí 1,95 giây mỗi lần, nhân với hàng trăm bước. Chờ theo điều kiện thì kết thúc **ngay khi** điều kiện đúng, vừa nhanh vừa ổn định.

**Chờ network khi cần.** Đôi khi điều cần chờ không hiện trên UI, ví dụ đảm bảo request lưu đã xong trước khi reload trang. Dùng `page.waitForResponse(...)` đăng ký **trước** hành động gây ra request, rồi `await` sau. Đăng ký sau hành động có thể bỏ lỡ response đã về.
:::
:::en
## 4. Auto-waiting and retrying assertions: the anti-flake mechanism

**Actionability checks.** Before clicking, Playwright checks the element is "actionable". For `click`, the conditions are: the locator resolves to exactly one element, which is **visible**, **stable** (not moving, i.e. its position doesn't change across consecutive animation frames), **receives events** (not covered by something else like an overlay or spinner), and **enabled**. For `fill`, it must also be editable. If not yet, Playwright waits and checks again, until the conditions hold or the action timeout expires.

**Web-first assertions.** `await expect(locator).toHaveText('$19.90')` doesn't check once. It loops: find the element, read the text, compare; if wrong, wait a little and retry, until it passes or the assertion timeout (a few seconds by default, configurable) expires. By contrast, `expect(await locator.textContent()).toBe('$19.90')` reads the text **exactly once** and compares a static value: if the data hasn't arrived yet, the test fails.

Follow a concrete timeline. The user clicks "Add to cart", the frontend calls `POST /api/cart`, which takes 300ms, then updates the cart badge from `0` to `1`:

| Time | App | `textContent()` + `toBe` | `expect(locator).toHaveText('1')` |
|---|---|---|---|
| 0ms | click done, request in flight | reads `"0"`, compares with `"1"`: ❌ fails immediately | reads `"0"`, wrong, waits and retries |
| 100ms | still waiting for response | (already failed) | reads `"0"`, retries |
| 300ms | response arrives, React re-renders | | reads `"0"` or `"1"` depending on timing |
| 320ms | badge shows `1` | | reads `"1"`: ✅ passes |

On a fast dev machine the response may arrive before `textContent()` runs, so the test "passes". On a slower CI runner it fails. That is flakiness: the result depends on the **timing order** between two processes, not on the code.

**Why is `waitForTimeout(2000)` bad?** It guesses a duration. If the app needs 2.1 seconds, the test fails. If it needs 50ms, you waste 1.95 seconds every time, multiplied across hundreds of steps. A conditional wait ends **as soon as** the condition holds: fast and stable.

**Waiting on the network when needed.** Sometimes what you need to wait for isn't visible in the UI, e.g. making sure a save request finished before reloading the page. Use `page.waitForResponse(...)`, registered **before** the action that triggers the request, then `await` it after. Registering after the action can miss a response that already arrived.
:::

```mermaid
sequenceDiagram
    participant T as Test (Node worker)
    participant P as Browser
    participant A as App code
    T->>P: click Add to cart
    P->>P: actionability checks pass
    P->>A: dispatch click
    A->>A: POST /api/cart in flight
    T->>P: expect badge toHaveText 1
    P-->>T: badge is 0, retry
    A->>A: response arrives, re-render
    T->>P: retry assertion
    P-->>T: badge is 1, pass
```

```ts
// ❌ Flaky: reads once, races the network
expect(await page.getByTestId('cart-badge').textContent()).toBe('1')

// ✅ Retries until the UI catches up (or the assertion timeout expires)
await expect(page.getByTestId('cart-badge')).toHaveText('1')

// ✅ Wait for a request that has no visible effect: register BEFORE the action
const saved = page.waitForResponse((r) => r.url().endsWith('/api/profile') && r.request().method() === 'PUT')
await page.getByRole('button', { name: 'Save' }).click()
expect((await saved).ok()).toBeTruthy()
await page.reload()
await expect(page.getByLabel('Display name')).toHaveValue('An Nguyen')
```

:::vi
## 5. Cô lập dữ liệu: nguyên nhân flaky thứ hai

Browser context cô lập cookie và storage, nhưng **không** cô lập backend và database. Hai worker chạy song song vẫn ghi vào cùng một database. Ví dụ điển hình:

1. Worker 1 chạy test "giỏ hàng có 1 sản phẩm" bằng tài khoản `e2e@shop.test`.
2. Cùng lúc, worker 2 chạy test "thêm 2 sản phẩm vào giỏ" cũng bằng `e2e@shop.test`.
3. Worker 1 kiểm tra giỏ có 1 sản phẩm, nhưng thấy 3. Fail. Chạy lại riêng thì qua.

Lỗi này chỉ xuất hiện khi hai test **chồng lấn thời gian**, nên trông như ngẫu nhiên. Các cách cô lập, từ nhẹ đến nặng:

- **Dữ liệu riêng mỗi test**: mỗi test tự tạo user, sản phẩm với ID ngẫu nhiên (`E2E-<uuid>`). Không test nào đọc dữ liệu của test khác. Rẻ nhất và nên là mặc định.
- **Tài khoản riêng mỗi worker**: Playwright cho mỗi worker một chỉ số (`workerIndex`, `parallelIndex`). Dùng nó để chọn `e2e-user-0`, `e2e-user-1`... Kết hợp với lưu trạng thái đăng nhập riêng cho từng tài khoản.
- **Database hoặc schema riêng mỗi worker**: mạnh nhất, cần backend hỗ trợ chọn database theo request hoặc chạy nhiều instance backend.

**Chuẩn bị dữ liệu qua API, không qua UI.** Tạo sản phẩm bằng cách điền form admin tốn vài giây và có thể tự flaky. Gọi thẳng API (hoặc một endpoint seed chỉ có ở môi trường test) chỉ tốn vài chục mili giây. Nguyên tắc: **chỉ phần đang được test mới đi qua giao diện**.

**Đăng nhập một lần.** Đăng nhập qua UI ở mọi test vừa chậm vừa nhân rủi ro flaky. Playwright cho chạy một project "setup" trước, đăng nhập rồi lưu cookie và storage vào file bằng `storageState`. Các test khác khởi tạo context từ file đó, nên đã ở trạng thái đăng nhập ngay từ đầu. Luồng đăng nhập vẫn có một test riêng đi qua UI.
:::
:::en
## 5. Data isolation: the second cause of flakiness

Browser contexts isolate cookies and storage, but **not** the backend and database. Two parallel workers still write to the same database. A typical case:

1. Worker 1 runs "cart contains 1 product" with the account `e2e@shop.test`.
2. At the same time, worker 2 runs "add 2 products to the cart" with the same `e2e@shop.test`.
3. Worker 1 checks the cart has 1 product but sees 3. Fail. Rerun alone, it passes.

This bug only appears when two tests **overlap in time**, so it looks random. Isolation options, from light to heavy:

- **Per-test data**: each test creates its own user and products with random IDs (`E2E-<uuid>`). No test reads another test's data. Cheapest, and should be the default.
- **Per-worker accounts**: Playwright gives each worker an index (`workerIndex`, `parallelIndex`). Use it to pick `e2e-user-0`, `e2e-user-1`... combined with a saved login state per account.
- **Per-worker database or schema**: strongest; needs a backend that can pick the database per request, or several backend instances.

**Prepare data through the API, not the UI.** Creating a product by filling the admin form takes seconds and can flake on its own. Calling the API directly (or a seeding endpoint that only exists in test environments) takes tens of milliseconds. Rule: **only the part under test goes through the interface**.

**Log in once.** Logging in through the UI in every test is slow and multiplies flake risk. Playwright can run a "setup" project first that logs in and saves cookies and storage to a file with `storageState`. Other tests create their context from that file, so they start logged in. The login flow itself still gets its own UI test.
:::

```mermaid
flowchart TD
    S["setup project: log in via UI once"] --> F["e2e/.auth/user.json (cookies, storage)"]
    F --> W0["Worker 0: new context per test"]
    F --> W1["Worker 1: new context per test"]
    W0 --> D0["Test data E2E-a1b2 via API"]
    W1 --> D1["Test data E2E-c3d4 via API"]
    D0 --> DB[("Shared test database")]
    D1 --> DB
```

```ts
// playwright.config.ts (excerpt)
import { defineConfig } from '@playwright/test'

export default defineConfig({
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: process.env.E2E_BASE_URL, trace: 'on-first-retry' }, // keep a trace when a retry happens
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'chromium', dependencies: ['setup'], use: { storageState: 'e2e/.auth/user.json' } },
  ],
})
```

```ts
// e2e/auth.setup.ts — log in once, save the session for all other tests
import { test as setup, expect } from '@playwright/test'

setup('authenticate', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(process.env.E2E_USER!)
  await page.getByLabel('Password').fill(process.env.E2E_PASS!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('navigation')).toContainText('My account')
  await page.context().storageState({ path: 'e2e/.auth/user.json' })
})
```

```ts
// e2e/checkout.spec.ts — data via API, behavior via UI
import { test, expect } from '@playwright/test'

test('user can buy a product', async ({ page, request }) => {
  // Arrange through the API: fast and independent of other tests
  const sku = `E2E-${crypto.randomUUID().slice(0, 8)}`
  const res = await request.post('/api/test/products', { data: { sku, name: 'Test mug', price: 1990, stock: 5 } })
  expect(res.ok()).toBeTruthy()

  // Act through the UI
  await page.goto(`/products/${sku}`)
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.getByRole('link', { name: 'Cart' }).click()
  await page.getByRole('button', { name: 'Checkout' }).click()

  // Assert on what the user sees; assertions retry until they pass or time out
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
  await expect(page.getByTestId('order-total')).toHaveText('$19.90')
})
// Note: /api/test/* seeding endpoints must only exist in test environments
```

:::vi
## 6. Chọn luồng E2E và các nguồn flaky còn lại

**Chọn luồng nào?** Chỉ những luồng mà nếu gãy thì doanh nghiệp mất tiền hoặc người dùng bị chặn: đăng ký, đăng nhập, tìm kiếm, thêm vào giỏ, thanh toán, luồng chính của sản phẩm. Vài chục test E2E tốt có giá trị hơn vài trăm test chậm và flaky. Lý do là toán xác suất đơn giản: nếu mỗi test có xác suất flaky nhỏ và độc lập, xác suất **cả bộ** xanh giảm theo cấp số nhân khi số test tăng. Bộ càng lớn, càng hay đỏ vô cớ, và team càng quen bấm "chạy lại". Các biến thể (validation từng trường, trạng thái lỗi hiếm) đẩy xuống component test hoặc API test.

**Selector dễ vỡ.** Class CSS (thường do CSS Modules hay Tailwind sinh ra), đường dẫn XPath dài phụ thuộc cấu trúc DOM, nên chỉ cần bọc thêm một `div` là gãy. Ưu tiên locator theo vai trò và nhãn mà người dùng thấy (`getByRole('button', { name: 'Thanh toán' })`, `getByLabel('Email')`), hoặc `data-testid` khi không có nhãn rõ ràng. Locator theo role dựa trên cây accessibility, nên gián tiếp kiểm tra luôn accessibility: nút không có tên truy cập được thì test không tìm thấy.

**Dịch vụ bên ngoài.** Cổng thanh toán, email, bản đồ có thể chậm, giới hạn tần suất, hoặc sập. Dùng sandbox của nhà cung cấp cho vài luồng quan trọng, còn lại stub ở mức mạng (`page.route` trong Playwright chặn request từ trình duyệt) hoặc thay dịch vụ bằng bản giả ở backend test.

**Debug khi fail.** Bật trace (ví dụ chỉ khi retry, như config ở trên). Trace của Playwright ghi lại từng action, ảnh chụp DOM trước và sau, request mạng và log console, nên có thể mở trace viewer và tua lại thay vì chạy lại hàng chục lần để đoán.

**Retry tự động là con dao hai lưỡi.** Cho phép một lần retry trên CI giúp pipeline không đỏ vì một lần xui, nhưng nếu không ai nhìn báo cáo "flaky" (test qua ở lần thứ hai), vấn đề bị giấu đi và tăng dần. Coi test flaky như bug: cách ly nó để không chặn pipeline, mở ticket, sửa.
:::
:::en
## 6. Choosing E2E flows, and the remaining flake sources

**Which flows?** Only those where breakage costs money or blocks users: sign-up, login, search, add to cart, checkout, the product's main flow. A few dozen good E2E tests beat hundreds of slow, flaky ones. The reason is simple probability: if each test has a small, independent chance of flaking, the probability that the **whole suite** is green drops exponentially as tests are added. The bigger the suite, the more often it's red for no reason, and the more the team gets used to hitting "rerun". Variants (per-field validation, rare error states) go down to component or API tests.

**Brittle selectors.** CSS classes (often generated by CSS Modules or Tailwind) and long XPaths tied to DOM structure break as soon as someone wraps an extra `div`. Prefer locators by the role and label users see (`getByRole('button', { name: 'Checkout' })`, `getByLabel('Email')`), or `data-testid` where there's no clear label. Role locators use the accessibility tree, so they indirectly test accessibility too: a button with no accessible name can't be found.

**External services.** Payment gateways, email and maps can be slow, rate-limited or down. Use the provider's sandbox for a few critical flows, and otherwise stub at the network level (`page.route` in Playwright intercepts browser requests) or swap the service for a fake in the test backend.

**Debugging failures.** Turn on tracing (e.g. only on retry, as in the config above). A Playwright trace records each action, DOM snapshots before and after, network requests and console logs, so you can open the trace viewer and scrub through it instead of rerunning dozens of times to guess.

**Automatic retries cut both ways.** One retry on CI keeps the pipeline from going red over one unlucky run, but if nobody reads the "flaky" report (tests that passed on the second try), the problem is hidden and grows. Treat flaky tests as bugs: quarantine them so they don't block the pipeline, open a ticket, fix them.
:::

:::vi
## 7. Contract testing: luồng consumer-driven từng bước

**Ý tưởng**: thay vì chạy frontend và backend cùng nhau để xem chúng có khớp không, ta ghi lại **kỳ vọng** của consumer thành một file hợp đồng, rồi kiểm tra provider có thỏa mãn file đó không. Mỗi bên test độc lập, trong pipeline riêng, với tốc độ gần như unit test.

Luồng đầy đủ với Pact (công cụ consumer-driven phổ biến nhất), theo thứ tự:

1. **Consumer test.** Trong test của frontend, bạn khai báo một *interaction*: "với provider state `product 42 exists`, khi gửi `GET /products/42`, tôi mong nhận 200 và body có `id` là số nguyên, `name` là chuỗi, `price` là số nguyên". Pact dựng một **mock server** cục bộ được lập trình để trả đúng response đó.
2. **Chạy code client thật.** Test gọi hàm `fetchProduct` thật của frontend, trỏ vào mock server. Mock server kiểm tra request nhận được có khớp kỳ vọng không (method, path, header, body). Nếu client gửi sai, test fail. Nếu client parse response thành công, test qua.
3. **Sinh file pact.** Khi test qua, Pact ghi ra một file JSON chứa các interaction: request mong đợi, response mong đợi, và các **matcher** (quy tắc so khớp theo kiểu, không theo giá trị cụ thể).
4. **Publish lên broker.** CI của frontend đẩy file pact lên Pact Broker (hoặc dịch vụ tương đương), gắn với **phiên bản consumer** (thường là git SHA) và tên nhánh.
5. **Provider verification.** CI của backend lấy các pact liên quan từ broker (ví dụ: pact từ nhánh chính và từ các phiên bản đang chạy production). Với mỗi interaction, nó gọi hook để chuẩn bị provider state (seed sản phẩm 42 vào database test), rồi **phát lại request** vào backend thật, nhận response thật, và so với kỳ vọng theo matcher.
6. **Publish kết quả.** Kết quả verify (qua hay trượt) được đẩy lại broker, gắn với phiên bản provider. Broker giờ có một **ma trận**: phiên bản consumer nào tương thích với phiên bản provider nào.
7. **can-i-deploy.** Trước khi deploy một bên, pipeline hỏi broker: "phiên bản X của tôi đã được verify thành công với các phiên bản của bên kia **đang chạy ở môi trường đích** chưa?". Nếu chưa, chặn deploy.
8. **Ghi nhận deploy.** Sau khi deploy, pipeline báo broker phiên bản nào đang ở môi trường nào, để bước 7 của lần sau biết so với ai.

Vì sao cần bước 7 và 8? Vì FE và BE deploy **lệch thời điểm**. Provider phiên bản mới có thể khớp với consumer trên nhánh chính, nhưng phá consumer phiên bản cũ vẫn đang chạy (hoặc app mobile cũ người dùng chưa cập nhật). Ma trận phiên bản trả lời chính xác câu hỏi đó.
:::
:::en
## 7. Contract testing: the consumer-driven flow step by step

**The idea**: instead of running frontend and backend together to see if they fit, record the consumer's **expectations** as a contract file, then check the provider satisfies it. Each side is tested independently, in its own pipeline, at nearly unit-test speed.

The full flow with Pact (the most common consumer-driven tool), in order:

1. **Consumer test.** In the frontend's tests you declare an *interaction*: "given provider state `product 42 exists`, when I send `GET /products/42`, I expect 200 and a body with integer `id`, string `name`, integer `price`". Pact starts a local **mock server** programmed to return exactly that response.
2. **Run the real client code.** The test calls the frontend's real `fetchProduct`, pointed at the mock server. The mock server checks that the request it receives matches the expectation (method, path, headers, body). If the client sends something wrong, the test fails. If the client parses the response successfully, it passes.
3. **Generate the pact file.** On success, Pact writes a JSON file with the interactions: the expected request, the expected response, and the **matchers** (rules that match by type rather than by exact value).
4. **Publish to a broker.** The frontend's CI pushes the pact to a Pact Broker (or an equivalent service), tagged with the **consumer version** (usually the git SHA) and branch name.
5. **Provider verification.** The backend's CI fetches the relevant pacts from the broker (e.g. pacts from the main branch and from versions deployed to production). For each interaction, it calls a hook to set up the provider state (seed product 42 in the test database), then **replays the request** against the real backend, takes the real response, and compares it with the expectation using the matchers.
6. **Publish results.** The verification result (pass or fail) goes back to the broker, tagged with the provider version. The broker now holds a **matrix**: which consumer versions are compatible with which provider versions.
7. **can-i-deploy.** Before deploying either side, the pipeline asks the broker: "has my version X been successfully verified against the other side's versions **currently in the target environment**?" If not, the deploy is blocked.
8. **Record the deployment.** After deploying, the pipeline tells the broker which version is in which environment, so the next step 7 knows what to compare against.

Why steps 7 and 8? Because FE and BE deploy **at different times**. A new provider version may fit the consumer on main but break an older consumer version that's still running (or an old mobile app users haven't updated). The version matrix answers exactly that question.
:::

```mermaid
sequenceDiagram
    participant FC as Frontend CI
    participant M as Pact mock server
    participant BR as Pact Broker
    participant PC as Backend CI
    participant API as Real backend + test DB
    FC->>M: real client calls GET /products/42
    M-->>FC: programmed response, request matched
    FC->>BR: publish pact (consumer version abc123)
    BR->>PC: pacts to verify
    PC->>API: set provider state, replay request
    API-->>PC: real response
    PC->>PC: compare using matchers
    PC->>BR: publish result (provider version def456)
    FC->>BR: can-i-deploy abc123 to production
    BR-->>FC: yes or no, from the version matrix
```

:::vi
Một ví dụ ma trận cụ thể giúp thấy can-i-deploy hoạt động. Giả sử production đang chạy `web@abc` và `api@v1`. Team backend muốn deploy `api@v2` (đổi `price` sang chuỗi). Team frontend có `web@xyz` mới trên nhánh chính, đã sửa để đọc chuỗi:

| Cặp | Kết quả verify | Ý nghĩa |
|---|---|---|
| `web@abc` × `api@v1` | ✅ | đang chạy production, ổn |
| `web@abc` × `api@v2` | ❌ `price` sai kiểu | deploy `api@v2` lúc này sẽ phá web đang chạy |
| `web@xyz` × `api@v1` | ✅ (nếu web mới đọc được cả hai dạng) | deploy web trước được |
| `web@xyz` × `api@v2` | ✅ | đích đến |

`can-i-deploy api@v2 --to production` trả **không**, vì production đang có `web@abc`. Thứ tự an toàn: deploy `web@xyz` (đọc được cả số và chuỗi) trước, ghi nhận deploy, rồi `api@v2` mới được phép. Đây chính là quy trình thay đổi tương thích ngược (expand, migrate, contract) mà [Versioning API](#/backend/middle/api-versioning) mô tả, nhưng được máy kiểm tra thay vì dựa vào trí nhớ.

**Matcher: vì sao so theo kiểu.** Nếu consumer khai báo `price: 1990` đúng giá trị, provider trả `price: 2500` cũng làm hợp đồng gãy dù frontend vẫn chạy tốt. Matcher như `integer(1990)` nghĩa là "một số nguyên bất kỳ, ví dụ 1990". Tương tự, consumer chỉ nên khai báo **những trường nó thực sự đọc**. Đây là điểm mạnh lớn nhất của consumer-driven: provider biết chính xác trường nào đang được dùng. Muốn xóa trường `legacyCode`? Nếu không pact nào nhắc đến nó, xóa an toàn.

**Điểm yếu.** Cần hạ tầng (broker), cần kỷ luật của cả hai team, provider state phải được bảo trì. Pact chỉ tốt bằng kỳ vọng mà consumer viết: nó kiểm tra **hình dạng và cú pháp** của giao tiếp, không kiểm tra nghiệp vụ (giá có tính đúng thuế không).
:::
:::en
A concrete matrix shows how can-i-deploy works. Say production runs `web@abc` and `api@v1`. The backend team wants to deploy `api@v2` (which changes `price` to a string). The frontend team has a new `web@xyz` on main that already handles strings:

| Pair | Verification | Meaning |
|---|---|---|
| `web@abc` × `api@v1` | ✅ | running in production, fine |
| `web@abc` × `api@v2` | ❌ `price` wrong type | deploying `api@v2` now would break the running web app |
| `web@xyz` × `api@v1` | ✅ (if the new web reads both shapes) | web can deploy first |
| `web@xyz` × `api@v2` | ✅ | the destination |

`can-i-deploy api@v2 --to production` says **no**, because production has `web@abc`. The safe order: deploy `web@xyz` (reads both number and string) first, record the deployment, and only then is `api@v2` allowed. This is the backward-compatible change process (expand, migrate, contract) described in [API versioning](#/backend/middle/api-versioning), but checked by a machine instead of memory.

**Matchers: why match by type.** If the consumer declares `price: 1990` as an exact value, a provider returning `price: 2500` breaks the contract even though the frontend works fine. A matcher like `integer(1990)` means "any integer, for example 1990". Likewise, the consumer should declare **only the fields it actually reads**. That's the biggest strength of consumer-driven contracts: the provider knows exactly which fields are in use. Want to remove `legacyCode`? If no pact mentions it, removal is safe.

**Weaknesses.** It needs infrastructure (the broker), discipline from both teams, and provider states must be maintained. A pact is only as good as the consumer's expectations: it checks the **shape and syntax** of the interaction, not business logic (whether tax was calculated correctly).
:::

```ts
// Consumer side (frontend) — Pact JS, simplified; check the Pact docs for your version's exact API
import { PactV3, MatchersV3 } from '@pact-foundation/pact'
import { fetchProduct } from '../src/api/products'

const { like, integer, string } = MatchersV3
const provider = new PactV3({ consumer: 'web', provider: 'catalog-api' })

it('fetches a product', async () => {
  provider
    .given('product 42 exists')
    .uponReceiving('a request for product 42')
    .withRequest({ method: 'GET', path: '/products/42' })
    .willRespondWith({
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      // match by type, and only fields the client actually reads
      body: like({ id: integer(42), name: string('Mug'), price: integer(1990) }),
    })

  await provider.executeTest(async (mockServer) => {
    const product = await fetchProduct(42, { baseUrl: mockServer.url }) // the real client code
    expect(product.name).toBe('Mug')
  })
})
```

```ts
// Provider side (backend) — verification, simplified; option names vary by Pact version
import { Verifier } from '@pact-foundation/pact'

it('honours the pacts of its consumers', () =>
  new Verifier({
    provider: 'catalog-api',
    providerBaseUrl: 'http://localhost:4000', // the real backend, started against a test database
    pactBrokerUrl: process.env.PACT_BROKER_URL,
    providerVersion: process.env.GIT_SHA,
    publishVerificationResult: !!process.env.CI,
    stateHandlers: {
      'product 42 exists': async () => { await db.product.upsert({ id: 42, name: 'Mug', price: 1990 }) },
    },
  }).verifyProvider())
```

:::vi
## 8. Contract dựa trên schema: OpenAPI và Zod

Không phải team nào cũng cần Pact. Cách nhẹ hơn là coi **schema** là hợp đồng:

1. Hợp đồng là spec OpenAPI, hoặc schema Zod dùng chung mà từ đó sinh ra OpenAPI (xem [Hợp đồng API](#/fullstack/junior/api-contract)).
2. **Phía backend**: integration test gọi API thật, rồi validate response bằng schema. Đổi tên, xóa hoặc đổi kiểu trường là test đỏ ngay.
3. **Phía frontend**: sinh type và client từ spec, nên code đọc trường không tồn tại sẽ lỗi lúc compile. Dữ liệu mock cũng được parse qua schema (xem phần MSW bên dưới).
4. **Trong CI**: so spec mới với spec trên nhánh chính bằng công cụ diff OpenAPI để phát hiện thay đổi phá vỡ: xóa trường response, đổi kiểu, thêm trường bắt buộc vào request, xóa endpoint.

Đơn giản hơn Pact và hợp khi đã có OpenAPI. Nhưng có một khác biệt bản chất: spec mô tả **mọi thứ provider cung cấp**, không phải những gì consumer thực sự dùng. Diff báo "xóa `legacyCode` là thay đổi phá vỡ", nhưng không trả lời được "có ai đang dùng nó không". Nó cũng không biết phiên bản nào đang chạy ở đâu, nên không thay được can-i-deploy.

**Monorepo TypeScript** với schema chung hoặc tRPC đã bắt được nhiều lỗi lệch hợp đồng ngay lúc build (xem [Monorepo](#/fullstack/middle/monorepo)), vì FE và BE compile cùng type. Nhưng chú ý: build chung **không** có nghĩa là deploy cùng lúc. Contract test vẫn có giá trị khi FE và BE deploy lệch thời điểm, khi có client mobile, hoặc khi các repo tách biệt.
:::
:::en
## 8. Schema-based contracts: OpenAPI and Zod

Not every team needs Pact. A lighter approach treats the **schema** as the contract:

1. The contract is an OpenAPI spec, or shared Zod schemas from which OpenAPI is generated (see [API contracts](#/fullstack/junior/api-contract)).
2. **Backend side**: integration tests call the real API and validate the response against the schema. A renamed, removed or retyped field turns the test red immediately.
3. **Frontend side**: types and clients are generated from the spec, so code that reads a nonexistent field fails at compile time. Mock data is also parsed through the schema (see the MSW section below).
4. **In CI**: diff the new spec against main with an OpenAPI diff tool to detect breaking changes: removed response fields, changed types, new required request fields, removed endpoints.

Simpler than Pact and a good fit if you already have OpenAPI. But there's a fundamental difference: the spec describes **everything the provider offers**, not what consumers actually use. The diff says "removing `legacyCode` is breaking" but can't answer "is anyone using it?". It also doesn't know which version runs where, so it can't replace can-i-deploy.

**A TypeScript monorepo** with shared schemas or tRPC already catches many contract mismatches at build time (see [Monorepos](#/fullstack/middle/monorepo)), because FE and BE compile against the same types. But note: building together does **not** mean deploying together. Contract tests still pay off when FE and BE deploy at different times, when there are mobile clients, or when the repos are separate.
:::

```ts
// Schema-based alternative: the backend's integration test validates real responses against the contract
import { ProductResponse } from '@acme/contracts' // Zod schema, also used to generate OpenAPI

it('GET /products/:id matches the contract', async () => {
  const product = await seedProduct({ price: 1990 })
  const res = await api.get(`/products/${product.id}`)
  expect(res.status).toBe(200)
  const parsed = ProductResponse.safeParse(res.body)
  expect(parsed.success).toBe(true) // fails if a field is renamed, removed or changes type
})
```

:::vi
## 9. MSW: mock ở tầng mạng mà không lệch thực tế

Component test và integration test ở frontend cần mock API. Có hai cách mock, khác nhau ở **chỗ cắt**:

- **Mock module** (`vi.mock('../api/products')`): thay hẳn hàm client. Code serialize request, thêm header, parse JSON, xử lý status lỗi đều **không chạy**. Bug nằm trong client sẽ lọt qua.
- **Mock ở tầng mạng** với MSW (Mock Service Worker): code client thật chạy đầy đủ, chỉ có request bị chặn trước khi ra mạng.

MSW chặn request như thế nào:

1. **Trong trình duyệt** (dev, Storybook, test chạy trên trình duyệt thật): MSW đăng ký một **Service Worker**. Service Worker nằm giữa trang và mạng, nhận sự kiện `fetch` cho mọi request của trang. Worker gửi thông tin request về trang qua kênh message; các handler bạn viết chạy ở phía trang, quyết định trả response giả hay để request đi tiếp ra mạng.
2. **Trong Node** (Vitest, Jest): không có Service Worker. MSW dùng các interceptor, thay thế ở mức module của Node các điểm phát request (như `http`, `https`, `fetch` toàn cục) để request bị bắt trước khi mở socket.
3. Cả hai môi trường dùng **chung một bộ handler**, nên cùng một định nghĩa mock phục vụ cả test, Storybook và chạy dev khi backend chưa xong.

Hai nguyên tắc để mock không "nói dối":

- **Kiểm tra dữ liệu mock bằng chính hợp đồng.** Parse dữ liệu mock qua schema chung, hoặc sinh nó từ OpenAPI. Khi hợp đồng đổi, mock lỗi ngay lúc nạp, thay vì âm thầm lệch.
- **Mock cả các trường hợp xấu**: 401, 422 có lỗi theo trường, 500, timeout, response chậm. Đó là những trạng thái UI hay bị bỏ quên. Xem [Xử lý lỗi xuyên suốt](#/fullstack/junior/error-handling-e2e).
:::
:::en
## 9. MSW: network-level mocks that don't drift from reality

Frontend component and integration tests need API mocks. There are two ways to mock, differing in **where you cut**:

- **Module mocks** (`vi.mock('../api/products')`): replace the client function entirely. Request serialization, header injection, JSON parsing and error-status handling **don't run**. Bugs in the client slip through.
- **Network-level mocks** with MSW (Mock Service Worker): the real client code runs in full; only the request is intercepted before it hits the network.

How MSW intercepts requests:

1. **In the browser** (dev, Storybook, tests in a real browser): MSW registers a **Service Worker**. A Service Worker sits between the page and the network and receives a `fetch` event for every request the page makes. The worker sends the request details back to the page over a message channel; the handlers you wrote run on the page side and decide whether to return a mocked response or let the request through to the network.
2. **In Node** (Vitest, Jest): there's no Service Worker. MSW uses interceptors that patch Node's request-making modules (such as `http`, `https`, and global `fetch`) so requests are caught before a socket is opened.
3. Both environments share **one set of handlers**, so the same mock definitions serve tests, Storybook, and local dev while the backend isn't ready.

Two rules keep mocks honest:

- **Check mock data against the contract itself.** Parse mock data through the shared schema, or generate it from OpenAPI. When the contract changes, the mocks fail at load time instead of silently drifting.
- **Mock the bad cases too**: 401, 422 with per-field errors, 500, timeouts, slow responses. Those are the UI states that usually get forgotten. See [Error handling end to end](#/fullstack/junior/error-handling-e2e).
:::

```mermaid
flowchart LR
    C["Real API client code"] --> R{"Environment"}
    R -- "browser" --> SW["Service Worker fetch event"]
    R -- "Node test" --> IC["Interceptors on http, https, fetch"]
    SW --> H["Shared request handlers"]
    IC --> H
    H -- "match" --> MR["Mocked response, schema-checked"]
    H -- "no match" --> NET["Real network or error"]
```

```ts
// MSW handlers whose data is checked against the shared contract
import { http, HttpResponse, delay } from 'msw'
import { ProductResponse } from '@acme/contracts'

const product = ProductResponse.parse({ id: 42, name: 'Mug', price: 1990 }) // throws if the mock drifts

export const handlers = [
  http.get('/api/products/:id', () => HttpResponse.json(product)),
  http.post('/api/cart', () => HttpResponse.json({ errors: { qty: 'Out of stock' } }, { status: 422 })),
]

// Per-test override for a bad case
// server.use(http.get('/api/products/:id', async () => { await delay(3000); return HttpResponse.json(product) }))
```

:::vi
## 10. Thực tế: chia test giữa các tầng

Một cách phân bổ hợp lý cho ứng dụng fullstack, kèm lý do:

- **Unit test** (nhiều nhất): logic thuần ở cả hai phía: tính giá, validate, reducer, hàm format. Chạy mili giây, không flaky.
- **Integration test backend**: API thật + database thật trong container. Đây là nơi test phân quyền, transaction, query, ràng buộc của database. Rất đáng đầu tư vì nhanh hơn E2E nhiều (không có trình duyệt, không có render) mà bắt được phần lớn lỗi backend, kể cả lỗi chỉ xuất hiện với database thật (như ràng buộc `NOT NULL` ở ví dụ đầu bài).
- **Component/integration test frontend** với MSW: màn hình với các trạng thái loading, lỗi, rỗng, có dữ liệu.
- **Contract test hoặc schema check**: bắt lệch hình dạng dữ liệu giữa hai phía, chạy trong pipeline của mỗi bên.
- **E2E** (ít nhất): vài chục luồng quan trọng trên hệ thống thật, chạy trước khi deploy, cộng một bộ smoke test nhỏ sau deploy với tài khoản test.

Đặt các tầng này vào pipeline theo thứ tự rẻ trước, đắt sau: unit và lint chạy đầu tiên để fail nhanh; integration và contract chạy song song; E2E chạy trên môi trường preview hoặc staging sau khi build. Xem [CI/CD cho ứng dụng fullstack](#/fullstack/middle/ci-cd-fullstack).
:::
:::en
## 10. In practice: splitting tests across levels

A sensible distribution for a fullstack app, with reasons:

- **Unit tests** (most): pure logic on both sides: pricing, validation, reducers, formatters. Millisecond runs, no flakiness.
- **Backend integration tests**: the real API plus a real database in a container. This is where you test authorization, transactions, queries and database constraints. Very worthwhile: much faster than E2E (no browser, no rendering) yet they catch most backend bugs, including ones that only show up with a real database (like the `NOT NULL` constraint in the opening example).
- **Frontend component/integration tests** with MSW: screens in loading, error, empty and data states.
- **Contract tests or schema checks**: catch data-shape drift between the sides, running in each side's pipeline.
- **E2E** (fewest): a few dozen critical flows on the real system before deploy, plus a small post-deploy smoke suite with a test account.

Order them in the pipeline cheap first, expensive last: unit tests and lint run first to fail fast; integration and contract tests run in parallel; E2E runs against a preview or staging environment after the build. See [CI/CD for fullstack apps](#/fullstack/middle/ci-cd-fullstack).
:::

:::vi
## 11. Lỗi hay gặp

- **Kim tự tháp ngược**: hàng trăm E2E, ít integration test. Pipeline chậm và đỏ ngẫu nhiên, team quen với việc bỏ qua, đến khi đỏ thật cũng không ai tin.
- **Mock dữ liệu tay** không bao giờ được cập nhật theo API thật, nên test frontend xanh trong khi production gãy.
- **Mock module thay vì mock mạng**, bỏ qua toàn bộ code client.
- **E2E dùng chung tài khoản và dữ liệu**, chạy song song thì giẫm chân nhau.
- **`waitForTimeout` khắp nơi**, hoặc đọc giá trị một lần (`textContent()`) rồi so sánh tĩnh thay vì assertion tự retry.
- **Contract quá chặt**: consumer khai báo giá trị cụ thể và mọi trường của response, nên provider đổi bất kỳ thứ gì cũng làm hợp đồng gãy.
- **Publish pact nhưng không chạy can-i-deploy**: có ma trận mà không ai dùng để chặn deploy.
- **Endpoint seed dữ liệu cho test bị lộ lên production**.
- **Không lưu trace khi fail**, phải chạy lại nhiều lần để đoán lỗi.
:::
:::en
## 11. Common mistakes

- **An inverted pyramid**: hundreds of E2E tests, few integration tests. The pipeline is slow and randomly red, the team learns to ignore it, and when it's red for real nobody believes it.
- **Hand-written mock data** never updated to match the real API, so frontend tests are green while production breaks.
- **Mocking modules instead of the network**, skipping all the client code.
- **E2E tests sharing accounts and data**, stepping on each other in parallel.
- **`waitForTimeout` everywhere**, or reading a value once (`textContent()`) and comparing statically instead of a retrying assertion.
- **Over-strict contracts**: the consumer pins exact values and every response field, so any provider change breaks the contract.
- **Publishing pacts but never running can-i-deploy**: the matrix exists but nobody uses it to block deploys.
- **Test-seeding endpoints exposed in production**.
- **No traces kept on failure**, so you rerun repeatedly to guess the cause.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Contract testing giải quyết vấn đề gì mà E2E không giải quyết tốt? / What does contract testing solve that E2E doesn't solve well?</summary>

:::vi
E2E kiểm tra FE và BE khớp nhau, nhưng phải dựng toàn bộ hệ thống, chạy chậm, và chỉ test được **các phiên bản đang được triển khai cùng nhau** trong môi trường test. Contract testing cho phép mỗi bên kiểm tra độc lập, nhanh gần như unit test, ngay trong pipeline của mình. Nhờ broker lưu ma trận phiên bản, nó trả lời được câu hỏi "phiên bản backend này có phá client nào **đang chạy ở production** không" trước khi deploy, kể cả khi FE và BE release lệch nhau hoặc có nhiều client như web và mobile cũ. Với consumer-driven contract, provider còn biết chính xác trường nào đang được dùng, nên xóa hoặc đổi trường an toàn hơn. Nhưng nó không thay E2E vì chỉ kiểm tra hình dạng giao tiếp, không kiểm tra nghiệp vụ, giao diện, cookie hay CORS.
:::
:::en
E2E checks that FE and BE fit, but it needs the whole system, runs slowly, and only tests **the versions deployed together** in the test environment. Contract testing lets each side verify independently, at near unit-test speed, in its own pipeline. Because the broker keeps a version matrix, it can answer "will this backend version break any client **currently in production**" before deploying, even when FE and BE release at different times or there are several clients like web and old mobile apps. With consumer-driven contracts, the provider also knows exactly which fields are used, making removals and changes safer. But it doesn't replace E2E: it only checks the shape of the interaction, not business logic, UI, cookies or CORS.
:::

</details>

<details>
<summary>Q2. Bộ E2E của team fail ngẫu nhiên khoảng 1 lần trên 5 lần chạy. Bạn xử lý thế nào? / The team's E2E suite randomly fails about 1 in 5 runs. How do you handle it?</summary>

:::vi
Trước tiên thu thập dữ liệu: test nào fail, fail ở bước nào, mở trace để xem DOM và network lúc đó. Flaky gần như luôn là một **cuộc đua thời gian** giữa test và ứng dụng, hoặc **xung đột dữ liệu** giữa các test song song. Tôi tìm các nguyên nhân phổ biến: chờ cố định hoặc đọc giá trị một lần thay vì assertion tự retry; selector phụ thuộc cấu trúc DOM; test dùng chung tài khoản, dữ liệu hoặc phụ thuộc thứ tự (thử chạy với một worker: nếu hết flaky thì gần như chắc là xung đột dữ liệu); gọi dịch vụ ngoài thật. Sửa bằng locator theo role, web-first assertion, `waitForResponse` đăng ký trước hành động, mỗi test tự tạo dữ liệu với ID ngẫu nhiên, stub dịch vụ ngoài. Trong lúc sửa, cách ly test flaky để không chặn pipeline nhưng có ticket theo dõi. Cuối cùng xem lại: test nào không cần là E2E thì đẩy xuống integration hoặc component test.
:::
:::en
First, gather data: which tests fail, at which step, and open the trace to see the DOM and network at that moment. Flakiness is almost always a **timing race** between test and app, or a **data collision** between parallel tests. I look for the usual causes: fixed waits or read-once values instead of retrying assertions; selectors tied to DOM structure; shared accounts, shared data or order dependence (try running with one worker: if the flakiness disappears, it's almost certainly a data collision); real external services. Fix with role locators, web-first assertions, `waitForResponse` registered before the action, per-test data with random IDs, stubbed external services. While fixing, quarantine flaky tests so they don't block the pipeline, but track them with tickets. Finally, review: tests that don't need to be E2E move down to integration or component tests.
:::

</details>

<details>
<summary>Q3. Đoán kết quả: test này có ổn định không? / Predict: is this test stable?</summary>

```ts
await page.getByRole('button', { name: 'Add to cart' }).click()
const count = await page.getByTestId('cart-badge').textContent()
expect(count).toBe('1')
```

:::vi
Không ổn định. `click()` trả về ngay khi sự kiện click đã được gửi, không chờ request `POST /api/cart` hoàn tất. `textContent()` đọc badge **một lần** tại thời điểm đó, nên nếu response chưa về, nó đọc `"0"` và test fail. Trên máy nhanh có thể qua, trên CI có thể trượt. Sửa bằng `await expect(page.getByTestId('cart-badge')).toHaveText('1')`: assertion này lặp lại cho tới khi đúng hoặc hết timeout.
:::
:::en
Not stable. `click()` returns once the click has been dispatched; it doesn't wait for the `POST /api/cart` request to finish. `textContent()` reads the badge **once** at that moment, so if the response hasn't arrived it reads `"0"` and the test fails. It may pass on a fast machine and fail on CI. Fix with `await expect(page.getByTestId('cart-badge')).toHaveText('1')`: this assertion retries until it passes or times out.
:::

</details>

<details>
<summary>Q4. Bạn sẽ viết E2E cho những gì trong một trang thương mại điện tử? / What would you cover with E2E in an e-commerce site?</summary>

:::vi
Chỉ những luồng mà gãy thì mất tiền hoặc chặn người dùng: đăng ký và đăng nhập, tìm kiếm và xem sản phẩm, thêm vào giỏ và cập nhật số lượng, thanh toán thành công với sandbox của cổng thanh toán, và xem lại đơn hàng. Có thể thêm một luồng thanh toán thất bại. Các biến thể như validation từng trường, mã giảm giá hết hạn, hết hàng thì tôi test ở tầng API integration và component, vì nhanh và ổn định hơn. Dữ liệu tạo qua API, đăng nhập một lần bằng project setup rồi tái sử dụng `storageState`, và sau mỗi lần deploy chạy một bộ smoke nhỏ trên production với tài khoản test.
:::
:::en
Only flows where breakage costs money or blocks users: sign-up and login, search and product view, adding to cart and changing quantity, successful checkout against the payment provider's sandbox, and viewing the order. Maybe one failed-payment flow. Variants like per-field validation, expired coupons or out-of-stock I test at the API integration and component levels, since they're faster and more stable there. Data is created via the API, login happens once in a setup project with reused `storageState`, and after each deploy a small smoke suite runs in production with a test account.
:::

</details>

<details>
<summary>Q5. Backend muốn xóa trường "legacyCode" khỏi response. Làm sao biết có an toàn không? / The backend wants to drop the "legacyCode" field from a response. How do you know if it's safe?</summary>

:::vi
Nếu có consumer-driven contract, tôi kiểm tra các pact của những phiên bản consumer đang chạy production: nếu không pact nào khai báo `legacyCode`, xóa được, và `can-i-deploy` sẽ xác nhận dựa trên ma trận phiên bản. Nếu chỉ có OpenAPI, công cụ diff sẽ báo đây là thay đổi phá vỡ nhưng không biết ai dùng; tôi phải tự tìm consumer: tìm trong code các client, xem log hoặc metric (có thể tạm log khi trường được đọc ở phía client, hoặc đánh dấu deprecated và thông báo). Với app mobile, phải tính cả phiên bản cũ người dùng chưa cập nhật. An toàn nhất là đánh dấu deprecated, đợi đủ lâu, xác nhận không còn ai dùng, rồi mới xóa.
:::
:::en
With consumer-driven contracts, I check the pacts of the consumer versions in production: if none declares `legacyCode`, it's safe, and `can-i-deploy` confirms it from the version matrix. With only OpenAPI, the diff tool flags it as breaking but doesn't know who uses it; I have to find consumers myself: search client code, check logs or metrics (maybe temporarily log reads of the field client-side, or mark it deprecated and announce it). For mobile apps, old versions users haven't updated count too. Safest is to deprecate, wait long enough, confirm nobody uses it, then remove.
:::

</details>

<details>
<summary>Q6. Vì sao nên mock bằng MSW thay vì mock module client? / Why mock with MSW instead of mocking the client module?</summary>

:::vi
Mock module thay thế hẳn hàm client, nên code serialize request, header xác thực, parse JSON và xử lý status lỗi không bao giờ chạy trong test; bug ở đó lọt qua. MSW chặn ở tầng mạng (Service Worker trong trình duyệt, interceptor trong Node), nên code client thật chạy đầy đủ, chỉ có response là giả. Thêm nữa, cùng một bộ handler dùng được cho test, Storybook và dev. Để mock không lệch, tôi parse dữ liệu mock qua schema hợp đồng chung, và viết handler cho cả các trường hợp 401, 422, 500 và response chậm.
:::
:::en
A module mock replaces the client function entirely, so request serialization, auth headers, JSON parsing and error-status handling never run in tests; bugs there slip through. MSW intercepts at the network layer (a Service Worker in the browser, interceptors in Node), so the real client code runs in full and only the response is fake. Also, one set of handlers serves tests, Storybook and dev. To keep mocks from drifting, I parse mock data through the shared contract schema and write handlers for 401, 422, 500 and slow responses too.
:::

</details>

:::vi
## 13. Tóm tắt

- Lỗi fullstack thường nằm ở đường nối FE–BE: mỗi unit test giả định phía bên kia, không ai kiểm tra hai giả định có khớp không.
- Playwright: test và ứng dụng chạy ở hai tiến trình bất đồng bộ; actionability check và web-first assertion tự retry là cơ chế chống flaky. Không dùng chờ cố định hay đọc giá trị một lần.
- Cô lập dữ liệu: mỗi test tự tạo dữ liệu qua API, tài khoản riêng theo worker, đăng nhập một lần bằng `storageState`.
- Consumer-driven contract: consumer test sinh pact → broker → provider phát lại và verify → ma trận phiên bản → can-i-deploy chặn deploy không tương thích.
- Schema-based (OpenAPI/Zod) đơn giản hơn: validate response thật và diff spec, nhưng không biết ai dùng trường nào.
- Mock ở tầng mạng (MSW) và kiểm tra dữ liệu mock bằng chính schema hợp đồng.
- Đầu tư nhiều nhất vào integration test backend với database thật; E2E ít và tập trung; coi test flaky là bug.
:::
:::en
## 13. Summary

- Fullstack bugs usually live at the FE–BE seam: each unit test assumes the other side, and nobody checks the assumptions match.
- Playwright: test and app run in two asynchronous processes; actionability checks and retrying web-first assertions are the anti-flake mechanism. No fixed waits or read-once values.
- Data isolation: each test creates its own data via the API, per-worker accounts, log in once with `storageState`.
- Consumer-driven contracts: consumer test produces a pact → broker → provider replays and verifies → version matrix → can-i-deploy blocks incompatible deploys.
- Schema-based (OpenAPI/Zod) is simpler: validate real responses and diff the spec, but it doesn't know who uses which field.
- Mock at the network layer (MSW) and check mock data against the contract schema.
- Invest most in backend integration tests with a real database; keep E2E few and focused; treat flaky tests as bugs.
:::
