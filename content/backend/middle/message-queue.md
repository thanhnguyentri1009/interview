---
title_vi: "Message queue: RabbitMQ, Kafka"
title_en: "Message queues: RabbitMQ, Kafka"
summary_vi: "Message queue giúp các service giao tiếp bất đồng bộ, chịu được lỗi và tải đột biến. Bài này mổ xẻ cơ chế bên trong: một message đi qua exchange, binding, queue, prefetch và ack của RabbitMQ ra sao; Kafka lưu partition thành log trên đĩa, nhân bản qua ISR, chia partition cho consumer group và commit offset thế nào; vì sao thời điểm ack/commit quyết định delivery guarantee; rebalance gây xử lý lặp ra sao; và khi nào chọn cái nào."
summary_en: "Message queues let services communicate asynchronously and absorb failures and traffic spikes. This article takes apart the internals: how a message travels through RabbitMQ's exchanges, bindings, queues, prefetch and acks; how Kafka stores partitions as on-disk logs, replicates through the ISR, assigns partitions to consumer groups and commits offsets; why the moment you ack or commit decides the delivery guarantee; how rebalances cause reprocessing; and when to choose which."
tags: message-queue, rabbitmq, kafka, async, distributed-systems, backend, interview
---

:::vi
## 1. Vấn đề: gọi trực tiếp giữa các service

Service Đơn hàng sau khi tạo đơn cần báo cho: Kho (trừ tồn), Thanh toán, Email, Thống kê. Nếu gọi HTTP **đồng bộ** lần lượt từng service:

- **Ghép nối chặt (tight coupling):** Đơn hàng phải biết địa chỉ và API của mọi service khác; thêm service mới (ví dụ Tích điểm) là phải sửa code Đơn hàng.
- **Lỗi lan truyền:** service Email chậm 3 giây thì request tạo đơn cũng chậm thêm 3 giây; Email chết thì tạo đơn lỗi theo, dù việc gửi email chẳng liên quan gì đến việc đơn có hợp lệ hay không.
- **Không chịu được tải đột biến:** khi flash sale, lượng request dồn thẳng vào mọi service phía sau cùng lúc. Service nào yếu nhất sẽ quyết định cả hệ thống chịu được bao nhiêu.

**Message queue** (hay message broker) là một thành phần trung gian: producer **gửi message vào broker** rồi tiếp tục công việc; consumer **lấy message ra xử lý** theo tốc độ của mình. Nhờ đó:
- **Tách rời (decoupling):** producer không cần biết ai tiêu thụ.
- **Bất đồng bộ:** producer không chờ consumer xử lý xong.
- **Đệm tải (buffering / load leveling):** message dồn trong queue khi tải cao, consumer xử lý dần với tốc độ ổn định.
- **Chịu lỗi:** consumer chết thì message vẫn nằm trong broker, xử lý tiếp khi consumer sống lại.

Cái giá: hệ thống trở nên **bất đồng bộ và nhất quán sau (eventual consistency)**, khó debug hơn, thêm một thành phần hạ tầng phải vận hành, và phải xử lý message trùng, message lỗi, thứ tự. Phần lớn bài này giải thích **vì sao** những vấn đề đó xuất hiện, bằng cách đi vào cơ chế bên trong của hai broker phổ biến nhất.
:::
:::en
## 1. The problem: services calling each other directly

After creating an order, the Order service must notify Inventory (decrement stock), Payment, Email and Analytics. Calling each one **synchronously** over HTTP means:

- **Tight coupling:** Orders must know the address and API of every other service; adding a new one (say, Loyalty Points) means changing Order code.
- **Cascading failures:** if Email takes 3 seconds, order creation takes 3 seconds longer; if Email is down, order creation fails, even though sending an email has nothing to do with whether the order is valid.
- **No absorption of spikes:** during a flash sale, traffic hits every downstream service at once. The weakest service decides how much the whole system can take.

A **message queue** (or message broker) is a middleman: the producer **sends a message to the broker** and moves on; consumers **take messages and process them** at their own pace. That gives you:
- **Decoupling:** the producer doesn't need to know who consumes.
- **Asynchrony:** the producer doesn't wait for processing to finish.
- **Buffering / load leveling:** messages pile up in the queue under load and consumers work through them at a steady rate.
- **Fault tolerance:** if a consumer dies, messages stay in the broker until it comes back.

The cost: the system becomes **asynchronous and eventually consistent**, harder to debug, adds infrastructure to operate, and you must handle duplicates, failed messages and ordering. Most of this article explains **why** those problems appear, by going into the internals of the two most common brokers.
:::

:::vi
## 2. Hai mô hình: point-to-point và publish/subscribe

- **Point-to-point (work queue):** mỗi message được **một** consumer xử lý. Nhiều consumer cùng đọc một queue sẽ **chia nhau** message (competing consumers), dùng để chia việc và scale xử lý. Ví dụ: queue "resize ảnh" có 10 worker.
- **Publish/subscribe:** mỗi message được gửi tới **mọi nhóm subscriber** quan tâm. Ví dụ: sự kiện `OrderCreated` được Kho, Email, Thống kê **mỗi bên nhận một bản**.

Thực tế hai mô hình thường kết hợp: pub/sub giữa các service khác nhau, và trong mỗi service có nhiều instance chia nhau xử lý. Điều thú vị là RabbitMQ và Kafka hiện thực sự kết hợp này theo hai cách ngược nhau:
- RabbitMQ **sao chép message** ra nhiều queue (mỗi service một queue), rồi các instance của service đó tranh nhau lấy message trong queue của mình.
- Kafka **chỉ lưu một bản** trong log. Mỗi service là một **consumer group** có con trỏ đọc (offset) riêng; các instance trong group chia nhau các partition.

Cũng nên phân biệt **command** ("hãy gửi email này", có một người nhận cụ thể) và **event** ("đơn hàng 991 đã được tạo", một sự thật đã xảy ra, ai quan tâm thì nghe). Event giúp tách rời tốt hơn: producer không ra lệnh cho ai cả, nên thêm consumer mới không cần sửa producer.
:::
:::en
## 2. Two models: point-to-point and publish/subscribe

- **Point-to-point (work queue):** each message is processed by **one** consumer. Several consumers reading one queue **share** the messages (competing consumers), spreading work and scaling processing. Example: a "resize image" queue with 10 workers.
- **Publish/subscribe:** each message goes to **every subscriber group** that's interested. Example: an `OrderCreated` event that Inventory, Email and Analytics **each receive a copy** of.

In practice the two combine: pub/sub between different services, and within each service several instances sharing the work. Interestingly, RabbitMQ and Kafka implement this combination in opposite ways:
- RabbitMQ **copies the message** into several queues (one queue per service), and the instances of that service compete for messages in their own queue.
- Kafka **stores a single copy** in the log. Each service is a **consumer group** with its own read pointer (offset); the instances in a group split the partitions between them.

Also distinguish a **command** ("send this email", with a specific recipient) from an **event** ("order 991 was created", a fact that happened, for whoever cares). Events decouple better: the producer isn't telling anyone what to do, so adding a consumer doesn't require changing the producer.
:::

:::vi
## 3. RabbitMQ: đường đi của một message qua exchange và binding

**RabbitMQ** là message broker truyền thống, cài đặt giao thức **AMQP 0-9-1**. Ứng dụng mở một kết nối TCP (**connection**) tới broker, rồi mở nhiều **channel** (kênh ảo) bên trong kết nối đó; mọi thao tác publish, consume, ack đều đi qua một channel. Lý do có channel: mở TCP connection tốn kém, nên nhiều luồng logic chia sẻ một connection.

Khi producer publish một message, chuyện xảy ra theo thứ tự:

1. Producer **không gửi thẳng vào queue** mà gửi tới một **exchange**, kèm **routing key** (một chuỗi như `order.created.vn`) và các thuộc tính (header, `messageId`, `persistent`...).
2. Exchange không lưu message. Nó chỉ xem danh sách **binding** của mình (mỗi binding là một quy tắc "queue X nhận message có routing key khớp mẫu Y") và tính ra tập queue đích. Cách khớp phụ thuộc loại exchange:
   - **direct:** routing key phải bằng chính xác binding key.
   - **topic:** routing key được tách thành các từ ngăn bởi dấu chấm. Trong binding key, `*` khớp **đúng một** từ, `#` khớp **không hoặc nhiều** từ. Ví dụ `order.*.vn` khớp `order.created.vn` nhưng không khớp `order.created.retry.vn`; `order.#` khớp tất cả.
   - **fanout:** bỏ qua routing key, gửi tới mọi queue gắn với nó (pub/sub thuần).
   - **headers:** định tuyến theo giá trị header thay vì routing key.
3. Broker **đặt một bản sao** message vào cuối mỗi queue đích. Nếu không có queue nào khớp, message bị bỏ đi một cách im lặng (trừ khi producer đặt cờ `mandatory` để được trả lại, hoặc exchange có cấu hình alternate exchange).
4. Nếu dùng **publisher confirms**, broker gửi lại một xác nhận cho producer khi message đã được nhận an toàn (với message persistent vào queue durable là sau khi đã ghi xuống đĩa; với quorum queue là khi đa số node đã có). Không có confirm, producer không thể biết message có tới nơi hay bị mất do mạng.

Ngoài ra luôn có một **default exchange** (tên rỗng, loại direct) mà mọi queue tự động gắn vào với binding key bằng tên queue. Đó là lý do bạn có thể "gửi thẳng vào queue" trong các ví dụ đơn giản: thực ra vẫn đi qua exchange.

Sơ đồ dưới đây minh họa một topic exchange phân phối sự kiện đơn hàng tới ba queue của ba service khác nhau.
:::
:::en
## 3. RabbitMQ: a message's path through exchanges and bindings

**RabbitMQ** is a traditional message broker implementing the **AMQP 0-9-1** protocol. An application opens a TCP **connection** to the broker, then opens several **channels** (virtual connections) inside it; every publish, consume and ack goes over a channel. Channels exist because TCP connections are expensive, so many logical streams share one connection.

When a producer publishes a message, this happens in order:

1. The producer **doesn't send straight to a queue**; it sends to an **exchange**, with a **routing key** (a string like `order.created.vn`) and properties (headers, `messageId`, `persistent`...).
2. The exchange doesn't store the message. It looks at its **bindings** (each binding is a rule "queue X receives messages whose routing key matches pattern Y") and computes the set of target queues. Matching depends on the exchange type:
   - **direct:** the routing key must equal the binding key exactly.
   - **topic:** the routing key is split into dot-separated words. In a binding key, `*` matches **exactly one** word and `#` matches **zero or more** words. For example `order.*.vn` matches `order.created.vn` but not `order.created.retry.vn`; `order.#` matches everything.
   - **fanout:** ignores the routing key and sends to every bound queue (pure pub/sub).
   - **headers:** routes on header values instead of the routing key.
3. The broker **puts a copy** of the message at the tail of each target queue. If no queue matches, the message is silently dropped (unless the producer sets the `mandatory` flag to get it returned, or the exchange has an alternate exchange configured).
4. With **publisher confirms**, the broker sends an acknowledgement back to the producer once the message is safely accepted (for a persistent message on a durable queue, after it's written to disk; for a quorum queue, once a majority of nodes have it). Without confirms, the producer can't tell whether a message arrived or was lost on the network.

There is also always a **default exchange** (empty name, direct type) that every queue is automatically bound to, with the queue name as binding key. That's why simple examples can "send straight to a queue": it still goes through an exchange.

The diagram below shows a topic exchange distributing order events to three queues belonging to three different services.
:::

```mermaid
flowchart LR
    P["Order service (producer)"] -- "routing key order.created.vn" --> X{{"Exchange orders (topic)"}}
    X -- "binding order.created.*" --> Q1["Queue email.order-created"]
    X -- "binding order.#" --> Q2["Queue analytics.all-orders"]
    X -. "binding order.cancelled.* (no match)" .-> Q3["Queue inventory.order-cancelled"]
    Q1 --> C1["Email worker 1"]
    Q1 --> C2["Email worker 2"]
    Q2 --> C3["Analytics consumer"]
```

:::vi
Message `order.created.vn` khớp `order.created.*` và `order.#`, nên có **hai bản sao**: một trong queue của Email, một trong queue của Analytics. Queue của Inventory không nhận vì binding chỉ khớp sự kiện hủy đơn. Hai worker Email tranh nhau lấy message trong cùng một queue: đây là pub/sub giữa các service và competing consumers bên trong một service.
:::
:::en
The message `order.created.vn` matches `order.created.*` and `order.#`, so there are **two copies**: one in Email's queue, one in Analytics' queue. Inventory's queue doesn't receive it because its binding only matches cancellations. The two Email workers compete for messages in the same queue: that's pub/sub between services and competing consumers within one service.
:::

:::vi
## 4. RabbitMQ: giao message, prefetch, ack và giao lại

Khi consumer đăng ký (`basic.consume`) trên một queue, broker **đẩy (push)** message xuống cho nó. Mỗi lần giao, broker gắn một **delivery tag**: một số tăng dần, duy nhất trong phạm vi channel. Message đã giao nhưng chưa được xác nhận nằm ở trạng thái **unacked**: nó không còn "sẵn sàng" để giao cho consumer khác, nhưng cũng **chưa bị xóa**.

Vòng đời của một message trong queue:

1. **Ready:** nằm trong queue, chờ giao.
2. **Delivered / unacked:** đã đẩy xuống consumer, broker giữ lại bản gốc và đợi.
3. Consumer xử lý xong và gửi **ack** kèm delivery tag: broker **xóa** message. Hết.
4. Nếu consumer gửi **nack/reject** với `requeue = true`: message quay lại trạng thái ready (RabbitMQ cố đặt lại đúng vị trí cũ nếu có thể) và được giao lại, lần này với cờ `redelivered = true`.
5. Nếu `requeue = false`: message bị bỏ, hoặc chuyển sang **dead letter exchange (DLX)** nếu queue có cấu hình.
6. Nếu **channel hoặc connection đóng** khi message còn unacked (consumer crash, mất mạng): broker tự đưa mọi message unacked của channel đó về ready và giao lại cho consumer khác.

Bước 6 là nền tảng của **at-least-once**: chỉ cần consumer chưa ack thì message không mất. Nhưng nó cũng là nguồn của **message trùng**: nếu consumer đã gửi email xong và crash ngay trước khi ack, broker không biết việc đã làm, nên giao lại, và email bị gửi hai lần.

**Prefetch (`basic.qos`)** giới hạn số message unacked tối đa mà broker đẩy cho một consumer. Không đặt prefetch, broker sẽ đẩy liên tục mọi message ready xuống consumer đầu tiên đang rảnh: một consumer có thể ôm hàng nghìn message trong bộ nhớ trong khi consumer mới khởi động không có gì làm, và nếu nó crash thì cả nghìn message đó phải giao lại. Prefetch nhỏ (ví dụ 1) chia việc công bằng nhưng tốn round trip; prefetch lớn tăng thông lượng nhưng chia việc kém đều. Thường chọn giá trị trong khoảng vài chục, rồi đo.

**Auto-ack** (`noAck: true`) nghĩa là broker coi message đã xong **ngay khi gửi đi**. Nhanh hơn, nhưng consumer crash giữa chừng là mất message: đó là **at-most-once**.

Sơ đồ dưới đây theo dõi hai message qua một consumer bị crash.
:::
:::en
## 4. RabbitMQ: delivery, prefetch, acks and redelivery

When a consumer subscribes (`basic.consume`) to a queue, the broker **pushes** messages to it. Each delivery carries a **delivery tag**: an increasing number, unique within the channel. A message that has been delivered but not yet confirmed is **unacked**: it's no longer "ready" for another consumer, but it is **not deleted** either.

A message's lifecycle in a queue:

1. **Ready:** sitting in the queue, waiting to be delivered.
2. **Delivered / unacked:** pushed to a consumer; the broker keeps the original and waits.
3. The consumer finishes and sends an **ack** with the delivery tag: the broker **deletes** the message. Done.
4. If the consumer sends **nack/reject** with `requeue = true`: the message returns to ready (RabbitMQ tries to put it back in its original position) and gets delivered again, this time with `redelivered = true`.
5. With `requeue = false`: the message is dropped, or moved to a **dead letter exchange (DLX)** if the queue has one configured.
6. If the **channel or connection closes** while messages are unacked (consumer crash, network loss): the broker puts all of that channel's unacked messages back to ready and delivers them to another consumer.

Step 6 is the foundation of **at-least-once**: as long as the consumer hasn't acked, the message isn't lost. But it's also the source of **duplicates**: if a consumer has sent the email and crashes just before acking, the broker doesn't know the work was done, so it redelivers, and the email goes out twice.

**Prefetch (`basic.qos`)** caps how many unacked messages the broker pushes to one consumer. Without it, the broker keeps pushing every ready message to the first available consumer: one consumer can hold thousands of messages in memory while a freshly started consumer has nothing to do, and if it crashes all of them must be redelivered. A small prefetch (say 1) shares work fairly but costs round trips; a large one raises throughput but spreads work unevenly. A value in the tens is a common starting point; then measure.

**Auto-ack** (`noAck: true`) means the broker considers a message done **as soon as it's sent**. Faster, but a consumer crash mid-processing loses the message: that's **at-most-once**.

The diagram below follows two messages through a consumer that crashes.
:::

```mermaid
sequenceDiagram
    participant Q as "Queue email.order-created"
    participant A as "Worker A"
    participant B as "Worker B"
    Q->>A: deliver m1 (tag 1)
    Q->>A: deliver m2 (tag 2), prefetch reached
    A->>A: process m1, send email
    A->>Q: ack tag 1
    Note over Q: m1 deleted, m2 still unacked
    A->>A: process m2, send email
    Note over A: crash before ack of m2
    Note over Q: channel closed, m2 back to ready
    Q->>B: deliver m2 again (redelivered = true)
    B->>B: process m2, email sent a second time
    B->>Q: ack
```

:::vi
Kết luận từ sơ đồ: m2 không mất, nhưng bị xử lý hai lần. Không có cấu hình broker nào xóa được rủi ro này; chỉ có consumer **idempotent** (mục 9) mới giải quyết được.

**Dead letter exchange.** Message bị reject không requeue, hết hạn TTL, hoặc tràn giới hạn độ dài queue sẽ được chuyển tới DLX, rồi vào **dead letter queue (DLQ)**, kèm header ghi lại lý do và queue gốc. Đây là nơi chứa message lỗi để con người xem xét hoặc gửi lại sau. Một mẫu hay dùng để **retry có độ trễ**: reject message vào một queue "chờ" có TTL (ví dụ 30 giây) và DLX trỏ ngược về exchange chính; hết TTL, message tự quay lại để thử lần nữa. Quorum queue còn hỗ trợ **delivery limit**: message bị giao lại quá số lần cho phép sẽ tự bị dead-letter, chặn vòng lặp vô hạn.

**Bền vững.** Queue khai báo `durable` và message gửi với `persistent` thì sống sót khi broker restart. Để chịu được việc một node chết, dùng **quorum queue**: mỗi queue được nhân bản trên nhiều node theo giao thức đồng thuận Raft, với một leader nhận ghi.

Đặc điểm cốt lõi: message **bị xóa sau khi được ack**. Queue là nơi chứa việc đang chờ, không phải nơi lưu lịch sử. Broker "thông minh" (định tuyến linh hoạt, theo dõi trạng thái từng message), consumer "đơn giản".
:::
:::en
The takeaway: m2 isn't lost, but it's processed twice. No broker setting removes this risk; only an **idempotent** consumer (section 9) does.

**Dead letter exchanges.** Messages rejected without requeue, expired via TTL, or overflowing a queue length limit go to a DLX and then a **dead letter queue (DLQ)**, with headers recording the reason and the original queue. That's where failed messages wait for a human to inspect or replay them. A common pattern for **delayed retries**: reject the message into a "wait" queue that has a TTL (say 30 seconds) and a DLX pointing back at the main exchange; when the TTL expires, the message returns on its own for another attempt. Quorum queues also support a **delivery limit**: a message redelivered more times than allowed is dead-lettered automatically, which stops infinite loops.

**Durability.** Declare queues `durable` and publish messages as `persistent` so they survive a broker restart. To survive a node failure, use **quorum queues**: each queue is replicated across nodes using the Raft consensus protocol, with one leader accepting writes.

The core trait: messages are **deleted once acked**. A queue holds pending work, not history. The broker is "smart" (flexible routing, per-message state tracking) and consumers are "simple".
:::

```ts
// RabbitMQ with amqplib: topic exchange, durable queue, manual ack, DLQ
import amqp from 'amqplib'

const conn = await amqp.connect(process.env.AMQP_URL!)
const ch = await conn.createConfirmChannel()

await ch.assertExchange('orders', 'topic', { durable: true })
await ch.assertExchange('orders.dlx', 'fanout', { durable: true })
await ch.assertQueue('email.order-created.dlq', { durable: true })
await ch.bindQueue('email.order-created.dlq', 'orders.dlx', '')

await ch.assertQueue('email.order-created', {
  durable: true,
  deadLetterExchange: 'orders.dlx', // rejected messages go here
})
await ch.bindQueue('email.order-created', 'orders', 'order.created.*')

// Producer: persistent message, wait for the broker's confirm
ch.publish('orders', 'order.created.vn', Buffer.from(JSON.stringify({ orderId: 991 })), {
  persistent: true,
  messageId: 'evt-7f3a',          // lets consumers deduplicate
  contentType: 'application/json',
})
await ch.waitForConfirms()

// Consumer: at most 20 unacked messages in flight
await ch.prefetch(20)
await ch.consume('email.order-created', async (msg) => {
  if (!msg) return
  try {
    const event = JSON.parse(msg.content.toString())
    await sendOrderEmailOnce(event.orderId, msg.properties.messageId) // idempotent handler
    ch.ack(msg)
  } catch (err) {
    logger.error({ err, redelivered: msg.fields.redelivered }, 'order-created handling failed')
    ch.nack(msg, false, false) // don't requeue: send to the DLQ instead of looping forever
  }
})
```

:::vi
## 5. Kafka: partition là một log trên đĩa

**Apache Kafka** không phải queue theo nghĩa truyền thống mà là một **distributed commit log**: một nhật ký chỉ ghi thêm (append-only), lưu bền trên đĩa, nhân bản trên nhiều broker.

**Cấu trúc lưu trữ.** Một **topic** được chia thành nhiều **partition**. Mỗi partition là một chuỗi message có thứ tự, mỗi message có một **offset**: số thứ tự tăng dần bắt đầu từ 0, duy nhất **trong partition đó** (offset 5 ở partition 0 và offset 5 ở partition 1 là hai message không liên quan). Trên đĩa, partition được lưu thành nhiều file **segment**; broker chỉ ghi thêm vào segment cuối, kèm file index để tìm nhanh vị trí theo offset. Khi segment cũ hết hạn **retention** (theo thời gian hoặc tổng dung lượng), Kafka xóa **cả file segment**, không xóa từng message.

Vì sao thiết kế như vậy lại nhanh? Ghi thêm vào cuối file là **ghi tuần tự**, loại thao tác đĩa nhanh nhất, và hệ điều hành cache file trong page cache. Đọc cũng chỉ là "đọc tuần tự từ offset X", nên broker không cần theo dõi trạng thái từng message như RabbitMQ.

**Message không bị xóa khi đọc.** Việc đọc không thay đổi log. Mỗi consumer group chỉ nhớ "tôi đã đọc tới offset nào". Nhờ đó nhiều group đọc cùng dữ liệu độc lập, và có thể **replay** (đọc lại quá khứ) bằng cách tua offset về trước, miễn là dữ liệu chưa hết retention. Một chế độ khác là **log compaction**: Kafka giữ lại ít nhất message mới nhất của mỗi key, phù hợp cho topic kiểu "trạng thái hiện tại của từng thực thể".

**Producer chọn partition thế nào.** Producer gửi message kèm **key** (tùy chọn):
1. Có key: partitioner mặc định hash key rồi lấy dư theo số partition, nên **cùng key luôn vào cùng partition** (khi số partition không đổi).
2. Không có key: message được rải đều qua các partition (các client mới gom message vào cùng partition theo lô để tăng hiệu quả).
3. Producer gom nhiều message cho cùng partition thành **batch**, nén, rồi gửi tới **leader** của partition đó.

Hệ quả quan trọng: Kafka **chỉ đảm bảo thứ tự trong một partition**. Muốn mọi sự kiện của `orderId = 991` theo đúng thứ tự, dùng `orderId` làm key. Và nếu sau này **tăng số partition**, phép "hash mod số partition" cho kết quả khác, key 991 có thể chuyển sang partition mới, phá vỡ thứ tự giữa dữ liệu cũ và mới.
:::
:::en
## 5. Kafka: a partition is a log on disk

**Apache Kafka** isn't a queue in the traditional sense but a **distributed commit log**: an append-only log, durably stored on disk and replicated across brokers.

**Storage layout.** A **topic** is split into **partitions**. Each partition is an ordered sequence of messages, each with an **offset**: an increasing sequence number starting at 0, unique **within that partition** (offset 5 in partition 0 and offset 5 in partition 1 are unrelated messages). On disk a partition is stored as several **segment** files; the broker only appends to the last segment, with index files to find a position by offset quickly. When old segments pass the **retention** limit (time or total size), Kafka deletes **whole segment files**, not individual messages.

Why is this fast? Appending to the end of a file is **sequential writing**, the fastest kind of disk operation, and the OS caches the files in the page cache. Reading is just "read sequentially from offset X", so the broker doesn't track per-message state like RabbitMQ.

**Messages aren't deleted when read.** Reading doesn't change the log. Each consumer group only remembers "I've read up to offset N". So many groups read the same data independently and can **replay** history by rewinding their offset, as long as the data is still within retention. Another mode is **log compaction**: Kafka keeps at least the latest message for each key, a good fit for "current state of each entity" topics.

**How the producer picks a partition.** The producer sends a message with an optional **key**:
1. With a key: the default partitioner hashes the key modulo the partition count, so **the same key always lands in the same partition** (as long as the partition count doesn't change).
2. Without a key: messages are spread across partitions (newer clients fill one partition per batch for efficiency).
3. The producer groups messages for the same partition into a **batch**, compresses it, and sends it to that partition's **leader**.

The important consequence: Kafka **only guarantees order within a partition**. To keep all events of `orderId = 991` in order, use `orderId` as the key. And if you later **add partitions**, "hash mod partition count" gives different results, key 991 may move to another partition, and ordering between old and new data breaks.
:::

:::vi
## 6. Kafka: nhân bản, ISR và `acks`

Mỗi partition có **replication factor** (thường là 3): một bản **leader** và các bản **follower** nằm trên các broker khác. Mọi ghi và (mặc định) mọi đọc đi qua leader; follower liên tục kéo dữ liệu từ leader để bắt kịp.

**ISR (in-sync replicas)** là tập các bản sao đang theo kịp leader. Follower tụt lại quá lâu bị loại khỏi ISR. Leader theo dõi **high watermark**: offset lớn nhất mà mọi bản trong ISR đã có. Consumer chỉ đọc được message **dưới high watermark**, nên không bao giờ đọc phải một message mà sau này có thể biến mất khi leader chết.

Cấu hình `acks` của producer quyết định khi nào leader trả lời "đã nhận":
- `acks=0`: không chờ gì. Nhanh nhất, có thể mất message.
- `acks=1`: chờ leader ghi xong. Nếu leader chết trước khi follower kịp sao chép, message mất.
- `acks=all` (hay `-1`): chờ mọi bản trong ISR có message. Kết hợp với `min.insync.replicas=2` (với replication factor 3): nếu ISR co lại dưới 2, leader **từ chối ghi** thay vì nhận một message chỉ có một bản. Đây là cấu hình phổ biến khi không được mất dữ liệu.

**Idempotent producer.** Khi producer gửi batch, không nhận được phản hồi (timeout mạng) và gửi lại, leader có thể nhận batch hai lần. Với idempotent producer, mỗi producer có một id và mỗi batch có số thứ tự theo partition; leader thấy số thứ tự đã ghi rồi thì bỏ qua bản trùng. Cơ chế này chỉ chống trùng **do producer retry**, không chống trùng do consumer xử lý lại.
:::
:::en
## 6. Kafka: replication, the ISR and `acks`

Each partition has a **replication factor** (often 3): one **leader** replica and **follower** replicas on other brokers. All writes and (by default) all reads go through the leader; followers continuously fetch from the leader to keep up.

The **ISR (in-sync replicas)** is the set of replicas keeping up with the leader. A follower that falls behind for too long is removed from the ISR. The leader tracks the **high watermark**: the highest offset that every replica in the ISR has. Consumers can only read messages **below the high watermark**, so they never read a message that could later vanish if the leader dies.

The producer's `acks` setting decides when the leader answers "received":
- `acks=0`: don't wait at all. Fastest, may lose messages.
- `acks=1`: wait for the leader to write it. If the leader dies before followers copy it, the message is lost.
- `acks=all` (or `-1`): wait until every ISR replica has it. Combined with `min.insync.replicas=2` (with replication factor 3): if the ISR shrinks below 2, the leader **refuses writes** rather than accept a message that exists on only one replica. This is the common setup when data loss is not acceptable.

**The idempotent producer.** When a producer sends a batch, gets no response (network timeout) and retries, the leader may receive the batch twice. With the idempotent producer, each producer has an id and each batch a per-partition sequence number; the leader sees an already-written sequence number and drops the duplicate. This only prevents duplicates **from producer retries**, not duplicates from consumers reprocessing.
:::

:::vi
## 7. Kafka: consumer group, offset commit và rebalance

**Chia partition.** Các consumer cùng `groupId` tạo thành một **consumer group**. Một broker đóng vai **group coordinator** cho group đó. Khi consumer tham gia, nó gửi yêu cầu join; coordinator gom thành viên, rồi các partition được **gán** cho từng consumer theo một chiến lược (assignor). Quy tắc bất biến: **mỗi partition tại một thời điểm chỉ thuộc một consumer trong group**. Đây chính là cách Kafka giữ thứ tự trong partition mà vẫn cho xử lý song song. Hệ quả: **số consumer hữu ích tối đa trong một group bằng số partition**; consumer thừa ngồi không. Group khác nhận toàn bộ dữ liệu độc lập: đó là pub/sub.

Sơ đồ dưới đây cho thấy một topic 4 partition được hai group đọc song song.
:::
:::en
## 7. Kafka: consumer groups, offset commits and rebalancing

**Assigning partitions.** Consumers with the same `groupId` form a **consumer group**. One broker acts as the **group coordinator** for it. When a consumer joins, it sends a join request; the coordinator gathers the members, and the partitions are **assigned** to consumers according to a strategy (assignor). The invariant: **at any moment each partition belongs to exactly one consumer in the group**. That's how Kafka keeps per-partition order while still processing in parallel. Consequence: **the useful number of consumers in a group is capped by the partition count**; extra consumers sit idle. Another group receives all the data independently: that's pub/sub.

The diagram below shows a 4-partition topic read by two groups in parallel.
:::

```mermaid
flowchart LR
    subgraph T["Topic order-events"]
        P0["Partition 0"]
        P1["Partition 1"]
        P2["Partition 2"]
        P3["Partition 3"]
    end
    subgraph G1["Group email-service"]
        E1["Consumer E1"]
        E2["Consumer E2"]
        E3["Consumer E3 (idle standby)"]
    end
    subgraph G2["Group analytics"]
        A1["Consumer A1"]
    end
    P0 --> E1
    P1 --> E1
    P2 --> E2
    P3 --> E2
    P0 --> A1
    P1 --> A1
    P2 --> A1
    P3 --> A1
```

:::vi
Để ý E3: nếu thêm consumer vào group email chỉ có tác dụng khi group có ít consumer hơn partition. Ở đây E1 và E2 mỗi bên giữ hai partition, nên gán lại thì tối đa 4 consumer có việc; nhưng nếu topic chỉ có 2 partition thì E3 chắc chắn ngồi không.

**Offset commit.** Consumer **kéo (pull)** dữ liệu: nó gửi yêu cầu fetch "cho tôi message từ offset X của partition P", xử lý, rồi **commit** offset đã xử lý tới. Offset được lưu trong topic nội bộ `__consumer_offsets`. Theo quy ước, offset được commit là offset của **message tiếp theo cần đọc** (message cuối đã xử lý cộng 1). Khi consumer restart hoặc partition chuyển sang consumer khác, việc đọc tiếp tục từ offset đã commit gần nhất, **không phải** từ chỗ consumer cũ thực sự dừng.

Chính khoảng cách giữa "đã xử lý tới đâu" và "đã commit tới đâu" quyết định delivery guarantee. Xét partition 2 với các message offset 40 đến 44, consumer commit sau mỗi lô:

| Bước | Consumer làm gì | Đã xử lý | Offset đã commit |
|---|---|---|---|
| 1 | Fetch 40–44 | | 40 |
| 2 | Xử lý 40, 41, 42 (ghi DB, gửi email) | 40–42 | 40 |
| 3 | **Crash** trước khi commit | 40–42 | 40 |
| 4 | Rebalance: partition 2 giao cho consumer khác | | 40 |
| 5 | Consumer mới fetch từ 40 | | 40 |
| 6 | Xử lý lại 40, 41, 42 (**trùng**), rồi 43, 44 | 40–44 | 45 sau khi commit |

Đây là **at-least-once**: commit **sau** khi xử lý, crash thì xử lý lại. Nếu đảo thứ tự, commit 45 ngay sau khi fetch rồi mới xử lý, crash ở bước 3 làm 43 và 44 **mất vĩnh viễn** với group này: đó là **at-most-once**. Auto-commit theo chu kỳ (mặc định của nhiều client) nằm ở giữa: offset được commit định kỳ theo những gì đã poll, nên tùy lúc crash mà có thể trùng, hoặc mất nếu bạn xử lý bất đồng bộ ngoài vòng poll.

**Rebalance.** Khi consumer vào group, rời group, hoặc bị coi là chết, partition được chia lại. Consumer bị coi là chết khi ngừng gửi heartbeat quá `session.timeout.ms`, **hoặc** khi khoảng cách giữa hai lần poll vượt `max.poll.interval.ms` (xử lý một lô quá lâu). Trường hợp thứ hai rất hay gặp: consumer vẫn sống, đang chậm chạp xử lý, bị đá khỏi group; partition chuyển cho consumer khác, consumer kia xử lý lại từ offset đã commit; consumer cũ xử lý xong, commit thất bại, join lại, gây rebalance tiếp. Kết quả là vòng lặp rebalance và message bị xử lý trùng hàng loạt.

Với giao thức rebalance kiểu cũ (eager), mọi consumer trong group phải nhả hết partition rồi nhận lại, nên cả group ngừng tiêu thụ trong lúc rebalance. Chiến lược **cooperative** (ví dụ cooperative-sticky) chỉ chuyển những partition thực sự cần chuyển, giảm gián đoạn. Các phiên bản Kafka mới còn có giao thức consumer group mới do broker điều phối việc gán; chi tiết phụ thuộc phiên bản client và broker.

Sơ đồ dưới đây là timeline của bảng trên.
:::
:::en
Notice E3: adding consumers to the email group only helps while the group has fewer consumers than partitions. Here E1 and E2 hold two partitions each, so after reassignment at most 4 consumers can have work; if the topic had only 2 partitions, E3 would certainly sit idle.

**Offset commits.** Consumers **pull** data: they send a fetch "give me messages from offset X of partition P", process them, then **commit** how far they got. Offsets are stored in the internal `__consumer_offsets` topic. By convention, the committed offset is the **next message to read** (last processed plus 1). When a consumer restarts or a partition moves to another consumer, reading resumes from the last committed offset, **not** from where the old consumer actually stopped.

The gap between "processed up to" and "committed up to" is what decides the delivery guarantee. Take partition 2 with messages at offsets 40 to 44, and a consumer that commits after each batch:

| Step | What the consumer does | Processed | Committed offset |
|---|---|---|---|
| 1 | Fetch 40–44 | | 40 |
| 2 | Process 40, 41, 42 (write DB, send email) | 40–42 | 40 |
| 3 | **Crash** before committing | 40–42 | 40 |
| 4 | Rebalance: partition 2 goes to another consumer | | 40 |
| 5 | New consumer fetches from 40 | | 40 |
| 6 | Reprocesses 40, 41, 42 (**duplicates**), then 43, 44 | 40–44 | 45 after commit |

That's **at-least-once**: commit **after** processing, reprocess on a crash. Reverse the order, committing 45 right after the fetch and processing afterwards, and a crash at step 3 means 43 and 44 are **lost for good** for this group: **at-most-once**. Periodic auto-commit (the default in many clients) sits in between: offsets are committed periodically based on what was polled, so depending on when you crash you get duplicates, or losses if you process asynchronously outside the poll loop.

**Rebalancing.** When a consumer joins, leaves, or is considered dead, partitions are reassigned. A consumer is considered dead when it stops sending heartbeats for longer than `session.timeout.ms`, **or** when the gap between two polls exceeds `max.poll.interval.ms` (processing a batch for too long). The second case is very common: the consumer is alive but slow, gets kicked from the group; its partition moves to another consumer, which reprocesses from the committed offset; the old consumer finishes, its commit fails, it rejoins, triggering another rebalance. The result is a rebalance loop and mass duplicate processing.

With the older (eager) rebalance protocol, every consumer in the group gives up all its partitions and then gets new ones, so the whole group stops consuming during a rebalance. **Cooperative** strategies (e.g. cooperative-sticky) only move the partitions that actually need to move, reducing disruption. Newer Kafka versions also have a new consumer group protocol where the broker drives assignment; the details depend on client and broker versions.

The diagram below is the timeline of the table above.
:::

```mermaid
sequenceDiagram
    participant K as "Partition 2 (leader)"
    participant C1 as "Consumer C1"
    participant GC as "Group coordinator"
    participant C2 as "Consumer C2"
    C1->>K: fetch from offset 40
    K-->>C1: messages 40 to 44
    C1->>C1: process 40, 41, 42
    Note over C1: crash, offset 45 never committed
    GC->>GC: heartbeats stop, session timeout
    GC->>C2: rebalance, you now own partition 2
    C2->>GC: read committed offset
    GC-->>C2: 40
    C2->>K: fetch from offset 40
    K-->>C2: messages 40 to 44
    C2->>C2: process 40 to 44 (40 to 42 again)
    C2->>GC: commit offset 45
```

:::vi
**Exactly-once trong Kafka.** Kafka có **transactions**: một ứng dụng "đọc từ topic A, xử lý, ghi ra topic B" có thể ghi message đầu ra **và** commit offset đầu vào trong cùng một transaction, nên hoặc cả hai xảy ra, hoặc không gì cả; consumer phía sau đặt `isolation.level=read_committed` để chỉ thấy message của transaction đã commit. Đây là exactly-once **trong phạm vi Kafka**. Khi tác động ra hệ thống ngoài (ghi database, gửi email, gọi API thanh toán), Kafka không thể đưa hệ thống đó vào transaction của mình, nên bạn vẫn cần consumer **idempotent**.
:::
:::en
**Exactly-once in Kafka.** Kafka has **transactions**: an application that "reads from topic A, processes, writes to topic B" can write its output messages **and** commit its input offsets in one transaction, so either both happen or neither does; downstream consumers set `isolation.level=read_committed` to see only messages from committed transactions. That's exactly-once **within Kafka**. Once you affect an external system (writing a database, sending email, calling a payment API), Kafka can't bring that system into its transaction, so you still need **idempotent** consumers.
:::

```ts
// Kafka with kafkajs: keyed messages, consumer group, commit after processing
import { Kafka } from 'kafkajs'

const kafka = new Kafka({ clientId: 'order-service', brokers: ['kafka-1:9092', 'kafka-2:9092'] })

// Producer: key = orderId keeps all events of one order in one partition, in order
const producer = kafka.producer({ idempotent: true }) // note: kafkajs still labels this option experimental
await producer.connect()
await producer.send({
  topic: 'order-events',
  acks: -1, // "all": wait for in-sync replicas
  messages: [{ key: String(order.id), value: JSON.stringify({ type: 'OrderCreated', eventId, order }) }],
})

// Consumer: every instance with groupId "email-service" shares the partitions
const consumer = kafka.consumer({ groupId: 'email-service' })
await consumer.connect()
await consumer.subscribe({ topic: 'order-events', fromBeginning: false })

await consumer.run({
  // By default kafkajs commits offsets for messages whose handler resolved,
  // so a throw here means the message is redelivered: at-least-once.
  eachMessage: async ({ partition, message }) => {
    const event = JSON.parse(message.value!.toString())
    // Dedupe + business change in ONE database transaction (see section 9)
    await db.transaction(async (tx) => {
      const inserted = await tx.query(
        'INSERT INTO processed_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING',
        [event.eventId],
      )
      if (inserted.rowCount === 0) return // already handled: a redelivery
      await applyOrderCreated(tx, event)
    })
  },
})
```

:::vi
## 8. RabbitMQ hay Kafka?

Sau khi hiểu cơ chế, bảng so sánh dưới đây không còn là thứ phải học thuộc: mọi dòng đều suy ra từ một khác biệt gốc. RabbitMQ theo dõi **từng message** và xóa khi ack; Kafka lưu một **log bất biến** và để consumer tự giữ con trỏ.
:::
:::en
## 8. RabbitMQ or Kafka?

Once you understand the mechanisms, the comparison below isn't something to memorize: every row follows from one root difference. RabbitMQ tracks **each message** and deletes it on ack; Kafka stores an **immutable log** and lets consumers keep their own pointer.
:::

| Tiêu chí / Criterion | RabbitMQ | Kafka |
|---|---|---|
| Mô hình / Model | Message broker, queue | Distributed log |
| Sau khi tiêu thụ / After consumption | Xóa khi ack / Deleted on ack | Giữ theo retention, đọc lại được / Retained, replayable |
| Phân phối / Delivery | Broker push, prefetch | Consumer pull theo offset / Consumer pulls by offset |
| Đơn vị song song / Unit of parallelism | Số consumer trên queue / Consumers per queue | Số partition / Partition count |
| Định tuyến / Routing | Linh hoạt: direct, topic, fanout, headers / Flexible | Theo topic và partition key / By topic and partition key |
| Thứ tự / Ordering | Theo queue, dễ mất khi nhiều consumer hoặc requeue / Per queue, easily lost with many consumers or requeues | Đảm bảo trong partition (theo key) / Guaranteed per partition (per key) |
| Retry, delay, DLQ | Có sẵn (DLX, TTL) / Built in (DLX, TTL) | Tự xây: retry topic, DLQ topic / Build it yourself: retry and DLQ topics |
| Thông lượng / Throughput | Cao / High | Rất cao, thiết kế cho luồng dữ liệu lớn / Very high, built for large streams |
| Phù hợp / Best for | Task queue, RPC bất đồng bộ, định tuyến phức tạp / Task queues, async RPC, complex routing | Event streaming, event sourcing, pipeline dữ liệu, nhiều consumer đọc lại / Event streaming, event sourcing, data pipelines, replaying consumers |

:::vi
Vì sao Kafka không có retry sẵn? Vì một partition là một log có thứ tự và consumer chỉ giữ một con trỏ. Không thể "bỏ qua message 42, xử lý 43 rồi quay lại 42 sau" mà không tự lưu 42 ở đâu đó. Cách làm thường gặp: khi message lỗi, ghi nó sang một **retry topic** (có thể nhiều tầng với độ trễ tăng dần), commit offset để partition chính đi tiếp, và cuối cùng ghi sang **DLQ topic**. Cái giá: message retry mất thứ tự so với các message cùng key.

Vì sao RabbitMQ dễ mất thứ tự? Với hai consumer trên một queue, m1 giao cho A và m2 giao cho B; B xử lý nhanh hơn nên m2 xong trước m1. Thêm requeue thì message lỗi quay lại hàng và chạy sau các message đến sau nó.

Quy tắc thực dụng: cần **phân phối công việc** với retry, ưu tiên, định tuyến linh hoạt, mỗi message xử lý xong là bỏ, thì RabbitMQ (hoặc dịch vụ cloud như Amazon SQS) đơn giản hơn. Cần **luồng sự kiện** nhiều team cùng đọc, lưu lại để replay, thông lượng rất lớn, giữ thứ tự theo thực thể, thì Kafka. Với job nền trong một ứng dụng, một task queue như BullMQ thường là đủ (xem [Background job](#/backend/junior/background-jobs)). Kafka vận hành phức tạp hơn đáng kể; nhiều team dùng dịch vụ được quản lý.
:::
:::en
Why doesn't Kafka have built-in retries? Because a partition is an ordered log and the consumer holds a single pointer. You can't "skip message 42, process 43, and come back to 42 later" without storing 42 somewhere yourself. The usual approach: when a message fails, write it to a **retry topic** (possibly several tiers with growing delays), commit the offset so the main partition moves on, and finally write it to a **DLQ topic**. The cost: retried messages lose their order relative to other messages with the same key.

Why does RabbitMQ lose ordering easily? With two consumers on one queue, m1 goes to A and m2 to B; B is faster, so m2 finishes before m1. Add requeues and a failed message goes back in line and runs after messages that arrived later.

A practical rule: if you need to **distribute work** with retries, priorities and flexible routing, where a message is done once processed, RabbitMQ (or a cloud service like Amazon SQS) is simpler. If you need an **event stream** many teams read, retained for replay, at very high throughput, with per-entity ordering, use Kafka. For background jobs within one app, a task queue like BullMQ is usually enough (see [Background jobs](#/backend/junior/background-jobs)). Kafka is considerably more complex to operate; many teams use a managed offering.
:::

:::vi
## 9. Những vấn đề phải xử lý dù dùng broker nào

**1. Message trùng.** Như hai mục trên đã chỉ ra, cả hai broker trong cấu hình an toàn đều là at-least-once, nên consumer phải **idempotent**. Cách chắc chắn nhất: bảng `processed_events` với `event_id` là khóa chính, và **insert vào bảng này trong cùng transaction với thay đổi nghiệp vụ** (như code Kafka ở trên). Nếu insert trùng khóa, transaction biết đây là bản giao lại và bỏ qua. Vì sao phải cùng transaction? Nếu ghi nghiệp vụ trước, crash, rồi mới ghi `processed_events`, lần giao lại sẽ làm nghiệp vụ hai lần; ghi ngược lại thì crash làm mất nghiệp vụ. Với tác động ra ngoài như gửi email, truyền một idempotency key cho nhà cung cấp nếu họ hỗ trợ. Hoặc thiết kế thao tác tự nhiên idempotent: `SET status = 'PAID'` an toàn khi lặp, còn `balance = balance - 100` thì không.

**2. Gửi message và ghi database nhất quán (dual write).** Service ghi đơn hàng vào database rồi publish `OrderCreated`. Nếu crash giữa hai bước, database có đơn mà không có event; nếu publish trước rồi transaction rollback, event mô tả một đơn không tồn tại. Giải pháp chuẩn là **transactional outbox**: ghi event vào bảng `outbox` trong cùng transaction với đơn hàng, một tiến trình relay (hoặc CDC như Debezium đọc WAL/binlog) publish sau và đánh dấu đã gửi. Relay có thể crash sau khi publish nhưng trước khi đánh dấu, nên event có thể gửi hai lần: lại quay về yêu cầu consumer idempotent. Xem [Giao dịch phân tán: saga, outbox](#/backend/senior/distributed-transactions).

**3. Message độc (poison message).** Một message luôn làm consumer lỗi (dữ liệu sai định dạng, bug). Với RabbitMQ, requeue mãi thì nó quay vòng vô hạn, tốn tài nguyên. Với Kafka, consumer không commit được offset nên **cả partition bị chặn** phía sau message đó, lag tăng mãi. Giải pháp: phân biệt lỗi tạm thời (timeout, database bận: retry với backoff) và lỗi vĩnh viễn (dữ liệu sai: chuyển thẳng vào **DLQ**), giới hạn số lần retry, có cảnh báo và công cụ xem lại, gửi lại.

**4. Thứ tự.** Nếu thứ tự quan trọng (`OrderCreated` phải trước `OrderCancelled`), với Kafka dùng cùng key; với RabbitMQ, một queue với một consumer (và prefetch 1 nếu cần chặt), hoặc chấp nhận không có thứ tự và cho consumer tự xử lý: mỗi event mang `version` của thực thể, consumer bỏ qua event có `version` không lớn hơn dữ liệu hiện tại. Cách cuối bền vững nhất, vì retry và DLQ ở broker nào cũng có thể phá vỡ thứ tự.

**5. Schema và tiến hóa message.** Message là một **hợp đồng** giữa các team, và với Kafka message cũ còn nằm trong log để replay. Thêm trường tùy chọn thì an toàn; xóa hay đổi nghĩa trường sẽ làm hỏng consumer. Nhiều team dùng schema registry với Avro/Protobuf/JSON Schema và kiểm tra tương thích trước khi deploy producer.

**6. Giám sát lag.** Với Kafka là **consumer lag** của từng partition (offset cuối của partition trừ offset đã commit); với RabbitMQ là độ dài queue và số message unacked. Lag tăng đều nghĩa là consumer không theo kịp: cần thêm consumer (với Kafka thì cần đủ partition), tối ưu xử lý, hoặc tìm consumer bị kẹt.
:::
:::en
## 9. Problems you must handle whichever broker you use

**1. Duplicate messages.** As the previous sections showed, both brokers in their safe configurations are at-least-once, so consumers must be **idempotent**. The most reliable way: a `processed_events` table with `event_id` as primary key, **inserted in the same transaction as the business change** (as in the Kafka code above). If the insert hits a duplicate key, the transaction knows it's a redelivery and skips. Why the same transaction? If you write the business change first, crash, then write `processed_events`, the redelivery does the business change twice; the other order loses the business change on a crash. For external effects such as email, pass an idempotency key to the provider if it supports one. Or design naturally idempotent operations: `SET status = 'PAID'` is safe to repeat; `balance = balance - 100` is not.

**2. Writing the database and publishing consistently (dual write).** The service saves an order and then publishes `OrderCreated`. A crash between the two leaves an order with no event; publishing first and then rolling back leaves an event describing an order that doesn't exist. The standard fix is the **transactional outbox**: write the event to an `outbox` table in the same transaction as the order, and a relay process (or CDC such as Debezium reading the WAL/binlog) publishes it afterwards and marks it sent. The relay can crash after publishing but before marking, so an event may be sent twice: back to requiring idempotent consumers. See [Distributed transactions: saga, outbox](#/backend/senior/distributed-transactions).

**3. Poison messages.** A message that always makes the consumer fail (malformed data, a bug). In RabbitMQ, requeued forever, it loops endlessly and burns resources. In Kafka, the consumer can't commit past it, so **the whole partition is blocked** behind it and lag grows forever. Fix: separate transient errors (timeouts, busy database: retry with backoff) from permanent ones (bad data: straight to the **DLQ**), cap retries, and have alerting and tooling to inspect and replay.

**4. Ordering.** If order matters (`OrderCreated` before `OrderCancelled`), in Kafka use the same key; in RabbitMQ, one queue with one consumer (and prefetch 1 if it must be strict), or accept disorder and let consumers cope: each event carries the entity's `version`, and the consumer ignores events whose `version` isn't newer than the current data. The last approach is the most robust, since retries and DLQs can break ordering on any broker.

**5. Schemas and evolution.** Messages are a **contract** between teams, and with Kafka old messages stay in the log for replay. Adding optional fields is safe; removing or redefining fields breaks consumers. Many teams use a schema registry with Avro/Protobuf/JSON Schema and check compatibility before deploying a producer.

**6. Monitoring lag.** In Kafka it's **consumer lag** per partition (the partition's end offset minus the committed offset); in RabbitMQ it's queue depth and unacked messages. Steadily growing lag means consumers can't keep up: add consumers (with Kafka, you need enough partitions), speed up processing, or find a stuck consumer.
:::

:::vi
## 10. Lỗi hay gặp

- Coi message queue là exactly-once và không làm consumer idempotent.
- Kiểm tra trùng và ghi nghiệp vụ ở hai transaction khác nhau, nên vẫn trùng khi crash giữa hai bước.
- Ghi database rồi publish trực tiếp, không có outbox, mất event khi crash.
- Requeue vô hạn message lỗi, chặn cả queue hoặc partition.
- Kafka: tạo quá ít partition rồi không scale được consumer; hoặc thêm partition về sau và làm thay đổi ánh xạ key sang partition, phá vỡ thứ tự theo key.
- Kafka: xử lý quá lâu trong một lần poll, vượt `max.poll.interval.ms`, gây rebalance liên tục và xử lý trùng.
- RabbitMQ: auto-ack (`noAck: true`) rồi consumer crash, mất message; hoặc không đặt prefetch, một consumer ôm hết message.
- RabbitMQ: publish không có publisher confirms, message mất trên đường mà producer không biết.
- Dùng message queue cho thứ cần phản hồi ngay cho người dùng, rồi tự xây request/response phức tạp trên đó.
:::
:::en
## 10. Common mistakes

- Treating the queue as exactly-once and not making consumers idempotent.
- Checking for duplicates and writing the business change in two separate transactions, so a crash between them still causes duplicates.
- Writing the database then publishing directly, without an outbox, losing events on crashes.
- Requeuing failing messages forever, blocking the queue or partition.
- Kafka: too few partitions, so consumers can't scale; or adding partitions later, which changes the key-to-partition mapping and breaks per-key ordering.
- Kafka: processing too long per poll, exceeding `max.poll.interval.ms`, causing endless rebalances and duplicate processing.
- RabbitMQ: auto-ack (`noAck: true`) and then the consumer crashes, losing messages; or no prefetch, letting one consumer hog everything.
- RabbitMQ: publishing without publisher confirms, so messages lost in transit go unnoticed by the producer.
- Using a queue for something that needs an immediate user response, then building complex request/response on top of it.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Khác biệt cốt lõi giữa RabbitMQ và Kafka là gì? / What's the core difference between RabbitMQ and Kafka?</summary>

:::vi
RabbitMQ là message broker: producer gửi vào exchange, exchange định tuyến qua binding sang queue, broker đẩy message cho consumer, theo dõi trạng thái unacked của từng message và xóa message sau khi consumer ack. Nhờ theo dõi từng message nên nó có sẵn routing linh hoạt, TTL, dead letter, retry có độ trễ. Kafka là distributed log: message được ghi thêm vào partition và giữ lại theo retention; broker không theo dõi từng message, consumer tự kéo dữ liệu và tự commit offset, nên nhiều consumer group đọc độc lập và có thể replay. Đơn vị song song của Kafka là partition, và thứ tự chỉ được đảm bảo trong partition. Tôi chọn RabbitMQ cho phân phối công việc và định tuyến phức tạp, Kafka cho event streaming, nhiều bên tiêu thụ cùng dữ liệu, hoặc cần replay.
:::
:::en
RabbitMQ is a message broker: producers publish to an exchange, which routes through bindings to queues; the broker pushes messages to consumers, tracks each message's unacked state and deletes it once acked. Because it tracks each message, it has flexible routing, TTLs, dead-lettering and delayed retries built in. Kafka is a distributed log: messages are appended to partitions and retained per policy; the broker doesn't track individual messages, consumers pull and commit their own offsets, so many consumer groups read independently and can replay. Kafka's unit of parallelism is the partition, and ordering is guaranteed only within a partition. I pick RabbitMQ for work distribution and complex routing, Kafka for event streaming, many consumers of the same data, or replay.
:::

</details>

<details>
<summary>Q2. Topic Kafka có 6 partition, consumer group có 10 consumer. Chuyện gì xảy ra? / A Kafka topic has 6 partitions and the group has 10 consumers. What happens?</summary>

:::vi
Mỗi partition chỉ được giao cho tối đa một consumer trong cùng group, nên chỉ 6 consumer nhận partition, 4 consumer còn lại ngồi không và chỉ đóng vai trò dự phòng: khi một consumer chết, rebalance sẽ giao partition của nó cho một consumer rảnh. Muốn tăng song song quá 6 thì phải tăng số partition, nhưng cần cẩn thận vì partitioner tính partition bằng hash của key theo số partition, đổi số partition làm key chuyển chỗ và phá vỡ thứ tự theo key giữa dữ liệu cũ và mới. Vì vậy số partition nên được tính trước theo thông lượng dự kiến. Ngoài ra có thể xử lý song song nhiều message trong một consumer, nhưng phải giữ thứ tự theo key nếu cần và chỉ commit offset khi mọi message phía trước đã xong.
:::
:::en
Each partition is assigned to at most one consumer in a group, so only 6 consumers get partitions and the other 4 sit idle as standbys: when a consumer dies, a rebalance hands its partitions to an idle one. To scale beyond 6 you must add partitions, carefully, because the partitioner maps keys by hashing modulo the partition count, so changing the count moves keys and breaks per-key ordering between old and new data. So partition counts should be planned up front from expected throughput. You can also process several messages concurrently within one consumer, but must preserve per-key order if it matters and only commit an offset once every earlier message is done.
:::

</details>

<details>
<summary>Q3. Làm sao đảm bảo không mất event khi vừa ghi database vừa publish message? / How do you avoid losing events when you both write the database and publish a message?</summary>

:::vi
Đây là bài toán dual write: database và broker không chung transaction, crash giữa hai bước sẽ làm chúng lệch nhau, và đổi thứ tự cũng không giúp được. Giải pháp chuẩn là transactional outbox: trong cùng transaction ghi đơn hàng, tôi ghi thêm một dòng vào bảng `outbox` chứa event. Một tiến trình relay đọc các dòng chưa gửi, publish lên broker (chờ publisher confirm hoặc `acks=all`), rồi đánh dấu đã gửi; hoặc dùng CDC như Debezium đọc thay đổi của bảng outbox từ WAL hay binlog. Như vậy event chắc chắn được gửi nếu dữ liệu đã commit, nhưng relay có thể crash sau khi publish và trước khi đánh dấu, nên event có thể gửi hơn một lần; consumer phải idempotent bằng `eventId`.
:::
:::en
This is the dual-write problem: the database and broker don't share a transaction, so a crash between steps leaves them inconsistent, and reordering the steps doesn't help. The standard fix is the transactional outbox: in the same transaction that saves the order, I insert a row into an `outbox` table holding the event. A relay reads unsent rows, publishes them to the broker (waiting for a publisher confirm or `acks=all`), and marks them sent; or CDC like Debezium streams the outbox table's changes from the WAL or binlog. The event is then guaranteed to be sent if the data committed, but the relay can crash after publishing and before marking, so it may be sent more than once; consumers must be idempotent by `eventId`.
:::

</details>

<details>
<summary>Q4. At-most-once, at-least-once, exactly-once khác nhau thế nào? / At-most-once vs at-least-once vs exactly-once?</summary>

:::vi
Khác biệt nằm ở thứ tự giữa "xử lý" và "xác nhận". At-most-once: ack hoặc commit offset trước rồi mới xử lý; crash giữa chừng thì broker tưởng đã xong, message mất. At-least-once: xử lý xong mới ack hoặc commit; crash trước khi xác nhận thì message được giao lại, nên không mất nhưng có thể lặp; đây là lựa chọn phổ biến nhất. Exactly-once: mỗi message có tác dụng đúng một lần. Kafka hỗ trợ exactly-once trong phạm vi Kafka bằng idempotent producer cộng transaction ghi output và commit offset cùng lúc. Nhưng khi tác động ra hệ thống ngoài như database hay email, thực tế là at-least-once cộng consumer idempotent, ví dụ insert `eventId` vào bảng có unique constraint trong cùng transaction với thay đổi nghiệp vụ, cho hiệu quả tương đương exactly-once.
:::
:::en
The difference is the order of "process" and "confirm". At-most-once: ack or commit the offset first, then process; a crash midway leaves the broker thinking it's done, so the message is lost. At-least-once: process first, then ack or commit; a crash before confirming causes redelivery, so nothing is lost but things may repeat; this is the most common choice. Exactly-once: each message takes effect exactly once. Kafka supports exactly-once within Kafka via the idempotent producer plus transactions that write output and commit offsets together. But once you affect external systems like a database or email, in practice it's at-least-once plus idempotent consumers, for example inserting the `eventId` into a unique-constrained table in the same transaction as the business change, which is effectively exactly-once.
:::

</details>

<details>
<summary>Q5. Consumer lag trên Kafka tăng liên tục. Bạn điều tra thế nào? / Kafka consumer lag keeps growing. How do you investigate?</summary>

:::vi
Đầu tiên xem lag tăng ở mọi partition hay chỉ một vài partition. Nếu chỉ một partition: có thể là hot key dồn quá nhiều message vào đó, hoặc một poison message khiến consumer phụ trách partition đó retry mãi và không commit được. Nếu mọi partition đều tăng, consumer không theo kịp: kiểm tra thời gian xử lý mỗi message, các phụ thuộc chậm như database hay API ngoài, và xem log có rebalance liên tục không, vì xử lý một lô lâu hơn `max.poll.interval.ms` khiến consumer bị đá khỏi group và cả group xử lý lại. Cách xử lý: tối ưu xử lý, xử lý theo lô, giảm số message mỗi lần poll, tăng consumer nếu số partition còn cho phép, tăng partition nếu cần (chấp nhận hệ quả về thứ tự), chuyển poison message sang DLQ, và với hot key thì xem lại cách chọn key.
:::
:::en
First, check whether lag grows on all partitions or just a few. If just one: it may be a hot key funneling too many messages there, or a poison message making that partition's consumer retry forever without committing. If all grow, consumers can't keep up: check per-message processing time, slow dependencies like the database or external APIs, and whether the logs show constant rebalances, since processing a batch longer than `max.poll.interval.ms` gets a consumer kicked from the group and the group reprocesses. Fixes: speed up processing, batch, poll fewer messages at a time, add consumers if partitions allow, add partitions if needed (accepting the ordering consequences), move poison messages to a DLQ, and for hot keys revisit the key choice.
:::

</details>

<details>
<summary>Q6. Một worker RabbitMQ gửi email xong thì crash trước khi ack. Chuyện gì xảy ra và bạn xử lý thế nào? / A RabbitMQ worker sends an email and crashes before acking. What happens and how do you handle it?</summary>

:::vi
Message đang ở trạng thái unacked. Khi worker crash, connection và channel đóng, broker đưa mọi message unacked của channel đó về trạng thái ready và giao lại cho worker khác với cờ `redelivered = true`. Worker mới sẽ gửi email lần thứ hai. Broker không thể tránh điều này vì nó không biết việc đã làm hay chưa. Cách xử lý ở phía consumer: lưu `messageId` hay `eventId` đã xử lý, kiểm tra trước khi gửi; tốt hơn nữa là ghi một bản ghi "đã gửi email cho đơn 991" với unique constraint trước, rồi truyền idempotency key cho nhà cung cấp email nếu họ hỗ trợ. Cờ `redelivered` chỉ là gợi ý rằng message có thể đã được xử lý, không đủ để quyết định bỏ qua.
:::
:::en
The message is unacked. When the worker crashes, its connection and channel close, and the broker returns all of that channel's unacked messages to ready and delivers them to another worker with `redelivered = true`. The new worker sends the email a second time. The broker can't prevent this because it doesn't know whether the work was done. Handle it on the consumer side: record processed `messageId`s or `eventId`s and check before sending; better, first write a record like "email sent for order 991" under a unique constraint, and pass an idempotency key to the email provider if it supports one. The `redelivered` flag only hints that the message may have been processed; it isn't enough to decide to skip it.
:::

</details>

:::vi
## 12. Tóm tắt

- Message queue tách rời service, xử lý bất đồng bộ, đệm tải và chịu lỗi, đổi lại là eventual consistency và độ phức tạp.
- RabbitMQ: producer gửi vào exchange, binding quyết định queue nào nhận bản sao; broker push trong giới hạn prefetch, giữ message unacked, xóa khi ack, giao lại khi channel đóng.
- Kafka: partition là log append-only trên đĩa, offset theo partition, cùng key cùng partition; nhân bản qua ISR, `acks=all` với `min.insync.replicas` để không mất dữ liệu.
- Consumer group chia partition, mỗi partition một consumer; số partition là giới hạn song song; rebalance và commit offset muộn gây xử lý lặp.
- Thời điểm ack/commit quyết định at-most-once hay at-least-once; thực tế là at-least-once, nên consumer phải idempotent trong cùng transaction với nghiệp vụ.
- Dùng outbox cho dual write, DLQ cho poison message, key hoặc `version` cho thứ tự, và giám sát lag.
:::
:::en
## 12. Summary

- Message queues decouple services, enable async processing, absorb load and tolerate failures, at the cost of eventual consistency and complexity.
- RabbitMQ: producers publish to an exchange, bindings decide which queues get a copy; the broker pushes within the prefetch limit, keeps unacked messages, deletes on ack, and redelivers when a channel closes.
- Kafka: a partition is an append-only log on disk, offsets are per partition, same key means same partition; replication via the ISR, `acks=all` with `min.insync.replicas` to avoid data loss.
- Consumer groups split partitions, one consumer per partition; the partition count caps parallelism; rebalances and late offset commits cause reprocessing.
- When you ack or commit decides at-most-once vs at-least-once; in practice it's at-least-once, so consumers must be idempotent within the same transaction as the business change.
- Use an outbox for dual writes, DLQs for poison messages, keys or `version` fields for ordering, and monitor lag.
:::
