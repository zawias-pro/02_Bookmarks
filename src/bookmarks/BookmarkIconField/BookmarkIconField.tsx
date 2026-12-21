import { useRef, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '../../components/Button/Button.tsx'
import { normalizeIcon } from '../../icons/normalize.ts'
import { IconLibraryModal } from '../../icons/IconLibraryModal/IconLibraryModal.tsx'
import type { IconLookup } from '../../icons/useIconLookup.ts'
import type { IconSource } from '../../model/model.ts'
import { BookmarkIcon } from '../BookmarkIcon/BookmarkIcon.tsx'
import { CrossOriginIconFallback } from '../CrossOriginIconFallback/CrossOriginIconFallback.tsx'
import styles from './BookmarkIconField.module.css'

const BookmarkIconField = ({
  title,
  favicon,
  iconSource,
  lookup,
  iconOverride,
  isSaving,
  onRefresh,
  onUpload,
  onPick,
  onSkipFallback,
}: {
  title: string
  favicon?: string
  iconSource?: IconSource
  lookup: IconLookup | null
  iconOverride?: string
  isSaving: boolean
  onRefresh: () => void
  onUpload: (dataUrl: string) => void
  onPick: (dataUrl: string) => void
  onSkipFallback: () => void
}) => {
  const [isBusy, setIsBusy] = useState(false)
  const [isLibraryOpen, setIsLibraryOpen] = useState(false)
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
    onUpload(icon.dataUrl)
  }

  const select = async (dataUrl: string) => {
    const response = await fetch(dataUrl)
    if (!response.ok) throw new Error('Could not read the saved icon.')
    const icon = await normalizeIcon(await response.blob())
    onPick(icon.dataUrl)
    setIsLibraryOpen(false)
  }

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void run(() => upload(file), 'Could not save the icon.')
  }

  const displayedFavicon = iconOverride ?? (lookup?.status === 'found' ? lookup.dataUrl : favicon)
  let displayedSource: IconSource = 'auto'
  if (iconOverride) displayedSource = 'custom'
  else if (lookup?.status !== 'found' && iconSource === 'custom') displayedSource = 'custom'
  const isLoading = lookup?.status === 'loading'
  const showFallback = !iconOverride && lookup?.status === 'fallback'

  return (
    <div className={styles.field}>
      <span className={styles.label}>Icon</span>
      <div className={styles.row}>
        <BookmarkIcon favicon={displayedFavicon} title={title} preview />
        <span className={styles.source}>{displayedSource === 'custom' ? 'Custom' : 'Auto'}</span>
        <Button variant="ghost" disabled={isBusy || isSaving || isLoading} onClick={onRefresh}>
          {isLoading ? 'Looking...' : 'Refresh'}
        </Button>
        <Button variant="ghost" disabled={isBusy || isSaving} onClick={() => fileInputRef.current?.click()}>Upload</Button>
        <Button variant="ghost" disabled={isBusy || isSaving} onClick={() => setIsLibraryOpen(true)}>Pick</Button>
        <input className={styles.fileInput} ref={fileInputRef} type="file" accept="image/*" aria-label="Upload icon" onChange={handleFile} />
      </div>
      {isLoading ? <p className={styles.statusText}>Looking for the site icon...</p> : null}
      {iconOverride ? <p className={styles.statusText}>Icon ready. Save the bookmark to apply it.</p> : null}
      {!iconOverride && lookup?.status === 'found' ? (
        <p className={styles.statusText}>Icon found automatically. Save the bookmark to apply it.</p>
      ) : null}
      {!iconOverride && lookup?.status === 'offline' ? (
        <p className={styles.statusText}>You are offline. The icon will not be refreshed now.</p>
      ) : null}
      {showFallback && lookup ? (
        <CrossOriginIconFallback
          key={`${lookup.link}-${lookup.status}`}
          link={lookup.link}
          candidates={lookup.candidates ?? []}
          title={title}
          onUpload={onUpload}
          onSkip={onSkipFallback}
          skipLabel={favicon ? 'Keep current icon' : 'Save without icon'}
          disabled={isBusy || isSaving}
        />
      ) : null}
      {isLibraryOpen
        ? <IconLibraryModal onClose={() => setIsLibraryOpen(false)} onSelect={(dataUrl) => void run(() => select(dataUrl), 'Could not set the icon.')} />
        : null}
    </div>
  )
}

export { BookmarkIconField }
