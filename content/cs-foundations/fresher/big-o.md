---
title_vi: Độ phức tạp thuật toán (Big-O)
title_en: Algorithmic complexity (Big-O)
summary_vi: Big-O cho biết thuật toán chậm đi bao nhiêu khi dữ liệu lớn lên. Đây là ngôn ngữ chung để so sánh hai cách giải, và là phần bắt buộc trong mọi vòng phỏng vấn coding.
summary_en: Big-O tells you how much slower an algorithm gets as the input grows. It's the shared language for comparing two solutions, and a must in every coding interview.
tags: algorithms, complexity, interview
---

:::vi
## 1. Big-O đo cái gì?

Big-O **không đo số giây**. Số giây phụ thuộc máy, ngôn ngữ, trình biên dịch. Big-O đo **tốc độ tăng** của số bước (hoặc bộ nhớ) khi kích thước đầu vào `n` tăng lên.

Ví dụ: tìm một số trong mảng chưa sắp xếp. Trường hợp xấu nhất phải xem hết `n` phần tử. Mảng gấp đôi thì thời gian cũng gấp đôi. Ta nói thuật toán là **O(n)**.

Hai quy tắc rút gọn:
- **Bỏ hằng số:** `3n + 5` → `O(n)`. Khi `n` rất lớn, hệ số 3 không đổi được "hình dạng" của đường tăng.
- **Giữ số hạng lớn nhất:** `n² + n` → `O(n²)`. Khi `n = 1.000.000`, phần `n` gần như không đáng kể so với `n²`.
:::
:::en
## 1. What does Big-O measure?

Big-O **doesn't measure seconds**. Seconds depend on the machine, language and compiler. Big-O measures the **growth rate** of steps (or memory) as the input size `n` grows.

Example: finding a number in an unsorted array. In the worst case you check all `n` elements. Double the array and the time doubles too. We say the algorithm is **O(n)**.

Two simplification rules:
- **Drop constants:** `3n + 5` → `O(n)`. For very large `n`, the factor 3 doesn't change the "shape" of growth.
- **Keep the dominant term:** `n² + n` → `O(n²)`. When `n = 1,000,000`, the `n` part is negligible next to `n²`.
:::

:::vi
## 2. Các mức độ phức tạp thường gặp

Bảng dưới xếp từ nhanh đến chậm. Cột cuối là số bước ước tính khi `n = 1.000.000`.
:::
:::en
## 2. Common complexity classes

The table goes from fastest to slowest. The last column is the approximate step count when `n = 1,000,000`.
:::

| Big-O | Tên / Name | Ví dụ / Example | n = 10⁶ |
|---|---|---|---|
| `O(1)` | Constant | `arr[i]`, `map.get(key)` | 1 |
| `O(log n)` | Logarithmic | Binary search | ~20 |
| `O(n)` | Linear | Duyệt mảng / Loop over array | 10⁶ |
| `O(n log n)` | Linearithmic | Merge sort, `Array.sort` | ~2×10⁷ |
| `O(n²)` | Quadratic | 2 vòng lặp lồng nhau / Nested loops | 10¹² |
| `O(2ⁿ)` | Exponential | Fibonacci đệ quy ngây thơ / Naive recursive Fibonacci | ∞ (không chạy nổi / infeasible) |
| `O(n!)` | Factorial | Thử mọi hoán vị / All permutations | ∞ |

:::vi
Một máy tính thông thường chạy khoảng 10⁸ phép tính đơn giản mỗi giây. Vậy với `n = 10⁶`: `O(n log n)` mất khoảng 0,2 giây, còn `O(n²)` mất khoảng **3 tiếng**. Đây là lý do Big-O quan trọng.
:::
:::en
A typical computer does around 10⁸ simple operations per second. So with `n = 10⁶`: `O(n log n)` takes about 0.2 seconds, while `O(n²)` takes about **3 hours**. That's why Big-O matters.
:::

:::vi
## 3. Cách tính Big-O từ code

- Câu lệnh đơn: `O(1)`.
- Vòng lặp chạy `n` lần: nhân thân vòng lặp với `n`.
- Vòng lặp lồng nhau: nhân các vòng với nhau.
- Các khối nối tiếp: cộng lại, rồi giữ số hạng lớn nhất.
- Mỗi bước chia đôi dữ liệu: `O(log n)`.
:::
:::en
## 3. Deriving Big-O from code

- A single statement: `O(1)`.
- A loop running `n` times: multiply the body by `n`.
- Nested loops: multiply them together.
- Sequential blocks: add them, then keep the dominant term.
- Halving the data each step: `O(log n)`.
:::

```js
// O(n): one pass
function sum(arr) {
  let total = 0
  for (const x of arr) total += x
  return total
}

// O(n²): nested loops over the same array
function hasDuplicateSlow(arr) {
  for (let i = 0; i < arr.length; i++)
    for (let j = i + 1; j < arr.length; j++)
      if (arr[i] === arr[j]) return true
  return false
}

// O(n) time, O(n) space: trade memory for speed with a Set
function hasDuplicateFast(arr) {
  const seen = new Set()
  for (const x of arr) {
    if (seen.has(x)) return true // Set lookup is O(1) on average
    seen.add(x)
  }
  return false
}

// O(log n): the search range halves every iteration
function binarySearch(sorted, target) {
  let lo = 0, hi = sorted.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] === target) return mid
    if (sorted[mid] < target) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}
```

:::vi
`hasDuplicateFast` là mẫu tối ưu gặp rất nhiều trong phỏng vấn: **đổi bộ nhớ lấy tốc độ**. Dùng thêm một `Set`/`Map` (tốn `O(n)` bộ nhớ) để biến bài `O(n²)` thành `O(n)`.
:::
:::en
`hasDuplicateFast` is an optimization pattern you'll see constantly in interviews: **trade memory for speed**. An extra `Set`/`Map` (costing `O(n)` memory) turns an `O(n²)` problem into `O(n)`.
:::

:::vi
## 4. Độ phức tạp không gian (space complexity)

Big-O cũng áp dụng cho bộ nhớ: thuật toán cần **thêm** bao nhiêu bộ nhớ ngoài dữ liệu đầu vào.

- `sum` ở trên: chỉ một biến `total` → `O(1)`.
- `hasDuplicateFast`: `Set` có thể chứa `n` phần tử → `O(n)`.
- Đệ quy cũng tốn bộ nhớ: mỗi lần gọi chiếm một khung trên call stack. Đệ quy sâu `n` tầng là `O(n)` bộ nhớ, dù không tạo mảng nào.
:::
:::en
## 4. Space complexity

Big-O applies to memory too: how much **extra** memory the algorithm needs beyond the input.

- `sum` above: just one `total` variable → `O(1)`.
- `hasDuplicateFast`: the `Set` may hold `n` items → `O(n)`.
- Recursion costs memory too: each call takes a frame on the call stack. Recursion `n` levels deep is `O(n)` memory, even without creating any array.
:::

:::vi
## 5. Best, average, worst case

Cùng một thuật toán có thể nhanh chậm khác nhau tùy dữ liệu:

- **Quick sort**: trung bình `O(n log n)`, nhưng xấu nhất `O(n²)` (khi pivot luôn chọn trúng phần tử nhỏ nhất/lớn nhất).
- **Hash map**: trung bình `O(1)`, xấu nhất `O(n)` khi mọi key bị trùng hash.

Khi nói Big-O mà không nói rõ, người ta thường hiểu là **trường hợp xấu nhất**. Với hash map thì lại thường nói trung bình. Khi trả lời phỏng vấn, hãy nói rõ bạn đang nói trường hợp nào.

**Amortized (khấu hao):** `array.push` thỉnh thoảng phải cấp phát lại và sao chép toàn bộ mảng (`O(n)`), nhưng chia đều ra thì mỗi lần push vẫn là `O(1)`.
:::
:::en
## 5. Best, average, worst case

The same algorithm can be fast or slow depending on the data:

- **Quick sort**: `O(n log n)` on average, but `O(n²)` in the worst case (when the pivot is always the smallest/largest element).
- **Hash map**: `O(1)` on average, `O(n)` in the worst case when every key collides.

When Big-O is stated without qualification, it usually means the **worst case**. Hash maps are the exception, usually quoted as average. In an interview, say which case you mean.

**Amortized:** `array.push` occasionally has to reallocate and copy the whole array (`O(n)`), but spread across all pushes each one is still `O(1)`.
:::

:::vi
## 6. Câu hỏi phỏng vấn
:::
:::en
## 6. Interview questions
:::

<details>
<summary>Q1. Vì sao O(2n) vẫn là O(n)? / Why is O(2n) still O(n)?</summary>

:::vi
Big-O mô tả tốc độ tăng chứ không phải số bước chính xác. Cả `2n` và `n` đều tăng tuyến tính: `n` gấp đôi thì cả hai đều gấp đôi. Hằng số phụ thuộc vào máy và cách cài đặt, nên bị bỏ đi. Tuy vậy, trong thực tế hằng số vẫn có ý nghĩa khi so sánh hai thuật toán cùng mức Big-O.
:::
:::en
Big-O describes growth, not exact step counts. Both `2n` and `n` grow linearly: double `n` and both double. Constants depend on hardware and implementation, so they're dropped. In practice, constants still matter when comparing two algorithms of the same Big-O class.
:::

</details>

<details>
<summary>Q2. Độ phức tạp của đoạn code này? / What's the complexity of this code?</summary>

```js
for (let i = 1; i < n; i *= 2) {
  for (let j = 0; j < n; j++) {
    doSomething()
  }
}
```

:::vi
Vòng ngoài nhân đôi `i` mỗi lần nên chạy `log n` lần. Vòng trong chạy `n` lần. Tổng: **O(n log n)**.
:::
:::en
The outer loop doubles `i` each time, so it runs `log n` times. The inner loop runs `n` times. Total: **O(n log n)**.
:::

</details>

<details>
<summary>Q3. Tìm hai số trong mảng có tổng bằng target (Two Sum). Làm tốt hơn O(n²) thế nào? / Two Sum: how do you beat O(n²)?</summary>

:::vi
Cách ngây thơ: thử mọi cặp, `O(n²)`. Cách tối ưu: duyệt một lần, dùng `Map` lưu các số đã gặp. Với mỗi `x`, kiểm tra `target - x` đã có trong map chưa. Thời gian `O(n)`, bộ nhớ `O(n)`.
:::
:::en
Naive: try every pair, `O(n²)`. Optimal: one pass with a `Map` of numbers seen so far. For each `x`, check whether `target - x` is already in the map. `O(n)` time, `O(n)` space.
:::

```js
function twoSum(nums, target) {
  const seen = new Map() // value -> index
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i]
    if (seen.has(need)) return [seen.get(need), i]
    seen.set(nums[i], i)
  }
  return null
}
```

</details>

<details>
<summary>Q4. Thuật toán O(n²) có bao giờ tốt hơn O(n log n) không? / Can an O(n²) algorithm ever beat an O(n log n) one?</summary>

:::vi
Có, khi `n` nhỏ. Insertion sort (`O(n²)`) có hằng số rất nhỏ và tận dụng cache tốt, nên với mảng dưới vài chục phần tử nó nhanh hơn merge sort. Vì vậy nhiều hàm sort thực tế (như Timsort) dùng insertion sort cho các đoạn nhỏ.
:::
:::en
Yes, for small `n`. Insertion sort (`O(n²)`) has tiny constants and good cache behavior, so for arrays under a few dozen elements it beats merge sort. That's why real-world sorts (like Timsort) use insertion sort for small runs.
:::

</details>

:::vi
## 7. Tóm tắt

- Big-O đo **tốc độ tăng** theo `n`, không đo thời gian thực.
- Bỏ hằng số, giữ số hạng lớn nhất.
- Thứ tự cần thuộc: `1 < log n < n < n log n < n² < 2ⁿ < n!`.
- Có cả độ phức tạp thời gian lẫn không gian; thường đổi cái này lấy cái kia.
- Khi phỏng vấn: nêu cách ngây thơ và độ phức tạp của nó trước, rồi mới tối ưu.
:::
:::en
## 7. Summary

- Big-O measures **growth** with `n`, not wall-clock time.
- Drop constants, keep the dominant term.
- Memorize the order: `1 < log n < n < n log n < n² < 2ⁿ < n!`.
- There's time and space complexity; you often trade one for the other.
- In interviews: state the naive approach and its complexity first, then optimize.
:::
