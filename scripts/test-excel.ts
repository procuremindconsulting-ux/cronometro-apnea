// Prova import del vecchio Training Database + export + re-import (npx tsx scripts/test-excel.ts <file.xlsx> <out.xlsx>)
import { readFileSync, writeFileSync } from 'node:fs'
import { importaExcel, esportaExcel } from '../src/lib/excel'
import { analizza, statistiche } from '../src/lib/stats'

const [src, out] = process.argv.slice(2)
const buf = readFileSync(src)
const { tuffi, scartate } = await importaExcel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
console.log('tuffi', tuffi.length, 'scartate', scartate)
for (const t of tuffi.slice(0, 3).concat(tuffi.filter((t) => t.distanza % 25 !== 0).slice(0, 3))) {
  const a = analizza(t)
  console.log(t.data, t.atleta, t.distanza, JSON.stringify(t.nuoto), JSON.stringify(t.virate), t.uscita, 'tot', a.totale.toFixed(1), 'passo', a.passoMedio.toFixed(2), 'vl', a.velLorda.toFixed(3), a.parziale)
}
const s = statistiche(tuffi.filter((t) => t.atleta === 'Simone'))!
console.log('Simone', { tuffi: s.tuffi, passo: s.passoMedio, virata: s.viratamedia, vl: s.velLorda, vn: s.velNetta, stima100: s.proiezione(100), perVasca: s.perVasca.map((p) => p.media.toFixed(1)) })
const blob = await esportaExcel(tuffi)
writeFileSync(out, Buffer.from(await blob.arrayBuffer()))
const ob = readFileSync(out)
const re = await importaExcel(ob.buffer.slice(ob.byteOffset, ob.byteOffset + ob.byteLength))
const firma = (t: any) => `${t.data}|${t.atleta}|${t.distanza}|${t.nuoto.join(',')}|${t.virate.join(',')}|${t.uscita}`
const a = new Set(tuffi.map(firma)); const b = re.tuffi.map(firma)
console.log('reimport', re.tuffi.length, 'uguali', b.filter((x) => a.has(x)).length)
