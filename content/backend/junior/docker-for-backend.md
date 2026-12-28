---
title_vi: Docker cho backend developer
title_en: Docker for backend developers
summary_vi: "Docker giải quyết câu \"máy tôi chạy được mà\". Bài này đi từ bên dưới lên: container thực chất là một tiến trình Linux được cô lập bằng namespaces và cgroups, image là các layer chồng lên nhau qua OverlayFS, build cache quyết định thế nào, chuyện gì xảy ra khi docker run và docker stop, mạng giữa các container hoạt động ra sao, rồi mới đến Dockerfile tốt cho Node.js, Docker Compose, volume và các lỗi hay gặp."
summary_en: "Docker solves \"but it works on my machine\". This article goes bottom-up: a container is really a Linux process isolated with namespaces and cgroups, an image is stacked layers via OverlayFS, how the build cache decides, what happens on docker run and docker stop, how container networking works, and only then a good Node.js Dockerfile, Docker Compose, volumes and common mistakes."
tags: docker, containers, devops, nodejs, backend, interview
---

:::vi
## 1. Vấn đề: "máy tôi chạy được mà"

Ứng dụng chạy tốt trên máy bạn nhưng lỗi trên máy đồng nghiệp hoặc trên server vì: khác phiên bản Node.js, thiếu thư viện hệ thống (ví dụ thư viện xử lý ảnh), khác biến môi trường, khác phiên bản PostgreSQL. Người mới vào team mất cả ngày để cài đặt môi trường theo một trang wiki đã lỗi thời.

**Docker** đóng gói ứng dụng **cùng toàn bộ những gì nó cần để chạy** (runtime, thư viện hệ thống, dependency, code, cấu hình mặc định) thành một **image**. Image đó chạy giống nhau trên laptop, CI và production, vì nó mang theo cả filesystem của riêng nó thay vì dựa vào những gì đã cài sẵn trên máy.

Nhưng "container" thực chất là gì? Rất nhiều người hình dung nó như một máy ảo nhỏ. Hiểu sai chỗ này dẫn tới hàng loạt lỗi khó hiểu về tín hiệu tắt, về `localhost`, về dữ liệu biến mất. Phần lớn bài này giải thích container từ bên dưới, rồi mới đến cách dùng.
:::
:::en
## 1. The problem: "but it works on my machine"

The app runs fine on your machine but fails on a colleague's or the server because of: a different Node.js version, a missing system library (say, for image processing), different environment variables, a different PostgreSQL version. A new hire spends a whole day setting up from an outdated wiki page.

**Docker** packages the application **together with everything it needs to run** (runtime, system libraries, dependencies, code, default configuration) into an **image**. That image runs the same on a laptop, in CI and in production, because it carries its own filesystem instead of relying on what's installed on the machine.

But what actually is a "container"? Many people picture a small virtual machine. Getting this wrong leads to a string of puzzling bugs around shutdown signals, `localhost` and disappearing data. Most of this article explains containers from the bottom up before getting to usage.
:::

:::vi
## 2. Container thực chất là một tiến trình được cô lập

**Máy ảo (VM)** giả lập cả một máy tính: phần cứng ảo, hệ điều hành riêng, **kernel riêng**. Nặng hàng GB, khởi động mất cả chục giây đến cả phút.

**Container** thì không giả lập gì cả. Nó là **một tiến trình bình thường trên máy host**, chạy trên **chính kernel của host**, nhưng bị kernel Linux "bịt mắt" và "giới hạn" bằng hai tính năng:

- **Namespaces** quyết định tiến trình **nhìn thấy gì**. Mỗi loại namespace cô lập một thứ:
  - **PID namespace**: tiến trình trong container thấy mình là PID 1 và chỉ thấy các tiến trình con của nó, dù trên host nó có PID 48213.
  - **Mount namespace**: nó có cây thư mục riêng, `/` của nó là filesystem của image chứ không phải `/` của host.
  - **Network namespace**: nó có card mạng, địa chỉ IP, bảng định tuyến và **`localhost` riêng**.
  - **UTS namespace** (hostname riêng), **IPC namespace**, và **user namespace** (ánh xạ user, khi được bật).
- **cgroups (control groups)** quyết định tiến trình **dùng được bao nhiêu**: giới hạn RAM, CPU, số tiến trình. Khi container dùng vượt giới hạn RAM, kernel giết tiến trình (OOM kill), container thoát với mã 137.

Hệ quả thực tế từ định nghĩa này:

1. Container khởi động nhanh (thường dưới một giây) vì chỉ là khởi động một tiến trình, không phải boot một hệ điều hành.
2. Chạy `ps aux` trên host sẽ thấy tiến trình `node` của container như mọi tiến trình khác.
3. Container dùng chung kernel, nên **cô lập yếu hơn VM**: một lỗ hổng kernel có thể cho phép thoát ra ngoài. Đây là lý do không chạy container bằng root khi không cần.
4. Image Linux cần kernel Linux. Trên macOS và Windows, Docker Desktop chạy một VM Linux nhỏ bên dưới và các container chạy trong VM đó.
5. Khi tiến trình chính (PID 1) thoát, container dừng. Container sống đúng bằng tiến trình chính của nó.
:::
:::en
## 2. A container is really an isolated process

A **virtual machine (VM)** emulates a whole computer: virtual hardware, its own operating system, **its own kernel**. Gigabytes in size, tens of seconds to a minute to boot.

A **container** emulates nothing. It's **an ordinary process on the host**, running on **the host's own kernel**, but "blindfolded" and "restricted" by two Linux kernel features:

- **Namespaces** decide what the process **can see**. Each namespace type isolates one thing:
  - **PID namespace**: the process in the container sees itself as PID 1 and only sees its own children, even though on the host it's PID 48213.
  - **Mount namespace**: it has its own directory tree; its `/` is the image's filesystem, not the host's `/`.
  - **Network namespace**: it has its own network interfaces, IP address, routing table and **its own `localhost`**.
  - **UTS namespace** (its own hostname), **IPC namespace**, and **user namespace** (user mapping, when enabled).
- **cgroups (control groups)** decide how much the process **can use**: limits on RAM, CPU and process count. If the container exceeds its RAM limit, the kernel kills the process (OOM kill) and the container exits with code 137.

Practical consequences of this definition:

1. Containers start fast (usually under a second) because starting one is starting a process, not booting an OS.
2. Running `ps aux` on the host shows the container's `node` process like any other.
3. Containers share the kernel, so **isolation is weaker than a VM**: a kernel vulnerability may allow escape. That's why you don't run containers as root unless needed.
4. A Linux image needs a Linux kernel. On macOS and Windows, Docker Desktop runs a small Linux VM underneath and the containers run inside it.
5. When the main process (PID 1) exits, the container stops. A container lives exactly as long as its main process.
:::

:::vi
## 3. Image và layer: OverlayFS và copy-on-write

**Image** là bản đóng gói **chỉ đọc**, gồm nhiều **layer** xếp chồng. Mỗi layer là một tập thay đổi trên filesystem (file được thêm, sửa, xóa) so với layer bên dưới. Ví dụ image của một API Node.js có thể gồm: layer hệ điều hành gốc của Alpine, layer cài Node.js, layer `node_modules`, layer code của bạn.

Khi chạy container, Docker không sao chép các layer. Nó dùng một **union filesystem** (trên Linux hiện nay thường là **OverlayFS**) để "chồng" chúng lại thành một cây thư mục duy nhất:

1. Các layer của image được xếp làm **lowerdir**, chỉ đọc.
2. Docker tạo thêm một **upperdir** mỏng, có thể ghi, riêng cho container này.
3. Khi tiến trình **đọc** một file, OverlayFS tìm từ trên xuống: thấy ở layer nào trước thì lấy layer đó.
4. Khi tiến trình **sửa** một file nằm ở layer dưới, OverlayFS **sao chép file đó lên upperdir** rồi mới sửa bản sao (**copy-on-write**). Layer gốc không bao giờ bị đổi.
5. Khi **xóa** một file của layer dưới, OverlayFS tạo một "whiteout" ở upperdir để che nó đi.

Vì vậy chạy 50 container từ cùng một image chỉ tốn đĩa cho một bản image cộng 50 upperdir nhỏ. Cũng vì vậy, **khi xóa container, upperdir bị xóa theo**, mọi thứ ghi vào filesystem của container (file upload, dữ liệu database) đều mất. Dữ liệu cần giữ phải nằm trong **volume**, là một thư mục nằm ngoài cơ chế layer, được mount thẳng vào container.

Một hệ quả nữa: xóa file ở layer sau **không làm image nhỏ đi**. `RUN apt-get install ... ` rồi `RUN rm -rf /var/lib/apt/lists/*` ở một lệnh khác thì file vẫn nằm trong layer trước, chỉ bị che đi. Muốn thật sự bỏ, phải làm trong cùng một `RUN`, hoặc dùng multi-stage build (mục 6).
:::
:::en
## 3. Images and layers: OverlayFS and copy-on-write

An **image** is a **read-only** package made of stacked **layers**. Each layer is a set of filesystem changes (files added, modified, deleted) relative to the layer below. A Node.js API image might be: an Alpine base OS layer, a Node.js install layer, a `node_modules` layer, and a layer with your code.

When running a container, Docker doesn't copy the layers. It uses a **union filesystem** (on Linux today usually **OverlayFS**) to "stack" them into a single directory tree:

1. The image layers become the **lowerdir**, read-only.
2. Docker adds a thin, writable **upperdir** just for this container.
3. When the process **reads** a file, OverlayFS searches top-down and uses the first layer that has it.
4. When the process **modifies** a file from a lower layer, OverlayFS **copies it up to the upperdir** and modifies the copy (**copy-on-write**). The original layer never changes.
5. When it **deletes** a lower-layer file, OverlayFS creates a "whiteout" in the upperdir to hide it.

So running 50 containers from one image costs disk for one image plus 50 small upperdirs. It's also why **removing a container deletes its upperdir**: anything written to the container's filesystem (uploads, database files) is gone. Data you need to keep must live in a **volume**, a directory outside the layer mechanism mounted straight into the container.

One more consequence: deleting a file in a later layer **doesn't shrink the image**. `RUN apt-get install ...` followed by `RUN rm -rf /var/lib/apt/lists/*` in a separate instruction leaves the files in the earlier layer, merely hidden. To really drop them, do it in the same `RUN`, or use a multi-stage build (section 6).
:::

```mermaid
flowchart TB
    subgraph C1["Container A view"]
        UA["upperdir A (writable, deleted with container)"]
    end
    subgraph C2["Container B view"]
        UB["upperdir B (writable)"]
    end
    L4["Layer 4: COPY dist (your code)"]
    L3["Layer 3: node_modules"]
    L2["Layer 2: Node.js runtime"]
    L1["Layer 1: base OS files"]
    UA --> L4
    UB --> L4
    L4 --> L3 --> L2 --> L1
    V[("Volume pgdata, outside layers")] -.-> UB
```

:::vi
## 4. Build cache: vì sao thứ tự lệnh trong Dockerfile quan trọng

Mỗi lệnh `RUN`, `COPY`, `ADD` trong Dockerfile tạo ra một layer. Khi build lại, với mỗi lệnh, Docker hỏi: "đã có layer nào được tạo từ **đúng layer cha này** và **đúng lệnh này** chưa?" Cách nó so sánh:

- Với `RUN`: so chuỗi lệnh. Lệnh giống hệt và layer cha giống hệt thì dùng lại cache. Docker **không** biết `RUN npm ci` sẽ cho kết quả khác nếu registry có bản mới; nó chỉ nhìn chuỗi lệnh.
- Với `COPY`/`ADD`: so thêm **checksum nội dung** của các file được copy. Một byte thay đổi là mất cache.
- Một khi một lệnh mất cache, **mọi lệnh phía sau đều phải chạy lại**, vì layer cha của chúng đã khác.

Theo dõi hai cách viết khi bạn chỉ sửa một dòng trong `src/user.ts`:
:::
:::en
## 4. The build cache: why instruction order matters

Each `RUN`, `COPY` and `ADD` instruction creates a layer. On rebuild, for each instruction Docker asks: "is there already a layer built from **this exact parent layer** with **this exact instruction**?" How it compares:

- For `RUN`: it compares the command string. Same command and same parent means a cache hit. Docker does **not** know that `RUN npm ci` would produce something different if the registry has new versions; it only sees the string.
- For `COPY`/`ADD`: it also compares a **content checksum** of the copied files. One changed byte is a miss.
- Once an instruction misses, **every instruction after it reruns**, because their parent layer is now different.

Follow two ways of writing it when you change a single line in `src/user.ts`:
:::

| Lệnh / Instruction | Cách A: `COPY . .` trước / A: `COPY . .` first | Cách B: manifest trước / B: manifests first |
|---|---|---|
| `FROM node:22-alpine` | ✅ cache | ✅ cache |
| A: `COPY . .` / B: `COPY package*.json ./` | ❌ miss (src đổi / src changed) | ✅ cache (manifest không đổi / unchanged) |
| `RUN npm ci` | ❌ chạy lại, có thể vài phút / reruns, maybe minutes | ✅ cache |
| B: `COPY src ./src` | — | ❌ miss (src đổi / src changed) |
| `RUN npm run build` | ❌ chạy lại / reruns | ❌ chạy lại, vài giây / reruns, seconds |

:::vi
Nguyên tắc rút ra: đặt những thứ **ít thay đổi lên trước** (cài dependency theo manifest) và những thứ **hay thay đổi xuống sau** (source code). Kèm theo đó là `.dockerignore`: mọi file trong thư mục build (gọi là **build context**) đều được gửi cho Docker engine trước khi build, và `COPY . .` sẽ tính checksum trên cả những file đó. Không có `.dockerignore`, một file log thay đổi cũng làm mất cache, `node_modules` của máy bạn bị gửi đi vô ích, và `.env` lọt vào image.
:::
:::en
The lesson: put things that **change rarely first** (installing dependencies from manifests) and things that **change often later** (source code). Pair it with `.dockerignore`: every file in the build directory (the **build context**) is sent to the Docker engine before building, and `COPY . .` checksums all of it. Without `.dockerignore`, a changing log file busts the cache, your machine's `node_modules` gets shipped for nothing, and `.env` leaks into the image.
:::

:::vi
## 5. Chuyện gì xảy ra khi `docker run` và `docker stop`

Lệnh `docker run -d -p 3000:3000 my-api:1.4.0` kích hoạt một chuỗi bước qua nhiều thành phần. Docker CLI chỉ là client; nó gửi yêu cầu tới daemon `dockerd`, daemon giao cho `containerd` quản lý vòng đời container, và `containerd` gọi `runc`, công cụ cấp thấp thực sự nói chuyện với kernel:

1. **Tìm image**: nếu chưa có `my-api:1.4.0` ở máy, kéo từ registry. Chỉ những layer chưa có mới được tải (layer được nhận diện bằng hash nội dung, nên các image dùng chung base chia sẻ layer).
2. **Chuẩn bị filesystem**: xếp các layer làm lowerdir và tạo upperdir mới (mục 3).
3. **Tạo namespaces và cgroups**: `runc` yêu cầu kernel tạo namespace mới cho PID, mount, network…, và đặt giới hạn cgroup nếu bạn truyền `--memory`, `--cpus`.
4. **Nối mạng**: tạo một cặp card mạng ảo (veth), một đầu trong network namespace của container, đầu kia gắn vào một bridge trên host; cấp IP cho container. Với `-p 3000:3000`, Docker thêm luật NAT để traffic tới cổng 3000 của host được chuyển vào cổng 3000 của container.
5. **Chạy tiến trình**: thực thi lệnh trong `CMD`/`ENTRYPOINT` bên trong các namespace đó. Tiến trình này là **PID 1** của container.

`docker stop` (và Kubernetes khi xóa pod) làm ngược lại:

1. Gửi **`SIGTERM`** tới PID 1 của container.
2. Chờ một khoảng (mặc định 10 giây với `docker stop`, 30 giây với Kubernetes) để tiến trình tự tắt.
3. Nếu vẫn chưa thoát, gửi **`SIGKILL`**: kernel giết ngay, không dọn dẹp gì.

Bước 1 ẩn chứa một cái bẫy. Kernel đối xử đặc biệt với PID 1: tín hiệu mà PID 1 **không đăng ký handler** sẽ bị bỏ qua, thay vì hành động mặc định là kết thúc tiến trình. Có hai lỗi phổ biến:

- **Dạng shell** `CMD node dist/main.js` thực chất là `/bin/sh -c "node dist/main.js"`. PID 1 là `sh`, và `sh` thường không chuyển tiếp `SIGTERM` cho tiến trình con. `npm start` cũng tương tự: PID 1 là `npm`. Node không bao giờ biết mình sắp bị tắt.
- **Node là PID 1 nhưng không có `process.on('SIGTERM')`**: tín hiệu bị bỏ qua vì PID 1 không có handler.

Trong cả hai trường hợp, container đứng yên 10 giây rồi bị `SIGKILL`: request đang xử lý bị cắt ngang, kết nối database không được đóng, mỗi lần deploy chậm thêm 10 giây. Cách sửa: dùng **exec form** `CMD ["node", "dist/main.js"]` để Node là PID 1, và **xử lý `SIGTERM`** trong code. Nếu ứng dụng sinh tiến trình con, thêm một init nhỏ như `tini` (hoặc `docker run --init`) làm PID 1 để chuyển tín hiệu và dọn tiến trình zombie. Sơ đồ dưới vẽ luồng tắt đúng.
:::
:::en
## 5. What happens on `docker run` and `docker stop`

`docker run -d -p 3000:3000 my-api:1.4.0` triggers a chain of steps across several components. The Docker CLI is just a client; it sends the request to the `dockerd` daemon, which hands container lifecycle management to `containerd`, which calls `runc`, the low-level tool that actually talks to the kernel:

1. **Find the image**: if `my-api:1.4.0` isn't local, pull it from the registry. Only missing layers are downloaded (layers are identified by content hash, so images sharing a base share layers).
2. **Prepare the filesystem**: stack the layers as lowerdir and create a fresh upperdir (section 3).
3. **Create namespaces and cgroups**: `runc` asks the kernel for new PID, mount, network… namespaces and sets cgroup limits if you passed `--memory` or `--cpus`.
4. **Wire up networking**: create a pair of virtual network interfaces (veth), one end inside the container's network namespace and the other attached to a bridge on the host; assign the container an IP. With `-p 3000:3000`, Docker adds NAT rules so traffic to host port 3000 is forwarded to container port 3000.
5. **Start the process**: execute the `CMD`/`ENTRYPOINT` inside those namespaces. This process is the container's **PID 1**.

`docker stop` (and Kubernetes deleting a pod) does the reverse:

1. Send **`SIGTERM`** to the container's PID 1.
2. Wait a grace period (10 seconds by default for `docker stop`, 30 for Kubernetes) for it to exit.
3. If it hasn't, send **`SIGKILL`**: the kernel kills it immediately, no cleanup.

Step 1 hides a trap. The kernel treats PID 1 specially: signals PID 1 has **no handler for** are ignored, instead of the default action of terminating. Two common bugs follow:

- **Shell form** `CMD node dist/main.js` is really `/bin/sh -c "node dist/main.js"`. PID 1 is `sh`, and `sh` usually doesn't forward `SIGTERM` to its child. `npm start` is similar: PID 1 is `npm`. Node never learns it's being shut down.
- **Node is PID 1 but has no `process.on('SIGTERM')`**: the signal is ignored because PID 1 has no handler.

Either way, the container sits for 10 seconds and then gets `SIGKILL`: in-flight requests are cut off, database connections aren't closed, and every deploy is 10 seconds slower. The fix: use the **exec form** `CMD ["node", "dist/main.js"]` so Node is PID 1, and **handle `SIGTERM`** in code. If the app spawns child processes, add a tiny init such as `tini` (or `docker run --init`) as PID 1 to forward signals and reap zombie processes. The diagram below shows the correct shutdown flow.
:::

```mermaid
sequenceDiagram
    participant O as "docker stop or Kubernetes"
    participant P as "node (PID 1)"
    participant LB as "Load balancer"
    participant DB as "Database pool"
    O->>P: SIGTERM
    Note over P: SIGTERM handler runs
    P->>LB: stop accepting, readiness fails
    Note over P: finish in-flight requests
    P->>DB: close connections
    P-->>O: process exits with code 0
    Note over O: if still alive after grace period, send SIGKILL
```

```ts
// Graceful shutdown for an HTTP server running as PID 1
const server = app.listen(3000)

process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down')
  server.close(async () => {           // stop accepting, wait for in-flight requests
    await db.end()                     // close the connection pool
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 9000).unref() // give up before the 10s SIGKILL
})
```

:::vi
## 6. Dockerfile tốt cho một API Node.js

Dockerfile dưới đây áp dụng những gì đã giải thích: **multi-stage build** (stage build có đủ công cụ biên dịch TypeScript, stage cuối chỉ chứa thứ cần để chạy), tận dụng cache bằng cách copy `package*.json` trước, chạy bằng **user không phải root**, và dùng exec form cho `CMD`.
:::
:::en
## 6. A good Dockerfile for a Node.js API

The Dockerfile below applies everything explained so far: a **multi-stage build** (the build stage has the TypeScript toolchain, the final stage only what's needed to run), cache-friendly ordering by copying `package*.json` first, a **non-root user**, and the exec form for `CMD`.
:::

```dockerfile
# ---- Stage 1: build ----
FROM node:22-alpine AS build
WORKDIR /app

# Dependencies change rarely: copy manifests first so this layer stays cached
COPY package.json package-lock.json ./
RUN npm ci

# Source changes often: copy it after installing dependencies
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- Stage 2: runtime ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# Only what is needed at runtime: no compiler, no dev dependencies, no source
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./

# The official node image ships a non-root "node" user
USER node
EXPOSE 3000

# Exec form: node is PID 1 and receives SIGTERM directly
CMD ["node", "dist/main.js"]
```

```text
.dockerignore
-------------
node_modules
dist
.git
.env
*.log
coverage
```

:::vi
Giải thích các quyết định:

- **`npm ci`** thay vì `npm install`: cài đúng theo `package-lock.json`, build lặp lại được, và báo lỗi nếu lock file không khớp `package.json`.
- **`.dockerignore`**: không gửi `node_modules` của máy (có thể chứa binary biên dịch cho macOS, không chạy được trên Linux), `.git`, và đặc biệt **`.env` chứa secret** vào build context.
- **Multi-stage**: stage cuối bắt đầu lại từ một base image sạch. Những layer của stage build (compiler, devDependencies, source TypeScript, cache của npm) **không** nằm trong image cuối; chỉ những gì được `COPY --from=build` mới vào. Image nhỏ hơn đáng kể, kéo về nhanh hơn, ít bề mặt tấn công hơn.
- **`USER node`**: nếu ứng dụng bị chiếm quyền, kẻ tấn công không có quyền root bên trong container, và vì container dùng chung kernel với host, đây là một lớp phòng thủ quan trọng.
- **`EXPOSE`** chỉ là tài liệu, không mở cổng nào. Cổng chỉ được ánh xạ ra host khi chạy với `-p` hoặc `ports`.
- **Base image**: `alpine` nhỏ nhưng dùng musl libc thay vì glibc, đôi khi gây lỗi với các native module; `node:22-slim` (Debian) là lựa chọn an toàn hơn nếu gặp vấn đề. Nên ghim phiên bản cụ thể thay vì `latest`, để build hôm nay và tháng sau ra cùng một thứ.
:::
:::en
The reasoning behind each choice:

- **`npm ci`** instead of `npm install`: installs exactly per `package-lock.json`, reproducibly, and fails if the lock file doesn't match `package.json`.
- **`.dockerignore`**: keeps your machine's `node_modules` (which may contain binaries compiled for macOS that won't run on Linux), `.git`, and especially **`.env` with secrets** out of the build context.
- **Multi-stage**: the final stage starts over from a clean base image. The build stage's layers (compiler, devDependencies, TypeScript source, npm cache) are **not** in the final image; only what's `COPY --from=build` gets in. The image is much smaller, pulls faster and has less attack surface.
- **`USER node`**: if the app is compromised, the attacker isn't root inside the container, and since containers share the host kernel, that's an important layer of defence.
- **`EXPOSE`** is documentation only and opens nothing. Ports are mapped to the host only with `-p` or `ports`.
- **Base image**: `alpine` is small but uses musl libc instead of glibc, which occasionally breaks native modules; `node:22-slim` (Debian) is the safer choice if you hit problems. Pin a specific version rather than `latest`, so a build today and next month produce the same thing.
:::

:::vi
## 7. Mạng giữa các container và Docker Compose

**Docker Compose** khai báo nhiều container chạy cùng nhau trong một file YAML (thường tên là `compose.yaml`). Một lệnh `docker compose up` dựng cả API, PostgreSQL, Redis. Người mới vào team chỉ cần cài Docker và chạy lệnh đó.

Compose tạo một **network riêng** cho mỗi project và gắn mọi service vào đó. Cơ chế gọi nhau bằng tên:

1. Mỗi container trong network có IP riêng (ví dụ API là `172.18.0.3`, database là `172.18.0.2`).
2. Trên các network do người dùng tạo (Compose dùng loại này), Docker chạy một **DNS server nhúng**. Container hỏi "`db` là IP nào?", DNS trả về IP của container service `db`.
3. API kết nối thẳng tới `172.18.0.2:5432` qua bridge, **không cần** `ports`. `ports` chỉ dùng khi một thứ *ngoài* Docker (trình duyệt, công cụ DB trên máy bạn) cần vào.

Và đây là lý do lỗi số một của người mới: vì mỗi container có **network namespace riêng** (mục 2), **`localhost` trong container API là chính container API**, nơi không có PostgreSQL nào cả. Sơ đồ dưới cho thấy đường đi của từng loại kết nối.
:::
:::en
## 7. Container networking and Docker Compose

**Docker Compose** declares several containers that run together in one YAML file (usually `compose.yaml`). A single `docker compose up` brings up the API, PostgreSQL and Redis. A new hire only needs Docker installed and that one command.

Compose creates a **dedicated network** per project and attaches every service to it. How name-based calls work:

1. Each container on the network has its own IP (say the API is `172.18.0.3` and the database `172.18.0.2`).
2. On user-defined networks (which Compose uses), Docker runs an **embedded DNS server**. The container asks "what IP is `db`?" and DNS returns the `db` service container's IP.
3. The API connects straight to `172.18.0.2:5432` over the bridge, **without** needing `ports`. `ports` is only for something *outside* Docker (your browser, a DB tool on your machine) to get in.

And here's the reason for the number one beginner bug: because each container has **its own network namespace** (section 2), **`localhost` inside the API container is the API container itself**, where there's no PostgreSQL at all. The diagram below shows the path of each kind of connection.
:::

```mermaid
flowchart LR
    subgraph Host["Host machine"]
        Browser["Browser or DB tool on host"]
        subgraph Net["Compose network (bridge) with embedded DNS"]
            API["api container, own localhost"]
            DB["db container :5432"]
            Cache["cache container :6379"]
        end
    end
    Browser -- "localhost:3000 via published port" --> API
    Browser -- "localhost:5432 via published port" --> DB
    API -- "db:5432 resolved by Docker DNS" --> DB
    API -- "cache:6379" --> Cache
    API -. "localhost:5432 goes nowhere" .-> API
```

```yaml
services:
  api:
    build: .
    ports:
      - "3000:3000"            # host:container
    environment:
      DATABASE_URL: postgres://app:secret@db:5432/app   # "db" = service name, resolved by Docker DNS
      REDIS_URL: redis://cache:6379
    depends_on:
      db:
        condition: service_healthy   # wait until Postgres actually accepts connections
      cache:
        condition: service_started

  db:
    image: postgres:17
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: secret      # fine for local dev only
      POSTGRES_DB: app
    ports:
      - "5432:5432"            # optional: lets tools on the host connect
    volumes:
      - pgdata:/var/lib/postgresql/data   # named volume: data survives container removal
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app"]
      interval: 5s
      retries: 10

  cache:
    image: redis:7-alpine

volumes:
  pgdata:
```

:::vi
Những điểm hay bị hỏi:

- **`ports: "3000:3000"`** ánh xạ cổng của host vào container (`host:container`). Hai service có thể cùng nghe cổng 5432 *bên trong* container mà không xung đột, vì mỗi cái có network namespace riêng; chỉ cổng phía host mới phải khác nhau.
- **`depends_on` chỉ đảm bảo thứ tự khởi động**, không đảm bảo service đã sẵn sàng. Container PostgreSQL "đã chạy" vài giây trước khi thực sự nhận kết nối. Dùng `condition: service_healthy` cùng `healthcheck` để chờ. Ứng dụng vẫn nên tự retry kết nối database khi khởi động, vì trên production không có Compose để chờ hộ.
- **Volume**: **named volume** (`pgdata`) do Docker quản lý, nằm ngoài cơ chế layer, phù hợp cho dữ liệu database. **Bind mount** (`./src:/app/src`) gắn thư mục trên máy vào container, dùng khi dev để sửa code và thấy thay đổi ngay (kết hợp với chế độ watch). `docker compose down` giữ volume; `docker compose down -v` **xóa cả volume**, tức mất dữ liệu.
:::
:::en
Frequently asked points:

- **`ports: "3000:3000"`** maps a host port to a container port (`host:container`). Two services can both listen on 5432 *inside* their containers without conflict, since each has its own network namespace; only the host-side ports must differ.
- **`depends_on` only orders startup**; it doesn't guarantee readiness. A PostgreSQL container is "running" for a few seconds before it accepts connections. Use `condition: service_healthy` with a `healthcheck` to wait. The app should still retry its database connection at startup, because in production there's no Compose to wait for it.
- **Volumes**: a **named volume** (`pgdata`) is managed by Docker, outside the layer mechanism, and suits database data. A **bind mount** (`./src:/app/src`) mounts a host directory into the container, used in development to edit code and see changes immediately (with watch mode). `docker compose down` keeps volumes; `docker compose down -v` **deletes them too**, meaning data loss.
:::

:::vi
## 8. Lệnh hay dùng
:::
:::en
## 8. Everyday commands
:::

```bash
docker build -t my-api:1.4.0 .          # build an image from the Dockerfile in this folder
docker run -d -p 3000:3000 --name api --env-file .env --memory 512m my-api:1.4.0
docker ps                                # running containers (add -a for stopped ones)
docker logs -f api                       # follow a container's stdout/stderr
docker exec -it api sh                   # open a shell inside a running container
docker inspect api                       # full config: IP, mounts, env, exit code
docker history my-api:1.4.0              # layers and the instruction that created each
docker stop api && docker rm api
docker system prune                      # remove unused containers, networks, dangling images

docker compose up -d --build             # build and start everything in the background
docker compose logs -f api
docker compose down                      # stop and remove containers (volumes kept)
```

:::vi
## 9. Thực tế: những nguyên tắc nên theo

- **Không đưa secret vào image.** Không `COPY .env`, không `ENV API_KEY=...` trong Dockerfile. Mỗi layer là một phần của image; ai kéo được image là đọc được, kể cả khi layer sau xóa file đi (mục 3), và `docker history` hiện cả giá trị `ENV`. Truyền secret lúc chạy qua biến môi trường hoặc hệ thống quản lý secret; nếu cần secret *lúc build* (ví dụ token npm private), dùng tính năng build secret của BuildKit (`RUN --mount=type=secret`). Xem [Biến môi trường và cấu hình](#/fullstack/fresher/env-config).
- **Một tiến trình chính mỗi container.** API một container, worker một container, database một container. Vì container sống bằng PID 1, gộp nhiều tiến trình nghĩa là phải tự quản lý chúng; tách ra thì dễ scale, dễ xem log, dễ restart riêng.
- **Container là thứ dùng xong vứt (stateless).** Không lưu file upload hay dữ liệu quan trọng trong upperdir của container; dùng volume, object storage (S3) hoặc database.
- **Log ra stdout/stderr**, để `docker logs` và hệ thống thu thập log đọc được. Xem [Logging có cấu trúc](#/backend/junior/logging).
- **Đặt giới hạn tài nguyên** (`--memory`, `--cpus`, hoặc `resources` trong Kubernetes) để một container rò rỉ bộ nhớ không kéo sập cả máy. Lưu ý: Node.js tự chọn kích thước heap mặc định; các bản Node gần đây có xét đến giới hạn cgroup, nhưng nên kiểm tra và đặt `--max-old-space-size` khi cần.
- **Tag image theo phiên bản hoặc commit SHA**, không chỉ `latest`, để biết chính xác đang chạy gì và rollback được.
- **Quét lỗ hổng image** trong CI (Docker Scout, Trivy…) và cập nhật base image định kỳ.
- **Database trong Docker**: rất tiện cho dev và test. Trên production, nhiều team chọn dịch vụ database được quản lý (RDS, Cloud SQL) để có sẵn backup, failover, thay vì tự vận hành.

Khi chạy hàng chục, hàng trăm container trên nhiều máy, bạn cần một **orchestrator** như Kubernetes để lập lịch, tự khởi động lại, scale và rolling update. Xem thêm [Deploy ứng dụng lần đầu](#/fullstack/junior/deploy-basics).
:::
:::en
## 9. In practice: principles to follow

- **Never bake secrets into images.** No `COPY .env`, no `ENV API_KEY=...` in the Dockerfile. Every layer is part of the image; anyone who can pull it can read it, even if a later layer deletes the file (section 3), and `docker history` shows `ENV` values. Pass secrets at runtime via environment variables or a secrets manager; if you need a secret *at build time* (say a private npm token), use BuildKit build secrets (`RUN --mount=type=secret`). See [Environment variables and configuration](#/fullstack/fresher/env-config).
- **One main process per container.** API in one, worker in another, database in another. Since a container lives by its PID 1, bundling processes means managing them yourself; separating them makes scaling, logs and restarts simple.
- **Containers are disposable (stateless).** Don't keep uploads or important data in the container's upperdir; use volumes, object storage (S3) or a database.
- **Log to stdout/stderr** so `docker logs` and log collectors can read it. See [Structured logging](#/backend/junior/logging).
- **Set resource limits** (`--memory`, `--cpus`, or `resources` in Kubernetes) so one leaking container can't take down the machine. Note: Node.js picks its default heap size itself; recent Node versions take cgroup limits into account, but verify and set `--max-old-space-size` when needed.
- **Tag images by version or commit SHA**, not just `latest`, so you know exactly what's running and can roll back.
- **Scan images for vulnerabilities** in CI (Docker Scout, Trivy…) and update base images regularly.
- **Databases in Docker**: great for dev and test. In production, many teams prefer a managed database (RDS, Cloud SQL) for built-in backups and failover rather than running it themselves.

When running dozens or hundreds of containers across machines, you need an **orchestrator** like Kubernetes for scheduling, restarts, scaling and rolling updates. See [Deploying an app for the first time](#/fullstack/junior/deploy-basics).
:::

:::vi
## 10. Lỗi hay gặp

- Kết nối `localhost` từ container tới database ở container khác.
- `COPY . .` trước `npm ci`, khiến mỗi lần sửa một dòng code là cài lại toàn bộ dependency.
- Không có `.dockerignore`, làm build context khổng lồ và lọt `.env` vào image.
- Xóa file nhạy cảm hoặc cache ở một `RUN` sau và tưởng image đã sạch, đã nhỏ.
- Chạy với user root.
- Dùng dạng shell cho `CMD` hoặc `npm start`, hoặc không có handler `SIGTERM`, nên ứng dụng bị `SIGKILL` sau thời gian chờ.
- Database không có volume, nên xóa container là mất sạch dữ liệu; hoặc ngược lại, chạy `down -v` mà không biết nó xóa dữ liệu.
- Dựa vào `depends_on` mà không có healthcheck hay retry kết nối.
- Dùng tag `latest` trên production, không biết phiên bản nào đang chạy.
:::
:::en
## 10. Common mistakes

- Connecting to `localhost` from one container to a database in another.
- `COPY . .` before `npm ci`, so every one-line code change reinstalls all dependencies.
- No `.dockerignore`, making the build context huge and leaking `.env` into the image.
- Deleting sensitive files or caches in a later `RUN` and assuming the image is now clean or smaller.
- Running as root.
- Shell-form `CMD` or `npm start`, or no `SIGTERM` handler, so the app gets `SIGKILL`ed after the grace period.
- No volume for the database, so removing the container wipes the data; or conversely, running `down -v` without knowing it deletes data.
- Relying on `depends_on` without a healthcheck or connection retries.
- Using the `latest` tag in production, never knowing which version is running.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. Image và container khác nhau thế nào? Container khác VM ra sao? / Image vs container? Container vs VM?</summary>

:::vi
Image là bản đóng gói chỉ đọc gồm nhiều layer, chứa mọi thứ để chạy ứng dụng; container là một instance đang chạy của image, có thêm một lớp ghi riêng nhờ OverlayFS theo cơ chế copy-on-write. Giống class và object: một image chạy được nhiều container. Về VM, máy ảo giả lập cả phần cứng và có hệ điều hành riêng với kernel riêng, nên nặng và khởi động chậm. Container thực chất là một tiến trình bình thường trên host, dùng chung kernel, được cô lập bằng namespaces (PID, mount, network…) và giới hạn tài nguyên bằng cgroups, nên nhẹ và khởi động nhanh, nhưng mức cô lập yếu hơn VM vì một lỗ hổng kernel ảnh hưởng mọi container.
:::
:::en
An image is a read-only package of layers containing everything needed to run the app; a container is a running instance of it with its own writable layer via OverlayFS copy-on-write. Like a class and objects: one image can run many containers. As for VMs, a virtual machine emulates hardware and has its own OS and kernel, so it's heavy and slow to boot. A container is really an ordinary host process sharing the kernel, isolated by namespaces (PID, mount, network…) and resource-limited by cgroups, so it's light and fast to start, but its isolation is weaker than a VM's since a kernel vulnerability affects every container.
:::

</details>

<details>
<summary>Q2. Vì sao mỗi lần sửa code, docker build lại cài lại toàn bộ npm package? Sửa thế nào? / Why does every code change reinstall all npm packages on build? How do you fix it?</summary>

:::vi
Vì Dockerfile có `COPY . .` rồi mới `RUN npm ci`. Docker dùng lại cache của một lệnh khi lệnh và layer cha không đổi; với `COPY` nó còn so checksum nội dung file. Sửa bất kỳ file nào thì layer `COPY . .` mất cache, và mọi layer sau nó, gồm cả `npm ci`, phải chạy lại vì layer cha đã khác. Cách sửa là copy `package.json` và `package-lock.json` trước, chạy `npm ci`, rồi mới copy source code. Khi chỉ sửa code, layer cài dependency vẫn được dùng lại; chỉ khi đổi dependency nó mới chạy lại. Kèm theo đó là `.dockerignore` để loại `node_modules`, log và các file không cần khỏi build context.
:::
:::en
Because the Dockerfile has `COPY . .` before `RUN npm ci`. Docker reuses an instruction's cache when the instruction and its parent layer are unchanged; for `COPY` it also compares file content checksums. Changing any file busts the `COPY . .` cache, and every layer after it, including `npm ci`, must rerun because its parent changed. The fix is to copy `package.json` and `package-lock.json` first, run `npm ci`, then copy the source. Code-only changes reuse the dependency layer; it reruns only when dependencies change. Add a `.dockerignore` to keep `node_modules`, logs and other unneeded files out of the build context.
:::

</details>

<details>
<summary>Q3. API trong container báo lỗi ECONNREFUSED 127.0.0.1:5432 dù PostgreSQL đang chạy trong Compose. Vì sao? / The API container gets ECONNREFUSED 127.0.0.1:5432 though Postgres runs in Compose. Why?</summary>

:::vi
Mỗi container có network namespace riêng, nên bên trong container API, `localhost` hay `127.0.0.1` trỏ về chính container đó, mà trong đó không có PostgreSQL. Các service trong cùng Compose nằm chung một network, và DNS nhúng của Docker phân giải tên service thành IP của container, nên connection string phải là `postgres://...@db:5432/...` với `db` là tên service. Nếu đã sửa mà vẫn lỗi lúc khởi động, có thể API khởi động trước khi PostgreSQL sẵn sàng; khi đó dùng `depends_on` với `condition: service_healthy` kèm healthcheck `pg_isready`, và cho ứng dụng retry kết nối.
:::
:::en
Each container has its own network namespace, so inside the API container `localhost` or `127.0.0.1` points to that container itself, where there's no PostgreSQL. Services in the same Compose project share a network, and Docker's embedded DNS resolves service names to container IPs, so the connection string must be `postgres://...@db:5432/...` with `db` being the service name. If it still fails at startup after that, the API may be starting before PostgreSQL is ready; use `depends_on` with `condition: service_healthy` plus a `pg_isready` healthcheck, and have the app retry its connection.
:::

</details>

<details>
<summary>Q4. Mỗi lần deploy, container cũ mất đúng 10 giây mới tắt và có request bị lỗi. Vì sao? / On every deploy, the old container takes exactly 10 seconds to stop and some requests fail. Why?</summary>

:::vi
`docker stop` gửi `SIGTERM` tới PID 1, chờ 10 giây, rồi gửi `SIGKILL`. Đúng 10 giây nghĩa là ứng dụng không phản ứng với `SIGTERM`. Nguyên nhân thường gặp: `CMD` viết dạng shell hoặc `npm start`, nên PID 1 là `sh` hay `npm` và chúng không chuyển tín hiệu cho Node; hoặc Node là PID 1 nhưng không có handler, mà kernel bỏ qua tín hiệu không có handler gửi tới PID 1. Kết quả là ứng dụng bị giết đột ngột, request đang chạy bị cắt. Cách sửa: dùng exec form `CMD ["node", "dist/main.js"]`, thêm `process.on('SIGTERM')` để ngừng nhận request, chờ request đang chạy xong, đóng kết nối database rồi thoát; nếu có tiến trình con thì dùng `tini` hoặc `--init`.
:::
:::en
`docker stop` sends `SIGTERM` to PID 1, waits 10 seconds, then sends `SIGKILL`. Exactly 10 seconds means the app doesn't react to `SIGTERM`. Usual causes: a shell-form `CMD` or `npm start`, so PID 1 is `sh` or `npm` and they don't forward the signal to Node; or Node is PID 1 without a handler, and the kernel ignores unhandled signals sent to PID 1. The app gets killed abruptly and in-flight requests are cut off. The fix: use the exec form `CMD ["node", "dist/main.js"]`, add `process.on('SIGTERM')` to stop accepting requests, wait for in-flight ones, close database connections and exit; with child processes, use `tini` or `--init`.
:::

</details>

<details>
<summary>Q5. Multi-stage build là gì và vì sao nên dùng? / What is a multi-stage build and why use it?</summary>

:::vi
Multi-stage build là Dockerfile có nhiều `FROM`. Stage đầu có đủ công cụ để build: devDependencies, TypeScript compiler, có khi là cả công cụ biên dịch native. Stage cuối bắt đầu từ một base image sạch và chỉ `COPY --from=build` những thứ cần để chạy như `dist` và production `node_modules`. Vì image cuối chỉ gồm các layer của stage cuối, mọi thứ ở stage build không nằm trong đó. Kết quả là image nhỏ hơn nhiều, kéo và deploy nhanh hơn, và ít bề mặt tấn công hơn vì không chứa compiler hay source code. Với các ngôn ngữ biên dịch như Go, stage cuối có thể chỉ chứa một file binary.
:::
:::en
A multi-stage build is a Dockerfile with several `FROM`s. The first stage has the full build toolchain: devDependencies, the TypeScript compiler, perhaps native build tools. The final stage starts from a clean base image and only does `COPY --from=build` for what's needed at runtime, such as `dist` and production `node_modules`. Since the final image consists only of the final stage's layers, nothing from the build stage is in it. The image is much smaller, pulls and deploys faster, and has less attack surface without compilers or source. For compiled languages like Go, the final stage can hold just one binary.
:::

</details>

<details>
<summary>Q6. Làm sao để dữ liệu PostgreSQL không mất khi xóa container? / How do you keep PostgreSQL data when the container is removed?</summary>

:::vi
Mọi thứ ghi vào filesystem của container nằm trong lớp ghi upperdir, và lớp này bị xóa cùng container. Vì vậy dữ liệu database phải nằm trên volume, một thư mục ngoài cơ chế layer được mount vào container. Trong Compose, khai báo named volume như `pgdata:/var/lib/postgresql/data`. Docker quản lý volume độc lập với container, nên xóa và tạo lại container vẫn giữ dữ liệu. Cần nhớ `docker compose down -v` sẽ xóa cả volume. Volume không thay thế backup: trên production vẫn cần backup định kỳ, hoặc dùng dịch vụ database được quản lý.
:::
:::en
Everything written to the container's filesystem goes to its writable upperdir, which is deleted with the container. So database data must live on a volume, a directory outside the layer mechanism mounted into the container. In Compose, declare a named volume such as `pgdata:/var/lib/postgresql/data`. Docker manages volumes independently of containers, so removing and recreating the container keeps the data. Remember that `docker compose down -v` deletes volumes too. A volume isn't a backup: production still needs regular backups, or a managed database service.
:::

</details>

:::vi
## 12. Tóm tắt

- Container là một tiến trình Linux trên kernel của host, bị cô lập bằng namespaces (thấy gì) và giới hạn bằng cgroups (dùng bao nhiêu); nhẹ hơn VM nhưng cô lập yếu hơn.
- Image là các layer chỉ đọc chồng nhau qua OverlayFS; container có thêm upperdir copy-on-write bị xóa cùng container, nên dữ liệu bền vững phải nằm trên volume.
- Build cache dựa trên lệnh, layer cha và checksum file: dependency trước, source sau, có `.dockerignore`.
- `docker stop` gửi `SIGTERM` tới PID 1 rồi `SIGKILL` sau thời gian chờ: dùng exec form `CMD` và xử lý `SIGTERM`.
- Mỗi container có `localhost` riêng; trong Compose, gọi nhau bằng tên service nhờ DNS nhúng.
- Multi-stage build, user không phải root, ghim phiên bản base image, không đưa secret vào bất kỳ layer nào.
:::
:::en
## 12. Summary

- A container is a Linux process on the host kernel, isolated by namespaces (what it sees) and limited by cgroups (how much it uses); lighter than a VM but less isolated.
- An image is read-only layers stacked via OverlayFS; a container adds a copy-on-write upperdir that's deleted with it, so durable data belongs on volumes.
- The build cache keys on the instruction, parent layer and file checksums: dependencies first, source later, with a `.dockerignore`.
- `docker stop` sends `SIGTERM` to PID 1, then `SIGKILL` after the grace period: use the exec form `CMD` and handle `SIGTERM`.
- Each container has its own `localhost`; in Compose, services reach each other by name via embedded DNS.
- Multi-stage builds, a non-root user, pinned base images, and no secrets in any layer.
:::
