---
title_vi: "Test frontend: unit, component, E2E"
title_en: "Frontend testing: unit, component, E2E"
summary_vi: Viết test cho frontend sao cho nó bắt được bug thật mà không vỡ mỗi lần refactor. Bài này mổ xẻ cơ chế bên dưới từng tầng (test runner thu thập và chạy test ra sao, jsdom giả lập DOM tới đâu, render/act/findBy của Testing Library, user-event bắn chuỗi sự kiện nào, MSW chặn request thế nào, Playwright điều khiển trình duyệt và auto-wait ra sao), cùng testing pyramid/trophy và cách xử lý test flaky.
summary_en: Writing frontend tests that catch real bugs without breaking on every refactor. This takes apart the mechanism under each layer (how a test runner collects and runs tests, how far jsdom emulates the DOM, Testing Library's render/act/findBy, which event sequence user-event fires, how MSW intercepts requests, how Playwright drives browsers and auto-waits), plus the testing pyramid/trophy and dealing with flaky tests.
tags: testing, react, vitest, playwright, interview
---

:::vi
## 1. Vấn đề: test để làm gì, và vì sao nhiều test vô dụng?

Mục tiêu của test là **sự tự tin khi thay đổi code**: sửa một chỗ, chạy test, biết ngay có làm hỏng chỗ khác không. Một bộ test tốt cho phép refactor mạnh tay và deploy thường xuyên.

Nhưng rất nhiều dự án có test mà vẫn không tự tin, vì test sai cách:

- Test **chi tiết triển khai** (state nội bộ, tên hàm private, số lần gọi `setState`). Refactor không đổi hành vi mà test vẫn đỏ, nên team bắt đầu ghét test.
- Mock quá nhiều đến mức test chỉ kiểm tra rằng mock trả về đúng thứ mình bảo nó trả về.
- Snapshot khổng lồ mà không ai đọc, cứ đỏ là bấm update.
- E2E chậm và **flaky** (lúc pass lúc fail), nên mọi người bỏ qua kết quả.
- Test pass trong môi trường giả lập nhưng app vẫn hỏng trên trình duyệt thật, vì không ai biết môi trường giả lập thiếu những gì.

Nguyên tắc nổi tiếng của Kent C. Dodds (tác giả Testing Library): **"Test càng giống cách phần mềm được sử dụng, nó càng cho bạn nhiều sự tự tin."** Người dùng không biết component có state gì; họ thấy chữ, bấm nút, điền form. Để áp dụng nguyên tắc này đúng chỗ, bạn cần hiểu mỗi công cụ thực sự làm gì bên dưới: cái gì là thật, cái gì là giả, và giả tới mức nào.
:::
:::en
## 1. The problem: what are tests for, and why are so many useless?

The point of tests is **confidence when changing code**: change something, run the tests, know immediately whether you broke something else. A good test suite lets you refactor boldly and deploy often.

Yet many projects have tests and still lack confidence, because the tests are written the wrong way:

- They test **implementation details** (internal state, private function names, how many times `setState` ran). A refactor that doesn't change behaviour still turns them red, and the team starts to hate tests.
- They mock so much that the test only proves the mock returns what you told it to return.
- Huge snapshots nobody reads; when they fail, someone just hits update.
- Slow, **flaky** E2E tests (pass sometimes, fail sometimes), so people ignore the results.
- Tests pass in a simulated environment while the app is broken in real browsers, because nobody knew what the simulation lacks.

The well-known guiding principle from Kent C. Dodds (author of Testing Library): **"The more your tests resemble the way your software is used, the more confidence they can give you."** Users don't know what state a component holds; they see text, click buttons, fill in forms. To apply that principle in the right places, you need to understand what each tool really does underneath: what's real, what's fake, and how fake.
:::

:::vi
## 2. Các loại test và cách phân bổ

| Loại | Kiểm tra gì | Chạy ở đâu | Công cụ phổ biến | Tốc độ |
|---|---|---|---|---|
| **Static** | Lỗi kiểu, lỗi cú pháp, code smell | Không chạy code | TypeScript, ESLint | Tức thì |
| **Unit** | Một hàm thuần, một hook, một reducer | Node | Vitest, Jest | Mili-giây |
| **Component / Integration** | Component (hoặc cả trang) render và tương tác như người dùng | Node + DOM giả lập, hoặc trình duyệt thật | React Testing Library + jsdom/happy-dom, Vitest Browser Mode | Nhanh |
| **E2E** | Toàn bộ app, có (hoặc không) backend thật | Trình duyệt thật | Playwright, Cypress | Giây đến phút |
| **Visual regression** | Giao diện có bị lệch pixel không | Trình duyệt thật | Playwright screenshot, Chromatic | Chậm vừa |

**Testing pyramid** truyền thống: nhiều unit test, ít integration, rất ít E2E (vì E2E đắt và chậm). **Testing trophy** (Kent C. Dodds) đề xuất phần lớn công sức đặt vào **integration test** cho frontend, vì với UI, bug thường nằm ở chỗ các phần ghép lại với nhau, còn unit test cho một component nhỏ ít khi bắt được bug thật.

Không có tỉ lệ đúng tuyệt đối. Câu hỏi đúng là: **"bug nào hay xảy ra ở dự án này, và test rẻ nhất nào bắt được nó?"** Logic tính toán phức tạp (tính giá, parse dữ liệu) thì unit test. Luồng form, trạng thái loading/lỗi thì component test. Luồng quan trọng xuyên suốt (đăng nhập, thanh toán) thì E2E.
:::
:::en
## 2. Kinds of tests and how to balance them

| Kind | What it checks | Runs where | Common tools | Speed |
|---|---|---|---|---|
| **Static** | Type errors, syntax errors, code smells | No code runs | TypeScript, ESLint | Instant |
| **Unit** | A pure function, a hook, a reducer | Node | Vitest, Jest | Milliseconds |
| **Component / Integration** | A component (or a whole page) rendered and driven like a user would | Node + simulated DOM, or a real browser | React Testing Library + jsdom/happy-dom, Vitest Browser Mode | Fast |
| **E2E** | The whole app, with (or without) a real backend | Real browser | Playwright, Cypress | Seconds to minutes |
| **Visual regression** | Whether the UI shifted by some pixels | Real browser | Playwright screenshots, Chromatic | Moderately slow |

The classic **testing pyramid**: many unit tests, fewer integration tests, very few E2E tests (because E2E is expensive and slow). The **testing trophy** (Kent C. Dodds) suggests putting most frontend effort into **integration tests**, because UI bugs tend to live where pieces connect, while unit tests of tiny components rarely catch real bugs.

There's no single correct ratio. The right question is: **"what bugs actually happen in this project, and what's the cheapest test that catches them?"** Complex calculations (pricing, parsing) get unit tests. Form flows and loading/error states get component tests. Critical end-to-end journeys (login, checkout) get E2E.
:::

:::vi
## 3. Test runner làm gì khi bạn gõ `vitest`

Vitest và Jest có API gần giống nhau (`describe`, `it`, `expect`, mock), và cùng một mô hình chạy. Khi bạn chạy lệnh, chuyện sau xảy ra:

1. **Tìm file test** theo mẫu glob (ví dụ `**/*.test.ts`).
2. **Tạo worker** (thread hoặc process con) và phân file cho chúng chạy song song. Mặc định mỗi file test có **module registry riêng**: module được import ở file A không dùng chung instance với file B. Nhờ vậy state toàn cục của một file (store, singleton) không rò sang file khác, đổi lại tốn thời gian khởi tạo.
3. **Chuẩn bị môi trường** cho file: nếu cấu hình `environment: 'jsdom'`, runner tạo một `window`, `document` giả và gắn vào biến toàn cục của Node. Rồi chạy các `setupFiles` (nơi thường khởi động MSW và đăng ký matcher như `toBeInTheDocument`).
4. **Transform và import file test.** Vitest dùng chính pipeline của Vite (TS, JSX, alias, plugin), Jest dùng transformer như Babel hay SWC. Trước đó, các lời gọi `vi.mock('./api')` (hay `jest.mock`) được **đẩy lên đầu file** (hoisting), để module giả được đăng ký trước khi các câu `import` chạy. Đó là lý do `vi.mock` có tác dụng dù viết bên dưới `import`.
5. **Pha thu thập (collect).** Code cấp cao nhất của file chạy; mỗi `describe` chạy ngay để đăng ký các `it` bên trong, nhưng **thân `it` chưa chạy**. Kết quả là một cây test.
6. **Pha chạy (run).** Duyệt cây: `beforeAll`, rồi với mỗi test `beforeEach` → thân test (được `await` nếu là async) → `afterEach`, cuối cùng `afterAll`. Một `expect` sai sẽ ném lỗi, runner bắt lỗi đó và đánh dấu test fail, rồi chạy tiếp test sau.
7. **Báo cáo** kết quả, coverage, và ở watch mode thì theo dõi file thay đổi để chạy lại đúng những test bị ảnh hưởng.

Từ mô hình này hiểu được hai lỗi hay gặp: code đặt trong thân `describe` (không nằm trong `it` hay hook) chạy ở pha thu thập, trước mọi `beforeEach`; và quên `await` một Promise trong test nghĩa là test kết thúc trước khi assertion bên trong kịp chạy, nên pass sai.

**Jest hay Vitest?** Vitest dùng chung cấu hình và pipeline transform với Vite nên tích hợp tự nhiên với dự án Vite và hỗ trợ ESM/TypeScript mà ít phải cấu hình thêm. Jest có hệ sinh thái lâu đời và vẫn phổ biến, đặc biệt ở dự án cũ và React Native.
:::
:::en
## 3. What a test runner does when you type `vitest`

Vitest and Jest have very similar APIs (`describe`, `it`, `expect`, mocks) and the same execution model. When you run the command:

1. **Find test files** by glob pattern (e.g. `**/*.test.ts`).
2. **Spawn workers** (threads or child processes) and distribute files across them to run in parallel. By default each test file gets its **own module registry**: a module imported in file A doesn't share its instance with file B. So one file's global state (a store, a singleton) doesn't leak into another, at the cost of setup time.
3. **Prepare the environment** for the file: with `environment: 'jsdom'`, the runner creates a fake `window` and `document` and attaches them to Node's globals. Then it runs `setupFiles` (where you usually start MSW and register matchers like `toBeInTheDocument`).
4. **Transform and import the test file.** Vitest uses Vite's own pipeline (TS, JSX, aliases, plugins); Jest uses a transformer such as Babel or SWC. Before that, `vi.mock('./api')` (or `jest.mock`) calls are **hoisted to the top of the file**, so the fake module is registered before the `import` statements run. That's why `vi.mock` works even when written below the `import`.
5. **Collect phase.** The file's top-level code runs; each `describe` executes immediately to register the `it`s inside, but **the `it` bodies don't run yet**. The result is a tree of tests.
6. **Run phase.** Walk the tree: `beforeAll`, then for each test `beforeEach` → test body (awaited if async) → `afterEach`, finally `afterAll`. A failing `expect` throws; the runner catches it, marks the test failed, and moves on.
7. **Report** results and coverage, and in watch mode track changed files to re-run exactly the affected tests.

This model explains two common bugs: code placed directly in a `describe` body (not in an `it` or hook) runs in the collect phase, before any `beforeEach`; and forgetting to `await` a Promise in a test means the test finishes before the assertions inside get a chance to run, so it passes falsely.

**Jest or Vitest?** Vitest shares Vite's config and transform pipeline, so it fits Vite projects naturally and handles ESM/TypeScript with little extra setup. Jest has a long-established ecosystem and remains common, especially in older projects and React Native.
:::

```mermaid
flowchart TD
    A["Find test files by glob"] --> B["Spawn workers, one module registry per file"]
    B --> C["Set up environment: jsdom globals, setupFiles"]
    C --> D["Hoist vi.mock, transform and import the file"]
    D --> E["Collect: run describe blocks, register tests"]
    E --> F["Run: beforeEach, await test body, afterEach"]
    F --> G{"expect threw?"}
    G -- "Yes" --> H["Mark failed, continue"]
    G -- "No" --> I["Mark passed"]
    H --> J["Report results and coverage"]
    I --> J
```

:::vi
## 4. jsdom: DOM giả lập làm được gì và không làm được gì

**jsdom** (và happy-dom, một lựa chọn nhẹ hơn) là thư viện hiện thực các chuẩn DOM và HTML **bằng JavaScript chạy trong Node**. Nó có cây DOM thật, `querySelector`, sự kiện có bubble và capture, form, `localStorage`... Nhờ vậy React có thể render vào nó như vào trình duyệt.

Nhưng nó **không có engine render**: không tính layout, không vẽ. Bảng dưới liệt kê những thứ hay gây bất ngờ. Hệ quả thực tế:
- Test không thể khẳng định "nút bị che bởi modal" hay "chữ bị tràn", vì không có hình học nào được tính.
- `getBoundingClientRect()` trả về toàn số 0, nên logic phụ thuộc kích thước (virtual list, tooltip định vị) phải được mock hoặc test ở trình duyệt thật.
- Các API như `IntersectionObserver`, `ResizeObserver`, `matchMedia` thường không có sẵn; phải tự cung cấp bản giả trong setup, và lúc đó bạn đang test với hành vi do chính mình bịa ra.

Khi những giới hạn này quan trọng, chuyển test đó sang trình duyệt thật: **Vitest Browser Mode** hoặc component testing của Playwright chạy cùng kiểu test component nhưng trong Chromium/Firefox/WebKit thật, đổi lại chậm hơn.
:::
:::en
## 4. jsdom: what a simulated DOM can and can't do

**jsdom** (and happy-dom, a lighter alternative) is a library implementing the DOM and HTML standards **in JavaScript running in Node**. It has a real DOM tree, `querySelector`, events with bubbling and capturing, forms, `localStorage`... So React can render into it just like into a browser.

But it has **no rendering engine**: no layout, no painting. The table below lists what tends to surprise people. In practice:
- A test can't assert "the button is covered by a modal" or "the text overflows", because no geometry is ever computed.
- `getBoundingClientRect()` returns all zeros, so size-dependent logic (virtual lists, positioned tooltips) must be mocked or tested in a real browser.
- APIs like `IntersectionObserver`, `ResizeObserver` and `matchMedia` usually aren't available; you have to provide fakes in setup, and then you're testing against behaviour you invented yourself.

When these limits matter, move that test to a real browser: **Vitest Browser Mode** or Playwright's component testing run the same style of component test inside real Chromium/Firefox/WebKit, at the cost of speed.
:::

| Tính năng / Feature | jsdom | Trình duyệt thật / Real browser |
|---|---|---|
| Cây DOM, `querySelector`, sự kiện / DOM tree, events | ✅ | ✅ |
| Form, `FormData`, `localStorage` | ✅ | ✅ |
| Layout: `getBoundingClientRect`, `offsetWidth` | ❌ luôn 0 / always 0 | ✅ |
| CSS hiển thị thật (che khuất, tràn chữ) / Real CSS rendering (overlap, overflow) | ❌ | ✅ |
| `IntersectionObserver`, `ResizeObserver`, `matchMedia` | ❌ thường phải mock / usually mocked | ✅ |
| Điều hướng trang thật / Real page navigation | ❌ | ✅ |
| Tốc độ / Speed | Rất nhanh / Very fast | Chậm hơn / Slower |

:::vi
## 5. React Testing Library: render, act và findBy hoạt động thế nào

React Testing Library (RTL) cố ý **không cho** bạn truy cập state hay instance của component. Bạn chỉ có DOM và tìm phần tử theo cách người dùng (và công nghệ hỗ trợ) tìm.

**`render(<LoginForm />)` làm gì:**
1. Tạo một `<div>` làm container và gắn vào `document.body` (của jsdom).
2. Tạo React root trên container đó và render component **bên trong `act()`**.
3. `act` đảm bảo rằng khi nó trả về, mọi cập nhật state và effect do render gây ra **đã được xử lý xong** và DOM đã phản ánh chúng. Không có `act`, React có thể xếp lịch công việc cho sau, và assertion của bạn sẽ nhìn thấy DOM cũ.
4. Sau mỗi test, RTL tự động unmount và dọn container (nếu runner có `afterEach` toàn cục).

**Cảnh báo `not wrapped in act(...)`** xuất hiện khi React thấy một cập nhật state xảy ra **ngoài** `act` trong môi trường test. Thường là một Promise (fetch giả, timer) resolve sau khi test đã khẳng định xong và không ai chờ nó. Cách sửa gần như luôn là `await` đúng chỗ (`await user.click`, `await screen.findBy...`), vì các hàm này của RTL và user-event đã tự bọc `act` bên trong.

**Ba biến thể query:**
- `getBy...`: tìm ngay, không thấy thì throw. Dùng khi phần tử chắc chắn đang có.
- `queryBy...`: không thấy thì trả `null`. Dùng để khẳng định phần tử **không** tồn tại.
- `findBy...`: là `getBy` bọc trong `waitFor`. `waitFor` chạy lại callback **mỗi khi DOM thay đổi** (nhờ `MutationObserver`) và theo chu kỳ (mặc định 50ms), cho tới khi callback không còn throw hoặc hết thời gian chờ (mặc định 1000ms). Bảng sau code minh họa một lần `findByText` chờ dữ liệu.

**Thứ tự ưu tiên query**: `getByRole` (kèm `name`) → `getByLabelText` → `getByPlaceholderText` → `getByText` → `getByDisplayValue` → `getByAltText`/`getByTitle` → cuối cùng mới `getByTestId`. `getByRole` tìm theo **accessibility tree**: role và tên truy cập (accessible name) tính từ label, nội dung, `aria-label`. Nếu không tìm được nút bằng role và tên, nhiều khả năng người dùng screen reader cũng không tìm được (xem [accessibility](#/frontend/middle/accessibility)).
:::
:::en
## 5. React Testing Library: how render, act and findBy work

React Testing Library (RTL) deliberately **doesn't give you** access to component state or instances. You only get the DOM, and you find elements the way users (and assistive technology) find them.

**What `render(<LoginForm />)` does:**
1. Creates a `<div>` container and appends it to (jsdom's) `document.body`.
2. Creates a React root on that container and renders the component **inside `act()`**.
3. `act` guarantees that when it returns, every state update and effect caused by the render **has been processed** and the DOM reflects them. Without `act`, React might schedule work for later, and your assertion would see a stale DOM.
4. After each test, RTL automatically unmounts and cleans up the container (when the runner has a global `afterEach`).

**The `not wrapped in act(...)` warning** appears when React sees a state update happen **outside** `act` in a test environment. It's usually a Promise (a mocked fetch, a timer) resolving after the test finished asserting, with nobody waiting for it. The fix is almost always to `await` in the right place (`await user.click`, `await screen.findBy...`), since those RTL and user-event functions already wrap `act` internally.

**Three query variants:**
- `getBy...`: finds immediately, throws if missing. Use when the element must be there.
- `queryBy...`: returns `null` if missing. Use to assert something does **not** exist.
- `findBy...`: a `getBy` wrapped in `waitFor`. `waitFor` re-runs the callback **whenever the DOM changes** (via a `MutationObserver`) and on an interval (50ms by default), until the callback stops throwing or the timeout (1000ms by default) is hit. The table after the code illustrates one `findByText` waiting for data.

**Query priority**: `getByRole` (with `name`) → `getByLabelText` → `getByPlaceholderText` → `getByText` → `getByDisplayValue` → `getByAltText`/`getByTitle` → and only then `getByTestId`. `getByRole` searches the **accessibility tree**: roles and accessible names computed from labels, content and `aria-label`. If you can't find a button by role and name, a screen reader user probably can't either (see [accessibility](#/frontend/middle/accessibility)).
:::

```tsx
// UserCard.test.tsx: one findByText, traced in the table below
it('renders the user name', async () => {
  render(<UserCard id="42" />)                          // t=0: shows a spinner
  expect(await screen.findByText('An Nguyen')).toBeInTheDocument()
})
```

| Thời điểm / Time | Chuyện gì xảy ra / What happens | Callback `getByText` |
|---|---|---|
| 0ms | `render` xong, DOM có spinner; `useEffect` gửi fetch (MSW) / render done, spinner; effect fires fetch | ❌ throw, thử lại sau / retry later |
| 50ms | Hết chu kỳ, thử lại / interval tick | ❌ |
| ~60ms | MSW trả response, `setState`, React cập nhật DOM / response, setState, DOM updated | |
| ~60ms | `MutationObserver` thấy DOM đổi → chạy lại ngay / sees the change, re-runs | ✅ trả phần tử, Promise resolve / returns element |
| 1000ms | (nếu không bao giờ xuất hiện: reject với DOM hiện tại trong thông báo lỗi / if it never appeared: rejects, printing the DOM) | |

:::vi
## 6. user-event: một cú click thật gồm những gì

Dùng `@testing-library/user-event` thay vì `fireEvent`. `fireEvent.click(button)` chỉ bắn **đúng một** sự kiện `click`. Người dùng thật không bao giờ tạo ra chỉ một sự kiện: một cú click gồm cả chuỗi, và code thật có thể phụ thuộc vào bất kỳ sự kiện nào trong đó (ví dụ dropdown mở ở `pointerdown`, input được focus trước khi click). user-event mô phỏng cả chuỗi và kiểm tra thêm những điều người dùng gặp phải:

1. Kiểm tra phần tử có thể tương tác: không `disabled`, không có `pointer-events: none` (user-event đọc style tính toán).
2. Bắn chuỗi sự kiện con trỏ theo thứ tự trong bảng dưới, chuyển focus đúng cách.
3. Với `user.type(input, 'ab')`: click để focus, rồi **với mỗi ký tự** bắn `keydown`, `keypress`, `beforeinput`, `input`, `keyup`, và cập nhật giá trị input cùng vị trí con trỏ.
4. Mọi thứ được bọc trong `act` và trả về Promise, nên phải `await`.

Vì `user.type` gõ từng ký tự, một controlled input có handler lọc ký tự hay format số tiền sẽ được test đúng như khi người dùng gõ, điều mà `fireEvent.change` với nguyên chuỗi không làm được.
:::
:::en
## 6. user-event: what a real click consists of

Use `@testing-library/user-event` instead of `fireEvent`. `fireEvent.click(button)` dispatches **exactly one** `click` event. Real users never produce just one event: a click is a whole sequence, and real code can depend on any event in it (a dropdown opening on `pointerdown`, an input getting focus before the click). user-event simulates the whole sequence and also checks what users run into:

1. Check the element is interactable: not `disabled`, no `pointer-events: none` (user-event reads computed style).
2. Dispatch the pointer events in the order shown in the table below, moving focus properly.
3. For `user.type(input, 'ab')`: click to focus, then **for each character** dispatch `keydown`, `keypress`, `beforeinput`, `input`, `keyup`, updating the input's value and caret position.
4. Everything is wrapped in `act` and returns a Promise, so you must `await` it.

Because `user.type` types character by character, a controlled input with a filtering handler or currency formatting gets tested exactly as when a user types, which `fireEvent.change` with the whole string can't do.
:::

| | `fireEvent.click(btn)` | `await user.click(btn)` |
|---|---|---|
| Kiểm tra disabled / `pointer-events` | ❌ | ✅ |
| `pointerdown`, `mousedown` | ❌ | ✅ |
| Chuyển focus / Focus moves | ❌ | ✅ |
| `pointerup`, `mouseup` | ❌ | ✅ |
| `click` | ✅ | ✅ |
| Bọc trong `act`, trả Promise / Wrapped in `act`, returns Promise | (đồng bộ / sync) | ✅ |

```tsx
// LoginForm.test.tsx (Vitest + React Testing Library + user-event)
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import { LoginForm } from './LoginForm'

describe('LoginForm', () => {
  it('submits email and password', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<LoginForm onSubmit={onSubmit} />)

    await user.type(screen.getByLabelText(/email/i), 'an@example.com')
    await user.type(screen.getByLabelText(/password/i), 'secret123')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(onSubmit).toHaveBeenCalledWith({ email: 'an@example.com', password: 'secret123' })
  })

  it('shows a validation error and does not submit when email is empty', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<LoginForm onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/email is required/i)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
```

:::vi
## 7. Mock: mock cái gì, ở tầng nào, và MSW chặn request ra sao

Quy tắc chung: **mock ở ranh giới hệ thống**, không mock code của chính mình. Ranh giới là những thứ chậm, không ổn định hoặc nằm ngoài tầm kiểm soát: network, thời gian, `Math.random`, API trình duyệt mà jsdom không có (`IntersectionObserver`, `matchMedia`).

**Mock network bằng MSW (Mock Service Worker)** thay vì mock `fetch` hay mock module `api.ts`. Cơ chế trong Node (khi chạy Vitest/Jest), theo sơ đồ dưới:

1. `server.listen()` cài **interceptor**: thay thế (patch) các điểm phát request của Node như `fetch` toàn cục và module `http`/`https`, để mọi request đi qua MSW trước khi ra mạng.
2. Component gọi `fetch('/api/users/42')` như bình thường. Code của bạn, client HTTP, interceptor của axios, React Query đều chạy thật.
3. Interceptor bắt request và duyệt danh sách **handler** theo thứ tự: handler thêm bằng `server.use` trong test đứng trước handler mặc định.
4. Handler đầu tiên khớp method và đường dẫn trả về một `Response` giả (`HttpResponse.json(...)`, status 500, hay trễ có chủ đích). Response đó được đưa lại cho code như response thật.
5. Không handler nào khớp: tuỳ `onUnhandledRequest`. Đặt `'error'` để test fail ngay thay vì âm thầm gọi ra mạng thật.
6. `server.resetHandlers()` sau mỗi test gỡ các handler tạm, tránh rò sang test khác.

Trong trình duyệt (Storybook, chạy app local), MSW dùng **Service Worker** để chặn request ở cùng điểm, nên cùng một bộ handler dùng được ở mọi nơi.

**Thời gian**: dùng fake timers (`vi.useFakeTimers()`) cho debounce, polling, đếm ngược. Fake timers thay `setTimeout`, `Date` bằng bản giả mà chỉ chạy khi bạn gọi `vi.advanceTimersByTime`. Vì user-event bên trong cũng dùng timer để chờ giữa các sự kiện, phải cấu hình `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`, nếu không nó sẽ chờ mãi.

**Snapshot test**: hữu ích cho output nhỏ và ổn định (một hàm format, một đoạn serialize). Với cây component lớn thì snapshot thường bị cập nhật mù quáng và không bảo vệ được gì. Inline snapshot nhỏ tốt hơn snapshot file khổng lồ.
:::
:::en
## 7. Mocking: what to mock, at which layer, and how MSW intercepts requests

General rule: **mock at the system boundary**, not your own code. Boundaries are things that are slow, unstable or outside your control: the network, time, `Math.random`, browser APIs jsdom lacks (`IntersectionObserver`, `matchMedia`).

**Mock the network with MSW (Mock Service Worker)** instead of mocking `fetch` or an `api.ts` module. The mechanism in Node (under Vitest/Jest), per the diagram below:

1. `server.listen()` installs **interceptors**: it patches Node's request-making points, such as the global `fetch` and the `http`/`https` modules, so every request goes through MSW before reaching the network.
2. The component calls `fetch('/api/users/42')` as usual. Your code, the HTTP client, axios interceptors and React Query all run for real.
3. The interceptor catches the request and walks the list of **handlers** in order: handlers added with `server.use` in a test come before the default ones.
4. The first handler matching the method and path returns a mocked `Response` (`HttpResponse.json(...)`, a 500, or a deliberate delay). That response is handed back to your code like a real one.
5. If no handler matches, `onUnhandledRequest` decides. Set it to `'error'` so the test fails loudly instead of silently hitting the real network.
6. `server.resetHandlers()` after each test removes temporary handlers so they don't leak into other tests.

In the browser (Storybook, running the app locally), MSW uses a **Service Worker** to intercept at the same point, so the same handlers work everywhere.

**Time**: use fake timers (`vi.useFakeTimers()`) for debounce, polling and countdowns. Fake timers replace `setTimeout` and `Date` with fakes that only advance when you call `vi.advanceTimersByTime`. Because user-event itself uses timers to wait between events, configure `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`, or it will wait forever.

**Snapshot tests**: useful for small, stable output (a formatter, a serializer). For large component trees, snapshots tend to get updated blindly and protect nothing. Small inline snapshots beat huge snapshot files.
:::

```mermaid
sequenceDiagram
    participant T as Test
    participant C as Component and React Query
    participant I as MSW interceptor
    participant H as Handlers
    T->>I: server.listen patches fetch and http
    T->>C: render UserCard
    C->>I: fetch of /api/users/42
    I->>H: find first matching handler
    H-->>I: HttpResponse.json with user
    I-->>C: mocked Response, real code path continues
    C-->>T: DOM shows An Nguyen
    T->>H: afterEach resetHandlers
```

```tsx
// test/server.ts: shared MSW setup
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

export const server = setupServer(
  http.get('/api/users/:id', ({ params }) =>
    HttpResponse.json({ id: params.id, name: 'An Nguyen' }),
  ),
)

// vitest.setup.ts
// beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
// afterEach(() => server.resetHandlers())
// afterAll(() => server.close())

// UserCard.test.tsx
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from './test/server'
import { UserCard } from './UserCard'

it('shows an error state when the API fails', async () => {
  // Override just for this test: checked before the default handler
  server.use(http.get('/api/users/:id', () => new HttpResponse(null, { status: 500 })))
  render(<UserCard id="42" />)
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i)
})
```

:::vi
## 8. E2E với Playwright: điều khiển trình duyệt thật

E2E chạy app thật trong trình duyệt thật (Chromium, Firefox, WebKit với Playwright). Nó bắt được những lỗi mà component test không thấy: routing, cookie, CORS, build production, CSS che mất nút.

**Kiến trúc.** Test của bạn chạy trong một process Node. Thư viện Playwright mở trình duyệt như một process riêng và điều khiển nó qua giao thức điều khiển của từng trình duyệt (với Chromium là Chrome DevTools Protocol; Firefox và WebKit dùng bản build được Playwright vá để có giao thức tương đương). Mỗi test nhận một **browser context** mới: giống một hồ sơ ẩn danh, có cookie, storage, cache riêng, tạo ra trong vài chục mili giây thay vì mở cả trình duyệt mới. Đó là cách Playwright vừa cô lập vừa nhanh. (Cypress chọn cách khác: chạy test **bên trong** trình duyệt, cùng vòng lặp với app.)

**Auto-waiting làm gì khi bạn gọi `locator.click()`.** Locator là một **mô tả lười** (lazy), không phải tham chiếu tới phần tử: mỗi lần thao tác, Playwright tìm lại phần tử từ đầu, nên không có lỗi "stale element" khi React render lại DOM. Sau đó nó chạy các **kiểm tra actionability** và lặp lại cho tới khi tất cả đều qua hoặc hết timeout, như sơ đồ dưới:
1. Locator khớp đúng **một** phần tử, và phần tử đó gắn trong DOM.
2. **Visible:** có kích thước khác 0, không bị `visibility: hidden`.
3. **Stable:** không đang chạy animation (vị trí giữ nguyên qua các khung hình liên tiếp).
4. **Receives events:** điểm sẽ click không bị phần tử khác che (ví dụ overlay đang mờ dần).
5. **Enabled:** không `disabled`.
6. Cuộn phần tử vào tầm nhìn, rồi gửi sự kiện chuột **thật** qua trình duyệt ở toạ độ đó.

Vì chờ theo điều kiện thay vì theo thời gian, bạn không cần `sleep`. **Web-first assertions** (`await expect(locator).toHaveText(...)`) áp dụng cùng ý tưởng: tự retry cho tới khi đúng hoặc hết timeout.

**Các điểm khác giúp test ổn định:** locator theo role (`page.getByRole('button', { name: 'Checkout' })`); lưu trạng thái đăng nhập (`storageState`) một lần trong setup project để không đăng nhập lại ở mọi test; **trace viewer** để xem lại từng bước, DOM snapshot, network, console khi test fail trên CI.

**Chiến lược dữ liệu**: E2E chỉ ổn định khi dữ liệu có thể dự đoán. Mỗi test tự tạo dữ liệu nó cần (qua API hoặc seed), không phụ thuộc vào test khác chạy trước, và không dùng chung tài khoản đang bị test khác sửa. **Giữ E2E ít và quan trọng**: chọn vài luồng mang lại doanh thu hoặc rủi ro cao. Kiểm thử hợp đồng giữa frontend và backend xem [test fullstack](#/fullstack/middle/fullstack-testing).
:::
:::en
## 8. E2E with Playwright: driving real browsers

E2E runs the real app in real browsers (Chromium, Firefox and WebKit with Playwright). It catches what component tests can't see: routing, cookies, CORS, the production build, CSS covering a button.

**Architecture.** Your tests run in a Node process. The Playwright library launches the browser as a separate process and drives it through each browser's automation protocol (for Chromium, the Chrome DevTools Protocol; Firefox and WebKit use builds patched by Playwright to expose an equivalent protocol). Each test gets a fresh **browser context**: like an incognito profile with its own cookies, storage and cache, created in tens of milliseconds instead of launching a new browser. That's how Playwright is both isolated and fast. (Cypress takes a different approach: it runs tests **inside** the browser, in the same loop as the app.)

**What auto-waiting does when you call `locator.click()`.** A locator is a **lazy description**, not a reference to an element: on every action Playwright resolves the element afresh, so there are no "stale element" errors when React re-renders the DOM. It then runs **actionability checks** and repeats them until all pass or the timeout hits, as the diagram below shows:
1. The locator matches exactly **one** element, attached to the DOM.
2. **Visible:** non-zero size, not `visibility: hidden`.
3. **Stable:** not animating (its position holds across consecutive frames).
4. **Receives events:** the click point isn't covered by another element (e.g. an overlay still fading out).
5. **Enabled:** not `disabled`.
6. Scroll the element into view, then send **real** mouse events through the browser at those coordinates.

Because it waits on conditions rather than time, you don't need `sleep`. **Web-first assertions** (`await expect(locator).toHaveText(...)`) apply the same idea: retry until they pass or time out.

**Other things that keep tests stable:** role-based locators (`page.getByRole('button', { name: 'Checkout' })`); saving the logged-in state (`storageState`) once in a setup project so tests don't log in every time; the **trace viewer** to replay every step, DOM snapshots, network and console when a test fails on CI.

**Data strategy**: E2E is only stable when data is predictable. Each test creates the data it needs (via API or seeding), doesn't depend on another test running first, and doesn't share an account other tests are modifying. **Keep E2E few and important**: pick the handful of journeys that carry revenue or high risk. For contract testing between frontend and backend, see [fullstack testing](#/fullstack/middle/fullstack-testing).
:::

```mermaid
flowchart TD
    A["locator.click called"] --> B["Resolve locator afresh in the page"]
    B --> C{"Exactly one attached element?"}
    C -- "No" --> R["Wait and retry until timeout"]
    C -- "Yes" --> D{"Visible and stable?"}
    D -- "No" --> R
    D -- "Yes" --> E{"Receives events, not covered?"}
    E -- "No" --> R
    E -- "Yes" --> F{"Enabled?"}
    F -- "No" --> R
    F -- "Yes" --> G["Scroll into view, send real mouse events"]
    R --> B
```

```ts
// checkout.spec.ts (Playwright)
import { test, expect } from '@playwright/test'

test.use({ storageState: 'playwright/.auth/user.json' }) // logged in once in a setup project

test('user can buy a product', async ({ page }) => {
  await page.goto('/products/keyboard')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.getByRole('link', { name: /cart \(1\)/i }).click()

  await page.getByRole('button', { name: 'Checkout' }).click()
  await page.getByLabel('Card number').fill('4242424242424242')
  await page.getByRole('button', { name: 'Pay' }).click()

  // Retries until the text appears or the timeout is hit: no manual sleep
  await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
})
```

:::vi
## 9. Test flaky, coverage và thực tế khi làm dự án

**Test flaky** tệ hơn không có test, vì nó dạy team phớt lờ màu đỏ. Gần như mọi test flaky đều quy về một điều: test **giả định một thứ tự hoặc thời điểm** mà hệ thống không đảm bảo. Nguyên nhân hay gặp:

- Chờ bằng thời gian cố định (`waitForTimeout(2000)`) thay vì chờ điều kiện: trên máy CI chậm hơn, 2 giây không đủ.
- Assertion không tự retry (đọc `textContent` một lần rồi so sánh) trong khi UI còn đang cập nhật.
- Test phụ thuộc thứ tự chạy, dùng chung state (store toàn cục, database, localStorage không được dọn). Khi runner chạy song song hay xáo thứ tự, test vỡ.
- Phụ thuộc thời gian thật, múi giờ, locale của máy CI (ví dụ format ngày khác giữa máy dev và CI).
- Animation chưa xong, dữ liệu ngẫu nhiên, request chưa trả về.

Cách xử lý: tái hiện bằng cách chạy lặp nhiều lần (`--repeat-each` trong Playwright), xem trace, sửa nguyên nhân gốc. Retry tự động trên CI chỉ là băng dán tạm; hãy theo dõi test nào phải retry.

**Coverage**: được đo bằng cách gắn bộ đếm vào code (instrumentation, hoặc dùng coverage sẵn có của V8) để ghi lại dòng và nhánh nào đã chạy. Nó hữu ích để tìm **vùng chưa được test**, nhưng là mục tiêu tồi: dòng code được chạy không có nghĩa là hành vi được khẳng định. Một test render component mà không có `expect` nào vẫn tăng coverage. Đặt ngưỡng tối thiểu hợp lý và review chất lượng test trong code review.

**Viết code dễ test**: tách logic thuần (tính toán, chuyển đổi dữ liệu) ra khỏi component để unit test; component nhận dữ liệu qua props hoặc hook rõ ràng; tránh singleton toàn cục khó reset; truyền thời gian và id ngẫu nhiên qua tham số khi cần kiểm soát.
:::
:::en
## 9. Flaky tests, coverage and real-project practice

A **flaky test** is worse than no test, because it trains the team to ignore red. Almost every flaky test boils down to one thing: the test **assumes an order or timing** the system doesn't guarantee. Common causes:

- Waiting a fixed time (`waitForTimeout(2000)`) instead of waiting for a condition: on a slower CI machine, 2 seconds isn't enough.
- Assertions that don't retry (read `textContent` once and compare) while the UI is still updating.
- Order-dependent tests sharing state (a global store, a database, localStorage that isn't cleared). When the runner parallelizes or shuffles, they break.
- Depending on real time, time zone or the CI machine's locale (e.g. dates formatted differently on dev and CI machines).
- Unfinished animations, random data, requests that haven't returned yet.

How to handle it: reproduce by running it many times (`--repeat-each` in Playwright), inspect the trace, fix the root cause. Automatic retries on CI are a temporary bandage; track which tests needed a retry.

**Coverage** is measured by adding counters to the code (instrumentation, or V8's built-in coverage) to record which lines and branches ran. It's useful for finding **untested areas**, but a poor target: a line being executed doesn't mean its behaviour was asserted. A test that renders a component with no `expect` at all still raises coverage. Set a reasonable floor and review test quality during code review.

**Write testable code**: pull pure logic (calculations, data transformations) out of components so it can be unit tested; give components data through props or clear hooks; avoid global singletons that are hard to reset; pass time and random ids in as parameters when you need to control them.
:::

:::vi
## 10. Lỗi hay gặp

- Query bằng class CSS hoặc cấu trúc DOM (`container.querySelector('.btn-primary')`): đổi style là vỡ test.
- Kiểm tra state nội bộ hoặc việc hàm con được gọi, thay vì kiểm tra thứ người dùng nhìn thấy.
- Dùng `getBy` cho phần tử xuất hiện bất đồng bộ (phải dùng `findBy`), hoặc `getBy` để khẳng định không tồn tại (phải dùng `queryBy`).
- Quên `await` các lệnh của user-event hay `findBy`: test kết thúc trước khi assertion chạy, gây cảnh báo `act` và pass sai.
- Tin rằng test jsdom đảm bảo layout đúng: jsdom không tính layout.
- Mock module API của chính mình, khiến test không bao giờ chạy qua phần xử lý lỗi thật.
- Đặt code chuẩn bị dữ liệu trực tiếp trong thân `describe` thay vì trong `beforeEach`: nó chạy ở pha thu thập, một lần duy nhất.
- Viết E2E cho mọi thứ, bộ test chạy 40 phút và không ai muốn chạy.
- Không dọn state giữa các test (store, mock, MSW handler bị override).
:::
:::en
## 10. Common mistakes

- Querying by CSS class or DOM structure (`container.querySelector('.btn-primary')`): a style change breaks the test.
- Asserting internal state or that a child function was called, instead of what the user sees.
- Using `getBy` for elements that appear asynchronously (use `findBy`), or `getBy` to assert absence (use `queryBy`).
- Forgetting to `await` user-event calls or `findBy`: the test ends before the assertion runs, causing `act` warnings and false passes.
- Believing a jsdom test guarantees correct layout: jsdom doesn't compute layout.
- Mocking your own API module, so tests never exercise the real error handling.
- Putting data setup directly in a `describe` body instead of `beforeEach`: it runs once, in the collect phase.
- Writing E2E for everything until the suite takes 40 minutes and nobody wants to run it.
- Not resetting state between tests (stores, mocks, overridden MSW handlers).
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Unit, integration và E2E test khác nhau thế nào? Bạn phân bổ ra sao? / How do unit, integration and E2E tests differ, and how do you balance them?</summary>

:::vi
Unit test kiểm tra một đơn vị nhỏ cô lập như hàm thuần hay reducer, chạy trong Node rất nhanh. Integration hay component test render component thật vào DOM giả lập như jsdom, hoặc trình duyệt thật ở browser mode, và tương tác như người dùng, kiểm tra các phần ghép lại với nhau. E2E chạy toàn bộ app trong trình duyệt thật do Playwright điều khiển, cho độ tự tin cao nhất nhưng chậm và dễ flaky. Với frontend, em dồn phần lớn vào component/integration test vì bug UI hay nằm ở chỗ ghép nối; unit test cho logic tính toán phức tạp; và một số ít E2E cho luồng quan trọng như đăng nhập, thanh toán, cũng là chỗ bắt được lỗi layout mà jsdom không thấy. Cộng thêm TypeScript và ESLint làm lớp static rẻ nhất.
:::
:::en
Unit tests check a small isolated unit like a pure function or reducer and run very fast in Node. Integration or component tests render real components into a simulated DOM like jsdom, or a real browser in browser mode, and interact like a user, checking that pieces work together. E2E tests run the whole app in a real browser driven by Playwright, giving the most confidence but being slow and prone to flakiness. For frontend I put most effort into component/integration tests because UI bugs tend to live at the seams; unit tests for complex logic; and a few E2E tests for critical flows like login and checkout, which is also where layout bugs jsdom can't see get caught. TypeScript and ESLint sit underneath as the cheapest static layer.
:::

</details>

<details>
<summary>Q2. Vì sao React Testing Library khuyên không test implementation details? / Why does React Testing Library discourage testing implementation details?</summary>

:::vi
Vì test gắn với chi tiết triển khai sẽ fail khi refactor dù hành vi không đổi (false negative), và có thể pass dù tính năng hỏng (false positive), ví dụ state đúng nhưng nút bị ẩn. Người dùng chỉ thấy DOM, nên RTL buộc mình tìm phần tử theo role, label, text như người dùng, qua accessibility tree. Nhờ vậy em có thể đổi từ class component sang hook, đổi thư viện state, mà test vẫn xanh nếu tính năng còn đúng. Thêm nữa, ưu tiên `getByRole` còn giúp phát hiện lỗi accessibility.
:::
:::en
Because tests tied to implementation details fail on refactors that don't change behaviour (false negatives) and can pass when the feature is broken (false positives), for example the state is right but the button is hidden. Users only see the DOM, so RTL makes you find elements by role, label and text like a user, via the accessibility tree. That means I can switch from classes to hooks or change state libraries and the tests stay green as long as the feature works. Preferring `getByRole` also surfaces accessibility problems.
:::

</details>

<details>
<summary>Q3. Bạn mock API trong test thế nào, và MSW hoạt động ra sao? / How do you mock APIs in tests, and how does MSW work?</summary>

:::vi
Em dùng MSW. Trong Node, `server.listen()` cài interceptor thay thế `fetch` toàn cục và module `http`, nên request của code thật đi qua MSW; MSW duyệt các handler theo thứ tự, handler đầu tiên khớp method và đường dẫn trả về một Response giả. Như vậy code thật vẫn chạy hết: client HTTP, interceptor, React Query, xử lý lỗi. Em định nghĩa handler mặc định trả dữ liệu thành công, trong từng test dùng `server.use` để thêm handler lỗi 500 hay dữ liệu rỗng đứng trước handler mặc định, bật `onUnhandledRequest: 'error'` để request chưa có handler fail ngay, và `resetHandlers` sau mỗi test. Trong trình duyệt MSW dùng Service Worker, nên cùng handler dùng được cho Storybook và chạy local.
:::
:::en
I use MSW. In Node, `server.listen()` installs interceptors that patch the global `fetch` and the `http` module, so the real code's requests go through MSW; it walks the handlers in order, and the first one matching the method and path returns a mocked Response. That way the real code still runs: the HTTP client, interceptors, React Query, error handling. I define default success handlers, use `server.use` in individual tests to add a 500 or empty-data handler ahead of the defaults, set `onUnhandledRequest: 'error'` so unhandled requests fail loudly, and `resetHandlers` after each test. In the browser MSW uses a Service Worker, so the same handlers work in Storybook and local development.
:::

</details>

<details>
<summary>Q4. `fireEvent` và `user-event` khác nhau thế nào? / How does `fireEvent` differ from `user-event`?</summary>

:::vi
`fireEvent.click` bắn đúng một sự kiện `click`, không kiểm tra gì. `user.click` mô phỏng cả chuỗi mà người dùng thật tạo ra: kiểm tra phần tử không disabled và không có `pointer-events: none`, bắn `pointerdown`, `mousedown`, chuyển focus, `pointerup`, `mouseup`, rồi `click`, tất cả bọc trong `act` và trả về Promise. `user.type` gõ từng ký tự với `keydown`, `beforeinput`, `input`, `keyup` cho mỗi phím. Vì code thật có thể phụ thuộc vào bất kỳ sự kiện nào trong chuỗi, như dropdown mở ở `pointerdown` hay input lọc từng ký tự, user-event cho kết quả gần người dùng thật hơn. Nhớ `await` các lệnh của nó.
:::
:::en
`fireEvent.click` dispatches exactly one `click` event and checks nothing. `user.click` simulates the whole sequence a real user produces: it checks the element isn't disabled and has no `pointer-events: none`, dispatches `pointerdown`, `mousedown`, moves focus, `pointerup`, `mouseup`, then `click`, all wrapped in `act` and returning a Promise. `user.type` types character by character with `keydown`, `beforeinput`, `input`, `keyup` per key. Since real code can depend on any event in the sequence, like a dropdown opening on `pointerdown` or an input filtering each character, user-event is much closer to a real user. Remember to `await` its calls.
:::

</details>

<details>
<summary>Q5. Một E2E test lúc pass lúc fail trên CI. Bạn xử lý thế nào? / An E2E test passes and fails intermittently on CI. How do you handle it?</summary>

:::vi
Đầu tiên em tái hiện bằng cách chạy lặp test đó nhiều lần, ở chế độ giống CI, và mở trace của lần fail để xem bước nào lỗi, DOM và network lúc đó ra sao. Gốc rễ thường là test giả định một thứ tự hay thời điểm mà hệ thống không đảm bảo, nên em kiểm tra: chờ bằng thời gian cố định thay vì chờ điều kiện, assertion không tự retry, dữ liệu dùng chung với test khác, phụ thuộc thứ tự, múi giờ hay locale, animation chưa xong hay overlay còn che nút. Em sửa nguyên nhân gốc, ví dụ dùng web-first assertion và locator để Playwright auto-wait, cho mỗi test tự tạo dữ liệu riêng. Trong lúc sửa có thể tạm quarantine test đó, nhưng không để retry tự động che giấu vấn đề lâu dài.
:::
:::en
First I reproduce it by running that test repeatedly in a CI-like setup, and open the trace of a failing run to see which step failed and what the DOM and network looked like. The root cause is usually the test assuming an order or timing the system doesn't guarantee, so I check: fixed-time waits instead of condition waits, assertions that don't retry, data shared with other tests, order dependence, time zone or locale, unfinished animations or an overlay still covering the button. I fix the root cause, for example using web-first assertions and locators so Playwright auto-waits, and having each test create its own data. While fixing, I might quarantine the test, but I don't let automatic retries hide the problem long-term.
:::

</details>

<details>
<summary>Q6. Test này có vấn đề gì? / What's wrong with this test?</summary>

```tsx
it('loads users', async () => {
  render(<UserList />)
  expect(screen.getByText('An Nguyen')).toBeInTheDocument()
})
```

:::vi
Danh sách được tải bất đồng bộ: lúc `getByText` chạy, effect mới gửi request và DOM chỉ có trạng thái loading, nên nó throw ngay. Cần `expect(await screen.findByText('An Nguyen')).toBeInTheDocument()`, vì `findBy` bọc trong `waitFor`, chạy lại mỗi khi DOM đổi cho tới khi tìm thấy hoặc hết timeout. Ngoài ra cần đảm bảo request được mock bằng MSW với `onUnhandledRequest: 'error'`, nếu không test phụ thuộc vào network thật. Nên viết thêm test cho trạng thái loading và lỗi.
:::
:::en
The list loads asynchronously: when `getByText` runs, the effect has only just sent the request and the DOM shows the loading state, so it throws immediately. Use `expect(await screen.findByText('An Nguyen')).toBeInTheDocument()`, since `findBy` is wrapped in `waitFor`, re-running whenever the DOM changes until it finds the element or times out. The request also needs mocking with MSW and `onUnhandledRequest: 'error'`, otherwise the test depends on the real network. Tests for the loading and error states would be good additions.
:::

</details>

:::vi
## 12. Tóm tắt

- Test để tự tin khi thay đổi code; test hành vi người dùng thấy, không test chi tiết triển khai.
- Test runner: tìm file, worker với module registry riêng, hoisting `vi.mock`, pha thu thập rồi pha chạy với hook.
- jsdom hiện thực DOM bằng JS trong Node nhưng không có layout; thứ phụ thuộc hình học cần trình duyệt thật.
- RTL: `render` trong `act`, `findBy` là `waitFor` chạy lại khi DOM đổi; ưu tiên `getByRole`; user-event mô phỏng cả chuỗi sự kiện.
- Mock ở ranh giới hệ thống; MSW patch `fetch`/`http` (Node) hoặc dùng Service Worker (trình duyệt) để code thật vẫn chạy.
- Playwright điều khiển trình duyệt qua giao thức tự động hoá, mỗi test một browser context, locator lười và auto-wait theo kiểm tra actionability.
- Test flaky đến từ giả định thứ tự hoặc thời điểm; sửa nguyên nhân gốc. Coverage là công cụ tìm lỗ hổng, không phải mục tiêu.
:::
:::en
## 12. Summary

- Tests exist for confidence when changing code; test what the user sees, not implementation details.
- Test runner: find files, workers with per-file module registries, `vi.mock` hoisting, a collect phase then a run phase with hooks.
- jsdom implements the DOM in JS in Node but has no layout; anything geometry-dependent needs a real browser.
- RTL: `render` inside `act`, `findBy` is a `waitFor` re-running on DOM changes; prefer `getByRole`; user-event simulates the full event sequence.
- Mock at system boundaries; MSW patches `fetch`/`http` (Node) or uses a Service Worker (browser) so real code still runs.
- Playwright drives browsers over automation protocols, one browser context per test, with lazy locators and auto-waiting via actionability checks.
- Flaky tests come from assumed order or timing; fix the root cause. Coverage finds gaps; it isn't a goal.
:::
