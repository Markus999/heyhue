export interface Point {
  x: number
  y: number
}

export type FixtureShape = 'line' | 'grid' | 'rondell'

export interface FixtureLayoutResult {
  shape: FixtureShape
  positions: Point[]
  confidence: number
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

const NORTH_ANGLE = -Math.PI / 2

function rotateToNorth(order: number[], sortedAngles: number[]): number[] {
  const n = order.length
  let bestRank = 0
  let bestDist = Infinity
  for (let i = 0; i < n; i++) {
    const diff = Math.abs(sortedAngles[i] - NORTH_ANGLE) % (2 * Math.PI)
    const angularDist = Math.min(diff, 2 * Math.PI - diff)
    if (angularDist < bestDist) {
      bestDist = angularDist
      bestRank = i
    }
  }
  return [...order.slice(bestRank), ...order.slice(0, bestRank)]
}

function tryLine(points: Point[]): FixtureLayoutResult | null {
  const n = points.length
  const cx = points.reduce((s, p) => s + p.x, 0) / n
  const cy = points.reduce((s, p) => s + p.y, 0) / n
  let sxx = 0,
    syy = 0,
    sxy = 0
  for (const p of points) {
    const dx = p.x - cx
    const dy = p.y - cy
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  sxx /= n
  syy /= n
  sxy /= n
  const trace = sxx + syy
  const det = sxx * syy - sxy * sxy
  const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det))
  const lambdaMax = trace / 2 + disc
  const lambdaMin = trace / 2 - disc
  const majorSpread = Math.sqrt(Math.max(0, lambdaMax))
  const minorSpread = Math.sqrt(Math.max(0, lambdaMin))
  if (majorSpread < 1e-6) return null
  const residualRatio = minorSpread / majorSpread
  const LINE_RESIDUAL_RATIO_MAX = 0.22
  if (residualRatio > LINE_RESIDUAL_RATIO_MAX) return null
  let ax = sxy
  let ay = lambdaMax - sxx
  if (Math.hypot(ax, ay) < 1e-9) {
    ax = sxx >= syy ? 1 : 0
    ay = sxx >= syy ? 0 : 1
  }
  const alen = Math.hypot(ax, ay)
  ax /= alen
  ay /= alen
  const ts = points.map((p) => (p.x - cx) * ax + (p.y - cy) * ay)
  const order = points.map((_, i) => i).sort((a, b) => ts[a] - ts[b])
  const tMin = Math.min(...ts)
  const tMax = Math.max(...ts)
  const positions: Point[] = new Array(n)
  order.forEach((originalIndex, rank) => {
    const t = n === 1 ? 0 : tMin + ((tMax - tMin) * rank) / (n - 1)
    positions[originalIndex] = { x: cx + ax * t, y: cy + ay * t }
  })
  return { shape: 'line', positions, confidence: 1 - residualRatio / LINE_RESIDUAL_RATIO_MAX }
}

function tryRondell(points: Point[]): FixtureLayoutResult | null {
  const n = points.length
  if (n < 3) return null
  let Sxx = 0,
    Sxy = 0,
    Sx = 0,
    Syy = 0,
    Sy = 0,
    S1 = n,
    Sxz = 0,
    Syz = 0,
    Sz = 0
  for (const p of points) {
    const z = p.x * p.x + p.y * p.y
    Sxx += p.x * p.x
    Sxy += p.x * p.y
    Sx += p.x
    Syy += p.y * p.y
    Sy += p.y
    Sxz += p.x * z
    Syz += p.y * z
    Sz += z
  }
  const m = [
    [2 * Sxx, 2 * Sxy, Sx, Sxz],
    [2 * Sxy, 2 * Syy, Sy, Syz],
    [2 * Sx, 2 * Sy, S1, Sz],
  ]
  for (let col = 0; col < 3; col++) {
    let pivot = col
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r
    if (Math.abs(m[pivot][col]) < 1e-9) return null
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    for (let r = 0; r < 3; r++) {
      if (r === col) continue
      const factor = m[r][col] / m[col][col]
      for (let c2 = col; c2 < 4; c2++) m[r][c2] -= factor * m[col][c2]
    }
  }
  const a = m[0][3] / m[0][0]
  const b = m[1][3] / m[1][1]
  const c = m[2][3] / m[2][2]
  const r = Math.sqrt(Math.max(0, c + a * a + b * b))
  if (r < 1e-6) return null
  const residuals = points.map((p) => Math.abs(dist(p, { x: a, y: b }) - r))
  const maxResidualRatio = Math.max(...residuals) / r
  const RADIUS_RESIDUAL_RATIO_MAX = 0.22
  if (maxResidualRatio > RADIUS_RESIDUAL_RATIO_MAX) return null
  const angles = points.map((p) => Math.atan2(p.y - b, p.x - a))
  const order = points.map((_, i) => i).sort((i, j) => angles[i] - angles[j])
  const sortedAngles = order.map((i) => angles[i])
  const gaps = sortedAngles.map((ang, k) => {
    const next = k === sortedAngles.length - 1 ? sortedAngles[0] + 2 * Math.PI : sortedAngles[k + 1]
    return next - ang
  })
  const evenGap = (2 * Math.PI) / n
  const maxGapRatio = Math.max(...gaps) / evenGap
  const ANGLE_GAP_RATIO_MAX = 2.2
  if (maxGapRatio > ANGLE_GAP_RATIO_MAX) return null
  const positions: Point[] = new Array(n)
  const rotatedOrder = rotateToNorth(order, sortedAngles)
  rotatedOrder.forEach((originalIndex, rank) => {
    const ang = NORTH_ANGLE + rank * evenGap
    positions[originalIndex] = { x: a + r * Math.cos(ang), y: b + r * Math.sin(ang) }
  })
  const confidence = 1 - 0.5 * (maxResidualRatio / RADIUS_RESIDUAL_RATIO_MAX + (maxGapRatio - 1) / (ANGLE_GAP_RATIO_MAX - 1))
  return { shape: 'rondell', positions, confidence: Math.max(0, confidence) }
}

function tryGrid(points: Point[]): FixtureLayoutResult | null {
  const n = points.length
  let best: FixtureLayoutResult | null = null
  for (let rows = 2; rows * rows <= n; rows++) {
    if (n % rows !== 0) continue
    const cols = n / rows
    if (cols < 2) continue
    for (const [r, c] of [
      [rows, cols],
      [cols, rows],
    ]) {
      const result = tryGridShape(points, r, c)
      if (result && (!best || result.confidence > best.confidence)) best = result
    }
  }
  return best
}

function tryGridShape(points: Point[], rows: number, cols: number): FixtureLayoutResult | null {
  const n = points.length
  const byY = points.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y)
  const bands: { p: Point; i: number }[][] = []
  for (let r = 0; r < rows; r++) bands.push(byY.slice(r * cols, (r + 1) * cols))
  const bandCenterYs = bands.map((band) => band.reduce((s, e) => s + e.p.y, 0) / band.length)
  const bandSpreadYs = bands.map((band) => Math.max(...band.map((e) => e.p.y)) - Math.min(...band.map((e) => e.p.y)))
  const yRange = Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y))
  if (yRange < 1e-6) return null
  const minRowGap = Math.min(...bandCenterYs.slice(1).map((y, k) => y - bandCenterYs[k]))
  const maxRowSpread = Math.max(...bandSpreadYs)
  const GRID_BAND_SPREAD_RATIO_MAX = 0.4
  if (rows > 1 && maxRowSpread / minRowGap > GRID_BAND_SPREAD_RATIO_MAX) return null
  const sortedBands = bands.map((band) => [...band].sort((a, b) => a.p.x - b.p.x))
  const colXRange = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x))
  if (colXRange < 1e-6 && cols > 1) return null
  let maxColSpreadRatio = 0
  for (let c = 0; c < cols; c++) {
    const xs = sortedBands.map((band) => band[c].p.x)
    const spread = Math.max(...xs) - Math.min(...xs)
    maxColSpreadRatio = Math.max(maxColSpreadRatio, spread / colXRange)
  }
  const GRID_COL_SPREAD_RATIO_MAX = 0.3
  if (cols > 1 && maxColSpreadRatio > GRID_COL_SPREAD_RATIO_MAX) return null
  const cx = points.reduce((s, p) => s + p.x, 0) / n
  const cy = points.reduce((s, p) => s + p.y, 0) / n
  const rowSpacing = rows > 1 ? (bandCenterYs[rows - 1] - bandCenterYs[0]) / (rows - 1) : 0
  const avgColX = Array.from({ length: cols }, (_, c) => sortedBands.reduce((s, band) => s + band[c].p.x, 0) / rows)
  const colSpacing = cols > 1 ? (avgColX[cols - 1] - avgColX[0]) / (cols - 1) : 0
  const gridCx = (avgColX[0] + avgColX[cols - 1]) / 2
  const gridCy = (bandCenterYs[0] + bandCenterYs[rows - 1]) / 2
  const positions: Point[] = new Array(n)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const originalIndex = sortedBands[r][c].i
      positions[originalIndex] = {
        x: gridCx + (c - (cols - 1) / 2) * colSpacing,
        y: gridCy + (r - (rows - 1) / 2) * rowSpacing,
      }
    }
  }
  const shiftX = cx - positions.reduce((s, p) => s + p.x, 0) / n
  const shiftY = cy - positions.reduce((s, p) => s + p.y, 0) / n
  for (const p of positions) {
    p.x += shiftX
    p.y += shiftY
  }
  const confidence =
    1 -
    0.5 * (rows > 1 ? maxRowSpread / minRowGap / GRID_BAND_SPREAD_RATIO_MAX : 0) -
    0.5 * (cols > 1 ? maxColSpreadRatio / GRID_COL_SPREAD_RATIO_MAX : 0)
  return { shape: 'grid', positions, confidence: Math.max(0, confidence) }
}

export function classifyFixtureLayout(points: Point[]): FixtureLayoutResult | null {
  if (points.length < 3) return null
  const candidates = [tryLine(points), tryGrid(points), tryRondell(points)].filter((r): r is FixtureLayoutResult => r !== null)
  if (candidates.length === 0) return null
  return candidates.reduce((best, c) => (c.confidence > best.confidence ? c : best))
}

export function forceFixtureLayout(points: Point[], shape: FixtureShape): Point[] {
  if (shape === 'line') {
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length
    let sxx = 0,
      syy = 0,
      sxy = 0
    for (const p of points) {
      const dx = p.x - cx
      const dy = p.y - cy
      sxx += dx * dx
      syy += dy * dy
      sxy += dx * dy
    }
    const n = points.length
    sxx /= n
    syy /= n
    sxy /= n
    const trace = sxx + syy
    const det = sxx * syy - sxy * sxy
    const disc = Math.sqrt(Math.max(0, (trace * trace) / 4 - det))
    const lambdaMax = trace / 2 + disc
    let ax = sxy
    let ay = lambdaMax - sxx
    if (Math.hypot(ax, ay) < 1e-9) {
      ax = sxx >= syy ? 1 : 0
      ay = sxx >= syy ? 0 : 1
    }
    const alen = Math.hypot(ax, ay) || 1
    ax /= alen
    ay /= alen
    const ts = points.map((p) => (p.x - cx) * ax + (p.y - cy) * ay)
    const order = points.map((_, i) => i).sort((a, b) => ts[a] - ts[b])
    const tMin = Math.min(...ts)
    const tMax = Math.max(...ts)
    const positions: Point[] = new Array(n)
    order.forEach((originalIndex, rank) => {
      const t = n === 1 ? 0 : tMin + ((tMax - tMin) * rank) / (n - 1)
      positions[originalIndex] = { x: cx + ax * t, y: cy + ay * t }
    })
    return positions
  }
  if (shape === 'rondell') {
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length
    const avgR = points.reduce((s, p) => s + dist(p, { x: cx, y: cy }), 0) / points.length || 1
    const angles = points.map((p) => Math.atan2(p.y - cy, p.x - cx))
    const order = points.map((_, i) => i).sort((i, j) => angles[i] - angles[j])
    const n = points.length
    const evenGap = (2 * Math.PI) / n
    const sortedAngles = order.map((i) => angles[i])
    const rotatedOrder = rotateToNorth(order, sortedAngles)
    const positions: Point[] = new Array(n)
    rotatedOrder.forEach((originalIndex, rank) => {
      const ang = NORTH_ANGLE + rank * evenGap
      positions[originalIndex] = { x: cx + avgR * Math.cos(ang), y: cy + avgR * Math.sin(ang) }
    })
    return positions
  }
  const n = points.length
  let rows = 1
  for (let r = 1; r * r <= n; r++) if (n % r === 0) rows = r
  const cols = n / rows
  const byY = points.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y)
  const cx = points.reduce((s, p) => s + p.x, 0) / n
  const cy = points.reduce((s, p) => s + p.y, 0) / n
  const xRange = Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x))
  const yRange = Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y))
  const colSpacing = cols > 1 ? xRange / (cols - 1) : 0
  const rowSpacing = rows > 1 ? yRange / (rows - 1) : 0
  const positions: Point[] = new Array(n)
  for (let r = 0; r < rows; r++) {
    const band = byY.slice(r * cols, (r + 1) * cols).sort((a, b) => a.p.x - b.p.x)
    for (let c = 0; c < cols; c++) {
      positions[band[c].i] = { x: cx + (c - (cols - 1) / 2) * colSpacing, y: cy + (r - (rows - 1) / 2) * rowSpacing }
    }
  }
  return positions
}
