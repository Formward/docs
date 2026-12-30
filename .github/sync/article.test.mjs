import assert from 'node:assert/strict'
import test from 'node:test'
import { convertArticle } from './article.mjs'

const url = 'https://formward.eu/docs/example'
const guide = '<li><a href="/docs/example" aria-current="page">Example</a></li>'
const home = '<li><a href="/docs">Home</a></li>'
const items = guide + home
const page = body => `<!doctype html>
<html lang="en"><head>
<link rel="canonical" href="${url}">
<meta name="description" content="Write &quot;hello&quot; to the console.">
</head><body>
<div class="docs-shell">
<aside class="docs-navigation">
<nav class="docs-desktop-nav" aria-label="Documentation"><ul>${items}</ul></nav>
<details class="docs-mobile-nav"><nav aria-label="Documentation"><ul>${items}</ul></nav></details>
</aside>
<article class="docs-content"><h1>Example &amp; test</h1>${body}</article>
</div></body></html>`
const convert = body => convertArticle(page(body), url)

test('exports the public article, metadata and documentation paths in menu order', () => {
  const result = convert(`<script type="application/ld+json">{"name":"graph"}</script>
<nav><a href="/docs/extra">Breadcrumb</a></nav>
<p>Updated <time>2026-01-02</time></p><p><a href="/docs"><strong>Home</strong></a></p>
<!-- ignored --><footer>Was this helpful?</footer>`)
  assert.deepEqual(result, {
    title: 'Example & test',
    pages: ['/docs/example', '/docs'],
    mdx: [
      '---', 'title: "Example & test"', 'description: "Write \\"hello\\" to the console."', '---',
      '', 'Updated 2026-01-02', '', '[**Home**](https://formward.eu/docs)',
      '', '[View this page on Formward](' + url + ')', ''
    ].join('\n')
  })
})

test('ignores the optional compliance link and links outside the two documentation menus', () => {
  const html = page('<p><a href="/docs/related">Related</a></p>')
    .replace('</aside>', '</aside><nav><a href="/docs/extra">Extra</a></nav>')
    .replace(items, items + '<li><a href="/compliance">Compliance</a></li>')
  assert.deepEqual(convertArticle(html, url).pages, ['/docs/example', '/docs'])
})

test('rejects missing, ambiguous or inconsistent documentation menus', () => {
  const html = page('<p>Text</p>')
  for (const bad of [
    html.replace('docs-desktop-nav', 'other'),
    html.replace('docs-mobile-nav', 'other'),
    html.replace('</aside>', '<nav class="docs-desktop-nav" aria-label="Documentation"></nav></aside>'),
    html.replace(items, home + guide),
    html.replace(items, guide),
    html.replaceAll(items, items + home),
    html.replaceAll(home, '<li hidden><a href="/docs">Home</a></li>'),
    html.replaceAll('>Home</a>', '> </a>'),
    html.replaceAll('>Home</a>', '><span hidden>Home</span></a>'),
    html.replaceAll('>Home</a>', '><svg aria-hidden="true"><title>Hidden</title></svg></a>'),
    html.replaceAll(home, '<li><span><a href="/docs">Home</a></span></li>'),
    html.replace('aria-current="page"', ''),
    html.replaceAll('aria-current="page"', 'aria-current="step"'),
    html.replaceAll('href="/docs"', 'aria-current="page" href="/docs"'),
    html.replaceAll('aria-current="page"', '').replaceAll('href="/docs"', 'aria-current="page" href="/docs"')
  ]) assert.throws(() => convertArticle(bad, url))
})

test('rejects paths that do not identify a unique public documentation page', () => {
  const html = page('<p>Text</p>')
  for (const path of ['/docs/index', '/docs/', '/docs/extra/part', '/docs/extra?mode=1',
    '/docs/extra#top', '/docs/../extra', '/docs/%65xtra', '//example.org/docs', '/other']) {
    assert.throws(() => convertArticle(html.replaceAll('href="/docs"', 'href="' + path + '"'), url))
  }
})

test('keeps multiline examples byte-for-byte, including indentation and blank lines', () => {
  const { mdx } = convert('<ol><li>Install</li><li>Try this' +
    '<pre><button>Copy</button><code><span>const</span> x = {\n\n\n  y: 1\n}</code></pre></li></ol>' +
    '<pre><code>&lt;input type="text"&gt;</code></pre><pre><code>{"a":2}</code></pre>')
  assert(mdx.includes('1. Install\n2. Try this\n\n```javascript\nconst x = {\n\n\n  y: 1\n}\n```'))
  assert(mdx.includes('```html\n<input type="text">\n```\n\n```json\n{"a":2}\n```'))
  assert(!mdx.includes('Copy'))
})

test('handles quotations, tables, example addresses and MDX metacharacters', () => {
  const { mdx } = convert('<aside><p>One</p><p>Two</p></aside><p>{x} &lt;y&gt; hello@example.com</p>' +
    '<table><tr><th>One</th><th>Two</th></tr><tr><td>a|b</td><td><code>ok</code></td></tr></table>')
  assert(mdx.includes('> One\n>\n> Two'))
  assert(mdx.includes('&#123;x&#125; &lt;y&gt; `hello@example.com`'))
  assert(mdx.includes('| One | Two |\n| --- | --- |\n| a\\|b | `ok` |'))
})

test('rejects ambiguous or non-public pages and unexpected navigation', () => {
  const html = page('<p>Text</p>')
  for (const bad of [
    html.replace('lang="en"', 'lang="de"'),
    html.replace(url, url + '/other'),
    html.replace('canonical', 'alternate'),
    html.replace('</head>', '<meta name="robots" content="noindex"></head>'),
    html.replace('</head>', '<meta http-equiv="refresh" content="0"></head>'),
    html.replace('class="docs-content"', 'class="login"'),
    html.replace('<article', '<article class="docs-content"></article><article'),
    html.replace('<h1>', '<h1>Extra</h1><h1>'),
    html.replace('<h1>', '<h1>]('),
    html.replace('href="/docs/example"', 'href="/docs/other"'),
    html.replace('href="/docs"', 'href="/docs/unexpected/path"'),
    html.replace('class="docs-shell"', 'hidden class="docs-shell"')
  ]) assert.throws(() => convertArticle(bad, url))
  assert.throws(() => convertArticle(html, 'https://example.com/docs/example'))
})

test('rejects hidden, interactive and unknown article elements', () => {
  for (const body of [
    '<div hidden>Hidden</div>', '<span aria-hidden="true">Hidden</span>',
    '<p class="sr-only">Hidden</p>', '<div style="display:none">Hidden</div>',
    '<p onclick="void 0">Click</p>', '<script>void 0</script>',
    '<script type="application/ld+json" src="/code"></script>',
    '<form><input></form>', '<iframe></iframe>', '<p>text\u202ereversed</p>'
  ]) assert.throws(() => convert('<p>Text</p>' + body))
})

test('rejects missing or malformed code examples and inconsistent tables', () => {
  for (const body of [
    '<pre>unwrapped</pre>', '<pre><code>```</code></pre>',
    '<pre><code>a</code><code>b</code></pre>', '<pre><code><img></code></pre>',
    '<ol><li><pre><code>curl /</code></pre></li><li>Next</li></ol>',
    '<footer><pre><code>lost</code></pre></footer>',
    '<table><tr><th>Title</th></tr><tr><td>x</td><td>y</td></tr></table>'
  ]) assert.throws(() => convert('<p>Text</p>' + body))
})

test('validates article link destinations and resolves fragments against the current page', () => {
  assert.ok(convert('<a href="mailto:support@formward.eu">Help</a>').mdx.includes('[Help](mailto:support@formward.eu)'))
  assert.throws(() => convert('<a href="mailto:personal@other.invalid">Help</a>'))
  const { mdx } = convert('<a href="#section">Section</a>')
  assert(mdx.includes('[Section](' + url + '#section)'))
  for (const href of [
    'http://formward.eu', '//example.com', 'https://example.com', 'https://formward.eu:8080',
    'https://user@formward.eu', 'javascript:void(0)', '/docs/../other', '/docs)![image](/a', '/docs/%'
  ]) assert.throws(() => convert('<a href="' + href + '">Test</a>'))
})
