---
title_vi: "React bên trong: Virtual DOM, reconciliation, Fiber, key"
title_en: "React internals: Virtual DOM, reconciliation, Fiber, keys"
summary_vi: "Từ setState đến pixel trên màn hình, React làm gì? Bài này mổ xẻ element, cây Fiber và double buffering, vòng work loop beginWork/completeWork, thuật toán diff danh sách theo key (kèm bảng từng bước), cách hook được lưu trên fiber, ba bước con của pha commit, và cách concurrent rendering chia nhỏ, ngắt và ưu tiên công việc bằng lane."
summary_en: "What does React do between setState and pixels on screen? This article takes apart elements, the Fiber tree and double buffering, the beginWork/completeWork work loop, the keyed list diffing algorithm (with a step-by-step table), how hooks are stored on a fiber, the sub-steps of the commit phase, and how concurrent rendering slices, interrupts and prioritizes work with lanes."
tags: react, internals, virtual-dom, fiber, reconciliation, interview
---

:::vi
## 1. Vấn đề: cập nhật DOM bằng tay vừa khó vừa dễ sai

Thao tác DOM trực tiếp (`appendChild`, `textContent`, `classList`) có hai nhược điểm. Thứ nhất, code mệnh lệnh: bạn phải tự nhớ trạng thái hiện tại của DOM và viết từng bước chuyển sang trạng thái mới. Với UI có hàng chục trạng thái kết hợp, số đường chuyển tăng rất nhanh và DOM dễ lệch khỏi dữ liệu. Thứ hai, cập nhật DOM thiếu cẩn thận (đọc rồi ghi xen kẽ) có thể gây layout nhiều lần trong một frame (xem [Trình duyệt render trang](#/frontend/middle/browser-rendering)).

React cho bạn viết **khai báo (declarative)**: mô tả UI trông thế nào ứng với state hiện tại, `UI = f(state)`. Khi state đổi, React gọi lại `f`, so kết quả mới với kết quả cũ, rồi tự tìm ra tập thay đổi đủ nhỏ để áp vào DOM. Quá trình tìm ra thay đổi đó gọi là **reconciliation**.

Bài [React re-render và tối ưu](#/frontend/middle/react-rendering) trả lời câu hỏi "khi nào component render lại". Bài này trả lời "sau khi bạn gọi `setState`, bên trong React xảy ra những gì, theo thứ tự nào, và vì sao lại thiết kế như vậy". Hiểu phần này giúp bạn giải thích được các quy tắc tưởng như tùy tiện: vì sao key không nên là index, vì sao không gọi hook trong `if`, vì sao component phải thuần, và vì sao StrictMode gọi component hai lần.
:::
:::en
## 1. The problem: updating the DOM by hand is hard and error-prone

Manipulating the DOM directly (`appendChild`, `textContent`, `classList`) has two drawbacks. First, it's imperative: you must track the DOM's current state yourself and write each step to the new state. With a UI that has dozens of combined states, the number of transitions explodes and the DOM easily drifts away from the data. Second, careless DOM updates (interleaving reads and writes) can trigger several layouts in one frame (see [How browsers render](#/frontend/middle/browser-rendering)).

React lets you write **declaratively**: describe what the UI looks like for the current state, `UI = f(state)`. When state changes, React calls `f` again, compares the new result with the old one, and works out a small enough set of changes to apply to the DOM. Working out those changes is called **reconciliation**.

The article [React re-renders and optimization](#/frontend/middle/react-rendering) answers "when does a component re-render". This one answers "after you call `setState`, what happens inside React, in what order, and why was it designed that way". Understanding this explains rules that otherwise look arbitrary: why keys shouldn't be indexes, why hooks can't go inside an `if`, why components must be pure, and why StrictMode calls components twice.
:::

:::vi
## 2. Element và "Virtual DOM"

JSX được biên dịch thành lời gọi hàm (`jsx()` với JSX transform mới, trước đây là `React.createElement`). Kết quả là một **React element**: object JavaScript thuần, bất biến, mô tả "ở đây cần một node loại gì, với props gì". Element chỉ là **bản mô tả**, không phải DOM node và cũng không phải component instance. Tạo một element rẻ ngang tạo một object literal.

Trường `type` của element là thứ quyết định mọi thứ phía sau: nếu là chuỗi (`'button'`) thì đó là **host component**, ứng với một DOM node; nếu là hàm hoặc class thì đó là **component của bạn**, React sẽ gọi nó để lấy thêm element con. `$$typeof` là một Symbol dùng để đánh dấu "đây đúng là element do React tạo", giúp chặn kiểu tấn công chèn object giả từ JSON (JSON không chứa được Symbol).

**Virtual DOM** là cách gọi phổ biến cho cây element này cộng với cấu trúc nội bộ React giữ để so sánh (cây Fiber, phần 4). Hai hiểu lầm cần tránh:

- Virtual DOM **không tự nhiên nhanh hơn** DOM thật. Nó thêm một bước tính toán. Lợi ích là cho phép code khai báo mà vẫn có hiệu năng đủ tốt, và tách React khỏi môi trường cụ thể: cùng một reconciler chạy cho DOM (`react-dom`), React Native, hay renderer canvas. Phần "biết về DOM" chỉ nằm trong renderer.
- React không "render lại toàn bộ DOM". Nó gọi lại component để sinh cây element mới (rẻ), rồi chỉ sửa những DOM node thật sự khác.
:::
:::en
## 2. Elements and the "Virtual DOM"

JSX compiles to function calls (`jsx()` with the new JSX transform, `React.createElement` before that). The result is a **React element**: a plain, immutable JavaScript object describing "a node of this type, with these props, goes here". An element is only a **description**, not a DOM node and not a component instance. Creating one costs about as much as creating an object literal.

The element's `type` field drives everything downstream: a string (`'button'`) means a **host component** that maps to a DOM node; a function or class means **your component**, which React will call to get more child elements. `$$typeof` is a Symbol that marks "this really is an element created by React", which blocks attacks that inject fake element objects from JSON (JSON can't contain Symbols).

**Virtual DOM** is the popular name for this element tree plus the internal structures React keeps for comparison (the Fiber tree, section 4). Two misconceptions to avoid:

- The Virtual DOM **isn't inherently faster** than the real DOM. It adds a computation step. The benefit is declarative code with good-enough performance, and decoupling React from any specific host: the same reconciler drives the DOM (`react-dom`), React Native, or canvas renderers. Only the renderer knows about the DOM.
- React doesn't "re-render the whole DOM". It calls components again to produce a new element tree (cheap), then patches only the DOM nodes that actually differ.
:::

```jsx
// JSX
const el = <button className="primary" onClick={save}>Save</button>

// Roughly what it compiles to (new JSX transform)
import { jsx as _jsx } from 'react/jsx-runtime'
const el2 = _jsx('button', { className: 'primary', onClick: save, children: 'Save' })

// The element is just an object, roughly:
// { $$typeof: Symbol(react.transitional.element) /* name varies by version */,
//   type: 'button', key: null, props: { className: 'primary', onClick: save, children: 'Save' } }
```

:::vi
## 3. Bức tranh tổng thể: từ setState đến màn hình

Trước khi đi vào từng bộ phận, hãy nhìn toàn bộ đường đi của một cập nhật. React chia công việc thành bốn giai đoạn:

1. **Trigger:** một thứ gì đó yêu cầu cập nhật: lần render đầu (`root.render`), `setState`/`dispatch` của hook, hoặc context thay đổi.
2. **Schedule:** React gắn cho cập nhật một mức ưu tiên (**lane**), đánh dấu fiber cần làm việc, rồi nhờ **Scheduler** xếp lịch chạy. Chưa có component nào được gọi ở bước này.
3. **Render (reconciliation):** React duyệt cây fiber, gọi các component cần render, so sánh kết quả với cây cũ và **đánh dấu** những thay đổi cần làm. Pha này không chạm vào DOM, nên có thể bị dừng, chạy lại hoặc bỏ đi mà người dùng không thấy gì.
4. **Commit:** React áp mọi thay đổi đã đánh dấu vào DOM trong **một lần, đồng bộ**, rồi chạy effect. Sau đó trình duyệt vẽ.

Điểm thiết kế cốt lõi là **tách "tính toán" khỏi "áp dụng"**. Vì tính toán không có side effect, React được tự do lên lịch cho nó (chia nhỏ, ưu tiên, hủy). Vì áp dụng diễn ra một lần, DOM không bao giờ ở trạng thái nửa cũ nửa mới. Sơ đồ dưới đây tóm tắt luồng này.
:::
:::en
## 3. The big picture: from setState to the screen

Before looking at each part, let's see the whole path of an update. React splits the work into four stages:

1. **Trigger:** something requests an update: the initial render (`root.render`), a hook's `setState`/`dispatch`, or a context change.
2. **Schedule:** React assigns the update a priority (a **lane**), marks which fibers have work, and asks the **Scheduler** to run it. No component is called yet.
3. **Render (reconciliation):** React walks the fiber tree, calls the components that need rendering, compares the results with the old tree and **flags** the changes to make. This phase never touches the DOM, so it can be paused, restarted or thrown away without the user seeing anything.
4. **Commit:** React applies all flagged changes to the DOM **in one synchronous pass**, then runs effects. Then the browser paints.

The core design decision is **separating "computing" from "applying"**. Because computing has no side effects, React is free to schedule it (slice it, prioritize it, cancel it). Because applying happens in one go, the DOM is never half old and half new. The diagram below summarizes this flow.
:::

```mermaid
flowchart LR
    T["Trigger: setState, root.render, context change"] --> S["Schedule: assign lane, mark fibers, ask Scheduler"]
    S --> R["Render phase: call components, diff, flag changes"]
    R -- "interrupted by urgent update" --> S
    R --> C["Commit phase: apply DOM mutations in one pass"]
    C --> E["Layout effects, then browser paint, then passive effects"]
    E -- "effects may call setState" --> T
```

:::vi
## 4. Fiber: cấu trúc dữ liệu đứng sau mọi thứ

Trước React 16, reconciler ("stack reconciler") duyệt cây bằng **đệ quy**. Đệ quy dùng call stack của JS engine, mà call stack thì không thể "tạm dừng rồi quay lại sau". Khi đã bắt đầu render một cây lớn, React phải đi hết, có thể chặn main thread hàng trăm mili-giây: rơi frame, gõ phím bị trễ (xem [Event loop](#/frontend/junior/event-loop) để hiểu vì sao một task dài làm trang đơ).

**Fiber** (React 16) viết lại reconciler với ý tưởng: tự quản lý "call stack" bằng object trên heap. Mỗi component instance hoặc DOM node tương ứng với một **fiber**, chứa:

- `type`, `key`: định danh, lấy từ element.
- `pendingProps` / `memoizedProps`: props mới nhận và props của lần render trước.
- `memoizedState`: với function component, đây là đầu danh sách hook (phần 7).
- `stateNode`: DOM node thật (với host component) hoặc instance (với class).
- `child`, `sibling`, `return`: con đầu tiên, anh em kế tiếp, và cha. Cây được lưu thành **danh sách liên kết**, không phải mảng con.
- `flags`: việc cần làm ở pha commit (Placement, Update, ChildDeletion...).
- `lanes`, `childLanes`: fiber này, và cây con của nó, có cập nhật đang chờ ở mức ưu tiên nào.
- `alternate`: fiber tương ứng ở cây còn lại.

Vì mỗi bước duyệt chỉ cần con trỏ tới fiber hiện tại, React có thể dừng ở bất kỳ fiber nào, nhường main thread, rồi tiếp tục từ đúng fiber đó. Đây là nền tảng của mọi tính năng concurrent sau này.

**Double buffering.** React giữ hai cây fiber. Cây **current** ứng với những gì đang hiển thị. Cây **work-in-progress** được dựng trong pha render, mỗi fiber của nó nối với fiber current tương ứng qua `alternate`, và React tái sử dụng object cũ thay vì cấp phát mới. Khi commit xong, React chỉ cần đổi con trỏ `root.current` sang cây work-in-progress. Nếu render bị hủy giữa chừng, cây current vẫn nguyên vẹn, người dùng không bao giờ thấy UI dở dang.

Sơ đồ dưới đây là cây fiber của `<App>` chứa `<Header>` và `<List>` với hai `<li>`. Chú ý mỗi cha chỉ trỏ tới **con đầu tiên**; các con sau được nối bằng `sibling`, và mọi con trỏ ngược về cha bằng `return`.
:::
:::en
## 4. Fiber: the data structure behind everything

Before React 16, the reconciler (the "stack reconciler") walked the tree **recursively**. Recursion uses the JS engine's call stack, and the call stack can't be "paused and resumed later". Once React started rendering a large tree it had to finish, potentially blocking the main thread for hundreds of milliseconds: dropped frames, laggy typing (see [Event loop](#/frontend/junior/event-loop) for why one long task freezes the page).

**Fiber** (React 16) rewrote the reconciler around one idea: manage its own "call stack" as objects on the heap. Each component instance or DOM node corresponds to a **fiber**, holding:

- `type`, `key`: identity, taken from the element.
- `pendingProps` / `memoizedProps`: the newly received props and the props from the previous render.
- `memoizedState`: for function components, the head of the hook list (section 7).
- `stateNode`: the real DOM node (for host components) or the instance (for classes).
- `child`, `sibling`, `return`: first child, next sibling and parent. The tree is stored as a **linked structure**, not as arrays of children.
- `flags`: work to do in the commit phase (Placement, Update, ChildDeletion...).
- `lanes`, `childLanes`: which priorities of pending updates this fiber, and its subtree, have.
- `alternate`: the matching fiber in the other tree.

Because each step of the walk only needs a pointer to the current fiber, React can stop at any fiber, yield the main thread, and resume from exactly that fiber. That's the foundation for every concurrent feature that came later.

**Double buffering.** React keeps two fiber trees. The **current** tree matches what's on screen. The **work-in-progress** tree is built during the render phase; each of its fibers links to its current counterpart via `alternate`, and React reuses the old objects instead of allocating new ones. Once the commit is done, React just points `root.current` at the work-in-progress tree. If a render is abandoned midway, the current tree is untouched and users never see a half-finished UI.

The diagram below is the fiber tree for an `<App>` containing a `<Header>` and a `<List>` with two `<li>`s. Note that each parent points only to its **first child**; later children are chained with `sibling`, and every child points back to its parent with `return`.
:::

```mermaid
flowchart TD
    Root["HostRoot"] -- "child" --> App["App"]
    App -- "child" --> Header["Header"]
    Header -- "sibling" --> List["List"]
    List -- "child" --> LiA["li key=a"]
    LiA -- "sibling" --> LiB["li key=b"]
    Header -. "return" .-> App
    List -. "return" .-> App
    LiA -. "return" .-> List
    LiB -. "return" .-> List
    App -. "return" .-> Root
```

```js
// Simplified shape of a fiber (not the real field list)
const fiber = {
  type: TodoRow,          // function, class, or host string like 'div'
  key: 't1',
  pendingProps: { todo }, // props for this render
  memoizedProps: null,    // props used in the last committed render
  memoizedState: null,    // head of the hooks linked list for function components
  stateNode: null,        // DOM node for host components
  child: null,            // first child fiber
  sibling: null,          // next sibling fiber
  return: null,           // parent fiber
  flags: 0,               // what to do in commit: Placement, Update, ChildDeletion...
  lanes: 0,               // pending update priorities on this fiber
  childLanes: 0,          // pending update priorities somewhere below
  alternate: null,        // the matching fiber in the other tree (current <-> work-in-progress)
}
```

:::vi
## 5. Work loop: React duyệt cây như thế nào

Pha render là một vòng lặp, mỗi vòng xử lý một **đơn vị công việc** (một fiber). Mỗi fiber đi qua hai bước:

- **`beginWork` (đi xuống):** "fiber này cần làm gì?". Với function component, React gọi hàm component để lấy element con. Với host component như `div`, React lấy `children` từ props. Sau đó React **reconcile** danh sách element con với các fiber con cũ (phần 6), tạo hoặc tái sử dụng fiber con, rồi trả về con đầu tiên để làm tiếp.
- **`completeWork` (đi lên):** khi một fiber không còn con nào cần làm, React "hoàn tất" nó. Với host component, đây là lúc tạo DOM node (lần mount) hoặc tính danh sách thuộc tính thay đổi (lần update). DOM node mới được tạo **ngoài màn hình**, chưa gắn vào document. React cũng gộp `flags` của cây con lên cha để pha commit biết nhánh nào có việc.

Thứ tự duyệt là duyệt sâu (depth-first): đi xuống `child` khi có thể; hết con thì complete rồi sang `sibling`; hết anh em thì quay lên `return` và complete cha. Với cây ở sơ đồ phần 4, thứ tự là:

| Bước | Thao tác | Fiber | Ghi chú |
|---|---|---|---|
| 1 | begin | App | gọi `App()`, tạo fiber Header và List |
| 2 | begin | Header | gọi `Header()`, không có con |
| 3 | complete | Header | không có con, complete ngay, sang sibling |
| 4 | begin | List | gọi `List()`, tạo hai fiber li |
| 5 | begin | li a | host component, con chỉ là text |
| 6 | complete | li a | tạo hoặc cập nhật DOM node, sang sibling |
| 7 | begin | li b | |
| 8 | complete | li b | hết anh em, đi lên |
| 9 | complete | List | gộp flags của hai li |
| 10 | complete | App | hết, quay về root, pha render xong |

Giữa hai bước bất kỳ trong bảng, React có thể dừng lại. Ở chế độ đồng bộ, vòng lặp chạy một mạch tới hết. Ở chế độ concurrent, sau mỗi đơn vị công việc React hỏi Scheduler `shouldYield()`: nếu đã hết lát thời gian, nó thoát vòng lặp, giữ lại con trỏ tới fiber kế tiếp và hẹn chạy tiếp ở một task sau.

**Bailout: lý do React không render cả cây.** Trong `beginWork`, nếu fiber không có cập nhật đang chờ (`lanes` không chứa lane đang render), props giữ **cùng tham chiếu** (`oldProps === newProps`) và context không đổi, React bỏ qua việc gọi component. Nếu thêm `childLanes` cũng rỗng, React bỏ qua **cả cây con**. Đây là lý do `setState` ở một component sâu bên dưới chỉ render lại nhánh đó: các tổ tiên chỉ có `childLanes` được đánh dấu, nên React đi xuyên qua chúng mà không gọi lại.

Lưu ý: khi cha render lại, JSX của nó tạo **object props mới** cho mọi con, nên so sánh tham chiếu thất bại và con render lại theo. `React.memo` đổi phép so sánh này thành so sánh nông từng prop. Một mẹo khác dựa trên cùng cơ chế: truyền component qua `children` — element được tạo ở component ngoài, nên khi component giữa đổi state, `children` vẫn là cùng object và nhánh đó được bailout.
:::
:::en
## 5. The work loop: how React walks the tree

The render phase is a loop; each iteration processes one **unit of work** (one fiber). Each fiber goes through two steps:

- **`beginWork` (going down):** "what does this fiber need?". For a function component, React calls the component function to get child elements. For a host component like `div`, React takes `children` from props. Then React **reconciles** the child elements against the old child fibers (section 6), creating or reusing child fibers, and returns the first child to work on next.
- **`completeWork` (going up):** when a fiber has no more children to process, React "completes" it. For a host component, this is when the DOM node is created (on mount) or the list of changed attributes is computed (on update). New DOM nodes are created **off-screen**, not yet attached to the document. React also bubbles the subtree's `flags` up to the parent so the commit phase knows which branches have work.

The order is depth-first: go down `child` whenever possible; with no children, complete and move to `sibling`; with no siblings, go up via `return` and complete the parent. For the tree in section 4's diagram, the order is:

| Step | Action | Fiber | Notes |
|---|---|---|---|
| 1 | begin | App | call `App()`, create Header and List fibers |
| 2 | begin | Header | call `Header()`, no children |
| 3 | complete | Header | no children, complete right away, go to sibling |
| 4 | begin | List | call `List()`, create two li fibers |
| 5 | begin | li a | host component, child is just text |
| 6 | complete | li a | create or update the DOM node, go to sibling |
| 7 | begin | li b | |
| 8 | complete | li b | no siblings, go up |
| 9 | complete | List | bubble up both li flags |
| 10 | complete | App | done, back at root, render phase finished |

React may stop between any two steps in the table. In synchronous mode the loop runs straight to the end. In concurrent mode, after each unit of work React asks the Scheduler `shouldYield()`: if the time slice is used up, it exits the loop, keeps a pointer to the next fiber and schedules itself to continue in a later task.

**Bailout: why React doesn't render the whole tree.** In `beginWork`, if a fiber has no pending update (its `lanes` don't include the lane being rendered), its props are the **same reference** (`oldProps === newProps`) and context hasn't changed, React skips calling the component. If `childLanes` is also empty, React skips **the entire subtree**. That's why `setState` deep in the tree only re-renders that branch: the ancestors only have `childLanes` marked, so React passes through them without calling them.

Note: when a parent re-renders, its JSX creates **new props objects** for every child, so the reference check fails and the children re-render too. `React.memo` replaces that check with a shallow comparison of each prop. Another trick relies on the same mechanism: passing components through `children`. The element is created in the outer component, so when the middle component's state changes, `children` is still the same object and that branch bails out.
:::

:::vi
## 6. Reconciliation: diff một node và diff danh sách

So sánh hai cây bất kỳ để tìm chuỗi biến đổi tối thiểu là bài toán rất tốn kém (các thuật toán tổng quát có độ phức tạp khoảng O(n³)). React dùng một **heuristic O(n)**, chỉ so sánh các node ở **cùng vị trí, cùng cấp**, dựa trên hai giả định:

**Giả định 1: hai element khác `type` sinh ra hai cây khác hẳn nhau.** Nếu ở cùng vị trí, `<div>` đổi thành `<section>`, hay `<UserCard>` đổi thành `<AdminCard>`, React không cố so sánh bên trong: nó **xóa toàn bộ cây con cũ** (chạy cleanup của effect, mất toàn bộ state, DOM bị gỡ) và **mount cây mới**. React cũng không bao giờ nhận ra một cây con được "chuyển sang cha khác": với nó đó là xóa ở chỗ này và tạo mới ở chỗ kia.

**Giả định 2: `key` cho biết phần tử nào là phần tử nào giữa các lần render** trong một danh sách con.

Quy tắc với một node:
- Cùng `type` thẻ DOM: giữ DOM node, chỉ ghi các thuộc tính thay đổi, rồi tiếp tục với con.
- Cùng `type` component: giữ fiber (và state), truyền props mới, render lại.
- Khác `type` hoặc khác `key`: xóa và tạo lại.

Hệ quả quan trọng: **state gắn với vị trí trong cây (và key), không gắn với biến hay component trong code**. Hai `<Counter />` render ở cùng vị trí qua `isA ? <Counter /> : <Counter />` sẽ dùng chung state, vì với React đó là cùng chỗ, cùng type.

**Thuật toán diff danh sách con.** Khi con là một mảng, React (hàm `reconcileChildrenArray` trong mã nguồn) không so sánh mọi cặp. Nó làm như sau:

1. **Lượt 1, đi song song:** duyệt mảng mới và danh sách fiber cũ cùng lúc theo vị trí. Nếu key ở vị trí đó khớp, tái sử dụng fiber và cập nhật. Gặp key đầu tiên không khớp thì dừng lượt này. Trường hợp phổ biến nhất (chỉ sửa nội dung, không đổi thứ tự) xong ngay ở đây.
2. Nếu mảng mới đã hết: xóa các fiber cũ còn lại. Nếu fiber cũ đã hết: tạo fiber mới cho phần còn lại (thêm vào cuối rất rẻ).
3. **Lượt 2, dùng Map:** đưa các fiber cũ còn lại vào một `Map` theo key (hoặc theo index nếu không có key). Duyệt tiếp mảng mới, tra Map để tìm fiber cũ cùng key; tìm thấy thì tái sử dụng và xóa khỏi Map.
4. **Quyết định di chuyển** bằng biến `lastPlacedIndex` (vị trí cũ lớn nhất đã giữ nguyên). Với mỗi phần tử tái sử dụng: nếu vị trí cũ của nó **nhỏ hơn** `lastPlacedIndex`, đánh dấu Placement (phải di chuyển DOM node); nếu không, giữ nguyên chỗ và cập nhật `lastPlacedIndex`.
5. Fiber nào còn trong Map là không còn dùng: đánh dấu xóa.

Ví dụ: `[A, B, C, D]` thành `[B, C, D, A]` (chuyển A xuống cuối). Lượt 1 dừng ngay vì vị trí 0 cũ là A, mới là B. Map = `{A:0, B:1, C:2, D:3}`.

| Phần tử mới | Vị trí cũ | lastPlacedIndex trước | Quyết định | lastPlacedIndex sau |
|---|---|---|---|---|
| B | 1 | 0 | giữ nguyên | 1 |
| C | 2 | 1 | giữ nguyên | 2 |
| D | 3 | 2 | giữ nguyên | 3 |
| A | 0 | 3 | **di chuyển** | 3 |

Chỉ một DOM node bị di chuyển. Nhưng chiều ngược lại, `[A, B, C, D]` thành `[D, A, B, C]` (đưa D lên đầu): D có vị trí cũ 3 nên giữ nguyên và `lastPlacedIndex = 3`; sau đó A (0), B (1), C (2) đều nhỏ hơn 3 nên **cả ba bị đánh dấu di chuyển**. Thuật toán chỉ nhìn một chiều, nên đưa một phần tử từ cuối lên đầu tốn nhiều thao tác hơn cần thiết. Đây là đánh đổi có chủ ý: đơn giản, O(n), và đủ tốt cho đa số trường hợp.
:::
:::en
## 6. Reconciliation: diffing one node and diffing lists

Computing the minimal transformation between two arbitrary trees is very expensive (general algorithms are around O(n³)). React uses an **O(n) heuristic** that only compares nodes at the **same position and level**, based on two assumptions:

**Assumption 1: two elements of different `type` produce entirely different trees.** If, at the same position, a `<div>` becomes a `<section>`, or `<UserCard>` becomes `<AdminCard>`, React doesn't try to compare inside: it **deletes the whole old subtree** (running effect cleanups, losing all state, removing the DOM) and **mounts the new one**. React also never notices that a subtree "moved to another parent": to React that's a deletion here and a fresh creation there.

**Assumption 2: a `key` tells React which child is which across renders** within a list of children.

Rules for a single node:
- Same DOM element `type`: keep the DOM node, write only the changed attributes, then continue into the children.
- Same component `type`: keep the fiber (and its state), pass new props, re-render.
- Different `type` or different `key`: delete and recreate.

A key consequence: **state is tied to a position in the tree (and key), not to a variable or a component in your code**. Two `<Counter />`s rendered at the same spot via `isA ? <Counter /> : <Counter />` share state, because to React it's the same place and the same type.

**The child list diffing algorithm.** When the children are an array, React (the `reconcileChildrenArray` function in the source) doesn't compare every pair. It does this:

1. **Pass 1, walk in parallel:** walk the new array and the old fiber list together by position. If the key at that position matches, reuse the fiber and update it. At the first key mismatch, stop this pass. The most common case (content edits, no reordering) finishes right here.
2. If the new array ran out: delete the remaining old fibers. If the old fibers ran out: create fibers for the rest (appending is very cheap).
3. **Pass 2, use a Map:** put the remaining old fibers in a `Map` by key (or by index if there are no keys). Continue through the new array, looking up the old fiber with the same key; if found, reuse it and remove it from the Map.
4. **Decide moves** with a `lastPlacedIndex` variable (the largest old index kept in place so far). For each reused item: if its old index is **smaller** than `lastPlacedIndex`, flag it as Placement (its DOM node must move); otherwise leave it in place and update `lastPlacedIndex`.
5. Any fiber still in the Map is no longer used: flag it for deletion.

Example: `[A, B, C, D]` becomes `[B, C, D, A]` (A moves to the end). Pass 1 stops immediately because old position 0 is A and new is B. Map = `{A:0, B:1, C:2, D:3}`.

| New item | Old index | lastPlacedIndex before | Decision | lastPlacedIndex after |
|---|---|---|---|---|
| B | 1 | 0 | keep in place | 1 |
| C | 2 | 1 | keep in place | 2 |
| D | 3 | 2 | keep in place | 3 |
| A | 0 | 3 | **move** | 3 |

Only one DOM node moves. But the other direction, `[A, B, C, D]` to `[D, A, B, C]` (D moves to the front): D has old index 3, so it stays and `lastPlacedIndex = 3`; then A (0), B (1), C (2) are all below 3, so **all three get flagged as moves**. The algorithm only looks in one direction, so moving an item from the end to the front costs more operations than necessary. This is a deliberate trade-off: simple, O(n), and good enough for most cases.
:::

```jsx
function Form({ isEditing }) {
  return (
    <div>
      {/* Same position, same type: React keeps the input's DOM node and its typed value */}
      {isEditing ? <input placeholder="Edit" /> : <input placeholder="View" />}
    </div>
  )
}

// Force a fresh instance (reset all state) by changing the key
<ProfileForm key={userId} userId={userId} />
```

:::vi
## 7. Key: vì sao không nên dùng index

Từ thuật toán ở phần 6, ta thấy key là **danh tính** của phần tử. Key phải **ổn định** (không đổi giữa các lần render), **duy nhất trong cùng danh sách anh em** (không cần duy nhất toàn cục), và lý tưởng là id thật của dữ liệu.

Hãy xem điều gì xảy ra khi thêm "X" vào đầu danh sách `[A, B]` với **index làm key**:

| Key | Fiber cũ (state) | Dữ liệu mới | React nghĩ gì |
|---|---|---|---|
| 0 | A, ô input đang gõ "ghi chú A" | X | cùng key 0: cập nhật props A thành X, **giữ state** |
| 1 | B | A | cùng key 1: cập nhật props B thành A |
| 2 | (không có) | B | key mới: tạo fiber mới |

Kết quả: dòng hiển thị X lại chứa ô input "ghi chú A" (state dính sai dòng), và React cập nhật cả ba dòng thay vì chỉ chèn một. Với key là id, lượt 1 dừng ngay (key `x` khác `a`), Map tìm lại đúng A và B, chúng giữ nguyên chỗ và chỉ có X được tạo mới.

Index chỉ an toàn khi danh sách tĩnh: không thêm vào giữa/đầu, không xóa, không sắp xếp lại, và các dòng không có state riêng. Key tạo ngẫu nhiên mỗi lần render (`key={Math.random()}`) còn tệ hơn: không key nào khớp, mọi phần tử bị xóa và mount lại ở **mỗi** lần render, mất focus và state, tốn công tạo lại DOM.

`key` cũng dùng được ngoài danh sách: đổi `key` là cách chính thống để **reset state** của một component, vì key khác nghĩa là danh tính khác, React xóa fiber cũ và tạo fiber mới.
:::
:::en
## 7. Keys: why not use the index

From the algorithm in section 6, a key is an item's **identity**. Keys must be **stable** (unchanged across renders), **unique among siblings** (not globally), and ideally the data's real id.

Let's see what happens when "X" is prepended to `[A, B]` with **index keys**:

| Key | Old fiber (state) | New data | What React thinks |
|---|---|---|---|
| 0 | A, input containing "note A" | X | same key 0: update props from A to X, **keep the state** |
| 1 | B | A | same key 1: update props from B to A |
| 2 | (none) | B | new key: create a new fiber |

Result: the row showing X now holds the "note A" input (state stuck to the wrong row), and React updates all three rows instead of inserting one. With id keys, pass 1 stops immediately (key `x` vs `a`), the Map finds A and B again, they stay in place, and only X is created.

Index keys are only safe for static lists: no insertions at the start/middle, no deletions, no reordering, and rows without their own state. Keys generated randomly on each render (`key={Math.random()}`) are worse still: no key ever matches, so every item is deleted and remounted on **every** render, losing focus and state and rebuilding the DOM.

`key` also works outside lists: changing a `key` is the idiomatic way to **reset a component's state**, because a different key means a different identity, so React deletes the old fiber and creates a new one.
:::

```jsx
// ❌ Prepending a todo shifts every index: each row's input state now belongs to a different todo
{todos.map((t, i) => <TodoRow key={i} todo={t} />)}

// ✅ Stable identity from the data
{todos.map((t) => <TodoRow key={t.id} todo={t} />)}
```

:::vi
## 8. Hook được lưu ở đâu và setState thực sự làm gì

Function component chỉ là một hàm, chạy xong là biến cục bộ mất. Vậy `useState` nhớ giá trị ở đâu? Câu trả lời: trên **fiber**. `fiber.memoizedState` trỏ tới hook đầu tiên, mỗi hook là một object `{ memoizedState, queue, next }`, nối với nhau thành **danh sách liên kết theo thứ tự gọi**.

Khi React render một function component:
1. React đặt "component đang render" là fiber này và chọn một **dispatcher**: lần mount dùng bộ hook "tạo mới", lần update dùng bộ hook "đọc lại".
2. Mỗi lần gọi `useState`/`useEffect`/`useMemo`..., React lấy **hook kế tiếp** trong danh sách. Lần mount: tạo hook mới, nối vào cuối. Lần update: đi song song với danh sách hook của fiber current, hook thứ n lấy dữ liệu từ hook thứ n cũ.
3. Hàm component return, React gỡ dispatcher. Gọi hook ngoài component lúc này sẽ báo lỗi.

Vì hook được nhận diện **chỉ bằng thứ tự**, gọi hook trong điều kiện làm lệch danh sách. Ví dụ lần đầu `cond = true`:

| Thứ tự gọi | Lần 1 (cond = true) | Lần 2 (cond = false) | Hook cũ React ghép vào |
|---|---|---|---|
| 1 | `useState(name)` | `useState(name)` | hook 1: đúng |
| 2 | `useState(age)` trong `if` | `useEffect(...)` | hook 2 (state age): **sai loại** |
| 3 | `useEffect(...)` | (hết) | hook 3 thừa ra |

React phát hiện số hook khác nhau và báo lỗi, nhưng nếu số lượng tình cờ bằng nhau, state sẽ bị đọc nhầm một cách âm thầm. Đây là lý do có quy tắc "chỉ gọi hook ở top level".

**`setState` làm gì, từng bước:**
1. Tạo một object **update** `{ lane, action, next }`. Lane được chọn theo ngữ cảnh: trong event click là ưu tiên cao, trong `startTransition` là ưu tiên transition.
2. Đưa update vào **hàng đợi của hook** đó (một danh sách vòng). State **chưa** đổi ngay, nên `console.log(count)` ngay sau `setCount` vẫn in giá trị cũ.
3. Đánh dấu `lanes` trên fiber, rồi đi ngược `return` lên root, đánh dấu `childLanes` cho mọi tổ tiên. Đây chính là dấu vết để bailout ở phần 5 biết nhánh nào cần đi xuống.
4. Gọi bộ lập lịch của root: nếu đã có một lần render được lên lịch cho cùng mức ưu tiên, không làm gì thêm. Đây là cơ chế **batching**: mười lần `setState` liên tiếp chỉ gây một lần render.
5. Ở lần render sau, khi tới hook này, React áp lần lượt mọi update trong hàng đợi (có lane phù hợp) để tính state mới. Vì vậy `setCount(c => c + 1)` gọi ba lần cho kết quả +3, còn `setCount(count + 1)` ba lần chỉ +1: cả ba đều tính từ cùng một `count` cũ.

Từ **React 18** (với `createRoot`), batching tự động áp dụng ở mọi nơi: trong `setTimeout`, Promise, event native. Trước đó chỉ gộp trong event handler của React.
:::
:::en
## 8. Where hooks live and what setState actually does

A function component is just a function; when it returns, its local variables are gone. So where does `useState` remember its value? On the **fiber**. `fiber.memoizedState` points to the first hook; each hook is an object `{ memoizedState, queue, next }`, chained into a **linked list in call order**.

When React renders a function component:
1. React sets "currently rendering component" to this fiber and picks a **dispatcher**: on mount, a set of hooks that create; on update, a set of hooks that read back.
2. Each call to `useState`/`useEffect`/`useMemo`... takes the **next hook** in the list. On mount: create a new hook and append it. On update: walk alongside the current fiber's hook list, so hook n gets its data from old hook n.
3. When the component returns, React removes the dispatcher. Calling a hook outside a component at that point throws.

Because hooks are identified **purely by order**, calling one conditionally shifts the list. Suppose `cond = true` on the first render:

| Call order | Render 1 (cond = true) | Render 2 (cond = false) | Old hook React matches |
|---|---|---|---|
| 1 | `useState(name)` | `useState(name)` | hook 1: correct |
| 2 | `useState(age)` inside `if` | `useEffect(...)` | hook 2 (age state): **wrong kind** |
| 3 | `useEffect(...)` | (none) | hook 3 left over |

React detects that the hook count changed and throws, but if the counts happen to match, state is silently read from the wrong slot. That's the reason for the rule "only call hooks at the top level".

**What `setState` does, step by step:**
1. Create an **update** object `{ lane, action, next }`. The lane depends on context: high priority inside a click handler, transition priority inside `startTransition`.
2. Append the update to that hook's **queue** (a circular list). State does **not** change yet, so `console.log(count)` right after `setCount` still prints the old value.
3. Mark `lanes` on the fiber, then walk up via `return` to the root, marking `childLanes` on every ancestor. That trail is exactly what the bailout in section 5 uses to know which branches to descend into.
4. Call the root's scheduler: if a render is already scheduled for the same priority, do nothing more. This is **batching**: ten consecutive `setState` calls cause one render.
5. On the next render, when React reaches this hook, it applies every queued update (with a matching lane) in order to compute the new state. That's why `setCount(c => c + 1)` called three times gives +3, while `setCount(count + 1)` three times gives only +1: all three compute from the same old `count`.

Since **React 18** (with `createRoot`), batching applies automatically everywhere: inside `setTimeout`, Promises and native events. Before that it only batched inside React event handlers.
:::

```jsx
function Counter() {
  const [count, setCount] = useState(0)

  function handleClick() {
    setCount(count + 1)        // queue: [set to 1]
    setCount(count + 1)        // queue: [set to 1, set to 1]  (count is still 0 here)
    setCount((c) => c + 1)     // queue: [..., c => c + 1]
    console.log(count)         // 0: state is only computed on the next render
  }
  // Next render processes the queue: 0 -> 1 -> 1 -> 2, so count becomes 2
  return <button onClick={handleClick}>{count}</button>
}
```

:::vi
## 9. Pha commit: ba bước con và thời điểm chạy effect

Khi pha render xong, React có một cây work-in-progress hoàn chỉnh với các `flags` đã gộp lên. Pha commit duyệt cây này (chỉ đi vào nhánh có flags) và chạy **đồng bộ, không bị ngắt**, vì DOM không được phép ở trạng thái dở dang. Bên trong gồm các bước:

1. **Before mutation:** đọc trạng thái DOM trước khi sửa. Đây là chỗ `getSnapshotBeforeUpdate` của class component chạy (ví dụ lưu vị trí cuộn).
2. **Mutation:** áp thay đổi lên DOM thật: chèn node (Placement), ghi thuộc tính đã tính sẵn (Update), gỡ node (ChildDeletion). Gỡ `ref` cũ, chạy cleanup của `useLayoutEffect` cho node bị cập nhật hoặc xóa, và cleanup của mọi effect trong cây con bị xóa.
3. **Đổi cây:** `root.current = finishedWork`. Từ đây cây work-in-progress trở thành current.
4. **Layout:** gắn `ref` mới, chạy `useLayoutEffect` (và `componentDidMount`/`componentDidUpdate`). DOM đã được cập nhật nhưng trình duyệt **chưa vẽ**, vì toàn bộ việc này vẫn nằm trong cùng một task JS. Đọc layout ở đây (`getBoundingClientRect`) cho kích thước mới, và nếu bạn `setState` ở đây, React render lại đồng bộ trước khi trình duyệt kịp vẽ, nên người dùng không thấy nháy.
5. Task kết thúc, trình duyệt **style, layout, paint**.
6. **Passive effects:** React chạy cleanup rồi setup của `useEffect` trong một task được lên lịch sau. Vì vậy `useEffect` thường không chặn việc vẽ.

Một ngoại lệ của bước 6: nếu cập nhật đến từ input rời rạc (discrete event như click, keydown), React 18 xả passive effect **đồng bộ trước khi trình duyệt vẽ**, để kết quả của effect thấy được ngay trong cùng frame. Đừng dựa vào thời điểm chính xác của `useEffect`; nếu cần chạy trước khi vẽ, dùng `useLayoutEffect`.

Sơ đồ dưới đây cho thấy thứ tự giữa React, DOM và trình duyệt trong một lần cập nhật do click.
:::
:::en
## 9. The commit phase: sub-steps and when effects run

When the render phase finishes, React has a complete work-in-progress tree with bubbled-up `flags`. The commit phase walks this tree (only entering branches with flags) and runs **synchronously, without interruption**, because the DOM must never be left half done. Inside, there are these steps:

1. **Before mutation:** read DOM state before changing it. This is where class components' `getSnapshotBeforeUpdate` runs (e.g. saving the scroll position).
2. **Mutation:** apply changes to the real DOM: insert nodes (Placement), write the precomputed attributes (Update), remove nodes (ChildDeletion). Detach old `ref`s, run `useLayoutEffect` cleanups for updated or removed nodes, and cleanups of every effect in deleted subtrees.
3. **Swap trees:** `root.current = finishedWork`. From now on the work-in-progress tree is current.
4. **Layout:** attach new `ref`s, run `useLayoutEffect` (and `componentDidMount`/`componentDidUpdate`). The DOM is updated but the browser **hasn't painted**, because all this still happens in the same JS task. Reading layout here (`getBoundingClientRect`) gives the new sizes, and if you `setState` here, React re-renders synchronously before the browser gets to paint, so the user sees no flicker.
5. The task ends; the browser runs **style, layout, paint**.
6. **Passive effects:** React runs `useEffect` cleanups then setups in a task scheduled afterwards. That's why `useEffect` usually doesn't block painting.

One exception to step 6: if the update came from discrete input (a discrete event such as click or keydown), React 18 flushes passive effects **synchronously before the browser paints**, so the effect's result shows up in the same frame. Don't rely on the exact timing of `useEffect`; if something must run before paint, use `useLayoutEffect`.

The diagram below shows the order between React, the DOM and the browser for an update triggered by a click.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant R as React
    participant D as DOM
    participant B as Browser
    U->>R: click, handler calls setState
    R->>R: schedule update with lane
    R->>R: render phase, call components, flag changes
    R->>D: before mutation, read snapshots
    R->>D: mutation, insert update remove nodes
    R->>R: swap root.current to finished tree
    R->>D: layout phase, attach refs, run useLayoutEffect
    Note over R,D: still the same JS task, nothing painted yet
    B->>B: style, layout, paint
    R->>R: passive effects, useEffect cleanup then setup
```

:::vi
## 10. Concurrent rendering, lane và time slicing

Từ **React 18**, khi dùng `createRoot`, React có thể render **concurrent**. Ý tưởng dựa hoàn toàn trên những gì đã nói: pha render thuần và có thể dừng ở bất kỳ fiber nào, nên React có thể **xen kẽ** nhiều cập nhật theo độ ưu tiên.

**Lane.** Mỗi mức ưu tiên là một bit trong một số nguyên (lane). Dùng bitmask cho phép gộp nhiều lane vào một số (`fiber.lanes`) và kiểm tra/gộp bằng phép toán bit rất rẻ. Một số nhóm chính: **Sync** (input rời rạc như click, gõ phím), **Continuous** (kéo, cuộn, di chuột), **Default** (cập nhật thông thường không rõ nguồn), **Transition** (bọc trong `startTransition`/`useTransition`), và **Idle**.

**Time slicing.** Với cập nhật Sync, React render một mạch không nhường. Với cập nhật Transition, React chạy work loop trong các lát thời gian ngắn. Package Scheduler mặc định nhường sau khoảng 5ms (con số nội bộ, có thể khác giữa các phiên bản). Khi nhường, Scheduler hẹn chạy tiếp bằng một **macrotask** (trong trình duyệt dùng `MessageChannel`), nhờ đó giữa hai lát, event loop có cơ hội xử lý input và vẽ frame.

**Ngắt và làm lại.** Giả sử người dùng gõ vào ô tìm kiếm, và danh sách kết quả lớn được cập nhật trong `startTransition`:
1. Phím "a": cập nhật ô input (Sync) render và commit ngay. Cập nhật danh sách (Transition) bắt đầu render từng lát.
2. Giữa chừng, phím "b" đến. Giữa hai lát, event loop chạy handler của phím, tạo một cập nhật Sync mới.
3. Khi quay lại, React thấy có lane ưu tiên cao hơn đang chờ. Nó **bỏ** cây work-in-progress dở dang của transition (cây current vẫn nguyên), render và commit cập nhật input.
4. React bắt đầu lại transition với giá trị mới nhất "ab". Kết quả cho "a" chưa bao giờ hiện ra, vì nó bị thay thế trước khi commit.

Đây là lý do pha render phải thuần: một component có thể bị gọi nhiều lần cho cùng một cập nhật mà kết quả bị vứt đi. StrictMode trong môi trường dev gọi component hai lần chính là để lộ ra code không chịu được điều này.

Các tính năng xây trên nền này: `useTransition`, `useDeferredValue`, Suspense (render dở một cây con, hiện fallback, render lại khi dữ liệu sẵn sàng), streaming SSR và selective hydration. Lưu ý: concurrent **không có nghĩa là đa luồng**. Tất cả vẫn chạy trên main thread; React chỉ chia nhỏ công việc và sắp xếp lại thứ tự. Một component đơn lẻ tốn 200ms vẫn chặn 200ms, vì React chỉ dừng được **giữa** các fiber, không dừng được giữa một hàm đang chạy.
:::
:::en
## 10. Concurrent rendering, lanes and time slicing

Since **React 18**, with `createRoot`, React can render **concurrently**. The idea rests entirely on what we've covered: the render phase is pure and can stop at any fiber, so React can **interleave** several updates by priority.

**Lanes.** Each priority is a bit in an integer (a lane). Using a bitmask lets several lanes be combined into one number (`fiber.lanes`) and checked or merged with very cheap bit operations. Main groups: **Sync** (discrete input such as clicks and key presses), **Continuous** (dragging, scrolling, mouse moves), **Default** (ordinary updates with no specific source), **Transition** (wrapped in `startTransition`/`useTransition`), and **Idle**.

**Time slicing.** For Sync updates, React renders in one go without yielding. For Transition updates, React runs the work loop in short time slices. The Scheduler package yields after about 5ms by default (an internal value that may change between versions). When it yields, the Scheduler schedules the continuation as a **macrotask** (via `MessageChannel` in browsers), so between two slices the event loop gets a chance to handle input and paint a frame.

**Interrupting and restarting.** Suppose the user types into a search box, and a large results list is updated inside `startTransition`:
1. Key "a": the input update (Sync) renders and commits right away. The list update (Transition) starts rendering slice by slice.
2. Midway, key "b" arrives. Between two slices, the event loop runs the key handler, creating a new Sync update.
3. When it resumes, React sees a higher-priority lane pending. It **discards** the transition's unfinished work-in-progress tree (the current tree is untouched), then renders and commits the input update.
4. React restarts the transition with the latest value "ab". The results for "a" never appear, because they were superseded before committing.

That's why the render phase must be pure: a component may be called several times for the same update with the result thrown away. StrictMode in development calls components twice precisely to expose code that can't tolerate this.

Features built on this: `useTransition`, `useDeferredValue`, Suspense (render part of a subtree, show a fallback, re-render when data is ready), streaming SSR and selective hydration. Note: concurrent **doesn't mean multithreaded**. Everything still runs on the main thread; React just slices the work and reorders it. A single component that takes 200ms still blocks for 200ms, because React can only stop **between** fibers, not in the middle of a running function.
:::

```mermaid
sequenceDiagram
    participant EL as Event loop
    participant S as Scheduler
    participant R as React work loop
    EL->>R: key a, Sync update for input
    R->>R: render and commit input immediately
    S->>R: slice 1, render Transition list
    R->>S: about 5ms used, yield
    EL->>R: key b arrives, new Sync update
    R->>R: discard unfinished Transition tree
    R->>R: render and commit input ab
    S->>R: restart Transition with value ab
    R->>R: finish over several slices, then commit list
```

```jsx
function Search({ items }) {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [isPending, startTransition] = useTransition()

  function onChange(e) {
    setText(e.target.value)               // Sync lane: input stays responsive
    startTransition(() => {
      setQuery(e.target.value)            // Transition lane: interruptible
    })
  }

  return (
    <>
      <input value={text} onChange={onChange} />
      {isPending && <Spinner />}
      <SlowList items={items} query={query} />
    </>
  )
}
```

:::vi
## 11. Lỗi hay gặp và cách debug

- **Dùng index hoặc giá trị ngẫu nhiên làm key** cho danh sách động: state dính sai dòng, hoặc mount lại mọi thứ ở mỗi lần render.
- **Khai báo component bên trong component khác**: mỗi lần render, hàm component là một object mới, tức `type` mới. Theo giả định 1, React xóa và mount lại cả cây con, mất state và focus. Đưa component ra ngoài.
- **Side effect trong pha render** (gọi API, ghi biến toàn cục, sửa object props ngay trong thân component): có thể chạy nhiều lần trong concurrent rendering và StrictMode, kể cả cho các lần render bị bỏ đi.
- **Gọi hook có điều kiện**: thứ tự hook lệch, React ghép sai hook cũ.
- **Đổi wrapper element theo điều kiện** (`isMobile ? <div>{tree}</div> : <section>{tree}</section>`): `type` ở vị trí đó đổi, toàn bộ `tree` bị mount lại.
- **Tưởng Virtual DOM là lý do React nhanh** và kết luận "React luôn nhanh hơn DOM thuần". Với cập nhật nhỏ có chủ đích, DOM thuần thường nhanh hơn.
- **Tưởng `startTransition` làm component chậm chạy nhanh hơn**: nó chỉ làm UI vẫn phản hồi trong lúc chờ. Nếu một component tự nó quá chậm, phải tối ưu hoặc ảo hóa danh sách.

**Debug:** React DevTools Profiler cho biết mỗi lần commit có những component nào render, mất bao lâu, và (khi bật tùy chọn ghi lại lý do) vì sao chúng render. Tùy chọn "Highlight updates" tô sáng component khi render. Tab Performance của Chrome cho thấy các long task và vị trí của pha render và commit trên timeline.
:::
:::en
## 11. Common mistakes and debugging

- **Using the index or random values as keys** in dynamic lists: state sticks to the wrong row, or everything remounts on every render.
- **Defining a component inside another component**: on each render the component function is a new object, i.e. a new `type`. By assumption 1, React deletes and remounts the whole subtree, losing state and focus. Move the component out.
- **Side effects in the render phase** (calling APIs, writing globals, mutating props objects in the component body): they may run multiple times under concurrent rendering and StrictMode, including for renders that get discarded.
- **Calling hooks conditionally**: the hook order shifts and React matches the wrong old hook.
- **Switching the wrapper element conditionally** (`isMobile ? <div>{tree}</div> : <section>{tree}</section>`): the `type` at that position changes, so the whole `tree` remounts.
- **Believing the Virtual DOM is why React is fast** and concluding "React is always faster than plain DOM". For small, targeted updates, plain DOM is usually faster.
- **Believing `startTransition` makes a slow component faster**: it only keeps the UI responsive while waiting. If a component is itself too slow, optimize it or virtualize the list.

**Debugging:** the React DevTools Profiler shows which components rendered in each commit, how long they took and (with the record-why option enabled) why they rendered. The "Highlight updates" option flashes components as they render. Chrome's Performance panel shows long tasks and where the render and commit phases sit on the timeline.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Virtual DOM là gì? Nó có làm React nhanh hơn DOM thật không? / What is the Virtual DOM, and does it make React faster than the real DOM?</summary>

:::vi
Virtual DOM là cây object JavaScript mô tả UI, sinh ra mỗi lần component render; bên trong React lưu nó dưới dạng cây fiber. React so sánh cây mới với cây cũ ở pha render rồi chỉ áp phần DOM khác nhau ở pha commit. Nó không tự nhiên nhanh hơn DOM thật vì thêm bước tính toán; một đoạn code DOM viết tay tối ưu luôn có thể nhanh hơn. Giá trị của nó là cho phép viết UI khai báo mà vẫn có hiệu năng đủ tốt, cho phép React lên lịch và ngắt công việc render, và tách core của React khỏi nền tảng hiển thị cụ thể.
:::
:::en
The Virtual DOM is a tree of JavaScript objects describing the UI, produced on each render; internally React stores it as the fiber tree. React compares the new tree with the old one in the render phase and applies only the differing DOM in the commit phase. It isn't inherently faster than the real DOM, since it adds a computation step; hand-optimized DOM code can always beat it. Its value is declarative UI with good-enough performance, the ability for React to schedule and interrupt rendering work, and decoupling React's core from any specific rendering platform.
:::

</details>

<details>
<summary>Q2. Vì sao không nên dùng index làm key? Thuật toán diff danh sách dùng key thế nào? / Why not use the index as a key, and how does list diffing use keys?</summary>

:::vi
Key là danh tính của phần tử. React đi song song danh sách cũ và mới theo vị trí cho tới khi key lệch, sau đó đưa phần cũ còn lại vào một Map theo key để tìm lại phần tử tương ứng, và dùng vị trí cũ để quyết định node nào phải di chuyển. Với index, khi thêm vào đầu, xóa hay sắp xếp lại, phần tử mới ở vị trí cũ có cùng key nên bị coi là phần tử cũ: state như giá trị input dính sang dòng khác, và React cập nhật nhiều dòng thay vì chèn một. Index chỉ chấp nhận được khi danh sách tĩnh. Em dùng id ổn định từ dữ liệu.
:::
:::en
A key is an item's identity. React walks the old and new lists in parallel by position until a key mismatches, then puts the remaining old items in a Map by key to find their counterparts, and uses old positions to decide which nodes must move. With indexes, when you prepend, delete or reorder, the new item at an old position has the same key and is treated as the old item: state like input values sticks to the wrong row, and React updates many rows instead of inserting one. Index keys are only acceptable for static lists. I use a stable id from the data.
:::

</details>

<details>
<summary>Q3. Fiber là gì và nó giải quyết vấn đề gì? / What is Fiber and what problem does it solve?</summary>

:::vi
Fiber là kiến trúc reconciler từ React 16. Trước đó React duyệt cây bằng đệ quy trên call stack, không dừng được, nên cây lớn chặn main thread. Fiber biểu diễn mỗi node thành một object trên heap với con trỏ `child`, `sibling`, `return`, nên React duyệt bằng vòng lặp (beginWork đi xuống, completeWork đi lên) và có thể dừng sau bất kỳ fiber nào, nhường main thread, rồi tiếp tục hoặc bỏ đi. React giữ hai cây current và work-in-progress, nối qua `alternate`, và chỉ đổi con trỏ khi commit, nên UI không bao giờ dở dang. Đây là nền tảng cho concurrent rendering, transition và Suspense.
:::
:::en
Fiber is the reconciler architecture since React 16. Before it, React walked the tree recursively on the call stack and couldn't stop, so large trees blocked the main thread. Fiber represents each node as a heap object with `child`, `sibling` and `return` pointers, so React walks it with a loop (beginWork going down, completeWork going up) and can stop after any fiber, yield the main thread, then resume or discard the work. React keeps a current and a work-in-progress tree linked via `alternate` and only swaps the pointer on commit, so the UI is never half-finished. It's the foundation for concurrent rendering, transitions and Suspense.
:::

</details>

<details>
<summary>Q4. Đoán kết quả: gõ chữ vào input rồi bật checkbox, chữ có mất không? / Predict: type into the input, then toggle the checkbox. Is the text lost?</summary>

```jsx
function App() {
  const [fancy, setFancy] = useState(false)
  return (
    <>
      {fancy ? <Field className="fancy" /> : <Field />}
      <input type="checkbox" checked={fancy} onChange={(e) => setFancy(e.target.checked)} />
    </>
  )
}
function Field(props) {
  const [text, setText] = useState('')
  return <input {...props} value={text} onChange={(e) => setText(e.target.value)} />
}
```

:::vi
Không mất. Cả hai nhánh đều render `<Field>` ở cùng một vị trí trong cây (con đầu tiên của Fragment), cùng type, không có key, nên React tái sử dụng cùng một fiber, giữ nguyên danh sách hook và chỉ cập nhật prop `className`. Nếu muốn reset, em cho mỗi nhánh một `key` khác nhau, hoặc dùng hai component khác type.
:::
:::en
It's kept. Both branches render `<Field>` at the same position in the tree (the Fragment's first child), with the same type and no key, so React reuses the same fiber, keeps its hook list and only updates `className`. To reset it, I'd give each branch a different `key`, or use two components of different types.
:::

</details>

<details>
<summary>Q5. Pha render và pha commit khác nhau thế nào? useEffect và useLayoutEffect chạy lúc nào? / Render vs commit phase, and when do useEffect and useLayoutEffect run?</summary>

:::vi
Pha render là lúc React gọi component, diff và đánh dấu flags trên cây work-in-progress; nó phải thuần và có thể bị ngắt, chạy lại hoặc bỏ đi. Pha commit áp thay đổi vào DOM đồng bộ, không bị ngắt: before mutation, mutation, đổi `root.current`, rồi layout. `useLayoutEffect` chạy trong bước layout, cùng task với việc sửa DOM và trước khi trình duyệt vẽ, nên hợp để đo layout và chỉnh mà không nháy. `useEffect` chạy sau, thường sau khi vẽ, nên hợp cho fetch, subscribe; riêng cập nhật từ input rời rạc như click, React 18 có thể chạy nó trước khi vẽ.
:::
:::en
The render phase is when React calls components, diffs and sets flags on the work-in-progress tree; it must be pure and may be interrupted, restarted or discarded. The commit phase applies changes to the DOM synchronously and uninterrupted: before mutation, mutation, swap `root.current`, then layout. `useLayoutEffect` runs in the layout step, in the same task as the DOM changes and before the browser paints, so it suits measuring layout and adjusting without flicker. `useEffect` runs later, usually after paint, suiting fetching and subscriptions; for updates from discrete input like clicks, React 18 may flush it before paint.
:::

</details>

<details>
<summary>Q6. Concurrent rendering có phải là đa luồng không? useTransition hoạt động thế nào? / Is concurrent rendering multithreaded? How does useTransition work?</summary>

:::vi
Không. Mọi thứ vẫn chạy trên main thread. `startTransition` gắn cho cập nhật một lane ưu tiên thấp. React render cập nhật đó trong các lát thời gian ngắn và nhường lại event loop giữa các lát bằng một macrotask, nên input và frame vẫn được xử lý. Nếu có cập nhật ưu tiên cao hơn, như phím gõ, React bỏ cây work-in-progress dở dang, xử lý việc gấp trước, rồi render lại transition với state mới nhất. `isPending` cho biết transition chưa commit. Nó không làm component chậm nhanh hơn: React chỉ dừng được giữa các fiber, một component tốn 200ms vẫn chặn 200ms.
:::
:::en
No. Everything still runs on the main thread. `startTransition` gives the update a low-priority lane. React renders it in short time slices and yields to the event loop between slices via a macrotask, so input and frames still get handled. If a higher-priority update arrives, like a key press, React discards the unfinished work-in-progress tree, handles the urgent work first, then re-renders the transition with the latest state. `isPending` tells you the transition hasn't committed yet. It doesn't make a slow component faster: React can only stop between fibers, so a component taking 200ms still blocks for 200ms.
:::

</details>

:::vi
## 13. Tóm tắt

- JSX → React element (object thuần, bất biến); "Virtual DOM" là cây element cộng cây fiber nội bộ.
- Mỗi cập nhật đi qua trigger → schedule → render (thuần, có thể ngắt) → commit (đồng bộ, một lần).
- Fiber là node trong danh sách liên kết `child`/`sibling`/`return`; hai cây current và work-in-progress, đổi con trỏ khi commit. Bailout dựa trên `lanes`, `childLanes` và tham chiếu props.
- Reconciliation là heuristic O(n): khác `type` thì thay cả cây con; danh sách so khớp theo key bằng lượt song song rồi Map, `lastPlacedIndex` quyết định di chuyển.
- State gắn với vị trí và key; hook là danh sách liên kết theo thứ tự gọi trên fiber; `setState` chỉ xếp update vào hàng đợi.
- Commit: mutation → đổi cây → layout (`useLayoutEffect`, trước paint) → paint → passive (`useEffect`).
- Concurrent (React 18): lane dạng bitmask, time slicing nhường bằng macrotask, ngắt và làm lại transition; vẫn chạy trên một luồng.
:::
:::en
## 13. Summary

- JSX → React elements (plain, immutable objects); the "Virtual DOM" is the element tree plus the internal fiber tree.
- Every update goes trigger → schedule → render (pure, interruptible) → commit (synchronous, one pass).
- A fiber is a node in a `child`/`sibling`/`return` linked structure; current and work-in-progress trees are swapped on commit. Bailouts rely on `lanes`, `childLanes` and props identity.
- Reconciliation is an O(n) heuristic: a different `type` replaces the subtree; lists match by key via a parallel pass then a Map, with `lastPlacedIndex` deciding moves.
- State is tied to position and key; hooks are a linked list in call order on the fiber; `setState` only queues an update.
- Commit: mutation → swap trees → layout (`useLayoutEffect`, before paint) → paint → passive (`useEffect`).
- Concurrent (React 18): bitmask lanes, time slicing that yields via a macrotask, interrupted and restarted transitions; still one thread.
:::
