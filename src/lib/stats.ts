import type { Tuffo } from './db'

const somma = (a: (number | null | undefined)[]) => a.reduce<number>((s, x) => s + (x ?? 0), 0)
export const media = (a: number[]) => (a.length ? somma(a) / a.length : NaN)
function devStd(a: number[]) {
  if (a.length < 2) return NaN
  const m = media(a)
  return Math.sqrt(somma(a.map((x) => (x - m) ** 2)) / (a.length - 1))
}

export interface Analisi {
  totale: number
  tempoNuoto: number
  tempoVirate: number
  vascheIntere: number[] // tempi delle vasche complete
  parziale: { tempo: number; metri: number } | null
  passoMedio: number // media vasche complete
  viratamedia: number
  velLorda: number // m/s compreso virate
  velNetta: number // m/s solo nuoto
  quotaVirate: number // % tempo in virata (+ uscita)
  regolarita: number // coeff. di variazione delle vasche complete
  calo: number // ultima vasca completa - prima vasca completa (s)
}

export function analizza(t: Tuffo): Analisi {
  const n = Math.floor(t.distanza / t.vasca + 1e-9)
  const vascheIntere = t.nuoto.slice(0, Math.min(n, t.nuoto.length))
  const parziale = t.nuoto.length > n ? { tempo: t.nuoto[n], metri: t.distanza - n * t.vasca } : null
  const tempoNuoto = somma(t.nuoto)
  const virate = t.virate.filter((v): v is number => v != null)
  const tempoVirate = somma(virate)
  const totale = tempoNuoto + tempoVirate + (t.uscita ?? 0)
  const pm = media(vascheIntere)
  return {
    totale,
    tempoNuoto,
    tempoVirate,
    vascheIntere,
    parziale,
    passoMedio: pm,
    viratamedia: media(virate),
    velLorda: totale > 0 ? t.distanza / totale : NaN,
    velNetta: tempoNuoto > 0 ? t.distanza / tempoNuoto : NaN,
    quotaVirate: totale > 0 ? (tempoVirate + (t.uscita ?? 0)) / totale : NaN,
    regolarita: devStd(vascheIntere) / pm,
    calo: vascheIntere.length >= 2 ? vascheIntere[vascheIntere.length - 1] - vascheIntere[0] : NaN,
  }
}

export interface StatAtleta {
  tuffi: number
  giornate: number
  distanzaMax: number
  distanzaMedia: number
  durataMax: number
  durataMedia: number
  passoMedio: number
  passoMigliore: number
  viratamedia: number
  virataMigliore: number
  velLorda: number
  velNetta: number
  velLordaMax: number
  quotaVirate: number
  regolarita: number
  calo: number
  metriTotali: number
  perVasca: { vasca: number; media: number; n: number }[] // passo medio per posizione (1ª, 2ª…)
  perVirata: { virata: number; media: number; n: number }[]
  andamento: { data: string; velLorda: number; velNetta: number; passo: number; virata: number; distanzaMax: number }[]
  proiezione: (metri: number) => number
}

export function statistiche(tuffi: Tuffo[]): StatAtleta | null {
  if (!tuffi.length) return null
  const an = tuffi.map((t) => ({ t, a: analizza(t) }))
  const tutteVasche = an.flatMap((x) => x.a.vascheIntere)
  const tutteVirate = tuffi.flatMap((t) => t.virate.filter((v): v is number => v != null))
  const ok = (v: number) => isFinite(v)

  const perVasca: StatAtleta['perVasca'] = []
  const perVirata: StatAtleta['perVirata'] = []
  for (const { t, a } of an) {
    a.vascheIntere.forEach((v, i) => {
      perVasca[i] ??= { vasca: i + 1, media: 0, n: 0 }
      perVasca[i].media += v
      perVasca[i].n++
    })
    t.virate.forEach((v, i) => {
      if (v == null) return
      perVirata[i] ??= { virata: i + 1, media: 0, n: 0 }
      perVirata[i].media += v
      perVirata[i].n++
    })
  }
  perVasca.forEach((p) => (p.media /= p.n))
  perVirata.forEach((p) => (p.media /= p.n))

  const giorni = new Map<string, typeof an>()
  for (const x of an) giorni.set(x.t.data, [...(giorni.get(x.t.data) ?? []), x])
  const andamento = [...giorni.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, xs]) => ({
      data,
      velLorda: media(xs.map((x) => x.a.velLorda).filter(ok)),
      velNetta: media(xs.map((x) => x.a.velNetta).filter(ok)),
      passo: media(xs.flatMap((x) => x.a.vascheIntere)),
      virata: media(xs.flatMap((x) => x.t.virate.filter((v): v is number => v != null))),
      distanzaMax: Math.max(...xs.map((x) => x.t.distanza)),
    }))

  const passoMedio = media(tutteVasche)
  const viratamedia = media(tutteVirate)
  const vasca = tuffi[0].vasca
  return {
    tuffi: tuffi.length,
    giornate: giorni.size,
    distanzaMax: Math.max(...tuffi.map((t) => t.distanza)),
    distanzaMedia: media(tuffi.map((t) => t.distanza)),
    durataMax: Math.max(...an.map((x) => x.a.totale)),
    durataMedia: media(an.map((x) => x.a.totale)),
    passoMedio,
    passoMigliore: Math.min(...tutteVasche),
    viratamedia,
    virataMigliore: Math.min(...tutteVirate),
    velLorda: media(an.map((x) => x.a.velLorda).filter(ok)),
    velNetta: media(an.map((x) => x.a.velNetta).filter(ok)),
    velLordaMax: Math.max(...an.map((x) => x.a.velLorda).filter(ok)),
    quotaVirate: media(an.map((x) => x.a.quotaVirate).filter(ok)),
    regolarita: media(an.map((x) => x.a.regolarita).filter(ok)),
    calo: media(an.map((x) => x.a.calo).filter(ok)),
    metriTotali: somma(tuffi.map((t) => t.distanza)),
    perVasca,
    perVirata,
    andamento,
    // tempo stimato: vasche intere al passo medio + virate medie (+ eventuale parziale proporzionale)
    proiezione: (metri: number) => {
      const intere = Math.floor(metri / vasca)
      const resto = metri - intere * vasca
      const nVirate = resto > 0 ? intere : Math.max(intere - 1, 0)
      return intere * passoMedio + nVirate * (isFinite(viratamedia) ? viratamedia : 0) + (resto / vasca) * passoMedio
    },
  }
}

/** Ricostruisce nuoto/virate/uscita dai timestamp del cronometro. */
export function daTimestamp(start: number, taps: number[], stop: number) {
  const punti = [start, ...taps, stop]
  const nuoto: number[] = []
  const virate: number[] = []
  let uscita: number | undefined
  for (let i = 1; i < punti.length; i++) {
    const d = (punti[i] - punti[i - 1]) / 1000
    const fase = (i - 1) % 2 === 0 ? 'nuoto' : 'virata'
    const ultimo = i === punti.length - 1
    if (fase === 'nuoto') nuoto.push(d)
    else if (ultimo) uscita = d
    else virate.push(d)
  }
  return { nuoto, virate, uscita, tocchi: Math.ceil(taps.length / 2), fermoAMuro: taps.length % 2 === 1 }
}
