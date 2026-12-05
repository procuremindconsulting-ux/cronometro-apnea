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
        <div className="flex rounded-lg bg-card p-1">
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
          className="rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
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

const COLORI = ['border-[#ff5a1f]', 'border-[#f5a623]', 'border-[#38bdf8]', 'border-[#a78bfa]', 'border-[#a3e635]']

/** Tempo in stile cronografo: minuti spenti se zero, secondi in arancione, decimi piccoli. */
function Cifre({ sec, attivo = true, className = '' }: { sec: number; attivo?: boolean; className?: string }) {
  const m = Math.floor(sec / 60)
  const resto = sec - m * 60
  const s = Math.floor(resto)
  const d = Math.floor((resto - s) * 10)
  const acceso = attivo ? 'text-sky-700' : 'text-slate-400'
  return (
    <span className={`cifre leading-none ${className}`}>
      <span className={m > 0 && attivo ? 'text-slate-800' : 'text-slate-400'}>{String(m).padStart(2, '0')}:</span>
      <span className={acceso}>{String(s).padStart(2, '0')}</span>
      <span className={`text-[0.55em] ${acceso}`}>.{d}</span>
    </span>
  )
}

/** Quadrante: tacche dei secondi, arco arancione sul minuto in corso, pallini ambra ai tocchi a muro. */
function Quadrante({ sec, tocchi, attivo }: { sec: number; tocchi: number[]; attivo: boolean }) {
  const R = 25
  const C = 2 * Math.PI * R
  const frazione = (sec % 60) / 60
  const punto = (t: number) => {
    const a = ((t % 60) / 60) * 2 * Math.PI - Math.PI / 2
    return { x: 32 + R * Math.cos(a), y: 32 + R * Math.sin(a) }
  }
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0" aria-hidden>
      {Array.from({ length: 60 }, (_, i) => {
        const a = (i / 60) * 2 * Math.PI
        const lungo = i % 5 === 0
        const r1 = 31
        const r2 = lungo ? 27.5 : 29.5
        return (
          <line
            key={i}
            x1={32 + r1 * Math.sin(a)}
            y1={32 - r1 * Math.cos(a)}
            x2={32 + r2 * Math.sin(a)}
            y2={32 - r2 * Math.cos(a)}
            stroke={lungo ? '#8a817a' : '#4b4440'}
            strokeWidth={lungo ? 1.2 : 0.8}
          />
        )
      })}
      <circle cx="32" cy="32" r={R} fill="none" stroke="#2f2a27" strokeWidth="3" />
      {attivo && (
        <circle
          cx="32"
          cy="32"
          r={R}
          fill="none"
          stroke="#ff5a1f"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${frazione * C} ${C}`}
          transform="rotate(-90 32 32)"
        />
      )}
      {tocchi.map((t, i) => {
        const p = punto(t)
        return <circle key={i} cx={p.x} cy={p.y} r="2.6" fill="#f5a623" stroke="#231f1d" strokeWidth="1" />
      })}
      <circle cx="32" cy="32" r="15" fill="#1a1716" stroke={attivo ? '#ff5a1f' : '#3c3632'} strokeWidth="2.5" />
      <text x="32" y="36" textAnchor="middle" fontSize="11" fontWeight="300" fill={attivo ? '#f4efea' : '#6f6761'}>
        {Math.floor(sec / 60)}′
      </text>
    </svg>
  )
}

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
    <div className={`rounded-xl border-l-4 border-y border-r border-y-slate-200 border-r-slate-200 bg-card p-3 ${COLORI[indice % COLORI.length]}`}>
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

      <div className="mt-2 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Cifre sec={totale} attivo={fase !== 'pronto'} className="text-[2.9rem]" />
          <div className="mt-1 flex items-baseline gap-2 text-[11px] uppercase tracking-wide text-slate-500">
            {fase === 'nuoto' && <span className="text-sky-700">Vasca {tocchi + 1}</span>}
            {fase === 'virata' && <span className="text-amber-500">Virata {tocchi}</span>}
            {fase === 'finito' && <span>Fine</span>}
            {fase === 'pronto' && <span>Pronto</span>}
            {(fase === 'nuoto' || fase === 'virata') && <Cifre sec={parziale} className="text-lg normal-case" />}
            {fase !== 'pronto' && <span className="ml-auto normal-case">{tocchi * vasca} m</span>}
          </div>
        </div>
        <Quadrante
          sec={totale}
          attivo={fase === 'nuoto' || fase === 'virata'}
          tocchi={c.start != null ? c.taps.filter((_, i) => i % 2 === 0).map((t) => (t - c.start!) / 1000) : []}
        />
      </div>

      {seg && (seg.nuoto.length > 1 || seg.virate.length > 0 || fase === 'finito') && (
        <div className="mt-1 flex flex-wrap gap-1 text-xs">
          {seg.nuoto.map((n, i) => {
            const inCorso = fase === 'nuoto' && i === seg.nuoto.length - 1
            if (inCorso) return null
            return (
              <span key={i} className="contents">
                <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-sky-900">
                  {(i + 1) * vasca}: {tempo(n)}
                </span>
                {seg.virate[i] != null && !(fase === 'virata' && i === seg.virate.length) && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-amber-900">v {tempo(seg.virate[i])}</span>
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
        <div className="mt-3 flex gap-1.5">
          <button
            onClick={tap}
            disabled={fase === 'pronto' && !nomeOk}
            className={`taglio-dx h-16 flex-1 pr-5 text-xl font-bold tracking-wider active:brightness-110 disabled:opacity-35 ${
              fase === 'nuoto' ? 'bg-amber-500 text-[#1b1512]' : 'bg-sky-700 text-white'
            }`}
          >
            {fase === 'pronto' ? (nomeOk ? '▶ PARTENZA' : 'Inserisci il nome') : fase === 'nuoto' ? '⚑ MURO' : '↻ RIPARTENZA'}
          </button>
          {fase !== 'pronto' && (
            <div className="flex w-24 flex-col gap-1">
              <button
                onClick={() => onChange((x) => ({ ...x, stop: Date.now() }))}
                className="taglio-sx h-11 bg-slate-300 pl-4 text-sm font-bold tracking-wider text-rose-600"
              >
                ■ STOP
              </button>
              <button
                onClick={() =>
                  onChange((x) => (x.taps.length ? { ...x, taps: x.taps.slice(0, -1) } : { ...x, start: null }))
                }
                className="h-4 text-right text-[11px] text-slate-500 underline"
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
            className={`rounded-lg px-2.5 py-1.5 text-sm font-semibold ${distanza === o ? 'bg-sky-700 text-white' : 'bg-card ring-1 ring-slate-200'}`}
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
        <button onClick={onRiprendi} className="h-11 rounded-lg bg-card px-3 text-sm">
          Riprendi
        </button>
        <button
          onClick={() => confirm('Scartare questo tuffo?') && onScarta()}
          className="h-11 rounded-lg bg-card px-3 text-sm text-rose-600"
        >
          Scarta
        </button>
      </div>
    </div>
  )
}
