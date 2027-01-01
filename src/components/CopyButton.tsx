import { useEffect, useRef, useState, type MouseEvent } from 'react'

interface CopyButtonProps {
  getText: () => string
  label?: string
  className?: string
}

export function CopyButton({ getText, label = 'Copy', className }: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [])

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    void navigator.clipboard
      .writeText(getText())
      .then(() => {
        setCopied(true)
        if (timeoutRef.current) clearTimeout(timeoutRef.current)
        timeoutRef.current = setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {
      })
  }

  return (
    <button
      type="button"
      className={className ? `icon-button copy-button ${className}` : 'icon-button copy-button'}
      aria-label={copied ? 'Copied' : label}
      onClick={handleClick}
    >
      {copied ? '✓' : '📋'}
    </button>
  )
}
