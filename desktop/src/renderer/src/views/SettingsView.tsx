import { useEffect, useState } from 'react'
import { useLibrary } from '../state/library'
import { useUI } from '../state/ui'
import { Icon, LogoMark } from '../components/Icon'
import { formatHours } from '../lib/format'

const ACCENTS = [
  { value: '#d9ff57', label: '柠檬' },
  { value: '#b9c7ff', label: '雾蓝' },
  { value: '#9fe8cf', label: '薄荷' },
  { value: '#ff9db2', label: '玫瑰' }
]

const BACKGROUNDS = [
  { value: 'deep', label: '深空', preview: 'linear-gradient(135deg,#181c26,#08090c)' },
  { value: 'aurora', label: '极光', preview: 'linear-gradient(135deg,#d9ff57,#54c6ff 48%,#7e60ff)' },
  { value: 'dusk', label: '暮色', preview: 'linear-gradient(135deg,#ff9db2,#a06cff 52%,#ffb27a)' }
] as const

const LYRIC_STYLES = [
  { value: 'glass', label: '玻璃' },
  { value: 'plain', label: '透明' },
  { value: 'neon', label: '霓虹' },
  { value: 'card', label: '卡片' }
] as const

const LYRIC_COLORS = ['accent', '#ffffff', '#9fe8cf', '#ff9db2']

const ONLINE_SOURCES = [
  { value: 'qq', label: 'QQ 音乐', description: '曲库最全，无损与高码率较多' },
  { value: 'netease', label: '网易云音乐', description: '华语、欧美与独立音乐覆盖好' },
  { value: 'migu', label: '咪咕音乐', description: '正版曲库，部分歌曲可直接试听' },
  { value: 'kuwo', label: '酷我音乐', description: '老歌、现场与翻唱版本较多' },
  { value: 'kugou', label: '酷狗音乐', description: '免费曲较多，适合找冷门版本' }
] as const

export function SettingsView(): JSX.Element {
  const dirs = useLibrary((s) => s.dirs)
  const tracks = useLibrary((s) => s.tracks)
  const scannedAt = useLibrary((s) => s.scannedAt)
  const scanning = useLibrary((s) => s.scanning)
  const lastScan = useLibrary((s) => s.lastScan)
  const settings = useLibrary((s) => s.settings)
  const update = useLibrary((s) => s.updateSettings)
  const showToast = useLibrary((s) => s.showToast)
  const stats = useLibrary((s) => s.stats)
  const favorites = useLibrary((s) => s.favorites)
  const playlists = useLibrary((s) => s.playlists)
  const openConfirm = useUI((s) => s.openConfirm)
  const [version, setVersion] = useState('')
  const [migrationBusy, setMigrationBusy] = useState<'export' | 'import' | null>(null)
  const [migrationNote, setMigrationNote] = useState('')

  useEffect(() => {
    void window.catmusic.version().then(setVersion)
  }, [])

  const exportBackup = async (): Promise<void> => {
    setMigrationBusy('export')
    try {
      const result = await window.catmusic.exportMigration()
      if (!result) return
      const size = result.bytes > 1024 * 1024 ? `${(result.bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(result.bytes / 1024))} KB`
      setMigrationNote(`已导出 ${result.tracks} 首歌曲、${result.playlists} 个歌单的备份 · ${size}`)
      useLibrary.getState().showToast('备份已导出', 'success')
    } catch (err) {
      useLibrary.getState().showToast(`导出失败：${(err as Error).message}`, 'error')
    } finally {
      setMigrationBusy(null)
    }
  }

  const runImport = async (): Promise<void> => {
    setMigrationBusy('import')
    try {
      const result = await window.catmusic.importMigration()
      if (!result) return
      await useLibrary.getState().refresh()
      const image = await window.catmusic.getBackground()
      useLibrary.getState().setBackgroundImage(image)
      const parts = [`已恢复 ${result.tracks} 首歌曲`, `${result.playlists} 个歌单`, `${result.favorites} 首喜欢`]
      if (result.lyrics) parts.push(`${result.lyrics} 份歌词`)
      if (result.hasBackground) parts.push('自定义背景')
      setMigrationNote(parts.join(' · '))
      if (result.warnings.length) setMigrationNote((note) => `${note}。${result.warnings.join('；')}`)
      useLibrary.getState().showToast('备份已导入', 'success')
    } catch (err) {
      useLibrary.getState().showToast(`导入失败：${(err as Error).message}`, 'error')
    } finally {
      setMigrationBusy(null)
    }
  }

  const confirmImport = (): void => {
    openConfirm({
      title: '导入这份备份？',
      message: '会替换当前的收藏、歌单、播放统计和设置。音频文件不会被删除，未被当前曲库匹配到的歌曲统计会跳过。',
      confirmLabel: '导入并替换',
      danger: true,
      onConfirm: () => void runImport()
    })
  }

  const totalMs = Object.values(stats).reduce((sum, s) => sum + s.ms, 0)
  const backgroundImage = useLibrary((s) => s.backgroundImage)

  const pickBackground = async (): Promise<void> => {
    const image = await window.catmusic.chooseBackground()
    if (!image) return
    useLibrary.getState().setBackgroundImage(image)
    update({ homeBackground: 'custom' })
  }

  const toggleOnlineSource = (
    source: (typeof ONLINE_SOURCES)[number]['value'],
    on: boolean
  ): void => {
    if (!on && settings.onlineSources.length <= 1) {
      showToast('至少保留一个在线音源', 'error')
      return
    }
    const onlineSources = ONLINE_SOURCES.filter((item) =>
      item.value === source ? on : settings.onlineSources.includes(item.value)
    ).map((item) => item.value)
    update({ onlineSources })
  }

  return (
    <div className="view settings-view">
      <header className="view-head">
        <div>
          <span className="eyebrow">偏好</span>
          <h1>设置</h1>
          <p className="view-sub">音乐馆、外观与关于</p>
        </div>
      </header>

      <section className="settings-section">
        <div className="settings-title">
          <h2>音乐库</h2>
          <span>{tracks.length} 首歌曲</span>
        </div>
        <div className="settings-card">
          {dirs.length === 0 ? (
            <p className="settings-empty">还没有添加音乐文件夹。</p>
          ) : (
            dirs.map((dir) => (
              <div key={dir} className="folder-row">
                <span className="folder-icon">
                  <Icon name="folder" size={16} />
                </span>
                <span className="folder-path" title={dir}>
                  {dir}
                </span>
                <button
                  className="btn tiny ghost"
                  onClick={() =>
                    openConfirm({
                      title: '移除这个文件夹？',
                      message: '只会从音乐馆移除，不会删除硬盘上的文件。',
                      confirmLabel: '移除',
                      danger: true,
                      onConfirm: () => void useLibrary.getState().removeFolder(dir)
                    })
                  }
                >
                  移除
                </button>
              </div>
            ))
          )}
          <div className="settings-actions">
            <button className="btn" onClick={() => void useLibrary.getState().addFolder()}>
              <Icon name="plus" size={15} />
              添加文件夹
            </button>
            <button
              className="btn ghost"
              disabled={scanning || dirs.length === 0}
              onClick={() => void useLibrary.getState().scan()}
            >
              <Icon name="refresh" size={15} />
              {scanning ? '扫描中…' : '重新扫描'}
            </button>
          </div>
          <p className="settings-note">
            {scannedAt
              ? `上次扫描：${new Date(scannedAt).toLocaleString('zh-CN')}${
                  lastScan
                    ? ` · 新增 ${lastScan.added} / 更新 ${lastScan.updated} / 移除 ${lastScan.removed}`
                    : ''
                }`
              : '支持 MP3、FLAC、M4A、WAV、OGG、APE 等格式，自动读取内嵌封面与歌词。'}
          </p>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-title">
          <h2>在线音源</h2>
          <span>{settings.onlineSources.length} / {ONLINE_SOURCES.length} 已启用</span>
        </div>
        <div className="settings-card">
          {ONLINE_SOURCES.map((source) => (
            <Toggle
              key={source.value}
              label={source.label}
              description={source.description}
              value={settings.onlineSources.includes(source.value)}
              onChange={(value) => toggleOnlineSource(source.value, value)}
            />
          ))}
          <p className="settings-note">
            搜索时只查询勾选的平台，关掉不常用的音源可以更快返回结果。至少保留一个。
          </p>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-title">
          <h2>外观与动效</h2>
          <span>为观感服务，不在意功耗</span>
        </div>
        <div className="settings-card">
          <Toggle
            label="极光背景"
            description="播放页根据封面色实时渲染流动的极光"
            value={settings.effects}
            onChange={(v) => update({ effects: v })}
          />
          <Toggle
            label="播放页粒子"
            description="随音乐能量漂浮的光点，也可在播放页右上角快速开关"
            value={settings.particles}
            onChange={(v) => update({ particles: v })}
          />
          <Toggle
            label="音浪"
            description="播放页显示随低音起伏的粒子星球；关闭后显示封面与细进度线"
            value={settings.waveform}
            onChange={(v) => update({ waveform: v })}
          />
          <Toggle
            label="减少动态"
            description="关闭呼吸、漂移等大幅动画，极端情况下更稳定"
            value={settings.reduceMotion}
            onChange={(v) => update({ reduceMotion: v })}
          />
          <Toggle
            label="显示歌词翻译"
            description="双语歌词优先显示中文译文"
            value={settings.lyricsTranslation}
            onChange={(v) => update({ lyricsTranslation: v })}
          />
          <div className="settings-row">
            <div className="settings-label">
              <strong>强调色</strong>
              <span>按钮、进度与高亮的颜色</span>
            </div>
            <div className="swatches">
              {ACCENTS.map((accent) => (
                <button
                  key={accent.value}
                  className={`swatch ${settings.accent === accent.value ? 'active' : ''}`}
                  style={{ background: accent.value }}
                  title={accent.label}
                  onClick={() => update({ accent: accent.value })}
                >
                  {settings.accent === accent.value ? <Icon name="check" size={12} /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>主界面背景</strong>
              <span>深空、极光、暮色，或选择一张自己的图片</span>
            </div>
            <div className="bg-choices">
              {BACKGROUNDS.map((option) => (
                <button
                  key={option.value}
                  className={`bg-choice ${settings.homeBackground === option.value ? 'active' : ''}`}
                  title={option.label}
                  onClick={() => update({ homeBackground: option.value })}
                >
                  <span className="bg-swatch" style={{ background: option.preview }} />
                  <span>{option.label}</span>
                </button>
              ))}
              <button
                className={`bg-choice ${settings.homeBackground === 'custom' ? 'active' : ''}`}
                title="选择图片"
                onClick={() => {
                  if (backgroundImage) update({ homeBackground: 'custom' })
                  else void pickBackground()
                }}
              >
                <span
                  className="bg-swatch"
                  style={
                    backgroundImage
                      ? { backgroundImage: `url("${backgroundImage}")`, backgroundSize: 'cover' }
                      : undefined
                  }
                >
                  {!backgroundImage && <Icon name="image" size={13} />}
                </span>
                <span>自定义</span>
              </button>
            </div>
          </div>
          {settings.homeBackground === 'custom' && (
            <div className="settings-row">
              <div className="settings-label">
                <strong>自定义背景</strong>
                <span>图片会压缩后保存在本机数据目录</span>
              </div>
              <div className="bg-custom-actions">
                <button className="btn tiny ghost" onClick={() => void pickBackground()}>
                  更换图片
                </button>
                <button
                  className="btn tiny ghost"
                  onClick={() => {
                    update({ homeBackground: 'deep' })
                    useLibrary.getState().setBackgroundImage(null)
                    void window.catmusic.clearBackground()
                  }}
                >
                  清除
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-title">
          <h2>播放</h2>
          <span>渐入渐出与桌面歌词</span>
        </div>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-label">
              <strong>播放渐入</strong>
              <span>从暂停恢复时，音量在设定时间内平滑升起</span>
            </div>
            <div className="fade-control">
              <input
                className="fade-range"
                type="range"
                min={0}
                max={2000}
                step={50}
                value={settings.fadeInMs}
                onChange={(event) => update({ fadeInMs: Number(event.target.value) })}
              />
              <span>{(settings.fadeInMs / 1000).toFixed(2)}s</span>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>暂停渐出</strong>
              <span>暂停时先让音量落下，再真正停住</span>
            </div>
            <div className="fade-control">
              <input
                className="fade-range"
                type="range"
                min={0}
                max={2000}
                step={50}
                value={settings.fadeOutMs}
                onChange={(event) => update({ fadeOutMs: Number(event.target.value) })}
              />
              <span>{(settings.fadeOutMs / 1000).toFixed(2)}s</span>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>桌面歌词</strong>
              <span>独立置顶悬浮窗，Ctrl + Shift + L 锁定或解锁</span>
            </div>
            <button className="btn ghost" onClick={() => void window.catmusic.toggleDesktopLyrics()}>
              显示 / 隐藏
            </button>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>歌词样式</strong>
              <span>悬浮窗的底色与描边</span>
            </div>
            <div className="pill-group">
              {LYRIC_STYLES.map((style) => (
                <button
                  key={style.value}
                  className={`pill ${settings.desktopLyricStyle === style.value ? 'active' : ''}`}
                  onClick={() => update({ desktopLyricStyle: style.value })}
                >
                  {style.label}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>歌词颜色</strong>
              <span>当前行与进度条的高亮色</span>
            </div>
            <div className="swatches">
              {LYRIC_COLORS.map((color) => (
                <button
                  key={color}
                  className={`swatch ${settings.desktopLyricColor === color ? 'active' : ''}`}
                  style={{ background: color === 'accent' ? settings.accent : color }}
                  title={color === 'accent' ? '强调色' : color}
                  onClick={() => update({ desktopLyricColor: color })}
                />
              ))}
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>歌词字号</strong>
              <span>桌面歌词当前行的文字大小</span>
            </div>
            <div className="fade-control">
              <input
                className="fade-range"
                type="range"
                min={22}
                max={42}
                step={1}
                value={settings.desktopLyricSize}
                onChange={(event) => update({ desktopLyricSize: Number(event.target.value) })}
              />
              <span>{settings.desktopLyricSize}px</span>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-label">
              <strong>歌词偏移</strong>
              <span>歌词比声音早或晚一点，范围 ±3 秒</span>
            </div>
            <div className="fade-control">
              <input
                className="fade-range"
                type="range"
                min={-3000}
                max={3000}
                step={50}
                value={settings.lyricsOffsetMs}
                onChange={(event) => update({ lyricsOffsetMs: Number(event.target.value) })}
              />
              <span>{(settings.lyricsOffsetMs / 1000).toFixed(2)}s</span>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-title">
          <h2>换机迁移</h2>
          <span>只迁移数据，不复制音频</span>
        </div>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-label">
              <strong>备份与恢复</strong>
              <span>导出歌单、收藏、统计、设置与歌词，换电脑后一键恢复</span>
            </div>
            <div className="migration-actions">
              <button
                className="btn ghost"
                disabled={migrationBusy !== null}
                onClick={() => void exportBackup()}
              >
                {migrationBusy === 'export' ? '导出中…' : '导出备份'}
              </button>
              <button
                className="btn ghost"
                disabled={migrationBusy !== null}
                onClick={confirmImport}
              >
                {migrationBusy === 'import' ? '导入中…' : '导入备份'}
              </button>
            </div>
          </div>
          {migrationNote ? <p className="settings-note migration-note">{migrationNote}</p> : null}
          <p className="settings-note">
            备份包含歌单、收藏、播放次数与时长、设置、自定义背景和已导入的歌词，不包含音频文件。换机后先添加音乐文件夹；路径不同时会按标题、歌手与时长自动匹配。
          </p>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-title">
          <h2>关于</h2>
        </div>
        <div className="settings-card about-card">
          <div className="about-brand">
            <span className="about-logo">
              <LogoMark size={46} />
            </span>
            <div>
              <strong>Cat Music</strong>
              <span>桌面版 {version ? `v${version}` : ''}</span>
            </div>
          </div>
          <div className="about-stats">
            <div>
              <strong>{favorites.length}</strong>
              <span>喜欢</span>
            </div>
            <div>
              <strong>{playlists.length}</strong>
              <span>歌单</span>
            </div>
            <div>
              <strong>{formatHours(totalMs)}</strong>
              <span>聆听</span>
            </div>
          </div>
          <p className="settings-note">
            本地优先的音乐馆。音频与封面只在本机流转，不上传任何文件。
          </p>
        </div>
      </section>
    </div>
  )
}

function Toggle({
  label,
  description,
  value,
  onChange
}: {
  label: string
  description: string
  value: boolean
  onChange: (value: boolean) => void
}): JSX.Element {
  return (
    <div className="settings-row">
      <div className="settings-label">
        <strong>{label}</strong>
        <span>{description}</span>
      </div>
      <button
        className={`switch ${value ? 'on' : ''}`}
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
      >
        <span className="switch-knob" />
      </button>
    </div>
  )
}
