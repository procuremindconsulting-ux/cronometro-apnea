import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import db, { DISCIPLINE, type Tuffo } from '../lib/db'
import { analizza, statistiche } from '../lib/stats'
import { dataIt, num, perc, tempo } from '../lib/format'

type Periodo = 'tutto' | '90' | '30'

export default function Statistiche() {
  const tuffi = useLiveQuery(() => db.tuffi.toArray(), []) ?? []
  const nomi = useMemo(() => [...new Set(tuffi.map((t) => t.atleta))].sort((a, b) => a.localeCompare(b)), [tuffi])
  const [atleta, setAtleta] = useState<string>(() => localStorage.getItem('stat.atleta') ?? '')
  const [vasca, setVasca] = useState<25 | 50>(25)
  const [disc, setDisc] = useState<string>('Tutte')
  const [periodo, setPeriodo] = useState<Periodo>('tutto')

  useEffect(() => {
    if (nomi.length && !nomi.includes(atleta)) setAtleta(nomi[0])
  }, [nomi, atleta])
  useEffect(() => localStorage.setItem('stat.atleta', atleta), [atleta])

  const filtrati = useMemo(() => {
    const limite = periodo === 'tutto' ? '' : new Date(Date.now() - Number(periodo) * 864e5).toISOString().slice(0, 10)
    return tuffi.filter(
      (t) =>
        t.atleta === atleta && t.vasca === vasca && (disc === 'Tutte' || t.disciplina === disc) && t.data >= limite,
    )
  }, [tuffi, atleta, vasca, disc, periodo])
  const s = useMemo(() => statistiche(filtrati), [filtrati])

  if (!tuffi.length)
    return <Vuoto testo="Nessun tuffo registrato. Usa i cronometri o importa il Training Database dall'Archivio." />

  return (
    <div className="space-y-3">
      <div className="flex gap-1 overflow-x-auto pb-1">
        {nomi.map((n) => (
          <button
            key={n}
            onClick={() => setAtleta(n)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold ${atleta === n ? 'bg-sky-700 text-white' : 'bg-white shadow-sm'}`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Scelta valori={['25', '50']} etichetta={(v) => `${v} m`} valore={String(vasca)} onChange={(v) => setVasca(Number(v) as 25 | 50)} />
        <Scelta valori={['Tutte', ...DISCIPLINE]} valore={disc} onChange={setDisc} />
        <Scelta
          valori={['tutto', '90', '30']}
          etichetta={(v) => (v === 'tutto' ? 'Sempre' : `${v} gg`)}
          valore={periodo}
          onChange={(v) => setPeriodo(v as Periodo)}
        />
      </div>

      {!s ? (
        <Vuoto testo="Nessun tuffo con questi filtri." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi titolo="Tuffi" valore={String(s.tuffi)} sotto={`${s.giornate} giornate · ${s.metriTotali} m`} />
            <Kpi titolo="Distanza max" valore={`${s.distanzaMax} m`} sotto={`media ${num(s.distanzaMedia, 0)} m`} />
            <Kpi titolo="Durata max" valore={tempo(s.durataMax)} sotto={`media ${tempo(s.durataMedia)}`} />
            <Kpi titolo={`Passo medio ${vasca} m`} valore={`${tempo(s.passoMedio, 2)} s`} sotto={`migliore ${tempo(s.passoMigliore)}`} />
            <Kpi titolo="Virata media" valore={`${tempo(s.viratamedia, 2)} s`} sotto={`migliore ${tempo(s.virataMigliore)}`} />
            <Kpi titolo="Vel. lorda" valore={`${num(s.velLorda)} m/s`} sotto={`max ${num(s.velLordaMax)} · con virate`} />
            <Kpi titolo="Vel. netta" valore={`${num(s.velNetta)} m/s`} sotto="solo nuoto, senza virate" />
            <Kpi titolo="Tempo in virata" valore={perc(s.quotaVirate)} sotto="del tempo totale" />
            <Kpi
              titolo="Regolarità"
              valore={perc(s.regolarita)}
              sotto="variazione tra vasche (più basso = costante)"
            />
            <Kpi
              titolo="Calo nel tuffo"
              valore={isFinite(s.calo) ? `${s.calo > 0 ? '+' : ''}${num(s.calo, 1)} s` : '–'}
              sotto="ultima vasca − prima vasca"
            />
          </div>

          <Card titolo="Stima tempi (passo + virata medi)">
            <div className="grid grid-cols-4 gap-2 text-center">
              {[50, 100, 150, 200].map((m) => (
                <div key={m}>
                  <div className="text-xs text-slate-500">{m} m</div>
                  <div className="font-mono text-lg font-semibold">{tempo(s.proiezione(m))}</div>
                </div>
              ))}
            </div>
          </Card>

          {s.perVasca.length > 1 && (
            <Card titolo="Tempo medio per vasca (1ª, 2ª, …)">
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={s.perVasca.map((p) => ({ ...p, nome: `${p.vasca * vasca}` }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="nome" fontSize={11} />
                  <YAxis fontSize={11} domain={['dataMin - 1', 'dataMax + 1']} tickFormatter={(v) => Number(v).toFixed(0)} width={30} />
                  <Tooltip formatter={(v) => [`${Number(v).toFixed(2)} s`, 'tempo medio']} labelFormatter={(l) => `vasca fino a ${l} m`} />
                  <Bar dataKey="media" fill="#0369a1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}

          {s.perVirata.length > 1 && (
            <Card titolo="Tempo medio per virata">
              <ResponsiveContainer width="100%" height={150}>
                <BarChart data={s.perVirata.map((p) => ({ ...p, nome: `${p.virata * vasca} m` }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="nome" fontSize={11} />
                  <YAxis fontSize={11} width={30} />
                  <Tooltip formatter={(v) => [`${Number(v).toFixed(2)} s`, 'virata media']} />
                  <Bar dataKey="media" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}

          {s.andamento.length > 1 && (
            <Card titolo="Andamento velocità (media per giornata, m/s)">
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={s.andamento.map((a) => ({ ...a, giorno: dataIt(a.data).slice(0, 5) }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="giorno" fontSize={11} />
                  <YAxis fontSize={11} width={34} domain={['auto', 'auto']} tickFormatter={(v) => Number(v).toFixed(2)} />
                  <Tooltip formatter={(v, n) => [`${Number(v).toFixed(2)} m/s`, n === 'velLorda' ? 'lorda' : 'netta']} />
                  <Line dataKey="velLorda" stroke="#0369a1" strokeWidth={2} dot />
                  <Line dataKey="velNetta" stroke="#10b981" strokeWidth={2} dot />
                </LineChart>
              </ResponsiveContainer>
              <div className="flex gap-4 text-xs text-slate-500">
                <span><span className="text-sky-700">●</span> lorda (con virate)</span>
                <span><span className="text-emerald-500">●</span> netta (solo nuoto)</span>
              </div>
            </Card>
          )}

          <Card titolo="Ultimi tuffi">
            <ElencoTuffi tuffi={[...filtrati].sort((a, b) => b.data.localeCompare(a.data) || (b.numero ?? 0) - (a.numero ?? 0)).slice(0, 15)} />
          </Card>
        </>
      )}

      <Confronto tuffi={tuffi.filter((t) => t.vasca === vasca && (disc === 'Tutte' || t.disciplina === disc))} vasca={vasca} />
    </div>
  )
}

function Confronto({ tuffi, vasca }: { tuffi: Tuffo[]; vasca: number }) {
  const righe = useMemo(() => {
    const g = new Map<string, Tuffo[]>()
    tuffi.forEach((t) => g.set(t.atleta, [...(g.get(t.atleta) ?? []), t]))
    return [...g.entries()].map(([n, ts]) => ({ n, s: statistiche(ts)! })).sort((a, b) => b.s.velLorda - a.s.velLorda)
  }, [tuffi])
  if (righe.length < 2) return null
  return (
    <Card titolo={`Confronto atleti (vasca ${vasca} m)`}>
      <div className="-mx-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="px-3 py-1 text-left">Atleta</th>
              <th className="px-2 text-right">Tuffi</th>
              <th className="px-2 text-right">Max</th>
              <th className="px-2 text-right">Passo</th>
              <th className="px-2 text-right">Virata</th>
              <th className="px-3 text-right">m/s</th>
            </tr>
          </thead>
          <tbody>
            {righe.map(({ n, s }) => (
              <tr key={n} className="border-t border-slate-100">
                <td className="px-3 py-1.5 font-medium">{n}</td>
                <td className="px-2 text-right">{s.tuffi}</td>
                <td className="px-2 text-right">{s.distanzaMax}</td>
                <td className="px-2 text-right font-mono">{tempo(s.passoMedio)}</td>
                <td className="px-2 text-right font-mono">{tempo(s.viratamedia)}</td>
                <td className="px-3 text-right font-mono">{num(s.velLorda)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export function ElencoTuffi({ tuffi, onApri }: { tuffi: Tuffo[]; onApri?: (t: Tuffo) => void }) {
  return (
    <div className="divide-y divide-slate-100">
      {tuffi.map((t) => {
        const a = analizza(t)
        return (
          <div key={t.id} className={`py-2 ${onApri ? 'cursor-pointer' : ''}`} onClick={() => onApri?.(t)}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">
                {dataIt(t.data)} {t.numero ? `#${t.numero}` : ''} {onApri && <span className="font-normal">· {t.atleta}</span>}
              </span>
              <span className="font-mono">
                {t.distanza} m · {tempo(a.totale)} · {num(a.velLorda)} m/s
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap gap-1 font-mono text-[11px]">
              {t.disciplina && <span className="rounded bg-slate-100 px-1">{t.disciplina}</span>}
              {t.nuoto.map((n, i) => (
                <span key={i} className="contents">
                  <span className="rounded bg-sky-50 px-1 text-sky-900">{tempo(n)}</span>
                  {t.virate[i] != null && <span className="rounded bg-amber-50 px-1 text-amber-900">{tempo(t.virate[i])}</span>}
                </span>
              ))}
              {t.note && <span className="text-slate-500">· {t.note}</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Scelta({ valori, valore, onChange, etichetta }: { valori: string[]; valore: string; onChange: (v: string) => void; etichetta?: (v: string) => string }) {
  return (
    <div className="flex rounded-lg bg-white p-0.5 shadow-sm">
      {valori.map((v) => (
        <button key={v} onClick={() => onChange(v)} className={`rounded-md px-2.5 py-1 ${valore === v ? 'bg-sky-700 text-white' : 'text-slate-600'}`}>
          {etichetta ? etichetta(v) : v}
        </button>
      ))}
    </div>
  )
}

function Kpi({ titolo, valore, sotto }: { titolo: string; valore: string; sotto?: string }) {
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm">
      <div className="text-xs text-slate-500">{titolo}</div>
      <div className="font-mono text-xl font-bold">{valore}</div>
      {sotto && <div className="text-[11px] leading-tight text-slate-500">{sotto}</div>}
    </div>
  )
}

export function Card({ titolo, children }: { titolo: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm">
      <div className="mb-2 text-sm font-semibold text-slate-700">{titolo}</div>
      {children}
    </div>
  )
}

export function Vuoto({ testo }: { testo: string }) {
  return <div className="rounded-xl bg-white p-6 text-center text-sm text-slate-500 shadow-sm">{testo}</div>
}
