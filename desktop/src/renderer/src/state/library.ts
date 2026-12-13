import { create } from 'zustand'
import type {
  AppData,
  LibraryData,
  OnlinePlaylist,
  OnlineSource,
  OnlineTrack,
  Playlist,
  ScanProgress,
  Settings,
  Track,
  TrackStats
} from '@shared/types'
import { setMediaBase } from '../lib/media'
import { onlineKey } from '../lib/online'

export interface Toast {
  id: number
  message: string
  kind?: 'info' | 'success' | 'error'
}

interface LibraryState {
  ready: boolean
  demo: boolean
  debugPlayIndex: number | null
  debugSeekSeconds: number | null
  tracks: Track[]
  online: Record<string, Track>
  dirs: string[]
  scannedAt: number
  playlists: Playlist[]
  favorites: string[]
  onlineFavorites: OnlineTrack[]
  onlinePlaylists: OnlinePlaylist[]
  stats: Record<string, TrackStats>
  history: Record<string, number>
  recent: { trackId: string; at: number }[]
  settings: Settings
  backgroundImage: string | null
  scanning: boolean
  scanProgress: ScanProgress | null
  toast: Toast | null
  lastScan: { added: number; updated: number; removed: number; total: number; durationMs: number } | null

  init: () => Promise<void>
  refresh: () => Promise<void>
  scan: () => Promise<void>
  addFolder: () => Promise<void>
  removeFolder: (dir: string) => Promise<void>
  applyLibrary: (lib: LibraryData) => void
  registerOnlineTrack: (track: Track) => void
  registerOnlineTracks: (tracks: Track[]) => void
  dismissToast: () => void
  showToast: (message: string, kind?: Toast['kind']) => void
  toggleFavorite: (id: string) => void
  isFavorite: (id: string) => boolean
  createPlaylist: (name: string, trackIds?: string[]) => string
  deletePlaylist: (id: string) => void
  renamePlaylist: (id: string, name: string, description?: string) => void
  addToPlaylist: (playlistId: string, trackIds: string[]) => void
  removeFromPlaylist: (playlistId: string, trackId: string) => void
  toggleOnlineFavorite: (track: OnlineTrack) => void
  isOnlineFavorite: (key: string) => boolean
  createOnlinePlaylist: (
    name: string,
    tracks?: OnlineTrack[],
    meta?: Pick<OnlinePlaylist, 'importedFrom' | 'sourceId' | 'cover'>
  ) => string
  renameOnlinePlaylist: (id: string, name: string) => void
  deleteOnlinePlaylist: (id: string) => void
  addToOnlinePlaylist: (playlistId: string, tracks: OnlineTrack[]) => void
  removeFromOnlinePlaylist: (playlistId: string, key: string) => void
  recordPlay: (id: string) => void
  addListening: (id: string, ms: number) => void
  updateSettings: (patch: Partial<Settings>) => void
  setBackgroundImage: (image: string | null) => void
}

const ALL_ONLINE_SOURCES: OnlineSource[] = ['qq', 'netease', 'migu', 'kuwo', 'kugou']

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
  onlineSources: ALL_ONLINE_SOURCES
}

function persist(patch: Record<string, unknown>): void {
  void window.catmusic.patch(patch)
}

export const useLibrary = create<LibraryState>((set, get) => ({
  ready: false,
  demo: false,
  debugPlayIndex: null,
  debugSeekSeconds: null,
  tracks: [],
  online: {},
  dirs: [],
  scannedAt: 0,
  playlists: [],
  favorites: [],
  onlineFavorites: [],
  onlinePlaylists: [],
  stats: {},
  history: {},
  recent: [],
  settings: DEFAULT_SETTINGS,
  backgroundImage: null,
  scanning: false,
  scanProgress: null,
  toast: null,
  lastScan: null,

  init: async () => {
    const boot = await window.catmusic.bootstrap()
    setMediaBase(boot.mediaBase)
    const data: AppData = boot.data
    set({
      ready: true,
      demo: boot.demo,
      debugPlayIndex: boot.debug.playIndex,
      debugSeekSeconds: boot.debug.seekSeconds,
      tracks: data.library.tracks,
      dirs: data.library.dirs,
      scannedAt: data.library.scannedAt,
      playlists: data.playlists,
      favorites: data.favorites,
      onlineFavorites: data.onlineFavorites ?? [],
      onlinePlaylists: data.onlinePlaylists ?? [],
      stats: data.stats,
      history: data.history ?? {},
      recent: data.recent,
      settings: { ...DEFAULT_SETTINGS, ...data.settings }
    })
    window.catmusic.onScanProgress((p) => set({ scanProgress: p, scanning: p.phase !== 'done' }))
    window.catmusic.onLibraryUpdated((lib) => {
      set({ tracks: lib.tracks, dirs: lib.dirs, scannedAt: lib.scannedAt })
    })
    if (data.library.dirs.length > 0) {
      setTimeout(() => {
        if (!get().scanning) void get().scan()
      }, 600)
    }
  },

  refresh: async () => {
    const boot = await window.catmusic.bootstrap()
    setMediaBase(boot.mediaBase)
    const data = boot.data
    set({
      tracks: data.library.tracks,
      dirs: data.library.dirs,
      scannedAt: data.library.scannedAt,
      playlists: data.playlists,
      favorites: data.favorites,
      onlineFavorites: data.onlineFavorites ?? [],
      onlinePlaylists: data.onlinePlaylists ?? [],
      stats: data.stats,
      history: data.history ?? {},
      recent: data.recent,
      settings: { ...DEFAULT_SETTINGS, ...data.settings }
    })
  },

  scan: async () => {
    if (get().scanning) return
    if (get().dirs.length === 0) {
      get().showToast('先添加一个音乐文件夹')
      return
    }
    set({ scanning: true, scanProgress: { phase: 'walking', done: 0, total: 0, current: '' } })
    try {
      const result = await window.catmusic.scan()
      set((s) => ({
        lastScan: result,
        scanning: false,
        scanProgress: null,
        tracks: s.tracks
      }))
      get().showToast(`音乐馆已更新 · ${result.total} 首`, 'success')
    } catch (err) {
      set({ scanning: false, scanProgress: null })
      get().showToast(`扫描失败：${(err as Error).message}`, 'error')
    }
  },

  addFolder: async () => {
    const result = await window.catmusic.chooseFolder()
    if (result.canceled || !result.dirs) return
    set({ dirs: result.dirs })
    await get().scan()
  },

  removeFolder: async (dir) => {
    const dirs = await window.catmusic.removeFolder(dir)
    set({ dirs })
    await get().scan()
  },

  applyLibrary: (lib) => set({ tracks: lib.tracks, dirs: lib.dirs, scannedAt: lib.scannedAt }),

  registerOnlineTrack: (track) => set({ online: { ...get().online, [track.id]: track } }),

  registerOnlineTracks: (tracks) => {
    if (tracks.length === 0) return
    set((state) => ({
      online: {
        ...state.online,
        ...Object.fromEntries(tracks.map((track) => [track.id, track]))
      }
    }))
  },

  showToast: (message, kind = 'info') => {
    const id = Date.now()
    set({ toast: { id, message, kind } })
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null })
    }, 3200)
  },
  dismissToast: () => set({ toast: null }),

  toggleFavorite: (id) => {
    const track = getTrack(id)
    if (track?.online) {
      get().toggleOnlineFavorite(track.online)
      return
    }
    const wasFavorite = get().favorites.includes(id)
    const favorites = wasFavorite
      ? get().favorites.filter((x) => x !== id)
      : [id, ...get().favorites]
    set({ favorites })
    persist({ favorites })
    get().showToast(wasFavorite ? '已从我喜欢的音乐移除' : '已加入我喜欢的音乐', 'success')
  },
  isFavorite: (id) => {
    const track = getTrack(id)
    if (track?.online) return get().isOnlineFavorite(onlineKey(track.online))
    return get().favorites.includes(id)
  },

  createPlaylist: (name, trackIds = []) => {
    const now = Date.now()
    const playlist: Playlist = {
      id: crypto.randomUUID(),
      name: name.trim() || '新建歌单',
      description: '',
      trackIds: [...new Set(trackIds)],
      createdAt: now,
      updatedAt: now
    }
    const playlists = [playlist, ...get().playlists]
    set({ playlists })
    persist({ playlists })
    return playlist.id
  },

  deletePlaylist: (id) => {
    const playlists = get().playlists.filter((p) => p.id !== id)
    set({ playlists })
    persist({ playlists })
    get().showToast('歌单已删除')
  },

  renamePlaylist: (id, name, description) => {
    const playlists = get().playlists.map((p) =>
      p.id === id
        ? { ...p, name: name.trim() || p.name, description: description ?? p.description, updatedAt: Date.now() }
        : p
    )
    set({ playlists })
    persist({ playlists })
  },

  addToPlaylist: (playlistId, trackIds) => {
    let added = 0
    const playlists = get().playlists.map((p) => {
      if (p.id !== playlistId) return p
      const merged = [...p.trackIds]
      for (const id of trackIds) {
        if (!merged.includes(id)) {
          merged.push(id)
          added++
        }
      }
      return { ...p, trackIds: merged, updatedAt: Date.now() }
    })
    set({ playlists })
    persist({ playlists })
    get().showToast(added > 0 ? `已添加 ${added} 首到歌单` : '这些歌曲已经在歌单里了', added > 0 ? 'success' : 'info')
  },

  removeFromPlaylist: (playlistId, trackId) => {
    const playlists = get().playlists.map((p) =>
      p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((t) => t !== trackId), updatedAt: Date.now() } : p
    )
    set({ playlists })
    persist({ playlists })
  },

  toggleOnlineFavorite: (track) => {
    const key = onlineKey(track)
    const exists = get().onlineFavorites.some((item) => onlineKey(item) === key)
    const onlineFavorites = exists
      ? get().onlineFavorites.filter((item) => onlineKey(item) !== key)
      : [track, ...get().onlineFavorites]
    set({ onlineFavorites })
    persist({ onlineFavorites })
    get().showToast(exists ? '已从在线收藏移除' : '已加入在线收藏', 'success')
  },

  isOnlineFavorite: (key) => get().onlineFavorites.some((track) => onlineKey(track) === key),

  createOnlinePlaylist: (name, tracks = [], meta = {}) => {
    const now = Date.now()
    const playlist: OnlinePlaylist = {
      id: crypto.randomUUID(),
      name: name.trim() || '新建在线歌单',
      tracks: [],
      createdAt: now,
      updatedAt: now,
      ...meta
    }
    for (const track of tracks) {
      if (!playlist.tracks.some((item) => onlineKey(item) === onlineKey(track))) playlist.tracks.push(track)
    }
    const onlinePlaylists = [playlist, ...get().onlinePlaylists]
    set({ onlinePlaylists })
    persist({ onlinePlaylists })
    return playlist.id
  },

  renameOnlinePlaylist: (id, name) => {
    const onlinePlaylists = get().onlinePlaylists.map((playlist) =>
      playlist.id === id
        ? { ...playlist, name: name.trim() || playlist.name, updatedAt: Date.now() }
        : playlist
    )
    set({ onlinePlaylists })
    persist({ onlinePlaylists })
  },

  deleteOnlinePlaylist: (id) => {
    const onlinePlaylists = get().onlinePlaylists.filter((playlist) => playlist.id !== id)
    set({ onlinePlaylists })
    persist({ onlinePlaylists })
    get().showToast('在线歌单已删除')
  },

  addToOnlinePlaylist: (playlistId, tracks) => {
    let added = 0
    const onlinePlaylists = get().onlinePlaylists.map((playlist) => {
      if (playlist.id !== playlistId) return playlist
      const merged = [...playlist.tracks]
      for (const track of tracks) {
        if (!merged.some((item) => onlineKey(item) === onlineKey(track))) {
          merged.push(track)
          added++
        }
      }
      return { ...playlist, tracks: merged, updatedAt: Date.now() }
    })
    set({ onlinePlaylists })
    persist({ onlinePlaylists })
    get().showToast(added > 0 ? `已添加 ${added} 首到在线歌单` : '这些歌曲已经在歌单里了', added > 0 ? 'success' : 'info')
  },

  removeFromOnlinePlaylist: (playlistId, key) => {
    const onlinePlaylists = get().onlinePlaylists.map((playlist) =>
      playlist.id === playlistId
        ? { ...playlist, tracks: playlist.tracks.filter((track) => onlineKey(track) !== key), updatedAt: Date.now() }
        : playlist
    )
    set({ onlinePlaylists })
    persist({ onlinePlaylists })
  },

  recordPlay: (id) => {
    const stats = { ...get().stats }
    const current = stats[id] ?? { plays: 0, ms: 0, lastPlayed: 0 }
    stats[id] = { ...current, plays: current.plays + 1, lastPlayed: Date.now() }
    const recent = [{ trackId: id, at: Date.now() }, ...get().recent.filter((r) => r.trackId !== id)].slice(0, 800)
    set({ stats, recent })
    persist({ stats, recent })
  },

  addListening: (id, ms) => {
    if (!id || ms <= 0) return
    const stats = { ...get().stats }
    const current = stats[id] ?? { plays: 0, ms: 0, lastPlayed: Date.now() }
    stats[id] = { ...current, ms: current.ms + ms, lastPlayed: Date.now() }
    const history = { ...get().history }
    const key = dayKey()
    history[key] = (history[key] ?? 0) + ms
    set({ stats, history })
    persist({ stats, history })
  },

  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch }
    set({ settings })
    persist({ settings: patch })
  },

  setBackgroundImage: (image) => set({ backgroundImage: image })
}))

export function getTrack(id: string | null | undefined): Track | undefined {
  if (!id) return undefined
  const state = useLibrary.getState()
  return state.tracks.find((t) => t.id === id) ?? state.online[id]
}

export function dayKey(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function lastDays(count: number): string[] {
  const out: string[] = []
  const now = new Date()
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(now.getDate() - i)
    out.push(dayKey(d))
  }
  return out
}

export interface AlbumGroup {
  key: string
  name: string
  artist: string
  cover: string | null
  trackIds: string[]
  year: number | null
  duration: number
}

export function groupAlbums(tracks: Track[]): AlbumGroup[] {
  const map = new Map<string, AlbumGroup & { artists: Set<string> }>()
  for (const track of tracks) {
    const key = albumKeyOf(track)
    let group = map.get(key)
    if (!group) {
      group = {
        key,
        name: track.album,
        artist: track.albumArtist || track.artist,
        cover: track.cover,
        trackIds: [],
        year: track.year,
        duration: 0,
        artists: new Set()
      }
      map.set(key, group)
    }
    group.trackIds.push(track.id)
    group.duration += track.duration
    group.artists.add(track.albumArtist || track.artist)
    if (!group.cover && track.cover) group.cover = track.cover
  }
  return [...map.values()]
    .map(({ artists, ...group }) => ({
      ...group,
      artist: artists.size > 1 ? '群星' : [...artists][0] ?? group.artist
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

export interface ArtistGroup {
  key: string
  name: string
  cover: string | null
  trackIds: string[]
  albumCount: number
}

export function groupArtists(tracks: Track[]): ArtistGroup[] {
  const map = new Map<string, ArtistGroup & { albums: Set<string> }>()
  for (const track of tracks) {
    const name = track.artist
    const key = name.toLowerCase()
    let group = map.get(key)
    if (!group) {
      group = { key, name, cover: null, trackIds: [], albumCount: 0, albums: new Set() }
      map.set(key, group)
    }
    group.trackIds.push(track.id)
    group.albums.add(track.album)
    if (!group.cover && track.cover) group.cover = track.cover
  }
  return [...map.values()]
    .map(({ albums, ...rest }) => ({ ...rest, albumCount: albums.size }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
}

export function albumKeyOf(track: Track): string {
  const name = track.album
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return `${name || 'unknown'}-${track.year ?? 'unknown'}`
}

export function artistKeyOf(track: Track): string {
  return track.artist.toLowerCase()
}

export function totalListeningMs(): number {
  return Object.values(useLibrary.getState().stats).reduce((sum, s) => sum + s.ms, 0)
}

export function trackById(id: string): Track | undefined {
  return getTrack(id)
}
