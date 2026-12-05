import { useState } from 'react'
import Cronometri from './pages/Cronometri'
import Statistiche from './pages/Statistiche'
import Archivio from './pages/Archivio'
import { BadgeSync } from './components/Sync'

const TABS = [
  { id: 'crono', label: 'Cronometri', icona: '⏱' },
  { id: 'stat', label: 'Statistiche', icona: '📈' },
  { id: 'arch', label: 'Archivio', icona: '🗂' },
] as const
type Tab = (typeof TABS)[number]['id']

export default function App() {
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('tab') as Tab) || 'crono')
  const vai = (t: Tab) => {
    setTab(t)
    localStorage.setItem('tab', t)
    window.scrollTo(0, 0)
  }
  return (
    <div className="mx-auto min-h-full max-w-3xl px-3 pt-3 pb-24">
      <header className="mb-3 flex items-center justify-between">
        <h1 className="text-lg tracking-[0.18em] text-slate-900">
          <span className="font-light">CRONO</span>
          <span className="font-bold text-sky-700">APNEA</span>
        </h1>
        <BadgeSync
          onClick={() => {
            vai('arch')
            setTimeout(() => document.getElementById('sync')?.scrollIntoView({ behavior: 'smooth' }), 50)
          }}
        />
      </header>
      {/* i cronometri restano montati per non perdere il ticking quando si cambia scheda */}
      <div hidden={tab !== 'crono'}>
        <Cronometri />
      </div>
      {tab === 'stat' && <Statistiche />}
      {tab === 'arch' && <Archivio />}
      <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-[#1a1716]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-3xl">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => vai(t.id)}
              className={`flex flex-1 flex-col items-center border-t-2 py-2 text-xs font-semibold ${tab === t.id ? 'border-sky-700 text-sky-700' : 'border-transparent text-slate-500'}`}
            >
              <span className="text-xl leading-none">{t.icona}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
