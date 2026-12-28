# Quy chuẩn viết bài / Authoring guide

Every article lives at `content/<track>/<level>/<slug>.md`, where the path matches an entry in `src/data/catalog.ts`.
**Reference article for the detailed standard (read it fully before writing): `content/frontend/junior/event-loop.md`.** Match its depth: mechanisms explained step by step, state tables, several diagrams.

## Format (enforced by `npm run check`)

- Frontmatter: `title_vi`, `title_en`, `summary_vi`, `summary_en`, `tags`. Quote any value containing `:`. Titles normally match the catalog titles.
- Theory is written in pairs: a `:::vi` block immediately followed by a `:::en` block with the same content. Section headings (`## 1. ...`) go **inside** the pair, in both languages.
- Code blocks, and tables whose cells are bilingual (`Tiếng Việt / English`) or language-neutral, go **outside** the pairs: they are shared. Comments inside code are in English.
- Interview questions: at least 4, each as
  ```
  <details>
  <summary>Q1. Câu hỏi tiếng Việt / English question</summary>

  :::vi
  ...
  :::
  :::en
  ...
  :::

  </details>
  ```
  The summary must contain ` / ` separating VI and EN. Code may go inside `<details>`.
- At least 4 numbered `## ` sections (detailed articles usually have 9–14); Vietnamese theory at least **12,000 characters** (typically 14,000–22,000).
- At least **2 Mermaid diagrams** (Lead: at least 1), as shared ```mermaid fences outside the pairs. Every diagram must parse (`npm run check` runs Mermaid's parser).
- Links to other topics: `[text](#/<track>/<level>/<slug>)`, only to topics that exist in the catalog.

## Diagrams (Mermaid)

- Use the diagram type that fits: `flowchart` (architecture, decision flow, algorithms), `sequenceDiagram` (request lifecycles, protocols, who-calls-whom over time), `stateDiagram-v2` (state machines, lifecycles), `erDiagram` (data models), `classDiagram` (object relationships), `gitGraph` where relevant.
- Each diagram must explain something the text describes: introduce it in the preceding paragraph and refer to it. No decorative diagrams.
- Labels are shared by both languages: write them in concise English technical terms (e.g. `"Client"`, `"Redis cache"`, `"queue job"`).
- Syntax safety: put labels containing spaces, parentheses, commas, slashes or symbols in double quotes (`A["setTimeout(cb, 0)"]`); avoid `;`, `#`, `{}` and unescaped quotes inside labels; in sequence diagrams keep message text plain (no colons after the first one, no semicolons); no HTML. Keep diagrams readable: roughly 4–15 nodes.

## "Detailed" means mechanisms, not padding

The user asked for theory explained in depth. For every core concept:
- Explain **how it works underneath**, step by step (numbered steps), down to the layer a candidate at that level should understand: what the runtime/database/browser/protocol actually does, in what order, and why it was designed that way.
- Walk through at least one concrete example with **intermediate state** (a table of state after each step, a timeline, or annotated output), the way event-loop.md tracks queue contents.
- Explain the **why** behind rules and best practices (what breaks otherwise), and the trade-offs between alternatives.
- Prefer depth over breadth: fewer concepts explained fully beats a long list of one-liners. Never pad with repetition or filler.

## Structure of an article

1. **Vấn đề / The problem**: why this exists, what goes wrong without it.
2. **Khái niệm cốt lõi / Core concepts**: precise definitions, how it works underneath.
3. **Ví dụ code / Code**: realistic, runnable-looking examples (JS/TS for frontend; for backend prefer TypeScript/Node.js and SQL, adding Java/Go/Python only where it genuinely helps).
4. **Thực tế / In practice**: trade-offs, when to use / not use, best practices.
5. **Lỗi hay gặp / Common mistakes**.
6. **Câu hỏi phỏng vấn / Interview questions**: 4–6 real questions asked at this level, with model answers a candidate could say out loud. Include at least one "predict the output" or "how would you…" scenario where it fits.
7. **Tóm tắt / Summary**: 5–7 bullets.

## Depth by level

- **Fresher**: build intuition, define everything, simple examples, the questions every interviewer asks.
- **Junior**: practical usage in real projects, common pitfalls, how the tool behaves.
- **Middle**: how it works underneath, performance, trade-offs between alternatives, debugging.
- **Senior**: design decisions at system scale, failure modes, trade-offs with numbers, migration paths.
- **Lead/Architect**: strategy, decision frameworks, organizational impact, real scenarios; code optional.

## Writing quality

- **Accuracy first.** No invented statistics, benchmarks, version numbers or API names. If unsure about a detail, leave it out or describe it generally. Mark version-specific behaviour (e.g. "từ React 19 / since React 19").
- Vietnamese must read naturally, written by a Vietnamese engineer: keep standard English technical terms (closure, index, cache, deploy…) rather than awkward translations; explain them the first time.
- English must be natural technical English, not a literal translation of the Vietnamese. Both versions carry the same information.
- Short paragraphs, concrete examples, explain *why*, not just *what*.
- Stay focused on the topic; link to sibling topics instead of re-explaining them.
- No emoji except ✅ ❌ ⚠️ in tables/code comments.
