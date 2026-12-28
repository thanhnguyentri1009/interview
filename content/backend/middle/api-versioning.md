---
title_vi: Versioning API và tương thích ngược
title_en: API versioning and backward compatibility
summary_vi: Một khi API đã có người dùng, mọi thay đổi đều có thể làm hỏng client mà bạn không kiểm soát, như app mobile chưa cập nhật. Bài này chỉ ra client cũ vỡ chính xác ở đâu, phân biệt thay đổi phá vỡ và không phá vỡ, cách server giải quyết version cho từng request, so sánh các chiến lược versioning (kể cả date-based), quy trình deprecation và expand/contract theo từng pha.
summary_en: Once an API has consumers, any change can break clients you don't control, like mobile apps that haven't updated. This shows exactly where old clients break, distinguishes breaking from non-breaking changes, how the server resolves a version per request, compares versioning strategies (including date-based), the deprecation process, and expand/contract phase by phase.
tags: api, versioning, rest, backward-compatibility, deprecation, interview
---

:::vi
## 1. Vì sao API khó thay đổi?

Code nội bộ thì đổi tên hàm, IDE sửa mọi chỗ gọi, xong. API thì khác: **client nằm ngoài tầm kiểm soát** của bạn.

- **App mobile:** người dùng có thể không cập nhật app trong nhiều tháng. Bản app cũ vẫn gọi API theo hợp đồng cũ.
- **Đối tác và khách hàng tích hợp:** họ có lịch release riêng, không thể bắt họ sửa code trong một tuần.
- **Service nội bộ của team khác:** deploy độc lập, nên trong lúc deploy luôn có khoảnh khắc bản cũ và bản mới cùng chạy.
- **Frontend web:** trình duyệt người dùng có thể vẫn chạy bundle JS cũ (tab mở từ hôm qua) gọi tới backend vừa deploy.

Vì vậy API là một **hợp đồng** (contract). Nguyên tắc số một: **ưu tiên tiến hóa API theo cách tương thích ngược**, và chỉ tạo version mới khi thực sự phải phá vỡ hợp đồng. Versioning không phải là mục tiêu, mà là phương án cuối khi không thể tương thích.

Một quy luật đáng nhớ (thường gọi là Hyrum's Law): với đủ nhiều người dùng, **mọi hành vi quan sát được** của API sẽ có người phụ thuộc vào, kể cả những thứ bạn không hề hứa, như thứ tự các phần tử trong mảng hay nội dung thông báo lỗi.
:::
:::en
## 1. Why are APIs hard to change?

With internal code you rename a function, the IDE fixes every call site, done. APIs are different: **the clients are outside your control**.

- **Mobile apps:** users may not update for months. Old app versions keep calling the API under the old contract.
- **Partners and integrating customers:** they have their own release schedules; you can't make them change code within a week.
- **Other teams' internal services:** they deploy independently, so during any deploy there's a moment when old and new versions run side by side.
- **Web frontends:** a user's browser may still run an old JS bundle (a tab opened yesterday) calling a backend that was just deployed.

So an API is a **contract**. Rule number one: **prefer evolving the API in backward-compatible ways**, and create a new version only when you truly must break the contract. Versioning isn't the goal; it's the last resort when compatibility is impossible.

A law worth remembering (often called Hyrum's Law): with enough users, **every observable behavior** of an API will be depended on by somebody, including things you never promised, such as the order of array elements or the text of error messages.
:::

:::vi
## 2. Thay đổi nào phá vỡ, thay đổi nào không?

Nguyên tắc nền tảng là **Robustness principle** (nguyên tắc Postel) áp dụng cho hai phía: server **chấp nhận** rộng rãi với input, client **bỏ qua** những trường nó không biết trong response. Nếu client được viết theo nguyên tắc "tolerant reader" này, server có thể thêm trường thoải mái.

Quy tắc dễ nhớ: với **response**, có thể **thêm** nhưng không được **bớt hay đổi**; với **request**, có thể **nới lỏng** nhưng không được **siết chặt**.
:::
:::en
## 2. Which changes break, which don't?

The foundation is the **Robustness principle** (Postel's law) applied to both sides: the server is **liberal** in what it accepts, and the client **ignores** response fields it doesn't know. If clients follow this "tolerant reader" approach, the server can add fields freely.

An easy rule: for **responses**, you can **add** but not **remove or change**; for **requests**, you can **relax** but not **tighten**.
:::

| Thay đổi / Change | Phá vỡ? / Breaking? |
|---|---|
| Thêm endpoint mới / Add a new endpoint | ✅ Không / No |
| Thêm trường vào response / Add a response field | ✅ Không (nếu client bỏ qua trường lạ) / No (if clients ignore unknown fields) |
| Thêm tham số request **tùy chọn** có mặc định / Add an **optional** request parameter with a default | ✅ Không / No |
| Bớt trường khỏi response / Remove a response field | ❌ Có / Yes |
| Đổi tên trường / Rename a field | ❌ Có (= bớt + thêm) / Yes (= remove + add) |
| Đổi kiểu dữ liệu (`id` số → chuỗi) / Change a type (numeric `id` → string) | ❌ Có / Yes |
| Thêm tham số request **bắt buộc** / Add a **required** request parameter | ❌ Có / Yes |
| Siết validation (max length 255 → 100) / Tighten validation | ❌ Có / Yes |
| Đổi status code, đổi format lỗi / Change status codes or error format | ❌ Có / Yes |
| Đổi ý nghĩa của trường (giá có VAT → không VAT) / Change a field's meaning (price incl. tax → excl. tax) | ❌ Có, và nguy hiểm nhất vì không báo lỗi / Yes, and the most dangerous since nothing errors |
| Thêm giá trị mới vào enum trong response / Add a new enum value in a response | ⚠️ Tùy client: `switch` không có `default` sẽ vỡ / Depends: a `switch` without `default` breaks |
| Đổi mặc định phân trang, thứ tự sắp xếp / Change default page size or sort order | ⚠️ Thường là có trong thực tế / Usually yes in practice |

:::vi
Hai trường hợp ⚠️ đáng chú ý. **Enum:** nếu tài liệu ghi rõ "client phải xử lý giá trị không biết" ngay từ đầu, thêm giá trị là an toàn; nếu không, hãy coi là phá vỡ. **Thay đổi ngữ nghĩa** nguy hiểm nhất vì code client vẫn chạy, chỉ là chạy sai, như số tiền bị tính sai mà không ai phát hiện. Khi ngữ nghĩa đổi, hãy tạo trường mới với tên mới (`priceExclTax`) thay vì đổi ý nghĩa trường cũ.
:::
:::en
The two ⚠️ cases deserve attention. **Enums:** if the docs said from day one that "clients must handle unknown values", adding a value is safe; otherwise treat it as breaking. **Semantic changes** are the most dangerous because client code keeps running, just incorrectly, like amounts being miscalculated without anyone noticing. When meaning changes, add a new field with a new name (`priceExclTax`) instead of changing the old field's meaning.
:::

:::vi
### Bên trong: một client cũ "vỡ" chính xác ở đâu

"Phá vỡ" không phải là khái niệm trừu tượng. Nó xảy ra ở một dòng code cụ thể phía client, thường là lúc **giải mã (deserialize)** JSON thành object có kiểu. Theo dõi một app mobile nhận response có thay đổi:
1. App gửi request, nhận về chuỗi JSON.
2. Thư viện giải mã đi qua từng khóa trong JSON và so với định nghĩa model mà app được biên dịch kèm, **từ lúc phát hành**, không đổi được nữa.
3. Gặp **khóa lạ** (server vừa thêm trường): thư viện "tolerant" bỏ qua; thư viện nghiêm ngặt ném lỗi. Hành vi mặc định khác nhau giữa các thư viện: ví dụ `Codable` của Swift bỏ qua khóa lạ, còn `kotlinx.serialization` mặc định báo lỗi trừ khi bật `ignoreUnknownKeys`. Đây là lý do "thêm trường" chỉ an toàn **khi client được viết đúng**.
4. **Thiếu khóa** mà model khai báo bắt buộc (server vừa xóa trường): gần như mọi thư viện đều báo lỗi.
5. **Sai kiểu** (`id` từ số thành chuỗi): lỗi giải mã. Với nhiều app, lỗi giải mã ở một trường làm hỏng **cả màn hình**, không chỉ trường đó.
6. **Giá trị enum lạ** (`status: "refunded_partial"`): nếu model ánh xạ thẳng chuỗi sang enum đóng, giải mã thất bại; nếu qua được, một `switch` thiếu nhánh mặc định có thể rơi vào trạng thái không xác định.
7. **Đổi ngữ nghĩa**: không bước nào ở trên lỗi. App hiển thị con số sai một cách tự tin.

Bài học thiết kế: server không kiểm soát được bước 2 của client, nên phải giả định client nghiêm ngặt nhất có thể, trừ khi chính bạn viết SDK và đã đảm bảo tolerant reader.

**Cửa sổ deploy: phá vỡ ngay cả trong nội bộ.** Kể cả khi bạn sở hữu cả hai phía, deploy kiểu rolling nghĩa là có một khoảng thời gian bản cũ và bản mới **cùng chạy**. Sơ đồ dưới đây cho thấy cả hai chiều đều có thể hỏng: bản app mới gọi vào pod server cũ chưa có trường mới, và bản app cũ gọi vào pod server mới đã đổi hợp đồng.
:::
:::en
### Underneath: exactly where an old client "breaks"

"Breaking" isn't abstract. It happens at a specific line of client code, usually when **deserializing** JSON into a typed object. Follow a mobile app receiving a changed response:
1. The app sends a request and gets back a JSON string.
2. The decoding library walks each key in the JSON and compares it with the model the app was compiled with **at release time**, which can no longer change.
3. On an **unknown key** (the server added a field): a "tolerant" library ignores it; a strict one throws. Defaults differ between libraries: Swift's `Codable` ignores unknown keys, for example, while `kotlinx.serialization` throws by default unless `ignoreUnknownKeys` is enabled. That's why "adding a field" is only safe **when clients are written correctly**.
4. A **missing key** the model declares required (the server removed a field): nearly every library errors.
5. A **wrong type** (`id` from number to string): a decoding error. In many apps, a decoding error on one field breaks **the whole screen**, not just that field.
6. An **unknown enum value** (`status: "refunded_partial"`): if the model maps the string straight into a closed enum, decoding fails; if it gets through, a `switch` without a default branch may land in an undefined state.
7. A **semantic change**: none of the steps above fails. The app confidently shows the wrong number.

The design lesson: the server can't control the client's step 2, so it must assume the strictest possible client, unless you write the SDK yourself and guarantee a tolerant reader.

**The deploy window: breakage even internally.** Even when you own both sides, a rolling deploy means a period where old and new versions run **side by side**. The diagram below shows both directions can fail: a new app build calling an old server pod that lacks the new field, and an old app build calling a new server pod that changed the contract.
:::

```mermaid
sequenceDiagram
    participant NewApp as Client build N+1
    participant OldApp as Client build N
    participant LB as Load balancer
    participant OldPod as Server pod v41
    participant NewPod as Server pod v42
    Note over OldPod,NewPod: rolling deploy in progress, both versions live
    NewApp->>LB: GET /orders/1 expects field currency
    LB->>OldPod: routed to old pod
    OldPod-->>NewApp: no currency field, new client must tolerate absence
    OldApp->>LB: GET /orders/1 expects total as number
    LB->>NewPod: routed to new pod
    NewPod-->>OldApp: total as object, decode error if contract changed in place
    Note over NewApp,NewPod: Only additive, optional changes survive both directions
```

:::vi
## 3. Các chiến lược versioning

Khi buộc phải phá vỡ, version được đặt ở đâu?

- **URI path** (`/v1/orders`, `/v2/orders`): phổ biến nhất, rõ ràng, dễ thấy trong log, dễ định tuyến ở gateway, dễ test bằng trình duyệt hay curl, cache theo URL tự nhiên. Nhược điểm: về lý thuyết REST, cùng một tài nguyên lại có hai URL; và thường dẫn tới việc version **cả API** dù chỉ một endpoint thay đổi.
- **Header tùy chỉnh** (`Api-Version: 2`) hoặc **media type** (`Accept: application/vnd.myapp.v2+json`): URL sạch, version được từng tài nguyên. Nhược điểm: khó thấy, khó test thủ công, phải cấu hình cache phân biệt theo header (`Vary`).
- **Query parameter** (`?api-version=2`): dễ dùng, nhưng dễ bị bỏ quên và lẫn với tham số nghiệp vụ.
- **Date-based versioning:** version là một ngày, ví dụ `2024-06-01`. Stripe là ví dụ nổi tiếng: mỗi tài khoản được "ghim" vào version tại thời điểm tích hợp, gửi header để chọn version khác. Bên trong, server chỉ chạy code mới nhất và có một chuỗi lớp chuyển đổi để biến response mới thành dạng của từng version cũ. Rất thân thiện với khách hàng nhưng tốn công xây dựng hạ tầng.

Không có chiến lược nào đúng tuyệt đối. Với hầu hết API công khai và API cho mobile, **URI path với major version** là lựa chọn thực dụng. Điều quan trọng hơn là **nhất quán** và có chính sách rõ ràng.

**Semantic versioning** (MAJOR.MINOR.PATCH) hợp với thư viện và SDK. Với HTTP API, thường chỉ lộ **major version** ra ngoài, vì thay đổi minor (thêm trường) theo định nghĩa là tương thích nên client không cần chọn.

**GraphQL** đi theo hướng khác: một endpoint duy nhất, không version, tiến hóa schema bằng cách thêm trường mới và đánh dấu trường cũ `@deprecated`, nhờ client chỉ lấy đúng trường nó yêu cầu nên server biết trường nào còn được dùng. **gRPC/Protobuf** dựa vào số thứ tự trường: không bao giờ tái sử dụng số của trường đã xóa (`reserved`), và thêm trường mới với số mới là tương thích hai chiều. (So sánh các kiểu API ở [REST vs GraphQL vs gRPC](#/backend/middle/api-styles).)
:::
:::en
## 3. Versioning strategies

When you must break, where does the version go?

- **URI path** (`/v1/orders`, `/v2/orders`): the most common; explicit, visible in logs, easy to route at a gateway, easy to test with a browser or curl, naturally cached per URL. Downsides: in REST theory, one resource now has two URLs; and it tends to version the **whole API** even when only one endpoint changed.
- **Custom header** (`Api-Version: 2`) or **media type** (`Accept: application/vnd.myapp.v2+json`): clean URLs, per-resource versioning. Downsides: less visible, harder to test by hand, caches must vary on the header (`Vary`).
- **Query parameter** (`?api-version=2`): easy to use, but easy to forget and mixed up with business parameters.
- **Date-based versioning:** the version is a date, e.g. `2024-06-01`. Stripe is the well-known example: each account is "pinned" to the version current when it integrated, and can send a header to choose another. Internally the server runs only the latest code, with a chain of transformation layers that convert the new response into each older version's shape. Very customer-friendly, but the infrastructure takes work to build.

No strategy is absolutely right. For most public and mobile APIs, **URI path with a major version** is the pragmatic choice. What matters more is **consistency** and a clear policy.

**Semantic versioning** (MAJOR.MINOR.PATCH) suits libraries and SDKs. For HTTP APIs, usually only the **major version** is exposed, since minor changes (added fields) are compatible by definition, so clients don't need to choose.

**GraphQL** takes another path: a single unversioned endpoint, evolving the schema by adding fields and marking old ones `@deprecated`; since clients request exactly the fields they need, the server knows which fields are still in use. **gRPC/Protobuf** relies on field numbers: never reuse a deleted field's number (`reserved`), and adding fields with new numbers is compatible in both directions. (API styles are compared in [REST vs GraphQL vs gRPC](#/backend/middle/api-styles).)
:::

:::vi
### Bên trong: server chọn version cho một request thế nào

Dù đặt version ở đâu, phía server luôn có một bước **giải quyết version** (version resolution) trước khi chạy logic. Một thiết kế phổ biến, làm từng bước:
1. Đọc version tường minh theo thứ tự ưu tiên đã quy định: path (`/v2/...`), rồi header (`Api-Version`), rồi query.
2. Không có version tường minh: dùng version **ghim** theo client (ví dụ version gắn với API key lúc tích hợp). Đây là cách mô hình date-based tránh việc client cũ đột nhiên nhận hành vi mới.
3. Không có ghim: dùng mặc định đã công bố. Lưu ý: mặc định là "mới nhất" thì mỗi lần ra version mới, mọi client không ghi version đều bị đổi hợp đồng âm thầm. Mặc định nên là một version cố định, hoặc bắt buộc khai báo.
4. Version không tồn tại hoặc đã tắt: trả lỗi rõ ràng (`400` cho version không hợp lệ, `410 Gone` cho version đã ngừng).
5. Gắn version đã chọn vào context của request, log và metric (để đo ai còn dùng gì), rồi định tuyến sang serializer/handler tương ứng.

**Versioning qua header và cache.** Với URL path, khóa cache của CDN mặc định là URL, nên `/v1/orders/1` và `/v2/orders/1` tự nhiên tách biệt. Với header, cùng một URL trả hai nội dung khác nhau. Nếu server không trả `Vary: Api-Version`, CDN lưu response của request đầu tiên (giả sử v2) và trả nó cho cả client v1 tiếp theo. Có `Vary`, CDN đưa giá trị header vào khóa cache. Một số CDN xử lý `Vary` hạn chế, nên cần kiểm tra cụ thể nền tảng của bạn.

**Date-based versioning chạy bên trong thế nào.** Thay vì duy trì nhiều bản code, server chỉ có **logic mới nhất** cộng một chuỗi **bộ chuyển đổi version** (version change), mỗi bộ biết cách biến response của version N thành dạng của version N−1. Với một request ghim vào version cũ:
1. Chạy logic mới nhất, tạo response theo hợp đồng mới nhất.
2. Áp lần lượt các bộ chuyển đổi **từ mới về cũ**, dừng lại khi tới version của client. Ví dụ bộ "2025-03: tách `total` thành object" làm ngược lại: gộp object về số.
3. Trả kết quả. Request cũng có thể đi qua chuỗi theo chiều ngược lại (cũ lên mới) để logic chỉ cần hiểu dạng mới nhất.

Ưu điểm: thêm version mới chỉ là thêm một bộ chuyển đổi nhỏ, logic nghiệp vụ không bao giờ phân nhánh theo version. Nhược điểm: chuỗi dài dần, mỗi bộ chuyển đổi phải được test, và có những thay đổi (đổi hẳn hành vi, không chỉ hình dạng dữ liệu) khó diễn tả thành phép biến đổi.
:::
:::en
### Underneath: how the server picks a version for a request

Wherever the version lives, the server always has a **version resolution** step before running any logic. A common design, step by step:
1. Read an explicit version in a defined precedence: path (`/v2/...`), then header (`Api-Version`), then query.
2. No explicit version: use the version **pinned** to the client (e.g. the version attached to the API key at integration time). This is how the date-based model keeps old clients from suddenly getting new behavior.
3. No pin: use the published default. Beware: if the default is "latest", every new release silently changes the contract for every client that didn't specify one. The default should be a fixed version, or declaring one should be mandatory.
4. Unknown or retired version: return a clear error (`400` for an invalid version, `410 Gone` for a retired one).
5. Attach the chosen version to the request context, logs and metrics (to measure who still uses what), then route to the matching serializer/handler.

**Header versioning and caching.** With URL paths, a CDN's cache key defaults to the URL, so `/v1/orders/1` and `/v2/orders/1` are naturally separate. With headers, one URL returns two different bodies. If the server doesn't send `Vary: Api-Version`, the CDN stores the first response (say v2) and serves it to the next v1 client too. With `Vary`, the CDN includes the header value in the cache key. Some CDNs have limited `Vary` support, so check your platform specifically.

**How date-based versioning works inside.** Instead of maintaining several copies of the code, the server has only **the latest logic** plus a chain of **version changes**, each knowing how to turn a version-N response into version N−1's shape. For a request pinned to an old version:
1. Run the latest logic and produce a response in the latest contract.
2. Apply the version changes **from newest to oldest**, stopping at the client's version. E.g. the change "2025-03: split `total` into an object" runs in reverse: fold the object back into a number.
3. Return the result. Requests can also pass through the chain in the other direction (old to new) so the logic only understands the newest shape.

Upside: adding a version is just adding one small change module, and business logic never branches on version. Downside: the chain keeps growing, every change module must be tested, and some changes (actual behavior changes, not just data shape) are hard to express as a transformation.
:::

```mermaid
flowchart LR
    REQ["Request pinned to 2024-06-01"] --> RES["Version resolution: path, header, pinned key, default"]
    RES --> LOGIC["Latest business logic"]
    LOGIC --> R0["Response in latest shape 2025-09-01"]
    R0 --> C1["Change 2025-09: rename field back"]
    C1 --> C2["Change 2025-03: fold total object into number"]
    C2 --> STOP{"Reached 2024-06-01?"}
    STOP -- "Yes" --> OUT["Response in 2024-06-01 shape"]
```

:::vi
## 4. Expand / contract: đổi mà không phá

Phần lớn thay đổi "phá vỡ" có thể chia thành các bước tương thích, gọi là **expand/contract** (hoặc parallel change):

1. **Expand:** thêm cái mới bên cạnh cái cũ. Response trả cả `name` lẫn `fullName`; request chấp nhận cả hai.
2. **Migrate:** cập nhật tài liệu, SDK, client chuyển dần sang cái mới. Theo dõi số request còn dùng cái cũ.
3. **Contract:** khi lượng dùng cái cũ về 0 (hoặc hết hạn deprecation), xóa cái cũ.

Ví dụ: đổi `id` từ số sang chuỗi (để chuyển sang UUID). Không đổi kiểu trường `id` tại chỗ; thêm trường `uid` dạng chuỗi, chuyển client sang dùng `uid`, rồi mới bỏ `id` ở version sau. Cùng kỹ thuật này được dùng cho schema database ([Migration schema không downtime](#/backend/senior/zero-downtime-migration)).

Bên trong code, cách tổ chức phổ biến là **một tầng domain/service duy nhất** và **nhiều tầng biểu diễn** (controller + DTO/serializer) cho từng version. Logic nghiệp vụ không bị nhân đôi; chỉ việc chuyển đổi request/response là khác nhau. Tránh copy cả thư mục `v1` thành `v2`, vì sửa bug sẽ phải sửa hai nơi.
:::
:::en
## 4. Expand / contract: change without breaking

Most "breaking" changes can be split into compatible steps, known as **expand/contract** (or parallel change):

1. **Expand:** add the new thing alongside the old. The response returns both `name` and `fullName`; the request accepts either.
2. **Migrate:** update docs, SDKs, and move clients over. Track how many requests still use the old one.
3. **Contract:** once old usage reaches zero (or the deprecation period ends), remove the old thing.

Example: changing `id` from a number to a string (moving to UUIDs). Don't change the `id` field's type in place; add a string `uid` field, move clients to `uid`, then drop `id` in a later version. The same technique applies to database schemas ([Zero-downtime schema migrations](#/backend/senior/zero-downtime-migration)).

In code, a common structure is **one domain/service layer** and **several presentation layers** (controllers + DTOs/serializers) per version. Business logic isn't duplicated; only request/response mapping differs. Avoid copying the whole `v1` folder to `v2`, or every bug fix has to be made twice.
:::

```ts
// One domain model, version-specific serializers
interface Order { id: string; legacyId: number; customerName: string; totalCents: number; status: OrderStatus }

const serializeV1 = (o: Order) => ({
  id: o.legacyId,                  // v1 contract: numeric id
  customer_name: o.customerName,
  total: o.totalCents / 100,       // v1 contract: decimal amount
  status: o.status === 'refunded_partial' ? 'refunded' : o.status, // v1 never had the new value
})

const serializeV2 = (o: Order) => ({
  id: o.id,                        // string id
  customerName: o.customerName,
  total: { amount: o.totalCents, currency: 'VND' }, // explicit money object
  status: o.status,
})

const v1 = express.Router()
const v2 = express.Router()
v1.get('/orders/:id', async (req, res) => {
  const order = await orderService.getByLegacyId(Number(req.params.id))
  res.set({
    Deprecation: '@1767225600',                // RFC 9745: deprecated since 2026-01-01 (Unix seconds)
    Sunset: 'Wed, 30 Jun 2027 23:59:59 GMT',   // RFC 8594: when it will stop working
    Link: '</v2/orders>; rel="successor-version"',
  })
  metrics.increment('api.v1.orders.get', { client: req.header('x-client-id') ?? 'unknown' })
  res.json(serializeV1(order))
})
v2.get('/orders/:id', async (req, res) => res.json(serializeV2(await orderService.get(req.params.id))))

app.use('/v1', v1)
app.use('/v2', v2)
```

:::vi
### Expand/contract theo thời gian: trạng thái ở từng pha

Lấy ví dụ đổi `total` (số thập phân) thành `money` (`{ amount, currency }`) cho app mobile. Bảng dưới theo dõi server trả gì, client đọc gì, và chỉ số nào quyết định chuyển pha:

| Pha | Server trả | Client cũ (build N) | Client mới (build N+1) | Điều kiện sang pha tiếp |
|---|---|---|---|---|
| 0. Ban đầu | `total` | đọc `total` | chưa có | |
| 1. Expand | `total` và `money` | đọc `total`, bỏ qua `money` | đọc `money`, **phải chịu được khi thiếu** `money` (pod cũ trong lúc deploy) | deploy server xong hoàn toàn |
| 2. Migrate | `total` và `money` | vẫn chạy | phát hành lên store | tỷ lệ request từ build cũ giảm dần, đo qua header phiên bản app |
| 3. Deprecate | như trên, kèm header `Deprecation`/`Sunset` | vẫn chạy; force update nếu dưới phiên bản tối thiểu | chạy | lượng dùng `total` gần 0 hoặc tới ngày sunset |
| 4. Contract | chỉ `money` | bị chặn bởi force update | chạy | |

Ba điểm dễ sai: (a) client mới phải chịu được **thiếu** trường mới, vì trong pha 1 vẫn có pod cũ; (b) không nhảy sang pha 4 dựa trên cảm giác, mà dựa trên **số đo** (request nào còn đọc trường cũ); (c) cả hai trường phải được tính **từ cùng một nguồn dữ liệu**, nếu không trong pha 1–3 hai trường có thể lệch nhau.
:::
:::en
### Expand/contract over time: state in each phase

Take changing `total` (a decimal) into `money` (`{ amount, currency }`) for a mobile app. The table tracks what the server returns, what clients read, and which signal moves you to the next phase:

| Phase | Server returns | Old client (build N) | New client (build N+1) | Condition for next phase |
|---|---|---|---|---|
| 0. Start | `total` | reads `total` | doesn't exist | |
| 1. Expand | `total` and `money` | reads `total`, ignores `money` | reads `money`, **must tolerate missing** `money` (old pods during deploy) | server deploy fully complete |
| 2. Migrate | `total` and `money` | still works | shipped to the stores | share of requests from old builds falling, measured via the app version header |
| 3. Deprecate | same, plus `Deprecation`/`Sunset` headers | still works; force update below the minimum version | works | usage of `total` near zero or sunset date reached |
| 4. Contract | only `money` | blocked by force update | works | |

Three easy mistakes: (a) the new client must tolerate the new field being **absent**, since old pods still exist in phase 1; (b) don't jump to phase 4 on a hunch, but on **measurements** (which requests still read the old field); (c) both fields must be computed **from the same source data**, or they can drift apart during phases 1–3.
:::

```mermaid
stateDiagram-v2
    [*] --> Start
    Start --> Expand: add money next to total
    Expand --> Migrate: server fully deployed
    Migrate --> Deprecate: new app build adopted
    Deprecate --> Contract: old field usage near zero or sunset date
    Contract --> [*]
    Migrate --> Expand: bug found, keep both fields longer
```

:::vi
## 5. Deprecation: nghỉ hưu một version có trách nhiệm

Mỗi version còn sống là chi phí: code phải duy trì, test phải chạy, lỗ hổng bảo mật phải vá ở mọi version. Nhưng tắt version cũ đột ngột là phá vỡ khách hàng. Quy trình tốt gồm:

1. **Chính sách công bố trước:** ví dụ "mỗi major version được hỗ trợ ít nhất 12 tháng sau khi version kế tiếp ra mắt". Khách hàng cần biết trước để lên kế hoạch.
2. **Đo lường:** biết **ai** còn dùng version cũ. Bắt buộc client gửi định danh (API key, `User-Agent` có tên app và phiên bản) để liên hệ đúng người. Không đo thì không dám tắt.
3. **Báo hiệu trong response:** header `Sunset` (RFC 8594) cho biết thời điểm ngừng hoạt động; header `Deprecation` cũng đã được IETF chuẩn hóa; header `Link` trỏ tới tài liệu migration.
4. **Truyền thông chủ động:** changelog, email cho khách hàng còn dùng, hướng dẫn migration có ví dụ cụ thể.
5. **Brownout:** trước ngày tắt hẳn, tắt version cũ theo các khung giờ ngắn có báo trước. Những client bị bỏ quên sẽ lộ ra khi còn thời gian sửa.
6. **Tắt:** trả `410 Gone` kèm thông báo rõ ràng, thay vì `404` khó hiểu.

Riêng với **app mobile**: kết hợp với cơ chế **bắt buộc cập nhật** (force update). App gửi phiên bản trong header, server (hoặc remote config) trả về "phiên bản tối thiểu được hỗ trợ"; app cũ hơn thì hiện màn hình yêu cầu cập nhật. Có cơ chế này từ bản đầu tiên giúp bạn không bị kẹt hỗ trợ app cũ mãi mãi.
:::
:::en
## 5. Deprecation: retiring a version responsibly

Every live version costs something: code to maintain, tests to run, security fixes to apply to every version. But shutting an old version off abruptly breaks customers. A good process:

1. **Published policy up front:** e.g. "each major version is supported for at least 12 months after its successor ships". Customers need notice to plan.
2. **Measurement:** know **who** still uses the old version. Require clients to identify themselves (API key, a `User-Agent` with app name and version) so you can contact the right people. If you can't measure, you won't dare to turn it off.
3. **Signals in the response:** the `Sunset` header (RFC 8594) gives the shutdown date; the `Deprecation` header has also been standardized by the IETF; a `Link` header points to migration docs.
4. **Proactive communication:** changelog, emails to customers still using it, migration guides with concrete examples.
5. **Brownouts:** before the final date, disable the old version for short, announced windows. Forgotten clients surface while there's still time to fix them.
6. **Shutdown:** return `410 Gone` with a clear message, rather than a confusing `404`.

For **mobile apps** specifically: pair this with a **force update** mechanism. The app sends its version in a header; the server (or remote config) returns the "minimum supported version"; older apps show an update-required screen. Having this from the very first release keeps you from supporting old apps forever.
:::

:::vi
## 6. Bảo vệ hợp đồng bằng công cụ

- **Spec là nguồn sự thật:** viết OpenAPI (hoặc schema GraphQL, file `.proto`) và review thay đổi spec như review code (xem [Hợp đồng API giữa FE và BE](#/fullstack/junior/api-contract)).
- **Phát hiện thay đổi phá vỡ tự động trong CI:** so sánh spec mới với spec trên nhánh chính bằng công cụ diff OpenAPI (như `oasdiff`) hoặc `buf breaking` cho Protobuf; chặn merge nếu có thay đổi phá vỡ chưa được chấp thuận.
- **Contract testing** (như Pact): client khai báo những gì nó thực sự dùng, provider chạy test với các hợp đồng đó trước khi deploy. Biết chính xác thay đổi nào làm hỏng ai (xem [Test fullstack](#/fullstack/middle/fullstack-testing)).
- **Thiết kế chống vỡ từ đầu:** bọc danh sách trong object (`{ "data": [...] }` thay vì mảng trần) để sau này thêm `pagination` được; dùng object cho tiền (`amount` + `currency`); tài liệu hóa rằng client phải bỏ qua trường lạ và xử lý giá trị enum lạ; format lỗi thống nhất ngay từ đầu (ví dụ theo RFC 9457 Problem Details).
:::
:::en
## 6. Protecting the contract with tooling

- **The spec is the source of truth:** write OpenAPI (or a GraphQL schema, `.proto` files) and review spec changes like code (see [API contracts between FE and BE](#/fullstack/junior/api-contract)).
- **Detect breaking changes automatically in CI:** diff the new spec against the main branch with an OpenAPI diff tool (such as `oasdiff`) or `buf breaking` for Protobuf; block merges with unapproved breaking changes.
- **Contract testing** (such as Pact): consumers declare what they actually use, and the provider runs those contracts before deploying. You know exactly which change breaks whom (see [Fullstack testing](#/fullstack/middle/fullstack-testing)).
- **Design for evolvability from day one:** wrap lists in an object (`{ "data": [...] }` rather than a bare array) so `pagination` can be added later; use an object for money (`amount` + `currency`); document that clients must ignore unknown fields and handle unknown enum values; standardize the error format from the start (e.g. RFC 9457 Problem Details).
:::

:::vi
## 7. Lỗi hay gặp

- Tạo `v2` cho mỗi thay đổi nhỏ, kết quả là năm version phải duy trì song song.
- Copy toàn bộ code `v1` sang `v2`, nhân đôi logic nghiệp vụ.
- "Sửa lỗi chính tả" tên trường trên production mà nghĩ là vô hại.
- Không biết ai đang dùng version cũ, nên không bao giờ dám tắt.
- Client parse JSON nghiêm ngặt (lỗi khi gặp trường lạ), khiến cả việc thêm trường cũng phá vỡ.
- Đổi ngữ nghĩa của trường mà giữ nguyên tên.
- App mobile không có cơ chế force update, buộc backend hỗ trợ API cũ vô thời hạn.
:::
:::en
## 7. Common mistakes

- Creating `v2` for every small change, ending up with five versions maintained in parallel.
- Copying all of `v1`'s code into `v2`, duplicating business logic.
- "Fixing a typo" in a field name in production, assuming it's harmless.
- Not knowing who uses the old version, so never daring to switch it off.
- Clients parsing JSON strictly (failing on unknown fields), so even adding a field breaks them.
- Changing a field's meaning while keeping its name.
- A mobile app without force update, forcing the backend to support old APIs indefinitely.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. Những thay đổi nào trên REST API được coi là breaking change? / Which REST API changes count as breaking?</summary>

:::vi
Với response: xóa hoặc đổi tên trường, đổi kiểu dữ liệu, đổi cấu trúc lồng nhau, đổi status code hay format lỗi, và nguy hiểm nhất là đổi ý nghĩa của trường. Với request: thêm tham số bắt buộc, siết validation, bỏ hỗ trợ một giá trị từng được chấp nhận. Còn thêm endpoint, thêm trường response, thêm tham số tùy chọn có mặc định thì không phá vỡ, với điều kiện client bỏ qua trường lạ. Thêm giá trị enum là vùng xám, tùy client có xử lý giá trị lạ hay không. Tóm lại: response chỉ được thêm, request chỉ được nới lỏng.
:::
:::en
For responses: removing or renaming fields, changing types, restructuring nesting, changing status codes or error formats, and most dangerous, changing a field's meaning. For requests: adding a required parameter, tightening validation, dropping support for a previously accepted value. Adding endpoints, response fields, or optional parameters with defaults isn't breaking, provided clients ignore unknown fields. Adding an enum value is a grey area depending on whether clients handle unknown values. In short: responses may only grow, requests may only relax.
:::

</details>

<details>
<summary>Q2. Bạn cần đổi trường "price" (số) thành object { amount, currency }. Làm sao không phá vỡ app mobile đang chạy? / You need to change "price" (a number) into { amount, currency }. How do you avoid breaking live mobile apps?</summary>

:::vi
Tôi dùng expand/contract. Bước một, giữ nguyên `price` và thêm trường mới `priceV2` hoặc `money` dạng object, cả hai được tính từ cùng dữ liệu. Bước hai, cập nhật app và các client đọc trường mới, phát hành, và theo dõi tỉ lệ request từ các phiên bản app cũ qua header phiên bản. Bước ba, khi phiên bản cũ gần như không còn hoặc đã vượt mức tối thiểu được hỗ trợ (kết hợp force update), mới xóa `price` cũ, có thể ở major version tiếp theo. Tôi không đổi kiểu của `price` tại chỗ vì app cũ sẽ crash khi parse.
:::
:::en
I'd use expand/contract. Step one: keep `price` as is and add a new field, `priceV2` or `money`, as an object, both computed from the same data. Step two: update the app and other clients to read the new field, release, and track the share of requests from old app versions via a version header. Step three: once old versions have essentially disappeared or fall below the minimum supported version (with force update), remove the old `price`, perhaps in the next major version. I wouldn't change `price`'s type in place, because old apps would crash parsing it.
:::

</details>

<details>
<summary>Q3. Versioning qua URL hay qua header? Bạn chọn gì và vì sao? / Versioning via URL or header? Which do you choose and why?</summary>

:::vi
Với API công khai hoặc cho mobile, tôi thường chọn major version trên URL như `/v1`: rõ ràng, dễ thấy trong log và tài liệu, gateway định tuyến đơn giản, cache theo URL không cần cấu hình thêm, dev test bằng curl dễ dàng. Header cho URL sạch hơn và version được từng tài nguyên, nhưng khó debug và phải xử lý `Vary` cho cache. Nếu có nhiều khách hàng tích hợp lâu dài và đủ nguồn lực, mô hình date-based kiểu Stripe rất tốt cho khách hàng. Quan trọng nhất là cố gắng không phải ra version mới, nhờ thay đổi tương thích ngược.
:::
:::en
For public or mobile APIs I usually pick a major version in the URL like `/v1`: explicit, visible in logs and docs, simple gateway routing, URL-based caching without extra config, and easy curl testing. Headers give cleaner URLs and per-resource versions, but they're harder to debug and need `Vary` handling for caches. With many long-lived integrating customers and enough resources, Stripe-style date-based versioning is excellent for customers. Most importantly, try hard not to need a new version at all, through backward-compatible changes.
:::

</details>

<details>
<summary>Q4. Làm sao để tắt API v1 khi vẫn còn khách hàng dùng? / How do you shut down API v1 while customers still use it?</summary>

:::vi
Trước hết là đo: thống kê theo API key và client xem ai còn gọi v1, gọi endpoint nào. Công bố ngày ngừng theo chính sách đã cam kết, thêm header `Sunset` và `Deprecation` vào response v1, gửi email trực tiếp và hướng dẫn migration cụ thể cho từng khách hàng còn dùng. Gần ngày tắt, làm brownout: tắt v1 vài giờ có báo trước để lộ ra các client bị bỏ quên. Đến hạn thì trả `410 Gone` kèm link tài liệu. Với khách hàng lớn chưa kịp chuyển, có thể gia hạn có thời hạn rõ ràng thay vì để v1 sống mãi.
:::
:::en
First, measure: break down v1 traffic by API key and client to see who still calls it and which endpoints. Announce the shutdown date per the published policy, add `Sunset` and `Deprecation` headers to v1 responses, email each remaining customer directly with a concrete migration guide. Near the date, run brownouts: disable v1 for a few announced hours to surface forgotten clients. On the date, return `410 Gone` with a docs link. For large customers who can't make it in time, grant a time-boxed extension rather than letting v1 live forever.
:::

</details>

:::vi
## 9. Tóm tắt

- API là hợp đồng với client bạn không kiểm soát; ưu tiên thay đổi tương thích ngược, version mới là phương án cuối.
- Response chỉ được thêm, request chỉ được nới lỏng; đổi ngữ nghĩa là breaking change nguy hiểm nhất.
- URI path với major version là lựa chọn thực dụng phổ biến; header và date-based có ưu điểm riêng.
- Expand/contract biến thay đổi phá vỡ thành các bước an toàn; một tầng domain, nhiều serializer theo version.
- Deprecation cần chính sách, đo lường, header `Sunset`/`Deprecation`, truyền thông, brownout, rồi `410 Gone`.
- Tự động phát hiện breaking change trong CI, contract testing, và thiết kế API dễ tiến hóa từ ngày đầu.
:::
:::en
## 9. Summary

- An API is a contract with clients you don't control; prefer backward-compatible changes, and treat new versions as a last resort.
- Responses may only grow, requests may only relax; changing meaning is the most dangerous breaking change.
- URI path with a major version is the common pragmatic choice; headers and date-based versions have their own merits.
- Expand/contract turns breaking changes into safe steps; one domain layer, per-version serializers.
- Deprecation needs a policy, measurement, `Sunset`/`Deprecation` headers, communication, brownouts, then `410 Gone`.
- Detect breaking changes automatically in CI, use contract testing, and design for evolvability from day one.
:::
