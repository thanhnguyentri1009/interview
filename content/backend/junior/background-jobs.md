---
title_vi: Background job, cron và hàng đợi tác vụ
title_en: Background jobs, cron and task queues
summary_vi: "Gửi email, xử lý ảnh, xuất báo cáo không nên chạy trong lúc người dùng chờ response. Bài này mổ xẻ hàng đợi tác vụ từ bên trong: job được lưu trong Redis thế nào, worker giành job, giữ lock, báo hoàn thành và retry ra sao, vì sao mọi hàng đợi chỉ đảm bảo at-least-once và job phải idempotent, cách PostgreSQL làm hàng đợi bằng SKIP LOCKED, cron khi chạy nhiều instance, và outbox."
summary_en: "Sending emails, processing images and generating reports shouldn't happen while the user waits for a response. This article takes task queues apart: how jobs are stored in Redis, how workers claim jobs, hold locks, acknowledge and retry, why every queue only guarantees at-least-once so jobs must be idempotent, how PostgreSQL works as a queue with SKIP LOCKED, cron across multiple instances, and the outbox."
tags: background-jobs, queue, bullmq, redis, cron, backend, interview
---

:::vi
## 1. Vấn đề: những việc không nên làm trong request

Người dùng đăng ký tài khoản. Endpoint `POST /register` cần: lưu user, gửi email chào mừng, tạo ảnh đại diện mặc định, đồng bộ sang CRM. Nếu làm tất cả **đồng bộ** trong request:

- **Chậm**: gửi email qua SMTP hoặc API bên ngoài có thể mất vài giây. Người dùng chờ, và request có thể vượt timeout của load balancer.
- **Dễ hỏng**: dịch vụ email lỗi tạm thời thì cả việc đăng ký thất bại, dù user đã được lưu vào database. Client retry thì có thể tạo trùng.
- **Không chịu được tải**: những việc nặng (resize ảnh, xuất file Excel 100 nghìn dòng) chiếm CPU và connection của web server, làm chậm mọi request khác. Với Node.js, việc nặng CPU còn chặn luôn event loop (xem [Runtime backend](#/backend/fresher/backend-runtime)).

Giải pháp: request chỉ làm phần **bắt buộc phải xong ngay** (lưu user), rồi **đẩy các việc còn lại vào hàng đợi** (queue) và trả response. Một tiến trình riêng gọi là **worker** lấy việc từ hàng đợi ra xử lý ở nền. Đây là **background job**. Về bản chất, bạn đang tách "ghi nhận yêu cầu" khỏi "thực hiện yêu cầu", và đặt một vùng đệm bền vững ở giữa.

Những việc điển hình nên chạy nền: gửi email/SMS/push, xử lý ảnh/video, tạo báo cáo/PDF, gọi webhook ra ngoài, đồng bộ dữ liệu với hệ thống khác, dọn dẹp dữ liệu định kỳ.
:::
:::en
## 1. The problem: work that doesn't belong in the request

A user signs up. `POST /register` needs to: save the user, send a welcome email, generate a default avatar, sync to the CRM. If all of it runs **synchronously** in the request:

- **Slow**: sending email via SMTP or an external API can take seconds. The user waits, and the request may exceed the load balancer's timeout.
- **Fragile**: a temporary email-service failure fails the whole signup, even though the user is already saved. If the client retries, duplicates appear.
- **Doesn't handle load**: heavy work (resizing images, exporting a 100,000-row Excel file) eats the web server's CPU and connections, slowing every other request. In Node.js, CPU-heavy work also blocks the event loop (see [Backend runtimes](#/backend/fresher/backend-runtime)).

The fix: the request does only the part that **must finish now** (save the user), **pushes the rest onto a queue**, and responds. A separate process called a **worker** takes work off the queue and processes it in the background. That's a **background job**. In essence you separate "accepting the request" from "carrying it out", with a durable buffer in between.

Typical background work: sending email/SMS/push notifications, image/video processing, generating reports/PDFs, calling outbound webhooks, syncing with other systems, periodic cleanup.
:::

:::vi
## 2. Các khái niệm cốt lõi

- **Job (task)**: một đơn vị công việc kèm dữ liệu, ví dụ `{ type: 'welcome-email', userId: 42 }`.
- **Queue**: nơi lưu job đang chờ, thường dùng Redis (BullMQ ở Node.js, Sidekiq ở Ruby, Celery ở Python có thể dùng Redis hoặc RabbitMQ), hoặc chính database.
- **Producer**: code đẩy job vào queue (thường là web server).
- **Worker (consumer)**: tiến trình lấy job ra và xử lý. Chạy tách biệt với web server, scale độc lập: hàng đợi dài thì thêm worker.
- **Concurrency**: số job một worker xử lý song song. Với Node.js, concurrency 10 nghĩa là 10 job xen kẽ nhau trên một event loop, hợp với job chờ I/O; job nặng CPU thì nên dùng nhiều process.
- **Ack (acknowledge)**: worker báo "job này đã xong" để hàng đợi xóa hoặc chuyển nó sang completed. Toàn bộ độ tin cậy của hàng đợi xoay quanh việc *khi nào* ack được gửi.
- **Retry và backoff**: job thất bại được thử lại sau một khoảng thời gian tăng dần (**exponential backoff**: 2s, 4s, 8s…), để không dồn dập vào một dịch vụ đang lỗi.
- **Dead letter / failed jobs**: job thất bại hết số lần retry được chuyển sang nơi lưu riêng để người xem xét, không bị mất âm thầm.
- **Delayed job**: job chỉ được chạy sau một thời điểm, ví dụ "gửi email nhắc nhở sau 24 giờ nếu chưa kích hoạt".
- **Repeatable / scheduled job**: chạy định kỳ theo lịch kiểu cron.

Sơ đồ dưới là vòng đời của một job trong BullMQ. Các hệ thống khác dùng tên khác nhưng có cùng các trạng thái cơ bản.
:::
:::en
## 2. Core concepts

- **Job (task)**: a unit of work with data, e.g. `{ type: 'welcome-email', userId: 42 }`.
- **Queue**: where waiting jobs are stored, usually Redis (BullMQ in Node.js, Sidekiq in Ruby, Celery in Python with Redis or RabbitMQ), or the database itself.
- **Producer**: code that pushes jobs onto the queue (usually the web server).
- **Worker (consumer)**: a process that takes jobs and runs them. It runs separately from the web server and scales independently: a long queue means more workers.
- **Concurrency**: how many jobs one worker processes at once. In Node.js, concurrency 10 means 10 jobs interleaved on one event loop, fine for I/O-bound jobs; CPU-heavy jobs call for multiple processes.
- **Ack (acknowledge)**: the worker reports "this job is done" so the queue deletes it or moves it to completed. A queue's entire reliability story revolves around *when* the ack is sent.
- **Retry and backoff**: failed jobs are retried after increasing delays (**exponential backoff**: 2s, 4s, 8s…) so you don't hammer a failing service.
- **Dead letter / failed jobs**: jobs that exhaust their retries go to a separate store for a human to inspect, rather than vanishing silently.
- **Delayed job**: a job that runs only after a given time, e.g. "send a reminder in 24 hours if not activated".
- **Repeatable / scheduled job**: runs periodically on a cron-like schedule.

The diagram below is a job's lifecycle in BullMQ. Other systems use different names but share the same basic states.
:::

```mermaid
stateDiagram-v2
    [*] --> waiting: add job
    [*] --> delayed: add with delay
    delayed --> waiting: delay elapsed
    waiting --> active: worker claims job and takes lock
    active --> completed: processor returns, ack
    active --> delayed: throws, attempts left, backoff
    active --> failed: throws, no attempts left
    active --> waiting: lock expired, job stalled
    failed --> waiting: manual retry
    completed --> [*]
```

:::vi
## 3. Bên trong hàng đợi Redis: claim, lock, ack

Để hiểu vì sao hàng đợi hành xử như vậy, hãy xem BullMQ làm gì với Redis. Ở mức đủ để hiểu (tên key và chi tiết có thể khác giữa các phiên bản):

- Dữ liệu mỗi job nằm trong một Redis hash (tên, data, số lần đã thử, lỗi gần nhất).
- **wait** là một list chứa ID các job đang chờ. **active** là list các job đang được xử lý.
- **delayed** là một sorted set với score là thời điểm job được phép chạy; nhờ sắp xếp theo score, lấy "những job đã đến giờ" rất rẻ.
- **completed** và **failed** là các sorted set lưu lịch sử.

Một job đi qua các bước:

1. **Add**: producer chạy một Lua script tạo hash và đẩy ID vào `wait` (hoặc `delayed`). Redis chạy mỗi Lua script **nguyên tử**: không lệnh nào khác chen vào giữa, nên không có trạng thái nửa vời.
2. **Claim**: worker chạy một Lua script chuyển một ID từ `wait` sang `active` **và** tạo một **lock key** cho job đó với thời hạn (TTL, mặc định khoảng 30 giây, cấu hình bằng `lockDuration`). Vì nguyên tử, hai worker không bao giờ cùng lấy được một job.
3. **Gia hạn lock**: trong lúc job chạy, worker định kỳ gia hạn TTL của lock. Lock là cách worker nói "tôi vẫn còn sống và đang làm job này".
4. **Ack thành công**: hàm xử lý return, worker chạy script chuyển job từ `active` sang `completed` và xóa lock.
5. **Thất bại**: hàm xử lý throw. Nếu còn lượt thử, job được chuyển vào `delayed` với score = bây giờ + backoff; nếu hết lượt, vào `failed`.
6. **Stalled**: nếu worker chết (crash, bị kill khi deploy, máy mất điện), nó ngừng gia hạn lock và lock hết hạn. Một cơ chế kiểm tra định kỳ thấy job nằm trong `active` mà không có lock, liền đưa nó **trở lại `wait`** để worker khác làm lại. Sau một số lần stalled (`maxStalledCount`), job bị coi là failed.

Bước 6 là trái tim của độ tin cậy, và cũng là nguồn gốc của chạy trùng: hàng đợi không thể phân biệt "worker chết trước khi gửi email" với "worker chết sau khi gửi email nhưng trước khi ack". Trong cả hai trường hợp, nó chỉ thấy lock hết hạn. Sơ đồ dưới cho thấy cả luồng thành công và luồng worker chết.
:::
:::en
## 3. Inside a Redis queue: claim, lock, ack

To understand why queues behave as they do, look at what BullMQ does with Redis. At the level you need (key names and details can vary between versions):

- Each job's data lives in a Redis hash (name, data, attempts made, last error).
- **wait** is a list of waiting job IDs. **active** is a list of jobs being processed.
- **delayed** is a sorted set scored by the time the job may run; thanks to score ordering, fetching "jobs whose time has come" is cheap.
- **completed** and **failed** are sorted sets holding history.

A job goes through these steps:

1. **Add**: the producer runs a Lua script that creates the hash and pushes the ID onto `wait` (or `delayed`). Redis runs each Lua script **atomically**: nothing else interleaves, so there are no half-done states.
2. **Claim**: a worker runs a Lua script that moves one ID from `wait` to `active` **and** creates a **lock key** for that job with a time-to-live (TTL, about 30 seconds by default, configured via `lockDuration`). Because it's atomic, two workers can never claim the same job.
3. **Lock renewal**: while the job runs, the worker periodically extends the lock's TTL. The lock is the worker saying "I'm still alive and working on this".
4. **Successful ack**: the processor returns; the worker runs a script moving the job from `active` to `completed` and deleting the lock.
5. **Failure**: the processor throws. With attempts left, the job moves into `delayed` with score = now + backoff; with none left, into `failed`.
6. **Stalled**: if the worker dies (crash, killed during deploy, power loss), it stops renewing and the lock expires. A periodic check finds the job in `active` with no lock and moves it **back to `wait`** for another worker. After a number of stalls (`maxStalledCount`), the job is considered failed.

Step 6 is the heart of reliability, and also the source of duplicate runs: the queue can't tell "the worker died before sending the email" from "the worker died after sending the email but before acking". In both cases it only sees an expired lock. The diagram below shows both the success path and the dead-worker path.
:::

```mermaid
sequenceDiagram
    participant API as "API (producer)"
    participant R as "Redis"
    participant W1 as "Worker 1"
    participant W2 as "Worker 2"
    participant M as "Email provider"
    API->>R: add job 42 to wait
    W1->>R: atomically move 42 to active and set lock with TTL
    W1->>M: send welcome email
    M-->>W1: 202 accepted
    Note over W1: process killed before ack
    Note over R: lock on job 42 expires
    R->>R: stalled check moves 42 back to wait
    W2->>R: claim job 42 with new lock
    W2->>M: send welcome email again unless guarded
    W2->>R: ack, move 42 to completed
```

:::vi
## 4. Ví dụ với BullMQ (Node.js + Redis)

Code dưới gồm ba phần: định nghĩa queue (dùng chung), producer trong API, và worker là một process riêng.
:::
:::en
## 4. Example with BullMQ (Node.js + Redis)

The code below has three parts: the queue definition (shared), the producer in the API, and the worker as a separate process.
:::

```ts
// queues.ts: shared by the API and the worker
import { Queue } from 'bullmq'

export const connection = { host: process.env.REDIS_HOST ?? 'localhost', port: 6379 }

export const emailQueue = new Queue('email', {
  connection,
  defaultJobOptions: {
    attempts: 5,                                   // 1 try + up to 4 retries
    backoff: { type: 'exponential', delay: 2000 }, // 2s, 4s, 8s, 16s
    removeOnComplete: 1000, // keep only the latest 1000 completed jobs
    removeOnFail: false,    // keep failures for inspection
  },
})
```

```ts
// api: the producer
app.post('/api/register', async (req, res) => {
  const user = await userService.register(req.body) // the part that must succeed now

  // Pass IDs, not whole objects: the worker reads fresh data when it runs
  await emailQueue.add('welcome', { userId: user.id }, { jobId: `welcome-${user.id}` })

  res.status(201).json(user)
})
```

```ts
// worker.ts: a separate process (node worker.js), scaled independently
import { Worker, UnrecoverableError } from 'bullmq'
import { connection } from './queues'

const worker = new Worker(
  'email',
  async (job) => {
    const user = await db.users.findById(job.data.userId)
    if (!user) throw new UnrecoverableError('user no longer exists') // don't retry

    // Idempotency guard: a retried or stalled job must not send the email twice.
    // The UNIQUE (user_id, kind) constraint makes the claim atomic across workers.
    const claimed = await db.query(
      `INSERT INTO sent_emails (user_id, kind, status) VALUES ($1, 'welcome', 'sending')
       ON CONFLICT (user_id, kind) DO NOTHING RETURNING id`,
      [user.id],
    )
    if (claimed.rowCount === 0) return // already sent (or being sent) by an earlier attempt

    await mailer.send({
      to: user.email, template: 'welcome', vars: { name: user.name },
      idempotencyKey: `welcome-${user.id}`, // if the provider supports it
    })
    await db.query(`UPDATE sent_emails SET status = 'sent' WHERE id = $1`, [claimed.rows[0].id])
  },
  { connection, concurrency: 10 },
)

worker.on('failed', (job, err) => {
  logger.error({ err, jobId: job?.id, attempts: job?.attemptsMade }, 'email job failed')
})

// Graceful shutdown: stop taking new jobs, finish active ones, then exit
process.on('SIGTERM', async () => { await worker.close(); process.exit(0) })
```

:::vi
Những điểm quan trọng trong ví dụ:

- **Truyền ID, không truyền cả object.** Dữ liệu trong job có thể đã cũ khi worker chạy (sau vài phút retry), và object lớn làm phình Redis, vốn lưu mọi thứ trong RAM.
- **`jobId` cố định** (`welcome-42`) giúp BullMQ bỏ qua job trùng nếu một job cùng ID vẫn đang tồn tại trong queue. Lưu ý đây chỉ là lớp chống trùng ở phía *đẩy*; nó không chống được việc *chạy lại* do stalled.
- **Phân biệt lỗi tạm thời và lỗi vĩnh viễn.** Dịch vụ email timeout thì nên retry; user đã bị xóa thì retry bao nhiêu lần cũng vô ích, nên ném `UnrecoverableError` để đi thẳng vào failed.
- **Chốt chặn idempotency bằng ràng buộc unique.** Có một khe hở nhỏ còn lại: nếu worker chết *sau* khi chèn dòng `sending` nhưng *trước* khi gửi email, lần chạy lại sẽ bỏ qua và email không bao giờ được gửi. Đây là đánh đổi có chủ đích: với email chào mừng, "có thể thiếu" tốt hơn "có thể trùng". Với việc không được phép thiếu, ta để job chạy lại và dựa vào idempotency key của nhà cung cấp, hoặc có job đối soát quét các dòng kẹt ở `sending`.

Bảng dưới theo dõi một job khi dịch vụ email lỗi hai lần rồi hồi phục, với cấu hình ở trên (thời gian tính từ lúc job được thêm vào):
:::
:::en
Key points in the example:

- **Pass IDs, not whole objects.** Job data may be stale by the time the worker runs (after minutes of retries), and large objects bloat Redis, which keeps everything in RAM.
- **A fixed `jobId`** (`welcome-42`) lets BullMQ ignore a duplicate if a job with that ID still exists in the queue. Note this only deduplicates on the *enqueue* side; it doesn't prevent *re-running* after a stall.
- **Distinguish transient from permanent errors.** An email-service timeout deserves a retry; a deleted user won't be fixed by any number of retries, so throw `UnrecoverableError` to go straight to failed.
- **An idempotency guard via a unique constraint.** One small gap remains: if the worker dies *after* inserting the `sending` row but *before* sending, the rerun skips and the email is never sent. That's a deliberate trade-off: for a welcome email, "might be missing" beats "might be duplicated". For work that must not be missed, let the job rerun and rely on the provider's idempotency key, or have a reconciliation job sweep rows stuck in `sending`.

The table below tracks one job when the email service fails twice and then recovers, using the configuration above (times measured from when the job was added):
:::

| t | Sự kiện / Event | Trạng thái / State | attemptsMade |
|---|---|---|---|
| 0s | Worker claim, gửi lỗi 503 / Worker claims, send fails 503 | active, rồi / then delayed (run at 2s) | 1 |
| 2s | Đến giờ, về wait, worker claim, lỗi timeout / Due, back to wait, claimed, timeout | active, rồi / then delayed (run at 6s) | 2 |
| 6s | Worker claim, gửi thành công / Claimed, send succeeds | active, rồi / then completed | 3 |
| — | Nếu lỗi cả 5 lần (0s, 2s, 6s, 14s, 30s) / If all 5 attempts fail | failed, chờ người xem / awaiting a human | 5 |

:::vi
## 5. At-least-once và idempotency

Từ mục 3 có thể thấy: hầu hết hệ thống hàng đợi đảm bảo **at-least-once**: mỗi job được xử lý **ít nhất một lần**, có thể nhiều hơn. Lý do nằm ở thời điểm ack:

- Nếu ack **sau** khi làm xong (cách BullMQ, Sidekiq, SQS làm): worker chết giữa chừng thì job được làm lại. Không mất việc, nhưng có thể làm trùng. Đây là **at-least-once**.
- Nếu ack **trước** khi làm (xóa job khỏi queue ngay khi lấy): worker chết giữa chừng thì job mất luôn. Không trùng, nhưng có thể mất. Đây là **at-most-once**.

Không có thời điểm thứ ba nào giải quyết được cả hai, vì "làm việc" (gửi email qua mạng) và "ack" (ghi vào Redis) là hai hệ thống khác nhau, không thể cùng thành công hoặc cùng thất bại trong một bước nguyên tử. Hệ quả: **mọi job phải idempotent**, tức chạy hai lần cho kết quả như chạy một lần. Các cách làm:

- Kiểm tra trạng thái trước khi làm (đã gửi email chưa, đơn đã được đánh dấu `paid` chưa), tốt nhất là "giành quyền" bằng một câu `INSERT ... ON CONFLICT DO NOTHING` hoặc `UPDATE ... WHERE status = 'pending'` rồi xem có dòng nào bị ảnh hưởng không, thay vì `SELECT` rồi mới `INSERT` (hai worker có thể cùng `SELECT` thấy "chưa có").
- Dùng ràng buộc unique trong database (`UNIQUE (user_id, kind)`) để lần ghi thứ hai thất bại.
- Gửi **idempotency key** khi gọi API bên ngoài hỗ trợ nó (các cổng thanh toán thường có).
- Viết thao tác dạng "đặt giá trị" (`SET status = 'shipped'`) thay vì "cộng dồn" (`balance = balance + 100`).

"Exactly-once" thật sự gần như không đạt được qua ranh giới mạng; điều làm được là at-least-once kết hợp xử lý idempotent, cho **hiệu quả như** exactly-once.

**Retry và backoff.** Với exponential backoff, khoảng chờ trước lần thử thứ n là `delay × 2^(n−1)`. Vì sao không retry ngay? Khi một dịch vụ quá tải, hàng nghìn job retry ngay lập tức tạo thêm tải đúng lúc nó yếu nhất, khiến nó không bao giờ hồi phục được. Backoff cho dịch vụ thời gian thở. Thường thêm **jitter** (một khoảng ngẫu nhiên) để các job thất bại cùng lúc không retry đồng loạt cùng lúc. Xem thêm [Resilience](#/backend/senior/resilience).
:::
:::en
## 5. At-least-once and idempotency

Section 3 shows it: most queue systems guarantee **at-least-once**: each job is processed **at least once**, possibly more. The reason is when the ack happens:

- Ack **after** the work is done (what BullMQ, Sidekiq and SQS do): if the worker dies midway, the job is redone. No work is lost, but it may be duplicated. That's **at-least-once**.
- Ack **before** the work (remove the job as soon as it's taken): if the worker dies midway, the job is gone. No duplicates, but work may be lost. That's **at-most-once**.

No third moment solves both, because "doing the work" (sending email over the network) and "acking" (writing to Redis) are two different systems that can't succeed or fail together in one atomic step. The consequence: **every job must be idempotent**, meaning running it twice has the same effect as running it once. Techniques:

- Check state before acting (was the email sent, is the order already `paid`), ideally by "claiming" with an `INSERT ... ON CONFLICT DO NOTHING` or `UPDATE ... WHERE status = 'pending'` and checking whether any row was affected, rather than `SELECT` then `INSERT` (two workers can both `SELECT` and see "not yet").
- Use a database unique constraint (`UNIQUE (user_id, kind)`) so the second write fails.
- Send an **idempotency key** to external APIs that support it (payment gateways usually do).
- Write "set" operations (`SET status = 'shipped'`) instead of "increment" operations (`balance = balance + 100`).

True "exactly-once" is practically unachievable across a network boundary; what you can achieve is at-least-once plus idempotent processing, which is **effectively** exactly-once.

**Retry and backoff.** With exponential backoff, the wait before attempt n is `delay × 2^(n−1)`. Why not retry immediately? When a service is overloaded, thousands of jobs retrying at once add load exactly when it's weakest, so it never recovers. Backoff gives it room to breathe. Usually you add **jitter** (a random component) so jobs that failed together don't all retry together. See also [Resilience](#/backend/senior/resilience).
:::

:::vi
## 6. Dùng PostgreSQL làm hàng đợi: SKIP LOCKED

Với tải vừa phải, có thể dùng chính PostgreSQL làm hàng đợi (các thư viện như pg-boss, Graphile Worker làm theo cách này). Ưu điểm lớn: không thêm hạ tầng, và job được ghi **trong cùng transaction** với dữ liệu nghiệp vụ, nên không bao giờ có chuyện dữ liệu đã lưu mà job bị mất.

Khó khăn là nhiều worker cùng lấy job. Nếu mỗi worker chạy `SELECT ... WHERE status = 'queued' LIMIT 1 FOR UPDATE`, tất cả cùng nhắm vào dòng đầu tiên. Worker 1 khóa được; worker 2 và 3 **đứng chờ** khóa đó, rồi khi worker 1 commit thì dòng không còn `queued` nữa và chúng phải làm lại. Kết quả là các worker xếp hàng nối đuôi nhau thay vì chạy song song.

`FOR UPDATE SKIP LOCKED` giải quyết đúng chỗ này: khi gặp dòng đã bị transaction khác khóa, câu lệnh **bỏ qua** dòng đó và xét dòng tiếp theo thay vì chờ. Theo dõi ba worker cùng chạy câu SQL bên dưới với bảng có job 1, 2, 3, 4 đang `queued`:

| Bước / Step | Worker A | Worker B | Worker C |
|---|---|---|---|
| 1 | khóa job 1 / locks job 1 | job 1 bị khóa, bỏ qua, khóa job 2 / job 1 locked, skip, locks job 2 | bỏ qua 1, 2, khóa job 3 / skips 1, 2, locks job 3 |
| 2 | đặt `running`, commit / set `running`, commit | đặt `running`, commit | đặt `running`, commit |
| 3 | xử lý job 1 / processes job 1 | xử lý job 2 | xử lý job 3 |

Không ai chờ ai, không job nào bị lấy hai lần. Để xử lý worker chết, bảng cần thêm cột như `locked_until`: worker đặt nó thành "bây giờ + 5 phút" khi lấy job, và job `running` mà `locked_until` đã qua thì được coi là stalled và lấy lại. Đây chính là cơ chế lock có TTL của mục 3, chỉ là cài bằng SQL.
:::
:::en
## 6. PostgreSQL as a queue: SKIP LOCKED

At moderate load, PostgreSQL itself can serve as the queue (libraries like pg-boss and Graphile Worker do this). The big advantages: no extra infrastructure, and jobs are written **in the same transaction** as business data, so data can never be saved while its job is lost.

The difficulty is many workers fetching jobs at once. If each worker runs `SELECT ... WHERE status = 'queued' LIMIT 1 FOR UPDATE`, they all target the first row. Worker 1 gets the lock; workers 2 and 3 **wait** on it, and when worker 1 commits the row is no longer `queued` so they must start over. Workers end up queueing behind each other instead of running in parallel.

`FOR UPDATE SKIP LOCKED` fixes exactly this: when it meets a row locked by another transaction, the statement **skips** it and considers the next row instead of waiting. Follow three workers running the SQL below against a table with jobs 1, 2, 3, 4 `queued`:

| Bước / Step | Worker A | Worker B | Worker C |
|---|---|---|---|
| 1 | khóa job 1 / locks job 1 | job 1 bị khóa, bỏ qua, khóa job 2 / job 1 locked, skip, locks job 2 | bỏ qua 1, 2, khóa job 3 / skips 1, 2, locks job 3 |
| 2 | đặt `running`, commit / set `running`, commit | đặt `running`, commit | đặt `running`, commit |
| 3 | xử lý job 1 / processes job 1 | xử lý job 2 | xử lý job 3 |

Nobody waits on anybody, and no job is taken twice. To handle dead workers, the table needs a column like `locked_until`: the worker sets it to "now + 5 minutes" when claiming, and a `running` job whose `locked_until` has passed is considered stalled and reclaimed. It's the same TTL lock as section 3, just implemented in SQL.
:::

```sql
-- A minimal PostgreSQL-backed queue: each worker claims one job without blocking others
WITH next AS (
  SELECT id FROM jobs
  WHERE (status = 'queued' AND run_at <= now())
     OR (status = 'running' AND locked_until < now())   -- reclaim stalled jobs
  ORDER BY run_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
UPDATE jobs
SET status = 'running', locked_until = now() + interval '5 minutes', attempts = attempts + 1
FROM next WHERE jobs.id = next.id
RETURNING jobs.*;

-- On success: UPDATE jobs SET status = 'done' WHERE id = $1
-- On failure: UPDATE jobs SET status = 'queued', run_at = now() + backoff WHERE id = $1
```

:::vi
## 7. Cron job và vấn đề nhiều instance

**Cron** là cách chạy tác vụ theo lịch, với cú pháp 5 trường: phút, giờ, ngày trong tháng, tháng, thứ trong tuần. Ví dụ `0 2 * * *` là 2 giờ sáng mỗi ngày, `*/15 * * * *` là mỗi 15 phút, `0 9 * * 1` là 9 giờ sáng thứ Hai.

**Cái bẫy kinh điển**: dùng thư viện như `node-cron` bên trong web server. Thư viện này chỉ là một bộ hẹn giờ trong RAM của process; nó không biết có process nào khác. Lúc chạy 1 instance thì ổn. Khi scale lên 4 instance, có 4 bộ hẹn giờ độc lập, và job "gửi báo cáo hằng ngày" chạy **4 lần**, khách hàng nhận 4 email. Các cách giải quyết:

- **Dùng scheduler của hàng đợi**: BullMQ có repeatable job (`upsertJobScheduler` ở các bản mới, `repeat` ở bản cũ). Lịch được lưu trong Redis, và mỗi lần đến giờ chỉ có đúng một job được tạo với ID xác định từ lịch và thời điểm, nên dù nhiều instance đăng ký, Redis chỉ chấp nhận một.
- **Dùng scheduler của hạ tầng**: Kubernetes `CronJob`, cron của hệ điều hành trên một máy duy nhất, hoặc dịch vụ cloud (EventBridge Scheduler, Cloud Scheduler). Chỉ có một nơi kích hoạt.
- **Distributed lock**: mỗi instance cố giành một khóa (Redis `SET key value NX PX ...` hoặc PostgreSQL advisory lock); chỉ instance giành được mới chạy. Khóa phải có thời hạn để instance chết không giữ khóa mãi.

Lưu ý thêm với cron: múi giờ của server (thường là UTC, nên "2 giờ sáng" UTC là 9 giờ sáng ở Việt Nam), lần chạy trước chưa xong mà lần sau đã tới (chồng chéo, cần lock hoặc kiểm tra), và lần chạy bị bỏ lỡ khi server đang tắt (cron thuần không chạy bù). Job định kỳ cũng phải idempotent và nên xử lý theo lô nhỏ thay vì một transaction khổng lồ khóa bảng hàng phút.
:::
:::en
## 7. Cron jobs and the multiple-instance problem

**Cron** runs tasks on a schedule using 5 fields: minute, hour, day of month, month, day of week. For example `0 2 * * *` is 2am daily, `*/15 * * * *` is every 15 minutes, `0 9 * * 1` is 9am on Mondays.

**The classic trap**: using a library like `node-cron` inside the web server. It's just a timer in the process's RAM; it knows nothing about other processes. With 1 instance it's fine. Scale to 4 instances and there are 4 independent timers, so the "daily report" job runs **4 times** and customers get 4 emails. Solutions:

- **Use the queue's scheduler**: BullMQ has repeatable jobs (`upsertJobScheduler` in recent versions, `repeat` in older ones). The schedule lives in Redis, and each tick creates exactly one job with an ID derived from the schedule and time, so even if many instances register it, Redis accepts only one.
- **Use the infrastructure's scheduler**: a Kubernetes `CronJob`, OS cron on a single machine, or a cloud service (EventBridge Scheduler, Cloud Scheduler). Only one place triggers it.
- **Distributed lock**: each instance tries to grab a lock (Redis `SET key value NX PX ...` or a PostgreSQL advisory lock); only the winner runs. The lock must expire so a dead instance doesn't hold it forever.

More cron caveats: the server's time zone (usually UTC, so 2am UTC is 9am in Vietnam), a run that hasn't finished when the next one starts (overlap, needs a lock or check), and runs missed while the server was down (plain cron doesn't catch up). Periodic jobs must also be idempotent, and should work in small batches rather than one huge transaction that locks tables for minutes.
:::

:::vi
## 8. Commit rồi mới đẩy job: transactional outbox

Thứ tự giữa "ghi database" và "đẩy job" có ba khả năng, và hai trong số đó sai:

1. **Đẩy job trước khi transaction commit**: worker có thể chạy nhanh hơn commit, tìm user 42 và không thấy. Hoặc transaction rollback mà job vẫn chạy, gửi email chào mừng cho một tài khoản không tồn tại.
2. **Commit xong rồi đẩy job**: đúng thứ tự, nhưng nếu process chết hoặc Redis lỗi đúng giữa hai bước, job bị mất vĩnh viễn và không ai biết.
3. **Transactional outbox**: ghi job vào một bảng `outbox` **trong cùng transaction** với dữ liệu. Database bảo đảm hai thứ cùng được lưu hoặc cùng không. Một tiến trình riêng (relay) đọc các dòng chưa gửi trong `outbox`, đẩy vào queue, rồi đánh dấu đã gửi.

Ở cách 3, relay có thể đẩy xong rồi chết trước khi đánh dấu, nên job có thể bị đẩy hai lần, một lần nữa at-least-once, và consumer vẫn phải idempotent. Nếu dùng PostgreSQL làm hàng đợi như mục 6 thì bảng `jobs` chính là outbox, không cần relay. Xem chi tiết trong [Giao dịch phân tán](#/backend/senior/distributed-transactions). Sơ đồ dưới so sánh ba cách.
:::
:::en
## 8. Commit, then enqueue: the transactional outbox

The order of "write the database" and "enqueue the job" has three options, two of them wrong:

1. **Enqueue before the transaction commits**: the worker may outrun the commit, look up user 42 and find nothing. Or the transaction rolls back and the job still runs, welcoming an account that doesn't exist.
2. **Commit, then enqueue**: right order, but if the process dies or Redis fails exactly between the two steps, the job is lost forever and nobody knows.
3. **Transactional outbox**: write the job to an `outbox` table **in the same transaction** as the data. The database guarantees both are saved or neither is. A separate process (the relay) reads unsent rows from `outbox`, pushes them to the queue, and marks them sent.

In option 3 the relay may push and then die before marking, so a job can be pushed twice: at-least-once again, and consumers still need idempotency. If you use PostgreSQL as the queue as in section 6, the `jobs` table is the outbox and no relay is needed. Details in [Distributed transactions](#/backend/senior/distributed-transactions). The diagram below compares the three options.
:::

```mermaid
flowchart TD
    S["Signup handler"] --> Q{"When is the job enqueued?"}
    Q -- "before commit" --> A1["Worker may run before data is visible"]
    A1 --> A2["Rollback leaves an orphan job"]
    Q -- "after commit" --> B1["Crash between commit and enqueue"]
    B1 --> B2["Job silently lost"]
    Q -- "outbox row in same transaction" --> C1["Data and job saved atomically"]
    C1 --> C2["Relay reads outbox and pushes to queue"]
    C2 --> C3["Possible duplicate push, consumer is idempotent"]
```

:::vi
## 9. Thực tế và lựa chọn công cụ

- **Task queue khác message queue**: task queue (BullMQ, Sidekiq, Celery) tập trung vào "thực thi một việc" với retry, delay, lịch. Message broker như RabbitMQ, Kafka tập trung vào truyền sự kiện giữa các service, nhiều consumer cùng nghe một sự kiện. Xem [Message queue](#/backend/middle/message-queue).
- **Chọn Redis hay database**: Redis nhanh và có sẵn nhiều tính năng (delay, lịch, giới hạn tốc độ), nhưng lưu trong RAM và cần cấu hình persistence (AOF) nếu không muốn mất job khi Redis khởi động lại. Database đơn giản hơn về vận hành và nhất quán với dữ liệu, nhưng thêm tải ghi lên database chính.
- **Giám sát**: theo dõi độ dài hàng đợi, số job failed, thời gian từ lúc thêm đến lúc bắt đầu chạy. Hàng đợi tăng mãi nghĩa là worker không theo kịp. BullMQ có các dashboard như Bull Board. Log của job nên mang `jobId` và correlation ID của request gốc (xem [Logging](#/backend/junior/logging)).
- **Báo tiến độ cho người dùng**: với việc dài (xuất báo cáo), trả `202 Accepted` kèm `jobId`, client hỏi trạng thái định kỳ hoặc nhận thông báo khi xong.
- **Graceful shutdown**: khi deploy, orchestrator gửi `SIGTERM` rồi chờ một khoảng (Kubernetes mặc định 30 giây) trước khi kill. Worker phải ngừng nhận job mới và hoàn thành job đang chạy trong khoảng đó; job dài hơn thì nên chia nhỏ hoặc lưu checkpoint.
:::
:::en
## 9. In practice and choosing tools

- **Task queues vs message queues**: task queues (BullMQ, Sidekiq, Celery) focus on "execute a piece of work" with retries, delays and schedules. Message brokers like RabbitMQ and Kafka focus on carrying events between services, with many consumers listening to one event. See [Message queues](#/backend/middle/message-queue).
- **Redis or the database**: Redis is fast and has many built-in features (delays, schedules, rate limiting), but lives in RAM and needs persistence configured (AOF) if you don't want to lose jobs when Redis restarts. The database is simpler to operate and consistent with your data, but adds write load to the main database.
- **Monitoring**: track queue length, failed job count, and time from enqueue to start. A queue that keeps growing means workers can't keep up. BullMQ has dashboards such as Bull Board. Job logs should carry the `jobId` and the original request's correlation ID (see [Logging](#/backend/junior/logging)).
- **Reporting progress to users**: for long work (exporting a report), return `202 Accepted` with a `jobId`; the client polls the status or gets notified when done.
- **Graceful shutdown**: on deploy, the orchestrator sends `SIGTERM` and waits a while (30 seconds by default in Kubernetes) before killing. The worker must stop taking new jobs and finish active ones in that window; longer jobs should be split up or checkpointed.
:::

:::vi
## 10. Lỗi hay gặp

- Chạy cron bên trong web server có nhiều instance, khiến job chạy trùng.
- Job không idempotent: retry hoặc stalled làm gửi trùng email, trừ tiền hai lần.
- Chống trùng bằng `SELECT` rồi `INSERT` thay vì ràng buộc unique, để hai worker cùng lọt qua.
- Retry vô hạn hoặc không có backoff, tấn công chính dịch vụ đang lỗi.
- Retry cả những lỗi vĩnh viễn (dữ liệu không hợp lệ), làm đầy hàng đợi.
- Nhét object lớn vào dữ liệu job thay vì ID.
- Đẩy job trước khi transaction commit.
- Job chạy lâu hơn thời hạn lock mà không gia hạn (ví dụ chặn event loop bằng việc nặng CPU, nên worker không kịp gia hạn), khiến job bị coi là stalled và chạy song song hai bản.
- Không xử lý `SIGTERM`, nên deploy làm job bị cắt ngang giữa chừng.
- Không theo dõi failed job; lỗi tích tụ mà không ai biết.
:::
:::en
## 10. Common mistakes

- Running cron inside a multi-instance web server, so jobs run multiple times.
- Non-idempotent jobs: retries or stalls send duplicate emails or charge twice.
- Deduplicating with `SELECT` then `INSERT` instead of a unique constraint, letting two workers slip through.
- Infinite retries or no backoff, hammering the failing service.
- Retrying permanent errors (invalid data), filling the queue.
- Stuffing large objects into job data instead of IDs.
- Enqueueing before the transaction commits.
- A job running longer than its lock without renewal (e.g. CPU-heavy work blocking the event loop so the worker can't renew), so it's declared stalled and two copies run in parallel.
- Ignoring `SIGTERM`, so deploys cut jobs off midway.
- Not monitoring failed jobs; errors pile up unnoticed.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Khi nào nên đưa một việc vào background job? / When should work go into a background job?</summary>

:::vi
Khi việc đó không cần hoàn thành trước khi trả response cho người dùng, và thuộc một trong các loại: chậm (gửi email, gọi API bên ngoài), nặng (xử lý ảnh, xuất báo cáo), dễ lỗi tạm thời cần retry (webhook, đồng bộ với đối tác), hoặc chạy theo lịch. Lợi ích là response nhanh, lỗi của dịch vụ phụ không làm hỏng luồng chính, và có thể scale worker riêng. Những việc mà kết quả cần trả ngay, như kiểm tra số dư trước khi đặt lệnh, thì vẫn phải làm đồng bộ. Đổi lại, hệ thống phức tạp hơn: thêm hạ tầng, phải giám sát hàng đợi và chấp nhận việc được làm "sau một chút".
:::
:::en
When it doesn't need to finish before responding to the user, and it's one of: slow (sending email, calling external APIs), heavy (image processing, reports), prone to transient failures that need retries (webhooks, partner syncs), or scheduled. The benefits are fast responses, secondary-service failures not breaking the main flow, and independently scalable workers. Work whose result is needed immediately, like checking a balance before placing an order, must stay synchronous. The cost is more complexity: extra infrastructure, monitoring the queue, and accepting that work happens "a bit later".
:::

</details>

<details>
<summary>Q2. Job gửi email bị chạy hai lần. Vì sao có thể xảy ra và xử lý thế nào? / An email job ran twice. How can that happen and how do you handle it?</summary>

:::vi
Hàng đợi thường đảm bảo at-least-once vì worker chỉ ack sau khi làm xong. Worker giữ một lock có thời hạn trên job; nếu nó gửi email xong nhưng crash hoặc bị kill khi deploy trước khi ack, lock hết hạn, job bị coi là stalled và được giao lại cho worker khác. Hàng đợi không thể biết email đã được gửi hay chưa. Ngoài ra code có thể đẩy job hai lần do client retry request, hoặc job chạy lâu quá thời hạn lock. Cách xử lý là làm job idempotent: trước khi gửi, giành quyền bằng `INSERT ... ON CONFLICT DO NOTHING` vào bảng `sent_emails` có ràng buộc unique `(user_id, kind)`, chỉ gửi nếu chèn được; gửi kèm idempotency key nếu nhà cung cấp hỗ trợ; đặt `jobId` cố định để queue bỏ qua job trùng khi đẩy. Xử lý `SIGTERM` để worker hoàn thành job đang chạy trước khi tắt cũng giảm khả năng bị cắt ngang.
:::
:::en
Queues usually guarantee at-least-once because workers ack only after finishing. The worker holds an expiring lock on the job; if it sends the email but crashes or is killed during a deploy before acking, the lock expires, the job is declared stalled, and another worker gets it. The queue can't know whether the email went out. Code can also enqueue twice when a client retries, or a job can run past its lock duration. The fix is making the job idempotent: before sending, claim it with `INSERT ... ON CONFLICT DO NOTHING` into a `sent_emails` table with a unique `(user_id, kind)` constraint and send only if the insert succeeded; pass an idempotency key if the provider supports it; use a fixed `jobId` so the queue ignores duplicate enqueues. Handling `SIGTERM` so the worker finishes active jobs before exiting also reduces interruptions.
:::

</details>

<details>
<summary>Q3. Ứng dụng có cron gửi báo cáo lúc 8 giờ sáng. Sau khi scale lên 3 instance, khách nhận 3 email. Sửa thế nào? / A cron sends a report at 8am. After scaling to 3 instances, customers get 3 emails. How do you fix it?</summary>

:::vi
Nguyên nhân là mỗi instance đều chạy một bộ hẹn giờ trong process của mình, và chúng không biết nhau. Có mấy cách: chuyển lịch ra ngoài app, ví dụ Kubernetes CronJob hoặc dịch vụ scheduler của cloud, để chỉ một nơi kích hoạt; dùng repeatable job của hàng đợi như BullMQ, lịch lưu trong Redis và mỗi lần đến giờ chỉ sinh một job với ID xác định, nên dù nhiều instance đăng ký vẫn chỉ có một; hoặc dùng distributed lock bằng Redis `SET NX` có thời hạn hay PostgreSQL advisory lock để chỉ instance giành được khóa mới chạy. Dù chọn cách nào, job vẫn nên idempotent, ví dụ ghi lại "đã gửi báo cáo ngày X cho khách Y" với ràng buộc unique, để phòng trường hợp chạy lại. Em cũng kiểm tra múi giờ, vì server thường chạy UTC.
:::
:::en
Each instance runs its own in-process timer, and they don't know about each other. Options: move the schedule out of the app, e.g. a Kubernetes CronJob or a cloud scheduler, so only one place triggers it; use the queue's repeatable jobs like BullMQ, where the schedule lives in Redis and each tick creates one job with a deterministic ID, so many registrations still yield one job; or use a distributed lock with an expiring Redis `SET NX` or a PostgreSQL advisory lock so only the lock holder runs. Whichever I choose, the job should still be idempotent, e.g. recording "sent day X's report to customer Y" under a unique constraint, in case of reruns. I'd also check the time zone, since servers usually run in UTC.
:::

</details>

<details>
<summary>Q4. Vì sao retry cần exponential backoff? / Why do retries need exponential backoff?</summary>

:::vi
Khi một dịch vụ bên ngoài lỗi hoặc quá tải, retry ngay lập tức và liên tục chỉ làm nó quá tải thêm, và hàng nghìn job cùng retry một lúc tạo thành một đợt tấn công nhỏ đúng lúc dịch vụ yếu nhất. Exponential backoff tăng gấp đôi khoảng chờ sau mỗi lần thất bại (2s, 4s, 8s…), cho dịch vụ thời gian hồi phục, đồng thời vẫn thử lại nhanh với lỗi thoáng qua. Thường thêm jitter, tức một khoảng ngẫu nhiên, để các job thất bại cùng lúc không retry đồng loạt. Cần đặt giới hạn số lần thử, sau đó chuyển job vào danh sách failed để xem xét, và không retry những lỗi vĩnh viễn như dữ liệu sai.
:::
:::en
When an external service fails or is overloaded, immediate and constant retries only overload it further, and thousands of jobs retrying together form a small attack right when the service is weakest. Exponential backoff doubles the wait after each failure (2s, 4s, 8s…), giving the service time to recover while still retrying quickly for brief blips. Add jitter, a random component, so jobs that failed together don't retry in lockstep. Cap the number of attempts, then move the job to the failed list for inspection, and don't retry permanent errors like invalid data.
:::

</details>

<details>
<summary>Q5. Có nên đẩy job vào queue bên trong transaction database không? / Should you enqueue a job inside a database transaction?</summary>

:::vi
Đẩy job bên trong transaction trước khi commit là nguy hiểm: worker có thể chạy trước khi commit nên không thấy dữ liệu, hoặc transaction bị rollback mà job vẫn chạy. Đẩy sau khi commit thì an toàn hơn, nhưng nếu process chết hoặc Redis lỗi ngay sau commit thì job bị mất. Với việc quan trọng, em dùng transactional outbox: ghi job vào bảng `outbox` trong cùng transaction với dữ liệu, một tiến trình riêng đọc bảng đó đẩy vào queue rồi đánh dấu đã gửi. Như vậy dữ liệu và job luôn nhất quán, đổi lại job có thể bị đẩy hai lần nên consumer vẫn phải idempotent. Nếu hàng đợi nằm ngay trong PostgreSQL thì bảng job chính là outbox.
:::
:::en
Enqueueing inside the transaction before commit is dangerous: the worker may run before the commit and not see the data, or the transaction may roll back while the job still runs. Enqueueing after commit is safer, but if the process dies or Redis fails right after the commit, the job is lost. For important work I use a transactional outbox: write the job to an `outbox` table in the same transaction as the data, and a separate process reads it, pushes to the queue and marks it sent. Data and jobs stay consistent, at the cost of possible duplicate pushes, so consumers must still be idempotent. If the queue lives in PostgreSQL, the job table itself is the outbox.
:::

</details>

<details>
<summary>Q6. FOR UPDATE SKIP LOCKED giúp gì khi dùng PostgreSQL làm hàng đợi? / How does FOR UPDATE SKIP LOCKED help when using PostgreSQL as a queue?</summary>

:::vi
Khi nhiều worker cùng lấy job bằng `SELECT ... LIMIT 1 FOR UPDATE`, tất cả nhắm vào cùng dòng đầu tiên; một worker khóa được, các worker khác phải đứng chờ khóa đó, rồi phát hiện dòng đã bị lấy và làm lại, nên chúng chạy nối tiếp thay vì song song. `SKIP LOCKED` cho phép câu lệnh bỏ qua những dòng đang bị transaction khác khóa và lấy dòng kế tiếp chưa bị khóa. Kết quả là mỗi worker lấy một job khác nhau ngay lập tức, không ai chờ ai, và không job nào bị lấy hai lần. Để xử lý worker chết, em thêm cột `locked_until` và cho phép lấy lại job `running` đã quá hạn, tương tự lock có TTL của Redis.
:::
:::en
When several workers fetch jobs with `SELECT ... LIMIT 1 FOR UPDATE`, they all target the same first row; one gets the lock, the others wait on it, then find the row taken and start over, so they run serially instead of in parallel. `SKIP LOCKED` lets the statement skip rows locked by other transactions and take the next unlocked one. Each worker immediately gets a different job, nobody waits, and no job is taken twice. To handle dead workers I add a `locked_until` column and allow reclaiming `running` jobs past their deadline, like Redis's TTL lock.
:::

</details>

:::vi
## 12. Tóm tắt

- Việc chậm, nặng, dễ lỗi tạm thời hoặc chạy theo lịch nên chạy nền qua hàng đợi và worker; request chỉ làm phần bắt buộc, đẩy job (chứa ID) rồi trả response.
- Worker giành job nguyên tử, giữ lock có TTL, ack sau khi xong; lock hết hạn thì job bị coi là stalled và được giao lại.
- Vì ack sau khi làm, hàng đợi chỉ đảm bảo at-least-once: mọi job phải idempotent, tốt nhất bằng ràng buộc unique.
- Retry với exponential backoff và jitter, giới hạn số lần, tách lỗi vĩnh viễn, giữ lại job failed để xem xét.
- PostgreSQL làm hàng đợi được nhờ `FOR UPDATE SKIP LOCKED`, với lợi thế job nằm cùng transaction với dữ liệu.
- Cron trong app nhiều instance sẽ chạy trùng: dùng scheduler của queue, của hạ tầng, hoặc distributed lock.
- Đẩy job sau khi commit; dùng outbox khi không được phép mất job.
:::
:::en
## 12. Summary

- Slow, heavy, failure-prone or scheduled work belongs in the background via a queue and workers; the request does only the essential part, enqueues a job (with IDs) and responds.
- Workers claim jobs atomically, hold a TTL lock and ack after finishing; an expired lock means the job is stalled and handed out again.
- Because the ack comes after the work, queues only guarantee at-least-once: every job must be idempotent, ideally via a unique constraint.
- Retry with exponential backoff and jitter, cap attempts, separate permanent errors, keep failed jobs for inspection.
- PostgreSQL can be a queue thanks to `FOR UPDATE SKIP LOCKED`, with jobs sharing a transaction with the data.
- Cron inside a multi-instance app runs multiple times: use the queue's scheduler, the infrastructure's, or a distributed lock.
- Enqueue after commit; use an outbox when jobs must never be lost.
:::
