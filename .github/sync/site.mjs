import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const origin = 'https://formward.eu'
export const root = new URL('../../', import.meta.url)
export const pagePath = slug => slug === 'index' ? '/docs' : '/docs/' + slug

const validSlug = slug => typeof slug === 'string' && slug.length <= 64 &&
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug) &&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|readme|constructor)$/.test(slug)

// Bound both the crawl and the set of writable filenames. No path components.
export function checkedSlugs(slugs, required = ['index']) {
  if (slugs.length > 200 || new Set(slugs).size !== slugs.length ||
      required.some(slug => !slugs.includes(slug)) || !slugs.every(validSlug)) {
    throw new Error('Review the list of public documentation pages')
  }
  return slugs
}

export const pageList = config => checkedSlugs(config.navigation.groups.flatMap(group => group.pages))
export const config = JSON.parse(readFileSync(new URL('docs.json', root), 'utf8'))
export const pages = pageList(config)
export const paths = pages.map(pagePath).sort()

export function fromMenu(links) {
  const slugs = links.map(path => {
    const slug = path === '/docs' ? 'index' : path.slice('/docs/'.length)
    if (pagePath(slug) !== path) throw new Error('Noncanonical guide path')
    return slug
  })
  return checkedSlugs(slugs, pages)
}

const markerPath = '/api/docs-release'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

// Only fetch reconstructed paths on the fixed public origin.
async function download(path, get) {
  const marker = path === markerPath
  const response = await get(origin + path, {
    redirect: 'error', credentials: 'omit', cache: 'no-store',
    headers: { Accept: marker ? 'text/plain' : 'text/html', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(20000)
  })
  if (marker && [204, 404].includes(response.status)) return ''
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const robots = response.headers.get('x-robots-tag') ?? ''
  if ((!marker && /\b(noindex|none|noarchive)\b/i.test(robots)) ||
      response.status !== 200 || response.redirected || type !== (marker ? 'text/plain' : 'text/html')) {
    throw new Error('Unexpected public response')
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > (marker ? 36 : 2_000_000)) throw new Error('Oversized public response')
    chunks.push(chunk)
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
}

export const articleHtml = (slug, get = fetch, menu = pages) => {
  if (!validSlug(slug) || !menu.includes(slug)) throw new Error('Unknown page')
  return download(pagePath(slug), get)
}

export async function release(get = fetch) {
  const value = await download(markerPath, get)
  if (value && !uuid.test(value)) throw new Error('Unrecognized release marker')
  return value
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const marker = await release()
  if (!marker) console.error('No verified dashboard release available. Skipping publication.')
  console.log(marker)
}
