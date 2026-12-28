---
title_vi: React re-render và tối ưu (memo, useMemo, useCallback)
title_en: React re-renders and optimization (memo, useMemo, useCallback)
summary_vi: "Một lần render của React gồm những bước nào, setState được xếp hàng và gộp (batching) ra sao, React quyết định bỏ qua (bailout) một component thế nào, vì sao React.memo, useMemo, useCallback hay mất tác dụng, cách tối ưu bằng cấu trúc, transition, và cách đọc Profiler. Kèm React Compiler."
summary_en: "What steps one React render goes through, how setState is queued and batched, how React decides to bail out of a component, why React.memo, useMemo and useCallback so often don't help, structural fixes, transitions, and reading the Profiler. Includes the React Compiler."
tags: react, performance, hooks, memoization, interview
---

:::vi
## 1. Vấn đề: "render" không có nghĩa là "cập nhật DOM"

Trong React, **render** nghĩa là React **gọi hàm component** để lấy ra một cây element mới (kết quả của JSX). Sau đó React so sánh cây mới với cây cũ và chỉ cập nhật phần DOM thật sự thay đổi (pha **commit**). Thuật toán so sánh chi tiết (reconciliation, Fiber, key) nằm ở bài [React internals](#/frontend/middle/react-internals); bài này trả lời câu hỏi thực tế hơn: **khi nào component bị render lại, React quyết định bỏ qua thế nào, và lúc nào điều đó thành vấn đề**.

Render lại tự nó không xấu. Phần lớn component render chỉ mất rất ít thời gian, và nếu kết quả giống hệt lần trước thì DOM không bị đụng tới. Vấn đề xuất hiện khi:

- Một thay đổi nhỏ (gõ một ký tự) làm render lại **cả cây lớn** (bảng 1.000 dòng, biểu đồ).
- Trong lúc render có **tính toán nặng** (lọc, sắp xếp mảng lớn).
- Render lại kéo theo **effect chạy lại** không cần thiết (gọi API, subscribe lại).

Vì JS chạy trên một luồng (xem [Event loop](#/frontend/junior/event-loop)), một lần render dài là một long task: trình duyệt không vẽ khung hình mới và không xử lý input cho tới khi nó xong. Triệu chứng: gõ input bị giật, kéo thả không mượt, chỉ số INP xấu (xem [Core Web Vitals](#/frontend/middle/web-performance)).
:::
:::en
## 1. The problem: "render" doesn't mean "update the DOM"

In React, **rendering** means React **calls your component function** to get a new element tree (the result of JSX). React then compares the new tree with the old one and only touches the DOM nodes that actually changed (the **commit** phase). The diffing algorithm itself (reconciliation, Fiber, keys) is covered in [React internals](#/frontend/middle/react-internals); this article answers the practical question: **when does a component re-render, how does React decide to skip work, and when does it become a problem**.

Re-rendering isn't bad by itself. Most components render very quickly, and if the result is identical the DOM isn't touched. Problems appear when:

- A tiny change (typing one character) re-renders **a large tree** (a 1,000-row table, a chart).
- Rendering includes **expensive computation** (filtering or sorting a big array).
- A re-render causes **effects to re-run** needlessly (refetching, resubscribing).

Because JS runs on one thread (see [Event loop](#/frontend/junior/event-loop)), a long render is a long task: the browser can't paint a new frame or handle input until it finishes. Symptoms: laggy typing, janky drag and drop, a poor INP score (see [Core Web Vitals](#/frontend/middle/web-performance)).
:::

:::vi
## 2. Vòng đời một lần cập nhật: trigger, render, commit

Mỗi lần UI thay đổi, React đi qua ba giai đoạn. Hiểu rõ ranh giới giữa chúng giúp bạn biết tối ưu vào đâu.

1. **Trigger (kích hoạt).** Có thứ gì đó yêu cầu cập nhật: lần mount đầu tiên (`root.render`), một `setState`/`dispatch`, một context provider nhận value mới, hoặc một store bên ngoài báo thay đổi qua `useSyncExternalStore`. Lúc này **chưa có gì được render**. React chỉ ghi một "update" vào hàng đợi của fiber tương ứng và lên lịch một lần render.
2. **Render.** React đi từ gốc xuống cây fiber. Với mỗi component **có việc phải làm**, nó gọi hàm component, chạy các hook theo thứ tự, nhận về element con, rồi so sánh với con cũ để biết cần thay đổi gì. Pha này **thuần túy tính toán**: không đụng DOM, và với concurrent rendering (React 18+) nó có thể bị tạm dừng, bỏ dở, hoặc chạy lại.
3. **Commit.** React áp toàn bộ thay đổi vào DOM **một lần, đồng bộ, không ngắt**: thêm/xóa/sửa node, gán ref, chạy `useLayoutEffect`. Sau khi trình duyệt có cơ hội vẽ, React chạy `useEffect`.

Hệ quả quan trọng: **chi phí "render lại" chủ yếu nằm ở pha render** (gọi hàm component và so sánh), không phải ở DOM. Một component render lại mà kết quả giống hệt thì commit gần như không làm gì, nhưng bạn vẫn trả tiền cho việc gọi hàm và so sánh cả cây con của nó. Tối ưu re-render là giảm số component phải đi qua pha render.
:::
:::en
## 2. The lifecycle of an update: trigger, render, commit

Every UI change goes through three stages. Knowing where one ends and the next begins tells you where to optimize.

1. **Trigger.** Something requests an update: the initial mount (`root.render`), a `setState`/`dispatch`, a context provider receiving a new value, or an external store signalling a change via `useSyncExternalStore`. At this point **nothing has rendered**. React just records an "update" in the corresponding fiber's queue and schedules a render.
2. **Render.** React walks the fiber tree from the root. For every component **that has work to do**, it calls the component function, runs its hooks in order, gets back child elements, and compares them with the old children to work out what changed. This phase is **pure computation**: no DOM, and with concurrent rendering (React 18+) it may be paused, abandoned or restarted.
3. **Commit.** React applies all changes to the DOM **at once, synchronously, without interruption**: inserting/removing/updating nodes, attaching refs, running `useLayoutEffect`. After the browser has had a chance to paint, React runs `useEffect`.

The important consequence: **the cost of "re-rendering" lives mostly in the render phase** (calling component functions and diffing), not in the DOM. A component that re-renders to an identical result makes commit do almost nothing, but you still pay for calling it and diffing its whole subtree. Optimizing re-renders means reducing how many components go through the render phase.
:::

```mermaid
flowchart LR
    T1["setState / dispatch"] --> Q["Update queued on fiber, render scheduled"]
    T2["Context value changed"] --> Q
    T3["External store changed"] --> Q
    Q --> R["Render phase: call components, diff children (interruptible)"]
    R --> C["Commit phase: mutate DOM, refs, layout effects (sync)"]
    C --> P["Browser paints"]
    P --> E["Passive effects: useEffect"]
```

:::vi
## 3. setState thực sự làm gì: hàng đợi, batching, bailout sớm

Khi bạn gọi `setCount(c => c + 1)`, các bước bên dưới là:

1. React tạo một object **update** chứa hàm (hoặc giá trị) bạn truyền vào, gán cho nó một mức ưu tiên (**lane**) dựa trên nguồn gốc: trong handler click là ưu tiên đồng bộ/cao, trong `startTransition` là ưu tiên transition.
2. Update được nối vào **hàng đợi của hook** `useState` đó trên fiber của component. State **chưa thay đổi**: biến `count` trong lần render hiện tại vẫn giữ giá trị cũ. Đây là lý do `console.log(count)` ngay sau `setCount` in ra giá trị cũ.
3. React đánh dấu fiber đó, và đánh dấu dọc đường từ fiber lên gốc rằng "bên dưới có việc", rồi lên lịch một lần render.
4. Nếu trong cùng một lượt (cùng handler, cùng microtask) còn `setState` khác, chúng cũng chỉ được nối vào hàng đợi. Từ React 18, cơ chế **automatic batching** gộp mọi update xảy ra trong cùng một lượt thành **một lần render duy nhất**, kể cả trong `setTimeout`, Promise hay handler gốc của DOM (trước React 18 chỉ gộp trong event handler của React).
5. Khi render tới component đó, `useState` lần lượt áp các update trong hàng đợi lên state cũ để ra state mới. Vì vậy ba lần `setCount(c => c + 1)` liên tiếp cho ra +3, còn ba lần `setCount(count + 1)` chỉ cho ra +1 (cả ba đều tính từ cùng một giá trị `count` cũ).

**Bailout sớm (eager bailout).** Nếu fiber đang không có update nào chờ, React có thể tính trước state mới ngay lúc bạn gọi `setState`. Nếu `Object.is(newState, oldState)` là đúng, React **không lên lịch render nào cả**. Nếu không tính trước được (đã có update khác đang chờ), React vẫn render component đó, rồi khi thấy state cuối cùng không đổi, nó bỏ qua phần con. Tài liệu React nói rõ: React *có thể* vẫn gọi component một lần trước khi bỏ qua, nên đừng dựa vào việc "không bao giờ gọi".

Đây cũng là lý do mutate rồi set lại cùng object không làm gì: `items.push(x); setItems(items)` → `Object.is(items, items)` đúng → bailout. React so sánh **tham chiếu**, không so sánh nội dung.
:::
:::en
## 3. What setState actually does: the queue, batching, early bailout

When you call `setCount(c => c + 1)`, here's what happens underneath:

1. React creates an **update** object holding the function (or value) you passed and assigns it a priority (**lane**) based on its origin: inside a click handler it's synchronous/high priority, inside `startTransition` it's transition priority.
2. The update is appended to **that `useState` hook's queue** on the component's fiber. State **hasn't changed yet**: the `count` variable in the current render still holds the old value. That's why `console.log(count)` right after `setCount` prints the old value.
3. React marks that fiber, and every fiber on the path up to the root as "has work below", then schedules a render.
4. Any other `setState` in the same turn (same handler, same microtask) is just appended too. Since React 18, **automatic batching** merges every update in the same turn into **a single render**, including inside `setTimeout`, Promises or native DOM handlers (before React 18 only React event handlers were batched).
5. When rendering reaches that component, `useState` applies the queued updates in order to the old state to get the new one. So three `setCount(c => c + 1)` calls give +3, while three `setCount(count + 1)` calls give +1 (all three compute from the same old `count`).

**Eager bailout.** If the fiber has no pending updates, React can compute the new state right when you call `setState`. If `Object.is(newState, oldState)` is true, React **doesn't schedule a render at all**. If it can't compute eagerly (another update is already pending), React still renders that component, and when it sees the final state didn't change it skips the children. The React docs are explicit: React *may* still call your component once before bailing out, so don't rely on "never called".

That's also why mutating and setting the same object does nothing: `items.push(x); setItems(items)` → `Object.is(items, items)` is true → bailout. React compares **references**, not contents.
:::

```jsx
function Counter() {
  const [count, setCount] = useState(0)

  function handleClick() {
    setCount(count + 1)        // queue: [count+1 = 1]
    setCount(count + 1)        // queue: [1, 1]        both read the same stale `count` (0)
    setCount((c) => c + 1)     // queue: [1, 1, c=>c+1]
    console.log(count)         // 0: state is only computed at the next render
  }
  // Next render processes the queue: 0 → 1 → 1 → 2. One render thanks to batching.
  return <button onClick={handleClick}>{count}</button>
}
```

:::vi
## 4. Vì sao con render lại khi cha render: cơ chế bailout của React

Quy tắc mặc định hay bị hiểu sai: **khi một component render, mọi con cháu của nó cũng render, bất kể props có đổi hay không**. Để thấy vì sao, hãy nhìn vào cách React quyết định có gọi một component hay không trong pha render. Với mỗi fiber, React kiểm tra theo thứ tự:

1. **Object props có phải chính object cũ không?** (so sánh tham chiếu `oldProps === newProps`, không phải từng prop).
2. **Context mà component đọc có đổi không?**
3. **Fiber này có update đang chờ không?** (state của chính nó).
4. **Kiểu component có giữ nguyên không?** (cùng hàm, cùng vị trí trong cây).

Nếu props là cùng một object, context không đổi, không có update, React **bailout**: không gọi hàm component, dùng lại các fiber con cũ. Hơn nữa, nếu cả cây con cũng không có việc gì, React bỏ qua toàn bộ cây con đó.

Mấu chốt ở bước 1: mỗi lần cha render, JSX `<Child a={1} />` được biên dịch thành một lời gọi tạo element **mới**, với một object props **mới** `{ a: 1 }`. Dù nội dung giống hệt, đó là object khác, nên kiểm tra ở bước 1 thất bại và `Child` bị gọi. Đó là nguồn gốc của quy tắc "cha render thì con render".

Ngược lại, nếu element con **không được tạo lại** (ví dụ nó được truyền vào qua `children` từ một component phía trên không render), React nhận được đúng object element cũ, props là cùng tham chiếu, và bailout tự xảy ra. Đây là cơ sở của kỹ thuật "children as props" ở mục 7.

Sơ đồ dưới đây tóm tắt quyết định cho một fiber, bao gồm cả nhánh `React.memo` mà ta sẽ xem ở mục tiếp theo.
:::
:::en
## 4. Why children re-render when the parent does: React's bailout mechanism

The default rule that people misread: **when a component renders, all of its descendants render too, whether or not their props changed**. To see why, look at how React decides whether to call a component during the render phase. For each fiber, React checks in order:

1. **Is the props object the very same object as before?** (a reference check `oldProps === newProps`, not prop by prop).
2. **Has any context the component reads changed?**
3. **Does this fiber have a pending update?** (its own state).
4. **Is the component type unchanged?** (same function, same position in the tree).

If props are the same object, no context changed and there's no update, React **bails out**: it doesn't call the component function and reuses the old child fibers. And if the whole subtree has no work either, React skips the subtree entirely.

The crux is step 1: every time a parent renders, the JSX `<Child a={1} />` compiles to a call that creates a **new** element with a **new** props object `{ a: 1 }`. Identical contents, different object, so the step 1 check fails and `Child` gets called. That's where "parent renders, child renders" comes from.

Conversely, if the child element is **not recreated** (e.g. it's passed in via `children` from a component higher up that didn't render), React receives the exact same element object, props are the same reference, and the bailout happens on its own. That's the basis of the "children as props" technique in section 7.

The diagram below summarizes the decision for one fiber, including the `React.memo` branch covered in the next section.
:::

```mermaid
flowchart TD
    A["Render reaches fiber"] --> B{"Same type as before?"}
    B -- "No" --> X["Unmount old subtree, mount new (state lost)"]
    B -- "Yes" --> C{"props object identical AND no context change AND no pending update?"}
    C -- "Yes" --> S["Bailout: skip call, reuse children"]
    C -- "No" --> D{"Wrapped in React.memo?"}
    D -- "No" --> R["Call component, diff its children"]
    D -- "Yes" --> E{"Shallow-equal props AND no own update AND no context change?"}
    E -- "Yes" --> S
    E -- "No" --> R
    S --> F{"Any pending work deeper in subtree?"}
    F -- "No" --> G["Skip entire subtree"]
    F -- "Yes" --> H["Descend only to fibers with work"]
```

:::vi
### Đi qua một ví dụ

Cây component: `App` (giữ state `query`) → `Header` (không props), `SearchBox` (nhận `query`), `List` (bọc `memo`, nhận `items` từ một hằng số module) → ba `Row`. Người dùng gõ một ký tự, `setQuery('a')` được gọi trong `App`.

| Component | Có render? | Lý do |
|---|---|---|
| `App` | Có | có update đang chờ trên fiber của nó |
| `Header` | Có | `App` render tạo element `<Header />` mới, props `{}` là object mới |
| `SearchBox` | Có | props mới, và `query` thật sự đổi |
| `List` (memo) | Không | so sánh nông: `items` vẫn là cùng mảng hằng số, không có prop nào khác |
| `Row` × 3 | Không | `List` bailout và không có việc nào bên dưới, cả cây con bị bỏ qua |

`Header` render lại dù không có gì thay đổi. Chừng nào nó rẻ, điều đó không đáng bận tâm. `List` là phần đắt và đã được bảo vệ đúng cách.
:::
:::en
### Walking through an example

Component tree: `App` (holds `query` state) → `Header` (no props), `SearchBox` (receives `query`), `List` (wrapped in `memo`, receives `items` from a module-level constant) → three `Row`s. The user types a character and `setQuery('a')` runs in `App`.

| Component | Renders? | Why |
|---|---|---|
| `App` | Yes | it has a pending update on its fiber |
| `Header` | Yes | `App` rendering creates a new `<Header />` element; props `{}` is a new object |
| `SearchBox` | Yes | new props, and `query` really changed |
| `List` (memo) | No | shallow compare: `items` is still the same constant array, no other props |
| `Row` × 3 | No | `List` bailed out and there's no work below, so the subtree is skipped |

`Header` re-renders even though nothing changed. As long as it's cheap, that's not worth worrying about. `List` is the expensive part and it's protected correctly.
:::

:::vi
## 5. Ba công cụ memoization và cách chúng so sánh

**`React.memo(Component, arePropsEqual?)`** thay kiểm tra "cùng object props" (bước 1 ở trên) bằng **so sánh nông**: với mỗi key trong props, so sánh giá trị cũ và mới bằng `Object.is`, đồng thời kiểm tra số key bằng nhau. Nếu tất cả bằng nhau, React bailout. Bạn có thể truyền hàm so sánh riêng làm tham số thứ hai, nhưng hàm đó phải so sánh **mọi** prop, kể cả hàm, nếu không bạn sẽ gặp stale closure.

`memo` chỉ chặn render do **cha**. Nó không chặn render do state của chính component, cũng không chặn render do context mà component đọc.

**`useMemo(fn, deps)`** lưu trong slot của hook trên fiber một cặp `[giá trị, deps]`. Ở mỗi lần render, React so sánh từng phần tử của mảng deps mới với deps cũ theo `Object.is`, theo đúng vị trí. Nếu tất cả bằng nhau, trả về giá trị cũ mà không gọi `fn`; nếu có một phần tử khác, gọi `fn`, lưu cặp mới.

**`useCallback(fn, deps)`** giống hệt nhưng lưu chính hàm `fn`: tương đương `useMemo(() => fn, deps)`. Lưu ý là hàm inline **vẫn được tạo mới** ở mỗi lần render (đó là JS bình thường); `useCallback` chỉ quyết định trả về hàm mới hay hàm cũ.

Ví dụ trạng thái của `useMemo(() => filter(items, q), [items, q])` qua các lần render:

| Lần render | `items` | `q` | So sánh deps | Gọi `filter`? | Kết quả |
|---|---|---|---|---|---|
| 1 | `A` | `''` | (lần đầu) | Có | `R1` |
| 2 | `A` | `''` | bằng, bằng | Không | `R1` (cùng tham chiếu) |
| 3 | `A` | `'x'` | bằng, khác | Có | `R2` |
| 4 | `A'` (mảng mới cùng nội dung) | `'x'` | khác, bằng | Có | `R3` |

Dòng 4 là cái bẫy hay gặp: nếu cha tạo mảng `items` mới ở mỗi render (ví dụ `data.map(...)` không được memo), `useMemo` phía dưới tính lại mọi lần và vô dụng. Memoization chỉ hiệu quả khi **toàn bộ chuỗi đầu vào** ổn định.

**Hệ quả thiết kế:** ba công cụ này đi cùng nhau. `React.memo` mà props là object/hàm tạo mới mỗi lần render thì so sánh luôn thất bại. `useCallback` cho một hàm truyền vào `<button onClick>` không giúp gì: `<button>` là thẻ DOM, không có `memo` nào để tận dụng, và bạn còn tốn chi phí so sánh deps.
:::
:::en
## 5. The three memoization tools and how they compare

**`React.memo(Component, arePropsEqual?)`** replaces the "same props object" check (step 1 above) with a **shallow comparison**: for each key in props, compare old and new values with `Object.is`, and check that the key counts match. If everything is equal, React bails out. You can pass your own comparison as the second argument, but it must compare **every** prop, functions included, or you'll get stale closures.

`memo` only blocks renders caused by the **parent**. It doesn't block renders from the component's own state, nor renders from a context the component reads.

**`useMemo(fn, deps)`** stores a `[value, deps]` pair in the hook's slot on the fiber. On every render, React compares each element of the new deps array with the old one by position, using `Object.is`. If all are equal it returns the old value without calling `fn`; if any differs it calls `fn` and stores the new pair.

**`useCallback(fn, deps)`** is identical but stores `fn` itself: equivalent to `useMemo(() => fn, deps)`. Note that the inline function **is still created** on every render (that's just JS); `useCallback` only decides whether to hand back the new one or the old one.

State of `useMemo(() => filter(items, q), [items, q])` across renders:

| Render | `items` | `q` | Deps comparison | Calls `filter`? | Result |
|---|---|---|---|---|---|
| 1 | `A` | `''` | (first) | Yes | `R1` |
| 2 | `A` | `''` | equal, equal | No | `R1` (same reference) |
| 3 | `A` | `'x'` | equal, differs | Yes | `R2` |
| 4 | `A'` (new array, same contents) | `'x'` | differs, equal | Yes | `R3` |

Row 4 is the common trap: if the parent creates a new `items` array every render (e.g. an unmemoized `data.map(...)`), the `useMemo` below recomputes every time and is useless. Memoization only works when **the whole chain of inputs** is stable.

**The design consequence:** these three tools work together. A `React.memo` component whose props are objects or functions recreated every render always fails the comparison. `useCallback` on a function passed to `<button onClick>` achieves nothing: `<button>` is a DOM element, there's no `memo` to benefit, and you pay for the deps comparison.
:::

```jsx
const Row = React.memo(function Row({ item, onSelect }) {
  return <li onClick={() => onSelect(item.id)}>{item.name}</li>
})

function List({ items, query }) {
  const [selected, setSelected] = useState(null)

  // Expensive: only recompute when items or query change
  const visible = useMemo(
    () => items.filter((i) => i.name.toLowerCase().includes(query.toLowerCase())),
    [items, query],
  )

  // Stable reference so memoized Row can skip re-rendering.
  // setSelected is guaranteed stable by React, so deps can be empty.
  const handleSelect = useCallback((id) => setSelected(id), [])

  return (
    <ul>
      {visible.map((item) => (
        <Row key={item.id} item={item} onSelect={handleSelect} />
      ))}
    </ul>
  )
}
```

:::vi
### Vì sao `memo` hay "không có tác dụng"

- Truyền **object/mảng literal**: `style={{ color: 'red' }}`, `options={[1, 2]}`. Mỗi lần render là object mới, `Object.is` thất bại.
- Truyền **arrow function inline**: `onClick={() => ...}`.
- Truyền **`children`**: JSX `<Card><p>Hi</p></Card>` tạo element mới mỗi lần, nên prop `children` luôn khác.
- Component đọc một **context** vừa đổi: context đi đường riêng, vượt qua `memo` (mục 6).
- Đầu vào phía trên không ổn định (dòng 4 của bảng trên): memo ở dưới không cứu được dữ liệu tạo mới ở trên.
:::
:::en
### Why `memo` often "doesn't work"

- Passing **object/array literals**: `style={{ color: 'red' }}`, `options={[1, 2]}`. A new object every render, so `Object.is` fails.
- Passing **inline arrow functions**: `onClick={() => ...}`.
- Passing **`children`**: JSX like `<Card><p>Hi</p></Card>` creates new elements each time, so the `children` prop always differs.
- The component reads a **context** that just changed: context takes its own path, past `memo` (section 6).
- Inputs further up aren't stable (row 4 above): memo below can't rescue data recreated above.
:::

:::vi
## 6. Context lan truyền thế nào

Context không đi theo đường "cha render thì con render". Khi một `<Ctx.Provider value={v}>` render với `value` mới:

1. React so sánh value mới với value cũ bằng `Object.is`. Nếu bằng nhau, không có gì xảy ra.
2. Nếu khác, React duyệt cây con của Provider để tìm mọi fiber **có đọc context đó** (qua `useContext` hoặc `use`).
3. Mỗi fiber tìm được bị đánh dấu là có việc phải làm, giống như có update riêng. Vì vậy chúng render lại **kể cả khi nằm dưới một component `memo` đã bailout**.

Hai hệ quả thực tế:

- `value={{ user, setUser }}` viết inline tạo object mới mỗi lần component chứa Provider render, nên **mọi consumer** render lại dù `user` không đổi. Cách sửa: `useMemo` cho value, hoặc tách thành hai context (một cho dữ liệu, một cho hàm cập nhật vốn ổn định).
- Một context khổng lồ chứa mọi thứ: đổi một trường làm toàn bộ consumer render lại, vì context không có cơ chế "chỉ subscribe một phần". Các thư viện như Zustand hay Redux dùng `useSyncExternalStore` với selector, so sánh kết quả selector để chỉ component thật sự bị ảnh hưởng mới render (xem [Quản lý state](#/frontend/middle/state-management)).
:::
:::en
## 6. How context propagates

Context doesn't follow the "parent renders, child renders" path. When a `<Ctx.Provider value={v}>` renders with a new `value`:

1. React compares the new value with the old one using `Object.is`. If equal, nothing happens.
2. If different, React walks the Provider's subtree to find every fiber **that reads that context** (via `useContext` or `use`).
3. Each fiber found is marked as having work, just like an update of its own. So they re-render **even if they sit below a `memo` component that bailed out**.

Two practical consequences:

- An inline `value={{ user, setUser }}` creates a new object whenever the component holding the Provider renders, so **every consumer** re-renders even if `user` didn't change. Fix: `useMemo` the value, or split into two contexts (one for data, one for the updater functions, which are stable).
- One giant context holding everything: changing one field re-renders every consumer, because context has no "subscribe to part of it" mechanism. Libraries like Zustand or Redux use `useSyncExternalStore` with selectors, comparing the selector result so only components actually affected re-render (see [State management](#/frontend/middle/state-management)).
:::

:::vi
## 7. Tối ưu không cần memo: sắp xếp lại cấu trúc

Trước khi với tới `memo`, hãy thử hai kỹ thuật thay đổi cấu trúc. Chúng dựa trực tiếp vào cơ chế bailout ở mục 4 và không tốn chi phí so sánh.

**Đẩy state xuống (move state down).** Nếu chỉ một phần nhỏ của trang cần state, tách phần đó thành component riêng. Update chỉ được nối vào fiber của component nhỏ đó, pha render bắt đầu từ đó, và các anh em của nó (như `HeavyChart`) không bị chạm tới vì cha chung không render.

**Nâng nội dung lên (children as props).** Component giữ state nhận phần nặng qua `children`. Element `<HeavyChart />` được tạo ở **cha của nó**, nơi không render lại khi state đổi. Khi `ScrollTracker` render, nó trả về `<div>{children}</div>` với `children` là **đúng object element cũ**, nên khi React tới fiber `HeavyChart`, props là cùng tham chiếu và bailout ở bước 1.
:::
:::en
## 7. Optimizing without memo: restructure

Before reaching for `memo`, try two structural techniques. They rely directly on the bailout mechanism from section 4 and cost nothing in comparisons.

**Move state down.** If only a small part of the page needs some state, extract that part into its own component. The update is queued only on that small component's fiber, the render starts there, and its siblings (like `HeavyChart`) are never touched because their common parent doesn't render.

**Lift content up (children as props).** The stateful component receives the heavy part via `children`. The `<HeavyChart />` element is created by **its parent**, which doesn't re-render when the state changes. When `ScrollTracker` renders, it returns `<div>{children}</div>` with `children` being **the exact same element object as before**, so when React reaches the `HeavyChart` fiber, props are the same reference and it bails out at step 1.
:::

```jsx
// ❌ Typing re-renders HeavyChart
function Page() {
  const [text, setText] = useState('')
  return (
    <>
      <input value={text} onChange={(e) => setText(e.target.value)} />
      <HeavyChart />
    </>
  )
}

// ✅ Move state down: only SearchBox re-renders while typing
function SearchBox() {
  const [text, setText] = useState('')
  return <input value={text} onChange={(e) => setText(e.target.value)} />
}
function Page2() {
  return (
    <>
      <SearchBox />
      <HeavyChart />
    </>
  )
}

// ✅ Children as props: ScrollTracker re-renders, but `children` is the same element object
function ScrollTracker({ children }) {
  const [y, setY] = useState(0)
  useEffect(() => {
    const onScroll = () => setY(window.scrollY)
    window.addEventListener('scroll', onScroll)
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return <div data-scroll={y}>{children}</div>
}
// <ScrollTracker><HeavyChart /></ScrollTracker>
```

:::vi
## 8. Ưu tiên cập nhật: transition và deferred value

Đôi khi phần nặng thật sự phải render lại (danh sách lọc theo từ khóa). Khi đó mục tiêu không phải là bớt render, mà là **không để nó chặn input**.

**`useTransition` / `startTransition`** (React 18+) đánh dấu update là ưu tiên thấp (transition lane). Cơ chế:

1. Người dùng gõ "a". Handler gọi `setText('a')` (ưu tiên cao) và `startTransition(() => setFilter('a'))` (ưu tiên thấp).
2. React render update ưu tiên cao trước, commit, input hiện "a" ngay.
3. React bắt đầu render update transition. Ở chế độ concurrent, nó làm việc theo từng lát nhỏ và **nhường main thread** định kỳ để trình duyệt xử lý input và vẽ.
4. Người dùng gõ tiếp "b" khi transition chưa xong. React **bỏ dở** lần render transition cũ (chưa commit nên DOM không bị ảnh hưởng), xử lý "ab" ưu tiên cao, rồi bắt đầu lại transition với "ab".

Kết quả: render không nhanh hơn, nhưng input không bao giờ bị chặn, và các kết quả trung gian bị bỏ qua thay vì được vẽ ra vô ích.

**`useDeferredValue(value)`** cho bạn một bản "trễ" của giá trị: trong lần render ưu tiên cao nó trả về giá trị cũ, rồi React lên lịch một lần render nền với giá trị mới. Hữu ích khi bạn không kiểm soát chỗ gọi `setState`. Phần nặng dùng bản trễ **phải được bọc `memo`**, nếu không nó vẫn render trong lần render ưu tiên cao vì cha render.

**Virtualization** (react-window, TanStack Virtual) giảm số component phải render: danh sách 10.000 dòng chỉ render những dòng đang hiển thị. Với danh sách dài, đây thường là tối ưu hiệu quả nhất, hơn hẳn `memo`.

**`key` ổn định**: dùng id thật thay vì index để React không tạo lại component khi danh sách đổi thứ tự (xem [React internals](#/frontend/middle/react-internals)).
:::
:::en
## 8. Prioritizing updates: transitions and deferred values

Sometimes the heavy part genuinely has to re-render (a list filtered by a query). Then the goal isn't fewer renders but **not letting them block input**.

**`useTransition` / `startTransition`** (React 18+) mark an update as low priority (the transition lane). How it works:

1. The user types "a". The handler calls `setText('a')` (high priority) and `startTransition(() => setFilter('a'))` (low priority).
2. React renders the high-priority update first and commits; the input shows "a" immediately.
3. React starts rendering the transition. In concurrent mode it works in small slices and **yields the main thread** periodically so the browser can handle input and paint.
4. The user types "b" before the transition finishes. React **abandons** the old transition render (not committed, so the DOM is unaffected), handles "ab" at high priority, then restarts the transition with "ab".

Result: rendering isn't faster, but input is never blocked, and intermediate results are discarded instead of being painted for nothing.

**`useDeferredValue(value)`** gives you a "lagging" copy of a value: during the high-priority render it returns the old value, then React schedules a background render with the new one. Handy when you don't control where `setState` is called. The heavy part that uses the deferred copy **must be wrapped in `memo`**, otherwise it still renders in the high-priority pass because its parent rendered.

**Virtualization** (react-window, TanStack Virtual) reduces how many components render: a 10,000-row list renders only the visible rows. For long lists this is usually the biggest single win, far more than `memo`.

**Stable `key`s**: use real ids instead of indexes so React doesn't recreate components when the list is reordered (see [React internals](#/frontend/middle/react-internals)).
:::

```mermaid
sequenceDiagram
    participant U as User
    participant R as React scheduler
    participant D as DOM
    U->>R: types a, urgent setText and transition setFilter
    R->>D: render and commit urgent update, input shows a
    R->>R: start transition render for filter a, yield every few ms
    U->>R: types b before transition finishes
    R->>R: abandon filter a render, nothing committed
    R->>D: commit urgent update, input shows ab
    R->>R: restart transition render for filter ab
    R->>D: commit filtered list for ab
```

```jsx
function Search({ items }) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const isStale = query !== deferredQuery

  return (
    <>
      <input value={query} onChange={(e) => setQuery(e.target.value)} />
      <div style={{ opacity: isStale ? 0.6 : 1 }}>
        {/* Must be memoized, otherwise it re-renders with the urgent update anyway */}
        <ResultList query={deferredQuery} items={items} />
      </div>
    </>
  )
}
const ResultList = React.memo(function ResultList({ query, items }) {
  return items.filter((i) => i.includes(query)).map((i) => <p key={i}>{i}</p>)
})
```

:::vi
## 9. Đo trước khi tối ưu

Đừng đoán. Quy trình nên làm:

1. **React DevTools → Profiler**: bấm record, thao tác, dừng. Mỗi "commit" là một cột; chọn một commit để xem flamegraph: component nào render (có màu), component nào không (xám), mất bao lâu. Bật tùy chọn "Record why each component rendered while profiling" để thấy **lý do**: props nào đổi, hook nào đổi, hay "The parent component rendered".
2. Đọc lý do để chọn cách sửa: "parent rendered" với props không đổi → cân nhắc đẩy state xuống, children as props, hoặc `memo`. "Props changed: onClick" → tham chiếu không ổn định ở phía cha. "Context changed" → tách context hoặc memo value.
3. Bật **"Highlight updates when components render"** để thấy trực quan vùng nào nháy lên khi thao tác.
4. **Chrome DevTools → Performance** để xem tổng thể: long task, thời gian scripting so với layout/paint. Đôi khi vấn đề không nằm ở React mà ở layout thrashing hay CSS nặng.
5. Đo bằng **production build**. Development build chậm hơn đáng kể vì có thêm kiểm tra, và StrictMode cố ý gọi component hai lần trong dev.

Sau khi sửa, đo lại để chắc chắn có cải thiện.
:::
:::en
## 9. Measure before optimizing

Don't guess. A sound workflow:

1. **React DevTools → Profiler**: record, interact, stop. Each "commit" is a bar; select one to see the flamegraph: which components rendered (colored), which didn't (grey), and how long they took. Enable "Record why each component rendered while profiling" to see **why**: which props changed, which hook changed, or "The parent component rendered".
2. Use the reason to pick a fix: "parent rendered" with unchanged props → consider moving state down, children as props, or `memo`. "Props changed: onClick" → an unstable reference in the parent. "Context changed" → split the context or memoize its value.
3. Turn on **"Highlight updates when components render"** to see which areas flash as you interact.
4. **Chrome DevTools → Performance** for the full picture: long tasks, scripting versus layout/paint. Sometimes the problem isn't React at all but layout thrashing or heavy CSS.
5. Measure a **production build**. The development build is noticeably slower because of extra checks, and StrictMode deliberately calls components twice in dev.

After a fix, measure again to confirm it helped.
:::

:::vi
## 10. React Compiler

**React Compiler** là công cụ build-time của team React, tự động thêm memoization vào component và hook. Nó phát hành bản ổn định vào cuối năm 2025 và chạy với React 17 trở lên (React 19 hỗ trợ trực tiếp, bản cũ hơn cần thêm package runtime). Hãy luôn nói "nếu dự án bật React Compiler", vì việc áp dụng phụ thuộc framework và cấu hình build của từng dự án.

**Nó làm gì bên dưới** (ở mức khái niệm): compiler phân tích từng component, xác định giá trị nào phụ thuộc vào props/state nào, rồi sinh code dùng một **bộ nhớ đệm theo từng component** (lưu trên fiber). Ở mỗi lần render, code sinh ra so sánh các đầu vào với lần trước và tái sử dụng kết quả cũ nếu không đổi, bao gồm cả các object, hàm, và **element JSX**. Vì element con được tái sử dụng đúng tham chiếu, React bailout ở bước 1 của mục 4 mà bạn không cần viết `memo`. Nó cũng memo ở mức chi tiết hơn bạn thường viết tay (từng đoạn JSX, không chỉ cả component).

Những điều nên biết khi phỏng vấn:

- Compiler chỉ tối ưu đúng khi code tuân theo **Rules of React**: component và hook là hàm thuần trong lúc render, không mutate props/state, gọi hook đúng quy tắc. Component vi phạm bị compiler bỏ qua (giữ nguyên, không tối ưu) chứ không được sửa giúp. Plugin ESLint của React giúp phát hiện các vi phạm này.
- Nó **không thay thế** việc hiểu re-render: virtualization, đẩy state xuống, tách context, tránh tính toán nặng trong render vẫn là việc của bạn.
- Với codebase đã bật compiler, phần lớn `useMemo`/`useCallback` viết tay trở nên thừa; trong codebase chưa bật, mọi điều trong bài vẫn áp dụng nguyên vẹn.
:::
:::en
## 10. The React Compiler

The **React Compiler** is a build-time tool from the React team that automatically adds memoization to components and hooks. It reached a stable release in late 2025 and works with React 17 and later (React 19 supports it directly; older versions need an extra runtime package). Always say "if the project has the React Compiler enabled", since adoption depends on each project's framework and build setup.

**What it does underneath** (conceptually): the compiler analyses each component, works out which values depend on which props/state, and generates code that uses a **per-component cache** (stored on the fiber). On each render, the generated code compares inputs with the previous ones and reuses old results when they haven't changed, including objects, functions and **JSX elements**. Because child elements are reused by reference, React bails out at step 1 of section 4 without you writing `memo`. It also memoizes at a finer grain than people usually do by hand (individual pieces of JSX, not just whole components).

What to know for interviews:

- The compiler only optimizes correctly when code follows the **Rules of React**: components and hooks are pure during render, don't mutate props/state, and call hooks properly. Components that break the rules are skipped (left as-is, unoptimized), not fixed. React's ESLint plugin helps catch these violations.
- It **doesn't replace** understanding re-renders: virtualization, moving state down, splitting context and keeping heavy computation out of render are still your job.
- In a codebase with the compiler enabled, most hand-written `useMemo`/`useCallback` becomes redundant; without it, everything in this article still applies.
:::

:::vi
## 11. Lỗi hay gặp

- **Bọc mọi thứ bằng `useMemo`/`useCallback`.** Mỗi hook tốn bộ nhớ và chi phí so sánh deps; code khó đọc hơn mà không nhanh hơn. Chỉ dùng khi đo thấy vấn đề hoặc khi cần tham chiếu ổn định cho một bên nhận thật sự so sánh.
- **Thiếu dependency.** `useCallback(() => save(form), [])` giữ mãi giá trị `form` cũ (stale closure). Bật ESLint rule `react-hooks/exhaustive-deps`.
- **Dùng `useMemo` cho side effect**, hoặc dựa vào nó để đảm bảo đúng logic. React có thể bỏ cache; `useMemo` chỉ là gợi ý hiệu năng.
- **Tạo component bên trong component.** `function Parent() { const Child = () => ...; return <Child /> }` khiến `Child` là hàm mới mỗi lần render; ở bước "same type?" React thấy kiểu khác, unmount/mount lại và mất state.
- **Mutate state rồi set lại cùng tham chiếu**: React bailout vì `Object.is` đúng, UI không cập nhật.
- **Value context viết inline** làm mọi consumer render lại.
- **Đo bằng dev build** rồi kết luận sai.
:::
:::en
## 11. Common mistakes

- **Wrapping everything in `useMemo`/`useCallback`.** Each hook costs memory and a deps comparison; code gets harder to read without getting faster. Use them when you've measured a problem or need a stable reference for a receiver that actually compares.
- **Missing dependencies.** `useCallback(() => save(form), [])` keeps the old `form` forever (a stale closure). Enable the ESLint rule `react-hooks/exhaustive-deps`.
- **Using `useMemo` for side effects**, or relying on it for correctness. React may discard the cache; `useMemo` is a performance hint only.
- **Defining components inside components.** `function Parent() { const Child = () => ...; return <Child /> }` makes `Child` a new function each render; at the "same type?" check React sees a different type, unmounts/remounts it and loses its state.
- **Mutating state and setting the same reference**: React bails out because `Object.is` is true, and the UI doesn't update.
- **Inline context values** re-rendering every consumer.
- **Measuring a dev build** and drawing the wrong conclusion.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Khi nào một component React render lại? / When does a React component re-render?</summary>

:::vi
Khi state của nó đổi, khi component cha render lại, khi context nó đọc đổi, hoặc khi một store bên ngoài nó subscribe báo thay đổi. Điểm hay bị nhầm là props: mặc định con render lại vì cha render, do JSX tạo object props mới mỗi lần nên kiểm tra "cùng object props" của React thất bại. Chỉ khi bọc `React.memo` React mới so sánh nông từng prop. Ngược lại, nếu element con được tái sử dụng đúng tham chiếu, như khi truyền qua `children`, React tự bailout.
:::
:::en
When its state changes, when its parent re-renders, when a context it reads changes, or when an external store it subscribes to signals a change. The usual confusion is props: by default a child re-renders because its parent did, since JSX creates a new props object each time and React's "same props object" check fails. Only with `React.memo` does React shallow-compare each prop. Conversely, if the child element is reused by reference, as when passed via `children`, React bails out on its own.
:::

</details>

<details>
<summary>Q2. Đoán kết quả: bấm nút một lần thì hiển thị số mấy, render mấy lần? / Predict: after one click, what number shows and how many renders happen?</summary>

```jsx
function Counter() {
  const [n, setN] = useState(0)
  const onClick = () => {
    setN(n + 1)
    setN(n + 1)
    setN((x) => x + 1)
    setTimeout(() => setN((x) => x + 1), 0)
  }
  return <button onClick={onClick}>{n}</button>
}
```

:::vi
Ba lệnh đồng bộ được nối vào hàng đợi và gộp thành một lần render: từ 0, `n + 1` cho 1, `n + 1` lại cho 1 vì `n` vẫn là 0 trong closure, `x => x + 1` cho 2. Màn hình hiện 2 sau lần render thứ nhất. Callback `setTimeout` chạy ở một task sau, tạo một update riêng: 2 thành 3, một lần render nữa. Tổng cộng hai lần render, cuối cùng hiện 3. Nếu trong timeout có nhiều `setN` thì từ React 18 chúng cũng được gộp làm một.
:::
:::en
The three synchronous calls are queued and batched into one render: from 0, `n + 1` gives 1, `n + 1` gives 1 again because `n` is still 0 in the closure, `x => x + 1` gives 2. The screen shows 2 after the first render. The `setTimeout` callback runs in a later task and creates its own update: 2 becomes 3, another render. Two renders in total, ending at 3. If the timeout contained several `setN` calls, since React 18 they'd be batched into one too.
:::

</details>

<details>
<summary>Q3. Em đã bọc React.memo nhưng component vẫn render lại. Vì sao? / I wrapped it in React.memo but it still re-renders. Why?</summary>

```jsx
const Card = React.memo(({ user, onEdit, style }) => { /* ... */ })

function Profile({ user }) {
  return <Card user={user} onEdit={() => edit(user.id)} style={{ padding: 8 }} />
}
```

:::vi
`memo` so sánh nông bằng `Object.is`. `onEdit` là arrow function mới và `style` là object mới ở mỗi lần render của `Profile`, nên so sánh luôn thấy props khác. Cách sửa: `useCallback` cho `onEdit` với deps `[user.id]`, đưa `style` ra hằng số ngoài component hoặc `useMemo`. Ngoài ra cần kiểm tra `Card` có đọc context vừa đổi hay nhận `children` không, và `user` có bị tạo object mới ở phía trên không. Em sẽ xác nhận bằng Profiler với tùy chọn ghi lý do render.
:::
:::en
`memo` shallow-compares with `Object.is`. `onEdit` is a new arrow function and `style` a new object on every `Profile` render, so the comparison always sees changed props. Fix: `useCallback` for `onEdit` with deps `[user.id]`, and move `style` to a constant outside the component or `useMemo` it. I'd also check whether `Card` reads a context that changed or receives `children`, and whether `user` is recreated further up. I'd confirm with the Profiler's record-why option.
:::

</details>

<details>
<summary>Q4. Ô tìm kiếm gõ bị giật vì danh sách 5.000 dòng bên dưới. Em xử lý thế nào? / A search box lags because of a 5,000-row list below it. How would you fix it?</summary>

:::vi
Đầu tiên em profile trên production build để xác nhận thời gian nằm ở render danh sách. Sau đó theo thứ tự: tách state của input để chỉ phần cần thiết render lại; virtualize danh sách để chỉ render vài chục dòng đang thấy, thường là cải thiện lớn nhất; `useMemo` cho bước lọc nếu nó nặng; và dùng `useDeferredValue` hoặc `startTransition` để input cập nhật ngay còn danh sách render ở ưu tiên thấp, có thể bị bỏ dở khi người dùng gõ tiếp. Danh sách dùng giá trị deferred phải được bọc `memo`. Nếu việc lọc quá nặng, em cân nhắc debounce hoặc lọc phía server.
:::
:::en
First I'd profile a production build to confirm the time is spent rendering the list. Then, in order: isolate the input's state so only what's needed re-renders; virtualize the list so only a few dozen visible rows render, usually the biggest win; `useMemo` the filtering if it's expensive; and use `useDeferredValue` or `startTransition` so the input updates immediately while the list renders at low priority and can be abandoned when the user keeps typing. The list using the deferred value must be wrapped in `memo`. If filtering is very heavy, I'd consider debouncing or filtering on the server.
:::

</details>

<details>
<summary>Q5. Vì sao kỹ thuật truyền children giúp tránh re-render? / Why does passing children avoid re-renders?</summary>

:::vi
Vì element trong `children` được tạo ở component cha phía trên, nơi không render lại khi state của component con đổi. Khi component giữ state render, nó trả về đúng object element cũ trong `children`. Lúc React tới fiber đó, nó thấy object props là cùng tham chiếu với lần trước, không có update và context không đổi, nên bailout mà không gọi hàm component. Đây là bailout mặc định của React, không cần `memo` hay so sánh thêm gì.
:::
:::en
Because the element in `children` is created by the parent higher up, which doesn't re-render when the child component's state changes. When the stateful component renders, it returns the exact same element object in `children`. When React reaches that fiber, it sees the props object is the same reference as last time, with no update and no context change, so it bails out without calling the component. That's React's default bailout, needing no `memo` or extra comparison.
:::

</details>

<details>
<summary>Q6. React Compiler là gì, có làm memo/useMemo trở nên lỗi thời? / What is the React Compiler, and does it make memo/useMemo obsolete?</summary>

:::vi
Đó là công cụ build-time phân tích component và sinh code memo tự động: mỗi component có một bộ đệm, so sánh đầu vào giữa các lần render và tái sử dụng giá trị, hàm, và cả element JSX khi không đổi, nhờ đó React bailout mà không cần `memo`. Với dự án đã bật, phần lớn `useMemo`/`useCallback` viết tay trở nên thừa. Nhưng nó yêu cầu code tuân theo Rules of React, chỗ nào vi phạm sẽ không được tối ưu. Nó cũng không giải quyết vấn đề cấu trúc như danh sách dài cần virtualization hay context quá lớn. Nên em vẫn cần hiểu re-render để đọc Profiler và thiết kế component hợp lý.
:::
:::en
It's a build-time tool that analyses components and generates memoization automatically: each component gets a cache, compares inputs between renders and reuses values, functions and even JSX elements when they haven't changed, so React bails out without `memo`. In projects that enable it, most hand-written `useMemo`/`useCallback` becomes redundant. But it requires code that follows the Rules of React; anything that breaks them won't be optimized. It also doesn't fix structural problems like long lists needing virtualization or an oversized context. So I still need to understand re-renders to read the Profiler and design components well.
:::

</details>

:::vi
## 13. Tóm tắt

- Một lần cập nhật đi qua trigger → render (gọi component, so sánh, có thể bị ngắt) → commit (đụng DOM, đồng bộ). Chi phí re-render chủ yếu ở pha render.
- `setState` chỉ nối update vào hàng đợi; React 18 gộp mọi update cùng lượt thành một lần render; giá trị giống hệt theo `Object.is` thì bailout.
- Cha render thì con render vì JSX tạo object props mới; element được tái sử dụng đúng tham chiếu (children as props) thì React tự bailout.
- `React.memo` so sánh props nông; `useMemo`/`useCallback` so sánh deps theo vị trí; chỉ hiệu quả khi cả chuỗi đầu vào ổn định.
- Context vượt qua `memo`: value inline hoặc context quá lớn làm mọi consumer render lại.
- Ưu tiên tối ưu cấu trúc và virtualization; dùng transition/deferred value để render nặng không chặn input.
- Luôn đo bằng React Profiler trên production build. React Compiler tự memo khi code tuân thủ Rules of React, nhưng không thay thế hiểu biết này.
:::
:::en
## 13. Summary

- An update goes trigger → render (call components, diff, interruptible) → commit (touch the DOM, synchronous). Re-render cost lives mostly in the render phase.
- `setState` only queues an update; React 18 batches every update in a turn into one render; an `Object.is`-identical value bails out.
- Parents re-render children because JSX creates new props objects; elements reused by reference (children as props) make React bail out on its own.
- `React.memo` shallow-compares props; `useMemo`/`useCallback` compare deps by position; they only work when the whole chain of inputs is stable.
- Context bypasses `memo`: inline values or oversized contexts re-render every consumer.
- Prefer structural fixes and virtualization; use transitions/deferred values so heavy renders don't block input.
- Always measure with the React Profiler on a production build. The React Compiler memoizes automatically for code that follows the Rules of React, but doesn't replace this understanding.
:::
