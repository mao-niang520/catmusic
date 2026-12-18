import { useEffect, useMemo, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import type {
  AccountPlaylistSummary,
  AuthAccount,
  AuthSource,
  OnlinePlaylist,
  OnlineTrack
} from '@shared/types'
import { Icon } from '../components/Icon'
import { Cover } from '../components/Cover'
import { OnlineRow } from '../components/OnlineRow'
import { AuthDialog } from '../components/AuthDialog'
import { DownloadDialog } from '../components/DownloadDialog'
import { useLibrary } from '../state/library'
import { usePlayer } from '../state/player'
import { useUI } from '../state/ui'
import type { MenuItem } from '../state/ui'
import { navigate } from '../lib/router'
import { onlineKey, onlinePlaceholder, onlinePlayerId } from '../lib/online'
import { formatBytes } from '../lib/format'

const SUGGESTIONS = ['周杰伦', '告五人', 'Taylor Swift', 'SZA']

const SOURCE_LABELS: Record<OnlineTrack['source'], string> = {
  qq: 'QQ',
  netease: '网易云',
  migu: '咪咕',
  kuwo: '酷我',
  kugou: '酷狗'
}
const SOURCE_ORDER: OnlineTrack['source'][] = ['qq', 'netease', 'migu', 'kuwo', 'kugou']
const AUTH_LABELS: Record<AuthSource, string> = { netease: '网易云', qq: 'QQ 音乐' }

type Tab = 'search' | 'favorites' | 'playlists'

export function OnlineView(): JSX.Element {
  const [tab, setTab] = useState<Tab>('search')
  const [playlistId, setPlaylistId] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<OnlineTrack[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [downloadTrack, setDownloadTrack] = useState<OnlineTrack | null>(null)
  const [importing, setImporting] = useState(false)
  const [searched, setSearched] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<'all' | OnlineTrack['source']>('all')
  const [accounts, setAccounts] = useState<AuthAccount[]>([])
  const [authOpen, setAuthOpen] = useState(false)
  const [authSource, setAuthSource] = useState<AuthSource>('netease')
  const [accountLists, setAccountLists] = useState<AccountPlaylistSummary[]>([])
  const [accountListsLoading, setAccountListsLoading] = useState(false)
  const [importingAccount, setImportingAccount] = useState<string | null>(null)

  const currentId = usePlayer((s) => s.currentId)
  const onlineFavorites = useLibrary((s) => s.onlineFavorites)
  const onlinePlaylists = useLibrary((s) => s.onlinePlaylists)
  const settings = useLibrary((s) => s.settings)
  const registerOnlineTrack = useLibrary((s) => s.registerOnlineTrack)
  const registerOnlineTracks = useLibrary((s) => s.registerOnlineTracks)
  const toggleOnlineFavorite = useLibrary((s) => s.toggleOnlineFavorite)
  const createOnlinePlaylist = useLibrary((s) => s.createOnlinePlaylist)
  const renameOnlinePlaylist = useLibrary((s) => s.renameOnlinePlaylist)
  const deleteOnlinePlaylist = useLibrary((s) => s.deleteOnlinePlaylist)
  const addToOnlinePlaylist = useLibrary((s) => s.addToOnlinePlaylist)
  const removeFromOnlinePlaylist = useLibrary((s) => s.removeFromOnlinePlaylist)
  const showToast = useLibrary((s) => s.showToast)
  const openMenu = useUI((s) => s.openMenu)
  const openPrompt = useUI((s) => s.openPrompt)
  const openConfirm = useUI((s) => s.openConfirm)

  const playlist = playlistId ? onlinePlaylists.find((item) => item.id === playlistId) : undefined
  const favoriteKeys = new Set(onlineFavorites.map(onlineKey))
  const sourceCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const track of results) counts[track.source] = (counts[track.source] ?? 0) + 1
    return counts
  }, [results])
  const availableSources = SOURCE_ORDER.filter((source) => (sourceCounts[source] ?? 0) > 0)
  const enabledSources = settings.onlineSources
  const enabledLabels = SOURCE_ORDER.filter((source) => enabledSources.includes(source)).map(
    (source) => SOURCE_LABELS[source]
  )
  const visibleResults = useMemo(
    () => (sourceFilter === 'all' ? results : results.filter((track) => track.source === sourceFilter)),
    [results, sourceFilter]
  )

  useEffect(() => {
    void window.catmusic
      .authState()
      .then((state) => setAccounts(state.accounts))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (tab !== 'playlists' || accounts.length === 0) {
      setAccountLists([])
      return
    }
    let cancelled = false
    setAccountListsLoading(true)
    Promise.all(
      accounts.map((account) =>
        window.catmusic.accountPlaylists(account.source).catch(() => [] as AccountPlaylistSummary[])
      )
    )
      .then((groups) => {
        if (!cancelled) setAccountLists(groups.flat())
      })
      .finally(() => {
        if (!cancelled) setAccountListsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [tab, accounts])

  function login(source: AuthSource): void {
    setAuthSource(source)
    setAuthOpen(true)
  }

  function accountMenu(event: MouseEvent<HTMLButtonElement>, account: AuthAccount): void {
    openMenu(event.clientX, event.clientY, [
      {
        label: '重新扫码登录',
        icon: 'refresh',
        onSelect: () => login(account.source)
      },
      {
        label: `退出${AUTH_LABELS[account.source]}`,
        icon: 'close',
        danger: true,
        onSelect: () => {
          void window.catmusic.logoutAuth(account.source).then((state) => {
            setAccounts(state.accounts)
            setAccountLists([])
            showToast(`已退出${AUTH_LABELS[account.source]}`, 'info')
          })
        }
      }
    ])
  }

  async function importAccountPlaylist(item: AccountPlaylistSummary): Promise<void> {
    if (importingAccount) return
    const existing = onlinePlaylists.find(
      (playlist) => playlist.importedFrom === item.source && playlist.sourceId === item.id
    )
    if (existing) {
      setPlaylistId(existing.id)
      showToast(`打开「${existing.name}」`, 'info')
      return
    }
    setImportingAccount(`${item.source}-${item.id}`)
    try {
      const data = await window.catmusic.importOnlinePlaylist(item.source, item.id)
      const id = createOnlinePlaylist(data.name, data.tracks, {
        importedFrom: data.source,
        sourceId: data.sourceId,
        cover: data.cover
      })
      if (data.tracks.length === 0) {
        setPlaylistId(id)
        showToast(`「${data.name}」里还没有可播放的歌曲`, 'info')
        return
      }
      setPlaylistId(id)
      showToast(`已添加「${data.name}」 · ${data.tracks.length} 首，可逐首播放或保存`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入歌单失败', 'error')
    } finally {
      setImportingAccount(null)
    }
  }

  async function runSearch(value: string): Promise<void> {
    const query = value.trim()
    if (!query || loading) return
    if (settings.onlineSources.length === 0) {
      setSearched(true)
      setResults([])
      setError('还没有选择在线音源，请先到设置里勾选至少一个平台。')
      return
    }
    setKeyword(query)
    setSourceFilter('all')
    setLoading(true)
    setError('')
    setSearched(true)
    try {
      const response = await window.catmusic.onlineSearch(query, settings.onlineSources)
      setResults(response.results)
      if (response.error) setError(response.error)
      else if (response.results.length === 0) setError('没有找到相关歌曲，换个关键词试试。')
    } catch (err) {
      setError(err instanceof Error ? err.message : '搜索失败')
    } finally {
      setLoading(false)
    }
  }

  function submit(event: FormEvent): void {
    event.preventDefault()
    void runSearch(keyword)
  }

  function playOne(track: OnlineTrack): void {
    const placeholder = onlinePlaceholder(track)
    registerOnlineTrack(placeholder)
    usePlayer.getState().playTrack(placeholder.id)
    navigate('player')
  }

  function playList(tracks: OnlineTrack[], startIndex = 0): void {
    if (tracks.length === 0) return
    const placeholders = tracks.map(onlinePlaceholder)
    registerOnlineTracks(placeholders)
    usePlayer.getState().playQueue(
      placeholders.map((item) => item.id),
      startIndex
    )
    navigate('player')
  }

  function save(track: OnlineTrack): void {
    if (downloadTrack) return
    setDownloadTrack(track)
  }

  function promptCreate(tracks: OnlineTrack[]): void {
    openPrompt({
      title: '新建在线歌单',
      label: '歌单名称',
      placeholder: '例如：深夜在线',
      confirmLabel: '创建',
      onSubmit: (name) => {
        const trimmed = name.trim()
        if (!trimmed) return
        const id = createOnlinePlaylist(trimmed, tracks)
        showToast(`已创建「${trimmed}」`, 'success')
        setTab('playlists')
        setPlaylistId(id)
      }
    })
  }

  function messageOf(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err)
    return raw.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '')
  }

  async function runImport(source: 'qq' | 'netease', input: string): Promise<void> {
    const value = input.trim()
    if (!value || importing) return
    setImporting(true)
    setError('')
    try {
      const data = await window.catmusic.importOnlinePlaylist(source, value)
      const id = createOnlinePlaylist(data.name, data.tracks, {
        importedFrom: data.source,
        sourceId: data.sourceId,
        cover: data.cover
      })
      setTab('playlists')
      setPlaylistId(id)
      showToast(`已导入「${data.name}」 · ${data.tracks.length} 首`, 'success')
    } catch (err) {
      const message = messageOf(err) || '导入歌单失败'
      setError(message)
      showToast(message, 'error')
    } finally {
      setImporting(false)
    }
  }

  function promptImport(source: 'qq' | 'netease'): void {
    openPrompt({
      title: source === 'qq' ? '导入 QQ 音乐歌单' : '导入网易云歌单',
      label: '歌单链接或 ID',
      placeholder:
        source === 'qq'
          ? 'https://y.qq.com/n/ryqq/playlist/7039749142'
          : 'https://music.163.com/#/playlist?id=3778678',
      confirmLabel: '导入',
      onSubmit: (value) => {
        void runImport(source, value)
      }
    })
  }

  function importMenu(event: MouseEvent<HTMLButtonElement>): void {
    openMenu(event.clientX, event.clientY, [
      { label: '导入网易云歌单', icon: 'music', onSelect: () => promptImport('netease') },
      { label: '导入 QQ 音乐歌单', icon: 'music', onSelect: () => promptImport('qq') }
    ])
  }

  function promptRename(target: OnlinePlaylist): void {
    openPrompt({
      title: '重命名在线歌单',
      label: '歌单名称',
      initial: target.name,
      confirmLabel: '保存',
      onSubmit: (name) => {
        if (!name.trim()) return
        renameOnlinePlaylist(target.id, name)
        showToast('歌单已重命名', 'success')
      }
    })
  }

  function confirmDelete(target: OnlinePlaylist): void {
    openConfirm({
      title: '删除在线歌单',
      message: `「${target.name}」会从在线歌单中移除，收藏不受影响。`,
      confirmLabel: '删除',
      danger: true,
      onConfirm: () => {
        deleteOnlinePlaylist(target.id)
        if (playlistId === target.id) setPlaylistId(null)
      }
    })
  }

  function trackMenu(event: MouseEvent<HTMLButtonElement>, track: OnlineTrack, onRemove?: () => void): void {
    const key = onlineKey(track)
    const favorite = favoriteKeys.has(key)
    const items: MenuItem[] = [
      { label: '播放', icon: 'play', onSelect: () => playOne(track) },
      {
        label: favorite ? '取消在线收藏' : '加入在线收藏',
        icon: 'heart',
        onSelect: () => toggleOnlineFavorite(track)
      },
      { label: '选择音质下载…', icon: 'download', onSelect: () => save(track) },
      { separator: true },
      { label: '加入在线歌单', heading: true }
    ]
    if (onlinePlaylists.length === 0) {
      items.push({ label: '还没有在线歌单', disabled: true })
    } else {
      for (const target of onlinePlaylists) {
        items.push({
          label: target.name,
          onSelect: () => {
            addToOnlinePlaylist(target.id, [track])
          }
        })
      }
    }
    items.push({
      label: '新建在线歌单并加入…',
      icon: 'plus',
      onSelect: () => promptCreate([track])
    })
    if (onRemove) {
      items.push({ separator: true }, { label: '从当前歌单移除', icon: 'trash', danger: true, onSelect: onRemove })
    }
    openMenu(event.clientX, event.clientY, items)
  }

  function playlistMenu(event: MouseEvent<HTMLButtonElement>, target: OnlinePlaylist): void {
    openMenu(event.clientX, event.clientY, [
      { label: '播放全部', icon: 'play', onSelect: () => playList(target.tracks) },
      { label: '重命名', icon: 'edit', onSelect: () => promptRename(target) },
      { separator: true },
      { label: '删除歌单', icon: 'trash', danger: true, onSelect: () => confirmDelete(target) }
    ])
  }

  function renderRows(tracks: OnlineTrack[], onRemove?: (track: OnlineTrack) => void): JSX.Element {
    return (
      <div className="online-results">
        {tracks.map((track) => (
          <OnlineRow
            key={onlineKey(track)}
            track={track}
            active={currentId === onlinePlayerId(track)}
            favorite={favoriteKeys.has(onlineKey(track))}
            saving={false}
            onPlay={() => playOne(track)}
            onFavorite={() => toggleOnlineFavorite(track)}
            onSave={() => save(track)}
            onMore={(event) => trackMenu(event, track, onRemove ? () => onRemove(track) : undefined)}
            onRemove={onRemove ? () => onRemove(track) : undefined}
          />
        ))}
      </div>
    )
  }

  const accountControls = (
    <div className="online-accounts">
      {accounts.map((account) => (
        <button
          key={account.source}
          className="online-account"
          onClick={(event) => accountMenu(event, account)}
          title="账号设置"
        >
          {account.avatar ? (
            <img src={account.avatar} alt="" />
          ) : (
            <span className="online-account-fallback">{AUTH_LABELS[account.source].slice(0, 1)}</span>
          )}
          <span>{account.nickname}</span>
        </button>
      ))}
      <button
        className={`online-login ${accounts.length === 0 ? 'primary' : ''}`}
        onClick={() => login(accounts.length > 0 ? accounts[0].source : 'netease')}
      >
        <Icon name="user" size={15} />
        {accounts.length === 0 ? '登录账号' : '添加账号'}
      </button>
    </div>
  )

  return (
    <div className="view online-view">
      <header className="view-head online-head">
        <div>
          <div className="eyebrow">{enabledLabels.length ? enabledLabels.join(' · ') : '尚未选择音源'}</div>
          <h1>在线音乐</h1>
          <p className="view-sub">
            {enabledLabels.length === SOURCE_ORDER.length
              ? '五个平台一起搜，找到就能听。'
              : enabledLabels.length
                ? `正在使用 ${enabledLabels.length} 个音源，可在设置里增减。`
                : '到设置里选择要搜索的音乐平台。'}
          </p>
        </div>
        <div className="online-head-right">
          <div className="online-badge">
            <span className="dot" />
            在线试听 · 不占本地空间
          </div>
        </div>
      </header>

      <div className="online-tabs" role="tablist" aria-label="在线音乐分区">
        <button
          role="tab"
          aria-selected={tab === 'search'}
          className={tab === 'search' ? 'active' : ''}
          onClick={() => {
            setTab('search')
            setPlaylistId(null)
          }}
        >
          搜索
        </button>
        <button
          role="tab"
          aria-selected={tab === 'favorites'}
          className={tab === 'favorites' ? 'active' : ''}
          onClick={() => {
            setTab('favorites')
            setPlaylistId(null)
          }}
        >
          在线收藏
          <em>{onlineFavorites.length}</em>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'playlists'}
          className={tab === 'playlists' ? 'active' : ''}
          onClick={() => {
            setTab('playlists')
            setPlaylistId(null)
          }}
        >
          在线歌单
          <em>{onlinePlaylists.length}</em>
        </button>
      </div>

      {tab === 'search' && (
        <>
          <form className="online-search" onSubmit={submit}>
            <Icon name="search" size={18} />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索歌曲、歌手、专辑"
              spellCheck={false}
            />
            {keyword && (
              <button
                type="button"
                className="online-clear"
                onClick={() => {
                  setKeyword('')
                  setResults([])
                  setError('')
                  setSearched(false)
                }}
                aria-label="清空"
              >
                <Icon name="close" size={14} />
              </button>
            )}
            <button type="submit" className="btn btn-accent online-submit" disabled={loading}>
              {loading ? '搜索中' : '搜索'}
            </button>
          </form>

          {enabledSources.length === 0 && (
            <div className="online-source-empty">
              <div>
                <strong>还没有启用在线音源</strong>
                <span>去设置里勾选想搜索的平台，至少保留一个即可开始。</span>
              </div>
              <button className="btn" onClick={() => navigate('settings')}>
                去设置选择
              </button>
            </div>
          )}

          {!searched && (
            <div className="online-hints">
              <span>试试</span>
              {SUGGESTIONS.map((item) => (
                <button key={item} className="online-chip" onClick={() => void runSearch(item)}>
                  {item}
                </button>
              ))}
            </div>
          )}

          {error && <div className="online-error">{error}</div>}

          {loading && (
            <div className="online-skeletons">
              {Array.from({ length: 6 }).map((_, index) => (
                <div className="online-skeleton" key={index}>
                  <span className="sk-cover" />
                  <span className="sk-lines">
                    <i />
                    <i />
                  </span>
                </div>
              ))}
            </div>
          )}

          {!loading && results.length > 0 && (
            <>
              <div className="online-count">
                <span className="online-count-text">
                  {visibleResults.length} 首结果
                  <span>点击任意歌曲直接试听</span>
                </span>
                <div className="online-source-filter" role="group" aria-label="按平台筛选">
                  <button
                    className={sourceFilter === 'all' ? 'active' : ''}
                    onClick={() => setSourceFilter('all')}
                  >
                    全部 <em>{results.length}</em>
                  </button>
                  {availableSources.map((source) => (
                    <button
                      key={source}
                      className={sourceFilter === source ? 'active' : ''}
                      onClick={() => setSourceFilter(source)}
                    >
                      {SOURCE_LABELS[source]} <em>{sourceCounts[source] ?? 0}</em>
                    </button>
                  ))}
                </div>
                <button className="btn online-mini" onClick={() => playList(visibleResults)}>
                  播放全部
                </button>
              </div>
              {renderRows(visibleResults)}
            </>
          )}

          {!loading && searched && !error && results.length === 0 && (
            <div className="online-empty">
              <Icon name="globe" size={34} />
              <p>搜索 QQ、网易云、咪咕、酷我或酷狗，找到想听的歌。</p>
            </div>
          )}
        </>
      )}

      {tab === 'favorites' && (
        <section className="online-section">
          <div className="online-section-head">
            <div>
              <h2>在线收藏</h2>
              <p>{onlineFavorites.length > 0 ? `${onlineFavorites.length} 首，不下载也能随时听。` : '喜欢的在线歌曲会收在这里。'}</p>
            </div>
            <button
              className="btn btn-accent"
              onClick={() => playList(onlineFavorites)}
              disabled={onlineFavorites.length === 0}
            >
              <Icon name="play" size={15} fill />
              播放全部
            </button>
          </div>
          {onlineFavorites.length > 0 ? (
            renderRows(onlineFavorites)
          ) : (
            <div className="online-empty">
              <Icon name="heart" size={34} />
              <p>还没有在线收藏。搜索歌曲，点右侧的红心。</p>
            </div>
          )}
        </section>
      )}

      {tab === 'playlists' && !playlist && accounts.length === 0 && (
        <div className="online-login-hint">
          <span className="online-login-hint-icon">
            <Icon name="user" size={18} />
          </span>
          <div>
            <strong>登录后直接导入自己的歌单</strong>
            <p>支持网易云音乐和 QQ 音乐扫码，不会读取密码。</p>
          </div>
          <button className="btn btn-accent" onClick={() => login('netease')}>
            登录账号
          </button>
        </div>
      )}

      {tab === 'playlists' && !playlist && accounts.length > 0 && (
        <section className="online-section online-account-section">
          <div className="online-section-head">
            <div>
              <h2>我的歌单</h2>
              <p>从已登录账号读取，点一下打开歌单，可逐首播放或保存。</p>
            </div>
            <div className="online-account-actions">
              {accountControls}
              <span className="online-section-note">
                {accountListsLoading ? '正在读取…' : `${accountLists.length} 个`}
              </span>
            </div>
          </div>
          {accountListsLoading ? (
            <div className="online-empty slim">
              <span className="auth-spinner" />
            </div>
          ) : accountLists.length > 0 ? (
            <div className="online-account-grid">
              {accountLists.map((item) => {
                const key = `${item.source}-${item.id}`
                return (
                  <button
                    key={key}
                    className="online-account-card"
                    onClick={() => void importAccountPlaylist(item)}
                    disabled={importingAccount !== null}
                  >
                    <Cover cover={item.cover} size={172} radius={14} seed={item.name} />
                    <span className="online-account-card-meta">
                      <strong>{item.name}</strong>
                      <span>
                        {AUTH_LABELS[item.source]} · {item.count} 首
                      </span>
                    </span>
                    <span className="online-account-card-action">
                      {importingAccount === key ? '读取中…' : '打开'}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="online-empty slim">
              <Icon name="music" size={26} />
              <p>这个账号下没有读到公开歌单。</p>
            </div>
          )}
        </section>
      )}

      {tab === 'playlists' && !playlist && (
        <section className="online-section">
          <div className="online-section-head">
            <div>
              <h2>在线歌单</h2>
              <p>把在线歌曲分门别类，不下载也能整单播放。</p>
            </div>
            <div className="online-section-actions">
              <button className="btn" onClick={importMenu} disabled={importing}>
                <Icon name="download" size={15} />
                {importing ? '导入中…' : '导入歌单'}
              </button>
              <button className="btn" onClick={() => promptCreate([])}>
                <Icon name="plus" size={15} />
                新建歌单
              </button>
            </div>
          </div>
          <div className="online-playlist-grid">
            <button className="online-playlist-create" onClick={() => promptCreate([])}>
              <span className="online-playlist-plus">
                <Icon name="plus" size={20} />
              </span>
              <span>新建在线歌单</span>
            </button>
            {onlinePlaylists.map((item) => (
              <div
                key={item.id}
                className="online-playlist-card"
                role="button"
                tabIndex={0}
                onClick={() => setPlaylistId(item.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setPlaylistId(item.id)
                  }
                }}
              >
                <div className="online-playlist-art">
                  {item.tracks.length > 0 ? (
                    item.tracks.slice(0, 4).map((track) => (
                      <Cover
                        key={onlineKey(track)}
                        cover={track.cover}
                        size={86}
                        radius={0}
                        seed={track.title}
                      />
                    ))
                  ) : (
                    <span className="online-playlist-blank">
                      <Icon name="music" size={22} />
                    </span>
                  )}
                </div>
                <div className="online-playlist-meta">
                  <strong>{item.name}</strong>
                  <span>
                    {item.importedFrom ? `${SOURCE_LABELS[item.importedFrom]} · ` : ''}
                    {item.tracks.length} 首
                  </span>
                </div>
                <button
                  className="online-icon-btn more playlist-more"
                  aria-label="歌单更多"
                  onClick={(event) => {
                    event.stopPropagation()
                    playlistMenu(event, item)
                  }}
                >
                  <Icon name="more" size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'playlists' && playlist && (
        <section className="online-section online-playlist-detail">
          <button className="inline-link online-back" onClick={() => setPlaylistId(null)}>
            <Icon name="chevronLeft" size={14} />
            全部在线歌单
          </button>
          <div className="online-detail-head">
            <div className="online-detail-art">
              {playlist.cover || playlist.tracks.length > 0 ? (
                <Cover
                  cover={playlist.cover ?? playlist.tracks[0]?.cover}
                  size={148}
                  radius={18}
                  seed={playlist.name}
                />
              ) : (
                <span className="online-playlist-blank">
                  <Icon name="music" size={30} />
                </span>
              )}
            </div>
            <div className="online-detail-meta">
              <div className="eyebrow">
                {playlist.importedFrom ? `${SOURCE_LABELS[playlist.importedFrom]} 导入` : '在线歌单'}
              </div>
              <h2>{playlist.name}</h2>
              <p>{playlist.tracks.length} 首 · 创建于 {new Date(playlist.createdAt).toLocaleDateString('zh-CN')}</p>
              <div className="online-detail-actions">
                <button
                  className="btn btn-accent"
                  onClick={() => playList(playlist.tracks)}
                  disabled={playlist.tracks.length === 0}
                >
                  <Icon name="play" size={15} fill />
                  播放全部
                </button>
                <button className="btn" onClick={() => promptRename(playlist)}>
                  <Icon name="edit" size={15} />
                  重命名
                </button>
                <button className="btn" onClick={() => confirmDelete(playlist)}>
                  <Icon name="trash" size={15} />
                  删除
                </button>
              </div>
            </div>
          </div>
          {playlist.tracks.length > 0 ? (
            renderRows(playlist.tracks, (track) => {
              removeFromOnlinePlaylist(playlist.id, onlineKey(track))
              showToast('已从在线歌单移除')
            })
          ) : (
            <div className="online-empty">
              <Icon name="music" size={34} />
              <p>歌单还是空的。去搜索页点歌曲右侧的「⋮」，加入这个歌单。</p>
            </div>
          )}
        </section>
      )}

      <DownloadDialog
        open={Boolean(downloadTrack)}
        track={downloadTrack}
        onClose={() => setDownloadTrack(null)}
        onDone={(result, track) => {
          showToast(
            result.skipped
              ? `已经在音乐馆里了 · ${track.title} · ${result.quality} · ${formatBytes(result.size)}`
              : `已保存到音乐馆 · ${track.title} · ${result.quality} · ${formatBytes(result.size)}`,
            'success'
          )
        }}
      />

      <AuthDialog
        open={authOpen}
        source={authSource}
        onClose={() => setAuthOpen(false)}
        onSuccess={(account) => {
          setAccounts((prev) => [...prev.filter((item) => item.source !== account.source), account])
          setAuthOpen(false)
          showToast(`已登录${AUTH_LABELS[account.source]} · ${account.nickname}`, 'success')
        }}
      />
    </div>
  )
}
