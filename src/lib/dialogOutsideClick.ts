import type { MouseEvent } from 'react'

export function isOutsideDialogClick(
  dialog: HTMLDialogElement,
  e: MouseEvent<HTMLDialogElement>,
): boolean {
  if (e.target !== dialog) return false
  const rect = dialog.getBoundingClientRect()
  return (
    e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom
  )
}
