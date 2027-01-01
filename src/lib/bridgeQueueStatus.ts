const QUEUE_WARNING_THRESHOLD = 3

type Listener = (busy: boolean) => void
const listeners = new Set<Listener>()
let lastBusy = false
let clearTimer: ReturnType<typeof setTimeout> | null = null

export function reportQueueDepth(depth: number): void {
  if (depth >= QUEUE_WARNING_THRESHOLD) {
    if (clearTimer) clearTimeout(clearTimer)
    clearTimer = setTimeout(() => setBusy(false), 4000)
    setBusy(true)
  }
}

function setBusy(busy: boolean) {
  if (busy === lastBusy) return
  lastBusy = busy
  for (const listener of listeners) listener(busy)
}

export function subscribeQueueBusy(listener: Listener): () => void {
  listeners.add(listener)
  listener(lastBusy)
  return () => listeners.delete(listener)
}
