---
title_vi: "Runtime và ngôn ngữ backend: Node.js, Java, Go, Python"
title_en: "Backend runtimes and languages: Node.js, Java, Go, Python"
summary_vi: Cùng là viết API, nhưng Node.js, Java, Go và Python chạy code và xử lý nhiều request đồng thời theo những cách rất khác nhau. Bài này đi từ dưới lên, từ socket và hệ điều hành, qua cách mỗi runtime thực thi code (thông dịch, JIT, biên dịch), đến từng mô hình concurrency (event loop, thread-per-request, goroutine, GIL) với timeline cụ thể, rồi mới bàn cách chọn ngôn ngữ.
summary_en: They all serve APIs, but Node.js, Java, Go and Python run code and handle concurrent requests in very different ways. This article goes bottom-up, from sockets and the operating system, through how each runtime executes code (interpreting, JIT, ahead-of-time compiling), to each concurrency model (event loop, thread-per-request, goroutines, the GIL) with concrete timelines, and only then discusses how to choose a language.
tags: nodejs, java, go, python, runtime, concurrency, backend, interview
---

:::vi
## 1. Vì sao cần hiểu runtime?

Nhiều fresher chỉ biết "em viết Node.js" hay "em code Spring Boot", nhưng không biết code của mình **thực sự chạy thế nào**. Đến khi API bị treo vì một vòng lặp nặng, hay server Python chỉ dùng được một nhân CPU dù máy có tám nhân, họ không biết bắt đầu từ đâu.

**Runtime** là môi trường thực thi chương trình: nó quản lý bộ nhớ (cấp phát, thu gom rác), lập lịch chạy code, và cung cấp API làm việc với file, mạng, thread. Khi so sánh các runtime backend, có hai câu hỏi quan trọng nhất:

1. **Code được thực thi thế nào?** Biên dịch thẳng ra mã máy, biên dịch ra bytecode rồi JIT, hay thông dịch?
2. **Xử lý nhiều request đồng thời thế nào?** Mỗi request một thread, một event loop duy nhất, hay hàng nghìn "thread nhẹ"?

Câu hỏi thứ hai quan trọng hơn với backend, vì phần lớn thời gian của một request là **chờ I/O**. Hãy xem một request `GET /orders/42` điển hình: parse request mất khoảng 0,1ms CPU, truy vấn database mất 20ms *chờ*, gọi service thanh toán mất 80ms *chờ*, serialize JSON mất 0,2ms CPU. Tổng 100ms nhưng CPU chỉ thực sự làm việc chưa tới 1ms. Câu hỏi cốt lõi của mọi runtime là: **trong 99ms chờ đợi đó, ai làm gì?** Mỗi nền tảng trả lời câu hỏi này theo một cách, và câu trả lời quyết định nó phục vụ được bao nhiêu request, tốn bao nhiêu RAM, và dễ viết code đến mức nào.
:::
:::en
## 1. Why understand the runtime?

Many freshers only know "I write Node.js" or "I code Spring Boot" without knowing how their code **actually runs**. When an API hangs because of a heavy loop, or a Python server uses one CPU core on an eight-core machine, they don't know where to start.

A **runtime** is the environment that executes a program: it manages memory (allocation, garbage collection), schedules code, and provides APIs for files, networking and threads. When comparing backend runtimes, two questions matter most:

1. **How is code executed?** Compiled straight to machine code, compiled to bytecode and then JIT-compiled, or interpreted?
2. **How are many concurrent requests handled?** One thread per request, a single event loop, or thousands of "lightweight threads"?

The second question matters more for backends, because most of a request's time is spent **waiting on I/O**. Take a typical `GET /orders/42`: parsing the request takes about 0.1ms of CPU, the database query takes 20ms of *waiting*, calling the payment service takes 80ms of *waiting*, and serializing JSON takes 0.2ms of CPU. That's 100ms in total, but the CPU actually works for less than 1ms. The core question for every runtime is: **during those 99ms of waiting, who does what?** Each platform answers it differently, and the answer determines how many requests it can serve, how much RAM it needs, and how easy the code is to write.
:::

:::vi
## 2. Nền tảng chung: process, thread và I/O ở tầng hệ điều hành

Mọi runtime cuối cùng đều chạy trên hệ điều hành, nên cần nắm vài khái niệm của OS trước.

- **Process** là một chương trình đang chạy, có vùng nhớ riêng. Process này không đọc được bộ nhớ của process khác.
- **Thread** là một luồng thực thi bên trong process. Các thread trong cùng process **chia sẻ** heap. Mỗi thread hệ điều hành (OS thread) có **stack** riêng, thường được dành sẵn cỡ vài trăm KB đến vài MB (với JVM trên Linux 64-bit, mặc định khoảng 1MB và chỉnh bằng `-Xss`).
- **Context switch**: khi kernel tạm dừng thread A để chạy thread B, nó phải lưu thanh ghi của A, nạp thanh ghi của B, và cache CPU thường bị "nguội". Mỗi lần chỉ tốn vài micro giây, nhưng với hàng chục nghìn thread thì chi phí này cộng dồn rất đáng kể.
- **Concurrency** là *xử lý xen kẽ* nhiều việc (có thể chỉ trên một nhân); **parallelism** là *chạy cùng lúc thật sự* trên nhiều nhân CPU.

Giờ đến điều quan trọng nhất: một request HTTP thực chất là dữ liệu đi qua một **socket**. Có hai cách để đọc socket:

1. **Blocking I/O**: thread gọi `read(socket)`. Nếu chưa có dữ liệu, kernel cho thread đó "ngủ" và chỉ đánh thức khi dữ liệu tới. Code dễ viết (cứ đọc tuần tự), nhưng một thread đang ngủ không làm được việc gì khác. Muốn chờ 1.000 socket cùng lúc thì cần 1.000 thread.
2. **Non-blocking I/O kèm cơ chế thông báo**: chương trình đánh dấu socket là non-blocking, rồi đăng ký hàng nghìn socket với một cơ chế của kernel (**epoll** trên Linux, **kqueue** trên macOS/BSD, **IOCP** trên Windows). Sau đó một thread duy nhất gọi `epoll_wait()` và kernel trả về: "socket 17 và 342 đã có dữ liệu". Thread xử lý đúng hai socket đó rồi lại hỏi tiếp. Một thread có thể canh hàng chục nghìn kết nối.

Mọi mô hình concurrency trong bài đều là một cách kết hợp hai công cụ này. Node.js dùng trực tiếp cách 2. Java truyền thống dùng cách 1. Go và Java virtual threads cho bạn *viết code như cách 1* nhưng bên dưới runtime *dùng cách 2*.
:::
:::en
## 2. Common ground: processes, threads and I/O at the OS level

Every runtime ultimately runs on the operating system, so a few OS concepts come first.

- A **process** is a running program with its own memory space. One process can't read another's memory.
- A **thread** is a flow of execution inside a process. Threads in the same process **share** the heap. Each operating-system thread (OS thread) has its own **stack**, typically reserved at a few hundred KB to a few MB (for the JVM on 64-bit Linux the default is around 1MB, tunable with `-Xss`).
- A **context switch** happens when the kernel pauses thread A to run thread B: it saves A's registers, loads B's, and the CPU caches often go "cold". Each switch costs only microseconds, but with tens of thousands of threads it adds up significantly.
- **Concurrency** means *interleaving* many tasks (possibly on one core); **parallelism** means *truly running at the same time* on multiple CPU cores.

Now the most important part: an HTTP request is really data flowing through a **socket**. There are two ways to read a socket:

1. **Blocking I/O**: the thread calls `read(socket)`. If no data is there yet, the kernel puts the thread to "sleep" and wakes it only when data arrives. The code is easy to write (just read sequentially), but a sleeping thread can't do anything else. Waiting on 1,000 sockets at once needs 1,000 threads.
2. **Non-blocking I/O plus a notification mechanism**: the program marks sockets as non-blocking and registers thousands of them with a kernel facility (**epoll** on Linux, **kqueue** on macOS/BSD, **IOCP** on Windows). A single thread then calls `epoll_wait()` and the kernel answers: "sockets 17 and 342 have data". The thread handles exactly those two and asks again. One thread can watch tens of thousands of connections.

Every concurrency model in this article combines these two tools. Node.js uses option 2 directly. Classic Java uses option 1. Go and Java virtual threads let you *write code like option 1* while the runtime *uses option 2* underneath.
:::

:::vi
## 3. Code được thực thi thế nào: thông dịch, JIT và biên dịch AOT

Máy tính chỉ chạy được **mã máy** (machine code). Có ba cách đi từ mã nguồn tới mã máy:

- **Biên dịch AOT (Ahead-Of-Time)**: trình biên dịch dịch toàn bộ mã nguồn ra mã máy *trước khi chạy* (Go, Rust, C++). Kết quả là một file thực thi. Khởi động gần như tức thì, không cần cài runtime trên server.
- **Thông dịch (interpret)**: CPython dịch mã nguồn ra **bytecode** (các lệnh trung gian, file `.pyc`), rồi một vòng lặp trong trình thông dịch đọc từng lệnh bytecode và thực hiện nó. Mỗi lệnh `a + b` phải qua bước kiểm tra kiểu của `a`, tìm hàm cộng phù hợp, cấp phát object kết quả. Linh hoạt, nhưng code tính toán thuần chậm hơn nhiều so với mã máy.
- **JIT (Just-In-Time)**: kết hợp cả hai. JVM (Java) và V8 (JavaScript) bắt đầu bằng cách thông dịch, đồng thời **đếm xem hàm nào chạy nhiều** ("hot"). Hàm hot được biên dịch ra mã máy ngay trong lúc chạy, có tối ưu dựa trên dữ liệu thực tế đã quan sát.

Cơ chế JIT diễn ra theo các bước:

1. Code chạy lần đầu ở tầng thông dịch (V8 gọi là Ignition; JVM có interpreter riêng). Trong lúc chạy, runtime ghi lại **profile**: hàm này được gọi bao nhiêu lần, tham số thường có kiểu gì.
2. Khi một hàm đủ hot, runtime biên dịch nhanh ra mã máy ít tối ưu (JVM: trình biên dịch C1; V8 có các tầng trung gian như Sparkplug và Maglev).
3. Nếu hàm còn hot hơn nữa, trình biên dịch tối ưu mạnh (JVM: C2; V8: TurboFan) sinh mã máy dựa trên **giả định** từ profile, ví dụ "tham số `x` luôn là số nguyên nhỏ". Nhờ vậy nó bỏ được các bước kiểm tra kiểu.
4. Nếu một ngày giả định sai (bỗng `x` là chuỗi), mã tối ưu bị hủy và quay về tầng thấp hơn. Bước này gọi là **deoptimization**.

Đây là lý do có hiện tượng **warm-up**: một service Java vừa khởi động thường chậm hơn ở những request đầu tiên, rồi nhanh dần lên khi JIT đã biên dịch các đường code nóng. Cũng là lý do Java tốn RAM hơn: JVM giữ trong bộ nhớ cả bytecode, profile, mã đã biên dịch và trình biên dịch.

Cả bốn nền tảng đều có **garbage collector (GC)**: runtime tự tìm các object không còn ai tham chiếu và giải phóng chúng, nên bạn không phải `free()` như C. Cái giá là GC tốn CPU và đôi khi phải tạm dừng chương trình trong thời gian ngắn để làm việc ("stop-the-world pause"). Các GC hiện đại cố gắng làm phần lớn việc song song với chương trình để giảm thời gian dừng.
:::
:::en
## 3. How code is executed: interpreting, JIT and AOT compilation

Computers only run **machine code**. There are three ways to get from source code to machine code:

- **AOT (Ahead-Of-Time) compilation**: a compiler translates all the source into machine code *before it runs* (Go, Rust, C++). The result is an executable file. Startup is near-instant and no runtime needs to be installed on the server.
- **Interpreting**: CPython compiles source to **bytecode** (intermediate instructions, `.pyc` files), then a loop inside the interpreter reads each bytecode instruction and performs it. Each `a + b` goes through checking the type of `a`, finding the right add function and allocating a result object. Flexible, but pure computation is much slower than machine code.
- **JIT (Just-In-Time)**: a combination. The JVM (Java) and V8 (JavaScript) start by interpreting while **counting which functions run a lot** ("hot"). Hot functions get compiled to machine code while the program runs, optimized using real observed data.

JIT works in steps:

1. Code first runs in the interpreter tier (V8 calls it Ignition; the JVM has its own interpreter). Meanwhile the runtime records a **profile**: how often this function is called, what types its arguments usually have.
2. Once a function is hot enough, the runtime quickly compiles lightly optimized machine code (JVM: the C1 compiler; V8 has intermediate tiers such as Sparkplug and Maglev).
3. If it gets hotter still, the optimizing compiler (JVM: C2; V8: TurboFan) generates machine code based on **assumptions** from the profile, such as "argument `x` is always a small integer". That lets it skip type checks.
4. If an assumption later turns out wrong (suddenly `x` is a string), the optimized code is thrown away and execution falls back to a lower tier. This is called **deoptimization**.

This is why **warm-up** exists: a freshly started Java service is often slower on its first requests and speeds up as the JIT compiles the hot paths. It's also why Java uses more RAM: the JVM keeps bytecode, profiles, compiled code and the compilers themselves in memory.

All four platforms have a **garbage collector (GC)**: the runtime finds objects nobody references anymore and frees them, so you never call `free()` as in C. The price is CPU time and occasional short pauses of the program while the GC works ("stop-the-world pauses"). Modern GCs try to do most of their work concurrently with the program to keep pauses short.
:::

:::vi
## 4. Node.js: một thread, event loop, non-blocking I/O

**Node.js** chạy JavaScript ngoài trình duyệt, dùng engine **V8** để chạy code và thư viện **libuv** để làm I/O bất đồng bộ. Code JavaScript của bạn chạy trên **một thread chính**. libuv dùng epoll/kqueue/IOCP để canh mọi socket, và có thêm một **thread pool** nhỏ (mặc định 4 thread, chỉnh bằng biến môi trường `UV_THREADPOOL_SIZE`) cho những việc hệ điều hành không hỗ trợ non-blocking tốt: đọc file, `dns.lookup`, một số hàm của `crypto` và `zlib`. Lưu ý: socket mạng (HTTP, kết nối database) **không** đi qua thread pool.

Theo dõi chuyện gì xảy ra khi hai request A và B tới gần như cùng lúc, mỗi request cần một truy vấn database 20ms:

1. libuv báo socket của A có dữ liệu. Event loop gọi handler của A trên thread chính.
2. Handler A chạy tới `await db.query(...)`. Driver ghi câu SQL vào socket tới database (non-blocking, xong ngay), trả về một Promise chưa xong. Hàm async của A **tạm dừng**, thread chính rảnh.
3. Event loop thấy socket của B có dữ liệu, gọi handler B. B cũng gửi truy vấn và tạm dừng.
4. Thread chính không còn việc, libuv gọi `epoll_wait()` và ngủ cho tới khi có socket sẵn sàng.
5. Khoảng 20ms sau, kết quả của A về. Driver resolve Promise của A, phần còn lại của handler A (sau `await`) được xếp vào hàng microtask và chạy, gửi response.
6. Kết quả của B về, tương tự.

Trong 20ms chờ, không có thread nào bị chiếm. Đó là lý do một process Node phục vụ được hàng nghìn kết nối với ít RAM. Sơ đồ dưới đây vẽ lại timeline đó.
:::
:::en
## 4. Node.js: one thread, an event loop, non-blocking I/O

**Node.js** runs JavaScript outside the browser, using the **V8** engine to execute code and the **libuv** library for asynchronous I/O. Your JavaScript runs on **one main thread**. libuv uses epoll/kqueue/IOCP to watch every socket, plus a small **thread pool** (4 threads by default, tunable with the `UV_THREADPOOL_SIZE` environment variable) for work the OS doesn't support well in non-blocking form: file reads, `dns.lookup`, some `crypto` and `zlib` functions. Note: network sockets (HTTP, database connections) do **not** go through the thread pool.

Follow what happens when two requests A and B arrive almost together, each needing a 20ms database query:

1. libuv reports that A's socket has data. The event loop calls A's handler on the main thread.
2. Handler A runs until `await db.query(...)`. The driver writes the SQL to the database socket (non-blocking, instant) and returns a pending Promise. A's async function **suspends** and the main thread is free.
3. The event loop sees B's socket has data and calls handler B. B also sends its query and suspends.
4. With nothing to do, libuv calls `epoll_wait()` and sleeps until a socket is ready.
5. About 20ms later, A's result arrives. The driver resolves A's Promise, the rest of handler A (after the `await`) is queued as a microtask and runs, sending the response.
6. B's result arrives and is handled the same way.

During the 20ms wait, no thread is occupied. That's why one Node process can serve thousands of connections with little RAM. The diagram below redraws that timeline.
:::

```mermaid
sequenceDiagram
    participant K as "Kernel (epoll)"
    participant L as "Event loop (main thread)"
    participant D as "Database"
    K->>L: socket A readable
    L->>D: send query for A
    Note over L: handler A suspends at await
    K->>L: socket B readable
    L->>D: send query for B
    Note over L: handler B suspends, loop idles in epoll_wait
    D-->>K: rows for A
    K->>L: db socket readable
    Note over L: resume A, send response A
    D-->>K: rows for B
    K->>L: db socket readable
    Note over L: resume B, send response B
```

:::vi
**Điểm yếu chí mạng**: vì chỉ có một thread chạy JavaScript, việc tốn CPU (vòng lặp lớn, xử lý ảnh, `JSON.parse` một chuỗi khổng lồ, hash mật khẩu bằng hàm đồng bộ) sẽ **chặn event loop**. Trong lúc đó libuv không thể gọi bất kỳ callback nào, kể cả khi kết quả database của request khác đã về. *Mọi* request khác phải chờ, kể cả `/health`, nên load balancer có thể tưởng server đã chết.

Giải pháp: chuyển việc tính toán sang `worker_threads` (thread riêng với V8 instance riêng, giao tiếp bằng message), tách ra service khác, hoặc đẩy vào [background job](#/backend/junior/background-jobs). Để dùng nhiều nhân CPU, chạy **nhiều process** Node (module `cluster`, PM2, hoặc nhiều container sau load balancer). Thứ tự chi tiết của các phase trong event loop xem bài [Event loop](#/frontend/junior/event-loop).

Một hiểu lầm hay gặp: "Node đơn luồng nên không có race condition". Sai. Hai request vẫn **xen kẽ nhau tại các điểm `await`**: A đọc số dư 100, tạm dừng; B đọc số dư 100, tạm dừng; A ghi 100 − 30 = 70; B ghi 100 − 50 = 50. Kết quả 50 thay vì 20. Race condition kiểu này cần transaction hoặc lock ở database, không phải mutex trong code.
:::
:::en
**The fatal weakness**: since only one thread runs JavaScript, CPU-heavy work (a large loop, image processing, `JSON.parse` on a huge string, hashing passwords with a synchronous function) **blocks the event loop**. Meanwhile libuv can't invoke any callback, even if another request's database result has already arrived. *Every* other request waits, including `/health`, so the load balancer may think the server is dead.

Fixes: move computation to `worker_threads` (a separate thread with its own V8 instance, communicating by messages), split it into another service, or push it into a [background job](#/backend/junior/background-jobs). To use multiple CPU cores, run **multiple Node processes** (the `cluster` module, PM2, or several containers behind a load balancer). For the detailed order of event loop phases, see the [Event loop](#/frontend/junior/event-loop) article.

A common misconception: "Node is single-threaded so it has no race conditions." Wrong. Two requests still **interleave at `await` points**: A reads balance 100 and suspends; B reads balance 100 and suspends; A writes 100 − 30 = 70; B writes 100 − 50 = 50. The result is 50 instead of 20. This kind of race needs a transaction or a lock in the database, not a mutex in code.
:::

```ts
// ❌ One slow request freezes the whole server
app.get('/report', (req, res) => {
  let sum = 0
  for (let i = 0; i < 5e9; i++) sum += i // CPU-bound: the event loop is stuck here
  res.json({ sum })
})
app.get('/health', (req, res) => res.json({ ok: true })) // can't respond until /report finishes

// ✅ I/O is fine: while awaiting, the event loop serves other requests
app.get('/users/:id', async (req, res) => {
  const user = await db.users.findById(req.params.id) // non-blocking wait
  res.json(user)
})

// ✅ CPU work moved off the main thread
import { Worker } from 'node:worker_threads'
app.get('/report2', (req, res) => {
  const w = new Worker('./report-worker.js') // runs in its own thread and V8 isolate
  w.once('message', (sum) => res.json({ sum }))
  w.once('error', (err) => res.status(500).json({ error: err.message }))
})
```

:::vi
## 5. Java: JVM, thread-per-request và virtual threads

**Java** được biên dịch ra bytecode, chạy trên **JVM** với JIT như mục 3 mô tả.

**Mô hình truyền thống: thread-per-request.** Server như Tomcat (mà Spring Boot nhúng sẵn) có một thread pool, mặc định tối đa 200 thread. Cơ chế:

1. Một thread nhận kết nối mới và đưa request vào hàng đợi của pool.
2. Một thread rảnh trong pool lấy request, chạy controller của bạn từ đầu đến cuối.
3. Khi code gọi JDBC để truy vấn database, thread đó **blocking**: kernel cho nó ngủ tới khi có kết quả.
4. Có kết quả, thread chạy tiếp, ghi response, rồi quay về pool.

Ưu điểm: code tuần tự, stack trace rõ ràng, dễ debug. Giới hạn: số request **đang xử lý cùng lúc** bằng số thread. Nếu cả 200 thread đều đang chờ một service chậm 2 giây, request thứ 201 phải xếp hàng dù CPU gần như rảnh. Tăng lên 10.000 thread thì tốn hàng GB cho stack và kernel mất nhiều thời gian context switch.

**Đa luồng thật sự**: khác Node, các thread Java chạy song song trên nhiều nhân, nên Java mạnh cả với việc tính toán nặng. Nhưng vì thread chia sẻ heap, hai thread cùng sửa một object sẽ gây **race condition**, phải dùng `synchronized`, lock hoặc các collection thread-safe như `ConcurrentHashMap`.

**Virtual threads** (chính thức từ **Java 21**, Project Loom) giải quyết giới hạn số thread mà vẫn giữ code tuần tự:

1. Virtual thread là object do JVM quản lý, stack của nó nằm trên heap và chỉ lớn bằng mức thực sự dùng. Tạo một triệu virtual thread là khả thi.
2. JVM chạy các virtual thread trên một nhóm nhỏ OS thread gọi là **carrier thread** (mặc định khoảng bằng số nhân CPU).
3. Khi virtual thread gọi một thao tác blocking được JDK hỗ trợ (socket, `Thread.sleep`, lock của `java.util.concurrent`), JVM **tháo** nó khỏi carrier (unmount), lưu stack lên heap, và để carrier chạy virtual thread khác. Bên dưới, I/O được đăng ký với cơ chế non-blocking của OS.
4. Khi I/O xong, virtual thread được gắn lại (mount) lên một carrier rảnh và chạy tiếp như chưa có gì xảy ra.

Lưu ý phiên bản: ở Java 21 đến 23, virtual thread bị "ghim" (pinned) vào carrier khi blocking bên trong khối `synchronized`, làm mất lợi ích; Java 24 đã khắc phục phần lớn trường hợp này. Lựa chọn khác là lập trình reactive (Spring WebFlux) để non-blocking như Node, đổi lại code khó đọc và debug hơn.

Hệ sinh thái: **Spring Boot** thống trị mảng backend doanh nghiệp (ngân hàng, bảo hiểm, thương mại điện tử lớn). Kotlin cũng chạy trên JVM và dùng được với Spring.
:::
:::en
## 5. Java: the JVM, thread-per-request and virtual threads

**Java** compiles to bytecode and runs on the **JVM** with a JIT as described in section 3.

**The classic model: thread-per-request.** Servers like Tomcat (embedded by Spring Boot) have a thread pool, with a default maximum of 200 threads. The mechanism:

1. One thread accepts new connections and puts requests on the pool's queue.
2. An idle pool thread takes a request and runs your controller from start to finish.
3. When the code calls JDBC to query the database, that thread **blocks**: the kernel puts it to sleep until the result arrives.
4. With the result in hand, the thread continues, writes the response and returns to the pool.

Pros: sequential code, clear stack traces, easy debugging. The limit: the number of requests **in progress at once** equals the number of threads. If all 200 threads are waiting on a service that takes 2 seconds, request 201 queues even though the CPU is nearly idle. Raising it to 10,000 threads costs gigabytes of stack and the kernel spends a lot of time context switching.

**Real multithreading**: unlike Node, Java threads run in parallel on multiple cores, so Java is strong at heavy computation too. But because threads share the heap, two threads modifying one object cause **race conditions**, so you need `synchronized`, locks or thread-safe collections like `ConcurrentHashMap`.

**Virtual threads** (final since **Java 21**, Project Loom) remove the thread-count limit while keeping sequential code:

1. A virtual thread is an object managed by the JVM; its stack lives on the heap and is only as large as actually used. Creating a million virtual threads is feasible.
2. The JVM runs virtual threads on a small group of OS threads called **carrier threads** (by default roughly one per CPU core).
3. When a virtual thread makes a blocking call the JDK supports (sockets, `Thread.sleep`, `java.util.concurrent` locks), the JVM **unmounts** it from its carrier, saves its stack to the heap, and lets the carrier run another virtual thread. Underneath, the I/O is registered with the OS's non-blocking mechanism.
4. When the I/O completes, the virtual thread is mounted onto a free carrier and continues as if nothing happened.

Version note: in Java 21 to 23, a virtual thread gets "pinned" to its carrier when it blocks inside a `synchronized` block, losing the benefit; Java 24 fixed most of these cases. The other option is reactive programming (Spring WebFlux), non-blocking like Node, at the cost of code that's harder to read and debug.

Ecosystem: **Spring Boot** dominates enterprise backends (banking, insurance, large e-commerce). Kotlin also runs on the JVM and works with Spring.
:::

:::vi
## 6. Go: binary biên dịch sẵn, goroutine và scheduler G-M-P

**Go** biên dịch thẳng ra **một file thực thi** duy nhất (thường liên kết tĩnh), không cần cài runtime riêng trên server. Khởi động gần như tức thì, tốn ít RAM, nên rất hợp với container và công cụ hạ tầng (Docker và Kubernetes đều viết bằng Go). "Runtime" của Go vẫn tồn tại, nhưng được nhúng sẵn vào binary: nó gồm GC và scheduler.

**Goroutine** là "thread nhẹ" do runtime của Go quản lý. Một goroutine bắt đầu với stack chỉ vài KB và stack tự lớn lên khi cần, nên có thể có hàng trăm nghìn goroutine. Scheduler của Go dùng mô hình **G-M-P**:

- **G** (goroutine): đơn vị công việc, gồm stack và vị trí đang chạy.
- **M** (machine): một OS thread thật.
- **P** (processor): "giấy phép" để chạy code Go, kèm một hàng đợi goroutine cục bộ. Số P bằng `GOMAXPROCS`, mặc định bằng số nhân CPU.

Cơ chế lập lịch:

1. `go f()` tạo một G mới và đặt vào hàng đợi của P hiện tại.
2. Mỗi M phải cầm một P mới được chạy code Go. M lấy G từ hàng đợi của P và chạy nó.
3. Khi G đọc socket mà chưa có dữ liệu, runtime **không** cho M ngủ. Nó đăng ký socket với **netpoller** (bọc epoll/kqueue/IOCP), đánh dấu G là đang chờ, và M lấy G khác ra chạy.
4. Khi netpoller báo socket sẵn sàng, G được đưa trở lại hàng đợi để chạy tiếp.
5. Nếu G thực hiện một system call blocking thật (ví dụ đọc file), M bị kernel giữ lại; runtime tách P khỏi M đó và giao P cho một M khác để các G còn lại không bị kẹt.
6. P nào hết việc sẽ **ăn cắp (work stealing)** một nửa hàng đợi của P khác, giữ mọi nhân đều bận.
7. Từ Go 1.14, runtime có thể ngắt (preempt) một G chạy vòng lặp quá lâu, để một goroutine tính toán nặng không chiếm P mãi mãi.
:::
:::en
## 6. Go: a precompiled binary, goroutines and the G-M-P scheduler

**Go** compiles straight to **a single executable** (usually statically linked), with no separate runtime to install on the server. Startup is near-instant and RAM use is low, which suits containers and infrastructure tools (Docker and Kubernetes are both written in Go). Go's "runtime" still exists, but it's baked into the binary: it consists of the GC and the scheduler.

A **goroutine** is a "lightweight thread" managed by Go's runtime. A goroutine starts with a stack of just a few KB that grows when needed, so hundreds of thousands of goroutines are possible. Go's scheduler uses the **G-M-P** model:

- **G** (goroutine): a unit of work, with its stack and current position.
- **M** (machine): a real OS thread.
- **P** (processor): a "licence" to run Go code, with a local run queue of goroutines. The number of Ps equals `GOMAXPROCS`, which defaults to the number of CPU cores.

How scheduling works:

1. `go f()` creates a new G and puts it on the current P's queue.
2. An M must hold a P to run Go code. The M takes a G from its P's queue and runs it.
3. When a G reads a socket with no data yet, the runtime does **not** put the M to sleep. It registers the socket with the **netpoller** (a wrapper over epoll/kqueue/IOCP), marks the G as waiting, and the M picks another G to run.
4. When the netpoller reports the socket ready, the G goes back on a queue to continue.
5. If a G makes a truly blocking system call (e.g. reading a file), the kernel holds the M; the runtime detaches the P from that M and hands it to another M so the remaining Gs aren't stuck.
6. A P that runs out of work **steals** half of another P's queue, keeping all cores busy.
7. Since Go 1.14, the runtime can preempt a G that loops for too long, so a CPU-heavy goroutine can't hog a P forever.
:::

```mermaid
flowchart LR
    subgraph P1["P1 (local run queue)"]
        G1["G1 running"]
        G2["G2 ready"]
        G3["G3 ready"]
    end
    subgraph P2["P2 (local run queue)"]
        G4["G4 running"]
    end
    M1["M1 = OS thread"] --> P1
    M2["M2 = OS thread"] --> P2
    NP["Netpoller (epoll)"]
    G5["G5 waiting on socket"] -.-> NP
    NP -- "socket ready: requeue G5" --> P1
    P2 -- "queue empty: steal half" --> P1
    CPU1["CPU core 1"] --- M1
    CPU2["CPU core 2"] --- M2
```

:::vi
Sơ đồ trên cho thấy vì sao Go "vừa dễ viết vừa hiệu quả": thư viện chuẩn `net/http` chạy **mỗi request trong một goroutine**. Bạn viết code tuần tự, có vẻ blocking (`rows, err := db.Query(...)`), nhưng khi goroutine chờ I/O, runtime tự chuyển M sang goroutine khác. Bạn có sự đơn giản của thread-per-request và hiệu quả gần với event loop, lại tận dụng được mọi nhân CPU.

**Channel** là cơ chế để các goroutine trao đổi dữ liệu an toàn: gửi vào một channel chưa có người nhận thì goroutine gửi tạm dừng (do scheduler quản lý, không tốn OS thread) cho tới khi có người nhận. Triết lý của Go: "Don't communicate by sharing memory; share memory by communicating." Tuy vậy goroutine vẫn chia sẻ bộ nhớ, nên sửa chung một map mà không có `sync.Mutex` vẫn là race condition; `go test -race` giúp phát hiện.

Ngôn ngữ cố ý **đơn giản**: ít tính năng, kiểu tĩnh, xử lý lỗi tường minh bằng cách trả `error` thay vì exception. Framework: thư viện chuẩn đã đủ cho nhiều dự án; Gin, Echo, Fiber là các lựa chọn phổ biến.
:::
:::en
The diagram shows why Go is "easy to write yet efficient": the standard `net/http` library runs **each request in its own goroutine**. You write sequential, seemingly blocking code (`rows, err := db.Query(...)`), but when the goroutine waits on I/O, the runtime switches the M to another goroutine. You get the simplicity of thread-per-request with efficiency close to an event loop, while using every CPU core.

**Channels** let goroutines exchange data safely: sending on a channel with no receiver suspends the sending goroutine (managed by the scheduler, not consuming an OS thread) until a receiver arrives. Go's philosophy: "Don't communicate by sharing memory; share memory by communicating." Goroutines still share memory, though, so modifying a shared map without a `sync.Mutex` is still a race; `go test -race` helps catch it.

The language is deliberately **simple**: few features, static typing, explicit error handling by returning `error` instead of exceptions. Frameworks: the standard library is enough for many projects; Gin, Echo and Fiber are popular options.
:::

:::vi
## 7. Python: CPython, GIL, sync và async

**Python** nổi tiếng vì cú pháp dễ đọc, viết nhanh, và hệ sinh thái mạnh nhất cho **data, AI/ML**. Bản cài đặt phổ biến nhất là **CPython**.

**GIL (Global Interpreter Lock)** là một khóa duy nhất trong CPython: thread nào muốn chạy bytecode Python phải đang giữ GIL. Vì sao lại có nó? CPython quản lý bộ nhớ bằng **đếm tham chiếu (reference counting)**: mỗi object có một bộ đếm, tăng khi có biến trỏ tới, giảm khi biến mất đi. Nếu hai thread cùng tăng bộ đếm mà không có khóa, bộ đếm sai và object bị giải phóng sớm. Một khóa toàn cục là cách đơn giản và nhanh (cho chương trình đơn luồng) để bảo vệ mọi bộ đếm.

GIL vận hành như sau:

1. Thread T1 giữ GIL và chạy bytecode.
2. Thread T2 muốn chạy, phải chờ. Sau một khoảng thời gian (mặc định 5ms, xem `sys.getswitchinterval()`), T2 yêu cầu và T1 nhả GIL ở điểm an toàn tiếp theo.
3. Khi một thread làm **I/O blocking** (đọc socket, `time.sleep`), nó **nhả GIL trước khi** vào system call, nên thread khác chạy được trong lúc chờ.
4. Thư viện viết bằng C như NumPy cũng có thể nhả GIL trong lúc tính toán dài trên dữ liệu của chúng.

Hệ quả: thread **không** giúp code Python tính toán thuần chạy song song trên nhiều nhân (hai thread tính toán xen kẽ trên một nhân, có khi còn chậm hơn một thread). Với code chờ I/O thì thread vẫn có ích. Lưu ý phiên bản: PEP 703 đưa vào bản build "free-threaded" không có GIL, thử nghiệm từ Python 3.13 và được hỗ trợ chính thức từ 3.14, nhưng vẫn **không phải mặc định** và không phải thư viện C nào cũng tương thích.

**Mô hình sync (WSGI)**: Django, Flask chạy truyền thống theo kiểu mỗi worker xử lý một request tại một thời điểm. Để tận dụng nhiều nhân, server như Gunicorn chạy **nhiều process worker**, mỗi process có GIL riêng. Đổi lại mỗi process tốn RAM riêng.

**Mô hình async (ASGI)**: với `asyncio` và `async`/`await`, Python có event loop giống hệt Node: một thread, nhiều coroutine, dùng epoll bên dưới. **FastAPI** là framework async phổ biến. Bẫy giống Node: gọi thư viện blocking (driver database đồng bộ, `requests`, `time.sleep`) bên trong hàm `async def` sẽ chặn cả event loop. FastAPI có cách giảm thiểu: hàm khai báo bằng `def` thường (không async) sẽ được chạy trong một thread pool.

Framework: Django (đầy đủ, có ORM và trang admin sẵn), Flask (gọn nhẹ), FastAPI (async, tự sinh tài liệu OpenAPI từ type hint).
:::
:::en
## 7. Python: CPython, the GIL, sync and async

**Python** is known for readable syntax, fast development and the strongest ecosystem for **data and AI/ML**. The most common implementation is **CPython**.

The **GIL (Global Interpreter Lock)** is a single lock in CPython: a thread must hold the GIL to run Python bytecode. Why does it exist? CPython manages memory by **reference counting**: each object has a counter that goes up when a variable points to it and down when that reference disappears. If two threads incremented a counter without a lock, the count would be wrong and the object could be freed too early. One global lock is a simple way, fast for single-threaded programs, to protect every counter.

The GIL works like this:

1. Thread T1 holds the GIL and runs bytecode.
2. Thread T2 wants to run and must wait. After an interval (5ms by default, see `sys.getswitchinterval()`), T2 requests the GIL and T1 releases it at its next safe point.
3. When a thread does **blocking I/O** (reading a socket, `time.sleep`), it **releases the GIL before** entering the system call, so other threads can run during the wait.
4. C libraries such as NumPy can also release the GIL during long computations on their own data.

The consequence: threads do **not** make pure-Python computation run in parallel on multiple cores (two computing threads interleave on one core, sometimes slower than one thread). For I/O-bound code, threads still help. Version note: PEP 703 introduced a "free-threaded" build without the GIL, experimental in Python 3.13 and officially supported since 3.14, but it is still **not the default** and not every C library is compatible.

**The sync model (WSGI)**: Django and Flask traditionally have each worker handle one request at a time. To use multiple cores, servers like Gunicorn run **multiple worker processes**, each with its own GIL. The cost is separate RAM per process.

**The async model (ASGI)**: with `asyncio` and `async`/`await`, Python has an event loop just like Node: one thread, many coroutines, epoll underneath. **FastAPI** is the popular async framework. Same trap as Node: calling blocking libraries (a synchronous database driver, `requests`, `time.sleep`) inside an `async def` function blocks the entire event loop. FastAPI mitigates this: functions declared with plain `def` (not async) are run in a thread pool.

Frameworks: Django (batteries included, with an ORM and admin site), Flask (lightweight), FastAPI (async, generates OpenAPI docs from type hints).
:::

:::vi
## 8. So sánh bốn mô hình trên cùng một tình huống

Giả sử máy có **2 nhân CPU** và có **1.000 request đồng thời**, mỗi request chờ database 100ms và dùng 1ms CPU. Bảng dưới theo dõi tài nguyên mỗi mô hình phải giữ trong lúc chờ:
:::
:::en
## 8. Comparing the four models on the same scenario

Suppose a machine has **2 CPU cores** and **1,000 concurrent requests**, each waiting 100ms on the database and using 1ms of CPU. The table below tracks what each model has to hold during the wait:
:::

| Mô hình / Model | Trong lúc chờ DB / During the DB wait | Request thứ 1.000 / Request 1,000 | Dùng cả 2 nhân? / Uses both cores? |
|---|---|---|---|
| Node.js, 1 process | 1.000 Promise trên heap, 1 thread / 1,000 Promises on the heap, 1 thread | Được xử lý ngay / Served immediately | ❌ (cần cluster / needs cluster) |
| Java, pool 200 thread | 200 OS thread ngủ, 800 request xếp hàng / 200 sleeping OS threads, 800 queued | Chờ khoảng 4 lượt, cỡ 400ms / Waits about 4 rounds, ~400ms | ✅ |
| Java 21 virtual threads | 1.000 virtual thread trên heap, vài carrier / 1,000 virtual threads on the heap, a few carriers | Được xử lý ngay / Served immediately | ✅ |
| Go | 1.000 goroutine chờ netpoller, 2 P / 1,000 goroutines parked on the netpoller, 2 Ps | Được xử lý ngay / Served immediately | ✅ |
| Python Gunicorn, 4 sync worker | 4 request đang chờ, 996 xếp hàng / 4 in progress, 996 queued | Chờ khoảng 250 lượt / Waits about 250 rounds | ✅ (nhiều process / via processes) |
| Python FastAPI async | 1.000 coroutine, 1 thread / 1,000 coroutines, 1 thread | Được xử lý ngay / Served immediately | ❌ (cần nhiều worker / needs workers) |

:::vi
Lưu ý con số "xử lý ngay" giả định database chịu nổi 1.000 truy vấn đồng thời. Trong thực tế, nút thắt thường chuyển sang **connection pool** của database (thường chỉ vài chục kết nối), nên các mô hình hiệu quả vẫn phải xếp hàng ở đó. Runtime hiệu quả không làm database nhanh hơn, nó chỉ ngừng lãng phí tài nguyên trong lúc chờ.

Sơ đồ dưới tóm tắt bản chất: ai giữ request trong lúc chờ.
:::
:::en
Note that "served immediately" assumes the database can handle 1,000 concurrent queries. In practice the bottleneck usually moves to the database **connection pool** (often just a few dozen connections), so even the efficient models end up queueing there. An efficient runtime doesn't make the database faster; it just stops wasting resources while waiting.

The diagram below sums up the essence: who holds a request while it waits.
:::

```mermaid
flowchart TB
    R["1000 concurrent requests waiting on I/O"]
    R --> A["Thread-per-request (classic Java, sync Python)"]
    R --> B["Event loop (Node.js, asyncio)"]
    R --> C["M:N scheduling (Go, Java virtual threads)"]
    A --> A1["Each waiting request holds an OS thread and its stack"]
    B --> B1["Each waiting request is a callback or Promise on the heap"]
    C --> C1["Each waiting request is a small parked stack on the heap"]
    A1 --> A2["Sequential code, limited by thread count"]
    B1 --> B2["Cheap, but CPU work blocks everyone"]
    C1 --> C2["Sequential code and cheap waiting, uses all cores"]
```

:::vi
## 9. Cùng một endpoint, bốn ngôn ngữ

Một endpoint `GET /health` trả `{"status": "ok"}` trong mỗi ngôn ngữ, để thấy phong cách khác nhau. Để ý dòng comment nói về mô hình concurrency của từng cái.
:::
:::en
## 9. The same endpoint in four languages

A `GET /health` endpoint returning `{"status": "ok"}` in each language, to show the different styles. Notice the comment about each one's concurrency model.
:::

```ts
// Node.js + Express (TypeScript): one JS thread, event loop
import express from 'express'
const app = express()
app.get('/health', (req, res) => {
  res.json({ status: 'ok' })
})
app.listen(3000)
```

```java
// Java + Spring Boot: each request runs on a Tomcat pool thread
// (or a virtual thread with spring.threads.virtual.enabled=true on Spring Boot 3.2+)
@RestController
public class HealthController {
    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "ok"); // serialized to JSON by Spring
    }
}
```

```go
// Go, standard library only
package main

import (
	"encoding/json"
	"net/http"
)

func main() {
	http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})
	http.ListenAndServe(":3000", nil) // each request runs in its own goroutine
}
```

```python
from fastapi import FastAPI

app = FastAPI()  # Python + FastAPI: asyncio event loop

@app.get("/health")
async def health():
    return {"status": "ok"}
```

:::vi
## 10. So sánh và cách chọn

Không có ngôn ngữ "tốt nhất", chỉ có ngôn ngữ phù hợp với bài toán, đội ngũ và hệ sinh thái. Khi chọn, hãy cân nhắc theo thứ tự:

1. **Đội đang giỏi gì?** Một đội giỏi Java viết Go lần đầu sẽ chậm và mắc lỗi hơn nhiều so với khác biệt hiệu năng giữa hai ngôn ngữ.
2. **Thư viện cần thiết có sẵn không?** AI/ML gần như bắt buộc Python; tích hợp hệ thống doanh nghiệp cũ thường dễ nhất với Java.
3. **Đặc điểm tải**: chủ yếu chờ I/O thì mô hình nào cũng ổn; tính toán nặng trong request thì tránh Node và Python thuần.
4. **Ràng buộc vận hành**: cần khởi động nhanh và ít RAM (serverless, nhiều container nhỏ) thì Go có lợi; JVM khởi động chậm hơn (có thể giảm bằng GraalVM native image, đổi lại thời gian build lâu hơn).
5. **Tuyển dụng** và hệ sinh thái lâu dài.

Các nền tảng khác cũng rất phổ biến: **C# / .NET** (hiệu năng tốt, mạnh trong doanh nghiệp, ASP.NET Core dùng async/await trên thread pool), **PHP** (Laravel, vẫn chạy rất nhiều website, mô hình truyền thống là mỗi request một tiến trình worker của PHP-FPM), **Rust** (hiệu năng và an toàn bộ nhớ, không có GC, đường học dốc), **Ruby** (Rails, phát triển nhanh).
:::
:::en
## 10. Comparison and how to choose

There's no "best" language, only one that fits the problem, the team and the ecosystem. When choosing, consider in this order:

1. **What is the team good at?** A Java team writing Go for the first time will be slower and make more mistakes than any performance difference between the two languages.
2. **Are the needed libraries available?** AI/ML practically requires Python; integrating with legacy enterprise systems is usually easiest in Java.
3. **Load profile**: mostly I/O waiting works fine in any model; heavy computation inside requests argues against Node and pure Python.
4. **Operational constraints**: if you need fast startup and little RAM (serverless, many small containers), Go has an edge; the JVM starts slower (GraalVM native image can reduce this, at the cost of longer builds).
5. **Hiring** and the long-term ecosystem.

Other platforms are also very common: **C# / .NET** (good performance, strong in enterprises, ASP.NET Core uses async/await on a thread pool), **PHP** (Laravel, still runs a huge number of websites, classically one PHP-FPM worker process per request), **Rust** (performance and memory safety, no GC, steep learning curve), **Ruby** (Rails, fast development).
:::

| | Node.js | Java | Go | Python |
|---|---|---|---|---|
| Thực thi / Execution | V8, JIT | Bytecode trên JVM, JIT / Bytecode on the JVM, JIT | Biên dịch ra mã máy / Compiled to native | CPython thông dịch bytecode / CPython interprets bytecode |
| Concurrency | Event loop 1 thread + non-blocking I/O / Single-threaded event loop | Thread pool; virtual threads (Java 21+) | Goroutine trên nhiều nhân / Goroutines across cores | Process worker; asyncio; GIL |
| Việc nặng CPU / CPU-heavy work | Yếu: chặn event loop / Weak: blocks the loop | Mạnh / Strong | Mạnh / Strong | Yếu nếu thuần Python / Weak in pure Python |
| Kiểu dữ liệu / Typing | Động; tĩnh với TypeScript / Dynamic; static with TS | Tĩnh / Static | Tĩnh / Static | Động, có type hint / Dynamic with hints |
| Khởi động, RAM / Startup, RAM | Nhanh, vừa / Fast, moderate | Chậm hơn, nhiều hơn / Slower, more | Rất nhanh, ít / Very fast, low | Nhanh, vừa / Fast, moderate |
| Thế mạnh / Sweet spot | API I/O nhiều, realtime, chung TS với FE / I/O-heavy APIs, realtime, shared TS | Hệ thống doanh nghiệp lớn / Large enterprise systems | Microservice, hạ tầng, CLI / Microservices, infra, CLIs | AI/ML, data, prototype nhanh / AI/ML, data, rapid prototyping |

:::vi
## 11. Lỗi hay gặp

- Chạy việc nặng CPU trong request handler của Node.js, hoặc dùng hàm đồng bộ như `fs.readFileSync`, `bcrypt.hashSync` trong code xử lý request. Mỗi lần gọi là một lần cả server đứng hình.
- Nghĩ rằng Node.js "đơn luồng" nên không có race condition. Vẫn có: hai request xen kẽ nhau qua các `await` vẫn có thể cùng đọc rồi cùng ghi một bản ghi.
- Gọi thư viện blocking bên trong hàm `async` của Python, biến event loop thành một hàng đợi tuần tự.
- Nghĩ thêm thread vào Python sẽ làm code tính toán nhanh hơn (với CPython mặc định thì không, vì GIL).
- Tăng thread pool của Tomcat lên rất lớn để "chịu tải" mà không nhìn vào connection pool của database: thread thì đủ nhưng tất cả lại xếp hàng chờ kết nối.
- Chia sẻ biến giữa các thread (Java) hoặc goroutine (Go) mà không đồng bộ hóa. Go có cờ `-race` để phát hiện.
- Đo hiệu năng Java ngay sau khi khởi động, quên mất JIT chưa warm-up.
- Chọn ngôn ngữ theo trào lưu thay vì theo năng lực đội ngũ và yêu cầu bài toán.
:::
:::en
## 11. Common mistakes

- Running CPU-heavy work in a Node.js request handler, or using synchronous functions like `fs.readFileSync` or `bcrypt.hashSync` in request code. Every call freezes the whole server.
- Thinking Node.js is "single-threaded" so it has no race conditions. It does: two requests interleaving across `await`s can both read and then both write the same record.
- Calling blocking libraries inside Python `async` functions, turning the event loop into a sequential queue.
- Thinking more threads will speed up Python computation (with default CPython they won't, because of the GIL).
- Raising Tomcat's thread pool very high "to handle load" without looking at the database connection pool: there are enough threads, but they all queue for a connection.
- Sharing variables between threads (Java) or goroutines (Go) without synchronization. Go has the `-race` flag to detect this.
- Benchmarking Java right after startup, forgetting that the JIT hasn't warmed up yet.
- Picking a language by hype instead of team skills and project requirements.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Node.js đơn luồng, vậy làm sao nó xử lý được hàng nghìn request đồng thời? / Node.js is single-threaded, so how does it handle thousands of concurrent requests?</summary>

:::vi
Code JavaScript chạy trên một thread, nhưng I/O thì non-blocking. Khi một request cần gọi database, driver ghi truy vấn vào socket rồi trả về Promise, hàm async tạm dừng ở `await`, và event loop quay lại xử lý request khác thay vì đứng chờ. Việc canh hàng nghìn socket do kernel đảm nhận qua epoll hoặc kqueue, libuv chỉ hỏi "socket nào đã sẵn sàng". Một số việc như đọc file hay hash thì chạy trên thread pool của libuv. Khi kết quả về, phần còn lại của handler được xếp hàng và chạy. Vì phần lớn thời gian của request là chờ I/O, một thread vẫn phục vụ được rất nhiều request. Điểm yếu là việc nặng CPU sẽ chặn event loop và mọi request khác phải chờ.
:::
:::en
JavaScript runs on one thread, but I/O is non-blocking. When a request needs the database, the driver writes the query to a socket and returns a Promise, the async function suspends at `await`, and the event loop goes back to handling other requests instead of waiting. Watching thousands of sockets is done by the kernel through epoll or kqueue; libuv just asks "which sockets are ready". Some work like file reads or hashing runs on libuv's thread pool. When a result arrives, the rest of the handler is queued and runs. Since most of a request's time is I/O waiting, one thread can serve many requests. The weakness is that CPU-heavy work blocks the event loop and every other request waits.
:::

</details>

<details>
<summary>Q2. Đoán xem: endpoint /report chạy vòng lặp 5 giây, trong lúc đó gọi /health. Chuyện gì xảy ra trong Node, Java và Go? / Predict: /report runs a 5-second loop; meanwhile /health is called. What happens in Node, Java and Go?</summary>

:::vi
Trong Node.js, `/health` phải chờ khoảng 5 giây, vì vòng lặp chiếm thread duy nhất đang chạy JavaScript và event loop không thể xử lý request khác. Trong Java với thread-per-request, `/health` được một thread khác trong pool xử lý, chạy song song trên nhân khác, nên trả về ngay. Trong Go, mỗi request là một goroutine; `/health` được một P khác chạy trên nhân khác, và kể cả khi chỉ có một nhân, từ Go 1.14 runtime vẫn có thể preempt vòng lặp để chạy goroutine khác, nên `/health` cũng trả về nhanh. Với Node, cách sửa là chuyển việc tính toán sang `worker_threads`, sang background job, hoặc chạy nhiều process.
:::
:::en
In Node.js, `/health` waits about 5 seconds, because the loop occupies the only thread running JavaScript and the event loop can't handle other requests. In Java with thread-per-request, `/health` is handled by another pool thread running in parallel on another core, so it returns immediately. In Go, each request is a goroutine; `/health` runs on another P on another core, and even with a single core, since Go 1.14 the runtime can preempt the loop to run other goroutines, so `/health` returns quickly too. In Node, the fix is moving the computation to `worker_threads`, a background job, or running multiple processes.
:::

</details>

<details>
<summary>Q3. GIL trong Python là gì, vì sao có nó, và ảnh hưởng gì tới backend? / What is Python's GIL, why does it exist, and how does it affect backends?</summary>

:::vi
GIL là khóa toàn cục trong CPython, chỉ cho một thread chạy bytecode Python tại một thời điểm. Nó tồn tại vì CPython quản lý bộ nhớ bằng đếm tham chiếu, và một khóa toàn cục là cách đơn giản để các bộ đếm không bị hỏng khi nhiều thread cùng sửa. Hệ quả là thread không giúp code tính toán thuần chạy song song trên nhiều nhân. Với backend, phần lớn công việc là chờ I/O, và thread nhả GIL trước khi vào system call blocking, nên ảnh hưởng ít hơn người ta nghĩ. Để dùng nhiều nhân, Gunicorn chạy nhiều process worker, mỗi process một GIL; để phục vụ nhiều kết nối, dùng async với FastAPI. Bản build free-threaded không có GIL đã có từ 3.13 nhưng chưa phải mặc định.
:::
:::en
The GIL is a global lock in CPython that lets only one thread run Python bytecode at a time. It exists because CPython manages memory by reference counting, and one global lock is a simple way to keep the counters from being corrupted when multiple threads modify them. The consequence is that threads don't make pure-Python computation run in parallel on multiple cores. For backends, most work is I/O waiting, and threads release the GIL before entering blocking system calls, so the impact is smaller than people think. To use multiple cores, Gunicorn runs multiple worker processes, each with its own GIL; to serve many connections, use async with FastAPI. A free-threaded build without the GIL exists since 3.13 but isn't the default.
:::

</details>

<details>
<summary>Q4. Goroutine khác thread của hệ điều hành thế nào? / How do goroutines differ from OS threads?</summary>

:::vi
Thread hệ điều hành do kernel quản lý, mỗi thread được dành sẵn stack cỡ MB và việc chuyển đổi phải qua kernel, nên thường chỉ chạy được vài nghìn thread. Goroutine do runtime của Go quản lý, bắt đầu với stack vài KB và tự tăng khi cần, tạo và chuyển đổi diễn ra trong user space nên rẻ hơn nhiều, có thể có hàng trăm nghìn goroutine. Scheduler G-M-P chạy nhiều goroutine trên số OS thread bằng khoảng số nhân CPU. Khi goroutine chờ socket, runtime đăng ký socket với netpoller dựa trên epoll và cho thread chạy goroutine khác, khi socket sẵn sàng thì goroutine được xếp lại hàng đợi. Nhờ vậy lập trình viên viết code tuần tự mà vẫn đạt concurrency cao.
:::
:::en
OS threads are managed by the kernel; each reserves a stack of around a megabyte and switching goes through the kernel, so you can usually run only a few thousand. Goroutines are managed by Go's runtime, start with a few-KB stack that grows as needed, and are created and switched in user space, which is far cheaper, so hundreds of thousands are possible. The G-M-P scheduler runs many goroutines on roughly as many OS threads as CPU cores. When a goroutine waits on a socket, the runtime registers the socket with the epoll-based netpoller and lets the thread run another goroutine; when the socket is ready the goroutine is requeued. So developers write sequential code and still get high concurrency.
:::

</details>

<details>
<summary>Q5. Virtual threads của Java 21 giải quyết vấn đề gì? / What problem do Java 21 virtual threads solve?</summary>

:::vi
Mô hình thread-per-request truyền thống giới hạn số request đồng thời bằng số OS thread, mà OS thread thì đắt, nên server thường chỉ có vài trăm thread. Khi tất cả đang chờ một service chậm, request mới phải xếp hàng dù CPU rảnh. Virtual thread là thread do JVM quản lý, stack nằm trên heap. Khi nó gọi I/O blocking, JVM tháo nó khỏi carrier thread và cho carrier chạy virtual thread khác, khi I/O xong thì gắn lại. Kết quả là giữ được code tuần tự dễ đọc như cũ mà phục vụ được số request đồng thời lớn như mô hình non-blocking. Cần lưu ý ở Java 21 đến 23, blocking trong khối `synchronized` làm virtual thread bị ghim vào carrier, và chúng không giúp gì cho việc nặng CPU.
:::
:::en
The classic thread-per-request model caps concurrent requests at the number of OS threads, and OS threads are expensive, so servers usually have just a few hundred. When all of them wait on a slow service, new requests queue even though the CPU is idle. A virtual thread is a JVM-managed thread whose stack lives on the heap. When it makes a blocking I/O call, the JVM unmounts it from its carrier thread and lets the carrier run another virtual thread, remounting it when the I/O completes. The result keeps the same readable sequential code while handling as many concurrent requests as a non-blocking model. Caveats: in Java 21 to 23, blocking inside a `synchronized` block pins the virtual thread to its carrier, and virtual threads don't help with CPU-heavy work.
:::

</details>

<details>
<summary>Q6. Bạn sẽ chọn ngôn ngữ nào cho một API mới? / Which language would you choose for a new API?</summary>

:::vi
Em sẽ không chọn theo sở thích mà theo bối cảnh. Nếu đội đã mạnh TypeScript và API chủ yếu là CRUD, gọi database và dịch vụ khác, Node.js là lựa chọn tốt, lại chia sẻ được type với frontend. Nếu là hệ thống doanh nghiệp lớn, nhiều nghiệp vụ phức tạp, đội quen Java, thì Spring Boot có hệ sinh thái rất trưởng thành. Nếu cần service nhỏ gọn, ít RAM, khởi động nhanh, nhiều concurrency, Go phù hợp. Nếu gắn với AI/ML hoặc xử lý dữ liệu, Python với FastAPI là tự nhiên nhất. Ngoài ra em cân nhắc khả năng tuyển người và thư viện sẵn có, vì năng suất của đội thường quan trọng hơn khác biệt hiệu năng giữa các runtime.
:::
:::en
I wouldn't choose by preference but by context. If the team is strong in TypeScript and the API is mostly CRUD and calls to the database and other services, Node.js is a good choice and shares types with the frontend. For a large enterprise system with complex business logic and a team used to Java, Spring Boot has a very mature ecosystem. If we need small services with low RAM, fast startup and high concurrency, Go fits. If it's tied to AI/ML or data processing, Python with FastAPI is most natural. I'd also weigh hiring and available libraries, because team productivity usually matters more than performance differences between runtimes.
:::

</details>

:::vi
## 13. Tóm tắt

- Request backend chủ yếu là chờ I/O; câu hỏi cốt lõi của mọi runtime là ai giữ request trong lúc chờ.
- Ở tầng OS có hai cách: blocking I/O (một thread mỗi kết nối) và non-blocking I/O với epoll/kqueue (một thread canh nhiều kết nối).
- Node.js: một thread chạy JS, event loop trên libuv, non-blocking I/O; việc nặng CPU chặn tất cả, và vẫn có race condition tại các `await`.
- Java: JIT với warm-up, thread-per-request bị giới hạn bởi số thread; virtual threads (Java 21+) giữ code tuần tự mà concurrency cao.
- Go: binary biên dịch sẵn, scheduler G-M-P và netpoller cho code tuần tự chạy hiệu quả trên mọi nhân.
- Python: GIL tồn tại vì reference counting; scale bằng nhiều process hoặc asyncio, tránh gọi thư viện blocking trong `async def`.
- Chọn ngôn ngữ theo đội ngũ, thư viện, đặc điểm tải và ràng buộc vận hành, không theo trào lưu.
:::
:::en
## 13. Summary

- Backend requests are mostly I/O waiting; every runtime's core question is who holds the request during the wait.
- At the OS level there are two options: blocking I/O (one thread per connection) and non-blocking I/O with epoll/kqueue (one thread watching many connections).
- Node.js: one JS thread, an event loop on libuv, non-blocking I/O; CPU-heavy work blocks everyone, and races still happen at `await`s.
- Java: a JIT with warm-up, thread-per-request limited by thread count; virtual threads (Java 21+) keep sequential code with high concurrency.
- Go: a precompiled binary whose G-M-P scheduler and netpoller run sequential code efficiently on every core.
- Python: the GIL exists because of reference counting; scale with multiple processes or asyncio, and avoid blocking libraries in `async def`.
- Choose a language by team, libraries, load profile and operational constraints, not by hype.
:::
