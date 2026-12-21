import { contentBounds, fitBounds } from './geometry.ts'
import type { NormalizedIcon } from './select.ts'
import { prepareSvg } from './svg.ts'

const canvasSize = 192
const contentSize = 144
const maxSourceSize = 512
const minRasterSize = 16

const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image()
  image.addEventListener('load', () => resolve(image))
  image.addEventListener('error', () => reject(new Error('The icon could not be decoded as an image.')))
  image.src = url
})

const isSvgBlob = async (blob: Blob) => {
  if (/svg/i.test(blob.type)) return true
  if (blob.type && !/xml|octet-stream/i.test(blob.type)) return false
  const head = await blob.slice(0, 512).text().catch(() => '')
  return /<svg\b/i.test(head)
}

// Every source format ends up as one 192px png with the same safe margin, so a raster, an ico
// and an svg with a missing viewBox all occupy the same box in the grid.
const normalizeIcon = async (blob: Blob): Promise<NormalizedIcon> => {
  const vector = await isSvgBlob(blob)
  if (blob.type && !blob.type.startsWith('image/') && !vector) throw new Error('The URL did not return an image.')
  const source = vector
    ? new Blob([prepareSvg(await blob.text())], { type: 'image/svg+xml' })
    : blob
  const objectUrl = URL.createObjectURL(source)
  try {
    const image = await loadImage(objectUrl)
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (width === 0 || height === 0) throw new Error('The icon has no size.')
    if (!vector && Math.min(width, height) < minRasterSize) throw new Error('The icon is too small.')
    const scale = Math.min(1, maxSourceSize / Math.max(width, height))
    const measureWidth = Math.max(1, Math.round(width * scale))
    const measureHeight = Math.max(1, Math.round(height * scale))
    const measure = document.createElement('canvas')
    measure.width = measureWidth
    measure.height = measureHeight
    const measureContext = measure.getContext('2d')
    if (!measureContext) throw new Error('The browser could not draw the icon.')
    measureContext.drawImage(image, 0, 0, measureWidth, measureHeight)
    const bounds = contentBounds(
      measureContext.getImageData(0, 0, measureWidth, measureHeight).data,
      measureWidth,
      measureHeight,
    )
    const canvas = document.createElement('canvas')
    canvas.width = canvasSize
    canvas.height = canvasSize
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The browser could not draw the icon.')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    const fitted = fitBounds(bounds, canvasSize, contentSize)
    context.drawImage(
      measure,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      fitted.x,
      fitted.y,
      fitted.width,
      fitted.height,
    )
    return {
      dataUrl: canvas.toDataURL('image/png'),
      vector,
      sourceWidth: width,
      sourceHeight: height,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

const dataUrlToBlob = async (dataUrl: string) => {
  const response = await fetch(dataUrl)
  if (!response.ok) throw new Error('Could not read the icon data.')
  return await response.blob()
}

const dataUrlToFile = async (dataUrl: string) => {
  const blob = await dataUrlToBlob(dataUrl)
  const extension = blob.type.split('/')[1]?.replace('svg+xml', 'svg') || 'png'
  return new File([blob], `favicon.${extension}`, { type: blob.type })
}

export { dataUrlToBlob, dataUrlToFile, normalizeIcon }
