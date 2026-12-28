---
title_vi: Profiling và load testing backend
title_en: Backend profiling and load testing
summary_vi: Tối ưu hiệu năng mà không đo thì chỉ là đoán. Bài này mổ xẻ cách sampling profiler thực sự lấy mẫu call stack, cách một flame graph được dựng từ các mẫu đó, cơ chế GC và event loop lag, lý thuyết hàng đợi đằng sau đường cong độ trễ, mô hình tải mở và đóng, coordinated omission với số liệu cụ thể, và cách thiết kế, đọc một load test để tìm giới hạn thật của hệ thống.
summary_en: Optimizing without measuring is guessing. This article takes apart how a sampling profiler actually captures call stacks, how a flame graph is built from those samples, how GC and event loop lag work, the queueing theory behind the latency curve, open vs closed workload models, coordinated omission with concrete numbers, and how to design and read a load test to find a system's real limits.
tags: performance, profiling, load-testing, k6, nodejs, interview
---

:::vi
## 1. Vấn đề: "chậm" là một cảm giác, không phải số liệu

Khi ai đó nói "API chậm", câu hỏi đầu tiên của senior là: **chậm bao nhiêu, ở percentile nào, với tải bao nhiêu, so với mục tiêu nào?** Không có những con số này, mọi tối ưu đều là đoán: viết lại vòng lặp cho nhanh hơn 2 mili-giây trong khi 400 mili-giây nằm ở một query thiếu index.

Hai công cụ bổ sung cho nhau:
- **Profiling**: nhìn vào bên trong một process để biết thời gian CPU, bộ nhớ, thời gian chờ đi đâu. Trả lời *vì sao chậm*.
- **Load testing**: tạo tải có kiểm soát lên hệ thống để biết nó chịu được bao nhiêu, ở mức nào thì độ trễ tăng vọt, thành phần nào bão hòa trước. Trả lời *chịu được bao nhiêu* và *hỏng ra sao*.

Quy trình chung, và lý do của từng bước:
1. **Xác định mục tiêu bằng số**: ví dụ "p99 dưới 300ms ở 2.000 request/giây, tỉ lệ lỗi dưới 0,1%". Không có mục tiêu thì không biết khi nào dừng tối ưu.
2. **Đo hiện trạng** (metric production, trace, load test). Đây là baseline để so sánh.
3. **Tìm điểm nghẽn bằng dữ liệu** (trace, profiler), không đoán. Theo định luật Amdahl, tăng tốc một phần chiếm 5% tổng thời gian thì dù nhanh gấp vô hạn cũng chỉ được tối đa 5%.
4. **Sửa một thứ**. Sửa nhiều thứ cùng lúc thì không biết thứ nào có tác dụng, thứ nào làm tệ đi.
5. **Đo lại cùng điều kiện**. Không cải thiện thì revert, vì code "tối ưu" thường khó đọc hơn.

Vì sao dùng percentile mà không dùng trung bình? Giả sử 99 request mất 50ms và 1 request mất 5 giây: trung bình là khoảng 100ms, trông ổn, nhưng cứ 100 request lại có một người dùng chờ 5 giây. Một trang gọi 20 API thì xác suất gặp ít nhất một request ở đuôi p99 là `1 − 0,99^20 ≈ 18%`. Độ trễ đuôi chính là trải nghiệm thật của rất nhiều người dùng.
:::
:::en
## 1. The problem: "slow" is a feeling, not a number

When someone says "the API is slow", a senior's first question is: **how slow, at which percentile, under what load, against which target?** Without those numbers, every optimization is a guess: rewriting a loop to save 2 milliseconds while 400 milliseconds sit in a query missing an index.

Two complementary tools:
- **Profiling**: look inside a process to see where CPU time, memory and waiting go. It answers *why it's slow*.
- **Load testing**: put controlled load on the system to learn how much it can take, where latency shoots up, and which component saturates first. It answers *how much it can take* and *how it fails*.

The general workflow, and why each step exists:
1. **Set numeric targets**: e.g. "p99 under 300ms at 2,000 requests/second, error rate under 0.1%". Without a target you don't know when to stop optimizing.
2. **Measure the current state** (production metrics, traces, load tests). That is the baseline you compare against.
3. **Find the bottleneck with data** (traces, profilers), not by guessing. By Amdahl's law, speeding up a part that takes 5% of the total time gains at most 5%, even if that part becomes infinitely fast.
4. **Change one thing**. Change several at once and you can't tell which helped and which hurt.
5. **Measure again under the same conditions**. If it didn't improve, revert, because "optimized" code is usually harder to read.

Why percentiles rather than averages? Say 99 requests take 50ms and one takes 5 seconds: the average is about 100ms, which looks fine, yet one user in every hundred waits 5 seconds. A page that calls 20 APIs hits at least one p99-tail request with probability `1 − 0.99^20 ≈ 18%`. Tail latency is the real experience of a lot of users.
:::

:::vi
## 2. Thời gian đi đâu: CPU, chờ I/O, hay chờ tài nguyên?

Trước khi mở profiler, phải phân loại vấn đề. Một request mất 500ms có thể vì:
- **CPU-bound**: tính toán nặng, serialize JSON lớn, regex, mã hóa, nén. CPU của process cao.
- **I/O-bound**: chờ database, gọi service khác, đọc đĩa. CPU thấp nhưng request vẫn chậm.
- **Chờ tài nguyên có giới hạn**: chờ connection từ pool, chờ lock trong database, chờ thread rảnh. CPU thấp, độ trễ tăng theo tải.
- **GC hoặc runtime**: pause của garbage collector, event loop bị chặn.

Vì sao phân loại quan trọng? Vì **CPU profiler thông thường chỉ thấy thời gian on-CPU**. Một request nằm chờ query 450ms không chiếm CPU, nên nó gần như vô hình trong flame graph CPU. Nhiều người mở profiler, thấy toàn `JSON.parse`, rồi tối ưu nhầm chỗ trong khi phần lớn thời gian là chờ.

**Distributed tracing** là công cụ phân loại đầu tiên: trace cho thấy 500ms gồm 20ms trong code, 450ms chờ một query, 30ms gọi Redis. Khi đó không cần CPU profiler mà cần [tối ưu query](#/backend/middle/query-optimization). Chỉ khi thời gian nằm trong code của chính service mới cần CPU profiler. Xem thêm [observability](#/backend/senior/observability).

Một dấu hiệu rất đáng nhớ: **độ trễ tăng theo tải trong khi CPU còn thấp** gần như luôn là chờ một tài nguyên có giới hạn: connection pool quá nhỏ, lock tranh chấp, giới hạn thread. Xem [connection pool](#/backend/middle/connection-pooling). Phương pháp **USE** (Utilization, Saturation, Errors) giúp rà có hệ thống: với mỗi tài nguyên (CPU, bộ nhớ, đĩa, mạng, pool), hỏi nó đang bận bao nhiêu phần trăm, có hàng đợi chờ nó không, và có lỗi không. Tài nguyên có *saturation* (hàng chờ) là nghi phạm số một.

Sơ đồ dưới đây là cây quyết định mà tôi dùng khi được báo "API chậm".
:::
:::en
## 2. Where does the time go: CPU, I/O wait, or resource wait?

Before opening a profiler, classify the problem. A 500ms request might be:
- **CPU-bound**: heavy computation, serializing large JSON, regexes, encryption, compression. Process CPU is high.
- **I/O-bound**: waiting on the database, other services, the disk. CPU is low but the request is still slow.
- **Waiting on a bounded resource**: waiting for a pool connection, a database lock, a free thread. CPU is low and latency grows with load.
- **GC or runtime**: garbage collector pauses, a blocked event loop.

Why does classification matter? Because **an ordinary CPU profiler only sees on-CPU time**. A request sitting 450ms waiting on a query isn't using the CPU, so it's nearly invisible in a CPU flame graph. Many people open a profiler, see lots of `JSON.parse`, and optimize the wrong thing while most of the time is spent waiting.

**Distributed tracing** is the first classification tool: a trace shows that 500ms is 20ms in code, 450ms waiting on one query and 30ms calling Redis. Then you don't need a CPU profiler, you need [query optimization](#/backend/middle/query-optimization). Only when the time sits in the service's own code do you need a CPU profiler. See also [observability](#/backend/senior/observability).

One signal worth memorizing: **latency rising with load while CPU stays low** almost always means waiting on a bounded resource: a connection pool that's too small, lock contention, a thread limit. See [connection pooling](#/backend/middle/connection-pooling). The **USE** method (Utilization, Saturation, Errors) gives a systematic sweep: for each resource (CPU, memory, disk, network, pools), ask how busy it is, whether there's a queue waiting for it, and whether it's producing errors. A resource with *saturation* (a wait queue) is suspect number one.

The diagram below is the decision tree I use when someone reports "the API is slow".
:::

```mermaid
flowchart TD
    A["Slow endpoint reported"] --> B["Check p50, p95, p99 and load at that time"]
    B --> C["Open a trace of a slow request"]
    C --> D{"Where is the time?"}
    D -- "DB or downstream span" --> E["Query plan, indexes, downstream latency"]
    D -- "Gap before a span starts" --> F["Pool or lock wait: check saturation"]
    D -- "Inside own code" --> G{"Process CPU high?"}
    G -- "Yes" --> H["CPU profile and flame graph"]
    G -- "No" --> I["Event loop lag, GC pauses, off-CPU profile"]
    F --> J["Little's law: is the pool big enough?"]
```

:::vi
## 3. Sampling profiler hoạt động thế nào bên dưới

Có hai họ profiler:
- **Instrumenting profiler** chèn code đo vào đầu và cuối mỗi hàm. Chính xác số lần gọi, nhưng làm chương trình chậm đi đáng kể và làm sai lệch chính thứ đang đo (hàm nhỏ gọi nhiều lần bị phóng đại).
- **Sampling profiler** không chạm vào code. Nó định kỳ "chụp ảnh" call stack và đếm. Đây là loại dùng hằng ngày, và đủ rẻ để chạy ở production trong thời gian ngắn.

Một sampling profiler làm các bước sau:
1. **Hẹn giờ ngắt.** Profiler đặt một bộ hẹn giờ theo thời gian CPU hoặc thời gian thực. Ví dụ, profiler CPU của Go mặc định lấy mẫu 100 lần mỗi giây bằng tín hiệu `SIGPROF` trên Linux; `node --cpu-prof` dùng profiler của V8 với khoảng lấy mẫu có thể chỉnh bằng `--cpu-prof-interval`.
2. **Dừng luồng trong chớp mắt và đọc stack.** Khi bộ hẹn giờ kích hoạt, profiler đọc con trỏ lệnh (instruction pointer) hiện tại và đi ngược các frame của call stack (stack walking) để có danh sách hàm từ đáy lên đỉnh.
3. **Ghi mẫu.** Mỗi mẫu là một danh sách địa chỉ hoặc id hàm, kèm thời điểm. Chỉ ghi số, chưa đổi ra tên, để giữ chi phí thấp.
4. **Symbolize.** Sau đó (thường là khi xuất kết quả), địa chỉ được đổi thành tên hàm, file, dòng. Với code được JIT biên dịch (JavaScript, Java), địa chỉ máy chỉ tồn tại lúc chạy, nên runtime phải cung cấp bảng ánh xạ. Đó là lý do muốn dùng `perf` của Linux với Node.js phải bật `--perf-basic-prof` để V8 ghi file map tên hàm JIT, nếu không flame graph chỉ toàn địa chỉ hex.
5. **Gộp.** Các mẫu có cùng stack được gộp và đếm. Kết quả là bảng "stack này xuất hiện bao nhiêu lần".

**Vì sao đếm mẫu lại đo được thời gian?** Nếu lấy mẫu 100 lần mỗi giây trong 30 giây, ta có khoảng 3.000 mẫu. Hàm nằm ở đỉnh stack trong 600 mẫu thì đã tiêu khoảng 20% thời gian CPU, tức khoảng 6 giây. Đây là ước lượng thống kê: hàm xuất hiện trong 3 mẫu thì sai số tương đối rất lớn, còn hàm chiếm 600 mẫu thì đáng tin. Hệ quả thực tế: **profile phải đủ dài và chụp dưới tải thật**. Profile 2 giây lúc server rảnh chủ yếu chỉ thấy code khởi động và GC.

**Những sai lệch cần biết:**
- **Safepoint bias** (JVM): một số profiler cũ chỉ đọc stack được khi luồng dừng ở "safepoint", nên các vòng lặp nóng không có safepoint bị đếm thiếu. async-profiler tránh vấn đề này bằng cách lấy stack không cần chờ safepoint.
- **Inline**: JIT có thể gộp hàm nhỏ vào hàm gọi nó, nên hàm đó biến mất khỏi profile và thời gian tính cho hàm cha.
- **On-CPU vs off-CPU**: profiler theo thời gian CPU bỏ qua lúc luồng ngủ chờ I/O hay lock. Muốn thấy thời gian chờ, cần **off-CPU profiling** (ví dụ công cụ eBPF theo dõi lúc luồng bị scheduler tạm ngưng) hoặc **wall-clock profiling**.

Công cụ theo runtime:
- **Node.js**: `node --cpu-prof` ghi file `.cpuprofile` mở bằng Chrome DevTools; `node --inspect` để profile trực tiếp; các công cụ cộng đồng như Clinic.js, 0x tạo flame graph.
- **Go**: `net/http/pprof` và `go tool pprof`, có sẵn trong thư viện chuẩn.
- **Java**: async-profiler, Java Flight Recorder (JFR).
- **Mức hệ thống (Linux)**: `perf`, công cụ eBPF; **continuous profiling** (Pyroscope, Parca, các dịch vụ APM) lấy mẫu liên tục ở production với tần suất thấp, để so sánh profile trước và sau một lần deploy.
:::
:::en
## 3. How a sampling profiler works underneath

There are two families of profilers:
- **Instrumenting profilers** insert measurement code at the entry and exit of every function. Call counts are exact, but the program slows down significantly and the measurement distorts what's being measured (small functions called often get exaggerated).
- **Sampling profilers** don't touch the code. They periodically "photograph" the call stack and count. This is the everyday kind, and it's cheap enough to run briefly in production.

A sampling profiler goes through these steps:
1. **Set an interrupt timer.** The profiler arms a timer based on CPU time or wall time. For example, Go's CPU profiler samples 100 times per second by default using the `SIGPROF` signal on Linux; `node --cpu-prof` uses V8's profiler, whose sampling interval can be tuned with `--cpu-prof-interval`.
2. **Pause the thread for an instant and read the stack.** When the timer fires, the profiler reads the current instruction pointer and walks back through the call stack frames (stack walking) to get the list of functions from bottom to top.
3. **Record the sample.** Each sample is a list of addresses or function ids plus a timestamp. Only numbers are recorded, not names, to keep overhead low.
4. **Symbolize.** Later (usually at export time), addresses are mapped to function names, files and lines. For JIT-compiled code (JavaScript, Java), machine addresses only exist at runtime, so the runtime must provide a mapping. That's why using Linux `perf` with Node.js requires `--perf-basic-prof`, which makes V8 write a map file of JIT function names; otherwise the flame graph shows nothing but hex addresses.
5. **Aggregate.** Samples with the same stack are merged and counted. The result is a table of "this stack appeared this many times".

**Why does counting samples measure time?** Sampling 100 times per second for 30 seconds gives about 3,000 samples. A function on top of the stack in 600 samples spent about 20% of the CPU time, roughly 6 seconds. It's a statistical estimate: a function seen in 3 samples has a huge relative error, while one with 600 samples is trustworthy. The practical consequence: **profiles must be long enough and captured under realistic load**. A 2-second profile of an idle server mostly shows startup code and GC.

**Biases to know:**
- **Safepoint bias** (JVM): some older profilers can only read the stack when a thread stops at a "safepoint", so hot loops without safepoints are under-counted. async-profiler avoids this by capturing stacks without waiting for a safepoint.
- **Inlining**: the JIT may merge a small function into its caller, so it disappears from the profile and its time is charged to the parent.
- **On-CPU vs off-CPU**: a CPU-time profiler ignores the time a thread sleeps waiting on I/O or locks. To see waiting time you need **off-CPU profiling** (e.g. eBPF tools that track when the scheduler parks a thread) or **wall-clock profiling**.

Tools by runtime:
- **Node.js**: `node --cpu-prof` writes a `.cpuprofile` file you open in Chrome DevTools; `node --inspect` for live profiling; community tools such as Clinic.js and 0x produce flame graphs.
- **Go**: `net/http/pprof` and `go tool pprof`, built into the standard library.
- **Java**: async-profiler, Java Flight Recorder (JFR).
- **System level (Linux)**: `perf`, eBPF tools; **continuous profiling** (Pyroscope, Parca, APM services) samples continuously in production at a low rate so you can compare profiles before and after a deploy.
:::

:::vi
## 4. Flame graph được dựng từ các mẫu như thế nào

Hiểu cách dựng thì mới đọc đúng. Giả sử ta lấy 10 mẫu từ một handler. Bước đầu tiên là chuyển mỗi mẫu thành một dòng **folded stack**: tên các hàm nối bằng dấu `;` từ đáy lên đỉnh, rồi đếm số lần lặp lại:

| Folded stack | Số mẫu / Samples |
|---|---|
| `main;handleRequest;loadUser;pgQuery` | 1 |
| `main;handleRequest;render;JSON.stringify` | 5 |
| `main;handleRequest;render;formatDates` | 2 |
| `main;handleRequest;validate;regexTest` | 2 |

Các bước dựng:
1. **Tầng dưới cùng** là `main`, xuất hiện trong cả 10 mẫu, nên nó rộng 100%.
2. **Tầng 2**: `handleRequest` cũng ở cả 10 mẫu, rộng 100%.
3. **Tầng 3**: các hàm con được **xếp theo thứ tự chữ cái** (không theo thời gian): `loadUser` rộng 10%, `render` rộng 70% (5 + 2), `validate` rộng 20%.
4. **Tầng 4**: trên `render` có `JSON.stringify` (50%) và `formatDates` (20%); trên `loadUser` có `pgQuery` (10%); trên `validate` có `regexTest` (20%).

Đọc kết quả:
- **Độ rộng = tỉ lệ số mẫu chứa hàm đó** (gồm cả các hàm nó gọi). `render` rộng 70% nghĩa là 70% thời gian CPU nằm trong `render` hoặc con của nó.
- **Self time** của một hàm là phần độ rộng không có ai đè lên. `JSON.stringify` nằm ở đỉnh, không có con, nên self time của nó là 50%. Đây là "cao nguyên" cần tìm.
- **Trục ngang không phải thời gian.** Vì xếp theo chữ cái, việc `loadUser` nằm bên trái không có nghĩa nó chạy trước. Chrome DevTools có thêm chế độ **flame chart**, trục ngang là thời gian thật, dùng để xem trình tự; hai loại biểu đồ này hay bị nhầm.
- `pgQuery` chỉ 10% **không có nghĩa** query nhanh. Lúc chờ database, luồng không chạy trên CPU nên không bị lấy mẫu. Query có thể chiếm 90% độ trễ mà vẫn chỉ là một dải mỏng.

**Differential flame graph** so sánh hai profile (trước và sau deploy), tô màu khung tăng và khung giảm. Đây là cách continuous profiling bắt được hồi quy hiệu năng: "sau bản deploy hôm qua, `formatDates` tăng từ 2% lên 15%".

Quy trình từ lúc lấy mẫu đến lúc có hình được tóm tắt trong sơ đồ sau.
:::
:::en
## 4. How a flame graph is built from samples

You read it correctly only once you know how it's built. Suppose we take 10 samples from a handler. The first step turns each sample into a **folded stack** line: function names joined with `;` from bottom to top, then counts the repeats:

| Folded stack | Số mẫu / Samples |
|---|---|
| `main;handleRequest;loadUser;pgQuery` | 1 |
| `main;handleRequest;render;JSON.stringify` | 5 |
| `main;handleRequest;render;formatDates` | 2 |
| `main;handleRequest;validate;regexTest` | 2 |

The build steps:
1. **The bottom layer** is `main`, present in all 10 samples, so it's 100% wide.
2. **Layer 2**: `handleRequest` is also in all 10 samples, 100% wide.
3. **Layer 3**: the children are **sorted alphabetically** (not by time): `loadUser` is 10% wide, `render` 70% (5 + 2), `validate` 20%.
4. **Layer 4**: above `render` sit `JSON.stringify` (50%) and `formatDates` (20%); above `loadUser`, `pgQuery` (10%); above `validate`, `regexTest` (20%).

Reading the result:
- **Width = the fraction of samples containing that function** (including what it calls). `render` at 70% means 70% of CPU time was in `render` or its children.
- A function's **self time** is the part of its width with nothing stacked on top. `JSON.stringify` is at the top with no children, so its self time is 50%. That's the "plateau" you're looking for.
- **The x-axis is not time.** Because of the alphabetical sort, `loadUser` sitting on the left doesn't mean it ran first. Chrome DevTools also has a **flame chart** mode where the x-axis is real time, used to see ordering; people often confuse the two.
- `pgQuery` at only 10% does **not** mean the query is fast. While waiting on the database the thread isn't on the CPU, so it isn't sampled. The query could be 90% of the latency and still be a thin sliver.

A **differential flame graph** compares two profiles (before and after a deploy) and colors frames that grew or shrank. This is how continuous profiling catches performance regressions: "since yesterday's deploy, `formatDates` went from 2% to 15%".

The pipeline from sampling to picture is summarized in the diagram below.
:::

```mermaid
flowchart LR
    T["Timer fires (e.g. SIGPROF)"] --> W["Walk the call stack"]
    W --> R["Record raw addresses"]
    R --> S["Symbolize (JIT map, debug info)"]
    S --> F["Fold: a;b;c count"]
    F --> M["Merge identical prefixes"]
    M --> G["Draw: width = samples, y = depth"]
    G --> D["Optional: diff against a baseline"]
```

:::vi
Những thủ phạm CPU hay gặp ở backend: `JSON.stringify`/`parse` trên payload lớn, regex có backtracking thảm họa (một input dài vài chục ký tự có thể làm regex chạy hàng giây), hash mật khẩu đồng bộ (bcrypt chạy trên main thread), log quá nhiều, ORM hydrate hàng nghìn object, vòng lặp O(n²) ẩn trong `array.find` lồng nhau.
:::
:::en
Common CPU culprits in backends: `JSON.stringify`/`parse` on large payloads, regexes with catastrophic backtracking (an input a few dozen characters long can make a regex run for seconds), synchronous password hashing (bcrypt on the main thread), excessive logging, ORMs hydrating thousands of objects, O(n²) loops hidden in nested `array.find`.
:::

```bash
node --cpu-prof --cpu-prof-dir=./profiles dist/server.js &   # Node.js CPU profile
k6 run load.js       # drive realistic traffic while profiling
kill -TERM %1        # the .cpuprofile is written when the process exits cleanly
                     # (your SIGTERM handler should call process.exit); open it in Chrome DevTools

node --heapsnapshot-signal=SIGUSR2 dist/server.js   # then: kill -USR2 <pid> → writes a .heapsnapshot

go tool pprof -http=:8081 'http://localhost:6060/debug/pprof/profile?seconds=30'   # Go, via net/http/pprof
```

:::vi
## 5. Bộ nhớ: GC hoạt động ra sao và leak trông thế nào

Để hiểu memory leak và GC pause, cần biết sơ lược cách GC thế hệ (generational GC) làm việc, như trong V8 hay phần lớn JVM:
1. **Object mới được cấp phát ở vùng young generation.** Cấp phát rất rẻ: chỉ là đẩy con trỏ lên.
2. **Khi vùng young đầy, chạy GC nhỏ (minor GC).** GC bắt đầu từ các **root** (biến toàn cục, stack đang chạy, handle của runtime), đi theo tham chiếu để đánh dấu object còn sống. Phần lớn object chết trẻ (biến tạm của một request), nên minor GC thường nhanh vì chỉ phải xử lý object còn sống.
3. **Object sống sót qua vài lần minor GC được chuyển (promote) sang old generation.**
4. **Khi old generation lớn dần, chạy major GC** (mark, sweep, có thể compact). Vùng này lớn nên tốn hơn. Runtime hiện đại làm phần lớn việc đánh dấu song song hoặc đồng thời với code, nhưng vẫn có những đoạn phải dừng luồng chính (stop-the-world).

Từ cơ chế này suy ra hai điều:
- **Leak trong ngôn ngữ có GC là object vẫn còn đường đi từ root**, dù logic chương trình không cần nó nữa. GC không thể biết bạn "không cần nữa"; nó chỉ biết object còn được tham chiếu.
- **Cấp phát nhiều làm GC chạy nhiều.** Object tạm tạo ra trong vòng lặp nóng cho mỗi request làm young generation đầy nhanh hơn; object sống lâu (như cache khổng lồ) làm major GC tốn hơn.

**Ví dụ leak, theo dõi qua thời gian.** Một service lưu kết quả vào `const cache = new Map()` theo key là `userId + query`, không có giới hạn kích thước:

| Thời điểm / Time | Số entry / Entries | Heap used | Hiện tượng / Symptom |
|---|---|---|---|
| 0h | 0 | 150 MB | Bình thường / Normal |
| 2h | 400k | 600 MB | Major GC thường xuyên hơn / More frequent major GCs |
| 4h | 800k | 1,1 GB | p99 có đỉnh nhọn / p99 spikes |
| 6h | 1,2M | chạm giới hạn / hits limit | OOM kill, restart |

(Số liệu minh họa, giả định mỗi entry khoảng 1 KB.) Lưu ý heap không giảm sau mỗi lần GC: đây là dấu hiệu phân biệt leak với việc chỉ đơn giản là dùng nhiều bộ nhớ. Bộ nhớ "răng cưa" lên xuống quanh một mức ổn định là bình thường; đáy răng cưa cứ nhích lên mới là leak.

Nguyên nhân thường gặp: cache trong bộ nhớ không giới hạn kích thước, Map giữ object theo key không bao giờ xóa, event listener đăng ký mỗi request mà không gỡ, closure giữ tham chiếu tới object lớn, mảng tích lũy dữ liệu "để debug".

**Cách tìm bằng heap snapshot:**
1. Chạy tải cho tới khi bộ nhớ ổn định sau warm-up, chụp snapshot 1.
2. Chạy tiếp một lúc, chụp snapshot 2, rồi snapshot 3.
3. Dùng chế độ so sánh (comparison) để xem loại object nào tăng liên tục giữa các lần chụp.
4. Chọn một object thuộc loại đó, xem **retainer**: chuỗi tham chiếu từ root tới nó (ví dụ `global → cache (Map) → entry → result`). Chuỗi này chỉ thẳng vào dòng code giữ object.
5. Phân biệt **shallow size** (kích thước bản thân object) và **retained size** (bộ nhớ sẽ được giải phóng nếu object đó mất đi). Một Map nhỏ có thể có retained size hàng trăm MB.

Lưu ý chụp heap snapshot tạm dừng process và tốn thêm bộ nhớ đáng kể; trên production hãy tách instance khỏi load balancer trước.

**GC pause** làm tăng độ trễ đuôi. Dấu hiệu: p99 có những đỉnh nhọn định kỳ khớp với log GC. Giảm bằng cách giảm cấp phát (tái sử dụng buffer, tránh tạo object tạm trong vòng lặp nóng), điều chỉnh kích thước heap, chọn GC phù hợp (Java có nhiều bộ thu gom với đánh đổi khác nhau giữa throughput và thời gian pause).
:::
:::en
## 5. Memory: how GC works and what a leak looks like

To understand memory leaks and GC pauses you need a rough picture of generational GC, as used by V8 and most JVMs:
1. **New objects are allocated in the young generation.** Allocation is very cheap: just bumping a pointer.
2. **When the young generation fills up, a minor GC runs.** The GC starts from **roots** (globals, the running stack, runtime handles) and follows references to mark live objects. Most objects die young (a request's temporaries), so minor GCs are usually fast: they only have to deal with the survivors.
3. **Objects that survive a few minor GCs are promoted to the old generation.**
4. **As the old generation grows, a major GC runs** (mark, sweep, possibly compact). That region is large, so it costs more. Modern runtimes do most marking in parallel or concurrently with your code, but some phases still stop the main thread (stop-the-world).

Two consequences follow:
- **A leak in a garbage-collected language is an object still reachable from a root**, even though the program logically no longer needs it. The GC can't know you "don't need it anymore"; it only knows the object is still referenced.
- **More allocation means more GC.** Temporaries created in a hot loop for every request fill the young generation faster; long-lived objects (like a giant cache) make major GCs more expensive.

**A leak example, tracked over time.** A service caches results in `const cache = new Map()` keyed by `userId + query`, with no size limit:

| Thời điểm / Time | Số entry / Entries | Heap used | Hiện tượng / Symptom |
|---|---|---|---|
| 0h | 0 | 150 MB | Bình thường / Normal |
| 2h | 400k | 600 MB | Major GC thường xuyên hơn / More frequent major GCs |
| 4h | 800k | 1,1 GB | p99 có đỉnh nhọn / p99 spikes |
| 6h | 1,2M | chạm giới hạn / hits limit | OOM kill, restart |

(Illustrative numbers, assuming roughly 1 KB per entry.) Note that the heap doesn't drop after each GC: that's what distinguishes a leak from simply using a lot of memory. A sawtooth going up and down around a stable level is normal; a sawtooth whose bottom keeps creeping up is a leak.

Common causes: unbounded in-memory caches, Maps holding objects under keys that are never deleted, event listeners registered per request and never removed, closures holding references to large objects, arrays accumulating data "for debugging".

**Finding it with heap snapshots:**
1. Run load until memory settles after warm-up, take snapshot 1.
2. Keep running for a while, take snapshot 2, then snapshot 3.
3. Use the comparison view to see which object types keep growing between snapshots.
4. Pick one object of that type and look at its **retainers**: the reference chain from a root to it (e.g. `global → cache (Map) → entry → result`). That chain points straight at the code holding the object.
5. Distinguish **shallow size** (the object itself) from **retained size** (the memory freed if that object went away). A small Map can have a retained size of hundreds of MB.

Taking a heap snapshot pauses the process and needs significant extra memory; in production, take the instance out of the load balancer first.

**GC pauses** inflate tail latency. The sign: periodic sharp p99 spikes that line up with GC logs. Reduce them by allocating less (reuse buffers, avoid temporaries in hot loops), tuning heap size, and picking a suitable collector (Java has several collectors with different throughput vs pause-time trade-offs).
:::

:::vi
## 6. Event loop lag trong Node.js

Node chạy JavaScript trên **một luồng**. Một tác vụ đồng bộ 200ms chặn **mọi** request khác trên instance đó trong 200ms, kể cả health check. Nền tảng ở bài [event loop](#/frontend/junior/event-loop).

Hãy theo dõi một timeline cụ thể trên một instance:

| Thời điểm / Time | Sự kiện / Event | Trạng thái luồng JS / JS thread |
|---|---|---|
| t=0ms | Request A đến, gọi `bcrypt.hashSync` (giả định mất 200ms) | Bận / Busy |
| t=10ms | Request B đến (chỉ cần 2ms xử lý), socket đã nhận dữ liệu | Bận, B nằm chờ / Busy, B waits |
| t=50ms | Health check của load balancer đến | Bận, chờ / Busy, waits |
| t=200ms | A xong | Rảnh / Free |
| t=202ms | B xong: độ trễ 192ms thay vì 2ms | |
| t=203ms | Health check trả lời, có thể đã quá timeout | |

Một hàm chậm làm *tất cả* request đồng thời trên instance chậm theo. Nếu health check timeout liên tục, load balancer có thể loại instance, dồn tải sang instance khác và gây hiệu ứng dây chuyền.

**Đo lường:** `monitorEventLoopDelay` của `perf_hooks` đặt một timer định kỳ và đo xem timer bị trễ bao lâu so với lịch. Event loop rảnh thì độ trễ gần 0; bị chặn 200ms thì đo được khoảng 200ms. Đưa p99 của nó vào metric và cảnh báo.

**Bẫy thread pool của libuv:** một số API async của Node (như `fs`, `crypto.pbkdf2`, `zlib`, `dns.lookup`) không chạy trên luồng chính mà trên thread pool của libuv, mặc định chỉ **4 luồng** (chỉnh bằng biến môi trường `UV_THREADPOOL_SIZE`). Nếu 50 request đồng thời cùng hash mật khẩu async, chỉ 4 việc chạy cùng lúc, 46 việc còn lại xếp hàng: CPU không cao, event loop không bị chặn, nhưng độ trễ vẫn tăng theo tải. Đây đúng là kiểu "chờ tài nguyên có giới hạn" ở mục 2.

Cách sửa event loop lag: chia nhỏ việc nặng, chuyển sang `worker_threads`, dùng phiên bản async của API, hoặc đưa ra job nền.
:::
:::en
## 6. Event loop lag in Node.js

Node runs JavaScript on **one thread**. A 200ms synchronous task blocks **every** other request on that instance for 200ms, health checks included. The foundation is in the [event loop](#/frontend/junior/event-loop) article.

Follow a concrete timeline on one instance:

| Thời điểm / Time | Sự kiện / Event | Trạng thái luồng JS / JS thread |
|---|---|---|
| t=0ms | Request A arrives, calls `bcrypt.hashSync` (assume 200ms) | Bận / Busy |
| t=10ms | Request B arrives (needs only 2ms), socket has the data | Bận, B nằm chờ / Busy, B waits |
| t=50ms | Load balancer health check arrives | Bận, chờ / Busy, waits |
| t=200ms | A finishes | Rảnh / Free |
| t=202ms | B finishes: 192ms latency instead of 2ms | |
| t=203ms | Health check answered, possibly past its timeout | |

One slow function slows down *every* concurrent request on the instance. If health checks keep timing out, the load balancer may eject the instance, shifting load to the others and triggering a cascade.

**Measuring it:** `perf_hooks`' `monitorEventLoopDelay` arms a periodic timer and measures how late the timer fires relative to schedule. An idle loop shows a delay near 0; a loop blocked for 200ms shows about 200ms. Export its p99 as a metric and alert on it.

**The libuv thread pool trap:** some async Node APIs (such as `fs`, `crypto.pbkdf2`, `zlib`, `dns.lookup`) don't run on the main thread but on libuv's thread pool, which has only **4 threads** by default (tunable with the `UV_THREADPOOL_SIZE` environment variable). If 50 concurrent requests all hash passwords asynchronously, only 4 run at once and 46 queue up: CPU isn't high, the event loop isn't blocked, yet latency still rises with load. It's exactly the "bounded resource wait" from section 2.

Fixes for event loop lag: split heavy work into chunks, move it to `worker_threads`, use the async versions of APIs, or push it to a background job.
:::

```ts
// Export event loop delay as a metric; alert when p99 stays high
import { monitorEventLoopDelay } from 'node:perf_hooks'
import client from 'prom-client'

const h = monitorEventLoopDelay({ resolution: 20 }) // sample every 20ms
h.enable()

new client.Gauge({
  name: 'nodejs_eventloop_delay_p99_seconds',
  help: 'p99 event loop delay over the last scrape interval',
  collect() {
    this.set(h.percentile(99) / 1e9) // histogram values are in nanoseconds
    h.reset()
  },
})

// ❌ Blocks the event loop for every request on this instance
// const hash = bcrypt.hashSync(password, 12)
// ✅ Runs on libuv's thread pool, event loop stays free
// const hash = await bcrypt.hash(password, 12)
```

:::vi
## 7. Lý thuyết hàng đợi: vì sao độ trễ "gãy gối"

Mọi thành phần có giới hạn (một CPU core, một connection pool, một ổ đĩa) đều hành xử như một **hàng đợi**. Hai công thức đủ dùng cho phỏng vấn senior:

**Định luật Little:** `L = λ × W`. Số request đang nằm trong hệ thống (L) bằng tốc độ đến (λ) nhân thời gian mỗi request ở trong hệ thống (W). Định luật này đúng cho mọi hệ thống ổn định, không cần giả định gì về phân phối.

Ví dụ kiểm tra connection pool: ở 1.000 request/giây và mỗi request giữ connection database 20ms, số connection đang dùng trung bình là `1.000 × 0,02 = 20`. Pool 10 connection sẽ là điểm nghẽn bất kể CPU còn rảnh: các request còn lại phải xếp hàng chờ connection, và thời gian chờ đó cộng thẳng vào độ trễ. Ngược lại, pool 200 connection cho một database chỉ có vài core thì lại gây tranh chấp bên trong database.

**Độ trễ theo mức sử dụng:** với mô hình đơn giản nhất (một server, request đến ngẫu nhiên, thời gian phục vụ ngẫu nhiên, gọi là M/M/1), thời gian trung bình trong hệ thống là `W = S / (1 − ρ)`, với S là thời gian phục vụ và ρ là mức sử dụng (utilization). Hệ thống thật không đúng hệt mô hình này, nhưng hình dạng đường cong thì giống:

| Mức sử dụng ρ / Utilization | Độ trễ trung bình / Mean latency (S = 10ms) |
|---|---|
| 50% | 20ms |
| 80% | 50ms |
| 90% | 100ms |
| 95% | 200ms |
| 99% | 1.000ms |

Từ 50% lên 80% mức sử dụng, độ trễ tăng 2,5 lần. Từ 90% lên 99%, độ trễ tăng 10 lần. Đó là "đầu gối" của đường cong. Hai bài học:
- **Không vận hành ở 90% trở lên** cho tài nguyên nằm trên đường đi của request. Phần dư không phải lãng phí, nó là thứ giữ độ trễ ổn định khi traffic dao động.
- **Thêm một chút tải gần đầu gối gây hậu quả lớn hơn rất nhiều so với ở vùng phẳng.** Đây là lý do một spike nhỏ có thể làm hệ thống "đang ổn" đột ngột sập.

Khi đọc kết quả load test, vẽ độ trễ (p50, p99) theo throughput: vùng phẳng, rồi đầu gối, rồi dựng đứng. Năng lực thực tế là điểm trước đầu gối, và bạn vận hành với biên an toàn dưới điểm đó. Phần [capacity planning](#/backend/lead/capacity-planning) dùng chính các con số này.
:::
:::en
## 7. Queueing theory: why latency has a "knee"

Every bounded component (a CPU core, a connection pool, a disk) behaves like a **queue**. Two formulas are enough for a senior interview:

**Little's law:** `L = λ × W`. The number of requests in the system (L) equals the arrival rate (λ) times the time each request spends in the system (W). It holds for any stable system, with no assumptions about distributions.

Checking a connection pool: at 1,000 requests/second, with each request holding a database connection for 20ms, the average number of connections in use is `1,000 × 0.02 = 20`. A 10-connection pool will be the bottleneck no matter how idle the CPU is: the remaining requests queue for a connection, and that wait adds straight onto latency. Conversely, a 200-connection pool for a database with a few cores causes contention inside the database.

**Latency vs utilization:** in the simplest model (one server, random arrivals, random service times, known as M/M/1), the mean time in the system is `W = S / (1 − ρ)`, where S is the service time and ρ the utilization. Real systems don't follow this model exactly, but the shape of the curve is the same:

| Mức sử dụng ρ / Utilization | Độ trễ trung bình / Mean latency (S = 10ms) |
|---|---|
| 50% | 20ms |
| 80% | 50ms |
| 90% | 100ms |
| 95% | 200ms |
| 99% | 1.000ms |

Going from 50% to 80% utilization multiplies latency by 2.5. Going from 90% to 99% multiplies it by 10. That's the "knee" of the curve. Two lessons:
- **Don't run request-path resources at 90% or above.** The headroom isn't waste; it's what keeps latency stable while traffic fluctuates.
- **A little extra load near the knee hurts far more than in the flat region.** That's why a small spike can suddenly topple a system that "was fine".

When reading load test results, plot latency (p50, p99) against throughput: flat region, then the knee, then a wall. Real capacity is the point before the knee, and you operate with a safety margin below it. [Capacity planning](#/backend/lead/capacity-planning) uses exactly these numbers.
:::

:::vi
## 8. Load testing: các loại và cách thiết kế

Các loại test, mỗi loại trả lời một câu hỏi:
:::
:::en
## 8. Load testing: types and design

The test types, each answering one question:
:::

| Loại / Type | Câu hỏi / Question | Hình dạng tải / Load shape |
|---|---|---|
| **Load test** | Có đạt mục tiêu ở tải dự kiến không? / Do we meet targets at expected load? | Tăng dần lên mức dự kiến, giữ ổn định / Ramp to expected level, hold |
| **Stress test** | Hỏng ở đâu và hỏng ra sao khi vượt quá? / Where and how does it break beyond capacity? | Tăng vượt mức dự kiến / Push past expected load |
| **Spike test** | Chịu được đột biến không, autoscaling kịp không? / Survive sudden bursts; does autoscaling keep up? | Nhảy vọt đột ngột / Sudden jump |
| **Soak test** | Có rò rỉ bộ nhớ, connection, đĩa đầy sau nhiều giờ? / Leaks, connection exhaustion, full disks over hours? | Tải vừa phải trong nhiều giờ / Moderate load for hours |
| **Breakpoint test** | Throughput tối đa là bao nhiêu? / What's the maximum throughput? | Tăng liên tục tới khi hỏng / Increase until failure |

:::vi
Thiết kế một load test có giá trị, và vì sao mỗi điểm quan trọng:
- **Kịch bản giống thật**: trộn các endpoint theo tỉ lệ production (ví dụ 70% xem sản phẩm, 20% tìm kiếm, 8% thêm giỏ, 2% thanh toán), lấy từ access log hoặc analytics. Test một endpoint đơn lẻ bỏ qua tương tác giữa các luồng (một query tìm kiếm nặng làm chậm cả checkout vì chung database).
- **Dữ liệu giống thật**: database với kích thước thật (query nhanh trên 1.000 dòng có thể chậm trên 100 triệu dòng vì plan khác và index không còn nằm gọn trong RAM), nhiều user và sản phẩm khác nhau để cache không hit 100% một cách vô lý.
- **Môi trường**: càng giống production càng tốt. Kết quả trên laptop không nói gì về production. Test trên production (ngoài giờ cao điểm, với traffic được đánh dấu) cho kết quả thật nhất nhưng cần kiểm soát kỹ.
- **Máy tạo tải không được là điểm nghẽn**: theo dõi CPU và mạng của máy chạy k6/Gatling; nếu nó 100% CPU thì nó gửi trễ và đo sai.
- **Warm-up**: bỏ qua giai đoạn đầu khi JIT, cache, connection pool chưa nóng.
- **Quan sát phía server** trong lúc test: CPU, bộ nhớ, connection pool, database, queue. Chỉ số phía client cho biết có vấn đề, chỉ số server cho biết vì sao. Chụp CPU profile ngay trong lúc giữ tải ổn định.

Công cụ phổ biến: k6 (script JavaScript), Gatling, JMeter, Locust (Python), wrk/wrk2 và vegeta cho HTTP đơn giản.
:::
:::en
Designing a load test worth running, and why each point matters:
- **Realistic scenarios**: mix endpoints in production proportions (e.g. 70% product views, 20% search, 8% add to cart, 2% checkout), taken from access logs or analytics. Testing a single endpoint ignores interactions between flows (a heavy search query slows checkout because they share a database).
- **Realistic data**: a production-sized database (a query that's fast on 1,000 rows can be slow on 100 million because the plan changes and the index no longer fits in RAM), many distinct users and products so the cache doesn't hit 100% unrealistically.
- **Environment**: as close to production as possible. Results on a laptop say nothing about production. Testing in production (off-peak, with tagged traffic) gives the most realistic results but needs careful control.
- **The load generator must not be the bottleneck**: watch the CPU and network of the machine running k6/Gatling; at 100% CPU it sends late and measures wrong.
- **Warm-up**: discard the initial phase while JIT, caches and connection pools are cold.
- **Observe the server side** during the test: CPU, memory, connection pools, database, queues. Client-side numbers tell you there's a problem; server-side numbers tell you why. Capture a CPU profile while load is held steady.

Popular tools: k6 (JavaScript scripts), Gatling, JMeter, Locust (Python), wrk/wrk2 and vegeta for simple HTTP.
:::

:::vi
## 9. Mô hình tải mở, đóng và coordinated omission

Đây là phần nhiều người làm sai mà không biết.

**Mô hình đóng (closed)**: có N user ảo, mỗi user gửi request, **chờ** response, rồi mới gửi tiếp. Khi hệ thống chậm, user ảo gửi ít request hơn: tải tự giảm theo. Hệ quả: hệ thống càng chậm thì tải càng nhẹ, che giấu vấn đề.

**Mô hình mở (open)**: request đến theo lịch cố định (ví dụ 100 request/giây) bất kể response nhanh hay chậm. Đây là cách traffic internet thật hành xử: người dùng mới không biết server đang chậm. Khi hệ thống không theo kịp, hàng đợi tăng và độ trễ tăng vọt, đúng như ngoài đời.

**Coordinated omission**, với số liệu cụ thể (giả định minh họa). Ta muốn đo một service phục vụ mỗi request trong 1ms, ở tốc độ 100 request/giây (cứ 10ms một request), trong 100 giây. Ở giây thứ 50, service bị treo 2 giây (ví dụ một GC pause dài).

*Công cụ kiểu đóng* (gửi request tiếp theo khi request trước xong):
1. Trong 98 giây bình thường, nó gửi khoảng 9.800 request, mỗi cái đo được 1ms.
2. Đúng lúc treo, có một request đang bay; nó chờ 2 giây và được ghi là 2.000ms.
3. Trong 2 giây treo, công cụ **không gửi gì** vì đang chờ request kia. Khoảng 200 request lẽ ra phải đến thì không tồn tại.
4. Kết quả: khoảng 9.801 mẫu, chỉ 1 mẫu chậm. p99 = 1ms, p99,9 = 1ms. Chỉ có max là 2.000ms, và người ta thường bỏ qua max như "nhiễu".

*Công cụ kiểu mở* (gửi đúng lịch mỗi 10ms):
1. 9.800 request ngoài lúc treo đo được khoảng 1ms.
2. 200 request đến trong 2 giây treo đều phải chờ. Request đến lúc bắt đầu treo chờ khoảng 2.000ms, request đến cuối đợt treo chờ khoảng 10ms: độ trễ trải đều từ 0 đến 2.000ms.
3. Tổng 10.000 mẫu, 200 mẫu (2%) chậm. 1% chậm nhất là 100 request đến sớm nhất trong đợt treo, độ trễ khoảng 1.000ms đến 2.000ms.
4. Kết quả: **p99 khoảng 1.000ms**, so với 1ms ở công cụ đóng. Chênh lệch ba bậc độ lớn, và con số 1.000ms mới là thứ người dùng thật trải qua.

Tên gọi đến từ việc công cụ đo đã "phối hợp" (coordinate) với hệ thống bị đo: hệ thống chậm thì công cụ tự lùi lại, và các mẫu tệ nhất bị bỏ sót (omission). Cách tránh: dùng mô hình mở (trong k6 là executor `constant-arrival-rate` hoặc `ramping-arrival-rate`; wrk2 cũng được thiết kế để sửa vấn đề này). Với k6, hãy để ý metric `dropped_iterations`: nếu không đủ user ảo để giữ lịch, k6 báo các vòng bị bỏ, nghĩa là bạn đang thiếu `maxVUs` hoặc máy tạo tải đã quá tải.

Sơ đồ sau so sánh hai mô hình trong đúng đợt treo 2 giây.
:::
:::en
## 9. Open vs closed workload models and coordinated omission

This is where many people go wrong without knowing it.

**Closed model**: N virtual users, each sends a request, **waits** for the response, then sends the next. When the system slows down, virtual users send fewer requests: the load drops on its own. Consequence: the slower the system, the lighter the load, which hides the problem.

**Open model**: requests arrive on a fixed schedule (e.g. 100 requests/second) regardless of how fast responses come back. That's how real internet traffic behaves: new users don't know the server is slow. When the system can't keep up, queues grow and latency shoots up, just like in real life.

**Coordinated omission**, with concrete (illustrative) numbers. We want to measure a service that handles each request in 1ms, at 100 requests/second (one every 10ms), for 100 seconds. At second 50 the service stalls for 2 seconds (e.g. a long GC pause).

*A closed-style tool* (sends the next request when the previous one finishes):
1. During the 98 normal seconds it sends about 9,800 requests, each measured at 1ms.
2. When the stall hits, one request is in flight; it waits 2 seconds and is recorded as 2,000ms.
3. During the 2-second stall the tool **sends nothing**, because it's waiting on that request. About 200 requests that should have arrived never exist.
4. Result: about 9,801 samples, only one slow. p99 = 1ms, p99.9 = 1ms. Only the max shows 2,000ms, and people often dismiss the max as "noise".

*An open-style tool* (sends exactly on schedule every 10ms):
1. The 9,800 requests outside the stall measure about 1ms.
2. The 200 requests arriving during the 2-second stall all wait. The one arriving at the start of the stall waits about 2,000ms, the one arriving at the end about 10ms: latencies spread evenly from 0 to 2,000ms.
3. 10,000 samples in total, 200 (2%) slow. The slowest 1% are the 100 requests that arrived earliest in the stall, with latencies of roughly 1,000ms to 2,000ms.
4. Result: **p99 around 1,000ms**, versus 1ms from the closed tool. Three orders of magnitude apart, and 1,000ms is what real users experience.

The name comes from the measuring tool "coordinating" with the system under test: when the system slows, the tool backs off, and the worst samples are omitted. The fix: use an open model (in k6, the `constant-arrival-rate` or `ramping-arrival-rate` executors; wrk2 was also designed to correct this). In k6, watch the `dropped_iterations` metric: if there aren't enough virtual users to keep the schedule, k6 reports skipped iterations, meaning `maxVUs` is too low or the load generator is overloaded.

The diagram below compares the two models during the same 2-second stall.
:::

```mermaid
sequenceDiagram
    participant C as Closed tool
    participant O as Open tool
    participant S as Service
    Note over S: stall starts at t=50s
    C->>S: request 1
    O->>S: request 1
    O->>S: request 2 at +10ms
    O->>S: request 3 at +20ms
    Note over O,S: ...200 requests queued during the stall
    Note over C: waits, sends nothing else
    Note over S: stall ends at t=52s
    S-->>C: response 1, recorded 2000ms
    S-->>O: responses 1..200, recorded 2000ms down to 10ms
    Note over C: p99 still 1ms
    Note over O: p99 around 1000ms
```

```js
// load.js — k6, open model with production-like mix and pass/fail thresholds
import http from 'k6/http'
import { check } from 'k6'

export const options = {
  scenarios: {
    traffic: {
      executor: 'ramping-arrival-rate', // open model: rate doesn't drop when the server slows
      startRate: 100,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 2000,
      stages: [
        { duration: '2m', target: 100 },   // warm-up
        { duration: '5m', target: 1000 },  // ramp to expected peak
        { duration: '10m', target: 1000 }, // hold
        { duration: '5m', target: 2000 },  // stress beyond peak
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.001'],
    'http_req_duration{name:product}': ['p(99)<300'],
    'http_req_duration{name:checkout}': ['p(99)<800'],
  },
}

const BASE = __ENV.BASE_URL
const productIds = JSON.parse(open('./product-ids.json')) // many distinct IDs, realistic cache behaviour

export default function () {
  const r = Math.random()
  const id = productIds[Math.floor(Math.random() * productIds.length)]
  if (r < 0.7) {
    const res = http.get(`${BASE}/products/${id}`, { tags: { name: 'product' } })
    check(res, { 'product 200': (x) => x.status === 200 })
  } else if (r < 0.9) {
    http.get(`${BASE}/search?q=shoes`, { tags: { name: 'search' } })
  } else if (r < 0.98) {
    http.post(`${BASE}/cart/items`, JSON.stringify({ productId: id, qty: 1 }), {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'cart' },
    })
  } else {
    http.post(`${BASE}/checkout`, null, { tags: { name: 'checkout' } })
  }
}
```

:::vi
## 10. Đọc kết quả: một buổi load test điển hình

Ghép mọi thứ lại, đây là diễn biến của một buổi breakpoint test (số liệu minh họa) trên API sản phẩm, mục tiêu p99 dưới 300ms:

| Tốc độ đến / Arrival rate | p50 | p99 | CPU app | Pool DB đang dùng / DB pool in use (max 20) | Nhận xét / Notes |
|---|---|---|---|---|---|
| 200 rps | 15ms | 40ms | 15% | 4 | Vùng phẳng / Flat region |
| 600 rps | 16ms | 55ms | 40% | 12 | Vẫn ổn / Still fine |
| 900 rps | 25ms | 180ms | 55% | 19 | Pool gần đầy / Pool nearly full |
| 1.000 rps | 60ms | 900ms | 58% | 20, có hàng chờ / 20, queueing | Đầu gối / The knee |
| 1.200 rps | 400ms | timeout | 60% | 20, hàng chờ dài / long queue | Lỗi tăng / Errors climb |

Cách suy luận:
1. **p99 gãy ở khoảng 1.000 rps trong khi CPU chỉ gần 60%**: điểm nghẽn không phải CPU.
2. **Pool đầy đúng lúc đầu gối**: theo Little, ở 1.000 rps với khoảng 20ms giữ connection, cần trung bình 20 connection, tức đúng bằng giới hạn pool. Hàng chờ hình thành và độ trễ dựng đứng như bảng ở mục 7.
3. **Kiểm tra giả thuyết trước khi sửa**: xem metric thời gian chờ lấy connection và trace, xác nhận khoảng trống trước span database.
4. **Sửa một thứ**: hoặc giảm thời gian giữ connection (query nhanh hơn, không giữ connection trong lúc gọi service khác), hoặc tăng pool nếu database còn dư năng lực. Rồi chạy lại cùng kịch bản.
5. **Lặp lại**: điểm nghẽn tiếp theo có thể là CPU của app, lúc đó mới cần CPU profile.

Nếu ngay từ đầu chỉ nhìn CPU 60%, ta sẽ kết luận "còn dư 40%" và lên kế hoạch năng lực sai hoàn toàn.
:::
:::en
## 10. Reading results: a typical load test session

Putting it all together, here's how a breakpoint test (illustrative numbers) on a product API plays out, with a target of p99 under 300ms:

| Tốc độ đến / Arrival rate | p50 | p99 | CPU app | Pool DB đang dùng / DB pool in use (max 20) | Nhận xét / Notes |
|---|---|---|---|---|---|
| 200 rps | 15ms | 40ms | 15% | 4 | Vùng phẳng / Flat region |
| 600 rps | 16ms | 55ms | 40% | 12 | Vẫn ổn / Still fine |
| 900 rps | 25ms | 180ms | 55% | 19 | Pool gần đầy / Pool nearly full |
| 1.000 rps | 60ms | 900ms | 58% | 20, có hàng chờ / 20, queueing | Đầu gối / The knee |
| 1.200 rps | 400ms | timeout | 60% | 20, hàng chờ dài / long queue | Lỗi tăng / Errors climb |

The reasoning:
1. **p99 breaks around 1,000 rps while CPU is only near 60%**: the bottleneck isn't CPU.
2. **The pool fills exactly at the knee**: by Little's law, 1,000 rps with about 20ms of connection hold time needs 20 connections on average, exactly the pool limit. A queue forms and latency goes vertical, as in the table in section 7.
3. **Check the hypothesis before fixing**: look at the connection-acquire wait metric and traces, and confirm the gap before the database span.
4. **Change one thing**: either reduce connection hold time (faster queries, don't hold a connection while calling another service), or grow the pool if the database has spare capacity. Then rerun the same scenario.
5. **Repeat**: the next bottleneck might be app CPU, and only then do you need a CPU profile.

Had you looked only at CPU at 60%, you'd conclude "40% headroom left" and plan capacity completely wrong.
:::

:::vi
## 11. Lỗi hay gặp

- **Tối ưu trước khi đo**, hoặc tối ưu phần không phải điểm nghẽn.
- **Nhìn trung bình** thay vì p95/p99; so sánh hai lần chạy với điều kiện khác nhau.
- **Đọc trục ngang flame graph như thời gian**, hoặc kết luận "query nhanh" vì dải database mỏng trong profile CPU.
- **Load test mô hình đóng** và tin vào p99 đẹp (coordinated omission).
- **Test một endpoint với một ID**, cache hit 100%, database trống.
- **Máy tạo tải quá yếu** hoặc nằm khác region, đo cả độ trễ mạng.
- **Không quan sát server** khi test, nên biết là chậm nhưng không biết vì sao.
- **Chỉ test một lần trước khi ra mắt**: hiệu năng thoái hóa dần theo từng thay đổi. Đưa load test cơ bản vào pipeline định kỳ hoặc trước release lớn, kèm ngưỡng pass/fail.
- **Quên rằng load test có thể gọi dịch vụ thật bên thứ ba** (gửi email, SMS, cổng thanh toán): phải mock hoặc dùng sandbox.
:::
:::en
## 11. Common mistakes

- **Optimizing before measuring**, or optimizing something that isn't the bottleneck.
- **Looking at averages** instead of p95/p99; comparing two runs under different conditions.
- **Reading a flame graph's x-axis as time**, or concluding "the query is fast" because the database sliver is thin in a CPU profile.
- **Closed-model load tests** and trusting a pretty p99 (coordinated omission).
- **Testing one endpoint with one ID**: 100% cache hits, empty database.
- **An underpowered load generator** or one in another region, measuring network latency too.
- **Not watching the server** during the test, so you know it's slow but not why.
- **Testing only once before launch**: performance degrades change by change. Put a baseline load test in a scheduled pipeline or before major releases, with pass/fail thresholds.
- **Forgetting the load test may hit real third-party services** (email, SMS, payment gateways): mock them or use sandboxes.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Độ trễ API tăng mạnh khi tải tăng nhưng CPU chỉ 30%. Bạn nghĩ tới gì? / API latency climbs sharply with load but CPU is only 30%. What do you suspect?</summary>

:::vi
CPU thấp mà độ trễ tăng theo tải nghĩa là request đang chờ một tài nguyên có giới hạn, không phải đang tính toán. Nghi phạm: connection pool database quá nhỏ (xem metric số request chờ lấy connection), lock tranh chấp trong database (`pg_stat_activity` với `wait_event`, `pg_locks`), giới hạn đồng thời của một service phụ thuộc, thread pool hoặc libuv thread pool trong Node (mặc định 4 luồng, dùng cho thao tác như `fs`, `crypto` async, `dns.lookup`), hoặc event loop bị chặn bởi đoạn đồng bộ dài. Trace sẽ cho thấy thời gian chờ nằm ở span nào, thường là một khoảng trống trước span database. Định luật Little giúp kiểm tra kích thước pool: 1.000 request/giây nhân 20ms giữ connection là 20 connection trung bình; pool nhỏ hơn thế chắc chắn có hàng chờ. CPU profiler sẽ không giúp ở đây, vì thời gian chờ không nằm trên CPU.
:::
:::en
Low CPU with latency rising under load means requests are waiting on a bounded resource, not computing. Suspects: a database connection pool that's too small (check the metric for requests waiting to acquire a connection), lock contention in the database (`pg_stat_activity` with `wait_event`, `pg_locks`), a concurrency limit in a dependency, a thread pool or Node's libuv thread pool (4 threads by default, used by `fs`, async `crypto`, `dns.lookup`), or an event loop blocked by long synchronous code. A trace shows which span the wait sits in, often a gap before the database span. Little's law checks pool size: 1,000 requests/second times 20ms of connection hold time is 20 connections on average; any smaller pool is guaranteed to queue. A CPU profiler won't help here, because waiting time isn't on the CPU.
:::

</details>

<details>
<summary>Q2. Coordinated omission là gì? / What is coordinated omission?</summary>

:::vi
Là sai lệch khi công cụ load test dùng mô hình đóng: mỗi user ảo chờ response mới gửi request tiếp. Khi server bị treo, các request lẽ ra đến trong thời gian treo không bao giờ được gửi nên không được đo, và công cụ chỉ ghi nhận vài request chậm. Ví dụ: 100 request/giây, service 1ms, treo 2 giây trong 100 giây chạy. Công cụ đóng ghi 1 mẫu 2.000ms trên gần 9.800 mẫu, p99 vẫn là 1ms. Công cụ mở ghi 200 request bị kẹt với độ trễ trải từ 0 đến 2.000ms, p99 khoảng 1.000ms. Cách tránh là dùng mô hình mở với tốc độ đến cố định, như executor arrival-rate trong k6 hoặc wrk2, và theo dõi `dropped_iterations` để chắc chắn công cụ giữ được lịch.
:::
:::en
It's the distortion you get when a load testing tool uses a closed model: each virtual user waits for a response before sending the next request. When the server stalls, the requests that should have arrived during the stall are never sent, so they're never measured, and the tool records only a few slow requests. Example: 100 requests/second, 1ms service time, a 2-second stall in a 100-second run. The closed tool records one 2,000ms sample among about 9,800, and p99 stays at 1ms. The open tool records 200 stuck requests with latencies spread from 0 to 2,000ms, and p99 is about 1,000ms. The fix is an open model with a fixed arrival rate, like k6's arrival-rate executors or wrk2, plus watching `dropped_iterations` to make sure the tool kept the schedule.
:::

</details>

<details>
<summary>Q3. Một service Node.js bị OOM kill sau khoảng 6 giờ chạy. Bạn điều tra thế nào? / A Node.js service is OOM-killed after about 6 hours. How do you investigate?</summary>

:::vi
Mẫu "tăng dần rồi chết" gợi ý memory leak. Tôi xem metric heap used theo thời gian: nếu đáy của đường răng cưa sau mỗi lần GC cứ nhích lên thì là leak, còn nếu ổn định ở mức cao thì chỉ là heap limit đặt quá thấp so với nhu cầu. Sau đó tái hiện bằng soak test trên staging, chụp heap snapshot ở ba thời điểm (dùng `--heapsnapshot-signal` hoặc inspector), so sánh để thấy loại object nào tăng, rồi xem chuỗi retainer từ root để biết ai giữ chúng và retained size bao nhiêu: thường là cache không giới hạn, Map toàn cục, listener không gỡ, hoặc closure. Sửa bằng giới hạn kích thước và TTL cho cache, gỡ listener, chạy lại soak test để xác nhận, và thêm alert theo xu hướng bộ nhớ thay vì chờ OOM.
:::
:::en
The "grows, then dies" pattern suggests a leak. I look at heap used over time: if the bottom of the sawtooth after each GC keeps creeping up, it's a leak; if it plateaus high, the heap limit is simply too low for the workload. Then I reproduce with a soak test on staging, take heap snapshots at three points (via `--heapsnapshot-signal` or the inspector), compare them to see which object types grow, and follow the retainer chain from a root to see who holds them and their retained size: usually an unbounded cache, a global Map, listeners never removed, or a closure. Fix with size limits and TTLs on caches, remove listeners, rerun the soak test to confirm, and add an alert on the memory trend instead of waiting for the OOM.
:::

</details>

<details>
<summary>Q4. Thiết kế load test cho đợt sale dự kiến gấp 5 lần traffic bình thường. / Design a load test for a sale expected at 5× normal traffic.</summary>

:::vi
Lấy tỉ lệ endpoint và hành vi từ access log ngày thường, điều chỉnh cho hành vi ngày sale (tỉ lệ checkout cao hơn, dồn vào vài sản phẩm hot, nghĩa là tranh chấp tồn kho trên cùng vài dòng dữ liệu). Dữ liệu và môi trường giống production về kích thước. Dùng mô hình mở: warm-up, tăng dần tới 5 lần, giữ ổn định, rồi một spike test mô phỏng khoảnh khắc mở bán, và stress lên khoảng 7–8 lần để biết biên và cách hệ thống hỏng (lỗi nhanh hay treo dây chuyền). Đặt ngưỡng pass/fail theo SLO. Trong lúc chạy, theo dõi server, database, pool, cache, queue, và tốc độ autoscaling: nếu scale mất 3 phút thì spike trong 3 phút đầu phải được chịu bằng năng lực có sẵn. Mock cổng thanh toán. Mỗi điểm nghẽn tìm được thì sửa một thứ và chạy lại.
:::
:::en
Take the endpoint mix and behaviour from normal-day access logs and adjust for sale-day behaviour (more checkouts, traffic concentrated on a few hot products, which means inventory contention on the same few rows). Production-sized data and environment. Use an open model: warm-up, ramp to 5×, hold, then a spike test simulating the moment the sale opens, and stress to about 7–8× to learn the margin and how the system fails (fast errors or a cascading hang). Set pass/fail thresholds from the SLOs. While running, watch servers, database, pools, cache, queues and autoscaling speed: if scaling takes 3 minutes, the first 3 minutes of the spike must be absorbed by existing capacity. Mock the payment gateway. For each bottleneck found, change one thing and rerun.
:::

</details>

<details>
<summary>Q5. Đọc flame graph thế nào? / How do you read a flame graph?</summary>

:::vi
Mỗi mẫu là một call stack; các stack giống nhau được gộp lại. Trục ngang là tỉ lệ số mẫu, không phải trình tự thời gian: các khung cùng tầng được xếp theo chữ cái, nên trái phải không có nghĩa trước sau. Khối càng rộng nghĩa là hàm đó, cùng các hàm nó gọi, chiếm càng nhiều CPU. Trục dọc là call stack, khối trên được gọi bởi khối dưới. Tôi tìm các khối rộng ở đỉnh, nơi có self time lớn, vì đó là chỗ CPU thật sự tiêu tốn. Một khối rộng ở giữa nhưng phía trên chia thành nhiều khối nhỏ nghĩa là chi phí rải rác ở các hàm con. Hai lưu ý: profile CPU không thấy thời gian chờ I/O, nên dải database mỏng không có nghĩa query nhanh; và luôn chụp profile dưới tải giống thật, vì profile lúc rảnh chủ yếu cho thấy code khởi động và GC.
:::
:::en
Each sample is a call stack; identical stacks are merged. The x-axis is the fraction of samples, not time order: frames on the same level are sorted alphabetically, so left and right don't mean before and after. The wider a block, the more CPU that function and its callees used. The y-axis is the call stack; a block is called by the one below it. I look for wide blocks at the top, with large self time, because that's where CPU is actually spent. A wide block in the middle whose top splits into many small blocks means the cost is spread across its children. Two caveats: a CPU profile doesn't see I/O waiting, so a thin database sliver doesn't mean the query is fast; and always profile under realistic load, because an idle profile mostly shows startup code and GC.
:::

</details>

:::vi
## 13. Tóm tắt

- Bắt đầu bằng mục tiêu có số (percentile, throughput, tỉ lệ lỗi), đo, sửa một thứ, đo lại.
- Dùng trace và phương pháp USE để phân loại: CPU, chờ I/O, hay chờ tài nguyên có giới hạn. CPU profiler chỉ thấy thời gian on-CPU.
- Sampling profiler định kỳ chụp call stack và đếm; flame graph gộp các stack, độ rộng là tỉ lệ mẫu, trục ngang không phải thời gian.
- Leak là object vẫn còn đường đi từ root; tìm bằng so sánh heap snapshot và chuỗi retainer. Ở Node, đo event loop lag và cẩn thận thread pool 4 luồng của libuv.
- Định luật Little kiểm tra kích thước pool; độ trễ tăng vọt khi mức sử dụng gần 100%, nên vận hành có biên an toàn dưới đầu gối.
- Dùng mô hình tải mở để tránh coordinated omission; kịch bản, dữ liệu, môi trường phải giống thật và máy tạo tải không được là điểm nghẽn.
:::
:::en
## 13. Summary

- Start with numeric targets (percentiles, throughput, error rate), measure, change one thing, measure again.
- Use traces and the USE method to classify: CPU, I/O wait, or waiting on a bounded resource. A CPU profiler only sees on-CPU time.
- A sampling profiler periodically captures the call stack and counts; a flame graph merges stacks, width is the fraction of samples, and the x-axis isn't time.
- A leak is an object still reachable from a root; find it by comparing heap snapshots and following retainers. In Node, measure event loop lag and watch out for libuv's 4-thread pool.
- Little's law checks pool sizes; latency shoots up as utilization nears 100%, so operate with a safety margin below the knee.
- Use an open workload model to avoid coordinated omission; scenarios, data and environment must be realistic, and the load generator must not be the bottleneck.
:::
