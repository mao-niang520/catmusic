import fsp from 'node:fs/promises'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { parseFile as parseAudioFile } from 'music-metadata'
import type { ScanProgress, ScanResult, Track } from '../shared/types'
import type { Store } from './store'

const AUDIO_EXT = new Set([
  '.mp3', '.flac', '.m4a', '.m4b', '.aac', '.ogg', '.oga', '.opus', '.wav', '.wave',
  '.aiff', '.aif', '.ape', '.wv', '.wma', '.dsf', '.dff', '.mpc', '.mka'
])

const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'artwork', 'albumart']
const COVER_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp'])

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'image/gif': '.gif'
}

const AUDIO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.wave': 'audio/wav',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.ape': 'audio/x-ape',
  '.wv': 'audio/x-wavpack',
  '.wma': 'audio/x-ms-wma',
  '.dsf': 'audio/dsf',
  '.dff': 'audio/dff'
}

export function audioMime(file: string): string {
  return AUDIO_MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

export function trackId(filePath: string): string {
  return crypto.createHash('sha1').update(filePath.toLowerCase()).digest('hex').slice(0, 16)
}

function shortHash(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 12)
}

async function walk(dir: string, out: string[], depth = 0, seen = new Set<string>()): Promise<void> {
  if (depth > 12) return
  let real: string
  try {
    real = await fsp.realpath(dir)
  } catch {
    return
  }
  if (seen.has(real)) return
  seen.add(real)
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(full, out, depth + 1, seen)
    } else if (entry.isFile() && AUDIO_EXT.has(path.extname(entry.name).toLowerCase())) {
      out.push(full)
    }
  }
}

function cleanTitle(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/^\s*\d{1,3}[\s._-]+/, '')
    .replace(/_/g, ' ')
    .trim()
}

async function decodeText(buf: Buffer): Promise<string> {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8')
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le')
  }
  const utf8 = buf.toString('utf8')
  const bad = (utf8.match(/\uFFFD/g) ?? []).length
  if (bad > 2 && utf8.length > 0) {
    const candidates = ['gb18030', 'big5', 'shift_jis']
    for (const encoding of candidates) {
      try {
        const decoded = new TextDecoder(encoding).decode(buf)
        if (decoded.length > 0 && !decoded.includes('\uFFFD')) return decoded
      } catch {
        /* encoding not available */
      }
    }
  }
  return utf8
}

interface ParseContext {
  store: Store
  folderCovers: Map<string, string | null>
}

function findFolderCover(dir: string): string | null {
  let entries: string[] = []
  try {
    entries = fs.readdirSync(dir)
  } catch {
    return null
  }
  const lower = new Map(entries.map((e) => [e.toLowerCase(), e]))
  for (const base of COVER_NAMES) {
    for (const ext of COVER_EXT) {
      const hit = lower.get(base + ext)
      if (hit) return path.join(dir, hit)
    }
  }
  return null
}

function findSidecarCover(filePath: string): string | null {
  const dir = path.dirname(filePath)
  const base = path.basename(filePath, path.extname(filePath))
  for (const ext of COVER_EXT) {
    const candidate = path.join(dir, base + ext)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

async function cacheSidecarCover(
  filePath: string,
  id: string,
  ctx: ParseContext
): Promise<string | null> {
  const source = findSidecarCover(filePath)
  if (!source) return null
  const ext = path.extname(source).toLowerCase()
  const name = `${id}${ext}`
  const dest = path.join(ctx.store.coversDir, name)
  try {
    if (!fs.existsSync(dest)) await fsp.copyFile(source, dest)
    return name
  } catch {
    return null
  }
}

async function cacheFolderCover(dir: string, ctx: ParseContext): Promise<string | null> {  if (ctx.folderCovers.has(dir)) return ctx.folderCovers.get(dir) ?? null
  const source = findFolderCover(dir)
  if (!source) {
    ctx.folderCovers.set(dir, null)
    return null
  }
  const ext = path.extname(source).toLowerCase()
  const name = `folder_${shortHash(source.toLowerCase())}${ext}`
  const dest = path.join(ctx.store.coversDir, name)
  try {
    if (!fs.existsSync(dest)) await fsp.copyFile(source, dest)
    ctx.folderCovers.set(dir, name)
    return name
  } catch {
    ctx.folderCovers.set(dir, null)
    return null
  }
}

async function cacheEmbeddedCover(
  id: string,
  picture: { format?: string; data: Uint8Array } | undefined,
  ctx: ParseContext
): Promise<string | null> {
  if (!picture?.data?.length) return null
  const mime = (picture.format ?? 'image/jpeg').toLowerCase()
  const ext = MIME_EXT[mime] ?? '.jpg'
  const name = `${id}${ext}`
  const dest = path.join(ctx.store.coversDir, name)
  try {
    if (!fs.existsSync(dest)) await fsp.writeFile(dest, Buffer.from(picture.data))
    return name
  } catch {
    return null
  }
  void ctx
}

function normalizeLyrics(raw: unknown): string {
  if (!raw) return ''
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) {
    const parts: string[] = []
    for (const item of raw) {
      if (typeof item === 'string') parts.push(item)
      else if (item && typeof item === 'object') {
        const obj = item as { text?: unknown; syncText?: unknown }
        if (typeof obj.syncText === 'string' && obj.syncText.trim()) parts.push(obj.syncText)
        else if (typeof obj.text === 'string' && obj.text.trim()) parts.push(obj.text)
      }
    }
    return parts.join('\n')
  }
  if (typeof raw === 'object') {
    const obj = raw as { text?: unknown; syncText?: unknown }
    if (typeof obj.syncText === 'string') return obj.syncText
    if (typeof obj.text === 'string') return obj.text
  }
  return ''
}

async function parseTrack(
  filePath: string,
  size: number,
  mtime: number,
  id: string,
  ctx: ParseContext
): Promise<Track> {
  const dir = path.dirname(filePath)
  const base = path.basename(filePath)
  const fallbackTitle = cleanTitle(base)
  const track: Track = {
    id,
    path: filePath,
    title: fallbackTitle,
    artist: '未知艺术家',
    album: path.basename(dir) || '未知专辑',
    albumArtist: '',
    duration: 0,
    trackNo: null,
    discNo: null,
    year: null,
    genre: [],
    cover: null,
    hasLyrics: false,
    codec: null,
    bitrate: null,
    sampleRate: null,
    size,
    mtime,
    addedAt: Date.now()
  }

  try {
    const meta = await parseAudioFile(filePath, { duration: true, skipCovers: false })
    const c = meta.common
    if (c.title?.trim()) track.title = c.title.trim()
    if (c.artist?.trim()) track.artist = c.artist.trim()
    if (c.album?.trim()) track.album = c.album.trim()
    if (c.albumArtist?.trim()) track.albumArtist = c.albumArtist.trim()
    track.trackNo = c.trackNumber ?? null
    track.discNo = c.discNumber ?? null
    track.year = c.year ?? null
    track.genre = c.genres ?? []
    track.duration = Math.max(0, meta.format.duration ?? 0)
    track.codec = meta.format.codec ?? null
    track.bitrate = meta.format.bitrate ? Math.round(meta.format.bitrate) : null
    track.sampleRate = meta.format.sampleRate ?? null

    const pic = c.picture?.[0]
    track.cover = await cacheEmbeddedCover(id, pic as { format?: string; data: Uint8Array } | undefined, ctx)
    if (!track.cover) track.cover = await cacheSidecarCover(filePath, id, ctx)
    if (!track.cover) track.cover = await cacheFolderCover(dir, ctx)

    let lrc = normalizeLyrics((c as { lyrics?: unknown }).lyrics)
    let lyricsSource: 'embedded' | 'sidecar' = 'embedded'
    const sidecar = path.join(dir, path.basename(base, path.extname(base)) + '.lrc')
    try {
      const stat = await fsp.stat(sidecar)
      if (stat.isFile()) {
        lrc = await decodeText(await fsp.readFile(sidecar))
        lyricsSource = 'sidecar'
      }
    } catch {
      /* no sidecar */
    }
    if (lrc.trim()) {
      await fsp.writeFile(path.join(ctx.store.lyricsDir, `${id}.lrc`), lrc, 'utf8')
      await fsp.writeFile(path.join(ctx.store.lyricsDir, `${id}.source`), lyricsSource, 'utf8')
      track.hasLyrics = true
    }
  } catch (err) {
    // Unreadable or exotic file: still list it with filename metadata.
    console.warn('[scan] metadata failed', filePath, (err as Error).message)
    if (!track.cover) track.cover = await cacheFolderCover(dir, ctx)
  }

  if (!track.cover) track.cover = await cacheFolderCover(dir, ctx)
  await applySidecarMeta(filePath, track)
  return track
}

async function applySidecarMeta(filePath: string, track: Track): Promise<void> {
  const sidecar = path.join(
    path.dirname(filePath),
    `${path.basename(filePath, path.extname(filePath))}.catmusic.json`
  )
  try {
    const raw = JSON.parse(await fsp.readFile(sidecar, 'utf8')) as {
      title?: string
      artist?: string
      album?: string
      albumArtist?: string
      year?: number | null
    }
    if (raw.title?.trim()) track.title = raw.title.trim()
    if (raw.artist?.trim()) track.artist = raw.artist.trim()
    if (raw.album?.trim()) track.album = raw.album.trim()
    if (raw.albumArtist?.trim()) track.albumArtist = raw.albumArtist.trim()
    if (typeof raw.year === 'number' && raw.year > 0) track.year = raw.year
    return
  } catch {
    // 没有下载侧车信息时，尝试从「歌手 - 歌名」文件名里拆一次。
  }
  if (track.artist !== '未知艺术家') return
  const base = path.basename(filePath, path.extname(filePath))
  const match = base.match(/^([^-–—]+?)\s*[-–—]\s*(.+)$/)
  if (!match) return
  const left = match[1].trim()
  if (!left || /^\d+$/.test(left)) return
  track.artist = left
  track.title = match[2].trim() || track.title
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      results[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return results
}

export interface ScanOptions {
  onProgress?: (p: ScanProgress) => void
  signal?: AbortSignal
}

export async function scanLibrary(
  dirs: string[],
  store: Store,
  options: ScanOptions = {}
): Promise<ScanResult> {
  const started = Date.now()
  const onProgress = options.onProgress ?? (() => {})
  const files: string[] = []
  for (const dir of dirs) {
    if (!dir) continue
    onProgress({ phase: 'walking', done: 0, total: 0, current: dir })
    try {
      const stat = await fsp.stat(dir)
      if (!stat.isDirectory()) continue
    } catch {
      continue
    }
    await walk(dir, files)
  }

  const unique = [...new Set(files)]
  const cache = store.getScanCache()
  const nextCache: Record<string, typeof cache[string]> = {}
  const ctx: ParseContext = { store, folderCovers: new Map() }
  let done = 0
  let added = 0
  let updated = 0
  let lastEmit = 0

  const tracks = await mapWithConcurrency(unique, 6, async (filePath) => {
    if (options.signal?.aborted) return null
    const id = trackId(filePath)
    let size = 0
    let mtime = 0
    try {
      const stat = await fsp.stat(filePath)
      size = stat.size
      mtime = stat.mtimeMs
    } catch {
      return null
    }
    const cached = cache[filePath]
    let track: Track
    if (cached && cached.mtime === mtime && cached.size === size && cached.track.cover) {
      track = { ...cached.track }
      // Keep the original addedAt stable across rescans.
      nextCache[filePath] = { mtime, size, track }
      updated++
    } else {
      track = await parseTrack(filePath, size, mtime, id, ctx)
      if (cached) updated++
      else added++
      nextCache[filePath] = { mtime, size, track }
    }
    done++
    const now = Date.now()
    if (now - lastEmit > 60 || done === unique.length) {
      lastEmit = now
      onProgress({ phase: 'parsing', done, total: unique.length, current: path.basename(filePath) })
    }
    return track
  })

  const clean = tracks.filter((t): t is Track => Boolean(t))
  clean.sort((a, b) => {
    const album = a.album.localeCompare(b.album, 'zh-Hans-CN')
    if (album !== 0) return album
    const disc = (a.discNo ?? 0) - (b.discNo ?? 0)
    if (disc !== 0) return disc
    const no = (a.trackNo ?? 0) - (b.trackNo ?? 0)
    if (no !== 0) return no
    return a.title.localeCompare(b.title, 'zh-Hans-CN')
  })

  // Preserve addedAt for tracks that were already in the library.
  const previous = new Map(store.getData().library.tracks.map((t) => [t.path, t.addedAt]))
  for (const t of clean) {
    const old = previous.get(t.path)
    if (old) t.addedAt = old
  }

  const previousPaths = new Set(store.getData().library.tracks.map((t) => t.path))
  const currentPaths = new Set(clean.map((t) => t.path))
  const removed = [...previousPaths].filter((p) => !currentPaths.has(p)).length

  store.setScanCache(nextCache)
  store.replaceLibrary(clean, dirs)
  await store.saveScanCache()
  onProgress({ phase: 'done', done: clean.length, total: clean.length, current: '' })

  return { added, updated, removed, total: clean.length, durationMs: Date.now() - started }
}
