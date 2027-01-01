import { useState, type KeyboardEvent, type ReactNode } from 'react'

interface CollapsibleSectionProps {
  title: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}

export function CollapsibleSection({ title, defaultOpen = false, children }: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen)

  const toggle = () => setOpen((v) => !v)
  const handleKeyDown = (e: KeyboardEvent<HTMLHeadingElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    toggle()
  }

  return (
    <section className="collapsible-section">
      <h4
        className="collapsible-section-header"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={handleKeyDown}
      >
        <span className={`collapsible-section-chevron${open ? ' expanded' : ''}`} aria-hidden="true" />
        {title}
      </h4>
      {open && <div className="collapsible-section-body">{children}</div>}
    </section>
  )
}
