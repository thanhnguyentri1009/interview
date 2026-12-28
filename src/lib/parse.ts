/**
 * Article format (content/<track>/<level>/<slug>.md):
 *
 * ---
 * title_vi: ...
 * title_en: ...
 * summary_vi: ...
 * summary_en: ...
 * tags: js, interview
 * ---
 *
 * :::vi
 * Đoạn tiếng Việt (Markdown)
 * :::
 * :::en
 * English paragraph (Markdown)
 * :::
 *
 * Anything outside :::vi / :::en (code blocks, tables, diagrams) is shared by both languages.
 *
 * Collapsible blocks (e.g. interview answers), may contain everything above:
 * <details>
 * <summary>Câu hỏi tiếng Việt / English question</summary>
 * ...
 * </details>
 */

export type Segment =
  | { kind: 'shared'; md: string }
  | { kind: 'pair'; vi: string; en: string }
  | { kind: 'details'; summary: string; children: Segment[] }

export function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return { meta: {}, body: raw }
  const meta: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  return { meta, body: raw.slice(m[0].length) }
}

export function parseSegments(body: string): Segment[] {
  const out: Segment[] = []
  let shared: string[] = []
  let block: { lang: 'vi' | 'en'; lines: string[] } | null = null
  let inFence = false
  let pendingVi: string | null = null

  const flushShared = () => {
    const md = shared.join('\n').trim()
    if (md) out.push({ kind: 'shared', md })
    shared = []
  }
  const flushPendingVi = () => {
    if (pendingVi !== null) out.push({ kind: 'pair', vi: pendingVi, en: '' })
    pendingVi = null
  }

  const lines = body.split(/\r?\n/)
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence

    if (!inFence && !block && /^<details>\s*$/.test(line.trim())) {
      flushPendingVi()
      flushShared()
      let depth = 1
      let j = li + 1
      const inner: string[] = []
      for (; j < lines.length; j++) {
        const t = lines[j].trim()
        if (t === '<details>') depth++
        if (t === '</details>' && --depth === 0) break
        inner.push(lines[j])
      }
      let summary = ''
      const si = inner.findIndex((l) => l.trim())
      const sm = si >= 0 ? inner[si].trim().match(/^<summary>(.*)<\/summary>$/) : null
      if (sm) {
        summary = sm[1].trim()
        inner.splice(si, 1)
      }
      out.push({ kind: 'details', summary, children: parseSegments(inner.join('\n')) })
      li = j
      continue
    }

    if (!inFence && !block) {
      const open = line.match(/^:::(vi|en)\s*$/)
      if (open) {
        flushShared()
        block = { lang: open[1] as 'vi' | 'en', lines: [] }
        continue
      }
    } else if (!inFence && block && /^:::\s*$/.test(line)) {
      const md = block.lines.join('\n').trim()
      if (block.lang === 'vi') {
        flushPendingVi()
        pendingVi = md
      } else if (pendingVi !== null) {
        out.push({ kind: 'pair', vi: pendingVi, en: md })
        pendingVi = null
      } else {
        out.push({ kind: 'pair', vi: '', en: md })
      }
      block = null
      continue
    }

    if (block) block.lines.push(line)
    else {
      if (line.trim()) flushPendingVi()
      shared.push(line)
    }
  }
  // An unclosed :::vi/:::en block at the end: keep its content rather than dropping it
  if (block) {
    const md = block.lines.join('\n').trim()
    if (block.lang === 'vi') {
      flushPendingVi()
      pendingVi = md
    } else if (pendingVi !== null) {
      out.push({ kind: 'pair', vi: pendingVi, en: md })
      pendingVi = null
    } else out.push({ kind: 'pair', vi: '', en: md })
  }
  flushPendingVi()
  flushShared()
  return out
}
