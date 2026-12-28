import { useEffect } from 'react'
import { Link, useParams } from 'react-router'
import { trackById } from '../data/catalog'
import { LEVELS, levelById } from '../data/levels'
import { ARTICLES, useArticleBody } from '../lib/content'
import { useDone, useLangMode, useUiLang } from '../lib/prefs'
import { UI } from '../lib/t'
import Bilingual from '../components/Bilingual'

export default function ArticlePage() {
  const { track: t = '', level: l = '', slug = '' } = useParams()
  const lang = useUiLang()
  const [mode] = useLangMode()
  const [done, toggle] = useDone()
  const key = `${t}/${l}/${slug}`
  const segments = useArticleBody(key)

  // Block body on purpose: newer browsers make scrollTo() return a Promise, and an effect
  // must not return anything except a cleanup function.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [key])

  const track = trackById(t)
  const level = levelById(l)
  const topic = track?.topics[level?.id ?? 'fresher']?.find(([s]) => s === slug)
  if (!track || !level || !topic) return <p>{UI[lang].notFound}</p>

  const article = ARTICLES[key]
  const [, vi, en] = topic
  const titleVi = article?.meta.title_vi || vi
  const titleEn = article?.meta.title_en || en

  // Previous / next topic across the whole track, in level order
  const order = LEVELS.flatMap((lv) => track.topics[lv.id].map(([s, tvi, ten]) => ({ key: `${track.id}/${lv.id}/${s}`, vi: tvi, en: ten })))
  const idx = order.findIndex((o) => o.key === key)
  const prev = order[idx - 1]
  const next = order[idx + 1]
  const label = (o: { vi: string; en: string }) => (lang === 'en' ? o.en : o.vi)

  return (
    <article className={`article ${mode === 'both' ? 'wide' : ''}`}>
      <div className="crumbs">
        <Link to={`/${track.id}`}>{track.icon} {track[lang]}</Link> / <Link to={`/${track.id}/${level.id}`}>{level[lang]}</Link>
      </div>
      <h1>{mode === 'en' ? titleEn : titleVi}</h1>
      {mode === 'both' && <p className="subtitle">{titleEn}</p>}
      {article && (
        <p className="summary">
          {mode === 'en' ? article.meta.summary_en : article.meta.summary_vi}
          {mode === 'both' && article.meta.summary_en && <><br /><em>{article.meta.summary_en}</em></>}
        </p>
      )}
      {article?.tags.length ? (
        <div className="tags">{article.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>
      ) : null}

      {!article ? (
        <div className="empty">
          <p>{UI[lang].notWritten}</p>
          <code>content/{key}.md</code>
        </div>
      ) : segments ? (
        <Bilingual segments={segments} />
      ) : (
        <p className="muted">…</p>
      )}

      <button className={`done-btn ${done.has(key) ? 'on' : ''}`} onClick={() => toggle(key)}>
        {done.has(key) ? UI[lang].marked : UI[lang].markDone}
      </button>

      <nav className="prev-next">
        {prev ? <Link to={`/${prev.key}`} className="pn prev"><small>← {UI[lang].prev}</small>{label(prev)}</Link> : <span />}
        {next ? <Link to={`/${next.key}`} className="pn next"><small>{UI[lang].next} →</small>{label(next)}</Link> : <span />}
      </nav>
    </article>
  )
}
