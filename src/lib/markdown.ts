import { createElement, Fragment, type ReactNode } from 'react'

type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'paragraph'; lines: string[] }

function parseBlocks(source: string): Block[] {
  const blocks: Block[] = []
  const chunks = source.replace(/\r\n/g, '\n').trim().split(/\n{2,}/)
  for (const chunk of chunks) {
    const trimmed = chunk.trim()
    if (!trimmed) continue
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed)
    if (headingMatch) {
      blocks.push({ type: 'heading', level: headingMatch[1].length as 1 | 2 | 3 | 4, text: headingMatch[2].trim() })
      continue
    }
    const lines = trimmed.split('\n').map((l) => l.trim())
    if (lines.every((l) => /^[-*]\s+/.test(l))) {
      blocks.push({ type: 'list', items: lines.map((l) => l.replace(/^[-*]\s+/, '')) })
      continue
    }
    blocks.push({ type: 'paragraph', lines })
  }
  return blocks
}

const INLINE_PATTERN =
  /(?<bold>\*\*(?<boldStar>.+?)\*\*|(?:^|(?<=[^\w_]))__(?<boldUnderscore>[^_\n]+)__(?:$|(?=[^\w_])))|(?<image>!\[(?<imageAlt>[^\]]*)\]\((?<imageSrc>[^)]+)\))|(?<link>\[(?<linkText>[^\]]+)\]\((?<linkHref>[^)]+)\))|(?<code>`(?<codeText>[^`]+)`)|(?<italic>(?:^|(?<=[^\w_]))_(?<italicText>[^_\n]+)_(?:$|(?=[^\w_])))/

type ResolveImageSrc = (src: string) => string

function renderInline(text: string, keyPrefix: string, resolveImageSrc: ResolveImageSrc): ReactNode[] {
  const nodes: ReactNode[] = []
  let rest = text
  let i = 0
  while (rest.length > 0) {
    const m = INLINE_PATTERN.exec(rest)
    if (!m?.groups) {
      nodes.push(rest)
      break
    }
    if (m.index > 0) nodes.push(rest.slice(0, m.index))
    const key = `${keyPrefix}-${i++}`
    const g = m.groups
    if (g.bold !== undefined) nodes.push(createElement('strong', { key }, g.boldStar ?? g.boldUnderscore))
    else if (g.image !== undefined)
      nodes.push(createElement('img', { key, src: resolveImageSrc(g.imageSrc!), alt: g.imageAlt, className: 'help-doc-image' }))
    else if (g.link !== undefined) nodes.push(createElement('a', { key, href: g.linkHref, target: '_blank', rel: 'noreferrer' }, g.linkText))
    else if (g.code !== undefined) nodes.push(createElement('code', { key }, g.codeText))
    else if (g.italic !== undefined) nodes.push(createElement('em', { key }, g.italicText))
    rest = rest.slice(m.index + m[0].length)
  }
  return nodes
}

const IDENTITY_RESOLVE: ResolveImageSrc = (src) => src

export function renderMarkdown(source: string, resolveImageSrc: ResolveImageSrc = IDENTITY_RESOLVE): ReactNode {
  return createElement(
    Fragment,
    null,
    parseBlocks(source).map((block, blockIndex) => {
      const key = `b${blockIndex}`
      if (block.type === 'heading') {
        return createElement(`h${block.level + 1}`, { key }, block.text)
      }
      if (block.type === 'list') {
        return createElement(
          'ul',
          { key },
          block.items.map((item, i) => createElement('li', { key: i }, renderInline(item, `${key}-${i}`, resolveImageSrc))),
        )
      }
      if (block.lines.length === 1 && /^!\[[^\]]*\]\([^)]+\)$/.test(block.lines[0])) {
        const m = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(block.lines[0])!
        return createElement('img', { key, src: resolveImageSrc(m[2]), alt: m[1], className: 'help-doc-image' })
      }
      return createElement(
        'p',
        { key },
        block.lines.flatMap((line, i) =>
          i === 0 ? renderInline(line, `${key}-${i}`, resolveImageSrc) : [createElement('br', { key: `${key}-br${i}` }), ...renderInline(line, `${key}-${i}`, resolveImageSrc)],
        ),
      )
    }),
  )
}
