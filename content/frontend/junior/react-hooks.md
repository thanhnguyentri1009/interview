---
title_vi: "React hooks chuyên sâu: useEffect, useRef, custom hook"
title_en: "React hooks in depth: useEffect, useRef, custom hooks"
summary_vi: Hooks thực sự được lưu ở đâu, vì sao phải gọi đúng thứ tự, effect chạy vào lúc nào so với render, commit và paint, React so sánh dependency ra sao, vì sao có stale closure và race condition, useRef khác state ở tầng lưu trữ thế nào, và cách tách logic thành custom hook.
summary_en: Where hooks are actually stored, why call order matters, when effects run relative to render, commit and paint, how React compares dependencies, why stale closures and race conditions happen, how useRef differs from state at the storage level, and how to extract logic into custom hooks.
tags: react, hooks, useeffect, interview
---

:::vi
## 1. Vấn đề: render phải thuần, nhưng app cần side effect

Ở bài [React cơ bản](#/frontend/junior/react-basics), ta biết component phải là hàm thuần: nhận props và state, trả về JSX, không làm gì khác. Nhưng ứng dụng thật cần làm những việc "ngoài lề" (**side effect**): gọi API, đăng ký sự kiện `window`, mở WebSocket, đặt timer, đổi `document.title`, khởi tạo một thư viện bản đồ hay biểu đồ không viết bằng React.

Vì sao không làm những việc đó ngay trong thân hàm component? Vì **React gọi hàm component khi nào và bao nhiêu lần là việc của React**, không phải của bạn:

- Một lần cập nhật state có thể khiến component render lại nhiều lần trước khi kết quả được đưa lên màn hình.
- Với concurrent rendering (từ React 18), React có thể bắt đầu render, bỏ dở giữa chừng vì có việc gấp hơn, rồi render lại từ đầu. Lần render bị bỏ dở không bao giờ được commit.
- Strict Mode ở môi trường dev cố ý gọi hàm component hai lần để phát hiện code không thuần.

Nếu bạn mở WebSocket trong thân hàm, mỗi lần render là một kết nối mới, kể cả các lần render bị bỏ. `useEffect` giải quyết bằng cách tách side effect ra khỏi render: bạn **khai báo** effect trong lúc render, nhưng React chỉ **chạy** nó sau khi kết quả render đã được commit lên DOM, và gọi hàm dọn dẹp khi effect không còn cần nữa.

Cách hiểu đúng theo tài liệu React hiện tại: **effect dùng để đồng bộ component với một hệ thống bên ngoài React**. Nếu không có hệ thống bên ngoài nào liên quan, rất có thể bạn không cần effect.
:::
:::en
## 1. The problem: render must be pure, but apps need side effects

From [React basics](#/frontend/junior/react-basics) we know components must be pure: take props and state, return JSX, do nothing else. But real apps need **side effects**: calling APIs, subscribing to `window` events, opening a WebSocket, setting timers, updating `document.title`, initializing a map or chart library that isn't written in React.

Why not do those things directly in the component body? Because **when and how often React calls your component function is React's business**, not yours:

- One state update can cause a component to render several times before anything reaches the screen.
- With concurrent rendering (since React 18), React may start a render, abandon it halfway because something more urgent came in, and render again from scratch. The abandoned render is never committed.
- Strict Mode in development deliberately calls component functions twice to catch impure code.

If you open a WebSocket in the component body, every render opens a new connection, including the abandoned ones. `useEffect` solves this by separating side effects from rendering: you **declare** the effect during render, but React only **runs** it after the render result has been committed to the DOM, and calls the cleanup when the effect is no longer needed.

The right mental model, per the current React docs: **effects synchronize a component with a system outside React**. If no external system is involved, you very likely don't need an effect.
:::

:::vi
## 2. Hooks được lưu ở đâu: danh sách liên kết trên fiber

Để hiểu mọi quy tắc của hooks, trước hết phải biết `useState` "nhớ" giá trị bằng cách nào, khi hàm component chạy lại từ đầu và mọi biến cục bộ bị tạo mới.

Câu trả lời: giá trị không nằm trong hàm. Mỗi component instance trên cây có một object nội bộ gọi là **fiber** (xem [React bên trong](#/frontend/middle/react-internals)). Fiber có trường `memoizedState` trỏ tới một **danh sách liên kết các hook**, mỗi phần tử ứng với một lần gọi hook trong component. Từng bước khi React render một component:

1. React đặt một biến toàn cục "fiber đang render" trỏ tới fiber của component, và một con trỏ "hook hiện tại" trỏ về đầu danh sách.
2. React gọi hàm component của bạn.
3. Mỗi lần bạn gọi một hook (`useState`, `useRef`, `useEffect`...), React lấy **phần tử kế tiếp** trong danh sách và dịch con trỏ thêm một bước. Ở lần mount, danh sách chưa có gì nên React tạo phần tử mới và nối vào cuối.
4. `useState` đọc state đã lưu trong phần tử đó (sau khi áp dụng các update đang chờ) và trả về cho bạn. `useRef` trả về đúng object đã lưu. `useEffect` ghi lại hàm setup và mảng deps của lần render này vào phần tử đó.
5. Hàm component return, React reset con trỏ.

Điểm mấu chốt: **React không biết tên biến của bạn**. Nó chỉ biết "hook thứ nhất, hook thứ hai, hook thứ ba". Việc ghép đúng state với đúng biến hoàn toàn dựa vào **thứ tự gọi**. Đó là lý do có **quy tắc của hooks**: chỉ gọi hook ở cấp cao nhất của component hoặc custom hook, không gọi trong `if`, vòng lặp, hay sau một `return` sớm.

Xem điều gì xảy ra nếu vi phạm. Giả sử component gọi `useState(name)`, rồi `if (isAdmin) useState(role)`, rồi `useEffect(...)`:

| | Lần render 1 (isAdmin = true) | Lần render 2 (isAdmin = false) |
|---|---|---|
| Lời gọi thứ 1 | `useState(name)` → slot 1 | `useState(name)` → slot 1 ✅ |
| Lời gọi thứ 2 | `useState(role)` → slot 2 | `useEffect` → đọc slot 2, nhưng slot 2 là state `role` ❌ |
| Lời gọi thứ 3 | `useEffect` → slot 3 | không ai đọc slot 3 |

Ở lần render 2, `useEffect` nhận nhầm dữ liệu của `useState`. React phát hiện số lượng và loại hook thay đổi giữa các lần render và báo lỗi, nhưng nguyên nhân gốc là thứ tự. Sơ đồ dưới đây minh họa danh sách hook gắn với fiber và chỗ bị lệch.
:::
:::en
## 2. Where hooks live: a linked list on the fiber

To understand every rule of hooks, you first need to know how `useState` "remembers" a value when the component function re-runs from the top and every local variable is recreated.

The answer: the value doesn't live in the function. Every component instance in the tree has an internal object called a **fiber** (see [React internals](#/frontend/middle/react-internals)). The fiber has a `memoizedState` field pointing to a **linked list of hooks**, one node per hook call in the component. Step by step, when React renders a component:

1. React sets a global "currently rendering fiber" to the component's fiber, and a "current hook" pointer to the head of its list.
2. React calls your component function.
3. Each time you call a hook (`useState`, `useRef`, `useEffect`...), React takes **the next node** in the list and advances the pointer by one. On mount the list is empty, so React creates a new node and appends it.
4. `useState` reads the state stored in that node (after applying pending updates) and returns it. `useRef` returns the exact object stored there. `useEffect` records this render's setup function and deps array in that node.
5. The component returns, and React resets the pointer.

The key point: **React doesn't know your variable names**. It only knows "first hook, second hook, third hook". Matching the right state to the right variable relies entirely on **call order**. That's why the **rules of hooks** exist: only call hooks at the top level of a component or custom hook, never inside `if`, loops, or after an early `return`.

See what happens when you break it. Suppose a component calls `useState(name)`, then `if (isAdmin) useState(role)`, then `useEffect(...)`:

| | Render 1 (isAdmin = true) | Render 2 (isAdmin = false) |
|---|---|---|
| Call 1 | `useState(name)` → slot 1 | `useState(name)` → slot 1 ✅ |
| Call 2 | `useState(role)` → slot 2 | `useEffect` → reads slot 2, but slot 2 holds the `role` state ❌ |
| Call 3 | `useEffect` → slot 3 | nobody reads slot 3 |

In render 2, `useEffect` receives `useState`'s data. React detects that the number or kind of hooks changed between renders and throws, but the root cause is order. The diagram below shows the hook list attached to the fiber and where it goes out of sync.
:::

```mermaid
flowchart LR
    subgraph R1["Render 1: isAdmin true"]
        F1["Fiber.memoizedState"] --> A1["slot 1: state name"]
        A1 --> B1["slot 2: state role"]
        B1 --> C1["slot 3: effect"]
    end
    subgraph R2["Render 2: isAdmin false"]
        F2["call 1: useState"] --> A2["reads slot 1 OK"]
        G2["call 2: useEffect"] --> B2["reads slot 2 = state role, mismatch"]
        H2["slot 3 never read"]
    end
    R1 --> R2
```

:::vi
## 3. Render, commit, paint: effect chạy vào lúc nào

Một lần cập nhật giao diện trong React đi qua ba giai đoạn tách biệt. Hiểu chúng là hiểu được khi nào effect chạy, và vì sao có hai loại effect.

1. **Render phase**: React gọi các hàm component bị ảnh hưởng, tính ra cây React element mới và so sánh với cây cũ để biết DOM cần đổi gì. Giai đoạn này **thuần**: không chạm DOM, có thể bị ngắt và làm lại. Trong lúc render, `useEffect` chỉ **ghi nhận** effect và deps vào hook, chưa chạy gì cả.
2. **Commit phase**: React áp dụng các thay đổi lên DOM thật, một mạch, không bị ngắt. Ngay sau khi DOM đổi xong, React gắn `ref.current` cho các phần tử mới, rồi chạy **cleanup và setup của `useLayoutEffect`**, đồng bộ. Lúc này DOM đã mới nhưng trình duyệt **chưa vẽ** (vì luồng chính vẫn đang bận chạy code của React, xem [event loop](#/frontend/junior/event-loop)).
3. **Trình duyệt paint**: commit kết thúc, luồng chính rảnh, trình duyệt tính layout và vẽ khung hình mới. Người dùng thấy giao diện mới.
4. **Passive effects (`useEffect`)**: React lên lịch chạy cleanup và setup của `useEffect` **sau** đó, thường là sau khi trình duyệt đã vẽ. Vì vậy effect chậm (gọi API, đăng ký listener) không làm khung hình bị trễ.

Hai chi tiết đáng nhớ về thứ tự:

- Trong một lần commit, React chạy **tất cả cleanup trước**, rồi mới chạy **tất cả setup**. Effect của con chạy trước effect của cha (từ trong ra ngoài), vì con được commit xong trước.
- "Sau khi vẽ" là hành vi thông thường, không phải đảm bảo tuyệt đối. Từ React 18, nếu cập nhật đến từ một sự kiện rời rạc như click hay gõ phím, React có thể chạy `useEffect` đồng bộ trước khi trình duyệt vẽ. Và React luôn chạy hết effect đang chờ trước khi bắt đầu lần render kế tiếp. Vì vậy đừng viết code phụ thuộc vào việc "effect chắc chắn chạy sau paint"; nếu cần chạy trước paint, dùng `useLayoutEffect`.

Sơ đồ dưới cho thấy dòng thời gian của một lần cập nhật.
:::
:::en
## 3. Render, commit, paint: when effects actually run

A UI update in React goes through three separate stages. Understanding them tells you when effects run, and why there are two kinds of effect.

1. **Render phase**: React calls the affected component functions, computes a new React element tree and diffs it against the old one to work out which DOM changes are needed. This stage is **pure**: no DOM access, and it can be interrupted and redone. During render, `useEffect` only **records** the effect and deps in the hook; nothing runs yet.
2. **Commit phase**: React applies the changes to the real DOM, in one uninterrupted pass. Right after the DOM is updated, React attaches `ref.current` for new elements, then runs **`useLayoutEffect` cleanups and setups**, synchronously. At this point the DOM is new but the browser **hasn't painted** (the main thread is still busy running React's code; see [the event loop](#/frontend/junior/event-loop)).
3. **Browser paint**: the commit ends, the main thread frees up, the browser computes layout and paints a new frame. The user sees the new UI.
4. **Passive effects (`useEffect`)**: React schedules `useEffect` cleanups and setups to run **afterwards**, usually after the browser has painted. So slow effects (API calls, subscriptions) don't delay the frame.

Two ordering details worth remembering:

- Within one commit, React runs **all cleanups first**, then **all setups**. Child effects run before parent effects (inside out), because children finish committing first.
- "After paint" is the usual behavior, not an absolute guarantee. Since React 18, if the update came from a discrete event such as a click or key press, React may flush `useEffect` synchronously before the browser paints. And React always flushes pending effects before starting the next render. So don't write code that depends on "the effect definitely runs after paint"; if you need to run before paint, use `useLayoutEffect`.

The diagram below shows the timeline of one update.
:::

```mermaid
flowchart TD
    A["setState called"] --> B["Render phase: call components, diff trees (pure, interruptible)"]
    B --> C["Commit phase: apply DOM mutations"]
    C --> D["Attach refs"]
    D --> E["useLayoutEffect: cleanups, then setups (sync, before paint)"]
    E --> F["Browser: layout and paint, user sees new UI"]
    F --> G["useEffect: cleanups, then setups (usually after paint)"]
    G --> H["Idle until the next update"]
```

:::vi
## 4. Dependency array: React so sánh thế nào

`useEffect(setup, deps?)` có ba dạng:

- **Không truyền deps:** chạy sau **mọi** lần commit.
- **`[]`:** chỉ chạy sau lần commit đầu (mount), cleanup khi unmount.
- **`[a, b]`:** chạy sau lần đầu và mỗi khi có ít nhất một phần tử đổi.

Cơ chế bên dưới, mỗi lần render:

1. Khi gặp `useEffect(setup, deps)`, React lấy hook tương ứng và đọc mảng deps **của lần render trước** đã lưu ở đó.
2. React so sánh từng cặp phần tử theo vị trí bằng `Object.is(prev[i], next[i])`. Đây là so sánh **nông**: số và chuỗi so theo giá trị, còn object, mảng, hàm so theo **tham chiếu** (có phải cùng một object trong bộ nhớ không).
3. Nếu mọi cặp bằng nhau: React đánh dấu effect là "không cần chạy". Hook vẫn lưu hàm setup mới nhưng nó sẽ không được gọi.
4. Nếu có cặp khác: React đánh dấu effect "cần chạy". Đến lúc commit xong, React gọi cleanup của lần trước (nếu có), rồi gọi setup mới, và lưu hàm cleanup mới mà setup trả về.

Vì so sánh theo tham chiếu, một object tạo mới trong mỗi lần render **luôn khác**, dù nội dung giống hệt:

| Render | `options` được tạo | `Object.is(prev, next)` | Effect chạy lại? |
|---|---|---|---|
| 1 | `{ page: 1 }` (object A) | (lần đầu) | Có |
| 2 | `{ page: 1 }` (object B) | A vs B → `false` | Có, dù page không đổi ❌ |
| 3 | `{ page: 1 }` (object C) | B vs C → `false` | Có ❌ |

Nếu effect đó lại gọi `setState`, mỗi lần chạy gây một render mới, render mới tạo object mới, effect lại chạy: **vòng lặp vô hạn**. Cách sửa là đưa giá trị nguyên thủy vào deps (`[options.page]`), tạo object bên trong effect, hoặc ổn định tham chiếu bằng `useMemo`.

**Quy tắc dependency:** mọi giá trị **reactive** mà effect đọc đều phải có trong deps. Giá trị reactive là thứ khai báo trong component và có thể đổi giữa các lần render: props, state, biến và hàm khai báo trong thân component. Những thứ ổn định thì không cần: hàm `setState` (React đảm bảo cùng tham chiếu suốt đời component), object ref từ `useRef`, giá trị khai báo ngoài component. Bật rule `react-hooks/exhaustive-deps` của ESLint để được nhắc tự động.

Vì sao không được "nói dối" bằng cách bỏ bớt deps? Vì deps không phải là công cụ để chọn "khi nào effect chạy". Nó là bản khai báo "effect này phụ thuộc vào những gì". Bỏ bớt một giá trị nghĩa là effect sẽ tiếp tục dùng **giá trị cũ** của nó, dẫn thẳng tới stale closure ở phần 6.
:::
:::en
## 4. The dependency array: how React compares

`useEffect(setup, deps?)` comes in three forms:

- **No deps:** runs after **every** commit.
- **`[]`:** runs only after the first commit (mount), cleans up on unmount.
- **`[a, b]`:** runs after the first commit and whenever at least one item changes.

The mechanism underneath, on every render:

1. On reaching `useEffect(setup, deps)`, React takes the matching hook and reads the deps array **from the previous render** stored there.
2. React compares each pair by position with `Object.is(prev[i], next[i])`. This is a **shallow** comparison: numbers and strings compare by value, while objects, arrays and functions compare by **reference** (is it the same object in memory?).
3. If every pair is equal: React marks the effect "no need to run". The hook still stores the new setup function, but it won't be called.
4. If any pair differs: React marks the effect "needs to run". After the commit, React calls the previous cleanup (if any), then the new setup, and stores the new cleanup that setup returns.

Because the comparison is by reference, an object created fresh on every render **is always different**, even with identical contents:

| Render | `options` created | `Object.is(prev, next)` | Effect re-runs? |
|---|---|---|---|
| 1 | `{ page: 1 }` (object A) | (first render) | Yes |
| 2 | `{ page: 1 }` (object B) | A vs B → `false` | Yes, though page didn't change ❌ |
| 3 | `{ page: 1 }` (object C) | B vs C → `false` | Yes ❌ |

If that effect also calls `setState`, each run causes a render, the render creates a new object, the effect runs again: an **infinite loop**. Fix it by putting primitives in deps (`[options.page]`), creating the object inside the effect, or stabilizing the reference with `useMemo`.

**The dependency rule:** every **reactive** value the effect reads must be in deps. Reactive values are things declared in the component that can change between renders: props, state, and variables and functions declared in the component body. Stable things aren't needed: `setState` functions (React guarantees the same reference for the component's lifetime), ref objects from `useRef`, values declared outside the component. Enable ESLint's `react-hooks/exhaustive-deps` rule to be reminded automatically.

Why not "lie" by leaving deps out? Because deps aren't a tool for choosing "when the effect runs". They declare "what this effect depends on". Omitting a value means the effect keeps using its **old value**, which leads straight to the stale closures in section 6.
:::

```jsx
function ProductList({ category }) {
  const [items, setItems] = useState([])

  // ❌ New object every render → deps always "changed" → setItems → render → loop
  // const filters = { category, inStock: true }
  // useEffect(() => { fetchItems(filters).then(setItems) }, [filters])

  // ✅ Depend on primitives; build the object inside the effect
  useEffect(() => {
    const filters = { category, inStock: true }
    fetchItems(filters).then(setItems)
  }, [category])

  return <Grid items={items} />
}
```

:::vi
## 5. Cleanup: vòng đời đầy đủ của một effect

Hàm setup có thể **trả về một hàm cleanup**. React gọi cleanup trong hai trường hợp:

1. **Trước khi chạy lại effect** (khi deps đổi), để dọn kết quả của lần setup trước.
2. **Khi component unmount.**

Quan trọng: cleanup được tạo ra cùng lúc với setup của **cùng một lần render**, nên nó "nhìn thấy" props và state của lần render đó, không phải lần render mới. Nhờ vậy cleanup luôn ngắt đúng kết nối cũ.

Theo dõi component `ChatRoom` dưới đây khi người dùng chuyển phòng từ `general` sang `travel`, rồi rời trang:

| Thời điểm | Sự kiện | React làm gì | Kết nối đang mở |
|---|---|---|---|
| 1 | Mount với `roomId = 'general'` | setup#1: connect general, lưu cleanup#1 | general |
| 2 | Render lại vì tin nhắn mới, `roomId` không đổi | deps bằng nhau, bỏ qua | general |
| 3 | `roomId = 'travel'` | cleanup#1: disconnect general, rồi setup#2: connect travel | travel |
| 4 | Unmount | cleanup#2: disconnect travel | không có |

Hãy nghĩ effect như một **cặp "bắt đầu đồng bộ / dừng đồng bộ"**, chứ không phải "mount / unmount". Mỗi khi dữ liệu effect phụ thuộc thay đổi, React dừng đồng bộ với giá trị cũ và bắt đầu đồng bộ với giá trị mới.

**Strict Mode trong môi trường dev** (từ React 18): khi component mount, React cố ý chạy setup → cleanup → setup thêm một lần. Mục đích là kiểm tra cặp setup/cleanup có cân bằng không: nếu cleanup đúng, người dùng không thể phân biệt được chạy một lần hay ba bước. Nếu bạn thấy hai kết nối, hai listener, hay hai request trùng nhau, nghĩa là cleanup đang thiếu. Đừng tắt Strict Mode để "sửa"; ở production chuyện chạy kép này không xảy ra, nhưng chính lỗi thiếu cleanup thì vẫn xảy ra mỗi khi deps đổi.

Sơ đồ dưới đây là cùng câu chuyện dưới dạng trình tự thời gian, kể cả bước kiểm tra của Strict Mode.
:::
:::en
## 5. Cleanup: an effect's full lifecycle

The setup function can **return a cleanup function**. React calls cleanup in two cases:

1. **Before re-running the effect** (when deps change), to undo the previous setup.
2. **When the component unmounts.**

Importantly, the cleanup is created together with the setup of **the same render**, so it "sees" that render's props and state, not the new render's. That's why the cleanup always disconnects the right (old) connection.

Follow the `ChatRoom` component below as the user switches from room `general` to `travel`, then leaves the page:

| Moment | Event | What React does | Open connection |
|---|---|---|---|
| 1 | Mount with `roomId = 'general'` | setup#1: connect general, store cleanup#1 | general |
| 2 | Re-render for a new message, `roomId` unchanged | deps equal, skip | general |
| 3 | `roomId = 'travel'` | cleanup#1: disconnect general, then setup#2: connect travel | travel |
| 4 | Unmount | cleanup#2: disconnect travel | none |

Think of an effect as a **"start syncing / stop syncing" pair**, not "mount / unmount". Whenever the data the effect depends on changes, React stops syncing with the old value and starts syncing with the new one.

**Strict Mode in development** (since React 18): when a component mounts, React deliberately runs setup → cleanup → setup one extra time. The point is to check that setup and cleanup are balanced: if the cleanup is correct, the user can't tell one run from three steps. If you see two connections, two listeners or duplicate requests, your cleanup is missing. Don't disable Strict Mode to "fix" it; the double run doesn't happen in production, but the missing-cleanup bug still bites every time deps change.

The diagram below tells the same story as a timeline, including the Strict Mode check.
:::

```mermaid
sequenceDiagram
    participant R as React
    participant E as ChatRoom effect
    participant S as Chat server
    Note over R,S: Dev Strict Mode mount check
    R->>E: setup with roomId general
    E->>S: connect general
    R->>E: cleanup (Strict Mode check)
    E->>S: disconnect general
    R->>E: setup again
    E->>S: connect general
    Note over R,S: roomId changes to travel
    R->>E: cleanup from the general render
    E->>S: disconnect general
    R->>E: setup with roomId travel
    E->>S: connect travel
    Note over R,S: unmount
    R->>E: cleanup from the travel render
    E->>S: disconnect travel
```

```jsx
function ChatRoom({ roomId }) {
  const [messages, setMessages] = useState([])

  useEffect(() => {
    const conn = createConnection(roomId) // external system
    conn.on('message', (msg) => setMessages((prev) => [...prev, msg]))
    conn.connect()

    return () => conn.disconnect() // closes THIS render's connection
  }, [roomId])

  return <MessageList items={messages} />
}

function useWindowWidth() {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize) // same function reference
  }, [])
  return width
}
```

:::vi
## 6. Stale closure: mỗi lần render là một ảnh chụp

Mỗi lần render, React gọi lại hàm component từ đầu. Các biến `count`, các hàm handler, hàm setup của effect đều được **tạo mới**, và mỗi hàm "chụp" lại props và state **của lần render đó** qua closure (xem [closure và this](#/frontend/junior/closure-this)). `count` trong một lần render là một hằng số; nó không bao giờ "tự cập nhật".

Bình thường điều này không sao, vì effect chạy lại khi deps đổi và lấy closure mới. Vấn đề xuất hiện khi một hàm **sống lâu hơn lần render đã tạo ra nó**: callback của `setInterval`, listener đăng ký một lần, `.then` của một request chậm. Hàm đó vẫn giữ giá trị cũ. Đó là **stale closure**.

Đi qua ví dụ kinh điển: effect với `[]` tạo interval gọi `setCount(count + 1)`.

| Thời điểm | Lần render | `count` trong closure của interval | Lệnh gọi | State sau đó |
|---|---|---|---|---|
| Mount | #1, count = 0 | 0 | (tạo interval) | 0 |
| 1s | | 0 | `setCount(0 + 1)` | 1 → render #2 |
| 2s | | 0 (closure vẫn của render #1) | `setCount(0 + 1)` | 1, không đổi, React bỏ qua render |
| 3s | | 0 | `setCount(1)` | 1 mãi mãi |

Effect không chạy lại vì deps là `[]`, nên interval vẫn là cái được tạo ở render #1. Cách sửa, theo thứ tự nên cân nhắc:

1. **Dùng dạng hàm của setState** `setCount((c) => c + 1)`. React gọi hàm này với state **mới nhất** lấy từ hàng đợi update trong hook, không phải từ closure. Callback không cần đọc `count`, nên `[]` là đúng.
2. **Khai báo đủ deps** `[count]`: effect chạy lại mỗi khi `count` đổi, cleanup xóa interval cũ, setup tạo interval mới với closure mới. Đúng, nhưng tạo lại interval mỗi giây.
3. **Dùng ref** để giữ giá trị mới nhất khi một callback sống lâu cần đọc nó mà không muốn effect chạy lại (xem phần 8).

Stale closure cũng xuất hiện ở event handler bất đồng bộ: `onClick={() => setTimeout(() => alert(count), 3000)}` sẽ báo giá trị `count` **lúc click**, dù trong 3 giây đó bạn đã bấm tăng thêm. Đây là hành vi đúng theo thiết kế: mỗi lần render là một ảnh chụp nhất quán.
:::
:::en
## 6. Stale closures: every render is a snapshot

On every render, React calls your component function from the top. The `count` variable, the handlers, the effect's setup function are all **created anew**, and each function "captures" **that render's** props and state through a closure (see [closures and this](#/frontend/junior/closure-this)). `count` within one render is a constant; it never "updates itself".

Normally that's fine, because effects re-run when deps change and pick up a new closure. The problem appears when a function **outlives the render that created it**: a `setInterval` callback, a listener registered once, the `.then` of a slow request. That function still holds old values. That's a **stale closure**.

Walk through the classic example: an effect with `[]` creating an interval that calls `setCount(count + 1)`.

| Time | Render | `count` in the interval's closure | Call | State after |
|---|---|---|---|---|
| Mount | #1, count = 0 | 0 | (create interval) | 0 |
| 1s | | 0 | `setCount(0 + 1)` | 1 → render #2 |
| 2s | | 0 (closure still from render #1) | `setCount(0 + 1)` | 1, unchanged, React skips the render |
| 3s | | 0 | `setCount(1)` | 1 forever |

The effect doesn't re-run because deps are `[]`, so the interval is still the one created in render #1. Fixes, in the order to consider them:

1. **Use the updater form** `setCount((c) => c + 1)`. React calls this function with the **latest** state from the hook's update queue, not from a closure. The callback doesn't read `count`, so `[]` is correct.
2. **Declare all deps** `[count]`: the effect re-runs whenever `count` changes, the cleanup clears the old interval, the setup creates a new one with a fresh closure. Correct, but recreates the interval every second.
3. **Use a ref** to hold the latest value when a long-lived callback needs it without re-running the effect (see section 8).

Stale closures also show up in async event handlers: `onClick={() => setTimeout(() => alert(count), 3000)}` alerts the value of `count` **at click time**, even if you incremented it during those 3 seconds. That's by design: each render is a consistent snapshot.
:::

```jsx
function Ticker() {
  const [count, setCount] = useState(0)

  // ❌ Stale: count is always 0 inside, so it shows 1 forever
  // useEffect(() => {
  //   const id = setInterval(() => setCount(count + 1), 1000)
  //   return () => clearInterval(id)
  // }, [])

  // ✅ Updater form: React passes the latest state, no dependency on count
  useEffect(() => {
    const id = setInterval(() => setCount((c) => c + 1), 1000)
    return () => clearInterval(id)
  }, [])

  return <p>{count}</p>
}
```

:::vi
## 7. Gọi API trong effect: race condition và cách cleanup sửa nó

Gọi API theo props là trường hợp dùng effect phổ biến nhất, và cũng là nơi lộ ra một lỗi khó thấy: **race condition**. Giả sử người dùng chọn user 1, rồi nhanh chóng chọn user 2. Hai request chạy song song, và mạng không đảm bảo thứ tự trả về:

1. `userId = 1`: effect chạy, gửi request A.
2. `userId = 2`: effect chạy lại, gửi request B.
3. Request B trả về trước: `setUser(user2)`. Màn hình hiện user 2.
4. Request A trả về sau: `setUser(user1)`. Màn hình hiện **user 1**, trong khi dropdown đang chọn user 2. ❌

Cleanup chính là công cụ sửa lỗi này. Ở bước 2, trước khi setup mới chạy, React gọi cleanup của lần render `userId = 1`. Ta dùng cleanup để đánh dấu kết quả của request A là lỗi thời:

- **Cờ `ignore`**: mỗi lần setup có một biến `ignore` riêng trong closure. Cleanup đặt `ignore = true`. Khi request A về, nó thấy `ignore` của chính nó là `true` nên bỏ qua.
- **`AbortController`**: cleanup gọi `controller.abort()`, trình duyệt hủy hẳn request A (tiết kiệm băng thông), và `fetch` reject với `AbortError` mà ta lờ đi.

Lưu ý hàm setup **không được là `async`**, vì hàm async luôn trả về Promise, trong khi React chờ setup trả về hàm cleanup hoặc không gì cả. Khai báo hàm async bên trong rồi gọi nó.

Trong dự án thật, tự viết fetch trong effect còn thiếu cache, retry, dedupe request. Đó là lý do nên dùng thư viện như React Query (xem [quản lý state](#/frontend/middle/state-management)) hoặc cơ chế lấy dữ liệu của framework. Nhưng hiểu cơ chế cleanup ở đây là câu hỏi phỏng vấn rất hay gặp.
:::
:::en
## 7. Fetching in effects: race conditions and how cleanup fixes them

Fetching data based on props is the most common use of effects, and it exposes a subtle bug: a **race condition**. Suppose the user picks user 1, then quickly picks user 2. Two requests run in parallel, and the network doesn't guarantee response order:

1. `userId = 1`: the effect runs, sends request A.
2. `userId = 2`: the effect re-runs, sends request B.
3. Request B returns first: `setUser(user2)`. The screen shows user 2.
4. Request A returns later: `setUser(user1)`. The screen shows **user 1** while the dropdown says user 2. ❌

Cleanup is exactly the tool that fixes this. In step 2, before the new setup runs, React calls the cleanup from the `userId = 1` render. We use it to mark request A's result as obsolete:

- **An `ignore` flag**: each setup has its own `ignore` variable in its closure. The cleanup sets `ignore = true`. When request A returns, it sees its own `ignore` is `true` and drops the result.
- **`AbortController`**: the cleanup calls `controller.abort()`, the browser actually cancels request A (saving bandwidth), and `fetch` rejects with an `AbortError` that we ignore.

Note the setup function **must not be `async`**, because an async function always returns a Promise, while React expects setup to return a cleanup function or nothing. Declare an async function inside and call it.

In real projects, hand-rolled fetching in effects also lacks caching, retries and request deduplication. That's why you should use a library like React Query (see [state management](#/frontend/middle/state-management)) or your framework's data fetching. But understanding the cleanup mechanism here is a very common interview question.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant C as Profile effect
    participant N as Network
    U->>C: select user 1
    C->>N: request A (user 1)
    U->>C: select user 2
    C->>C: cleanup of render 1 sets ignore A = true
    C->>N: request B (user 2)
    N-->>C: response B arrives first
    C->>C: setUser(user 2)
    N-->>C: response A arrives late
    C->>C: ignore A is true, result dropped
```

```jsx
function Profile({ userId }) {
  const [user, setUser] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    async function load() {
      try {
        setError(null)
        const res = await fetch(`/api/users/${userId}`, { signal: controller.signal })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setUser(await res.json())
      } catch (err) {
        if (err.name !== 'AbortError') setError(err) // aborted = obsolete, not an error
      }
    }

    load()
    return () => controller.abort() // runs before the next userId's fetch, and on unmount
  }, [userId])

  if (error) return <p>Failed to load</p>
  return user ? <h2>{user.name}</h2> : <Spinner />
}
```

:::vi
## 8. useRef: một ô nhớ bền vững không gây render

`const ref = useRef(initial)` trả về một object `{ current: initial }`. Bên dưới, cơ chế rất đơn giản:

1. Lần mount, React tạo object `{ current: initial }` và lưu nó vào slot hook tương ứng.
2. Mọi lần render sau, `useRef` trả về **đúng object đó**, không tạo mới, và bỏ qua tham số `initial`.
3. React không theo dõi việc bạn gán `ref.current = x`. Đó chỉ là gán thuộc tính của một object JavaScript bình thường, nên **không có render nào được lên lịch**.

So sánh với `useState` ở tầng lưu trữ: state nằm trong hook kèm một **hàng đợi update**. `setState` không đổi giá trị ngay; nó thêm update vào hàng đợi và lên lịch render. Lần render sau mới tính ra giá trị mới, và mỗi lần render nhận một giá trị cố định. Ref thì ngược lại: một ô nhớ có thể đổi bất cứ lúc nào, ai đọc lúc nào thấy giá trị lúc đó.

| | `useState` | `useRef` |
|---|---|---|
| Đổi giá trị | `setX(v)`, xếp update vào hàng đợi | `ref.current = v`, gán trực tiếp |
| Gây render lại? | Có | Không |
| Khi nào thấy giá trị mới | Ở lần render sau | Ngay lập tức |
| Dùng cho | Dữ liệu hiển thị trên UI | DOM node, timer ID, instance, giá trị mới nhất |

**Ref tới DOM.** Khi bạn viết `<input ref={inputRef} />`, React gán `inputRef.current = <node DOM>` trong commit phase, ngay sau khi tạo node và **trước** khi chạy layout effect. Khi phần tử bị gỡ khỏi DOM, React gán lại `null`. Vì vậy trong lúc render, `inputRef.current` ở lần mount vẫn là `null`; chỉ đọc nó trong effect hoặc event handler.

**Quy tắc:** không đọc hay ghi `ref.current` trong lúc render (trừ khởi tạo lười một lần kiểu `if (ref.current === null) ref.current = new Thing()`). Lý do: render có thể chạy nhiều lần hoặc bị bỏ dở, nên ghi vào ref trong render để lại dấu vết từ những lần render không bao giờ được commit. Đọc ref trong render cũng làm kết quả phụ thuộc vào thứ không phải props hay state, nên React không biết khi nào cần render lại.

**Mẫu "latest ref".** Để một callback sống lâu luôn gọi phiên bản mới nhất của prop `onTick` mà không phải tạo lại interval, ta cập nhật ref trong một effect rồi đọc ref trong callback. Từ **React 19.2**, React có hook `useEffectEvent` chính thức cho đúng nhu cầu này; ở các phiên bản trước, mẫu ref vẫn là cách phổ biến.

**Truyền ref cho component con.** Trước React 19 phải bọc con bằng `forwardRef`. **Từ React 19**, function component nhận `ref` như một prop bình thường, và callback ref có thể trả về hàm cleanup.
:::
:::en
## 8. useRef: a persistent slot that doesn't trigger renders

`const ref = useRef(initial)` returns an object `{ current: initial }`. Underneath, the mechanism is simple:

1. On mount, React creates the object `{ current: initial }` and stores it in the matching hook slot.
2. On every later render, `useRef` returns **that same object**, never a new one, and ignores the `initial` argument.
3. React doesn't track assignments like `ref.current = x`. It's just setting a property on a plain JavaScript object, so **no render is scheduled**.

Compare with `useState` at the storage level: state lives in the hook along with an **update queue**. `setState` doesn't change the value immediately; it appends an update to the queue and schedules a render. The next render computes the new value, and each render gets a fixed value. A ref is the opposite: a slot that can change at any moment, and whoever reads it sees whatever is there at that time.

| | `useState` | `useRef` |
|---|---|---|
| Change the value | `setX(v)`, queues an update | `ref.current = v`, direct assignment |
| Re-renders? | Yes | No |
| When is the new value visible | On the next render | Immediately |
| Used for | Data shown in the UI | DOM nodes, timer IDs, instances, latest values |

**DOM refs.** When you write `<input ref={inputRef} />`, React sets `inputRef.current = <the DOM node>` during the commit phase, right after creating the node and **before** running layout effects. When the element is removed, React sets it back to `null`. So during the mount render, `inputRef.current` is still `null`; only read it in effects or event handlers.

**Rule:** don't read or write `ref.current` during render (except one-time lazy initialization like `if (ref.current === null) ref.current = new Thing()`). Why: render can run many times or be abandoned, so writing to a ref during render leaves traces from renders that were never committed. Reading a ref during render makes the output depend on something that isn't props or state, so React can't know when to re-render.

**The "latest ref" pattern.** To let a long-lived callback always call the latest `onTick` prop without recreating the interval, update a ref in an effect and read the ref inside the callback. **Since React 19.2**, React has an official `useEffectEvent` hook for exactly this need; on earlier versions, the ref pattern remains the common approach.

**Passing a ref to a child.** Before React 19 you had to wrap the child in `forwardRef`. **Since React 19**, function components receive `ref` as a regular prop, and callback refs can return a cleanup function.
:::

```jsx
function SearchBox({ onSearch }) {
  const inputRef = useRef(null)
  const timerRef = useRef(null)

  useEffect(() => {
    inputRef.current.focus() // DOM node is attached by now (commit already happened)
  }, [])

  function handleChange(e) {
    clearTimeout(timerRef.current) // a value that never needs to render
    const q = e.target.value
    timerRef.current = setTimeout(() => onSearch(q), 300)
  }

  useEffect(() => () => clearTimeout(timerRef.current), []) // cleanup on unmount

  return <input ref={inputRef} onChange={handleChange} />
}

// "Latest ref": the interval is created once but always calls the newest onTick
function useInterval(onTick, delay) {
  const onTickRef = useRef(onTick)
  useEffect(() => {
    onTickRef.current = onTick // updated after each commit, never during render
  })
  useEffect(() => {
    const id = setInterval(() => onTickRef.current(), delay)
    return () => clearInterval(id)
  }, [delay])
}
```

:::vi
## 9. Khi nào KHÔNG cần useEffect

Đây là phần nhiều người làm sai nhất. Effect có chi phí thật: nó chạy **sau** commit, nên nếu effect gọi `setState`, React phải render và commit **thêm một lần nữa**. Giữa hai lần đó, người dùng có thể thấy một khung hình với dữ liệu cũ. Ví dụ tính tổng giỏ hàng bằng effect:

1. `items` đổi → render #1 với `total` cũ → commit → trình duyệt có thể vẽ tổng sai.
2. Effect chạy → `setTotal(mới)` → render #2 → commit → vẽ tổng đúng.

Tính thẳng trong lúc render thì chỉ cần một lần render và không có khung hình sai. Bạn **không cần** effect khi:

- **Tính toán từ props/state:** `const fullName = first + ' ' + last`. Nếu tính nặng, dùng `useMemo` (xem [tối ưu re-render](#/frontend/middle/react-rendering)).
- **Phản ứng với hành động người dùng:** gửi form, thêm vào giỏ, hiện thông báo sau khi click thì làm trong **event handler**. Ở handler, bạn biết chính xác chuyện gì vừa xảy ra; còn effect chỉ biết "state đã đổi", không biết vì sao, nên dễ chạy nhầm (ví dụ chạy lại khi trang reload với state đã lưu).
- **Reset state khi props đổi:** dùng `key` (`<Profile key={userId} />`). Khi key đổi, React coi đó là component khác, hủy fiber cũ (cùng toàn bộ danh sách hook) và tạo fiber mới với state ban đầu. Không cần effect set lại từng state.
- **Báo cho cha biết state thay đổi:** gọi callback của cha ngay trong handler, cùng lúc với setState. React gộp (batch) hai update vào một lần render.
- **Chuỗi effect kích hoạt nhau** (effect A set state làm effect B chạy...): mỗi mắt xích là một lần render thừa. Gom logic vào event handler.

Còn **cần** effect khi: đồng bộ với hệ thống ngoài (subscription, WebSocket, DOM API, thư viện bên thứ ba), lấy dữ liệu theo props (tốt hơn là dùng thư viện), đồng bộ `document.title`, gửi analytics khi màn hình hiển thị.
:::
:::en
## 9. When you DON'T need useEffect

This is where most people go wrong. Effects have a real cost: they run **after** commit, so if an effect calls `setState`, React must render and commit **one more time**. In between, the user may see a frame with stale data. Take computing a cart total with an effect:

1. `items` change → render #1 with the old `total` → commit → the browser may paint the wrong total.
2. The effect runs → `setTotal(new)` → render #2 → commit → paints the right total.

Computing it during render takes one render and never shows a wrong frame. You **don't need** an effect when:

- **Computing from props/state:** `const fullName = first + ' ' + last`. If it's expensive, use `useMemo` (see [re-render optimization](#/frontend/middle/react-rendering)).
- **Responding to a user action:** submitting a form, adding to the cart, showing a toast after a click belong in the **event handler**. In the handler you know exactly what just happened; an effect only knows "state changed", not why, so it easily fires at the wrong time (e.g. again on reload with persisted state).
- **Resetting state when a prop changes:** use `key` (`<Profile key={userId} />`). When the key changes, React treats it as a different component, discards the old fiber (with its whole hook list) and creates a new one with initial state. No effect resetting each piece of state.
- **Notifying the parent about a state change:** call the parent's callback in the handler alongside setState. React batches both updates into one render.
- **Chains of effects triggering each other** (effect A sets state, which triggers effect B...): every link is an extra render. Move the logic into the event handler.

You **do** need an effect to: sync with external systems (subscriptions, WebSockets, DOM APIs, third-party libraries), fetch data based on props (better: a library), keep `document.title` in sync, or send analytics when a screen is shown.
:::

```jsx
// ❌ Redundant state + effect: an extra render and a frame with a stale total
function CartBad({ items }) {
  const [total, setTotal] = useState(0)
  useEffect(() => {
    setTotal(items.reduce((sum, i) => sum + i.price * i.qty, 0))
  }, [items])
  return <p>{total}</p>
}

// ✅ Derive during render: one render, always consistent
function Cart({ items }) {
  const total = items.reduce((sum, i) => sum + i.price * i.qty, 0)
  return <p>{total}</p>
}

// ❌ Effect reacting to state to do something caused by a click
// useEffect(() => { if (submitted) post('/api/order', form) }, [submitted])

// ✅ Do it in the event handler, where you know what happened
async function handleSubmit() {
  await post('/api/order', form)
  showToast('Order placed')
}

// ✅ Reset all state of Profile when userId changes: new key = new fiber
<Profile key={userId} userId={userId} />
```

:::vi
## 10. Custom hook: tách và tái sử dụng logic

**Custom hook** là một hàm tên bắt đầu bằng `use` và bên trong gọi các hook khác. Nó đóng gói **logic có state** để dùng lại ở nhiều component, giống như tách hàm trong JavaScript thường.

Cơ chế bên dưới giải thích vì sao **custom hook chia sẻ logic, không chia sẻ state**. React không biết custom hook tồn tại. Khi `Header` gọi `useLocalStorage('theme')`, các lời gọi `useState` và `useEffect` bên trong chạy như thể được viết thẳng trong `Header`, và chiếm các slot trong danh sách hook **của fiber `Header`**. Khi `Settings` cũng gọi `useLocalStorage('theme')`, các slot được tạo trên fiber của `Settings`. Hai danh sách khác nhau, hai state độc lập: đổi theme ở `Settings` không làm `Header` cập nhật. Muốn chia sẻ state thật sự thì đưa state lên cha, dùng Context, hoặc dùng store (xem [quản lý state](#/frontend/middle/state-management)).

Tiền tố `use` không chỉ là quy ước: nó cho ESLint biết hàm này chứa hook và phải tuân thủ quy tắc gọi theo thứ tự. Một hàm không gọi hook nào thì không nên đặt tên `use...`.

Custom hook tốt thường:

- Làm **một việc rõ ràng**: `useDebounce`, `useLocalStorage`, `useOnClickOutside`, `useMediaQuery`.
- Có API giống hook có sẵn: trả về giá trị, tuple `[value, setValue]`, hoặc object khi có nhiều trường.
- Tự dọn dẹp mọi thứ nó đăng ký, để component dùng nó không cần biết bên trong có listener.
- Cẩn thận với tham số là hàm hoặc object: nếu người gọi truyền hàm inline, tham chiếu đổi mỗi lần render và effect bên trong chạy lại liên tục. Có thể dùng mẫu latest ref ở phần 8 để tránh.

Sơ đồ dưới cho thấy hai component gọi cùng một custom hook nhưng mỗi bên có slot riêng trên fiber của mình.
:::
:::en
## 10. Custom hooks: extracting and reusing logic

A **custom hook** is a function whose name starts with `use` and that calls other hooks. It packages **stateful logic** for reuse across components, just like extracting a function in plain JavaScript.

The mechanism underneath explains why **custom hooks share logic, not state**. React doesn't know custom hooks exist. When `Header` calls `useLocalStorage('theme')`, the `useState` and `useEffect` calls inside run as if written directly in `Header`, and occupy slots in **`Header`'s fiber's** hook list. When `Settings` also calls `useLocalStorage('theme')`, slots are created on `Settings`'s fiber. Two separate lists, two independent states: changing the theme in `Settings` doesn't update `Header`. To truly share state, lift it to a parent, use Context, or use a store (see [state management](#/frontend/middle/state-management)).

The `use` prefix isn't just a convention: it tells ESLint the function contains hooks and must follow the call-order rules. A function that calls no hooks shouldn't be named `use...`.

Good custom hooks usually:

- Do **one clear thing**: `useDebounce`, `useLocalStorage`, `useOnClickOutside`, `useMediaQuery`.
- Have an API like the built-in hooks: return a value, a `[value, setValue]` tuple, or an object when there are many fields.
- Clean up everything they subscribe to, so callers don't need to know there's a listener inside.
- Are careful with function or object parameters: if the caller passes an inline function, its reference changes every render and the internal effect keeps re-running. The latest-ref pattern from section 8 avoids that.

The diagram below shows two components calling the same custom hook, each with its own slots on its own fiber.
:::

```mermaid
flowchart TD
    Hook["useLocalStorage code (shared logic)"]
    subgraph FH["Header fiber"]
        H1["slot: useState theme = dark"]
        H2["slot: useEffect write storage"]
    end
    subgraph FS["Settings fiber"]
        S1["slot: useState theme = light"]
        S2["slot: useEffect write storage"]
    end
    Hook -- "called by Header" --> H1
    Hook -- "called by Settings" --> S1
    H1 --> H2
    S1 --> S2
```

```jsx
function useDebounce(value, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(id) // each keystroke cancels the previous timer
  }, [value, delay])
  return debounced
}

function useLocalStorage(key, initialValue) {
  const [value, setValue] = useState(() => {
    // lazy initializer: runs only on mount, not on every render
    try {
      const raw = localStorage.getItem(key)
      return raw !== null ? JSON.parse(raw) : initialValue
    } catch {
      return initialValue
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // storage full or blocked
    }
  }, [key, value])

  return [value, setValue]
}

function useOnClickOutside(ref, handler) {
  useEffect(() => {
    const listener = (e) => {
      if (!ref.current || ref.current.contains(e.target)) return
      handler(e)
    }
    document.addEventListener('pointerdown', listener)
    return () => document.removeEventListener('pointerdown', listener)
  }, [ref, handler]) // ⚠️ wrap handler in useCallback at the call site, or it re-subscribes every render
}

// Usage
function ProductSearch() {
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebounce(query, 400)
  // fetch with debouncedQuery...
}
```

:::vi
Đi qua `useDebounce` khi người dùng gõ "abc" nhanh (mỗi phím cách nhau 100ms, delay 300ms):

| Thời điểm | `value` | React làm gì | `debounced` |
|---|---|---|---|
| 0ms | `a` | setup: hẹn timer T1 (300ms) | `''` |
| 100ms | `ab` | cleanup: hủy T1; setup: hẹn T2 | `''` |
| 200ms | `abc` | cleanup: hủy T2; setup: hẹn T3 | `''` |
| 500ms | `abc` | T3 chạy: `setDebounced('abc')`, render lại | `abc` |

Toàn bộ hành vi debounce đến từ cơ chế cleanup chạy trước mỗi lần setup mới, không cần thư viện nào.
:::
:::en
Walk through `useDebounce` as the user types "abc" quickly (100ms between keys, 300ms delay):

| Time | `value` | What React does | `debounced` |
|---|---|---|---|
| 0ms | `a` | setup: schedule timer T1 (300ms) | `''` |
| 100ms | `ab` | cleanup: cancel T1; setup: schedule T2 | `''` |
| 200ms | `abc` | cleanup: cancel T2; setup: schedule T3 | `''` |
| 500ms | `abc` | T3 fires: `setDebounced('abc')`, re-render | `abc` |

All of the debounce behavior comes from cleanup running before each new setup, no library needed.
:::

:::vi
## 11. useLayoutEffect: khi cần chạy trước khi vẽ

`useLayoutEffect` có cùng chữ ký và cùng cơ chế deps/cleanup như `useEffect`, chỉ khác **thời điểm**: nó chạy đồng bộ trong commit phase, sau khi DOM đã đổi và trước khi trình duyệt vẽ (bước E trong sơ đồ ở phần 3).

Vì sao cần? Hãy xem tooltip phải đặt phía trên nút, nhưng nếu không đủ chỗ thì lật xuống dưới:

1. Render tooltip ở vị trí mặc định (phía trên).
2. Đo kích thước thật bằng `getBoundingClientRect()`. Việc đo chỉ làm được sau khi phần tử đã có trong DOM.
3. Nếu tràn khỏi màn hình, `setPosition('bottom')` và render lại.

Với `useEffect`, bước 2 thường chạy sau khi trình duyệt đã vẽ tooltip ở vị trí sai, nên người dùng thấy nó nháy từ trên xuống dưới. Với `useLayoutEffect`, bước 2 và lần render lại ở bước 3 đều xảy ra **trước** khi trình duyệt có cơ hội vẽ, nên chỉ vị trí cuối cùng được hiển thị.

Đánh đổi: code trong `useLayoutEffect` **chặn việc vẽ**. Code chậm ở đây làm khung hình trễ. Mặc định dùng `useEffect`; chỉ chuyển sang `useLayoutEffect` khi thấy giao diện nháy do đo đạc DOM. Lưu ý thêm: khi render phía server không có DOM để đo, nên layout effect không chạy ở server.
:::
:::en
## 11. useLayoutEffect: when you must run before paint

`useLayoutEffect` has the same signature and the same deps/cleanup mechanism as `useEffect`; only the **timing** differs: it runs synchronously in the commit phase, after the DOM has changed and before the browser paints (step E in the diagram in section 3).

Why do you need it? Picture a tooltip that should sit above a button, but flips below if there isn't room:

1. Render the tooltip in the default position (above).
2. Measure its real size with `getBoundingClientRect()`. Measuring is only possible once the element is in the DOM.
3. If it overflows the viewport, `setPosition('bottom')` and re-render.

With `useEffect`, step 2 usually runs after the browser has already painted the tooltip in the wrong place, so the user sees it flicker from top to bottom. With `useLayoutEffect`, step 2 and the re-render in step 3 both happen **before** the browser gets a chance to paint, so only the final position is ever shown.

The trade-off: code in `useLayoutEffect` **blocks painting**. Slow code there delays the frame. Default to `useEffect`; switch to `useLayoutEffect` only when you see flicker caused by DOM measurement. Also note: server rendering has no DOM to measure, so layout effects don't run on the server.
:::

```jsx
function Tooltip({ anchorRect, children }) {
  const ref = useRef(null)
  const [placement, setPlacement] = useState('top')

  useLayoutEffect(() => {
    const { height } = ref.current.getBoundingClientRect() // measure after DOM update
    if (anchorRect.top - height < 0) setPlacement('bottom') // re-render happens before paint
  }, [anchorRect])

  return <div ref={ref} className={`tooltip tooltip-${placement}`}>{children}</div>
}
```

:::vi
## 12. Lỗi hay gặp

- **Gọi hook có điều kiện** (`if`, vòng lặp, sau `return` sớm): làm lệch thứ tự slot trong danh sách hook. Đưa điều kiện vào **bên trong** hook thay vì bọc hook.
- **Vòng lặp render vô hạn:** effect set state mà state đó nằm trong deps, hoặc deps là object/mảng/hàm tạo mới mỗi lần render, nên `Object.is` luôn trả về `false`.
- **Thiếu cleanup:** listener, interval, subscription không gỡ, gây memory leak và xử lý trùng lặp. Strict Mode dev sẽ làm lỗi này lộ ra sớm.
- **Bỏ bớt deps** để tránh chạy lại, dẫn tới stale closure.
- **Không xử lý race condition** khi fetch theo props: kết quả cũ ghi đè kết quả mới.
- **Hàm setup là `async`**: trả về Promise thay vì cleanup.
- **Dùng effect cho giá trị suy ra được** hoặc cho việc thuộc về event handler: thêm một lần render và một khung hình sai.
- **Dùng ref cho dữ liệu cần hiển thị**, rồi thắc mắc vì sao giao diện không cập nhật; hoặc đọc `ref.current` trong lúc render.
- **Nghĩ custom hook chia sẻ state** giữa các component.
:::
:::en
## 12. Common mistakes

- **Calling hooks conditionally** (`if`, loops, after an early `return`): shifts slot order in the hook list. Put the condition **inside** the hook instead of around it.
- **Infinite render loops:** an effect sets state that's in its deps, or deps include an object/array/function recreated every render, so `Object.is` always returns `false`.
- **Missing cleanup:** listeners, intervals and subscriptions never removed, causing memory leaks and duplicate handling. Dev Strict Mode exposes this early.
- **Omitting deps** to avoid re-runs, leading to stale closures.
- **Not handling race conditions** when fetching by props: an old response overwrites a newer one.
- **An `async` setup function**: returns a Promise instead of a cleanup.
- **Using an effect for derivable values** or for work that belongs in an event handler: an extra render and a wrong frame.
- **Using a ref for data that should be displayed**, then wondering why the UI doesn't update; or reading `ref.current` during render.
- **Thinking custom hooks share state** between components.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Vì sao không được gọi hook trong câu lệnh if? / Why can't you call a hook inside an if statement?</summary>

:::vi
Vì React lưu state của hook theo **thứ tự gọi**, không theo tên. Mỗi fiber có một danh sách liên kết các hook; mỗi lần render, lời gọi hook thứ n đọc slot thứ n. Nếu một hook bị bỏ qua ở lần render này vì điều kiện sai, mọi hook phía sau sẽ đọc nhầm slot của hook trước nó, ví dụ `useEffect` nhận dữ liệu của `useState`. React phát hiện số lượng hook thay đổi và báo lỗi. Cách đúng là luôn gọi hook ở cấp cao nhất, và đặt điều kiện vào bên trong hook, ví dụ `useEffect(() => { if (!enabled) return; ... }, [enabled])`.
:::
:::en
Because React stores hook state by **call order**, not by name. Each fiber has a linked list of hooks; on each render, the n-th hook call reads the n-th slot. If a hook is skipped this render because a condition is false, every later hook reads the slot of the one before it, e.g. `useEffect` gets `useState`'s data. React detects the changed hook count and throws. The fix is to always call hooks at the top level and put the condition inside the hook, e.g. `useEffect(() => { if (!enabled) return; ... }, [enabled])`.
:::

</details>

<details>
<summary>Q2. Hàm cleanup của useEffect chạy khi nào, và vì sao useEffect chạy hai lần khi dev? / When does the useEffect cleanup run, and why does useEffect run twice in development?</summary>

:::vi
Cleanup chạy trong hai trường hợp: trước khi effect chạy lại vì dependency thay đổi, để dọn kết quả của lần trước; và khi component unmount. Cleanup được tạo cùng lần render với setup nên nó thấy giá trị cũ, ví dụ effect kết nối chat theo `roomId`: đổi phòng thì cleanup ngắt đúng phòng cũ rồi setup kết nối phòng mới. Từ React 18, Strict Mode ở môi trường dev cố ý chạy setup, cleanup, setup thêm một lần khi mount để lộ ra effect thiếu cleanup. Nếu chạy hai lần mà vẫn đúng thì cleanup ổn. Không nên tắt Strict Mode; ở production chỉ chạy một lần.
:::
:::en
Cleanup runs in two cases: before the effect re-runs because a dependency changed, to undo the previous run; and when the component unmounts. The cleanup is created in the same render as its setup, so it sees the old values: for a chat effect keyed on `roomId`, switching rooms runs the cleanup that disconnects exactly the old room, then setup connects to the new one. Since React 18, development Strict Mode deliberately runs setup, cleanup, setup once more on mount to expose effects without proper cleanup. If it still works when run twice, the cleanup is fine. Don't disable Strict Mode; in production it runs once.
:::

</details>

<details>
<summary>Q3. Stale closure là gì? Sửa đoạn code này. / What is a stale closure? Fix this code.</summary>

```jsx
function Timer() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const id = setInterval(() => {
      setSeconds(seconds + 1)
    }, 1000)
    return () => clearInterval(id)
  }, [])
  return <span>{seconds}</span>
}
```

:::vi
Mỗi lần render là một ảnh chụp; hàm tạo ra trong render nào thì giữ giá trị của render đó. Effect chỉ chạy một lần, nên callback của interval giữ `seconds` của lần render đầu, luôn là 0. Lần đầu nó đặt state thành 1, những lần sau vẫn đặt thành 1, nên hiển thị 1 mãi. Cách sửa đơn giản nhất là dạng hàm `setSeconds((s) => s + 1)`: React truyền vào state mới nhất từ hàng đợi update, callback không cần đọc `seconds`. Cách khác là đưa `seconds` vào deps, nhưng interval bị xóa và tạo lại mỗi giây.
:::
:::en
Each render is a snapshot; a function created in a render keeps that render's values. The effect runs once, so the interval callback holds `seconds` from the first render, always 0. The first tick sets state to 1, later ticks set it to 1 again, so the display sticks at 1. The simplest fix is the updater form `setSeconds((s) => s + 1)`: React passes the latest state from the update queue, and the callback doesn't read `seconds` at all. Adding `seconds` to deps also works, but clears and recreates the interval every second.
:::

</details>

<details>
<summary>Q4. Component fetch dữ liệu theo userId đôi khi hiển thị sai user khi người dùng đổi nhanh. Vì sao và sửa thế nào? / A component fetching by userId sometimes shows the wrong user when it changes quickly. Why, and how do you fix it?</summary>

:::vi
Đó là race condition: hai request chạy song song và request cũ trả về sau request mới, nên `setUser` của request cũ ghi đè dữ liệu đúng. Tôi sửa bằng cleanup của effect. Khi `userId` đổi, React gọi cleanup của lần render trước trước khi chạy setup mới; trong cleanup tôi gọi `controller.abort()` với `AbortController` để hủy hẳn request cũ, hoặc đặt một cờ `ignore = true` để bỏ qua kết quả của nó. Bỏ qua `AbortError` khi bắt lỗi. Trong dự án thật tôi sẽ dùng React Query, vốn xử lý việc này cùng với cache và retry.
:::
:::en
It's a race condition: two requests run in parallel and the older one returns after the newer one, so its `setUser` overwrites the correct data. I fix it with the effect's cleanup. When `userId` changes, React calls the previous render's cleanup before the new setup; in it I call `controller.abort()` on an `AbortController` to actually cancel the old request, or set an `ignore = true` flag to drop its result. I ignore `AbortError` when catching. In a real project I'd use React Query, which handles this along with caching and retries.
:::

</details>

<details>
<summary>Q5. useRef và useState khác nhau thế nào? / How does useRef differ from useState?</summary>

:::vi
Cả hai đều nằm trong một slot hook trên fiber nên giữ giá trị qua các lần render. `useState` có hàng đợi update: `setState` xếp update và lên lịch render, giá trị mới chỉ thấy ở lần render sau, và mỗi lần render là một giá trị cố định. `useRef` trả về cùng một object `{ current }` mỗi lần; gán `ref.current` chỉ là gán thuộc tính, không gây render, và ai đọc cũng thấy giá trị mới ngay. Tôi dùng state cho mọi thứ hiển thị trên giao diện, ref cho DOM node và giá trị hậu trường như ID timer, instance thư viện, cờ đang gửi request. Không đọc hay ghi ref trong lúc render.
:::
:::en
Both live in a hook slot on the fiber, so both persist across renders. `useState` has an update queue: `setState` queues an update and schedules a render, the new value is only visible on the next render, and each render sees a fixed value. `useRef` returns the same `{ current }` object every time; assigning `ref.current` is just a property write, triggers no render, and anyone reading it sees the new value immediately. I use state for anything shown on screen, and refs for DOM nodes and behind-the-scenes values like timer IDs, library instances or an in-flight flag. Never read or write a ref during render.
:::

</details>

<details>
<summary>Q6. Hai component cùng dùng một custom hook có chia sẻ state không? Đồng nghiệp tính tổng giỏ hàng bằng effect thì bạn góp ý gì? / Do two components using the same custom hook share state? And what would you say about computing a cart total in an effect?</summary>

:::vi
Không chia sẻ. React không biết custom hook tồn tại; các `useState` bên trong chiếm slot trên fiber của component gọi nó, nên mỗi component có state riêng. Muốn chia sẻ thì đưa state lên cha, dùng Context hoặc store như Zustand. Về tổng giỏ hàng: nó suy ra được từ `items`, nên không cần state riêng hay effect. Effect chạy sau commit, gọi `setTotal` gây thêm một lần render, và có thể có một khung hình hiển thị tổng cũ. Tôi đề nghị tính thẳng trong lúc render, và chỉ bọc `useMemo` nếu đo thấy việc tính thật sự tốn kém.
:::
:::en
No. React doesn't know custom hooks exist; the `useState` calls inside occupy slots on the calling component's fiber, so each component has its own state. To share it, lift it to a parent, use Context, or a store like Zustand. As for the cart total: it's derivable from `items`, so it needs neither separate state nor an effect. The effect runs after commit, its `setTotal` causes an extra render, and there can be a frame showing the old total. I'd compute it during render, and only wrap it in `useMemo` if measurement shows the computation is genuinely expensive.
:::

</details>

:::vi
## 14. Tóm tắt

- State của hook nằm trong danh sách liên kết trên fiber và được ghép theo **thứ tự gọi**, nên hook phải gọi ở cấp cao nhất, không điều kiện.
- Thứ tự một lần cập nhật: render (thuần) → commit DOM → gắn ref → `useLayoutEffect` → paint → `useEffect`.
- Deps được so bằng `Object.is` từng phần tử; object/hàm tạo mới mỗi render luôn "khác". Khai báo đủ deps, bật `exhaustive-deps`.
- Cleanup thuộc về lần render tạo ra nó, chạy trước lần setup kế tiếp và khi unmount; đây là công cụ chống race condition và rò rỉ. Strict Mode dev chạy setup–cleanup–setup để kiểm tra.
- Stale closure: hàm sống lâu giữ giá trị của render cũ; sửa bằng setState dạng hàm, khai báo đủ deps, hoặc ref.
- `useRef` là ô nhớ bền vững không gây render; không đọc ghi trong lúc render. Không dùng effect cho giá trị suy ra được hay việc của event handler; reset state bằng `key`.
- Custom hook chia sẻ logic, không chia sẻ state.
:::
:::en
## 14. Summary

- Hook state lives in a linked list on the fiber and is matched by **call order**, so hooks must be called at the top level, unconditionally.
- The order of one update: render (pure) → DOM commit → attach refs → `useLayoutEffect` → paint → `useEffect`.
- Deps are compared item by item with `Object.is`; objects/functions recreated each render are always "different". List all deps and enable `exhaustive-deps`.
- A cleanup belongs to the render that created it and runs before the next setup and on unmount; it's the tool against race conditions and leaks. Dev Strict Mode runs setup–cleanup–setup to check it.
- Stale closures: long-lived functions keep an old render's values; fix with updater-form setState, complete deps, or a ref.
- `useRef` is a persistent slot that doesn't trigger renders; don't touch it during render. Don't use effects for derived values or event-handler work; reset state with `key`.
- Custom hooks share logic, not state.
:::
