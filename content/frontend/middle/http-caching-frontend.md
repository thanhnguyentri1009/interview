---
title_vi: HTTP cache và CDN cho frontend
title_en: HTTP caching and CDNs for the frontend
summary_vi: "Trình duyệt và CDN quyết định dùng cache thế nào: cache key, cách tính tuổi và thời hạn fresh, revalidation bằng ETag và 304, no-cache khác no-store, stale-while-revalidate chạy ra sao theo thời gian. Kèm chiến lược chuẩn cho SPA (HTML luôn kiểm tra lại, asset có hash cache vĩnh viễn), các sự cố khi deploy và cách debug."
summary_en: "How browsers and CDNs decide to use a cached response: cache keys, how age and freshness lifetime are computed, revalidation with ETags and 304s, no-cache vs no-store, and how stale-while-revalidate plays out over time. Plus the standard SPA strategy (always revalidate HTML, cache hashed assets forever), deploy-time failures, and debugging."
tags: http, caching, cdn, performance, deploy, interview
---

:::vi
## 1. Vấn đề: nhanh nhưng phải đúng

Request nhanh nhất là request không cần gửi. Nếu trình duyệt đã có sẵn `app.js` từ lần trước, nó không cần tải lại vài trăm KB, không cần mở kết nối, không cần chờ một round-trip qua mạng di động chậm. Cache đúng cách làm lần truy cập thứ hai gần như tức thì và giảm tải đáng kể cho server.

Nhưng cache là một bài toán **đánh đổi giữa tốc độ và độ mới**. Mỗi bản sao được lưu đều có thể đã lỗi thời so với server. Cache sai thì rất đau: deploy bản mới mà người dùng vẫn thấy bản cũ, hoặc tệ hơn, HTML mới trỏ tới file JS cũ (hoặc ngược lại) làm trắng trang. Câu "bạn thử Ctrl+Shift+R chưa?" thường là dấu hiệu chiến lược cache có vấn đề.

HTTP giải bài toán này bằng một hợp đồng: **server nói trước** mỗi response được giữ bao lâu, ai được giữ, và khi hết hạn thì kiểm tra lại bằng cách nào. Trình duyệt và CDN chỉ làm theo hợp đồng đó. Ở cấp Middle, bạn cần hiểu hợp đồng này đủ sâu để đoán được, với một bộ header cho trước, request tiếp theo sẽ đi tới đâu: dùng luôn bản lưu, hỏi lại server, hay tải mới hoàn toàn.
:::
:::en
## 1. The problem: fast, but correct

The fastest request is the one you never send. If the browser already has `app.js` from last time, it doesn't need to download hundreds of KB, open a connection, or wait a round-trip over a slow mobile network. Done right, caching makes repeat visits almost instant and takes real load off the server.

But caching is a **trade-off between speed and freshness**. Every stored copy may already be out of date relative to the server. Done wrong, it hurts: you deploy a new version and users still see the old one, or worse, new HTML points to old JS (or vice versa) and the page goes blank. "Have you tried Ctrl+Shift+R?" is usually a sign the caching strategy is broken.

HTTP solves this with a contract: **the server states up front** how long each response may be kept, who may keep it, and how to check it once it expires. Browsers and CDNs just follow that contract. At mid level you need to understand it well enough to predict, given a set of headers, where the next request will go: straight from the stored copy, a check with the server, or a full download.
:::

:::vi
## 2. Các tầng cache giữa người dùng và server

Một request có thể được trả lời ở nhiều nơi trước khi tới server gốc (origin). Theo thứ tự request đi qua:

1. **Memory cache của trình duyệt**: bản sao trong RAM gắn với tiến trình đang hiển thị trang, rất nhanh nhưng mất khi đóng tab. Đây là chi tiết triển khai, không được chuẩn HTTP mô tả.
2. **Service Worker** (nếu có): code của bạn chặn request và tự quyết định trả từ Cache Storage hay đi mạng. Nó đứng **trước** HTTP cache và không bị ràng buộc bởi header `Cache-Control` (xem [Web API nâng cao](#/frontend/middle/web-apis)).
3. **HTTP cache trên đĩa** (disk cache): đây là "private cache" theo chuẩn, của riêng một người dùng. Các trình duyệt lớn hiện **phân vùng (partition)** cache này theo site cấp cao nhất, nên cùng một file thư viện tải từ CDN công cộng ở site A sẽ không được dùng lại khi vào site B. Lý do là bảo mật: không cho trang này dò xem bạn đã từng vào trang kia chưa bằng cách đo tốc độ tải.
4. **CDN / reverse proxy**: "shared cache", dùng chung cho mọi người dùng, đặt ở các điểm biên (edge) gần người dùng.
5. **Origin server**.

Sơ đồ dưới đây cho thấy đường đi của một request và điểm mà mỗi tầng có thể trả lời sớm. Một header `Cache-Control` có thể áp dụng cho mọi tầng, hoặc nhắm riêng tầng shared (`s-maxage`, `public`/`private`). Bức tranh nhiều tầng đầy đủ (gồm cache phía server và database) nằm ở [Cache nhiều tầng](#/fullstack/middle/multi-layer-caching).
:::
:::en
## 2. The cache layers between user and server

A request can be answered at several places before it reaches the origin server. In the order a request passes through them:

1. **The browser's memory cache**: an in-RAM copy tied to the process rendering the page, very fast but gone when the tab closes. It's an implementation detail, not described by the HTTP spec.
2. **A Service Worker** (if any): your code intercepts the request and decides whether to answer from Cache Storage or go to the network. It sits **in front of** the HTTP cache and isn't bound by `Cache-Control` (see [Advanced Web APIs](#/frontend/middle/web-apis)).
3. **The on-disk HTTP cache**: the spec's "private cache", owned by one user. Major browsers now **partition** it by top-level site, so the same library file loaded from a public CDN on site A won't be reused on site B. The reason is privacy: it stops one page from probing whether you've visited another by timing how fast a resource loads.
4. **CDN / reverse proxy**: a "shared cache" used by all users, at edge locations close to them.
5. **The origin server**.

The diagram below shows a request's path and where each layer can answer early. A `Cache-Control` header can apply to every layer, or target only shared ones (`s-maxage`, `public`/`private`). The full multi-layer picture (including server-side and database caches) is in [Multi-layer caching](#/fullstack/middle/multi-layer-caching).
:::

```mermaid
flowchart LR
    U["Page requests app.js"] --> MC{"Memory cache hit?"}
    MC -- "Yes" --> Done["Response to page"]
    MC -- "No" --> SW{"Service Worker registered?"}
    SW -- "Yes, answers from Cache Storage" --> Done
    SW -- "No or passes through" --> HC{"HTTP disk cache: fresh copy?"}
    HC -- "Yes" --> Done
    HC -- "No" --> CDN{"CDN edge: fresh copy?"}
    CDN -- "Yes, HIT" --> Done
    CDN -- "No, MISS or stale" --> O["Origin server"]
    O --> CDN
```

:::vi
## 3. Cache key: thế nào là "cùng một tài nguyên"

Trước khi hỏi "bản lưu còn mới không", cache phải tìm được bản lưu. Nó dùng **cache key**:

1. Cơ bản nhất là **method + URL đầy đủ**, gồm cả query string. `/app.js?v=1` và `/app.js?v=2` là hai mục khác nhau. Trong thực tế chỉ response của `GET` (và `HEAD`) được cache; `POST` gần như không bao giờ được dùng lại.
2. Ở trình duyệt có phân vùng, key còn gồm **site cấp cao nhất** (và có thể cả frame) đang tải tài nguyên.
3. Header **`Vary`** trong response bổ sung vào key. `Vary: Accept-Encoding` nghĩa là "response này khác nhau tùy giá trị header `Accept-Encoding` của request", nên cache phải lưu riêng bản gzip, bản brotli. Khi tra cứu, cache chỉ dùng bản lưu nếu các header được liệt kê trong `Vary` của request mới **khớp** với request ban đầu.

Hệ quả thực tế: `Vary` là con dao hai lưỡi. `Vary: Accept-Language` hợp lý nếu bạn trả nội dung theo ngôn ngữ, nhưng mỗi tổ hợp giá trị header là một mục riêng. `Vary: User-Agent` hay `Vary: Cookie` khiến gần như mỗi người dùng có một key riêng, tỉ lệ cache hit ở CDN rơi về gần 0. CDN thường cho cấu hình cache key riêng (bỏ query string không quan trọng như `utm_source`, chuẩn hóa header) chính để tránh điều này.
:::
:::en
## 3. Cache keys: what counts as "the same resource"

Before asking "is my copy fresh?", a cache has to find the copy. It uses a **cache key**:

1. At minimum, **method + full URL**, including the query string. `/app.js?v=1` and `/app.js?v=2` are different entries. In practice only `GET` (and `HEAD`) responses get cached; `POST` responses are almost never reused.
2. In partitioning browsers, the key also includes the **top-level site** (and possibly the frame) loading the resource.
3. The response's **`Vary`** header extends the key. `Vary: Accept-Encoding` means "this response differs by the request's `Accept-Encoding`", so the cache stores the gzip and brotli versions separately. On lookup, a stored copy is only used if the headers listed in `Vary` **match** between the new request and the original one.

The practical consequence: `Vary` cuts both ways. `Vary: Accept-Language` makes sense if you serve content per language, but each combination of header values is a separate entry. `Vary: User-Agent` or `Vary: Cookie` give nearly every user their own key, and the CDN hit ratio drops to almost zero. CDNs usually let you configure the cache key (dropping irrelevant query strings like `utm_source`, normalizing headers) precisely to avoid this.
:::

:::vi
## 4. Freshness: cache tính tuổi và thời hạn thế nào

Mỗi bản lưu ở một trong hai trạng thái: **fresh** (còn tươi, dùng luôn, **không gửi request nào**) hoặc **stale** (đã cũ, phải xử lý thêm). Cache quyết định bằng một phép so sánh đơn giản theo chuẩn HTTP caching (RFC 9111):

**fresh khi và chỉ khi `freshness_lifetime > current_age`**

**Bước 1: tính `freshness_lifetime`** (được giữ bao lâu), lấy nguồn đầu tiên có mặt theo thứ tự ưu tiên:
1. `s-maxage=N` (chỉ shared cache như CDN dùng; trình duyệt bỏ qua).
2. `max-age=N`.
3. `Expires` trừ đi `Date` của response. `Expires` là kiểu cũ, bị `max-age` ghi đè nếu cả hai cùng có.
4. Nếu không có gì: **heuristic freshness**. Cache được phép tự đoán, thường lấy một tỉ lệ nhỏ (chuẩn gợi ý khoảng 10%) của khoảng thời gian từ `Last-Modified` đến lúc nhận response. File sửa lần cuối 100 ngày trước có thể bị coi là fresh khoảng 10 ngày mà không hỏi lại ai. Đây là nguồn gốc của rất nhiều lỗi "sao file cũ vẫn bị cache", nên **luôn đặt `Cache-Control` rõ ràng**.

**Bước 2: tính `current_age`** (bản lưu đã bao nhiêu tuổi). Gần đúng là: giá trị header `Age` mà tầng phía trên gửi kèm (thời gian response đã nằm ở CDN) cộng thời gian response nằm trong cache hiện tại. Có header `Age` là vì `max-age` tính từ lúc **origin tạo response**, không phải từ lúc trình duyệt nhận được. Nếu CDN đã giữ một response `max-age=600` được 590 giây, trình duyệt nhận nó với `Age: 590` và chỉ coi nó fresh thêm 10 giây.

**Bước 3: nếu stale**, cache không xóa bản lưu mà chuyển sang revalidation (mục 6), trừ khi một directive cho phép dùng bản cũ thêm một thời gian (`stale-while-revalidate`, mục 7).
:::
:::en
## 4. Freshness: how a cache computes age and lifetime

Every stored response is in one of two states: **fresh** (use it directly, **sending no request at all**) or **stale** (needs extra work). The cache decides with one simple comparison from the HTTP caching spec (RFC 9111):

**fresh if and only if `freshness_lifetime > current_age`**

**Step 1: compute `freshness_lifetime`** (how long it may be kept), taking the first available source in priority order:
1. `s-maxage=N` (only shared caches like CDNs use it; browsers ignore it).
2. `max-age=N`.
3. `Expires` minus the response's `Date`. `Expires` is the old mechanism and is overridden by `max-age` when both are present.
4. If none: **heuristic freshness**. The cache may guess, typically a small fraction (the spec suggests around 10%) of the time between `Last-Modified` and when the response was received. A file last modified 100 days ago may be treated as fresh for about 10 days without asking anyone. This is behind a great many "why is this old file still cached?" bugs, so **always set `Cache-Control` explicitly**.

**Step 2: compute `current_age`** (how old the copy is). Roughly: the `Age` header sent by the layer above (how long the response sat in the CDN) plus the time it has spent in this cache. The `Age` header exists because `max-age` counts from when **the origin generated the response**, not from when the browser received it. If a CDN has held a `max-age=600` response for 590 seconds, the browser receives it with `Age: 590` and treats it as fresh for only 10 more seconds.

**Step 3: if stale**, the cache doesn't delete the copy; it moves to revalidation (section 6), unless a directive allows serving the old copy for a while (`stale-while-revalidate`, section 7).
:::

:::vi
Sơ đồ quyết định dưới đây gom các bước trên, kể cả nhánh của `no-cache` và `no-store` (giải thích ở mục 5). Hãy dùng nó như một "thuật toán" để đoán hành vi của bất kỳ bộ header nào.
:::
:::en
The decision diagram below combines those steps, including the `no-cache` and `no-store` branches (explained in section 5). Use it as an "algorithm" for predicting the behaviour of any set of headers.
:::

```mermaid
flowchart TD
    A["Request for a URL"] --> B{"Stored response with matching key and Vary?"}
    B -- "No" --> NET["Full request to next layer"]
    B -- "Yes" --> C{"Stored with no-cache?"}
    C -- "Yes" --> REV["Conditional request: If-None-Match"]
    C -- "No" --> D{"freshness_lifetime > current_age?"}
    D -- "Yes, fresh" --> USE["Use stored copy, no network"]
    D -- "No, stale" --> E{"Within stale-while-revalidate window?"}
    E -- "Yes" --> SWR["Serve stale now, revalidate in background"]
    E -- "No" --> REV
    REV --> F{"Server answer"}
    F -- "304 Not Modified" --> UPD["Reuse body, update headers and age"]
    F -- "200 OK" --> NEW["Replace stored copy unless no-store"]
```

:::vi
## 5. Các directive của Cache-Control và vì sao chúng tồn tại

`Cache-Control` có thể xuất hiện ở response (server ra lệnh cho cache) và ở request (client yêu cầu, ví dụ trình duyệt gửi `Cache-Control: no-cache` khi bạn hard reload). Bảng dưới là các directive response quan trọng nhất.
:::
:::en
## 5. Cache-Control directives and why they exist

`Cache-Control` can appear on responses (the server instructing caches) and on requests (the client asking, e.g. the browser sends `Cache-Control: no-cache` on a hard reload). The table below lists the most important response directives.
:::

| Directive | Ý nghĩa / Meaning |
|---|---|
| `max-age=N` | Fresh trong N giây kể từ khi origin tạo response / Fresh for N seconds from when the origin generated it |
| `s-maxage=N` | Như `max-age` nhưng chỉ cho shared cache, ghi đè `max-age` ở đó / Like `max-age` but for shared caches only, overriding `max-age` there |
| `no-cache` | **Được** lưu, nhưng phải revalidate trước mỗi lần dùng / **May** store, but must revalidate before every use |
| `no-store` | Không được lưu ở bất kỳ đâu / Must not be stored anywhere |
| `private` | Chỉ private cache (trình duyệt) được lưu / Only private caches (the browser) may store it |
| `public` | Shared cache được lưu, kể cả khi request có `Authorization` / Shared caches may store it, even for requests with `Authorization` |
| `immutable` | Không đổi trong thời gian fresh, đừng revalidate kể cả khi reload / Won't change while fresh, don't revalidate even on reload |
| `must-revalidate` | Đã stale thì không được dùng nếu chưa revalidate thành công / Once stale, must not be used without successful revalidation |
| `stale-while-revalidate=N` | Sau khi stale, được trả bản cũ thêm N giây trong lúc revalidate ngầm / After going stale, may serve the old copy for N more seconds while revalidating in the background |
| `stale-if-error=N` | Được trả bản cũ thêm N giây nếu origin lỗi / May serve the old copy for N more seconds if the origin errors |

:::vi
**`no-cache` không có nghĩa là "không cache".** Đây là bẫy kinh điển trong phỏng vấn. `no-cache` nghĩa là "lưu được, nhưng lần nào dùng cũng phải hỏi server trước". Lợi ích: nếu nội dung không đổi, server chỉ trả `304` không có body, tiết kiệm băng thông mà vẫn đảm bảo độ mới tuyệt đối. Muốn tuyệt đối không lưu (trang chứa dữ liệu nhạy cảm, để người dùng sau trên máy dùng chung không đọc được từ đĩa) thì dùng `no-store`. Một tác dụng phụ đáng biết: `no-store` trên trang HTML từng khiến trang không đủ điều kiện vào back/forward cache ở một số trình duyệt, làm nút Back chậm hơn; hành vi này đang thay đổi tùy trình duyệt.

**`private` và `public`** tồn tại vì shared cache nguy hiểm hơn private cache: một bản lưu ở CDN sẽ được trả cho **người khác**. Mặc định, chuẩn cấm shared cache lưu response của request có header `Authorization`, trừ khi response ghi rõ `public` (hoặc `s-maxage`, `must-revalidate`). Với response cá nhân hóa dựa trên cookie, bạn phải tự đánh dấu `private`, vì cache không tự biết cookie đó có làm nội dung khác đi hay không.

**`immutable`** giải quyết một chi tiết của reload: khi người dùng bấm reload, trình duyệt có thể revalidate cả những file vẫn còn fresh "cho chắc". Với file có content hash, việc đó là thừa. Không phải trình duyệt nào cũng hỗ trợ directive này, nhưng thêm vào thì vô hại.

**`must-revalidate`** tồn tại vì chuẩn cho phép cache trả bản stale trong một số tình huống (ví dụ mất kết nối tới origin). Directive này cấm điều đó: thà báo lỗi còn hơn trả dữ liệu cũ.
:::
:::en
**`no-cache` does not mean "don't cache".** This is the classic interview trap. `no-cache` means "you may store it, but ask the server before every use". The benefit: if nothing changed, the server returns a bodyless `304`, saving bandwidth while guaranteeing freshness. To forbid storing entirely (pages with sensitive data, so the next person on a shared machine can't read it from disk), use `no-store`. A side effect worth knowing: `no-store` on an HTML page has made it ineligible for the back/forward cache in some browsers, making the Back button slower; this behaviour is changing and varies by browser.

**`private` and `public`** exist because shared caches are riskier than private ones: a copy at the CDN gets served to **other people**. By default, the spec forbids shared caches from storing responses to requests carrying an `Authorization` header unless the response explicitly says `public` (or `s-maxage`, `must-revalidate`). For responses personalised by cookie you must mark them `private` yourself, because the cache can't know whether that cookie changes the content.

**`immutable`** addresses a reload detail: when the user hits reload, the browser may revalidate even still-fresh files "just in case". For content-hashed files that's wasted work. Not every browser supports the directive, but adding it is harmless.

**`must-revalidate`** exists because the spec allows caches to serve stale copies in some situations (e.g. when the origin is unreachable). This directive forbids that: an error is better than old data.
:::

:::vi
## 6. Revalidation: ETag, If-None-Match và 304

Khi bản lưu stale (hoặc có `no-cache`), cache không vứt nó đi mà gửi một **conditional request**: "tôi đang có phiên bản X, nó còn đúng không?". Cơ chế gồm hai cặp header:

- **ETag / If-None-Match**: server gửi `ETag: "9f8e7d"`, một định danh cho đúng phiên bản nội dung đó (thường là hash nội dung, hoặc kết hợp kích thước và thời gian sửa file). Lần sau cache gửi `If-None-Match: "9f8e7d"`.
- **Last-Modified / If-Modified-Since**: server gửi thời điểm sửa cuối, cache gửi lại thời điểm đó. ETag chính xác hơn vì `Last-Modified` chỉ có độ phân giải tới giây, và có thể đổi khi file được copy lại dù nội dung giữ nguyên. Nếu có cả hai, server ưu tiên `If-None-Match`.

Server so sánh và trả lời:
1. **Không đổi**: `304 Not Modified`, **không có body**. Cache giữ body cũ, cập nhật các header mới đi kèm 304 (ví dụ `Cache-Control`, `ETag`), và đặt lại tuổi về 0. Bản lưu lại fresh thêm một chu kỳ.
2. **Đã đổi**: `200 OK` với body và ETag mới, thay thế bản lưu.

ETag có hai loại. **Strong** (`"abc"`) nghĩa là giống hệt từng byte. **Weak** (`W/"abc"`) nghĩa là tương đương về ý nghĩa, đủ cho việc revalidate. Một số server như nginx tự đổi ETag sang weak khi nén gzip lúc phục vụ, vì byte gửi đi đã khác file gốc.

Một bẫy khi có nhiều server sau load balancer: nếu mỗi máy tạo ETag từ inode hoặc thời gian sửa file của riêng nó, cùng một file lại có ETag khác nhau trên mỗi máy, và revalidation gần như luôn trả `200`. Hãy đảm bảo ETag chỉ phụ thuộc nội dung.

Cái giá của revalidation: vẫn tốn **một round-trip**. Với HTML nhỏ, round-trip là chi phí chính và 304 tiết kiệm không nhiều; với file lớn thì 304 tiết kiệm đáng kể. Với asset có hash, cách tốt nhất là không hỏi lại gì cả (mục 8).
:::
:::en
## 6. Revalidation: ETag, If-None-Match and 304

When a stored copy is stale (or marked `no-cache`), the cache doesn't throw it away; it sends a **conditional request**: "I have version X, is it still valid?". There are two header pairs:

- **ETag / If-None-Match**: the server sends `ETag: "9f8e7d"`, an identifier for exactly that version of the content (often a content hash, or a combination of size and modification time). Next time the cache sends `If-None-Match: "9f8e7d"`.
- **Last-Modified / If-Modified-Since**: the server sends the last modification time and the cache echoes it back. ETags are more precise, since `Last-Modified` has one-second resolution and can change when a file is re-copied even though its content didn't. If both are present, the server prefers `If-None-Match`.

The server compares and answers:
1. **Unchanged**: `304 Not Modified`, **no body**. The cache keeps the old body, applies the new headers sent with the 304 (e.g. `Cache-Control`, `ETag`), and resets the age to 0. The copy is fresh for another cycle.
2. **Changed**: `200 OK` with the new body and ETag, replacing the stored copy.

ETags come in two kinds. **Strong** (`"abc"`) means byte-for-byte identical. **Weak** (`W/"abc"`) means semantically equivalent, which is enough for revalidation. Some servers such as nginx turn an ETag into a weak one when gzipping on the fly, because the bytes sent differ from the file.

A trap with several servers behind a load balancer: if each machine builds ETags from its own inode or file modification time, the same file gets different ETags on each machine and revalidation almost always returns `200`. Make sure ETags depend only on content.

The cost of revalidation: it still takes **one round-trip**. For small HTML, the round-trip is the main cost and a 304 saves little; for large files a 304 saves a lot. For hashed assets, the best option is not to ask at all (section 8).
:::

```http
GET /index.html HTTP/1.1

HTTP/1.1 200 OK
Cache-Control: no-cache
ETag: "v42-9f8e7d"
Content-Type: text/html

GET /index.html HTTP/1.1
If-None-Match: "v42-9f8e7d"

HTTP/1.1 304 Not Modified
Cache-Control: no-cache
ETag: "v42-9f8e7d"
```

:::vi
## 7. Theo dõi một response qua thời gian

Hãy theo dõi một API công khai trả `Cache-Control: max-age=60, stale-while-revalidate=30` kèm ETag, được trình duyệt gọi lại nhiều lần. Bảng ghi trạng thái bản lưu ở mỗi thời điểm.
:::
:::en
## 7. Following one response over time

Follow a public API that returns `Cache-Control: max-age=60, stale-while-revalidate=30` with an ETag, requested repeatedly by the browser. The table tracks the stored copy's state at each moment.
:::

| t (s) | Sự kiện / Event | Tuổi / Age | Trạng thái / State | Mạng / Network | Kết quả / Result |
|---|---|---|---|---|---|
| 0 | Lần đầu / First request | - | không có / none | `200`, ETag `"a1"` | Lưu / stored |
| 20 | Gọi lại / Request | 20 | fresh (20 < 60) | không / none | Dùng bản lưu / served from cache |
| 70 | Gọi lại / Request | 70 | stale, trong cửa sổ SWR (70 < 90) | ngầm / background `If-None-Match: "a1"` → `304` | Trả bản cũ ngay, tuổi về 0 / old copy served instantly, age reset |
| 100 | Gọi lại / Request | 30 | fresh | không / none | Dùng bản lưu / served from cache |
| 200 | Gọi lại / Request | 130 | stale, ngoài cửa sổ SWR (130 > 90) | chặn chờ / blocking `If-None-Match: "a1"` → `200`, ETag `"a2"` | Chờ mạng, nhận bản mới / waits, gets new data |

:::vi
Ba điều đáng chú ý trong bảng:
- Ở t=20 không có request nào rời khỏi trình duyệt. Đây là lợi ích lớn nhất của `max-age` nhưng cũng là rủi ro: nếu server đổi dữ liệu ở t=10, người dùng không biết cho tới khi hết hạn.
- Ở t=70, người dùng nhận dữ liệu ngay như cache hit, còn việc kiểm tra diễn ra ngầm. Cái giá là dữ liệu có thể cũ thêm tối đa 30 giây. Đây chính là ý tưởng của ISR trong Next.js (xem [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)) và của các thư viện như SWR, React Query, chỉ khác là chúng làm ở tầng ứng dụng.
- Ở t=200, cửa sổ SWR đã qua, nên request phải chờ server. `stale-while-revalidate` chỉ có tác dụng với tài nguyên được gọi thường xuyên; tài nguyên ít người gọi thì vẫn thường xuyên phải chờ.

Hỗ trợ `stale-while-revalidate` ở trình duyệt và CDN không hoàn toàn đồng đều; nhiều đội chỉ dùng nó ở tầng CDN, nơi họ kiểm soát được hành vi.
:::
:::en
Three things worth noticing:
- At t=20 no request leaves the browser at all. That's the biggest benefit of `max-age` and also its risk: if the server's data changed at t=10, the user won't know until the copy expires.
- At t=70 the user gets data instantly, like a cache hit, while the check happens in the background. The price is data up to 30 seconds staler. That's exactly the idea behind Next.js ISR (see [CSR, SSR, SSG, ISR](#/frontend/middle/ssr-ssg-csr)) and libraries like SWR and React Query, which do it at the application layer.
- At t=200 the SWR window has passed, so the request waits for the server. `stale-while-revalidate` only helps for frequently requested resources; rarely requested ones still wait often.

Support for `stale-while-revalidate` isn't entirely uniform across browsers and CDNs; many teams only rely on it at the CDN, where they control the behaviour.
:::

:::vi
## 8. Chiến lược chuẩn cho ứng dụng frontend

Vấn đề cốt lõi khi deploy: HTML và asset phải **khớp phiên bản**. HTML bản 2 trỏ tới `index-B.js`; nếu người dùng nhận HTML bản 2 nhưng JS bản 1 (hoặc ngược lại), ứng dụng hỏng. Ta không thể bắt mọi cache xóa cùng lúc, nên cách giải là làm cho **mỗi phiên bản asset có URL riêng**.

Bundler hiện đại (Vite, webpack, Next.js) làm việc này bằng **content hash** trong tên file: `assets/index-3f9a1c.js`. Nội dung đổi thì hash đổi, nên tên đổi. Từ đó suy ra chiến lược:

**1. Asset có hash (JS, CSS, font, ảnh được bundle):** cache "vĩnh viễn".
`Cache-Control: public, max-age=31536000, immutable` (một năm). Không bao giờ cần invalidate vì một URL luôn ứng với đúng một nội dung. Nếu file đổi, nó sẽ có URL mới, cache cũ đơn giản là không còn ai hỏi tới.

**2. HTML (điểm vào, `index.html`):** luôn kiểm tra lại.
`Cache-Control: no-cache` kèm ETag. HTML là **thứ duy nhất có URL cố định** mà lại trỏ tới mọi thứ khác, nên nó phải luôn mới. HTML nhỏ, revalidate rẻ. Ngay sau deploy, request kế tiếp nhận HTML mới, HTML mới trỏ tới tên file mới, và các file mới chưa có trong cache nên được tải về.

**3. File không có hash nhưng URL cố định** (`/favicon.ico`, `/robots.txt`, ảnh người dùng upload): `max-age` ngắn vừa phải, có thể thêm `stale-while-revalidate`. Không đặt một năm, vì bạn không có cách nào thu hồi.

**4. API response:** tùy dữ liệu. Dữ liệu riêng của người dùng: `private, no-cache` hoặc `no-store`. Dữ liệu công khai ít đổi: `public, s-maxage=60, stale-while-revalidate=300` để CDN gánh tải còn trình duyệt vẫn hỏi lại thường xuyên.

**Thứ tự deploy cũng quan trọng.** Upload asset mới lên trước, rồi mới đổi HTML. Nếu làm ngược lại, sẽ có một khoảng ngắn HTML mới trỏ tới file chưa tồn tại.

**Đừng xóa asset cũ ngay.** Sơ đồ dưới đây cho thấy vì sao: một người dùng mở tab lúc 9h với bản 1. Bạn deploy bản 2 lúc 10h và xóa asset bản 1. Lúc 10h05 họ bấm sang trang Cài đặt; router lazy-load chunk `settings-v1.js` mà HTML bản 1 đã biết tên. File đó không còn, và họ gặp lỗi "Failed to fetch dynamically imported module". Giữ asset của vài bản deploy trước, và bắt lỗi tải chunk để reload trang.
:::
:::en
## 8. The standard strategy for frontend apps

The core deploy problem: HTML and assets must **match versions**. Version 2 HTML points to `index-B.js`; if a user gets version 2 HTML with version 1 JS (or vice versa), the app breaks. We can't make every cache flush at the same instant, so the fix is to give **every asset version its own URL**.

Modern bundlers (Vite, webpack, Next.js) do this with a **content hash** in the filename: `assets/index-3f9a1c.js`. Change the content and the hash changes, so the name changes. The strategy follows:

**1. Hashed assets (bundled JS, CSS, fonts, images):** cache "forever".
`Cache-Control: public, max-age=31536000, immutable` (one year). They never need invalidation because a URL always maps to exactly one content. If the file changes, it gets a new URL, and the old cache entry simply stops being requested.

**2. HTML (the entry point, `index.html`):** always revalidate.
`Cache-Control: no-cache` with an ETag. HTML is **the only thing with a fixed URL** that points to everything else, so it must always be fresh. It's small, so revalidation is cheap. Right after a deploy, the next request gets the new HTML, which points to new filenames, which aren't cached yet and so get downloaded.

**3. Unhashed files at fixed URLs** (`/favicon.ico`, `/robots.txt`, user-uploaded images): a moderate `max-age`, possibly with `stale-while-revalidate`. Not a year, because you'd have no way to take it back.

**4. API responses:** depends on the data. Per-user data: `private, no-cache` or `no-store`. Public, rarely changing data: `public, s-maxage=60, stale-while-revalidate=300` so the CDN absorbs the load while browsers still check often.

**Deploy order matters too.** Upload new assets first, then switch the HTML. The reverse leaves a short window where new HTML points to files that don't exist yet.

**Don't delete old assets immediately.** The diagram below shows why: a user opens a tab at 9:00 on version 1. You deploy version 2 at 10:00 and delete version 1's assets. At 10:05 they navigate to Settings; the router lazy-loads `settings-v1.js`, whose name version 1's HTML already knew. The file is gone and they hit "Failed to fetch dynamically imported module". Keep assets from a few previous deploys, and catch chunk-load errors to reload the page.
:::

```mermaid
sequenceDiagram
    participant B as Browser tab
    participant C as CDN
    participant O as Origin
    B->>C: 09:00 GET index.html
    C->>O: MISS, fetch v1 HTML
    O-->>B: v1 HTML referencing main-v1.js and settings-v1.js
    B->>C: GET main-v1.js
    C-->>B: 200, cached for one year
    Note over O: 10:00 deploy v2 and delete v1 assets
    B->>C: 10:05 user opens Settings, GET settings-v1.js
    C->>O: MISS, never requested before
    O-->>B: 404 Not Found
    Note over B: Failed to fetch dynamically imported module
    B->>C: reload, GET index.html with If-None-Match
    C-->>B: 200 v2 HTML referencing settings-v2.js
```

```nginx
location /assets/ {
  # Hashed filenames: safe to cache for a year
  add_header Cache-Control "public, max-age=31536000, immutable";
  try_files $uri =404;
}

location / {
  # HTML entry point: always revalidate so new deploys show up immediately
  add_header Cache-Control "no-cache";
  try_files $uri /index.html;
}
```

```js
// Vite fires this event when a preloaded or lazy chunk fails to load
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  // Guard against reload loops if the new deploy is broken too
  if (!sessionStorage.getItem('chunk-reload')) {
    sessionStorage.setItem('chunk-reload', '1')
    window.location.reload()
  }
})
```

:::vi
Lưu ý chỗ `try_files $uri =404` trong cấu hình trên: với thư mục `/assets/`, file không tồn tại phải trả 404 thật. Nếu để rơi về `index.html` như các route của SPA, trình duyệt sẽ nhận HTML với status 200 cho một request JS, cố chạy nó như JavaScript và báo lỗi khó hiểu kiểu MIME type sai. Tệ hơn, CDN có thể cache câu trả lời sai đó cả năm theo header của thư mục assets.
:::
:::en
Note the `try_files $uri =404` in the config above: inside `/assets/`, a missing file must return a real 404. If it falls back to `index.html` like the SPA's routes, the browser receives HTML with status 200 for a JS request, tries to run it as JavaScript and reports a confusing MIME-type error. Worse, the CDN may cache that wrong answer for a year under the assets folder's headers.
:::

:::vi
## 9. CDN hoạt động thế nào

**CDN** (Content Delivery Network) là mạng lưới server đặt ở nhiều nơi (PoP, edge). Người dùng ở Hà Nội được phục vụ từ edge gần nhất thay vì đi tới origin ở xa: giảm độ trễ mạng (round-trip ngắn hơn, bắt tay TLS nhanh hơn) và giảm tải cho origin.

Khi một request tới edge, các bước diễn ra như sau:
1. Edge tính **cache key** (URL, cộng các phần được cấu hình, cộng `Vary`).
2. Tra cache cục bộ. **HIT** và còn fresh (theo `s-maxage`, nếu không có thì `max-age`): trả ngay, kèm header `Age`.
3. **MISS**, hoặc stale: gửi request tới origin (hoặc tới một tầng cache trung gian, tùy nhà cung cấp). Nếu có bản stale kèm ETag, edge gửi conditional request.
4. Khi nhiều người dùng cùng MISS một URL trong một lúc, nhiều CDN gộp lại thành **một** request tới origin (request collapsing) rồi trả kết quả cho tất cả. Điều này bảo vệ origin khi một file nóng vừa hết hạn.
5. Lưu response nếu header cho phép, rồi trả cho người dùng.

Một chi tiết hay bị bỏ qua: mỗi edge có cache riêng. Purge xong không có nghĩa là mọi edge có bản mới cùng lúc, chỉ là edge sẽ hỏi lại origin ở lần request tiếp theo. Và edge ít người dùng sẽ MISS thường xuyên hơn edge đông người.

**Purge / invalidation**: với asset có hash gần như không bao giờ cần purge. Với HTML và API, có hai cách: đặt `s-maxage` ngắn để tự hết hạn, hoặc purge theo URL hay tag khi deploy. Cách thứ hai cho phép `s-maxage` dài (CDN gánh nhiều tải) mà vẫn cập nhật ngay khi cần; nhiều framework và nền tảng hosting dựa vào cơ chế này cho việc revalidate theo yêu cầu.

**Bảo mật**: không bao giờ để response chứa dữ liệu riêng của một người dùng bị CDN cache rồi trả cho người khác. Response có dữ liệu cá nhân phải là `private` hoặc `no-store`. Nhiều CDN mặc định không cache response có `Set-Cookie`, nhưng đừng dựa vào mặc định. Lỗi cấu hình kiểu "cache mọi thứ dưới `/api`" đã từng gây lộ dữ liệu giữa người dùng trong thực tế. Một biến thể khác là **web cache deception**: kẻ tấn công lừa nạn nhân mở `/account/profile.css`, server vẫn trả trang tài khoản, còn CDN thấy đuôi `.css` nên cache lại cho mọi người.
:::
:::en
## 9. How CDNs work

A **CDN** (Content Delivery Network) is a network of servers in many locations (PoPs, edges). A user in Hanoi is served from the nearest edge instead of a distant origin: lower network latency (shorter round-trips, faster TLS handshakes) and less load on the origin.

When a request reaches an edge:
1. The edge computes the **cache key** (URL, plus configured parts, plus `Vary`).
2. It looks up its local cache. **HIT** and fresh (per `s-maxage`, otherwise `max-age`): answer immediately, with an `Age` header.
3. **MISS**, or stale: send a request to the origin (or to an intermediate cache tier, depending on the provider). If it holds a stale copy with an ETag, it sends a conditional request.
4. When many users miss the same URL at once, many CDNs merge them into **one** origin request (request collapsing) and answer all of them with the result. That protects the origin when a hot file has just expired.
5. Store the response if the headers allow it, then return it.

An often-missed detail: each edge has its own cache. A purge doesn't mean every edge has the new copy at once, only that each edge will ask the origin on its next request. And a quiet edge misses more often than a busy one.

**Purge / invalidation**: hashed assets almost never need purging. For HTML and APIs there are two options: a short `s-maxage` so entries expire on their own, or purging by URL or tag on deploy. The second lets you use a long `s-maxage` (the CDN absorbs more load) while still updating instantly when needed; many frameworks and hosting platforms build on-demand revalidation on this mechanism.

**Security**: never let a response containing one user's data be cached by the CDN and served to someone else. Responses with personal data must be `private` or `no-store`. Many CDNs don't cache responses with `Set-Cookie` by default, but don't rely on defaults. Misconfigurations like "cache everything under `/api`" have caused real cross-user data leaks. A related attack is **web cache deception**: the attacker tricks a victim into opening `/account/profile.css`, the server still returns the account page, and the CDN sees `.css` and caches it for everyone.
:::

```mermaid
sequenceDiagram
    participant U1 as User A
    participant U2 as User B
    participant E as CDN edge
    participant O as Origin
    U1->>E: GET /api/products
    E->>O: MISS, forward request
    O-->>E: 200, s-maxage=60, stale-while-revalidate=300
    E-->>U1: 200, Age 0
    U2->>E: GET /api/products, 30s later
    E-->>U2: HIT, Age 30, origin not contacted
    Note over E: 90s later the copy is stale but inside the SWR window
    U1->>E: GET /api/products
    E-->>U1: stale copy served instantly
    E->>O: background revalidation with If-None-Match
    O-->>E: 304, copy is fresh again
```

:::vi
## 10. Debug cache

Khi nghi ngờ cache, hãy trả lời câu hỏi: **request này được trả lời ở tầng nào?**

- **DevTools → Network**: cột Size hiện `(memory cache)`, `(disk cache)`, `(ServiceWorker)` hoặc kích thước thật. Status `304` là revalidate thành công. Checkbox "Disable cache" chỉ có tác dụng khi DevTools đang mở, nên đừng quên tắt nó khi muốn quan sát hành vi thật.
- Xem **Response Headers**: `Cache-Control`, `ETag`, `Age`, `Vary` và header debug của CDN. `Age` lớn nghĩa là bản này đến từ shared cache và đã nằm đó lâu. Tên header debug tùy nhà cung cấp (ví dụ `X-Cache`, `cf-cache-status`).
- **Reload thường** có thể khiến trình duyệt revalidate tài nguyên chính; **hard reload** gửi request kèm `Cache-Control: no-cache` để bỏ qua cache. Hành vi chi tiết khác nhau giữa các trình duyệt, nên đừng kết luận chỉ từ một lần F5. Mở link trong tab mới để thấy hành vi điều hướng bình thường của người dùng.
- Dùng `curl -I https://site.com/assets/x.js` để xem header mà không bị cache trình duyệt xen vào. Gọi hai lần liên tiếp để thấy CDN chuyển từ MISS sang HIT.
- Nếu có Service Worker, kiểm tra tab **Application**: SW có thể trả bản cũ bất kể header HTTP. Đây là nguyên nhân hay bị bỏ sót nhất của lỗi "deploy rồi mà vẫn thấy bản cũ".
:::
:::en
## 10. Debugging caching

When you suspect caching, answer one question: **which layer answered this request?**

- **DevTools → Network**: the Size column shows `(memory cache)`, `(disk cache)`, `(ServiceWorker)` or the real size. A `304` means a successful revalidation. The "Disable cache" checkbox only applies while DevTools is open, so turn it off when you want to observe real behaviour.
- Check **Response Headers**: `Cache-Control`, `ETag`, `Age`, `Vary` and the CDN's debug headers. A large `Age` means the copy came from a shared cache and has sat there a while. Debug header names vary by provider (e.g. `X-Cache`, `cf-cache-status`).
- A **normal reload** may make the browser revalidate the main resource; a **hard reload** sends requests with `Cache-Control: no-cache` to bypass caches. Exact behaviour differs across browsers, so don't conclude from one F5. Open the link in a new tab to see a user's normal navigation behaviour.
- Use `curl -I https://site.com/assets/x.js` to see headers without the browser cache in the way. Call it twice in a row to watch the CDN go from MISS to HIT.
- If there's a Service Worker, check the **Application** tab: an SW can serve old content regardless of HTTP headers. It's the most commonly overlooked cause of "I deployed but still see the old version".
:::

:::vi
## 11. Lỗi hay gặp

- Nghĩ `no-cache` là "không cache" và dùng nó cho dữ liệu nhạy cảm (đúng phải là `no-store`).
- Cache `index.html` với `max-age` dài: deploy xong người dùng vẫn thấy bản cũ cho tới khi hết hạn, và bạn không có cách nào thu hồi bản đã nằm trong trình duyệt của họ.
- Asset không có hash nhưng đặt `max-age` một năm: không cách nào cập nhật ngoài đổi URL.
- Dùng query string `?v=2` thủ công thay vì content hash; quên tăng là lỗi, và một số cache bỏ qua query string trong key.
- Xóa chunk cũ ngay khi deploy, làm hỏng các tab đang mở; hoặc deploy HTML trước asset.
- Để thư mục assets rơi về `index.html` khi file không tồn tại, khiến CDN cache HTML dưới tên file JS.
- Để CDN cache response có dữ liệu cá nhân; dùng `Vary: Cookie` hoặc `Vary: User-Agent` làm sập tỉ lệ hit.
- Không đặt `Cache-Control`, để trình duyệt dùng heuristic freshness khó đoán.
- ETag khác nhau giữa các server sau load balancer, làm revalidation luôn trả 200.
:::
:::en
## 11. Common mistakes

- Thinking `no-cache` means "don't cache" and using it for sensitive data (it should be `no-store`).
- Caching `index.html` with a long `max-age`: after a deploy users see the old version until it expires, and you have no way to recall the copy sitting in their browser.
- Giving unhashed assets a one-year `max-age`: no way to update them except changing the URL.
- Hand-maintained `?v=2` query strings instead of content hashes; forgetting to bump them is a bug, and some caches ignore query strings in the key.
- Deleting old chunks on deploy, breaking open tabs; or deploying HTML before assets.
- Letting the assets folder fall back to `index.html` for missing files, so the CDN caches HTML under a JS filename.
- Letting the CDN cache responses with personal data; using `Vary: Cookie` or `Vary: User-Agent` and killing the hit ratio.
- Not setting `Cache-Control`, leaving the browser to unpredictable heuristic freshness.
- ETags differing across servers behind a load balancer, so revalidation always returns 200.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. no-cache và no-store khác nhau thế nào? / What's the difference between no-cache and no-store?</summary>

:::vi
`no-cache` cho phép lưu response, nhưng trước mỗi lần dùng phải revalidate với server, thường bằng `If-None-Match` với ETag; nếu không đổi thì server trả 304 không có body và trình duyệt dùng bản đã lưu. `no-store` cấm lưu hoàn toàn ở mọi tầng, mỗi lần đều tải lại toàn bộ. `no-cache` hợp cho HTML: luôn mới mà vẫn tiết kiệm băng thông. `no-store` dành cho dữ liệu nhạy cảm như trang tài khoản ngân hàng, để không có gì nằm lại trên đĩa.
:::
:::en
`no-cache` allows storing the response but requires revalidation with the server before each use, typically `If-None-Match` with an ETag; if unchanged, the server returns a bodyless 304 and the browser uses its copy. `no-store` forbids storing at any layer, so it's fully re-downloaded every time. `no-cache` suits HTML: always fresh, still saving bandwidth. `no-store` is for sensitive data like a bank account page, so nothing stays on disk.
:::

</details>

<details>
<summary>Q2. Bạn cấu hình cache cho một SPA build bằng Vite thế nào? / How would you configure caching for a Vite-built SPA?</summary>

:::vi
Asset trong `assets/` có content hash trong tên, nên tôi đặt `public, max-age=31536000, immutable`: một URL luôn ứng với một nội dung, nên cache một năm mà không bao giờ cần invalidate. `index.html` là thứ duy nhất có URL cố định trỏ tới mọi thứ khác, nên đặt `no-cache` kèm ETag để mỗi lần mở đều kiểm tra; deploy xong người dùng nhận ngay HTML mới trỏ tới asset mới. Khi deploy tôi upload asset trước rồi mới đổi HTML, giữ lại asset của vài bản trước để các tab đang mở không lỗi tải chunk, và bắt sự kiện `vite:preloadError` để reload nếu vẫn xảy ra. Thư mục assets phải trả 404 thật khi thiếu file, không rơi về `index.html`.
:::
:::en
Files in `assets/` have content hashes in their names, so I set `public, max-age=31536000, immutable`: a URL always maps to one content, so a year of caching never needs invalidation. `index.html` is the only fixed URL that points to everything else, so it gets `no-cache` with an ETag and is checked on every visit; right after a deploy users get new HTML pointing to new assets. On deploy I upload assets first and switch HTML last, keep assets from a few previous versions so open tabs don't fail to load chunks, and listen for `vite:preloadError` to reload if it still happens. The assets folder must return a real 404 for missing files, not fall back to `index.html`.
:::

</details>

<details>
<summary>Q3. Response có max-age=600 và Age: 590. Trình duyệt dùng nó được bao lâu? / A response has max-age=600 and Age: 590. How long can the browser use it?</summary>

:::vi
Khoảng 10 giây. `max-age` tính từ lúc origin tạo response, không phải từ lúc trình duyệt nhận. Header `Age: 590` cho biết response đã nằm ở shared cache (thường là CDN) 590 giây, nên tuổi hiện tại đã là 590. Bản lưu fresh khi thời hạn lớn hơn tuổi, tức còn khoảng 10 giây. Sau đó trình duyệt phải revalidate. Nếu response có thêm `s-maxage`, CDN dùng `s-maxage` còn trình duyệt bỏ qua nó và vẫn dùng `max-age`.
:::
:::en
About 10 seconds. `max-age` counts from when the origin generated the response, not from when the browser received it. `Age: 590` says the response has sat in a shared cache (usually the CDN) for 590 seconds, so its current age is already 590. A copy is fresh while its lifetime exceeds its age, which leaves about 10 seconds. After that the browser must revalidate. If the response also had `s-maxage`, the CDN would use that while the browser ignores it and still uses `max-age`.
:::

</details>

<details>
<summary>Q4. Sau khi deploy, một số người dùng báo trang trắng. Bạn nghi ngờ gì? / After a deploy, some users report a blank page. What do you suspect?</summary>

:::vi
Tôi nghi lệch phiên bản giữa HTML và asset. Một: HTML được cache quá lâu ở trình duyệt hoặc CDN, nên vẫn trỏ tới file JS cũ đã bị xóa. Hai: người dùng đang mở tab cũ, khi điều hướng thì lazy-load một chunk cũ không còn tồn tại. Ba: Service Worker phục vụ bản cũ. Bốn: thư mục assets rơi về `index.html` cho file thiếu, và CDN đã cache HTML dưới tên file JS. Tôi kiểm tra header `Cache-Control` và `Age` của HTML, xem console có lỗi 404, lỗi MIME type hay lỗi tải module không, và gọi `curl -I` thẳng vào URL asset. Cách sửa: HTML dùng `no-cache`, giữ asset cũ một thời gian, purge HTML trên CDN khi deploy, assets trả 404 thật, và bắt lỗi tải chunk để reload.
:::
:::en
I'd suspect a version mismatch between HTML and assets. One: the HTML was cached too long in the browser or CDN, so it still points to old JS files that were deleted. Two: users with an old tab open lazy-load an old chunk that no longer exists. Three: a Service Worker is serving the old version. Four: the assets folder falls back to `index.html` for missing files, and the CDN cached HTML under a JS filename. I'd check the HTML's `Cache-Control` and `Age`, look for 404s, MIME-type errors or module-load errors in the console, and `curl -I` the asset URL directly. Fixes: `no-cache` for HTML, keep old assets for a while, purge the CDN's HTML on deploy, real 404s for assets, and catch chunk-load errors to reload.
:::

</details>

<details>
<summary>Q5. stale-while-revalidate là gì, dùng khi nào? / What is stale-while-revalidate and when is it useful?</summary>

:::vi
Đó là directive cho phép cache trả ngay bản đã hết hạn trong một cửa sổ thời gian thêm, đồng thời revalidate ngầm để lần sau có bản mới. Ví dụ `max-age=60, stale-while-revalidate=30`: từ giây 0 đến 60 dùng thẳng cache, từ 60 đến 90 trả bản cũ ngay và cập nhật ngầm, sau 90 thì phải chờ server. Người dùng không phải chờ, đổi lại có thể thấy dữ liệu cũ hơn một chút. Hợp với nội dung công khai chịu được độ trễ như danh sách sản phẩm, bài viết; không hợp với số dư tài khoản hay tồn kho cần chính xác. Cùng ý tưởng với ISR của Next.js và thư viện SWR, React Query.
:::
:::en
It's a directive that lets a cache serve an expired copy immediately during an extra window while revalidating in the background, so the next request gets fresh data. With `max-age=60, stale-while-revalidate=30`: from 0 to 60 seconds the cache is used directly, from 60 to 90 the old copy is served instantly and refreshed in the background, after 90 the request waits for the server. Users don't wait, at the cost of occasionally slightly stale content. It suits public content that tolerates some delay, like product listings or articles; not account balances or inventory that must be exact. Same idea as Next.js ISR and the SWR and React Query libraries.
:::

</details>

<details>
<summary>Q6. ETag hoạt động thế nào, và khi nào nó không giúp được gì? / How do ETags work, and when do they not help?</summary>

:::vi
Server gửi ETag, một định danh cho đúng phiên bản nội dung. Khi bản lưu stale hoặc có `no-cache`, cache gửi `If-None-Match` với ETag đó. Không đổi thì server trả 304 không body, cache giữ body cũ, cập nhật header và đặt lại tuổi; đổi thì trả 200 với nội dung và ETag mới. ETag không giúp gì khi round-trip mới là chi phí chính (file nhỏ trên mạng chậm), khi các server sau load balancer sinh ETag khác nhau cho cùng một file nên luôn trả 200, hoặc khi server phải tạo toàn bộ response mới tính được ETag, nên chỉ tiết kiệm băng thông chứ không tiết kiệm CPU. Với asset có hash, tốt hơn là cache dài hạn để khỏi hỏi lại.
:::
:::en
The server sends an ETag identifying exactly that version of the content. When the copy is stale or marked `no-cache`, the cache sends `If-None-Match` with it. If unchanged, the server returns a bodyless 304 and the cache keeps the body, updates headers and resets the age; if changed, it returns 200 with new content and a new ETag. ETags don't help when the round-trip itself is the main cost (small files on slow networks), when servers behind a load balancer generate different ETags for the same file so every check returns 200, or when the server must build the whole response to compute the ETag, which saves bandwidth but not CPU. For hashed assets, long-term caching is better because there's nothing to ask.
:::

</details>

:::vi
## 13. Tóm tắt

- Bản lưu fresh khi thời hạn (`s-maxage` cho CDN, `max-age`, `Expires`, hoặc heuristic) lớn hơn tuổi (gồm cả header `Age`); fresh thì không gửi request nào.
- Stale thì revalidate bằng `If-None-Match`/`If-Modified-Since`; không đổi thì 304 không body và bản lưu được làm mới.
- `no-cache` = lưu được nhưng luôn kiểm tra lại; `no-store` = không lưu; `private` chặn CDN lưu.
- Asset có content hash: `max-age=31536000, immutable`. HTML: `no-cache`. Upload asset trước HTML, giữ asset cũ, bắt lỗi tải chunk.
- `stale-while-revalidate`: trả bản cũ ngay trong một cửa sổ, làm mới ngầm.
- CDN: cache key và `Vary` quyết định tỉ lệ hit; không bao giờ để CDN cache dữ liệu riêng của người dùng.
- Debug bằng cách xác định tầng nào trả lời: cột Size, header `Age`, `curl -I`, và đừng quên Service Worker.
:::
:::en
## 13. Summary

- A copy is fresh while its lifetime (`s-maxage` for CDNs, `max-age`, `Expires`, or a heuristic) exceeds its age (including the `Age` header); fresh means no request at all.
- Stale means revalidate with `If-None-Match`/`If-Modified-Since`; unchanged gives a bodyless 304 and the copy is refreshed.
- `no-cache` = may store but always revalidate; `no-store` = never store; `private` keeps it out of CDNs.
- Content-hashed assets: `max-age=31536000, immutable`. HTML: `no-cache`. Upload assets before HTML, keep old assets, catch chunk-load errors.
- `stale-while-revalidate`: serve the old copy instantly within a window, refresh in the background.
- CDNs: the cache key and `Vary` decide the hit ratio; never let a CDN cache per-user data.
- Debug by finding which layer answered: the Size column, the `Age` header, `curl -I`, and don't forget Service Workers.
:::
