---
title_vi: npm, package.json, semver và lockfile
title_en: npm, package.json, semver and lockfiles
summary_vi: Mọi dự án JavaScript đều bắt đầu từ package.json. Bài này mổ xẻ những gì npm thực sự làm khi bạn gõ npm install, cách một range semver được chọn thành một phiên bản cụ thể, lockfile chứa gì và vì sao phải commit, Node.js tìm package trong node_modules ra sao, hoisting và phantom dependency, pnpm khác gì, và các rủi ro bảo mật của dependency.
summary_en: Every JavaScript project starts with package.json. This article takes apart what npm actually does when you type npm install, how a semver range is resolved to a concrete version, what the lockfile contains and why it must be committed, how Node.js finds packages in node_modules, hoisting and phantom dependencies, how pnpm differs, and the security risks of dependencies.
tags: npm, nodejs, tooling, semver, interview
---

:::vi
## 1. Vấn đề: "máy tôi chạy được mà"

Một dự án frontend hiện đại dùng hàng chục package trực tiếp, và mỗi package lại phụ thuộc vào package khác. Tổng số package trong `node_modules` thường lên tới hàng trăm, có khi hàng nghìn. Bạn chỉ khai báo vài chục dòng, phần còn lại là **cây phụ thuộc gián tiếp (transitive dependencies)** mà bạn chưa từng nhìn thấy.

Nếu không quản lý chặt chẽ cái cây này:

- Hai người cài cùng dự án vào hai thời điểm khác nhau nhận được **phiên bản khác nhau**, và bug chỉ xuất hiện trên một máy.
- CI build thành công hôm qua nhưng thất bại hôm nay dù không ai sửa code, vì một package gián tiếp vừa ra bản mới.
- Một package bị chèn mã độc lan vào dự án mà không ai hay.

**npm** (Node Package Manager) cùng với `package.json`, **semver** và **lockfile** là bộ công cụ để giải quyết những vấn đề đó. Mỗi thứ giữ một vai trò riêng: `package.json` nói **bạn muốn gì** (khoảng phiên bản chấp nhận được), semver là **quy ước** để khoảng đó có ý nghĩa, lockfile ghi **chính xác cái đã cài**, còn npm là chương trình biến ý muốn thành một thư mục `node_modules` cụ thể. Các package manager khác như **pnpm**, **Yarn** và **Bun** dùng cùng ý tưởng, khác nhau ở cách lưu trữ trên ổ đĩa và tốc độ.

Để dùng đúng những công cụ này, bạn cần hiểu cơ chế bên dưới: npm chọn phiên bản thế nào, đặt package vào đâu, và Node.js tìm lại package đó ra sao. Hầu hết các lỗi khó hiểu về dependency (hai bản React, import được package không khai báo, CI khác máy local) đều giải thích được khi nắm ba cơ chế đó.
:::
:::en
## 1. The problem: "works on my machine"

A modern frontend project uses dozens of direct packages, and each depends on others. The total in `node_modules` often reaches hundreds, sometimes thousands. You declare a few dozen lines; the rest is a **transitive dependency tree** you have never looked at.

Without careful management of that tree:

- Two people installing the same project at different times get **different versions**, and a bug shows up on only one machine.
- CI passed yesterday but fails today with no code changes, because a transitive dependency just published a new version.
- A package with injected malware spreads into the project unnoticed.

**npm** (Node Package Manager) together with `package.json`, **semver** and the **lockfile** is the toolkit for these problems. Each plays a distinct role: `package.json` says **what you want** (acceptable version ranges), semver is the **convention** that gives those ranges meaning, the lockfile records **exactly what was installed**, and npm is the program that turns your wishes into a concrete `node_modules` folder. Other package managers such as **pnpm**, **Yarn** and **Bun** share the same ideas and differ in on-disk layout and speed.

To use these tools well you need the mechanisms underneath: how npm picks versions, where it puts packages, and how Node.js finds them again. Almost every confusing dependency bug (two copies of React, importing a package you never declared, CI behaving differently from your laptop) is explained by those three mechanisms.
:::

:::vi
## 2. package.json: các trường quan trọng

`package.json` là "hồ sơ" của dự án. Các trường hay gặp:

- **`name`, `version`:** bắt buộc nếu publish package.
- **`private: true`:** chặn vô tình publish ứng dụng lên npm registry.
- **`scripts`:** lệnh chạy bằng `npm run <tên>`. Một số tên đặc biệt chạy được không cần `run`: `npm start`, `npm test`.
- **`dependencies`:** package cần khi **ứng dụng chạy** (React, axios...).
- **`devDependencies`:** package chỉ cần khi **phát triển và build** (TypeScript, Vite, ESLint, Vitest...).
- **`peerDependencies`:** dành cho **thư viện**: "tôi cần package này nhưng dùng bản mà dự án của bạn đã cài" (phân tích kỹ ở mục 8).
- **`engines`:** phiên bản Node.js yêu cầu.
- **`type`:** `"module"` để file `.js` là ES Module (xem bài [module](#/frontend/junior/es-modules)).
- **`main`, `module`, `exports`, `types`:** điểm vào khi package được import (quan trọng khi viết thư viện).
- **`overrides`:** ép phiên bản của package gián tiếp (mục 9).

Một lưu ý thực tế: với ứng dụng frontend được bundle, ranh giới giữa `dependencies` và `devDependencies` **không ảnh hưởng tới bundle**, vì bundler chỉ đưa vào những gì code thực sự import. Nó quan trọng hơn với ứng dụng Node.js chạy trên server (khi cài production bằng `npm ci --omit=dev`, devDependencies không được cài) và với thư viện được publish (người dùng thư viện chỉ nhận `dependencies` của nó, không bao giờ nhận devDependencies). Dù vậy vẫn nên phân loại đúng để rõ ý định.
:::
:::en
## 2. package.json: the important fields

`package.json` is the project's profile. Common fields:

- **`name`, `version`:** required if you publish the package.
- **`private: true`:** prevents accidentally publishing an app to the npm registry.
- **`scripts`:** commands run with `npm run <name>`. Some special names work without `run`: `npm start`, `npm test`.
- **`dependencies`:** packages needed when **the app runs** (React, axios...).
- **`devDependencies`:** packages needed only for **development and build** (TypeScript, Vite, ESLint, Vitest...).
- **`peerDependencies`:** for **libraries**: "I need this package, but use the version your project already has" (covered in depth in section 8).
- **`engines`:** the required Node.js version.
- **`type`:** `"module"` makes `.js` files ES Modules (see [modules](#/frontend/junior/es-modules)).
- **`main`, `module`, `exports`, `types`:** entry points when the package is imported (important when writing libraries).
- **`overrides`:** forces the version of a transitive package (section 9).

A practical note: for a bundled frontend app, the `dependencies` vs `devDependencies` split **doesn't affect the bundle**, since the bundler only includes what your code actually imports. It matters more for Node.js server apps (a production install with `npm ci --omit=dev` skips devDependencies) and for published libraries (consumers receive the library's `dependencies`, never its devDependencies). Still, classify correctly to make intent clear.
:::

```json
{
  "name": "shop-web",
  "version": "1.4.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "pretest": "npm run lint",
    "test": "vitest run",
    "lint": "eslint ."
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "zod": "~3.23.8"
  },
  "devDependencies": {
    "typescript": "^5.6.0",
    "vite": "^6.0.0",
    "vitest": "^2.1.0"
  }
}
```

:::vi
Các số phiên bản trong ví dụ chỉ để minh hoạ cú pháp, không phải khuyến nghị phiên bản cụ thể.

### Script chạy thế nào

Khi bạn gõ `npm run build`, npm làm mấy việc:

1. Đọc chuỗi lệnh trong `scripts.build`.
2. Nếu có script tên `prebuild`, chạy nó trước. Sau khi `build` xong, nếu có `postbuild` thì chạy tiếp. Ở ví dụ trên, `npm test` sẽ chạy `pretest` (lint) rồi mới tới `vitest run`.
3. Chạy lệnh trong một shell, với biến môi trường `PATH` được **thêm thư mục `node_modules/.bin`** của dự án lên đầu.

Bước 3 giải thích vì sao trong `scripts` bạn viết được `vite` hay `eslint` mà không cần cài global. Khi npm cài một package có khai báo trường `bin` (ví dụ `vite`), nó tạo một liên kết trong `node_modules/.bin/vite` trỏ tới file thực thi của package. Shell tìm `vite` trong `PATH`, thấy ngay bản cục bộ của dự án. Vì vậy mỗi dự án dùng đúng phiên bản công cụ của nó, và `npx vite` cũng hoạt động theo cùng cách: tìm trong `node_modules/.bin` trước, không có mới tải tạm.
:::
:::en
The version numbers in the example only illustrate the syntax; they aren't specific version recommendations.

### How scripts run

When you type `npm run build`, npm does a few things:

1. Reads the command string in `scripts.build`.
2. If there's a script named `prebuild`, runs it first. After `build` finishes, runs `postbuild` if present. In the example above, `npm test` runs `pretest` (lint) before `vitest run`.
3. Runs the command in a shell, with the `PATH` environment variable **prefixed with the project's `node_modules/.bin`** folder.

Step 3 explains why you can write `vite` or `eslint` in `scripts` without a global install. When npm installs a package that declares a `bin` field (e.g. `vite`), it creates a link at `node_modules/.bin/vite` pointing to the package's executable. The shell looks up `vite` in `PATH` and finds the project-local copy first. So every project uses its own tool version, and `npx vite` works the same way: it checks `node_modules/.bin` first and only downloads a temporary copy if it's missing.
:::

:::vi
## 3. Semver: từ range đến một phiên bản cụ thể

**Semantic Versioning** dùng dạng `MAJOR.MINOR.PATCH`, ví dụ `4.17.21`:

- **MAJOR:** thay đổi **phá vỡ tương thích** (breaking change).
- **MINOR:** thêm tính năng, vẫn tương thích ngược.
- **PATCH:** sửa lỗi, tương thích ngược.
- Bản **pre-release** có hậu tố: `2.0.0-beta.1`. Bản này được coi là **nhỏ hơn** `2.0.0`.

Trong `package.json`, phiên bản thường là một **khoảng (range)**, như bảng bên dưới.
:::
:::en
## 3. Semver: from a range to a concrete version

**Semantic Versioning** uses `MAJOR.MINOR.PATCH`, e.g. `4.17.21`:

- **MAJOR:** **breaking** changes.
- **MINOR:** new features, backward compatible.
- **PATCH:** bug fixes, backward compatible.
- **Pre-releases** have a suffix: `2.0.0-beta.1`. It sorts **lower** than `2.0.0`.

In `package.json`, versions are usually a **range**, as in the table below.
:::

| Range | Nghĩa / Meaning | Ví dụ khớp / Example matches |
|---|---|---|
| `1.2.3` | Đúng bản này / Exactly this | `1.2.3` |
| `^1.2.3` | `>=1.2.3 <2.0.0` | `1.2.3` → `1.9.0`, không / not `2.0.0` |
| `~1.2.3` | `>=1.2.3 <1.3.0` | `1.2.3` → `1.2.9`, không / not `1.3.0` |
| `^0.2.3` | `>=0.2.3 <0.3.0` | `0.2.3` → `0.2.9`, không / not `0.3.0` |
| `^0.0.3` | `>=0.0.3 <0.0.4` | chỉ / only `0.0.3` |
| `>=1.2.0 <2.0.0` | Khoảng tường minh / Explicit range | |
| `*` hoặc / or `latest` | Bất kỳ / Anything ⚠️ | |

:::vi
Quy tắc của `^` dễ nhớ nhất khi diễn đạt là: **"cho phép thay đổi mọi thứ bên phải con số khác 0 đầu tiên"**. Với `1.2.3`, số khác 0 đầu tiên là MAJOR, nên MINOR và PATCH được đổi. Với `0.2.3`, số khác 0 đầu tiên là MINOR, nên chỉ PATCH được đổi. Lý do: quy ước semver coi `0.x` là giai đoạn API chưa ổn định, nên tăng MINOR ở `0.x` có thể chứa breaking change, và npm xử lý chặt hơn cho an toàn.

### npm chọn phiên bản thế nào

Khi cần cài `zod@~3.23.8` mà chưa có lockfile, npm làm như sau:

1. Gửi request tới registry lấy **packument** của `zod`: một tài liệu JSON liệt kê **mọi phiên bản** đã publish, mỗi bản kèm URL tarball, hash `integrity`, danh sách dependency của bản đó, và các **dist-tag** như `latest`, `next`.
2. Lọc ra các phiên bản **thỏa mãn range**. Bản pre-release mặc định bị loại: `^1.2.3` không khớp `1.3.0-beta.1`. Pre-release chỉ được xét khi chính range có nhắc tới pre-release của cùng bộ số `MAJOR.MINOR.PATCH`.
3. Chọn một bản trong số đó: nếu bản gắn tag `latest` nằm trong range thì npm ưu tiên nó, nếu không thì lấy bản **cao nhất** thỏa mãn.
4. Đọc dependency của bản vừa chọn, rồi lặp lại từ bước 1 cho từng dependency đó. Đó là cách cả cây gián tiếp được dựng lên.

Bảng dưới đây cho thấy vì sao range thôi là chưa đủ. Giả sử `package.json` khai báo `"chart-lib": "^2.1.0"` và tác giả publish dần các bản mới:

| Ngày | Bản mới nhất trên registry | Cài mới **không** có lockfile nhận được | Cài **có** lockfile (khoá ở 2.1.0) nhận được |
|---|---|---|---|
| Tháng 1 | 2.1.0 | 2.1.0 | 2.1.0 |
| Tháng 3 | 2.2.0 | 2.2.0 | 2.1.0 |
| Tháng 5 | 2.3.0 (vô tình có bug) | 2.3.0 ❌ | 2.1.0 ✅ |
| Tháng 6 | 3.0.0 | 2.3.0 (3.x nằm ngoài `^2`) | 2.1.0 |

Ở tháng 5, một máy mới clone dự án sẽ nhận bản lỗi dù không ai sửa một dòng code nào. Điểm then chốt: semver là **lời hứa của tác giả package**, không phải bảo đảm. Một bản "minor" hay "patch" vẫn có thể vô tình làm hỏng code của bạn. Đó là lý do cần lockfile.

`npm install <pkg>` không kèm phiên bản sẽ lấy bản gắn tag `latest` và lưu vào `package.json` dưới dạng `^<phiên bản đó>`.
:::
:::en
The `^` rule is easiest to remember as: **"allow changes to everything to the right of the first non-zero number"**. For `1.2.3` the first non-zero number is MAJOR, so MINOR and PATCH may change. For `0.2.3` it's MINOR, so only PATCH may change. The reason: the semver convention treats `0.x` as the unstable-API phase, where a MINOR bump may contain breaking changes, so npm is stricter for safety.

### How npm picks a version

When it needs to install `zod@~3.23.8` and there's no lockfile, npm does this:

1. Requests the **packument** for `zod` from the registry: a JSON document listing **every published version**, each with its tarball URL, `integrity` hash, its own dependency list, plus **dist-tags** such as `latest` and `next`.
2. Filters the versions that **satisfy the range**. Pre-releases are excluded by default: `^1.2.3` does not match `1.3.0-beta.1`. Pre-releases are only considered when the range itself mentions a pre-release of the same `MAJOR.MINOR.PATCH` tuple.
3. Picks one of them: if the version tagged `latest` is in range npm prefers it, otherwise the **highest** satisfying version.
4. Reads the chosen version's dependencies and repeats from step 1 for each. That's how the whole transitive tree gets built.

The table below shows why a range alone isn't enough. Suppose `package.json` declares `"chart-lib": "^2.1.0"` and the author keeps publishing:

| Date | Newest on the registry | Fresh install **without** a lockfile gets | Install **with** a lockfile (locked at 2.1.0) gets |
|---|---|---|---|
| January | 2.1.0 | 2.1.0 | 2.1.0 |
| March | 2.2.0 | 2.2.0 | 2.1.0 |
| May | 2.3.0 (accidentally buggy) | 2.3.0 ❌ | 2.1.0 ✅ |
| June | 3.0.0 | 2.3.0 (3.x is outside `^2`) | 2.1.0 |

In May, a fresh clone gets the broken version even though nobody touched the code. The key point: semver is **the package author's promise**, not a guarantee. A "minor" or "patch" release can still accidentally break your code. That's why you need a lockfile.

`npm install <pkg>` without a version takes the version tagged `latest` and saves it to `package.json` as `^<that version>`.
:::

:::vi
## 4. npm install thực sự làm gì

Từ khi gõ `npm install` tới khi có `node_modules`, npm đi qua một chuỗi bước. Hiểu chuỗi này giúp bạn biết lỗi xảy ra ở đâu (mạng, xung đột phiên bản, hay script cài đặt).

1. **Đọc đầu vào:** `package.json` (bạn muốn gì), lockfile nếu có (lần trước đã cài gì), và cây `node_modules` hiện tại nếu có (trên đĩa đang có gì).
2. **Dựng cây lý tưởng (ideal tree):** với mỗi dependency, nếu lockfile đã ghi một phiên bản và phiên bản đó **vẫn thỏa mãn** range trong `package.json`, npm giữ nguyên nó. Nếu chưa có hoặc không còn thỏa mãn, npm giải range như mục 3. Đồng thời npm quyết định **vị trí** của từng package trong cây thư mục (hoisting, mục 6) và kiểm tra peer dependency (mục 8).
3. **So sánh (diff)** cây lý tưởng với cây thực tế trên đĩa để biết cần thêm, xoá, hay thay package nào. Đây là lý do lần `npm install` thứ hai thường rất nhanh: gần như không có gì để làm.
4. **Tải tarball:** với mỗi package cần thêm, npm tìm trong **cache cục bộ** (thư mục `~/.npm/_cacache`, đánh địa chỉ theo nội dung) trước, không có mới tải từ registry.
5. **Kiểm tra toàn vẹn:** tính hash của tarball và so với trường `integrity` (dạng `sha512-...`). Sai một byte là npm báo lỗi `EINTEGRITY` và dừng. Cơ chế này chặn việc tarball bị sửa trên đường truyền hoặc trên mirror.
6. **Giải nén** vào đúng vị trí trong `node_modules`.
7. **Chạy lifecycle script** của các package có khai báo (`preinstall`, `install`, `postinstall`), ví dụ để biên dịch native addon hoặc tải binary theo hệ điều hành. Đây cũng là chỗ rủi ro bảo mật lớn nhất (mục 9).
8. **Liên kết bin** vào `node_modules/.bin`.
9. **Ghi lại lockfile** để phản ánh cây vừa cài.

Sơ đồ dưới đây tóm tắt luồng này, và chỗ nó rẽ nhánh khi có hay không có lockfile.
:::
:::en
## 4. What npm install actually does

From typing `npm install` to having a `node_modules` folder, npm goes through a pipeline. Knowing it tells you where an error comes from (network, version conflicts, or install scripts).

1. **Read the inputs:** `package.json` (what you want), the lockfile if any (what was installed last time), and the current `node_modules` tree if any (what's on disk).
2. **Build the ideal tree:** for each dependency, if the lockfile records a version that **still satisfies** the range in `package.json`, npm keeps it. If there's none, or it no longer satisfies the range, npm resolves the range as in section 3. npm also decides the **location** of every package in the folder tree (hoisting, section 6) and checks peer dependencies (section 8).
3. **Diff** the ideal tree against the actual tree on disk to work out what to add, remove or replace. That's why a second `npm install` is usually very fast: there's almost nothing to do.
4. **Fetch tarballs:** for each package to add, npm checks its **local cache** (`~/.npm/_cacache`, content-addressed) first and only downloads from the registry on a miss.
5. **Verify integrity:** hash the tarball and compare with the `integrity` field (`sha512-...`). One wrong byte and npm fails with `EINTEGRITY`. This blocks tarballs tampered with in transit or on a mirror.
6. **Extract** into the right location in `node_modules`.
7. **Run lifecycle scripts** for packages that declare them (`preinstall`, `install`, `postinstall`), e.g. to compile a native addon or download an OS-specific binary. This is also the biggest security risk (section 9).
8. **Link bins** into `node_modules/.bin`.
9. **Write the lockfile** to reflect the tree just installed.

The diagram below summarizes the flow, and where it branches depending on whether a lockfile exists.
:::

```mermaid
flowchart TD
    A["npm install"] --> B["Read package.json, lockfile, node_modules"]
    B --> C{"Locked version still satisfies the range?"}
    C -- "Yes" --> D["Keep locked version"]
    C -- "No or no lockfile" --> E["Fetch packument, pick highest matching version"]
    D --> F["Build ideal tree: placement, hoisting, peer checks"]
    E --> F
    F --> G["Diff ideal tree vs node_modules on disk"]
    G --> H["Fetch tarballs: local cache first, then registry"]
    H --> I{"Hash matches integrity?"}
    I -- "No" --> X["EINTEGRITY error, stop"]
    I -- "Yes" --> J["Extract into node_modules"]
    J --> K["Run lifecycle scripts, link .bin"]
    K --> L["Write package-lock.json"]
```

:::vi
## 5. Lockfile bên trong và npm ci

**`package-lock.json`** (hoặc `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`) ghi lại **chính xác** phiên bản của **toàn bộ cây phụ thuộc**, kể cả package gián tiếp. Nhìn vào một đoạn lockfile của npm (các phiên bản gần đây dùng khoá `packages`):

- Mỗi khoá là **đường dẫn thư mục** nơi package nằm, ví dụ `node_modules/react` hay `node_modules/a/node_modules/lodash`. Nghĩa là lockfile ghi cả **phiên bản** lẫn **vị trí** trong cây, đủ để dựng lại `node_modules` giống hệt mà không cần giải range lại.
- `version`: phiên bản đã chọn.
- `resolved`: URL tarball đã tải.
- `integrity`: hash nội dung, dùng ở bước kiểm tra toàn vẹn.
- `dependencies`, `peerDependencies`: range mà package đó yêu cầu, để npm biết khi nào lựa chọn hiện tại không còn hợp lệ.
- Các cờ như `dev: true` đánh dấu package chỉ thuộc nhánh devDependencies (để `--omit=dev` biết bỏ gì).

`package.json` nói "tôi chấp nhận khoảng nào", còn lockfile nói "đây chính xác là những gì đã cài, và ở đâu".
:::
:::en
## 5. Inside the lockfile, and npm ci

**`package-lock.json`** (or `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`) records the **exact** version of the **entire dependency tree**, including transitive packages. Looking at a snippet of an npm lockfile (recent versions use a `packages` key):

- Each key is the **folder path** where the package lives, e.g. `node_modules/react` or `node_modules/a/node_modules/lodash`. So the lockfile records both the **version** and the **location** in the tree, enough to rebuild an identical `node_modules` without resolving any range again.
- `version`: the chosen version.
- `resolved`: the tarball URL it was downloaded from.
- `integrity`: the content hash used in the verification step.
- `dependencies`, `peerDependencies`: the ranges that package requires, so npm knows when the current choice is no longer valid.
- Flags like `dev: true` mark packages that are only reachable from devDependencies (so `--omit=dev` knows what to skip).

`package.json` says "which ranges I accept"; the lockfile says "this is exactly what was installed, and where".
:::

```json
{
  "name": "shop-web",
  "lockfileVersion": 3,
  "packages": {
    "": {
      "name": "shop-web",
      "dependencies": { "react": "^19.0.0" },
      "devDependencies": { "vitest": "^2.1.0" }
    },
    "node_modules/react": {
      "version": "19.0.0",
      "resolved": "https://registry.npmjs.org/react/-/react-19.0.0.tgz",
      "integrity": "sha512-...",
      "engines": { "node": ">=0.10.0" }
    },
    "node_modules/vitest": {
      "version": "2.1.8",
      "resolved": "https://registry.npmjs.org/vitest/-/vitest-2.1.8.tgz",
      "integrity": "sha512-...",
      "dev": true
    }
  }
}
```

:::vi
### npm install và npm ci khác nhau thế nào

Hai lệnh dùng chung cỗ máy ở mục 4, nhưng khác ở chỗ ai là "nguồn sự thật":

**`npm install`** coi `package.json` là nguồn sự thật, lockfile chỉ là gợi ý:
1. Đọc cả ba nguồn, giữ phiên bản đã khoá nếu còn thỏa mãn range.
2. Package mới thêm hoặc range đã đổi thì giải lại và **cập nhật lockfile**.
3. Chỉ thay đổi phần `node_modules` cần thay đổi.

**`npm ci`** coi lockfile là nguồn sự thật tuyệt đối:
1. Nếu không có lockfile, báo lỗi và dừng.
2. Nếu lockfile **không khớp** `package.json` (ví dụ ai đó thêm dependency vào `package.json` mà quên commit lockfile), báo lỗi và dừng. Không âm thầm sửa.
3. **Xoá toàn bộ `node_modules`** nếu có, để không bị ảnh hưởng bởi trạng thái cũ.
4. Cài đúng từng package theo lockfile, không giải range nào cả.
5. **Không bao giờ ghi** vào lockfile hay `package.json`.

Vì vậy `npm install` dành cho lúc phát triển, còn `npm ci` dành cho CI và build production: kết quả tái lập được, và lỗi "quên commit lockfile" lộ ra ngay thay vì âm thầm cài một cây khác.

### Quy tắc với lockfile

- **Luôn commit lockfile** vào Git với ứng dụng. Nhờ đó mọi máy và CI cài ra cùng một cây phụ thuộc.
- **Không commit `node_modules`**; thêm vào `.gitignore`. Thư mục này dựng lại được từ lockfile, lại chứa binary phụ thuộc hệ điều hành.
- **Mỗi dự án chỉ dùng một package manager.** Có cả `package-lock.json` lẫn `yarn.lock` nghĩa là hai công cụ có thể dựng ra hai cây khác nhau.
- **Khi lockfile bị conflict lúc merge**, đừng sửa tay. Hãy giải quyết `package.json` cho đúng, rồi chạy lại `npm install`: npm sẽ dựng lại cây từ phần lockfile còn hợp lệ và ghi lại lockfile nhất quán.
- **Review diff của lockfile** trong PR nâng cấp. Một dòng đổi ở `package.json` có thể kéo theo hàng chục package gián tiếp đổi theo.

Các lệnh hay dùng khác: `npm install <pkg>` / `npm i -D <pkg>`, `npm uninstall`, `npm update` (nâng các package lên bản cao nhất **trong phạm vi range** và cập nhật lockfile), `npm outdated` (xem bản mới hơn, kể cả ngoài range), `npm ls <pkg>` (vì sao package này có mặt), `npx <cmd>` (chạy công cụ mà không cần cài global).
:::
:::en
### How npm install and npm ci differ

Both commands use the machinery from section 4, but they differ in what counts as the source of truth:

**`npm install`** treats `package.json` as the source of truth and the lockfile as a hint:
1. Reads all three inputs and keeps locked versions that still satisfy their ranges.
2. Re-resolves newly added packages or changed ranges and **updates the lockfile**.
3. Only changes the parts of `node_modules` that need changing.

**`npm ci`** treats the lockfile as the absolute source of truth:
1. If there's no lockfile, it fails.
2. If the lockfile **doesn't match** `package.json` (e.g. someone added a dependency to `package.json` but forgot to commit the lockfile), it fails. It never silently fixes things.
3. **Deletes all of `node_modules`** if present, so stale state can't leak in.
4. Installs exactly what the lockfile lists, resolving no ranges at all.
5. **Never writes** to the lockfile or `package.json`.

So `npm install` is for development and `npm ci` is for CI and production builds: results are reproducible, and a forgotten lockfile fails loudly instead of silently installing a different tree.

### Lockfile rules

- **Always commit the lockfile** for applications. Then every machine and CI installs the same tree.
- **Never commit `node_modules`**; add it to `.gitignore`. It can be rebuilt from the lockfile and contains OS-specific binaries.
- **One package manager per project.** Having both `package-lock.json` and `yarn.lock` means two tools may build two different trees.
- **When the lockfile conflicts during a merge**, don't edit it by hand. Resolve `package.json` correctly and re-run `npm install`: npm rebuilds the tree from the still-valid parts of the lockfile and writes a consistent one.
- **Review the lockfile diff** in upgrade PRs. One line changed in `package.json` can drag dozens of transitive packages along.

Other common commands: `npm install <pkg>` / `npm i -D <pkg>`, `npm uninstall`, `npm update` (upgrade packages to the highest version **within their ranges** and update the lockfile), `npm outdated` (see newer versions, including outside the range), `npm ls <pkg>` (why is this package here), `npx <cmd>` (run a tool without a global install).
:::

```bash
npm install zod            # add to dependencies (saved as ^x.y.z)
npm install -D vitest      # add to devDependencies
npm install react@18       # install the highest 18.x
npm ci                     # clean, exact install from the lockfile (CI)
npm ci --omit=dev          # production install for a Node server, no devDependencies
npm outdated               # list packages with newer versions
npm ls react               # show which packages pull in react, and which versions
npm audit                  # report known vulnerabilities
npx vite --version         # run a package binary without installing globally
```

:::vi
## 6. Node.js tìm package thế nào, và vì sao có hoisting

Để hiểu cấu trúc `node_modules`, phải bắt đầu từ phía **người đọc** nó: thuật toán tìm module của Node.js. Bundler như Vite hay webpack cũng mô phỏng thuật toán này.

Khi file `/app/node_modules/a/index.js` gọi `require('lodash')` (hoặc `import 'lodash'`), Node làm như sau:

1. `lodash` không bắt đầu bằng `./`, `../` hay `/`, và không phải module có sẵn như `fs`, nên nó là một **bare specifier**: phải tìm trong `node_modules`.
2. Bắt đầu từ thư mục chứa file đang gọi, thử `/app/node_modules/a/node_modules/lodash`.
3. Không có thì **đi lên một cấp** thư mục cha có `node_modules`: thử `/app/node_modules/lodash`.
4. Tiếp tục đi lên: `/node_modules/lodash`. Đến gốc ổ đĩa mà vẫn không thấy thì ném lỗi `Cannot find module`.
5. Tìm thấy thư mục package rồi thì đọc `package.json` của nó: dùng trường `exports` nếu có, không thì `main`, không nữa thì `index.js`.

Quy tắc "đi lên cho tới khi gặp" là chìa khoá. Nó cho phép **chia sẻ**: một package đặt ở `/app/node_modules/lodash` thì mọi package bên dưới đều tìm thấy nó. Nó cũng cho phép **cô lập**: một package có bản riêng trong `node_modules` của chính nó thì bản đó được ưu tiên vì gần hơn.
:::
:::en
## 6. How Node.js finds packages, and why hoisting exists

To understand the shape of `node_modules`, start from the **reader's** side: Node.js's module resolution algorithm. Bundlers like Vite and webpack emulate it too.

When the file `/app/node_modules/a/index.js` calls `require('lodash')` (or `import 'lodash'`), Node does this:

1. `lodash` doesn't start with `./`, `../` or `/`, and isn't a built-in like `fs`, so it's a **bare specifier**: it must be looked up in `node_modules`.
2. Starting from the calling file's folder, try `/app/node_modules/a/node_modules/lodash`.
3. If it isn't there, **walk up** to the parent folder that has a `node_modules`: try `/app/node_modules/lodash`.
4. Keep walking up: `/node_modules/lodash`. If the filesystem root is reached without a match, throw `Cannot find module`.
5. Once the package folder is found, read its `package.json`: use the `exports` field if present, otherwise `main`, otherwise `index.js`.

The "walk up until found" rule is the key. It enables **sharing**: a package placed at `/app/node_modules/lodash` is visible to everything below it. It also enables **isolation**: a package with its own copy in its own `node_modules` gets that copy first, because it's closer.
:::

```mermaid
flowchart TD
    S["/app/node_modules/a/index.js calls require lodash"] --> A{"/app/node_modules/a/node_modules/lodash exists?"}
    A -- "Yes" --> F["Use it, read exports or main"]
    A -- "No" --> B{"/app/node_modules/lodash exists?"}
    B -- "Yes" --> F
    B -- "No" --> C{"/node_modules/lodash exists?"}
    C -- "Yes" --> F
    C -- "No" --> E["Error: Cannot find module"]
```

:::vi
### Hoisting từng bước

npm (từ npm 3 trở đi) tận dụng quy tắc trên để giảm trùng lặp: nó cố đặt mỗi package ở **vị trí cao nhất có thể** (gốc `node_modules`), và chỉ lồng vào trong khi bị xung đột phiên bản. Việc "đưa lên" này gọi là **hoisting**.

Ví dụ dự án khai báo hai dependency: `a` cần `lodash@^4`, còn `b` cần `lodash@^3`. Theo dõi quyết định đặt chỗ của npm:

| Bước | Package xét | Quyết định | Cây sau bước |
|---|---|---|---|
| 1 | `a@1.0.0` | Dependency trực tiếp, đặt ở gốc | `node_modules/a` |
| 2 | `lodash@4.17.21` (của `a`) | Gốc chưa có `lodash`, hoist lên gốc | thêm `node_modules/lodash` (4.x) |
| 3 | `b@1.0.0` | Dependency trực tiếp, đặt ở gốc | thêm `node_modules/b` |
| 4 | `lodash@3.10.1` (của `b`) | Gốc đã có `lodash` 4.x, không khớp `^3`. Không thể hoist, lồng vào trong `b` | thêm `node_modules/b/node_modules/lodash` (3.x) |

Khi chạy, `a` gọi `require('lodash')`: không có `node_modules` riêng, đi lên gốc, gặp bản 4. `b` gọi `require('lodash')`: gặp ngay bản 3 trong `node_modules` của chính nó. Cả hai đều đúng. Nếu sau này thêm `c` cũng cần `lodash@^4`, npm thấy bản ở gốc đã thỏa mãn nên dùng chung luôn (lệnh `npm ls` sẽ ghi `deduped`).

Lưu ý thứ tự xét có thể làm bản nào được ở gốc khác đi, nên hai cách cài khác nhau có thể cho ra hai hình dạng cây khác nhau. Lockfile ghi cả vị trí, nên với lockfile thì hình dạng cây cũng được cố định.
:::
:::en
### Hoisting step by step

npm (since npm 3) exploits that rule to reduce duplication: it tries to place each package at the **highest possible location** (the root `node_modules`) and only nests it when there's a version conflict. This "lifting" is called **hoisting**.

Say a project declares two dependencies: `a` needs `lodash@^4`, while `b` needs `lodash@^3`. Follow npm's placement decisions:

| Step | Package | Decision | Tree after the step |
|---|---|---|---|
| 1 | `a@1.0.0` | Direct dependency, place at root | `node_modules/a` |
| 2 | `lodash@4.17.21` (for `a`) | Root has no `lodash` yet, hoist to root | add `node_modules/lodash` (4.x) |
| 3 | `b@1.0.0` | Direct dependency, place at root | add `node_modules/b` |
| 4 | `lodash@3.10.1` (for `b`) | Root already has `lodash` 4.x, which doesn't satisfy `^3`. Can't hoist, nest inside `b` | add `node_modules/b/node_modules/lodash` (3.x) |

At run time, `a` calls `require('lodash')`: it has no `node_modules` of its own, walks up to the root and finds version 4. `b` calls `require('lodash')`: it finds version 3 in its own `node_modules` immediately. Both are correct. If you later add `c` which also needs `lodash@^4`, npm sees the root copy already satisfies it and shares it (`npm ls` shows `deduped`).

Note that the order in which packages are considered can change which version ends up at the root, so two different install histories may produce two differently shaped trees. The lockfile records locations, so with a lockfile the tree shape is pinned too.
:::

```mermaid
flowchart TD
    ROOT["node_modules (root)"] --> A["a 1.0.0"]
    ROOT --> B["b 1.0.0"]
    ROOT --> L4["lodash 4.17.21 (hoisted)"]
    B --> BNM["b/node_modules"]
    BNM --> L3["lodash 3.10.1 (nested, conflict)"]
    APP["your src code"] -. "can import, but undeclared" .-> L4
```

:::vi
### Tác dụng phụ: phantom dependency và package trùng lặp

Sơ đồ trên có một mũi tên đứt nét đáng chú ý. Vì `lodash` 4 nằm ở gốc, **code của bạn** cũng `import 'lodash'` được, dù `package.json` của bạn không hề khai báo nó. Đó là **phantom dependency**. Nó chạy được hôm nay chỉ vì tình cờ. Ngày `a` nâng cấp và thôi dùng lodash, hoặc đổi sang lodash 5, build của bạn hỏng mà diff không có gì liên quan.

Tác dụng phụ thứ hai là **trùng lặp**. Khi xung đột không thể giải quyết, cùng một package có hai bản trong cây. Với lodash điều đó chỉ tốn dung lượng. Nhưng với package giữ **trạng thái ở cấp module**, hai bản nghĩa là hai trạng thái tách biệt. Ví dụ kinh điển là hai bản React: hook của React dựa vào một biến nội bộ trong module `react` để biết component nào đang render. Nếu `react-dom` dùng bản React này còn component của bạn import bản kia, hook không thấy dispatcher và bạn nhận lỗi "Invalid hook call". Dùng `npm ls react` để phát hiện. Đây chính là lý do `peerDependencies` tồn tại.
:::
:::en
### Side effects: phantom dependencies and duplicates

The diagram above has one notable dashed arrow. Because `lodash` 4 sits at the root, **your own code** can `import 'lodash'` too, even though your `package.json` never declares it. That's a **phantom dependency**. It works today by accident. The day `a` upgrades and drops lodash, or moves to lodash 5, your build breaks with a diff that seems unrelated.

The second side effect is **duplication**. When a conflict can't be resolved, the same package appears twice in the tree. For lodash that only costs disk space. But for a package that keeps **module-level state**, two copies mean two separate states. The classic example is two copies of React: React's hooks rely on an internal variable in the `react` module to know which component is rendering. If `react-dom` uses one copy and your component imports the other, the hook finds no dispatcher and you get "Invalid hook call". Use `npm ls react` to detect it. This is exactly why `peerDependencies` exist.
:::

:::vi
## 7. pnpm: cấu trúc khác để giải cùng bài toán

**pnpm** giải quyết cả dung lượng lẫn phantom dependency bằng một cách bố trí khác hẳn. Cơ chế gồm ba lớp:

1. **Kho chung (content-addressable store):** mỗi file của mỗi phiên bản package được lưu **một lần duy nhất** trên máy, đánh địa chỉ theo hash nội dung. Mười dự án cùng dùng `react@19.0.0` vẫn chỉ tốn chỗ cho một bản.
2. **Thư mục ảo `node_modules/.pnpm`:** với mỗi package, pnpm tạo thư mục dạng `.pnpm/<tên>@<phiên bản>/node_modules/<tên>`, trong đó các file là **hard link** trỏ về kho chung (không tốn thêm dung lượng). Ngay bên cạnh, trong cùng `.pnpm/<tên>@<phiên bản>/node_modules/`, là **symlink** tới đúng các dependency mà package đó khai báo.
3. **`node_modules` ở gốc chỉ chứa symlink tới dependency trực tiếp** của bạn.

Kết hợp với thuật toán "đi lên" của Node: khi code của bạn import `a`, Node theo symlink vào `.pnpm/a@1.0.0/node_modules/a`. Khi `a` import `lodash`, Node đi lên một cấp và gặp symlink `lodash` nằm cạnh nó, trỏ tới đúng bản `a` cần. Còn code của bạn import `lodash` thì Node tìm trong `node_modules` gốc, không thấy vì bạn không khai báo, và báo lỗi ngay. **Phantom dependency bị chặn từ cấu trúc**, không cần quy ước.

Kết quả: tiết kiệm ổ đĩa, cài nhanh vì phần lớn chỉ là tạo link, và cây phụ thuộc chặt chẽ. Đổi lại, một số công cụ cũ ngầm giả định cấu trúc phẳng của npm có thể gặp lỗi; pnpm có tùy chọn cấu hình để nới lỏng khi cần. pnpm cũng rất phổ biến cho monorepo nhờ hỗ trợ **workspace** tốt (npm và Yarn cũng có workspace; xem [monorepo](#/fullstack/middle/monorepo)).
:::
:::en
## 7. pnpm: a different layout for the same problem

**pnpm** solves both disk usage and phantom dependencies with a completely different layout. It has three layers:

1. **A content-addressable store:** every file of every package version is stored **exactly once** on the machine, addressed by its content hash. Ten projects using `react@19.0.0` cost the space of one copy.
2. **A virtual store at `node_modules/.pnpm`:** for each package pnpm creates `.pnpm/<name>@<version>/node_modules/<name>`, whose files are **hard links** into the store (no extra disk space). Right next to it, in the same `.pnpm/<name>@<version>/node_modules/` folder, are **symlinks** to exactly the dependencies that package declares.
3. **The root `node_modules` only contains symlinks to your direct dependencies.**

Combine that with Node's "walk up" algorithm: when your code imports `a`, Node follows the symlink into `.pnpm/a@1.0.0/node_modules/a`. When `a` imports `lodash`, Node walks up one level and finds the `lodash` symlink sitting next to it, pointing at exactly the version `a` needs. When your code imports `lodash`, Node looks in the root `node_modules`, finds nothing because you didn't declare it, and fails immediately. **Phantom dependencies are blocked by structure**, not by convention.

The result: less disk usage, fast installs since most work is creating links, and a strict tree. The trade-off: some older tools that implicitly assume npm's flat layout can break; pnpm has configuration options to loosen strictness when needed. pnpm is also popular for monorepos thanks to good **workspace** support (npm and Yarn have workspaces too; see [monorepos](#/fullstack/middle/monorepo)).
:::

```mermaid
flowchart LR
    SRC["your code"] --> RA["node_modules/a (symlink)"]
    RA --> VA["node_modules/.pnpm/a@1.0.0/node_modules/a"]
    VA -- "require lodash, walk up" --> VL["node_modules/.pnpm/a@1.0.0/node_modules/lodash (symlink)"]
    VL --> PL["node_modules/.pnpm/lodash@4.17.21/node_modules/lodash"]
    VA -. "hard links" .-> STORE[("Global content-addressable store")]
    PL -. "hard links" .-> STORE
    SRC -. "import lodash fails: not declared" .-> X["Cannot find module"]
```

:::vi
## 8. peerDependencies: tránh hai bản của cùng một package

Quay lại vấn đề hai bản React. Giả sử bạn viết thư viện `ui-kit` dùng hook của React. Nếu `ui-kit` khai báo `react` trong `dependencies`, thì khi phiên bản React của app không khớp range của `ui-kit`, npm sẽ cài một bản React **riêng** cho `ui-kit` (lồng bên trong nó, như lodash 3 ở mục 6). Ứng dụng có hai bản React, và hook vỡ.

`peerDependencies` đảo ngược trách nhiệm: `ui-kit` nói "tôi không tự mang React theo, tôi dùng bản React của dự án chủ, và bản đó phải thỏa mãn range này". Cơ chế khi cài:

1. npm thấy `ui-kit` có peer `react@^18 || ^19`.
2. Nó kiểm tra bản `react` sẽ được đặt ở cấp mà `ui-kit` nhìn thấy (thường là gốc).
3. Nếu thỏa mãn: không cài thêm gì, `ui-kit` dùng chung bản React của app. Chỉ có một bản.
4. Nếu dự án chưa có React: từ npm 7, npm **tự cài** peer dependency (npm 3 tới 6 chỉ in cảnh báo).
5. Nếu có nhưng không thỏa mãn (ví dụ app dùng React 17): npm dừng với lỗi **`ERESOLVE`** thay vì âm thầm tạo ra một cây hỏng.

Gặp `ERESOLVE`, nhiều người thêm `--legacy-peer-deps` (bỏ qua hoàn toàn peer dependency, như hành vi npm 6) hoặc `--force`. Chúng làm lỗi biến mất nhưng không làm xung đột biến mất: bạn đang chạy thư viện với một phiên bản nó không hỗ trợ. Cách đúng là đọc thông báo lỗi để biết package nào đòi gì, rồi nâng hoặc hạ phiên bản cho khớp, hoặc xác nhận với maintainer rằng phiên bản đó thực ra vẫn chạy được trước khi ép.
:::
:::en
## 8. peerDependencies: avoiding two copies of one package

Back to the two-Reacts problem. Say you write a library `ui-kit` that uses React hooks. If `ui-kit` lists `react` in `dependencies`, then whenever the app's React version doesn't satisfy `ui-kit`'s range, npm installs a **separate** React for `ui-kit` (nested inside it, like lodash 3 in section 6). The app has two Reacts and hooks break.

`peerDependencies` flip the responsibility: `ui-kit` says "I don't bring my own React; I use the host project's React, and it must satisfy this range". At install time:

1. npm sees `ui-kit` has a peer `react@^18 || ^19`.
2. It checks the `react` that will sit at a level visible to `ui-kit` (usually the root).
3. If it satisfies the range: nothing extra is installed, `ui-kit` shares the app's React. One copy.
4. If the project has no React yet: since npm 7, npm **installs peer dependencies automatically** (npm 3 to 6 only printed a warning).
5. If there is one but it doesn't satisfy the range (e.g. the app uses React 17): npm stops with an **`ERESOLVE`** error instead of silently building a broken tree.

Faced with `ERESOLVE`, many people add `--legacy-peer-deps` (ignore peer dependencies entirely, like npm 6) or `--force`. They make the error disappear, not the conflict: you're now running the library on a version it doesn't support. The right move is to read the error to see which package demands what, then upgrade or downgrade to match, or confirm with the maintainer that the version actually works before forcing it.
:::

:::vi
## 9. Bảo mật và chọn package

Mỗi package là **code của người khác chạy trên máy bạn, trên CI, và trên máy người dùng**. Đặt các rủi ro vào đúng bước trong chuỗi cài đặt ở mục 4 sẽ thấy rõ chúng tấn công vào đâu:

- **Package bị chiếm quyền (bước giải range):** tài khoản maintainer bị lộ, kẻ xấu publish bản mới chứa mã độc. Range `^` sẽ chọn bản đó ở lần giải range tiếp theo nếu không có lockfile. Lockfile cùng `npm ci` chặn được việc tự động nhận bản mới, nhưng không cứu được nếu chính bạn chạy `npm update` đúng lúc đó.
- **Typosquatting (bước bạn gõ lệnh):** package tên gần giống package nổi tiếng, chỉ khác một ký tự.
- **Install script (bước 7):** package có thể chạy `postinstall` ngay khi cài, với quyền của người dùng hiện tại: đọc biến môi trường, file cấu hình, token. Đây là lý do mã độc trong npm thường nằm ở script cài đặt. Có thể tắt bằng `--ignore-scripts` (hoặc cấu hình `ignore-scripts=true` trong `.npmrc`), đổi lại phải tự chạy script cho những package thực sự cần (ví dụ package build native addon).
- **Package bị gỡ hoặc bỏ rơi**, không còn ai vá lỗi.

**`npm audit` hoạt động thế nào:** npm gửi danh sách tên và phiên bản package trong cây (lấy từ lockfile) tới registry, registry đối chiếu với cơ sở dữ liệu lỗ hổng đã công bố và trả về các package bị ảnh hưởng cùng đường đi từ dependency trực tiếp của bạn tới nó. `npm audit fix` cố nâng lên bản đã vá **trong phạm vi range**; `--force` cho phép vượt range, nghĩa là có thể nâng major và làm hỏng code. Đọc kết quả có phán đoán: lỗ hổng trong một công cụ build chỉ chạy lúc phát triển thường ít nghiêm trọng hơn lỗ hổng trong code chạy trên server.

**Ghi đè phiên bản gián tiếp:** khi một package sâu trong cây có lỗi bảo mật mà package cha chưa cập nhật, dùng `overrides` (npm), `pnpm.overrides` (pnpm) hoặc `resolutions` (Yarn) để ép phiên bản. Khi dựng cây lý tưởng, npm thay range gốc của package đó bằng giá trị bạn chỉ định. Đây là biện pháp tạm thời: ghi chú lý do và gỡ khi package cha đã cập nhật.

Thói quen tốt:

- Commit lockfile, dùng `npm ci` trong CI.
- Bật công cụ tự động như Dependabot hoặc Renovate để nhận PR cập nhật nhỏ, đều đặn, có CI chạy kèm.
- **Trước khi thêm package**, tự hỏi: có thực sự cần không, hay vài dòng code là đủ? Package có được duy trì không (lần cập nhật gần nhất, issue), kéo theo bao nhiêu dependency gián tiếp, ảnh hưởng tới bundle bao nhiêu?
- Cập nhật thường xuyên từng ít một thay vì để tồn đọng rồi nâng một lúc nhiều major version.
- Không bao giờ để token npm hay secret trong repo.
:::
:::en
## 9. Security and choosing packages

Every package is **someone else's code running on your machine, on CI, and on your users' machines**. Mapping the risks onto the install pipeline from section 4 shows exactly where they strike:

- **Hijacked packages (the range resolution step):** a maintainer account is compromised and an attacker publishes a malicious version. A `^` range picks it up at the next resolution if there's no lockfile. A lockfile plus `npm ci` prevents automatically receiving new versions, but won't save you if you run `npm update` at the wrong moment.
- **Typosquatting (the step where you type the command):** packages named one character away from popular ones.
- **Install scripts (step 7):** a package can run `postinstall` at install time with the current user's permissions: reading environment variables, config files, tokens. That's why npm malware usually lives in install scripts. You can disable them with `--ignore-scripts` (or `ignore-scripts=true` in `.npmrc`), at the cost of running scripts yourself for packages that genuinely need them (e.g. ones building native addons).
- **Removed or abandoned packages** that nobody patches anymore.

**How `npm audit` works:** npm sends the names and versions of packages in your tree (from the lockfile) to the registry, which matches them against a database of published vulnerabilities and returns the affected packages plus the path from your direct dependency to each. `npm audit fix` tries to upgrade to patched versions **within your ranges**; `--force` lets it go outside them, which may mean a major bump that breaks your code. Read the results with judgment: a vulnerability in a build tool that only runs during development is usually less severe than one in code running on your server.

**Overriding transitive versions:** when a package deep in the tree has a security flaw and its parent hasn't updated, use `overrides` (npm), `pnpm.overrides` (pnpm) or `resolutions` (Yarn) to force a version. While building the ideal tree, npm replaces that package's original range with the value you specify. It's a temporary measure: note the reason and remove it once the parent updates.

Good habits:

- Commit the lockfile and use `npm ci` in CI.
- Enable automation like Dependabot or Renovate for small, regular update PRs with CI running on them.
- **Before adding a package**, ask: is it really needed, or would a few lines of code do? Is it maintained (last release, issues), how many transitive dependencies does it drag in, how much does it add to the bundle?
- Update often and in small steps rather than letting updates pile up and jumping several majors at once.
- Never keep npm tokens or secrets in the repo.
:::

```json
{
  "overrides": {
    "vulnerable-lib": "2.4.1",
    "some-parent": {
      "nested-dep": "^1.8.0"
    }
  }
}
```

:::vi
## 10. Lỗi hay gặp

- **Không commit lockfile**, hoặc thêm lockfile vào `.gitignore`. Mỗi lần cài mới là một lần giải range lại.
- **Dùng `npm install` trong CI**, khiến build không tái lập được và che giấu lockfile lệch.
- **Trộn nhiều package manager** trong một dự án.
- **Cài package global** cho công cụ của dự án (`npm i -g typescript`) thay vì cài vào devDependencies và chạy qua scripts hoặc `npx`; mỗi máy một phiên bản.
- **Dùng `--force` hoặc `--legacy-peer-deps`** để bỏ qua `ERESOLVE` mà không hiểu xung đột là gì.
- **Xoá lockfile để "sửa" lỗi cài đặt**: toàn bộ cây được giải lại từ đầu, vô tình nâng hàng trăm package cùng lúc.
- **Import package không khai báo** (phantom dependency): chạy được nhờ hoisting, hỏng khi cây thay đổi.
- **Thư viện khai báo `react` trong `dependencies`** thay vì `peerDependencies`, dẫn tới hai bản React.
- **Nâng major version mà không đọc changelog / migration guide.**
:::
:::en
## 10. Common mistakes

- **Not committing the lockfile**, or adding it to `.gitignore`. Every fresh install resolves ranges again.
- **Using `npm install` in CI**, making builds non-reproducible and hiding an out-of-sync lockfile.
- **Mixing package managers** in one project.
- **Installing project tools globally** (`npm i -g typescript`) instead of as devDependencies run via scripts or `npx`; every machine ends up with a different version.
- **Using `--force` or `--legacy-peer-deps`** to silence `ERESOLVE` without understanding the conflict.
- **Deleting the lockfile to "fix" install errors**: the whole tree gets resolved from scratch, unintentionally upgrading hundreds of packages at once.
- **Importing undeclared packages** (phantom dependencies): they work thanks to hoisting and break when the tree changes.
- **A library listing `react` in `dependencies`** instead of `peerDependencies`, leading to two Reacts.
- **Bumping a major version without reading the changelog / migration guide.**
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. ^ và ~ trong package.json khác nhau thế nào? / What's the difference between ^ and ~ in package.json?</summary>

:::vi
Phiên bản theo semver là MAJOR.MINOR.PATCH. `^1.2.3` cho phép mọi bản từ 1.2.3 tới dưới 2.0.0, tức nhận cả MINOR và PATCH mới. `~1.2.3` chỉ cho phép từ 1.2.3 tới dưới 1.3.0, tức chỉ nhận PATCH. Với phiên bản 0.x thì `^` chặt hơn: quy tắc là "cho phép đổi phần bên phải số khác 0 đầu tiên", nên `^0.2.3` chỉ nhận tới dưới 0.3.0. Bản pre-release mặc định không được chọn. Dù range thế nào, phiên bản thực tế được cài vẫn do lockfile quyết định nếu có.
:::
:::en
Semver versions are MAJOR.MINOR.PATCH. `^1.2.3` allows anything from 1.2.3 up to but not including 2.0.0, so new MINORs and PATCHes. `~1.2.3` allows from 1.2.3 up to but not including 1.3.0, so only PATCHes. For 0.x versions `^` is stricter: the rule is "allow changes to the right of the first non-zero number", so `^0.2.3` only goes up to below 0.3.0. Pre-releases aren't picked by default. Whatever the range, if there's a lockfile it decides the version actually installed.
:::

</details>

<details>
<summary>Q2. Vì sao phải commit package-lock.json? Nó chứa gì? / Why commit package-lock.json, and what's in it?</summary>

:::vi
Vì `package.json` chỉ khai báo khoảng phiên bản, và cùng một range giải vào hai thời điểm khác nhau có thể cho hai phiên bản khác nhau. Lockfile ghi chính xác phiên bản, vị trí trong cây `node_modules`, URL tarball và hash `integrity` của toàn bộ cây phụ thuộc, kể cả gián tiếp. Commit nó giúp mọi lập trình viên và CI dựng ra đúng cùng một cây, tránh lỗi "máy tôi chạy được", tránh build hỏng vì một package gián tiếp vừa ra bản mới, và giảm rủi ro tự động nhận một bản bị chèn mã độc. Hash còn đảm bảo nội dung tải về đúng là nội dung đã cài lần trước. Khi cần nâng cấp, ta chủ động cập nhật và review diff của lockfile.
:::
:::en
Because `package.json` only declares ranges, and the same range resolved at two different times can yield two different versions. The lockfile records the exact version, location in the `node_modules` tree, tarball URL and `integrity` hash for the whole dependency tree, transitive packages included. Committing it means every developer and CI builds the identical tree, avoiding "works on my machine", builds breaking because a transitive dependency just released, and the risk of automatically picking up a compromised version. The hash also guarantees the downloaded content is the same content installed last time. When upgrading, we do it deliberately and review the lockfile diff.
:::

</details>

<details>
<summary>Q3. npm install và npm ci khác nhau thế nào? / npm install vs npm ci?</summary>

:::vi
`npm install` coi `package.json` là nguồn sự thật: nó giữ phiên bản đã khoá nếu còn thỏa mãn range, giải lại phần mới hoặc phần đã đổi, chỉ sửa phần `node_modules` cần sửa và cập nhật lockfile. Phù hợp lúc phát triển. `npm ci` coi lockfile là nguồn sự thật tuyệt đối: báo lỗi nếu không có lockfile hoặc lockfile lệch `package.json`, xoá `node_modules`, cài đúng theo lockfile mà không giải range nào, và không bao giờ ghi lockfile. Em dùng `npm ci` trong CI và khi build production để kết quả tái lập được và lộ ra ngay nếu ai đó quên commit lockfile.
:::
:::en
`npm install` treats `package.json` as the source of truth: it keeps locked versions that still satisfy their ranges, re-resolves new or changed ones, touches only the parts of `node_modules` that need changing, and updates the lockfile. It's for development. `npm ci` treats the lockfile as the absolute source of truth: it fails if there's no lockfile or it's out of sync with `package.json`, deletes `node_modules`, installs exactly what the lockfile says without resolving any range, and never writes the lockfile. I use `npm ci` in CI and production builds for reproducibility, and so it fails loudly if someone forgot to commit the lockfile.
:::

</details>

<details>
<summary>Q4. dependencies, devDependencies và peerDependencies khác nhau thế nào? / dependencies vs devDependencies vs peerDependencies?</summary>

:::vi
`dependencies` là package cần khi ứng dụng chạy, như React. `devDependencies` chỉ cần lúc phát triển và build, như TypeScript, Vite, ESLint; chúng không được cài khi dùng `--omit=dev` và không bao giờ được cài cho người dùng thư viện. `peerDependencies` dùng cho thư viện: thư viện cần một package nhưng dùng bản mà dự án chủ đã cài, để chỉ có một bản trong cây. Ví dụ thư viện component khai báo `react` là peer, vì hai bản React làm hook vỡ với lỗi "Invalid hook call". Từ npm 7, peer được cài tự động và xung đột báo lỗi `ERESOLVE`. Với app frontend được bundle, việc chia dependencies hay devDependencies không đổi nội dung bundle, nhưng quan trọng với app Node chạy server và với thư viện được publish.
:::
:::en
`dependencies` are needed at run time, like React. `devDependencies` are only for development and build, like TypeScript, Vite, ESLint; they're skipped with `--omit=dev` and never installed for a library's consumers. `peerDependencies` are for libraries: the library needs a package but uses the host project's copy, so there's only one copy in the tree. A component library declares `react` as a peer because two Reacts break hooks with "Invalid hook call". Since npm 7, peers are installed automatically and conflicts fail with `ERESOLVE`. For a bundled frontend app, the dependencies/devDependencies split doesn't change the bundle, but it matters for Node server apps and published libraries.
:::

</details>

<details>
<summary>Q5. Code import được lodash dù package.json không khai báo. Vì sao, và có vấn đề gì? / Your code can import lodash even though package.json doesn't declare it. Why, and what's the problem?</summary>

:::vi
Vì Node tìm bare specifier bằng cách đi ngược lên các thư mục `node_modules`, và npm hoist dependency gián tiếp lên `node_modules` gốc để dùng chung. Một package nào đó cần lodash, lodash được đặt ở gốc, nên code của mình cũng thấy nó. Đó là phantom dependency: nó chạy được do tình cờ. Khi package kia thôi dùng lodash hoặc đổi major, cây thay đổi và build của mình hỏng mà không rõ lý do. Cách sửa là khai báo tường minh lodash trong `package.json`. Dùng pnpm thì lỗi này lộ ra ngay, vì `node_modules` gốc của pnpm chỉ chứa symlink tới dependency trực tiếp. ESLint cũng có rule phát hiện import không khai báo.
:::
:::en
Because Node resolves bare specifiers by walking up through `node_modules` folders, and npm hoists transitive dependencies to the root `node_modules` to share them. Some package needs lodash, lodash gets placed at the root, so our code sees it too. That's a phantom dependency: it works by accident. When that package drops lodash or bumps its major, the tree changes and our build breaks for no obvious reason. The fix is to declare lodash explicitly in `package.json`. With pnpm this surfaces immediately, because pnpm's root `node_modules` only contains symlinks to direct dependencies. ESLint also has rules that flag undeclared imports.
:::

</details>

<details>
<summary>Q6. CI báo build lỗi sau khi một thư viện gián tiếp ra bản mới, dù dự án có lockfile. Bạn điều tra thế nào? / CI broke after a transitive library released a new version, even though there's a lockfile. How do you investigate?</summary>

:::vi
Đầu tiên em kiểm tra CI có thực sự dùng lockfile không: có chạy `npm ci` hay đang chạy `npm install`, lockfile có được commit và có khớp `package.json` không, có dùng cache `node_modules` cũ không. Nếu CI dùng `npm install` thì bất kỳ range nào không còn khớp lockfile đều bị giải lại. Sau đó so lockfile giữa lần build tốt và lần build lỗi bằng `git diff`, và dùng `npm ls <package>` để xem ai kéo package đó vào. Nếu đúng là bản mới gây lỗi, em ghim lại phiên bản cũ bằng `overrides` tạm thời, báo lỗi cho maintainer, chuyển CI sang `npm ci`, rồi lên kế hoạch cập nhật đúng cách.
:::
:::en
First I check whether CI really uses the lockfile: is it running `npm ci` or `npm install`, is the lockfile committed and in sync with `package.json`, is a stale `node_modules` cache in play. If CI uses `npm install`, any range that no longer matches the lockfile gets re-resolved. Then I diff the lockfile between the good and bad builds with `git diff`, and use `npm ls <package>` to see what pulls it in. If the new version is indeed the cause, I pin the old one temporarily with `overrides`, report it to the maintainer, switch CI to `npm ci`, and plan a proper update.
:::

</details>

:::vi
## 12. Tóm tắt

- `package.json` khai báo scripts và dependency theo range; npm giải range bằng packument của registry, chọn bản `latest` hoặc bản cao nhất thỏa mãn.
- `npm install` đi qua chuỗi: dựng cây lý tưởng, diff với đĩa, tải từ cache hoặc registry, kiểm tra `integrity`, giải nén, chạy lifecycle script, ghi lockfile.
- Lockfile ghi phiên bản, vị trí, URL và hash của toàn bộ cây; luôn commit nó và dùng `npm ci` trong CI.
- Node tìm package bằng cách đi ngược lên các `node_modules`; npm hoist package lên gốc để dùng chung, gây ra phantom dependency và đôi khi package trùng lặp.
- `peerDependencies` đảm bảo thư viện dùng chung một bản (như React) với dự án chủ; từ npm 7 xung đột báo `ERESOLVE`.
- pnpm dùng kho chung, hard link và symlink: tiết kiệm ổ đĩa và chặn phantom dependency từ cấu trúc.
- Dependency là rủi ro bảo mật, nhất là install script: audit có phán đoán, cập nhật đều đặn, cân nhắc trước khi thêm package.
:::
:::en
## 12. Summary

- `package.json` declares scripts and dependency ranges; npm resolves ranges from the registry's packument, picking `latest` or the highest satisfying version.
- `npm install` runs a pipeline: build the ideal tree, diff with disk, fetch from cache or registry, verify `integrity`, extract, run lifecycle scripts, write the lockfile.
- The lockfile records version, location, URL and hash for the whole tree; always commit it and use `npm ci` in CI.
- Node finds packages by walking up through `node_modules` folders; npm hoists packages to the root to share them, causing phantom dependencies and sometimes duplicates.
- `peerDependencies` make a library share one copy (like React) with the host project; since npm 7 conflicts fail with `ERESOLVE`.
- pnpm uses a global store, hard links and symlinks: less disk space and phantom dependencies blocked by structure.
- Dependencies are a security risk, especially install scripts: audit with judgment, update regularly, think before adding a package.
:::
