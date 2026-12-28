---
title_vi: "SQL cơ bản: SELECT, JOIN, GROUP BY"
title_en: "SQL basics: SELECT, JOIN, GROUP BY"
summary_vi: SQL là kỹ năng mà gần như mọi buổi phỏng vấn backend đều kiểm tra. Bài này giải thích database xử lý một câu query ra sao, đi từng mệnh đề theo thứ tự logic FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY với bảng dữ liệu trung gian sau mỗi bước, cách JOIN ghép dòng, logic ba giá trị của NULL, cách GROUP BY tính tổng hợp, và các bẫy kinh điển.
summary_en: SQL is tested in almost every backend interview. This explains how a database processes a query, walks clause by clause through the logical order FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY with the intermediate rows after each step, how JOINs pair rows, NULL's three-valued logic, how GROUP BY computes aggregates, and the classic traps.
tags: sql, database, postgresql, mysql, interview
---

:::vi
## 1. SQL là gì và database làm gì với một câu query

**SQL** (Structured Query Language) là ngôn ngữ để làm việc với **cơ sở dữ liệu quan hệ** như PostgreSQL, MySQL, SQL Server, Oracle, SQLite. Dữ liệu được lưu trong **bảng** (table); mỗi bảng có các **cột** (column) với kiểu dữ liệu cố định và các **dòng** (row), mỗi dòng là một bản ghi. Mô hình quan hệ coi mỗi bảng là một **tập hợp dòng**: về nguyên tắc các dòng không có thứ tự, và mọi câu query đều nhận vào các tập dòng rồi trả ra một tập dòng mới. Ý tưởng "bảng vào, bảng ra" này là chìa khóa để hiểu mọi phần còn lại của bài.

SQL là ngôn ngữ **khai báo** (declarative): bạn mô tả *muốn lấy gì*, còn database tự quyết định *lấy thế nào*. So với việc tự viết vòng lặp trong code, điều này có lợi lớn: database biết bảng to bao nhiêu, có index nào, dữ liệu phân bố ra sao, nên nó thường chọn được cách chạy tốt hơn bạn tự viết. Khi dữ liệu thay đổi (bảng từ 1.000 dòng lên 10 triệu dòng), cùng một câu SQL có thể được chạy theo cách khác mà bạn không phải sửa code.

Khi bạn gửi một câu query, database đi qua các bước sau (tên gọi khác nhau giữa các hệ quản trị, nhưng ý tưởng giống nhau):

1. **Parse:** kiểm tra cú pháp, biến chuỗi SQL thành một cây cú pháp. Viết sai từ khóa thì lỗi ở bước này.
2. **Analyze (bind):** tra cứu tên bảng, tên cột trong catalog (danh mục cấu trúc của database), kiểm tra kiểu dữ liệu và quyền truy cập. Lỗi "column does not exist" phát sinh ở đây.
3. **Optimize (plan):** optimizer liệt kê nhiều cách thực thi khả dĩ (đọc toàn bảng hay dùng index, join bảng nào trước, dùng thuật toán join nào), ước lượng chi phí mỗi cách dựa trên **thống kê** về dữ liệu, rồi chọn kế hoạch (execution plan) rẻ nhất.
4. **Execute:** executor chạy kế hoạch, đọc dữ liệu từ đĩa hoặc bộ nhớ đệm, và trả kết quả về client.

Lệnh `EXPLAIN` cho bạn xem kế hoạch ở bước 3. Chi tiết về đọc kế hoạch nằm ở bài [Tối ưu query và EXPLAIN](#/backend/middle/query-optimization); ở bài này ta tập trung vào **ý nghĩa** của từng mệnh đề, tức là kết quả đúng phải là gì.

Kể cả khi dùng ORM, bạn vẫn cần hiểu SQL: để đọc query mà ORM sinh ra, để viết báo cáo, để debug query chậm hoặc ra kết quả sai. Các nhóm lệnh:
- **DQL:** `SELECT` (đọc dữ liệu).
- **DML:** `INSERT`, `UPDATE`, `DELETE` (thay đổi dữ liệu).
- **DDL:** `CREATE`, `ALTER`, `DROP` (định nghĩa cấu trúc bảng).
- **DCL / TCL:** `GRANT`, `REVOKE` (phân quyền); `BEGIN`, `COMMIT`, `ROLLBACK` (transaction).
:::
:::en
## 1. What SQL is and what the database does with a query

**SQL** (Structured Query Language) is the language for working with **relational databases** such as PostgreSQL, MySQL, SQL Server, Oracle and SQLite. Data lives in **tables**; each table has **columns** with fixed data types and **rows**, one per record. The relational model treats each table as a **set of rows**: in principle rows have no order, and every query takes sets of rows in and produces a new set of rows. This "tables in, table out" idea is the key to everything else in this article.

SQL is **declarative**: you describe *what* you want, and the database decides *how* to get it. Compared with writing loops yourself, that's a big win: the database knows how big each table is, which indexes exist and how values are distributed, so it often picks a better strategy than you would. When the data changes (a table grows from 1,000 rows to 10 million), the same SQL may be executed a different way without any code change.

When you send a query, the database goes through these steps (names vary between systems, the idea is the same):

1. **Parse:** check the syntax and turn the SQL string into a syntax tree. A misspelled keyword fails here.
2. **Analyze (bind):** look up table and column names in the catalog (the database's record of its own structure), check types and permissions. "column does not exist" errors come from here.
3. **Optimize (plan):** the optimizer enumerates possible ways to execute the query (full table scan or index, which table to join first, which join algorithm), estimates the cost of each using **statistics** about the data, and picks the cheapest execution plan.
4. **Execute:** the executor runs the plan, reads data from disk or the buffer cache, and streams results to the client.

`EXPLAIN` shows you the plan from step 3. Reading plans is covered in [Query optimization and EXPLAIN](#/backend/middle/query-optimization); here we focus on the **meaning** of each clause, i.e. what the correct result must be.

Even with an ORM you still need SQL: to read the queries the ORM generates, write reports, and debug queries that are slow or return wrong results. Command groups:
- **DQL:** `SELECT` (reading data).
- **DML:** `INSERT`, `UPDATE`, `DELETE` (changing data).
- **DDL:** `CREATE`, `ALTER`, `DROP` (defining table structure).
- **DCL / TCL:** `GRANT`, `REVOKE` (permissions); `BEGIN`, `COMMIT`, `ROLLBACK` (transactions).
:::

```mermaid
flowchart LR
    C["Client sends SQL text"] --> P["Parser: syntax tree"]
    P --> A["Analyzer: resolve tables, columns, types"]
    A --> O["Optimizer: choose cheapest plan"]
    S[("Statistics: row counts, value distribution")] --> O
    O --> E["Executor: run plan"]
    E --> D[("Tables and indexes")]
    E --> R["Result rows back to client"]
```

:::vi
## 2. Dữ liệu mẫu

Mọi ví dụ trong bài dùng hai bảng: khách hàng (`customers`) và đơn hàng (`orders`). Một khách hàng có thể có nhiều đơn (quan hệ **một–nhiều**), liên kết qua cột `orders.customer_id` trỏ tới `customers.id`. Cột `id` là **khóa chính** (primary key): giá trị duy nhất, không NULL, dùng để định danh dòng. Cột `customer_id` là **khóa ngoại** (foreign key): database đảm bảo giá trị của nó (nếu không NULL) phải tồn tại trong `customers.id`.

Dữ liệu được chọn có chủ đích để lộ ra các trường hợp biên: Chi chưa có đơn nào, Dung không có thành phố (NULL), đơn số 4 là đơn của khách vãng lai nên `customer_id` là NULL, và Binh có một đơn đang chờ thanh toán. Hãy giữ bảng này trong đầu, vì ta sẽ theo dõi từng dòng qua các bước. Sơ đồ ER dưới đây thể hiện quan hệ: một khách có không hoặc nhiều đơn, một đơn thuộc về không hoặc một khách.
:::
:::en
## 2. Sample data

Every example uses two tables: `customers` and `orders`. One customer can have many orders (**one-to-many**), linked by `orders.customer_id` pointing at `customers.id`. The `id` column is the **primary key**: unique, never NULL, used to identify the row. `customer_id` is a **foreign key**: the database guarantees that its value (when not NULL) exists in `customers.id`.

The data is chosen on purpose to expose edge cases: Chi has no orders, Dung has no city (NULL), order 4 is a guest order so its `customer_id` is NULL, and Binh has one pending order. Keep this table in mind, because we'll follow individual rows through each step. The ER diagram below shows the relationship: a customer has zero or more orders, an order belongs to zero or one customer.
:::

```mermaid
erDiagram
    customers ||--o{ orders : places
    customers {
        int id PK
        varchar name
        varchar city
    }
    orders {
        int id PK
        int customer_id FK
        numeric total
        varchar status
        timestamptz created_at
    }
```

```sql
CREATE TABLE customers (
  id    SERIAL PRIMARY KEY,       -- MySQL: INT AUTO_INCREMENT PRIMARY KEY
  name  VARCHAR(100) NOT NULL,
  city  VARCHAR(50)
);

CREATE TABLE orders (
  id          SERIAL PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  total       NUMERIC(12, 2) NOT NULL,
  status      VARCHAR(20) NOT NULL,   -- 'paid', 'pending', 'cancelled'
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()  -- MySQL: DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- customers                      orders
-- id | name  | city             id | customer_id | total | status
--  1 | An    | HCM               1 |      1      |  100  | paid
--  2 | Binh  | HN                2 |      1      |  250  | paid
--  3 | Chi   | HCM               3 |      2      |   80  | pending
--  4 | Dung  | NULL              4 |    NULL     |   60  | paid   (guest order)
--                                5 |      2      |  120  | paid
--                                6 |      4      |   30  | paid
```

:::vi
## 3. SELECT và WHERE: lọc từng dòng, và logic ba giá trị của NULL

Câu query đơn giản nhất: chọn cột từ một bảng, lọc bằng `WHERE`, sắp xếp bằng `ORDER BY`, giới hạn số dòng bằng `LIMIT`.

**WHERE hoạt động thế nào.** Về mặt logic, database lấy **từng dòng** của tập nguồn, thay giá trị của dòng đó vào biểu thức điều kiện, rồi tính ra kết quả. Dòng chỉ được giữ lại nếu kết quả là **TRUE**. Điều kiện chỉ nhìn thấy một dòng tại một thời điểm, nên trong `WHERE` không thể hỏi "tổng của cả nhóm là bao nhiêu" (đó là việc của `HAVING`, xem phần 7).

Những toán tử lọc hay dùng: `=`, `<>` (khác), `>`, `<`, `BETWEEN a AND b` (bao gồm cả hai đầu), `IN (...)`, `LIKE 'An%'` (`%` khớp chuỗi bất kỳ, `_` khớp đúng một ký tự), `IS NULL` / `IS NOT NULL`. Kết hợp điều kiện bằng `AND`, `OR`, `NOT`. `AND` được ưu tiên hơn `OR`, giống phép nhân được ưu tiên hơn phép cộng, nên hãy dùng ngoặc khi trộn hai loại.

**NULL và logic ba giá trị.** `NULL` nghĩa là "không biết" hoặc "không có giá trị", không phải 0 hay chuỗi rỗng. Vì không biết giá trị, mọi phép so sánh với NULL cho ra một giá trị thứ ba là **UNKNOWN** (không phải TRUE, cũng không phải FALSE). Hỏi "thành phố của Dung có bằng HCM không?" thì câu trả lời trung thực là "không biết". Hỏi "NULL có bằng NULL không?" cũng là "không biết": hai giá trị không biết chưa chắc giống nhau.

Các phép logic kết hợp ba giá trị theo bảng dưới. Quy tắc dễ nhớ: thay UNKNOWN bằng "có thể TRUE, có thể FALSE"; nếu kết quả giống nhau trong cả hai trường hợp thì đó là kết quả, nếu khác nhau thì là UNKNOWN. Ví dụ `FALSE AND UNKNOWN` luôn FALSE dù UNKNOWN là gì, còn `TRUE AND UNKNOWN` phụ thuộc vào UNKNOWN nên vẫn là UNKNOWN.
:::
:::en
## 3. SELECT and WHERE: filtering row by row, and NULL's three-valued logic

The simplest query: pick columns from a table, filter with `WHERE`, sort with `ORDER BY`, cap the row count with `LIMIT`.

**How WHERE works.** Logically, the database takes **each row** of the source set, substitutes that row's values into the condition, and evaluates it. A row is kept only if the result is **TRUE**. The condition sees one row at a time, so inside `WHERE` you can't ask "what's the group's total" (that's `HAVING`'s job, see section 7).

Common filter operators: `=`, `<>` (not equal), `>`, `<`, `BETWEEN a AND b` (inclusive on both ends), `IN (...)`, `LIKE 'An%'` (`%` matches any string, `_` matches exactly one character), `IS NULL` / `IS NOT NULL`. Combine conditions with `AND`, `OR`, `NOT`. `AND` binds tighter than `OR`, just as multiplication binds tighter than addition, so use parentheses when mixing them.

**NULL and three-valued logic.** `NULL` means "unknown" or "no value", not 0 or an empty string. Because the value is unknown, any comparison with NULL yields a third value, **UNKNOWN** (neither TRUE nor FALSE). Ask "is Dung's city equal to HCM?" and the honest answer is "don't know". Ask "is NULL equal to NULL?" and it's still "don't know": two unknown values aren't necessarily the same.

Logical operators combine the three values as in the table below. An easy rule: replace UNKNOWN with "could be TRUE, could be FALSE"; if the result is the same either way, that's the result, otherwise it's UNKNOWN. For example `FALSE AND UNKNOWN` is always FALSE whatever UNKNOWN is, while `TRUE AND UNKNOWN` depends on it, so it stays UNKNOWN.
:::

| a | b | a AND b | a OR b | NOT a |
|---|---|---|---|---|
| TRUE | UNKNOWN | UNKNOWN | TRUE | FALSE |
| FALSE | UNKNOWN | FALSE | UNKNOWN | TRUE |
| UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN |

:::vi
Hệ quả thực tế, áp vào bảng mẫu:

- `WHERE city = NULL` **không bao giờ** trả về dòng nào, vì với mọi dòng kết quả là UNKNOWN. Phải viết `WHERE city IS NULL`; `IS NULL` là toán tử đặc biệt luôn trả TRUE hoặc FALSE.
- `WHERE city <> 'HCM'` trả về Binh nhưng **không** trả về Dung. Với Dung, `NULL <> 'HCM'` là UNKNOWN, và WHERE chỉ giữ TRUE. Muốn lấy cả Dung: `WHERE city <> 'HCM' OR city IS NULL` (hoặc `IS DISTINCT FROM` trong PostgreSQL).
- `NOT (city = 'HCM')` cũng không trả về Dung: `NOT UNKNOWN` vẫn là UNKNOWN. Phủ định một điều kiện **không** cho ra phần bù của tập kết quả khi có NULL.

Bẫy nguy hiểm nhất là `NOT IN` với danh sách chứa NULL, sẽ đi chi tiết ở phần 9. Để thay NULL bằng giá trị mặc định khi hiển thị, dùng `COALESCE(city, 'unknown')`: hàm trả về đối số đầu tiên không NULL.
:::
:::en
Practical consequences on the sample data:

- `WHERE city = NULL` **never** returns anything, because the result is UNKNOWN for every row. Write `WHERE city IS NULL`; `IS NULL` is a special operator that always returns TRUE or FALSE.
- `WHERE city <> 'HCM'` returns Binh but **not** Dung. For Dung, `NULL <> 'HCM'` is UNKNOWN, and WHERE only keeps TRUE. To include Dung: `WHERE city <> 'HCM' OR city IS NULL` (or `IS DISTINCT FROM` in PostgreSQL).
- `NOT (city = 'HCM')` doesn't return Dung either: `NOT UNKNOWN` is still UNKNOWN. With NULLs around, negating a condition does **not** give you the complement of the result set.

The most dangerous trap is `NOT IN` with a list containing NULL, covered in detail in section 9. To replace NULL with a default for display, use `COALESCE(city, 'unknown')`: it returns its first non-NULL argument.
:::

```sql
-- Paid orders over 50, newest first, top 10
SELECT id, customer_id, total
FROM orders
WHERE status = 'paid' AND total > 50
ORDER BY created_at DESC
LIMIT 10;               -- SQL Server: SELECT TOP 10 ...

-- Parentheses matter: without them this means status='paid' OR (status='pending' AND total>100)
SELECT * FROM orders WHERE (status = 'paid' OR status = 'pending') AND total > 100;

-- NULL handling
SELECT name FROM customers WHERE city = NULL;                  -- always empty ❌
SELECT name FROM customers WHERE city IS NULL;                 -- Dung ✅
SELECT name FROM customers WHERE city <> 'HCM';                -- Binh only (Dung's row is UNKNOWN)
SELECT name, COALESCE(city, 'unknown') AS city FROM customers; -- replace NULL in output

-- Unique values (NULL appears once as its own value)
SELECT DISTINCT city FROM customers;                           -- HCM, HN, NULL
```

:::vi
## 4. Thứ tự thực thi logic: theo dõi một câu query qua từng mệnh đề

Ta viết SQL theo thứ tự `SELECT ... FROM ... WHERE ...`, nhưng **ý nghĩa** của câu query được định nghĩa theo một thứ tự khác. Mỗi bước nhận vào một tập dòng và trả ra một tập dòng cho bước sau:

1. `FROM` và `JOIN`: dựng tập dòng nguồn.
2. `WHERE`: lọc từng dòng.
3. `GROUP BY`: gom các dòng thành nhóm.
4. `HAVING`: lọc nhóm.
5. `SELECT`: tính các cột đầu ra, đặt alias.
6. `DISTINCT`: loại dòng trùng.
7. `ORDER BY`: sắp xếp.
8. `LIMIT` / `OFFSET`: cắt kết quả.

Vì sao lại thứ tự này? Vì mỗi bước cần kết quả của bước trước: không thể lọc dòng khi chưa biết có những dòng nào, không thể tính tổng của nhóm khi chưa chia nhóm, không thể sắp xếp theo cột `revenue` khi cột đó chưa được tính. `ORDER BY` đứng gần cuối vì tập hợp vốn không có thứ tự; sắp xếp chỉ có ý nghĩa với kết quả cuối cùng. `LIMIT` đứng sau `ORDER BY` vì "10 dòng đầu" chỉ có nghĩa khi đã có thứ tự. Không có `ORDER BY` thì `LIMIT 10` trả về 10 dòng tùy ý, và có thể khác nhau giữa các lần chạy.

Hãy theo dõi câu query sau trên dữ liệu mẫu: "doanh thu từ đơn đã thanh toán theo từng thành phố, chỉ lấy thành phố có doanh thu trên 100, lấy thành phố cao nhất".
:::
:::en
## 4. Logical execution order: following one query through every clause

We write SQL as `SELECT ... FROM ... WHERE ...`, but the **meaning** of a query is defined in a different order. Each step takes a set of rows and hands a set of rows to the next:

1. `FROM` and `JOIN`: build the source rows.
2. `WHERE`: filter individual rows.
3. `GROUP BY`: collect rows into groups.
4. `HAVING`: filter groups.
5. `SELECT`: compute output columns, assign aliases.
6. `DISTINCT`: remove duplicate rows.
7. `ORDER BY`: sort.
8. `LIMIT` / `OFFSET`: trim the result.

Why this order? Because each step needs the previous step's output: you can't filter rows before you know which rows exist, you can't total a group before forming groups, and you can't sort by `revenue` before it has been computed. `ORDER BY` comes near the end because sets have no order; sorting only makes sense for the final result. `LIMIT` comes after `ORDER BY` because "the first 10 rows" only means something once there's an order. Without `ORDER BY`, `LIMIT 10` returns any 10 rows, possibly different ones on each run.

Let's follow this query on the sample data: "revenue from paid orders per city, only cities above 100, take the top city".
:::

```sql
SELECT c.city,
       COUNT(*)     AS paid_orders,
       SUM(o.total) AS revenue
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid'
GROUP BY c.city
HAVING SUM(o.total) > 100
ORDER BY revenue DESC
LIMIT 1;
-- city | paid_orders | revenue
-- HCM  |      2      |   350
```

:::vi
Trạng thái dữ liệu sau từng bước:

| Bước | Mệnh đề | Tập dòng sau bước | Số dòng |
|---|---|---|---|
| 1 | `FROM ... JOIN ON o.customer_id = c.id` | (An, đơn 1, 100, paid), (An, đơn 2, 250, paid), (Binh, đơn 3, 80, pending), (Binh, đơn 5, 120, paid), (Dung, đơn 6, 30, paid). Chi không có đơn nên không có cặp nào; đơn 4 có `customer_id` NULL nên không khớp ai | 5 |
| 2 | `WHERE o.status = 'paid'` | Loại (Binh, đơn 3, pending). Còn: An 100, An 250, Binh 120, Dung 30 | 4 |
| 3 | `GROUP BY c.city` | Nhóm HCM: {100, 250}; nhóm HN: {120}; nhóm NULL (của Dung): {30}. Các dòng NULL được gom chung **một** nhóm | 3 nhóm |
| 4 | `HAVING SUM(o.total) > 100` | HCM: 350 giữ; HN: 120 giữ; NULL: 30 loại | 2 nhóm |
| 5 | `SELECT` | (HCM, 2, 350), (HN, 1, 120). Alias `revenue` ra đời ở đây | 2 |
| 6 | `ORDER BY revenue DESC` | (HCM, 2, 350), (HN, 1, 120) | 2 |
| 7 | `LIMIT 1` | (HCM, 2, 350) | 1 |

Bảng này giải thích một loạt quy tắc mà người mới thường học thuộc lòng:

- **Alias của `SELECT` không dùng được trong `WHERE`**: ở bước 2, `revenue` chưa tồn tại (nó sinh ra ở bước 5). Nhưng dùng được trong `ORDER BY` (bước 6).
- **Hàm tổng hợp không dùng được trong `WHERE`**: ở bước 2 chưa có nhóm nào để tính tổng. Phải dùng `HAVING`.
- **Lọc sớm thì rẻ hơn**: điều kiện nào không cần tổng hợp nên đặt ở `WHERE`, để bước 3 phải gom ít dòng hơn.

Lưu ý: đây là thứ tự **logic**, định nghĩa kết quả đúng. Optimizer được phép thực hiện vật lý theo thứ tự khác (ví dụ lọc `status = 'paid'` ngay khi đọc bảng `orders`, trước cả khi join) miễn là kết quả giống hệt. Một số database cũng nới lỏng quy tắc alias: MySQL cho phép dùng alias trong `GROUP BY` và `HAVING`, PostgreSQL cho phép trong `GROUP BY`. Viết code chạy được trên nhiều hệ thì đừng dựa vào điều đó.
:::
:::en
The state of the data after each step:

| Step | Clause | Rows after the step | Count |
|---|---|---|---|
| 1 | `FROM ... JOIN ON o.customer_id = c.id` | (An, order 1, 100, paid), (An, order 2, 250, paid), (Binh, order 3, 80, pending), (Binh, order 5, 120, paid), (Dung, order 6, 30, paid). Chi has no orders so produces no pair; order 4 has a NULL `customer_id` so matches nobody | 5 |
| 2 | `WHERE o.status = 'paid'` | Drops (Binh, order 3, pending). Left: An 100, An 250, Binh 120, Dung 30 | 4 |
| 3 | `GROUP BY c.city` | Group HCM: {100, 250}; group HN: {120}; group NULL (Dung's): {30}. NULL rows go into **one** shared group | 3 groups |
| 4 | `HAVING SUM(o.total) > 100` | HCM: 350 kept; HN: 120 kept; NULL: 30 dropped | 2 groups |
| 5 | `SELECT` | (HCM, 2, 350), (HN, 1, 120). The `revenue` alias is born here | 2 |
| 6 | `ORDER BY revenue DESC` | (HCM, 2, 350), (HN, 1, 120) | 2 |
| 7 | `LIMIT 1` | (HCM, 2, 350) | 1 |

This table explains a set of rules beginners usually memorize:

- **A `SELECT` alias can't be used in `WHERE`**: at step 2, `revenue` doesn't exist yet (it's created at step 5). It can be used in `ORDER BY` (step 6).
- **Aggregates can't be used in `WHERE`**: at step 2 there are no groups to total. Use `HAVING`.
- **Filtering early is cheaper**: conditions that don't need an aggregate belong in `WHERE`, so step 3 has fewer rows to group.

Note: this is the **logical** order, which defines the correct result. The optimizer may physically do things in another order (e.g. filter `status = 'paid'` while reading `orders`, before the join) as long as the result is identical. Some databases also relax the alias rule: MySQL allows aliases in `GROUP BY` and `HAVING`, PostgreSQL in `GROUP BY`. If your code must run on several systems, don't rely on that.
:::

```mermaid
flowchart TD
    F["FROM + JOIN: 5 rows"] --> W["WHERE status = paid: 4 rows"]
    W --> G["GROUP BY city: 3 groups"]
    G --> H["HAVING SUM > 100: 2 groups"]
    H --> S["SELECT: compute columns, aliases exist from here"]
    S --> D["DISTINCT"]
    D --> O["ORDER BY revenue DESC"]
    O --> L["LIMIT 1: 1 row"]
```

```sql
-- ❌ ERROR: column "revenue" does not exist (WHERE runs before SELECT)
SELECT customer_id, total * 1.1 AS revenue FROM orders WHERE revenue > 100;

-- ✅ Repeat the expression, or wrap it in a subquery/CTE
SELECT customer_id, total * 1.1 AS revenue FROM orders WHERE total * 1.1 > 100;

-- ✅ Aliases are fine in ORDER BY
SELECT customer_id, total * 1.1 AS revenue FROM orders ORDER BY revenue DESC;
```

:::vi
## 5. JOIN: cách ghép dòng của hai bảng

**Định nghĩa bằng tích Descartes.** Cách dễ hiểu nhất để nắm mọi loại JOIN là bắt đầu từ **CROSS JOIN**: ghép mọi dòng bên trái với mọi dòng bên phải. 4 khách × 6 đơn = 24 cặp. **INNER JOIN ... ON điều kiện** về mặt logic chính là: tạo 24 cặp đó, rồi chỉ giữ các cặp mà điều kiện `ON` là TRUE. Với `ON o.customer_id = c.id`, chỉ 5 cặp khớp (như bảng bước 1 ở trên). Database thực tế không tạo 24 cặp rồi lọc (quá tốn kém với bảng lớn), nhưng kết quả phải giống như vậy.

**LEFT JOIN** thêm một bước: sau khi tìm các cặp khớp, với mỗi dòng bên trái **không khớp với dòng nào**, database vẫn giữ nó và điền NULL cho mọi cột bên phải. Từng bước, cho mỗi dòng của bảng trái:

1. Tìm mọi dòng bên phải làm điều kiện `ON` thành TRUE.
2. Nếu tìm được k dòng (k ≥ 1): xuất k dòng kết quả, mỗi dòng là dòng trái ghép với một dòng phải.
3. Nếu không tìm được dòng nào: xuất **đúng một** dòng, gồm dòng trái và NULL ở các cột phải.

Áp vào `customers LEFT JOIN orders ON o.customer_id = c.id`:

| Dòng trái | Dòng phải khớp | Kết quả xuất ra |
|---|---|---|
| An (1) | đơn 1, đơn 2 | (An, 1, 100), (An, 2, 250) |
| Binh (2) | đơn 3, đơn 5 | (Binh, 3, 80), (Binh, 5, 120) |
| Chi (3) | không có | (Chi, NULL, NULL) |
| Dung (4) | đơn 6 | (Dung, 6, 30) |

Đơn 4 (khách vãng lai) không xuất hiện: LEFT JOIN chỉ bảo vệ các dòng của bảng **trái**. Các loại còn lại:

- **RIGHT JOIN:** ngược lại với LEFT JOIN, giữ mọi dòng bên phải. Ít dùng, vì luôn có thể đổi chỗ hai bảng và dùng LEFT JOIN cho dễ đọc.
- **FULL OUTER JOIN:** giữ mọi dòng của cả hai bên; ở đây sẽ có thêm cả (NULL, 4, 60). PostgreSQL hỗ trợ; **MySQL không có** FULL OUTER JOIN, phải giả lập bằng `LEFT JOIN ... UNION ... RIGHT JOIN`.
- **Self join:** join một bảng với chính nó, ví dụ bảng nhân viên có cột `manager_id` trỏ về nhân viên khác. Phải đặt hai alias khác nhau để phân biệt "vai" của mỗi bản.

**JOIN có thể nhân số dòng.** Nhìn lại bảng trên: An xuất hiện hai lần vì có hai đơn. Mỗi dòng bên trái nhân lên theo số dòng khớp bên phải. Đây là hành vi đúng (mỗi dòng kết quả là một cặp khách–đơn), nhưng là nguồn gốc của rất nhiều lỗi tính tổng sai (phần 8). Câu hỏi nên tự đặt mỗi khi viết JOIN: "sau khi join, một dòng kết quả đại diện cho cái gì?"
:::
:::en
## 5. JOIN: how rows from two tables are paired

**Defined via the Cartesian product.** The easiest way to understand every kind of JOIN is to start from **CROSS JOIN**: pair every left row with every right row. 4 customers × 6 orders = 24 pairs. **INNER JOIN ... ON condition** logically means: build those 24 pairs, then keep only the pairs where the `ON` condition is TRUE. With `ON o.customer_id = c.id`, only 5 pairs match (as in step 1 above). Real databases don't build 24 pairs and filter (too expensive for large tables), but the result must be the same as if they did.

**LEFT JOIN** adds one step: after finding the matching pairs, every left row that **matched nothing** is still kept, with NULL in every right-hand column. Step by step, for each row of the left table:

1. Find every right row that makes the `ON` condition TRUE.
2. If it finds k rows (k ≥ 1): emit k result rows, each the left row paired with one right row.
3. If it finds none: emit **exactly one** row, the left row with NULLs in the right-hand columns.

Applied to `customers LEFT JOIN orders ON o.customer_id = c.id`:

| Left row | Matching right rows | Rows emitted |
|---|---|---|
| An (1) | orders 1, 2 | (An, 1, 100), (An, 2, 250) |
| Binh (2) | orders 3, 5 | (Binh, 3, 80), (Binh, 5, 120) |
| Chi (3) | none | (Chi, NULL, NULL) |
| Dung (4) | order 6 | (Dung, 6, 30) |

Order 4 (the guest order) doesn't appear: LEFT JOIN only protects rows of the **left** table. The other kinds:

- **RIGHT JOIN:** the mirror of LEFT JOIN, keeping every right row. Rarely used, since you can always swap the tables and use LEFT JOIN, which reads better.
- **FULL OUTER JOIN:** keeps every row from both sides; here it would also include (NULL, 4, 60). PostgreSQL supports it; **MySQL doesn't**, so you emulate it with `LEFT JOIN ... UNION ... RIGHT JOIN`.
- **Self join:** joining a table to itself, e.g. an employees table whose `manager_id` points to another employee. You need two different aliases to tell the two "roles" apart.

**A JOIN can multiply rows.** Look at the table again: An appears twice because An has two orders. Each left row is multiplied by its number of matches on the right. That's correct behavior (each result row is one customer–order pair), but it's the source of countless wrong totals (section 8). A question worth asking every time you write a JOIN: "after the join, what does one result row represent?"
:::

```mermaid
flowchart TD
    A["Take next row from left table"] --> B["Find right rows where ON is TRUE"]
    B --> C{"How many matches?"}
    C -- "k >= 1" --> D["Emit k rows: left row + each match"]
    C -- "0, INNER JOIN" --> E["Emit nothing, row disappears"]
    C -- "0, LEFT JOIN" --> F["Emit 1 row: left row + NULLs"]
    D --> G{"More left rows?"}
    E --> G
    F --> G
    G -- "Yes" --> A
    G -- "No" --> H["Join result complete"]
```

```sql
-- INNER JOIN: only customers who have orders, and only orders with a customer
SELECT c.name, o.id AS order_id, o.total
FROM customers c
JOIN orders o ON o.customer_id = c.id;
-- An 1 100 | An 2 250 | Binh 3 80 | Binh 5 120 | Dung 6 30   (Chi and guest order 4 excluded)

-- LEFT JOIN: every customer, with orders if any
SELECT c.name, o.id AS order_id, o.total
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id;
-- ... same five rows ... | Chi NULL NULL

-- Anti-join: customers who have never ordered
SELECT c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;               -- Chi
-- Equivalent and often clearer:
SELECT c.name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

-- Self join: each employee with their manager's name
SELECT e.name AS employee, m.name AS manager
FROM employees e
LEFT JOIN employees m ON m.id = e.manager_id;   -- LEFT keeps the CEO (no manager)
```

:::vi
**Database thực sự join thế nào (mức khái niệm).** Optimizer chọn một trong vài thuật toán, tùy kích thước bảng và index có sẵn:

- **Nested loop join:** với mỗi dòng bảng ngoài, tìm các dòng khớp ở bảng trong. Nếu cột join của bảng trong có **index**, mỗi lần tìm chỉ là một lần tra index, rất nhanh khi bảng ngoài ít dòng. Không có index thì mỗi lần tìm là đọc cả bảng trong, chi phí xấp xỉ m × n.
- **Hash join:** đọc bảng nhỏ hơn, dựng một hash table theo cột join trong bộ nhớ; sau đó đọc bảng lớn, với mỗi dòng tra hash table. Chi phí xấp xỉ m + n, hợp với join lớn theo điều kiện bằng (`=`). PostgreSQL có từ lâu; MySQL bổ sung hash join từ dòng 8.0.
- **Merge join:** sắp xếp cả hai bên theo cột join (hoặc đọc theo index đã có thứ tự), rồi đi song song như trộn hai danh sách đã sắp xếp.

Vì vậy cột khóa ngoại dùng để join thường nên có index (PostgreSQL không tự tạo index cho khóa ngoại, MySQL InnoDB thì có). Chi tiết ở bài [Index trong cơ sở dữ liệu](#/backend/middle/database-indexing).
:::
:::en
**How the database actually joins (conceptually).** The optimizer picks one of a few algorithms depending on table sizes and available indexes:

- **Nested loop join:** for each row of the outer table, find matching rows in the inner table. If the inner table's join column has an **index**, each lookup is a single index probe, very fast when the outer side has few rows. Without an index, each lookup reads the whole inner table, costing roughly m × n.
- **Hash join:** read the smaller table and build an in-memory hash table on the join column; then read the larger table and probe the hash table for each row. Cost is roughly m + n, a good fit for large equality (`=`) joins. PostgreSQL has had it for a long time; MySQL added hash joins in the 8.0 line.
- **Merge join:** sort both sides by the join column (or read them via an ordered index), then walk them in parallel like merging two sorted lists.

That's why foreign key columns used for joins usually deserve an index (PostgreSQL doesn't create one for foreign keys automatically; MySQL InnoDB does). More in [Database indexing](#/backend/middle/database-indexing).
:::

:::vi
## 6. Bẫy LEFT JOIN + WHERE: theo dõi từng dòng

Yêu cầu: "liệt kê **mọi** khách hàng, kèm các đơn đã thanh toán của họ nếu có". Cách viết sai rất phổ biến là đặt điều kiện của bảng phải vào `WHERE`. Nhớ thứ tự logic: `WHERE` chạy **sau** JOIN. Theo dõi dòng của Chi:

1. LEFT JOIN tạo ra dòng (Chi, NULL, NULL) vì Chi không có đơn.
2. `WHERE o.status = 'paid'` tính `NULL = 'paid'` ra UNKNOWN.
3. WHERE chỉ giữ TRUE, nên dòng của Chi **bị loại**.

Kết quả: LEFT JOIN vô tình biến thành INNER JOIN. Cách đúng là đặt điều kiện vào `ON`. Khi đó điều kiện là một phần của việc **tìm dòng khớp** (bước 1 của LEFT JOIN ở phần 5): Chi không có đơn paid nào khớp, nên vẫn được xuất một dòng với NULL.
:::
:::en
## 6. The LEFT JOIN + WHERE trap: following each row

Requirement: "list **every** customer, with their paid orders if any". A very common mistake is putting the right-table condition in `WHERE`. Remember the logical order: `WHERE` runs **after** the JOIN. Follow Chi's row:

1. The LEFT JOIN produces (Chi, NULL, NULL) because Chi has no orders.
2. `WHERE o.status = 'paid'` evaluates `NULL = 'paid'` to UNKNOWN.
3. WHERE only keeps TRUE, so Chi's row **is dropped**.

Result: the LEFT JOIN quietly became an INNER JOIN. The fix is to put the condition in `ON`. Then the condition is part of **finding matches** (step 1 of LEFT JOIN in section 5): Chi has no matching paid order, so Chi still gets one row with NULLs.
:::

| Dòng / Row | `... WHERE o.status = 'paid'` | `... ON o.customer_id = c.id AND o.status = 'paid'` |
|---|---|---|
| An, order 1 (paid) | ✅ kept | ✅ kept |
| An, order 2 (paid) | ✅ kept | ✅ kept |
| Binh, order 3 (pending) | ❌ dropped | not matched (Binh still has order 5) |
| Binh, order 5 (paid) | ✅ kept | ✅ kept |
| Chi, no orders | ❌ dropped (NULL = 'paid' is UNKNOWN) | ✅ kept as (Chi, NULL, NULL) |
| Dung, order 6 (paid) | ✅ kept | ✅ kept |

```sql
-- ❌ Chi disappears: the WHERE turns the LEFT JOIN into an INNER JOIN
SELECT c.name, o.id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid';

-- ✅ Every customer, only paid orders attached
SELECT c.name, o.id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid';
```

:::vi
Quy tắc rút ra: với LEFT JOIN, điều kiện về **bảng phải** đặt trong `ON` (nó quyết định dòng nào được ghép vào); điều kiện về **bảng trái** đặt trong `WHERE` (nó quyết định dòng nào của kết quả được giữ). Ngoại lệ có chủ đích là anti-join `WHERE o.id IS NULL`: ở đó ta muốn lọc sau join để chỉ giữ các dòng không khớp. Với INNER JOIN, đặt điều kiện ở `ON` hay `WHERE` cho cùng một kết quả.
:::
:::en
The rule: with a LEFT JOIN, conditions on the **right table** go in `ON` (they decide which rows get attached); conditions on the **left table** go in `WHERE` (they decide which result rows survive). The deliberate exception is the anti-join `WHERE o.id IS NULL`: there we do want to filter after the join to keep only the non-matching rows. With an INNER JOIN, putting a condition in `ON` or `WHERE` gives the same result.
:::

:::vi
## 7. Hàm tổng hợp, GROUP BY và HAVING: cơ chế bên trong

**Hàm tổng hợp** (aggregate) gộp nhiều dòng thành một giá trị: `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`. Không có `GROUP BY` thì cả tập dòng là một nhóm duy nhất và kết quả có đúng một dòng.

**GROUP BY hoạt động thế nào.** Một cách thực thi phổ biến là **hash aggregate**: database duy trì một bảng băm, khóa là giá trị của các cột group, giá trị là **trạng thái tích lũy** (accumulator) của từng hàm tổng hợp. Với mỗi dòng đi vào:

1. Tính khóa nhóm (ví dụ `c.city`).
2. Tìm khóa trong bảng băm; chưa có thì tạo entry mới với trạng thái ban đầu (count = 0, sum = NULL).
3. Cập nhật trạng thái: tăng count, cộng giá trị vào sum (bỏ qua nếu giá trị là NULL).
4. Hết dòng thì duyệt bảng băm, mỗi entry thành một dòng kết quả. `AVG` được tính lúc này từ sum và count đã tích lũy.

Cách thứ hai là **sort aggregate**: sắp xếp các dòng theo khóa nhóm, rồi quét tuần tự; các dòng cùng nhóm nằm cạnh nhau, nên mỗi khi khóa đổi thì xuất nhóm vừa xong. Optimizer chọn cách nào tùy số nhóm, bộ nhớ và việc dữ liệu đã có thứ tự (qua index) hay chưa. Với 4 dòng sau `WHERE` ở phần 4, trạng thái hash aggregate như sau:
:::
:::en
## 7. Aggregates, GROUP BY and HAVING: the mechanism

**Aggregate functions** collapse many rows into one value: `COUNT`, `SUM`, `AVG`, `MIN`, `MAX`. Without `GROUP BY`, the whole row set is a single group and the result has exactly one row.

**How GROUP BY works.** A common implementation is the **hash aggregate**: the database keeps a hash table whose keys are the grouping values and whose values are an **accumulator** state for each aggregate. For each incoming row:

1. Compute the group key (e.g. `c.city`).
2. Look the key up in the hash table; if missing, create an entry with the initial state (count = 0, sum = NULL).
3. Update the state: increment count, add the value to sum (skipped if the value is NULL).
4. When the rows run out, walk the hash table; each entry becomes one result row. `AVG` is computed now from the accumulated sum and count.

The second strategy is the **sort aggregate**: sort the rows by the group key, then scan sequentially; rows of the same group are adjacent, so each time the key changes the finished group is emitted. The optimizer picks one based on the number of groups, memory, and whether the data is already ordered (via an index). For the 4 rows after `WHERE` in section 4, the hash aggregate state evolves like this:
:::

| Row in / Dòng vào | Key | Hash table after the row |
|---|---|---|
| (An, 100) | HCM | HCM: count 1, sum 100 |
| (An, 250) | HCM | HCM: count 2, sum 350 |
| (Binh, 120) | HN | HCM: 2, 350 · HN: 1, 120 |
| (Dung, 30) | NULL | HCM: 2, 350 · HN: 1, 120 · NULL: 1, 30 |
| end | | emit 3 groups, then HAVING keeps HCM and HN |

:::vi
Từ cơ chế này suy ra các quy tắc:

- **Mọi cột trong `SELECT` phải nằm trong `GROUP BY` hoặc trong hàm tổng hợp.** Sau khi gom, mỗi nhóm chỉ còn **một** dòng kết quả. Nhóm HCM gồm hai đơn 100 và 250; nếu bạn `SELECT o.total` không qua hàm tổng hợp, database không biết phải trả 100 hay 250. MySQL cũ cho phép viết vậy và trả một giá trị bất kỳ trong nhóm; MySQL mới bật `ONLY_FULL_GROUP_BY` mặc định nên sẽ báo lỗi. PostgreSQL cho phép chọn cột **phụ thuộc hàm** vào khóa chính đã group (group theo `c.id` thì được chọn `c.name`, vì mỗi id chỉ có một name).
- **`COUNT(*)` đếm dòng; `COUNT(col)` chỉ đếm dòng mà `col` khác NULL**; `COUNT(DISTINCT col)` đếm số giá trị khác nhau không NULL.
- **`SUM`, `AVG`, `MIN`, `MAX` bỏ qua NULL.** `AVG` = tổng các giá trị không NULL chia **số giá trị không NULL**, không phải chia tổng số dòng. `SUM` trên tập rỗng (hoặc toàn NULL) trả về NULL chứ không phải 0, vì trạng thái ban đầu của sum là NULL và chưa được cộng lần nào. Hay bọc `COALESCE(SUM(x), 0)`.
- **NULL tạo thành một nhóm riêng** trong `GROUP BY`, dù NULL = NULL là UNKNOWN. Ở đây SQL coi các NULL là "không phân biệt được" để gom chung, giống `DISTINCT`.

**WHERE và HAVING.** `WHERE` lọc **từng dòng trước khi** vào bảng băm; `HAVING` lọc **từng nhóm sau khi** trạng thái đã tích lũy xong. Điều kiện không cần tổng hợp nên đặt ở `WHERE`: dòng bị loại sớm thì không phải băm, không tốn bộ nhớ.

**`COUNT(*)` sau LEFT JOIN.** Nhớ dòng (Chi, NULL, NULL): nó là một dòng thật trong kết quả join. `COUNT(*)` đếm dòng nên Chi được 1, sai. `COUNT(o.id)` chỉ đếm khi `o.id` khác NULL nên Chi được 0, đúng.
:::
:::en
Several rules follow from this mechanism:

- **Every column in `SELECT` must be in `GROUP BY` or inside an aggregate.** After grouping, each group becomes **one** output row. Group HCM contains two orders, 100 and 250; if you `SELECT o.total` without an aggregate, the database can't know whether to return 100 or 250. Old MySQL allowed it and returned an arbitrary value from the group; modern MySQL enables `ONLY_FULL_GROUP_BY` by default and raises an error. PostgreSQL allows columns **functionally dependent** on a grouped primary key (group by `c.id` and you may select `c.name`, since each id has exactly one name).
- **`COUNT(*)` counts rows; `COUNT(col)` counts only rows where `col` is not NULL**; `COUNT(DISTINCT col)` counts distinct non-NULL values.
- **`SUM`, `AVG`, `MIN`, `MAX` ignore NULLs.** `AVG` is the sum of non-NULL values divided by the **number of non-NULL values**, not by the total row count. `SUM` over an empty (or all-NULL) set returns NULL, not 0, because the sum state starts as NULL and is never added to. Wrap it as `COALESCE(SUM(x), 0)`.
- **NULL forms its own group** in `GROUP BY`, even though NULL = NULL is UNKNOWN. Here SQL treats NULLs as "not distinct" so they're grouped together, as with `DISTINCT`.

**WHERE vs HAVING.** `WHERE` filters **individual rows before** they enter the hash table; `HAVING` filters **groups after** their state is fully accumulated. Conditions that don't need an aggregate belong in `WHERE`: rows dropped early aren't hashed and don't use memory.

**`COUNT(*)` after a LEFT JOIN.** Remember the (Chi, NULL, NULL) row: it's a real row in the join result. `COUNT(*)` counts rows, so Chi gets 1, which is wrong. `COUNT(o.id)` only counts when `o.id` isn't NULL, so Chi gets 0, which is right.
:::

```sql
-- Revenue per customer from paid orders, only customers above 200
SELECT c.id, c.name,
       COUNT(*)     AS order_count,
       SUM(o.total) AS revenue
FROM customers c
JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'paid'          -- row filter, before grouping
GROUP BY c.id, c.name
HAVING SUM(o.total) > 200        -- group filter, after aggregation
ORDER BY revenue DESC;
-- An | 2 | 350          (Binh: 120, Dung: 30, both dropped by HAVING)

-- Every customer with their order count, including zero
SELECT c.name, COUNT(o.id) AS order_count   -- COUNT(o.id), not COUNT(*)!
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.name;
-- An 2 | Binh 2 | Chi 0 | Dung 1      (COUNT(*) would wrongly give Chi 1)

-- ❌ ERROR in PostgreSQL / MySQL with ONLY_FULL_GROUP_BY: o.total is ambiguous per group
SELECT c.city, o.total FROM customers c JOIN orders o ON o.customer_id = c.id GROUP BY c.city;
```

:::vi
## 8. Bẫy nhân dòng khi join nhiều bảng con

Đây là lỗi tính toán sai nghiêm trọng nhất mà fresher hay mắc, vì query vẫn chạy, không báo lỗi, chỉ ra con số sai. Giả sử có thêm bảng `tickets` (yêu cầu hỗ trợ), An có 3 ticket. Yêu cầu: "mỗi khách có tổng tiền đơn và số ticket là bao nhiêu".

Viết ngây thơ: join `customers` với `orders` rồi với `tickets`, sau đó `SUM` và `COUNT`. Theo dõi riêng An:

1. Join với `orders`: An có 2 đơn, ra 2 dòng.
2. Join tiếp với `tickets`: **mỗi** dòng trong 2 dòng đó ghép với 3 ticket, ra 2 × 3 = 6 dòng.
3. `SUM(o.total)` cộng mỗi đơn 3 lần: 3 × (100 + 250) = 1050 thay vì 350.
4. `COUNT(t.id)` đếm mỗi ticket 2 lần: 6 thay vì 3.

Nguyên nhân: sau join, một dòng không còn đại diện cho "một đơn" hay "một ticket", mà cho một **tổ hợp** đơn × ticket. Hai bảng con độc lập với nhau nên join chúng qua bảng cha tạo ra tích Descartes giữa chúng. `COUNT(DISTINCT t.id)` có thể chữa phần đếm, nhưng không chữa được `SUM` (hai đơn khác nhau cùng giá trị sẽ bị gộp sai). Cách đúng: **tổng hợp từng bảng con riêng trước**, để mỗi bảng con còn đúng một dòng mỗi khách, rồi mới join.
:::
:::en
## 8. The row multiplication trap with several child tables

This is the most serious calculation bug freshers make, because the query runs without errors and just returns a wrong number. Suppose there's also a `tickets` table (support requests) and An has 3 tickets. Requirement: "for each customer, total order value and number of tickets".

The naive version joins `customers` to `orders` and then to `tickets`, then uses `SUM` and `COUNT`. Follow An alone:

1. Join with `orders`: An has 2 orders, giving 2 rows.
2. Join with `tickets`: **each** of those 2 rows pairs with 3 tickets, giving 2 × 3 = 6 rows.
3. `SUM(o.total)` adds each order 3 times: 3 × (100 + 250) = 1050 instead of 350.
4. `COUNT(t.id)` counts each ticket twice: 6 instead of 3.

The cause: after the join, a row no longer represents "an order" or "a ticket" but an order × ticket **combination**. The two child tables are independent, so joining both through the parent produces a Cartesian product between them. `COUNT(DISTINCT t.id)` can fix the count, but not the `SUM` (two different orders with the same amount would be merged). The right approach: **aggregate each child table separately first**, so each child contributes exactly one row per customer, then join.
:::

| Rows for An after both joins | order | total | ticket |
|---|---|---|---|
| 1 | 1 | 100 | T1 |
| 2 | 1 | 100 | T2 |
| 3 | 1 | 100 | T3 |
| 4 | 2 | 250 | T1 |
| 5 | 2 | 250 | T2 |
| 6 | 2 | 250 | T3 |

```sql
-- ❌ Inflated: An gets revenue 1050 and 6 tickets
SELECT c.name, SUM(o.total) AS revenue, COUNT(t.id) AS tickets
FROM customers c
LEFT JOIN orders  o ON o.customer_id = c.id
LEFT JOIN tickets t ON t.customer_id = c.id
GROUP BY c.id, c.name;

-- ✅ Pre-aggregate each child, then join one row per customer
SELECT c.name,
       COALESCE(o.revenue, 0) AS revenue,
       COALESCE(t.tickets, 0) AS tickets
FROM customers c
LEFT JOIN (SELECT customer_id, SUM(total) AS revenue FROM orders GROUP BY customer_id) o
       ON o.customer_id = c.id
LEFT JOIN (SELECT customer_id, COUNT(*) AS tickets FROM tickets GROUP BY customer_id) t
       ON t.customer_id = c.id;
-- An: revenue 350, tickets 3
```

:::vi
## 9. Subquery, và bẫy NOT IN với NULL

**Subquery** là một query lồng trong query khác. Có ba chỗ hay dùng:

- Trong `WHERE`: `IN (subquery)`, `EXISTS (subquery)`, hoặc so sánh với một giá trị đơn (`> (SELECT AVG(...))`).
- Trong `FROM`: như một bảng tạm (derived table), ví dụ các bảng tổng hợp sẵn ở phần 8.
- Trong `SELECT`: subquery trả về đúng một giá trị cho mỗi dòng.

Subquery **tương quan** (correlated) là subquery tham chiếu tới dòng của query ngoài, như `WHERE o.customer_id = c.id` bên trong `NOT EXISTS`. Về mặt logic nó được tính lại cho từng dòng ngoài; optimizer thường viết lại nó thành một phép join (semi-join hoặc anti-join) để chạy nhanh hơn.

**Bẫy `NOT IN` với NULL.** Tìm khách chưa từng mua bằng `WHERE id NOT IN (SELECT customer_id FROM orders)` có vẻ tự nhiên, nhưng trên dữ liệu mẫu nó trả về **rỗng**, trong khi đáp án đúng là Chi. Theo dõi từng bước với dòng Chi (id = 3):

1. Subquery trả về danh sách `(1, 1, 2, NULL, 2, 4)`; NULL đến từ đơn vãng lai số 4.
2. `3 NOT IN (1, 1, 2, NULL, 2, 4)` được định nghĩa là `3 <> 1 AND 3 <> 1 AND 3 <> 2 AND 3 <> NULL AND 3 <> 2 AND 3 <> 4`.
3. Các vế là TRUE, trừ `3 <> NULL` là UNKNOWN.
4. `TRUE AND UNKNOWN` = UNKNOWN (bảng logic ở phần 3), nên cả biểu thức là UNKNOWN và dòng Chi bị loại. Mọi dòng khác cũng chung số phận.

Chỉ cần **một** NULL trong danh sách là `NOT IN` không bao giờ trả về TRUE. `NOT EXISTS` không bị vấn đề này, vì nó chỉ hỏi "có dòng nào khớp hay không", mà `o.customer_id = 3` với dòng NULL là UNKNOWN, tức là không khớp. Vì vậy khi viết anti-join, hãy ưu tiên `NOT EXISTS` (hoặc LEFT JOIN ... IS NULL). `IN` (không có NOT) thì an toàn hơn: vế NULL chỉ làm một phép OR thêm UNKNOWN, các giá trị khớp vẫn ra TRUE.
:::
:::en
## 9. Subqueries, and the NOT IN with NULL trap

A **subquery** is a query nested inside another. Three common places:

- In `WHERE`: `IN (subquery)`, `EXISTS (subquery)`, or a comparison with a single value (`> (SELECT AVG(...))`).
- In `FROM`: as a derived table, like the pre-aggregated tables in section 8.
- In `SELECT`: a subquery returning exactly one value per row.

A **correlated** subquery refers to the outer query's row, like `WHERE o.customer_id = c.id` inside `NOT EXISTS`. Logically it's re-evaluated for each outer row; the optimizer often rewrites it into a join (a semi-join or anti-join) to run faster.

**The `NOT IN` with NULL trap.** Finding customers who never ordered with `WHERE id NOT IN (SELECT customer_id FROM orders)` feels natural, but on the sample data it returns **nothing**, while the right answer is Chi. Follow Chi's row (id = 3) step by step:

1. The subquery returns `(1, 1, 2, NULL, 2, 4)`; the NULL comes from guest order 4.
2. `3 NOT IN (1, 1, 2, NULL, 2, 4)` is defined as `3 <> 1 AND 3 <> 1 AND 3 <> 2 AND 3 <> NULL AND 3 <> 2 AND 3 <> 4`.
3. Every term is TRUE except `3 <> NULL`, which is UNKNOWN.
4. `TRUE AND UNKNOWN` = UNKNOWN (truth table in section 3), so the whole expression is UNKNOWN and Chi's row is dropped. Every other row shares the same fate.

A **single** NULL in the list means `NOT IN` can never return TRUE. `NOT EXISTS` doesn't have this problem, because it only asks "is there any matching row", and `o.customer_id = 3` on the NULL row is UNKNOWN, i.e. not a match. So for anti-joins, prefer `NOT EXISTS` (or LEFT JOIN ... IS NULL). Plain `IN` (without NOT) is safer: the NULL term only adds an UNKNOWN to an OR chain, and matching values still come out TRUE.
:::

```sql
-- ❌ Returns no rows: the subquery contains a NULL (guest order 4)
SELECT name FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);

-- ✅ Returns Chi
SELECT name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

-- Subquery compared with a single value: customers whose total spend beats the average order
SELECT name FROM customers
WHERE id IN (
  SELECT customer_id FROM orders
  GROUP BY customer_id
  HAVING SUM(total) > (SELECT AVG(total) FROM orders)
);
```

:::vi
Phần nâng cao như CTE (`WITH`) và window function có trong bài [SQL nâng cao](#/backend/junior/sql-advanced).
:::
:::en
Advanced features like CTEs (`WITH`) and window functions are in [Advanced SQL](#/backend/junior/sql-advanced).
:::

:::vi
## 10. INSERT, UPDATE, DELETE và SQL injection

Thay đổi dữ liệu cần cẩn thận như đọc. `UPDATE` và `DELETE` dùng chính cơ chế `WHERE` ở phần 3 để chọn dòng: database tìm mọi dòng làm điều kiện TRUE rồi sửa hoặc xóa chúng. Không có `WHERE` nghĩa là điều kiện đúng với mọi dòng, tức là **cả bảng**. Quy tắc vàng:

1. Viết `SELECT` với cùng điều kiện trước, xem sẽ ảnh hưởng bao nhiêu dòng và là những dòng nào.
2. Trên production, chạy trong transaction (`BEGIN`), kiểm tra số dòng bị ảnh hưởng mà database báo lại, rồi mới `COMMIT`; sai thì `ROLLBACK`. Xem thêm [Transaction và ACID](#/backend/junior/transactions-acid).

**SQL injection xảy ra thế nào.** Khi bạn nối chuỗi để tạo query, dữ liệu người dùng trở thành **một phần của văn bản SQL** trước bước parse. Với `name = "x' OR '1'='1"`, câu query trở thành `... WHERE name = 'x' OR '1'='1'`: dấu nháy trong dữ liệu đã đóng chuỗi sớm, và phần còn lại được parser hiểu là **lệnh**. Điều kiện luôn đúng, kẻ tấn công đọc được mọi dòng; với dữ liệu khéo hơn, họ có thể ghép thêm câu lệnh khác.

**Parameterized query chặn điều này từ gốc.** Bạn gửi câu SQL có chỗ trống (`$1` hoặc `?`) và gửi giá trị **riêng**. Với prepared statement phía server (ví dụ giao thức mở rộng của PostgreSQL), câu SQL được parse và lên kế hoạch khi chưa có giá trị; giá trị đến sau chỉ được dùng như **dữ liệu**, không bao giờ đi qua parser nữa, nên dấu nháy bên trong chỉ là một ký tự bình thường. Một số driver thay tham số ở phía client, nhưng vẫn dùng cơ chế escape chuẩn của driver thay vì để bạn tự nối chuỗi. Lưu ý: tham số chỉ thay được **giá trị**, không thay được tên bảng hay tên cột; với những thứ đó, hãy so với một danh sách cho phép (whitelist).
:::
:::en
## 10. INSERT, UPDATE, DELETE and SQL injection

Changing data needs as much care as reading it. `UPDATE` and `DELETE` use the same `WHERE` mechanism as section 3 to pick rows: the database finds every row that makes the condition TRUE and modifies or deletes it. No `WHERE` means the condition holds for every row, i.e. **the whole table**. Golden rules:

1. Write a `SELECT` with the same condition first, to see how many rows will be affected and which ones.
2. In production, run it inside a transaction (`BEGIN`), check the affected row count the database reports, then `COMMIT`; if it's wrong, `ROLLBACK`. See [Transactions and ACID](#/backend/junior/transactions-acid).

**How SQL injection happens.** When you build a query by string concatenation, user data becomes **part of the SQL text** before parsing. With `name = "x' OR '1'='1"`, the query becomes `... WHERE name = 'x' OR '1'='1'`: the quote in the data closed the string early, and the parser reads the rest as **code**. The condition is always true and the attacker reads every row; with more crafted input they can append other statements.

**Parameterized queries stop this at the root.** You send SQL with placeholders (`$1` or `?`) and send the values **separately**. With server-side prepared statements (e.g. PostgreSQL's extended protocol), the SQL is parsed and planned before any value exists; values arriving later are only used as **data** and never go through the parser, so a quote inside them is just an ordinary character. Some drivers substitute parameters on the client side, but they still use the driver's standard escaping instead of letting you concatenate. Note: parameters can only replace **values**, not table or column names; for those, check against an allowlist.
:::

```sql
INSERT INTO customers (name, city) VALUES ('Em', 'DN') RETURNING id;  -- RETURNING: PostgreSQL (MySQL: LAST_INSERT_ID())

-- Check first, then change inside a transaction
SELECT count(*) FROM orders WHERE status = 'cancelled' AND created_at < now() - INTERVAL '1 year';
BEGIN;
DELETE FROM orders WHERE status = 'cancelled' AND created_at < now() - INTERVAL '1 year';
-- database reports e.g. "DELETE 42": matches the count above? then:
COMMIT;   -- otherwise ROLLBACK;

UPDATE orders SET status = 'cancelled' WHERE id = 3;
```

```mermaid
sequenceDiagram
    participant App as Node.js app
    participant DB as PostgreSQL
    App->>DB: Parse "SELECT * FROM customers WHERE name = $1"
    DB-->>App: statement parsed and planned, no values yet
    App->>DB: Bind value "x' OR '1'='1"
    Note over DB: value is pure data, never parsed as SQL
    App->>DB: Execute
    DB-->>App: rows where name equals that exact string (none)
```

```ts
// ❌ SQL injection: name = "x' OR '1'='1" returns every customer
await pool.query(`SELECT * FROM customers WHERE name = '${name}'`)

// ✅ Parameterized (node-postgres uses $1, $2; mysql2 uses ?)
await pool.query('SELECT * FROM customers WHERE name = $1', [name])

// ✅ Identifiers can't be parameters: allowlist them
const sortable = new Set(['name', 'city'])
const column = sortable.has(req.query.sort) ? req.query.sort : 'name'
await pool.query(`SELECT * FROM customers ORDER BY ${column} LIMIT $1`, [20])
```

:::vi
## 11. Lỗi hay gặp

- **So sánh với NULL bằng `=` hoặc `<>`** thay vì `IS NULL` / `IS NOT NULL`. Kết quả là UNKNOWN nên dòng bị loại âm thầm.
- **`NOT IN` với subquery có thể trả NULL**: kết quả rỗng. Dùng `NOT EXISTS`.
- **`COUNT(*)` sau LEFT JOIN**, khiến dòng "không có gì" vẫn được đếm là 1. Dùng `COUNT(cột_bên_phải)`.
- **Lọc cột bảng phải trong `WHERE` sau LEFT JOIN**, biến nó thành INNER JOIN. Đặt điều kiện vào `ON`.
- **`SUM` sau khi join với hai bảng con**: số dòng bị nhân, tổng bị gấp nhiều lần. Tổng hợp từng bảng con trước rồi mới join.
- **Dùng alias của `SELECT` trong `WHERE`**, hoặc hàm tổng hợp trong `WHERE`.
- **`LIMIT` không có `ORDER BY`**: kết quả không xác định, phân trang có thể trùng hoặc sót dòng.
- **`UPDATE`/`DELETE` quên `WHERE`**, hoặc không kiểm tra trước bằng `SELECT`.
- **Nối chuỗi để tạo query** (SQL injection).
- **`SELECT *` trong code production**: lấy thừa dữ liệu, tốn băng thông, và code dễ hỏng khi bảng thêm hoặc đổi cột.
:::
:::en
## 11. Common mistakes

- **Comparing with NULL using `=` or `<>`** instead of `IS NULL` / `IS NOT NULL`. The result is UNKNOWN, so rows are silently dropped.
- **`NOT IN` with a subquery that can return NULL**: empty result. Use `NOT EXISTS`.
- **`COUNT(*)` after a LEFT JOIN**, so "nothing" rows still count as 1. Use `COUNT(right_table_column)`.
- **Filtering a right-table column in `WHERE` after a LEFT JOIN**, turning it into an INNER JOIN. Put the condition in `ON`.
- **`SUM` after joining two child tables**: rows multiply and totals are inflated. Aggregate each child first, then join.
- **Using a `SELECT` alias in `WHERE`**, or an aggregate in `WHERE`.
- **`LIMIT` without `ORDER BY`**: nondeterministic results; pagination may repeat or skip rows.
- **`UPDATE`/`DELETE` without a `WHERE`**, or without checking with a `SELECT` first.
- **Building queries by string concatenation** (SQL injection).
- **`SELECT *` in production code**: fetches more than needed, wastes bandwidth, and code breaks easily when columns are added or changed.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. INNER JOIN và LEFT JOIN khác nhau thế nào? / What's the difference between INNER JOIN and LEFT JOIN?</summary>

:::vi
INNER JOIN chỉ trả về các cặp dòng mà điều kiện `ON` đúng, nên dòng không khớp ở bên nào cũng bị loại. LEFT JOIN cũng tìm các cặp khớp, nhưng với mỗi dòng bên trái không khớp với dòng nào, nó vẫn xuất một dòng với NULL ở các cột bên phải. Ví dụ "liệt kê mọi khách hàng kèm số đơn, kể cả khách chưa mua" thì phải dùng LEFT JOIN và `COUNT(o.id)`, không phải `COUNT(*)`. "Tìm khách chưa từng mua" thì dùng LEFT JOIN rồi `WHERE o.id IS NULL`, hoặc `NOT EXISTS`. Em cũng lưu ý điều kiện lọc bảng phải nên đặt trong `ON`, đặt trong `WHERE` sẽ biến LEFT JOIN thành INNER JOIN.
:::
:::en
INNER JOIN returns only row pairs where the `ON` condition is true, so non-matching rows on either side are dropped. LEFT JOIN finds the same pairs, but for each left row that matches nothing it still emits one row with NULLs in the right-hand columns. For "list every customer with their order count, including those who never bought", you need LEFT JOIN with `COUNT(o.id)`, not `COUNT(*)`. For "find customers who never bought", use LEFT JOIN with `WHERE o.id IS NULL`, or `NOT EXISTS`. I'd also point out that filters on the right table belong in `ON`; putting them in `WHERE` turns the LEFT JOIN into an INNER JOIN.
:::

</details>

<details>
<summary>Q2. WHERE và HAVING khác nhau thế nào? / WHERE vs HAVING?</summary>

:::vi
WHERE lọc từng dòng trước khi GROUP BY, nên không dùng được hàm tổng hợp: lúc đó chưa có nhóm nào. HAVING lọc các nhóm sau khi đã tính tổng hợp, nên dùng được `SUM`, `COUNT`. Nếu điều kiện không liên quan đến tổng hợp thì nên đặt ở WHERE, vì lọc sớm giúp giảm số dòng phải gom nhóm. Ví dụ: `WHERE status = 'paid'` lọc đơn, rồi `HAVING SUM(total) > 1000` lọc khách hàng.
:::
:::en
WHERE filters rows before GROUP BY, so it can't use aggregates: no groups exist yet. HAVING filters groups after aggregation, so it can use `SUM` or `COUNT`. If a condition doesn't involve an aggregate, put it in WHERE, since filtering early means fewer rows to group. Example: `WHERE status = 'paid'` filters orders, then `HAVING SUM(total) > 1000` filters customers.
:::

</details>

<details>
<summary>Q3. Viết query tìm lương cao thứ hai trong bảng employees. / Write a query for the second-highest salary in an employees table.</summary>

:::vi
Đây là câu kinh điển. Cách đơn giản là lấy max của những lương nhỏ hơn lương max. Cách này tự xử lý trường hợp lương trùng nhau, và trả NULL nếu không có lương thứ hai (vì `MAX` trên tập rỗng là NULL). Cách thứ hai dùng `DISTINCT` với `OFFSET`; cách này trả về không dòng nào thay vì NULL khi không có lương thứ hai. `DISTINCT` là bắt buộc, nếu không hai người cùng lương cao nhất sẽ khiến `OFFSET 1` trả lại chính lương cao nhất. Ở cấp cao hơn có thể dùng window function `DENSE_RANK()`, tổng quát được cho lương cao thứ N.
:::
:::en
A classic. The simple approach takes the max of salaries below the overall max. It handles duplicate salaries and returns NULL when there's no second value (since `MAX` over an empty set is NULL). The second approach uses `DISTINCT` with `OFFSET`; it returns no row rather than NULL when there's no second salary. `DISTINCT` is essential, otherwise two people sharing the top salary make `OFFSET 1` return the top salary again. At higher levels you can use the `DENSE_RANK()` window function, which generalizes to the Nth highest.
:::

```sql
SELECT MAX(salary) FROM employees
WHERE salary < (SELECT MAX(salary) FROM employees);

SELECT DISTINCT salary FROM employees
ORDER BY salary DESC
LIMIT 1 OFFSET 1;   -- returns no row (not NULL) if there's no second salary
```

</details>

<details>
<summary>Q4. Đoán kết quả: COUNT(*), COUNT(city), COUNT(DISTINCT city) trên bảng customers mẫu. / Predict the output of COUNT(*), COUNT(city), COUNT(DISTINCT city) on the sample customers table.</summary>

:::vi
Bảng có 4 dòng, city là HCM, HN, HCM, NULL. `COUNT(*)` đếm mọi dòng nên là 4. `COUNT(city)` bỏ qua NULL nên là 3. `COUNT(DISTINCT city)` đếm giá trị khác nhau không NULL, gồm HCM và HN, nên là 2. Điểm mấu chốt là các hàm tổng hợp trên một cột đều bỏ qua NULL, chỉ `COUNT(*)` là đếm dòng. Tương tự, `AVG(col)` chia cho số giá trị không NULL chứ không chia cho tổng số dòng.
:::
:::en
The table has 4 rows with cities HCM, HN, HCM, NULL. `COUNT(*)` counts all rows: 4. `COUNT(city)` skips NULL: 3. `COUNT(DISTINCT city)` counts distinct non-NULL values, HCM and HN: 2. The key point is that column aggregates ignore NULL; only `COUNT(*)` counts rows. Likewise, `AVG(col)` divides by the number of non-NULL values, not the total row count.
:::

</details>

<details>
<summary>Q5. Thứ tự thực thi của một câu SELECT là gì? / What is the execution order of a SELECT statement?</summary>

:::vi
Về mặt logic: FROM và JOIN, rồi WHERE, GROUP BY, HAVING, SELECT, DISTINCT, ORDER BY, cuối cùng là LIMIT. Mỗi bước nhận tập dòng từ bước trước. Vì vậy alias trong SELECT không dùng được trong WHERE nhưng dùng được trong ORDER BY, và hàm tổng hợp chỉ dùng được từ HAVING trở đi. Em cũng sẽ nói thêm đây là thứ tự logic, định nghĩa kết quả đúng; optimizer có thể thực thi vật lý theo cách khác, ví dụ đẩy điều kiện lọc xuống trước khi join, miễn kết quả không đổi.
:::
:::en
Logically: FROM and JOIN, then WHERE, GROUP BY, HAVING, SELECT, DISTINCT, ORDER BY, and finally LIMIT. Each step takes the rows from the previous one. That's why a SELECT alias can't be used in WHERE but can in ORDER BY, and aggregates are only usable from HAVING on. I'd add that this is the logical order, which defines the correct result; the optimizer may execute it physically differently, for example pushing filters below the join, as long as the result is the same.
:::

</details>

<details>
<summary>Q6. Vì sao query này không trả về dòng nào, và sửa thế nào? / Why does this query return no rows, and how do you fix it?</summary>

```sql
SELECT name FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);
```

:::vi
Vì cột `orders.customer_id` có giá trị NULL (đơn của khách vãng lai). `id NOT IN (...)` tương đương một chuỗi `id <> x AND ...`, và vế `id <> NULL` luôn là UNKNOWN. TRUE AND UNKNOWN vẫn là UNKNOWN, mà WHERE chỉ giữ dòng TRUE, nên mọi dòng bị loại. Cách sửa tốt nhất là `NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`, vì nó chỉ kiểm tra có dòng khớp hay không và không bị NULL ảnh hưởng. Cách khác là thêm `WHERE customer_id IS NOT NULL` vào subquery, nhưng dễ quên khi người khác sửa query sau này.
:::
:::en
Because `orders.customer_id` contains a NULL (the guest order). `id NOT IN (...)` is equivalent to a chain of `id <> x AND ...`, and the term `id <> NULL` is always UNKNOWN. TRUE AND UNKNOWN is still UNKNOWN, and WHERE only keeps TRUE rows, so every row is dropped. The best fix is `NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`, since it only checks whether a matching row exists and isn't affected by NULLs. Alternatively add `WHERE customer_id IS NOT NULL` to the subquery, but that's easy to lose when someone edits the query later.
:::

</details>

:::vi
## 13. Tóm tắt

- SQL là ngôn ngữ khai báo: bạn mô tả kết quả, database parse, lên kế hoạch dựa trên thống kê và tự chọn cách thực thi.
- Thứ tự logic: FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT. Nó giải thích vì sao alias và hàm tổng hợp không dùng được trong WHERE.
- NULL tạo ra logic ba giá trị: so sánh với NULL là UNKNOWN, WHERE chỉ giữ TRUE. Dùng `IS NULL`, `COALESCE`, và `NOT EXISTS` thay cho `NOT IN`.
- INNER JOIN giữ cặp khớp; LEFT JOIN giữ thêm dòng trái không khớp với NULL. Điều kiện bảng phải đặt ở `ON`. JOIN có thể nhân số dòng.
- GROUP BY gom dòng thành nhóm với trạng thái tích lũy; `COUNT(col)`, `SUM`, `AVG` bỏ qua NULL; tổng hợp từng bảng con trước khi join nhiều bảng.
- Luôn dùng parameterized query; luôn có WHERE và kiểm tra trước khi UPDATE/DELETE.
:::
:::en
## 13. Summary

- SQL is declarative: you describe the result; the database parses it, plans using statistics, and picks how to execute it.
- Logical order: FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT. It explains why aliases and aggregates don't work in WHERE.
- NULL brings three-valued logic: comparisons with NULL are UNKNOWN, and WHERE keeps only TRUE. Use `IS NULL`, `COALESCE`, and `NOT EXISTS` instead of `NOT IN`.
- INNER JOIN keeps matching pairs; LEFT JOIN also keeps unmatched left rows with NULLs. Right-table conditions go in `ON`. JOINs can multiply rows.
- GROUP BY collects rows into groups with accumulated state; `COUNT(col)`, `SUM` and `AVG` skip NULLs; aggregate each child table before joining several.
- Always use parameterized queries; always have a WHERE, and check first, before UPDATE/DELETE.
:::
