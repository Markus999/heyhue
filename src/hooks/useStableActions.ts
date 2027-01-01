import { useLayoutEffect, useRef, useState } from 'react'

export function useStableActions<T extends Record<string, (...args: never[]) => unknown>>(latest: T): T {
  const ref = useRef(latest)
  useLayoutEffect(() => {
    ref.current = latest
  })
  const [facade] = useState(
    () =>
      Object.fromEntries(
        Object.keys(latest).map((key) => [
          key,
          (...args: unknown[]) => (ref.current[key] as (...innerArgs: unknown[]) => unknown)(...args),
        ]),
      ) as unknown as T,
  )
  return facade
}
