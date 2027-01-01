export interface AudioCapture {
  analyser: Pick<AnalyserNode, 'frequencyBinCount' | 'getByteFrequencyData'> & { context: { sampleRate: number } }
  withoutAudio: boolean
  sourceLabel: string | null
  previewImage: string | null
  stop: () => void
}

async function captureVideoFrame(stream: MediaStream): Promise<string | null> {
  if (stream.getVideoTracks().length === 0) return null
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.style.cssText = 'position:fixed; top:0; left:0; width:1px; height:1px; opacity:0; pointer-events:none;'
  video.srcObject = stream
  document.body.appendChild(video)
  try {
    return await new Promise<string | null>((resolve) => {
      const timeoutId = setTimeout(() => resolve(null), 1500)
      video.onloadeddata = () => {
        clearTimeout(timeoutId)
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth || 320
        canvas.height = video.videoHeight || 180
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.7))
      }
      video.onerror = () => {
        clearTimeout(timeoutId)
        resolve(null)
      }
      void video.play().catch(() => {
        clearTimeout(timeoutId)
        resolve(null)
      })
    })
  } finally {
    video.srcObject = null
    video.remove()
  }
}

export async function captureTabAudio(onEnded?: () => void): Promise<AudioCapture> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
  const videoTracks = stream.getVideoTracks()
  const audioTracks = stream.getAudioTracks()
  const sourceLabel = videoTracks[0]?.label || audioTracks[0]?.label || 'shared tab'
  const previewImage = await captureVideoFrame(stream)
  videoTracks.forEach((t) => t.stop())

  if (audioTracks.length === 0) {
    audioTracks.forEach((t) => t.stop())
    throw new Error('No audio track in that share -- check "Share tab audio" in the picker and try again.')
  }
  if (onEnded) audioTracks[0].addEventListener('ended', onEnded)

  const audioContext = new AudioContext()
  const source = audioContext.createMediaStreamSource(stream)
  const analyser = audioContext.createAnalyser()
  analyser.fftSize = 2048
  source.connect(analyser)

  const stop = () => {
    audioTracks.forEach((t) => t.stop())
    if (audioContext.state !== 'closed') void audioContext.close().catch(() => {})
  }

  return { analyser, withoutAudio: false, sourceLabel, previewImage, stop }
}

export function createSilentCapture(): AudioCapture {
  return {
    analyser: { frequencyBinCount: 1024, context: { sampleRate: 48000 }, getByteFrequencyData: (data) => data.fill(0) },
    withoutAudio: true,
    sourceLabel: null,
    previewImage: null,
    stop: () => {},
  }
}
