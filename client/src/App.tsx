import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Upload,
  Image as ImageIcon,
  Wand2,
  Download,
  RefreshCw,
  X,
  Sparkles,
  ArrowRightLeft,
  History,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Info,
  ChevronDown,
  Copy,
  Film,
  Clapperboard,
  Play,
} from 'lucide-react'
import './App.css'
import { apiUrl } from './api'

type ProviderStatus = {
  configured: boolean
  provider?: string
  model?: string
  message?: string
}

type EditResponse = {
  ok: boolean
  image: string
  mimeType: string
  provider: string
  model: string
  meta?: Record<string, unknown>
  error?: string
}

type HistoryItem = {
  id: string
  image: string
  prompt: string
  createdAt: number
  sourceLabel: string
}

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const ACCEPTED_EXTENSIONS = '.jpg,.jpeg,.png,.webp'
const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB

const EXAMPLE_PROMPTS = [
  'Replace the background with a soft mountain landscape at golden hour.',
  'Turn this into a professional studio portrait with clean lighting.',
  'Remove distracting objects in the background and keep the subject sharp.',
  'Make this photo look like a vintage film photograph with warm tones.',
  'Change the background to a beach during sunset, keeping the person natural.',
  'Restore and enhance this photo: improve clarity, lighting, and color balance.',
]

function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Failed to read the image file.'))
    reader.readAsDataURL(file)
  })
}

function dataUrlToFile(dataUrl: string, filename: string): File {
  const [header, base64] = dataUrl.split(',')
  const mimeMatch = header.match(/data:(.*?);base64/)
  const mime = mimeMatch ? mimeMatch[1] : 'image/png'
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new File([bytes], filename, { type: mime })
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'photo' | 'video'>('photo')

  const [provider, setProvider] = useState<ProviderStatus | null>(null)
  const [providerLoading, setProviderLoading] = useState(true)
  const [videoProvider, setVideoProvider] = useState<ProviderStatus | null>(null)
  const [videoProviderLoading, setVideoProviderLoading] = useState(true)

  // Source image (the one that will be sent for editing)
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [sourcePreview, setSourcePreview] = useState<string | null>(null)
  const [sourceLabel, setSourceLabel] = useState<'Original' | 'Edited result'>('Original')

  // Keep the true original so user can always go back
  const [originalFile, setOriginalFile] = useState<File | null>(null)
  const [originalPreview, setOriginalPreview] = useState<string | null>(null)

  // Optional reference/clothing image (input_image_1)
  const [useReferenceImage, setUseReferenceImage] = useState(false)
  const [referenceFile, setReferenceFile] = useState<File | null>(null)
  const [referencePreview, setReferencePreview] = useState<string | null>(null)
  const [isDraggingReference, setIsDraggingReference] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [width, setWidth] = useState(1024)
  const [height, setHeight] = useState(1024)

  const [resultImage, setResultImage] = useState<string | null>(null)
  const [resultMeta, setResultMeta] = useState<{ provider?: string; model?: string } | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [compareMode, setCompareMode] = useState<'slider' | 'side'>('side')
  const [sliderPos, setSliderPos] = useState(50)
  const [showCompare, setShowCompare] = useState(true)

  const [history, setHistory] = useState<HistoryItem[]>([])
  const [isDragging, setIsDragging] = useState(false)

  // Video tab state
  const [videoSourceFile, setVideoSourceFile] = useState<File | null>(null)
  const [videoSourcePreview, setVideoSourcePreview] = useState<string | null>(null)
  const [videoPrompt, setVideoPrompt] = useState('')
  const [videoDuration, setVideoDuration] = useState(10)
  const [videoResolution, setVideoResolution] = useState<'540p' | '720p' | '1080p'>('720p')
  const [videoAspectRatio, setVideoAspectRatio] = useState<'auto' | '16:9' | '9:16' | '1:1' | '4:3' | '3:4'>('auto')
  const [videoResultUrl, setVideoResultUrl] = useState<string | null>(null)
  const [videoMeta, setVideoMeta] = useState<{ provider?: string; model?: string; duration?: number } | null>(null)
  const [isGeneratingVideo, setIsGeneratingVideo] = useState(false)
  const [videoError, setVideoError] = useState<string | null>(null)
  const [videoNotice, setVideoNotice] = useState<string | null>(null)
  const [isDraggingVideo, setIsDraggingVideo] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const videoFileInputRef = useRef<HTMLInputElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const videoResultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const res = await fetch(apiUrl('/provider'))
        const data = await res.json()
        if (mounted) setProvider(data)
      } catch {
        if (mounted)
          setProvider({
            configured: false,
            message: 'Could not reach the local API server. Make sure the server is running (npm run dev in /server).',
          })
      } finally {
        if (mounted) setProviderLoading(false)
      }
    }
    async function loadVideo() {
      try {
        const res = await fetch(apiUrl('/video-provider'))
        const data = await res.json()
        if (mounted) setVideoProvider(data)
      } catch {
        if (mounted)
          setVideoProvider({
            configured: false,
            message: 'Could not reach the local API server. Make sure the server is running (npm run dev in /server).',
          })
      } finally {
        if (mounted) setVideoProviderLoading(false)
      }
    }
    load()
    loadVideo()
    return () => {
      mounted = false
    }
  }, [])

  const canGenerate = Boolean(sourceFile && prompt.trim() && !isGenerating)

  const canGenerateVideo = Boolean(videoSourceFile && videoPrompt.trim() && !isGeneratingVideo)

  const handleVideoFile = useCallback(async (file: File) => {
    setVideoError(null)
    setVideoNotice(null)
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setVideoError('Unsupported file format. Please upload a JPG, PNG, or WEBP image.')
      return
    }
    if (file.size > MAX_FILE_SIZE) {
      setVideoError(`This file is too large (${formatBytes(file.size)}). Maximum allowed size is ${formatBytes(MAX_FILE_SIZE)}.`)
      return
    }
    try {
      const dataUrl = await fileToDataUrl(file)
      setVideoSourceFile(file)
      setVideoSourcePreview(dataUrl)
      setVideoResultUrl(null)
      setVideoMeta(null)
    } catch (e) {
      setVideoError(e instanceof Error ? e.message : 'Failed to load the image.')
    }
  }, [])

  const onVideoFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void handleVideoFile(file)
    e.target.value = ''
  }
  const onVideoDrop = (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setIsDraggingVideo(false); const f = e.dataTransfer.files?.[0]; if (f) void handleVideoFile(f) }
  const onVideoDragOver = (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setIsDraggingVideo(true) }
  const onVideoDragLeave = (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setIsDraggingVideo(false) }
  const clearVideoImage = () => { setVideoSourceFile(null); setVideoSourcePreview(null); setVideoResultUrl(null); setVideoMeta(null); setVideoError(null); setVideoNotice(null); if (videoFileInputRef.current) videoFileInputRef.current.value = '' }

  const handleGenerateVideo = async () => {
    setVideoError(null)
    setVideoNotice(null)
    if (!videoSourceFile) { setVideoError('Please upload an image before generating a video.'); return }
    const trimmed = videoPrompt.trim()
    if (!trimmed) { setVideoError('Please enter an instruction for the video.'); return }
    setIsGeneratingVideo(true)
    try {
      const form = new FormData()
      form.append('image', videoSourceFile)
      form.append('prompt', trimmed)
      form.append('duration', String(videoDuration))
      form.append('resolution', videoResolution)
      if (videoAspectRatio !== 'auto') form.append('aspectRatio', videoAspectRatio)
      const res = await fetch(apiUrl('/generate-video'), { method: 'POST', body: form })
      const data = await res.json().catch(() => ({ ok: false, error: 'Unexpected server response.' }))
      if (!res.ok || !data.ok) { setVideoError((data && data.error) || `Video request failed (status ${res.status}).`); return }
      setVideoResultUrl(data.videoUrl)
      setVideoMeta({ provider: data.provider, model: data.model, duration: data.meta?.duration || videoDuration })
      requestAnimationFrame(() => { videoResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) })
    } catch (e) {
      setVideoError(e instanceof Error ? e.message : 'Something went wrong while generating the video.')
    } finally {
      setIsGeneratingVideo(false)
    }
  }

  const handleFile = useCallback(async (file: File) => {
    setError(null)
    setNotice(null)

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Unsupported file format. Please upload a JPG, PNG, or WEBP image.')
      return
    }
    if (file.size > MAX_FILE_SIZE) {
      setError(`This file is too large (${formatBytes(file.size)}). Maximum allowed size is ${formatBytes(MAX_FILE_SIZE)}.`)
      return
    }

    try {
      const dataUrl = await fileToDataUrl(file)
      setSourceFile(file)
      setSourcePreview(dataUrl)
      setSourceLabel('Original')
      setOriginalFile(file)
      setOriginalPreview(dataUrl)
      setResultImage(null)
      setResultMeta(null)
      setSliderPos(50)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load the image.')
    }
  }, [])

  const handleReferenceFile = useCallback(async (file: File) => {
    setError(null)
    setNotice(null)

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Unsupported reference image format. Please upload a JPG, PNG, or WEBP image.')
      return
    }
    if (file.size > MAX_FILE_SIZE) {
      setError(`The reference image is too large (${formatBytes(file.size)}). Maximum allowed size is ${formatBytes(MAX_FILE_SIZE)}.`)
      return
    }

    try {
      const dataUrl = await fileToDataUrl(file)
      setReferenceFile(file)
      setReferencePreview(dataUrl)
      setPrompt((p) => p.trim() ? p : 'Apply the outfit from the reference image onto the person in the source photo. Keep the person’s identity, pose, and body proportions natural. Match fit, fabric, and lighting realistically.')
      setNotice('Reference image added. The AI will use it as a clothing/reference guide (input_image_1).')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load the reference image.')
    }
  }, [])

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void handleFile(file)
    // reset so same file can be picked again
    e.target.value = ''
  }

  const onReferenceInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void handleReferenceFile(file)
    e.target.value = ''
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleFile(file)
  }
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }

  const onReferenceDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingReference(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleReferenceFile(file)
  }
  const onReferenceDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingReference(true)
  }
  const onReferenceDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingReference(false)
  }

  const clearImage = () => {
    setSourceFile(null)
    setSourcePreview(null)
    setOriginalFile(null)
    setOriginalPreview(null)
    setResultImage(null)
    setResultMeta(null)
    setError(null)
    setNotice(null)
    setSourceLabel('Original')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const clearReference = () => {
    setReferenceFile(null)
    setReferencePreview(null)
    if (referenceInputRef.current) referenceInputRef.current.value = ''
    setNotice('Reference image removed.')
  }

  const restoreOriginal = async () => {
    if (!originalFile || !originalPreview) return
    setSourceFile(originalFile)
    setSourcePreview(originalPreview)
    setSourceLabel('Original')
    setNotice('Restored the original uploaded image as the editing source.')
  }

  const useResultAsSource = async () => {
    if (!resultImage) return
    try {
      const file = dataUrlToFile(resultImage, `edited-${Date.now()}.png`)
      setSourceFile(file)
      setSourcePreview(resultImage)
      setSourceLabel('Edited result')
      setNotice('The edited image is now the source. Write a new instruction to refine it further.')
      // scroll to prompt on mobile
      document.getElementById('prompt-editor')?.focus()
    } catch {
      setError('Could not use the result image as the new source. You can download it and upload it manually.')
    }
  }

  const handleGenerate = async () => {
    setError(null)
    setNotice(null)

    if (!sourceFile) {
      setError('Please upload an image before generating.')
      return
    }
    const trimmed = prompt.trim()
    if (!trimmed) {
      setError('Please enter an editing instruction describing the change you want.')
      return
    }
    if (trimmed.length > 2000) {
      setError('Your instruction is too long. Please keep it under 2000 characters.')
      return
    }

    setIsGenerating(true)
    try {
      const form = new FormData()
      form.append('image', sourceFile)
      if (useReferenceImage && referenceFile) form.append('referenceImage', referenceFile)
      form.append('prompt', trimmed)
      form.append('width', String(width))
      form.append('height', String(height))

      const res = await fetch(apiUrl('/edit'), {
        method: 'POST',
        body: form,
      })

      const data: EditResponse = await res.json().catch(() => ({ ok: false, error: 'Unexpected server response.' } as EditResponse))

      if (!res.ok || !data.ok) {
        const msg = (data && (data as any).error) || `The AI request failed (status ${res.status}).`
        setError(msg)
        return
      }

      setResultImage(data.image)
      setResultMeta({ provider: data.provider, model: data.model })
      setSliderPos(50)
      setShowCompare(true)
      setHistory((prev) => [
        {
          id: uid(),
          image: data.image,
          prompt: trimmed,
          createdAt: Date.now(),
          sourceLabel,
        },
        ...prev,
      ].slice(0, 12))

      // bring result into view on smaller screens
      requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Something went wrong while contacting the AI service. Please try again.'
      )
    } finally {
      setIsGenerating(false)
    }
  }

  const downloadResult = () => {
    if (!resultImage) return
    const a = document.createElement('a')
    a.href = resultImage
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    a.download = `ai-photo-studio-${stamp}.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  const loadHistoryItem = (item: HistoryItem) => {
    setResultImage(item.image)
    setPrompt(item.prompt)
    setShowCompare(true)
    setNotice('Loaded a previous edit from this session. You can download it or use it as the source for further edits.')
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }

  const useHistoryAsSource = (item: HistoryItem) => {
    const file = dataUrlToFile(item.image, `edited-${item.id}.png`)
    setSourceFile(file)
    setSourcePreview(item.image)
    setSourceLabel('Edited result')
    setNotice('Previous result set as the editing source. Add a new instruction to continue refining it.')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const copyPrompt = async () => {
    if (!prompt.trim()) return
    try {
      await navigator.clipboard.writeText(prompt)
      setNotice('Prompt copied to clipboard.')
    } catch {
      setError('Could not copy the prompt to the clipboard.')
    }
  }

  const activeProvider = activeTab === 'photo' ? provider : videoProvider
  const activeProviderLoading = activeTab === 'photo' ? providerLoading : videoProviderLoading
  const statusTone = activeProviderLoading ? 'neutral' : activeProvider?.configured ? 'ok' : 'warn'
  const statusText = activeProviderLoading
    ? 'Checking AI service…'
    : activeProvider?.configured
      ? 'AI service connected'
      : 'AI service not configured'

  return (
    <div className="app">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#" aria-label="AI Photo Studio home">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                <circle cx="10" cy="10" r="5.5" stroke="currentColor" strokeWidth="1.4" />
                <path d="M14.2 14.2L20 20" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M7.8 10.1l1.6 1.7 3-3.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="brand-name">
              <span className="brand-ai">AI</span> Photo Studio
            </span>
          </a>

          <div className="header-right">
            <div className={`status-pill status-${statusTone}`} title={provider?.message || ''}>
              <span className="status-dot" aria-hidden="true" />
              <span className="status-text">{statusText}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="main">
        <section className="hero">
          <p className="eyebrow">{activeTab === 'photo' ? 'Photo editing, reimagined' : 'Image to video, reimagined'}</p>
          <h1 className="hero-title serif">
            {activeTab === 'photo' ? (
              <>Transform your photos<span className="hero-title-italic"> with words.</span></>
            ) : (
              <>Turn your image<span className="hero-title-italic"> into motion.</span></>
            )}
          </h1>
          <p className="hero-lead">
            {activeTab === 'photo'
              ? 'Upload a photograph, describe the change you want in plain language, and let AI bring your vision to life. Your original image is always preserved.'
              : 'Upload an image, describe the motion or scene you want, and generate a short AI video. Default length is 10 seconds.'}
          </p>
        </section>

        <div className="mode-tabs" role="tablist" aria-label="Studio mode">
          <button role="tab" aria-selected={activeTab === 'photo'} className={`mode-tab ${activeTab === 'photo' ? 'active' : ''}`} onClick={() => setActiveTab('photo')}>
            <ImageIcon size={16} aria-hidden="true" />
            <span>Photo edit</span>
          </button>
          <button role="tab" aria-selected={activeTab === 'video'} className={`mode-tab ${activeTab === 'video' ? 'active' : ''}`} onClick={() => setActiveTab('video')}>
            <Film size={16} aria-hidden="true" />
            <span>Video edit</span>
          </button>
        </div>

        {!activeProviderLoading && activeProvider && !activeProvider.configured && (
          <div className="banner banner-warn" role="status">
            <Info size={18} aria-hidden="true" />
            <div className="banner-body">
              <p className="banner-title">AI service setup required</p>
              <p className="banner-text">
                {activeProvider.message || 'The AI provider is not configured.'}{' '}
                {activeTab === 'photo'
                  ? <>Add your Cloudflare credentials to <code>server/.env</code> and restart the server. Photo uses FLUX.2 [klein] for image editing.</>
                  : <>Configure the video provider in <code>server/.env</code> and restart the server. Set <code>AI_VIDEO_PROVIDER=agnes</code> (free Agnes API key) or <code>AI_VIDEO_PROVIDER=cloudflare</code> (Cloudflare credits required).</>}
              </p>
            </div>
          </div>
        )}

        {((activeTab === 'photo' && error) || (activeTab === 'video' && videoError)) && (
          <div className="banner banner-error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <div className="banner-body">
              <p className="banner-title">Something went wrong</p>
              <p className="banner-text">{activeTab === 'photo' ? error : videoError}</p>
            </div>
            <button className="banner-dismiss" onClick={() => activeTab === 'photo' ? setError(null) : setVideoError(null)} aria-label="Dismiss error">
              <X size={16} />
            </button>
          </div>
        )}

        {((activeTab === 'photo' && notice && !error) || (activeTab === 'video' && videoNotice && !videoError)) && (
          <div className="banner banner-note" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <div className="banner-body">
              <p className="banner-text">{activeTab === 'photo' ? notice : videoNotice}</p>
            </div>
            <button className="banner-dismiss" onClick={() => activeTab === 'photo' ? setNotice(null) : setVideoNotice(null)} aria-label="Dismiss notice">
              <X size={16} />
            </button>
          </div>
        )}

        {activeTab === 'photo' ? (
          <>
            <div className="workspace">
              <div className="panel">
                <div className="panel-header">
                  <div className="panel-header-left">
                    <span className="panel-step">1</span>
                    <div>
                      <h2 className="panel-title">Your photograph</h2>
                      <p className="panel-sub">Upload the image you want to edit. The original is kept safe.</p>
                    </div>
                  </div>
                  {sourcePreview && (
                    <div className="panel-header-actions">
                      <button className="btn btn-ghost btn-small" onClick={() => fileInputRef.current?.click()}><RefreshCw size={14} aria-hidden="true" />Replace</button>
                      <button className="btn btn-ghost btn-small btn-danger-ghost" onClick={clearImage}><X size={14} aria-hidden="true" />Remove</button>
                    </div>
                  )}
                </div>
                <div className="panel-body">
                  {!sourcePreview ? (
                    <div className={`dropzone ${isDragging ? 'is-dragging' : ''}`} onDrop={onDrop} onDragOver={onDragOver} onDragLeave={onDragLeave} onClick={() => fileInputRef.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click() } }} role="button" tabIndex={0} aria-label="Upload an image. Drop a file here or press Enter to browse.">
                      <div className="dropzone-icon"><Upload size={28} aria-hidden="true" /></div>
                      <p className="dropzone-title"><span className="dropzone-link">Drop your photo here</span> or click to browse</p>
                      <p className="dropzone-note">JPG, PNG or WEBP Â· up to 10 MB</p>
                      <p className="dropzone-note subtle">Your original image is never modified.</p>
                    </div>
                  ) : (
                    <div className="preview-wrap">
                      <div className="preview-frame"><img src={sourcePreview} alt="Source photograph to edit" className="preview-image" /></div>
                      <div className="preview-meta">
                        <div className="preview-meta-left">
                          <span className="meta-badge"><ImageIcon size={13} aria-hidden="true" />{sourceLabel === 'Original' ? 'Original photo' : 'Edited result (source)'}</span>
                          {sourceFile && <span className="meta-detail" title={sourceFile.name}>{sourceFile.name.length > 28 ? sourceFile.name.slice(0, 25) + 'â€¦' : sourceFile.name}<span className="meta-dot">Â·</span>{formatBytes(sourceFile.size)}</span>}
                        </div>
                        {sourceLabel === 'Edited result' && originalPreview && (
                          <button className="btn btn-ghost btn-small" onClick={restoreOriginal}><RefreshCw size={13} aria-hidden="true" />Use original</button>
                        )}
                      </div>
                    </div>
                  )}
                  <input ref={fileInputRef} type="file" accept={ACCEPTED_EXTENSIONS} onChange={onFileInputChange} className="sr-only" aria-hidden="true" tabIndex={-1} />

                  <div className="reference-block">
                    <div className="reference-head">
                      <div>
                        <p className="field-label">Reference image mode</p>
                        <p className="panel-sub">Turn this on only when you want to use a second image (for example, clothing) as a visual reference.</p>
                      </div>
                    </div>
                    <label className="mode-toggle">
                      <input type="checkbox" checked={useReferenceImage} onChange={(e) => {
                        const on = e.target.checked
                        setUseReferenceImage(on)
                        if (!on) {
                          setReferenceFile(null)
                          setReferencePreview(null)
                          setIsDraggingReference(false)
                          if (referenceInputRef.current) referenceInputRef.current.value = ''
                          setNotice('Switched to default mode: original image + prompt only.')
                        } else {
                          setNotice('Reference mode enabled. Upload a second image to guide the edit.')
                        }
                      }} />
                      <span className="mode-toggle-ui" aria-hidden="true"></span>
                      <span className="mode-toggle-text">
                        <span className="mode-toggle-title">Use second/reference image</span>
                        <span className="mode-toggle-desc">Off = default mode (original photo + prompt only). On = add a clothing/reference photo.</span>
                      </span>
                    </label>
                    {useReferenceImage && (
                      <div className="reference-active">
                        <div className="reference-active-head">
                          <p className="field-label">Clothing / reference image</p>
                          {referencePreview && (
                            <button className="btn btn-ghost btn-small btn-danger-ghost" onClick={clearReference}><X size={14} aria-hidden="true" />Remove</button>
                          )}
                        </div>
                        {!referencePreview ? (
                          <div className={`dropzone dropzone-reference ${isDraggingReference ? 'is-dragging' : ''}`} onDrop={onReferenceDrop} onDragOver={onReferenceDragOver} onDragLeave={onReferenceDragLeave} onClick={() => referenceInputRef.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); referenceInputRef.current?.click() } }} role="button" tabIndex={0} aria-label="Upload a clothing or reference image.">
                            <div className="dropzone-icon dropzone-icon-small"><Upload size={20} aria-hidden="true" /></div>
                            <p className="dropzone-title"><span className="dropzone-link">Add a clothing/reference photo</span></p>
                            <p className="dropzone-note">JPG, PNG or WEBP Â· up to 10 MB</p>
                          </div>
                        ) : (
                          <div className="reference-preview">
                            <div className="reference-thumb-frame"><img src={referencePreview} alt="Clothing reference" className="reference-thumb" /></div>
                            <div className="reference-meta">
                              <p className="reference-name" title={referenceFile?.name || 'Reference image'}>{referenceFile?.name ? (referenceFile.name.length > 36 ? referenceFile.name.slice(0, 33) + 'â€¦' : referenceFile.name) : 'Reference image'}</p>
                              <p className="reference-note">This image will be sent as <span className="mono">input_image_1</span>.</p>
                              <button className="btn btn-ghost btn-small" onClick={() => referenceInputRef.current?.click()}><RefreshCw size={13} aria-hidden="true" />Replace reference</button>
                            </div>
                          </div>
                        )}
                        <input ref={referenceInputRef} type="file" accept={ACCEPTED_EXTENSIONS} onChange={onReferenceInputChange} className="sr-only" aria-hidden="true" tabIndex={-1} />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <div className="panel-header-left">
                    <span className="panel-step">2</span>
                    <div>
                      <h2 className="panel-title">Describe your edit</h2>
                      <p className="panel-sub">Tell the AI what to change, in your own words.</p>
                    </div>
                  </div>
                  <button className="btn btn-ghost btn-small" onClick={copyPrompt} disabled={!prompt.trim()} title="Copy prompt"><Copy size={14} aria-hidden="true" /><span className="hide-mobile">Copy</span></button>
                </div>
                <div className="panel-body">
                  <label className="field-label" htmlFor="prompt-editor">Editing instruction</label>
                  <textarea id="prompt-editor" className="prompt-input" placeholder="For example: Replace the background with a cozy cafÃ© interior, keep the person looking natural, and make the lighting warm and softâ€¦" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={6} maxLength={2000} disabled={isGenerating} />
                  <div className="prompt-meta">
                    <span className="prompt-hint">Be specific about what to keep and what to change.</span>
                    <span className={`char-count ${prompt.length > 1800 ? 'near-limit' : ''}`}>{prompt.length} / 2000</span>
                  </div>
                  <div className="examples">
                    <p className="examples-label">Try an example</p>
                    <div className="examples-list">
                      {EXAMPLE_PROMPTS.map((ex, i) => (
                        <button key={i} type="button" className="example-chip" onClick={() => { setPrompt(ex); document.getElementById('prompt-editor')?.focus() }} disabled={isGenerating}>{ex}</button>
                      ))}
                    </div>
                  </div>
                  <div className="options-row">
                    <div className="option-field">
                      <label className="option-label" htmlFor="out-width">Output width</label>
                      <div className="select-wrap">
                        <select id="out-width" value={width} onChange={(e) => setWidth(Number(e.target.value))} disabled={isGenerating} className="select">
                          {[512, 768, 1024, 1280, 1536].map((v) => <option key={v} value={v}>{v}px</option>)}
                        </select>
                        <ChevronDown size={14} className="select-caret" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="option-field">
                      <label className="option-label" htmlFor="out-height">Output height</label>
                      <div className="select-wrap">
                        <select id="out-height" value={height} onChange={(e) => setHeight(Number(e.target.value))} disabled={isGenerating} className="select">
                          {[512, 768, 1024, 1280, 1536].map((v) => <option key={v} value={v}>{v}px</option>)}
                        </select>
                        <ChevronDown size={14} className="select-caret" aria-hidden="true" />
                      </div>
                    </div>
                    <p className="options-note"><Info size={13} aria-hidden="true" /><span>The AI uses your photo as a reference and generates the edited result at the chosen size.</span></p>
                  </div>
                  <div className="action-row">
                    <button className="btn btn-primary btn-generate" onClick={handleGenerate} disabled={!canGenerate}>
                      {isGenerating ? (<><Loader2 size={18} className="spin" aria-hidden="true" />Generating your editâ€¦</>) : (<><Wand2 size={18} aria-hidden="true" />Generate edit</>)}
                    </button>
                    <p className="action-hint">{!sourceFile ? 'Upload a photo to get started.' : !prompt.trim() ? 'Write an instruction to enable generation.' : useReferenceImage && referenceFile ? 'This sends your photo, reference image, and instruction to the AI model.' : 'This sends your photo and instruction to the AI model.'}</p>
                  </div>
                </div>
              </div>
            </div>

            <section className="result-section" ref={resultRef} aria-labelledby="result-heading">
              <div className="result-header">
                <div>
                  <p className="eyebrow">3. Your result</p>
                  <h2 id="result-heading" className="result-title serif">The edited photograph</h2>
                  <p className="result-sub">Compare with the original, download it, or use it as the source for another round of edits.</p>
                </div>
                {resultImage && (
                  <div className="result-actions">
                    <button className="btn btn-secondary" onClick={useResultAsSource}><Sparkles size={16} aria-hidden="true" />Edit this result</button>
                    <button className="btn btn-primary" onClick={downloadResult}><Download size={16} aria-hidden="true" />Download</button>
                  </div>
                )}
              </div>
              {!resultImage ? (
                <div className="result-empty">
                  <div className="result-empty-inner">
                    <div className="result-empty-icon" aria-hidden="true"><ImageIcon size={28} /></div>
                    <p className="result-empty-title">Your edited image will appear here</p>
                    <p className="result-empty-text">Upload a photo, describe the change you want, and click <strong>Generate edit</strong>. The AI-processed result will be shown side by side with your original.</p>
                  </div>
                </div>
              ) : (
                <div className="result-body">
                  <div className="compare-toolbar">
                    <div className="compare-tabs" role="radiogroup" aria-label="Comparison view">
                      <button role="radio" aria-checked={compareMode === 'slider'} className={`compare-tab ${compareMode === 'slider' ? 'active' : ''}`} onClick={() => setCompareMode('slider')}><ArrowRightLeft size={14} aria-hidden="true" />Slider compare</button>
                      <button role="radio" aria-checked={compareMode === 'side'} className={`compare-tab ${compareMode === 'side' ? 'active' : ''}`} onClick={() => setCompareMode('side')}><ImageIcon size={14} aria-hidden="true" />Side by side</button>
                    </div>
                    <label className="toggle-label"><input type="checkbox" checked={showCompare} onChange={(e) => setShowCompare(e.target.checked)} /><span>Show original</span></label>
                  </div>
                  {compareMode === 'slider' && showCompare && originalPreview ? (
                    <div className="slider-compare">
                      <div className="slider-frame">
                        <img src={resultImage} alt="AI edited result" className="slider-img slider-img-base" draggable={false} />
                        <img src={originalPreview} alt="Original photograph" className="slider-img slider-img-top" style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }} draggable={false} />
                        <div className="slider-handle" style={{ left: `${sliderPos}%` }} aria-hidden="true"><div className="slider-handle-line" /><div className="slider-handle-knob"><ArrowRightLeft size={14} /></div><div className="slider-handle-line" /></div>
                        <div className="slider-badge slider-badge-left">Original</div>
                        <div className="slider-badge slider-badge-right">Edited</div>
                        <input type="range" min={2} max={98} value={sliderPos} onChange={(e) => setSliderPos(Number(e.target.value))} className="slider-range" aria-label="Comparison slider position" />
                      </div>
                      <p className="slider-caption">Drag the slider to compare the original and edited versions.</p>
                    </div>
                  ) : (
                    <div className={`side-compare ${showCompare && originalPreview ? '' : 'single'}`}>
                      {showCompare && originalPreview && (
                        <figure className="compare-card">
                          <div className="compare-frame"><img src={originalPreview} alt="Original photograph" className="compare-img" /></div>
                          <figcaption className="compare-caption"><span className="compare-caption-label">Original</span><span className="compare-caption-note">Your uploaded photo, unchanged</span></figcaption>
                        </figure>
                      )}
                      <figure className="compare-card compare-card-result">
                        <div className="compare-frame"><img src={resultImage} alt="AI edited result" className="compare-img" /></div>
                        <figcaption className="compare-caption"><span className="compare-caption-label">Edited result</span><span className="compare-caption-note">{resultMeta?.model ? `Generated with ${resultMeta.model.split('/').pop()}` : 'AI-generated edit'}</span></figcaption>
                      </figure>
                    </div>
                  )}
                  {resultMeta && <p className="result-footnote">Generated via <span className="mono">{resultMeta.provider || 'AI provider'}</span>{resultMeta.model ? <span className="mono"> Â· {resultMeta.model}</span> : null}. Results may vary â€” refine your prompt and generate again for a different take.</p>}
                </div>
              )}
            </section>

            {history.length > 0 && (
              <section className="history-section" aria-labelledby="history-heading">
                <div className="history-header">
                  <div className="history-header-left">
                    <History size={18} aria-hidden="true" className="history-icon" />
                    <div>
                      <h2 id="history-heading" className="history-title">Session history</h2>
                      <p className="history-sub">Recent edits from this session. Click one to view it, or use it as a new source.</p>
                    </div>
                  </div>
                  <span className="history-count">{history.length} {history.length === 1 ? 'item' : 'items'}</span>
                </div>
                <div className="history-grid">
                  {history.map((item) => (
                    <div key={item.id} className="history-card">
                      <button className="history-thumb-btn" onClick={() => loadHistoryItem(item)} aria-label={`View edit: ${item.prompt}`}>
                        <img src={item.image} alt="" className="history-thumb" loading="lazy" />
                      </button>
                      <div className="history-card-body">
                        <p className="history-prompt" title={item.prompt}>{item.prompt}</p>
                        <div className="history-card-actions">
                          <button className="btn btn-ghost btn-tiny" onClick={() => loadHistoryItem(item)}>View</button>
                          <button className="btn btn-ghost btn-tiny" onClick={() => useHistoryAsSource(item)}>Use as source</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            <div className="workspace">
              <div className="panel">
                <div className="panel-header">
                  <div className="panel-header-left">
                    <span className="panel-step">1</span>
                    <div>
                      <h2 className="panel-title">Source image</h2>
                      <p className="panel-sub">Upload the image you want to animate into a video.</p>
                    </div>
                  </div>
                  {videoSourcePreview && (
                    <div className="panel-header-actions">
                      <button className="btn btn-ghost btn-small" onClick={() => videoFileInputRef.current?.click()}><RefreshCw size={14} aria-hidden="true" />Replace</button>
                      <button className="btn btn-ghost btn-small btn-danger-ghost" onClick={clearVideoImage}><X size={14} aria-hidden="true" />Remove</button>
                    </div>
                  )}
                </div>
                <div className="panel-body">
                  {!videoSourcePreview ? (
                    <div className={`dropzone ${isDraggingVideo ? 'is-dragging' : ''}`} onDrop={onVideoDrop} onDragOver={onVideoDragOver} onDragLeave={onVideoDragLeave} onClick={() => videoFileInputRef.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); videoFileInputRef.current?.click() } }} role="button" tabIndex={0} aria-label="Upload an image for video generation.">
                      <div className="dropzone-icon"><Clapperboard size={28} aria-hidden="true" /></div>
                      <p className="dropzone-title"><span className="dropzone-link">Drop an image here</span> or click to browse</p>
                      <p className="dropzone-note">JPG, PNG or WEBP Â· up to 10 MB</p>
                      <p className="dropzone-note subtle">This image will be used as the starting frame.</p>
                    </div>
                  ) : (
                    <div className="preview-wrap">
                      <div className="preview-frame"><img src={videoSourcePreview} alt="Source for video generation" className="preview-image" /></div>
                      <div className="preview-meta">
                        <div className="preview-meta-left">
                          <span className="meta-badge"><ImageIcon size={13} aria-hidden="true" />Video source image</span>
                          {videoSourceFile && <span className="meta-detail" title={videoSourceFile.name}>{videoSourceFile.name.length > 28 ? videoSourceFile.name.slice(0, 25) + 'â€¦' : videoSourceFile.name}<span className="meta-dot">Â·</span>{formatBytes(videoSourceFile.size)}</span>}
                        </div>
                      </div>
                    </div>
                  )}
                  <input ref={videoFileInputRef} type="file" accept={ACCEPTED_EXTENSIONS} onChange={onVideoFileInputChange} className="sr-only" aria-hidden="true" tabIndex={-1} />
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <div className="panel-header-left">
                    <span className="panel-step">2</span>
                    <div>
                      <h2 className="panel-title">Describe the video</h2>
                      <p className="panel-sub">Tell the AI how the image should move or what should happen.</p>
                    </div>
                  </div>
                </div>
                <div className="panel-body">
                  <label className="field-label" htmlFor="video-prompt">Video instruction</label>
                  <textarea id="video-prompt" className="prompt-input" placeholder="For example: Slowly zoom in while the clouds drift and the hair moves gently in the wind, cinematic lightingâ€¦" value={videoPrompt} onChange={(e) => setVideoPrompt(e.target.value)} rows={6} maxLength={2000} disabled={isGeneratingVideo} />
                  <div className="prompt-meta">
                    <span className="prompt-hint">Describe motion, camera movement, and mood.</span>
                    <span className={`char-count ${videoPrompt.length > 1800 ? 'near-limit' : ''}`}>{videoPrompt.length} / 2000</span>
                  </div>
                  <div className="options-row">
                    <div className="option-field">
                      <label className="option-label" htmlFor="video-duration">Duration</label>
                      <div className="select-wrap">
                        <select id="video-duration" value={videoDuration} onChange={(e) => setVideoDuration(Number(e.target.value))} disabled={isGeneratingVideo} className="select">
                          {[4, 5, 6, 8, 10, 12, 16].map((v) => <option key={v} value={v}>{v} seconds</option>)}
                        </select>
                        <ChevronDown size={14} className="select-caret" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="option-field">
                      <label className="option-label" htmlFor="video-resolution">Resolution</label>
                      <div className="select-wrap">
                        <select id="video-resolution" value={videoResolution} onChange={(e) => setVideoResolution(e.target.value as '540p' | '720p' | '1080p')} disabled={isGeneratingVideo} className="select">
                          <option value="540p">540p</option>
                          <option value="720p">720p (default)</option>
                          <option value="1080p">1080p</option>
                        </select>
                        <ChevronDown size={14} className="select-caret" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="option-field">
                      <label className="option-label" htmlFor="video-aspect">Aspect ratio</label>
                      <div className="select-wrap">
                        <select id="video-aspect" value={videoAspectRatio} onChange={(e) => setVideoAspectRatio(e.target.value as any)} disabled={isGeneratingVideo} className="select">
                          <option value="auto">Auto</option>
                          <option value="16:9">16:9</option>
                          <option value="9:16">9:16</option>
                          <option value="1:1">1:1</option>
                          <option value="4:3">4:3</option>
                          <option value="3:4">3:4</option>
                        </select>
                        <ChevronDown size={14} className="select-caret" aria-hidden="true" />
                      </div>
                    </div>
                    <p className="options-note"><Info size={13} aria-hidden="true" /><span>Uses the configured video provider ({videoProvider?.model || 'Agnes / Cloudflare'}). Generation can take a minute.</span></p>
                  </div>
                  <div className="action-row">
                    <button className="btn btn-primary btn-generate" onClick={handleGenerateVideo} disabled={!canGenerateVideo}>
                      {isGeneratingVideo ? (<><Loader2 size={18} className="spin" aria-hidden="true" />Generating videoâ€¦</>) : (<><Play size={18} aria-hidden="true" />Generate video</>)}
                    </button>
                    <p className="action-hint">{!videoSourceFile ? 'Upload an image to get started.' : !videoPrompt.trim() ? 'Write an instruction to enable generation.' : 'This sends your image and instruction to the video AI model.'}</p>
                  </div>
                </div>
              </div>
            </div>

            <section className="result-section" ref={videoResultRef} aria-labelledby="video-result-heading">
              <div className="result-header">
                <div>
                  <p className="eyebrow">3. Your video</p>
                  <h2 id="video-result-heading" className="result-title serif">The generated video</h2>
                  <p className="result-sub">Preview the result and download the video file.</p>
                </div>
                {videoResultUrl && (
                  <div className="result-actions">
                    <a className="btn btn-primary" href={videoResultUrl} target="_blank" rel="noreferrer" download><Download size={16} aria-hidden="true" />Download / Open</a>
                  </div>
                )}
              </div>
              {!videoResultUrl ? (
                <div className="result-empty">
                  <div className="result-empty-inner">
                    <div className="result-empty-icon" aria-hidden="true"><Film size={28} /></div>
                    <p className="result-empty-title">Your generated video will appear here</p>
                    <p className="result-empty-text">Upload an image, describe the motion, and click <strong>Generate video</strong>.</p>
                  </div>
                </div>
              ) : (
                <div className="result-body">
                  <div className="video-frame">
                    <video src={videoResultUrl} controls playsInline className="result-video" />
                  </div>
                  {videoMeta && <p className="result-footnote">Generated via <span className="mono">{videoMeta.provider || 'AI provider'}</span>{videoMeta.model ? <span className="mono"> Â· {videoMeta.model}</span> : null}{videoMeta.duration ? <span className="mono"> Â· {videoMeta.duration}s</span> : null}.</p>}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <span className="brand-name"><span className="brand-ai">AI</span> Photo Studio</span>
            <p className="footer-tagline">Edit photos and animate images with AI.</p>
          </div>
          <div className="footer-notes">
            <p className="footer-note"><strong>How it works:</strong> Photo edit uses Cloudflare Workers AI (FLUX.2 [klein]) for real image-to-image editing. Video edit can use Agnes (free hosted API, no Cloudflare credits) or Cloudflare video models, depending on <code>server/.env</code>.</p>
            <p className="footer-note muted">Your original uploads are never modified. Generated results may vary. Use only images you have the right to use.</p>
          </div>
        </div>
        <div className="footer-bottom">
          <span>Â© {new Date().getFullYear()} AI Photo Studio</span>
          <span className="footer-bottom-right">Built for real AI media editing.</span>
        </div>
      </footer>
    </div>
  )
}

