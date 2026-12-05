import Dexie, { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import db, { MARCA_SYNC, type Tuffo } from './db'
import { normalizza, unisci, uguali, VUOTO, type Dati } from './merge'

/**
 * Sincronizzazione con un repository GitHub privato: un file JSON con tuffi, eliminazioni e atleti.
 * Ad ogni sincronizzazione: scarica il file, lo unisce ai dati locali (vince la modifica più recente,
 * nessun tuffo perso), salva il risultato in locale e, se è cambiato, lo ricarica su GitHub.
 */

export interface Config {
  token: string
  repo: string // "utente/repository"
  percorso: string
  api: string
}
export const REPO_PREDEFINITO = 'procuremindconsulting-ux/cronometro-apnea-dati'
const CHIAVE_CONFIG = 'sync.config'
const CHIAVE_HASH = 'sync.ultimoHash'
const CHIAVE_ULTIMA = 'sync.ultima'

export type Fase = 'spento' | 'sincronizzato' | 'in attesa' | 'in corso' | 'errore'
export interface Stato {
  fase: Fase
  messaggio: string
  ultima?: string // ISO dell'ultima sincronizzazione riuscita
}

// ---------- configurazione

export function leggiConfig(): Config | null {
  try {
    const c = JSON.parse(localStorage.getItem(CHIAVE_CONFIG) ?? 'null') as Partial<Config> | null
    if (!c?.token || !c.repo) return null
    return { token: c.token, repo: c.repo, percorso: c.percorso || 'dati.json', api: c.api || 'https://api.github.com' }
  } catch {
    return null
  }
}

export function salvaConfig(c: Pick<Config, 'token' | 'repo'> & Partial<Config>) {
  localStorage.setItem(CHIAVE_CONFIG, JSON.stringify({ ...c, token: c.token.trim(), repo: c.repo.trim() }))
  localStorage.removeItem(CHIAVE_HASH)
  imposta({ fase: 'in attesa', messaggio: 'Collegamento…' })
  void sincronizza()
}

export function scollega() {
  localStorage.removeItem(CHIAVE_CONFIG)
  localStorage.removeItem(CHIAVE_HASH)
  imposta({ fase: 'spento', messaggio: 'Sincronizzazione non attiva' })
}

// ---------- stato osservabile

let stato: Stato = { fase: 'spento', messaggio: 'Sincronizzazione non attiva', ultima: localStorage.getItem(CHIAVE_ULTIMA) ?? undefined }
const ascoltatori = new Set<() => void>()
function imposta(s: Partial<Stato>) {
  stato = { ...stato, ...s }
  ascoltatori.forEach((f) => f())
}
export function useStatoSync(): Stato {
  return useSyncExternalStore(
    (f) => {
      ascoltatori.add(f)
      return () => ascoltatori.delete(f)
    },
    () => stato,
  )
}

// ---------- GitHub API

class ErroreSync extends Error {
  readonly tipo: 'rete' | 'conflitto' | 'auth' | 'altro'
  constructor(msg: string, tipo: ErroreSync['tipo']) {
    super(msg)
    this.tipo = tipo
  }
}

function aBase64(testo: string) {
  const bytes = new TextEncoder().encode(testo)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
function daBase64(b64: string) {
  const bin = atob(b64.replace(/\s/g, ''))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

async function chiama(cfg: Config, percorso: string, init: RequestInit & { raw?: boolean } = {}) {
  try {
    return await fetch(`${cfg.api}/repos/${cfg.repo}${percorso}`, {
      ...init,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: init.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
  } catch {
    throw new ErroreSync('Nessuna connessione', 'rete')
  }
}

async function erroreHttp(r: Response): Promise<ErroreSync> {
  if (r.status === 401) return new ErroreSync('Token non valido o scaduto', 'auth')
  if (r.status === 403) return new ErroreSync('Il token non ha il permesso di scrittura (Contents: Read and write)', 'auth')
  if (r.status === 409 || r.status === 412) return new ErroreSync('Conflitto', 'conflitto')
  if (r.status === 422) {
    const testo = await r.text().catch(() => '')
    if (/sha/i.test(testo)) return new ErroreSync('Conflitto', 'conflitto')
    return new ErroreSync(`GitHub: ${testo.slice(0, 120)}`, 'altro')
  }
  return new ErroreSync(`GitHub ha risposto ${r.status}`, 'altro')
}

async function scarica(cfg: Config): Promise<{ dati: Dati; sha: string | null }> {
  const r = await chiama(cfg, `/contents/${encodeURIComponent(cfg.percorso)}`)
  if (r.status === 404) {
    // file non ancora creato… oppure repository inesistente / token senza accesso
    const repo = await chiama(cfg, '')
    if (!repo.ok) throw new ErroreSync(`Repository ${cfg.repo} non trovato, o il token non ha accesso`, 'auth')
    return { dati: VUOTO, sha: null }
  }
  if (!r.ok) throw await erroreHttp(r)
  const j = (await r.json()) as { content?: string; sha: string; size: number }
  let testo = j.content ? daBase64(j.content) : ''
  if (!testo && j.size > 0) {
    // file oltre 1 MB: il contenuto va chiesto "raw"
    const raw = await chiama(cfg, `/contents/${encodeURIComponent(cfg.percorso)}`, { raw: true })
    if (!raw.ok) throw await erroreHttp(raw)
    testo = await raw.text()
  }
  const d = (testo ? JSON.parse(testo) : VUOTO) as Partial<Dati>
  return { dati: { versione: 1, tuffi: d.tuffi ?? [], eliminati: d.eliminati ?? [], atleti: d.atleti ?? [] }, sha: j.sha }
}

async function carica(cfg: Config, dati: Dati, sha: string | null) {
  const contenuto = { ...dati, aggiornatoIl: new Date().toISOString() }
  const r = await chiama(cfg, `/contents/${encodeURIComponent(cfg.percorso)}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: `Sync ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${dati.tuffi.length} tuffi`,
      content: aBase64(JSON.stringify(contenuto, null, 1)),
      ...(sha ? { sha } : {}),
    }),
  })
  if (!r.ok) throw await erroreHttp(r)
}

// ---------- dati locali

async function leggiLocale(): Promise<Dati> {
  const [tuffi, eliminati, atleti] = await Promise.all([db.tuffi.toArray(), db.eliminati.toArray(), db.atleti.toArray()])
  return { versione: 1, tuffi, eliminati, atleti }
}

/** Hash veloce (cyrb53) dello stato locale, per capire se ci sono modifiche da caricare. */
function hash(d: Dati) {
  const s = JSON.stringify(normalizza(d))
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** Unisce i dati remoti con quelli locali dentro una transazione e salva il risultato in locale. */
async function applicaInLocale(remoto: Dati): Promise<Dati> {
  return db.transaction('rw', db.tuffi, db.atleti, db.eliminati, async () => {
    ;(Dexie.currentTransaction as unknown as Record<string, boolean>)[MARCA_SYNC] = true
    const locale = await leggiLocale()
    const { dati, rinomina } = unisci(locale, remoto)

    const perUid = new Map<string, Tuffo>()
    for (const t of locale.tuffi) perUid.set(rinomina.get(t.uid!) ?? t.uid!, t)
    const tenuti = new Set<string>()
    for (const m of dati.tuffi) {
      tenuti.add(m.uid!)
      const l = perUid.get(m.uid!)
      if (!l) await db.tuffi.add({ ...m })
      else if (l.uid !== m.uid || JSON.stringify(normalizza({ ...VUOTO, tuffi: [l] })) !== JSON.stringify(normalizza({ ...VUOTO, tuffi: [m] })))
        await db.tuffi.put({ ...m, id: l.id })
    }
    const daTogliere = [...perUid.entries()].filter(([uid]) => !tenuti.has(uid)).map(([, t]) => t.id!)
    if (daTogliere.length) await db.tuffi.bulkDelete(daTogliere)

    await db.eliminati.clear()
    await db.eliminati.bulkPut(dati.eliminati)

    const atletiLocali = new Map(locale.atleti.map((a) => [a.nome.trim().toLowerCase(), a]))
    for (const a of dati.atleti) {
      const l = atletiLocali.get(a.nome.trim().toLowerCase())
      if (!l) await db.atleti.add({ ...a })
      else if (l.nome !== a.nome || l.preferito !== a.preferito || l.aggiornatoIl !== a.aggiornatoIl) await db.atleti.put({ ...a, id: l.id })
    }
    return dati
  })
}

// ---------- sincronizzazione

let inCorso: Promise<void> | null = null
let ancora = false

export function sincronizza(): Promise<void> {
  if (inCorso) {
    ancora = true
    return inCorso
  }
  inCorso = esegui().finally(() => {
    inCorso = null
    if (ancora) {
      ancora = false
      void sincronizza()
    }
  })
  return inCorso
}

async function esegui() {
  const cfg = leggiConfig()
  if (!cfg) return imposta({ fase: 'spento', messaggio: 'Sincronizzazione non attiva' })
  if (!navigator.onLine) return imposta({ fase: 'in attesa', messaggio: 'Offline: le modifiche verranno caricate al ritorno della rete' })
  imposta({ fase: 'in corso', messaggio: 'Sincronizzazione…' })
  try {
    for (let tentativo = 0; ; tentativo++) {
      const { dati: remoto, sha } = await scarica(cfg)
      const unito = await applicaInLocale(remoto)
      if (!uguali(unito, remoto)) {
        try {
          await carica(cfg, unito, sha)
        } catch (e) {
          // un altro dispositivo ha scritto nel frattempo: si riparte scaricando la sua versione
          if (e instanceof ErroreSync && e.tipo === 'conflitto' && tentativo < 4) continue
          throw e
        }
      }
      localStorage.setItem(CHIAVE_HASH, hash(unito))
      const ultima = new Date().toISOString()
      localStorage.setItem(CHIAVE_ULTIMA, ultima)
      imposta({ fase: 'sincronizzato', messaggio: `${unito.tuffi.length} tuffi sincronizzati`, ultima })
      return
    }
  } catch (e) {
    if (e instanceof ErroreSync && e.tipo === 'rete')
      imposta({ fase: 'in attesa', messaggio: 'Offline: le modifiche verranno caricate al ritorno della rete' })
    else imposta({ fase: 'errore', messaggio: (e as Error).message })
  }
}

let avviata = false
/** Da chiamare una volta all'avvio dell'app. */
export function avviaSync() {
  if (avviata) return
  avviata = true
  let timer: ReturnType<typeof setTimeout> | undefined
  // ogni modifica locale (salvataggio, modifica, eliminazione, import) viene caricata dopo 1,5 s
  liveQuery(leggiLocale).subscribe((d) => {
    if (!leggiConfig()) return
    if (hash(d) === localStorage.getItem(CHIAVE_HASH)) return
    if (stato.fase !== 'in corso') imposta({ fase: 'in attesa', messaggio: 'Modifiche da caricare' })
    clearTimeout(timer)
    timer = setTimeout(() => void sincronizza(), 1500)
  })
  window.addEventListener('online', () => void sincronizza())
  window.addEventListener('offline', () => leggiConfig() && imposta({ fase: 'in attesa', messaggio: 'Offline' }))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void sincronizza())
  // scarica periodicamente le novità degli altri dispositivi mentre l'app è aperta
  setInterval(() => document.visibilityState === 'visible' && void sincronizza(), 120_000)
  void sincronizza()
}
