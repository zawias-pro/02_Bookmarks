type IconBounds = { x: number; y: number; width: number; height: number }

const contentBounds = (pixels: Uint8ClampedArray, width: number, height: number, threshold = 8): IconBounds => {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] <= threshold) continue
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX) throw new Error('The icon has no visible content.')
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

const fitBounds = (bounds: IconBounds, canvasSize: number, contentSize: number) => {
  const scale = Math.min(contentSize / bounds.width, contentSize / bounds.height)
  const width = bounds.width * scale
  const height = bounds.height * scale
  return { x: (canvasSize - width) / 2, y: (canvasSize - height) / 2, width, height }
}

export { contentBounds, fitBounds }
export type { IconBounds }
