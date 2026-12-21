import { useState } from 'react'
import styles from './BookmarkIcon.module.css'

const BookmarkIcon = ({ favicon, title, preview = false }: { favicon?: string; title: string; preview?: boolean }) => {
  const [failedUrl, setFailedUrl] = useState<string | undefined>()
  const imageUrl = favicon && failedUrl !== favicon ? favicon : undefined
  return (
    <span className={preview ? `${styles.icon} ${styles.preview}` : styles.icon}>
      {imageUrl
        ? <img src={imageUrl} alt="" aria-hidden draggable={false} onError={() => setFailedUrl(imageUrl)} />
        : <span className={styles.placeholder} aria-hidden>{title.slice(0, 1).toUpperCase() || '?'}</span>}
    </span>
  )
}

export { BookmarkIcon }
