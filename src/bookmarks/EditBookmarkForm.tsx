import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { toast } from 'sonner'
import { Modal } from '../components/Modal/Modal.tsx'
import { Field } from '../components/Field/Field.tsx'
import { Button } from '../components/Button/Button.tsx'
import { db } from '../persistence/database.ts'
import { deleteBookmark, refreshBookmarkIcon, setBookmarkIcon, updateBookmark } from '../sync/sync.ts'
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

  useEffect(() => {
    setTitle(bookmark?.title ?? '')
    setLink(bookmark?.link ?? '')
    setCategoryId(bookmark?.categoryId ?? '')
  }, [bookmark])

  const updateBookmarkEntry = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!bookmark || !title.trim() || !link.trim()) return
    try {
      await updateBookmark(bookmark.id, { title, link, categoryId })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save bookmark.')
    }
    if (navigator.onLine === false) toast.info("You're offline. Saved on this device, will sync on reconnect.")
    setEditingBookmarkId(null)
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
          title={bookmark.title}
          favicon={bookmark.favicon}
          iconSource={bookmark.iconSource}
          onChange={(dataUrl) => setBookmarkIcon(bookmark.id, dataUrl)}
          onRefresh={() => refreshBookmarkIcon(bookmark.id)}
        />
        <Button type="submit">Save</Button>
        <Button type="button" variant="dangerGhost" onClick={() => void removeBookmark()}>Delete bookmark</Button>
      </form>
    </Modal>
  )
}

export { EditBookmarkForm }
