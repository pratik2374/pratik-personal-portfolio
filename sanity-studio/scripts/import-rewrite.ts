/**
 * One-off: turn a rewritten Markdown version of a post back into Portable Text and
 * save it as a DRAFT of that post (never touches the published document).
 *
 *   DOC_ID=<id> MD=<rewritten.md> ORIG=<original.json> [DRY=1] npx sanity exec scripts/import-rewrite.ts --with-user-token
 *
 * Markdown subset: ##/###/#### headings, paragraphs, "> " quotes, "- " / "1. " list items,
 * **bold**, *italic*, `code`, [text](url). Lines "[[KEEP <type> <key> ...]]" re-insert the
 * original non-text block with that _key (images, code, diagrams, tables) unchanged.
 */
import {getCliClient} from 'sanity/cli'
import {readFileSync, writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'

type Span = {_type: 'span'; _key: string; text: string; marks: string[]}
type MarkDef = {_type: 'link'; _key: string; href: string}
type Block = {
  _type: 'block'
  _key: string
  style: string
  markDefs: MarkDef[]
  children: Span[]
  listItem?: 'bullet' | 'number'
  level?: number
}

const key = () => randomBytes(6).toString('hex')

function parseInline(text: string, markDefs: MarkDef[]): Span[] {
  const spans: Span[] = []
  const push = (t: string, marks: string[]) => {
    if (!t) return
    const last = spans[spans.length - 1]
    if (last && last.marks.join() === marks.join()) last.text += t
    else spans.push({_type: 'span', _key: key(), text: t, marks: [...marks]})
  }
  const walk = (s: string, marks: string[]) => {
    let buf = ''
    let i = 0
    const flush = () => {
      push(buf, marks)
      buf = ''
    }
    while (i < s.length) {
      const rest = s.slice(i)
      if (rest[0] === '`') {
        const end = s.indexOf('`', i + 1)
        if (end > i) {
          flush()
          push(s.slice(i + 1, end), [...marks, 'code'])
          i = end + 1
          continue
        }
      }
      if (rest.startsWith('**')) {
        const end = s.indexOf('**', i + 2)
        if (end > i + 2) {
          flush()
          walk(s.slice(i + 2, end), [...marks, 'strong'])
          i = end + 2
          continue
        }
      }
      if (rest[0] === '*' && rest[1] !== '*' && rest[1] !== ' ') {
        const end = s.indexOf('*', i + 1)
        if (end > i + 1 && s[end - 1] !== ' ') {
          flush()
          walk(s.slice(i + 1, end), [...marks, 'em'])
          i = end + 1
          continue
        }
      }
      const link = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/)
      if (link) {
        flush()
        const def: MarkDef = {_type: 'link', _key: key(), href: link[2]}
        markDefs.push(def)
        walk(link[1], [...marks, def._key])
        i += link[0].length
        continue
      }
      buf += s[i]
      i++
    }
    flush()
  }
  walk(text, [])
  return spans.length ? spans : [{_type: 'span', _key: key(), text: '', marks: []}]
}

function makeBlock(text: string, style: string, list?: 'bullet' | 'number'): Block {
  const markDefs: MarkDef[] = []
  const children = parseInline(text.trim(), markDefs)
  const b: Block = {_type: 'block', _key: key(), style, markDefs, children}
  if (list) {
    b.listItem = list
    b.level = 1
  }
  return b
}

export function markdownToBlocks(md: string, originalByKey: Map<string, unknown>) {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: unknown[] = []
  const used = new Set<string>()
  let para: string[] = []
  let quote: string[] = []
  const flushPara = () => {
    if (para.length) out.push(makeBlock(para.join(' '), 'normal'))
    para = []
  }
  const flushQuote = () => {
    if (quote.length) out.push(makeBlock(quote.join(' '), 'blockquote'))
    quote = []
  }
  const flushAll = () => {
    flushPara()
    flushQuote()
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const keep = line.match(/^\[\[KEEP \S+ ([A-Za-z0-9_-]+)/)
    if (keep) {
      flushAll()
      const original = originalByKey.get(keep[1])
      if (!original) throw new Error(`KEEP marker for unknown block key ${keep[1]}`)
      if (used.has(keep[1])) throw new Error(`KEEP marker ${keep[1]} used twice`)
      used.add(keep[1])
      out.push(original)
      // Skip the fenced copy of the code that follows the marker in the Markdown.
      if (lines[i + 1]?.startsWith('```')) {
        i += 2
        while (i < lines.length && !lines[i].startsWith('```')) i++
      }
      continue
    }
    if (!line.trim()) {
      flushAll()
      continue
    }
    const h = line.match(/^(#{2,4})\s+(.*)$/)
    if (h) {
      flushAll()
      out.push(makeBlock(h[2], `h${h[1].length}`))
      continue
    }
    if (line.startsWith('>')) {
      flushPara()
      quote.push(line.replace(/^>\s?/, ''))
      continue
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/)
    if (bullet) {
      flushAll()
      out.push(makeBlock(bullet[1], 'normal', 'bullet'))
      continue
    }
    const num = line.match(/^\s*\d+\.\s+(.*)$/)
    if (num) {
      flushAll()
      out.push(makeBlock(num[1], 'normal', 'number'))
      continue
    }
    flushQuote()
    para.push(line.trim())
  }
  flushAll()
  return {blocks: out, used}
}

async function main() {
  const {DOC_ID: docId, MD: mdPath, ORIG: originalPath} = process.env
  const dry = Boolean(process.env.DRY)
  if (!docId || !mdPath || !originalPath) throw new Error('set DOC_ID, MD and ORIG (and DRY=1 for a dry run)')

  const original = JSON.parse(readFileSync(originalPath, 'utf8'))
  const raw = readFileSync(mdPath, 'utf8')
  const title = raw.match(/^# (.+)$/m)?.[1]?.trim()
  const summary = raw.match(/^SUMMARY:\s*(.+)$/m)?.[1]?.trim()
  const body = raw.replace(/^# .+\n/m, '').replace(/^SUMMARY:.*\n/m, '')

  const originalByKey = new Map<string, unknown>()
  for (const b of original.content) if (b._type !== 'block') originalByKey.set(b._key, b)

  const {blocks, used} = markdownToBlocks(body, originalByKey)
  const missing = [...originalByKey.keys()].filter((k) => !used.has(k))
  if (missing.length) throw new Error(`Rewrite dropped ${missing.length} image/code block(s): ${missing.join(', ')}`)

  const draftId = `drafts.${docId}`
  const {_rev, _updatedAt, _createdAt, readTime, ...rest} = original
  void _rev
  void _updatedAt
  void _createdAt
  void readTime // dropped on purpose: the blog recalculates reading time from the new text
  const draft: Record<string, unknown> = {...rest, _id: draftId, title: title || original.title, summary: summary || original.summary, content: blocks}
  // Optional META env: search-result description (seo.metaDescription), only filled if empty.
  if (process.env.META && !original.seo?.metaDescription) {
    draft.seo = {...(original.seo || {}), metaDescription: process.env.META}
  }

  const words = body.replace(/\[\[KEEP[^\]]*\]\]/g, '').replace(/```[\s\S]*?```/g, '').split(/\s+/).filter(Boolean).length
  console.log(JSON.stringify({draftId, title: draft.title, blocks: blocks.length, originalBlocks: original.content.length, keptNonText: used.size, words}, null, 1))
  writeFileSync(mdPath.replace(/\.md$/, '.blocks.json'), JSON.stringify(draft, null, 1))
  if (dry) return

  const client = getCliClient({apiVersion: '2024-01-01'})
  const existing = await client.fetch(`*[_id == $id][0]._id`, {id: draftId}, {perspective: 'raw'})
  if (existing) throw new Error(`${draftId} already exists: not overwriting unsaved edits. Discard or publish it first.`)
  await client.create(draft)
  console.log(`Created ${draftId}. Review it in the studio, then Publish or Discard.`)
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
