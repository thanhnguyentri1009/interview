---
title_vi: HTML ngữ nghĩa và cấu trúc trang
title_en: Semantic HTML and page structure
summary_vi: Vì sao không nên dựng cả trang bằng div? Bài này đi từ cách trình duyệt parse HTML thành DOM, cách accessibility tree được dựng (role, name, state) và screen reader dùng nó, cách bot tìm kiếm đọc trang, tới các thẻ cấu trúc, heading và những gì <button> cho bạn miễn phí.
summary_en: Why shouldn't you build a whole page out of divs? This goes from how the browser parses HTML into a DOM, how the accessibility tree is built (role, name, state) and used by screen readers, and how search crawlers read a page, to structural elements, headings and what <button> gives you for free.
tags: html, fundamentals, accessibility, seo, interview
---

:::vi
## 1. Vấn đề: trang toàn div

HTML có hai việc: **hiển thị nội dung** và **mô tả nội dung đó là gì**. Một trang dựng toàn bằng `<div>` và `<span>` vẫn có thể trông y hệt thiết kế sau khi thêm CSS, nhưng nó chỉ làm được việc thứ nhất.

Hãy hình dung ai đang "đọc" trang của bạn ngoài mắt người:

- **Screen reader** (trình đọc màn hình) của người khiếm thị: nó cần biết đâu là menu điều hướng, đâu là nội dung chính, đâu là nút bấm để người dùng nhảy tới nhanh.
- **Bot của công cụ tìm kiếm**: nó cần hiểu đâu là tiêu đề chính, đâu là bài viết, đâu là phần phụ.
- **Trình duyệt**: chế độ đọc (reader mode), điều hướng bằng bàn phím, tự điền form đều dựa vào thẻ.
- **Đồng nghiệp**: đọc `<nav>` dễ hiểu hơn nhiều so với `<div class="wrapper-2">`.

Ví dụ kinh điển: `<div onclick="submit()">Gửi</div>`. Nhìn thì giống nút, nhưng không focus được bằng phím Tab, không bấm được bằng Enter/Space, screen reader không đọc là "button". Chỉ cần đổi thành `<button>` là có tất cả những thứ đó miễn phí.

**Semantic HTML** (HTML ngữ nghĩa) nghĩa là chọn thẻ theo **ý nghĩa của nội dung**, không theo cách nó trông như thế nào.
:::
:::en
## 1. The problem: a page made of divs

HTML has two jobs: **display content** and **describe what that content is**. A page built entirely from `<div>` and `<span>` can look exactly like the design once CSS is applied, but it only does the first job.

Think about who "reads" your page besides human eyes:

- **Screen readers** used by blind users: they need to know which part is navigation, which is the main content, which is a button, so the user can jump around quickly.
- **Search engine crawlers**: they need to understand the main heading, the article, the secondary content.
- **The browser**: reader mode, keyboard navigation and form autofill all depend on elements.
- **Your teammates**: `<nav>` is far easier to read than `<div class="wrapper-2">`.

The classic example: `<div onclick="submit()">Send</div>`. It looks like a button, but you can't Tab to it, Enter/Space don't activate it, and screen readers don't announce it as a "button". Swap it for `<button>` and you get all of that for free.

**Semantic HTML** means choosing elements by **what the content means**, not by how it looks.
:::

:::vi
## 2. Khung một trang HTML

Mọi trang HTML hợp lệ đều có bộ khung giống nhau. Mỗi dòng đều có lý do:

- `<!DOCTYPE html>`: báo trình duyệt dùng **standards mode**. Thiếu dòng này, trình duyệt có thể rơi vào **quirks mode**, mô phỏng hành vi của các trình duyệt rất cũ, khiến một số quy tắc CSS và layout chạy khác chuẩn.
- `<html lang="vi">`: khai báo ngôn ngữ. Screen reader dùng nó để chọn giọng đọc, trình duyệt dùng để gợi ý dịch.
- `<meta charset="utf-8">`: bảng mã, để tiếng Việt có dấu không bị lỗi font. Nên đặt sớm trong `<head>`.
- `<meta name="viewport" ...>`: bắt buộc cho trang chạy tốt trên điện thoại (xem [Responsive design](#/frontend/fresher/responsive)).
- `<title>`: hiển thị trên tab, kết quả tìm kiếm và khi lưu bookmark.
- `<head>` chứa **metadata** (thông tin về trang), `<body>` chứa **nội dung hiển thị**.
:::
:::en
## 2. The skeleton of an HTML page

Every valid HTML page has the same skeleton, and each line has a reason:

- `<!DOCTYPE html>`: tells the browser to use **standards mode**. Without it, the browser may fall into **quirks mode**, emulating very old browsers, so some CSS and layout rules behave differently from the standard.
- `<html lang="en">`: declares the language. Screen readers use it to pick a voice; browsers use it to offer translation.
- `<meta charset="utf-8">`: the character encoding, so accented and non-Latin text renders correctly. Put it early in `<head>`.
- `<meta name="viewport" ...>`: required for the page to work well on phones (see [Responsive design](#/frontend/fresher/responsive)).
- `<title>`: shown on the tab, in search results and in bookmarks.
- `<head>` holds **metadata** (information about the page); `<body>` holds **visible content**.
:::

```html
<!DOCTYPE html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Blog của Thành – Học frontend</title>
    <meta name="description" content="Ghi chép học frontend từ con số 0" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <!-- visible content goes here -->
  </body>
</html>
```

:::vi
## 3. Bên dưới: trình duyệt biến HTML thành DOM như thế nào

Để hiểu vì sao chọn thẻ lại quan trọng, cần biết trình duyệt làm gì với file HTML. Khi response về tới, trình duyệt chạy một chuỗi bước cố định:

1. **Nhận byte.** Server gửi về một dãy byte, chưa phải chữ.
2. **Giải mã (decode) thành ký tự.** Trình duyệt phải đoán bảng mã. Nó xét theo thứ tự: dấu BOM ở đầu file, header `Content-Type: text/html; charset=...` của HTTP, rồi thẻ `<meta charset>`. Chuẩn HTML yêu cầu `<meta charset>` nằm trong **1024 byte đầu tiên** của tài liệu. Đó là lý do nó phải đứng đầu `<head>`: nếu trình duyệt đọc quá xa mới gặp nó, có thể phải giải mã lại từ đầu, hoặc tệ hơn là đã hiện chữ tiếng Việt thành ký tự rác.
3. **Tokenize.** Bộ tokenizer đọc từng ký tự và cắt thành các **token**: thẻ mở (`<p>`), thẻ đóng (`</p>`), đoạn chữ, comment, DOCTYPE.
4. **Dựng cây (tree construction).** Mỗi token được đưa vào bước dựng cây, nơi trình duyệt tạo các **node** và gắn chúng vào cây **DOM** (Document Object Model). DOM là cấu trúc dữ liệu trong bộ nhớ mà JavaScript, CSS và mọi công cụ khác làm việc cùng, không phải chuỗi HTML gốc.
5. **Chọn chế độ render.** Token DOCTYPE quyết định chế độ: có `<!DOCTYPE html>` thì là **standards mode**, thiếu hoặc DOCTYPE cổ thì là **quirks mode**. Bạn có thể kiểm tra bằng `document.compatMode`: `"CSS1Compat"` là standards mode, `"BackCompat"` là quirks mode.

Điểm đặc biệt của HTML so với XML hay JSON: parser **không bao giờ báo lỗi và dừng lại**. Chuẩn HTML mô tả chính xác cách sửa từng loại lỗi, nên mọi trình duyệt sửa giống nhau. Ví dụ: thiếu `<html>`, `<head>`, `<body>` thì parser tự thêm vào. Mở `<div>` khi đang ở trong `<p>` thì parser **tự đóng `<p>`** trước, vì `<p>` không được chứa phần tử dạng khối.

Hệ quả thực tế: HTML sai không gây lỗi đỏ nào, nhưng cây DOM có thể khác hẳn thứ bạn nghĩ mình viết. CSS và JavaScript sau đó làm việc trên cây đã bị sửa, không phải trên code của bạn.
:::
:::en
## 3. Underneath: how the browser turns HTML into a DOM

To see why element choice matters, you need to know what the browser does with an HTML file. When the response arrives, the browser runs a fixed sequence of steps:

1. **Receive bytes.** The server sends a stream of bytes, not text yet.
2. **Decode them into characters.** The browser has to work out the encoding. It checks, in order: a BOM at the start of the file, the HTTP `Content-Type: text/html; charset=...` header, then the `<meta charset>` tag. The HTML standard requires `<meta charset>` to be within the **first 1024 bytes** of the document. That's why it goes at the very top of `<head>`: if the browser only finds it late, it may have to re-decode from the start, or worse, it has already displayed accented text as garbage.
3. **Tokenize.** The tokenizer reads character by character and cuts the stream into **tokens**: start tags (`<p>`), end tags (`</p>`), text, comments, the DOCTYPE.
4. **Tree construction.** Each token goes to the tree builder, which creates **nodes** and attaches them to the **DOM** (Document Object Model) tree. The DOM is the in-memory data structure that JavaScript, CSS and every other tool work with, not the original HTML string.
5. **Pick a rendering mode.** The DOCTYPE token decides the mode: `<!DOCTYPE html>` means **standards mode**; a missing or ancient DOCTYPE means **quirks mode**. You can check with `document.compatMode`: `"CSS1Compat"` is standards mode, `"BackCompat"` is quirks mode.

What makes HTML different from XML or JSON: the parser **never reports an error and stops**. The HTML standard specifies exactly how to recover from each kind of error, so every browser recovers the same way. For example, if `<html>`, `<head>` or `<body>` are missing, the parser inserts them. If a `<div>` opens while inside a `<p>`, the parser **closes the `<p>` first**, because a `<p>` can't contain block-level elements.

The practical consequence: broken HTML produces no red error, but the DOM can differ completely from what you think you wrote. CSS and JavaScript then work on the repaired tree, not on your source code.
:::

```mermaid
flowchart LR
    A["Bytes from network"] --> B["Decode: BOM, HTTP charset, meta charset"]
    B --> C["Tokenizer"]
    C --> D["Tree construction with error recovery"]
    D --> E["DOM tree"]
    E --> F["+ CSSOM: render tree, layout, paint"]
    E --> G["Accessibility tree"]
    G --> H["OS accessibility API"]
    H --> I["Screen reader, voice control"]
```

:::vi
Sơ đồ trên cho thấy DOM tỏa ra **hai nhánh**. Nhánh trên kết hợp với CSS để vẽ ra thứ mắt nhìn thấy (chi tiết ở bài [critical rendering path](#/frontend/middle/browser-rendering)). Nhánh dưới là **accessibility tree**, thứ mà công nghệ hỗ trợ "nhìn thấy". CSS có thể làm một `div` trông y hệt nút bấm ở nhánh trên, nhưng không thay đổi được nhánh dưới. Đó là toàn bộ lý do semantic HTML tồn tại.

Ví dụ parser tự sửa lỗi với đoạn `<p>Hello<div>World</div></p>`:
:::
:::en
The diagram shows the DOM branching **two ways**. The upper branch combines with CSS to paint what eyes see (details in [the critical rendering path](#/frontend/middle/browser-rendering)). The lower branch is the **accessibility tree**, which is what assistive technology "sees". CSS can make a `div` look exactly like a button on the upper branch, but it can't change the lower branch. That is the whole reason semantic HTML exists.

An example of the parser repairing `<p>Hello<div>World</div></p>`:
:::

| Token | Hành động của parser / Parser action | Cây sau bước / Tree after |
|---|---|---|
| `<p>` | Tạo `p` / Create `p` | `body > p` |
| `Hello` | Thêm text vào `p` / Append text to `p` | `body > p > "Hello"` |
| `<div>` | `p` không chứa khối: đóng `p`, tạo `div` / `p` can't hold blocks: close `p`, create `div` | `body > p, div` |
| `World` | Thêm text vào `div` / Append text to `div` | `div > "World"` |
| `</div>` | Đóng `div` / Close `div` | `body > p, div` |
| `</p>` | Không có `p` đang mở: tạo `p` rỗng / No open `p`: create an empty `p` | `body > p, div, p` |

:::vi
Kết quả: ba phần tử anh em thay vì một `p` chứa `div`. Selector `p div` trong CSS sẽ không khớp gì cả. Đây là loại bug "CSS không ăn" mà chỉ mở tab Elements trong DevTools (vốn hiển thị DOM, không phải source) mới thấy.
:::
:::en
Result: three sibling elements instead of a `p` containing a `div`. A CSS selector `p div` matches nothing. This is the kind of "my CSS doesn't apply" bug you only spot by opening the Elements panel in DevTools, which shows the DOM, not the source.
:::

:::vi
## 4. Các thẻ cấu trúc (landmark)

HTML5 thêm một nhóm thẻ mô tả **vùng** của trang. Nhiều thẻ trong số này được trình duyệt ánh xạ thành **landmark** cho công nghệ hỗ trợ, giúp người dùng screen reader nhảy thẳng tới vùng đó.
:::
:::en
## 4. Structural (landmark) elements

HTML5 added a set of elements that describe **regions** of a page. Browsers map many of them to **landmarks** for assistive technology, so screen reader users can jump straight to that region.
:::

| Thẻ | Ý nghĩa / Meaning |
|---|---|
| `<header>` | Phần đầu của trang hoặc của một section: logo, tiêu đề / Introductory content for the page or a section |
| `<nav>` | Nhóm link điều hướng chính / A block of major navigation links |
| `<main>` | Nội dung chính, duy nhất của trang; chỉ một `<main>` hiển thị / The unique main content; only one visible `<main>` |
| `<article>` | Nội dung độc lập, đứng riêng vẫn có nghĩa: bài blog, bình luận, thẻ sản phẩm / Self-contained content: blog post, comment, product card |
| `<section>` | Một nhóm nội dung theo chủ đề, thường có heading / A thematic grouping, usually with a heading |
| `<aside>` | Nội dung phụ, liên quan gián tiếp: sidebar, box quảng cáo / Tangential content: sidebar, callout |
| `<footer>` | Phần cuối của trang hoặc section: bản quyền, liên hệ / Closing content: copyright, contact |

:::vi
Một vài điểm hay bị hỏi:

- `<header>` và `<footer>` **không chỉ dùng một lần**. Mỗi `<article>` có thể có header (tiêu đề, ngày đăng) và footer (tác giả, tag) riêng. Khi nằm trong `<article>` hoặc `<section>`, chúng không còn là landmark cấp trang nữa.
- `<section>` vs `<article>`: hỏi "phần này có thể mang sang trang khác, đăng lên RSS mà vẫn có nghĩa không?". Có thì là `article`. Chỉ là một phần của tổng thể thì là `section`.
- `<section>` vs `<div>`: `div` **không có nghĩa gì**, chỉ dùng để nhóm phục vụ CSS/JS. Nếu không nghĩ ra heading cho nhóm đó, nhiều khả năng bạn cần `div` chứ không phải `section`.
- `<nav>` không dành cho mọi nhóm link, chỉ cho điều hướng **chính** (menu, breadcrumb, mục lục). Link ở footer thường không cần `nav`.
:::
:::en
A few points interviewers like to probe:

- `<header>` and `<footer>` **aren't one-per-page**. Each `<article>` can have its own header (title, date) and footer (author, tags). Inside an `<article>` or `<section>`, they are no longer page-level landmarks.
- `<section>` vs `<article>`: ask "could this be moved to another page or syndicated in an RSS feed and still make sense?". If yes, it's an `article`. If it's only a part of a larger whole, it's a `section`.
- `<section>` vs `<div>`: a `div` **means nothing**; it only groups things for CSS/JS. If you can't think of a heading for the group, you probably want a `div`, not a `section`.
- `<nav>` isn't for every group of links, only **major** navigation (menus, breadcrumbs, a table of contents). Footer links usually don't need `nav`.
:::

```html
<body>
  <header>
    <a href="/" class="logo">DevBlog</a>
    <nav aria-label="Main">
      <ul>
        <li><a href="/">Home</a></li>
        <li><a href="/posts" aria-current="page">Posts</a></li>
        <li><a href="/about">About</a></li>
      </ul>
    </nav>
  </header>

  <main>
    <article>
      <header>
        <h1>Understanding Flexbox</h1>
        <p>Published <time datetime="2026-03-14">14 March 2026</time></p>
      </header>

      <section>
        <h2>The main axis</h2>
        <p>...</p>
      </section>

      <section>
        <h2>Alignment</h2>
        <p>...</p>
        <figure>
          <img src="/img/axis.png" alt="Diagram of main axis and cross axis in a flex container" />
          <figcaption>Main axis vs cross axis</figcaption>
        </figure>
      </section>

      <footer>Tags: <a href="/tag/css">CSS</a></footer>
    </article>
  </main>

  <aside aria-label="Related posts">...</aside>

  <footer>
    <p>&copy; 2026 DevBlog</p>
  </footer>
</body>
```

:::vi
## 5. Accessibility tree: thứ screen reader thực sự đọc

Screen reader không đọc file HTML, cũng không "nhìn" màn hình. Nó hỏi hệ điều hành, và hệ điều hành hỏi trình duyệt, thông qua **accessibility API** của nền tảng (UI Automation trên Windows, NSAccessibility trên macOS, AT-SPI trên Linux...). Trình duyệt trả lời bằng dữ liệu lấy từ **accessibility tree**. Cây này được dựng như sau:

1. **Bắt đầu từ DOM.** Mỗi phần tử có thể trở thành một node trong accessibility tree.
2. **Lọc theo CSS và thuộc tính.** Phần tử bị `display: none`, `visibility: hidden`, thuộc tính `hidden` hoặc `aria-hidden="true"` bị loại khỏi cây. Các `div`, `span` thuần không mang nghĩa thường bị gộp hoặc bỏ qua, chỉ giữ lại chữ bên trong.
3. **Gán role.** Mỗi thẻ có một **role ngầm định (implicit role)** do chuẩn HTML-AAM quy định: `<button>` là `button`, `<a href>` là `link`, `<nav>` là `navigation`, `<main>` là `main`, `<h2>` là `heading` cấp 2, `<ul>` là `list`. `<div>` thì không có role nào có nghĩa. Thuộc tính `role` của ARIA ghi đè role ngầm định.
4. **Tính tên (accessible name).** Trình duyệt chạy một thuật toán theo thứ tự ưu tiên, nói gọn là: `aria-labelledby`, rồi `aria-label`, rồi nguồn tên của chính thẻ (`<label>` của input, `alt` của ảnh, `<caption>` của bảng, `<legend>` của fieldset), rồi nội dung chữ bên trong (với các role cho phép như button, link, heading), cuối cùng là `title`.
5. **Gắn trạng thái (state).** Ví dụ `disabled`, `checked`, `expanded`, `required`, `invalid`, và vị trí "mục 2 trên 5" của một `<li>`.
6. **Cập nhật liên tục.** Khi JavaScript sửa DOM, trình duyệt cập nhật cây và báo sự kiện cho công nghệ hỗ trợ.

Mỗi node trong cây có thể tóm gọn thành bộ ba **role + name + state**. Screen reader đọc đúng bộ ba đó: "Thanh toán, button" hay "Sản phẩm, link, đã truy cập".

Cùng một giao diện nhìn giống hệt nhau, đây là accessibility tree mà hai cách viết sinh ra:
:::
:::en
## 5. The accessibility tree: what screen readers actually read

A screen reader doesn't read the HTML file, and it doesn't "look" at the screen. It asks the operating system, and the OS asks the browser, through the platform's **accessibility API** (UI Automation on Windows, NSAccessibility on macOS, AT-SPI on Linux, and so on). The browser answers with data from the **accessibility tree**, which is built like this:

1. **Start from the DOM.** Each element can become a node in the accessibility tree.
2. **Filter by CSS and attributes.** Elements with `display: none`, `visibility: hidden`, the `hidden` attribute or `aria-hidden="true"` are dropped. Plain `div`s and `span`s that carry no meaning are usually flattened or ignored, keeping only their text.
3. **Assign a role.** Each element has an **implicit role** defined by the HTML-AAM spec: `<button>` is `button`, `<a href>` is `link`, `<nav>` is `navigation`, `<main>` is `main`, `<h2>` is a level-2 `heading`, `<ul>` is `list`. A `<div>` has no meaningful role. An ARIA `role` attribute overrides the implicit one.
4. **Compute the accessible name.** The browser runs an algorithm with a priority order, roughly: `aria-labelledby`, then `aria-label`, then the element's own naming source (an input's `<label>`, an image's `alt`, a table's `<caption>`, a fieldset's `<legend>`), then the text content inside (for roles that allow it, like button, link, heading), and finally `title`.
5. **Attach states.** For example `disabled`, `checked`, `expanded`, `required`, `invalid`, and "item 2 of 5" for an `<li>`.
6. **Keep it updated.** When JavaScript changes the DOM, the browser updates the tree and fires events to assistive technology.

Each node boils down to a triple of **role + name + state**. That triple is exactly what the screen reader speaks: "Checkout, button" or "Products, link, visited".

For two pieces of markup that look identical on screen, here are the accessibility trees they produce:
:::

| Markup | Role | Name | Bàn phím / Keyboard |
|---|---|---|---|
| `<button>Checkout</button>` | `button` | "Checkout" | Tab tới được, Enter/Space kích hoạt / Tabbable, Enter/Space activate |
| `<div class="btn" onclick>Checkout</div>` | none (generic) | text only | Không Tab tới được, phím không làm gì / Not tabbable, keys do nothing |
| `<nav aria-label="Main">` | `navigation` | "Main" | Nhảy tới bằng phím landmark / Reachable via landmark keys |
| `<div class="menu">` | none | none | Không có / None |
| `<h2>Pricing</h2>` | `heading`, level 2 | "Pricing" | Nhảy tới bằng phím heading / Reachable via heading keys |
| `<p class="big-bold">Pricing</p>` | `paragraph` | none | Không / No |
| `<img src="a.png" alt="Sales chart">` | `image` | "Sales chart" | Đọc trong luồng nội dung / Read in content flow |
| `<img src="a.png" alt="">` | presentation | bỏ qua / ignored | Bị bỏ qua / Skipped |

:::vi
### Landmark được ánh xạ có điều kiện

Một chi tiết hay bị hỏi: role ngầm định của một số thẻ **phụ thuộc ngữ cảnh**.

- `<header>` chỉ có role `banner` (landmark đầu trang) khi nó **không** nằm trong `article`, `aside`, `main`, `nav` hay `section`. Bên trong `<article>`, nó chỉ là một nhóm chung chung.
- `<footer>` tương tự: chỉ là `contentinfo` khi ở cấp trang.
- `<section>` chỉ trở thành landmark `region` khi có **accessible name** (ví dụ `aria-labelledby` trỏ tới heading của nó). Không có tên, nó không khác gì `div` trong accessibility tree.
- `<form>` cũng chỉ là landmark `form` khi có tên.

Vì sao thiết kế như vậy? Nếu mỗi `<article>` trong danh sách 20 bài đều sinh ra một landmark `banner`, người dùng screen reader sẽ gặp 20 "banner" và landmark mất hết giá trị. Landmark chỉ hữu ích khi có ít và rõ ràng.

### Người dùng screen reader thực sự di chuyển thế nào

Người nhìn thấy lướt mắt qua trang trong một giây. Người dùng screen reader không lướt được, nên họ dùng phím tắt để nhảy theo cấu trúc. Ví dụ với NVDA ở chế độ duyệt (browse mode): `H` nhảy tới heading kế tiếp, phím số `1` đến `6` nhảy theo cấp heading, `D` nhảy giữa các landmark, `K` giữa các link, `B` giữa các nút. VoiceOver trên macOS có "rotor" liệt kê mọi heading, link, landmark trên trang. Sơ đồ dưới đây cho thấy chuyện gì xảy ra khi người dùng nhấn `H`:
:::
:::en
### Landmarks are mapped conditionally

A detail interviewers like: the implicit role of some elements **depends on context**.

- `<header>` only gets the `banner` role (the page-header landmark) when it's **not** inside an `article`, `aside`, `main`, `nav` or `section`. Inside an `<article>`, it's just a generic group.
- `<footer>` is similar: it's `contentinfo` only at page level.
- `<section>` only becomes a `region` landmark when it has an **accessible name** (e.g. `aria-labelledby` pointing at its heading). Without a name, it's no different from a `div` in the accessibility tree.
- `<form>` is likewise only a `form` landmark when named.

Why design it this way? If each `<article>` in a list of 20 posts produced a `banner` landmark, screen reader users would hit 20 "banners" and landmarks would become useless. Landmarks only help when they're few and clear.

### How screen reader users actually move around

Sighted users skim a page in a second. Screen reader users can't skim, so they use shortcuts to jump by structure. For example, in NVDA's browse mode: `H` jumps to the next heading, the number keys `1` to `6` jump by heading level, `D` moves between landmarks, `K` between links, `B` between buttons. VoiceOver on macOS has a "rotor" listing every heading, link and landmark on the page. The diagram below shows what happens when the user presses `H`:
:::

```mermaid
sequenceDiagram
    participant U as User
    participant SR as Screen reader
    participant OS as OS accessibility API
    participant B as Browser
    participant AT as Accessibility tree
    U->>SR: press H (next heading)
    SR->>OS: find next node with role heading
    OS->>B: query accessibility objects
    B->>AT: walk tree from current position
    AT-->>B: h2 Pricing, level 2
    B-->>OS: role heading, name Pricing, level 2
    OS-->>SR: accessibility object
    SR-->>U: speaks Pricing, heading level 2
    Note over SR,AT: a styled p.big-bold has role paragraph, so it is never found
```

:::vi
Điểm mấu chốt nằm ở dòng Note: một tiêu đề làm bằng `<p class="big-bold">` có thể to và đậm trên màn hình, nhưng trong accessibility tree nó là `paragraph`. Phím `H` đi lướt qua nó như không tồn tại. Người dùng screen reader sẽ không bao giờ biết trang có phần "Pricing".
:::
:::en
The key point is the Note: a heading made from `<p class="big-bold">` can be big and bold on screen, but in the accessibility tree it's a `paragraph`. The `H` key skips past it as if it didn't exist. A screen reader user will never learn the page has a "Pricing" section.
:::

:::vi
## 6. Heading và thẻ nội dung

**Heading `<h1>` đến `<h6>` tạo thành dàn ý (outline) của trang**, giống mục lục của một cuốn sách. Người dùng screen reader thường lướt trang bằng cách nhảy giữa các heading. Quy tắc thực tế:

- Mỗi trang nên có **một `<h1>`** mô tả nội dung chính.
- **Không nhảy cấp**: sau `h2` là `h3`, không nhảy thẳng xuống `h5` chỉ vì muốn chữ nhỏ hơn.
- Chọn heading theo **cấp bậc nội dung**, còn cỡ chữ thì để CSS lo. Đừng dùng `h3` vì "nó vừa cỡ", và đừng dùng `<p class="big-bold">` thay cho heading thật.

**Vì sao không dùng `h1` ở mọi section?** Chuẩn HTML5 từng mô tả một "outline algorithm": mỗi `<section>`, `<article>` tự tạo cấp mới, nên dùng `h1` ở đâu cũng được và trình duyệt tự suy ra cấp thật. Nhưng **không trình duyệt hay screen reader nào từng cài đặt thuật toán đó** cho accessibility tree, và nó đã bị gỡ khỏi chuẩn HTML (khoảng năm 2022). Thực tế: cấp heading trong accessibility tree chính là con số trong tên thẻ. Một `h1` trong `<section>` vẫn được đọc là "heading cấp 1". Vì vậy bạn phải tự đánh số cấp cho đúng.

Ví dụ dàn ý mà screen reader dựng ra từ trang blog ở phần trên (danh sách heading, giống thứ rotor của VoiceOver hiển thị):

- `h1` Understanding Flexbox
  - `h2` The main axis
  - `h2` Alignment

Nếu "Alignment" lỡ viết thành `h4`, danh sách sẽ thành `h1 → h2 → h4`: người nghe tưởng đã bỏ sót một mục `h3` ở giữa và mất phương hướng.

Các thẻ nội dung khác nên biết:

- **Danh sách**: `<ul>` (không thứ tự), `<ol>` (có thứ tự), `<dl>/<dt>/<dd>` (cặp thuật ngữ – định nghĩa). Menu điều hướng thường là một `<ul>` trong `<nav>`.
- **Nhấn mạnh**: `<strong>` là **quan trọng**, `<em>` là **nhấn giọng**. Còn `<b>` và `<i>` chỉ là kiểu chữ, không mang nghĩa nhấn mạnh (dùng cho tên riêng, thuật ngữ nước ngoài...).
- `<a>` vs `<button>`: **`<a href>` để đi tới đâu đó** (đổi URL), **`<button>` để làm gì đó** (submit, mở modal, toggle). Dùng `<a href="#" onclick>` cho hành động là lỗi kinh điển.
- `<img alt>`: `alt` mô tả nội dung ảnh cho người không xem được. Ảnh trang trí thuần túy dùng `alt=""` (rỗng) để screen reader bỏ qua. Thiếu hẳn `alt` thì screen reader có thể đọc tên file.
- `<figure>` + `<figcaption>`: ảnh, biểu đồ, đoạn code có chú thích.
- `<time datetime="...">`: ngày giờ dạng máy đọc được.
- `<table>`: **chỉ cho dữ liệu dạng bảng**, có `<thead>`, `<th scope>`, `<caption>`. Không dùng table để dàn layout.
- `<label>`, `<fieldset>`, `<legend>` cho form: xem bài [Form HTML](#/frontend/fresher/html-forms).
:::
:::en
## 6. Headings and content elements

**Headings `<h1>` to `<h6>` form the page outline**, like a book's table of contents. Screen reader users often skim a page by jumping between headings. Practical rules:

- Each page should have **one `<h1>`** describing the main content.
- **Don't skip levels**: an `h2` is followed by `h3`, not `h5` just because you wanted smaller text.
- Pick headings by **content hierarchy** and let CSS handle size. Don't use `h3` because "it's the right size", and don't use `<p class="big-bold">` instead of a real heading.

**Why not use `h1` in every section?** HTML5 once described an "outline algorithm": every `<section>` and `<article>` started a new level, so you could use `h1` everywhere and the browser would infer the real level. But **no browser or screen reader ever implemented that algorithm** for the accessibility tree, and it was removed from the HTML standard (around 2022). In practice, the heading level in the accessibility tree is simply the number in the tag name. An `h1` inside a `<section>` is still announced as "heading level 1". So you have to number levels correctly yourself.

Here is the outline a screen reader builds from the blog page above (the heading list, like what VoiceOver's rotor shows):

- `h1` Understanding Flexbox
  - `h2` The main axis
  - `h2` Alignment

If "Alignment" were mistakenly an `h4`, the list would read `h1 → h2 → h4`: the listener assumes they missed an `h3` in between and loses their bearings.

Other content elements worth knowing:

- **Lists**: `<ul>` (unordered), `<ol>` (ordered), `<dl>/<dt>/<dd>` (term–description pairs). A navigation menu is usually a `<ul>` inside `<nav>`.
- **Emphasis**: `<strong>` means **important**, `<em>` means **stressed emphasis**. `<b>` and `<i>` are purely stylistic, without that emphasis meaning (for names, foreign terms and so on).
- `<a>` vs `<button>`: **`<a href>` goes somewhere** (changes the URL), **`<button>` does something** (submit, open a modal, toggle). Using `<a href="#" onclick>` for an action is a classic mistake.
- `<img alt>`: `alt` describes the image for people who can't see it. Purely decorative images get `alt=""` (empty) so screen readers skip them. With no `alt` at all, a screen reader may read out the file name.
- `<figure>` + `<figcaption>`: an image, chart or code sample with a caption.
- `<time datetime="...">`: a machine-readable date/time.
- `<table>`: **only for tabular data**, with `<thead>`, `<th scope>`, `<caption>`. Never for page layout.
- `<label>`, `<fieldset>`, `<legend>` for forms: see [HTML forms](#/frontend/fresher/html-forms).
:::

```html
<!-- ❌ Looks fine, means nothing -->
<div class="title">Shopping cart</div>
<div class="btn" onclick="checkout()">Checkout</div>
<img src="shoe.jpg">

<!-- ✅ Same look after CSS, but meaningful and keyboard accessible -->
<h1>Shopping cart</h1>
<button type="button" onclick="checkout()">Checkout</button>
<img src="shoe.jpg" alt="White running shoe, side view">

<!-- ✅ Data table -->
<table>
  <caption>Order summary</caption>
  <thead>
    <tr><th scope="col">Item</th><th scope="col">Price</th></tr>
  </thead>
  <tbody>
    <tr><td>Running shoe</td><td>1.200.000₫</td></tr>
  </tbody>
</table>
```

:::vi
## 7. Mổ xẻ `<button>`: những gì bạn nhận miễn phí

Câu "dùng `<button>` thay `div` là có sẵn mọi thứ" nghe chung chung. Hãy xem cụ thể trình duyệt làm gì khi người dùng bàn phím nhấn Enter trên một `<button>`:

1. **Focus.** `<button>` nằm sẵn trong **thứ tự Tab (tab order)**, vì trình duyệt coi nó là phần tử tương tác. Nhấn Tab là tới. Trình duyệt vẽ viền focus (focus ring) để người dùng thấy mình đang ở đâu.
2. **Nhận phím.** Khi nút đang focus, sự kiện `keydown` của phím Enter tới nút. Hành vi mặc định (default action) của trình duyệt cho `<button>` là **kích hoạt**: với Enter, kích hoạt ngay khi nhấn; với Space, kích hoạt khi **nhả** phím (`keyup`), và người dùng có thể hủy bằng cách di focus đi trước khi nhả.
3. **Tạo sự kiện `click`.** Kích hoạt bằng phím được trình duyệt chuyển thành một sự kiện `click`. Vì vậy chỉ cần một listener `click` là phục vụ được cả chuột, bàn phím, màn hình cảm ứng và công cụ điều khiển bằng giọng nói.
4. **Hành vi theo ngữ cảnh.** Nếu nút nằm trong `<form>` và là `type="submit"` (mặc định), trình duyệt tiếp tục chạy quy trình submit form, kể cả validation. Nếu nút có `disabled`, các bước trên **không xảy ra**, nút ra khỏi thứ tự Tab, và accessibility tree báo trạng thái "unavailable".
5. **Báo cho công nghệ hỗ trợ.** Suốt quá trình, accessibility tree giữ role `button` và tên lấy từ chữ bên trong, nên screen reader đọc "Checkout, button".

Muốn một `div` làm được y như vậy, bạn phải tự viết lại từng bước: `tabindex="0"` để vào thứ tự Tab, `role="button"` để có role, listener `keydown` cho Enter và `keyup` cho Space, tự chặn cuộn trang khi nhấn Space, tự xử lý trạng thái disabled bằng `aria-disabled` cộng với việc chặn sự kiện, và tự gọi submit form nếu cần. Đoạn code dưới đây cho thấy khối lượng đó, và nó vẫn thiếu vài chi tiết. Mỗi dòng tự viết là một chỗ có thể sai. Đó là lý do quy tắc đầu tiên của ARIA là dùng thẻ gốc.
:::
:::en
## 7. Dissecting `<button>`: what you get for free

"Use `<button>` instead of a `div` and you get everything" sounds vague. Let's look at exactly what the browser does when a keyboard user presses Enter on a `<button>`:

1. **Focus.** A `<button>` is in the **tab order** by default, because the browser treats it as interactive. Pressing Tab reaches it. The browser draws a focus ring so users can see where they are.
2. **Receive the key.** With the button focused, the Enter `keydown` reaches it. The browser's default action for `<button>` is to **activate** it: Enter activates on press; Space activates on **release** (`keyup`), and the user can cancel by moving focus away before releasing.
3. **Fire a `click` event.** Keyboard activation is turned into a `click` event by the browser. So one `click` listener serves mouse, keyboard, touch and voice-control tools.
4. **Context-dependent behaviour.** If the button is inside a `<form>` and is `type="submit"` (the default), the browser continues into the form submission process, including validation. If the button is `disabled`, none of these steps happen, it leaves the tab order, and the accessibility tree reports it as "unavailable".
5. **Tell assistive technology.** Throughout, the accessibility tree keeps the `button` role and a name taken from its text, so screen readers say "Checkout, button".

To make a `div` do the same, you have to rebuild every step: `tabindex="0"` for the tab order, `role="button"` for the role, a `keydown` listener for Enter and `keyup` for Space, preventing page scroll on Space, handling the disabled state with `aria-disabled` plus blocking events, and calling form submission yourself if needed. The code below shows that amount of work, and it still misses some details. Every hand-written line is a place to get it wrong. That's why the first rule of ARIA is to use the native element.
:::

```html
<!-- ❌ Rebuilding a button by hand: and it is still incomplete -->
<div class="btn" role="button" tabindex="0" id="fake">Checkout</div>
<script>
  const fake = document.getElementById('fake')
  fake.addEventListener('click', checkout)
  fake.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') checkout()
    if (e.key === ' ') e.preventDefault() // stop the page from scrolling
  })
  fake.addEventListener('keyup', (e) => {
    if (e.key === ' ') checkout()
  })
  // Still missing: disabled state, form submission, consistent focus styles...
</script>

<!-- ✅ The native element: all of the above, built in -->
<button type="button" onclick="checkout()">Checkout</button>
```

:::vi
## 8. Bot tìm kiếm đọc trang thế nào

Công cụ tìm kiếm là một "người đọc" khác, và nó cũng làm việc trên cấu trúc chứ không phải trên hình ảnh. Với Google, quy trình được mô tả công khai gồm ba giai đoạn chính:

1. **Crawl.** Bot tải HTML từ URL trong hàng đợi. Từ HTML đó, nó trích ra các link mới để đưa vào hàng đợi. Google nói rõ nó chỉ đi theo các thẻ `<a>` có thuộc tính `href` chứa URL. Một `<span onclick="go('/posts')">` không phải là link với bot: trang `/posts` có thể không bao giờ được tìm thấy qua đường đó.
2. **Render.** Nếu trang cần JavaScript để sinh nội dung, trang được xếp vào hàng đợi render, nơi một trình duyệt Chromium không giao diện (headless) chạy JS. Bước này có thể diễn ra muộn hơn bước crawl, nên nội dung có sẵn trong HTML ban đầu luôn an toàn hơn (xem [CSR, SSR, SSG](#/frontend/middle/ssr-ssg-csr)).
3. **Index.** Từ DOM sau render, hệ thống trích xuất `<title>`, `meta description`, heading, nội dung chính, chữ của link và `alt` của ảnh, rồi lưu vào chỉ mục.

Semantic HTML giúp ở bước 1 (link thật để đi theo) và bước 3 (biết đâu là tiêu đề, đâu là nội dung chính, ảnh nói về gì). Nó không phải yếu tố xếp hạng "thần kỳ", nhưng nó giúp bot hiểu đúng thứ bạn có. Bot không chấm điểm vì bạn dùng `<article>`; bot cần `<title>` rõ ràng, link thật và nội dung đọc được.
:::
:::en
## 8. How search crawlers read a page

Search engines are another "reader", and they also work with structure, not pixels. For Google, the publicly described process has three main stages:

1. **Crawl.** The bot fetches HTML for URLs in its queue. From that HTML it extracts new links to add to the queue. Google states it only follows `<a>` elements with an `href` attribute containing a URL. A `<span onclick="go('/posts')">` isn't a link to the bot: the `/posts` page may never be discovered that way.
2. **Render.** If a page needs JavaScript to produce its content, it is queued for rendering, where a headless Chromium runs the JS. This can happen later than the crawl, so content present in the initial HTML is always safer (see [CSR, SSR, SSG](#/frontend/middle/ssr-ssg-csr)).
3. **Index.** From the rendered DOM, the system extracts the `<title>`, meta description, headings, main content, link text and image `alt` text, and stores them in the index.

Semantic HTML helps in step 1 (real links to follow) and step 3 (knowing which part is the title, which is the main content, what an image shows). It isn't a "magic" ranking factor, but it helps the bot understand what you have. The bot doesn't award points for using `<article>`; it needs a clear `<title>`, real links and readable content.
:::

```mermaid
flowchart TD
    Q["Crawl queue of URLs"] --> F["Fetch HTML"]
    F --> L{"Links are a with href?"}
    L -- "Yes" --> Q
    L -- "No, span with onclick" --> X["Link not discovered"]
    F --> J{"Needs JavaScript for content?"}
    J -- "Yes" --> R["Render queue: headless Chromium runs JS"]
    J -- "No" --> I
    R --> I["Index: title, headings, main text, link text, alt"]
    I --> S["Search results: title and description"]
```

:::vi
## 9. Thực tế: accessibility, SEO và ARIA

**Accessibility (a11y).** Thẻ đúng nghĩa cho bạn sẵn: focus bằng bàn phím, role mà screen reader hiểu, landmark để nhảy vùng. Đây là bước đầu và rẻ nhất của accessibility; bài [Accessibility](#/frontend/middle/accessibility) đi sâu hơn.

**SEO.** Như phần 8 đã phân tích, bot cần link thật, `<title>` rõ ràng và nội dung có cấu trúc. Hãy hoài nghi những lời khẳng định kiểu "dùng `article` tăng X% thứ hạng": không có nguồn chính thức nào nói vậy.

**ARIA.** ARIA là tập thuộc tính (`role`, `aria-label`, `aria-expanded`...) để bổ sung ngữ nghĩa khi HTML không có sẵn thẻ phù hợp, ví dụ một tab panel tự dựng. Quy tắc đầu tiên khi dùng ARIA: **nếu có thẻ HTML gốc làm được thì dùng thẻ gốc**. `<button>` luôn tốt hơn `<div role="button" tabindex="0">` vì bạn sẽ phải tự viết thêm xử lý phím Enter/Space. ARIA sai còn tệ hơn không có ARIA.

**Khi nào `div`/`span` là đúng?** Khi bạn chỉ cần một cái hộp để dàn layout hoặc gắn style, và nó không mang ý nghĩa gì. Semantic HTML không có nghĩa là cấm `div`, mà là đừng dùng `div` thay cho thẻ có nghĩa.

**Kiểm tra nhanh:** tắt CSS (hoặc dùng reader mode) xem trang còn đọc hiểu được không; dùng tab Accessibility hoặc Lighthouse trong [DevTools](#/frontend/fresher/devtools); thử điều hướng toàn trang chỉ bằng bàn phím.
:::
:::en
## 9. In practice: accessibility, SEO and ARIA

**Accessibility (a11y).** The right elements give you keyboard focus, roles screen readers understand, and landmarks for jumping between regions. It's the first and cheapest step of accessibility; the [Accessibility](#/frontend/middle/accessibility) article goes deeper.

**SEO.** As section 8 showed, crawlers need real links, a clear `<title>` and structured content. Be sceptical of claims like "using `article` boosts ranking by X%": no official source says so.

**ARIA.** ARIA is a set of attributes (`role`, `aria-label`, `aria-expanded`…) that adds semantics when HTML has no suitable element, such as a custom-built tab panel. The first rule of ARIA: **if a native HTML element can do it, use the native element**. `<button>` beats `<div role="button" tabindex="0">` because with the div you must also hand-write Enter/Space key handling. Bad ARIA is worse than no ARIA.

**When is `div`/`span` correct?** When you just need a box for layout or styling and it carries no meaning. Semantic HTML doesn't ban `div`; it means don't use `div` in place of a meaningful element.

**Quick checks:** turn off CSS (or use reader mode) and see if the page still makes sense; use the Accessibility panel or Lighthouse in [DevTools](#/frontend/fresher/devtools); try navigating the whole page with only the keyboard.
:::

:::vi
## 10. Lỗi hay gặp

- Dùng `div`/`span` có `onclick` thay cho `<button>`, hoặc `<a>` không có `href` để làm nút.
- Chọn heading theo cỡ chữ, nhảy cấp, hoặc mỗi trang có năm sáu `h1` chỉ vì muốn chữ to.
- Bọc mọi thứ trong `<section>` mà không có heading; dùng `section` như một `div` "xịn hơn".
- Thiếu `alt` cho ảnh, hoặc viết `alt="image"`, `alt="photo"` vô nghĩa. Ngược lại, ảnh trang trí lại có `alt` dài dòng.
- Dùng `<table>` để dàn layout, hoặc dùng `<br><br>` để tạo khoảng cách thay vì CSS margin.
- Quên `lang` trên thẻ `<html>`, quên `meta viewport`.
- Lạm dụng ARIA: thêm `role="button"` lên chính thẻ `<button>`, hay `aria-label` đè lên nội dung chữ vốn đã rõ ràng.
:::
:::en
## 10. Common mistakes

- Using a `div`/`span` with `onclick` instead of `<button>`, or an `<a>` without `href` as a button.
- Choosing headings by font size, skipping levels, or putting five `h1`s on a page for big text.
- Wrapping everything in `<section>` with no heading; treating `section` as a "fancier div".
- Missing `alt` on images, or meaningless `alt="image"` / `alt="photo"`. Conversely, decorative images with long `alt` text.
- Using `<table>` for layout, or `<br><br>` for spacing instead of CSS margins.
- Forgetting `lang` on `<html>`, or the viewport meta tag.
- Overusing ARIA: adding `role="button"` to an actual `<button>`, or an `aria-label` that overrides already-clear visible text.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Semantic HTML là gì và tại sao quan trọng? / What is semantic HTML and why does it matter?</summary>

:::vi
Semantic HTML là dùng thẻ theo ý nghĩa của nội dung: `nav` cho điều hướng, `main` cho nội dung chính, `button` cho hành động, heading cho tiêu đề. Nó quan trọng vì ba lý do. Một là accessibility: screen reader và bàn phím dựa vào thẻ để biết đâu là nút, đâu là vùng nội dung. Hai là SEO: bot hiểu cấu trúc trang tốt hơn. Ba là code dễ đọc, dễ bảo trì. Và phần lớn những thứ đó có sẵn miễn phí, ví dụ `<button>` tự focus được và bấm được bằng Enter, còn `div` thì phải tự viết.
:::
:::en
Semantic HTML means using elements for what the content means: `nav` for navigation, `main` for the main content, `button` for actions, headings for titles. It matters for three reasons. First, accessibility: screen readers and keyboard users rely on elements to know what's a button and what's a region. Second, SEO: crawlers understand the page structure better. Third, the code is easier to read and maintain. And most of it comes for free: a `<button>` is focusable and responds to Enter out of the box, while a `div` needs all that written by hand.
:::

</details>

<details>
<summary>Q2. Phân biệt section, article và div / What's the difference between section, article and div?</summary>

:::vi
`article` là nội dung độc lập, tách ra đứng riêng vẫn có nghĩa, như một bài blog, một bình luận, một thẻ sản phẩm. `section` là một phần theo chủ đề của tổng thể lớn hơn, thường đi kèm heading, như phần "Giới thiệu" hay "Bảng giá". `div` không có ý nghĩa gì, chỉ dùng để nhóm phục vụ style hoặc JavaScript. Mẹo của tôi: nếu không đặt được heading cho nhóm thì nên dùng `div`.
:::
:::en
An `article` is self-contained content that still makes sense on its own, like a blog post, a comment or a product card. A `section` is a thematic part of a bigger whole, usually with a heading, like "Introduction" or "Pricing". A `div` has no meaning; it only groups things for styling or JavaScript. My rule of thumb: if I can't give the group a heading, it should probably be a `div`.
:::

</details>

<details>
<summary>Q3. Khi nào dùng a, khi nào dùng button? / When do you use a link vs a button?</summary>

:::vi
`<a href>` dùng khi bấm vào sẽ **đi tới** một nơi khác, tức là đổi URL, kể cả route trong SPA. Người dùng có thể mở tab mới, copy link. `<button>` dùng khi bấm vào sẽ **làm** một việc trên trang hiện tại: submit form, mở modal, thêm vào giỏ. Dùng nhầm sẽ gây khó cho người dùng bàn phím và screen reader, ví dụ `<a href="#">` làm nút sẽ đọc là "link" và còn nhảy lên đầu trang nếu quên `preventDefault`.
:::
:::en
Use `<a href>` when clicking **navigates** somewhere, meaning the URL changes, including SPA routes. Users can open it in a new tab or copy the link. Use `<button>` when clicking **does** something on the current page: submit a form, open a modal, add to cart. Mixing them up hurts keyboard and screen reader users; for example, `<a href="#">` used as a button is announced as a "link" and jumps to the top of the page if you forget `preventDefault`.
:::

</details>

<details>
<summary>Q4. Thuộc tính alt dùng để làm gì? Ảnh trang trí thì sao? / What is alt for, and what about decorative images?</summary>

:::vi
`alt` là văn bản thay thế: screen reader đọc nó, và trình duyệt hiển thị nó khi ảnh không tải được. Nó nên mô tả **thông tin** mà ảnh truyền tải trong ngữ cảnh, ví dụ "Biểu đồ doanh thu tăng gấp đôi trong quý 3", không phải "ảnh biểu đồ". Ảnh thuần trang trí thì để `alt=""` rỗng, để screen reader bỏ qua hẳn. Không nên bỏ hẳn thuộc tính `alt`, vì khi đó screen reader có thể đọc tên file.
:::
:::en
`alt` is alternative text: screen readers read it, and browsers show it when the image fails to load. It should describe the **information** the image conveys in context, e.g. "Chart showing revenue doubling in Q3", not "chart image". Purely decorative images get an empty `alt=""` so screen readers skip them entirely. Don't omit the attribute, because then a screen reader may read out the file name.
:::

</details>

<details>
<summary>Q5. DOCTYPE dùng để làm gì? / What does the DOCTYPE do?</summary>

:::vi
`<!DOCTYPE html>` báo trình duyệt render trang ở **standards mode**. Nếu thiếu, trình duyệt có thể chuyển sang **quirks mode** để tương thích với các trang rất cũ, khi đó một số quy tắc CSS và layout chạy khác chuẩn (ví dụ cách tính chiều cao hay khoảng cách dòng trong ô bảng; ở Internet Explorer cũ, quirks mode còn đổi cả cách tính box model), và layout có thể bị lệch khó hiểu. Việc chọn chế độ diễn ra ngay lúc parser gặp token DOCTYPE, kiểm tra được bằng `document.compatMode`. Với HTML5 chỉ cần đúng dòng ngắn đó ở đầu file.
:::
:::en
`<!DOCTYPE html>` tells the browser to render in **standards mode**. Without it, the browser may switch to **quirks mode** for compatibility with very old pages, where some CSS and layout rules deviate from the standard (for example how heights or line spacing in table cells are computed; in old Internet Explorer, quirks mode even changed box model sizing), and layouts can break in confusing ways. The mode is chosen the moment the parser sees the DOCTYPE token, and you can check it with `document.compatMode`. With HTML5, that one short line at the top of the file is all you need.
:::

</details>

<details>
<summary>Q6. Bạn sẽ cải thiện đoạn HTML này thế nào? / How would you improve this markup?</summary>

```html
<div class="header">
  <div class="menu"><span onclick="go('/')">Home</span></div>
</div>
<div class="content"><div class="big">Welcome</div></div>
```

:::vi
Tôi sẽ đổi `div.header` thành `<header>`, menu thành `<nav>` chứa `<ul>` các `<li><a href="/">`, vì đây là điều hướng nên phải là link thật chứ không phải `span` có `onclick`. Phần nội dung đổi thành `<main>`, và "Welcome" là tiêu đề chính nên dùng `<h1>`. Cuối cùng kiểm tra `<html lang>` và thử điều hướng bằng phím Tab để chắc chắn mọi thứ dùng được bằng bàn phím.
:::
:::en
I'd change `div.header` to `<header>`, and the menu to a `<nav>` containing a `<ul>` of `<li><a href="/">`, because this is navigation, so it should be real links, not a `span` with `onclick`. The content area becomes `<main>`, and "Welcome" is the main heading, so it becomes an `<h1>`. Finally I'd check `<html lang>` and tab through the page to make sure everything works with the keyboard.
:::

</details>

<details>
<summary>Q7. Accessibility tree là gì? Vì sao CSS không thể biến div thành nút? / What is the accessibility tree, and why can't CSS turn a div into a button?</summary>

:::vi
Accessibility tree là một cây song song với DOM mà trình duyệt dựng ra cho công nghệ hỗ trợ. Mỗi node có role, accessible name và state, lấy từ thẻ HTML, label, `alt` và thuộc tính ARIA; các phần tử bị ẩn bằng `display: none` hay `aria-hidden` bị loại ra. Screen reader truy vấn cây này qua accessibility API của hệ điều hành. CSS chỉ ảnh hưởng tới việc vẽ: nó làm `div` trông như nút, nhưng role của `div` vẫn là generic, vẫn không vào thứ tự Tab và không phản hồi Enter/Space. Muốn có những thứ đó thì dùng `<button>`, hoặc tự dựng lại bằng `role`, `tabindex` và xử lý phím, nhưng cách đó dễ sai hơn nhiều.
:::
:::en
The accessibility tree is a tree parallel to the DOM that the browser builds for assistive technology. Each node has a role, an accessible name and states, derived from the HTML element, labels, `alt` and ARIA attributes; elements hidden with `display: none` or `aria-hidden` are left out. Screen readers query it through the OS accessibility API. CSS only affects painting: it can make a `div` look like a button, but the `div`'s role stays generic, it still isn't in the tab order and doesn't respond to Enter/Space. To get those, use `<button>`, or rebuild them with `role`, `tabindex` and key handling, which is much easier to get wrong.
:::

</details>

:::vi
## 12. Tóm tắt

- Chọn thẻ theo **ý nghĩa nội dung**, không theo vẻ ngoài; CSS lo phần trông thế nào.
- Khung trang: `DOCTYPE`, `lang`, `charset`, `viewport`, `title`.
- Landmark: `header`, `nav`, `main` (một), `article`, `section`, `aside`, `footer`.
- Heading tạo dàn ý: một `h1`, không nhảy cấp.
- `a` để đi tới đâu đó, `button` để làm gì đó; ảnh cần `alt` có nghĩa hoặc `alt=""`.
- Thẻ gốc trước, ARIA sau; `div` chỉ để nhóm không mang nghĩa.
- Bên dưới: HTML → DOM (parser tự sửa lỗi) → accessibility tree (role + name + state) → API của hệ điều hành → screen reader. CSS không đổi được accessibility tree.
:::
:::en
## 12. Summary

- Choose elements by **meaning**, not appearance; CSS handles the look.
- Page skeleton: `DOCTYPE`, `lang`, `charset`, `viewport`, `title`.
- Landmarks: `header`, `nav`, `main` (one), `article`, `section`, `aside`, `footer`.
- Headings form the outline: one `h1`, no skipped levels.
- `a` goes somewhere, `button` does something; images need meaningful `alt` or `alt=""`.
- Native elements first, ARIA second; `div` only for meaningless grouping.
- Underneath: HTML → DOM (the parser repairs errors) → accessibility tree (role + name + state) → OS API → screen reader. CSS can't change the accessibility tree.
:::
