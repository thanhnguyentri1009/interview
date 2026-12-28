import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { parseFrontmatter } from './src/lib/parse'

/** `import meta from './x.md?meta'` → only the frontmatter, so the index stays small. */
function mdMeta(): Plugin {
  return {
    name: 'md-meta',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('.md?meta')) return
      const file = id.slice(0, -'?meta'.length)
      this.addWatchFile(file)
      return `export default ${JSON.stringify(parseFrontmatter(readFileSync(file, 'utf8')).meta)}`
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [mdMeta(), react()],
  // These are only imported by the lazily-loaded article page; pre-bundle them at startup
  // so opening the first article doesn't trigger a re-optimization ("504 Outdated Optimize Dep").
  optimizeDeps: {
    include: ['react-markdown', 'remark-gfm', 'rehype-highlight', 'mermaid'],
  },
})
