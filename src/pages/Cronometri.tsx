import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import db, { assicuraAtleta, DISCIPLINE, ordinaNomi, type Disciplina } from '../lib/db'
import { daTimestamp } from '../lib/stats'
import { oggi, r2, tempo } from '../lib/format'

interface Crono {
  key: string
  atleta: string
  disciplina: Disciplina
  attrezzo?: string
  start: number | null
  taps: number[] // alternati: tocco muro, ripartenza, tocco muro, …
  stop: number | null
}

const MAX = 5
const nuovo = (disciplina: Disciplina = 'DYNB'): Crono => ({
  key: Math.random().toString(36).slice(2),
  atleta: '',
  disciplina,
  start: null,
  taps: [],
  stop: null,
})

function leggi<T>(k: string, def: T): T {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : def
  } catch {
    return def
  }
}

export default function Cronometri() {
  const [cronos, setCronos] = useState<Crono[]>(() => leggi('crono.lista', [nuovo()]))
  const [vasca, setVasca] = useState<25 | 50>(() => leggi('crono.vasca', 25))
  const [, setTick] = useState(0)
  const atleti = useLiveQuery(() => db.atleti.toArray(), []) ?? []
  const tuffi = useLiveQuery(() => db.tuffi.orderBy('data').toArray(), []) ?? []
  const nomi = useMemo(() => ordinaNomi(atleti.map((a) => a.nome), atleti), [atleti])
  const preferiti = useMemo(
    () => atleti.filter((a) => a.preferito).sort((a, b) => a.preferito! - b.preferito!).map((a) => a.nome),
    [atleti],
  )
  // ultimo attrezzo/specialità usati da ciascun atleta, per precompilare il cronometro
  const ultimo = useMemo(() => {
    const m = new Map<string, { disciplina: Disciplina; attrezzo?: string }>()
    for (const t of tuffi) m.set(t.atleta.toLowerCase(), { disciplina: t.disciplina, attrezzo: t.attrezzo })
    return m
  }, [tuffi])
  const attrezzi = useMemo(() => [...new Set(tuffi.map((t) => t.attrezzo).filter(Boolean) as string[])].sort(), [tuffi])

  useEffect(() => localStorage.setItem('crono.lista', JSON.stringify(cronos)), [cronos])
  useEffect(() => localStorage.setItem('crono.vasca', JSON.stringify(vasca)), [vasca])

  const inCorso = cronos.some((c) => c.start != null && c.stop == null)
  useEffect(() => {
    if (!inCorso) return
    const id = setInterval(() => setTick((t) => t + 1), 100)
    // tiene lo schermo acceso mentre un cronometro è in corso
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {})
    return () => {
      clearInterval(id)
      lock?.release().catch(() => {})
    }
  }, [inCorso])

  const aggiorna = (key: string, f: (c: Crono) => Crono) => setCronos((cs) => cs.map((c) => (c.key === key ? f(c) : c)))

  async function salva(c: Crono, distanza: number, note: string) {
    const { nuoto, virate, uscita } = daTimestamp(c.start!, c.taps, c.stop!)
    const data = oggi()
    const atleta = c.atleta.trim()
    const precedenti = await db.tuffi.where({ data, atleta }).count()
    await db.tuffi.add({
      data,
      atleta,
      disciplina: c.disciplina,
      attrezzo: c.attrezzo?.trim() || undefined,
      vasca,
      numero: precedenti + 1,
      distanza,
      nuoto: nuoto.map(r2),
      virate: virate.map(r2),
      uscita: uscita != null ? r2(uscita) : undefined,
      note: note.trim() || undefined,
      creatoIl: new Date().toISOString(),
    })
    await assicuraAtleta(atleta)
    aggiorna(c.key, (x) => ({ ...x, start: null, taps: [], stop: null }))
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="flex rounded-lg bg-white p-1 shadow-sm">
          {([25, 50] as const).map((v) => (
            <button
              key={v}
              disabled={inCorso}
              onClick={() => setVasca(v)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${vasca === v ? 'bg-sky-700 text-white' : 'text-slate-600'}`}
            >
              Vasca {v} m
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <button
          disabled={cronos.length >= MAX}
          onClick={() => setCronos((cs) => [...cs, nuovo(cs[cs.length - 1]?.disciplina)])}
          className="rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-40"
        >
          + Cronometro
        </button>
      </div>

      <datalist id="atleti">
        {nomi.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="attrezzi">
        {attrezzi.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>

      {cronos.map((c, i) => (
        <Scheda
          key={c.key}
          c={c}
          indice={i}
          vasca={vasca}
          puoRimuovere={cronos.length > 1}
          suggeriti={preferiti.filter((n) => !cronos.some((x) => x.atleta.trim().toLowerCase() === n.toLowerCase()))}
          onAtleta={(nome) =>
            aggiorna(c.key, (x) => {
              const u = ultimo.get(nome.trim().toLowerCase())
              return u ? { ...x, atleta: nome, disciplina: u.disciplina || x.disciplina, attrezzo: u.attrezzo ?? x.attrezzo } : { ...x, atleta: nome }
            })
          }
          onChange={(f) => aggiorna(c.key, f)}
          onRimuovi={() => setCronos((cs) => cs.filter((x) => x.key !== c.key))}
          onSalva={(d, n) => salva(c, d, n)}
        />
      ))}
    </div>
  )
}

const COLORI = ['border-sky-500', 'border-emerald-500', 'border-amber-500', 'border-fuchsia-500', 'border-rose-500']

function Scheda({
  c,
  indice,
  vasca,
  puoRimuovere,
  suggeriti,
  onAtleta,
  onChange,
  onRimuovi,
  onSalva,
}: {
  c: Crono
  indice: number
  vasca: 25 | 50
  puoRimuovere: boolean
  suggeriti: string[]
  onAtleta: (nome: string) => void
  onChange: (f: (c: Crono) => Crono) => void
  onRimuovi: () => void
  onSalva: (distanza: number, note: string) => Promise<void>
}) {
  const ora = Date.now()
  const fase = c.start == null ? 'pronto' : c.stop != null ? 'finito' : c.taps.length % 2 === 0 ? 'nuoto' : 'virata'
  const fine = c.stop ?? ora
  const totale = c.start != null ? (fine - c.start) / 1000 : 0
  const ultimoPunto = c.taps.length ? c.taps[c.taps.length - 1] : c.start
  const parziale = ultimoPunto != null ? (fine - ultimoPunto) / 1000 : 0
  const seg = c.start != null ? daTimestamp(c.start, c.taps, fine) : null
  const tocchi = Math.ceil(c.taps.length / 2)
  const nomeOk = c.atleta.trim().length > 0

  const tap = () => {
    const t = Date.now()
    if (fase === 'pronto') onChange((x) => ({ ...x, start: t, taps: [], stop: null }))
    else if (fase === 'nuoto' || fase === 'virata') onChange((x) => ({ ...x, taps: [...x.taps, t] }))
  }

  return (
    <div className={`rounded-xl border-l-8 bg-white p-3 shadow-sm ${COLORI[indice % COLORI.length]}`}>
      <div className="flex items-center gap-2">
        <input
          list="atleti"
          value={c.atleta}
          onChange={(e) => onAtleta(e.target.value)}
          placeholder={`Atleta ${indice + 1}`}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-base font-semibold"
        />
        <select
          value={c.disciplina}
          onChange={(e) => onChange((x) => ({ ...x, disciplina: e.target.value as Disciplina }))}
          className="rounded-lg border border-slate-300 px-1 py-1.5 text-sm"
        >
          {DISCIPLINE.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        {puoRimuovere && fase === 'pronto' && (
          <button onClick={onRimuovi} className="px-2 text-xl text-slate-400" aria-label="Rimuovi cronometro">
            ×
          </button>
        )}
      </div>

      {fase === 'pronto' && !nomeOk && suggeriti.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {suggeriti.map((n) => (
            <button key={n} onClick={() => onAtleta(n)} className="rounded-full bg-amber-50 px-2.5 py-1 text-sm text-amber-900 ring-1 ring-amber-200">
              ★ {n}
            </button>
          ))}
        </div>
      )}
      <input
        list="attrezzi"
        value={c.attrezzo ?? ''}
        onChange={(e) => onChange((x) => ({ ...x, attrezzo: e.target.value }))}
        placeholder="Attrezzo (es. C4 250 Carbon)"
        className="mt-1.5 w-full rounded-lg border border-slate-200 px-2 py-1 text-sm text-teal-900"
      />

      <div className="mt-2 flex items-end justify-between">
        <div className="font-mono text-4xl font-bold tabular-nums tracking-tight">{tempo(totale)}</div>
        <div className="text-right text-xs text-slate-500">
          {fase === 'nuoto' && <div>vasca {tocchi + 1}</div>}
          {fase === 'virata' && <div>virata {tocchi}</div>}
          {(fase === 'nuoto' || fase === 'virata') && (
            <div className="font-mono text-xl font-semibold text-slate-700 tabular-nums">{tempo(parziale)}</div>
          )}
          {fase !== 'pronto' && <div>{tocchi * vasca} m</div>}
        </div>
      </div>

      {seg && (seg.nuoto.length > 1 || seg.virate.length > 0 || fase === 'finito') && (
        <div className="mt-1 flex flex-wrap gap-1 text-xs">
          {seg.nuoto.map((n, i) => {
            const inCorso = fase === 'nuoto' && i === seg.nuoto.length - 1
            if (inCorso) return null
            return (
              <span key={i} className="contents">
                <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-sky-900">
                  {(i + 1) * vasca}: {tempo(n)}
                </span>
                {seg.virate[i] != null && !(fase === 'virata' && i === seg.virate.length) && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-amber-900">v {tempo(seg.virate[i])}</span>
                )}
              </span>
            )
          })}
          {fase === 'finito' && seg.uscita != null && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">uscita {tempo(seg.uscita)}</span>
          )}
        </div>
      )}

      {fase !== 'finito' ? (
        <div className="mt-2 flex gap-2">
          <button
            onClick={tap}
            disabled={fase === 'pronto' && !nomeOk}
            className={`h-16 flex-1 rounded-xl text-xl font-bold text-white shadow active:scale-[0.98] disabled:opacity-40 ${
              fase === 'pronto' ? 'bg-emerald-600' : fase === 'nuoto' ? 'bg-sky-700' : 'bg-amber-500'
            }`}
          >
            {fase === 'pronto' ? (nomeOk ? 'PARTENZA' : 'Inserisci il nome') : fase === 'nuoto' ? 'MURO' : 'RIPARTENZA'}
          </button>
          {fase !== 'pronto' && (
            <div className="flex flex-col gap-1">
              <button
                onClick={() => onChange((x) => ({ ...x, stop: Date.now() }))}
                className="h-10 rounded-lg bg-rose-600 px-4 text-sm font-bold text-white"
              >
                STOP
              </button>
              <button
                onClick={() =>
                  onChange((x) => (x.taps.length ? { ...x, taps: x.taps.slice(0, -1) } : { ...x, start: null }))
                }
                className="h-5 text-xs text-slate-500 underline"
              >
                annulla tap
              </button>
            </div>
          )}
        </div>
      ) : (
        <Conclusione
          key={c.stop}
          vasca={vasca}
          tocchi={tocchi}
          aMuro={c.taps.length % 2 === 1}
          onRiprendi={() => onChange((x) => ({ ...x, stop: null }))}
          onScarta={() => onChange((x) => ({ ...x, start: null, taps: [], stop: null }))}
          onSalva={onSalva}
        />
      )}
    </div>
  )
}

function Conclusione({
  vasca,
  tocchi,
  aMuro,
  onRiprendi,
  onScarta,
  onSalva,
}: {
  vasca: number
  tocchi: number
  aMuro: boolean
  onRiprendi: () => void
  onScarta: () => void
  onSalva: (distanza: number, note: string) => Promise<void>
}) {
  const base = tocchi * vasca
  const opzioni = useMemo(
    () => (aMuro ? [base] : [base + vasca, ...[5, 10, 15, 20].filter((m) => m < vasca).map((m) => base + m)]),
    [aMuro, base, vasca],
  )
  const [distanza, setDistanza] = useState(opzioni[0])
  const [note, setNote] = useState('')
  const [salvando, setSalvando] = useState(false)

  return (
    <div className="mt-2 space-y-2 rounded-lg bg-slate-50 p-2">
      <div className="text-sm font-semibold">Distanza percorsa</div>
      <div className="flex flex-wrap items-center gap-1">
        {opzioni.map((o, i) => (
          <button
            key={o}
            onClick={() => setDistanza(o)}
            className={`rounded-lg px-2.5 py-1.5 text-sm font-semibold ${distanza === o ? 'bg-sky-700 text-white' : 'bg-white shadow-sm'}`}
          >
            {o} m{!aMuro && i === 0 ? ' (a muro)' : ''}
          </button>
        ))}
        <input
          type="number"
          inputMode="numeric"
          value={distanza}
          onChange={(e) => setDistanza(Number(e.target.value))}
          className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
        />
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note (pinne, zavorra, sensazioni…)"
        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
      />
      <div className="flex gap-2">
        <button
          disabled={salvando || !(distanza > 0)}
          onClick={async () => {
            setSalvando(true)
            await onSalva(distanza, note)
          }}
          className="h-11 flex-1 rounded-lg bg-emerald-600 font-bold text-white disabled:opacity-40"
        >
          Salva
        </button>
        <button onClick={onRiprendi} className="h-11 rounded-lg bg-white px-3 text-sm shadow-sm">
          Riprendi
        </button>
        <button
          onClick={() => confirm('Scartare questo tuffo?') && onScarta()}
          className="h-11 rounded-lg bg-white px-3 text-sm text-rose-600 shadow-sm"
        >
          Scarta
        </button>
      </div>
    </div>
  )
}
