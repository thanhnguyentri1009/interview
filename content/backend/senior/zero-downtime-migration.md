---
title_vi: Migration schema không downtime
title_en: Zero-downtime schema migrations
summary_vi: Một câu ALTER TABLE tưởng vô hại có thể khóa bảng và làm sập production trong vài giây. Bài này mổ xẻ các mức lock và hàng đợi lock của PostgreSQL, metadata lock của MySQL, từng giai đoạn của expand/contract khi chạy song song với rolling deploy, CREATE INDEX CONCURRENTLY hoạt động bên trong ra sao, cách gh-ost/pt-osc chép bảng, backfill an toàn và quy trình đổi tên cột, đổi kiểu dữ liệu khi hệ thống vẫn đang chạy.
summary_en: An innocent-looking ALTER TABLE can lock a table and take production down within seconds. This article takes apart PostgreSQL lock modes and the lock queue, MySQL metadata locks, every phase of expand/contract running alongside a rolling deploy, how CREATE INDEX CONCURRENTLY works inside, how gh-ost and pt-osc copy tables, safe backfills, and how to rename columns or change types while the system keeps running.
tags: database, migration, postgresql, mysql, devops, interview
---

:::vi
## 1. Vấn đề: migration và deploy không xảy ra cùng một lúc

Với downtime, migration rất dễ: dừng app, chạy `ALTER TABLE`, deploy code mới, bật lại. Với hệ thống phải chạy 24/7, có hai khó khăn:

**1. Code cũ và code mới chạy song song.** Rolling deploy thay từng instance một; trong vài phút, có instance chạy code cũ, có instance chạy code mới, và tất cả dùng chung một schema. Nếu migration đổi tên cột `name` thành `full_name`, code cũ đang chạy sẽ lỗi ngay lập tức. Nếu phải rollback code, schema cũng phải tương thích với code cũ. Quy tắc vàng: **mọi trạng thái schema phải tương thích với cả phiên bản code đang chạy và phiên bản sắp chạy.**

**2. DDL cần lock.** Nhiều lệnh `ALTER TABLE` cần lock độc quyền trên bảng. Nếu lệnh đó phải viết lại toàn bộ bảng 200 triệu dòng, bảng bị khóa hàng chục phút. Tệ hơn, kể cả lệnh chỉ cần lock trong một mili-giây cũng có thể gây sập, vì cơ chế **hàng đợi lock** (phần 3).

Hai khó khăn này độc lập với nhau. Một lệnh có thể an toàn về lock nhưng phá vỡ tương thích (`RENAME COLUMN` chạy trong tích tắc nhưng làm vỡ code cũ). Ngược lại, một lệnh hoàn toàn tương thích có thể giết database (`CREATE INDEX` không `CONCURRENTLY` trên bảng lớn chặn ghi trong nhiều phút). Vì vậy với mỗi migration cần trả lời hai câu hỏi riêng: "code nào đang chạy khi lệnh này chạy, và nó có còn chạy được không?" và "lệnh này lấy lock gì, giữ bao lâu, và chờ bao lâu?".

Mọi kỹ thuật trong bài phục vụ hai mục tiêu: tách thay đổi thành các bước tương thích ngược, và giữ mỗi lần giữ lock thật ngắn. Nền tảng về công cụ migration ở bài [ORM và migration](#/backend/junior/orm); về lock nói chung ở bài [Isolation level và locking](#/backend/middle/isolation-levels).
:::
:::en
## 1. The problem: migrations and deploys don't happen at the same instant

With downtime, migrations are easy: stop the app, run `ALTER TABLE`, deploy new code, start again. For a system that must run 24/7, two things get hard:

**1. Old and new code run side by side.** A rolling deploy replaces instances one at a time; for several minutes some run old code, some run new code, all against one schema. If a migration renames `name` to `full_name`, the old code still running breaks instantly. If you need to roll back the code, the schema must also work with the old code. The golden rule: **every schema state must be compatible with both the code version currently running and the one about to run.**

**2. DDL needs locks.** Many `ALTER TABLE` statements need an exclusive lock on the table. If the statement rewrites a 200-million-row table, the table is locked for tens of minutes. Worse, even a statement that needs the lock for a millisecond can cause an outage, because of the **lock queue** (section 3).

These two problems are independent. A statement can be lock-safe but break compatibility (`RENAME COLUMN` runs in an instant but breaks old code). Conversely, a perfectly compatible statement can kill the database (`CREATE INDEX` without `CONCURRENTLY` on a big table blocks writes for minutes). So for every migration ask two separate questions: "which code is running while this executes, and does it still work?" and "which lock does this take, for how long, and how long might it wait?".

Every technique in this article serves two goals: split changes into backward-compatible steps, and keep every lock hold very short. Migration tooling basics are in [ORMs and migrations](#/backend/junior/orm); locking in general is in [Isolation levels and locking](#/backend/middle/isolation-levels).
:::

:::vi
## 2. Expand / contract (parallel change) chạy cùng rolling deploy thế nào

Mô hình cốt lõi: thay vì một bước phá vỡ, chia thành ba giai đoạn, mỗi giai đoạn là một hoặc vài lần deploy riêng.

1. **Expand**: thêm cấu trúc mới **bên cạnh** cấu trúc cũ (cột mới, bảng mới, index mới). Không xóa, không đổi tên gì. Code cũ không bị ảnh hưởng vì nó không biết cột mới tồn tại.
2. **Migrate**: code mới ghi vào cả hai nơi (dual write), backfill dữ liệu cũ sang cấu trúc mới, rồi chuyển việc đọc sang cấu trúc mới. Mỗi bước được deploy và theo dõi riêng, có thể rollback.
3. **Contract**: khi chắc chắn không còn code nào dùng cấu trúc cũ, xóa nó đi.

Vì sao phải nhiều lần deploy mà không gộp lại? Hãy nhìn vào khoảnh khắc rolling deploy: luôn có **hai phiên bản code liền kề** cùng chạy (N và N+1). Mỗi trạng thái schema chỉ cần tương thích với đúng hai phiên bản đó. Nếu bạn nhảy từ "chỉ có `name`" sang "chỉ có `full_name`" trong một bước, không có phiên bản code nào chạy được với cả hai trạng thái. Chia nhỏ ra là để mỗi cặp (code N, code N+1) luôn có một schema chung chạy được.

Ví dụ đổi tên cột `users.name` thành `full_name`. Bảng dưới cho biết ở mỗi bước, schema trông thế nào, code làm gì, và code nào có thể đang chạy cùng lúc:
:::
:::en
## 2. Expand / contract (parallel change) alongside a rolling deploy

The core pattern: instead of one breaking step, three phases, each one or more separate deploys.

1. **Expand**: add the new structure **next to** the old one (new column, new table, new index). Nothing is dropped or renamed. Old code is unaffected because it doesn't know the new column exists.
2. **Migrate**: new code writes to both places (dual write), old data is backfilled into the new structure, then reads switch to it. Each step is deployed and watched separately, and can be rolled back.
3. **Contract**: once you're certain no code uses the old structure, remove it.

Why several deploys rather than one? Look at the moment of a rolling deploy: there are always **two adjacent code versions** running together (N and N+1). Each schema state only needs to be compatible with those two versions. If you jump from "only `name`" to "only `full_name`" in one step, no code version can work with both states. Splitting it up guarantees that every pair (code N, code N+1) has a schema both can run against.

Example: renaming `users.name` to `full_name`. The table shows, for each step, what the schema looks like, what the code does, and which code might be running at the same time:
:::

| Bước / Step | Schema | Code mới / New code | Code có thể chạy song song / Code possibly running alongside |
|---|---|---|---|
| 1 Expand | `name` + `full_name` (nullable) | v1: không đổi / unchanged | v1 |
| 2 Dual write | như trên / same | v2: ghi cả hai, đọc `name` / write both, read `name` | v1, v2 |
| 3 Backfill (job) | `full_name` được điền dần / filled gradually | v2 | v2 |
| 4 Switch reads | (tùy chọn: NOT NULL an toàn / optional: safe NOT NULL) | v3: đọc `full_name`, ghi cả hai / read `full_name`, write both | v2, v3 |
| 5 Stop old writes | như trên / same | v4: chỉ dùng `full_name`, bỏ `name` khỏi model / only `full_name`, `name` removed from model | v3, v4 |
| 6 Contract | chỉ `full_name` / only `full_name` | v4 | v4 |

:::vi
Đọc bảng theo cột cuối để thấy vì sao từng bước an toàn:

- **Bước 2 (v1 và v2 cùng chạy):** v1 chỉ ghi `name`, nên những dòng v1 ghi trong lúc deploy sẽ có `full_name` rỗng hoặc cũ. Đây là lý do backfill phải chạy **sau** khi v2 đã thay hết v1, và vì sao backfill phải idempotent (có thể chạy lại để vá các dòng này).
- **Bước 4 (v2 và v3 cùng chạy):** cả hai đều ghi hai cột, nên dữ liệu luôn khớp dù request rơi vào instance nào. Nếu v3 lỗi, rollback về v2 không mất gì.
- **Bước 5 (v3 và v4 cùng chạy):** v4 ngừng ghi `name`. v3 vẫn đọc `full_name` nên không bị ảnh hưởng. Nhưng rollback từ v4 về v2 **không còn an toàn** (v2 đọc `name`, mà `name` đã cũ). Đây là điểm không quay lại, nên chỉ làm bước 5 khi v3 đã ổn định.
- **Bước 6:** chỉ chạy khi v4 đã chạy hết và không còn job, script, báo cáo hay service khác đọc `name`. Hãy tìm trong log query (`pg_stat_statements`) trước khi xóa.

Sơ đồ dưới đây vẽ các giai đoạn như một máy trạng thái, kèm hướng rollback an toàn.

Một lựa chọn khác cho bước dual write là dùng trigger trong database để đồng bộ hai cột, giúp không phải sửa code ở mọi chỗ ghi và bao luôn các script ghi thẳng vào database, đổi lại logic ẩn trong database và thêm chi phí cho mỗi lần ghi.

Lưu ý ORM: nhiều ORM liệt kê mọi cột trong `SELECT`/`INSERT`. Xóa cột khi code cũ vẫn tham chiếu nó (dù chỉ trong model) là gây lỗi. Vì vậy bước 5 phải gỡ cột khỏi model **trước** bước contract (một số ORM hỗ trợ đánh dấu cột "ignored"). Tương tự với `SELECT *` kèm cache prepared statement: một số driver lỗi khi số cột trả về thay đổi giữa chừng.
:::
:::en
Read the table by its last column to see why each step is safe:

- **Step 2 (v1 and v2 together):** v1 only writes `name`, so rows v1 writes during the deploy have an empty or stale `full_name`. That's why the backfill must run **after** v2 has fully replaced v1, and why it must be idempotent (rerunnable to patch those rows).
- **Step 4 (v2 and v3 together):** both write both columns, so the data agrees no matter which instance serves the request. If v3 misbehaves, rolling back to v2 loses nothing.
- **Step 5 (v3 and v4 together):** v4 stops writing `name`. v3 still reads `full_name`, so it's unaffected. But rolling back from v4 to v2 is **no longer safe** (v2 reads `name`, which is now stale). This is the point of no return, so only take step 5 once v3 is stable.
- **Step 6:** only run it once v4 is everywhere and no job, script, report or other service reads `name`. Check the query log (`pg_stat_statements`) before dropping.

The diagram below draws the phases as a state machine, with the safe rollback directions.

An alternative for the dual-write step is a database trigger that keeps both columns in sync, sparing you from touching every write path in code and also covering scripts that write directly to the database, at the cost of logic hidden in the database and extra cost on every write.

ORM caveat: many ORMs list every column in `SELECT`/`INSERT`. Dropping a column while old code still references it (even only in the model) causes errors. So step 5 must remove the column from the model **before** the contract step (some ORMs support marking a column "ignored"). The same applies to `SELECT *` with cached prepared statements: some drivers fail when the number of returned columns changes underneath them.
:::

```mermaid
stateDiagram-v2
    [*] --> OldOnly: "schema has name"
    OldOnly --> Expanded: "ADD COLUMN full_name (nullable)"
    Expanded --> DualWrite: "deploy v2 writes both"
    DualWrite --> Backfilled: "batch job fills full_name"
    Backfilled --> ReadNew: "deploy v3 reads full_name"
    ReadNew --> NewWritesOnly: "deploy v4 stops writing name"
    NewWritesOnly --> Contracted: "DROP COLUMN name"
    Contracted --> [*]
    DualWrite --> Expanded: "rollback to v1 is safe"
    ReadNew --> DualWrite: "rollback to v2 is safe"
    note right of NewWritesOnly
        Point of no return
        name is now stale
    end note
```

:::vi
## 3. Lock trong PostgreSQL và cái bẫy hàng đợi lock

**Các mức lock trên bảng.** PostgreSQL có tám mức lock cấp bảng. Không cần thuộc hết, nhưng cần biết những mức hay gặp và chúng xung đột với gì:

| Mức lock / Lock mode | Ai lấy / Taken by | Chặn / Blocks |
|---|---|---|
| ACCESS SHARE | `SELECT` | chỉ ACCESS EXCLUSIVE / only ACCESS EXCLUSIVE |
| ROW EXCLUSIVE | `INSERT`, `UPDATE`, `DELETE` | SHARE trở lên, ví dụ `CREATE INDEX` thường / SHARE and above, e.g. plain `CREATE INDEX` |
| SHARE UPDATE EXCLUSIVE | `VACUUM`, `CREATE INDEX CONCURRENTLY`, `VALIDATE CONSTRAINT` | DDL khác và chính nó, **không** chặn đọc/ghi / other DDL and itself, **not** reads/writes |
| SHARE | `CREATE INDEX` (thường / plain) | ghi / writes |
| SHARE ROW EXCLUSIVE | `ADD FOREIGN KEY` (trên cả hai bảng / on both tables) | ghi / writes |
| ACCESS EXCLUSIVE | đa số `ALTER TABLE`, `DROP`, `TRUNCATE`, `VACUUM FULL` / most `ALTER TABLE` | mọi thứ, kể cả `SELECT` / everything, including `SELECT` |

Bảng này giải thích toàn bộ chiến lược ở các phần sau: ta cố biến thao tác cần ACCESS EXCLUSIVE kéo dài thành một thao tác ACCESS EXCLUSIVE **cực ngắn** cộng một thao tác dài dưới SHARE UPDATE EXCLUSIVE (không chặn ai).

**Hàng đợi lock.** Lock trong PostgreSQL được cấp theo thứ tự xếp hàng: một yêu cầu mới không chỉ phải tương thích với các lock **đang được giữ**, mà còn với các yêu cầu **đang chờ** phía trước nó. Thiết kế này tránh "chết đói" (một lệnh DDL không bao giờ lấy được lock vì luôn có `SELECT` mới chen vào), nhưng tạo ra một hiệu ứng rất nguy hiểm. Đi từng bước:

1. Một transaction dài đang chạy `SELECT` trên bảng `orders` (một báo cáo, hoặc một transaction bị bỏ quên ở trạng thái `idle in transaction`). Nó giữ ACCESS SHARE cho tới khi transaction kết thúc, không phải tới khi query xong.
2. Migration chạy `ALTER TABLE orders ADD COLUMN ...`, cần ACCESS EXCLUSIVE, xung đột với ACCESS SHARE, phải **xếp hàng chờ**.
3. Mọi query mới tới `orders`, kể cả `SELECT` đơn giản, xung đột với ACCESS EXCLUSIVE đang chờ, nên xếp hàng **sau** lệnh `ALTER`.
4. Mỗi query đang chờ giữ một connection. Connection pool của app cạn trong vài giây, request bắt đầu timeout, health check thất bại, load balancer rút instance ra.
5. Kết quả: bảng `orders` coi như bị khóa hoàn toàn chừng nào transaction dài còn chạy, dù bản thân lệnh `ALTER` chỉ cần vài mili-giây.

Dòng thời gian cụ thể (giả định app nhận khoảng 200 query/giây vào `orders`, pool 50 connection mỗi instance):
:::
:::en
## 3. PostgreSQL locks and the lock-queue trap

**Table-level lock modes.** PostgreSQL has eight table-level lock modes. You don't need all of them, but you do need the common ones and what they conflict with:

| Mức lock / Lock mode | Ai lấy / Taken by | Chặn / Blocks |
|---|---|---|
| ACCESS SHARE | `SELECT` | chỉ ACCESS EXCLUSIVE / only ACCESS EXCLUSIVE |
| ROW EXCLUSIVE | `INSERT`, `UPDATE`, `DELETE` | SHARE trở lên, ví dụ `CREATE INDEX` thường / SHARE and above, e.g. plain `CREATE INDEX` |
| SHARE UPDATE EXCLUSIVE | `VACUUM`, `CREATE INDEX CONCURRENTLY`, `VALIDATE CONSTRAINT` | DDL khác và chính nó, **không** chặn đọc/ghi / other DDL and itself, **not** reads/writes |
| SHARE | `CREATE INDEX` (thường / plain) | ghi / writes |
| SHARE ROW EXCLUSIVE | `ADD FOREIGN KEY` (trên cả hai bảng / on both tables) | ghi / writes |
| ACCESS EXCLUSIVE | đa số `ALTER TABLE`, `DROP`, `TRUNCATE`, `VACUUM FULL` / most `ALTER TABLE` | mọi thứ, kể cả `SELECT` / everything, including `SELECT` |

This table explains the whole strategy in the following sections: we try to turn a long operation under ACCESS EXCLUSIVE into a **very short** ACCESS EXCLUSIVE step plus a long step under SHARE UPDATE EXCLUSIVE (which blocks nobody).

**The lock queue.** PostgreSQL grants locks in queue order: a new request must be compatible not only with locks **currently held** but also with requests **already waiting** ahead of it. This prevents starvation (a DDL never getting its lock because new `SELECT`s keep slipping in), but it creates a very dangerous effect. Step by step:

1. A long transaction is running a `SELECT` on `orders` (a report, or a forgotten transaction sitting `idle in transaction`). It holds ACCESS SHARE until the transaction ends, not until the query ends.
2. The migration runs `ALTER TABLE orders ADD COLUMN ...`, needs ACCESS EXCLUSIVE, which conflicts with ACCESS SHARE, so it **queues**.
3. Every new query on `orders`, even a trivial `SELECT`, conflicts with the waiting ACCESS EXCLUSIVE, so it queues **behind** the `ALTER`.
4. Every waiting query holds a connection. The app's connection pool drains within seconds, requests start timing out, health checks fail, the load balancer pulls instances.
5. Result: `orders` is effectively fully locked for as long as the long transaction runs, even though the `ALTER` itself needs only milliseconds.

A concrete timeline (assuming the app sends about 200 queries/s to `orders`, with a pool of 50 connections per instance):
:::

| t | Sự kiện / Event | Hàng đợi lock trên `orders` / Lock queue on `orders` |
|---|---|---|
| 0s | Báo cáo bắt đầu transaction, `SELECT` (giữ ACCESS SHARE) / Report starts a transaction | giữ / held: report |
| 60s | `ALTER TABLE ... ADD COLUMN` | giữ: report · chờ / waiting: ALTER |
| 60.1s | 20 `SELECT` mới / 20 new `SELECT`s | chờ: ALTER, 20 query |
| 60.3s | Pool cạn, request timeout / Pool exhausted, requests time out | chờ: ALTER, ~60 query |
| 300s | Báo cáo commit / Report commits | ALTER chạy 5ms rồi nhả, hàng đợi xả / ALTER runs 5ms, queue drains |

:::vi
Với `lock_timeout = '3s'`, câu chuyện kết thúc ở giây 63: `ALTER` bỏ cuộc với lỗi, các query phía sau được cấp lock ngay, người dùng chỉ thấy vài giây chậm. Sơ đồ tuần tự dưới đây vẽ lại kịch bản và chỗ `lock_timeout` cắt nó.

Phòng chống, theo thứ tự quan trọng:
- **Luôn đặt `lock_timeout`** cho phiên migration (ví dụ 2–5 giây). Không lấy được lock thì lệnh thất bại nhanh và nhường đường; migration tool retry sau với backoff và jitter.
- **`statement_timeout`** để chặn lệnh vô tình chạy lâu (ví dụ bạn tưởng không viết lại bảng nhưng thực ra có).
- **Kiểm tra transaction dài trước khi migrate** bằng `pg_stat_activity`, và đặt `idle_in_transaction_session_timeout` cho app để transaction bị bỏ quên tự bị hủy.
- **Mỗi migration chỉ chạm một bảng và giữ transaction ngắn.** Nếu một transaction migration lấy ACCESS EXCLUSIVE trên bảng A rồi mới đi làm việc chậm với bảng B, bảng A bị khóa suốt thời gian đó, vì lock chỉ được nhả khi transaction commit.
:::
:::en
With `lock_timeout = '3s'`, the story ends at second 63: the `ALTER` gives up with an error, the queries behind it are granted immediately, and users see only a few seconds of slowness. The sequence diagram below replays the scenario and where `lock_timeout` cuts it short.

The defences, in order of importance:
- **Always set `lock_timeout`** for the migration session (say 2–5 seconds). If the lock can't be acquired, the statement fails fast and gets out of the way; the migration tool retries later with backoff and jitter.
- **`statement_timeout`** to stop anything unexpectedly long (e.g. you thought it wouldn't rewrite the table but it does).
- **Check for long transactions before migrating** via `pg_stat_activity`, and set `idle_in_transaction_session_timeout` for the app so forgotten transactions get killed.
- **Touch one table per migration and keep the transaction short.** If a migration transaction takes ACCESS EXCLUSIVE on table A and then does slow work on table B, table A stays locked the whole time, because locks are only released at commit.
:::

```mermaid
sequenceDiagram
    participant R as "Report txn"
    participant PG as "orders lock manager"
    participant M as "Migration"
    participant A as "App queries"
    R->>PG: ACCESS SHARE granted
    M->>PG: request ACCESS EXCLUSIVE
    PG-->>M: conflicts with report, wait in queue
    A->>PG: SELECT requests ACCESS SHARE
    PG-->>A: conflicts with waiting ALTER, queue behind it
    Note over A,PG: pool drains, app times out
    alt lock_timeout 3s set
        PG-->>M: lock_timeout error, leave queue
        PG-->>A: grant ACCESS SHARE, traffic recovers
        M->>M: sleep with backoff, retry later
    else no lock_timeout
        R->>PG: commit after minutes, release
        PG-->>M: grant, ALTER runs 5ms
        PG-->>A: queue drains after the outage
    end
```

```sql
-- Before migrating: anything long-running or idle in a transaction?
SELECT pid, state, now() - xact_start AS xact_age, left(query, 80) AS query
FROM pg_stat_activity
WHERE xact_start IS NOT NULL
ORDER BY xact_start
LIMIT 10;

-- Who is waiting on whom right now (useful while a migration is stuck)
SELECT pid, pg_blocking_pids(pid) AS blocked_by, wait_event_type, left(query, 60) AS query
FROM pg_stat_activity
WHERE cardinality(pg_blocking_pids(pid)) > 0;

-- Every migration session
SET lock_timeout = '3s';       -- fail fast instead of blocking everyone behind us
SET statement_timeout = '15s'; -- no surprise long rewrites

-- ✅ Fast: metadata-only change (PostgreSQL 11+ also for non-volatile defaults)
ALTER TABLE users ADD COLUMN full_name TEXT;
ALTER TABLE orders ADD COLUMN source TEXT NOT NULL DEFAULT 'web';

-- ❌ Rewrites the whole table under ACCESS EXCLUSIVE (volatile default)
-- ALTER TABLE orders ADD COLUMN token UUID DEFAULT gen_random_uuid();
```

:::vi
Vì sao `ADD COLUMN ... DEFAULT 'web'` nhanh từ PostgreSQL 11? Trước đó, PostgreSQL phải ghi giá trị mặc định vào mọi dòng hiện có, tức viết lại cả bảng. Từ bản 11, với default **không volatile** (một hằng số, hoặc biểu thức cho cùng kết quả cho mọi dòng), PostgreSQL chỉ lưu giá trị đó vào catalog. Khi đọc một dòng cũ không có cột này trên đĩa, nó trả giá trị lưu trong catalog. Với default volatile như `gen_random_uuid()`, mỗi dòng cần một giá trị khác nhau, nên không thể dùng mẹo này và bảng bị viết lại.

Retry khi gặp `lock_timeout` nên tự động hóa ngay trong migration runner. Đoạn code dưới đây chạy một câu DDL với lock timeout, và nếu lỗi là "không lấy được lock" (SQLSTATE `55P03`) thì chờ theo backoff có jitter rồi thử lại.
:::
:::en
Why is `ADD COLUMN ... DEFAULT 'web'` fast since PostgreSQL 11? Before that, PostgreSQL had to write the default into every existing row, i.e. rewrite the table. Since version 11, for a **non-volatile** default (a constant, or an expression giving the same result for every row), PostgreSQL just stores the value in the catalog. When it reads an old row that physically lacks the column, it returns the stored value. A volatile default like `gen_random_uuid()` needs a different value per row, so the trick can't apply and the table is rewritten.

Retrying on `lock_timeout` should be automated inside the migration runner. The code below runs a DDL statement with a lock timeout, and if the error is "lock not available" (SQLSTATE `55P03`), waits with jittered backoff and tries again.
:::

```ts
import { Client } from 'pg'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function runDdlWithRetry(client: Client, sql: string, maxAttempts = 10) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await client.query('BEGIN')
      await client.query(`SET LOCAL lock_timeout = '3s'`)
      await client.query(`SET LOCAL statement_timeout = '15s'`)
      await client.query(sql)
      await client.query('COMMIT')
      return
    } catch (err: any) {
      await client.query('ROLLBACK')
      if (err.code !== '55P03' || attempt === maxAttempts) throw err // 55P03 = lock_not_available
      const backoff = Math.min(60_000, 1000 * 2 ** attempt)
      const delay = backoff / 2 + Math.random() * (backoff / 2) // jitter: don't retry in lockstep
      console.warn(`lock not acquired (attempt ${attempt}), retrying in ${Math.round(delay)}ms`)
      await sleep(delay)
    }
  }
}
```

:::vi
## 4. Bảng tra nhanh: thao tác nào nguy hiểm (PostgreSQL)

Những điểm dưới đây áp dụng cho PostgreSQL hiện đại (từ 12 trở lên trừ khi ghi chú khác). Luôn thử trên bản sao dữ liệu thật trước. Mỗi dòng có thể giải thích bằng bảng lock ở phần 3: thao tác nguy hiểm là thao tác giữ lock mạnh **trong khi** làm việc nặng (quét, viết lại); cách an toàn là tách phần nặng ra chạy dưới lock nhẹ.
:::
:::en
## 4. Quick reference: which operations are dangerous (PostgreSQL)

The points below apply to modern PostgreSQL (12 and later unless noted). Always rehearse on a realistic copy of the data first. Every row can be explained with the lock table in section 3: a dangerous operation holds a strong lock **while** doing heavy work (scanning, rewriting); the safe approach moves the heavy part under a light lock.
:::

| Thao tác / Operation | Rủi ro / Risk | Cách an toàn / Safe approach |
|---|---|---|
| `ADD COLUMN` nullable, hoặc default không volatile / nullable, or non-volatile default | Lock rất ngắn (PG 11+ không viết lại bảng) / Very brief lock (no rewrite since PG 11) | Dùng `lock_timeout` / Use `lock_timeout` |
| `ADD COLUMN ... DEFAULT` volatile (`gen_random_uuid()`, `clock_timestamp()`) | Viết lại toàn bảng / Full table rewrite | Thêm cột nullable, backfill theo lô / Add nullable, backfill in batches |
| `SET NOT NULL` | Quét toàn bảng dưới ACCESS EXCLUSIVE / Full scan under ACCESS EXCLUSIVE | `CHECK (col IS NOT NULL) NOT VALID` → `VALIDATE` → `SET NOT NULL` (PG 12+ bỏ qua quét) → xóa CHECK / (PG 12+ skips the scan) → drop CHECK |
| `ADD FOREIGN KEY` | Kiểm tra mọi dòng trong khi giữ lock chặn ghi trên cả hai bảng / Validates all rows while holding write-blocking locks on both tables | `ADD CONSTRAINT ... NOT VALID` rồi `VALIDATE CONSTRAINT` riêng / then a separate `VALIDATE CONSTRAINT` |
| `ADD CHECK` | Quét toàn bảng / Full scan | `NOT VALID` rồi `VALIDATE` / then `VALIDATE` |
| `CREATE INDEX` | Chặn ghi suốt thời gian tạo / Blocks writes for the whole build | `CREATE INDEX CONCURRENTLY` |
| `ADD UNIQUE` / primary key | Tạo index chặn ghi / Write-blocking index build | `CREATE UNIQUE INDEX CONCURRENTLY` → `ADD CONSTRAINT ... USING INDEX` |
| `ALTER COLUMN TYPE` | Đa số trường hợp viết lại bảng và mọi index / Usually rewrites table and all indexes | Expand/contract với cột mới / Expand/contract with a new column (ngoại lệ / exceptions: e.g. `varchar(n)` → `text`, tăng `n`/ increasing `n`) |
| `RENAME COLUMN` / `RENAME TABLE` | Nhanh nhưng làm vỡ code đang chạy / Fast but breaks running code | Expand/contract, hoặc view tạm thời / or a temporary view |
| `DROP COLUMN` | Nhanh (chỉ đánh dấu), nhưng vỡ code còn tham chiếu / Fast (marks only), breaks code still referencing it | Gỡ khỏi code trước, xóa sau / Remove from code first, drop later |

:::vi
**Vì sao `NOT VALID` rồi `VALIDATE` lại an toàn.** Thêm ràng buộc gồm hai việc: (a) đăng ký ràng buộc để mọi dòng **ghi mới** phải tuân theo, và (b) kiểm tra mọi dòng **đã có**. Việc (a) chỉ là sửa catalog, cần lock mạnh nhưng trong tích tắc. Việc (b) là quét toàn bảng, rất lâu. Lệnh gộp làm cả hai dưới lock mạnh. `NOT VALID` chỉ làm (a); từ lúc đó dữ liệu mới đã được kiểm. `VALIDATE CONSTRAINT` làm (b) dưới SHARE UPDATE EXCLUSIVE, không chặn đọc ghi thông thường, nên có thể chạy lâu mà không gây downtime. Nếu `VALIDATE` phát hiện dòng vi phạm, nó thất bại nhưng không gây hại: bạn sửa dữ liệu rồi chạy lại.

Với `SET NOT NULL`, từ PostgreSQL 12, nếu đã có một CHECK `col IS NOT NULL` hợp lệ, PostgreSQL dùng nó làm bằng chứng và bỏ qua bước quét. Lệnh vẫn cần ACCESS EXCLUSIVE, nhưng chỉ trong tích tắc.
:::
:::en
**Why `NOT VALID` followed by `VALIDATE` is safe.** Adding a constraint involves two jobs: (a) registering it so every **new write** must satisfy it, and (b) checking every **existing** row. Job (a) is a catalog change: a strong lock, but only for an instant. Job (b) is a full table scan: slow. The combined statement does both under the strong lock. `NOT VALID` does only (a); from then on new data is checked. `VALIDATE CONSTRAINT` does (b) under SHARE UPDATE EXCLUSIVE, which doesn't block normal reads and writes, so it can run for a long time without downtime. If `VALIDATE` finds a violating row, it fails harmlessly: fix the data and rerun.

For `SET NOT NULL`, since PostgreSQL 12, if a valid `col IS NOT NULL` CHECK exists, PostgreSQL uses it as proof and skips the scan. The statement still needs ACCESS EXCLUSIVE, but only for an instant.
:::

```sql
-- Safe NOT NULL on a big table (PostgreSQL 12+)
ALTER TABLE users ADD CONSTRAINT users_full_name_not_null
  CHECK (full_name IS NOT NULL) NOT VALID;            -- brief lock, no scan
ALTER TABLE users VALIDATE CONSTRAINT users_full_name_not_null; -- scans, doesn't block DML
ALTER TABLE users ALTER COLUMN full_name SET NOT NULL; -- uses the valid CHECK, skips the scan
ALTER TABLE users DROP CONSTRAINT users_full_name_not_null;

-- Safe foreign key
ALTER TABLE orders ADD CONSTRAINT orders_user_fk
  FOREIGN KEY (user_id) REFERENCES users (id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_user_fk;

-- Safe unique constraint (run outside a transaction block)
CREATE UNIQUE INDEX CONCURRENTLY users_email_key_idx ON users (email);
ALTER TABLE users ADD CONSTRAINT users_email_key UNIQUE USING INDEX users_email_key_idx;

-- If a concurrent build failed, clean up the INVALID index
SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;
-- DROP INDEX CONCURRENTLY users_email_key_idx;
```

:::vi
## 5. CREATE INDEX CONCURRENTLY hoạt động bên trong ra sao

`CREATE INDEX` thường lấy lock SHARE: đọc được, nhưng mọi `INSERT/UPDATE/DELETE` phải chờ cho tới khi index xây xong. Lý do đơn giản: nó quét bảng một lần và cần bảng đứng yên để index khớp chính xác với dữ liệu.

`CREATE INDEX CONCURRENTLY` (CIC) giải quyết bài toán khó hơn: xây index trong khi dữ liệu vẫn thay đổi. Nó chỉ lấy SHARE UPDATE EXCLUSIVE, và chia công việc thành nhiều giai đoạn, mỗi giai đoạn trong transaction riêng:

1. **Đăng ký index trong catalog** ở trạng thái "chưa sẵn sàng, chưa hợp lệ". Commit. Rồi **chờ mọi transaction đang mở trên bảng kết thúc**. Vì sao phải chờ? Sau khi chờ, mọi transaction mới đều biết index này tồn tại, nên khi chúng ghi, chúng sẽ tính tới nó.
2. **Lần quét thứ nhất:** lấy một snapshot, quét bảng và xây index từ các dòng nhìn thấy trong snapshot. Xong thì đánh dấu index là "sẵn sàng" (`indisready`): từ giờ mọi lệnh ghi mới phải cập nhật index này. Commit, rồi lại **chờ** các transaction cũ kết thúc.
3. **Lần quét thứ hai (validate):** những dòng được ghi trong khoảng giữa snapshot ở bước 2 và lúc index "sẵn sàng" có thể chưa có trong index. Lần quét này tìm và bổ sung chúng.
4. **Chờ lần cuối** các transaction có snapshot cũ hơn, rồi đánh dấu index là **hợp lệ** (`indisvalid`). Chỉ từ lúc này planner mới dùng index cho query.

Sơ đồ dưới đây tóm tắt các giai đoạn. Từ cơ chế này suy ra mọi nhược điểm của CIC:
- **Chậm hơn:** quét bảng hai lần, cộng ba lần chờ.
- **Bị transaction dài chặn:** mỗi bước "chờ" phải đợi transaction cũ nhất kết thúc. Một transaction `idle in transaction` 2 giờ làm CIC đứng 2 giờ (không chặn app, nhưng chặn migration).
- **Không chạy trong transaction block:** vì nó cần tự commit giữa các giai đoạn. Nhiều migration tool bọc mỗi migration trong transaction, phải tắt cho migration này.
- **Thất bại để lại index INVALID:** nếu bị hủy hoặc gặp lỗi (ví dụ trùng giá trị khi tạo unique index), index đã ở trạng thái "sẵn sàng" vẫn nằm đó, vẫn được cập nhật mỗi lần ghi, nhưng không bao giờ được dùng để đọc. Phải `DROP INDEX CONCURRENTLY` rồi tạo lại.
- **Tốn I/O và WAL:** có thể đẩy replication lag và độ trễ lên.
:::
:::en
## 5. How CREATE INDEX CONCURRENTLY works inside

A plain `CREATE INDEX` takes a SHARE lock: reads work, but every `INSERT/UPDATE/DELETE` waits until the build finishes. The reason is simple: it scans the table once and needs the table to stand still so the index matches the data exactly.

`CREATE INDEX CONCURRENTLY` (CIC) solves a harder problem: building an index while the data keeps changing. It only takes SHARE UPDATE EXCLUSIVE, and splits the work into phases, each in its own transaction:

1. **Register the index in the catalog** as "not ready, not valid". Commit. Then **wait for every transaction open on the table to finish**. Why wait? Afterwards, every new transaction knows the index exists, so their writes will account for it.
2. **First scan:** take a snapshot, scan the table and build the index from the rows visible in it. Then mark the index "ready" (`indisready`): from now on every new write must update it. Commit, then **wait** again for older transactions to finish.
3. **Second scan (validate):** rows written between the snapshot in step 2 and the moment the index became "ready" may be missing. This scan finds and adds them.
4. **Wait a final time** for transactions with older snapshots, then mark the index **valid** (`indisvalid`). Only now does the planner use it for queries.

The diagram below summarizes the phases. Every downside of CIC follows from this mechanism:
- **Slower:** two table scans plus three waits.
- **Stalled by long transactions:** each wait must outlast the oldest transaction. A 2-hour `idle in transaction` session stalls CIC for 2 hours (it doesn't block the app, but it blocks the migration).
- **Can't run in a transaction block:** it needs to commit between phases. Many migration tools wrap each migration in a transaction; disable that for this one.
- **Failure leaves an INVALID index:** if cancelled or it hits an error (e.g. duplicates while building a unique index), the already-"ready" index stays behind, still updated on every write but never used for reads. `DROP INDEX CONCURRENTLY` and recreate it.
- **Heavy on I/O and WAL:** it can push replication lag and latency up.
:::

```mermaid
flowchart TD
    A["Phase 1: add index to catalog, not ready, not valid"] --> B["Commit, wait for open transactions on the table"]
    B --> C["Phase 2: snapshot, first table scan, build index"]
    C --> D["Mark ready: new writes now maintain the index"]
    D --> E["Commit, wait for older transactions"]
    E --> F["Phase 3: second scan adds rows missed during build"]
    F --> G["Wait for transactions with older snapshots"]
    G --> H["Mark valid: planner may use it"]
    C -. "error or cancel" .-> X["INVALID index left behind: drop and retry"]
    F -. "error or cancel" .-> X
```

:::vi
## 6. MySQL: online DDL, metadata lock và công cụ chép bảng

InnoDB (MySQL 8.0) hỗ trợ **online DDL** với các thuật toán:
- `ALGORITHM=INSTANT`: chỉ sửa metadata, ví dụ thêm cột. Rất nhanh. Phạm vi thao tác được hỗ trợ mở rộng dần qua các bản 8.0; kiểm tra tài liệu cho đúng phiên bản bạn dùng.
- `ALGORITHM=INPLACE`: xây lại trong engine, thường cho phép ghi đồng thời (`LOCK=NONE`), ví dụ tạo secondary index. Trong lúc xây, InnoDB ghi các thay đổi đồng thời vào một log tạm, rồi áp log đó vào cuối. Nếu ghi quá nhiều trong lúc xây, log này có thể đầy và DDL thất bại.
- `ALGORITHM=COPY`: chép sang bảng mới, chặn ghi. Tránh trên bảng lớn.

Nên ghi rõ `ALGORITHM=..., LOCK=...` trong lệnh: nếu thao tác không hỗ trợ mức đó, MySQL **báo lỗi** thay vì lặng lẽ dùng cách chậm hơn.

**Metadata lock (MDL)** là bẫy tương tự PostgreSQL. Mọi câu lệnh chạm vào một bảng, kể cả `SELECT`, lấy MDL chia sẻ trên bảng đó và giữ **tới hết transaction**. Mọi DDL, kể cả online, cần MDL độc quyền trong khoảnh khắc ở đầu và/hoặc cuối. Hàng đợi MDL cũng ưu tiên yêu cầu độc quyền đang chờ, nên một transaction dài khiến DDL chờ, và mọi query sau xếp hàng sau DDL (trong `SHOW PROCESSLIST` thấy trạng thái "Waiting for table metadata lock"). Đặt `lock_wait_timeout` ngắn cho phiên migration (mặc định của biến này rất lớn).

Một bẫy khác: với replication truyền thống, DDL dài trên primary được replicate rồi chạy lại trên replica, và trong lúc đó replica không áp được các thay đổi đến sau, gây lag lớn.

**gh-ost và pt-online-schema-change.** Với bảng rất lớn hoặc thao tác không online được, hai công cụ phổ biến là **gh-ost** (GitHub) và **pt-online-schema-change** (Percona). Ý tưởng chung, theo từng bước:

1. Tạo bảng "bóng" rỗng với schema cũ, rồi áp `ALTER` lên bảng bóng. Rẻ, vì bảng bóng chưa có dữ liệu.
2. Bắt đầu ghi nhận mọi thay đổi trên bảng gốc. pt-osc tạo **trigger** `INSERT/UPDATE/DELETE` trên bảng gốc để sao chép thay đổi sang bảng bóng ngay trong cùng transaction. gh-ost không dùng trigger: nó tự kết nối như một replica, đọc **binlog** dạng row và áp các thay đổi sang bảng bóng một cách bất đồng bộ.
3. Chép dữ liệu cũ sang bảng bóng **theo lô** dựa trên khóa chính. Giữa các lô, công cụ kiểm tra replication lag và tải; vượt ngưỡng thì tạm dừng (throttle).
4. Khi bảng bóng đã bắt kịp, thực hiện **cut-over**: đổi tên bảng gốc và bảng bóng một cách nguyên tử (`RENAME TABLE`) dưới một lock rất ngắn. Bảng gốc được giữ lại để có thể quay về.

Trade-off: trigger của pt-osc làm mỗi lần ghi vào bảng gốc nặng hơn và chạy trong cùng transaction với app. gh-ost tách tải đó ra khỏi đường ghi của app và có thể tạm dừng hoàn toàn, nhưng cần binlog dạng row. Cả hai đều cần dung lượng đĩa gần gấp đôi bảng trong lúc chạy. Sơ đồ dưới đây vẽ luồng của gh-ost.
:::
:::en
## 6. MySQL: online DDL, metadata locks and table-copy tools

InnoDB (MySQL 8.0) supports **online DDL** with these algorithms:
- `ALGORITHM=INSTANT`: metadata only, e.g. adding a column. Very fast. The set of supported operations grew across 8.0 releases; check the docs for your exact version.
- `ALGORITHM=INPLACE`: rebuilt inside the engine, usually allowing concurrent writes (`LOCK=NONE`), e.g. creating a secondary index. During the build, InnoDB records concurrent changes in a temporary log and applies it at the end. If there are too many writes during the build, that log can fill up and the DDL fails.
- `ALGORITHM=COPY`: copies into a new table and blocks writes. Avoid on big tables.

Spell out `ALGORITHM=..., LOCK=...` in the statement: if the operation can't run at that level, MySQL **errors** instead of silently using a slower method.

**Metadata locks (MDL)** are the equivalent trap to PostgreSQL's. Every statement touching a table, even a `SELECT`, takes a shared MDL on it and holds it **until the transaction ends**. Every DDL, even online, needs an exclusive MDL briefly at the start and/or end. The MDL queue also favours the waiting exclusive request, so a long transaction makes the DDL wait, and every later query queues behind the DDL (`SHOW PROCESSLIST` shows "Waiting for table metadata lock"). Set a short `lock_wait_timeout` for the migration session (that variable's default is very large).

Another trap: with traditional replication, a long DDL on the primary is replicated and re-run on replicas, and while it runs there the replica can't apply later changes, causing large lag.

**gh-ost and pt-online-schema-change.** For very large tables or operations that can't run online, two common tools are **gh-ost** (GitHub) and **pt-online-schema-change** (Percona). The shared idea, step by step:

1. Create an empty "shadow" table with the old schema, then apply the `ALTER` to it. Cheap, since it has no data yet.
2. Start capturing every change to the original table. pt-osc creates `INSERT/UPDATE/DELETE` **triggers** on the original table that copy changes to the shadow table within the same transaction. gh-ost uses no triggers: it connects like a replica, reads the row-based **binlog** and applies changes to the shadow table asynchronously.
3. Copy existing rows into the shadow table **in batches** by primary key. Between batches, the tool checks replication lag and load; past thresholds it pauses (throttles).
4. Once the shadow table has caught up, do the **cut-over**: atomically swap the original and shadow table names (`RENAME TABLE`) under a very short lock. The original table is kept so you can go back.

Trade-offs: pt-osc's triggers make every write to the original table heavier and run inside the app's transaction. gh-ost moves that load off the app's write path and can pause completely, but needs row-based binlogs. Both need roughly double the table's disk space while running. The diagram below shows gh-ost's flow.
:::

```mermaid
flowchart LR
    App["App writes"] --> Orig["orders (original)"]
    Orig --> Binlog["Row-based binlog"]
    Binlog --> Ghost["gh-ost process"]
    Orig -- "batched copy by primary key" --> Ghost
    Ghost --> Shadow["_orders_gho (new schema)"]
    Ghost -- "check lag, throttle" --> Replica["Replicas"]
    Shadow -- "cut-over: atomic RENAME" --> Swap["Shadow becomes orders"]
```

```sql
-- MySQL 8.0: demand the cheap path explicitly; fails loudly if unsupported
SET SESSION lock_wait_timeout = 5;
ALTER TABLE orders ADD COLUMN source VARCHAR(20) NULL, ALGORITHM=INSTANT;
ALTER TABLE orders ADD INDEX idx_orders_user_created (user_id, created_at), ALGORITHM=INPLACE, LOCK=NONE;
```

:::vi
## 7. Backfill an toàn

`UPDATE users SET full_name = name;` trên 200 triệu dòng là một transaction khổng lồ. Bên trong nó xảy ra những việc sau:
- **Lock từng dòng tới khi commit.** Mọi request khác muốn sửa một user trong lúc này phải chờ, có thể hàng chục phút.
- **WAL/binlog khổng lồ.** Replica phải áp lại toàn bộ, gây lag; với MySQL, transaction chỉ được ghi vào binlog khi commit, nên replica nhận một cục lớn cùng lúc.
- **Dead tuple ở PostgreSQL.** Mỗi `UPDATE` tạo một phiên bản dòng mới (MVCC), dòng cũ thành rác chờ `VACUUM`. 200 triệu dead tuple làm bảng phình gấp đôi, và autovacuum không dọn được chúng chừng nào transaction còn mở.
- **Rollback tất cả** nếu thất bại ở dòng cuối.

Backfill đúng cách:
- **Chia lô theo khóa chính** (keyset), mỗi lô vài nghìn dòng, mỗi lô một transaction ngắn. Không dùng `OFFSET`, vì `OFFSET 10000000` phải đọc và bỏ qua mười triệu dòng mỗi lần, càng về sau càng chậm.
- **Idempotent và tiếp tục được**: chỉ cập nhật dòng chưa backfill (`WHERE full_name IS NULL`), lưu vị trí cuối, chạy lại được bất cứ lúc nào.
- **Điều tiết**: nghỉ giữa các lô để autovacuum và replica theo kịp, theo dõi replication lag, CPU, độ trễ p99 của database; tự giảm tốc hoặc dừng khi vượt ngưỡng.
- **Chạy sau khi dual write đã bật trên mọi instance**, để dòng mới hoặc dòng vừa sửa không bị bỏ sót.
- **Kiểm chứng** sau khi xong: đếm dòng còn thiếu, so sánh mẫu.

Một chi tiết tinh tế về race condition: backfill đọc `name` rồi ghi `full_name`, còn app có thể sửa `name` cùng lúc. Vì câu `UPDATE ... SET full_name = name` đọc và ghi trong **cùng một câu lệnh** trên cùng một dòng, dòng đó bị lock trong lúc cập nhật, nên không có khe hở. Nếu backfill đọc dữ liệu ra ứng dụng, biến đổi rồi mới ghi lại (hai bước), thì một lần ghi của app xen vào giữa có thể bị ghi đè bằng dữ liệu cũ. Khi đó cần điều kiện `WHERE full_name IS NULL` lúc ghi, hoặc lock dòng.

Ước lượng thời gian (giả định): 200 triệu dòng, lô 5.000 dòng mất khoảng 50ms cộng 50ms nghỉ, tức khoảng 50.000 dòng/giây, tổng khoảng 4.000 giây, hơn một giờ. Nếu phải giảm tốc vì lag thì lâu hơn. Biết trước con số này giúp lên kế hoạch đúng: backfill là job chạy nền, không phải một bước trong migration chạy lúc deploy.
:::
:::en
## 7. Safe backfills

`UPDATE users SET full_name = name;` on 200 million rows is one giant transaction. Inside it:
- **Every row stays locked until commit.** Any other request that wants to modify a user during this time waits, possibly for tens of minutes.
- **Massive WAL/binlog volume.** Replicas must replay all of it and lag; in MySQL, a transaction is only written to the binlog at commit, so replicas receive one huge chunk at once.
- **Dead tuples in PostgreSQL.** Every `UPDATE` creates a new row version (MVCC), and the old one becomes garbage awaiting `VACUUM`. 200 million dead tuples double the table's size, and autovacuum can't remove them while the transaction is still open.
- **Everything rolls back** if it fails on the last row.

Doing it right:
- **Batch by primary key** (keyset), a few thousand rows per batch, one short transaction each. Never `OFFSET`: `OFFSET 10000000` must read and discard ten million rows every time, getting slower as you go.
- **Idempotent and resumable**: only touch rows not yet backfilled (`WHERE full_name IS NULL`), record the last position, and make it safe to rerun anytime.
- **Throttle**: sleep between batches so autovacuum and replicas keep up, watch replication lag, CPU and database p99 latency; slow down or stop automatically past thresholds.
- **Run it after dual writes are on in every instance**, so new or freshly edited rows aren't missed.
- **Verify** afterwards: count remaining rows, compare samples.

A subtle race: the backfill reads `name` and writes `full_name`, while the app may change `name` at the same time. Because `UPDATE ... SET full_name = name` reads and writes in **one statement** on the same row, the row is locked during the update, so there's no gap. If the backfill instead reads data into the application, transforms it and writes it back (two steps), an app write in between can be overwritten with stale data. Then you need a `WHERE full_name IS NULL` condition on the write, or a row lock.

Estimating duration (assumed numbers): 200 million rows, 5,000-row batches taking about 50ms plus a 50ms pause, is about 50,000 rows/s, around 4,000 seconds in total, over an hour. Slower if lag forces throttling. Knowing this number up front helps you plan: a backfill is a background job, not a step inside the migration that runs at deploy time.
:::

```ts
import { Pool } from 'pg'

const primary = new Pool({ connectionString: process.env.PRIMARY_URL })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function maxReplicaLagBytes(): Promise<number> {
  const { rows } = await primary.query(
    `SELECT COALESCE(MAX(pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)), 0)::bigint AS lag
     FROM pg_stat_replication`,
  )
  return Number(rows[0].lag)
}

export async function backfillFullName(startAfterId = 0, batchSize = 5000) {
  let lastId = startAfterId
  for (;;) {
    // Throttle on replication lag (threshold is an example; tune to your system)
    while ((await maxReplicaLagBytes()) > 256 * 1024 * 1024) await sleep(5000)

    // One short transaction per batch; advance by the scanned key range, not only updated rows
    const { rows } = await primary.query(
      `WITH batch AS (
         SELECT id FROM users
         WHERE id > $1
         ORDER BY id
         LIMIT $2
       ), upd AS (
         UPDATE users u SET full_name = u.name
         FROM batch
         WHERE u.id = batch.id AND u.full_name IS NULL   -- idempotent
         RETURNING 1
       )
       SELECT (SELECT max(id) FROM batch) AS max_id, (SELECT count(*) FROM upd) AS updated`,
      [lastId, batchSize],
    )
    if (rows[0].max_id === null) break // done
    lastId = Number(rows[0].max_id)
    console.log(`updated ${rows[0].updated}, checkpoint id=${lastId}`) // persist checkpoint in real code
    await sleep(50)
  }
}
```

:::vi
## 8. Ví dụ trọn vẹn: đổi khóa chính INT sang BIGINT

Đây là kịch bản tổng hợp mọi kỹ thuật ở trên, và là câu hỏi hay gặp ở cấp senior. Bảng `orders` có `id INT` (giới hạn khoảng 2,1 tỉ) và sequence đã dùng 85%. `ALTER COLUMN id TYPE BIGINT` tại chỗ sẽ viết lại toàn bảng và mọi index dưới ACCESS EXCLUSIVE, với bảng hàng trăm GB là nhiều giờ khóa hoàn toàn. Quy trình expand/contract:

1. **Expand:** `ALTER TABLE orders ADD COLUMN id_new BIGINT;` (nullable, chỉ sửa catalog).
2. **Dual write bằng trigger:** trigger `BEFORE INSERT OR UPDATE` gán `NEW.id_new := NEW.id`. Dùng trigger thay vì code vì `id` do database sinh ra.
3. **Backfill** `id_new = id` theo lô keyset, có throttle.
4. **Index:** `CREATE UNIQUE INDEX CONCURRENTLY orders_id_new_idx ON orders (id_new);`.
5. **NOT NULL an toàn** cho `id_new` bằng CHECK `NOT VALID` rồi `VALIDATE` như phần 4.
6. **Bảng con:** mọi cột khóa ngoại trỏ tới `orders.id` (ví dụ `order_items.order_id`) cũng phải sang `BIGINT`, theo đúng quy trình 1–5 trên bảng con.
7. **Cut-over** trong một transaction ngắn có `lock_timeout`: xóa primary key cũ, thêm primary key mới `USING INDEX orders_id_new_idx`, đổi tên `id` thành `id_old` và `id_new` thành `id`, chuyển sequence sang cột mới (đổi kiểu sequence sang bigint), đổi default. Mọi thao tác ở đây chỉ sửa catalog nên chạy trong tích tắc. Nếu có khóa ngoại từ bảng con, chúng phải được tạo lại trên cột mới (`NOT VALID` rồi `VALIDATE`).
8. **Contract:** sau một thời gian theo dõi, xóa trigger và cột `id_old`.

Lưu ý code app: nếu ở đâu đó `id` được đọc vào kiểu số nguyên 32-bit (một số ngôn ngữ, ORM, hoặc client JavaScript với giá trị vượt quá 2^53 về lâu dài), cũng phải sửa. Toàn bộ có thể mất nhiều tuần với bảng lớn, nên cần alert theo dõi tỉ lệ sử dụng sequence từ rất sớm, ví dụ cảnh báo ở 50%.
:::
:::en
## 8. A full example: moving an INT primary key to BIGINT

This scenario combines every technique above, and it's a common senior-level question. Table `orders` has `id INT` (limit about 2.1 billion) and the sequence is 85% used. An in-place `ALTER COLUMN id TYPE BIGINT` rewrites the table and every index under ACCESS EXCLUSIVE; for a table of hundreds of GB that's hours of complete lockout. The expand/contract procedure:

1. **Expand:** `ALTER TABLE orders ADD COLUMN id_new BIGINT;` (nullable, catalog only).
2. **Dual write via trigger:** a `BEFORE INSERT OR UPDATE` trigger sets `NEW.id_new := NEW.id`. A trigger rather than code, because `id` is generated by the database.
3. **Backfill** `id_new = id` in throttled keyset batches.
4. **Index:** `CREATE UNIQUE INDEX CONCURRENTLY orders_id_new_idx ON orders (id_new);`.
5. **Safe NOT NULL** on `id_new` via a `NOT VALID` CHECK then `VALIDATE`, as in section 4.
6. **Child tables:** every foreign key column referencing `orders.id` (e.g. `order_items.order_id`) must also become `BIGINT`, via the same steps 1–5 on the child table.
7. **Cut-over** in one short transaction with a `lock_timeout`: drop the old primary key, add the new one `USING INDEX orders_id_new_idx`, rename `id` to `id_old` and `id_new` to `id`, move the sequence to the new column (changing the sequence type to bigint), switch the default. Everything here is a catalog change, so it runs in an instant. Foreign keys from child tables must be recreated on the new column (`NOT VALID` then `VALIDATE`).
8. **Contract:** after a monitoring period, drop the trigger and `id_old`.

App code caveat: if anything reads `id` into a 32-bit integer type (some languages, ORMs, or in the long run a JavaScript client with values beyond 2^53), that must change too. The whole thing can take weeks on a big table, so you want an alert on sequence usage long before it's urgent, say at 50%.
:::

```sql
-- Step 2: keep id_new in sync for new and updated rows
CREATE OR REPLACE FUNCTION orders_sync_id_new() RETURNS trigger AS $$
BEGIN
  NEW.id_new := NEW.id;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER orders_sync_id_new BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_sync_id_new();

-- Step 7: cut-over, catalog-only changes, short lock (child FKs omitted for brevity)
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE orders DROP CONSTRAINT orders_pkey;
ALTER TABLE orders ADD CONSTRAINT orders_pkey PRIMARY KEY USING INDEX orders_id_new_idx;
ALTER TABLE orders RENAME COLUMN id TO id_old;
ALTER TABLE orders RENAME COLUMN id_new TO id;
ALTER SEQUENCE orders_id_seq AS bigint OWNED BY orders.id;
ALTER TABLE orders ALTER COLUMN id SET DEFAULT nextval('orders_id_seq');
ALTER TABLE orders ALTER COLUMN id_old DROP DEFAULT;
ALTER TABLE orders ALTER COLUMN id_old DROP NOT NULL;
COMMIT;

-- Monitoring: how close is the sequence to the INT limit?
SELECT last_value, round(100.0 * last_value / 2147483647, 1) AS pct_used FROM orders_id_seq;
```

:::vi
## 9. Quy trình và tổ chức

- **Tách migration khỏi deploy code**: migration expand chạy trước deploy; migration contract chạy sau khi code mới đã ổn định một thời gian. Không gộp "thêm cột + dùng cột" trong cùng một bước nếu migration chạy song song với rolling deploy.
- **Mỗi migration một thay đổi nhỏ**: dễ review, dễ retry khi gặp `lock_timeout`, và không giữ lock trên nhiều bảng cùng lúc.
- **Lint migration tự động** trong CI: các công cụ như `strong_migrations` (Rails), `squawk` (PostgreSQL) bắt những lệnh nguy hiểm như tạo index không `CONCURRENTLY`, thêm FK không `NOT VALID`.
- **Thử trên dữ liệu có kích thước thật**: lệnh chạy 20ms trên staging 10.000 dòng có thể chạy 40 phút trên production.
- **Rollback**: với expand/contract, rollback thường là deploy lại code cũ, vì schema vẫn tương thích. Migration "down" xóa cột mới trên production hiếm khi là ý tưởng hay; nó có thể xóa dữ liệu đã ghi.
- **Chọn thời điểm traffic thấp** cho các bước còn rủi ro, và theo dõi dashboard (lock wait, connection đang chờ, replication lag, p99) trong lúc chạy.
- **Ghi lại trạng thái expand/contract** đang dở dang (ví dụ một ticket theo dõi), vì giữa bước 1 và bước 6 có thể cách nhau vài tuần, và cột "tạm" bị quên là chuyện rất thường gặp.
:::
:::en
## 9. Process and organization

- **Decouple migrations from code deploys**: expand migrations run before the deploy; contract migrations run after the new code has been stable for a while. Don't combine "add column + use column" in one step if migrations run alongside a rolling deploy.
- **One small change per migration**: easy to review, easy to retry when it hits `lock_timeout`, and no locks held on several tables at once.
- **Lint migrations in CI**: tools like `strong_migrations` (Rails) and `squawk` (PostgreSQL) catch dangerous statements such as index builds without `CONCURRENTLY` or FKs without `NOT VALID`.
- **Rehearse on production-sized data**: a statement that takes 20ms on a 10,000-row staging table can take 40 minutes in production.
- **Rollback**: with expand/contract, rollback is usually redeploying the old code, since the schema stays compatible. A "down" migration that drops the new column in production is rarely a good idea; it can delete data already written.
- **Pick low-traffic windows** for steps that still carry risk, and watch dashboards (lock waits, waiting connections, replication lag, p99) while they run.
- **Track in-flight expand/contract work** (e.g. a tracking ticket), because steps 1 and 6 can be weeks apart, and forgotten "temporary" columns are extremely common.
:::

:::vi
## 10. Lỗi hay gặp

- Chạy `ALTER TABLE` không có `lock_timeout`, bị kẹt sau một transaction dài và làm sập bảng.
- `CREATE INDEX` không `CONCURRENTLY` trên bảng lớn; hoặc `CONCURRENTLY` thất bại để lại index INVALID mà không ai dọn.
- Đổi tên hoặc xóa cột trong cùng lần deploy với code mới, làm vỡ instance code cũ.
- Backfill bằng một câu `UPDATE` duy nhất, làm replica lag hàng chục phút và bảng phình vì dead tuple.
- Chạy backfill trước khi dual write đã có trên mọi instance, bỏ sót các dòng được ghi bởi code cũ trong lúc deploy.
- Thêm `NOT NULL` hoặc FK trực tiếp, quét toàn bảng dưới lock chặn ghi.
- Đổi kiểu cột (`INT` → `BIGINT`) tại chỗ trên bảng lớn: viết lại cả bảng và mọi index. Hãy lên kế hoạch trước khi tràn.
- Một transaction migration lấy lock trên nhiều bảng, giữ lock bảng đầu trong khi chờ bảng sau.
- Quên rằng migration chạy trên mọi môi trường và mọi shard, có thể với kích thước rất khác nhau.
:::
:::en
## 10. Common mistakes

- Running `ALTER TABLE` without `lock_timeout`, getting stuck behind a long transaction, and taking the table down.
- `CREATE INDEX` without `CONCURRENTLY` on a big table; or a failed `CONCURRENTLY` leaving an INVALID index nobody cleans up.
- Renaming or dropping a column in the same deploy as the new code, breaking instances still on old code.
- Backfilling with one `UPDATE`, making replicas lag for tens of minutes and bloating the table with dead tuples.
- Running the backfill before dual writes are live on every instance, missing rows written by old code during the deploy.
- Adding `NOT NULL` or an FK directly, scanning the whole table under a write-blocking lock.
- Changing a column type (`INT` → `BIGINT`) in place on a big table: a rewrite of the table and every index. Plan it before you overflow.
- A migration transaction that locks several tables, holding the first table's lock while waiting for the next.
- Forgetting migrations run on every environment and every shard, possibly at very different sizes.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Đổi tên một cột trên bảng production không downtime thế nào? / How do you rename a column on a production table without downtime?</summary>

:::vi
Dùng expand/contract. Thêm cột mới nullable. Deploy code ghi vào cả hai cột, vẫn đọc cột cũ. Khi mọi instance đã chạy code này, backfill dữ liệu cũ sang cột mới theo lô, idempotent, có điều tiết theo replication lag. Deploy code đọc cột mới. Deploy code thôi ghi cột cũ và gỡ cột cũ khỏi model ORM; đây là điểm không rollback về bản đọc cột cũ được nữa, nên chỉ làm khi bước trước ổn định. Cuối cùng, sau khi xác nhận không còn query nào dùng cột cũ, xóa nó. Mỗi bước tương thích với cặp phiên bản code chạy song song trong rolling deploy. Lệnh `RENAME COLUMN` trực tiếp tuy nhanh nhưng làm vỡ ngay các instance còn chạy code cũ.
:::
:::en
Expand/contract. Add the new column as nullable. Deploy code that writes both columns but still reads the old one. Once every instance runs it, backfill old rows into the new column in idempotent batches throttled on replication lag. Deploy code that reads the new column. Deploy code that stops writing the old column and removes it from the ORM model; this is the point where you can no longer roll back to a version that reads the old column, so only do it once the previous step is stable. Finally, after confirming no queries use the old column, drop it. Each step is compatible with the pair of code versions running together during a rolling deploy. A direct `RENAME COLUMN` is fast but instantly breaks instances still running old code.
:::

</details>

<details>
<summary>Q2. Lệnh ADD COLUMN chỉ mất vài mili-giây nhưng làm sập app. Vì sao? / An ADD COLUMN that takes milliseconds took the app down. Why?</summary>

:::vi
Do hàng đợi lock. `ADD COLUMN` cần ACCESS EXCLUSIVE; nếu có một transaction dài đang giữ ACCESS SHARE trên bảng (kể cả một transaction `idle in transaction` đã đọc bảng từ trước), lệnh phải chờ. PostgreSQL cấp lock theo thứ tự hàng đợi, nên mọi query mới tới bảng, vì xung đột với ACCESS EXCLUSIVE đang chờ, xếp hàng phía sau nó. Bảng coi như bị khóa hoàn toàn cho tới khi transaction dài kết thúc, connection pool cạn và app sập. Sửa bằng cách luôn đặt `lock_timeout` vài giây cho migration để nó bỏ cuộc nhanh và retry với backoff, kiểm tra transaction dài trước khi chạy, và đặt `idle_in_transaction_session_timeout` cho app. Khi đang xảy ra sự cố, dùng `pg_blocking_pids` để tìm ai chặn ai và hủy migration hoặc transaction dài.
:::
:::en
The lock queue. `ADD COLUMN` needs ACCESS EXCLUSIVE; if a long transaction holds ACCESS SHARE on the table (even an `idle in transaction` session that read the table earlier), the statement waits. PostgreSQL grants locks in queue order, so every new query on the table, conflicting with the waiting ACCESS EXCLUSIVE, queues behind it. The table is effectively locked until the long transaction ends, the connection pool drains and the app falls over. Fix: always set a `lock_timeout` of a few seconds for migrations so they give up quickly and retry with backoff, check for long transactions before running, and set `idle_in_transaction_session_timeout` for the app. During the incident, use `pg_blocking_pids` to see who blocks whom and cancel the migration or the long transaction.
:::

</details>

<details>
<summary>Q3. Thêm NOT NULL cho cột trên bảng 500 triệu dòng thế nào? / How do you add NOT NULL to a column on a 500-million-row table?</summary>

:::vi
Trước hết bảo đảm không còn giá trị null: code mới luôn ghi giá trị, backfill các dòng cũ theo lô. Sau đó trên PostgreSQL 12 trở lên: thêm `CHECK (col IS NOT NULL) NOT VALID`, lock ngắn và không quét, nhưng từ đây mọi lần ghi mới đã bị kiểm; chạy `VALIDATE CONSTRAINT`, có quét nhưng chỉ lấy SHARE UPDATE EXCLUSIVE, không chặn đọc ghi; rồi `SET NOT NULL`, PostgreSQL thấy CHECK hợp lệ nên bỏ qua bước quét; cuối cùng xóa CHECK. Mọi bước đều có `lock_timeout`. Chạy `SET NOT NULL` trực tiếp sẽ quét 500 triệu dòng trong khi giữ ACCESS EXCLUSIVE.
:::
:::en
First make sure no nulls remain: new code always writes a value, and old rows are backfilled in batches. Then on PostgreSQL 12+: add `CHECK (col IS NOT NULL) NOT VALID`, a short lock with no scan, but from now on every new write is checked; run `VALIDATE CONSTRAINT`, which scans but only takes SHARE UPDATE EXCLUSIVE, not blocking reads or writes; then `SET NOT NULL`, which sees the valid CHECK and skips the scan; finally drop the CHECK. Every step runs with a `lock_timeout`. A direct `SET NOT NULL` would scan 500 million rows while holding ACCESS EXCLUSIVE.
:::

</details>

<details>
<summary>Q4. Khóa chính INT của bảng orders sắp chạm giới hạn 2,1 tỉ. Bạn làm gì? / The INT primary key of orders is nearing its 2.1 billion limit. What do you do?</summary>

:::vi
`ALTER COLUMN TYPE BIGINT` tại chỗ sẽ viết lại toàn bảng và mọi index dưới lock độc quyền, không chấp nhận được. Tôi làm expand/contract: thêm cột `id_new BIGINT`, trigger ghi giá trị vào cả hai cột cho dòng mới, backfill dòng cũ theo lô, tạo unique index `CONCURRENTLY` trên `id_new`, thêm NOT NULL an toàn. Các bảng có khóa ngoại trỏ tới `orders.id` cũng cần cột `BIGINT` tương ứng, làm theo cùng cách. Sau đó trong một transaction ngắn có `lock_timeout`: đổi primary key sang index mới bằng `USING INDEX`, đổi tên cột, chuyển sequence sang bigint, tạo lại khóa ngoại với `NOT VALID` rồi `VALIDATE`. Kiểm tra cả code app không đọc id vào kiểu 32-bit. Việc này mất nhiều tuần với bảng lớn, nên phải có alert theo dõi tỉ lệ sử dụng sequence từ rất sớm.
:::
:::en
An in-place `ALTER COLUMN TYPE BIGINT` rewrites the table and every index under an exclusive lock, which is unacceptable. I'd use expand/contract: add `id_new BIGINT`, have a trigger fill both columns for new rows, backfill old rows in batches, build a unique index `CONCURRENTLY` on `id_new`, and add NOT NULL safely. Tables with foreign keys to `orders.id` also need matching `BIGINT` columns, done the same way. Then in a short transaction with a `lock_timeout`: switch the primary key to the new index with `USING INDEX`, rename the columns, move the sequence to bigint, and recreate foreign keys with `NOT VALID` then `VALIDATE`. Also check app code doesn't read the id into a 32-bit type. For a big table this takes weeks, so you want an alert on sequence usage long before it's urgent.
:::

</details>

<details>
<summary>Q5. CREATE INDEX CONCURRENTLY hoạt động thế nào và có nhược điểm gì? / How does CREATE INDEX CONCURRENTLY work, and what are its downsides?</summary>

:::vi
Nó chỉ lấy SHARE UPDATE EXCLUSIVE nên không chặn ghi. Bên trong, nó đăng ký index ở trạng thái chưa sẵn sàng, chờ các transaction đang mở kết thúc, quét bảng lần một để xây index, đánh dấu "sẵn sàng" để mọi lần ghi mới cập nhật index, chờ tiếp, quét lần hai để bổ sung các dòng bị lỡ trong lúc xây, chờ lần cuối rồi đánh dấu hợp lệ. Từ đó suy ra nhược điểm: chậm hơn tạo index thường (hai lần quét, ba lần chờ), một transaction dài có thể làm nó treo lâu; không chạy được trong transaction block vì phải tự commit giữa các giai đoạn; nếu thất bại (vi phạm unique, bị hủy) nó để lại index INVALID vẫn bị cập nhật khi ghi, phải tìm qua `pg_index.indisvalid` và xóa; và sinh nhiều WAL, I/O, có thể làm tăng replication lag.
:::
:::en
It only takes SHARE UPDATE EXCLUSIVE, so it doesn't block writes. Internally it registers the index as not ready, waits for open transactions to finish, scans the table once to build the index, marks it "ready" so every new write maintains it, waits again, does a second scan to add rows missed during the build, waits a final time, and marks it valid. The downsides follow: slower than a normal build (two scans, three waits), and a long transaction can stall it; it can't run in a transaction block because it commits between phases; if it fails (unique violation, cancellation) it leaves an INVALID index that's still updated on writes, which you find via `pg_index.indisvalid` and drop; and it generates lots of WAL and I/O, which can raise replication lag.
:::

</details>

<details>
<summary>Q6. Bảng MySQL 1 tỉ dòng cần thêm index và đổi kiểu một cột. Bạn chọn cách nào? / A 1-billion-row MySQL table needs a new index and a column type change. Which approach do you choose?</summary>

:::vi
Với index, thử online DDL trước: `ALTER TABLE ... ADD INDEX ..., ALGORITHM=INPLACE, LOCK=NONE` kèm `lock_wait_timeout` ngắn, vì MySQL sẽ báo lỗi nếu không làm được ở mức đó. Nhưng cần cân nhắc replica: DDL dài sẽ chạy lại trên replica và làm lag. Đổi kiểu cột thường cần chép bảng, nên tôi dùng gh-ost (hoặc pt-osc): tạo bảng bóng với schema mới, chép theo lô theo khóa chính, đồng bộ thay đổi đang diễn ra qua binlog (gh-ost) hoặc trigger (pt-osc), throttle theo replication lag, rồi cut-over bằng `RENAME TABLE` nguyên tử. Có thể gộp cả hai thay đổi vào một lần chạy gh-ost để chỉ chép bảng một lần. Cần chuẩn bị đủ đĩa cho bản sao, và kiểm tra transaction dài trước cut-over vì nó cũng cần metadata lock.
:::
:::en
For the index, try online DDL first: `ALTER TABLE ... ADD INDEX ..., ALGORITHM=INPLACE, LOCK=NONE` with a short `lock_wait_timeout`, since MySQL errors if it can't run at that level. But consider replicas: a long DDL re-runs there and causes lag. A column type change usually needs a table copy, so I'd use gh-ost (or pt-osc): create a shadow table with the new schema, copy in primary-key batches, sync ongoing changes via the binlog (gh-ost) or triggers (pt-osc), throttle on replication lag, then cut over with an atomic `RENAME TABLE`. Both changes can go into a single gh-ost run so the table is copied only once. Plan disk space for the copy, and check for long transactions before cut-over since it also needs a metadata lock.
:::

</details>

:::vi
## 12. Tóm tắt

- Mọi trạng thái schema phải tương thích với cặp phiên bản code chạy song song trong rolling deploy.
- Expand → migrate (dual write, backfill, chuyển đọc) → contract; biết rõ điểm không quay lại (lúc ngừng ghi cấu trúc cũ).
- Bẫy lớn nhất là hàng đợi lock: lệnh chờ lock chặn mọi query phía sau. Luôn dùng `lock_timeout` (PostgreSQL) hoặc `lock_wait_timeout` (MySQL) và retry có backoff.
- Tách phần nhẹ dưới lock mạnh khỏi phần nặng dưới lock nhẹ: `NOT VALID` rồi `VALIDATE`, `CREATE INDEX CONCURRENTLY`, online DDL.
- Backfill theo lô keyset, idempotent, tiếp tục được, điều tiết theo replication lag, chạy sau khi dual write đã có ở mọi nơi.
- MySQL: chỉ định `ALGORITHM`/`LOCK`, coi chừng metadata lock; dùng gh-ost hoặc pt-osc cho bảng lớn.
- Lint migration trong CI, thử trên dữ liệu kích thước thật, theo dõi sequence trước khi tràn.
:::
:::en
## 12. Summary

- Every schema state must work with the pair of code versions running side by side during a rolling deploy.
- Expand → migrate (dual write, backfill, switch reads) → contract; know your point of no return (when you stop writing the old structure).
- The biggest trap is the lock queue: a statement waiting for a lock blocks every query behind it. Always use `lock_timeout` (PostgreSQL) or `lock_wait_timeout` (MySQL) and retry with backoff.
- Separate the light part under a strong lock from the heavy part under a light lock: `NOT VALID` then `VALIDATE`, `CREATE INDEX CONCURRENTLY`, online DDL.
- Backfill in keyset batches, idempotently, resumably, throttled on replication lag, after dual writes are live everywhere.
- MySQL: specify `ALGORITHM`/`LOCK`, beware metadata locks; use gh-ost or pt-osc for big tables.
- Lint migrations in CI, rehearse on production-sized data, and watch sequences before they overflow.
:::
