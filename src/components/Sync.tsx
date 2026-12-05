import { useState } from 'react'
import { leggiConfig, REPO_PREDEFINITO, salvaConfig, scollega, sincronizza, useStatoSync, type Fase } from '../lib/sync'

const STILE: Record<Fase, { pallino: string; testo: string }> = {
  spento: { pallino: 'bg-slate-300', testo: 'Non sincronizzato' },
  sincronizzato: { pallino: 'bg-emerald-500', testo: 'Sincronizzato' },
  'in attesa': { pallino: 'bg-amber-400', testo: 'In attesa' },
  'in corso': { pallino: 'bg-sky-500 animate-pulse', testo: 'Sincronizzo…' },
  errore: { pallino: 'bg-rose-500', testo: 'Errore sync' },
}

function quando(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  const oggi = new Date().toDateString() === d.toDateString()
  return oggi
    ? `oggi ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Indicatore compatto per l'intestazione. */
export function BadgeSync({ onClick }: { onClick: () => void }) {
  const s = useStatoSync()
  const st = STILE[s.fase]
  return (
    <button onClick={onClick} title={s.messaggio} className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm">
      <span className={`h-2.5 w-2.5 rounded-full ${st.pallino}`} />
      {st.testo}
    </button>
  )
}

/** Sezione Impostazioni sincronizzazione (in Archivio). */
export function ImpostazioniSync() {
  const s = useStatoSync()
  const cfg = leggiConfig()
  const [modifica, setModifica] = useState(!cfg)
  const [token, setToken] = useState('')
  const [repo, setRepo] = useState(cfg?.repo ?? REPO_PREDEFINITO)
  const st = STILE[s.fase]

  return (
    <div className="rounded-xl bg-white p-3 shadow-sm" id="sync">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold text-slate-700">Sincronizzazione GitHub</div>
        <span className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className={`h-2.5 w-2.5 rounded-full ${st.pallino}`} />
          {st.testo}
        </span>
      </div>

      {cfg && !modifica ? (
        <div className="space-y-2 text-sm">
          <div className={`rounded-lg p-2 ${s.fase === 'errore' ? 'bg-rose-50 text-rose-800' : 'bg-slate-50 text-slate-700'}`}>
            {s.messaggio}
            {s.ultima && <div className="text-xs text-slate-500">Ultima sincronizzazione: {quando(s.ultima)}</div>}
          </div>
          <div className="text-xs text-slate-500">
            Repository: <span className="font-mono">{cfg.repo}</span>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => void sincronizza()}
              disabled={s.fase === 'in corso'}
              className="flex-1 rounded-lg bg-sky-700 px-3 py-2 font-semibold text-white disabled:opacity-40"
            >
              Sincronizza ora
            </button>
            <button onClick={() => setModifica(true)} className="rounded-lg px-3 py-2 ring-1 ring-slate-200">
              Cambia token
            </button>
            <button
              onClick={() => confirm('Scollegare questo dispositivo? I dati restano qui e su GitHub.') && scollega()}
              className="rounded-lg px-3 py-2 text-rose-600 ring-1 ring-rose-200"
            >
              Scollega
            </button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            salvaConfig({ token, repo })
            setToken('')
            setModifica(false)
          }}
        >
          <p className="text-xs text-slate-500">
            Con un token GitHub i tuffi restano uguali su telefono e PC, salvati nel repository privato. Il token resta solo su questo dispositivo.
          </p>
          <label className="block">
            Repository dati
            <input
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="utente/repository"
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs"
            />
          </label>
          <label className="block">
            Token GitHub personale
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="github_pat_…"
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono text-xs"
            />
          </label>
          <div className="flex gap-2">
            <button disabled={!token.trim() || !/^[\w.-]+\/[\w.-]+$/.test(repo.trim())} className="flex-1 rounded-lg bg-sky-700 px-3 py-2 font-semibold text-white disabled:opacity-40">
              Collega e sincronizza
            </button>
            {cfg && (
              <button type="button" onClick={() => setModifica(false)} className="rounded-lg px-3 py-2 ring-1 ring-slate-200">
                Annulla
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  )
}
