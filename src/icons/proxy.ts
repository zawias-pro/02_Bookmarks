import { pb } from '../persistence/pocketbase.ts'

const iconProxyUrl = (url: string) => `${pb.baseURL}/api/bookmarks/icon-proxy?url=${encodeURIComponent(url)}`

// The route lives in pb_hooks: a missing session answers 401.
const authHeaders = () => ({ Authorization: pb.authStore.token })

// One route serves pages, manifests and icon bytes, so the browser never needs cross-origin access.
const proxyBlob = async (url: string, signal: AbortSignal) => {
  const response = await fetch(iconProxyUrl(url), { headers: authHeaders(), signal })
  if (!response.ok) return undefined
  return await response.blob()
}

export { proxyBlob }
