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
  creatoIl: string
}

export interface Atleta {
  id?: number
  nome: string
}

const db = new Dexie('cronometro-apnea') as Dexie & {
  tuffi: EntityTable<Tuffo, 'id'>
  atleti: EntityTable<Atleta, 'id'>
}

db.version(1).stores({
  tuffi: '++id, data, atleta, disciplina, vasca',
  atleti: '++id, &nome',
})

export async function assicuraAtleta(nome: string) {
  const n = nome.trim()
  if (!n) return
  const esiste = await db.atleti.where('nome').equalsIgnoreCase(n).first()
  if (!esiste) await db.atleti.add({ nome: n })
}

export default db
