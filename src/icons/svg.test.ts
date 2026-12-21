import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareSvg } from './svg.ts'

test('a missing namespace and viewBox are added from the intrinsic size', () => {
  assert.equal(
    prepareSvg('<svg width="16" height="16"><rect/></svg>'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 16 16"><rect/></svg>',
  )
})

test('non square intrinsic sizes keep their aspect ratio', () => {
  const prepared = prepareSvg('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="46"><rect/></svg>')
  assert.match(prepared, /viewBox="0 0 48 46"/)
  assert.match(prepared, /width="512" height="491"/)
})

test('an existing viewBox is preserved and the rendered size is normalized', () => {
  const prepared = prepareSvg('<svg viewBox="0 0 24 24" width="16px" height="16px"><path/></svg>')
  assert.match(prepared, /viewBox="0 0 24 24"/)
  assert.match(prepared, /xmlns="http:\/\/www.w3.org\/2000\/svg"/)
  assert.match(prepared, /width="512" height="512"/)
  assert.doesNotMatch(prepared, /16px/)
})

test('an svg without any size still gets a scalable square viewBox', () => {
  const prepared = prepareSvg('<svg><circle/></svg>')
  assert.match(prepared, /viewBox="0 0 256 256"/)
  assert.match(prepared, /width="512" height="512"/)
})

test('markup without a root svg is left alone', () => {
  const html = '<html><body></body></html>'
  assert.equal(prepareSvg(html), html)
})
