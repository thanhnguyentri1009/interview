---
title_vi: "Quản lý state: Context, Redux, Zustand, React Query"
title_en: "State management: Context, Redux, Zustand, React Query"
summary_vi: "Không phải state nào cũng giống nhau. Bài này phân loại state (local, global client, server, URL), mổ xẻ từng bước cơ chế bên dưới: Context lan truyền thay đổi qua cây Fiber ra sao, external store và useSyncExternalStore chống tearing thế nào, Redux đi từ dispatch tới re-render, Immer tạo state bất biến bằng Proxy, Zustand subscribe ra sao, và vòng đời một query trong TanStack Query."
summary_en: "Not all state is the same. This article classifies state (local, global client, server, URL) and walks step by step through the mechanisms underneath: how Context propagates changes through the Fiber tree, how external stores and useSyncExternalStore prevent tearing, Redux from dispatch to re-render, how Immer builds immutable state with Proxies, how Zustand subscribes, and the lifecycle of a query in TanStack Query."
tags: react, state-management, redux, zustand, react-query, interview
---

:::vi
## 1. Vấn đề: "global state" là một khái niệm quá rộng

Khi app lớn dần, ta gặp các tình huống quen thuộc: nhiều component nằm xa nhau cần cùng một dữ liệu (user đang đăng nhập, giỏ hàng), props phải truyền qua 5 tầng chỉ để tới được component cần nó (**prop drilling**), dữ liệu từ API bị fetch lặp lại ở nhiều nơi rồi lệch nhau.

Phản xạ cũ là "cho hết vào Redux". Cách nghĩ hiện đại là **phân loại state trước**, vì mỗi loại có bài toán khác nhau và công cụ phù hợp riêng (bảng bên dưới).

Bước quan trọng nhất là nhận ra phần lớn "global state" thực ra là **server state**: một bản sao của dữ liệu đang nằm trên server. Bản sao này có thể cũ đi bất cứ lúc nào mà app không biết, vì người khác có thể sửa dữ liệu gốc. Server state có những bài toán riêng mà Redux không tự giải quyết: cache, hết hạn, refetch, loading/error, gộp request trùng (dedupe), đồng bộ sau khi ghi. Còn **client state** (modal đang mở, theme) do app sở hữu hoàn toàn, không bao giờ "cũ".

Câu hỏi thứ hai cần đặt ra cho mỗi công cụ là: **khi state đổi, component nào render lại, và React biết điều đó bằng cách nào?** Đây là chỗ các công cụ khác nhau nhiều nhất, và là chủ đề chính của bài.
:::
:::en
## 1. The problem: "global state" is too broad a concept

As an app grows you hit familiar situations: distant components need the same data (the logged-in user, the cart), props get passed through five layers just to reach the component that needs them (**prop drilling**), and API data gets fetched repeatedly in different places and drifts out of sync.

The old reflex was "put everything in Redux". The modern approach is to **classify state first**, because each kind has a different problem to solve and its own best tool (table below).

The most important step is realizing that most "global state" is actually **server state**: a copy of data that lives on the server. That copy can go stale at any moment without the app knowing, because someone else can change the source. Server state has its own problems that Redux doesn't solve by itself: caching, staleness, refetching, loading/error, deduplicating identical requests, syncing after writes. **Client state** (an open modal, the theme), by contrast, is fully owned by the app and never "goes stale".

The second question to ask of every tool is: **when state changes, which components re-render, and how does React find out?** That's where the tools differ most, and it's the main subject of this article.
:::

| Loại state / Kind | Ví dụ / Example | Công cụ phù hợp / Good fit |
|---|---|---|
| Local UI | Modal mở/đóng, giá trị input / Modal open, input value | `useState`, `useReducer` |
| Global client | Theme, user session, giỏ hàng offline / Theme, session, offline cart | Context, Zustand, Redux Toolkit |
| Server (cache) | Danh sách sản phẩm, profile từ API / Product list, profile from API | TanStack Query, SWR, RTK Query |
| URL | Trang hiện tại, bộ lọc, tab / Current page, filters, tab | Router (search params) |
| Form | Giá trị, lỗi, dirty / Values, errors, dirty | React Hook Form |

:::vi
## 2. Hai mô hình nền tảng: state trong React và external store

Mọi công cụ trong bài rơi vào một trong hai mô hình, và mô hình quyết định cách re-render:

**Mô hình A: state nằm trong React.** `useState`, `useReducer`, và Context (vốn chỉ chuyển giá trị của một `useState` xuống cây). State được lưu trên **Fiber** của component sở hữu nó. Khi gọi `setState`, React tự biết Fiber nào cần render lại, vì chính nó giữ state. Nhược điểm: phạm vi render lại được quyết định bởi **vị trí trong cây**, không phải bởi việc component dùng phần nào của dữ liệu.

**Mô hình B: state nằm ngoài React (external store).** Redux, Zustand, QueryCache của TanStack Query. Store là một object JS bình thường ở cấp module, có ba khả năng: `getState()` đọc state hiện tại, `setState/dispatch` đổi state, `subscribe(listener)` đăng ký nhận thông báo khi đổi. React không biết gì về store này, nên mỗi component phải **tự subscribe** và tự quyết định có cần render lại không, thường bằng cách so sánh kết quả của một **selector**.

Lợi thế của mô hình B: độ chi tiết của việc render lại là **theo dữ liệu**, không theo cây. Component chỉ đọc `cart.count` chỉ render khi `count` đổi, dù nó nằm ở đâu. Cái giá là phải nối store với cơ chế render của React một cách an toàn, việc mà `useSyncExternalStore` đảm nhận (mục 4).
:::
:::en
## 2. Two foundational models: state inside React vs an external store

Every tool in this article falls into one of two models, and the model determines how re-rendering works:

**Model A: state lives inside React.** `useState`, `useReducer`, and Context (which merely carries a `useState` value down the tree). State is stored on the **Fiber** of the component that owns it. When you call `setState`, React knows exactly which Fiber to re-render, because it holds the state. The downside: the scope of re-rendering is decided by **position in the tree**, not by which part of the data a component uses.

**Model B: state lives outside React (an external store).** Redux, Zustand, TanStack Query's QueryCache. The store is a plain module-level JS object with three abilities: `getState()` reads the current state, `setState/dispatch` changes it, and `subscribe(listener)` registers for change notifications. React knows nothing about it, so each component must **subscribe on its own** and decide whether it needs to re-render, usually by comparing the result of a **selector**.

Model B's advantage: re-render granularity is **by data**, not by tree. A component reading only `cart.count` only renders when `count` changes, wherever it sits. The cost is wiring the store safely into React's rendering, which is `useSyncExternalStore`'s job (section 4).
:::

:::vi
## 3. Context bên dưới: lan truyền thay đổi qua cây Fiber

`createContext` + Provider + `useContext` cho phép component con đọc giá trị mà không truyền props. Cần hiểu rõ: **Context là cơ chế dependency injection, không phải state manager**. State thật vẫn là `useState`/`useReducer` của component render Provider. Từ React 19, có thể viết `<ThemeContext value={...}>` thay cho `<ThemeContext.Provider>`, và đọc bằng `use(ThemeContext)`; cơ chế bên dưới không đổi.

Điều gì xảy ra khi Provider nhận `value` mới? Từng bước:

1. Component chứa Provider gọi `setTheme('dark')`. React lên lịch render lại component đó.
2. Khi render tới Provider, React so sánh `value` mới với `value` cũ bằng `Object.is`. Nếu giống nhau, không có gì xảy ra với consumer.
3. Nếu khác, React **duyệt cây con** của Provider. Mỗi Fiber đã từng đọc context lưu một danh sách **dependencies** (những context nó đã đọc trong lần render trước). React tìm các Fiber có context này trong danh sách.
4. Mỗi Fiber tìm thấy được đánh dấu "có việc cần làm", và các Fiber tổ tiên của nó trên đường đi lên Provider được đánh dấu "con cháu có việc" để React không bỏ qua nhánh đó.
5. React tiếp tục render. Component trung gian bọc `React.memo` với props không đổi được **bỏ qua** (bail out), nhưng React vẫn đi xuống nhánh của nó vì đã được đánh dấu ở bước 4, và render lại consumer bên dưới.

Hai hệ quả quan trọng rút ra:
- **`React.memo` không chặn được context.** Memo chỉ so sánh props, còn consumer được đánh dấu trực tiếp ở bước 4.
- **Không có selector.** Bước 2 so sánh *toàn bộ* `value`. Consumer chỉ dùng `value.user` vẫn render lại khi `value.cart` đổi, vì React chỉ biết "context này đổi", không biết trường nào.

Sơ đồ dưới đây minh họa cây có một component memo ở giữa.
:::
:::en
## 3. Context underneath: propagating changes through the Fiber tree

`createContext` + Provider + `useContext` lets descendants read a value without passing props. Be clear: **Context is a dependency injection mechanism, not a state manager**. The real state is still a `useState`/`useReducer` in the component rendering the Provider. Since React 19 you can write `<ThemeContext value={...}>` instead of `<ThemeContext.Provider>` and read it with `use(ThemeContext)`; the mechanism underneath is the same.

What happens when a Provider receives a new `value`? Step by step:

1. The component holding the Provider calls `setTheme('dark')`. React schedules a re-render of that component.
2. When rendering reaches the Provider, React compares the new `value` with the old one using `Object.is`. If they're the same, nothing happens to consumers.
3. If they differ, React **walks the Provider's subtree**. Every Fiber that has read a context keeps a list of **dependencies** (the contexts it read during its last render). React looks for Fibers with this context in their list.
4. Each matching Fiber is marked as "has work to do", and its ancestors on the way up to the Provider are marked "a descendant has work" so React won't skip that branch.
5. React carries on rendering. An intermediate component wrapped in `React.memo` with unchanged props is **skipped** (it bails out), but React still descends into its branch because of the marks from step 4, and re-renders the consumer below.

Two important consequences:
- **`React.memo` doesn't block context.** Memo only compares props, while consumers are marked directly in step 4.
- **There are no selectors.** Step 2 compares the *whole* `value`. A consumer using only `value.user` still re-renders when `value.cart` changes, because React only knows "this context changed", not which field.

The diagram below shows a tree with a memoized component in the middle.
:::

```mermaid
flowchart TD
    P["App: useState theme, renders Provider"] --> PR["ThemeContext Provider (value changed)"]
    PR --> M["Layout (React.memo, props same)"]
    M --> H["Header: useContext(ThemeContext)"]
    M --> S["Sidebar: no context"]
    S --> B["Button: useContext(ThemeContext)"]
    PR -. "Object.is(old, new) false, walk subtree" .-> H
    PR -. "dependency match, mark fiber" .-> B
    M -. "bails out, but children still visited" .-> S
```

:::vi
Trong sơ đồ: `Layout` và `Sidebar` không render lại (props không đổi, không đọc context), nhưng `Header` và `Button` render lại vì có context trong dependencies. Bảng dưới tóm tắt ai render khi `theme` đổi:

| Component | Đọc context? | Có memo? | Render lại? |
|---|---|---|---|
| App | Không (sở hữu state) | Không | Có, vì gọi `setTheme` |
| Layout | Không | Có, props giống | Không |
| Header | Có | Không | Có |
| Sidebar | Không | Không, nhưng cha bail out | Không |
| Button | Có | Có cũng vậy | Có |

**Cạm bẫy object literal.** Nếu viết `value={{ user, setUser }}`, mỗi lần component chứa Provider render (vì bất cứ lý do gì) là một object mới, `Object.is` ở bước 2 luôn trả `false`, mọi consumer render lại. Cách sửa: `useMemo` cho value, hoặc tốt hơn là **tách context**: một context cho dữ liệu, một context cho hàm cập nhật. `setState` của `useState` có identity ổn định suốt đời component, nên context chứa nó không bao giờ đổi, và component chỉ cần gọi `setTheme` không bao giờ render lại vì theme.

Vì vậy Context hợp với dữ liệu **ít thay đổi và dùng rộng**: theme, locale, user hiện tại, instance của service (API client, analytics). Nó không hợp với dữ liệu **đổi liên tục** mà nhiều nơi đọc từng phần nhỏ.
:::
:::en
In the diagram, `Layout` and `Sidebar` don't re-render (unchanged props, no context read), but `Header` and `Button` do because the context is in their dependencies. The table summarizes who renders when `theme` changes:

| Component | Reads context? | Memoized? | Re-renders? |
|---|---|---|---|
| App | No (owns the state) | No | Yes, it called `setTheme` |
| Layout | No | Yes, same props | No |
| Header | Yes | No | Yes |
| Sidebar | No | No, but its parent bailed out | No |
| Button | Yes | Doesn't matter | Yes |

**The object literal trap.** If you write `value={{ user, setUser }}`, every render of the Provider's component (for any reason) creates a new object, `Object.is` in step 2 always returns `false`, and every consumer re-renders. Fix it with `useMemo` on the value or, better, **split the context**: one context for the data, one for the updater. The `setState` from `useState` has a stable identity for the component's lifetime, so a context holding it never changes, and components that only call `setTheme` never re-render because of the theme.

So Context suits data that **changes rarely and is used widely**: theme, locale, the current user, service instances (API client, analytics). It doesn't suit data that **changes constantly** with many components reading small pieces of it.
:::

```tsx
type Theme = 'light' | 'dark'
const ThemeContext = createContext<Theme>('light')
const SetThemeContext = createContext<(t: Theme) => void>(() => {})

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light')
  // Two contexts: components that only toggle the theme never re-render on change,
  // because setTheme from useState is stable.
  return (
    <SetThemeContext.Provider value={setTheme}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </SetThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
export const useSetTheme = () => useContext(SetThemeContext)
```

:::vi
## 4. External store và useSyncExternalStore: vì sao cần, và nó chống tearing thế nào

Cách ngây thơ để nối một store ngoài vào React là: trong `useEffect`, `subscribe` vào store, mỗi lần nhận thông báo thì `setState(store.getState())`. Cách này từng phổ biến nhưng có hai lỗi:

1. **Bỏ lỡ cập nhật**: store có thể đổi giữa lúc render và lúc effect chạy (effect chạy sau khi paint), nên lần render đầu hiển thị giá trị đã cũ.
2. **Tearing** khi có concurrent rendering (React 18+): với `startTransition`, React có thể render dở một cây, **nhường luồng** cho trình duyệt, rồi render tiếp. Nếu store bị đổi đúng lúc nhường, các component render trước thấy giá trị cũ, các component render sau thấy giá trị mới. Giao diện "rách": hai nơi trên cùng màn hình hiển thị hai phiên bản khác nhau của cùng một dữ liệu.

React 18 đưa ra `useSyncExternalStore(subscribe, getSnapshot)` để giải quyết. Cách nó làm việc:

1. Khi render, React gọi `getSnapshot()` để đọc giá trị và **ghi nhớ** snapshot đó.
2. Sau khi render xong cả cây (trước khi commit), React gọi `getSnapshot()` lần nữa. Nếu kết quả khác snapshot đã dùng (theo `Object.is`), nghĩa là store đổi giữa chừng, React **bỏ kết quả và render lại đồng bộ**, không cho nhường luồng. Đồng bộ thì không thể bị chen ngang, nên không thể tear.
3. Sau khi commit, React gọi `subscribe(callback)`. Khi store báo đổi, React gọi lại `getSnapshot()`; chỉ khi kết quả khác thì mới lên lịch render lại component.

Từ bước 2 và 3 suy ra quy tắc bắt buộc: **`getSnapshot` phải trả cùng một tham chiếu nếu dữ liệu không đổi**. Nếu mỗi lần gọi lại trả object mới, React luôn nghĩ store đã đổi và lặp render vô hạn (lỗi "Maximum update depth exceeded" hoặc cảnh báo "getSnapshot should be cached"). Đây chính là gốc rễ của quy tắc "selector đừng trả object mới" mà ta sẽ gặp ở Redux và Zustand.

Trade-off: cập nhật từ external store luôn được xử lý **đồng bộ**, nên không hưởng lợi từ việc render bị ngắt quãng của transition. Đó là cái giá để đổi lấy tính nhất quán.
:::
:::en
## 4. External stores and useSyncExternalStore: why it's needed and how it prevents tearing

The naive way to wire an external store into React: in a `useEffect`, `subscribe` to the store and on every notification call `setState(store.getState())`. It used to be common but has two bugs:

1. **Missed updates**: the store can change between render and the effect running (effects run after paint), so the first render shows a stale value.
2. **Tearing** under concurrent rendering (React 18+): with `startTransition`, React may render part of a tree, **yield** to the browser, then continue. If the store changes during that yield, components rendered earlier see the old value and components rendered later see the new one. The UI "tears": two places on the same screen show two versions of the same data.

React 18 introduced `useSyncExternalStore(subscribe, getSnapshot)` to fix this. How it works:

1. During render, React calls `getSnapshot()` to read the value and **remembers** that snapshot.
2. After rendering the whole tree (before commit), React calls `getSnapshot()` again. If the result differs from the snapshot it used (by `Object.is`), the store changed mid-render, so React **throws away the result and re-renders synchronously**, without yielding. A synchronous render can't be interrupted, so it can't tear.
3. After commit, React calls `subscribe(callback)`. When the store signals a change, React calls `getSnapshot()` again and only schedules a re-render if the result differs.

Steps 2 and 3 imply a mandatory rule: **`getSnapshot` must return the same reference when the data hasn't changed**. If every call returns a new object, React always thinks the store changed and loops forever ("Maximum update depth exceeded", or the warning "getSnapshot should be cached"). This is the root of the "selectors must not return new objects" rule you'll see in Redux and Zustand.

Trade-off: updates from an external store are always handled **synchronously**, so they don't benefit from interruptible transition rendering. That's the price of consistency.
:::

```ts
// A minimal external store, the same shape Zustand and Redux expose
function createStore<T>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    getState: () => state,
    setState: (next: T) => {
      if (Object.is(next, state)) return // no change, nobody is notified
      state = next
      listeners.forEach((l) => l())
    },
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l) // unsubscribe on unmount
    },
  }
}

const counter = createStore({ count: 0, user: 'An' })

function useCounter<S>(selector: (s: { count: number; user: string }) => S) {
  // The selector result must be stable (a primitive here) or this loops forever
  return useSyncExternalStore(counter.subscribe, () => selector(counter.getState()))
}
// const count = useCounter((s) => s.count)  // re-renders only when count changes
```

:::vi
## 5. Redux Toolkit: từ dispatch tới re-render

Redux xây trên ba ý tưởng: một **store** duy nhất chứa state, state chỉ đổi bằng cách **dispatch action** (một object mô tả "chuyện gì đã xảy ra", ví dụ `{ type: 'cart/added', payload }`), và **reducer** là hàm thuần `(state, action) => newState`. Vì reducer thuần và action là dữ liệu, mọi thay đổi đều ghi lại và phát lại được: nền tảng của Redux DevTools và time-travel debugging.

**Redux Toolkit (RTK)** là cách viết Redux được khuyến nghị chính thức. `configureStore` thiết lập sẵn DevTools, middleware `thunk`, và ở môi trường development thêm middleware kiểm tra bạn có mutate state hay đưa giá trị không serialize được vào store không.

Đi qua toàn bộ hành trình khi người dùng bấm "Thêm vào giỏ":

1. Component gọi `dispatch(added(item))`. `added` là action creator do `createSlice` sinh ra, trả về `{ type: 'cart/added', payload: item }`.
2. Action đi qua **chuỗi middleware** theo thứ tự. Mỗi middleware có thể log, chặn, biến đổi action, hoặc (với thunk) chạy hàm bất đồng bộ rồi dispatch action khác.
3. Action tới **root reducer**. Root reducer gọi từng slice reducer với phần state của nó. Slice `cart` xử lý `cart/added` và trả về một object `cart` mới; slice `user` không xử lý action này nên trả về **đúng object cũ**.
4. Store lưu root state mới. Vì `cart` đổi, root object cũng là object mới; nhưng `state.user` vẫn là tham chiếu cũ (**structural sharing**).
5. Store gọi mọi listener đã subscribe. React-Redux (từ v8) dùng `useSyncExternalStore` bên dưới, nên mỗi component gọi `useSelector` là một subscriber.
6. Với **mỗi** component đang subscribe, selector được chạy lại với state mới, rồi kết quả được so sánh với lần trước bằng `===` (mặc định).
7. Chỉ component có kết quả selector khác mới được lên lịch render lại. React gom các cập nhật này và render một lần.

Bước 6 có hai hệ quả thực tế. Thứ nhất, **mọi selector chạy sau mọi action**, nên selector phải rẻ; phép tính nặng cần memoize. Thứ hai, selector trả về object hay mảng mới (`s => s.items.filter(...)`) khiến `===` luôn thất bại, component render lại với **mọi** action trong app, kể cả action không liên quan. Cách sửa: chọn giá trị nguyên thủy, truyền `shallowEqual` làm tham số thứ hai, hoặc memoize bằng `createSelector` (thư viện Reselect, đi kèm RTK). Sơ đồ sau tóm tắt hành trình.
:::
:::en
## 5. Redux Toolkit: from dispatch to re-render

Redux rests on three ideas: a single **store** holds state, state only changes by **dispatching actions** (objects describing "what happened", e.g. `{ type: 'cart/added', payload }`), and a **reducer** is a pure function `(state, action) => newState`. Because reducers are pure and actions are data, every change can be recorded and replayed: the foundation of Redux DevTools and time-travel debugging.

**Redux Toolkit (RTK)** is the officially recommended way to write Redux. `configureStore` sets up DevTools, the `thunk` middleware and, in development, middleware that checks whether you mutate state or put non-serializable values in the store.

Let's follow the whole journey when a user clicks "Add to cart":

1. The component calls `dispatch(added(item))`. `added` is an action creator generated by `createSlice`; it returns `{ type: 'cart/added', payload: item }`.
2. The action passes through the **middleware chain** in order. Each middleware may log, block or transform it, or (thunk) run an async function and dispatch other actions.
3. The action reaches the **root reducer**, which calls each slice reducer with its slice of state. The `cart` slice handles `cart/added` and returns a new `cart` object; the `user` slice doesn't handle it and returns **the very same object**.
4. The store saves the new root state. Because `cart` changed, the root object is new too, but `state.user` is still the old reference (**structural sharing**).
5. The store calls every subscribed listener. React-Redux (since v8) uses `useSyncExternalStore` underneath, so each component calling `useSelector` is a subscriber.
6. For **each** subscribed component, its selector runs again against the new state, and the result is compared with the previous one using `===` (by default).
7. Only components whose selector result changed are scheduled to re-render. React batches those updates and renders once.

Step 6 has two practical consequences. First, **every selector runs after every action**, so selectors must be cheap; heavy computations need memoizing. Second, a selector returning a new object or array (`s => s.items.filter(...)`) makes `===` always fail, so the component re-renders on **every** action in the app, even unrelated ones. Fixes: select primitives, pass `shallowEqual` as the second argument, or memoize with `createSelector` (the Reselect library, bundled with RTK). The diagram below sums up the journey.
:::

```mermaid
sequenceDiagram
    participant C as Component
    participant MW as Middleware chain
    participant R as Root reducer
    participant ST as Store
    participant SUB as useSelector subscribers
    C->>MW: dispatch cart/added
    MW->>R: pass action (after logging, thunk...)
    R->>R: cart slice returns new object, user slice returns old object
    R-->>ST: new root state (structural sharing)
    ST->>SUB: notify all listeners
    SUB->>SUB: rerun each selector, compare with ===
    SUB-->>C: schedule re-render only where result changed
```

:::vi
### Immer: viết như mutate, nhận state bất biến

Reducer phải trả state mới thay vì sửa state cũ, vì cả bước 4 lẫn bước 6 dựa vào so sánh tham chiếu: nếu bạn sửa trực tiếp `state.items.push(x)`, tham chiếu không đổi, selector thấy "không có gì đổi", UI không cập nhật. Viết bất biến bằng tay thì dài dòng (`{ ...state, cart: { ...state.cart, items: [...state.cart.items, x] } }`). `createSlice` dùng **Immer** để bạn viết như mutate. Cách Immer làm việc:

1. Immer bọc state hiện tại trong một **Proxy** gọi là draft và đưa draft cho reducer của bạn.
2. Khi bạn **đọc** `draft.items`, Proxy trả về một draft con (cũng là Proxy), tạo ra lười khi cần.
3. Khi bạn **ghi** (`draft.items.push(x)`), Immer tạo bản sao nông (shallow copy) của node bị sửa, đánh dấu nó và **mọi node cha lên tới gốc** là "đã đổi" (copy-on-write).
4. Khi reducer kết thúc, Immer dựng state kết quả: node đã đổi dùng bản sao, node không bị chạm giữ **nguyên tham chiếu cũ**.

Ví dụ state `{ cart: { items: [a] }, user: u }`, push `b` vào `items`:

| Node | Sau reducer | Tham chiếu |
|---|---|---|
| root | `{ cart, user }` | mới |
| cart | `{ items }` | mới |
| items | `[a, b]` | mới |
| a | không đổi | cũ |
| user | không đổi | cũ (`===` vẫn đúng) |

Nhờ vậy selector `s => s.user` vẫn trả cùng tham chiếu và component của user không render lại. Lưu ý: trong reducer của Immer, hoặc là mutate draft, hoặc là `return` giá trị mới, đừng làm cả hai.

Điểm mạnh của Redux: luồng dữ liệu dễ đoán, DevTools mạnh, middleware, quy ước chặt cho team lớn, **RTK Query** đi kèm cho server state. Điểm yếu: nhiều khái niệm và boilerplate hơn các lựa chọn khác, thừa với app nhỏ.
:::
:::en
### Immer: write it like a mutation, get immutable state

Reducers must return new state instead of modifying the old state, because both step 4 and step 6 rely on reference comparison: if you mutate `state.items.push(x)` directly, the reference doesn't change, selectors see "nothing changed", and the UI doesn't update. Writing immutable updates by hand is verbose (`{ ...state, cart: { ...state.cart, items: [...state.cart.items, x] } }`). `createSlice` uses **Immer** so you can write mutations. How Immer works:

1. Immer wraps the current state in a **Proxy** called a draft and hands the draft to your reducer.
2. When you **read** `draft.items`, the Proxy returns a child draft (also a Proxy), created lazily on demand.
3. When you **write** (`draft.items.push(x)`), Immer makes a shallow copy of the modified node and marks it and **every parent up to the root** as "changed" (copy-on-write).
4. When the reducer finishes, Immer builds the result: changed nodes use their copies, untouched nodes keep **their old references**.

Take the state `{ cart: { items: [a] }, user: u }` and push `b` into `items`:

| Node | After the reducer | Reference |
|---|---|---|
| root | `{ cart, user }` | new |
| cart | `{ items }` | new |
| items | `[a, b]` | new |
| a | unchanged | old |
| user | unchanged | old (`===` still true) |

So the selector `s => s.user` still returns the same reference and the user's component doesn't re-render. Note: in an Immer reducer, either mutate the draft or `return` a new value, never both.

Redux's strengths: predictable data flow, powerful DevTools, middleware, strict conventions for large teams, and **RTK Query** bundled for server state. Weaknesses: more concepts and boilerplate than the alternatives, overkill for small apps.
:::

```ts
import { createSlice, configureStore, createSelector, type PayloadAction } from '@reduxjs/toolkit'

type Item = { id: string; price: number; qty: number }

const cartSlice = createSlice({
  name: 'cart',
  initialState: { items: [] as Item[] },
  reducers: {
    added(state, action: PayloadAction<Item>) {
      // Looks like mutation; Immer turns it into an immutable update
      state.items.push(action.payload)
    },
    removed(state, action: PayloadAction<string>) {
      state.items = state.items.filter((i) => i.id !== action.payload)
    },
  },
})

export const { added, removed } = cartSlice.actions
export const store = configureStore({ reducer: { cart: cartSlice.reducer } })
type RootState = ReturnType<typeof store.getState>

// Memoized: recomputes only when the items array reference changes,
// returns a number, which is stable for ===
export const selectTotal = createSelector(
  (s: RootState) => s.cart.items,
  (items) => items.reduce((sum, i) => sum + i.price * i.qty, 0),
)
// In a component: const total = useSelector(selectTotal)
```

:::vi
## 6. Zustand: external store tối giản

Zustand áp dụng đúng mô hình B với rất ít code. `create(fn)` làm những việc sau:

1. Tạo một store "vanilla" (không phụ thuộc React) gồm biến `state`, một `Set` các listener, và các hàm `getState`, `setState`, `subscribe`.
2. Gọi `fn(set, get)` để tạo state ban đầu. State thường chứa luôn các action (`add`, `clear`) như những hàm thường, nên không cần action type hay reducer.
3. Trả về một hook. Khi component gọi `useCartStore(selector)`, hook dùng `useSyncExternalStore` với snapshot là `selector(getState())`.

Khi gọi `set(partial)`:
1. Nếu `partial` là hàm, Zustand gọi nó với state hiện tại để lấy phần cập nhật.
2. Nếu kết quả giống state cũ (`Object.is`), dừng lại.
3. Ngược lại, state mới là **merge nông** `{ ...state, ...partial }` (trừ khi truyền cờ `replace`). Chỉ merge một tầng: state lồng nhau vẫn phải tự spread.
4. Gọi mọi listener. Mỗi hook chạy lại selector của mình; component chỉ render nếu kết quả khác.

Vì store nằm ở cấp module, **không cần Provider**, và có thể đọc hoặc ghi store từ ngoài React (`useCartStore.getState().clear()` trong một hàm xử lý WebSocket chẳng hạn).

**Selector trả object mới** là bẫy quen thuộc. Với Zustand v5, selector như `s => ({ add: s.add, clear: s.clear })` không chỉ gây render thừa mà có thể gây vòng lặp render vô hạn, vì `useSyncExternalStore` thấy snapshot đổi ở mỗi lần gọi (mục 4). Dùng `useShallow` để bọc selector: nó so sánh nông kết quả mới với kết quả cũ và trả lại **tham chiếu cũ** nếu các trường bằng nhau.

Ưu điểm: ít boilerplate, dễ học, có middleware `persist`, `devtools`, `immer`. Nhược điểm: ít quy ước, team lớn dễ mỗi người viết một kiểu. Store module-level cần cẩn thận khi SSR: trên server, một module được dùng chung cho **mọi request**, nên dữ liệu của user A có thể lộ sang user B nếu không tạo store theo từng request (thường bằng một Provider chứa store tạo trong `useState` hoặc `useRef`).
:::
:::en
## 6. Zustand: a minimal external store

Zustand applies model B with very little code. `create(fn)` does the following:

1. Creates a "vanilla" store (no React dependency) with a `state` variable, a `Set` of listeners, and `getState`, `setState`, `subscribe` functions.
2. Calls `fn(set, get)` to build the initial state. The state usually contains the actions too (`add`, `clear`) as plain functions, so there are no action types or reducers.
3. Returns a hook. When a component calls `useCartStore(selector)`, the hook uses `useSyncExternalStore` with `selector(getState())` as the snapshot.

When you call `set(partial)`:
1. If `partial` is a function, Zustand calls it with the current state to get the update.
2. If the result is the same as the old state (`Object.is`), it stops.
3. Otherwise the new state is a **shallow merge** `{ ...state, ...partial }` (unless you pass the `replace` flag). Only one level is merged: nested state still needs manual spreading.
4. Every listener is called. Each hook re-runs its selector; a component only renders if its result changed.

Because the store lives at module level, there's **no Provider**, and you can read or write it outside React (`useCartStore.getState().clear()` inside a WebSocket handler, for instance).

**Selectors returning new objects** are the familiar trap. In Zustand v5, a selector like `s => ({ add: s.add, clear: s.clear })` doesn't just cause wasted renders; it can cause an infinite render loop, because `useSyncExternalStore` sees a new snapshot on every call (section 4). Wrap the selector in `useShallow`: it shallow-compares the new result with the previous one and returns **the previous reference** if the fields are equal.

Pros: little boilerplate, easy to learn, `persist`, `devtools` and `immer` middleware. Cons: few conventions, so in a big team everyone writes it differently. Module-level stores need care with SSR: on the server a module is shared by **every request**, so user A's data can leak to user B unless you create a store per request (typically through a Provider holding a store created in `useState` or `useRef`).
:::

```ts
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

type CartState = {
  items: { id: string; qty: number }[]
  add: (id: string) => void
  clear: () => void
}

export const useCartStore = create<CartState>()((set) => ({
  items: [],
  // set merges shallowly: { ...state, items: newItems }
  add: (id) => set((s) => ({ items: [...s.items, { id, qty: 1 }] })),
  clear: () => set({ items: [] }),
}))

// Re-renders only when the item count changes
const count = useCartStore((s) => s.items.length)
// Picking several fields: useShallow returns the previous object if fields are equal
const { add, clear } = useCartStore(useShallow((s) => ({ add: s.add, clear: s.clear })))
// Outside React, e.g. in a socket handler
useCartStore.getState().clear()
```

:::vi
## 7. TanStack Query bên dưới: cache cho server state

TanStack Query (React Query) không phải state manager chung, nó là **bộ cache cho dữ liệu bất đồng bộ**. Hiểu kiến trúc bên trong giúp giải thích mọi hành vi của nó:

- **QueryClient** giữ một **QueryCache**: một Map từ **query hash** tới object **Query**. Query hash là chuỗi tạo ra từ query key một cách tất định (các key của object được sắp xếp), nên `['todos', { page: 2, sort: 'asc' }]` và `['todos', { sort: 'asc', page: 2 }]` là cùng một query.
- Mỗi **Query** giữ dữ liệu, lỗi, thời điểm cập nhật, trạng thái, và **Promise của lần fetch đang chạy** (nếu có).
- Mỗi lần gọi `useQuery` tạo ra một **QueryObserver**: một subscriber gắn component với một Query. Hook nối observer với React qua `useSyncExternalStore`.

Khi `useQuery({ queryKey: ['user', 1], queryFn })` chạy trong một component vừa mount, từng bước:

1. Observer tính hash của key và tìm trong QueryCache. Chưa có thì tạo Query mới với trạng thái `pending`.
2. Observer đăng ký vào Query. Query giờ có một observer, tức là "active".
3. Nếu Query không có dữ liệu, hoặc dữ liệu đã **stale** và trigger hiện tại (mount) cho phép refetch, Query gọi `queryFn`. Nếu đã có một fetch đang chạy, Query **dùng lại Promise đó**: đây chính là dedupe. 10 component cùng key chỉ tạo một request.
4. Fetch xong, Query lưu dữ liệu, ghi thời điểm, rồi thông báo cho mọi observer.
5. Mỗi observer tính kết quả mới. Mặc định React Query theo dõi những thuộc tính mà component **thực sự đọc** (tracked properties): nếu component chỉ đọc `data`, nó không render lại khi chỉ `isFetching` đổi.
6. Dữ liệu mới được so với dữ liệu cũ bằng **structural sharing**: phần nào bằng nhau về giá trị thì giữ tham chiếu cũ. Refetch trả về JSON giống hệt thì `data` vẫn là object cũ, `useMemo`/`memo` phía dưới không bị phá.

**Hai đồng hồ: `staleTime` và `gcTime`.** `staleTime` (mặc định 0) là thời gian dữ liệu được coi là mới. Trong khoảng đó, mount mới hay focus lại cửa sổ chỉ đọc cache, không refetch. Hết `staleTime`, dữ liệu chuyển sang stale: vẫn được hiển thị ngay (stale-while-revalidate), nhưng trigger tiếp theo (mount, focus cửa sổ, mạng kết nối lại) sẽ refetch nền. `gcTime` (mặc định 5 phút; trước v5 tên là `cacheTime`) bắt đầu đếm khi Query **không còn observer nào**; hết giờ mà vẫn không ai dùng thì Query bị xóa khỏi cache. Sơ đồ trạng thái sau cho thấy vòng đời.
:::
:::en
## 7. TanStack Query underneath: a cache for server state

TanStack Query (React Query) isn't a general state manager; it's a **cache for async data**. Understanding its internal architecture explains all of its behavior:

- The **QueryClient** holds a **QueryCache**: a Map from a **query hash** to a **Query** object. The query hash is derived deterministically from the query key (object keys are sorted), so `['todos', { page: 2, sort: 'asc' }]` and `['todos', { sort: 'asc', page: 2 }]` are the same query.
- Each **Query** holds data, error, update timestamps, status, and **the Promise of the in-flight fetch** (if any).
- Each `useQuery` call creates a **QueryObserver**: a subscriber linking a component to a Query. The hook wires the observer into React via `useSyncExternalStore`.

When `useQuery({ queryKey: ['user', 1], queryFn })` runs in a freshly mounted component, step by step:

1. The observer hashes the key and looks it up in the QueryCache. If missing, it creates a new Query with status `pending`.
2. The observer subscribes to the Query. The Query now has an observer, i.e. it's "active".
3. If the Query has no data, or its data is **stale** and the current trigger (mount) allows refetching, the Query calls `queryFn`. If a fetch is already in flight, the Query **reuses that Promise**: that's deduplication. Ten components with the same key make one request.
4. When the fetch completes, the Query stores the data and timestamp, then notifies every observer.
5. Each observer computes its new result. By default React Query tracks which properties a component **actually reads** (tracked properties): if a component only reads `data`, it won't re-render when only `isFetching` changes.
6. New data is compared with the old data using **structural sharing**: parts that are equal by value keep their old references. A refetch returning identical JSON leaves `data` as the old object, so `useMemo`/`memo` further down isn't broken.

**Two clocks: `staleTime` and `gcTime`.** `staleTime` (default 0) is how long data counts as fresh. Within it, new mounts or window refocus only read the cache without refetching. Once `staleTime` passes, data becomes stale: it's still shown immediately (stale-while-revalidate), but the next trigger (mount, window focus, network reconnect) refetches in the background. `gcTime` (default 5 minutes; called `cacheTime` before v5) starts counting when a Query has **no observers left**; if nobody uses it before it expires, the Query is removed from the cache. The state diagram below shows the lifecycle.
:::

```mermaid
stateDiagram-v2
    [*] --> Fetching: first useQuery, no cache
    Fetching --> Fresh: queryFn resolves
    Fetching --> Error: queryFn rejects after retries
    Fresh --> Stale: staleTime elapsed
    Stale --> Fetching: trigger (mount, focus, reconnect, invalidate)
    Fresh --> Inactive: last observer unmounts
    Stale --> Inactive: last observer unmounts
    Inactive --> Stale: new observer mounts before gcTime
    Inactive --> [*]: gcTime elapsed, removed from cache
```

:::vi
Một dòng thời gian cụ thể với `staleTime: 30_000` cho key `['user', 1]`:

| Thời điểm | Sự kiện | Trạng thái Query | Có request? | UI hiển thị |
|---|---|---|---|---|
| 0s | `UserCard` mount | pending → fetching | Có | spinner |
| 0,1s | `UserMenu` mount cùng key | vẫn đang fetch | Không (dùng chung Promise) | spinner |
| 0,4s | Response về | fresh | | dữ liệu |
| 20s | Focus lại cửa sổ | fresh | Không | dữ liệu cache |
| 40s | Focus lại cửa sổ | stale → fetching | Có, chạy nền | dữ liệu cũ, rồi dữ liệu mới |
| 60s | Cả hai component unmount | inactive, bắt đầu đếm `gcTime` | | |
| 62s | `UserCard` mount lại | stale → fetching | Có, chạy nền | dữ liệu cache ngay, không spinner |
| 62s + 5 phút không ai dùng | hết `gcTime` | bị xóa | | |

Phân biệt **`status`** và **`fetchStatus`** (v5): `status` trả lời "có dữ liệu chưa" (`pending`, `success`, `error`), còn `fetchStatus` trả lời "có đang fetch không" (`fetching`, `paused`, `idle`). Refetch nền ở thời điểm 40s có `status: 'success'` và `fetchStatus: 'fetching'`: đó là lý do nên hiển thị spinner theo `isPending` chứ không theo `isFetching`, nếu không UI sẽ nháy spinner mỗi lần focus.

**Vì sao không tự viết bằng `useEffect`?** Một `useEffect` fetch tự viết phải tự xử lý: request cũ trả về sau request mới (race condition khi đổi trang nhanh), hủy request khi unmount, gộp request trùng giữa các component, cache khi quay lại trang, refetch khi focus, retry. Mỗi thứ đều dễ sai. React Query gói sẵn tất cả, và truyền `signal` (AbortSignal) cho `queryFn` để hủy request khi không còn cần.
:::
:::en
A concrete timeline with `staleTime: 30_000` for the key `['user', 1]`:

| Time | Event | Query state | Request? | UI shows |
|---|---|---|---|---|
| 0s | `UserCard` mounts | pending → fetching | Yes | spinner |
| 0.1s | `UserMenu` mounts with the same key | still fetching | No (shares the Promise) | spinner |
| 0.4s | Response arrives | fresh | | data |
| 20s | Window refocused | fresh | No | cached data |
| 40s | Window refocused | stale → fetching | Yes, in background | old data, then new data |
| 60s | Both components unmount | inactive, `gcTime` starts | | |
| 62s | `UserCard` mounts again | stale → fetching | Yes, in background | cached data instantly, no spinner |
| 62s + 5 min unused | `gcTime` expires | removed | | |

Distinguish **`status`** from **`fetchStatus`** (v5): `status` answers "do we have data yet" (`pending`, `success`, `error`), while `fetchStatus` answers "are we fetching right now" (`fetching`, `paused`, `idle`). The background refetch at 40s has `status: 'success'` and `fetchStatus: 'fetching'`: that's why you show a spinner based on `isPending`, not `isFetching`, otherwise the UI flashes a spinner on every refocus.

**Why not hand-roll it with `useEffect`?** A hand-written fetching `useEffect` must handle on its own: an old request resolving after a newer one (a race when paging quickly), cancelling on unmount, deduplicating identical requests across components, caching when navigating back, refetching on focus, retries. Each is easy to get wrong. React Query packages all of it, and passes a `signal` (AbortSignal) to `queryFn` so requests can be cancelled when no longer needed.
:::

```tsx
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'

type Todo = { id: string; title: string; done: boolean }

function useTodos(page: number) {
  return useQuery({
    // Every variable the fetch depends on belongs in the key
    queryKey: ['todos', { page }],
    queryFn: ({ signal }) =>
      fetch(`/api/todos?page=${page}`, { signal }).then((r) => r.json() as Promise<Todo[]>),
    staleTime: 30_000,                  // fresh for 30s: no refetch on remount or focus
    placeholderData: keepPreviousData,  // v5: keep page 1 on screen while page 2 loads
  })
}
```

:::vi
## 8. Mutation và optimistic update: từng bước

Query là đọc, **mutation** là ghi. Sau khi ghi thành công, dữ liệu trong cache đã cũ. Có hai chiến lược:

**Invalidate rồi refetch (đơn giản, an toàn).** `invalidateQueries({ queryKey: ['todos'] })` đánh dấu mọi query có key **bắt đầu bằng** `['todos']` là stale (so khớp theo tiền tố), và refetch ngay những query đang active. Query inactive chỉ bị đánh dấu, sẽ refetch khi được dùng lại.

**Optimistic update (phản hồi tức thì).** Cập nhật cache trước như thể server đã đồng ý, rồi sửa lại nếu server từ chối. Các bước chuẩn:

1. **`onMutate`**: gọi `cancelQueries` cho key liên quan, để một refetch đang chạy không ghi đè lên bản cập nhật lạc quan khi nó trả về.
2. Lưu **snapshot** dữ liệu hiện tại bằng `getQueryData`.
3. Ghi dữ liệu dự đoán vào cache bằng `setQueryData`. Mọi observer render ngay với dữ liệu mới.
4. Trả snapshot từ `onMutate`; nó sẽ được truyền làm `context` cho các callback sau.
5. **`onError`**: nếu server lỗi, `setQueryData` lại snapshot để rollback.
6. **`onSettled`** (chạy dù thành công hay lỗi): `invalidateQueries` để đồng bộ với sự thật trên server.

Bước 1 là bước hay bị quên nhất. Sơ đồ dưới đây cho thấy luồng khi server trả lỗi.
:::
:::en
## 8. Mutations and optimistic updates, step by step

Queries read; **mutations** write. After a successful write, the data in the cache is stale. There are two strategies:

**Invalidate and refetch (simple, safe).** `invalidateQueries({ queryKey: ['todos'] })` marks every query whose key **starts with** `['todos']` as stale (prefix matching), and immediately refetches the active ones. Inactive queries are only marked and will refetch when used again.

**Optimistic update (instant feedback).** Update the cache first as if the server already agreed, then correct it if the server refuses. The standard steps:

1. **`onMutate`**: call `cancelQueries` for the related key, so an in-flight refetch can't overwrite the optimistic update when it lands.
2. Save a **snapshot** of the current data with `getQueryData`.
3. Write the predicted data into the cache with `setQueryData`. Every observer renders the new data immediately.
4. Return the snapshot from `onMutate`; it is passed as `context` to the later callbacks.
5. **`onError`**: if the server fails, `setQueryData` the snapshot back to roll back.
6. **`onSettled`** (runs on success or error): `invalidateQueries` to resync with the server's truth.

Step 1 is the one most often forgotten. The diagram below shows the flow when the server returns an error.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant M as useMutation
    participant QC as QueryCache
    participant API as Server
    U->>M: click toggle todo 7
    M->>QC: cancelQueries todos
    M->>QC: getQueryData todos (snapshot)
    M->>QC: setQueryData with todo 7 done
    QC-->>U: UI re-renders instantly
    M->>API: POST /todos/7/toggle
    API-->>M: 500 error
    M->>QC: onError, restore snapshot
    QC-->>U: UI rolls back
    M->>QC: onSettled, invalidateQueries todos
    QC->>API: refetch active todos queries
```

```tsx
function useToggleTodo(page: number) {
  const qc = useQueryClient()
  const key = ['todos', { page }]
  return useMutation({
    mutationFn: (id: string) => fetch(`/api/todos/${id}/toggle`, { method: 'POST' }).then((r) => {
      if (!r.ok) throw new Error('Toggle failed') // fetch doesn't reject on HTTP errors
    }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: key })           // 1. stop in-flight refetches
      const previous = qc.getQueryData<Todo[]>(key)       // 2. snapshot
      qc.setQueryData<Todo[]>(key, (old = []) =>          // 3. optimistic write
        old.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
      )
      return { previous }                                 // 4. becomes context
    },
    onError: (_err, _id, context) => {
      qc.setQueryData(key, context?.previous)             // 5. roll back
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['todos'] }), // 6. resync
  })
}
```

:::vi
## 9. Chọn công cụ nào?

Sau khi hiểu cơ chế, việc chọn trở nên logic thay vì theo trào lưu:

1. Bắt đầu với **state local**, nâng state lên tổ tiên chung khi cần. Đừng global hóa sớm: state global là state mà bất kỳ đâu cũng có thể sửa, nên khó lần ra nguồn gốc bug.
2. Dữ liệu từ API → **TanStack Query** (hoặc SWR, hoặc RTK Query nếu đã dùng Redux). Trong Next.js App Router, một phần dữ liệu có thể fetch ngay ở Server Component (xem [React Server Components](#/frontend/middle/react-server-components)).
3. Bộ lọc, trang, tab cần chia sẻ link hoặc giữ khi bấm back → **URL search params** (xem [Routing trong SPA](#/frontend/junior/spa-routing)). URL là một "store" mà trình duyệt đã quản lý sẵn.
4. Dữ liệu client ít đổi, dùng rộng (theme, locale, auth) → **Context**. Chi phí render lại toàn bộ consumer chấp nhận được vì hiếm khi xảy ra.
5. State client phức tạp, đổi thường xuyên, nhiều nơi đọc từng phần (editor, canvas, giỏ hàng offline) → external store có selector: **Zustand** cho sự gọn nhẹ, **Redux Toolkit** khi team lớn cần quy ước chặt, DevTools mạnh, hoặc codebase đã dùng Redux.

Các lựa chọn khác đáng biết: **Jotai** (state dạng atom, mỗi atom là một đơn vị subscribe nhỏ, tránh được vấn đề "selector trả object mới"), **MobX** (reactive dựa trên observable: tự theo dõi thuộc tính nào được đọc trong lúc render), **XState** (state machine cho luồng nhiều bước như checkout, wizard). Để hiểu sâu hơn chuyện render lại và cách tối ưu, xem [React re-render và tối ưu](#/frontend/middle/react-rendering).
:::
:::en
## 9. Which one to choose?

Once you understand the mechanisms, choosing becomes logical rather than fashion-driven:

1. Start with **local state** and lift it to a common ancestor when needed. Don't globalize early: global state can be changed from anywhere, which makes bugs hard to trace.
2. API data → **TanStack Query** (or SWR, or RTK Query if you're already on Redux). In the Next.js App Router, some data can be fetched directly in Server Components (see [React Server Components](#/frontend/middle/react-server-components)).
3. Filters, page, tab that should be shareable or survive the back button → **URL search params** (see [SPA routing](#/frontend/junior/spa-routing)). The URL is a "store" the browser already manages for you.
4. Rarely changing, widely used client data (theme, locale, auth) → **Context**. Re-rendering every consumer is acceptable because it happens rarely.
5. Complex, frequently changing client state with many components reading parts of it (editors, canvases, offline carts) → an external store with selectors: **Zustand** for lightness, **Redux Toolkit** when a large team needs strict conventions and strong DevTools, or the codebase already uses Redux.

Other options worth knowing: **Jotai** (atom-based state; each atom is a small subscription unit, which sidesteps the "selector returns a new object" problem), **MobX** (observable-based reactivity: it tracks which properties are read during render), **XState** (state machines for multi-step flows like checkout or wizards). For more on re-renders and how to optimize them, see [React re-renders and optimization](#/frontend/middle/react-rendering).
:::

:::vi
## 10. Debug: tìm ra vì sao component render lại

Khi một trang chậm vì state, quy trình điều tra:

1. Bật **React DevTools Profiler**, ghi lại thao tác, xem component nào render và "Why did this render?" (cần bật tùy chọn ghi lý do trong settings). Lý do "Context changed" trỏ về mục 3; "Hook changed" thường là một selector hoặc `useState`.
2. Với Redux, mở **Redux DevTools**: xem action nào được dispatch, diff state trước và sau. Nếu một action không liên quan khiến component render lại, gần như chắc chắn selector của nó trả về tham chiếu mới.
3. Với React Query, **React Query Devtools** cho thấy từng query, key, trạng thái fresh/stale/inactive, số observer. Request trùng lặp thường do key khác nhau một chút (ví dụ `page` là chuỗi ở chỗ này, số ở chỗ kia).
4. Thử tạm thời đặt `console.count('render Header')` trong component để đếm số lần render cho một thao tác.

Sau khi tìm ra nguyên nhân, cách sửa thường thuộc một trong các nhóm: tách context, ổn định value của context bằng `useMemo`, selector trả giá trị nguyên thủy hoặc dùng `shallowEqual`/`useShallow`/`createSelector`, chuyển state xuống gần nơi dùng hơn.
:::
:::en
## 10. Debugging: finding out why a component re-renders

When a page is slow because of state, the investigation goes like this:

1. Turn on the **React DevTools Profiler**, record the interaction, and check which components rendered and "Why did this render?" (enable recording reasons in its settings). "Context changed" points back to section 3; "Hook changed" is usually a selector or a `useState`.
2. With Redux, open **Redux DevTools**: see which actions were dispatched and the state diff before and after. If an unrelated action re-renders a component, its selector is almost certainly returning a new reference.
3. With React Query, **React Query Devtools** shows each query, its key, fresh/stale/inactive status and observer count. Duplicate requests usually come from keys that differ slightly (e.g. `page` as a string in one place and a number in another).
4. Temporarily drop `console.count('render Header')` into a component to count renders per interaction.

Once the cause is found, the fix usually falls into one of these groups: split the context, stabilize the context value with `useMemo`, make selectors return primitives or use `shallowEqual`/`useShallow`/`createSelector`, or move state down closer to where it's used.
:::

:::vi
## 11. Lỗi hay gặp

- **Copy dữ liệu server vào store client** rồi tự đồng bộ: hai nguồn sự thật, dễ lệch. Để React Query giữ, chỉ lưu id hoặc bộ lọc ở client.
- **Copy props hoặc dữ liệu query vào `useState`** (`const [user, setUser] = useState(props.user)`): giá trị ban đầu chỉ được đọc ở lần mount, nên state không cập nhật khi props đổi. Tính trực tiếp từ props, hoặc dùng `key` để reset component.
- **Một context chứa mọi thứ**, value là object literal không memo: cả app render lại khi đổi một trường.
- **Selector trả về object/mảng mới** trong Redux/Zustand mà không shallow compare hay memoize: render thừa sau mọi action, hoặc vòng lặp vô hạn với `useSyncExternalStore`.
- **Mutate state trực tiếp** ngoài Immer (`items.push(x); setItems(items)`): tham chiếu không đổi, React bỏ qua cập nhật.
- **Query key thiếu tham số**: `['todos']` cho mọi trang, dữ liệu trang 1 hiển thị ở trang 2. Mọi biến mà `queryFn` dùng phải nằm trong key.
- **Optimistic update quên `cancelQueries`**: refetch đang chạy trả về và ghi đè bản cập nhật lạc quan, UI nhảy về giá trị cũ rồi lại nhảy sang mới.
- **Store module-level khi SSR**: dữ liệu bị chia sẻ giữa các request của các user khác nhau.
:::
:::en
## 11. Common mistakes

- **Copying server data into a client store** and syncing it by hand: two sources of truth that drift. Let React Query own it; keep only ids or filters on the client.
- **Copying props or query data into `useState`** (`const [user, setUser] = useState(props.user)`): the initial value is only read on mount, so the state won't update when props change. Derive from props, or use a `key` to reset the component.
- **One context for everything** with an unmemoized object literal value: the whole app re-renders when one field changes.
- **Selectors returning new objects/arrays** in Redux/Zustand without shallow comparison or memoization: wasted renders after every action, or an infinite loop with `useSyncExternalStore`.
- **Mutating state directly** outside Immer (`items.push(x); setItems(items)`): the reference doesn't change, so React skips the update.
- **Query keys missing parameters**: `['todos']` for every page, so page 1 data shows on page 2. Every variable `queryFn` uses must be in the key.
- **Optimistic updates without `cancelQueries`**: an in-flight refetch lands and overwrites the optimistic value, so the UI jumps back to the old value and then forward again.
- **Module-level stores during SSR**: data gets shared between requests from different users.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Context có thay thế được Redux không? / Can Context replace Redux?</summary>

:::vi
Tùy trường hợp. Context chỉ là cơ chế truyền giá trị xuống cây; state vẫn nằm trong `useState`/`useReducer`. Khi value của Provider đổi theo `Object.is`, React duyệt cây con, tìm mọi Fiber có context đó trong dependencies và render lại chúng, kể cả xuyên qua `React.memo`, và không có selector để chỉ nghe một trường. Với dữ liệu ít đổi như theme, auth thì Context đủ dùng. Với state lớn, đổi thường xuyên, nhiều nơi đọc từng phần thì Redux hoặc Zustand tốt hơn: store nằm ngoài React, mỗi component subscribe qua selector và chỉ render khi kết quả selector đổi, cộng thêm DevTools và middleware.
:::
:::en
It depends. Context only passes a value down the tree; the state still lives in `useState`/`useReducer`. When the Provider's value changes by `Object.is`, React walks the subtree, finds every Fiber with that context in its dependencies and re-renders it, even through `React.memo`, and there's no selector to listen to a single field. For rarely changing data like theme or auth, Context is enough. For large, frequently changing state where many components read different parts, Redux or Zustand is better: the store lives outside React, each component subscribes with a selector and only renders when the selector's result changes, plus you get DevTools and middleware.
:::

</details>

<details>
<summary>Q2. Server state khác client state thế nào? Vì sao nên dùng React Query? / How does server state differ from client state, and why use React Query?</summary>

:::vi
Client state do app sở hữu hoàn toàn, như modal đang mở. Server state là bản sao của dữ liệu trên server: có thể cũ đi bất cứ lúc nào, cần fetch, cache, refetch, xử lý loading/error, dedupe và invalidate sau khi ghi. React Query giữ một cache theo query hash; nhiều component cùng key dùng chung một Query và một Promise đang chạy nên chỉ có một request; dữ liệu stale vẫn hiển thị ngay rồi refetch nền khi mount, focus hay reconnect. Nhờ đó em không phải tự viết `useEffect` dễ dính race condition hay nhét dữ liệu API vào Redux rồi tự đồng bộ.
:::
:::en
Client state is fully owned by the app, like whether a modal is open. Server state is a copy of server data: it can go stale at any time and needs fetching, caching, refetching, loading/error handling, dedupe and invalidation after writes. React Query keeps a cache keyed by query hash; components with the same key share one Query and one in-flight Promise, so there's a single request; stale data is shown instantly and refetched in the background on mount, focus or reconnect. So I don't hand-write race-prone `useEffect`s or stuff API data into Redux and sync it myself.
:::

</details>

<details>
<summary>Q3. Component chỉ dùng tổng tiền nhưng render lại mỗi khi bất kỳ action nào được dispatch. Vì sao? / A component that only shows the cart total re-renders on every dispatched action. Why?</summary>

```ts
const { total } = useSelector((s: RootState) => ({
  total: s.cart.items.reduce((a, i) => a + i.price, 0),
}))
```

:::vi
Sau mỗi action, React-Redux chạy lại selector của mọi component đang subscribe và so sánh kết quả với lần trước bằng `===`. Selector này trả về object mới mỗi lần chạy, nên so sánh luôn thất bại và component render lại sau mọi action, kể cả action của slice khác. Sửa bằng cách trả về giá trị nguyên thủy (tổng là một số), hoặc dùng `createSelector` để memoize phép tính theo tham chiếu `items`, hoặc truyền `shallowEqual` làm tham số thứ hai.
:::
:::en
After every action, React-Redux re-runs the selector of every subscribed component and compares the result with the previous one using `===`. This selector returns a new object every run, so the comparison always fails and the component re-renders after every action, even ones for other slices. Fix: return the primitive directly (the total is a number), memoize the computation on the `items` reference with `createSelector`, or pass `shallowEqual` as the second argument.
:::

</details>

<details>
<summary>Q4. staleTime và gcTime trong React Query khác nhau thế nào? / What's the difference between staleTime and gcTime in React Query?</summary>

:::vi
`staleTime` là thời gian dữ liệu được coi là mới; trong khoảng đó React Query trả cache mà không refetch khi mount hay focus lại. Mặc định là 0, nghĩa là dữ liệu stale ngay và sẽ refetch nền ở trigger tiếp theo, nhưng vẫn hiển thị ngay dữ liệu cũ. `gcTime` (trước v5 tên là `cacheTime`, mặc định 5 phút) bắt đầu đếm khi query **không còn observer nào**; hết thời gian thì query bị xóa khỏi cache. Nói ngắn gọn: `staleTime` quyết định khi nào refetch, `gcTime` quyết định khi nào xóa khỏi bộ nhớ.
:::
:::en
`staleTime` is how long data counts as fresh; within it, React Query serves the cache without refetching on mount or refocus. The default is 0, so data is stale immediately and refetches in the background on the next trigger, while the old data is still shown right away. `gcTime` (called `cacheTime` before v5, default 5 minutes) starts counting when a query has **no observers left**; once it expires, the query is removed from the cache. In short: `staleTime` decides when to refetch, `gcTime` decides when to evict.
:::

</details>

<details>
<summary>Q5. useSyncExternalStore giải quyết vấn đề gì? / What problem does useSyncExternalStore solve?</summary>

:::vi
Nó nối an toàn một store nằm ngoài React vào cơ chế render. Cách cũ là subscribe trong `useEffect` rồi `setState`, dễ bỏ lỡ thay đổi xảy ra trước khi effect chạy, và với concurrent rendering của React 18 thì có thể bị tearing: render bị ngắt quãng, store đổi giữa chừng, một nửa cây thấy giá trị cũ, nửa kia thấy giá trị mới. `useSyncExternalStore` đọc snapshot khi render, kiểm tra lại trước khi commit, và nếu snapshot đã đổi thì render lại đồng bộ để cả cây nhất quán. Điều kiện là `getSnapshot` phải trả cùng tham chiếu khi dữ liệu không đổi, nếu không sẽ lặp render vô hạn. React-Redux và Zustand đều xây trên hook này.
:::
:::en
It safely wires a store that lives outside React into rendering. The old approach, subscribing in `useEffect` and calling `setState`, can miss changes that happen before the effect runs, and with React 18's concurrent rendering it can tear: rendering is interrupted, the store changes mid-way, half the tree sees the old value and half sees the new one. `useSyncExternalStore` reads a snapshot during render, re-checks it before commit, and if it changed, re-renders synchronously so the whole tree is consistent. The requirement is that `getSnapshot` returns the same reference when data hasn't changed, otherwise it loops forever. React-Redux and Zustand are both built on this hook.
:::

</details>

<details>
<summary>Q6. Em sẽ thiết kế state cho trang danh sách sản phẩm có bộ lọc, phân trang và giỏ hàng thế nào? / How would you design state for a product list page with filters, pagination and a cart?</summary>

:::vi
Bộ lọc và số trang để trên URL search params, để người dùng chia sẻ link và nút back hoạt động đúng. Danh sách sản phẩm là server state: React Query với query key gồm bộ lọc và trang, dùng `placeholderData: keepPreviousData` để giữ trang trước trên màn hình trong lúc tải trang mới, tránh nháy. Giỏ hàng: nếu lưu trên server thì cũng là server state, dùng mutation với optimistic update (hủy refetch đang chạy, lưu snapshot, rollback khi lỗi, invalidate khi xong); nếu là giỏ tạm phía client thì dùng Zustand với `persist` vào localStorage và selector chỉ lấy số lượng cho icon giỏ hàng. Trạng thái UI như dropdown đang mở thì để local.
:::
:::en
Filters and page go in URL search params so links are shareable and the back button works. The product list is server state: React Query with a key containing the filters and page, using `placeholderData: keepPreviousData` to keep the previous page on screen while the next one loads, avoiding flicker. The cart: if stored server-side, it's server state too, with mutations and optimistic updates (cancel in-flight refetches, snapshot, roll back on error, invalidate when settled); if it's a client-side cart, Zustand with `persist` to localStorage and a selector that only reads the count for the cart icon. UI state like an open dropdown stays local.
:::

</details>

:::vi
## 13. Tóm tắt

- Phân loại state trước: local, global client, server, URL, form. Phần lớn "global state" là server state.
- Hai mô hình: state trong React (render lại theo vị trí cây) và external store (render lại theo selector, nối qua `useSyncExternalStore`).
- Context là dependency injection: value đổi thì React đánh dấu mọi consumer, xuyên qua `React.memo`, không có selector.
- Redux: dispatch → middleware → reducer → store → chạy lại mọi selector → so `===` → render nơi kết quả đổi. Immer dùng Proxy và copy-on-write, giữ nguyên tham chiếu phần không đổi.
- Zustand: store vanilla + listener + hook; `set` merge nông; selector trả object mới thì bọc `useShallow`.
- TanStack Query: QueryCache theo hash của key, dedupe bằng Promise dùng chung, `staleTime` quyết định refetch, `gcTime` quyết định xóa; optimistic update cần cancel, snapshot, rollback, invalidate.
- Tránh hai nguồn sự thật: đừng copy dữ liệu server hay props vào state khác.
:::
:::en
## 13. Summary

- Classify state first: local, global client, server, URL, form. Most "global state" is server state.
- Two models: state inside React (re-renders by tree position) and external stores (re-renders by selector, wired via `useSyncExternalStore`).
- Context is dependency injection: when the value changes, React marks every consumer, through `React.memo`, with no selectors.
- Redux: dispatch → middleware → reducer → store → re-run every selector → compare with `===` → render where the result changed. Immer uses Proxies and copy-on-write, keeping references for unchanged parts.
- Zustand: vanilla store + listeners + hook; `set` merges shallowly; wrap object-returning selectors in `useShallow`.
- TanStack Query: QueryCache keyed by the key's hash, dedupe via a shared Promise, `staleTime` decides refetching, `gcTime` decides eviction; optimistic updates need cancel, snapshot, rollback, invalidate.
- Avoid two sources of truth: don't copy server data or props into other state.
:::
