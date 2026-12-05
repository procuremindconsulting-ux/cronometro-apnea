/**
 * Crea un PDF A4 dalle sezioni marcate data-pdf dentro `radice`:
 * ogni sezione diventa un'immagine e va a pagina nuova se non ci sta, così nessun grafico viene tagliato.
 */
export async function creaPdf(radice: HTMLElement, titoloFile: string): Promise<File> {
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true })
  const L = 210
  const H = 297
  const M = 10
  const larghezza = L - 2 * M
  const spazio = 4
  let y = M

  const sfondo = getComputedStyle(radice).backgroundColor || '#ffffff'
  const blocchi = [...radice.querySelectorAll<HTMLElement>('[data-pdf]')]
  for (const b of blocchi) {
    // se l'app va in background il disegno si sospende: meglio un errore chiaro che un'attesa infinita
    const canvas = await Promise.race([
      toCanvas(b, { pixelRatio: 2, backgroundColor: sfondo, skipFonts: true }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("tempo scaduto: tieni l'app aperta mentre crea il PDF e riprova")), 20000)),
    ])
    const altezza = (canvas.height / canvas.width) * larghezza
    if (y + altezza > H - M && y > M) {
      pdf.addPage()
      y = M
    }
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', M, y, larghezza, Math.min(altezza, H - 2 * M))
    y += altezza + spazio
  }

  const pagine = pdf.getNumberOfPages()
  for (let i = 1; i <= pagine; i++) {
    pdf.setPage(i)
    pdf.setFontSize(8)
    pdf.setTextColor(150)
    pdf.text(`Cronometro Apnea · pagina ${i}/${pagine}`, L - M, H - 5, { align: 'right' })
  }
  const nome = `${titoloFile.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`
  return new File([pdf.output('blob')], nome, { type: 'application/pdf' })
}
