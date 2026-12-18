import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray
} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Store } from './store'
import { MediaServer } from './mediaServer'
import { scanLibrary } from './scanner'
import {
  searchOnline,
  resolveOnline,
  importOnlinePlaylist,
  onlineDownloadOptions,
  resolveOnlineDownload,
  onlineSourceHeaders
} from './online'
import {
  accountPlaylists,
  clearAccount,
  getAuthState,
  pollAuth,
  startAuth
} from './auth'
import { applyMigration, exportMigration, readMigration, suggestedBackupName } from './migrate'
import type {
  AppData,
  Bootstrap,
  MigrationExportResult,
  MigrationImportResult,
  ScanProgress,
  ScanResult,
  LyricsPayload,
  LyricsSyncPayload,
  AccountPlaylistSummary,
  AuthQrPoll,
  AuthQrStart,
  AuthSource,
  AuthState,
  OnlinePlaylistImport,
  OnlineResolved,
  OnlineSearchResponse,
  OnlineSource,
  OnlineTrack,
  OnlineDownloadOption,
  OnlineDownloadResult,
  SavedStatePatch,
  TrackStats
} from '../shared/types'

const argv = process.argv.slice(1)
function argValue(name: string): string | undefined {
  const prefix = `--${name}=`
  const hit = argv.find((a) => a.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : undefined
}

const userDataOverride = argValue('user-data')
if (userDataOverride) app.setPath('userData', userDataOverride)

const captureFile = argValue('capture')
const captureDelay = Number(argValue('capture-delay') ?? 5200)
const evalScript = argValue('eval')
const evalFile = argValue('eval-file')
const initialRoute = argValue('route') ?? ''
const scanDir = argValue('scan-dir')
const playIndexRaw = argValue('play-index')
const seekRaw = argValue('seek')
const demo = Boolean(scanDir) || Boolean(argValue('demo'))
const openLyrics = Boolean(argValue('lyrics')) || Boolean(argValue('capture-lyrics'))
const captureLyricsFile = argValue('capture-lyrics')
const backupExportFile = argValue('backup-export')
const backupImportFile = argValue('backup-import')

app.setName('CatMusic')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('enable-zero-copy')
app.commandLine.appendSwitch('js-flags', '--expose-gc')

let store: Store
let media: MediaServer
let win: BrowserWindow | null = null
let lyricsWin: BrowserWindow | null = null
let lyricsLocked = false
let lastLyricsPayload: LyricsSyncPayload | null = null
let tray: Tray | null = null
let boundsTimer: NodeJS.Timeout | null = null
let scanning = false
let lastProgress: ScanProgress | null = null

function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

async function runScan(): Promise<ScanResult> {
  if (scanning) throw new Error('scan already running')
  scanning = true
  try {
    const dirs = store.getData().library.dirs
    const result = await scanLibrary(dirs, store, {
      onProgress: (p) => {
        lastProgress = p
        send('scan:progress', p)
      }
    })
    send('library:updated', store.getData().library)
    return result
  } finally {
    scanning = false
  }
}

async function importBackupFromFile(file: string): Promise<MigrationImportResult> {
  const backup = readMigration(file)
  const existingDirs = backup.library.dirs.filter((dir) => {
    try {
      return fs.statSync(dir).isDirectory()
    } catch {
      return false
    }
  })
  if (existingDirs.length) {
    const dirs = [...new Set([...store.getData().library.dirs, ...existingDirs])]
    store.setDirs(dirs)
    try {
      await runScan()
    } catch {
      // 扫描冲突时仍继续恢复元数据，用户可稍后手动重扫。
    }
  }
  return await applyMigration(store, backup)
}

function sendLyrics(channel: string, payload: unknown): void {
  if (lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.webContents.send(channel, payload)
}

function lyricsBoundsPath(): string {
  return path.join(app.getPath('userData'), 'lyrics-window.json')
}

function readLyricsBounds(): { x: number; y: number; width: number; height: number } | null {
  try {
    const raw = JSON.parse(fs.readFileSync(lyricsBoundsPath(), 'utf8')) as {
      x?: number
      y?: number
      width?: number
      height?: number
    }
    if (typeof raw.x !== 'number' || typeof raw.y !== 'number') return null
    return {
      x: Math.round(raw.x),
      y: Math.round(raw.y),
      width: Math.max(620, Math.round(raw.width ?? 860)),
      height: Math.max(150, Math.round(raw.height ?? 196))
    }
  } catch {
    return null
  }
}

function saveLyricsBounds(): void {
  if (!lyricsWin || lyricsWin.isDestroyed()) return
  const bounds = lyricsWin.getBounds()
  void fsp.writeFile(lyricsBoundsPath(), JSON.stringify(bounds), 'utf8').catch(() => undefined)
}

function notifyLyricsVisibility(): void {
  const visible = Boolean(lyricsWin && !lyricsWin.isDestroyed() && lyricsWin.isVisible())
  send('lyrics:visibility', visible)
  refreshTray()
}

function applyLyricsLock(locked: boolean): boolean {
  lyricsLocked = Boolean(locked)
  if (lyricsWin && !lyricsWin.isDestroyed()) {
    lyricsWin.setIgnoreMouseEvents(lyricsLocked, { forward: true })
    sendLyrics('lyrics:lock', lyricsLocked)
  }
  refreshTray()
  return lyricsLocked
}

async function createLyricsWindow(): Promise<BrowserWindow> {
  if (lyricsWin && !lyricsWin.isDestroyed()) return lyricsWin
  const saved = readLyricsBounds()
  const workArea = screen.getPrimaryDisplay().workArea
  const width = saved?.width ?? 860
  const height = saved?.height ?? 196
  let x = saved?.x ?? Math.round(workArea.x + (workArea.width - width) / 2)
  let y = saved?.y ?? Math.round(workArea.y + workArea.height - height - 96)
  const target = screen.getDisplayNearestPoint({ x, y }).workArea
  x = Math.min(Math.max(x, target.x - 20), target.x + target.width - width + 20)
  y = Math.min(Math.max(y, target.y - 10), target.y + target.height - height + 10)

  lyricsWin = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 620,
    minHeight: 150,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: true,
      backgroundThrottling: true
    }
  })
  lyricsWin.setAlwaysOnTop(true, 'screen-saver')
  lyricsWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  lyricsWin.setIgnoreMouseEvents(lyricsLocked, { forward: true })

  lyricsWin.once('ready-to-show', () => {
    lyricsWin?.showInactive()
    sendLyrics('lyrics:state', lastLyricsPayload)
    sendLyrics('lyrics:lock', lyricsLocked)
    notifyLyricsVisibility()
  })
  lyricsWin.on('moved', () => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => {
      boundsTimer = null
      saveLyricsBounds()
    }, 500)
  })
  lyricsWin.on('resize', () => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => {
      boundsTimer = null
      saveLyricsBounds()
    }, 500)
  })
  lyricsWin.on('show', notifyLyricsVisibility)
  lyricsWin.on('hide', notifyLyricsVisibility)
  lyricsWin.on('closed', () => {
    lyricsWin = null
    notifyLyricsVisibility()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const hash = '/desktop-lyrics'
  if (devUrl) {
    await lyricsWin.loadURL(`${devUrl}#${hash}`)
  } else {
    await lyricsWin.loadFile(path.join(__dirname, '../renderer/index.html'), { hash })
  }
  return lyricsWin
}

async function toggleDesktopLyrics(): Promise<boolean> {
  const target = await createLyricsWindow()
  if (target.isVisible()) {
    target.hide()
    return false
  }
  target.showInactive()
  notifyLyricsVisibility()
  return true
}

function iconPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(app.getAppPath(), 'build', 'icon.png')
}

function refreshTray(): void {
  if (!tray) return
  const visible = Boolean(lyricsWin && !lyricsWin.isDestroyed() && lyricsWin.isVisible())
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: '显示 Cat Music',
        click: () => {
          win?.show()
          win?.focus()
        }
      },
      { type: 'separator' },
      {
        label: '桌面歌词',
        type: 'checkbox',
        checked: visible,
        click: () => void toggleDesktopLyrics()
      },
      {
        label: '锁定桌面歌词',
        type: 'checkbox',
        checked: lyricsLocked,
        enabled: visible,
        click: () => {
          applyLyricsLock(!lyricsLocked)
        }
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => app.quit()
      }
    ])
  )
}

function createTray(): void {
  try {
    const image = nativeImage.createFromPath(iconPath())
    if (image.isEmpty()) return
    tray = new Tray(image.resize({ width: 16, height: 16 }))
    tray.setToolTip('Cat Music')
    tray.on('click', () => {
      win?.show()
      win?.focus()
    })
    refreshTray()
  } catch {
    tray = null
  }
}

async function captureLyrics(file: string): Promise<void> {
  if (!lyricsWin || lyricsWin.isDestroyed()) return
  try {
    const image = await lyricsWin.webContents.capturePage()
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, image.toPNG())
    console.log(`[capture] saved ${file}`)
  } catch (err) {
    console.error('[capture] lyrics failed', err)
  }
}

function registerIpc(): void {
  ipcMain.handle('app:bootstrap', (): Bootstrap => {
    const data = store.getData()
    if (scanDir && data.library.dirs.length === 0) data.library.dirs = [scanDir]
    return {
      data,
      mediaBase: media.base,
      version: app.getVersion(),
      platform: process.platform,
      demo,
      debug: {
        playIndex: playIndexRaw ? Number(playIndexRaw) : null,
        seekSeconds: seekRaw ? Number(seekRaw) : null,
        lastProgress
      }
    }
  })

  ipcMain.handle('state:patch', (_e, patch: SavedStatePatch) => {
    store.patch(patch ?? {})
    return true
  })

  ipcMain.handle('library:scan', async (): Promise<ScanResult> => {
    return await runScan()
  })

  ipcMain.handle('library:choose-folder', async () => {
    if (!win) return { canceled: true }
    const result = await dialog.showOpenDialog(win, {
      title: '选择音乐文件夹',
      properties: ['openDirectory', 'multiSelections'],
      buttonLabel: '添加到音乐馆'
    })
    if (result.canceled || result.filePaths.length === 0) return { canceled: true }
    const dirs = [...new Set([...store.getData().library.dirs, ...result.filePaths])]
    store.setDirs(dirs)
    return { canceled: false, dirs }
  })

  ipcMain.handle('library:remove-folder', (_e, dir: string) => {
    const dirs = store.getData().library.dirs.filter((d) => d !== dir)
    store.setDirs(dirs)
    return dirs
  })

  ipcMain.handle('library:reveal', (_e, trackId: string) => {
    const track = store.getTrackMap().get(trackId)
    if (track) shell.showItemInFolder(track.path)
  })

  ipcMain.handle(
    'online:search',
    async (_e, keyword: string, sources?: OnlineSource[]): Promise<OnlineSearchResponse> => {
      const allowed: OnlineSource[] = ['qq', 'netease', 'migu', 'kuwo', 'kugou']
      const selected = Array.isArray(sources)
        ? allowed.filter((source) => sources.includes(source))
        : undefined
      return await searchOnline(String(keyword ?? ''), selected)
    }
  )

  ipcMain.handle(
    'online:playlist',
    async (_e, source: 'qq' | 'netease', input: string): Promise<OnlinePlaylistImport> => {
      if (source !== 'qq' && source !== 'netease') throw new Error('只支持 QQ 音乐和网易云歌单')
      return await importOnlinePlaylist(source, String(input ?? ''))
    }
  )

  ipcMain.handle('auth:state', (): AuthState => getAuthState())

  ipcMain.handle('auth:start', async (_e, source: AuthSource): Promise<AuthQrStart> => {
    if (source !== 'qq' && source !== 'netease') throw new Error('只支持网易云和 QQ 音乐登录')
    return await startAuth(source)
  })

  ipcMain.handle(
    'auth:poll',
    async (_e, source: AuthSource, sessionId: string): Promise<AuthQrPoll> => {
      if (source !== 'qq' && source !== 'netease') throw new Error('只支持网易云和 QQ 音乐登录')
      return await pollAuth(source, String(sessionId ?? ''))
    }
  )

  ipcMain.handle('auth:logout', (_e, source: AuthSource): AuthState => {
    if (source === 'qq' || source === 'netease') clearAccount(source)
    return getAuthState()
  })

  ipcMain.handle(
    'auth:playlists',
    async (_e, source: AuthSource): Promise<AccountPlaylistSummary[]> => {
      if (source !== 'qq' && source !== 'netease') throw new Error('只支持网易云和 QQ 音乐')
      return await accountPlaylists(source)
    }
  )

  ipcMain.handle('online:resolve', async (_e, track: OnlineTrack): Promise<OnlineResolved> => {
    const resolved = await resolveOnline(track)
    media.registerOnline(`online-${track.source}-${track.id}`, resolved.url, track.source)
    return resolved
  })

  ipcMain.handle(
    'online:download-options',
    async (_e, track: OnlineTrack): Promise<OnlineDownloadOption[]> => {
      return await onlineDownloadOptions(track)
    }
  )

  ipcMain.handle(
    'online:download',
    async (_e, track: OnlineTrack, optionId?: string): Promise<OnlineDownloadResult> => {
      const candidate = await resolveOnlineDownload(track, optionId)
      const option = candidate.option
      const dir = argValue('download-dir') ?? path.join(app.getPath('music'), 'CatMusic')
      await fsp.mkdir(dir, { recursive: true })
      const sourceName: Record<OnlineSource, string> = {
        qq: 'QQ音乐',
        netease: '网易云',
        migu: '咪咕',
        kuwo: '酷我',
        kugou: '酷狗'
      }
      const base = `${track.artist} - ${track.title}`
        .replace(/[\\/:*?"<>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120)
      const baseName = base || track.id
      const target = path.join(dir, `${baseName}.${option.ext}`)
      const metaFile = target.replace(/\.[^.]+$/, '.catmusic.json')
      let output = target
      let skipped = false
      const existingSize = await fsp
        .stat(output)
        .then((stat) => (stat.isFile() ? stat.size : null))
        .catch(() => null)
      if (existingSize !== null) {
        let existingMeta: any = null
        try {
          existingMeta = JSON.parse(await fsp.readFile(metaFile, 'utf8'))
        } catch {
          // 旧版下载没有音质信息，按不同文件处理
        }
        if (
          existingMeta?.source === track.source &&
          String(existingMeta?.sourceId ?? '') === track.id &&
          existingMeta?.qualityId === option.id
        ) {
          skipped = true
          return {
            path: output,
            dir,
            title: track.title,
            skipped,
            quality: option.label,
            qualityId: option.id,
            ext: option.ext,
            size: existingSize
          }
        }
        const taggedBase = `${base} (${sourceName[track.source]} ${option.label})`
          .replace(/[\\/:*?"<>|]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 140)
        output = path.join(dir, `${taggedBase || `${track.id} (${option.id})`}.${option.ext}`)
        let suffix = 2
        while (
          await fsp
            .stat(output)
            .then(() => true)
            .catch(() => false)
        ) {
          output = path.join(dir, `${taggedBase} ${suffix}.${option.ext}`)
          suffix += 1
        }
      }

      const temp = `${output}.part`
      try {
        const res = await fetch(candidate.url, {
          headers: onlineSourceHeaders(track.source),
          signal: AbortSignal.timeout(10 * 60 * 1000)
        })
        if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`)
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
        if (/text\/|json|xml|html|mpegurl/.test(contentType)) {
          throw new Error('音源返回的不是音频文件，换一个音质或版本试试。')
        }
        if (!res.body) throw new Error('音源没有返回音频内容，换一个版本试试。')
        await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(temp))
        const stat = await fsp.stat(temp)
        if (stat.size < 1024) throw new Error('下载到的音频内容为空，换一个音质或版本试试。')
        await fsp.rename(temp, output)
        if (candidate.lrc.trim()) {
          await fsp.writeFile(output.replace(/\.[^.]+$/, '.lrc'), candidate.lrc, 'utf8')
        }
        await fsp.writeFile(
          output.replace(/\.[^.]+$/, '.catmusic.json'),
          JSON.stringify(
            {
              title: track.title,
              artist: track.artist,
              album: track.album || '未知专辑',
              albumArtist: track.artist,
              source: track.source,
              sourceId: track.id,
              quality: option.label,
              qualityId: option.id,
              ext: option.ext,
              bytes: stat.size,
              bitrate: option.bitrate
            },
            null,
            2
          ),
          'utf8'
        )
        if (track.cover) {
          try {
            const image = await fetch(track.cover, {
              headers: onlineSourceHeaders(track.source),
              signal: AbortSignal.timeout(15000)
            })
            if (image.ok) {
              const bytes = Buffer.from(await image.arrayBuffer())
              if (bytes.length > 1024) {
                await fsp.writeFile(output.replace(/\.[^.]+$/, '.jpg'), bytes)
              }
            }
          } catch {
            // 封面失败不影响下载
          }
        }
        const dirs = store.getData().library.dirs
        if (!dirs.includes(dir)) store.setDirs([...dirs, dir])
        try {
          await runScan()
        } catch {
          // 下载已完成；若此刻已有扫描在跑，下一次扫描会自动收录。
        }
        return {
          path: output,
          dir,
          title: track.title,
          skipped: false,
          quality: option.label,
          qualityId: option.id,
          ext: option.ext,
          size: stat.size
        }
      } catch (error) {
        await fsp.rm(temp, { force: true }).catch(() => undefined)
        throw error
      }
    }
  )

  ipcMain.handle('online:save-lyrics', async (_e, id: string, lrc: string): Promise<boolean> => {
    const safe = String(id).replace(/[^a-z0-9-]/gi, '')
    if (!safe || !lrc.trim()) return false
    await fsp.writeFile(path.join(store.lyricsDir, `${safe}.lrc`), lrc, 'utf8')
    await fsp.writeFile(path.join(store.lyricsDir, `${safe}.source`), 'online', 'utf8')
    return true
  })

  ipcMain.handle('lyrics:get', async (_e, trackId: string): Promise<LyricsPayload | null> => {
    const file = path.join(store.lyricsDir, `${trackId}.lrc`)
    try {
      const raw = await fsp.readFile(file, 'utf8')
      if (!raw.trim()) return null
      let source: 'embedded' | 'sidecar' | 'online' = 'embedded'
      try {
        const marker = await fsp.readFile(path.join(store.lyricsDir, `${trackId}.source`), 'utf8')
        const value = marker.trim()
        if (value === 'sidecar') source = 'sidecar'
        else if (value === 'online') source = 'online'
      } catch {
        /* older scans have no marker */
      }
      return { raw, source }
    } catch {
      return null
    }
  })

  ipcMain.handle('app:open-external', (_e, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) void shell.openExternal(url)
  })

  ipcMain.handle('app:version', () => app.getVersion())

  ipcMain.on('window:minimize', () => win?.minimize())
  ipcMain.on('window:toggle-maximize', () => {
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', () => win?.close())
  ipcMain.on('window:set-fullscreen', (_e, value: boolean) => win?.setFullScreen(Boolean(value)))
  ipcMain.on('window:toggle-fullscreen', () => win?.setFullScreen(!win?.isFullScreen()))

  ipcMain.handle('window:is-maximized', () => win?.isMaximized() ?? false)

  ipcMain.handle('background:get', async () => {
    try {
      const buf = await fsp.readFile(path.join(app.getPath('userData'), 'background.jpg'))
      return `data:image/jpeg;base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  })
  ipcMain.handle('background:choose', async () => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: '选择主界面背景',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const image = nativeImage.createFromPath(result.filePaths[0])
    if (image.isEmpty()) return null
    const size = image.getSize()
    const scale = Math.min(1, 2560 / size.width, 1600 / size.height)
    const resized = scale < 1 ? image.resize({ width: Math.round(size.width * scale) }) : image
    const jpeg = resized.toJPEG(88)
    await fsp.writeFile(path.join(app.getPath('userData'), 'background.jpg'), jpeg)
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`
  })
  ipcMain.handle('background:clear', async () => {
    try {
      await fsp.unlink(path.join(app.getPath('userData'), 'background.jpg'))
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('migration:export', async (): Promise<MigrationExportResult | null> => {
    if (!win) return null
    const result = await dialog.showSaveDialog(win, {
      title: '导出换机备份',
      defaultPath: path.join(app.getPath('documents'), suggestedBackupName()),
      filters: [{ name: 'CatMusic 备份', extensions: ['zip'] }],
      buttonLabel: '导出备份'
    })
    if (result.canceled || !result.filePath) return null
    return await exportMigration(result.filePath, store)
  })

  ipcMain.handle('migration:import', async (): Promise<MigrationImportResult | null> => {
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: '选择 CatMusic 备份',
      properties: ['openFile'],
      filters: [{ name: 'CatMusic 备份', extensions: ['zip'] }],
      buttonLabel: '导入备份'
    })
    if (result.canceled || !result.filePaths[0]) return null
    return await importBackupFromFile(result.filePaths[0])
  })

  ipcMain.handle('lyrics:visible', () =>
    Boolean(lyricsWin && !lyricsWin.isDestroyed() && lyricsWin.isVisible())
  )
  ipcMain.handle('lyrics:toggle', async () => await toggleDesktopLyrics())
  ipcMain.handle('lyrics:set-lock', (_e, locked: boolean) => applyLyricsLock(Boolean(locked)))
  ipcMain.handle('lyrics:state', () => ({ payload: lastLyricsPayload, locked: lyricsLocked }))
  ipcMain.on('lyrics:sync', (_e, payload: LyricsSyncPayload) => {
    lastLyricsPayload = payload
    sendLyrics('lyrics:state', payload)
  })
  ipcMain.on('lyrics:close', () => {
    lyricsWin?.hide()
  })

  ipcMain.handle('capture:save', async (_e, dataUrl: string, file: string) => {
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '')
    await fsp.writeFile(file, Buffer.from(base64, 'base64'))
    return true
  })
}

function seedDemo(): void {
  const data = store.getData()
  if (Object.keys(data.stats).length > 0) return
  const tracks = data.library.tracks
  if (tracks.length === 0) return
  const now = Date.now()
  const stats: Record<string, TrackStats> = {}
  tracks.forEach((track, i) => {
    const plays = 6 + ((i * 7) % 23)
    stats[track.id] = {
      plays,
      ms: Math.round(track.duration * 1000 * plays * 0.86),
      lastPlayed: now - i * 1_800_000 - 60_000
    }
  })
  const pick = (index: number): string | null => tracks[index]?.id ?? null
  const favorites = [pick(3), pick(6), pick(8), pick(10), pick(12)].filter((id): id is string => Boolean(id))
  const recent = tracks
    .slice(4, 10)
    .map((track, i) => ({ trackId: track.id, at: now - i * 2_400_000 }))
  const playlists = [
    {
      id: 'demo-night-drive',
      name: '深夜驾驶',
      description: '霓虹、晚风与合成器。',
      trackIds: [pick(3), pick(8), pick(11), pick(13)].filter((id): id is string => Boolean(id)),
      createdAt: now - 86_400_000 * 3,
      updatedAt: now - 3_600_000
    },
    {
      id: 'demo-rainy-rnb',
      name: '雨天 R&B',
      description: '适合窗边发呆的低饱和声场。',
      trackIds: [pick(0), pick(2), pick(6), pick(10)].filter((id): id is string => Boolean(id)),
      createdAt: now - 86_400_000 * 9,
      updatedAt: now - 86_400_000
    }
  ]
  const history: Record<string, number> = {}
  const pattern = [1.4, 2.6, 0.7, 3.8, 1.1, 2.2, 1.7]
  pattern.forEach((hours, offset) => {
    const date = new Date(now - (pattern.length - 1 - offset) * 86_400_000)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    history[key] = Math.round(hours * 3_600_000)
  })
  store.patch({ stats, favorites, recent, playlists, history })
}

async function createWindow(): Promise<void> {
  win = new BrowserWindow({
    width: Number(argValue('window-width') ?? 1440),
    height: Number(argValue('window-height') ?? 900),
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: '#0a0b0e',
    frame: false,
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: true,
      backgroundThrottling: false
    }
  })

  win.once('ready-to-show', () => {
    win?.show()
  })
  win.webContents.once('did-finish-load', () => {
    if (!captureFile) return
    setTimeout(() => {
      void (async () => {
        if (evalScript || evalFile) {
          try {
            const script = evalFile ? fs.readFileSync(evalFile, 'utf8') : evalScript
            if (script) await win?.webContents.executeJavaScript(script, true)
          } catch (err) {
            console.error('[capture] eval failed', err)
          }
          await new Promise((resolve) => setTimeout(resolve, 1200))
        }
        if (captureFile) await captureAndQuit(captureFile)      })()
    }, captureDelay)
  })

  win.webContents.once('did-finish-load', () => {
    send('window:minimized', win?.isMinimized() ?? false)
  })
  win.on('minimize', () => send('window:minimized', true))
  win.on('restore', () => send('window:minimized', false))
  win.on('maximize', () => send('window:maximized', true))
  win.on('unmaximize', () => send('window:maximized', false))
  win.on('closed', () => {
    win = null
    if (lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.destroy()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    await win.loadURL(initialRoute ? `${devUrl}#${initialRoute}` : devUrl)
  } else {
    await win.loadFile(path.join(__dirname, '../renderer/index.html'), {
      hash: initialRoute || undefined
    })
  }
}

async function captureAndQuit(file: string): Promise<void> {
  if (!win) return
  try {
    const image = await win.webContents.capturePage()
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, image.toPNG())
    console.log(`[capture] saved ${file}`)
  } catch (err) {
    console.error('[capture] failed', err)
  } finally {
    if (captureLyricsFile) await captureLyrics(captureLyricsFile)
    app.quit()
  }
}

app.whenReady().then(async () => {
  store = new Store()
  media = new MediaServer(store)
  await media.start()
  registerIpc()

  if (scanDir) {
    const data = store.getData()
    if (!data.library.dirs.includes(scanDir)) store.setDirs([...data.library.dirs, scanDir])
    if (data.library.tracks.length === 0 || argValue('rescan') === '1') {
      try {
        await runScan()
      } catch (err) {
        console.error('[scan] initial failed', err)
      }
    }
    seedDemo()
  }

  if (backupImportFile) {
    try {
      const result = await importBackupFromFile(backupImportFile)
      console.log(`[migration] imported ${JSON.stringify(result)}`)
    } catch (err) {
      console.error('[migration] import failed', err)
      app.exit(1)
      return
    }
  }

  if (backupExportFile) {
    try {
      const result = await exportMigration(backupExportFile, store)
      console.log(`[migration] exported ${JSON.stringify(result)}`)
      app.quit()
    } catch (err) {
      console.error('[migration] export failed', err)
      app.exit(1)
    }
    return
  }

  await createWindow()
  if (openLyrics) await createLyricsWindow()
  createTray()
  globalShortcut.register('CommandOrControl+Shift+L', () => {
    if (lyricsWin && !lyricsWin.isDestroyed()) applyLyricsLock(!lyricsLocked)
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', () => {
  globalShortcut.unregisterAll()
  tray?.destroy()
  tray = null
  void store?.close()
  void media?.stop()
})

// Keep a reference to silence unused import warnings for fs.
void fs
