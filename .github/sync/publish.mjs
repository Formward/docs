// Separate clean job. No installed packages, no shell, and no executable
// content from the snapshot. Only existing, explicitly listed MDX paths.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pages, release, root } from './site.mjs'

const repo = 'Formward/docs'
const ref = 'refs/heads/main'
const readCurrent = slug => readFileSync(new URL(slug + '.mdx', root), 'utf8').replaceAll('\r\n', '\n')

export function changes(snapshot, current = readCurrent) {
  if (Object.keys(snapshot).length !== pages.length) throw new Error('Incomplete snapshot')
  const additions = []
  for (const slug of pages) {
    const source = snapshot[slug]
    if (typeof source !== 'string' || source.length > 200000 || !source.startsWith('---\ntitle: ')) {
      throw new Error('Invalid snapshot page')
    }
    if (current(slug) !== source) {
      additions.push({ path: slug + '.mdx', contents: Buffer.from(source).toString('base64') })
    }
  }
  return additions
}

export async function publish(snapshot, env, get = fetch, current = readCurrent) {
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
  console.log('Updated %d documentation pages', await publish(snapshot, process.env))
}
