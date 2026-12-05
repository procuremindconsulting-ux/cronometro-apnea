import type { Atleta, Eliminato, Tuffo } from './db'

/** Contenuto del file dati.json nel repository privato. */
export interface Dati {
  versione: 1
  aggiornatoIl?: string
  tuffi: Tuffo[]
  eliminati: Eliminato[]
  atleti: Atleta[]
}

export const VUOTO: Dati = { versione: 1, tuffi: [], eliminati: [], atleti: [] }

const t0 = (s?: string) => (s ? Date.parse(s) || 0 : 0)
// stesso criterio dell'import Excel: tempi al decimo
export const firma = (t: Tuffo) => `${t.data}|${t.atleta.toLowerCase()}|${t.distanza}|${t.nuoto.map((n) => n.toFixed(1)).join(',')}`
const tempi = (t: Tuffo) => t.nuoto.map((n) => n.toFixed(2)).join(',')

/** Rimuove i campi locali (id) e ordina, per confronti stabili e un file leggibile. */
export function normalizza(d: Dati): Dati {
  const pulisci = <T extends { id?: number }>(x: T) => {
    const { id: _id, ...resto } = x
    return Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== undefined)) as Omit<T, 'id'>
  }
  return {
    versione: 1,
    tuffi: d.tuffi.map(pulisci).sort((a, b) => a.uid!.localeCompare(b.uid!)) as Tuffo[],
    eliminati: [...d.eliminati].sort((a, b) => a.uid.localeCompare(b.uid)),
    atleti: d.atleti.map(pulisci).sort((a, b) => a.nome.toLowerCase().localeCompare(b.nome.toLowerCase())) as Atleta[],
  }
}

export const uguali = (a: Dati, b: Dati) => JSON.stringify(normalizza(a)) === JSON.stringify(normalizza(b))

/**
 * Unisce i dati locali e quelli remoti:
 * - per ogni tuffo (uid) vince la versione modificata più di recente;
 * - un tuffo eliminato resta eliminato, a meno che sia stato modificato dopo l'eliminazione;
 * - tuffi uguali creati su dispositivi diversi senza uid comune (es. stesso Excel importato su telefono e PC)
 *   vengono riconosciuti e tenuti una volta sola, con l'uid remoto;
 * - nessun tuffo viene perso: ciò che esiste da una parte sola viene tenuto.
 * Restituisce anche, per i tuffi locali, l'uid che devono assumere.
 */
export function unisci(locale: Dati, remoto: Dati): { dati: Dati; rinomina: Map<string, string> } {
  // eliminazioni: unione, vince la più recente
  const eliminati = new Map<string, Eliminato>()
  for (const e of [...remoto.eliminati, ...locale.eliminati])
    if (!eliminati.has(e.uid) || t0(e.quando) > t0(eliminati.get(e.uid)!.quando)) eliminati.set(e.uid, e)

  // abbina i tuffi presenti da una parte sola ma uguali (firma), uno a uno
  const uidRemoti = new Set(remoto.tuffi.map((t) => t.uid!))
  const uidLocali = new Set(locale.tuffi.map((t) => t.uid!))
  const soloRemoti = new Map<string, Tuffo[]>()
  for (const t of remoto.tuffi) if (!uidLocali.has(t.uid!)) soloRemoti.set(firma(t), [...(soloRemoti.get(firma(t)) ?? []), t])
  const rinomina = new Map<string, string>()
  for (const t of locale.tuffi) {
    if (uidRemoti.has(t.uid!) || eliminati.has(t.uid!)) continue
    const candidati = soloRemoti.get(firma(t))
    if (!candidati?.length) continue
    const i = Math.max(0, candidati.findIndex((c) => tempi(c) === tempi(t)))
    rinomina.set(t.uid!, candidati.splice(i, 1)[0].uid!)
  }

  // per uid vince la modifica più recente (a parità, il remoto)
  const tuffi = new Map<string, Tuffo>()
  for (const t of remoto.tuffi) tuffi.set(t.uid!, t)
  for (const l of locale.tuffi) {
    const uid = rinomina.get(l.uid!) ?? l.uid!
    const r = tuffi.get(uid)
    if (!r || t0(l.aggiornatoIl) > t0(r.aggiornatoIl)) tuffi.set(uid, { ...l, uid })
  }
  for (const [uid, t] of tuffi) {
    const e = eliminati.get(uid)
    if (e && t0(e.quando) >= t0(t.aggiornatoIl)) tuffi.delete(uid)
  }
  // un tuffo modificato dopo l'eliminazione torna in vita: l'eliminazione non vale più
  for (const uid of tuffi.keys()) eliminati.delete(uid)

  // atleti (per nome, senza distinzione maiuscole): vince la modifica più recente
  const atleti = new Map<string, Atleta>()
  for (const a of [...remoto.atleti, ...locale.atleti]) {
    const k = a.nome.trim().toLowerCase()
    const prec = atleti.get(k)
    if (!prec || t0(a.aggiornatoIl) > t0(prec.aggiornatoIl)) atleti.set(k, a)
  }

  return {
    dati: normalizza({ versione: 1, tuffi: [...tuffi.values()], eliminati: [...eliminati.values()], atleti: [...atleti.values()] }),
    rinomina,
  }
}
