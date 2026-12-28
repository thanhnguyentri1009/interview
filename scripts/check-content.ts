/**
 * Validate articles in content/.
 *   npm run check                      → check every article
 *   npm run check -- content/a/b/c.md  → check specific files
 *   npm run check -- --coverage frontend,backend → also list topics without an article
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseFrontmatter, parseSegments, type Segment } from '../src/lib/parse.ts'
import { TRACKS } from '../src/data/catalog.ts'
// @ts-ignore: plain ESM build, used only to validate diagram syntax
import mermaid from '../node_modules/mermaid/dist/mermaid.core.mjs'

const args = process.argv.slice(2)
const covIdx = args.indexOf('--coverage')
const coverage = covIdx >= 0 ? args.splice(covIdx, 2)[1]?.split(',') ?? [] : null

const topicKeys = new Set<string>()
for (const t of TRACKS) for (const [lvl, list] of Object.entries(t.topics)) for (const [slug] of list) topicKeys.add(`${t.id}/${lvl}/${slug}`)

function allFiles(dir = 'content'): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? allFiles(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : [],
  )
}

const files = args.length ? args : allFiles()
let problems = 0
/** Detailed-explanation standard (docs/AUTHORING.md): theory must go deep, not just define. */
const MIN_VI = 12000

for (const f of files) {
  const errs: string[] = []
  const warn: string[] = []
  const m = f.match(/content\/([^/]+)\/([^/]+)\/([^/]+)\.md$/)
  const key = m ? `${m[1]}/${m[2]}/${m[3]}` : ''
  if (!m || !topicKeys.has(key)) errs.push(`path does not match a topic in src/data/catalog.ts (${key || f})`)

  const raw = readFileSync(f, 'utf8')
  const { meta, body } = parseFrontmatter(raw)
  for (const k of ['title_vi', 'title_en', 'summary_vi', 'summary_en', 'tags']) if (!meta[k]) errs.push(`frontmatter missing ${k}`)
  if (((body.match(/^\s*```/gm) ?? []).length) % 2) errs.push('unbalanced ``` code fences')

  // Raw scan of :::vi / :::en / ::: markers (outside code fences): catches blocks that are never closed
  {
    let open: { lang: string; line: number } | null = null
    let fence = false
    body.split(/\r?\n/).forEach((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence
      if (fence) return
      const mOpen = line.match(/^:::(vi|en)\s*$/)
      if (mOpen) {
        if (open) errs.push(`line ~${i + 1}: :::${mOpen[1]} opened while :::${open.lang} from line ~${open.line} is still open`)
        open = { lang: mOpen[1], line: i + 1 }
      } else if (/^:::\s*$/.test(line)) {
        if (!open) errs.push(`line ~${i + 1}: closing ::: without an open block`)
        open = null
      } else if (open && /^<\/?details>\s*$/.test(line.trim())) {
        errs.push(`line ~${i + 1}: <details> boundary inside an open :::${open.lang} block (from line ~${open.line})`)
      }
    })
    if (open) errs.push(`:::${(open as { lang: string }).lang} opened at line ~${(open as { line: number }).line} is never closed`)
  }

  let vi = 0, en = 0, details = 0, h2 = 0, code = 0
  const walk = (ss: Segment[], inDetails = false) => {
    for (const s of ss) {
      if (s.kind === 'shared') {
        if (/^:::/m.test(s.md)) errs.push(`stray ::: marker near: ${JSON.stringify(s.md.slice(0, 60))}`)
        const prose = s.md.replace(/^(```|~~~)[\s\S]*?^\1/gm, '') // ignore # comments inside code blocks
        if (/^#{1,6} /m.test(prose) && !inDetails) warn.push(`heading outside a :::vi/:::en pair: ${JSON.stringify(prose.match(/^#{1,6} .*/m)?.[0])}`)
        code += (s.md.match(/^```/gm) ?? []).length / 2
      } else if (s.kind === 'pair') {
        if (!s.vi || !s.en) errs.push(`unpaired block (${s.vi ? 'vi' : 'en'} only): ${JSON.stringify((s.vi || s.en).slice(0, 60))}`)
        vi += s.vi.length
        en += s.en.length
        if (/^## /m.test(s.vi)) h2++
      } else {
        details++
        if (!s.summary.includes(' / ')) errs.push(`<summary> should be "Tiếng Việt / English": ${JSON.stringify(s.summary.slice(0, 60))}`)
        walk(s.children, true)
      }
    }
  }
  walk(parseSegments(body))

  for (const link of body.matchAll(/\]\(#\/([^)\s#]+)\)/g)) {
    const target = link[1].replace(/\/$/, '')
    if (target.split('/').length === 3 && !topicKeys.has(target)) errs.push(`broken internal link #/${target}`)
  }
  // Diagrams: every ```mermaid block must parse
  let diagrams = 0
  for (const m of body.matchAll(/^```mermaid\s*\n([\s\S]*?)^```/gm)) {
    diagrams++
    try {
      await mermaid.parse(m[1])
    } catch (e) {
      errs.push(`mermaid diagram #${diagrams} does not parse: ${String((e as Error).message).split('\n')[0]}`)
    }
  }
  const isLead = /\/lead\//.test(f)
  if (diagrams < (isLead ? 1 : 2)) errs.push(`only ${diagrams} mermaid diagram(s), need at least ${isLead ? 1 : 2}`)
  if (details < 4) errs.push(`only ${details} interview questions (<details>), need at least 4`)
  if (h2 < 4) errs.push(`only ${h2} "## " sections, need at least 4`)
  if (vi < MIN_VI) errs.push(`Vietnamese theory too short: ${vi} chars (min ${MIN_VI})`)
  if (vi && (en / vi < 0.6 || en / vi > 1.6)) warn.push(`vi/en length mismatch: vi=${vi} en=${en}`)
  if (code < 1 && !/\/lead\//.test(f)) warn.push('no code block')

  if (errs.length) problems += errs.length
  const status = errs.length ? '✗' : '✓'
  console.log(`${status} ${f}  (vi ${vi}, en ${en}, sections ${h2}, Q ${details}, code ${code}, diagrams ${diagrams})`)
  for (const e of errs) console.log(`    ERROR ${e}`)
  for (const w of warn) console.log(`    warn  ${w}`)
}

if (coverage) {
  const have = new Set(allFiles().map((f) => f.replace(/^content\//, '').replace(/\.md$/, '')))
  for (const t of TRACKS.filter((t) => coverage.includes(t.id))) {
    const keys = Object.entries(t.topics).flatMap(([lvl, list]) => list.map(([slug]) => `${t.id}/${lvl}/${slug}`))
    const missing = keys.filter((k) => !have.has(k))
    console.log(`\n${t.id}: ${keys.length - missing.length}/${keys.length} written`)
    for (const k of missing) console.log(`    missing content/${k}.md`)
  }
}

console.log(problems ? `\n${problems} error(s)` : `\nOK: ${files.length} file(s)`)
process.exit(problems ? 1 : 0)
