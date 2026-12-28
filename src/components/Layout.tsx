import { Link, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'
import ErrorBoundary from './ErrorBoundary'
import { useEffect, useState } from 'react'
import { type LangMode, useLangMode, useUiLang } from '../lib/prefs'
import { UI } from '../lib/t'

const MODES: [LangMode, string][] = [
  ['vi', 'VI'],
  ['en', 'EN'],
  ['both', 'VI + EN'],
]

export default function Layout() {
  const [mode, setMode] = useLangMode()
  const lang = useUiLang()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')

  useEffect(() => {
    setQ(params.get('q') ?? '')
  }, [params])

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark">{'</>'}</span> IT Knowledge Hub
        </Link>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault()
            navigate(`/search?q=${encodeURIComponent(q.trim())}`)
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={UI[lang].search} aria-label={UI[lang].search} />
        </form>
        <div className="seg" role="group" aria-label="Language">
          {MODES.map(([m, label]) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      <main className="container">
        <ErrorBoundary resetKey={location.pathname + location.search}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </>
  )
}
