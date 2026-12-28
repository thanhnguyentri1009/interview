---
title_vi: "Giao dịch phân tán: saga, outbox"
title_en: "Distributed transactions: saga, outbox"
summary_vi: Khi một nghiệp vụ trải qua nhiều service và nhiều database, không còn BEGIN/COMMIT nào bao trùm tất cả. Bài này mổ xẻ từng bước của 2PC và vì sao nó bị kẹt, cơ chế transactional outbox và relay (polling, CDC) cùng các khe hở của nó, saga orchestration và choreography với dòng thời gian compensation, trạng thái "không biết kết quả", và cách giữ saga không bị kẹt.
summary_en: When one business operation spans several services and databases, no single BEGIN/COMMIT covers it all. This takes apart 2PC step by step and why it blocks, how the transactional outbox and its relay (polling, CDC) work and where they leak, saga orchestration and choreography with compensation timelines, the "unknown outcome" state, and how to keep sagas from getting stuck.
tags: distributed-systems, saga, outbox, microservices, kafka, interview
---

:::vi
## 1. Vấn đề: transaction không vượt qua ranh giới service

Trong một database, đặt hàng rất đơn giản: `BEGIN`, trừ tồn kho, tạo đơn, ghi thanh toán, `COMMIT`. Lỗi ở bất kỳ bước nào thì `ROLLBACK`, mọi thứ như chưa xảy ra (xem [Transaction và ACID](#/backend/junior/transactions-acid)). Database làm được điều này vì nó **sở hữu toàn bộ trạng thái**: một WAL duy nhất, một lock manager duy nhất, và một quyết định commit duy nhất được ghi xuống đĩa. Commit chỉ là một bản ghi nhỏ trong log: có nó thì mọi thay đổi có hiệu lực, không có thì tất cả bị bỏ.

Khi tách thành Order service, Inventory service và Payment service, mỗi service có database riêng. Không còn một log chung, không còn một điểm quyết định chung. Các tình huống xấu xảy ra thật sự trong production:

- Đã trừ tồn kho, gọi Payment thì timeout. Tiền đã bị trừ chưa? Không biết.
- Tạo đơn thành công, publish event `OrderCreated` thì broker sập. Inventory không bao giờ biết có đơn.
- Process bị kill (deploy, OOM) sau bước 2 của 4 bước. Không ai nhớ phải làm tiếp hay hoàn tác.

Có hai bài toán khác nhau, cần tách bạch ngay từ đầu vì lời giải khác nhau:

1. **Ghi database và gửi message một cách nguyên tử** trong một service. Đây là bài toán **dual write**, giải bằng **transactional outbox**.
2. **Điều phối nghiệp vụ nhiều bước qua nhiều service**, có khả năng hoàn tác. Đây là bài toán **long-running transaction**, giải bằng **saga**.

Saga được xây trên outbox: mỗi bước của saga là một transaction cục bộ vừa đổi dữ liệu vừa phát ra message cho bước sau. Nếu bước đó không phát message một cách đáng tin cậy, saga sẽ kẹt. Vì vậy bài này đi theo thứ tự: 2PC (cách "cổ điển" và lý do bỏ qua), outbox, rồi saga.
:::
:::en
## 1. The problem: transactions don't cross service boundaries

In one database, placing an order is simple: `BEGIN`, decrement stock, create the order, record the payment, `COMMIT`. Any failure means `ROLLBACK` and nothing happened (see [Transactions and ACID](#/backend/junior/transactions-acid)). The database can do this because it **owns all the state**: one WAL, one lock manager and one commit decision written to disk. A commit is just a small record in the log: if it's there, every change takes effect; if not, all of them are discarded.

Split into Order, Inventory and Payment services, each with its own database, and there's no shared log and no single decision point anymore. These bad cases really happen in production:

- Stock is reserved, then the call to Payment times out. Was the card charged? Unknown.
- The order is created, then publishing `OrderCreated` fails because the broker is down. Inventory never hears about it.
- The process gets killed (a deploy, an OOM) after step 2 of 4. Nobody remembers whether to continue or undo.

There are two distinct problems, worth separating from the start because their solutions differ:

1. **Writing to the database and sending a message atomically** within one service. This is the **dual write** problem, solved by the **transactional outbox**.
2. **Coordinating a multi-step business process across services**, with the ability to undo. This is the **long-running transaction** problem, solved by a **saga**.

Sagas are built on outboxes: each saga step is a local transaction that both changes data and emits the message for the next step. If that step can't emit its message reliably, the saga gets stuck. So this article goes in order: 2PC (the "classic" approach and why it's skipped), the outbox, then sagas.
:::

:::vi
## 2. Two-phase commit hoạt động thế nào, và vì sao nó bị kẹt

**2PC** có một **coordinator** và nhiều **participant** (mỗi database là một participant). Từng bước:

1. Coordinator ghi vào log của mình "bắt đầu transaction X với các bên A, B, C".
2. **Pha 1 (prepare):** coordinator gửi `PREPARE` tới từng participant. Mỗi participant thực hiện hết công việc, giữ nguyên mọi lock, ghi xuống đĩa một bản ghi "prepared" (để sống sót qua crash), rồi trả lời `YES`. Từ lúc trả lời `YES`, participant **mất quyền tự quyết**: nó hứa sẽ commit nếu được bảo commit, và không được tự abort.
3. Nếu một bên trả lời `NO` hoặc không trả lời, coordinator quyết định abort.
4. Coordinator ghi quyết định (commit hoặc abort) xuống log của chính nó. Đây là **commit point** của cả hệ thống.
5. **Pha 2:** coordinator gửi `COMMIT`/`ABORT` tới từng participant. Mỗi bên thực hiện, nhả lock, trả lời `ACK`. Coordinator retry cho tới khi nhận đủ ACK.

Chuẩn XA hiện thực giao thức này. PostgreSQL có `PREPARE TRANSACTION` / `COMMIT PREPARED` (mặc định bị tắt bằng `max_prepared_transactions = 0`).

**Chỗ kẹt nằm giữa bước 2 và bước 5.** Nếu coordinator chết ngay sau khi nhận đủ `YES`, các participant ở trạng thái **in-doubt**: chúng không biết coordinator đã quyết commit hay abort, và chúng đã hứa không tự abort. Chúng phải giữ lock cho tới khi coordinator sống lại và đọc log. Trong lúc đó, mọi transaction khác đụng vào các dòng đó đều bị chặn. Đó là lý do 2PC được gọi là giao thức **blocking**.

Vì sao hiếm thấy giữa các microservice:
- **Blocking**: như trên, một coordinator chết có thể khóa dữ liệu ở nhiều service.
- **Độ trễ**: lock được giữ qua ít nhất hai vòng mạng; transaction chậm bằng bên chậm nhất.
- **Độ sẵn sàng**: mọi bên phải sống cùng lúc. Nếu ba service mỗi cái sẵn sàng 99,9%, xác suất cả ba cùng sẵn sàng là tích ba số, thấp hơn từng cái.
- **Hỗ trợ**: Kafka (Kafka có transaction riêng nhưng không tham gia XA), nhiều NoSQL và hầu hết API bên thứ ba như cổng thanh toán không hỗ trợ prepare.
- **Coupling**: mọi service phải dùng chung một transaction manager, trái với nguyên tắc mỗi service tự chủ.

2PC vẫn có chỗ dùng: bên trong một database phân tán (hệ thống tự lo coordinator, thường kết hợp đồng thuận như Raft để coordinator không là điểm chết đơn lẻ). Còn giữa các service do các team khác nhau sở hữu, lựa chọn thực tế là chấp nhận **eventual consistency** và thiết kế để hoàn tác.
:::
:::en
## 2. How two-phase commit works, and why it blocks

**2PC** has one **coordinator** and several **participants** (each database is a participant). Step by step:

1. The coordinator writes to its own log "starting transaction X with participants A, B, C".
2. **Phase 1 (prepare):** the coordinator sends `PREPARE` to each participant. Each one does all its work, keeps every lock, writes a "prepared" record to disk (so it survives a crash), and answers `YES`. From the moment it answers `YES`, the participant **gives up its autonomy**: it promises to commit if told to, and may not abort on its own.
3. If any participant answers `NO` or doesn't answer, the coordinator decides to abort.
4. The coordinator writes the decision (commit or abort) to its own log. That is the **commit point** for the whole system.
5. **Phase 2:** the coordinator sends `COMMIT`/`ABORT` to each participant. Each applies it, releases its locks and replies `ACK`. The coordinator retries until every ACK arrives.

The XA standard implements this protocol. PostgreSQL has `PREPARE TRANSACTION` / `COMMIT PREPARED` (disabled by default via `max_prepared_transactions = 0`).

**The blocking window lies between steps 2 and 5.** If the coordinator dies right after collecting all the `YES` votes, the participants are **in doubt**: they don't know whether the coordinator decided commit or abort, and they've promised not to abort on their own. They must hold their locks until the coordinator comes back and reads its log. Meanwhile every other transaction touching those rows is blocked. That's why 2PC is called a **blocking** protocol.

Why it's rare between microservices:
- **Blocking**: as above, one dead coordinator can lock data in several services.
- **Latency**: locks are held across at least two network round trips; the transaction is as slow as the slowest participant.
- **Availability**: every participant must be up at once. If three services are each 99.9% available, the chance all three are up is the product of the three, lower than any one.
- **Support**: Kafka (it has its own transactions but doesn't take part in XA), many NoSQL stores and most third-party APIs such as payment gateways can't prepare.
- **Coupling**: every service must share one transaction manager, which contradicts service autonomy.

2PC still has its place: inside a distributed database (the system runs the coordinator itself, often combined with a consensus protocol such as Raft so the coordinator isn't a single point of failure). But between services owned by different teams, the practical choice is to accept **eventual consistency** and design for undo.
:::

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant A as "Order DB"
    participant B as "Inventory DB"
    C->>A: PREPARE
    A->>A: do work, keep locks, write prepared record
    A-->>C: YES
    C->>B: PREPARE
    B->>B: do work, keep locks, write prepared record
    B-->>C: YES
    C->>C: write COMMIT decision to log
    Note over C: coordinator crashes here
    Note over A,B: in doubt, locks held, cannot decide alone
    C->>C: restarts, reads decision from log
    C->>A: COMMIT
    C->>B: COMMIT
    A-->>C: ACK, locks released
    B-->>C: ACK, locks released
```

:::vi
## 3. Dual write: vì sao "ghi xong rồi publish" là sai

Hãy xem kỹ hai cách viết ngây thơ và chính xác chỗ chúng hỏng.

**Cách A: commit database, rồi publish.**
1. `INSERT INTO orders ...`, `COMMIT` thành công.
2. Gọi `producer.send('OrderCreated')`.
3. Process bị kill giữa bước 1 và 2 (hoặc broker không phản hồi, retry hết lượt). Kết quả: đơn tồn tại, event không bao giờ được gửi. Inventory không giữ hàng, email không gửi. Lỗi này **im lặng**, không ai nhận ra cho tới khi khách khiếu nại.

**Cách B: publish trước, rồi commit.**
1. `BEGIN`, `INSERT`, chưa commit.
2. `producer.send('OrderCreated')` thành công.
3. `COMMIT` thất bại (vi phạm constraint, deadlock, mất kết nối). Kết quả: event nói về một đơn **không tồn tại**. Consumer xử lý event "ma".

**Cách C: publish bên trong transaction.** Giống cách B: message đã đi ra khỏi hệ thống trước khi commit, không thu hồi được. Thêm nữa, transaction bị giữ mở trong lúc chờ mạng, giữ lock và giữ connection lâu hơn.

Gốc rễ chung: có **hai hệ thống lưu trữ** (database và broker), mỗi cái có quyết định commit riêng, và không có giao thức nào gắn hai quyết định đó lại. Mọi thứ tự gọi đều có một khe hở mà crash rơi vào sẽ làm hai bên lệch nhau. Lời giải là biến bài toán hai hệ thống thành bài toán **một** hệ thống.
:::
:::en
## 3. Dual writes: why "write, then publish" is wrong

Let's look closely at the two naive approaches and exactly where they break.

**Approach A: commit to the database, then publish.**
1. `INSERT INTO orders ...`, `COMMIT` succeeds.
2. Call `producer.send('OrderCreated')`.
3. The process gets killed between steps 1 and 2 (or the broker doesn't respond and retries run out). Result: the order exists, the event is never sent. Inventory doesn't reserve stock, no email goes out. This failure is **silent**: nobody notices until a customer complains.

**Approach B: publish first, then commit.**
1. `BEGIN`, `INSERT`, not committed yet.
2. `producer.send('OrderCreated')` succeeds.
3. `COMMIT` fails (constraint violation, deadlock, lost connection). Result: the event describes an order that **doesn't exist**. Consumers process a "ghost" event.

**Approach C: publish inside the transaction.** Same as B: the message has left the system before the commit and can't be recalled. On top of that, the transaction stays open while waiting on the network, holding locks and a connection longer.

The common root cause: there are **two storage systems** (the database and the broker), each with its own commit decision, and no protocol ties those decisions together. Every call order has a window where a crash leaves them disagreeing. The fix is to turn a two-system problem into a **one**-system problem.
:::

:::vi
## 4. Transactional outbox: cơ chế từng bước

**Ý tưởng**: không gửi message trực tiếp. Trong **cùng một transaction** với thay đổi nghiệp vụ, ghi message vào bảng `outbox` của chính database đó. Vì cùng database, chỉ có một quyết định commit: hoặc cả đơn hàng lẫn message cùng tồn tại, hoặc không cái nào. Việc đưa message từ outbox lên broker là việc của một tiến trình riêng gọi là **relay**, và relay được phép thử lại bao nhiêu lần cũng được.

Luồng đầy đủ:

1. Service mở transaction, `INSERT INTO orders`, `INSERT INTO outbox (event_id, aggregate_id, type, payload)`, `COMMIT`. Trả 201 cho client.
2. Relay lấy một lô dòng chưa gửi theo thứ tự `id`.
3. Relay gửi lô lên broker và **chờ broker xác nhận** đã ghi bền (với Kafka là producer `acks=all`).
4. Relay đánh dấu các dòng đó `published_at = now()` và commit.
5. Consumer nhận message, xử lý, và ghi lại `event_id` để bỏ qua bản trùng.

**Khe hở còn lại nằm giữa bước 3 và 4**: relay gửi thành công rồi chết trước khi đánh dấu. Khi chạy lại, nó gửi lô đó lần nữa. Vậy đảm bảo là **at-least-once**, không phải exactly-once. Đây là đánh đổi có chủ đích: trùng thì xử lý được (consumer idempotent), còn mất thì không. Phía nhận dùng pattern đối xứng gọi là **inbox**: ghi `event_id` vào bảng `processed_events` có unique constraint, trong cùng transaction với thay đổi nghiệp vụ. Bản trùng sẽ vi phạm unique và bị bỏ qua.

Bảng dưới theo dõi một kịch bản crash cụ thể:

| Thời điểm / Time | Sự kiện / Event | Dòng outbox 42 / Outbox row 42 | Broker | Consumer |
|---|---|---|---|---|
| t1 | Transaction đặt hàng commit / Order transaction commits | `published_at = NULL` | trống / empty | |
| t2 | Relay khóa dòng 42, gửi / Relay locks row 42, sends | locked | `evt-42` (lần 1 / 1st) | |
| t3 | Relay chết trước UPDATE / Relay dies before UPDATE | lock nhả, vẫn `NULL` / lock released, still `NULL` | `evt-42` | xử lý, lưu `evt-42` / processes, stores `evt-42` |
| t4 | Relay khởi động lại, gửi lại / Relay restarts, resends | locked | `evt-42` (lần 2 / 2nd) | |
| t5 | Relay UPDATE và commit / Relay UPDATEs and commits | `published_at = t5` | | thấy `evt-42` đã có, bỏ qua / sees `evt-42`, skips |
:::
:::en
## 4. The transactional outbox: the mechanism step by step

**The idea**: don't send the message directly. In the **same transaction** as the business change, write the message into an `outbox` table in that same database. Same database means a single commit decision: either the order and the message both exist, or neither does. Moving messages from the outbox to the broker is the job of a separate process called the **relay**, and the relay may retry as many times as it likes.

The full flow:

1. The service opens a transaction, `INSERT INTO orders`, `INSERT INTO outbox (event_id, aggregate_id, type, payload)`, `COMMIT`. Returns 201 to the client.
2. The relay takes a batch of unsent rows in `id` order.
3. The relay sends the batch to the broker and **waits for the broker to confirm** a durable write (for Kafka, a producer with `acks=all`).
4. The relay marks those rows `published_at = now()` and commits.
5. The consumer receives the message, processes it, and records the `event_id` so duplicates are skipped.

**The remaining window is between steps 3 and 4**: the relay sends successfully and dies before marking the rows. On restart it sends that batch again. So the guarantee is **at-least-once**, not exactly-once. That's a deliberate trade: duplicates can be handled (idempotent consumers), losses can't. The receiving side uses the mirror pattern called the **inbox**: write the `event_id` into a `processed_events` table with a unique constraint, in the same transaction as the business change. A duplicate violates the constraint and is skipped.

The table below tracks one concrete crash scenario:

| Thời điểm / Time | Sự kiện / Event | Dòng outbox 42 / Outbox row 42 | Broker | Consumer |
|---|---|---|---|---|
| t1 | Transaction đặt hàng commit / Order transaction commits | `published_at = NULL` | trống / empty | |
| t2 | Relay khóa dòng 42, gửi / Relay locks row 42, sends | locked | `evt-42` (lần 1 / 1st) | |
| t3 | Relay chết trước UPDATE / Relay dies before UPDATE | lock nhả, vẫn `NULL` / lock released, still `NULL` | `evt-42` | xử lý, lưu `evt-42` / processes, stores `evt-42` |
| t4 | Relay khởi động lại, gửi lại / Relay restarts, resends | locked | `evt-42` (lần 2 / 2nd) | |
| t5 | Relay UPDATE và commit / Relay UPDATEs and commits | `published_at = t5` | | thấy `evt-42` đã có, bỏ qua / sees `evt-42`, skips |
:::

```mermaid
flowchart LR
    subgraph Svc["Order service"]
        H["HTTP handler"] --> TX["One local transaction"]
        TX --> O[("orders table")]
        TX --> OB[("outbox table")]
    end
    OB -- "poll or CDC" --> R["Relay"]
    R -- "send, wait for ack" --> K["Kafka topic orders"]
    R -- "mark published_at" --> OB
    K --> CS["Consumer service"]
    CS --> TX2["Local transaction"]
    TX2 --> PE[("processed_events, unique event_id")]
    TX2 --> D[("business tables")]
```

:::vi
## 5. Hai cách xây relay: polling và CDC

**Polling relay** định kỳ chạy câu `SELECT ... WHERE published_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED` trong một transaction. `FOR UPDATE` khóa các dòng được chọn; `SKIP LOCKED` khiến instance khác bỏ qua dòng đang bị khóa thay vì đứng chờ, nên chạy nhiều instance relay song song mà không giẫm chân nhau. Ưu điểm: chỉ cần SQL, không thêm hạ tầng. Nhược điểm: độ trễ bằng chu kỳ poll, tải query liên tục lên database, và cần partial index `WHERE published_at IS NULL` để query không quét cả bảng.

**Một bẫy thứ tự tinh tế của polling**: `id` được cấp lúc `INSERT`, nhưng transaction commit theo thứ tự khác. Transaction T1 lấy id 100, T2 lấy id 101, T2 commit trước. Relay thấy 101 trước, gửi đi; 100 xuất hiện ở lần poll sau. Với dòng của **cùng một aggregate** thì thường không sao vì các thay đổi lên cùng một đơn hàng thường tuần tự (do lock dòng). Nhưng đừng giả định outbox cho thứ tự toàn cục. Thêm nữa, nhiều instance relay chạy song song có thể gửi hai lô xen kẽ, nên nếu cần thứ tự nghiêm ngặt theo aggregate, hãy chia việc theo aggregate (ví dụ mỗi instance phụ trách một dải hash) hoặc chỉ chạy một relay active.

**CDC relay (Change Data Capture)**: một công cụ như Debezium đọc log replication của database (WAL của PostgreSQL qua logical decoding, binlog của MySQL) và biến mỗi dòng mới trong bảng outbox thành một message Kafka. Debezium có sẵn một transform dành riêng cho outbox để định tuyến message theo cột aggregate. Vì đọc log theo đúng thứ tự commit, CDC tránh được bẫy thứ tự ở trên, có độ trễ thấp, và không đặt tải query lên bảng. Đổi lại, bạn vận hành thêm một hệ thống (Kafka Connect), phải theo dõi replication slot (slot không được đọc sẽ giữ WAL lại và làm đầy đĩa), và xử lý khi schema thay đổi.

**Dọn outbox**: dòng đã gửi không còn giá trị. Nếu không dọn, bảng phình lên rất nhanh. Dùng job xóa định kỳ những dòng đã gửi quá vài ngày, hoặc partition theo thời gian để drop cả partition. Với CDC, thậm chí có thể xóa dòng ngay trong cùng transaction sau khi insert, vì CDC đọc từ log chứ không đọc từ bảng.
:::
:::en
## 5. Two ways to build the relay: polling and CDC

A **polling relay** periodically runs `SELECT ... WHERE published_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED` inside a transaction. `FOR UPDATE` locks the selected rows; `SKIP LOCKED` makes other instances skip locked rows instead of waiting, so several relay instances can run in parallel without stepping on each other. Pros: just SQL, no extra infrastructure. Cons: latency equals the poll interval, constant query load on the database, and you need a partial index `WHERE published_at IS NULL` so the query doesn't scan the whole table.

**A subtle ordering trap with polling**: the `id` is assigned at `INSERT`, but transactions commit in a different order. Transaction T1 gets id 100, T2 gets id 101, T2 commits first. The relay sees 101 first and sends it; 100 shows up on the next poll. For rows of **the same aggregate** this is usually fine, because changes to one order are typically serialized (by row locks). But don't assume the outbox gives global ordering. Also, several relay instances running in parallel can send two batches interleaved, so if you need strict per-aggregate ordering, partition the work by aggregate (e.g. each instance owns a hash range) or run a single active relay.

**A CDC relay (Change Data Capture)**: a tool such as Debezium reads the database's replication log (PostgreSQL's WAL via logical decoding, MySQL's binlog) and turns every new row in the outbox table into a Kafka message. Debezium ships a transform specifically for outboxes that routes messages by the aggregate column. Because it reads the log in commit order, CDC avoids the ordering trap above, has low latency, and puts no query load on the table. In exchange, you operate one more system (Kafka Connect), must monitor the replication slot (an unread slot retains WAL and fills the disk), and must handle schema changes.

**Cleaning the outbox**: sent rows have no further value. Without cleanup the table grows fast. Run a periodic job that deletes rows sent more than a few days ago, or partition by time and drop whole partitions. With CDC you can even delete the row in the same transaction right after inserting it, since CDC reads the log, not the table.
:::

```sql
CREATE TABLE outbox (
  id            BIGSERIAL PRIMARY KEY,
  event_id      UUID NOT NULL UNIQUE,
  aggregate_id  TEXT NOT NULL,            -- used as the partition key
  event_type    TEXT NOT NULL,
  payload       JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at  TIMESTAMPTZ
);
-- Partial index: the relay only ever looks at unpublished rows
CREATE INDEX outbox_unpublished ON outbox (id) WHERE published_at IS NULL;

-- Inbox on the consumer side
CREATE TABLE processed_events (
  event_id      UUID PRIMARY KEY,
  processed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

```ts
import { Pool } from 'pg'
import { randomUUID } from 'node:crypto'
import { Kafka } from 'kafkajs'

const db = new Pool()

// 1) Business change + event in ONE local transaction
export async function placeOrder(userId: string, items: { sku: string; qty: number }[]) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `INSERT INTO orders (user_id, status) VALUES ($1, 'PENDING') RETURNING id`,
      [userId],
    )
    const orderId = String(rows[0].id)
    await client.query(
      `INSERT INTO outbox (event_id, aggregate_id, event_type, payload)
       VALUES ($1, $2, 'OrderCreated', $3)`,
      [randomUUID(), orderId, JSON.stringify({ orderId, userId, items })],
    )
    await client.query('COMMIT') // order and event become visible together, or not at all
    return orderId
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

// 2) Relay: polls the outbox and publishes (at-least-once)
const producer = new Kafka({ brokers: ['kafka:9092'] }).producer()

export async function relayOnce() {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(
      `SELECT id, event_id, aggregate_id, event_type, payload FROM outbox
       WHERE published_at IS NULL ORDER BY id LIMIT 100
       FOR UPDATE SKIP LOCKED`, // several relay instances can run safely
    )
    if (rows.length) {
      await producer.send({
        topic: 'orders',
        acks: -1, // wait for all in-sync replicas before we mark rows as sent
        messages: rows.map((r) => ({
          key: r.aggregate_id, // same order → same partition → ordered
          value: JSON.stringify(r.payload),
          headers: { eventId: r.event_id, type: r.event_type },
        })),
      })
      // A crash right here means the batch is sent again later: consumers must dedupe
      await client.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1)', [
        rows.map((r) => r.id),
      ])
    }
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK') // rows stay unpublished; retried next tick
    throw e
  } finally {
    client.release()
  }
}

// 3) Consumer with an inbox: the dedupe record and the business change commit together
export async function onOrderCreated(eventId: string, payload: { orderId: string }) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const r = await client.query(
      'INSERT INTO processed_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [eventId],
    )
    if (r.rowCount === 0) { await client.query('ROLLBACK'); return } // duplicate, skip
    await client.query('UPDATE stock SET reserved = reserved + 1 WHERE order_id = $1', [payload.orderId])
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}
```

:::vi
## 6. Saga: chuỗi transaction cục bộ có hoàn tác

**Saga** là chuỗi các transaction cục bộ T1, T2, ..., Tn, mỗi cái nằm gọn trong một service và commit ngay. Nếu Tk thất bại, saga chạy các **compensating transaction** Ck-1, ..., C1 theo thứ tự ngược để hoàn tác về mặt nghiệp vụ những gì đã làm.

Ví dụ đặt hàng:

| Bước / Step | Hành động / Action | Bù trừ / Compensation |
|---|---|---|
| T1 Order | Tạo đơn `PENDING` / Create order `PENDING` | Đánh dấu `CANCELLED` / Mark `CANCELLED` |
| T2 Inventory | Giữ hàng / Reserve stock | Trả lại hàng / Release reservation |
| T3 Payment | Trừ tiền / Charge card | Hoàn tiền / Refund |
| T4 Order | Xác nhận đơn `CONFIRMED` / Confirm order | (bước cuối, không cần / final step, none) |

**Compensation không phải rollback.** Rollback trong database xóa dấu vết như chưa từng có. Compensation là một hành động nghiệp vụ **mới**, được ghi lại: hoàn tiền là một giao dịch thứ hai trên sao kê, không phải xóa giao dịch đầu. Dữ liệu trung gian đã được commit và có thể đã được người khác nhìn thấy, ví dụ email "đang xử lý đơn" đã gửi.

Ba loại bước, phân biệt rõ khi thiết kế:
- **Compensatable**: có bước bù trừ (giữ hàng, trừ tiền).
- **Pivot**: bước quyết định. Nếu pivot thành công, saga chắc chắn đi tới cùng; nếu thất bại, saga bù trừ. Thường là bước rủi ro nhất, ví dụ trừ tiền.
- **Retriable**: các bước sau pivot, phải luôn thành công nếu retry đủ lâu (xác nhận đơn, gửi email, xuất kho). Bước không thể hoàn tác (email, gọi đối tác) phải đặt **ở đây**, không đặt giữa saga.

**Thiếu isolation** là hệ quả lớn nhất. Saga có A (cuối cùng hoặc xong hoặc bù trừ), C (ở mức nghiệp vụ), D (mỗi bước bền), nhưng **không có I**. Các bất thường điển hình:
- **Dirty read**: giữa T2 và T3, trang sản phẩm hiển thị "còn 0" vì hàng đang được giữ cho một đơn rồi sẽ bị hủy.
- **Lost update**: một saga khác đọc tồn kho, rồi saga này bù trừ, rồi saga kia ghi đè theo giá trị cũ.

Biện pháp: **semantic lock** (trạng thái `PENDING` cho các luồng khác biết bản ghi đang dở dang, và chúng phải chờ hoặc từ chối); dùng thao tác **giao hoán** (`reserved = reserved + 1` thay vì ghi đè giá trị tuyệt đối, để thứ tự áp dụng không quan trọng); **đọc lại** giá trị ngay trước khi ghi; và sắp xếp thứ tự bước để giảm rủi ro (bước dễ thất bại nhất làm sớm).
:::
:::en
## 6. Sagas: local transactions with compensation

A **saga** is a sequence of local transactions T1, T2, ..., Tn, each fully inside one service and committed immediately. If Tk fails, the saga runs **compensating transactions** Ck-1, ..., C1 in reverse order to undo, in business terms, what was already done.

Placing an order:

| Bước / Step | Hành động / Action | Bù trừ / Compensation |
|---|---|---|
| T1 Order | Tạo đơn `PENDING` / Create order `PENDING` | Đánh dấu `CANCELLED` / Mark `CANCELLED` |
| T2 Inventory | Giữ hàng / Reserve stock | Trả lại hàng / Release reservation |
| T3 Payment | Trừ tiền / Charge card | Hoàn tiền / Refund |
| T4 Order | Xác nhận đơn `CONFIRMED` / Confirm order | (bước cuối, không cần / final step, none) |

**Compensation is not a rollback.** A database rollback erases every trace as if nothing happened. Compensation is a **new**, recorded business action: a refund is a second transaction on the statement, not the deletion of the first. Intermediate data was committed and may already have been seen, e.g. a "processing your order" email went out.

Three kinds of step, worth distinguishing when designing:
- **Compensatable**: has a compensation (reserve stock, charge card).
- **Pivot**: the deciding step. If the pivot succeeds, the saga is guaranteed to run to completion; if it fails, the saga compensates. Usually the riskiest step, e.g. the charge.
- **Retriable**: steps after the pivot, which must always succeed if retried long enough (confirm the order, send the email, ship). Irreversible steps (emails, partner calls) belong **here**, not mid-saga.

**Lack of isolation** is the biggest consequence. A saga has A (it eventually completes or compensates), C (at the business level), D (each step is durable), but **no I**. Typical anomalies:
- **Dirty reads**: between T2 and T3, the product page shows "0 left" because stock is held for an order that will be cancelled.
- **Lost updates**: another saga reads the stock, then this saga compensates, then the other saga overwrites with its stale value.

Countermeasures: **semantic locks** (a `PENDING` state tells other flows the record is mid-process, so they wait or refuse); **commutative** operations (`reserved = reserved + 1` instead of writing an absolute value, so order of application doesn't matter); **re-reading** values right before writing; and ordering steps to reduce risk (do the step most likely to fail early).
:::

:::vi
## 7. Orchestration: state machine và dòng thời gian compensation

Trong **orchestration**, một orchestrator (một service riêng hoặc workflow engine) giữ state machine của saga. Nó gửi **command** tới từng service ("hãy giữ hàng cho đơn 7"), nhận **reply**, và quyết định bước tiếp theo hoặc bắt đầu bù trừ. Các service tham gia không biết saga tồn tại; chúng chỉ xử lý command.

Cơ chế để orchestrator sống sót qua crash:
1. Trước khi gửi command cho bước k, orchestrator **lưu trạng thái** "đang ở bước k" vào database của nó. Command được gửi qua outbox của chính orchestrator, nên lưu trạng thái và gửi command là nguyên tử.
2. Mỗi command mang một **idempotency key** suy ra từ saga id và bước (ví dụ `saga-7:charge`). Nếu orchestrator crash và gửi lại, service nhận nhận ra key cũ và trả lại kết quả cũ thay vì làm lại.
3. Khi nhận reply, orchestrator cập nhật trạng thái và gửi command tiếp theo, cũng trong một transaction cục bộ.
4. Mỗi bước có **timeout**. Hết timeout mà chưa có reply thì retry cùng key, không tự kết luận thất bại.
5. Nếu reply là thất bại nghiệp vụ (thẻ bị từ chối), orchestrator chuyển sang `COMPENSATING` và gửi các command bù trừ theo thứ tự ngược. Command bù trừ cũng idempotent và được retry cho tới khi thành công, vì không có "bù trừ cho bù trừ".

Dòng thời gian khi thanh toán bị từ chối:

| t | Orchestrator state | Command gửi / Command sent | Kết quả / Result |
|---|---|---|---|
| 1 | `STARTED` | `ReserveStock(order 7)` | Inventory: reserved |
| 2 | `STOCK_RESERVED` | `Charge(order 7, key saga-7:charge)` | Payment: declined |
| 3 | `COMPENSATING` | `ReleaseStock(order 7)` | Inventory: released |
| 4 | `COMPENSATING` | `CancelOrder(order 7)` | Order: cancelled |
| 5 | `CANCELLED` | (kết thúc / done) | |

Các workflow engine như Temporal hoặc AWS Step Functions làm sẵn phần khó: lưu trạng thái bền sau mỗi bước, retry với backoff, timeout, và khả năng chạy tiếp sau crash. Với luồng dài và quan trọng (thanh toán, fulfillment), dùng engine thường an toàn hơn tự viết state machine.
:::
:::en
## 7. Orchestration: the state machine and the compensation timeline

In **orchestration**, an orchestrator (a dedicated service or a workflow engine) holds the saga's state machine. It sends **commands** to each service ("reserve stock for order 7"), receives **replies**, and decides the next step or starts compensating. Participating services don't know the saga exists; they just handle commands.

How the orchestrator survives crashes:
1. Before sending the command for step k, the orchestrator **persists** "at step k" in its own database. The command is sent through the orchestrator's own outbox, so saving state and sending the command are atomic.
2. Every command carries an **idempotency key** derived from the saga id and step (e.g. `saga-7:charge`). If the orchestrator crashes and resends, the receiving service recognises the old key and returns the old result instead of redoing the work.
3. On receiving a reply, the orchestrator updates its state and sends the next command, again in one local transaction.
4. Each step has a **timeout**. If no reply arrives in time, it retries with the same key; it doesn't conclude failure on its own.
5. If the reply is a business failure (card declined), the orchestrator moves to `COMPENSATING` and sends compensation commands in reverse order. Compensations are also idempotent and retried until they succeed, because there's no "compensation for a compensation".

The timeline when the payment is declined:

| t | Orchestrator state | Command gửi / Command sent | Kết quả / Result |
|---|---|---|---|
| 1 | `STARTED` | `ReserveStock(order 7)` | Inventory: reserved |
| 2 | `STOCK_RESERVED` | `Charge(order 7, key saga-7:charge)` | Payment: declined |
| 3 | `COMPENSATING` | `ReleaseStock(order 7)` | Inventory: released |
| 4 | `COMPENSATING` | `CancelOrder(order 7)` | Order: cancelled |
| 5 | `CANCELLED` | (kết thúc / done) | |

Workflow engines such as Temporal or AWS Step Functions do the hard parts for you: durable state after every step, retries with backoff, timeouts, and resuming after a crash. For long, critical flows (payments, fulfillment), an engine is usually safer than a hand-rolled state machine.
:::

```mermaid
sequenceDiagram
    participant OR as Orchestrator
    participant INV as Inventory
    participant PAY as Payment
    participant ORD as "Order service"
    OR->>OR: save state STARTED
    OR->>INV: ReserveStock order 7
    INV-->>OR: reserved
    OR->>OR: save state STOCK_RESERVED
    OR->>PAY: Charge order 7 with key saga-7-charge
    PAY-->>OR: declined
    OR->>OR: save state COMPENSATING
    OR->>INV: ReleaseStock order 7
    INV-->>OR: released
    OR->>ORD: CancelOrder order 7
    ORD-->>OR: cancelled
    OR->>OR: save state CANCELLED
```

```mermaid
stateDiagram-v2
    [*] --> STARTED
    STARTED --> STOCK_RESERVED: stock reserved
    STARTED --> CANCELLED: out of stock
    STOCK_RESERVED --> PAID: charge ok
    STOCK_RESERVED --> UNKNOWN: charge timeout
    UNKNOWN --> PAID: status query says ok
    UNKNOWN --> COMPENSATING: status query says failed
    UNKNOWN --> MANUAL_REVIEW: still unknown after retries
    STOCK_RESERVED --> COMPENSATING: charge declined
    PAID --> CONFIRMED: confirm, retried until ok
    COMPENSATING --> CANCELLED: release stock, cancel order
    CONFIRMED --> [*]
    CANCELLED --> [*]
```

:::vi
## 8. Trạng thái "không biết kết quả": timeout không phải thất bại

Sơ đồ trạng thái ở trên có một trạng thái mà code demo thường bỏ qua: `UNKNOWN`. Khi orchestrator gửi `Charge` và hết timeout, có ba khả năng: request chưa tới Payment; request tới, tiền đã bị trừ, nhưng reply bị mất; hoặc Payment vẫn đang xử lý. Từ phía orchestrator, ba khả năng này **trông giống hệt nhau**.

Nếu coi timeout là thất bại và bù trừ ngay, ở khả năng thứ hai bạn sẽ hủy đơn và trả hàng trong khi khách đã mất tiền. Cách xử lý đúng:
1. Retry `Charge` với **cùng idempotency key**. Payment (hoặc cổng thanh toán) lưu key cùng kết quả; nếu lần trước đã thành công, nó trả lại kết quả cũ mà không trừ lần hai.
2. Nếu có API tra cứu, hỏi trạng thái theo key.
3. Chỉ bù trừ khi biết **chắc chắn** thất bại.
4. Nếu sau một khoảng thời gian vẫn không xác định được, chuyển saga sang `MANUAL_REVIEW` và cảnh báo người vận hành, thay vì đoán.

**Saga bị kẹt** là lỗi vận hành phổ biến nhất: đơn nằm ở `PENDING` mãi vì một message bị mất hoặc một consumer bị lỗi vĩnh viễn. Cần một job định kỳ tìm saga ở trạng thái trung gian quá ngưỡng thời gian, và metric/cảnh báo cho số saga theo từng trạng thái. Đây là chỗ orchestration có lợi thế rõ: trạng thái nằm ở một bảng, query một lần là thấy.
:::
:::en
## 8. The "unknown outcome" state: a timeout is not a failure

The state diagram above has a state demo code usually skips: `UNKNOWN`. When the orchestrator sends `Charge` and times out, there are three possibilities: the request never reached Payment; it arrived and the card was charged but the reply got lost; or Payment is still working on it. From the orchestrator's side, these three **look exactly the same**.

If you treat the timeout as failure and compensate right away, in the second case you cancel the order and release the stock while the customer has already paid. The right handling:
1. Retry `Charge` with **the same idempotency key**. Payment (or the gateway) stores the key with its result; if the previous attempt succeeded, it returns that result without charging again.
2. If there's a lookup API, query the status by key.
3. Compensate only when failure is **certain**.
4. If it still can't be determined after some time, move the saga to `MANUAL_REVIEW` and alert an operator, rather than guess.

**Stuck sagas** are the most common operational failure: an order sits in `PENDING` forever because a message got lost or a consumer is permanently failing. You need a periodic job that finds sagas in an intermediate state for longer than a threshold, plus metrics and alerts for the count of sagas per state. This is where orchestration has a clear advantage: state lives in one table, so one query shows it all.
:::

```ts
// Orchestrator sketch: state is persisted before each command, every command is idempotent.
type SagaState =
  | 'STARTED' | 'STOCK_RESERVED' | 'UNKNOWN' | 'PAID' | 'CONFIRMED'
  | 'COMPENSATING' | 'CANCELLED' | 'MANUAL_REVIEW'

type ChargeResult = 'OK' | 'DECLINED' | 'TIMEOUT'

interface Deps {
  saveState(sagaId: string, s: SagaState): Promise<void>
  inventory: { reserve(orderId: string, key: string): Promise<boolean>; release(orderId: string, key: string): Promise<void> }
  payment: {
    charge(orderId: string, key: string): Promise<ChargeResult>
    status(key: string): Promise<'OK' | 'FAILED' | 'UNKNOWN'>
  }
  orders: { confirm(orderId: string): Promise<void>; cancel(orderId: string): Promise<void> }
  retryForever<T>(fn: () => Promise<T>): Promise<T> // backoff until success, for retriable steps
}

export async function runPlaceOrderSaga(d: Deps, sagaId: string, orderId: string) {
  await d.saveState(sagaId, 'STARTED')
  if (!(await d.inventory.reserve(orderId, `${sagaId}:reserve`))) {
    await d.orders.cancel(orderId)
    return d.saveState(sagaId, 'CANCELLED')
  }
  await d.saveState(sagaId, 'STOCK_RESERVED')

  let result = await d.payment.charge(orderId, `${sagaId}:charge`) // pivot step
  if (result === 'TIMEOUT') {
    await d.saveState(sagaId, 'UNKNOWN')
    const s = await d.payment.status(`${sagaId}:charge`) // never assume failure
    if (s === 'UNKNOWN') return d.saveState(sagaId, 'MANUAL_REVIEW')
    result = s === 'OK' ? 'OK' : 'DECLINED'
  }

  if (result === 'DECLINED') {
    await d.saveState(sagaId, 'COMPENSATING')
    await d.retryForever(() => d.inventory.release(orderId, `${sagaId}:release`))
    await d.retryForever(() => d.orders.cancel(orderId))
    return d.saveState(sagaId, 'CANCELLED')
  }

  await d.saveState(sagaId, 'PAID')
  await d.retryForever(() => d.orders.confirm(orderId)) // after the pivot: only forward
  await d.saveState(sagaId, 'CONFIRMED')
}
```

:::vi
## 9. Choreography: luồng event không có người điều phối

Trong **choreography**, không có orchestrator. Mỗi service nghe event và phát event tiếp theo qua outbox của mình:

1. Order commit đơn `PENDING` và `OrderCreated` vào outbox.
2. Inventory nghe `OrderCreated`, giữ hàng, phát `StockReserved` (hoặc `StockRejected`).
3. Payment nghe `StockReserved`, trừ tiền, phát `PaymentCompleted` (hoặc `PaymentFailed`).
4. Order nghe `PaymentCompleted` và chuyển đơn sang `CONFIRMED`.
5. Khi có lỗi: Inventory nghe `PaymentFailed` và tự trả hàng; Order nghe `PaymentFailed` hoặc `StockRejected` và tự hủy đơn.

Ưu điểm: coupling thấp, không có thành phần trung tâm, thêm một bên nghe event (ví dụ Analytics) không phải sửa ai. Phù hợp luồng ngắn 2-4 bước.

Nhược điểm, lộ rõ khi luồng dài ra:
- **Luồng nghiệp vụ không nằm ở đâu cả**: muốn biết "đặt hàng gồm những bước nào" phải đọc code của mọi service.
- **Khó trả lời "đơn này đang ở bước nào?"**: phải ghép event từ nhiều nơi (distributed tracing giúp một phần, xem [Observability](#/backend/senior/observability)).
- **Vòng phụ thuộc**: service A nghe event của B, B nghe event của A; thay đổi tên event phải phối hợp nhiều team.
- **Logic bù trừ rải rác**: mỗi service phải biết những event lỗi nào liên quan tới mình.

Thực tế, nhiều hệ thống kết hợp: choreography giữa các bounded context lớn (Order phát `OrderPlaced`, các bên tự phản ứng), còn bên trong một luồng quan trọng thì dùng orchestration.
:::
:::en
## 9. Choreography: event flow without a coordinator

In **choreography**, there's no orchestrator. Each service listens for events and emits the next one through its own outbox:

1. Order commits a `PENDING` order and `OrderCreated` into its outbox.
2. Inventory hears `OrderCreated`, reserves stock, emits `StockReserved` (or `StockRejected`).
3. Payment hears `StockReserved`, charges, emits `PaymentCompleted` (or `PaymentFailed`).
4. Order hears `PaymentCompleted` and moves the order to `CONFIRMED`.
5. On failure: Inventory hears `PaymentFailed` and releases stock on its own; Order hears `PaymentFailed` or `StockRejected` and cancels the order on its own.

Pros: low coupling, no central component, and adding another listener (e.g. Analytics) requires changing nobody. Good for short 2–4 step flows.

Cons, which show up as the flow grows:
- **The business flow lives nowhere**: to know "what steps does ordering involve" you must read every service's code.
- **"Which step is this order at?" is hard to answer**: you have to stitch events from many places (distributed tracing helps somewhat, see [Observability](#/backend/senior/observability)).
- **Dependency cycles**: A listens to B's events, B listens to A's; renaming an event needs coordination across teams.
- **Scattered compensation logic**: each service has to know which failure events concern it.

In practice many systems mix both: choreography between large bounded contexts (Order emits `OrderPlaced`, others react on their own), and orchestration inside one critical flow.
:::

```mermaid
flowchart LR
    O["Order service"] -- "OrderCreated" --> I["Inventory"]
    I -- "StockReserved" --> P["Payment"]
    I -- "StockRejected" --> O
    P -- "PaymentCompleted" --> O
    P -- "PaymentFailed" --> I
    P -- "PaymentFailed" --> O
    I -. "on PaymentFailed, release stock" .-> I
    O -. "on failure events, cancel order" .-> O
```

:::vi
## 10. Thực tế: chọn gì, khi nào

- Chỉ cần "ghi xong thì chắc chắn phát event" → **outbox**, không cần saga.
- Nghiệp vụ nhiều service, cần hoàn tác khi lỗi → **saga**. Luồng ngắn, ít nhánh: choreography. Luồng dài, nhiều nhánh, cần theo dõi: orchestration, ưu tiên workflow engine.
- Nếu hai bảng luôn cần nhất quán **tức thời** và cứ phải dựng saga cho chúng, có thể ranh giới service đang sai. Gộp chúng vào cùng một service và dùng transaction thường rẻ hơn mọi saga.
- Bên trong một database phân tán có transaction sẵn, cứ dùng transaction của nó; đừng tự dựng saga.

Câu hỏi kiểm tra một thiết kế saga trước khi ship:
1. Mỗi bước có idempotency key chưa? Retry một bước bất kỳ hai lần có an toàn không?
2. Mỗi bước compensatable có compensation idempotent chưa?
3. Bước pivot là bước nào? Các bước không thể hoàn tác có nằm sau pivot không?
4. Timeout ở từng bước được xử lý thế nào? Có trạng thái "không biết" không?
5. Ai phát hiện saga kẹt, sau bao lâu, và cảnh báo cho ai?
6. Người dùng thấy gì trong lúc saga đang chạy (trạng thái `PENDING` trên giao diện)?
:::
:::en
## 10. In practice: what to choose, and when

- Just need "if the write committed, the event is guaranteed to go out" → **outbox**, no saga.
- A business process across services that must be undone on failure → **saga**. Short flow, few branches: choreography. Long flow, many branches, needs monitoring: orchestration, preferably with a workflow engine.
- If two tables always need to be **instantly** consistent and you keep building sagas for them, the service boundary may be wrong. Merging them into one service with a normal transaction is cheaper than any saga.
- Inside a distributed database that already offers transactions, use its transactions; don't hand-roll a saga.

Questions to check a saga design before shipping:
1. Does every step have an idempotency key? Is retrying any step twice safe?
2. Does every compensatable step have an idempotent compensation?
3. Which step is the pivot? Do the irreversible steps come after it?
4. How is a timeout at each step handled? Is there an "unknown" state?
5. Who detects a stuck saga, after how long, and who gets alerted?
6. What does the user see while the saga runs (a `PENDING` state in the UI)?
:::

:::vi
## 11. Lỗi hay gặp

- **Publish event trong transaction hoặc ngay sau commit** thay vì outbox: có lúc mất event, có lúc event "ma".
- **Consumer không idempotent**: outbox là at-least-once, nên bản trùng chắc chắn sẽ tới, chỉ là sớm hay muộn.
- **Compensation không idempotent**: hoàn tiền hai lần khi retry.
- **Coi timeout là thất bại**: bù trừ trong khi bước thực ra đã thành công.
- **Đặt bước không hoàn tác được (gửi email, gọi đối tác) ở giữa saga.**
- **Không có monitoring cho saga kẹt**: đơn nằm ở `PENDING` mãi.
- **Outbox không được dọn**, hoặc replication slot của CDC không được theo dõi: bảng phình to, WAL đầy đĩa.
- **Giả định outbox polling giữ thứ tự toàn cục**: id cấp lúc insert, không phải lúc commit.
:::
:::en
## 11. Common mistakes

- **Publishing inside the transaction or right after commit** instead of using an outbox: sometimes events get lost, sometimes "ghost" events appear.
- **Non-idempotent consumers**: the outbox is at-least-once, so duplicates will arrive; it's only a matter of when.
- **Non-idempotent compensations**: refunding twice on retry.
- **Treating a timeout as failure**: compensating when the step actually succeeded.
- **Putting non-reversible steps (emails, partner calls) mid-saga.**
- **No monitoring for stuck sagas**: orders sit in `PENDING` forever.
- **Never cleaning the outbox**, or not monitoring the CDC replication slot: the table bloats, WAL fills the disk.
- **Assuming a polling outbox preserves global order**: ids are assigned at insert time, not commit time.
:::

:::vi
## 12. Câu hỏi phỏng vấn
:::
:::en
## 12. Interview questions
:::

<details>
<summary>Q1. Vì sao không thể vừa ghi database vừa publish Kafka trong một hàm là xong? / Why can't you just write to the DB and publish to Kafka in the same function?</summary>

:::vi
Vì đó là hai hệ thống, mỗi cái có quyết định commit riêng, và không có giao thức nào gắn chúng lại. Process có thể chết giữa hai bước. Ghi trước publish sau thì có thể mất event một cách im lặng; publish trước rồi commit lỗi thì có event cho dữ liệu không tồn tại. Cách đúng là outbox: ghi event vào bảng outbox cùng transaction với dữ liệu, nên chỉ còn một quyết định commit. Relay đọc outbox và publish, chờ broker xác nhận rồi mới đánh dấu. Relay có thể chết giữa hai việc đó nên đảm bảo là at-least-once, và consumer phải idempotent, ví dụ bằng bảng inbox có unique `event_id`.
:::
:::en
Because they're two systems, each with its own commit decision, and no protocol ties them together. The process can die between the steps. Write-then-publish can silently lose events; publish-then-commit can emit events for data that doesn't exist if the commit fails. The correct approach is an outbox: write the event to an outbox table in the same transaction as the data, so there's only one commit decision. A relay reads the outbox and publishes, waiting for the broker's ack before marking rows. The relay can die between those two actions, so the guarantee is at-least-once, and consumers must be idempotent, e.g. with an inbox table keyed by a unique `event_id`.
:::

</details>

<details>
<summary>Q2. 2PC bị "blocking" là thế nào? / What does it mean that 2PC is blocking?</summary>

:::vi
Sau khi trả lời `YES` ở pha prepare, participant đã hứa sẽ commit nếu được yêu cầu và không được tự abort, nên nó giữ nguyên lock. Nếu coordinator chết sau khi thu đủ phiếu và trước khi gửi quyết định, participant ở trạng thái in-doubt: không biết nên commit hay abort, cũng không được tự quyết. Nó phải giữ lock cho tới khi coordinator phục hồi và đọc quyết định trong log. Trong lúc đó mọi transaction khác đụng vào các dòng đó bị chặn. Cộng thêm độ trễ nhiều vòng mạng và việc mọi bên phải cùng sống, đó là lý do 2PC hiếm được dùng giữa microservice.
:::
:::en
After voting `YES` in the prepare phase, a participant has promised to commit if asked and may not abort on its own, so it keeps its locks. If the coordinator dies after collecting the votes and before sending the decision, the participant is in doubt: it doesn't know whether to commit or abort and isn't allowed to decide. It must hold its locks until the coordinator recovers and reads the decision from its log. Meanwhile every other transaction touching those rows is blocked. Add the multiple network round trips and the need for every participant to be up at once, and that's why 2PC is rarely used between microservices.
:::

</details>

<details>
<summary>Q3. Saga khác transaction ACID ở điểm nào? / How does a saga differ from an ACID transaction?</summary>

:::vi
Saga đảm bảo tính nguyên tử ở mức nghiệp vụ (cuối cùng hoặc hoàn tất hoặc được bù trừ), và mỗi bước bền vững. Nhưng nó không có isolation: các bước trung gian đã commit và người khác nhìn thấy, nên có dirty read và lost update ở mức nghiệp vụ. Hoàn tác là compensation, một hành động nghiệp vụ mới như hoàn tiền, chứ không phải rollback. Hệ quả thiết kế: trạng thái trung gian như `PENDING` làm semantic lock, thao tác giao hoán, mọi bước và compensation idempotent, và đặt bước không thể hoàn tác sau bước pivot.
:::
:::en
A saga gives business-level atomicity (it eventually either completes or is compensated), and each step is durable. But it has no isolation: intermediate steps are committed and visible, so you get business-level dirty reads and lost updates. Undo is compensation, a new business action like a refund, not a rollback. Design consequences: intermediate states like `PENDING` as semantic locks, commutative operations, idempotent steps and compensations, and irreversible steps after the pivot step.
:::

</details>

<details>
<summary>Q4. Bước trừ tiền bị timeout trong saga. Bạn làm gì? / The charge step in a saga times out. What do you do?</summary>

:::vi
Timeout nghĩa là không biết kết quả, không phải thất bại: request có thể chưa tới, có thể đã trừ tiền nhưng mất reply, hoặc đang xử lý. Tôi đưa saga vào trạng thái "unknown", không bù trừ ngay. Mọi lệnh trừ tiền đều mang idempotency key gắn với saga và bước, nên retry an toàn: nếu lần trước đã thành công, cổng thanh toán trả về kết quả cũ thay vì trừ lần hai. Nếu cổng hỗ trợ, tôi query trạng thái theo key. Chỉ khi chắc chắn thất bại mới chạy compensation. Nếu sau một ngưỡng thời gian vẫn không xác định được, chuyển sang trạng thái cần xử lý thủ công và cảnh báo.
:::
:::en
A timeout means the outcome is unknown, not failed: the request may not have arrived, may have charged the card with the reply lost, or may still be processing. I move the saga to an "unknown" state rather than compensating immediately. Every charge carries an idempotency key tied to the saga and step, so retrying is safe: if the previous attempt succeeded, the gateway returns that result instead of charging again. If the gateway supports it, I query the status by key. Only when failure is certain do I compensate. If it still can't be determined after a time threshold, I move it to a manual-review state and alert.
:::

</details>

<details>
<summary>Q5. Choreography hay orchestration cho luồng đặt hàng 6 bước? / Choreography or orchestration for a 6-step ordering flow?</summary>

:::vi
Với 6 bước tôi nghiêng về orchestration. Choreography ổn cho 2-3 bước, nhưng 6 bước với các nhánh bù trừ thì logic rải khắp 6 service, rất khó trả lời "đơn đang kẹt ở đâu" và dễ tạo vòng event. Orchestrator (hoặc workflow engine như Temporal) giữ state machine ở một chỗ, lưu trạng thái trước mỗi command, có timeout và retry tập trung, và một query là thấy mọi saga đang kẹt. Tôi vẫn giữ logic nghiệp vụ của từng bước trong service sở hữu nó; orchestrator chỉ điều phối thứ tự và bù trừ.
:::
:::en
For 6 steps I'd lean towards orchestration. Choreography is fine for 2–3 steps, but 6 steps with compensation branches scatters logic across 6 services, makes "where is this order stuck?" very hard to answer, and invites event cycles. An orchestrator (or a workflow engine like Temporal) keeps the state machine in one place, persists state before each command, centralises timeouts and retries, and one query shows every stuck saga. Each step's business logic still lives in the owning service; the orchestrator only coordinates order and compensation.
:::

</details>

<details>
<summary>Q6. Outbox relay dùng polling: làm sao chạy nhiều instance, và thứ tự có được giữ không? / With a polling outbox relay, how do you run several instances, and is order preserved?</summary>

:::vi
Dùng `SELECT ... FOR UPDATE SKIP LOCKED` trong một transaction: mỗi instance khóa một lô khác nhau, instance khác bỏ qua dòng đang bị khóa. Chỉ sau khi broker xác nhận mới cập nhật `published_at` rồi commit. Nếu instance chết sau khi publish mà trước khi commit, dòng được mở khóa và gửi lại, nên vẫn có trùng hiếm hoi. Về thứ tự: id cấp lúc insert chứ không phải lúc commit, nên dòng id nhỏ có thể xuất hiện muộn hơn; và nhiều instance có thể gửi các lô xen kẽ. Nếu cần thứ tự nghiêm ngặt theo aggregate, tôi chia việc theo hash của aggregate, dùng aggregate id làm partition key, hoặc chuyển sang CDC vốn đọc log theo thứ tự commit.
:::
:::en
Use `SELECT ... FOR UPDATE SKIP LOCKED` inside a transaction: each instance locks a different batch and skips rows others have locked. Only after the broker acks do you set `published_at` and commit. If an instance dies after publishing but before committing, the rows unlock and get resent, so rare duplicates still happen. On ordering: ids are assigned at insert, not commit, so a lower id can appear later; and several instances can send batches interleaved. If I need strict per-aggregate ordering, I partition the work by aggregate hash, use the aggregate id as the partition key, or switch to CDC, which reads the log in commit order.
:::

</details>

:::vi
## 13. Tóm tắt

- Không có transaction ACID bao trùm nhiều service. 2PC tồn tại nhưng blocking khi coordinator chết, chậm, và đòi mọi bên cùng sống.
- Dual write hỏng ở mọi thứ tự gọi. Outbox biến nó thành một commit duy nhất; relay (polling hoặc CDC) publish at-least-once.
- Consumer phải idempotent (inbox với unique `event_id`); compensation cũng vậy.
- Saga = chuỗi transaction cục bộ + compensation; không có isolation, nên cần semantic lock và thao tác giao hoán.
- Bước không thể hoàn tác đặt sau pivot. Timeout là "không biết": retry cùng idempotency key và hỏi lại trạng thái.
- Choreography cho luồng ngắn; orchestration (Temporal, Step Functions) cho luồng dài, kèm giám sát saga kẹt.
:::
:::en
## 13. Summary

- No ACID transaction spans services. 2PC exists but blocks when the coordinator dies, is slow, and needs every participant up at once.
- Dual writes break in every call order. The outbox turns them into a single commit; a relay (polling or CDC) publishes at-least-once.
- Consumers must be idempotent (an inbox with unique `event_id`); so must compensations.
- Saga = local transactions + compensations; no isolation, hence semantic locks and commutative operations.
- Irreversible steps go after the pivot. A timeout means "unknown": retry with the same idempotency key and query the status.
- Choreography for short flows; orchestration (Temporal, Step Functions) for long ones, with stuck-saga monitoring.
:::
