---
title_vi: SQL vs NoSQL
title_en: SQL vs NoSQL
summary_vi: "\"NoSQL nhanh hơn, dễ scale hơn\" là một câu trả lời phỏng vấn tệ. Bài này so sánh cơ sở dữ liệu quan hệ với bốn họ NoSQL theo mô hình dữ liệu, truy vấn, transaction, consistency và khả năng scale; mở nắp một hệ phân tán (partition key, LSM-tree, quorum, CAP khi mạng đứt) để thấy vì sao; kèm khung ra quyết định thực tế."
summary_en: "\"NoSQL is faster and scales better\" is a poor interview answer. This compares relational databases with the four NoSQL families on data model, querying, transactions, consistency and scaling; opens up a distributed system (partition keys, LSM-trees, quorums, CAP during a network split) to show why; and gives a practical decision framework."
tags: database, sql, nosql, mongodb, redis, cassandra, architecture, interview
---

:::vi
## 1. Câu hỏi thực sự là gì?

"SQL hay NoSQL?" thực chất là câu hỏi: **dữ liệu của bạn có hình dạng gì, bạn truy vấn nó theo những cách nào, cần đảm bảo tính đúng đắn tới mức nào, và quy mô ra sao?** Không có loại nào "tốt hơn" nói chung.

**SQL (relational database)**: PostgreSQL, MySQL, SQL Server, Oracle. Dữ liệu tổ chức thành **bảng** có **schema** cố định, quan hệ giữa các bảng qua **khóa ngoại**, truy vấn bằng SQL với **JOIN** linh hoạt, có **transaction ACID**.

**NoSQL** ("Not only SQL") là tên gọi chung cho các database **không theo mô hình bảng quan hệ**. Chúng ra đời từ nhu cầu của các hệ thống web rất lớn (các bài báo về Bigtable của Google và Dynamo của Amazon có ảnh hưởng lớn): scale ngang trên nhiều máy, schema linh hoạt, tối ưu cho một vài kiểu truy cập cụ thể. Chúng **không phải một loại**, mà là nhiều họ rất khác nhau.

Ranh giới ngày nay cũng mờ đi: PostgreSQL có kiểu `JSONB` với index, nên lưu document tốt; MongoDB có multi-document transaction (từ bản 4.0) và aggregation pipeline có `$lookup` tương tự join; có cả các database phân tán kiểu "NewSQL" (CockroachDB, Google Spanner, TiDB…) nói SQL, có transaction nhưng scale ngang.
:::
:::en
## 1. What's the real question?

"SQL or NoSQL?" really asks: **what shape is your data, how do you query it, how strict must correctness be, and at what scale?** Neither is "better" in general.

**SQL (relational databases)**: PostgreSQL, MySQL, SQL Server, Oracle. Data is organized into **tables** with a fixed **schema**, relationships via **foreign keys**, querying in SQL with flexible **JOINs**, and **ACID transactions**.

**NoSQL** ("Not only SQL") is an umbrella term for databases **that don't follow the relational table model**. They grew out of the needs of very large web systems (Google's Bigtable and Amazon's Dynamo papers were highly influential): horizontal scaling across machines, flexible schemas, optimization for a few specific access patterns. They're **not one thing** but several very different families.

The line has blurred too: PostgreSQL has an indexable `JSONB` type and handles documents well; MongoDB has multi-document transactions (since 4.0) and an aggregation pipeline with `$lookup`, similar to a join; and "NewSQL" distributed databases (CockroachDB, Google Spanner, TiDB…) speak SQL with transactions yet scale horizontally.
:::

:::vi
## 2. Bốn họ NoSQL
:::
:::en
## 2. The four NoSQL families
:::

| Họ / Family | Ví dụ / Examples | Mô hình / Model | Hợp với / Good for |
|---|---|---|---|
| Document | MongoDB, Couchbase, Firestore | Document JSON/BSON lồng nhau, schema linh hoạt / Nested JSON/BSON documents, flexible schema | Catalog sản phẩm, CMS, hồ sơ người dùng, dữ liệu đọc theo cả khối / Product catalogs, CMS, user profiles, data read as a whole |
| Key-value | Redis, Memcached, DynamoDB (cũng là document / also document) | Khóa → giá trị, tra theo khóa cực nhanh / Key → value, very fast lookups by key | Cache, session, rate limit, bộ đếm, leaderboard / Caching, sessions, rate limiting, counters, leaderboards |
| Wide-column | Cassandra, ScyllaDB, HBase, Bigtable | Hàng có partition key, các cột theo clustering key; tối ưu ghi / Rows by partition key, columns by clustering key; write-optimized | Ghi rất nhiều: IoT, log sự kiện, tin nhắn, time-series / Massive writes: IoT, event logs, messaging, time series |
| Graph | Neo4j, Amazon Neptune | Node và cạnh (edge) có thuộc tính / Nodes and edges with properties | Quan hệ nhiều tầng: mạng xã hội, gợi ý, phát hiện gian lận / Multi-hop relationships: social graphs, recommendations, fraud detection |

:::vi
Ngoài ra còn có **search engine** (Elasticsearch, OpenSearch) cho tìm kiếm toàn văn (xem [Full-text search](#/backend/middle/search-engine)), và **time-series database** (InfluxDB, TimescaleDB là extension của PostgreSQL) cho metric. Cách mô hình hóa dữ liệu cụ thể trong MongoDB và Redis được trình bày ở [Mô hình hóa dữ liệu NoSQL](#/backend/middle/nosql-modeling).
:::
:::en
There are also **search engines** (Elasticsearch, OpenSearch) for full-text search (see [Full-text search](#/backend/middle/search-engine)) and **time-series databases** (InfluxDB; TimescaleDB is a PostgreSQL extension) for metrics. Concrete data modeling in MongoDB and Redis is covered in [NoSQL data modeling](#/backend/middle/nosql-modeling).
:::

:::vi
## 3. So sánh theo từng khía cạnh

**Mô hình dữ liệu và schema.**
SQL dùng **schema-on-write**: cấu trúc được khai báo trước, database từ chối dữ liệu sai kiểu, thiếu cột bắt buộc, vi phạm khóa ngoại. Đổi cấu trúc cần migration. NoSQL (nhất là document) thường là **schema-on-read**: mỗi document có thể khác nhau, ứng dụng phải tự hiểu và xử lý các phiên bản dữ liệu. "Schemaless" không có nghĩa là không có schema, mà là **schema nằm trong code ứng dụng** thay vì trong database. Linh hoạt lúc đầu, nhưng sau vài năm có thể có năm "phiên bản" document cùng tồn tại. MongoDB có schema validation tùy chọn để giảm rủi ro này.

**Truy vấn.**
SQL mạnh ở **truy vấn tùy ý (ad-hoc)**: thiết kế bảng chuẩn hóa xong, bạn có thể hỏi những câu chưa nghĩ tới lúc thiết kế, nhờ JOIN và optimizer. NoSQL thường đòi hỏi **thiết kế theo mẫu truy cập (access pattern)**: biết trước sẽ đọc dữ liệu thế nào, rồi tổ chức dữ liệu (nhúng, nhân bản) cho đúng cách đọc đó. Với Cassandra hay DynamoDB, truy vấn không theo partition key hoặc index đã định trước thường **rất đắt hoặc không làm được**. Nhu cầu mới có thể cần thêm bảng hoặc index mới và chép lại dữ liệu.

**Quan hệ và JOIN.**
Dữ liệu quan hệ nhiều-nhiều (sinh viên – môn học, đơn hàng – sản phẩm – kho) tự nhiên nhất ở SQL. Ở document database, bạn chọn giữa **nhúng (embed)**, đọc nhanh một lần nhưng nhân bản dữ liệu và document có giới hạn kích thước (MongoDB: 16MB), hoặc **tham chiếu (reference)**, tức tự làm "join" ở ứng dụng hoặc dùng `$lookup`.

**Transaction và tính toàn vẹn.**
SQL có transaction ACID nhiều dòng, nhiều bảng, khóa ngoại, unique, `CHECK` constraint. Nhiều NoSQL đảm bảo tính nguyên tử ở mức **một document/một item**; transaction nhiều document có ở MongoDB và DynamoDB nhưng có giới hạn và chi phí hiệu năng, còn Cassandra chỉ có "lightweight transaction" (compare-and-set) trên một partition. Với tiền bạc, tồn kho, đặt chỗ, sự đảm bảo của SQL rất có giá trị. Xem [Isolation level và locking](#/backend/middle/isolation-levels).

**Scale.**
SQL truyền thống scale tốt **theo chiều dọc** (máy mạnh hơn) và scale **đọc** bằng read replica; scale **ghi** theo chiều ngang cần **sharding**, phức tạp (JOIN và transaction xuyên shard khó). Nhiều NoSQL được thiết kế **phân tán từ đầu**: dữ liệu chia theo partition key ra nhiều node, thêm node để tăng dung lượng và thông lượng ghi. Nhưng cần nói đúng: **một máy PostgreSQL/MySQL được cấu hình tốt xử lý được tải của phần lớn ứng dụng**, và rất nhiều sản phẩm lớn vẫn chạy trên SQL có sharding. Xem [Scale hệ thống](#/backend/senior/scaling).

**Consistency.**
Một database SQL một node là nhất quán mạnh. Các hệ phân tán phải đối mặt với **định lý CAP**: khi có **phân vùng mạng (network partition)**, phải chọn giữa **consistency** (từ chối phục vụ để không trả dữ liệu sai) và **availability** (vẫn phục vụ nhưng có thể trả dữ liệu cũ). Cassandra và DynamoDB mặc định thiên về availability với **eventual consistency**, và cho chỉnh mức consistency theo từng truy vấn (Cassandra: `ONE`, `QUORUM`, `ALL`; DynamoDB: strongly consistent read tùy chọn). MongoDB với replica set đọc từ primary là nhất quán mạnh, đọc từ secondary có thể cũ. Mô hình **PACELC** mở rộng CAP: ngay cả khi không có phân vùng, vẫn phải đánh đổi giữa **độ trễ** và **consistency**.
:::
:::en
## 3. Comparison, dimension by dimension

**Data model and schema.**
SQL uses **schema-on-write**: the structure is declared up front, and the database rejects wrong types, missing required columns and foreign-key violations. Changing structure needs a migration. NoSQL (especially document stores) is usually **schema-on-read**: documents can differ, and the application must understand and handle every version of the data. "Schemaless" doesn't mean no schema; it means **the schema lives in application code** rather than in the database. Flexible early on, but after a few years you may have five "versions" of a document coexisting. MongoDB offers optional schema validation to reduce that risk.

**Querying.**
SQL excels at **ad-hoc queries**: once tables are normalized, you can ask questions nobody anticipated at design time, thanks to JOINs and the optimizer. NoSQL usually requires **designing around access patterns**: know in advance how data will be read, then shape it (embedding, duplicating) for exactly those reads. In Cassandra or DynamoDB, queries outside the predefined partition key or indexes are often **very expensive or impossible**. A new requirement can mean a new table or index and copying data.

**Relationships and JOINs.**
Many-to-many relational data (students–courses, orders–products–warehouses) is most natural in SQL. In a document database you choose between **embedding**, one fast read but duplicated data and document size limits (MongoDB: 16MB), or **referencing**, meaning "joins" in application code or via `$lookup`.

**Transactions and integrity.**
SQL has multi-row, multi-table ACID transactions, foreign keys, unique and `CHECK` constraints. Many NoSQL systems guarantee atomicity at the **single document/item** level; multi-document transactions exist in MongoDB and DynamoDB but with limits and performance cost, while Cassandra only has "lightweight transactions" (compare-and-set) within a partition. For money, inventory and reservations, SQL's guarantees are very valuable. See [Isolation levels and locking](#/backend/middle/isolation-levels).

**Scaling.**
Traditional SQL scales well **vertically** (bigger machines) and scales **reads** with read replicas; scaling **writes** horizontally needs **sharding**, which is complex (cross-shard JOINs and transactions are hard). Many NoSQL systems were **designed distributed from the start**: data is split by partition key across nodes, and you add nodes for capacity and write throughput. But be accurate: **a well-tuned single PostgreSQL/MySQL server handles the load of most applications**, and many large products still run on sharded SQL. See [Scaling](#/backend/senior/scaling).

**Consistency.**
A single-node SQL database is strongly consistent. Distributed systems face the **CAP theorem**: during a **network partition**, they must choose between **consistency** (refuse to serve rather than return wrong data) and **availability** (keep serving, possibly stale data). Cassandra and DynamoDB lean toward availability with **eventual consistency** by default and let you tune consistency per query (Cassandra: `ONE`, `QUORUM`, `ALL`; DynamoDB: optional strongly consistent reads). MongoDB replica sets are strongly consistent when reading from the primary; secondary reads may be stale. **PACELC** extends CAP: even without a partition, you trade **latency** against **consistency**.
:::

:::vi
## 4. Bên trong một database NoSQL phân tán: partition, LSM-tree và quorum

Các so sánh ở mục trước nghe như tính chất "cho sẵn". Mục này mở nắp một hệ wide-column kiểu Cassandra (DynamoDB dựa trên các ý tưởng gần giống) để thấy **vì sao** nó scale ghi tốt, vì sao truy vấn ngoài partition key đắt, và consistency "chỉnh được" nghĩa là gì.

**Bước 1: chọn node theo partition key.** Mỗi dòng có một **partition key** (ví dụ `conversation_id`). Database băm khóa này thành một số (token) trên một vòng tròn giá trị. Mỗi node phụ trách một số đoạn trên vòng. Với **replication factor** N = 3, dữ liệu được lưu ở node phụ trách token đó cùng hai node kế tiếp trên vòng. Bất kỳ node nào nhận request cũng tự tính ra được ba node này, không cần hỏi một "master" nào. Thêm node chỉ là chia lại một phần các đoạn trên vòng, nên dung lượng và thông lượng tăng gần tuyến tính.

Hệ quả trực tiếp: truy vấn **có** partition key đi thẳng tới ba node xác định. Truy vấn **không có** partition key (ví dụ "mọi tin nhắn chứa từ X") không biết dữ liệu nằm đâu, phải hỏi mọi node. Đó là lý do Cassandra từ chối hoặc cảnh báo các truy vấn như vậy, và vì sao bạn phải thiết kế bảng theo truy vấn.

**Bước 2: ghi vào LSM-tree.** Trên mỗi node, một lần ghi diễn ra như sau:
1. Ghi thêm vào **commit log** trên đĩa (ghi tuần tự, rất nhanh) để chịu được crash.
2. Ghi vào **memtable**, một cấu trúc sắp xếp trong bộ nhớ.
3. Trả lời "xong". Không có bước tìm và sửa trang dữ liệu trên đĩa như B-tree.
4. Khi memtable đầy, nó được ghi một lần xuống đĩa thành một **SSTable** bất biến, đã sắp xếp.
5. Ở nền, **compaction** gộp nhiều SSTable, loại bỏ dữ liệu cũ và bản ghi đã xóa.

Ghi luôn là ghi tuần tự và ghi thêm, nên thông lượng ghi rất cao. Cái giá nằm ở phía đọc: một dòng có thể rải ở memtable và nhiều SSTable, phải kiểm tra nhiều nơi (bloom filter giúp bỏ qua SSTable chắc chắn không chứa khóa), và compaction tốn I/O nền. B-tree của PostgreSQL/InnoDB thì ngược lại: đọc theo khóa ổn định, ghi phải sửa trang tại chỗ (hoặc tạo phiên bản), tốn I/O ngẫu nhiên hơn.
:::
:::en
## 4. Inside a distributed NoSQL database: partitions, LSM-trees and quorums

The comparisons above sound like "given" properties. This section opens up a Cassandra-style wide-column system (DynamoDB builds on closely related ideas) to see **why** it scales writes well, why queries off the partition key are expensive, and what "tunable" consistency means.

**Step 1: pick nodes by partition key.** Each row has a **partition key** (e.g. `conversation_id`). The database hashes it into a number (a token) on a ring of values. Each node owns some ranges of the ring. With **replication factor** N = 3, the data is stored on the node owning that token plus the next two nodes on the ring. Any node receiving a request can compute these three nodes itself, without asking any "master". Adding a node just reassigns part of the ring, so capacity and throughput grow nearly linearly.

The direct consequence: a query **with** the partition key goes straight to three known nodes. A query **without** it (e.g. "every message containing word X") doesn't know where the data lives and must ask every node. That's why Cassandra rejects or warns about such queries, and why you must design tables around queries.

**Step 2: write into an LSM-tree.** On each node, a write goes like this:
1. Append to the **commit log** on disk (sequential, very fast) to survive crashes.
2. Write into the **memtable**, a sorted in-memory structure.
3. Reply "done". There's no step of finding and modifying a data page on disk as with a B-tree.
4. When the memtable fills, it's written to disk once as an immutable, sorted **SSTable**.
5. In the background, **compaction** merges SSTables, dropping old values and deleted rows.

Writes are always sequential appends, so write throughput is very high. The cost is on the read side: one row may be spread across the memtable and several SSTables, which must all be checked (bloom filters help skip SSTables that definitely don't hold the key), and compaction costs background I/O. The B-tree in PostgreSQL/InnoDB is the opposite trade: steady key reads, but writes modify pages in place (or create versions), with more random I/O.
:::

```mermaid
flowchart LR
    C["Client write, partition key conv-42"] --> CO["Any node acts as coordinator"]
    CO --> H["hash conv-42 to token on ring"]
    H --> R1["Replica 1: owner of token"]
    H --> R2["Replica 2: next node on ring"]
    H --> R3["Replica 3: next node after that"]
    R1 --> CL["Commit log append"]
    CL --> MT["Memtable in memory"]
    MT -- "when full" --> SS["Immutable SSTable on disk"]
    SS -- "background" --> CP["Compaction merges SSTables"]
```

:::vi
**Bước 3: quorum, consistency bằng con số.** Với N bản sao, mỗi lần ghi chờ W node xác nhận, mỗi lần đọc hỏi R node và lấy giá trị mới nhất (theo timestamp). Quy tắc then chốt: nếu **R + W > N**, tập node đọc và tập node ghi **luôn giao nhau** ít nhất một node, nên lần đọc chắc chắn chạm tới ít nhất một bản đã có lần ghi mới nhất (với điều kiện không có lỗi khác chen vào).

| Cấu hình (N = 3) | W | R | R + W > N? | Hệ quả |
|---|---|---|---|---|
| `ONE` / `ONE` | 1 | 1 | Không (2) | nhanh nhất, chịu lỗi tốt nhất, có thể đọc giá trị cũ |
| `QUORUM` / `QUORUM` | 2 | 2 | Có (4) | đọc thấy lần ghi mới nhất, chịu được 1 node chết |
| `ALL` / `ONE` | 3 | 1 | Có (4) | đọc nhanh, nhưng chỉ cần 1 node chết là không ghi được |

Sơ đồ dưới đây theo dõi trường hợp `QUORUM` khi một replica bị chậm và bỏ lỡ lần ghi. Lần đọc sau vẫn đúng nhờ giao nhau, và coordinator tiện thể sửa bản cũ (read repair).
:::
:::en
**Step 3: quorums, consistency by numbers.** With N replicas, each write waits for W nodes to acknowledge, and each read asks R nodes and takes the newest value (by timestamp). The key rule: if **R + W > N**, the read set and write set **always overlap** in at least one node, so a read is guaranteed to reach at least one replica holding the latest write (assuming no other failures interfere).

| Setting (N = 3) | W | R | R + W > N? | Consequence |
|---|---|---|---|---|
| `ONE` / `ONE` | 1 | 1 | No (2) | fastest, most fault tolerant, may read stale values |
| `QUORUM` / `QUORUM` | 2 | 2 | Yes (4) | reads see the latest write, tolerates 1 dead node |
| `ALL` / `ONE` | 3 | 1 | Yes (4) | fast reads, but one dead node blocks all writes |

The diagram below follows the `QUORUM` case where one replica is slow and misses the write. The later read is still correct thanks to the overlap, and the coordinator fixes the stale copy along the way (read repair).
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant CO as Coordinator
    participant A as Replica A
    participant B as Replica B
    participant D as Replica C (slow)
    C->>CO: write status = read, QUORUM
    CO->>A: write ts 105
    CO->>B: write ts 105
    CO->>D: write ts 105
    A-->>CO: ack
    B-->>CO: ack
    CO-->>C: ok after 2 of 3 acks
    Note over D: C missed the write, still holds ts 100
    C->>CO: read status, QUORUM
    CO->>B: read
    CO->>D: read
    B-->>CO: read at ts 105
    D-->>CO: unread at ts 100
    CO-->>C: read (newest timestamp wins)
    CO->>D: read repair, write ts 105
```

:::vi
**CAP xảy ra thế nào trong thực tế.** Giả sử mạng đứt, chia cụm thành hai nửa: một nửa có hai replica, nửa kia có một. Client ở nửa nhỏ gửi lệnh ghi:
- Hệ thống đòi `QUORUM` (cần 2 xác nhận) **từ chối** lệnh ghi vì chỉ với tới một replica. Nó chọn **C**: không trả lời còn hơn trả lời sai.
- Hệ thống chấp nhận `ONE` **nhận** lệnh ghi. Nó chọn **A**: vẫn phục vụ, nhưng hai nửa giờ có dữ liệu khác nhau. Khi mạng nối lại, phải hòa giải. Cassandra dùng **last-write-wins** theo timestamp từng ô dữ liệu: bản có timestamp lớn hơn thắng, bản kia **mất lặng lẽ**. Vì vậy đồng hồ giữa các node phải đồng bộ tốt, và dữ liệu kiểu "cộng dồn" (số dư) không hợp với LWW.

Đây là lý do "AP hay CP" không phải nhãn cố định của một sản phẩm, mà là lựa chọn trên **từng thao tác**: cùng một cụm Cassandra, ghi log hoạt động với `ONE`, ghi thông tin cần chính xác với `QUORUM`. Còn một database SQL một node không có câu hỏi CAP, vì không có gì để bị chia cắt; câu hỏi chỉ xuất hiện khi bạn thêm replica hoặc shard.

**Vì sao sharding SQL khó hơn.** Database quan hệ được thiết kế quanh giả định mọi dữ liệu ở một chỗ: `JOIN` tùy ý, khóa ngoại, transaction nhiều bảng. Khi chia dữ liệu ra nhiều shard, mỗi giả định thành một bài toán: JOIN giữa hai shard phải gom dữ liệu qua mạng, khóa ngoại không kiểm tra được xuyên shard, transaction xuyên shard cần commit hai pha. NoSQL kiểu Cassandra tránh vấn đề bằng cách **không hứa** những thứ đó ngay từ đầu. Các hệ NewSQL thì chọn giữ lời hứa và trả giá bằng độ phức tạp nội bộ và độ trễ đồng thuận.
:::
:::en
**How CAP plays out in practice.** Suppose the network splits the cluster into two halves: one with two replicas, the other with one. A client in the small half sends a write:
- A system requiring `QUORUM` (2 acks) **rejects** the write because it can reach only one replica. It chooses **C**: no answer beats a wrong answer.
- A system accepting `ONE` **takes** the write. It chooses **A**: it keeps serving, but the two halves now hold different data. When the network heals, they must reconcile. Cassandra uses **last-write-wins** by per-cell timestamp: the higher timestamp wins and the other value is **silently lost**. So node clocks must be well synchronized, and "accumulating" data (balances) is a poor fit for LWW.

That's why "AP or CP" isn't a fixed product label but a choice **per operation**: on the same Cassandra cluster, activity logs might be written at `ONE` and must-be-correct data at `QUORUM`. A single-node SQL database has no CAP question at all, since there's nothing to partition; the question appears only once you add replicas or shards.

**Why sharding SQL is harder.** Relational databases are designed around the assumption that all data is in one place: arbitrary `JOIN`s, foreign keys, multi-table transactions. Split the data across shards and each assumption becomes a problem: a JOIN across two shards must pull data over the network, foreign keys can't be checked across shards, and cross-shard transactions need two-phase commit. Cassandra-style NoSQL avoids the problem by **not promising** those things in the first place. NewSQL systems choose to keep the promises and pay with internal complexity and consensus latency.
:::

:::vi
## 5. Cùng một dữ liệu, hai cách mô hình

Bài toán: bài viết blog có tác giả, tag và comment.
:::
:::en
## 5. The same data, modeled two ways

The problem: blog posts with an author, tags and comments.
:::

```sql
-- Relational: normalized, each fact stored once, integrity enforced by the database
CREATE TABLE users    (id bigserial PRIMARY KEY, name text NOT NULL);
CREATE TABLE posts    (id bigserial PRIMARY KEY, author_id bigint NOT NULL REFERENCES users(id),
                       title text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE tags     (id serial PRIMARY KEY, name text UNIQUE NOT NULL);
CREATE TABLE post_tags(post_id bigint REFERENCES posts(id) ON DELETE CASCADE,
                       tag_id int REFERENCES tags(id), PRIMARY KEY (post_id, tag_id));
CREATE TABLE comments (id bigserial PRIMARY KEY, post_id bigint NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
                       user_id bigint NOT NULL REFERENCES users(id), body text NOT NULL,
                       created_at timestamptz NOT NULL DEFAULT now());

-- Any question is answerable later, e.g. "most active commenters on posts tagged 'kafka'"
SELECT u.name, COUNT(*) AS n
FROM comments c
JOIN post_tags pt ON pt.post_id = c.post_id
JOIN tags t ON t.id = pt.tag_id AND t.name = 'kafka'
JOIN users u ON u.id = c.user_id
GROUP BY u.name ORDER BY n DESC LIMIT 10;
```

```js
// Document (MongoDB): shaped for the main read "show a post page" in one query
{
  _id: ObjectId("..."),
  title: "Kafka partitions explained",
  body: "...",
  author: { id: 42, name: "An" },          // denormalized copy: fast read, must be updated if the name changes
  tags: ["kafka", "backend"],              // multikey index on tags
  createdAt: ISODate("2025-03-01T10:00:00Z"),
  commentCount: 128,
  recentComments: [                        // only the latest few are embedded; the rest live in a
    { userId: 7, name: "Binh", body: "...", at: ISODate("...") }  // separate collection (unbounded growth!)
  ]
}
// db.posts.find({ tags: "kafka" }).sort({ createdAt: -1 }).limit(20)
```

:::vi
Mô hình document đọc trang bài viết bằng một lần truy vấn, không JOIN. Đổi lại: tên tác giả bị nhân bản, đổi tên phải cập nhật nhiều document; comment không thể nhúng hết vì số lượng không giới hạn; và câu hỏi "người bình luận tích cực nhất trên các bài có tag kafka" khó hơn nhiều so với SQL. Nếu bài toán chủ yếu là "hiển thị bài viết", document thắng; nếu cần phân tích, báo cáo đa chiều, SQL thắng.
:::
:::en
The document model renders a post page in one query with no JOINs. The trade-offs: the author's name is duplicated, so a rename must update many documents; comments can't all be embedded since they're unbounded; and "most active commenters on posts tagged kafka" is much harder than in SQL. If the job is mainly "display a post", documents win; if you need multi-dimensional analysis and reporting, SQL wins.
:::

:::vi
## 6. Khung ra quyết định

**Mặc định chọn một database quan hệ** (thường là PostgreSQL) khi chưa có lý do rõ ràng để làm khác. Nó đáp ứng được rất nhiều nhu cầu: dữ liệu quan hệ, transaction, JSON, full-text search cơ bản, mở rộng bằng extension. Đội ngũ cũng quen thuộc hơn.

**Cân nhắc NoSQL khi có một nhu cầu cụ thể mà SQL đáp ứng kém:**
- **Thông lượng ghi rất lớn, phân tán nhiều vùng**, mẫu truy cập đơn giản theo khóa: Cassandra, ScyllaDB, DynamoDB.
- **Cache, session, bộ đếm, hàng đợi đơn giản, độ trễ cực thấp:** Redis (thường **bên cạnh** database chính, không thay thế). Xem [Caching với Redis](#/backend/junior/caching-basics).
- **Dữ liệu dạng document thật sự**, cấu trúc thay đổi nhiều, đọc ghi cả khối, ít quan hệ chéo: MongoDB (hoặc `JSONB` trong PostgreSQL).
- **Truy vấn quan hệ nhiều tầng** ("bạn của bạn của bạn", đường đi ngắn nhất): graph database.
- **Tìm kiếm toàn văn, có độ liên quan, gợi ý, lọc mờ:** Elasticsearch/OpenSearch.

**Polyglot persistence:** hệ thống lớn thường dùng **nhiều loại database**, mỗi loại cho một việc: PostgreSQL là nguồn dữ liệu chính (source of truth), Redis để cache, Elasticsearch để tìm kiếm, đồng bộ qua event hoặc CDC. Đổi lại, phải vận hành nhiều hệ thống và xử lý nhất quán giữa chúng.

Những câu hỏi nên đặt ra khi chọn: Dữ liệu có nhiều quan hệ không? Có cần transaction nhiều bản ghi không? Mẫu truy cập đã rõ và ổn định chưa? Quy mô ghi thực tế (không phải tưởng tượng) là bao nhiêu? Team có kinh nghiệm vận hành hệ thống đó không? Có dịch vụ được quản lý không?
:::
:::en
## 6. A decision framework

**Default to a relational database** (usually PostgreSQL) unless you have a clear reason not to. It covers a lot: relational data, transactions, JSON, basic full-text search, extensibility through extensions. Teams also know it better.

**Consider NoSQL when you have a specific need SQL serves poorly:**
- **Very high write throughput, multi-region**, with simple key-based access: Cassandra, ScyllaDB, DynamoDB.
- **Caching, sessions, counters, simple queues, ultra-low latency:** Redis (usually **alongside** the main database, not replacing it). See [Caching with Redis](#/backend/junior/caching-basics).
- **Truly document-shaped data**, with frequently changing structure, read and written as a whole, few cross-references: MongoDB (or `JSONB` in PostgreSQL).
- **Multi-hop relationship queries** ("friends of friends of friends", shortest paths): a graph database.
- **Full-text search with relevance, suggestions, fuzzy matching:** Elasticsearch/OpenSearch.

**Polyglot persistence:** large systems often use **several databases**, each for one job: PostgreSQL as the source of truth, Redis for caching, Elasticsearch for search, kept in sync via events or CDC. The cost is operating several systems and keeping them consistent.

Questions to ask when choosing: Is the data highly relational? Do you need multi-record transactions? Are access patterns known and stable? What's the actual (not imagined) write volume? Does the team have experience operating it? Is there a managed service?
:::

:::vi
Sơ đồ dưới đây tóm tắt khung ra quyết định thành các câu hỏi theo thứ tự. Mỗi nhánh rẽ khỏi PostgreSQL đều phải dựa trên **một nhu cầu cụ thể đã đo được**, không phải dự đoán.
:::
:::en
The diagram below condenses the decision framework into ordered questions. Every branch away from PostgreSQL should rest on **a specific, measured need**, not a forecast.
:::

```mermaid
flowchart TD
    S["New data store needed"] --> Q1{"Relations, multi-row transactions, ad-hoc reporting?"}
    Q1 -- "Yes" --> PG["PostgreSQL or MySQL"]
    Q1 -- "No or partly" --> Q2{"Cache, session, counter, sub-ms latency?"}
    Q2 -- "Yes" --> RD["Redis next to the main DB"]
    Q2 -- "No" --> Q3{"Measured write volume beyond one primary, simple key access?"}
    Q3 -- "Yes" --> WC["Cassandra, ScyllaDB, DynamoDB"]
    Q3 -- "No" --> Q4{"Self-contained documents, varied shape?"}
    Q4 -- "Yes" --> DOC["MongoDB, or JSONB in PostgreSQL"]
    Q4 -- "No" --> Q5{"Full-text relevance or deep graph traversal?"}
    Q5 -- "Search" --> ES["Elasticsearch or OpenSearch"]
    Q5 -- "Graph" --> GR["Graph database"]
    Q5 -- "Neither" --> PG
```

:::vi
## 7. Lỗi hay gặp

- Chọn MongoDB "vì không cần thiết kế schema", rồi dữ liệu không nhất quán và phải viết lại logic join trong ứng dụng.
- Chọn Cassandra cho ứng dụng cần nhiều truy vấn tùy ý và báo cáo.
- Dùng NoSQL cho dữ liệu tài chính mà không hiểu giới hạn transaction và consistency của nó.
- Nhúng mảng không giới hạn (comment, log) vào một document, chạm giới hạn kích thước và làm mỗi lần ghi nặng dần.
- Nói "NoSQL nhanh hơn" mà không nói nhanh hơn cho mẫu truy cập nào, đánh đổi gì.
- Dùng Redis làm database chính cho dữ liệu quan trọng mà không cấu hình persistence (RDB/AOF) và hiểu rủi ro mất dữ liệu.
:::
:::en
## 7. Common mistakes

- Choosing MongoDB "because there's no schema to design", then ending up with inconsistent data and join logic rewritten in the app.
- Choosing Cassandra for an app needing lots of ad-hoc queries and reporting.
- Using NoSQL for financial data without understanding its transaction and consistency limits.
- Embedding unbounded arrays (comments, logs) in a document, hitting size limits and making every write heavier.
- Saying "NoSQL is faster" without saying for which access pattern and at what cost.
- Using Redis as the primary store for important data without configuring persistence (RDB/AOF) and understanding the data-loss risk.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. Khi nào bạn chọn SQL, khi nào chọn NoSQL? / When do you choose SQL vs NoSQL?</summary>

:::vi
Tôi bắt đầu từ dữ liệu và cách truy vấn. Nếu dữ liệu có nhiều quan hệ, cần transaction nhiều bản ghi như thanh toán, tồn kho, và cần truy vấn hay báo cáo linh hoạt, tôi chọn database quan hệ, thường là PostgreSQL, và đó cũng là lựa chọn mặc định của tôi. Tôi chọn NoSQL khi có nhu cầu cụ thể: Redis cho cache, session, bộ đếm với độ trễ thấp; Cassandra hay DynamoDB cho thông lượng ghi rất lớn với mẫu truy cập đơn giản theo khóa; MongoDB cho dữ liệu dạng document thay đổi cấu trúc nhiều và đọc theo cả khối; Elasticsearch cho tìm kiếm. Hệ thống lớn thường kết hợp nhiều loại, với SQL là nguồn dữ liệu chính.
:::
:::en
I start from the data and how it's queried. If it's highly relational, needs multi-record transactions like payments or inventory, and needs flexible queries and reports, I choose a relational database, usually PostgreSQL, which is also my default. I choose NoSQL for a specific need: Redis for low-latency caching, sessions and counters; Cassandra or DynamoDB for very high write throughput with simple key-based access; MongoDB for document-shaped data with evolving structure read as a whole; Elasticsearch for search. Large systems often combine several, with SQL as the source of truth.
:::

</details>

<details>
<summary>Q2. Định lý CAP nói gì? Áp dụng thế nào khi chọn database? / What does the CAP theorem say and how does it apply?</summary>

:::vi
CAP nói rằng một hệ dữ liệu phân tán, khi xảy ra phân vùng mạng, không thể vừa đảm bảo consistency, tức mọi lần đọc thấy lần ghi mới nhất, vừa đảm bảo availability, tức mọi request đều được phản hồi. Phân vùng mạng là điều không tránh được, nên lựa chọn thực tế là khi có sự cố thì ưu tiên C hay A. Hệ CP như HBase hay cấu hình quorum chặt sẽ từ chối một số request để không trả dữ liệu sai; hệ AP như Cassandra hay DynamoDB mặc định vẫn phục vụ nhưng có thể trả dữ liệu cũ. Một lưu ý quan trọng: CAP chỉ nói về lúc có phân vùng; lúc bình thường vẫn có đánh đổi giữa độ trễ và consistency, đó là ý của PACELC. Nhiều hệ cho chỉnh mức consistency theo từng truy vấn, nên lựa chọn còn tùy từng thao tác.
:::
:::en
CAP says a distributed data system, during a network partition, can't guarantee both consistency (every read sees the latest write) and availability (every request gets a response). Partitions are unavoidable, so the real choice is whether to favor C or A when one happens. CP systems like HBase, or strict quorum configurations, reject some requests rather than return wrong data; AP systems like Cassandra or DynamoDB by default keep serving, possibly stale data. One important caveat: CAP only covers partitions; in normal operation there's still a latency versus consistency trade-off, which is what PACELC adds. Many systems let you tune consistency per query, so the choice can vary by operation.
:::

</details>

<details>
<summary>Q3. "MongoDB không có schema nên phát triển nhanh hơn" có đúng không? / "MongoDB has no schema so development is faster": true?</summary>

:::vi
Đúng một phần ở giai đoạn đầu: thêm trường không cần migration. Nhưng schema không biến mất, nó chuyển từ database vào code ứng dụng. Theo thời gian sẽ có nhiều phiên bản document cùng tồn tại, mọi chỗ đọc dữ liệu phải xử lý trường thiếu hoặc khác kiểu, và database không còn bảo vệ tính toàn vẹn cho bạn. Ngoài ra mô hình document đòi hỏi thiết kế theo mẫu truy cập ngay từ đầu, nên khi yêu cầu thay đổi có thể phải tái cấu trúc dữ liệu. Thực tế tốt là vẫn định nghĩa schema: dùng schema validation của MongoDB, hoặc Mongoose/Zod ở ứng dụng, và có chiến lược migration dữ liệu.
:::
:::en
Partly, early on: adding a field needs no migration. But the schema doesn't disappear; it moves from the database into application code. Over time, multiple document versions coexist, every read path must handle missing or differently typed fields, and the database no longer protects integrity for you. The document model also demands access-pattern-driven design up front, so changing requirements can force data restructuring. Good practice is to still define a schema: MongoDB schema validation, or Mongoose/Zod in the app, plus a data migration strategy.
:::

</details>

<details>
<summary>Q4. Hệ thống chat cần lưu hàng tỷ tin nhắn. Bạn chọn database nào? / A chat system must store billions of messages. Which database?</summary>

:::vi
Mẫu truy cập chính rất rõ: ghi tin nhắn mới liên tục, và đọc tin nhắn gần nhất của một cuộc hội thoại theo thời gian, gần như không cần JOIN hay truy vấn tùy ý. Đó là bài toán hợp với wide-column như Cassandra hay ScyllaDB: partition key là `conversation_id`, có thể kèm khoảng thời gian để partition không phình quá lớn, clustering key là thời gian hoặc message id giảm dần, nên đọc trang mới nhất là đọc tuần tự trong một partition, và ghi scale ngang bằng cách thêm node. Thông tin người dùng, danh sách thành viên nhóm, thanh toán thì tôi vẫn để trong PostgreSQL vì có quan hệ và cần transaction. Tìm kiếm trong tin nhắn thì dùng Elasticsearch. Nhưng nếu quy mô thực tế còn nhỏ, PostgreSQL với index `(conversation_id, created_at)` và phân vùng bảng theo thời gian vẫn là lựa chọn đơn giản hơn để bắt đầu.
:::
:::en
The main access pattern is clear: constant writes of new messages, and reading a conversation's latest messages by time, with almost no JOINs or ad-hoc queries. That suits a wide-column store like Cassandra or ScyllaDB: partition key `conversation_id`, possibly bucketed by time so partitions don't grow too large, clustering key time or message id descending, so reading the latest page is a sequential read within one partition, and writes scale horizontally by adding nodes. User data, group membership and billing I'd still keep in PostgreSQL, since they're relational and need transactions. Message search would go to Elasticsearch. But if the actual scale is still small, PostgreSQL with a `(conversation_id, created_at)` index and time-based table partitioning is a simpler place to start.
:::

</details>

<details>
<summary>Q5. PostgreSQL có JSONB rồi thì còn cần MongoDB không? / PostgreSQL has JSONB, so do you still need MongoDB?</summary>

:::vi
Với nhiều ứng dụng thì không. `JSONB` cho phép lưu dữ liệu bán cấu trúc ngay cạnh dữ liệu quan hệ, có GIN index để truy vấn bên trong, và vẫn có transaction, JOIN, constraint. Cách phổ biến là để các cột cốt lõi thành cột bình thường và phần thuộc tính linh hoạt, như thuộc tính sản phẩm khác nhau theo danh mục, vào một cột `JSONB`. MongoDB vẫn có lợi thế khi toàn bộ mô hình là document, cần sharding tích hợp sẵn để scale ngang, hoặc team đã quen hệ sinh thái của nó. Tôi sẽ cân nhắc theo nhu cầu scale và mức độ quan hệ của dữ liệu, chứ không theo việc dữ liệu có dạng JSON hay không.
:::
:::en
For many applications, no. `JSONB` stores semi-structured data right next to relational data, with GIN indexes for querying inside it, while keeping transactions, JOINs and constraints. A common pattern is regular columns for core fields and a `JSONB` column for flexible attributes, like product attributes that vary by category. MongoDB still has an edge when the whole model is document-shaped, when you need built-in sharding to scale horizontally, or when the team already knows its ecosystem. I'd decide based on scaling needs and how relational the data is, not on whether the data looks like JSON.
:::

</details>

:::vi
## 9. Tóm tắt

- Câu hỏi thực sự là hình dạng dữ liệu, mẫu truy vấn, yêu cầu tính đúng đắn và quy mô.
- SQL: schema chặt, JOIN và truy vấn tùy ý, transaction ACID, toàn vẹn dữ liệu; scale ghi ngang cần sharding.
- NoSQL gồm bốn họ khác nhau: document, key-value, wide-column, graph; mỗi họ tối ưu cho một kiểu truy cập.
- NoSQL thường thiết kế theo mẫu truy cập, thiên về scale ngang và có thể đánh đổi consistency (CAP, PACELC).
- Mặc định chọn PostgreSQL; dùng NoSQL cho nhu cầu cụ thể, thường bên cạnh SQL (polyglot persistence).
- "Schemaless" nghĩa là schema nằm trong code; vẫn cần validate và chiến lược migration.
:::
:::en
## 9. Summary

- The real question is data shape, query patterns, correctness requirements and scale.
- SQL: strict schemas, JOINs and ad-hoc queries, ACID transactions, integrity; horizontal write scaling needs sharding.
- NoSQL is four different families: document, key-value, wide-column, graph, each optimized for an access style.
- NoSQL is usually designed around access patterns, favors horizontal scaling and may trade consistency (CAP, PACELC).
- Default to PostgreSQL; use NoSQL for specific needs, usually alongside SQL (polyglot persistence).
- "Schemaless" means the schema lives in code; you still need validation and a migration strategy.
:::
