---
title_vi: Tích hợp thanh toán và webhook
title_en: Payment integration and webhooks
summary_vi: "Tích hợp thanh toán sai không chỉ là bug mà là mất tiền: tính tiền hai lần, giao hàng khi chưa trả tiền, hoặc tin vào trang 'thanh toán thành công' mà kẻ gian tự mở. Bài này đi từng bước qua luồng payment intent và webhook với một provider tổng quát, state machine của đơn hàng, cơ chế HMAC chống giả mạo và replay, retry at-least-once, sự kiện sai thứ tự, idempotency key, outbox và đối soát."
summary_en: "Getting payments wrong isn't just a bug, it's lost money: double charges, shipping unpaid orders, or trusting a 'payment successful' page an attacker opened themselves. This walks step by step through the payment intent and webhook flow with a generic provider, the order state machine, how HMAC stops forgery and replay, at-least-once retries, out-of-order events, idempotency keys, the outbox and reconciliation."
tags: payments, webhooks, idempotency, security, fullstack, interview
---

:::vi
## 1. Vấn đề: tiền đi qua ba bên, không đồng bộ

Một giao dịch thanh toán online có ít nhất ba bên: **trình duyệt** của khách, **server** của bạn, và **nhà cung cấp thanh toán** (payment provider: Stripe, PayPal, Adyen, hay các cổng nội địa như VNPay, MoMo...). Các bên này giao tiếp **bất đồng bộ** và qua mạng không tin cậy:

- Khách thanh toán xong nhưng đóng tab trước khi được chuyển về trang của bạn.
- Thẻ cần xác thực 3-D Secure, kết quả về sau vài phút.
- Server của bạn đang deploy đúng lúc provider báo kết quả.
- Khách bấm "Thanh toán" hai lần vì mạng chậm.

Vì vậy có hai nguyên tắc nền tảng:

1. **Server là nơi quyết định số tiền**, không bao giờ là client. Client chỉ gửi "tôi muốn mua giỏ hàng này"; server tự tính giá từ database.
2. **Webhook từ provider là nguồn sự thật về kết quả thanh toán**, không phải việc trình duyệt được chuyển về trang `/success`. Trang success chỉ là giao diện; ai cũng có thể tự gõ URL đó.

Bài này mô tả một **provider tổng quát**: tên API, tên header và định dạng chữ ký trong code chỉ để minh họa. Mỗi provider thật có chi tiết riêng, hãy đọc tài liệu của provider bạn dùng; còn các cơ chế (HMAC, at-least-once, idempotency, đối soát) thì gần như giống nhau ở mọi nơi.
:::
:::en
## 1. The problem: money flows through three parties, asynchronously

An online payment involves at least three parties: the customer's **browser**, your **server**, and the **payment provider** (Stripe, PayPal, Adyen, or local gateways like VNPay, MoMo...). They communicate **asynchronously** over an unreliable network:

- The customer pays but closes the tab before being redirected back to your site.
- The card requires 3-D Secure, and the result arrives minutes later.
- Your server is mid-deploy exactly when the provider reports the result.
- The customer clicks "Pay" twice on a slow connection.

Hence two foundational rules:

1. **The server decides the amount**, never the client. The client only says "I want to buy this cart"; the server computes the price from the database.
2. **The provider's webhook is the source of truth for the payment result**, not the browser landing on `/success`. The success page is just UI; anyone can type that URL.

This article describes a **generic provider**: API names, header names and the signature format in the code are illustrative. Each real provider has its own details, so read your provider's docs; the mechanisms (HMAC, at-least-once, idempotency, reconciliation) are nearly identical everywhere.
:::

:::vi
## 2. Luồng thanh toán chuẩn, từng bước

Hầu hết provider hiện đại theo cùng một khuôn (tên gọi khác nhau: checkout session, payment intent, order):

1. **Client** gửi yêu cầu thanh toán: `POST /api/checkout { cartId }`, kèm một idempotency key sinh một lần cho lần checkout này.
2. **Server** kiểm tra giỏ hàng, tính tổng tiền từ database (giá, giảm giá, phí ship, thuế), tạo bản ghi `order` trạng thái `pending`, rồi gọi API của provider để tạo **phiên thanh toán**, gửi kèm số tiền, tiền tệ, và `orderId` trong metadata. Request này có **idempotency key** dựa trên `orderId`.
3. Provider trả về URL trang thanh toán được host sẵn (hosted checkout) hoặc một `client_secret` để frontend dùng SDK hiển thị form thẻ.
4. **Khách nhập thẻ trên trang/iframe của provider**. Số thẻ không bao giờ đi qua server của bạn, nhờ vậy phạm vi tuân thủ PCI DSS của bạn nhỏ hơn rất nhiều.
5. Provider xử lý với ngân hàng (có thể cần 3-D Secure), rồi chuyển khách về `returnUrl` của bạn.
6. **Song song và độc lập**, provider gửi **webhook** (HTTP POST tới endpoint của bạn) với sự kiện như `payment.succeeded`. Server xác minh chữ ký, lưu sự kiện, trả `200`, rồi worker cập nhật order thành `paid` và kích hoạt các bước sau (email, trừ kho, giao hàng).
7. Trang `returnUrl` hiển thị trạng thái bằng cách **hỏi server của bạn** (order đã `paid` chưa), không đọc tham số trên URL. Nếu webhook chưa tới, hiển thị "đang xử lý" và poll hoặc nghe realtime.

Điểm mấu chốt nằm ở bước 5 và 6: **hai đường về là độc lập**. Đường trình duyệt (redirect) có thể đến trước, sau, hoặc không bao giờ đến (khách đóng tab). Đường webhook có thể đến trước khi khách về tới trang, có thể trễ vài phút, có thể đến hai lần. Thiết kế đúng phải chịu được mọi thứ tự.

**Tiền luôn lưu bằng số nguyên theo đơn vị nhỏ nhất** (cent, hoặc đồng với VND vốn không có đơn vị lẻ), kèm mã tiền tệ. Không dùng số thực dấu phẩy động cho tiền: `0.1 + 0.2 !== 0.3`.
:::
:::en
## 2. The standard payment flow, step by step

Most modern providers follow the same template (names vary: checkout session, payment intent, order):

1. The **client** requests payment: `POST /api/checkout { cartId }`, with an idempotency key generated once for this checkout attempt.
2. The **server** validates the cart, computes the total from the database (prices, discounts, shipping, tax), creates an `order` row with status `pending`, then calls the provider's API to create a **payment session**, passing the amount, currency, and `orderId` in metadata. This request carries an **idempotency key** derived from `orderId`.
3. The provider returns a hosted checkout URL or a `client_secret` the frontend uses with the provider's SDK to render a card form.
4. **The customer enters card details on the provider's page/iframe**. Card numbers never touch your server, which shrinks your PCI DSS compliance scope dramatically.
5. The provider processes the payment with the bank (possibly with 3-D Secure), then redirects the customer to your `returnUrl`.
6. **In parallel and independently**, the provider sends a **webhook** (an HTTP POST to your endpoint) with an event like `payment.succeeded`. Your server verifies the signature, stores the event, returns `200`, and a worker marks the order `paid` and triggers the next steps (email, stock, shipping).
7. The `returnUrl` page shows status by **asking your server** (is the order `paid` yet), never by reading URL parameters. If the webhook hasn't arrived, show "processing" and poll or listen in real time.

The crux is steps 5 and 6: **the two return paths are independent**. The browser path (redirect) may arrive first, later, or never (the customer closed the tab). The webhook path may arrive before the customer is back, minutes late, or twice. A correct design tolerates every ordering.

**Always store money as integers in minor units** (cents, or đồng for VND, which has no subunit), together with the currency code. Never use floating point for money: `0.1 + 0.2 !== 0.3`.
:::

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as "Your server"
    participant P as Provider
    participant W as "Webhook worker"
    B->>S: POST /api/checkout with cartId
    S->>S: compute total from DB, order pending
    S->>P: create session, amount, orderId, idempotency key
    P-->>S: session id + hosted URL
    S-->>B: redirect URL
    B->>P: enter card on provider page, 3-D Secure
    par browser path
        P-->>B: redirect to returnUrl
        B->>S: GET /api/orders/id (poll)
    and webhook path
        P->>S: POST /webhooks/payments, signed
        S->>S: verify signature, store event, reply 200
        S->>W: process asynchronously
        W->>W: order pending to paid, enqueue fulfillment
    end
    S-->>B: status paid (once the worker has run)
```

```ts
// server/checkout.ts — the server computes the amount; the client only sends the cart id
app.post('/api/checkout', requireUser, async (req, res) => {
  const { cartId } = CheckoutInput.parse(req.body)
  const clientKey = req.header('Idempotency-Key') // generated once per checkout attempt by the client
  if (!clientKey) return res.status(400).json({ error: 'Missing Idempotency-Key' })

  // A retried request with the same key returns the same order instead of creating a new one
  const existing = await orders.findByClientKey(req.user.id, clientKey)
  if (existing?.sessionUrl) return res.json({ redirectUrl: existing.sessionUrl })

  const cart = await carts.getForUser(cartId, req.user.id)
  if (!cart || cart.items.length === 0) return res.status(400).json({ error: 'Empty cart' })

  const total = await pricing.computeTotal(cart) // integer, minor units, from DB prices
  const order = existing ?? await orders.createPending({
    userId: req.user.id, cartId, amount: total, currency: 'USD', clientKey, // UNIQUE (user_id, client_key)
  })

  // Generic provider client; the idempotency key makes a retried call return the same session
  const session = await payments.createSession(
    { amount: order.amount, currency: order.currency, metadata: { orderId: order.id },
      returnUrl: `${APP_URL}/orders/${order.id}` },
    { idempotencyKey: `checkout-${order.id}` },
  )
  await orders.attachSession(order.id, session.id, session.url)
  res.json({ redirectUrl: session.url })
})
```

```tsx
// client: the order page asks OUR server for the status; never trusts ?status=success in the URL
function OrderStatus({ orderId }: { orderId: string }) {
  const { data } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => api.get<Order>(`/api/orders/${orderId}`),
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 2000 : false), // poll until settled
  })
  if (!data || data.status === 'pending') return <p>Processing your payment…</p>
  if (data.status === 'paid') return <p>Thank you! Order confirmed.</p>
  return <p>Payment failed. <a href={`/checkout?order=${orderId}`}>Try again</a></p>
}
```

:::vi
## 3. State machine của đơn hàng

Trước khi viết code xử lý webhook, hãy vẽ **state machine**: các trạng thái của order và những chuyển đổi hợp lệ. Mọi sự kiện từ provider chỉ là **yêu cầu chuyển trạng thái**; code của bạn quyết định chấp nhận hay bỏ qua dựa trên trạng thái hiện tại.

Các quy tắc trong sơ đồ dưới đây:
- `pending → paid` khi có `payment.succeeded` với số tiền khớp.
- `pending → failed` khi có `payment.failed`. Khách có thể thử lại thẻ khác, nên `failed → paid` vẫn hợp lệ.
- `paid → refunded` khi có hoàn tiền toàn phần (hoàn một phần thường được ghi thành bút toán riêng trong ledger thay vì đổi trạng thái).
- `paid` **không bao giờ quay về** `pending` hay `failed`. Đây là thuộc tính "chỉ đi tiến": một sự kiện `payment.failed` cũ đến muộn không thể xoá một lần thanh toán đã thành công.
- `pending → expired` do job của bạn, khi phiên thanh toán hết hạn mà không có kết quả.

Việc chuyển trạng thái phải **nguyên tử**: dùng `UPDATE orders SET status = 'paid' WHERE id = $1 AND status IN ('pending', 'failed')`. Câu lệnh này vừa kiểm tra vừa ghi trong một bước, nên hai worker chạy song song không thể cùng chuyển thành công.
:::
:::en
## 3. The order state machine

Before writing webhook handling code, draw the **state machine**: the order's states and the valid transitions. Every provider event is just a **request to transition**; your code decides to accept or ignore it based on the current state.

The rules in the diagram below:
- `pending → paid` on `payment.succeeded` with a matching amount.
- `pending → failed` on `payment.failed`. The customer may retry with another card, so `failed → paid` is still valid.
- `paid → refunded` on a full refund (partial refunds are usually separate ledger entries rather than a status change).
- `paid` **never goes back** to `pending` or `failed`. That's the "forward-only" property: a stale `payment.failed` arriving late can't erase a successful payment.
- `pending → expired` by your own job, when the payment session expires with no result.

Transitions must be **atomic**: `UPDATE orders SET status = 'paid' WHERE id = $1 AND status IN ('pending', 'failed')`. This statement checks and writes in one step, so two workers running in parallel can't both transition successfully.
:::

```mermaid
stateDiagram-v2
    [*] --> pending: checkout created
    pending --> paid: payment.succeeded, amount matches
    pending --> failed: payment.failed
    failed --> paid: retry succeeds
    pending --> expired: session timeout job
    paid --> refunded: full refund
    paid --> disputed: chargeback opened
    disputed --> paid: dispute won
    disputed --> refunded: dispute lost
    refunded --> [*]
    expired --> [*]
```

:::vi
## 4. Xác minh chữ ký webhook: HMAC hoạt động thế nào

Endpoint webhook là một URL công khai. Nếu không xác minh, bất kỳ ai cũng có thể POST `{"type":"payment.succeeded","orderId":"123"}` và nhận hàng miễn phí.

**HMAC** (Hash-based Message Authentication Code) là một hàm nhận hai đầu vào: một **secret** và một **thông điệp**, cho ra một chuỗi cố định. Ai không có secret thì không thể tạo ra HMAC đúng cho một thông điệp, và chỉ cần đổi một byte của thông điệp là kết quả đổi hoàn toàn. Vì sao không dùng hash thường (`sha256(body)`)? Vì ai cũng tính được hash của body họ tự viết; HMAC trộn secret vào nên chỉ người giữ secret mới ký được.

Cơ chế phổ biến, theo thứ tự:
1. Khi bạn đăng ký endpoint, provider sinh một **webhook secret** và cho bạn xem một lần. Bạn lưu nó như mọi secret khác.
2. Khi gửi sự kiện, provider tạo **chuỗi cần ký**, thường là `timestamp + "." + raw body`, tính `HMAC-SHA256(secret, chuỗi đó)`, rồi gửi timestamp và chữ ký trong header.
3. Server của bạn nhận **đúng các byte** của body, lấy timestamp từ header, tự dựng lại chuỗi cần ký và tính HMAC bằng secret của mình.
4. So sánh chữ ký tự tính với chữ ký trong header bằng **so sánh thời gian hằng định**.
5. Kiểm tra timestamp nằm trong một cửa sổ cho phép (ví dụ 5 phút).
6. Chỉ khi cả hai đều đạt mới parse JSON và tin nội dung.

Vì sao timestamp nằm **trong** chuỗi được ký? Nếu chỉ ký body, kẻ gian bắt được một webhook hợp lệ (qua log bị lộ, proxy) có thể gửi lại nó vào tuần sau, chữ ký vẫn đúng: đó là **replay attack**. Khi timestamp được ký, kẻ gian không sửa được timestamp mà không làm hỏng chữ ký, và server từ chối timestamp quá cũ.

Bảng dưới đây cho thấy kết quả với bốn request khác nhau tới cùng endpoint:

| Request | Body | Timestamp | Chữ ký | Kết quả |
|---|---|---|---|---|
| A: thật từ provider | nguyên vẹn | 20 giây trước | khớp | ✅ chấp nhận |
| B: kẻ gian tự viết | `{"type":"payment.succeeded",...}` | hiện tại | không có secret, đoán bừa | ❌ chữ ký không khớp |
| C: kẻ gian sửa số tiền trong A | đã đổi `amount` | 20 giây trước | chữ ký gốc của A | ❌ body đổi nên HMAC đổi |
| D: kẻ gian gửi lại A sau 2 giờ | nguyên vẹn | 2 giờ trước | khớp | ❌ ngoài cửa sổ thời gian |

Những chi tiết hay làm sai:
- **Phải dùng raw body**. Nếu framework đã parse JSON rồi bạn `JSON.stringify` lại, thứ tự key, khoảng trắng, cách escape unicode có thể khác, chữ ký không khớp. Trong Express, dùng `express.raw()` riêng cho route webhook, đăng ký trước `express.json()`.
- **So sánh thời gian hằng định** (`crypto.timingSafeEqual`): `===` dừng ở byte khác đầu tiên, nên về lý thuyết kẻ gian đo thời gian phản hồi để đoán dần chữ ký.
- **Hỗ trợ xoay secret**: khi đổi secret, có một giai đoạn chấp nhận cả secret cũ lẫn mới.
- Nhiều provider cung cấp sẵn hàm xác minh trong SDK; nên dùng nó, nhưng vẫn cần hiểu nó làm gì.
- Một số provider không ký webhook mà khuyến nghị **gọi API lấy lại trạng thái** khi nhận thông báo. Cách đó cũng an toàn vì dữ liệu cuối cùng đến từ API đã xác thực.
:::
:::en
## 4. Verifying webhook signatures: how HMAC works

The webhook endpoint is a public URL. Without verification, anyone can POST `{"type":"payment.succeeded","orderId":"123"}` and get goods for free.

**HMAC** (Hash-based Message Authentication Code) is a function taking two inputs, a **secret** and a **message**, and producing a fixed-size string. Without the secret you can't produce the right HMAC for a message, and changing a single byte of the message changes the result completely. Why not a plain hash (`sha256(body)`)? Because anyone can hash a body they wrote themselves; HMAC mixes in the secret, so only the secret's holder can sign.

The common mechanism, in order:
1. When you register an endpoint, the provider generates a **webhook secret** and shows it to you once. You store it like any other secret.
2. When sending an event, the provider builds the **string to sign**, usually `timestamp + "." + raw body`, computes `HMAC-SHA256(secret, that string)`, and sends the timestamp and signature in headers.
3. Your server takes **the exact bytes** of the body, reads the timestamp header, rebuilds the string to sign and computes the HMAC with its own copy of the secret.
4. Compare your computed signature with the header's using a **constant-time comparison**.
5. Check the timestamp is within an allowed window (e.g. 5 minutes).
6. Only when both pass do you parse the JSON and trust its contents.

Why is the timestamp **inside** the signed string? If only the body were signed, an attacker who captured one valid webhook (from leaked logs, a proxy) could resend it next week with a still-valid signature: a **replay attack**. With the timestamp signed, the attacker can't change it without breaking the signature, and the server rejects stale timestamps.

The table below shows the outcome for four different requests to the same endpoint:

| Request | Body | Timestamp | Signature | Result |
|---|---|---|---|---|
| A: genuine, from the provider | intact | 20 seconds ago | matches | ✅ accepted |
| B: attacker-crafted | `{"type":"payment.succeeded",...}` | now | no secret, guessed | ❌ signature mismatch |
| C: attacker edits the amount in A | `amount` changed | 20 seconds ago | A's original signature | ❌ body changed, so HMAC changed |
| D: attacker replays A two hours later | intact | 2 hours ago | matches | ❌ outside the time window |

Details people get wrong:
- **Use the raw body**. If the framework parsed the JSON and you `JSON.stringify` it again, key order, whitespace or unicode escaping may differ, and the signature won't match. In Express, use `express.raw()` just for the webhook route, registered before `express.json()`.
- **Constant-time comparison** (`crypto.timingSafeEqual`): `===` stops at the first differing byte, so in theory an attacker could time responses to guess the signature byte by byte.
- **Support secret rotation**: when changing the secret, accept both old and new for a transition period.
- Many providers ship a verification helper in their SDK; use it, but understand what it does.
- Some providers don't sign webhooks and instead recommend **fetching the current state from their API** on notification. That's also safe, since the final data comes from an authenticated API.
:::

```ts
// server/webhooks.ts — generic HMAC verification (header names/format are provider-specific)
import crypto from 'node:crypto'
import express from 'express'

const TOLERANCE_SECONDS = 300

function verifySignature(rawBody: Buffer, timestamp: string, signature: string, secrets: string[]) {
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > TOLERANCE_SECONDS) return false // replay window
  const received = Buffer.from(signature, 'utf8')
  return secrets.some((secret) => { // several secrets during rotation
    const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex')
    const e = Buffer.from(expected, 'utf8')
    return e.length === received.length && crypto.timingSafeEqual(e, received)
  })
}

// Mount BEFORE app.use(express.json()) so this route receives the untouched bytes
app.post('/webhooks/payments', express.raw({ type: 'application/json' }), async (req, res) => {
  const ok = verifySignature(
    req.body as Buffer,
    req.header('X-Provider-Timestamp') ?? '',
    req.header('X-Provider-Signature') ?? '',
    [process.env.PAYMENT_WEBHOOK_SECRET!, process.env.PAYMENT_WEBHOOK_SECRET_OLD].filter(Boolean) as string[],
  )
  if (!ok) return res.status(400).send('invalid signature')

  const event = JSON.parse((req.body as Buffer).toString('utf8')) as ProviderEvent
  await webhookInbox.store(event) // persist raw event first, then process asynchronously
  res.status(200).send('ok') // answer fast: providers time out and retry slow endpoints
})
```

:::vi
## 5. At-least-once: retry và khử trùng

Provider gửi webhook theo kiểu **at-least-once** (ít nhất một lần): nếu endpoint không trả 2xx kịp (lỗi, timeout, đang deploy), họ **gửi lại** theo lịch backoff, thường kéo dài nhiều giờ đến vài ngày tùy provider. Vì sao không phải "exactly-once"? Vì qua mạng, provider không thể phân biệt "server chưa nhận" với "server đã nhận và xử lý xong nhưng response bị mất". Lựa chọn an toàn duy nhất cho họ là gửi lại, và đẩy việc khử trùng về phía bạn.

Một timeline điển hình khi endpoint của bạn chậm:

| Lần gửi | Chuyện gì xảy ra ở server | Provider thấy | Kết quả trong DB |
|---|---|---|---|
| 1 | xử lý đồng bộ mất 35 giây (gọi kho, gửi email) | timeout, coi là thất bại | order đã `paid`, email đã gửi |
| 2 (vài phút sau) | xử lý lại từ đầu | `200` | nếu không khử trùng: **email thứ hai, trừ kho lần hai** |
| 2 (có khử trùng) | event ID đã có, bỏ qua, trả `200` ngay | `200` | không đổi |

Hai bài học từ bảng:

**Trả lời nhanh, xử lý sau.** Endpoint chỉ xác minh chữ ký, lưu sự kiện thô vào bảng "inbox", trả `200`. Việc gửi email, gọi hệ thống kho, tạo vận đơn chạy trong background job ([Background job và hàng đợi](#/backend/junior/background-jobs)). Đây không chỉ là tối ưu: endpoint chậm **tạo ra** trùng lặp.

**Xử lý phải idempotent**: lần thứ hai không gây thêm tác dụng. Cách chuẩn: lưu `event.id` vào bảng có **unique constraint**; insert thất bại nghĩa là đã nhận rồi, bỏ qua. Ghi nhận sự kiện và cập nhật order nằm trong **cùng một transaction**, để không có trạng thái "đã đánh dấu là xử lý nhưng order chưa đổi" khi worker chết giữa chừng.

Vì sao phải dựa vào **unique constraint** mà không phải "SELECT xem có chưa rồi INSERT"? Vì hai lần gửi có thể đến **cùng lúc** vào hai instance khác nhau. Cả hai cùng SELECT thấy "chưa có", cùng xử lý. Unique constraint là điểm duy nhất được database tuần tự hóa: chỉ một INSERT thắng, cái kia nhận conflict. Idempotency phía API có thêm ở [Rate limiting và idempotency](#/backend/middle/rate-limiting).
:::
:::en
## 5. At-least-once: retries and deduplication

Providers deliver webhooks **at-least-once**: if your endpoint doesn't return 2xx in time (error, timeout, mid-deploy), they **resend** on a backoff schedule, often spanning hours to days depending on the provider. Why not "exactly-once"? Because over a network the provider can't tell "the server never got it" from "the server got it and finished, but the response was lost". Their only safe choice is to resend, pushing deduplication onto you.

A typical timeline when your endpoint is slow:

| Delivery | What happens on your server | Provider sees | Result in DB |
|---|---|---|---|
| 1 | synchronous processing takes 35 seconds (stock call, email) | timeout, treated as failure | order already `paid`, email sent |
| 2 (minutes later) | processes everything again | `200` | without dedup: **a second email, stock decremented twice** |
| 2 (with dedup) | event ID already present, skip, return `200` immediately | `200` | unchanged |

Two lessons from the table:

**Answer fast, process later.** The endpoint only verifies the signature, stores the raw event in an "inbox" table and returns `200`. Emails, stock calls and shipping labels run in background jobs ([Background jobs and queues](#/backend/junior/background-jobs)). This isn't just optimization: a slow endpoint **creates** duplicates.

**Processing must be idempotent**: a second run has no extra effect. The standard approach: store `event.id` in a table with a **unique constraint**; a failed insert means it was already received, so skip. Recording the event and updating the order happen in **the same transaction**, so there's never a "marked processed but order unchanged" state if the worker dies midway.

Why rely on a **unique constraint** rather than "SELECT to check, then INSERT"? Because two deliveries can arrive **at the same time** on two different instances. Both SELECT, both see "not yet", both process. The unique constraint is the one point the database serializes: only one INSERT wins, the other gets a conflict. API-side idempotency is covered further in [Rate limiting and idempotency](#/backend/middle/rate-limiting).
:::

:::vi
## 6. Sự kiện đến sai thứ tự

Provider không hứa thứ tự giao webhook. Retry làm thứ tự càng lộn xộn: sự kiện A thất bại lần đầu, được gửi lại sau sự kiện B. Ví dụ thực tế: khách thử thẻ thứ nhất (bị từ chối), rồi thẻ thứ hai (thành công), sau đó được hoàn tiền. Các sự kiện được tạo theo thứ tự `failed(1) → succeeded(2) → refunded`, nhưng đến server theo thứ tự khác. Với state machine chỉ đi tiến:

| Thứ tự đến | Sự kiện | Trạng thái trước | Có hợp lệ? | Trạng thái sau |
|---|---|---|---|---|
| 1 | `payment.succeeded` (thẻ 2) | `pending` | ✅ `pending → paid` | `paid` |
| 2 | `payment.refunded` | `paid` | ✅ `paid → refunded` | `refunded` |
| 3 | `payment.failed` (thẻ 1, đến muộn do retry) | `refunded` | ❌ không có chuyển đổi | `refunded` (ghi log, bỏ qua) |

Nếu bạn viết code kiểu "nhận `failed` thì đặt status = failed", dòng 3 sẽ biến một đơn đã hoàn tiền thành "thất bại", và job tự động có thể mời khách thanh toán lại. Trường hợp ngược lại (`refunded` đến trước `succeeded`) thì sự kiện refund bị bỏ qua vì order chưa `paid`; đó là lúc cách tiếp cận thứ hai hoặc job đối soát cứu bạn.

Hai cách xử lý:
- **State machine chỉ đi tiến**: như bảng trên. Sự kiện không hợp lệ với trạng thái hiện tại thì bỏ qua và ghi log. Đơn giản, không tốn thêm API call, nhưng có thể bỏ lỡ sự kiện đến "quá sớm".
- **Coi webhook là "có gì đó thay đổi"**: khi nhận sự kiện, gọi API của provider để lấy **trạng thái hiện tại** của payment, rồi đồng bộ order theo đó. Không phụ thuộc thứ tự, tự sửa được trường hợp đến sớm, đổi lại tốn thêm một lần gọi API mỗi sự kiện và phụ thuộc vào việc API provider đang hoạt động.

**Kiểm tra số tiền và tiền tệ** trong sự kiện khớp với order trước khi đánh dấu `paid`. Lệch thì không tự chấp nhận mà cảnh báo cho người xử lý.
:::
:::en
## 6. Out-of-order events

Providers don't promise delivery order. Retries scramble it further: event A fails the first time and is redelivered after event B. A realistic example: the customer tries a first card (declined), then a second (succeeds), and is later refunded. The events are created in the order `failed(1) → succeeded(2) → refunded`, but arrive in a different order. With a forward-only state machine:

| Arrival order | Event | State before | Valid? | State after |
|---|---|---|---|---|
| 1 | `payment.succeeded` (card 2) | `pending` | ✅ `pending → paid` | `paid` |
| 2 | `payment.refunded` | `paid` | ✅ `paid → refunded` | `refunded` |
| 3 | `payment.failed` (card 1, late due to retry) | `refunded` | ❌ no such transition | `refunded` (logged, ignored) |

If your code says "on `failed`, set status = failed", row 3 turns a refunded order into "failed", and an automated job might invite the customer to pay again. The opposite case (`refunded` arriving before `succeeded`) gets the refund ignored because the order isn't `paid` yet; that's where the second approach or the reconciliation job saves you.

Two approaches:
- **Forward-only state machine**: as in the table. Events invalid for the current state are ignored and logged. Simple, no extra API calls, but it can miss events that arrive "too early".
- **Treat the webhook as "something changed"**: on receipt, call the provider's API for the payment's **current state** and sync the order to it. Order-independent and self-healing for early arrivals, at the cost of an extra API call per event and a dependency on the provider's API being up.

**Check the amount and currency** in the event match the order before marking it `paid`. On a mismatch, don't auto-accept; alert a human.
:::

```ts
// worker: idempotent, transactional, forward-only processing
export async function processPaymentEvent(event: ProviderEvent) {
  await db.transaction(async (tx) => {
    // 1) Deduplicate: unique constraint on provider_event_id
    const inserted = await tx.query(
      `INSERT INTO processed_events (provider_event_id, type, received_at)
       VALUES ($1, $2, now()) ON CONFLICT (provider_event_id) DO NOTHING RETURNING 1`,
      [event.id, event.type],
    )
    if (inserted.rowCount === 0) return // already handled

    const orderId = event.data.metadata.orderId
    const order = await tx.query(`SELECT amount, currency FROM orders WHERE id = $1 FOR UPDATE`, [orderId])
    if (order.rowCount === 0) throw new Error(`unknown order ${orderId}`)

    if (event.type === 'payment.succeeded') {
      const o = order.rows[0]
      if (event.data.amount !== o.amount || event.data.currency !== o.currency) {
        await alerts.raise('amount mismatch', { orderId, event: event.id }) // never auto-accept
        return
      }
      // 2) Forward-only transition: only from states where "paid" is valid
      const upd = await tx.query(
        `UPDATE orders SET status = 'paid', paid_at = now()
         WHERE id = $1 AND status IN ('pending', 'failed') RETURNING id`,
        [orderId],
      )
      if (upd.rowCount === 1) await outbox.enqueue(tx, 'order.paid', { orderId }) // email, fulfillment
    }

    if (event.type === 'payment.failed') {
      await tx.query(`UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`, [orderId])
    }

    if (event.type === 'payment.refunded') {
      await tx.query(`UPDATE orders SET status = 'refunded' WHERE id = $1 AND status = 'paid'`, [orderId])
      // If the order isn't 'paid' yet (out of order), the reconciliation job will fix it later
    }
  })
}
```

:::vi
## 7. Idempotency key khi gọi provider và tác dụng phụ qua outbox

**Idempotency key phía provider** giải quyết vấn đề đối xứng: lần này **bạn** là bên gọi qua mạng không tin cậy. Server gọi "tạo phiên thanh toán", request bị timeout. Provider đã tạo chưa? Bạn không biết. Gọi lại thì có thể tạo hai phiên; không gọi lại thì có thể không có phiên nào. Cơ chế idempotency key (nhiều provider hỗ trợ, thường qua một header):
1. Bạn gửi request kèm một key duy nhất cho **thao tác nghiệp vụ** đó, ví dụ `checkout-<orderId>`.
2. Provider lưu cặp (key, kết quả) trong một khoảng thời gian.
3. Request lặp lại với cùng key nhận **cùng kết quả** đã lưu, không tạo thêm gì.
4. Nhiều provider từ chối nếu cùng key nhưng tham số khác, để bắt bug dùng nhầm key.

Key phải gắn với **ý định**, không phải với từng lần thử: sinh key mới cho mỗi retry thì mất hết tác dụng. Endpoint `/api/checkout` của bạn áp dụng đúng nguyên tắc này với client (header `Idempotency-Key` và ràng buộc `UNIQUE (user_id, client_key)` trong code ở mục 2).

**Tác dụng phụ qua outbox.** Sau khi order thành `paid`, cần gửi email và gọi hệ thống giao hàng. Nếu gọi trực tiếp trong transaction rồi transaction rollback, email đã đi mất; nếu gọi sau commit rồi process chết, email không bao giờ đi. Đây là bài toán **dual write**. Mẫu **transactional outbox**: ghi một dòng "cần gửi sự kiện `order.paid`" vào bảng outbox **trong cùng transaction** với việc cập nhật order. Một tiến trình riêng đọc outbox và phát sự kiện, đánh dấu đã gửi. Hoặc cả hai cùng xảy ra, hoặc không gì xảy ra; consumer phía sau vẫn phải idempotent vì outbox cũng là at-least-once. Chi tiết ở [Giao dịch phân tán](#/backend/senior/distributed-transactions).
:::
:::en
## 7. Idempotency keys when calling the provider, and side effects via an outbox

**Provider-side idempotency keys** solve the mirror-image problem: this time **you** are the caller on an unreliable network. Your server calls "create payment session" and the request times out. Did the provider create it? You don't know. Retry and you may create two; don't and you may have none. The idempotency key mechanism (supported by many providers, usually via a header):
1. You send the request with a key unique to that **business operation**, e.g. `checkout-<orderId>`.
2. The provider stores the (key, result) pair for some period.
3. A repeated request with the same key gets **the same stored result**, creating nothing new.
4. Many providers reject the same key with different parameters, to catch key-reuse bugs.

The key must be tied to the **intent**, not to each attempt: a new key per retry defeats the purpose. Your own `/api/checkout` applies the same principle towards clients (the `Idempotency-Key` header and the `UNIQUE (user_id, client_key)` constraint in section 2's code).

**Side effects via an outbox.** Once the order is `paid`, you need to send an email and call shipping. Call them inside the transaction and roll back, and the email has already gone; call them after commit and crash, and it never goes. That's the **dual write** problem. The **transactional outbox** pattern: write a row "publish `order.paid`" into an outbox table **in the same transaction** as the order update. A separate process reads the outbox, publishes the event and marks it sent. Either both happen or neither does; downstream consumers must still be idempotent because the outbox is at-least-once too. Details in [Distributed transactions](#/backend/senior/distributed-transactions).
:::

:::vi
## 8. Đối soát (reconciliation)

Dù làm webhook cẩn thận đến đâu, vẫn có lúc lệch: endpoint lỗi quá thời gian retry của provider, bug trong code xử lý, sự kiện bị bỏ qua do đến quá sớm. Vì vậy hệ thống thanh toán nghiêm túc luôn có **đối soát**, ở hai nhịp:

**Đối soát gần thời gian thực** (job chạy mỗi vài phút), theo sơ đồ dưới đây:
1. Tìm order `pending` quá một ngưỡng (ví dụ 30 phút) mà đã có session.
2. Gọi API provider lấy trạng thái thật của payment.
3. Thành công và số tiền khớp: chuyển `paid` bằng đúng hàm chuyển trạng thái mà worker webhook dùng (để giữ một nguồn logic duy nhất).
4. Thất bại hoặc hết hạn: chuyển `failed`/`expired`.
5. Vẫn đang xử lý: để nguyên, lần sau kiểm tra lại; quá lâu thì cảnh báo.

**Đối soát hằng ngày**: so danh sách giao dịch từ provider (qua API hoặc báo cáo settlement) với bảng order và ledger của bạn. Ba loại chênh lệch đều phải ra cảnh báo cho người xử lý: provider có giao dịch mà bạn không có order `paid` tương ứng (tiền đã thu, hàng chưa giao), bạn có order `paid` mà provider không có giao dịch (giao hàng không thu tiền), và số tiền lệch.

**Ghi lại mọi sự kiện thô** đã nhận (bảng inbox), để điều tra và xử lý lại. **Ledger** (sổ cái) ghi các bút toán bất biến (thu, hoàn, phí) thay vì chỉ sửa một cột `status`; khi có tranh chấp hay kiểm toán, bạn có lịch sử đầy đủ.
:::
:::en
## 8. Reconciliation

However careful your webhook handling, things still drift: the endpoint was down longer than the provider's retry window, a bug in processing, an event ignored because it arrived too early. So serious payment systems always **reconcile**, on two cadences:

**Near-real-time reconciliation** (a job every few minutes), following the diagram below:
1. Find `pending` orders older than a threshold (e.g. 30 minutes) that have a session.
2. Call the provider's API for the payment's real state.
3. Succeeded with a matching amount: transition to `paid` using the very same transition function the webhook worker uses (one source of logic).
4. Failed or expired: transition to `failed`/`expired`.
5. Still processing: leave it, check next time; alert if it takes too long.

**Daily reconciliation**: compare the provider's transaction list (via API or settlement reports) with your orders and ledger. Three kinds of mismatch must alert a human: the provider has a transaction with no matching `paid` order (money taken, goods not shipped), you have a `paid` order with no provider transaction (goods shipped, no money), and amount differences.

**Keep every raw event** you received (the inbox table) for investigation and reprocessing. A **ledger** records immutable entries (charges, refunds, fees) instead of just editing a `status` column; in disputes or audits you have the full history.
:::

```mermaid
flowchart TD
    A["Every 5 min: find orders pending over 30 min"] --> B["Ask provider API for payment status"]
    B --> C{"Provider says"}
    C -- "succeeded" --> D{"Amount and currency match?"}
    D -- "Yes" --> E["Same transition fn as webhook: pending to paid, outbox event"]
    D -- "No" --> F["Alert a human, do not auto-accept"]
    C -- "failed or expired" --> G["Transition to failed or expired"]
    C -- "processing" --> H{"Older than max wait?"}
    H -- "No" --> I["Check again next run"]
    H -- "Yes" --> F
```

:::vi
## 9. Lỗi hay gặp

- **Tin giá từ client** (`amount` trong request body), cho phép khách tự đặt giá.
- **Đánh dấu đã thanh toán khi trình duyệt về trang `/success`**, hoặc đọc `?status=success` từ URL.
- **Không xác minh chữ ký webhook**, hoặc xác minh trên body đã parse lại, hoặc không kiểm tra timestamp.
- **Xử lý không idempotent**: webhook gửi lại hai lần thì gửi hai email, trừ kho hai lần, giao hai đơn.
- **Khử trùng bằng SELECT rồi INSERT** thay vì unique constraint, thua race khi hai lần gửi đến cùng lúc.
- **Gán trạng thái thẳng theo sự kiện** ("nhận failed thì status = failed") thay vì state machine chỉ đi tiến.
- **Xử lý nặng trong request webhook**, gây timeout và retry dây chuyền.
- **Không có idempotency key khi gọi provider**, hoặc sinh key mới mỗi lần retry.
- **Gửi email, gọi API ngoài trong transaction** thay vì qua outbox.
- **Dùng số thực cho tiền**, sai lệch khi làm tròn.
- **Không có đối soát**, lệch tiền chỉ được phát hiện khi khách khiếu nại.
- **Ghi log toàn bộ payload** có thông tin cá nhân hoặc dữ liệu nhạy cảm mà không che.
:::
:::en
## 9. Common mistakes

- **Trusting a client price** (`amount` in the request body), letting customers set their own price.
- **Marking orders paid when the browser hits `/success`**, or reading `?status=success` from the URL.
- **Not verifying webhook signatures**, verifying against a re-serialized body, or not checking the timestamp.
- **Non-idempotent handling**: a webhook delivered twice sends two emails, decrements stock twice, ships twice.
- **Deduplicating with SELECT-then-INSERT** instead of a unique constraint, losing the race when two deliveries arrive together.
- **Setting status straight from the event** ("on failed, status = failed") instead of a forward-only state machine.
- **Heavy work inside the webhook request**, causing timeouts and cascading retries.
- **No idempotency key when calling the provider**, or a new key on every retry.
- **Sending emails or calling external APIs inside the transaction** instead of via an outbox.
- **Floating point for money**, producing rounding errors.
- **No reconciliation**, so discrepancies surface only when customers complain.
- **Logging full payloads** containing personal or sensitive data without masking.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Vì sao không cập nhật đơn hàng thành "đã thanh toán" khi khách được chuyển về trang success? / Why not mark the order paid when the customer lands on the success page?</summary>

:::vi
Vì việc trình duyệt về trang success không chứng minh gì cả. Kẻ gian có thể tự gõ URL đó, và ngược lại khách thật có thể thanh toán thành công nhưng đóng tab trước khi được chuyển về, khi đó đơn hàng sẽ mãi ở trạng thái pending. Đường redirect và đường webhook là hai đường độc lập. Nguồn sự thật là webhook đã xác minh chữ ký từ provider, hoặc kết quả tôi tự gọi API provider để hỏi. Trang success chỉ hiển thị trạng thái bằng cách hỏi server của mình, và nếu webhook chưa tới thì hiển thị "đang xử lý".
:::
:::en
Because the browser reaching the success page proves nothing. An attacker can type that URL, and conversely a genuine customer may pay successfully but close the tab before the redirect, leaving the order pending forever. The redirect path and the webhook path are independent. The source of truth is a signature-verified webhook from the provider, or the result of me calling the provider's API. The success page just shows status by asking my own server, and if the webhook hasn't arrived it says "processing".
:::

</details>

<details>
<summary>Q2. Webhook "payment.succeeded" đến hai lần, có khi cùng lúc. Hệ thống của bạn xử lý thế nào? / The "payment.succeeded" webhook arrives twice, sometimes simultaneously. How does your system handle it?</summary>

:::vi
Lần đầu: xác minh chữ ký, lưu sự kiện, trả 200, worker xử lý trong một transaction: insert `event.id` vào bảng có unique constraint, chuyển order từ pending sang paid bằng câu UPDATE có điều kiện trạng thái, và ghi một bản ghi outbox để gửi email và giao hàng. Lần thứ hai: insert `event.id` bị trùng nên `ON CONFLICT DO NOTHING` không trả dòng nào, worker dừng ngay. Nếu hai lần đến song song trên hai instance, SELECT trước rồi INSERT sẽ thua race, nhưng unique constraint là điểm database tuần tự hóa: chỉ một insert thắng. UPDATE có điều kiện là lớp bảo vệ thứ hai. Email đi qua outbox nên cũng chỉ phát sinh một lần, và consumer của outbox cũng idempotent.
:::
:::en
First delivery: verify the signature, store the event, return 200, and a worker processes it in one transaction: insert `event.id` into a table with a unique constraint, move the order from pending to paid with a status-conditioned UPDATE, and write an outbox row for the email and fulfillment. Second delivery: the `event.id` insert conflicts, `ON CONFLICT DO NOTHING` returns no row, and the worker stops. If the two arrive in parallel on two instances, SELECT-then-INSERT would lose the race, but the unique constraint is the point the database serializes: only one insert wins. The conditional UPDATE is a second safeguard. The email goes through the outbox so it's produced once, and the outbox consumer is idempotent too.
:::

</details>

<details>
<summary>Q3. Giải thích cách xác minh chữ ký webhook bằng HMAC. Vì sao cần timestamp? / Explain HMAC webhook signature verification. Why is a timestamp needed?</summary>

:::vi
Provider và tôi chia sẻ một secret. Provider ký chuỗi gồm timestamp và raw body bằng HMAC-SHA256 với secret đó, gửi chữ ký và timestamp trong header. Tôi lấy đúng byte của raw body, dựng lại chuỗi, tính HMAC và so sánh bằng `timingSafeEqual`. Không có secret thì không tạo được chữ ký đúng, và sửa một byte body là chữ ký sai. Timestamp nằm trong chuỗi được ký để chống replay: nếu chỉ ký body, kẻ gian bắt được một webhook hợp lệ có thể gửi lại bất cứ lúc nào. Khi timestamp được ký, họ không sửa được nó, và tôi từ chối request ngoài cửa sổ vài phút. Lỗi hay gặp nhất là xác minh trên body đã parse rồi stringify lại.
:::
:::en
The provider and I share a secret. The provider signs a string of the timestamp and raw body with HMAC-SHA256 using that secret, and sends the signature and timestamp in headers. I take the exact raw body bytes, rebuild the string, compute the HMAC and compare with `timingSafeEqual`. Without the secret you can't produce a valid signature, and changing one byte of the body invalidates it. The timestamp is inside the signed string to stop replays: if only the body were signed, an attacker who captured one valid webhook could resend it any time. With the timestamp signed they can't alter it, and I reject requests outside a window of a few minutes. The most common bug is verifying a body that was parsed and re-stringified.
:::

</details>

<details>
<summary>Q4. Khách bấm "Thanh toán", request bị timeout, frontend tự retry. Làm sao để không tính tiền hai lần? / The customer clicks "Pay", the request times out, and the frontend retries. How do you avoid charging twice?</summary>

:::vi
Ở nhiều tầng. Frontend tắt nút sau lần bấm đầu và gửi kèm một idempotency key sinh một lần cho lần checkout đó. Server có ràng buộc unique trên (user, key), nên retry cùng key trả lại order và phiên cũ thay vì tạo mới. Khi gọi provider, server gửi idempotency key dựa trên `orderId`, nên nếu lời gọi tới provider timeout và gọi lại, provider trả lại cùng phiên thay vì tạo cái mới. Key gắn với ý định, không sinh mới mỗi lần thử. Cuối cùng, mỗi order chỉ chuyển sang paid một lần nhờ state machine, và đối soát phát hiện nếu vẫn có giao dịch thừa để hoàn tiền.
:::
:::en
At several layers. The frontend disables the button after the first click and sends an idempotency key generated once for that checkout. The server has a unique constraint on (user, key), so a retry with the same key returns the existing order and session instead of creating new ones. When calling the provider, the server sends an idempotency key derived from `orderId`, so if that call times out and is retried, the provider returns the same session rather than a new one. Keys are tied to intent, not regenerated per attempt. Finally, each order can move to paid only once thanks to the state machine, and reconciliation catches any extra charge to refund.
:::

</details>

<details>
<summary>Q5. Webhook endpoint của bạn bị lỗi 6 tiếng hôm qua. Bạn khôi phục thế nào? / Your webhook endpoint was broken for 6 hours yesterday. How do you recover?</summary>

:::vi
Trước tiên sửa endpoint và deploy. Nhiều provider sẽ tự gửi lại các webhook thất bại theo lịch retry, và vì xử lý của tôi idempotent nên nhận lại không gây hại. Một số provider còn cho phép gửi lại sự kiện thủ công từ dashboard hoặc liệt kê sự kiện qua API, tôi dùng nó cho phần còn thiếu. Song song, job đối soát quét các order pending trong khoảng thời gian đó, gọi API provider lấy trạng thái thật và cập nhật bằng cùng hàm chuyển trạng thái. Sau đó tôi so tổng giao dịch của provider với hệ thống trong ngày đó, xử lý các đơn bị chậm (email, giao hàng) và thông báo cho bộ phận hỗ trợ. Cuối cùng thêm cảnh báo khi tỉ lệ lỗi của webhook endpoint tăng, để lần sau phát hiện trong vài phút.
:::
:::en
First, fix the endpoint and deploy. Many providers will redeliver failed webhooks on their retry schedule, and since my processing is idempotent, redelivery is harmless. Some providers also let you resend events from the dashboard or list them via API, which I use for anything missing. In parallel, the reconciliation job scans pending orders from that window, asks the provider's API for the real state and updates them through the same transition function. Then I compare the provider's totals with ours for that day, handle delayed orders (emails, shipping) and inform support. Finally, I add an alert on the webhook endpoint's error rate so next time it's caught within minutes.
:::

</details>

:::vi
## 11. Tóm tắt

- Server tính tiền, client chỉ gửi ý định mua; tiền lưu bằng số nguyên theo đơn vị nhỏ nhất kèm tiền tệ. Số thẻ nhập trên trang của provider.
- Đường redirect và đường webhook độc lập: webhook đã xác minh (hoặc gọi API provider) là nguồn sự thật, không phải trang success.
- Order là state machine chỉ đi tiến; chuyển trạng thái bằng UPDATE có điều kiện để nguyên tử.
- HMAC trên timestamp + raw body chống giả mạo và replay; so sánh thời gian hằng định, hỗ trợ xoay secret.
- Webhook là at-least-once và có thể sai thứ tự: trả lời nhanh, khử trùng bằng unique constraint trên event ID, bỏ qua chuyển đổi không hợp lệ.
- Idempotency key gắn với ý định, dùng cả khi nhận checkout lẫn khi gọi provider; tác dụng phụ đi qua transactional outbox.
- Đối soát định kỳ và hằng ngày, cùng ledger, để phát hiện và giải thích mọi chênh lệch.
:::
:::en
## 11. Summary

- The server computes the amount; the client only expresses intent. Store money as integer minor units with a currency. Card details go on the provider's page.
- The redirect path and webhook path are independent: a verified webhook (or a provider API call) is the source of truth, not the success page.
- An order is a forward-only state machine; transitions use conditional UPDATEs to be atomic.
- HMAC over timestamp + raw body stops forgery and replay; compare in constant time and support secret rotation.
- Webhooks are at-least-once and may arrive out of order: answer fast, dedupe with a unique constraint on the event ID, ignore invalid transitions.
- Idempotency keys are tied to intent, used both when accepting checkouts and when calling the provider; side effects go through a transactional outbox.
- Reconcile periodically and daily, with a ledger, to detect and explain every discrepancy.
:::
