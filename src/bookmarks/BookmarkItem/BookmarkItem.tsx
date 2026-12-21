import type { MouseEvent } from 'react'
import type { LocalBookmark } from '../../model/model.ts'
import { useAppStore } from '../../store/appStore.ts'
import { BookmarkIcon } from '../BookmarkIcon/BookmarkIcon.tsx'
import styles from './BookmarkItem.module.css'

const BookmarkItem = ({ bookmark }: { bookmark: LocalBookmark }) => {
  const isEditMode = useAppStore((state) => state.isEditMode)
  const setEditingBookmarkId = useAppStore((state) => state.setEditingBookmarkId)

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isEditMode) return
    event.preventDefault()
    setEditingBookmarkId(bookmark.id)
  }

  return (
    <a className={isEditMode ? `${styles.link} ${styles.draggable}` : styles.link}
       href={bookmark.link} target="_self" rel="noopener noreferrer" title={bookmark.title}
       draggable={false} onClick={handleClick}>
      <BookmarkIcon favicon={bookmark.favicon} title={bookmark.title} />
      <span className={styles.title}>{bookmark.title}</span>
    </a>
  )
}

export { BookmarkItem }
