---
title_vi: Xây dựng design system
title_en: Building a design system
summary_vi: "Design system không chỉ là thư viện component: đó là design token, component có API tốt, accessibility mặc định, tài liệu, quy trình version và một mô hình vận hành để nhiều team thực sự dùng nó. Bài này đi từng bước qua pipeline token (từ JSON tới CSS variable và cách trình duyệt resolve chúng khi đổi theme), các tầng của component API, cơ chế compound component và asChild, accessibility bàn phím, cách phát hành breaking change và vận hành ở quy mô công ty."
summary_en: "A design system isn't just a component library: it's design tokens, well-designed component APIs, accessibility by default, documentation, versioning and an operating model that gets many teams to actually use it. This walks step by step through the token pipeline (from JSON to CSS variables and how the browser resolves them when the theme changes), the layers of a component API, how compound components and asChild work, keyboard accessibility, shipping breaking changes and running it at company scale."
tags: design-system, components, accessibility, css, senior, interview
---

:::vi
## 1. Vấn đề: vì sao công ty cần design system?

Không có design system, mỗi team tự làm button, modal, date picker. Sau một năm, sản phẩm có 7 màu xanh "primary" hơi khác nhau, 4 loại modal với cách đóng khác nhau, và chỉ một nửa trong số đó dùng được bằng bàn phím. Hậu quả:

- **Trải nghiệm không nhất quán**: người dùng cảm thấy sản phẩm chắp vá.
- **Lãng phí**: cùng một component được viết lại nhiều lần, mỗi lần lại sửa cùng một bug.
- **Accessibility kém**: làm đúng combobox hay dialog rất khó; mỗi team tự làm thì hầu hết sai.
- **Đổi thương hiệu là thảm họa**: đổi màu chủ đạo nghĩa là tìm và sửa hàng nghìn giá trị hard-code.

**Design system** là một **sản phẩm nội bộ** gồm: nguyên tắc thiết kế, **design token**, **thư viện component** (cả trong Figma lẫn trong code), **pattern** (cách ghép component cho các tình huống phổ biến), **tài liệu**, và **quy trình** đóng góp, phát hành. Ở cấp Senior, câu hỏi không phải "làm button thế nào" mà là "thiết kế API, kiến trúc token và mô hình vận hành để hàng chục team dùng được trong nhiều năm". Góc nhìn thiết kế xem [Design system từ góc nhìn designer](#/design/middle/design-systems-ux).
:::
:::en
## 1. The problem: why does a company need a design system?

Without one, every team builds its own button, modal and date picker. A year later the product has 7 slightly different "primary" blues, 4 modals that close in different ways, and only half of them work with a keyboard. The consequences:

- **Inconsistent experience**: the product feels stitched together.
- **Waste**: the same component is rewritten many times, and the same bug is fixed each time.
- **Poor accessibility**: building a correct combobox or dialog is hard; when every team does it themselves, most get it wrong.
- **Rebranding is a disaster**: changing the primary color means finding and fixing thousands of hard-coded values.

A **design system** is an **internal product** made of design principles, **design tokens**, a **component library** (in Figma and in code), **patterns** (how to combine components for common situations), **documentation** and a **process** for contributing and releasing. At senior level the question isn't "how do I build a button" but "how do I design the APIs, token architecture and operating model so dozens of teams can use it for years". For the design perspective see [Design systems from a designer's view](#/design/middle/design-systems-ux).
:::

:::vi
## 2. Design token: kiến trúc ba tầng

**Design token** là các quyết định thiết kế được đặt tên và lưu dưới dạng dữ liệu (màu, khoảng cách, cỡ chữ, bo góc, đổ bóng, thời gian animation), để designer và code dùng chung một nguồn sự thật.

Kiến trúc token phổ biến có ba tầng:

1. **Primitive (global/reference) token**: bảng giá trị thô. `blue-500 = #2563eb`, `space-4 = 16px`. Không mang ý nghĩa sử dụng, chỉ trả lời "chúng ta có những màu nào".
2. **Semantic (alias) token**: ý nghĩa sử dụng, trỏ tới primitive. `color-action-primary → blue-500`, `color-text-danger → red-600`. Trả lời "màu này dùng để làm gì". **Component chỉ nên dùng tầng này.**
3. **Component token** (tùy chọn): `button-primary-bg → color-action-primary`. Hữu ích khi một component cần tùy biến riêng (ví dụ một brand muốn button bo tròn hơn card), nhưng số lượng dễ bùng nổ, nên chỉ thêm khi có nhu cầu thật.

**Vì sao tầng semantic là mấu chốt?** Vì nó là lớp gián tiếp tách "ý định" khỏi "giá trị". Dark mode, đổi thương hiệu, white-label (một sản phẩm bán cho nhiều khách hàng với màu riêng) đều chỉ là **thay bảng ánh xạ semantic → primitive**. Component không đổi một dòng nào. Ngược lại, nếu component dùng thẳng `blue-500`, dark mode buộc phải sửa từng component.

Bảng dưới cho thấy cùng một semantic token được resolve khác nhau theo theme:

| Semantic token | Light | Dark | Brand B (light) |
|---|---|---|---|
| `color-action-primary` | `blue-500` → `#2563eb` | `blue-300` → `#93c5fd` | `green-600` → `#16a34a` |
| `color-text-default` | `gray-900` → `#111827` | `gray-50` → `#f9fafb` | `gray-900` → `#111827` |
| `color-surface-default` | `gray-50` → `#f9fafb` | `gray-900` → `#111827` | `white` → `#ffffff` |
:::
:::en
## 2. Design tokens: a three-tier architecture

**Design tokens** are named design decisions stored as data (colors, spacing, font sizes, radii, shadows, animation durations), so designers and code share one source of truth.

A common token architecture has three tiers:

1. **Primitive (global/reference) tokens**: the raw palette. `blue-500 = #2563eb`, `space-4 = 16px`. No usage meaning; they only answer "which colors do we have".
2. **Semantic (alias) tokens**: usage meaning, pointing at primitives. `color-action-primary → blue-500`, `color-text-danger → red-600`. They answer "what is this color for". **Components should only use this tier.**
3. **Component tokens** (optional): `button-primary-bg → color-action-primary`. Useful when a component needs its own customization (e.g. one brand wants rounder buttons than cards), but the count can explode, so add them only for real needs.

**Why is the semantic tier the key?** Because it's the indirection layer separating "intent" from "value". Dark mode, rebranding and white-labeling (one product sold to many customers in their own colors) all become **swapping the semantic → primitive mapping**. Components don't change a single line. If components used `blue-500` directly, dark mode would mean editing every component.

The table below shows the same semantic token resolving differently per theme:

| Semantic token | Light | Dark | Brand B (light) |
|---|---|---|---|
| `color-action-primary` | `blue-500` → `#2563eb` | `blue-300` → `#93c5fd` | `green-600` → `#16a34a` |
| `color-text-default` | `gray-900` → `#111827` | `gray-50` → `#f9fafb` | `gray-900` → `#111827` |
| `color-surface-default` | `gray-50` → `#f9fafb` | `gray-900` → `#111827` | `white` → `#ffffff` |
:::

:::vi
## 3. Pipeline token: từ Figma tới CSS, iOS, Android

Token chỉ có giá trị nếu có một **pipeline tự động** đưa một nguồn duy nhất tới mọi nền tảng. Các bước của một pipeline điển hình:

1. **Nguồn**: designer định nghĩa biến trong Figma (Figma Variables), hoặc team chỉnh trực tiếp file JSON trong repo. Nhóm W3C Design Tokens Community Group đã đưa ra một định dạng chung cho file token (mỗi token có `$value`, `$type`, alias viết dạng `{color.blue.500}`), giúp các công cụ trao đổi được với nhau.
2. **Đồng bộ vào repo**: plugin hoặc script xuất biến Figma thành JSON và mở pull request. Token đi qua code review như code: đổi `color-action-primary` là một quyết định có ảnh hưởng toàn công ty.
3. **Validate**: CI kiểm tra alias không trỏ vào token không tồn tại, không có vòng lặp alias, và **cặp màu chữ/nền đạt tỷ lệ tương phản WCAG** cho mọi theme. Phát hiện ở đây rẻ hơn nhiều so với phát hiện trên production.
4. **Transform**: công cụ như **Style Dictionary** đọc JSON, resolve alias theo từng theme, đổi đơn vị theo nền tảng (px → rem cho web, dp cho Android, pt cho iOS), đổi tên theo quy ước (`color.action.primary` → `--color-action-primary`, `colorActionPrimary`).
5. **Format**: sinh file đầu ra cho từng nền tảng: CSS custom properties, file TypeScript có type (để autocomplete và bắt lỗi gõ sai tên token), file Swift/Kotlin hoặc XML.
6. **Phát hành**: đóng gói thành package có version (ví dụ `@acme/tokens`), để thư viện component và app native cùng phụ thuộc vào một phiên bản token.

Điểm quan trọng: trong pipeline này, **semantic token được giữ thành biến CSS trỏ tới biến primitive** (`--color-action-primary: var(--blue-500)`), thay vì resolve thẳng ra mã màu. Nhờ vậy theme có thể đổi lúc chạy, như mục 4 giải thích.
:::
:::en
## 3. The token pipeline: from Figma to CSS, iOS and Android

Tokens only pay off with an **automated pipeline** carrying one source to every platform. The steps of a typical pipeline:

1. **Source**: designers define variables in Figma (Figma Variables), or the team edits JSON files in the repo directly. The W3C Design Tokens Community Group has published a common token file format (each token has `$value` and `$type`, aliases written like `{color.blue.500}`), so tools can interoperate.
2. **Sync into the repo**: a plugin or script exports Figma variables to JSON and opens a pull request. Tokens go through code review like code: changing `color-action-primary` is a decision with company-wide impact.
3. **Validate**: CI checks that aliases don't point at missing tokens, that there are no alias cycles, and that **text/background color pairs meet WCAG contrast ratios** in every theme. Catching it here is far cheaper than in production.
4. **Transform**: a tool like **Style Dictionary** reads the JSON, resolves aliases per theme, converts units per platform (px → rem for web, dp for Android, pt for iOS), and renames by convention (`color.action.primary` → `--color-action-primary`, `colorActionPrimary`).
5. **Format**: generate output per platform: CSS custom properties, a typed TypeScript file (for autocomplete and catching misspelled token names), Swift/Kotlin or XML files.
6. **Publish**: package it with a version (e.g. `@acme/tokens`) so the component library and native apps depend on the same token release.

The important point: in this pipeline **semantic tokens stay CSS variables pointing at primitive variables** (`--color-action-primary: var(--blue-500)`) instead of being resolved to hex codes. That's what allows run-time theme switching, as section 4 explains.
:::

```mermaid
flowchart LR
    FG["Figma Variables"] --> EX["Export plugin: JSON"]
    JS["tokens/*.json in repo"] --> V
    EX --> PR["Pull request + review"]
    PR --> V["CI validate: aliases, cycles, WCAG contrast"]
    V --> SD["Style Dictionary: resolve per theme, convert units, rename"]
    SD --> CSS["CSS custom properties"]
    SD --> TS["Typed TS constants"]
    SD --> IOS["Swift / iOS"]
    SD --> AND["Kotlin or XML / Android"]
    CSS --> PKG["@acme/tokens package (versioned)"]
    TS --> PKG
```

```json
{
  "color": {
    "blue": { "500": { "$type": "color", "$value": "#2563eb" }, "300": { "$type": "color", "$value": "#93c5fd" } },
    "action": { "primary": { "$type": "color", "$value": "{color.blue.500}" } }
  },
  "space": { "4": { "$type": "dimension", "$value": "16px" } }
}
```

:::vi
## 4. Trình duyệt resolve token lúc chạy thế nào khi đổi theme

Đầu ra CSS của pipeline trông như đoạn code dưới đây. Để hiểu vì sao đổi theme chỉ cần đổi một thuộc tính trên `<html>`, cần biết CSS custom property được tính thế nào:

1. Custom property (`--color-action-primary`) là một thuộc tính CSS bình thường, **được kế thừa** (inherit) từ phần tử cha xuống con, và tuân theo cascade như mọi thuộc tính khác.
2. Trình duyệt lưu giá trị của nó như một chuỗi token; `var(--x)` chỉ được thay thế khi tính **computed value** của phần tử dùng nó.
3. Khi `<html data-theme="dark">` được đặt, selector `[data-theme='dark']` khớp, nên trên phần tử gốc `--color-action-primary` có giá trị mới là `var(--blue-300)`.
4. Mọi phần tử con kế thừa giá trị mới. `.ds-button--primary { background: var(--color-action-primary) }` được tính lại thành `#93c5fd`.
5. Trình duyệt chạy lại bước tính style cho cây bị ảnh hưởng rồi vẽ lại. Không cần tải CSS mới, không cần JS render lại component.

Theo dõi một nút primary khi đổi theme:

| Bước | `data-theme` trên `<html>` | `--color-action-primary` (kế thừa) | `background` của nút |
|---|---|---|---|
| 1 | không có | `var(--blue-500)` | `#2563eb` |
| 2 | JS đặt `dark` | `var(--blue-300)` | `#93c5fd` |
| 3 | một `<section data-theme="light">` lồng trong trang | trong section: `var(--blue-500)` | nút trong section: `#2563eb` |

Bước 3 cho thấy một lợi ích của kế thừa: **theme có thể lồng nhau theo vùng** (ví dụ một banner sáng trong trang tối) mà không cần thêm cơ chế nào. Đây là lý do CSS custom properties thắng các cách dựng theme lúc build (Sass variable bị thay bằng giá trị cố định khi biên dịch, không đổi được lúc chạy) hay CSS-in-JS phải render lại cây component khi theme đổi.

Hai chi tiết thực tế: tránh "nháy theme sai" ở lần tải đầu bằng cách đặt `data-theme` trong một script nhỏ chạy trước khi trang vẽ (đọc lựa chọn đã lưu hoặc `prefers-color-scheme`); và dùng `@property` nếu cần animation mượt giữa hai giá trị màu, vì custom property không đăng ký kiểu thì không nội suy được.
:::
:::en
## 4. How the browser resolves tokens at run time when the theme changes

The pipeline's CSS output looks like the code below. To understand why switching themes only takes changing one attribute on `<html>`, you need to know how CSS custom properties are computed:

1. A custom property (`--color-action-primary`) is an ordinary CSS property that **inherits** from parent to child and follows the cascade like any other property.
2. The browser stores its value as a token string; `var(--x)` is only substituted when computing the **computed value** of the element that uses it.
3. When `<html data-theme="dark">` is set, the `[data-theme='dark']` selector matches, so on the root element `--color-action-primary` gets the new value `var(--blue-300)`.
4. Every descendant inherits the new value. `.ds-button--primary { background: var(--color-action-primary) }` recomputes to `#93c5fd`.
5. The browser reruns style calculation for the affected tree and repaints. No new CSS to download, no JS re-rendering components.

Tracking a primary button through a theme switch:

| Step | `data-theme` on `<html>` | `--color-action-primary` (inherited) | Button `background` |
|---|---|---|---|
| 1 | none | `var(--blue-500)` | `#2563eb` |
| 2 | JS sets `dark` | `var(--blue-300)` | `#93c5fd` |
| 3 | a nested `<section data-theme="light">` | inside the section: `var(--blue-500)` | button in section: `#2563eb` |

Step 3 shows a benefit of inheritance: **themes can nest by region** (e.g. a light banner on a dark page) with no extra mechanism. That's why CSS custom properties beat build-time theming (Sass variables are replaced by fixed values at compile time and can't change at run time) and CSS-in-JS approaches that must re-render the component tree when the theme changes.

Two practical details: avoid a "wrong theme flash" on first load by setting `data-theme` in a tiny script that runs before the page paints (reading the saved choice or `prefers-color-scheme`); and use `@property` if you need smooth animation between two color values, since unregistered custom properties can't be interpolated.
:::

```css
/* Generated from tokens: primitives, then semantic aliases per theme */
:root {
  --blue-500: #2563eb;
  --blue-300: #93c5fd;
  --gray-900: #111827;
  --gray-50: #f9fafb;

  --color-action-primary: var(--blue-500);
  --color-text-default: var(--gray-900);
  --color-surface-default: var(--gray-50);
  --space-2: 8px;
  --space-4: 16px;
  --radius-md: 6px;
}

[data-theme='dark'] {
  /* Only the mapping changes; components are untouched */
  --color-action-primary: var(--blue-300);
  --color-text-default: var(--gray-50);
  --color-surface-default: var(--gray-900);
}

.ds-button--primary {
  background: var(--color-action-primary); /* semantic token only, never a raw hex */
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-md);
}
```

:::vi
## 5. Các tầng của component API

Một design system trưởng thành không phải một tầng component phẳng, mà là các tầng chồng lên nhau, mỗi tầng chỉ phụ thuộc tầng dưới. Sơ đồ dưới mô tả các tầng điển hình:

1. **Token**: giá trị thiết kế (mục 2–4).
2. **Layout primitive**: `Box`, `Stack`, `Inline`, `Grid`, `Text`. Chỉ nhận giá trị từ thang token (`gap="4"`, không nhận `gap="13px"`), để khoảng cách luôn nhất quán.
3. **Hành vi headless**: logic focus, bàn phím, ARIA, state, không có style. Có thể tự viết hoặc dùng thư viện như React Aria, Radix Primitives, Headless UI.
4. **Component có style**: `Button`, `Tabs`, `Dialog`, `Select`. Ghép tầng 3 với token, đây là API công khai chính.
5. **Pattern/recipe**: các tổ hợp thường gặp như form đăng nhập, bảng có phân trang, empty state. Thường là tài liệu và ví dụ hơn là component cứng.
6. **Sản phẩm**: code của các team, chỉ dùng tầng 4–5 (và tầng 2 cho layout).

Lợi ích của việc phân tầng: mỗi tầng thay đổi với tốc độ khác nhau. Token đổi theo thương hiệu; hành vi headless gần như không đổi; component có style đổi theo thiết kế. Tách tầng cho phép thay thư viện headless bên dưới mà API công khai giữ nguyên, hoặc đổi giao diện mà không chạm vào logic bàn phím.
:::
:::en
## 5. The layers of a component API

A mature design system isn't one flat layer of components but layers stacked on each other, each depending only on the one below. The diagram below shows typical layers:

1. **Tokens**: design values (sections 2–4).
2. **Layout primitives**: `Box`, `Stack`, `Inline`, `Grid`, `Text`. They only accept values from the token scale (`gap="4"`, not `gap="13px"`), so spacing stays consistent.
3. **Headless behavior**: focus, keyboard, ARIA and state logic, with no styles. Written in-house or taken from libraries like React Aria, Radix Primitives or Headless UI.
4. **Styled components**: `Button`, `Tabs`, `Dialog`, `Select`. Layer 3 combined with tokens; this is the main public API.
5. **Patterns/recipes**: common combinations like a login form, a paginated table, an empty state. Usually documentation and examples rather than rigid components.
6. **Product**: teams' code, using only layers 4–5 (and layer 2 for layout).

The benefit of layering: each layer changes at a different pace. Tokens change with the brand; headless behavior barely changes; styled components change with design. Separate layers let you swap the underlying headless library while the public API stays, or restyle without touching keyboard logic.
:::

```mermaid
flowchart BT
    T["Tokens: color, space, radius, motion"] --> L["Layout primitives: Box, Stack, Text"]
    T --> S["Styled components: Button, Tabs, Dialog"]
    H["Headless behavior: focus, keyboard, ARIA, state"] --> S
    L --> S
    S --> P["Patterns and recipes: forms, tables, empty states"]
    S --> APP["Product code"]
    P --> APP
    L --> APP
```

:::vi
## 6. Nguyên tắc thiết kế API component

Component của design system được dùng ở hàng trăm chỗ, nên **API là hợp đồng khó đổi nhất**. Nguyên tắc:

**Ràng buộc có chủ đích.** `variant="primary" | "secondary" | "danger"` và `size="sm" | "md" | "lg"` thay vì cho truyền màu và padding tùy ý. Design system có giá trị chính vì nó **giới hạn lựa chọn**.

**Composition thay vì cấu hình.** Một `Card` nhận 25 prop (`title`, `subtitle`, `headerIcon`, `footerActions`...) sẽ không bao giờ đủ, và mỗi prop mới là một nhánh `if` phải duy trì mãi. Dùng **compound component**: `<Tabs><Tabs.List><Tabs.Trigger/></Tabs.List><Tabs.Panel/></Tabs>`, hoặc slot qua `children`. Người dùng tự ghép, design system lo style và hành vi.

**Escape hatch có kiểm soát.** Cho `className`, hoặc `asChild`/polymorphic `as` để render thành thẻ khác (ví dụ Button render thành `<a>` của router). Không có lối thoát, team sẽ fork component.

**Mở rộng thuộc tính HTML gốc.** `ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>`, chuyển tiếp `ref`, để `onClick`, `aria-*`, `data-testid` hoạt động như thẻ gốc.

**Controlled và uncontrolled.** Component có state (Tabs, Select, Dialog) nên hỗ trợ cả hai: `value` + `onValueChange`, hoặc `defaultValue`. Bên trong, component kiểm tra `value !== undefined` để quyết định dùng state ngoài hay state nội bộ.

**Default an toàn.** `type="button"` thay vì mặc định `submit` của HTML, để một nút trong form không vô tình submit.
:::
:::en
## 6. Principles of component API design

Design-system components are used in hundreds of places, so **the API is the hardest contract to change**. Principles:

**Intentional constraints.** `variant="primary" | "secondary" | "danger"` and `size="sm" | "md" | "lg"` instead of arbitrary colors and padding. A design system's value comes precisely from **limiting choices**.

**Composition over configuration.** A `Card` with 25 props (`title`, `subtitle`, `headerIcon`, `footerActions`…) will never be enough, and every new prop is an `if` branch to maintain forever. Use **compound components**: `<Tabs><Tabs.List><Tabs.Trigger/></Tabs.List><Tabs.Panel/></Tabs>`, or slots via `children`. Consumers compose; the design system handles style and behavior.

**Controlled escape hatches.** Accept `className`, or `asChild`/a polymorphic `as`, to render as another element (e.g. a Button rendered as the router's `<a>`). Without an escape hatch, teams will fork the component.

**Extend native HTML attributes.** `ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>` and forward `ref`, so `onClick`, `aria-*` and `data-testid` work as on the native element.

**Controlled and uncontrolled.** Stateful components (Tabs, Select, Dialog) should support both: `value` + `onValueChange`, or `defaultValue`. Internally the component checks `value !== undefined` to decide between external and internal state.

**Safe defaults.** `type="button"` instead of HTML's default `submit`, so a button inside a form doesn't submit by accident.
:::

```tsx
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { clsx } from 'clsx'

type Variant = 'primary' | 'secondary' | 'danger'
type Size = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  iconStart?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, iconStart, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type} // safe default: never submit a form by accident
      className={clsx('ds-button', `ds-button--${variant}`, `ds-button--${size}`, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner aria-hidden /> : iconStart}
      <span>{children}</span>
    </button>
  )
})
```

:::vi
## 7. Compound component và `asChild` hoạt động bên dưới thế nào

**Compound component** chia một component thành nhiều phần mà người dùng ghép tự do, nhưng các phần vẫn chia sẻ state. Cơ chế với `Tabs`:

1. `<Tabs>` (root) giữ state `selectedValue` (controlled hoặc uncontrolled) và tạo một **React context** chứa `selectedValue`, hàm `select`, và một id gốc (từ `useId`) để sinh id liên kết ARIA.
2. Mỗi `<Tabs.Trigger value="a">` đọc context: tự đặt `role="tab"`, `aria-selected={selectedValue === 'a'}`, `id` và `aria-controls` trỏ tới panel tương ứng, `onClick={() => select('a')}`.
3. Mỗi `<Tabs.Panel value="a">` đọc context: `role="tabpanel"`, `aria-labelledby` trỏ ngược về trigger, và chỉ hiển thị khi được chọn.
4. Vì giao tiếp qua context chứ không qua vị trí trong cây, người dùng có thể bọc trigger trong `div` của họ, thêm badge, đổi thứ tự, mà liên kết ARIA vẫn đúng.

**`asChild` (pattern Slot)** giải quyết bài toán "Button phải render thành `<a>` của router mà vẫn giữ style và hành vi". Thay vì render thẻ của mình, component nhận đúng một phần tử con và **gộp props của nó vào phần tử con đó**:

1. Component tính ra các props của mình (`className`, `onClick`, `aria-*`, `ref`).
2. Nó lấy phần tử con duy nhất (ví dụ `<Link href="/x">`) và dùng `cloneElement` để tạo bản sao với props đã gộp.
3. Quy tắc gộp: `className` được nối; event handler được **xâu chuỗi** (cả hai đều được gọi; thứ tự cụ thể tùy thư viện); `style` được trộn; `ref` được gộp để cả hai bên đều nhận DOM node.
4. Kết quả trong DOM chỉ có một thẻ `<a>` mang style của Button, không có `<button>` lồng `<a>` (vốn là HTML không hợp lệ).

Đánh đổi: polymorphic `as="a"` dễ dùng hơn nhưng khó gõ kiểu chính xác trong TypeScript (props phải đổi theo thẻ); `asChild` rõ ràng hơn về ai render cái gì nhưng yêu cầu con là một phần tử nhận và chuyển tiếp props, ref.
:::
:::en
## 7. How compound components and `asChild` work underneath

A **compound component** splits a component into parts that consumers compose freely while the parts still share state. The mechanism for `Tabs`:

1. `<Tabs>` (the root) holds `selectedValue` state (controlled or uncontrolled) and creates a **React context** containing `selectedValue`, a `select` function, and a base id (from `useId`) for generating linked ARIA ids.
2. Each `<Tabs.Trigger value="a">` reads the context: it sets `role="tab"`, `aria-selected={selectedValue === 'a'}`, an `id` and `aria-controls` pointing at its panel, and `onClick={() => select('a')}`.
3. Each `<Tabs.Panel value="a">` reads the context: `role="tabpanel"`, `aria-labelledby` pointing back at its trigger, and it only shows when selected.
4. Because the parts communicate through context rather than tree position, consumers can wrap triggers in their own `div`s, add badges, or reorder them, and the ARIA links stay correct.

**`asChild` (the Slot pattern)** solves "a Button must render as the router's `<a>` but keep its style and behavior". Instead of rendering its own element, the component takes exactly one child element and **merges its props into that child**:

1. The component computes its own props (`className`, `onClick`, `aria-*`, `ref`).
2. It takes the single child (e.g. `<Link href="/x">`) and uses `cloneElement` to produce a copy with merged props.
3. Merge rules: `className`s are concatenated; event handlers are **chained** (both get called; the exact order depends on the library); `style`s are merged; `ref`s are composed so both sides receive the DOM node.
4. The DOM ends up with a single `<a>` carrying the Button's styles, with no `<button>` wrapping an `<a>` (which is invalid HTML).

The trade-off: polymorphic `as="a"` is easier to use but hard to type precisely in TypeScript (props must change with the element); `asChild` is more explicit about who renders what but requires the child to accept and forward props and refs.
:::

```tsx
// Simplified compound Tabs: parts share state through context, not tree position
const TabsContext = createContext<{ value: string; select: (v: string) => void; baseId: string } | null>(null)

function useTabs() {
  const ctx = useContext(TabsContext)
  if (!ctx) throw new Error('Tabs.* must be used inside <Tabs>')
  return ctx
}

export function Tabs({ value, defaultValue = '', onValueChange, children }: {
  value?: string; defaultValue?: string; onValueChange?: (v: string) => void; children: ReactNode
}) {
  const [inner, setInner] = useState(defaultValue)
  const isControlled = value !== undefined
  const current = isControlled ? value : inner
  const select = (v: string) => { if (!isControlled) setInner(v); onValueChange?.(v) }
  const baseId = useId()
  return <TabsContext.Provider value={{ value: current, select, baseId }}>{children}</TabsContext.Provider>
}

Tabs.Trigger = function Trigger({ value, children }: { value: string; children: ReactNode }) {
  const { value: current, select, baseId } = useTabs()
  const selected = current === value
  return (
    <button
      role="tab"
      id={`${baseId}-tab-${value}`}
      aria-selected={selected}
      aria-controls={`${baseId}-panel-${value}`}
      tabIndex={selected ? 0 : -1} // roving tabindex: only the selected tab is in the Tab order
      onClick={() => select(value)}
    >
      {children}
    </button>
  )
}
```

:::vi
## 8. Accessibility là mặc định: ví dụ bàn phím của Tabs

Đây là lợi ích lớn nhất của design system: **làm đúng một lần, cả công ty hưởng**. Mỗi component cần vai trò, tên và trạng thái đúng; điều khiển bằng bàn phím theo **WAI-ARIA Authoring Practices**; focus ring rõ ràng; tương phản màu đạt WCAG (đã kiểm tra từ pipeline token); và tôn trọng `prefers-reduced-motion`.

Lấy Tabs làm ví dụ cho mức chi tiết cần có. Mẫu Tabs của WAI-ARIA dùng kỹ thuật **roving tabindex**: cả nhóm tab chỉ chiếm **một** điểm dừng trong thứ tự phím Tab, di chuyển bên trong nhóm bằng phím mũi tên. Theo dõi người dùng bàn phím với ba tab A, B, C (A đang chọn):

| Bước | Phím | Focus | `tabIndex` A / B / C | Tab được chọn |
|---|---|---|---|---|
| 1 | Tab (từ nút phía trước) | A | 0 / -1 / -1 | A |
| 2 | → | B | -1 / 0 / -1 | B (kích hoạt tự động) |
| 3 | → | C | -1 / -1 / 0 | C |
| 4 | → (ở cuối) | A (quay vòng) | 0 / -1 / -1 | A |
| 5 | Tab | vào nội dung panel A | không đổi | A |

Vì sao làm vậy? Nếu mỗi tab đều có `tabIndex=0`, người dùng phải bấm Tab qua từng tab mới tới nội dung; với 10 tab là 10 lần. Roving tabindex giữ thứ tự Tab gọn, còn mũi tên dành cho điều hướng trong nhóm, giống hành vi của control gốc trong hệ điều hành. Mẫu còn có biến thể **kích hoạt thủ công** (mũi tên chỉ di chuyển focus, Enter/Space mới chọn), phù hợp khi đổi tab tốn kém như phải tải dữ liệu.

Một team sản phẩm tự làm Tabs gần như chắc chắn bỏ qua những chi tiết này. Đó là lý do design system nên xây trên thư viện headless đã kiểm chứng cho các component phức tạp. Kiểm tra bằng axe tự động trong test component, test bàn phím, và thử với screen reader thật. Kiến thức nền xem [Accessibility](#/frontend/middle/accessibility).
:::
:::en
## 8. Accessibility by default: the Tabs keyboard example

This is a design system's biggest payoff: **do it right once, and the whole company benefits**. Each component needs correct role, name and state; keyboard interaction following the **WAI-ARIA Authoring Practices**; a visible focus ring; WCAG-compliant contrast (already checked in the token pipeline); and respect for `prefers-reduced-motion`.

Take Tabs as an example of the level of detail needed. The WAI-ARIA Tabs pattern uses **roving tabindex**: the whole tab group takes **one** stop in the Tab key order, and arrow keys move within the group. Follow a keyboard user with three tabs A, B, C (A selected):

| Step | Key | Focus | `tabIndex` A / B / C | Selected tab |
|---|---|---|---|---|
| 1 | Tab (from the previous button) | A | 0 / -1 / -1 | A |
| 2 | → | B | -1 / 0 / -1 | B (automatic activation) |
| 3 | → | C | -1 / -1 / 0 | C |
| 4 | → (at the end) | A (wraps) | 0 / -1 / -1 | A |
| 5 | Tab | into panel A's content | unchanged | A |

Why? If every tab had `tabIndex=0`, users would have to Tab through each tab to reach the content; 10 tabs means 10 presses. Roving tabindex keeps the Tab order short while arrows handle navigation within the group, like native OS controls. The pattern also has a **manual activation** variant (arrows only move focus, Enter/Space selects), suited to tabs that are expensive to switch, such as ones that load data.

A product team building its own Tabs almost certainly skips these details. That's why a design system should build complex components on a proven headless library. Verify with automated axe checks in component tests, keyboard tests, and real screen readers. For the fundamentals see [Accessibility](#/frontend/middle/accessibility).
:::

:::vi
## 9. Phân phối, version và breaking change

**Cách phân phối.** Hai mô hình chính:
- **Package npm có version** (`@acme/ui`): team nâng cấp khi sẵn sàng. Ổn định, nhưng có thể có nhiều phiên bản cùng tồn tại trong sản phẩm (và trong cùng một trang nếu dùng micro-frontend).
- **Copy vào codebase** (kiểu shadcn/ui): team sở hữu code component. Linh hoạt tối đa nhưng khó đẩy bản sửa lỗi tới mọi nơi. Thường hợp với dự án nhỏ hơn là design system toàn công ty.

**Cái gì là breaking change?** Với thư viện dùng ở hàng trăm chỗ, API công khai rộng hơn danh sách prop rất nhiều:

| Thay đổi | Semver | Lý do |
|---|---|---|
| Thêm prop optional, thêm variant | minor | code cũ vẫn chạy y hệt |
| Sửa bug hành vi rõ ràng sai | patch | nhưng cẩn thận nếu team đã dựa vào hành vi sai |
| Đổi tên hoặc bỏ prop | major | code cũ lỗi biên dịch |
| Đổi giá trị mặc định (`size` từ `md` sang `sm`) | major | giao diện đổi âm thầm ở mọi chỗ |
| Đổi cấu trúc DOM, tên class nội bộ | thường là major | test selector, CSS override của team khác vỡ |
| Đổi giá trị token (màu, khoảng cách) | tùy mức độ, cần thông báo | có thể làm vỡ layout hoặc tương phản |

**Quy trình deprecate** là một vòng đời, như sơ đồ dưới:

1. Thêm API mới song song, đánh dấu API cũ deprecated (JSDoc `@deprecated` để editor gạch ngang, cảnh báo console chỉ ở môi trường dev).
2. Cung cấp **codemod** (ví dụ dùng jscodeshift) để tự động chuyển đổi, kèm hướng dẫn migration.
3. Đo mức sử dụng: quét các repo tìm import và prop cũ, theo dõi con số giảm dần.
4. Khi gần về 0, gỡ ở major tiếp theo với changelog rõ ràng.

**Build thư viện**: xuất ESM, đánh dấu `sideEffects` đúng để tree-shaking hoạt động. Bundler chỉ được bỏ một module không dùng tới nếu chắc chắn việc import nó không gây tác dụng phụ; khai báo `"sideEffects": ["**/*.css"]` nói với bundler rằng chỉ file CSS có tác dụng phụ, nên import một `Button` không kéo theo cả thư viện. `react` là `peerDependency` để app không cài hai bản React (hai bản sẽ làm hook lỗi). Xem [Bundler và build tooling](#/frontend/senior/build-tooling).

**Kiểm thử**: unit/interaction test, **visual regression test** (chụp ảnh từng story ở mỗi theme và so sánh pixel, ví dụ Chromatic hoặc Playwright screenshot) để phát hiện thay đổi giao diện ngoài ý muốn, và a11y test tự động.
:::
:::en
## 9. Distribution, versioning and breaking changes

**Distribution.** Two main models:
- **A versioned npm package** (`@acme/ui`): teams upgrade when ready. Stable, but several versions may coexist in the product (even on one page with micro-frontends).
- **Copied into the codebase** (shadcn/ui style): teams own the component code. Maximum flexibility, but fixes are hard to push everywhere. Usually a better fit for smaller projects than for a company-wide system.

**What is a breaking change?** For a library used in hundreds of places, the public API is much wider than the prop list:

| Change | Semver | Why |
|---|---|---|
| Add an optional prop, add a variant | minor | old code behaves identically |
| Fix clearly wrong behavior | patch | but beware if teams relied on the wrong behavior |
| Rename or remove a prop | major | old code fails to compile |
| Change a default (`size` from `md` to `sm`) | major | visuals change silently everywhere |
| Change DOM structure, internal class names | usually major | other teams' test selectors and CSS overrides break |
| Change token values (colors, spacing) | depends, needs announcing | can break layouts or contrast |

**The deprecation process** is a lifecycle, as in the diagram below:

1. Add the new API alongside, mark the old one deprecated (JSDoc `@deprecated` so editors strike it through, a dev-only console warning).
2. Provide a **codemod** (e.g. using jscodeshift) to migrate automatically, plus a migration guide.
3. Measure usage: scan repos for old imports and props, and track the number going down.
4. When it's near zero, remove it in the next major with a clear changelog.

**Building the library**: ship ESM and set `sideEffects` correctly so tree-shaking works. A bundler may only drop an unused module if it's sure importing it has no side effects; declaring `"sideEffects": ["**/*.css"]` tells it only CSS files have side effects, so importing one `Button` doesn't pull in the whole library. Make `react` a `peerDependency` so the app doesn't install two copies of React (two copies break hooks). See [Bundlers and build tooling](#/frontend/senior/build-tooling).

**Testing**: unit/interaction tests, **visual regression tests** (snapshot each story in each theme and diff pixels, e.g. Chromatic or Playwright screenshots) to catch unintended visual changes, and automated a11y tests.
:::

```mermaid
stateDiagram-v2
    [*] --> Stable
    Stable --> Deprecated: "new API ships alongside (minor)"
    Deprecated --> Migrating: "codemod + guide published"
    Migrating --> Migrating: "usage scan each week"
    Migrating --> Removed: "usage near zero, next major"
    Removed --> [*]
```

```json
{
  "name": "@acme/ui",
  "version": "3.2.0",
  "type": "module",
  "exports": {
    ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js" },
    "./styles.css": "./dist/styles.css"
  },
  "sideEffects": ["**/*.css"],
  "peerDependencies": { "react": ">=18", "react-dom": ">=18" }
}
```

:::vi
## 10. Mô hình vận hành: phần khó nhất

Design system thất bại thường vì **con người**, không phải vì code. Các mô hình tổ chức:

- **Centralized**: một team riêng xây và duy trì. Chất lượng đồng nhất, nhưng dễ thành nút thắt và xa nhu cầu thực tế.
- **Federated**: đại diện từ các team sản phẩm cùng đóng góp. Gần nhu cầu, nhưng khó giữ chất lượng và tầm nhìn chung.
- **Hybrid** (phổ biến nhất ở công ty vừa và lớn): team core nhỏ giữ nền móng, token, review và chất lượng; các team sản phẩm đóng góp component theo quy trình rõ ràng.

Những việc cần có:
- **Tài liệu sống**: Storybook hoặc trang docs với ví dụ, do/don't, hướng dẫn a11y, playground. Mỗi story vừa là tài liệu vừa là đầu vào cho visual regression test.
- **Quy trình đóng góp**: đề xuất → review thiết kế và API → build trong "lab/experimental" → dùng thật ở ít nhất một sản phẩm → chuyển sang "core".
- **Đồng bộ Figma và code**: cùng tên component, cùng tên variant, cùng token (pipeline ở mục 3).
- **Đo lường adoption**: tỷ lệ màn hình dùng component của design system, số component "tự chế" trùng chức năng, số phiên bản đang dùng, thời gian từ khi phát hành tới khi các team nâng cấp. Đây là cách chứng minh giá trị với lãnh đạo.
- **Hỗ trợ**: kênh hỏi đáp, giờ office hours. Coi các team khác là khách hàng.

Nguyên tắc thực dụng: **đừng xây component trước khi có ít nhất hai, ba team cần nó**. Bắt đầu từ token và vài component nền tảng (Button, Input, Typography, Stack), rút ra từ những gì sản phẩm đang dùng, không thiết kế trong chân không.
:::
:::en
## 10. The operating model: the hardest part

Design systems usually fail because of **people**, not code. Organizational models:

- **Centralized**: a dedicated team builds and maintains it. Consistent quality, but it easily becomes a bottleneck and drifts from real needs.
- **Federated**: representatives from product teams contribute together. Close to real needs, but quality and shared vision are hard to keep.
- **Hybrid** (most common at mid-size and large companies): a small core team owns the foundations, tokens, reviews and quality; product teams contribute components through a clear process.

What you need:
- **Living documentation**: Storybook or a docs site with examples, do's and don'ts, a11y guidance and a playground. Each story is both documentation and input for visual regression tests.
- **A contribution process**: proposal → design and API review → build in "lab/experimental" → real use in at least one product → promote to "core".
- **Figma and code in sync**: same component names, same variant names, same tokens (the pipeline in section 3).
- **Adoption metrics**: share of screens using design-system components, number of home-grown duplicates, number of versions in use, time from release until teams upgrade. This is how you prove value to leadership.
- **Support**: a help channel and office hours. Treat other teams as customers.

A pragmatic rule: **don't build a component until at least two or three teams need it**. Start with tokens and a few foundational components (Button, Input, Typography, Stack), extracted from what the product already uses rather than designed in a vacuum.
:::

:::vi
## 11. Lỗi hay gặp

- **Component quá linh hoạt**: nhận mọi prop style, cuối cùng không còn nhất quán gì.
- **Component quá cứng**: không có escape hatch, team phải fork và design system bị bỏ rơi.
- **Dùng primitive token trực tiếp** trong component, khiến dark mode và đổi thương hiệu không làm được.
- **Resolve semantic token thành mã màu lúc build** cho web, mất khả năng đổi theme lúc chạy và theme lồng nhau.
- **Breaking change trong bản minor** vì không coi cấu trúc DOM và giá trị mặc định là một phần của API.
- **Bỏ qua accessibility** "để làm sau", khi đó đã có hàng trăm chỗ dùng sai; tự viết combobox thay vì dùng nền headless đã kiểm chứng.
- **Xây design system như dự án một lần**, không có người duy trì sau khi ra mắt.
- **Thư viện không tree-shake được** hoặc khai báo `react` là `dependency`: import một Button kéo theo cả thư viện, hoặc app có hai bản React.
:::
:::en
## 11. Common mistakes

- **Over-flexible components**: accepting every style prop until nothing is consistent anymore.
- **Over-rigid components**: no escape hatch, so teams fork and the design system is abandoned.
- **Using primitive tokens directly** in components, making dark mode and rebranding impossible.
- **Resolving semantic tokens to hex codes at build time** for the web, losing run-time theme switching and nested themes.
- **Breaking changes in a minor release** because DOM structure and defaults weren't treated as API.
- **Postponing accessibility** "for later", by which time there are hundreds of misuses; hand-rolling a combobox instead of using a proven headless foundation.
- **Treating the design system as a one-off project** with no one maintaining it after launch.
- **A library that can't be tree-shaken**, or declaring `react` as a `dependency`: importing one Button pulls in the whole library, or the app ends up with two copies of React.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Giải thích kiến trúc design token của bạn và cách nó hỗ trợ dark mode. / Explain your design token architecture and how it supports dark mode.</summary>

:::vi
Tôi chia ba tầng. Primitive là bảng giá trị thô như `blue-500`. Semantic mang ý nghĩa sử dụng như `color-action-primary`, trỏ tới primitive. Component chỉ được dùng semantic token. Token lưu dạng JSON, qua CI kiểm tra alias và tương phản, rồi Style Dictionary sinh CSS custom properties, trong đó semantic vẫn là `var()` trỏ tới primitive. Dark mode chỉ là một bộ ánh xạ semantic khác dưới `[data-theme="dark"]`. Khi đặt thuộc tính đó trên `<html>`, giá trị custom property mới được kế thừa xuống mọi phần tử và trình duyệt tính lại style, nên đổi theme lúc chạy không cần JS render lại, và theme còn lồng nhau theo vùng được.
:::
:::en
Three tiers. Primitives are the raw palette like `blue-500`. Semantic tokens carry usage meaning, like `color-action-primary`, and point at primitives. Components may only use semantic tokens. Tokens are stored as JSON, CI checks aliases and contrast, then Style Dictionary generates CSS custom properties where semantic tokens remain `var()` references to primitives. Dark mode is just a different semantic mapping under `[data-theme="dark"]`. Setting that attribute on `<html>` makes the new custom property values inherit down to every element and the browser recomputes styles, so themes switch at run time without JS re-rendering, and themes can even nest by region.
:::

</details>

<details>
<summary>Q2. Một team yêu cầu thêm prop `headerColor` vào Card. Bạn xử lý thế nào? / A team asks you to add a `headerColor` prop to Card. How do you handle it?</summary>

:::vi
Trước tiên tôi hỏi nhu cầu thật: vì sao cần màu khác, có phải một trạng thái ngữ nghĩa như cảnh báo hay nổi bật không. Nếu là nhu cầu chung, tôi thêm một variant có ý nghĩa như `tone="warning"` dùng semantic token, thay vì cho truyền màu tùy ý, vì màu tùy ý sẽ phá dark mode và tương phản. Nếu là trường hợp riêng, Card nên là compound component để team tự ghép `Card.Header` với nội dung của họ, hoặc dùng `className` làm escape hatch. Mục tiêu là giữ ràng buộc mà không bắt team phải fork.
:::
:::en
First I ask about the real need: why a different color, is it a semantic state like warning or emphasis? If it's a common need, I add a meaningful variant such as `tone="warning"` backed by semantic tokens rather than arbitrary colors, which would break dark mode and contrast. If it's a one-off, Card should be a compound component so the team composes `Card.Header` with their own content, or uses `className` as an escape hatch. The goal is to keep the constraints without forcing the team to fork.
:::

</details>

<details>
<summary>Q3. Bạn phát hành một breaking change cho component dùng ở hàng trăm chỗ thế nào? / How do you ship a breaking change to a component used in hundreds of places?</summary>

:::vi
Không đổi một lần. Đầu tiên thêm API mới song song trong một bản minor và đánh dấu API cũ deprecated, có cảnh báo ở môi trường dev. Tôi viết codemod để các team chuyển tự động, kèm hướng dẫn migration. Tôi quét các repo để đo còn bao nhiêu chỗ dùng API cũ và theo dõi con số đó giảm dần, chủ động hỗ trợ team còn lại. Khi gần về 0, tôi gỡ API cũ ở bản major tiếp theo với changelog rõ ràng. Tôi cũng coi giá trị mặc định và cấu trúc DOM là API, và dùng visual regression test để chắc chắn không làm vỡ giao diện ngoài ý muốn.
:::
:::en
Not in one go. First I add the new API alongside in a minor release and deprecate the old one, with a dev-only warning. I write a codemod so teams can migrate automatically, plus a migration guide. I scan the repos to measure how many call sites still use the old API, track that number going down, and actively help the remaining teams. When it's near zero, I remove the old API in the next major with a clear changelog. I also treat defaults and DOM structure as API, and use visual regression tests to make sure nothing breaks visually by accident.
:::

</details>

<details>
<summary>Q4. Làm sao để các team thực sự dùng design system thay vì tự làm? / How do you get teams to actually adopt the design system instead of building their own?</summary>

:::vi
Coi nó là sản phẩm và các team là khách hàng. Component phải tốt hơn tự làm: accessibility sẵn, tài liệu rõ, có escape hatch. Rút component từ nhu cầu thực tế của sản phẩm, không thiết kế trong chân không. Có quy trình đóng góp để team sản phẩm tự thêm thứ họ cần, qua giai đoạn experimental rồi mới vào core. Có kênh hỗ trợ và phản hồi nhanh. Đo adoption bằng số liệu, như tỷ lệ màn hình dùng component chuẩn và số bản tự chế trùng chức năng, và dùng nó để ưu tiên việc tiếp theo.
:::
:::en
Treat it as a product and the teams as customers. Components must beat building your own: accessibility built in, clear docs, an escape hatch. Extract components from real product needs instead of designing in a vacuum. Have a contribution process so product teams can add what they need, going through an experimental stage before core. Offer a support channel and respond quickly. Measure adoption, such as the share of screens using standard components and the number of home-grown duplicates, and use it to prioritize what's next.
:::

</details>

<details>
<summary>Q5. Nên tự viết logic accessibility cho Combobox hay dùng thư viện headless? / Should you write Combobox accessibility yourself or use a headless library?</summary>

:::vi
Với component phức tạp như Combobox, Menu, Dialog, tôi nghiêng về thư viện headless đã được kiểm chứng như React Aria hoặc Radix, vì làm đúng focus, roving tabindex, `aria-activedescendant`, bẫy focus và trả focus trên nhiều trình duyệt và screen reader rất tốn công và dễ sai. Design system đặt lớp style và API của mình lên trên, đúng theo kiến trúc phân tầng. Đổi lại là phụ thuộc thư viện bên ngoài, nên tôi đánh giá độ trưởng thành, tần suất bảo trì, và giữ API công khai của mình độc lập để có thể thay thư viện bên dưới khi cần.
:::
:::en
For complex components like Combobox, Menu or Dialog, I lean towards a proven headless library like React Aria or Radix, because getting focus, roving tabindex, `aria-activedescendant`, focus trapping and focus return right across browsers and screen readers is a lot of work and easy to get wrong. The design system puts its own styling and API on top, following the layered architecture. The trade-off is an external dependency, so I evaluate maturity and maintenance activity, and keep our public API independent so the underlying library can be swapped if needed.
:::

</details>

<details>
<summary>Q6. Compound component chia sẻ state thế nào, và vì sao nó tốt hơn một component nhiều prop? / How do compound components share state, and why are they better than one component with many props?</summary>

:::vi
Component gốc giữ state và cung cấp nó qua React context; các phần con như `Tabs.Trigger`, `Tabs.Panel` đọc context để biết mình có được chọn không, tự gắn `role`, `aria-selected`, và id liên kết. Vì giao tiếp qua context chứ không qua vị trí, người dùng có thể bọc, sắp xếp lại, thêm nội dung riêng mà hành vi và ARIA vẫn đúng. So với một component nhận hàng chục prop, mỗi prop là một nhánh logic phải duy trì mãi và vẫn không bao giờ đủ cho mọi trường hợp; compound component chuyển việc bố cục cho người dùng, còn design system giữ hành vi và style.
:::
:::en
The root component holds the state and provides it through React context; parts like `Tabs.Trigger` and `Tabs.Panel` read the context to know whether they're selected, and set `role`, `aria-selected` and linked ids themselves. Because they communicate through context rather than position, consumers can wrap, reorder and add their own content while behavior and ARIA stay correct. Compared with one component taking dozens of props, where every prop is a logic branch to maintain forever and it's still never enough, compound components hand layout to the consumer while the design system keeps behavior and styling.
:::

</details>

:::vi
## 13. Tóm tắt

- Design system là sản phẩm nội bộ: token, component, pattern, tài liệu và quy trình.
- Token ba tầng (primitive, semantic, component); component chỉ dùng semantic, nhờ đó có dark mode, đổi thương hiệu, white-label.
- Pipeline tự động: Figma/JSON → review → CI kiểm tra alias và tương phản → Style Dictionary → CSS, TS, iOS, Android → package có version.
- Semantic token là CSS variable trỏ tới primitive; đổi `data-theme` thì giá trị mới được kế thừa xuống và trình duyệt tính lại style, cho phép đổi và lồng theme lúc chạy.
- Phân tầng: token → layout primitive → headless behavior → styled component → pattern → sản phẩm. API: ràng buộc, composition (context), escape hatch (`asChild` gộp props vào con), thuộc tính HTML gốc.
- Accessibility làm đúng một lần, đến mức chi tiết như roving tabindex; version nghiêm túc với deprecate, codemod, đo mức sử dụng.
- Mô hình hybrid, tài liệu sống, quy trình đóng góp và đo adoption quyết định thành bại.
:::
:::en
## 13. Summary

- A design system is an internal product: tokens, components, patterns, docs and process.
- Three-tier tokens (primitive, semantic, component); components use only semantic tokens, enabling dark mode, rebranding and white-labeling.
- An automated pipeline: Figma/JSON → review → CI checks aliases and contrast → Style Dictionary → CSS, TS, iOS, Android → a versioned package.
- Semantic tokens are CSS variables pointing at primitives; changing `data-theme` makes new values inherit down and the browser recomputes styles, enabling run-time and nested themes.
- Layers: tokens → layout primitives → headless behavior → styled components → patterns → product. APIs: constraints, composition (context), escape hatches (`asChild` merges props into the child), native HTML attributes.
- Accessibility done right once, down to details like roving tabindex; serious versioning with deprecation, codemods and usage measurement.
- A hybrid model, living docs, a contribution process and adoption metrics decide success.
:::
