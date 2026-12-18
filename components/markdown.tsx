import { Fragment, type ReactNode } from "react"

// Inline markdown as written in are.na descriptions: [links](url) or
// [links](<url>), **bold**, *italic* / _italic_, `code`, and line breaks.
// Order matters: bold before italic.
const INLINE_RE =
  /\[([^\]]*)\]\((?:<([^>]*)>|([^)\s]*))\)|\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*|(?<!\w)_(.+?)_(?!\w)|`([^`]+)`/

function safeHref(url: string): string | null {
  if (/^(https?:|mailto:)/i.test(url)) return url
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(url)) return `https://${url}`
  return null
}

function renderInline(text: string, key = 0): ReactNode[] {
  const nodes: ReactNode[] = []
  let rest = text
  while (rest) {
    const match = INLINE_RE.exec(rest)
    if (!match) {
      nodes.push(rest)
      break
    }
    if (match.index > 0) nodes.push(rest.slice(0, match.index))
    const [whole, linkText, angleUrl, bareUrl, bold1, bold2, italic1, italic2, code] = match
    const k = `${key}-${nodes.length}`
    if (linkText !== undefined) {
      const href = safeHref(angleUrl ?? bareUrl)
      const inner = renderInline(linkText, nodes.length)
      nodes.push(
        href ? (
          <a key={k} href={href} target="_blank" rel="noopener noreferrer" className="link">
            {inner}
          </a>
        ) : (
          <Fragment key={k}>{inner}</Fragment>
        )
      )
    } else if (bold1 ?? bold2) {
      nodes.push(<strong key={k}>{renderInline(bold1 ?? bold2, nodes.length)}</strong>)
    } else if (italic1 ?? italic2) {
      nodes.push(<em key={k}>{renderInline(italic1 ?? italic2, nodes.length)}</em>)
    } else if (code) {
      nodes.push(<code key={k}>{code}</code>)
    }
    rest = rest.slice(match.index + whole.length)
  }
  return nodes
}

/** Renders a short markdown string (inline formatting + line breaks). */
export default function Markdown({ children }: { children: string }) {
  const lines = children.split("\n")
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 ? <br /> : null}
          {renderInline(line, i)}
        </Fragment>
      ))}
    </>
  )
}
