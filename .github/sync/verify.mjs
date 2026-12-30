import { compile } from '@mdx-js/mdx'
import gfm from 'remark-gfm'
import { origin, pagePath } from './site.mjs'

const markdown = new Set([
  'root', 'text', 'heading', 'paragraph', 'strong', 'emphasis', 'code', 'inlineCode',
  'list', 'listItem', 'link', 'table', 'tableRow', 'tableCell', 'blockquote', 'break'
])
const exampleLanguages = new Set(['text', 'html', 'javascript', 'bash', 'json'])
const allowedQueries = new Set([
  'https://formward.eu/signup?next=/dashboard/new',
  'https://dash.cloudflare.com/?to=/:account/turnstile'
])

function publicLink(value) {
  if (['mailto:privacy@formward.eu', 'mailto:support@formward.eu'].includes(value)) return
  const url = new URL(value)
  if (![origin, 'https://modelcontextprotocol.io', 'https://dash.cloudflare.com'].includes(url.origin)
    || url.username || url.password || (url.search && !allowedQueries.has(url.href))
    || /[\\\s]|%(?:0a|0d|00)/i.test(value)) throw new Error('Review link')
}

function rejectSensitive(text) {
  for (const [email] of text.matchAll(/[\w.+%-]{1,64}@[\w.-]{1,253}\.[a-z]{2,}/gi)) {
    if (!/@example\.(com|org|net)$/i.test(email) &&
        !['attacker@evil.com', 'privacy@formward.eu', 'support@formward.eu'].includes(email)) {
      throw new Error('Review email address')
    }
  }
  if (/(?:-----BEGIN [^\n]*PRIVATE KEY|github_pat_|gh[pousr]_[a-z0-9]{20,}|fwk_(?:test|live)_[a-z0-9]{12,}|sk-[a-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|eyJ[a-z0-9_=-]{20,}\.|(?:postgres(?:ql)?|redis):\/\/|[a-z]:[\\/](?:Users|Dev)[\\/]|__next_f|\/_next\/static\/|Bearer\s+[a-z0-9._~-]{24,})/i.test(text)) {
    throw new Error('Unexpected sensitive or build content')
  }
}

function plainText(node) {
  return node.value ?? node.children?.map(plainText).join('') ?? ''
}

// Only ordinary Markdown, including inert fenced examples. Never evaluate MDX.
function safeMarkdown(node) {
  if (!markdown.has(node.type)) throw new Error('Unexpected markup')
  // Markdown escapes and character references can conceal token prefixes.
  if (typeof node.value === 'string') rejectSensitive(node.value)
  if (['paragraph', 'heading', 'tableCell'].includes(node.type)) {
    // Adjacent punctuation can make emphasis delimiters literal in Markdown.
    rejectSensitive(plainText(node).replaceAll('*', ''))
  }
  if (node.type === 'link') publicLink(node.url)
  if (node.type === 'code' && (!exampleLanguages.has(node.lang) || node.meta)) throw new Error('Review code block')
  node.children?.forEach(safeMarkdown)
}

export async function checkMdx(slug, text) {
  const match = /^---\ntitle: (".*")\ndescription: (".*")\n---\n\n([\s\S]+)$/.exec(text)
  if (!match || !text.endsWith('[View this page on Formward](' + origin + pagePath(slug) + ')\n')) {
    throw new Error('Missing header or canonical link')
  }
  for (const raw of match.slice(1, 3)) {
    const field = JSON.parse(raw)
    if (typeof field === 'string') rejectSensitive(field)
    if (typeof field !== 'string' || !field.trim() || /[<>{}\x00-\x1f]/.test(field)) throw new Error('Invalid metadata')
  }
  rejectSensitive(text)
  await compile(match[3], { remarkPlugins: [gfm, () => safeMarkdown] })
}
