---
title_vi: Index trong cơ sở dữ liệu
title_en: Database indexing
summary_vi: Index có thể biến một query 5 giây thành vài mili-giây, nhưng đặt sai index thì vô dụng hoặc còn làm chậm việc ghi. Bài này mổ xẻ B+tree từ trang đĩa trở lên, cách tìm kiếm, chèn và tách trang từng bước, khác biệt giữa InnoDB (clustered) và PostgreSQL (heap), composite và covering index, cách planner quyết định có dùng index hay không, và cái giá phải trả khi ghi.
summary_en: An index can turn a 5-second query into a few milliseconds, but the wrong index is useless or even slows down writes. This article takes B+trees apart from the disk page up, walks through search, insert and page splits step by step, contrasts InnoDB (clustered) with PostgreSQL (heap), covers composite and covering indexes, how the planner decides whether to use an index, and what indexes cost on writes.
tags: database, sql, postgresql, mysql, performance, interview
---

:::vi
## 1. Vấn đề: tìm một dòng trong 10 triệu dòng

Không có index, để trả lời `WHERE email = 'an@mail.com'` database chỉ có một cách: đọc **từng dòng** của bảng và so sánh. Cách này gọi là **full table scan** (PostgreSQL gọi là **Seq Scan**). Với 10 triệu dòng, mỗi dòng khoảng 200 byte, bảng nặng khoảng 2GB. Dù chỉ có một dòng khớp, database vẫn phải đọc hết 2GB đó, vì nó không có cách nào biết dòng khớp nằm ở đâu, và cũng không biết sau dòng khớp đầu tiên còn dòng khớp nào nữa không.

**Index** là một cấu trúc dữ liệu riêng, tách khỏi bảng, lưu giá trị của một hoặc nhiều cột **theo thứ tự đã sắp xếp**, kèm theo "địa chỉ" của dòng tương ứng. Giống mục lục cuối sách: bạn tra từ khóa theo thứ tự chữ cái, thấy số trang, rồi lật thẳng tới trang đó thay vì đọc cả cuốn.

Để hiểu vì sao index nhanh, và vì sao đôi khi nó vô dụng, ta phải bắt đầu từ đơn vị mà database thực sự đọc và ghi: **trang (page)**.
:::
:::en
## 1. The problem: finding one row among 10 million

Without an index, the database has only one way to answer `WHERE email = 'an@mail.com'`: read **every row** of the table and compare. This is a **full table scan** (PostgreSQL calls it a **Seq Scan**). With 10 million rows of about 200 bytes each, the table is around 2GB. Even if only one row matches, the database still reads all 2GB, because it has no way of knowing where the matching row is, nor whether more matches follow the first one.

An **index** is a separate data structure, apart from the table, that stores the values of one or more columns **in sorted order**, together with the "address" of the matching row. It's like the index at the back of a book: you look the term up alphabetically, find the page number, and turn straight to it instead of reading the whole book.

To understand why indexes are fast, and why they're sometimes useless, we have to start from the unit the database actually reads and writes: the **page**.
:::

:::vi
## 2. Trang (page): vì sao đĩa quyết định thiết kế index

Database không đọc từng dòng riêng lẻ. Nó chia mọi file dữ liệu thành các khối kích thước cố định gọi là **page**: mặc định **8KB** trong PostgreSQL và **16KB** trong MySQL InnoDB. Mỗi lần cần một dòng, database nạp nguyên page chứa dòng đó vào bộ nhớ đệm (**buffer pool** trong InnoDB, **shared buffers** trong PostgreSQL). Nếu page đã có sẵn trong bộ nhớ thì gần như miễn phí; nếu chưa có thì phải đọc từ đĩa, chậm hơn nhiều bậc.

Vì vậy chi phí của một query được đo chủ yếu bằng **số page phải chạm vào**, đặc biệt là số page không có sẵn trong bộ nhớ. Mục tiêu của mọi cấu trúc index là: tìm được dòng cần thiết mà chạm vào càng ít page càng tốt.

Thử so sánh hai cấu trúc "đã sắp xếp" quen thuộc:

- **Cây nhị phân cân bằng**: mỗi node có 2 nhánh. 10 triệu key cần khoảng 24 tầng (vì 2^24 ≈ 16,7 triệu). Nếu mỗi node nằm ở một page khác nhau, một lần tìm là khoảng 24 lần đọc page.
- **B+tree**: mỗi node **chính là một page**, và một page chứa được hàng trăm key. Số nhánh mỗi node (gọi là **fanout**) lên tới hàng trăm, nên cây rất thấp.

Bảng dưới minh họa với giả định một node chứa khoảng 400 key (con số thực tế phụ thuộc kích thước key và overhead của từng database; key là `BIGINT` thì fanout cỡ vài trăm là hợp lý).
:::
:::en
## 2. Pages: why the disk shapes index design

Databases don't read individual rows. They split every data file into fixed-size blocks called **pages**: **8KB** by default in PostgreSQL and **16KB** in MySQL InnoDB. Whenever a row is needed, the database loads the whole page containing it into its memory cache (the **buffer pool** in InnoDB, **shared buffers** in PostgreSQL). If the page is already cached, it's nearly free; if not, it must be read from disk, which is orders of magnitude slower.

So the cost of a query is measured mostly by **how many pages it touches**, especially pages not already in memory. The goal of every index structure is to find the needed rows while touching as few pages as possible.

Compare two familiar "sorted" structures:

- **A balanced binary tree**: each node has 2 children. 10 million keys need about 24 levels (since 2^24 ≈ 16.7 million). If each node sits on a different page, one lookup is about 24 page reads.
- **A B+tree**: each node **is a page**, and one page holds hundreds of keys. The number of children per node (the **fanout**) is in the hundreds, so the tree is very shallow.

The table below illustrates this assuming one node holds about 400 keys (the real number depends on key size and each database's overhead; for a `BIGINT` key, a fanout of a few hundred is realistic).
:::

| Tầng / Levels | Số key tối đa (fanout 400) / Max keys (fanout 400) | Page phải đọc mỗi lần tìm / Pages read per lookup |
|---|---|---|
| 1 (root là lá / root is a leaf) | 400 | 1 |
| 2 | 160,000 | 2 |
| 3 | 64,000,000 | 3 |
| 4 | 25,600,000,000 | 4 |

:::vi
Ba đến bốn page cho hàng chục triệu, thậm chí hàng tỷ dòng. Hơn nữa, root và các node tầng trên được dùng bởi **mọi** lần tìm, nên chúng hầu như luôn nằm sẵn trong bộ nhớ. Trong thực tế, một lần tra index thường chỉ tốn một hoặc hai lần đọc đĩa thật sự (page lá, và page dữ liệu chứa dòng). Đó là lý do B+tree là index mặc định của PostgreSQL, MySQL InnoDB, SQL Server và Oracle.
:::
:::en
Three to four pages for tens of millions, even billions, of rows. Moreover, the root and upper-level nodes are used by **every** lookup, so they almost always stay in memory. In practice, an index lookup usually costs only one or two real disk reads (the leaf page, and the data page holding the row). That's why the B+tree is the default index in PostgreSQL, MySQL InnoDB, SQL Server and Oracle.
:::

:::vi
## 3. Cấu trúc B+tree và cách tìm kiếm từng bước

B+tree có hai loại node:

- **Node trong (internal node)**, gồm root: chỉ chứa **key phân cách (separator key)** và con trỏ xuống node con. Key phân cách chỉ để chỉ đường, không phải dữ liệu.
- **Node lá (leaf node)**: chứa **mọi** key của index, đã sắp xếp, mỗi key đi kèm "địa chỉ" của dòng (hoặc chính dòng, với clustered index, xem mục 5). Các lá được **nối với nhau thành danh sách** theo thứ tự key (trong PostgreSQL và InnoDB là liên kết hai chiều, nên đi được cả hai hướng).

Quy ước của node trong: nếu node có các key `[20, 50]` thì nhánh trái chứa key `< 20`, nhánh giữa chứa key từ `20` tới `< 50`, nhánh phải chứa key `>= 50`. Cây luôn **cân bằng**: mọi lá có cùng độ sâu, nên mọi lần tìm đều tốn số bước như nhau.

Sơ đồ dưới đây là một B+tree nhỏ trên cột `id`, đường đi tô đậm là hành trình tìm `id = 57`.
:::
:::en
## 3. B+tree structure and searching step by step

A B+tree has two kinds of nodes:

- **Internal nodes**, including the root: they hold only **separator keys** and pointers to child nodes. Separators only show the way; they aren't data.
- **Leaf nodes**: hold **every** key in the index, sorted, each with the "address" of its row (or the row itself, for a clustered index, see section 5). Leaves are **linked into a list** in key order (doubly linked in PostgreSQL and InnoDB, so they can be walked in both directions).

Internal node convention: if a node holds keys `[20, 50]`, the left branch contains keys `< 20`, the middle branch keys from `20` to `< 50`, and the right branch keys `>= 50`. The tree is always **balanced**: every leaf is at the same depth, so every lookup takes the same number of steps.

The diagram below shows a small B+tree on an `id` column; the highlighted path is the search for `id = 57`.
:::

```mermaid
flowchart TD
    R["Root page: 20 | 50"]
    I1["Internal: 8 | 14"]
    I2["Internal: 30 | 41"]
    I3["Internal: 57 | 72"]
    L1["Leaf: 1 3 5"]
    L2["Leaf: 50 52 55"]
    L3["Leaf: 57 61 66"]
    L4["Leaf: 72 80 91"]
    R -- "key < 20" --> I1
    R -- "20 to 49" --> I2
    R == "key >= 50" ==> I3
    I1 --> L1
    I3 -- "50 to 56" --> L2
    I3 == "57 to 71" ==> L3
    I3 -- "key >= 72" --> L4
    L2 -. "next leaf" .-> L3
    L3 -. "next leaf" .-> L4
```

:::vi
**Tìm `id = 57` (truy vấn điểm):**

1. Đọc page root. Trong page, các key đã sắp xếp nên database dùng **tìm kiếm nhị phân (binary search)** để xác định nhánh: `57 >= 50`, đi nhánh phải.
2. Đọc page node trong `[57, 72]`: `57 <= 57 < 72`, đi nhánh giữa.
3. Đọc page lá `[57, 61, 66]`, binary search thấy `57`, lấy địa chỉ dòng.
4. Đọc page dữ liệu tại địa chỉ đó để lấy các cột còn lại.

Tổng cộng 4 page. Bảng có 10 dòng hay 10 triệu dòng thì số bước chỉ tăng theo **logarit** của số dòng.

**Tìm `id BETWEEN 52 AND 70` (truy vấn khoảng):**

1. Đi từ root xuống như trên để tìm **điểm bắt đầu** `52`: tới lá `[50, 52, 55]`.
2. Đọc tuần tự sang phải trong lá: `52`, `55`.
3. Hết lá, đi theo **con trỏ sang lá kế tiếp** (không cần quay lại root): `57`, `61`, `66`.
4. Sang lá tiếp theo, gặp `72 > 70`: dừng.

Chính danh sách liên kết giữa các lá làm cho `BETWEEN`, `>`, `<`, `ORDER BY` và `LIKE 'abc%'` (tiền tố, thực chất là một khoảng) trở nên rẻ: chỉ cần **một lần đi xuống** rồi đọc tuần tự. Kết quả đọc ra đã đúng thứ tự, nên `ORDER BY id` không cần bước sắp xếp riêng. Ngược lại, `LIKE '%son'` không dùng được B+tree vì không có điểm bắt đầu: chuỗi kết thúc bằng "son" có thể bắt đầu bằng bất kỳ chữ cái nào.

Đây cũng là lý do index **hash** không thay được B+tree: hash tra `=` rất nhanh, nhưng các key được rải ngẫu nhiên, nên không có khái niệm "key kế tiếp", không làm được truy vấn khoảng hay sắp xếp.
:::
:::en
**Finding `id = 57` (a point lookup):**

1. Read the root page. Keys inside a page are sorted, so the database uses **binary search** to pick the branch: `57 >= 50`, go right.
2. Read the internal page `[57, 72]`: `57 <= 57 < 72`, take the middle branch.
3. Read the leaf page `[57, 61, 66]`, binary search finds `57`, take the row address.
4. Read the data page at that address to get the remaining columns.

Four pages in total. Whether the table has 10 rows or 10 million, the number of steps grows only with the **logarithm** of the row count.

**Finding `id BETWEEN 52 AND 70` (a range query):**

1. Descend from the root as above to find the **starting point** `52`: the leaf `[50, 52, 55]`.
2. Read rightwards inside the leaf: `52`, `55`.
3. At the end of the leaf, follow the **pointer to the next leaf** (no need to go back to the root): `57`, `61`, `66`.
4. Move to the next leaf, see `72 > 70`: stop.

The linked list between leaves is what makes `BETWEEN`, `>`, `<`, `ORDER BY` and `LIKE 'abc%'` (a prefix, which is really a range) cheap: **one descent**, then a sequential read. The output already comes out in order, so `ORDER BY id` needs no separate sort step. Conversely, `LIKE '%son'` can't use a B+tree because there's no starting point: a string ending in "son" could start with any letter.

That's also why a **hash** index can't replace a B+tree: hash lookups for `=` are very fast, but keys are scattered randomly, so there's no notion of "the next key", and no ranges or sorting.
:::

:::vi
## 4. Chèn dữ liệu và tách trang (page split)

Cây chỉ hữu ích nếu luôn sắp xếp và cân bằng sau mỗi lần ghi. Đây là điều xảy ra khi `INSERT` một key mới:

1. **Tìm lá đích**: đi từ root xuống giống hệt khi tìm kiếm, tới lá mà key mới phải nằm vào để giữ thứ tự.
2. **Nếu lá còn chỗ**: chèn key vào đúng vị trí trong lá. Xong. Đây là trường hợp phổ biến và rẻ.
3. **Nếu lá đã đầy**: **tách trang (page split)**. Cấp một page mới, chuyển khoảng nửa số key sang page mới, nối lại danh sách liên kết giữa các lá.
4. **Đẩy key phân cách lên cha**: key nhỏ nhất của page mới được chèn vào node cha, để node cha biết đường đi tới page mới.
5. **Nếu node cha cũng đầy**: tách node cha theo cách tương tự, và đẩy tiếp lên trên. Hiện tượng này có thể lan tới root.
6. **Nếu root bị tách**: tạo root mới có hai con. **Đây là cách duy nhất cây cao thêm**, và nó cao thêm đều ở mọi nhánh, nên cây luôn cân bằng.

Ví dụ cụ thể với lá chứa tối đa 4 key. Lá hiện tại `[10, 20, 30, 40]` đầy, node cha là `[10 | 50]`. Ta chèn `25`:
:::
:::en
## 4. Inserting and page splits

The tree is only useful if it stays sorted and balanced after every write. This is what happens on an `INSERT` of a new key:

1. **Find the target leaf**: descend from the root exactly as in a search, to the leaf where the new key belongs to keep the order.
2. **If the leaf has room**: insert the key at the right position in the leaf. Done. This is the common, cheap case.
3. **If the leaf is full**: **split the page**. Allocate a new page, move about half of the keys into it, and relink the leaf list.
4. **Push a separator up to the parent**: the smallest key of the new page is inserted into the parent, so the parent knows how to reach the new page.
5. **If the parent is full too**: split the parent the same way and push further up. This can propagate all the way to the root.
6. **If the root splits**: create a new root with two children. **This is the only way the tree grows taller**, and it grows taller on every branch at once, so it stays balanced.

A concrete example with leaves holding at most 4 keys. The current leaf `[10, 20, 30, 40]` is full and its parent is `[10 | 50]`. We insert `25`:
:::

| Bước / Step | Lá A / Leaf A | Lá B (mới / new) | Node cha / Parent | Ghi chú / Note |
|---|---|---|---|---|
| 0 | `10 20 30 40` | | `10 \| 50` | Lá đầy / Leaf is full |
| 1 | `10 20 30 40` + `25` | | `10 \| 50` | `25` thuộc lá A, không còn chỗ / `25` belongs in A, no room |
| 2 | `10 20` | `25 30 40` | `10 \| 50` | Tách: nửa sau sang page mới / Split: upper half moves to a new page |
| 3 | `10 20` | `25 30 40` | `10 \| 25 \| 50` | Đẩy separator `25` lên cha / Push separator `25` to parent |
| 4 | `10 20` → B | `25 30 40` → lá kế / next leaf | `10 \| 25 \| 50` | Nối lại danh sách lá / Relink the leaf list |

:::vi
Sơ đồ dưới đây tóm tắt luồng quyết định của một lần chèn, gồm cả trường hợp tách lan lên trên.
:::
:::en
The diagram below summarizes the decision flow of one insert, including a split that propagates upwards.
:::

```mermaid
flowchart TD
    A["INSERT key"] --> B["Descend from root to target leaf"]
    B --> C{"Leaf has free space?"}
    C -- "Yes" --> D["Insert key in sorted position, done"]
    C -- "No" --> E["Allocate new page, move upper half of keys"]
    E --> F["Relink leaf list"]
    F --> G["Insert separator key into parent"]
    G --> H{"Parent has free space?"}
    H -- "Yes" --> I["Done, tree height unchanged"]
    H -- "No" --> J{"Parent is root?"}
    J -- "No" --> K["Split parent, move up one level"]
    K --> G
    J -- "Yes" --> L["Split root, create new root, height + 1"]
```

:::vi
**Vì sao điều này quan trọng với việc chọn primary key?**

- **Key tăng dần** (`BIGINT` tự tăng, UUID v7, ULID): key mới luôn lớn nhất, nên luôn chèn vào **lá ngoài cùng bên phải**. Khi lá đó đầy, database chỉ cần mở một lá mới ở bên phải; cả PostgreSQL và InnoDB đều có tối ưu cho kiểu chèn này để các page cũ được lấp gần đầy. Các page đang được ghi luôn là một vài page "nóng" ở mép phải, nằm sẵn trong bộ nhớ.
- **Key ngẫu nhiên** (UUID v4): mỗi key mới rơi vào một lá bất kỳ. Hệ quả: (1) gần như mọi lá đều phải nằm trong bộ nhớ để chèn nhanh, nếu không thì mỗi insert là một lần đọc đĩa; (2) tách trang xảy ra ở khắp nơi, mỗi lần tách để lại hai page chỉ đầy khoảng một nửa, nên index phình to và kém hiệu quả bộ nhớ đệm.

Với InnoDB, ảnh hưởng nặng hơn: primary key là clustered index (mục 5), tức là **cả dòng dữ liệu** bị xếp theo key ngẫu nhiên. Đó là lý do lời khuyên phổ biến là primary key nên ngắn và tăng dần; nếu cần UUID (ví dụ sinh ID ở client hoặc ở nhiều service), dùng loại có thứ tự theo thời gian như **UUID v7** hoặc ULID.

**Khi xóa:** `DELETE` không làm cây co lại ngay. PostgreSQL chỉ đánh dấu dòng là "dead"; `VACUUM` sau đó mới dọn entry khỏi index và chỉ thu hồi page lá khi nó rỗng hẳn. InnoDB có thể gộp (merge) page khi độ đầy xuống dưới một ngưỡng. Bảng bị xóa, cập nhật nhiều sẽ có index **phình (bloat)**: nhiều page gần rỗng, phải đọc nhiều page hơn cần thiết. PostgreSQL có `REINDEX CONCURRENTLY` (từ bản 12) để xây lại index mà không khóa ghi.
:::
:::en
**Why does this matter when choosing a primary key?**

- **Increasing keys** (auto-increment `BIGINT`, UUID v7, ULID): every new key is the largest, so it always goes into the **rightmost leaf**. When that leaf fills up, the database just opens a new leaf on the right; both PostgreSQL and InnoDB optimize for this pattern so older pages end up nearly full. The pages being written are always a few "hot" pages on the right edge, which stay in memory.
- **Random keys** (UUID v4): each new key lands in an arbitrary leaf. Consequences: (1) almost every leaf has to be in memory for inserts to be fast, otherwise each insert costs a disk read; (2) splits happen everywhere, and each split leaves two pages only about half full, so the index bloats and uses the cache poorly.

In InnoDB the impact is worse: the primary key is the clustered index (section 5), so **the row data itself** is ordered by the random key. That's why the common advice is that primary keys should be short and increasing; if you need UUIDs (for example, IDs generated on the client or across many services), use a time-ordered kind such as **UUID v7** or ULID.

**On delete:** a `DELETE` doesn't shrink the tree immediately. PostgreSQL only marks the row "dead"; `VACUUM` later removes the index entries, and a leaf page is only reclaimed once it's completely empty. InnoDB can merge pages when their fill drops below a threshold. Tables with heavy deletes and updates develop **index bloat**: many nearly empty pages, so more pages must be read than necessary. PostgreSQL has `REINDEX CONCURRENTLY` (since version 12) to rebuild an index without blocking writes.
:::

:::vi
## 5. Lá index trỏ tới đâu: InnoDB clustered và PostgreSQL heap

"Địa chỉ của dòng" trong lá index là gì? Hai database phổ biến nhất trả lời khác nhau, và khác biệt này giải thích rất nhiều hành vi về hiệu năng.

**MySQL InnoDB: clustered index**

1. Bảng **chính là** một B+tree theo primary key (**clustered index**). Lá của cây này chứa **toàn bộ dòng**. Mỗi bảng chỉ có một clustered index (nếu không khai báo primary key, InnoDB dùng một unique index NOT NULL hoặc tự tạo một ID ẩn).
2. Mọi index khác là **secondary index**. Lá của secondary index chứa key của index **cộng với giá trị primary key** của dòng, không phải vị trí vật lý.
3. Tra theo secondary index vì vậy gồm **hai lần đi xuống cây**: đi xuống secondary index để lấy primary key, rồi đi xuống clustered index để lấy dòng.

Hệ quả: primary key to (ví dụ UUID dạng chuỗi 36 ký tự) làm **mọi** secondary index to theo, vì primary key bị chép vào từng entry. Bù lại, khi dòng di chuyển do tách trang, secondary index không cần sửa, vì nó trỏ bằng giá trị primary key chứ không bằng vị trí.

**PostgreSQL: heap**

1. Dữ liệu bảng nằm trong **heap**: các page chứa dòng không theo thứ tự nào. Dòng mới được đặt vào page nào còn chỗ.
2. **Mọi** index, kể cả primary key, đều là cấu trúc riêng. Lá chứa key cùng **TID** (tuple identifier): cặp (số page, vị trí trong page), tức là vị trí vật lý của dòng trong heap.
3. Tra index gồm **một lần đi xuống cây**, rồi đọc thẳng page heap tại TID.

Hệ quả: PostgreSQL dùng **MVCC** bằng cách tạo phiên bản dòng mới khi `UPDATE` (xem [Isolation level và locking](#/backend/middle/isolation-levels)). Phiên bản mới có TID mới, nên về nguyên tắc **mọi index** của bảng đều phải thêm entry mới, kể cả khi cột được index không đổi. PostgreSQL giảm chi phí này bằng **HOT update** (heap-only tuple): nếu `UPDATE` không đổi cột nào có index và page hiện tại còn chỗ, phiên bản mới được đặt cùng page và nối từ phiên bản cũ, không cần thêm entry vào index nào.

Sơ đồ so sánh đường đi của cùng một query `SELECT * FROM users WHERE email = ?` trên hai hệ thống.
:::
:::en
## 5. What index leaves point to: InnoDB clustered vs PostgreSQL heap

What is the "row address" in an index leaf? The two most popular databases answer differently, and the difference explains a lot of performance behaviour.

**MySQL InnoDB: clustered index**

1. The table **is** a B+tree on the primary key (the **clustered index**). Its leaves hold **the entire row**. A table has only one clustered index (without a declared primary key, InnoDB uses a NOT NULL unique index or generates a hidden ID).
2. Every other index is a **secondary index**. Its leaves hold the index key **plus the row's primary key value**, not a physical location.
3. A lookup via a secondary index therefore involves **two descents**: down the secondary index to get the primary key, then down the clustered index to get the row.

Consequence: a large primary key (say a 36-character string UUID) makes **every** secondary index larger too, because the primary key is copied into every entry. In exchange, when rows move due to page splits, secondary indexes need no changes, since they point by primary key value rather than by location.

**PostgreSQL: heap**

1. Table data lives in a **heap**: pages of rows in no particular order. A new row goes into any page with room.
2. **Every** index, including the primary key, is a separate structure. Leaves hold the key plus a **TID** (tuple identifier): a (page number, slot in page) pair, i.e. the row's physical location in the heap.
3. An index lookup is **one descent**, then a direct read of the heap page at the TID.

Consequence: PostgreSQL implements **MVCC** by writing a new row version on `UPDATE` (see [Isolation levels and locking](#/backend/middle/isolation-levels)). The new version has a new TID, so in principle **every index** on the table needs a new entry, even if the indexed columns didn't change. PostgreSQL reduces this cost with **HOT updates** (heap-only tuples): if an `UPDATE` changes no indexed column and the current page has room, the new version is placed on the same page and chained from the old one, with no new entry in any index.

The diagram compares the path of the same query `SELECT * FROM users WHERE email = ?` on both systems.
:::

```mermaid
sequenceDiagram
    participant Q as "Query executor"
    participant S as "Secondary index on email"
    participant C as "Clustered index on id (InnoDB)"
    participant H as "Heap pages (PostgreSQL)"
    Note over Q,C: MySQL InnoDB
    Q->>S: descend tree for email
    S-->>Q: leaf entry holds primary key id = 42
    Q->>C: descend clustered tree for id 42
    C-->>Q: leaf holds the full row
    Note over Q,H: PostgreSQL
    Q->>S: descend tree for email
    S-->>Q: leaf entry holds TID (page 7, slot 3)
    Q->>H: read heap page 7, slot 3
    H-->>Q: row version, then visibility check
```

:::vi
## 6. Composite index và quy tắc tiền tố bên trái

**Composite index** là index trên nhiều cột, ví dụ `(country, city, age)`. Key trong lá là bộ ba giá trị, sắp xếp theo kiểu từ điển: so `country` trước, nếu bằng nhau thì so `city`, nếu vẫn bằng thì so `age`. Nhìn vào thứ tự thật của các entry trong lá sẽ thấy ngay quy tắc:
:::
:::en
## 6. Composite indexes and the leftmost prefix rule

A **composite index** covers several columns, e.g. `(country, city, age)`. The leaf key is a tuple of three values, sorted lexicographically: compare `country` first, if equal compare `city`, if still equal compare `age`. Looking at the actual order of entries in the leaves makes the rule obvious:
:::

| # | country | city | age |
|---|---|---|---|
| 1 | JP | Osaka | 31 |
| 2 | VN | DaNang | 25 |
| 3 | VN | DaNang | 40 |
| 4 | VN | HCM | 22 |
| 5 | VN | HCM | 25 |
| 6 | VN | HCM | 25 |
| 7 | VN | HCM | 37 |
| 8 | VN | HaNoi | 25 |

:::vi
- `country = 'VN' AND city = 'HCM' AND age = 25`: các entry khớp (5, 6) nằm **liền nhau**. Database đi xuống cây tới entry đầu tiên `(VN, HCM, 25)` rồi đọc tuần tự tới khi hết khớp. Đây là **index seek** đầy đủ trên cả ba cột.
- `country = 'VN' AND city = 'HCM'`: entry 4 đến 7 liền nhau, seek trên hai cột đầu.
- `city = 'HCM'` (bỏ `country`): các entry `HCM` có thể nằm rải rác dưới mọi quốc gia. Không có một điểm bắt đầu duy nhất, nên **không seek được**. Đây là **quy tắc tiền tố bên trái (leftmost prefix rule)**.
- `country = 'VN' AND age = 25` (bỏ `city`): seek được theo `country` (entry 2 đến 8), nhưng `age = 25` nằm ở entry 2, 5, 6, 8, không liền nhau, vì trong `VN` dữ liệu sắp theo `city` trước. `age` chỉ được kiểm tra trên từng entry đã đọc.
- `country = 'VN' AND city > 'H' AND age = 25`: điều kiện khoảng trên `city` dừng phần seek tại `city`. Trong khoảng `city > 'H'` (entry 4 đến 8), `age` không còn sắp xếp liên tục, nên `age` chỉ là bộ lọc. Điểm tốt: bộ lọc này vẫn chạy **trên entry của index** (PostgreSQL ghi nó trong `Index Cond`, MySQL 5.6+ dùng **Index Condition Pushdown**), nên các dòng không khớp bị loại trước khi phải đọc bảng.

**Chọn thứ tự cột thế nào?**
1. Cột so sánh bằng (`=`) đặt trước, cột so sánh khoảng (`>`, `<`, `BETWEEN`) hoặc cột dùng để `ORDER BY` đặt sau. Lý do: sau cột khoảng, các cột còn lại không còn được sắp xếp liên tục.
2. Trong các cột `=`, ưu tiên cột xuất hiện trong nhiều query nhất, để một index phục vụ được nhiều query (index `(a, b)` phục vụ cả query chỉ lọc `a`).
3. Tính chọn lọc (**selectivity**, tỷ lệ dòng khớp càng nhỏ càng chọn lọc) cũng quan trọng, nhưng với các cột cùng so sánh `=`, thứ tự giữa chúng ít ảnh hưởng tới số entry phải đọc, vì kết quả cuối cùng vẫn là một khoảng liền nhau. Hai quy tắc trên quan trọng hơn.

**Ngoại lệ: skip scan.** Khi cột đầu có rất ít giá trị khác nhau, database có thể "nhảy" qua từng giá trị của cột đầu và seek trên cột sau, như thể chạy nhiều query nhỏ. MySQL 8.0 có **skip scan**; PostgreSQL bổ sung skip scan cho B-tree từ bản 18. Đây là tối ưu có điều kiện, đừng thiết kế index dựa vào nó.
:::
:::en
- `country = 'VN' AND city = 'HCM' AND age = 25`: the matching entries (5, 6) are **adjacent**. The database descends to the first `(VN, HCM, 25)` entry and reads forward until entries stop matching. That's a full **index seek** on all three columns.
- `country = 'VN' AND city = 'HCM'`: entries 4 to 7 are adjacent, a seek on the first two columns.
- `city = 'HCM'` (no `country`): `HCM` entries may be scattered under every country. There's no single starting point, so **it can't seek**. That's the **leftmost prefix rule**.
- `country = 'VN' AND age = 25` (no `city`): it can seek on `country` (entries 2 to 8), but `age = 25` sits in entries 2, 5, 6, 8, not adjacent, because within `VN` the data is sorted by `city` first. `age` is only checked on each entry read.
- `country = 'VN' AND city > 'H' AND age = 25`: the range on `city` ends the seek at `city`. Within `city > 'H'` (entries 4 to 8), `age` is no longer contiguous, so `age` is just a filter. The good news: that filter still runs **on index entries** (PostgreSQL shows it in `Index Cond`, MySQL 5.6+ uses **Index Condition Pushdown**), so non-matching rows are discarded before the table is read.

**How to order the columns?**
1. Equality (`=`) columns first, range columns (`>`, `<`, `BETWEEN`) or `ORDER BY` columns last. Reason: after a range column, the remaining columns are no longer contiguous.
2. Among equality columns, favor the one used by the most queries, so one index serves many queries (an index on `(a, b)` also serves queries filtering only on `a`).
3. **Selectivity** (the smaller the fraction of matching rows, the more selective) matters too, but among columns all compared with `=`, their order barely changes how many entries are read, because the final result is still one contiguous range. The two rules above come first.

**Exception: skip scan.** When the leading column has very few distinct values, the database can "hop" through each value of the leading column and seek on the next one, as if running several small queries. MySQL 8.0 has **skip scan**; PostgreSQL added B-tree skip scan in version 18. It's a conditional optimization; don't design indexes around it.
:::

```sql
CREATE INDEX idx_users_loc ON users (country, city, age);

-- ✅ Seek on all three columns
SELECT * FROM users WHERE country = 'VN' AND city = 'HCM' AND age = 25;

-- ✅ Seek on the (country, city) prefix
SELECT * FROM users WHERE country = 'VN' AND city = 'HCM';

-- ✅ Seek on (country), and rows come out sorted by city: no Sort node
SELECT * FROM users WHERE country = 'VN' ORDER BY city LIMIT 10;

-- ❌ Can't seek: skips the leading column
SELECT * FROM users WHERE city = 'HCM';

-- ⚠️ Seeks on country only; age is filtered entry by entry
SELECT * FROM users WHERE country = 'VN' AND age = 25;

-- ⚠️ The range on city ends the seek; age is filtered inside the index
SELECT * FROM users WHERE country = 'VN' AND city > 'H' AND age = 25;
```

:::vi
## 7. Covering index và index-only scan

Ở mục 5, mỗi lần tra index còn tốn thêm bước đọc bảng để lấy các cột còn lại. Nếu query trả về 1.000 dòng nằm rải rác, đó có thể là 1.000 lần đọc page bảng ngẫu nhiên, thường đắt hơn chính phần đi trong index. Nếu index chứa **tất cả các cột** mà query cần (trong `SELECT`, `WHERE`, `ORDER BY`), database có thể trả kết quả chỉ từ index. Đó là **covering index**.

- MySQL InnoDB: EXPLAIN hiện `Using index` trong cột Extra. Lưu ý mọi secondary index của InnoDB đã ngầm chứa primary key, nên query chỉ cần cột index và `id` cũng được cover.
- PostgreSQL: EXPLAIN hiện `Index Only Scan`. PostgreSQL và SQL Server có cú pháp `INCLUDE` để thêm cột vào lá mà không tham gia sắp xếp (cột INCLUDE không giúp seek, chỉ giúp không phải đọc bảng).

**Điểm tinh tế của PostgreSQL:** index của PostgreSQL không lưu thông tin MVCC, nên index không biết entry nào còn **visible** với transaction hiện tại. Để thực sự bỏ qua heap, PostgreSQL tra **visibility map**: một bitmap đánh dấu page heap nào có mọi dòng đều visible với mọi transaction. Quy trình cho từng entry:

1. Đọc entry trong lá index, lấy TID.
2. Tra visibility map cho page heap chứa TID đó.
3. Nếu page được đánh dấu "all-visible": trả giá trị trực tiếp từ index, không đọc heap.
4. Nếu không: phải đọc page heap để kiểm tra visibility, như một index scan thường.

`EXPLAIN ANALYZE` hiện dòng `Heap Fetches: N` cho biết bao nhiêu lần phải rơi vào bước 4. Visibility map được cập nhật bởi `VACUUM`, nên bảng ghi nhiều mà autovacuum chạy không kịp sẽ có Index Only Scan chậm gần bằng Index Scan.
:::
:::en
## 7. Covering indexes and index-only scans

In section 5, every index lookup still needed an extra read of the table to fetch the remaining columns. If a query returns 1,000 scattered rows, that can be 1,000 random table page reads, often more expensive than the index traversal itself. If the index contains **every column** the query needs (in `SELECT`, `WHERE`, `ORDER BY`), the database can answer from the index alone. That's a **covering index**.

- MySQL InnoDB: EXPLAIN shows `Using index` in the Extra column. Note that every InnoDB secondary index implicitly contains the primary key, so a query needing only the indexed columns plus `id` is covered too.
- PostgreSQL: EXPLAIN shows `Index Only Scan`. PostgreSQL and SQL Server have `INCLUDE` to add columns to the leaves without making them part of the sort order (INCLUDE columns don't help seeking; they only avoid table reads).

**A PostgreSQL subtlety:** PostgreSQL indexes store no MVCC information, so the index doesn't know which entries are **visible** to the current transaction. To truly skip the heap, PostgreSQL consults the **visibility map**: a bitmap marking which heap pages contain only rows visible to every transaction. The procedure per entry:

1. Read the entry in the index leaf and get its TID.
2. Look up the visibility map bit for the heap page holding that TID.
3. If the page is marked "all-visible": return the values straight from the index, no heap read.
4. If not: read the heap page to check visibility, like a regular index scan.

`EXPLAIN ANALYZE` shows `Heap Fetches: N`, the number of times step 4 was needed. The visibility map is maintained by `VACUUM`, so on a write-heavy table where autovacuum falls behind, an Index Only Scan can be nearly as slow as an Index Scan.
:::

```sql
-- Frequent query: list a user's orders with status and total, newest first
SELECT id, status, total FROM orders
WHERE user_id = 123
ORDER BY created_at DESC
LIMIT 20;

-- Covering index (PostgreSQL 11+ for INCLUDE):
-- seek on user_id, entries already sorted by created_at DESC,
-- id/status/total live in the leaves → no heap access (if pages are all-visible), no Sort
CREATE INDEX idx_orders_user_created
  ON orders (user_id, created_at DESC)
  INCLUDE (id, status, total);

-- MySQL equivalent: no INCLUDE, so add the columns to the key itself.
-- id is the primary key and is already stored in every secondary index.
CREATE INDEX idx_orders_user_created
  ON orders (user_id, created_at, status, total);
```

:::vi
## 8. Planner quyết định có dùng index hay không

Có index không có nghĩa query sẽ dùng nó. Database có một bộ phận gọi là **query planner** (hay optimizer), sinh ra nhiều kế hoạch khả thi, **ước tính chi phí** của từng kế hoạch, rồi chọn kế hoạch rẻ nhất. Chi tiết về join và đọc plan nằm ở bài [Tối ưu query và EXPLAIN](#/backend/middle/query-optimization); ở đây ta chỉ xem quyết định "dùng index hay quét bảng".

Quy trình của PostgreSQL (MySQL tương tự về ý tưởng):

1. **Ước tính số dòng khớp** từ **thống kê** (statistics) do `ANALYZE` thu thập: số giá trị khác nhau, danh sách giá trị phổ biến nhất kèm tần suất, histogram phân bố. Ví dụ thống kê nói `status = 'active'` chiếm 90% bảng, còn `status = 'banned'` chỉ chiếm 0,1%.
2. **Ước tính chi phí của từng cách đọc**:
   - **Seq Scan**: đọc mọi page một cách **tuần tự**, rất hiệu quả với đĩa và cơ chế đọc trước (read-ahead).
   - **Index Scan**: đi xuống cây, rồi với **mỗi** dòng khớp lại đọc page bảng tương ứng. Nếu các dòng nằm rải rác, mỗi dòng là một lần đọc **ngẫu nhiên**. Theo mặc định PostgreSQL coi đọc ngẫu nhiên đắt gấp 4 lần đọc tuần tự (`random_page_cost = 4`, `seq_page_cost = 1`; với SSD người ta thường hạ `random_page_cost` xuống).
   - **Bitmap Index Scan + Bitmap Heap Scan**: đọc index để gom các TID khớp thành một **bitmap theo page**, rồi đọc các page heap theo **thứ tự vật lý**, mỗi page đúng một lần. Đây là phương án ở giữa khi số dòng khớp không quá ít cũng không quá nhiều, và cũng là cách PostgreSQL kết hợp nhiều index cho `a = 1 OR b = 2` (BitmapOr).
3. **Chọn phương án rẻ nhất.** PostgreSQL còn dùng thống kê **correlation** (mức độ thứ tự vật lý của bảng khớp với thứ tự của cột): nếu bảng gần như đã sắp theo cột đó (ví dụ `created_at` của bảng chỉ insert), các dòng khớp nằm liền nhau, index scan rẻ hơn nhiều so với khi dữ liệu rải rác.

Hãy xem một ví dụ bằng số với bảng 10 triệu dòng nằm trên 250.000 page (mỗi page khoảng 40 dòng):
:::
:::en
## 8. How the planner decides whether to use an index

Having an index doesn't mean the query will use it. The database has a component called the **query planner** (or optimizer) that generates several feasible plans, **estimates the cost** of each, and picks the cheapest. Join algorithms and reading plans are covered in [Query optimization and EXPLAIN](#/backend/middle/query-optimization); here we only look at the "index or table scan" decision.

PostgreSQL's procedure (MySQL is similar in spirit):

1. **Estimate how many rows match** from **statistics** collected by `ANALYZE`: number of distinct values, a list of the most common values with their frequencies, and a histogram of the distribution. For example, the statistics say `status = 'active'` is 90% of the table while `status = 'banned'` is only 0.1%.
2. **Estimate the cost of each access method**:
   - **Seq Scan**: read every page **sequentially**, which is very efficient for disks and read-ahead.
   - **Index Scan**: descend the tree, then for **each** matching row read the corresponding table page. If rows are scattered, each one is a **random** read. By default PostgreSQL treats a random read as 4 times as expensive as a sequential one (`random_page_cost = 4`, `seq_page_cost = 1`; on SSDs people commonly lower `random_page_cost`).
   - **Bitmap Index Scan + Bitmap Heap Scan**: read the index to collect matching TIDs into a **per-page bitmap**, then read heap pages in **physical order**, each page exactly once. It's the middle ground when the number of matches is neither tiny nor huge, and also how PostgreSQL combines several indexes for `a = 1 OR b = 2` (BitmapOr).
3. **Pick the cheapest.** PostgreSQL also uses the **correlation** statistic (how closely the table's physical order matches the column's order): if the table is nearly sorted by that column (say `created_at` on an append-only table), matching rows sit together and an index scan is much cheaper than with scattered data.

Here is a worked example with numbers: a table of 10 million rows stored on 250,000 pages (about 40 rows per page):
:::

| Điều kiện / Condition | Dòng khớp / Matching rows | Seq Scan | Index Scan (dữ liệu rải rác / scattered) | Planner thường chọn / Planner usually picks |
|---|---|---|---|---|
| `id = 42` | 1 | 250,000 page tuần tự / sequential | ~4 page | Index Scan |
| `status = 'banned'` (0.1%) | 10,000 | 250,000 page tuần tự / sequential | tới 10,000 page ngẫu nhiên / up to 10,000 random | Index hoặc Bitmap / Index or Bitmap |
| `created_at > now() - 30 days` (10%) | 1,000,000 | 250,000 page tuần tự / sequential | tới 1,000,000 lần đọc ngẫu nhiên / up to 1,000,000 random | Bitmap, hoặc Seq Scan / Bitmap, or Seq Scan |
| `status = 'active'` (90%) | 9,000,000 | 250,000 page tuần tự / sequential | hầu như mọi page, đọc ngẫu nhiên / nearly every page, randomly | Seq Scan |

:::vi
Dòng cuối cho thấy một điều hay gây bất ngờ: khi điều kiện khớp phần lớn bảng, **quét cả bảng thực sự rẻ hơn**, vì đằng nào cũng phải đọc gần hết các page, và đọc tuần tự rẻ hơn đọc ngẫu nhiên. Planner không "bỏ quên" index; nó tính và thấy index đắt hơn. Ngưỡng chuyển đổi không cố định ở một con số phần trăm nào, nó phụ thuộc kích thước dòng, correlation và cấu hình chi phí.

Sơ đồ dưới tóm tắt luồng suy nghĩ này.
:::
:::en
The last row shows something that often surprises people: when the condition matches most of the table, **scanning the whole table really is cheaper**, because nearly every page must be read anyway, and sequential reads are cheaper than random ones. The planner hasn't "forgotten" the index; it did the math and found the index more expensive. The crossover isn't a fixed percentage; it depends on row size, correlation and cost settings.

The diagram below summarizes this line of reasoning.
:::

```mermaid
flowchart TD
    A["WHERE clause"] --> B["Estimate matching rows from statistics"]
    B --> C{"Usable index for this predicate?"}
    C -- "No" --> S["Seq Scan"]
    C -- "Yes" --> D{"Estimated fraction of rows"}
    D -- "Very few" --> E["Index Scan: descend tree, fetch each row"]
    D -- "Moderate" --> F["Bitmap Index Scan, then Bitmap Heap Scan in page order"]
    D -- "Large share" --> S
    E --> G{"All needed columns in index?"}
    G -- "Yes" --> H["Index Only Scan, check visibility map"]
    G -- "No" --> I["Fetch rows from table"]
```

:::vi
Ngoài trường hợp "khớp quá nhiều dòng", còn những nguyên nhân phổ biến khiến index không được dùng. Điểm chung của chúng: điều kiện trong query **không còn khớp với thứ tự mà index lưu**, nên không xác định được điểm bắt đầu trên cây.
:::
:::en
Besides "too many rows match", there are other common reasons an index goes unused. What they share: the query's condition **no longer matches the order the index stores**, so no starting point on the tree can be determined.
:::

| Nguyên nhân / Cause | Ví dụ / Example | Vì sao / Why | Cách sửa / Fix |
|---|---|---|---|
| Hàm trên cột / Function on the column | `WHERE LOWER(email) = '...'` | Index sắp theo `email`, không theo `LOWER(email)` / Index is sorted by `email`, not `LOWER(email)` | Expression index: `CREATE INDEX ON users (LOWER(email))` |
| Phép tính trên cột / Arithmetic on the column | `WHERE price * 1.1 > 100` | Như trên / Same as above | Chuyển phép tính sang vế kia / Move it: `price > 100 / 1.1` |
| Ép kiểu ngầm / Implicit cast | Cột `VARCHAR` so với số / `VARCHAR` column vs a number (MySQL) | Database phải ép kiểu từng giá trị cột / The DB must cast every column value | So sánh đúng kiểu / Compare with the right type: `'0909...'` |
| Wildcard ở đầu / Leading wildcard | `LIKE '%son'` | Không có điểm bắt đầu / No starting point | Full-text search, trigram index (`pg_trgm`) |
| `OR` giữa các cột / `OR` across columns | `WHERE a = 1 OR b = 2` | Một index không phủ cả hai nhánh / One index can't cover both branches | Index riêng từng cột (BitmapOr, index merge) hoặc `UNION` / Separate indexes or `UNION` |
| Thống kê cũ / Stale statistics | Sau khi import lớn / After a bulk load | Ước tính số dòng sai / Row estimates are wrong | `ANALYZE` (PostgreSQL), `ANALYZE TABLE` (MySQL) |

:::vi
## 9. Đọc EXPLAIN để kiểm chứng

Đừng đoán, hãy đo. `EXPLAIN` cho xem kế hoạch planner đã chọn kèm ước tính; `EXPLAIN ANALYZE` **chạy thật** query và in thêm thời gian, số dòng thực tế. (Cẩn thận: `EXPLAIN ANALYZE` một câu `UPDATE`/`DELETE` sẽ thực sự sửa dữ liệu. Hãy bọc trong `BEGIN` rồi `ROLLBACK`.) Thêm `BUFFERS` trong PostgreSQL để thấy số page đọc từ bộ nhớ đệm (`shared hit`) và từ đĩa (`read`), đúng thước đo chi phí đã nói ở mục 2.
:::
:::en
## 9. Reading EXPLAIN to verify

Don't guess, measure. `EXPLAIN` shows the plan the planner chose, with estimates; `EXPLAIN ANALYZE` **actually runs** the query and adds real timings and row counts. (Careful: `EXPLAIN ANALYZE` on an `UPDATE`/`DELETE` really modifies data. Wrap it in `BEGIN` and `ROLLBACK`.) In PostgreSQL, add `BUFFERS` to see how many pages came from cache (`shared hit`) and from disk (`read`), which is exactly the cost metric from section 2.
:::

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, status, total FROM orders
WHERE user_id = 123 ORDER BY created_at DESC LIMIT 20;

-- Before the index (illustrative output, numbers vary):
-- Limit (actual time=812.4..812.5 rows=20)
--   -> Sort (Sort Key: created_at DESC)
--        -> Seq Scan on orders (actual rows=480)
--             Filter: (user_id = 123)
--             Rows Removed by Filter: 4999520
--             Buffers: shared hit=1200 read=61300
--
-- After idx_orders_user_created:
-- Limit (actual time=0.03..0.09 rows=20)
--   -> Index Only Scan using idx_orders_user_created on orders
--        Index Cond: (user_id = 123)
--        Heap Fetches: 0
--        Buffers: shared hit=4
```

:::vi
Đọc plan từ trong ra ngoài (node thụt sâu nhất chạy trước). Những dấu hiệu cần chú ý:
- `Seq Scan` trên bảng lớn kèm `Rows Removed by Filter` khổng lồ: đọc rất nhiều rồi vứt đi, có thể đang thiếu index.
- Node `Sort` riêng cho `ORDER BY ... LIMIT`: index chưa phục vụ thứ tự sắp xếp, nên phải đọc hết các dòng khớp rồi mới sắp xếp, thay vì dừng sau 20 dòng.
- Ước tính `rows=` chênh lệch hàng chục, hàng trăm lần so với `actual rows`: thống kê cũ hoặc các cột tương quan với nhau, planner có thể chọn sai phương án.
- `Index Only Scan` nhưng `Heap Fetches` lớn: visibility map chưa được cập nhật, kiểm tra autovacuum.
- MySQL: cột `type` là `ALL` nghĩa là quét cả bảng; `key` cho biết index được chọn; `Extra` có `Using filesort` (phải sắp xếp riêng), `Using index` (covering), `Using index condition` (Index Condition Pushdown).
:::
:::en
Read the plan from the inside out (the most indented node runs first). Warning signs:
- `Seq Scan` on a large table with a huge `Rows Removed by Filter`: lots read and thrown away, an index may be missing.
- A separate `Sort` node for `ORDER BY ... LIMIT`: the index doesn't serve the sort order, so every matching row must be read and sorted instead of stopping after 20.
- Estimated `rows=` off by 10–100× from `actual rows`: stale statistics or correlated columns, so the planner may pick the wrong plan.
- `Index Only Scan` with large `Heap Fetches`: the visibility map is out of date, check autovacuum.
- MySQL: `type` = `ALL` means a full table scan; `key` shows the chosen index; `Extra` shows `Using filesort` (a separate sort), `Using index` (covering), `Using index condition` (Index Condition Pushdown).
:::

:::vi
## 10. Cái giá của index khi ghi

Index tăng tốc đọc bằng cách bắt việc ghi làm thêm. Xem một câu `INSERT` vào bảng `orders` có primary key cùng 3 secondary index thực sự làm gì:

1. Ghi dòng vào bảng (InnoDB: chèn vào clustered index; PostgreSQL: đặt vào một page heap).
2. Với **từng** secondary index: đi xuống cây, chèn entry vào lá, có thể tách trang (mục 4).
3. Mọi page bị sửa đều được ghi vào **WAL / redo log** trước để đảm bảo bền vững khi crash.

Vậy một dòng mới là ít nhất bốn lần sửa cây B+tree, mỗi lần chạm vài page và sinh log. `UPDATE` một cột có index phải xóa entry cũ và chèn entry mới; với PostgreSQL, như đã nói ở mục 5, một `UPDATE` không đủ điều kiện HOT phải thêm entry vào **mọi** index của bảng. Đây là hiện tượng **write amplification**: một thay đổi logic thành nhiều lần ghi vật lý.

Các chi phí khác:
- **Bộ nhớ**: index chỉ nhanh khi các page hay dùng nằm trong buffer pool. Nhiều index to tranh nhau bộ nhớ với chính dữ liệu.
- **Index thừa**: `(a)` là thừa khi đã có `(a, b)`, vì theo quy tắc tiền tố, `(a, b)` phục vụ được mọi query của `(a)` (trừ khi `(a)` là unique constraint).
- **Tạo index trên bảng đang chạy**: `CREATE INDEX` thường của PostgreSQL chặn ghi vào bảng trong suốt quá trình build. Dùng `CREATE INDEX CONCURRENTLY` (chậm hơn, không chạy được trong transaction, và nếu thất bại sẽ để lại index ở trạng thái `INVALID` cần xóa đi). MySQL 8 hỗ trợ online DDL (`ALGORITHM=INPLACE, LOCK=NONE`) cho việc thêm secondary index.

Định kỳ tìm index không ai dùng: PostgreSQL có `pg_stat_user_indexes` (cột `idx_scan = 0` sau một thời gian đủ dài), MySQL có `sys.schema_unused_indexes`. Trước khi xóa, kiểm tra index đó có đang thực thi một unique constraint, và nhớ rằng thống kê này tính riêng trên từng server (replica có thể dùng index mà primary không dùng).
:::
:::en
## 10. What indexes cost on writes

Indexes speed up reads by making writes do extra work. Here's what an `INSERT` into an `orders` table with a primary key and 3 secondary indexes actually does:

1. Write the row to the table (InnoDB: insert into the clustered index; PostgreSQL: place it in a heap page).
2. For **each** secondary index: descend the tree, insert the entry into a leaf, possibly split a page (section 4).
3. Every modified page is first recorded in the **WAL / redo log** for crash durability.

So one new row means at least four B+tree modifications, each touching a few pages and generating log. An `UPDATE` of an indexed column must remove the old entry and insert a new one; in PostgreSQL, as section 5 explained, an `UPDATE` that doesn't qualify for HOT must add an entry to **every** index on the table. This is **write amplification**: one logical change becomes many physical writes.

Other costs:
- **Memory**: indexes are only fast when their hot pages are in the buffer pool. Many large indexes compete for memory with the data itself.
- **Redundant indexes**: `(a)` is redundant next to `(a, b)`, because by the prefix rule `(a, b)` serves every query `(a)` would (unless `(a)` enforces a unique constraint).
- **Creating an index on a live table**: a plain PostgreSQL `CREATE INDEX` blocks writes to the table for the whole build. Use `CREATE INDEX CONCURRENTLY` (slower, can't run inside a transaction, and if it fails it leaves an `INVALID` index you must drop). MySQL 8 supports online DDL (`ALGORITHM=INPLACE, LOCK=NONE`) for adding secondary indexes.

Periodically look for unused indexes: PostgreSQL's `pg_stat_user_indexes` (`idx_scan = 0` over a long enough period), MySQL's `sys.schema_unused_indexes`. Before dropping one, check whether it enforces a unique constraint, and remember these statistics are per server (a replica may use an index the primary doesn't).
:::

:::vi
## 11. Các loại index khác

B+tree phù hợp với dữ liệu có thứ tự tuyến tính. Với dữ liệu khác, có các cấu trúc chuyên biệt:
:::
:::en
## 11. Other index types

B+trees suit data with a linear order. Other kinds of data have specialized structures:
:::

| Loại / Type | Cơ chế / Mechanism | Dùng cho / Use for |
|---|---|---|
| **Hash** | Băm key vào bucket / Hashes keys into buckets | Chỉ `=`; không khoảng, không sắp xếp / Equality only; no ranges or sorting |
| **GIN** (PostgreSQL) | Inverted index: mỗi phần tử trỏ tới danh sách dòng chứa nó / Inverted index: each element maps to the rows containing it | Full-text, mảng, JSONB, `pg_trgm` / Full-text, arrays, JSONB, `pg_trgm` |
| **GiST / SP-GiST** (PostgreSQL) | Cây tổng quát theo vùng bao / Generalized trees over bounding regions | Không gian (PostGIS), khoảng thời gian / Geospatial (PostGIS), ranges |
| **BRIN** (PostgreSQL) | Lưu min/max cho từng nhóm page / Stores min/max per block range | Bảng rất lớn có thứ tự tự nhiên (log theo thời gian) / Huge, naturally ordered tables (time-series logs) |
| **Full-text** (MySQL InnoDB) | Inverted index | Tìm kiếm văn bản / Text search |
| **Partial index** (PostgreSQL) | B+tree chỉ chứa dòng thỏa `WHERE` / A B+tree over rows matching a `WHERE` | `WHERE status = 'pending'` trên bảng phần lớn đã xong / On a table where most rows are done |

:::vi
## 12. Lỗi hay gặp

- **Đánh index cho từng cột riêng lẻ** rồi mong query lọc nhiều cột sẽ nhanh. Một composite index đúng thứ tự gần như luôn tốt hơn nhiều index đơn cột.
- **Composite index sai thứ tự**: đặt cột khoảng hoặc cột `ORDER BY` lên trước cột `=`, làm phần seek dừng sớm.
- **Bọc cột trong hàm** (`DATE(created_at) = '2026-01-01'`) thay vì viết điều kiện khoảng (`created_at >= '2026-01-01' AND created_at < '2026-01-02'`).
- **Dùng UUID v4 làm primary key trong InnoDB** cho bảng ghi nhiều, gây tách trang ngẫu nhiên và phình index.
- **Nghĩ rằng planner sai khi nó chọn Seq Scan**, rồi ép dùng index, trong khi thực ra điều kiện khớp phần lớn bảng.
- **Quên `ANALYZE` sau khi import lớn**, khiến ước tính số dòng lệch nghiêm trọng.
- **Tạo index trên production bằng lệnh thường** và khóa ghi cả bảng trong nhiều phút.
- **Không bao giờ dọn index**: index thừa, index không dùng vẫn làm chậm mọi lần ghi.
:::
:::en
## 12. Common mistakes

- **Indexing every column separately** and expecting multi-column filters to be fast. One composite index in the right order almost always beats several single-column indexes.
- **Wrong column order in a composite index**: putting a range or `ORDER BY` column before the `=` columns, so the seek stops early.
- **Wrapping columns in functions** (`DATE(created_at) = '2026-01-01'`) instead of writing a range (`created_at >= '2026-01-01' AND created_at < '2026-01-02'`).
- **Using UUID v4 as an InnoDB primary key** on a write-heavy table, causing random page splits and index bloat.
- **Assuming the planner is wrong when it picks a Seq Scan** and forcing an index, when the condition actually matches most of the table.
- **Forgetting `ANALYZE` after a bulk load**, leaving row estimates badly off.
- **Creating an index in production with the plain command** and blocking writes to the table for minutes.
- **Never cleaning up indexes**: redundant and unused indexes still slow down every write.
:::

:::vi
## 13. Câu hỏi phỏng vấn
:::
:::en
## 13. Interview questions
:::

<details>
<summary>Q1. Vì sao database dùng B+tree mà không dùng hash hay cây nhị phân? / Why B+trees rather than hash tables or binary trees?</summary>

:::vi
Chi phí của database chủ yếu là số page phải đọc. Cây nhị phân chỉ có 2 nhánh mỗi node nên rất sâu (khoảng 24 tầng cho 10 triệu key), mỗi tầng có thể là một lần đọc page. B+tree cho mỗi node là một page chứa hàng trăm key, fanout hàng trăm, nên chỉ 3 đến 4 tầng, và các tầng trên hầu như luôn nằm trong bộ nhớ. Hash table tra `=` nhanh nhưng các key bị rải ngẫu nhiên, không làm được truy vấn khoảng, `ORDER BY` hay tìm tiền tố, mà đó là nhu cầu rất phổ biến. Các lá của B+tree chứa mọi key theo thứ tự và được nối với nhau, nên quét khoảng chỉ cần một lần đi xuống rồi đọc tuần tự.
:::
:::en
Database cost is mostly the number of pages read. A binary tree has 2 branches per node, so it's deep (about 24 levels for 10 million keys), and each level may be a page read. In a B+tree each node is a page holding hundreds of keys, a fanout in the hundreds, so only 3 to 4 levels, and the upper levels nearly always stay in memory. Hash tables are fast for `=` but scatter keys randomly, so they can't do ranges, `ORDER BY` or prefix searches, which are very common needs. B+tree leaves hold all keys in order and are linked, so a range scan is one descent followed by a sequential read.
:::

</details>

<details>
<summary>Q2. Có index trên (a, b). Query WHERE b = 5 có dùng index không? / With an index on (a, b), does WHERE b = 5 use it?</summary>

:::vi
Thường là không seek được, vì vi phạm quy tắc tiền tố bên trái: entry sắp theo `a` trước, nên các entry có `b = 5` nằm rải rác dưới mọi giá trị của `a`, không có điểm bắt đầu duy nhất. Một số trường hợp đặc biệt: database có thể quét toàn bộ index (rẻ hơn quét bảng nếu index nhỏ hơn và cover được query), MySQL 8.0 có **skip scan** khi `a` có rất ít giá trị khác nhau, và PostgreSQL từ bản 18 cũng hỗ trợ skip scan cho B-tree. Câu trả lời tốt: "không seek được; nếu query này quan trọng thì tạo index bắt đầu bằng `b`, hoặc đổi thứ tự thành `(b, a)` nếu không query nào khác cần `a` đứng đầu".
:::
:::en
Usually it can't seek, because it breaks the leftmost prefix rule: entries are sorted by `a` first, so entries with `b = 5` are scattered under every value of `a`, with no single starting point. Special cases: the database may scan the whole index (cheaper than the table if the index is smaller and covers the query), MySQL 8.0 has **skip scan** when `a` has very few distinct values, and PostgreSQL 18+ also supports B-tree skip scan. A good answer: "it can't seek; if this query matters, add an index starting with `b`, or reorder to `(b, a)` if no other query needs `a` first".
:::

</details>

<details>
<summary>Q3. Vì sao không đánh index cho mọi cột? / Why not index every column?</summary>

:::vi
Mỗi index là một B+tree phải được cập nhật trong mọi `INSERT`, `DELETE` và mọi `UPDATE` chạm vào cột của nó, kèm theo log và có thể tách trang. Với PostgreSQL, một `UPDATE` không đủ điều kiện HOT còn phải thêm entry vào mọi index của bảng, và càng nhiều cột có index thì càng ít update đủ điều kiện HOT. Index còn tốn đĩa, tranh bộ nhớ đệm với dữ liệu, và làm planner có thêm phương án phải cân nhắc. Index đơn cột trên từng cột cũng thường kém hơn một composite index thiết kế cho query thật. Nên đánh index theo **các query thực tế** (query chậm và chạy nhiều), không phải theo từng cột.
:::
:::en
Every index is a B+tree that must be updated on every `INSERT`, `DELETE` and every `UPDATE` touching its columns, with log writes and possible page splits. In PostgreSQL, an `UPDATE` that doesn't qualify for HOT must add an entry to every index on the table, and the more columns are indexed, the fewer updates qualify for HOT. Indexes also take disk, compete with data for cache, and give the planner more options to weigh. Single-column indexes on every column are also usually worse than one composite index designed for the real query. Index for **actual queries** (slow and frequent ones), not for columns.
:::

</details>

<details>
<summary>Q4. Có index trên status nhưng query WHERE status = 'active' vẫn Seq Scan. Vì sao? / There's an index on status, yet WHERE status = 'active' does a Seq Scan. Why?</summary>

:::vi
Rất có thể vì `active` chiếm phần lớn bảng. Planner ước tính số dòng khớp từ thống kê; nếu khớp tới 90% bảng, index scan sẽ phải đọc gần như mọi page bảng theo thứ tự ngẫu nhiên, đắt hơn đọc tuần tự toàn bộ bảng một lần. Planner tính đúng, không phải bỏ quên index. Kiểm tra bằng `EXPLAIN ANALYZE`: nếu `actual rows` thật sự lớn thì đây là hành vi mong muốn. Nếu `actual rows` nhỏ mà ước tính lớn thì thống kê cũ, chạy `ANALYZE`. Nếu query thường lọc theo một giá trị hiếm (như `status = 'pending'`), một **partial index** `WHERE status = 'pending'` (PostgreSQL) vừa nhỏ vừa hiệu quả.
:::
:::en
Most likely because `active` is most of the table. The planner estimates matches from statistics; if 90% of rows match, an index scan would read nearly every table page in random order, which is more expensive than one sequential pass over the whole table. The planner is right, not forgetful. Check with `EXPLAIN ANALYZE`: if `actual rows` really is large, this is the desired behaviour. If `actual rows` is small but the estimate large, statistics are stale, so run `ANALYZE`. If queries usually filter on a rare value (like `status = 'pending'`), a **partial index** `WHERE status = 'pending'` (PostgreSQL) is small and effective.
:::

</details>

<details>
<summary>Q5. Một query đang chậm trên production. Bạn xử lý thế nào? / A query is slow in production. How do you approach it?</summary>

:::vi
1. Xác định query cụ thể: slow query log, `pg_stat_statements`, hoặc APM.
2. Chạy `EXPLAIN (ANALYZE, BUFFERS)` với tham số thực tế (trên bản sao nếu có thể).
3. Đọc plan: Seq Scan trên bảng lớn với `Rows Removed by Filter` khổng lồ? Node Sort riêng? Ước tính dòng lệch xa thực tế? Nested loop với số vòng lớn? Nhiều page đọc từ đĩa?
4. Sửa theo nguyên nhân: thêm hoặc điều chỉnh index (composite đúng thứ tự, covering, expression, partial), viết lại query (bỏ hàm trên cột, bỏ `SELECT *`, phân trang keyset thay vì `OFFSET` lớn), chạy `ANALYZE`.
5. Tạo index bằng `CREATE INDEX CONCURRENTLY` hoặc online DDL, đo lại bằng EXPLAIN, và theo dõi ảnh hưởng tới tốc độ ghi.
:::
:::en
1. Identify the exact query: slow query log, `pg_stat_statements`, or APM.
2. Run `EXPLAIN (ANALYZE, BUFFERS)` with real parameters (on a replica if possible).
3. Read the plan: Seq Scan on a big table with a huge `Rows Removed by Filter`? A separate Sort? Estimates far from actual rows? A nested loop with many iterations? Many pages read from disk?
4. Fix the cause: add or adjust an index (composite in the right order, covering, expression, partial), rewrite the query (no functions on columns, no `SELECT *`, keyset pagination instead of a large `OFFSET`), run `ANALYZE`.
5. Create indexes with `CREATE INDEX CONCURRENTLY` or online DDL, re-measure with EXPLAIN, and watch the impact on write speed.
:::

</details>

<details>
<summary>Q6. Vì sao UUID v4 làm primary key trong InnoDB lại chậm khi ghi nhiều? / Why is a UUID v4 primary key slow for write-heavy InnoDB tables?</summary>

:::vi
Trong InnoDB, primary key là clustered index: bản thân các dòng được lưu trong lá của B+tree theo thứ tự primary key. UUID v4 ngẫu nhiên nên mỗi dòng mới rơi vào một lá bất kỳ. Để chèn nhanh, gần như mọi lá phải nằm trong buffer pool; khi bảng lớn hơn bộ nhớ, nhiều insert phải đọc page từ đĩa. Lá đầy bị tách ở khắp nơi, mỗi lần tách để lại hai page đầy khoảng một nửa, nên bảng và index phình to. Thêm nữa, UUID 16 byte (hoặc 36 byte nếu lưu dạng chuỗi) bị chép vào mọi secondary index. Key tăng dần luôn chèn vào lá ngoài cùng bên phải, vài page "nóng" luôn nằm trong bộ nhớ. Giải pháp: `BIGINT` tự tăng, hoặc UUID có thứ tự thời gian như UUID v7/ULID lưu dạng `BINARY(16)`.
:::
:::en
In InnoDB the primary key is the clustered index: rows themselves are stored in the B+tree leaves in primary key order. UUID v4 is random, so each new row lands in an arbitrary leaf. For inserts to be fast, almost every leaf must be in the buffer pool; once the table outgrows memory, many inserts must read a page from disk. Full leaves split everywhere, each split leaving two roughly half-full pages, so the table and indexes bloat. On top of that, the 16-byte UUID (36 bytes if stored as a string) is copied into every secondary index. Increasing keys always go into the rightmost leaf, a few "hot" pages that stay in memory. The fix: an auto-increment `BIGINT`, or a time-ordered UUID such as UUID v7/ULID stored as `BINARY(16)`.
:::

</details>

:::vi
## 14. Tóm tắt

- Chi phí của database được đo bằng số page phải chạm vào. B+tree cho mỗi node là một page với fanout hàng trăm, nên chỉ 3 đến 4 tầng cho hàng chục triệu dòng.
- Tìm kiếm là một lần đi xuống cây với binary search trong từng page; truy vấn khoảng và `ORDER BY` rẻ nhờ các lá được nối theo thứ tự.
- Chèn vào lá đầy gây tách trang lan lên trên; cây chỉ cao thêm khi root bị tách. Key tăng dần thân thiện với B+tree, key ngẫu nhiên gây phình index.
- InnoDB lưu dòng trong clustered index và secondary index trỏ bằng primary key; PostgreSQL lưu dòng trong heap và mọi index trỏ bằng TID.
- Composite index tuân theo quy tắc tiền tố bên trái; cột `=` trước, cột khoảng hoặc `ORDER BY` sau. Covering index bỏ được bước đọc bảng (PostgreSQL còn cần visibility map).
- Planner chọn index hay Seq Scan dựa trên ước tính số dòng và chi phí đọc ngẫu nhiên so với tuần tự; luôn kiểm chứng bằng `EXPLAIN ANALYZE`.
- Mỗi index làm chậm mọi lần ghi: đánh index theo query thực tế và dọn index thừa.
:::
:::en
## 14. Summary

- Database cost is measured in pages touched. A B+tree makes each node a page with a fanout in the hundreds, so 3 to 4 levels cover tens of millions of rows.
- A search is one descent with binary search inside each page; range queries and `ORDER BY` are cheap because leaves are linked in order.
- Inserting into a full leaf causes a split that can propagate upwards; the tree only grows taller when the root splits. Increasing keys suit B+trees; random keys bloat indexes.
- InnoDB stores rows in the clustered index and secondary indexes point by primary key; PostgreSQL stores rows in a heap and every index points by TID.
- Composite indexes follow the leftmost prefix rule: `=` columns first, range or `ORDER BY` columns last. Covering indexes skip the table read (PostgreSQL also needs the visibility map).
- The planner picks an index or a Seq Scan from row estimates and the cost of random versus sequential reads; always verify with `EXPLAIN ANALYZE`.
- Every index slows every write: index for real queries and drop redundant ones.
:::
