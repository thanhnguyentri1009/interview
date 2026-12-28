---
title_vi: "SQL nâng cao: subquery, CTE, window function"
title_en: "Advanced SQL: subqueries, CTEs, window functions"
summary_vi: "Khi GROUP BY và JOIN không còn đủ: subquery, EXISTS, CTE, CTE đệ quy và window function. Bài này giải thích thứ tự logic database thực thi một câu SELECT, vì sao NOT IN gặp NULL thì trả về rỗng, database chạy subquery tương quan và CTE đệ quy từng vòng ra sao, window function sắp xếp và quét dữ liệu thế nào, frame ROWS khác RANGE ở đâu, kèm các bài toán kinh điển như top-N mỗi nhóm và lương cao thứ hai."
summary_en: "When GROUP BY and JOIN are no longer enough: subqueries, EXISTS, CTEs, recursive CTEs and window functions. This article explains the logical order in which a database evaluates a SELECT, why NOT IN returns nothing when it meets a NULL, how the database runs correlated subqueries and recursive CTEs iteration by iteration, how window functions sort and scan data, where ROWS and RANGE frames differ, plus classic problems like top-N per group and the second-highest salary."
tags: sql, postgresql, mysql, database, interview
---

:::vi
## 1. Vì sao cần SQL nâng cao?

Với [SQL cơ bản](#/backend/fresher/sql-basics) bạn đã biết `SELECT`, `JOIN`, `GROUP BY`. Nhưng nhiều câu hỏi thực tế không viết gọn được bằng chúng:

- "Lấy **3 đơn hàng gần nhất của mỗi khách hàng**."
- "Tính **doanh thu cộng dồn** theo ngày."
- "So sánh doanh thu tháng này với **tháng trước**."
- "Tìm khách hàng **chưa từng** đặt hàng."
- "Lấy toàn bộ **cây danh mục** con của một danh mục."

Cách tệ là kéo hết dữ liệu về ứng dụng rồi xử lý bằng vòng lặp: tốn băng thông, tốn bộ nhớ, chậm, và thường sinh ra [N+1 query](#/backend/junior/orm). Database được tối ưu để làm việc này, gần dữ liệu và có index, và SQL hiện đại (PostgreSQL, MySQL 8+, SQL Server, Oracle) có đủ công cụ: **subquery**, **CTE** và **window function**.

Để dùng chúng đúng, bạn cần một mô hình trong đầu về **thứ tự database xử lý một câu SELECT**. Phần lớn lỗi khó hiểu ("sao không dùng window function trong WHERE được?", "sao alias không dùng được trong WHERE?") đều giải thích được bằng thứ tự đó.

Bảng dùng trong các ví dụ: `customers(id, name)`, `orders(id, customer_id, total, created_at)`, `employees(id, name, department_id, salary, manager_id)`.
:::
:::en
## 1. Why advanced SQL?

From [SQL basics](#/backend/fresher/sql-basics) you know `SELECT`, `JOIN` and `GROUP BY`. But many real questions can't be written neatly with them alone:

- "Get the **3 most recent orders for each customer**."
- "Compute **running revenue** by day."
- "Compare this month's revenue with **last month's**."
- "Find customers who have **never** ordered."
- "Fetch the whole **subtree** of a category."

The bad approach is pulling everything into the application and looping: wasteful in bandwidth and memory, slow, and often producing [N+1 queries](#/backend/junior/orm). Databases are built for this, close to the data and indexed, and modern SQL (PostgreSQL, MySQL 8+, SQL Server, Oracle) has the tools: **subqueries**, **CTEs** and **window functions**.

To use them well you need a mental model of **the order in which a database processes a SELECT**. Most puzzling errors ("why can't I use a window function in WHERE?", "why can't I use an alias in WHERE?") are explained by that order.

Tables used in the examples: `customers(id, name)`, `orders(id, customer_id, total, created_at)`, `employees(id, name, department_id, salary, manager_id)`.
:::

:::vi
## 2. Thứ tự logic của một câu SELECT

Bạn *viết* `SELECT ... FROM ... WHERE ...`, nhưng database *xử lý về mặt logic* theo thứ tự khác:

1. **FROM / JOIN**: xác định tập dòng nguồn, ghép các bảng.
2. **WHERE**: lọc từng dòng.
3. **GROUP BY**: gom dòng thành nhóm.
4. **HAVING**: lọc nhóm.
5. **Window function**: tính trên tập dòng *còn lại sau bước 4*.
6. **SELECT**: tính các biểu thức, đặt alias.
7. **DISTINCT**: bỏ dòng trùng.
8. **ORDER BY**: sắp xếp (đây là chỗ đầu tiên dùng được alias của SELECT).
9. **LIMIT / OFFSET**: cắt kết quả.

Đây là thứ tự **logic**, tức là kết quả phải *như thể* được tính theo thứ tự này. Optimizer được phép thực thi khác (ví dụ đẩy điều kiện WHERE xuống trước JOIN, dùng index để khỏi sắp xếp) miễn kết quả không đổi. Hệ quả trực tiếp:

- **Window function không dùng được trong `WHERE`**: ở bước 2, window function (bước 5) chưa được tính. Muốn lọc theo nó phải bọc vào subquery hoặc CTE, để nó trở thành một cột bình thường của "bảng" bên ngoài.
- **Alias trong SELECT không dùng được trong `WHERE`** (theo chuẩn SQL), vì SELECT ở bước 6. MySQL nới lỏng vài trường hợp trong `HAVING`, nhưng đừng dựa vào.
- **Window function thấy dữ liệu *sau* `GROUP BY`**: nên `SUM(SUM(total)) OVER ()` là hợp lệ, tổng của các tổng theo nhóm.

Sơ đồ dưới tóm tắt thứ tự này và chỉ ra chỗ mỗi công cụ của bài chen vào.
:::
:::en
## 2. The logical order of a SELECT

You *write* `SELECT ... FROM ... WHERE ...`, but the database *logically processes* it in a different order:

1. **FROM / JOIN**: determine the source rows, join tables.
2. **WHERE**: filter individual rows.
3. **GROUP BY**: collect rows into groups.
4. **HAVING**: filter groups.
5. **Window functions**: computed over the rows *remaining after step 4*.
6. **SELECT**: evaluate expressions, assign aliases.
7. **DISTINCT**: remove duplicate rows.
8. **ORDER BY**: sort (the first place SELECT aliases are usable).
9. **LIMIT / OFFSET**: trim the result.

This is the **logical** order: the result must be *as if* computed this way. The optimizer may execute differently (pushing WHERE conditions below a JOIN, using an index to avoid sorting) as long as the result is unchanged. Direct consequences:

- **Window functions can't be used in `WHERE`**: at step 2, window functions (step 5) haven't been computed. To filter on one, wrap it in a subquery or CTE so it becomes an ordinary column of the outer "table".
- **SELECT aliases can't be used in `WHERE`** (per the SQL standard), because SELECT is step 6. MySQL relaxes some cases in `HAVING`, but don't rely on it.
- **Window functions see data *after* `GROUP BY`**: so `SUM(SUM(total)) OVER ()` is valid, a total of per-group totals.

The diagram below summarizes the order and shows where each tool in this article fits.
:::

```mermaid
flowchart TD
    F["1. FROM and JOIN (CTEs and derived tables are read here)"] --> W["2. WHERE (EXISTS, IN subqueries filter here)"]
    W --> G["3. GROUP BY"]
    G --> H["4. HAVING"]
    H --> WF["5. Window functions computed"]
    WF --> S["6. SELECT expressions and aliases"]
    S --> D["7. DISTINCT"]
    D --> O["8. ORDER BY"]
    O --> L["9. LIMIT and OFFSET"]
```

:::vi
## 3. Subquery và cách database thực thi chúng

**Subquery** là một câu `SELECT` lồng trong câu khác. Có thể đặt ở nhiều vị trí:

- **Scalar subquery**: trả về đúng một giá trị, dùng như một biểu thức. Nếu trả về nhiều hơn một dòng thì lỗi lúc chạy.
- **Subquery trong `FROM`** (derived table): coi kết quả như một bảng tạm, đọc ở bước 1.
- **Subquery với `IN` / `EXISTS`**: dùng để lọc ở bước 2.

**Subquery tương quan (correlated subquery)** là subquery tham chiếu tới cột của câu bên ngoài, ví dụ `WHERE o.customer_id = c.id`. Về mặt **logic**, nó được tính lại cho **từng dòng** bên ngoài: với 10.000 khách hàng là 10.000 lần chạy subquery. Nếu cột `orders.customer_id` có index, mỗi lần chỉ là một lần tra index, chấp nhận được; nếu không, mỗi lần là quét cả bảng `orders`.

Trên thực tế, optimizer hiện đại thường **viết lại** subquery thành phép join đặc biệt:

- `EXISTS` / `IN` trở thành **semi-join**: "giữ dòng bên trái nếu có *ít nhất một* dòng khớp bên phải", và dừng tìm ngay khi gặp dòng khớp đầu tiên. Khác với JOIN thường, semi-join không nhân bản dòng bên trái khi có nhiều dòng khớp.
- `NOT EXISTS` trở thành **anti-join**: "giữ dòng bên trái nếu *không có* dòng khớp nào".
- Semi/anti-join lại có thể chạy bằng nested loop với index, hash join, hoặc merge join tùy số lượng dòng, giống JOIN thường. Trong `EXPLAIN` của PostgreSQL bạn sẽ thấy các node như `Hash Semi Join` hay `Hash Anti Join`.

Không phải lúc nào việc viết lại cũng xảy ra (scalar subquery tương quan trong SELECT thường vẫn chạy theo từng dòng), nên khi query chậm, hãy đọc `EXPLAIN` thay vì đoán. Xem [Tối ưu query và EXPLAIN](#/backend/middle/query-optimization).
:::
:::en
## 3. Subqueries and how the database runs them

A **subquery** is a `SELECT` nested inside another statement. It can appear in several places:

- **Scalar subquery**: returns exactly one value and is used as an expression. Returning more than one row is a runtime error.
- **Subquery in `FROM`** (derived table): the result is treated as a temporary table, read in step 1.
- **Subquery with `IN` / `EXISTS`**: used for filtering in step 2.

A **correlated subquery** references columns of the outer query, e.g. `WHERE o.customer_id = c.id`. **Logically**, it's re-evaluated for **each** outer row: 10,000 customers means 10,000 subquery runs. If `orders.customer_id` is indexed, each run is a single index lookup, which is fine; if not, each run scans all of `orders`.

In practice, modern optimizers often **rewrite** subqueries into special joins:

- `EXISTS` / `IN` become a **semi-join**: "keep the left row if there's *at least one* matching right row", stopping at the first match. Unlike a regular JOIN, a semi-join never duplicates the left row when several rows match.
- `NOT EXISTS` becomes an **anti-join**: "keep the left row if there's *no* matching row".
- Semi/anti-joins can in turn run as nested loops with an index, hash joins or merge joins depending on row counts, like regular joins. In PostgreSQL's `EXPLAIN` you'll see nodes like `Hash Semi Join` or `Hash Anti Join`.

The rewrite doesn't always happen (a correlated scalar subquery in SELECT usually still runs per row), so when a query is slow, read `EXPLAIN` instead of guessing. See [Query optimization and EXPLAIN](#/backend/middle/query-optimization).
:::

```sql
-- Scalar subquery: orders above the overall average (uncorrelated: computed once)
SELECT id, total
FROM orders
WHERE total > (SELECT AVG(total) FROM orders);

-- Derived table: average order value per customer, then filter
SELECT customer_id, avg_total
FROM (
  SELECT customer_id, AVG(total) AS avg_total
  FROM orders
  GROUP BY customer_id
) t
WHERE avg_total > 1000000;

-- Correlated subquery: each customer's latest order date (logically once per customer)
SELECT c.id, c.name,
       (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_at
FROM customers c;
```

:::vi
### EXISTS, IN và cái bẫy NOT IN với NULL

`EXISTS` trả về true nếu subquery có **ít nhất một dòng**; nội dung SELECT bên trong không quan trọng (`SELECT 1` là quy ước). `IN` so sánh giá trị với một tập kết quả.

Với điều kiện **phủ định**, hãy dùng `NOT EXISTS` thay vì `NOT IN`. Lý do nằm ở **logic ba giá trị** của SQL: mọi phép so sánh với `NULL` cho kết quả `UNKNOWN`, không phải `TRUE` hay `FALSE`, và `WHERE` chỉ giữ dòng có điều kiện là `TRUE`. Database "mở" `NOT IN` như sau:

- `x NOT IN (1, 2, NULL)` nghĩa là `x <> 1 AND x <> 2 AND x <> NULL`.
- Với `x = 5`: `TRUE AND TRUE AND UNKNOWN`.
- Bảng chân trị của `AND`: `TRUE AND UNKNOWN` là `UNKNOWN`. Kết quả cuối là `UNKNOWN`, dòng bị loại.
- Với `x = 1`: `FALSE AND ...` là `FALSE`, dòng bị loại.

Vậy chỉ cần subquery trả về **một** `NULL`, `NOT IN` loại **mọi** dòng, và query trả về rỗng mà không báo lỗi gì. `NOT EXISTS` không có vấn đề này vì nó chỉ hỏi "có dòng nào thỏa `o.customer_id = c.id` không"; dòng có `customer_id` NULL không bao giờ thỏa điều kiện đó nên đơn giản là bị bỏ qua. Một cách tương đương là `LEFT JOIN ... WHERE right.id IS NULL` (anti-join viết tay).
:::
:::en
### EXISTS, IN and the NOT IN / NULL trap

`EXISTS` is true if the subquery returns **at least one row**; what's inside the inner SELECT doesn't matter (`SELECT 1` is the convention). `IN` compares a value against a result set.

For **negative** conditions, use `NOT EXISTS` instead of `NOT IN`. The reason is SQL's **three-valued logic**: any comparison with `NULL` yields `UNKNOWN`, neither `TRUE` nor `FALSE`, and `WHERE` keeps only rows whose condition is `TRUE`. The database "expands" `NOT IN` like this:

- `x NOT IN (1, 2, NULL)` means `x <> 1 AND x <> 2 AND x <> NULL`.
- For `x = 5`: `TRUE AND TRUE AND UNKNOWN`.
- From the `AND` truth table, `TRUE AND UNKNOWN` is `UNKNOWN`. The final result is `UNKNOWN`, so the row is dropped.
- For `x = 1`: `FALSE AND ...` is `FALSE`, also dropped.

So a **single** `NULL` from the subquery makes `NOT IN` drop **every** row, and the query silently returns nothing. `NOT EXISTS` doesn't have this problem because it only asks "is there a row with `o.customer_id = c.id`"; rows with a NULL `customer_id` never satisfy that and are simply ignored. An equivalent is `LEFT JOIN ... WHERE right.id IS NULL` (a hand-written anti-join).
:::

```sql
-- Customers who have never ordered
-- ✅ Safe
SELECT c.* FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

-- ✅ Equivalent anti-join
SELECT c.* FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;

-- ⚠️ Returns ZERO rows if any orders.customer_id is NULL
SELECT * FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);
```

:::vi
## 4. CTE (Common Table Expression)

**CTE** là một truy vấn có tên, khai báo bằng `WITH`, sống trong phạm vi một câu lệnh. Nó giúp chia query phức tạp thành từng bước có tên, đọc từ trên xuống như các biến trung gian, thay vì subquery lồng nhiều tầng phải đọc từ trong ra ngoài.

Về cách thực thi, database có hai lựa chọn với một CTE:

- **Inline**: thay tên CTE bằng định nghĩa của nó như một subquery, rồi tối ưu cả câu cùng lúc. Optimizer có thể đẩy điều kiện lọc của câu ngoài vào bên trong CTE và dùng index.
- **Materialize**: tính CTE một lần, lưu kết quả vào một bảng tạm trong bộ nhớ (hoặc đĩa nếu lớn), rồi đọc lại. Có lợi khi CTE tốn kém và được tham chiếu nhiều lần; có hại khi câu ngoài chỉ cần vài dòng mà CTE phải tính hết hàng triệu dòng trước.

Lưu ý phiên bản: trước PostgreSQL 12, CTE luôn được **materialize**, đóng vai trò như một "hàng rào tối ưu". Từ PostgreSQL 12, CTE không đệ quy, không có tác dụng phụ và chỉ được tham chiếu một lần sẽ được **inline**; có thể ép hành vi bằng `MATERIALIZED` / `NOT MATERIALIZED`. MySQL hỗ trợ CTE từ bản 8.0 và optimizer của nó cũng tự chọn giữa hai cách.
:::
:::en
## 4. CTEs (Common Table Expressions)

A **CTE** is a named query declared with `WITH` that lives for the duration of one statement. It splits a complex query into named steps read top to bottom like intermediate variables, instead of nested subqueries read inside out.

For execution, the database has two options for a CTE:

- **Inline**: substitute the CTE's definition as a subquery and optimize the whole statement together. The optimizer can push the outer query's filters into the CTE and use indexes.
- **Materialize**: compute the CTE once, store the result in a temporary table in memory (or on disk if large), and read it back. Good when the CTE is expensive and referenced several times; bad when the outer query needs only a few rows but the CTE must first compute millions.

Version note: before PostgreSQL 12, CTEs were always **materialized**, acting as an "optimization fence". Since PostgreSQL 12, non-recursive CTEs without side effects that are referenced once are **inlined**; you can force the behaviour with `MATERIALIZED` / `NOT MATERIALIZED`. MySQL supports CTEs since 8.0, and its optimizer also chooses between the two approaches.
:::

```sql
-- Monthly revenue, then month-over-month growth, in readable steps
WITH monthly AS (
  SELECT date_trunc('month', created_at) AS month, SUM(total) AS revenue
  FROM orders
  GROUP BY 1
),
with_prev AS (
  SELECT month, revenue,
         LAG(revenue) OVER (ORDER BY month) AS prev_revenue
  FROM monthly
)
SELECT month, revenue, prev_revenue,
       ROUND(100.0 * (revenue - prev_revenue) / NULLIF(prev_revenue, 0), 1) AS growth_pct
FROM with_prev
ORDER BY month;
-- MySQL: use DATE_FORMAT(created_at, '%Y-%m-01') instead of date_trunc
```

:::vi
## 5. CTE đệ quy: chạy từng vòng như thế nào

**CTE đệ quy** (`WITH RECURSIVE`) dùng cho dữ liệu dạng cây hoặc đồ thị: sơ đồ tổ chức, danh mục lồng nhau, comment trả lời comment. Nó gồm hai phần nối bằng `UNION ALL`: phần **neo** (anchor, điểm bắt đầu) và phần **đệ quy** (join với kết quả của vòng trước). Chữ "đệ quy" dễ gây hiểu lầm; thực ra database chạy nó như một **vòng lặp**:

1. Chạy phần neo. Kết quả đưa vào **kết quả cuối** và vào một **bảng làm việc** (working table).
2. Chạy phần đệ quy, trong đó tên CTE chỉ trỏ tới **bảng làm việc**, tức là *chỉ những dòng mới của vòng trước*, không phải toàn bộ kết quả.
3. Dòng sinh ra ở bước 2 được thêm vào kết quả cuối và **thay thế** bảng làm việc.
4. Lặp lại bước 2 và 3 cho tới khi bảng làm việc rỗng.

Theo dõi với dữ liệu: nhân viên 1 là sếp; 2 và 3 báo cáo cho 1; 4 báo cáo cho 2; 5 báo cáo cho 4.

| Vòng / Iteration | Bảng làm việc / Working table | Kết quả cuối / Final result |
|---|---|---|
| Neo / Anchor (`manager_id = 1`) | 2, 3 (depth 1) | 2, 3 |
| 1 (`manager_id IN (2, 3)`) | 4 (depth 2) | 2, 3, 4 |
| 2 (`manager_id IN (4)`) | 5 (depth 3) | 2, 3, 4, 5 |
| 3 (`manager_id IN (5)`) | rỗng / empty, dừng / stop | 2, 3, 4, 5 |

Cơ chế này giải thích cái bẫy **chu trình**: nếu dữ liệu sai khiến 5 quản lý 2, vòng 3 lại sinh ra 2, rồi 4, rồi 5… bảng làm việc không bao giờ rỗng. Cách phòng: giới hạn độ sâu, lưu đường đi (mảng id đã thăm) và dừng khi gặp lại, hoặc dùng `UNION` thay vì `UNION ALL` (bỏ dòng trùng hoàn toàn, chỉ có tác dụng khi các cột giống hệt nhau, nên không dùng được nếu có cột `depth`). PostgreSQL 14 có thêm mệnh đề `CYCLE` để phát hiện chu trình; MySQL giới hạn số vòng bằng biến `cte_max_recursion_depth`. Sơ đồ dưới vẽ lại vòng lặp.
:::
:::en
## 5. Recursive CTEs: how they run iteration by iteration

A **recursive CTE** (`WITH RECURSIVE`) handles tree- or graph-shaped data: org charts, nested categories, comment threads. It has two parts joined by `UNION ALL`: the **anchor** (the starting point) and the **recursive part** (joined against the previous iteration's result). "Recursive" is misleading; the database actually runs it as a **loop**:

1. Run the anchor. Its rows go into the **final result** and into a **working table**.
2. Run the recursive part, where the CTE's name refers only to the **working table**, i.e. *only the previous iteration's new rows*, not the whole result.
3. Rows produced in step 2 are appended to the final result and **replace** the working table.
4. Repeat steps 2 and 3 until the working table is empty.

Follow it with this data: employee 1 is the boss; 2 and 3 report to 1; 4 reports to 2; 5 reports to 4.

| Vòng / Iteration | Bảng làm việc / Working table | Kết quả cuối / Final result |
|---|---|---|
| Neo / Anchor (`manager_id = 1`) | 2, 3 (depth 1) | 2, 3 |
| 1 (`manager_id IN (2, 3)`) | 4 (depth 2) | 2, 3, 4 |
| 2 (`manager_id IN (4)`) | 5 (depth 3) | 2, 3, 4, 5 |
| 3 (`manager_id IN (5)`) | rỗng / empty, dừng / stop | 2, 3, 4, 5 |

This mechanism explains the **cycle** trap: if bad data makes 5 the manager of 2, iteration 3 produces 2 again, then 4, then 5… and the working table never empties. Defences: cap the depth, track the path (an array of visited ids) and stop on a repeat, or use `UNION` instead of `UNION ALL` (which removes fully duplicate rows, so it only helps when all columns are identical and won't work with a `depth` column). PostgreSQL 14 added a `CYCLE` clause for cycle detection; MySQL caps iterations with the `cte_max_recursion_depth` variable. The diagram below redraws the loop.
:::

```mermaid
flowchart TD
    A["Run anchor query"] --> B["Append rows to final result"]
    B --> C["Working table = rows just produced"]
    C --> D{"Working table empty?"}
    D -- yes --> E["Return final result"]
    D -- no --> F["Run recursive part joined only to working table"]
    F --> B
```

```sql
-- Everyone under manager 1, with depth and path (path also detects cycles)
WITH RECURSIVE subordinates AS (
  SELECT id, name, manager_id, 1 AS depth, ARRAY[id] AS path
  FROM employees
  WHERE manager_id = 1                           -- anchor

  UNION ALL

  SELECT e.id, e.name, e.manager_id, s.depth + 1, s.path || e.id
  FROM employees e
  JOIN subordinates s ON e.manager_id = s.id      -- recursive step: s = previous iteration only
  WHERE NOT e.id = ANY(s.path)                    -- stop if we've seen this id on this path
    AND s.depth < 20                              -- extra safety limit
)
SELECT * FROM subordinates ORDER BY depth, name;
-- ARRAY and || are PostgreSQL; in MySQL build the path as a string with CONCAT
```

:::vi
## 6. Window function: tính trên nhóm mà không gộp dòng

**Window function** tính toán trên một "cửa sổ" các dòng liên quan tới dòng hiện tại, nhưng **không gộp các dòng lại** như `GROUP BY`. Mỗi dòng vẫn giữ nguyên, chỉ có thêm một cột kết quả. Đây là điểm khác biệt quan trọng nhất cần nói được trong phỏng vấn.

Cú pháp: `hàm(...) OVER (PARTITION BY ... ORDER BY ... [frame])`
- **`PARTITION BY`**: chia dòng thành các nhóm, hàm tính riêng trong từng nhóm (giống `GROUP BY` nhưng không gộp).
- **`ORDER BY`**: thứ tự các dòng trong mỗi nhóm, cần cho xếp hạng và cộng dồn.
- **Frame** (`ROWS BETWEEN ...`): phạm vi dòng tính toán so với dòng hiện tại, ví dụ 7 dòng gần nhất.

Các nhóm hàm hay dùng:
- **Xếp hạng**: `ROW_NUMBER()`, `RANK()`, `DENSE_RANK()`, `NTILE(n)`.
- **Truy cập dòng khác**: `LAG(col, n)`, `LEAD(col, n)`, `FIRST_VALUE`, `LAST_VALUE`.
- **Hàm tổng hợp dùng như window**: `SUM`, `AVG`, `COUNT`, `MIN`, `MAX` kèm `OVER`.

**Database thực thi window function thế nào?** Với `SUM(total) OVER (PARTITION BY customer_id ORDER BY created_at)`:

1. Lấy tập dòng sau bước WHERE/GROUP BY/HAVING (mục 2).
2. **Sắp xếp** theo `(customer_id, created_at)`: các dòng cùng partition nằm liền nhau, đúng thứ tự trong partition. Nếu có index `(customer_id, created_at)` và kế hoạch đọc theo index đó, bước sắp xếp có thể được bỏ qua.
3. **Quét một lượt** từ trên xuống, giữ trạng thái (ví dụ tổng đang cộng). Mỗi khi `customer_id` đổi, trạng thái được đặt lại vì đã sang partition mới.
4. Với mỗi dòng, ghi giá trị hàm vào cột mới, rồi tiếp tục.

Vì chỉ cần sắp xếp một lần rồi quét tuần tự, window function thường nhanh hơn nhiều so với correlated subquery làm cùng việc (mỗi dòng một lần tra). Bảng dưới theo dõi bước 3:

| customer_id | created_at | total | Trạng thái / State | SUM OVER |
|---|---|---|---|---|
| 1 | 01-03 | 100 | partition mới, đặt lại / new partition, reset: 100 | 100 |
| 1 | 01-07 | 50 | 100 + 50 | 150 |
| 1 | 01-09 | 30 | 150 + 30 | 180 |
| 2 | 01-02 | 200 | partition mới, đặt lại / new partition, reset: 200 | 200 |
| 2 | 01-05 | 70 | 200 + 70 | 270 |

Window function được tính **sau** `WHERE`, `GROUP BY` và `HAVING`, nên **không dùng được trực tiếp trong `WHERE`**. Muốn lọc theo kết quả của nó phải bọc trong subquery hoặc CTE.
:::
:::en
## 6. Window functions: computing over groups without collapsing rows

A **window function** computes over a "window" of rows related to the current row, but **doesn't collapse rows** like `GROUP BY`. Every row stays; it just gains a result column. That's the most important distinction to articulate in an interview.

Syntax: `function(...) OVER (PARTITION BY ... ORDER BY ... [frame])`
- **`PARTITION BY`**: splits rows into groups and computes separately within each (like `GROUP BY` without collapsing).
- **`ORDER BY`**: the order within each group, needed for ranking and running totals.
- **Frame** (`ROWS BETWEEN ...`): the range of rows relative to the current row, e.g. the last 7 rows.

Commonly used function families:
- **Ranking**: `ROW_NUMBER()`, `RANK()`, `DENSE_RANK()`, `NTILE(n)`.
- **Accessing other rows**: `LAG(col, n)`, `LEAD(col, n)`, `FIRST_VALUE`, `LAST_VALUE`.
- **Aggregates as windows**: `SUM`, `AVG`, `COUNT`, `MIN`, `MAX` with `OVER`.

**How does the database execute a window function?** For `SUM(total) OVER (PARTITION BY customer_id ORDER BY created_at)`:

1. Take the rows left after WHERE/GROUP BY/HAVING (section 2).
2. **Sort** by `(customer_id, created_at)`: rows of the same partition become adjacent, in order within the partition. With an index on `(customer_id, created_at)` and a plan that reads through it, the sort can be skipped.
3. **Scan once** top to bottom, keeping state (e.g. the running sum). Whenever `customer_id` changes, the state resets because a new partition began.
4. For each row, write the function's value into the new column and move on.

Since it sorts once and scans sequentially, a window function is usually much faster than a correlated subquery doing the same job (one lookup per row). The table below tracks step 3:

| customer_id | created_at | total | Trạng thái / State | SUM OVER |
|---|---|---|---|---|
| 1 | 01-03 | 100 | partition mới, đặt lại / new partition, reset: 100 | 100 |
| 1 | 01-07 | 50 | 100 + 50 | 150 |
| 1 | 01-09 | 30 | 150 + 30 | 180 |
| 2 | 01-02 | 200 | partition mới, đặt lại / new partition, reset: 200 | 200 |
| 2 | 01-05 | 70 | 200 + 70 | 270 |

Window functions are computed **after** `WHERE`, `GROUP BY` and `HAVING`, so they **can't be used directly in `WHERE`**. To filter on one, wrap it in a subquery or CTE.
:::

:::vi
### ROW_NUMBER, RANK, DENSE_RANK khác nhau thế nào?

Ba hàm chỉ khác nhau khi có **giá trị bằng nhau** (gọi là "tie"). Với lương 900, 800, 800, 700:
:::
:::en
### How do ROW_NUMBER, RANK and DENSE_RANK differ?

The three only differ when there are **equal values** ("ties"). With salaries 900, 800, 800, 700:
:::

| salary | ROW_NUMBER | RANK | DENSE_RANK |
|---|---|---|---|
| 900 | 1 | 1 | 1 |
| 800 | 2 | 2 | 2 |
| 800 | 3 | 2 | 2 |
| 700 | 4 | 4 | 3 |

:::vi
- `ROW_NUMBER`: luôn đánh số liên tục, không trùng. Với giá trị bằng nhau, thứ tự giữa chúng phụ thuộc vào thứ tự dòng sau bước sắp xếp, vốn **không xác định** nếu `ORDER BY` không đủ để phân biệt. Chạy hai lần có thể cho hai kết quả khác nhau, nên hãy thêm cột phá thế hòa như `id`.
- `RANK`: bằng nhau thì cùng hạng, hạng tiếp theo **bị nhảy** (1, 2, 2, 4), như xếp hạng thi đấu: hạng = 1 + số dòng đứng trước có giá trị lớn hơn.
- `DENSE_RANK`: bằng nhau thì cùng hạng, **không nhảy** (1, 2, 2, 3): hạng = 1 + số *giá trị khác nhau* lớn hơn.
:::
:::en
- `ROW_NUMBER`: always numbers consecutively without duplicates. Among equal values, their relative order depends on row order after sorting, which is **undefined** if `ORDER BY` can't tell them apart. Two runs can give different results, so add a tie-breaker column such as `id`.
- `RANK`: ties share a rank and the next rank **skips** (1, 2, 2, 4), like a competition: rank = 1 + number of rows ahead with a greater value.
- `DENSE_RANK`: ties share a rank with **no gap** (1, 2, 2, 3): rank = 1 + number of *distinct* greater values.
:::

```sql
-- Top 3 most recent orders per customer (classic "top-N per group")
SELECT *
FROM (
  SELECT o.*,
         ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC, id DESC) AS rn
  FROM orders o
) t
WHERE rn <= 3;

-- Running total and 7-day moving average of daily revenue
WITH daily AS (
  SELECT created_at::date AS day, SUM(total) AS revenue
  FROM orders GROUP BY 1
)
SELECT day, revenue,
       SUM(revenue) OVER (ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total,
       AVG(revenue) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS avg_7d
FROM daily;

-- Each employee's salary vs. their department average (no GROUP BY collapse)
SELECT name, department_id, salary,
       AVG(salary) OVER (PARTITION BY department_id) AS dept_avg,
       salary - AVG(salary) OVER (PARTITION BY department_id) AS diff_from_avg
FROM employees;
```

:::vi
### Frame: ROWS khác RANGE ở đâu

Frame quyết định *những dòng nào* trong partition được đưa vào phép tính cho dòng hiện tại. Khi có `ORDER BY` mà không khai báo frame, frame mặc định là `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. Khác biệt:

- **`ROWS`** đếm theo **vị trí vật lý**: "từ dòng đầu tới đúng dòng này".
- **`RANGE`** đếm theo **giá trị** của cột `ORDER BY`: "từ đầu tới mọi dòng có giá trị `ORDER BY` *bằng* dòng này". Các dòng cùng giá trị (gọi là **peer**) luôn được tính chung.

Ví dụ ba đơn hàng, hai đơn cùng ngày 01-05:

| created_at | total | SUM, frame RANGE mặc định / default RANGE | SUM, frame ROWS |
|---|---|---|---|
| 01-03 | 100 | 100 | 100 |
| 01-05 | 50 | 230 (gồm cả dòng dưới / includes the next row) | 150 |
| 01-05 | 80 | 230 | 230 |

Với `RANGE`, tổng cộng dồn "nhảy" một lúc cho các dòng trùng ngày, điều thường không ai mong đợi. Nếu muốn cộng từng dòng, khai báo `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` (và thêm cột phá thế hòa vào `ORDER BY` để thứ tự giữa các peer xác định). Tương tự, `LAST_VALUE` với frame mặc định trả về dòng cuối của frame, tức là dòng hiện tại (hoặc peer cuối của nó), chứ không phải dòng cuối nhóm; muốn lấy dòng cuối nhóm phải dùng `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`.
:::
:::en
### Frames: where ROWS and RANGE differ

The frame decides *which rows* of the partition feed the computation for the current row. With `ORDER BY` and no explicit frame, the default is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`. The difference:

- **`ROWS`** counts by **physical position**: "from the first row up to exactly this row".
- **`RANGE`** counts by the **value** of the `ORDER BY` column: "from the start up to every row whose `ORDER BY` value *equals* this row's". Rows with the same value (**peers**) are always included together.

Example with three orders, two on 01-05:

| created_at | total | SUM, frame RANGE mặc định / default RANGE | SUM, frame ROWS |
|---|---|---|---|
| 01-03 | 100 | 100 | 100 |
| 01-05 | 50 | 230 (gồm cả dòng dưới / includes the next row) | 150 |
| 01-05 | 80 | 230 | 230 |

With `RANGE`, the running total "jumps" at once for same-day rows, which is rarely what anyone expects. For a row-by-row sum, declare `ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` (and add a tie-breaker to `ORDER BY` so peer order is deterministic). Likewise, `LAST_VALUE` with the default frame returns the last row of the frame, i.e. the current row (or its last peer), not the last row of the partition; to get that, use `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`.
:::

:::vi
## 7. Thực tế: chọn công cụ nào?

- **Subquery** cho điều kiện ngắn gọn, đặc biệt là `EXISTS` / `NOT EXISTS`.
- **CTE** khi query có nhiều bước, hoặc cần đệ quy. Đặt tên CTE rõ nghĩa như đặt tên biến.
- **Window function** khi cần xếp hạng, so sánh với dòng trước/sau, cộng dồn, hoặc so sánh một dòng với tổng thể nhóm mà vẫn giữ chi tiết từng dòng.
- **Index vẫn quan trọng**: window function với `PARTITION BY customer_id ORDER BY created_at` hưởng lợi từ index `(customer_id, created_at)` vì tránh được bước sắp xếp (mục 6, bước 2). Subquery tương quan và `NOT EXISTS` cần index trên cột được so khớp. Xem [Index trong cơ sở dữ liệu](#/backend/middle/database-indexing).
- **Top-N mỗi nhóm có cách khác**: PostgreSQL có `DISTINCT ON` (lấy 1 dòng mỗi nhóm) và `LATERAL JOIN` (lấy N dòng mỗi nhóm). `ROW_NUMBER` phải đánh số *mọi* dòng rồi mới lọc; `LATERAL` với index có thể chỉ đọc N dòng cho mỗi nhóm, nên nhanh hơn khi mỗi nhóm có rất nhiều dòng và số nhóm không quá lớn.
- **ORM**: các truy vấn này thường không biểu diễn đẹp bằng ORM. Hầu hết ORM cho phép viết raw SQL có tham số; dùng nó thay vì xử lý dữ liệu trong vòng lặp ở ứng dụng. Xem [ORM](#/backend/junior/orm).
:::
:::en
## 7. In practice: which tool when?

- **Subqueries** for concise conditions, especially `EXISTS` / `NOT EXISTS`.
- **CTEs** for multi-step queries or recursion. Name CTEs as carefully as variables.
- **Window functions** for ranking, comparing with previous/next rows, running totals, or comparing a row with its group while keeping row detail.
- **Indexes still matter**: a window with `PARTITION BY customer_id ORDER BY created_at` benefits from an index on `(customer_id, created_at)` because it avoids the sort (section 6, step 2). Correlated subqueries and `NOT EXISTS` need an index on the matched column. See [Database indexing](#/backend/middle/database-indexing).
- **Top-N per group has alternatives**: PostgreSQL has `DISTINCT ON` (one row per group) and `LATERAL JOIN` (N rows per group). `ROW_NUMBER` must number *every* row before filtering; `LATERAL` with an index can read just N rows per group, so it's faster when groups are large and there aren't too many of them.
- **ORMs**: these queries rarely look nice in an ORM. Most ORMs allow parameterized raw SQL; use it instead of looping over data in the application. See [ORMs](#/backend/junior/orm).
:::

:::vi
## 8. Lỗi hay gặp

- Dùng `NOT IN` với subquery có thể chứa `NULL`, nhận kết quả rỗng mà không biết.
- Dùng window function hoặc alias của SELECT trong `WHERE` thay vì bọc trong subquery/CTE.
- Dùng `ROW_NUMBER` khi đề bài cần xử lý giá trị bằng nhau (ví dụ "lương cao thứ hai" khi có nhiều người cùng lương cao nhất), phải dùng `DENSE_RANK`.
- `ORDER BY` trong `OVER` không xác định (trùng giá trị), nên kết quả `ROW_NUMBER` thay đổi giữa các lần chạy. Thêm cột phá thế hòa như `id`.
- Quên frame mặc định là `RANGE`, nên tổng cộng dồn và `LAST_VALUE` cho kết quả lạ khi có giá trị trùng.
- Scalar subquery trả về nhiều dòng gây lỗi runtime.
- CTE đệ quy không có điều kiện dừng khi dữ liệu có chu trình.
- Correlated subquery trên cột không có index, khiến mỗi dòng ngoài là một lần quét bảng.
:::
:::en
## 8. Common mistakes

- Using `NOT IN` with a subquery that may return `NULL`, silently getting an empty result.
- Using a window function or a SELECT alias in `WHERE` instead of wrapping in a subquery/CTE.
- Using `ROW_NUMBER` when ties matter (e.g. "second-highest salary" when several people share the top salary); use `DENSE_RANK`.
- A non-deterministic `ORDER BY` inside `OVER` (ties), so `ROW_NUMBER` results change between runs. Add a tie-breaker like `id`.
- Forgetting the default frame is `RANGE`, so running totals and `LAST_VALUE` behave strangely with duplicate values.
- A scalar subquery returning multiple rows, causing a runtime error.
- A recursive CTE without a stop condition on cyclic data.
- A correlated subquery on an unindexed column, making each outer row a table scan.
:::

:::vi
## 9. Câu hỏi phỏng vấn
:::
:::en
## 9. Interview questions
:::

<details>
<summary>Q1. Tìm mức lương cao thứ hai trong bảng employees / Find the second-highest salary in employees</summary>

```sql
-- DENSE_RANK handles ties: if two people earn the top salary, we still get the next distinct value
SELECT DISTINCT salary
FROM (
  SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS rnk
  FROM employees
) t
WHERE rnk = 2;

-- Without window functions
SELECT MAX(salary) FROM employees
WHERE salary < (SELECT MAX(salary) FROM employees);
```

:::vi
Điểm mấu chốt là xử lý giá trị trùng. Nếu dùng `ORDER BY salary DESC LIMIT 1 OFFSET 1` mà hai người cùng lương cao nhất, kết quả lại là chính mức lương cao nhất. `DENSE_RANK` xếp hạng theo giá trị khác nhau nên hạng 2 luôn là mức lương thứ hai. Phải bọc trong subquery vì window function được tính sau `WHERE`, không lọc trực tiếp được. Cách dùng `MAX` với subquery cũng đúng và trả về `NULL` nếu không có lương thứ hai. Muốn mở rộng thành "lương cao thứ hai của mỗi phòng ban" chỉ cần thêm `PARTITION BY department_id`.
:::
:::en
The key is handling ties. With `ORDER BY salary DESC LIMIT 1 OFFSET 1`, if two people share the top salary, you get the top salary again. `DENSE_RANK` ranks distinct values, so rank 2 is always the second salary. It must be wrapped in a subquery because window functions are computed after `WHERE` and can't be filtered directly. The `MAX` approach is also correct and returns `NULL` if there's no second salary. To extend it to "second-highest salary per department", just add `PARTITION BY department_id`.
:::

</details>

<details>
<summary>Q2. Window function khác GROUP BY thế nào? / How do window functions differ from GROUP BY?</summary>

:::vi
`GROUP BY` gộp nhiều dòng thành một dòng mỗi nhóm, nên mất chi tiết từng dòng; muốn hiển thị lương từng nhân viên cùng lương trung bình phòng ban thì phải join lại. Window function tính trên một nhóm dòng nhưng giữ nguyên mọi dòng, chỉ thêm một cột kết quả. Ví dụ `AVG(salary) OVER (PARTITION BY department_id)` cho mỗi nhân viên kèm trung bình phòng ban của họ. Bên dưới, database sắp xếp theo partition và order rồi quét một lượt, đặt lại trạng thái mỗi khi sang partition mới. Ngoài ra window function có thứ tự và frame, nên làm được xếp hạng, cộng dồn, so sánh với dòng trước, những thứ `GROUP BY` không làm được. Window function được tính sau `GROUP BY`, nên hai thứ có thể dùng cùng nhau.
:::
:::en
`GROUP BY` collapses rows into one per group, losing row detail; to show each employee's salary alongside the department average you'd have to join back. A window function computes over a group of rows but keeps every row, adding a result column. For example `AVG(salary) OVER (PARTITION BY department_id)` gives each employee their department's average. Underneath, the database sorts by partition and order and scans once, resetting state at each new partition. Window functions also have ordering and frames, enabling ranking, running totals and comparisons with previous rows, which `GROUP BY` can't do. They're computed after `GROUP BY`, so the two can be combined.
:::

</details>

<details>
<summary>Q3. Dự đoán kết quả: vì sao query này trả về rỗng? / Predict the output: why does this return no rows?</summary>

```sql
-- orders.customer_id contains values 1, 2 and one NULL (guest checkout)
SELECT name FROM customers WHERE id NOT IN (SELECT customer_id FROM orders);
```

:::vi
Query trả về **rỗng** dù có khách hàng chưa đặt hàng. `id NOT IN (1, 2, NULL)` tương đương `id <> 1 AND id <> 2 AND id <> NULL`. So sánh với `NULL` cho kết quả `UNKNOWN`; với khách id 5, biểu thức là `TRUE AND TRUE AND UNKNOWN`, tức `UNKNOWN`, và `WHERE` chỉ giữ dòng có kết quả `TRUE`. Vậy mọi dòng đều bị loại. Sửa bằng `NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`, vì dòng có `customer_id` NULL không bao giờ khớp điều kiện bằng nên chỉ bị bỏ qua; hoặc thêm `WHERE customer_id IS NOT NULL` vào subquery. Em thường mặc định dùng `NOT EXISTS` để tránh hẳn bẫy này.
:::
:::en
The query returns **no rows** even though some customers never ordered. `id NOT IN (1, 2, NULL)` means `id <> 1 AND id <> 2 AND id <> NULL`. Comparing with `NULL` yields `UNKNOWN`; for customer 5 the expression is `TRUE AND TRUE AND UNKNOWN`, which is `UNKNOWN`, and `WHERE` keeps only `TRUE` rows. So every row is dropped. Fix it with `NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`, since rows with a NULL `customer_id` never satisfy the equality and are just ignored; or add `WHERE customer_id IS NOT NULL` to the subquery. I default to `NOT EXISTS` to avoid the trap entirely.
:::

</details>

<details>
<summary>Q4. CTE có làm query nhanh hơn không? / Do CTEs make queries faster?</summary>

:::vi
Mục đích chính của CTE là dễ đọc, không phải hiệu năng. Database có thể inline CTE như subquery và tối ưu cả câu, hoặc materialize nó thành bảng tạm. Trước PostgreSQL 12, CTE luôn được materialize nên đôi khi làm chậm vì optimizer không đẩy được điều kiện lọc của câu ngoài vào trong, phải tính toàn bộ CTE trước. Từ PostgreSQL 12, CTE đơn giản chỉ dùng một lần được inline, nên hiệu năng thường tương đương subquery. Materialize lại có lợi khi CTE tốn kém và được tham chiếu nhiều lần. Câu trả lời đúng là: đọc `EXPLAIN` để biết, và dùng `MATERIALIZED` / `NOT MATERIALIZED` khi cần điều khiển.
:::
:::en
A CTE's main purpose is readability, not performance. The database can inline it as a subquery and optimize the whole statement, or materialize it into a temporary table. Before PostgreSQL 12, CTEs were always materialized, which sometimes hurt because the optimizer couldn't push the outer query's filters inside and had to compute the whole CTE first. Since PostgreSQL 12, simple CTEs referenced once are inlined, so performance usually matches a subquery. Materializing helps when the CTE is expensive and referenced multiple times. The right answer: read `EXPLAIN`, and use `MATERIALIZED` / `NOT MATERIALIZED` when you need control.
:::

</details>

<details>
<summary>Q5. CTE đệ quy hoạt động thế nào? Điều gì xảy ra nếu dữ liệu có chu trình? / How does a recursive CTE work, and what happens with cyclic data?</summary>

:::vi
Database chạy CTE đệ quy như một vòng lặp. Đầu tiên chạy phần neo, kết quả đưa vào kết quả cuối và vào bảng làm việc. Sau đó chạy phần đệ quy, trong đó tên CTE chỉ trỏ tới bảng làm việc, tức những dòng mới của vòng trước; dòng sinh ra được thêm vào kết quả và thay thế bảng làm việc. Lặp lại cho tới khi bảng làm việc rỗng. Nếu dữ liệu có chu trình, ví dụ A quản lý B và B quản lý A, mỗi vòng lại sinh ra dòng mới nên bảng làm việc không bao giờ rỗng và query chạy mãi hoặc tới giới hạn của database. Cách phòng là lưu đường đi đã thăm và dừng khi gặp lại, giới hạn độ sâu, hoặc dùng mệnh đề `CYCLE` từ PostgreSQL 14.
:::
:::en
The database runs a recursive CTE as a loop. First it runs the anchor; its rows go into the final result and the working table. Then it runs the recursive part, where the CTE's name refers only to the working table, i.e. the previous iteration's new rows; the produced rows are appended to the result and replace the working table. This repeats until the working table is empty. With cyclic data, say A manages B and B manages A, every iteration produces new rows, so the working table never empties and the query runs forever or until a database limit. Defences: track the visited path and stop on repeats, cap the depth, or use the `CYCLE` clause available since PostgreSQL 14.
:::

</details>

<details>
<summary>Q6. Tính số khách hàng mới mỗi tháng (lần đặt hàng đầu tiên) / Count new customers per month (first order)</summary>

```sql
WITH first_orders AS (
  SELECT customer_id, MIN(created_at) AS first_at
  FROM orders
  GROUP BY customer_id
)
SELECT date_trunc('month', first_at) AS month, COUNT(*) AS new_customers
FROM first_orders
GROUP BY 1
ORDER BY 1;
```

:::vi
Ý tưởng là tách làm hai bước: trước tiên tìm ngày đặt hàng đầu tiên của mỗi khách bằng `MIN` theo `customer_id`, sau đó đếm theo tháng của ngày đó. CTE giúp hai bước tách bạch và dễ đọc. Cũng có thể dùng `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at, id)` rồi lấy dòng `rn = 1` nếu cần thêm thông tin của đơn hàng đầu tiên, như giá trị đơn, vì `GROUP BY` với `MIN` chỉ cho ngày, không cho các cột khác của dòng đó.
:::
:::en
The idea is two steps: first find each customer's first order date with `MIN` per `customer_id`, then count by the month of that date. The CTE keeps the steps separate and readable. You could also use `ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at, id)` and take `rn = 1` if you need more details of the first order, such as its value, because `GROUP BY` with `MIN` gives only the date, not the other columns of that row.
:::

</details>

:::vi
## 10. Tóm tắt

- Database xử lý SELECT theo thứ tự logic FROM, WHERE, GROUP BY, HAVING, window, SELECT, DISTINCT, ORDER BY, LIMIT; thứ tự này giải thích vì sao không lọc window function trong `WHERE`.
- Subquery tương quan về logic chạy theo từng dòng; optimizer thường viết lại `EXISTS`/`NOT EXISTS` thành semi-join/anti-join.
- Dùng `NOT EXISTS` thay `NOT IN`: một `NULL` khiến `NOT IN` thành `UNKNOWN` cho mọi dòng.
- CTE chia query thành các bước có tên, có thể được inline hoặc materialize; CTE đệ quy là vòng lặp trên bảng làm việc cho tới khi rỗng.
- Window function sắp xếp theo partition và order rồi quét một lượt, giữ nguyên mọi dòng.
- `ROW_NUMBER` / `RANK` / `DENSE_RANK` chỉ khác nhau khi có giá trị trùng; frame mặc định là `RANGE`, dùng `ROWS` khi muốn tính từng dòng.
- Đẩy việc tính toán xuống database thay vì lặp trong ứng dụng, và kiểm tra bằng `EXPLAIN`.
:::
:::en
## 10. Summary

- Databases process SELECT in the logical order FROM, WHERE, GROUP BY, HAVING, window, SELECT, DISTINCT, ORDER BY, LIMIT; this explains why window functions can't be filtered in `WHERE`.
- Correlated subqueries logically run per row; optimizers often rewrite `EXISTS`/`NOT EXISTS` into semi-joins/anti-joins.
- Use `NOT EXISTS` instead of `NOT IN`: one `NULL` makes `NOT IN` `UNKNOWN` for every row.
- CTEs split queries into named steps and may be inlined or materialized; a recursive CTE is a loop over a working table until it's empty.
- Window functions sort by partition and order, then scan once, keeping every row.
- `ROW_NUMBER` / `RANK` / `DENSE_RANK` differ only on ties; the default frame is `RANGE`, use `ROWS` for row-by-row computation.
- Push computation into the database instead of looping in the application, and verify with `EXPLAIN`.
:::
