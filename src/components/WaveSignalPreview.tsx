import { useEffect, useRef, useState } from 'react'
import type { WaveLightDesign } from '../lib/audioReactive'
import { musicSyncEngine } from '../lib/musicSyncEngine'
import { BandSignalPreview } from './BandSignalPreview'
import { ModulatorPreview } from './ModulatorPreview'

export function WaveSignalPreview({ design }: { design: WaveLightDesign }) {
  const [source, setSource] = useState(design.source)
  const [shape, setShape] = useState(design.shape)
  const designRef = useRef(design)
  useEffect(() => {
    designRef.current = design
  })

  useEffect(() => {
    let rafId: number
    const follow = (now: number) => {
      const { wave } = musicSyncEngine.liveWave(designRef.current, now)
      setSource(wave.source)
      setShape(wave.shape)
      rafId = requestAnimationFrame(follow)
    }
    rafId = requestAnimationFrame(follow)
    return () => cancelAnimationFrame(rafId)
  }, [])

  if (source === 'band') return <BandSignalPreview design={design} />
  return (
    <ModulatorPreview
      modulator={{ id: 'wave-shape-preview', target: '', shape, rateHz: design.rateHz, depth: design.depth, enabled: true, syncToBeat: false }}
    />
  )
}
