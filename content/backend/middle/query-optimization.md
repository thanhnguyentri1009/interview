---
title_vi: Tối ưu query và EXPLAIN
title_en: Query optimization and EXPLAIN
summary_vi: "Index chỉ là một phần của câu chuyện. Bài này mổ xẻ hành trình của một câu SQL (parse, rewrite, plan, execute), cách planner tính cost và ước lượng số dòng từ thống kê, mô hình executor dạng cây iterator, ba thuật toán join chạy từng bước, cách đọc EXPLAIN ANALYZE, viết lại query, N+1, generic plan, và quy trình xử lý query chậm trên production."
summary_en: "Indexes are only part of the story. This takes apart the journey of a SQL statement (parse, rewrite, plan, execute), how the planner computes costs and estimates row counts from statistics, the iterator-tree executor, the three join algorithms step by step, reading EXPLAIN ANALYZE, query rewrites, N+1, generic plans, and a process for slow queries in production."
tags: database, sql, performance, postgresql, mysql, explain, interview
---

:::vi
## 1. Query chậm đến từ đâu?

Một query chậm thường do một trong năm nguyên nhân sau, và index chỉ giải quyết được một phần:

1. **Đọc quá nhiều dữ liệu:** thiếu index phù hợp, hoặc có index nhưng query viết theo cách không dùng được. Phần này được trình bày kỹ ở [Index trong cơ sở dữ liệu](#/backend/middle/database-indexing).
2. **Optimizer chọn plan tệ:** do **thống kê sai hoặc cũ**, ước lượng số dòng lệch, nên chọn sai kiểu join, sai thứ tự join, hoặc chọn seq scan khi lẽ ra nên dùng index (và ngược lại).
3. **Query viết kém hiệu quả:** lấy thừa cột, subquery chạy lặp lại, `OR` phức tạp, `DISTINCT` để che lỗi join nhân bản dòng.
4. **Quá nhiều query:** mỗi query nhanh nhưng ứng dụng gọi hàng trăm lần (N+1).
5. **Chờ đợi, không phải tính toán:** chờ khóa, chờ connection pool, I/O đĩa bão hòa. `EXPLAIN` không cho thấy những thứ này.

Muốn sửa nguyên nhân 2 và 3, bạn phải hiểu database **thực sự làm gì** với câu SQL: nó nghĩ ra những cách thực thi nào, chấm điểm từng cách ra sao, và vì sao đôi khi chấm sai. Bài này đi theo đúng thứ tự đó, chủ yếu với PostgreSQL (vì plan của nó minh bạch nhất), kèm ghi chú khác biệt ở MySQL/InnoDB.
:::
:::en
## 1. Where do slow queries come from?

A slow query usually has one of five causes, and indexes only solve some of them:

1. **Reading too much data:** a missing index, or an index the query can't use as written. That's covered in depth in [Database indexing](#/backend/middle/database-indexing).
2. **The optimizer picks a bad plan:** due to **wrong or stale statistics**, row estimates are off, so it picks the wrong join type or join order, or a seq scan where an index would win (and vice versa).
3. **Inefficiently written queries:** fetching unneeded columns, subqueries running repeatedly, complex `OR`s, `DISTINCT` hiding a join that multiplies rows.
4. **Too many queries:** each is fast but the app runs hundreds (N+1).
5. **Waiting, not computing:** lock waits, connection pool waits, saturated disk I/O. `EXPLAIN` shows none of these.

To fix causes 2 and 3 you need to understand what the database **actually does** with your SQL: which execution strategies it considers, how it scores each one, and why it sometimes scores them wrong. This article follows exactly that order, mostly with PostgreSQL (its plans are the most transparent), with notes on how MySQL/InnoDB differs.
:::

:::vi
## 2. Hành trình của một câu SQL

SQL là ngôn ngữ **khai báo**: bạn nói **muốn gì**, database tự quyết định **làm thế nào**. Khi server PostgreSQL nhận một câu query, nó đi qua bốn giai đoạn:

1. **Parse:** kiểm tra cú pháp, dựng **parse tree**. Ở bước này chưa biết bảng `orders` có tồn tại hay không.
2. **Analyze và rewrite:** tra system catalog để gắn tên bảng, cột, kiểu dữ liệu, hàm; kiểm tra quyền; mở rộng view thành query gốc của view (hệ thống rule). Kết quả là **query tree**. Đây là lúc lỗi "column does not exist" xuất hiện.
3. **Plan/optimize:** từ query tree, planner sinh ra nhiều **plan** có thể (đọc bảng bằng seq scan hay index scan, join theo thứ tự nào, bằng thuật toán gì), ước lượng **cost** cho từng plan, và giữ lại plan rẻ nhất. Đây là phần quyết định tốc độ, và là thứ `EXPLAIN` in ra.
4. **Execute:** executor chạy plan đã chọn, đọc trang dữ liệu qua **buffer cache** (shared buffers), trả dòng về cho client.

Ý quan trọng: planner **không chạy thử** các plan. Nó chỉ **dự đoán** cost dựa trên mô hình toán học và **thống kê** về dữ liệu. Nếu thống kê sai, dự đoán sai, và plan được chọn có thể chậm hơn plan tốt nhất hàng trăm lần. Sơ đồ dưới đây cho thấy thống kê đi vào đúng ở bước nào.

MySQL có cấu trúc tương tự (parser, optimizer, executor), nhưng phần lưu trữ tách riêng thành **storage engine** (InnoDB). Optimizer của MySQL hỏi InnoDB các con số ước lượng, ví dụ số dòng trong một khoảng index.
:::
:::en
## 2. The journey of a SQL statement

SQL is **declarative**: you say **what** you want and the database decides **how**. When a PostgreSQL server receives a query, it goes through four stages:

1. **Parse:** check the syntax and build a **parse tree**. At this point it doesn't even know whether the table `orders` exists.
2. **Analyze and rewrite:** look up the system catalogs to resolve table names, columns, types and functions; check permissions; expand views into their underlying queries (the rule system). The result is a **query tree**. This is where "column does not exist" errors come from.
3. **Plan/optimize:** from the query tree, the planner generates many possible **plans** (read a table with a seq scan or an index scan, join in which order, with which algorithm), estimates a **cost** for each, and keeps the cheapest. This stage decides the speed, and it's what `EXPLAIN` prints.
4. **Execute:** the executor runs the chosen plan, reading data pages through the **buffer cache** (shared buffers), and streams rows back to the client.

The key point: the planner **does not try** the plans. It only **predicts** their costs from a mathematical model and **statistics** about the data. If the statistics are wrong, the predictions are wrong, and the chosen plan can be hundreds of times slower than the best one. The diagram below shows exactly where statistics enter.

MySQL has a similar structure (parser, optimizer, executor), but storage is a separate **storage engine** (InnoDB). The MySQL optimizer asks InnoDB for estimates, such as how many rows fall in an index range.
:::

```mermaid
flowchart LR
    SQL["SQL text"] --> P["Parser: parse tree"]
    P --> A["Analyzer and rewriter: query tree"]
    CAT[("System catalog: tables, columns, types")] --> A
    A --> PL["Planner: enumerate plans, estimate cost"]
    ST[("Statistics: pg_class, pg_stats")] --> PL
    CFG["Cost settings: seq_page_cost, random_page_cost, work_mem"] --> PL
    PL --> PLAN["Cheapest plan tree"]
    PLAN --> EX["Executor"]
    BUF[("Shared buffers and disk")] --> EX
    EX --> OUT["Rows to client"]
```

:::vi
## 3. Cost model: planner chấm điểm một plan thế nào

Cost trong PostgreSQL là một **đơn vị tương đối**, không phải mili giây. Mốc là "đọc tuần tự một trang 8KB" = 1. Các tham số mặc định:

| Tham số | Mặc định | Ý nghĩa |
|---|---|---|
| `seq_page_cost` | 1.0 | đọc một trang theo thứ tự |
| `random_page_cost` | 4.0 | đọc một trang ở vị trí ngẫu nhiên |
| `cpu_tuple_cost` | 0.01 | xử lý một dòng |
| `cpu_index_tuple_cost` | 0.005 | xử lý một entry trong index |
| `cpu_operator_cost` | 0.0025 | đánh giá một toán tử, ví dụ một phép so sánh trong `WHERE` |

Vì sao đọc ngẫu nhiên đắt gấp 4? Mô hình này sinh ra từ thời ổ cứng quay: đọc tuần tự tận dụng được read-ahead, đọc ngẫu nhiên phải chờ đầu đọc di chuyển. Trên SSD, khoảng cách nhỏ hơn nhiều, nên nhiều hệ thống hạ `random_page_cost` xuống gần 1. Đây là một trong số ít tham số cost thường đáng chỉnh.

**Ví dụ tính tay.** Bảng `orders` có 1.000.000 dòng nằm trên 10.000 trang. Query: `SELECT * FROM orders WHERE customer_id = 42`.

- **Seq scan:** đọc mọi trang và kiểm tra mọi dòng. Cost ≈ 10.000 × 1.0 (trang) + 1.000.000 × 0.01 (dòng) + 1.000.000 × 0.0025 (phép so sánh) = 10.000 + 10.000 + 2.500 = **22.500**. Con số này gần như không đổi dù điều kiện khớp 1 dòng hay 900.000 dòng.
- **Index scan:** đi xuống B+tree (vài trang), rồi với mỗi dòng khớp phải nhảy tới trang heap chứa nó. Giả sử dữ liệu nằm rải rác, mỗi dòng khớp tốn khoảng một lần đọc ngẫu nhiên ≈ 4. Nếu khớp **100 dòng**: cost ≈ 400 + phần nhỏ cho index, tức khoảng **vài trăm**, rẻ hơn seq scan rất nhiều. Nếu khớp **200.000 dòng**: cost lên tới hàng trăm nghìn, **đắt hơn** seq scan.

Như vậy có một **điểm giao** về tỷ lệ dòng khớp: dưới điểm đó index thắng, trên điểm đó seq scan thắng. Đó là lý do có index mà planner vẫn chọn seq scan với điều kiện khớp nhiều dòng, và **planner đúng**. Thực tế PostgreSQL tính tinh hơn ví dụ trên: nó dùng **correlation** (thứ tự vật lý của dòng có khớp thứ tự của index không) để nội suy giữa trường hợp tốt nhất và xấu nhất, và có thêm **bitmap scan** làm phương án ở giữa: đọc index trước, gom danh sách trang cần đọc, sắp theo vị trí vật lý rồi đọc heap gần như tuần tự.

Điều cần nhớ: **mọi công thức cost đều nhân với số dòng ước tính**. Số trang thì planner biết khá chính xác (`relpages` trong `pg_class`). Thứ hay sai là **bao nhiêu dòng sẽ khớp điều kiện**, tức **selectivity**.
:::
:::en
## 3. The cost model: how the planner scores a plan

Cost in PostgreSQL is a **relative unit**, not milliseconds. The baseline is "read one 8KB page sequentially" = 1. The defaults:

| Setting | Default | Meaning |
|---|---|---|
| `seq_page_cost` | 1.0 | read one page in sequence |
| `random_page_cost` | 4.0 | read one page at a random location |
| `cpu_tuple_cost` | 0.01 | process one row |
| `cpu_index_tuple_cost` | 0.005 | process one index entry |
| `cpu_operator_cost` | 0.0025 | evaluate one operator, e.g. one comparison in `WHERE` |

Why is a random read 4× more expensive? The model dates from spinning disks: sequential reads benefit from read-ahead, random reads wait for the head to seek. On SSDs the gap is much smaller, so many systems lower `random_page_cost` toward 1. It's one of the few cost settings that is often worth tuning.

**A worked example.** Table `orders` has 1,000,000 rows on 10,000 pages. Query: `SELECT * FROM orders WHERE customer_id = 42`.

- **Seq scan:** read every page and check every row. Cost ≈ 10,000 × 1.0 (pages) + 1,000,000 × 0.01 (rows) + 1,000,000 × 0.0025 (comparisons) = 10,000 + 10,000 + 2,500 = **22,500**. This barely changes whether the condition matches 1 row or 900,000.
- **Index scan:** descend the B+tree (a few pages), then for each matching row jump to the heap page holding it. Assume the data is scattered, so each match costs roughly one random read ≈ 4. With **100 matches**: cost ≈ 400 plus a little for the index, i.e. **a few hundred**, far cheaper than the seq scan. With **200,000 matches**: the cost runs into hundreds of thousands, **more expensive** than the seq scan.

So there is a **crossover** in the fraction of matching rows: below it the index wins, above it the seq scan wins. That's why the planner picks a seq scan for a condition matching many rows even though an index exists, and **the planner is right**. Real PostgreSQL is more refined than this example: it uses **correlation** (whether the physical row order matches the index order) to interpolate between best and worst cases, and it has the **bitmap scan** as a middle option: read the index first, collect the list of pages to visit, sort them by physical position, then read the heap almost sequentially.

The thing to remember: **every cost formula is multiplied by an estimated row count**. The planner knows page counts fairly accurately (`relpages` in `pg_class`). What goes wrong is **how many rows will match the condition**, the **selectivity**.
:::

:::vi
## 4. Ước lượng số dòng từ thống kê

Lệnh `ANALYZE` (chạy tay hoặc do autovacuum chạy) lấy **mẫu ngẫu nhiên** các dòng của bảng, kích thước mẫu tỷ lệ với `default_statistics_target` (mặc định 100; PostgreSQL lấy khoảng 300 × target dòng). Từ mẫu đó, với mỗi cột, nó lưu vào `pg_stats`:

- `null_frac`: tỷ lệ NULL.
- `n_distinct`: số giá trị khác nhau (số âm nghĩa là tỷ lệ so với số dòng, ví dụ -1 là mọi giá trị đều khác nhau).
- `most_common_vals` và `most_common_freqs` (**MCV**): các giá trị phổ biến nhất và tần suất của chúng.
- `histogram_bounds`: các mốc chia phần giá trị **còn lại** (không nằm trong MCV) thành các bucket có **số dòng bằng nhau**.
- `correlation`: mức độ thứ tự vật lý khớp với thứ tự giá trị.

Planner dùng chúng như sau (đi qua ví dụ với bảng `orders` 1.000.000 dòng):

**Bước 1: điều kiện bằng trên giá trị phổ biến.** Cột `status` có MCV = `{done: 0.95, pending: 0.03, cancelled: 0.015}`, `n_distinct` = 5. `WHERE status = 'pending'` có trong MCV nên selectivity = 0.03, ước lượng **30.000 dòng**.

**Bước 2: điều kiện bằng trên giá trị hiếm.** `WHERE status = 'refunded'` không có trong MCV. Planner giả định phần còn lại chia đều: (1 − 0.995) / (5 − 3) = 0.0025, ước lượng **2.500 dòng**.

**Bước 3: điều kiện khoảng.** `created_at` có 100 bucket, mỗi bucket chứa 1% số dòng. Giá trị trong `WHERE created_at >= '2025-06-10'` rơi vào bucket thứ 98, ở vị trí 40% của bucket. Phần lớn hơn gồm 60% còn lại của bucket 98 cộng hai bucket 99 và 100: 0.006 + 0.02 = 0.026, ước lượng **26.000 dòng**. Planner nội suy tuyến tính trong bucket, vì nó không biết gì hơn về phân bố bên trong.

**Bước 4: kết hợp bằng AND.** `WHERE status = 'pending' AND created_at >= '2025-06-10'`: mặc định planner coi hai điều kiện **độc lập** và nhân: 0.03 × 0.026 = 0.00078, ước lượng **780 dòng**.

Bước 4 chính là chỗ hay sai nhất. Nếu đơn hàng `pending` tập trung gần như toàn bộ ở mấy ngày gần đây (rất hợp lý, vì đơn cũ đã xử lý xong), con số thật có thể là 25.000 thay vì 780: lệch hơn 30 lần. Với 780 dòng, planner có thể chọn nested loop; với 25.000 dòng, nested loop đó chạy 25.000 lần.

Các nguồn ước lượng sai phổ biến:
- **Thống kê cũ** sau khi import hay xóa lượng lớn dữ liệu. Autovacuum chỉ chạy `ANALYZE` khi số dòng thay đổi vượt một ngưỡng, nên có thể chưa kịp.
- **Cột tương quan** (như ví dụ trên, hoặc `city` với `country`). PostgreSQL (từ bản 10) có `CREATE STATISTICS` để lưu **extended statistics** về sự phụ thuộc giữa các cột.
- **Dữ liệu lệch** mà MCV không đủ dài để bắt được: tăng `SET STATISTICS` cho cột đó.
- **Biểu thức và hàm** trên cột (`lower(email) = ...`, `created_at::date = ...`): không có thống kê cho biểu thức, planner dùng hằng số mặc định. Tạo **expression index** cũng khiến `ANALYZE` thu thập thống kê cho biểu thức đó.
- **Tham số chưa biết giá trị** (generic plan, xem mục 10).

Ở MySQL/InnoDB, thống kê index được tính bằng cách lấy mẫu một số trang index ngẫu nhiên; với điều kiện khoảng trên index, optimizer có thể làm **index dive** (đi xuống B+tree thật để đếm ước lượng). Từ MySQL 8.0 có **histogram** cho cột không có index, tạo bằng `ANALYZE TABLE t UPDATE HISTOGRAM ON col`.
:::
:::en
## 4. Estimating row counts from statistics

The `ANALYZE` command (run by hand or by autovacuum) takes a **random sample** of the table's rows, sized in proportion to `default_statistics_target` (default 100; PostgreSQL samples about 300 × target rows). From that sample, for each column, it stores in `pg_stats`:

- `null_frac`: the fraction of NULLs.
- `n_distinct`: the number of distinct values (negative means a fraction of the row count, e.g. -1 means every value is distinct).
- `most_common_vals` and `most_common_freqs` (**MCV**): the most common values and their frequencies.
- `histogram_bounds`: boundaries splitting the **remaining** values (those not in the MCV list) into buckets holding **equal numbers of rows**.
- `correlation`: how closely physical order matches value order.

The planner uses them like this (walking through a 1,000,000-row `orders` table):

**Step 1: equality on a common value.** Column `status` has MCV = `{done: 0.95, pending: 0.03, cancelled: 0.015}`, `n_distinct` = 5. `WHERE status = 'pending'` is in the MCV list, so selectivity = 0.03, estimate **30,000 rows**.

**Step 2: equality on a rare value.** `WHERE status = 'refunded'` isn't in the MCV list. The planner assumes the remainder is spread evenly: (1 − 0.995) / (5 − 3) = 0.0025, estimate **2,500 rows**.

**Step 3: a range condition.** `created_at` has 100 buckets, each holding 1% of the rows. The value in `WHERE created_at >= '2025-06-10'` lands in bucket 98, 40% of the way through it. The larger side is the remaining 60% of bucket 98 plus buckets 99 and 100: 0.006 + 0.02 = 0.026, estimate **26,000 rows**. The planner interpolates linearly inside a bucket because it knows nothing more about the distribution there.

**Step 4: combining with AND.** `WHERE status = 'pending' AND created_at >= '2025-06-10'`: by default the planner treats the conditions as **independent** and multiplies: 0.03 × 0.026 = 0.00078, estimate **780 rows**.

Step 4 is where things go wrong most often. If `pending` orders are almost all from the last few days (very plausible, since old orders have been processed), the real number might be 25,000 instead of 780: off by more than 30×. For 780 rows the planner may choose a nested loop; with 25,000 rows that nested loop runs 25,000 times.

Common sources of misestimates:
- **Stale statistics** after bulk loads or deletes. Autovacuum only runs `ANALYZE` once the number of changed rows crosses a threshold, so it may not have caught up.
- **Correlated columns** (as above, or `city` with `country`). PostgreSQL (since version 10) has `CREATE STATISTICS` to store **extended statistics** about dependencies between columns.
- **Skewed data** whose MCV list is too short to capture it: raise `SET STATISTICS` for that column.
- **Expressions and functions** on columns (`lower(email) = ...`, `created_at::date = ...`): there are no statistics for the expression, so the planner uses default constants. Creating an **expression index** also makes `ANALYZE` gather statistics for that expression.
- **Parameters whose values are unknown** (generic plans, see section 10).

In MySQL/InnoDB, index statistics come from sampling a number of random index pages; for range conditions on an index, the optimizer can do **index dives** (actually descending the B+tree to estimate a count). Since MySQL 8.0 there are **histograms** for non-indexed columns, created with `ANALYZE TABLE t UPDATE HISTOGRAM ON col`.
:::

```sql
-- See what the planner knows about a column
SELECT null_frac, n_distinct, most_common_vals, most_common_freqs, correlation
FROM pg_stats
WHERE tablename = 'orders' AND attname = 'status';

-- Refresh statistics after a bulk load
ANALYZE orders;

-- More detail for a skewed column (then re-analyze)
ALTER TABLE orders ALTER COLUMN status SET STATISTICS 1000;
ANALYZE orders;

-- Tell the planner two columns are correlated (PostgreSQL 10+; 'mcv' kind since 12)
CREATE STATISTICS orders_status_created (dependencies, mcv) ON status, created_at FROM orders;
ANALYZE orders;
```

:::vi
## 5. Executor: plan là một cây iterator

Plan mà planner trả về là một **cây node**. Mỗi node là một toán tử: `Seq Scan`, `Index Scan`, `Hash Join`, `Sort`, `Limit`, `Aggregate`... Executor của PostgreSQL chạy theo **mô hình iterator** (còn gọi là Volcano model):

1. Node gốc được yêu cầu "cho tôi một dòng tiếp theo".
2. Để trả lời, nó lại hỏi các node con của nó một dòng tiếp theo, cứ thế đi xuống tới các node lá (thường là scan trên bảng).
3. Node lá đọc dữ liệu, trả một dòng lên cha; cha xử lý (lọc, join, tính toán) rồi trả lên tiếp.
4. Lặp lại cho tới khi node gốc báo hết dòng.

Hệ quả thực tế của mô hình "kéo" (pull) này:

- **Dòng chảy theo đường ống (pipeline)**: phần lớn node không cần đọc hết input mới trả được dòng đầu tiên. Vì vậy `LIMIT 10` có thể dừng sớm toàn bộ cây sau 10 dòng.
- **Một số node là "blocking"**: `Sort`, `Hash` (phía build của hash join), `HashAggregate` phải đọc **hết** input trước khi trả dòng đầu tiên. Đây là ý nghĩa của hai số trong `cost=startup..total`: startup cost là chi phí trước khi có dòng đầu tiên. Một `Sort` có startup cost gần bằng total cost.
- **Planner chọn plan khác nhau khi có `LIMIT`**: với `ORDER BY created_at LIMIT 10`, một index scan trên `created_at` (startup rẻ, trả dòng đã đúng thứ tự) có thể thắng seq scan + sort dù tổng cost của index scan trên cả bảng cao hơn, vì chỉ cần 10 dòng đầu.

Sơ đồ dưới là cây plan của ví dụ ở mục 6: đọc từ lá lên gốc.
:::
:::en
## 5. The executor: a plan is a tree of iterators

The plan the planner returns is a **tree of nodes**. Each node is an operator: `Seq Scan`, `Index Scan`, `Hash Join`, `Sort`, `Limit`, `Aggregate`... PostgreSQL's executor follows the **iterator model** (also called the Volcano model):

1. The root node is asked "give me the next row".
2. To answer, it asks its children for their next row, and so on down to the leaf nodes (usually scans over tables).
3. A leaf reads data and returns a row to its parent; the parent processes it (filter, join, compute) and passes it up.
4. Repeat until the root reports no more rows.

Practical consequences of this "pull" model:

- **Rows flow in a pipeline**: most nodes don't need to consume all their input before returning the first row. That's why `LIMIT 10` can stop the whole tree after 10 rows.
- **Some nodes are "blocking"**: `Sort`, `Hash` (the build side of a hash join) and `HashAggregate` must read **all** of their input before returning the first row. That's what the two numbers in `cost=startup..total` mean: startup cost is the cost before the first row is available. A `Sort` has a startup cost close to its total cost.
- **The planner picks different plans when there's a `LIMIT`**: for `ORDER BY created_at LIMIT 10`, an index scan on `created_at` (cheap startup, rows already in order) can beat seq scan + sort even if a full index scan would cost more in total, because only the first 10 rows are needed.

The diagram below is the plan tree of the example in section 6: read it from the leaves up to the root.
:::

```mermaid
flowchart BT
    S1["Seq Scan on customers, Filter city = Da Nang, est 3 rows, actual 9640"] --> NL["Nested Loop, est 12 rows, actual 48210"]
    S2["Index Scan on orders using idx_orders_customer_created, loops 9640"] --> NL
    NL --> R["Result to client"]
```

:::vi
## 6. Đọc EXPLAIN ANALYZE cho đúng

`EXPLAIN` cho plan và chi phí **ước tính**. `EXPLAIN ANALYZE` **chạy thật** query và cho thêm số liệu **thực tế**. Ở PostgreSQL nên dùng `EXPLAIN (ANALYZE, BUFFERS)` để thấy thêm số trang đọc từ cache (`shared hit`) và từ đĩa (`read`). MySQL từ 8.0.18 có `EXPLAIN ANALYZE` (định dạng cây); `EXPLAIN FORMAT=TREE` cho plan dạng cây mà không chạy query.

Cách đọc plan PostgreSQL:
- Plan là **cây**; đọc **từ trong ra ngoài, từ dưới lên**: node thụt vào sâu nhất là lá, đẩy dòng lên node cha.
- `cost=0.43..8.45`: startup cost..total cost ước tính (đơn vị tương đối).
- `rows=`: số dòng **ước tính** node trả ra; `actual time=a..b rows=`: thời gian (ms) tới dòng đầu..tới dòng cuối, và số dòng **thực tế**.
- `loops=N`: node chạy N lần (thường là phía trong của nested loop). **`actual time` và `rows` là trung bình mỗi lần**, nên tổng phải nhân với `loops`. Bỏ qua chi tiết này là lỗi đọc plan phổ biến nhất.
- `Rows Removed by Filter`: dòng đọc lên rồi bị loại, dấu hiệu đọc thừa.
- `Buffers: shared hit=... read=...`: `read` lớn nghĩa là phải đọc đĩa; chạy lần hai nhanh hơn hẳn thường chỉ do dữ liệu đã vào cache.
- `Sort Method: external merge Disk: ...kB`: sort không vừa `work_mem`, phải ghi ra đĩa. `quicksort Memory: ...kB` là sort trong bộ nhớ.
- `Batches: 8` ở node `Hash`: hash table không vừa `work_mem`, bị chia thành nhiều đợt ghi đĩa.
- `Heap Fetches: N` ở `Index Only Scan`: số lần vẫn phải vào heap vì visibility map chưa đánh dấu trang là "all-visible". Số lớn thường nghĩa là bảng cần `VACUUM`.

**Quy trình đọc**: tìm node có thời gian thực tế (đã nhân loops) lớn nhất, rồi so **rows ước tính với rows thực tế** ở node đó và các node con. Chỗ đầu tiên (từ dưới lên) mà hai con số lệch nhau hàng chục lần trở lên thường là gốc rễ, vì mọi quyết định phía trên đều xây trên con số sai đó.
:::
:::en
## 6. Reading EXPLAIN ANALYZE properly

`EXPLAIN` gives the plan and **estimated** costs. `EXPLAIN ANALYZE` **actually runs** the query and adds **real** numbers. In PostgreSQL, prefer `EXPLAIN (ANALYZE, BUFFERS)` to also see pages read from cache (`shared hit`) and from disk (`read`). MySQL 8.0.18+ has `EXPLAIN ANALYZE` (tree format); `EXPLAIN FORMAT=TREE` shows the tree plan without running the query.

How to read a PostgreSQL plan:
- A plan is a **tree**; read it **inside out, bottom up**: the most deeply indented nodes are leaves that feed rows to their parents.
- `cost=0.43..8.45`: estimated startup cost..total cost (relative units).
- `rows=`: **estimated** rows the node returns; `actual time=a..b rows=`: time (ms) to the first row..to the last row, and the **actual** row count.
- `loops=N`: the node ran N times (typically the inner side of a nested loop). **`actual time` and `rows` are per-loop averages**, so totals must be multiplied by `loops`. Missing this is the most common plan-reading mistake.
- `Rows Removed by Filter`: rows read and then discarded, a sign of wasted reads.
- `Buffers: shared hit=... read=...`: a large `read` means disk reads; a much faster second run usually just means the data is now cached.
- `Sort Method: external merge Disk: ...kB`: the sort didn't fit in `work_mem` and spilled to disk. `quicksort Memory: ...kB` is an in-memory sort.
- `Batches: 8` on a `Hash` node: the hash table didn't fit in `work_mem` and was split into several batches spilled to disk.
- `Heap Fetches: N` on an `Index Only Scan`: how often it still had to visit the heap because the visibility map didn't mark the page "all-visible". A large number usually means the table needs a `VACUUM`.

**Reading procedure**: find the node with the largest actual time (multiplied by loops), then compare **estimated vs actual rows** at that node and its children. The first place (from the bottom up) where the two differ by tens of times or more is usually the root cause, because every decision above it is built on that wrong number.
:::

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT c.name, o.id, o.total
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE c.city = 'Da Nang' AND o.created_at >= now() - interval '30 days';

-- Nested Loop  (cost=0.85..2410.12 rows=12 width=40) (actual time=0.05..385.20 rows=48210 loops=1)
--   Buffers: shared hit=1520 read=40210
--   ->  Seq Scan on customers c  (rows=3) (actual rows=9640 loops=1)
--         Filter: (city = 'Da Nang')
--         Rows Removed by Filter: 190360
--   ->  Index Scan using idx_orders_customer_created on orders o  (rows=4) (actual rows=5 loops=9640)
--         Index Cond: ((customer_id = c.id) AND (created_at >= ...))
-- Execution Time: 391.6 ms
```

:::vi
Đọc plan trên theo quy trình:

1. Lá đầu tiên: `Seq Scan on customers` ước tính **3** dòng, thực tế **9640** (lệch hơn 3000 lần). Đây là chỗ sai đầu tiên tính từ dưới lên.
2. Vì tin chỉ có 3 khách, planner chọn nested loop: "3 lần tra index trên `orders` thì rẻ".
3. Thực tế lá thứ hai chạy `loops=9640` lần, mỗi lần trả trung bình 5 dòng: 9640 × 5 = 48.200 dòng, khớp với 48210 ở node gốc. Mỗi lần tra là vài lần đọc trang ngẫu nhiên, cộng lại thành 40210 trang đọc từ đĩa.
4. Hướng xử lý: chạy `ANALYZE customers` để cập nhật thống kê; kiểm tra xem `city` có bị lệch (Đà Nẵng có thể vừa được thêm hàng loạt khách sau lần analyze cuối); thêm index `customers(city)` nếu điều kiện này phổ biến. Với ước lượng đúng (khoảng 9640 khách), planner có thể chuyển sang hash join: dựng hash table từ 9640 khách rồi quét phần `orders` 30 ngày gần đây một lần.
:::
:::en
Reading this plan with the procedure:

1. First leaf: `Seq Scan on customers` estimated **3** rows, actual **9640** (off by over 3000×). This is the first wrong number from the bottom up.
2. Believing there were only 3 customers, the planner chose a nested loop: "3 index lookups on `orders` is cheap".
3. In reality the second leaf ran `loops=9640` times, returning 5 rows on average each time: 9640 × 5 = 48,200 rows, matching the 48210 at the root. Each lookup costs a few random page reads, adding up to 40210 pages read from disk.
4. Next steps: run `ANALYZE customers` to refresh statistics; check whether `city` is skewed (a batch of Da Nang customers may have been added since the last analyze); add an index on `customers(city)` if this filter is common. With a correct estimate (about 9640 customers), the planner may switch to a hash join: build a hash table from the 9640 customers, then scan the last 30 days of `orders` once.
:::

:::vi
## 7. Ba thuật toán join, chạy từng bước

Ví dụ nhỏ dùng chung: `customers` có 3 dòng (id 1, 2, 3); `orders` có 5 dòng với `customer_id` lần lượt là 2, 1, 2, 3, 2. Query: `customers JOIN orders ON orders.customer_id = customers.id`.

**Nested Loop Join**
1. Lấy một dòng từ phía ngoài (outer), ví dụ customer 1.
2. Tìm mọi dòng khớp ở phía trong (inner). Có index trên `orders(customer_id)` thì đây là một lần đi xuống B+tree; không có index thì phải quét hết `orders`.
3. Trả các cặp khớp, quay lại bước 1 với dòng outer tiếp theo.

Chi phí ≈ cost(outer) + số dòng outer × cost(một lần tra inner). Với 3 dòng outer và index, đó là 3 lần tra: rất rẻ, và trả dòng đầu tiên ngay (startup gần 0), nên hợp với `LIMIT`. Với 100.000 dòng outer và không có index, đó là 100.000 lần quét bảng: thảm họa. Nested loop là thuật toán **duy nhất** làm được với mọi điều kiện join (kể cả `<`, `LIKE`, hàm bất kỳ).

**Hash Join** (chỉ cho điều kiện bằng)
1. **Build:** đọc hết phía nhỏ hơn (theo ước tính), ở đây là `customers`, đưa vào hash table theo khóa join: `{1: An, 2: Bình, 3: Chi}`.
2. **Probe:** quét phía lớn (`orders`) đúng một lần; với mỗi dòng, băm `customer_id` và tra hash table.

| Dòng orders đang probe | Tra hash table | Kết quả trả ra |
|---|---|---|
| customer_id = 2 | tìm thấy Bình | (Bình, order 1) |
| customer_id = 1 | tìm thấy An | (An, order 2) |
| customer_id = 2 | tìm thấy Bình | (Bình, order 3) |
| customer_id = 3 | tìm thấy Chi | (Chi, order 4) |
| customer_id = 2 | tìm thấy Bình | (Bình, order 5) |

Chi phí ≈ đọc mỗi bên một lần, O(N + M), không cần index. Bước build là blocking. Nếu hash table vượt `work_mem` (nhân với `hash_mem_multiplier` ở PostgreSQL 13+), PostgreSQL chia cả hai bên thành nhiều **batch** theo giá trị băm, ghi các batch chưa xử lý ra file tạm, rồi xử lý từng cặp batch: đúng nhưng chậm hơn vì thêm I/O. Nếu planner ước lượng sai và chọn phía "nhỏ" thực ra rất lớn để build, số batch sẽ tăng vọt.

**Merge Join**
1. Cả hai bên được **sắp xếp** theo khóa join (bằng node `Sort`, hoặc đọc từ index đã có thứ tự sẵn).
2. Hai con trỏ đi song song: customers đã sắp = 1, 2, 3; orders đã sắp theo customer_id = 1, 2, 2, 2, 3.

| Bước | Con trỏ customers | Con trỏ orders | Hành động |
|---|---|---|---|
| 1 | 1 | 1 | bằng nhau: trả (1, order 2), tiến orders |
| 2 | 1 | 2 | customers nhỏ hơn: tiến customers |
| 3 | 2 | 2, 2, 2 | bằng nhau: trả ba cặp, tiến orders qua nhóm 2 |
| 4 | 2 | 3 | customers nhỏ hơn: tiến customers |
| 5 | 3 | 3 | bằng nhau: trả (3, order 4), hết dữ liệu |

Chi phí ≈ chi phí sort hai bên (O(N log N) nếu phải sort) + một lượt đi O(N + M). Nếu cả hai bên đã có thứ tự sẵn từ index, merge join rất rẻ và không cần nhiều bộ nhớ, hợp với join hai bảng rất lớn. Merge join dùng được cho điều kiện bằng (và một số dạng sắp xếp được), không dùng cho điều kiện tùy ý.

**MySQL:** trong lịch sử MySQL chỉ có các biến thể nested loop (kể cả block nested loop, đệm một khối dòng outer để giảm số lần quét inner). **Hash join có từ MySQL 8.0.18** và từ 8.0.20 thay thế block nested loop. MySQL không có merge join như PostgreSQL.
:::
:::en
## 7. The three join algorithms, step by step

A small shared example: `customers` has 3 rows (ids 1, 2, 3); `orders` has 5 rows with `customer_id` values 2, 1, 2, 3, 2. Query: `customers JOIN orders ON orders.customer_id = customers.id`.

**Nested Loop Join**
1. Take one row from the outer side, say customer 1.
2. Find every matching row on the inner side. With an index on `orders(customer_id)` that's one B+tree descent; without one it's a full scan of `orders`.
3. Emit the matching pairs, go back to step 1 with the next outer row.

Cost ≈ cost(outer) + outer rows × cost(one inner lookup). With 3 outer rows and an index, that's 3 lookups: very cheap, and the first row comes out immediately (startup near 0), so it suits `LIMIT`. With 100,000 outer rows and no index, it's 100,000 table scans: a disaster. Nested loop is the **only** algorithm that works with any join condition (including `<`, `LIKE`, arbitrary functions).

**Hash Join** (equality conditions only)
1. **Build:** read all of the smaller side (by estimate), here `customers`, into a hash table keyed on the join key: `{1: An, 2: Binh, 3: Chi}`.
2. **Probe:** scan the larger side (`orders`) exactly once; for each row, hash `customer_id` and look it up.

| orders row being probed | Hash table lookup | Output |
|---|---|---|
| customer_id = 2 | found Binh | (Binh, order 1) |
| customer_id = 1 | found An | (An, order 2) |
| customer_id = 2 | found Binh | (Binh, order 3) |
| customer_id = 3 | found Chi | (Chi, order 4) |
| customer_id = 2 | found Binh | (Binh, order 5) |

Cost ≈ one read of each side, O(N + M), no index needed. The build step is blocking. If the hash table exceeds `work_mem` (times `hash_mem_multiplier` in PostgreSQL 13+), PostgreSQL splits both sides into **batches** by hash value, writes the batches not yet processed to temp files, and then processes each pair of batches: correct but slower because of the extra I/O. If the planner misestimates and builds on a "small" side that is actually huge, the batch count explodes.

**Merge Join**
1. Both sides are **sorted** on the join key (by a `Sort` node, or read from an index that is already ordered).
2. Two cursors advance together: sorted customers = 1, 2, 3; orders sorted by customer_id = 1, 2, 2, 2, 3.

| Step | customers cursor | orders cursor | Action |
|---|---|---|---|
| 1 | 1 | 1 | equal: emit (1, order 2), advance orders |
| 2 | 1 | 2 | customers is smaller: advance customers |
| 3 | 2 | 2, 2, 2 | equal: emit three pairs, advance orders past the 2s |
| 4 | 2 | 3 | customers is smaller: advance customers |
| 5 | 3 | 3 | equal: emit (3, order 4), input exhausted |

Cost ≈ sorting both sides (O(N log N) if a sort is needed) + one O(N + M) pass. If both sides already come ordered from indexes, a merge join is very cheap and needs little memory, which suits joining two very large tables. It works for equality (and some sortable conditions), not for arbitrary conditions.

**MySQL:** historically MySQL only had nested loop variants (including block nested loop, which buffers a block of outer rows to reduce inner scans). **Hash join arrived in MySQL 8.0.18** and replaced block nested loop from 8.0.20. MySQL has no merge join like PostgreSQL's.
:::

:::vi
Sơ đồ dưới tóm tắt planner nghiêng về thuật toán nào dựa trên các yếu tố vừa phân tích. Đây là trực giác, không phải luật cứng: quyết định thật luôn là so sánh cost, và cost phụ thuộc vào số dòng ước tính.
:::
:::en
The diagram below summarizes which algorithm the planner leans toward based on the factors above. It's intuition, not a hard rule: the real decision is always a cost comparison, and cost depends on estimated row counts.
:::

```mermaid
flowchart TD
    Q{"Join condition is equality?"} -- "No" --> NL["Nested Loop, only option"]
    Q -- "Yes" --> O{"Outer side small and inner indexed on join key?"}
    O -- "Yes" --> NL2["Nested Loop with index lookups"]
    O -- "No" --> S{"Both sides already sorted, e.g. from indexes?"}
    S -- "Yes" --> MJ["Merge Join"]
    S -- "No" --> M{"Smaller side fits in work_mem?"}
    M -- "Yes" --> HJ["Hash Join, single batch"]
    M -- "No" --> CMP["Hash Join with batches vs sort plus Merge Join, pick lower cost"]
```

:::vi
## 8. Thứ tự join và giới hạn của việc tìm kiếm

Với 2 bảng chỉ có vài cách. Với n bảng, số thứ tự join tăng theo giai thừa, chưa kể mỗi cặp có 3 thuật toán và mỗi bảng có nhiều cách quét. PostgreSQL xử lý như sau:

1. Với số bảng nhỏ, planner dùng **quy hoạch động**: tìm plan tốt nhất cho mọi tập con 2 bảng, rồi dùng chúng để dựng tập con 3 bảng, cứ thế lên tới n. Kết quả gần như tối ưu theo mô hình cost.
2. `from_collapse_limit` và `join_collapse_limit` (mặc định 8) giới hạn số bảng mà planner được tự do sắp xếp lại; vượt ngưỡng, một phần thứ tự viết trong query được giữ nguyên.
3. Khi số mục trong `FROM` đạt `geqo_threshold` (mặc định 12), PostgreSQL chuyển sang **GEQO**, một thuật toán di truyền tìm plan "đủ tốt" thay vì tốt nhất, để thời gian lập plan không bùng nổ.

Nguyên tắc chung của một thứ tự tốt: **lọc sớm**, để các bước join sau xử lý ít dòng nhất có thể. Ước lượng sai ở bảng đầu tiên sẽ lan truyền và nhân lên qua từng bước join, vì số dòng đầu ra của join này là số dòng đầu vào của join kế tiếp. Đó là lý do một query join 6 bảng nhạy cảm với thống kê hơn nhiều so với query một bảng.
:::
:::en
## 8. Join order and the limits of the search

With 2 tables there are only a few options. With n tables, the number of join orders grows factorially, before counting 3 algorithms per pair and several access paths per table. PostgreSQL handles it like this:

1. For a small number of tables, the planner uses **dynamic programming**: find the best plan for every 2-table subset, use those to build 3-table subsets, and so on up to n. The result is close to optimal under the cost model.
2. `from_collapse_limit` and `join_collapse_limit` (default 8) cap how many tables the planner may freely reorder; past that, part of the order written in the query is kept.
3. When the number of `FROM` items reaches `geqo_threshold` (default 12), PostgreSQL switches to **GEQO**, a genetic algorithm that finds a "good enough" plan instead of the best one, so planning time doesn't explode.

The general principle of a good order: **filter early**, so later joins handle as few rows as possible. A misestimate on the first table propagates and multiplies through each join step, because one join's output row count is the next join's input. That's why a 6-table join is far more sensitive to statistics than a single-table query.
:::

:::vi
## 9. Viết lại query cho nhanh, và vì sao nó nhanh

Nhiều query chậm sửa được mà không cần thêm index. Với mỗi kỹ thuật, điều quan trọng là hiểu nó thay đổi gì trong plan:

- **Chỉ lấy cột cần thiết**, bỏ `SELECT *`. Ít byte đọc, sort, hash và truyền qua mạng hơn; hash table và sort nhỏ hơn thì dễ vừa `work_mem`; và có cơ hội dùng **index-only scan** khi mọi cột cần đều nằm trong index.
- **Giữ điều kiện "sargable"** (dùng được index): `WHERE created_at >= '2025-03-01' AND created_at < '2025-03-02'` thay vì `WHERE DATE(created_at) = '2025-03-01'`. B+tree sắp theo giá trị `created_at`, không theo `DATE(created_at)`, nên biểu thức trên cột không thể dùng để đi xuống cây; thêm nữa planner không có thống kê cho biểu thức.
- **`EXISTS` thay vì `JOIN` + `DISTINCT`** khi chỉ cần biết "có tồn tại không". `JOIN` nhân bản dòng (một khách có 50 đơn thành 50 dòng), rồi `DISTINCT` phải sort hoặc hash để loại trùng. `EXISTS` được planner biến thành **semi join**: dừng ở dòng khớp đầu tiên, không nhân bản.
- **`NOT EXISTS` thay vì `NOT IN (subquery)`**: nếu subquery trả về một giá trị NULL, `NOT IN` cho kết quả rỗng (do logic ba giá trị của SQL), và PostgreSQL khó biến `NOT IN` thành anti join hiệu quả. `NOT EXISTS` vừa đúng ngữ nghĩa vừa được tối ưu thành **anti join**.
- **`UNION ALL` thay vì `UNION`** khi biết chắc không trùng: `UNION` phải sort/hash để loại trùng.
- **Tách `OR` trên các cột khác nhau** thành `UNION ALL` của hai query, mỗi query dùng index riêng. PostgreSQL có thể tự làm việc tương tự bằng `BitmapOr` khi cả hai cột đều có index.
- **Tổng hợp trước rồi mới join.** Join `orders` (10 triệu dòng) với `customers` rồi `GROUP BY` buộc join xử lý 10 triệu dòng; `GROUP BY` trên `orders` trước cho ra kết quả nhỏ, join sau chỉ xử lý vài dòng.
- **Tránh correlated subquery chạy theo từng dòng** khi có thể viết thành join hoặc window function. Xem [SQL nâng cao](#/backend/junior/sql-advanced).
- **Cập nhật/xóa hàng loạt theo lô** (ví dụ 5000 dòng mỗi lần) thay vì một câu lệnh khổng lồ: một transaction dài giữ khóa lâu, ở PostgreSQL còn cản VACUUM dọn các phiên bản dòng cũ, và làm replica trễ.
- **Cẩn thận với kiểu dữ liệu**: so sánh cột `varchar` với số, hoặc dùng collation/kiểu khác cột, có thể buộc ép kiểu trên **cột** thay vì trên tham số, và điều kiện thành không sargable. MySQL đặc biệt hay gặp với cột chuỗi so với số.
:::
:::en
## 9. Rewriting queries for speed, and why it works

Many slow queries can be fixed without new indexes. For each technique, what matters is understanding what it changes in the plan:

- **Select only the columns you need**; drop `SELECT *`. Fewer bytes read, sorted, hashed and sent over the network; smaller hash tables and sorts fit in `work_mem` more easily; and an **index-only scan** becomes possible when every needed column is in the index.
- **Keep conditions "sargable"** (index-usable): `WHERE created_at >= '2025-03-01' AND created_at < '2025-03-02'` instead of `WHERE DATE(created_at) = '2025-03-01'`. The B+tree is ordered by `created_at`, not by `DATE(created_at)`, so an expression on the column can't be used to descend the tree; and the planner has no statistics for the expression.
- **`EXISTS` instead of `JOIN` + `DISTINCT`** when you only need "does one exist". The join multiplies rows (a customer with 50 orders becomes 50 rows), then `DISTINCT` must sort or hash to dedupe. The planner turns `EXISTS` into a **semi join**: it stops at the first match and never multiplies.
- **`NOT EXISTS` instead of `NOT IN (subquery)`**: if the subquery returns a single NULL, `NOT IN` yields no rows (SQL's three-valued logic), and PostgreSQL can't easily turn `NOT IN` into an efficient anti join. `NOT EXISTS` is both semantically right and optimized into an **anti join**.
- **`UNION ALL` instead of `UNION`** when duplicates are impossible: `UNION` must sort/hash to dedupe.
- **Split `OR` across different columns** into a `UNION ALL` of two queries, each using its own index. PostgreSQL can do something similar on its own with `BitmapOr` when both columns are indexed.
- **Aggregate first, then join.** Joining `orders` (10M rows) to `customers` and then grouping forces the join to process 10M rows; grouping `orders` first produces a small result, and the join then handles only a few rows.
- **Avoid per-row correlated subqueries** when a join or window function works. See [Advanced SQL](#/backend/junior/sql-advanced).
- **Batch large updates/deletes** (e.g. 5000 rows at a time) instead of one giant statement: a long transaction holds locks for a long time, in PostgreSQL it also keeps VACUUM from removing old row versions, and it makes replicas lag.
- **Mind data types**: comparing a `varchar` column with a number, or using a different type/collation than the column, can force a cast on the **column** instead of the parameter, making the condition non-sargable. This bites especially often in MySQL with string columns compared to numbers.
:::

```sql
-- ❌ Aggregates after joining 10M orders to customers
SELECT c.id, c.name, SUM(o.total) AS revenue
FROM customers c JOIN orders o ON o.customer_id = c.id
WHERE o.created_at >= '2025-01-01'
GROUP BY c.id, c.name
ORDER BY revenue DESC LIMIT 10;

-- ✅ Aggregate the big table first, then join only 10 rows
WITH top AS (
  SELECT customer_id, SUM(total) AS revenue
  FROM orders
  WHERE created_at >= '2025-01-01'
  GROUP BY customer_id
  ORDER BY revenue DESC
  LIMIT 10
)
SELECT c.id, c.name, top.revenue
FROM top JOIN customers c ON c.id = top.customer_id
ORDER BY top.revenue DESC;

-- ❌ Join multiplies rows, DISTINCT removes them again
SELECT DISTINCT c.id, c.name
FROM customers c JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'pending';

-- ✅ Semi join: stops at the first pending order per customer
SELECT c.id, c.name
FROM customers c
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.status = 'pending');

-- ✅ Anti join, correct even if orders.customer_id contains NULLs
SELECT c.id FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
```

:::vi
## 10. Prepared statement, generic plan và các bẫy khác

**Custom plan và generic plan (PostgreSQL).** Khi ứng dụng dùng prepared statement (nhiều driver và ORM làm vậy mặc định hoặc khi bật tùy chọn), câu SQL có tham số `$1`. PostgreSQL xử lý như sau:

1. Năm lần thực thi đầu, nó lập **custom plan** cho từng giá trị tham số cụ thể, nên ước lượng dùng được MCV và histogram.
2. Sau đó nó lập một **generic plan** không phụ thuộc giá trị (ước lượng bằng giá trị "trung bình") và so cost của generic plan với cost trung bình của các custom plan trước đó.
3. Nếu generic plan không đắt hơn đáng kể, nó **dùng lại generic plan** cho các lần sau để tiết kiệm thời gian lập plan.

Vấn đề với dữ liệu lệch: `status = $1` với `'pending'` (3%) nên dùng index, với `'done'` (95%) nên seq scan. Generic plan chỉ có một lựa chọn cho mọi giá trị. Triệu chứng kinh điển: query chạy nhanh khi bạn chạy tay trong psql (với giá trị hằng, luôn là custom plan) nhưng chậm trong ứng dụng. Từ PostgreSQL 12 có `plan_cache_mode` (`auto`, `force_custom_plan`, `force_generic_plan`) để kiểm soát. Lưu ý thêm: khi đi qua PgBouncer ở transaction mode, prepared statement từng là vấn đề riêng; kiểm tra cấu hình của bạn.

**Khác biệt môi trường.** Plan trên máy dev với 1000 dòng không nói gì về production với 50 triệu dòng: với bảng nhỏ, seq scan gần như luôn thắng. Luôn `EXPLAIN` trên dữ liệu có kích thước thật (bản sao production đã ẩn dữ liệu nhạy cảm), và với tham số thật.

**Optimizer hint.** PostgreSQL không có hint chính thức (có extension `pg_hint_plan`); MySQL có `FORCE INDEX`, `USE INDEX` và optimizer hints dạng comment `/*+ ... */`. Hint nên là phương án cuối cùng: nó khóa cứng một quyết định trong khi dữ liệu tiếp tục thay đổi. Sửa thống kê thường là cách đúng hơn. Để thử nghiệm khi debug (không dùng trên production), PostgreSQL có các tham số như `SET enable_nestloop = off` trong một session để xem plan thay thế có cost và thời gian thực ra sao.
:::
:::en
## 10. Prepared statements, generic plans and other traps

**Custom and generic plans (PostgreSQL).** When an app uses prepared statements (many drivers and ORMs do by default or when an option is enabled), the SQL has parameters like `$1`. PostgreSQL handles it like this:

1. For the first five executions, it builds a **custom plan** for each specific parameter value, so estimates can use MCVs and histograms.
2. Then it builds a **generic plan** independent of the value (estimated with an "average" value) and compares its cost with the average cost of the previous custom plans.
3. If the generic plan isn't meaningfully more expensive, it **reuses the generic plan** from then on to save planning time.

The problem with skewed data: `status = $1` with `'pending'` (3%) should use an index, with `'done'` (95%) it should seq scan. A generic plan has only one choice for all values. The classic symptom: the query is fast when you run it by hand in psql (with a literal, always a custom plan) but slow from the app. Since PostgreSQL 12 there's `plan_cache_mode` (`auto`, `force_custom_plan`, `force_generic_plan`) to control this. Also note that prepared statements through PgBouncer in transaction mode have historically been a separate problem; check your setup.

**Environment differences.** A plan on a dev machine with 1000 rows says nothing about production with 50 million: on a small table a seq scan almost always wins. Always `EXPLAIN` against realistically sized data (a production copy with sensitive data masked), and with real parameters.

**Optimizer hints.** PostgreSQL has no official hints (there's the `pg_hint_plan` extension); MySQL has `FORCE INDEX`, `USE INDEX` and comment-style optimizer hints `/*+ ... */`. Hints are a last resort: they freeze one decision while the data keeps changing. Fixing statistics is usually the better path. For experiments while debugging (not in production), PostgreSQL has settings like `SET enable_nestloop = off` in a session to see what the alternative plan's cost and actual time look like.
:::

```sql
-- Reproduce what the app does: a prepared statement with a parameter
PREPARE q(text) AS SELECT * FROM orders WHERE status = $1;
EXPLAIN EXECUTE q('pending');   -- after enough executions this may show a generic plan

-- Session-level control (PostgreSQL 12+)
SET plan_cache_mode = force_custom_plan;

-- Debug only: forbid nested loops in this session and compare the alternative plan
SET enable_nestloop = off;
EXPLAIN (ANALYZE, BUFFERS) SELECT ...;
RESET enable_nestloop;
```

:::vi
## 11. N+1 query và chi phí phân trang

**N+1** là lỗi hiệu năng phổ biến nhất với ORM: lấy danh sách 50 đơn hàng (1 query), rồi trong vòng lặp truy cập `order.customer`, mỗi lần ORM chạy thêm một query: tổng 51 query. Mỗi query riêng lẻ nhanh (1ms trong database), nhưng mỗi lần là một **round-trip mạng** cộng với thời gian parse, plan, lấy connection. 51 lần cộng lại thành hàng chục, hàng trăm mili giây, và tệ hơn nhiều khi lồng nhiều cấp (50 đơn × 20 sản phẩm = 1000 query). Điểm nguy hiểm là **không query nào xuất hiện trong slow query log**, vì từng query đều nhanh. Sơ đồ dưới so sánh hai cách.

Bài [ORM, migration và N+1](#/backend/junior/orm) trình bày cách nhận diện; ở cấp Middle, cần nắm các cách sửa và đánh đổi:
- **Eager loading bằng JOIN:** một query, nhưng với quan hệ một-nhiều sẽ nhân bản dòng cha (50 đơn hàng, mỗi đơn 20 sản phẩm thành 1000 dòng, dữ liệu đơn hàng lặp lại 20 lần).
- **Eager loading bằng query thứ hai với `IN`** (`WHERE customer_id IN (...)` hoặc `= ANY($1)`): hai query, không nhân bản. Đa số ORM làm theo cách này.
- **DataLoader** (hay dùng với GraphQL): gom các lời gọi trong cùng một tick của event loop thành một batch query.
- **Phát hiện:** đếm số query mỗi request (log, middleware), APM/tracing, hoặc `pg_stat_statements` thấy một query đơn giản có `calls` cực lớn.

**Chi phí phân trang:** `OFFSET 100000 LIMIT 20` buộc executor tạo ra 100.020 dòng (theo đúng thứ tự) rồi bỏ đi 100.000 dòng đầu, vì node `Limit` chỉ đơn giản là đếm và bỏ qua dòng từ node con. Trang càng sâu càng chậm tuyến tính. **Keyset pagination** (`WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 20`) dùng index để nhảy thẳng tới vị trí bắt đầu. `COUNT(*)` để tính tổng số trang thường đắt hơn chính query lấy dữ liệu, vì ở PostgreSQL nó phải kiểm tra visibility của từng dòng (MVCC), không có con số đếm sẵn. Nếu chỉ cần số ước tính cho bảng lớn, dùng `reltuples` trong `pg_class`. Chi tiết ở [Phân trang, lọc, sắp xếp](#/backend/junior/pagination-filtering).
:::
:::en
## 11. N+1 queries and pagination costs

**N+1** is the most common ORM performance bug: load 50 orders (1 query), then access `order.customer` in a loop, and the ORM runs another query each time: 51 queries total. Each query alone is fast (1ms inside the database), but each one is a **network round trip** plus parse, plan and connection checkout time. 51 of them add up to tens or hundreds of milliseconds, and far worse when nested (50 orders × 20 items = 1000 queries). The dangerous part is that **none of them shows up in the slow query log**, because each one is fast. The diagram below compares the two approaches.

[ORMs, migrations and the N+1 problem](#/backend/junior/orm) covers spotting it; at Middle level, know the fixes and their trade-offs:
- **Eager loading with a JOIN:** one query, but one-to-many relations duplicate the parent row (50 orders with 20 items each become 1000 rows, the order data repeated 20 times).
- **Eager loading with a second `IN` query** (`WHERE customer_id IN (...)` or `= ANY($1)`): two queries, no duplication. Most ORMs do this.
- **DataLoader** (common with GraphQL): batches calls made in the same event loop tick into one query.
- **Detection:** count queries per request (logging, middleware), APM/tracing, or `pg_stat_statements` showing a simple query with an enormous `calls` count.

**Pagination costs:** `OFFSET 100000 LIMIT 20` forces the executor to produce 100,020 rows (in order) and throw away the first 100,000, because the `Limit` node simply counts and skips rows from its child. Cost grows linearly with page depth. **Keyset pagination** (`WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 20`) uses the index to jump straight to the starting point. `COUNT(*)` for the total page count is often more expensive than fetching the data itself, because in PostgreSQL it must check the visibility of each row (MVCC); there's no stored count. If an estimate is enough for a big table, use `reltuples` in `pg_class`. Details in [Pagination, filtering and sorting](#/backend/junior/pagination-filtering).
:::

```mermaid
sequenceDiagram
    participant App
    participant DB as PostgreSQL
    Note over App,DB: N+1, 51 round trips
    App->>DB: SELECT orders LIMIT 50
    DB-->>App: 50 rows
    loop for each of 50 orders
        App->>DB: SELECT customer WHERE id = order.customer_id
        DB-->>App: 1 row
    end
    Note over App,DB: Eager loading, 2 round trips
    App->>DB: SELECT orders LIMIT 50
    DB-->>App: 50 rows
    App->>DB: SELECT customers WHERE id = ANY(list of ids)
    DB-->>App: up to 50 rows, matched in memory
```

:::vi
## 12. Quy trình xử lý query chậm trên production

1. **Tìm đúng query đáng sửa.** Dùng `pg_stat_statements` (PostgreSQL) hoặc slow query log và `performance_schema` (MySQL). Sắp theo **tổng thời gian** (`total_exec_time`), không chỉ thời gian mỗi lần: một query 5ms chạy một triệu lần mỗi ngày tốn tổng cộng hơn 80 phút database, nhiều hơn hẳn một query 10 giây chạy một lần.
2. **Lấy tham số thực tế** gây chậm (từ log, hoặc `auto_explain` ở PostgreSQL để log plan của các query vượt ngưỡng), vì plan phụ thuộc vào giá trị.
3. **`EXPLAIN (ANALYZE, BUFFERS)`** trên replica hoặc bản sao. Với `UPDATE`/`DELETE`, bọc trong `BEGIN ... ROLLBACK`, vì `ANALYZE` chạy thật câu lệnh.
4. **Tìm node tốn nhiều thời gian nhất** (nhớ nhân `loops`), so **ước tính và thực tế** từ dưới lên.
5. **Sửa theo nguyên nhân:** cập nhật thống kê, thêm hoặc sửa index, viết lại query, sửa N+1 ở tầng ứng dụng, tăng `work_mem` cho riêng một truy vấn báo cáo nặng (`SET LOCAL` trong transaction, không tăng toàn cục vì mỗi node sort/hash của mỗi connection đều có thể dùng tới mức đó), hoặc đổi thiết kế (bảng tổng hợp sẵn, materialized view, cache).
6. **Đo lại** và theo dõi sau khi deploy; kiểm tra ảnh hưởng tới tốc độ ghi nếu thêm index.

Nếu `EXPLAIN ANALYZE` nhanh mà trên production vẫn chậm: thời gian không nằm trong executor. Nghi ngờ **chờ khóa** (xem `pg_stat_activity`, `pg_locks`), connection pool cạn, generic plan, hoặc dữ liệu chưa nằm trong cache. Xem thêm [Connection pool](#/backend/middle/connection-pooling), [Isolation level và locking](#/backend/middle/isolation-levels) và [Profiling và load testing](#/backend/senior/performance-profiling). Sơ đồ dưới tóm tắt nhánh chẩn đoán.
:::
:::en
## 12. A process for slow queries in production

1. **Find the query worth fixing.** Use `pg_stat_statements` (PostgreSQL) or the slow query log and `performance_schema` (MySQL). Sort by **total time** (`total_exec_time`), not just per-call time: a 5ms query run a million times a day costs over 80 minutes of database time in total, far more than a 10-second query run once.
2. **Get the real parameters** that are slow (from logs, or PostgreSQL's `auto_explain` to log plans of queries over a threshold), since plans depend on values.
3. **`EXPLAIN (ANALYZE, BUFFERS)`** on a replica or copy. For `UPDATE`/`DELETE`, wrap it in `BEGIN ... ROLLBACK`, because `ANALYZE` really executes the statement.
4. **Find the most expensive node** (remember to multiply by `loops`) and compare **estimates vs actuals** from the bottom up.
5. **Fix the cause:** refresh statistics, add or adjust an index, rewrite the query, fix N+1 in the application, raise `work_mem` for one heavy reporting query only (`SET LOCAL` in a transaction, not globally, since every sort/hash node of every connection may use up to that much), or change the design (pre-aggregated tables, materialized views, caching).
6. **Measure again** and monitor after deploying; check the impact on writes if you added an index.

If `EXPLAIN ANALYZE` is fast but production is still slow, the time isn't in the executor. Suspect **lock waits** (check `pg_stat_activity`, `pg_locks`), an exhausted connection pool, a generic plan, or data not yet cached. See also [Connection pooling](#/backend/middle/connection-pooling), [Isolation levels and locking](#/backend/middle/isolation-levels) and [Profiling and load testing](#/backend/senior/performance-profiling). The diagram below summarizes the diagnostic branches.
:::

```mermaid
flowchart TD
    A["Slow endpoint"] --> B{"Many queries per request?"}
    B -- "Yes" --> NP["N+1: eager load or batch"]
    B -- "No" --> C["EXPLAIN ANALYZE BUFFERS with real parameters"]
    C --> D{"Fast in EXPLAIN but slow in app?"}
    D -- "Yes" --> W["Check lock waits, pool waits, generic plan, cache"]
    D -- "No" --> E{"Estimated rows far from actual?"}
    E -- "Yes" --> F["ANALYZE, raise statistics target, extended statistics"]
    E -- "No" --> G{"Many rows read then discarded?"}
    G -- "Yes" --> H["Index or sargable rewrite"]
    G -- "No" --> I["Reduce work: aggregate first, precompute, cache"]
```

```sql
-- PostgreSQL: top queries by total time (requires the pg_stat_statements extension)
SELECT calls,
       round(total_exec_time::numeric, 0) AS total_ms,
       round(mean_exec_time::numeric, 2)  AS mean_ms,
       rows,
       left(query, 120) AS query
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 10;
-- Column names are for PostgreSQL 13+; older versions use total_time / mean_time.

-- Who is waiting on whom right now?
SELECT pid, state, wait_event_type, wait_event, now() - query_start AS running_for, left(query, 80)
FROM pg_stat_activity
WHERE state <> 'idle'
ORDER BY running_for DESC;

-- Safe EXPLAIN ANALYZE of a write
BEGIN;
EXPLAIN (ANALYZE, BUFFERS) DELETE FROM sessions WHERE expires_at < now() - interval '30 days';
ROLLBACK;
```

:::vi
## 13. Lỗi hay gặp

- Thêm index cho mọi query chậm mà không đọc plan, trong khi nguyên nhân là thống kê cũ hoặc N+1.
- Đọc plan mà quên nhân `loops`, nên đổ lỗi sai node.
- Coi `cost` là mili giây, hoặc so cost giữa hai query khác nhau như thể nó là thời gian thật.
- Kết luận từ lần chạy thứ hai (đã có cache), hoặc từ dữ liệu dev nhỏ.
- Dùng `DISTINCT` để che việc join bị nhân bản dòng thay vì sửa điều kiện join hoặc dùng `EXISTS`.
- Dùng `NOT IN (subquery)` trên cột có thể NULL.
- Chạy `EXPLAIN ANALYZE` một câu `DELETE` trên production mà không bọc transaction.
- Tối ưu query chạy một lần mỗi ngày trong khi bỏ qua query nhỏ chạy hàng triệu lần.
- Tăng `work_mem` toàn cục để sửa một query báo cáo, rồi server hết RAM khi có nhiều connection.
- Dùng hint/`FORCE INDEX` như giải pháp lâu dài.
:::
:::en
## 13. Common mistakes

- Adding an index for every slow query without reading the plan, when the cause is stale statistics or N+1.
- Reading a plan without multiplying by `loops`, and blaming the wrong node.
- Treating `cost` as milliseconds, or comparing costs across different queries as if they were real time.
- Drawing conclusions from a second (cached) run, or from small dev data.
- Using `DISTINCT` to hide a join that multiplies rows instead of fixing the join or using `EXISTS`.
- Using `NOT IN (subquery)` on a nullable column.
- Running `EXPLAIN ANALYZE` on a `DELETE` in production without wrapping it in a transaction.
- Optimizing a once-a-day query while ignoring a small query run millions of times.
- Raising `work_mem` globally to fix one reporting query, then running out of RAM under many connections.
- Treating hints/`FORCE INDEX` as a permanent fix.
:::

:::vi
## 14. Câu hỏi phỏng vấn
:::
:::en
## 14. Interview questions
:::

<details>
<summary>Q1. Nested loop, hash join, merge join khác nhau thế nào và khi nào optimizer chọn mỗi loại? / Nested loop vs hash join vs merge join: when is each chosen?</summary>

:::vi
Nested loop duyệt từng dòng bên ngoài và tìm dòng khớp bên trong; chi phí bằng số dòng ngoài nhân chi phí một lần tra, nên tốt nhất khi bên ngoài ít dòng và bên trong có index trên cột join. Nó trả dòng đầu tiên ngay nên hợp với `LIMIT`, và là kiểu duy nhất xử lý được mọi loại điều kiện join. Hash join có hai pha: build hash table từ bên nhỏ, rồi quét bên lớn một lần để probe; chi phí O(N + M), không cần index, nhưng chỉ cho điều kiện bằng, pha build là blocking và cần bộ nhớ, vượt `work_mem` thì chia batch ghi đĩa. Merge join sắp xếp hai bên rồi đi hai con trỏ song song; rẻ nhất khi cả hai bên đã có thứ tự sẵn từ index. Optimizer chọn bằng cách so cost, mà cost dựa trên số dòng ước tính, nên khi thấy nested loop với `loops` hàng nghìn lần thì thường là ước lượng ở phía ngoài bị sai.
:::
:::en
A nested loop walks each outer row and looks up matches on the inner side; its cost is outer rows times the cost of one lookup, so it's best when the outer side is small and the inner side is indexed on the join key. It returns the first row immediately, which suits `LIMIT`, and it's the only one that handles any join condition. A hash join has two phases: build a hash table from the smaller side, then scan the larger side once to probe; it's O(N + M) and needs no index, but works only for equality, the build phase is blocking and needs memory, and past `work_mem` it splits into batches spilled to disk. A merge join sorts both sides and walks two cursors together; it's cheapest when both sides are already ordered by an index. The optimizer chooses by comparing costs built on estimated row counts, so a nested loop with thousands of `loops` usually means the outer side was misestimated.
:::

</details>

<details>
<summary>Q2. Query chạy trong psql chỉ 20ms nhưng trong ứng dụng mất 2 giây. Bạn nghi ngờ gì? / A query takes 20ms in psql but 2s in the app. What do you suspect?</summary>

:::vi
Tôi sẽ nghi theo thứ tự. Một là plan khác nhau: trong psql tôi gõ giá trị hằng nên luôn có custom plan, còn ứng dụng dùng prepared statement và sau vài lần thực thi PostgreSQL có thể chuyển sang generic plan không hợp với giá trị đó, nhất là khi dữ liệu lệch; tôi tái hiện bằng `PREPARE`/`EXPLAIN EXECUTE` và thử `plan_cache_mode`. Hai là ép kiểu: driver gửi tham số kiểu khác cột làm điều kiện không dùng được index. Ba là thời gian không nằm ở database mà ở chờ: chờ lấy connection từ pool, chờ khóa do transaction khác đang giữ. Bốn là ứng dụng thực ra chạy nhiều query (N+1) hoặc tải nhiều dữ liệu và thời gian nằm ở mạng và serialize. Tôi kiểm tra bằng log SQL kèm tham số, `auto_explain`, `pg_stat_activity` và tracing để biết thời gian thực sự nằm ở đâu.
:::
:::en
In order. First, different plans: in psql I type a literal, so it's always a custom plan, while the app uses a prepared statement and after a few executions PostgreSQL may switch to a generic plan that doesn't suit the value, especially with skewed data; I'd reproduce with `PREPARE`/`EXPLAIN EXECUTE` and try `plan_cache_mode`. Second, type casts: the driver sends a parameter with a different type than the column, so the condition can't use the index. Third, the time isn't in the database but in waiting: for a pool connection, or for a lock held by another transaction. Fourth, the app actually runs many queries (N+1) or pulls lots of data and the time goes to network and serialization. I'd check SQL logs with parameters, `auto_explain`, `pg_stat_activity` and tracing to see where the time really goes.
:::

</details>

<details>
<summary>Q3. Trong EXPLAIN ANALYZE, rows ước tính là 10 nhưng actual rows là 500000. Điều đó nói lên gì? / Estimated rows 10, actual rows 500000: what does it tell you?</summary>

:::vi
Optimizer đã ước lượng sai rất nhiều, nên mọi quyết định xây trên con số đó đều đáng nghi: chọn nested loop vì tưởng bên ngoài chỉ 10 dòng, chọn thứ tự join, chọn bên nào để build hash table, cấp bộ nhớ cho sort. Tôi tìm nguyên nhân bằng cách xem `pg_stats` của các cột trong điều kiện: thống kê cũ sau khi dữ liệu thay đổi lớn; các cột tương quan nhưng planner nhân selectivity như thể độc lập; dữ liệu lệch mà danh sách MCV không đủ dài; hoặc điều kiện dùng hàm trên cột nên không có thống kê. Cách xử lý tương ứng: `ANALYZE`, tăng `STATISTICS` cho cột, `CREATE STATISTICS` cho các cột tương quan, hoặc viết lại điều kiện hay tạo expression index để có thống kê, rồi chạy lại `EXPLAIN ANALYZE` để xác nhận plan thay đổi.
:::
:::en
The optimizer misestimated massively, so every decision built on that number is suspect: a nested loop chosen because the outer side seemed to be 10 rows, the join order, which side builds the hash table, the memory given to sorts. I'd look for the cause in `pg_stats` for the columns in the condition: stale statistics after big data changes; correlated columns whose selectivities the planner multiplied as if independent; skewed data with an MCV list too short; or a function on the column leaving no statistics. The matching fixes: `ANALYZE`, raise the column's `STATISTICS` target, `CREATE STATISTICS` for correlated columns, or rewrite the condition or add an expression index so statistics exist, then rerun `EXPLAIN ANALYZE` to confirm the plan changed.
:::

</details>

<details>
<summary>Q4. Có index trên cột status nhưng query WHERE status = 'done' vẫn seq scan. Có phải lỗi không? / There's an index on status but WHERE status = 'done' still does a seq scan. Is that a bug?</summary>

:::vi
Thường là không, và planner đúng. Nếu `'done'` chiếm khoảng 95% bảng, index scan sẽ phải đọc gần như mọi dòng, mỗi dòng có thể là một lần đọc trang ngẫu nhiên (cost mặc định 4), trong khi seq scan đọc mọi trang theo thứ tự (cost 1 mỗi trang) và kiểm tra điều kiện rất rẻ. Planner biết tỷ lệ 95% từ danh sách MCV trong thống kê, tính cost hai phương án và chọn seq scan. Index trên cột có ít giá trị chỉ hữu ích cho các giá trị hiếm như `'pending'`; khi đó partial index `WHERE status = 'pending'` thường tốt hơn index trên cả cột. Tôi chỉ nghi là có vấn đề nếu giá trị đó thực ra hiếm mà thống kê cũ, hoặc `random_page_cost` để mặc định trên SSD khiến index bị đánh giá quá đắt.
:::
:::en
Usually not, and the planner is right. If `'done'` is about 95% of the table, an index scan would read almost every row, each possibly a random page read (default cost 4), while a seq scan reads every page in order (cost 1 per page) and checks the condition cheaply. The planner knows the 95% from the MCV list in the statistics, costs both options, and picks the seq scan. An index on a low-cardinality column only helps for rare values like `'pending'`; for that, a partial index `WHERE status = 'pending'` is often better than indexing the whole column. I'd only suspect a problem if the value is actually rare and the statistics are stale, or if `random_page_cost` is left at its default on SSDs and makes index access look too expensive.
:::

</details>

<details>
<summary>Q5. Làm sao tối ưu query "top 10 khách hàng theo doanh thu năm nay" trên bảng orders 50 triệu dòng? / How do you optimize "top 10 customers by revenue this year" over a 50M-row orders table?</summary>

:::vi
Trước hết tổng hợp trên `orders` rồi mới join với `customers`, để join chỉ xử lý 10 dòng thay vì hàng triệu. Điều kiện ngày viết dạng khoảng để dùng được index; một index `(created_at) INCLUDE (customer_id, total)` hoặc `(created_at, customer_id, total)` cho phép index-only scan, miễn là bảng được vacuum đều để visibility map cập nhật. Phép `GROUP BY` có thể là HashAggregate, cần đủ `work_mem` để không tràn đĩa. Nhưng dù tối ưu, query vẫn phải đọc mọi đơn hàng trong năm. Nếu nó chạy thường xuyên, như trên dashboard, giải pháp tốt hơn là tính sẵn: bảng tổng hợp doanh thu theo khách theo ngày được cập nhật bởi job, hoặc materialized view làm mới định kỳ, rồi query trên bảng nhỏ đó. Tôi đo bằng `EXPLAIN (ANALYZE, BUFFERS)` ở mỗi bước và hỏi nghiệp vụ chấp nhận dữ liệu trễ bao lâu.
:::
:::en
First, aggregate `orders` before joining `customers`, so the join touches 10 rows instead of millions. Write the date filter as a range so it can use an index; an index on `(created_at) INCLUDE (customer_id, total)` or `(created_at, customer_id, total)` enables an index-only scan, provided the table is vacuumed regularly so the visibility map stays current. The `GROUP BY` may be a HashAggregate that needs enough `work_mem` not to spill. But even optimized, the query must read every order of the year. If it runs often, like on a dashboard, the better fix is precomputing: a daily revenue-per-customer summary table maintained by a job, or a periodically refreshed materialized view, then querying that small table. I'd measure each step with `EXPLAIN (ANALYZE, BUFFERS)` and ask how stale the business can tolerate the data being.
:::

</details>

<details>
<summary>Q6. Bạn tìm query cần tối ưu trên production thế nào? / How do you find which production queries to optimize?</summary>

:::vi
Ở PostgreSQL tôi bật `pg_stat_statements` và sắp theo tổng thời gian thực thi, vì nó phản ánh tổng tải lên database: query nhỏ chạy hàng triệu lần thường quan trọng hơn query chậm nhưng hiếm. Tôi cũng xem thời gian trung bình, số dòng mỗi lần gọi và tỷ lệ đọc từ đĩa. `auto_explain` giúp log luôn plan của các query vượt ngưỡng, kèm tham số thật. Ở MySQL thì dùng slow query log với ngưỡng hợp lý và `performance_schema` hoặc `sys` schema. Kết hợp với APM hoặc tracing để biết query thuộc endpoint nào và ảnh hưởng tới người dùng ra sao. Sau đó với từng query, lấy tham số thực, chạy `EXPLAIN ANALYZE` trên bản sao để tìm nguyên nhân.
:::
:::en
In PostgreSQL I enable `pg_stat_statements` and sort by total execution time, because it reflects total database load: a small query run millions of times often matters more than a slow but rare one. I also look at mean time, rows per call and the share of disk reads. `auto_explain` logs the plans of queries over a threshold, with real parameters. In MySQL, I use the slow query log with a sensible threshold plus `performance_schema` or the `sys` schema. I combine that with APM or tracing to see which endpoint a query belongs to and how it affects users. Then for each query, I take real parameters and run `EXPLAIN ANALYZE` on a copy to find the cause.
:::

</details>

:::vi
## 15. Tóm tắt

- Một câu SQL đi qua parse, rewrite, plan, execute; planner không chạy thử mà **dự đoán** cost từ mô hình và thống kê.
- Cost là đơn vị tương đối, mọi công thức đều nhân với số dòng ước tính; ước lượng sai thì plan sai. Seq scan thắng index khi điều kiện khớp nhiều dòng.
- Số dòng ước tính đến từ MCV, histogram, `n_distinct`; điều kiện AND được nhân như thể độc lập, nên cột tương quan là nguồn sai kinh điển.
- Executor kéo dòng qua cây iterator; `Sort` và build của `Hash` là blocking; đọc `EXPLAIN (ANALYZE, BUFFERS)` từ dưới lên, nhớ nhân `loops`, tìm chỗ ước tính lệch thực tế đầu tiên.
- Nested loop cho bên ngoài nhỏ có index; hash join cho join bằng lớn; merge join cho dữ liệu đã sắp xếp.
- Viết lại query để giảm việc: bỏ `SELECT *`, điều kiện sargable, `EXISTS`/`NOT EXISTS`, tổng hợp trước rồi join; sửa N+1 bằng eager loading hoặc batching.
- Cẩn thận generic plan và ép kiểu; tìm query theo tổng thời gian (`pg_stat_statements`) và đo lại sau mỗi thay đổi.
:::
:::en
## 15. Summary

- A SQL statement goes through parse, rewrite, plan, execute; the planner doesn't try plans, it **predicts** costs from a model and statistics.
- Cost is a relative unit and every formula is multiplied by an estimated row count; bad estimates mean bad plans. A seq scan beats an index when the condition matches many rows.
- Row estimates come from MCVs, histograms and `n_distinct`; AND conditions are multiplied as if independent, so correlated columns are the classic source of error.
- The executor pulls rows through an iterator tree; `Sort` and the `Hash` build are blocking; read `EXPLAIN (ANALYZE, BUFFERS)` bottom up, multiply by `loops`, and find the first place estimates diverge from actuals.
- Nested loops for small, indexed outer sides; hash joins for large equality joins; merge joins for pre-sorted data.
- Rewrite queries to do less work: drop `SELECT *`, keep conditions sargable, use `EXISTS`/`NOT EXISTS`, aggregate before joining; fix N+1 with eager loading or batching.
- Watch out for generic plans and implicit casts; find queries by total time (`pg_stat_statements`) and measure after every change.
:::
