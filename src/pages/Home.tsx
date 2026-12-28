import { Link } from 'react-router'
import { TRACKS } from '../data/catalog'
import { LEVELS } from '../data/levels'
import { ARTICLES } from '../lib/content'
import { useDone, useUiLang } from '../lib/prefs'
import { UI, pick } from '../lib/t'

export default function Home() {
  const lang = useUiLang()
  const [done] = useDone()
  const all = TRACKS.flatMap((t) => LEVELS.flatMap((l) => t.topics[l.id].map(([s]) => `${t.id}/${l.id}/${s}`)))

  return (
    <>
      <section className="hero">
        <h1>{UI[lang].tagline}</h1>
        <p>{UI[lang].intro}</p>
        <p className="stats">
          <b>{TRACKS.length}</b> {lang === 'vi' ? 'ngành' : 'tracks'} · <b>{LEVELS.length}</b>{' '}
          {lang === 'vi' ? 'cấp độ' : 'levels'} · <b>{all.length}</b> {UI[lang].topics} · <b>{Object.keys(ARTICLES).length}</b>{' '}
          {UI[lang].written}
        </p>
      </section>

      <div className="levels-strip">
        {LEVELS.map((l) => (
          <div key={l.id} className={`lvl lvl-${l.id}`}>
            <div className="lvl-name">
              {l[lang]} <span>{l.years} {lang === 'vi' ? 'năm' : 'yrs'}</span>
            </div>
            <div className="lvl-desc">{pick(l, 'desc', lang)}</div>
          </div>
        ))}
      </div>

      <div className="track-grid">
        {TRACKS.map((t) => {
          const keys = LEVELS.flatMap((l) => t.topics[l.id].map(([s]) => `${t.id}/${l.id}/${s}`))
          const written = keys.filter((k) => ARTICLES[k]).length
          const doneCount = keys.filter((k) => done.has(k)).length
          return (
            <Link key={t.id} to={`/${t.id}`} className="track-card">
              <div className="track-icon">{t.icon}</div>
              <h2>{t[lang]}</h2>
              <p>{pick(t, 'desc', lang)}</p>
              <div className="track-meta">
                {keys.length} {UI[lang].topics} · {written} {UI[lang].written}
                {doneCount > 0 && ` · ${doneCount} ${UI[lang].done}`}
              </div>
              <div className="bar">
                <span style={{ width: `${(doneCount / keys.length) * 100}%` }} />
              </div>
            </Link>
          )
        })}
      </div>
    </>
  )
}
