import { useEffect, useId, useState } from 'react'

let configured: string | null = null

/** Renders a ```mermaid block. The library is loaded only when an article contains a diagram. */
export default function Mermaid({ chart }: { chart: string }) {
  const id = 'mmd-' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const { default: mermaid } = await import('mermaid')
        const theme = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'default'
        if (configured !== theme) {
          mermaid.initialize({ startOnLoad: false, theme, securityLevel: 'strict', fontFamily: 'inherit' })
          configured = theme
        }
        const { svg } = await mermaid.render(id, chart)
        if (alive) setSvg(svg)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      alive = false
    }
  }, [chart, id])

  if (error)
    return (
      <pre className="mermaid-error">
        <code>{chart}</code>
      </pre>
    )
  if (!svg) return <div className="mermaid loading" aria-busy="true" />
  return <div className="mermaid" role="img" dangerouslySetInnerHTML={{ __html: svg }} />
}
