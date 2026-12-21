type NormalizedIcon = {
  dataUrl: string
  vector: boolean
  sourceWidth: number
  sourceHeight: number
}

// Vector wins over any raster; otherwise the smallest source edge decides how sharp the result is.
const iconQuality = (icon: NormalizedIcon) => icon.vector
  ? Number.MAX_SAFE_INTEGER
  : Math.min(icon.sourceWidth, icon.sourceHeight)

const pickBestIcon = (icons: (NormalizedIcon | undefined)[]) => {
  let best: NormalizedIcon | undefined
  let bestQuality = -1
  for (const icon of icons) {
    if (!icon) continue
    const quality = iconQuality(icon)
    if (quality > bestQuality) {
      best = icon
      bestQuality = quality
    }
  }
  return best
}

export { iconQuality, pickBestIcon }
export type { NormalizedIcon }
