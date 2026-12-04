/** 83.4 -> "1:23.4", 23.45 -> "23.5" */
export function tempo(sec: number | null | undefined, decimali = 1): string {
  if (sec == null || !isFinite(sec)) return '–'
  const neg = sec < 0
  const s = Math.abs(sec)
  const m = Math.floor(s / 60)
  const resto = s - m * 60
  const r = resto.toFixed(decimali)
  const txt = m > 0 ? `${m}:${r.padStart(decimali > 0 ? 3 + decimali : 2, '0')}` : r
  return neg ? `-${txt}` : txt
}

export function num(v: number | null | undefined, decimali = 2): string {
  if (v == null || !isFinite(v)) return '–'
  return v.toFixed(decimali).replace('.', ',')
}

export function perc(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return '–'
  return `${(v * 100).toFixed(1).replace('.', ',')}%`
}

export function oggi(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function dataIt(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export const r2 = (x: number) => Math.round(x * 100) / 100
