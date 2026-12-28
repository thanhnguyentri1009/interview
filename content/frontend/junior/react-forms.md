---
title_vi: "Form trong React: controlled, uncontrolled, React Hook Form"
title_en: "Forms in React: controlled, uncontrolled, React Hook Form"
summary_vi: Form là nơi giao diện gặp dữ liệu người dùng, và cũng là nơi dễ sinh bug nhất. Bài này đi từng bước qua chu trình một phím gõ trong controlled input (DOM đổi, sự kiện, setState, render, React ghi đè lại DOM) và trong uncontrolled input, cách React Hook Form lưu giá trị ngoài state để tránh render, luồng handleSubmit với Zod, form action của React 19, cùng validate, submit và accessibility.
summary_en: Forms are where the UI meets user data, and where bugs breed most easily. This walks step by step through the cycle of one keystroke in a controlled input (DOM changes, event, setState, render, React writes the DOM back) and in an uncontrolled input, how React Hook Form keeps values outside state to avoid renders, the handleSubmit flow with Zod, React 19 form actions, plus validation, submission and accessibility.
tags: react, forms, validation, interview
---

:::vi
## 1. Vấn đề cần giải quyết

Một form đăng ký "đơn giản" thực ra phải lo rất nhiều thứ:

- Giữ giá trị của từng trường, kể cả checkbox, select, file.
- Validate: bắt buộc, định dạng email, mật khẩu đủ mạnh, hai mật khẩu khớp nhau.
- Hiển thị lỗi **đúng lúc**: không la lỗi khi người dùng chưa kịp gõ, nhưng báo rõ khi họ rời trường hoặc bấm submit.
- Trạng thái submit: vô hiệu hoá nút, hiện loading, chặn gửi hai lần.
- Hiển thị lỗi từ server (email đã tồn tại) đúng cạnh trường liên quan.
- Accessibility: label gắn đúng input, lỗi được đọc bởi screen reader.

HTML đã có sẵn form và validation cơ bản (xem [form HTML](#/frontend/fresher/html-forms)). Trong React, câu hỏi đầu tiên là: **ai giữ giá trị của input, React hay DOM?** Một thẻ `<input>` trong trình duyệt **luôn** có giá trị riêng của nó trong DOM, cập nhật ngay khi người dùng gõ, dù React có muốn hay không. Vấn đề là React có "giành quyền" quyết định giá trị đó hay để mặc DOM. Đó là sự khác nhau giữa controlled và uncontrolled, và hiểu chu trình bên dưới sẽ giải thích gần như mọi cảnh báo và bug form bạn gặp.
:::
:::en
## 1. The problem

A "simple" sign-up form actually has to handle a lot:

- Holding each field's value, including checkboxes, selects and files.
- Validation: required, email format, strong password, matching passwords.
- Showing errors **at the right time**: not shouting before the user has typed, but clearly when they leave a field or submit.
- Submit state: disable the button, show loading, prevent double submits.
- Showing server errors (email already taken) next to the relevant field.
- Accessibility: labels tied to inputs, errors announced by screen readers.

HTML already has forms and basic validation (see [HTML forms](#/frontend/fresher/html-forms)). In React the first question is: **who holds the input's value, React or the DOM?** A browser `<input>` **always** has its own value in the DOM, updated the instant the user types, whether React likes it or not. The question is whether React "takes over" deciding that value or leaves the DOM alone. That's the difference between controlled and uncontrolled, and understanding the cycle underneath explains almost every form warning and bug you'll meet.
:::

:::vi
## 2. Controlled input: chu trình của một phím gõ

Với **controlled input**, giá trị nằm trong **state của React**. Input nhận `value` từ state và báo thay đổi qua `onChange`; React là nguồn sự thật duy nhất. Khi người dùng gõ chữ "a" vào ô email đang có giá trị `"b"`, chuyện sau xảy ra:

1. **Trình duyệt sửa DOM trước.** Trình duyệt chèn ký tự vào ô, `input.value` trong DOM trở thành `"ba"`. React chưa hề biết gì.
2. **Trình duyệt phát sự kiện `input`.** Sự kiện nổi bọt (bubble) lên tới **root** của ứng dụng React, nơi React gắn sẵn một listener chung cho mọi sự kiện (event delegation, từ React 17 gắn ở root container thay vì `document`).
3. **React gọi `onChange` của bạn** với một SyntheticEvent. Lưu ý: `onChange` của React tương ứng với sự kiện `input` gốc, chạy **mỗi phím**, khác với sự kiện `change` gốc của HTML chỉ chạy khi rời ô.
4. **Handler gọi `setForm(...)`**, xếp lịch một lần render với email `"ba"`. Vì đây là sự kiện rời rạc (discrete event) như gõ phím, React xử lý cập nhật này với độ ưu tiên cao, đồng bộ ngay sau handler.
5. **React render lại component** chứa state, tạo ra element `<input value="ba">`.
6. **Commit:** React so `value` mới với giá trị trong DOM. Đã giống nhau (`"ba"`), nên không cần ghi gì.
7. **Bước "khôi phục giá trị controlled":** sau khi xử lý sự kiện, React đảm bảo DOM khớp với prop `value` cuối cùng. Nếu state **không** đổi theo, React **ghi đè DOM về giá trị cũ**.

Bước 7 là chìa khóa. Nó giải thích ba hiện tượng:
- **Có `value` mà không có `onChange` thì không gõ được:** DOM đổi ở bước 1, nhưng state không đổi, nên ở bước 7 React đặt lại giá trị cũ. Người dùng thấy như ô bị "đóng băng". React cảnh báo trường hợp này; nếu cố ý chỉ đọc thì dùng `readOnly`.
- **Lọc input được:** handler chỉ chấp nhận chữ số, gõ "a" thì không `setState`, React đặt lại DOM, chữ "a" biến mất. Bảng sau code minh họa.
- **Con trỏ nhảy về cuối:** nếu handler biến đổi giá trị (ví dụ tự chèn dấu chấm phân cách hàng nghìn), giá trị React ghi vào DOM khác giá trị người dùng vừa gõ, và việc gán `input.value` bằng code thường đưa con trỏ về cuối ô. Tương tự nếu bạn cập nhật state **sau một `await`**: giữa chừng React đã khôi phục giá trị cũ, rồi mới nhận giá trị mới, gây mất ký tự hoặc nhảy con trỏ. Luôn cập nhật state của input **đồng bộ** trong handler.

**Chi phí:** mỗi phím là một lần render component giữ state cộng toàn bộ cây con của nó. Form nhỏ thì không đáng kể; form lớn (hàng chục trường, có trường nặng) có thể bị giật nếu cả form render lại mỗi phím.

Cuối cùng, `value` không được chuyển từ `undefined` sang có giá trị. Với `value={undefined}`, React coi input là uncontrolled (không giành quyền); khi `value` có giá trị, React bắt đầu giành quyền, và nó cảnh báo việc đổi chế độ giữa chừng vì hành vi không còn rõ ràng. Hãy khởi tạo bằng chuỗi rỗng.
:::
:::en
## 2. Controlled inputs: the cycle of one keystroke

With a **controlled input**, the value lives in **React state**. The input gets `value` from state and reports changes via `onChange`; React is the single source of truth. When the user types "a" into an email field currently holding `"b"`, this happens:

1. **The browser changes the DOM first.** It inserts the character, and the DOM's `input.value` becomes `"ba"`. React knows nothing yet.
2. **The browser fires an `input` event.** It bubbles up to the React app's **root**, where React has attached one shared listener for all events (event delegation; since React 17 on the root container rather than `document`).
3. **React calls your `onChange`** with a SyntheticEvent. Note: React's `onChange` maps to the native `input` event, firing **on every keystroke**, unlike HTML's native `change` event that fires only when leaving the field.
4. **The handler calls `setForm(...)`**, scheduling a render with email `"ba"`. Because typing is a discrete event, React processes this update at high priority, synchronously right after the handler.
5. **React re-renders the component** holding the state, producing an `<input value="ba">` element.
6. **Commit:** React compares the new `value` with the DOM's value. They already match (`"ba"`), so nothing needs writing.
7. **The "restore controlled value" step:** after handling the event, React makes sure the DOM matches the final `value` prop. If state **didn't** change accordingly, React **writes the old value back into the DOM**.

Step 7 is the key. It explains three phenomena:
- **`value` without `onChange` can't be typed into:** the DOM changes in step 1, state doesn't, so in step 7 React restores the old value. The user sees a "frozen" field. React warns about this; if it's meant to be read-only, use `readOnly`.
- **Filtering input works:** a handler that only accepts digits doesn't `setState` when "a" is typed, React restores the DOM, and the "a" disappears. The table after the code illustrates it.
- **The caret jumps to the end:** if the handler transforms the value (say, auto-inserting thousands separators), the value React writes to the DOM differs from what the user just typed, and setting `input.value` from code usually moves the caret to the end. Likewise if you update state **after an `await`**: React has already restored the old value in between, then gets the new one later, causing lost characters or caret jumps. Always update an input's state **synchronously** in the handler.

**Cost:** every keystroke renders the component holding the state plus its whole subtree. Negligible for small forms; large forms (dozens of fields, some expensive) can lag if the entire form re-renders on each key.

Finally, `value` must not switch from `undefined` to a defined value. With `value={undefined}`, React treats the input as uncontrolled (it doesn't take over); once `value` is defined, React starts taking over, and it warns about switching modes midway because the behaviour is no longer well defined. Initialize with an empty string.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant D as DOM input
    participant R as React root listener
    participant C as Component
    U->>D: types a
    D->>D: value becomes ba (native)
    D->>R: input event bubbles to root
    R->>C: onChange with SyntheticEvent
    C->>C: setForm with email ba
    C->>C: re-render, value is ba
    R->>D: restore step, DOM already equals ba
    Note over R,D: if state had not changed, React would write b back into the DOM
```

```jsx
// Digits-only input: rejected keystrokes are reverted by React's restore step
function PhoneInput() {
  const [phone, setPhone] = useState('')
  return (
    <input
      inputMode="numeric"
      value={phone}
      onChange={(e) => {
        const next = e.target.value
        if (/^\d*$/.test(next)) setPhone(next) // otherwise: no setState -> DOM reverted
      }}
    />
  )
}
```

| Phím / Key | DOM sau bước 1 / DOM after step 1 | `setPhone`? | State | DOM sau bước 7 / DOM after step 7 |
|---|---|---|---|---|
| `0` | `"0"` | ✅ | `"0"` | `"0"` |
| `9` | `"09"` | ✅ | `"09"` | `"09"` |
| `a` | `"09a"` | ❌ | `"09"` | `"09"` (React ghi đè / React overwrites) |
| `1` | `"091"` | ✅ | `"091"` | `"091"` |

:::vi
Ví dụ đầy đủ dưới đây là một form đăng ký controlled viết tay: một object state cho mọi trường, một handler chung đọc `name` của input, validate khi submit, và gắn lỗi server vào đúng trường. Đây là phiên bản người phỏng vấn hay yêu cầu viết.
:::
:::en
The full example below is a hand-written controlled sign-up form: one state object for every field, a shared handler reading the input's `name`, validation on submit, and server errors attached to the right field. It's the version interviewers often ask you to write.
:::

```jsx
function SignupForm() {
  const [form, setForm] = useState({ email: '', password: '', agree: false })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  function handleChange(e) {
    const { name, value, type, checked } = e.target
    setForm((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }))
  }

  function validate(values) {
    const errs = {}
    if (!/^\S+@\S+\.\S+$/.test(values.email)) errs.email = 'Invalid email'
    if (values.password.length < 8) errs.password = 'At least 8 characters'
    if (!values.agree) errs.agree = 'You must accept the terms'
    return errs
  }

  async function handleSubmit(e) {
    e.preventDefault() // stop the browser's full-page form submission
    const errs = validate(form)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    setSubmitting(true)
    try {
      await api('/signup', { method: 'POST', body: JSON.stringify(form) })
    } catch (err) {
      if (err.status === 409) setErrors({ email: 'Email already registered' })
      else setErrors({ form: 'Something went wrong, please try again' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" value={form.email} onChange={handleChange}
        aria-invalid={!!errors.email} aria-describedby="email-error" />
      {errors.email && <p id="email-error" role="alert">{errors.email}</p>}

      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" value={form.password} onChange={handleChange} />
      {errors.password && <p role="alert">{errors.password}</p>}

      <label>
        <input name="agree" type="checkbox" checked={form.agree} onChange={handleChange} /> I agree
      </label>

      {errors.form && <p role="alert">{errors.form}</p>}
      <button type="submit" disabled={submitting}>{submitting ? 'Signing up…' : 'Sign up'}</button>
    </form>
  )
}
```

:::vi
## 3. Uncontrolled input: React đứng ngoài

Với **uncontrolled input**, **DOM tự giữ giá trị** như HTML thuần. Chu trình một phím gõ chỉ còn bước 1 và 2 ở trên: trình duyệt sửa DOM, phát sự kiện, và nếu bạn không gắn handler nào thì React không làm gì cả. Không setState, không render. Bạn chỉ đọc giá trị khi cần (thường là lúc submit) qua `ref` hoặc `FormData`.

Giá trị ban đầu đặt bằng `defaultValue` / `defaultChecked`. React chỉ ghi giá trị này vào DOM **lúc mount**. Đổi `defaultValue` ở lần render sau **không** cập nhật ô, vì từ lúc đó DOM là chủ. Muốn reset form uncontrolled về dữ liệu mới (ví dụ chọn bản ghi khác để sửa), đổi `key` của form để React unmount và mount lại, hoặc gọi `formElement.reset()`.

**`new FormData(form)` thu thập những gì?** Trình duyệt duyệt các phần tử của form theo thứ tự trong tài liệu và lấy những phần tử: có thuộc tính `name`, **không** bị `disabled`; checkbox và radio chỉ được lấy khi đang được chọn (checkbox không chọn thì **không có mặt** trong FormData, không phải `false`); `<input type="file">` cho ra object `File`; `<select multiple>` và nhiều checkbox cùng tên cho ra nhiều giá trị, đọc bằng `getAll`. Mọi giá trị khác là chuỗi, nên số phải tự chuyển kiểu.

Ưu điểm: ít code, không render lại khi gõ, dễ tích hợp thư viện không phải React. **Bắt buộc** với `<input type="file">`: vì lý do bảo mật, JS không được đặt giá trị cho ô chọn file (nếu không, trang có thể tự chọn một file trên máy bạn), nên không thể điều khiển bằng `value`. Nhược điểm: khó validate tức thì, khó format khi gõ, khó làm logic phụ thuộc giữa các trường.
:::
:::en
## 3. Uncontrolled inputs: React stays out of it

With an **uncontrolled input**, **the DOM holds the value**, like plain HTML. A keystroke's cycle is just steps 1 and 2 above: the browser changes the DOM and fires the event, and if you attach no handler, React does nothing. No setState, no render. You read the value when needed (usually on submit) through a `ref` or `FormData`.

The initial value uses `defaultValue` / `defaultChecked`. React writes it to the DOM **only at mount**. Changing `defaultValue` on a later render does **not** update the field, because from then on the DOM is in charge. To reset an uncontrolled form to new data (e.g. picking another record to edit), change the form's `key` so React unmounts and remounts it, or call `formElement.reset()`.

**What does `new FormData(form)` collect?** The browser walks the form's elements in document order and takes those that have a `name` and are **not** `disabled`; checkboxes and radios only when checked (an unchecked checkbox is **absent** from FormData, not `false`); `<input type="file">` yields `File` objects; `<select multiple>` and several same-named checkboxes yield multiple values, read with `getAll`. Every other value is a string, so numbers need converting yourself.

Pros: less code, no re-render on typing, easy integration with non-React libraries. **Required** for `<input type="file">`: for security, JS can't set a file input's value (otherwise a page could pick a file from your disk), so it can't be controlled with `value`. Cons: hard to validate as you type, format while typing, or build dependencies between fields.
:::

```jsx
function QuickSearch({ onSearch }) {
  function handleSubmit(e) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    onSearch(String(data.get('q') ?? ''))
    data.get('newsletter') // 'on' if checked, null if unchecked: never false
  }
  return (
    <form onSubmit={handleSubmit}>
      <input name="q" defaultValue="" placeholder="Search…" />
      <label><input name="newsletter" type="checkbox" /> Newsletter</label>
      <input name="avatar" type="file" accept="image/*" /> {/* file inputs are always uncontrolled */}
      <button>Search</button>
    </form>
  )
}

// Reset an uncontrolled edit form when the record changes: new key -> remount -> new defaultValue
<EditUserForm key={user.id} user={user} />
```

:::vi
### So sánh

Bảng dưới tóm tắt hai cách. Tiêu chí quan trọng nhất là: bạn có cần **phản ứng với từng phím gõ** (validate tức thì, format, bật tắt trường khác) không. Có thì controlled; chỉ cần giá trị lúc submit thì uncontrolled là đủ.
:::
:::en
### Comparison

The table below summarizes the two approaches. The most important criterion: do you need to **react to every keystroke** (live validation, formatting, toggling other fields)? If so, controlled; if you only need values at submit, uncontrolled is enough.
:::

| | Controlled | Uncontrolled |
|---|---|---|
| Nguồn sự thật / Source of truth | State React / React state | DOM |
| Đặt giá trị / Setting the value | `value` + `onChange` | `defaultValue` (chỉ lúc mount / mount only), đọc qua `ref`/`FormData` / read via `ref`/`FormData` |
| Mỗi phím gõ / Per keystroke | Sự kiện + setState + render + khôi phục / event + setState + render + restore | Chỉ DOM đổi / DOM only |
| Validate tức thì, format / Live validation, formatting | Dễ / Easy | Khó / Hard |
| Reset về dữ liệu mới / Reset to new data | `setState` | Đổi `key` hoặc `form.reset()` / Change `key` or `form.reset()` |
| Phù hợp / Good for | Form có logic phức tạp / Forms with complex logic | Form đơn giản, file input, form lớn cần hiệu năng / Simple forms, file inputs, large performance-sensitive forms |

:::vi
## 4. React Hook Form: giá trị nằm ngoài state

Tự viết như phần 2 ổn với form nhỏ, nhưng form thật nhanh chóng cần: theo dõi trường nào đã chạm (touched), trường nào đã sửa (dirty), validate khi rời trường, mảng trường động, lỗi từ server, focus vào trường lỗi đầu tiên... **React Hook Form (RHF)** giải quyết những việc đó, và điểm đặc biệt là **cách nó tránh render**:

1. **`register('email')` trả về `{ name, ref, onChange, onBlur }`** để bạn rải vào `<input>`. Input vẫn là uncontrolled.
2. **Qua `ref`, RHF giữ tham chiếu tới phần tử DOM** trong một kho nội bộ (một object JS bình thường do RHF quản lý, không phải React state). Giá trị form cũng nằm trong kho này.
3. **Khi gõ phím**, `onChange` của RHF đọc `event.target.value`, ghi vào kho, và nếu `mode` yêu cầu thì chạy validate cho trường đó. Ghi vào kho **không** gây render.
4. **Chỉ render khi cần.** `formState` là một Proxy: RHF ghi nhận bạn đã *đọc* những thuộc tính nào (`errors`, `isDirty`, `isSubmitting`...) và chỉ render lại component khi chính những giá trị đó thay đổi. Gõ vào ô email mà lỗi không đổi thì không có render nào. Muốn theo dõi giá trị một trường để hiển thị (ví dụ đếm ký tự) thì dùng `watch`/`useWatch`, và chỉ component đó render theo.

Nhờ vậy form 50 trường gõ vẫn mượt, vì mỗi phím chỉ cập nhật một object JS. Các tính năng khác:
- Thời điểm validate qua `mode`: `onSubmit` (mặc định), `onBlur`, `onChange`, `onTouched` (lần đầu validate khi rời trường, sau đó validate mỗi phím), `all`.
- `Controller` / `useController` để bọc component UI chỉ hỗ trợ controlled (date picker, select của thư viện UI). Với các trường này, RHF đưa `value` và `onChange` cho component như controlled input.
- `useFieldArray` cho danh sách trường động (nhiều số điện thoại, nhiều dòng sản phẩm), giữ id ổn định cho mỗi dòng để React không nhầm khi thêm xoá.
- `setError` để gắn lỗi từ server vào đúng trường.

Các lựa chọn khác: Formik (phổ biến trước đây, controlled nên render mỗi phím), TanStack Form. Ý tưởng chung giống nhau.
:::
:::en
## 4. React Hook Form: values live outside state

Hand-rolling like section 2 is fine for small forms, but real forms quickly need: which fields were touched, which are dirty, validate on blur, dynamic field arrays, server errors, focusing the first invalid field... **React Hook Form (RHF)** handles all of that, and what's special is **how it avoids renders**:

1. **`register('email')` returns `{ name, ref, onChange, onBlur }`** for you to spread onto `<input>`. The input stays uncontrolled.
2. **Through the `ref`, RHF keeps a reference to the DOM element** in an internal store (a plain JS object managed by RHF, not React state). The form values live in that store too.
3. **On each keystroke**, RHF's `onChange` reads `event.target.value`, writes it into the store, and if `mode` requires, validates that field. Writing to the store does **not** cause a render.
4. **Render only when needed.** `formState` is a Proxy: RHF records which properties you *read* (`errors`, `isDirty`, `isSubmitting`...) and only re-renders the component when those particular values change. Typing in the email field without the error changing triggers no render. To display a field's value live (say, a character count), use `watch`/`useWatch`, and only that component re-renders.

That's why a 50-field form still types smoothly: each keystroke only updates a JS object. Other features:
- Validation timing via `mode`: `onSubmit` (default), `onBlur`, `onChange`, `onTouched` (first validation on blur, then on every keystroke), `all`.
- `Controller` / `useController` wrap UI components that only support controlled mode (date pickers, UI-library selects). For these, RHF passes `value` and `onChange` to the component like a controlled input.
- `useFieldArray` handles dynamic lists of fields (several phone numbers, order lines), keeping a stable id per row so React doesn't get confused on add/remove.
- `setError` attaches server errors to the right field.

Alternatives: Formik (popular earlier; controlled, so it renders per keystroke), TanStack Form. The ideas are the same.
:::

:::vi
## 5. Luồng submit với React Hook Form và Zod

**Zod** là thư viện khai báo schema validate dữ liệu lúc chạy. TypeScript chỉ kiểm tra kiểu lúc biên dịch rồi biến mất (xem [TypeScript cơ bản](#/frontend/junior/typescript-basics)), còn dữ liệu người dùng gõ vào chỉ có lúc chạy, nên cần một thứ kiểm tra lúc chạy. Kết hợp qua `@hookform/resolvers`, ta có một schema làm **cả validate lẫn kiểu TypeScript** (`z.infer`), và có thể dùng lại schema đó ở backend (xem [validate hai phía](#/fullstack/junior/shared-validation)).

Khi người dùng bấm submit, `handleSubmit(onSubmit)` chạy theo thứ tự như sơ đồ dưới:

1. Gọi `preventDefault()` để trình duyệt không tải lại trang.
2. Đọc toàn bộ giá trị từ kho nội bộ.
3. Gọi **resolver**: `zodResolver` chạy schema trên giá trị. Zod trả về danh sách lỗi, mỗi lỗi có `path` (ví dụ `['confirm']`) và `message`. Resolver đổi danh sách đó thành object lỗi theo tên trường.
4. **Có lỗi:** ghi vào `formState.errors` (gây render để hiện lỗi), và mặc định **focus vào trường lỗi đầu tiên** qua `ref` đã đăng ký. `onSubmit` không được gọi.
5. **Không lỗi:** đặt `isSubmitting = true`, gọi `onSubmit(values)` với giá trị **đã qua schema** (nếu schema có biến đổi như `trim` hay ép kiểu số thì bạn nhận giá trị đã biến đổi), chờ nếu nó trả về Promise, rồi đặt `isSubmitting = false` và `isSubmitSuccessful`.
6. Nếu server báo lỗi, bạn gọi `setError` trong `onSubmit` để đưa lỗi về đúng trường.

Vì `isSubmitting` bật trong suốt lúc `onSubmit` đang chờ, chỉ cần `disabled={isSubmitting}` là chặn được double submit ở phía giao diện.
:::
:::en
## 5. The submit flow with React Hook Form and Zod

**Zod** is a library for declaring schemas that validate data at run time. TypeScript only checks types at compile time and then disappears (see [TypeScript basics](#/frontend/junior/typescript-basics)), while user input only exists at run time, so you need something that checks at run time. Combined through `@hookform/resolvers`, one schema provides **both validation and the TypeScript type** (`z.infer`), and it can be reused on the backend (see [validating on both sides](#/fullstack/junior/shared-validation)).

When the user submits, `handleSubmit(onSubmit)` runs in the order shown in the diagram below:

1. Call `preventDefault()` so the browser doesn't reload the page.
2. Read all values from the internal store.
3. Call the **resolver**: `zodResolver` runs the schema on the values. Zod returns a list of issues, each with a `path` (e.g. `['confirm']`) and a `message`. The resolver turns that list into an errors object keyed by field name.
4. **Errors:** write them into `formState.errors` (causing a render to show them), and by default **focus the first invalid field** via its registered `ref`. `onSubmit` isn't called.
5. **No errors:** set `isSubmitting = true`, call `onSubmit(values)` with the values **as output by the schema** (if the schema transforms, like `trim` or number coercion, you get the transformed values), await it if it returns a Promise, then set `isSubmitting = false` and `isSubmitSuccessful`.
6. If the server reports errors, you call `setError` inside `onSubmit` to put them on the right fields.

Because `isSubmitting` stays on while `onSubmit` is pending, `disabled={isSubmitting}` is all you need to block double submits in the UI.
:::

```mermaid
flowchart TD
    A["User submits form"] --> B["preventDefault"]
    B --> C["Read values from RHF store"]
    C --> D["zodResolver runs schema"]
    D --> E{"Any issues?"}
    E -- "Yes" --> F["Map issue paths to field errors"]
    F --> G["Render errors, focus first invalid field"]
    E -- "No" --> H["isSubmitting true"]
    H --> I["await onSubmit with parsed values"]
    I --> J{"Server error?"}
    J -- "Yes" --> K["setError on field or root"]
    J -- "No" --> L["isSubmitSuccessful true"]
    K --> M["isSubmitting false"]
    L --> M
```

```tsx
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'

const signupSchema = z
  .object({
    email: z.string().trim().email('Invalid email'),
    password: z.string().min(8, 'At least 8 characters'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    message: 'Passwords do not match',
    path: ['confirm'], // attach the error to the confirm field
  })

type SignupValues = z.infer<typeof signupSchema> // type derived from the schema

function SignupForm() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting }, // reading these subscribes to them
  } = useForm<SignupValues>({ resolver: zodResolver(signupSchema), mode: 'onTouched' })

  const onSubmit = async (values: SignupValues) => {
    try {
      await api('/signup', { method: 'POST', body: JSON.stringify(values) })
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('email', { message: 'Email already registered' }) // server error on the field
      } else {
        setError('root', { message: 'Something went wrong' })
      }
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <input type="email" autoComplete="email" {...register('email')} aria-invalid={!!errors.email} />
      {errors.email && <p role="alert">{errors.email.message}</p>}

      <input type="password" autoComplete="new-password" {...register('password')} />
      {errors.password && <p role="alert">{errors.password.message}</p>}

      <input type="password" autoComplete="new-password" {...register('confirm')} />
      {errors.confirm && <p role="alert">{errors.confirm.message}</p>}

      {errors.root && <p role="alert">{errors.root.message}</p>}
      <button disabled={isSubmitting}>Sign up</button>
    </form>
  )
}
```

:::vi
## 6. Khi nào hiện lỗi: vòng đời của một trường

"Hiện lỗi đúng lúc" thực ra là một state machine nhỏ cho mỗi trường, như sơ đồ dưới. Mỗi trường có hai cờ: **touched** (người dùng đã focus rồi rời đi ít nhất một lần) và **dirty** (giá trị khác giá trị ban đầu). Chiến lược phổ biến nhất, cũng là `mode: 'onTouched'` của RHF:

1. Trường mới: không hiện lỗi dù đang rỗng. La lỗi "bắt buộc" khi người dùng chưa kịp gõ là trải nghiệm tệ.
2. Người dùng rời trường (blur) lần đầu: validate và hiện lỗi nếu có. Đây là lúc họ "nói" rằng đã nhập xong.
3. Từ đó trở đi, validate **mỗi phím**: người dùng đang sửa lỗi sẽ thấy lỗi biến mất ngay khi đúng, không phải rời ô lần nữa mới biết.
4. Khi submit, mọi trường được coi là touched, nên trường nào chưa chạm cũng hiện lỗi.

Lý do không validate mỗi phím ngay từ đầu: đang gõ dở `an@` thì định dạng email chắc chắn sai, hiện lỗi lúc đó chỉ gây khó chịu.
:::
:::en
## 6. When to show errors: the lifecycle of a field

"Showing errors at the right time" is really a small state machine per field, as the diagram below shows. Each field has two flags: **touched** (the user has focused and left it at least once) and **dirty** (the value differs from the initial value). The most common strategy, which is RHF's `mode: 'onTouched'`:

1. New field: no error shown even if empty. Shouting "required" before the user has had a chance to type is a bad experience.
2. The user leaves the field (blur) for the first time: validate and show errors if any. That's when they "say" they've finished.
3. From then on, validate **on every keystroke**: a user fixing an error sees it disappear as soon as it's right, without leaving the field again.
4. On submit, every field counts as touched, so untouched fields show their errors too.

Why not validate on every keystroke from the start: halfway through typing `an@`, the email format is certainly wrong, and showing an error then is just irritating.
:::

```mermaid
stateDiagram-v2
    [*] --> Pristine
    Pristine --> Editing: focus and type
    Editing --> Touched: first blur, validate
    Pristine --> Touched: submit marks all touched
    Touched --> Touched: each keystroke revalidates
    Touched --> ShowingError: invalid
    ShowingError --> Touched: fixed, error cleared
```

:::vi
## 7. Form action trong React 19

**Từ React 19**, uncontrolled form càng tiện hơn. Đây là API mới; dự án dùng React 18 trở xuống thì không có. Luồng hoạt động:

1. Bạn truyền một **hàm** vào `<form action={fn}>` thay vì URL.
2. Khi submit, React tự chặn việc tải lại trang, tạo `FormData` từ form, và gọi `fn(formData)` bên trong một **transition**.
3. Trong lúc hàm (thường là async) đang chạy, `useFormStatus()` trong các component con của form trả về `pending: true`, dùng để vô hiệu hoá nút.
4. `useActionState(fn, initialState)` bọc hàm action để giữ kết quả trả về (ví dụ lỗi validate từ server) làm state, kèm cờ `isPending`.
5. Sau khi action thành công, React **tự reset** các trường uncontrolled của form.

Với Next.js App Router, hàm action có thể là một Server Action chạy trên server (xem [React Server Components](#/frontend/middle/react-server-components)). Mô hình này hợp với form đơn giản; form có validate phức tạp khi đang gõ vẫn thường dùng RHF.
:::
:::en
## 7. Form actions in React 19

**Since React 19**, uncontrolled forms are even more convenient. These are new APIs; projects on React 18 or earlier don't have them. How it works:

1. You pass a **function** to `<form action={fn}>` instead of a URL.
2. On submit, React prevents the page reload itself, builds `FormData` from the form, and calls `fn(formData)` inside a **transition**.
3. While the (usually async) function runs, `useFormStatus()` in components inside the form returns `pending: true`, which you use to disable the button.
4. `useActionState(fn, initialState)` wraps the action to keep its return value (e.g. validation errors from the server) as state, plus an `isPending` flag.
5. After a successful action, React **automatically resets** the form's uncontrolled fields.

With the Next.js App Router, the action can be a Server Action that runs on the server (see [React Server Components](#/frontend/middle/react-server-components)). This model suits simple forms; forms with complex as-you-type validation still commonly use RHF.
:::

```jsx
// React 19+
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'

function SubmitButton() {
  const { pending } = useFormStatus() // reads the status of the enclosing <form>
  return <button disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
}

function NewsletterForm() {
  const [state, formAction] = useActionState(async (prev, formData) => {
    const email = String(formData.get('email') ?? '')
    if (!email.includes('@')) return { error: 'Invalid email' }
    await api('/newsletter', { method: 'POST', body: JSON.stringify({ email }) })
    return { error: null }
  }, { error: null })

  return (
    <form action={formAction}>
      <input name="email" type="email" />
      {state.error && <p role="alert">{state.error}</p>}
      <SubmitButton />
    </form>
  )
}
```

:::vi
## 8. Thực tế: UX và bảo mật của form

- **Validate ở client để UX tốt, validate ở server để an toàn.** Validate phía client có thể bị bỏ qua dễ dàng (tắt JS, gọi API trực tiếp). Server luôn phải kiểm tra lại.
- **Chặn double submit:** vô hiệu hoá nút khi `isSubmitting`. Với thao tác quan trọng như thanh toán, backend nên có idempotency key, vì nút bị vô hiệu không ngăn được request gửi lại do mạng chập chờn.
- **Luôn `e.preventDefault()`** trong `onSubmit` nếu tự xử lý (RHF `handleSubmit` và form action của React 19 đã làm sẵn), nếu không trình duyệt sẽ gửi form theo kiểu truyền thống và tải lại trang.
- **Dùng thẻ `<form>` và nút `type="submit"`** để Enter gửi form được và trình duyệt hỗ trợ autofill. Nút trong form mặc định là `type="submit"`; nút khác (như "Huỷ") phải ghi rõ `type="button"`.
- **`noValidate`** tắt bong bóng lỗi mặc định của trình duyệt khi bạn tự hiển thị lỗi, để không có hai hệ thống báo lỗi chồng nhau.
- **Accessibility:** mỗi input có `<label>`, lỗi gắn qua `aria-describedby`, đánh dấu `aria-invalid`, focus vào trường lỗi đầu tiên khi submit thất bại.
- **`autoComplete`** đúng chuẩn (`email`, `current-password`, `new-password`, `one-time-code`) giúp trình duyệt và trình quản lý mật khẩu điền đúng.
- **Cảnh báo khi rời trang** với form dài chưa lưu, hoặc tự lưu bản nháp.
:::
:::en
## 8. In practice: form UX and security

- **Validate on the client for UX, on the server for safety.** Client validation is easy to bypass (disable JS, call the API directly). The server must always check again.
- **Prevent double submits:** disable the button while `isSubmitting`. For critical actions like payments, the backend should use an idempotency key, since a disabled button can't stop a request resent by a flaky network.
- **Always `e.preventDefault()`** in `onSubmit` when handling it yourself (RHF's `handleSubmit` and React 19 form actions do it for you), or the browser submits the form the traditional way and reloads the page.
- **Use a `<form>` and a `type="submit"` button** so Enter submits and the browser can autofill. Buttons inside a form default to `type="submit"`; other buttons (like "Cancel") must say `type="button"`.
- **`noValidate`** turns off the browser's default error bubbles when you render your own errors, so two error systems don't overlap.
- **Accessibility:** every input has a `<label>`, errors are linked via `aria-describedby`, inputs are marked `aria-invalid`, and focus moves to the first invalid field on a failed submit.
- **Correct `autoComplete`** values (`email`, `current-password`, `new-password`, `one-time-code`) help browsers and password managers fill fields correctly.
- **Warn before leaving** a long unsaved form, or auto-save a draft.
:::

:::vi
## 9. Lỗi hay gặp

- **Quên `preventDefault`**, trang reload và mất dữ liệu.
- **Có `value` mà không có `onChange`**: React khôi phục giá trị cũ sau mỗi phím, input không gõ được.
- **Cập nhật state của input sau `await`** hoặc trong `setTimeout`: mất ký tự, con trỏ nhảy.
- **Khởi tạo `value` bằng `undefined`/`null`** rồi đổi thành chuỗi, gây cảnh báo uncontrolled → controlled.
- **Đổi `defaultValue` và mong ô cập nhật**: chỉ có tác dụng lúc mount; dùng `key` để mount lại.
- **Coi checkbox không chọn là `false` trong FormData**: nó vắng mặt hoàn toàn.
- **Nút "Huỷ" trong form không có `type="button"`**, bấm vào lại submit form.
- **Lưu mỗi trường một `useState`** với form lớn, code lặp và khó validate chéo. Gom vào một object hoặc dùng thư viện.
- **Chỉ validate phía client.**
- **Lưu giá trị suy ra được vào state** (như `isValid`) rồi quên cập nhật; nên tính từ giá trị hiện có.
- **Hiện lỗi đỏ ngay khi trang vừa mở**, trước khi người dùng tương tác.
:::
:::en
## 9. Common mistakes

- **Forgetting `preventDefault`**, so the page reloads and data is lost.
- **`value` without `onChange`**: React restores the old value after every keystroke, so the input can't be typed into.
- **Updating an input's state after an `await`** or in a `setTimeout`: lost characters, jumping caret.
- **Initializing `value` as `undefined`/`null`** and later a string, triggering the uncontrolled → controlled warning.
- **Changing `defaultValue` and expecting the field to update**: it only applies at mount; use `key` to remount.
- **Treating an unchecked checkbox as `false` in FormData**: it's absent entirely.
- **A "Cancel" button inside a form without `type="button"`**, which submits the form.
- **One `useState` per field** in a large form, causing repetition and making cross-field validation awkward. Group into an object or use a library.
- **Validating only on the client.**
- **Storing derivable values in state** (like `isValid`) and forgetting to update them; compute from current values instead.
- **Showing red errors as soon as the page loads**, before the user has interacted.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Controlled và uncontrolled component khác nhau thế nào? / What's the difference between controlled and uncontrolled components?</summary>

:::vi
Controlled input lấy giá trị từ state React qua `value` và cập nhật qua `onChange`. Mỗi phím: DOM đổi, sự kiện lên React, handler setState, render lại, và React đảm bảo DOM khớp state, nên React là nguồn sự thật, dễ validate tức thì và format, nhưng mỗi phím là một lần render. Uncontrolled input để DOM tự giữ giá trị, khởi tạo bằng `defaultValue` chỉ lúc mount và đọc qua `ref` hoặc `FormData` khi submit; không render khi gõ nhưng khó validate khi đang gõ. File input luôn là uncontrolled vì JS không được đặt giá trị cho nó. React Hook Form dùng uncontrolled bên dưới để có hiệu năng tốt.
:::
:::en
A controlled input gets its value from React state via `value` and updates through `onChange`. Per keystroke: the DOM changes, the event reaches React, the handler sets state, React re-renders and ensures the DOM matches state, so React is the source of truth, making live validation and formatting easy, at the cost of a render per keystroke. An uncontrolled input lets the DOM hold the value, with `defaultValue` applied only at mount and values read via a `ref` or `FormData` on submit; no renders while typing, but harder to validate live. File inputs are always uncontrolled because JS can't set their value. React Hook Form uses uncontrolled inputs under the hood for performance.
:::

</details>

<details>
<summary>Q2. Vì sao input có `value` mà không có `onChange` thì không gõ được? / Why can't you type into an input with `value` but no `onChange`?</summary>

:::vi
Khi gõ, trình duyệt vẫn sửa giá trị trong DOM trước. Nhưng sau khi xử lý sự kiện, React có một bước khôi phục: nó đặt giá trị DOM về đúng prop `value` của lần render cuối. Không có `onChange` thì state không đổi, prop `value` vẫn là giá trị cũ, nên React ghi đè ký tự vừa gõ. Người dùng thấy ô như bị đóng băng. Cũng chính cơ chế này cho phép lọc input: handler từ chối ký tự không hợp lệ bằng cách không setState. Nếu muốn ô chỉ đọc thì dùng `readOnly`, còn nếu chỉ muốn giá trị ban đầu thì dùng `defaultValue`.
:::
:::en
When you type, the browser still changes the DOM value first. But after handling the event, React has a restore step: it sets the DOM value back to the `value` prop from the last render. Without `onChange`, state doesn't change, the `value` prop is still the old value, so React overwrites the character you just typed. The field looks frozen. The same mechanism makes input filtering work: the handler rejects invalid characters by not setting state. For a read-only field use `readOnly`; if you only want an initial value, use `defaultValue`.
:::

</details>

<details>
<summary>Q3. React Hook Form làm sao để gõ phím không render lại cả form? / How does React Hook Form avoid re-rendering the whole form on each keystroke?</summary>

:::vi
`register` gắn `ref`, `name`, `onChange`, `onBlur` vào input uncontrolled. RHF giữ tham chiếu DOM và giá trị trong một kho nội bộ là object JS thường, không phải React state, nên mỗi phím chỉ ghi vào object đó. `formState` là một Proxy: RHF ghi nhận component đã đọc những thuộc tính nào như `errors` hay `isSubmitting`, và chỉ render lại khi chính những giá trị đó đổi. Muốn hiển thị giá trị trực tiếp thì dùng `useWatch` để chỉ component nhỏ đó render. Component UI chỉ hỗ trợ controlled thì bọc bằng `Controller`.
:::
:::en
`register` attaches `ref`, `name`, `onChange` and `onBlur` to an uncontrolled input. RHF keeps the DOM reference and values in an internal store, a plain JS object rather than React state, so each keystroke just writes to that object. `formState` is a Proxy: RHF records which properties a component read, like `errors` or `isSubmitting`, and re-renders only when those values change. To display a value live, `useWatch` lets just that small component re-render. UI components that only support controlled mode get wrapped in `Controller`.
:::

</details>

<details>
<summary>Q4. Đã validate ở frontend rồi, backend có cần validate nữa không? / If the frontend validates, does the backend still need to?</summary>

:::vi
Bắt buộc phải có. Validate ở frontend chỉ để trải nghiệm tốt, báo lỗi nhanh. Ai cũng có thể bỏ qua nó bằng cách gọi API trực tiếp bằng curl hay Postman, hoặc sửa code trên trình duyệt. Backend là nơi duy nhất đáng tin để kiểm tra dữ liệu. Một cách giảm trùng lặp là chia sẻ schema Zod giữa hai phía.
:::
:::en
Absolutely. Frontend validation is only for good UX and fast feedback. Anyone can bypass it by calling the API directly with curl or Postman, or by editing code in the browser. The backend is the only trustworthy place to validate. One way to avoid duplication is sharing a Zod schema between both sides.
:::

</details>

<details>
<summary>Q5. Làm sao hiển thị lỗi "email đã tồn tại" từ server ngay dưới ô email? / How do you show a server "email already exists" error under the email field?</summary>

:::vi
Backend nên trả lỗi có cấu trúc, ví dụ status 409 hoặc 422 kèm danh sách lỗi theo tên trường. Ở frontend, trong hàm submit tôi bắt lỗi, nếu là lỗi theo trường thì gắn vào đúng trường; với React Hook Form là `setError('email', { message })`. Lỗi không thuộc trường nào thì hiện ở đầu form qua `setError('root', ...)`. Đồng thời focus vào trường lỗi để người dùng và screen reader nhận biết.
:::
:::en
The backend should return structured errors, e.g. status 409 or 422 with errors keyed by field name. On the frontend I catch the error in the submit handler and, if it's field-specific, attach it to that field; with React Hook Form that's `setError('email', { message })`. Errors not tied to a field go at the top of the form via `setError('root', ...)`. I also move focus to the invalid field so users and screen readers notice.
:::

</details>

<details>
<summary>Q6. Form có 50 trường bị giật khi gõ. Bạn xử lý thế nào? / A 50-field form lags while typing. How do you fix it?</summary>

:::vi
Nguyên nhân thường là toàn bộ form là controlled với state ở component cha, nên mỗi phím gõ đi qua đủ chu trình setState và render lại cả 50 trường. Tôi sẽ đo bằng React DevTools Profiler để xác nhận. Cách sửa: chuyển sang React Hook Form với uncontrolled input, giá trị nằm ngoài React state; hoặc đưa state xuống gần từng trường; hoặc tách form thành các section dùng `React.memo` để phần không đổi không render lại. Với trường nặng như rich text editor, để nó uncontrolled và chỉ đọc giá trị khi submit.
:::
:::en
Usually the whole form is controlled with state in the parent, so every keystroke goes through the full setState cycle and re-renders all 50 fields. I'd confirm with the React DevTools Profiler. Fixes: move to React Hook Form with uncontrolled inputs, keeping values outside React state; or push state down closer to each field; or split the form into sections wrapped in `React.memo` so unchanged parts don't re-render. For heavy fields like a rich text editor, keep them uncontrolled and read the value only on submit.
:::

</details>

:::vi
## 11. Tóm tắt

- DOM luôn đổi trước khi React biết; controlled nghĩa là React đặt lại DOM theo state sau mỗi sự kiện, nên `value` thiếu `onChange` thì bị đóng băng và lọc input được.
- Cập nhật state của controlled input đồng bộ trong handler để tránh mất ký tự và nhảy con trỏ.
- Uncontrolled: DOM giữ giá trị, `defaultValue` chỉ áp dụng lúc mount, đọc qua `ref`/`FormData`; file input luôn uncontrolled.
- React Hook Form giữ giá trị trong kho nội bộ ngoài React state và chỉ render khi `formState` được đọc thay đổi.
- `handleSubmit` chạy resolver Zod, focus trường lỗi đầu tiên hoặc gọi `onSubmit` với `isSubmitting`; lỗi server gắn bằng `setError`.
- Hiện lỗi theo vòng đời trường: sau blur đầu tiên, rồi cập nhật mỗi phím; React 19 có form action với `useActionState`, `useFormStatus`.
- Validate client cho UX, server cho an toàn; label, `aria-invalid`, `aria-describedby`, `autoComplete` cho accessibility và autofill.
:::
:::en
## 11. Summary

- The DOM always changes before React knows; controlled means React resets the DOM to state after each event, which is why `value` without `onChange` freezes and why filtering works.
- Update a controlled input's state synchronously in the handler to avoid lost characters and caret jumps.
- Uncontrolled: the DOM holds the value, `defaultValue` applies only at mount, read via `ref`/`FormData`; file inputs are always uncontrolled.
- React Hook Form keeps values in an internal store outside React state and only re-renders when `formState` values you read change.
- `handleSubmit` runs the Zod resolver, then focuses the first invalid field or calls `onSubmit` with `isSubmitting`; server errors go in via `setError`.
- Show errors by field lifecycle: after the first blur, then on every keystroke; React 19 adds form actions with `useActionState` and `useFormStatus`.
- Validate on the client for UX and on the server for safety; labels, `aria-invalid`, `aria-describedby` and `autoComplete` for accessibility and autofill.
:::
