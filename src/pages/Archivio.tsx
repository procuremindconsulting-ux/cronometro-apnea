import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import db, { assicuraAtleta, DISCIPLINE, impostaPreferito, ordinaNomi, type Disciplina, type Tuffo } from '../lib/db'
import { esportaExcel, importaExcel } from '../lib/excel'
import { oggi } from '../lib/format'
import { Card, ElencoTuffi, Vuoto } from './Statistiche'

// tempi arrotondati al decimo: l'export Excel arrotonda al centesimo e non deve creare doppioni
const firma = (t: Tuffo) => `${t.data}|${t.atleta.toLowerCase()}|${t.distanza}|${t.nuoto.map((n) => n.toFixed(1)).join(',')}`

function scarica(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Aggiunge i tuffi nuovi; per quelli già presenti completa attrezzo/specialità se mancanti o diversi nel file. */
async function aggiungiSenzaDoppioni(nuovi: Tuffo[]) {
  // più tuffi possono avere la stessa firma (es. ripetute 25 m con tempi quasi uguali):
  // ogni riga del file si abbina a un solo tuffo esistente, preferendo quello con i tempi identici
  const esistenti = new Map<string, Tuffo[]>()
  for (const t of await db.tuffi.toArray()) esistenti.set(firma(t), [...(esistenti.get(firma(t)) ?? []), t])
  const tempi = (t: Tuffo) => t.nuoto.map((n) => n.toFixed(2)).join(',')
  const daAggiungere: Tuffo[] = []
  let aggiornati = 0
  for (const { id: _id, ...t } of nuovi) {
    const candidati = esistenti.get(firma(t)) ?? []
    const i = Math.max(0, candidati.findIndex((c) => tempi(c) === tempi(t)))
    const e = candidati.splice(i, 1)[0]
    if (!e) {
      daAggiungere.push(t)
      continue
    }
    const modifiche: Partial<Tuffo> = {}
    if (t.attrezzo && t.attrezzo !== e.attrezzo) modifiche.attrezzo = t.attrezzo
    if (t.disciplina && t.disciplina !== e.disciplina) modifiche.disciplina = t.disciplina
    if (Object.keys(modifiche).length) {
      await db.tuffi.update(e.id!, modifiche)
      aggiornati++
    }
  }
  await db.tuffi.bulkAdd(daAggiungere)
  for (const n of new Set(daAggiungere.map((t) => t.atleta))) await assicuraAtleta(n)
  return { aggiunti: daAggiungere.length, aggiornati, doppioni: nuovi.length - daAggiungere.length - aggiornati }
}

const esito = (r: { aggiunti: number; aggiornati: number; doppioni: number }) =>
  [`${r.aggiunti} tuffi aggiunti`, r.aggiornati && `${r.aggiornati} aggiornati (attrezzo/specialità)`, r.doppioni && `${r.doppioni} già presenti`]
    .filter(Boolean)
    .join(', ')

export default function Archivio() {
  const tuffi = useLiveQuery(() => db.tuffi.toArray(), []) ?? []
  const atleti = useLiveQuery(() => db.atleti.toArray(), []) ?? []
  const [filtro, setFiltro] = useState('')
  const [aperto, setAperto] = useState<Tuffo | null>(null)
  const [msg, setMsg] = useState('')
  const fileExcel = useRef<HTMLInputElement>(null)
  const fileJson = useRef<HTMLInputElement>(null)

  const nomi = useMemo(() => ordinaNomi(tuffi.map((t) => t.atleta), atleti), [tuffi, atleti])
  const attrezzi = useMemo(() => [...new Set(tuffi.map((t) => t.attrezzo).filter(Boolean) as string[])].sort(), [tuffi])
  const elenco = useMemo(
    () =>
      tuffi
        .filter((t) => !filtro || t.atleta === filtro)
        .sort((a, b) => b.data.localeCompare(a.data) || a.atleta.localeCompare(b.atleta) || (b.numero ?? 0) - (a.numero ?? 0)),
    [tuffi, filtro],
  )

  async function importaXlsx(f: File) {
    try {
      const { tuffi: letti, scartate } = await importaExcel(await f.arrayBuffer())
      const r = await aggiungiSenzaDoppioni(letti)
      setMsg(`${esito(r)}${scartate ? `, ${scartate} righe saltate (senza data o atleta)` : ''}.`)
    } catch (e) {
      setMsg(`Errore import: ${(e as Error).message}`)
    }
  }

  async function ripristina(f: File) {
    try {
      const dati = JSON.parse(await f.text()) as { tuffi: Tuffo[] }
      setMsg(`Ripristino: ${esito(await aggiungiSenzaDoppioni(dati.tuffi))}.`)
    } catch (e) {
      setMsg(`File non valido: ${(e as Error).message}`)
    }
  }

  return (
    <div className="space-y-3">
      <Card titolo="Esporta / importa">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <button
            disabled={!tuffi.length}
            onClick={async () => scarica(await esportaExcel(tuffi), `Training Database ${oggi()}.xlsx`)}
            className="rounded-lg bg-emerald-600 px-3 py-2.5 font-semibold text-white disabled:opacity-40"
          >
            Esporta Excel
          </button>
          <button onClick={() => fileExcel.current?.click()} className="rounded-lg bg-white px-3 py-2.5 font-semibold shadow-sm ring-1 ring-slate-200">
            Importa Excel
          </button>
          <button
            disabled={!tuffi.length}
            onClick={async () =>
              scarica(
                new Blob([JSON.stringify({ versione: 1, esportatoIl: new Date().toISOString(), tuffi: await db.tuffi.toArray() })], { type: 'application/json' }),
                `cronometro-apnea-backup-${oggi()}.json`,
              )
            }
            className="rounded-lg bg-white px-3 py-2 text-slate-600 shadow-sm ring-1 ring-slate-200 disabled:opacity-40"
          >
            Backup (JSON)
          </button>
          <button onClick={() => fileJson.current?.click()} className="rounded-lg bg-white px-3 py-2 text-slate-600 shadow-sm ring-1 ring-slate-200">
            Ripristina backup
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          L'import accetta sia il vecchio Training Database (colonne 25, 25v, 50…) sia i file esportati da qui. I tuffi già presenti non vengono duplicati.
          I dati restano su questo dispositivo: fai un export ogni tanto.
        </p>
        {msg && <p className="mt-2 rounded bg-sky-50 p-2 text-sm text-sky-900">{msg}</p>}
        <input ref={fileExcel} type="file" accept=".xlsx" hidden onChange={(e) => e.target.files?.[0] && importaXlsx(e.target.files[0]).finally(() => (e.target.value = ''))} />
        <input ref={fileJson} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && ripristina(e.target.files[0]).finally(() => (e.target.value = ''))} />
      </Card>

      {!tuffi.length ? (
        <Vuoto testo="Archivio vuoto." />
      ) : (
        <Card titolo={`Tuffi (${elenco.length})`}>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className="mb-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Tutti gli atleti</option>
            {nomi.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <ElencoTuffi tuffi={elenco} onApri={setAperto} />
        </Card>
      )}

      <Card titolo="Atleti preferiti (in cima alle liste)">
        <div className="flex flex-wrap gap-1.5">
          {ordinaNomi([...atleti.map((a) => a.nome), ...nomi], atleti).map((n) => {
            const pref = atleti.find((a) => a.nome.toLowerCase() === n.toLowerCase())?.preferito
            return (
              <button
                key={n}
                onClick={() => impostaPreferito(n, !pref)}
                className={`rounded-full px-3 py-1 text-sm ${pref ? 'bg-amber-100 font-semibold text-amber-900 ring-1 ring-amber-300' : 'bg-slate-100 text-slate-600'}`}
              >
                {pref ? '★' : '☆'} {n}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-xs text-slate-500">Tocca per aggiungere o togliere la stella. I preferiti compaiono per primi, nell'ordine in cui li hai aggiunti.</p>
      </Card>

      {aperto && <Modifica tuffo={aperto} attrezzi={attrezzi} onChiudi={() => setAperto(null)} />}
    </div>
  )
}

function Modifica({ tuffo, attrezzi, onChiudi }: { tuffo: Tuffo; attrezzi: string[]; onChiudi: () => void }) {
  const [t, setT] = useState(tuffo)
  const campo = 'w-full rounded-lg border border-slate-300 px-2 py-1.5'
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/40 sm:items-center" onClick={onChiudi}>
      <div className="w-full max-w-md space-y-2 rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="font-semibold">Modifica tuffo</div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label className="col-span-2">
            Atleta
            <input value={t.atleta} onChange={(e) => setT({ ...t, atleta: e.target.value })} className={campo} />
          </label>
          <label>
            Data
            <input type="date" value={t.data} onChange={(e) => setT({ ...t, data: e.target.value })} className={campo} />
          </label>
          <label>
            Specialità
            <select value={t.disciplina} onChange={(e) => setT({ ...t, disciplina: e.target.value as Disciplina })} className={campo}>
              <option value="">—</option>
              {DISCIPLINE.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Distanza (m)
            <input type="number" value={t.distanza} onChange={(e) => setT({ ...t, distanza: Number(e.target.value) })} className={campo} />
          </label>
          <label>
            Vasca
            <select value={t.vasca} onChange={(e) => setT({ ...t, vasca: Number(e.target.value) as 25 | 50 })} className={campo}>
              <option value={25}>25 m</option>
              <option value={50}>50 m</option>
            </select>
          </label>
          <label className="col-span-2">
            Attrezzo (modello pinne / monopinna)
            <input list="attrezzi-mod" value={t.attrezzo ?? ''} onChange={(e) => setT({ ...t, attrezzo: e.target.value || undefined })} className={campo} />
            <datalist id="attrezzi-mod">
              {attrezzi.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
          </label>
          <label className="col-span-2">
            Note
            <input value={t.note ?? ''} onChange={(e) => setT({ ...t, note: e.target.value || undefined })} className={campo} />
          </label>
        </div>
        <div className="flex gap-2 pt-1">
          <button
            onClick={async () => {
              await db.tuffi.put({ ...t, atleta: t.atleta.trim(), attrezzo: t.attrezzo?.trim() || undefined })
              await assicuraAtleta(t.atleta)
              onChiudi()
            }}
            className="flex-1 rounded-lg bg-sky-700 py-2.5 font-semibold text-white"
          >
            Salva
          </button>
          <button
            onClick={async () => {
              if (confirm('Eliminare definitivamente questo tuffo?')) {
                await db.tuffi.delete(t.id!)
                onChiudi()
              }
            }}
            className="rounded-lg px-3 text-rose-600 ring-1 ring-rose-200"
          >
            Elimina
          </button>
          <button onClick={onChiudi} className="rounded-lg px-3 ring-1 ring-slate-200">
            Chiudi
          </button>
        </div>
      </div>
    </div>
  )
}
