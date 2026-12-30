// Separate clean job. No installed packages, no shell, and no executable
// content from the snapshot. All filenames and navigation are built here.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkedSlugs, config, origin, pageList, pagePath, release, root } from './site.mjs'

const repo = 'Formward/docs'
const ref = 'refs/heads/main'
const read = file => readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n')
const repository = { config, read, files: () => readdirSync(root) }

function guideTitle(slug, source) {
  if (typeof source !== 'string' || source.length > 200000 ||
      !source.endsWith('[View this page on Formward](' + origin + pagePath(slug) + ')\n')) {
    throw new Error('Invalid snapshot page')
  }
  const header = /^---\ntitle: (".*")\ndescription: ".*"\n---\n\n/.exec(source)
  let title
  try { title = JSON.parse(header[1]) } catch { throw new Error('Invalid guide metadata') }
  if (typeof title !== 'string' || !title.trim() || title.length > 200 ||
      /[<>{}\[\]\\\x60\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(title)) {
    throw new Error('Unsafe guide title')
  }
  return title.replace(/[*_~]/g, '\\$&')
}

function guideIndex(readme, groups, titles) {
  const start = '<!-- guides:start -->\n'
  const end = '<!-- guides:end -->'
  const [before, rest, extra] = readme.split(start)
  if (extra !== undefined || !rest || rest.split(end).length !== 2) throw new Error('Check README markers')
  const sections = groups.map(({ group, pages }) => '## ' + group + '\n\n' +
    pages.map(slug => '- [' + titles.get(slug) + '](' + slug + '.mdx)').join('\n'))
  return before + start + sections.join('\n\n') + '\n' + end + rest.split(end)[1]
}

export function changes(snapshot, current = repository) {
  const pages = pageList(current.config)
  const slugs = checkedSlugs(Object.keys(snapshot), pages)
  const existing = new Set(current.files().map(name => name.toLowerCase()))
  const titles = new Map()
  const additions = []
  function add(path, source) {
    additions.push({ path, contents: Buffer.from(source).toString('base64') })
  }
  for (const slug of slugs) {
    const path = slug + '.mdx'
    titles.set(slug, guideTitle(slug, snapshot[slug]))
    if (!pages.includes(slug) && existing.has(path)) throw new Error('Guide would overwrite an unmanaged file')
    if (!pages.includes(slug) || current.read(path) !== snapshot[slug]) add(path, snapshot[slug])
  }
  const navigation = structuredClone(current.config)
  const groups = navigation.navigation.groups
  const discovered = slugs.filter(slug => !pages.includes(slug))
  if (discovered.length) {
    const group = groups.find(item => item.group === 'Additional guides')
    if (group) group.pages.push(...discovered)
    else groups.push({ group: 'Additional guides', pages: discovered })
    add('docs.json', JSON.stringify(navigation, null, 2) + '\n')
  }
  const readme = current.read('README.md')
  const index = guideIndex(readme, groups, titles)
  if (readme !== index) add('README.md', index)
  return additions
}

export async function publish(snapshot, env, get = fetch, current = repository) {
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== ref ||
      !['workflow_dispatch', 'schedule'].includes(env.GITHUB_EVENT_NAME) ||
      !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || !env.GH_TOKEN || !env.RELEASE) {
    throw new Error('Expected the main branch of the public documentation repository')
  }
  const additions = changes(snapshot, current)
  if (await release(get) !== env.RELEASE) throw new Error('Release changed before publication')
  if (!additions.length) return 0
  // GitHub checks the expected head and creates all file changes atomically.
  const input = {
    branch: { repositoryNameWithOwner: repo, branchName: 'main' },
    expectedHeadOid: env.GITHUB_SHA,
    message: { headline: 'Sync published documentation from formward.eu' },
    fileChanges: { additions }
  }
  const response = await get('https://api.github.com/graphql', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + env.GH_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
      variables: { input }
    })
  })
  const result = response.ok && await response.json()
  if (!result?.data?.createCommitOnBranch?.commit?.oid || result.errors?.length) {
    throw new Error('GitHub rejected the update. Check branch state and workflow permissions.')
  }
  return additions.length
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const snapshot = JSON.parse(readFileSync(join(process.env.RUNNER_TEMP, 'public-docs', 'snapshot.json'), 'utf8'))
  console.log('Updated %d documentation files', await publish(snapshot, process.env))
}
