---
title_vi: ORM, migration và N+1 query
title_en: ORMs, migrations and the N+1 problem
summary_vi: ORM giúp làm việc với database bằng object thay vì viết SQL tay, nhưng dùng không hiểu thì sinh ra hàng trăm query thừa. Bài này mổ xẻ ORM từ bên trong (metadata, query builder, hydration, identity map, change tracking), cách công cụ migration theo dõi schema, cơ chế lazy loading gây ra N+1, và cách eager loading, batching, DataLoader thực sự sửa nó.
summary_en: ORMs let you work with the database through objects instead of hand-written SQL, but used blindly they fire hundreds of needless queries. This article takes an ORM apart (metadata, query building, hydration, identity map, change tracking), shows how migration tools track the schema, explains the lazy-loading mechanism behind N+1, and how eager loading, batching and DataLoader actually fix it.
tags: orm, database, migration, prisma, typeorm, n+1, performance, interview
---

:::vi
## 1. Vấn đề: object và bảng là hai thế giới khác nhau

Trong code, dữ liệu là **object** có thuộc tính và tham chiếu tới object khác: `user.orders[0].product.name`. Trong database quan hệ, dữ liệu là **bảng, dòng và cột**, còn quan hệ được biểu diễn bằng **khóa ngoại** (foreign key) chứ không phải con trỏ. Khoảng cách giữa hai mô hình này gọi là **object–relational impedance mismatch**. Nó thể hiện ở nhiều chỗ:

- **Quan hệ:** object giữ tham chiếu trực tiếp (`order.user`), bảng chỉ giữ một con số (`orders.user_id`). Muốn đi từ đơn hàng sang người dùng, database cần một JOIN hoặc một query khác.
- **Danh tính (identity):** trong code, hai biến có thể trỏ tới cùng một object. Trong database, danh tính là khóa chính. Đọc cùng một dòng hai lần bằng hai query sẽ cho ra hai object khác nhau nếu không có cơ chế gì gom lại.
- **Kiểu dữ liệu:** `Date` của JavaScript, `BigInt`, enum, JSON... không trùng khớp một–một với kiểu cột của từng database.
- **Thay đổi:** trong code bạn chỉ gán `user.name = 'An'`. Database cần một câu `UPDATE` cụ thể.

Nếu viết SQL tay, bạn tự làm tất cả: viết query, map từng cột vào thuộc tính, tự ghép quan hệ, tự sinh câu `UPDATE`. **ORM** (Object–Relational Mapping) là thư viện tự động hóa công việc đó. Bạn khai báo model (`User`, `Order`) và quan hệ, rồi thao tác bằng code; ORM sinh SQL và biến kết quả thành object.

Ví dụ phổ biến: **Prisma, TypeORM, Sequelize, MikroORM, Drizzle** (Node.js/TypeScript), **Hibernate / JPA** (Java), **SQLAlchemy, Django ORM** (Python), **GORM** (Go), **Eloquent** (Laravel), **Active Record** (Rails).

Cái giá phải trả: một lớp trừu tượng che giấu SQL thật. Một dòng code trông như đọc thuộc tính (`post.author`) có thể là một lần đi tới database. Để dùng ORM tốt, bạn phải biết **dòng code nào sinh ra query nào**, và đó là mục tiêu của bài này.
:::
:::en
## 1. The problem: objects and tables are different worlds

In code, data is **objects** with properties and references to other objects: `user.orders[0].product.name`. In a relational database, data is **tables, rows and columns**, and relationships are expressed with **foreign keys**, not pointers. The gap between these models is called the **object–relational impedance mismatch**. It shows up in several places:

- **Relationships:** an object holds a direct reference (`order.user`); a table only holds a number (`orders.user_id`). Going from an order to its user requires a JOIN or another query.
- **Identity:** in code, two variables can point to the same object. In the database, identity is the primary key. Reading the same row with two queries gives two different objects unless something unifies them.
- **Types:** JavaScript's `Date`, `BigInt`, enums, JSON and so on don't map one-to-one onto each database's column types.
- **Changes:** in code you just assign `user.name = 'An'`. The database needs a specific `UPDATE` statement.

With hand-written SQL you do all of that yourself: write the query, map every column to a property, stitch relationships together, generate the `UPDATE`. An **ORM** (Object–Relational Mapping) library automates that work. You declare models (`User`, `Order`) and their relationships, then work in code; the ORM generates SQL and turns the results into objects.

Common examples: **Prisma, TypeORM, Sequelize, MikroORM, Drizzle** (Node.js/TypeScript), **Hibernate / JPA** (Java), **SQLAlchemy, Django ORM** (Python), **GORM** (Go), **Eloquent** (Laravel), **Active Record** (Rails).

The price: an abstraction layer hides the real SQL. A line that looks like a property read (`post.author`) may be a trip to the database. Using an ORM well means knowing **which line of code produces which query**, and that's what this article is about.
:::

:::vi
## 2. Phổ công cụ: SQL thuần, query builder, ORM

Không chỉ có "SQL tay" hay "ORM". Có cả một dải, càng sang phải càng trừu tượng:

- **SQL thuần với driver** (`pg`, `mysql2`): bạn gửi chuỗi SQL kèm tham số, nhận về mảng dòng. Toàn quyền kiểm soát, hiệu năng dễ đoán, nhưng tự map và tự lo type.
- **Query builder** (Knex, Kysely, Drizzle): viết query bằng các hàm nối chuỗi `.select().where()`. Vẫn sát SQL, mỗi lời gọi tương ứng rõ ràng với một mệnh đề, rất tiện để ghép điều kiện động. Không quản lý object hay quan hệ.
- **ORM đầy đủ** (Prisma, TypeORM, Hibernate): làm việc với entity và quan hệ. Một số ORM còn có **change tracking** (tự phát hiện object đã đổi để ghi xuống) và **identity map** (mỗi dòng chỉ có một object trong một phiên làm việc).

Trong nhóm ORM có hai phong cách:
- **Active Record:** object tự biết lưu chính nó (`user.save()`, `User.find(1)`). Ví dụ Rails, Eloquent, Sequelize. Đơn giản, nhưng trộn dữ liệu với việc truy cập database nên khó test và khó tách tầng.
- **Data Mapper:** entity là object thuần, không biết gì về database. Một lớp riêng (repository, entity manager, session) lo tải và lưu. Ví dụ Hibernate, MikroORM, TypeORM ở chế độ data mapper, SQLAlchemy. Phù hợp ứng dụng lớn có kiến trúc phân tầng (xem [Kiến trúc phân lớp và dependency injection](#/backend/junior/layered-architecture)).

Prisma đứng hơi riêng: nó sinh ra một client có type từ file schema, trả về **object thuần** (plain object), không có lazy loading, không có change tracking. Mọi query đều tường minh. Điều này làm Prisma dễ đoán hơn, nhưng như ta sẽ thấy, vẫn có thể gây N+1 nếu bạn tự viết vòng lặp.

Thực tế, nhiều đội dùng ORM cho phần lớn thao tác CRUD thường ngày và viết **SQL thuần có tham số** cho query phức tạp như báo cáo, window function, CTE (xem [SQL nâng cao](#/backend/junior/sql-advanced)).
:::
:::en
## 2. The spectrum: raw SQL, query builders, ORMs

It isn't just "hand-written SQL" or "ORM". There's a range, more abstract as you move right:

- **Raw SQL with a driver** (`pg`, `mysql2`): you send an SQL string plus parameters and get back an array of rows. Full control, predictable performance, but you map and type everything yourself.
- **Query builders** (Knex, Kysely, Drizzle): build queries with chained calls like `.select().where()`. Still close to SQL, each call clearly corresponds to a clause, great for composing dynamic conditions. No object or relationship management.
- **Full ORMs** (Prisma, TypeORM, Hibernate): work with entities and relationships. Some ORMs also provide **change tracking** (detecting which objects changed so they can be written back) and an **identity map** (one object per row within a unit of work).

Within ORMs there are two styles:
- **Active Record:** an object knows how to save itself (`user.save()`, `User.find(1)`). Examples: Rails, Eloquent, Sequelize. Simple, but it mixes data with database access, which makes testing and layering harder.
- **Data Mapper:** entities are plain objects that know nothing about the database. A separate layer (repository, entity manager, session) loads and saves them. Examples: Hibernate, MikroORM, TypeORM in data-mapper mode, SQLAlchemy. Better suited to large layered applications (see [Layered architecture and dependency injection](#/backend/junior/layered-architecture)).

Prisma is a bit different: it generates a typed client from a schema file and returns **plain objects**, with no lazy loading and no change tracking. Every query is explicit. That makes Prisma more predictable, but as we'll see, you can still create N+1 by writing a loop yourself.

In practice many teams use the ORM for most everyday CRUD and write **parameterized raw SQL** for complex queries such as reports, window functions and CTEs (see [Advanced SQL](#/backend/junior/sql-advanced)).
:::

:::vi
## 3. Bên trong ORM: từ một dòng code đến SQL và quay lại

Hãy theo dõi chuyện gì xảy ra khi bạn gọi một hàm ORM như `prisma.post.findMany({ where: { published: true }, take: 10 })` hoặc `postRepo.find({ where: { published: true }, take: 10 })`. Chi tiết khác nhau giữa các thư viện, nhưng các bước lớn giống nhau:

1. **Đọc metadata.** Lúc khởi động, ORM đã nạp mô tả các model: bảng nào, cột nào, kiểu gì, khóa chính, quan hệ nào trỏ qua khóa ngoại nào. Prisma lấy từ `schema.prisma` (sinh code lúc `prisma generate`); TypeORM, Hibernate lấy từ decorator/annotation trên class. Đây là "bản đồ" để dịch tên thuộc tính sang tên cột.
2. **Dựng cây query.** Lời gọi của bạn được chuyển thành một cấu trúc dữ liệu trung gian mô tả query (bảng nguồn, điều kiện, sắp xếp, giới hạn, quan hệ cần tải). Chưa có chuỗi SQL nào ở bước này.
3. **Biên dịch sang SQL của đúng database.** Cây query được dịch theo **dialect**: PostgreSQL dùng placeholder `$1, $2`, MySQL dùng `?`; cách viết `LIMIT`, cách quote tên bảng cũng khác. Quan trọng nhất: **giá trị người dùng không được nối vào chuỗi SQL**, mà đi riêng dưới dạng tham số. Đây là lý do ORM chặn được SQL injection.
4. **Gửi qua driver và connection pool.** ORM mượn một kết nối từ pool (xem [Connection pool](#/backend/middle/connection-pooling)), gửi SQL cùng mảng tham số. Database parse, lập kế hoạch thực thi, chạy, trả về các dòng. Mỗi lần như vậy là **một round trip** qua mạng.
5. **Hydration.** Driver trả về các dòng thô: `{ id: 7, author_id: 3, created_at: '2026-01-15 ...' }`. ORM đọc metadata để đổi tên cột sang tên thuộc tính (`authorId`), chuyển kiểu (chuỗi ngày thành `Date`), và tạo object entity. Nếu query có JOIN, ORM còn phải **tách** mỗi dòng phẳng thành nhiều object và ghép lại thành cây.
6. **Ghi vào identity map (nếu ORM có).** Với ORM kiểu data mapper như Hibernate, MikroORM, mỗi phiên làm việc giữ một bảng băm `(entity, id) → object`. Nếu dòng `users.id = 3` đã được tải trước đó trong phiên, ORM trả lại **đúng object cũ** thay vì tạo object mới. Nhờ vậy `post1.author === post2.author` khi cả hai bài cùng tác giả.
7. **Trả về cho code của bạn.** Các quan hệ không được yêu cầu tải có thể là `undefined` (Prisma), hoặc là một **proxy / Promise lazy** (TypeORM lazy relation, Hibernate), sẵn sàng bắn query khi bị chạm vào. Bước này chính là mầm mống của N+1.

Sơ đồ dưới đây tóm tắt đường đi đó.
:::
:::en
## 3. Inside an ORM: from one line of code to SQL and back

Let's follow what happens when you call an ORM method like `prisma.post.findMany({ where: { published: true }, take: 10 })` or `postRepo.find({ where: { published: true }, take: 10 })`. Details vary between libraries, but the big steps are the same:

1. **Read metadata.** At startup the ORM loaded a description of every model: which table, which columns and types, the primary key, which relationships use which foreign key. Prisma gets it from `schema.prisma` (generating code at `prisma generate`); TypeORM and Hibernate get it from decorators/annotations on classes. This is the "map" used to translate property names into column names.
2. **Build a query tree.** Your call is turned into an intermediate data structure describing the query (source table, conditions, ordering, limit, relationships to load). No SQL string exists yet.
3. **Compile to the right database's SQL.** The tree is translated according to the **dialect**: PostgreSQL uses `$1, $2` placeholders, MySQL uses `?`; `LIMIT` syntax and identifier quoting differ too. Most importantly, **user values are not concatenated into the SQL string**; they travel separately as parameters. That's why ORMs block SQL injection.
4. **Send through the driver and connection pool.** The ORM borrows a connection from the pool (see [Connection pooling](#/backend/middle/connection-pooling)) and sends the SQL with the parameter array. The database parses it, plans it, runs it and returns rows. Each of these is **one network round trip**.
5. **Hydration.** The driver returns raw rows: `{ id: 7, author_id: 3, created_at: '2026-01-15 ...' }`. The ORM uses metadata to rename columns to properties (`authorId`), convert types (date string to `Date`) and create entity objects. If the query had a JOIN, the ORM also has to **split** each flat row into several objects and assemble them into a tree.
6. **Register in the identity map (if the ORM has one).** Data-mapper ORMs like Hibernate and MikroORM keep a hash map `(entity, id) → object` per unit of work. If row `users.id = 3` was already loaded in this session, the ORM returns **the same object** instead of creating a new one. That's why `post1.author === post2.author` when both posts share an author.
7. **Return to your code.** Relationships you didn't ask for may be `undefined` (Prisma), or a **lazy proxy / Promise** (TypeORM lazy relations, Hibernate), ready to fire a query when touched. This step is the seed of N+1.

The diagram below summarizes that path.
:::

```mermaid
flowchart LR
    A["App code: findMany / find"] --> B["Model metadata: tables, columns, relations"]
    B --> C["Query tree (in memory)"]
    C --> D["SQL compiler for dialect, values as parameters"]
    D --> E["Driver + connection pool"]
    E --> F[("Database: parse, plan, execute")]
    F --> G["Raw rows"]
    G --> H["Hydration: rename columns, convert types, build objects"]
    H --> I["Identity map: reuse object if id already loaded"]
    I --> J["Entities returned, unloaded relations = lazy proxy or undefined"]
```

```ts
// What you write (Prisma)
const posts = await prisma.post.findMany({
  where: { published: true, title: { contains: userInput } },
  orderBy: { createdAt: 'desc' },
  take: 10,
})

// Roughly what is sent to PostgreSQL (exact SQL differs by ORM and version)
// SQL:    SELECT "id", "title", "authorId", "createdAt", "published" FROM "Post"
//         WHERE "published" = $1 AND "title" LIKE $2
//         ORDER BY "createdAt" DESC LIMIT $3
// params: [true, '%' + userInput + '%', 10]   // values never become part of the SQL text
```

:::vi
## 4. Change tracking và unit of work: ORM tự sinh UPDATE thế nào

Với ORM có change tracking (Hibernate/JPA, MikroORM, Entity Framework, SQLAlchemy session), bạn không gọi "update cột name" một cách tường minh. Bạn chỉ sửa object, rồi khi **flush** (thường là lúc commit transaction), ORM tự tìm ra cái gì đã đổi. Cơ chế gọi là **dirty checking**:

1. Khi tải một entity, ORM lưu **ảnh chụp (snapshot)** giá trị ban đầu của các cột, bên cạnh object bạn nhận được.
2. Bạn sửa object như sửa object thường. ORM chưa làm gì cả.
3. Khi flush, ORM duyệt mọi entity đang được quản lý trong phiên, so từng thuộc tính với snapshot.
4. Với mỗi entity có khác biệt, nó sinh một câu `UPDATE ... SET <các cột đã đổi> WHERE id = ?`. Entity mới được `persist` sinh `INSERT`, entity bị `remove` sinh `DELETE`.
5. ORM sắp xếp các câu lệnh theo thứ tự hợp lệ với khóa ngoại (chèn cha trước con) và gửi đi trong transaction.

Toàn bộ "danh sách việc cần ghi" này gọi là **unit of work**. Ví dụ trong một phiên:

| Bước | Code | Trong phiên (identity map + snapshot) | SQL đã gửi |
|---|---|---|---|
| 1 | `u = find(User, 3)` | `User#3 {name: 'Lan'}`, snapshot `{name: 'Lan'}` | `SELECT ... WHERE id = 3` |
| 2 | `u2 = find(User, 3)` | trả lại đúng object `User#3`, không query | (không có) |
| 3 | `u.name = 'An'` | object `{name: 'An'}`, snapshot vẫn `'Lan'` | (không có) |
| 4 | `persist(new Post(...))` | thêm `Post` mới vào danh sách chờ INSERT | (không có) |
| 5 | `commit()` → flush | so sánh: `User#3` đổi `name` | `INSERT INTO post ...`, `UPDATE users SET name = 'An' WHERE id = 3`, `COMMIT` |

Hai hệ quả thực tế:
- **Ghi xảy ra muộn hơn bạn nghĩ.** Lỗi ràng buộc (ví dụ trùng email) có thể chỉ nổ ra lúc commit, không phải ở dòng bạn gán giá trị.
- **Sửa hàng loạt bằng cách tải từng object là đắt.** Tải 10.000 entity, sửa, rồi flush nghĩa là 10.000 snapshot trong bộ nhớ và 10.000 câu UPDATE. Một câu `UPDATE ... WHERE` duy nhất (`updateMany`) làm cùng việc trong một round trip.

Prisma, Drizzle, Knex **không** có cơ chế này: `prisma.user.update(...)` gửi UPDATE ngay khi gọi. Ít "phép màu" hơn, dễ đoán hơn.
:::
:::en
## 4. Change tracking and unit of work: how an ORM writes UPDATEs for you

With change-tracking ORMs (Hibernate/JPA, MikroORM, Entity Framework, SQLAlchemy sessions), you don't explicitly say "update the name column". You just modify the object, and at **flush** time (usually at transaction commit), the ORM works out what changed. The mechanism is called **dirty checking**:

1. When it loads an entity, the ORM keeps a **snapshot** of the original column values next to the object you receive.
2. You modify the object like any other object. The ORM does nothing yet.
3. At flush, the ORM walks every entity managed by the session and compares each property with its snapshot.
4. For each entity with differences, it generates `UPDATE ... SET <changed columns> WHERE id = ?`. New entities that were `persist`ed produce `INSERT`; `remove`d ones produce `DELETE`.
5. The ORM orders the statements so foreign keys stay valid (parents before children) and sends them in a transaction.

This whole "list of pending writes" is the **unit of work**. Example within one session:

| Step | Code | In the session (identity map + snapshot) | SQL sent |
|---|---|---|---|
| 1 | `u = find(User, 3)` | `User#3 {name: 'Lan'}`, snapshot `{name: 'Lan'}` | `SELECT ... WHERE id = 3` |
| 2 | `u2 = find(User, 3)` | returns the same `User#3` object, no query | (none) |
| 3 | `u.name = 'An'` | object `{name: 'An'}`, snapshot still `'Lan'` | (none) |
| 4 | `persist(new Post(...))` | new `Post` added to the pending INSERT list | (none) |
| 5 | `commit()` → flush | compare: `User#3` changed `name` | `INSERT INTO post ...`, `UPDATE users SET name = 'An' WHERE id = 3`, `COMMIT` |

Two practical consequences:
- **Writes happen later than you think.** A constraint violation (say, a duplicate email) may only blow up at commit, not on the line where you assigned the value.
- **Bulk changes by loading each object are expensive.** Loading 10,000 entities, modifying them and flushing means 10,000 snapshots in memory and 10,000 UPDATE statements. A single `UPDATE ... WHERE` (`updateMany`) does the same job in one round trip.

Prisma, Drizzle and Knex have **no** such mechanism: `prisma.user.update(...)` sends the UPDATE as soon as you call it. Less magic, more predictable.
:::

:::vi
## 5. Migration: quản lý thay đổi schema như quản lý code

Schema thay đổi liên tục: thêm bảng, thêm cột, thêm index. Nếu mỗi người tự chạy `ALTER TABLE` tay trên máy mình và trên server, sớm muộn dev, staging và production sẽ lệch nhau mà không ai biết, và bug chỉ xuất hiện ở một môi trường.

**Migration** là các file mô tả từng thay đổi schema, **commit vào Git** cùng code, xếp thứ tự bằng số hoặc timestamp trong tên file. Cơ chế của một công cụ migration (Prisma Migrate, Knex, TypeORM, Flyway, Liquibase, Alembic...) khi bạn chạy lệnh "deploy migration":

1. **Kết nối database và đảm bảo có bảng lịch sử.** Mỗi công cụ có một bảng riêng, ví dụ `_prisma_migrations` (Prisma), `knex_migrations` (Knex), `flyway_schema_history` (Flyway). Nếu chưa có thì tạo.
2. **Lấy khóa** để hai instance deploy cùng lúc không chạy chồng lên nhau (nhiều công cụ dùng advisory lock hoặc một bảng lock).
3. **Đọc danh sách file migration** trong thư mục, sắp theo tên.
4. **So với bảng lịch sử** để biết file nào đã chạy, file nào chưa. Một số công cụ (Flyway, Prisma) còn lưu **checksum** của từng file; nếu file đã chạy bị sửa, checksum lệch và công cụ báo lỗi hoặc cảnh báo.
5. **Chạy lần lượt từng migration còn thiếu**, thường mỗi cái trong một transaction nếu database hỗ trợ DDL trong transaction (PostgreSQL hỗ trợ; MySQL thì phần lớn câu DDL tự commit ngầm, nên một migration chết giữa chừng có thể để lại schema dở dang).
6. **Ghi một dòng vào bảng lịch sử** cho mỗi migration thành công.
7. Nhả khóa.

Ví dụ trạng thái trước và sau khi deploy lên staging:

| File trong repo | `_prisma_migrations` trước | Hành động | Sau |
|---|---|---|---|
| `20260101_init` | đã chạy | bỏ qua | đã chạy |
| `20260110_add_post` | đã chạy | bỏ qua | đã chạy |
| `20260115_add_published` | chưa có | chạy `ALTER TABLE` | đã chạy |

Từ đó suy ra các quy tắc, kèm lý do:
- **Không sửa migration đã chạy** trên môi trường dùng chung. Môi trường đã ghi nhận file đó là "xong" sẽ không chạy lại, nên bản sửa chỉ có hiệu lực ở môi trường mới, và schema lệch nhau. Muốn đổi thì viết migration mới.
- **Ưu tiên roll forward.** Migration có thể có phần `down` (hoàn tác), nhưng `down` của một migration đã xóa cột không mang dữ liệu trở lại. Trên production, sửa bằng một migration mới thường an toàn hơn.
- **Tách migration schema khỏi migration dữ liệu lớn.** Một câu UPDATE hàng triệu dòng trong migration giữ khóa lâu và làm transaction phình to.
- **Cẩn thận thao tác khóa bảng:** tạo index trên bảng lớn mà không dùng `CREATE INDEX CONCURRENTLY` (PostgreSQL), đổi kiểu cột, thêm ràng buộc phải quét toàn bảng. Hành vi cụ thể phụ thuộc database và phiên bản. Kỹ thuật chi tiết có trong [Migration schema không downtime](#/backend/senior/zero-downtime-migration).
- **Không dùng tự đồng bộ schema trên production** (`synchronize: true` của TypeORM, `prisma db push`). Chúng so model với database rồi sửa thẳng, không có lịch sử, và có thể xóa cột cùng dữ liệu.
:::
:::en
## 5. Migrations: managing schema changes like code

The schema changes constantly: new tables, columns, indexes. If everyone runs `ALTER TABLE` by hand on their own machine and on servers, dev, staging and production eventually drift apart without anyone noticing, and bugs show up in only one environment.

**Migrations** are files describing each schema change, **committed to Git** with the code and ordered by a number or timestamp in the file name. Here's what a migration tool (Prisma Migrate, Knex, TypeORM, Flyway, Liquibase, Alembic...) does when you run "deploy migrations":

1. **Connect and make sure the history table exists.** Each tool has its own, e.g. `_prisma_migrations` (Prisma), `knex_migrations` (Knex), `flyway_schema_history` (Flyway). Create it if missing.
2. **Take a lock** so two instances deploying at once don't run on top of each other (many tools use an advisory lock or a lock table).
3. **Read the migration files** in the folder, sorted by name.
4. **Compare with the history table** to see which files have run and which haven't. Some tools (Flyway, Prisma) also store a **checksum** per file; if an already-applied file was edited, the checksum mismatches and the tool errors or warns.
5. **Run each missing migration in order**, usually each in its own transaction when the database supports transactional DDL (PostgreSQL does; in MySQL most DDL statements commit implicitly, so a migration that dies halfway can leave the schema half-changed).
6. **Insert a row into the history table** for each successful migration.
7. Release the lock.

Example state before and after deploying to staging:

| File in repo | `_prisma_migrations` before | Action | After |
|---|---|---|---|
| `20260101_init` | applied | skip | applied |
| `20260110_add_post` | applied | skip | applied |
| `20260115_add_published` | missing | run `ALTER TABLE` | applied |

The rules follow from this, with reasons:
- **Never edit a migration that has run** on a shared environment. Environments that recorded it as "done" won't rerun it, so your edit only takes effect on fresh environments and schemas drift. Write a new migration instead.
- **Prefer rolling forward.** Migrations may have a `down` (revert), but the `down` of a migration that dropped a column can't bring the data back. In production, fixing with a new migration is usually safer.
- **Separate schema migrations from big data migrations.** An UPDATE over millions of rows inside a migration holds locks for a long time and bloats the transaction.
- **Beware of table-locking operations:** building an index on a big table without `CREATE INDEX CONCURRENTLY` (PostgreSQL), changing a column type, adding a constraint that must scan the whole table. Exact behavior depends on the database and its version. Detailed techniques are in [Zero-downtime schema migrations](#/backend/senior/zero-downtime-migration).
- **Don't use automatic schema sync in production** (TypeORM's `synchronize: true`, `prisma db push`). They diff the models against the database and alter it directly, with no history, and can drop columns along with their data.
:::

```mermaid
flowchart TD
    A["Run: migrate deploy"] --> B["Ensure history table exists"]
    B --> C["Acquire migration lock"]
    C --> D["List migration files, sorted by name"]
    D --> E{"File already in history table?"}
    E -- "Yes" --> F{"Checksum matches?"}
    F -- "No" --> X["Error: applied migration was modified"]
    F -- "Yes" --> G{"More files?"}
    E -- "No" --> H["Run migration SQL (in a transaction if supported)"]
    H --> I["Insert row into history table"]
    I --> G
    G -- "Yes" --> E
    G -- "No" --> J["Release lock, done"]
```

```prisma
// schema.prisma: Prisma declares models; `prisma migrate dev` diffs them and generates SQL migrations
model User {
  id        Int      @id @default(autoincrement())
  email     String   @unique
  name      String
  posts     Post[]
  createdAt DateTime @default(now())
}

model Post {
  id        Int     @id @default(autoincrement())
  title     String
  published Boolean @default(false)
  authorId  Int
  author    User    @relation(fields: [authorId], references: [id])

  @@index([authorId]) // index the foreign key used for joins and lookups
}
```

```sql
-- migrations/20260115083000_add_published_to_post/migration.sql (generated, reviewed, committed)
ALTER TABLE "Post" ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT false;
```

:::vi
## 6. N+1 query: cơ chế bên dưới

**N+1** xảy ra khi bạn chạy **1 query** để lấy danh sách N bản ghi, rồi với **mỗi** bản ghi lại chạy thêm 1 query để lấy dữ liệu liên quan. Tổng cộng **N+1 query** thay vì 1 hoặc 2.

**Lazy loading hoạt động thế nào?** Đây là nguồn gốc phổ biến nhất. Khi ORM hydrate một `Post` mà bạn không yêu cầu tải `author`, nó không để trống thuộc tính đó, mà gắn vào một **proxy**: một object giả (Hibernate tạo subclass của entity), hoặc một getter trả về Promise (TypeORM lazy relation có kiểu `Promise<User>`, Sequelize có `post.getAuthor()`). Proxy biết sẵn `authorId = 3`. Lần đầu bạn chạm vào nó:

1. Proxy kiểm tra: dữ liệu đã tải chưa? Chưa.
2. Nó chạy `SELECT ... FROM users WHERE id = 3`, một round trip tới database.
3. Hydrate kết quả, lưu lại, trả về cho bạn. Lần chạm sau không query nữa.

Từng bước riêng lẻ đều hợp lý. Vấn đề nằm ở **vòng lặp**: 100 bài viết là 100 proxy, mỗi proxy tự bắn một query riêng, vì không proxy nào biết các proxy khác cũng đang cần dữ liệu.

Hãy theo dõi đoạn code "hiển thị 10 bài viết kèm tên tác giả" với lazy relation:

| Thời điểm | Code đang chạy | Query gửi đi | Tổng query |
|---|---|---|---|
| 1 | `postRepo.find({ take: 10 })` | `SELECT * FROM post LIMIT 10` | 1 |
| 2 | vòng lặp i = 0, `await p.author` | `SELECT * FROM users WHERE id = 3` | 2 |
| 3 | i = 1, `await p.author` (tác giả 5) | `SELECT * FROM users WHERE id = 5` | 3 |
| 4 | i = 2, tác giả 3 lần nữa | tùy ORM: có identity map thì có thể không query; không thì query lại | 3 hoặc 4 |
| ... | ... | ... | ... |
| 11 | i = 9 | `SELECT * FROM users WHERE id = 8` | khoảng 11 |

**Vì sao chậm dù mỗi query rất nhanh?** Thời gian của một query nhỏ chủ yếu không nằm ở việc database tìm dữ liệu, mà ở **chi phí cố định mỗi lần**: round trip mạng, parse và lập kế hoạch, mượn kết nối, hydrate. Giả sử mỗi round trip tốn khoảng 1ms (database cùng datacenter; khác vùng thì có thể hàng chục ms):

| Cách tải 100 bài + tác giả | Số round trip | Thời gian chờ ước tính (1ms/lần) |
|---|---|---|
| N+1 | 101 | khoảng 101ms |
| Eager loading bằng 2 query | 2 | khoảng 2ms |
| Một query JOIN | 1 | khoảng 1ms |

Đây chỉ là phép tính minh họa để thấy tỉ lệ; con số thực tùy hạ tầng. Ngoài độ trễ, database phải xử lý gấp hàng chục lần số câu lệnh, và các request khác bị chiếm kết nối trong pool lâu hơn.

**Các nguồn N+1 khác:**
- **Gọi query trong vòng lặp:** `for (const p of posts) await prisma.user.findUnique(...)`. Prisma không có lazy loading, nhưng bạn tự viết ra N+1.
- **Serialize entity ra JSON:** trả nguyên entity Hibernate/TypeORM ra API, bộ serializer chạm vào mọi thuộc tính, kể cả quan hệ lazy, và kích hoạt hàng loạt query ngầm.
- **GraphQL resolver:** resolver `Post.author` chạy riêng cho từng bài viết trong danh sách.
- **N+1 lồng nhau:** user → orders → product; mỗi cấp nhân số query lên.

Sơ đồ dưới đây so sánh luồng N+1 với eager loading.
:::
:::en
## 6. The N+1 problem: the mechanism underneath

**N+1** happens when you run **1 query** to fetch a list of N records, then **for each** record run 1 more query to fetch related data. That's **N+1 queries** instead of 1 or 2.

**How does lazy loading work?** It's the most common source. When the ORM hydrates a `Post` and you didn't ask for `author`, it doesn't leave the property empty; it attaches a **proxy**: a stand-in object (Hibernate generates a subclass of the entity), or a getter returning a Promise (TypeORM lazy relations are typed `Promise<User>`, Sequelize has `post.getAuthor()`). The proxy already knows `authorId = 3`. The first time you touch it:

1. The proxy checks: is the data loaded? No.
2. It runs `SELECT ... FROM users WHERE id = 3`, one round trip to the database.
3. It hydrates the result, stores it and returns it. Later touches don't query again.

Each step on its own is reasonable. The problem is the **loop**: 100 posts means 100 proxies, each firing its own query, because no proxy knows the others need data too.

Trace "show 10 posts with author names" using lazy relations:

| Moment | Code running | Query sent | Total queries |
|---|---|---|---|
| 1 | `postRepo.find({ take: 10 })` | `SELECT * FROM post LIMIT 10` | 1 |
| 2 | loop i = 0, `await p.author` | `SELECT * FROM users WHERE id = 3` | 2 |
| 3 | i = 1, `await p.author` (author 5) | `SELECT * FROM users WHERE id = 5` | 3 |
| 4 | i = 2, author 3 again | depends on the ORM: with an identity map it may skip the query; otherwise it queries again | 3 or 4 |
| ... | ... | ... | ... |
| 11 | i = 9 | `SELECT * FROM users WHERE id = 8` | about 11 |

**Why is it slow when each query is fast?** A small query's time is mostly not the database finding data but the **fixed cost per call**: the network round trip, parsing and planning, borrowing a connection, hydration. Suppose each round trip costs about 1ms (database in the same datacenter; across regions it can be tens of ms):

| Loading 100 posts + authors | Round trips | Estimated wait (1ms each) |
|---|---|---|
| N+1 | 101 | about 101ms |
| Eager loading with 2 queries | 2 | about 2ms |
| One JOIN query | 1 | about 1ms |

This is an illustrative calculation to show the ratio; real numbers depend on your infrastructure. Beyond latency, the database processes dozens of times more statements, and other requests wait longer for pool connections.

**Other sources of N+1:**
- **Queries in a loop:** `for (const p of posts) await prisma.user.findUnique(...)`. Prisma has no lazy loading, but you wrote the N+1 yourself.
- **Serializing entities to JSON:** returning raw Hibernate/TypeORM entities from the API lets the serializer touch every property, including lazy relations, triggering a burst of hidden queries.
- **GraphQL resolvers:** the `Post.author` resolver runs separately for each post in the list.
- **Nested N+1:** user → orders → product; each level multiplies the query count.

The diagram below contrasts the N+1 flow with eager loading.
:::

```mermaid
sequenceDiagram
    participant App
    participant ORM
    participant DB as Database
    Note over App,DB: Lazy loading in a loop (N+1)
    App->>ORM: find posts, take 3
    ORM->>DB: SELECT posts LIMIT 3
    DB-->>ORM: 3 rows
    loop for each post
        App->>ORM: await post.author
        ORM->>DB: SELECT user WHERE id = ?
        DB-->>ORM: 1 row
    end
    Note over App,DB: Eager loading (2 queries total)
    App->>ORM: find posts with author
    ORM->>DB: SELECT posts LIMIT 3
    DB-->>ORM: 3 rows, authorIds 3, 5, 8
    ORM->>DB: SELECT users WHERE id IN (3, 5, 8)
    DB-->>ORM: 3 rows
    ORM-->>App: posts with author attached
```

:::vi
## 7. Sửa N+1: eager loading, batching, DataLoader

**Eager loading** là bảo ORM tải quan hệ ngay từ đầu: `include` (Prisma, Sequelize), `relations` / `leftJoinAndSelect` (TypeORM), `JOIN FETCH` hoặc entity graph (JPA), `select_related` / `prefetch_related` (Django), `includes` (Rails). Bên dưới, ORM dùng một trong hai chiến lược:

**Chiến lược A: một query JOIN.** ORM gửi `SELECT p.*, u.* FROM post p LEFT JOIN users u ON u.id = p.author_id`. Database trả về các dòng phẳng, mỗi dòng có cả cột bài viết lẫn cột tác giả. ORM tách từng dòng, dùng khóa chính để không tạo trùng object, rồi ghép thành cây.

**Chiến lược B: query riêng cho mỗi quan hệ.** ORM lấy bài viết trước, gom các `authorId` khác nhau, rồi chạy `SELECT * FROM users WHERE id IN (3, 5, 8)`, sau đó ghép trong bộ nhớ bằng bảng băm theo id. Luôn là **1 + số quan hệ** query, bất kể N lớn bao nhiêu. Prisma mặc định dùng cách này cho `include`; các phiên bản gần đây có thêm tùy chọn dùng JOIN, hãy xem tài liệu của phiên bản bạn dùng.

**Cái bẫy của JOIN: bùng nổ số dòng.** JOIN với quan hệ một–nhiều nhân số dòng lên. Nếu JOIN cùng lúc **hai** quan hệ một–nhiều độc lập, kết quả là tích Descartes. Ví dụ 1 user có 10 bài viết và 5 role:

| Cách tải | Số dòng database trả về |
|---|---|
| `users JOIN posts` | 10 |
| `users JOIN posts JOIN roles` | 10 × 5 = 50 (mỗi bài lặp lại với mỗi role) |
| Query riêng: users, posts, roles | 1 + 10 + 5 = 16 |

Với 100 user thì chênh lệch còn lớn hơn nhiều, và cột của user bị lặp lại trên mỗi dòng. Vì vậy với nhiều quan hệ một–nhiều, chiến lược B thường tốt hơn. Hibernate thậm chí từ chối fetch đồng thời hai collection kiểu `List` bằng JOIN (lỗi `MultipleBagFetchException`) vì lý do này.

**Batch thủ công** là chiến lược B tự viết: gom ID, một query `WHERE id IN (...)`, ghép bằng `Map`. Dùng được với mọi nguồn dữ liệu, kể cả gọi API khác.

**DataLoader** giải quyết N+1 khi các lời gọi nằm rải rác trong code độc lập (điển hình là GraphQL resolver), nơi bạn không thể tự gom ID trước. Cơ chế:

1. Mỗi resolver gọi `userLoader.load(3)`, `userLoader.load(5)`... DataLoader **chưa query ngay**, mà ghi key vào hàng chờ và trả về một Promise.
2. DataLoader hẹn một lần "dispatch" sau khi đoạn code đồng bộ hiện tại chạy xong (lên lịch qua hàng đợi job/microtask của runtime, xem [Event loop](#/frontend/junior/event-loop)). Mọi lời gọi `load` trong cùng lượt đó dồn vào một lô.
3. Khi dispatch, nó loại trùng key và gọi **một** batch function của bạn với cả mảng `[3, 5, 8]`. Hàm này chạy một query `WHERE id IN (...)`.
4. Kết quả phải trả về **đúng thứ tự** của mảng key; DataLoader resolve từng Promise tương ứng.
5. DataLoader còn cache theo key, nên `load(3)` lần hai trong cùng request không query lại. Vì cache này, nên tạo **một DataLoader mới cho mỗi request**, tránh lộ dữ liệu giữa người dùng và tránh dữ liệu cũ.

Sơ đồ sau minh họa DataLoader gom ba lời gọi thành một query.
:::
:::en
## 7. Fixing N+1: eager loading, batching, DataLoader

**Eager loading** tells the ORM to load the relationship up front: `include` (Prisma, Sequelize), `relations` / `leftJoinAndSelect` (TypeORM), `JOIN FETCH` or entity graphs (JPA), `select_related` / `prefetch_related` (Django), `includes` (Rails). Underneath, the ORM uses one of two strategies:

**Strategy A: one JOIN query.** The ORM sends `SELECT p.*, u.* FROM post p LEFT JOIN users u ON u.id = p.author_id`. The database returns flat rows, each holding both post and author columns. The ORM splits each row, uses primary keys to avoid duplicate objects, and assembles a tree.

**Strategy B: a separate query per relationship.** The ORM loads posts first, collects the distinct `authorId`s, runs `SELECT * FROM users WHERE id IN (3, 5, 8)`, then stitches them together in memory using a hash map by id. Always **1 + number of relationships** queries, however large N is. Prisma uses this approach for `include` by default; recent versions add an option to use JOINs instead, so check the docs for your version.

**The JOIN trap: row explosion.** Joining a one-to-many relationship multiplies rows. Joining **two** independent one-to-many relationships at once produces a Cartesian product. Example: 1 user with 10 posts and 5 roles:

| Loading approach | Rows returned by the database |
|---|---|
| `users JOIN posts` | 10 |
| `users JOIN posts JOIN roles` | 10 × 5 = 50 (each post repeated for each role) |
| Separate queries: users, posts, roles | 1 + 10 + 5 = 16 |

With 100 users the gap is far larger, and the user's columns are repeated on every row. So with several one-to-many relationships, strategy B is usually better. Hibernate even refuses to JOIN-fetch two `List` collections at once (`MultipleBagFetchException`) for this reason.

**Manual batching** is strategy B written by hand: collect IDs, one `WHERE id IN (...)` query, stitch with a `Map`. It works with any data source, including calls to another API.

**DataLoader** fixes N+1 when the calls are scattered across independent code (typically GraphQL resolvers), where you can't collect IDs up front. The mechanism:

1. Each resolver calls `userLoader.load(3)`, `userLoader.load(5)`... DataLoader **doesn't query yet**; it records the key in a pending list and returns a Promise.
2. DataLoader schedules one "dispatch" for after the current synchronous code finishes (via the runtime's job/microtask queue, see [Event loop](#/frontend/junior/event-loop)). Every `load` call made in that same turn joins one batch.
3. On dispatch, it deduplicates keys and calls **one** batch function of yours with the whole array `[3, 5, 8]`. That function runs one `WHERE id IN (...)` query.
4. Results must come back **in the same order** as the key array; DataLoader resolves each corresponding Promise.
5. DataLoader also caches by key, so a second `load(3)` in the same request doesn't query again. Because of this cache, create **a new DataLoader per request**, so data doesn't leak between users or go stale.

The next diagram shows DataLoader merging three calls into one query.
:::

```mermaid
sequenceDiagram
    participant R1 as Resolver post 1
    participant R2 as Resolver post 2
    participant R3 as Resolver post 3
    participant L as DataLoader
    participant DB as Database
    R1->>L: load(3)
    R2->>L: load(5)
    R3->>L: load(3)
    Note over L: same tick, keys queued, dedup to 3 and 5
    L->>DB: SELECT users WHERE id IN (3, 5)
    DB-->>L: rows for 3 and 5
    L-->>R1: user 3
    L-->>R2: user 5
    L-->>R3: user 3 (from cache)
```

```ts
// ❌ N+1 with Prisma: 1 query for posts + 1 per post for its author
const posts = await prisma.post.findMany({ take: 100 })
const result = []
for (const post of posts) {
  const author = await prisma.user.findUnique({ where: { id: post.authorId } }) // runs 100 times
  result.push({ title: post.title, author: author?.name })
}

// ✅ Eager loading: posts, then all authors in one batched query; only needed columns
const postsWithAuthors = await prisma.post.findMany({
  take: 100,
  select: { title: true, author: { select: { name: true } } },
})

// ✅ Manual batching (works with any data source)
const authorIds = [...new Set(posts.map((p) => p.authorId))]
const authors = await prisma.user.findMany({ where: { id: { in: authorIds } } })
const byId = new Map(authors.map((a) => [a.id, a]))
const result2 = posts.map((p) => ({ title: p.title, author: byId.get(p.authorId)?.name }))
```

```ts
// TypeORM: touching a lazy relation inside a loop is the same trap
const posts = await postRepo.find()                                 // 1 query
for (const p of posts) console.log((await p.author).name)           // lazy relation → N queries

// ✅ Load the relation up front
const posts2 = await postRepo.find({ relations: { author: true } }) // JOIN
```

```ts
// DataLoader in a GraphQL server: one loader per request
import DataLoader from 'dataloader'

function createLoaders() {
  return {
    user: new DataLoader<number, User | null>(async (ids) => {
      const rows = await prisma.user.findMany({ where: { id: { in: [...ids] } } })
      const byId = new Map(rows.map((u) => [u.id, u]))
      return ids.map((id) => byId.get(id) ?? null) // must match the order of ids
    }),
  }
}

// context is built per request, so the cache never leaks between users
const context = ({ req }) => ({ loaders: createLoaders(), user: req.user })

const resolvers = {
  Post: {
    author: (post, _args, ctx) => ctx.loaders.user.load(post.authorId),
  },
}
```

:::vi
## 8. Phát hiện N+1 và đo đạc

Bạn không sửa được thứ bạn không nhìn thấy. Các cách phát hiện, từ đơn giản đến bài bản:

1. **Bật log query ở môi trường dev:** Prisma `log: ['query']`, TypeORM `logging: true`, Hibernate `show_sql` hoặc log của logger SQL, Django `connection.queries`. Dấu hiệu N+1: một **loạt câu giống hệt nhau chỉ khác tham số** chạy liền nhau trong một request.
2. **APM và tracing** (Datadog, New Relic, OpenTelemetry): mỗi request hiển thị danh sách span database. Một request có hàng trăm span `SELECT users` là dấu hiệu rõ ràng.
3. **Công cụ tự cảnh báo** của từng hệ sinh thái, ví dụ gem Bullet cho Rails.
4. **Test đếm query:** viết integration test gọi endpoint và khẳng định số query không vượt một ngưỡng. Test này bắt được N+1 quay lại khi ai đó sửa code sau này.
5. **Thử với dữ liệu thật:** N+1 với 3 dòng seed không ai thấy. Hãy test danh sách với vài trăm bản ghi.

**Đừng sửa quá tay.** Eager load mọi quan hệ ở mọi chỗ gây ra vấn đề ngược lại: kéo về dữ liệu không dùng, bùng nổ số dòng khi JOIN nhiều quan hệ một–nhiều. Nguyên tắc: **mỗi màn hình hoặc endpoint tải đúng những gì nó cần**, bằng số query cố định không phụ thuộc N.
:::
:::en
## 8. Detecting N+1 and measuring

You can't fix what you can't see. Ways to detect it, from simple to thorough:

1. **Enable query logging in dev:** Prisma `log: ['query']`, TypeORM `logging: true`, Hibernate `show_sql` or its SQL logger, Django `connection.queries`. The N+1 signature: a **burst of identical statements differing only in parameters**, back to back within one request.
2. **APM and tracing** (Datadog, New Relic, OpenTelemetry): each request shows its list of database spans. A request with hundreds of `SELECT users` spans is an obvious sign.
3. **Ecosystem detectors**, e.g. the Bullet gem for Rails.
4. **Query-count tests:** an integration test calls the endpoint and asserts the query count stays under a threshold. It catches N+1 coming back when someone edits the code later.
5. **Test with realistic data:** N+1 over 3 seed rows is invisible. Test lists with a few hundred records.

**Don't overcorrect.** Eager loading every relationship everywhere causes the opposite problem: fetching unused data, and row explosion when JOINing several one-to-many relationships. The rule: **each screen or endpoint loads exactly what it needs**, in a fixed number of queries that doesn't depend on N.
:::

:::vi
## 9. Thực tế: dùng ORM cho tốt

- **Luôn nhìn SQL mà ORM sinh ra** cho các đường dẫn quan trọng, và chạy `EXPLAIN` khi nghi ngờ (xem [Tối ưu query và EXPLAIN](#/backend/middle/query-optimization)).
- **Chỉ chọn cột cần thiết** (`select`). Tránh kéo cột `TEXT`/JSON lớn và trường nhạy cảm như `passwordHash`.
- **Phân trang mọi danh sách**; không gọi `findMany()` không giới hạn (xem [Phân trang, lọc, sắp xếp](#/backend/junior/pagination-filtering)).
- **Cập nhật hàng loạt bằng một câu lệnh** (`updateMany`, `UPDATE ... WHERE`) thay vì tải từng object rồi save, vì lý do đã thấy ở phần change tracking.
- **Dùng transaction** khi nhiều thao tác phải cùng thành công hoặc cùng thất bại (xem [Transaction và ACID](#/backend/junior/transactions-acid)).
- **Không trả entity ORM thẳng ra API.** Map sang DTO để tránh serialize kích hoạt lazy loading, tránh lộ trường nội bộ, và giữ API ổn định khi schema đổi.
- **Index các cột khóa ngoại** dùng để JOIN và lọc. Một số database (PostgreSQL) không tự tạo index cho khóa ngoại.
- **Escape hatch có tham số:** khi query quá phức tạp, dùng `prisma.$queryRaw` với tagged template hoặc `query(sql, params)` của TypeORM. Tagged template biến mỗi `${}` thành một tham số, không nối chuỗi.
:::
:::en
## 9. In practice: using an ORM well

- **Always look at the SQL the ORM generates** on important paths, and run `EXPLAIN` when in doubt (see [Query optimization and EXPLAIN](#/backend/middle/query-optimization)).
- **Select only the columns you need** (`select`). Avoid pulling large `TEXT`/JSON columns and sensitive fields like `passwordHash`.
- **Paginate every list**; never call `findMany()` without a limit (see [Pagination, filtering and sorting](#/backend/junior/pagination-filtering)).
- **Bulk updates in one statement** (`updateMany`, `UPDATE ... WHERE`) instead of loading each object and saving it, for the reasons seen in the change-tracking section.
- **Use transactions** when several operations must succeed or fail together (see [Transactions and ACID](#/backend/junior/transactions-acid)).
- **Don't return ORM entities straight from the API.** Map to DTOs to avoid serialization triggering lazy loads, avoid leaking internal fields, and keep the API stable when the schema changes.
- **Index foreign key columns** used for joins and filters. Some databases (PostgreSQL) don't create indexes on foreign keys automatically.
- **Parameterized escape hatch:** when a query is too complex, use `prisma.$queryRaw` with a tagged template or TypeORM's `query(sql, params)`. A tagged template turns each `${}` into a parameter instead of concatenating strings.
:::

```ts
// ✅ Tagged template: ${email} becomes a bound parameter ($1), not part of the SQL text
const rows = await prisma.$queryRaw`SELECT id, name FROM "User" WHERE email = ${email}`

// ❌ String concatenation with user input reopens SQL injection
const bad = await prisma.$queryRawUnsafe(`SELECT id FROM "User" WHERE email = '${email}'`)

// ✅ One statement instead of load-modify-save in a loop
await prisma.post.updateMany({ where: { authorId: 3 }, data: { published: false } })
```

:::vi
## 10. Lỗi hay gặp

- **Query trong vòng lặp**, hoặc chạm quan hệ lazy trong vòng lặp (N+1), kể cả lồng nhiều cấp.
- **Eager load quá tay**, JOIN nhiều quan hệ một–nhiều cùng lúc, kéo về hàng nghìn dòng trùng lặp.
- **Tự đồng bộ schema trên production** (`synchronize: true`, `db push`) thay vì migration; có thể mất dữ liệu.
- **Sửa migration đã chạy**, làm các môi trường lệch nhau.
- **Raw SQL nối chuỗi** với dữ liệu người dùng, mở lại lỗ hổng SQL injection mà ORM đã chặn.
- **Dùng chung một DataLoader cho mọi request**, dẫn tới dữ liệu cũ hoặc lộ dữ liệu giữa người dùng.
- **Quên rằng ghi bị hoãn tới lúc flush** ở ORM có unit of work, rồi bối rối vì lỗi xuất hiện ở chỗ commit.
- **Tin rằng "dùng ORM thì không cần biết SQL".**
:::
:::en
## 10. Common mistakes

- **Queries in a loop**, or touching lazy relationships in a loop (N+1), including nested levels.
- **Over-eager loading**, JOINing several one-to-many relationships at once and pulling thousands of duplicated rows.
- **Automatic schema sync in production** (`synchronize: true`, `db push`) instead of migrations; it can lose data.
- **Editing a migration that already ran**, causing environments to drift.
- **Raw SQL built by string concatenation** with user input, reopening the SQL injection hole the ORM had closed.
- **Sharing one DataLoader across all requests**, causing stale data or data leaking between users.
- **Forgetting that writes are deferred until flush** in unit-of-work ORMs, then being confused when errors appear at commit.
- **Believing "with an ORM you don't need to know SQL".**
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. N+1 query là gì? Phát hiện và sửa thế nào? / What is the N+1 query problem? How do you detect and fix it?</summary>

:::vi
N+1 là khi lấy danh sách N bản ghi bằng một query, rồi với mỗi bản ghi lại chạy thêm một query để lấy dữ liệu liên quan, ví dụ 1 query lấy 100 bài viết và 100 query lấy tác giả. Nguyên nhân thường là lazy loading: ORM gắn một proxy vào quan hệ, mỗi proxy bị chạm vào trong vòng lặp lại bắn một query riêng. Hoặc đơn giản là gọi query trong vòng lặp. Nó chậm vì mỗi query có chi phí cố định là round trip mạng, parse, mượn kết nối, nên 101 query nhỏ chậm hơn nhiều so với 2 query. Em phát hiện bằng log query ở dev (thấy loạt câu giống nhau chỉ khác tham số), bằng APM, hoặc test đếm số query. Cách sửa là eager loading như `include` trong Prisma hay `JOIN FETCH` trong JPA, hoặc tự gom ID rồi chạy một query `WHERE id IN (...)` và ghép bằng Map. Với GraphQL thì dùng DataLoader, tạo mới cho mỗi request.
:::
:::en
N+1 is fetching a list of N records with one query, then running one more query per record for related data, e.g. 1 query for 100 posts plus 100 for authors. It's usually caused by lazy loading: the ORM attaches a proxy to the relationship, and each proxy touched in a loop fires its own query. Or simply by querying inside a loop. It's slow because each query has a fixed cost (network round trip, parsing, borrowing a connection), so 101 small queries are much slower than 2. I detect it with query logs in dev (a burst of identical statements differing only in parameters), APM, or query-count tests. The fix is eager loading like Prisma's `include` or JPA's `JOIN FETCH`, or collecting IDs, running one `WHERE id IN (...)` query and stitching with a Map. In GraphQL, use DataLoader, created per request.
:::

</details>

<details>
<summary>Q2. Eager loading bằng JOIN và bằng query riêng khác nhau thế nào? Khi nào chọn cái nào? / JOIN-based vs separate-query eager loading: what's the difference and when do you pick each?</summary>

:::vi
JOIN gom mọi thứ vào một query, ORM tách dòng phẳng thành cây object. Nó tốt cho quan hệ nhiều–một như bài viết → tác giả, vì số dòng không tăng. Nhưng với quan hệ một–nhiều, mỗi dòng cha bị lặp lại cho mỗi dòng con, và JOIN hai quan hệ một–nhiều độc lập cùng lúc tạo tích Descartes: 10 bài viết và 5 role thành 50 dòng. Query riêng thì lấy bảng cha trước, gom ID rồi chạy `WHERE id IN (...)` cho mỗi quan hệ, tổng số query là 1 cộng số quan hệ, không lặp dữ liệu. Em chọn JOIN cho quan hệ nhiều–một hoặc một quan hệ một–nhiều nhỏ, và query riêng khi tải nhiều collection cùng lúc. Dù chọn cách nào em cũng xem SQL sinh ra và đo.
:::
:::en
A JOIN puts everything in one query and the ORM splits flat rows into an object tree. It's good for many-to-one relationships like post → author, because the row count doesn't grow. But with one-to-many, each parent row repeats for every child, and JOINing two independent one-to-many relationships at once creates a Cartesian product: 10 posts and 5 roles become 50 rows. Separate queries load the parent table first, collect IDs, then run `WHERE id IN (...)` per relationship: 1 plus the number of relationships, with no duplicated data. I pick JOINs for many-to-one or a single small one-to-many, and separate queries when loading several collections at once. Either way I check the generated SQL and measure.
:::

</details>

<details>
<summary>Q3. Migration là gì? Công cụ migration biết chạy file nào bằng cách nào, và vì sao không sửa migration đã chạy? / What are migrations, how does the tool know which to run, and why not edit one that already ran?</summary>

:::vi
Migration là các file mô tả từng thay đổi schema theo thứ tự, commit vào Git cùng code. Công cụ giữ một bảng lịch sử trong database, ví dụ `_prisma_migrations` hay `flyway_schema_history`. Khi deploy, nó lấy khóa, đọc danh sách file, so với bảng lịch sử, chạy lần lượt những file chưa có, và ghi lại từng file thành công. Nếu sửa một file đã chạy, các môi trường đã ghi nhận file đó sẽ không chạy lại, chỉ môi trường mới nhận bản sửa, nên schema giữa các nơi bị lệch mà không ai biết. Một số công cụ lưu checksum và sẽ báo lỗi khi phát hiện file bị sửa. Muốn thay đổi thì viết migration mới, và trên production thì ưu tiên roll forward thay vì chạy `down`.
:::
:::en
Migrations are files describing each schema change in order, committed to Git with the code. The tool keeps a history table in the database, e.g. `_prisma_migrations` or `flyway_schema_history`. On deploy it takes a lock, lists the files, compares them with the history table, runs the missing ones in order, and records each success. If you edit a file that already ran, environments that recorded it won't rerun it; only fresh environments get the edit, so schemas silently drift. Some tools store checksums and error when they detect an edited file. To change something, write a new migration, and in production prefer rolling forward over running `down`.
:::

</details>

<details>
<summary>Q4. Đoán xem: đoạn code sau chạy bao nhiêu query? / Predict: how many queries does this code run?</summary>

```ts
// 50 users, about 4 orders each, `orders` and `product` are lazy relations
const users = await userRepo.find({ take: 50 })
for (const user of users) {
  for (const order of await user.orders) {
    console.log(user.name, (await order.product).name)
  }
}
```

:::vi
1 query lấy user, cộng 50 query lấy đơn hàng của từng user, cộng khoảng 50 × 4 = 200 query lấy sản phẩm của từng đơn. Tổng khoảng 251 query. Đây là N+1 lồng nhau: mỗi cấp nhân số query lên. Con số có thể thấp hơn một chút nếu ORM có identity map và nhiều đơn trỏ cùng sản phẩm đã tải. Sửa bằng cách eager load cả hai cấp, ví dụ `relations: { orders: { product: true } }` hoặc `include` lồng nhau trong Prisma, khi đó chỉ còn vài query cố định không phụ thuộc số user; hoặc viết một query JOIN chọn đúng cột cần.
:::
:::en
1 query for users, plus 50 queries for each user's orders, plus about 50 × 4 = 200 queries for each order's product. Roughly 251 queries total. That's nested N+1: each level multiplies the count. It may be slightly lower if the ORM has an identity map and several orders point to an already-loaded product. Fix it by eager loading both levels, e.g. `relations: { orders: { product: true } }` or nested `include` in Prisma, which brings it down to a few queries regardless of the number of users; or write one JOIN that selects just the needed columns.
:::

</details>

<details>
<summary>Q5. Dirty checking là gì? Vì sao cập nhật 10.000 dòng bằng cách tải entity rồi save lại chậm? / What is dirty checking, and why is updating 10,000 rows by loading and saving entities slow?</summary>

:::vi
Dirty checking là cơ chế của ORM có unit of work như Hibernate hay MikroORM: khi tải entity, ORM lưu snapshot giá trị ban đầu; khi flush, nó so từng entity với snapshot và sinh UPDATE cho những entity đã đổi. Tải 10.000 entity nghĩa là 10.000 object cộng 10.000 snapshot trong bộ nhớ, một bước so sánh trên tất cả, rồi 10.000 câu UPDATE riêng lẻ, mỗi câu một round trip nếu không bật batch. Trong khi một câu `UPDATE ... WHERE` hoặc `updateMany` làm cùng việc trong một lần, database tự xử lý trên server. Em dùng entity cho thao tác trên một vài bản ghi có logic nghiệp vụ, và câu lệnh hàng loạt cho cập nhật lớn, chia lô nếu bảng rất lớn để không khóa lâu.
:::
:::en
Dirty checking is how unit-of-work ORMs like Hibernate or MikroORM work: when loading an entity, the ORM stores a snapshot of its original values; at flush it compares each entity with its snapshot and generates UPDATEs for the changed ones. Loading 10,000 entities means 10,000 objects plus 10,000 snapshots in memory, a comparison pass over all of them, then 10,000 separate UPDATEs, each a round trip unless batching is enabled. A single `UPDATE ... WHERE` or `updateMany` does the same job in one go, entirely on the database server. I use entities for operations on a few records with business logic, and bulk statements for large updates, chunked if the table is huge so locks aren't held long.
:::

</details>

<details>
<summary>Q6. Cần thêm cột NOT NULL vào một bảng lớn trên production. Làm thế nào? / You need to add a NOT NULL column to a large production table. How?</summary>

:::vi
Em tránh một bước lớn có thể khóa bảng lâu. Cách an toàn là chia nhiều bước, mỗi bước một migration riêng có review: thêm cột cho phép NULL hoặc có giá trị mặc định; deploy code mới ghi vào cột này; backfill dữ liệu cũ theo từng lô nhỏ trong background thay vì một câu UPDATE khổng lồ; khi mọi dòng đã có giá trị mới thêm ràng buộc NOT NULL. Em cũng kiểm tra hành vi của đúng database và phiên bản đang dùng, vì ở một số phiên bản mới của PostgreSQL và MySQL, thêm cột có default hằng số có thể không cần ghi lại cả bảng, còn thêm ràng buộc thì có thể vẫn phải quét toàn bảng.
:::
:::en
I avoid one big step that might lock the table for long. The safe way is several steps, each its own reviewed migration: add the column as nullable or with a default; deploy code that writes to it; backfill old rows in small background batches instead of one giant UPDATE; once every row has a value, add the NOT NULL constraint. I also check the behavior of the exact database and version, since in some recent PostgreSQL and MySQL versions adding a column with a constant default may not rewrite the table, while adding a constraint may still scan the whole table.
:::

</details>

:::vi
## 12. Tóm tắt

- ORM dịch giữa object và bảng: metadata → cây query → SQL có tham số → driver → hydration → (identity map) → entity. Quan hệ chưa tải là proxy lazy hoặc `undefined`.
- ORM có unit of work (Hibernate, MikroORM) dùng dirty checking: ghi bị hoãn tới lúc flush; cập nhật hàng loạt nên dùng một câu lệnh.
- Công cụ migration so file trong repo với bảng lịch sử trong database và chạy phần còn thiếu; không sửa migration đã chạy, ưu tiên roll forward, không tự đồng bộ schema trên production.
- N+1 sinh ra từ lazy loading hoặc query trong vòng lặp; chậm vì chi phí cố định của mỗi round trip.
- Sửa bằng eager loading (JOIN cho nhiều–một, query riêng `WHERE IN` cho nhiều collection), batch thủ công, hoặc DataLoader tạo mới mỗi request.
- Phát hiện bằng log query, APM, test đếm query; luôn xem SQL sinh ra, chỉ chọn cột cần, phân trang.
:::
:::en
## 12. Summary

- An ORM translates between objects and tables: metadata → query tree → parameterized SQL → driver → hydration → (identity map) → entities. Unloaded relationships are lazy proxies or `undefined`.
- Unit-of-work ORMs (Hibernate, MikroORM) use dirty checking: writes are deferred until flush; bulk updates should be a single statement.
- Migration tools compare repo files with a history table in the database and run what's missing; never edit an applied migration, prefer rolling forward, no automatic schema sync in production.
- N+1 comes from lazy loading or queries in a loop; it's slow because of each round trip's fixed cost.
- Fix it with eager loading (JOIN for many-to-one, separate `WHERE IN` queries for multiple collections), manual batching, or a per-request DataLoader.
- Detect it with query logs, APM and query-count tests; always check the generated SQL, select only needed columns, paginate.
:::
