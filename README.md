# IT Knowledge Hub

Kho kiến thức IT chia theo **ngành** (Frontend, Backend, Fullstack, Mobile, DevOps, Data, AI/ML, QA, Security, Embedded, Game, BA/PM, UI/UX, Nền tảng CS) và **cấp độ** (Fresher → Junior → Middle → Senior → Lead/Architect). Phần lý thuyết viết song ngữ Việt – Anh.

## Chạy

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # bản tĩnh trong dist/, deploy được lên GitHub Pages, Netlify, Vercel...
npm run check    # kiểm tra định dạng mọi bài viết (cặp VI/EN, câu hỏi, link nội bộ...)
npm run check -- --coverage frontend,backend   # xem chủ đề nào chưa có bài
```

## Cấu trúc

```
src/data/levels.ts     # 5 cấp độ và mô tả
src/data/catalog.ts    # toàn bộ ngành × cấp độ × chủ đề (bản đồ của project)
content/<ngành>/<cấp>/<slug>.md   # bài viết; có file là bài tự xuất hiện
```

Chủ đề có trong `catalog.ts` nhưng chưa có file `.md` sẽ hiện nhãn "Sắp có".

## Viết một bài mới

1. Tìm chủ đề trong `src/data/catalog.ts`, ví dụ `['kubernetes', ...]` ở `devops` → `middle`.
2. Tạo file `content/devops/middle/kubernetes.md` theo mẫu:

````markdown
---
title_vi: Kubernetes: pod, deployment, service
title_en: "Kubernetes: pods, deployments, services"
summary_vi: Một câu tóm tắt tiếng Việt.
summary_en: One-sentence English summary.
tags: kubernetes, devops, interview
---

:::vi
## 1. Tiêu đề phần

Lý thuyết tiếng Việt (Markdown đầy đủ: bảng, list, `code`...).
:::
:::en
## 1. Section title

English theory.
:::

```yaml
# Code, bảng số liệu, sơ đồ: để NGOÀI khối :::vi/:::en, dùng chung cho cả hai ngôn ngữ
apiVersion: apps/v1
kind: Deployment
```

<details>
<summary>Q1. Câu hỏi tiếng Việt / English question</summary>

:::vi
Câu trả lời tiếng Việt.
:::
:::en
English answer.
:::

</details>
````

Quy tắc:
- Mỗi khối `:::vi` phải đi liền với một khối `:::en`; trên web chúng hiện thành 2 cột ở chế độ **VI + EN**.
- Phần `<summary>` viết dạng `Tiếng Việt / English`; web tự hiện đúng nửa theo ngôn ngữ đang chọn.
- Giá trị frontmatter có dấu `:` thì bọc trong ngoặc kép.
- Cấu trúc gợi ý cho mỗi bài: vấn đề → khái niệm → ví dụ code → lỗi hay gặp → câu hỏi phỏng vấn → tóm tắt.

Quy chuẩn chất lượng chi tiết (cấu trúc bài, độ sâu theo cấp độ, văn phong): [`docs/AUTHORING.md`](docs/AUTHORING.md).

## Thêm ngành hoặc chủ đề

Sửa `src/data/catalog.ts`: thêm một object `Track` mới, hoặc thêm `[slug, 'Tiêu đề VI', 'English title']` vào cấp độ tương ứng.
