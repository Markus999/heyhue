export interface MusicBackgroundBandSwatch {
  r: number
  g: number
  b: number
  modified: number
}

export interface MusicBackgroundRipplePoint {
  value: number
  r: number
  g: number
  b: number
}

export interface MusicBackgroundFrame {
  data: number[]
  nyquist: number
}

export interface MusicBackgroundUpdate {
  bands?: MusicBackgroundBandSwatch[]
  ripple?: MusicBackgroundRipplePoint[]
  frame?: MusicBackgroundFrame
}
