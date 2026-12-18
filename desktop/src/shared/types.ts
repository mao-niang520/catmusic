export interface Track {
  id: string
  path: string
  title: string
  artist: string
  album: string
  albumArtist: string
  duration: number
  trackNo: number | null
  discNo: number | null
  year: number | null
  genre: string[]
  cover: string | null
  hasLyrics: boolean
  codec: string | null
  bitrate: number | null
  sampleRate: number | null
  size: number
  mtime: number
  addedAt: number
  online?: OnlineTrack
}

export interface Playlist {
  id: string
  name: string
  description: string
  trackIds: string[]
  createdAt: number
  updatedAt: number
}

export interface TrackStats {
  plays: number
  ms: number
  lastPlayed: number
}

export interface RecentEntry {
  trackId: string
  at: number
}

export type OnlineSource = 'qq' | 'netease' | 'migu' | 'kuwo' | 'kugou'

export interface Settings {
  volume: number
  muted: boolean
  effects: boolean
  particles: boolean
  waveform: boolean
  lyricsTranslation: boolean
  accent: string
  reduceMotion: boolean
  fadeInMs: number
  fadeOutMs: number
  homeBackground: 'deep' | 'aurora' | 'dusk' | 'custom'
  desktopLyricStyle: 'glass' | 'plain' | 'neon' | 'card'
  desktopLyricColor: string
  desktopLyricSize: number
  lyricsOffsetMs: number
  onlineSources: OnlineSource[]
}

export interface LibraryData {
  tracks: Track[]
  dirs: string[]
  scannedAt: number
}

export interface AppData {
  version: number
  library: LibraryData
  playlists: Playlist[]
  favorites: string[]
  stats: Record<string, TrackStats>
  history: Record<string, number>
  recent: RecentEntry[]
  settings: Settings
  onlineFavorites: OnlineTrack[]
  onlinePlaylists: OnlinePlaylist[]
}

export interface OnlineTrack {
  source: OnlineSource
  id: string
  title: string
  artist: string
  album: string
  duration: number
  cover: string | null
  quality: string
  vip: boolean
  mediaMid?: string | null
  sqHash?: string | null
  copyrightId?: string | null
  albumId?: string | null
  index?: number
}

export interface OnlinePlaylist {
  id: string
  name: string
  tracks: OnlineTrack[]
  createdAt: number
  updatedAt: number
  importedFrom?: 'qq' | 'netease'
  sourceId?: string
  cover?: string | null
}

export interface OnlinePlaylistImport {
  source: 'qq' | 'netease'
  sourceId: string
  name: string
  cover: string | null
  description: string
  total: number
  tracks: OnlineTrack[]
}

export interface OnlineResolved {
  id: string
  url: string
  ext: string
  quality: string
  lrc: string
}

export type AuthSource = 'qq' | 'netease'

export interface AuthAccount {
  source: AuthSource
  userId: string
  nickname: string
  avatar: string | null
  vip: boolean
}

export interface AuthState {
  accounts: AuthAccount[]
}

export interface AuthQrStart {
  source: AuthSource
  sessionId: string
  /** 网易云用 SVG；QQ 用官方二维码图片 data URL。 */
  qrImage?: string
  qrSvg?: string
  expiresAt: number
}

export type AuthQrStatus = 'waiting' | 'scanned' | 'success' | 'expired' | 'refused' | 'error'

export interface AuthQrPoll {
  status: AuthQrStatus
  message: string
  account?: AuthAccount
}

export interface AccountPlaylistSummary {
  source: AuthSource
  id: string
  name: string
  cover: string | null
  count: number
  description: string
}

export interface OnlineDownloadResult {
  path: string
  dir: string
  title: string
  skipped: boolean
  quality: string
  qualityId: string
  ext: string
  size: number
}

export interface OnlineDownloadOption {
  id: string
  label: string
  note: string
  ext: string
  size: number | null
  bitrate: number | null
}

export interface OnlineSearchResponse {
  results: OnlineTrack[]
  error?: string
}

export interface MigrationExportResult {
  path: string
  bytes: number
  tracks: number
  playlists: number
  lyrics: number
  hasBackground: boolean
}

export interface MigrationImportResult {
  tracks: number
  skipped: number
  playlists: number
  favorites: number
  lyrics: number
  hasBackground: boolean
  warnings: string[]
}

export interface ScanProgress {
  phase: 'walking' | 'parsing' | 'covers' | 'done'
  done: number
  total: number
  current: string
}

export interface ScanResult {
  added: number
  updated: number
  removed: number
  total: number
  durationMs: number
}

export interface Bootstrap {
  data: AppData
  mediaBase: string
  version: string
  platform: string
  demo: boolean
  debug: {
    playIndex: number | null
    seekSeconds: number | null
    lastProgress: ScanProgress | null
  }
}

export interface LyricsPayload {
  raw: string
  source: 'embedded' | 'sidecar' | 'online'
}

export interface SavedStatePatch {
  playlists?: Playlist[]
  favorites?: string[]
  stats?: Record<string, TrackStats>
  history?: Record<string, number>
  recent?: RecentEntry[]
  settings?: Partial<Settings>
  onlineFavorites?: OnlineTrack[]
  onlinePlaylists?: OnlinePlaylist[]
}

export interface LyricsSyncPayload {
  active: boolean
  trackId: string | null
  title: string
  artist: string
  playing: boolean
  position: number
  duration: number
  accent: string
  cover: string | null
  translation: boolean
  style: 'glass' | 'plain' | 'neon' | 'card'
  color: string
  fontSize: number
  offsetMs: number
}
