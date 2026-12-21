import { iconCandidates, parseManifestIcons, pickDeclaredIcon, pickManifestUrl } from './declared.ts'
import { normalizeIcon } from './normalize.ts'
import { proxyBlob } from './proxy.ts'
import { iconQuality, pickBestIcon } from './select.ts'
import type { NormalizedIcon } from './select.ts'

const pageTimeoutMs = 6_000
const imageTimeoutMs = 8_000
const manifestTimeoutMs = 4_000
const maxCandidates = 12
const qualityThreshold = 64

const signalFrom = (signal: AbortSignal | undefined, timeoutMs: number) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)

const readPage = async (link: string, signal?: AbortSignal) => {
  try {
    const blob = await proxyBlob(link, signalFrom(signal, pageTimeoutMs))
    if (!blob || !/html|xml/i.test(blob.type)) return undefined
    return (await blob.text()).slice(0, 200_000)
  } catch {
    return undefined
  }
}

const readManifestIcons = async (html: string, link: string, signal?: AbortSignal) => {
  const manifestUrl = pickManifestUrl(html, link)
  if (!manifestUrl) return []
  try {
    const blob = await proxyBlob(manifestUrl, signalFrom(signal, manifestTimeoutMs))
    if (!blob) return []
    return parseManifestIcons((await blob.text()).slice(0, 200_000), manifestUrl)
  } catch {
    return []
  }
}

const readCandidate = async (url: string, signal?: AbortSignal) => {
  try {
    const blob = url.startsWith('data:')
      ? await fetch(url, { signal: signalFrom(signal, imageTimeoutMs) }).then(async (response) => response.ok ? await response.blob() : undefined)
      : await proxyBlob(url, signalFrom(signal, imageTimeoutMs))
    if (!blob) return undefined
    return await normalizeIcon(blob)
  } catch {
    return undefined
  }
}

const bestCandidate = async (urls: string[], signal?: AbortSignal) => {
  const unique = [...new Set(urls.filter((url) => /^(https?:|data:)/i.test(url)))].slice(0, maxCandidates)
  if (unique.length === 0) return undefined
  const icons = await Promise.all(unique.map((url) => readCandidate(url, signal)))
  return pickBestIcon(icons)
}

const better = (left: NormalizedIcon | undefined, right: NormalizedIcon | undefined) => {
  if (!left) return right
  if (!right) return left
  return iconQuality(right) > iconQuality(left) ? right : left
}

// A tap on a public site is not proof this browser can read it: some sites send CORP same-origin
// and reject a no-cors probe, while the server proxy still reads their favicon. So the page and
// the candidate icons always go through the proxy, and the declared links win when they are sharp.
const resolveIconDetails = async (link: string, signal?: AbortSignal) => {
  const html = await readPage(link, signal)
  const declared = html ? pickDeclaredIcon(html, link) : []
  const declaredBest = await bestCandidate(declared, signal)
  if (declaredBest && iconQuality(declaredBest) >= qualityThreshold) {
    return { dataUrl: declaredBest.dataUrl, candidates: declared }
  }
  const manifest = html ? await readManifestIcons(html, link, signal) : []
  const manifestBest = await bestCandidate(manifest, signal)
  const bestDeclared = better(declaredBest, manifestBest)
  const fallback = iconCandidates(link)
  const candidates = [...new Set([...declared, ...manifest, ...fallback])]
    .filter((url) => /^(https?:|data:)/i.test(url))
  if (bestDeclared && iconQuality(bestDeclared) >= qualityThreshold) {
    return { dataUrl: bestDeclared.dataUrl, candidates }
  }
  const fallbackBest = await bestCandidate(fallback, signal)
  return { dataUrl: better(bestDeclared, fallbackBest)?.dataUrl, candidates }
}

const resolveIcon = async (link: string, signal?: AbortSignal) =>
  (await resolveIconDetails(link, signal)).dataUrl

const resolveIconUrl = async (url: string) => {
  const trimmed = url.trim()
  if (!/^(https?:\/\/|data:image\/)/i.test(trimmed)) throw new Error('Enter a direct http(s) image URL.')
  const blob = await readCandidate(trimmed)
  if (!blob) throw new Error('The URL did not return a usable image.')
  return blob.dataUrl
}

export { resolveIcon, resolveIconDetails, resolveIconUrl }
