import { app } from 'electron'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { AppData, SavedStatePatch, Settings, Track } from '../shared/types'

const DEFAULT_SETTINGS: Settings = {
  volume: 0.72,
  muted: false,
  effects: true,
  particles: false,
  waveform: false,
  lyricsTranslation: true,
  accent: '#d9ff57',
  reduceMotion: false,
  fadeInMs: 600,
  fadeOutMs: 320,
  homeBackground: 'deep',
  desktopLyricStyle: 'glass',
  desktopLyricColor: 'accent',
  desktopLyricSize: 28,
  lyricsOffsetMs: 0,
  onlineSources: ['qq', 'netease', 'migu', 'kuwo', 'kugou']
}

function emptyData(): AppData {
  return {
    version: 1,
    library: { tracks: [], dirs: [], scannedAt: 0 },
    playlists: [],
    favorites: [],
    stats: {},
    history: {},
    recent: [],
    settings: { ...DEFAULT_SETTINGS },
    onlineFavorites: [],
    onlinePlaylists: []
  }
}

export interface ScanCacheEntry {
  mtime: number
  size: number
  track: Track
}

export class Store {
  readonly root: string
  readonly coversDir: string
  readonly lyricsDir: string
  readonly dataFile: string
  readonly scanCacheFile: string

  private data: AppData
  private scanCache: Record<string, ScanCacheEntry> = {}
  private saveTimer: NodeJS.Timeout | null = null
  private saving: Promise<void> = Promise.resolve()

  constructor(root = app.getPath('userData')) {
    this.root = root
    this.coversDir = path.join(root, 'covers')
    this.lyricsDir = path.join(root, 'lyrics')
    this.dataFile = path.join(root, 'catmusic-data.json')
    this.scanCacheFile = path.join(root, 'scan-cache.json')
    fs.mkdirSync(this.coversDir, { recursive: true })
    fs.mkdirSync(this.lyricsDir, { recursive: true })
    this.data = this.readData()
    this.scanCache = this.readScanCache()
  }

  private readData(): AppData {
    try {
      const raw = fs.readFileSync(this.dataFile, 'utf8')
      const parsed = JSON.parse(raw) as Partial<AppData>
      const base = emptyData()
      const data: AppData = {
        ...base,
        ...parsed,
        library: { ...base.library, ...(parsed.library ?? {}) },
        settings: { ...base.settings, ...(parsed.settings ?? {}) }
      }
      if (!Array.isArray(data.library.tracks)) data.library.tracks = []
      if (!Array.isArray(data.playlists)) data.playlists = []
      if (!Array.isArray(data.recent)) data.recent = []
      if (!Array.isArray(data.favorites)) data.favorites = []
      if (!Array.isArray(data.onlineFavorites)) data.onlineFavorites = []
      if (!Array.isArray(data.onlinePlaylists)) data.onlinePlaylists = []
      if (!data.history || typeof data.history !== 'object') data.history = {}
      return data
    } catch {
      return emptyData()
    }
  }

  private readScanCache(): Record<string, ScanCacheEntry> {
    try {
      return JSON.parse(fs.readFileSync(this.scanCacheFile, 'utf8')) as Record<string, ScanCacheEntry>
    } catch {
      return {}
    }
  }

  getData(): AppData {
    return this.data
  }

  getScanCache(): Record<string, ScanCacheEntry> {
    return this.scanCache
  }

  setScanCache(cache: Record<string, ScanCacheEntry>): void {
    this.scanCache = cache
  }

  getTrackMap(): Map<string, Track> {
    return new Map(this.data.library.tracks.map((t) => [t.id, t]))
  }

  async saveScanCache(): Promise<void> {
    await fsp.writeFile(this.scanCacheFile, JSON.stringify(this.scanCache), 'utf8')
  }

  replaceLibrary(tracks: Track[], dirs: string[]): void {
    this.data.library = { tracks, dirs, scannedAt: Date.now() }
    // Drop references to tracks that no longer exist.
    const ids = new Set(tracks.map((t) => t.id))
    this.data.favorites = this.data.favorites.filter((id) => ids.has(id))
    this.data.playlists = this.data.playlists.map((p) => ({
      ...p,
      trackIds: p.trackIds.filter((id) => ids.has(id))
    }))
    const stats: AppData['stats'] = {}
    for (const [id, s] of Object.entries(this.data.stats)) if (ids.has(id)) stats[id] = s
    this.data.stats = stats
    this.data.recent = this.data.recent.filter((r) => ids.has(r.trackId))
    this.scheduleSave(true)
  }

  patch(patch: SavedStatePatch): void {
    if (patch.playlists) this.data.playlists = patch.playlists
    if (patch.favorites) this.data.favorites = patch.favorites
    if (patch.stats) this.data.stats = patch.stats
    if (patch.history) this.data.history = patch.history
    if (patch.recent) this.data.recent = patch.recent.slice(0, 2000)
    if (patch.settings) this.data.settings = { ...this.data.settings, ...patch.settings }
    if (patch.onlineFavorites) this.data.onlineFavorites = patch.onlineFavorites
    if (patch.onlinePlaylists) this.data.onlinePlaylists = patch.onlinePlaylists
    this.scheduleSave()
  }

  setDirs(dirs: string[]): void {
    this.data.library.dirs = dirs
    this.scheduleSave(true)
  }

  markTracksHasLyrics(ids: Set<string>): void {
    if (!ids.size) return
    let changed = false
    for (const track of this.data.library.tracks) {
      if (ids.has(track.id) && !track.hasLyrics) {
        track.hasLyrics = true
        changed = true
      }
    }
    if (changed) this.scheduleSave()
  }

  scheduleSave(immediate = false): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    if (immediate) {
      void this.flush()
      return
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.flush()
    }, 400)
  }

  flush(): Promise<void> {
    this.saving = this.saving.then(async () => {
      const tmp = this.dataFile + '.tmp'
      await fsp.writeFile(tmp, JSON.stringify(this.data), 'utf8')
      await fsp.rename(tmp, this.dataFile)
    }).catch((err) => {
      console.error('[store] save failed', err)
    })
    return this.saving
  }

  async close(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    await this.flush()
    await this.saveScanCache()
  }
}
