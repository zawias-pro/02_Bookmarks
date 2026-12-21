import assert from 'node:assert/strict'
import test from 'node:test'
import { iconCandidates, parseManifestIcons, pickDeclaredIcon, pickManifestUrl } from './declared.ts'

test('candidate icons use the origin of the link', () => {
  assert.deepEqual(iconCandidates('https://vpn.example.com:8443/app/page?x=1'), [
    'https://vpn.example.com:8443/favicon.svg',
    'https://vpn.example.com:8443/favicon.png',
    'https://vpn.example.com:8443/favicon-32x32.png',
    'https://vpn.example.com:8443/favicon-16x16.png',
    'https://vpn.example.com:8443/apple-touch-icon.png',
    'https://vpn.example.com:8443/favicon.ico',
    'https://vpn.example.com:8443/apple-touch-icon-precomposed.png',
    'https://vpn.example.com:8443/Content/favicon.ico',
    'https://vpn.example.com:8443/icon.svg',
    'https://vpn.example.com:8443/icon.png',
  ])
})

test('a declared icon is resolved against the page URL', () => {
  const html = '<html><head><link rel="icon" href="/static/icon.png"></head></html>'
  assert.deepEqual(pickDeclaredIcon(html, 'https://vpn.example.com/app/page'), ['https://vpn.example.com/static/icon.png'])
})

test('the largest declared icon wins', () => {
  const html = [
    '<link rel="icon" sizes="16x16" href="/small.png">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/large.png">',
    '<link rel="shortcut icon" href="/plain.ico">',
  ].join('')
  assert.deepEqual(pickDeclaredIcon(html, 'https://example.com/'), [
    'https://example.com/large.png',
    'https://example.com/small.png',
    'https://example.com/plain.ico',
  ])
})

test('an inline data icon is kept as is', () => {
  const html = '<link rel="icon" href="data:image/svg+xml,%3Csvg%3E%3C/svg%3E">'
  assert.deepEqual(pickDeclaredIcon(html, 'https://example.com/'), ['data:image/svg+xml,%3Csvg%3E%3C/svg%3E'])
})

test('non-icon and malformed links are ignored', () => {
  const html = [
    '<link rel="stylesheet" href="/app.css">',
    '<link rel="mask-icon" href="/mask.svg">',
    '<link rel="icon" media="(prefers-color-scheme: dark)" href="/dark.png">',
    '<link rel="icon" href="http://[broken">',
    '<link rel="icon" href="/ok.png">',
  ].join('')
  assert.deepEqual(pickDeclaredIcon(html, 'https://example.com/'), ['https://example.com/ok.png'])
})

test('declared links resolve against the page base element', () => {
  const html = '<base href="https://cdn.example.com/assets/"><link rel="icon" href="icon.png">'
  assert.deepEqual(pickDeclaredIcon(html, 'https://example.com/app/'), ['https://cdn.example.com/assets/icon.png'])
})

test('html entities in an icon href are decoded', () => {
  const html = '<link rel="icon" href="/icon.png?a=1&amp;b=2">'
  assert.deepEqual(pickDeclaredIcon(html, 'https://example.com/'), ['https://example.com/icon.png?a=1&b=2'])
})

test('a manifest is found and its icons are ranked by size', () => {
  const html = '<link rel="manifest" href="/site.webmanifest">'
  assert.equal(pickManifestUrl(html, 'https://example.com/app/'), 'https://example.com/site.webmanifest')
  const manifest = JSON.stringify({
    icons: [
      { src: '/icon-48.png', sizes: '48x48', type: 'image/png' },
      { src: '/icon.svg', type: 'image/svg+xml' },
      { src: '/mask.png', sizes: '64x64', type: 'image/png', purpose: 'maskable' },
      { src: '/mono.png', sizes: '512x512', purpose: 'monochrome' },
    ],
  })
  assert.deepEqual(parseManifestIcons(manifest, 'https://example.com/manifest.webmanifest'), [
    'https://example.com/icon.svg',
    'https://example.com/icon-48.png',
    'https://example.com/mask.png',
  ])
})

test('a broken manifest yields no icons', () => {
  assert.deepEqual(parseManifestIcons('{"icons":', 'https://example.com/manifest.json'), [])
  assert.deepEqual(parseManifestIcons('[]', 'https://example.com/manifest.json'), [])
})
