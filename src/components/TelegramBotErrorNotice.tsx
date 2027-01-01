import { useEffect, useRef, useState } from 'react'
import { getSettings, updateSettings } from '../api/hueSettings'

const CHECK_INTERVAL_MS = 60_000

export function TelegramBotErrorNotice() {
  const [message, setMessage] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    let cancelled = false
    const check = () => {
      void getSettings().then((settings) => {
        if (!cancelled) setMessage(settings.telegramInboundError)
      })
    }
    check()
    const interval = setInterval(check, CHECK_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (message && !dialog.open) dialog.showModal()
    if (!message && dialog.open) dialog.close()
  }, [message])

  const dismiss = () => {
    setMessage(null)
    void updateSettings({ telegramInboundError: null })
  }

  return (
    <dialog ref={dialogRef} className="form-dialog">
      <h3>⚠️ Telegram bot disabled</h3>
      <p>{message}</p>
      <div className="dialog-actions">
        <button type="button" className="button-primary" onClick={dismiss}>
          Got it
        </button>
      </div>
    </dialog>
  )
}
