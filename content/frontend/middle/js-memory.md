---
title_vi: Memory leak và garbage collection trong JavaScript
title_en: Memory leaks and garbage collection in JavaScript
summary_vi: JavaScript tự dọn bộ nhớ, vậy sao ứng dụng vẫn bị rò rỉ? Bài viết đi từng bước qua cách cấp phát trên heap, reachability, thuật toán đánh dấu ba màu, generational GC của V8 (scavenge, promotion, write barrier), cách closure và DOM giữ object sống, các nguồn leak trong SPA và cách đọc heap snapshot (retained size, retainers) để tìm đúng dòng code gây leak.
summary_en: JavaScript cleans up memory for you, so why do apps still leak? This walks step by step through heap allocation, reachability, tri-color marking, V8's generational GC (scavenges, promotion, write barriers), how closures and the DOM keep objects alive, the usual SPA leak sources, and how to read a heap snapshot (retained size, retainers) to find the exact line that leaks.
tags: javascript, memory, performance, devtools, react, interview
---

:::vi
## 1. Vấn đề: "có GC rồi sao vẫn leak?"

JavaScript có **garbage collector (GC)**: bạn không tự `free` bộ nhớ như trong C. Điều đó khiến nhiều người nghĩ JS không thể rò rỉ bộ nhớ. Thực tế GC chỉ thu hồi những gì **không còn ai với tới được**. Nếu code của bạn vô tình giữ một tham chiếu (một listener chưa gỡ, một timer chưa clear, một Map cache chỉ tăng không giảm), GC không có cách nào biết đó là "rác". Với GC, "còn được tham chiếu" nghĩa là "còn dùng", bất kể bạn có định dùng nữa hay không.

Nói cách khác, **memory leak trong JS là lỗi logic, không phải lỗi của GC**: bộ nhớ mà chương trình không bao giờ dùng lại nhưng vẫn còn đường đi từ root tới nó.

Với trang web truyền thống, leak ít khi lộ ra vì người dùng chuyển trang là cả heap bị bỏ. Với **SPA** người dùng mở cả ngày (dashboard, app chat, công cụ nội bộ), mỗi lần chuyển route lại rò thêm một ít. Sau vài giờ tab chiếm rất nhiều RAM, GC phải làm việc nhiều hơn (heap càng lớn, mỗi lần đánh dấu càng lâu), trang giật dần, và cuối cùng trình duyệt có thể đóng tab vì hết bộ nhớ.

Ở cấp Middle, bạn cần giải thích được GC hoạt động thế nào bên dưới, vì sao một tham chiếu nhỏ có thể giữ cả một cây object khổng lồ, nhận ra các mẫu code gây leak, và **tìm leak bằng DevTools** thay vì đoán.
:::
:::en
## 1. The problem: "we have a GC, so how can it leak?"

JavaScript has a **garbage collector (GC)**: you don't `free` memory yourself like in C. That makes many people think JS can't leak. In reality the GC only reclaims what **nothing can reach anymore**. If your code accidentally keeps a reference (a listener never removed, a timer never cleared, a cache Map that only grows), the GC has no way to know it's "garbage". To a GC, "still referenced" means "still in use", whether or not you ever intend to use it again.

In other words, **a memory leak in JS is a logic bug, not a GC bug**: memory the program will never use again but that still has a path from a root.

On traditional websites leaks rarely show, because navigating away throws the whole heap away. In an **SPA** that users keep open all day (dashboards, chat apps, internal tools), every route change leaks a little more. After a few hours the tab uses a lot of RAM, the GC works harder (a bigger heap means each marking pass takes longer), the page gets sluggish, and eventually the browser may kill the tab for running out of memory.

At mid level you should explain how GC works underneath, why one small reference can keep a huge object tree alive, recognize leaky code patterns, and **find leaks with DevTools** instead of guessing.
:::

:::vi
## 2. Bộ nhớ của một chương trình JS: stack và heap

Engine (ví dụ V8) chia bộ nhớ thành hai vùng chính:

- **Call stack**: mỗi lời gọi hàm có một frame chứa biến cục bộ, tham số, địa chỉ trả về. Frame tự biến mất khi hàm return, nên stack **không cần GC**. Đây cũng là lý do đệ quy quá sâu gây stack overflow chứ không gây leak.
- **Heap**: nơi chứa object, array, function (closure), string, Map... Những thứ này có thể sống lâu hơn hàm đã tạo ra chúng (ví dụ được return ra ngoài, hoặc được gắn vào một listener), nên không thể tự hủy khi hàm kết thúc. Heap là nơi GC làm việc.

Một biến trên stack giữ object thực chất chỉ giữ một **con trỏ** tới vùng nhớ trên heap. Khi bạn viết `const user = { name: 'An' }`, có hai thứ: một ô trên stack (biến `user`) và một object trên heap. Khi hàm return, ô trên stack biến mất, nhưng object trên heap vẫn còn đó cho tới khi GC xác định không còn ai trỏ tới nó.

(Chi tiết nhỏ: V8 lưu số nguyên nhỏ, gọi là Smi, trực tiếp trong con trỏ mà không cấp phát trên heap. Bạn không cần nhớ điều này để tìm leak, nhưng nó giải thích vì sao vòng lặp cộng số nguyên không tạo áp lực GC, còn vòng lặp tạo object `{x, y}` thì có.)

Engine cấp phát trên heap rất nhanh: ở young generation, V8 dùng **bump-pointer allocation**, nghĩa là chỉ cần tăng một con trỏ "vị trí trống tiếp theo" lên đúng kích thước object. Chi phí thật nằm ở lúc dọn.
:::
:::en
## 2. A JS program's memory: stack and heap

The engine (e.g. V8) splits memory into two main areas:

- **The call stack**: each function call has a frame holding locals, arguments and the return address. A frame disappears automatically when the function returns, so the stack **needs no GC**. That's also why runaway recursion causes a stack overflow, not a leak.
- **The heap**: where objects, arrays, functions (closures), strings, Maps and so on live. These can outlive the function that created them (returned to a caller, or attached to a listener), so they can't be destroyed when the function ends. The heap is where the GC works.

A stack variable holding an object actually holds a **pointer** into the heap. When you write `const user = { name: 'An' }`, there are two things: a slot on the stack (the variable `user`) and an object on the heap. When the function returns the stack slot is gone, but the heap object stays until the GC determines nothing points to it.

(A small detail: V8 stores small integers, called Smis, directly inside the pointer without a heap allocation. You don't need this to find leaks, but it explains why a loop adding integers creates no GC pressure while a loop creating `{x, y}` objects does.)

Heap allocation is very fast: in the young generation V8 uses **bump-pointer allocation**, which just advances a "next free spot" pointer by the object's size. The real cost is in the cleanup.
:::

:::vi
## 3. Reachability: tiêu chí sống còn

GC hiện đại không đếm tham chiếu mà dựa trên **reachability** (khả năng với tới được). Hãy hình dung heap là một **đồ thị**: mỗi object là một đỉnh, mỗi thuộc tính trỏ tới object khác là một cạnh. Một object được giữ lại nếu có **một đường đi** từ một **root** tới nó. Root gồm:

- Đối tượng toàn cục (`window` / `globalThis`) và mọi biến khai báo ở top-level của script/module.
- Biến cục bộ và tham số của các hàm đang nằm trên call stack.
- Những thứ trình duyệt đang giữ thay bạn: listener đã gắn vào DOM node trong document, callback của timer đang chờ, callback của `requestAnimationFrame`, kết nối WebSocket đang mở, cây DOM của document...

Sơ đồ dưới đây là một heap nhỏ. `cache` là biến module nên là root; nó trỏ tới `entryA`, `entryA` trỏ tới `bigArray`. Hai object `X` và `Y` trỏ vòng vào nhau nhưng **không có đường nào từ root**, nên cả hai là rác.
:::
:::en
## 3. Reachability: the criterion for survival

Modern GCs don't count references; they're based on **reachability**. Picture the heap as a **graph**: each object is a node, each property pointing at another object is an edge. An object is kept if there is **a path** from some **root** to it. Roots include:

- The global object (`window` / `globalThis`) and every top-level variable of a script/module.
- Local variables and arguments of functions currently on the call stack.
- Things the browser holds on your behalf: listeners attached to DOM nodes in the document, pending timer callbacks, `requestAnimationFrame` callbacks, open WebSocket connections, the document's DOM tree…

The diagram below is a tiny heap. `cache` is a module variable and therefore a root; it points to `entryA`, which points to `bigArray`. Objects `X` and `Y` point at each other in a cycle but have **no path from any root**, so both are garbage.
:::

```mermaid
flowchart LR
    subgraph Roots["GC roots"]
        W["window / globalThis"]
        M["module var: cache"]
        S["stack: locals of running functions"]
        L["browser: listener on button"]
    end
    M --> A["entryA"]
    A --> BA["bigArray (8 MB)"]
    L --> CL["closure onClick"]
    CL --> CTX["context: state, props"]
    W --> DOC["document"]
    DOC --> BTN["button element"]
    X["object X"] --> Y["object Y"]
    Y --> X
```

:::vi
Ba hệ quả quan trọng rút ra từ đồ thị này:

1. **Tham chiếu vòng không gây leak.** `X` và `Y` trỏ nhau nhưng không ai từ root trỏ tới, nên cả hai bị thu hồi. Thuật toán cũ **reference counting** (đếm số tham chiếu tới mỗi object, về 0 thì xóa) không xử lý được vòng: `X` và `Y` mỗi cái còn 1 tham chiếu mãi mãi. IE cũ từng leak vì vòng tham chiếu giữa JS và DOM (DOM khi đó dùng đếm tham chiếu). Mark-and-sweep hiện đại không có vấn đề này.
2. **Một cạnh giữ cả cây con.** Chỉ cần `cache → entryA` còn, toàn bộ `bigArray` 8 MB còn. Leak lớn thường bắt nguồn từ một tham chiếu nhỏ ở đúng chỗ sai.
3. **Root do trình duyệt giữ là nguồn leak phổ biến nhất.** Bạn không thấy biến nào giữ closure `onClick`, nhưng trình duyệt giữ nó trong danh sách listener của `button`. Chừng nào listener còn đó, closure và mọi thứ nó đóng gói còn sống.
:::
:::en
Three important consequences follow from this graph:

1. **Cycles don't leak.** `X` and `Y` point to each other but nothing from a root points to them, so both are reclaimed. The old **reference counting** algorithm (count references to each object, free it at zero) can't handle cycles: `X` and `Y` each keep a count of 1 forever. Old IE famously leaked on JS-DOM cycles (its DOM used reference counting). Modern mark-and-sweep has no such problem.
2. **One edge keeps a whole subtree alive.** As long as `cache → entryA` exists, the entire 8 MB `bigArray` stays. Big leaks usually come from one small reference in the wrong place.
3. **Browser-held roots are the most common leak source.** No variable of yours visibly holds the `onClick` closure, but the browser holds it in `button`'s listener list. As long as the listener stays, the closure and everything it captured stay alive.
:::

:::vi
## 4. Mark-and-sweep từng bước: đánh dấu ba màu

Thuật toán cơ bản có hai pha, **mark** (đánh dấu) và **sweep** (quét dọn). Để đánh dấu hiệu quả và cho phép chia nhỏ công việc, V8 (và hầu hết GC hiện đại) dùng mô hình **ba màu**:

- **Trắng**: chưa thấy. Cuối pha mark, object còn trắng là rác.
- **Xám**: đã thấy (với tới được) nhưng **chưa duyệt** các con trỏ bên trong. Các object xám nằm trong một hàng đợi công việc (worklist).
- **Đen**: đã thấy và đã duyệt hết con trỏ bên trong.

Các bước:

1. Mọi object bắt đầu màu trắng.
2. Tô xám mọi object được root trỏ trực tiếp tới, đưa vào worklist.
3. Lấy một object xám ra, duyệt từng con trỏ của nó: object con nào còn trắng thì tô xám và đưa vào worklist. Sau đó tô object vừa duyệt thành đen.
4. Lặp bước 3 cho tới khi worklist rỗng.
5. **Sweep**: mọi object còn trắng không thể với tới được, vùng nhớ của chúng được đưa vào danh sách vùng trống (free list) để cấp phát lại.
6. **Compact** (tùy lúc): nếu heap bị phân mảnh nhiều, GC dời các object còn sống lại sát nhau và cập nhật mọi con trỏ tới chúng.

Áp dụng cho heap ở mục 3 (chỉ xét các object không phải root):

| Bước | Lấy ra từ worklist | Worklist sau bước | Đen | Còn trắng |
|---|---|---|---|---|
| 0 | | `entryA, closure, document` | | mọi object |
| 1 | `entryA` | `closure, document, bigArray` | entryA | ctx, button, X, Y |
| 2 | `closure` | `document, bigArray, ctx` | + closure | button, X, Y |
| 3 | `document` | `bigArray, ctx, button` | + document | X, Y |
| 4 | `bigArray` | `ctx, button` | + bigArray | X, Y |
| 5 | `ctx` | `button` | + ctx | X, Y |
| 6 | `button` | rỗng | + button | X, Y |
| Sweep | | | | X, Y bị thu hồi |

Điểm mấu chốt: GC **không cần biết** bạn còn dùng `bigArray` hay không. Chỉ cần còn đường đi là nó đen.

**Vì sao cần ba màu mà không chỉ "đã đánh dấu/chưa"?** Vì màu xám cho phép **dừng giữa chừng** rồi tiếp tục: worklist chính là "việc còn dở". Đây là nền tảng của **incremental marking**: V8 chia pha mark thành nhiều lát nhỏ xen giữa các lần chạy JS, thay vì dừng ứng dụng một lần thật lâu.

Nhưng chia nhỏ tạo ra một nguy cơ: trong lúc GC đang tạm nghỉ, code JS có thể gán `blackObj.child = whiteObj` và xóa tham chiếu duy nhất khác tới `whiteObj`. Object đen sẽ không bị duyệt lại, nên `whiteObj` còn trắng và bị thu hồi dù vẫn đang được dùng. Để chặn điều này, engine chèn một **write barrier**: mỗi lần ghi một con trỏ vào object trong lúc đang mark, một đoạn code nhỏ kiểm tra và tô xám object đích nếu cần. Đó là cái giá nhỏ trên mỗi phép gán để đổi lấy pause ngắn.
:::
:::en
## 4. Mark-and-sweep step by step: tri-color marking

The basic algorithm has two phases, **mark** and **sweep**. To mark efficiently and allow the work to be split up, V8 (like most modern GCs) uses a **tri-color** model:

- **White**: not seen yet. Any object still white at the end of marking is garbage.
- **Grey**: seen (reachable) but its outgoing pointers **not yet scanned**. Grey objects sit in a worklist.
- **Black**: seen, and all its outgoing pointers scanned.

The steps:

1. Every object starts white.
2. Color grey every object a root points to directly, and push it on the worklist.
3. Pop a grey object and scan each of its pointers: any white child is colored grey and pushed. Then color the scanned object black.
4. Repeat step 3 until the worklist is empty.
5. **Sweep**: every object still white is unreachable; its memory goes onto a free list for reuse.
6. **Compact** (sometimes): if the heap is badly fragmented, the GC moves surviving objects together and updates every pointer to them.

Applied to the heap in section 3 (non-root objects only):

| Step | Popped | Worklist after | Black | Still white |
|---|---|---|---|---|
| 0 | | `entryA, closure, document` | | everything |
| 1 | `entryA` | `closure, document, bigArray` | entryA | ctx, button, X, Y |
| 2 | `closure` | `document, bigArray, ctx` | + closure | button, X, Y |
| 3 | `document` | `bigArray, ctx, button` | + document | X, Y |
| 4 | `bigArray` | `ctx, button` | + bigArray | X, Y |
| 5 | `ctx` | `button` | + ctx | X, Y |
| 6 | `button` | empty | + button | X, Y |
| Sweep | | | | X, Y reclaimed |

The key point: the GC **doesn't need to know** whether you still use `bigArray`. As long as a path exists, it ends up black.

**Why three colors instead of just "marked/unmarked"?** Because grey lets the GC **stop halfway** and resume later: the worklist is exactly "the unfinished work". That's the basis of **incremental marking**: V8 splits marking into small slices interleaved with JS execution instead of one long stop-the-world pause.

But splitting creates a hazard: while the GC is paused, JS might do `blackObj.child = whiteObj` and drop the only other reference to `whiteObj`. Black objects aren't rescanned, so `whiteObj` stays white and gets freed while still in use. To prevent this, the engine inserts a **write barrier**: on every pointer write during marking, a small piece of code checks and greys the target if needed. It's a small cost on each assignment in exchange for short pauses.
:::

:::vi
## 5. Generational GC trong V8: scavenge và promotion

Đánh dấu toàn bộ heap mỗi lần rất tốn khi heap lớn. V8 dựa vào một quan sát thực nghiệm gọi là **giả thuyết thế hệ (generational hypothesis)**: phần lớn object **chết trẻ** (object tạm trong một hàm, kết quả trung gian của `map`, chuỗi nối tạm...), còn object đã sống lâu thì thường sống tiếp. Vì vậy heap được chia làm hai thế hệ, mỗi thế hệ dọn bằng thuật toán khác nhau.

**Young generation (thế hệ trẻ)** nhỏ, chia làm hai nửa bằng nhau: một nửa đang dùng để cấp phát (from-space) và một nửa trống (to-space). Khi nửa đang dùng đầy, V8 chạy **scavenge** (minor GC):

1. Dừng JS (pause rất ngắn vì vùng nhỏ, và V8 làm song song bằng nhiều luồng phụ).
2. Bắt đầu từ root **và từ các con trỏ old → young** (xem bên dưới), tìm các object trẻ còn sống.
3. **Sao chép** từng object sống sang to-space (hoặc lên old generation nếu nó đã sống sót một lần scavenge trước đó), để lại một "địa chỉ chuyển tiếp" ở chỗ cũ để cập nhật các con trỏ khác.
4. Hoán đổi vai trò hai nửa. Toàn bộ nửa cũ được coi là trống, **không cần duyệt object chết**.

Điểm hay: chi phí scavenge tỉ lệ với **số object còn sống**, không phải số object đã cấp phát. Nếu 95% object đã chết, scavenge gần như miễn phí.

**Old generation (thế hệ già)** lớn hơn nhiều, chứa object đã sống sót qua (thường là) hai lần scavenge. Nó được dọn bằng **mark-sweep-compact** (major GC) như mục 4, ít thường xuyên hơn. V8 thực hiện phần lớn việc đánh dấu **concurrent** (trên luồng phụ trong khi JS vẫn chạy) và **incremental**, sweep cũng chạy concurrent, để pause trên main thread ngắn.

**Vấn đề con trỏ old → young.** Khi scavenge, V8 chỉ muốn duyệt young generation. Nhưng một object già có thể trỏ tới object trẻ (`oldCache.latest = newObj`). Nếu không biết điều này, scavenge sẽ tưởng `newObj` chết. Giải pháp: write barrier ghi lại mọi lần một object già được gán con trỏ tới object trẻ vào một **remembered set**. Scavenge coi các ô trong remembered set như root bổ sung.

**Hệ quả thực tế cho leak:** một object bị giữ lâu sẽ được promote lên old generation, nơi chỉ được dọn khi major GC chạy. Vì vậy khi xem biểu đồ heap, bạn thấy hình răng cưa (minor GC dọn nhanh) đè lên một **đường đáy**. Đường đáy chính là kích thước old generation sau mỗi major GC. Leak biểu hiện là đường đáy tăng dần.
:::
:::en
## 5. Generational GC in V8: scavenges and promotion

Marking the whole heap every time is expensive when the heap is large. V8 relies on an empirical observation called the **generational hypothesis**: most objects **die young** (temporaries inside a function, intermediate `map` results, transient concatenated strings…), while objects that have already lived a while tend to keep living. So the heap is split into two generations, each collected with a different algorithm.

**The young generation** is small and split into two equal halves: one used for allocation (from-space) and one empty (to-space). When the active half fills up, V8 runs a **scavenge** (minor GC):

1. Pause JS (very briefly, since the area is small and V8 uses several helper threads in parallel).
2. Starting from the roots **and from old→young pointers** (see below), find live young objects.
3. **Copy** each live object into to-space (or up to the old generation if it already survived a previous scavenge), leaving a "forwarding address" behind so other pointers can be updated.
4. Swap the halves. The entire old half is considered free; **dead objects are never even visited**.

The nice property: a scavenge costs in proportion to the **number of live objects**, not the number allocated. If 95% of objects are dead, a scavenge is nearly free.

**The old generation** is much larger and holds objects that survived (typically) two scavenges. It's collected with **mark-sweep-compact** (a major GC) as in section 4, less often. V8 does most of the marking **concurrently** (on helper threads while JS keeps running) and **incrementally**, and sweeps concurrently too, to keep main-thread pauses short.

**The old→young pointer problem.** During a scavenge V8 only wants to scan the young generation. But an old object might point to a young one (`oldCache.latest = newObj`). Without knowing that, the scavenge would think `newObj` is dead. The fix: the write barrier records every time an old object gets a pointer to a young object in a **remembered set**. The scavenge treats those slots as extra roots.

**The practical consequence for leaks:** an object held for a long time gets promoted to the old generation, which is only cleaned by a major GC. That's why a heap graph shows a sawtooth (fast minor GCs) on top of a **baseline**. The baseline is the old generation's size after each major GC. A leak shows up as a baseline that keeps rising.
:::

```mermaid
stateDiagram-v2
    [*] --> Nursery: "new object (bump-pointer allocation)"
    Nursery --> Dead: "unreachable at scavenge"
    Nursery --> Intermediate: "survives 1st scavenge (copied)"
    Intermediate --> Dead: "unreachable at scavenge"
    Intermediate --> OldGen: "survives 2nd scavenge (promoted)"
    OldGen --> OldGen: "still reachable at major GC"
    OldGen --> Dead: "unreachable at major GC (swept)"
    Dead --> [*]
```

:::vi
Sơ đồ trạng thái trên tóm tắt vòng đời của một object trong V8. Hầu hết object đi thẳng từ `Nursery` sang `Dead` ở lần scavenge đầu tiên mà không tốn chi phí nào. Một object bị leak sẽ đi hết đường tới `OldGen` và ở đó mãi, vì ở mỗi major GC nó vẫn còn đường đi từ root.

**Áp lực GC (GC pressure)** là một vấn đề khác leak: bộ nhớ không tăng mãi, nhưng code cấp phát quá nhiều object tạm (ví dụ tạo object mới trong mỗi frame animation, hay `array.map().filter().map()` trên mảng lớn trong vòng lặp nóng), khiến scavenge chạy liên tục. Trong Performance panel bạn thấy nhiều khối "Minor GC" dày đặc. Cách xử lý là giảm cấp phát trong đường nóng, không phải tìm retainer.
:::
:::en
The state diagram above summarizes an object's life in V8. Most objects go straight from `Nursery` to `Dead` at their first scavenge at no cost. A leaked object travels all the way to `OldGen` and stays there forever, because at every major GC it still has a path from a root.

**GC pressure** is a different problem from a leak: memory doesn't grow forever, but code allocates so many temporaries (e.g. new objects every animation frame, or `array.map().filter().map()` on a big array in a hot loop) that scavenges run constantly. In the Performance panel you see dense "Minor GC" blocks. The fix is to allocate less on the hot path, not to hunt for retainers.
:::

:::vi
## 6. Closure giữ object sống như thế nào

Closure là nguồn leak khó thấy nhất, vì tham chiếu không nằm trong một biến bạn nhìn thấy. Khi một hàm bên trong dùng biến của hàm bên ngoài, biến đó không thể nằm trên stack nữa (vì stack frame sẽ biến mất khi hàm ngoài return). V8 xử lý thế này:

1. Khi biên dịch hàm ngoài, V8 phân tích xem biến nào được **hàm con nào đó** dùng tới.
2. Những biến đó được đặt vào một object **Context** trên heap, thay vì trên stack. Biến không bị hàm con nào dùng vẫn ở trên stack.
3. Mỗi function object được tạo trong scope đó giữ con trỏ tới **cùng một** Context.
4. Chừng nào còn một function object (closure) sống, Context còn sống, và mọi biến trong Context còn sống.

Bước 3 dẫn tới cái bẫy kinh điển: **các closure trong cùng scope dùng chung một Context**. Xem đoạn code dưới đây: `onScroll` không hề dùng `report`, nhưng `logReport` có dùng, nên `report` nằm trong Context chung. `onScroll` được gắn vào `window` nên sống mãi, kéo theo Context, kéo theo `report` vài chục MB.
:::
:::en
## 6. How closures keep objects alive

Closures are the least visible leak source, because the reference isn't in any variable you can see. When an inner function uses an outer function's variable, that variable can't live on the stack anymore (the stack frame disappears when the outer function returns). V8 handles it like this:

1. When compiling the outer function, V8 works out which variables are used by **some inner function**.
2. Those variables are placed in a **Context** object on the heap instead of on the stack. Variables no inner function uses stay on the stack.
3. Every function object created in that scope holds a pointer to **the same** Context.
4. As long as any of those function objects (closures) is alive, the Context is alive, and so is every variable in it.

Step 3 leads to the classic trap: **closures from the same scope share one Context**. In the code below, `onScroll` never uses `report`, but `logReport` does, so `report` lives in the shared Context. `onScroll` is attached to `window`, so it lives forever, dragging the Context and the multi-megabyte `report` with it.
:::

```js
function initPage() {
  const report = buildHugeReport()          // e.g. tens of MB
  const title = document.querySelector('h1')

  function logReport() {                     // uses `report` → report goes into the shared Context
    console.log(report.rows.length)
  }
  logReport()

  window.addEventListener('scroll', function onScroll() {
    title.classList.toggle('sticky', window.scrollY > 100) // uses only `title`...
  })
  // ...but onScroll shares the Context with logReport, so `report` stays alive
  // for as long as the scroll listener exists.
}

// Fix 1: drop the reference when done
//   let report = buildHugeReport(); logReport(); report = null
// Fix 2: move the long-lived callback into its own scope that never sees `report`
function attachStickyHeader(title) {
  const onScroll = () => title.classList.toggle('sticky', window.scrollY > 100)
  window.addEventListener('scroll', onScroll)
  return () => window.removeEventListener('scroll', onScroll)
}
```

:::vi
Trạng thái sau khi `initPage()` return:

| Thứ | Còn sống? | Vì sao |
|---|---|---|
| stack frame của `initPage` | Không | hàm đã return |
| function `logReport` | Không | không ai giữ nó nữa |
| function `onScroll` | Có | `window` giữ trong danh sách listener |
| Context của `initPage` | Có | `onScroll` trỏ tới nó |
| `title` (h1) | Có | nằm trong Context, và vẫn trong DOM |
| `report` | **Có** | nằm trong cùng Context, dù `onScroll` không dùng |

Hành vi gom biến vào Context là chi tiết cài đặt của engine, có thể khác giữa các engine và phiên bản. Đừng đoán: heap snapshot sẽ cho bạn thấy chính xác (Retainers sẽ ghi `context in onScroll()`).
:::
:::en
State after `initPage()` returns:

| Thing | Alive? | Why |
|---|---|---|
| `initPage`'s stack frame | No | the function returned |
| function `logReport` | No | nothing holds it anymore |
| function `onScroll` | Yes | `window` holds it in its listener list |
| `initPage`'s Context | Yes | `onScroll` points to it |
| `title` (h1) | Yes | in the Context, and still in the DOM |
| `report` | **Yes** | in the same Context, even though `onScroll` doesn't use it |

How variables are grouped into Contexts is an engine implementation detail that can differ between engines and versions. Don't guess: a heap snapshot shows you exactly (the Retainers will say `context in onScroll()`).
:::

:::vi
## 7. DOM, detached DOM và đường đi giữa hai heap

Một phần tử DOM thực ra có hai nửa: object C++ của engine render (trong Chrome là Blink) chứa dữ liệu thật của node, và một **JS wrapper** mà code của bạn cầm (`document.querySelector` trả về wrapper). Chrome trace (lần theo) tham chiếu xuyên qua cả hai phía, nên với bạn, có thể coi DOM node và JS object nằm chung một đồ thị reachability.

**Detached DOM** là phần tử đã bị gỡ khỏi document nhưng vẫn còn đường đi từ root. Kịch bản điển hình:

1. Một component render bảng 5.000 dòng. Code lưu `rowsRef = tbody.children` vào một biến module để "tối ưu".
2. Người dùng chuyển route, framework gỡ `<table>` khỏi document. Document không còn trỏ tới `<table>`.
3. Nhưng biến module vẫn trỏ tới các `<tr>`. Mỗi `<tr>` trỏ tới **cha** (`parentNode`) và các anh em, nên cả cây `<table>` vẫn còn đường đi.
4. Kết quả: một tham chiếu tới **một** node con giữ toàn bộ cây con, cùng mọi listener và dữ liệu gắn trên đó.

Bước 3 là điều nhiều người không ngờ: DOM là đồ thị hai chiều (cha ↔ con, anh ↔ em), nên giữ một node lá cũng giữ cả cây. Trong heap snapshot, gõ "Detached" vào ô lọc sẽ thấy các mục như `Detached HTMLTableRowElement`.
:::
:::en
## 7. The DOM, detached DOM and paths across two heaps

A DOM element really has two halves: a C++ object in the rendering engine (Blink, in Chrome) holding the node's real data, and a **JS wrapper** your code holds (`document.querySelector` returns the wrapper). Chrome traces references across both sides, so for your purposes DOM nodes and JS objects sit in one reachability graph.

**Detached DOM** is an element removed from the document that still has a path from a root. A typical scenario:

1. A component renders a 5,000-row table. Code stores `rowsRef = tbody.children` in a module variable "for performance".
2. The user changes route and the framework removes the `<table>` from the document. The document no longer points to the `<table>`.
3. But the module variable still points to the `<tr>`s. Each `<tr>` points to its **parent** (`parentNode`) and siblings, so the whole `<table>` tree still has a path.
4. Result: a reference to **one** child node keeps the entire subtree alive, along with every listener and piece of data attached to it.

Step 3 surprises many people: the DOM is a bidirectional graph (parent ↔ child, sibling ↔ sibling), so holding one leaf holds the whole tree. In a heap snapshot, typing "Detached" in the filter shows entries like `Detached HTMLTableRowElement`.
:::

:::vi
## 8. Các nguồn leak hay gặp trong SPA

Mọi leak đều có chung một hình dạng: **một thứ sống lâu giữ tham chiếu tới một thứ lẽ ra phải chết theo component**. Sơ đồ dưới đây cho thấy chuỗi sự kiện của leak phổ biến nhất: listener trên `window` không được gỡ khi unmount, và mỗi lần mount lại cộng thêm một bản.
:::
:::en
## 8. Common leak sources in an SPA

Every leak has the same shape: **something long-lived holding a reference to something that should have died with the component**. The diagram below shows the event sequence of the most common one: a listener on `window` not removed on unmount, with every remount adding another copy.
:::

```mermaid
sequenceDiagram
    participant R as React
    participant C as "ChatRoom instance 1"
    participant W as window
    participant GC as Garbage collector
    R->>C: mount, run effect
    C->>W: addEventListener resize, closure holds state and messages
    R->>C: route change, unmount
    Note over C: no cleanup, listener stays registered
    GC->>W: major GC marks from roots
    W-->>GC: listener closure reachable, instance 1 data marked live
    R->>W: remount creates instance 2, adds a second listener
    Note over W,GC: each visit adds one more retained closure, baseline grows
```

:::vi
Danh sách các nguồn hay gặp, mỗi cái kèm "ai là thứ sống lâu":

1. **Event listener không được gỡ** trên `window`, `document`, `body`, hoặc object sống lâu như event bus, WebSocket. Thứ sống lâu: chính `window`/bus.
2. **`setInterval`, `setTimeout` lặp lại** không được clear. Thứ sống lâu: bảng timer của trình duyệt giữ callback.
3. **Subscription và kết nối**: WebSocket, `EventSource`, `IntersectionObserver`/`ResizeObserver`/`MutationObserver`, subscription của store, RxJS... không đóng/hủy.
4. **Detached DOM** do JS giữ tham chiếu (biến module, mảng, Map, ref của thư viện bên thứ ba).
5. **Cache không giới hạn**: `const cache = new Map()` ở module scope, chỉ thêm. Module scope sống suốt vòng đời app.
6. **Closure sống lâu** giữ dữ liệu lớn (mục 6).
7. **Biến toàn cục vô tình**: gán vào biến chưa khai báo ở non-strict mode tạo thuộc tính trên `window`. ES module và TypeScript mặc định strict nên ít gặp, nhưng `window.debugData = hugeObject` để debug rồi quên vẫn có.
8. **Request hoàn thành sau khi unmount**: thường không phải leak vĩnh viễn (Promise settle là thả), nhưng giữ component lâu hơn cần thiết. Dùng `AbortController`.
9. **`console.log` object lớn khi DevTools mở**: console giữ tham chiếu để bạn có thể mở rộng object sau. Khi đo leak, xóa log hoặc nhớ yếu tố này.

Đoạn code dưới so sánh phiên bản leak và phiên bản đúng. Một `AbortController` có thể gỡ listener (qua tùy chọn `signal`) và hủy fetch cùng lúc.
:::
:::en
The common sources, each with "what is the long-lived thing":

1. **Event listeners never removed** from `window`, `document`, `body`, or long-lived objects like an event bus or WebSocket. Long-lived thing: `window`/the bus itself.
2. **`setInterval`, repeating `setTimeout`** never cleared. Long-lived thing: the browser's timer table holding the callback.
3. **Subscriptions and connections**: WebSockets, `EventSource`, `IntersectionObserver`/`ResizeObserver`/`MutationObserver`, store subscriptions, RxJS… never closed or unsubscribed.
4. **Detached DOM** referenced from JS (module variables, arrays, Maps, third-party library refs).
5. **Unbounded caches**: a module-scope `const cache = new Map()` that only grows. Module scope lives for the app's lifetime.
6. **Long-lived closures** holding large data (section 6).
7. **Accidental globals**: assigning to an undeclared variable in sloppy mode creates a `window` property. ES modules and TypeScript are strict by default so it's rarer, but `window.debugData = hugeObject` left behind after debugging still happens.
8. **Requests finishing after unmount**: usually not a permanent leak (the Promise is released once settled), but it keeps the component alive longer than needed. Use `AbortController`.
9. **`console.log` of large objects with DevTools open**: the console keeps a reference so you can expand the object later. When measuring leaks, remove logs or account for this.

The code below compares a leaky version with a correct one. A single `AbortController` can remove listeners (via the `signal` option) and cancel fetches at once.
:::

```tsx
import { useEffect, useState } from 'react'

// ❌ Leaks: listener and interval survive unmount, each mount adds more
function LivePriceBad({ symbol }: { symbol: string }) {
  const [price, setPrice] = useState(0)
  useEffect(() => {
    window.addEventListener('resize', () => console.log(symbol, price))
    setInterval(() => fetchPrice(symbol).then(setPrice), 1000)
  }, [symbol])
  return <span>{price}</span>
}

// ✅ Everything registered in the effect is torn down in its cleanup
function LivePrice({ symbol }: { symbol: string }) {
  const [price, setPrice] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const onResize = () => console.log(symbol)
    window.addEventListener('resize', onResize, { signal: controller.signal })

    const id = setInterval(() => {
      fetchPrice(symbol, controller.signal).then(setPrice).catch(() => {})
    }, 1000)

    return () => {
      controller.abort()   // removes the listener and cancels in-flight fetches
      clearInterval(id)    // the timer table no longer holds the callback
    }
  }, [symbol])
  return <span>{price}</span>
}

declare function fetchPrice(symbol: string, signal?: AbortSignal): Promise<number>
```

:::vi
## 9. Công cụ ngôn ngữ: WeakMap, WeakSet, WeakRef và cache có giới hạn

**WeakMap / WeakSet** giữ key là object một cách **yếu**: cạnh từ WeakMap tới key không được tính khi GC xét reachability. Chính xác hơn, một entry `key → value` chỉ giữ `value` sống **nếu key còn sống nhờ đường khác**. Khi key không còn ai khác trỏ tới, GC thu hồi cả key lẫn value. Cơ chế bên dưới gọi là **ephemeron**: GC phải xử lý các entry WeakMap sau khi đã đánh dấu xong phần còn lại, vì chỉ lúc đó mới biết key có đen hay không.

Hệ quả thiết kế: WeakMap **không duyệt được và không có `size`**. Nếu cho phép duyệt, kết quả sẽ phụ thuộc vào việc GC đã chạy hay chưa, tức là chương trình không còn xác định (deterministic). Dùng WeakMap để gắn metadata vào object mà bạn không sở hữu vòng đời (phần tử DOM, object từ thư viện khác), hoặc memoize kết quả theo object.

**WeakRef** và **FinalizationRegistry** (ES2021) cho phép giữ tham chiếu yếu tới một object và nhận thông báo khi nó bị thu hồi. Thời điểm GC không xác định, thông báo có thể đến muộn hoặc không bao giờ đến, nên đề xuất chính thức khuyên tránh dùng nếu có cách khác. Chỉ dùng cho tối ưu (cache có thể mất), không bao giờ cho logic đúng sai.

**Cache có giới hạn** là cách sửa đúng cho "Map vô hạn": LRU (giữ N phần tử dùng gần nhất), TTL (hết hạn theo thời gian), hoặc cả hai. Thư viện data fetching như TanStack Query có `gcTime` để dọn dữ liệu không còn component nào dùng.
:::
:::en
## 9. Language tools: WeakMap, WeakSet, WeakRef and bounded caches

**WeakMap / WeakSet** hold object keys **weakly**: the edge from the WeakMap to a key doesn't count when the GC decides reachability. More precisely, an entry `key → value` only keeps `value` alive **if the key is alive through some other path**. When nothing else points to the key, the GC reclaims both key and value. The underlying mechanism is called an **ephemeron**: the GC has to process WeakMap entries after marking everything else, because only then does it know whether the key is black.

The design consequence: WeakMaps are **not iterable and have no `size`**. If you could iterate, the result would depend on whether the GC had run yet, making programs non-deterministic. Use a WeakMap to attach metadata to objects whose lifetime you don't own (DOM elements, objects from another library), or to memoize results per object.

**WeakRef** and **FinalizationRegistry** (ES2021) let you hold a weak reference to an object and get notified when it's collected. GC timing is unpredictable and the notification may come late or never, so the proposal authors advise avoiding them when possible. Use them for optimizations (a cache that may lose entries), never for correctness.

**Bounded caches** are the right fix for "an unbounded Map": an LRU (keep the N most recently used), a TTL (expire by time), or both. Data-fetching libraries like TanStack Query have `gcTime` to evict data no component uses anymore.
:::

```js
// Metadata per DOM node without keeping removed nodes alive
const tooltipState = new WeakMap()

function attachTooltip(el, text) {
  tooltipState.set(el, { text, shown: false })
}
// When `el` is removed from the DOM and no other references remain,
// its WeakMap entry becomes collectable too.

// Simple bounded LRU cache: Map preserves insertion order
function createLru(limit = 100) {
  const map = new Map()
  return {
    get(key) {
      if (!map.has(key)) return undefined
      const value = map.get(key)
      map.delete(key)
      map.set(key, value) // move to most-recent position
      return value
    },
    set(key, value) {
      map.delete(key)
      map.set(key, value)
      if (map.size > limit) map.delete(map.keys().next().value) // evict oldest
    },
  }
}
```

:::vi
## 10. Tìm leak bằng Chrome DevTools

Quy trình tìm leak là một vòng lặp có phương pháp, như sơ đồ dưới đây. Đừng sửa theo cảm tính: một leak thật luôn có một chuỗi retainer cụ thể, và bạn chỉ xong khi chuỗi đó biến mất.
:::
:::en
## 10. Finding leaks with Chrome DevTools

Leak hunting is a methodical loop, as the diagram below shows. Don't fix by gut feeling: a real leak always has a concrete retainer chain, and you're done only when that chain is gone.
:::

```mermaid
flowchart TD
    A["Pick one repeatable action (open/close modal, switch route)"] --> B["Performance monitor: watch JS heap and DOM nodes"]
    B --> C{"Baseline rises after forced GC?"}
    C -- "No" --> D["Not a leak: maybe GC pressure or normal caching"]
    C -- "Yes" --> E["Warm up once, take snapshot 1"]
    E --> F["Repeat action N times, snapshot 2"]
    F --> G["Repeat N more times, snapshot 3"]
    G --> H["Comparison view: constructors growing by N per round"]
    H --> I["Select an instance, read Retainers path to a root"]
    I --> J["Fix the code that owns that reference"]
    J --> B
```

:::vi
**Bước 1: xác nhận có leak.** Mở **Performance monitor** (More tools) xem "JS heap size" và "DOM Nodes" trong lúc lặp lại một thao tác. Bộ nhớ dao động là bình thường (răng cưa của minor GC). Leak là khi **đường đáy tăng dần** sau mỗi chu kỳ và không giảm kể cả khi bấm nút thu gom rác (biểu tượng thùng rác trong tab Memory). Số DOM node tăng đều là dấu hiệu rất rõ của detached DOM.

**Bước 2: kỹ thuật ba snapshot.**

1. Tải trang, làm thao tác một lần để "khởi động" (tránh nhầm cache khởi tạo một lần với leak). Chụp snapshot 1.
2. Lặp thao tác N lần (ví dụ 10). Chụp snapshot 2.
3. Lặp thêm N lần. Chụp snapshot 3.
4. Xem snapshot 3 ở chế độ **Comparison** với snapshot 2, sắp xếp theo "# Delta". Constructor nào tăng **đúng bội số của N** (ví dụ +10 `ChatRoom`, +10 `Detached HTMLDivElement`) là nghi phạm. Thứ chỉ tăng một lần là cache khởi tạo, không phải leak.

DevTools chạy một lần GC đầy đủ trước khi chụp, nên mọi thứ trong snapshot đều thực sự còn đường đi từ root.

**Bước 3: đọc các cột và Retainers.** Mỗi object trong snapshot có:

- **Shallow size**: bộ nhớ của chính object (các trường của nó), không tính thứ nó trỏ tới.
- **Retained size**: tổng bộ nhớ sẽ được giải phóng **nếu object này biến mất**, tức là chính nó cộng mọi object chỉ còn sống nhờ nó. Một closure nhỏ (shallow vài chục byte) có thể có retained size hàng chục MB vì nó là đường duy nhất tới một mảng lớn.
- **Distance**: số cạnh ngắn nhất từ root. Object bị leak thường có distance lớn bất thường.

Retained size được tính dựa trên **cây dominator**: object A "dominate" object B nếu mọi đường từ root tới B đều phải đi qua A. Retained size của A là tổng của A và mọi object nó dominate. Sắp xếp theo retained size giúp tìm "thủ phạm giữ nhiều nhất".

Chọn một instance nghi ngờ, panel **Retainers** hiện chuỗi tham chiếu ngược từ object về root, ví dụ:

`ChatRoom` ← `context in onResize()` ← `[0] in listeners` ← `Window`

Đọc từ dưới lên: `Window` giữ danh sách listener, phần tử 0 là hàm `onResize`, Context của `onResize` giữ instance `ChatRoom`. Dòng code cần sửa là nơi gọi `addEventListener('resize', onResize)` mà thiếu cleanup.

**Công cụ khác:** **Allocation instrumentation on timeline** ghi lại object được cấp phát lúc nào và cái nào còn sống (thanh xanh còn lại cuối buổi ghi là nghi phạm); **Allocation sampling** ít tốn kém, hợp để xem hàm nào cấp phát nhiều (GC pressure).

**Môi trường đo:** dùng cửa sổ ẩn danh hoặc tắt extension (extension cũng cấp phát trong trang), xóa `console.log` object, và kiểm tra lại trên **build production**, vì build development của React giữ thêm thông tin debug và `StrictMode` chạy effect hai lần.
:::
:::en
**Step 1: confirm the leak.** Open the **Performance monitor** (More tools) and watch "JS heap size" and "DOM Nodes" while repeating an action. Fluctuation is normal (the minor-GC sawtooth). A leak is when the **baseline keeps rising** after each cycle and doesn't drop even after forcing garbage collection (the trash-can button in the Memory tab). A steadily rising DOM node count is a very clear sign of detached DOM.

**Step 2: the three-snapshot technique.**

1. Load the page and do the action once to "warm up" (so one-time initialization isn't mistaken for a leak). Take snapshot 1.
2. Repeat the action N times (say 10). Take snapshot 2.
3. Repeat N more times. Take snapshot 3.
4. View snapshot 3 in **Comparison** mode against snapshot 2, sorted by "# Delta". Constructors growing by **an exact multiple of N** (e.g. +10 `ChatRoom`, +10 `Detached HTMLDivElement`) are suspects. Something that grew only once is initialization caching, not a leak.

DevTools runs a full GC before taking a snapshot, so everything in it really does have a path from a root.

**Step 3: read the columns and Retainers.** Every object in a snapshot has:

- **Shallow size**: the memory of the object itself (its own fields), excluding what it points to.
- **Retained size**: the total memory that would be freed **if this object disappeared**: itself plus every object kept alive only through it. A small closure (tens of bytes shallow) can have a retained size of tens of MB because it's the only path to a big array.
- **Distance**: the shortest number of edges from a root. Leaked objects often have unusually large distances.

Retained size is computed from the **dominator tree**: object A "dominates" object B if every path from a root to B goes through A. A's retained size is A plus everything it dominates. Sorting by retained size finds "the culprit holding the most".

Select a suspect instance; the **Retainers** panel shows the reference chain back from the object to a root, for example:

`ChatRoom` ← `context in onResize()` ← `[0] in listeners` ← `Window`

Read it bottom-up: `Window` holds a listener list, entry 0 is the `onResize` function, and `onResize`'s Context holds the `ChatRoom` instance. The line to fix is the `addEventListener('resize', onResize)` call that lacks cleanup.

**Other tools:** **Allocation instrumentation on timeline** records when objects were allocated and which survived (blue bars still present at the end of the recording are suspects); **Allocation sampling** is cheaper and good for seeing which functions allocate the most (GC pressure).

**Measurement environment:** use an incognito window or disable extensions (they allocate in the page too), remove `console.log` of objects, and re-check on a **production build**, since React's development build keeps extra debug info and `StrictMode` runs effects twice.
:::

:::vi
## 11. Thực tế với React

- Mọi thứ được đăng ký trong `useEffect` (listener, interval, subscription, observer, WebSocket) phải được gỡ trong hàm cleanup. Ở development, `StrictMode` cố ý mount → unmount → mount lại component để lộ ra effect thiếu cleanup (xem [React hooks chuyên sâu](#/frontend/junior/react-hooks)). Nếu StrictMode làm bạn thấy listener bị gắn hai lần, đó là triệu chứng, đừng tắt StrictMode.
- Khi component unmount, React bỏ tham chiếu tới fiber và state của nó. Nếu instance vẫn còn trong heap snapshot sau khi unmount, gần như chắc chắn có một thứ bên ngoài React (listener, timer, store, thư viện) đang giữ closure của nó.
- Cẩn thận với `useRef` giữ phần tử DOM hoặc dữ liệu lớn rồi đưa ref đó ra ngoài component (vào store, vào biến module).
- Store toàn cục (Redux, Zustand) sống suốt ứng dụng: dữ liệu chỉ thêm không xóa trong store là leak theo đúng định nghĩa. Chuẩn hóa và dọn dữ liệu cũ (xem [Quản lý state](#/frontend/middle/state-management)).
- Danh sách rất dài không phải leak, nhưng hàng chục nghìn DOM node vẫn tốn bộ nhớ; dùng virtualization.
- Thư viện bên thứ ba (chart, map, editor) thường có `destroy()`/`dispose()`; gọi trong cleanup, vì chúng thường gắn listener lên `window` và giữ canvas lớn.
:::
:::en
## 11. In practice with React

- Everything registered in `useEffect` (listeners, intervals, subscriptions, observers, WebSockets) must be torn down in the cleanup function. In development, `StrictMode` deliberately mounts → unmounts → remounts components to expose effects without cleanup (see [React hooks in depth](#/frontend/junior/react-hooks)). If StrictMode makes you see a listener attached twice, that's the symptom; don't turn StrictMode off.
- When a component unmounts, React drops its references to the fiber and its state. If the instance is still in a heap snapshot after unmounting, something outside React (a listener, timer, store or library) is almost certainly holding its closure.
- Be careful with `useRef` holding DOM elements or large data and then leaking that ref outside the component (into a store, a module variable).
- Global stores (Redux, Zustand) live for the whole app: data only ever added to a store is a leak by definition. Normalize and evict stale data (see [State management](#/frontend/middle/state-management)).
- Very long lists aren't a leak, but tens of thousands of DOM nodes still cost memory; use virtualization.
- Third-party libraries (charts, maps, editors) often have `destroy()`/`dispose()`; call it in cleanup, since they often attach listeners to `window` and hold large canvases.
:::

:::vi
## 12. Lỗi hay gặp

- Tin rằng có GC thì không cần quan tâm bộ nhớ.
- Nghĩ tham chiếu vòng gây leak trong JS hiện đại (đó là vấn đề của reference counting cũ).
- `addEventListener` với hàm ẩn danh rồi `removeEventListener` với một hàm ẩn danh khác: không gỡ được vì khác tham chiếu. Phải giữ đúng function object, hoặc dùng `AbortController`.
- Kết luận có leak chỉ vì heap tăng tạm thời, chưa force GC và chưa lặp thao tác nhiều lần.
- Nhầm GC pressure (nhiều minor GC, bộ nhớ không tăng mãi) với leak (đường đáy tăng).
- Nhìn shallow size thay vì retained size, nên bỏ qua closure nhỏ đang giữ cả mảng lớn.
- Đo leak trên build dev, với extension bật và console log đang giữ object.
- Dùng `WeakRef`/`FinalizationRegistry` cho logic quan trọng, trong khi thời điểm GC không xác định.
- Cache module-level không giới hạn kích thước.
:::
:::en
## 12. Common mistakes

- Believing a GC means memory doesn't need attention.
- Thinking cycles leak in modern JS (that was a problem of old reference counting).
- `addEventListener` with an inline function, then `removeEventListener` with another inline function: nothing is removed because they're different references. Keep the same function object, or use `AbortController`.
- Declaring a leak because the heap grew temporarily, without forcing GC or repeating the action many times.
- Confusing GC pressure (many minor GCs, memory not growing forever) with a leak (rising baseline).
- Looking at shallow size instead of retained size, and so missing a tiny closure that holds a huge array.
- Measuring leaks on a dev build, with extensions on and console logs holding objects.
- Using `WeakRef`/`FinalizationRegistry` for important logic, even though GC timing is unpredictable.
- Module-level caches with no size limit.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Garbage collector trong JavaScript hoạt động thế nào? / How does garbage collection work in JavaScript?</summary>

:::vi
GC dựa trên reachability: heap là một đồ thị, bắt đầu từ các root như đối tượng toàn cục, biến trên call stack và những thứ trình duyệt giữ như listener và timer, nó đánh dấu mọi object với tới được rồi thu hồi phần còn lại. V8 đánh dấu theo mô hình ba màu trắng, xám, đen để có thể chia nhỏ việc đánh dấu và chạy song song, kèm write barrier để không bỏ sót khi JS sửa con trỏ giữa chừng. Heap chia hai thế hệ: young generation dọn bằng scavenge, chỉ sao chép object còn sống nên rất rẻ khi phần lớn object chết trẻ; object sống sót vài lần được promote lên old generation, dọn bằng mark-sweep-compact ít thường xuyên hơn. Vì dựa trên reachability nên tham chiếu vòng không gây leak.
:::
:::en
GC is based on reachability: the heap is a graph, and starting from roots like the global object, call-stack variables and things the browser holds such as listeners and timers, it marks every reachable object and reclaims the rest. V8 marks with a tri-color white/grey/black scheme so marking can be split into slices and run concurrently, with a write barrier so nothing is missed when JS changes pointers mid-way. The heap has two generations: the young generation is collected by scavenges that copy only live objects, which is cheap since most objects die young; objects surviving a couple of scavenges are promoted to the old generation, collected less often with mark-sweep-compact. Because it's reachability-based, cycles don't leak.
:::

</details>

<details>
<summary>Q2. Kể các nguyên nhân gây memory leak trong SPA / What causes memory leaks in an SPA?</summary>

:::vi
Hay gặp nhất là event listener gắn lên `window` hoặc `document` mà không gỡ khi unmount; `setInterval` không clear; subscription, WebSocket, observer không đóng; detached DOM, tức phần tử đã gỡ khỏi trang nhưng JS vẫn giữ tham chiếu, và vì DOM trỏ hai chiều nên giữ một node là giữ cả cây; cache hoặc mảng ở module scope chỉ tăng không giảm; closure sống lâu vô tình giữ dữ liệu lớn qua Context dùng chung; và biến toàn cục vô tình. Điểm chung là một thứ sống lâu như window, bảng timer hay module giữ tham chiếu tới thứ lẽ ra phải chết theo component.
:::
:::en
The most common are event listeners on `window` or `document` not removed on unmount; uncleared `setInterval`s; subscriptions, WebSockets or observers never closed; detached DOM, meaning elements removed from the page but still referenced from JS, and since the DOM links both ways holding one node holds the whole tree; module-scope caches or arrays that only grow; long-lived closures accidentally holding large data through a shared Context; and accidental globals. The common thread is something long-lived, like the window, the timer table or a module, holding a reference to something that should have died with the component.
:::

</details>

<details>
<summary>Q3. Người dùng báo dashboard chậm dần sau vài giờ. Bạn điều tra thế nào? / Users say the dashboard gets slower after a few hours. How do you investigate?</summary>

:::vi
Tôi nghi memory leak, nên trước tiên tái hiện: mở Performance monitor, lặp lại thao tác hay dùng như chuyển giữa các tab dashboard nhiều lần, xem đường đáy của JS heap và số DOM node có tăng đều không, kể cả sau khi force GC. Nếu chỉ thấy nhiều minor GC mà đường đáy phẳng thì đó là GC pressure, cần giảm cấp phát chứ không phải leak. Nếu đường đáy tăng, tôi dùng kỹ thuật ba heap snapshot: khởi động, chụp, lặp N lần, chụp, lặp thêm N lần, chụp, rồi so sánh để tìm constructor tăng đúng bội số của N. Sắp theo retained size, chọn một instance và đọc chuỗi Retainers về tới root, thường sẽ dẫn tới một listener, interval hoặc subscription thiếu cleanup. Sửa xong thì đo lại theo cùng kịch bản, trên build production và cửa sổ không có extension.
:::
:::en
I'd suspect a leak, so first reproduce it: open the Performance monitor, repeat a common action like switching dashboard tabs many times, and check whether the JS heap baseline and DOM node count keep climbing even after forcing GC. If I only see lots of minor GCs with a flat baseline, that's GC pressure and needs less allocation, not a leak fix. If the baseline rises, I use the three-snapshot technique: warm up, snapshot, repeat N times, snapshot, repeat N more, snapshot, then compare to find constructors growing by exact multiples of N. Sort by retained size, select an instance and read the Retainers chain back to a root, usually leading to a listener, interval or subscription without cleanup. After fixing, I re-measure with the same scenario on a production build in a window without extensions.
:::

</details>

<details>
<summary>Q4. Đoạn code này có leak không? / Does this code leak?</summary>

```js
function setup() {
  const bigData = new Array(1_000_000).fill('x')
  const summary = () => bigData.length
  console.log(summary())
  document.getElementById('btn').addEventListener('click', () => {
    console.log('clicked')
  })
}
setup()
```

:::vi
Có khả năng cao là có. `summary` dùng `bigData`, nên V8 đặt `bigData` vào Context của `setup` thay vì trên stack. Listener click được tạo trong cùng scope nên trỏ tới cùng Context đó, dù nó không dùng `bigData`. Nút còn trong DOM thì listener còn, Context còn, và mảng một triệu phần tử còn. Nếu bỏ `summary` đi thì `bigData` không bị hàm con nào dùng, nên không nằm trong Context và được thu hồi khi `setup` return. Cách sửa: gán `null` cho `bigData` khi xong, hoặc tách listener ra một hàm riêng không thấy `bigData`. Vì đây là chi tiết cài đặt của engine, tôi sẽ xác nhận bằng heap snapshot: Retainers của mảng sẽ ghi `context in` hàm listener.
:::
:::en
Very likely, yes. `summary` uses `bigData`, so V8 puts `bigData` in `setup`'s Context instead of on the stack. The click listener is created in the same scope, so it points to the same Context even though it doesn't use `bigData`. While the button is in the DOM the listener stays, the Context stays, and so does the million-element array. Without `summary`, no inner function would use `bigData`, so it wouldn't be in the Context and would be reclaimed when `setup` returns. The fix: null out `bigData` when done, or move the listener into a separate function that never sees `bigData`. Since this is an engine implementation detail, I'd confirm with a heap snapshot: the array's Retainers would show `context in` the listener function.
:::

</details>

<details>
<summary>Q5. WeakMap khác Map thế nào, khi nào dùng? / How does WeakMap differ from Map, and when would you use it?</summary>

:::vi
Map giữ tham chiếu mạnh tới key, nên object làm key không bao giờ bị thu hồi chừng nào còn trong Map. WeakMap chỉ nhận object (hoặc symbol không đăng ký) làm key và giữ yếu: entry chỉ giữ value sống khi key còn sống nhờ đường khác; khi không còn ai trỏ tới key, cả entry bị thu hồi. Vì nội dung phụ thuộc thời điểm GC, WeakMap không duyệt được và không có `size`, để chương trình luôn xác định. Tôi dùng WeakMap để gắn metadata hoặc cache kết quả tính toán theo một object, ví dụ phần tử DOM hay object từ thư viện khác, mà không muốn kéo dài vòng đời của nó.
:::
:::en
A Map holds strong references to its keys, so an object key is never collected while it's in the Map. A WeakMap only accepts objects (or non-registered symbols) as keys and holds them weakly: an entry only keeps its value alive while the key is alive through another path; when nothing else references the key, the whole entry is reclaimed. Since its contents depend on GC timing, a WeakMap isn't iterable and has no `size`, keeping programs deterministic. I use WeakMap to attach metadata or cache computed results per object, like a DOM element or an object from another library, without extending its lifetime.
:::

</details>

<details>
<summary>Q6. Shallow size và retained size khác nhau thế nào? / What's the difference between shallow size and retained size?</summary>

:::vi
Shallow size là bộ nhớ của chính object, chỉ các trường của nó. Retained size là tổng bộ nhớ sẽ được giải phóng nếu object đó biến mất, tức là nó cộng mọi object mà mọi đường từ root tới chúng đều phải đi qua nó, theo cây dominator. Khi tìm leak tôi sắp theo retained size, vì một closure hay một Map nhỏ có shallow size vài chục byte nhưng có thể là đường duy nhất giữ hàng chục MB dữ liệu. Ngược lại, một object có shallow size lớn nhưng retained size bằng shallow size thì chỉ tốn đúng phần của nó.
:::
:::en
Shallow size is the memory of the object itself, just its own fields. Retained size is the total memory that would be freed if the object disappeared: itself plus every object that can only be reached through it, per the dominator tree. When hunting leaks I sort by retained size, because a closure or a small Map with a shallow size of tens of bytes can be the only path holding tens of megabytes. Conversely, an object with a large shallow size but a retained size equal to it only costs its own share.
:::

</details>

:::vi
## 14. Tóm tắt

- GC thu hồi những gì **không còn đường đi từ root**; tham chiếu vòng không gây leak. Leak là lỗi logic: còn đường đi tới thứ không bao giờ dùng lại.
- V8 đánh dấu ba màu (có write barrier) để mark incremental và concurrent; heap chia young generation (scavenge, sao chép object sống) và old generation (mark-sweep-compact).
- Object bị giữ lâu được promote lên old generation; leak hiện ra là **đường đáy heap tăng dần** sau mỗi major GC.
- Closure trong cùng scope dùng chung một Context; DOM trỏ hai chiều nên giữ một node là giữ cả cây.
- Mọi thứ đăng ký trong effect phải được cleanup; `AbortController` gỡ listener và hủy fetch một lần.
- WeakMap/WeakSet gắn dữ liệu mà không kéo dài vòng đời; cache phải có giới hạn (LRU, TTL).
- Tìm leak bằng Performance monitor, ba heap snapshot, sắp theo retained size và đọc chuỗi Retainers.
:::
:::en
## 14. Summary

- The GC reclaims whatever has **no path from a root**; cycles don't leak. A leak is a logic bug: a path still exists to something never used again.
- V8 uses tri-color marking (with a write barrier) for incremental and concurrent marking; the heap has a young generation (scavenges copy live objects) and an old generation (mark-sweep-compact).
- Long-held objects get promoted to the old generation; a leak shows up as a **rising heap baseline** after each major GC.
- Closures from the same scope share one Context; the DOM links both ways, so holding one node holds the whole tree.
- Everything registered in an effect needs cleanup; `AbortController` removes listeners and cancels fetches at once.
- WeakMap/WeakSet attach data without extending lifetimes; caches must be bounded (LRU, TTL).
- Find leaks with the Performance monitor, three heap snapshots, sorting by retained size and reading the Retainers chain.
:::
