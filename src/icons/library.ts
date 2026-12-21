import type { RecordModel } from 'pocketbase'
import { db } from '../persistence/database.ts'
import { pb } from '../persistence/pocketbase.ts'
import { dataUrlToBlob, dataUrlToFile, normalizeIcon } from './normalize.ts'
import type { LocalBookmark, LocalIcon } from '../model/model.ts'

// The library is server-owned: reading works offline from the cache, writing needs a connection.
// shortcut: adding an icon offline fails with a message, upgrade to the outbox only if that hurts.
type RemoteIcon = RecordModel & { name: string; image: string }
const normalizerVersion = 2

const signedInUserId = () => {
  if (!pb.authStore.isValid || !pb.authStore.record) throw new Error('Sign in to PocketBase before using the icon library.')
  return pb.authStore.record.id
}

const downloadIcon = async (record: RemoteIcon) => {
  const response = await fetch(pb.files.getURL(record, record.image))
  if (!response.ok) throw new Error(`Could not download icon "${record.name}".`)
  return await normalizeIcon(await response.blob())
}

const normalizeStoredIcon = async (favicon: string) => {
  const blob = favicon.startsWith('data:')
    ? await dataUrlToBlob(favicon)
    : await fetch(favicon).then(async (response) => response.ok ? await response.blob() : undefined)
  return blob ? (await normalizeIcon(blob)).dataUrl : undefined
}

const syncIcons = async () => {
  const userId = signedInUserId()
  const records = await pb.collection<RemoteIcon>('icons').getFullList({ filter: `user = "${userId}"`, sort: 'name' })
  const cached = new Map((await db.icons.toArray()).map((icon) => [icon.id, icon]))
  const icons: LocalIcon[] = []
  for (const record of records) {
    const existing = cached.get(record.id)
    const reusable = existing && existing.normalizerVersion === normalizerVersion && existing.updatedAt === record.updated
    const dataUrl = reusable ? existing.dataUrl : (await downloadIcon(record)).dataUrl
    icons.push({ id: record.id, name: record.name, dataUrl, updatedAt: record.updated, normalizerVersion })
  }
  // Older bookmark uploads stopped adding to the library; recover them once per account.
  const backfillKey = `bookmarks-icon-library-backfill:${userId}`
  if (window.localStorage.getItem(backfillKey) !== '1') {
    const seen = new Set(icons.map((icon) => icon.dataUrl))
    const customBookmarks = await db.bookmarks
      .filter((bookmark: LocalBookmark) => bookmark.iconSource === 'custom' && Boolean(bookmark.favicon))
      .toArray()
    let complete = true
    for (const bookmark of customBookmarks) {
      if (!bookmark.favicon) continue
      try {
        const dataUrl = await normalizeStoredIcon(bookmark.favicon)
        if (!dataUrl || seen.has(dataUrl)) continue
        const icon = await addIcon(bookmark.title, dataUrl)
        icons.push(icon)
        seen.add(dataUrl)
      } catch {
        complete = false
      }
    }
    if (complete) window.localStorage.setItem(backfillKey, '1')
  }
  await db.transaction('rw', db.icons, async () => {
    await db.icons.clear()
    await db.icons.bulkPut(icons)
  })
  return icons
}

const addIcon = async (name: string, dataUrl: string) => {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Icon name cannot be empty.')
  const user = signedInUserId()
  if (navigator.onLine === false) throw new Error('Connect to the internet before adding an icon.')
  const data = new FormData()
  data.set('name', trimmed)
  data.set('user', user)
  data.set('image', await dataUrlToFile(dataUrl))
  const record = await pb.collection<RemoteIcon>('icons').create(data)
  const icon: LocalIcon = { id: record.id, name: record.name, dataUrl, updatedAt: record.updated, normalizerVersion }
  await db.icons.put(icon)
  return icon
}

const rememberUploadedIcon = async (name: string, dataUrl: string) => {
  if (!pb.authStore.isValid) return undefined
  const existing = await db.icons.toArray()
  if (existing.some((icon) => icon.dataUrl === dataUrl)) return undefined
  return await addIcon(name.trim() || 'Bookmark icon', dataUrl)
}

const deleteIcon = async (id: string) => {
  signedInUserId()
  if (navigator.onLine === false) throw new Error('Connect to the internet before deleting an icon.')
  await pb.collection('icons').delete(id)
  await db.icons.delete(id)
}

export { addIcon, deleteIcon, rememberUploadedIcon, syncIcons }
