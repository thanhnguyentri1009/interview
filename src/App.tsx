import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import Layout from './components/Layout'
import Home from './pages/Home'
import TrackPage from './pages/TrackPage'
import SearchPage from './pages/SearchPage'

// The markdown renderer + syntax highlighter are heavy: load them only when an article is opened
const ArticlePage = lazy(() => import('./pages/ArticlePage'))

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<SearchPage />} />
        <Route path=":track" element={<TrackPage />} />
        <Route path=":track/:level" element={<TrackPage />} />
        <Route
          path=":track/:level/:slug"
          element={
            <Suspense fallback={<p className="muted">…</p>}>
              <ArticlePage />
            </Suspense>
          }
        />
      </Route>
    </Routes>
  )
}
