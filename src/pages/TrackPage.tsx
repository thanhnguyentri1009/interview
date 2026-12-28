import { Link, NavLink, useParams } from 'react-router'
import { trackById } from '../data/catalog'
import { LEVELS, levelById } from '../data/levels'
import { ARTICLES } from '../lib/content'
import { useDone, useUiLang } from '../lib/prefs'
import { UI, pick } from '../lib/t'

export default function TrackPage() {
  const { track: trackId = '', level: levelId = 'fresher' } = useParams()
  const lang = useUiLang()
  const [done, toggle] = useDone()
  const track = trackById(trackId)
  const level = levelById(levelId)
  if (!track || !level) return <p>{UI[lang].notFound}</p>

  const topics = track.topics[level.id]

  return (
    <>
      <Link to="/" className="back">{UI[lang].back}</Link>
      <h1 className="page-title">
        {track.icon} {track[lang]}
      </h1>
      <p className="muted">{pick(track, 'desc', lang)}</p>

      <nav className="tabs">
        {LEVELS.map((l) => (
          <NavLink
            key={l.id}
            to={`/${track.id}/${l.id}`}
            className={() => `tab lvl-${l.id} ${l.id === level.id ? 'active' : ''}`}
          >
            {l[lang]} <small>({track.topics[l.id].length})</small>
          </NavLink>
        ))}
      </nav>

      <p className="level-desc">
        <b>{level[lang]}</b> · {level.years} {UI[lang].years} — {pick(level, 'desc', lang)}
      </p>

      <ol className="topic-list">
        {topics.map(([slug, vi, en], i) => {
          const key = `${track.id}/${level.id}/${slug}`
          const has = !!ARTICLES[key]
          return (
            <li key={slug} className={has ? '' : 'pending'}>
              <span className="num">{i + 1}</span>
              <Link to={`/${key}`} className="topic-link">
                <span className="topic-title">{lang === 'vi' ? vi : en}</span>
                <span className="topic-sub">{lang === 'vi' ? en : vi}</span>
              </Link>
              {!has && <span className="badge">{UI[lang].soon}</span>}
              <input
                type="checkbox"
                checked={done.has(key)}
                onChange={() => toggle(key)}
                title={UI[lang].markDone}
                aria-label={UI[lang].markDone}
              />
            </li>
          )
        })}
      </ol>
    </>
  )
}
