/**
 * Rich-text conversion for chapter 1 (the prose chapter).
 *
 * The editor stores HTML (TipTap). The Markdown/AsciiDoc exporters need plain
 * markup, and the importers need to turn it back into HTML. Both directions
 * cover the subset the starter kit produces: headings (h1–h6), paragraphs,
 * bullet/numbered lists (flat), bold, italic, inline code and horizontal
 * rules. Nothing fancy — a spec's introduction does not need more, and a
 * small deterministic converter is testable without dependencies.
 */

/* ---------- HTML → Markdown ---------- */

function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as Element
  const inner = Array.from(el.childNodes).map(inlineMarkdown).join('')
  switch (el.tagName) {
    case 'STRONG':
    case 'B':
      return inner.trim() ? `**${inner}**` : ''
    case 'EM':
    case 'I':
      return inner.trim() ? `*${inner}*` : ''
    case 'CODE':
      return `\`${inner}\``
    case 'BR':
      return '  \n'
    case 'DEL':
    case 'S':
    case 'STRIKE':
      return `~~${inner}~~`
    default:
      return inner
  }
}

function blockMarkdown(el: Element, headingShift: number): string | null {
  const headingLevel = (tagLevel: number): string => '#'.repeat(Math.min(6, Math.max(1, tagLevel + headingShift)))
  switch (el.tagName) {
    case 'H1': return `${headingLevel(1)} ${inlineMarkdown(el).replace(/\s+/g, ' ').trim()}`
    case 'H2': return `${headingLevel(2)} ${inlineMarkdown(el).replace(/\s+/g, ' ').trim()}`
    case 'H3': return `${headingLevel(3)} ${inlineMarkdown(el).replace(/\s+/g, ' ').trim()}`
    case 'H4': return `${headingLevel(4)} ${inlineMarkdown(el).replace(/\s+/g, ' ').trim()}`
    case 'H5': return `${headingLevel(5)} ${inlineMarkdown(el).replace(/\s+/g, ' ').trim()}`
    case 'H6': return `${headingLevel(6)} ${inlineMarkdown(el).replace(/\s+/g, ' ').trim()}`
    case 'P': {
      const text = inlineMarkdown(el).replace(/\s+/g, ' ').trim()
      return text ? text : null
    }
    case 'HR':
      return '***'
    case 'BLOCKQUOTE': {
      const inner = Array.from(el.children).length > 0
        ? Array.from(el.children).map(c => blockMarkdown(c, 0)).filter(Boolean).join('\n\n')
        : inlineMarkdown(el).replace(/\s+/g, ' ').trim()
      return inner ? inner.split('\n').map(line => `> ${line}`).join('\n') : null
    }
    case 'UL':
    case 'OL': {
      const ordered = el.tagName === 'OL'
      const items = Array.from(el.children).filter(c => c.tagName === 'LI')
      return items
        .map((li, i) => {
          const marker = ordered ? `${i + 1}.` : '-'
          // flatten nested lists into the same level (the subset we support)
          const text = inlineMarkdown(li).replace(/\s+/g, ' ').trim()
          return `${marker} ${text}`
        })
        .join('\n')
    }
    default:
      return inlineMarkdown(el).replace(/\s+/g, ' ').trim() || null
  }
}

/**
 * @param headingShift shifts heading levels (the whole-document exporters
 *   pass +1 so the introduction's h2/h3 nest under the `## 1. Introduction`
 *   chapter heading instead of colliding with it).
 */
export function htmlToMarkdown(html: string, headingShift = 0): string {
  if (!html.trim()) return ''
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const blocks = Array.from(parsed.body.children)
    .map(el => blockMarkdown(el, headingShift))
    .filter((b): b is string => b !== null && b.trim() !== '')
  return blocks.join('\n\n')
}

/* ---------- Markdown → HTML ---------- */

function inlineHtml(text: string): string {
  let out = escapeHtml(text)
  // inline code first, so its content is not formatted further
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return out
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Parse the flat markdown subset into HTML. Lists are single-level; anything
 * else becomes a paragraph. Blank lines separate blocks.
 *
 * @param headingShift shifts heading levels (importers pass -1 to undo the
 *   +1 the whole-document exporter applied).
 */
export function markdownToHtml(markdown: string, headingShift = 0): string {
  const lines = markdown.split('\n')
  const blocks: string[] = []
  let listType: 'ul' | 'ol' | null = null
  let listItems: string[] = []

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push(`<${listType}>${listItems.map(item => `<li>${item}</li>`).join('')}</${listType}>`)
    }
    listType = null
    listItems = []
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    const bullet = line.match(/^[-*]\s+(.*)$/)
    const numbered = line.match(/^\d+[.)]\s+(.*)$/)

    if (heading) {
      flushList()
      const level = Math.min(6, Math.max(1, heading[1].length + headingShift))
      blocks.push(`<h${level}>${inlineHtml(heading[2].trim())}</h${level}>`)
    } else if (bullet) {
      if (listType !== 'ul') { flushList(); listType = 'ul' }
      listItems.push(inlineHtml(bullet[1].trim()))
    } else if (numbered) {
      if (listType !== 'ol') { flushList(); listType = 'ol' }
      listItems.push(inlineHtml(numbered[1].trim()))
    } else if (line.trim() === '') {
      flushList()
    } else if (line.trim() === '***' || line.trim() === '---') {
      flushList()
      blocks.push('<hr>')
    } else if (line.startsWith('> ')) {
      flushList()
      blocks.push(`<blockquote><p>${inlineHtml(line.slice(2).trim())}</p></blockquote>`)
    } else {
      flushList()
      blocks.push(`<p>${inlineHtml(line.trim())}</p>`)
    }
  }
  flushList()
  return blocks.join('')
}

/**
 * Convert HTML to AsciiDoc markup — same subset as the markdown converter:
 * headings become `==`/`===`, bold `*strong*`, italic `_em_`, lists `- `.
 *
 * @param headingShift shifts heading levels (the whole-document exporter
 *   passes +1 so introduction headings nest under `== N.` chapter headings).
 */
export function htmlToAsciiDoc(html: string, headingShift = 0): string {
  if (!html.trim()) return ''
  const parsed = new DOMParser().parseFromString(html, 'text/html')

  const inlineAdoc = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const el = node as Element
    const inner = Array.from(el.childNodes).map(inlineAdoc).join('')
    switch (el.tagName) {
      case 'STRONG':
      case 'B':
        return inner.trim() ? `*${inner}*` : ''
      case 'EM':
      case 'I':
        return inner.trim() ? `_${inner}_` : ''
      case 'CODE':
        return `\`${inner}\``
      case 'BR':
        return " +\n"
      default:
        return inner
    }
  }

  const adocHeading = (htmlLevel: number): string =>
    '='.repeat(Math.min(5, Math.max(2, htmlLevel + headingShift)))

  const blocks = Array.from(parsed.body.children).flatMap((el): string[] => {
    const text = inlineAdoc(el).replace(/\s+/g, ' ').trim()
    switch (el.tagName) {
      case 'H1': return [`${adocHeading(1)} ${text}`]
      case 'H2': return [`${adocHeading(2)} ${text}`]
      case 'H3': return [`${adocHeading(3)} ${text}`]
      case 'H4': return [`${adocHeading(4)} ${text}`]
      case 'H5': return [`${adocHeading(5)} ${text}`]
      case 'H6': return [`${adocHeading(6)} ${text}`]
      case 'HR': return ["'''"]
      case 'UL':
      case 'OL': {
        const ordered = el.tagName === 'OL'
        // one block per list: items stay contiguous (blocks join with a blank line)
        const items = Array.from(el.children)
          .filter(c => c.tagName === 'LI')
          .map((li, i) => (ordered ? `${i + 1}. ` : '- ') + inlineAdoc(li).replace(/\s+/g, ' ').trim())
        return items.length > 0 ? [items.join('\n')] : []
      }
      default:
        return text ? [text] : []
    }
  })
  return blocks.join('\n\n')
}

/**
 * AsciiDoc → HTML for the import path. Flat subset: headings, lists,
 * paragraphs, *bold*, _italic_, `code`.
 *
 * @param headingShift shifts heading levels (importers pass -1 to undo the
 *   +1 the whole-document exporter applied).
 */
export function asciiDocToHtml(asciidoc: string, headingShift = 0): string {
  const lines = asciidoc.split('\n')
  const blocks: string[] = []
  let listType: 'ul' | 'ol' | null = null
  let listItems: string[] = []

  const inline = (text: string): string => {
    let out = escapeHtml(text)
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>')
    out = out.replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
    out = out.replace(/_([^_\n]+)_/g, '<em>$1</em>')
    return out
  }

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push(`<${listType}>${listItems.map(item => `<li>${item}</li>`).join('')}</${listType}>`)
    }
    listType = null
    listItems = []
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    const heading = line.match(/^(={1,6})\s+(.*)$/)
    const bullet = line.match(/^-\s+(.*)$/)
    const numbered = line.match(/^\d+[.)]\s+(.*)$/)

    if (heading) {
      flushList()
      const level = Math.min(6, Math.max(1, heading[1].length + headingShift))
      blocks.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`)
    } else if (bullet) {
      if (listType !== 'ul') { flushList(); listType = 'ul' }
      listItems.push(inline(bullet[1].trim()))
    } else if (numbered) {
      if (listType !== 'ol') { flushList(); listType = 'ol' }
      listItems.push(inline(numbered[1].trim()))
    } else if (line.trim() === '') {
      flushList()
    } else if (line.trim() === "'''") {
      flushList()
      blocks.push('<hr>')
    } else {
      flushList()
      blocks.push(`<p>${inline(line.trim())}</p>`)
    }
  }
  flushList()
  return blocks.join('')
}
