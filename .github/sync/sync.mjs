import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { convertArticle } from './article.mjs'
import { articleHtml, fromMenu, origin, pagePath, pages, release } from './site.mjs'
import { changes } from './publish.mjs'
import { checkMdx } from './verify.mjs'

export async function collect(marker, get = fetch) {
  // A read-only preview can run before the first deployment of the marker.
  if (marker && await release(get) !== marker) throw new Error('Release changed before collection')
  const snapshot = {}
  // Discover additions only on the canonical index. Every article must
  // independently confirm exactly the same ordered public menu.
  let menu
  async function read(slug) {
    const path = pagePath(slug)
    try {
      const html = await articleHtml(slug, get, menu)
      const article = convertArticle(html, origin + path)
      const listed = fromMenu(article.pages)
      if (menu && menu.join('\n') !== listed.join('\n')) throw new Error('Inconsistent guide menu')
      await checkMdx(slug, article.mdx)
      snapshot[slug] = article.mdx
      return listed
    } catch {
      // Exceptions from parsers may include the response. Log only the trusted path.
      throw new Error('Check public page, navigation and Markdown for ' + path)
    }
  }
  menu = await read('index')
  for (const slug of pages) if (slug !== 'index') await read(slug)
  for (const slug of menu) if (!pages.includes(slug)) await read(slug)
  if (marker && await release(get) !== marker) throw new Error('Release changed during collection')
  return snapshot
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv[2] === '--check'
  const marker = process.env.RELEASE
  if (!check && !marker) throw new Error('No verified dashboard release')
  const snapshot = await collect(check ? null : marker)
  const changed = changes(snapshot).map(item => item.path)
  console.log('Validated %d pages. Changed files: %s', Object.keys(snapshot).length, changed.join(', ') || 'none')
  if (!check) {
    writeFileSync(new URL('snapshot.json', import.meta.url), JSON.stringify(snapshot), { flag: 'wx' })
  }
}
