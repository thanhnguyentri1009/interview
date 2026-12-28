import { Link, useSearchParams } from 'react-router'
import { TRACKS } from '../data/catalog'
import { LEVELS } from '../data/levels'
import { ARTICLES } from '../lib/content'
import { useUiLang } from '../lib/prefs'
import { UI } from '../lib/t'

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()

export default function SearchPage() {
  const [params] = useSearchParams()
  const lang = useUiLang()
  const q = norm(params.get('q') ?? '')
  const words = q.split(/\s+/).filter(Boolean)

  const hits = TRACKS.flatMap((t) =>
    LEVELS.flatMap((l) =>
      t.topics[l.id]
        .map(([slug, vi, en]) => {
          const key = `${t.id}/${l.id}/${slug}`
          const a = ARTICLES[key]
          const hay = norm([vi, en, slug, t.vi, t.en, l.id, a?.tags.join(' ') ?? '', a?.meta.summary_vi ?? '', a?.meta.summary_en ?? ''].join(' '))
          return { key, vi, en, t, l, has: !!a, ok: words.every((w) => hay.includes(w)) }
        })
        .filter((h) => h.ok),
    ),
  )

  return (
    <>
      <h1 className="page-title">
        {hits.length} {UI[lang].results}
      </h1>
      {hits.length === 0 && <p className="muted">{UI[lang].noResults}</p>}
      <ul className="topic-list">
        {hits.map((h) => (
          <li key={h.key} className={h.has ? '' : 'pending'}>
            <Link to={`/${h.key}`} className="topic-link">
              <span className="topic-title">{lang === 'vi' ? h.vi : h.en}</span>
              <span className="topic-sub">
                {h.t.icon} {h.t[lang]} · {h.l[lang]}
              </span>
            </Link>
            {!h.has && <span className="badge">{UI[lang].soon}</span>}
          </li>
        ))}
      </ul>
    </>
  )
}
