import { useEffect, useRef, useState } from 'react'
import { resolveIconDetails } from './resolve.ts'

type IconLookup = {
  link: string
  status: 'loading' | 'found' | 'fallback' | 'offline'
  dataUrl?: string
  candidates?: string[]
}

type LookupEntry = { link: string; promise: Promise<IconLookup> }

const validLink = (rawLink: string) => {
  const trimmed = rawLink.trim()
  try {
    const url = new URL(trimmed)
    return /^https?:$/.test(url.protocol) ? trimmed : undefined
  } catch {
    return undefined
  }
}

const useIconLookup = (link: string, enabled: boolean, debounceMs = 450) => {
  const [lookup, setLookup] = useState<IconLookup | null>(null)
  const lookupRef = useRef<LookupEntry | null>(null)

  useEffect(() => {
    if (!enabled) {
      lookupRef.current = null
      setLookup(null)
      return
    }
    const trimmed = validLink(link)
    if (!trimmed) {
      lookupRef.current = null
      setLookup(null)
      return
    }
    if (navigator.onLine === false) {
      lookupRef.current = null
      setLookup({ link: trimmed, status: 'offline' })
      return
    }
    const controller = new AbortController()
    setLookup({ link: trimmed, status: 'loading' })
    let timer: number | undefined
    const promise = new Promise<IconLookup>((resolve) => {
      timer = window.setTimeout(() => {
        void resolveIconDetails(trimmed, controller.signal).then(({ dataUrl, candidates }) => {
          resolve({ link: trimmed, status: dataUrl ? 'found' : 'fallback', dataUrl, candidates })
        })
      }, debounceMs)
    })
    lookupRef.current = { link: trimmed, promise }
    void promise.then((result) => {
      if (lookupRef.current?.promise === promise) setLookup(result)
    })
    return () => {
      controller.abort()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [link, enabled, debounceMs])

  const lookupLink = async (rawLink: string, force = false) => {
    const trimmed = validLink(rawLink)
    if (!trimmed) return null
    if (navigator.onLine === false) {
      const offline: IconLookup = { link: trimmed, status: 'offline' }
      lookupRef.current = null
      setLookup(offline)
      return offline
    }
    const current = lookupRef.current
    if (!force && current && current.link === trimmed) return await current.promise
    const promise = resolveIconDetails(trimmed).then(({ dataUrl, candidates }): IconLookup => ({
      link: trimmed,
      status: dataUrl ? 'found' : 'fallback',
      dataUrl,
      candidates,
    }))
    lookupRef.current = { link: trimmed, promise }
    setLookup({ link: trimmed, status: 'loading' })
    const result = await promise
    if (lookupRef.current?.promise === promise) setLookup(result)
    return result
  }

  return { lookup, lookupLink }
}

export { useIconLookup }
export type { IconLookup }
