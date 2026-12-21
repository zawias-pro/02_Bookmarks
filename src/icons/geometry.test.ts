import assert from 'node:assert/strict'
import test from 'node:test'
import { contentBounds, fitBounds } from './geometry.ts'

const pixels = (width: number, height: number, opaque: (x: number, y: number) => boolean) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (opaque(x, y)) data[(y * width + x) * 4 + 3] = 255
    }
  }
  return data
}

test('transparent margins are trimmed from every side', () => {
  const data = pixels(8, 8, (x, y) => x >= 2 && x <= 5 && y >= 1 && y <= 6)
  assert.deepEqual(contentBounds(data, 8, 8), { x: 2, y: 1, width: 4, height: 6 })
})

test('a fully transparent image is refused instead of stored as a blank icon', () => {
  assert.throws(() => contentBounds(new Uint8ClampedArray(8 * 8 * 4), 8, 8), /visible content/)
})

test('the content is centered in the 192px canvas without changing its aspect', () => {
  const square = fitBounds({ x: 0, y: 0, width: 10, height: 10 }, 192, 144)
  assert.deepEqual(square, { x: 24, y: 24, width: 144, height: 144 })
  const wide = fitBounds({ x: 0, y: 0, width: 20, height: 10 }, 192, 144)
  assert.deepEqual(wide, { x: 24, y: 60, width: 144, height: 72 })
})
