import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { avviaSync } from './lib/sync'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

avviaSync()

// funzionamento offline in piscina (solo nella versione pubblicata)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
  // scarica subito anche il modulo Excel, così resta in cache (export/import anche offline e dopo un aggiornamento)
  setTimeout(() => import('./lib/excel').then((m) => m.carica()).catch(() => {}), 3000)
}

// riaprendo l'app dopo un aggiornamento pubblicato, ricarica la versione nuova (se non ci sono cronometri in corso)
let versione = ''
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !import.meta.env.PROD) return
  try {
    const html = await fetch('./', { cache: 'no-store' }).then((r) => r.text())
    const v = html.match(/assets\/index-[\w-]+\.js/)?.[0] ?? ''
    versione ||= document.querySelector<HTMLScriptElement>('script[src*="assets/index-"]')?.src.match(/assets\/index-[\w-]+\.js/)?.[0] ?? v
    const lista = JSON.parse(localStorage.getItem('crono.lista') ?? '[]') as { start: number | null; stop: number | null }[]
    const inCorso = lista.some((c) => c.start != null && c.stop == null)
    if (v && v !== versione && !inCorso) location.reload()
  } catch {
    /* offline: resta la versione attuale */
  }
})
