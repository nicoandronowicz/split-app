// Builds the app icons from one SVG: a forest field with a circle split into two halves.
import sharp from 'sharp'
import { writeFileSync } from 'node:fs'

const mark = (s, r) => {
  const c = s / 2, g = s * 0.035
  return `<path d="M${c - g} ${c - r} A${r} ${r} 0 0 0 ${c - g} ${c + r} Z" fill="#F3F1EA"/>
          <path d="M${c + g} ${c - r} A${r} ${r} 0 0 1 ${c + g} ${c + r} Z" fill="#FFB38A"/>`
}
const svg = (s, { round = true, scale = 0.27 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
  <defs><radialGradient id="g" cx="1" cy="0" r="1"><stop offset="0" stop-color="#FFB38A" stop-opacity=".28"/><stop offset=".6" stop-color="#FFB38A" stop-opacity="0"/></radialGradient></defs>
  <rect width="${s}" height="${s}" rx="${round ? s * 0.22 : 0}" fill="#143D30"/>
  <rect width="${s}" height="${s}" rx="${round ? s * 0.22 : 0}" fill="url(#g)"/>
  ${mark(s, s * scale)}
</svg>`

writeFileSync('public/favicon.svg', svg(64))
const out = [
  ['public/icon-192.png', svg(192, { round: false }), 192],
  ['public/icon-512.png', svg(512, { round: false }), 512],
  ['public/icon-maskable-512.png', svg(512, { round: false, scale: 0.2 }), 512],
  ['public/apple-touch-icon.png', svg(180, { round: false }), 180],
]
for (const [file, s, size] of out) await sharp(Buffer.from(s)).resize(size, size).png().toFile(file)
console.log('icons written')
