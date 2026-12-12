let base = ''

export function setMediaBase(value: string): void {
  base = value.replace(/\/$/, '')
}

export function trackUrl(id: string): string {
  return `${base}/media/${encodeURIComponent(id)}`
}

export function coverUrl(cover: string | null | undefined): string | null {
  if (!cover) return null
  if (/^https?:\/\//i.test(cover)) return cover
  return `${base}/cover/${encodeURIComponent(cover)}`
}
