import type ExcelJS from 'exceljs'
import type { Disciplina, Tuffo } from './db'
import { analizza, statistiche } from './stats'
import { r2 } from './format'

export async function carica() {
  try {
    const mod = await import('exceljs')
    return (mod.default ?? mod) as typeof ExcelJS
  } catch (e) {
    // dopo un aggiornamento dell'app la pagina aperta cerca file che non esistono più:
    // si ricarica una volta sulla versione nuova (i cronometri in corso sono salvati e non si perdono)
    const ultimo = Number(sessionStorage.getItem('ricaricaExcel') ?? 0)
    if (Date.now() - ultimo > 60_000) {
      sessionStorage.setItem('ricaricaExcel', String(Date.now()))
      location.reload()
      throw new Error("L'app è stata aggiornata e si sta ricaricando: ripeti l'operazione.")
    }
    throw e
  }
}

function valore(c: ExcelJS.CellValue): unknown {
  if (c && typeof c === 'object' && !(c instanceof Date)) {
    if ('result' in c) return (c as { result?: unknown }).result
    if ('richText' in c) return (c as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join('')
    if ('text' in c) return (c as { text: string }).text
  }
  return c
}
const numero = (v: unknown): number | null => {
  if (typeof v === 'number' && isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v.replace(',', '.')))) return Number(v.replace(',', '.'))
  return null
}
function dataIso(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime()))
    return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`
  if (typeof v === 'string') {
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/) ?? null
    if (m) return `${m[1]}-${m[2]}-${m[3]}`
    const it = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    if (it) return `${it[3]}-${it[2].padStart(2, '0')}-${it[1].padStart(2, '0')}`
  }
  return null
}
function disciplina(v: unknown): Disciplina {
  const s = String(v ?? '').trim().toUpperCase()
  return s === 'DYNB' || s === 'DYN' || s === 'DNF' ? s : ''
}

export interface EsitoImport {
  tuffi: Tuffo[]
  scartate: number
  /** campi presenti come colonne nel file: solo questi possono sovrascrivere i tuffi già in archivio */
  campi: Set<'disciplina' | 'attrezzo' | 'note' | 'numero' | 'uscita' | 'vasca'>
}

/**
 * Legge sia il vecchio "Training Database.xlsx" (colonne 25, 25v, 50, 50v…)
 * sia il file esportato da questa app (colonne N1, V1, N2, V2…).
 */
export async function importaExcel(file: ArrayBuffer): Promise<EsitoImport> {
  const Excel = await carica()
  const wb = new Excel.Workbook()
  await wb.xlsx.load(file)
  const tuffi: Tuffo[] = []
  let scartate = 0
  const campi: EsitoImport['campi'] = new Set()
  const adesso = new Date().toISOString()

  wb.eachSheet((ws) => {
    // trova la riga di intestazione
    let header: string[] | null = null
    let headerRow = 0
    ws.eachRow((row, r) => {
      if (header) return
      const vals = (row.values as ExcelJS.CellValue[]).map((v) => String(valore(v) ?? '').trim())
      if (vals.includes('Atleta') && (vals.includes('25') || vals.includes('N1'))) {
        header = vals
        headerRow = r
      }
    })
    if (!header) return
    const h: string[] = header
    const col = (nome: string) => h.indexOf(nome)
    const nuovo = h.includes('N1')
    if (h.includes('Specialità')) campi.add('disciplina')
    if (h.includes('Attrezzo')) campi.add('attrezzo')
    if (h.includes('Note')) campi.add('note')
    if (h.includes('Apnea #')) campi.add('numero')
    if (h.includes('Uscita (s)') || !nuovo) campi.add('uscita')
    if (h.includes('Vasca (m)')) campi.add('vasca')

    ws.eachRow((row, r) => {
      if (r <= headerRow) return
      const v = row.values as ExcelJS.CellValue[]
      const get = (nome: string) => (col(nome) >= 0 ? valore(v[col(nome)]) : undefined)
      const atleta = String(get('Atleta') ?? '').trim()
      const data = dataIso(get('Data'))
      if (!atleta && !data) return
      if (!atleta || !data) {
        scartate++
        return
      }
      const vasca = (numero(get('Vasca (m)')) === 50 ? 50 : 25) as 25 | 50
      const nuoto: number[] = []
      const virate: (number | null)[] = []
      if (nuovo) {
        for (let i = 1; col(`N${i}`) >= 0; i++) {
          const n = numero(get(`N${i}`))
          if (n == null) break
          nuoto.push(n)
          if (col(`V${i}`) >= 0) virate.push(numero(get(`V${i}`)))
        }
      } else {
        for (let m = 25; col(String(m)) >= 0; m += 25) {
          const n = numero(get(String(m)))
          if (n == null) break
          nuoto.push(n)
          virate.push(numero(get(`${m}v`)))
        }
      }
      // le virate dopo l'ultimo tratto di nuoto non sono virate ma l'uscita
      while (virate.length > nuoto.length) virate.pop()
      let uscita = nuovo ? (numero(get('Uscita (s)')) ?? undefined) : undefined
      if (!nuovo && virate.length === nuoto.length) {
        const u = virate.pop()
        if (u != null) uscita = u
      }
      while (virate.length && virate[virate.length - 1] == null) virate.pop()
      if (!nuoto.length) {
        scartate++
        return
      }
      const distanza = numero(get('Distanza (m)') ?? get('Distanza')) ?? nuoto.length * vasca
      const attrezzo = () => String(get('Attrezzo') ?? '').trim() || undefined
      // serie tipo "8*25" registrata su una riga: i valori "v" sono recuperi, non virate → un tuffo per ripetuta
      const serie = String(get('Note') ?? '').match(/(\d+)\s*[*x×]\s*(\d+)/i)
      if (serie && !nuovo) {
        const rip = Number(serie[1])
        const vaschePerRip = Number(serie[2]) / vasca
        if (Number.isInteger(vaschePerRip) && vaschePerRip > 0 && rip * vaschePerRip === nuoto.length) {
          for (let k = 0; k < rip; k++) {
            const da = k * vaschePerRip
            tuffi.push({
              data,
              atleta,
              disciplina: disciplina(get('Specialità')),
              vasca,
              distanza: Number(serie[2]),
              nuoto: nuoto.slice(da, da + vaschePerRip),
              virate: virate.slice(da, da + vaschePerRip - 1),
              note: `${serie[0]} (${k + 1}/${rip})`,
              attrezzo: attrezzo(),
              creatoIl: adesso,
            })
          }
          return
        }
      }
      tuffi.push({
        data,
        atleta,
        disciplina: disciplina(get('Specialità')),
        vasca,
        numero: numero(get('Apnea #')) ?? undefined,
        distanza,
        nuoto,
        virate,
        uscita,
        note: String(get('Note') ?? '').trim() || undefined,
        attrezzo: attrezzo(),
        creatoIl: adesso,
      })
    })
  })
  return { tuffi, scartate, campi }
}

const STILE_HEADER: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: 'FFFFFFFF' } },
  fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E5A8A' } },
  alignment: { vertical: 'middle', horizontal: 'center', wrapText: true },
}

export async function esportaExcel(tuffi: Tuffo[]): Promise<Blob> {
  const Excel = await carica()
  const wb = new Excel.Workbook()
  wb.creator = 'Cronometro Apnea'
  const ordinati = [...tuffi].sort((a, b) => a.data.localeCompare(b.data) || a.atleta.localeCompare(b.atleta) || (a.numero ?? 0) - (b.numero ?? 0))
  const maxTratti = Math.max(1, ...tuffi.map((t) => t.nuoto.length))

  // ---- Foglio Tuffi (dati grezzi + calcoli per tuffo)
  const ws = wb.addWorksheet('Tuffi', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] })
  const fisse = [
    ['Data', 11], ['Atleta', 16], ['Specialità', 9], ['Vasca (m)', 7], ['Apnea #', 7], ['Distanza (m)', 9],
    ['Totale (s)', 9], ['mm:ss', 8], ['Nuoto (s)', 9], ['Virate (s)', 9], ['Uscita (s)', 8],
    ['Passo medio vasca (s)', 10], ['Virata media (s)', 9], ['Vel. lorda (m/s)', 9], ['Vel. netta (m/s)', 9],
    ['% tempo virate', 9], ['Attrezzo', 20], ['Note', 22],
  ] as const
  const tratti: string[] = []
  for (let i = 1; i <= maxTratti; i++) tratti.push(`N${i}`, `V${i}`)
  ws.columns = [...fisse.map(([header, width]) => ({ header, width })), ...tratti.map((header) => ({ header, width: 6 }))]
  ws.getRow(1).eachCell((c) => (c.style = STILE_HEADER))
  ws.getRow(1).height = 32

  for (const t of ordinati) {
    const a = analizza(t)
    const parti: (number | null)[] = []
    t.nuoto.forEach((n, i) => parti.push(r2(n), t.virate[i] != null ? r2(t.virate[i]!) : null))
    const row = ws.addRow([
      new Date(`${t.data}T00:00:00Z`), t.atleta, t.disciplina || null, t.vasca, t.numero ?? null, t.distanza,
      r2(a.totale), null, r2(a.tempoNuoto), r2(a.tempoVirate), t.uscita != null ? r2(t.uscita) : null,
      isFinite(a.passoMedio) ? r2(a.passoMedio) : null, isFinite(a.viratamedia) ? r2(a.viratamedia) : null,
      isFinite(a.velLorda) ? r2(a.velLorda) : null, isFinite(a.velNetta) ? r2(a.velNetta) : null,
      isFinite(a.quotaVirate) ? a.quotaVirate : null, t.attrezzo ?? null, t.note ?? null, ...parti,
    ])
    const r = row.number
    row.getCell(8).value = { formula: `TEXT(G${r}/86400,"[m]:ss.0")`, result: '' }
  }
  ws.getColumn(1).numFmt = 'dd/mm/yyyy'
  ws.getColumn(16).numFmt = '0.0%'
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: fisse.length + tratti.length } }

  // ---- Foglio Statistiche atleti
  const st = wb.addWorksheet('Statistiche atleti', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] })
  st.columns = [
    ['Atleta', 16], ['Vasca (m)', 7], ['Specialità', 10], ['Attrezzo', 20], ['Tuffi', 6], ['Giornate', 8], ['Metri totali', 8],
    ['Distanza max (m)', 9], ['Distanza media (m)', 9], ['Durata max (s)', 9], ['Durata media (s)', 9],
    ['Passo medio vasca (s)', 10], ['Vasca migliore (s)', 9], ['Virata media (s)', 9], ['Virata migliore (s)', 9],
    ['Vel. lorda media (m/s)', 10], ['Vel. lorda max (m/s)', 10], ['Vel. netta media (m/s)', 10],
    ['% tempo virate', 9], ['Regolarità (CV vasche)', 10], ['Calo ultima-prima vasca (s)', 11],
    ['Stima 100 m (s)', 9], ['Stima 150 m (s)', 9], ['Stima 200 m (s)', 9],
  ].map(([header, width]) => ({ header: header as string, width: width as number }))
  st.getRow(1).eachCell((c) => (c.style = STILE_HEADER))
  st.getRow(1).height = 45

  // per atleta e vasca: totale, poi per specialità, poi per attrezzo dentro la specialità
  const gruppi = new Map<string, Tuffo[]>()
  for (const t of ordinati) {
    const disc = t.disciplina || 'n.d.'
    for (const k of [`${t.atleta}|${t.vasca}|Tutte|Tutti`, `${t.atleta}|${t.vasca}|${disc}|Tutti`, `${t.atleta}|${t.vasca}|${disc}|${t.attrezzo || 'n.d.'}`])
      gruppi.set(k, [...(gruppi.get(k) ?? []), t])
  }
  const fin = (v: number, d = 2) => (isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null)
  const ordine = (k: string) => k.replace(/\|Tutte\|/, '|0|').replace(/\|Tutti$/, '|0').replace(/\|n\.d\./g, '|zz')
  for (const k of [...gruppi.keys()].sort((a, b) => ordine(a).localeCompare(ordine(b)))) {
    const [atleta, vasca, disc, attr] = k.split('|')
    // salta la riga per attrezzo se coincide con quella della specialità (un solo attrezzo)
    if (attr !== 'Tutti' && gruppi.get(`${atleta}|${vasca}|${disc}|Tutti`)!.length === gruppi.get(k)!.length) continue
    const s = statistiche(gruppi.get(k)!)!
    const unicoAttr = new Set(gruppi.get(k)!.map((t) => t.attrezzo || 'n.d.'))
    const row = st.addRow([
      atleta, Number(vasca), disc, attr === 'Tutti' && unicoAttr.size === 1 ? [...unicoAttr][0] : attr, s.tuffi, s.giornate, s.metriTotali, s.distanzaMax, fin(s.distanzaMedia, 0),
      fin(s.durataMax, 1), fin(s.durataMedia, 1), fin(s.passoMedio), fin(s.passoMigliore), fin(s.viratamedia),
      fin(s.virataMigliore), fin(s.velLorda), fin(s.velLordaMax), fin(s.velNetta), fin(s.quotaVirate, 3),
      fin(s.regolarita, 3), fin(s.calo), fin(s.proiezione(100), 1), fin(s.proiezione(150), 1), fin(s.proiezione(200), 1),
    ])
    if (disc === 'Tutte') row.font = { bold: true }
    else if (attr !== 'Tutti') row.font = { italic: true, color: { argb: 'FF475569' } }
  }
  st.getColumn(19).numFmt = '0.0%'
  st.getColumn(20).numFmt = '0.0%'
  st.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 24 } }

  // ---- Legenda
  const lg = wb.addWorksheet('Legenda')
  lg.columns = [{ width: 28 }, { width: 90 }]
  const righe: [string, string][] = [
    ['N1, N2, …', 'Tempo di nuoto di ogni tratto: dalla partenza/ripartenza al tocco del muro successivo. L\'ultimo può essere un tratto parziale (riemersione a metà vasca).'],
    ['V1, V2, …', 'Tempo di virata: dal tocco a muro alla ripartenza.'],
    ['Uscita', 'Solo se il tuffo termina a muro: dal tocco dell\'ultimo muro allo STOP.'],
    ['Passo medio vasca', 'Media dei tempi delle vasche complete (esclude il tratto parziale finale).'],
    ['Vel. lorda', 'Distanza / tempo totale (virate comprese).'],
    ['Vel. netta', 'Distanza / tempo di solo nuoto (virate e uscita escluse).'],
    ['% tempo virate', 'Quota del tempo totale passata in virata (e uscita).'],
    ['Regolarità (CV)', 'Deviazione standard / media dei tempi vasca nello stesso tuffo: più basso = ritmo più costante.'],
    ['Calo', 'Differenza tra ultima e prima vasca completa: positivo = rallentamento nel corso del tuffo.'],
    ['Stima 100/150/200 m', 'Tempo previsto con passo medio vasca e virata media dell\'atleta.'],
  ]
  righe.forEach(([a, b]) => {
    const r = lg.addRow([a, b])
    r.getCell(1).font = { bold: true }
    r.getCell(2).alignment = { wrapText: true }
  })

  const buf = await wb.xlsx.writeBuffer()
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
