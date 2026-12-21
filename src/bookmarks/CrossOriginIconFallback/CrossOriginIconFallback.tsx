import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '../../components/Button/Button.tsx'
import { normalizeIcon } from '../../icons/normalize.ts'
import styles from './CrossOriginIconFallback.module.css'

const candidateTimeoutMs = 4_000
const localNetworkPermissionNames = ['local-network', 'local-network-access'] as const

const queryLocalNetworkPermission = async () => {
  if (!navigator.permissions?.query) return undefined
  for (const name of localNetworkPermissionNames) {
    try {
      return await navigator.permissions.query({ name } as unknown as PermissionDescriptor)
    } catch {
      // Older browsers use another name or do not expose this permission at all.
    }
  }
  return undefined
}

const supportsLocalNetworkTarget = () =>
  typeof Request !== 'undefined' && 'targetAddressSpace' in Request.prototype

const CrossOriginIconFallback = ({
  link,
  candidates,
  onUpload,
  onSkip,
  skipLabel = 'Add without icon',
  disabled = false,
}: {
  link: string
  candidates: string[]
  onUpload: (dataUrl: string) => void
  onSkip?: () => void
  skipLabel?: string
  disabled?: boolean
}) => {
  const [candidateIndex, setCandidateIndex] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [isRequestingLocal, setIsRequestingLocal] = useState(false)
  const [localAttempted, setLocalAttempted] = useState(false)
  const [permission, setPermission] = useState<PermissionState>()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const candidate = candidates[candidateIndex]

  useEffect(() => {
    let active = true
    let status: PermissionStatus | undefined
    const onChange = () => {
      if (!active || !status) return
      setPermission(status.state)
      if (status.state === 'granted') {
        setCandidateIndex(0)
        setLoaded(false)
      }
    }
    void queryLocalNetworkPermission().then((result) => {
      if (!active || !result) return
      status = result
      setPermission(result.state)
      result.addEventListener('change', onChange)
    })
    return () => {
      active = false
      status?.removeEventListener('change', onChange)
    }
  }, [])

  useEffect(() => {
    if (!candidate || loaded) return
    const timer = window.setTimeout(() => {
      setLoaded(false)
      setCandidateIndex((index) => index + 1)
    }, candidateTimeoutMs)
    return () => window.clearTimeout(timer)
  }, [candidate, loaded])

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

  // A public page cannot load a private-network image until the browser grants local network access.
  // The request has to start from a click so the browser can show its permission prompt.
  const requestLocalNetwork = async () => {
    if (candidates.length === 0 || !supportsLocalNetworkTarget()) return
    setIsRequestingLocal(true)
    setLocalAttempted(true)
    let allowed = false
    for (const url of candidates) {
      try {
        await fetch(url, {
          mode: 'no-cors',
          cache: 'no-store',
          targetAddressSpace: 'local',
        } as RequestInit & { targetAddressSpace: 'local' })
        allowed = true
        break
      } catch {
        // A public host, a denied permission or a network failure: try the next candidate.
      }
    }
    const status = await queryLocalNetworkPermission()
    if (status) setPermission(status.state)
    if (allowed || status?.state === 'granted') {
      setCandidateIndex(0)
      setLoaded(false)
    }
    setIsRequestingLocal(false)
  }

  const canRequestLocal = permission === 'prompt' && !localAttempted && candidates.length > 0 && !candidate && !loaded

  const renderPreview = () => {
    if (candidate) {
      return (
        <a className={styles.preview} href={candidate} target="_blank" rel="noopener noreferrer" title="Open the site icon">
          <img src={candidate} alt="" aria-hidden draggable={false} referrerPolicy="no-referrer"
               onLoad={() => setLoaded(true)}
               onError={() => {
                 setLoaded(false)
                 setCandidateIndex((index) => index + 1)
               }} />
        </a>
      )
    }
    if (canRequestLocal) {
      return (
        <button className={styles.localButton} type="button" disabled={isRequestingLocal} onClick={() => void requestLocalNetwork()}>
          {isRequestingLocal ? 'Checking...' : 'Try local icon'}
        </button>
      )
    }
    return <p className={styles.notFound} role="status">No icon found</p>
  }

  return (
    <section className={styles.fallback} aria-labelledby="manual-icon-title">
      <h3 className={styles.heading} id="manual-icon-title">Manual icon upload</h3>
      <p className={styles.text}>
        No icon could be found for this website. It may not publish one, or it may block cross-origin access.
        Save an icon to disk, then upload the saved file here.
      </p>
      <ol className={styles.steps}>
        <li>
          {candidate
            ? <>Open <a href={candidate} target="_blank" rel="noopener noreferrer">the site icon</a> and save it to disk.</>
            : <>Open <a href={link} target="_blank" rel="noopener noreferrer">the website</a> and save its icon to disk.</>}
        </li>
        <li>Choose the saved image file below. It will be stored on the server with the bookmark.</li>
      </ol>
      {renderPreview()}
      {permission === 'prompt' && !candidate && !localAttempted
        ? <p className={styles.text}>If this website runs on your local network, allow local network access to preview its icon.</p>
        : null}
      {permission === 'denied' && !candidate
        ? <p className={styles.text}>Local network access is blocked for this site. Allow Local network in the browser site settings to preview its icon.</p>
        : null}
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
