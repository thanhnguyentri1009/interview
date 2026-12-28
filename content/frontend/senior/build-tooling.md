---
title_vi: Bundler và build tooling (Vite, webpack)
title_en: Bundlers and build tooling (Vite, webpack)
summary_vi: "Bundler làm gì từ lúc bạn gõ `import` đến khi trình duyệt nhận file JS? Bài này mổ xẻ từng giai đoạn của pipeline (resolve, transform, module graph, tree-shaking, chunk graph, generate), runtime mà bundler chèn vào bundle, cách Vite dev server và HMR thực sự chạy, content hash và cache, và cách làm build nhanh cho codebase lớn."
summary_en: "What does a bundler do between your `import` and the JS file the browser receives? This takes apart every pipeline stage (resolve, transform, module graph, tree-shaking, chunk graph, generate), the runtime bundlers inject, how Vite's dev server and HMR actually work, content hashing and caching, and how to keep builds fast in a large codebase."
tags: build, bundler, vite, webpack, performance, senior, interview
---

:::vi
## 1. Vấn đề: vì sao cần bundler?

Trình duyệt hiện đại hỗ trợ ES modules (`<script type="module">`), vậy sao không gửi thẳng source code lên? Vì source code của một app thực tế:

- Viết bằng **TypeScript, JSX**, có thể có Sass, CSS Modules: trình duyệt không hiểu trực tiếp.
- Import **package từ `node_modules`** bằng tên trần (bare specifier, `import React from 'react'`): trình duyệt không biết tìm ở đâu nếu không có import map.
- Có **hàng nghìn module**. Gửi từng file riêng nghĩa là hàng nghìn request, và trình duyệt chỉ phát hiện import tiếp theo **sau khi** tải và parse xong file hiện tại. Một chuỗi import sâu 10 cấp nghĩa là 10 vòng round-trip nối tiếp (request waterfall), dù có HTTP/2.
- Chứa code không dùng, comment, tên biến dài, và các nhánh `if (process.env.NODE_ENV !== 'production')` chỉ dành cho dev.

**Build tooling** giải quyết tất cả: biến đổi (transform), giải quyết đường import (resolve), gộp và chia file (bundle, split), tối ưu (minify, tree-shake), và sinh tên file có hash để cache lâu dài. Ở cấp Senior, bạn cần hiểu các bước này đủ sâu để **chẩn đoán bundle phình to, build chậm, HMR mất state, và lỗi chỉ xảy ra trên production**. Kiến thức nền về module xem [ES modules](#/frontend/junior/es-modules).
:::
:::en
## 1. The problem: why do we need a bundler?

Modern browsers support ES modules (`<script type="module">`), so why not ship the source directly? Because a real app's source:

- Is written in **TypeScript and JSX**, maybe with Sass or CSS Modules: browsers don't understand them directly.
- Imports **packages from `node_modules`** by bare specifier (`import React from 'react'`): the browser can't locate them without an import map.
- Has **thousands of modules**. Shipping each separately means thousands of requests, and the browser only discovers the next import **after** downloading and parsing the current file. An import chain 10 levels deep means 10 sequential round trips (a request waterfall), even over HTTP/2.
- Contains unused code, comments, long names, and `if (process.env.NODE_ENV !== 'production')` branches meant only for development.

**Build tooling** handles all of it: transforming, resolving imports, bundling and splitting, optimizing (minify, tree-shake), and emitting hashed file names for long-term caching. At senior level you need to understand these steps well enough to **diagnose bloated bundles, slow builds, HMR losing state, and production-only bugs**. For module basics see [ES modules](#/frontend/junior/es-modules).
:::

:::vi
## 2. Toàn cảnh pipeline của một bundler

webpack, Rollup, Rolldown, esbuild hay Rspack khác nhau về cài đặt, nhưng đều đi qua cùng một chuỗi giai đoạn. Sơ đồ dưới đây là bản đồ cho phần còn lại của bài: giai đoạn 1–4 lặp lại cho mỗi module mới phát hiện, tạo thành **module graph**; giai đoạn 5–7 làm việc trên toàn bộ graph.

1. **Entry**: bắt đầu từ một hoặc nhiều file (`src/main.tsx`).
2. **Resolve**: biến chuỗi trong `import` thành đường dẫn tuyệt đối của một file thật.
3. **Load + transform**: đọc file và đưa qua chuỗi loader/plugin cho đến khi thành JavaScript (và CSS) chuẩn.
4. **Parse**: dựng AST (cây cú pháp), ghi lại mọi `import`/`export`; mỗi import mới quay lại bước 2.
5. **Tối ưu trên graph**: đánh dấu export được dùng (tree-shaking), phân tích side effect, scope hoisting.
6. **Chunk graph**: quyết định module nào nằm trong file output nào (code splitting).
7. **Generate**: sinh code, chèn runtime, minify, source map, đặt tên file theo content hash, ghi manifest.

Điểm quan trọng: các plugin "móc" vào từng giai đoạn này. Trong Rollup và Vite, `resolveId` móc vào bước 2, `load` và `transform` vào bước 3, `renderChunk` và `generateBundle` vào bước 7. Khi debug một plugin làm hỏng build, việc đầu tiên là xác định nó chạy ở giai đoạn nào.
:::
:::en
## 2. The whole bundler pipeline

webpack, Rollup, Rolldown, esbuild and Rspack differ in implementation, but they all go through the same chain of stages. The diagram below is the map for the rest of this article: stages 1–4 repeat for every newly discovered module, building the **module graph**; stages 5–7 work over the whole graph.

1. **Entry**: start from one or more files (`src/main.tsx`).
2. **Resolve**: turn the string in an `import` into the absolute path of a real file.
3. **Load + transform**: read the file and pass it through the loader/plugin chain until it is plain JavaScript (and CSS).
4. **Parse**: build an AST (syntax tree) and record every `import`/`export`; each new import goes back to step 2.
5. **Optimize over the graph**: mark used exports (tree-shaking), analyze side effects, scope hoisting.
6. **Chunk graph**: decide which module goes into which output file (code splitting).
7. **Generate**: emit code, inject the runtime, minify, source maps, name files by content hash, write a manifest.

The key point: plugins hook into each of these stages. In Rollup and Vite, `resolveId` hooks step 2, `load` and `transform` hook step 3, `renderChunk` and `generateBundle` hook step 7. When debugging a plugin that breaks the build, first identify which stage it runs in.
:::

```mermaid
flowchart TD
    E["Entry: src/main.tsx"] --> R["Resolve specifier to file path"]
    R --> L["Load + transform: TS, JSX, CSS Modules"]
    L --> P["Parse AST, collect imports and exports"]
    P -- "new import found" --> R
    P -- "graph complete" --> T["Tree-shake: mark used exports, check side effects"]
    T --> C["Chunk graph: entry chunks, dynamic chunks, shared chunks"]
    C --> G["Generate: runtime, minify, source maps"]
    G --> H["Content-hashed files + manifest"]
```

:::vi
## 3. Resolve: một chuỗi import trở thành file như thế nào

Bước resolve trông đơn giản nhưng là nguồn gốc của rất nhiều lỗi "chạy ở máy tôi". Với `import { format } from 'date-fns'`, bundler làm theo thứ tự:

1. **Phân loại specifier.** Bắt đầu bằng `./` hoặc `../` là đường dẫn tương đối; khớp alias (`@/` → `src/`) thì thay thế; còn lại là bare specifier, phải tìm trong `node_modules`.
2. **Đi ngược thư mục tìm `node_modules/date-fns`**: từ thư mục của file đang import, lên dần tới gốc. Đây là lý do monorepo có thể vô tình dùng hai bản của cùng package: mỗi workspace tìm thấy bản gần nó nhất.
3. **Đọc `package.json` của package.** Nếu có trường `exports`, nó là nguồn sự thật duy nhất: bundler so khớp đường dẫn con (`"."`, `"./locale"`) rồi duyệt các **điều kiện** theo thứ tự khai báo trong object, chọn điều kiện đầu tiên mà nó hỗ trợ (ví dụ `"browser"`, `"import"`, `"module"`, `"default"`). Đường dẫn không được liệt kê trong `exports` thì **bị cấm** import, kể cả khi file tồn tại.
4. **Nếu không có `exports`**, rơi về các trường cũ: `browser`, `module` (quy ước của bundler, trỏ tới bản ESM), rồi `main` (thường là CommonJS). Thứ tự ưu tiên cấu hình được (`resolve.mainFields`).
5. **Thử phần mở rộng và file index**: `./Button` → `./Button.tsx`, `./Button.ts`, `./Button/index.tsx`... theo danh sách `resolve.extensions`. Mỗi lần thử là một lần truy cập file system, nên danh sách dài làm resolve chậm đi.
6. **Theo symlink** (pnpm, workspace) về đường dẫn thật, trừ khi tắt.

Hệ quả thực tế: cùng một package có thể cho ra bản ESM (tree-shake được) hoặc bản CommonJS (không tree-shake được) tùy điều kiện mà bundler chọn. Khi bundle bỗng phình to sau khi nâng cấp một thư viện, hãy kiểm tra xem nó có đổi trường `exports` không.
:::
:::en
## 3. Resolve: how an import string becomes a file

Resolution looks simple but is the source of many "works on my machine" bugs. For `import { format } from 'date-fns'`, the bundler goes in this order:

1. **Classify the specifier.** Starting with `./` or `../` means a relative path; matching an alias (`@/` → `src/`) gets substituted; anything else is a bare specifier that must be found in `node_modules`.
2. **Walk up directories looking for `node_modules/date-fns`**: from the importing file's directory up to the root. This is why a monorepo can accidentally use two copies of the same package: each workspace finds the copy nearest to it.
3. **Read the package's `package.json`.** If it has an `exports` field, that is the single source of truth: the bundler matches the subpath (`"."`, `"./locale"`), then walks the **conditions** in the object's declared order, picking the first one it supports (e.g. `"browser"`, `"import"`, `"module"`, `"default"`). Paths not listed in `exports` are **forbidden**, even if the file exists.
4. **Without `exports`**, fall back to legacy fields: `browser`, `module` (a bundler convention pointing to the ESM build), then `main` (usually CommonJS). The priority is configurable (`resolve.mainFields`).
5. **Try extensions and index files**: `./Button` → `./Button.tsx`, `./Button.ts`, `./Button/index.tsx`... following `resolve.extensions`. Every attempt is a file-system access, so a long list slows resolution.
6. **Follow symlinks** (pnpm, workspaces) to the real path unless disabled.

The practical consequence: the same package can yield an ESM build (tree-shakeable) or a CommonJS build (not tree-shakeable) depending on which condition the bundler picks. When a bundle suddenly grows after a library upgrade, check whether its `exports` field changed.
:::

```json
{
  "name": "some-lib",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.mjs",
      "require": "./dist/index.cjs"
    },
    "./locale/*": "./dist/locale/*.mjs"
  },
  "sideEffects": ["*.css"]
}
```

:::vi
## 4. Transform và module graph: đi qua một ví dụ

Sau resolve, file được đọc và đưa qua chuỗi transform. Với webpack đó là **loader** (chạy từ phải sang trái trong cấu hình `use`), với Rollup/Vite là hook `transform` của các plugin theo thứ tự. Mỗi transform nhận code (và source map) của bước trước, trả code mới (và map mới). Source map của các bước được **ghép nối** lại để cuối cùng vẫn trỏ về dòng gốc trong file `.tsx`. Một plugin quên trả source map là lý do phổ biến khiến stack trace trên production lệch dòng.

Theo dõi một app nhỏ gồm `main.tsx` import `App.tsx`; `App.tsx` import `utils.ts` và `lazy(() => import('./Chart'))`; `Chart.tsx` import `utils.ts` và thư viện `chart-lib`.

| Bước | Module đang xử lý | Phát hiện import | Hàng đợi chờ xử lý | Graph sau bước |
|---|---|---|---|---|
| 1 | `main.tsx` | `./App` (tĩnh) | `[App]` | main |
| 2 | `App.tsx` | `./utils` (tĩnh), `./Chart` (động) | `[utils, Chart]` | main → App |
| 3 | `utils.ts` | không có | `[Chart]` | + App → utils |
| 4 | `Chart.tsx` | `./utils` (đã thăm), `chart-lib` | `[chart-lib]` | + App ⇢ Chart (cạnh động), Chart → utils |
| 5 | `chart-lib` | các file nội bộ của lib | ... | + Chart → chart-lib |

Hai chi tiết cần để ý. Thứ nhất, mỗi module chỉ được xử lý **một lần** dù nhiều nơi import (bước 4 bỏ qua `utils`), bundler giữ một map từ đường dẫn tuyệt đối sang module. Thứ hai, cạnh từ `App` tới `Chart` được đánh dấu là **động**. Chính thông tin này sẽ quyết định cách chia chunk ở phần 7.

Trong webpack, các module độc lập được resolve và transform **song song** (I/O bất đồng bộ, và thread-loader nếu bật), nên graph không được dựng tuần tự như bảng trên, nhưng kết quả cuối giống nhau.
:::
:::en
## 4. Transform and the module graph: walking through an example

After resolution, the file is read and passed through the transform chain. In webpack that's **loaders** (applied right to left in a `use` array); in Rollup/Vite it's each plugin's `transform` hook in order. Each transform takes the previous step's code (and source map) and returns new code (and a new map). The maps from every step are **chained** so the final output still points back to the original line in the `.tsx` file. A plugin that forgets to return a source map is a common reason production stack traces point at the wrong lines.

Follow a small app: `main.tsx` imports `App.tsx`; `App.tsx` imports `utils.ts` and `lazy(() => import('./Chart'))`; `Chart.tsx` imports `utils.ts` and a `chart-lib` library.

| Step | Module processed | Imports found | Pending queue | Graph after step |
|---|---|---|---|---|
| 1 | `main.tsx` | `./App` (static) | `[App]` | main |
| 2 | `App.tsx` | `./utils` (static), `./Chart` (dynamic) | `[utils, Chart]` | main → App |
| 3 | `utils.ts` | none | `[Chart]` | + App → utils |
| 4 | `Chart.tsx` | `./utils` (visited), `chart-lib` | `[chart-lib]` | + App ⇢ Chart (dynamic edge), Chart → utils |
| 5 | `chart-lib` | the lib's internal files | ... | + Chart → chart-lib |

Two details matter. First, each module is processed **once** no matter how many places import it (step 4 skips `utils`); the bundler keeps a map from absolute path to module. Second, the edge from `App` to `Chart` is marked **dynamic**. That information decides chunking in section 7.

In webpack, independent modules are resolved and transformed **in parallel** (async I/O, plus thread-loader if enabled), so the graph isn't built as sequentially as the table shows, but the end result is the same.
:::

:::vi
## 5. Tree-shaking bên trong: đánh dấu, side effect và minifier

"Tree-shaking" thực chất là hai cơ chế phối hợp:

1. **Phân tích export được dùng.** Vì `import`/`export` của ESM là tĩnh (phải ở top-level, tên cố định), bundler biết chính xác module nào dùng export nào mà không cần chạy code. Nó đi từ entry, đánh dấu mỗi export được import bởi một module "sống".
2. **Phân tích side effect.** Một câu lệnh top-level không được dùng vẫn phải giữ nếu chạy nó có tác dụng phụ: gán vào `window`, sửa prototype, gọi hàm không rõ nội dung. Bundler phải **chứng minh** một câu lệnh vô hại mới được bỏ. Nó rất bảo thủ: `const x = createStore()` không dùng `x` vẫn bị giữ, vì `createStore()` có thể làm gì đó.
3. **Loại bỏ.** Rollup (và Rolldown) bỏ trực tiếp các câu lệnh không cần khi sinh code. webpack thì đánh dấu export không dùng (comment `unused harmony export`, bỏ khỏi object export), rồi để **minifier** (Terser, hoặc SWC/esbuild) xóa phần code chết còn lại. Vì vậy ở webpack, tắt minify là tree-shaking gần như không còn tác dụng thấy được.

Hai công cụ giúp bundler bớt bảo thủ:

- **`"sideEffects"` trong `package.json`**: `false` nghĩa là "mọi file của package này đều vô hại khi import". Khi đó, nếu bạn import một module mà không dùng export nào của nó, bundler bỏ **cả module** mà không cần phân tích. Có thể liệt kê ngoại lệ, ví dụ `["*.css", "./src/polyfills.js"]`. Khai báo sai (`false` cho package có file CSS import trần) sẽ làm mất CSS trên production.
- **Chú thích `/*#__PURE__*/`** trước một lời gọi hàm: báo rằng lời gọi này không có side effect, bỏ được nếu kết quả không dùng. Trình biên dịch JSX và nhiều thư viện tự chèn chú thích này.

Ví dụ trạng thái với một barrel file `shared/index.ts` re-export ba module, app chỉ dùng `Button`:

| Module | Export được dùng? | Có side effect? | Kết quả |
|---|---|---|---|
| `shared/index.ts` | chỉ là re-export | không | tan biến, import được nối thẳng tới `Button.tsx` |
| `Button.tsx` | có (`Button`) | không | giữ |
| `DataGrid.tsx` | không | không (`sideEffects: false`) | bỏ cả module |
| `analytics.ts` | không | có: `window.dataLayer = []` ở top-level | **giữ phần có side effect** |

Dòng cuối là lý do barrel file "kéo theo" code ngoài ý muốn: chỉ cần một module trong barrel có side effect ở top-level, nó sẽ có mặt trong mọi bundle import barrel đó.
:::
:::en
## 5. Tree-shaking inside: marking, side effects and the minifier

"Tree-shaking" is really two cooperating mechanisms:

1. **Used-export analysis.** Because ESM `import`/`export` are static (top-level only, fixed names), the bundler knows exactly which module uses which export without running anything. Starting at the entry, it marks each export imported by a "live" module.
2. **Side-effect analysis.** An unused top-level statement must still be kept if running it has side effects: assigning to `window`, patching prototypes, calling an opaque function. The bundler must **prove** a statement harmless before dropping it. It is very conservative: `const x = createStore()` with `x` unused is still kept, because `createStore()` might do something.
3. **Removal.** Rollup (and Rolldown) drop unneeded statements directly while generating code. webpack marks unused exports (an `unused harmony export` comment, omitted from the export object) and leaves the **minifier** (Terser, or SWC/esbuild) to delete the remaining dead code. So in webpack, turning off minification makes tree-shaking practically invisible.

Two tools make the bundler less conservative:

- **`"sideEffects"` in `package.json`**: `false` means "every file in this package is harmless to import". Then, if you import a module but use none of its exports, the bundler drops **the whole module** without analyzing it. You can list exceptions, e.g. `["*.css", "./src/polyfills.js"]`. Getting it wrong (`false` for a package with bare CSS imports) makes CSS vanish in production.
- **The `/*#__PURE__*/` annotation** before a function call: declares that the call has no side effects and can be dropped if its result is unused. JSX compilers and many libraries insert it automatically.

Example state with a barrel file `shared/index.ts` re-exporting three modules, where the app only uses `Button`:

| Module | Export used? | Side effects? | Result |
|---|---|---|---|
| `shared/index.ts` | just re-exports | no | disappears, the import is wired straight to `Button.tsx` |
| `Button.tsx` | yes (`Button`) | no | kept |
| `DataGrid.tsx` | no | no (`sideEffects: false`) | whole module dropped |
| `analytics.ts` | no | yes: `window.dataLayer = []` at top level | **side-effect part kept** |

The last row is why barrel files "drag in" unexpected code: one module in the barrel with a top-level side effect lands in every bundle that imports the barrel.
:::

```ts
// ❌ Pulls the whole library into the main bundle (CommonJS build, not tree-shakeable)
import _ from 'lodash'
_.debounce(fn, 300)

// ✅ ESM build with named imports: only debounce is kept
import { debounce } from 'lodash-es'

// ❌ Kept even if `store` is unused: the call might have side effects
export const store = createStore(reducer)

// ✅ Droppable if unused: the annotation promises the call is pure
export const store2 = /*#__PURE__*/ createStore(reducer)

// ❌ Dynamic access defeats static analysis: every export must be kept
import * as icons from './icons'
const Icon = icons[name]

// ⚠️ Side-effect import: always kept, by design
import './polyfills'
```

:::vi
## 6. Runtime mà bundler chèn vào: module được nối với nhau thế nào

Sau khi gộp, các module không còn là file riêng, vậy `import` giữa chúng hoạt động ra sao? Có hai chiến lược:

**Module wrapper (cách truyền thống của webpack).** Mỗi module được bọc trong một hàm, đặt trong một object `__webpack_modules__` khóa theo id. Runtime cung cấp `__webpack_require__(id)`:
1. Kiểm tra cache module; nếu đã chạy thì trả `exports` có sẵn. Đây là lý do mỗi module chỉ chạy một lần dù bị import nhiều nơi.
2. Nếu chưa, tạo object `module` mới, **đưa vào cache trước**, rồi gọi hàm wrapper. Đưa vào cache trước khi chạy giúp import vòng (circular) không lặp vô hạn, nhưng cũng là lý do module ở giữa vòng có thể thấy export của module kia đang `undefined`.
3. Trả `module.exports`.

**Scope hoisting (Rollup, Rolldown, esbuild; webpack gọi là `ModuleConcatenationPlugin`, bật mặc định ở production).** Thay vì bọc từng module, bundler sắp xếp module theo thứ tự phụ thuộc và **nối thẳng** vào một scope chung, đổi tên biến trùng. Lời gọi `utils.format()` trở thành lời gọi trực tiếp `format()`. Kết quả nhỏ hơn (không có wrapper, không có tra id) và chạy nhanh hơn, minifier cũng tối ưu tốt hơn vì thấy toàn bộ code trong một scope. webpack không thể nối module CommonJS hoặc module bị truy cập kiểu động, nên những module đó vẫn mang wrapper.

Đây là lý do một package CommonJS làm bundle to hơn cả kích thước của chính nó: nó vừa không tree-shake được, vừa buộc bundler giữ runtime wrapper và lớp interop CommonJS/ESM.
:::
:::en
## 6. The runtime bundlers inject: how modules are wired together

Once bundled, modules are no longer separate files, so how do imports between them work? Two strategies:

**Module wrappers (webpack's traditional approach).** Each module is wrapped in a function and placed in a `__webpack_modules__` object keyed by id. The runtime provides `__webpack_require__(id)`:
1. Check the module cache; if it already ran, return its existing `exports`. That's why each module runs only once however many places import it.
2. Otherwise create a new `module` object, **put it in the cache first**, then call the wrapper. Caching before running stops circular imports from looping forever, but it's also why a module in the middle of a cycle can see the other module's exports as `undefined`.
3. Return `module.exports`.

**Scope hoisting (Rollup, Rolldown, esbuild; webpack calls it `ModuleConcatenationPlugin`, enabled by default in production).** Instead of wrapping each module, the bundler orders modules by dependency and **concatenates** them into one shared scope, renaming clashing variables. `utils.format()` becomes a direct `format()` call. The output is smaller (no wrappers, no id lookups) and faster, and the minifier optimizes better because it sees everything in one scope. webpack can't concatenate CommonJS modules or modules accessed dynamically, so those keep their wrappers.

That's why a CommonJS package can cost more than its own size: it can't be tree-shaken, and it forces the bundler to keep the wrapper runtime and a CommonJS/ESM interop layer.
:::

```js
// Simplified shape of webpack's runtime (not real output)
const __webpack_modules__ = {
  './src/utils.ts': (module, exports) => { exports.format = (d) => d.toISOString() },
  './src/App.tsx': (module, exports, require) => {
    const utils = require('./src/utils.ts')
    exports.App = () => utils.format(new Date())
  },
}
const cache = {}
function __webpack_require__(id) {
  if (cache[id]) return cache[id].exports
  const module = (cache[id] = { exports: {} }) // cached BEFORE running: cycles terminate
  __webpack_modules__[id](module, module.exports, __webpack_require__)
  return module.exports
}

// The same two modules after scope hoisting (Rollup-style)
const format = (d) => d.toISOString()
const App = () => format(new Date())
```

:::vi
## 7. Code splitting: từ module graph đến chunk graph

Giai đoạn 6 biến module graph thành **chunk graph**. Thuật toán ở mức khái niệm:

1. Mỗi entry tạo một **entry chunk**, chứa mọi module đến được từ entry qua cạnh tĩnh.
2. Mỗi cạnh động `import()` tạo một **async chunk**, chứa các module đến được từ đích của cạnh đó qua cạnh tĩnh.
3. Module đã có trong chunk cha (chắc chắn đã tải khi chunk con được yêu cầu) bị loại khỏi chunk con, tránh tải lặp.
4. Module xuất hiện ở nhiều async chunk được tách ra **shared chunk** theo heuristic (webpack `SplitChunksPlugin` với các điều kiện như kích thước tối thiểu, số chunk dùng chung; Rollup tách theo tập entry dùng module).

Áp vào ví dụ ở phần 4: chunk chính gồm `main`, `App`, `utils`. Async chunk của `Chart` gồm `Chart` và `chart-lib`; `utils` **không** nằm trong đó vì chunk chính đã có. Nếu có thêm một route khác cũng lazy-import `chart-lib`, `chart-lib` sẽ được tách thành shared chunk riêng.

**Khi chạy, `import('./Chart')` diễn ra thế nào?** Sơ đồ dưới đây mô tả trường hợp output là ESM (Vite/Rollup):
1. Code gọi hàm preload helper mà Vite chèn vào, với danh sách file mà chunk `Chart` cần (chunk JS phụ thuộc và CSS của nó). Danh sách này được tính lúc build, nên trình duyệt tải chúng **song song** thay vì phát hiện dần (tránh waterfall).
2. Helper chèn `<link rel="modulepreload">` và `<link rel="stylesheet">` cho các file chưa tải.
3. Gọi `import()` gốc của trình duyệt tới `Chart-[hash].js`.
4. Khi module và dependency đã tải, evaluate xong, Promise resolve và `React.lazy` render component.

Với webpack, bước 3 khác: runtime chèn thẻ `<script>` cho chunk, file chunk tự "đăng ký" các module của nó vào một mảng toàn cục, rồi runtime resolve Promise. Ý tưởng giống nhau: **chunk được tải theo nhu cầu, phụ thuộc biết trước lúc build**.
:::
:::en
## 7. Code splitting: from module graph to chunk graph

Stage 6 turns the module graph into a **chunk graph**. The algorithm, conceptually:

1. Each entry creates an **entry chunk** containing every module reachable from it via static edges.
2. Each dynamic `import()` edge creates an **async chunk** containing the modules reachable from its target via static edges.
3. Modules already in a parent chunk (guaranteed loaded by the time the child is requested) are removed from the child, avoiding duplicate downloads.
4. Modules appearing in several async chunks are extracted into a **shared chunk** by heuristics (webpack's `SplitChunksPlugin` with conditions such as minimum size and number of sharing chunks; Rollup splits by the set of entries that use a module).

Applied to the section 4 example: the main chunk holds `main`, `App`, `utils`. The `Chart` async chunk holds `Chart` and `chart-lib`; `utils` is **not** in it because the main chunk already has it. If another route also lazy-imported `chart-lib`, `chart-lib` would be extracted into its own shared chunk.

**What happens at runtime on `import('./Chart')`?** The diagram below shows the ESM-output case (Vite/Rollup):
1. The code calls a preload helper Vite injects, passing the files the `Chart` chunk needs (its dependent JS chunks and CSS). That list is computed at build time, so the browser fetches them **in parallel** instead of discovering them one by one (no waterfall).
2. The helper inserts `<link rel="modulepreload">` and `<link rel="stylesheet">` for files not yet loaded.
3. It calls the browser's native `import()` for `Chart-[hash].js`.
4. Once the module and its dependencies are loaded and evaluated, the Promise resolves and `React.lazy` renders the component.

In webpack, step 3 differs: the runtime inserts a `<script>` tag for the chunk, the chunk file "registers" its modules into a global array, and the runtime resolves the Promise. Same idea: **chunks load on demand, with dependencies known at build time**.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant App as "Main chunk"
    participant H as "Preload helper"
    participant B as Browser
    participant CDN as CDN
    U->>App: navigate to /reports
    App->>H: load Chart with deps list
    H->>B: insert modulepreload and stylesheet links
    B->>CDN: GET Chart-a1b2.js, chart-lib-c3d4.js, Chart-e5f6.css in parallel
    H->>B: native import of Chart-a1b2.js
    CDN-->>B: files arrive
    B-->>App: module evaluated, Promise resolves
    App->>U: React.lazy renders Chart
```

:::vi
## 8. Content hash và cache lâu dài

Tên file như `index-3f9a1c.js` chứa **hash tính từ nội dung**. Nhờ vậy file được phục vụ với `Cache-Control: public, max-age=31536000, immutable`: nội dung đổi thì tên đổi, nên không bao giờ có chuyện trình duyệt dùng bản cũ. Riêng `index.html` (thứ trỏ tới các tên file mới) phải không cache hoặc cache rất ngắn, kèm revalidate. Chi tiết header xem [HTTP caching](#/frontend/middle/http-caching-frontend).

Cơ chế này có một bẫy: **hash lan truyền (cascade)**. Nếu chunk A chứa chuỗi `"./B-77aa.js"` để tải chunk B, thì khi B đổi, tên B đổi, nội dung A đổi theo, hash A cũng đổi, dù code của A không ai sửa. Theo chuỗi phụ thuộc ngược, một thay đổi nhỏ ở lá có thể làm mất cache của nhiều chunk. Các cách hạn chế:

- **Id module ổn định**: webpack 5 mặc định dùng id `deterministic` ở production thay vì số thứ tự, nên thêm một module không làm đổi id của mọi module khác.
- **Tách runtime/manifest** (`optimization.runtimeChunk` trong webpack): bảng ánh xạ chunk id → tên file nằm trong một chunk nhỏ riêng; chỉ chunk này đổi khi một chunk con đổi tên.
- **Tách vendor ổn định** (`react`, `react-dom`) ra chunk riêng, vì chúng ít khi đổi hơn code của app.

Về deploy: người dùng đang mở tab với `index.html` cũ vẫn tham chiếu chunk cũ. Nếu deploy mới xóa ngay chunk cũ, lần chuyển route tiếp theo của họ sẽ gặp lỗi tải chunk. Vì vậy hãy giữ file của vài phiên bản trước trên CDN.
:::
:::en
## 8. Content hashing and long-term caching

A name like `index-3f9a1c.js` contains a **hash of the content**. That's what allows serving it with `Cache-Control: public, max-age=31536000, immutable`: if the content changes, the name changes, so the browser can never use a stale copy. Only `index.html` (which points to the new names) must be uncached or cached very briefly with revalidation. For headers see [HTTP caching](#/frontend/middle/http-caching-frontend).

There is a trap: **hash cascade**. If chunk A contains the string `"./B-77aa.js"` to load chunk B, then when B changes, B's name changes, A's content changes with it, and A's hash changes too, although nobody touched A's code. Following the reverse dependency chain, a small change at a leaf can bust the cache of many chunks. Mitigations:

- **Stable module ids**: webpack 5 uses `deterministic` ids by default in production instead of sequential numbers, so adding one module doesn't renumber every other module.
- **Extract the runtime/manifest** (`optimization.runtimeChunk` in webpack): the chunk id → file name map lives in a small separate chunk; only that chunk changes when a child chunk is renamed.
- **Split stable vendor code** (`react`, `react-dom`) into its own chunk, since it changes far less often than app code.

On deploys: users with a tab open on the old `index.html` still reference old chunks. If the new deploy deletes those immediately, their next route change hits a chunk load error. So keep a few previous versions' files on the CDN.
:::

:::vi
## 9. Vite dev server: không bundle, vậy nó làm gì?

webpack dev server bundle toàn bộ app (vào bộ nhớ) trước khi phục vụ, nên thời gian khởi động tăng theo kích thước app. **Vite** đổi cách tiếp cận ở môi trường dev: để trình duyệt làm phần "đi theo import", còn server chỉ transform theo yêu cầu. Từng bước khi bạn chạy `vite` và mở trang:

1. **Quét và pre-bundle dependency.** Lúc khởi động, Vite quét source để tìm các bare import, rồi dùng esbuild gộp mỗi dependency thành một file ESM trong `node_modules/.vite/deps`. Hai mục đích: chuyển CommonJS sang ESM (trình duyệt không chạy được `require`), và gộp các package có hàng trăm file nội bộ thành một để tránh hàng trăm request. Kết quả được cache; chỉ chạy lại khi lockfile hoặc cấu hình liên quan đổi.
2. **Trình duyệt yêu cầu `index.html`**, thấy `<script type="module" src="/src/main.tsx">` và gửi request cho file đó.
3. **Vite transform `main.tsx` theo yêu cầu**: chạy các plugin (TS/JSX → JS), rồi **viết lại import**: `import React from 'react'` thành `import React from '/node_modules/.vite/deps/react.js?v=<hash>'`, và import tương đối thành URL đầy đủ.
4. **Trình duyệt parse kết quả, phát hiện import, gửi tiếp request** cho từng module. Module nào không được yêu cầu (route chưa vào) thì không bao giờ bị transform. Đây là lý do khởi động gần như không phụ thuộc kích thước app.
5. **Cache HTTP**: file dependency đã pre-bundle được phục vụ với cache mạnh (có query `?v=` để vô hiệu khi đổi); file source dùng request có điều kiện (304) để luôn lấy bản mới nhất khi sửa.

Cái giá của cách làm này: lần tải trang đầu ở app rất lớn có thể sinh hàng nghìn request module, chậm hơn mong đợi, nhất là khi barrel file khiến trình duyệt tải cả thư mục. Và vì **dev và production đi qua hai pipeline khác nhau**, sẽ có lỗi chỉ xuất hiện khi build (thứ tự CSS, CommonJS interop, dynamic import). Luôn kiểm tra bằng `vite build && vite preview`.

Về công cụ: Vite từ trước đến nay dùng esbuild cho dev và Rollup cho build production; các bản Vite gần đây đang chuyển sang **Rolldown** (bundler viết bằng Rust, tương thích API Rollup) để thống nhất hai pipeline. Hãy kiểm tra tài liệu phiên bản bạn dùng.
:::
:::en
## 9. The Vite dev server: no bundling, so what does it do?

webpack's dev server bundles the whole app (in memory) before serving, so startup time grows with app size. **Vite** changes the approach for development: let the browser do the "follow the imports" part, and have the server transform only on demand. Step by step, when you run `vite` and open the page:

1. **Scan and pre-bundle dependencies.** On startup, Vite scans the source for bare imports and uses esbuild to bundle each dependency into a single ESM file under `node_modules/.vite/deps`. Two purposes: converting CommonJS to ESM (browsers can't run `require`), and merging packages with hundreds of internal files into one to avoid hundreds of requests. The result is cached and only rebuilt when the lockfile or relevant config changes.
2. **The browser requests `index.html`**, sees `<script type="module" src="/src/main.tsx">` and requests that file.
3. **Vite transforms `main.tsx` on demand**: runs plugins (TS/JSX → JS), then **rewrites imports**: `import React from 'react'` becomes `import React from '/node_modules/.vite/deps/react.js?v=<hash>'`, and relative imports become full URLs.
4. **The browser parses the result, discovers imports and requests each module** in turn. Modules never requested (routes not visited) are never transformed. That's why startup barely depends on app size.
5. **HTTP caching**: pre-bundled dependency files are served with strong caching (the `?v=` query busts it on change); source files use conditional requests (304) so edits are always picked up.

The cost: the first page load of a very large app can trigger thousands of module requests and be slower than expected, especially when barrel files make the browser fetch whole folders. And because **dev and production go through different pipelines**, some bugs only appear in the build (CSS order, CommonJS interop, dynamic imports). Always verify with `vite build && vite preview`.

On tooling: Vite has historically used esbuild in dev and Rollup for production builds; recent Vite versions are moving to **Rolldown** (a Rust bundler with a Rollup-compatible API) to unify the two pipelines. Check the docs for the version you use.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant V as "Vite dev server"
    participant D as "Dep cache node_modules/.vite"
    Note over V,D: on startup, scan bare imports and pre-bundle deps with esbuild
    B->>V: GET /index.html
    V-->>B: HTML with script src /src/main.tsx
    B->>V: GET /src/main.tsx
    V->>V: transform TSX to JS, rewrite bare imports
    V-->>B: JS importing /node_modules/.vite/deps/react.js?v=hash
    B->>V: GET react.js?v=hash and GET /src/App.tsx
    V->>D: read pre-bundled react.js
    V-->>B: react.js with immutable cache headers
    V-->>B: transformed App.tsx, conditional caching
```

:::vi
## 10. HMR: thay module mà không tải lại trang

**Hot Module Replacement** thay code của module đã sửa ngay trong trang đang chạy, giữ nguyên state. Cơ chế ở Vite (webpack có ý tưởng tương tự, khác ở chỗ phải dựng lại phần bundle bị ảnh hưởng):

1. Server theo dõi file system. Bạn lưu `Button.tsx`.
2. Server tìm module đó trong **module graph phía server** (Vite cũng giữ graph, chỉ là không bundle) và đi **ngược** theo các importer để tìm **ranh giới HMR** (HMR boundary): module gọi `import.meta.hot.accept()` cho chính nó hoặc cho dependency vừa đổi.
3. Nếu tìm thấy ranh giới, server gửi thông điệp qua **WebSocket** tới client: "module X cần cập nhật".
4. Client HMR runtime gọi các callback `dispose` của module cũ (dọn timer, subscription), rồi `import()` lại module với query timestamp mới để vượt cache, và gọi callback `accept` với module mới.
5. Nếu đi ngược tới tận entry mà **không có ranh giới nào**, client tải lại toàn trang.

Với React, bạn hiếm khi viết `import.meta.hot.accept` bằng tay: plugin React chèn **React Fast Refresh**, biến mỗi file **chỉ export component** thành một ranh giới. Fast Refresh thay hàm component và giữ state của `useState`. Đây là lý do một file vừa export component vừa export hằng số hay hàm tiện ích thường làm HMR rơi về reload toàn trang hoặc mất state: file đó không còn là ranh giới an toàn.

Vì chỉ đi ngược từ module bị sửa tới ranh giới gần nhất, chi phí HMR của Vite gần như **không đổi theo kích thước app**, khác với việc dựng lại bundle.
:::
:::en
## 10. HMR: swapping modules without reloading the page

**Hot Module Replacement** swaps the code of an edited module inside the running page, keeping state. The mechanism in Vite (webpack has the same idea, except it must rebuild the affected part of the bundle):

1. The server watches the file system. You save `Button.tsx`.
2. The server finds that module in its **server-side module graph** (Vite keeps a graph, it just doesn't bundle) and walks **up** through importers to find an **HMR boundary**: a module that calls `import.meta.hot.accept()` for itself or for the changed dependency.
3. If it finds a boundary, the server sends a message over a **WebSocket** to the client: "module X needs updating".
4. The client HMR runtime calls the old module's `dispose` callbacks (clearing timers, subscriptions), then re-`import()`s the module with a new timestamp query to bypass caches, and calls the `accept` callback with the new module.
5. If the walk reaches the entry **without any boundary**, the client does a full page reload.

With React you rarely write `import.meta.hot.accept` yourself: the React plugin injects **React Fast Refresh**, which makes each file that **only exports components** a boundary. Fast Refresh swaps the component function and keeps `useState` state. That's why a file exporting both a component and a constant or helper often makes HMR fall back to a full reload or lose state: the file is no longer a safe boundary.

Because it only walks from the edited module up to the nearest boundary, Vite's HMR cost is nearly **independent of app size**, unlike rebuilding a bundle.
:::

```mermaid
flowchart TD
    S["Save Button.tsx"] --> W["Server file watcher"]
    W --> G["Find module in server module graph"]
    G --> Q{"Is this module an HMR boundary?"}
    Q -- "Yes" --> M["Send update over WebSocket"]
    Q -- "No" --> UP{"Any importer left to check?"}
    UP -- "Yes, move up to importer" --> Q
    UP -- "No, reached entry" --> FR["Full page reload"]
    M --> D["Client runs dispose of old module"]
    D --> I["Re-import module with timestamp query"]
    I --> A["Run accept callback, Fast Refresh keeps state"]
```

:::vi
## 11. Hệ sinh thái công cụ: ai làm phần nào

- **webpack**: bundler linh hoạt nhất, hệ thống loader/plugin khổng lồ, có Module Federation. Bundle cả khi dev; cấu hình phức tạp.
- **Rollup**: bundler ESM-first, scope hoisting và tree-shaking tốt, output gọn, rất hợp build **thư viện**. Là nền build production của Vite.
- **esbuild** (Go) và **SWC** (Rust): transform và minify rất nhanh, thường chạy *bên trong* công cụ khác (Vite, Next.js, các loader của webpack). Chúng xử lý từng file độc lập và chỉ **bỏ type** của TypeScript, không kiểm tra type.
- **Rolldown** (Rust): bundler tương thích API Rollup, hướng tới thay cả esbuild và Rollup trong Vite.
- **Rspack** (Rust): tương thích phần lớn API webpack, để chuyển khỏi webpack mà không viết lại cấu hình.
- **Turbopack** (Rust): bundler do Vercel phát triển, tích hợp trong Next.js.

Vì sao công cụ viết bằng Go/Rust nhanh hơn nhiều so với công cụ viết bằng JS? Ba lý do chính: chạy song song trên nhiều core thật sự (JS chủ yếu một luồng), không tốn thời gian khởi động JIT và GC của V8, và được thiết kế để chia sẻ một AST qua nhiều bước thay vì mỗi plugin tự parse lại code.

Vì transformer từng file không thấy toàn chương trình, hãy bật `isolatedModules` trong tsconfig: TypeScript sẽ báo lỗi những cú pháp mà transformer từng file không xử lý đúng, ví dụ re-export một type mà không dùng `export type`.
:::
:::en
## 11. The tooling ecosystem: who does what

- **webpack**: the most flexible bundler, a huge loader/plugin ecosystem, Module Federation. Bundles in dev too; complex configuration.
- **Rollup**: an ESM-first bundler with good scope hoisting and tree-shaking and clean output, well suited to building **libraries**. The basis of Vite's production build.
- **esbuild** (Go) and **SWC** (Rust): very fast transformers and minifiers, often running *inside* other tools (Vite, Next.js, webpack loaders). They process each file independently and only **strip** TypeScript types without type-checking.
- **Rolldown** (Rust): a bundler with a Rollup-compatible API, aiming to replace both esbuild and Rollup inside Vite.
- **Rspack** (Rust): compatible with most of webpack's API, for leaving webpack without rewriting config.
- **Turbopack** (Rust): a bundler developed by Vercel and integrated into Next.js.

Why are Go/Rust tools so much faster than JS ones? Three main reasons: real parallelism across cores (JS is mostly single-threaded), no V8 JIT warm-up and GC overhead, and designs that share one AST across steps instead of each plugin re-parsing the code.

Because per-file transformers can't see the whole program, enable `isolatedModules` in tsconfig: TypeScript then flags syntax a per-file transformer can't handle correctly, such as re-exporting a type without `export type`.
:::

```ts
// vite.config.ts — a production-minded config
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2020',          // match your browser support policy
    sourcemap: 'hidden',       // generate maps for error monitoring, don't reference them publicly
    rollupOptions: {
      output: {
        // Keep rarely-changing vendor code in its own long-cached chunk
        manualChunks: { react: ['react', 'react-dom'] },
      },
    },
  },
})
```

:::vi
## 12. Tối ưu output và tốc độ build ở quy mô lớn

**Output cho người dùng:**
- **Phân tích, đừng đoán.** Dùng `rollup-plugin-visualizer`, `webpack-bundle-analyzer` hoặc `source-map-explorer`. Thủ phạm hay gặp: thư viện ngày tháng kèm mọi locale, thư viện icon import cả bộ, lodash bản CommonJS, polyfill thừa, hai phiên bản của cùng package.
- **Ngân sách trong CI.** `size-limit` hoặc kiểm tra kích thước gzip/brotli của chunk chính, fail PR khi vượt ngưỡng. Thứ không đo sẽ phình.
- **Target theo dữ liệu thật.** Target càng cũ càng nhiều code bị hạ cấp và polyfill. Đặt `browserslist`/`build.target` theo trình duyệt người dùng thật.
- **Chia chunk vừa phải.** Quá nhỏ thì nhiều request và overhead mỗi file; quá to thì tải thừa và mất cache khi một phần đổi. Chia theo route là điểm khởi đầu; preload chunk của route người dùng có khả năng vào tiếp. Xem [Web performance](#/frontend/middle/web-performance).
- **Source map ẩn** (`hidden`): sinh map để upload lên công cụ giám sát nhưng không gắn comment `sourceMappingURL` vào file public (xem [giám sát lỗi](#/frontend/senior/frontend-observability)).

**Tốc độ build cho đội ngũ:**
1. **Đo trước**: profile build (tùy chọn profile của công cụ, hoặc plugin đo thời gian loader) để tìm loader/plugin chậm.
2. **Tách type check khỏi transform**: bundler chỉ transform bằng esbuild/SWC, `tsc --noEmit` chạy song song. Monorepo dùng project references và `tsc --build` để build tăng dần.
3. **Cache**: webpack 5 có persistent cache (`cache: { type: 'filesystem' }`). Ở cấp monorepo, Nx và Turborepo cache kết quả cả task theo hash của input, kể cả remote cache dùng chung giữa máy dev và CI.
4. **Chỉ build phần bị ảnh hưởng** (affected) dựa trên graph phụ thuộc giữa các package.
5. **Chuyển sang công cụ native**: babel-loader → swc-loader/esbuild-loader; webpack → Rspack để giữ cấu hình; hoặc chuyển sang Vite.

**Lộ trình chuyển webpack sang Vite** cho app lớn: (1) kiểm kê loader/plugin tùy biến, biến môi trường (`process.env.X` → `import.meta.env.VITE_X`), `require` động, alias, xử lý SVG và worker; (2) dựng cấu hình Vite song song trên cùng codebase, sửa chỗ không tương thích; (3) chuyển **dev server** trước, lợi ích lớn cho developer mà rủi ro thấp, giữ build production bằng webpack một thời gian; (4) so sánh output production (kích thước, Web Vitals, smoke test E2E) rồi mới chuyển build production, giữ đường lùi vài sprint.
:::
:::en
## 12. Optimizing output and build speed at scale

**Output for users:**
- **Analyze, don't guess.** Use `rollup-plugin-visualizer`, `webpack-bundle-analyzer` or `source-map-explorer`. Usual culprits: a date library with every locale, an icon set imported wholesale, the CommonJS build of lodash, unnecessary polyfills, two versions of the same package.
- **Budgets in CI.** `size-limit` or a gzip/brotli size check on the main chunks, failing the PR above a threshold. What isn't measured grows.
- **Targets from real data.** The older the target, the more code is downleveled and polyfilled. Set `browserslist`/`build.target` from your real users' browsers.
- **Moderate chunking.** Too small means many requests and per-file overhead; too large means downloading unused code and losing cache when one part changes. Route-level splitting is the starting point; preload the chunk of the route users are likely to visit next. See [Web performance](#/frontend/middle/web-performance).
- **Hidden source maps** (`hidden`): generate maps to upload to your monitoring tool without adding a `sourceMappingURL` comment to the public files (see [error monitoring](#/frontend/senior/frontend-observability)).

**Build speed for the team:**
1. **Measure first**: profile the build (the tool's profiling option, or a plugin timing loaders) to find slow loaders/plugins.
2. **Separate type checking from transforming**: the bundler only transforms with esbuild/SWC, `tsc --noEmit` runs in parallel. In a monorepo use project references and `tsc --build` for incremental builds.
3. **Caching**: webpack 5 has a persistent cache (`cache: { type: 'filesystem' }`). At monorepo level, Nx and Turborepo cache whole task results keyed by input hashes, including remote caches shared between dev machines and CI.
4. **Build only what's affected**, based on the dependency graph between packages.
5. **Move to native tools**: babel-loader → swc-loader/esbuild-loader; webpack → Rspack to keep the config; or move to Vite.

**Migrating a large app from webpack to Vite**: (1) inventory custom loaders/plugins, environment variables (`process.env.X` → `import.meta.env.VITE_X`), dynamic `require`, aliases, SVG and worker handling; (2) stand up a Vite config alongside on the same codebase and fix incompatibilities; (3) switch the **dev server** first, a big developer win at low risk, keeping webpack for production builds for a while; (4) compare production output (size, Web Vitals, E2E smoke tests) before switching production builds, keeping a way back for a few sprints.
:::

:::vi
## 13. Lỗi hay gặp

- **Nghĩ rằng esbuild/SWC/Vite kiểm tra type**: build xanh nhưng type sai. Phải có `tsc --noEmit` trong CI.
- **Lộ secret qua biến môi trường**: mọi biến có tiền tố `VITE_` (hoặc được `DefinePlugin` thay) bị **thay thẳng thành chuỗi** trong bundle công khai. Không bao giờ đặt API secret ở đó.
- **Khai báo `"sideEffects": false` sai**: file CSS hoặc polyfill import trần biến mất khỏi bản build production, còn dev vẫn chạy bình thường.
- **Barrel file khổng lồ**: kéo theo module có side effect vào mọi bundle, và làm dev server của Vite tải cả thư mục.
- **Cache sai `index.html`** hoặc xóa chunk cũ ngay khi deploy: người dùng đang mở tab gặp lỗi tải chunk.
- **Chỉ test ở dev server** với Vite, không chạy thử bản build.
- **Hai bản React trong bundle** do package bên thứ ba khai báo React là `dependency` thay vì `peerDependency`, hoặc do resolve trong monorepo tìm thấy hai bản: lỗi "Invalid hook call".
:::
:::en
## 13. Common mistakes

- **Assuming esbuild/SWC/Vite type-check**: the build is green but the types are wrong. You need `tsc --noEmit` in CI.
- **Leaking secrets through environment variables**: any `VITE_`-prefixed variable (or anything `DefinePlugin` replaces) is **substituted as a literal string** in the public bundle. Never put API secrets there.
- **A wrong `"sideEffects": false`**: bare-imported CSS or polyfills vanish from the production build while dev keeps working.
- **Huge barrel files**: they drag side-effectful modules into every bundle and make Vite's dev server load whole folders.
- **Caching `index.html` wrongly** or deleting old chunks on deploy: users with an open tab hit chunk load errors.
- **Testing only in the Vite dev server** and never trying the production build.
- **Two Reacts in the bundle** because a third-party package lists React as a `dependency` instead of a `peerDependency`, or because monorepo resolution finds two copies: the "Invalid hook call" error.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Vì sao Vite khởi động dev server nhanh hơn webpack? / Why does Vite's dev server start faster than webpack's?</summary>

:::vi
Vì Vite không bundle source code khi dev. Lúc khởi động nó chỉ pre-bundle dependency trong `node_modules` bằng esbuild (và cache lại). Sau đó nó phục vụ từng file dưới dạng native ES module: trình duyệt tự đi theo các `import`, và chỉ file nào được yêu cầu mới được transform, sau khi viết lại bare import thành URL. Route chưa vào thì không tốn gì. webpack phải dựng toàn bộ module graph và bundle trước khi phục vụ, nên app càng lớn càng chậm. HMR của Vite chỉ đi từ module bị sửa ngược lên ranh giới gần nhất nên tốc độ ổn định. Đổi lại, lần tải đầu của app rất lớn có thể sinh nhiều request, và dev với build là hai pipeline khác nhau, nên phải kiểm tra bản build.
:::
:::en
Because Vite doesn't bundle source code in dev. On startup it only pre-bundles `node_modules` dependencies with esbuild (and caches them). Then it serves each file as a native ES module: the browser follows the `import`s itself, and only requested files are transformed, with bare imports rewritten to URLs. Unvisited routes cost nothing. webpack must build the whole module graph and bundle before serving, so it slows down as the app grows. Vite's HMR only walks from the edited module up to the nearest boundary, so its speed stays stable. The trade-offs: the first load of a very large app can trigger many requests, and dev and build are different pipelines, so you must check the build.
:::

</details>

<details>
<summary>Q2. Tree-shaking hoạt động thế nào và khi nào nó thất bại? / How does tree-shaking work and when does it fail?</summary>

:::vi
Nó gồm hai phần. Một là phân tích `import`/`export` tĩnh của ESM để đánh dấu export nào được dùng, đi từ entry. Hai là phân tích side effect: câu lệnh không dùng chỉ được bỏ khi bundler chứng minh được nó vô hại. Rollup bỏ trực tiếp khi sinh code; webpack đánh dấu export không dùng rồi để minifier xóa code chết. Nó thất bại khi code là CommonJS vì `require` là động; khi module có side effect ở top-level mà package không khai báo `sideEffects`; khi lời gọi hàm top-level không có chú thích `/*#__PURE__*/`; khi truy cập export kiểu động như `icons[name]`; hoặc khi resolve chọn bản build CommonJS của thư viện. Cách kiểm tra là dùng công cụ phân tích bundle.
:::
:::en
It has two parts. First, analyzing static ESM `import`/`export` to mark which exports are used, starting from the entry. Second, side-effect analysis: an unused statement is only dropped if the bundler can prove it harmless. Rollup drops code directly while generating; webpack marks unused exports and lets the minifier delete the dead code. It fails when code is CommonJS, since `require` is dynamic; when a module has top-level side effects and the package doesn't declare `sideEffects`; when top-level calls lack a `/*#__PURE__*/` annotation; when exports are accessed dynamically like `icons[name]`; or when resolution picks the library's CommonJS build. The way to check is a bundle analyzer.
:::

</details>

<details>
<summary>Q3. Bundle chính tăng từ 300KB lên 900KB sau vài tháng. Bạn điều tra và ngăn tái diễn thế nào? / The main bundle grew from 300KB to 900KB over a few months. How do you investigate and prevent a recurrence?</summary>

:::vi
Tôi chạy công cụ phân tích bundle như rollup-plugin-visualizer hoặc source-map-explorer để xem module nào lớn nhất, và so với bản build cũ (checkout commit cũ và build lại nếu cần). Thủ phạm thường là thư viện kèm mọi locale, thư viện icon import cả bộ, bản CommonJS không tree-shake được (có thể do nâng cấp làm đổi trường `exports`), hai phiên bản của một package, barrel file kéo module có side effect, hoặc tính năng nặng không được lazy load. Tôi sửa bằng import đúng bản ESM, lazy load theo route, thay thư viện nhẹ hơn, dedupe dependency. Để không tái diễn, tôi thêm ngân sách kích thước bằng size-limit vào CI, PR nào vượt ngưỡng sẽ fail và hiển thị mức tăng.
:::
:::en
I run a bundle analyzer like rollup-plugin-visualizer or source-map-explorer to see the largest modules, and compare with an older build (checking out an old commit and rebuilding if needed). Usual culprits are a library with all its locales, an icon set imported wholesale, a CommonJS build that can't be tree-shaken (maybe an upgrade changed the `exports` field), two versions of a package, a barrel file dragging in side-effectful modules, or a heavy feature that isn't lazy-loaded. I fix it with proper ESM imports, route-level lazy loading, lighter alternatives and dependency dedup. To prevent recurrence I add a size budget with size-limit in CI, so a PR over the threshold fails and shows the increase.
:::

</details>

<details>
<summary>Q4. Sau mỗi lần deploy, một số người dùng gặp lỗi "Failed to fetch dynamically imported module". Vì sao và xử lý thế nào? / After each deploy some users get "Failed to fetch dynamically imported module". Why, and how do you fix it?</summary>

:::vi
Người dùng đang mở trang với `index.html` và main chunk của phiên bản cũ, trong đó có tên file các async chunk cũ. Khi họ chuyển route, app cố tải chunk lazy theo tên cũ, nhưng deploy mới đã xóa file đó nên trả 404. Cách xử lý: giữ lại chunk của vài phiên bản trước trên CDN thay vì xóa ngay; đảm bảo `index.html` không bị cache lâu; bắt lỗi tải chunk ở router hoặc error boundary và tải lại trang một lần (có cờ trong sessionStorage để tránh vòng reload); có thể thông báo "đã có phiên bản mới" để người dùng chủ động tải lại.
:::
:::en
The user has the page open with the old version's `index.html` and main chunk, which contain the old async chunk file names. When they navigate, the app tries to load a lazy chunk by its old name, but the new deploy deleted that file, so it 404s. Fixes: keep a few previous versions' chunks on the CDN instead of deleting them immediately; make sure `index.html` isn't cached long; catch chunk load errors in the router or an error boundary and reload the page once (with a sessionStorage flag to avoid reload loops); optionally show a "new version available" prompt so users reload themselves.
:::

</details>

<details>
<summary>Q5. Sửa một file nhỏ nhưng hash của gần như mọi chunk đều đổi. Vì sao? / You edit one small file but almost every chunk's hash changes. Why?</summary>

:::vi
Do hash lan truyền. Chunk cha chứa tên file có hash của chunk con để tải nó, nên khi chunk con đổi tên, nội dung chunk cha đổi và hash cha đổi theo, lan dần lên trên. Nguyên nhân khác là id module đánh theo thứ tự: thêm một module làm đổi số của mọi module sau nó. Cách sửa: dùng id module ổn định (webpack 5 mặc định `deterministic` ở production), tách runtime/manifest ra chunk riêng để chỉ chunk nhỏ đó đổi, và tách vendor ổn định ra chunk riêng. Sau đó kiểm chứng bằng cách build hai lần trước và sau một thay đổi nhỏ rồi so sánh tên file.
:::
:::en
Hash cascade. A parent chunk contains the hashed file name of a child chunk in order to load it, so when the child is renamed, the parent's content changes and its hash changes too, propagating upward. Another cause is sequential module ids: adding one module renumbers every module after it. Fixes: stable module ids (webpack 5 defaults to `deterministic` in production), extracting the runtime/manifest into its own chunk so only that small chunk changes, and splitting stable vendor code into its own chunk. Then verify by building before and after a small change and comparing file names.
:::

</details>

<details>
<summary>Q6. esbuild và SWC nhanh như vậy, sao vẫn cần tsc? / esbuild and SWC are so fast, why do we still need tsc?</summary>

:::vi
Vì chúng chỉ xóa type annotation rồi xuất JavaScript, mỗi file xử lý độc lập, không phân tích type trên toàn chương trình. Lỗi type vẫn build thành công. Vì vậy cần chạy `tsc --noEmit` trong CI và trong editor. Do xử lý từng file riêng, cũng nên bật `isolatedModules` để TypeScript cảnh báo những cú pháp mà transformer từng file không xử lý đúng, ví dụ re-export type mà không dùng `export type`, vì transformer không biết tên đó là type hay giá trị.
:::
:::en
Because they only strip type annotations and emit JavaScript, processing each file independently without whole-program type analysis. Type errors still build successfully. So you run `tsc --noEmit` in CI and the editor. Since they work file by file, also enable `isolatedModules` so TypeScript flags syntax a per-file transformer can't handle correctly, such as re-exporting a type without `export type`, because the transformer can't tell whether that name is a type or a value.
:::

</details>

:::vi
## 15. Tóm tắt

- Pipeline: resolve → transform → parse, lặp thành module graph → tree-shake → chunk graph → generate có hash.
- Resolve theo trường `exports` và điều kiện của `package.json`; chọn nhầm bản CommonJS là mất tree-shaking.
- Tree-shaking = đánh dấu export tĩnh + chứng minh không có side effect; `sideEffects` và `/*#__PURE__*/` giúp bundler bớt bảo thủ.
- Runtime: webpack dùng wrapper và `__webpack_require__` có cache; scope hoisting nối module vào một scope nên nhỏ và nhanh hơn.
- Code splitting: mỗi `import()` là một async chunk, phụ thuộc được preload song song; content hash cho phép cache immutable nhưng cần chống hash lan truyền.
- Vite dev: pre-bundle dependency, transform theo yêu cầu, HMR đi ngược tới ranh giới gần nhất; build production là pipeline khác nên phải kiểm tra bản build.
- esbuild/SWC không kiểm tra type; build nhanh ở quy mô lớn nhờ tách type check, cache, affected và công cụ native.
:::
:::en
## 15. Summary

- Pipeline: resolve → transform → parse, looping into a module graph → tree-shake → chunk graph → emit hashed output.
- Resolution follows `package.json` `exports` and conditions; picking the CommonJS build loses tree-shaking.
- Tree-shaking = marking static exports + proving the absence of side effects; `sideEffects` and `/*#__PURE__*/` make bundlers less conservative.
- Runtime: webpack uses wrappers and a cached `__webpack_require__`; scope hoisting concatenates modules into one scope, smaller and faster.
- Code splitting: each `import()` is an async chunk whose dependencies are preloaded in parallel; content hashes enable immutable caching but need guarding against hash cascades.
- Vite dev: pre-bundled deps, on-demand transforms, HMR walks up to the nearest boundary; the production build is a different pipeline, so test the build.
- esbuild/SWC don't type-check; fast builds at scale come from separating type checks, caching, affected builds and native tools.
:::
