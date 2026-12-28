import { useEffect, useState } from 'react'
import { parseFrontmatter, parseSegments, type Segment } from './parse'

export type { Segment }

export interface ArticleMeta {
  key: string
  track: string
  level: string
  slug: string
  meta: Record<string, string>
  tags: string[]
}

/** Frontmatter of every article: loaded up front, used for listings and search. */
const metas = import.meta.glob('/content/**/*.md', { query: '?meta', import: 'default', eager: true }) as Record<
  string,
  Record<string, string>
>
/** Full article bodies: loaded on demand when an article is opened. */
const bodies = import.meta.glob('/content/**/*.md', { query: '?raw', import: 'default' }) as Record<
  string,
  () => Promise<string>
>

export const ARTICLES: Record<string, ArticleMeta> = {}

for (const [path, meta] of Object.entries(metas)) {
  const m = path.match(/\/content\/([^/]+)\/([^/]+)\/([^/]+)\.md$/)
  if (!m) continue
  const [, track, level, slug] = m
  const key = `${track}/${level}/${slug}`
  ARTICLES[key] = {
    key,
    track,
    level,
    slug,
    meta,
    tags: (meta.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
  }
}

/** Segments of an article, or null while loading / when it doesn't exist. */
export function useArticleBody(key: string): Segment[] | null {
  const [state, setState] = useState<{ key: string; segments: Segment[] } | null>(null)
  useEffect(() => {
    const load = bodies[`/content/${key}.md`]
    if (!load) return
    let alive = true
    load().then((raw) => alive && setState({ key, segments: parseSegments(parseFrontmatter(raw).body) }))
    return () => {
      alive = false
    }
  }, [key])
  return state?.key === key ? state.segments : null
}
