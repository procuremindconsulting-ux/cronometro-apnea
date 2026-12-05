import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import db, { DISCIPLINE, ordinaNomi, type Tuffo } from '../lib/db'
import { analizza, statistiche } from '../lib/stats'
import { dataIt, num, oggi, perc, tempo } from '../lib/format'
import { creaPdf } from '../lib/pdf'

type Periodo = 'tutto' | '90' | '30'

export default function Statistiche() {
  const tuffi = useLiveQuery(() => db.tuffi.toArray(), []) ?? []
  const atleti = useLiveQuery(() => db.atleti.toArray(), []) ?? []
  const nomi = useMemo(() => ordinaNomi(tuffi.map((t) => t.atleta), atleti), [tuffi, atleti])
  const preferiti = useMemo(() => new Set(atleti.filter((a) => a.preferito).map((a) => a.nome.toLowerCase())), [atleti])
  const [atleta, setAtleta] = useState<string>(() => localStorage.getItem('stat.atleta') ?? '')
  const [vasca, setVasca] = useState<25 | 50>(25)
  const [disc, setDisc] = useState<string>('Tutte')
  const [periodo, setPeriodo] = useState<Periodo>('tutto')
  const [attrezzo, setAttrezzo] = useState<string>('Tutti')

  useEffect(() => {
    if (nomi.length && !nomi.includes(atleta)) setAtleta(nomi[0])
  }, [nomi, atleta])
  useEffect(() => localStorage.setItem('stat.atleta', atleta), [atleta])

  // filtri comuni (vasca, specialità, periodo) prima di atleta e attrezzo
  const base = useMemo(() => {
    const limite = periodo === 'tutto' ? '' : new Date(Date.now() - Number(periodo) * 864e5).toISOString().slice(0, 10)
    return tuffi.filter((t) => t.vasca === vasca && (disc === 'Tutte' || t.disciplina === disc) && t.data >= limite)
  }, [tuffi, vasca, disc, periodo])
  const dellAtleta = useMemo(() => base.filter((t) => t.atleta === atleta), [base, atleta])
  const attrezzi = useMemo(() => {
    const n = new Map<string, number>()
    dellAtleta.forEach((t) => n.set(t.attrezzo || 'n.d.', (n.get(t.attrezzo || 'n.d.') ?? 0) + 1))
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([a]) => a)
  }, [dellAtleta])
  useEffect(() => {
    if (attrezzo !== 'Tutti' && !attrezzi.includes(attrezzo)) setAttrezzo('Tutti')
  }, [attrezzi, attrezzo])
  const conAttrezzo = (t: Tuffo) => attrezzo === 'Tutti' || (t.attrezzo || 'n.d.') === attrezzo
  const filtrati = useMemo(() => dellAtleta.filter((t) => attrezzo === "Tutti" || (t.attrezzo || "n.d.") === attrezzo), [dellAtleta, attrezzo])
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
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold ${atleta === n ? 'bg-sky-700 text-white' : 'bg-card ring-1 ring-slate-200'}`}
          >
            {preferiti.has(n.toLowerCase()) && '★ '}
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
      {attrezzi.length > 1 && (
        <div className="flex gap-1 overflow-x-auto pb-1 text-sm">
          {['Tutti', ...attrezzi].map((a) => (
            <button
              key={a}
              onClick={() => setAttrezzo(a)}
              className={`shrink-0 rounded-lg px-2.5 py-1 ${attrezzo === a ? 'bg-teal-700 text-white' : 'bg-card text-slate-600'}`}
            >
              {a === 'Tutti' ? 'Tutti gli attrezzi' : a}
            </button>
          ))}
        </div>
      )}

      {!s ? (
        <Vuoto testo="Nessun tuffo con questi filtri." />
      ) : (
        <>
          <EsportaPdf
            atleta={atleta}
            filtri={[`Vasca ${vasca} m`, disc === 'Tutte' ? 'tutte le specialità' : disc, attrezzo === 'Tutti' ? 'tutti gli attrezzi' : attrezzo, periodo === 'tutto' ? 'tutto lo storico' : `ultimi ${periodo} giorni`]}
            s={s}
            vasca={vasca}
            tuffiAtleta={dellAtleta}
            confrontoAttrezzi={attrezzi.length > 1}
          />
          <Blocchi s={s} vasca={vasca} tuffiAtleta={dellAtleta} confrontoAttrezzi={attrezzi.length > 1} />

          <Card titolo="Ultimi tuffi">
            <ElencoTuffi tuffi={[...filtrati].sort((a, b) => b.data.localeCompare(a.data) || (b.numero ?? 0) - (a.numero ?? 0)).slice(0, 15)} />
          </Card>
        </>
      )}

      <Confronto tuffi={base.filter(conAttrezzo)} vasca={vasca} titolo={attrezzo === 'Tutti' ? '' : attrezzo} />
    </div>
  )
}

/**
 * Le sezioni delle statistiche di un atleta: usate nella pagina e, in versione chiara e senza animazioni, nel PDF.
 * Ogni sezione è marcata data-pdf, così il PDF la impagina senza tagliarla a metà.
 */
export function Blocchi({
  s,
  vasca,
  tuffiAtleta,
  confrontoAttrezzi,
  pdf = false,
}: {
  s: NonNullable<ReturnType<typeof statistiche>>
  vasca: number
  tuffiAtleta: Tuffo[]
  confrontoAttrezzi: boolean
  pdf?: boolean
}) {
  const griglia = pdf ? '#e3ddd8' : '#3c3632'
  const assi = { fontSize: 11, tick: { fill: pdf ? '#776e67' : '#978e87' }, stroke: griglia }
  const tooltip = { contentStyle: { background: '#231f1d', border: '1px solid #3c3632', borderRadius: 8, color: '#f4efea' }, cursor: { fill: '#ffffff10' } }
  const anim = !pdf
  return (
    <>
      <div data-pdf className={`grid gap-2 ${pdf ? 'grid-cols-4' : 'grid-cols-2 sm:grid-cols-4'}`}>
        <Kpi titolo="Tuffi" valore={String(s.tuffi)} sotto={`${s.giornate} giornate · ${s.metriTotali} m`} />
        <Kpi titolo="Distanza max" valore={`${s.distanzaMax} m`} sotto={`media ${num(s.distanzaMedia, 0)} m`} />
        <Kpi titolo="Durata max" valore={tempo(s.durataMax)} sotto={`media ${tempo(s.durataMedia)}`} />
        <Kpi titolo={`Passo medio ${vasca} m`} valore={`${tempo(s.passoMedio, 2)} s`} sotto={`migliore ${tempo(s.passoMigliore)}`} accento />
        <Kpi titolo="Virata media" valore={`${tempo(s.viratamedia, 2)} s`} sotto={`migliore ${tempo(s.virataMigliore)}`} />
        <Kpi titolo="Vel. lorda" valore={`${num(s.velLorda)} m/s`} sotto={`max ${num(s.velLordaMax)} · con virate`} accento />
        <Kpi titolo="Vel. netta" valore={`${num(s.velNetta)} m/s`} sotto="solo nuoto, senza virate" />
        <Kpi titolo="Tempo in virata" valore={perc(s.quotaVirate)} sotto="del tempo totale" />
        <Kpi titolo="Regolarità" valore={perc(s.regolarita)} sotto="variazione tra vasche (più basso = costante)" />
        <Kpi
          titolo="Calo nel tuffo"
          valore={isFinite(s.calo) ? `${s.calo > 0 ? '+' : ''}${num(s.calo, 1)} s` : '–'}
          sotto="ultima vasca − prima vasca"
        />
      </div>

      {confrontoAttrezzi && (
        <div data-pdf>
          <ConfrontoAttrezzi tuffi={tuffiAtleta} />
        </div>
      )}

      <div data-pdf>
        <Card titolo="Stima tempi (passo + virata medi)">
          <div className="grid grid-cols-4 gap-2 text-center">
            {[50, 100, 150, 200].map((m) => (
              <div key={m}>
                <div className="text-xs text-slate-500">{m} m</div>
                <div className="cifre text-2xl text-sky-700">{tempo(s.proiezione(m))}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {s.perVasca.length > 1 && (
        <div data-pdf>
          <Card titolo="Tempo medio per vasca (1ª, 2ª, …)">
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={s.perVasca.map((p) => ({ ...p, nome: `${p.vasca * vasca}` }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={griglia} />
                <XAxis dataKey="nome" {...assi} />
                <YAxis {...assi} domain={['dataMin - 1', 'dataMax + 1']} tickFormatter={(v) => Number(v).toFixed(0)} width={30} />
                <Tooltip {...tooltip} formatter={(v) => [`${Number(v).toFixed(2)} s`, 'tempo medio']} labelFormatter={(l) => `vasca fino a ${l} m`} />
                <Bar dataKey="media" fill={ARANCIO} radius={[4, 4, 0, 0]} isAnimationActive={anim} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}

      {s.perVirata.length > 1 && (
        <div data-pdf>
          <Card titolo="Tempo medio per virata">
            <ResponsiveContainer width="100%" height={150}>
              <BarChart data={s.perVirata.map((p) => ({ ...p, nome: `${p.virata * vasca} m` }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={griglia} />
                <XAxis dataKey="nome" {...assi} />
                <YAxis {...assi} width={30} />
                <Tooltip {...tooltip} formatter={(v) => [`${Number(v).toFixed(2)} s`, 'virata media']} />
                <Bar dataKey="media" fill={AMBRA} radius={[4, 4, 0, 0]} isAnimationActive={anim} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}

      {s.andamento.length > 1 && (
        <div data-pdf>
          <Card titolo="Andamento velocità (media per giornata, m/s)">
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={s.andamento.map((a) => ({ ...a, giorno: dataIt(a.data).slice(0, 5) }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={griglia} />
                <XAxis dataKey="giorno" {...assi} />
                <YAxis {...assi} width={34} domain={['auto', 'auto']} tickFormatter={(v) => Number(v).toFixed(2)} />
                <Tooltip {...tooltip} formatter={(v, n) => [`${Number(v).toFixed(2)} m/s`, n === 'velLorda' ? 'lorda' : 'netta']} />
                <Line dataKey="velLorda" stroke={ARANCIO} strokeWidth={2} dot={{ r: 2.5, fill: ARANCIO }} isAnimationActive={anim} />
                <Line dataKey="velNetta" stroke={AMBRA} strokeWidth={2} dot={{ r: 2.5, fill: AMBRA }} isAnimationActive={anim} />
              </LineChart>
            </ResponsiveContainer>
            <div className="flex gap-4 text-xs text-slate-500">
              <span>
                <span style={{ color: ARANCIO }}>●</span> lorda (con virate)
              </span>
              <span>
                <span style={{ color: AMBRA }}>●</span> netta (solo nuoto)
              </span>
            </div>
          </Card>
        </div>
      )}
    </>
  )
}

/** Pulsante PDF: disegna fuori schermo le statistiche dell'atleta (versione chiara), crea il PDF e lo condivide/apre. */
function EsportaPdf({
  atleta,
  filtri,
  ...blocchi
}: {
  atleta: string
  filtri: string[]
  s: NonNullable<ReturnType<typeof statistiche>>
  vasca: number
  tuffiAtleta: Tuffo[]
  confrontoAttrezzi: boolean
}) {
  const [fase, setFase] = useState<'riposo' | 'preparo' | 'pronto' | 'errore'>('riposo')
  const [file, setFile] = useState<File | null>(null)
  const [errore, setErrore] = useState('')
  const rif = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (fase !== 'preparo') return
    let annullato = false
    // attende che i grafici siano disegnati alla larghezza del foglio
    const t = setTimeout(async () => {
      try {
        const f = await creaPdf(rif.current!, `Statistiche ${atleta} ${oggi()}`)
        if (annullato) return
        setFile(f)
        setFase('pronto')
      } catch (e) {
        setErrore((e as Error).message)
        setFase('errore')
      }
    }, 800)
    return () => {
      annullato = true
      clearTimeout(t)
    }
  }, [fase, atleta])

  const url = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file])
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  const puoCondividere = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  return (
    <>
      <div className="flex items-end justify-between gap-2 pt-1">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Statistiche</div>
          <div className="truncate text-2xl font-light text-slate-900">{atleta}</div>
        </div>
        <button
          onClick={() => setFase('preparo')}
          disabled={fase === 'preparo'}
          className="taglio-sx h-10 shrink-0 bg-sky-700 pr-4 pl-7 text-sm font-bold tracking-wide text-white disabled:opacity-50"
        >
          {fase === 'preparo' ? 'Creo il PDF…' : '⇩ PDF'}
        </button>
      </div>

      {fase === 'preparo' &&
        createPortal(
          <div style={{ position: 'fixed', left: -10000, top: 0, width: 780 }} aria-hidden>
            <div ref={rif} className="tema-chiaro space-y-3 p-4">
              <div data-pdf className="flex items-end justify-between border-b-2 border-[#ff5a1f] pb-3">
                <div>
                  <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Statistiche atleta</div>
                  <div className="text-4xl font-light text-slate-900">{atleta}</div>
                  <div className="mt-1 text-sm text-slate-600">{filtri.join(' · ')}</div>
                </div>
                <div className="text-right text-xs text-slate-500">
                  <div className="font-semibold text-[#ff5a1f]">Cronometro Apnea</div>
                  <div>{dataIt(oggi())}</div>
                </div>
              </div>
              <Blocchi {...blocchi} pdf />
            </div>
          </div>,
          document.body,
        )}

      {(fase === 'pronto' || fase === 'errore') && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setFase('riposo')}>
          <div className="w-full max-w-sm space-y-2 rounded-t-2xl border border-slate-200 bg-card p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            {fase === 'errore' ? (
              <div className="text-sm text-rose-600">Non sono riuscito a creare il PDF: {errore}</div>
            ) : (
              <>
                <div className="font-semibold">PDF pronto</div>
                <div className="truncate text-xs text-slate-500">{file?.name}</div>
                {puoCondividere && (
                  <button
                    onClick={() => navigator.share({ files: [file!], title: file!.name }).catch(() => {})}
                    className="taglio-dx w-full bg-sky-700 py-3 font-bold text-white"
                  >
                    Condividi (WhatsApp…)
                  </button>
                )}
                <div className="flex gap-2">
                  <a href={url} target="_blank" rel="noopener" className="flex-1 rounded-lg py-2.5 text-center ring-1 ring-slate-300">
                    Apri
                  </a>
                  <a href={url} download={file?.name} className="flex-1 rounded-lg py-2.5 text-center ring-1 ring-slate-300">
                    Scarica
                  </a>
                </div>
              </>
            )}
            <button onClick={() => setFase('riposo')} className="w-full py-2 text-sm text-slate-500">
              Chiudi
            </button>
          </div>
        </div>
      )}
    </>
  )
}

const ARANCIO = '#ff5a1f'
const AMBRA = '#f5a623'

function ConfrontoAttrezzi({ tuffi }: { tuffi: Tuffo[] }) {
  const righe = useMemo(() => {
    const g = new Map<string, Tuffo[]>()
    tuffi.forEach((t) => {
      const k = `${t.attrezzo || 'n.d.'}|${t.disciplina || '–'}`
      g.set(k, [...(g.get(k) ?? []), t])
    })
    return [...g.entries()].map(([k, ts]) => ({ k: k.split('|'), s: statistiche(ts)! })).sort((a, b) => b.s.velLorda - a.s.velLorda)
  }, [tuffi])
  const migliore = righe[0]?.s.velLorda
  return (
    <Card titolo="Confronto attrezzi">
      <div className="-mx-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="px-3 py-1 text-left">Attrezzo</th>
              <th className="px-2 text-right">Tuffi</th>
              <th className="px-2 text-right">Passo</th>
              <th className="px-2 text-right">Virata</th>
              <th className="px-2 text-right">Lorda</th>
              <th className="px-3 text-right">Netta</th>
            </tr>
          </thead>
          <tbody>
            {righe.map(({ k: [attr, disc], s }) => (
              <tr key={attr + disc} className="border-t border-slate-100">
                <td className="px-3 py-1.5">
                  <div className="font-medium">{attr}</div>
                  <div className="text-[11px] text-slate-500">
                    {disc} · max {s.distanzaMax} m
                  </div>
                </td>
                <td className="px-2 text-right">{s.tuffi}</td>
                <td className="px-2 text-right font-mono">{tempo(s.passoMedio)}</td>
                <td className="px-2 text-right font-mono">{tempo(s.viratamedia)}</td>
                <td className={`px-2 text-right font-mono ${s.velLorda === migliore ? 'font-bold text-teal-700' : ''}`}>{num(s.velLorda)}</td>
                <td className="px-3 text-right font-mono">{num(s.velNetta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">Velocità in m/s. Con pochi tuffi per attrezzo il confronto è solo indicativo.</p>
    </Card>
  )
}

function Confronto({ tuffi, vasca, titolo }: { tuffi: Tuffo[]; vasca: number; titolo: string }) {
  const righe = useMemo(() => {
    const g = new Map<string, Tuffo[]>()
    tuffi.forEach((t) => g.set(t.atleta, [...(g.get(t.atleta) ?? []), t]))
    return [...g.entries()].map(([n, ts]) => ({ n, s: statistiche(ts)! })).sort((a, b) => b.s.velLorda - a.s.velLorda)
  }, [tuffi])
  if (righe.length < 2) return null
  return (
    <Card titolo={`Confronto atleti (vasca ${vasca} m${titolo ? ` · ${titolo}` : ''})`}>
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
              {t.attrezzo && <span className="rounded bg-teal-50 px-1 text-teal-900">{t.attrezzo}</span>}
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
    <div className="flex rounded-lg bg-card p-0.5">
      {valori.map((v) => (
        <button key={v} onClick={() => onChange(v)} className={`rounded-md px-2.5 py-1 ${valore === v ? 'bg-sky-700 text-white' : 'text-slate-600'}`}>
          {etichetta ? etichetta(v) : v}
        </button>
      ))}
    </div>
  )
}

function Kpi({ titolo, valore, sotto, accento }: { titolo: string; valore: string; sotto?: string; accento?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-card p-3">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{titolo}</div>
      <div className={`cifre text-[1.6rem] leading-tight ${accento ? 'text-sky-700' : 'text-slate-900'}`}>{valore}</div>
      {sotto && <div className="text-[11px] leading-tight text-slate-500">{sotto}</div>}
    </div>
  )
}

export function Card({ titolo, children }: { titolo: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-card p-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
        <span className="h-3 w-1 rounded-full bg-sky-700" />
        {titolo}
      </div>
      {children}
    </div>
  )
}

export function Vuoto({ testo }: { testo: string }) {
  return <div className="rounded-xl border border-slate-200 bg-card p-6 text-center text-sm text-slate-500">{testo}</div>
}
