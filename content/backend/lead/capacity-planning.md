---
title_vi: Capacity planning và chi phí
title_en: Capacity planning and cost
summary_vi: Capacity planning trả lời câu hỏi "cần bao nhiêu tài nguyên, khi nào, và tốn bao nhiêu tiền" trước khi hệ thống sập hoặc hóa đơn cloud làm giám đốc tài chính giật mình. Bài này đi qua vòng lặp lập kế hoạch, các định luật nền tảng (Little's Law, Utilization Law, lý thuyết hàng đợi), cách tìm điểm gãy bằng load test, vì sao autoscaling luôn phản ứng trễ, một bài tính hoàn chỉnh từ dự báo Tết đến số instance, connection và dung lượng đĩa, rồi mô hình chi phí, điểm hòa vốn của reserved instance và khung ra quyết định tối ưu.
summary_en: Capacity planning answers "how much do we need, when, and at what cost" before the system falls over or the cloud bill shocks the CFO. This covers the planning loop, the foundational laws (Little's Law, the Utilization Law, queueing theory), finding the knee point with load tests, why autoscaling always reacts late, a complete worked calculation from a peak-season forecast to instance counts, connections and disk, then cost models, the break-even point of reserved capacity and a decision framework for optimization.
tags: capacity-planning, cost, finops, scalability, architecture, lead
---

:::vi
## 1. Vì sao lead phải làm capacity planning?

Có hai kiểu thất bại đối xứng nhau:

- **Thiếu tài nguyên:** chiến dịch khuyến mãi lớn, traffic gấp 8 lần bình thường, database chạm 100% CPU, hệ thống sập đúng thời điểm doanh thu cao nhất. Autoscaling không cứu được mọi thứ: database thường không tự scale kịp, quota của cloud provider có giới hạn, và instance mới mất vài phút mới phục vụ được.
- **Thừa tài nguyên:** cụm máy được dựng "cho chắc" chạy ở mức 8% CPU quanh năm. Hóa đơn cloud tăng nhanh hơn doanh thu, và đến một lúc ban lãnh đạo yêu cầu cắt giảm khẩn cấp, thường là cắt nhầm chỗ (cắt luôn phần dư địa an toàn).

Capacity planning là **quá trình liên tục** cân bằng giữa hai rủi ro này: hiểu tải hiện tại, dự báo tải tương lai, biết mỗi thành phần chịu được bao nhiêu, và quyết định cần thêm gì, khi nào, với chi phí bao nhiêu. Ở cấp lead/architect, bạn phải trình bày được điều này bằng **con số** với cả đội kỹ thuật lẫn bộ phận tài chính, và giải thích được *vì sao* con số đó đúng.

Lưu ý: mọi giá tiền, thời gian khởi động và hệ số trong bài là **giả định minh họa** để thực hành phép tính. Giá thật thay đổi theo nhà cung cấp, khu vực, loại máy và thời điểm; hãy luôn dùng bảng giá hiện hành và số đo của chính hệ thống bạn.
:::
:::en
## 1. Why must a lead do capacity planning?

There are two symmetric failures:

- **Under-provisioning:** a big promotion, traffic at 8× normal, the database hits 100% CPU, the system falls over right at peak revenue. Autoscaling doesn't save everything: databases usually can't scale fast enough, cloud quotas have limits, and new instances take minutes before they can serve.
- **Over-provisioning:** a cluster built "to be safe" runs at 8% CPU all year. The cloud bill grows faster than revenue, and eventually leadership demands emergency cuts, usually in the wrong places (including the safety headroom).

Capacity planning is a **continuous process** that balances these two risks: understand current load, forecast future load, know what each component can handle, and decide what to add, when, and at what cost. At lead/architect level you must present this in **numbers** to both engineering and finance, and be able to explain *why* those numbers are right.

Note: every price, startup time and coefficient in this article is an **illustrative assumption** for practicing the arithmetic. Real prices vary by provider, region, machine type and time; always use current pricing and measurements from your own system.
:::

:::vi
## 2. Vòng lặp capacity planning

Capacity planning không phải một bảng tính làm một lần. Nó là một vòng lặp, chạy định kỳ (thường hàng quý) và chạy thêm trước mỗi sự kiện lớn. Sơ đồ dưới đây là các bước, theo đúng thứ tự:

1. **Đo (measure):** thu thập throughput, độ trễ và mức sử dụng tài nguyên của hệ thống hiện tại, đặc biệt ở các thời điểm đỉnh.
2. **Mô hình hóa (model):** tìm quan hệ giữa chỉ số kinh doanh (đơn hàng, người dùng) và chỉ số kỹ thuật (request, query, byte). Không có mô hình này, dự báo kinh doanh vô dụng với đội kỹ thuật.
3. **Dự báo (forecast):** kết hợp xu hướng lịch sử với kế hoạch kinh doanh để ra tải mục tiêu.
4. **Đo năng lực (test):** load test để biết mỗi thành phần chịu được bao nhiêu trước khi độ trễ vượt SLO, và thành phần nào gãy trước.
5. **Tính toán và quyết định (decide):** so tải mục tiêu với năng lực, cộng dư địa, ra danh sách hành động và chi phí.
6. **Thực hiện (act):** scale, tối ưu, mua cam kết, xin quota, chuẩn bị phương án suy giảm.
7. **Xem lại (review):** sau sự kiện, so tải thật với dự báo. Sai số dự báo là dữ liệu quý nhất để lần sau dự báo tốt hơn.

Điểm hay bị bỏ qua nhất là bước 7. Một đội không bao giờ so dự báo với thực tế sẽ lặp lại cùng một sai số mãi mãi, hoặc tệ hơn, ngày càng thêm "hệ số an toàn" vô căn cứ và trả tiền cho nó.
:::
:::en
## 2. The capacity planning loop

Capacity planning isn't a spreadsheet you fill once. It's a loop, run periodically (usually quarterly) and additionally before every big event. The diagram below shows the steps, in order:

1. **Measure:** collect throughput, latency and resource utilization of the current system, especially at peaks.
2. **Model:** find the relationship between business metrics (orders, users) and technical metrics (requests, queries, bytes). Without this model, a business forecast is useless to engineering.
3. **Forecast:** combine historical trend with business plans to get a target load.
4. **Test capacity:** load test to learn how much each component handles before latency breaks the SLO, and which component breaks first.
5. **Calculate and decide:** compare target load with capacity, add headroom, produce a list of actions and costs.
6. **Act:** scale, optimize, buy commitments, request quota, prepare degradation plans.
7. **Review:** after the event, compare actual load against the forecast. The forecast error is the most valuable data for forecasting better next time.

The most commonly skipped step is 7. A team that never compares forecast against reality repeats the same error forever, or worse, keeps adding unjustified "safety factors" and paying for them.
:::

```mermaid
flowchart LR
    M["Measure: throughput, latency, utilization at peak"] --> MO["Model: business metric to technical load"]
    MO --> F["Forecast: trend plus business events"]
    F --> T["Load test: capacity and knee point per tier"]
    T --> D["Decide: target vs capacity plus headroom, cost"]
    D --> A["Act: scale, optimize, commit, quota, degrade plan"]
    A --> R["Review: actual vs forecast"]
    R --> M
```

:::vi
## 3. Ba định luật nền tảng

Trước khi tính bất cứ thứ gì, cần nắm ba quan hệ dưới đây. Chúng đúng cho mọi hệ thống xử lý request, từ một web server đến một database, và là "ngữ pháp" của mọi phép tính capacity.

**3.1. Utilization Law: U = X × S**

- `X` là throughput (request/giây), `S` là thời gian phục vụ (service time) mỗi request trên một tài nguyên, `U` là mức sử dụng của tài nguyên đó.
- Ví dụ: mỗi request tốn trung bình 10 ms CPU. Một instance có 4 vCPU thì có 4 giây CPU mỗi giây. Ở 300 request/giây, CPU dùng 300 × 0,01 = 3 giây CPU mỗi giây, tức U = 3/4 = **75%**.
- Đảo lại: năng lực lý thuyết ở 100% CPU là 4 / 0,01 = **400 request/giây**. Đây là trần, không phải con số để vận hành (xem 3.3).
- Định luật này giúp **dự đoán tài nguyên nào sẽ cạn trước**: tính U cho từng tài nguyên (CPU, IOPS đĩa, băng thông, connection) ở tải mục tiêu. Tài nguyên có U cao nhất là nút cổ chai.

**3.2. Little's Law: L = λ × W**

- `λ` là tốc độ request đến, `W` là thời gian trung bình một request nằm trong hệ thống, `L` là số request đang nằm trong hệ thống cùng lúc (concurrency).
- Định luật này không phụ thuộc phân phối traffic, chỉ cần hệ thống ổn định (không tích tụ vô hạn). Đó là lý do nó cực kỳ hữu ích.
- Ví dụ: 2.000 request/giây, độ trễ trung bình 50 ms → L = 2.000 × 0,05 = **100 request đang xử lý cùng lúc**. Nếu mỗi request giữ một thread hay một connection suốt thời gian đó, bạn cần ít nhất 100 thread hay 100 connection trên toàn hệ thống, cộng dư địa cho dao động.
- Hệ quả quan trọng: khi một dependency chậm đi (W tăng), concurrency tăng **ngay cả khi traffic không đổi**. Database chậm từ 5 ms lên 50 ms nghĩa là số connection bị giữ tăng gấp 10. Đó là cơ chế khiến một query chậm làm cạn connection pool rồi kéo sập cả dịch vụ.

**3.3. Lý thuyết hàng đợi: vì sao không chạy ở 90%**

Request không đến đều đặn như máy đếm nhịp; chúng đến ngẫu nhiên, có lúc dồn cục. Khi tài nguyên đang bận, request mới phải xếp hàng. Utilization càng cao, xác suất một request đến đúng lúc tài nguyên đang bận càng lớn, và hàng đợi càng dài. Với mô hình hàng đợi đơn giản nhất (M/M/1: một server, request đến ngẫu nhiên, thời gian phục vụ ngẫu nhiên), thời gian trung bình trong hệ thống là `S / (1 − ρ)`, với ρ là utilization:
:::
:::en
## 3. Three foundational laws

Before calculating anything, you need the three relationships below. They hold for any request-processing system, from a web server to a database, and they are the "grammar" of every capacity calculation.

**3.1. The Utilization Law: U = X × S**

- `X` is throughput (requests/second), `S` is the service time per request on a resource, `U` is that resource's utilization.
- Example: each request costs 10 ms of CPU on average. A 4-vCPU instance has 4 CPU-seconds per second. At 300 requests/second, CPU uses 300 × 0.01 = 3 CPU-seconds per second, so U = 3/4 = **75%**.
- Inverted: the theoretical capacity at 100% CPU is 4 / 0.01 = **400 requests/second**. That's a ceiling, not an operating point (see 3.3).
- This law helps **predict which resource runs out first**: compute U for each resource (CPU, disk IOPS, bandwidth, connections) at the target load. The one with the highest U is the bottleneck.

**3.2. Little's Law: L = λ × W**

- `λ` is the arrival rate, `W` is the average time a request spends in the system, `L` is the number of requests in the system at once (concurrency).
- The law doesn't depend on the traffic distribution; it only needs the system to be stable (not accumulating forever). That's what makes it so useful.
- Example: 2,000 requests/second, 50 ms average latency → L = 2,000 × 0.05 = **100 requests in flight at once**. If each request holds a thread or a connection the whole time, you need at least 100 threads or 100 connections across the system, plus headroom for fluctuation.
- Key consequence: when a dependency slows down (W grows), concurrency grows **even if traffic doesn't change**. A database going from 5 ms to 50 ms means 10× as many connections held. That's the mechanism by which one slow query exhausts a connection pool and takes down a whole service.

**3.3. Queueing theory: why not run at 90%**

Requests don't arrive evenly like a metronome; they arrive randomly, sometimes in bursts. When the resource is busy, new requests wait in a queue. The higher the utilization, the more likely a request arrives while the resource is busy, and the longer the queue. In the simplest queueing model (M/M/1: one server, random arrivals, random service times), the average time in the system is `S / (1 − ρ)`, where ρ is utilization:
:::

| ρ (utilization) | 1 / (1 − ρ) | Thời gian trong hệ thống, S = 10 ms / Time in system, S = 10 ms |
|---|---|---|
| 50% | 2 | 20 ms |
| 70% | 3,3 / 3.3 | 33 ms |
| 80% | 5 | 50 ms |
| 90% | 10 | 100 ms |
| 95% | 20 | 200 ms |
| 99% | 100 | 1.000 ms / 1,000 ms |

:::vi
Đọc bảng: từ 80% lên 90% chỉ thêm 10 điểm phần trăm tải nhưng độ trễ **gấp đôi**; từ 90% lên 95% lại gấp đôi nữa. Hệ thống thật phức tạp hơn M/M/1 (nhiều core, nhiều tầng, thời gian phục vụ ít biến động hơn), nên con số cụ thể khác, nhưng hình dạng đường cong là như nhau: **độ trễ bùng nổ khi gần bão hòa**. Đuôi phân phối (p99) còn tệ hơn trung bình.

Hệ thống có nhiều worker song song (nhiều core, nhiều instance sau load balancer) chịu được utilization cao hơn một chút trước khi hàng đợi bùng nổ, vì xác suất *tất cả* đều bận cùng lúc nhỏ hơn. Đó là lý do một cụm lớn stateless có thể chạy ở 60–70% lúc đỉnh, còn một database primary đơn lẻ nên thận trọng hơn: nó là một "server" duy nhất cho phần ghi, và không có chỗ nào để tràn sang.

Ngoài hàng đợi, dư địa còn phải che ba thứ: **đột biến ngắn** mà số liệu trung bình theo phút che mất, **mất một phần hệ thống** (một instance, một zone) mà phần còn lại phải gánh, và **thời gian chờ autoscaling** (mục 6).
:::
:::en
Reading the table: going from 80% to 90% adds only 10 percentage points of load but **doubles** latency; going from 90% to 95% doubles it again. Real systems are more complex than M/M/1 (many cores, many tiers, less variable service times), so the exact numbers differ, but the shape of the curve is the same: **latency explodes near saturation**. The tail (p99) is worse than the average.

Systems with many parallel workers (many cores, many instances behind a load balancer) tolerate somewhat higher utilization before the queue explodes, because the probability that *all* of them are busy at once is smaller. That's why a large stateless cluster can run at 60–70% at peak, while a single primary database deserves more caution: it is the one "server" for writes, with nowhere to overflow.

Beyond queueing, headroom must also cover three things: **short bursts** hidden by per-minute averages, **losing part of the system** (an instance, a zone) whose load the rest must absorb, and **autoscaling lag** (section 6).
:::

:::vi
## 4. Bước 1: đo tải hiện tại và dự báo

**Đo đúng thứ cần đo.** Trung bình là con số nguy hiểm nhất trong capacity planning. Hệ thống phải chịu được **đỉnh**, không phải trung bình. Thu thập:
- **Throughput:** request/giây theo endpoint, theo giờ trong ngày, theo ngày trong tuần, theo mùa (Tết, 11/11, Black Friday).
- **Độ phân giải đủ mịn:** số liệu trung bình theo 5 phút có thể là 1.500 request/giây trong khi bên trong có những giây lên 3.000. Đo đỉnh ở độ phân giải giây hoặc ít nhất là phút cho các thời điểm quan trọng.
- **Tỉ lệ đỉnh/trung bình:** với ứng dụng tiêu dùng, đỉnh giờ cao điểm thường gấp vài lần trung bình ngày; ngày khuyến mãi còn cao hơn nhiều. Đo của chính bạn thay vì dùng con số chung.
- **Mức sử dụng tài nguyên** (CPU, bộ nhớ, IOPS, băng thông, connection) song song với throughput, để biết **tài nguyên tăng theo tải như thế nào**. Nếu CPU tăng tuyến tính theo request thì dễ ngoại suy; nếu bộ nhớ tăng theo số người dùng đồng thời thì phải dự báo theo chỉ số khác.
- **Độ trễ p95/p99** song song: hệ thống "chịu được" một mức tải chỉ khi độ trễ vẫn đạt SLO.

**Dự báo** kết hợp hai nguồn:
- **Xu hướng tự nhiên** từ dữ liệu lịch sử. Tăng trưởng là **lũy kế**, không cộng dồn tuyến tính: 5%/tháng không phải 60%/năm mà là 1,05^12 ≈ **1,8 lần** sau 12 tháng.
- **Sự kiện kinh doanh** mà dữ liệu lịch sử không biết: ra mắt thị trường mới, chiến dịch marketing, tính năng mới thay đổi hành vi (thêm video thì băng thông và storage tăng vọt), hợp đồng với khách hàng doanh nghiệp lớn. Phải **hỏi** bộ phận sản phẩm và kinh doanh; capacity planning không thể làm một mình trong phòng kỹ thuật.

**Mô hình quy đổi.** Đơn vị dự báo tốt nhất là **chỉ số kinh doanh** (đơn hàng/giờ, người dùng hoạt động), rồi quy đổi sang chỉ số kỹ thuật bằng hệ số đo từ trace thật. Ví dụ (giả định): mỗi đơn hàng hoàn tất tạo khoảng 40 API call (xem sản phẩm, giỏ hàng, thanh toán, polling trạng thái) và 15 query database. Khi kinh doanh nói "Tết năm nay dự kiến 30.000 đơn/giờ lúc cao điểm":
- 30.000 × 40 / 3.600 ≈ **333 request/giây** do luồng đặt hàng sinh ra.
- 30.000 × 15 / 3.600 = **125 query/giây** lên database từ luồng này.

Cẩn thận: người dùng *không* mua cũng tạo tải. Nếu tỉ lệ chuyển đổi là 2%, cứ 1 người mua có khoảng 49 người chỉ xem; lượng xem sản phẩm có thể lớn hơn luồng đặt hàng nhiều lần. Mô hình phải tính cả phễu, không chỉ đơn thành công.
:::
:::en
## 4. Step 1: measure current load and forecast

**Measure the right things.** The average is the most dangerous number in capacity planning. The system must survive the **peak**, not the average. Collect:
- **Throughput:** requests/second per endpoint, by hour of day, day of week, and season (Lunar New Year, 11/11, Black Friday).
- **Fine enough resolution:** a 5-minute average might say 1,500 requests/second while individual seconds inside it hit 3,000. Measure peaks at per-second or at least per-minute resolution for the moments that matter.
- **Peak-to-average ratio:** for consumer apps, the peak hour is often several times the daily average; promotion days go much higher. Measure your own instead of using generic numbers.
- **Resource utilization** (CPU, memory, IOPS, bandwidth, connections) alongside throughput, to learn **how resources grow with load**. If CPU grows linearly with requests, extrapolation is easy; if memory grows with concurrent users, you must forecast a different metric.
- **p95/p99 latency** alongside: a system "handles" a load level only if latency still meets the SLO.

**Forecasting** combines two sources:
- **Organic trend** from history. Growth **compounds**: 5%/month isn't 60%/year but 1.05^12 ≈ **1.8×** after 12 months.
- **Business events** history doesn't know about: new market launches, marketing campaigns, features that change behavior (adding video makes bandwidth and storage jump), a contract with a large enterprise customer. You must **ask** product and sales; capacity planning can't be done alone inside engineering.

**The conversion model.** The best forecasting unit is a **business metric** (orders/hour, active users), converted into technical metrics using coefficients measured from real traces. Example (assumed): each completed order generates about 40 API calls (product views, cart, checkout, status polling) and 15 database queries. When the business says "we expect 30,000 orders/hour at this year's peak":
- 30,000 × 40 / 3,600 ≈ **333 requests/second** generated by the order flow.
- 30,000 × 15 / 3,600 = **125 queries/second** on the database from this flow.

Careful: users who *don't* buy also create load. With a 2% conversion rate, every buyer comes with about 49 browsers; product views can exceed the order flow many times over. The model must cover the whole funnel, not just successful orders.
:::

:::vi
## 5. Bước 2: đo năng lực bằng load test và tìm điểm gãy

Dự báo tải chỉ có ý nghĩa khi biết **năng lực** của từng thành phần. Thông số phần cứng và benchmark trên mạng không cho bạn con số đó, vì năng lực phụ thuộc vào code, dữ liệu và cách dùng của chính bạn. Cách duy nhất đáng tin là **load test** (chi tiết công cụ ở [Profiling và load testing backend](#/backend/senior/performance-profiling)). Quy trình:

1. **Chuẩn bị kịch bản giống traffic thật:** tỉ lệ endpoint lấy từ log production (ví dụ 70% xem sản phẩm, 20% giỏ hàng, 10% thanh toán), dữ liệu kích thước giống production (database 10 GB và 500 GB cho kết quả rất khác nhau vì cache).
2. **Dùng mô hình tải mở (open model):** bộ sinh tải gửi request theo tốc độ cố định (ví dụ 200 request/giây), không chờ response trước mới gửi tiếp. Mô hình đóng (mỗi user ảo chờ response rồi mới gửi tiếp) tự giảm tốc khi hệ thống chậm, che mất hàng đợi đang dài ra; người dùng thật thì không lịch sự như vậy.
3. **Tăng tải theo bậc** trên một instance (hoặc một cụm nhỏ), giữ mỗi bậc vài phút để hệ thống ổn định, ghi throughput thực đạt, p50/p99 và utilization từng tài nguyên.
4. **Tìm điểm gãy (knee point):** bậc tải mà sau đó p99 tăng vọt trong khi throughput gần như không tăng thêm, hoặc tỉ lệ lỗi bắt đầu tăng.
5. **Xác định tài nguyên giới hạn** tại điểm gãy: tài nguyên nào chạm trần trước (CPU, connection pool, IOPS, một lock trong code, rate limit bên ngoài). Áp dụng Utilization Law để kiểm tra chéo.

Kết quả minh họa của một instance 4 vCPU (giả định, khớp với ví dụ ở mục 3.1: 10 ms CPU mỗi request):
:::
:::en
## 5. Step 2: measure capacity with load tests and find the knee

A load forecast is only meaningful if you know the **capacity** of each component. Hardware specs and internet benchmarks don't give you that number, because capacity depends on your own code, data and usage. The only trustworthy way is **load testing** (tooling details in [Backend profiling and load testing](#/backend/senior/performance-profiling)). The process:

1. **Prepare a realistic scenario:** endpoint mix taken from production logs (e.g. 70% product views, 20% cart, 10% checkout), production-sized data (a 10 GB and a 500 GB database behave very differently because of caching).
2. **Use an open load model:** the generator sends requests at a fixed rate (e.g. 200 requests/second) without waiting for responses. A closed model (each virtual user waits for a response before sending the next) slows itself down when the system slows, hiding the growing queue; real users aren't that polite.
3. **Ramp load in steps** on one instance (or a small cluster), holding each step a few minutes to stabilize, recording achieved throughput, p50/p99 and per-resource utilization.
4. **Find the knee point:** the step beyond which p99 shoots up while throughput barely increases, or the error rate starts climbing.
5. **Identify the limiting resource** at the knee: which one hits its ceiling first (CPU, connection pool, IOPS, a lock in the code, an external rate limit). Cross-check with the Utilization Law.

Illustrative results for one 4-vCPU instance (assumed, consistent with section 3.1: 10 ms of CPU per request):
:::

| Tải gửi / Offered load | Throughput đạt / Achieved | CPU | p50 | p99 | Lỗi / Errors |
|---|---|---|---|---|---|
| 100 rps | 100 rps | 25% | 12 ms | 30 ms | 0% |
| 200 rps | 200 rps | 50% | 14 ms | 45 ms | 0% |
| 250 rps | 250 rps | 63% | 16 ms | 70 ms | 0% |
| 300 rps | 298 rps | 75% | 22 ms | 180 ms | 0% |
| 350 rps | 330 rps | 88% | 60 ms | 900 ms | 0,5% / 0.5% |
| 400 rps | 335 rps | 97% | 400 ms | timeout | 8% |

:::vi
Đọc bảng: tới 250 rps mọi thứ tuyến tính và p99 dưới SLO 300 ms. Ở 300 rps p99 bắt đầu tăng nhanh (vẫn trong SLO nhưng dư địa mỏng). Từ 350 rps throughput gần như đứng yên trong khi độ trễ bùng nổ: request vào nhiều hơn request ra, hàng đợi dài dần, đúng như lý thuyết ở mục 3.3. Năng lực ta ghi vào kế hoạch là **250 rps/instance**, không phải 400 rps của phép tính lý thuyết, và càng không phải 335 rps throughput tối đa đo được.

**Các giới hạn không phải CPU** hay bị quên, cần kiểm tra riêng:
- `max_connections` của database và tổng connection pool của mọi instance (xem [Connection pool](#/backend/middle/connection-pooling)).
- Quota của cloud provider (số vCPU tối đa mỗi khu vực, số IP, giới hạn API). Xin tăng quota mất thời gian, phải làm trước nhiều tuần.
- Rate limit của bên thứ ba (cổng thanh toán, SMS, API bản đồ).
- Số partition của Kafka giới hạn số consumer song song trong một group; hot partition, hot key.
- Kích thước bảng và index vượt RAM: hiệu năng database giảm đột ngột khi working set không còn vừa bộ nhớ đệm, vì đọc chuyển từ RAM xuống đĩa.
- Thời gian khởi động instance mới so với tốc độ tăng traffic.
:::
:::en
Reading the table: up to 250 rps everything is linear and p99 is under the 300 ms SLO. At 300 rps p99 starts climbing fast (still within SLO, but thin margin). From 350 rps throughput barely moves while latency explodes: more requests come in than go out, the queue grows, exactly as section 3.3 predicts. The capacity we write into the plan is **250 rps/instance**, not the theoretical 400 rps, and certainly not the 335 rps maximum throughput measured.

**Non-CPU limits** people forget, which need checking separately:
- The database's `max_connections` and the combined connection pools of all instances (see [Connection pooling](#/backend/middle/connection-pooling)).
- Cloud provider quotas (max vCPUs per region, IPs, API limits). Quota increases take time and must be requested weeks ahead.
- Third-party rate limits (payment gateways, SMS, map APIs).
- Kafka partition count caps parallel consumers within a group; hot partitions, hot keys.
- Tables and indexes outgrowing RAM: database performance drops suddenly once the working set no longer fits in the buffer cache, because reads move from memory to disk.
- New instance startup time versus how fast traffic rises.
:::

:::vi
## 6. Vì sao autoscaling luôn phản ứng trễ

Nhiều người nghĩ "có autoscaling rồi thì khỏi lo capacity". Hãy đi qua chuỗi sự kiện khi traffic tăng đột ngột, từng bước, để thấy vì sao điều đó sai:

1. **Thu thập metric:** agent gửi CPU mỗi khoảng thời gian (ví dụ mỗi phút) và hệ thống tính trung bình. Đột biến chỉ hiện ra sau khi khoảng đo kết thúc.
2. **Đánh giá điều kiện:** để tránh scale vì nhiễu, chính sách thường yêu cầu vượt ngưỡng trong vài khoảng liên tiếp.
3. **Cấp phát instance:** cloud provider tìm capacity, tạo máy, gắn ổ đĩa và mạng.
4. **Khởi động:** OS boot, kéo container image, khởi động runtime.
5. **Làm nóng (warm-up):** ứng dụng mở connection pool, nạp cấu hình, cache còn lạnh; với runtime có JIT, code chưa được tối ưu nên những phút đầu chậm hơn.
6. **Health check:** load balancer chỉ gửi traffic khi instance vượt qua vài lần health check liên tiếp.

Cộng các bước (giả định cho ví dụ): 2 phút phát hiện + 1–2 phút cấp phát và khởi động + 1 phút warm-up và health check ≈ **4–5 phút** từ lúc traffic tăng đến lúc instance mới thực sự gánh tải. Bảng dưới là một đợt flash sale bắt đầu lúc 20:00 với thông báo đẩy tới toàn bộ người dùng, cụm đang có 12 instance × 250 rps = 3.000 rps năng lực:
:::
:::en
## 6. Why autoscaling always reacts late

Many people think "we have autoscaling, so capacity isn't a concern". Walk through the chain of events when traffic jumps suddenly, step by step, to see why that's wrong:

1. **Metric collection:** an agent reports CPU every interval (e.g. every minute) and the system averages it. A spike only shows up after the interval closes.
2. **Policy evaluation:** to avoid scaling on noise, the policy usually requires the threshold to be breached for several consecutive intervals.
3. **Provisioning:** the cloud provider finds capacity, creates the machine, attaches disk and network.
4. **Startup:** the OS boots, pulls the container image, starts the runtime.
5. **Warm-up:** the application opens its connection pool, loads configuration, caches are cold; with JIT runtimes, code isn't optimized yet, so the first minutes are slower.
6. **Health checks:** the load balancer only sends traffic once the instance passes several consecutive health checks.

Adding the steps (assumed for the example): 2 minutes to detect + 1–2 minutes to provision and boot + 1 minute warm-up and health checks ≈ **4–5 minutes** from the traffic rise until new instances actually carry load. The table below is a flash sale starting at 20:00 with a push notification to all users, on a cluster of 12 instances × 250 rps = 3,000 rps of capacity:
:::

| Thời điểm / Time | Traffic | Instance phục vụ / Serving | Năng lực / Capacity | Trạng thái / State |
|---|---|---|---|---|
| 19:59 | 1.800 rps / 1,800 rps | 12 | 3.000 / 3,000 | OK |
| 20:00 | 6.000 / 6,000 | 12 | 3.000 / 3,000 | ❌ queue grows, p99 explodes |
| 20:02 | 7.500 / 7,500 | 12 | 3.000 / 3,000 | ❌ alarm fires, scale-out starts |
| 20:04 | 8.000 / 8,000 | 12 | 3.000 / 3,000 | ❌ timeouts, client retries add load |
| 20:05 | 8.500 / 8,500 | 30 | 7.500 / 7,500 | ⚠️ new instances warming up |
| 20:07 | 9.000 / 9,000 | 40 | 10.000 / 10,000 | ✅ recovered |

:::vi
Năm phút đầu của flash sale, đúng lúc người dùng háo hức nhất, hệ thống gần như sập. Tệ hơn, client timeout rồi retry, làm tải tăng thêm đúng lúc hệ thống yếu nhất (xem [Resilience](#/backend/senior/resilience)). Và autoscaling chỉ cứu tầng stateless: database không thể "thêm instance" trong vài phút.

Cách xử lý đúng với đỉnh **dự đoán được**: **scheduled scaling**, scale trước theo lịch (ví dụ 19:30 nâng lên 40 instance), làm nóng cache trước, và báo trước cho cloud provider nếu cần lượng capacity lớn bất thường. Autoscaling theo metric vẫn cần, nhưng để xử lý phần dao động **không** dự đoán được và để thu nhỏ lại sau sự kiện. Với đỉnh dốc không báo trước, giải pháp là dư địa thường trực đủ lớn cộng với cơ chế suy giảm có kiểm soát (rate limit, hàng đợi ảo, tắt tính năng phụ).

Sơ đồ sau tóm tắt chuỗi sự kiện ở trên theo thời gian.
:::
:::en
For the first five minutes of the flash sale, exactly when users are most eager, the system is nearly down. Worse, clients time out and retry, adding load right when the system is weakest (see [Resilience](#/backend/senior/resilience)). And autoscaling only rescues the stateless tier: a database can't "add instances" in a few minutes.

The right approach for **predictable** peaks: **scheduled scaling**, scaling ahead of time on a schedule (e.g. at 19:30 go to 40 instances), pre-warming caches, and warning the cloud provider if you need an unusually large amount of capacity. Metric-based autoscaling is still needed, but for the **unpredictable** fluctuation and for scaling back in after the event. For steep, unannounced peaks, the answer is enough standing headroom plus controlled degradation (rate limiting, a virtual waiting room, switching off non-essential features).

The diagram below summarizes that chain of events over time.
:::

```mermaid
sequenceDiagram
    participant U as Users
    participant LB as Load balancer
    participant MON as Metrics and alarm
    participant ASG as Autoscaler
    participant NEW as New instances
    U->>LB: traffic jumps 3x at 20:00
    LB->>LB: existing instances saturate, queues grow
    MON->>MON: wait for interval to close, breach N times
    MON->>ASG: alarm at about 20:02
    ASG->>NEW: provision, boot, pull image
    NEW->>NEW: warm-up, open pools, JIT, cold cache
    NEW->>LB: pass health checks
    LB->>NEW: start routing traffic at about 20:05
    Note over U,NEW: 4-5 minutes of overload, fix with scheduled pre-scaling
```

:::vi
## 7. Bước 3: một bài tính hoàn chỉnh

**Bối cảnh (giả định):** API đặt hàng hiện chạy 12 instance, đỉnh thường ngày 1.800 request/giây. Load test ở mục 5 cho thấy một instance chịu ổn định **250 request/giây** với p99 đạt SLO 300 ms. Kinh doanh dự báo đỉnh Tết gấp **5 lần** đỉnh thường ngày. Chạy trên 3 availability zone.

**7.1. Tầng ứng dụng**
1. Đỉnh Tết: 1.800 × 5 = **9.000 request/giây**.
2. Mục tiêu utilization 65% của năng lực đo được (dư địa cho đột biến ngắn và độ trễ autoscaling): mỗi instance phục vụ 250 × 0,65 ≈ **162 request/giây**.
3. Số instance: 9.000 / 162 ≈ 55,6 → **56 instance**.
4. Dự phòng mất một zone: nếu mất 1 trong 3 zone, 2 zone còn lại phải gánh đủ 56 instance, tức mỗi zone cần 28, tổng cộng 28 × 3 = **84 instance**.

Bước 4 là **chi phí của độ sẵn sàng**: thêm 28 instance, với giá giả định 70 USD/instance/tháng là khoảng 1.960 USD/tháng nếu chạy cả tháng (chỉ vài ngày Tết thì ít hơn nhiều). Có thể chấp nhận độ trễ tăng tạm thời khi mất zone để giảm con số này, nhưng đó là **quyết định kinh doanh**: so 1.960 USD với doanh thu mất đi nếu sập một giờ cao điểm Tết. Lead phải đặt câu hỏi đó lên bàn, không tự quyết thay.

**7.2. Connection tới database (Little's Law)**
1. Giả sử mỗi instance có connection pool 20 → 84 × 20 = **1.680 connection** có thể mở.
2. Giả sử database được cấu hình `max_connections` = 500. Vượt xa. Nếu không xử lý, đợt scale-out đúng lúc cao điểm sẽ làm instance mới lỗi "too many connections".
3. Thực tế cần bao nhiêu? Mỗi request giữ connection trung bình 6 ms (tổng thời gian các query). L = 9.000 × 0,006 = **54 connection bận cùng lúc** trung bình. Cộng dư địa cho dao động và cho lúc DB chậm (W tăng thì L tăng), vài trăm connection thật là đủ.
4. Giải pháp: giảm pool mỗi instance (ví dụ 5), hoặc đặt một connection pooler (như PgBouncer với PostgreSQL) giữa ứng dụng và database để hàng nghìn connection phía client dùng chung vài trăm connection thật. Bài học: **thêm instance ứng dụng có thể làm sập database** dù tải query không đổi.

**7.3. Tầng database**
1. Mỗi request tới API này trung bình 3 query ghi và 8 query đọc (đo từ trace). Ở 9.000 request/giây: **27.000 ghi/giây** và **72.000 đọc/giây**.
2. Primary hiện tại đo được chịu khoảng 8.000 ghi/giây trước khi độ trễ tăng. 27.000 vượt xa; nâng cấp máy lớn hơn (vertical scaling) có giới hạn. Đây là phát hiện quan trọng nhất của bài tập: **nút cổ chai thật nằm ở database, không phải tầng ứng dụng**.
3. Các lựa chọn, theo thứ tự chi phí và rủi ro tăng dần (sơ đồ bên dưới):
   - Giảm số ghi mỗi request: gộp câu lệnh, bỏ ghi không cần thiết, đẩy ghi phụ (log, thống kê, thông báo) ra queue bất đồng bộ. Giả sử còn 1,2 ghi/request → 10.800 ghi/giây.
   - Đưa đọc sang replica và cache: 72.000 đọc với tỉ lệ cache hit 90% còn 7.200 đọc xuống DB, chia cho các replica (lưu ý replication lag, xem [Replication và consistency](#/backend/senior/consistency-replication)).
   - San phẳng đỉnh bằng queue (queue-based load leveling): nhận đơn nhanh vào queue, xử lý theo tốc độ DB chịu được. 10.800 ghi/giây đỉnh trong 15 phút có thể được xử lý ở 8.000 ghi/giây nếu người dùng chấp nhận xác nhận đơn trễ vài phút.
   - Cuối cùng mới là sharding (xem [Scale hệ thống](#/backend/senior/scaling)): dự án nhiều tháng, không làm kịp trong vài tuần trước Tết.

**7.4. Tầng lưu trữ**
Mỗi đơn khoảng 5 KB trên tất cả các bảng kể cả index; trung bình 400.000 đơn/ngày → 2 GB/ngày ≈ **730 GB/năm**; với 3 bản sao (primary + 2 replica) là khoảng **2,2 TB/năm** dung lượng đĩa, chưa tính backup, WAL và dung lượng tạm khi tạo index. Lên kế hoạch dung lượng đĩa trước 6–12 tháng, vì hết đĩa database là sự cố nghiêm trọng, và mở rộng đĩa của một số dịch vụ managed có giới hạn về tần suất.

**Bài học:** phép tính đơn giản, nhưng nó biến câu hỏi mơ hồ "Tết có chịu nổi không?" thành danh sách hành động cụ thể có thứ tự ưu tiên, và chỉ ra rằng thêm máy chủ ứng dụng là phần dễ, phần khó là database và các giới hạn không phải CPU.
:::
:::en
## 7. Step 3: a complete worked calculation

**Context (assumed):** the order API runs 12 instances, with a normal daily peak of 1,800 requests/second. The load test in section 5 showed one instance handles **250 requests/second** steadily with p99 within the 300 ms SLO. The business forecasts the holiday peak at **5×** the normal daily peak. We run across 3 availability zones.

**7.1. Application tier**
1. Holiday peak: 1,800 × 5 = **9,000 requests/second**.
2. Target utilization of 65% of measured capacity (headroom for short bursts and autoscaling lag): each instance serves 250 × 0.65 ≈ **162 requests/second**.
3. Instance count: 9,000 / 162 ≈ 55.6 → **56 instances**.
4. Zone-loss redundancy: if 1 of 3 zones goes down, the remaining 2 must carry all 56 instances, so each zone needs 28, for a total of 28 × 3 = **84 instances**.

Step 4 is **the cost of availability**: 28 extra instances at an assumed 70 USD/instance/month is about 1,960 USD/month if run all month (much less for just the holiday days). You could accept temporarily higher latency on zone loss to reduce that number, but that's a **business decision**: weigh 1,960 USD against revenue lost if the system is down for one peak holiday hour. A lead puts that question on the table rather than deciding it silently.

**7.2. Database connections (Little's Law)**
1. Suppose each instance has a connection pool of 20 → 84 × 20 = **1,680 connections** may be opened.
2. Suppose the database is configured with `max_connections` = 500. Far over. Unaddressed, the scale-out at peak will make new instances fail with "too many connections".
3. How many are actually needed? Each request holds a connection for 6 ms on average (total query time). L = 9,000 × 0.006 = **54 busy connections** on average. Adding headroom for fluctuation and for when the DB slows (W grows, so L grows), a few hundred real connections is plenty.
4. Fix: shrink each instance's pool (e.g. to 5), or place a connection pooler (such as PgBouncer for PostgreSQL) between the application and the database so thousands of client-side connections share a few hundred real ones. Lesson: **adding application instances can take down the database** even when query load doesn't change.

**7.3. Database tier**
1. Each request to this API makes on average 3 write queries and 8 read queries (from traces). At 9,000 requests/second: **27,000 writes/second** and **72,000 reads/second**.
2. The current primary was measured at about 8,000 writes/second before latency rises. 27,000 is far beyond that; a bigger machine (vertical scaling) has limits. This is the most important finding of the exercise: **the real bottleneck is the database, not the application tier**.
3. Options, in order of increasing cost and risk (diagram below):
   - Reduce writes per request: batch statements, drop unnecessary writes, push side writes (logs, stats, notifications) to an async queue. Suppose that gets to 1.2 writes/request → 10,800 writes/second.
   - Move reads to replicas and cache: 72,000 reads at a 90% cache hit rate leaves 7,200 reads hitting the DB, spread across replicas (mind replication lag, see [Replication and consistency](#/backend/senior/consistency-replication)).
   - Flatten the peak with a queue (queue-based load leveling): accept orders quickly into a queue, process at the rate the DB can sustain. A 15-minute peak of 10,800 writes/second can be processed at 8,000 writes/second if users accept order confirmation a few minutes late.
   - Only then sharding (see [Scaling](#/backend/senior/scaling)): a multi-month project, not doable in the weeks before the holiday.

**7.4. Storage tier**
Each order is about 5 KB across all tables including indexes; 400,000 orders/day on average → 2 GB/day ≈ **730 GB/year**; with 3 copies (primary + 2 replicas) that's about **2.2 TB/year** of disk, before backups, WAL and temporary space for index builds. Plan disk 6–12 months ahead, because a database running out of disk is a severe incident, and some managed services limit how often you can grow a disk.

**Lesson:** the arithmetic is simple, but it turns the vague question "will we survive the holiday?" into a concrete, prioritized action list, and shows that adding app servers is the easy part; the hard parts are the database and the non-CPU limits.
:::

```mermaid
flowchart TD
    S["DB writes at target exceed measured capacity"] --> A{"Can writes per request be cut?"}
    A -- "Yes" --> A1["Batch, drop, move side writes to a queue"]
    A1 --> B{"Still over capacity?"}
    A -- "No" --> B
    B -- "No" --> OK["Done, re-run load test"]
    B -- "Yes" --> C{"Is the peak short and is delay acceptable?"}
    C -- "Yes" --> C1["Queue-based load leveling"]
    C1 --> OK
    C -- "No" --> D{"Bigger machine enough?"}
    D -- "Yes" --> D1["Vertical scale, plan next step"]
    D1 --> OK
    D -- "No" --> E["Sharding: multi-month project, start early"]
```

:::vi
## 8. Mô hình chi phí và đơn vị kinh tế

Ở cấp lead, chi phí là một chiều thiết kế ngang hàng với hiệu năng và độ sẵn sàng. Công cụ hữu ích nhất là **chi phí trên mỗi đơn vị kinh doanh** (unit economics): chi phí hạ tầng cho mỗi đơn hàng, mỗi người dùng hoạt động hàng tháng, mỗi GB video phát.

**Ví dụ (giá giả định):** hóa đơn hạ tầng hàng tháng gồm compute 84 instance × 70 USD = 5.880 USD; database (primary + 2 replica) 3 × 1.500 USD = 4.500 USD; cache 900 USD; băng thông ra internet và CDN 2.000 USD; log và observability 1.700 USD. Tổng khoảng **15.000 USD/tháng**. Với 12 triệu đơn/tháng, chi phí hạ tầng là 15.000 / 12.000.000 ≈ **0,00125 USD/đơn**, tức khoảng 0,125 cent.

Con số này có ích vì:
- **So với doanh thu mỗi đơn:** nếu biên lợi nhuận mỗi đơn là vài USD thì chi phí hạ tầng không phải vấn đề, và tối ưu chi phí kém ưu tiên hơn tốc độ ra tính năng.
- **Theo dõi theo thời gian:** nếu chi phí mỗi đơn **tăng** khi quy mô tăng, kiến trúc có vấn đề. Thường hệ thống nên rẻ hơn trên mỗi đơn vị khi lớn lên, vì chi phí cố định (control plane, observability nền, đội vận hành) được chia cho nhiều đơn hơn.
- **Ra quyết định có căn cứ:** tính năng mới làm chi phí mỗi đơn tăng gấp đôi có đáng không?

**Phân tách chi phí cố định và biến đổi.** Compute tăng gần tuyến tính theo tải; database tăng theo bậc thang (đến ngưỡng thì phải nhảy lên máy lớn hơn hoặc thêm shard); observability thường tăng theo số request và số log line; egress tăng theo byte phục vụ. Khi dự báo chi phí cho tải gấp đôi, tính từng nhóm theo quy luật riêng của nó thay vì nhân cả hóa đơn lên 2.

**Chi phí ẩn hay bị bỏ quên:**
- **Băng thông ra ngoài (egress)** và **truyền dữ liệu giữa các zone/region**: thường bị đánh giá thấp, có thể chiếm phần đáng kể với hệ thống truyền nhiều dữ liệu. Thiết kế giữ traffic trong cùng zone khi có thể, và đặt CDN trước nội dung tĩnh.
- **Log và observability:** log mọi request ở mức debug có thể tốn hơn chính compute. Lấy mẫu trace, giảm log ồn, đặt thời gian lưu giữ hợp lý.
- **Môi trường không phải production:** staging và dev chạy 24/7 với cấu hình như production. Tắt ngoài giờ làm việc hoặc thu nhỏ: một môi trường chỉ chạy 12 giờ × 5 ngày = 60 giờ/tuần thay vì 168 giờ tiết kiệm khoảng 64% compute của nó.
- **Tài nguyên bị bỏ quên:** ổ đĩa không gắn vào máy nào, snapshot cũ, load balancer không dùng, IP tĩnh không gắn.
- **Chi phí con người:** hệ thống tự vận hành (self-managed Kafka, Elasticsearch, Kubernetes) rẻ hơn trên hóa đơn nhưng tốn thời gian kỹ sư. Một kỹ sư dành một nửa thời gian vận hành cụm tự quản lý thường đắt hơn chênh lệch giá dịch vụ managed.
:::
:::en
## 8. Cost models and unit economics

At lead level, cost is a design dimension on par with performance and availability. The most useful tool is **cost per business unit** (unit economics): infrastructure cost per order, per monthly active user, per GB of video streamed.

**Example (assumed prices):** the monthly infrastructure bill is compute 84 instances × 70 USD = 5,880 USD; database (primary + 2 replicas) 3 × 1,500 USD = 4,500 USD; cache 900 USD; internet egress and CDN 2,000 USD; logs and observability 1,700 USD. About **15,000 USD/month** in total. At 12 million orders/month, infrastructure costs 15,000 / 12,000,000 ≈ **0.00125 USD/order**, about 0.125 cents.

This number is useful because:
- **Compare with revenue per order:** if margin per order is a few dollars, infrastructure cost isn't the problem, and cost optimization ranks below feature velocity.
- **Track it over time:** if cost per order **rises** as scale grows, the architecture has a problem. Systems usually get cheaper per unit as they grow, because fixed costs (control plane, baseline observability, the ops team) are spread across more orders.
- **Make grounded decisions:** is a feature that doubles cost per order worth it?

**Separate fixed and variable costs.** Compute grows roughly linearly with load; databases grow in steps (at a threshold you jump to a bigger machine or add a shard); observability usually grows with request count and log lines; egress grows with bytes served. When forecasting cost for 2× load, compute each group by its own rule instead of multiplying the whole bill by 2.

**Hidden costs people forget:**
- **Internet egress** and **cross-zone/cross-region data transfer**: often underestimated, potentially a significant share for data-heavy systems. Design to keep traffic within a zone where possible, and put a CDN in front of static content.
- **Logs and observability:** logging every request at debug level can cost more than the compute itself. Sample traces, cut noisy logs, set sensible retention.
- **Non-production environments:** staging and dev running 24/7 at production size. Shut down off-hours or shrink: an environment running 12 hours × 5 days = 60 hours/week instead of 168 saves about 64% of its compute.
- **Forgotten resources:** unattached disks, old snapshots, unused load balancers, unattached static IPs.
- **People cost:** self-managed systems (Kafka, Elasticsearch, Kubernetes) are cheaper on the bill but cost engineering time. An engineer spending half their time running a self-managed cluster usually costs more than the price difference of the managed service.
:::

:::vi
## 9. Đòn bẩy tối ưu, điểm hòa vốn và khung ra quyết định

Theo thứ tự thường mang lại hiệu quả cao nhất trên công sức bỏ ra:

1. **Dọn dẹp và right-sizing:** xóa tài nguyên bị bỏ quên; hạ cấp instance chạy ở mức sử dụng thấp kéo dài (ví dụ p95 CPU dưới 20% trong cả tháng). Ít rủi ro, kết quả nhanh.
2. **Cam kết sử dụng** (reserved instance, savings plan, committed use discount tùy nhà cung cấp) cho **phần tải nền ổn định**.
3. **Spot/preemptible instance** cho tải chịu được gián đoạn: batch job, CI runner, worker xử lý queue có retry. Giá rẻ hơn nhiều nhưng có thể bị thu hồi bất cứ lúc nào, nên không dùng cho thành phần stateful quan trọng.
4. **Autoscaling** theo tải thực, kết hợp **scheduled scaling** cho đỉnh dự đoán được (mục 6).
5. **Tối ưu kiến trúc:** cache tốt hơn giảm tải database; nén dữ liệu giảm egress; chuyển dữ liệu cũ sang lớp lưu trữ rẻ (lifecycle policy cho object storage); tối ưu query chậm. Công sức nhiều hơn nhưng hiệu quả bền vững.
6. **Tối ưu code:** profiling tìm hot path. Chỉ đáng làm khi compute là phần lớn chi phí và quy mô đủ lớn để phần trăm tiết kiệm thành số tiền đáng kể.

**Điểm hòa vốn của cam kết sử dụng.** Cơ chế: bạn trả giá thấp hơn mỗi giờ, nhưng trả cho **mọi giờ** trong kỳ cam kết, dù có dùng hay không. Giả sử giá cam kết bằng 60% giá on-demand (giả định; mức giảm thật tùy nhà cung cấp, thời hạn và hình thức trả trước):
- On-demand: trả `giá × số giờ dùng`.
- Cam kết: trả `0,6 × giá × toàn bộ giờ trong tháng`.
- Hòa vốn khi số giờ dùng = 60% số giờ trong tháng. Instance chạy hơn 60% thời gian thì cam kết có lợi; dưới mức đó thì on-demand rẻ hơn.

Áp dụng cho cụm có tải dao động từ 12 instance (ban đêm) đến 30 instance (giờ cao điểm): 12 instance chạy 24/7 (100% thời gian) → cam kết. Phần instance chỉ chạy trong khoảng 6 giờ cao điểm mỗi ngày (25% thời gian) → để on-demand và autoscaling. Phần ở giữa thì tính theo đúng số giờ chạy thực tế từ lịch sử. Sai lầm phổ biến là cam kết theo **đỉnh**, rồi trả tiền cho máy ngồi không suốt đêm.

**Khung quyết định cho mọi đề xuất tối ưu:** tiết kiệm hàng tháng × 12 so với chi phí kỹ sư để thực hiện và duy trì, cộng rủi ro ảnh hưởng độ tin cậy. Ví dụ: một dự án tiết kiệm 800 USD/tháng (9.600 USD/năm) mà tốn hai kỹ sư trong một tháng thì thường không đáng bằng một tính năng mang lại doanh thu; nhưng cùng dự án đó ở quy mô gấp 20 lần (192.000 USD/năm) thì rất đáng. Quy mô quyết định ưu tiên.

**Văn hóa chi phí (FinOps):** gắn tag owner/team cho mọi tài nguyên; mỗi team thấy được chi phí của mình (showback); cảnh báo khi chi phí tăng bất thường; xem chi phí là một chỉ số trong review kiến trúc. Mục tiêu không phải tiêu ít nhất, mà là **mỗi đồng chi ra đều có lý do**.
:::
:::en
## 9. Optimization levers, break-even points and a decision framework

In the order that usually gives the best return on effort:

1. **Cleanup and right-sizing:** delete forgotten resources; downsize instances with long-term low utilization (e.g. p95 CPU under 20% for a whole month). Low risk, fast results.
2. **Usage commitments** (reserved instances, savings plans, committed use discounts depending on the provider) for the **stable baseline load**.
3. **Spot/preemptible instances** for interruption-tolerant work: batch jobs, CI runners, queue workers with retries. Much cheaper but can be reclaimed at any moment, so not for critical stateful components.
4. **Autoscaling** on real load, plus **scheduled scaling** for predictable peaks (section 6).
5. **Architectural optimization:** better caching reduces database load; compression reduces egress; tiering old data to cheaper storage (lifecycle policies for object storage); fixing slow queries. More effort, durable gains.
6. **Code optimization:** profile to find hot paths. Worth it only when compute dominates cost and scale is large enough for percentage savings to become real money.

**The break-even point of commitments.** The mechanism: you pay a lower hourly price, but for **every hour** of the term, used or not. Suppose the committed price is 60% of on-demand (assumed; real discounts depend on provider, term and upfront payment):
- On-demand: pay `price × hours used`.
- Committed: pay `0.6 × price × all hours in the month`.
- Break-even when hours used = 60% of the month. An instance running more than 60% of the time is cheaper committed; below that, on-demand wins.

Applied to a cluster ranging from 12 instances (night) to 30 (peak hours): the 12 running 24/7 (100% of the time) → commit. The instances running only during roughly 6 peak hours a day (25% of the time) → leave on-demand with autoscaling. For those in between, compute from actual historical run hours. The common mistake is committing to the **peak**, then paying for machines that sit idle all night.

**Decision framework for any optimization proposal:** monthly savings × 12 versus the engineering cost to build and maintain it, plus the risk to reliability. Example: a project saving 800 USD/month (9,600 USD/year) that takes two engineers a month is usually worth less than a revenue-generating feature; but the same project at 20× scale (192,000 USD/year) is clearly worth it. Scale decides priority.

**Cost culture (FinOps):** tag every resource with an owner/team; let each team see its own costs (showback); alert on unusual cost spikes; treat cost as a metric in architecture reviews. The goal isn't spending the least, but **every dollar spent having a reason**.
:::

:::vi
## 10. Lỗi hay gặp

- **Lên kế hoạch theo trung bình** thay vì đỉnh, hoặc đo đỉnh ở độ phân giải quá thô (trung bình 5 phút che mất đột biến).
- **Tin rằng autoscaling giải quyết mọi thứ:** quên độ trễ 4–5 phút, quên database, quota và thời gian warm-up.
- **Lấy năng lực từ thông số phần cứng hoặc benchmark trên mạng** thay vì load test chính hệ thống của mình, hoặc load test bằng mô hình đóng che mất hàng đợi.
- **Chỉ nhìn CPU,** bỏ qua connection, IOPS, băng thông, rate limit bên thứ ba. Scale-out tầng ứng dụng làm cạn `max_connections` của database là ví dụ kinh điển.
- **Tính tăng trưởng tuyến tính** thay vì lũy kế.
- **Không hỏi bộ phận kinh doanh** về sự kiện sắp tới.
- **Tối ưu chi phí bằng cách cắt dư địa an toàn,** rồi sập trong sự kiện lớn tiếp theo.
- **Cam kết reserved theo đỉnh** thay vì theo tải nền.
- **Bỏ quên egress, log, môi trường non-production và chi phí con người** khi so sánh phương án.
- **Làm một lần rồi thôi,** không so dự báo với thực tế sau mỗi sự kiện.
:::
:::en
## 10. Common mistakes

- **Planning for the average** instead of the peak, or measuring peaks at too coarse a resolution (5-minute averages hide bursts).
- **Believing autoscaling solves everything:** forgetting the 4–5 minute lag, the database, quotas and warm-up time.
- **Taking capacity from hardware specs or internet benchmarks** instead of load testing your own system, or load testing with a closed model that hides queueing.
- **Looking only at CPU,** ignoring connections, IOPS, bandwidth and third-party rate limits. An app-tier scale-out exhausting the database's `max_connections` is the classic example.
- **Modeling growth linearly** instead of compounding.
- **Not asking the business** about upcoming events.
- **Cutting costs by removing safety headroom,** then falling over at the next big event.
- **Committing reserved capacity to the peak** instead of the baseline.
- **Forgetting egress, logs, non-production environments and people cost** when comparing options.
- **Doing it once,** never comparing forecast against reality after each event.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Còn 6 tuần nữa là đợt khuyến mãi lớn, dự kiến traffic gấp 6 lần. Bạn chuẩn bị thế nào? / A big promotion is 6 weeks away, with traffic expected at 6×. How do you prepare?</summary>

:::vi
Tuần đầu tôi quy đổi dự báo kinh doanh thành tải kỹ thuật theo từng luồng, dựa trên trace thực tế, kể cả người dùng chỉ xem mà không mua, và lấy đỉnh hiện tại (đo ở độ phân giải phút) nhân 6 cộng dư địa. Song song, load test từng tầng bằng mô hình tải mở để biết năng lực và nút cổ chai, thường sẽ là database, connection, hoặc một dependency bên ngoài. Sau đó lập danh sách hành động theo thứ tự rủi ro thấp trước: xin tăng quota cloud ngay vì mất thời gian; tăng instance tầng ứng dụng và kiểm tra tổng connection pool so với `max_connections`, thêm pooler nếu cần; thêm cache và đưa đọc sang replica; đẩy việc phụ ra queue; báo trước cho bên thứ ba như cổng thanh toán. Tôi chuẩn bị cả phương án suy giảm có kiểm soát: feature flag tắt tính năng không thiết yếu như gợi ý sản phẩm, rate limit, hàng đợi ảo khi quá tải. Vì autoscaling trễ vài phút, tôi đặt scheduled scaling trước giờ mở bán và làm nóng cache. Hai tuần cuối là load test toàn hệ thống ở mức mục tiêu, đóng băng thay đổi lớn, có người trực trong ngày diễn ra sự kiện, và sau sự kiện so tải thật với dự báo.
:::
:::en
In week one I convert the business forecast into technical load per flow using real traces, including users who browse without buying, taking the current peak (measured at per-minute resolution) × 6 plus headroom. In parallel, I load test each tier with an open load model to learn capacity and bottlenecks, usually the database, connections, or an external dependency. Then I list actions, lowest risk first: request cloud quota increases immediately because they take time; add app-tier instances and check total connection pools against `max_connections`, adding a pooler if needed; add caching and move reads to replicas; push side work to queues; give third parties like the payment gateway advance notice. I also prepare controlled degradation: feature flags to switch off non-essential features like recommendations, rate limiting, a virtual waiting room under overload. Because autoscaling lags by minutes, I schedule pre-scaling before the sale opens and pre-warm caches. The last two weeks are a full-system load test at the target, a freeze on big changes, an on-call team during the event, and afterwards a comparison of actual load against the forecast.
:::

</details>

<details>
<summary>Q2. Vì sao không chạy server ở 90% CPU để tiết kiệm? / Why not run servers at 90% CPU to save money?</summary>

:::vi
Vì độ trễ tăng phi tuyến khi gần bão hòa. Request đến ngẫu nhiên, nên utilization càng cao thì càng nhiều request phải xếp hàng. Theo mô hình M/M/1, thời gian trong hệ thống tỉ lệ với một chia cho một trừ utilization: từ 80% lên 90% làm thời gian đó gấp đôi, lên 95% gấp bốn so với 80%. Ở 90% cũng không còn chỗ cho đột biến ngắn, cho việc mất một instance hay một zone, hay cho 4–5 phút autoscaling chưa kịp phản ứng. Tôi đặt mục tiêu utilization lúc đỉnh khoảng 60–70% cho tầng stateless có autoscaling, thấp hơn cho database primary vì nó không có chỗ tràn, và tiết kiệm bằng right-sizing, cam kết cho tải nền và autoscaling, chứ không bằng cách cắt dư địa.
:::
:::en
Because latency grows nonlinearly near saturation. Requests arrive randomly, so the higher the utilization, the more requests have to queue. In the M/M/1 model, time in the system is proportional to one over one minus utilization: going from 80% to 90% doubles it, and 95% quadruples it relative to 80%. At 90% there's also no room for short bursts, for losing an instance or a zone, or for the 4–5 minutes before autoscaling reacts. I target about 60–70% peak utilization for an autoscaled stateless tier, lower for a primary database because it has nowhere to overflow, and save money with right-sizing, commitments for baseline load and autoscaling, not by cutting headroom.
:::

</details>

<details>
<summary>Q3. Giám đốc tài chính yêu cầu giảm 30% chi phí cloud trong một quý. Bạn tiếp cận thế nào? / The CFO asks for a 30% cloud cost cut within a quarter. How do you approach it?</summary>

:::vi
Đầu tiên tôi cần thấy chi phí theo dịch vụ và theo team, nên nếu chưa có tag thì gắn tag trước. Thường phân bố rất lệch: vài dịch vụ chiếm phần lớn chi phí, nên tập trung vào đó. Sau đó làm theo thứ tự rủi ro thấp và nhanh: xóa tài nguyên bỏ quên, right-size máy dùng ít, tắt hoặc thu nhỏ môi trường non-production ngoài giờ, giảm log và thời gian lưu giữ, mua cam kết cho phần tải nền chạy gần như 24/7 (không cam kết theo đỉnh, vì dưới điểm hòa vốn thì on-demand rẻ hơn), dùng spot cho batch và CI. Những việc này thường tạo phần lớn mức tiết kiệm. Phần còn lại cần thay đổi kiến trúc như cache, giảm egress, tiering dữ liệu, sẽ cần thời gian hơn một quý. Tôi trình bày rõ cho CFO phần nào đạt được trong quý, phần nào không, và những gì tôi sẽ không cắt, như dư địa cho sự kiện lớn hay dự phòng mất zone, kèm rủi ro bằng tiền nếu cắt. Tôi cũng đề xuất theo dõi chi phí trên mỗi đơn hàng để lần sau không cần chiến dịch khẩn cấp.
:::
:::en
First I need to see cost by service and by team, so if resources aren't tagged, I tag them first. The distribution is usually very skewed: a few services account for most of the cost, so I focus there. Then I work through low-risk, fast actions: delete forgotten resources, right-size underused machines, shut down or shrink non-production off-hours, cut logs and retention, buy commitments for baseline load that runs nearly 24/7 (not for the peak, because below the break-even point on-demand is cheaper), use spot for batch and CI. These usually produce most of the savings. The rest needs architectural changes like caching, reducing egress and data tiering, which take longer than a quarter. I tell the CFO clearly which part is achievable this quarter and which isn't, and what I won't cut, such as headroom for big events or zone redundancy, with the risk in money if we did. I also propose tracking cost per order so we don't need an emergency campaign next time.
:::

</details>

<details>
<summary>Q4. Tính nhanh: 5 triệu người dùng hoạt động mỗi ngày, mỗi người tải lên 2 ảnh 1,5 MB mỗi ngày. Cần bao nhiêu storage mỗi năm và cân nhắc gì? / Quick math: 5 million DAU, each uploading 2 photos of 1.5 MB per day. How much storage per year, and what do you consider?</summary>

:::vi
Mỗi ngày: 5 triệu × 2 × 1,5 MB = 15 triệu MB, tức khoảng 15 TB/ngày. Mỗi năm: 15 × 365 ≈ 5.475 TB, khoảng 5,5 PB. Nếu sinh thêm vài kích thước thumbnail, cộng thêm một phần tùy kích thước. Upload trung bình: 10 triệu ảnh/ngày chia 86.400 giây ≈ 116 ảnh/giây, đỉnh có thể gấp vài lần. Ở quy mô này, object storage là lựa chọn hợp lý, và chi phí tăng mỗi năm vì dữ liệu cộng dồn: năm thứ hai trả cho 11 PB, không phải 5,5 PB. Tôi sẽ cân nhắc: nén và chuyển định dạng hiệu quả hơn khi tải lên; lifecycle policy đẩy ảnh cũ ít truy cập sang lớp lưu trữ rẻ hơn; CDN để giảm egress từ storage; chính sách lưu giữ với ảnh của tài khoản đã xóa; và khử trùng nếu nhiều người tải cùng một ảnh. Tôi cũng kiểm tra lại giả định 2 ảnh mỗi người mỗi ngày với dữ liệu thật, vì sai số ở đó nhân thẳng vào kết quả.
:::
:::en
Per day: 5 million × 2 × 1.5 MB = 15 million MB, about 15 TB/day. Per year: 15 × 365 ≈ 5,475 TB, about 5.5 PB. Generating a few thumbnail sizes adds some more depending on size. Average upload rate: 10 million photos/day over 86,400 seconds ≈ 116 photos/second, with peaks several times that. At this scale object storage is the sensible choice, and cost grows every year because data accumulates: in year two you pay for 11 PB, not 5.5 PB. I'd consider: compressing and converting to more efficient formats on upload; lifecycle policies moving old, rarely accessed photos to cheaper storage classes; a CDN to cut egress from storage; retention policy for deleted accounts' photos; and deduplication if many users upload the same image. I'd also validate the 2-photos-per-user-per-day assumption against real data, because any error there multiplies straight into the result.
:::

</details>

<details>
<summary>Q5. Dịch vụ chạy 2.000 request/giây, mỗi request gọi database mất 20 ms. Pool cần bao nhiêu connection, và chuyện gì xảy ra nếu database chậm lên 200 ms? / A service handles 2,000 requests/second, each spending 20 ms in the database. How big must the pool be, and what happens if the database slows to 200 ms?</summary>

:::vi
Theo Little's Law, số connection bận trung bình là 2.000 × 0,02 = 40. Tôi đặt tổng pool cao hơn một chút để che dao động, ví dụ 60–80, chia cho số instance. Nếu database chậm lên 200 ms mà traffic không đổi, nhu cầu thành 2.000 × 0,2 = 400 connection. Pool 80 sẽ cạn, request phải chờ lấy connection, độ trễ tăng, thread bị giữ, và hệ thống có thể sập dây chuyền dù database chưa chết. Tăng pool lên 400 thường làm tệ hơn, vì database đang chậm còn nhận thêm việc song song. Cách đúng là đặt timeout chờ connection ngắn để fail nhanh, có circuit breaker hoặc load shedding, và tìm nguyên nhân database chậm. Câu trả lời này cho thấy concurrency phụ thuộc cả traffic lẫn độ trễ, không chỉ traffic.
:::
:::en
By Little's Law, the average number of busy connections is 2,000 × 0.02 = 40. I'd size the total pool somewhat higher to absorb fluctuation, say 60–80, divided across instances. If the database slows to 200 ms with unchanged traffic, demand becomes 2,000 × 0.2 = 400 connections. An 80-connection pool runs dry, requests wait for a connection, latency rises, threads are held, and the system can fail in a cascade even though the database isn't dead. Raising the pool to 400 usually makes things worse, because a database that is already slow gets even more concurrent work. The right move is a short connection-acquire timeout to fail fast, a circuit breaker or load shedding, and finding out why the database slowed. This answer shows that concurrency depends on latency as well as traffic, not traffic alone.
:::

</details>

:::vi
## 12. Tóm tắt

- Capacity planning là vòng lặp liên tục: đo, mô hình hóa, dự báo, load test, quyết định, thực hiện, và so dự báo với thực tế.
- Ba công cụ nền tảng: Utilization Law (U = X × S) tìm tài nguyên cạn trước, Little's Law (L = λ × W) tính concurrency và connection, lý thuyết hàng đợi giải thích vì sao độ trễ bùng nổ gần bão hòa.
- Lên kế hoạch theo đỉnh, dự báo từ chỉ số kinh doanh (cả phễu) rồi quy đổi sang chỉ số kỹ thuật; tăng trưởng là lũy kế; luôn hỏi bộ phận kinh doanh.
- Năng lực phải đo bằng load test mô hình mở; ghi vào kế hoạch năng lực tại điểm gãy, không phải throughput tối đa; kiểm tra cả giới hạn không phải CPU.
- Autoscaling trễ vài phút và không cứu database: dùng scheduled scaling cho đỉnh dự đoán được, dư địa và suy giảm có kiểm soát cho phần còn lại.
- Đo chi phí trên mỗi đơn vị kinh doanh; nhớ egress, log, non-production và chi phí con người; cam kết reserved theo tải nền, dưới điểm hòa vốn thì để on-demand.
- Tối ưu theo thứ tự: dọn dẹp, right-size, cam kết, spot, autoscaling, rồi mới đến kiến trúc và code; quy mô quyết định ưu tiên.
:::
:::en
## 12. Summary

- Capacity planning is a continuous loop: measure, model, forecast, load test, decide, act, and compare forecast against reality.
- Three foundational tools: the Utilization Law (U = X × S) finds the resource that runs out first, Little's Law (L = λ × W) sizes concurrency and connections, and queueing theory explains why latency explodes near saturation.
- Plan for the peak, forecast from business metrics (the whole funnel) and convert to technical metrics; growth compounds; always ask the business.
- Measure capacity with open-model load tests; plan with capacity at the knee point, not maximum throughput; check non-CPU limits too.
- Autoscaling lags by minutes and doesn't rescue the database: use scheduled scaling for predictable peaks, headroom and controlled degradation for the rest.
- Track cost per business unit; remember egress, logs, non-production and people cost; commit reserved capacity to the baseline, and leave usage below break-even on-demand.
- Optimize in order: cleanup, right-sizing, commitments, spot, autoscaling, then architecture and code; scale decides priority.
:::
