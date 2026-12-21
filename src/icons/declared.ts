const candidatePaths = [
  '/favicon.svg',
  '/favicon.png',
  '/favicon-32x32.png',
  '/favicon-16x16.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/apple-touch-icon-precomposed.png',
  '/Content/favicon.ico',
  '/icon.svg',
  '/icon.png',
]

const iconCandidates = (link: string) => {
  const origin = new URL(link).origin
  return candidatePaths.map((path) => `${origin}${path}`)
}

const decodeEntities = (value: string | undefined) => value
  ?.replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')

const attribute = (tag: string, name: string) => {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'))
  return decodeEntities(match?.[1] ?? match?.[2] ?? match?.[3])
}

const baseUrlFor = (html: string, baseUrl: string) => {
  const base = /<base\b[^>]*>/i.exec(html)
  const href = base ? attribute(base[0], 'href') : undefined
  if (!href) return baseUrl
  try {
    return new URL(href, baseUrl).href
  } catch {
    return baseUrl
  }
}

const declaredSize = (sizes: string | undefined, type: string | undefined, url: string) => {
  if (sizes && /\bany\b/i.test(sizes)) return 512
  let largest = 0
  for (const match of (sizes ?? '').matchAll(/(\d+)x(\d+)/gi)) {
    largest = Math.max(largest, Number(match[1]), Number(match[2]))
  }
  if (largest > 0) return largest
  const vector = /svg/i.test(type ?? '') || /\.svg(?:$|[?#])/i.test(url)
  return vector ? 512 : 0
}

const sortIcons = (icons: { url: string; size: number; index: number }[]) =>
  [...new Set(icons
    .sort((left, right) => right.size - left.size || left.index - right.index)
    .map((icon) => icon.url))]

const pickDeclaredIcon = (html: string, baseUrl: string) => {
  const resolvedBase = baseUrlFor(html, baseUrl)
  const icons = (html.match(/<link\b[^>]*>/gi) ?? []).flatMap((tag, index) => {
    const rel = attribute(tag, 'rel') ?? ''
    const tokens = rel.toLowerCase().split(/\s+/)
    const isIcon = tokens.includes('icon') || tokens.includes('apple-touch-icon') || tokens.includes('apple-touch-icon-precomposed')
    const href = attribute(tag, 'href')
    const media = attribute(tag, 'media')
    if (!isIcon || !href || (media && /dark/i.test(media))) return []
    try {
      const url = new URL(href, resolvedBase).href
      return [{ url, size: declaredSize(attribute(tag, 'sizes'), attribute(tag, 'type'), url), index }]
    } catch {
      return []
    }
  })
  return sortIcons(icons)
}

const pickManifestUrl = (html: string, baseUrl: string) => {
  const resolvedBase = baseUrlFor(html, baseUrl)
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = attribute(tag, 'rel') ?? ''
    if (!rel.toLowerCase().split(/\s+/).includes('manifest')) continue
    const href = attribute(tag, 'href')
    if (!href) continue
    try {
      return new URL(href, resolvedBase).href
    } catch {
      continue
    }
  }
  return undefined
}

const parseManifestIcons = (json: string, manifestUrl: string) => {
  let manifest: unknown
  try {
    manifest = JSON.parse(json)
  } catch {
    return []
  }
  if (typeof manifest !== 'object' || manifest === null) return []
  const icons = (manifest as { icons?: unknown }).icons
  if (!Array.isArray(icons)) return []
  const entries = icons.flatMap((entry, index) => {
    if (typeof entry !== 'object' || entry === null) return []
    const src = (entry as { src?: unknown }).src
    if (typeof src !== 'string' || !src) return []
    const type = typeof (entry as { type?: unknown }).type === 'string' ? (entry as { type: string }).type : undefined
    const purpose = typeof (entry as { purpose?: unknown }).purpose === 'string' ? (entry as { purpose: string }).purpose : ''
    if (purpose && !/\b(any|maskable)\b/i.test(purpose)) return []
    try {
      const url = new URL(src, manifestUrl).href
      const sizes = typeof (entry as { sizes?: unknown }).sizes === 'string' ? (entry as { sizes: string }).sizes : undefined
      const reported = declaredSize(sizes, type, url)
      // A maskable-only icon has built-in safe-zone padding, so keep it behind an ordinary one.
      const weight = /maskable/i.test(purpose) && !/any/i.test(purpose) ? reported / 2 : reported
      return [{ url, size: weight, index }]
    } catch {
      return []
    }
  })
  return sortIcons(entries)
}

export { iconCandidates, parseManifestIcons, pickDeclaredIcon, pickManifestUrl }
