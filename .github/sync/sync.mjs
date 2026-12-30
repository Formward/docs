import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { convertArticle } from './article.mjs'
import { articleHtml, origin, pagePath, pages, paths, release, root } from './site.mjs'
import { checkMdx } from './verify.mjs'

export async function collect(marker, get = fetch) {
  // A read-only preview can run before the first deployment of the marker.
  if (marker && await release(get) !== marker) throw new Error('Release changed before collection')
  const snapshot = {}
  for (const slug of pages) {
    const path = pagePath(slug)
    try {
      const html = await articleHtml(slug, get)
      const article = convertArticle(html, origin + path)
      if (article.pages.join('\n') !== paths.join('\n')) {
        throw new Error('Review documentation navigation')
      }
      await checkMdx(slug, article.mdx)
      snapshot[slug] = article.mdx
    } catch {
      // Exceptions from parsers may include the response. Log only the trusted path.
      throw new Error('Check public page, navigation and Markdown for ' + path)
    }
  }
  if (marker && await release(get) !== marker) throw new Error('Release changed during collection')
  return snapshot
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv[2] === '--check'
  const marker = process.env.RELEASE
  if (!check && !marker) throw new Error('No verified dashboard release')
  const snapshot = await collect(check ? null : marker)
  const changed = pages.filter(slug => {
    const current = readFileSync(new URL(slug + '.mdx', root), 'utf8')
    return current.replaceAll('\r\n', '\n') !== snapshot[slug]
  })
  console.log('Validated %d pages. Changed pages: %s', pages.length, changed.join(', ') || 'none')
  if (!check) {
    writeFileSync(new URL('snapshot.json', import.meta.url), JSON.stringify(snapshot), { flag: 'wx' })
  }
}
