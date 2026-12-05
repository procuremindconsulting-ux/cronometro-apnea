import Dexie, { type EntityTable } from 'dexie'

export type Disciplina = 'DYNB' | 'DYN' | 'DNF' | ''
export const DISCIPLINE: Disciplina[] = ['DYNB', 'DYN', 'DNF']

export interface Tuffo {
  id?: number
  data: string // yyyy-mm-dd
  atleta: string
  disciplina: Disciplina
  vasca: 25 | 50
  numero?: number // apnea # della giornata
  distanza: number // metri
  /** tempi di nuoto: da partenza/ripartenza al muro successivo (ultimo può essere parziale) */
  nuoto: number[]
  /** tempi di virata: dal tocco a muro alla ripartenza; null = intertempo mancante */
  virate: (number | null)[]
  /** dal tocco dell'ultimo muro all'uscita (solo se il tuffo termina a muro) */
  uscita?: number
  note?: string
  /** modello di pinna / monopinna (es. "C4 250 Carbon") */
  attrezzo?: string
  creatoIl: string
  /** identificativo stabile tra dispositivi (sincronizzazione) */
  uid?: string
  /** ultima modifica (ISO): in caso di conflitto vince la più recente */
  aggiornatoIl?: string
}

/** Tuffo eliminato: serve a propagare l'eliminazione agli altri dispositivi. */
export interface Eliminato {
  uid: string
  quando: string
}

export interface Atleta {
  id?: number
  nome: string
  /** posizione tra i preferiti (1 = primo); assente = non preferito */
  preferito?: number
  aggiornatoIl?: string
}

const PREFERITI_INIZIALI = ['Simone', 'Mathias', 'Elisa', 'Cristian', 'Gabriele']

const db = new Dexie('cronometro-apnea') as Dexie & {
  tuffi: EntityTable<Tuffo, 'id'>
  atleti: EntityTable<Atleta, 'id'>
  eliminati: EntityTable<Eliminato, 'uid'>
}

export const nuovoUid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`

/** Transazioni marcate così (dalla sincronizzazione) non aggiornano la data di modifica. */
export const MARCA_SYNC = '__sync'

db.version(1).stores({
  tuffi: '++id, data, atleta, disciplina, vasca',
  atleti: '++id, &nome',
})

db.version(2)
  .stores({ tuffi: '++id, data, atleta, disciplina, vasca, attrezzo', atleti: '++id, &nome' })
  .upgrade(async (tx) => {
    // crea le schede atleta mancanti (dai tuffi già salvati) e imposta i preferiti iniziali
    const tuffi = await tx.table<Tuffo>('tuffi').toArray()
    const atleti = tx.table<Atleta>('atleti')
    const nomi = new Set((await atleti.toArray()).map((a) => a.nome.toLowerCase()))
    for (const n of new Set(tuffi.map((t) => t.atleta)))
      if (!nomi.has(n.toLowerCase())) {
        await atleti.add({ nome: n })
        nomi.add(n.toLowerCase())
      }
    for (const [i, n] of PREFERITI_INIZIALI.entries()) {
      const a = await atleti.where('nome').equalsIgnoreCase(n).first()
      if (a) await atleti.update(a.id!, { preferito: i + 1 })
      else await atleti.add({ nome: n, preferito: i + 1 })
    }
  })

db.version(3)
  .stores({
    tuffi: '++id, uid, data, atleta, disciplina, vasca, attrezzo',
    atleti: '++id, &nome',
    eliminati: '&uid',
  })
  .upgrade(async (tx) => {
    await tx.table<Tuffo>('tuffi').toCollection().modify((t) => {
      t.uid ??= nuovoUid()
      t.aggiornatoIl ??= t.creatoIl
    })
    await tx.table<Atleta>('atleti').toCollection().modify((a) => {
      a.aggiornatoIl ??= new Date(0).toISOString()
    })
  })

// ogni scrittura locale riceve uid e data di modifica; quelle della sincronizzazione restano com'erano
const daSync = (tx: unknown) => !!(tx as Record<string, unknown> | undefined)?.[MARCA_SYNC]
db.tuffi.hook('creating', (_pk, obj, tx) => {
  obj.uid ??= nuovoUid()
  if (!daSync(tx) || !obj.aggiornatoIl) obj.aggiornatoIl = new Date().toISOString()
})
db.tuffi.hook('updating', (_mods, _pk, _obj, tx) => (daSync(tx) ? undefined : { aggiornatoIl: new Date().toISOString() }))
db.atleti.hook('creating', (_pk, obj, tx) => {
  if (!daSync(tx) || !obj.aggiornatoIl) obj.aggiornatoIl = new Date().toISOString()
})
db.atleti.hook('updating', (_mods, _pk, _obj, tx) => (daSync(tx) ? undefined : { aggiornatoIl: new Date().toISOString() }))

/** Elimina tuffi lasciando traccia, così l'eliminazione arriva anche agli altri dispositivi. */
export async function eliminaTuffi(tuffi: Tuffo[]) {
  const quando = new Date().toISOString()
  await db.transaction('rw', db.tuffi, db.eliminati, async () => {
    await db.eliminati.bulkPut(tuffi.filter((t) => t.uid).map((t) => ({ uid: t.uid!, quando })))
    await db.tuffi.bulkDelete(tuffi.map((t) => t.id!))
  })
}

// su un'installazione nuova (nessun dato) i preferiti iniziali vengono creati qui
db.on('populate', (tx) => {
  PREFERITI_INIZIALI.forEach((nome, i) => tx.table('atleti').add({ nome, preferito: i + 1 }))
})

/** Preferiti nell'ordine scelto, poi gli altri in ordine alfabetico. */
export function ordinaNomi(nomi: string[], atleti: Atleta[]): string[] {
  const rank = new Map(atleti.filter((a) => a.preferito).map((a) => [a.nome.toLowerCase(), a.preferito!]))
  return [...new Set(nomi)].sort((a, b) => {
    const ra = rank.get(a.toLowerCase()) ?? Infinity
    const rb = rank.get(b.toLowerCase()) ?? Infinity
    return ra !== rb ? ra - rb : a.localeCompare(b)
  })
}

export async function impostaPreferito(nome: string, si: boolean) {
  await assicuraAtleta(nome)
  const a = (await db.atleti.where('nome').equalsIgnoreCase(nome).first())!
  if (!si) return db.atleti.update(a.id!, { preferito: undefined })
  const max = Math.max(0, ...(await db.atleti.toArray()).map((x) => x.preferito ?? 0))
  return db.atleti.update(a.id!, { preferito: max + 1 })
}

export async function assicuraAtleta(nome: string) {
  const n = nome.trim()
  if (!n) return
  const esiste = await db.atleti.where('nome').equalsIgnoreCase(n).first()
  if (!esiste) await db.atleti.add({ nome: n })
}

export default db
