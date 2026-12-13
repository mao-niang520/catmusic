import { app, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import qrcode from 'qrcode-generator'
import type {
  AccountPlaylistSummary,
  AuthAccount,
  AuthQrPoll,
  AuthQrStart,
  AuthSource,
  AuthState
} from '../shared/types'

const NET_URL = 'https://music.163.com'
const NET_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://music.163.com/',
  Origin: 'https://music.163.com'
}
const SESSION_TTL = 5 * 60 * 1000

interface StoredRecord {
  account: AuthAccount
  cookie: string
  updatedAt: number
}

interface AuthFile {
  version: 1
  records: Partial<Record<AuthSource, StoredRecord>>
}

interface NeteaseSession {
  unikey: string
  jar: CookieJar
  createdAt: number
}

interface QqSession {
  qrsig: string
  ptqrtoken: string | number
  guid: string
  createdAt: number
}

class CookieJar {
  private values = new Map<string, string>()

  apply(headers: string[] | undefined): void {
    for (const line of headers ?? []) {
      const first = line.split(';')[0] ?? ''
      const index = first.indexOf('=')
      if (index <= 0) continue
      const name = first.slice(0, index).trim()
      const value = first.slice(index + 1).trim()
      if (!name) continue
      if (!value) this.values.delete(name)
      else this.values.set(name, value)
    }
  }

  header(): string {
    return [...this.values].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  object(): Record<string, string> {
    return Object.fromEntries(this.values)
  }
}

let neteaseSessions = new Map<string, NeteaseSession>()
let qqSessions = new Map<string, QqSession>()
let qqModule: Promise<any> | null = null

function qqApi(): Promise<any> {
  qqModule ??= import('qqmusic-api-enhanced')
  return qqModule
}

function authFile(): string {
  return path.join(app.getPath('userData'), 'auth.json')
}

function readFile(): AuthFile {
  try {
    const raw = fs.readFileSync(authFile(), 'utf8')
    const parsed = JSON.parse(raw) as AuthFile
    if (parsed && parsed.version === 1 && parsed.records) return parsed
  } catch {
    // 第一次登录或文件损坏时从空开始
  }
  return { version: 1, records: {} }
}

function writeFile(data: AuthFile): void {
  const file = authFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, JSON.stringify(data), 'utf8')
  fs.renameSync(temp, file)
}

function encryptCookie(cookie: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统不支持安全存储，无法保存登录状态')
  return safeStorage.encryptString(cookie).toString('base64')
}

function decryptCookie(value: string): string {
  return safeStorage.decryptString(Buffer.from(value, 'base64'))
}

export function listAccounts(): AuthAccount[] {
  const records = readFile().records
  return (['netease', 'qq'] as AuthSource[])
    .map((source) => records[source]?.account)
    .filter((account): account is AuthAccount => Boolean(account))
}

export function getAuthState(): AuthState {
  return { accounts: listAccounts() }
}

export function getAuthCookie(source: AuthSource): string {
  const record = readFile().records[source]
  if (!record) return ''
  try {
    return decryptCookie(record.cookie)
  } catch {
    return ''
  }
}

function saveAccount(account: AuthAccount, cookie: string): void {
  if (!cookie) throw new Error('登录成功但没有拿到凭证，请重试')
  const data = readFile()
  data.records[account.source] = {
    account,
    cookie: encryptCookie(cookie),
    updatedAt: Date.now()
  }
  writeFile(data)
}

export function clearAccount(source: AuthSource): void {
  const data = readFile()
  delete data.records[source]
  writeFile(data)
}

function sessionKey(): string {
  return randomUUID()
}

async function neteaseFetch(url: string, cookie = '', timeout = 12000): Promise<Response> {
  const headers: Record<string, string> = { ...NET_HEADERS }
  if (cookie) headers.Cookie = cookie
  return fetch(url, { headers, signal: AbortSignal.timeout(timeout), redirect: 'follow' })
}

function qrSvg(content: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(content)
  qr.make()
  return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true })
}

async function neteaseAccount(cookie: string): Promise<AuthAccount> {
  const res = await neteaseFetch(`${NET_URL}/api/nuser/account/get`, cookie)
  const body: any = await res.json()
  const profile = body?.profile ?? body?.account
  if (!profile) throw new Error('登录成功，但读取网易云账号信息失败')
  const userId = String(profile.userId ?? body?.account?.id ?? '')
  return {
    source: 'netease',
    userId,
    nickname: String(profile.nickname ?? '网易云用户'),
    avatar: typeof profile.avatarUrl === 'string' ? profile.avatarUrl.replace(/^http:\/\//i, 'https://') : null,
    vip: Number(profile.vipType ?? 0) > 0
  }
}

export async function startAuth(source: AuthSource): Promise<AuthQrStart> {
  if (source === 'netease') {
    const res = await neteaseFetch(`${NET_URL}/api/login/qrcode/unikey?type=1&r=${Date.now()}`)
    const body: any = await res.json()
    const unikey = String(body?.unikey ?? '')
    if (!unikey) throw new Error('网易云没有返回登录二维码，请稍后再试')
    const sessionId = sessionKey()
    const jar = new CookieJar()
    jar.apply(res.headers.getSetCookie?.())
    neteaseSessions.set(sessionId, { unikey, jar, createdAt: Date.now() })
    return {
      source,
      sessionId,
      qrSvg: qrSvg(`https://music.163.com/login?codekey=${unikey}`),
      expiresAt: Date.now() + SESSION_TTL
    }
  }

  const qq = await qqApi()
  const res = await qq.login_qr_create({ type: 'qq' })
  const body: any = res?.body ?? {}
  const qrsig = String(body.qrsig ?? '')
  const qrimg = String(body.qrimg ?? '')
  const ptqrtoken = body.ptqrtoken
  if (!qrsig || !qrimg || ptqrtoken === undefined) throw new Error('QQ 音乐没有返回登录二维码，请稍后再试')
  const sessionId = sessionKey()
  qqSessions.set(sessionId, {
    qrsig,
    ptqrtoken,
    guid: String(body.guid ?? ''),
    createdAt: Date.now()
  })
  return {
    source,
    sessionId,
    qrImage: qrimg.startsWith('data:') ? qrimg : `data:image/png;base64,${qrimg}`,
    expiresAt: Date.now() + SESSION_TTL
  }
}

export async function pollAuth(source: AuthSource, sessionId: string): Promise<AuthQrPoll> {
  if (source === 'netease') {
    const session = neteaseSessions.get(sessionId)
    if (!session) return { status: 'expired', message: '二维码已失效，请重新获取' }
    if (Date.now() - session.createdAt > SESSION_TTL) {
      neteaseSessions.delete(sessionId)
      return { status: 'expired', message: '二维码已失效，请重新获取' }
    }

    const res = await neteaseFetch(
      `${NET_URL}/api/login/qrcode/client/login?key=${encodeURIComponent(session.unikey)}&type=1&r=${Date.now()}`,
      session.jar.header()
    )
    session.jar.apply(res.headers.getSetCookie?.())
    const body: any = await res.json()
    const code = Number(body?.code)
    if (code === 801) return { status: 'waiting', message: '等待手机扫码' }
    if (code === 802) return { status: 'scanned', message: '已扫码，请在手机上确认' }
    if (code === 800) {
      neteaseSessions.delete(sessionId)
      return { status: 'expired', message: '二维码已失效，请重新获取' }
    }
    if (code !== 803) {
      return { status: 'error', message: String(body?.message ?? '网易云登录状态异常') }
    }

    const cookie = session.jar.header()
    if (!cookie.includes('MUSIC_U=')) {
      return { status: 'error', message: '登录成功但没有拿到网易云凭证，请重试' }
    }
    try {
      const account = await neteaseAccount(cookie)
      saveAccount(account, cookie)
      neteaseSessions.delete(sessionId)
      return { status: 'success', message: '网易云登录成功', account }
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : '读取账号信息失败' }
    }
  }

  const session = qqSessions.get(sessionId)
  if (!session) return { status: 'expired', message: '二维码已失效，请重新获取' }
  if (Date.now() - session.createdAt > SESSION_TTL) {
    qqSessions.delete(sessionId)
    return { status: 'expired', message: '二维码已失效，请重新获取' }
  }

  const qq = await qqApi()
  let res: any
  try {
    res = await qq.login_qr_check({
      type: 'qq',
      qrsig: session.qrsig,
      ptqrtoken: session.ptqrtoken,
      guid: session.guid
    })
  } catch {
    return { status: 'waiting', message: '网络有点慢，继续等待扫码' }
  }
  const body: any = res?.body ?? {}
  const code = Number(body.code)
  if (code === 801) return { status: 'waiting', message: '等待手机 QQ 扫码' }
  if (code === 802) return { status: 'scanned', message: '已扫码，请在手机上确认' }
  if (code === 800) {
    qqSessions.delete(sessionId)
    return { status: 'expired', message: '二维码已失效，请重新获取' }
  }
  if (code === 803) {
    qqSessions.delete(sessionId)
    return { status: 'refused', message: '已在手机上取消登录' }
  }
  if (code !== 200) {
    qqSessions.delete(sessionId)
    return { status: 'error', message: String(body.message ?? 'QQ 音乐登录状态异常') }
  }

  const cookie = String(body.cookieStr ?? '')
  if (!cookie) return { status: 'error', message: '登录成功但没有拿到 QQ 音乐凭证，请重试' }
  let nickname = 'QQ 音乐用户'
  let avatar: string | null = null
  let userId = String(body.uin ?? '')
  let vip = false
  try {
    const status = await qq.login_status({ cookie })
    const account = status?.body?.account
    if (account) {
      nickname = String(account.nickname ?? nickname)
      avatar = typeof account.avatarUrl === 'string' ? account.avatarUrl : null
      userId = String(account.userId ?? userId)
      vip = account.vipStatus === 'vip'
    } else {
      nickname = String(status?.body?.nickname ?? nickname)
      avatar = typeof status?.body?.avatarUrl === 'string' ? status.body.avatarUrl : null
    }
  } catch {
    // 资料读取失败时仍然保存已经拿到的登录凭证
  }
  const account: AuthAccount = { source: 'qq', userId, nickname, avatar, vip }
  saveAccount(account, cookie)
  qqSessions.delete(sessionId)
  return { status: 'success', message: 'QQ 音乐登录成功', account }
}

export async function accountPlaylists(source: AuthSource): Promise<AccountPlaylistSummary[]> {
  const cookie = getAuthCookie(source)
  if (!cookie) throw new Error('还没有登录，请先扫码登录')
  const account = listAccounts().find((item) => item.source === source)
  if (!account) throw new Error('还没有登录，请先扫码登录')

  if (source === 'netease') {
    const res = await neteaseFetch(
      `${NET_URL}/api/user/playlist?uid=${encodeURIComponent(account.userId)}&limit=1000&offset=0&includeVideo=true`,
      cookie
    )
    const body: any = await res.json()
    const list: any[] = Array.isArray(body?.playlist) ? body.playlist : []
    return list
      .map((item) => ({
        source: 'netease' as const,
        id: String(item?.id ?? ''),
        name: String(item?.name ?? '网易云歌单'),
        cover:
          typeof item?.coverImgUrl === 'string' && item.coverImgUrl
            ? `${item.coverImgUrl}?param=400y400`
            : null,
        count: Number(item?.trackCount ?? 0) || 0,
        description: `网易云 · ${String(item?.creator?.nickname ?? account.nickname)}`
      }))
      .filter((item) => item.id)
  }

  const qq = await qqApi()
  const res = await qq.user_playlist({ cookie })
  const raw: any = res?.body?.data ?? res?.body ?? {}
  const list: any[] =
    raw?.v_playlist ??
    raw?.v_list ??
    raw?.playlists ??
    raw?.data?.v_list ??
    raw?.data?.v_playlist ??
    raw?.data?.playlists ??
    raw?.data?.data?.v_list ??
    []
  if (!Array.isArray(list)) throw new Error('没有读取到 QQ 音乐歌单')
  return list
    .map((item) => ({
      source: 'qq' as const,
      id: String(item?.tid ?? item?.dissid ?? item?.dirId ?? item?.id ?? ''),
      name: String(item?.dirName ?? item?.dissname ?? item?.name ?? item?.title ?? 'QQ 音乐歌单'),
      cover:
        typeof item?.picUrl === 'string' && item.picUrl
          ? item.picUrl.replace(/^http:\/\//i, 'https://')
          : typeof item?.bigpicUrl === 'string' && item.bigpicUrl
            ? item.bigpicUrl.replace(/^http:\/\//i, 'https://')
            : typeof item?.logo === 'string' && item.logo
              ? item.logo.replace(/^http:\/\//i, 'https://')
              : null,
      count: Number(item?.songNum ?? item?.song_count ?? item?.songnum ?? item?.count ?? 0) || 0,
      description: 'QQ 音乐 · 我的歌单'
    }))
    .filter((item) => item.id)
}
