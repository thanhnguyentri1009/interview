---
title_vi: Phân trang và infinite scroll end-to-end
title_en: Pagination and infinite scroll end to end
summary_vi: Danh sách hàng nghìn bản ghi không thể tải một lần. Bài này mổ xẻ hai phía của phân trang, từ việc database thực sự làm gì với OFFSET và keyset, cách mã hóa và kiểm tra cursor, đến luồng infinite scroll trong React với IntersectionObserver và useInfiniteQuery, đồng bộ bộ lọc với URL, race condition và vì sao dữ liệu bị trùng hoặc sót.
summary_en: A list of thousands of records can't load all at once. This article takes apart both sides of pagination, from what the database actually does with OFFSET and keyset queries, how cursors are encoded and validated, to the infinite scroll flow in React with IntersectionObserver and useInfiniteQuery, syncing filters with the URL, race conditions and why items get duplicated or skipped.
tags: fullstack, pagination, infinite-scroll, cursor, react, interview
---

:::vi
## 1. Vấn đề: danh sách lớn, hai phía phải khớp nhau

Trang quản lý đơn hàng có 200.000 bản ghi. Trả hết trong một response thì server phải dựng 200.000 object trong bộ nhớ, database đọc cả bảng, mạng truyền hàng chục MB, trình duyệt parse JSON khổng lồ rồi tạo hàng trăm nghìn node DOM và đứng hình. Mọi tầng đều trả giá cho dữ liệu mà người dùng sẽ không bao giờ cuộn tới.

Phân trang giải quyết việc đó, nhưng nó là chuyện của **cả hai phía**:
- Backend chọn **chiến lược** (offset hay cursor), đặt giới hạn, sắp xếp ổn định, trả metadata.
- Frontend chọn **trải nghiệm** (số trang, nút "Tải thêm", infinite scroll), quản lý trạng thái tải, đồng bộ với URL, xử lý khi bộ lọc thay đổi.
- Hai bên phải thống nhất **hợp đồng**: tham số gửi lên là gì, response có `total` hay `nextCursor`.

Chọn sai cặp, ví dụ infinite scroll trên API offset với dữ liệu thay đổi liên tục, sẽ gây trùng hoặc sót bản ghi. Để hiểu vì sao, ta cần nhìn xuống tầng database: nó làm gì khi nhận `OFFSET 40`, và làm gì khi nhận một điều kiện keyset. Chi tiết SQL và index nâng cao có ở bài [phân trang và lọc](#/backend/junior/pagination-filtering); bài này tập trung vào cơ chế và đường nối giữa hai phía.
:::
:::en
## 1. The problem: big lists, and both sides must agree

An order admin page has 200,000 records. Returning them all in one response means the server builds 200,000 objects in memory, the database reads the whole table, the network carries tens of MB, and the browser parses a huge JSON payload, creates hundreds of thousands of DOM nodes and freezes. Every layer pays for data the user will never scroll to.

Pagination solves that, but it involves **both sides**:
- The backend picks the **strategy** (offset or cursor), sets limits, sorts deterministically and returns metadata.
- The frontend picks the **experience** (page numbers, a "Load more" button, infinite scroll), manages loading state, syncs with the URL and handles filter changes.
- Both must agree on the **contract**: which parameters go up, whether the response has a `total` or a `nextCursor`.

A mismatched pair, like infinite scroll over an offset API on fast-changing data, produces duplicated or skipped records. To see why, we have to look at the database layer: what it does when it receives `OFFSET 40`, and what it does with a keyset condition. Advanced SQL and indexing details are in [pagination and filtering](#/backend/junior/pagination-filtering); this article focuses on the mechanisms and the seam between the two sides.
:::

:::vi
## 2. Offset pagination bên dưới: database đếm rồi vứt bỏ

Request `GET /orders?page=3&pageSize=20` thường được dịch thành:

```
SELECT ... FROM orders WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET 40
```

Database **không có cách nào nhảy thẳng tới dòng thứ 41**. Index B-tree biết thứ tự các dòng, nhưng không lưu "dòng này đứng thứ mấy". Vì vậy các bước thực sự là:

1. Tìm điểm bắt đầu trong index `(user_id, created_at, id)` cho `user_id = $1`.
2. Đi tuần tự theo index, lấy từng dòng (thường kèm đọc dòng thật trong bảng nếu cần cột không có trong index).
3. Đếm và **bỏ đi** 40 dòng đầu.
4. Giữ 20 dòng tiếp theo, trả về.

Ở trang 3 thì bỏ 40 dòng, không đáng kể. Ở trang 5.000 với `pageSize=20` thì database phải đọc và vứt 99.980 dòng để trả 20 dòng. Chi phí tăng tuyến tính theo độ sâu: trang càng xa càng chậm.

**Muốn hiện "Trang 3 / 50" cần `total`**, tức thêm một query `COUNT(*)` với cùng bộ lọc. Với PostgreSQL, `COUNT(*)` phải duyệt mọi dòng khớp bộ lọc (do cơ chế MVCC, nó không có sẵn con số chính xác), nên trên bảng lớn có bộ lọc, query đếm có thể còn chậm hơn query lấy dữ liệu.

**Vấn đề lớn hơn tốc độ là "trôi" (drift).** Offset là vị trí tương đối so với **trạng thái dữ liệu tại thời điểm query**. Giữa hai lần tải, nếu dữ liệu thay đổi, vị trí 21 của lần trước không còn là vị trí 21 của lần sau. Xét danh sách sắp mới nhất lên đầu, `pageSize = 3`:

| Thời điểm | Dữ liệu (mới → cũ) | Request | Kết quả |
|---|---|---|---|
| t1 | E D C B A | page 1 (OFFSET 0) | E D C |
| t2 | **F** E D C B A (F mới được tạo) | | |
| t3 | F E D C B A | page 2 (OFFSET 3) | **C** B A |

C xuất hiện hai lần: lần đầu ở cuối trang 1, lần nữa ở đầu trang 2. Ngược lại, nếu giữa t1 và t3 có một bản ghi trong trang 1 bị xóa, mọi thứ dịch lên một ô và một bản ghi bị **sót**, người dùng không bao giờ thấy nó. Ở React, bản ghi trùng còn gây cảnh báo trùng `key` và có thể render sai.

Với bảng admin, drift thường chấp nhận được: người dùng nhảy trang, nhìn một trang tại một thời điểm, và dữ liệu không đổi từng giây. Với feed có bản ghi mới liên tục và người dùng cộng dồn các trang vào một danh sách, drift lộ ra ngay.
:::
:::en
## 2. Offset pagination underneath: the database counts and throws away

A request like `GET /orders?page=3&pageSize=20` usually becomes:

```
SELECT ... FROM orders WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET 40
```

The database **has no way to jump straight to row 41**. A B-tree index knows the order of rows but doesn't store "this row is number N". So the actual steps are:

1. Find the starting point in the `(user_id, created_at, id)` index for `user_id = $1`.
2. Walk the index sequentially, fetching each row (often also reading the table row if it needs columns not in the index).
3. Count and **discard** the first 40 rows.
4. Keep the next 20 rows and return them.

On page 3 it discards 40 rows, which is negligible. On page 5,000 with `pageSize=20`, the database reads and throws away 99,980 rows to return 20. The cost grows linearly with depth: the further the page, the slower it is.

**Showing "Page 3 of 50" needs a `total`**, which means an extra `COUNT(*)` with the same filters. In PostgreSQL, `COUNT(*)` has to visit every matching row (because of MVCC it has no exact count stored), so on a large filtered table the count query can be slower than the data query.

**A bigger problem than speed is drift.** An offset is a position relative to **the state of the data at query time**. If data changes between two loads, position 21 last time isn't position 21 this time. Take a newest-first list with `pageSize = 3`:

| Time | Data (new → old) | Request | Result |
|---|---|---|---|
| t1 | E D C B A | page 1 (OFFSET 0) | E D C |
| t2 | **F** E D C B A (F was just created) | | |
| t3 | F E D C B A | page 2 (OFFSET 3) | **C** B A |

C shows up twice: at the end of page 1 and again at the start of page 2. Conversely, if a record from page 1 is deleted between t1 and t3, everything shifts up one slot and a record is **skipped**: the user never sees it. In React, duplicates also trigger duplicate `key` warnings and can render incorrectly.

For admin tables, drift is usually acceptable: users jump between pages, look at one page at a time, and data doesn't change every second. For a feed with constantly new records, where the user accumulates pages into one list, drift shows up immediately.
:::

:::vi
## 3. Keyset (cursor) pagination bên dưới: "bắt đầu sau bản ghi này"

Keyset đổi câu hỏi từ "bỏ qua N dòng" thành "lấy những dòng đứng **sau** bản ghi cuối cùng tôi đã thấy". Mốc không còn là vị trí mà là **giá trị** của các cột sắp xếp:

```
SELECT ... FROM orders
WHERE user_id = $1 AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT 21
```

Các bước database thực hiện với index `(user_id, created_at, id)`:

1. **Seek** (tìm kiếm trong cây B-tree) thẳng tới vị trí `(user_id = $1, created_at = $2, id = $3)`. Thao tác này đi từ gốc xuống lá, chi phí tỉ lệ với độ cao của cây (logarit), không phụ thuộc vào việc đó là "trang 3" hay "trang 5.000".
2. Từ đó đi tiếp theo thứ tự index, lấy 21 dòng.
3. Dừng. Không có dòng nào bị đọc rồi vứt.

Vì mốc là giá trị, **dữ liệu mới chèn vào đầu không ảnh hưởng**. Lặp lại kịch bản ở phần 2 với cursor:

| Thời điểm | Dữ liệu (mới → cũ) | Request | Kết quả |
|---|---|---|---|
| t1 | E D C B A | trang đầu (không cursor) | E D C, `nextCursor` = vị trí của C |
| t2 | **F** E D C B A | | |
| t3 | F E D C B A | `cursor` = C, "sau C" | B A, `nextCursor` = null |

F nằm "trước" C nên không bao giờ lọt vào trang sau. Không trùng, không sót. Nếu C bị xóa giữa chừng thì sao? Điều kiện `< (C.created_at, C.id)` vẫn đúng với B và A, vì so sánh dựa trên giá trị chứ không cần C còn tồn tại. F sẽ được người dùng thấy khi tải lại từ đầu, hoặc qua cơ chế "có bài mới" ở đầu feed.

**Vì sao bắt buộc có tiebreaker.** Giả sử chỉ sắp theo `created_at`, và C, B tạo cùng một mili giây. Điều kiện `created_at < C.created_at` sẽ **loại luôn B** (vì bằng chứ không nhỏ hơn): B bị sót. Đổi thành `<=` thì C lặp lại. Thêm `id` (duy nhất) làm cột thứ hai biến thứ tự thành **toàn phần**: không có hai dòng nào bằng nhau, nên "sau C" luôn có nghĩa rõ ràng. Đây cũng là lý do `ORDER BY` và điều kiện `WHERE` phải dùng **cùng bộ cột, cùng chiều**.

**So sánh bộ giá trị (row value).** `(created_at, id) < ($2, $3)` nghĩa là `created_at < $2 OR (created_at = $2 AND id < $3)`. PostgreSQL hỗ trợ cú pháp bộ giá trị và có thể dùng index cho nó. Một số database hoặc ORM không hỗ trợ cú pháp này, khi đó viết dạng `OR` mở rộng như trong code ở phần 6; nên kiểm tra bằng `EXPLAIN` rằng query thực sự dùng index.

**Giới hạn của keyset:**
- Không nhảy tới "trang 37" được, vì không biết giá trị của dòng cuối trang 36 nếu chưa đi qua nó.
- Sắp xếp theo cột người dùng chọn (giá, tên) cần index tương ứng và cursor phải chứa giá trị của **cột đó** cộng `id`.
- Cột sắp xếp có thể `NULL` làm phép so sánh phức tạp hơn (`NULL < x` không đúng cũng không sai). Nên sắp xếp trên cột `NOT NULL`, hoặc xử lý NULL tường minh.
- Trộn chiều sắp xếp (một cột tăng, một cột giảm) thì không dùng được so sánh bộ giá trị đơn giản; phải viết điều kiện `OR` thủ công.

Sơ đồ dưới so sánh công việc của database trong hai chiến lược.
:::
:::en
## 3. Keyset (cursor) pagination underneath: "start after this record"

Keyset changes the question from "skip N rows" to "give me the rows that come **after** the last record I saw". The bookmark is no longer a position but the **values** of the sort columns:

```
SELECT ... FROM orders
WHERE user_id = $1 AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT 21
```

The steps the database takes with an index on `(user_id, created_at, id)`:

1. **Seek** in the B-tree straight to `(user_id = $1, created_at = $2, id = $3)`. That walks from root to leaf, costing roughly the height of the tree (logarithmic), regardless of whether it's "page 3" or "page 5,000".
2. From there, continue in index order and take 21 rows.
3. Stop. No row is read and thrown away.

Because the bookmark is a value, **data inserted at the top has no effect**. Replay the scenario from section 2 with a cursor:

| Time | Data (new → old) | Request | Result |
|---|---|---|---|
| t1 | E D C B A | first page (no cursor) | E D C, `nextCursor` = C's position |
| t2 | **F** E D C B A | | |
| t3 | F E D C B A | `cursor` = C, "after C" | B A, `nextCursor` = null |

F sorts "before" C, so it never leaks into the next page. No duplicates, no skips. What if C is deleted in between? The condition `< (C.created_at, C.id)` still holds for B and A, because the comparison uses values and doesn't need C to exist. The user sees F when reloading from the top, or via a "new posts" mechanism at the head of the feed.

**Why a tiebreaker is mandatory.** Suppose you sort only by `created_at`, and C and B were created in the same millisecond. The condition `created_at < C.created_at` **excludes B too** (equal, not smaller): B is skipped. Switch to `<=` and C repeats. Adding `id` (unique) as the second column makes the order **total**: no two rows are equal, so "after C" always has one clear meaning. That's also why `ORDER BY` and the `WHERE` condition must use **the same columns in the same direction**.

**Row-value comparison.** `(created_at, id) < ($2, $3)` means `created_at < $2 OR (created_at = $2 AND id < $3)`. PostgreSQL supports row-value syntax and can use an index for it. Some databases or ORMs don't support this syntax; then write the expanded `OR` form as in the code in section 6, and check with `EXPLAIN` that the query really uses the index.

**Keyset's limits:**
- You can't jump to "page 37", because you don't know the last row of page 36 without walking through it.
- Sorting by user-chosen columns (price, name) needs a matching index, and the cursor must contain **that column's** value plus `id`.
- Nullable sort columns complicate the comparison (`NULL < x` is neither true nor false). Sort on `NOT NULL` columns or handle NULLs explicitly.
- Mixed directions (one column ascending, another descending) can't use a simple row-value comparison; you have to write the `OR` condition by hand.

The diagram below compares the database's work under the two strategies.
:::

```mermaid
flowchart LR
    subgraph Offset["OFFSET 99980 LIMIT 20"]
        O1["Seek to start of user_id range"] --> O2["Walk 99980 index entries"]
        O2 --> O3["Discard them one by one"]
        O3 --> O4["Return next 20 rows"]
    end
    subgraph Keyset["WHERE (created_at, id) < cursor LIMIT 21"]
        K1["Seek in B-tree to cursor values"] --> K2["Walk 21 index entries"]
        K2 --> K3["Return 20 rows plus hasMore flag"]
    end
```

:::vi
## 4. Cursor được mã hóa và kiểm tra thế nào

Cursor chỉ là **giá trị các cột sắp xếp của bản ghi cuối** được đóng gói thành một chuỗi. Vòng đời một cursor:

1. Server query `limit + 1` dòng. Nếu có dòng thừa, nghĩa là còn trang sau.
2. Server lấy bản ghi cuối **được trả về** (không phải dòng thừa), trích `{ createdAt, id }`.
3. Serialize thành JSON, rồi mã hóa **base64url** (biến thể base64 dùng `-` và `_` thay `+` và `/`, an toàn khi đặt trong URL mà không cần escape). Ví dụ `{"createdAt":"2025-03-01T10:00:00.000Z","id":"o_812"}` thành một chuỗi dạng `eyJjcmVhdGVkQXQiOi...`.
4. Client nhận `nextCursor`, coi nó là chuỗi **mờ (opaque)**: không parse, không sửa, chỉ gửi lại nguyên vẹn ở request sau.
5. Server decode, **validate** cấu trúc và kiểu (ngày hợp lệ, id đúng định dạng), rồi đưa giá trị vào query qua tham số (không nối chuỗi SQL).

**Vì sao phải mờ?** Nếu client tự dựng `?after=2025-03-01T10:00:00Z`, client đã phụ thuộc vào việc sắp theo `created_at`. Ngày backend đổi sang sắp theo `(score, id)`, mọi client vỡ. Cursor mờ cho phép backend đổi nội dung bên trong mà hợp đồng không đổi.

**Mờ không có nghĩa là bảo mật.** Base64 không phải mã hóa bí mật, ai cũng decode được. Vì vậy:
- Luôn validate, trả `400 INVALID_CURSOR` nếu sai thay vì để lỗi 500.
- Cursor không thay thế kiểm tra quyền: điều kiện `user_id = req.user.id` vẫn nằm trong `WHERE`, nên sửa cursor cũng không đọc được đơn của người khác.
- Nếu cần chống sửa (ví dụ cursor chứa thông tin nhạy cảm hơn), có thể ký bằng HMAC và kiểm tra chữ ký khi nhận.

**Cursor gắn với bộ lọc và thứ tự.** Cursor sinh ra cho `status=PAID, sort=newest` sẽ vô nghĩa nếu gửi kèm `sort=price`. Một số API nhúng cả bộ lọc vào cursor, hoặc kiểm tra và từ chối khi bộ lọc khác. Phía frontend, cách đơn giản là luôn bắt đầu lại từ đầu (bỏ cursor) khi bộ lọc đổi, điều mà query key của TanStack Query làm tự động (phần 7).

Sơ đồ dưới cho thấy đường đi của cursor qua hai phía.
:::
:::en
## 4. How cursors are encoded and validated

A cursor is just **the last record's sort-column values** packed into a string. A cursor's life cycle:

1. The server queries `limit + 1` rows. An extra row means there's another page.
2. The server takes the last **returned** record (not the extra row) and extracts `{ createdAt, id }`.
3. It serializes that to JSON, then encodes it as **base64url** (the base64 variant using `-` and `_` instead of `+` and `/`, safe to put in a URL without escaping). For example `{"createdAt":"2025-03-01T10:00:00.000Z","id":"o_812"}` becomes a string like `eyJjcmVhdGVkQXQiOi...`.
4. The client receives `nextCursor` and treats it as an **opaque** string: it doesn't parse or change it, it just sends it back as-is on the next request.
5. The server decodes it, **validates** structure and types (a valid date, an id in the right format), then passes the values into the query as parameters (never string-concatenated SQL).

**Why opaque?** If the client builds `?after=2025-03-01T10:00:00Z` itself, it now depends on sorting by `created_at`. The day the backend switches to sorting by `(score, id)`, every client breaks. An opaque cursor lets the backend change its contents without changing the contract.

**Opaque doesn't mean secure.** Base64 isn't encryption; anyone can decode it. So:
- Always validate, returning `400 INVALID_CURSOR` on bad input instead of letting it become a 500.
- A cursor doesn't replace authorization: `user_id = req.user.id` stays in the `WHERE`, so tampering with the cursor can't read someone else's orders.
- If you need tamper resistance (e.g. the cursor carries more sensitive data), sign it with an HMAC and verify the signature on the way in.

**A cursor is tied to its filters and sort.** A cursor produced for `status=PAID, sort=newest` is meaningless with `sort=price`. Some APIs embed the filters in the cursor, or check and reject mismatches. On the frontend, the simple approach is to always restart from the top (drop the cursor) when filters change, which TanStack Query's query key does automatically (section 7).

The diagram below shows the cursor's path across both sides.
:::

```mermaid
flowchart TD
    A["Client sends limit=20 and optional cursor"] --> B{"cursor present?"}
    B -- "No" --> D["Query first 21 rows"]
    B -- "Yes" --> C["base64url decode, JSON.parse"]
    C --> V{"valid shape and types?"}
    V -- "No" --> E["400 INVALID_CURSOR"]
    V -- "Yes" --> F["Query 21 rows WHERE (created_at, id) < cursor"]
    D --> G{"got 21 rows?"}
    F --> G
    G -- "Yes" --> H["Return 20 items, nextCursor = encode(last item)"]
    G -- "No" --> I["Return items, nextCursor = null"]
    H --> J["Client stores page, sends nextCursor back unchanged"]
```

:::vi
## 5. Hợp đồng API

Thống nhất một dạng response cho mỗi chiến lược và dùng nhất quán trên mọi endpoint (xem [hợp đồng API](#/fullstack/junior/api-contract)). Đặt schema trong package dùng chung để cả hai phía cùng import (xem [chia sẻ schema](#/fullstack/junior/shared-validation)). Lưu ý `pageSize` và `limit` luôn có **giá trị tối đa**: server không bao giờ tin con số client gửi, vì `pageSize=100000` biến phân trang thành vô nghĩa và là một cách dễ dàng để làm quá tải server.
:::
:::en
## 5. The API contract

Agree on one response shape per strategy and use it consistently across endpoints (see [API contracts](#/fullstack/junior/api-contract)). Put the schemas in a shared package that both sides import (see [shared schemas](#/fullstack/junior/shared-validation)). Note that `pageSize` and `limit` always have a **maximum**: the server never trusts the client's number, because `pageSize=100000` makes pagination pointless and is an easy way to overload the server.
:::

```ts
// packages/shared/src/pagination.ts
import { z } from 'zod'

export const OffsetQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20), // always cap
})
export type OffsetPage<T> = {
  items: T[]
  page: number
  pageSize: number
  total: number
}

export const CursorQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(500).optional(),
  status: z.enum(['PENDING', 'PAID', 'SHIPPED']).optional(), // filters live next to pagination params
})
export type CursorPage<T> = {
  items: T[]
  nextCursor: string | null // null = no more data
}
```

:::vi
## 6. Backend: endpoint cursor

Code dưới hiện thực đúng các bước ở phần 4. Mẹo `limit + 1` thay cho query `COUNT`: nếu nhận đủ `limit + 1` dòng thì chắc chắn còn trang sau, bỏ dòng thừa và tạo cursor từ dòng cuối được trả. Nếu nhận ít hơn thì đã hết. Một query, không cần đếm.

Để ý điều kiện keyset được viết ở dạng `OR` mở rộng vì ORM (ở đây là Prisma) không có cú pháp so sánh bộ giá trị. Nó tương đương `(created_at, id) < (after.createdAt, after.id)`.
:::
:::en
## 6. Backend: a cursor endpoint

The code below implements exactly the steps in section 4. The `limit + 1` trick replaces a `COUNT` query: if you get `limit + 1` rows there's definitely another page, so drop the extra row and build the cursor from the last returned one. If you get fewer, you're done. One query, no counting.

Note that the keyset condition is written in the expanded `OR` form because the ORM (Prisma here) has no row-value comparison syntax. It's equivalent to `(created_at, id) < (after.createdAt, after.id)`.
:::

```ts
// apps/api/src/modules/orders/orders.routes.ts
import { Router } from 'express'
import { CursorQuery, type CursorPage } from '@shop/shared'
import { requireAuth } from '../../middleware/requireAuth'
import { db } from '../../db'

type Cursor = { createdAt: string; id: string }
const encode = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')
function decode(raw: string): Cursor | null {
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    const ok = typeof c?.createdAt === 'string' && typeof c?.id === 'string' && !Number.isNaN(Date.parse(c.createdAt))
    return ok ? c : null
  } catch {
    return null
  }
}

export const orders = Router()

orders.get('/orders', requireAuth, async (req, res, next) => {
  try {
    const parsed = CursorQuery.safeParse(req.query)
    if (!parsed.success) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Invalid query' })
    const { limit, cursor, status } = parsed.data

    const after = cursor ? decode(cursor) : null
    if (cursor && !after) return res.status(400).json({ code: 'INVALID_CURSOR', message: 'Invalid cursor' })

    const rows = await db.order.findMany({
      where: {
        userId: req.user.id, // authorization stays in the query, whatever the cursor says
        ...(status && { status }),
        // keyset condition: strictly "after" the last seen (createdAt, id) in DESC order
        ...(after && {
          OR: [
            { createdAt: { lt: new Date(after.createdAt) } },
            { createdAt: new Date(after.createdAt), id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], // same columns, same direction as the condition
      take: limit + 1,
    })

    const hasMore = rows.length > limit
    const items = hasMore ? rows.slice(0, limit) : rows
    const last = items.at(-1)
    const body: CursorPage<(typeof items)[number]> = {
      items,
      nextCursor: hasMore && last ? encode({ createdAt: last.createdAt.toISOString(), id: last.id }) : null,
    }
    res.json(body)
  } catch (e) { next(e) }
})
```

```sql
-- the index that makes the query above a seek at any depth
CREATE INDEX idx_orders_user_created_id ON orders (user_id, created_at DESC, id DESC);

-- PostgreSQL equivalent of the keyset query using row-value comparison
SELECT id, status, total, created_at
FROM orders
WHERE user_id = $1 AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT 21;
```

:::vi
Một chi tiết về độ chính xác thời gian: PostgreSQL lưu `timestamptz` tới micro giây, còn `Date` của JavaScript chỉ có mili giây. Nếu cursor chứa thời gian đã bị cắt bớt, phép so sánh `created_at = $2` có thể không khớp đúng dòng, và tiebreaker `id` không còn tác dụng ở ranh giới. Cách an toàn: lưu thời gian với độ chính xác mili giây ngay từ đầu, hoặc dùng cột sắp xếp tăng dần duy nhất (ví dụ id kiểu ULID/UUIDv7 vốn đã sắp theo thời gian, hoặc id tự tăng) làm khóa keyset.
:::
:::en
A note on time precision: PostgreSQL stores `timestamptz` to the microsecond, while JavaScript's `Date` only has milliseconds. If the cursor carries a truncated time, `created_at = $2` may not match the right row, and the `id` tiebreaker stops working at the boundary. Safe options: store timestamps with millisecond precision from the start, or use a unique, monotonically ordered column as the keyset key (e.g. time-ordered ids such as ULID/UUIDv7, or an auto-increment id).
:::

:::vi
## 7. Frontend: luồng infinite scroll từng bước

Phía React có ba mảnh ghép:
- **`IntersectionObserver`**: API của trình duyệt báo khi một phần tử đi vào hoặc ra khỏi viewport. Trình duyệt tự tính giao cắt trong quá trình render, không cần chạy JS ở mỗi sự kiện `scroll`, nên rẻ hơn nhiều so với tự nghe `scroll` rồi gọi `getBoundingClientRect()`. Ta đặt một phần tử rỗng "lính canh" (sentinel) ở cuối danh sách và theo dõi nó.
- **`useInfiniteQuery`** của TanStack Query: lưu dữ liệu dạng `{ pages: [...], pageParams: [...] }`, gọi `getNextPageParam(lastPage)` để biết tham số trang sau, và cung cấp `fetchNextPage`, `hasNextPage`, `isFetchingNextPage`.
- **URL**: nơi giữ bộ lọc, để link chia sẻ được và F5 không mất trạng thái.

Luồng khi người dùng cuộn tới cuối, theo thứ tự:

1. Lần render đầu: `useInfiniteQuery` chạy `queryFn` với `pageParam = initialPageParam` (null). Server trả trang 1 cùng `nextCursor = "c1"`.
2. Cache lưu `pages = [p1]`, `pageParams = [null]`. `getNextPageParam(p1)` trả `"c1"`, nên `hasNextPage = true`.
3. Component render 20 dòng và sentinel ở dưới cùng. Effect đăng ký observer với `rootMargin: '300px'`, nghĩa là vùng theo dõi được nới rộng 300px: sentinel còn cách đáy màn hình 300px đã được coi là "giao cắt", để tải trước khi người dùng thật sự chạm đáy.
4. Người dùng cuộn. Trình duyệt phát hiện sentinel vào vùng theo dõi và gọi callback (bất đồng bộ, sau bước tính layout, không phải đồng bộ với sự kiện cuộn).
5. Callback kiểm tra `isIntersecting && !isFetchingNextPage`, rồi gọi `fetchNextPage()`.
6. TanStack Query gọi `queryFn({ pageParam: "c1" })`, đặt `isFetchingNextPage = true`. Component hiện "Đang tải thêm".
7. Server trả p2 với `nextCursor = "c2"`. Cache thành `pages = [p1, p2]`. Component render 40 dòng; sentinel bị đẩy xuống dưới, ra khỏi vùng theo dõi.
8. Lặp lại cho tới khi server trả `nextCursor = null`: `getNextPageParam` trả null, `hasNextPage = false`, effect không đăng ký observer nữa và hiện "Đã hết".

Trạng thái sau mỗi bước:

| Bước | `pages` | `pageParams` | `hasNextPage` | `isFetchingNextPage` | Số dòng hiển thị |
|---|---|---|---|---|---|
| 2 | `[p1]` | `[null]` | true | false | 20 |
| 6 | `[p1]` | `[null]` | true | **true** | 20 |
| 7 | `[p1, p2]` | `[null, c1]` | true | false | 40 |
| cuối | `[p1, p2, p3]` | `[null, c1, c2]` | **false** | false | 55 |

**Vì sao phải kiểm tra `isFetchingNextPage`?** Observer có thể gọi callback nhiều lần (ví dụ effect đăng ký lại khi dependency đổi, mỗi lần đăng ký observer báo trạng thái ban đầu). Nếu không chặn, hai lần `fetchNextPage` cùng lúc có thể gửi cùng một cursor hai lần. TanStack Query cũng có cơ chế tránh gọi trùng, nhưng kiểm tra tường minh làm ý định rõ ràng.

**Vì sao vẫn cần nút "Tải thêm"?** Nếu trang đầu quá ngắn để lấp đầy màn hình, sentinel đã nằm trong viewport ngay từ đầu; một số tình huống (zoom, bố cục đặc biệt) có thể khiến observer không kích hoạt như mong đợi. Người dùng bàn phím và trình đọc màn hình cũng cần một điều khiển rõ ràng. Nút là đường dự phòng chắc chắn.

Sơ đồ tuần tự dưới đây là luồng trên, qua cả trình duyệt, React, cache và server.
:::
:::en
## 7. Frontend: the infinite scroll flow, step by step

The React side has three pieces:
- **`IntersectionObserver`**: a browser API that reports when an element enters or leaves the viewport. The browser computes intersections as part of rendering, without running JS on every `scroll` event, so it's much cheaper than listening to `scroll` and calling `getBoundingClientRect()`. We put an empty "sentinel" element at the end of the list and observe it.
- TanStack Query's **`useInfiniteQuery`**: stores data as `{ pages: [...], pageParams: [...] }`, calls `getNextPageParam(lastPage)` to learn the next page's parameter, and exposes `fetchNextPage`, `hasNextPage` and `isFetchingNextPage`.
- **The URL**: where filters live, so links are shareable and F5 keeps the state.

The flow when the user scrolls to the end, in order:

1. First render: `useInfiniteQuery` runs `queryFn` with `pageParam = initialPageParam` (null). The server returns page 1 with `nextCursor = "c1"`.
2. The cache stores `pages = [p1]`, `pageParams = [null]`. `getNextPageParam(p1)` returns `"c1"`, so `hasNextPage = true`.
3. The component renders 20 rows and the sentinel at the bottom. An effect registers the observer with `rootMargin: '300px'`, which grows the observed area by 300px: the sentinel counts as "intersecting" while still 300px below the bottom of the screen, so loading starts before the user actually hits the end.
4. The user scrolls. The browser detects the sentinel entering the observed area and calls the callback (asynchronously, after layout, not synchronously with the scroll event).
5. The callback checks `isIntersecting && !isFetchingNextPage`, then calls `fetchNextPage()`.
6. TanStack Query calls `queryFn({ pageParam: "c1" })` and sets `isFetchingNextPage = true`. The component shows "Loading more".
7. The server returns p2 with `nextCursor = "c2"`. The cache becomes `pages = [p1, p2]`. The component renders 40 rows; the sentinel is pushed down, out of the observed area.
8. Repeat until the server returns `nextCursor = null`: `getNextPageParam` returns null, `hasNextPage = false`, the effect stops registering the observer, and "You've reached the end" shows.

State after each step:

| Step | `pages` | `pageParams` | `hasNextPage` | `isFetchingNextPage` | Rows shown |
|---|---|---|---|---|---|
| 2 | `[p1]` | `[null]` | true | false | 20 |
| 6 | `[p1]` | `[null]` | true | **true** | 20 |
| 7 | `[p1, p2]` | `[null, c1]` | true | false | 40 |
| end | `[p1, p2, p3]` | `[null, c1, c2]` | **false** | false | 55 |

**Why check `isFetchingNextPage`?** The observer can call back several times (e.g. the effect re-registers when a dependency changes, and each registration reports the initial state). Without the guard, two concurrent `fetchNextPage` calls could send the same cursor twice. TanStack Query also deduplicates, but the explicit check makes the intent clear.

**Why keep a "Load more" button?** If the first page is too short to fill the screen, the sentinel is already in view from the start; some situations (zoom, unusual layouts) can stop the observer from firing as expected. Keyboard and screen reader users also need an explicit control. The button is a reliable fallback.

The sequence diagram below is that flow, across the browser, React, the cache and the server.
:::

```mermaid
sequenceDiagram
    participant U as User
    participant IO as IntersectionObserver
    participant C as OrderFeed component
    participant Q as useInfiniteQuery cache
    participant S as API server
    C->>Q: mount with key orders, status
    Q->>S: GET /api/orders?limit=20
    S-->>Q: items p1, nextCursor c1
    Q-->>C: pages [p1], hasNextPage true
    C->>IO: observe sentinel, rootMargin 300px
    U->>IO: scrolls near the end
    IO->>C: entry.isIntersecting true
    C->>Q: fetchNextPage()
    Q->>S: GET /api/orders?limit=20&cursor=c1
    S-->>Q: items p2, nextCursor null
    Q-->>C: pages [p1, p2], hasNextPage false
    C->>IO: disconnect, show end of list
```

```tsx
// apps/web/src/features/orders/OrderFeed.tsx
import { useEffect, useRef } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import type { CursorPage } from '@shop/shared'
import { http } from '../../lib/http'

type Order = { id: string; total: number; status: string; createdAt: string }

export function OrderFeed() {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? '' // filters live in the URL: shareable, survive reload

  const query = useInfiniteQuery({
    queryKey: ['orders', { status }], // new filter = new key = list restarts from page 1
    queryFn: ({ pageParam, signal }) => {
      const qs = new URLSearchParams({ limit: '20' })
      if (pageParam) qs.set('cursor', pageParam)
      if (status) qs.set('status', status)
      return http<CursorPage<Order>>(`/api/orders?${qs}`, { signal }) // signal: aborted when the query is cancelled
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor, // null -> hasNextPage = false
  })

  const sentinel = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query

  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasNextPage) return
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting && !isFetchingNextPage) fetchNextPage() },
      { rootMargin: '300px' }, // start loading a bit before the user reaches the end
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const orders = query.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <section>
      <select
        value={status}
        onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}
      >
        <option value="">All</option>
        <option value="PENDING">Pending</option>
        <option value="PAID">Paid</option>
        <option value="SHIPPED">Shipped</option>
      </select>

      {query.isPending && <p>Loading…</p>}
      {query.isError && (
        <p role="alert">
          Could not load orders. <button onClick={() => query.refetch()}>Retry</button>
        </p>
      )}
      {query.isSuccess && orders.length === 0 && <p>No orders found.</p>}

      <ul>
        {orders.map((o) => (
          <li key={o.id}>#{o.id} · {o.status} · {o.total}</li>
        ))}
      </ul>

      <div ref={sentinel} />
      {isFetchingNextPage && <p>Loading more…</p>}
      {/* accessible fallback: a button also works for keyboard users and when the observer doesn't fire */}
      {hasNextPage && !isFetchingNextPage && <button onClick={() => fetchNextPage()}>Load more</button>}
      {!hasNextPage && orders.length > 0 && <p>You have reached the end.</p>}
    </section>
  )
}
```

:::vi
## 8. Khi bộ lọc đổi: query key, URL và race condition

Người dùng đang ở trang 3 của "Tất cả" thì chọn "Đã thanh toán". Chuyện gì xảy ra, theo thứ tự:

1. `onChange` gọi `setParams({ status: 'PAID' })`. URL đổi thành `?status=PAID` (một mục mới trong history, nên nút Back quay lại bộ lọc cũ).
2. Component render lại, `status = 'PAID'`, query key thành `['orders', { status: 'PAID' }]`.
3. TanStack Query coi đây là **một query khác hẳn**: cache của key cũ vẫn còn (để Back lại hiện ngay), còn key mới chưa có dữ liệu, nên bắt đầu từ `initialPageParam`, tức trang đầu, không cursor.
4. Nếu request của key cũ (ví dụ đang tải trang 4) chưa xong, nó vẫn có thể hoàn tất nhưng **kết quả chỉ được ghi vào cache của key cũ**. Component đang hiển thị key mới, nên dữ liệu cũ không bao giờ trộn vào danh sách mới.

Bước 4 chính là cách TanStack Query tránh **race condition**. Nếu tự viết bằng `useState` + `useEffect`, kịch bản sai rất dễ xảy ra:

| Thời điểm | Sự kiện | State `items` |
|---|---|---|
| 0ms | Người dùng chọn PENDING, gửi request A | `[]` |
| 50ms | Người dùng đổi sang PAID, gửi request B | `[]` |
| 200ms | B về (nhanh) | đơn PAID ✅ |
| 600ms | A về (chậm), `setItems` ghi đè | đơn PENDING ❌ trong khi bộ lọc hiện PAID |

Khi tự viết, cách sửa là hủy request cũ bằng `AbortController` trong hàm cleanup của effect, hoặc gắn một cờ "đã hết hạn" để bỏ qua response cũ. Với ô tìm kiếm, thêm **debounce** (chờ người dùng ngừng gõ vài trăm mili giây) để không gửi một request cho mỗi phím.

**Với bảng admin dùng offset**, mọi thứ tương tự nhưng đơn giản hơn: `page` nằm trong URL (`?page=3&status=PAID`), `useQuery` với key `['orders', { page, status }]`, và tùy chọn `placeholderData: keepPreviousData` (TanStack Query v5) giữ trang cũ hiển thị trong lúc tải trang mới để bảng không nháy về trạng thái loading. Khi đổi bộ lọc, nhớ **đưa `page` về 1**: trang 7 của bộ lọc cũ có thể không tồn tại ở bộ lọc mới, và người dùng sẽ thấy một bảng rỗng khó hiểu.

Sơ đồ trạng thái dưới tổng hợp các trạng thái giao diện mà danh sách phải xử lý.
:::
:::en
## 8. When filters change: query keys, the URL and race conditions

The user is on page 3 of "All" and picks "Paid". What happens, in order:

1. `onChange` calls `setParams({ status: 'PAID' })`. The URL becomes `?status=PAID` (a new history entry, so Back returns to the old filter).
2. The component re-renders with `status = 'PAID'`, and the query key becomes `['orders', { status: 'PAID' }]`.
3. TanStack Query treats this as **a completely different query**: the old key's cache stays (so Back shows it instantly), while the new key has no data and starts from `initialPageParam`, i.e. the first page with no cursor.
4. If the old key's request (say, loading page 4) hasn't finished, it may still complete, but **its result is written only to the old key's cache**. The component is showing the new key, so old data never mixes into the new list.

Step 4 is how TanStack Query avoids **race conditions**. Hand-rolled with `useState` + `useEffect`, the bad scenario is easy to hit:

| Time | Event | `items` state |
|---|---|---|
| 0ms | User picks PENDING, request A sent | `[]` |
| 50ms | User switches to PAID, request B sent | `[]` |
| 200ms | B returns (fast) | PAID orders ✅ |
| 600ms | A returns (slow), `setItems` overwrites | PENDING orders ❌ while the filter says PAID |

When hand-rolling, the fix is to cancel the old request with an `AbortController` in the effect's cleanup, or keep a "stale" flag to ignore old responses. For a search box, add **debouncing** (wait until the user stops typing for a few hundred milliseconds) so you don't send a request per keystroke.

**For an offset-based admin table**, it's the same idea but simpler: `page` lives in the URL (`?page=3&status=PAID`), `useQuery` uses the key `['orders', { page, status }]`, and the `placeholderData: keepPreviousData` option (TanStack Query v5) keeps the previous page visible while the new one loads, so the table doesn't flash back to a loading state. When a filter changes, remember to **reset `page` to 1**: page 7 of the old filter may not exist under the new one, and the user would see a confusing empty table.

The state diagram below sums up the UI states the list has to handle.
:::

```mermaid
stateDiagram-v2
    [*] --> LoadingFirst
    LoadingFirst --> Empty: "0 items"
    LoadingFirst --> Error: "request failed"
    LoadingFirst --> Showing: "items, nextCursor"
    Error --> LoadingFirst: "Retry"
    Showing --> LoadingMore: "sentinel visible or Load more"
    LoadingMore --> Showing: "page appended"
    LoadingMore --> MoreError: "request failed"
    MoreError --> LoadingMore: "Retry"
    Showing --> End: "nextCursor null"
    Showing --> LoadingFirst: "filter changed (new key)"
    End --> LoadingFirst: "filter changed (new key)"
```

:::vi
## 9. Thực tế

- **Bộ lọc, sắp xếp, trang nằm trong URL**: người dùng chia sẻ link, bấm Back/F5 vẫn đúng trạng thái. URL là state có thể đánh dấu. Riêng cursor của infinite scroll thường **không** đưa vào URL, vì mở link với cursor sẽ bắt đầu ở giữa danh sách mà không có các trang phía trên.
- **Giới hạn `pageSize`** ở server (ví dụ tối đa 100), không tin giá trị client gửi.
- **`total` có giá**: với bảng lớn, cân nhắc bỏ tổng số chính xác, dùng số ước lượng, hoặc chỉ hiện "Trang sau" thay vì "Trang 3/5000".
- **Infinite scroll không phải lúc nào cũng tốt**: người dùng khó quay lại đúng vị trí, khó với tới footer, khó dùng bằng bàn phím và trình đọc màn hình. Với dữ liệu cần tra cứu (bảng quản trị, kết quả tìm kiếm cần so sánh), phân trang số hoặc "Tải thêm" thường dễ dùng hơn.
- **Danh sách rất dài trong DOM**: sau vài nghìn dòng, mỗi lần style và layout phải xử lý mọi node, cuộn bắt đầu giật. **Virtualization** chỉ render các dòng đang hiện (cộng một ít ở hai đầu) và dùng phần tử đệm có chiều cao bằng phần còn lại để thanh cuộn vẫn đúng tỉ lệ. Thư viện: TanStack Virtual, react-window. Kết hợp được với `useInfiniteQuery`: dữ liệu vẫn cộng dồn trong cache, chỉ DOM là được cắt bớt.
- **Khôi phục vị trí cuộn** khi người dùng vào trang chi tiết rồi quay lại: TanStack Query vẫn giữ các trang đã tải trong cache (trong thời gian `gcTime`), nên danh sách hiện lại ngay; router (React Router có `ScrollRestoration`) đặt lại vị trí cuộn.
- **Refetch một infinite query**: khi dữ liệu bị đánh dấu cũ (invalidate, focus lại cửa sổ), TanStack Query refetch **lần lượt từng trang** bắt đầu từ trang đầu, dùng `getNextPageParam` trên dữ liệu mới để tính cursor cho trang sau. Nhờ vậy các trang luôn nối tiếp nhau, nhưng đã tải 20 trang thì refetch tốn 20 request tuần tự. Tùy chọn `maxPages` (v5) giới hạn số trang giữ trong cache.
- **Sau khi tạo/xóa bản ghi**: invalidate query danh sách hoặc cập nhật cache cục bộ. Với cursor, bản ghi mới thuộc về đầu trang đầu tiên; có thể chèn trực tiếp vào `pages[0].items` để phản hồi tức thì.
:::
:::en
## 9. In practice

- **Filters, sort and page live in the URL**: users can share links, and Back/F5 restore the right state. The URL is bookmarkable state. The infinite scroll cursor itself usually does **not** go in the URL, because opening a link with a cursor would start mid-list without the pages above it.
- **Cap `pageSize`** on the server (e.g. at most 100); never trust the client's value.
- **`total` has a cost**: on large tables, consider dropping the exact total, using an estimate, or showing only "Next page" instead of "Page 3 of 5000".
- **Infinite scroll isn't always better**: users struggle to return to the same spot, reach the footer, or use it with a keyboard and screen readers. For data people look things up in (admin tables, search results they compare), numbered pages or "Load more" are often more usable.
- **Very long lists in the DOM**: after a few thousand rows, every style and layout pass has to handle every node and scrolling starts to stutter. **Virtualization** renders only the visible rows (plus a few on each side) and uses spacer elements as tall as the rest so the scrollbar stays proportional. Libraries: TanStack Virtual, react-window. It combines with `useInfiniteQuery`: data still accumulates in the cache, only the DOM is trimmed.
- **Restore scroll position** when users open a detail page and come back: TanStack Query keeps loaded pages in the cache (for `gcTime`), so the list reappears instantly; the router (React Router has `ScrollRestoration`) restores the scroll position.
- **Refetching an infinite query**: when data is marked stale (invalidation, window refocus), TanStack Query refetches **page by page** starting from the first, using `getNextPageParam` on the fresh data to compute each next cursor. That keeps pages contiguous, but 20 loaded pages means 20 sequential requests. The `maxPages` option (v5) limits how many pages stay in the cache.
- **After creating/deleting records**: invalidate the list query or update the cache locally. With cursors, a new record belongs at the top of the first page; you can insert it directly into `pages[0].items` for instant feedback.
:::

:::vi
## 10. Lỗi hay gặp

- Không có giới hạn: `GET /orders` trả toàn bộ bảng, hoặc nhận `pageSize=100000` từ client.
- Sắp xếp không xác định (thiếu `id` làm tiebreaker), trùng hoặc sót bản ghi ở ranh giới trang.
- `ORDER BY` và điều kiện keyset không cùng cột, cùng chiều: cursor trỏ sai chỗ.
- Infinite scroll trên API offset với dữ liệu thay đổi liên tục, gây trùng bản ghi và lỗi trùng `key` trong React.
- Đổi bộ lọc nhưng không reset trang, hoặc nối dữ liệu của bộ lọc mới vào danh sách cũ.
- Race condition: gõ tìm kiếm nhanh, response cũ về sau ghi đè kết quả mới.
- Gọi `fetchNextPage` nhiều lần cùng lúc khi observer kích hoạt liên tục, không kiểm tra `isFetchingNextPage`.
- Trạng thái phân trang chỉ nằm trong React state: F5 hay Back là mất.
- Không có trạng thái rỗng, lỗi, "đã hết dữ liệu" ở cuối danh sách.
- Cursor tự chế để lộ cấu trúc nội bộ, hoặc server tin luôn mà không validate (lỗi 500, hoặc tệ hơn là SQL injection nếu nối chuỗi).
:::
:::en
## 10. Common mistakes

- No limits: `GET /orders` returns the whole table, or accepts `pageSize=100000` from the client.
- A non-deterministic sort (no `id` tiebreaker), duplicating or skipping records at page boundaries.
- `ORDER BY` and the keyset condition not using the same columns and directions: the cursor points to the wrong place.
- Infinite scroll over an offset API on constantly changing data, causing duplicate records and duplicate React `key` warnings.
- Changing a filter without resetting the page, or appending new-filter data to the old list.
- Race conditions: fast typing in search, and an old response arriving late overwrites newer results.
- Calling `fetchNextPage` several times at once when the observer fires repeatedly, without checking `isFetchingNextPage`.
- Pagination state living only in React state: F5 or Back loses it.
- No empty, error or "end of list" states.
- A homemade cursor that exposes internals, or a server that trusts it without validation (a 500, or worse, SQL injection if strings are concatenated).
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Offset và cursor pagination khác nhau thế nào, khi nào dùng cái nào? / Offset vs cursor pagination: how do they differ and when do you use each?</summary>

:::vi
Offset dùng `LIMIT` và `OFFSET`. Database không nhảy thẳng tới vị trí được mà phải đi qua rồi bỏ đi N dòng đầu, nên càng sâu càng chậm; và vì offset là vị trí so với dữ liệu hiện tại, bản ghi mới chèn vào hay bị xóa giữa hai lần tải sẽ gây trùng hoặc sót. Đổi lại offset nhảy được tới trang bất kỳ và hiện được tổng số trang. Cursor dùng giá trị cột sắp xếp của bản ghi cuối làm mốc trong `WHERE`, database seek thẳng vào index nên nhanh ở mọi độ sâu, và không bị lệch khi có dữ liệu mới, nhưng không nhảy trang được. Tôi dùng offset cho bảng quản trị cần số trang, cursor cho feed, infinite scroll và duyệt dữ liệu lớn.
:::
:::en
Offset uses `LIMIT` and `OFFSET`. The database can't jump to a position; it walks and discards the first N rows, so deeper pages get slower. And because an offset is a position relative to the current data, inserts or deletes between loads cause duplicates or skips. In exchange, offset can jump to any page and show total pages. Cursor uses the last record's sort-column values as a bookmark in the `WHERE`, so the database seeks straight into the index: fast at any depth, and no drift when new data arrives, but no page jumping. I use offset for admin tables that need page numbers, and cursor for feeds, infinite scroll and walking large datasets.
:::

</details>

<details>
<summary>Q2. Infinite scroll bị lặp bản ghi khi cuộn. Nguyên nhân và cách sửa? / Infinite scroll shows duplicate records while scrolling. Why, and how do you fix it?</summary>

:::vi
Nguyên nhân phổ biến nhất là API dùng offset trong khi có bản ghi mới được thêm vào đầu danh sách: mọi thứ bị đẩy xuống một ô, nên trang tiếp theo chứa lại bản ghi cuối của trang trước. Nguyên nhân thứ hai là sắp xếp không xác định, ví dụ chỉ sắp theo `created_at` có giá trị trùng, khiến thứ tự giữa các dòng bằng nhau đổi giữa hai query. Cách sửa: chuyển sang cursor pagination, sắp theo `created_at` kèm `id` làm tiebreaker, và `ORDER BY` khớp với điều kiện keyset. Khử trùng theo `id` ở client chỉ là che lỗi, không giải quyết được bản ghi bị sót.
:::
:::en
The most common cause is an offset API while new records are being added at the top: everything shifts down one slot, so the next page repeats the previous page's last record. A second cause is a non-deterministic sort, e.g. sorting only by a `created_at` with ties, so the order among equal rows changes between queries. The fix: switch to cursor pagination sorted by `created_at` with `id` as a tiebreaker, with `ORDER BY` matching the keyset condition. Deduplicating by `id` on the client only hides the issue and doesn't fix skipped records.
:::

</details>

<details>
<summary>Q3. Làm sao biết còn trang tiếp theo mà không cần COUNT? / How do you know there's a next page without a COUNT?</summary>

:::vi
Lấy `limit + 1` bản ghi. Nếu nhận được nhiều hơn `limit` thì còn dữ liệu; trả đúng `limit` bản ghi và tạo `nextCursor` từ bản ghi cuối cùng **được trả về**, không phải từ dòng thừa (nếu lấy từ dòng thừa, dòng đó sẽ bị sót ở trang sau). Nếu nhận ít hơn hoặc bằng `limit` thì `nextCursor` là `null`. Cách này chỉ tốn một query, tránh `COUNT(*)` vốn phải duyệt mọi dòng khớp bộ lọc. Frontend chỉ cần kiểm tra `nextCursor` để biết có hiện "Tải thêm" hay không.
:::
:::en
Fetch `limit + 1` records. If you get more than `limit`, there's more data; return exactly `limit` records and build `nextCursor` from the last **returned** record, not the extra row (building it from the extra row would skip that row on the next page). If you get `limit` or fewer, `nextCursor` is `null`. It costs a single query and avoids `COUNT(*)`, which has to visit every matching row. The frontend just checks `nextCursor` to decide whether to show "Load more".
:::

</details>

<details>
<summary>Q4. Bạn cài đặt danh sách có bộ lọc và infinite scroll ở React thế nào? / How do you implement a filtered list with infinite scroll in React?</summary>

:::vi
Bộ lọc lưu trong URL search params để chia sẻ được và giữ khi reload. Tôi dùng `useInfiniteQuery` với query key chứa bộ lọc, `getNextPageParam` trả `nextCursor` từ API. Đổi bộ lọc là đổi key, nên danh sách tự bắt đầu lại từ trang đầu, và response muộn của bộ lọc cũ chỉ ghi vào cache của key cũ, không trộn vào danh sách mới. Một phần tử sentinel ở cuối được theo dõi bằng `IntersectionObserver` với `rootMargin` để tải trước; khi giao cắt và không đang tải thì gọi `fetchNextPage`. Tôi xử lý đủ trạng thái loading, lỗi kèm thử lại, rỗng, đang tải thêm, đã hết, có nút "Tải thêm" dự phòng cho người dùng bàn phím, và thêm virtualization nếu danh sách rất dài.
:::
:::en
Filters live in URL search params so they're shareable and survive reloads. I use `useInfiniteQuery` with the filters in the query key and `getNextPageParam` returning the API's `nextCursor`. Changing a filter changes the key, so the list restarts from the first page, and a late response for the old filter only lands in the old key's cache, never in the new list. A sentinel at the end is watched by an `IntersectionObserver` with a `rootMargin` to prefetch; when it intersects and nothing is loading, I call `fetchNextPage`. I handle loading, error with retry, empty, loading-more and end-of-list states, add a fallback "Load more" button for keyboard users, and virtualize very long lists.
:::

</details>

<details>
<summary>Q5. Ô tìm kiếm gọi API mỗi lần gõ và đôi khi hiện kết quả sai. Vì sao, sửa thế nào? / A search box calls the API on every keystroke and sometimes shows the wrong results. Why, and how do you fix it?</summary>

:::vi
Đó là race condition: các request không đảm bảo về theo thứ tự gửi, nên request cho từ khóa cũ có thể về sau request cho từ khóa mới và ghi đè kết quả. Cách sửa: debounce vài trăm mili giây để giảm số request; hủy request cũ bằng `AbortController` trong cleanup của effect khi từ khóa đổi; hoặc dùng TanStack Query với từ khóa trong query key, vì mỗi từ khóa là một entry cache riêng, component chỉ đọc entry của key hiện tại, và `signal` được truyền vào để hủy. Đồng thời reset phân trang về đầu khi từ khóa đổi.
:::
:::en
It's a race condition: responses aren't guaranteed to arrive in the order requests were sent, so the request for an old term may return after the one for the new term and overwrite the results. Fixes: debounce by a few hundred milliseconds to cut requests; cancel the old request with an `AbortController` in the effect's cleanup when the term changes; or use TanStack Query with the term in the query key, since each term is a separate cache entry, the component only reads the current key's entry, and a `signal` is passed for cancellation. Also reset pagination to the start when the term changes.
:::

</details>

<details>
<summary>Q6. Người dùng muốn sắp xếp theo giá trong danh sách cursor. Bạn làm thế nào? / Users want to sort a cursor-paginated list by price. How do you do it?</summary>

:::vi
Cursor phải chứa giá trị của cột sắp xếp hiện tại cộng `id` làm tiebreaker, ví dụ `{ price, id }`, và điều kiện keyset đổi thành `(price, id) > ($price, $id)` với `ORDER BY price ASC, id ASC`. Cần index `(user_id, price, id)` để query vẫn là seek. Cursor nên mang theo (hoặc được kiểm tra với) kiểu sắp xếp, để cursor của "mới nhất" không bị dùng nhầm với "theo giá". Nếu `price` có thể `NULL` thì phải xử lý tường minh. Phía frontend, kiểu sắp xếp nằm trong URL và query key, nên đổi sắp xếp là bắt đầu lại từ trang đầu.
:::
:::en
The cursor must carry the current sort column's value plus `id` as a tiebreaker, e.g. `{ price, id }`, and the keyset condition becomes `(price, id) > ($price, $id)` with `ORDER BY price ASC, id ASC`. You need an index on `(user_id, price, id)` so the query stays a seek. The cursor should carry (or be checked against) the sort mode, so a "newest" cursor isn't misused with "by price". If `price` can be `NULL`, handle it explicitly. On the frontend, the sort lives in the URL and the query key, so changing it restarts from the first page.
:::

</details>

:::vi
## 12. Tóm tắt

- Phân trang là hợp đồng giữa hai phía: tham số gửi lên và metadata trả về phải thống nhất, `pageSize` luôn bị giới hạn ở server.
- Offset: database đi qua rồi bỏ N dòng, nên chậm dần theo độ sâu; vị trí tương đối nên bị trôi khi dữ liệu đổi; đổi lại có nhảy trang và tổng số.
- Keyset: seek thẳng vào index theo giá trị của bản ghi cuối; nhanh, không trùng không sót; cần thứ tự toàn phần (tiebreaker `id`), `ORDER BY` khớp điều kiện, index phù hợp.
- Cursor là các giá trị sắp xếp được mã hóa base64url: client coi là mờ, server luôn validate, quyền truy cập vẫn nằm trong `WHERE`.
- Lấy `limit + 1` để biết còn trang sau; cursor tạo từ bản ghi cuối được trả về.
- Frontend: bộ lọc trong URL và query key, `useInfiniteQuery` + `IntersectionObserver` có `rootMargin`, chặn gọi trùng, đủ các trạng thái và nút dự phòng.
- Query key riêng cho mỗi bộ lọc tránh race condition; debounce tìm kiếm; virtualization cho danh sách rất dài.
:::
:::en
## 12. Summary

- Pagination is a contract between both sides: parameters going up and metadata coming back must agree, and `pageSize` is always capped on the server.
- Offset: the database walks and discards N rows, so it slows with depth; positions are relative, so they drift when data changes; in exchange you get page jumping and totals.
- Keyset: seeks straight into the index using the last record's values; fast, no duplicates or skips; needs a total order (an `id` tiebreaker), `ORDER BY` matching the condition, and a matching index.
- A cursor is base64url-encoded sort values: opaque to the client, always validated by the server, with authorization still in the `WHERE`.
- Fetch `limit + 1` to detect a next page; build the cursor from the last returned record.
- Frontend: filters in the URL and the query key, `useInfiniteQuery` + `IntersectionObserver` with a `rootMargin`, a guard against duplicate fetches, every UI state plus a fallback button.
- A separate query key per filter avoids race conditions; debounce search; virtualize very long lists.
:::
