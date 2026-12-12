export interface LyricWord {
  time: number
  text: string
}

export interface LyricLine {
  time: number
  end: number
  text: string
  translation: string
  words: LyricWord[]
}

interface RawEntry {
  time: number
  text: string
  words: LyricWord[]
  order: number
}

const CREDIT_LINE =
  /^(歌曲名|歌手名)\s|^(作词|作曲|编曲|制作人|出品|监制|录音|混音|op|sp)\s*[:：]/i

const LEADING_TIME = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g
const META_TAG = /^\[(ti|ar|al|by|offset|length|re|ve):(.*)\]$/i

function toSeconds(min: number, sec: number, frac?: string): number {
  let ms = 0
  if (frac) {
    if (frac.length === 1) ms = Number(frac) * 100
    else if (frac.length === 2) ms = Number(frac) * 10
    else ms = Number(frac)
  }
  return Number(min) * 60 + Number(sec) + ms / 1000
}

function stripWordTags(text: string): { text: string; words: LyricWord[] } {
  WORD_TAG.lastIndex = 0
  const tags: { time: number; start: number; end: number }[] = []
  let match: RegExpExecArray | null
  while ((match = WORD_TAG.exec(text))) {
    tags.push({
      time: toSeconds(Number(match[1]), Number(match[2]), match[3]),
      start: match.index,
      end: WORD_TAG.lastIndex
    })
  }
  if (tags.length === 0) return { text, words: [] }
  const words: LyricWord[] = []
  for (let i = 0; i < tags.length; i++) {
    const from = tags[i].end
    const to = i + 1 < tags.length ? tags[i + 1].start : text.length
    words.push({ time: tags[i].time, text: text.slice(from, to) })
  }
  const prefix = text.slice(0, tags[0].start)
  return { text: prefix + words.map((w) => w.text).join(''), words }
}

export function parseLrc(raw: string): LyricLine[] {
  if (!raw) return []
  let offsetMs = 0
  const entries: RawEntry[] = []
  let order = 0
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    const meta = META_TAG.exec(line)
    if (meta) {
      if (meta[1].toLowerCase() === 'offset') {
        const value = Number(meta[2].trim())
        if (Number.isFinite(value)) offsetMs = value
      }
      continue
    }
    let rest = line
    const stamps: number[] = []
    for (;;) {
      const m = LEADING_TIME.exec(rest)
      if (!m) break
      stamps.push(toSeconds(Number(m[1]), Number(m[2]), m[3]))
      rest = rest.slice(m[0].length)
    }
    if (stamps.length === 0) continue
    const { text, words } = stripWordTags(rest)
    const clean = text.replace(/\s+$/g, '')
    if (!clean) continue
    // Migu/QQ sometimes include credits as timestamped lines at the top.
    if (stamps[0] + offsetMs / 1000 < 2.5 && CREDIT_LINE.test(clean)) continue
    for (const stamp of stamps) {
      entries.push({ time: stamp + offsetMs / 1000, text: clean, words, order: order++ })
    }
  }

  if (entries.length === 0) {
    const plain = raw.trim()
    if (!plain) return []
    return [{ time: 0, end: Number.POSITIVE_INFINITY, text: plain, translation: '', words: [] }]
  }

  entries.sort((a, b) => (a.time === b.time ? a.order - b.order : a.time - b.time))

  const merged: LyricLine[] = []
  for (const entry of entries) {
    const prev = merged[merged.length - 1]
    if (prev && Math.abs(entry.time - prev.time) < 0.02 && !prev.translation) {
      prev.translation = entry.text
      continue
    }
    merged.push({
      time: Math.max(0, entry.time),
      end: Number.POSITIVE_INFINITY,
      text: entry.text,
      translation: '',
      words: entry.words
    })
  }

  for (let i = 0; i < merged.length; i++) {
    if (i + 1 < merged.length) merged[i].end = merged[i + 1].time
  }
  return merged
}

export function activeLyricIndex(lines: LyricLine[], time: number): number {
  if (lines.length === 0) return -1
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= time + 0.02) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

export function lyricProgress(line: LyricLine, time: number): number {
  const end = Number.isFinite(line.end) ? line.end : line.time + Math.max(3, line.text.length * 0.28)
  if (end <= line.time) return 1
  return Math.max(0, Math.min(1, (time - line.time) / (end - line.time)))
}
