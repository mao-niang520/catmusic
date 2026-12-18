import { contextBridge, ipcRenderer, webFrame } from 'electron'
import type {
  Bootstrap,
  LibraryData,
  LyricsPayload,
  LyricsSyncPayload,
  MigrationExportResult,
  MigrationImportResult,
  AccountPlaylistSummary,
  AuthQrPoll,
  AuthQrStart,
  AuthSource,
  AuthState,
  OnlinePlaylistImport,
  OnlineDownloadOption,
  OnlineResolved,
  OnlineSearchResponse,
  OnlineSource,
  OnlineTrack,
  OnlineDownloadResult,
  SavedStatePatch,
  ScanProgress,
  ScanResult
} from '../shared/types'

const api = {
  bootstrap: (): Promise<Bootstrap> => ipcRenderer.invoke('app:bootstrap'),
  scan: (): Promise<ScanResult> => ipcRenderer.invoke('library:scan'),
  chooseFolder: (): Promise<{ canceled: boolean; dirs?: string[] }> =>
    ipcRenderer.invoke('library:choose-folder'),
  removeFolder: (dir: string): Promise<string[]> => ipcRenderer.invoke('library:remove-folder', dir),
  reveal: (trackId: string): Promise<void> => ipcRenderer.invoke('library:reveal', trackId),
  lyrics: (trackId: string): Promise<LyricsPayload | null> => ipcRenderer.invoke('lyrics:get', trackId),
  onlineSearch: (keyword: string, sources?: OnlineSource[]): Promise<OnlineSearchResponse> =>
    ipcRenderer.invoke('online:search', keyword, sources),
  importOnlinePlaylist: (source: 'qq' | 'netease', input: string): Promise<OnlinePlaylistImport> =>
    ipcRenderer.invoke('online:playlist', source, input),
  authState: (): Promise<AuthState> => ipcRenderer.invoke('auth:state'),
  startAuth: (source: AuthSource): Promise<AuthQrStart> => ipcRenderer.invoke('auth:start', source),
  pollAuth: (source: AuthSource, sessionId: string): Promise<AuthQrPoll> =>
    ipcRenderer.invoke('auth:poll', source, sessionId),
  logoutAuth: (source: AuthSource): Promise<AuthState> => ipcRenderer.invoke('auth:logout', source),
  accountPlaylists: (source: AuthSource): Promise<AccountPlaylistSummary[]> =>
    ipcRenderer.invoke('auth:playlists', source),
  onlineResolve: (track: OnlineTrack): Promise<OnlineResolved> =>
    ipcRenderer.invoke('online:resolve', track),
  downloadOptions: (track: OnlineTrack): Promise<OnlineDownloadOption[]> =>
    ipcRenderer.invoke('online:download-options', track),
  downloadOnline: (track: OnlineTrack, qualityId?: string): Promise<OnlineDownloadResult> =>
    ipcRenderer.invoke('online:download', track, qualityId),
  saveOnlineLyrics: (id: string, lrc: string): Promise<boolean> =>
    ipcRenderer.invoke('online:save-lyrics', id, lrc),
  desktopLyricsVisible: (): Promise<boolean> => ipcRenderer.invoke('lyrics:visible'),
  toggleDesktopLyrics: (): Promise<boolean> => ipcRenderer.invoke('lyrics:toggle'),
  closeDesktopLyrics: (): void => ipcRenderer.send('lyrics:close'),
  setDesktopLyricsLock: (locked: boolean): Promise<boolean> =>
    ipcRenderer.invoke('lyrics:set-lock', locked),
  desktopLyricsState: (): Promise<{ payload: LyricsSyncPayload | null; locked: boolean }> =>
    ipcRenderer.invoke('lyrics:state'),
  syncLyrics: (payload: LyricsSyncPayload): void => ipcRenderer.send('lyrics:sync', payload),
  onLyricsSync: (cb: (payload: LyricsSyncPayload) => void): (() => void) => {
    const listener = (_e: unknown, payload: LyricsSyncPayload): void => cb(payload)
    ipcRenderer.on('lyrics:state', listener)
    return () => ipcRenderer.removeListener('lyrics:state', listener)
  },
  onLyricsLock: (cb: (locked: boolean) => void): (() => void) => {
    const listener = (_e: unknown, locked: boolean): void => cb(locked)
    ipcRenderer.on('lyrics:lock', listener)
    return () => ipcRenderer.removeListener('lyrics:lock', listener)
  },
  onDesktopLyricsVisibility: (cb: (visible: boolean) => void): (() => void) => {
    const listener = (_e: unknown, visible: boolean): void => cb(visible)
    ipcRenderer.on('lyrics:visibility', listener)
    return () => ipcRenderer.removeListener('lyrics:visibility', listener)
  },
  patch: (patch: SavedStatePatch): Promise<boolean> => ipcRenderer.invoke('state:patch', patch),
  chooseBackground: (): Promise<string | null> => ipcRenderer.invoke('background:choose'),
  getBackground: (): Promise<string | null> => ipcRenderer.invoke('background:get'),
  clearBackground: (): Promise<boolean> => ipcRenderer.invoke('background:clear'),
  exportMigration: (): Promise<MigrationExportResult | null> => ipcRenderer.invoke('migration:export'),
  importMigration: (): Promise<MigrationImportResult | null> => ipcRenderer.invoke('migration:import'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:open-external', url),
  version: (): Promise<string> => ipcRenderer.invoke('app:version'),
  captureSave: (dataUrl: string, file: string): Promise<boolean> =>
    ipcRenderer.invoke('capture:save', dataUrl, file),
  releaseMemory: (): void => {
    webFrame.clearCache()
    // --expose-gc is enabled by the main process. Run it after the canvases
    // have unmounted so detached buffers and image-backed nodes can go too.
    void webFrame.executeJavaScript('globalThis.gc?.()')
  },
  window: {
    minimize: (): void => ipcRenderer.send('window:minimize'),
    toggleMaximize: (): void => ipcRenderer.send('window:toggle-maximize'),
    close: (): void => ipcRenderer.send('window:close'),
    setFullscreen: (value: boolean): void => ipcRenderer.send('window:set-fullscreen', value),
    toggleFullscreen: (): void => ipcRenderer.send('window:toggle-fullscreen'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
    onMinimized: (cb: (value: boolean) => void): (() => void) => {
      const listener = (_e: unknown, value: boolean): void => cb(value)
      ipcRenderer.on('window:minimized', listener)
      return () => ipcRenderer.removeListener('window:minimized', listener)
    },
    onMaximized: (cb: (value: boolean) => void): (() => void) => {
      const listener = (_e: unknown, value: boolean): void => cb(value)
      ipcRenderer.on('window:maximized', listener)
      return () => ipcRenderer.removeListener('window:maximized', listener)
    }
  },
  onScanProgress: (cb: (p: ScanProgress) => void): (() => void) => {
    const listener = (_e: unknown, p: ScanProgress): void => cb(p)
    ipcRenderer.on('scan:progress', listener)
    return () => ipcRenderer.removeListener('scan:progress', listener)
  },
  onLibraryUpdated: (cb: (lib: LibraryData) => void): (() => void) => {
    const listener = (_e: unknown, lib: LibraryData): void => cb(lib)
    ipcRenderer.on('library:updated', listener)
    return () => ipcRenderer.removeListener('library:updated', listener)
  }
}

export type CatMusicApi = typeof api

contextBridge.exposeInMainWorld('catmusic', api)
