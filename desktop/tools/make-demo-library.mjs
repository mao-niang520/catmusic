// Generates a small local demo library (WAV + cover + LRC) so the desktop UI can
// be exercised without touching the user's real music. Pure Node, no deps.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const root = path.resolve(process.argv[2] ?? 'demo-music')

const ALBUMS = [
  {
    dir: 'SZA - SOS (2022)',
    album: 'SOS',
    artist: 'SZA',
    year: 2022,
    genre: 'R&B',
    palette: ['#071a2c', '#0d3a52', '#2b6e7f', '#89c7c2'],
    glow: [70, 150, 170],
    tracks: [
      { title: 'Gone Girl', seconds: 244, no: 1, lrc: 'gone-girl' },
      { title: 'Kill Bill', seconds: 153, no: 2, lrc: 'kill-bill' },
      { title: 'Snooze', seconds: 201, no: 3, lrc: 'snooze' },
      { title: 'Nobody Gets Me', seconds: 181, no: 4 }
    ]
  },
  {
    dir: 'Taylor Swift - Midnights (2022)',
    album: 'Midnights',
    artist: 'Taylor Swift',
    year: 2022,
    genre: 'Pop',
    palette: ['#0d1026', '#242a55', '#4b4f8a', '#b9c7ff'],
    glow: [120, 140, 255],
    tracks: [
      { title: 'Lavender Haze', seconds: 202, no: 1 },
      { title: 'Anti-Hero', seconds: 200, no: 2 },
      { title: 'Snow on the Beach', seconds: 256, no: 3 },
      { title: 'Midnight Rain', seconds: 174, no: 4 }
    ]
  },
  {
    dir: 'The Weeknd - After Hours (2020)',
    album: 'After Hours',
    artist: 'The Weeknd',
    year: 2020,
    genre: 'R&B',
    palette: ['#1c0910', '#4a1220', '#a32a2c', '#ff9db2'],
    glow: [255, 90, 90],
    tracks: [
      { title: 'Blinding Lights', seconds: 200, no: 1 },
      { title: 'Save Your Tears', seconds: 215, no: 2 },
      { title: 'After Hours', seconds: 300, no: 3 }
    ]
  },
  {
    dir: 'Late Night Drive',
    album: 'Late Night Drive',
    artist: 'Various Artists',
    year: 2024,
    genre: 'Electronic',
    palette: ['#06120f', '#123b33', '#2f7f68', '#9fe8cf'],
    glow: [90, 220, 180],
    tracks: [
      { title: 'Get Lucky', artist: 'Daft Punk', seconds: 248, no: 1 },
      { title: 'Pink + White', artist: 'Frank Ocean', seconds: 184, no: 2 },
      { title: 'The Less I Know the Better', artist: 'Tame Impala', seconds: 216, no: 3 }
    ]
  }
]

const LYRICS = {
  'gone-girl': [
    ['Split mind, no need to decide when', '思绪分裂 无需决定何时'],
    ["Straight forward, eyes on the climbin'", '径直朝前 全神贯注只知向上攀登'],
    ['Out of sight no matter the climate', '无论气候如何 我都脱离视线之外'],
    ["Birthin' bitches in my third trimester", '在我怀孕晚期 还忙着为别的女人庆生'],
    ["Shift eyes, they tell me you lyin'", '飘忽不定的眼神 告诉我你在说谎'],
    ["Don't care, just lay here beside me", '对此我漠不关心 就请躺倒在我身边'],
    ["Hate time chasin', no rewind", '厌恶追逐光阴 过往时光不能倒流'],
    ['Hate time, chasin\' a rewind', '憎恨时间 追逐着倒带'],
    ['Gone girl, gone girl', '消失的女孩 消失的女孩'],
    ['I\'m a gone girl, gone girl', '我是个消失的女孩 消失的女孩'],
    ['Tell me, is it worth it?', '告诉我 这一切值得吗'],
    ['Tell me, is it worth it?', '告诉我 这一切值得吗'],
    ['Gone girl, gone girl', '消失的女孩 消失的女孩'],
    ['I\'m a gone girl, gone girl', '我是个消失的女孩 消失的女孩']
  ],
  'kill-bill': [
    ['I\'m still a slave to the way that you move', '我仍是你一举一动的奴隶'],
    ['I\'m still a slave to the way that you move', '我仍是你一举一动的奴隶'],
    ['I might kill my ex, not the best idea', '我也许会杀了前任 这不是个好主意'],
    ['His new girlfriend\'s next, how\'d we get here?', '下一个是他的新女友 我们怎么走到这一步'],
    ['I\'m still a slave to the way that you move', '我仍是你一举一动的奴隶'],
    ['I might kill my ex, I still love him though', '我也许会杀了前任 可我仍然爱他'],
    ['Rather be in jail than alone', '宁愿身陷囹圄 也不愿孤身一人']
  ],
  'snooze': [
    ['I can\'t lose when I\'m with you', '和你在一起 我绝不会输'],
    ['How can I snooze and miss the moment?', '我怎能打盹 错过这一刻'],
    ['You just don\'t know how much I need you', '你只是不知道我有多需要你'],
    ['I can\'t lose when I\'m with you', '和你在一起 我绝不会输']
  ]
}

// ---------------------------------------------------------------- WAV writer
function riffChunk(id, data) {
  const pad = data.length % 2 === 1 ? Buffer.alloc(1) : Buffer.alloc(0)
  const head = Buffer.alloc(8)
  head.write(id, 0, 'ascii')
  head.writeUInt32LE(data.length, 4)
  return Buffer.concat([head, data, pad])
}

function infoChunk(tags) {
  const parts = []
  for (const [id, value] of Object.entries(tags)) {
    if (!value) continue
    const body = Buffer.from(String(value), 'utf8')
    const data = Buffer.concat([body, Buffer.alloc(1)])
    parts.push(riffChunk(id, data))
  }
  return riffChunk('LIST', Buffer.concat([Buffer.from('INFO', 'ascii'), ...parts]))
}

function makeWav({ seconds, sampleRate = 22050, seed, tags }) {
  const frames = Math.floor(seconds * sampleRate)
  const pcm = Buffer.alloc(frames * 2)
  let rnd = seed >>> 0
  const rand = () => {
    rnd = (rnd * 1664525 + 1013904223) >>> 0
    return rnd / 0xffffffff
  }
  const root = 110 * Math.pow(2, (seed % 7) / 12)
  const chords = [
    [0, 7, 12, 15],
    [-3, 4, 9, 12],
    [-5, 2, 7, 11],
    [-1, 6, 11, 14]
  ]
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate
    const bar = Math.floor(t / 4) % chords.length
    const step = Math.floor((t % 4) / 2)
    const chord = chords[bar]
    const note = root * Math.pow(2, chord[step] / 12)
    const env = Math.min(1, (t % 2) / 0.08) * Math.exp(-((t % 2) - 0.08) * 1.1)
    const pad = Math.sin(2 * Math.PI * root * 0.5 * t) * 0.12
    const lead =
      Math.sin(2 * Math.PI * note * t) * 0.32 +
      Math.sin(2 * Math.PI * note * 2 * t) * 0.14 +
      Math.sin(2 * Math.PI * note * 3 * t) * 0.05
    const shimmer = Math.sin(2 * Math.PI * (note * 4.01) * t) * 0.02 * (0.5 + 0.5 * Math.sin(t * 0.7))
    const noise = (rand() * 2 - 1) * 0.006
    const fade = Math.min(1, t / 1.5) * Math.min(1, (seconds - t) / 3)
    const v = (pad + lead * (0.35 + 0.65 * env) + shimmer + noise) * fade * 0.72
    pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), i * 2)
  }
  const fmt = Buffer.alloc(16)
  fmt.writeUInt16LE(1, 0)
  fmt.writeUInt16LE(1, 2)
  fmt.writeUInt32LE(sampleRate, 4)
  fmt.writeUInt32LE(sampleRate * 2, 8)
  fmt.writeUInt16LE(2, 12)
  fmt.writeUInt16LE(16, 14)
  const chunks = [Buffer.from('WAVE', 'ascii'), riffChunk('fmt ', fmt), infoChunk(tags), riffChunk('data', pcm)]
  const body = Buffer.concat(chunks)
  const head = Buffer.alloc(8)
  head.write('RIFF', 0, 'ascii')
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

// ---------------------------------------------------------------- PNG writer
const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  typeBuf.copy(head, 4)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([head, data, crc])
}

function hex(h) {
  const n = parseInt(h.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

function makeCover(size, palette, glow, seed) {
  const stops = palette.map(hex)
  const raw = Buffer.alloc(size * (size * 4 + 1))
  let rnd = seed >>> 0
  const rand = () => {
    rnd = (rnd * 1664525 + 1013904223) >>> 0
    return rnd / 0xffffffff
  }
  const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
  const smoothstep = (edge0, edge1, x) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)
  }
  const cx = 0.5 + Math.sin(seed * 0.31) * 0.09
  const cy = 0.44 + Math.cos(seed * 0.23) * 0.07
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1)
      const v = y / (size - 1)
      const d = Math.min(1.35, Math.hypot((u - cx) * 1.05, (v - cy) * 1.12))
      let color
      const t = Math.min(1, Math.max(0, d * 0.9 + (u * 0.28 + v * 0.22)))
      if (t < 0.45) color = blend(stops[0], stops[1], t / 0.45)
      else if (t < 0.75) color = blend(stops[1], stops[2], (t - 0.45) / 0.3)
      else color = blend(stops[2], stops[3], (t - 0.75) / 0.25)
      const glowAmt = Math.max(0, 1 - d / 0.62) ** 2.2
      color = color.map((c, i) => c + glow[i] * glowAmt * 0.2)
      if (d < 0.95) {
        const rings = Math.sin(d * 54 + seed * 1.7) * 0.5 + 0.5
        color = color.map((c) => c + (rings - 0.55) * 5.5)
      }
      const horizon = Math.exp(-(((v - (cy + 0.14)) ** 2) / 0.0007)) * 24
      const streak =
        Math.exp(-(((u - (cx - 0.16)) ** 2) / 0.0022)) *
        Math.exp(-(((v - (cy - 0.08)) ** 2) / 0.03)) *
        16
      const vignette = smoothstep(0.55, 1.2, d) * 0.68
      const grain = (rand() * 2 - 1) * 3.4
      const idx = row + 1 + x * 4
      raw[idx] = Math.max(0, Math.min(255, color[0] * (1 - vignette) + horizon + streak + grain))
      raw[idx + 1] = Math.max(0, Math.min(255, color[1] * (1 - vignette) + horizon + streak + grain))
      raw[idx + 2] = Math.max(0, Math.min(255, color[2] * (1 - vignette) + horizon + streak + grain))
      raw[idx + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

// ---------------------------------------------------------------- LRC writer
function stamp(seconds) {
  const m = Math.floor(seconds / 60)
  const s = (seconds % 60).toFixed(2).padStart(5, '0')
  return `[${String(m).padStart(2, '0')}:${s}]`
}

function makeLrc(entries, duration) {
  const lines = []
  const span = Math.max(2.4, (duration - 4) / entries.length)
  let t = 0.6
  for (const [en, zh] of entries) {
    lines.push(`${stamp(t)}${en}`)
    lines.push(`${stamp(t)}${zh}`)
    t += span
  }
  return lines.join('\n') + '\n'
}

// ---------------------------------------------------------------- emit
fs.rmSync(root, { recursive: true, force: true })
fs.mkdirSync(root, { recursive: true })

let total = 0
for (const [ai, album] of ALBUMS.entries()) {
  const dir = path.join(root, album.dir)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'cover.png'), makeCover(720, album.palette, album.glow, 1000 + ai * 77))
  for (const [ti, track] of album.tracks.entries()) {
    const artist = track.artist ?? album.artist
    const wav = makeWav({
      seconds: track.seconds,
      seed: 31 + ai * 13 + ti * 7,
      tags: {
        INAM: track.title,
        IART: artist,
        IPRD: album.album,
        ITRK: track.no,
        ICRD: album.year,
        IGNR: album.genre,
        ISFT: 'CatMusic demo generator'
      }
    })
    const name = `${String(track.no).padStart(2, '0')} ${artist} - ${track.title}.wav`
    fs.writeFileSync(path.join(dir, name), wav)
    total += wav.length
    if (track.lrc && LYRICS[track.lrc]) {
      const lrcName = name.replace(/\.wav$/, '.lrc')
      fs.writeFileSync(path.join(dir, lrcName), makeLrc(LYRICS[track.lrc], track.seconds), 'utf8')
    }
  }
}

console.log(`[demo] ${ALBUMS.reduce((n, a) => n + a.tracks.length, 0)} tracks, ${(total / 1e6).toFixed(1)} MB -> ${root}`)
