---
title_vi: "Viết CSS hiện đại: Sass, CSS Modules, Tailwind, CSS-in-JS"
title_en: "Modern CSS authoring: Sass, CSS Modules, Tailwind, CSS-in-JS"
summary_vi: CSS thuần có một global scope duy nhất, dự án càng lớn càng dễ xung đột và khó xoá code thừa. Bài này mổ xẻ từng công cụ làm gì với CSS của bạn lúc build và lúc chạy (Sass biên dịch, CSS Modules đổi tên class, Tailwind quét mã nguồn, CSS-in-JS chèn style), cách cascade quyết định rule nào thắng, và khi nào chọn cách nào.
summary_en: Plain CSS has one global scope, and the bigger the project the more conflicts and dead code you get. This article takes apart what each tool does to your CSS at build time and run time (Sass compiling, CSS Modules renaming classes, Tailwind scanning source, CSS-in-JS injecting styles), how the cascade decides which rule wins, and when to pick which.
tags: css, sass, tailwind, css-modules, css-in-js, interview
---

:::vi
## 1. Vấn đề của CSS ở quy mô lớn

CSS được thiết kế cho tài liệu, không phải cho ứng dụng hàng trăm component. Khi dự án lớn lên, ta gặp:

- **Global scope:** mọi class nằm chung một không gian tên. Hai người cùng viết `.title` là đè lên nhau, và người viết sau không hề biết.
- **Specificity wars:** để thắng một rule khác, người ta tăng độ cụ thể (`.page .card .title`), rồi `!important`, rồi càng khó sửa (xem [specificity](#/frontend/fresher/css-box-model)).
- **Dead code:** không ai dám xoá CSS vì không biết class đó còn được dùng ở đâu. Một chuỗi `"title"` có thể được ghép động ở bất kỳ file JS nào.
- **Lặp lại:** màu, khoảng cách, breakpoint bị copy khắp nơi; đổi màu thương hiệu phải tìm và thay hàng trăm chỗ.
- **Phụ thuộc thứ tự:** hai rule cùng specificity thì rule xuất hiện sau thắng, nên kết quả phụ thuộc vào file CSS nào được nạp sau. Khi bundler tách code (code splitting), thứ tự nạp có thể đổi theo trang người dùng vào đầu tiên.

Các công cụ dưới đây là những cách khác nhau để giải quyết cùng các vấn đề đó: **đóng gói (scoping)**, **tái sử dụng giá trị (design token)**, và **giữ CSS gần với component**. Điểm mấu chốt để so sánh chúng là hỏi: *công cụ này biến đổi CSS lúc nào (lúc build hay lúc chạy), và biến đổi thế nào?* Các phần sau trả lời câu hỏi đó cho từng công cụ.
:::
:::en
## 1. The problem with CSS at scale

CSS was designed for documents, not apps with hundreds of components. As a project grows you hit:

- **Global scope:** every class shares one namespace. Two people writing `.title` overwrite each other, and the second one never finds out.
- **Specificity wars:** to beat another rule people raise specificity (`.page .card .title`), then `!important`, and it only gets harder to change (see [specificity](#/frontend/fresher/css-box-model)).
- **Dead code:** nobody dares delete CSS because nobody knows where a class is still used. The string `"title"` could be concatenated dynamically in any JS file.
- **Repetition:** colours, spacing and breakpoints copied everywhere; changing the brand colour means finding and replacing hundreds of spots.
- **Order dependence:** with equal specificity the later rule wins, so results depend on which CSS file loads last. When the bundler code-splits, load order can change depending on which page the user opens first.

The tools below are different answers to the same problems: **scoping**, **reusing values (design tokens)**, and **keeping CSS close to the component**. The key question for comparing them: *when does this tool transform my CSS (build time or run time), and how?* The following sections answer that for each tool.
:::

:::vi
## 2. Đường đi của CSS: từ file nguồn đến trình duyệt

Trong một dự án dùng bundler như Vite hay webpack, khi bạn viết `import './Card.module.scss'` trong file JS, chuyện sau xảy ra lúc build:

1. **Bundler gặp câu lệnh import** và nhìn đuôi file để chọn chuỗi xử lý. `.scss` nghĩa là cần chạy Sass trước; `.module.` trong tên nghĩa là cần bật CSS Modules.
2. **Preprocessor (Sass)** biên dịch SCSS thành CSS thuần: thay biến, mở rộng mixin, làm phẳng nesting.
3. **PostCSS** nhận CSS thuần và chạy một chuỗi plugin. PostCSS bản thân chỉ là công cụ parse CSS thành cây cú pháp (AST) rồi cho plugin sửa cây đó. Các plugin phổ biến: Autoprefixer (thêm tiền tố như `-webkit-` theo danh sách trình duyệt cần hỗ trợ), plugin CSS Modules (đổi tên class), và Tailwind (ở nhiều cách cài đặt, Tailwind chạy dưới dạng plugin PostCSS hoặc plugin riêng của bundler).
4. **Bundler biến CSS thành một module JS.** Với CSS Modules, module này export object ánh xạ tên class. Với CSS thường, module chỉ có tác dụng phụ là "nạp CSS này".
5. **Đầu ra khác nhau giữa dev và production:** lúc dev, Vite chèn CSS vào trang bằng thẻ `<style>` qua JS để hỗ trợ hot reload (sửa CSS là thấy ngay, không tải lại trang). Lúc build production, CSS được **trích ra file `.css` riêng**, minify, gắn hash vào tên file để cache lâu dài, và trang tải nó bằng `<link rel="stylesheet">`.

Điều quan trọng rút ra: Sass, CSS Modules và Tailwind đều **kết thúc trước khi trình duyệt nhận được gì**. Trình duyệt chỉ thấy CSS thuần. CSS-in-JS loại runtime thì khác: phần lớn công việc diễn ra **trong trình duyệt**, mỗi khi component render. Sơ đồ dưới đây cho thấy hai nhánh đó.
:::
:::en
## 2. The path of CSS: from source file to browser

In a project using a bundler like Vite or webpack, when you write `import './Card.module.scss'` in a JS file, this happens at build time:

1. **The bundler hits the import** and looks at the file extension to choose a processing chain. `.scss` means Sass runs first; `.module.` in the name means CSS Modules is enabled.
2. **The preprocessor (Sass)** compiles SCSS to plain CSS: substituting variables, expanding mixins, flattening nesting.
3. **PostCSS** takes the plain CSS and runs a chain of plugins. PostCSS itself only parses CSS into a syntax tree (AST) and lets plugins modify it. Common plugins: Autoprefixer (adds prefixes like `-webkit-` based on the browsers you target), the CSS Modules plugin (renames classes), and Tailwind (in many setups Tailwind runs as a PostCSS plugin or as its own bundler plugin).
4. **The bundler turns the CSS into a JS module.** With CSS Modules, that module exports an object mapping class names. With plain CSS, the module's only effect is "load this CSS".
5. **Output differs between dev and production:** in dev, Vite injects CSS into the page as a `<style>` tag via JS to support hot reload (edit CSS, see it instantly, no page reload). In a production build, CSS is **extracted into separate `.css` files**, minified, given a content hash in the filename for long-term caching, and loaded with `<link rel="stylesheet">`.

The key takeaway: Sass, CSS Modules and Tailwind all **finish before the browser receives anything**. The browser only sees plain CSS. Runtime CSS-in-JS is different: most of its work happens **in the browser**, every time a component renders. The diagram below shows those two branches.
:::

```mermaid
flowchart LR
    SRC["Card.module.scss"] --> SASS["Sass compiler: variables, mixins, nesting"]
    SASS --> PC["PostCSS plugins: autoprefixer, CSS Modules, Tailwind"]
    PC --> JSM["JS module: class name map"]
    PC --> OUT["Static .css file (prod) or style tag (dev)"]
    OUT --> BR["Browser: parse CSS, build CSSOM"]
    CIJ["styled-components in JS bundle"] --> RT["Runtime in browser: on render, build CSS string"]
    RT --> INJ["Insert rule into a style tag"]
    INJ --> BR
```

:::vi
## 3. Cascade: trình duyệt chọn rule nào khi có xung đột

Mọi công cụ cuối cùng đều đổ ra CSS, và trình duyệt quyết định rule thắng bằng thuật toán **cascade**. Hiểu nó giúp bạn hiểu vì sao các công cụ được thiết kế như vậy. Với mỗi thuộc tính của mỗi phần tử, trình duyệt so sánh các khai báo khớp theo thứ tự ưu tiên sau, dừng ở tiêu chí đầu tiên phân định được:

1. **Origin và `!important`:** CSS của trình duyệt (user-agent), của người dùng, của tác giả trang. `!important` đảo ngược thứ tự origin.
2. **Inline style** (`style="..."`) thắng mọi selector trong stylesheet (trừ `!important`).
3. **Cascade layer (`@layer`):** với khai báo thường, layer khai báo sau thắng layer khai báo trước, và **CSS không nằm trong layer nào thắng mọi layer**.
4. **Specificity:** đếm (số id, số class/attribute/pseudo-class, số type/pseudo-element). So từ trái sang phải.
5. **Thứ tự xuất hiện:** cùng mọi thứ ở trên thì khai báo xuất hiện sau thắng.

Bây giờ nhìn lại các công cụ: BEM và CSS Modules giữ mọi selector ở mức **một class**, nên bước 4 luôn hòa và chỉ còn bước 5 quyết định. Tailwind cũng mỗi utility một class. `@layer` sinh ra để bạn sắp xếp nhóm CSS (reset, thư viện, component, utility) ở bước 3 mà không phải leo thang specificity ở bước 4. Còn `!important` nhảy lên bước 1, nên khó ai ghi đè được nó nữa: đó là lý do nó bị coi là "phương án cuối".
:::
:::en
## 3. The cascade: how the browser picks a rule when they conflict

Every tool ultimately emits CSS, and the browser decides the winning rule with the **cascade** algorithm. Understanding it explains why the tools are designed the way they are. For each property of each element, the browser compares the matching declarations by these criteria in order, stopping at the first one that decides:

1. **Origin and `!important`:** the browser's (user-agent) CSS, the user's, the page author's. `!important` reverses the origin order.
2. **Inline style** (`style="..."`) beats any selector in a stylesheet (except `!important`).
3. **Cascade layers (`@layer`):** for normal declarations, a later-declared layer beats an earlier one, and **CSS that isn't in any layer beats all layers**.
4. **Specificity:** count (ids, classes/attributes/pseudo-classes, types/pseudo-elements). Compare left to right.
5. **Order of appearance:** if everything above ties, the later declaration wins.

Now look at the tools again: BEM and CSS Modules keep every selector at **one class**, so step 4 always ties and only step 5 decides. Tailwind is also one class per utility. `@layer` exists so you can order groups of CSS (reset, libraries, components, utilities) at step 3 without escalating specificity at step 4. And `!important` jumps to step 1, so hardly anything can override it afterwards: that's why it's considered a last resort.
:::

```mermaid
flowchart TD
    A["Several declarations match the same property"] --> B{"Different origin or important?"}
    B -- "Yes" --> W["Winner decided"]
    B -- "No" --> C{"Inline style involved?"}
    C -- "Yes" --> W
    C -- "No" --> D{"Different cascade layer?"}
    D -- "Yes, unlayered beats layered" --> W
    D -- "No" --> E{"Different specificity?"}
    E -- "Yes" --> W
    E -- "No" --> F["Last one in source order wins"]
    F --> W
```

:::vi
## 4. CSS gốc hiện đại và BEM

Trước khi có công cụ, cách phổ biến là **quy ước đặt tên**. **BEM** (Block, Element, Modifier): `.card`, `.card__title`, `.card--featured`. Mọi selector chỉ là một class, specificity phẳng, tên tự giải thích. Nhược điểm: tên dài và chỉ là quy ước, không có gì ép buộc.

CSS gốc đã mạnh hơn nhiều và thay thế được nhiều lý do từng khiến người ta dùng Sass:

**Custom properties (biến CSS) hoạt động thế nào.** `--color-primary: #2563eb` thực chất là một *thuộc tính* như mọi thuộc tính khác, chỉ là trình duyệt không hiểu nghĩa của nó. Vì là thuộc tính, nó tham gia cascade và **được kế thừa** từ cha xuống con. Khi gặp `color: var(--color-primary)`, trình duyệt làm theo các bước:

1. Tính giá trị của `--color-primary` cho **chính phần tử đó** (qua cascade và kế thừa).
2. Thay `var(...)` bằng chuỗi giá trị đó, ở thời điểm tính *computed value*.
3. Parse kết quả như một giá trị `color`. Nếu không hợp lệ (ví dụ biến chứa `10px`), thuộc tính trở thành "invalid at computed-value time" và hành xử như `unset`, chứ không quay về khai báo trước đó.

Vì bước 1 tính riêng cho từng phần tử, chỉ cần đặt lại biến ở `[data-theme='dark']` là mọi phần tử con tự nhận màu mới. Đây là thứ biến Sass không làm được: biến Sass đã biến mất từ lúc build.

**Các tính năng khác:**
- **Nesting gốc** (`.card { & .title { } }`): đã được các trình duyệt hiện đại hỗ trợ; kiểm tra mức hỗ trợ nếu cần phục vụ trình duyệt cũ.
- **`@layer`**: thứ tự layer được định ra bởi lần đầu tiên mỗi tên layer xuất hiện, nên thường khai báo một dòng `@layer reset, components, utilities;` ở đầu file để chốt thứ tự.
- **Container queries** (`@container`): component đổi giao diện theo kích thước của **khung chứa nó**, không phải màn hình.
- Các hàm như `clamp()`, `min()`, `max()`, selector `:is()`, `:where()` (specificity bằng 0, rất hợp để viết style mặc định dễ ghi đè), `:has()`.
:::
:::en
## 4. Modern native CSS and BEM

Before tooling, the common approach was a **naming convention**. **BEM** (Block, Element, Modifier): `.card`, `.card__title`, `.card--featured`. Every selector is a single class, specificity stays flat, names explain themselves. Downsides: long names, and it's only a convention that nothing enforces.

Native CSS is much more capable now and covers many reasons people used to reach for Sass:

**How custom properties (CSS variables) work.** `--color-primary: #2563eb` is really a *property* like any other, except the browser doesn't know what it means. Because it's a property, it takes part in the cascade and **is inherited** from parent to child. When the browser meets `color: var(--color-primary)`, it:

1. Computes the value of `--color-primary` for **that very element** (via cascade and inheritance).
2. Substitutes that value string for `var(...)` at *computed value* time.
3. Parses the result as a `color` value. If it's invalid (say the variable holds `10px`), the property becomes "invalid at computed-value time" and behaves like `unset`; it does not fall back to an earlier declaration.

Because step 1 runs per element, resetting the variable under `[data-theme='dark']` makes every descendant pick up the new colour automatically. Sass variables can't do that: they vanished at build time.

**Other features:**
- **Native nesting** (`.card { & .title { } }`): supported in modern browsers; check support if you must serve older ones.
- **`@layer`**: layer order is fixed by the first time each layer name appears, so people usually put one line `@layer reset, components, utilities;` at the top to lock the order.
- **Container queries** (`@container`): a component adapts to the size of **its container**, not the viewport.
- Functions like `clamp()`, `min()`, `max()`, and selectors `:is()`, `:where()` (zero specificity, ideal for easy-to-override defaults), `:has()`.
:::

```css
:root {
  --color-primary: #2563eb;
  --radius: 8px;
  --space-2: 0.5rem;
}
[data-theme='dark'] {
  --color-primary: #60a5fa; /* runtime theming: every descendant re-resolves var() */
}

@layer reset, components, utilities; /* order locked here: utilities beat components */

@layer components {
  .card {
    border-radius: var(--radius);
    padding: clamp(1rem, 2vw, 2rem);
    container-type: inline-size;

    & .card__title {
      color: var(--color-primary);
    }
  }
}

@container (min-width: 480px) {
  .card__body {
    display: grid;
    grid-template-columns: 1fr 2fr;
  }
}
```

:::vi
## 5. Sass/SCSS: preprocessor làm gì lúc biên dịch

**Sass** là một **preprocessor**: bạn viết file `.scss`, trình biên dịch (hiện nay là Dart Sass) chuyển thành CSS thuần. Trình duyệt không bao giờ thấy Sass. Khi biên dịch `card.scss` ở ví dụ dưới, trình biên dịch làm tuần tự:

1. **Nạp module qua `@use`.** `@use 'breakpoints' as bp` tìm file `_breakpoints.scss` (dấu `_` đánh dấu đây là *partial*, không tự sinh ra file CSS riêng). Mỗi module chỉ được nạp và chạy **một lần** dù nhiều file cùng `@use` nó, và các thành viên của nó chỉ truy cập được qua namespace `bp.`. Đây là khác biệt lớn với `@import` cũ: `@import` dán thẳng nội dung vào, mọi biến thành global, và import hai lần là CSS bị lặp hai lần. Vì vậy `@import` của Sass đã bị **deprecated**, nên dùng `@use` / `@forward`.
2. **Đánh giá biến và biểu thức.** `$breakpoints` là một map; `map.get($breakpoints, md)` được tính ra `768px` ngay lúc này.
3. **Mở rộng mixin.** `@include bp.up(md)` chép thân mixin vào chỗ gọi, và `@content` được thay bằng khối bạn truyền vào. Mỗi lần `@include` là một bản sao mới trong CSS đầu ra.
4. **Làm phẳng nesting.** `&` là selector cha. `&__title` bên trong `.card` được ghép chuỗi thành `.card__title`. Một khối `@media` lồng bên trong `.card` được đẩy ra ngoài thành `@media (...) { .card { ... } }`.
5. **Xuất CSS.** Biến, mixin, hàm biến mất hoàn toàn.

Bảng ngay sau phần code cho thấy trạng thái sau từng bước với ví dụ đó.

**Mixin hay `@extend`?** Mixin chép khối khai báo vào từng chỗ dùng (CSS dài hơn nhưng dễ đoán). `@extend .btn` thì ngược lại: nó thêm selector hiện tại vào **chỗ rule `.btn` được định nghĩa**, ví dụ `.btn, .btn-primary { ... }`. Nghe gọn, nhưng nó đổi thứ tự xuất hiện của rule và có thể sinh ra chuỗi selector rất dài khi `.btn` xuất hiện trong nhiều selector lồng nhau. Nhiều team cấm `@extend` vì lý do đó.

Sass **không giải quyết global scope**; nó chỉ giúp viết CSS gọn hơn. Vì thế Sass thường đi kèm BEM hoặc CSS Modules (`Button.module.scss`). Ngày nay với biến CSS và nesting gốc, nhiều dự án mới không còn cần Sass, nhưng bạn sẽ gặp nó trong rất nhiều codebase và thư viện UI.
:::
:::en
## 5. Sass/SCSS: what a preprocessor does at compile time

**Sass** is a **preprocessor**: you write `.scss` files and the compiler (today, Dart Sass) turns them into plain CSS. The browser never sees Sass. When compiling `card.scss` in the example below, the compiler goes step by step:

1. **Load modules via `@use`.** `@use 'breakpoints' as bp` finds `_breakpoints.scss` (the `_` marks a *partial*, which doesn't produce its own CSS file). Each module is loaded and executed **once** no matter how many files `@use` it, and its members are only reachable through the `bp.` namespace. That's the big difference from the old `@import`: `@import` pasted the content in, made every variable global, and importing twice duplicated the CSS. That's why Sass's `@import` is **deprecated**; use `@use` / `@forward`.
2. **Evaluate variables and expressions.** `$breakpoints` is a map; `map.get($breakpoints, md)` is computed to `768px` right here.
3. **Expand mixins.** `@include bp.up(md)` copies the mixin body to the call site, and `@content` is replaced by the block you passed in. Every `@include` is a fresh copy in the output CSS.
4. **Flatten nesting.** `&` is the parent selector. `&__title` inside `.card` is string-concatenated into `.card__title`. A `@media` block nested inside `.card` is lifted out as `@media (...) { .card { ... } }`.
5. **Emit CSS.** Variables, mixins and functions disappear entirely.

The table right after the code shows the state after each step for that example.

**Mixin or `@extend`?** A mixin copies the declarations into every call site (longer CSS, but predictable). `@extend .btn` does the opposite: it adds the current selector to **where the `.btn` rule is defined**, e.g. `.btn, .btn-primary { ... }`. It sounds compact, but it changes the order in which rules appear and can produce very long selector lists when `.btn` appears in many nested selectors. Many teams ban `@extend` for that reason.

Sass **doesn't solve global scope**; it only makes CSS more concise. So Sass is usually paired with BEM or CSS Modules (`Button.module.scss`). With native CSS variables and nesting, many new projects no longer need Sass, but you'll meet it in plenty of codebases and UI libraries.
:::

```scss
// _breakpoints.scss
@use 'sass:map';

$breakpoints: (md: 768px, lg: 1024px);

@mixin up($name) {
  @media (min-width: map.get($breakpoints, $name)) {
    @content;
  }
}

// card.scss
@use 'breakpoints' as bp;

.card {
  padding: 1rem;
  &__title { font-size: 1.25rem; }
  &--featured { border: 2px solid gold; }

  @include bp.up(md) {
    padding: 2rem;
  }
}
```

```css
/* Compiled output: no variables, no mixins, nesting flattened */
.card { padding: 1rem; }
.card__title { font-size: 1.25rem; }
.card--featured { border: 2px solid gold; }
@media (min-width: 768px) {
  .card { padding: 2rem; }
}
```

| Bước / Step | Trạng thái / State |
|---|---|
| 1 | `bp.up` và `$breakpoints` khả dụng / `bp.up` and `$breakpoints` available |
| 2 | `map.get(..., md)` → `768px` |
| 3 | `@include bp.up(md)` → `@media (min-width: 768px) { padding: 2rem }` |
| 4 | `&__title` → `.card__title`, `&--featured` → `.card--featured`, `@media` lifted out |
| 5 | 4 rule CSS thuần / 4 plain CSS rules |

:::vi
## 6. CSS Modules: đổi tên class lúc build

**CSS Modules** là file CSS bình thường (đặt tên `*.module.css` theo quy ước của Vite, Next.js...) nhưng mọi class được **đổi tên thành duy nhất lúc build**. Cơ chế bên dưới, với file `Card.module.css`:

1. **Parse file thành AST** (thường qua PostCSS).
2. **Tìm mọi tên class "local".** Mặc định mọi class trong file đều là local. Muốn giữ tên gốc thì bọc trong `:global(...)`.
3. **Sinh tên mới cho từng class** theo một mẫu cấu hình được, thường gồm tên file, tên class gốc và một đoạn hash. Hash tính từ đường dẫn file (và nội dung tùy cấu hình), nên hai file khác nhau có `.title` sẽ ra hai tên khác nhau. Ví dụ `.title` trong `Card.module.css` có thể thành `.Card_title__x7a2b`; định dạng cụ thể tùy công cụ.
4. **Viết lại selector** trong CSS bằng tên mới.
5. **Sinh module JS** export object `{ card: 'Card_card__a1b2c', title: 'Card_title__x7a2b', ... }`.
6. **Component dùng tên qua object**: `className={styles.title}`. Vì chỉ có module này biết tên đã đổi, không file nào khác vô tình dùng được class đó.

Bảng ngay sau phần này tóm tắt phép biến đổi.

Lưu ý: CSS Modules chỉ đổi tên **class** (và `@keyframes`, id tùy cấu hình), không đổi tên selector thẻ. Viết `.card h3 { }` trong module thì `h3` vẫn là global theo nghĩa nó khớp mọi `h3` bên trong, kể cả `h3` của component con. Vì vậy nên style bằng class thay vì selector thẻ.

Tính năng `composes: base from './base.module.css'` không sao chép CSS: nó làm cho giá trị export chứa **cả hai tên class**, ví dụ `'Card_card__a1b2c base_base__9f8e7'`.

- ✅ Giải quyết global scope mà vẫn viết CSS thuần (hoặc SCSS).
- ✅ Không tốn chi phí lúc chạy: kết quả vẫn là file CSS tĩnh.
- ✅ Dễ biết class được dùng ở đâu (tìm `styles.title`), xoá component là xoá luôn CSS của nó.
- ⚠️ Style động theo props phải ghép class hoặc dùng biến CSS qua `style`.
- ⚠️ Muốn sửa style của component con từ bên ngoài thì cần `:global` hoặc truyền `className`.
:::
:::en
## 6. CSS Modules: renaming classes at build time

**CSS Modules** are ordinary CSS files (named `*.module.css` by convention in Vite, Next.js...) but every class is **renamed to something unique at build time**. The mechanism, for a file `Card.module.css`:

1. **Parse the file into an AST** (usually via PostCSS).
2. **Find every "local" class name.** By default every class in the file is local. To keep the original name, wrap it in `:global(...)`.
3. **Generate a new name for each class** from a configurable pattern, usually the file name, the original class name and a hash. The hash comes from the file path (and content, depending on config), so `.title` in two different files yields two different names. For example `.title` in `Card.module.css` might become `.Card_title__x7a2b`; the exact format depends on the tool.
4. **Rewrite the selectors** in the CSS with the new names.
5. **Generate a JS module** exporting `{ card: 'Card_card__a1b2c', title: 'Card_title__x7a2b', ... }`.
6. **Components use names through the object**: `className={styles.title}`. Since only this module knows the generated name, no other file can accidentally use that class.

The table right after this section summarizes the transformation.

Note: CSS Modules only rename **classes** (and `@keyframes`, ids depending on config), not element selectors. Writing `.card h3 { }` in a module still matches every `h3` inside, including a child component's `h3`. So style with classes rather than element selectors.

`composes: base from './base.module.css'` doesn't copy CSS: it makes the exported value contain **both class names**, e.g. `'Card_card__a1b2c base_base__9f8e7'`.

- ✅ Solves global scope while you keep writing plain CSS (or SCSS).
- ✅ No run-time cost: the output is still a static CSS file.
- ✅ Easy to see where a class is used (search for `styles.title`); delete the component and its CSS goes too.
- ⚠️ Prop-driven styles need class toggling or CSS variables via `style`.
- ⚠️ Overriding a child component's styles from outside needs `:global` or a passed-in `className`.
:::

| Nguồn / Source | Sau build / After build |
|---|---|
| `.card { padding: 1rem }` | `.Card_card__a1b2c { padding: 1rem }` |
| `.title { font-weight: 600 }` | `.Card_title__x7a2b { font-weight: 600 }` |
| `:global(.dark) .title { ... }` | `.dark .Card_title__x7a2b { ... }` |
| `import styles from './Card.module.css'` | `styles = { card: 'Card_card__a1b2c', title: 'Card_title__x7a2b' }` |

```jsx
/* Card.module.css
.card { padding: 1rem; border-radius: var(--radius); }
.featured { border: 2px solid gold; }
.title { font-weight: 600; }
*/
import styles from './Card.module.css'
import clsx from 'clsx'

export function Card({ title, featured, accent, children }) {
  return (
    <div
      className={clsx(styles.card, featured && styles.featured)}
      style={{ '--accent': accent }} // dynamic value via a CSS variable, CSS stays static
    >
      <h3 className={styles.title}>{title}</h3>
      {children}
    </div>
  )
}
```

:::vi
## 7. Tailwind CSS: quét mã nguồn và sinh CSS theo yêu cầu

**Tailwind** cung cấp hàng nghìn **utility class** nhỏ, mỗi class làm một việc: `p-4` (padding), `text-lg`, `flex`, `rounded-lg`, `hover:bg-blue-600`, `md:grid-cols-2`. Bạn ghép class trực tiếp trong markup thay vì viết file CSS riêng.

**Tailwind sinh CSS thế nào.** Tailwind không chứa sẵn một file CSS khổng lồ rồi cắt bớt. Từ v3 nó sinh CSS theo yêu cầu, các bước như sau:

1. **Xác định file cần quét.** Ở v3 bạn khai báo trong `content` của `tailwind.config.js`. Ở v4, Tailwind tự dò file nguồn trong dự án (bỏ qua những gì nằm trong `.gitignore`) và cho thêm nguồn bằng `@source` trong CSS.
2. **Trích "ứng viên" (candidate).** Tailwind đọc mỗi file như **văn bản thuần** và tách ra mọi chuỗi trông giống tên class. Nó **không chạy và không hiểu** JavaScript của bạn. `className={active ? 'bg-blue-600' : 'bg-gray-100'}` cho ra hai ứng viên `bg-blue-600` và `bg-gray-100`.
3. **Khớp ứng viên với định nghĩa utility.** `bg-blue-600` được tách thành variant (không có), utility `bg`, giá trị `blue-600`, rồi tra theme ra màu tương ứng. Chuỗi không khớp utility nào (như chữ `const`) bị bỏ qua.
4. **Sinh rule CSS** cho từng ứng viên hợp lệ, áp variant: `hover:` thêm `:hover` vào selector, `md:` bọc trong `@media`.
5. **Sắp xếp và xuất.** Rule được xếp theo thứ tự nội bộ của Tailwind (base, component, utility; utility có variant thường đứng sau utility không variant), **không** theo thứ tự bạn viết trong chuỗi class.

Từ cơ chế này suy ra ngay hai lỗi kinh điển:

- **Class ghép động không được sinh ra.** Với `` `bg-${color}-500` ``, file nguồn chỉ chứa chuỗi `bg-${color}-500`, không có `bg-red-500` nào ở dạng nguyên vẹn, nên bước 2 không tìm được ứng viên. Phải viết đầy đủ tên class, ví dụ map `{ red: 'bg-red-500', blue: 'bg-blue-500' }`.
- **Xung đột khi ghép class.** Truyền `className="p-2"` vào component đã có `p-4`: phần tử có cả hai class, cùng specificity, nên quay về bước 5 của cascade, tức là **rule nào đứng sau trong file CSS** thắng. Thứ tự trong chuỗi `class="p-4 p-2"` không có ý nghĩa gì với trình duyệt. Thư viện `tailwind-merge` giải quyết bằng cách hiểu nhóm utility: thấy `p-4` và `p-2` cùng nhóm padding thì giữ cái sau, xoá cái trước khỏi chuỗi.

Vì sao nhiều người thích Tailwind:
- **Không phải đặt tên** class, không phải nhảy qua lại giữa file.
- **Design system có sẵn:** khoảng cách, màu, cỡ chữ theo một thang thống nhất, cấu hình được.
- **CSS không phình theo dự án:** số utility khác nhau có giới hạn, nên file CSS tăng chậm dù số component tăng nhanh.
- **Xoá component là xoá style**: lần build sau không còn ứng viên đó thì rule biến mất.

Nhược điểm: markup dài (tách component React là cách khuyến nghị; dùng `@apply` hạn chế), phải học bộ tên class. Cấu hình khác nhau giữa các phiên bản lớn (v4 chuyển nhiều cấu hình từ `tailwind.config.js` sang CSS với `@theme`), nên đọc tài liệu đúng phiên bản dự án đang dùng.
:::
:::en
## 7. Tailwind CSS: scanning source and generating CSS on demand

**Tailwind** provides thousands of small **utility classes**, each doing one thing: `p-4` (padding), `text-lg`, `flex`, `rounded-lg`, `hover:bg-blue-600`, `md:grid-cols-2`. You compose classes directly in markup instead of writing a separate CSS file.

**How Tailwind generates CSS.** Tailwind doesn't ship a giant CSS file and trim it. Since v3 it generates CSS on demand, in these steps:

1. **Decide which files to scan.** In v3 you list them in `content` in `tailwind.config.js`. In v4, Tailwind detects source files in the project automatically (skipping what's in `.gitignore`) and lets you add sources with `@source` in CSS.
2. **Extract "candidates".** Tailwind reads each file as **plain text** and pulls out every string that looks like a class name. It does **not run or understand** your JavaScript. `className={active ? 'bg-blue-600' : 'bg-gray-100'}` yields two candidates, `bg-blue-600` and `bg-gray-100`.
3. **Match candidates against utility definitions.** `bg-blue-600` is split into variants (none), utility `bg`, value `blue-600`, and the theme is consulted for the colour. Strings that match no utility (like the word `const`) are ignored.
4. **Generate a CSS rule** for each valid candidate, applying variants: `hover:` adds `:hover` to the selector, `md:` wraps it in `@media`.
5. **Sort and emit.** Rules are ordered by Tailwind's internal order (base, components, utilities; variant utilities generally after plain ones), **not** by the order you wrote them in the class string.

Two classic bugs follow directly from this mechanism:

- **Dynamically built classes aren't generated.** With `` `bg-${color}-500` ``, the source only contains the string `bg-${color}-500`; there's no intact `bg-red-500` anywhere, so step 2 finds no candidate. Write full class names, e.g. a map `{ red: 'bg-red-500', blue: 'bg-blue-500' }`.
- **Conflicts when merging classes.** Pass `className="p-2"` to a component that already has `p-4`: the element has both classes with equal specificity, so we're at cascade step 5, i.e. **whichever rule comes later in the CSS file** wins. The order inside `class="p-4 p-2"` means nothing to the browser. `tailwind-merge` solves this by understanding utility groups: it sees `p-4` and `p-2` are both padding, keeps the later one and removes the earlier one from the string.

Why many people like Tailwind:
- **No class naming**, no jumping between files.
- **A built-in design system:** spacing, colours and font sizes on a consistent, configurable scale.
- **CSS doesn't grow with the project:** the set of distinct utilities is bounded, so the CSS file grows slowly even as components multiply.
- **Delete the component, delete its styles**: once the candidate no longer appears, the next build drops the rule.

Downsides: long markup (extracting React components is the recommended fix; use `@apply` sparingly), a class vocabulary to learn. Configuration differs between major versions (v4 moved much configuration from `tailwind.config.js` into CSS with `@theme`), so read the docs for your project's version.
:::

```mermaid
flowchart LR
    F["Source files: tsx, html"] --> S["Read as plain text"]
    S --> C["Candidates: p-4, bg-blue-600, const, md:flex"]
    C --> M{"Matches a utility?"}
    M -- "No: const" --> X["Ignored"]
    M -- "Yes" --> G["Generate rule, apply variants"]
    G --> O["Sort by Tailwind order, emit CSS"]
    D["bg-dollar-color-500 template string"] -.-> N["No intact class name, nothing generated"]
```

```jsx
import { twMerge } from 'tailwind-merge'

const variants = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700',
  ghost: 'bg-transparent text-gray-800 hover:bg-gray-100',
} // ✅ full class names appear in source, so the scanner finds them

export function Button({ variant = 'primary', className, ...props }) {
  return (
    <button
      className={twMerge(
        'inline-flex items-center rounded-lg px-4 py-2 font-medium focus-visible:outline-2 disabled:opacity-50',
        variants[variant],
        className, // twMerge drops px-4 if the caller passes px-2
      )}
      {...props}
    />
  )
}

// ❌ never generated: the scanner only sees the template, not 'bg-red-500'
// <div className={`bg-${color}-500`} />
```

:::vi
## 8. CSS-in-JS: chuyện gì xảy ra mỗi lần render

**CSS-in-JS** (styled-components, Emotion...) cho phép viết CSS ngay trong file JS, gắn với component, dùng được props và biến JS. Với loại **runtime**, mỗi khi một styled component render, thư viện làm đại khái các bước sau (chi tiết khác nhau giữa thư viện và phiên bản):

1. **Nội suy template với props.** Các hàm `${(p) => ...}` trong template được gọi với props hiện tại, ghép lại thành một chuỗi CSS hoàn chỉnh.
2. **Tính hash** của chuỗi CSS đó (kết hợp với id của component) để ra tên class, ví dụ `sc-a1b2 kXyZ`.
3. **Kiểm tra cache.** Nếu class này đã được chèn trước đó, bỏ qua bước 4.
4. **Chèn rule vào trang.** Thư viện giữ một thẻ `<style>` và thêm rule vào đó, ở production thường qua API CSSOM `insertRule` để nhanh hơn.
5. **Render phần tử DOM** với `className` vừa tính.

Từ đây thấy được chi phí: bước 1–3 chạy **mỗi lần render**, kể cả khi CSS không đổi. Mỗi tổ hợp props mới (ví dụ một giá trị màu do người dùng kéo thanh trượt) sinh ra một class mới và một rule mới, và mỗi lần chèn rule trình duyệt phải tính lại style. Khi SSR, thư viện phải gom mọi rule được dùng trong lúc render ra một chuỗi để nhúng vào HTML, rồi khi hydrate phía client phải khớp lại.

**Vì sao khó dùng với React Server Components:** thư viện runtime dựa vào React context (cho theme) và vào việc chạy JS ở client để chèn style. Server Components không có context và không chạy ở client, nên các thư viện này chỉ dùng được trong Client Component, mất đi lợi ích chính của Server Components.

**Zero-runtime CSS-in-JS** (vanilla-extract, Linaria, Panda CSS...) giữ trải nghiệm viết style bằng TS/JS nhưng chạy bước 1–4 **lúc build**: plugin của bundler thực thi file style, trích ra file CSS tĩnh, và thay lời gọi trong code bằng tên class cố định. Giá trị thật sự động thì truyền qua biến CSS.

- ✅ Scope tự động, style động theo props rất tự nhiên, theming qua context.
- ✅ Xoá component là xoá style.
- ❌ Chi phí lúc chạy (với loại runtime) và khó dùng với Server Components.

Bạn vẫn sẽ gặp styled-components/Emotion trong nhiều dự án đang chạy và trong một số thư viện UI, nên cần đọc hiểu được.
:::
:::en
## 8. CSS-in-JS: what happens on every render

**CSS-in-JS** (styled-components, Emotion...) lets you write CSS inside JS files, tied to components, using props and JS variables. With **runtime** libraries, each time a styled component renders, the library roughly does the following (details vary by library and version):

1. **Interpolate the template with props.** The `${(p) => ...}` functions in the template are called with the current props and joined into a complete CSS string.
2. **Hash** that CSS string (combined with the component id) to get a class name, e.g. `sc-a1b2 kXyZ`.
3. **Check the cache.** If this class was already injected, skip step 4.
4. **Insert the rule into the page.** The library keeps a `<style>` tag and adds the rule to it, in production usually through the CSSOM `insertRule` API for speed.
5. **Render the DOM element** with the computed `className`.

That shows the cost: steps 1–3 run **on every render**, even when the CSS hasn't changed. Every new combination of props (say, a colour value driven by a slider) creates a new class and a new rule, and every insertion makes the browser recalculate styles. With SSR, the library must collect every rule used during the render into a string to embed in the HTML, then match it up again during hydration on the client.

**Why it's awkward with React Server Components:** runtime libraries rely on React context (for themes) and on JS running in the client to inject styles. Server Components have no context and don't run on the client, so these libraries only work inside Client Components, giving up the main benefit of Server Components.

**Zero-runtime CSS-in-JS** (vanilla-extract, Linaria, Panda CSS...) keeps authoring styles in TS/JS but runs steps 1–4 **at build time**: a bundler plugin executes the style files, extracts static CSS, and replaces the calls in your code with fixed class names. Truly dynamic values go through CSS variables.

- ✅ Automatic scoping, natural prop-driven styles, theming via context.
- ✅ Delete the component, delete its styles.
- ❌ Run-time cost (for runtime libraries) and awkward with Server Components.

You'll still see styled-components/Emotion in many running projects and some UI libraries, so you need to be able to read them.
:::

```mermaid
sequenceDiagram
    participant R as React render
    participant L as styled-components runtime
    participant C as Style cache
    participant D as style tag in DOM
    R->>L: render Button with variant primary
    L->>L: interpolate template with props
    L->>L: hash CSS string to class name
    L->>C: is this class injected?
    C-->>L: no
    L->>D: insertRule for the new class
    L-->>R: element with className
    Note over R,D: next render with same props hits the cache, new props add a new rule
```

```jsx
import styled from 'styled-components'

const Button = styled.button`
  padding: 0.5rem 1rem;
  border-radius: 8px;
  background: ${(p) => (p.$variant === 'primary' ? '#2563eb' : 'transparent')};
  color: ${(p) => (p.$variant === 'primary' ? 'white' : 'inherit')};
  &:hover { opacity: 0.9; }
`

// <Button $variant="primary">Save</Button>  ($ prefix: transient prop, not forwarded to the DOM)

// ❌ Defined inside a component: a NEW component type on every render,
// so React unmounts and remounts it (state lost) and styles are regenerated
function Toolbar() {
  const Inner = styled.div`display: flex;`
  return <Inner />
}
```

:::vi
## 9. Chọn cách nào?
:::
:::en
## 9. Which one to choose?
:::

| | Biến đổi lúc / Transforms at | Scope | Chi phí lúc chạy / Runtime cost | Style động / Dynamic styles | Phù hợp / Best for |
|---|---|---|---|---|---|
| CSS + BEM | Không / Never | Quy ước / Convention | Không / None | Biến CSS / CSS variables | Dự án nhỏ, trang tĩnh / Small projects, static sites |
| Sass | Build | Không tự có / None by itself | Không / None | Lúc build / Build time | Codebase sẵn có, thư viện UI / Existing codebases, UI libraries |
| CSS Modules | Build | ✅ Theo file / Per file | Không / None | Ghép class, biến CSS / Class toggling, CSS variables | Team thích CSS thuần, cần scope / Teams who like plain CSS but need scoping |
| Tailwind | Build | ✅ Utility | Không / None | Map class đầy đủ, biến CSS / Full class maps, CSS variables | Dự án mới, cần nhất quán và nhanh / New projects needing speed and consistency |
| CSS-in-JS runtime | Runtime | ✅ Tự động / Automatic | ⚠️ Có / Yes | ✅ Rất tự nhiên / Very natural | App client-side có theme phức tạp / Client-side apps with complex theming |
| CSS-in-JS zero-runtime | Build | ✅ Tự động / Automatic | Không / None | Biến CSS / CSS variables | Team thích TS, cần SSR/RSC / TS-minded teams on SSR/RSC |

:::vi
Không có lựa chọn "đúng" tuyệt đối. Khi phỏng vấn, điều người ta muốn nghe là bạn **hiểu đánh đổi**: biến đổi lúc build hay lúc chạy, scope, hiệu năng, khả năng bảo trì, kinh nghiệm của team, và tương thích với kiến trúc (SSR, Server Components). Dù chọn gì, hãy kết hợp với **design token** (biến CSS cho màu, khoảng cách, bo góc) để giao diện nhất quán và hỗ trợ dark mode dễ dàng. Một quy tắc chung đáng nhớ: **giá trị cố định đi qua class, giá trị động đi qua biến CSS**. Cách này dùng được với mọi công cụ ở trên và giữ CSS tĩnh. Ở quy mô lớn, các token này trở thành nền tảng của một [design system](#/frontend/senior/design-system).
:::
:::en
There's no absolutely "right" choice. In interviews, what people want to hear is that you **understand the trade-offs**: build-time vs run-time transformation, scoping, performance, maintainability, team experience, and fit with the architecture (SSR, Server Components). Whatever you pick, pair it with **design tokens** (CSS variables for colour, spacing, radius) for a consistent UI and easy dark mode. A general rule worth remembering: **fixed values go through classes, dynamic values go through CSS variables**. It works with every tool above and keeps the CSS static. At scale, these tokens become the foundation of a [design system](#/frontend/senior/design-system).
:::

:::vi
## 10. Lỗi hay gặp

- **Ghép tên class Tailwind động** (`` `text-${size}` ``) rồi thắc mắc vì sao không có style. Trình quét chỉ đọc văn bản, không chạy code.
- **Nghĩ thứ tự trong chuỗi class quyết định ai thắng.** Chỉ thứ tự rule trong file CSS (và specificity, layer) có ý nghĩa.
- **Lạm dụng `!important`** hoặc selector lồng sâu để "thắng" CSS khác. Dùng `@layer` để sắp xếp nhóm CSS thay vì leo thang.
- **Nesting Sass quá sâu**, sinh ra selector dài với specificity cao, khó ghi đè. Giữ nesting tối đa khoảng hai cấp.
- **Dùng selector thẻ trong CSS Modules** (`.card h3`), rồi bất ngờ khi nó ảnh hưởng tới component con.
- **Hard-code màu và khoảng cách** khắp nơi thay vì dùng token.
- **Tạo styled component bên trong component khác**: mỗi lần render tạo một kiểu component mới, React unmount rồi mount lại, mất state và tốn hiệu năng.
- **Dùng CSS-in-JS runtime cho dự án dùng React Server Components** mà không tìm hiểu tương thích.
- **Trộn nhiều phương pháp** trong một dự án không có quy ước rõ ràng.
:::
:::en
## 10. Common mistakes

- **Building Tailwind class names dynamically** (`` `text-${size}` ``) and wondering why there's no style. The scanner reads text; it doesn't run code.
- **Thinking the order in the class string decides who wins.** Only the order of rules in the CSS file (plus specificity and layers) matters.
- **Overusing `!important`** or deeply nested selectors to "win" against other CSS. Use `@layer` to order groups of CSS instead of escalating.
- **Over-nesting in Sass**, producing long, high-specificity selectors that are hard to override. Keep nesting to about two levels.
- **Using element selectors in CSS Modules** (`.card h3`), then being surprised it affects child components.
- **Hard-coding colours and spacing** everywhere instead of using tokens.
- **Defining a styled component inside another component**: each render creates a new component type, React unmounts and remounts it, losing state and costing performance.
- **Using runtime CSS-in-JS in a React Server Components project** without checking compatibility.
- **Mixing several approaches** in one project without a clear convention.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. CSS Modules giải quyết vấn đề gì và hoạt động thế nào? / What problem do CSS Modules solve and how do they work?</summary>

:::vi
CSS thuần có một global scope, nên class trùng tên giữa các component sẽ đè nhau. Lúc build, plugin CSS Modules parse file, đổi mỗi class local thành một tên duy nhất có hash dựa trên đường dẫn file, viết lại selector, rồi export một object ánh xạ tên gốc sang tên mới. Component dùng class qua object đó, nên không file nào khác vô tình trùng được. Kết quả vẫn là file CSS tĩnh, không tốn chi phí lúc chạy, và xoá component thì xoá luôn CSS của nó. Lưu ý nó chỉ đổi tên class, selector thẻ vẫn có thể lan xuống component con.
:::
:::en
Plain CSS has one global scope, so same-named classes in different components clash. At build time the CSS Modules plugin parses the file, renames each local class to a unique name with a hash based on the file path, rewrites the selectors, and exports an object mapping original names to new ones. Components use classes through that object, so no other file can collide by accident. The output is still static CSS with no run-time cost, and deleting a component deletes its CSS. Note that it only renames classes; element selectors can still leak into child components.
:::

</details>

<details>
<summary>Q2. Vì sao `bg-${color}-500` không hoạt động trong Tailwind? / Why doesn't `bg-${color}-500` work in Tailwind?</summary>

:::vi
Tailwind sinh CSS bằng cách đọc file nguồn như văn bản thuần và tìm các chuỗi trông giống tên class. Nó không chạy JavaScript, nên không biết `color` sẽ là gì lúc chạy. Trong file chỉ có chuỗi `bg-${color}-500`, không có `bg-red-500` nguyên vẹn nào, nên rule đó không bao giờ được sinh ra. Cách sửa là viết đầy đủ tên class trong code, ví dụ một object map từ tên màu sang class hoàn chỉnh, hoặc dùng biến CSS cho giá trị thật sự động.
:::
:::en
Tailwind generates CSS by reading source files as plain text and looking for strings that look like class names. It doesn't run JavaScript, so it can't know what `color` will be at run time. The file only contains the string `bg-${color}-500`, never an intact `bg-red-500`, so that rule is never generated. The fix is to write full class names in code, e.g. an object mapping colour names to complete classes, or to use a CSS variable for truly dynamic values.
:::

</details>

<details>
<summary>Q3. Biến CSS và biến Sass khác nhau thế nào? / How do CSS variables differ from Sass variables?</summary>

:::vi
Biến Sass được thay thế lúc biên dịch, nên trong CSS cuối cùng chỉ còn giá trị cố định, không đổi được lúc chạy. Biến CSS là một thuộc tính thật trong trình duyệt, tham gia cascade và được kế thừa; `var()` được thay bằng giá trị của biến tại chính phần tử đó lúc tính computed value. Vì vậy chỉ cần đặt lại biến ở một phần tử cha, như `[data-theme='dark']`, là mọi phần tử con đổi theo, và JavaScript cũng đổi được. Dark mode và theming lúc chạy nên dùng biến CSS. Sass vẫn hữu ích cho những việc lúc build như vòng lặp sinh class hay mixin.
:::
:::en
Sass variables are substituted at compile time, so the final CSS only has fixed values that can't change at run time. CSS variables are real properties in the browser, taking part in the cascade and inheritance; `var()` is replaced with the variable's value on that very element at computed-value time. So resetting the variable on a parent, like `[data-theme='dark']`, changes every descendant, and JavaScript can change it too. Dark mode and runtime theming should use CSS variables. Sass is still useful for build-time work like loops that generate classes, or mixins.
:::

</details>

<details>
<summary>Q4. Component có `p-4`, bạn truyền thêm `className="p-2"` nhưng padding không đổi. Vì sao? / A component has `p-4`, you pass `className="p-2"` but the padding doesn't change. Why?</summary>

:::vi
Phần tử giờ có cả hai class. Cả hai đều là một class nên specificity bằng nhau, và cascade quyết định bằng thứ tự xuất hiện trong file CSS, không phải thứ tự trong thuộc tính `class`. Tailwind sắp xếp rule theo thứ tự nội bộ của nó, nên `p-4` có thể đứng sau `p-2` và thắng. Cách sửa phổ biến là dùng `tailwind-merge` khi ghép class: nó hiểu `p-4` và `p-2` cùng nhóm padding nên bỏ cái trước, chỉ giữ cái caller truyền vào.
:::
:::en
The element now has both classes. Both are single classes, so specificity ties and the cascade falls back to order of appearance in the CSS file, not order in the `class` attribute. Tailwind sorts rules by its own internal order, so `p-4` may come after `p-2` and win. The common fix is `tailwind-merge` when combining classes: it knows `p-4` and `p-2` are in the same padding group, so it drops the earlier one and keeps only what the caller passed.
:::

</details>

<details>
<summary>Q5. Vì sao nhiều dự án mới rời bỏ CSS-in-JS runtime? / Why are many new projects moving away from runtime CSS-in-JS?</summary>

:::vi
Thư viện runtime như styled-components hay Emotion, mỗi lần component render, phải nội suy template với props, hash chuỗi CSS, kiểm tra cache và chèn rule mới vào thẻ `<style>`. Việc này tốn thêm JavaScript trong bundle và thời gian xử lý trên client, mỗi lần chèn rule còn bắt trình duyệt tính lại style. Chúng cũng dựa vào context và chạy trên client, nên chỉ dùng được trong Client Component khi làm với React Server Components. Các dự án mới thường chọn giải pháp tạo CSS tĩnh lúc build như CSS Modules, Tailwind, hoặc CSS-in-JS zero-runtime như vanilla-extract.
:::
:::en
On every render, runtime libraries like styled-components or Emotion interpolate the template with props, hash the CSS string, check a cache and insert new rules into a `<style>` tag. That costs extra JavaScript in the bundle and client processing time, and each insertion makes the browser recalculate styles. They also rely on context and run on the client, so with React Server Components they only work inside Client Components. New projects tend to pick build-time static CSS such as CSS Modules, Tailwind, or zero-runtime CSS-in-JS like vanilla-extract.
:::

</details>

<details>
<summary>Q6. Bạn sẽ chọn cách viết CSS nào cho một dự án React mới? / Which CSS approach would you choose for a new React project?</summary>

:::vi
Tôi sẽ cân nhắc kinh nghiệm của team, kiến trúc và yêu cầu thiết kế. Nếu dùng Next.js với Server Components và cần làm nhanh, nhất quán, tôi thường chọn Tailwind kết hợp biến CSS cho token, một bộ component nền và `tailwind-merge`. Nếu team mạnh CSS và thích tách file, CSS Modules cũng rất tốt và không có chi phí lúc chạy. Tôi tránh CSS-in-JS runtime cho dự án dùng Server Components. Quan trọng nhất là thống nhất một cách, có design token ngay từ đầu, và quy tắc giá trị động đi qua biến CSS.
:::
:::en
I'd weigh the team's experience, the architecture and the design requirements. For Next.js with Server Components and a need for speed and consistency, I'd usually pick Tailwind with CSS variables for tokens, a set of base components and `tailwind-merge`. If the team is strong in CSS and prefers separate files, CSS Modules are great too, with no run-time cost. I'd avoid runtime CSS-in-JS with Server Components. What matters most is agreeing on one approach, having design tokens from day one, and routing dynamic values through CSS variables.
:::

</details>

:::vi
## 12. Tóm tắt

- Vấn đề cốt lõi của CSS lớn: global scope, specificity, CSS chết, lặp giá trị, phụ thuộc thứ tự nạp.
- Cascade quyết định rule thắng theo thứ tự: origin/`!important`, inline, layer, specificity, thứ tự xuất hiện. Các công cụ đều cố giữ specificity phẳng.
- Biến CSS là thuộc tính thật, được kế thừa, `var()` thay thế ở từng phần tử lúc chạy; biến Sass biến mất lúc build.
- Sass biên dịch: nạp module `@use` một lần, tính biến, chép mixin, làm phẳng nesting. Không tự giải quyết scope.
- CSS Modules đổi tên class thành tên có hash lúc build và export object ánh xạ; không tốn chi phí lúc chạy.
- Tailwind quét file như văn bản để tìm ứng viên rồi sinh rule; class ghép động không được sinh; dùng `tailwind-merge` khi ghép.
- CSS-in-JS runtime làm việc mỗi lần render và khó dùng với Server Components; bản zero-runtime chuyển việc đó về lúc build.
:::
:::en
## 12. Summary

- The core problems of CSS at scale: global scope, specificity, dead CSS, repeated values, load-order dependence.
- The cascade picks the winner by: origin/`!important`, inline, layers, specificity, order of appearance. Every tool tries to keep specificity flat.
- CSS variables are real, inherited properties; `var()` is substituted per element at run time. Sass variables vanish at build time.
- Sass compiles by loading `@use` modules once, evaluating variables, copying mixins and flattening nesting. It doesn't solve scoping.
- CSS Modules rename classes to hashed names at build time and export a mapping object; no run-time cost.
- Tailwind scans files as text for candidates and generates rules; dynamically built classes aren't generated; use `tailwind-merge` when combining.
- Runtime CSS-in-JS works on every render and is awkward with Server Components; zero-runtime variants move that work to build time.
:::
