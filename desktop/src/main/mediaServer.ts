import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import type { AddressInfo } from 'node:net'
import type { Store } from './store'
import { audioMime } from './scanner'

const IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif'
}

function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | 'invalid' {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match) return 'invalid'
  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') return 'invalid'
  let start: number
  let end: number
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid'
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 'invalid'
    if (start >= size) return 'invalid'
    end = Math.min(end, size - 1)
    if (end < start) return 'invalid'
  }
  return { start, end }
}

export class MediaServer {
  readonly token = crypto.randomBytes(16).toString('hex')
  private readonly online = new Map<string, { url: string; source: string }>()
  private server: http.Server
  private port = 0

  constructor(private readonly store: Store) {
    this.server = http.createServer((req, res) => {
      void this.handle(req, res)
    })
  }

  registerOnline(id: string, url: string, source = 'qq'): void {
    this.online.set(id, { url, source })
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(0, '127.0.0.1', () => resolve())
    })
    this.port = (this.server.address() as AddressInfo).port
  }

  get base(): string {
    return `http://127.0.0.1:${this.port}/${this.token}`
  }

  private setCors(res: http.ServerResponse): void {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Range, Accept, Content-Type')
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length')
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    this.setCors(res)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      res.end()
      return
    }
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      res.writeHead(400)
      res.end()
      return
    }
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] !== this.token) {
      res.writeHead(403)
      res.end('forbidden')
      return
    }
    const kind = parts[1]
    if (kind === 'media') {
      await this.serveMedia(parts[2], req, res)
      return
    }
    if (kind === 'cover') {
      await this.serveCover(parts[2], req, res)
      return
    }
    if (kind === 'health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }
    res.writeHead(404)
    res.end('not found')
  }

  private async serveMedia(
    id: string | undefined,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    if (!id) {
      res.writeHead(404)
      res.end()
      return
    }
    const track = this.store.getTrackMap().get(id)
    if (!track) {
      const remote = this.online.get(id)
      if (remote) {
        await this.serveOnline(remote.url, remote.source, req, res)
        return
      }
      res.writeHead(404)
      res.end()
      return
    }
    let stat: fs.Stats
    try {
      stat = await fsp.stat(track.path)
    } catch {
      res.writeHead(404)
      res.end()
      return
    }
    const size = stat.size
    const range = parseRange(req.headers.range, size)
    if (range === 'invalid') {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` })
      res.end()
      return
    }
    const headers: http.OutgoingHttpHeaders = {
      'Content-Type': audioMime(track.path),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    }
    let stream: fs.ReadStream
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`
      headers['Content-Length'] = range.end - range.start + 1
      res.writeHead(206, headers)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      stream = fs.createReadStream(track.path, { start: range.start, end: range.end })
    } else {
      headers['Content-Length'] = size
      res.writeHead(200, headers)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      stream = fs.createReadStream(track.path)
    }
    stream.on('error', () => {
      res.destroy()
    })
    stream.pipe(res)
  }

  private async serveOnline(
    target: string,
    source: string,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    let upstream: Response
    try {
      upstream = await fetch(target, {
        headers: {
          Referer: source === 'netease' ? 'https://music.163.com/' : 'https://y.qq.com/',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: '*/*',
          ...(req.headers.range ? { Range: req.headers.range } : {})
        },
        signal: AbortSignal.timeout(30000)
      })
    } catch {
      res.writeHead(502)
      res.end('upstream failed')
      return
    }
    if (!upstream.ok || !upstream.body) {
      res.writeHead(upstream.status === 404 ? 404 : 502)
      res.end('upstream failed')
      return
    }
    const headers: http.OutgoingHttpHeaders = {
      'Content-Type': upstream.headers.get('content-type') ?? 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    }
    const length = upstream.headers.get('content-length')
    const range = upstream.headers.get('content-range')
    if (length) headers['Content-Length'] = length
    if (range) headers['Content-Range'] = range
    res.writeHead(upstream.status, headers)
    if (req.method === 'HEAD') {
      await upstream.body.cancel()
      res.end()
      return
    }
    const stream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0])
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  }

  private async serveCover(
    name: string | undefined,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    if (!name || name.includes('..') || /[\\/]/.test(name)) {
      res.writeHead(404)
      res.end()
      return
    }
    const file = path.join(this.store.coversDir, name)
    try {
      const stat = await fsp.stat(file)
      if (!stat.isFile()) throw new Error('not a file')
      res.writeHead(200, {
        'Content-Type': IMAGE_MIME[path.extname(name).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'public, max-age=31536000, immutable'
      })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(file).pipe(res)
    } catch {
      res.writeHead(404)
      res.end()
    }
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }
}
