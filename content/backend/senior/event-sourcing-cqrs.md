---
title_vi: Event sourcing và CQRS
title_en: Event sourcing and CQRS
summary_vi: CQRS tách mô hình ghi khỏi mô hình đọc; event sourcing lưu chuỗi sự kiện thay vì trạng thái hiện tại. Bài này đi từng bước qua vòng đời một command (load, fold, quyết định, append có kiểm tra version), cách projection đọc event và lưu checkpoint, bẫy khoảng trống vị trí, snapshot, rebuild read model không downtime, versioning event, cái giá và khi nào nên từ chối.
summary_en: CQRS separates the write model from the read model; event sourcing stores a sequence of events instead of current state. This walks step by step through a command's lifecycle (load, fold, decide, append with a version check), how projections read events and store checkpoints, the position-gap trap, snapshots, rebuilding read models without downtime, event versioning, the costs, and when to say no.
tags: event-sourcing, cqrs, architecture, ddd, kafka, interview
---

:::vi
## 1. Vấn đề: một mô hình cho mọi thứ

Trong CRUD thông thường, cùng một bảng `orders` vừa phục vụ ghi (đặt hàng, hủy, đổi địa chỉ) vừa phục vụ đọc (danh sách đơn có lọc, dashboard doanh thu, tìm kiếm). Khi hệ thống lớn lên, hai nhu cầu này kéo về hai hướng:

- **Ghi** cần chuẩn hóa, ràng buộc chặt, kiểm tra quy tắc nghiệp vụ (không hủy đơn đã giao).
- **Đọc** cần dữ liệu phẳng, gộp sẵn, có index cho từng kiểu lọc, đôi khi ở một hệ khác hẳn (Elasticsearch, bảng tổng hợp).

Vấn đề thứ hai: `UPDATE orders SET status = 'CANCELLED'` **ghi đè** trạng thái cũ. Ta biết đơn đã hủy, nhưng không biết ai hủy, lúc nào, trước đó đã đổi địa chỉ mấy lần. Với kế toán, ngân hàng, bảo hiểm, kho vận, lịch sử đó chính là dữ liệu quan trọng nhất. Một bảng audit log viết thêm bên cạnh thường lệch với dữ liệu thật, vì nó là bản sao phụ, quên ghi một chỗ là mất.

**CQRS** giải quyết vấn đề thứ nhất. **Event sourcing** giải quyết vấn đề thứ hai, bằng cách biến lịch sử thành chính nguồn sự thật. Hai ý tưởng độc lập nhưng thường đi cùng nhau, và phần lớn độ khó nằm ở những cơ chế bên dưới: kiểm soát ghi đồng thời, thứ tự đọc của projection, và tiến hóa schema của dữ liệu không bao giờ được sửa.
:::
:::en
## 1. The problem: one model for everything

In ordinary CRUD, the same `orders` table serves both writes (place, cancel, change address) and reads (filtered order lists, revenue dashboards, search). As a system grows, these needs pull in different directions:

- **Writes** need normalization, strict constraints and business rule checks (you can't cancel a shipped order).
- **Reads** need flat, pre-joined data indexed for each kind of filter, sometimes in an entirely different system (Elasticsearch, summary tables).

The second problem: `UPDATE orders SET status = 'CANCELLED'` **overwrites** the old state. We know the order is cancelled, but not who cancelled it, when, or how many times the address changed before that. In accounting, banking, insurance and logistics, that history is the most important data. An audit log table written on the side tends to drift from the real data, because it's a secondary copy: forget one write path and it's gone.

**CQRS** solves the first problem. **Event sourcing** solves the second, by making history the source of truth itself. They're independent ideas that often go together, and most of the difficulty lives in the underlying mechanisms: controlling concurrent writes, the order in which projections read, and evolving the schema of data that can never be modified.
:::

:::vi
## 2. CQRS: tách đường ghi và đường đọc

**CQRS (Command Query Responsibility Segregation)**: dùng mô hình riêng cho ghi (command side) và cho đọc (query side).

- **Command** thể hiện ý định thay đổi: `CancelOrder`, `ChangeShippingAddress`. Command được **write model** (thường là aggregate trong DDD) kiểm tra quy tắc nghiệp vụ và có thể bị từ chối. Command không trả dữ liệu hiển thị, chỉ trả thành công hay thất bại (có thể kèm version mới).
- **Query** chỉ đọc, không thay đổi gì, được phục vụ từ **read model**: bảng hoặc index thiết kế riêng cho từng màn hình, không có logic nghiệp vụ.

Vì sao tách lại có lợi? Vì mỗi bên được tối ưu cho đúng việc của nó. Write model chỉ cần nạp **một** aggregate theo id và giữ bất biến (invariant) của nó; nó không cần join hay index cho màn hình. Read model không cần bảo vệ bất biến; nó có thể trùng lặp dữ liệu, phi chuẩn hóa, mỗi màn hình một bảng, vì nó chỉ là bản chiếu có thể dựng lại.

CQRS có ba mức:
1. **Mức nhẹ**: cùng database, nhưng code tách thành command handler và query handler; query viết SQL tối ưu thẳng, không đi qua domain model. Đa số dự án nên dừng ở đây.
2. **Mức vừa**: read model là bảng riêng (hoặc materialized view) được cập nhật khi có ghi, cùng database.
3. **Mức đầy đủ**: read model ở hệ lưu trữ khác (Elasticsearch, Redis, ClickHouse), cập nhật bất đồng bộ qua event.

Ở mức 2 và 3 bất đồng bộ, read model **chậm hơn** write model một khoảng (eventual consistency). User vừa đổi địa chỉ, tải lại trang danh sách có thể vẫn thấy địa chỉ cũ. UI và API phải được thiết kế cho điều đó (phần 7).

Sơ đồ dưới đây là toàn cảnh CQRS mức đầy đủ kết hợp event sourcing: command đi một đường, query đi đường khác, và event store là chỗ hai đường gặp nhau.
:::
:::en
## 2. CQRS: separating the write path and the read path

**CQRS (Command Query Responsibility Segregation)**: use separate models for writing (the command side) and reading (the query side).

- A **command** expresses an intent to change something: `CancelOrder`, `ChangeShippingAddress`. The **write model** (usually an aggregate in DDD terms) checks business rules and may reject it. A command doesn't return display data, only success or failure (possibly with the new version).
- A **query** only reads and changes nothing. It's served from a **read model**: tables or indexes designed for a specific screen, with no business logic.

Why does separating help? Because each side is optimized for its own job. The write model only needs to load **one** aggregate by id and protect its invariants; it needs no joins or screen-specific indexes. The read model doesn't protect invariants; it can duplicate data, denormalize, use one table per screen, because it's only a projection that can be rebuilt.

CQRS comes in three levels:
1. **Light**: same database, but code split into command handlers and query handlers; queries use optimized SQL directly, bypassing the domain model. Most projects should stop here.
2. **Medium**: the read model is a separate table (or materialized view) updated on writes, in the same database.
3. **Full**: the read model lives in another store (Elasticsearch, Redis, ClickHouse), updated asynchronously via events.

At levels 2 and 3 when asynchronous, the read model **lags** the write model (eventual consistency). A user who just changed their address may reload the list page and still see the old one. UI and API must be designed for that (section 7).

The diagram below is the big picture of full CQRS combined with event sourcing: commands take one path, queries another, and the event store is where the two meet.
:::

```mermaid
flowchart LR
    UI["Client"] -- "command: CancelOrder" --> CH["Command handler"]
    CH -- "load stream, fold, decide" --> AGG["Order aggregate"]
    AGG -- "append with expected version" --> ES[("Event store")]
    ES -- "read after checkpoint" --> P1["Projection: order list"]
    ES -- "read after checkpoint" --> P2["Projection: daily revenue"]
    ES -- "outbox or relay" --> BUS["Message broker for other services"]
    P1 --> RM1[("order_list_view table")]
    P2 --> RM2[("revenue_by_day table")]
    UI -- "query" --> QH["Query handler"]
    QH --> RM1
    QH --> RM2
```

:::vi
## 3. Event sourcing: trạng thái là kết quả của việc "gập" chuỗi event

**Event sourcing**: nguồn sự thật là một chuỗi **event bất biến, chỉ ghi thêm (append-only)**, mô tả những gì đã xảy ra: `OrderPlaced`, `AddressChanged`, `OrderShipped`, `OrderCancelled`. Trạng thái hiện tại không được lưu trực tiếp mà được **tính lại** bằng cách áp dụng lần lượt các event lên một trạng thái rỗng. Về mặt toán học đó là phép fold (reduce): `state = events.reduce(evolve, initial)`.

Một số khái niệm:
- **Stream**: chuỗi event của một aggregate, ví dụ `order-42`. Mỗi event trong stream có **version** tăng dần 1, 2, 3...
- **Global position**: thứ tự của event trên toàn bộ store, dùng cho projection đọc mọi stream.
- **evolve(state, event)**: hàm thuần (pure), không gọi I/O, không kiểm tra quy tắc. Nó chỉ ghi nhận "điều này đã xảy ra". Lý do: event là sự thật đã xảy ra trong quá khứ; nếu evolve từ chối một event cũ thì không bao giờ dựng lại được trạng thái.
- **decide(state, command)**: nơi kiểm tra quy tắc nghiệp vụ, trả về danh sách event mới hoặc lỗi.

Event được đặt tên ở thì quá khứ, theo ngôn ngữ nghiệp vụ, không phải "RowUpdated". Event đã ghi **không bao giờ sửa hay xóa**; sai thì ghi event bù (`PaymentRefunded`), giống bút toán đảo trong kế toán.

Xem trạng thái của đơn `order-42` sau từng event khi fold:
:::
:::en
## 3. Event sourcing: state is the result of "folding" the event stream

**Event sourcing**: the source of truth is a sequence of **immutable, append-only events** describing what happened: `OrderPlaced`, `AddressChanged`, `OrderShipped`, `OrderCancelled`. Current state isn't stored directly; it's **recomputed** by applying the events one by one to an empty state. Mathematically that's a fold (reduce): `state = events.reduce(evolve, initial)`.

Some terms:
- **Stream**: the events of one aggregate, e.g. `order-42`. Each event in a stream has an increasing **version** 1, 2, 3...
- **Global position**: an event's order across the whole store, used by projections that read all streams.
- **evolve(state, event)**: a pure function, no I/O, no rule checks. It only records "this happened". The reason: an event is a fact from the past; if evolve rejected an old event, the state could never be rebuilt.
- **decide(state, command)**: where business rules are checked; it returns a list of new events or an error.

Events are named in the past tense, in business language, not "RowUpdated". A stored event is **never edited or deleted**; mistakes are fixed with a compensating event (`PaymentRefunded`), like a reversing entry in accounting.

Here is the state of order `order-42` after each event during the fold:
:::

| Version | Event | status | address | total |
|---|---|---|---|---|
| (initial) | | `NONE` | | 0 |
| 1 | `OrderPlaced { total: 500000 }` | `PLACED` | | 500000 |
| 2 | `AddressChanged { address: "Q1, HCM" }` | `PLACED` | Q1, HCM | 500000 |
| 3 | `AddressChanged { address: "Q3, HCM" }` | `PLACED` | Q3, HCM | 500000 |
| 4 | `OrderShipped {}` | `SHIPPED` | Q3, HCM | 500000 |

:::vi
Bảng CRUD chỉ giữ được dòng cuối. Event sourcing giữ cả bảng, nên câu hỏi "đơn đã đổi địa chỉ mấy lần trước khi giao" trả lời được, và câu hỏi "trạng thái lúc version 2 là gì" chỉ cần fold tới version 2.
:::
:::en
A CRUD table only keeps the last row. Event sourcing keeps the whole table, so "how many times was the address changed before shipping" is answerable, and "what was the state at version 2" just means folding up to version 2.
:::

:::vi
## 4. Vòng đời một command, từng bước

Khi `CancelOrder(42)` tới:

1. **Load**: đọc mọi event của stream `order-42` theo version tăng dần (hoặc snapshot gần nhất cộng các event sau nó, phần 6).
2. **Fold**: chạy `evolve` để có trạng thái hiện tại và ghi nhớ version cuối đã đọc, gọi là **expected version** (ở ví dụ trên là 4).
3. **Decide**: kiểm tra quy tắc với trạng thái đó. Đơn đang `SHIPPED`, nên từ chối "không hủy được đơn đã giao". Nếu đơn đang `PLACED`, sinh event `OrderCancelled`.
4. **Append có điều kiện**: ghi event mới với version = expected + 1, **chỉ khi** stream vẫn đang ở expected version. Đây là **optimistic concurrency** (xem [optimistic locking](#/backend/middle/concurrency-control)).
5. **Trả kết quả**: thành công kèm version mới, hoặc lỗi xung đột để client nạp lại và thử lại.

Bước 4 là chỗ đảm bảo đúng đắn. Không có nó, hai command đồng thời có thể cùng đọc version 3, cùng quyết định dựa trên trạng thái cũ, và cùng ghi. Ví dụ: nhân viên kho bấm "giao hàng" đúng lúc khách bấm "hủy":
:::
:::en
## 4. The lifecycle of a command, step by step

When `CancelOrder(42)` arrives:

1. **Load**: read every event of stream `order-42` in version order (or the latest snapshot plus the events after it, section 6).
2. **Fold**: run `evolve` to get the current state, and remember the last version read, called the **expected version** (4 in the example above).
3. **Decide**: check the rules against that state. The order is `SHIPPED`, so reject with "can't cancel a shipped order". If it were `PLACED`, produce an `OrderCancelled` event.
4. **Conditional append**: write the new event with version = expected + 1, **only if** the stream is still at the expected version. This is **optimistic concurrency** (see [optimistic locking](#/backend/middle/concurrency-control)).
5. **Return**: success with the new version, or a conflict error so the client reloads and retries.

Step 4 is what guarantees correctness. Without it, two concurrent commands could both read version 3, both decide on stale state, and both write. Example: a warehouse worker clicks "ship" at the exact moment the customer clicks "cancel":
:::

| Bước / Step | Command A: ShipOrder | Command B: CancelOrder | Stream `order-42` |
|---|---|---|---|
| 1 | load, expected = 3, status PLACED | | v1..v3 |
| 2 | | load, expected = 3, status PLACED | v1..v3 |
| 3 | decide: `OrderShipped` | decide: `OrderCancelled` | v1..v3 |
| 4 | append v4 ✅ | | v1..v4 (`OrderShipped`) |
| 5 | | append v4 ❌ unique (stream_id, version) | v1..v4 |
| 6 | | reload, expected = 4, status SHIPPED, reject | v1..v4 |

:::vi
Ở bước 5, ràng buộc `UNIQUE (stream_id, version)` trong database làm việc kiểm tra: không thể có hai event version 4 trong cùng stream. Command B nạp lại, thấy đơn đã giao, và từ chối một cách đúng nghiệp vụ. Không cần khóa nào trong suốt quá trình đọc và quyết định; xung đột chỉ được phát hiện lúc ghi, đó là bản chất của "optimistic". Cái giá: nếu một stream bị ghi rất dày, xung đột và retry xảy ra liên tục, nên aggregate phải nhỏ (một đơn hàng, không phải "cả cửa hàng").

Sơ đồ tuần tự dưới đây vẽ lại cuộc đua trên.
:::
:::en
At step 5, the database's `UNIQUE (stream_id, version)` constraint does the check: there can't be two version-4 events in the same stream. Command B reloads, sees the order has shipped, and rejects correctly from a business standpoint. No lock is held during reading and deciding; the conflict is only detected at write time, which is what "optimistic" means. The cost: if one stream is written very frequently, conflicts and retries happen constantly, so aggregates must be small (one order, not "the whole shop").

The sequence diagram below redraws that race.
:::

```mermaid
sequenceDiagram
    participant A as Ship handler
    participant B as Cancel handler
    participant ES as Event store
    A->>ES: read order-42
    ES-->>A: events v1 to v3
    B->>ES: read order-42
    ES-->>B: events v1 to v3
    A->>ES: append OrderShipped as v4
    ES-->>A: ok
    B->>ES: append OrderCancelled as v4
    ES-->>B: conflict, v4 already exists
    B->>ES: reload order-42
    ES-->>B: events v1 to v4
    Note over B: status SHIPPED, reject cancel
```

```sql
-- A minimal event store in PostgreSQL
CREATE TABLE events (
  global_position BIGSERIAL PRIMARY KEY,         -- total order for projections (see the gap trap below)
  stream_id       TEXT    NOT NULL,              -- e.g. 'order-42'
  version         INTEGER NOT NULL,              -- per-stream sequence
  type            TEXT    NOT NULL,
  data            JSONB   NOT NULL,
  metadata        JSONB   NOT NULL DEFAULT '{}', -- user, correlation id, schema version
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (stream_id, version)                    -- enforces optimistic concurrency
);
```

```ts
import { Pool } from 'pg'
const db = new Pool()

type OrderEvent =
  | { type: 'OrderPlaced'; data: { orderId: string; total: number } }
  | { type: 'AddressChanged'; data: { address: string } }
  | { type: 'OrderShipped'; data: {} }
  | { type: 'OrderCancelled'; data: { reason: string } }

type OrderState = { status: 'NONE' | 'PLACED' | 'SHIPPED' | 'CANCELLED'; address?: string; total: number }

// Pure function: state = fold(events). Never rejects: events are facts.
function evolve(s: OrderState, e: OrderEvent): OrderState {
  switch (e.type) {
    case 'OrderPlaced':    return { ...s, status: 'PLACED', total: e.data.total }
    case 'AddressChanged': return { ...s, address: e.data.address }
    case 'OrderShipped':   return { ...s, status: 'SHIPPED' }
    case 'OrderCancelled': return { ...s, status: 'CANCELLED' }
  }
}

async function load(streamId: string) {
  const { rows } = await db.query(
    'SELECT type, data, version FROM events WHERE stream_id = $1 ORDER BY version',
    [streamId],
  )
  const state = rows.reduce((s, r) => evolve(s, r as OrderEvent), { status: 'NONE', total: 0 } as OrderState)
  return { state, version: rows.length ? rows[rows.length - 1].version : 0 }
}

export async function cancelOrder(orderId: string, reason: string) {
  const streamId = `order-${orderId}`
  const { state, version } = await load(streamId)                    // steps 1-2
  if (state.status !== 'PLACED') throw new Error(`Cannot cancel an order in status ${state.status}`) // step 3
  try {
    await db.query(                                                  // step 4
      `INSERT INTO events (stream_id, version, type, data) VALUES ($1, $2, 'OrderCancelled', $3)`,
      [streamId, version + 1, JSON.stringify({ reason })],
    )
  } catch (e: any) {
    if (e.code === '23505') throw new Error('Concurrent modification, reload and retry') // unique_violation
    throw e
  }
}
```

:::vi
## 5. Projection: dựng read model từ event

**Projection** là tiến trình đọc event theo global position và cập nhật read model. Ví dụ một projection nghe `OrderPlaced`, `OrderShipped`, `OrderCancelled` để duy trì bảng phẳng `order_list_view`; projection khác cộng doanh thu theo ngày.

Vòng lặp của một projection worker:
1. Đọc checkpoint của mình (ví dụ 1200) từ bảng `projection_checkpoints`.
2. Lấy một lô event `WHERE global_position > 1200 ORDER BY global_position LIMIT 500`.
3. Với mỗi event, gọi handler tương ứng để cập nhật read model. Event không liên quan thì bỏ qua.
4. Ghi checkpoint mới (vị trí của event cuối trong lô) **trong cùng transaction** với các cập nhật read model, rồi commit.
5. Nếu lô rỗng, chờ (polling vài trăm mili-giây, hoặc `LISTEN/NOTIFY`), rồi quay lại bước 2.

Vì sao bước 4 phải cùng transaction? Nếu cập nhật read model commit trước rồi worker sập trước khi ghi checkpoint, lần sau nó xử lý lại cùng lô: doanh thu bị cộng hai lần. Nếu ghi checkpoint trước rồi sập, các event đó bị bỏ qua vĩnh viễn. Cùng transaction thì hoặc cả hai, hoặc không gì cả. Khi read model ở hệ khác (Elasticsearch) không chung transaction được, handler phải **idempotent**: ví dụ ghi đè document theo id thay vì cộng dồn, hoặc lưu `last_applied_version` vào chính document và bỏ qua event cũ hơn.

**Bẫy khoảng trống vị trí.** `BIGSERIAL` cấp số lúc `INSERT`, nhưng transaction commit theo thứ tự khác. Xem diễn biến:
:::
:::en
## 5. Projections: building read models from events

A **projection** is a process that reads events in global position order and updates a read model. For example one projection listens to `OrderPlaced`, `OrderShipped`, `OrderCancelled` to maintain a flat `order_list_view` table; another sums revenue per day.

The loop of a projection worker:
1. Read its checkpoint (say 1200) from a `projection_checkpoints` table.
2. Fetch a batch `WHERE global_position > 1200 ORDER BY global_position LIMIT 500`.
3. For each event, call the matching handler to update the read model. Irrelevant events are skipped.
4. Write the new checkpoint (the position of the batch's last event) **in the same transaction** as the read model updates, then commit.
5. If the batch was empty, wait (poll every few hundred milliseconds, or `LISTEN/NOTIFY`), then go back to step 2.

Why must step 4 be the same transaction? If the read model update commits first and the worker crashes before saving the checkpoint, next time it reprocesses the batch: revenue is counted twice. If the checkpoint is saved first and then it crashes, those events are skipped forever. In one transaction it's all or nothing. When the read model lives in another system (Elasticsearch) and can't share the transaction, handlers must be **idempotent**: e.g. overwrite the document by id instead of incrementing, or store `last_applied_version` in the document itself and skip older events.

**The position-gap trap.** `BIGSERIAL` assigns the number at `INSERT` time, but transactions commit in a different order. Watch what happens:
:::

| Thời điểm / Time | Transaction T1 | Transaction T2 | Projection (checkpoint) | Thấy được / Visible |
|---|---|---|---|---|
| t1 | INSERT, nhận position 101 / gets 101 | | 100 | ..100 |
| t2 | (còn đang chạy / still running) | INSERT, nhận 102 / gets 102 | 100 | ..100 |
| t3 | | COMMIT | 100 | ..100, 102 |
| t4 | | | đọc > 100, thấy 102, checkpoint = 102 / reads > 100, sees 102 | ..100, 102 |
| t5 | COMMIT | | 102 | ..102 |
| t6 | | | đọc > 102: **101 bị bỏ sót mãi mãi** / **101 is skipped forever** | |

:::vi
Projection không bao giờ quay lại vị trí 101. Bug này không xảy ra trong test (ít đồng thời) mà xảy ra dưới tải thật, và rất khó phát hiện vì chỉ lâu lâu mất một event. Các hướng xử lý:
- **Tuần tự hóa việc append** (ví dụ một advisory lock toàn cục khi ghi) để số được cấp và commit đúng thứ tự. Đơn giản nhưng giới hạn throughput ghi.
- **Chỉ đọc tới vùng "an toàn"**: chỉ xử lý những vị trí nhỏ hơn mọi transaction ghi còn đang chạy. Trong PostgreSQL có thể lưu transaction id cùng event và so với snapshot hiện tại; nhiều thư viện event store trên PostgreSQL làm theo hướng này.
- **Lùi một khoảng thời gian**: chỉ đọc event cũ hơn vài giây. Dễ làm nhưng chỉ là phỏng đoán; một transaction treo lâu hơn khoảng đó vẫn bị bỏ sót.
- Dùng event store chuyên dụng (như EventStoreDB) vốn đảm bảo thứ tự toàn cục khi đọc.

**Theo dõi độ trễ projection**: khoảng cách giữa global position mới nhất và checkpoint, tính bằng số event và bằng thời gian, là chỉ số cần alert. Projection chết im lặng đồng nghĩa màn hình hiển thị dữ liệu đông cứng.
:::
:::en
The projection never goes back to position 101. This bug doesn't show up in tests (little concurrency) but does under real load, and it's hard to spot because only an occasional event goes missing. Ways to handle it:
- **Serialize appends** (e.g. a global advisory lock on write) so numbers are assigned and committed in order. Simple but caps write throughput.
- **Only read up to the "safe" zone**: process only positions lower than every still-running write transaction. In PostgreSQL you can store the transaction id with each event and compare against the current snapshot; several PostgreSQL-based event store libraries take this approach.
- **Lag behind by a time window**: only read events older than a few seconds. Easy but a guess; a transaction that hangs longer than the window is still skipped.
- Use a dedicated event store (such as EventStoreDB) that guarantees global order on read.

**Monitor projection lag**: the gap between the latest global position and the checkpoint, in events and in time, is a metric to alert on. A projection that dies silently means screens showing frozen data.
:::

```ts
// Projection worker: apply a batch and advance the checkpoint atomically
async function runOnce(name: string, handlers: Record<string, (tx: any, e: any) => Promise<void>>) {
  const tx = await db.connect()
  try {
    await tx.query('BEGIN')
    const { rows: [cp] } = await tx.query(
      'SELECT position FROM projection_checkpoints WHERE name = $1 FOR UPDATE', [name],
    )
    const { rows: events } = await tx.query(
      'SELECT global_position, stream_id, version, type, data FROM events WHERE global_position > $1 ORDER BY global_position LIMIT 500',
      [cp.position],
    )
    for (const e of events) await handlers[e.type]?.(tx, e)   // unknown types are skipped
    if (events.length) {
      await tx.query('UPDATE projection_checkpoints SET position = $1 WHERE name = $2',
        [events[events.length - 1].global_position, name])
    }
    await tx.query('COMMIT')                                   // read model + checkpoint together
    return events.length
  } catch (err) {
    await tx.query('ROLLBACK')
    throw err
  } finally {
    tx.release()
  }
}

const orderListHandlers = {
  OrderPlaced: (tx: any, e: any) => tx.query(
    `INSERT INTO order_list_view (order_id, status, total) VALUES ($1, 'PLACED', $2)
     ON CONFLICT (order_id) DO NOTHING`, [e.data.orderId, e.data.total]),   // idempotent
  OrderShipped: (tx: any, e: any) => tx.query(
    `UPDATE order_list_view SET status = 'SHIPPED' WHERE order_id = $1`, [e.stream_id.slice(6)]),
}
```

:::vi
## 6. Snapshot: khi stream quá dài

Một tài khoản ngân hàng có thể có hàng chục nghìn event. Nạp và fold toàn bộ cho mỗi command thì chậm dần theo thời gian. **Snapshot** là bản lưu trạng thái tại một version:

1. Định kỳ (ví dụ cứ mỗi 500 event, hoặc bằng một tiến trình nền), lưu `(stream_id, version = 10000, state)` vào bảng snapshot.
2. Khi load: đọc snapshot mới nhất (version 10000), rồi chỉ đọc event `WHERE version > 10000`.
3. Fold các event còn lại lên trạng thái của snapshot. Expected version vẫn là version của event cuối cùng, không phải của snapshot.

Snapshot chỉ là **cache**: có thể xóa và dựng lại bất cứ lúc nào từ event. Khi hàm `evolve` hoặc hình dạng state thay đổi, snapshot cũ phải bị vô hiệu (lưu kèm số version của schema snapshot, không khớp thì bỏ qua và fold từ đầu). Trước khi thêm snapshot, hãy tự hỏi stream có thật sự dài không: nếu một đơn hàng chỉ có chừng chục event thì snapshot chỉ thêm độ phức tạp. Stream dài bất thường thường là dấu hiệu aggregate được chia sai.
:::
:::en
## 6. Snapshots: when a stream gets too long

A bank account may have tens of thousands of events. Loading and folding them all for every command gets slower over time. A **snapshot** is a saved state at a given version:

1. Periodically (say every 500 events, or from a background process), save `(stream_id, version = 10000, state)` to a snapshot table.
2. On load: read the latest snapshot (version 10000), then only read events `WHERE version > 10000`.
3. Fold the remaining events onto the snapshot's state. The expected version is still the last event's version, not the snapshot's.

A snapshot is only a **cache**: it can be deleted and rebuilt from events at any time. When `evolve` or the state's shape changes, old snapshots must be invalidated (store a snapshot schema version with it; if it doesn't match, ignore it and fold from scratch). Before adding snapshots, ask whether streams are really long: if an order has a dozen events, snapshots only add complexity. An unusually long stream is often a sign the aggregate boundary is wrong.
:::

:::vi
## 7. Eventual consistency phía đọc và rebuild read model

**Đọc ngay sau khi ghi.** Command thành công lúc t, projection cập nhật read model lúc t + vài chục mili-giây (hoặc lâu hơn nếu đang tụt). Trong khoảng đó, query trả dữ liệu cũ. Các cách xử lý, tương tự read-your-writes ở bài [Replication](#/backend/senior/consistency-replication):
- Command trả về version mới (hoặc global position); UI cập nhật lạc quan mà không đọc lại ngay.
- API đọc nhận tham số "tối thiểu position X" và chờ ngắn cho tới khi checkpoint của projection vượt X, quá thời gian thì báo "đang cập nhật".
- Với màn hình chi tiết của chính aggregate vừa sửa, dựng trạng thái từ write model (load + fold) thay vì đọc projection.

**Rebuild.** Muốn thêm một màn hình mới, hay sửa bug khiến read model sai? Replay toàn bộ event từ đầu vào một read model mới. Đây là siêu năng lực lớn nhất của event sourcing: dữ liệu quá khứ không bao giờ mất, nên mọi cách nhìn mới đều dựng được. Nhưng với hàng trăm triệu event, rebuild mất hàng giờ, nên không được xóa bảng đang phục vụ. Quy trình kiểu blue-green:

1. Tạo bảng mới `order_list_view_v2` và checkpoint mới bằng 0.
2. Chạy projection v2 song song với v1, đọc từ đầu. v1 vẫn phục vụ người dùng.
3. Chờ v2 bắt kịp (độ trễ gần 0), so sánh mẫu dữ liệu giữa hai bảng.
4. Chuyển query sang v2 (đổi tên bảng, view, hoặc cờ cấu hình).
5. Giữ v1 một thời gian để quay lui, sau đó dừng và xóa.
:::
:::en
## 7. Read-side eventual consistency and rebuilding read models

**Reading right after writing.** A command succeeds at t, the projection updates the read model at t + a few tens of milliseconds (or longer if it's behind). In between, queries return stale data. Ways to handle it, similar to read-your-writes in [Replication](#/backend/senior/consistency-replication):
- The command returns the new version (or global position); the UI updates optimistically without re-reading immediately.
- The read API accepts a "minimum position X" parameter and waits briefly until the projection's checkpoint passes X, reporting "updating" on timeout.
- For the detail screen of the aggregate just changed, build the state from the write model (load + fold) instead of reading the projection.

**Rebuilding.** Want a new screen, or to fix a bug that made a read model wrong? Replay all events from the start into a new read model. This is event sourcing's biggest superpower: past data is never lost, so any new view can be built. But with hundreds of millions of events a rebuild takes hours, so you mustn't drop the table that's serving traffic. A blue-green style procedure:

1. Create a new table `order_list_view_v2` and a new checkpoint at 0.
2. Run projection v2 alongside v1, reading from the start. v1 keeps serving users.
3. Wait for v2 to catch up (lag near 0), and compare samples between the two tables.
4. Switch queries to v2 (rename the table, a view, or a config flag).
5. Keep v1 for a while to allow rollback, then stop and drop it.
:::

```mermaid
stateDiagram-v2
    [*] --> Building: create v2 table, checkpoint 0
    Building --> CatchingUp: replaying history
    CatchingUp --> Verifying: lag near zero
    Verifying --> Building: mismatch found, fix and restart
    Verifying --> Live: switch queries to v2
    Live --> Retired: v1 stopped after rollback window
    Retired --> [*]
```

:::vi
## 8. Versioning event và phát event ra ngoài

**Schema evolution.** Event bất biến và tồn tại mãi. Khi cấu trúc `OrderPlaced` thay đổi (ví dụ `total` thành `{ amount, currency }`), code phải đọc được cả event viết năm năm trước. Các kỹ thuật theo thứ tự ưu tiên:
1. **Thay đổi tương thích**: chỉ thêm field tùy chọn có giá trị mặc định. Code cũ bỏ qua field mới, code mới dùng mặc định khi thiếu. Không cần version mới.
2. **Upcasting**: lưu số version schema trong metadata. Khi đọc, một chuỗi hàm chuyển event v1 → v2 → v3 trước khi đưa vào `evolve` hay projection. Dữ liệu trên đĩa không đổi; chỉ cách đọc đổi.
3. **Event type mới**: khi ý nghĩa nghiệp vụ đổi hẳn, tạo type mới thay vì nhồi vào type cũ.
4. **Copy-transform**: ghi toàn bộ store sang store mới đã chuyển đổi. Tốn kém, rủi ro, chỉ dùng khi không còn cách nào.

**Domain event và integration event.** Domain event là chi tiết nội bộ của một service, thay đổi cùng code của nó. Integration event là **hợp đồng công khai** cho service khác, phải ổn định và có versioning như API. Đừng công bố thẳng event nội bộ ra ngoài, vì như vậy mọi thay đổi nội bộ thành breaking change cho người khác. Thường có một projection đặc biệt dịch domain event thành integration event và đẩy ra broker. Việc đẩy này phải tin cậy: đọc từ event store theo checkpoint (chính event store đóng vai trò outbox), không phải "ghi DB xong rồi gọi Kafka" vì bước sau có thể thất bại (xem [Saga và outbox](#/backend/senior/distributed-transactions)).
:::
:::en
## 8. Event versioning and publishing events outward

**Schema evolution.** Events are immutable and live forever. When `OrderPlaced` changes shape (say `total` becomes `{ amount, currency }`), code must read events written five years ago. Techniques in order of preference:
1. **Compatible changes**: only add optional fields with defaults. Old code ignores the new field, new code uses the default when it's missing. No new version needed.
2. **Upcasting**: store a schema version in the metadata. On read, a chain of functions converts v1 → v2 → v3 before passing the event to `evolve` or a projection. Data on disk doesn't change; only how it's read does.
3. **A new event type**: when the business meaning changes entirely, create a new type instead of cramming it into the old one.
4. **Copy-transform**: rewrite the whole store into a new, converted store. Costly and risky; only when nothing else works.

**Domain events vs integration events.** A domain event is an internal detail of one service and changes with its code. An integration event is a **public contract** for other services and must be stable and versioned like an API. Don't publish internal events directly, or every internal change becomes a breaking change for others. Usually a dedicated projection translates domain events into integration events and pushes them to a broker. That push must be reliable: read from the event store by checkpoint (the event store itself acts as the outbox), not "write to the DB then call Kafka", because the second step can fail (see [Saga and outbox](#/backend/senior/distributed-transactions)).
:::

```ts
// Upcasting: convert old event shapes on read; stored data never changes
type Raw = { type: string; data: any; metadata: { schemaVersion?: number } }

const upcasters: Record<string, Record<number, (d: any) => any>> = {
  OrderPlaced: {
    1: (d) => ({ ...d, total: { amount: d.total, currency: 'VND' } }), // v1 -> v2
  },
}

function upcast(e: Raw): Raw {
  let v = e.metadata.schemaVersion ?? 1
  let data = e.data
  while (upcasters[e.type]?.[v]) {
    data = upcasters[e.type][v](data)
    v++
  }
  return { ...e, data, metadata: { ...e.metadata, schemaVersion: v } }
}
```

:::vi
## 9. Cái giá và khi nào nên dùng

Event sourcing **phù hợp** khi:
- Lịch sử là yêu cầu nghiệp vụ: audit, kế toán, ngân hàng, bảo hiểm, quản lý kho, đặt chỗ.
- Cần trả lời câu hỏi theo thời gian: "số dư ngày 1/3 là bao nhiêu?", "bao nhiêu khách bỏ giỏ sau khi đổi địa chỉ?".
- Cần nhiều read model khác nhau từ cùng một dữ liệu, và sẽ thêm read model mới về sau.

Event sourcing **không phù hợp** khi: ứng dụng CRUD đơn giản, team chưa quen, hoặc miền nghiệp vụ không quan tâm lịch sử. Áp dụng cho toàn hệ thống thường là sai; áp dụng cho một hoặc vài bounded context cần nó.

Cái giá thực tế:
- **Schema evolution** như phần 8, mãi mãi.
- **Xóa dữ liệu cá nhân** (GDPR): event không được xóa. Kỹ thuật phổ biến là **crypto-shredding**: mã hóa dữ liệu cá nhân bằng khóa riêng cho từng người, khi cần xóa thì hủy khóa; hoặc chỉ lưu tham chiếu tới một store cá nhân có thể xóa.
- **Không query trực tiếp được**: mọi câu hỏi mới phải qua một projection mới.
- **Eventual consistency** giữa write và read model, với mọi hệ quả UX.
- **Vận hành**: projection chết, tụt, rebuild lâu, bẫy khoảng trống vị trí.
- **Event thiết kế sai** (quá kỹ thuật, hoặc quá thô) rất khó sửa về sau, vì không sửa được dữ liệu cũ.
:::
:::en
## 9. Costs and when to use it

Event sourcing **fits** when:
- History is a business requirement: audit, accounting, banking, insurance, inventory, booking.
- You need time-based questions: "what was the balance on March 1?", "how many customers abandoned the cart after changing address?".
- You need many different read models from the same data, and will add new ones later.

Event sourcing **doesn't fit** simple CRUD apps, teams new to it, or domains that don't care about history. Applying it to a whole system is usually wrong; apply it to the one or few bounded contexts that need it.

Real costs:
- **Schema evolution** as in section 8, forever.
- **Erasing personal data** (GDPR): events can't be deleted. A common technique is **crypto-shredding**: encrypt personal data with a per-person key and destroy the key to erase; or store only a reference to a deletable personal-data store.
- **No direct querying**: every new question needs a new projection.
- **Eventual consistency** between write and read models, with all its UX consequences.
- **Operations**: dead projections, lagging projections, long rebuilds, the position-gap trap.
- **Badly designed events** (too technical, or too coarse) are very hard to fix later, because old data can't be changed.
:::

:::vi
## 10. Lỗi hay gặp

- **Nhầm event sourcing với event-driven architecture**: phát event giữa các service không có nghĩa là đang event sourcing. Event sourcing là cách *lưu trữ* trạng thái.
- **Dùng Kafka làm event store chính** mà không cân nhắc: Kafka không hỗ trợ tốt việc đọc mọi event của một aggregate cụ thể hay append có điều kiện theo expected version. Kafka hợp vai trò phân phối event hơn là nguồn sự thật cho aggregate.
- **Event kiểu CRUD** (`OrderUpdated` chứa toàn bộ object): mất ý nghĩa nghiệp vụ, không khác gì lưu snapshot.
- **Logic nghiệp vụ trong `evolve`**: khiến event cũ không fold lại được khi quy tắc thay đổi.
- **Không có chiến lược versioning event** ngay từ đầu.
- **Đọc từ read model để kiểm tra quy tắc nghiệp vụ** khi ghi: read model có thể cũ; kiểm tra phải dựa trên write model.
- **Lưu checkpoint tách khỏi cập nhật read model**, gây xử lý trùng hoặc bỏ sót.
- **Aggregate quá lớn** (một stream cho cả cửa hàng): tranh chấp version liên tục và replay chậm.
:::
:::en
## 10. Common mistakes

- **Confusing event sourcing with event-driven architecture**: publishing events between services doesn't mean you're event sourcing. Event sourcing is a way to *store* state.
- **Using Kafka as the primary event store** without thinking it through: Kafka doesn't handle reading all events of one aggregate or conditional appends on expected version well. It fits event distribution better than being the source of truth for aggregates.
- **CRUD-style events** (`OrderUpdated` with the whole object): business meaning is lost; no different from storing snapshots.
- **Business logic inside `evolve`**: old events can no longer be folded when rules change.
- **No event versioning strategy** from day one.
- **Reading the read model to check business rules** on write: it may be stale; checks must use the write model.
- **Saving the checkpoint separately from read model updates**, causing double processing or skipped events.
- **Aggregates that are too big** (one stream for the whole shop): constant version conflicts and slow replays.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. CQRS có bắt buộc phải đi kèm event sourcing không? / Does CQRS require event sourcing?</summary>

:::vi
Không. CQRS chỉ là tách mô hình ghi và mô hình đọc; có thể làm trên cùng một database với bảng thường, read model là view hoặc bảng tổng hợp. Event sourcing thì gần như luôn cần CQRS, vì event store chỉ đọc tốt theo stream id hoặc theo vị trí, rất khó query kiểu "đơn hàng đang chờ giao ở Hà Nội", nên phải có projection làm read model. Tức là event sourcing kéo theo CQRS, nhưng không có chiều ngược lại.
:::
:::en
No. CQRS is just separating the write and read models; it works on a single database with ordinary tables, the read model being a view or summary table. Event sourcing almost always needs CQRS, because an event store only reads well by stream id or by position and can't easily answer "orders awaiting shipment in Hanoi", so projections must serve as read models. Event sourcing implies CQRS, not the other way round.
:::

</details>

<details>
<summary>Q2. Hai request cùng sửa một aggregate. Event store đảm bảo đúng đắn thế nào? / Two requests modify the same aggregate. How does the event store keep it correct?</summary>

:::vi
Bằng optimistic concurrency. Mỗi handler nạp stream, ghi nhớ version cuối đã đọc làm expected version, quyết định, rồi append event mới với version bằng expected cộng một. Store chỉ chấp nhận nếu stream vẫn ở expected version; trong PostgreSQL việc này do ràng buộc duy nhất trên `(stream_id, version)` đảm nhận. Handler đến sau nhận lỗi xung đột, nạp lại trạng thái mới, quyết định lại: có thể vẫn hợp lệ và thử lại, hoặc bị từ chối vì quy tắc nghiệp vụ, như không hủy được đơn vừa giao. Không cần khóa khi đọc; muốn ít xung đột thì giữ aggregate nhỏ.
:::
:::en
With optimistic concurrency. Each handler loads the stream, remembers the last version read as the expected version, decides, then appends the new event at expected plus one. The store only accepts it if the stream is still at the expected version; in PostgreSQL a unique constraint on `(stream_id, version)` enforces this. The later handler gets a conflict, reloads the new state and decides again: it may still be valid and retry, or be rejected by a business rule, like not cancelling an order that just shipped. No locks during reads; to reduce conflicts keep aggregates small.
:::

</details>

<details>
<summary>Q3. Làm sao sửa cấu trúc một event đã có hàng triệu bản ghi? / How do you change the shape of an event with millions of stored instances?</summary>

:::vi
Không sửa event đã lưu. Nếu thay đổi tương thích, như thêm field tùy chọn có mặc định, thì không cần version mới. Nếu không, tôi lưu số version schema trong metadata và dùng upcasting: khi đọc event version cũ, một chuỗi hàm chuyển nó sang dạng mới trước khi đưa vào aggregate hoặc projection. Nếu ý nghĩa nghiệp vụ đổi hẳn thì tạo event type mới. Chỉ trường hợp cực đoan mới dùng copy-transform sang store mới, vì tốn kém và rủi ro. Snapshot cũ phải bị vô hiệu khi hình dạng state thay đổi.
:::
:::en
I don't modify stored events. If the change is compatible, like adding an optional field with a default, no new version is needed. Otherwise I store a schema version in metadata and use upcasting: when reading an old-version event, a chain of functions converts it to the new shape before it reaches the aggregate or a projection. If the business meaning changes entirely, I create a new event type. Only in extreme cases would I copy-transform into a new store, since it's costly and risky. Old snapshots must be invalidated when the state shape changes.
:::

</details>

<details>
<summary>Q4. Projection thỉnh thoảng bỏ sót event dưới tải cao. Bạn nghi gì? / A projection occasionally misses events under high load. What do you suspect?</summary>

:::vi
Tôi nghi bẫy khoảng trống vị trí: global position cấp bằng sequence lúc insert, nhưng transaction commit không theo thứ tự đó. Projection đọc thấy vị trí 102 đã commit, đẩy checkpoint lên 102, trong khi transaction giữ vị trí 101 commit muộn hơn và bị bỏ qua mãi mãi. Cách sửa: tuần tự hóa append, hoặc chỉ đọc các vị trí nhỏ hơn mọi transaction ghi còn đang chạy, hoặc dùng event store đảm bảo thứ tự. Tôi cũng kiểm tra checkpoint có được lưu cùng transaction với read model không, vì lưu tách rời cũng gây bỏ sót khi crash.
:::
:::en
I'd suspect the position-gap trap: the global position comes from a sequence at insert time, but transactions don't commit in that order. The projection sees position 102 committed, advances its checkpoint to 102, while the transaction holding 101 commits later and is skipped forever. Fixes: serialize appends, or only read positions below every still-running write transaction, or use an event store that guarantees ordering. I'd also check whether the checkpoint is saved in the same transaction as the read model, since saving them separately also loses events on crash.
:::

</details>

<details>
<summary>Q5. User đổi địa chỉ rồi thấy địa chỉ cũ trên trang danh sách. Xử lý thế nào? / A user changes their address and sees the old one on the list page. How do you handle it?</summary>

:::vi
Đó là độ trễ của projection. Các cách: command trả về version hoặc position mới và UI cập nhật lạc quan thay vì đọc lại ngay; API đọc nhận tham số "tối thiểu position X" và chờ ngắn cho projection bắt kịp; hoặc với màn hình chi tiết của chính aggregate đó, dựng trạng thái từ write model. Đồng thời tôi theo dõi độ trễ projection, vì bình thường nó chỉ vài chục mili-giây; nếu user thấy dữ liệu cũ hàng phút thì projection đang có sự cố.
:::
:::en
That's projection lag. Options: the command returns the new version or position and the UI updates optimistically instead of re-reading; the read API accepts a "minimum position X" parameter and waits briefly for the projection to catch up; or, for that aggregate's own detail screen, build the state from the write model. I'd also monitor projection lag, since it's normally tens of milliseconds; if users see data minutes old, the projection is in trouble.
:::

</details>

<details>
<summary>Q6. Bạn có dùng event sourcing cho một trang blog CMS không? / Would you use event sourcing for a blog CMS?</summary>

:::vi
Gần như chắc chắn không. Blog là CRUD, lịch sử chỉnh sửa giải quyết được bằng bảng revision đơn giản. Event sourcing thêm event store, projection, versioning event, eventual consistency, mà không mang lại giá trị nghiệp vụ tương xứng. Tôi chỉ cân nhắc nó cho phần nào lịch sử thực sự là nghiệp vụ cốt lõi, như sổ cái thanh toán hoặc quy trình duyệt có yêu cầu audit.
:::
:::en
Almost certainly not. A blog is CRUD; edit history is solved with a simple revisions table. Event sourcing adds an event store, projections, event versioning and eventual consistency without matching business value. I'd only consider it for parts where history is genuinely core to the business, like a payment ledger or an approval workflow with audit requirements.
:::

</details>

:::vi
## 12. Tóm tắt

- CQRS tách mô hình ghi và đọc; mức nhẹ (tách code, cùng database) đủ cho đa số dự án.
- Event sourcing lưu chuỗi event bất biến; trạng thái = fold các event bằng hàm `evolve` thuần.
- Command: load → fold → decide → append kèm expected version; ràng buộc duy nhất `(stream_id, version)` phát hiện ghi đồng thời.
- Projection đọc theo global position, lưu checkpoint cùng transaction với read model, handler idempotent; cẩn thận bẫy khoảng trống vị trí.
- Snapshot chỉ là cache; rebuild read model theo kiểu blue-green.
- Cái giá: versioning event mãi mãi, xóa dữ liệu cá nhân, eventual consistency, vận hành projection. Chỉ dùng cho bounded context mà lịch sử là nghiệp vụ cốt lõi.
:::
:::en
## 12. Summary

- CQRS separates write and read models; the light level (split code, same database) is enough for most projects.
- Event sourcing stores an immutable event stream; state = fold of the events with a pure `evolve` function.
- Command: load → fold → decide → append with expected version; a unique `(stream_id, version)` constraint detects concurrent writes.
- Projections read by global position, save the checkpoint in the same transaction as the read model, and use idempotent handlers; beware the position-gap trap.
- Snapshots are only a cache; rebuild read models blue-green style.
- Costs: event versioning forever, erasing personal data, eventual consistency, operating projections. Use it only for bounded contexts where history is core business.
:::
