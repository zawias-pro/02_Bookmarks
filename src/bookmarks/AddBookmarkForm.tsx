import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { createBookmark } from '../sync/sync.ts'
import { Modal } from '../components/Modal/Modal.tsx'
import { Field } from '../components/Field/Field.tsx'
import { Button } from '../components/Button/Button.tsx'
import { useAppStore } from '../store/appStore.ts'
import { useIconLookup } from '../icons/useIconLookup.ts'
import { rememberUploadedIcon } from '../icons/library.ts'
import type { IconInput } from '../model/model.ts'
import { CategoryPicker } from './CategoryPicker/CategoryPicker.tsx'
import { BookmarkIcon } from './BookmarkIcon/BookmarkIcon.tsx'
import { CrossOriginIconFallback } from './CrossOriginIconFallback/CrossOriginIconFallback.tsx'
import styles from './AddBookmarkForm.module.css'

const AddBookmarkForm = () => {
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [iconOverride, setIconOverride] = useState<string | undefined>()
  const [isAdding, setIsAdding] = useState(false)
  const selectedCategoryId = useAppStore((state) => state.selectedCategoryId)
  const [categoryId, setCategoryId] = useState(selectedCategoryId)
  const isBookmarkFormOpen = useAppStore((state) => state.isBookmarkFormOpen)
  const setBookmarkFormOpen = useAppStore((state) => state.setBookmarkFormOpen)
  const { lookup: iconLookup, lookupLink } = useIconLookup(link, true)

  useEffect(() => {
    setIconOverride(undefined)
  }, [link])

  const uploadIcon = (dataUrl: string) => {
    setIconOverride(dataUrl)
    void rememberUploadedIcon(title.trim() || 'Bookmark icon', dataUrl).catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Could not add the icon to the library.')
    })
  }

  const closeAfterSave = () => {
    if (navigator.onLine === false) toast.info("You're offline. Saved on this device, will sync on reconnect.")
    setTitle('')
    setLink('')
    setIconOverride(undefined)
    setCategoryId(selectedCategoryId)
    setBookmarkFormOpen(false)
  }

  const saveBookmark = async (icon?: IconInput | null) => {
    const trimmedTitle = title.trim()
    const trimmedLink = link.trim()
    if (!trimmedTitle || !trimmedLink) return
    setIsAdding(true)
    try {
      await createBookmark({ title: trimmedTitle, link: trimmedLink, categoryId, icon })
      closeAfterSave()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save bookmark.')
    } finally {
      setIsAdding(false)
    }
  }

  const addBookmark = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedLink = link.trim()
    if (!title.trim() || !trimmedLink) return
    if (iconOverride) {
      await saveBookmark({ dataUrl: iconOverride, source: 'custom' })
      return
    }
    if (navigator.onLine === false) {
      await saveBookmark(undefined)
      return
    }
    setIsAdding(true)
    try {
      const lookup = await lookupLink(trimmedLink)
      if (!lookup) return
      if (!lookup.dataUrl) {
        if (lookup.status === 'offline') await saveBookmark(undefined)
        return
      }
      await saveBookmark({ dataUrl: lookup.dataUrl, source: 'auto' })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save bookmark.')
    } finally {
      setIsAdding(false)
    }
  }

  const renderIconState = () => {
    if (iconOverride) {
      return (
        <div className={styles.status}>
          <BookmarkIcon favicon={iconOverride} title={title} preview />
          <span>Saved from your upload. The icon will be stored on the server with the bookmark.</span>
        </div>
      )
    }
    if (!iconLookup) return <p className={styles.statusText}>Enter the URL and the icon will be loaded automatically.</p>
    if (iconLookup.status === 'loading') return <p className={styles.statusText}>Looking for the site icon...</p>
    if (iconLookup.status === 'offline') {
      return <p className={styles.statusText}>You are offline. The icon will be downloaded after sync.</p>
    }
    if (iconLookup.status === 'found' && iconLookup.dataUrl) {
      return (
        <div className={styles.status}>
          <BookmarkIcon favicon={iconLookup.dataUrl} title={title} preview />
          <span>Icon found automatically. It will be stored on the server with the bookmark.</span>
        </div>
      )
    }
    return (
      <CrossOriginIconFallback
        key={iconLookup.link}
        link={iconLookup.link}
        candidates={iconLookup.candidates ?? []}
        title={title}
        onUpload={uploadIcon}
        onSkip={() => void saveBookmark(null)}
        disabled={isAdding}
      />
    )
  }

  if (!isBookmarkFormOpen) return null

  return (
    <Modal titleId="add-bookmark-title" onClose={() => setBookmarkFormOpen(false)}>
      <h2 id="add-bookmark-title">Add bookmark</h2>
      <form onSubmit={addBookmark}>
        <Field label="Title" htmlFor="bookmark-title">
          <input id="bookmark-title" aria-label="Bookmark title" placeholder="Title" value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
        </Field>
        <Field label="URL" htmlFor="bookmark-link">
          <input id="bookmark-link" aria-label="Bookmark URL" placeholder="https://example.com" type="url" value={link} onChange={(event) => setLink(event.target.value)} />
        </Field>
        <CategoryPicker categoryId={categoryId} onChange={setCategoryId} />
        <div className={styles.iconField}>
          <span className={styles.label}>Icon</span>
          {renderIconState()}
        </div>
        <Button type="submit" disabled={isAdding}>{isAdding ? 'Adding...' : 'Add'}</Button>
      </form>
    </Modal>
  )
}

export { AddBookmarkForm }
