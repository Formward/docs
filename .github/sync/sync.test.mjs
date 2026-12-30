import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { changes, publish } from './publish.mjs'
import { articleHtml, origin, pages, pageList, paths, release, root } from './site.mjs'
import { collect } from './sync.mjs'
import { checkMdx } from './verify.mjs'

const marker = 'd90bc6e0-71f4-4c46-abab-0b615520da39'
const newer = marker.replace('d90b', 'a143')
const env = { GITHUB_REPOSITORY: 'Formward/docs', GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: 'a'.repeat(40), GH_TOKEN: 'test-only', RELEASE: marker }
const guide = (path, title) => '---\ntitle: "' + title + '"\ndescription: "Guide"\n---\n\n' +
  'Example.\n\n[View this page on Formward](' + origin + path + ')\n'
const snapshot = { index: guide('/docs', 'Quickstart'), api: guide('/docs/api', 'REST API') }
const initial = {
  'docs.json': JSON.stringify({ navigation: { groups: [{ group: 'Guides', pages: ['index', 'api'] }] } }),
  'index.mdx': snapshot.index, 'api.mdx': snapshot.api,
  'README.md': '# Docs\n\n<!-- guides:start -->\n## Guides\n\n- [Quickstart](index.mdx)\n' +
    '- [REST API](api.mdx)\n<!-- guides:end -->\n\n## Source\n'
}
const repo = (files = initial) => ({
  config: JSON.parse(files['docs.json']), read: path => files[path], files: () => Object.keys(files)
})
const menu = (path, nav) => '<ul>' + nav.map(p =>
  '<li><a href="' + p + '"' + (path === p ? ' aria-current="page"' : '') + '>Guide</a></li>'
).join('') + '</ul>'
const html = (path, nav = paths) => new Response(
  '<html lang="en"><head><meta name="description" content="Help">' +
  '<link rel="canonical" href="' + origin + path + '"></head><body>' +
  '<main class="docs-shell"><aside class="docs-navigation">' +
  '<nav class="docs-desktop-nav" aria-label="Documentation">' + menu(path, nav) + '</nav>' +
  '<details class="docs-mobile-nav"><nav aria-label="Documentation">' + menu(path, nav) + '</nav></details>' +
  '</aside><article class="docs-content"><h1>Help</h1><p>Collect files.</p></article></main></body></html>',
  { headers: { 'content-type': 'text/html; charset=utf-8' } })

test('rejects unregistered paths, ambiguous page sets and unverified responses', async () => {
  for (const bad of ['../foo', '/api/health', 'index', 'https://other.invalid', 'aux', 'con', 'readme', 'lpt1', 'constructor']) {
    assert.throws(() => pageList({ navigation: { groups: [{ pages: ['index', bad] }] } }))
  }
  assert.throws(() => articleHtml('unknown'))
  for (const status of [204, 404]) assert.equal(await release(() => new Response(null, { status })), '')
  for (const response of [new Response('wrong'), new Response(null, { status: 503 })]) {
    await assert.rejects(release(() => response))
  }
  for (const response of [
    Response.redirect(origin + '/login'), new Response('not html'),
    new Response('blocked', { headers: { 'content-type': 'text/html', 'x-robots-tag': 'noindex' } })
  ]) await assert.rejects(articleHtml('index', () => response))
})

test('loads exactly the registered pages anonymously between matching markers', async () => {
  const calls = []
  const result = await collect(marker, (url, options) => {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert(!options.headers.Authorization && !options.headers.cookie)
    const { origin: site, pathname } = new URL(url)
    assert.equal(site, origin)
    calls.push(pathname)
    return pathname === '/api/docs-release' ? new Response(marker) : html(pathname)
  })
  assert.deepEqual(Object.keys(result), pages)
  assert.equal(calls.shift(), '/api/docs-release')
  assert.equal(calls.pop(), '/api/docs-release')
  assert.deepEqual(calls.sort(), paths)
})

test('rejects navigation drift, a missing page and a deployment during collection', async () => {
  for (const fail of ['nav', 'missing', 'rollout']) {
    let count = 0
    await assert.rejects(collect(marker, url => {
      const path = new URL(url).pathname
      if (path === '/api/docs-release') return new Response(count++ && fail === 'rollout' ? newer : marker)
      if (fail === 'missing' && path === paths.at(-1)) return new Response(null, { status: 404 })
      return html(path, fail === 'nav' && path !== '/docs' ? [...paths, '/docs/new-guide'] : paths)
    }))
  }
})

test('discovers new guides from the index and commits pages, navigation and links together', async () => {
  const nav = ['/docs/upload-basics', ...paths.filter(p => !['/docs/upload-basics', '/docs/another-guide'].includes(p)), '/docs/another-guide']
  const visits = []
  const result = await collect(marker, url => {
    const path = new URL(url).pathname
    if (path === '/api/docs-release') return new Response(marker)
    visits.push(path)
    return html(path, nav)
  })
  assert.equal(visits[0], '/docs')
  assert.deepEqual(visits.sort(), [...nav].sort())
  const next = { ...snapshot, 'upload-basics': result['upload-basics'], 'another-guide': result['another-guide'] }
  const commits = []
  await publish(next, { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }, (url, options) => {
    if (url === origin + '/api/docs-release') return new Response(marker)
    assert.equal(url, 'https://api.github.com/graphql')
    commits.push(JSON.parse(options.body).variables.input.fileChanges.additions)
    return Response.json({ data: { createCommitOnBranch: { commit: { oid: 'test' } } } })
  }, repo())
  assert.equal(commits.length, 1)
  const files = Object.fromEntries(commits[0].map(a => [a.path, Buffer.from(a.contents, 'base64').toString()]))
  assert.deepEqual(Object.keys(files).sort(), ['README.md', 'another-guide.mdx', 'docs.json', 'upload-basics.mdx'])
  assert.deepEqual(pageList(JSON.parse(files['docs.json'])), ['index', 'api', 'upload-basics', 'another-guide'])
  assert.ok(files['README.md'].includes('- [Help](upload-basics.mdx)'))
  assert.ok(files['README.md'].includes('- [Help](another-guide.mdx)'))
  assert.ok(files['README.md'].includes('## Source'))
  assert.equal(files['another-guide.mdx'], result['another-guide'])
  const updated = repo({ ...initial, ...files })
  assert.deepEqual(changes(next, updated), [])
  const more = changes({ ...next, tips: guide('/docs/tips', 'Tips') }, updated)
  const config = JSON.parse(Buffer.from(more.find(f => f.path === 'docs.json').contents, 'base64').toString())
  assert.equal(config.navigation.groups.length, 2)
  assert.deepEqual(config.navigation.groups[1].pages, ['upload-basics', 'another-guide', 'tips'])
})

test('rejects unsafe additions and removals before any discovered URL is requested', async () => {
  for (const nav of [paths.slice(0, -1), ...[
    '/docs/index', '/docs/../admin', '/docs/aux', '/docs/bad?secret', '/docs/bad%2Fname',
    '/docs/.github', '/docs/readme', '/docs/constructor', '/docs/' + 'a'.repeat(65)
  ].map(path => [...paths, path])]) {
    const urls = []
    await assert.rejects(collect(null, url => {
      urls.push(url)
      return html('/docs', nav)
    }))
    assert.deepEqual(urls, [origin + '/docs'])
  }
  assert.throws(() => changes({ ...snapshot, 'new-guide': snapshot.api }, repo()))
  assert.throws(() => changes({ ...snapshot, 'README.md': snapshot.api }, repo()))
  assert.throws(() => changes({ ...snapshot, 'bad-title': guide('/docs/bad-title', 'Bad](https://other.invalid)') }, repo()))
  assert.throws(() => changes({ ...snapshot, tips: guide('/docs/tips', 'Tips') },
    repo({ ...initial, 'Tips.mdx': 'handwritten' })), /unmanaged/)
  assert.throws(() => changes({ index: snapshot.index }, repo()))
})

test('validates inert Markdown without executing page code', async () => {
  for (const slug of pages) {
    await checkMdx(slug, readFileSync(new URL(slug + '.mdx', root), 'utf8').replaceAll('\r\n', '\n'))
  }
  for (const body of [
    'import "example"', 'export const x = 1', '{1 + 1}', '<Component />',
    '![external](https://formward.eu/image)', '[login](https://name:password@formward.eu/login)',
    '[external](https://formward.eu.invalid)', '[token](https://formward.eu/?token=sample)',
    '-----BEGIN PRIVATE KEY-----', 'fwk_live_' + 'x'.repeat(24),
    'fwk\\_live\\_' + 'x'.repeat(24), 'github&#95;pat&#95;' + 'x'.repeat(24),
    '**fwk\\_live\\_**' + 'x'.repeat(24), 'name@**other.invalid**',
    '**fwk\\_live\\_xx**' + 'x'.repeat(24),
    '`personal@other.invalid`'
  ]) await assert.rejects(checkMdx('index', snapshot.index.replace('\n---\n\n', '\n---\n\n' + body + '\n\n')))
})

test('publishes only changed registered files in one head-guarded commit', async () => {
  const next = { ...snapshot, index: snapshot.index.replace('Quickstart', 'Quick start'), api: snapshot.api.replace('REST API', 'API reference') }
  const calls = []
  assert.equal(await publish(next, env, (url, options) => {
    if (url === origin + '/api/docs-release') {
      assert(!options.headers.Authorization)
      return new Response(marker)
    }
    assert.equal(url, 'https://api.github.com/graphql')
    assert.equal(options.redirect, 'error')
    calls.push(JSON.parse(options.body).variables.input)
    return Response.json({ data: { createCommitOnBranch: { commit: { oid: 'test' } } } })
  }, repo()), 3)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].branch, { repositoryNameWithOwner: 'Formward/docs', branchName: 'main' })
  assert.equal(calls[0].expectedHeadOid, env.GITHUB_SHA)
  assert.deepEqual(calls[0].fileChanges.additions.map(a => a.path), ['index.mdx', 'api.mdx', 'README.md'])
})

test('no commits on replay, missing data, changed release or untrusted events', async () => {
  const noWrite = url => {
    assert.equal(url, origin + '/api/docs-release')
    return new Response(marker)
  }
  assert.equal(await publish(snapshot, env, noWrite, repo()), 0)
  assert.throws(() => changes({ ...snapshot, '../other': 'unexpected' }, repo()))
  assert.throws(() => changes({ ...snapshot, index: null }, repo()))
  await assert.rejects(publish(snapshot, { ...env, RELEASE: newer }, noWrite, repo()), /Release changed/)
  await assert.rejects(publish(snapshot, { ...env, GITHUB_EVENT_NAME: 'pull_request' }, noWrite))
  await assert.rejects(publish(snapshot, { ...env, GITHUB_REF: 'refs/heads/other' }, noWrite))
  await assert.rejects(publish({ ...snapshot, index: snapshot.index.replace('Quickstart', 'Quick start') }, env,
    url => url.startsWith(origin) ? new Response(marker) : Response.json({ errors: [{}] }), repo()), /GitHub rejected/)
})
