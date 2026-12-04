import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import db, { assicuraAtleta, DISCIPLINE, type Disciplina, type Tuffo } from '../lib/db'
import { esportaExcel, importaExcel } from '../lib/excel'
import { oggi } from '../lib/format'
import { Card, ElencoTuffi, Vuoto } from './Statistiche'

const firma = (t: Tuffo) => `${t.data}|${t.atleta.toLowerCase()}|${t.distanza}|${t.nuoto.join(',')}`

function scarica(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function aggiungiSenzaDoppioni(nuovi: Tuffo[]) {
  const esistenti = new Set((await db.tuffi.toArray()).map(firma))
  const daAggiungere = nuovi.filter((t) => !esistenti.has(firma(t))).map(({ id: _id, ...t }) => t)
  await db.tuffi.bulkAdd(daAggiungere)
  for (const n of new Set(daAggiungere.map((t) => t.atleta))) await assicuraAtleta(n)
  return { aggiunti: daAggiungere.length, doppioni: nuovi.length - daAggiungere.length }
}

export default function Archivio() {
  const tuffi = useLiveQuery(() => db.tuffi.toArray(), []) ?? []
  const [filtro, setFiltro] = useState('')
  const [aperto, setAperto] = useState<Tuffo | null>(null)
  const [msg, setMsg] = useState('')
  const fileExcel = useRef<HTMLInputElement>(null)
  const fileJson = useRef<HTMLInputElement>(null)

  const nomi = useMemo(() => [...new Set(tuffi.map((t) => t.atleta))].sort((a, b) => a.localeCompare(b)), [tuffi])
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
      const { aggiunti, doppioni } = await aggiungiSenzaDoppioni(letti)
      setMsg(`Importati ${aggiunti} tuffi${doppioni ? `, ${doppioni} già presenti` : ''}${scartate ? `, ${scartate} righe saltate (senza data o atleta)` : ''}.`)
    } catch (e) {
      setMsg(`Errore import: ${(e as Error).message}`)
    }
  }

  async function ripristina(f: File) {
    try {
      const dati = JSON.parse(await f.text()) as { tuffi: Tuffo[] }
      const { aggiunti, doppioni } = await aggiungiSenzaDoppioni(dati.tuffi)
      setMsg(`Ripristinati ${aggiunti} tuffi${doppioni ? `, ${doppioni} già presenti` : ''}.`)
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

      {aperto && <Modifica tuffo={aperto} onChiudi={() => setAperto(null)} />}
    </div>
  )
}

function Modifica({ tuffo, onChiudi }: { tuffo: Tuffo; onChiudi: () => void }) {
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
            Note
            <input value={t.note ?? ''} onChange={(e) => setT({ ...t, note: e.target.value || undefined })} className={campo} />
          </label>
        </div>
        <div className="flex gap-2 pt-1">
          <button
            onClick={async () => {
              await db.tuffi.put({ ...t, atleta: t.atleta.trim() })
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
