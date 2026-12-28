---
title_vi: "React: component, props, state, hooks"
title_en: "React: components, props, state, hooks"
summary_vi: Nền tảng của mọi câu hỏi React, giải thích tới tầng cơ chế - JSX biên dịch thành gì, một lần cập nhật đi qua trigger, render, commit ra sao, vì sao state là ảnh chụp của mỗi lần render, hàng đợi cập nhật và batching hoạt động thế nào, React lưu hook theo thứ tự ra sao (và vì thế có quy tắc hooks), dữ liệu chảy một chiều và vai trò của key.
summary_en: The foundation behind every React question, explained down to the mechanism - what JSX compiles to, how one update goes through trigger, render and commit, why state is a per-render snapshot, how the update queue and batching work, how React stores hooks by order (and hence the rules of hooks), one-way data flow and the role of keys.
tags: react, javascript, frontend, interview
---

:::vi
## 1. Vấn đề React giải quyết

Với DOM thuần, khi dữ liệu thay đổi bạn phải tự tìm phần tử và sửa: `el.textContent = ...`, `list.appendChild(...)`, bật tắt class... Đây gọi là cách viết **imperative (mệnh lệnh)**: bạn ra lệnh từng bước "làm thế nào". Ứng dụng càng lớn, số đường đi giữa các trạng thái càng nhiều. Một giỏ hàng có thể đổi vì người dùng bấm thêm, vì API trả về giá mới, vì mã giảm giá hết hạn. Mỗi đường đi đều phải nhớ cập nhật đủ mọi chỗ trên màn hình. Quên một chỗ là giao diện hiển thị sai, và lỗi kiểu này rất khó tìm vì nó phụ thuộc vào thứ tự thao tác.

React đổi cách suy nghĩ sang **declarative (khai báo)**: bạn chỉ mô tả giao diện **trông như thế nào** với một trạng thái cho trước, `UI = f(state)`. Bạn không viết code chuyển từ trạng thái A sang B. Khi state đổi, React gọi lại hàm mô tả, nhận về bản mô tả mới, so với bản cũ, rồi tự tính ra những thao tác DOM tối thiểu cần làm. Số trường hợp bạn phải nghĩ giảm từ "mọi cặp trạng thái" xuống còn "mỗi trạng thái một lần".

Ba ý tưởng cốt lõi:

- **Component:** chia giao diện thành các khối nhỏ, mỗi khối là một hàm, tái sử dụng được.
- **Dữ liệu chảy một chiều (one-way data flow):** cha truyền dữ liệu xuống con qua props; con báo ngược lên qua callback. Muốn biết một giá trị đến từ đâu, chỉ cần đi ngược lên cây.
- **State là nguồn sự thật:** giao diện được suy ra từ state, không lưu trạng thái trong DOM.

Bài này đi qua từng ý tưởng ở tầng cơ chế: JSX thực ra là gì, React làm gì khi bạn gọi `setState`, vì sao biến state "không đổi ngay", và vì sao hook không được nằm trong `if`.
:::
:::en
## 1. The problem React solves

With plain DOM code, when data changes you find elements and patch them yourself: `el.textContent = ...`, `list.appendChild(...)`, toggling classes... This is **imperative** code: you spell out "how", step by step. As the app grows, the number of paths between states explodes. A cart can change because the user adds an item, because an API returns a new price, because a coupon expires. Every path must remember to update every affected spot on screen. Miss one and the UI is wrong, and such bugs are hard to find because they depend on the order of actions.

React switches to a **declarative** model: you only describe **what the UI looks like** for a given state, `UI = f(state)`. You never write code that moves the screen from state A to state B. When state changes, React calls your description again, gets a new description, compares it with the old one, and works out the minimal DOM operations itself. The cases you have to think about shrink from "every pair of states" to "each state once".

Three core ideas:

- **Components:** split the UI into small pieces, each one a function, reusable.
- **One-way data flow:** parents pass data down via props; children report back up via callbacks. To find where a value comes from, you just walk up the tree.
- **State is the source of truth:** the UI is derived from state, not stored in the DOM.

This article goes through each idea at the mechanism level: what JSX really is, what React does when you call `setState`, why a state variable "doesn't change right away", and why a hook can't live inside an `if`.
:::

:::vi
## 2. JSX biên dịch thành gì

**JSX** không phải HTML và trình duyệt không hiểu nó. Trước khi chạy, một công cụ build (Babel, esbuild, SWC, TypeScript) biên dịch mỗi thẻ JSX thành **một lời gọi hàm**. Kết quả của lời gọi đó là một **React element**: một object JavaScript thuần, nhẹ, chỉ mô tả "ở đây nên có gì".

Quá trình đi từ code bạn viết tới DOM trên màn hình gồm các bước:

1. **Biên dịch (lúc build):** `<h3 className="title">{name}</h3>` trở thành một lời gọi hàm. Với JSX transform cũ, đó là `React.createElement('h3', { className: 'title' }, name)`. Từ React 17 có **JSX transform mới**: trình biên dịch tự import hàm `jsx` từ `react/jsx-runtime`, nên bạn không cần `import React` ở đầu mỗi file nữa.
2. **Gọi hàm (lúc render):** lời gọi trả về một object dạng `{ type: 'h3', props: { className: 'title', children: 'An' }, key: null, ... }`. Object này có thêm một trường đánh dấu nội bộ để React nhận ra đây là element thật (một biện pháp chống chèn JSON giả làm element).
3. **Cây element:** vì JSX lồng nhau, kết quả là một **cây** object. Một component trả về một cây như vậy.
4. **React đọc cây** và biến nó thành DOM thật (lần đầu) hoặc so với cây cũ để tìm khác biệt (các lần sau).

Một điểm quan trọng: tạo element **rất rẻ** vì nó chỉ là object. Tạo DOM node mới tốn kém. Đó là lý do React có thể gọi lại component thoải mái rồi mới quyết định đụng vào DOM ở đâu.

Từ cơ chế này suy ra các quy tắc cú pháp mà người mới hay thắc mắc:

- **Tên component phải viết hoa.** Trình biên dịch nhìn chữ cái đầu: `<div>` thành `jsx('div', ...)` (chuỗi, thẻ HTML), còn `<Button>` thành `jsx(Button, ...)` (tham chiếu tới hàm). Viết `<button>` khi bạn có component tên `button` sẽ ra thẻ HTML.
- **Chỉ đặt biểu thức trong `{}`.** Mọi thứ trong `{}` trở thành một đối số của lời gọi hàm, mà đối số thì phải là biểu thức. Không thể truyền câu lệnh `if` hay `for` làm đối số, nên ta dùng toán tử ba ngôi, `&&` hoặc `map`.
- **Phải có một phần tử gốc.** Một hàm chỉ return được một giá trị. Hai thẻ cạnh nhau là hai lời gọi hàm, không return cùng lúc được. Fragment `<>...</>` là một element bọc không sinh ra thẻ DOM.
- **`className`, `htmlFor`, camelCase.** Props được đặt theo tên thuộc tính DOM trong JavaScript (`element.className`), và `class`, `for` là từ khóa của JS. `style` nhận object vì nó ánh xạ sang `element.style`.

Sơ đồ dưới đây cho thấy cùng một đoạn JSX đi qua các tầng.
:::
:::en
## 2. What JSX compiles to

**JSX** isn't HTML and browsers don't understand it. Before running, a build tool (Babel, esbuild, SWC, TypeScript) compiles every JSX tag into **a function call**. The result of that call is a **React element**: a plain, lightweight JavaScript object that only describes "what should be here".

Getting from the code you write to DOM on screen takes these steps:

1. **Compile (at build time):** `<h3 className="title">{name}</h3>` becomes a function call. With the classic JSX transform that's `React.createElement('h3', { className: 'title' }, name)`. Since React 17 there's a **new JSX transform**: the compiler auto-imports a `jsx` function from `react/jsx-runtime`, so you no longer need `import React` at the top of every file.
2. **Call (at render time):** the call returns an object like `{ type: 'h3', props: { className: 'title', children: 'An' }, key: null, ... }`. It also carries an internal marker field so React can tell it's a genuine element (a guard against JSON injected to masquerade as elements).
3. **Element tree:** because JSX nests, the result is a **tree** of objects. A component returns one such tree.
4. **React reads the tree** and turns it into real DOM (the first time) or compares it to the previous tree to find differences (afterwards).

One key point: creating elements is **very cheap** because they're just objects. Creating DOM nodes is expensive. That's why React can freely call components again and only then decide where to touch the DOM.

This mechanism explains the syntax rules newcomers ask about:

- **Component names must be capitalized.** The compiler looks at the first letter: `<div>` becomes `jsx('div', ...)` (a string, an HTML tag), while `<Button>` becomes `jsx(Button, ...)` (a reference to your function). Writing `<button>` when you have a component named `button` gives you the HTML tag.
- **Only expressions inside `{}`.** Everything inside `{}` becomes an argument of a function call, and arguments must be expressions. You can't pass an `if` or `for` statement as an argument, so you use a ternary, `&&` or `map`.
- **A single root.** A function returns one value. Two sibling tags are two function calls and can't both be returned. A Fragment `<>...</>` is a wrapper element that produces no DOM tag.
- **`className`, `htmlFor`, camelCase.** Props follow the JavaScript DOM property names (`element.className`), and `class` and `for` are JS keywords. `style` takes an object because it maps to `element.style`.

The diagram below follows one piece of JSX through the layers.
:::

```mermaid
flowchart LR
    A["JSX in source file"] -- "build tool compiles" --> B["jsx('h3', props) calls"]
    B -- "component runs (render)" --> C["React element objects"]
    C --> D["Element tree"]
    D -- "first render: create" --> E["Real DOM nodes"]
    D -- "later renders: diff with previous tree" --> F["Minimal DOM patches"]
    F --> E
```

```jsx
// What you write
function Greeting({ name }) {
  return (
    <div className="card">
      <h3>{name}</h3>
      {name.length > 10 && <small>long name</small>}
    </div>
  )
}

// Roughly what the new JSX transform produces
import { jsx, jsxs } from 'react/jsx-runtime'
function Greeting({ name }) {
  return jsxs('div', {
    className: 'card',
    children: [jsx('h3', { children: name }), name.length > 10 && jsx('small', { children: 'long name' })],
  })
}

// And what calling it returns (simplified)
// { type: 'div', key: null, props: { className: 'card', children: [ {type:'h3',...}, false ] } }
```

:::vi
## 3. Component, element và "instance"

Ba khái niệm hay bị dùng lẫn lộn:

- **Component** là cái hàm bạn viết (`function UserCard(props) {...}`). Nó là một **khuôn**.
- **Element** là object mô tả "dùng component này với props này", ví dụ `{ type: UserCard, props: { user } }`. Mỗi lần render tạo ra element mới.
- **Instance**, hay chính xác hơn là **vị trí trong cây**: mỗi chỗ component xuất hiện trên màn hình được React theo dõi bằng một nút nội bộ (trong mã nguồn React gọi là **fiber**). State, hook và DOM node gắn vào nút này, **không** gắn vào hàm, cũng không gắn vào element.

Hệ quả: nếu bạn render `<Counter />` hai lần cạnh nhau, đó là hai vị trí khác nhau, mỗi cái có state riêng, dù dùng chung một hàm. Và state sống sót qua các lần render vì nó nằm ở vị trí trong cây chứ không nằm trong biến cục bộ của hàm (biến cục bộ mất sạch mỗi khi hàm return).

React giữ state của một vị trí chừng nào ở vị trí đó vẫn còn **cùng type** (và cùng `key`). Nếu type đổi, ví dụ từ `<Counter />` sang `<p>`, React hủy nút cũ cùng toàn bộ state, rồi tạo nút mới. Đây là lý do lỗi "định nghĩa component bên trong component khác" làm mất state: mỗi lần cha render, hàm con là một hàm **mới**, tức type mới, nên React coi như component khác.

Class component (`class X extends React.Component`) vẫn chạy được, nhưng code mới gần như luôn dùng function component với hooks. Nên biết đọc class component vì còn gặp trong dự án cũ.
:::
:::en
## 3. Components, elements and "instances"

Three concepts that get mixed up:

- A **component** is the function you write (`function UserCard(props) {...}`). It's a **template**.
- An **element** is an object describing "use this component with these props", e.g. `{ type: UserCard, props: { user } }`. Every render creates new elements.
- An **instance**, or more precisely a **position in the tree**: each place a component appears on screen is tracked by an internal node (React's source calls it a **fiber**). State, hooks and DOM nodes attach to this node, **not** to the function and not to the element.

Consequence: if you render `<Counter />` twice side by side, those are two positions, each with its own state, even though they share one function. And state survives across renders because it lives at the position in the tree, not in the function's local variables (locals vanish every time the function returns).

React keeps a position's state as long as that position still holds the **same type** (and the same `key`). If the type changes, say from `<Counter />` to `<p>`, React destroys the old node with all its state and creates a new one. That's why "defining a component inside another component" loses state: every time the parent renders, the inner function is a **new** function, i.e. a new type, so React treats it as a different component.

Class components (`class X extends React.Component`) still work, but new code almost always uses function components with hooks. You should be able to read class components since older projects still have them.
:::

:::vi
## 4. Một lần cập nhật: trigger, render, commit

Đây là phần quan trọng nhất để hiểu React. Mỗi lần giao diện thay đổi đều đi qua ba giai đoạn:

**Giai đoạn 1: Trigger (kích hoạt).** Chỉ có hai lý do để React render:
1. Lần render đầu tiên, khi bạn gọi `createRoot(el).render(<App />)`.
2. State của một component nào đó được cập nhật qua hàm set (hoặc context mà nó đọc thay đổi).

Gọi `setCount(5)` **không** chạy lại component ngay. Nó chỉ đưa một "bản cập nhật" vào hàng đợi của hook đó và đánh dấu component cần render, rồi lên lịch một lần render.

**Giai đoạn 2: Render (tính toán).** "Render" trong React nghĩa là **gọi các hàm component**, không phải vẽ lên màn hình.
1. React gọi lại component đã được đánh dấu. Trong lúc gọi, mỗi `useState` xử lý hàng đợi cập nhật của nó để ra giá trị mới.
2. Component trả về cây element mới.
3. Mặc định, các component con của nó cũng được gọi lại (đệ quy xuống), vì props truyền xuống có thể đã đổi.
4. React so cây mới với cây của lần trước (**reconciliation**) để lập danh sách thay đổi: thuộc tính nào đổi, node nào thêm, node nào bỏ.

Giai đoạn này phải **thuần (pure)**: không sửa DOM, không gọi API, không sửa biến bên ngoài. Lý do: React có thể gọi component nhiều lần, có thể tạm dừng rồi bỏ một lần render dở dang (ở các tính năng concurrent của React 18). Ở development với `<StrictMode>`, React còn cố tình gọi component **hai lần** để giúp bạn phát hiện code không thuần.

**Giai đoạn 3: Commit (áp dụng).**
1. React áp danh sách thay đổi vào DOM thật, một lượt, đồng bộ. Node nào không đổi thì không bị đụng tới.
2. Gắn `ref` vào DOM node, chạy các `useLayoutEffect`.
3. Trình duyệt vẽ (paint) màn hình. Bước này thuộc trình duyệt, không thuộc React (xem [event loop](#/frontend/junior/event-loop) để biết khi nào trình duyệt vẽ).
4. Sau đó React chạy các `useEffect`, thường là sau khi trình duyệt đã vẽ, nên effect không làm chậm việc hiện giao diện.

Vì sao tách render và commit? Vì tính toán có thể làm lại hoặc bỏ đi mà không ai thấy, còn sửa DOM thì người dùng thấy ngay. Gom mọi thao tác DOM vào một lần commit đảm bảo màn hình không bao giờ hiện trạng thái "sửa được một nửa".

Sơ đồ tuần tự dưới đây mô tả một lần click làm tăng bộ đếm.
:::
:::en
## 4. One update: trigger, render, commit

This is the most important part for understanding React. Every UI change goes through three phases:

**Phase 1: Trigger.** There are only two reasons React renders:
1. The initial render, when you call `createRoot(el).render(<App />)`.
2. Some component's state is updated through its setter (or a context it reads changes).

Calling `setCount(5)` does **not** re-run the component immediately. It only puts an "update" in that hook's queue, marks the component as needing a render, and schedules a render.

**Phase 2: Render (compute).** In React, "render" means **calling your component functions**, not drawing on screen.
1. React calls the marked component again. During that call, each `useState` processes its update queue to produce the new value.
2. The component returns a new element tree.
3. By default its children are called again too (recursively), since the props they receive may have changed.
4. React compares the new tree with the previous one (**reconciliation**) to build a list of changes: which attributes changed, which nodes were added or removed.

This phase must be **pure**: no DOM mutations, no API calls, no changing outside variables. Why: React may call a component more than once, and may pause and throw away an unfinished render (with React 18's concurrent features). In development under `<StrictMode>`, React even deliberately calls components **twice** to help you catch impure code.

**Phase 3: Commit (apply).**
1. React applies the change list to the real DOM in one synchronous pass. Unchanged nodes aren't touched.
2. It attaches `ref`s to DOM nodes and runs `useLayoutEffect`s.
3. The browser paints. That step belongs to the browser, not React (see [the event loop](#/frontend/junior/event-loop) for when the browser paints).
4. Then React runs `useEffect`s, usually after the browser has painted, so effects don't delay showing the UI.

Why split render and commit? Because computation can be redone or discarded without anyone noticing, while DOM changes are visible immediately. Batching all DOM work into one commit guarantees the screen never shows a "half-updated" state.

The sequence diagram below shows one click that increments a counter.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant H as onClick handler
    participant R as React
    participant C as Counter component
    participant D as DOM
    U->>H: click
    H->>R: setCount(c => c + 1) queues an update
    H-->>R: handler returns
    Note over R: batch ends, schedule render
    R->>C: call Counter() again
    C-->>R: new element tree with count 1
    R->>R: diff new tree vs previous tree
    R->>D: commit, update one text node
    Note over D: browser paints
    R->>C: run useEffect callbacks
```

:::vi
## 5. Props và dữ liệu chảy một chiều

| | Props | State |
|---|---|---|
| Nguồn | Do component cha truyền vào | Do chính component sở hữu |
| Thay đổi được không | **Chỉ đọc** trong component con | Thay đổi qua hàm `setState` |
| Khi thay đổi | Cha render lại, con nhận props mới | Component đó render lại |
| Lưu ở đâu | Trong element mà cha tạo ra | Trong nút của component trên cây |
| Dùng cho | Cấu hình, dữ liệu từ ngoài vào, callback | Dữ liệu thay đổi theo tương tác: input, mở/đóng, danh sách |

**Props thực chất là gì?** Chính là object `props` trong element mà cha tạo ra ở mỗi lần render. Khi cha render lại, nó tạo element mới với object props mới, và React gọi con với object đó. Con không có cách nào "đẩy" giá trị ngược vào props của cha, vì props chỉ là đối số của hàm.

**Vì sao props chỉ đọc?** Nếu con sửa `props.user.name`, thứ bị sửa là object thuộc về cha. Cha không biết, không render lại, và một component khác dùng chung object đó sẽ hiển thị giá trị lạ. Giữ props bất biến đảm bảo dữ liệu chỉ đổi ở **một chỗ** là nơi sở hữu state.

**Con báo lên bằng cách nào?** Cha truyền xuống một hàm (callback) qua props. Con gọi hàm đó khi có sự kiện. Hàm chạy trong phạm vi của cha (nhờ closure, xem [closure và this](#/frontend/junior/closure-this)), gọi setter của cha, và cha render lại với dữ liệu mới, truyền xuống con. Vòng lặp luôn là: **dữ liệu đi xuống, sự kiện đi lên**.

**Lifting state up:** khi hai component anh em cần dùng chung một dữ liệu, chuyển state lên component cha gần nhất của chúng, truyền xuống qua props, và truyền thêm callback để con cập nhật. Như sơ đồ dưới đây: `SearchBox` và `ResultList` không nói chuyện trực tiếp, mọi thứ đi qua `ProductPage`.

`children` là một prop đặc biệt: những gì đặt giữa thẻ mở và đóng. Nó cho phép viết component bọc như `<Modal>...</Modal>`, `<Card>...</Card>`. Vì `children` chỉ là element (object), component bọc có thể đặt nó vào bất kỳ đâu trong JSX của mình.

Quy tắc vàng: **component phải là hàm thuần với props và state.** Cùng props và state thì cùng kết quả. Side effect đặt trong event handler hoặc `useEffect`.
:::
:::en
## 5. Props and one-way data flow

| | Props | State |
|---|---|---|
| Source | Passed in by the parent | Owned by the component itself |
| Mutable? | **Read-only** inside the child | Changed through the `setState` function |
| On change | Parent re-renders, child gets new props | That component re-renders |
| Stored where | In the element the parent creates | In the component's node in the tree |
| Used for | Configuration, external data, callbacks | Data that changes with interaction: inputs, open/closed, lists |

**What are props really?** Just the `props` object inside the element the parent creates on each render. When the parent re-renders, it creates a new element with a new props object, and React calls the child with it. The child has no way to "push" a value back into the parent's props, because props are just a function argument.

**Why are props read-only?** If the child mutates `props.user.name`, it's mutating an object owned by the parent. The parent doesn't know, doesn't re-render, and another component sharing that object shows a strange value. Keeping props immutable guarantees data changes in **one place**: wherever the state is owned.

**How does a child report up?** The parent passes a function (callback) down as a prop. The child calls it on an event. The function runs in the parent's scope (thanks to closures, see [closures and this](#/frontend/junior/closure-this)), calls the parent's setter, and the parent re-renders with new data and passes it down. The loop is always: **data flows down, events flow up**.

**Lifting state up:** when two sibling components need the same data, move the state to their closest common parent, pass it down as props, and pass a callback so the children can update it. As in the diagram below: `SearchBox` and `ResultList` never talk directly; everything goes through `ProductPage`.

`children` is a special prop: whatever sits between the opening and closing tags. It lets you write wrappers like `<Modal>...</Modal>` or `<Card>...</Card>`. Since `children` is just elements (objects), the wrapper can place it anywhere in its own JSX.

The golden rule: **a component must be a pure function of its props and state.** Same props and state, same output. Side effects go in event handlers or `useEffect`.
:::

```mermaid
flowchart TD
    P["ProductPage (owns query state)"]
    S["SearchBox"]
    L["ResultList"]
    P -- "props: value = query" --> S
    P -- "props: onChange = setQuery" --> S
    P -- "props: items filtered by query" --> L
    S -. "event: onChange(text) calls parent setter" .-> P
```

```jsx
function ProductPage({ products }) {
  const [query, setQuery] = useState('')
  const visible = products.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())) // derived, not stored

  return (
    <>
      <SearchBox value={query} onChange={setQuery} />
      <ResultList items={visible} />
    </>
  )
}

function SearchBox({ value, onChange }) {
  return <input value={value} onChange={(e) => onChange(e.target.value)} />
}

function ResultList({ items }) {
  return (
    <ul>
      {items.map((p) => (
        <li key={p.id}>{p.name}</li>
      ))}
    </ul>
  )
}
```

:::vi
## 6. State là ảnh chụp của mỗi lần render

`const [count, setCount] = useState(0)` trả về giá trị hiện tại và hàm cập nhật. Câu hỏi phỏng vấn kinh điển là: "vì sao gọi `setCount(count + 1)` xong, `console.log(count)` vẫn in giá trị cũ?". Câu trả lời không phải "vì setState bất đồng bộ" một cách mơ hồ, mà là:

1. Mỗi lần render, React gọi hàm component. `useState` trả về giá trị của state **tại thời điểm đó**, và JavaScript gán nó vào một hằng số cục bộ `count`.
2. Mọi hàm được tạo trong lần render đó (event handler, callback trong `setTimeout`) **đóng gói (closure)** chính hằng số `count` của lần render đó.
3. `setCount` không thể sửa hằng số đã gán. Nó chỉ xếp một bản cập nhật vào hàng đợi.
4. Lần render sau, React gọi hàm component lại từ đầu, và `useState` trả về giá trị mới, gán vào một hằng số `count` **mới**, của lần render mới.

Nghĩa là mỗi lần render có bộ props, state, event handler riêng, giống như một khung hình trong phim. Handler của khung hình 1 mãi mãi thấy `count` của khung hình 1.

Theo dõi ví dụ: `count` đang là 0, người dùng bấm nút, handler gọi `setCount(count + 1)` rồi đặt `setTimeout(() => alert(count), 3000)`. Trong 3 giây chờ, người dùng bấm thêm 2 lần.

| Thời điểm | Lần render | `count` trong lần render đó | Việc xảy ra |
|---|---|---|---|
| t=0 | #1 | 0 | Click 1: xếp cập nhật 0+1, hẹn alert với `count` của render #1 |
| ngay sau | #2 | 1 | Click 2: xếp 1+1, hẹn alert với `count` của render #2 |
| ngay sau | #3 | 2 | Click 3: xếp 2+1, hẹn alert với `count` của render #3 |
| ngay sau | #4 | 3 | Màn hình hiện 3 |
| t=3s | | | Lần lượt alert 0, 1, 2 (không phải 3, 3, 3) |

Thiết kế này có chủ đích: handler luôn thấy dữ liệu **nhất quán** với giao diện mà người dùng nhìn thấy lúc bấm. Nếu bạn thật sự cần giá trị mới nhất trong một callback chạy sau (ví dụ trong interval), có hai công cụ: dạng hàm của setter (phần sau), hoặc `useRef` (xem [React hooks chuyên sâu](#/frontend/junior/react-hooks)).
:::
:::en
## 6. State is a snapshot per render

`const [count, setCount] = useState(0)` returns the current value and an updater. The classic interview question: "why does `console.log(count)` still print the old value right after `setCount(count + 1)`?". The answer isn't a vague "because setState is async", but this:

1. On each render, React calls your component function. `useState` returns the state's value **at that moment**, and JavaScript binds it to a local constant `count`.
2. Every function created during that render (event handlers, `setTimeout` callbacks) **closes over** that render's `count` constant.
3. `setCount` can't modify an already-bound constant. It only queues an update.
4. On the next render, React calls the component function from the top again, and `useState` returns the new value, bound to a **new** `count` constant belonging to the new render.

So every render has its own props, state and event handlers, like a frame in a film. Frame 1's handler forever sees frame 1's `count`.

Follow an example: `count` is 0, the user clicks, the handler calls `setCount(count + 1)` and schedules `setTimeout(() => alert(count), 3000)`. During the 3-second wait the user clicks twice more.

| Time | Render | `count` in that render | What happens |
|---|---|---|---|
| t=0 | #1 | 0 | Click 1: queue 0+1, schedule alert with render #1's `count` |
| right after | #2 | 1 | Click 2: queue 1+1, schedule alert with render #2's `count` |
| right after | #3 | 2 | Click 3: queue 2+1, schedule alert with render #3's `count` |
| right after | #4 | 3 | Screen shows 3 |
| t=3s | | | Alerts 0, 1, 2 in turn (not 3, 3, 3) |

This is deliberate: a handler always sees data **consistent** with the UI the user was looking at when they clicked. If you truly need the latest value in a callback that runs later (say, in an interval), there are two tools: the updater form of the setter (next section), or `useRef` (see [React hooks in depth](#/frontend/junior/react-hooks)).
:::

:::vi
## 7. Hàng đợi cập nhật và batching

**Batching (gộp)**: React không render lại sau mỗi lần gọi setter. Nó gom mọi cập nhật xảy ra trong cùng một sự kiện, đợi handler chạy xong, rồi mới render **một lần**. Lý do: nếu một handler gọi 3 setter mà mỗi lần lại render, ta tốn 3 lần tính toán và có thể hiện ra 2 trạng thái trung gian vô nghĩa.

Trước React 18, batching chỉ áp dụng trong event handler của React; cập nhật trong `setTimeout` hay sau `await` thì mỗi lần một render. **Từ React 18** (khi dùng `createRoot`), batching tự động áp dụng ở mọi nơi, gọi là **automatic batching**. Nếu thật sự cần render ngay, có `flushSync` từ `react-dom`, nhưng hiếm khi cần.

**Hàng đợi cập nhật hoạt động thế nào?** Mỗi `useState` có một hàng đợi. Setter nhận hai loại đối số:
- **Giá trị** (`setN(5)`, `setN(n + 1)`): nghĩa là "thay bằng giá trị này". Lưu ý `n + 1` được tính **ngay lúc gọi**, bằng `n` của ảnh chụp hiện tại.
- **Hàm cập nhật (updater)** (`setN(x => x + 1)`): nghĩa là "lấy giá trị đứng trước trong hàng đợi, rồi biến đổi". Hàm được lưu lại và gọi ở lần render sau.

Ở lần render kế tiếp, React lấy giá trị state hiện tại làm điểm xuất phát rồi đi qua hàng đợi **theo thứ tự**:

1. Gặp giá trị: kết quả = giá trị đó (bỏ qua mọi thứ trước nó).
2. Gặp hàm: kết quả = hàm(kết quả hiện tại).
3. Hết hàng đợi: đó là state của lần render mới.

Ví dụ, `n` đang là 0, handler gọi lần lượt `setN(n + 1)`, `setN(x => x * 10)`, `setN(n + 5)`, `setN(x => x + 1)`:

| Phần tử hàng đợi | Loại | Kết quả sau khi xử lý |
|---|---|---|
| (bắt đầu) | | 0 |
| `0 + 1` (đã tính khi gọi) | giá trị 1 | 1 |
| `x => x * 10` | hàm | 10 |
| `0 + 5` (đã tính khi gọi) | giá trị 5 | 5 |
| `x => x + 1` | hàm | 6 |

Kết quả: render mới có `n = 6`, và chỉ render **một lần**. Đây chính là lý do gọi `setCount(count + 1)` ba lần chỉ tăng 1: cả ba đều là "thay bằng 1".

**Bỏ qua render (bail out).** Nếu giá trị mới bằng giá trị cũ theo `Object.is`, React có thể bỏ qua việc render lại component và các con của nó. Đây là điểm nối sang phần bất biến.

**Bất biến (immutability).** `Object.is` với object và mảng chỉ so **tham chiếu**. Nếu bạn `todos.push(x)` rồi `setTodos(todos)`, tham chiếu không đổi, React thấy "không có gì mới" và có thể không render. Tệ hơn, các tối ưu như `React.memo`, dependency của `useEffect` cũng so tham chiếu nên cũng không nhận ra. Luôn tạo object hoặc mảng **mới**: spread, `map`, `filter`. Bất biến còn có lợi ích phụ: ảnh chụp của lần render cũ không bị sửa ngầm, nên các closure ở mục 6 luôn thấy đúng dữ liệu của chúng.

Ngoài ra, `useState(expensiveFn())` gọi `expensiveFn` **mỗi lần render** (vì đối số được tính trước khi `useState` chạy), dù React chỉ dùng giá trị ở lần đầu. Dùng `useState(() => expensiveFn())` (lazy initializer) để chỉ gọi một lần.
:::
:::en
## 7. The update queue and batching

**Batching**: React doesn't re-render after every setter call. It collects all updates made during the same event, waits for the handler to finish, then renders **once**. Why: if a handler calls 3 setters and each one rendered, you'd pay for 3 computations and might flash 2 meaningless intermediate states.

Before React 18, batching only applied inside React event handlers; updates in a `setTimeout` or after an `await` caused one render each. **Since React 18** (when using `createRoot`), batching applies everywhere automatically, called **automatic batching**. If you truly need to render immediately there's `flushSync` from `react-dom`, but you rarely need it.

**How does the update queue work?** Each `useState` has a queue. The setter accepts two kinds of argument:
- **A value** (`setN(5)`, `setN(n + 1)`): means "replace with this value". Note that `n + 1` is computed **at call time**, using the current snapshot's `n`.
- **An updater function** (`setN(x => x + 1)`): means "take whatever comes before me in the queue and transform it". The function is stored and called during the next render.

On the next render, React starts from the current state value and walks the queue **in order**:

1. A value: result = that value (discarding everything before it).
2. A function: result = fn(current result).
3. End of queue: that's the new render's state.

For example, with `n` at 0, a handler calls `setN(n + 1)`, `setN(x => x * 10)`, `setN(n + 5)`, `setN(x => x + 1)` in turn:

| Queue entry | Kind | Result after processing |
|---|---|---|
| (start) | | 0 |
| `0 + 1` (computed at call time) | value 1 | 1 |
| `x => x * 10` | function | 10 |
| `0 + 5` (computed at call time) | value 5 | 5 |
| `x => x + 1` | function | 6 |

Result: the new render has `n = 6`, and there's only **one** render. That's exactly why calling `setCount(count + 1)` three times only adds 1: all three say "replace with 1".

**Bailing out.** If the new value equals the old one by `Object.is`, React may skip re-rendering the component and its children. That's the bridge to immutability.

**Immutability.** For objects and arrays, `Object.is` compares only **references**. If you `todos.push(x)` and then `setTodos(todos)`, the reference is unchanged, React sees "nothing new" and may not render. Worse, optimizations like `React.memo` and `useEffect` dependencies also compare references, so they miss it too. Always create a **new** object or array: spread, `map`, `filter`. Immutability has a side benefit: an old render's snapshot is never silently modified, so the closures from section 6 always see their own correct data.

Also, `useState(expensiveFn())` calls `expensiveFn` **on every render** (the argument is evaluated before `useState` runs), even though React only uses it the first time. Use `useState(() => expensiveFn())` (a lazy initializer) to call it once.
:::

```jsx
function Counter() {
  const [count, setCount] = useState(0)

  function addThreeBroken() {
    setCount(count + 1)
    setCount(count + 1)
    setCount(count + 1) // queue: [1, 1, 1] -> ends at +1
  }

  function addThree() {
    setCount((c) => c + 1)
    setCount((c) => c + 1)
    setCount((c) => c + 1) // queue: [c=>c+1, c=>c+1, c=>c+1] -> +3
  }

  return <button onClick={addThree}>{count}</button>
}

function TodoList() {
  const [todos, setTodos] = useState(() => loadTodosFromStorage()) // lazy initializer: runs once

  // ❌ mutation: same array reference, React may skip the render
  // todos.push(newTodo); setTodos(todos)

  const add = (text) => setTodos((prev) => [...prev, { id: crypto.randomUUID(), text, done: false }])
  const toggle = (id) =>
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))
  const remove = (id) => setTodos((prev) => prev.filter((t) => t.id !== id))

  return (
    <ul>
      {todos.map((t) => (
        <li key={t.id} onClick={() => toggle(t.id)}>
          {t.text}
        </li>
      ))}
    </ul>
  )
}
```

:::vi
## 8. React lưu hook ở đâu, và vì sao có quy tắc hooks

Khi bạn viết `useState(0)`, bạn không đặt tên cho state. Vậy ở lần render thứ hai, làm sao React biết `useState` nào ứng với giá trị nào? Câu trả lời: **theo thứ tự gọi**.

Cơ chế, ở mức đủ để hiểu:

1. Mỗi vị trí component trên cây (fiber) giữ một **danh sách các ô hook**, theo thứ tự. Bên trong React đây là một danh sách liên kết.
2. **Lần render đầu (mount):** mỗi lần gọi hook, React tạo một ô mới ở cuối danh sách và lưu giá trị khởi tạo vào đó. Gọi `useState` 3 lần thì có 3 ô: ô 0, ô 1, ô 2.
3. **Các lần render sau (update):** React đặt một con trỏ về đầu danh sách. Mỗi lần gọi hook, nó đọc ô tại con trỏ rồi dịch con trỏ sang ô kế tiếp. `useState` thứ nhất đọc ô 0, thứ hai đọc ô 1...
4. React **không** kiểm tra hook gọi ở dòng nào hay tên biến là gì. Nó chỉ biết "đây là hook thứ N".

Từ đó suy ra **hai quy tắc của hooks**:

1. Chỉ gọi hook ở **cấp cao nhất** của component hoặc custom hook: không trong `if`, vòng lặp, hay sau `return` sớm. Như vậy số lượng và thứ tự hook giống hệt nhau ở mọi lần render.
2. Chỉ gọi hook trong **function component hoặc custom hook**, không trong hàm JS thường. Hàm thường không chạy trong lúc React đang render một component, nên không có danh sách ô nào để gắn vào.

Hãy xem điều gì xảy ra nếu vi phạm. Component có `useState('An')` cho `name`, rồi `if (name !== '') useState(0)` cho `age`, rồi `useState('light')` cho `theme`. Ở lần render 2, người dùng xóa tên:

| Thứ tự gọi | Lần 1: hook | Lần 1: ô đọc | Lần 2: hook | Lần 2: ô đọc |
|---|---|---|---|---|
| 1 | `name` | ô 0 = 'An' | `name` | ô 0 = '' |
| 2 | `age` | ô 1 = 0 | `theme` (vì `age` bị bỏ qua) | ô 1 = 0 ❌ |
| 3 | `theme` | ô 2 = 'light' | (không có) | ô 2 bị bỏ lơ |

`theme` nhận số `0` thay vì `'light'`. Với `useEffect` hay `useRef`, lệch thứ tự còn gây lỗi khó hiểu hơn. Thực tế React phát hiện số hook thay đổi giữa các lần render và báo lỗi, nhưng bạn không nên dựa vào điều đó. Plugin ESLint `eslint-plugin-react-hooks` bắt lỗi này ngay lúc viết code.

Vì sao React chọn thiết kế "theo thứ tự" thay vì bắt đặt tên? Vì nó cho phép **custom hook** ghép lại tự do: một custom hook gọi 3 hook bên trong, dùng 2 lần trong cùng component, mà không bao giờ trùng tên. Cái giá là quy tắc trên.

Nếu cần điều kiện, đặt điều kiện **bên trong** hook (ví dụ kiểm tra trong thân `useEffect`), hoặc tách phần có điều kiện ra một component con.
:::
:::en
## 8. Where React stores hooks, and why the rules of hooks exist

When you write `useState(0)`, you don't name the state. So on the second render, how does React know which `useState` maps to which value? Answer: **by call order**.

The mechanism, at the level needed to understand it:

1. Each component position in the tree (fiber) holds an ordered **list of hook slots**. Internally it's a linked list.
2. **First render (mount):** on each hook call, React creates a new slot at the end of the list and stores the initial value. Three `useState` calls make three slots: slot 0, slot 1, slot 2.
3. **Later renders (update):** React resets a cursor to the head of the list. On each hook call it reads the slot under the cursor and advances the cursor. The first `useState` reads slot 0, the second reads slot 1...
4. React does **not** check which line called the hook or what the variable is named. It only knows "this is hook number N".

This gives the **two rules of hooks**:

1. Only call hooks at the **top level** of a component or custom hook: not inside `if`, loops, or after an early `return`. That way the number and order of hooks is identical on every render.
2. Only call hooks from **function components or custom hooks**, not regular JS functions. A regular function doesn't run while React is rendering a component, so there's no slot list to attach to.

See what happens if you break the rule. A component has `useState('An')` for `name`, then `if (name !== '') useState(0)` for `age`, then `useState('light')` for `theme`. On render 2 the user has cleared the name:

| Call order | Render 1: hook | Render 1: slot read | Render 2: hook | Render 2: slot read |
|---|---|---|---|---|
| 1 | `name` | slot 0 = 'An' | `name` | slot 0 = '' |
| 2 | `age` | slot 1 = 0 | `theme` (since `age` was skipped) | slot 1 = 0 ❌ |
| 3 | `theme` | slot 2 = 'light' | (none) | slot 2 ignored |

`theme` gets the number `0` instead of `'light'`. With `useEffect` or `useRef`, the mismatch causes even stranger bugs. In practice React detects the hook count changing between renders and throws an error, but don't rely on that. The `eslint-plugin-react-hooks` ESLint plugin catches it as you type.

Why did React choose "by order" instead of requiring names? Because it lets **custom hooks** compose freely: a custom hook calling 3 hooks inside can be used twice in one component without any name collisions. The price is the rules above.

If you need a condition, put it **inside** the hook (e.g. a check in the `useEffect` body), or move the conditional part into a child component.
:::

```mermaid
flowchart LR
    subgraph Fiber["Fiber for ProfileForm"]
        S0["slot 0: name = 'An'"] --> S1["slot 1: age = 0"] --> S2["slot 2: theme = 'light'"]
    end
    H1["1st hook call"] -. "reads" .-> S0
    H2["2nd hook call"] -. "reads" .-> S1
    H3["3rd hook call"] -. "reads" .-> S2
```

```jsx
// ❌ Breaks the rules: hook count changes when name is empty
function ProfileForm() {
  const [name, setName] = useState('An')
  if (name !== '') {
    const [age, setAge] = useState(0)
  }
  const [theme, setTheme] = useState('light')
}

// ✅ Always call the hook; apply the condition to how you use it
function ProfileFormFixed() {
  const [name, setName] = useState('An')
  const [age, setAge] = useState(0)
  const [theme, setTheme] = useState('light')
  const showAge = name !== ''
  return <div>{showAge && <AgeInput value={age} onChange={setAge} />}</div>
}
```

:::vi
## 9. Render list và key

Khi render mảng bằng `map`, mỗi phần tử cần một prop `key` **ổn định và duy nhất trong danh sách anh em**. Ở mục 3 ta thấy React giữ state theo **vị trí** trên cây. Với danh sách, "vị trí" mặc định là chỉ số trong mảng. Key cho phép React nhận diện phần tử theo **danh tính** thay vì vị trí: phần tử có key `"a7"` ở lần trước và lần này là cùng một phần tử, dù nó đã chuyển từ vị trí 0 sang vị trí 3.

- ✅ Dùng ID từ dữ liệu (`todo.id`, `user.id`).
- ⚠️ Dùng **index** chỉ ổn khi danh sách tĩnh, không bao giờ sắp xếp lại, thêm hay xóa ở giữa.
- ❌ Không dùng `Math.random()` làm key: mỗi lần render key mới, React hủy và tạo lại toàn bộ, mất state và tốn công.

Vì sao index nguy hiểm? Giả sử danh sách `[Táo, Cam]`, mỗi dòng có một ô input chưa lưu. Người dùng gõ "ngon" vào dòng Táo rồi xóa Táo:

| | Trước khi xóa | Sau khi xóa (key = index) | Sau khi xóa (key = id) |
|---|---|---|---|
| key 0 / id táo | Táo, input "ngon" | Cam, input "ngon" ❌ | (bị hủy) |
| key 1 / id cam | Cam, input "" | (bị hủy) | Cam, input "" ✅ |

Với key là index, React thấy key 0 vẫn còn, chỉ đổi chữ từ Táo thành Cam, nên giữ nguyên state nội bộ của nó (ô input "ngon"), còn key 1 biến mất nên bị hủy. Thuật toán so sánh chi tiết được giải thích ở bài [React internals](#/frontend/middle/react-internals).

Key còn có một mẹo hay: đổi `key` của một component sẽ buộc React **tạo mới** nó, reset toàn bộ state. Ví dụ `<ProfileForm key={userId} />` để form tự làm mới khi đổi người dùng.

Lưu ý: `key` không phải prop thật. Nó được tách ra khỏi `props` khi tạo element, nên component con không đọc được `props.key`. Nếu con cần ID, truyền thêm một prop riêng.
:::
:::en
## 9. Rendering lists and keys

When rendering an array with `map`, each item needs a `key` that is **stable and unique among its siblings**. In section 3 we saw React keeps state by **position** in the tree. In a list, the default "position" is the array index. A key lets React identify items by **identity** instead: the item with key `"a7"` last time and this time is the same item, even if it moved from position 0 to position 3.

- ✅ Use an ID from the data (`todo.id`, `user.id`).
- ⚠️ Using the **index** is only OK for static lists that are never reordered and never have items inserted or removed in the middle.
- ❌ Never use `Math.random()` as a key: every render gets new keys, so React destroys and recreates everything, losing state and wasting work.

Why is the index dangerous? Take the list `[Apple, Orange]`, each row with an unsaved input. The user types "tasty" into the Apple row, then deletes Apple:

| | Before delete | After delete (key = index) | After delete (key = id) |
|---|---|---|---|
| key 0 / id apple | Apple, input "tasty" | Orange, input "tasty" ❌ | (destroyed) |
| key 1 / id orange | Orange, input "" | (destroyed) | Orange, input "" ✅ |

With index keys, React sees key 0 still present with its text changed from Apple to Orange, so it keeps that row's internal state (the "tasty" input), and key 1 disappeared so it's destroyed. The detailed diffing algorithm is covered in [React internals](#/frontend/middle/react-internals).

Keys have one more trick: changing a component's `key` forces React to **create it fresh**, resetting all its state. For example `<ProfileForm key={userId} />` resets the form when the user changes.

Note: `key` isn't a real prop. It's pulled out of `props` when the element is created, so the child can't read `props.key`. If the child needs the ID, pass it as a separate prop.
:::

:::vi
## 10. Các hook cơ bản

Bảng dưới đây là những hook bạn dùng hằng ngày. Tất cả đều tuân theo cơ chế "ô hook theo thứ tự" ở mục 8: mỗi hook chiếm một ô và lưu dữ liệu riêng của nó trong ô đó qua các lần render.
:::
:::en
## 10. The basic hooks

The table below lists the hooks you'll use daily. All of them follow the "ordered hook slots" mechanism from section 8: each hook takes one slot and keeps its own data there across renders.
:::

| Hook | Dùng để / Purpose | Lưu gì trong ô / What its slot keeps |
|---|---|---|
| `useState` | State cục bộ / Local state | Giá trị + hàng đợi cập nhật / Value + update queue |
| `useReducer` | State phức tạp với nhiều hành động / Complex state with many actions | Giá trị + reducer / Value + reducer |
| `useEffect` | Đồng bộ với hệ thống bên ngoài sau khi render / Sync with external systems after render | Hàm effect, cleanup, deps / Effect, cleanup, deps |
| `useRef` | Giữ giá trị không gây render lại, truy cập DOM / Mutable value without re-rendering, DOM access | Object `{ current }` ổn định / A stable `{ current }` object |
| `useContext` | Đọc dữ liệu chia sẻ không cần truyền props nhiều tầng / Read shared data without prop drilling | Đọc từ Provider gần nhất / Reads the nearest Provider |
| `useMemo`, `useCallback` | Ghi nhớ giá trị/hàm để tối ưu / Memoize values/functions for optimization | Giá trị + deps lần trước / Last value + deps |

:::vi
`useEffect`, `useRef` và custom hook được đi sâu trong bài [React hooks chuyên sâu](#/frontend/junior/react-hooks); `useMemo`/`useCallback` và khi nào component con render lại ở bài [tối ưu re-render](#/frontend/middle/react-rendering).
:::
:::en
`useEffect`, `useRef` and custom hooks are covered in depth in [React hooks in depth](#/frontend/junior/react-hooks); `useMemo`/`useCallback` and when children re-render in [optimizing re-renders](#/frontend/middle/react-rendering).
:::

:::vi
## 11. Lỗi hay gặp

- **Sửa trực tiếp state** (`state.items.push(x)`) rồi thắc mắc vì sao giao diện không cập nhật. Tham chiếu không đổi nên `Object.is` báo "không đổi".
- **Đọc state ngay sau khi set** và mong thấy giá trị mới. Biến là hằng số của ảnh chụp hiện tại.
- **Lưu state dư thừa**: lưu cả `items` và `itemCount` trong state. Giá trị suy ra được thì tính trong lúc render (`const count = items.length`), tránh hai nguồn sự thật bị lệch nhau.
- **Copy props vào state** (`useState(props.value)`) rồi mong state tự đổi khi props đổi. Giá trị khởi tạo chỉ dùng ở lần render đầu, khi ô hook được tạo.
- **`{count && <Badge />}` khi `count` là 0** sẽ in ra số `0` trên màn hình, vì `0 && x` trả về `0`, và React vẽ số (chỉ bỏ qua `false`, `null`, `undefined`). Dùng `count > 0 && ...`.
- **Gọi hàm thay vì truyền hàm**: `onClick={handleClick()}` chạy ngay lúc render và truyền kết quả của nó làm handler. Nếu hàm đó gọi setter, ta có vòng lặp render vô hạn. Đúng là `onClick={handleClick}` hoặc `onClick={() => handleClick(id)}`.
- **Định nghĩa component bên trong component khác**: mỗi lần render tạo ra một hàm mới, tức type mới, khiến React hủy và tạo lại, mất state.
- **Side effect trong thân component** (gọi API, `document.title = ...` trực tiếp): chạy mỗi lần render, kể cả những lần React bỏ đi. Đặt vào event handler hoặc `useEffect`.
:::
:::en
## 11. Common mistakes

- **Mutating state directly** (`state.items.push(x)`) and wondering why the UI doesn't update. The reference is unchanged, so `Object.is` says "same".
- **Reading state right after setting it** and expecting the new value. The variable is a constant of the current snapshot.
- **Redundant state**: storing both `items` and `itemCount`. Derive what you can during render (`const count = items.length`) to avoid two sources of truth drifting apart.
- **Copying props into state** (`useState(props.value)`) and expecting it to follow prop changes. The initial value is only used on the first render, when the hook slot is created.
- **`{count && <Badge />}` when `count` is 0** renders a literal `0`, because `0 && x` evaluates to `0` and React renders numbers (it only skips `false`, `null`, `undefined`). Use `count > 0 && ...`.
- **Calling instead of passing a function**: `onClick={handleClick()}` runs during render and passes its result as the handler. If it calls a setter, you get an infinite render loop. Use `onClick={handleClick}` or `onClick={() => handleClick(id)}`.
- **Defining a component inside another component**: each render creates a new function, i.e. a new type, so React tears it down and recreates it, losing state.
- **Side effects in the component body** (calling an API, setting `document.title` directly): runs on every render, including ones React discards. Put it in an event handler or `useEffect`.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Props và state khác nhau thế nào? / What's the difference between props and state?</summary>

:::vi
Props là dữ liệu cha truyền xuống, thực chất là đối số của hàm component, nên chỉ đọc trong con. State là dữ liệu component tự quản lý, được React lưu ở vị trí của component trên cây, và thay đổi qua hàm set. State đổi thì component đó render lại; cha render lại thì con nhận props mới. Khi cần chia sẻ state giữa các component anh em, tôi đưa state lên cha chung gần nhất rồi truyền xuống qua props, kèm callback để con cập nhật: dữ liệu đi xuống, sự kiện đi lên.
:::
:::en
Props are data passed down from the parent; they're really the component function's argument, so they're read-only in the child. State is data the component manages itself, stored by React at the component's position in the tree and changed through its setter. When state changes, that component re-renders; when the parent re-renders, the child gets new props. When siblings need to share state, I lift it to the nearest common parent and pass it down as props, with callbacks so children can update it: data down, events up.
:::

</details>

<details>
<summary>Q2. Vì sao không nên sửa trực tiếp state? / Why shouldn't you mutate state directly?</summary>

:::vi
React quyết định có render lại hay không bằng cách so state cũ và mới với `Object.is`, mà với object hay mảng thì đó là so tham chiếu. Sửa trực tiếp thì tham chiếu không đổi, nên React có thể bỏ qua render, và các tối ưu như `React.memo` hay dependency của `useEffect` cũng không nhận ra thay đổi. Ngoài ra, ảnh chụp của các lần render cũ, vẫn đang được closure của handler giữ, sẽ bị sửa ngầm. Bất biến cũng giúp dễ debug và làm được undo. Vì vậy tôi luôn tạo bản mới bằng spread, `map`, `filter`.
:::
:::en
React decides whether to re-render by comparing old and new state with `Object.is`, which for objects and arrays compares references. Mutating keeps the same reference, so React may skip the render, and optimizations like `React.memo` or `useEffect` dependencies miss the change too. On top of that, older render snapshots still held by handler closures get silently modified. Immutability also makes debugging and undo easier. So I always create new copies with spread, `map` or `filter`.
:::

</details>

<details>
<summary>Q3. Đoán giá trị sau khi click / Predict the value after one click</summary>

```jsx
function App() {
  const [n, setN] = useState(0)
  const onClick = () => {
    setN(n + 1)
    setN((x) => x + 2)
    setN(n + 10)
    setN((x) => x * 2)
    console.log(n)
  }
  return <button onClick={onClick}>{n}</button>
}
```

:::vi
Console in `0` vì `n` là hằng số của ảnh chụp lần render hiện tại. Hàng đợi cập nhật là: giá trị 1, hàm `x + 2`, giá trị 10 (vì `n + 10` tính bằng `n = 0` lúc gọi), hàm `x * 2`. React xử lý theo thứ tự: 1, rồi 3, rồi thay bằng 10, rồi 20. Nút hiển thị `20`, và chỉ có một lần render nhờ batching.
:::
:::en
The console prints `0` because `n` is a constant of the current render's snapshot. The update queue is: value 1, function `x + 2`, value 10 (since `n + 10` is computed with `n = 0` at call time), function `x * 2`. React processes it in order: 1, then 3, then replaced by 10, then 20. The button shows `20`, with a single render thanks to batching.
:::

</details>

<details>
<summary>Q4. Key trong list dùng để làm gì? Dùng index làm key có sao không? / What are keys for? Is using the index as a key OK?</summary>

:::vi
React giữ state theo vị trí trên cây; trong danh sách, key thay vị trí bằng danh tính, để React biết phần tử nào được thêm, xóa hay di chuyển giữa các lần render. Index chỉ ổn với danh sách tĩnh. Nếu danh sách bị sắp xếp lại hoặc thêm xóa ở giữa, index của phần tử đổi, React gắn state nội bộ như giá trị input cho nhầm phần tử, và cập nhật DOM nhiều hơn cần thiết. Nên dùng ID ổn định từ dữ liệu. Ngoài ra, tôi dùng việc đổi `key` có chủ đích để reset state của một component.
:::
:::en
React keeps state by position in the tree; in a list, keys replace position with identity, so React knows which items were added, removed or moved between renders. The index is only fine for static lists. If items are reordered or inserted/removed in the middle, indexes shift, React attaches internal state like input values to the wrong item, and does more DOM work than needed. Use a stable ID from the data. I also change a `key` deliberately to reset a component's state.
:::

</details>

<details>
<summary>Q5. Vì sao không được gọi hook trong if? / Why can't you call a hook inside an if?</summary>

:::vi
React không biết tên state. Nó lưu dữ liệu của các hook thành một danh sách ô theo thứ tự trên nút của component, và ở mỗi lần render đọc lần lượt: hook thứ nhất đọc ô 0, hook thứ hai đọc ô 1. Nếu một hook nằm trong `if` và lần này bị bỏ qua, mọi hook phía sau bị lệch một ô và nhận nhầm dữ liệu của hook khác. Thiết kế theo thứ tự là để custom hook ghép lại được mà không trùng tên. Nếu cần điều kiện, tôi đặt điều kiện bên trong hook hoặc tách component con.
:::
:::en
React doesn't know state names. It stores hook data as an ordered list of slots on the component's node and reads them in turn on each render: the first hook reads slot 0, the second reads slot 1. If a hook sits inside an `if` and is skipped this time, every later hook shifts by one slot and gets another hook's data. The order-based design is what lets custom hooks compose without name collisions. When I need a condition, I put it inside the hook or split out a child component.
:::

</details>

<details>
<summary>Q6. "Render" trong React nghĩa là gì? Render có phải là cập nhật DOM không? / What does "render" mean in React? Is it the same as updating the DOM?</summary>

:::vi
Không. Render là React gọi các hàm component để lấy cây element mới, rồi so với cây cũ. Đó là việc tính toán thuần, có thể bị gọi nhiều lần hoặc bỏ đi. Cập nhật DOM xảy ra ở giai đoạn commit, chỉ với những chỗ thực sự khác. Vì vậy một component có thể render lại mà DOM không đổi gì. Sau commit, trình duyệt vẽ, rồi React chạy `useEffect`. Hiểu điều này giúp giải thích vì sao thân component phải thuần và side effect phải nằm trong effect hoặc event handler.
:::
:::en
No. Rendering is React calling component functions to get a new element tree and comparing it with the old one. It's pure computation that may run several times or be discarded. DOM updates happen in the commit phase, only where things actually differ. So a component can re-render without any DOM change. After commit the browser paints, and then React runs `useEffect`s. Knowing this explains why the component body must be pure and side effects belong in effects or event handlers.
:::

</details>

:::vi
## 13. Tóm tắt

- React là declarative: `UI = f(state)`. JSX biên dịch thành lời gọi hàm tạo element, là object mô tả giao diện.
- Mỗi cập nhật đi qua **trigger → render (gọi component, so cây) → commit (sửa DOM)**, sau đó trình duyệt vẽ và `useEffect` chạy.
- Props là đối số chỉ đọc, đi từ cha xuống; sự kiện đi lên qua callback; chia sẻ thì lift state up.
- State là ảnh chụp của mỗi lần render; setter chỉ xếp cập nhật vào hàng đợi, được gộp (batching) và xử lý theo thứ tự ở lần render sau. Dùng dạng hàm khi phụ thuộc giá trị trước.
- So sánh bằng `Object.is`, nên luôn cập nhật bất biến.
- Hook được lưu theo thứ tự gọi trên nút của component, vì vậy chỉ gọi hook ở cấp cao nhất.
- Key cho React nhận diện phần tử theo danh tính; dùng ID ổn định, đổi key để reset state.
:::
:::en
## 13. Summary

- React is declarative: `UI = f(state)`. JSX compiles into function calls that create elements, objects describing the UI.
- Every update goes **trigger → render (call components, diff trees) → commit (patch DOM)**, then the browser paints and `useEffect` runs.
- Props are read-only arguments flowing down from the parent; events flow up via callbacks; lift state up to share it.
- State is a per-render snapshot; setters only queue updates, which are batched and processed in order on the next render. Use the updater form when depending on the previous value.
- Comparison uses `Object.is`, so always update immutably.
- Hooks are stored by call order on the component's node, so only call hooks at the top level.
- Keys let React identify items by identity; use stable IDs, and change a key to reset state.
:::
