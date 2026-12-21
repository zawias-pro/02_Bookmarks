const svgNamespace = 'xmlns="http://www.w3.org/2000/svg"'
const defaultViewBox = '0 0 256 256'
// The rasterizer draws every svg into a large square first; the viewBox keeps the original aspect.
const renderedSize = 512

const attribute = (tag: string, name: string) => {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

const setAttribute = (tag: string, name: string, value: string) => {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+)`, 'i')
  if (pattern.test(tag)) return tag.replace(pattern, `${name}="${value}"`)
  return tag.replace(/(\s*\/?>)$/, (end) => ` ${name}="${value}"${end}`)
}

const lengthValue = (value: string | undefined) => {
  if (!value) return undefined
  const match = /^\s*([0-9]*\.?[0-9]+)(?:px)?\s*$/i.exec(value)
  return match ? Number(match[1]) : undefined
}

const viewBoxSize = (value: string | undefined) => {
  if (!value) return undefined
  const parts = value.trim().split(/[\s,]+/).map(Number)
  if (parts.length !== 4 || !parts.every((part) => Number.isFinite(part))) return undefined
  if (parts[2] <= 0 || parts[3] <= 0) return undefined
  return { width: parts[2], height: parts[3] }
}

// Browsers render an svg without a viewBox at its intrinsic size instead of scaling it with the
// img box, so icons like Jira's draw tiny in a corner. This fixes the root tag before rasterizing.
const prepareSvg = (markup: string) => {
  const root = /<svg\b[^>]*>/i.exec(markup)
  if (!root) return markup
  let tag = root[0]
  if (!/\bxmlns\s*=/.test(tag)) tag = tag.replace(/<svg\b/i, `<svg ${svgNamespace}`)
  let size = viewBoxSize(attribute(tag, 'viewBox'))
  if (!size) {
    const width = lengthValue(attribute(tag, 'width'))
    const height = lengthValue(attribute(tag, 'height'))
    const viewBox = width && height ? `0 0 ${width} ${height}` : defaultViewBox
    size = width && height ? { width, height } : { width: 256, height: 256 }
    tag = setAttribute(tag, 'viewBox', viewBox)
  }
  tag = setAttribute(tag, 'width', String(renderedSize))
  tag = setAttribute(tag, 'height', String(Math.max(1, Math.round(renderedSize * size.height / size.width))))
  return markup.replace(root[0], tag)
}

export { prepareSvg }
