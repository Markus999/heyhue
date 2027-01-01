export const GRADIENT_STYLES = {
  linear: { label: 'Linear', apiMode: 'interpolated_palette', minColors: 3, maxColors: 3 },
  mirrored: { label: 'Mirrored', apiMode: 'interpolated_palette_mirrored', minColors: 3, maxColors: 3 },
  diffuse: { label: 'Diffuse', apiMode: 'interpolated_palette', minColors: 2, maxColors: 5 },
  segmented: { label: 'Segmented', apiMode: 'segmented_palette', minColors: 2, maxColors: 5 },
  random: { label: 'Random', apiMode: 'random_pixelated', minColors: 2, maxColors: 5 },
} as const

export type GradientStyle = keyof typeof GRADIENT_STYLES

export function styleForApiMode(apiMode: string, pointCount: number): GradientStyle {
  if (apiMode === 'interpolated_palette_mirrored') return 'mirrored'
  if (apiMode === 'segmented_palette') return 'segmented'
  if (apiMode === 'random_pixelated') return 'random'
  return pointCount > 3 ? 'diffuse' : 'linear'
}

export function compensateRandomPixelatedOrder<T>(points: T[], style: GradientStyle): T[] {
  if (style !== 'random') return points
  const result = [...points]
  const oddIndices: number[] = []
  for (let i = 1; i < result.length; i += 2) oddIndices.push(i)
  const oddValues = oddIndices.map((i) => result[i]).reverse()
  oddIndices.forEach((i, k) => {
    result[i] = oddValues[k]
  })
  return result
}
