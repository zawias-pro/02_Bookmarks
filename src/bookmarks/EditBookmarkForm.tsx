import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { Modal } from '../components/Modal/Modal.tsx'
import { Field } from '../components/Field/Field.tsx'
import { Button } from '../components/Button/Button.tsx'
import { db } from '../persistence/database.ts'
import { useIconLookup } from '../icons/useIconLookup.ts'
import { rememberUploadedIcon } from '../icons/library.ts'
import { deleteBookmark, updateBookmark } from '../sync/sync.ts'
import type { IconInput } from '../model/model.ts'
import { useAppStore } from '../store/appStore.ts'
import { BookmarkIconField } from './BookmarkIconField/BookmarkIconField.tsx'
import { CategoryPicker } from './CategoryPicker/CategoryPicker.tsx'

const EditBookmarkForm = () => {
  const editingBookmarkId = useAppStore((state) => state.editingBookmarkId)
  const setEditingBookmarkId = useAppStore((state) => state.setEditingBookmarkId)
  const bookmark = useLiveQuery(
    () => editingBookmarkId === null ? undefined : db.bookmarks.get(editingBookmarkId),
    [editingBookmarkId],
  )
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [iconOverride, setIconOverride] = useState<string | undefined>()
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    setTitle(bookmark?.title ?? '')
    setLink(bookmark?.link ?? '')
    setCategoryId(bookmark?.categoryId ?? '')
    setIconOverride(undefined)
  }, [bookmark])

  useEffect(() => {
    setIconOverride(undefined)
  }, [link])

  const trimmedLink = link.trim()
  const linkChanged = Boolean(bookmark && trimmedLink !== bookmark.link)
  const needsAuto = Boolean(bookmark && !bookmark.favicon && bookmark.iconSource !== 'custom')
  const { lookup, lookupLink } = useIconLookup(link, Boolean(bookmark) && (linkChanged || needsAuto))

  const refreshIcon = () => {
    if (!bookmark) return
    setIconOverride(undefined)
    void lookupLink(trimmedLink, true).catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Could not refresh the icon.')
    })
  }

  const uploadIcon = (dataUrl: string) => {
    setIconOverride(dataUrl)
    void rememberUploadedIcon(title.trim() || bookmark?.title || 'Bookmark icon', dataUrl).catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Could not add the icon to the library.')
    })
  }

  const applyBookmark = async (icon?: IconInput) => {
    if (!bookmark) throw new Error('Cannot save bookmark because no bookmark is selected.')
    await updateBookmark(bookmark.id, { title, link, categoryId, icon })
    if (navigator.onLine === false) toast.info("You're offline. Saved on this device, will sync on reconnect.")
    setEditingBookmarkId(null)
  }

  const saveBookmark = async (icon?: IconInput) => {
    if (!bookmark || !title.trim() || !link.trim()) return
    setIsSaving(true)
    try {
      await applyBookmark(icon)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save bookmark.')
    } finally {
      setIsSaving(false)
    }
  }

  const resolveIconForSave = async (): Promise<{ icon?: IconInput; blocked: boolean }> => {
    if (iconOverride) return { icon: { dataUrl: iconOverride, source: 'custom' }, blocked: false }
    if (navigator.onLine === false) return { blocked: false }
    const current = lookup && lookup.link === trimmedLink ? lookup : null
    if (current?.status === 'loading') {
      const result = await lookupLink(trimmedLink)
      if (result?.dataUrl) return { icon: { dataUrl: result.dataUrl, source: 'auto' }, blocked: false }
      return { blocked: result?.status === 'fallback' }
    }
    if (current?.status === 'found' && current.dataUrl) {
      return { icon: { dataUrl: current.dataUrl, source: 'auto' }, blocked: false }
    }
    if (current?.status === 'fallback') return { blocked: true }
    if (!current && (linkChanged || needsAuto)) {
      const result = await lookupLink(trimmedLink)
      if (result?.dataUrl) return { icon: { dataUrl: result.dataUrl, source: 'auto' }, blocked: false }
      if (result?.status === 'fallback') return { blocked: true }
    }
    return { blocked: false }
  }

  const updateBookmarkEntry = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!bookmark || !title.trim() || !link.trim()) return
    setIsSaving(true)
    try {
      const { icon, blocked } = await resolveIconForSave()
      if (blocked) {
        toast.info('Upload the saved icon or choose the fallback action to continue.')
        return
      }
      await applyBookmark(icon)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save bookmark.')
    } finally {
      setIsSaving(false)
    }
  }

  const removeBookmark = async () => {
    if (!bookmark) throw new Error('Cannot delete bookmark because no bookmark is selected.')
    if (!window.confirm(`Delete bookmark "${bookmark.title}"?`)) return
    try {
      await deleteBookmark(bookmark.id)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete bookmark.')
    }
    if (navigator.onLine === false) toast.info("You're offline. Deleted on this device, will sync on reconnect.")
    setEditingBookmarkId(null)
  }

  if (!editingBookmarkId || !bookmark) return null

  return (
    <Modal titleId="edit-bookmark-title" onClose={() => setEditingBookmarkId(null)}>
      <h2 id="edit-bookmark-title">Edit bookmark</h2>
      <form onSubmit={updateBookmarkEntry}>
        <Field label="Title" htmlFor="edit-bookmark-title-input">
          <input id="edit-bookmark-title-input" value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
        </Field>
        <Field label="URL" htmlFor="edit-bookmark-link-input">
          <input id="edit-bookmark-link-input" type="url" value={link} onChange={(event) => setLink(event.target.value)} />
        </Field>
        <CategoryPicker categoryId={categoryId} onChange={setCategoryId} />
        <BookmarkIconField
          title={title}
          favicon={bookmark.favicon}
          iconSource={bookmark.iconSource}
          lookup={lookup}
          iconOverride={iconOverride}
          isSaving={isSaving}
          onRefresh={refreshIcon}
          onUpload={uploadIcon}
          onPick={setIconOverride}
          onSkipFallback={() => void saveBookmark(undefined)}
        />
        <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving...' : 'Save'}</Button>
        <Button type="button" variant="dangerGhost" onClick={() => void removeBookmark()}>Delete bookmark</Button>
      </form>
    </Modal>
  )
}

export { EditBookmarkForm }
