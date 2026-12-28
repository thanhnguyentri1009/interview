---
title_vi: "Lưu mật khẩu an toàn: hash, salt, bcrypt, Argon2"
title_en: "Storing passwords safely: hashing, salt, bcrypt, Argon2"
summary_vi: Database rồi sẽ có ngày bị lộ. Câu hỏi là khi đó mật khẩu người dùng có bị lộ theo hay không. Bài này đóng vai kẻ tấn công để thấy từng bước họ dò mật khẩu, rồi giải thích vì sao không lưu plaintext, không mã hóa, không dùng MD5/SHA-256, salt chặn được gì, và bên trong bcrypt và Argon2 làm gì để chậm có chủ đích.
summary_en: Databases do get leaked. The question is whether your users' passwords leak with them. This article plays the attacker to see each step of password cracking, then explains why you never store plaintext, never encrypt, never use MD5/SHA-256, what a salt stops, and what bcrypt and Argon2 do inside to be deliberately slow.
tags: security, password, bcrypt, argon2, hashing, backend, interview
---

:::vi
## 1. Vấn đề: giả định rằng database sẽ bị lộ

Database có thể bị lộ theo rất nhiều cách: lỗ hổng SQL injection, file backup để công khai, nhân viên có quyền truy cập, máy chủ bị xâm nhập. Khi thiết kế cách lưu mật khẩu, hãy **giả định rằng kẻ tấn công đã có toàn bộ bảng `users`**. Mục tiêu là: kể cả khi đó, họ vẫn **không thể** (hoặc phải tốn chi phí cực lớn mới) biết được mật khẩu gốc.

Vì sao điều này quan trọng đến vậy? Vì người dùng **dùng lại mật khẩu** ở nhiều nơi. Lộ mật khẩu ở trang của bạn có thể dẫn đến mất email, tài khoản ngân hàng của họ ở nơi khác. Kiểu tấn công lấy cặp email/mật khẩu bị lộ đi thử hàng loạt trang khác gọi là **credential stuffing**.

Có hai kiểu tấn công cần phân biệt, vì cách phòng thủ khác nhau:

- **Tấn công online**: kẻ tấn công gửi request đăng nhập tới server của bạn. Mỗi lần thử phải đi qua mạng, qua rate limit, qua khóa tài khoản. Chậm và dễ phát hiện.
- **Tấn công offline**: kẻ tấn công đã có bảng `users` trên máy của họ. Không có rate limit, không ai thấy. Họ thử bao nhiêu lần tùy thích, nhanh bằng phần cứng cho phép. **Cách bạn lưu mật khẩu chỉ quan trọng trong kịch bản này**, và đây là chủ đề của bài.

Các cách lưu từ tệ đến đúng:

1. **Plaintext** (lưu nguyên văn): lộ database là lộ mọi mật khẩu. Không bao giờ chấp nhận được.
2. **Mã hóa** (encryption): có key là giải mã được. Key thường nằm ngay trên server, nên kẻ chiếm được server thường cũng lấy được key.
3. **Hash nhanh** (MD5, SHA-1, SHA-256): một chiều, nhưng quá nhanh nên dễ bị dò.
4. **Hash nhanh + salt**: chống được bảng tra sẵn, nhưng vẫn quá nhanh.
5. **Hàm hash mật khẩu chậm, có salt** (bcrypt, scrypt, Argon2): **đây là cách đúng**.
:::
:::en
## 1. The problem: assume the database will leak

Databases leak in many ways: SQL injection, publicly exposed backup files, employees with access, compromised servers. When designing password storage, **assume the attacker already has your entire `users` table**. The goal: even then, they **cannot** learn the original passwords (or can only at enormous cost).

Why does this matter so much? Because people **reuse passwords**. A leak on your site can cost them their email or bank account elsewhere. Taking leaked email/password pairs and trying them on many other sites is called **credential stuffing**.

There are two kinds of attack to distinguish, because the defences differ:

- **Online attacks**: the attacker sends login requests to your server. Every guess crosses the network, hits rate limits and account lockouts. Slow and easy to detect.
- **Offline attacks**: the attacker has the `users` table on their own machine. No rate limits, nobody watching. They can guess as many times as they like, as fast as their hardware allows. **How you store passwords only matters in this scenario**, and it's the subject of this article.

Storage options from worst to correct:

1. **Plaintext**: a database leak exposes every password. Never acceptable.
2. **Encryption**: anyone with the key can decrypt. The key usually sits on the server, so whoever compromises the server usually gets the key too.
3. **Fast hash** (MD5, SHA-1, SHA-256): one-way, but so fast it's easy to crack.
4. **Fast hash + salt**: defeats precomputed tables, but still too fast.
5. **Slow, salted password hashing function** (bcrypt, scrypt, Argon2): **this is the right way**.
:::

:::vi
## 2. Hash khác mã hóa thế nào?

- **Mã hóa (encryption)** là **hai chiều**: `encrypt(data, key) → ciphertext`, và `decrypt(ciphertext, key) → data`. Dùng khi cần lấy lại dữ liệu gốc, ví dụ token của bên thứ ba cần gọi API thay người dùng.
- **Hash** là **một chiều**: `hash(data) → digest` có độ dài cố định, và không có hàm nào để đi ngược lại.

Một hàm hash mật mã (cryptographic hash) tốt có các tính chất:

1. **Tất định (deterministic)**: cùng đầu vào luôn ra cùng kết quả. Nhờ vậy mới so sánh được lúc đăng nhập.
2. **Hiệu ứng tuyết lở (avalanche)**: đổi một bit đầu vào thì khoảng một nửa số bit đầu ra thay đổi. `password1` và `password2` cho hai hash trông không liên quan gì nhau, nên không thể "đoán gần đúng".
3. **Khó tìm ngược (preimage resistance)**: biết digest, không có cách nào tốt hơn thử từng đầu vào. Đây chính là lý do kẻ tấn công phải *đoán*.
4. **Khó tìm va chạm (collision resistance)**: khó tìm hai đầu vào khác nhau có cùng digest. MD5 và SHA-1 đã bị phá ở tính chất này, nhưng với mật khẩu, vấn đề lớn hơn của chúng là tốc độ (mục 3).

Server **không cần biết** mật khẩu gốc. Nó chỉ cần kiểm tra mật khẩu người dùng nhập lúc đăng nhập có khớp không: hash mật khẩu vừa nhập rồi so với hash đã lưu. Vì vậy hash là công cụ phù hợp. Đây cũng là lý do một hệ thống đúng chuẩn **không thể "gửi lại mật khẩu cũ"** qua email, chỉ có thể cho đặt lại mật khẩu mới. Trang nào gửi được mật khẩu cũ cho bạn nghĩa là họ đang lưu sai.

Lưu ý thuật ngữ: **encoding** (như Base64) không phải bảo mật gì cả, ai cũng giải được, không cần key.
:::
:::en
## 2. How is hashing different from encryption?

- **Encryption** is **two-way**: `encrypt(data, key) → ciphertext` and `decrypt(ciphertext, key) → data`. Use it when you need the original back, e.g. a third-party token used to call an API on the user's behalf.
- **Hashing** is **one-way**: `hash(data) → digest` of fixed length, and no function goes backwards.

A good cryptographic hash function has these properties:

1. **Deterministic**: the same input always gives the same output. That's what makes comparison at login possible.
2. **Avalanche effect**: flipping one input bit changes about half the output bits. `password1` and `password2` produce unrelated-looking hashes, so there's no "getting close".
3. **Preimage resistance**: given a digest, there's no better way than trying inputs one by one. This is exactly why attackers must *guess*.
4. **Collision resistance**: it's hard to find two different inputs with the same digest. MD5 and SHA-1 are broken on this property, but for passwords their bigger problem is speed (section 3).

The server **doesn't need to know** the original password. It only needs to check that what the user types at login matches: hash the input and compare it with the stored hash. So hashing is the right tool. That's also why a properly built system **can't "send you your old password"** by email, only let you set a new one. A site that can send you your old password is storing it wrong.

A note on terms: **encoding** (like Base64) is not security at all; anyone can decode it without a key.
:::

:::vi
## 3. Đóng vai kẻ tấn công: vì sao MD5, SHA-256 không đủ

Hãy xem kẻ tấn công thực sự làm gì với một bảng `users` lưu `sha256(password)`:

1. Lấy một danh sách mật khẩu ứng viên: các mật khẩu phổ biến nhất, mật khẩu từ những vụ lộ dữ liệu trước, từ điển, kèm các biến thể (`An1995`, `an1995!`, thay `a` bằng `@`...). Danh sách kiểu này có hàng trăm triệu mục và được chia sẻ công khai.
2. Với mỗi ứng viên, tính `sha256(candidate)`.
3. Tra kết quả trong tập hash của bảng `users`. Khớp với dòng nào thì đã biết mật khẩu của dòng đó.
4. Nếu danh sách cạn, chuyển sang **brute force**: thử mọi tổ hợp ký tự đến một độ dài nhất định.

**Vấn đề 1: hash nhanh quá.** MD5 và SHA-256 được thiết kế để **nhanh**, phù hợp cho kiểm tra toàn vẹn file hay chữ ký số. Một GPU tính được hàng tỷ hash nhanh như vậy mỗi giây. Bước 2 gần như miễn phí.

**Vấn đề 2: cùng mật khẩu, cùng hash.** Để ý bước 3: kẻ tấn công tính hash *một lần* rồi so với *toàn bộ* bảng. Nếu một nghìn người dùng mật khẩu `123456`, cả nghìn dòng có hash giống nhau và rơi cùng lúc. Tệ hơn, họ không cần tính lại: **rainbow table** và các bảng tra sẵn chứa hash đã tính trước cho hàng tỷ mật khẩu phổ biến, tra ra trong tích tắc.

**Salt** giải quyết vấn đề 2. Salt là một chuỗi **ngẫu nhiên, riêng cho từng user** (thường 16 byte từ bộ sinh số ngẫu nhiên an toàn), được trộn vào mật khẩu trước khi hash: `hash(salt + password)`. Salt được lưu **công khai cùng với hash**, nó không phải bí mật. Vì sao không cần bí mật mà vẫn có tác dụng? Vì tác dụng của salt không nằm ở chỗ giấu, mà ở chỗ **làm cho mỗi user là một bài toán riêng**:

- Hai người cùng mật khẩu sẽ có hash khác nhau.
- Bảng tra sẵn vô dụng, vì nó phải được tính lại cho từng giá trị salt.
- Ở bước 3, một lần tính hash chỉ kiểm tra được **một** user. Dò 1 triệu user tốn gấp 1 triệu lần dò một user.

Bảng dưới theo dõi cùng một dữ liệu dưới ba cách lưu:
:::
:::en
## 3. Playing the attacker: why MD5 and SHA-256 aren't enough

Look at what an attacker actually does with a `users` table storing `sha256(password)`:

1. Get a list of candidate passwords: the most common ones, passwords from previous breaches, dictionaries, plus variants (`An1995`, `an1995!`, `a` replaced by `@`...). Such lists have hundreds of millions of entries and circulate publicly.
2. For each candidate, compute `sha256(candidate)`.
3. Look the result up in the set of hashes from `users`. A match on any row reveals that row's password.
4. When the list runs out, switch to **brute force**: every character combination up to some length.

**Problem 1: the hash is too fast.** MD5 and SHA-256 are designed to be **fast**, which suits file integrity checks and digital signatures. A GPU computes billions of such fast hashes per second. Step 2 is practically free.

**Problem 2: same password, same hash.** Note step 3: the attacker computes a hash *once* and compares it against the *whole* table. If a thousand users chose `123456`, all thousand rows share a hash and fall together. Worse, they needn't compute at all: **rainbow tables** and other lookup tables hold precomputed hashes for billions of common passwords, found in an instant.

A **salt** solves problem 2. A salt is a **random string unique to each user** (typically 16 bytes from a secure random generator), mixed into the password before hashing: `hash(salt + password)`. The salt is stored **openly next to the hash**; it isn't a secret. Why does it work without being secret? Because its job isn't hiding anything but **turning each user into a separate problem**:

- Two people with the same password get different hashes.
- Lookup tables are useless, since they'd have to be recomputed for each salt value.
- In step 3, one hash computation checks only **one** user. Cracking 1 million users costs 1 million times as much as cracking one.

The table below tracks the same data under three storage schemes:
:::

| User | Mật khẩu / Password | `sha256(pw)` | `sha256(salt + pw)` | `bcrypt(pw)` |
|---|---|---|---|---|
| an | 123456 | `8d969e...` | salt `x9Q`: `1f3a...` | `$2b$12$Kq...` |
| binh | 123456 | `8d969e...` ⚠️ giống an / same as an | salt `p2L`: `c47e...` | `$2b$12$Zt...` |
| chi | Tr0ub4dor | `a81f2c...` | salt `m7R`: `09bd...` | `$2b$12$Hc...` |
| Kẻ tấn công / Attacker | | Tra bảng tra sẵn, xong ngay / Lookup table, instant | Dò từng user, mỗi lần đoán rẻ / Per user, cheap guesses | Dò từng user, mỗi lần đoán đắt / Per user, expensive guesses |

:::vi
Nhưng salt **không** giải quyết vấn đề 1: dò *một* user với SHA-256 + salt vẫn rất nhanh, và kẻ tấn công thường chỉ cần những user đáng giá (admin, người nổi tiếng). Cần thêm thành phần thứ ba: **làm chậm có chủ đích**. Một phép tính minh họa: giả sử danh sách có 10 triệu ứng viên. Nếu mỗi lần hash mất 1 micro giây, dò hết danh sách cho một user mất 10 giây. Nếu mỗi lần hash mất 100 mili giây, cùng việc đó mất 1 triệu giây, khoảng 11,5 ngày trên một lõi CPU, *cho một user*. Người dùng thật chỉ chờ thêm 0,1 giây khi đăng nhập. Sơ đồ dưới tóm tắt mỗi lớp phòng thủ chặn bước nào của kẻ tấn công.
:::
:::en
But a salt does **not** solve problem 1: cracking *one* user with salted SHA-256 is still very fast, and attackers often only want the valuable accounts (admins, celebrities). A third ingredient is needed: **deliberate slowness**. An illustrative calculation: say the list has 10 million candidates. At 1 microsecond per hash, running the list against one user takes 10 seconds. At 100 milliseconds per hash, the same job takes 1 million seconds, about 11.5 days on one CPU core, *for one user*. A real user just waits an extra 0.1 seconds at login. The diagram below sums up which attacker step each defence blocks.
:::

```mermaid
flowchart TD
    L["Leaked users table"] --> Q{"How are passwords stored?"}
    Q -- plaintext --> P1["Read directly, all passwords exposed"]
    Q -- "encrypted, key on server" --> P2["Steal key, decrypt everything"]
    Q -- "fast hash, no salt" --> P3["Lookup tables, one guess cracks every user with that password"]
    Q -- "fast hash with salt" --> P4["Guess per user, but billions of guesses per second"]
    Q -- "bcrypt or Argon2" --> P5["Guess per user, each guess costs real time and memory"]
    P5 --> W["Only weak passwords of targeted users fall"]
```

:::vi
## 4. Bên trong bcrypt: chậm có điều chỉnh

Các hàm hash mật khẩu được thiết kế riêng cho mục đích này: **tự sinh salt**, và **chậm có thể điều chỉnh** qua tham số chi phí (work factor).

**bcrypt** (1999) là phổ biến nhất, có thư viện cho mọi ngôn ngữ. Nó dựa trên thuật toán mã hóa Blowfish, với một bước thiết lập key được làm chậm có chủ đích gọi là **EksBlowfish** ("expensive key schedule"). Cơ chế, ở mức đủ để hiểu:

1. Sinh salt ngẫu nhiên 16 byte.
2. Khởi tạo trạng thái nội bộ của Blowfish (các bảng tra khoảng 4KB), rồi trộn salt và mật khẩu vào trạng thái đó.
3. **Lặp 2^cost lần**: luân phiên trộn lại mật khẩu, rồi salt, vào trạng thái. Mỗi vòng phụ thuộc kết quả vòng trước, nên không thể chia nhỏ để chạy song song hay đi tắt.
4. Dùng trạng thái cuối để mã hóa chuỗi cố định `"OrpheanBeholderScryDoubt"` 64 lần. Kết quả là hash.
5. Ghép tất cả thành một chuỗi: thuật toán, cost, salt, hash.

Vì bước 3 lặp **2^cost** lần, tăng cost lên 1 thì thời gian **gấp đôi**. Cost 10 tốn 1.024 vòng, cost 12 tốn 4.096 vòng, cost 14 tốn 16.384 vòng. Kết quả lưu vào database có dạng:
:::
:::en
## 4. Inside bcrypt: tunable slowness

Password hashing functions are built for exactly this job: they **generate the salt themselves** and are **slow by a tunable amount** via a cost parameter (work factor).

**bcrypt** (1999) is the most widespread, with libraries for every language. It's based on the Blowfish cipher with a deliberately slow key setup called **EksBlowfish** ("expensive key schedule"). The mechanism, at the level you need:

1. Generate a random 16-byte salt.
2. Initialize Blowfish's internal state (lookup tables of about 4KB), then mix the salt and password into it.
3. **Repeat 2^cost times**: alternately mix the password, then the salt, back into the state. Each round depends on the previous one, so it can't be split up to run in parallel or shortcut.
4. Use the final state to encrypt the fixed string `"OrpheanBeholderScryDoubt"` 64 times. The result is the hash.
5. Pack everything into one string: algorithm, cost, salt, hash.

Because step 3 runs **2^cost** times, raising the cost by 1 **doubles** the time. Cost 10 is 1,024 rounds, cost 12 is 4,096, cost 14 is 16,384. The value stored in the database looks like this:
:::

```text
$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW
 |  |  |                     |
 |  |  |                     +-- hash: 31 chars (184 bits, bcrypt's Base64 alphabet)
 |  |  +-- salt: 22 chars (128 bits)
 |  +-- cost = 12  ->  2^12 = 4096 rounds of the expensive key schedule
 +-- algorithm version (2b)
Total: 60 characters. Everything needed to verify is in this one string.
```

:::vi
Vì chuỗi chứa sẵn cost và salt, lúc đăng nhập thư viện chỉ cần: đọc cost và salt từ chuỗi đã lưu, chạy lại đúng thuật toán với mật khẩu vừa nhập, rồi so kết quả. Bạn có thể tăng cost cho người dùng mới mà người dùng cũ vẫn đăng nhập được, vì mỗi chuỗi tự mang cost của nó.

Hạn chế của bcrypt:

- Chỉ dùng **72 byte đầu** của mật khẩu; phần sau bị bỏ qua. Một mật khẩu tiếng Việt có dấu tốn 2–3 byte UTF-8 mỗi ký tự, nên giới hạn đến sớm hơn bạn nghĩ. Nếu "sửa" bằng cách SHA-256 trước rồi mới bcrypt, phải encode kết quả (Base64/hex) vì một số bản cài đặt bcrypt dừng ở byte `0x00`.
- Chỉ dùng khoảng 4KB bộ nhớ. GPU có hàng nghìn lõi, mỗi lõi đủ bộ nhớ để chạy một phiên bcrypt, nên bcrypt chịu tấn công song song kém hơn các hàm memory-hard ở mục 5.
:::
:::en
Since the string carries the cost and salt, at login the library just reads them from the stored string, reruns the exact algorithm on the typed password, and compares the result. You can raise the cost for new users while old users still log in, because each string carries its own cost.

bcrypt's limitations:

- It only uses the **first 72 bytes** of the password; the rest is ignored. A Vietnamese password with diacritics takes 2–3 UTF-8 bytes per character, so the limit comes sooner than you'd think. If you "fix" this by SHA-256-ing first and then bcrypting, encode the result (Base64/hex), because some bcrypt implementations stop at a `0x00` byte.
- It uses only about 4KB of memory. A GPU has thousands of cores, each with enough memory for a bcrypt instance, so bcrypt resists parallel attacks less well than the memory-hard functions in section 5.
:::

:::vi
## 5. Memory-hard: scrypt và Argon2

Ý tưởng của **memory-hard**: bắt mỗi lần hash phải dùng **nhiều bộ nhớ** (hàng chục MB), và truy cập bộ nhớ đó theo thứ tự khó đoán. Vì sao điều này làm kẻ tấn công khổ? GPU và chip chuyên dụng (ASIC) có rất nhiều lõi tính toán rẻ, nhưng bộ nhớ nhanh thì đắt và có hạn. Nếu mỗi lần đoán cần 19MB, một GPU không thể chạy hàng nghìn lần đoán song song nữa, vì không đủ bộ nhớ cho tất cả. Server của bạn chỉ hash một mật khẩu mỗi lần đăng nhập nên dùng 19MB trong chốc lát không thành vấn đề.

**Argon2** thắng cuộc thi Password Hashing Competition năm 2015 và được chuẩn hóa trong RFC 9106. Cơ chế của nó:

1. Từ mật khẩu, salt và các tham số, tính một giá trị khởi đầu bằng hàm hash BLAKE2b.
2. Cấp phát một mảng gồm **m** KiB bộ nhớ, chia thành các block 1KiB.
3. Lấp đầy mảng: mỗi block mới được tính từ block ngay trước nó **và một block cũ hơn được chọn theo kiểu giả ngẫu nhiên**. Muốn tính block cuối, phải có (gần như) toàn bộ mảng trong bộ nhớ. Nếu cố tiết kiệm bộ nhớ bằng cách vứt bớt block rồi tính lại khi cần, thời gian tăng vọt.
4. Lặp lại việc đi qua mảng **t** lần (số vòng), trộn thêm mỗi lần.
5. Tham số **p** (parallelism) chia mảng thành p làn có thể tính song song trên server.
6. Hash block cuối để ra kết quả.

Có ba biến thể: Argon2d (chọn block cũ dựa vào dữ liệu, chống GPU tốt nhưng có thể lộ thông tin qua side-channel), Argon2i (chọn block không phụ thuộc dữ liệu), và **Argon2id** kết hợp cả hai. **Argon2id** là biến thể nên dùng cho mật khẩu; hướng dẫn lưu mật khẩu của OWASP xếp nó là lựa chọn ưu tiên, với cấu hình tối thiểu gợi ý là khoảng 19 MiB bộ nhớ, 2 vòng, độ song song 1 (hãy kiểm tra lại bản hiện hành của hướng dẫn trước khi áp dụng).

- **scrypt** cũng memory-hard, ra đời trước Argon2, và có sẵn trong Node.js qua `crypto.scrypt`.
- **PBKDF2** lặp một hash nhanh (như HMAC-SHA256) rất nhiều lần. Không memory-hard nên yếu hơn trước GPU, nhưng vẫn được dùng khi cần tuân thủ chuẩn FIPS.

**Chọn tham số thế nào?** Đo trên server production: chọn giá trị sao cho một lần hash mất vài chục đến vài trăm mili giây, và định kỳ tăng lên khi phần cứng mạnh hơn. Cân nhắc cả tải: nếu 50 người đăng nhập cùng lúc với Argon2 dùng 64MB mỗi lần, server cần 3,2GB chỉ cho việc hash. Quá cao thì chính bạn bị tấn công từ chối dịch vụ (kẻ xấu gửi hàng loạt request đăng nhập để vắt kiệt CPU và RAM).

**Pepper** (tùy chọn): một secret dùng chung, lưu **ngoài database** (biến môi trường, secret manager), trộn thêm vào trước khi hash (thường bằng HMAC). Nếu chỉ database bị lộ mà server không bị lộ, kẻ tấn công không dò được gì. Pepper là lớp bổ sung, không thay thế salt hay hàm hash chậm, và đổi pepper thì phải có kế hoạch vì mọi hash cũ phụ thuộc vào nó.
:::
:::en
## 5. Memory-hard: scrypt and Argon2

The idea of **memory-hard**: force each hash to use **a lot of memory** (tens of MB) and access it in a hard-to-predict order. Why does that hurt attackers? GPUs and custom chips (ASICs) have huge numbers of cheap compute cores, but fast memory is expensive and limited. If each guess needs 19MB, a GPU can no longer run thousands of guesses in parallel, since there isn't memory for all of them. Your server hashes one password per login, so using 19MB briefly is no problem.

**Argon2** won the Password Hashing Competition in 2015 and is standardized in RFC 9106. How it works:

1. From the password, salt and parameters, compute a starting value with the BLAKE2b hash.
2. Allocate an array of **m** KiB of memory, split into 1KiB blocks.
3. Fill the array: each new block is computed from the block right before it **and an older block chosen pseudo-randomly**. Computing the last block requires (nearly) the whole array in memory. Trying to save memory by discarding blocks and recomputing them on demand makes time explode.
4. Pass over the array **t** times (iterations), mixing further each time.
5. The **p** parameter (parallelism) splits the array into p lanes the server can compute in parallel.
6. Hash the final block to produce the result.

There are three variants: Argon2d (picks older blocks based on the data, best against GPUs but may leak information through side channels), Argon2i (data-independent block choice), and **Argon2id** combining both. **Argon2id** is the variant to use for passwords; OWASP's password storage guidance lists it as the preferred choice, with a suggested minimum configuration of about 19 MiB memory, 2 iterations, parallelism 1 (check the current version of the guidance before applying it).

- **scrypt** is also memory-hard, predates Argon2, and ships with Node.js as `crypto.scrypt`.
- **PBKDF2** iterates a fast hash (such as HMAC-SHA256) many times. It isn't memory-hard, so it's weaker against GPUs, but it's still used where FIPS compliance is required.

**How to choose parameters?** Measure on production hardware: pick values so one hash takes tens to a few hundred milliseconds, and raise them periodically as hardware improves. Consider load too: if 50 people log in at once with Argon2 using 64MB each, the server needs 3.2GB just for hashing. Set it too high and you've built your own denial-of-service (an attacker floods login requests to exhaust CPU and RAM).

**Pepper** (optional): a shared secret stored **outside the database** (environment variable, secret manager), mixed in before hashing (usually via HMAC). If only the database leaks and the server doesn't, the attacker can't crack anything. A pepper is an extra layer, not a replacement for salts or slow hashing, and rotating it needs a plan because every existing hash depends on it.
:::

:::vi
## 6. Luồng đăng ký và đăng nhập

Sơ đồ dưới cho thấy dữ liệu đi đâu ở mỗi bước. Hai điểm then chốt: mật khẩu gốc chỉ tồn tại trong bộ nhớ của server trong thời gian ngắn và không bao giờ được ghi xuống; lúc đăng nhập, server không "giải mã" gì cả mà **tính lại** hash từ salt đã lưu rồi so sánh.
:::
:::en
## 6. The registration and login flows

The diagram below shows where data goes at each step. Two key points: the plain password exists in server memory only briefly and is never written down; at login the server doesn't "decrypt" anything but **recomputes** the hash with the stored salt and compares.
:::

```mermaid
sequenceDiagram
    participant U as "Browser"
    participant S as "API server"
    participant DB as "Database"
    U->>S: POST /register with email and password over HTTPS
    Note over S: generate random salt, run Argon2id or bcrypt
    S->>DB: INSERT email and encoded hash string
    U->>S: POST /login with email and password
    S->>DB: SELECT hash string by email
    DB-->>S: encoded hash with algorithm, params, salt
    Note over S: recompute hash with stored salt and params
    Note over S: constant-time compare with stored hash
    S-->>U: 200 with session, or 401 generic error
```

:::vi
**Vì sao phải so sánh "constant-time"?** Phép so sánh chuỗi thông thường (`===`, `strcmp`) dừng ngay ở ký tự khác nhau đầu tiên. Nếu so hai giá trị mà kẻ tấn công kiểm soát một bên, thời gian phản hồi lộ ra "đúng bao nhiêu ký tự đầu". Đo đủ nhiều lần, họ dò được từng ký tự một. Hàm `compare`/`verify` của thư viện so sánh hết mọi byte bất kể khác ở đâu (Node có sẵn `crypto.timingSafeEqual`). Với hash mật khẩu có salt, rủi ro thực tế thấp hơn so với so sánh token, nhưng không có lý do gì để tự viết.

**Vì sao vẫn hash khi email không tồn tại?** Nếu email không có trong database mà server trả lỗi ngay, request đó nhanh hơn hẳn request có email đúng (vì phải chạy bcrypt 100ms). Kẻ tấn công đo thời gian là biết email nào đã đăng ký (**user enumeration**). Vì vậy code ở mục 7 vẫn chạy `compare` với một hash giả, và trả cùng một thông báo lỗi cho cả hai trường hợp.
:::
:::en
**Why compare in "constant time"?** A normal string comparison (`===`, `strcmp`) stops at the first differing character. When comparing values where an attacker controls one side, the response time leaks "how many leading characters were right". Measured enough times, they can recover it character by character. Library `compare`/`verify` functions compare every byte regardless of where the difference is (Node has `crypto.timingSafeEqual`). With salted password hashes the practical risk is lower than with token comparisons, but there's no reason to roll your own.

**Why still hash when the email doesn't exist?** If the server returns an error immediately for an unknown email, that request is much faster than one with a valid email (which runs a 100ms bcrypt). An attacker measuring timing learns which emails are registered (**user enumeration**). So the code in section 7 still runs `compare` against a dummy hash, and returns the same error message in both cases.
:::

:::vi
## 7. Ví dụ code với Node.js

Đăng ký: hash mật khẩu rồi lưu chuỗi hash. Đăng nhập: dùng hàm `compare`/`verify` của thư viện, **không tự hash rồi so sánh chuỗi bằng `===`**. Hàm của thư viện tự đọc salt và cost từ chuỗi hash đã lưu. Luôn dùng API async: hash tốn CPU cả trăm mili giây, gọi bản đồng bộ trong request handler sẽ chặn event loop của Node (xem [Runtime backend](#/backend/fresher/backend-runtime)); các thư viện này chạy phần tính toán trên thread pool của libuv.
:::
:::en
## 7. Code examples in Node.js

Registration: hash the password and store the hash string. Login: use the library's `compare`/`verify`, **never hash yourself and compare strings with `===`**. The library reads the salt and cost from the stored hash string. Always use the async API: hashing burns a hundred milliseconds of CPU, and calling the synchronous version in a request handler blocks Node's event loop (see [Backend runtimes](#/backend/fresher/backend-runtime)); these libraries run the computation on libuv's thread pool.
:::

```ts
import bcrypt from 'bcrypt'

const BCRYPT_COST = 12 // measure on your hardware; raise over time
// A valid bcrypt hash of a random string, computed once at startup
const DUMMY_BCRYPT_HASH = bcrypt.hashSync(crypto.randomUUID(), BCRYPT_COST)

export async function register(email: string, password: string) {
  if (password.length < 8) throw new ValidationError('password too short')
  // Async API: hashing is CPU-heavy, don't block the event loop with hashSync
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST) // salt generated internally
  // e.g. $2b$12$Q9q0b... (60 chars: algorithm, cost, salt and hash together)
  return db.users.create({ email, passwordHash })
}

export async function login(email: string, password: string) {
  const user = await db.users.findByEmail(email)
  // Compare even when the user doesn't exist, to avoid leaking which emails exist via timing
  const hash = user?.passwordHash ?? DUMMY_BCRYPT_HASH
  const ok = await bcrypt.compare(password, hash)
  if (!user || !ok) throw new UnauthorizedError('invalid email or password')

  // Upgrade old hashes transparently when the cost is raised
  if (bcrypt.getRounds(user.passwordHash) < BCRYPT_COST) {
    await db.users.update(user.id, { passwordHash: await bcrypt.hash(password, BCRYPT_COST) })
  }
  return user
}
```

```ts
// Argon2id with the `argon2` package
import argon2 from 'argon2'

const hash = await argon2.hash(password, {
  type: argon2.argon2id,
  memoryCost: 19456, // KiB (about 19 MiB)
  timeCost: 2,       // iterations
  parallelism: 1,
}) // salt generated internally
// $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>  — parameters are stored in the string

const ok = await argon2.verify(hash, password)
// argon2.needsRehash(hash, options) tells you when stored params are below current ones
```

```sql
CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,   -- the full encoded string; no separate salt column needed
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

:::vi
## 8. Thực tế: những thứ xung quanh việc lưu mật khẩu

Hash đúng chỉ là một phần. Một hệ thống mật khẩu an toàn còn cần:

- **Chính sách mật khẩu hợp lý**: hướng dẫn của NIST (SP 800-63B) khuyến nghị ưu tiên **độ dài** hơn là bắt buộc ký tự đặc biệt, **không** bắt đổi mật khẩu định kỳ nếu không có dấu hiệu bị lộ, và **chặn các mật khẩu đã bị lộ** hoặc quá phổ biến. Lý do: quy tắc phức tạp khiến người dùng chọn `Password1!` và ghi ra giấy, còn danh sách mật khẩu bị lộ chính là thứ kẻ tấn công dùng ở bước 1. Cho phép mật khẩu dài và cho phép dán (paste) để người dùng dùng trình quản lý mật khẩu.
- **Rate limiting và khóa tạm thời** khi đăng nhập sai nhiều lần, để chống dò mật khẩu online (xem [Rate limiting](#/backend/middle/rate-limiting)).
- **Xác thực hai lớp (2FA/MFA)** để mật khẩu bị lộ cũng chưa đủ để đăng nhập.
- **Reset mật khẩu đúng cách**: token ngẫu nhiên đủ dài, chỉ dùng một lần, hết hạn nhanh, lưu **hash của token** trong database chứ không lưu token gốc (token ngẫu nhiên dài nên SHA-256 là đủ, không cần bcrypt, vì không có "từ điển" để dò). Sau khi đổi mật khẩu, hủy các session đang có.
- **Không log mật khẩu**: cẩn thận với middleware log toàn bộ `req.body`, hay thông báo lỗi in ra dữ liệu đầu vào. Xem [Logging](#/backend/junior/logging).
- **Chỉ truyền qua HTTPS.**
- **Hash trên server**, không phải trên client. Nếu chỉ hash ở client rồi gửi lên, thì chính chuỗi hash đó trở thành "mật khẩu", lộ database vẫn đăng nhập được.
:::
:::en
## 8. In practice: everything around password storage

Correct hashing is only part of it. A secure password system also needs:

- **A sensible password policy**: NIST guidance (SP 800-63B) recommends favouring **length** over mandatory special characters, **not** forcing periodic changes without evidence of compromise, and **blocking known-breached** or overly common passwords. The reason: complex rules push users to `Password1!` written on a sticky note, while breached-password lists are exactly what attackers use in step 1. Allow long passwords and allow pasting so people can use password managers.
- **Rate limiting and temporary lockouts** after repeated failures, against online guessing (see [Rate limiting](#/backend/middle/rate-limiting)).
- **Two-factor authentication (2FA/MFA)** so a leaked password alone isn't enough to log in.
- **Proper password resets**: a long random token, single use, short expiry, storing the **token's hash** in the database rather than the token itself (a long random token is fine with SHA-256, no bcrypt needed, since there's no "dictionary" to guess from). After a password change, revoke existing sessions.
- **Never log passwords**: beware middleware that logs the whole `req.body`, or error messages echoing input. See [Logging](#/backend/junior/logging).
- **Transmit only over HTTPS.**
- **Hash on the server**, not the client. If you only hash on the client and send that, the hash itself becomes "the password" and a leaked database still lets attackers log in.
:::

:::vi
## 9. Lỗi hay gặp

- Lưu plaintext hoặc mã hóa hai chiều "để còn gửi lại mật khẩu cho người dùng".
- Dùng MD5, SHA-1, SHA-256 (kể cả có salt) cho mật khẩu.
- Dùng một salt cố định cho mọi user, hoặc salt ngắn, sinh bằng `Math.random()` thay vì bộ sinh số ngẫu nhiên an toàn.
- Tự viết thuật toán hash "sáng tạo", như hash nhiều lần lồng nhau theo kiểu tự chế.
- So sánh hash bằng `===` thay vì hàm `compare`/`verify` của thư viện.
- Dùng `bcrypt.hashSync` trong request handler của Node.js, chặn event loop.
- Không biết bcrypt cắt mật khẩu sau 72 byte.
- Thông báo lỗi hoặc thời gian phản hồi khác nhau cho "email không tồn tại" và "sai mật khẩu".
- Đặt cost quá thấp "cho nhanh", hoặc quá cao đến mức đăng nhập mất vài giây và dễ bị tấn công từ chối dịch vụ.
:::
:::en
## 9. Common mistakes

- Storing plaintext or reversible encryption "so we can send users their password".
- Using MD5, SHA-1 or SHA-256 (even salted) for passwords.
- Using one fixed salt for all users, or short salts generated with `Math.random()` instead of a secure random generator.
- Inventing "creative" hashing schemes, such as homemade nested hashing.
- Comparing hashes with `===` instead of the library's `compare`/`verify`.
- Using `bcrypt.hashSync` in a Node.js request handler, blocking the event loop.
- Not knowing bcrypt truncates passwords after 72 bytes.
- Different error messages or response times for "email not found" and "wrong password".
- Setting the cost too low "for speed", or so high that login takes seconds and invites denial of service.
:::

:::vi
## 10. Câu hỏi phỏng vấn
:::
:::en
## 10. Interview questions
:::

<details>
<summary>Q1. Bạn lưu mật khẩu người dùng thế nào? / How do you store user passwords?</summary>

:::vi
Em không bao giờ lưu plaintext hay mã hóa hai chiều. Em dùng một hàm hash mật khẩu chuyên dụng như Argon2id hoặc bcrypt. Các hàm này tự sinh salt ngẫu nhiên cho từng user và chậm có chủ đích, có tham số cost điều chỉnh được; Argon2id còn tốn nhiều bộ nhớ để chống tấn công bằng GPU. Database chỉ lưu chuỗi hash, trong đó đã có thuật toán, tham số và salt. Khi đăng nhập, em dùng hàm `verify` của thư viện để tính lại và so sánh. Ngoài ra em thêm rate limit cho đăng nhập, trả cùng một thông báo lỗi cho email sai và mật khẩu sai, cân nhắc 2FA, và đảm bảo không log mật khẩu.
:::
:::en
I never store plaintext or reversible encryption. I use a dedicated password hashing function such as Argon2id or bcrypt. They generate a random salt per user and are deliberately slow with a tunable cost; Argon2id is also memory-hard to resist GPU attacks. The database stores only the hash string, which already contains the algorithm, parameters and salt. At login I use the library's `verify` to recompute and compare. I also rate-limit login, return the same error for wrong email and wrong password, consider 2FA, and make sure passwords are never logged.
:::

</details>

<details>
<summary>Q2. Salt là gì? Có cần giữ bí mật salt không? / What is a salt? Does it need to be secret?</summary>

:::vi
Salt là chuỗi ngẫu nhiên riêng cho từng user, được trộn vào mật khẩu trước khi hash. Tác dụng của nó không phải là giấu, mà là biến mỗi user thành một bài toán riêng: hai người cùng mật khẩu có hash khác nhau, bảng tra sẵn trở nên vô dụng, và một lần tính hash chỉ kiểm tra được một user thay vì cả bảng. Vì vậy salt không cần bí mật, nó được lưu ngay cạnh hash; bcrypt và Argon2 còn nhúng luôn salt vào chuỗi kết quả. Thứ được giữ bí mật bên ngoài database là pepper, một lớp bảo vệ tùy chọn.
:::
:::en
A salt is a random string unique to each user, mixed into the password before hashing. Its job isn't hiding but making each user a separate problem: two people with the same password get different hashes, precomputed tables become useless, and one hash computation tests only one user instead of the whole table. So the salt needn't be secret and is stored right next to the hash; bcrypt and Argon2 even embed it in the output string. What's kept secret outside the database is a pepper, an optional extra layer.
:::

</details>

<details>
<summary>Q3. Vì sao không dùng SHA-256 có salt cho mật khẩu? / Why not use salted SHA-256 for passwords?</summary>

:::vi
Vì SHA-256 được thiết kế để nhanh. Salt chống được bảng tra sẵn và buộc dò từng user, nhưng với mỗi user, kẻ tấn công vẫn thử được hàng tỷ mật khẩu mỗi giây bằng GPU, và mật khẩu thật thường nằm trong danh sách mật khẩu phổ biến. Hàm như bcrypt hay Argon2 chậm có chủ đích và điều chỉnh được: bcrypt lặp bước thiết lập key 2^cost lần, Argon2 bắt mỗi lần hash lấp đầy hàng chục MB bộ nhớ nên GPU không chạy song song được nhiều. Người dùng thật chỉ chờ thêm một chút khi đăng nhập, còn kẻ tấn công bị chậm đi rất nhiều lần.
:::
:::en
Because SHA-256 is designed to be fast. A salt defeats precomputed tables and forces per-user cracking, but for each user an attacker can still try billions of passwords per second on a GPU, and real passwords are often in common-password lists. Functions like bcrypt or Argon2 are deliberately and tunably slow: bcrypt repeats its key setup 2^cost times, and Argon2 makes every hash fill tens of MB of memory so a GPU can't run many in parallel. A real user waits a little longer at login, while the attacker is slowed down enormously.
:::

</details>

<details>
<summary>Q4. Hash và mã hóa khác nhau thế nào? Khi nào dùng cái nào? / Hashing vs encryption: what's the difference and when do you use each?</summary>

:::vi
Mã hóa là hai chiều, có key thì giải mã lấy lại dữ liệu gốc; dùng khi hệ thống cần đọc lại dữ liệu, như token của bên thứ ba hay thông tin cần hiển thị lại. Hash là một chiều, không có cách lấy lại dữ liệu gốc, chỉ kiểm tra được đầu vào có khớp không bằng cách tính lại; dùng cho mật khẩu, vì server chỉ cần xác minh chứ không cần biết mật khẩu. Mã hóa mật khẩu còn có điểm yếu là key thường nằm trên chính server, nên lộ server là lộ hết. Một hệ thống gửi lại được mật khẩu cũ cho bạn chứng tỏ họ lưu plaintext hoặc mã hóa, tức là lưu sai.
:::
:::en
Encryption is two-way: with the key you decrypt back to the original; use it when the system must read the data again, like third-party tokens or information to display later. Hashing is one-way: there's no way back, you can only check whether an input matches by recomputing; use it for passwords, since the server only needs to verify, not know, the password. Encrypting passwords has the added weakness that the key usually lives on the same server, so a server compromise exposes everything. A system that can send you your old password is storing plaintext or encryption, which is wrong.
:::

</details>

<details>
<summary>Q5. Hệ thống cũ đang lưu mật khẩu bằng MD5. Bạn chuyển sang bcrypt thế nào mà không bắt mọi người đổi mật khẩu? / A legacy system stores MD5 passwords. How do you migrate to bcrypt without forcing everyone to reset?</summary>

:::vi
Có hai cách thường dùng. Cách một là nâng cấp khi đăng nhập: lúc user đăng nhập, kiểm tra theo MD5 cũ, nếu đúng thì hash lại mật khẩu gốc bằng bcrypt và lưu đè, đánh dấu thuật toán. Nhược điểm là người không đăng nhập lại thì vẫn còn MD5 trần trong database. Cách hai là bọc ngay toàn bộ: tính `bcrypt(md5_hash_cũ)` cho mọi dòng trong một lần chạy, nên không còn MD5 trần nằm trong database. Khi đăng nhập thì tính `bcrypt.compare(md5(password), stored)`, rồi chuyển sang `bcrypt(password)` thuần khi user đăng nhập thành công. Em sẽ kết hợp cả hai, lưu thêm một cột hoặc tiền tố cho biết thuật toán của từng dòng, và sau một thời gian thì bắt reset với những tài khoản lâu không đăng nhập.
:::
:::en
There are two common approaches. One is upgrade-on-login: when a user logs in, check against the old MD5, and if it matches, rehash the plain password with bcrypt and overwrite, marking the algorithm. The downside is that users who never log in again keep bare MD5 hashes in the database. The other is wrapping everything at once: compute `bcrypt(old_md5_hash)` for every row in one run, so no bare MD5 remains. At login compute `bcrypt.compare(md5(password), stored)`, then switch to plain `bcrypt(password)` after a successful login. I'd combine both, store a column or prefix indicating each row's algorithm, and after a while force resets for long-inactive accounts.
:::

</details>

<details>
<summary>Q6. Đoán xem: một service Node.js dùng bcrypt.hashSync cost 12 ở endpoint /login. Khi có đợt nhiều người đăng nhập cùng lúc, chuyện gì xảy ra? / Predict: a Node.js service uses bcrypt.hashSync with cost 12 in /login. What happens when many users log in at once?</summary>

:::vi
Mỗi lần gọi `hashSync` hay `compareSync` chiếm thread chính của Node trong suốt thời gian hash, có thể hàng trăm mili giây. Trong lúc đó event loop không xử lý được gì khác, kể cả các request không liên quan như đọc sản phẩm hay health check. Nếu 20 người đăng nhập cùng lúc, request thứ 20 chờ tổng thời gian của 19 lần hash trước, và toàn bộ API bị chậm theo. Sửa bằng cách dùng bản async `bcrypt.hash`/`compare`, vốn chạy trên thread pool của libuv. Thread pool mặc định chỉ có 4 thread, nên với tải đăng nhập lớn có thể cần tăng `UV_THREADPOOL_SIZE`, chạy nhiều process, và đặt rate limit cho endpoint đăng nhập để kẻ xấu không dùng nó vắt kiệt CPU.
:::
:::en
Each `hashSync` or `compareSync` call occupies Node's main thread for the whole hash, possibly hundreds of milliseconds. Meanwhile the event loop can't handle anything else, including unrelated requests like reading products or health checks. If 20 people log in at once, the 20th request waits for the 19 hashes before it, and the whole API slows down. The fix is the async `bcrypt.hash`/`compare`, which runs on libuv's thread pool. That pool has only 4 threads by default, so heavy login load may need a larger `UV_THREADPOOL_SIZE`, multiple processes, and rate limiting on the login endpoint so attackers can't use it to exhaust the CPU.
:::

</details>

:::vi
## 11. Tóm tắt

- Giả định database sẽ bị lộ; cách lưu mật khẩu quyết định kết quả của tấn công offline, nơi không có rate limit.
- Không plaintext, không mã hóa hai chiều, không MD5/SHA-1/SHA-256: hash nhanh cho phép đoán hàng tỷ lần mỗi giây.
- Salt ngẫu nhiên cho từng user biến mỗi user thành một bài toán riêng; salt không cần bí mật.
- bcrypt chậm nhờ lặp 2^cost lần; Argon2id và scrypt còn memory-hard nên GPU khó chạy song song.
- Chuỗi hash tự chứa thuật toán, tham số và salt; dùng `compare`/`verify` constant-time của thư viện, API async trong Node.js.
- Chống user enumeration bằng thông báo lỗi và thời gian phản hồi giống nhau.
- Kết hợp rate limit, 2FA, reset mật khẩu an toàn và không bao giờ log mật khẩu.
:::
:::en
## 11. Summary

- Assume the database will leak; how you store passwords decides the outcome of offline attacks, where there are no rate limits.
- No plaintext, no reversible encryption, no MD5/SHA-1/SHA-256: fast hashes allow billions of guesses per second.
- A random per-user salt makes each user a separate problem; it needn't be secret.
- bcrypt is slow by repeating 2^cost rounds; Argon2id and scrypt are also memory-hard, so GPUs can't parallelize them well.
- The hash string carries the algorithm, parameters and salt; use the library's constant-time `compare`/`verify` and async APIs in Node.js.
- Prevent user enumeration with identical error messages and response times.
- Add rate limiting, 2FA, safe password resets, and never log passwords.
:::
