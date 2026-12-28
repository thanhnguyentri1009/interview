---
title_vi: Form HTML và validation phía trình duyệt
title_en: HTML forms and browser validation
summary_vi: Form là nơi người dùng đưa dữ liệu cho bạn. Bài này giải thích cấu trúc form, label, các loại input, và đi từng bước qua những gì trình duyệt làm khi bạn bấm submit - kiểm tra ràng buộc, sự kiện invalid và submit, dựng danh sách dữ liệu, mã hóa, gửi request - cùng Constraint Validation API, mẫu Post/Redirect/Get và cách báo lỗi thân thiện.
summary_en: Forms are where users hand you data. This covers form structure, labels and input types, then walks step by step through what the browser does when you press submit - constraint checking, the invalid and submit events, building the entry list, encoding, sending the request - plus the Constraint Validation API, the Post/Redirect/Get pattern and friendly error reporting.
tags: html, forms, validation, accessibility, interview
---

:::vi
## 1. Vấn đề

Đăng nhập, đăng ký, tìm kiếm, thanh toán, gửi phản hồi: gần như mọi tính năng quan trọng của một sản phẩm web đều đi qua **form**. Form làm sai sẽ gây ra những vấn đề rất thật:

- Người dùng không biết ô nào bị lỗi, bỏ ngang giữa chừng.
- Trên điện thoại, ô email hiện bàn phím chữ thay vì bàn phím có `@`.
- Trình quản lý mật khẩu không tự điền được.
- Người dùng screen reader nghe "edit text, edit text" mà không biết ô đó để nhập gì.
- Một ô "biến mất" khỏi dữ liệu gửi lên server mà không ai hiểu vì sao.
- Dữ liệu bẩn lọt xuống server.

HTML có sẵn rất nhiều công cụ cho form: label, các loại input, validation, autocomplete. Dùng đúng thì bạn có trải nghiệm tốt **mà gần như không phải viết JavaScript**. Và khi hiểu trình duyệt làm gì từ lúc bấm nút tới lúc request rời máy, bạn sẽ tự giải thích được những bug như "ô này không được gửi", "bấm Hủy lại submit", hay "F5 hỏi gửi lại form". Ở vòng fresher, nhà tuyển dụng muốn thấy bạn biết những thứ có sẵn này trước khi với tới thư viện.
:::
:::en
## 1. The problem

Log in, sign up, search, checkout, send feedback: almost every important feature of a web product goes through a **form**. Getting forms wrong causes very real problems:

- Users can't tell which field is wrong and give up halfway.
- On phones, the email field shows a letters keyboard instead of one with `@`.
- Password managers can't autofill.
- Screen reader users hear "edit text, edit text" with no idea what each field is for.
- A field "disappears" from the data sent to the server and nobody understands why.
- Dirty data reaches the server.

HTML ships plenty of form tools: labels, input types, validation, autocomplete. Used properly, you get a good experience **with almost no JavaScript**. And once you understand what the browser does from the button press to the request leaving the machine, you can explain bugs like "this field isn't sent", "Cancel submits the form" or "refresh asks to resubmit". In fresher interviews, employers want to see you know these built-ins before reaching for a library.
:::

:::vi
## 2. Cấu trúc một form

- `<form action="/signup" method="post">`: `action` là URL nhận dữ liệu, `method` là `get` hoặc `post`.
- Mỗi ô nhập cần thuộc tính **`name`**. Đây là key khi gửi dữ liệu; **ô không có `name` sẽ không được gửi đi** (phần 4 giải thích vì sao). `id` chỉ dùng để liên kết với label và CSS/JS, không phải key gửi đi.
- **`<label>`** mô tả ô nhập. Liên kết bằng `for` trùng `id` của input, hoặc bọc input bên trong label. Nhờ label: click vào chữ sẽ focus vào ô (vùng bấm lớn hơn, rất quan trọng với checkbox), và screen reader đọc đúng tên ô.
- **`placeholder` không thay được label**: nó biến mất khi người dùng gõ, thường có độ tương phản thấp, và không phải lúc nào cũng được công nghệ hỗ trợ đọc như tên ô.
- **`<fieldset>` + `<legend>`**: nhóm các ô liên quan, nên dùng cho nhóm radio ("Phương thức thanh toán") để screen reader đọc được câu hỏi chung.
- **`<button>`**: trong form, `<button>` **mặc định là `type="submit"`**. Nút "Hủy" hay "Hiện mật khẩu" mà quên `type="button"` sẽ vô tình submit form.
:::
:::en
## 2. Structure of a form

- `<form action="/signup" method="post">`: `action` is the URL that receives the data, `method` is `get` or `post`.
- Every field needs a **`name`** attribute. It's the key in the submitted data; **a field without a `name` isn't sent** (section 4 explains why). `id` is only for linking labels and for CSS/JS, not the submitted key.
- **`<label>`** describes a field. Link it with `for` matching the input's `id`, or wrap the input inside the label. With a label, clicking the text focuses the field (a bigger click target, which matters a lot for checkboxes), and screen readers announce the right name.
- **A `placeholder` can't replace a label**: it disappears as the user types, often has low contrast, and isn't always announced as the field's name by assistive technology.
- **`<fieldset>` + `<legend>`**: group related fields; use it for radio groups ("Payment method") so screen readers announce the shared question.
- **`<button>`**: inside a form, `<button>` **defaults to `type="submit"`**. A "Cancel" or "Show password" button without `type="button"` will accidentally submit the form.
:::

```html
<form action="/signup" method="post">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" required />

  <label for="password">Password</label>
  <input
    id="password"
    name="password"
    type="password"
    autocomplete="new-password"
    minlength="8"
    required
    aria-describedby="password-hint"
  />
  <p id="password-hint">At least 8 characters.</p>

  <fieldset>
    <legend>Plan</legend>
    <label><input type="radio" name="plan" value="free" checked /> Free</label>
    <label><input type="radio" name="plan" value="pro" /> Pro</label>
  </fieldset>

  <label>
    <input type="checkbox" name="terms" required /> I accept the terms
  </label>

  <button type="button" onclick="history.back()">Cancel</button>
  <button type="submit">Create account</button>
</form>
```

:::vi
## 3. Bấm submit: trình duyệt làm gì, từng bước

Có ba cách người dùng kích hoạt submit: click một nút submit, nhấn Enter trong một ô text (gọi là **implicit submission**: trình duyệt tìm nút submit đầu tiên trong form và coi như nó được bấm), hoặc code gọi `form.requestSubmit()`. Từ đó, trình duyệt chạy một thuật toán cố định:

1. **Xác định submitter**: nút đã gây ra việc submit (nút được click, hoặc nút submit mặc định khi nhấn Enter). Nếu form không có nút submit nào, Enter chỉ submit khi form có đúng một ô text.
2. **Kiểm tra ràng buộc (constraint validation)**, trừ khi form có `novalidate` hoặc submitter có `formnovalidate`:
   1. Với mỗi ô **được tham gia validation** (phần 5), tính trạng thái `validity`.
   2. Với mỗi ô không hợp lệ, bắn sự kiện **`invalid`** trên ô đó. Sự kiện này có thể bị hủy bằng `preventDefault()` để tắt bong bóng mặc định của ô đó.
   3. Nếu có ít nhất một ô không hợp lệ: focus vào ô lỗi đầu tiên, hiện thông báo (nếu sự kiện `invalid` không bị hủy), và **dừng hẳn**. Sự kiện `submit` không bao giờ được bắn.
3. **Bắn sự kiện `submit`** trên form. Đây là chỗ code JavaScript của bạn chạy. Nếu handler gọi `event.preventDefault()`, thuật toán **dừng ở đây**: trình duyệt không gửi gì, trang không tải lại. Đây là cách mọi ứng dụng SPA xử lý form: chặn hành vi mặc định rồi tự gửi bằng `fetch`.
4. **Dựng entry list**: danh sách các cặp `name → value` từ các ô trong form (phần 4).
5. **Mã hóa** entry list theo `enctype`.
6. **Điều hướng (navigate)**: với GET, mã hóa xong nối vào URL của `action` dạng query string và tải URL đó; với POST, gửi request có body tới `action`. Trang hiện tại bị **thay thế** bởi phản hồi của server, nên mọi state JavaScript trên trang cũ mất hết.

Một chi tiết hay bị hỏi: `form.submit()` (gọi bằng code) **bỏ qua bước 2 và 3**: không validate, không bắn sự kiện `submit`, gửi thẳng. Còn `form.requestSubmit()` chạy đầy đủ như người dùng bấm nút. Nếu muốn validation và handler `submit` của bạn chạy, dùng `requestSubmit()`.

Sơ đồ dưới đây tóm tắt thuật toán.
:::
:::en
## 3. Pressing submit: what the browser does, step by step

There are three ways a user triggers submission: clicking a submit button, pressing Enter in a text field (called **implicit submission**: the browser finds the form's first submit button and treats it as clicked), or code calling `form.requestSubmit()`. From there the browser runs a fixed algorithm:

1. **Determine the submitter**: the button that caused the submission (the clicked one, or the default submit button for Enter). If the form has no submit button, Enter only submits when the form has exactly one text field.
2. **Constraint validation**, unless the form has `novalidate` or the submitter has `formnovalidate`:
   1. For every field **taking part in validation** (section 5), compute its `validity` state.
   2. For each invalid field, fire an **`invalid`** event on it. It can be cancelled with `preventDefault()` to suppress that field's default bubble.
   3. If at least one field is invalid: focus the first invalid field, show a message (unless its `invalid` event was cancelled), and **stop completely**. The `submit` event is never fired.
3. **Fire the `submit` event** on the form. This is where your JavaScript runs. If the handler calls `event.preventDefault()`, the algorithm **stops here**: nothing is sent and the page doesn't reload. This is how every SPA handles forms: block the default and send with `fetch` instead.
4. **Build the entry list**: the `name → value` pairs from the form's fields (section 4).
5. **Encode** the entry list according to `enctype`.
6. **Navigate**: for GET, the encoded data is appended to the `action` URL as a query string and that URL is loaded; for POST, a request with a body is sent to `action`. The current page is **replaced** by the server's response, so all JavaScript state on the old page is lost.

A frequently asked detail: `form.submit()` (called from code) **skips steps 2 and 3**: no validation, no `submit` event, it sends immediately. `form.requestSubmit()` runs the full algorithm, like a user pressing the button. If you want validation and your `submit` handler to run, use `requestSubmit()`.

The diagram below summarizes the algorithm.
:::

```mermaid
flowchart TD
    A["Click submit button, Enter in a field, or requestSubmit()"] --> B["Determine submitter button"]
    B --> C{"novalidate or formnovalidate?"}
    C -- "No" --> D["Check validity of every candidate field"]
    D --> E{"Any invalid?"}
    E -- "Yes" --> F["Fire invalid on each, focus first, show message, STOP"]
    E -- "No" --> G["Fire submit event on the form"]
    C -- "Yes" --> G
    G --> H{"Handler called preventDefault?"}
    H -- "Yes" --> I["STOP, your JS sends with fetch"]
    H -- "No" --> J["Build entry list from named fields"]
    J --> K["Encode by enctype"]
    K --> L["GET: navigate to action plus query string. POST: send body to action"]
    M["form.submit() from code"] --> J
```

:::vi
## 4. Entry list: ô nào được gửi, gửi dưới dạng gì

Ở bước 4, trình duyệt duyệt qua các ô của form **theo thứ tự trong tài liệu** và quyết định ô nào được đưa vào danh sách. Quy tắc:
- Ô **phải có `name`** khác rỗng. Không có `name` thì không có key để gửi, nên bị bỏ qua.
- Ô **không được `disabled`** (kể cả khi nằm trong một `<fieldset disabled>`). Ô `readonly` thì vẫn được gửi.
- **Checkbox và radio** chỉ được gửi khi đang được chọn. Checkbox không tick thì **không gửi gì cả**, không phải gửi `false`. Nếu không có thuộc tính `value`, giá trị gửi đi là chuỗi `"on"`.
- **Nút bấm** chỉ được gửi nếu nó chính là submitter và có `name`. Nhờ vậy một form có hai nút "Lưu nháp" và "Xuất bản" cùng `name="action"` sẽ cho server biết nút nào được bấm.
- `<select multiple>` gửi một cặp cho **mỗi** lựa chọn được chọn; nhiều checkbox cùng `name` cũng vậy. Key có thể lặp lại.
- `<input type="file">` gửi nội dung file (chỉ thực sự gửi được với `multipart/form-data`).

Hãy xem một form tìm kiếm cụ thể:
:::
:::en
## 4. The entry list: which fields are sent, and in what form

In step 4 the browser walks the form's fields **in document order** and decides which go into the list. The rules:
- A field **must have a non-empty `name`**. No `name` means no key to send, so it's skipped.
- A field **must not be `disabled`** (including inside a `<fieldset disabled>`). `readonly` fields are still sent.
- **Checkboxes and radios** are only sent when checked. An unchecked checkbox sends **nothing at all**, not `false`. Without a `value` attribute, the value sent is the string `"on"`.
- **Buttons** are only sent if they're the submitter and have a `name`. That's how a form with "Save draft" and "Publish" buttons sharing `name="action"` tells the server which one was pressed.
- `<select multiple>` sends one pair for **each** selected option; several checkboxes with the same `name` do too. Keys can repeat.
- `<input type="file">` sends the file contents (only truly possible with `multipart/form-data`).

Here's a concrete search form:
:::

```html
<form action="/search" method="get">
  <input name="q" value="css grid" />
  <input id="debug" value="1" />                               <!-- no name -->
  <input name="token" value="abc" disabled />
  <input name="lang" value="vi" readonly />
  <label><input type="checkbox" name="tag" value="css" checked /> CSS</label>
  <label><input type="checkbox" name="tag" value="js" /> JS</label>
  <label><input type="checkbox" name="tag" value="html" checked /> HTML</label>
  <button name="sort" value="new">Newest</button>
  <button name="sort" value="top">Top</button>                 <!-- the user clicks this one -->
</form>
```

| Ô / Field | Có trong entry list? / In the entry list? | Lý do / Why |
|---|---|---|
| `q` | ✅ `q = css grid` | có name / has a name |
| `#debug` | ❌ | không có `name` / no `name` |
| `token` | ❌ | `disabled` |
| `lang` | ✅ `lang = vi` | `readonly` vẫn được gửi / `readonly` is still sent |
| `tag` (css) | ✅ `tag = css` | đang tick / checked |
| `tag` (js) | ❌ | không tick, không gửi gì / unchecked, sends nothing |
| `tag` (html) | ✅ `tag = html` | đang tick / checked |
| `sort` (new) | ❌ | không phải submitter / not the submitter |
| `sort` (top) | ✅ `sort = top` | là submitter / is the submitter |

:::vi
Kết quả mã hóa theo kiểu mặc định `application/x-www-form-urlencoded`, với GET được nối vào URL:

`/search?q=css+grid&lang=vi&tag=css&tag=html&sort=top`

Chú ý khoảng trắng thành `+`, và `tag` xuất hiện hai lần. Server phải được viết để đọc key lặp lại thành mảng.

**Ba kiểu `enctype`** (chỉ có ý nghĩa với POST; GET luôn dùng query string):
- `application/x-www-form-urlencoded` (mặc định): body giống hệt query string ở trên. Gọn, nhưng không chứa được file.
- `multipart/form-data`: body chia thành nhiều phần, ngăn bởi một chuỗi **boundary** ngẫu nhiên do trình duyệt sinh ra; mỗi phần có header riêng (tên ô, tên file, loại nội dung) và dữ liệu thô. Bắt buộc khi upload file.
- `text/plain`: hầu như không dùng, vì không mã hóa rõ ràng được.

**GET hay POST?**
- `method="get"`: dữ liệu nằm trên URL. Hợp cho tìm kiếm, bộ lọc: có thể bookmark, chia sẻ link, nút Back hoạt động tự nhiên. **Không dùng cho dữ liệu nhạy cảm** vì URL bị lưu vào lịch sử trình duyệt, log server, và có thể lộ qua header Referer.
- `method="post"`: dữ liệu nằm trong body. Dùng cho đăng nhập, tạo hoặc sửa dữ liệu.

Trong JavaScript, `new FormData(form)` chạy **đúng thuật toán dựng entry list này**, nên các quy tắc trên (thiếu `name`, `disabled`, checkbox không tick) áp dụng y hệt khi bạn tự gửi bằng `fetch`. Khi truyền một `FormData` làm `body` cho `fetch`, trình duyệt tự đặt header `Content-Type: multipart/form-data; boundary=...`. **Đừng tự đặt `Content-Type`** trong trường hợp này: bạn sẽ ghi đè mất phần boundary và server không đọc được body.
:::
:::en
Encoded with the default `application/x-www-form-urlencoded` and, for GET, appended to the URL (shown above).

Note the space becomes `+`, and `tag` appears twice. The server must be written to read repeated keys as an array.

**The three `enctype` values** (only meaningful for POST; GET always uses a query string):
- `application/x-www-form-urlencoded` (default): the body looks exactly like the query string above. Compact, but can't carry files.
- `multipart/form-data`: the body is split into parts separated by a random **boundary** string the browser generates; each part has its own headers (field name, file name, content type) and raw data. Required for file uploads.
- `text/plain`: almost never used, since it can't encode data unambiguously.

**GET or POST?**
- `method="get"`: data goes in the URL. Good for search and filters: bookmarkable, shareable, and the Back button works naturally. **Never for sensitive data**, since URLs end up in browser history, server logs, and may leak through the Referer header.
- `method="post"`: data goes in the body. Use it for login and for creating or changing data.

In JavaScript, `new FormData(form)` runs **exactly this entry-list algorithm**, so the rules above (missing `name`, `disabled`, unchecked checkboxes) apply just the same when you send with `fetch` yourself. When you pass a `FormData` as the `body` to `fetch`, the browser sets `Content-Type: multipart/form-data; boundary=...` for you. **Don't set `Content-Type` yourself** in that case: you'd overwrite the boundary and the server couldn't parse the body.
:::

:::vi
## 5. Constraint validation: trạng thái validity được tính thế nào

**Ô nào tham gia validation?** Không phải mọi ô. Một ô bị **loại khỏi** constraint validation nếu nó `disabled`, `readonly`, là `type="hidden"`, là nút `type="button"` hoặc `type="reset"`, hoặc nằm trong `<datalist>`. Thuộc tính `input.willValidate` cho biết ô có tham gia không. Đây là lý do ô `readonly` có `required` mà để trống vẫn không chặn submit.

**Các thuộc tính ràng buộc** và cờ tương ứng trong `input.validity`:
:::
:::en
## 5. Constraint validation: how the validity state is computed

**Which fields take part?** Not all of them. A field is **barred from** constraint validation if it's `disabled`, `readonly`, `type="hidden"`, a `type="button"` or `type="reset"` button, or inside a `<datalist>`. `input.willValidate` tells you whether a field takes part. That's why an empty `readonly` field with `required` doesn't block submission.

**Constraint attributes** and their flags in `input.validity`:
:::

| Thuộc tính / Attribute | Cờ khi vi phạm / Flag when violated | Ghi chú / Note |
|---|---|---|
| `required` | `valueMissing` | checkbox: phải tick; radio: phải chọn một trong nhóm / checkbox must be ticked; radio group must have one selected |
| `type="email"`, `type="url"` | `typeMismatch` | chỉ kiểm tra định dạng cơ bản / only a basic format check |
| `pattern` | `patternMismatch` | so khớp **toàn bộ** giá trị, như có sẵn `^...$` / matches the **whole** value, as if wrapped in `^...$` |
| `minlength`, `maxlength` | `tooShort`, `tooLong` | chỉ kiểm tra khi người dùng đã sửa giá trị / only checked after the user edits the value |
| `min`, `max` | `rangeUnderflow`, `rangeOverflow` | số, ngày / numbers, dates |
| `step` | `stepMismatch` | ví dụ `step="0.5"` từ chối 1.3 / e.g. `step="0.5"` rejects 1.3 |
| (giá trị không parse được / unparsable input) | `badInput` | ví dụ gõ chữ vào `type="number"` / e.g. letters in `type="number"` |
| `setCustomValidity('...')` | `customError` | lỗi do bạn đặt / an error you set |

:::vi
`validity.valid` là `true` khi **mọi** cờ trên đều `false`. Một chi tiết quan trọng: các ràng buộc như `pattern`, `type="email"`, `minlength` chỉ kiểm tra khi ô **có giá trị**. Ô trống thì chỉ `required` có ý kiến. Vì vậy một ô `type="email"` không có `required` để trống vẫn hợp lệ.

Theo dõi một ô `<input name="code" required pattern="[A-Z]{3}-[0-9]{2}">` khi người dùng gõ:
:::
:::en
`validity.valid` is `true` when **all** of these flags are `false`. One important detail: constraints like `pattern`, `type="email"` and `minlength` are only checked when the field **has a value**. An empty field only answers to `required`. So an empty `type="email"` field without `required` is valid.

Follow a field `<input name="code" required pattern="[A-Z]{3}-[0-9]{2}">` as the user types:
:::

| Giá trị / Value | `valueMissing` | `patternMismatch` | `valid` | `:invalid` | `:user-invalid` |
|---|---|---|---|---|---|
| `""` (vừa tải trang / page just loaded) | true | false | false | ✅ áp dụng / applies | ❌ chưa tương tác / not interacted yet |
| `"AB"` (đang gõ / typing) | false | true | false | ✅ | ❌ (tùy trình duyệt, thường sau khi rời ô / browser-dependent, usually after leaving) |
| `"AB"` (đã rời ô / after blur) | false | true | false | ✅ | ✅ |
| `"ABC-12"` | false | false | true | ❌ | ❌ |
| `"abc-12"` | false | true | false | ✅ | ✅ |

:::vi
Dòng đầu cho thấy vấn đề của `:invalid`: nó áp dụng **ngay khi trang tải**, nên mọi ô bắt buộc đã đỏ trước khi người dùng kịp gõ. Pseudo-class mới hơn `:user-invalid` chỉ áp dụng sau khi người dùng đã tương tác với ô (hoặc sau một lần thử submit). Thời điểm chính xác có thể khác nhau giữa các trình duyệt, và trình duyệt cũ có thể chưa hỗ trợ; khi đó bạn tự thêm class bằng JavaScript sau sự kiện `blur` hoặc lần submit đầu. Dòng cuối nhắc rằng `pattern` phân biệt hoa thường.

**Constraint Validation API** cho JavaScript truy cập cùng hệ thống này:
- `input.validity`: object chứa các cờ ở bảng trên.
- `input.validationMessage`: thông báo lỗi trình duyệt tạo ra, theo ngôn ngữ của trình duyệt.
- `form.checkValidity()` / `input.checkValidity()`: trả về true/false và **bắn sự kiện `invalid`** trên các ô lỗi, nhưng không hiện bong bóng.
- `form.reportValidity()`: như trên, và hiện bong bóng, focus ô lỗi đầu tiên.
- `input.setCustomValidity('...')`: bật cờ `customError` với thông báo của bạn. Ô sẽ bị coi là không hợp lệ **cho tới khi** bạn gọi lại với chuỗi rỗng. Quên xóa là lỗi kinh điển: ô bị kẹt ở trạng thái lỗi mãi mãi dù người dùng đã sửa.
- `novalidate` trên form tắt bước 2 của thuật toán submit (không bong bóng, không chặn), nhưng `validity` vẫn được tính, nên bạn tự kiểm tra trong handler `submit` và hiển thị lỗi theo thiết kế.
:::
:::en
The first row shows the problem with `:invalid`: it applies **as soon as the page loads**, so every required field is red before the user types anything. The newer `:user-invalid` pseudo-class only applies after the user has interacted with the field (or after a submit attempt). The exact timing can vary between browsers, and older browsers may lack support; then you add a class yourself in JavaScript after `blur` or the first submit. The last row is a reminder that `pattern` is case-sensitive.

The **Constraint Validation API** gives JavaScript access to the same system:
- `input.validity`: an object with the flags from the table above.
- `input.validationMessage`: the browser's error message, in the browser's language.
- `form.checkValidity()` / `input.checkValidity()`: returns true/false and **fires `invalid` events** on invalid fields, but shows no bubble.
- `form.reportValidity()`: the same, plus showing the bubble and focusing the first invalid field.
- `input.setCustomValidity('...')`: sets the `customError` flag with your message. The field stays invalid **until** you call it again with an empty string. Forgetting to clear it is the classic bug: the field is stuck in an error state forever even after the user fixes it.
- `novalidate` on the form disables step 2 of the submit algorithm (no bubbles, no blocking), but `validity` is still computed, so you check it yourself in the `submit` handler and show errors your own way.
:::

```js
const form = document.querySelector('#signup')
const password = form.elements.password
const confirm = form.elements.confirm

// Custom rule on top of built-in validation. Re-check when EITHER field changes,
// and always clear with '' when valid, or the field stays invalid forever.
function checkMatch() {
  confirm.setCustomValidity(confirm.value === password.value ? '' : 'Passwords do not match')
}
confirm.addEventListener('input', checkMatch)
password.addEventListener('input', checkMatch)

// <form id="signup" novalidate>: show errors our own way
form.addEventListener('submit', async (event) => {
  event.preventDefault()                 // stop step 6: no navigation, we send with fetch

  if (!form.checkValidity()) {           // fires 'invalid' on bad fields, no bubbles
    for (const field of form.elements) {
      if (field.willValidate && !field.validity.valid) {
        showError(field, field.validationMessage)
      }
    }
    form.querySelector(':invalid')?.focus()
    return
  }

  const submitButton = event.submitter  // the button that triggered submission
  submitButton.disabled = true          // prevent double submit
  try {
    const data = new FormData(form)     // same entry-list rules as a native submit
    const response = await fetch('/api/signup', { method: 'POST', body: data }) // no manual Content-Type!
    if (!response.ok) showServerErrors(await response.json())
  } finally {
    submitButton.disabled = false
  }
})

function showError(field, message) {
  const errorEl = document.getElementById(`${field.name}-error`)
  errorEl.textContent = message
  field.setAttribute('aria-invalid', 'true')
}
```

```css
/* Only show red borders after the user has interacted */
input:user-invalid {
  border-color: #d93025;
}
```

:::vi
## 6. Chọn đúng loại input

Thuộc tính `type` không chỉ là chuyện validation. Trên điện thoại nó quyết định **bàn phím nào hiện ra**, và trình duyệt có thể cung cấp giao diện chọn sẵn.
:::
:::en
## 6. Choosing the right input type

The `type` attribute isn't only about validation. On phones it decides **which keyboard appears**, and the browser may provide a built-in picker.
:::

| `type` | Dùng cho / Use for | Được gì / What you get |
|---|---|---|
| `email` | Email | Bàn phím có `@`, kiểm tra định dạng / Keyboard with `@`, format check |
| `tel` | Số điện thoại / Phone number | Bàn phím số, **không** kiểm tra định dạng / Numeric keypad, **no** format check |
| `url` | Đường dẫn / URL | Kiểm tra có scheme / Checks for a scheme |
| `number` | Số lượng / Quantities | Nút tăng giảm, `min`/`max`/`step` / Spinner, `min`/`max`/`step` |
| `password` | Mật khẩu / Passwords | Ẩn ký tự / Masked characters |
| `date`, `time`, `datetime-local` | Ngày giờ / Dates and times | Bộ chọn có sẵn / Native picker |
| `checkbox`, `radio` | Chọn nhiều / chọn một / Multi / single choice | |
| `file` | Upload | `accept`, `multiple` |
| `search` | Ô tìm kiếm / Search box | Nút xóa nhanh ở một số trình duyệt / Clear button in some browsers |

:::vi
Lưu ý: `type="number"` **không hợp** cho những thứ trông giống số nhưng không dùng để tính toán: số điện thoại, mã bưu chính, số thẻ, mã OTP. Giá trị của nó được hiểu như một con số, nên có thể mất số 0 đầu, bị cuộn chuột làm đổi giá trị, và chữ gõ vào gây `badInput` với `value` trả về chuỗi rỗng. Dùng `type="text"` kèm `inputmode="numeric"` để vẫn có bàn phím số.

Ngoài `type` còn có:
- **`autocomplete`**: cho trình duyệt và trình quản lý mật khẩu biết ô này là gì: `email`, `name`, `tel`, `street-address`, `current-password` (đăng nhập), `new-password` (đăng ký hoặc đổi mật khẩu), `one-time-code` (OTP). Điền đúng giúp người dùng tự điền nhanh và trình quản lý mật khẩu hoạt động chính xác.
- **`inputmode`**: chỉ đổi bàn phím mà không đổi hành vi hay validation: `numeric`, `decimal`, `email`, `tel`, `search`.
- **`<select>`**, **`<textarea>`**, **`<datalist>`** (gợi ý cho ô text).
:::
:::en
Note: `type="number"` is **not suitable** for things that look like numbers but aren't used for arithmetic: phone numbers, postal codes, card numbers, OTP codes. Its value is treated as a number, so leading zeros can vanish, scrolling the mouse can change it, and typed letters cause `badInput` with `value` returning an empty string. Use `type="text"` with `inputmode="numeric"` to still get a numeric keypad.

Beyond `type`:
- **`autocomplete`**: tells the browser and password managers what a field is: `email`, `name`, `tel`, `street-address`, `current-password` (login), `new-password` (sign-up or password change), `one-time-code` (OTP). Getting it right speeds up autofill and makes password managers work correctly.
- **`inputmode`**: changes only the keyboard, not behaviour or validation: `numeric`, `decimal`, `email`, `tel`, `search`.
- **`<select>`**, **`<textarea>`**, **`<datalist>`** (suggestions for a text field).
:::

:::vi
## 7. Sau khi gửi: phản hồi, Post/Redirect/Get và gửi trùng

Với submit truyền thống (không `preventDefault`), bước 6 làm trình duyệt **điều hướng**: phản hồi của server trở thành trang mới. Điều này sinh ra một vấn đề quen thuộc: nếu server trả về trang "Đặt hàng thành công" **trực tiếp** từ request POST, thì khi người dùng nhấn F5, trình duyệt phải gửi lại đúng request POST đó để tải lại trang, và hỏi "Xác nhận gửi lại form?". Bấm đồng ý là đặt hàng lần hai.

Giải pháp là mẫu **Post/Redirect/Get (PRG)**:
1. Trình duyệt gửi `POST /orders` với dữ liệu form.
2. Server xử lý, lưu đơn, rồi trả về **303 See Other** với header `Location: /orders/123`, thay vì trả về trang HTML.
3. Trình duyệt tự động gửi `GET /orders/123`.
4. Server trả về trang chi tiết đơn. Mục lịch sử hiện tại là một GET, nên F5 chỉ tải lại GET, không gửi lại POST.

Sơ đồ dưới đây vẽ lại trình tự đó.
:::
:::en
## 7. After sending: responses, Post/Redirect/Get and duplicate submits

With a traditional submit (no `preventDefault`), step 6 makes the browser **navigate**: the server's response becomes the new page. That creates a familiar problem: if the server returns the "Order placed" page **directly** from the POST request, then when the user presses F5 the browser must resend that same POST to reload the page, and asks "Confirm form resubmission?". Saying yes places the order twice.

The fix is the **Post/Redirect/Get (PRG)** pattern:
1. The browser sends `POST /orders` with the form data.
2. The server processes it, saves the order, and responds with **303 See Other** and a `Location: /orders/123` header instead of an HTML page.
3. The browser automatically sends `GET /orders/123`.
4. The server returns the order detail page. The current history entry is a GET, so F5 only reloads the GET and never resends the POST.

The diagram below redraws that sequence.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant S as Server
    U->>B: click Place order
    B->>B: validate, fire submit, build entry list
    B->>S: POST /orders with urlencoded body
    S->>S: save order 123
    S-->>B: 303 See Other, Location /orders/123
    B->>S: GET /orders/123
    S-->>B: 200 order page HTML
    U->>B: press F5
    B->>S: GET /orders/123 again, no resubmission
```

:::vi
Trong SPA (gửi bằng `fetch` sau `preventDefault`), không có điều hướng nên không có vấn đề F5, nhưng có vấn đề **bấm hai lần**: người dùng bấm nút lần nữa trong lúc request đầu chưa xong. Phía client, disable nút (lấy qua `event.submitter`) hoặc hiện trạng thái loading. Phía server, vì client không bao giờ đáng tin tuyệt đối, các thao tác quan trọng như thanh toán nên có idempotency key để request trùng không tạo hai bản ghi.
:::
:::en
In an SPA (sending with `fetch` after `preventDefault`) there's no navigation, so no F5 problem, but there is the **double click** problem: the user presses the button again while the first request is still running. On the client, disable the button (via `event.submitter`) or show a loading state. On the server, since the client is never fully trustworthy, important operations like payments should use an idempotency key so a duplicate request doesn't create two records.
:::

:::vi
## 8. Thực tế: validation client và server, và báo lỗi thân thiện

**Validation phía trình duyệt là để phục vụ trải nghiệm, không phải bảo mật.** Toàn bộ thuật toán ở phần 3 chạy **trên máy người dùng**: họ có thể mở DevTools xóa thuộc tính `required`, gọi `form.submit()` để bỏ qua validation, hoặc gửi request thẳng tới API bằng curl hay Postman mà không có form nào cả. Vì vậy **server luôn phải validate lại** mọi dữ liệu. Client validation giúp người dùng sửa lỗi nhanh, không phải chờ một vòng request.

Những điều làm nên một form tốt:
- **Thông báo lỗi cụ thể và gần ô lỗi**: "Mật khẩu cần ít nhất 8 ký tự" tốt hơn "Dữ liệu không hợp lệ". Liên kết đoạn lỗi với ô bằng `aria-describedby` và đánh dấu `aria-invalid="true"` để screen reader đọc được.
- **Không chỉ dùng màu đỏ** để báo lỗi; người mù màu có thể không nhận ra. Thêm chữ và icon.
- **Thời điểm báo lỗi**: không báo khi người dùng chưa gõ xong; thường kiểm tra khi rời ô (`blur`) hoặc khi submit, rồi cập nhật ngay khi họ sửa (đúng tinh thần của `:user-invalid`).
- **Chống submit hai lần** như phần 7.
- **Giữ lại dữ liệu** người dùng đã nhập khi có lỗi.
- **Lỗi từ server** (email đã tồn tại) hiển thị ngay cạnh ô tương ứng; server nên trả lỗi theo từng trường.

Trong ứng dụng React, form thường được quản lý bằng state hoặc thư viện như React Hook Form, nhưng nền tảng HTML ở bài này vẫn áp dụng nguyên vẹn; xem [Form trong React](#/frontend/junior/react-forms). Về accessibility sâu hơn, xem [Accessibility](#/frontend/middle/accessibility).
:::
:::en
## 8. In practice: client and server validation, and friendly errors

**Browser validation is for user experience, not security.** The whole section 3 algorithm runs **on the user's machine**: they can open DevTools and delete `required`, call `form.submit()` to skip validation, or send requests straight to the API with curl or Postman with no form at all. So **the server must always validate again**. Client validation helps users fix mistakes quickly without waiting for a round trip.

What makes a good form:
- **Specific errors next to the field**: "Password needs at least 8 characters" beats "Invalid input". Link the error text to the field with `aria-describedby` and mark `aria-invalid="true"` so screen readers announce it.
- **Don't rely on red alone** to signal errors; colour-blind users may miss it. Add text and an icon.
- **Timing**: don't complain before the user has finished typing; usually validate on leaving the field (`blur`) or on submit, then update immediately as they fix it (the spirit of `:user-invalid`).
- **Prevent double submits** as in section 7.
- **Keep what the user typed** when there's an error.
- **Server errors** (email already taken) appear next to the relevant field; the server should return errors per field.

In React apps, forms are usually managed with state or libraries like React Hook Form, but the HTML foundation here still applies in full; see [Forms in React](#/frontend/junior/react-forms). For deeper accessibility, see [Accessibility](#/frontend/middle/accessibility).
:::

:::vi
## 9. Lỗi hay gặp

- Thiếu `name` nên dữ liệu không được gửi; hoặc nhầm `id` là key gửi đi.
- Dùng `disabled` cho ô muốn "khóa nhưng vẫn gửi": phải dùng `readonly`.
- Server chờ `terms=false` khi checkbox không tick, trong khi trình duyệt không gửi gì cả.
- Dùng `placeholder` thay cho `label`.
- Nút trong form quên `type="button"`, bấm "Hủy" lại submit.
- Dùng `type="number"` cho số điện thoại, mã OTP.
- Gọi `form.submit()` rồi ngạc nhiên vì validation và handler `submit` không chạy; dùng `requestSubmit()`.
- `setCustomValidity` mà quên gọi lại với chuỗi rỗng, ô bị kẹt ở trạng thái lỗi.
- Tự đặt `Content-Type` khi gửi `FormData` bằng `fetch`, làm mất boundary.
- Xử lý submit bằng sự kiện `click` của nút thay vì sự kiện `submit` của form (mất Enter); quên `preventDefault()` nên trang tải lại.
- Chỉ validate ở client; dùng `method="get"` cho form đăng nhập; không dùng PRG nên F5 gửi lại form.
:::
:::en
## 9. Common mistakes

- Missing `name`, so the data isn't sent; or assuming `id` is the submitted key.
- Using `disabled` for a field that should be "locked but still sent": use `readonly`.
- The server expecting `terms=false` for an unchecked checkbox, when the browser sends nothing.
- Using `placeholder` instead of `label`.
- Buttons in a form without `type="button"`, so "Cancel" submits.
- `type="number"` for phone numbers or OTP codes.
- Calling `form.submit()` and being surprised that validation and the `submit` handler don't run; use `requestSubmit()`.
- `setCustomValidity` without clearing it with an empty string, leaving the field stuck invalid.
- Setting `Content-Type` manually when sending `FormData` with `fetch`, losing the boundary.
- Handling submission on the button's `click` instead of the form's `submit` (losing Enter); forgetting `preventDefault()` so the page reloads.
- Validating only on the client; `method="get"` for a login form; no PRG, so F5 resubmits the form.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Đã validate ở trình duyệt rồi, có cần validate ở server không? / If the browser validates, do you still need server validation?</summary>

:::vi
Bắt buộc phải có. Validation ở trình duyệt chạy trên máy người dùng và chỉ để cải thiện trải nghiệm, giúp người dùng thấy lỗi ngay. Nó không phải hàng rào bảo mật: ai cũng có thể sửa HTML trong DevTools, gọi `form.submit()` để bỏ qua bước validate, hoặc gọi thẳng API bằng Postman hay curl mà không đi qua form. Server phải coi mọi dữ liệu đầu vào là không đáng tin và kiểm tra lại toàn bộ, sau đó trả lỗi theo từng trường để client hiển thị.
:::
:::en
Absolutely. Browser validation runs on the user's machine and only improves the experience by showing errors immediately. It's not a security barrier: anyone can edit the HTML in DevTools, call `form.submit()` to skip validation, or call the API directly with Postman or curl without any form. The server must treat all input as untrusted and validate everything again, then return per-field errors for the client to display.
:::

</details>

<details>
<summary>Q2. Mô tả những gì xảy ra từ lúc bấm nút submit tới lúc request được gửi. / Describe what happens from pressing submit to the request being sent.</summary>

:::vi
Trình duyệt xác định submitter, rồi nếu không có `novalidate` thì kiểm tra validity của mọi ô tham gia validation; ô nào lỗi sẽ nhận sự kiện `invalid`, trình duyệt focus ô lỗi đầu tiên, hiện thông báo và dừng, sự kiện `submit` không được bắn. Nếu mọi ô hợp lệ, trình duyệt bắn `submit` trên form; nếu handler gọi `preventDefault` thì dừng, đó là chỗ SPA tự gửi bằng fetch. Nếu không, trình duyệt dựng entry list từ các ô có `name`, không `disabled`, checkbox đang tick và nút submitter, mã hóa theo `enctype`, rồi với GET thì điều hướng tới URL có query string, với POST thì gửi body. Trang hiện tại bị thay bằng phản hồi. Lưu ý `form.submit()` bỏ qua validation và sự kiện `submit`, còn `requestSubmit()` thì không.
:::
:::en
The browser determines the submitter, then, unless there's `novalidate`, checks the validity of every participating field; invalid fields get an `invalid` event, the browser focuses the first one, shows a message and stops, and `submit` never fires. If all are valid, it fires `submit` on the form; if the handler calls `preventDefault`, it stops, which is where SPAs send with fetch. Otherwise it builds the entry list from fields that have a `name`, aren't `disabled`, checked checkboxes and the submitter button, encodes it by `enctype`, then for GET navigates to the URL with a query string, and for POST sends a body. The current page is replaced by the response. Note `form.submit()` skips validation and the `submit` event, while `requestSubmit()` doesn't.
:::

</details>

<details>
<summary>Q3. Một ô trong form không xuất hiện trong dữ liệu server nhận được. Bạn kiểm tra gì? / A form field is missing from the data the server receives. What do you check?</summary>

:::vi
Tôi kiểm tra theo quy tắc dựng entry list: ô có thuộc tính `name` chưa, vì `id` không phải key gửi đi; ô có bị `disabled` không, kể cả do nằm trong `fieldset disabled`, nếu muốn khóa mà vẫn gửi thì dùng `readonly`; nếu là checkbox hay radio thì có đang được chọn không, vì không tick thì không gửi gì; ô có nằm trong thẻ `form` hoặc có thuộc tính `form` trỏ đúng không. Nếu là upload file thì form phải là POST với `multipart/form-data`, và khi gửi `FormData` bằng fetch thì không được tự đặt `Content-Type`. Cuối cùng tôi xem tab Network, phần Payload, để thấy chính xác trình duyệt đã gửi gì.
:::
:::en
I check against the entry-list rules: does the field have a `name`, since `id` isn't the submitted key; is it `disabled`, including via a `fieldset disabled`, and if it should be locked but still sent, use `readonly`; if it's a checkbox or radio, is it checked, since unchecked sends nothing; is it inside the `form` element or does its `form` attribute point to the right form. For file uploads, the form must be POST with `multipart/form-data`, and when sending `FormData` via fetch you mustn't set `Content-Type` yourself. Finally I look at the Payload in the Network panel to see exactly what the browser sent.
:::

</details>

<details>
<summary>Q4. Vì sao label quan trọng? placeholder có thay được không? / Why do labels matter, and can a placeholder replace one?</summary>

:::vi
Label cho ô nhập một cái tên mà screen reader đọc được, và khi liên kết đúng bằng `for`/`id` hoặc bọc input bên trong thì click vào chữ cũng focus vào ô, vùng bấm lớn hơn, nhất là với checkbox và radio. Placeholder không thay được: nó biến mất khi người dùng bắt đầu gõ nên họ quên mất ô để nhập gì, thường tương phản thấp, và không phải công nghệ hỗ trợ nào cũng đọc nó như tên ô. Placeholder chỉ nên dùng cho ví dụ định dạng.
:::
:::en
A label gives the field a name screen readers can announce, and when linked properly via `for`/`id` or by wrapping the input, clicking the text focuses the field, giving a bigger target, especially for checkboxes and radios. A placeholder can't replace it: it disappears once the user starts typing so they forget what the field is for, it's often low contrast, and not all assistive technology announces it as the field's name. Placeholders are only for format examples.
:::

</details>

<details>
<summary>Q5. Làm sao kiểm tra "nhập lại mật khẩu" khớp mà vẫn dùng validation có sẵn? / How do you validate "confirm password" while still using built-in validation?</summary>

:::vi
Tôi dùng Constraint Validation API. Lắng nghe sự kiện `input` trên cả hai ô; nếu giá trị khác nhau thì gọi `setCustomValidity('Mật khẩu không khớp')` trên ô nhập lại, nếu khớp thì gọi `setCustomValidity('')`. Việc gọi với chuỗi rỗng là bắt buộc, vì cờ `customError` chỉ tắt khi đó; quên thì ô bị kẹt ở trạng thái lỗi. Khi có lỗi tùy chỉnh, trình duyệt coi ô là invalid giống mọi lỗi khác: chặn submit, `:invalid` áp dụng, `checkValidity()` trả về false.
:::
:::en
I use the Constraint Validation API. Listen to `input` on both fields; if the values differ, call `setCustomValidity('Passwords do not match')` on the confirm field, and if they match, call `setCustomValidity('')`. Calling it with an empty string is mandatory, since that's the only way the `customError` flag clears; forget it and the field stays stuck invalid. With a custom error set, the browser treats the field as invalid like any other: it blocks submission, `:invalid` applies, and `checkValidity()` returns false.
:::

</details>

<details>
<summary>Q6. Sau khi đặt hàng, người dùng nhấn F5 và trình duyệt hỏi gửi lại form. Vì sao và sửa thế nào? / After ordering, the user presses F5 and the browser asks to resubmit the form. Why, and how do you fix it?</summary>

:::vi
Vì trang hiện tại là phản hồi trực tiếp của request POST, nên tải lại trang nghĩa là gửi lại đúng POST đó, có thể tạo đơn thứ hai. Cách sửa là mẫu Post/Redirect/Get: server xử lý POST xong trả về 303 kèm `Location` trỏ tới trang kết quả, trình duyệt tự gửi GET tới đó, nên mục lịch sử hiện tại là GET và F5 chỉ tải lại GET. Ngoài ra server nên có idempotency key cho thao tác quan trọng, và phía client disable nút khi đang gửi để tránh bấm hai lần.
:::
:::en
Because the current page is the direct response to a POST, so reloading means resending that POST, possibly creating a second order. The fix is Post/Redirect/Get: after handling the POST, the server returns 303 with a `Location` pointing to a result page, the browser automatically GETs it, so the current history entry is a GET and F5 only repeats the GET. The server should also use an idempotency key for important operations, and the client should disable the button while sending to prevent double clicks.
:::

</details>

:::vi
## 11. Tóm tắt

- Mỗi ô cần `name` (để vào entry list) và `label` thật (để dùng được); `<button>` trong form mặc định là submit.
- Submit: xác định submitter → validate (sự kiện `invalid`, dừng nếu lỗi) → sự kiện `submit` (dừng nếu `preventDefault`) → dựng entry list → mã hóa → điều hướng. `form.submit()` bỏ qua validate và `submit`, `requestSubmit()` thì không.
- Entry list chỉ gồm ô có `name`, không `disabled`, checkbox/radio đang chọn, và nút submitter; `FormData` dùng cùng quy tắc.
- GET nối query string, POST gửi body; upload cần `multipart/form-data`; đừng tự đặt `Content-Type` cho `FormData`.
- `validity` gồm các cờ như `valueMissing`, `patternMismatch`, `customError`; ô `disabled`/`readonly` không tham gia; `setCustomValidity('')` để xóa lỗi; `:user-invalid` cho thời điểm báo lỗi thân thiện.
- Post/Redirect/Get chống gửi lại khi F5; client validation vì trải nghiệm, server validation vì bảo mật.
:::
:::en
## 11. Summary

- Every field needs a `name` (to enter the entry list) and a real `label` (to be usable); `<button>` in a form defaults to submit.
- Submission: determine submitter → validate (`invalid` events, stop on error) → `submit` event (stop on `preventDefault`) → build entry list → encode → navigate. `form.submit()` skips validation and `submit`; `requestSubmit()` doesn't.
- The entry list only includes fields with a `name`, not `disabled`, checked checkboxes/radios and the submitter button; `FormData` uses the same rules.
- GET appends a query string, POST sends a body; uploads need `multipart/form-data`; don't set `Content-Type` yourself for `FormData`.
- `validity` holds flags like `valueMissing`, `patternMismatch`, `customError`; `disabled`/`readonly` fields don't participate; `setCustomValidity('')` clears errors; `:user-invalid` gives friendly error timing.
- Post/Redirect/Get prevents resubmission on F5; client validation for experience, server validation for security.
:::
