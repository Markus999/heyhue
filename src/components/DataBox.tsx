import type { ReactNode } from 'react'
import { CopyButton } from './CopyButton'

interface DataBoxProps {
  title: string
  value: unknown
  className?: string
  children?: ReactNode
  headerAction?: ReactNode
  hideHeader?: boolean
}

export function DataBox({ title, value, className, children, headerAction, hideHeader }: DataBoxProps) {
  const count = value && typeof value === 'object' ? Object.keys(value).length : undefined

  return (
    <section className={className ? `data-box ${className}` : 'data-box'}>
      {!hideHeader && (
        <div className="data-box-header">
          <h3>
            {title}
            {count !== undefined && <span className="data-box-count"> ({count})</span>}
          </h3>
          {(headerAction || !children) && (
            <div className="header-button-row">
              {!children && <CopyButton getText={() => JSON.stringify(value, null, 2)} />}
              {headerAction}
            </div>
          )}
        </div>
      )}
      {children ?? <pre>{JSON.stringify(value, null, 2)}</pre>}
    </section>
  )
}
