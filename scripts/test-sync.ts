// Test della logica di unione (npx tsx scripts/test-sync.ts)
import assert from 'node:assert/strict'
import { unisci, uguali, VUOTO, type Dati } from '../src/lib/merge'
import type { Tuffo } from '../src/lib/db'

const T = (uid: string, quando: string, extra: Partial<Tuffo> = {}): Tuffo => ({
  uid, aggiornatoIl: quando, creatoIl: quando, data: '2026-12-01', atleta: 'Simone', disciplina: 'DYNB', vasca: 25,
  distanza: 50, nuoto: [20.1, 21.2], virate: [2.1], ...extra,
})
const D = (p: Partial<Dati>): Dati => ({ ...VUOTO, ...p })
let n = 0
const test = (nome: string, f: () => void) => { f(); n++; console.log('ok -', nome) }

test('prima sincronizzazione: remoto vuoto, carica tutto il locale', () => {
  const l = D({ tuffi: [T('a', '2026-12-01T10:00:00Z'), T('b', '2026-12-01T10:00:00Z', { distanza: 75, nuoto: [1, 2, 3] })] })
  const { dati } = unisci(l, VUOTO)
  assert.equal(dati.tuffi.length, 2)
})

test('stesso Excel importato su due dispositivi (uid diversi): nessun doppione, uid remoto', () => {
  const r = D({ tuffi: [T('r1', '2026-12-01T10:00:00Z'), T('r2', '2026-12-01T10:00:00Z', { distanza: 75, nuoto: [1, 2, 3] })] })
  const l = D({ tuffi: [T('l1', '2026-12-02T10:00:00Z'), T('l2', '2026-12-02T10:00:00Z', { distanza: 75, nuoto: [1, 2, 3] })] })
  const { dati, rinomina } = unisci(l, r)
  assert.equal(dati.tuffi.length, 2)
  assert.deepEqual([...rinomina.entries()].sort(), [['l1', 'r1'], ['l2', 'r2']])
  assert.deepEqual(dati.tuffi.map((t) => t.uid).sort(), ['r1', 'r2'])
})

test('ripetute con tempi quasi uguali: abbinate una a una, nessuna persa', () => {
  const rip = (uid: string, q: string, x: number) => T(uid, q, { distanza: 25, nuoto: [x], virate: [] })
  const r = D({ tuffi: [rip('r1', '2026-12-01T10:00:00Z', 16.35), rip('r2', '2026-12-01T10:00:00Z', 16.42)] })
  const l = D({ tuffi: [rip('l1', '2026-12-01T10:00:00Z', 16.42), rip('l2', '2026-12-01T10:00:00Z', 16.35)] })
  const { dati, rinomina } = unisci(l, r)
  assert.equal(dati.tuffi.length, 2)
  assert.equal(rinomina.get('l1'), 'r2')
  assert.equal(rinomina.get('l2'), 'r1')
})

test('tuffi nuovi su entrambi i dispositivi: tenuti tutti', () => {
  const r = D({ tuffi: [T('r1', '2026-12-01T10:00:00Z', { atleta: 'Elisa' })] })
  const l = D({ tuffi: [T('l1', '2026-12-01T11:00:00Z', { atleta: 'Mathias' })] })
  assert.equal(unisci(l, r).dati.tuffi.length, 2)
})

test('stesso tuffo modificato su due dispositivi: vince la modifica più recente', () => {
  const r = D({ tuffi: [T('x', '2026-12-01T12:00:00Z', { note: 'dal telefono' })] })
  const l = D({ tuffi: [T('x', '2026-12-01T11:00:00Z', { note: 'dal PC' })] })
  assert.equal(unisci(l, r).dati.tuffi[0].note, 'dal telefono')
  assert.equal(unisci(r, l).dati.tuffi[0].note, 'dal telefono')
})

test('eliminato su un dispositivo, versione vecchia sull\'altro: resta eliminato', () => {
  const r = D({ tuffi: [], eliminati: [{ uid: 'x', quando: '2026-12-01T12:00:00Z' }] })
  const l = D({ tuffi: [T('x', '2026-12-01T10:00:00Z')] })
  const { dati } = unisci(l, r)
  assert.equal(dati.tuffi.length, 0)
  assert.equal(dati.eliminati.length, 1)
})

test('modificato dopo l\'eliminazione altrove: il tuffo non si perde', () => {
  const r = D({ eliminati: [{ uid: 'x', quando: '2026-12-01T12:00:00Z' }] })
  const l = D({ tuffi: [T('x', '2026-12-01T13:00:00Z', { note: 'corretto dopo' })] })
  const { dati } = unisci(l, r)
  assert.equal(dati.tuffi.length, 1)
  assert.equal(dati.eliminati.length, 0)
})

test('un tuffo eliminato non viene "riabbinato" a uno uguale', () => {
  const r = D({ tuffi: [T('r1', '2026-12-01T10:00:00Z')] })
  const l = D({ tuffi: [], eliminati: [{ uid: 'r1', quando: '2026-12-01T11:00:00Z' }] })
  assert.equal(unisci(l, r).dati.tuffi.length, 0)
})

test('preferiti: vince la modifica più recente', () => {
  const r = D({ atleti: [{ nome: 'Simone', preferito: 1, aggiornatoIl: '2026-12-01T10:00:00Z' }] })
  const l = D({ atleti: [{ nome: 'simone', aggiornatoIl: '2026-12-01T11:00:00Z' }, { nome: 'Luca', aggiornatoIl: '2026-12-01T09:00:00Z' }] })
  const { dati } = unisci(l, r)
  assert.equal(dati.atleti.length, 2)
  assert.equal(dati.atleti.find((a) => a.nome.toLowerCase() === 'simone')!.preferito, undefined)
})

test('unione idempotente e simmetrica sul risultato', () => {
  const a = D({ tuffi: [T('a', '2026-12-01T10:00:00Z'), T('b', '2026-12-01T10:00:00Z', { distanza: 100, nuoto: [1, 2, 3, 4] })], eliminati: [{ uid: 'z', quando: '2026-12-01T10:00:00Z' }] })
  const b = D({ tuffi: [T('c', '2026-12-01T10:00:00Z', { atleta: 'Elisa' })] })
  const ab = unisci(a, b).dati
  assert.ok(uguali(unisci(ab, ab).dati, ab))
  assert.ok(uguali(unisci(ab, a).dati, ab))
  assert.ok(uguali(unisci(b, ab).dati, ab))
})

console.log(`\n${n} test superati`)
