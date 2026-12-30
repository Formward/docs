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
const snapshot = Object.fromEntries(pages.map(slug =>
  [slug, readFileSync(new URL(slug + '.mdx', root), 'utf8').replaceAll('\r\n', '\n')]))
const html = (path, nav = paths) => new Response(
  '<html lang="en"><head><meta name="description" content="Help">' +
  '<link rel="canonical" href="' + origin + path + '"></head><body>' +
  '<main class="docs-shell"><nav>' + nav.map(p => '<a href="' + p + '">Guide</a>').join('') +
  '</nav><article class="docs-content"><h1>Help</h1><p>Collect files.</p></article></main></body></html>',
  { headers: { 'content-type': 'text/html; charset=utf-8' } })

test('rejects unregistered paths, ambiguous page sets and unverified responses', async () => {
  for (const bad of ['../foo', '/api/health', 'index', 'https://other.invalid']) {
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
      return html(path, fail === 'nav' ? [...paths, '/docs/new-guide'] : paths)
    }))
  }
})

test('validates inert Markdown without executing page code', async () => {
  for (const [slug, content] of Object.entries(snapshot)) await checkMdx(slug, content)
  for (const body of [
    'import "example"', 'export const x = 1', '{1 + 1}', '<Component />',
    '![external](https://formward.eu/image)', '[login](https://name:password@formward.eu/login)',
    '[external](https://formward.eu.invalid)', '[token](https://formward.eu/?token=sample)',
    '-----BEGIN PRIVATE KEY-----', 'fwk_live_' + 'x'.repeat(24),
    'fwk\\_live\\_' + 'x'.repeat(24), 'github&#95;pat&#95;' + 'x'.repeat(24),
    '`personal@other.invalid`'
  ]) await assert.rejects(checkMdx('index', snapshot.index.replace('\n---\n\n', '\n---\n\n' + body + '\n\n')))
})

test('publishes only changed registered files in one head-guarded commit', async () => {
  const next = { ...snapshot, index: snapshot.index + '\n', api: snapshot.api + '\n' }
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
  }), 2)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].branch, { repositoryNameWithOwner: 'Formward/docs', branchName: 'main' })
  assert.equal(calls[0].expectedHeadOid, env.GITHUB_SHA)
  assert.deepEqual(calls[0].fileChanges.additions.map(a => a.path), ['index.mdx', 'api.mdx'])
})

test('no commits on replay, missing data, changed release or untrusted events', async () => {
  const noWrite = url => {
    assert.equal(url, origin + '/api/docs-release')
    return new Response(marker)
  }
  assert.equal(await publish(snapshot, env, noWrite), 0)
  assert.throws(() => changes({ ...snapshot, '../other': 'unexpected' }))
  assert.throws(() => changes({ ...snapshot, index: null }))
  await assert.rejects(publish(snapshot, { ...env, RELEASE: newer }, noWrite))
  await assert.rejects(publish(snapshot, { ...env, GITHUB_EVENT_NAME: 'pull_request' }, noWrite))
  await assert.rejects(publish(snapshot, { ...env, GITHUB_REF: 'refs/heads/other' }, noWrite))
  await assert.rejects(publish({ ...snapshot, index: snapshot.index + '\n' }, env,
    url => url.startsWith(origin) ? new Response(marker) : Response.json({ errors: [{}] })), /GitHub rejected/)
})
