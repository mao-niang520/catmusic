import type {
  OnlineDownloadOption,
  OnlinePlaylistImport,
  OnlineResolved,
  OnlineSearchResponse,
  OnlineSource,
  OnlineTrack
} from '../shared/types'
import { getAuthCookie } from './auth'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const REFERER = 'https://y.qq.com/'
const QQ_API = 'https://u.y.qq.com/cgi-bin/musicu.fcg'
const NETEASE = {
  Referer: 'https://music.163.com/',
  Origin: 'https://music.163.com'
}

const LEVELS: { level: number; label: string }[] = [
  { level: 14, label: '母带' },
  { level: 8, label: '320K' }
]

const resolveCache = new Map<string, { at: number; value: OnlineResolved }>()
const CACHE_TTL = 10 * 60 * 1000

function headers(): Record<string, string> {
  return {
    'User-Agent': UA,
    Referer: REFERER,
    Origin: REFERER.slice(0, -1),
    Accept: 'application/json, text/plain, */*'
  }
}

async function getJson(
  url: string,
  timeout = 12000,
  extra: Record<string, string> = {}
): Promise<any> {
  const res = await fetch(url, {
    headers: { ...headers(), ...extra },
    signal: AbortSignal.timeout(timeout)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as any
}

async function postJson(
  url: string,
  body: unknown,
  timeout = 14000,
  extra: Record<string, string> = {}
): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json;charset=UTF-8', ...extra },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as any
}

async function getRaw(
  url: string,
  timeout = 12000,
  extra: Record<string, string> = {}
): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { ...headers(), ...extra },
    signal: AbortSignal.timeout(timeout)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

async function getText(
  url: string,
  timeout = 12000,
  extra: Record<string, string> = {}
): Promise<string> {
  const res = await fetch(url, {
    headers: { ...headers(), ...extra },
    signal: AbortSignal.timeout(timeout)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.text()
}

function searchId(): string {
  const t = BigInt(Date.now())
  const id = (1n + (t % 20n)) * 18014398509481984n + (t % 4194304n) * 4294967296n + (t % 86400000n)
  return id.toString()
}

function bestQuality(file: any): string {
  if (!file) return ''
  if (Number(file.size_flac) > 0) return 'SQ 无损'
  if (Number(file.size_320mp3) > 0) return '320K'
  if (Number(file.size_128mp3) > 0) return '128K'
  return ''
}

function coverOf(albumMid: unknown): string | null {
  return typeof albumMid === 'string' && albumMid
    ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`
    : null
}

function mapSong(item: any): OnlineTrack {
  const singers: string[] = Array.isArray(item?.singer)
    ? item.singer.map((s: any) => String(s?.name ?? '')).filter(Boolean)
    : []
  return {
    source: 'qq',
    id: String(item?.mid ?? ''),
    title: String(item?.name ?? item?.title ?? ''),
    artist: singers.join(' / ') || '未知歌手',
    album: String(item?.album?.name ?? ''),
    duration: Number(item?.interval ?? 0) || 0,
    cover: coverOf(item?.album?.mid),
    quality: bestQuality(item?.file),
    vip: Boolean(item?.pay?.pay_play || item?.pay?.pay_down),
    mediaMid: String(item?.file?.media_mid ?? '') || null
  }
}

function mapLegacySong(item: any): OnlineTrack {
  const singers: string[] = Array.isArray(item?.singer)
    ? item.singer.map((s: any) => String(s?.name ?? '').replace(/<[^>]+>/g, '')).filter(Boolean)
    : []
  const sizeFlac = Number(item?.sizeflac ?? 0)
  const size320 = Number(item?.size320 ?? 0)
  const size128 = Number(item?.size128 ?? 0)
  return {
    source: 'qq',
    id: String(item?.songmid ?? item?.mid ?? ''),
    title: String(item?.songname ?? item?.name ?? ''),
    artist: singers.join(' / ') || '未知歌手',
    album: String(item?.albumname ?? ''),
    duration: Number(item?.interval ?? 0) || 0,
    cover: coverOf(item?.albummid),
    quality: sizeFlac > 0 ? 'SQ 无损' : size320 > 0 ? '320K' : size128 > 0 ? '128K' : '',
    vip: Boolean(item?.pay?.payplay || item?.pay?.paydownload),
    mediaMid: String(item?.media_mid ?? item?.strMediaMid ?? '') || null
  }
}

async function searchQQWeb(query: string): Promise<OnlineTrack[]> {
  const url =
    'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=20&format=json&w=' +
    encodeURIComponent(query)
  const body = await getJson(url, 6500)
  const songs: any[] = body?.data?.song?.list ?? []
  return songs.map(mapLegacySong).filter((t) => t.id && t.title)
}

async function searchQQOfficial(query: string): Promise<OnlineTrack[]> {
  const payload = {
    comm: {
      cv: 13020508,
      v: 13020508,
      QIMEI36: '6c9d3cd110abca9b16311cee10001e717614',
      ct: '19',
      tmeAppID: 'qqmusic',
      format: 'json',
      inCharset: 'utf-8',
      outCharset: 'utf-8',
      uid: '3931641530'
    },
    'music.search.SearchCgiService.DoSearchForQQMusicMobile': {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicMobile',
      param: {
        searchid: searchId(),
        query,
        search_type: 0,
        num_per_page: 20,
        page_num: 1,
        highlight: 1,
        grp: 1
      }
    }
  }
  const body = await postJson(QQ_API, payload)
  const node = body?.['music.search.SearchCgiService.DoSearchForQQMusicMobile']
  const songs: any[] = node?.data?.body?.item_song ?? node?.data?.body?.song?.list ?? []
  return songs.map(mapSong).filter((t) => t.id && t.title)
}

function mapNeteaseSong(item: any, cover: string | null): OnlineTrack {
  const artists: string[] = Array.isArray(item?.artists)
    ? item.artists.map((a: any) => String(a?.name ?? '')).filter(Boolean)
    : Array.isArray(item?.ar)
      ? item.ar.map((a: any) => String(a?.name ?? '')).filter(Boolean)
      : []
  const fee = Number(item?.fee ?? item?.privilege?.fee ?? 0)
  const millis = Number(item?.duration ?? item?.dt ?? 0)
  return {
    source: 'netease',
    id: String(item?.id ?? ''),
    title: String(item?.name ?? ''),
    artist: artists.join(' / ') || '未知歌手',
    album: String(item?.album?.name ?? item?.al?.name ?? ''),
    duration: millis > 1000 ? Math.round(millis / 1000) : Math.round(millis),
    cover,
    quality: fee === 1 || fee === 4 ? 'VIP' : '标准',
    vip: fee === 1 || fee === 4
  }
}

async function searchNetease(query: string): Promise<OnlineTrack[]> {
  const body = await getJson(
    `https://music.163.com/api/search/get?s=${encodeURIComponent(query)}&type=1&limit=20&offset=0`,
    7000,
    NETEASE
  )
  const songs: any[] = body?.result?.songs ?? []
  if (songs.length === 0) return []
  const covers = new Map<string, string>()
  try {
    const ids = songs.map((song) => Number(song?.id)).filter((id) => Number.isFinite(id) && id > 0)
    if (ids.length > 0) {
      const detail = await getJson(
        `https://music.163.com/api/song/detail?ids=${encodeURIComponent(`[${ids.join(',')}]`)}`,
        6000,
        NETEASE
      )
      for (const song of detail?.songs ?? []) {
        const pic = song?.album?.picUrl
        if (typeof pic === 'string' && pic) covers.set(String(song.id), pic)
      }
    }
  } catch {
    // 封面拿不到不影响搜索
  }
  return songs
    .map((song) => mapNeteaseSong(song, covers.get(String(song?.id)) ?? null))
    .filter((track) => track.id && track.title)
}

async function searchQQ(query: string): Promise<OnlineTrack[]> {
  let webError = ''
  try {
    const results = await searchQQWeb(query)
    if (results.length > 0) return results
  } catch (error) {
    webError = error instanceof Error ? error.message : ''
  }
  try {
    const results = await searchQQOfficial(query)
    if (results.length > 0) return results
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    if (detail) webError = webError ? `${webError} / ${detail}` : detail
  }
  if (webError) throw new Error(webError)
  return []
}

const MIGU_HEADERS = {
  'User-Agent': UA,
  Origin: 'https://h5.nf.migu.cn',
  Referer: 'https://h5.nf.migu.cn/',
  ua: 'Android_migu',
  version: '6.8.8',
  channel: '014021I',
  subchannel: '014021I'
}

function mapMiguSong(item: any): OnlineTrack {
  const rates = Array.isArray(item?.rateFormats) ? item.rateFormats : []
  const sq = rates.some((rate: any) => rate?.formatType === 'SQ')
  const hq = rates.some((rate: any) => rate?.formatType === 'HQ')
  const images = Array.isArray(item?.imgItems) ? item.imgItems : []
  const cover =
    images.find((img: any) => img?.imgSizeType === '02')?.img ??
    images.find((img: any) => img?.imgSizeType === '01')?.img ??
    null
  const vipTags = Array.isArray(item?.newRateFormats)
    ? item.newRateFormats.flatMap((rate: any) => (Array.isArray(rate?.showTagNew) ? rate.showTagNew : []))
    : []
  return {
    source: 'migu',
    id: String(item?.contentId ?? item?.id ?? ''),
    title: String(item?.name ?? ''),
    artist: Array.isArray(item?.singers)
      ? item.singers.map((singer: any) => singer?.name).filter(Boolean).join(' / ')
      : String(item?.singer ?? ''),
    album: String(item?.albums?.[0]?.name ?? ''),
    duration: Number(item?.duration ?? 0) || 0,
    cover: typeof cover === 'string' ? cover : null,
    quality: sq ? 'SQ 无损' : hq ? 'HQ 320K' : '标准',
    vip: item?.vipType === '1' || vipTags.includes('vip') || vipTags.includes('tl-vip'),
    copyrightId: item?.copyrightId ? String(item.copyrightId) : null
  }
}

async function searchMigu(query: string): Promise<OnlineTrack[]> {
  const url =
    `https://c.musicapp.migu.cn/v1.0/content/search_all.do?text=${encodeURIComponent(query)}` +
    '&pageNo=1&pageSize=12&searchSwitch=' +
    encodeURIComponent(JSON.stringify({ song: 1 }))
  const body = await getJson(url, 9000, MIGU_HEADERS)
  const songs = body?.songResultData?.result
  if (!Array.isArray(songs)) return []
  return songs
    .map(mapMiguSong)
    .filter((track: OnlineTrack) => track.id && track.title)
    .slice(0, 12)
}

function parseKuwoJson(text: string): any {
  const cleaned = text.replace(/&nbsp;/g, ' ').replace(/'/g, '"')
  try {
    return JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

function mapKuwoSong(item: any): OnlineTrack {
  const rid = String(item?.MUSICRID ?? item?.DC_TARGETID ?? '').replace(/^MUSIC_/, '')
  const shortCover = String(item?.web_albumpic_short ?? '')
  const cover =
    (typeof item?.hts_MVPIC === 'string' && item.hts_MVPIC) ||
    (shortCover
      ? shortCover.startsWith('http')
        ? shortCover
        : `https://img1.kuwo.cn/star/albumcover/${shortCover}`
      : null)
  const info = `${item?.MINFO ?? ''} ${item?.N_MINFO ?? ''}`
  return {
    source: 'kuwo',
    id: rid,
    title: String(item?.SONGNAME ?? item?.NAME ?? '').replace(/&nbsp;/g, ' '),
    artist: String(item?.ARTIST ?? '').replace(/&nbsp;/g, ' '),
    album: String(item?.ALBUM ?? '').replace(/&nbsp;/g, ' '),
    duration: Number(item?.DURATION ?? 0) || 0,
    cover,
    quality: /bitrate:320/.test(info) ? '320K' : '标准',
    vip: false,
    albumId: null,
    index: 0
  }
}

async function searchKuwo(query: string): Promise<OnlineTrack[]> {
  const url =
    'http://search.kuwo.cn/r.s?all=' +
    encodeURIComponent(query) +
    '&ft=music&itemset=web_2013&client=kt&pn=0&rn=12&rformat=json&encoding=utf8'
  const text = await getText(url, 9000)
  const body = parseKuwoJson(text)
  const songs = body?.abslist
  if (!Array.isArray(songs)) return []
  return songs
    .map((song: any, index: number) => ({ ...mapKuwoSong(song), index: index + 1 }))
    .filter((track: OnlineTrack) => track.id && track.title)
    .slice(0, 12)
}

function mapKugouSong(item: any): OnlineTrack {
  const cover = String(item?.trans_param?.union_cover ?? '').replace('{size}', '400')
  return {
    source: 'kugou',
    id: String(item?.hash ?? ''),
    title: String(item?.songname ?? ''),
    artist: String(item?.singername ?? ''),
    album: String(item?.album_name ?? ''),
    duration: Number(item?.duration ?? 0) || 0,
    cover: cover.startsWith('http') ? cover.replace(/^http:/, 'https:') : null,
    quality: item?.sqhash ? 'SQ 无损' : item?.['320hash'] ? '320K' : '128K',
    vip: Number(item?.privilege ?? 0) > 0 || Number(item?.pay_type ?? 0) > 0,
    mediaMid: item?.['320hash'] ? String(item['320hash']) : null,
    sqHash: item?.sqhash ? String(item.sqhash) : null,
    albumId: item?.album_id ? String(item.album_id) : null
  }
}

async function searchKugou(query: string): Promise<OnlineTrack[]> {
  const url =
    'https://mobiles.kugou.com/api/v3/search/song?format=json&keyword=' +
    encodeURIComponent(query) +
    '&page=1&pagesize=12&showtype=1'
  const body = await getJson(url, 9000)
  const songs = body?.data?.info
  if (!Array.isArray(songs)) return []
  return songs
    .map(mapKugouSong)
    .filter((track: OnlineTrack) => track.id && track.title)
    .slice(0, 12)
}

const ALL_ONLINE_SOURCES: OnlineSource[] = ['qq', 'netease', 'migu', 'kuwo', 'kugou']

export async function searchOnline(
  keyword: string,
  enabledSources?: OnlineSource[]
): Promise<OnlineSearchResponse> {
  const query = keyword.trim()
  if (!query) return { results: [] }

  const selected = enabledSources
    ? ALL_ONLINE_SOURCES.filter((source) => enabledSources.includes(source))
    : ALL_ONLINE_SOURCES
  if (selected.length === 0) {
    return { results: [], error: '还没有启用在线音源，请到设置里勾选至少一个平台。' }
  }

  // 只并行查询用户启用的平台：某个平台被风控或超时，其它平台仍能出结果。
  const definitions: { source: OnlineSource; label: string; run: Promise<OnlineTrack[]> }[] = [
    { source: 'qq', label: 'QQ 音乐', run: searchQQ(query) },
    { source: 'netease', label: '网易云', run: searchNetease(query) },
    { source: 'migu', label: '咪咕', run: searchMigu(query) },
    { source: 'kuwo', label: '酷我', run: searchKuwo(query) },
    { source: 'kugou', label: '酷狗', run: searchKugou(query) }
  ]
  const sources = definitions.filter((item) => selected.includes(item.source))
  const settled = await Promise.allSettled(sources.map((source) => source.run))
  const merged: OnlineTrack[] = []
  const seen = new Set<string>()
  for (const result of settled) {
    if (result.status !== 'fulfilled') continue
    for (const track of result.value) {
      const key = `${track.source}:${track.id}`
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(track)
    }
  }
  if (merged.length > 0) return { results: merged }

  const reasons = settled
    .map((result, index) => {
      const reason =
        result.status === 'rejected'
          ? String(result.reason?.message ?? '连接失败')
          : '没有结果'
      return `${sources[index].label}：${reason}`
    })
    .join('；')
  return {
    results: [],
    error: `${reasons}。稍等片刻再试，或换一个关键词。`
  }
}

function playlistText(value: unknown): string {
  return String(value ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function playlistIdFrom(source: 'qq' | 'netease', input: string): string {
  const value = input.trim()
  if (!value) throw new Error(source === 'qq' ? '粘贴 QQ 音乐歌单链接或 ID' : '粘贴网易云歌单链接或 ID')
  if (/^\d{4,20}$/.test(value)) return value

  if (source === 'netease' && /(?:y\.qq\.com|qq\.com)/i.test(value)) {
    throw new Error('这像是 QQ 音乐链接，请用「导入 QQ 音乐歌单」')
  }
  if (source === 'qq' && /music\.163\.com|163cn\.tv/i.test(value)) {
    throw new Error('这像是网易云链接，请用「导入网易云歌单」')
  }

  const patterns =
    source === 'qq'
      ? [/(?:playlist\/|disstid=|[?&]id=)(\d{4,20})/i]
      : [/(?:playlist[\/?].*?[?&]?id=|[?&]id=)(\d{4,20})/i, /playlist\/(\d{4,20})/i]
  for (const pattern of patterns) {
    const match = value.match(pattern)
    if (match?.[1]) return match[1]
  }
  throw new Error(
    source === 'qq'
      ? '没认出歌单 ID，请复制形如 https://y.qq.com/n/ryqq/playlist/123456 的链接'
      : '没认出歌单 ID，请复制形如 https://music.163.com/#/playlist?id=123456 的链接'
  )
}

function mapQQPlaylistSong(item: any): OnlineTrack {
  const singers: string[] = Array.isArray(item?.singer)
    ? item.singer.map((s: any) => playlistText(s?.name)).filter(Boolean)
    : []
  const albumMid = String(item?.album?.mid ?? '')
  return {
    source: 'qq',
    id: String(item?.mid ?? item?.songmid ?? ''),
    title: playlistText(item?.name ?? item?.songname ?? item?.title),
    artist: singers.join(' / ') || '未知歌手',
    album: playlistText(item?.album?.name ?? item?.albumname),
    duration: Number(item?.interval ?? 0) || 0,
    cover: coverOf(albumMid),
    quality: bestQuality(item?.file) || '标准',
    vip: Boolean(item?.pay?.pay_play || item?.pay?.pay_down),
    mediaMid: String(item?.file?.media_mid ?? item?.strMediaMid ?? '') || null
  }
}

function mapNeteasePlaylistSong(item: any): OnlineTrack {
  const artists: any[] = Array.isArray(item?.ar) ? item.ar : Array.isArray(item?.artists) ? item.artists : []
  const album = item?.al ?? item?.album ?? {}
  const cover = typeof album?.picUrl === 'string' && album.picUrl ? `${album.picUrl}?param=300y300` : null
  return {
    source: 'netease',
    id: String(item?.id ?? ''),
    title: playlistText(item?.name),
    artist: artists.map((artist) => playlistText(artist?.name)).filter(Boolean).join(' / ') || '未知歌手',
    album: playlistText(album?.name),
    duration: Math.round(Number(item?.dt ?? item?.duration ?? 0) / 1000) || 0,
    cover,
    quality: '标准',
    vip: Number(item?.fee) === 1 || Number(item?.fee) === 4
  }
}

async function fetchQQPlaylist(id: string, cookie = ''): Promise<OnlinePlaylistImport> {
  const url =
    'https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=' +
    encodeURIComponent(id) +
    '&format=json'
  const body = await getJson(url, 12000, {
    Referer: 'https://y.qq.com/',
    ...(cookie ? { Cookie: cookie } : {})
  })
  const cd = body?.cdlist?.[0]
  if (!cd) {
    throw new Error(
      Number(body?.subcode) === 4000 ? '这个 QQ 音乐歌单是私密的，无法导入' : '没有找到这个 QQ 音乐歌单，确认歌单是公开的'
    )
  }
  const songs: any[] = Array.isArray(cd.songlist) ? cd.songlist : []
  const tracks: OnlineTrack[] = songs.map(mapQQPlaylistSong).filter((track) => track.id && track.title)
  if (tracks.length === 0) throw new Error('这个 QQ 音乐歌单里没有可导入的歌曲')
  const cover =
    typeof cd.logo === 'string' && cd.logo
      ? cd.logo.replace(/^http:\/\//i, 'https://')
      : tracks.find((track) => track.cover)?.cover ?? null
  return {
    source: 'qq',
    sourceId: id,
    name: playlistText(cd.dissname) || 'QQ 音乐歌单',
    cover,
    description: playlistText(cd.desc) || `来自 QQ 音乐 · ${playlistText(cd.nickname)}`,
    total: Number(cd.songnum) || tracks.length,
    tracks
  }
}

async function fetchNeteasePlaylist(id: string, cookie = ''): Promise<OnlinePlaylistImport> {
  const body = await getJson(
    `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(id)}&n=1000&s=0`,
    12000,
    { ...NETEASE, ...(cookie ? { Cookie: cookie } : {}) }
  )
  const playlist = body?.playlist ?? body?.result
  if (!playlist) throw new Error('没有找到这个网易云歌单，确认歌单是公开的')
  const rawTracks: any[] = Array.isArray(playlist.tracks) ? playlist.tracks : []
  const tracks: OnlineTrack[] = rawTracks
    .map((item) => mapNeteasePlaylistSong(item))
    .filter((track) => track.id && track.title)
  if (tracks.length === 0) throw new Error('这个网易云歌单里没有可导入的歌曲')
  return {
    source: 'netease',
    sourceId: id,
    name: playlistText(playlist.name) || '网易云歌单',
    cover: typeof playlist.coverImgUrl === 'string' ? `${playlist.coverImgUrl}?param=400y400` : null,
    description: playlistText(playlist.description) || `来自网易云音乐 · ${playlistText(playlist.creator?.nickname)}`,
    total: Number(playlist.trackCount) || tracks.length,
    tracks
  }
}

export async function importOnlinePlaylist(
  source: 'qq' | 'netease',
  input: string
): Promise<OnlinePlaylistImport> {
  if (source !== 'qq' && source !== 'netease') throw new Error('只支持导入 QQ 音乐和网易云歌单')
  const id = playlistIdFrom(source, input)
  const cookie = getAuthCookie(source)
  return source === 'qq' ? fetchQQPlaylist(id, cookie) : fetchNeteasePlaylist(id, cookie)
}

function pickUrl(data: any): string {
  const candidates = [data?.url, data?.data?.url, data?.link, data?.data?.link]
  for (const value of candidates) {
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) return value
  }
  return ''
}

function extOf(url: string): string {
  try {
    const ext = new URL(url).pathname.split('.').pop() ?? ''
    return /^[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : 'mp3'
  } catch {
    return 'mp3'
  }
}

function lyricText(data: any): string {
  if (typeof data === 'string') return cleanLyric(data)
  if (data && typeof data === 'object') {
    const lrc = data.lrc ?? data.lyric ?? data.data?.lrc ?? data.data?.lyric
    if (typeof lrc === 'string') return cleanLyric(lrc)
  }
  return ''
}

async function officialLyric(mid: string): Promise<string> {
  try {
    const body = await getJson(
      `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(
        mid
      )}&format=json&nobase64=1`,
      8000
    )
    return cleanLyric(typeof body?.lyric === 'string' ? body.lyric : '')
  } catch {
    return ''
  }
}

async function vkeysLyric(mid: string): Promise<string> {
  try {
    const lyric = await getJson(
      `https://api.vkeys.cn/v2/music/tencent/lyric?mid=${encodeURIComponent(mid)}`,
      8000
    )
    return lyricText(lyric?.data ?? lyric)
  } catch {
    return ''
  }
}

function cleanLyric(raw: string): string {
  const text = raw.trim()
  if (!text) return ''
  if (/没有填词|纯音乐|此歌曲为没有/.test(text) && text.length < 80) return ''
  const credit =
    /^\s*(?:\[\d{1,2}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)?(?:作词|作曲|编曲|制作人|出品|监制|混音|母带|录音|和声|吉他|贝斯|鼓|弦乐|统筹|企划|发行|词|曲)\s*[:：]/i
  const lines = text.split(/\r?\n/).filter((line) => !credit.test(line))
  return lines.join('\n').trim()
}

function qqAuthFromCookie(cookie: string): { uin: string; authst: string } {
  const jar = new Map<string, string>()
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const key = part.slice(0, index).trim()
    let value = part.slice(index + 1).trim()
    try {
      value = decodeURIComponent(value)
    } catch {
      // 保留原值即可
    }
    jar.set(key, value)
  }
  const rawUin = jar.get('uin') ?? jar.get('p_uin') ?? jar.get('wxuin') ?? ''
  return {
    uin: rawUin.replace(/^o/i, '').replace(/\D/g, ''),
    authst: jar.get('qqmusic_key') ?? jar.get('qm_keyst') ?? jar.get('p_skey') ?? ''
  }
}

async function officialUrl(track: OnlineTrack, cookie = ''): Promise<OnlineResolved | null> {
  const mediaMid = track.mediaMid
  if (!mediaMid) return null
  const auth = qqAuthFromCookie(cookie)
  const loggedIn = Boolean(auth.uin && auth.authst)
  const filenames = loggedIn
    ? [`M800${mediaMid}.mp3`, `C400${mediaMid}.m4a`]
    : [`C400${mediaMid}.m4a`]
  for (const filename of filenames) {
    const payload = {
      req: {
        module: 'music.vkey.GetVkey',
        method: 'UrlGetVkey',
        param: {
          guid: '10000',
          songmid: [track.id],
          filename: [filename],
          songtype: [0],
          uin: auth.uin || '0',
          ...(auth.authst ? { authst: auth.authst } : {}),
          loginflag: 1,
          platform: '20'
        }
      }
    }
    const body = await postJson(
      QQ_API,
      payload,
      6500,
      cookie ? { Cookie: cookie } : {}
    )
    const info = body?.req?.data?.midurlinfo?.[0]
    const purl = typeof info?.purl === 'string' ? info.purl : ''
    if (!purl) continue
    const sip = Array.isArray(body?.req?.data?.sip) ? String(body.req.data.sip[0] ?? '') : ''
    const url = `${sip || 'https://dl.stream.qqmusic.qq.com/'}${purl}`
    let lrc = await officialLyric(track.id)
    if (!lrc) lrc = await vkeysLyric(track.id)
    const isMp3 = filename.startsWith('M800')
    return {
      id: track.id,
      url,
      ext: isMp3 ? 'mp3' : 'm4a',
      quality: loggedIn ? (isMp3 ? '账号 · 320K MP3' : '账号 · M4A') : '官方 M4A · 128K',
      lrc
    }
  }
  return null
}

async function resolveNetease(track: OnlineTrack): Promise<OnlineResolved> {
  const cookie = getAuthCookie('netease')
  const requestHeaders = { ...NETEASE, ...(cookie ? { Cookie: cookie } : {}) }
  let lrc = ''
  try {
    const body = await getJson(
      `https://music.163.com/api/song/lyric?id=${encodeURIComponent(track.id)}&lv=1&kv=1&tv=-1`,
      8000,
      requestHeaders
    )
    const main = typeof body?.lrc?.lyric === 'string' ? body.lrc.lyric : ''
    const translated = typeof body?.tlyric?.lyric === 'string' ? body.tlyric.lyric : ''
    lrc = cleanLyric([main, translated].filter(Boolean).join('\n'))
  } catch {
    // 歌词失败不影响播放
  }
  if (cookie) {
    try {
      const body = await getJson(
        `https://music.163.com/api/song/enhance/player/url?ids=[${encodeURIComponent(track.id)}]&br=320000`,
        8000,
        requestHeaders
      )
      const item = body?.data?.[0]
      const url = typeof item?.url === 'string' ? item.url : ''
      if (url) {
        const br = Number(item?.br ?? 0)
        const quality = br >= 999000 ? 'FLAC' : br >= 320000 ? '320K MP3' : 'MP3'
        return {
          id: track.id,
          url,
          ext: extOf(url),
          quality: `网易云账号 · ${quality}`,
          lrc
        }
      }
    } catch {
      // 账号接口失败时回退到公开试听地址
    }
  }
  if (track.vip) {
    throw new Error(
      cookie
        ? '当前账号没有这首歌的播放权限（可能需要会员），换一首试试'
        : '这首网易云 VIP 歌曲需要登录会员账号，换一首非 VIP 的试试'
    )
  }
  const url = `https://music.163.com/song/media/outer/url?id=${encodeURIComponent(track.id)}.mp3`
  return {
    id: track.id,
    url,
    ext: 'mp3',
    quality: '网易云 · MP3',
    lrc
  }
}

const MIGU_KEY = Buffer.from('Jk8qzuePiJ1qE3mDYhLQ3T73DtDoAhLP')

function decodeMigu(raw: Buffer): any {
  if (raw[0] === 0xab && raw[1] === 0xcd && raw[2] === 0x01 && raw.length > 4) {
    const seed = raw[3]
    const plain = Buffer.alloc(raw.length - 4)
    for (let i = 4; i < raw.length; i += 1) {
      plain[i - 4] = (raw[i] + seed - MIGU_KEY[(i - 4) % MIGU_KEY.length]) & 0xff
    }
    return JSON.parse(plain.toString('utf8'))
  }
  return JSON.parse(raw.toString('utf8'))
}

async function resolveMigu(track: OnlineTrack): Promise<OnlineResolved> {
  const contentId = encodeURIComponent(track.id)
  const copyrightId = encodeURIComponent(track.copyrightId ?? '')
  let lastError = ''
  for (const tone of ['PQ', 'HQ']) {
    try {
      const url =
        `https://c.musicapp.migu.cn/strategy/listen-url/h5/v2.4?contentId=${contentId}` +
        `&copyrightId=${copyrightId}&resourceType=2&netType=01&toneFlag=${tone}` +
        `&scene=&lowerQualityContentId=${contentId}`
      const raw = await getRaw(url, 10000, {
        ...MIGU_HEADERS,
        birth: 'h5page',
        signature: '1'
      })
      const body = decodeMigu(raw)
      const data = body?.data ?? body
      const playUrl = typeof data?.url === 'string' ? data.url : ''
      if (!playUrl) {
        lastError = String(body?.info ?? body?.msg ?? '没有返回播放地址')
        continue
      }
      const absolute = playUrl.startsWith('//') ? `https:${playUrl}` : playUrl
      let lrc = ''
      const lrcUrl = typeof data?.lrcUrl === 'string' ? data.lrcUrl : ''
      if (lrcUrl) {
        try {
          lrc = cleanLyric(await getText(lrcUrl, 8000))
        } catch {
          // 歌词失败不影响播放
        }
      }
      return {
        id: track.id,
        url: absolute,
        ext: extOf(absolute),
        quality: `咪咕 · ${tone}`,
        lrc
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : '解析失败'
    }
  }
  throw new Error(`咪咕暂时没有可用地址${lastError ? `（${lastError}）` : ''}，换一个版本试试。`)
}

async function resolveKuwo(track: OnlineTrack): Promise<OnlineResolved> {
  const index = (track.index ?? 0) + 1
  let playUrl = ''
  let quality = '酷我 · OGG'
  for (const br of [2, 4, 1]) {
    try {
      const body = await getJson(
        `https://oiapi.net/api/Kuwo?msg=${encodeURIComponent(
          `${track.title} ${track.artist}`
        )}&n=${index}&br=${br}`,
        12000
      )
      const data = body?.data ?? body
      const candidate = typeof data?.url === 'string' ? data.url : pickUrl(data)
      if (candidate) {
        playUrl = candidate
        quality = `酷我 · ${data?.format ? String(data.format).toUpperCase() : br === 1 ? 'FLAC' : 'OGG'}`
        break
      }
    } catch {
      /* try the next bitrate */
    }
  }
  if (!playUrl) throw new Error('酷我没有返回可播放地址，这个版本可能受限。')
  return {
    id: track.id,
    url: playUrl.startsWith('//') ? `https:${playUrl}` : playUrl,
    ext: extOf(playUrl),
    quality,
    lrc: ''
  }
}

async function resolveKugou(track: OnlineTrack): Promise<OnlineResolved> {
  const hash = track.mediaMid || track.id
  const body = await getJson(
    `https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${encodeURIComponent(hash)}`,
    10000,
    { Referer: 'https://m.kugou.com/', 'User-Agent': 'Mozilla/5.0 (Linux; Android 10)' }
  )
  const playUrl = pickUrl(body)
  if (!playUrl) {
    throw new Error('酷狗这个版本需要付费或没有版权，换一个免费版本试试。')
  }
  return {
    id: track.id,
    url: playUrl.startsWith('//') ? `https:${playUrl}` : playUrl.replace(/^http:/, 'https:'),
    ext: extOf(playUrl),
    quality: `酷狗 · ${track.quality}`,
    lrc: ''
  }
}

export async function resolveOnline(track: OnlineTrack): Promise<OnlineResolved> {
  const cookie =
    track.source === 'qq' || track.source === 'netease' ? getAuthCookie(track.source) : ''
  const cacheKey = `${track.source}:${track.id}:${cookie ? 'auth' : 'anon'}`
  const cached = resolveCache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value

  if (track.source === 'netease') {
    const value = await resolveNetease(track)
    resolveCache.set(cacheKey, { at: Date.now(), value })
    return value
  }

  if (track.source === 'migu') {
    const value = await resolveMigu(track)
    resolveCache.set(cacheKey, { at: Date.now(), value })
    return value
  }

  if (track.source === 'kuwo') {
    const value = await resolveKuwo(track)
    resolveCache.set(cacheKey, { at: Date.now(), value })
    return value
  }

  if (track.source === 'kugou') {
    const value = await resolveKugou(track)
    resolveCache.set(cacheKey, { at: Date.now(), value })
    return value
  }

  // QQ 免费曲目走官方 vkey，速度快且无需第三方接口；VIP 曲目再交给备用接口。
  try {
    const official = await officialUrl(track, cookie)
    if (official) {
      resolveCache.set(cacheKey, { at: Date.now(), value: official })
      return official
    }
  } catch {
    // 官方接口失败时继续尝试备用接口
  }

  let lastError = ''
  for (const { level, label } of LEVELS) {
    try {
      const link = await getJson(
        `https://api.vkeys.cn/music/tencent/song/link?mid=${encodeURIComponent(track.id)}&quality=${level}`,
        6000
      )
      const url = pickUrl(link?.data ?? link)
      if (!url) {
        lastError = '没有返回播放地址'
        continue
      }
      const ext = extOf(url)
      const lrc = await vkeysLyric(track.id)
      const value: OnlineResolved = {
        id: track.id,
        url,
        ext,
        quality: `${label} · ${ext.toUpperCase()}`,
        lrc
      }
      resolveCache.set(cacheKey, { at: Date.now(), value })
      return value
    } catch (error) {
      lastError = error instanceof Error ? error.message : '解析失败'
    }
  }
  throw new Error(
    track.vip
      ? `这首 VIP 歌曲暂时没有可用地址，换一个版本试试${lastError ? `（${lastError}）` : ''}。`
      : `暂时没有找到可用的播放地址${lastError ? `（${lastError}）` : ''}，稍等片刻再试。`
  )
}

export interface OnlineDownloadCandidate {
  option: OnlineDownloadOption
  url: string
  lrc: string
}

interface AudioProbe {
  ok: boolean
  size: number | null
  type: string
}

const downloadCache = new Map<string, { at: number; value: OnlineDownloadCandidate[] }>()
const DOWNLOAD_CACHE_TTL = 5 * 60 * 1000

export function onlineSourceHeaders(source: OnlineSource): Record<string, string> {
  const cookie = source === 'qq' || source === 'netease' ? getAuthCookie(source) : ''
  const base: Record<string, string> = { 'User-Agent': UA, Accept: '*/*' }
  if (source === 'qq') return { ...headers(), ...(cookie ? { Cookie: cookie } : {}) }
  if (source === 'netease') {
    return { ...base, ...NETEASE, ...(cookie ? { Cookie: cookie } : {}) }
  }
  if (source === 'migu') {
    return {
      'User-Agent': UA,
      Referer: 'https://music.migu.cn/',
      Origin: 'https://music.migu.cn'
    }
  }
  if (source === 'kuwo') {
    return { ...base, Referer: 'https://www.kuwo.cn/' }
  }
  return {
    ...base,
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10)',
    Referer: 'https://m.kugou.com/'
  }
}

function positiveInt(value: unknown): number | null {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.round(number) : null
}

function normalizeFormat(value: unknown): string {
  const format = String(value ?? '').toLowerCase().trim()
  return /^(mp3|flac|m4a|aac|ogg|wav|ape|alac)$/.test(format) ? format : ''
}

function isLosslessFormat(format: string): boolean {
  return ['flac', 'wav', 'ape', 'alac'].includes(format.toLowerCase())
}

function audioNote(format: string, kbps: number | null): string {
  const ext = format.toUpperCase()
  if (isLosslessFormat(format) || (kbps !== null && kbps >= 700)) return `${ext} · 无损`
  return kbps === null ? ext : `${ext} · ${kbps} kbps`
}

function audioLabel(format: string, kbps: number | null, fallback = '标准'): string {
  if (isLosslessFormat(format) || (kbps !== null && kbps >= 700)) return '无损'
  if (kbps === null) return fallback
  if (kbps >= 250) return '高品'
  if (kbps >= 150) return '较高'
  return '标准'
}

function measuredKbps(size: number | null, durationSeconds: number): number | null {
  if (!size || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return null
  return Math.round((size * 8) / durationSeconds / 1000)
}

function looksLikeErrorBody(type: string): boolean {
  return /text\/|json|xml|html|mpegurl/.test(type)
}

function contentRangeTotal(value: string | null): number | null {
  const match = /^bytes\s+\d+-\d+\/(\d+|\*)$/i.exec((value ?? '').trim())
  if (!match || match[1] === '*') return null
  return positiveInt(match[1])
}

async function probeAudio(
  url: string,
  extraHeaders: Record<string, string>
): Promise<AudioProbe> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: extraHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(8000)
    })
    const type = (res.headers.get('content-type') ?? '').toLowerCase()
    if (res.ok && !looksLikeErrorBody(type)) {
      const size = positiveInt(res.headers.get('content-length'))
      if (size !== null || /audio\/|octet-stream|binary/.test(type)) {
        return { ok: true, size, type }
      }
    }
  } catch {
    // HEAD 被拒绝时再用 Range 请求取总大小
  }
  try {
    const res = await fetch(url, {
      headers: { ...extraHeaders, Range: 'bytes=0-0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000)
    })
    const type = (res.headers.get('content-type') ?? '').toLowerCase()
    let size: number | null = null
    if (res.status === 206) size = contentRangeTotal(res.headers.get('content-range'))
    else if (res.status === 200) size = positiveInt(res.headers.get('content-length'))
    const usable =
      (res.status === 200 || res.status === 206) && !looksLikeErrorBody(type) &&
      (size !== null || /audio\//.test(type))
    try {
      await res.body?.cancel()
    } catch {
      // 响应体已经关闭时忽略
    }
    if (usable) return { ok: true, size, type }
  } catch {
    // 所有探测都失败时返回不可用
  }
  return { ok: false, size: null, type: '' }
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : '解析失败'
}

async function qqDownloadCandidates(
  track: OnlineTrack,
  cookie: string
): Promise<OnlineDownloadCandidate[]> {
  const requestHeaders = onlineSourceHeaders('qq')
  const tiers = [
    { level: 14, id: 'qq:14', label: '无损', hint: null as number | null },
    { level: 8, id: 'qq:8', label: '高品', hint: 320 },
    { level: 6, id: 'qq:6', label: '标准', hint: 128 }
  ]
  const seen = new Set<string>()
  const options: OnlineDownloadCandidate[] = []
  let lastError = ''
  for (const tier of tiers) {
    try {
      const link = await getJson(
        `https://api.vkeys.cn/music/tencent/song/link?mid=${encodeURIComponent(track.id)}&quality=${tier.level}`,
        7000
      )
      const url = pickUrl(link?.data ?? link)
      if (!url) {
        lastError = '没有返回下载地址'
        continue
      }
      const probe = await probeAudio(url, requestHeaders)
      if (!probe.ok) {
        lastError = '音质地址不可用'
        continue
      }
      const ext = extOf(url)
      const observed = measuredKbps(probe.size, track.duration)
      const kbps = tier.hint ?? observed
      const key = `${url.split('?')[0]}:${probe.size ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      const lossless = tier.level === 14 || isLosslessFormat(ext) || (observed !== null && observed >= 700)
      options.push({
        option: {
          id: tier.id,
          label: lossless ? '无损' : audioLabel(ext, kbps, tier.label),
          note: tier.level === 14 ? `${ext.toUpperCase()} · 母带级无损` : audioNote(ext, kbps),
          ext,
          size: probe.size,
          bitrate: lossless ? null : kbps
        },
        url,
        lrc: ''
      })
    } catch (error) {
      lastError = errorDetail(error)
    }
  }
  if (options.length > 0) {
    const lrc = (await vkeysLyric(track.id)) || (await officialLyric(track.id))
    return options.map((candidate) => ({ ...candidate, lrc }))
  }
  try {
    const official = await officialUrl(track, cookie)
    if (official) {
      const probe = await probeAudio(official.url, requestHeaders)
      if (probe.ok) {
        const ext = official.ext
        const kbps = measuredKbps(probe.size, track.duration)
        const label = audioLabel(ext, kbps, '标准')
        const lossless = label === '无损'
        return [
          {
            option: {
              id: 'qq:official',
              label,
              note: audioNote(ext, kbps),
              ext,
              size: probe.size,
              bitrate: lossless ? null : kbps
            },
            url: official.url,
            lrc: official.lrc
          }
        ]
      }
    }
  } catch (error) {
    lastError = errorDetail(error)
  }
  throw new Error(
    `QQ 音乐暂时没有可下载的音质${lastError ? `（${lastError}）` : ''}，换一个版本或稍后再试。`
  )
}

async function neteaseDownloadLyric(track: OnlineTrack): Promise<string> {
  try {
    const cookie = getAuthCookie('netease')
    const body = await getJson(
      `https://music.163.com/api/song/lyric?id=${encodeURIComponent(track.id)}&lv=1&kv=1&tv=-1`,
      8000,
      { ...NETEASE, ...(cookie ? { Cookie: cookie } : {}) }
    )
    const main = typeof body?.lrc?.lyric === 'string' ? body.lrc.lyric : ''
    const translated = typeof body?.tlyric?.lyric === 'string' ? body.tlyric.lyric : ''
    return cleanLyric([main, translated].filter(Boolean).join('\n'))
  } catch {
    return ''
  }
}

async function neteaseDownloadCandidates(track: OnlineTrack): Promise<OnlineDownloadCandidate[]> {
  const cookie = getAuthCookie('netease')
  const requestHeaders = onlineSourceHeaders('netease')
  const options: OnlineDownloadCandidate[] = []
  const seen = new Set<string>()
  let lastError = ''
  for (const requested of [999000, 320000, 192000, 128000]) {
    try {
      const body = await getJson(
        `https://music.163.com/api/song/enhance/player/url?ids=[${encodeURIComponent(track.id)}]&br=${requested}`,
        9000,
        requestHeaders
      )
      const item = body?.data?.[0]
      const url = typeof item?.url === 'string' ? item.url : ''
      if (!url) {
        lastError = '没有返回下载地址'
        continue
      }
      const actual = positiveInt(item?.br) ?? requested
      const dedupe = `${Math.round(actual / 1000)}`
      if (seen.has(dedupe)) continue
      const ext = normalizeFormat(item?.type) || extOf(url)
      let size = positiveInt(item?.size)
      if (size === null) {
        const probe = await probeAudio(url, requestHeaders)
        if (!probe.ok) {
          lastError = '音质地址不可用'
          continue
        }
        size = probe.size
      }
      seen.add(dedupe)
      const kbps = Math.max(1, Math.round(actual / 1000))
      const label = audioLabel(ext, kbps, actual >= 900000 ? '无损' : '标准')
      const lossless = label === '无损'
      options.push({
        option: {
          id: `netease:${actual}`,
          label,
          note: lossless ? `${ext.toUpperCase()} · 无损` : audioNote(ext, kbps),
          ext,
          size,
          bitrate: lossless ? null : kbps
        },
        url,
        lrc: ''
      })
    } catch (error) {
      lastError = errorDetail(error)
    }
  }
  if (options.length === 0 && !track.vip) {
    try {
      const url = `https://music.163.com/song/media/outer/url?id=${encodeURIComponent(track.id)}.mp3`
      const probe = await probeAudio(url, requestHeaders)
      if (probe.ok) {
        const ext = extOf(url)
        const kbps = measuredKbps(probe.size, track.duration) ?? 128
        const label = audioLabel(ext, kbps, '标准')
        options.push({
          option: {
            id: 'netease:outer',
            label,
            note: audioNote(ext, kbps),
            ext,
            size: probe.size,
            bitrate: kbps
          },
          url,
          lrc: ''
        })
      }
    } catch (error) {
      lastError = errorDetail(error)
    }
  }
  options.sort(
    (a, b) => (b.option.bitrate ?? Number.MAX_SAFE_INTEGER) - (a.option.bitrate ?? Number.MAX_SAFE_INTEGER)
  )
  if (options.length === 0) {
    throw new Error(
      track.vip
        ? cookie
          ? '当前账号没有这首歌的可下载音质（可能需要会员），换一首试试。'
          : '这首网易云 VIP 歌曲需要登录会员账号后才能下载，换一首非 VIP 的试试。'
        : `网易云暂时没有可下载的音质${lastError ? `（${lastError}）` : ''}，换一个版本试试。`
    )
  }
  const lrc = await neteaseDownloadLyric(track)
  return options.map((candidate) => ({ ...candidate, lrc }))
}

async function miguDownloadCandidates(track: OnlineTrack): Promise<OnlineDownloadCandidate[]> {
  const contentId = encodeURIComponent(track.id)
  const copyrightId = encodeURIComponent(track.copyrightId ?? '')
  const apiHeaders = { ...MIGU_HEADERS, birth: 'h5page', signature: '1' }
  const playHeaders = onlineSourceHeaders('migu')
  const tones = ['SQ', 'HQ', 'PQ']
  const seen = new Set<string>()
  const options: OnlineDownloadCandidate[] = []
  let lastError = ''
  for (const tone of tones) {
    try {
      const url =
        `https://c.musicapp.migu.cn/strategy/listen-url/h5/v2.4?contentId=${contentId}` +
        `&copyrightId=${copyrightId}&resourceType=2&netType=01&toneFlag=${tone}` +
        `&scene=&lowerQualityContentId=${contentId}`
      const raw = await getRaw(url, 10000, apiHeaders)
      const body = decodeMigu(raw)
      const data = body?.data ?? body
      const playUrl = typeof data?.url === 'string' ? data.url : ''
      if (!playUrl) {
        lastError = String(body?.info ?? body?.msg ?? '没有返回下载地址')
        continue
      }
      const absolute = playUrl.startsWith('//') ? `https:${playUrl}` : playUrl
      const probe = await probeAudio(absolute, playHeaders)
      if (!probe.ok) {
        lastError = '音质地址不可用'
        continue
      }
      const ext = extOf(absolute)
      const kbps = measuredKbps(probe.size, track.duration)
      const dedupe = `${absolute.split('?')[0]}:${probe.size ?? ''}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)
      const label = audioLabel(ext, kbps, '标准')
      const lossless = label === '无损'
      let lrc = ''
      const lrcUrl = typeof data?.lrcUrl === 'string' ? data.lrcUrl : ''
      if (lrcUrl) {
        try {
          lrc = cleanLyric(await getText(lrcUrl, 8000))
        } catch {
          // 歌词失败不影响下载
        }
      }
      options.push({
        option: {
          id: `migu:${tone}`,
          label,
          note: lossless ? `${ext.toUpperCase()} · 无损` : audioNote(ext, kbps),
          ext,
          size: probe.size,
          bitrate: lossless ? null : kbps
        },
        url: absolute,
        lrc
      })
    } catch (error) {
      lastError = errorDetail(error)
    }
  }
  options.sort(
    (a, b) => (b.option.bitrate ?? Number.MAX_SAFE_INTEGER) - (a.option.bitrate ?? Number.MAX_SAFE_INTEGER)
  )
  if (options.length === 0) {
    throw new Error(
      `咪咕暂时没有可下载的音质${lastError ? `（${lastError}）` : ''}，换一个版本试试。`
    )
  }
  return options
}

async function kuwoDownloadCandidates(track: OnlineTrack): Promise<OnlineDownloadCandidate[]> {
  const index = (track.index ?? 0) + 1
  const requestHeaders = onlineSourceHeaders('kuwo')
  const options: OnlineDownloadCandidate[] = []
  const seen = new Set<string>()
  let lastError = ''
  for (const br of [0, 3, 2]) {
    try {
      const body = await getJson(
        `https://oiapi.net/api/Kuwo?msg=${encodeURIComponent(
          `${track.title} ${track.artist}`
        )}&n=${index}&br=${br}`,
        12000
      )
      const data = body?.data ?? body
      const rawUrl = typeof data?.url === 'string' ? data.url : pickUrl(data)
      if (!rawUrl) {
        lastError = '没有返回下载地址'
        continue
      }
      const url = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl
      const probe = await probeAudio(url, requestHeaders)
      if (!probe.ok) {
        lastError = '音质地址不可用'
        continue
      }
      const format = normalizeFormat(data?.format) || extOf(url)
      const declared = positiveInt(data?.bitrate)
      const kbps = declared ?? measuredKbps(probe.size, track.duration)
      const dedupe = `${format}:${kbps ?? ''}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)
      const label = audioLabel(format, kbps, '标准')
      const lossless = label === '无损'
      options.push({
        option: {
          id: `kuwo:${br}`,
          label,
          note: lossless ? `${format.toUpperCase()} · 无损` : audioNote(format, kbps),
          ext: format,
          size: probe.size,
          bitrate: lossless ? null : kbps
        },
        url,
        lrc: ''
      })
    } catch (error) {
      lastError = errorDetail(error)
    }
  }
  options.sort(
    (a, b) => (b.option.bitrate ?? Number.MAX_SAFE_INTEGER) - (a.option.bitrate ?? Number.MAX_SAFE_INTEGER)
  )
  if (options.length === 0) {
    throw new Error(
      `酷我没有返回可下载的音质${lastError ? `（${lastError}）` : ''}，换一个版本试试。`
    )
  }
  return options
}

async function kugouDownloadCandidates(track: OnlineTrack): Promise<OnlineDownloadCandidate[]> {
  const tiers = [
    { id: 'kugou:sq', hash: track.sqHash || null },
    { id: 'kugou:320', hash: track.mediaMid || null },
    { id: 'kugou:128', hash: track.id }
  ]
  const requestHeaders = onlineSourceHeaders('kugou')
  const tried = new Set<string>()
  const seen = new Set<string>()
  const options: OnlineDownloadCandidate[] = []
  let lastError = ''
  for (const tier of tiers) {
    if (!tier.hash || tried.has(tier.hash)) continue
    tried.add(tier.hash)
    try {
      const body = await getJson(
        `https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${encodeURIComponent(tier.hash)}`,
        10000,
        { Referer: 'https://m.kugou.com/', 'User-Agent': 'Mozilla/5.0 (Linux; Android 10)' }
      )
      const rawUrl = pickUrl(body)
      if (!rawUrl) {
        lastError = String(body?.error ?? '没有返回下载地址')
        continue
      }
      const url = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl.replace(/^http:/, 'https:')
      const probe = await probeAudio(url, requestHeaders)
      if (!probe.ok) {
        lastError = '音质地址不可用'
        continue
      }
      const ext = extOf(url)
      const kbps = measuredKbps(probe.size, track.duration)
      const label = audioLabel(ext, kbps, '标准')
      const dedupe = `${label}|${ext}|${kbps ?? ''}|${probe.size ?? ''}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)
      const lossless = label === '无损'
      options.push({
        option: {
          id: tier.id,
          label,
          note: lossless ? `${ext.toUpperCase()} · 无损` : audioNote(ext, kbps),
          ext,
          size: probe.size,
          bitrate: lossless ? null : kbps
        },
        url,
        lrc: ''
      })
    } catch (error) {
      lastError = errorDetail(error)
    }
  }
  options.sort(
    (a, b) => (b.option.bitrate ?? Number.MAX_SAFE_INTEGER) - (a.option.bitrate ?? Number.MAX_SAFE_INTEGER)
  )
  if (options.length === 0) {
    throw new Error(
      '酷狗这个版本需要付费或没有版权，暂时没有可下载的音质，换一个免费版本试试。'
    )
  }
  return options
}

function downloadCacheKey(track: OnlineTrack): string {
  const auth =
    track.source === 'qq' || track.source === 'netease'
      ? getAuthCookie(track.source)
        ? 'auth'
        : 'anon'
      : 'local'
  return `${track.source}:${track.id}:${track.mediaMid ?? ''}:${track.sqHash ?? ''}:${auth}`
}

async function downloadCandidates(track: OnlineTrack): Promise<OnlineDownloadCandidate[]> {
  const key = downloadCacheKey(track)
  const cached = downloadCache.get(key)
  if (cached && Date.now() - cached.at < DOWNLOAD_CACHE_TTL) return cached.value
  let value: OnlineDownloadCandidate[]
  if (track.source === 'qq') {
    value = await qqDownloadCandidates(track, getAuthCookie('qq'))
  } else if (track.source === 'netease') {
    value = await neteaseDownloadCandidates(track)
  } else if (track.source === 'migu') {
    value = await miguDownloadCandidates(track)
  } else if (track.source === 'kuwo') {
    value = await kuwoDownloadCandidates(track)
  } else {
    value = await kugouDownloadCandidates(track)
  }
  downloadCache.set(key, { at: Date.now(), value })
  if (downloadCache.size > 80) {
    const oldest = downloadCache.keys().next().value
    if (typeof oldest === 'string') downloadCache.delete(oldest)
  }
  return value
}

export async function onlineDownloadOptions(track: OnlineTrack): Promise<OnlineDownloadOption[]> {
  if (!track?.id) throw new Error('缺少歌曲信息，换一首试试。')
  const candidates = await downloadCandidates(track)
  return candidates.map((candidate) => candidate.option)
}

export async function resolveOnlineDownload(
  track: OnlineTrack,
  optionId?: string
): Promise<OnlineDownloadCandidate> {
  const candidates = await downloadCandidates(track)
  const hit = optionId
    ? candidates.find((candidate) => candidate.option.id === optionId)
    : candidates[0]
  if (!hit) throw new Error('所选音质已失效，请重新打开下载窗口。')
  return hit
}
