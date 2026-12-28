import 'highlight.js/styles/github-dark.css'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import type { Components } from 'react-markdown'
import type { Segment } from '../lib/content'
import Mermaid from './Mermaid'
import { type LangMode, useLangMode } from '../lib/prefs'

/** ```mermaid fences become diagrams; everything else renders normally. */
const components: Components = {
  pre({ node, children, ...rest }) {
    const code = node?.children[0]
    const cls = code && code.type === 'element' ? code.properties?.className : undefined
    if (Array.isArray(cls) && cls.includes('language-mermaid') && code?.type === 'element') {
      const text = code.children.map((c) => (c.type === 'text' ? c.value : '')).join('')
      return <Mermaid chart={text} />
    }
    return <pre {...rest}>{children}</pre>
  },
}

const MD = ({ children }: { children: string }) => (
  <Markdown
    remarkPlugins={[remarkGfm]}
    rehypePlugins={[[rehypeHighlight, { plainText: ['mermaid'] }]]}
    components={components}
  >
    {children}
  </Markdown>
)

/** Inline markdown (for <summary>): renders without the wrapping <p>. */
const InlineMD = ({ children }: { children: string }) => (
  <Markdown remarkPlugins={[remarkGfm]} components={{ p: ({ children }) => <>{children}</> }}>
    {children}
  </Markdown>
)

/** "Câu hỏi / Question" → the side matching the current mode. */
function summaryFor(summary: string, mode: LangMode) {
  const i = summary.lastIndexOf(' / ')
  if (i < 0 || mode === 'both') return summary
  return mode === 'vi' ? summary.slice(0, i) : summary.slice(i + 3)
}

function Segments({ segments, mode }: { segments: Segment[]; mode: LangMode }) {
  return (
    <>
      {segments.map((s, i) => {
        if (s.kind === 'shared') return <MD key={i}>{s.md}</MD>
        if (s.kind === 'details')
          return (
            <details key={i}>
              <summary>
                <InlineMD>{summaryFor(s.summary, mode)}</InlineMD>
              </summary>
              <Segments segments={s.children} mode={mode} />
            </details>
          )
        if (mode === 'both')
          return (
            <div key={i} className="pair">
              <div className="col vi" lang="vi">
                <MD>{s.vi}</MD>
              </div>
              <div className="col en" lang="en">
                <MD>{s.en}</MD>
              </div>
            </div>
          )
        return <MD key={i}>{mode === 'en' ? s.en || s.vi : s.vi || s.en}</MD>
      })}
    </>
  )
}

export default function Bilingual({ segments }: { segments: Segment[] }) {
  const [mode] = useLangMode()
  return (
    <div className="prose">
      <Segments segments={segments} mode={mode} />
    </div>
  )
}
