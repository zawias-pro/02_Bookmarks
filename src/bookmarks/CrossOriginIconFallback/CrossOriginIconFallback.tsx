import { useRef, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '../../components/Button/Button.tsx'
import { normalizeIcon } from '../../icons/normalize.ts'
import { BookmarkIcon } from '../BookmarkIcon/BookmarkIcon.tsx'
import styles from './CrossOriginIconFallback.module.css'

const CrossOriginIconFallback = ({
  link,
  candidates,
  title,
  onUpload,
  onSkip,
  skipLabel = 'Add without icon',
  disabled = false,
}: {
  link: string
  candidates: string[]
  title?: string
  onUpload: (dataUrl: string) => void
  onSkip?: () => void
  skipLabel?: string
  disabled?: boolean
}) => {
  const [candidateIndex, setCandidateIndex] = useState(0)
  const [isBusy, setIsBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const candidate = candidates[candidateIndex]

  const upload = async (file: File) => {
    setIsBusy(true)
    try {
      const icon = await normalizeIcon(file)
      onUpload(icon.dataUrl)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read the icon file.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void upload(file)
  }

  const directIcon = candidate ?? candidates[0]

  return (
    <section className={styles.fallback} aria-labelledby="manual-icon-title">
      <h3 className={styles.heading} id="manual-icon-title">Manual icon upload</h3>
      <p className={styles.text}>
        No icon was found automatically. The site may not publish one, or it may block cross-origin access.
        Save an icon to disk, then upload the saved file here.
      </p>
      <ol className={styles.steps}>
        <li>
          {candidate
            ? <>Open <a href={candidate} target="_blank" rel="noopener noreferrer">the site icon</a> and save it to disk.</>
            : (
              <>
                Open <a href={link} target="_blank" rel="noopener noreferrer">the website</a> and save its icon to disk.
                {directIcon
                  ? <> You can also try <a href={directIcon} target="_blank" rel="noopener noreferrer">opening the icon URL directly</a>.</>
                  : null}
              </>
            )}
        </li>
        <li>Choose the saved image file below. It will be stored on the server with the bookmark.</li>
      </ol>
      {candidate
        ? (
          <a className={styles.preview} href={candidate} target="_blank" rel="noopener noreferrer" title="Open the site icon">
            <img src={candidate} alt="" aria-hidden draggable={false} referrerPolicy="no-referrer"
                 onError={() => setCandidateIndex((index) => index + 1)} />
          </a>
        )
        : (
          <div className={styles.preview} title="No icon preview">
            <BookmarkIcon title={title ?? ''} />
          </div>
        )}
      <div className={styles.actions}>
        <Button variant="ghost" disabled={isBusy || disabled} onClick={() => fileInputRef.current?.click()}>
          {isBusy ? 'Reading file...' : 'Upload saved icon'}
        </Button>
        {onSkip
          ? <Button variant="ghost" disabled={isBusy || disabled} onClick={onSkip}>{skipLabel}</Button>
          : null}
        <input className={styles.fileInput} ref={fileInputRef} type="file" accept="image/*"
               aria-label="Upload saved icon" onChange={handleFile} />
      </div>
    </section>
  )
}

export { CrossOriginIconFallback }
