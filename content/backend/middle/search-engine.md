---
title_vi: Full-text search và Elasticsearch
title_en: Full-text search and Elasticsearch
summary_vi: LIKE '%từ khóa%' chậm, không xếp hạng được và không hiểu tiếng Việt có dấu hay không dấu. Bài này đi từng bước qua analyzer và inverted index, cách giao posting list, BM25 bằng con số, đường ghi near real-time (translog, refresh, segment), query then fetch, đồng bộ từ database, và khi nào full-text search của PostgreSQL là đủ.
summary_en: LIKE '%keyword%' is slow, can't rank results, and doesn't understand accent-insensitive Vietnamese. This walks step by step through analyzers and inverted indexes, posting-list intersection, BM25 in numbers, the near-real-time write path (translog, refresh, segments), query then fetch, syncing from the database, and when PostgreSQL full-text search is enough.
tags: search, elasticsearch, full-text, postgresql, inverted-index, interview
---

:::vi
## 1. Vì sao LIKE không phải là tìm kiếm

Người dùng gõ "dien thoai samsung gia re" vào ô tìm kiếm. Với `WHERE name LIKE '%dien thoai%'`:

- **Chậm:** wildcard ở đầu khiến B-tree index vô dụng, database quét toàn bảng (xem [Index trong cơ sở dữ liệu](#/backend/middle/database-indexing)).
- **Không hiểu ngôn ngữ:** "Điện thoại" có dấu không khớp "dien thoai"; "điện thoại" không khớp "ĐIỆN THOẠI" nếu collation phân biệt hoa thường; "running" không khớp "run".
- **Không xếp hạng:** kết quả hoặc khớp hoặc không, không có khái niệm "liên quan hơn". Sản phẩm có "Samsung" trong tên nên đứng trên sản phẩm chỉ nhắc "Samsung" một lần trong mô tả.
- **Không chịu lỗi:** gõ nhầm "samsng" là không ra gì.

**Full-text search** giải quyết bằng hai ý tưởng: xử lý văn bản thành các **term** đã chuẩn hóa, và lưu chúng trong một **inverted index** để tra từ term ra tài liệu.
:::
:::en
## 1. Why LIKE isn't search

A user types "dien thoai samsung gia re" (Vietnamese for "cheap Samsung phone", without accents) into the search box. With `WHERE name LIKE '%dien thoai%'`:

- **Slow:** a leading wildcard makes B-tree indexes useless, so the database scans the whole table (see [Database indexing](#/backend/middle/database-indexing)).
- **No language awareness:** accented "Điện thoại" doesn't match "dien thoai"; "điện thoại" may not match "ĐIỆN THOẠI" under a case-sensitive collation; "running" doesn't match "run".
- **No ranking:** a row matches or it doesn't; there's no notion of "more relevant". A product with "Samsung" in its name should outrank one that mentions "Samsung" once in its description.
- **No typo tolerance:** "samsng" returns nothing.

**Full-text search** solves this with two ideas: process text into normalized **terms**, and store them in an **inverted index** that maps from term to documents.
:::

:::vi
## 2. Inverted index và analyzer

**Inverted index** giống mục lục cuối sách nhưng cho từng từ: với mỗi term, lưu danh sách các tài liệu chứa nó (gọi là **posting list**), thường kèm vị trí xuất hiện và tần suất (xem ví dụ ngay dưới phần này).

Tìm "dien thoai samsung" là lấy các posting list rồi giao/hợp chúng: rất nhanh dù có hàng trăm triệu tài liệu, vì chỉ đọc vài danh sách đã sắp xếp. Lưu vị trí cho phép tìm **cụm từ** ("dien thoai" phải đứng liền nhau).

Trước khi vào index, văn bản đi qua **analyzer**, gồm ba bước:
1. **Character filter:** xử lý ký tự thô, ví dụ bỏ thẻ HTML.
2. **Tokenizer:** tách văn bản thành token. Với tiếng Anh tách theo khoảng trắng và dấu câu. Tiếng Việt có đặc thù: một "từ" thường gồm nhiều âm tiết ("điện thoại"), nên tách theo khoảng trắng cho ra từng âm tiết; muốn tách từ đúng cần tokenizer chuyên cho tiếng Việt (có các plugin cộng đồng), hoặc dùng tìm theo cụm từ / n-gram để bù.
3. **Token filter:** biến đổi token: chuyển chữ thường (`lowercase`), **bỏ dấu** (`asciifolding`: "điện" thành "dien"), bỏ stop word, stemming ("running" thành "run"), thêm từ đồng nghĩa ("đt" = "điện thoại").

Nguyên tắc then chốt: **query cũng phải đi qua cùng analyzer** (hoặc analyzer tương thích) như lúc index. Nếu index lưu "dien" mà query tìm "Điện" nguyên dạng, sẽ không khớp.

Mẹo phổ biến cho tiếng Việt: index một trường hai lần (multi-field), một bản giữ dấu, một bản đã bỏ dấu; tìm trên cả hai và cho bản giữ dấu điểm cao hơn, để người gõ có dấu nhận kết quả chính xác hơn mà người gõ không dấu vẫn tìm được.
:::
:::en
## 2. Inverted indexes and analyzers

An **inverted index** is like a book's back-of-book index, but for every word: for each term it stores the list of documents containing it (the **posting list**), usually with positions and frequencies (see the example right after this section).

Searching "dien thoai samsung" means fetching those posting lists and intersecting/merging them: very fast even over hundreds of millions of documents, since it reads only a few sorted lists. Storing positions enables **phrase** search ("dien thoai" must appear adjacent).

Before entering the index, text passes through an **analyzer**, in three steps:
1. **Character filters:** process raw characters, e.g. strip HTML tags.
2. **Tokenizer:** split text into tokens. English splits on whitespace and punctuation. Vietnamese is special: a "word" often spans several syllables ("điện thoại" = phone), so whitespace splitting yields syllables; proper word segmentation needs a Vietnamese-specific tokenizer (community plugins exist), or phrase / n-gram matching to compensate.
3. **Token filters:** transform tokens: `lowercase`, **strip accents** (`asciifolding`: "điện" becomes "dien"), remove stop words, stemming ("running" becomes "run"), add synonyms ("đt" = "điện thoại").

The key rule: **queries must go through the same analyzer** (or a compatible one) as indexing. If the index stores "dien" but the query searches for "Điện" verbatim, nothing matches.

A common trick for Vietnamese: index a field twice (multi-field), once with accents and once without; search both and boost the accented one, so users typing accents get more precise results while users typing without accents still find things.
:::

```
"samsung"  → [doc 1, doc 4, doc 9]
"dien"     → [doc 1, doc 2, doc 9]
"thoai"    → [doc 1, doc 2, doc 9]
```

:::vi
### Đi qua từng bước: từ văn bản thô đến posting list

Lấy tên sản phẩm của doc 1: `<b>Điện thoại</b> Samsung Galaxy, giá RẺ!`, đi qua một analyzer gồm `html_strip`, tokenizer `standard`, rồi `lowercase` và `asciifolding`:

| Bước | Kết quả |
|---|---|
| Văn bản gốc | `<b>Điện thoại</b> Samsung Galaxy, giá RẺ!` |
| Character filter `html_strip` | `Điện thoại Samsung Galaxy, giá RẺ!` |
| Tokenizer `standard` (kèm vị trí) | `Điện`(0) `thoại`(1) `Samsung`(2) `Galaxy`(3) `giá`(4) `RẺ`(5) |
| Filter `lowercase` | `điện` `thoại` `samsung` `galaxy` `giá` `rẻ` |
| Filter `asciifolding` | `dien` `thoai` `samsung` `galaxy` `gia` `re` |

Các term cuối cùng được ghi vào inverted index của trường đó. Với mỗi term, posting list lưu: id tài liệu (sắp tăng dần, nén bằng cách lưu hiệu số giữa các id liên tiếp), **tần suất** term trong tài liệu (dùng cho chấm điểm), và **vị trí** (dùng cho tìm cụm từ). Ngoài ra Lucene lưu độ dài trường của từng tài liệu (gọi là norms) để BM25 dùng sau.

**Khi tìm "Điện thoại Samsung"**, query đi qua **cùng analyzer**, ra `dien`, `thoai`, `samsung`. Với một truy vấn `match` mặc định (toán tử OR), engine hợp ba posting list và chấm điểm. Với `operator: and`, engine phải **giao** chúng, làm như sau:
1. Mở ba con trỏ ở đầu ba danh sách, bắt đầu từ danh sách **ngắn nhất** (term hiếm nhất), vì nó giới hạn số ứng viên.
2. Lấy id hiện tại của danh sách ngắn nhất, ví dụ doc 1. Yêu cầu các danh sách khác **nhảy tới** id ≥ 1. Danh sách lưu thêm "skip data" để nhảy cóc mà không phải đọc từng phần tử.
3. Nếu tất cả đều dừng ở doc 1: khớp, ghi nhận. Nếu một danh sách dừng ở id lớn hơn (ví dụ 4), id đó trở thành mục tiêu mới, các danh sách khác nhảy tới ≥ 4.
4. Lặp tới khi một danh sách hết.

Với posting list ví dụ ở trên (`samsung` = [1, 4, 9], `dien` = [1, 2, 9], `thoai` = [1, 2, 9]): khớp doc 1 và doc 9. Doc 4 bị loại khi `dien` nhảy từ 2 sang 9.

**Tìm cụm từ** `"dien thoai"` thêm một bước: với mỗi tài liệu đã khớp cả hai term, kiểm tra có vị trí p của `dien` mà `thoai` nằm ở p + 1 hay không. Doc 1: `dien`(0), `thoai`(1), khớp. Một tài liệu chứa "thoại ... điện" ở xa nhau thì không.

Toàn bộ quá trình không chạm vào nội dung văn bản, chỉ đọc vài danh sách số nguyên đã sắp xếp. Đó là lý do nó nhanh hơn `LIKE` nhiều bậc khi dữ liệu lớn.
:::
:::en
### Step by step: from raw text to posting lists

Take doc 1's product name `<b>Điện thoại</b> Samsung Galaxy, giá RẺ!` through an analyzer made of `html_strip`, the `standard` tokenizer, then `lowercase` and `asciifolding`:

| Step | Result |
|---|---|
| Original text | `<b>Điện thoại</b> Samsung Galaxy, giá RẺ!` |
| Character filter `html_strip` | `Điện thoại Samsung Galaxy, giá RẺ!` |
| `standard` tokenizer (with positions) | `Điện`(0) `thoại`(1) `Samsung`(2) `Galaxy`(3) `giá`(4) `RẺ`(5) |
| `lowercase` filter | `điện` `thoại` `samsung` `galaxy` `giá` `rẻ` |
| `asciifolding` filter | `dien` `thoai` `samsung` `galaxy` `gia` `re` |

The final terms are written into that field's inverted index. For each term, the posting list stores: document ids (sorted ascending, compressed by storing the differences between consecutive ids), the term's **frequency** in each document (for scoring), and **positions** (for phrase search). Lucene also stores each document's field length (called norms) for BM25 to use later.

**When searching "Điện thoại Samsung"**, the query goes through **the same analyzer**, producing `dien`, `thoai`, `samsung`. With a default `match` query (OR operator), the engine unions the three posting lists and scores them. With `operator: and`, it must **intersect** them, like this:
1. Open three cursors at the start of the lists, driven by the **shortest** list (the rarest term), since it bounds the number of candidates.
2. Take the shortest list's current id, say doc 1. Ask the other lists to **advance** to an id ≥ 1. Lists store extra "skip data" so they can jump ahead without reading every entry.
3. If all stop at doc 1: a match, record it. If one stops at a larger id (say 4), that id becomes the new target and the others advance to ≥ 4.
4. Repeat until a list runs out.

With the example posting lists above (`samsung` = [1, 4, 9], `dien` = [1, 2, 9], `thoai` = [1, 2, 9]): docs 1 and 9 match. Doc 4 is eliminated when `dien` jumps from 2 to 9.

**Phrase search** `"dien thoai"` adds one step: for each document matching both terms, check whether there's a position p for `dien` with `thoai` at p + 1. Doc 1: `dien`(0), `thoai`(1), a match. A document containing "thoại ... điện" far apart doesn't match.

None of this touches the text itself; it only reads a few sorted lists of integers. That's why it's orders of magnitude faster than `LIKE` on large data.
:::

```mermaid
flowchart LR
    subgraph Index["Index time"]
        D["Document text"] --> CF["Char filter: html_strip"]
        CF --> TK["Tokenizer: standard"]
        TK --> TF["Token filters: lowercase, asciifolding"]
        TF --> II["Inverted index: term to ids, freqs, positions"]
    end
    subgraph Query["Query time"]
        Q["dien thoai Samsung"] --> QA["Same analyzer"]
        QA --> T["terms: dien, thoai, samsung"]
        T --> PL["Fetch posting lists"]
        PL --> X["Intersect or union, check positions for phrases"]
        X --> S["Score with BM25, top N"]
    end
    II --> PL
```

:::vi
## 3. Chấm điểm liên quan: TF-IDF và BM25

Search engine không chỉ tìm tài liệu khớp mà còn **sắp xếp theo độ liên quan**. Elasticsearch (và Lucene bên dưới) mặc định dùng **BM25**, một cải tiến của TF-IDF. Trực giác gồm ba yếu tố:

- **Term frequency (TF):** term xuất hiện nhiều lần trong tài liệu thì tài liệu liên quan hơn. Nhưng BM25 cho tác dụng này **bão hòa**: xuất hiện 20 lần không tốt hơn gấp 20 lần so với 1 lần (chống nhồi từ khóa).
- **Inverse document frequency (IDF):** term hiếm thì quý. "samsung" xuất hiện trong 1% tài liệu có giá trị phân biệt cao hơn "giá" xuất hiện trong 60% tài liệu.
- **Độ dài trường:** khớp trong một tiêu đề 5 từ có ý nghĩa hơn khớp trong mô tả 2000 từ.

Trên nền đó, bạn tinh chỉnh bằng: **boost** trường (khớp ở `name` quan trọng gấp 3 lần ở `description`), kết hợp tín hiệu nghiệp vụ (`function_score`: sản phẩm bán chạy, còn hàng, đánh giá cao được cộng điểm), và tách **query** (ảnh hưởng điểm) với **filter** (chỉ lọc có/không, không tính điểm, và được cache). Lọc theo danh mục, khoảng giá, còn hàng nên đặt trong filter.
:::
:::en
## 3. Relevance scoring: TF-IDF and BM25

A search engine doesn't just find matching documents; it **ranks them by relevance**. Elasticsearch (and Lucene underneath) uses **BM25** by default, a refinement of TF-IDF. The intuition has three factors:

- **Term frequency (TF):** a term appearing more often in a document makes it more relevant. But BM25 makes this **saturate**: 20 occurrences aren't 20× better than 1 (resisting keyword stuffing).
- **Inverse document frequency (IDF):** rare terms are valuable. "samsung", in 1% of documents, discriminates far better than "giá" (price), in 60%.
- **Field length:** a match in a 5-word title means more than one in a 2000-word description.

On top of that, you tune with: field **boosts** (a match in `name` counts 3× one in `description`), business signals (`function_score`: best-sellers, in-stock, highly rated items get extra points), and separating **query** (affects score) from **filter** (yes/no only, unscored, and cacheable). Category, price range and in-stock filters belong in filter context.
:::

```json
PUT /products
{
  "settings": {
    "analysis": {
      "analyzer": {
        "vi_folded": {
          "tokenizer": "standard",
          "filter": ["lowercase", "asciifolding"]
        }
      }
    }
  },
  "mappings": {
    "properties": {
      "name": {
        "type": "text",
        "analyzer": "standard",
        "fields": {
          "folded": { "type": "text", "analyzer": "vi_folded" },
          "raw":    { "type": "keyword" }
        }
      },
      "description": { "type": "text", "analyzer": "vi_folded" },
      "category":    { "type": "keyword" },
      "price":       { "type": "long" },
      "inStock":     { "type": "boolean" },
      "soldCount":   { "type": "integer" }
    }
  }
}
```

```json
GET /products/_search
{
  "query": {
    "function_score": {
      "query": {
        "bool": {
          "must": {
            "multi_match": {
              "query": "dien thoai samsung",
              "fields": ["name^3", "name.folded^2", "description"],
              "fuzziness": "AUTO"
            }
          },
          "filter": [
            { "term":  { "category": "phone" } },
            { "term":  { "inStock": true } },
            { "range": { "price": { "lte": 5000000 } } }
          ]
        }
      },
      "field_value_factor": { "field": "soldCount", "modifier": "log1p", "missing": 0 },
      "boost_mode": "sum"
    }
  },
  "aggs": {
    "by_category": { "terms": { "field": "category" } }
  }
}
```

:::vi
Chú ý các kiểu trường: `text` được analyze, dùng để tìm kiếm full-text; `keyword` giữ nguyên giá trị, dùng để lọc chính xác, sắp xếp và **aggregation** (đếm theo danh mục để làm facet "Điện thoại (120)"). Một trường thường cần cả hai, như `name` và `name.raw` ở trên. `fuzziness: AUTO` cho phép sai một hai ký tự tùy độ dài từ, giúp "samsng" vẫn khớp "samsung".
:::
:::en
Note the field types: `text` is analyzed, for full-text search; `keyword` is stored verbatim, for exact filters, sorting and **aggregations** (counts per category to build facets like "Phones (120)"). A field often needs both, like `name` and `name.raw` above. `fuzziness: AUTO` allows one or two character edits depending on word length, so "samsng" still matches "samsung".
:::

:::vi
### BM25 bằng con số

Công thức BM25 cho một truy vấn Q gồm các term q, trên tài liệu D:

`score(D, Q) = Σ IDF(q) × f(q, D) × (k1 + 1) / ( f(q, D) + k1 × (1 − b + b × |D| / avgdl) )`

Trong đó `f(q, D)` là số lần q xuất hiện trong trường của D, `|D|` là độ dài trường (số term), `avgdl` là độ dài trung bình của trường đó trên toàn index, `k1` (mặc định 1,2) điều khiển độ bão hòa, `b` (mặc định 0,75) điều khiển mức phạt độ dài. Lucene tính `IDF(q) = ln(1 + (N − n + 0,5) / (n + 0,5))`, với N là tổng số tài liệu, n là số tài liệu chứa q. (Lucene bản mới bỏ hệ số `(k1 + 1)` ở tử số vì nó nhân đều mọi tài liệu, không đổi thứ tự xếp hạng; con số tuyệt đối trong `explain` vì thế có thể khác ví dụ dưới.)

**Ví dụ.** Index có N = 1.000 sản phẩm, `avgdl` = 10.
- "samsung" xuất hiện trong n = 10 tài liệu: IDF = ln(1 + 990,5 / 10,5) ≈ **4,56**.
- "gia" xuất hiện trong n = 600 tài liệu: IDF = ln(1 + 400,5 / 600,5) ≈ **0,51**.

Một lần khớp "samsung" đáng giá gần gấp 9 lần một lần khớp "gia". Đó là IDF: term phổ biến gần như không giúp phân biệt.

**Độ dài trường.** So sánh hai tài liệu cho term "samsung":

| Tài liệu | f | \|D\| | Hệ số độ dài `1 − b + b×\|D\|/avgdl` | Phần TF | Điểm (× IDF 4,56) |
|---|---|---|---|---|---|
| A: tên ngắn | 1 | 5 | 0,25 + 0,375 = 0,625 | 1×2,2 / (1 + 0,75) ≈ 1,26 | ≈ 5,73 |
| B: mô tả dài | 3 | 40 | 0,25 + 3 = 3,25 | 3×2,2 / (3 + 3,9) ≈ 0,96 | ≈ 4,36 |

A thắng dù chỉ chứa "samsung" một lần, vì một lần trong 5 từ là tín hiệu mạnh hơn ba lần trong 40 từ.

**Bão hòa.** Cùng độ dài bằng trung bình (hệ số độ dài = 1), phần TF theo số lần xuất hiện: f = 1 cho 1,00; f = 2 cho 1,38; f = 5 cho 1,77; f = 20 cho 2,08; và không bao giờ vượt `k1 + 1` = 2,2. Nhồi một từ khóa 20 lần chỉ được thêm khoảng gấp đôi, không phải gấp 20. TF-IDF cổ điển không có giới hạn này, nên dễ bị lạm dụng hơn.

Hiểu công thức giúp debug thực tế: "vì sao sản phẩm này lên đầu?" Dùng `"explain": true` trong query để Elasticsearch in ra từng thành phần điểm. Lưu ý thêm: IDF và `avgdl` được tính **theo từng shard** theo mặc định, nên với index nhỏ chia nhiều shard, điểm của cùng một tài liệu có thể dao động nhẹ tùy shard chứa nó.
:::
:::en
### BM25 in numbers

The BM25 formula for a query Q made of terms q, on document D:

`score(D, Q) = Σ IDF(q) × f(q, D) × (k1 + 1) / ( f(q, D) + k1 × (1 − b + b × |D| / avgdl) )`

Here `f(q, D)` is how many times q occurs in D's field, `|D|` is the field length (in terms), `avgdl` is that field's average length across the index, `k1` (default 1.2) controls saturation, and `b` (default 0.75) controls the length penalty. Lucene computes `IDF(q) = ln(1 + (N − n + 0.5) / (n + 0.5))`, with N the total number of documents and n the number containing q. (Newer Lucene versions drop the `(k1 + 1)` factor in the numerator since it scales every document equally and doesn't change the ranking; absolute numbers in `explain` may therefore differ from the example below.)

**Example.** The index has N = 1,000 products, `avgdl` = 10.
- "samsung" appears in n = 10 documents: IDF = ln(1 + 990.5 / 10.5) ≈ **4.56**.
- "gia" appears in n = 600 documents: IDF = ln(1 + 400.5 / 600.5) ≈ **0.51**.

One "samsung" match is worth almost 9 times one "gia" match. That's IDF: common terms barely help discriminate.

**Field length.** Compare two documents for the term "samsung":

| Document | f | \|D\| | Length factor `1 − b + b×\|D\|/avgdl` | TF part | Score (× IDF 4.56) |
|---|---|---|---|---|---|
| A: short name | 1 | 5 | 0.25 + 0.375 = 0.625 | 1×2.2 / (1 + 0.75) ≈ 1.26 | ≈ 5.73 |
| B: long description | 3 | 40 | 0.25 + 3 = 3.25 | 3×2.2 / (3 + 3.9) ≈ 0.96 | ≈ 4.36 |

A wins despite containing "samsung" only once, because once in 5 words is a stronger signal than three times in 40.

**Saturation.** At average length (length factor = 1), the TF part by occurrence count: f = 1 gives 1.00; f = 2 gives 1.38; f = 5 gives 1.77; f = 20 gives 2.08; and it never exceeds `k1 + 1` = 2.2. Stuffing a keyword 20 times only roughly doubles its contribution, not 20×. Classic TF-IDF has no such cap, so it's easier to game.

Knowing the formula helps real debugging: "why is this product on top?" Add `"explain": true` to the query and Elasticsearch prints each score component. One more caveat: IDF and `avgdl` are computed **per shard** by default, so on a small index split into many shards, the same document's score can vary slightly depending on which shard holds it.
:::

:::vi
## 4. Elasticsearch phân tán dữ liệu thế nào

- **Index** (tương tự một bảng) được chia thành nhiều **primary shard**. Mỗi shard là một index Lucene độc lập. Mỗi primary shard có thể có **replica** nằm trên node khác, dùng cho chịu lỗi và chia tải đọc.
- **Ghi:** document được định tuyến tới shard theo hash của `_id` (hoặc routing key), ghi vào primary rồi nhân bản sang replica. Số primary shard **không đổi được** sau khi tạo index (phải reindex, hoặc dùng API split/shrink có điều kiện), nên cần ước lượng trước.
- **Đọc (query then fetch):** node điều phối gửi query tới một bản (primary hoặc replica) của **mọi** shard; mỗi shard trả top N ID và điểm; node điều phối gộp lại, rồi lấy nội dung tài liệu. Vì vậy phân trang sâu (`from: 100000`) rất đắt: mỗi shard phải xếp hạng 100.000+ kết quả. Dùng `search_after` cho phân trang sâu; Elasticsearch mặc định giới hạn `from + size` ở 10.000 (`index.max_result_window`).
- **Near real-time:** document mới ghi chưa tìm thấy ngay, mà sau lần **refresh** kế tiếp (mặc định khoảng mỗi 1 giây với index đang được truy vấn). Đây là lý do không dùng Elasticsearch cho luồng "ghi rồi đọc ngay" cần nhất quán. Khi bulk import có thể tăng `refresh_interval` hoặc tắt tạm để tăng tốc ghi.
- **Segment:** dữ liệu Lucene nằm trong các segment bất biến. Cập nhật một document thực chất là đánh dấu xóa bản cũ và ghi bản mới; các segment được gộp (merge) dần ở nền. Vì vậy cập nhật dồn dập lên cùng document là tốn kém.

Kích thước shard: quá nhiều shard nhỏ làm tốn tài nguyên quản lý của cluster; quá ít shard lớn làm khó phân tải và phục hồi chậm. Tài liệu của Elastic thường khuyên shard ở mức vài chục GB; hãy coi đó là điểm khởi đầu và kiểm chứng với dữ liệu của bạn.
:::
:::en
## 4. How Elasticsearch distributes data

- An **index** (roughly a table) is split into several **primary shards**. Each shard is an independent Lucene index. Each primary can have **replicas** on other nodes, for fault tolerance and to spread read load.
- **Writes:** a document is routed to a shard by hashing its `_id` (or a routing key), written to the primary, then replicated. The number of primary shards **can't be changed** after index creation (you reindex, or use the conditional split/shrink APIs), so estimate up front.
- **Reads (query then fetch):** the coordinating node sends the query to one copy (primary or replica) of **every** shard; each returns its top N IDs and scores; the coordinator merges them, then fetches the documents. That's why deep pagination (`from: 100000`) is expensive: every shard must rank 100,000+ results. Use `search_after` for deep paging; Elasticsearch caps `from + size` at 10,000 by default (`index.max_result_window`).
- **Near real-time:** a newly written document isn't searchable immediately, only after the next **refresh** (by default roughly every second on indexes being searched). That's why Elasticsearch isn't used for "write then read immediately" flows that need consistency. For bulk imports, raise `refresh_interval` or disable it temporarily to speed up writes.
- **Segments:** Lucene data lives in immutable segments. Updating a document actually marks the old version deleted and writes a new one; segments are merged in the background. So rapid repeated updates to the same document are costly.

Shard sizing: too many small shards waste cluster management resources; too few large ones make load spreading hard and recovery slow. Elastic's documentation commonly suggests shards in the tens of GB; treat that as a starting point and verify with your data.
:::

:::vi
### Bên trong: đường ghi và vì sao có "near real-time"

Theo dõi một lệnh index document `{ id: 501, name: "Điện thoại Samsung A55" }`:
1. **Định tuyến:** node nhận request tính shard đích từ hash của `_routing` (mặc định là `_id`), về bản chất là `hash(_routing) % số_primary_shard` (Elasticsearch có thêm một hệ số nội bộ để hỗ trợ split, nhưng ý tưởng không đổi), chuyển request tới node giữ primary shard đó. Công thức này là lý do số primary shard không đổi được: đổi số shard thì mọi document "thuộc về" shard khác.
2. **Ghi vào primary:** document được analyze, các term được đưa vào **bộ đệm indexing trong bộ nhớ**, đồng thời thao tác được ghi vào **translog** (một log ghi thêm trên đĩa) để không mất nếu node chết.
3. **Nhân bản:** primary chuyển thao tác sang các replica đang đồng bộ, chờ chúng xác nhận rồi mới trả thành công cho client.
4. **Refresh** (mặc định khoảng mỗi 1 giây): bộ đệm được ghi thành một **segment** Lucene mới, mở ra cho tìm kiếm. Segment này nằm trong file system cache, chưa chắc đã được fsync. Chỉ từ lúc này document mới **tìm thấy được**. Khoảng chờ giữa bước 3 và bước 4 chính là "near real-time".
5. **Flush:** định kỳ, Lucene thực hiện commit: fsync các segment xuống đĩa, rồi dọn phần translog đã an toàn. Nếu node chết trước flush, khi khởi động lại nó phát lại translog.
6. **Merge:** các segment nhỏ được gộp dần thành segment lớn ở nền. Document đã xóa (hoặc phiên bản cũ của document đã cập nhật) chỉ thật sự biến mất khi segment chứa nó được merge.

Vì sao không refresh sau mỗi lần ghi? Mỗi refresh tạo một segment; segment quá nhiều thì mỗi truy vấn phải đọc nhiều segment hơn và merge phải làm việc nhiều hơn. 1 giây là điểm cân bằng giữa độ tươi và thông lượng. Nếu một luồng nghiệp vụ thật sự cần "ghi xong tìm được ngay", có tùy chọn `refresh=wait_for` trên request ghi (chờ lần refresh kế tiếp), nhưng không nên dùng cho mọi request.
:::
:::en
### Underneath: the write path and why it's "near real-time"

Follow an index request for `{ id: 501, name: "Điện thoại Samsung A55" }`:
1. **Routing:** the receiving node computes the target shard from a hash of `_routing` (by default `_id`), essentially `hash(_routing) % number_of_primary_shards` (Elasticsearch adds an internal factor to support splitting, but the idea is the same) and forwards the request to the node holding that primary shard. This formula is why the primary shard count can't change: change it and every document "belongs" to a different shard.
2. **Write to the primary:** the document is analyzed, its terms go into an **in-memory indexing buffer**, and the operation is appended to the **translog** (an append-only log on disk) so it isn't lost if the node dies.
3. **Replication:** the primary forwards the operation to in-sync replicas, waits for their acknowledgment, then reports success to the client.
4. **Refresh** (by default about every 1 second): the buffer is written out as a new Lucene **segment** and opened for search. The segment lives in the file system cache and may not be fsynced yet. Only from this moment is the document **searchable**. The gap between step 3 and step 4 is the "near real-time" part.
5. **Flush:** periodically, Lucene performs a commit: fsync the segments to disk, then trim the translog that's now safe. If the node dies before a flush, it replays the translog on restart.
6. **Merge:** small segments are gradually merged into larger ones in the background. Deleted documents (or old versions of updated ones) only truly disappear when their segment is merged.

Why not refresh after every write? Each refresh creates a segment; too many segments means every query reads more of them and merging works harder. One second is the balance between freshness and throughput. If a business flow genuinely needs "searchable right after writing", there's a `refresh=wait_for` option on the write request (it waits for the next refresh), but don't use it on every request.
:::

```mermaid
flowchart TD
    W["Index request id 501"] --> RT["Route: hash of _routing mod primary count"]
    RT --> P["Primary shard"]
    P --> BUF["In-memory indexing buffer"]
    P --> TL["Translog append on disk"]
    P --> REP["Forward to replicas, wait for ack"]
    REP --> ACK["201 returned to client, not yet searchable"]
    BUF -- "refresh about every 1s" --> SEG["New segment, now searchable"]
    SEG -- "flush: Lucene commit, fsync" --> DISK["Durable segments, translog trimmed"]
    SEG -- "background" --> MERGE["Merge small segments, purge deleted docs"]
```

:::vi
**Đường đọc: query then fetch.** Một truy vấn `size: 10` trên index có 3 shard đi qua hai pha. Sơ đồ dưới đây cho thấy vì sao phân trang sâu đắt: ở pha query, **mỗi shard** phải trả về `from + size` ứng viên, và node điều phối phải sắp xếp tổng cộng `số_shard × (from + size)` mục. Với `from = 10.000`, đó là hơn 30.000 mục được chấm điểm, truyền qua mạng và sắp xếp chỉ để lấy 10 kết quả.
:::
:::en
**The read path: query then fetch.** A `size: 10` query on an index with 3 shards goes through two phases. The diagram below shows why deep pagination is expensive: in the query phase, **each shard** must return `from + size` candidates, and the coordinating node sorts `shard_count × (from + size)` entries in total. With `from = 10,000` that's over 30,000 entries scored, sent over the network and sorted just to return 10 results.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant CO as Coordinating node
    participant S1 as Shard 1
    participant S2 as Shard 2
    participant S3 as Shard 3
    C->>CO: search, from 0, size 10
    Note over CO,S3: Query phase
    CO->>S1: run query, return top 10 ids and scores
    CO->>S2: run query, return top 10 ids and scores
    CO->>S3: run query, return top 10 ids and scores
    S1-->>CO: 10 ids and scores
    S2-->>CO: 10 ids and scores
    S3-->>CO: 10 ids and scores
    CO->>CO: merge 30 candidates, keep global top 10
    Note over CO,S3: Fetch phase
    CO->>S1: fetch _source for its winners
    CO->>S3: fetch _source for its winners
    CO-->>C: 10 hits
```

:::vi
## 5. Đồng bộ dữ liệu từ database sang search engine

Elasticsearch gần như luôn là **bản sao phục vụ tìm kiếm**, còn database là nguồn sự thật (source of truth). Bài toán khó nằm ở việc đồng bộ:

1. **Dual write** (ứng dụng ghi DB rồi ghi ES): đơn giản nhưng dễ lệch. Ghi DB thành công mà ghi ES lỗi (hoặc ngược lại) là dữ liệu không khớp, và không có transaction chung.
2. **Outbox + worker:** trong cùng transaction ghi DB, ghi thêm một bản ghi sự kiện vào bảng outbox; worker đọc outbox và cập nhật ES, retry khi lỗi. Đảm bảo không mất sự kiện (xem [Giao dịch phân tán: saga, outbox](#/backend/senior/distributed-transactions)).
3. **CDC** (Change Data Capture, như Debezium đọc WAL/binlog đẩy vào Kafka, consumer cập nhật ES): không cần sửa code ứng dụng, bắt mọi thay đổi kể cả từ script hay admin tool.
4. **Batch reindex định kỳ:** đơn giản, chấp nhận trễ vài phút đến vài giờ. Hợp với dữ liệu ít thay đổi.

Hai kỹ thuật vận hành bắt buộc phải biết:
- **Idempotent và có thứ tự:** sự kiện có thể đến trùng hoặc sai thứ tự. Dùng **external versioning** (truyền version từ DB, ES bỏ qua bản ghi có version cũ hơn) hoặc luôn đọc lại bản mới nhất từ DB trước khi index.
- **Reindex không downtime bằng alias:** ứng dụng truy vấn qua alias `products`. Khi cần đổi mapping, tạo index mới `products_v2`, đổ dữ liệu vào (vừa chép toàn bộ vừa nhận thay đổi mới), rồi chuyển alias sang `products_v2` một cách atomic. Mapping của trường đã tồn tại không đổi được tại chỗ, nên đây là thao tác thường xuyên.
:::
:::en
## 5. Syncing data from the database to the search engine

Elasticsearch is almost always a **copy that serves search**, while the database is the source of truth. The hard problem is syncing:

1. **Dual writes** (the app writes the DB, then ES): simple but drifts easily. The DB write succeeds and the ES write fails (or vice versa), the data disagrees, and there's no shared transaction.
2. **Outbox + worker:** in the same transaction as the DB write, insert an event row into an outbox table; a worker reads the outbox and updates ES, retrying on failure. No events are lost (see [Distributed transactions: saga, outbox](#/backend/senior/distributed-transactions)).
3. **CDC** (Change Data Capture, e.g. Debezium reading the WAL/binlog into Kafka, a consumer updating ES): no application changes, and it catches every change, including from scripts or admin tools.
4. **Periodic batch reindex:** simple, accepts minutes-to-hours of delay. Fine for rarely changing data.

Two operational techniques you must know:
- **Idempotent and ordered:** events can arrive duplicated or out of order. Use **external versioning** (pass the DB version; ES ignores writes with an older version) or always re-read the latest row from the DB before indexing.
- **Zero-downtime reindex with aliases:** the app queries the alias `products`. To change a mapping, create `products_v2`, fill it (bulk copy plus ongoing changes), then switch the alias to `products_v2` atomically. Existing field mappings can't be changed in place, so this is routine.
:::

```ts
// Worker: consume change events and index with external versioning
import { Client } from '@elastic/elasticsearch'
const es = new Client({ node: process.env.ES_URL })

async function handleProductChanged(evt: { id: string; version: number; deleted?: boolean }) {
  if (evt.deleted) {
    await es.delete({ index: 'products', id: evt.id }, { ignore: [404] })
    return
  }
  // Re-read the current row so out-of-order events can't index stale data
  const p = await db.product.findUnique({ where: { id: evt.id } })
  if (!p) return
  try {
    await es.index({
      index: 'products',          // an alias pointing at products_vN
      id: p.id,
      version: p.version,         // monotonically increasing column in the DB
      version_type: 'external',   // ES rejects versions <= the stored one
      document: { name: p.name, description: p.description, category: p.category,
                  price: p.price, inStock: p.stock > 0, soldCount: p.soldCount },
    })
  } catch (err: any) {
    if (err?.meta?.statusCode !== 409) throw err // 409 = we already have a newer version
  }
}
```

:::vi
## 6. Khi nào PostgreSQL full-text search là đủ?

Thêm Elasticsearch là thêm một hệ thống phân tán phải vận hành, giám sát, nâng cấp, và một đường đồng bộ có thể lệch. Trước khi thêm, hãy cân nhắc PostgreSQL:

- **`tsvector` + `tsquery` + GIN index:** full-text có stemming (cho các ngôn ngữ có từ điển), xếp hạng bằng `ts_rank`, tìm cụm từ. Có thể kết hợp extension `unaccent` để bỏ dấu.
- **`pg_trgm`:** index trigram hỗ trợ `LIKE '%abc%'`, `ILIKE` và tìm gần đúng (`similarity`), rất hữu ích cho autocomplete tên và chịu lỗi gõ.
- Ưu điểm lớn: **nhất quán transaction** (tìm thấy ngay sau commit), không cần đồng bộ, JOIN và filter với dữ liệu khác trong cùng query.

Chọn Elasticsearch/OpenSearch khi: dữ liệu và traffic tìm kiếm lớn tới mức ảnh hưởng database chính; cần xếp hạng phức tạp, facet/aggregation trên nhiều chiều, autocomplete nâng cao, nhiều ngôn ngữ với analyzer chuyên biệt; hoặc phân tích log (ELK stack). Với ứng dụng vừa và nhỏ, PostgreSQL thường đủ và rẻ hơn nhiều về vận hành.
:::
:::en
## 6. When is PostgreSQL full-text search enough?

Adding Elasticsearch adds a distributed system to operate, monitor and upgrade, plus a sync path that can drift. Before adding it, consider PostgreSQL:

- **`tsvector` + `tsquery` + a GIN index:** full-text with stemming (for languages with dictionaries), ranking via `ts_rank`, phrase search. Combine with the `unaccent` extension to strip accents.
- **`pg_trgm`:** trigram indexes supporting `LIKE '%abc%'`, `ILIKE` and fuzzy matching (`similarity`), very handy for name autocomplete and typo tolerance.
- The big advantage: **transactional consistency** (searchable right after commit), no sync needed, and JOINs and filters with other data in the same query.

Pick Elasticsearch/OpenSearch when: search data and traffic are big enough to affect the primary database; you need complex ranking, multi-dimensional facets/aggregations, advanced autocomplete, many languages with specialized analyzers; or log analytics (the ELK stack). For small and medium apps, PostgreSQL is often enough and far cheaper to operate.
:::

```sql
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- unaccent() isn't IMMUTABLE, so wrap it to use it in an index expression
CREATE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent', $1) $$;

-- Generated tsvector column; 'simple' config = no stemming (no Vietnamese dictionary)
ALTER TABLE products ADD COLUMN search tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', f_unaccent(coalesce(name, ''))), 'A') ||
    setweight(to_tsvector('simple', f_unaccent(coalesce(description, ''))), 'B')
  ) STORED;
CREATE INDEX idx_products_search ON products USING GIN (search);

-- Trigram index for typo-tolerant name lookup / autocomplete
CREATE INDEX idx_products_name_trgm ON products USING GIN (f_unaccent(lower(name)) gin_trgm_ops);

SELECT id, name, ts_rank(search, q) AS rank
FROM products, plainto_tsquery('simple', f_unaccent('điện thoại samsung')) AS q
WHERE search @@ q AND in_stock
ORDER BY rank DESC
LIMIT 20;
```

:::vi
## 7. Lỗi hay gặp

- Dùng Elasticsearch làm database chính: không có transaction, near real-time, và mapping khó thay đổi.
- Dual write không có cơ chế đối soát, để ES lệch dần với DB mà không ai biết.
- Analyzer lúc index khác lúc query, dẫn tới "có dữ liệu mà tìm không ra".
- Để Elasticsearch tự đoán mapping (dynamic mapping): một trường số có lúc gửi dạng chuỗi sẽ bị map sai, và mapping đã tạo không sửa được.
- Đặt mọi điều kiện vào `must` thay vì `filter`, mất cache và làm sai điểm liên quan.
- Phân trang sâu bằng `from/size`.
- Không tính trước số shard, hoặc tạo hàng nghìn shard nhỏ.
:::
:::en
## 7. Common mistakes

- Using Elasticsearch as the primary database: no transactions, near real-time, and mappings are hard to change.
- Dual writes with no reconciliation, so ES silently drifts from the DB.
- Different analyzers at index and query time, leading to "the data's there but search can't find it".
- Letting Elasticsearch guess mappings (dynamic mapping): a numeric field sometimes sent as a string gets mapped wrong, and an existing mapping can't be fixed.
- Putting every condition in `must` instead of `filter`, losing caching and distorting relevance scores.
- Deep pagination with `from/size`.
- Not planning shard counts, or creating thousands of tiny shards.
:::

:::vi
## 8. Câu hỏi phỏng vấn
:::
:::en
## 8. Interview questions
:::

<details>
<summary>Q1. Inverted index là gì và vì sao nó nhanh hơn LIKE? / What is an inverted index and why is it faster than LIKE?</summary>

:::vi
Inverted index ánh xạ từ mỗi term đã chuẩn hóa tới danh sách tài liệu chứa term đó, kèm vị trí và tần suất. Khi tìm, engine chỉ cần lấy vài posting list đã sắp xếp rồi giao hoặc hợp chúng, thay vì đọc nội dung từng dòng. `LIKE '%x%'` thì không dùng được B-tree vì không có điểm bắt đầu, nên phải quét toàn bảng và so khớp chuỗi từng dòng. Thêm vào đó, nhờ analyzer, inverted index xử lý được chữ hoa thường, bỏ dấu, từ gốc, và có thông tin để xếp hạng.
:::
:::en
An inverted index maps each normalized term to the list of documents containing it, with positions and frequencies. A search just fetches a few sorted posting lists and intersects or merges them, instead of reading every row's content. `LIKE '%x%'` can't use a B-tree since there's no starting point, so it scans the table and string-matches each row. On top of that, thanks to analyzers, an inverted index handles case, accents and word stems, and carries the statistics needed for ranking.
:::

</details>

<details>
<summary>Q2. Làm sao để người dùng gõ "dien thoai" vẫn tìm ra "Điện thoại"? / How do you make "dien thoai" find "Điện thoại"?</summary>

:::vi
Dùng analyzer có token filter `lowercase` và `asciifolding` để cả lúc index lẫn lúc query đều chuyển về dạng không dấu viết thường. Để không mất độ chính xác cho người gõ có dấu, tôi dùng multi-field: một bản giữ dấu, một bản bỏ dấu, tìm trên cả hai và boost bản giữ dấu. Với PostgreSQL thì dùng extension `unaccent` trong biểu thức `tsvector` và query. Ngoài ra, vì tiếng Việt có từ nhiều âm tiết, tôi dùng match_phrase hoặc boost cụm từ để "dien thoai" đứng liền nhau được điểm cao hơn.
:::
:::en
Use an analyzer with `lowercase` and `asciifolding` token filters so both indexing and querying fold to lowercase without accents. To keep precision for users who type accents, use a multi-field: one accented copy, one folded copy, search both and boost the accented one. In PostgreSQL, use the `unaccent` extension in both the `tsvector` expression and the query. Also, since Vietnamese words span several syllables, use match_phrase or a phrase boost so "dien thoai" as adjacent words scores higher.
:::

</details>

<details>
<summary>Q3. Bạn đồng bộ dữ liệu từ PostgreSQL sang Elasticsearch thế nào để không bị lệch? / How do you sync PostgreSQL to Elasticsearch without drift?</summary>

:::vi
Tôi tránh dual write trực tiếp. Hoặc dùng outbox: ghi sự kiện vào bảng outbox trong cùng transaction với thay đổi dữ liệu, worker đọc và cập nhật ES có retry; hoặc dùng CDC như Debezium đọc WAL qua Kafka. Consumer phải idempotent và chịu được sai thứ tự, nên tôi dùng external version lấy từ cột version của DB, hoặc đọc lại bản mới nhất trước khi index. Thêm một job đối soát định kỳ so số lượng và checksum để phát hiện lệch, và khả năng reindex toàn bộ qua alias khi cần.
:::
:::en
I avoid direct dual writes. Either an outbox: write an event to an outbox table in the same transaction as the data change, and a worker reads it and updates ES with retries; or CDC such as Debezium reading the WAL into Kafka. Consumers must be idempotent and tolerate reordering, so I use external versioning from a DB version column, or re-read the latest row before indexing. Add a periodic reconciliation job comparing counts and checksums to catch drift, and the ability to fully reindex behind an alias when needed.
:::

</details>

<details>
<summary>Q4. Vì sao vừa thêm sản phẩm xong mà tìm chưa thấy? Vì sao trang 5000 của kết quả tìm kiếm lại chậm? / Why isn't a just-added product searchable yet? Why is page 5000 of search results slow?</summary>

:::vi
Câu đầu: Elasticsearch là near real-time, tài liệu mới chỉ tìm thấy sau lần refresh kế tiếp, mặc định khoảng một giây. Nếu một luồng thật sự cần thấy ngay, có thể dùng `refresh=wait_for` khi ghi, nhưng không nên lạm dụng; tốt hơn là màn hình vừa tạo đọc từ database. Câu sau: với `from/size`, mỗi shard phải tính và sắp xếp `from + size` kết quả rồi gửi về node điều phối để gộp, nên chi phí tăng theo độ sâu và số shard. Giải pháp là `search_after` dựa trên giá trị sort của kết quả cuối trang trước, và về sản phẩm thì hiếm ai cần trang 5000, nên có thể giới hạn số trang.
:::
:::en
First: Elasticsearch is near real-time; new documents become searchable after the next refresh, roughly one second by default. If a flow truly needs immediate visibility, write with `refresh=wait_for`, but don't overuse it; better to have the just-created screen read from the database. Second: with `from/size`, every shard must compute and sort `from + size` results and send them to the coordinator to merge, so cost grows with depth and shard count. The fix is `search_after`, keyed on the sort values of the previous page's last hit, and product-wise almost nobody needs page 5000, so limit the page count.
:::

</details>

:::vi
## 9. Tóm tắt

- `LIKE '%x%'` chậm, không hiểu ngôn ngữ, không xếp hạng; full-text search dùng analyzer + inverted index.
- Analyzer = character filter + tokenizer + token filter; index và query phải dùng analyzer tương thích. Với tiếng Việt, dùng `asciifolding` và multi-field.
- BM25 xếp hạng theo tần suất (có bão hòa), độ hiếm của term và độ dài trường; điều kiện lọc đặt trong `filter`.
- Elasticsearch chia index thành shard và replica, near real-time, phân trang sâu dùng `search_after`.
- Database là nguồn sự thật; đồng bộ bằng outbox hoặc CDC, idempotent với external version, reindex qua alias.
- PostgreSQL (`tsvector`, GIN, `pg_trgm`, `unaccent`) thường đủ cho ứng dụng vừa và nhỏ.
:::
:::en
## 9. Summary

- `LIKE '%x%'` is slow, language-blind and unranked; full-text search uses analyzers + an inverted index.
- Analyzer = character filters + tokenizer + token filters; indexing and querying must use compatible analyzers. For Vietnamese, use `asciifolding` and multi-fields.
- BM25 ranks by term frequency (with saturation), term rarity and field length; put filter conditions in `filter`.
- Elasticsearch splits indexes into shards and replicas, is near real-time, and uses `search_after` for deep pagination.
- The database is the source of truth; sync with an outbox or CDC, idempotently with external versions, and reindex behind aliases.
- PostgreSQL (`tsvector`, GIN, `pg_trgm`, `unaccent`) is often enough for small and medium apps.
:::
