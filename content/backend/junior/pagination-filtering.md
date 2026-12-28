---
title_vi: Phân trang, lọc, sắp xếp trong API
title_en: Pagination, filtering and sorting in APIs
summary_vi: "Không API nào nên trả về cả bảng. Bài này mổ xẻ cách database thực thi LIMIT/OFFSET trên index, vì sao trang sâu chậm và dữ liệu bị trùng, sót, cách keyset pagination seek thẳng vào B-tree, cách chọn index khớp bộ lọc và thứ tự sắp xếp, đi lùi trang, đếm tổng, và thiết kế tham số lọc, sắp xếp an toàn."
summary_en: "No API should return a whole table. This takes apart how a database executes LIMIT/OFFSET over an index, why deep pages are slow and rows get duplicated or skipped, how keyset pagination seeks straight into a B-tree, how to pick an index that matches filters and sort order, going backwards, counting totals, and designing safe filter and sort parameters."
tags: api, pagination, rest, sql, backend, interview
---

:::vi
## 1. Vì sao phải phân trang?

`GET /api/orders` trả về toàn bộ bảng có thể ổn lúc có 100 dòng. Khi bảng có 5 triệu dòng, chuyện xảy ra theo đúng thứ tự sau:

1. Database phải đọc mọi dòng khớp điều kiện từ đĩa hoặc bộ nhớ đệm, tốn I/O và CPU.
2. Nó gửi toàn bộ kết quả qua mạng tới server ứng dụng. Driver thường gom hết vào một mảng trước khi trả cho code của bạn.
3. Server giữ mảng khổng lồ đó trong RAM, rồi `JSON.stringify` tạo thêm một chuỗi khổng lồ nữa. Process có thể hết bộ nhớ và bị kill, kéo theo mọi request khác đang chạy trên nó.
4. Client tải về hàng trăm MB nhưng chỉ hiển thị được vài chục dòng.

Mỗi bước đều tỷ lệ thuận với kích thước bảng, nên một endpoint "chạy tốt lúc dev" sẽ chết dần khi dữ liệu thật tăng lên. Vì vậy mọi endpoint trả về danh sách đều phải **phân trang** (pagination), có **kích thước trang tối đa** do server quyết định, và thường kèm **lọc** (filtering) và **sắp xếp** (sorting).

Ba thứ này không tách rời: thứ tự sắp xếp quyết định "trang tiếp theo" là gì, bộ lọc quyết định tập dữ liệu được phân trang, và cả hai quyết định database có dùng được index hay phải quét cả bảng. Muốn hiểu vì sao có cách phân trang nhanh và cách chậm, trước hết phải hiểu index được sắp xếp thế nào.
:::
:::en
## 1. Why paginate?

`GET /api/orders` returning the whole table may be fine at 100 rows. At 5 million rows, this happens, in order:

1. The database reads every matching row from disk or its buffer cache, burning I/O and CPU.
2. It sends the full result over the network to the application server. The driver usually buffers it all into one array before handing it to your code.
3. The server holds that huge array in RAM, then `JSON.stringify` builds another huge string. The process may run out of memory and get killed, taking every other in-flight request with it.
4. The client downloads hundreds of MB but can only display a few dozen rows.

Every step scales with table size, so an endpoint that "works fine in dev" slowly dies as real data grows. That's why every list endpoint must **paginate**, enforce a **maximum page size** decided by the server, and usually support **filtering** and **sorting**.

The three are inseparable: the sort order defines what "the next page" is, the filter defines the set being paginated, and together they decide whether the database can use an index or must scan the whole table. To understand why some pagination is fast and some is slow, first you need to understand how an index is ordered.
:::

:::vi
## 2. Nền tảng: index B-tree là một danh sách đã sắp xếp

Hầu hết index trong PostgreSQL và MySQL (InnoDB) là **B-tree** (chính xác hơn là B+tree). Ở mức đủ dùng cho bài này, hãy hình dung nó gồm hai phần:

- **Các node trong (internal node)**: như mục lục của một cuốn từ điển. Mỗi node chứa vài trăm khóa phân cách, cho biết "khóa nhỏ hơn X thì đi nhánh trái, lớn hơn thì đi nhánh phải".
- **Các node lá (leaf node)**: chứa **tất cả** khóa theo đúng thứ tự, mỗi khóa kèm con trỏ tới dòng dữ liệu (ở PostgreSQL là vị trí dòng trong heap; ở InnoDB, index phụ trỏ tới primary key). Các node lá được nối với nhau thành chuỗi, nên đọc tuần tự theo thứ tự chỉ là đi từ lá này sang lá kế bên.

Từ cấu trúc này có hai thao tác cơ bản, và toàn bộ bài này xoay quanh sự khác biệt giữa chúng:

1. **Seek (tìm vị trí)**: đi từ gốc xuống lá để tìm chỗ của một khóa cụ thể. Vì mỗi node có rất nhiều nhánh, cây chỉ sâu vài tầng kể cả với hàng trăm triệu dòng. Chi phí gần như cố định, không phụ thuộc khóa đó nằm ở đầu hay cuối.
2. **Scan (duyệt)**: từ một vị trí, đọc lần lượt các entry kế tiếp theo thứ tự. Chi phí tỷ lệ với **số entry đã đọc**.

Index composite trên `(customer_id, created_at DESC, id DESC)` sắp xếp các entry trước hết theo `customer_id`, trong cùng `customer_id` thì theo `created_at` giảm dần, trùng nữa thì theo `id` giảm dần. Nghĩa là toàn bộ đơn hàng của một khách nằm liền nhau trong index, và đã được xếp sẵn đúng thứ tự "mới nhất trước". Một query `WHERE customer_id = 42 ORDER BY created_at DESC, id DESC` chỉ cần seek tới đầu đoạn của khách 42 rồi đọc tuần tự, **không cần bước sắp xếp nào**.

Sơ đồ dưới đây minh họa một index nhỏ: seek đi theo đường từ gốc xuống, scan đi ngang theo chuỗi lá.
:::
:::en
## 2. Foundation: a B-tree index is a sorted list

Most indexes in PostgreSQL and MySQL (InnoDB) are **B-trees** (more precisely B+trees). At the level this article needs, picture two parts:

- **Internal nodes**: like the thumb index of a dictionary. Each node holds hundreds of separator keys saying "keys below X go left, above go right".
- **Leaf nodes**: hold **all** keys in order, each with a pointer to the row (in PostgreSQL, the row's location in the heap; in InnoDB, secondary indexes point to the primary key). Leaves are linked into a chain, so reading in order is just stepping from one leaf to the next.

That structure gives two basic operations, and this whole article is about the difference between them:

1. **Seek**: walk from the root down to a leaf to find where a specific key lives. Because each node fans out widely, the tree is only a few levels deep even with hundreds of millions of rows. The cost is roughly constant, whether the key is near the start or the end.
2. **Scan**: from a position, read the following entries in order. The cost is proportional to **the number of entries read**.

A composite index on `(customer_id, created_at DESC, id DESC)` orders entries first by `customer_id`, then within a customer by `created_at` descending, then by `id` descending on ties. So all of one customer's orders sit next to each other in the index, already in "newest first" order. A query `WHERE customer_id = 42 ORDER BY created_at DESC, id DESC` only has to seek to the start of customer 42's range and read sequentially, **with no sort step at all**.

The diagram below shows a tiny index: a seek follows the path from the root down, a scan moves sideways along the leaf chain.
:::

```mermaid
flowchart TD
    Root["Root node: separator keys"] --> I1["Internal: customer 1..40"]
    Root --> I2["Internal: customer 41..90"]
    I2 --> L1["Leaf: c=41 rows"]
    I2 --> L2["Leaf: c=42, 10:05 id 991, 10:05 id 990, 09:58 id 975"]
    I2 --> L3["Leaf: c=42, 09:40 id 960, 09:31 id 944, ..."]
    L1 -- "next leaf" --> L2
    L2 -- "next leaf" --> L3
    L3 -- "next leaf" --> L4["Leaf: c=43 rows"]
    Seek(("Seek: few levels, constant cost")) -.-> Root
    Scan(("Scan: cost grows with entries read")) -.-> L2
```

:::vi
## 3. Offset pagination: database thực sự làm gì

Cách quen thuộc nhất: client gửi `page` và `limit`, server dịch thành `LIMIT 20 OFFSET (page - 1) * 20`. Xét query trang 3 bên dưới, có index `(status, created_at DESC, id DESC)`. Database thực thi như sau:

1. **Seek** tới entry đầu tiên có `status = 'paid'` trong index.
2. **Scan** theo thứ tự, với mỗi entry tìm dòng tương ứng (trừ khi index đã chứa đủ cột cần đọc).
3. **Bỏ đi** 40 dòng đầu. Chúng đã được đọc đầy đủ, chỉ là không được trả về.
4. Lấy 20 dòng tiếp theo, trả cho client, dừng lại.

Điểm mấu chốt nằm ở bước 3: **OFFSET không phải là seek**. Index biết khóa nào đứng trước khóa nào, nhưng không biết "entry thứ 100000" ở đâu, vì B-tree không lưu số thứ tự của từng entry (lưu thì mỗi lần chèn một dòng phải cập nhật lại số thứ tự của mọi dòng phía sau). Cách duy nhất để tới vị trí thứ 100000 là đếm từng entry một. Vì vậy:

| Trang | Câu lệnh | Số entry phải đọc | Số dòng trả về |
|---|---|---|---|
| 1 | `LIMIT 20 OFFSET 0` | 20 | 20 |
| 100 | `LIMIT 20 OFFSET 1980` | 2.000 | 20 |
| 5.000 | `LIMIT 20 OFFSET 99980` | 100.000 | 20 |

Công việc tăng tuyến tính theo độ sâu của trang. Nếu **không có index phù hợp** thì còn tệ hơn: database phải đọc mọi dòng khớp bộ lọc, sắp xếp toàn bộ (hoặc dùng top-N heap giữ `OFFSET + LIMIT` dòng tốt nhất), rồi mới bỏ đi phần offset. Khi đó kể cả trang 1 cũng chậm.

**Ưu điểm** của offset vẫn rất thật: dễ cài đặt, nhảy tới trang bất kỳ được ("trang 37"), dễ hiển thị "Trang 3 / 120". Với bảng admin vài chục nghìn dòng, chi phí trên hoàn toàn chấp nhận được.
:::
:::en
## 3. Offset pagination: what the database actually does

The familiar approach: the client sends `page` and `limit`, and the server turns them into `LIMIT 20 OFFSET (page - 1) * 20`. Take the page-3 query below, with an index on `(status, created_at DESC, id DESC)`. The database executes it like this:

1. **Seek** to the first entry with `status = 'paid'` in the index.
2. **Scan** in order, fetching the row for each entry (unless the index already holds every column needed).
3. **Throw away** the first 40 rows. They were fully read, just not returned.
4. Take the next 20 rows, return them, stop.

The crux is step 3: **OFFSET is not a seek**. The index knows which key comes before which, but not where "entry number 100000" is, because a B-tree doesn't store each entry's position (if it did, every insert would have to renumber every entry after it). The only way to reach position 100000 is to count entries one by one. Hence:

| Page | Statement | Entries read | Rows returned |
|---|---|---|---|
| 1 | `LIMIT 20 OFFSET 0` | 20 | 20 |
| 100 | `LIMIT 20 OFFSET 1980` | 2,000 | 20 |
| 5,000 | `LIMIT 20 OFFSET 99980` | 100,000 | 20 |

Work grows linearly with page depth. **Without a suitable index** it's worse: the database reads every matching row, sorts them all (or keeps a top-N heap of the best `OFFSET + LIMIT` rows), and only then discards the offset. Then even page 1 is slow.

The **pros** of offsets are still real: easy to implement, jump to any page ("page 37"), easy to show "Page 3 / 120". For an admin table of a few tens of thousands of rows, the cost above is perfectly acceptable.
:::

```sql
-- Page 3, 20 per page
SELECT id, customer_id, total, created_at
FROM orders
WHERE status = 'paid'
ORDER BY created_at DESC, id DESC
LIMIT 20 OFFSET 40;

-- In PostgreSQL, EXPLAIN ANALYZE shows the waste: a Limit node above an Index Scan
-- whose "actual rows" equals OFFSET + LIMIT, not LIMIT.
```

:::vi
## 4. Vì sao offset làm trùng và sót dữ liệu

Vấn đề thứ hai của offset nguy hiểm hơn vì nó gây **sai dữ liệu**, không chỉ chậm. Offset mô tả trang bằng **vị trí** ("bỏ qua 3 dòng đầu"), mà vị trí của một dòng thay đổi mỗi khi có dòng khác được chèn hoặc xóa phía trước nó.

Theo dõi ví dụ: danh sách sắp theo mới nhất, mỗi trang 3 dòng, ban đầu có các bài E, D, C, B, A (E mới nhất).

| Thời điểm | Sự kiện | Danh sách hiện tại | Client nhận |
|---|---|---|---|
| t1 | Gọi `OFFSET 0 LIMIT 3` | E D C B A | E D C |
| t2 | Bài mới F được đăng | F E D C B A | |
| t3 | Gọi `OFFSET 3 LIMIT 3` | F E D **C** B A | **C** B A |

Client thấy C hai lần: vị trí 3 lúc t1 là B, nhưng sau khi F chen lên đầu thì vị trí 3 là C. Ngược lại, nếu giữa t1 và t3 bài D bị xóa, danh sách thành E C B A, `OFFSET 3` trả về A, và **B bị sót**, người dùng không bao giờ thấy.

Có một nguồn lỗi thứ ba, độc lập với việc chèn hay xóa: **thứ tự không duy nhất**. Nếu sắp theo `created_at` mà nhiều dòng có cùng `created_at`, SQL không quy định thứ tự giữa chúng. Database có thể trả chúng theo thứ tự khác nhau giữa hai lần query (do kế hoạch thực thi khác, do song song hóa, do dữ liệu nằm ở trang đĩa khác). Một dòng có thể xuất hiện cuối trang 1 rồi lại đầu trang 2. Vì vậy thứ tự sắp xếp phải luôn kết thúc bằng một cột duy nhất như `id`.

**Đếm tổng cũng tốn kém.** Để hiện "120 trang" cần `COUNT(*)` trên cùng bộ lọc. Database phải duyệt mọi dòng khớp, không dừng sớm được như `LIMIT`. Ở PostgreSQL còn đắt hơn vì MVCC: mỗi dòng có thể có nhiều phiên bản, nên database phải kiểm tra từng dòng có hiển thị với transaction hiện tại hay không (index-only scan giúp được một phần khi visibility map còn mới).
:::
:::en
## 4. Why offsets duplicate and skip rows

The second offset problem is more dangerous because it produces **wrong data**, not just slowness. An offset describes a page by **position** ("skip the first 3 rows"), and a row's position changes whenever another row is inserted or deleted ahead of it.

Follow the example: a newest-first list, 3 rows per page, initially posts E, D, C, B, A (E newest).

| Time | Event | Current list | Client receives |
|---|---|---|---|
| t1 | Call `OFFSET 0 LIMIT 3` | E D C B A | E D C |
| t2 | New post F is published | F E D C B A | |
| t3 | Call `OFFSET 3 LIMIT 3` | F E D **C** B A | **C** B A |

The client sees C twice: position 3 was B at t1, but after F jumps in at the top, position 3 is C. Conversely, if post D is deleted between t1 and t3, the list becomes E C B A, `OFFSET 3` returns A, and **B is skipped**; the user never sees it.

There's a third source of bugs, independent of inserts and deletes: **a non-unique order**. If you sort by `created_at` and several rows share a `created_at`, SQL doesn't define their relative order. The database may return them in a different order on two queries (a different plan, parallelism, rows living on different pages). A row can appear at the bottom of page 1 and again at the top of page 2. So the sort must always end with a unique column such as `id`.

**Counting totals is expensive too.** Showing "120 pages" needs `COUNT(*)` over the same filter. The database must walk every matching row; it can't stop early as with `LIMIT`. In PostgreSQL it's even costlier because of MVCC: a row can have several versions, so the database must check whether each one is visible to the current transaction (an index-only scan helps partly when the visibility map is up to date).
:::

:::vi
## 5. Keyset (cursor) pagination: seek thay vì đếm

Ý tưởng: thay vì mô tả trang bằng vị trí, hãy mô tả bằng **giá trị**. Client nói "cho tôi các dòng **đứng sau** dòng cuối cùng tôi đã thấy", và dòng cuối đó được xác định bằng các cột sắp xếp của nó: `(created_at, id) = ('2025-03-01 10:05', 990)`.

`WHERE customer_id = 42 AND (created_at, id) < ('2025-03-01 10:05', 990) ORDER BY created_at DESC, id DESC LIMIT 20`

Với index `(customer_id, created_at DESC, id DESC)`, database thực thi:

1. **Seek** xuống cây tới vị trí của khóa `(42, 10:05, 990)`. Chỉ vài tầng node, chi phí như nhau dù đây là trang 1 hay trang 10000.
2. Bắt đầu đọc từ entry **ngay sau** khóa đó (vì điều kiện là `<` trên thứ tự giảm dần).
3. **Scan** đúng 20 entry, lấy dòng tương ứng.
4. Dừng. Không có dòng nào bị đọc rồi bỏ đi.

So sánh với offset ở cùng độ sâu: offset đọc 100000 entry, keyset đọc khoảng 20 entry cộng vài node trên đường seek.

**Vì sao keyset không bị trùng, sót?** Vì "điểm đánh dấu" là một giá trị nằm trong thứ tự, không phải một vị trí đếm được. Chạy lại ví dụ ở mục 4 với keyset: trang 1 trả E D C, cursor = C. Bài F được đăng; F đứng **trước** C trong thứ tự nên không ảnh hưởng tới "các dòng sau C". Trang 2 trả B A, đúng như mong đợi. Nếu D bị xóa, "các dòng sau C" vẫn là B A. Dòng mới chèn phía trước chỉ hiện ra khi người dùng tải lại từ đầu, đúng hành vi mong muốn của một feed.

**Vì sao cần `id` trong điều kiện?** Giả sử ba dòng có cùng `created_at = 10:05` với id 991, 990, 989, và trang 1 kết thúc ở 990. Nếu điều kiện chỉ là `created_at < '10:05'`, dòng 989 (cùng giờ nhưng chưa được hiển thị) bị loại vì không nhỏ hơn hẳn: bị sót. Nếu là `created_at <= '10:05'`, dòng 991 và 990 bị trả lại: trùng. Chỉ có so sánh trên cả cặp `(created_at, id)` mới chỉ ra đúng một điểm duy nhất trong thứ tự.

**Row value comparison.** Cú pháp `(a, b) < (x, y)` nghĩa là `a < x OR (a = x AND b < y)`, tức so sánh kiểu từ điển. PostgreSQL và MySQL đều hỗ trợ cú pháp này; PostgreSQL dùng nó để seek trên index composite rất tốt. Với database hoặc optimizer không tận dụng được, viết dạng mở rộng tương đương và kiểm tra bằng `EXPLAIN`. Lưu ý: so sánh bộ chỉ đúng khi **mọi cột cùng chiều sắp xếp**. Nếu sắp `total ASC, id DESC` thì phải viết dạng mở rộng với dấu so sánh khác nhau cho từng cột.

Sơ đồ dưới đây so sánh đường đi của hai cách ở cùng một trang sâu.
:::
:::en
## 5. Keyset (cursor) pagination: seek instead of count

The idea: instead of describing a page by position, describe it by **value**. The client says "give me the rows **after** the last one I saw", and that last row is identified by its sort columns: `(created_at, id) = ('2025-03-01 10:05', 990)`.

`WHERE customer_id = 42 AND (created_at, id) < ('2025-03-01 10:05', 990) ORDER BY created_at DESC, id DESC LIMIT 20`

With an index on `(customer_id, created_at DESC, id DESC)`, the database executes:

1. **Seek** down the tree to the position of key `(42, 10:05, 990)`. A few node levels, the same cost on page 1 or page 10000.
2. Start reading at the entry **right after** that key (the condition is `<` on a descending order).
3. **Scan** exactly 20 entries, fetching their rows.
4. Stop. No row is read and thrown away.

Compare with offset at the same depth: offset reads 100,000 entries, keyset reads about 20 plus a few nodes on the seek path.

**Why doesn't keyset duplicate or skip?** Because the bookmark is a value within the order, not a counted position. Rerun section 4's example with keyset: page 1 returns E D C, cursor = C. Post F is published; F sorts **before** C, so it doesn't affect "rows after C". Page 2 returns B A, as expected. If D is deleted, "rows after C" is still B A. Newly inserted rows at the top only appear when the user reloads from the start, which is exactly what a feed should do.

**Why include `id` in the condition?** Say three rows share `created_at = 10:05` with ids 991, 990, 989, and page 1 ended at 990. With only `created_at < '10:05'`, row 989 (same time, not yet shown) is excluded because it isn't strictly less: skipped. With `created_at <= '10:05'`, rows 991 and 990 come back: duplicated. Only comparing the pair `(created_at, id)` pins down a single point in the order.

**Row value comparison.** `(a, b) < (x, y)` means `a < x OR (a = x AND b < y)`, i.e. lexicographic comparison. PostgreSQL and MySQL both support the syntax; PostgreSQL uses it to seek a composite index well. Where the database or optimizer doesn't take advantage of it, write the expanded equivalent and verify with `EXPLAIN`. Note: the tuple comparison is only correct when **all columns sort in the same direction**. If you sort `total ASC, id DESC`, you must write the expanded form with a different comparison operator per column.

The diagram below compares the paths the two approaches take for the same deep page.
:::

```mermaid
flowchart LR
    subgraph Offset["OFFSET 99980 LIMIT 20"]
        O1["Seek to start of range"] --> O2["Scan entry 1 ... entry 99980"]
        O2 --> O3["Discard 99980 rows"]
        O3 --> O4["Return entries 99981..100000"]
    end
    subgraph Keyset["WHERE (created_at, id) < cursor LIMIT 20"]
        K1["Seek to cursor key"] --> K2["Scan next 20 entries"]
        K2 --> K3["Return 20 rows"]
    end
```

:::vi
## 6. Chọn index khớp với bộ lọc và thứ tự sắp xếp

Keyset chỉ nhanh khi có index cho phép **seek rồi đọc tuần tự đúng thứ tự cần trả về**. Quy tắc thực hành cho index composite phục vụ một query danh sách:

1. **Cột lọc bằng (`=`) đứng trước**: `customer_id`, `status`... Chúng thu hẹp về một đoạn liền nhau trong index.
2. **Tiếp theo là các cột sắp xếp**, đúng thứ tự và đúng chiều như `ORDER BY`: `created_at DESC, id DESC`. (Đa số database đọc được index theo cả hai chiều, nên `(created_at, id)` cũng phục vụ được `ORDER BY created_at DESC, id DESC`, miễn là mọi cột đảo chiều cùng nhau.)
3. **Cột lọc theo khoảng** (`total >= 100000`) mà không phải cột sắp xếp thì thường không dùng để seek được; database đọc theo thứ tự index rồi loại những dòng không khớp. Điều này vẫn ổn nếu bộ lọc không quá chọn lọc, nhưng nếu 99% dòng bị loại thì mỗi trang phải đọc rất nhiều entry.

Ví dụ với `WHERE customer_id = $1 AND status = $2 ORDER BY created_at DESC, id DESC`:

| Index | Database làm gì | Kết quả |
|---|---|---|
| `(customer_id, status, created_at, id)` | Seek tới đoạn (khách, status), đọc tuần tự | ✅ Không sort, dừng sau 20 dòng |
| `(customer_id, created_at, id)` | Seek tới đoạn khách, đọc theo thứ tự, loại dòng sai status | ⚠️ Tốt nếu status phổ biến |
| `(created_at)` | Đọc toàn bộ theo thời gian, lọc khách và status | ❌ Có thể đọc rất nhiều dòng |
| Không có | Quét bảng, sort toàn bộ kết quả, lấy top 20 | ❌ Chậm ngay cả trang 1 |

Hệ quả thiết kế: **mỗi tổ hợp lọc và sắp xếp mà API cho phép là một query cần index**. Cho phép client sắp theo bất kỳ cột nào nghĩa là chắc chắn có những tổ hợp không có index phục vụ. Hãy chỉ mở những tổ hợp giao diện thực sự cần, và kiểm tra từng cái bằng `EXPLAIN`. Chi tiết về index xem [Index trong cơ sở dữ liệu](#/backend/middle/database-indexing) và [Tối ưu query và EXPLAIN](#/backend/middle/query-optimization).
:::
:::en
## 6. Choosing an index that matches filters and sort order

Keyset is only fast when there's an index that lets the database **seek, then read sequentially in exactly the order to return**. Practical rules for a composite index serving a list query:

1. **Equality filter columns first**: `customer_id`, `status`... They narrow things down to one contiguous range of the index.
2. **Then the sort columns**, in the same order and direction as `ORDER BY`: `created_at DESC, id DESC`. (Most databases can read an index in either direction, so `(created_at, id)` also serves `ORDER BY created_at DESC, id DESC`, as long as all columns flip together.)
3. **Range filter columns** (`total >= 100000`) that aren't sort columns usually can't be used for the seek; the database reads in index order and drops non-matching rows. That's fine if the filter isn't very selective, but if 99% of rows are dropped, every page reads a lot of entries.

Example with `WHERE customer_id = $1 AND status = $2 ORDER BY created_at DESC, id DESC`:

| Index | What the database does | Result |
|---|---|---|
| `(customer_id, status, created_at, id)` | Seek to the (customer, status) range, read sequentially | ✅ No sort, stops after 20 rows |
| `(customer_id, created_at, id)` | Seek to the customer range, read in order, drop wrong-status rows | ⚠️ Good if the status is common |
| `(created_at)` | Read everything by time, filter customer and status | ❌ May read a huge number of rows |
| None | Scan the table, sort the whole result, take top 20 | ❌ Slow even on page 1 |

Design consequence: **every filter and sort combination the API allows is a query that needs an index**. Letting clients sort by any column guarantees some combinations have no supporting index. Expose only the combinations the UI really needs, and check each with `EXPLAIN`. For indexing details see [Database indexing](#/backend/middle/database-indexing) and [Query optimization and EXPLAIN](#/backend/middle/query-optimization).
:::

| | Offset | Cursor (keyset) |
|---|---|---|
| Mô tả trang bằng / Page described by | Vị trí / Position | Giá trị dòng cuối / Last row's values |
| Chi phí trang sâu / Deep-page cost | Tuyến tính theo offset / Linear in offset | Gần như cố định / Roughly constant |
| Nhảy tới trang bất kỳ / Jump to any page | ✅ | ❌ |
| Ổn định khi chèn, xóa / Stable under inserts, deletes | ❌ trùng, sót / duplicates, gaps | ✅ |
| Hiện "Trang 3 / 120" / Show "Page 3 / 120" | ✅ (cần COUNT / needs COUNT) | ❌ |
| Độ phức tạp / Complexity | Thấp / Low | Trung bình / Medium |
| Phù hợp / Best for | Bảng admin, dữ liệu vừa / Admin tables, moderate data | Feed, infinite scroll, API đồng bộ / Feeds, infinite scroll, sync APIs |

:::vi
## 7. Vòng đời của một cursor

**Cursor** là chuỗi server gửi cho client để đại diện cho "dòng cuối của trang này". Thường nó là các giá trị sắp xếp được mã hóa base64url, ví dụ `{"c":"2025-03-01T10:05:00.123456Z","i":990}`. Vì sao không gửi thẳng `?after_id=990&after_time=...`?

- Client coi cursor là **chuỗi mờ (opaque)**: không đọc, không sửa, chỉ gửi lại. Server được tự do đổi cấu trúc bên trong (thêm cột sắp xếp, đổi định dạng) mà không phá client.
- Có thể nhúng thêm ngữ cảnh: chiều sắp xếp, bộ lọc đang áp dụng. Nếu client gửi cursor kèm bộ lọc khác với lúc tạo, server phát hiện được và trả 400 thay vì trả kết quả vô nghĩa.
- Base64 **không phải mã hóa bảo mật**. Ai cũng giải được. Đừng đặt dữ liệu nhạy cảm vào cursor; nếu cần chống giả mạo thì ký (HMAC) nó. Dù sao server cũng phải validate cursor như mọi input khác, và vẫn áp điều kiện phân quyền (`customer_id = user hiện tại`) độc lập với cursor.

Luồng đầy đủ giữa client, API và database:
:::
:::en
## 7. The lifecycle of a cursor

A **cursor** is a string the server gives the client to stand for "the last row of this page". Typically it's the sort values base64url-encoded, e.g. `{"c":"2025-03-01T10:05:00.123456Z","i":990}`. Why not just send `?after_id=990&after_time=...`?

- The client treats the cursor as **opaque**: it doesn't read or edit it, only sends it back. The server is free to change the internals (add a sort column, change the format) without breaking clients.
- It can carry extra context: the sort direction, the active filters. If a client sends a cursor with different filters from when it was created, the server can detect it and return 400 instead of meaningless results.
- Base64 is **not encryption**. Anyone can decode it. Don't put sensitive data in a cursor; sign it (HMAC) if tampering matters. Either way the server must validate the cursor like any other input, and still apply authorization conditions (`customer_id = current user`) independently of it.

The full flow between client, API and database:
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API server
    participant D as Database
    C->>A: GET /orders?limit=20
    A->>D: WHERE customer_id = 42 ORDER BY created_at DESC, id DESC LIMIT 21
    D-->>A: 21 rows
    A->>A: hasMore = true, keep 20, encode cursor from row 20
    A-->>C: data (20 rows) and nextCursor
    C->>A: GET /orders?limit=20 and cursor
    A->>A: decode and validate cursor
    A->>D: same query plus (created_at, id) less than cursor values, LIMIT 21
    D-->>A: 7 rows
    A-->>C: data (7 rows), hasMore false, nextCursor null
```

:::vi
## 8. Cài đặt cursor pagination (Express + PostgreSQL)

Đoạn code dưới đây đi theo đúng luồng trên. Thứ tự các bước trong handler:

1. **Validate query string** bằng schema: ép kiểu `limit`, giới hạn tối đa, chỉ chấp nhận giá trị `status` hợp lệ. Request sai trả 400 trước khi chạm database.
2. **Dựng mệnh đề `WHERE`** chỉ bằng tham số bind (`$1`, `$2`...). Điều kiện phân quyền `customer_id = user hiện tại` luôn có mặt.
3. **Giải mã cursor** nếu có; cursor hỏng trả 400, không để lỗi parse thành 500.
4. **Query `LIMIT limit + 1`**: lấy dư một dòng để biết còn trang sau mà không cần `COUNT(*)`.
5. **Cắt về `limit` dòng** và tạo `nextCursor` từ dòng cuối cùng được trả về (không phải dòng dư).
:::
:::en
## 8. Implementing cursor pagination (Express + PostgreSQL)

The code below follows that flow. The order of steps in the handler:

1. **Validate the query string** with a schema: coerce `limit`, cap it, accept only valid `status` values. Bad requests get a 400 before touching the database.
2. **Build the `WHERE` clause** using bind parameters only (`$1`, `$2`...). The authorization condition `customer_id = current user` is always present.
3. **Decode the cursor** if present; a broken cursor returns 400, not a parse error turned into 500.
4. **Query `LIMIT limit + 1`**: fetch one extra row to know whether there's a next page without `COUNT(*)`.
5. **Trim to `limit` rows** and build `nextCursor` from the last row returned (not the extra row).
:::

```ts
import { z } from 'zod'

const MAX_LIMIT = 100

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(20),
  cursor: z.string().optional(),
  status: z.enum(['pending', 'paid', 'shipped', 'cancelled']).optional(),
  minTotal: z.coerce.number().nonnegative().optional(),
})

// created_at travels as the exact text PostgreSQL returned (microsecond precision)
type Cursor = { c: string; i: number }
const encode = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString('base64url')
const cursorSchema = z.object({ c: z.string(), i: z.number().int() })
const decode = (s: string): Cursor =>
  cursorSchema.parse(JSON.parse(Buffer.from(s, 'base64url').toString('utf8')))

app.get('/api/orders', async (req, res) => {
  const parsed = querySchema.safeParse(req.query)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() })
  const { limit, cursor, status, minTotal } = parsed.data

  // Build WHERE with bound parameters only: never interpolate user input
  const where: string[] = ['customer_id = $1']
  const params: unknown[] = [req.user.id]
  const add = (sql: string, value: unknown) => {
    params.push(value)
    where.push(sql.replace('?', `$${params.length}`))
  }

  if (status) add('status = ?', status)
  if (minTotal !== undefined) add('total >= ?', minTotal)
  if (cursor) {
    let c: Cursor
    try { c = decode(cursor) } catch { return res.status(400).json({ error: 'invalid cursor' }) }
    params.push(c.c, c.i)
    where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length})`)
  }

  params.push(limit + 1) // one extra row tells us whether another page exists
  const { rows } = await db.query(
    `SELECT id, status, total, created_at, created_at::text AS created_at_text
     FROM orders
     WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length}`,
    params,
  )

  const hasMore = rows.length > limit
  const items = hasMore ? rows.slice(0, limit) : rows
  const last = items.at(-1)
  res.json({
    data: items.map(({ created_at_text, ...rest }) => rest),
    pagination: {
      limit,
      hasMore,
      nextCursor: hasMore && last ? encode({ c: last.created_at_text, i: last.id }) : null,
    },
  })
})

// Supporting index (equality filter first, then the sort columns):
// CREATE INDEX idx_orders_customer_created ON orders (customer_id, created_at DESC, id DESC);
// If "status" filtering is frequent and selective, consider (customer_id, status, created_at DESC, id DESC).
```

:::vi
**Vì sao lấy dư một dòng thay vì so `rows.length === limit`?** Nếu trang cuối có đúng 20 dòng, cách so sánh `=== limit` sẽ báo "còn trang", client gọi thêm một lần và nhận mảng rỗng. Lấy 21 dòng cho câu trả lời chính xác chỉ với chi phí một dòng.

**Vì sao đưa `created_at` vào cursor dưới dạng text?** PostgreSQL lưu `timestamptz` tới micro giây, còn `Date` của JavaScript chỉ tới mili giây. Giả sử dòng cuối có `created_at = 10:05:00.123456`. Nếu cursor được tạo từ `Date`, giá trị bị cắt thành `10:05:00.123`. Trang sau so sánh `(10:05:00.123, 990)`, và dòng `(10:05:00.123456, 990)` lớn hơn cursor nên không bị loại: dòng đó **bị trả lại lần nữa**. Truyền chuỗi gốc từ database (`created_at::text`) giữ nguyên độ chính xác. Một lựa chọn đơn giản hơn nữa, khi thứ tự theo thời gian tạo là đủ, là sắp thẳng theo `id` tăng dần duy nhất (identity, hoặc UUIDv7 vốn sắp được theo thời gian).
:::
:::en
**Why fetch one extra row instead of checking `rows.length === limit`?** If the last page has exactly 20 rows, the `=== limit` check reports "more pages", the client makes another call and gets an empty array. Fetching 21 rows gives the exact answer for the cost of one row.

**Why put `created_at` into the cursor as text?** PostgreSQL stores `timestamptz` to microseconds, while a JavaScript `Date` only holds milliseconds. Say the last row has `created_at = 10:05:00.123456`. If the cursor is built from a `Date`, the value is truncated to `10:05:00.123`. The next page compares against `(10:05:00.123, 990)`, and row `(10:05:00.123456, 990)` is greater than the cursor, so it isn't excluded: that row **comes back again**. Passing the database's own string (`created_at::text`) preserves precision. An even simpler option, when creation order is enough, is to sort by a single increasing unique `id` (an identity column, or UUIDv7, which sorts by time).
:::

:::vi
## 9. Đi lùi trang và đếm tổng

**Trang trước (previous page).** Keyset đi tới rất tự nhiên, còn đi lùi cần một mẹo. Giả sử trang hiện tại có dòng đầu tiên là `(10:05, 990)` và ta muốn 20 dòng **đứng trước** nó trong thứ tự giảm dần:

1. Đảo dấu so sánh: `(created_at, id) > (10:05, 990)`.
2. Đảo chiều sắp xếp: `ORDER BY created_at ASC, id ASC LIMIT 21`. Như vậy database seek tới cursor và đọc **ngược** về phía đầu danh sách, lấy 20 dòng gần cursor nhất (đảo thứ tự là bắt buộc: nếu giữ `DESC`, `LIMIT` sẽ lấy 20 dòng mới nhất của toàn bộ danh sách chứ không phải 20 dòng ngay trước cursor).
3. Đảo ngược mảng kết quả trong code để trả về đúng thứ tự giảm dần như các trang khác.

Vì vậy API thường trả cả `nextCursor` và `prevCursor`, hoặc một cursor kèm cờ chiều đi.

**Đếm tổng (`total`).** Chỉ trả về khi giao diện thực sự cần hiển thị. Các lựa chọn từ rẻ đến đắt:
- **Không đếm**, chỉ trả `hasMore`. Đủ cho infinite scroll.
- **Số ước tính**: PostgreSQL lưu số dòng ước tính của bảng trong thống kê (`pg_class.reltuples`), và `EXPLAIN` cho số dòng ước tính của một query. Hợp với "khoảng 1,2 triệu kết quả".
- **Đếm có giới hạn**: `SELECT count(*) FROM (SELECT 1 FROM orders WHERE ... LIMIT 1001) t` rồi hiển thị "hơn 1000" khi chạm ngưỡng. Chi phí bị chặn trên.
- **Đếm chính xác theo yêu cầu**: `?includeTotal=true`, có thể cache vài phút.
:::
:::en
## 9. Going backwards and counting totals

**Previous page.** Keyset moves forward naturally; going back needs a trick. Say the current page's first row is `(10:05, 990)` and we want the 20 rows **before** it in descending order:

1. Flip the comparison: `(created_at, id) > (10:05, 990)`.
2. Flip the sort: `ORDER BY created_at ASC, id ASC LIMIT 21`. The database seeks to the cursor and reads **backwards** toward the start of the list, taking the 20 rows closest to the cursor (flipping the order is essential: keeping `DESC` would make `LIMIT` take the 20 newest rows of the whole list, not the 20 just before the cursor).
3. Reverse the result array in code so it comes back in the same descending order as every other page.

That's why APIs often return both `nextCursor` and `prevCursor`, or one cursor plus a direction flag.

**Counting totals (`total`).** Return it only when the UI really needs to show it. Options from cheap to expensive:
- **Don't count**, just return `hasMore`. Enough for infinite scroll.
- **An estimate**: PostgreSQL keeps an estimated row count for each table in its statistics (`pg_class.reltuples`), and `EXPLAIN` gives an estimated row count for a query. Fine for "about 1.2 million results".
- **A capped count**: `SELECT count(*) FROM (SELECT 1 FROM orders WHERE ... LIMIT 1001) t`, then show "1000+" when the cap is hit. Cost is bounded.
- **An exact count on demand**: `?includeTotal=true`, possibly cached for a few minutes.
:::

```sql
-- Previous page: the 20 rows just before the current first row (10:05, id 990)
SELECT id, status, total, created_at
FROM orders
WHERE customer_id = 42
  AND (created_at, id) > ('2025-03-01 10:05:00.123456+00', 990)
ORDER BY created_at ASC, id ASC   -- read toward the start of the list
LIMIT 21;                          -- then reverse the array in application code

-- Mixed directions cannot use a tuple comparison: expand it per column
-- ORDER BY total ASC, id DESC, cursor (total = 500, id = 77)
SELECT id, total FROM orders
WHERE total > 500 OR (total = 500 AND id < 77)
ORDER BY total ASC, id DESC
LIMIT 21;
```

:::vi
## 10. Thiết kế tham số lọc và sắp xếp an toàn

**Lọc:** dùng query string rõ ràng, nhất quán giữa các endpoint:
- So sánh bằng: `?status=paid`
- Nhiều giá trị: `?status=paid,shipped` hoặc `?status=paid&status=shipped` (chọn một kiểu và dùng ở mọi nơi), dịch thành `status = ANY($2)` với một mảng bind.
- Khoảng: `?minTotal=100000&maxTotal=500000`, `?createdFrom=2025-01-01&createdTo=2025-02-01`. Nên quy ước khoảng thời gian là **nửa mở** `[from, to)`: `created_at >= from AND created_at < to`. Dùng `<= '2025-01-31'` sẽ chỉ lấy tới nửa đêm đầu ngày 31 và sót cả ngày cuối.
- Tìm kiếm văn bản: `?q=keyboard`. `LIKE '%keyboard%'` không dùng được B-tree index vì chuỗi không có tiền tố cố định; dữ liệu lớn nên dùng full-text search, xem [Full-text search](#/backend/middle/search-engine).

**Sắp xếp:** `?sort=-created_at,total` (dấu `-` nghĩa là giảm dần) là quy ước phổ biến.

**Vì sao sắp xếp dễ bị SQL injection hơn lọc?** Tham số bind (`$1`) chỉ thay được **giá trị**. Database phân tích cú pháp câu lệnh trước, rồi mới gắn giá trị vào, nên tên cột, tên bảng, `ASC`/`DESC` phải có sẵn trong chuỗi SQL lúc phân tích. Không thể viết `ORDER BY $1`: nếu chạy được, nó chỉ sắp theo một hằng số giống nhau cho mọi dòng, tức không sắp gì cả. Vì vậy rất nhiều người ghép thẳng `req.query.sort` vào SQL, và `?sort=created_at;DROP TABLE orders` trở thành một phần của câu lệnh.

Cách đúng là **whitelist**: ánh xạ tên từ client sang tên cột cố định trong code, chiều sắp xếp chỉ chọn giữa hai chuỗi hằng, từ chối mọi giá trị khác bằng 400. Chuỗi cuối cùng ghép vào SQL khi đó **chỉ gồm các hằng số do chính bạn viết**. Giá trị lọc thì luôn đi qua tham số bind.

Khi kết hợp sắp xếp tùy chọn với keyset, cursor phải chứa giá trị của **mọi** cột sắp xếp, và điều kiện keyset phải dựng tương ứng với chính các cột đó. Đó là lý do keyset với sắp xếp tùy chọn phức tạp hơn đáng kể; nhiều API chỉ cho phép một vài thứ tự cố định.
:::
:::en
## 10. Designing safe filter and sort parameters

**Filtering:** use clear query strings, consistent across endpoints:
- Equality: `?status=paid`
- Multiple values: `?status=paid,shipped` or `?status=paid&status=shipped` (pick one style and use it everywhere), translated to `status = ANY($2)` with a bound array.
- Ranges: `?minTotal=100000&maxTotal=500000`, `?createdFrom=2025-01-01&createdTo=2025-02-01`. Define time ranges as **half-open** `[from, to)`: `created_at >= from AND created_at < to`. Using `<= '2025-01-31'` only reaches midnight at the start of the 31st and misses the whole last day.
- Text search: `?q=keyboard`. `LIKE '%keyboard%'` can't use a B-tree index because the string has no fixed prefix; for large data use full-text search, see [Full-text search](#/backend/middle/search-engine).

**Sorting:** `?sort=-created_at,total` (a leading `-` meaning descending) is a common convention.

**Why is sorting more injection-prone than filtering?** Bind parameters (`$1`) can only stand in for **values**. The database parses the statement first and attaches values afterwards, so column names, table names and `ASC`/`DESC` must already be in the SQL string at parse time. You can't write `ORDER BY $1`: if it runs at all, it sorts by the same constant for every row, i.e. not at all. So many people concatenate `req.query.sort` straight into SQL, and `?sort=created_at;DROP TABLE orders` becomes part of the statement.

The correct approach is a **whitelist**: map client names to fixed column names in code, choose the direction between two constant strings, and reject everything else with a 400. The final string spliced into SQL then **consists only of constants you wrote yourself**. Filter values always go through bind parameters.

When you combine user-selectable sorting with keyset, the cursor must carry the values of **every** sort column, and the keyset condition must be built from exactly those columns. That's why keyset with custom sorting is noticeably more complex; many APIs only allow a few fixed orders.
:::

```ts
const SORTABLE = { created_at: 'created_at', total: 'total' } as const
type SortKey = keyof typeof SORTABLE

function buildOrderBy(sort = '-created_at'): string {
  const parts = sort.split(',').slice(0, 3).map((raw) => {
    const desc = raw.startsWith('-')
    const key = raw.replace(/^-/, '')
    if (!Object.hasOwn(SORTABLE, key)) throw new BadRequestError(`cannot sort by "${key}"`)
    const col = SORTABLE[key as SortKey]          // a constant from our own map
    return `${col} ${desc ? 'DESC' : 'ASC'}`      // direction is one of two constants
  })
  return [...parts, 'id DESC'].join(', ')         // always end with a unique tie-breaker
}

// buildOrderBy('-total')                     -> "total DESC, id DESC"
// buildOrderBy('created_at;DROP TABLE x')    -> throws 400, nothing reaches SQL
```

:::vi
Sơ đồ dưới đây tóm tắt đường đi của một request danh sách: mỗi bước chặn một loại lỗi trước khi nó tới database.
:::
:::en
The diagram below summarizes the path of a list request: each step blocks one class of error before it reaches the database.
:::

```mermaid
flowchart TD
    R["GET /orders?status=paid&sort=-created_at&cursor=..."] --> V{"Schema valid? limit within max?"}
    V -- "No" --> E1["400 Bad Request"]
    V -- "Yes" --> S{"Sort keys in whitelist?"}
    S -- "No" --> E1
    S -- "Yes" --> CU{"Cursor decodes and matches sort?"}
    CU -- "No" --> E1
    CU -- "Yes" --> B["Build SQL: constant columns, bound values, auth filter"]
    B --> Q["Query with LIMIT n + 1 on a matching index"]
    Q --> P["Trim to n, hasMore, encode nextCursor"]
    P --> OK["200 with data and pagination"]
```

:::vi
## 11. Định dạng response

Response nên gồm dữ liệu và metadata phân trang, nhất quán ở mọi endpoint để client viết một lần dùng mọi nơi. Hai kiểu phổ biến:
- **Trong body:** `{ "data": [...], "pagination": { "nextCursor": "...", "hasMore": true } }`. Với offset thì có thể kèm `page`, `limit`, `total`.
- **Trong header `Link`** (RFC 8288; API của GitHub dùng cách này): `Link: <https://api.example.com/orders?cursor=abc>; rel="next"`. Ưu điểm là body chỉ chứa dữ liệu; nhược điểm là client phải parse header.

Một chi tiết hay bị quên: **trả link hoặc cursor đầy đủ, client không tự dựng**. Nếu client tự tính `page + 1` hoặc tự ghép tham số, server sẽ không thể đổi chiến lược phân trang sau này.

Để hiểu cách giao diện tiêu thụ những API này (infinite scroll, giữ trạng thái lọc trên URL), xem [Phân trang end-to-end](#/fullstack/junior/pagination-e2e).
:::
:::en
## 11. Response format

The response should carry the data and pagination metadata, consistently across endpoints so a client writes it once and reuses it everywhere. Two common styles:
- **In the body:** `{ "data": [...], "pagination": { "nextCursor": "...", "hasMore": true } }`. With offsets you might add `page`, `limit`, `total`.
- **In the `Link` header** (RFC 8288; GitHub's API does this): `Link: <https://api.example.com/orders?cursor=abc>; rel="next"`. The upside is a body with only data; the downside is that clients must parse the header.

An often-forgotten detail: **return complete links or cursors; don't make clients build them**. If clients compute `page + 1` or assemble parameters themselves, the server can never change its pagination strategy later.

To see how a UI consumes these APIs (infinite scroll, keeping filter state in the URL), see [Pagination end to end](#/fullstack/junior/pagination-e2e).
:::

:::vi
## 12. Lỗi hay gặp

- **Không giới hạn `limit`**, hoặc không phân trang endpoint "vì dữ liệu ít", rồi dữ liệu lớn dần và một request kéo sập server.
- **`ORDER BY created_at` không có cột phá thế hòa**: thứ tự các dòng trùng giá trị không xác định, dòng nhảy giữa các trang.
- **Phân trang mà không có `ORDER BY`**: SQL không đảm bảo thứ tự, kết quả mỗi lần có thể khác.
- **Keyset chỉ so sánh một cột** (`created_at < :c`): sót các dòng cùng thời điểm với dòng cuối.
- **Tạo cursor từ `Date` của JavaScript** khi cột có độ chính xác micro giây: dòng bị lặp lại.
- **Ghép tên cột sắp xếp từ client vào SQL**, gây SQL injection.
- **`COUNT(*)` trên bảng lớn ở mỗi request** chỉ để hiện tổng số trang.
- **Dùng offset cho infinite scroll** trên dữ liệu thay đổi liên tục, gây trùng item.
- **Lọc và phân trang trong bộ nhớ ứng dụng** sau khi đã lấy hết dữ liệu: mất toàn bộ lợi ích của phân trang.
- **Mở sắp xếp theo mọi cột** mà không có index: một số tổ hợp quét cả bảng.
:::
:::en
## 12. Common mistakes

- **No `limit` cap**, or skipping pagination "because there's little data", until data grows and one request takes the server down.
- **`ORDER BY created_at` without a tie-breaker**: tied rows have an undefined order and hop between pages.
- **Paginating without `ORDER BY`**: SQL guarantees no order, so results may differ each time.
- **Keyset comparing only one column** (`created_at < :c`): rows sharing the last row's timestamp are skipped.
- **Building the cursor from a JavaScript `Date`** when the column has microsecond precision: rows repeat.
- **Concatenating client-supplied sort columns into SQL**, causing SQL injection.
- **`COUNT(*)` on a large table on every request** just to show the page count.
- **Using offsets for infinite scroll** over constantly changing data, producing duplicate items.
- **Filtering and paginating in application memory** after fetching everything: all the benefit of pagination is lost.
- **Allowing sorting on every column** without indexes: some combinations scan the whole table.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Offset pagination và cursor pagination khác nhau thế nào? Khi nào dùng loại nào? / Offset vs cursor pagination: differences and when to use each?</summary>

:::vi
Offset mô tả trang bằng vị trí: `LIMIT 20 OFFSET 40`. Dễ làm, nhảy tới trang bất kỳ được, nhưng database phải đọc rồi bỏ đi mọi dòng trước offset vì B-tree không biết entry thứ N nằm đâu, nên trang sâu chậm tuyến tính. Và vì vị trí thay đổi khi có dòng chèn hay xóa phía trước, các trang bị lệch, gây trùng hoặc sót. Cursor mô tả trang bằng giá trị của dòng cuối: `WHERE (created_at, id) < (...)`. Có index phù hợp thì database seek thẳng tới đó và đọc đúng 20 dòng, nhanh như nhau ở mọi trang và ổn định khi dữ liệu thay đổi, nhưng chỉ đi tới hoặc lùi, không nhảy trang. Tôi dùng offset cho bảng quản trị dữ liệu vừa phải cần số trang, và cursor cho feed, infinite scroll, API đồng bộ hoặc API công khai có dữ liệu lớn.
:::
:::en
Offset describes a page by position: `LIMIT 20 OFFSET 40`. It's easy and supports jumping to any page, but the database must read and discard every row before the offset because a B-tree doesn't know where entry N is, so deep pages get linearly slower. And because positions shift when rows are inserted or deleted ahead, pages drift, causing duplicates or gaps. Cursor describes a page by the last row's values: `WHERE (created_at, id) < (...)`. With a suitable index the database seeks straight there and reads exactly 20 rows, equally fast on every page and stable under changes, but it only moves forward or back, no page jumps. I use offsets for moderately sized admin tables that need page numbers, and cursors for feeds, infinite scroll, sync APIs or public APIs over large data.
:::

</details>

<details>
<summary>Q2. Vì sao OFFSET lớn lại chậm, kể cả khi có index? / Why is a large OFFSET slow, even with an index?</summary>

:::vi
Index B-tree là danh sách đã sắp xếp, cho phép seek tới một **giá trị** nhanh, nhưng không lưu số thứ tự của từng entry (lưu thì mỗi lần chèn phải đánh số lại mọi entry phía sau). Nên với `ORDER BY created_at LIMIT 20 OFFSET 100000`, database seek tới đầu đoạn rồi phải duyệt 100020 entry theo thứ tự, thường kèm việc đọc dòng tương ứng, bỏ đi 100000 entry đầu, chỉ trả 20. `EXPLAIN ANALYZE` sẽ cho thấy node scan trả về 100020 dòng. Cách khắc phục là keyset pagination. Nếu bắt buộc dùng offset, có kỹ thuật "deferred join": lấy danh sách `id` bằng offset trên một covering index nhỏ, rồi join lại bảng để lấy đủ cột cho đúng 20 dòng, giảm lượng dữ liệu phải đọc nhưng vẫn tuyến tính.
:::
:::en
A B-tree index is a sorted list that lets you seek to a **value** quickly, but it doesn't store each entry's position (if it did, every insert would renumber every later entry). So with `ORDER BY created_at LIMIT 20 OFFSET 100000`, the database seeks to the start of the range, then walks 100,020 entries in order, usually fetching their rows too, discards the first 100,000 and returns 20. `EXPLAIN ANALYZE` shows the scan node returning 100,020 rows. The fix is keyset pagination. If offsets are required, a "deferred join" helps: fetch the `id`s with the offset over a small covering index, then join back to the table for the full columns of just those 20 rows. That reduces how much data is read, but it's still linear.
:::

</details>

<details>
<summary>Q3. Người dùng báo infinite scroll thỉnh thoảng hiện trùng bài viết. Nguyên nhân và cách sửa? / Users report duplicate posts in infinite scroll. Cause and fix?</summary>

:::vi
Tôi sẽ kiểm tra ba nguyên nhân. Thứ nhất, dùng offset trên danh sách mới nhất trước: khi người dùng đang cuộn, bài mới được đăng ở đầu, mọi dòng bị đẩy xuống một vị trí, nên `OFFSET` của trang sau trỏ vào bài đã hiển thị. Thứ hai, sắp xếp không có cột phá thế hòa, các bài cùng `created_at` có thứ tự khác nhau giữa các query. Thứ ba, nếu đã dùng cursor theo thời gian, có thể cursor bị mất độ chính xác, ví dụ tạo từ `Date` JavaScript (mili giây) trong khi cột lưu micro giây, nên dòng cuối bị trả lại. Cách sửa: cursor pagination với `ORDER BY created_at DESC, id DESC`, điều kiện `(created_at, id) < cursor`, cursor giữ nguyên giá trị gốc từ database, và index khớp. Ở client có thể loại trùng theo `id` để phòng xa.
:::
:::en
I'd check three causes. First, offset pagination over a newest-first list: while the user scrolls, new posts appear at the top, every row shifts down one position, and the next page's `OFFSET` points at posts already shown. Second, sorting without a tie-breaker, so posts sharing a `created_at` come back in different orders across queries. Third, if a time-based cursor is already used, it may be losing precision, e.g. built from a JavaScript `Date` (milliseconds) while the column stores microseconds, so the last row comes back again. The fix: cursor pagination with `ORDER BY created_at DESC, id DESC`, the condition `(created_at, id) < cursor`, a cursor that carries the database's exact value, and a matching index. The client can also dedupe by `id` as a safety net.
:::

</details>

<details>
<summary>Q4. Cho phép client chọn cột sắp xếp thế nào cho an toàn? / How do you let clients choose the sort column safely?</summary>

:::vi
Tham số bind chỉ thay được giá trị, vì database phân tích cú pháp câu lệnh trước khi gắn giá trị, nên tên cột và `ASC/DESC` phải nằm sẵn trong chuỗi SQL. Do đó tuyệt đối không ghép chuỗi từ query string vào SQL, đó là SQL injection. Tôi dùng whitelist: một object ánh xạ tên cho phép như `created_at`, `total` sang tên cột thật, chiều sắp xếp chỉ chọn giữa hai chuỗi hằng, và trả 400 cho mọi giá trị khác. Như vậy chuỗi ghép vào SQL chỉ gồm hằng số do tôi viết. Tôi cũng giới hạn số cột sắp xếp, luôn thêm `id` làm cột phá thế hòa, và chỉ mở những cột có index phù hợp để tránh query chậm.
:::
:::en
Bind parameters can only stand in for values, because the database parses the statement before attaching values, so column names and `ASC/DESC` must already be in the SQL string. Therefore never concatenate them from the query string into SQL; that's SQL injection. I use a whitelist: an object mapping allowed names like `created_at` and `total` to real columns, a direction chosen between two constant strings, and a 400 for anything else. That way the string spliced into SQL contains only constants I wrote. I also cap the number of sort columns, always append `id` as a tie-breaker, and only expose columns with suitable indexes to avoid slow queries.
:::

</details>

<details>
<summary>Q5. Làm sao biết còn trang tiếp theo mà không dùng COUNT(*)? / How do you know there's a next page without COUNT(*)?</summary>

:::vi
Lấy dư một dòng: client yêu cầu 20 thì query `LIMIT 21`. Nhận được 21 dòng nghĩa là còn trang sau; trả về 20 dòng đầu và tạo `nextCursor` từ dòng thứ 20, không phải dòng thứ 21. Nhận 20 dòng trở xuống thì đây là trang cuối. Cách này chính xác cả khi trang cuối có đúng 20 dòng (so `rows.length === limit` sẽ báo sai), và chỉ tốn thêm một dòng, trong khi `COUNT(*)` phải duyệt mọi dòng khớp điều kiện.
:::
:::en
Fetch one extra row: if the client asks for 20, query `LIMIT 21`. Getting 21 rows means there's a next page; return the first 20 and build `nextCursor` from row 20, not row 21. Getting 20 or fewer means it's the last page. This is correct even when the last page has exactly 20 rows (checking `rows.length === limit` would get it wrong), and costs one extra row, whereas `COUNT(*)` walks every matching row.
:::

</details>

<details>
<summary>Q6. Bạn sẽ tạo index nào cho query này? / Which index would you create for this query?</summary>

```sql
SELECT id, total, created_at FROM orders
WHERE customer_id = $1 AND status = 'paid'
  AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT 21;
```

:::vi
`CREATE INDEX ON orders (customer_id, status, created_at DESC, id DESC)`. Hai cột lọc bằng đứng trước để thu hẹp về một đoạn liền nhau, sau đó là các cột sắp xếp đúng thứ tự và chiều của `ORDER BY`. Khi đó database seek tới điểm `(customer, 'paid', cursor)` rồi đọc tuần tự 21 entry, không cần bước sort và dừng sớm nhờ `LIMIT`. Nếu đặt `created_at` trước `customer_id`, index được sắp theo thời gian của mọi khách, database phải đọc qua đơn của người khác và lọc bỏ. Tôi sẽ xác nhận bằng `EXPLAIN ANALYZE`: mong đợi Index Scan, không có node Sort, số dòng thực tế khoảng 21.
:::
:::en
`CREATE INDEX ON orders (customer_id, status, created_at DESC, id DESC)`. The two equality filter columns go first to narrow to one contiguous range, followed by the sort columns in the same order and direction as `ORDER BY`. The database then seeks to `(customer, 'paid', cursor)` and reads 21 entries sequentially, with no sort step and an early stop thanks to `LIMIT`. If `created_at` came before `customer_id`, the index would be ordered by time across all customers, and the database would have to read through other people's orders and filter them out. I'd confirm with `EXPLAIN ANALYZE`: expect an Index Scan, no Sort node, and about 21 actual rows.
:::

</details>

:::vi
## 14. Tóm tắt

- Mọi endpoint danh sách đều phải phân trang và giới hạn `limit` tối đa ở server.
- B-tree cho phép **seek** tới một giá trị với chi phí gần như cố định, nhưng không biết "entry thứ N": OFFSET phải đọc rồi bỏ đi N dòng.
- Offset mô tả trang bằng vị trí, nên chậm ở trang sâu và trùng, sót khi dữ liệu thay đổi. Hợp với bảng admin cần số trang.
- Keyset mô tả trang bằng giá trị dòng cuối, `WHERE (sort_col, id) < cursor`: seek thẳng, nhanh và ổn định, nhưng chỉ đi tới hoặc lùi.
- Thứ tự sắp xếp phải duy nhất (thêm `id`), cursor phải giữ đúng độ chính xác của giá trị, index phải là "cột lọc bằng, rồi cột sắp xếp".
- Tên cột sắp xếp đi qua whitelist, giá trị lọc đi qua tham số bind; lấy dư một dòng thay vì `COUNT(*)`.
:::
:::en
## 14. Summary

- Every list endpoint must paginate and cap `limit` on the server.
- A B-tree can **seek** to a value at roughly constant cost but doesn't know "entry N": OFFSET must read and discard N rows.
- Offset describes a page by position, so it's slow on deep pages and duplicates or skips rows when data changes. Good for admin tables that need page numbers.
- Keyset describes a page by the last row's values, `WHERE (sort_col, id) < cursor`: a direct seek, fast and stable, but forward or backward only.
- The sort order must be unique (add `id`), the cursor must keep the value's full precision, and the index should be "equality filter columns, then sort columns".
- Sort column names go through a whitelist, filter values through bind parameters; fetch one extra row instead of `COUNT(*)`.
:::
