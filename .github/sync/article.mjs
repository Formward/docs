import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'

const origin = 'https://formward.eu'
const docsPath = /^\/docs(?:\/(?!index$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*)?$/
const block = value => value.trim() ? '\n\n' + value.trim() + '\n\n' : ''

function destination(href, base) {
  if (['mailto:privacy@formward.eu', 'mailto:support@formward.eu'].includes(href)) return href
  assert(href && /^(?:\/(?!\/)|https:\/\/|#)/.test(href), 'Expected a public link')
  assert(!/[\s\\`<>{}()[\]]|%(?![\da-f]{2})/i.test(href), 'Malformed link')
  assert(URL.canParse(href, base), 'Malformed link')
  const target = new URL(href, base)
  const absolute = href.startsWith('#') ? base + href : href.startsWith('/') ? origin + href : href
  assert(absolute === target.href || absolute === target.origin, 'Malformed link')
  assert(!target.username && !target.password && !target.port &&
    [origin, 'https://modelcontextprotocol.io', 'https://dash.cloudflare.com'].includes(target.origin),
    'Unapproved link destination')
  return href === target.origin ? href : target.href
}

function prose(text) {
  return text.replace(/\s+/g, ' ')
    .replace(/[\\*`_[\]]/g, '\\$&')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('{', '&#123;').replaceAll('}', '&#125;')
    // Keep example addresses from becoming clickable mail links.
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, address =>
      /^(privacy|support)@formward\.eu$/.test(address) ? address : '`' + address + '`')
}

function language(code) {
  const start = code.trimStart()
  if (start.startsWith('<')) return 'html'
  if (/^(curl|npx|npm|pnpm) /.test(start)) return 'bash'
  if (/^(import |\/\/|const |async |function |let |await |fetch\(|app\.|document\.)/.test(start)) return 'javascript'
  if (/^[[{]/.test(start)) {
    try {
      JSON.parse(start)
      return 'json'
    } catch { /* Partial examples are plain text. */ }
  }
  return 'text'
}

function visible(el) {
  assert(!el.getAttributeNames().some(name => /^(?:style$|hidden$|inert$|on)/i.test(name)) &&
    !/^true$/i.test(el.getAttribute('aria-hidden')?.trim()) &&
    !/(?:^|[\s:])(?:hidden|sr-only|invisible|opacity-0)(?:\s|$)/.test(el.className),
    'Unexpected hidden or interactive content')
}

function cleanArticle(article) {
  // Ignore page controls, breadcrumbs, on-page navigation and structured data.
  for (const script of article.querySelectorAll('script')) {
    assert(script.type === 'application/ld+json' && !script.hasAttribute('src'),
      'Unexpected script in article')
  }
  for (const el of article.querySelectorAll('nav, footer, script')) el.remove()
  for (const button of article.querySelectorAll('pre > button')) {
    assert(button.textContent.trim() === 'Copy', 'Unexpected code control')
    button.remove()
  }
  for (let el = article; el; el = el.parentElement) visible(el)
  for (const el of article.querySelectorAll('*')) visible(el)
  for (const pre of article.querySelectorAll('pre')) {
    assert(pre.children.length === 1 && pre.firstElementChild.matches('code') &&
      pre.textContent === pre.firstElementChild.textContent, 'Malformed code example')
  }
  assert(!article.querySelector('code :not(span), kbd :not(span)'), 'Unexpected code markup')

  // Keep the command following the last step outside the list. Indenting a
  // multi-line example would otherwise alter the copyable command.
  for (const pre of article.querySelectorAll('li > pre')) {
    const item = pre.parentElement
    const last = [...item.childNodes].filter(node =>
      node.nodeType === 1 || (node.nodeType === 3 && node.data.trim())).at(-1)
    assert(!item.nextElementSibling && last === pre, 'Expected a code example at the end of the last step')
    item.parentElement.after(pre)
  }
}

function navigation(shell, current) {
  const sidebars = shell.querySelectorAll(':scope > aside.docs-navigation')
  assert(sidebars.length === 1, 'Expected one documentation sidebar')
  const sidebar = sidebars[0]

  function menu(selector) {
    const menus = sidebar.querySelectorAll(selector)
    assert(menus.length === 1, 'Missing or duplicate documentation menu')
    const nav = menus[0]
    const links = [...nav.querySelectorAll(':scope > ul > li > a[href]')]
    assert(links.length === nav.querySelectorAll('a').length, 'Unexpected documentation menu structure')
    const active = links.filter(link => link.hasAttribute('aria-current'))
    assert(active.length === 1 && active[0].getAttribute('aria-current') === 'page' &&
      active[0].getAttribute('href') === current, 'Unexpected active documentation page')

    const paths = new Set()
    for (const link of links) {
      for (let el = link; el !== shell; el = el.parentElement) visible(el)
      // The public menu uses decorative SVGs followed by a plain label.
      for (const icon of link.querySelectorAll('svg[aria-hidden="true"]')) icon.remove()
      assert(link.textContent.trim() && !link.children.length, 'Expected a visible menu label')
      const path = link.getAttribute('href')
      if (path === '/compliance') continue
      assert(docsPath.test(path) && !paths.has(path), 'Invalid or duplicate documentation path')
      paths.add(path)
    }
    return [...paths]
  }

  const desktop = menu(':scope > nav.docs-desktop-nav[aria-label="Documentation"]')
  const mobile = menu(':scope > details.docs-mobile-nav > nav[aria-label="Documentation"]')
  assert(desktop.join('\n') === mobile.join('\n'), 'Documentation menus disagree')
  return desktop
}

function extract(document, url) {
  const shells = document.querySelectorAll('.docs-shell')
  const articles = document.querySelectorAll('article.docs-content')
  const canonical = document.head.querySelectorAll('link[rel~="canonical"]')
  const description = document.head.querySelectorAll('meta[name="description"]')
  assert(canonical.length === 1 && canonical[0].getAttribute('href') === url, 'Mismatched canonical URL')
  assert(document.documentElement.lang === 'en' && !document.querySelector('base, meta[http-equiv="refresh" i]') &&
    ![...document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')]
      .some(el => /\b(noindex|none|noarchive)\b/i.test(el.content)), 'Expected public English documentation')
  assert(shells.length === 1 && articles.length === 1 && shells[0].contains(articles[0]),
    'Expected one documentation article')
  const article = articles[0]
  const pages = navigation(shells[0], url.slice(origin.length))

  const exampleCount = article.querySelectorAll('pre').length
  cleanArticle(article)
  const headings = article.querySelectorAll('h1')
  const title = headings[0]?.textContent.trim()
  const summary = description[0]?.content.trim()
  assert(headings.length === 1 && !headings[0].children.length && title &&
    description.length === 1 && summary, 'Missing or ambiguous article metadata')
  assert(!/[\r\n<>{}]/.test(title + summary) && !/[\[\]\\`]/.test(title), 'Unsafe article metadata')
  headings[0].remove()
  const examples = []
  const children = el => [...el.childNodes].map(render).join('')
  function render(el) {
    if (el.nodeType === 8) return ''
    if (el.nodeType === 3) return prose(el.data)
    const tag = el.localName
    switch (tag) {
      case 'p': case 'div': case 'section':
        return block(children(el))
      case 'span': case 'time':
        return children(el)
      case 'br':
        return ' '
      case 'h2': case 'h3': case 'h4':
        return block('#'.repeat(Number(tag[1])) + ' ' + children(el).trim())
      case 'strong': case 'em': {
        const marker = tag === 'strong' ? '**' : '*'
        return marker + children(el).trim() + marker
      }
      case 'a':
        return '[' + children(el).trim() + '](' + destination(el.getAttribute('href'), url) + ')'
      case 'kbd': case 'code': {
        const value = el.textContent
        assert(value && !/\n|``/.test(value), 'Unsupported inline code')
        return value.includes('`') ? '`` ' + value + ' ``' : '`' + value + '`'
      }
      case 'pre': {
        const value = el.textContent.replace(/^\n+|\n+$/g, '')
        assert(value.trim() && !value.includes('```'), 'Unsafe or empty code example')
        examples.push(value)
        return block('```' + language(value) + '\n' + value + '\n```')
      }
      case 'aside':
        return block('> ' + children(el).trim().replace(/\n{2,}/g, '\n>\n> '))
      case 'ul': case 'ol': {
        assert([...el.childNodes].every(node => node.localName === 'li' || node.nodeType === 8 ||
          (node.nodeType === 3 && !node.data.trim())), 'Unexpected list markup')
        return block([...el.children].map((item, index) =>
          (tag === 'ul' ? '- ' : (index + 1) + '. ') + children(item).trim().replaceAll('\n', '\n    ')
        ).join('\n'))
      }
      case 'table': {
        assert(!el.querySelector(':not(thead, tbody, tr, th, td, strong, em, br, code, span, a), [rowspan], [colspan]'),
          'Unsupported table markup')
        const rows = [...el.rows].map(row => [...row.cells]
          .map(cell => children(cell).trim().replaceAll('|', '\\|').replaceAll('\n', ' ')))
        assert(rows.length && rows[0].length && rows.every(row => row.length === rows[0].length),
          'Expected a rectangular table')
        rows.splice(1, 0, rows[0].map(() => '---'))
        return block(rows.map(row => '| ' + row.join(' | ') + ' |').join('\n'))
      }
      default:
        throw new Error('Unsupported article element')
    }
  }

  // Normalize spacing only outside fenced examples.
  const body = children(article).split('```')
    .map((part, i) => i % 2 ? part : part.replace(/\n{3,}/g, '\n\n')).join('```').trim()
  assert(body && examples.length === exampleCount &&
    examples.every(value => body.includes('\n' + value + '\n```')), 'Empty article or lost code example')
  const mdx = '---\ntitle: ' + JSON.stringify(title) + '\ndescription: ' + JSON.stringify(summary) +
    '\n---\n\n' + body + '\n\n[View this page on Formward](' + url + ')\n'
  assert(!/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069\ufffd]/.test(mdx), 'Unexpected control character')
  return { mdx, title, pages }
}

export function convertArticle(html, url) {
  assert(url.startsWith(origin) && docsPath.test(url.slice(origin.length)), 'Invalid docs URL')
  // Leave script execution and external resource loading disabled.
  const { window } = new JSDOM(html, { virtualConsole: new VirtualConsole() })
  try {
    return extract(window.document, url)
  } finally {
    window.close()
  }
}
