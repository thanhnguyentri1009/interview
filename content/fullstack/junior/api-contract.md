---
title_vi: Hợp đồng API giữa FE và BE (OpenAPI)
title_en: API contracts between FE and BE (OpenAPI)
summary_vi: Frontend và backend phải thống nhất URL, tham số, dạng dữ liệu và mã lỗi. Bài này mổ xẻ một file OpenAPI, cách công cụ biến spec thành type TypeScript và client có kiểu từng bước, cách middleware ở backend so request với spec, mock server, và quy trình thay đổi hợp đồng mà không làm vỡ client cũ.
summary_en: Frontend and backend must agree on URLs, parameters, data shapes and error codes. This article dissects an OpenAPI file, walks step by step through how tools turn a spec into TypeScript types and a typed client, how backend middleware checks requests against the spec, mock servers, and how to change a contract without breaking old clients.
tags: fullstack, api, openapi, typescript, contract, interview
---

:::vi
## 1. Vấn đề: hai bên hiểu khác nhau

Một tình huống quen thuộc: backend đổi trường `name` thành `fullName`, deploy lên, và giao diện hiển thị `undefined` ở khắp nơi. Hoặc frontend gửi `price` dạng string `"19.99"` trong khi backend chờ số nguyên tính bằng xu. Hoặc frontend phải ngồi chờ backend làm xong mới bắt đầu được, vì không ai biết API sẽ trả về gì.

Vì sao những lỗi này lọt qua được? Hãy nhìn vào cái mà mỗi bên thực sự "biết":

- Backend biết dữ liệu qua code của nó: model, DTO, câu SQL.
- Frontend biết dữ liệu qua một type TypeScript viết tay, ví dụ `type Product = { name: string }`.
- Hai thứ này **không liên kết với nhau**. Type TypeScript bị xóa hoàn toàn khi compile, nên lúc chạy không có gì so sánh nó với JSON thật từ server. Compiler vẫn vui vẻ cho `product.name` là `string` trong khi server đã thôi gửi trường đó.

Tài liệu viết tay trên wiki cũng không cứu được, vì không ai bắt buộc phải sửa wiki khi sửa code, và không công cụ nào đọc wiki để kiểm tra.

**Hợp đồng API (API contract)** là bản mô tả chính xác, **máy đọc được**: có những endpoint nào, nhận tham số gì, body dạng gì, trả về gì với từng status code, lỗi trông thế nào, xác thực ra sao. Từ "máy đọc được" là mấu chốt: khi hợp đồng là một file mà công cụ hiểu, ta có thể sinh type từ nó, kiểm tra server theo nó, và so sánh hai phiên bản của nó trong CI. Lúc đó lỗi lệch bị bắt ở máy lập trình viên hoặc ở pull request, thay vì ở production.
:::
:::en
## 1. The problem: both sides understand it differently

A familiar story: the backend renames `name` to `fullName`, deploys, and the UI shows `undefined` everywhere. Or the frontend sends `price` as the string `"19.99"` while the backend expects an integer number of cents. Or the frontend sits waiting for the backend to finish, because nobody knows what the API will return.

Why do these bugs slip through? Look at what each side actually "knows":

- The backend knows the data through its code: models, DTOs, SQL queries.
- The frontend knows the data through a hand-written TypeScript type, e.g. `type Product = { name: string }`.
- These two **aren't connected**. TypeScript types are erased entirely at compile time, so at runtime nothing compares them to the real JSON from the server. The compiler happily treats `product.name` as a `string` while the server has stopped sending that field.

A hand-written wiki page doesn't help either: nobody is forced to update it when the code changes, and no tool reads it to check anything.

An **API contract** is a precise, **machine-readable** description: which endpoints exist, what parameters they take, what the body looks like, what each status code returns, what errors look like, how authentication works. "Machine-readable" is the key: once the contract is a file tools understand, you can generate types from it, check the server against it, and diff two versions of it in CI. Drift is then caught on a developer's machine or in a pull request, not in production.
:::

:::vi
## 2. Hợp đồng nằm ở đâu trong hệ thống

Hãy hình dung hợp đồng là **trung tâm**, mọi thứ khác được sinh ra từ nó hoặc được kiểm tra theo nó. Sơ đồ dưới đây cho thấy một file spec nuôi những gì:

- **Tài liệu tương tác** (Swagger UI, Redoc, Scalar): đọc spec và render thành trang web cho phép thử gọi API.
- **Type và client cho frontend**: sinh tự động, nên compiler báo lỗi khi frontend dùng sai.
- **Mock server**: trả dữ liệu giả đúng hình dạng, để frontend làm trước khi backend xong.
- **Validator ở backend**: từ chối request sai hình dạng trước khi vào handler.
- **Contract test và kiểm tra breaking change trong CI**.

Một hợp đồng đầy đủ không chỉ có hình dạng dữ liệu thành công. Nó còn gồm: **status code** cho từng trường hợp, **định dạng lỗi**, **cách xác thực**, và **quy ước chung** như định dạng ngày giờ, đơn vị tiền, cách phân trang. Thiếu phần nào thì phần đó lại thành "thỏa thuận miệng".

Có nhiều cách viết hợp đồng: **OpenAPI** cho REST (phổ biến nhất, là trọng tâm bài này), **GraphQL** (schema chính là hợp đồng), **gRPC/Protobuf** (thường dùng giữa các service), **tRPC** (chia sẻ type TypeScript trực tiếp khi cả hai phía cùng là TS trong một repo, không có file spec riêng). So sánh sâu hơn ở [các kiểu API](#/backend/middle/api-styles).
:::
:::en
## 2. Where the contract sits in the system

Think of the contract as the **hub**: everything else is generated from it or checked against it. The diagram below shows what a single spec file feeds:

- **Interactive docs** (Swagger UI, Redoc, Scalar): read the spec and render a web page where you can try the API.
- **Frontend types and client**: generated automatically, so the compiler complains when the frontend uses the API wrongly.
- **Mock server**: returns fake data of the right shape, so the frontend can start before the backend is done.
- **Backend validator**: rejects malformed requests before they reach the handler.
- **Contract tests and breaking-change checks in CI**.

A complete contract isn't just the happy-path data shape. It also covers **status codes** for each case, the **error format**, **authentication**, and **shared conventions** such as date format, money units and pagination. Whatever is missing turns back into a verbal agreement.

There are several ways to write a contract: **OpenAPI** for REST (the most common, and the focus here), **GraphQL** (the schema is the contract), **gRPC/Protobuf** (often between services), **tRPC** (shares TypeScript types directly when both sides are TS in one repo, with no separate spec file). A deeper comparison is in [API styles](#/backend/middle/api-styles).
:::

```mermaid
flowchart LR
    Spec["openapi.yaml (single source of truth)"]
    Spec --> Docs["Interactive docs: Swagger UI, Redoc"]
    Spec --> Gen["Codegen: TS types + typed client"]
    Spec --> Mock["Mock server"]
    Spec --> Val["Backend request validator"]
    Spec --> CI["CI: contract tests, breaking-change diff"]
    Gen --> FE["Frontend app"]
    Mock --> FE
    Val --> BE["Backend handlers"]
    FE -- "HTTP requests" --> BE
```

:::vi
## 3. Giải phẫu một file OpenAPI

**OpenAPI Specification** (tên cũ là Swagger) mô tả REST API bằng YAML hoặc JSON. File ví dụ bên dưới mô tả hai endpoint của một cửa hàng. Đọc nó theo từng phần:

1. **`openapi: 3.1.0`**: phiên bản của chuẩn (không phải phiên bản API của bạn). Khác biệt đáng nhớ: từ **3.1**, phần schema tương thích hoàn toàn với **JSON Schema** (bản 2020-12), nên giá trị null viết là `type: [string, 'null']`. Bản **3.0** dùng một biến thể của JSON Schema và viết `nullable: true`. Công cụ phải hỗ trợ đúng phiên bản bạn dùng.
2. **`info.version`**: phiên bản API của bạn, ví dụ `1.2.0`.
3. **`servers`**: base URL. Client sinh ra thường lấy giá trị mặc định từ đây, nhưng thực tế ta hay ghi đè bằng biến môi trường.
4. **`paths`**: trái tim của spec. Mỗi key là một đường dẫn, có thể chứa tham số dạng `{id}`. Bên trong là các method (`get`, `post`...), mỗi method là một **operation** gồm:
   - `operationId`: tên duy nhất, công cụ sinh code dùng nó làm tên hàm.
   - `parameters`: tham số, mỗi cái có `in` là `path`, `query`, `header` hoặc `cookie`. Tham số path luôn phải `required: true`.
   - `requestBody`: body, phân theo **media type** (`application/json`, `multipart/form-data`...).
   - `responses`: **phân theo status code**, mỗi status có schema riêng. Đây là chỗ hay bị bỏ sót: chỉ mô tả `200` mà quên `400`, `404`.
   - `security`: operation này cần xác thực kiểu nào.
5. **`components.schemas`**: các kiểu dữ liệu dùng lại. Chỗ nào cần thì tham chiếu bằng `$ref: '#/components/schemas/Product'`. Chuỗi sau dấu `#` là một **JSON Pointer**: đi từ gốc tài liệu vào `components`, rồi `schemas`, rồi `Product`.
6. **`components.securitySchemes`**: định nghĩa cách xác thực (bearer token, cookie, API key), để các operation tham chiếu tới.

Hai chi tiết JSON Schema hay gây nhầm:
- **`required` nằm ở object cha, không nằm ở từng trường.** Trường không có tên trong mảng `required` nghĩa là **có thể vắng mặt**. "Có thể vắng mặt" khác "có thể null": muốn cho phép `null` phải khai báo riêng.
- **`format` là thông tin bổ sung.** `format: date-time` không biến trường thành kiểu ngày; trên đường truyền nó vẫn là string. Việc validator có kiểm tra `format` hay không tùy công cụ và cấu hình.
:::
:::en
## 3. Anatomy of an OpenAPI file

The **OpenAPI Specification** (formerly Swagger) describes a REST API in YAML or JSON. The example file below describes two endpoints of a shop. Read it part by part:

1. **`openapi: 3.1.0`**: the version of the standard (not your API's version). The difference worth remembering: since **3.1**, the schema part is fully compatible with **JSON Schema** (draft 2020-12), so a nullable value is written `type: [string, 'null']`. Version **3.0** used a JSON Schema variant and wrote `nullable: true`. Your tools must support the version you use.
2. **`info.version`**: your API's version, e.g. `1.2.0`.
3. **`servers`**: the base URL. Generated clients often default to it, but in practice you usually override it with an environment variable.
4. **`paths`**: the heart of the spec. Each key is a path, which may contain parameters like `{id}`. Inside are methods (`get`, `post`...), each an **operation** with:
   - `operationId`: a unique name that code generators use as a function name.
   - `parameters`: each with `in` set to `path`, `query`, `header` or `cookie`. Path parameters must always be `required: true`.
   - `requestBody`: the body, keyed by **media type** (`application/json`, `multipart/form-data`...).
   - `responses`: **keyed by status code**, each with its own schema. This is what people forget: they describe `200` and skip `400` and `404`.
   - `security`: which authentication this operation requires.
5. **`components.schemas`**: reusable data types. Wherever one is needed, reference it with `$ref: '#/components/schemas/Product'`. The part after `#` is a **JSON Pointer**: from the document root into `components`, then `schemas`, then `Product`.
6. **`components.securitySchemes`**: authentication definitions (bearer token, cookie, API key) that operations refer to.

Two JSON Schema details that trip people up:
- **`required` lives on the parent object, not on each field.** A field not listed in `required` **may be absent**. "May be absent" is not "may be null": allowing `null` must be declared separately.
- **`format` is extra information.** `format: date-time` doesn't turn the field into a date type; on the wire it is still a string. Whether a validator enforces `format` depends on the tool and its configuration.
:::

```yaml
# openapi.yaml
openapi: 3.1.0
info:
  title: Shop API
  version: 1.2.0
servers:
  - url: https://api.example.com
paths:
  /products/{id}:
    get:
      operationId: getProduct
      parameters:
        - name: id
          in: path
          required: true
          schema: { type: string, format: uuid }
      responses:
        '200':
          description: The product
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Product' }
        '404':
          description: Not found
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Problem' }
  /products:
    post:
      operationId: createProduct
      security: [{ bearerAuth: [] }]
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/CreateProduct' }
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Product' }
        '400':
          description: Validation error
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Problem' }
components:
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer }
  schemas:
    Product:
      type: object
      required: [id, name, priceCents, createdAt]
      properties:
        id: { type: string, format: uuid }
        name: { type: string, maxLength: 120 }
        priceCents: { type: integer, minimum: 0 }
        description: { type: [string, 'null'] }   # may be absent, may be null
        createdAt: { type: string, format: date-time }
    CreateProduct:
      type: object
      required: [name, priceCents]
      properties:
        name: { type: string, minLength: 1, maxLength: 120 }
        priceCents: { type: integer, minimum: 0 }
    Problem:
      type: object
      required: [code, message]
      properties:
        code: { type: string }
        message: { type: string }
```

:::vi
## 4. Từ spec đến type TypeScript: công cụ sinh code làm gì

Lấy ví dụ `openapi-typescript`, một công cụ chỉ sinh **type** (không sinh code chạy). Khi bạn chạy lệnh sinh, nó làm đại khái các bước sau:

1. **Đọc và parse** file YAML/JSON thành một cây object trong bộ nhớ.
2. **Giải quyết `$ref`**: với mỗi tham chiếu, đi theo JSON Pointer để tìm định nghĩa. Thay vì chép nội dung vào, nó sinh một tham chiếu type tương ứng như `components["schemas"]["Product"]`, nhờ vậy type dùng lại được và file output không phình to.
3. **Ánh xạ từng JSON Schema sang type TypeScript** theo các quy tắc trong bảng bên dưới.
4. **Dựng type `paths`**: một interface có key là từng đường dẫn, bên trong là từng method, bên trong nữa là `parameters`, `requestBody`, `responses` theo status code và media type.
5. **Ghi ra file `.d.ts`**. File này không có code chạy, chỉ có type, nên **không làm tăng kích thước bundle**.

Hệ quả quan trọng của bước 5: type sinh ra vẫn là type TypeScript, vẫn bị xóa lúc chạy. Nó đảm bảo **code frontend khớp với spec**, nhưng không đảm bảo **server thật khớp với spec**. Vế sau là việc của backend (mục 6) và của contract test.

Bảng ánh xạ cho các trường của `Product`:

| JSON Schema trong spec | Type TypeScript sinh ra | Ghi chú |
|---|---|---|
| `type: string` | `string` | |
| `type: integer` | `number` | TS không có kiểu số nguyên riêng; ràng buộc `minimum` mất đi |
| `type: string, format: date-time` | `string` | Mặc định không thành `Date`, vì JSON không có kiểu ngày |
| `enum: [draft, active]` | `"draft" \| "active"` | Union literal |
| Trường có trong `required` | `name: string` | Bắt buộc |
| Trường không có trong `required` | `description?: ...` | Có thể vắng mặt |
| `type: [string, 'null']` | `string \| null` | Có thể null |
| `$ref: '#/components/schemas/X'` | `components["schemas"]["X"]` | Tham chiếu, không chép |

Để ý cột ghi chú: những ràng buộc như `maxLength`, `minimum`, `format` **không biểu diễn được** bằng type TypeScript. Chúng chỉ được kiểm tra nếu có validator chạy lúc runtime.
:::
:::en
## 4. From spec to TypeScript types: what a code generator does

Take `openapi-typescript`, a tool that generates **types only** (no runtime code). When you run it, it roughly does the following:

1. **Read and parse** the YAML/JSON file into an in-memory object tree.
2. **Resolve `$ref`s**: for each reference, follow the JSON Pointer to the definition. Instead of copying the content in, it emits a matching type reference like `components["schemas"]["Product"]`, so types are reused and the output doesn't balloon.
3. **Map each JSON Schema to a TypeScript type** using the rules in the table below.
4. **Build the `paths` type**: an interface keyed by path, then by method, then holding `parameters`, `requestBody` and `responses` keyed by status code and media type.
5. **Write a `.d.ts` file**. It contains no runtime code, only types, so it **adds nothing to the bundle**.

An important consequence of step 5: the generated types are still TypeScript types and are still erased at runtime. They guarantee that **frontend code matches the spec**, not that **the real server matches the spec**. The latter is the backend's job (section 6) and the job of contract tests.

The mapping for `Product`'s fields:

| JSON Schema in the spec | Generated TypeScript | Notes |
|---|---|---|
| `type: string` | `string` | |
| `type: integer` | `number` | TS has no integer type; `minimum` is lost |
| `type: string, format: date-time` | `string` | Not a `Date` by default, since JSON has no date type |
| `enum: [draft, active]` | `"draft" \| "active"` | Literal union |
| Field listed in `required` | `name: string` | Required |
| Field not in `required` | `description?: ...` | May be absent |
| `type: [string, 'null']` | `string \| null` | May be null |
| `$ref: '#/components/schemas/X'` | `components["schemas"]["X"]` | Referenced, not copied |

Note the last column: constraints like `maxLength`, `minimum` and `format` **can't be expressed** as TypeScript types. They are only checked if a validator runs at runtime.
:::

```ts
// client/src/api/schema.d.ts (generated, simplified excerpt; never edit by hand)
export interface paths {
  '/products/{id}': {
    get: operations['getProduct']
  }
  '/products': {
    post: operations['createProduct']
  }
}

export interface components {
  schemas: {
    Product: {
      id: string
      name: string
      priceCents: number
      description?: string | null
      createdAt: string
    }
    CreateProduct: { name: string; priceCents: number }
    Problem: { code: string; message: string }
  }
}

export interface operations {
  getProduct: {
    parameters: { path: { id: string } }
    responses: {
      200: { content: { 'application/json': components['schemas']['Product'] } }
      404: { content: { 'application/json': components['schemas']['Problem'] } }
    }
  }
  // createProduct: similar, with requestBody and 201 / 400 responses
}
```

:::vi
## 5. Client có kiểu hoạt động thế nào

Type thô như trên chưa tiện dùng. Một client nhỏ như `openapi-fetch` nhận `paths` làm tham số generic và dùng nó để kiểm tra mọi lời gọi. Xét lời gọi `api.GET('/products/{id}', { params: { path: { id } } })`, có hai việc xảy ra ở hai thời điểm khác nhau.

**Lúc compile (trong đầu TypeScript):**
1. Tham số đầu tiên bị giới hạn là một key của `paths` có method `get`. Gõ sai `'/product/{id}'` là lỗi ngay.
2. TypeScript tra `paths['/products/{id}']['get']`, lấy ra `parameters.path`, và yêu cầu object `params.path` phải có `id: string`.
3. Nó tra `responses`, gom các status 2xx thành type của `data` (ở đây là `Product`), và các status lỗi thành type của `error` (ở đây là `Problem`).

**Lúc chạy (trong trình duyệt):**
1. Thay `{id}` trong đường dẫn bằng giá trị thật (có encode), ghép với `baseUrl`, nối query string nếu có.
2. Gọi `fetch` với method, header và body đã serialize thành JSON.
3. Đọc response. Nếu `response.ok` thì parse body vào `data`; ngược lại parse vào `error`.
4. Trả về `{ data, error, response }`.

Bước 3 lúc chạy **không kiểm tra** body có đúng là `Product` hay không. Nó tin vào spec. Đây là lý do mục 6 quan trọng.

Sơ đồ dưới đây là vòng phản hồi khi backend đổi hợp đồng: thay đổi đi từ spec, qua bước sinh type, tới lỗi compile ở frontend, **trước khi** bất kỳ ai deploy.
:::
:::en
## 5. How a typed client works

Raw types like the above aren't convenient yet. A small client such as `openapi-fetch` takes `paths` as a generic parameter and uses it to check every call. Consider `api.GET('/products/{id}', { params: { path: { id } } })`: two things happen at two different times.

**At compile time (inside TypeScript):**
1. The first argument is constrained to a key of `paths` that has a `get` method. Typing `'/product/{id}'` is an immediate error.
2. TypeScript looks up `paths['/products/{id}']['get']`, takes `parameters.path`, and requires `params.path` to contain `id: string`.
3. It looks up `responses`, merges the 2xx statuses into the type of `data` (here `Product`) and the error statuses into the type of `error` (here `Problem`).

**At runtime (in the browser):**
1. Replace `{id}` in the path with the real value (encoded), join it with `baseUrl`, append the query string if any.
2. Call `fetch` with the method, headers and a JSON-serialized body.
3. Read the response. If `response.ok`, parse the body into `data`; otherwise into `error`.
4. Return `{ data, error, response }`.

Runtime step 3 **doesn't check** that the body really is a `Product`. It trusts the spec. That's why section 6 matters.

The diagram below is the feedback loop when the backend changes the contract: the change flows from the spec, through codegen, to a compile error on the frontend, **before** anyone deploys.
:::

```mermaid
sequenceDiagram
    participant BE as Backend dev
    participant Spec as openapi.yaml
    participant Gen as openapi-typescript
    participant TS as tsc on frontend
    participant CI as CI pipeline
    BE->>Spec: rename name to fullName
    Spec->>Gen: npm run gen api
    Gen->>TS: new schema.d.ts
    TS-->>BE: error, product.name does not exist
    Note over BE,TS: frontend is fixed in the same PR
    BE->>CI: open pull request
    CI->>CI: regenerate types and fail if the diff is not committed
    CI->>CI: oasdiff against main flags the breaking change
```

```json
{
  "scripts": {
    "gen:api": "openapi-typescript ../api/openapi.yaml -o src/api/schema.d.ts"
  }
}
```

```ts
// client/src/api/client.ts
import createClient from 'openapi-fetch'
import type { paths, components } from './schema' // generated, never edited by hand

export type Product = components['schemas']['Product']

export const api = createClient<paths>({ baseUrl: import.meta.env.VITE_API_URL })

// usage: path, params and response are all type-checked against the spec
export async function loadProduct(id: string) {
  const { data, error } = await api.GET('/products/{id}', { params: { path: { id } } })
  if (error) throw new Error(error.message) // error is typed as Problem
  return data // typed as Product
}

// api.POST('/products', { body: { name: 'Pen' } })
// ❌ TypeScript error: property 'priceCents' is missing
```

:::vi
Một số công cụ khác (ví dụ OpenAPI Generator, Orval) sinh cả hàm gọi API, hook cho React Query, thậm chí schema Zod để validate response lúc chạy. Cách chọn: càng sinh nhiều code thì càng ít việc tay, nhưng càng phụ thuộc vào phong cách của công cụ. Cách "chỉ sinh type + client mỏng" giữ output nhỏ và dễ hiểu.
:::
:::en
Other tools (e.g. OpenAPI Generator, Orval) also generate API functions, React Query hooks, even Zod schemas to validate responses at runtime. The trade-off: the more code is generated, the less manual work, but the more you depend on the tool's style. "Types only plus a thin client" keeps the output small and easy to understand.
:::

:::vi
## 6. Phía backend: buộc code tuân theo hợp đồng

Hợp đồng chỉ có giá trị khi server **thật sự tuân theo**. Có ba lớp kiểm tra, từ lúc chạy tới lúc build.

**Lớp 1: middleware validate request theo spec** (ví dụ `express-openapi-validator` cho Express). Khi khởi động, nó đọc spec và chuẩn bị (compile) các schema thành hàm kiểm tra. Với mỗi request:
1. **Tìm operation khớp**: so method và URL với các mẫu trong `paths`. `/products/7f3c...` khớp mẫu `/products/{id}`, rút ra `id`. Không khớp mẫu nào thì trả `404` (hoặc `405` nếu sai method), tùy cấu hình.
2. **Kiểm tra tham số**: `id` có đúng `format: uuid` không, query có đủ trường bắt buộc không. Tham số query và path luôn đến dưới dạng string, nên validator có thể **ép kiểu** theo schema (`"20"` thành `20`) trước khi kiểm tra.
3. **Kiểm tra `Content-Type` và body** theo schema của `requestBody`.
4. **Kiểm tra bảo mật** (tùy chọn): operation có `security` thì header `Authorization` phải có mặt. Việc xác minh token vẫn do code của bạn làm.
5. Sai ở bất kỳ bước nào: trả `400` kèm danh sách lỗi, **handler không bao giờ chạy**. Đúng hết: gọi `next()`.

Một số validator còn có thể kiểm tra cả **response** trước khi gửi đi. Bật ở môi trường dev và test rất có ích (bắt lỗi server trả sai hợp đồng ngay khi viết code), còn ở production thì cân nhắc vì tốn CPU cho mỗi response.

**Lớp 2: sinh spec từ chính schema validate (code-first).** Cùng một schema Zod vừa dùng để `parse(req.body)`, vừa được chuyển thành OpenAPI. Không thể lệch vì chỉ có một nguồn.

**Lớp 3: kiểm tra trong CI.** Contract test gọi API thật và kiểm tra response khớp schema; công cụ so sánh spec (ví dụ `oasdiff`) báo lỗi nếu nhánh hiện tại xóa trường, đổi kiểu, hay thêm trường bắt buộc vào request so với `main`.

Sơ đồ dưới đây theo một request sai đi qua validator.
:::
:::en
## 6. The backend side: forcing the code to follow the contract

A contract is only worth something if the server **actually follows it**. There are three layers of checks, from runtime to build time.

**Layer 1: middleware that validates requests against the spec** (e.g. `express-openapi-validator` for Express). At startup it reads the spec and prepares (compiles) the schemas into check functions. For each request:
1. **Find the matching operation**: compare the method and URL to the patterns in `paths`. `/products/7f3c...` matches `/products/{id}` and extracts `id`. If nothing matches, it returns `404` (or `405` for a wrong method), depending on configuration.
2. **Check parameters**: is `id` really `format: uuid`, does the query have all required fields. Query and path parameters always arrive as strings, so the validator can **coerce** them per the schema (`"20"` to `20`) before checking.
3. **Check `Content-Type` and the body** against the `requestBody` schema.
4. **Check security** (optional): if the operation has `security`, the `Authorization` header must be present. Verifying the token is still your code's job.
5. If any step fails: return `400` with a list of errors, and **the handler never runs**. If all pass: call `next()`.

Some validators can also check **responses** before they're sent. Turning that on in dev and test is very useful (it catches a server breaking the contract as soon as you write the code); in production, weigh it carefully, since it costs CPU on every response.

**Layer 2: generate the spec from the validation schema itself (code-first).** The same Zod schema is used for `parse(req.body)` and converted into OpenAPI. They can't drift, because there's only one source.

**Layer 3: checks in CI.** Contract tests call the real API and check responses against the schema; a spec diff tool (e.g. `oasdiff`) fails the build if the current branch removes a field, changes a type, or adds a required request field compared with `main`.

The diagram below follows an invalid request through the validator.
:::

```mermaid
sequenceDiagram
    participant C as Client
    participant V as OpenAPI validator middleware
    participant H as Route handler
    participant DB as Database
    C->>V: POST /products with body name Pen
    V->>V: match path and method to createProduct
    V->>V: check body against CreateProduct schema
    V-->>C: 400 Problem, priceCents is required
    Note over V,H: the handler never runs
    C->>V: POST /products with name Pen and priceCents 150
    V->>H: next, body is valid
    H->>DB: INSERT product
    DB-->>H: new row
    H-->>C: 201 Product
```

```ts
// server/src/modules/products/products.schema.ts (code-first: one schema, two uses)
import { z } from 'zod'
import { extendZodWithOpenApi, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'

extendZodWithOpenApi(z)
export const registry = new OpenAPIRegistry()

export const CreateProduct = z.object({
  name: z.string().min(1).max(120),
  priceCents: z.number().int().min(0),
}).openapi('CreateProduct')

export const Product = CreateProduct.extend({
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
}).openapi('Product')

registry.registerPath({
  method: 'post',
  path: '/products',
  request: { body: { content: { 'application/json': { schema: CreateProduct } } } },
  responses: { 201: { description: 'Created', content: { 'application/json': { schema: Product } } } },
})
// a build script turns `registry` into openapi.json; the route handler uses CreateProduct.parse(req.body)
```

:::vi
## 7. Design-first hay code-first

Hai cách khác nhau ở chỗ **cái gì là nguồn gốc**, và vì vậy khác nhau ở thứ tự công việc.

**Design-first (contract-first)**: viết file OpenAPI **trước**, review cùng frontend và mobile, rồi mới cài đặt.
1. Viết spec, mở pull request, các bên dùng API góp ý tên trường, status code.
2. Merge spec. Frontend sinh type và chạy mock server từ spec, bắt đầu làm UI ngay.
3. Backend cài đặt, middleware validate theo spec (lớp 1) và contract test bảo đảm code khớp spec.
- Ưu: thống nhất sớm, làm song song, buộc nghĩ kỹ thiết kế API trước khi bị cuốn vào chi tiết cài đặt.
- Nhược: có hai thứ phải giữ khớp (spec và code), nên bắt buộc có validator hoặc contract test.

**Code-first**: viết code backend, rồi **sinh** OpenAPI từ code (decorator của NestJS, schema Zod như ví dụ trên, FastAPI ở Python tự sinh...).
- Ưu: spec luôn phản ánh code thật, ít trùng lặp.
- Nhược: thiết kế API dễ bị quyết định bởi chi tiết cài đặt; frontend phải chờ backend có code mới có spec, trừ khi backend viết schema và route rỗng trước.

Cả hai đều ổn nếu có một điều kiện: **spec được sinh hoặc kiểm tra tự động trong CI**, không phải file viết tay để "cho có". Sơ đồ bên dưới so sánh hai luồng.

**Mock server** đáng nói thêm: công cụ như Prism đọc spec, và với mỗi request trả về `example` khai báo trong spec, hoặc dữ liệu giả sinh theo schema. Nó cũng có thể validate request của frontend theo spec, nên frontend phát hiện mình gửi sai trước khi có backend thật.
:::
:::en
## 7. Design-first or code-first

The two approaches differ in **what the source is**, and therefore in the order of work.

**Design-first (contract-first)**: write the OpenAPI file **first**, review it with frontend and mobile, then implement.
1. Write the spec, open a pull request, API consumers comment on field names and status codes.
2. Merge the spec. The frontend generates types and runs a mock server from it, and starts building the UI right away.
3. The backend implements it; validator middleware (layer 1) and contract tests ensure the code matches the spec.
- Pros: early agreement, parallel work, and you think about API design before getting lost in implementation details.
- Cons: there are two things to keep in sync (spec and code), so a validator or contract tests are mandatory.

**Code-first**: write backend code, then **generate** OpenAPI from it (NestJS decorators, Zod schemas as above, FastAPI in Python generates it automatically...).
- Pros: the spec always reflects the real code, with little duplication.
- Cons: API design tends to be dictated by implementation details; the frontend waits for backend code before there's a spec, unless the backend writes schemas and empty routes first.

Both are fine under one condition: **the spec is generated or checked automatically in CI**, not a hand-written file kept "for show". The diagram below compares the two flows.

**Mock servers** deserve a mention: a tool like Prism reads the spec and, for each request, returns the `example` declared in the spec, or fake data generated from the schema. It can also validate the frontend's requests against the spec, so the frontend learns it's sending the wrong thing before a real backend exists.
:::

```mermaid
flowchart TD
    subgraph DF["Design-first"]
        A1["Write openapi.yaml"] --> A2["Review with FE and mobile"]
        A2 --> A3["Generate FE types + run mock server"]
        A2 --> A4["Implement backend"]
        A4 --> A5["Validator + contract tests check code vs spec"]
    end
    subgraph CF["Code-first"]
        B1["Write Zod schemas and routes"] --> B2["Build step emits openapi.json"]
        B2 --> B3["Generate FE types"]
        B1 --> B4["Same schemas validate requests"]
    end
```

:::vi
## 8. Thay đổi hợp đồng mà không làm vỡ client

Khi API đã có người dùng, phải nhớ rằng **client cũ vẫn đang chạy**: tab trình duyệt mở từ hôm qua còn giữ bundle JavaScript cũ, app mobile đã cài thì người dùng có thể vài tháng không cập nhật. Server mới phải phục vụ được cả client cũ. Vì vậy câu hỏi luôn là: "client viết theo spec cũ có còn chạy đúng với server mới không?"

| Thay đổi | An toàn? | Vì sao |
|---|---|---|
| Thêm endpoint mới | ✅ | Client cũ không gọi nó |
| Thêm trường vào response | ✅ | Client cũ bỏ qua trường lạ (nếu viết đúng, xem dưới) |
| Thêm trường **không bắt buộc** vào request | ✅ | Client cũ không gửi, server dùng giá trị mặc định |
| Thêm trường **bắt buộc** vào request | ❌ | Client cũ không gửi, nhận `400` |
| Xóa hoặc đổi tên trường trong response | ❌ | Client cũ đọc ra `undefined` |
| Đổi kiểu dữ liệu (number thành string) | ❌ | Phép tính và so sánh ở client sai lặng lẽ |
| Thêm giá trị mới vào enum trong response | ⚠️ | `switch` không có nhánh mặc định sẽ bỏ sót |
| Đổi ý nghĩa status code | ❌ | Logic xử lý lỗi ở client đi sai nhánh |

Quy tắc ngầm phía client là **tolerant reader**: chỉ đọc trường mình cần, bỏ qua trường lạ, luôn có nhánh mặc định cho enum. Nếu client validate response quá chặt (ví dụ schema từ chối mọi trường thừa), thì đến cả "thêm trường" cũng thành breaking change.

**Đi qua một ví dụ: đổi `name` thành `fullName`** theo kiểu expand–contract (mở rộng rồi thu hẹp). Bảng dưới là trạng thái sau từng giai đoạn:

| Giai đoạn | Server trả về | Spec | Client web | App mobile bản cũ |
|---|---|---|---|---|
| 0. Ban đầu | `name` | `name` | đọc `name` | đọc `name` ✅ |
| 1. Expand | `name` + `fullName` | thêm `fullName`, `name` đánh dấu `deprecated: true` | vẫn đọc `name` ✅ | đọc `name` ✅ |
| 2. Migrate | `name` + `fullName` | như trên | deploy bản đọc `fullName` ✅ | đọc `name` ✅ |
| 3. Đợi | `name` + `fullName` | như trên | ✅ | theo dõi log/metric xem còn bản cũ gọi không |
| 4. Contract | chỉ `fullName` | xóa `name` | ✅ | chỉ an toàn khi bản cũ đã hết hoặc bị buộc cập nhật |

Ở mọi thời điểm, mỗi client đang chạy đều nhận được trường nó cần. Nếu thay đổi quá lớn để làm kiểu này, ra phiên bản API mới (xem [versioning API](#/backend/middle/api-versioning)).
:::
:::en
## 8. Changing the contract without breaking clients

Once an API has users, remember that **old clients are still running**: a browser tab opened yesterday still holds the old JavaScript bundle, and users may not update an installed mobile app for months. The new server must serve old clients too. So the question is always: "does a client written against the old spec still work correctly with the new server?"

| Change | Safe? | Why |
|---|---|---|
| Add a new endpoint | ✅ | Old clients don't call it |
| Add a field to a response | ✅ | Old clients ignore unknown fields (if written properly, see below) |
| Add an **optional** request field | ✅ | Old clients don't send it; the server uses a default |
| Add a **required** request field | ❌ | Old clients don't send it and get `400` |
| Remove or rename a response field | ❌ | Old clients read `undefined` |
| Change a data type (number to string) | ❌ | Arithmetic and comparisons on the client silently go wrong |
| Add a new enum value to a response | ⚠️ | A `switch` with no default branch misses it |
| Change what a status code means | ❌ | Client error handling takes the wrong branch |

The implicit rule on the client side is the **tolerant reader**: read only the fields you need, ignore unknown ones, always have a default branch for enums. If a client validates responses too strictly (e.g. a schema that rejects any extra field), then even "add a field" becomes a breaking change.

**Walking through an example: renaming `name` to `fullName`** with expand–contract. The table shows the state after each phase:

| Phase | Server returns | Spec | Web client | Old mobile build |
|---|---|---|---|---|
| 0. Start | `name` | `name` | reads `name` | reads `name` ✅ |
| 1. Expand | `name` + `fullName` | adds `fullName`, marks `name` as `deprecated: true` | still reads `name` ✅ | reads `name` ✅ |
| 2. Migrate | `name` + `fullName` | same | ships a build reading `fullName` ✅ | reads `name` ✅ |
| 3. Wait | `name` + `fullName` | same | ✅ | watch logs/metrics for old builds still calling |
| 4. Contract | only `fullName` | removes `name` | ✅ | safe only once old builds are gone or forced to update |

At every point, every running client gets the field it needs. If the change is too big for this, release a new API version (see [API versioning](#/backend/middle/api-versioning)).
:::

```mermaid
stateDiagram-v2
    [*] --> Original: server sends name
    Original --> Expand: add fullName, deprecate name
    Expand --> Migrate: clients switch to fullName
    Migrate --> Wait: monitor old clients
    Wait --> Contract: no traffic reads name
    Wait --> Wait: old app versions still active
    Contract --> [*]: name removed from spec and server
```

:::vi
## 9. Quy ước chung cũng là hợp đồng

Nhiều lỗi lệch không nằm ở tên trường mà ở **cách hiểu giá trị**. Những quy ước dưới đây nên được ghi trong spec (dùng `description`, `format`, schema dùng chung) chứ không để mỗi người tự đoán:

- **Định dạng lỗi thống nhất** cho mọi endpoint, ví dụ `{ code, message, details }` hoặc chuẩn **Problem Details (RFC 9457)**. Có một định dạng thì frontend viết một hàm xử lý lỗi dùng chung, và `code` ổn định giúp hiển thị thông báo theo ngôn ngữ. Xem [xử lý lỗi end-to-end](#/fullstack/junior/error-handling-e2e).
- **Ngày giờ**: chuỗi ISO 8601 kèm múi giờ, ví dụ `2026-03-01T08:30:00Z`. Chuỗi không có múi giờ sẽ bị trình duyệt hiểu theo giờ máy người dùng, lệch vài tiếng tùy nơi.
- **Tiền**: số nguyên theo đơn vị nhỏ nhất (`priceCents: 1999`) kèm mã tiền tệ. Số thực dấu phẩy động không biểu diễn chính xác được nhiều số thập phân, nên cộng dồn sẽ sai lệch.
- **ID**: kiểu gì (UUID, số), và nếu là số lớn thì gửi dạng string, vì số nguyên lớn hơn `Number.MAX_SAFE_INTEGER` bị JavaScript làm tròn khi parse JSON.
- **Cách đặt tên**: `camelCase` hay `snake_case`, thống nhất cho cả API.
- **Phân trang**: cấu trúc chung cho mọi danh sách (xem [phân trang end-to-end](#/fullstack/junior/pagination-e2e)).
- **Null và vắng mặt**: quy ước rõ trường nào có thể vắng, trường nào luôn có nhưng có thể `null`, vì phía TypeScript đây là hai type khác nhau.
:::
:::en
## 9. Shared conventions are part of the contract

Many mismatches aren't about field names but about **how values are interpreted**. These conventions should be written into the spec (via `description`, `format`, shared schemas) rather than left to guesswork:

- **One error format** for every endpoint, e.g. `{ code, message, details }` or the **Problem Details (RFC 9457)** standard. One format means the frontend writes one shared error handler, and a stable `code` lets it show localized messages. See [end-to-end error handling](#/fullstack/junior/error-handling-e2e).
- **Dates**: ISO 8601 strings with a time zone, e.g. `2026-03-01T08:30:00Z`. A string without a zone is interpreted in the user's local time, off by hours depending on where they are.
- **Money**: integers in the smallest unit (`priceCents: 1999`) plus a currency code. Floating-point numbers can't represent many decimals exactly, so totals drift.
- **IDs**: which type (UUID, number), and send large numbers as strings, because integers above `Number.MAX_SAFE_INTEGER` get rounded by JavaScript when JSON is parsed.
- **Naming**: `camelCase` or `snake_case`, consistent across the API.
- **Pagination**: one structure for every list (see [pagination end to end](#/fullstack/junior/pagination-e2e)).
- **Null vs absent**: be explicit about which fields may be missing and which are always present but may be `null`, because on the TypeScript side these are different types.
:::

:::vi
## 10. Lỗi hay gặp

- **Viết tay type ở frontend** và tin rằng nó khớp server; dùng `as Product` để ép kiểu dữ liệu từ API. `as` chỉ tắt cảnh báo của compiler, không kiểm tra gì.
- **Spec viết một lần rồi bỏ**: không ai cập nhật, tài liệu nói một đằng, code làm một nẻo. Không có bước CI nào thì spec chắc chắn sẽ lệch.
- **Sửa file sinh tự động bằng tay**: lần sinh sau mất hết. Đánh dấu file là generated, và để CI kiểm tra file đã commit trùng với kết quả sinh lại.
- **Chỉ mô tả response thành công**: frontend không có type cho lỗi, phải đoán.
- **Nhầm "không bắt buộc" với "nullable"**: spec nói trường có thể vắng, server lại trả `null`, hoặc ngược lại; type sinh ra sai và code kiểm tra `=== undefined` bỏ sót.
- **Đổi tên trường trong response không qua giai đoạn chuyển tiếp**, quên rằng bundle cũ và app mobile cũ vẫn đang chạy.
- **Mỗi endpoint trả lỗi một kiểu**: chỗ `{ error }`, chỗ `{ message }`, chỗ trả text thuần.
- **Dùng số thực cho tiền, trả ngày giờ không có múi giờ, gửi ID số lớn dạng number.**
- **Tin rằng type sinh ra bảo vệ lúc chạy**: nó chỉ bảo vệ lúc compile. Muốn kiểm tra dữ liệu thật thì cần validator ở server, contract test, hoặc validate response ở frontend tại ranh giới quan trọng.
:::
:::en
## 10. Common mistakes

- **Hand-writing frontend types** and trusting they match the server; using `as Product` to cast API data. `as` only silences the compiler; it checks nothing.
- **Writing the spec once and abandoning it**: nobody updates it, the docs say one thing and the code does another. Without a CI step, the spec will drift.
- **Editing generated files by hand**: the next generation wipes it out. Mark the file as generated, and have CI check that the committed file equals a fresh generation.
- **Describing only the success response**: the frontend has no types for errors and has to guess.
- **Confusing "optional" with "nullable"**: the spec says a field may be absent but the server returns `null`, or vice versa; the generated type is wrong and code checking `=== undefined` misses it.
- **Renaming a response field without a transition period**, forgetting that old bundles and old mobile apps are still running.
- **A different error shape per endpoint**: `{ error }` here, `{ message }` there, plain text elsewhere.
- **Floats for money, dates without a time zone, large numeric IDs sent as numbers.**
- **Believing generated types protect you at runtime**: they only protect you at compile time. Checking real data needs a server-side validator, contract tests, or response validation on the frontend at important boundaries.
:::

:::vi
## 11. Câu hỏi phỏng vấn
:::
:::en
## 11. Interview questions
:::

<details>
<summary>Q1. OpenAPI là gì và mang lại lợi ích gì cho team fullstack? / What is OpenAPI and how does it help a fullstack team?</summary>

:::vi
OpenAPI là chuẩn mô tả REST API bằng YAML hoặc JSON: endpoint, tham số, body, response theo từng status code, schema dữ liệu theo JSON Schema và cách xác thực. Vì máy đọc được nên từ một file có thể sinh tài liệu tương tác, sinh type và client TypeScript cho frontend, chạy mock server để frontend làm song song, validate request ở server và phát hiện breaking change trong CI. Lợi ích lớn nhất là frontend và backend có một nguồn sự thật chung, và lệch hợp đồng bị bắt lúc compile hoặc lúc review thay vì ở production.
:::
:::en
OpenAPI is a standard for describing REST APIs in YAML or JSON: endpoints, parameters, bodies, responses per status code, data schemas in JSON Schema, and authentication. Because it's machine-readable, one file can generate interactive docs, TypeScript types and a client for the frontend, a mock server so the frontend can work in parallel, server-side request validation, and breaking-change detection in CI. The biggest win is that frontend and backend share one source of truth, and contract drift is caught at compile or review time instead of in production.
:::

</details>

<details>
<summary>Q2. Type sinh từ OpenAPI có đảm bảo dữ liệu runtime đúng không? / Do types generated from OpenAPI guarantee correct data at runtime?</summary>

:::vi
Không. Công cụ như `openapi-typescript` đọc spec, giải quyết `$ref` và ánh xạ JSON Schema sang type TypeScript, ghi ra file `.d.ts`. Type đó bị xóa khi compile, nên nó chỉ đảm bảo code frontend dùng đúng theo spec. Nó không đảm bảo server thật trả đúng spec, và cũng mất các ràng buộc như `maxLength` hay `format`. Để có đảm bảo lúc chạy, cần validator ở server theo spec (cả request và, ở dev/test, cả response), contract test trong CI, và nếu cần thì validate response ở frontend bằng schema như Zod tại các ranh giới quan trọng.
:::
:::en
No. A tool like `openapi-typescript` reads the spec, resolves `$ref`s, maps JSON Schema to TypeScript types and writes a `.d.ts` file. Those types are erased at compile time, so they only guarantee that frontend code uses the API as the spec says. They don't guarantee the real server returns what the spec says, and constraints like `maxLength` or `format` are lost. For runtime guarantees you need a server-side validator against the spec (for requests, and in dev/test for responses too), contract tests in CI, and if needed response validation on the frontend with a schema such as Zod at important boundaries.
:::

</details>

<details>
<summary>Q3. Design-first và code-first khác nhau thế nào? / Design-first vs code-first?</summary>

:::vi
Khác nhau ở nguồn gốc. Design-first viết spec trước, review với các bên dùng API rồi mới cài đặt; frontend sinh type và chạy mock server từ spec để làm song song. Hợp khi nhiều team hoặc nhiều client phụ thuộc vào API, nhưng phải có validator hoặc contract test để code không lệch spec. Code-first viết code trước rồi sinh spec từ code hoặc từ schema validation; spec luôn khớp code thật, ít trùng lặp, hợp với team nhỏ làm cả hai phía, nhưng thiết kế API dễ bị chi tiết cài đặt chi phối. Dù cách nào, spec phải được sinh hoặc kiểm tra tự động trong CI.
:::
:::en
They differ in what the source is. Design-first writes the spec first, reviews it with API consumers, then implements; the frontend generates types and runs a mock server from the spec to work in parallel. It suits APIs that several teams or clients depend on, but you need a validator or contract tests so the code doesn't drift from the spec. Code-first writes the code first and generates the spec from code or validation schemas; the spec always matches the real code with little duplication, which suits a small team owning both sides, but implementation details tend to drive the API design. Either way, the spec must be generated or checked automatically in CI.
:::

</details>

<details>
<summary>Q4. Backend cần đổi tên một trường trong response. Bạn làm thế nào để không vỡ frontend? / The backend needs to rename a response field. How do you avoid breaking the frontend?</summary>

:::vi
Tôi dùng expand–contract chứ không đổi một lần. Bước một, server trả cả trường cũ và trường mới, spec đánh dấu trường cũ `deprecated`. Bước hai, cập nhật frontend và các client khác sang trường mới, deploy. Bước ba, theo dõi log hoặc metric xem còn client nào đọc trường cũ, đặc biệt app mobile vì người dùng có thể không cập nhật, và tab trình duyệt cũ còn giữ bundle cũ. Cuối cùng mới xóa trường cũ. Nếu thay đổi quá lớn thì ra phiên bản API mới. CI có bước so sánh spec với `main` để chặn breaking change vô tình.
:::
:::en
I use expand–contract rather than a one-shot rename. Step one: the server returns both the old and new fields, and the spec marks the old one `deprecated`. Step two: update the frontend and other clients to the new field and deploy. Step three: watch logs or metrics for clients still reading the old field, especially mobile apps, since users may not update, and old browser tabs still holding the old bundle. Only then remove the old field. If the change is too large, release a new API version. CI diffs the spec against `main` to block accidental breaking changes.
:::

</details>

<details>
<summary>Q5. Thêm giá trị mới vào một enum trong response có phải breaking change không? / Is adding a new enum value to a response a breaking change?</summary>

:::vi
Có thể có. Về mặt schema đó là thay đổi mở rộng, nhưng type sinh ra ở client cũ là một union đóng, ví dụ `"draft" | "active"`. Code dùng `switch` không có nhánh mặc định sẽ bỏ sót giá trị mới, còn client validate chặt sẽ từ chối cả response. Vì vậy tôi coi đây là thay đổi cần cảnh báo: thông báo trước cho các client, và khuyến khích client luôn xử lý giá trị không biết, ví dụ hiển thị "Khác". Ngược lại, thêm giá trị enum vào **request** thì an toàn với client cũ, vì họ chỉ không dùng nó.
:::
:::en
It can be. In schema terms it's an additive change, but the type generated in old clients is a closed union, e.g. `"draft" | "active"`. A `switch` with no default branch will miss the new value, and a strictly validating client will reject the whole response. So I treat it as a change that needs a warning: announce it to clients in advance and encourage them to always handle unknown values, e.g. show "Other". By contrast, adding an enum value to a **request** is safe for old clients, since they simply don't use it.
:::

</details>

<details>
<summary>Q6. Vì sao không nên viết tay type TypeScript cho dữ liệu API ở frontend? / Why shouldn't you hand-write TypeScript types for API data on the frontend?</summary>

:::vi
Vì type viết tay chỉ là giả định không liên kết với server. TypeScript không kiểm tra lúc chạy, nên khi backend thay đổi, type vẫn "đúng" trong khi dữ liệu thật đã khác, và lỗi chỉ lộ ra ở runtime dưới dạng `undefined` giữa giao diện. Tốt hơn là sinh type từ một nguồn sự thật như spec OpenAPI hoặc schema dùng chung, và chạy bước sinh trong CI, để khi hợp đồng đổi thì compiler báo lỗi ngay ở đúng chỗ dùng.
:::
:::en
Because a hand-written type is an assumption with no link to the server. TypeScript doesn't check at runtime, so when the backend changes, the type is still "correct" while the real data differs, and the bug only shows up at runtime as `undefined` in the middle of the UI. It's better to generate types from a source of truth like an OpenAPI spec or shared schema, and run generation in CI, so when the contract changes the compiler flags every affected call site.
:::

</details>

:::vi
## 12. Tóm tắt

- Hợp đồng API là thỏa thuận **máy đọc được** về endpoint, dữ liệu, status code, lỗi, xác thực và quy ước giữa FE và BE.
- OpenAPI mô tả REST bằng `paths` (operation theo method, response theo status code) và `components.schemas` (JSON Schema, tham chiếu bằng `$ref`).
- Công cụ sinh code parse spec, giải quyết `$ref`, ánh xạ JSON Schema sang type; client có kiểu kiểm tra path, params và response lúc compile, nhưng **không kiểm tra lúc chạy**.
- Backend giữ đúng hợp đồng bằng validator theo spec, schema dùng chung (code-first), contract test và so sánh spec trong CI.
- Design-first hay code-first đều được, miễn spec được sinh hoặc kiểm tra tự động.
- Client cũ luôn còn chạy: thay đổi theo hướng mở rộng, đổi tên hay xóa trường theo expand–contract hoặc phiên bản mới; client đọc theo kiểu tolerant reader.
- Thống nhất định dạng lỗi, ngày giờ có múi giờ, tiền bằng số nguyên, ID lớn dạng string, quy ước null và phân trang ngay trong hợp đồng.
:::
:::en
## 12. Summary

- An API contract is a **machine-readable** agreement on endpoints, data, status codes, errors, auth and conventions between FE and BE.
- OpenAPI describes REST with `paths` (operations per method, responses per status code) and `components.schemas` (JSON Schema, referenced via `$ref`).
- Code generators parse the spec, resolve `$ref`s and map JSON Schema to types; a typed client checks paths, params and responses at compile time, but **doesn't check at runtime**.
- The backend stays true to the contract via a spec validator, shared schemas (code-first), contract tests and spec diffs in CI.
- Design-first or code-first both work, as long as the spec is generated or checked automatically.
- Old clients are always still running: make additive changes, rename or remove fields via expand–contract or a new version; clients read as tolerant readers.
- Agree on the error format, dates with time zones, money as integers, large IDs as strings, null conventions and pagination in the contract itself.
:::
