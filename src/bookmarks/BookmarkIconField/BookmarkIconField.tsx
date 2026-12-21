import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '../../components/Button/Button.tsx'
import { normalizeIcon } from '../../icons/normalize.ts'
import { IconLibraryModal } from '../../icons/IconLibraryModal/IconLibraryModal.tsx'
import { resolveIconUrl } from '../../icons/resolve.ts'
import type { IconSource } from '../../model/model.ts'
import { BookmarkIcon } from '../BookmarkIcon/BookmarkIcon.tsx'
import styles from './BookmarkIconField.module.css'

const BookmarkIconField = ({
  title,
  favicon,
  iconSource,
  showSource = true,
  label = 'Icon',
  onChange,
  onRefresh,
}: {
  title: string
  favicon?: string
  iconSource?: IconSource
  showSource?: boolean
  label?: string
  onChange: (dataUrl: string) => unknown
  onRefresh?: () => unknown
}) => {
  const [isBusy, setIsBusy] = useState(false)
  const [isLibraryOpen, setIsLibraryOpen] = useState(false)
  const [isUrlOpen, setIsUrlOpen] = useState(false)
  const [iconUrl, setIconUrl] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const run = async (action: () => unknown, failure: string) => {
    setIsBusy(true)
    try {
      await action()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : failure)
    } finally {
      setIsBusy(false)
    }
  }

  const upload = async (file: File) => {
    const icon = await normalizeIcon(file)
    await onChange(icon.dataUrl)
  }

  const select = async (dataUrl: string) => {
    const response = await fetch(dataUrl)
    if (!response.ok) throw new Error('Could not read the saved icon.')
    const icon = await normalizeIcon(await response.blob())
    await onChange(icon.dataUrl)
    setIsLibraryOpen(false)
  }

  const useUrl = async () => {
    const dataUrl = await resolveIconUrl(iconUrl)
    await onChange(dataUrl)
    setIconUrl('')
    setIsUrlOpen(false)
  }

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void run(() => upload(file), 'Could not save the icon.')
  }

  const handleUrlKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (iconUrl.trim()) void run(useUrl, 'Could not load the icon from that URL.')
  }

  return (
    <div className={styles.field}>
      <span className={styles.label}>{label}</span>
      <div className={styles.row}>
        <BookmarkIcon favicon={favicon} title={title} preview />
        {showSource ? <span className={styles.source}>{iconSource === 'custom' ? 'Custom' : 'Auto'}</span> : null}
        {onRefresh
          ? <Button variant="ghost" disabled={isBusy} onClick={() => void run(onRefresh, 'Could not refresh the icon.')}>Refresh</Button>
          : null}
        <Button variant="ghost" disabled={isBusy} onClick={() => fileInputRef.current?.click()}>Upload</Button>
        <Button variant="ghost" disabled={isBusy} onClick={() => setIsLibraryOpen(true)}>Pick</Button>
        <Button variant="ghost" disabled={isBusy} onClick={() => setIsUrlOpen(!isUrlOpen)}>From URL</Button>
        <input className={styles.fileInput} ref={fileInputRef} type="file" accept="image/*" aria-label="Upload icon" onChange={handleFile} />
      </div>
      {isUrlOpen
        ? (
          <div className={styles.urlRow}>
            <input aria-label="Icon URL" placeholder="https://example.com/icon.png" value={iconUrl}
                   onChange={(event) => setIconUrl(event.target.value)} onKeyDown={handleUrlKeyDown} />
            <Button variant="ghost" disabled={isBusy || !iconUrl.trim()}
                    onClick={() => void run(useUrl, 'Could not load the icon from that URL.')}>Use</Button>
          </div>
        )
        : null}
      {isLibraryOpen
        ? <IconLibraryModal onClose={() => setIsLibraryOpen(false)} onSelect={(dataUrl) => void run(() => select(dataUrl), 'Could not set the icon.')} />
        : null}
    </div>
  )
}

export { BookmarkIconField }
