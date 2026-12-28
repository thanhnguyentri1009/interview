---
title_vi: Thiết kế CSDL và chuẩn hóa
title_en: Database design and normalization
summary_vi: Thiết kế bảng sai từ đầu thì code càng viết càng khổ. Bài này giải thích khóa chính, khóa ngoại và cách database thực sự kiểm tra chúng, các loại quan hệ, khái niệm phụ thuộc hàm làm nền cho chuẩn hóa, rồi đi từng bước từ một bảng "phẳng" lên 1NF, 2NF, 3NF và BCNF, cuối cùng là khi nào nên phi chuẩn hóa.
summary_en: A bad table design makes every line of code harder. This explains primary and foreign keys and how the database actually enforces them, relationship types, functional dependencies as the foundation of normalization, then walks step by step from one flat table up through 1NF, 2NF, 3NF and BCNF, and finally when to denormalize.
tags: database, sql, normalization, schema-design, interview
---

:::vi
## 1. Vấn đề: dữ liệu lặp lại thì sớm muộn cũng sai

Giả sử bạn lưu đơn hàng trong một bảng duy nhất, mỗi dòng gồm: mã đơn, email khách, tên khách, tên sản phẩm, giá sản phẩm, số lượng. Khách An mua 50 đơn thì email của An bị lưu 50 lần. Khi An đổi email, bạn phải sửa 50 dòng; sót một dòng là dữ liệu mâu thuẫn. Đây gọi là các **bất thường dữ liệu** (data anomalies):

- **Update anomaly**: cùng một thông tin nằm nhiều chỗ, sửa không hết thì mâu thuẫn. Câu hỏi "email của An là gì?" bỗng có hai đáp án.
- **Insert anomaly**: không thể thêm một sản phẩm mới nếu chưa có ai mua, vì mỗi dòng phải là một đơn hàng. Bạn sẽ phải chèn một "đơn hàng giả" với các cột khác để NULL.
- **Delete anomaly**: xóa đơn hàng cuối cùng của một sản phẩm thì mất luôn thông tin giá của sản phẩm đó.

Gốc rễ của cả ba là **một bảng đang lưu nhiều "sự thật" độc lập trộn lẫn vào nhau**: sự thật về khách hàng, về sản phẩm và về đơn hàng. **Chuẩn hóa** (normalization) là quá trình tách dữ liệu thành các bảng sao cho **mỗi sự thật chỉ được lưu ở một nơi**, rồi liên kết các bảng bằng khóa. Bài này sẽ cho bạn công cụ để *chứng minh* một bảng có vấn đề, thay vì chỉ cảm thấy "có vẻ lặp".
:::
:::en
## 1. The problem: duplicated data eventually goes wrong

Suppose you store orders in a single table where each row has: order id, customer email, customer name, product name, product price, quantity. If customer An places 50 orders, An's email is stored 50 times. When An changes email, you must update 50 rows; miss one and the data contradicts itself. These are **data anomalies**:

- **Update anomaly**: the same fact lives in many places; update some but not all and they disagree. "What is An's email?" suddenly has two answers.
- **Insert anomaly**: you can't add a new product until someone buys it, because every row must be an order. You'd have to insert a "fake order" with other columns NULL.
- **Delete anomaly**: deleting a product's last order also deletes that product's price.

The root of all three is **one table storing several independent "facts" mixed together**: facts about customers, about products and about orders. **Normalization** is the process of splitting data into tables so that **each fact is stored in exactly one place**, then linking the tables with keys. This article gives you the tools to *prove* a table has a problem, rather than just sensing that it "looks repetitive".
:::

:::vi
## 2. Khóa: primary key, candidate key và foreign key

**Primary key (khóa chính)** là một hoặc nhiều cột xác định **duy nhất** mỗi dòng; không được NULL, không trùng. Database thực thi điều này bằng cách tạo một **unique index** trên khóa chính: mỗi lần INSERT, nó tra index xem giá trị đã tồn tại chưa, nếu có thì báo lỗi vi phạm unique. Trong MySQL InnoDB, bảng còn được lưu vật lý theo thứ tự khóa chính (clustered index), xem bài [Index](#/backend/middle/database-indexing).

Một bảng có thể có nhiều tập cột đều xác định duy nhất mỗi dòng, gọi là các **candidate key (khóa ứng viên)**. Ví dụ bảng `users` có `id`, `email` và `citizen_id` đều duy nhất. Ta chọn một làm khóa chính, các khóa còn lại đặt `UNIQUE`. Hai kiểu lựa chọn:

- **Surrogate key** (khóa thay thế): một ID không mang ý nghĩa nghiệp vụ, như số tự tăng (`BIGSERIAL` trong PostgreSQL, `BIGINT AUTO_INCREMENT` trong MySQL) hoặc UUID. Đây là lựa chọn phổ biến nhất.
- **Natural key** (khóa tự nhiên): một giá trị có sẵn trong nghiệp vụ, như email hay mã số thuế. Rủi ro là giá trị đó có thể thay đổi, khi đó mọi khóa ngoại trỏ tới nó đều phải sửa. Thường ta dùng surrogate key làm khóa chính và đặt `UNIQUE` cho natural key.

**Foreign key (khóa ngoại)** là cột trỏ tới khóa (thường là khóa chính) của bảng khác, ví dụ `orders.customer_id` trỏ tới `customers.id`. Nó bảo đảm **toàn vẹn tham chiếu** (referential integrity): không có đơn hàng nào trỏ tới khách hàng không tồn tại. Database thực thi điều này theo các bước:

1. **Khi INSERT hoặc UPDATE bảng con** (`orders`): database tra khóa chính của bảng cha (`customers`) qua index của nó. Không tìm thấy thì từ chối. Trong PostgreSQL, nó còn đặt một khóa nhẹ (`FOR KEY SHARE`) lên dòng cha cho tới hết transaction, để không ai xóa khách hàng đó giữa chừng.
2. **Khi DELETE hoặc UPDATE khóa của bảng cha** (`customers`): database phải tìm trong bảng con xem còn dòng nào trỏ tới không. Nếu cột `orders.customer_id` **không có index**, bước này là quét toàn bộ bảng `orders`, cho *mỗi* khách hàng bị xóa. Đây là lý do phải index cột khóa ngoại. PostgreSQL **không** tự tạo index này; MySQL InnoDB thì bắt buộc có index và tự tạo nếu chưa có.
3. Nếu tìm thấy dòng con, hành vi phụ thuộc `ON DELETE`: `RESTRICT`/`NO ACTION` (từ chối xóa), `CASCADE` (xóa luôn các dòng con), `SET NULL` (đặt khóa ngoại thành NULL).

**Các ràng buộc khác**: `NOT NULL`, `UNIQUE`, `CHECK (price >= 0)`, `DEFAULT`. Ràng buộc trong database là **lớp bảo vệ cuối cùng**: dù code có bug, có script chạy tay hay một service khác ghi vào, dữ liệu sai vẫn bị chặn. Validate ở code cho thông báo lỗi đẹp; ràng buộc ở database cho sự bảo đảm.
:::
:::en
## 2. Keys: primary, candidate and foreign

A **primary key** is one or more columns that **uniquely** identify each row; never NULL, never duplicated. The database enforces this by creating a **unique index** on the primary key: on every INSERT it looks the value up in the index and raises a unique-violation error if it already exists. In MySQL InnoDB, the table is also physically stored in primary key order (a clustered index); see the [Indexing](#/backend/middle/database-indexing) article.

A table may have several column sets that each uniquely identify a row; these are **candidate keys**. For example, a `users` table where `id`, `email` and `citizen_id` are all unique. You pick one as the primary key and mark the others `UNIQUE`. Two kinds of choice:

- **Surrogate key**: an ID with no business meaning, such as an auto-increment number (`BIGSERIAL` in PostgreSQL, `BIGINT AUTO_INCREMENT` in MySQL) or a UUID. This is the most common choice.
- **Natural key**: a value that already exists in the business, such as an email or tax code. The risk is that it can change, and then every foreign key pointing at it must be updated. Usually you use a surrogate primary key and put `UNIQUE` on the natural key.

A **foreign key** is a column pointing to a key (usually the primary key) of another table, e.g. `orders.customer_id` pointing to `customers.id`. It guarantees **referential integrity**: no order points to a nonexistent customer. The database enforces it in steps:

1. **On INSERT or UPDATE of the child table** (`orders`): the database looks up the parent's (`customers`) primary key via its index. Not found means rejection. PostgreSQL also takes a light lock (`FOR KEY SHARE`) on the parent row until the transaction ends, so nobody deletes that customer halfway through.
2. **On DELETE or key UPDATE of the parent table** (`customers`): the database must search the child table for rows still pointing at it. If `orders.customer_id` has **no index**, this step scans the entire `orders` table, for *each* deleted customer. That's why foreign key columns need indexes. PostgreSQL does **not** create this index automatically; MySQL InnoDB requires one and creates it if missing.
3. If child rows are found, behaviour depends on `ON DELETE`: `RESTRICT`/`NO ACTION` (refuse the delete), `CASCADE` (delete the child rows too), `SET NULL` (set the foreign key to NULL).

**Other constraints**: `NOT NULL`, `UNIQUE`, `CHECK (price >= 0)`, `DEFAULT`. Database constraints are the **last line of defence**: even with buggy code, a manual script or another service writing to the table, bad data is still blocked. Validation in code gives nice error messages; constraints in the database give guarantees.
:::

```mermaid
sequenceDiagram
    participant App
    participant Orders as "orders (child)"
    participant Cust as "customers (parent)"
    App->>Orders: INSERT order with customer_id 7
    Orders->>Cust: lookup id 7 via primary key index
    Cust-->>Orders: found, lock row FOR KEY SHARE
    Orders-->>App: insert OK
    App->>Cust: DELETE customer 7
    Cust->>Orders: any rows with customer_id 7
    Note over Orders: uses index on customer_id or scans the whole table
    Orders-->>Cust: 1 row found
    Cust-->>App: error, foreign key violation (RESTRICT)
```

:::vi
## 3. Các loại quan hệ

- **Một–một (1:1)**: mỗi user có đúng một hồ sơ chi tiết. Cài đặt bằng khóa ngoại có `UNIQUE` (hoặc dùng chung khóa chính). Thường dùng để tách các cột ít dùng hoặc nhạy cảm ra bảng riêng, để bảng chính gọn và phân quyền dễ hơn.
- **Một–nhiều (1:N)**: một khách hàng có nhiều đơn hàng. Khóa ngoại đặt ở **phía "nhiều"**: `orders.customer_id`. Vì sao không đặt ở phía "một"? Vì `customers.order_ids` sẽ phải chứa một danh sách, vi phạm 1NF như mục 5 giải thích.
- **Nhiều–nhiều (N:M)**: một sinh viên học nhiều môn, một môn có nhiều sinh viên. Database quan hệ **không** biểu diễn trực tiếp được, phải dùng **bảng trung gian** (junction table) chứa hai khóa ngoại, ví dụ `enrollments(student_id, course_id)`. Thực chất đây là tách N:M thành hai quan hệ 1:N. Bảng trung gian cũng là chỗ lưu thuộc tính của chính mối quan hệ, như ngày đăng ký hay điểm số.

Sơ đồ biểu diễn các bảng và quan hệ gọi là **ERD** (Entity–Relationship Diagram). Trong phỏng vấn, bạn thường được yêu cầu vẽ nhanh một ERD cho một bài toán. ERD dưới đây là schema đơn hàng đã chuẩn hóa mà ta sẽ xây dựng từng bước ở mục 6; ký hiệu `||--o{` đọc là "một – không hoặc nhiều".
:::
:::en
## 3. Relationship types

- **One-to-one (1:1)**: each user has exactly one detailed profile. Implemented with a `UNIQUE` foreign key (or a shared primary key). Often used to move rarely used or sensitive columns into their own table, keeping the main table lean and permissions simpler.
- **One-to-many (1:N)**: a customer has many orders. The foreign key goes on the **"many" side**: `orders.customer_id`. Why not on the "one" side? Because `customers.order_ids` would have to hold a list, violating 1NF as section 5 explains.
- **Many-to-many (N:M)**: a student takes many courses, and a course has many students. A relational database **can't** represent this directly; you need a **junction table** with two foreign keys, e.g. `enrollments(student_id, course_id)`. In effect it splits N:M into two 1:N relationships. The junction table is also where attributes of the relationship itself live, such as enrollment date or grade.

A diagram of tables and relationships is an **ERD** (Entity–Relationship Diagram). In interviews you're often asked to sketch one quickly. The ERD below is the normalized order schema we'll build step by step in section 6; the `||--o{` notation reads "one to zero or many".
:::

```mermaid
erDiagram
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : "appears in"
    CUSTOMERS {
        bigint id PK
        varchar email UK
        varchar name
    }
    ORDERS {
        bigint id PK
        bigint customer_id FK
        varchar status
        timestamptz created_at
    }
    ORDER_ITEMS {
        bigint order_id PK
        bigint product_id PK
        int quantity
        numeric unit_price
    }
    PRODUCTS {
        bigint id PK
        varchar sku UK
        varchar name
        numeric price
    }
```

```sql
CREATE TABLE customers (
  id         BIGSERIAL PRIMARY KEY,
  email      VARCHAR(255) NOT NULL UNIQUE,
  name       VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id    BIGSERIAL PRIMARY KEY,
  sku   VARCHAR(50) NOT NULL UNIQUE,
  name  VARCHAR(200) NOT NULL,
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0)   -- money: NUMERIC/DECIMAL, never FLOAT
);

-- 1:N  customer -> orders
CREATE TABLE orders (
  id          BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status      VARCHAR(20) NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- N:M  orders <-> products, via a junction table with its own attributes
CREATE TABLE order_items (
  order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products(id),
  quantity   INT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12, 2) NOT NULL,   -- price at purchase time (see section 8)
  PRIMARY KEY (order_id, product_id)    -- composite key: a product appears once per order
);

-- PostgreSQL doesn't index foreign key columns automatically; add indexes for joins and deletes
CREATE INDEX idx_orders_customer ON orders (customer_id);
CREATE INDEX idx_order_items_product ON order_items (product_id);
-- order_items.order_id is already covered: it's the first column of the primary key
```

:::vi
## 4. Phụ thuộc hàm: công cụ để "chứng minh" thiết kế sai

Mọi dạng chuẩn đều được định nghĩa dựa trên một khái niệm: **phụ thuộc hàm (functional dependency)**. Ta viết `A → B` (đọc là "A xác định B") nếu **hai dòng bất kỳ có cùng giá trị A thì chắc chắn có cùng giá trị B**. Nói cách khác, biết A thì tra ra được đúng một B.

Ví dụ trong nghiệp vụ bán hàng:

- `customer_email → customer_name`: cùng email thì là cùng một khách, cùng tên.
- `product_name → product_price`: mỗi sản phẩm có một giá hiện tại.
- `(order_id, product_name) → qty`: trong một đơn, mỗi sản phẩm có một số lượng.
- `order_id → customer_email`: mỗi đơn thuộc về một khách.

Hai điều quan trọng cần hiểu:

1. Phụ thuộc hàm là **quy tắc nghiệp vụ**, không phải thứ suy ra từ dữ liệu mẫu. Nhìn bảng thấy mọi khách tên "An" đều có cùng email không có nghĩa là `name → email`, vì hai người khác nhau hoàn toàn có thể trùng tên. Bạn phải hỏi: "theo nghiệp vụ, điều này có *luôn* đúng không?"
2. **Khóa** chính là tập cột xác định *tất cả* các cột còn lại. Nếu `X → mọi cột` và không bỏ bớt được cột nào khỏi X, thì X là một candidate key.

Với công cụ này, có thể phát biểu lại bất thường dữ liệu một cách chính xác: **bất thường xảy ra khi một bảng chứa phụ thuộc hàm mà vế trái không phải là khóa**. Ví dụ `customer_email → customer_name` nằm trong bảng đơn hàng, mà `customer_email` không phải khóa của bảng đó, nên cùng một cặp (email, tên) bị lặp ở nhiều dòng. Mỗi dạng chuẩn loại bỏ một kiểu phụ thuộc "lạc chỗ" như vậy.
:::
:::en
## 4. Functional dependencies: the tool to "prove" a design is wrong

Every normal form is defined in terms of one concept: the **functional dependency**. We write `A → B` ("A determines B") if **any two rows with the same value of A necessarily have the same value of B**. In other words, knowing A lets you look up exactly one B.

Examples from a sales business:

- `customer_email → customer_name`: same email means the same customer, same name.
- `product_name → product_price`: each product has one current price.
- `(order_id, product_name) → qty`: within one order, each product has one quantity.
- `order_id → customer_email`: each order belongs to one customer.

Two important points:

1. A functional dependency is a **business rule**, not something inferred from sample data. Seeing that every customer named "An" in the table has the same email doesn't mean `name → email`, since two different people can share a name. You must ask: "by the business rules, is this *always* true?"
2. A **key** is exactly a set of columns that determines *all* the other columns. If `X → every column` and no column can be removed from X, then X is a candidate key.

With this tool you can restate data anomalies precisely: **anomalies happen when a table contains a functional dependency whose left side is not a key**. For instance, `customer_email → customer_name` sits in the orders table, but `customer_email` isn't that table's key, so the same (email, name) pair repeats across many rows. Each normal form removes one kind of such "misplaced" dependency.
:::

:::vi
## 5. Các dạng chuẩn: 1NF, 2NF, 3NF, BCNF

Các dạng chuẩn là những mức "sạch" tăng dần; đạt mức sau thì phải đạt mức trước. Trong thực tế, đạt **3NF** (hoặc BCNF) là đủ cho phần lớn hệ thống.

**1NF (First Normal Form)**: mỗi ô chứa **một giá trị nguyên tử**, không có nhóm lặp, và mỗi dòng xác định được bằng khóa.
- Vi phạm: cột `phones = '0901, 0902'`, hoặc các cột `phone1`, `phone2`, `phone3`.
- Vì sao có hại: muốn tìm "khách nào có số 0902" phải dùng `LIKE '%0902%'` (không dùng được index, còn khớp nhầm số `09021`); khách có số thứ tư thì phải sửa schema; không đặt được `UNIQUE` hay khóa ngoại lên từng số.
- Sửa: tách ra bảng `customer_phones(customer_id, phone)`, mỗi số một dòng.

**2NF**: đạt 1NF, và mọi cột không phải khóa phải phụ thuộc vào **toàn bộ** khóa, không chỉ một phần (không có **phụ thuộc bộ phận**, partial dependency). Chỉ liên quan khi khóa gồm nhiều cột.
- Vi phạm: bảng `order_items(order_id, product_id, quantity, product_name)` với khóa `(order_id, product_id)`. Có `product_id → product_name`, mà `product_id` chỉ là *một phần* của khóa.
- Hậu quả: tên sản phẩm lặp lại ở mọi đơn có sản phẩm đó.
- Sửa: chuyển `product_name` về bảng `products`.

**3NF**: đạt 2NF, và không có **phụ thuộc bắc cầu** (transitive dependency): cột không phải khóa không được phụ thuộc vào một cột không phải khóa khác.
- Vi phạm: `employees(id, name, department_id, department_name)`. Có chuỗi `id → department_id → department_name`; `department_name` phụ thuộc vào khóa chỉ "gián tiếp".
- Hậu quả: đổi tên phòng ban phải sửa mọi nhân viên của phòng đó; phòng ban chưa có nhân viên thì không có chỗ lưu tên.
- Sửa: tách bảng `departments(id, name)`.

Câu tóm tắt dễ nhớ cho 3NF: mọi cột không phải khóa phải phụ thuộc vào "**the key, the whole key, and nothing but the key**" (khóa, toàn bộ khóa, và chỉ khóa mà thôi). "The key" là 1NF, "the whole key" là 2NF, "nothing but the key" là 3NF.

**BCNF** (Boyce–Codd) chặt hơn 3NF: với *mọi* phụ thuộc hàm `X → Y` không tầm thường trong bảng, X phải là một khóa (hoặc chứa khóa). 3NF còn "tha" cho trường hợp Y là một phần của một candidate key; BCNF thì không. Ví dụ kinh điển: bảng `tutoring(student, subject, tutor)` với quy tắc mỗi gia sư chỉ dạy một môn (`tutor → subject`) và mỗi sinh viên học mỗi môn với một gia sư (`(student, subject) → tutor`). Bảng đạt 3NF nhưng không đạt BCNF vì `tutor` không phải khóa, nên "gia sư X dạy Toán" bị lặp ở mọi sinh viên của X. Tách thành `tutors(tutor, subject)` và `tutoring(student, tutor)` thì đạt BCNF, đổi lại không còn ràng buộc được "mỗi sinh viên chỉ một gia sư cho mỗi môn" bằng một `UNIQUE` đơn giản. Đây là trường hợp hiếm; ở mức fresher, hiểu ý tưởng là đủ.
:::
:::en
## 5. The normal forms: 1NF, 2NF, 3NF, BCNF

Normal forms are increasing levels of "cleanliness"; reaching a level requires the previous one. In practice, **3NF** (or BCNF) is enough for most systems.

**1NF (First Normal Form)**: each cell holds **one atomic value**, there are no repeating groups, and each row is identifiable by a key.
- Violation: a column `phones = '0901, 0902'`, or columns `phone1`, `phone2`, `phone3`.
- Why it hurts: finding "which customer has 0902" needs `LIKE '%0902%'` (no index use, and false matches like `09021`); a fourth number means changing the schema; you can't put `UNIQUE` or a foreign key on individual numbers.
- Fix: split into `customer_phones(customer_id, phone)`, one number per row.

**2NF**: 1NF, and every non-key column depends on the **whole** key, not just part of it (no **partial dependency**). Only relevant when the key has multiple columns.
- Violation: `order_items(order_id, product_id, quantity, product_name)` with key `(order_id, product_id)`. There's `product_id → product_name`, and `product_id` is only *part* of the key.
- Consequence: the product name repeats in every order containing that product.
- Fix: move `product_name` to `products`.

**3NF**: 2NF, and no **transitive dependency**: a non-key column must not depend on another non-key column.
- Violation: `employees(id, name, department_id, department_name)`. There's a chain `id → department_id → department_name`; `department_name` depends on the key only "indirectly".
- Consequence: renaming a department means updating all its employees; a department with no employees has nowhere to store its name.
- Fix: split out `departments(id, name)`.

The memorable summary for 3NF: every non-key column must depend on "**the key, the whole key, and nothing but the key**". "The key" is 1NF, "the whole key" is 2NF, "nothing but the key" is 3NF.

**BCNF** (Boyce–Codd) is stricter than 3NF: for *every* non-trivial functional dependency `X → Y` in the table, X must be a key (or contain one). 3NF still "excuses" the case where Y is part of a candidate key; BCNF doesn't. The classic example: `tutoring(student, subject, tutor)` with the rules that each tutor teaches one subject (`tutor → subject`) and each student has one tutor per subject (`(student, subject) → tutor`). The table is in 3NF but not BCNF because `tutor` isn't a key, so "tutor X teaches Maths" repeats for every student of X. Splitting into `tutors(tutor, subject)` and `tutoring(student, tutor)` reaches BCNF, at the cost of no longer enforcing "one tutor per subject per student" with a simple `UNIQUE`. This case is rare; at fresher level, understanding the idea is enough.
:::

:::vi
## 6. Ví dụ: chuẩn hóa từng bước một bảng đơn hàng

Bắt đầu từ một bảng "phẳng" như người mới hay tạo. Mỗi đơn có thể có nhiều sản phẩm, được nhét vào một ô:
:::
:::en
## 6. Example: normalizing an orders table step by step

Start from a "flat" table of the kind beginners often create. Each order may have several products, crammed into one cell:
:::

```text
Step 0: unnormalized
order_id | customer_email | customer_name | items
   1     | an@mail.com    | An            | "Phone A x1 @499; Case x2 @15"
   2     | an@mail.com    | An            | "Phone A x1 @499"
   3     | binh@mail.com  | Binh          | "Case x1 @15"
```

:::vi
**Bước 1, lên 1NF**: cột `items` chứa nhiều giá trị, phải tách thành nhiều dòng, mỗi dòng một sản phẩm của một đơn. Khóa của bảng mới là `(order_id, product_name)`.
:::
:::en
**Step 1, to 1NF**: the `items` column holds multiple values, so split it into rows, one per product per order. The new table's key is `(order_id, product_name)`.
:::

```text
Step 1: 1NF, key = (order_id, product_name)
order_id | customer_email | customer_name | product_name | product_price | qty
   1     | an@mail.com    | An            | Phone A      | 499           | 1
   1     | an@mail.com    | An            | Case         | 15            | 2
   2     | an@mail.com    | An            | Phone A      | 499           | 1
   3     | binh@mail.com  | Binh          | Case         | 15            | 1
```

:::vi
Giờ liệt kê các phụ thuộc hàm và so với khóa `(order_id, product_name)`:

| Phụ thuộc | Vế trái so với khóa | Vi phạm |
|---|---|---|
| `(order_id, product_name) → qty` | toàn bộ khóa | không |
| `order_id → customer_email, customer_name` | một phần khóa | 2NF |
| `product_name → product_price` | một phần khóa | 2NF |
| `customer_email → customer_name` | không phải khóa | 3NF (sau khi tách) |

**Bước 2, lên 2NF**: tách mỗi phụ thuộc bộ phận ra bảng riêng, với vế trái làm khóa. Thông tin đơn theo `order_id` đi một bảng, thông tin sản phẩm theo `product_name` đi một bảng, chỉ `qty` ở lại với khóa đầy đủ.
:::
:::en
Now list the functional dependencies and compare them with the key `(order_id, product_name)`:

| Dependency | Left side vs key | Violates |
|---|---|---|
| `(order_id, product_name) → qty` | whole key | none |
| `order_id → customer_email, customer_name` | part of key | 2NF |
| `product_name → product_price` | part of key | 2NF |
| `customer_email → customer_name` | not a key | 3NF (after splitting) |

**Step 2, to 2NF**: move each partial dependency into its own table with its left side as the key. Order facts keyed by `order_id` go to one table, product facts keyed by `product_name` to another, and only `qty` stays with the full key.
:::

```text
Step 2: 2NF
orders(order_id PK, customer_email, customer_name)
   1 | an@mail.com   | An
   2 | an@mail.com   | An        <- An's name still repeats per order
   3 | binh@mail.com | Binh
products(product_name PK, product_price)
   Phone A | 499
   Case    | 15
order_items(order_id, product_name, qty)  PK = both
   1 | Phone A | 1
   1 | Case    | 2
   2 | Phone A | 1
   3 | Case    | 1
```

:::vi
**Bước 3, lên 3NF**: bảng `orders` vẫn còn chuỗi bắc cầu `order_id → customer_email → customer_name`. Tách khách hàng ra bảng riêng. Đồng thời, vì tên sản phẩm và email có thể đổi, ta thay chúng bằng surrogate key (`product_id`, `customer_id`), và giữ `unit_price` trong `order_items` như một sự thật lịch sử (mục 8).
:::
:::en
**Step 3, to 3NF**: `orders` still has the transitive chain `order_id → customer_email → customer_name`. Split customers into their own table. Also, since product names and emails can change, replace them with surrogate keys (`product_id`, `customer_id`) and keep `unit_price` in `order_items` as a historical fact (section 8).
:::

```text
Step 3: 3NF (the schema in section 3)
customers(id PK, email UNIQUE, name)
products(id PK, sku UNIQUE, name, price)
orders(id PK, customer_id FK -> customers)
order_items(order_id FK, product_id FK, quantity, unit_price)  PK = (order_id, product_id)
```

:::vi
Kiểm tra lại ba bất thường: đổi email An giờ chỉ sửa **một dòng** trong `customers`; thêm sản phẩm mới không cần đơn hàng nào; xóa đơn cuối cùng của "Case" không làm mất giá của nó. Mỗi bước tách đều **không mất thông tin** (lossless): JOIN các bảng lại theo khóa sẽ cho đúng bảng ở Bước 1. Điều này đúng vì ta luôn tách theo một phụ thuộc hàm và để vế trái của nó ở cả hai bảng làm cầu nối. Sơ đồ dưới tóm tắt quy trình.
:::
:::en
Re-check the three anomalies: changing An's email now updates **one row** in `customers`; adding a new product needs no order; deleting the last order containing "Case" doesn't lose its price. Each split is **lossless**: joining the tables back on their keys reproduces exactly the Step 1 table. That holds because we always split along a functional dependency and keep its left side in both tables as the bridge. The diagram below summarizes the process.
:::

```mermaid
flowchart TD
    A["Flat table with multi-valued cells"] --> B{"Any cell holding a list or repeating columns?"}
    B -- yes --> B1["Split into one row per value, pick a key"] --> C
    B -- no --> C{"Non-key column depending on part of a composite key?"}
    C -- yes --> C1["Move it to a table keyed by that part"] --> D
    C -- no --> D{"Non-key column depending on another non-key column?"}
    D -- yes --> D1["Move the chain into its own table"] --> E
    D -- no --> E["3NF: each fact stored once"]
    E --> F{"Measured read bottleneck?"}
    F -- yes --> G["Denormalize deliberately with a sync mechanism"]
    F -- no --> H["Keep normalized"]
```

:::vi
## 7. Chọn kiểu dữ liệu đúng

Thiết kế CSDL không chỉ là tách bảng mà còn là chọn kiểu dữ liệu, vì kiểu dữ liệu cũng là một loại ràng buộc:

- **Tiền**: `NUMERIC`/`DECIMAL`, không bao giờ dùng `FLOAT`/`DOUBLE`. Số thực dấu phẩy động lưu số ở hệ nhị phân, và 0.1 trong hệ nhị phân là một phân số vô hạn tuần hoàn (giống 1/3 trong hệ thập phân), nên bị làm tròn. Cộng dồn nhiều lần sẽ lệch. `NUMERIC` lưu chính xác theo hệ thập phân. Cách khác là lưu số nguyên theo đơn vị nhỏ nhất (đồng, cent).
- **Thời gian**: PostgreSQL nên dùng `TIMESTAMPTZ` (lưu thời điểm tuyệt đối, chuẩn hóa về UTC bên trong); MySQL thường lưu UTC trong `DATETIME` hoặc dùng `TIMESTAMP`. Quy ước chung: lưu UTC, chuyển múi giờ khi hiển thị.
- **Chuỗi**: `VARCHAR(n)` khi có giới hạn rõ, `TEXT` cho nội dung dài.
- **Trạng thái**: chuỗi có `CHECK`, kiểu `ENUM`, hoặc bảng tham chiếu. ENUM gọn nhưng thêm giá trị mới cần migration; bảng tham chiếu linh hoạt nhất và cho phép lưu thêm thuộc tính như nhãn hiển thị.
- **Boolean**: `BOOLEAN` (MySQL thực chất là `TINYINT(1)`).
- **JSON**: PostgreSQL có `JSONB`, MySQL có `JSON`. Hữu ích cho dữ liệu linh hoạt (cấu hình, thuộc tính tùy biến), nhưng đừng dùng nó để né việc thiết kế bảng cho dữ liệu có cấu trúc rõ ràng và cần truy vấn, vì bạn sẽ mất khóa ngoại, `NOT NULL` và kiểu dữ liệu cho từng trường.
:::
:::en
## 7. Choosing the right data types

Database design isn't only splitting tables but also choosing data types, because a type is a constraint too:

- **Money**: `NUMERIC`/`DECIMAL`, never `FLOAT`/`DOUBLE`. Floating point stores numbers in binary, and 0.1 in binary is an infinitely repeating fraction (like 1/3 in decimal), so it gets rounded. Repeated sums drift. `NUMERIC` stores exact decimal values. Alternatively, store integers in the smallest unit (đồng, cents).
- **Time**: in PostgreSQL use `TIMESTAMPTZ` (an absolute instant, normalized to UTC internally); in MySQL, usually store UTC in `DATETIME` or use `TIMESTAMP`. The general convention: store UTC, convert time zones for display.
- **Strings**: `VARCHAR(n)` when there's a clear limit, `TEXT` for long content.
- **Statuses**: a string with `CHECK`, an `ENUM` type, or a lookup table. ENUMs are compact but adding values needs a migration; a lookup table is the most flexible and can hold extra attributes like display labels.
- **Booleans**: `BOOLEAN` (in MySQL it's really `TINYINT(1)`).
- **JSON**: PostgreSQL has `JSONB`, MySQL has `JSON`. Useful for flexible data (settings, custom attributes), but don't use it to avoid designing tables for clearly structured data you need to query, because you lose foreign keys, `NOT NULL` and per-field types.
:::

:::vi
## 8. Phi chuẩn hóa: khi nào và vì sao

Chuẩn hóa hoàn toàn có cái giá: đọc dữ liệu cần **JOIN nhiều bảng**. Mỗi JOIN là thêm việc tra index hoặc build hash table, có thể chậm với báo cáo lớn hoặc trang được tải liên tục. **Phi chuẩn hóa** (denormalization) là cố ý lưu trùng dữ liệu để đọc nhanh hơn, chấp nhận phải tự giữ cho chúng đồng bộ. Nói cách khác, bạn chuyển chi phí từ lúc đọc sang lúc ghi, và nhận thêm rủi ro bất thường dữ liệu mà chuẩn hóa vốn loại bỏ.

Ví dụ hợp lý:

- **Lưu giá tại thời điểm mua** trong `order_items.unit_price`. Thực ra đây không phải trùng lặp: giá trong `products` là giá *hiện tại*, còn `unit_price` là *sự thật lịch sử* của đơn hàng. Hai giá trị có phụ thuộc hàm khác nhau (`product_id → price` và `(order_id, product_id) → unit_price`). Nếu không lưu, khi đổi giá sản phẩm thì hóa đơn cũ cũng đổi theo, sai hoàn toàn. Địa chỉ giao hàng của đơn cũng vậy.
- **Cột đếm** như `posts.comment_count` thay vì `COUNT(*)` mỗi lần hiển thị. Phải tăng nó trong cùng transaction với việc chèn comment, nếu không hai giá trị sẽ lệch nhau.
- **Bảng báo cáo** tổng hợp sẵn doanh thu theo ngày, cập nhật bằng job định kỳ; chấp nhận dữ liệu trễ vài phút.

Nguyên tắc: **chuẩn hóa trước**, chỉ phi chuẩn hóa khi **đo được** vấn đề hiệu năng (xem [EXPLAIN](#/backend/middle/query-optimization)), và có cơ chế đồng bộ rõ ràng: cập nhật trong cùng transaction, trigger, hoặc job định kỳ. Thường thử index hoặc cache trước, vì chúng không làm dữ liệu gốc có nhiều bản sao.
:::
:::en
## 8. Denormalization: when and why

Full normalization has a cost: reads need **JOINs across many tables**. Each JOIN adds index lookups or hash-table builds, which can be slow for large reports or constantly loaded pages. **Denormalization** is deliberately storing duplicate data to read faster, accepting that you must keep the copies in sync yourself. In other words, you move cost from read time to write time, and take back some of the anomaly risk normalization removed.

Reasonable examples:

- **Storing the price at purchase time** in `order_items.unit_price`. This isn't really duplication: the price in `products` is the *current* price, while `unit_price` is a *historical fact* of the order. They have different functional dependencies (`product_id → price` and `(order_id, product_id) → unit_price`). Without it, changing a product's price would change old invoices, which is plainly wrong. The order's shipping address is the same story.
- **Counter columns** like `posts.comment_count` instead of `COUNT(*)` on every display. It must be incremented in the same transaction as the comment insert, or the two will drift apart.
- **Reporting tables** with pre-aggregated daily revenue, refreshed by a periodic job; a few minutes of lag is acceptable.

The rule: **normalize first**, denormalize only when you've **measured** a performance problem (see [EXPLAIN](#/backend/middle/query-optimization)), and have a clear sync mechanism: updates in the same transaction, triggers, or periodic jobs. Usually try an index or a cache first, since they don't create extra copies of the source data.
:::

:::vi
## 9. Lỗi hay gặp

- Lưu nhiều giá trị trong một cột (`tags = 'a,b,c'`), không lọc, đếm hay join được tử tế.
- Không khai báo foreign key "cho nhanh", rồi dữ liệu mồ côi (đơn hàng trỏ tới khách đã bị xóa) xuất hiện khắp nơi.
- Quên index cho cột khóa ngoại trong PostgreSQL, khiến mỗi lần xóa dòng cha phải quét cả bảng con.
- Dùng `FLOAT` cho tiền.
- Dùng email hay số điện thoại làm khóa chính.
- Suy ra phụ thuộc hàm từ dữ liệu mẫu thay vì từ quy tắc nghiệp vụ ("mọi khách tên An đều ở Hà Nội").
- Không lưu giá hoặc địa chỉ tại thời điểm đặt hàng, khiến dữ liệu lịch sử thay đổi theo dữ liệu hiện tại.
- Lưu thời gian không có múi giờ, mỗi server hiểu một kiểu.
- `ON DELETE CASCADE` bừa bãi: xóa một khách hàng làm bay luôn toàn bộ lịch sử hóa đơn. Với dữ liệu quan trọng, thường dùng **soft delete** (cột `deleted_at`) thay vì xóa thật.
:::
:::en
## 9. Common mistakes

- Storing multiple values in one column (`tags = 'a,b,c'`), which can't be filtered, counted or joined properly.
- Skipping foreign keys "to move fast", then finding orphaned data (orders pointing to deleted customers) everywhere.
- Forgetting indexes on foreign key columns in PostgreSQL, so every parent delete scans the whole child table.
- Using `FLOAT` for money.
- Using email or phone number as the primary key.
- Inferring functional dependencies from sample data instead of business rules ("every customer named An lives in Hanoi").
- Not storing price or address at order time, so historical data changes along with current data.
- Storing timestamps without time zones, so each server interprets them differently.
- Careless `ON DELETE CASCADE`: deleting a customer wipes their entire invoice history. For important data, a **soft delete** (a `deleted_at` column) is common instead of a real delete.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Chuẩn hóa là gì? Giải thích 1NF, 2NF, 3NF. / What is normalization? Explain 1NF, 2NF, 3NF.</summary>

:::vi
Chuẩn hóa là tổ chức bảng sao cho mỗi sự thật chỉ lưu ở một nơi, để tránh bất thường khi thêm, sửa, xóa. Các dạng chuẩn được định nghĩa qua phụ thuộc hàm: A xác định B nếu cùng A thì luôn cùng B. 1NF: mỗi ô một giá trị nguyên tử, không có nhóm lặp như `phone1`, `phone2`. 2NF: đạt 1NF và không cột không-khóa nào phụ thuộc vào chỉ một phần của khóa ghép, ví dụ `product_name` không được nằm trong `order_items` vì chỉ phụ thuộc `product_id`. 3NF: đạt 2NF và không có phụ thuộc bắc cầu, ví dụ không để `department_name` trong bảng nhân viên vì nó phụ thuộc `department_id` chứ không trực tiếp vào khóa. Câu dễ nhớ là "the key, the whole key, and nothing but the key".
:::
:::en
Normalization organizes tables so each fact is stored in one place, avoiding insert, update and delete anomalies. Normal forms are defined through functional dependencies: A determines B if the same A always means the same B. 1NF: each cell holds one atomic value, no repeating groups like `phone1`, `phone2`. 2NF: 1NF and no non-key column depends on only part of a composite key; for example `product_name` doesn't belong in `order_items` because it depends only on `product_id`. 3NF: 2NF and no transitive dependencies; for example `department_name` doesn't belong in the employees table because it depends on `department_id`, not directly on the key. The memorable phrase is "the key, the whole key, and nothing but the key".
:::

</details>

<details>
<summary>Q2. Thiết kế CSDL cho hệ thống đăng ký môn học của sinh viên. / Design a database for student course registration.</summary>

:::vi
Em sẽ có bảng `students(id, student_code UNIQUE, name, email UNIQUE)`, bảng `courses(id, code UNIQUE, name, credits)`. Sinh viên và môn học là quan hệ nhiều–nhiều, nên cần bảng trung gian `enrollments(student_id, course_id, semester, enrolled_at, grade)` với hai khóa ngoại. Nếu một sinh viên có thể học lại một môn ở học kỳ khác, khóa của `enrollments` là `(student_id, course_id, semester)` chứ không chỉ hai cột đầu. Nếu môn học có nhiều lớp và giảng viên, em sẽ thêm `lecturers` và `course_sections(id, course_id, lecturer_id, semester, capacity)`, rồi cho `enrollments` trỏ tới `section_id`. Em cũng thêm `CHECK (credits > 0)` và index cho các khóa ngoại.
:::
:::en
I'd have `students(id, student_code UNIQUE, name, email UNIQUE)` and `courses(id, code UNIQUE, name, credits)`. Students and courses are many-to-many, so a junction table `enrollments(student_id, course_id, semester, enrolled_at, grade)` with two foreign keys is needed. If a student can retake a course in another semester, the key of `enrollments` is `(student_id, course_id, semester)`, not just the first two columns. If courses have multiple sections and lecturers, I'd add `lecturers` and `course_sections(id, course_id, lecturer_id, semester, capacity)`, and have `enrollments` reference `section_id`. I'd also add `CHECK (credits > 0)` and indexes on the foreign keys.
:::

</details>

<details>
<summary>Q3. Khi nào nên phi chuẩn hóa? / When should you denormalize?</summary>

:::vi
Khi đã đo được rằng việc đọc là nút thắt, ví dụ trang danh sách phải JOIN và COUNT trên bảng lớn mỗi lần tải, và việc đọc nhiều hơn ghi rất nhiều, đồng thời index hay cache không đủ. Khi đó có thể thêm cột đếm, bảng tổng hợp hoặc sao chép một vài cột. Đổi lại phải tự giữ dữ liệu đồng bộ, nên cần cơ chế rõ ràng như cập nhật trong cùng transaction hoặc job định kỳ nếu chấp nhận trễ. Em cũng sẽ phân biệt: lưu `unit_price` trong đơn hàng không phải phi chuẩn hóa vì hiệu năng, mà vì đó là dữ liệu lịch sử, có phụ thuộc hàm khác với giá hiện tại.
:::
:::en
When I've measured that reads are the bottleneck, for example a list page joining and counting large tables on every load, reads vastly outnumber writes, and indexes or caching aren't enough. Then I might add a counter column, a summary table, or copy a few columns. The cost is keeping data in sync myself, so it needs a clear mechanism such as updating in the same transaction, or a periodic job if lag is acceptable. I'd also point out that storing `unit_price` in an order isn't denormalization for performance; it's historical data with a different functional dependency from the current price.
:::

</details>

<details>
<summary>Q4. Surrogate key và natural key, bạn chọn cái nào làm khóa chính? / Surrogate or natural key as primary key?</summary>

:::vi
Em thường chọn surrogate key, như `BIGINT` tự tăng hoặc UUID, làm khóa chính, và đặt `UNIQUE` cho natural key như email. Lý do: natural key có thể thay đổi, người dùng đổi email hoặc số điện thoại, khi đó mọi bảng có khóa ngoại trỏ tới đều phải sửa. Natural key cũng thường dài hơn, làm index và khóa ngoại tốn chỗ hơn. Ngoại lệ là các bảng trung gian, nơi khóa ghép từ hai khóa ngoại như `(order_id, product_id)` là tự nhiên và hợp lý.
:::
:::en
I usually choose a surrogate key, such as an auto-increment `BIGINT` or a UUID, as the primary key, and put `UNIQUE` on natural keys like email. The reason: natural keys can change (users change email or phone number), and then every table with a foreign key to it must be updated. Natural keys are also often longer, making indexes and foreign keys larger. The exception is junction tables, where a composite key of two foreign keys like `(order_id, product_id)` is natural and sensible.
:::

</details>

<details>
<summary>Q5. Vì sao nên index cột khóa ngoại? Chuyện gì xảy ra khi xóa một khách hàng? / Why index foreign key columns? What happens when you delete a customer?</summary>

:::vi
Khi xóa một dòng ở bảng cha, database phải kiểm tra bảng con xem còn dòng nào trỏ tới không, để áp dụng `RESTRICT`, `CASCADE` hay `SET NULL`. Nếu cột khóa ngoại ở bảng con có index thì đây chỉ là một lần tra index. Nếu không có, database phải quét toàn bộ bảng con cho mỗi dòng cha bị xóa, với bảng đơn hàng hàng triệu dòng thì rất chậm, và còn giữ khóa lâu hơn. Index đó cũng phục vụ các câu JOIN từ cha sang con như "lấy đơn hàng của khách X". PostgreSQL không tự tạo index này, còn MySQL InnoDB thì tự tạo nếu chưa có. Ngoài ra khi chèn vào bảng con, database tra khóa chính của bảng cha, việc này luôn nhanh vì khóa chính đã có index.
:::
:::en
When a parent row is deleted, the database must check the child table for rows still referencing it, to apply `RESTRICT`, `CASCADE` or `SET NULL`. If the child's foreign key column is indexed, that's a single index lookup. If not, the database scans the whole child table for each deleted parent row, which is very slow for an orders table with millions of rows and holds locks longer. The same index serves parent-to-child JOINs like "get customer X's orders". PostgreSQL doesn't create this index automatically, while MySQL InnoDB creates one if missing. Conversely, inserting into the child looks up the parent's primary key, which is always fast because the primary key is indexed.
:::

</details>

<details>
<summary>Q6. Vì sao không dùng FLOAT để lưu tiền? / Why not store money as FLOAT?</summary>

:::vi
Vì FLOAT và DOUBLE là số thực dấu phẩy động nhị phân, và nhiều số thập phân như 0.1 là phân số vô hạn tuần hoàn trong hệ nhị phân, nên bị làm tròn khi lưu. Cộng dồn nhiều lần sẽ ra sai số kiểu 0.30000000000000004, và với tiền thì sai một đồng cũng là lỗi. Nên dùng `NUMERIC`/`DECIMAL` với số chữ số thập phân cố định, hoặc lưu số nguyên theo đơn vị nhỏ nhất. Trong code cũng phải cẩn thận tương tự, vì `number` của JavaScript cũng là số thực dấu phẩy động.
:::
:::en
Because FLOAT and DOUBLE are binary floating point, and many decimals like 0.1 are infinitely repeating fractions in binary, so they get rounded when stored. Repeated sums produce errors like 0.30000000000000004, and with money even one unit off is a bug. Use `NUMERIC`/`DECIMAL` with fixed decimal places, or store integers in the smallest unit. Application code needs the same care, since JavaScript's `number` is also floating point.
:::

</details>

:::vi
## 11. Tóm tắt

- Bất thường dữ liệu (update/insert/delete) xảy ra khi một bảng trộn nhiều sự thật độc lập; chuẩn hóa tách để mỗi sự thật lưu một nơi.
- Primary key được thực thi bằng unique index; foreign key được kiểm tra ở cả hai chiều, nên cột khóa ngoại cần index.
- 1:N đặt khóa ngoại ở phía nhiều; N:M cần bảng trung gian.
- Phụ thuộc hàm là quy tắc nghiệp vụ; bất thường xuất hiện khi vế trái của một phụ thuộc không phải là khóa.
- 1NF giá trị nguyên tử, 2NF không phụ thuộc bộ phận, 3NF không phụ thuộc bắc cầu, BCNF mọi vế trái đều là khóa.
- Chọn kiểu dữ liệu cẩn thận: DECIMAL cho tiền, timestamp có múi giờ.
- Chuẩn hóa trước, phi chuẩn hóa khi đo được nhu cầu và có cơ chế đồng bộ.
:::
:::en
## 11. Summary

- Data anomalies (update/insert/delete) happen when one table mixes independent facts; normalization splits them so each fact lives in one place.
- Primary keys are enforced by a unique index; foreign keys are checked in both directions, so foreign key columns need indexes.
- 1:N puts the foreign key on the many side; N:M needs a junction table.
- Functional dependencies are business rules; anomalies appear when a dependency's left side isn't a key.
- 1NF atomic values, 2NF no partial dependencies, 3NF no transitive dependencies, BCNF every determinant is a key.
- Choose data types carefully: DECIMAL for money, time-zone-aware timestamps.
- Normalize first; denormalize when a need is measured and there's a sync mechanism.
:::
