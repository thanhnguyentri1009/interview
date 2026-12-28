---
title_vi: "Module: ESM, CommonJS, import/export"
title_en: "Modules: ESM, CommonJS, import/export"
summary_vi: Mỗi file JavaScript hiện đại là một module. Bài này mổ xẻ cách ES Modules được nạp qua ba pha (dựng đồ thị, liên kết live binding, thực thi), cách `require` của CommonJS chạy từng bước, vì sao hai hệ xử lý vòng phụ thuộc khác nhau, cùng named/default export, dynamic import để code splitting và các lỗi "require is not defined", "Cannot use import statement outside a module".
summary_en: Every modern JavaScript file is a module. This article takes apart how ES Modules load in three phases (building the graph, linking live bindings, evaluating), how CommonJS `require` runs step by step, why the two handle circular dependencies differently, plus named/default exports, dynamic import for code splitting and the "require is not defined" and "Cannot use import statement outside a module" errors.
tags: javascript, modules, esm, commonjs, nodejs, interview
---

:::vi
## 1. Vấn đề: thời chưa có module

Ngày xưa, trang web nạp nhiều thẻ `<script>` liên tiếp. Mọi biến khai báo ở cấp cao nhất đều nằm chung một **global scope**:

- Hai file cùng đặt tên `utils` là ghi đè lẫn nhau.
- Thứ tự thẻ `<script>` phải đúng tuyệt đối: file dùng jQuery phải nằm sau jQuery.
- Không biết file nào phụ thuộc file nào, khó xoá code thừa.

Cộng đồng tự chế ra giải pháp: **IIFE** (hàm tự gọi để tạo scope riêng), rồi **CommonJS** cho Node.js (`require`/`module.exports`), **AMD** cho trình duyệt. Đến ES2015, JavaScript mới có hệ thống module chính thức: **ES Modules (ESM)** với `import`/`export`.

Ngày nay bạn vẫn gặp cả hai: ESM là chuẩn cho code mới ở cả trình duyệt và Node.js, còn CommonJS vẫn có mặt trong rất nhiều package và project Node cũ. Hai hệ trông giống nhau trên bề mặt (đều "lấy thứ từ file khác"), nhưng **cơ chế bên dưới khác hẳn**: CommonJS là một hàm chạy lúc runtime, còn ESM là cú pháp mà engine phân tích trước khi chạy dòng code nào. Gần như mọi khác biệt về hành vi (live binding, tree shaking, vòng phụ thuộc, top-level await) đều bắt nguồn từ đây.
:::
:::en
## 1. The problem: life before modules

Pages used to load many `<script>` tags in a row. Every top-level variable lived in one shared **global scope**:

- Two files both naming something `utils` overwrote each other.
- Script order had to be exactly right: code using jQuery had to come after jQuery.
- Nobody knew which file depended on which, so dead code was hard to remove.

The community invented workarounds: **IIFEs** (immediately invoked functions to create a private scope), then **CommonJS** for Node.js (`require`/`module.exports`) and **AMD** for browsers. In ES2015 JavaScript finally got an official module system: **ES Modules (ESM)** with `import`/`export`.

Today you meet both: ESM is the standard for new code in browsers and Node.js, while CommonJS is still in many packages and older Node projects. On the surface they look alike (both "get stuff from another file"), but the **underlying mechanisms are completely different**: CommonJS is a function that runs at run time, while ESM is syntax the engine analyzes before running a single line. Almost every behavioural difference (live bindings, tree shaking, circular dependencies, top-level await) comes from that.
:::

:::vi
## 2. ES Modules: import và export

Mỗi file ESM có **scope riêng**: biến không tự lọt ra global, muốn dùng ở file khác phải `export` rồi `import`.

- **Named export:** xuất nhiều thứ theo tên; khi import phải đúng tên (có thể đổi tên bằng `as`).
- **Default export:** mỗi module tối đa một; khi import đặt tên tuỳ ý. Thực chất đây chỉ là một named export có tên đặc biệt là `default`, nên `import * as m` sẽ thấy nó ở `m.default`.
- **Namespace import** (`import * as math`): nhận một object đóng băng (không sửa được) chứa mọi export.
- **Re-export** (`export { x } from './x.js'`): chuyển tiếp export của module khác, thường dùng để làm "barrel" `index.js` cho một thư mục.

Các đặc điểm quan trọng, sẽ được giải thích cơ chế ở phần sau:
- **Tĩnh (static):** `import`/`export` phải ở cấp cao nhất của file, không nằm trong `if` hay hàm, và đường dẫn phải là chuỗi cố định.
- **Live binding:** thứ được import là một liên kết sống tới biến trong module gốc, không phải bản copy. Bên import **không được gán lại** biến đã import.
- **Mỗi module chỉ chạy một lần**, dù được import ở bao nhiêu nơi.
- **Luôn strict mode**, `this` ở cấp cao nhất là `undefined`, và hỗ trợ **top-level await**.
:::
:::en
## 2. ES Modules: import and export

Every ESM file has its **own scope**: variables don't leak into the global scope; to use something elsewhere you `export` it and `import` it.

- **Named exports:** export several things by name; imports must use the same name (renaming with `as` is allowed).
- **Default export:** at most one per module; importers pick any name. It's really just a named export with the special name `default`, so `import * as m` sees it as `m.default`.
- **Namespace import** (`import * as math`): gives a frozen (non-modifiable) object holding every export.
- **Re-export** (`export { x } from './x.js'`): forwards another module's exports, often used to build a "barrel" `index.js` for a folder.

The key properties, whose mechanisms are explained below:
- **Static:** `import`/`export` must be at the top level, not inside an `if` or function, and the path must be a literal string.
- **Live bindings:** an import is a live link to the variable in the source module, not a copy. Importers **can't reassign** an imported binding.
- **Each module is evaluated once**, no matter how many places import it.
- **Always strict mode**, top-level `this` is `undefined`, and **top-level await** is supported.
:::

```js
// math.js
export const PI = 3.14159
export function add(a, b) {
  return a + b
}
export default function multiply(a, b) {
  return a * b
}

// app.js
import multiply, { add, PI as pi } from './math.js' // default + named
import * as math from './math.js' // namespace object: math.add, math.default

// Re-exporting: build a public "barrel" for a folder
// components/index.js
export { Button } from './Button.js'
export { default as Modal } from './Modal.js'
export * from './icons.js'
```

:::vi
## 3. ESM được nạp thế nào: ba pha

Khi trình duyệt gặp `<script type="module" src="main.js">` (hoặc Node chạy `node main.js` với file ESM), engine **không** chạy từng file khi gặp `import`. Nó đi qua ba pha tách biệt cho **toàn bộ đồ thị** module:

**Pha 1: Construction (dựng đồ thị).**
1. **Resolve:** biến specifier (`'./a.js'`, `'react'`) thành một địa chỉ đầy đủ (URL trong trình duyệt, đường dẫn file trong Node). Trình duyệt không tự hiểu `'react'`; cần bundler hoặc import map.
2. **Kiểm tra module map:** mỗi URL chỉ có **một** bản ghi. Nếu URL đã có (đang tải hoặc đã xong), dùng lại. Đây là lý do module là singleton.
3. **Fetch** file và **parse** thành *Module Record*. Lúc parse, engine đọc các câu `import`/`export` (vì chúng tĩnh, không cần chạy code) và ghi lại danh sách module được yêu cầu và danh sách tên được export.
4. **Lặp lại** cho từng module được yêu cầu. Trình duyệt có thể tải song song nhiều file cùng lúc.

**Pha 2: Linking / instantiation (liên kết).**
1. Với mỗi module, tạo một **module environment**: vùng nhớ chứa biến cấp cao nhất của module đó.
2. Với mỗi `export`, cấp phát một "ô" cho biến đó. Ô của `let`/`const`/`class` ở trạng thái **chưa khởi tạo** (TDZ). Riêng **function declaration được khởi tạo ngay** ở pha này (đây chính là hoisting).
3. Với mỗi `import`, engine **không copy giá trị**: nó nối tên import vào **chính ô của module export**. Nếu tên import không tồn tại trong module đích, lỗi `SyntaxError` được ném ngay ở pha này, trước khi bất kỳ dòng code nào chạy.

**Pha 3: Evaluation (thực thi).**
1. Engine duyệt đồ thị theo chiều sâu và chạy **module lá trước** (post-order): một module chỉ chạy sau khi mọi module nó phụ thuộc đã chạy xong.
2. Chạy code cấp cao nhất của mỗi module đúng một lần, điền giá trị vào các ô.
3. Đánh dấu module đã evaluate; lần sau gặp lại thì bỏ qua.

Vì pha 1 và 2 xảy ra trước pha 3, bundler và engine biết toàn bộ "ai dùng gì" **trước khi chạy**. Đó là nền tảng của tree shaking và của việc phát hiện sớm lỗi import sai tên.
:::
:::en
## 3. How ESM loads: three phases

When the browser meets `<script type="module" src="main.js">` (or Node runs `node main.js` as ESM), the engine does **not** run each file as it meets an `import`. It goes through three separate phases for the **whole graph**:

**Phase 1: Construction (building the graph).**
1. **Resolve:** turn the specifier (`'./a.js'`, `'react'`) into a full address (a URL in browsers, a file path in Node). Browsers don't understand `'react'` on their own; you need a bundler or an import map.
2. **Check the module map:** each URL gets exactly **one** record. If the URL is already there (loading or done), reuse it. That's why modules are singletons.
3. **Fetch** the file and **parse** it into a *Module Record*. While parsing, the engine reads the `import`/`export` statements (they're static, so no code needs to run) and records which modules are requested and which names are exported.
4. **Repeat** for each requested module. Browsers can fetch many files in parallel.

**Phase 2: Linking / instantiation.**
1. For each module, create a **module environment**: the memory holding that module's top-level variables.
2. For each `export`, allocate a "slot" for the variable. Slots for `let`/`const`/`class` start **uninitialized** (the TDZ). **Function declarations are initialized right here** (that's hoisting).
3. For each `import`, the engine **does not copy a value**: it wires the imported name to **the exporting module's own slot**. If the imported name doesn't exist in the target module, a `SyntaxError` is thrown in this phase, before any code runs.

**Phase 3: Evaluation.**
1. The engine walks the graph depth-first and runs **leaf modules first** (post-order): a module runs only after everything it depends on has finished.
2. It runs each module's top-level code exactly once, filling in the slots.
3. It marks the module as evaluated; meeting it again later is a no-op.

Because phases 1 and 2 happen before phase 3, bundlers and engines know the whole "who uses what" **before running anything**. That's the foundation of tree shaking and of catching wrong import names early.
:::

```mermaid
flowchart LR
    subgraph P1["Phase 1: Construction"]
        R["Resolve specifier to URL"] --> MM{"In module map?"}
        MM -- "No" --> FP["Fetch and parse, read imports"]
        FP --> R
        MM -- "Yes" --> RU["Reuse record"]
    end
    subgraph P2["Phase 2: Linking"]
        ENV["Create module environments"] --> SL["Allocate export slots, init functions"]
        SL --> WI["Wire imports to exporter slots"]
    end
    subgraph P3["Phase 3: Evaluation"]
        EV["Run leaves first, each module once"]
    end
    P1 --> P2 --> P3
```

:::vi
Đi qua một đồ thị cụ thể: `main.js` import `a.js` và `b.js`; cả `a.js` và `b.js` đều import `config.js`. Bảng dưới (ngay sau phần này) ghi lại trạng thái. Hãy để ý hai điều: `config.js` chỉ được tải, liên kết và chạy **một lần** dù có hai module import nó; và thứ tự chạy là `config → a → b → main`, ngược với thứ tự "đọc thấy" trong code. Nếu `main.js` có dòng `console.log` ở đầu file, nó vẫn in **sau** mọi `console.log` của `a`, `b`, `config`, vì code của `main` chỉ chạy ở pha 3 sau khi các phụ thuộc đã xong. Đây là khác biệt dễ gây bất ngờ khi chuyển từ CommonJS sang.
:::
:::en
Let's walk a concrete graph: `main.js` imports `a.js` and `b.js`; both `a.js` and `b.js` import `config.js`. The table right after this records the state. Notice two things: `config.js` is fetched, linked and run **once** even though two modules import it; and the evaluation order is `config → a → b → main`, the reverse of the order you "read" in the code. If `main.js` has a `console.log` at the top of the file, it still prints **after** every `console.log` in `a`, `b` and `config`, because `main`'s code only runs in phase 3 after its dependencies are done. That's a common surprise when moving from CommonJS.
:::

| Pha / Phase | Việc xảy ra / What happens | Module map |
|---|---|---|
| 1 | Parse `main` → cần / needs `a`, `b` | `main` |
| 1 | Parse `a` → cần / needs `config`; parse `b` → `config` đã có / already there | `main, a, b, config` |
| 2 | Tạo ô export, nối import vào ô / Allocate export slots, wire imports | không đổi / unchanged |
| 3 | Chạy / Run `config` | `config` ✅ |
| 3 | Chạy / Run `a`, rồi / then `b` (`config` bỏ qua / skipped) | `a` ✅ `b` ✅ |
| 3 | Chạy / Run `main` | tất cả / all ✅ |

:::vi
## 4. Live binding: import là một "cửa sổ" nhìn vào biến gốc

Từ pha 2 ta hiểu vì sao có live binding: tên `count` trong `main.js` và biến `count` trong `counter.js` là **cùng một ô nhớ**. Khi `increment()` chạy `count++` trong `counter.js`, nó sửa ô đó, và `main.js` đọc ra giá trị mới. Không có bước "cập nhật" nào cả: chỉ có một ô.

Vì bên import chỉ có quyền nhìn, gán `count = 5` trong `main.js` ném `TypeError`. Muốn đổi state, module gốc phải cung cấp hàm (như `increment`). Lưu ý: chỉ *binding* là chỉ đọc. Nếu export một object, bên import vẫn sửa được thuộc tính của object đó (`config.debug = true`), và mọi module khác đều thấy, vì tất cả cùng trỏ tới một object. Đây là cách các module "chia sẻ state" vô tình, nên cần cẩn thận.

**Vòng phụ thuộc trong ESM.** Giả sử `a.js` import `b.js`, và `b.js` import ngược `a.js`, bắt đầu từ `a.js`:
1. Pha 1 và 2 không gặp vấn đề: module map thấy `a` đã có nên không tải lại, và các ô được nối với nhau bình thường.
2. Pha 3: engine chạy `b` trước (vì `a` phụ thuộc `b`). Nhưng `a` chưa chạy, nên các ô `let`/`const` của `a` vẫn đang **chưa khởi tạo**.
3. Nếu code cấp cao nhất của `b` đọc một `const` từ `a`, nó nhận `ReferenceError` (truy cập trước khi khởi tạo). Nếu nó gọi một **function declaration** từ `a` thì lại chạy được, vì function đã được khởi tạo ở pha 2.
4. Nếu `b` chỉ dùng giá trị của `a` **bên trong hàm** được gọi sau này (khi `a` đã chạy xong), mọi thứ ổn, nhờ live binding: lúc hàm chạy, ô đã có giá trị.

Vì vậy vòng phụ thuộc không phải lúc nào cũng gây lỗi, nhưng thứ tự chạy trở nên khó đoán. Cách sửa bền vững là tách phần dùng chung ra một module thứ ba.
:::
:::en
## 4. Live bindings: an import is a "window" onto the original variable

Phase 2 explains live bindings: the name `count` in `main.js` and the variable `count` in `counter.js` are **the same slot**. When `increment()` runs `count++` in `counter.js`, it modifies that slot, and `main.js` reads the new value. There's no "update" step at all: there's only one slot.

Because the importer only has a view, assigning `count = 5` in `main.js` throws a `TypeError`. To change state, the source module has to provide a function (like `increment`). Note: only the *binding* is read-only. If you export an object, importers can still modify its properties (`config.debug = true`), and every other module sees it, because they all point at the same object. That's how modules accidentally "share state", so be careful.

**Circular dependencies in ESM.** Suppose `a.js` imports `b.js` and `b.js` imports `a.js` back, starting from `a.js`:
1. Phases 1 and 2 are fine: the module map sees `a` is already there, so it isn't reloaded, and the slots are wired up as usual.
2. Phase 3: the engine runs `b` first (because `a` depends on `b`). But `a` hasn't run, so `a`'s `let`/`const` slots are still **uninitialized**.
3. If `b`'s top-level code reads a `const` from `a`, it gets a `ReferenceError` (access before initialization). If it calls a **function declaration** from `a`, that works, because functions were initialized in phase 2.
4. If `b` only uses `a`'s values **inside functions** called later (after `a` has finished), everything is fine, thanks to live bindings: by the time the function runs, the slot has its value.

So circular dependencies don't always crash, but evaluation order becomes hard to reason about. The durable fix is moving the shared part into a third module.
:::

```js
// counter.js
export let count = 0
export function increment() {
  count++
}
// main.js
import { count, increment } from './counter.js'
increment()
console.log(count) // 1, not 0: same slot as counter.js
// count = 5        // ❌ TypeError: assignment to constant variable

// Circular: a.js <-> b.js, entry is a.js
// a.js
import { fromB } from './b.js'
export const A_NAME = 'a'
export function helloA() { return 'hello from a' }
// b.js
import { A_NAME, helloA } from './a.js'
console.log(helloA())   // ✅ works: function declarations are initialized at link time
console.log(A_NAME)     // ❌ ReferenceError: a.js has not run yet (TDZ)
export const fromB = () => A_NAME // ✅ fine when called later
```

:::vi
### Named hay default?

Nhiều team chọn **named export** làm mặc định vì: tên thống nhất ở mọi nơi import, dễ tìm kiếm và refactor; editor gợi ý auto-import chính xác hơn; gõ sai tên sẽ báo lỗi ngay ở pha liên kết (hoặc lúc type-check), còn default import thì đặt tên gì cũng được, dễ dẫn tới mỗi file gọi một kiểu.

Default export vẫn phổ biến và đôi khi được framework yêu cầu, ví dụ page/layout trong Next.js, hay component dùng với `React.lazy` (lazy cần module có default export).
:::
:::en
### Named or default?

Many teams default to **named exports** because the name is consistent at every import site, easy to search and refactor; editors suggest auto-imports more accurately; and a typo errors immediately at link time (or during type-checking), whereas a default import accepts any name, so each file may call it something different.

Default exports are still common and sometimes required by frameworks, like Next.js pages/layouts, or components used with `React.lazy` (lazy expects a module with a default export).
:::

:::vi
## 5. CommonJS: `require` chạy từng bước thế nào

CommonJS là hệ thống module gốc của Node.js. `require` là một **hàm bình thường**, gọi được ở bất kỳ đâu, kể cả trong `if`, với đường dẫn tính lúc chạy. Khi bạn gọi `require('./logger')`, Node làm tuần tự:

1. **Resolve** đường dẫn thành tên file tuyệt đối. Với đường dẫn tương đối, Node thử thêm đuôi (`.js`, `.json`, `.node`) và thử `index.js` trong thư mục. Với tên package, Node tìm trong `node_modules` từ thư mục hiện tại đi ngược lên gốc.
2. **Kiểm tra `require.cache`.** Nếu file đã có trong cache, trả về ngay `module.exports` đã lưu. Không chạy lại.
3. **Tạo object `module`** với `module.exports = {}` và **đưa vào cache ngay**, *trước khi* chạy code của file. Chi tiết này quyết định cách CommonJS xử lý vòng phụ thuộc.
4. **Bọc code trong một hàm** (module wrapper), tương đương:
   `(function (exports, require, module, __filename, __dirname) { ...code của file... })`
   Đây là lý do mỗi file có scope riêng, và vì sao `require`, `module`, `__dirname` "có sẵn" dù không phải biến global.
5. **Chạy hàm đó đồng bộ** từ đầu đến cuối. Nếu trong đó có `require` khác, quá trình lặp lại đệ quy, ngay tại dòng đó.
6. **Trả về `module.exports`** tại thời điểm hàm chạy xong.

Hệ quả:
- Bạn nhận được **giá trị** của `module.exports`. Nếu đó là object, bạn có tham chiếu tới object (thấy được thay đổi thuộc tính sau này). Nhưng thuộc tính được gán từ biến nguyên thủy lúc tạo object thì bị "chụp" giá trị lúc đó, không có live binding.
- `exports` chỉ là biến trỏ tới cùng object với `module.exports`. Viết `exports.log = log` thì được; viết `exports = { log }` thì **mất tác dụng**, vì bạn chỉ gán lại biến cục bộ, còn Node trả về `module.exports`.
- **Vòng phụ thuộc:** `a` require `b`, `b` require `a`. Khi `b` gọi `require('./a')`, `a` đã nằm trong cache từ bước 3 nhưng mới chạy được nửa, nên `b` nhận về object exports **chưa hoàn chỉnh** (thường là `{}`), không có lỗi nào được ném. Bug kiểu này thường lộ ra dưới dạng `undefined is not a function` ở nơi rất xa.
:::
:::en
## 5. CommonJS: how `require` runs step by step

CommonJS is Node.js's original module system. `require` is an **ordinary function** you can call anywhere, even inside an `if`, with a path computed at run time. When you call `require('./logger')`, Node does the following in order:

1. **Resolve** the path to an absolute filename. For relative paths, Node tries adding extensions (`.js`, `.json`, `.node`) and tries `index.js` in a directory. For package names, Node looks in `node_modules` from the current directory upwards to the root.
2. **Check `require.cache`.** If the file is cached, return its stored `module.exports` immediately. No re-run.
3. **Create a `module` object** with `module.exports = {}` and **put it in the cache right away**, *before* running the file's code. This detail determines how CommonJS handles cycles.
4. **Wrap the code in a function** (the module wrapper), equivalent to:
   `(function (exports, require, module, __filename, __dirname) { ...file code... })`
   That's why each file has its own scope, and why `require`, `module` and `__dirname` are "available" even though they aren't globals.
5. **Run that function synchronously** from top to bottom. If it calls `require` again, the process repeats recursively, right on that line.
6. **Return `module.exports`** as it is when the function finishes.

Consequences:
- You get the **value** of `module.exports`. If it's an object, you hold a reference to it (you see later property changes). But properties assigned from primitive variables when the object was created captured the value at that moment; there's no live binding.
- `exports` is just a variable pointing to the same object as `module.exports`. `exports.log = log` works; `exports = { log }` **does nothing**, because you only reassigned a local variable, and Node returns `module.exports`.
- **Circular dependencies:** `a` requires `b`, `b` requires `a`. When `b` calls `require('./a')`, `a` is already in the cache from step 3 but only half-run, so `b` receives an **incomplete** exports object (often `{}`), and no error is thrown. Such bugs usually surface as `undefined is not a function` somewhere far away.
:::

```mermaid
sequenceDiagram
    participant App as app.js
    participant Req as require
    participant Cache as require.cache
    participant Log as logger.js
    App->>Req: require of ./logger
    Req->>Req: resolve to absolute filename
    Req->>Cache: is it cached?
    Cache-->>Req: no
    Req->>Cache: store new module with empty exports
    Req->>Log: run wrapped function synchronously
    Log-->>Req: module.exports is set
    Req-->>App: return module.exports
    Note over App,Cache: a second require of ./logger returns the cached exports without running the file
```

```js
// logger.js (CommonJS)
let level = 'info'
function log(msg) {
  console.log(`[${level}] ${msg}`)
}
function setLevel(l) { level = l }
module.exports = { log, setLevel, level } // `level` here is a snapshot: 'info'

// exports = { log } // ❌ no effect: only rebinds the local variable

// app.js
const logger = require('./logger')
logger.setLevel('debug')
console.log(logger.level) // 'info': no live binding for the primitive copy
logger.log('hi')          // '[debug] hi': the function reads the module's local variable

if (process.env.DEBUG) {
  const debug = require('./debug') // conditional, run-time path: fine in CJS
}
```

:::vi
## 6. So sánh ESM và CommonJS

Bảng dưới gom các khác biệt, mỗi dòng đều suy ra được từ cơ chế ở phần 3 và 5: ESM phân tích trước rồi mới chạy, CommonJS chạy tới đâu nạp tới đó.
:::
:::en
## 6. ESM vs CommonJS side by side

The table below collects the differences; every row follows from the mechanisms in sections 3 and 5: ESM analyzes first and runs later, CommonJS loads as it runs.
:::

| | ES Modules | CommonJS |
|---|---|---|
| Cú pháp / Syntax | `import` / `export` | `require()` / `module.exports` |
| Phân tích / Analysis | Tĩnh, trước khi chạy / Static, before running | Động, lúc chạy / Dynamic, at run time |
| Thứ tự / Order | Phụ thuộc chạy trước, cả đồ thị / Dependencies first, whole graph | Chạy tới dòng `require` nào nạp file đó / Loads at each `require` line |
| Tree shaking | ✅ Tốt / Good | ⚠️ Khó / Hard |
| Nạp / Loading | Bất đồng bộ được / Can be async | Đồng bộ / Synchronous |
| Binding | Live binding | Giá trị lúc require / Value at require time |
| Vòng phụ thuộc / Cycles | `ReferenceError` nếu đọc biến chưa khởi tạo / if reading uninitialized bindings | Object exports dở dang, không lỗi / Partial exports, silently |
| Top-level await | ✅ | ❌ |
| `this` ở cấp cao nhất / Top-level `this` | `undefined` | `module.exports` |
| `__dirname` | `import.meta.dirname` (Node gần đây / recent Node), `import.meta.url` | ✅ |
| Môi trường / Where | Trình duyệt, Node, bundler / Browsers, Node, bundlers | Node, bundler / Node, bundlers |

:::vi
## 7. Node.js quyết định file là ESM hay CJS thế nào?

Đây là nguồn gốc của nhiều thông báo lỗi khó hiểu. Node phải biết trước khi đọc file nên dùng loader nào (ESM ba pha hay CommonJS wrapper), và quy tắc là:

- File `.mjs` luôn là ESM; file `.cjs` luôn là CommonJS.
- File `.js` phụ thuộc vào trường `"type"` trong `package.json` gần nhất: `"type": "module"` thì là ESM; không có hoặc `"commonjs"` thì là CommonJS. (Một số phiên bản Node gần đây có thêm cơ chế tự dò cú pháp ESM khi không có `"type"`, nhưng đừng dựa vào nó; hãy khai báo rõ ràng.)

Các lỗi hay gặp:

- `Cannot use import statement outside a module`: dùng `import` trong file đang bị coi là CommonJS. Wrapper của CommonJS chỉ là một hàm, mà `import` tĩnh không được phép nằm trong hàm. Thêm `"type": "module"` hoặc đổi đuôi `.mjs`.
- `require is not defined in ES module scope`: dùng `require` trong file ESM. ESM không có wrapper nên không có biến `require`. Đổi sang `import`, hoặc dùng `createRequire` từ `node:module` nếu thật sự cần.
- `ERR_MODULE_NOT_FOUND` khi import không có đuôi: bước resolve của ESM trong Node **không thử thêm đuôi** như `require`, nên import tương đối phải ghi đủ (`./utils.js`). Bundler như Vite hay webpack thì tự thử đuôi, nên code chạy trong project frontend nhưng lỗi khi chạy thẳng bằng Node.

**Tương tác giữa hai hệ:** ESM có thể `import` một module CommonJS: Node chạy module CJS đó rồi đưa `module.exports` ra làm default export (và cố đoán thêm named export bằng phân tích tĩnh, không phải lúc nào cũng được). Chiều ngược lại, từ CommonJS gọi `require()` một module ESM, trước đây không được vì `require` phải đồng bộ còn ESM có thể bất đồng bộ; phải dùng `await import()`. Các phiên bản Node.js gần đây đã bắt đầu hỗ trợ `require` module ESM đồng bộ, với điều kiện đồ thị của module đó không dùng top-level await. Hãy kiểm tra tài liệu của phiên bản Node bạn đang dùng.
:::
:::en
## 7. How does Node.js decide whether a file is ESM or CJS?

This causes many confusing error messages. Node must know which loader to use (the three-phase ESM loader or the CommonJS wrapper) before reading the file, and the rules are:

- `.mjs` files are always ESM; `.cjs` files are always CommonJS.
- `.js` files depend on the `"type"` field in the nearest `package.json`: `"type": "module"` means ESM; absent or `"commonjs"` means CommonJS. (Some recent Node versions also detect ESM syntax when `"type"` is missing, but don't rely on that; be explicit.)

Common errors:

- `Cannot use import statement outside a module`: `import` in a file treated as CommonJS. The CommonJS wrapper is just a function, and static `import` isn't allowed inside a function. Add `"type": "module"` or rename to `.mjs`.
- `require is not defined in ES module scope`: `require` in an ESM file. ESM has no wrapper, so there's no `require` variable. Switch to `import`, or use `createRequire` from `node:module` if you truly need it.
- `ERR_MODULE_NOT_FOUND` for extensionless imports: Node's ESM resolution **doesn't try extensions** like `require` does, so relative imports must be complete (`./utils.js`). Bundlers like Vite or webpack try extensions for you, so code works in a frontend project but fails when run directly with Node.

**Interop:** ESM can `import` a CommonJS module: Node runs the CJS module and exposes `module.exports` as the default export (and tries to detect named exports by static analysis, which doesn't always work). The other direction, `require()`-ing an ESM module from CommonJS, used to be impossible because `require` must be synchronous while ESM may be asynchronous; you had to use `await import()`. Recent Node.js versions have started supporting synchronous `require` of ESM, provided the module's graph doesn't use top-level await. Check the docs for your Node version.
:::

```json
{
  "name": "my-lib",
  "type": "module",
  "exports": {
    ".": {
      "import": "./dist/index.js",
      "require": "./dist/index.cjs"
    }
  },
  "sideEffects": false
}
```

:::vi
Trường `exports` trong `package.json` khai báo các "cửa vào" công khai của package, và có thể trỏ tới bản ESM hoặc CJS tuỳ cách được nạp (gọi là **dual package**). Nó cũng chặn người dùng import sâu vào file nội bộ không được khai báo. Rủi ro của dual package: nếu một phần app `import` còn phần khác `require` cùng package, Node có thể nạp **hai bản** riêng biệt, mỗi bản có state riêng (ví dụ hai instance của một singleton). Trường `sideEffects: false` báo cho bundler rằng các file trong package không có side effect khi import, nên bỏ được file nào không dùng tới.
:::
:::en
The `exports` field in `package.json` declares a package's public entry points and can point to an ESM or CJS build depending on how it's loaded (a **dual package**). It also blocks consumers from deep-importing internal files that aren't listed. The risk with dual packages: if part of an app `import`s the package and another part `require`s it, Node may load **two separate copies**, each with its own state (e.g. two instances of a singleton). `sideEffects: false` tells bundlers that the package's files have no import-time side effects, so unused files can be dropped.
:::

:::vi
## 8. Dynamic import, code splitting và ESM trong trình duyệt

`import('./module.js')` (có dấu ngoặc) là **dynamic import**: một biểu thức trả về Promise, dùng được ở bất kỳ đâu, kể cả trong CommonJS. Khi được gọi, nó chạy lại **cả ba pha** cho module đó và các phụ thuộc chưa có trong module map, rồi resolve Promise với namespace object. Module nào đã có trong map thì không tải lại.

Ứng dụng chính:
- **Code splitting:** bundler thấy `import()` thì tách module đó thành một file (chunk) riêng, chỉ tải khi cần. Bundle ban đầu nhỏ hơn, trang mở nhanh hơn.
- **Lazy load trang/component nặng** trong React với `React.lazy` + `Suspense`, thường áp dụng cho từng route (xem [routing trong SPA](#/frontend/junior/spa-routing)).
- **Nạp có điều kiện:** chỉ tải thư viện biểu đồ khi người dùng mở tab biểu đồ, hoặc polyfill khi trình duyệt thiếu tính năng.

**`<script type="module">` trong trình duyệt** khác script thường ở vài điểm, đều suy ra từ ba pha: mặc định **defer** (tải song song với việc parse HTML, chạy sau khi parse xong, theo thứ tự); có scope riêng; tuân theo CORS khi tải từ origin khác. Vì phải parse file này mới biết cần file kia, đồ thị sâu tạo ra một chuỗi request nối tiếp ("waterfall"); `<link rel="modulepreload">` giúp báo trước cho trình duyệt. Đó là một lý do project thực tế vẫn dùng bundler (Vite, webpack) để gộp, tối ưu và xử lý `import` từ `node_modules` (chi tiết ở bài [build tooling](#/frontend/senior/build-tooling)).

**Top-level await** biến module đó thành bất đồng bộ ở pha 3: mọi module phụ thuộc vào nó phải chờ nó xong mới chạy. Dùng `await fetch(...)` ở cấp cao nhất của một module được nhiều nơi import có thể làm chậm khởi động cả app, nên chỉ dùng khi thật cần (ví dụ nạp config trước khi khởi tạo).
:::
:::en
## 8. Dynamic import, code splitting and ESM in the browser

`import('./module.js')` (with parentheses) is a **dynamic import**: an expression returning a Promise, usable anywhere, even in CommonJS. When called, it runs **all three phases** for that module and any dependencies not yet in the module map, then resolves the Promise with the namespace object. Modules already in the map aren't reloaded.

Main uses:
- **Code splitting:** when a bundler sees `import()`, it puts that module into its own file (chunk), loaded only when needed. The initial bundle is smaller and the page opens faster.
- **Lazy-loading heavy pages/components** in React with `React.lazy` + `Suspense`, usually per route (see [SPA routing](#/frontend/junior/spa-routing)).
- **Conditional loading:** load a charting library only when the user opens the charts tab, or a polyfill only when the browser lacks a feature.

**`<script type="module">` in the browser** differs from classic scripts in a few ways, all following from the three phases: it's **deferred** by default (fetched in parallel with HTML parsing, run after parsing finishes, in order); it has its own scope; it obeys CORS when loaded cross-origin. Because the browser must parse one file to learn it needs the next, a deep graph creates a chain of sequential requests (a "waterfall"); `<link rel="modulepreload">` lets you tell the browser in advance. That's one reason real projects still use a bundler (Vite, webpack) to combine, optimize and resolve imports from `node_modules` (see [build tooling](#/frontend/senior/build-tooling)).

**Top-level await** makes that module asynchronous in phase 3: every module depending on it must wait for it to finish before running. An `await fetch(...)` at the top level of a widely imported module can delay the whole app's startup, so use it only when truly needed (e.g. loading config before initialization).
:::

```mermaid
sequenceDiagram
    participant U as User
    participant App as App bundle
    participant B as Browser loader
    participant S as Server
    U->>App: clicks Reports
    App->>B: import of ./pages/Reports
    B->>B: check module map
    B->>S: fetch Reports chunk
    S-->>B: chunk JS
    B->>B: parse, link, evaluate new modules
    B-->>App: Promise resolves with namespace
    App-->>U: render Reports
```

```jsx
import { lazy, Suspense } from 'react'

const Reports = lazy(() => import('./pages/Reports')) // separate chunk

function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Reports />
    </Suspense>
  )
}

async function exportToExcel(rows) {
  const { utils, writeFile } = await import('xlsx') // loaded only on click
  const sheet = utils.json_to_sheet(rows)
  // ...
}
```

:::vi
## 9. Lỗi hay gặp

- **Trộn `import` và `require`** trong cùng file, hoặc cấu hình `"type"` sai.
- **Import default nhưng module chỉ có named export** (hoặc ngược lại), nhận về `undefined` hoặc lỗi liên kết. `import React from 'react'` chạy được là nhờ cấu hình interop của TypeScript/bundler (như `esModuleInterop`), không phải vì mọi package đều có default export.
- **Vòng phụ thuộc:** ESM ném `ReferenceError` khi đọc biến chưa khởi tạo; CJS lặng lẽ trả về object exports dở dang. Tách phần dùng chung ra module thứ ba.
- **Viết `exports = {...}` trong CommonJS** rồi thắc mắc vì sao bên kia nhận `{}`.
- **Kỳ vọng code ở đầu `main.js` chạy trước module được import.** Trong ESM, mọi phụ thuộc chạy trước.
- **Barrel file quá lớn** (`index.js` re-export mọi thứ): import một thứ nhỏ có thể kéo theo việc parse cả trăm file ở dev server, dễ gây vòng phụ thuộc, và cản trở tree shaking nếu có module có side effect.
- **Side effect khi import:** module chạy code ngay khi được import (sửa global, gọi API) khiến tree shaking không bỏ được và gây hành vi khó đoán.
- **Quên đuôi `.js`** khi chạy ESM thuần bằng Node.
:::
:::en
## 9. Common mistakes

- **Mixing `import` and `require`** in one file, or a wrong `"type"` setting.
- **Default-importing a module that only has named exports** (or vice versa), getting `undefined` or a link error. `import React from 'react'` works thanks to TypeScript/bundler interop settings (like `esModuleInterop`), not because every package has a default export.
- **Circular dependencies:** ESM throws a `ReferenceError` when reading uninitialized bindings; CJS silently returns a partial exports object. Move the shared part into a third module.
- **Writing `exports = {...}` in CommonJS** and wondering why the importer gets `{}`.
- **Expecting code at the top of `main.js` to run before the modules it imports.** In ESM, dependencies run first.
- **Huge barrel files** (an `index.js` re-exporting everything): importing one small thing may make the dev server parse hundreds of files, invites circular dependencies, and hinders tree shaking if any module has side effects.
- **Side effects on import:** a module that runs code when imported (patching globals, calling APIs) can't be tree-shaken and behaves unpredictably.
- **Forgetting the `.js` extension** when running plain ESM in Node.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. ES Modules và CommonJS khác nhau thế nào? / How do ES Modules and CommonJS differ?</summary>

:::vi
Khác biệt gốc là thời điểm phân tích. ESM là cú pháp tĩnh: engine dựng toàn bộ đồ thị, liên kết các import vào ô export của module gốc, rồi mới chạy code theo thứ tự phụ thuộc trước. Nhờ vậy có tree shaking, live binding, top-level await, và chạy được trên trình duyệt. CommonJS là hàm `require` chạy lúc runtime: resolve, kiểm tra cache, bọc file trong một hàm, chạy đồng bộ và trả về `module.exports`, nên nhận giá trị chứ không có live binding. Code mới tôi dùng ESM; CommonJS vẫn gặp trong package và project Node cũ.
:::
:::en
The root difference is when analysis happens. ESM is static syntax: the engine builds the whole graph, links imports to the exporting module's slots, and only then runs code, dependencies first. That gives tree shaking, live bindings, top-level await, and browser support. CommonJS is a `require` function running at run time: resolve, check the cache, wrap the file in a function, run it synchronously and return `module.exports`, so you get values, not live bindings. I use ESM for new code; CommonJS still appears in older packages and Node projects.
:::

</details>

<details>
<summary>Q2. Tree shaking là gì và vì sao cần ESM? / What is tree shaking and why does it need ESM?</summary>

:::vi
Tree shaking là việc bundler loại bỏ những export không được dùng khỏi bundle cuối. Nó cần ESM vì `import`/`export` là tĩnh: nằm ở cấp cao nhất với đường dẫn cố định, nên bundler biết chính xác file nào dùng gì mà không cần chạy code, giống pha dựng đồ thị của engine. Với `require`, đường dẫn và việc dùng exports có thể tính lúc chạy nên bundler khó chứng minh phần nào an toàn để bỏ. Tree shaking cũng cần module không có side effect khi import, đó là lý do có trường `sideEffects` trong `package.json`.
:::
:::en
Tree shaking is the bundler removing unused exports from the final bundle. It needs ESM because `import`/`export` are static: top level, literal paths, so the bundler knows exactly what each file uses without running code, just like the engine's construction phase. With `require`, paths and exports usage can be computed at run time, so the bundler can't easily prove what's safe to drop. Tree shaking also needs modules without import-time side effects, which is why `package.json` has a `sideEffects` field.
:::

</details>

<details>
<summary>Q3. Đoán output / Predict the output</summary>

```js
// a.js (ESM)
export let value = 1
export function bump() { value++ }

// b.js (ESM)
import { value, bump } from './a.js'
bump()
console.log(value)

// c.js (CommonJS)
// a.cjs: let value = 1; module.exports = { value, bump() { value++ } }
const a = require('./a.cjs')
a.bump()
console.log(a.value)
```

:::vi
ESM in `2` vì ở pha liên kết, tên `value` trong `b.js` được nối vào đúng ô `value` của `a.js`; `bump` sửa ô đó và `b.js` đọc ra giá trị mới. CommonJS in `1` vì `module.exports.value` được gán bằng giá trị lúc tạo object; `bump` tăng biến cục bộ `value` trong scope của wrapper chứ không cập nhật thuộc tính trên object exports.
:::
:::en
ESM prints `2` because at link time the name `value` in `b.js` is wired to the very `value` slot in `a.js`; `bump` modifies that slot and `b.js` reads the new value. CommonJS prints `1` because `module.exports.value` was set to the value when the object was created; `bump` increments the local `value` in the wrapper's scope, not the property on the exports object.
:::

</details>

<details>
<summary>Q4. Đoán thứ tự log / Predict the log order</summary>

```js
// main.js (ESM)
console.log('main')
import './a.js'
import './b.js'

// a.js
import './shared.js'
console.log('a')

// b.js
import './shared.js'
console.log('b')

// shared.js
console.log('shared')
```

:::vi
Output: `shared`, `a`, `b`, `main`. Câu `import` được xử lý ở pha dựng đồ thị dù viết ở đâu trong file, nên `console.log('main')` không chạy trước. Ở pha thực thi, engine chạy module lá trước: `shared` (chỉ một lần dù hai nơi import), rồi `a`, rồi `b`, cuối cùng mới đến code của `main`. Nếu viết bằng CommonJS với `require` theo đúng thứ tự đó, output sẽ là `main`, `shared`, `a`, `b`, vì `require` chạy tại dòng nó xuất hiện.
:::
:::en
Output: `shared`, `a`, `b`, `main`. `import` statements are handled in the construction phase wherever they appear in the file, so `console.log('main')` doesn't run first. In the evaluation phase the engine runs leaves first: `shared` (only once even though two modules import it), then `a`, then `b`, and finally `main`'s own code. Written in CommonJS with `require` in that same order, the output would be `main`, `shared`, `a`, `b`, because `require` runs on the line where it appears.
:::

</details>

<details>
<summary>Q5. Bạn sẽ giảm kích thước bundle ban đầu của một SPA thế nào bằng module? / How would you use modules to shrink an SPA's initial bundle?</summary>

:::vi
Tôi dùng dynamic import để code splitting theo route với `React.lazy` và `Suspense`, để mỗi trang là một chunk riêng. Thư viện nặng chỉ dùng ở một tính năng, như xuất Excel hay trình soạn thảo, thì `await import()` khi người dùng thực sự cần. Tôi import theo named export từ package hỗ trợ ESM và có `sideEffects: false` để tree shaking hoạt động, tránh barrel file kéo cả thư viện vào. Cuối cùng dùng công cụ phân tích bundle để xem module nào chiếm nhiều dung lượng nhất, và đo lại sau khi sửa.
:::
:::en
I'd code-split by route with dynamic imports via `React.lazy` and `Suspense`, so each page is its own chunk. Heavy libraries used by a single feature, like Excel export or a rich text editor, get `await import()`ed only when the user actually needs them. I import named exports from ESM packages that declare `sideEffects: false` so tree shaking works, and avoid barrel files that drag in a whole library. Finally I use a bundle analyzer to see which modules take the most space, and measure again after the fix.
:::

</details>

<details>
<summary>Q6. Gặp lỗi "Cannot use import statement outside a module" thì sửa thế nào? / How do you fix "Cannot use import statement outside a module"?</summary>

:::vi
Lỗi này nghĩa là Node đang nạp file bằng loader CommonJS, tức là bọc nó trong một hàm, mà `import` tĩnh không được phép nằm trong hàm. Cách sửa: thêm `"type": "module"` vào `package.json`, hoặc đổi đuôi file thành `.mjs`, hoặc chuyển code sang `require`. Nếu chạy qua công cụ như Jest hay ts-node thì phải cấu hình công cụ đó hiểu ESM hoặc biên dịch sang CommonJS. Sau khi chuyển sang ESM, nhớ ghi đủ đuôi file trong import tương đối và thay `__dirname` bằng `import.meta`.
:::
:::en
It means Node is loading the file with the CommonJS loader, i.e. wrapping it in a function, and static `import` isn't allowed inside a function. Fix it by adding `"type": "module"` to `package.json`, renaming the file to `.mjs`, or switching the code to `require`. If it runs through a tool like Jest or ts-node, configure that tool to understand ESM or compile to CommonJS. After moving to ESM, remember to include extensions in relative imports and replace `__dirname` with `import.meta`.
:::

</details>

:::vi
## 11. Tóm tắt

- Module cho mỗi file một scope riêng; ESM là chuẩn chính thức, CommonJS là hệ cũ của Node.
- ESM nạp qua ba pha cho cả đồ thị: dựng đồ thị (resolve, fetch, parse), liên kết (cấp ô export, nối import vào ô), thực thi (phụ thuộc trước, mỗi module một lần).
- Live binding nghĩa là import và export là cùng một ô nhớ; bên import không gán lại được.
- `require` resolve, kiểm tra cache, đưa module vào cache trước khi chạy, bọc file trong hàm, chạy đồng bộ, trả về `module.exports`.
- Vòng phụ thuộc: ESM ném `ReferenceError` khi đọc biến chưa khởi tạo; CJS trả object dở dang.
- Node phân biệt bằng đuôi `.mjs`/`.cjs` và trường `"type"`; ESM trong Node cần ghi đủ đuôi file.
- Dynamic `import()` trả về Promise, dùng cho code splitting và lazy load; ưu tiên named export, tránh side effect khi import.
:::
:::en
## 11. Summary

- Modules give each file its own scope; ESM is the official standard, CommonJS is Node's older system.
- ESM loads the whole graph in three phases: construction (resolve, fetch, parse), linking (allocate export slots, wire imports to them), evaluation (dependencies first, each module once).
- Live binding means the import and the export are the same slot; importers can't reassign it.
- `require` resolves, checks the cache, caches the module before running it, wraps the file in a function, runs it synchronously and returns `module.exports`.
- Cycles: ESM throws `ReferenceError` on uninitialized bindings; CJS returns a partial object.
- Node decides by `.mjs`/`.cjs` and the `"type"` field; Node ESM needs full file extensions.
- Dynamic `import()` returns a Promise for code splitting and lazy loading; prefer named exports and avoid import-time side effects.
:::
