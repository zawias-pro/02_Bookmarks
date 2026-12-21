import assert from 'node:assert/strict'
import test from 'node:test'
import { iconQuality, pickBestIcon } from './select.ts'

const icon = (dataUrl: string, vector: boolean, sourceWidth: number, sourceHeight = sourceWidth) =>
  ({ dataUrl, vector, sourceWidth, sourceHeight })

test('a vector beats every raster regardless of resolution', () => {
  const svg = icon('svg', true, 512)
  const png = icon('png', false, 1024)
  assert.equal(pickBestIcon([png, svg]), svg)
})

test('the largest raster wins and ties keep the first candidate', () => {
  const small = icon('small', false, 16)
  const large = icon('large', false, 180)
  const tie = icon('tie', false, 180)
  assert.equal(pickBestIcon([small, large, tie]), large)
  assert.equal(iconQuality(large), 180)
})

test('failed candidates are skipped', () => {
  assert.equal(pickBestIcon([undefined, icon('ok', false, 48), undefined])?.dataUrl, 'ok')
  assert.equal(pickBestIcon([undefined]), undefined)
})
