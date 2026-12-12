import { app } from 'electron'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type {
  MigrationExportResult,
  MigrationImportResult,
  Playlist,
  RecentEntry,
  Settings,
  Track,
  TrackStats
} from '../shared/types'
import type { Store } from './store'
import { createZip, readZip, type ZipEntry } from './zip'

export const MIGRATION_FORMAT = 'catmusic-desktop-migration'
export const MIGRATION_VERSION = 1

const MAX_BACKUP_BYTES = 512 * 1024 * 1024
const MAX_JSON_BYTES = 32 * 1024 * 1024

interface MigrationManifest {
  format: string
  version: number
  appVersion: string
  createdAt: number
  trackCount: number
  playlistCount: number
  hasBackground: boolean
}

export interface MigrationLibrary {
  tracks: Track[]
  dirs: string[]
  playlists: Playlist[]
  favorites: string[]
  stats: Record<string, TrackStats>
  recent: RecentEntry[]
  history: Record<string, number>
}

export interface ParsedMigration {
  manifest: MigrationManifest
  library: MigrationLibrary
  settings: Partial<Settings>
  lyrics: Map<string, Buffer>
  background: Buffer | null
}

export function suggestedBackupName(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `CatMusic-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`
}

function readJson(entries: Map<string, Buffer>, name: string): unknown {
  const raw = entries.get(name)
  if (!raw) throw new Error(`备份缺少 ${name}`)
  if (raw.length > MAX_JSON_BYTES) throw new Error(`${name} 过大`)
  try {
    return JSON.parse(raw.toString('utf8'))
  } catch {
    throw new Error(`${name} 不是有效的 JSON`)
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function nullableNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function asTrack(value: unknown): Track | null {
  if (!isRecord(value)) return null
  const trackPath = str(value.path)
  const id = str(value.id)
  const title = str(value.title)
  if (!trackPath || !id || !title) return null
  return {
    id,
    path: trackPath,
    title,
    artist: str(value.artist) || '未知艺人',
    album: str(value.album) || '未知专辑',
    albumArtist: str(value.albumArtist),
    duration: Math.max(0, num(value.duration)),
    trackNo: nullableNum(value.trackNo),
    discNo: nullableNum(value.discNo),
    year: nullableNum(value.year),
    genre: Array.isArray(value.genre) ? value.genre.filter((g): g is string => typeof g === 'string') : [],
    cover: typeof value.cover === 'string' ? value.cover : null,
    hasLyrics: value.hasLyrics === true,
    codec: typeof value.codec === 'string' ? value.codec : null,
    bitrate: nullableNum(value.bitrate),
    sampleRate: nullableNum(value.sampleRate),
    size: Math.max(0, num(value.size)),
    mtime: Math.max(0, num(value.mtime)),
    addedAt: Math.max(0, num(value.addedAt))
  }
}

function asStats(value: unknown): TrackStats | null {
  if (!isRecord(value)) return null
  return {
    plays: Math.max(0, Math.round(num(value.plays))),
    ms: Math.max(0, Math.round(num(value.ms))),
    lastPlayed: Math.max(0, num(value.lastPlayed))
  }
}

function sanitizeSettings(raw: unknown): Partial<Settings> {
  if (!isRecord(raw)) return {}
  const out: Partial<Settings> = {}
  const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))
  if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) out.volume = clamp(raw.volume, 0, 1)
  if (typeof raw.muted === 'boolean') out.muted = raw.muted
  if (typeof raw.effects === 'boolean') out.effects = raw.effects
  if (typeof raw.particles === 'boolean') out.particles = raw.particles
  if (typeof raw.waveform === 'boolean') out.waveform = raw.waveform
  if (Array.isArray(raw.onlineSources)) {
    const allowed = ['qq', 'netease', 'migu', 'kuwo', 'kugou'] as const
    const saved = raw.onlineSources as unknown[]
    out.onlineSources = allowed.filter((source) => saved.includes(source))
  }
  if (typeof raw.lyricsTranslation === 'boolean') out.lyricsTranslation = raw.lyricsTranslation
  if (typeof raw.accent === 'string' && /^#[0-9a-f]{6}$/i.test(raw.accent)) out.accent = raw.accent
  if (typeof raw.reduceMotion === 'boolean') out.reduceMotion = raw.reduceMotion
  if (typeof raw.fadeInMs === 'number') out.fadeInMs = clamp(raw.fadeInMs, 0, 2000)
  if (typeof raw.fadeOutMs === 'number') out.fadeOutMs = clamp(raw.fadeOutMs, 0, 2000)
  if (raw.homeBackground === 'deep' || raw.homeBackground === 'aurora' || raw.homeBackground === 'dusk' || raw.homeBackground === 'custom') {
    out.homeBackground = raw.homeBackground
  }
  if (raw.desktopLyricStyle === 'glass' || raw.desktopLyricStyle === 'plain' || raw.desktopLyricStyle === 'neon' || raw.desktopLyricStyle === 'card') {
    out.desktopLyricStyle = raw.desktopLyricStyle
  }
  if (typeof raw.desktopLyricColor === 'string') out.desktopLyricColor = raw.desktopLyricColor
  if (typeof raw.desktopLyricSize === 'number') out.desktopLyricSize = clamp(raw.desktopLyricSize, 18, 48)
  if (typeof raw.lyricsOffsetMs === 'number') out.lyricsOffsetMs = clamp(raw.lyricsOffsetMs, -3000, 3000)
  return out
}

export async function exportMigration(filePath: string, store: Store): Promise<MigrationExportResult> {
  if (!filePath) throw new Error('没有选择保存位置')
  const data = store.getData()
  const ids = new Set(data.library.tracks.map((t) => t.id))
  const tracks = data.library.tracks.map((t) => ({ ...t }))
  const playlists = data.playlists.map((p) => ({
    ...p,
    trackIds: p.trackIds.filter((id) => ids.has(id))
  }))
  const stats: Record<string, TrackStats> = {}
  for (const [id, stat] of Object.entries(data.stats)) if (ids.has(id)) stats[id] = stat
  const recent = data.recent.filter((r) => ids.has(r.trackId))
  const library: MigrationLibrary = {
    tracks,
    dirs: [...data.library.dirs],
    playlists,
    favorites: data.favorites.filter((id) => ids.has(id)),
    stats,
    recent,
    history: { ...data.history }
  }

  const entries: ZipEntry[] = []
  const lyrics: Array<{ id: string; bytes: Buffer }> = []
  for (const track of tracks) {
    const file = path.join(store.lyricsDir, `${track.id}.lrc`)
    try {
      const bytes = await fsp.readFile(file)
      if (bytes.length > 0) lyrics.push({ id: track.id, bytes })
    } catch {
      // 没有歌词文件就跳过。
    }
  }

  let background: Buffer | null = null
  const backgroundFile = path.join(store.root, 'background.jpg')
  try {
    const bytes = await fsp.readFile(backgroundFile)
    if (bytes.length > 0) background = bytes
  } catch {
    // 没有自定义背景。
  }

  const settings = data.settings
  const manifest: MigrationManifest = {
    format: MIGRATION_FORMAT,
    version: MIGRATION_VERSION,
    appVersion: app.getVersion(),
    createdAt: Date.now(),
    trackCount: tracks.length,
    playlistCount: playlists.length,
    hasBackground: !!background
  }

  entries.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') })
  entries.push({ name: 'library.json', data: Buffer.from(JSON.stringify(library, null, 2), 'utf8') })
  entries.push({ name: 'settings.json', data: Buffer.from(JSON.stringify(settings, null, 2), 'utf8') })
  for (const lyric of lyrics) entries.push({ name: `lyrics/${lyric.id}.lrc`, data: lyric.bytes })
  if (background) entries.push({ name: 'background.jpg', data: background })

  const archive = createZip(entries)
  await fsp.mkdir(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp`
  await fsp.writeFile(tmp, archive)
  await fsp.rename(tmp, filePath)

  return {
    path: filePath,
    bytes: archive.length,
    tracks: tracks.length,
    playlists: playlists.length,
    lyrics: lyrics.length,
    hasBackground: !!background
  }
}

export function readMigration(filePath: string): ParsedMigration {
  const stat = fs.statSync(filePath)
  if (!stat.isFile()) throw new Error('备份文件不存在')
  if (stat.size > MAX_BACKUP_BYTES) throw new Error('备份文件过大')
  const entries = readZip(fs.readFileSync(filePath))
  const rawManifest = readJson(entries, 'manifest.json')
  if (!isRecord(rawManifest) || rawManifest.format !== MIGRATION_FORMAT) {
    throw new Error('这不是 CatMusic 桌面版迁移备份')
  }
  const version = num(rawManifest.version, 0)
  if (version <= 0 || version > MIGRATION_VERSION) {
    throw new Error(`备份版本 ${version} 暂不支持，请升级 CatMusic`)
  }
  const rawLibrary = readJson(entries, 'library.json')
  if (!isRecord(rawLibrary)) throw new Error('library.json 格式不正确')

  const tracks = Array.isArray(rawLibrary.tracks)
    ? rawLibrary.tracks.map(asTrack).filter((t): t is Track => !!t)
    : []
  const dirs = Array.isArray(rawLibrary.dirs)
    ? rawLibrary.dirs.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
    : []
  const playlists: Playlist[] = []
  if (Array.isArray(rawLibrary.playlists)) {
    for (const item of rawLibrary.playlists) {
      if (!isRecord(item)) continue
      const name = str(item.name).trim()
      if (!name) continue
      playlists.push({
        id: str(item.id) || `imported-${playlists.length + 1}`,
        name,
        description: str(item.description),
        trackIds: Array.isArray(item.trackIds)
          ? item.trackIds.filter((id): id is string => typeof id === 'string')
          : [],
        createdAt: num(item.createdAt, Date.now()),
        updatedAt: num(item.updatedAt, Date.now())
      })
    }
  }
  const favorites = Array.isArray(rawLibrary.favorites)
    ? rawLibrary.favorites.filter((id): id is string => typeof id === 'string')
    : []
  const stats: Record<string, TrackStats> = {}
  if (isRecord(rawLibrary.stats)) {
    for (const [id, value] of Object.entries(rawLibrary.stats)) {
      const stat = asStats(value)
      if (stat) stats[id] = stat
    }
  }
  const recent: RecentEntry[] = []
  if (Array.isArray(rawLibrary.recent)) {
    for (const item of rawLibrary.recent) {
      if (!isRecord(item)) continue
      const trackId = str(item.trackId)
      if (!trackId) continue
      recent.push({ trackId, at: Math.max(0, num(item.at)) })
    }
  }
  const history: Record<string, number> = {}
  if (isRecord(rawLibrary.history)) {
    for (const [day, ms] of Object.entries(rawLibrary.history)) {
      if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) history[day] = ms
    }
  }

  const settings = sanitizeSettings(readJson(entries, 'settings.json'))
  const lyrics = new Map<string, Buffer>()
  for (const [name, bytes] of entries) {
    const m = /^lyrics\/([A-Za-z0-9_-]+)\.lrc$/.exec(name)
    if (m && bytes.length > 0) lyrics.set(m[1], bytes)
  }
  const background = entries.get('background.jpg') ?? null
  if (settings.homeBackground === 'custom' && !background) settings.homeBackground = 'deep'

  return {
    manifest: {
      format: MIGRATION_FORMAT,
      version,
      appVersion: str(rawManifest.appVersion),
      createdAt: num(rawManifest.createdAt),
      trackCount: tracks.length,
      playlistCount: playlists.length,
      hasBackground: !!background
    },
    library: { tracks, dirs, playlists, favorites, stats, recent, history },
    settings,
    lyrics,
    background
  }
}

function pathKey(p: string): string {
  const resolved = path.resolve(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function metaKey(track: Track): string {
  return `${track.title.trim().toLowerCase()}|${track.artist.trim().toLowerCase()}`
}

interface IdMap {
  map: Map<string, string>
  skipped: number
}

function buildIdMap(imported: Track[], current: Track[]): IdMap {
  const map = new Map<string, string>()
  const byPath = new Map<string, Track>()
  const byId = new Map<string, Track>()
  for (const track of current) {
    byPath.set(pathKey(track.path), track)
    byId.set(track.id, track)
  }
  const byMeta = new Map<string, Track[]>()
  for (const track of current) {
    const key = metaKey(track)
    const list = byMeta.get(key)
    if (list) list.push(track)
    else byMeta.set(key, [track])
  }

  let skipped = 0
  for (const track of imported) {
    const direct = byPath.get(pathKey(track.path))
    if (direct) {
      map.set(track.id, direct.id)
      continue
    }
    const candidates = byMeta.get(metaKey(track)) ?? []
    const near = candidates.find(
      (c) => Math.abs(c.duration - track.duration) <= 3 || (c.album === track.album && Math.abs(c.duration - track.duration) <= 8)
    )
    const pick = near ?? candidates[0]
    if (pick) {
      map.set(track.id, pick.id)
      continue
    }
    const sameId = byId.get(track.id)
    if (sameId) {
      map.set(track.id, sameId.id)
      continue
    }
    skipped++
  }
  return { map, skipped }
}

export async function applyMigration(store: Store, backup: ParsedMigration): Promise<MigrationImportResult> {
  const current = store.getData()
  const { map, skipped } = buildIdMap(backup.library.tracks, current.library.tracks)
  const lyricsWritten: string[] = []
  for (const [oldId, bytes] of backup.lyrics) {
    const target = map.get(oldId)
    if (!target) continue
    await fsp.writeFile(path.join(store.lyricsDir, `${target}.lrc`), bytes)
    lyricsWritten.push(target)
  }

  let hasBackground = false
  if (backup.background) {
    await fsp.writeFile(path.join(store.root, 'background.jpg'), backup.background)
    hasBackground = true
  }

  const favorites = Array.from(new Set(backup.library.favorites.map((id) => map.get(id)).filter((id): id is string => !!id)))
  const stats: Record<string, TrackStats> = {}
  for (const [oldId, stat] of Object.entries(backup.library.stats)) {
    const target = map.get(oldId)
    if (!target) continue
    const prev = stats[target]
    if (prev) {
      stats[target] = {
        plays: prev.plays + stat.plays,
        ms: prev.ms + stat.ms,
        lastPlayed: Math.max(prev.lastPlayed, stat.lastPlayed)
      }
    } else {
      stats[target] = { ...stat }
    }
  }
  const playlists = backup.library.playlists.map((playlist) => {
    const seen = new Set<string>()
    const trackIds: string[] = []
    for (const oldId of playlist.trackIds) {
      const target = map.get(oldId)
      if (!target || seen.has(target)) continue
      seen.add(target)
      trackIds.push(target)
    }
    return { ...playlist, trackIds }
  })
  const recent = backup.library.recent
    .map((entry) => {
      const target = map.get(entry.trackId)
      return target ? { trackId: target, at: entry.at } : null
    })
    .filter((entry): entry is RecentEntry => !!entry)
    .sort((a, b) => b.at - a.at)
    .slice(0, 2000)

  const settings: Partial<Settings> = { ...backup.settings }
  if (settings.homeBackground === 'custom' && !hasBackground) settings.homeBackground = 'deep'

  store.patch({
    favorites,
    stats,
    playlists,
    recent,
    history: Object.keys(backup.library.history).length ? backup.library.history : current.history,
    settings
  })
  store.markTracksHasLyrics(new Set(lyricsWritten))

  const warnings: string[] = []
  if (skipped > 0) warnings.push(`${skipped} 首备份歌曲在当前音乐库中找不到，相关统计已跳过`)
  if (backup.library.dirs.length && current.library.dirs.length === 0) {
    warnings.push('备份里的音乐文件夹没有自动添加，请手动添加后重新扫描')
  }
  return {
    tracks: map.size,
    skipped,
    playlists: playlists.length,
    favorites: favorites.length,
    lyrics: lyricsWritten.length,
    hasBackground,
    warnings
  }
}
