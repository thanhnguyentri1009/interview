---
title_vi: "Mô hình hóa dữ liệu NoSQL: MongoDB, Redis"
title_en: "NoSQL data modeling: MongoDB, Redis"
summary_vi: Với SQL bạn chuẩn hóa dữ liệu trước rồi viết query sau; với NoSQL bạn bắt đầu từ query rồi thiết kế dữ liệu theo nó. Bài này giải thích vì sao "một lần đọc" quan trọng (lưu trữ, multikey index, sharding), embed vs reference và các pattern MongoDB, rồi bên trong Redis (một luồng thực thi, sorted set, HyperLogLog, hash slot) để chọn cấu trúc cho từng bài toán.
summary_en: With SQL you normalize first and write queries later; with NoSQL you start from the queries and shape the data around them. This explains why "one read" matters (storage, multikey indexes, sharding), embedding vs referencing and MongoDB patterns, then Redis internals (single-threaded execution, sorted sets, HyperLogLog, hash slots) for choosing a structure per problem.
tags: nosql, mongodb, redis, data-modeling, database, interview
---

:::vi
## 1. Tư duy ngược với SQL: thiết kế theo access pattern

Với database quan hệ, quy trình quen thuộc là: xác định thực thể, chuẩn hóa để mỗi dữ liệu chỉ nằm một chỗ (xem [Thiết kế CSDL và chuẩn hóa](#/backend/fresher/db-normalization)), rồi dùng `JOIN` để ghép lại theo bất kỳ cách nào cần. Schema độc lập với query.

Với NoSQL, quy trình đảo ngược: **liệt kê các access pattern trước** (màn hình nào cần dữ liệu gì, query nào chạy nhiều nhất, tỉ lệ đọc/ghi), rồi thiết kế dữ liệu sao cho query quan trọng nhất đọc được bằng **một lần truy cập**. Lý do là các hệ NoSQL hạn chế hoặc không có `JOIN` hiệu quả, và được thiết kế để scale ngang bằng cách chia dữ liệu ra nhiều máy; một query phải gom dữ liệu từ nhiều máy là query đắt.

Hệ quả: **trùng lặp dữ liệu (denormalization) là bình thường**, thậm chí là chủ đích. Đổi lại, bạn phải chấp nhận việc cập nhật dữ liệu trùng lặp ở nhiều chỗ.

Bài này tập trung vào cách **mô hình hóa** trong hai hệ phổ biến nhất. Câu hỏi "khi nào chọn SQL, khi nào chọn NoSQL" được bàn ở [SQL vs NoSQL](#/backend/middle/sql-vs-nosql).
:::
:::en
## 1. The opposite of SQL: design for access patterns

With a relational database the familiar process is: identify entities, normalize so each fact lives in one place (see [Database design and normalization](#/backend/fresher/db-normalization)), then use `JOIN` to combine them however needed. The schema is independent of the queries.

With NoSQL the process is reversed: **list the access patterns first** (which screen needs what data, which queries run most, the read/write ratio), then shape the data so the most important queries are answered in **one access**. The reason: NoSQL systems limit or lack efficient `JOIN`s, and are designed to scale horizontally by spreading data across machines; a query that gathers data from many machines is expensive.

The consequence: **duplicating data (denormalization) is normal**, even intentional. In exchange, you accept updating duplicated data in several places.

This article focuses on **modeling** in the two most common systems. The question "when to choose SQL vs NoSQL" is covered in [SQL vs NoSQL](#/backend/middle/sql-vs-nosql).
:::

:::vi
## 2. MongoDB: embed hay reference?

MongoDB lưu **document** (dạng BSON, giống JSON) trong **collection**. Quyết định thiết kế quan trọng nhất là: dữ liệu liên quan nên **nhúng (embed)** vào trong document cha, hay để ở collection riêng và **tham chiếu (reference)** bằng ID?

**Embed khi:**
- Quan hệ "chứa đựng" hoặc một-ít (one-to-few): địa chỉ của user, các dòng trong đơn hàng.
- Dữ liệu con luôn được đọc cùng cha.
- Dữ liệu con không bị truy vấn độc lập và không bị chia sẻ giữa nhiều cha.
- Số lượng con **có giới hạn**.

**Reference khi:**
- Quan hệ một-rất-nhiều không giới hạn (one-to-squillions): log của một máy chủ, comment của một bài viral.
- Quan hệ nhiều-nhiều: sinh viên và khóa học.
- Dữ liệu con được truy vấn độc lập hoặc thay đổi thường xuyên.
- Dữ liệu được nhiều document dùng chung (thông tin sản phẩm trong nhiều đơn hàng).

Hai giới hạn kỹ thuật quyết định ranh giới: document tối đa **16MB**, và mảng tăng trưởng không giới hạn khiến document phình to, mỗi lần cập nhật nặng hơn, index trên mảng (multikey index) lớn dần. Quy tắc thực tế: **không bao giờ để một mảng tăng không giới hạn**.

Một điểm tinh tế: thao tác trên **một document là atomic**. Nhúng dữ liệu cần thay đổi cùng nhau vào một document giúp bạn có tính nhất quán mà không cần transaction. MongoDB có hỗ trợ transaction nhiều document (từ bản 4.0 cho replica set), nhưng chúng tốn kém hơn, và việc phải dùng nhiều thường là dấu hiệu mô hình chưa hợp.
:::
:::en
## 2. MongoDB: embed or reference?

MongoDB stores **documents** (BSON, JSON-like) in **collections**. The most important design decision: should related data be **embedded** inside the parent document, or live in its own collection and be **referenced** by ID?

**Embed when:**
- It's a "containment" or one-to-few relationship: a user's addresses, the line items of an order.
- The child data is always read with the parent.
- The child isn't queried on its own and isn't shared between parents.
- The number of children is **bounded**.

**Reference when:**
- It's an unbounded one-to-many (one-to-squillions): a server's logs, the comments on a viral post.
- It's many-to-many: students and courses.
- The child is queried independently or changes often.
- The data is shared by many documents (product info used by many orders).

Two technical limits set the boundary: a document can be at most **16MB**, and an unbounded array bloats the document, making every update heavier and array indexes (multikey indexes) ever larger. The practical rule: **never let an array grow without bound**.

A subtle point: operations on **a single document are atomic**. Embedding data that must change together in one document gives you consistency without a transaction. MongoDB supports multi-document transactions (since 4.0 for replica sets), but they cost more, and needing them often is a sign the model doesn't fit.
:::

```js
// Order: line items EMBEDDED (bounded, always read together, a snapshot in time)
// Customer: REFERENCED by id, plus a few duplicated fields for display
{
  _id: ObjectId("..."),
  orderNo: "ORD-2026-000123",
  customerId: ObjectId("..."),
  customerName: "Nguyen Van An",        // duplicated: the name at order time
  status: "paid",
  items: [
    { productId: ObjectId("..."), name: "Keyboard", price: 890000, qty: 1 },
    { productId: ObjectId("..."), name: "Mouse",    price: 350000, qty: 2 }
  ],
  total: 1590000,
  createdAt: ISODate("2026-12-28T03:00:00Z")
}
```

:::vi
Chú ý: tên và giá sản phẩm được **sao chép** vào đơn hàng. Đây không phải lười chuẩn hóa mà là đúng nghiệp vụ: đơn hàng phải ghi lại giá **tại thời điểm mua**, dù sau này sản phẩm đổi giá. Khi quyết định trùng lặp dữ liệu, hãy hỏi: dữ liệu này có cần cập nhật theo bản gốc không? Nếu là snapshot lịch sử thì trùng lặp là đúng; nếu cần luôn mới nhất (ảnh đại diện của user hiển thị cạnh comment) thì phải có cơ chế cập nhật, hoặc chấp nhận lệch.
:::
:::en
Note that the product name and price are **copied** into the order. That's not lazy normalization but correct business logic: an order must record the price **at the time of purchase**, even if the product's price changes later. When deciding to duplicate data, ask: must this copy follow the original? If it's a historical snapshot, duplication is correct; if it must always be current (a user's avatar shown next to their comments), you need an update mechanism, or you accept staleness.
:::

:::vi
### Bên trong: vì sao "một lần đọc" quan trọng đến vậy

Lời khuyên "thiết kế để query quan trọng đọc trong một lần" nghe như khẩu hiệu. Nó có lý do kỹ thuật cụ thể ở ba tầng.

**Tầng lưu trữ.** Storage engine mặc định của MongoDB là WiredTiger. Mỗi document được lưu thành một khối BSON liền nhau, tìm theo `_id` (hoặc theo index phụ trỏ về document). Đọc một document nghĩa là: đi cây index tới khóa, lấy khối BSON, xong. Không có bước "ghép" như `JOIN`. Nếu trang chính cần dữ liệu từ bốn collection, server phải đi bốn cây index và đọc bốn nhóm khối, hoặc ứng dụng phải gọi bốn lần qua mạng.

**Tầng cập nhật.** WiredTiger không sửa document tại chỗ trên đĩa: khi dữ liệu được ghi xuống, document được ghi lại dạng nguyên khối. Hệ quả: sửa một trường nhỏ trong một document 2MB tốn hơn hẳn sửa trong document 2KB. Thêm vào đó, index trên một trường mảng là **multikey index**: mỗi phần tử của mảng là một entry riêng trong index. Một bài viết nhúng 50.000 comment, có index trên `comments.userId`, nghĩa là 50.000 entry index chỉ cho một document. Đó là lý do kỹ thuật đằng sau quy tắc "không để mảng tăng vô hạn", không chỉ vì giới hạn 16MB.

**Tầng phân tán.** Khi dữ liệu lớn, MongoDB chia collection ra nhiều **shard** theo **shard key**. Router (`mongos`) nhìn điều kiện query:
1. Nếu query có shard key (ví dụ `{ customerId: X }` với shard key là `customerId`), router biết chính xác shard nào giữ dữ liệu và gửi **chỉ tới shard đó** (targeted query).
2. Nếu không có, router phải gửi tới **mọi shard** rồi gộp kết quả (scatter-gather). Độ trễ bằng shard chậm nhất, và tải tăng theo số shard.
3. `$lookup` giữa hai collection phân tán có thể phải lấy dữ liệu chéo shard, đắt hơn nữa.

Vì vậy access pattern quyết định cả cách nhúng lẫn shard key. Sơ đồ dưới đây cho thấy hai đường đi của cùng một collection `orders` được shard theo `customerId`.
:::
:::en
### Underneath: why "one read" matters so much

The advice "design so the important query is one read" sounds like a slogan. It has concrete technical reasons at three layers.

**Storage.** MongoDB's default storage engine is WiredTiger. Each document is stored as one contiguous BSON block, found by `_id` (or via a secondary index pointing to the document). Reading a document means: walk the index tree to the key, fetch the BSON block, done. There's no "assembly" step like a `JOIN`. If the main screen needs data from four collections, the server walks four index trees and reads four sets of blocks, or the app makes four network round trips.

**Updates.** WiredTiger doesn't modify documents in place on disk: when data is written out, the document is written as a whole. Consequence: changing a small field in a 2MB document costs far more than in a 2KB one. On top of that, an index on an array field is a **multikey index**: every array element is a separate index entry. A post embedding 50,000 comments with an index on `comments.userId` means 50,000 index entries for a single document. That's the technical reason behind "never let an array grow unbounded", not just the 16MB limit.

**Distribution.** When data grows, MongoDB splits a collection across **shards** by a **shard key**. The router (`mongos`) looks at the query's conditions:
1. If the query includes the shard key (e.g. `{ customerId: X }` with shard key `customerId`), the router knows exactly which shard holds the data and sends it **only there** (a targeted query).
2. If not, it must send the query to **every shard** and merge the results (scatter-gather). Latency equals the slowest shard, and load grows with the number of shards.
3. A `$lookup` between two sharded collections may have to pull data across shards, which is more expensive still.

So access patterns decide both embedding and the shard key. The diagram below shows the two paths for the same `orders` collection sharded by `customerId`.
:::

```mermaid
flowchart TD
    Q1["find customerId = 42"] --> R["mongos router"]
    Q2["find status = paid"] --> R
    R -- "shard key present: targeted" --> S2["Shard B holds customerId 42"]
    R -. "no shard key: scatter" .-> S1["Shard A"]
    R -. "no shard key: scatter" .-> S2
    R -. "no shard key: scatter" .-> S3["Shard C"]
    S1 -.-> M["Merge results at router"]
    S2 -.-> M
    S3 -.-> M
```

:::vi
**So sánh bằng số lần truy cập.** Trang bài viết ở mục 5 cần: bài viết, tác giả, số like, 3 comment mới nhất. Đếm số lần đọc mỗi lần mở trang:

| Thiết kế | Thao tác khi mở trang | Số lần đọc | Chi phí khi ghi |
|---|---|---|---|
| Chuẩn hóa kiểu SQL (4 collection) | đọc post, đọc user, đếm likes, query 3 comment | 4 (hoặc 1 aggregation với 3 `$lookup`) | rẻ: mỗi dữ liệu một chỗ |
| Nhúng tất cả comment vào post | đọc post | 1 | đắt dần: document phình, multikey index lớn |
| Extended reference + computed + subset | đọc post (có sẵn author, likeCount, recentComments) | 1 | thêm comment = 1 insert vào `comments` + 1 `$push/$slice` vào post; đổi tên user = cập nhật nhiều post |

Dòng thứ ba là điểm cân bằng: đọc một lần như dòng hai, nhưng document có kích thước giới hạn. Cái giá được dời sang thao tác ghi hiếm (đổi tên user), đúng với tỷ lệ đọc/ghi của mạng xã hội.
:::
:::en
**Comparing by number of accesses.** The post page in section 5 needs: the post, its author, the like count, the latest 3 comments. Count the reads per page view:

| Design | Operations per page view | Reads | Cost on write |
|---|---|---|---|
| SQL-style normalized (4 collections) | read post, read user, count likes, query 3 comments | 4 (or 1 aggregation with 3 `$lookup`s) | cheap: each fact lives in one place |
| Embed every comment in the post | read post | 1 | grows over time: the document bloats, the multikey index grows |
| Extended reference + computed + subset | read post (author, likeCount, recentComments already inside) | 1 | add comment = 1 insert into `comments` + 1 `$push/$slice` on the post; rename a user = update many posts |

The third row is the balance point: one read like the second row, but with a bounded document. The cost moves to a rare write (renaming a user), matching a social network's read/write ratio.
:::

:::vi
## 3. Các pattern mô hình hóa MongoDB phổ biến

- **Subset pattern:** document sản phẩm nhúng **10 review mới nhất** để hiển thị trang chi tiết; toàn bộ review nằm ở collection riêng. Trang chi tiết chỉ cần một lần đọc, mà document không phình vô hạn.
- **Bucket pattern:** dữ liệu chuỗi thời gian (cảm biến gửi số liệu mỗi giây). Thay vì một document cho mỗi lần đo (hàng tỉ document nhỏ, index khổng lồ), gom các lần đo của **một cảm biến trong một giờ** vào một document có mảng giới hạn. Ít document hơn, index nhỏ hơn, đọc theo khoảng thời gian nhanh hơn. (MongoDB từ bản 5.0 có **time series collection** tự làm việc này.)
- **Computed pattern:** lưu sẵn giá trị tổng hợp (số like, điểm trung bình) và cập nhật khi ghi bằng `$inc`, thay vì đếm lại mỗi lần đọc.
- **Extended reference:** sao chép vài trường hay dùng của document được tham chiếu (tên, ảnh khách hàng) vào document chính để tránh lookup.
- **Outlier pattern:** đa số bài viết có vài chục comment nhúng được, nhưng vài bài viral có hàng triệu. Đánh dấu `hasOverflow: true` cho bài ngoại lệ và lưu phần dư ở collection riêng, thay vì thiết kế cả hệ thống cho trường hợp hiếm.
- **Polymorphic pattern:** một collection chứa nhiều loại document có hình dạng khác nhau nhưng được truy vấn cùng nhau (sản phẩm điện tử và sách trong cùng catalog), phân biệt bằng trường `type`.

**Schema linh hoạt không có nghĩa là không có schema.** Schema chỉ dời từ database sang code. Nên dùng **JSON Schema validation** của MongoDB (`$jsonSchema` trong `validator` của collection) hoặc validate ở tầng ứng dụng, và có trường `schemaVersion` để migration dần dần các document cũ.
:::
:::en
## 3. Common MongoDB modeling patterns

- **Subset pattern:** the product document embeds the **10 latest reviews** for the detail page; all reviews live in a separate collection. The detail page needs one read, and the document doesn't grow unboundedly.
- **Bucket pattern:** time-series data (a sensor reporting every second). Instead of one document per reading (billions of tiny documents, huge indexes), group **one sensor's readings for one hour** into a document with a bounded array. Fewer documents, smaller indexes, faster time-range reads. (MongoDB 5.0+ has **time series collections** that do this for you.)
- **Computed pattern:** store aggregates (like counts, average ratings) and update them on write with `$inc`, rather than recounting on every read.
- **Extended reference:** copy a few frequently used fields of a referenced document (customer name, avatar) into the main document to avoid lookups.
- **Outlier pattern:** most posts have a few dozen comments that can be embedded, but a few viral ones have millions. Flag outliers with `hasOverflow: true` and store the overflow in a separate collection, instead of designing the whole system for the rare case.
- **Polymorphic pattern:** one collection holds documents of different shapes that are queried together (electronics and books in one catalog), distinguished by a `type` field.

**Flexible schema doesn't mean no schema.** The schema just moves from the database into code. Use MongoDB's **JSON Schema validation** (`$jsonSchema` in the collection's `validator`) or validate in the application, and keep a `schemaVersion` field to migrate old documents gradually.
:::

```js
// Index design follows the same rules as SQL composite indexes.
// MongoDB's guideline is ESR: Equality fields, then Sort fields, then Range fields.
db.orders.createIndex({ customerId: 1, createdAt: -1 })

// Served by the index: equality on customerId, sort on createdAt
db.orders.find({ customerId: id }).sort({ createdAt: -1 }).limit(20)

// Atomic in-place updates on one document: no read-modify-write in the app
db.products.updateOne(
  { _id: productId, stock: { $gte: 1 } },
  { $inc: { stock: -1, soldCount: 1 } }
)

// Subset pattern: push a new review, keep only the latest 10 embedded
db.products.updateOne(
  { _id: productId },
  { $push: { recentReviews: { $each: [review], $sort: { createdAt: -1 }, $slice: 10 } } }
)

// $lookup exists (a left outer join) but is costly at scale; prefer it for
// occasional or admin queries, not for the hot path.
```

:::vi
## 4. Redis: chọn cấu trúc dữ liệu theo bài toán

Redis là kho key-value **trong bộ nhớ**, nhưng giá trị không chỉ là chuỗi. Sức mạnh của Redis nằm ở các **cấu trúc dữ liệu** có thao tác atomic phía server. "Mô hình hóa" trong Redis là chọn đúng cấu trúc và thiết kế key.

- **String:** cache JSON, counter (`INCR`), lock (`SET key val NX EX 10`).
- **Hash:** một object nhiều trường (`HSET user:42 name An plan pro`). Đọc/ghi từng trường không cần serialize cả object. Với hash nhỏ, Redis dùng encoding nén, tiết kiệm bộ nhớ hơn nhiều key string riêng.
- **List:** hàng đợi đơn giản (`LPUSH` + `BRPOP`), danh sách N mục mới nhất (`LPUSH` + `LTRIM`).
- **Set:** tập không trùng: tag, danh sách người đã like; phép giao/hợp (`SINTER` để tìm bạn chung).
- **Sorted set (ZSET):** phần tử kèm **score**, luôn được sắp xếp, thao tác O(log n). Đây là cấu trúc đa năng nhất: bảng xếp hạng (`ZINCRBY`, `ZREVRANGE`), timeline theo thời gian (score = timestamp), sliding window rate limit, hàng đợi job theo thời gian chạy.
- **Stream:** log chỉ ghi thêm với consumer group, phù hợp làm message queue nhẹ có xác nhận (`XADD`, `XREADGROUP`, `XACK`).
- **Bitmap / HyperLogLog:** bitmap để đánh dấu "user X đã đăng nhập ngày Y" với 1 bit mỗi user; HyperLogLog đếm số phần tử **khác nhau xấp xỉ** (unique visitor) với bộ nhớ cố định rất nhỏ, đánh đổi sai số nhỏ.
- **Geo:** lưu tọa độ và tìm điểm trong bán kính (bên dưới là sorted set).

**Thiết kế key:** dùng quy ước có dấu `:` như `user:42:profile`, `post:99:likes`. Luôn nghĩ tới TTL. Trong Redis Cluster, key được chia vào các slot theo hash; các thao tác nhiều key (`MGET`, transaction, Lua script) chỉ chạy được khi các key nằm cùng slot. Dùng **hash tag** `{...}`: `cart:{42}:items` và `cart:{42}:meta` sẽ cùng slot vì chỉ phần trong ngoặc nhọn được hash.

**Bền vững:** Redis có RDB (snapshot định kỳ) và AOF (ghi log từng lệnh, với `appendfsync everysec` có thể mất khoảng một giây dữ liệu khi crash). Redis có thể là nơi lưu chính cho một số dữ liệu, nhưng phải hiểu rõ mức độ mất mát chấp nhận được và RAM là giới hạn cứng.
:::
:::en
## 4. Redis: choose the data structure for the problem

Redis is an **in-memory** key-value store, but values aren't just strings. Its power lies in **data structures** with atomic server-side operations. "Modeling" in Redis means picking the right structure and designing keys.

- **String:** cached JSON, counters (`INCR`), locks (`SET key val NX EX 10`).
- **Hash:** an object with fields (`HSET user:42 name An plan pro`). Read/write individual fields without serializing the whole object. Small hashes use a compact encoding, much more memory-efficient than many separate string keys.
- **List:** simple queues (`LPUSH` + `BRPOP`), the N most recent items (`LPUSH` + `LTRIM`).
- **Set:** unique members: tags, who liked a post; intersections/unions (`SINTER` for mutual friends).
- **Sorted set (ZSET):** members with a **score**, always sorted, O(log n) operations. The most versatile structure: leaderboards (`ZINCRBY`, `ZREVRANGE`), time-ordered timelines (score = timestamp), sliding-window rate limits, job queues by run time.
- **Stream:** an append-only log with consumer groups, good as a lightweight message queue with acknowledgements (`XADD`, `XREADGROUP`, `XACK`).
- **Bitmap / HyperLogLog:** bitmaps mark "user X logged in on day Y" with 1 bit per user; HyperLogLog counts **approximate distinct** elements (unique visitors) in a small fixed amount of memory, trading a small error.
- **Geo:** store coordinates and find points within a radius (a sorted set underneath).

**Key design:** use a `:`-separated convention like `user:42:profile`, `post:99:likes`. Always think about TTLs. In Redis Cluster keys are hashed into slots; multi-key operations (`MGET`, transactions, Lua scripts) only work when all keys share a slot. Use **hash tags** `{...}`: `cart:{42}:items` and `cart:{42}:meta` land in the same slot because only the part inside braces is hashed.

**Durability:** Redis has RDB (periodic snapshots) and AOF (logging every write; with `appendfsync everysec` a crash can lose about a second of data). Redis can be the primary store for some data, but understand the acceptable loss and remember RAM is a hard limit.
:::

```bash
# Leaderboard: sorted set, score = points
ZINCRBY game:2026:leaderboard 50 "user:42"
ZREVRANGE game:2026:leaderboard 0 9 WITHSCORES   # top 10
ZREVRANK  game:2026:leaderboard "user:42"        # my rank (0-based)

# User session as a hash with expiry
HSET session:abc123 userId 42 role admin
EXPIRE session:abc123 1800

# "Latest 100 notifications" per user, bounded list
LPUSH notif:42 '{"type":"like","postId":99}'
LTRIM notif:42 0 99

# Daily active users: 1 bit per user id; 10 million users ≈ 1.25 MB per day
SETBIT dau:2026-12-28 42 1
BITCOUNT dau:2026-12-28

# Approximate unique visitors per page in fixed small memory
PFADD uv:page:home "visitor-a" "visitor-b"
PFCOUNT uv:page:home
```

:::vi
### Bên trong Redis: vì sao thao tác atomic và nhanh

**Một luồng thực thi lệnh.** Redis xử lý lệnh của mọi client trên **một luồng chính** (các bản mới có thể dùng thêm luồng cho I/O mạng, nhưng việc thực thi lệnh vẫn tuần tự). Mỗi lệnh chạy trọn vẹn trước khi lệnh tiếp theo bắt đầu. Đây là lý do `INCR`, `ZINCRBY`, `SET NX` là atomic mà không cần khóa: hai client gửi `INCR` cùng lúc thì một cái chạy trước, cái kia chạy sau và thấy giá trị mới. Mặt trái cũng từ đó mà ra: một lệnh chạy lâu (`KEYS *` duyệt mọi key, `SMEMBERS` trên set hàng triệu phần tử, xóa một big key) **chặn tất cả client khác** trong lúc chạy. Dùng `SCAN` để duyệt theo từng đợt nhỏ và `UNLINK` để xóa key lớn ở nền.

**Sorted set bên trong.** Khi nhỏ, sorted set được lưu dạng mảng nén (listpack) cho tiết kiệm bộ nhớ. Khi vượt ngưỡng cấu hình, nó chuyển sang cặp cấu trúc: một **hash table** ánh xạ member sang score, và một **skip list** sắp theo score. Theo dõi `ZINCRBY lb 50 user:42`:
1. Tra hash table lấy score hiện tại của `user:42`: O(1).
2. Xóa node cũ khỏi skip list và chèn lại ở vị trí của score mới: O(log n), vì skip list có nhiều tầng "đường cao tốc" cho phép nhảy cóc.
3. Cập nhật score trong hash table.

`ZREVRANK` cũng O(log n) vì mỗi liên kết trong skip list lưu thêm "độ dài nhảy" (span); cộng các span trên đường đi là ra thứ hạng mà không phải đếm từng phần tử. Đó là lý do một bảng xếp hạng hàng triệu người vẫn trả thứ hạng tức thì.

**HyperLogLog bên trong.** Làm sao đếm phần tử khác nhau với bộ nhớ cố định khoảng 12KB?
1. Băm mỗi phần tử thành một chuỗi bit ngẫu nhiên đều.
2. Dùng 14 bit đầu chọn một trong 16.384 **thanh ghi**.
3. Ở các bit còn lại, đếm số bit 0 liên tiếp ở đầu. Chuỗi có k số 0 đầu xuất hiện với xác suất khoảng 1/2^(k+1), nên thấy một chuỗi có nhiều số 0 đầu là dấu hiệu đã gặp nhiều phần tử khác nhau.
4. Mỗi thanh ghi chỉ giữ **giá trị lớn nhất** từng thấy. Phần tử trùng cho cùng hash nên không làm thay đổi gì: đó là cách nó "bỏ trùng" mà không lưu phần tử.
5. `PFCOUNT` kết hợp 16.384 thanh ghi bằng trung bình điều hòa và các hiệu chỉnh để ra ước lượng, sai số chuẩn khoảng 0,81%.

16.384 thanh ghi × 6 bit ≈ 12KB, không phụ thuộc có bao nhiêu phần tử. `PFMERGE` chỉ là lấy max từng thanh ghi, nên gộp theo tuần hay theo nhóm trang rất rẻ.

**Redis Cluster chia key thế nào.** Có 16.384 **hash slot**. Slot của một key là `CRC16(key) mod 16384`, và mỗi node giữ một dải slot. Nếu key có hash tag `{...}`, chỉ phần trong ngoặc được băm. Client hỏi node bất kỳ; nếu key không thuộc node đó, node trả lỗi `MOVED` kèm địa chỉ đúng, và client thông minh ghi nhớ bản đồ slot để lần sau gửi thẳng.
:::
:::en
### Inside Redis: why operations are atomic and fast

**One command-execution thread.** Redis executes every client's commands on **one main thread** (newer versions can use extra threads for network I/O, but command execution stays sequential). Each command runs to completion before the next starts. That's why `INCR`, `ZINCRBY` and `SET NX` are atomic without locks: when two clients send `INCR` at once, one runs first and the other runs after and sees the new value. The downside comes from the same place: a slow command (`KEYS *` walking every key, `SMEMBERS` on a set with millions of members, deleting a big key) **blocks every other client** while it runs. Use `SCAN` to iterate in small batches and `UNLINK` to delete big keys in the background.

**Sorted sets inside.** When small, a sorted set is stored as a compact array (listpack) to save memory. Past a configured threshold it switches to a pair of structures: a **hash table** mapping member to score, and a **skip list** ordered by score. Follow `ZINCRBY lb 50 user:42`:
1. Look up `user:42`'s current score in the hash table: O(1).
2. Remove the old node from the skip list and re-insert it at the new score's position: O(log n), since the skip list has several "express lane" levels that let it jump ahead.
3. Update the score in the hash table.

`ZREVRANK` is also O(log n) because each skip-list link also stores its "jump length" (span); summing spans along the search path gives the rank without counting elements one by one. That's why a leaderboard of millions still returns a rank instantly.

**HyperLogLog inside.** How do you count distinct elements in a fixed ~12KB?
1. Hash each element into a uniformly random bit string.
2. Use the first 14 bits to pick one of 16,384 **registers**.
3. In the remaining bits, count the leading zeros. A string with k leading zeros appears with probability about 1/2^(k+1), so seeing one with many leading zeros signals many distinct elements.
4. Each register keeps only **the largest value seen**. A duplicate element produces the same hash and changes nothing: that's how it "deduplicates" without storing elements.
5. `PFCOUNT` combines the 16,384 registers with a harmonic mean plus corrections to produce an estimate, with a standard error of about 0.81%.

16,384 registers × 6 bits ≈ 12KB, regardless of how many elements. `PFMERGE` is just a per-register max, so merging by week or page group is cheap.

**How Redis Cluster splits keys.** There are 16,384 **hash slots**. A key's slot is `CRC16(key) mod 16384`, and each node owns a range of slots. If the key has a `{...}` hash tag, only the part inside the braces is hashed. A client may ask any node; if the key isn't on that node, it replies `MOVED` with the right address, and smart clients cache the slot map to go direct next time.
:::

```mermaid
sequenceDiagram
    participant A as Client A
    participant R as Redis main thread
    participant B as Client B
    A->>R: ZINCRBY lb 50 user:42
    B->>R: ZREVRANK lb user:42
    Note over R: commands queue up, executed one at a time
    R->>R: hash lookup O(1), skip list reinsert O(log n)
    R-->>A: new score 1250
    R->>R: walk skip list summing spans O(log n)
    R-->>B: rank 17, already sees the new score
    Note over A,B: No locks needed. A slow command here would block both.
```

```mermaid
flowchart LR
    E["PFADD visitor-a"] --> H["64-bit hash"]
    H --> IDX["first 14 bits pick register 9123"]
    H --> Z["remaining bits: count leading zeros + 1 = 4"]
    IDX --> REG["register 9123 = max(old, 4)"]
    Z --> REG
    REG --> C["PFCOUNT: harmonic mean of 16384 registers, about 0.81 percent error"]
```

:::vi
## 5. Thực tế: một ví dụ thiết kế hoàn chỉnh

Bài toán: mạng xã hội nhỏ, màn hình chính là "trang bài viết": bài viết, tác giả, số like, 3 comment mới nhất, và người xem đã like chưa.

**Access pattern:** (1) đọc trang bài viết, rất nhiều; (2) thêm comment; (3) like/unlike; (4) xem toàn bộ comment có phân trang, ít hơn.

**Thiết kế MongoDB:**
- `posts`: nội dung, `author: { id, name, avatar }` (extended reference), `likeCount` (computed), `recentComments` tối đa 3 phần tử (subset).
- `comments`: collection riêng, index `{ postId: 1, createdAt: -1 }` cho phân trang.
- Đổi tên user thì cập nhật bất đồng bộ bằng job hoặc chấp nhận lệch một thời gian; đây là cái giá của trùng lặp, cần nói rõ khi thiết kế.

**Thêm Redis:** `SET post:99:likers` để kiểm tra "đã like chưa" bằng `SISMEMBER` O(1) và chống like trùng; counter like ghi vào Redis rồi đồng bộ định kỳ về MongoDB nếu lượng like rất lớn.

Bài học: một hệ thống thật thường kết hợp nhiều loại store, mỗi loại cho access pattern nó giỏi nhất (gọi là **polyglot persistence**). Cái giá là phải đồng bộ dữ liệu giữa chúng và vận hành nhiều hệ thống hơn.
:::
:::en
## 5. In practice: a complete design example

The problem: a small social network whose main screen is the "post page": the post, its author, like count, 3 latest comments, and whether the viewer has liked it.

**Access patterns:** (1) read the post page, very frequent; (2) add a comment; (3) like/unlike; (4) browse all comments with pagination, less frequent.

**MongoDB design:**
- `posts`: content, `author: { id, name, avatar }` (extended reference), `likeCount` (computed), `recentComments` with at most 3 entries (subset).
- `comments`: a separate collection, index `{ postId: 1, createdAt: -1 }` for pagination.
- When a user renames themselves, update copies asynchronously with a job, or accept staleness for a while; that's the cost of duplication, and you should state it explicitly in the design.

**Add Redis:** a `SET post:99:likers` to check "already liked?" with O(1) `SISMEMBER` and prevent duplicate likes; like counters written to Redis and periodically synced to MongoDB if like volume is very high.

The lesson: real systems often combine several stores, each for the access pattern it's best at (**polyglot persistence**). The cost is syncing data between them and operating more systems.
:::

:::vi
## 6. Lỗi hay gặp

- Thiết kế MongoDB như SQL: mỗi thực thể một collection rồi `$lookup` khắp nơi. Bạn nhận về nhược điểm của cả hai.
- Mảng tăng không giới hạn trong document (mọi comment, mọi follower), dẫn tới document khổng lồ và gần chạm giới hạn 16MB.
- Coi "schemaless" là không cần validate, để rồi collection chứa ba kiểu viết khác nhau của cùng một trường.
- Quên index: MongoDB cũng quét toàn collection (`COLLSCAN`) khi không có index phù hợp; kiểm tra bằng `explain()`.
- Dùng Redis như database chính mà không cấu hình persistence, hoặc không tính RAM khi dữ liệu tăng.
- Dùng `KEYS *` trên production, hoặc tạo big key (list/set hàng triệu phần tử) chặn Redis khi thao tác.
- Lưu cả object JSON lớn trong string Redis rồi đọc-sửa-ghi từng trường, thay vì dùng hash hoặc thao tác atomic.
:::
:::en
## 6. Common mistakes

- Designing MongoDB like SQL: one collection per entity, then `$lookup` everywhere. You get the downsides of both.
- Unbounded arrays inside documents (every comment, every follower), leading to huge documents approaching the 16MB limit.
- Treating "schemaless" as "no validation needed", until a collection holds three spellings of the same field.
- Forgetting indexes: MongoDB also scans the whole collection (`COLLSCAN`) without a suitable index; check with `explain()`.
- Using Redis as the primary database without configuring persistence, or without budgeting RAM as data grows.
- Running `KEYS *` in production, or creating big keys (lists/sets with millions of members) that block Redis.
- Storing large JSON objects in Redis strings and read-modify-writing single fields, instead of using hashes or atomic operations.
:::

:::vi
## 7. Câu hỏi phỏng vấn
:::
:::en
## 7. Interview questions
:::

<details>
<summary>Q1. Trong MongoDB, khi nào bạn embed và khi nào reference? / In MongoDB, when do you embed and when do you reference?</summary>

:::vi
Tôi bắt đầu từ access pattern. Embed khi dữ liệu con có số lượng giới hạn, luôn được đọc cùng cha, và không được chia sẻ hay truy vấn độc lập, như các dòng trong đơn hàng hay địa chỉ của user; lợi ích là một lần đọc và cập nhật atomic trong một document. Reference khi quan hệ không giới hạn như comment của bài viết, khi là nhiều-nhiều, hoặc khi dữ liệu con được truy vấn riêng và thay đổi nhiều. Thường tôi kết hợp: reference là chính, nhúng một tập con hoặc vài trường hay dùng để trang chính chỉ cần một lần đọc. Nguyên tắc cứng là không để mảng tăng không giới hạn.
:::
:::en
I start from access patterns. Embed when the children are bounded, always read with the parent, and not shared or queried independently, like order line items or a user's addresses; you get one read and atomic updates within a single document. Reference when the relationship is unbounded, like a post's comments, when it's many-to-many, or when children are queried separately and change often. Often I combine them: reference as the main structure, embed a subset or a few frequently used fields so the main page needs one read. The hard rule is never letting an array grow unbounded.
:::

</details>

<details>
<summary>Q2. Thiết kế bảng xếp hạng realtime cho game 5 triệu người chơi. / Design a real-time leaderboard for a game with 5 million players.</summary>

:::vi
Dùng Redis sorted set: member là user ID, score là điểm. `ZINCRBY` khi cộng điểm là atomic và O(log n); top 100 bằng `ZREVRANGE 0 99`; thứ hạng của một người bằng `ZREVRANK`, cũng O(log n). 5 triệu phần tử nằm thoải mái trong bộ nhớ của một instance Redis. Nếu cần bảng theo tuần, tạo key theo tuần có TTL. Nếu điểm bằng nhau cần phân xử theo ai đạt trước, mã hóa thêm thời gian vào phần thập phân của score. Database chính vẫn lưu điểm để dựng lại sorted set nếu Redis mất dữ liệu.
:::
:::en
Use a Redis sorted set: member is the user ID, score is the points. `ZINCRBY` to add points is atomic and O(log n); the top 100 is `ZREVRANGE 0 99`; one player's rank is `ZREVRANK`, also O(log n). 5 million members fit comfortably in one Redis instance's memory. For weekly boards, use a key per week with a TTL. If ties must be broken by who got there first, encode time into the fractional part of the score. The primary database still stores scores so the sorted set can be rebuilt if Redis loses data.
:::

</details>

<details>
<summary>Q3. Dữ liệu bị trùng lặp trong NoSQL thì xử lý cập nhật thế nào? / How do you handle updates to duplicated data in NoSQL?</summary>

:::vi
Đầu tiên phân loại: nếu bản sao là snapshot lịch sử (giá trong đơn hàng) thì không cập nhật, đó là đúng nghiệp vụ. Nếu bản sao cần theo bản gốc (tên tác giả trên bài viết), tôi chọn giữa cập nhật đồng bộ ngay khi sửa, phù hợp khi số bản sao ít; hoặc cập nhật bất đồng bộ qua job hay change stream của MongoDB, chấp nhận lệch ngắn; hoặc chỉ sao chép những trường hiếm khi đổi. Tôi tránh sao chép trường thay đổi thường xuyên vào nhiều document, vì chi phí cập nhật sẽ lớn hơn lợi ích đọc.
:::
:::en
First classify: if the copy is a historical snapshot (the price in an order), don't update it; that's correct business behavior. If the copy should follow the original (the author name on posts), choose between updating synchronously on change, fine when copies are few; updating asynchronously via a job or a MongoDB change stream, accepting brief staleness; or only copying fields that rarely change. I avoid copying frequently changing fields into many documents, because the update cost outweighs the read benefit.
:::

</details>

<details>
<summary>Q4. Làm sao đếm số người dùng truy cập duy nhất mỗi ngày cho 1.000 trang, mỗi trang hàng triệu lượt? / How do you count daily unique visitors for 1,000 pages, each with millions of visits?</summary>

:::vi
Lưu set chứa mọi visitor ID cho mỗi trang mỗi ngày sẽ tốn rất nhiều RAM. Nếu chấp nhận sai số nhỏ, tôi dùng HyperLogLog của Redis: `PFADD uv:{page}:{date} visitorId`, `PFCOUNT` để đọc. Mỗi key chỉ tốn tối đa khoảng 12KB bất kể số phần tử, sai số chuẩn dưới 1%. Có thể `PFMERGE` để tính unique theo tuần. Nếu visitor là user ID dạng số liên tục và cần chính xác tuyệt đối, bitmap là lựa chọn khác: 1 bit mỗi user.
:::
:::en
A set of every visitor ID per page per day would use a lot of RAM. If a small error is acceptable, I'd use Redis HyperLogLog: `PFADD uv:{page}:{date} visitorId`, read with `PFCOUNT`. Each key uses at most about 12KB regardless of cardinality, with a standard error under 1%. `PFMERGE` gives weekly uniques. If visitors are dense numeric user IDs and exact counts are required, a bitmap is the alternative: 1 bit per user.
:::

</details>

:::vi
## 8. Tóm tắt

- NoSQL thiết kế từ access pattern: query quan trọng nhất nên đọc được trong một lần truy cập.
- Trùng lặp dữ liệu là chủ đích; phân biệt snapshot lịch sử với bản sao cần đồng bộ.
- MongoDB: embed khi giới hạn và đọc cùng nhau, reference khi không giới hạn hoặc nhiều-nhiều; không để mảng tăng vô hạn.
- Dùng các pattern subset, bucket, computed, extended reference, outlier; vẫn validate schema và đánh index theo ESR.
- Redis: chọn đúng cấu trúc (hash, sorted set, set, stream, HyperLogLog...), thiết kế key có quy ước và TTL, dùng hash tag trong cluster.
- Kết hợp nhiều store theo thế mạnh, và tính trước chi phí đồng bộ.
:::
:::en
## 8. Summary

- NoSQL design starts from access patterns: the most important queries should take one access.
- Duplication is intentional; distinguish historical snapshots from copies that must stay in sync.
- MongoDB: embed when bounded and read together, reference when unbounded or many-to-many; never grow arrays without bound.
- Use subset, bucket, computed, extended reference and outlier patterns; still validate schemas and index by ESR.
- Redis: pick the right structure (hash, sorted set, set, stream, HyperLogLog...), design keys with conventions and TTLs, use hash tags in a cluster.
- Combine stores by strength, and account for the cost of syncing them.
:::
