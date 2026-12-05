# Cronometro Apnea

Multi-cronometro (fino a 5) per l'apnea dinamica (DYNB / DYN / DNF) con intertempi di vasca e virata,
statistiche per atleta ed export Excel. Funziona offline e si installa sul telefono come app (PWA).

## Uso in piscina
1. Scegli vasca 25/50 m, scrivi il nome dell'atleta, premi **PARTENZA**.
2. Ad ogni tocco a muro premi **MURO**, alla ripartenza premi **RIPARTENZA**.
3. All'uscita premi **STOP**, scegli la distanza (a muro o +5/+10/… m) e **Salva**.

`annulla tap` toglie l'ultimo intertempo sbagliato. I cronometri in corso sopravvivono a un ricaricamento della pagina.

## Dati
I tuffi sono salvati nel browser del dispositivo (IndexedDB) e, se attivata, sincronizzati con un repository
GitHub **privato** separato (file `dati.json`: tuffi, eliminazioni, atleti/preferiti). Questo repository resta senza dati.
La sincronizzazione unisce i dati per tuffo: vince la modifica più recente, nessun tuffo viene perso,
i doppioni creati su dispositivi diversi (stesso Excel importato due volte) vengono riconosciuti.

Dalla scheda **Archivio**:
- **Esporta Excel**: fogli *Tuffi*, *Statistiche atleti*, *Legenda*;
- **Importa Excel**: accetta il vecchio `Training Database.xlsx` (colonne 25, 25v, 50…) e i file esportati;
- **Backup / Ripristina** in JSON.

## Sviluppo
```
npm install
npm run dev
npx tsx scripts/test-excel.ts "<Training Database.xlsx>" out.xlsx   # prova import/export
npx tsx scripts/test-sync.ts                                        # test della logica di unione
node scripts/mock-github.mjs                                        # finto GitHub su :5190 per provare la sync
```
Ogni push su `main` pubblica l'app su GitHub Pages (workflow in `.github/workflows/deploy.yml`).
