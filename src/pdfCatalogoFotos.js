// ============================================================
//  pdfCatalogoFotos.js — el mismo reporte del Excel con fotos, en PDF
//
//  Hoja A4 horizontal. Cada producto es una fila: primero las imágenes
//  (original, principal y demás) y después todos los campos.
//  Usa jsPDF desde CDN (no pesa el bundle).
// ============================================================
import { fotosPorProducto, fotoBase64, camposProducto } from './excelCatalogoFotos'

function cargarJsPDF() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF)
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'
    s.onload = () => window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('No cargó jsPDF'))
    s.onerror = () => reject(new Error('No se pudo cargar jsPDF (revisa tu conexión)'))
    document.head.appendChild(s)
  })
}

// Tamaño real de la imagen (para que no se deforme)
const medir = (src) => new Promise((res) => {
  const im = new Image()
  im.onload = () => res({ w: im.naturalWidth || 1, h: im.naturalHeight || 1 })
  im.onerror = () => res(null)
  im.src = src
})

const sol = (n) => (n == null || n === '' ? '—' : 'S/' + Number(n).toFixed(2))

export async function generarPdfCatalogoFotos(prods, oris, tienda, onProgreso) {
  const lista = (prods || []).filter(Boolean)
  if (!lista.length) return { ok: false, error: 'No hay productos para exportar.' }
  const JsPDF = await cargarJsPDF()
  const { cols, maxOtras } = await fotosPorProducto(lista)
  const nImg = Math.min(2 + maxOtras, 4) // en PDF caben hasta 4 imágenes por fila
  const costoOri = {}
  for (const o of (oris || [])) costoOri[o.id] = o.precio_costo_defecto

  // Bajar fotos de a varias a la vez
  const tareas = []
  lista.forEach((p, r) => cols[p.id].slice(0, nImg).forEach((u, c) => { if (u) tareas.push({ r, c, u }) }))
  const imgs = {}
  let hechas = 0, sig = 0
  const trabajador = async () => {
    while (sig < tareas.length) {
      const t = tareas[sig++]
      const b = await fotoBase64(t.u)
      if (b) {
        const src = 'data:image/' + b.ext + ';base64,' + b.base64
        const dim = await medir(src)
        if (dim) imgs[t.r + '_' + t.c] = { src, ext: b.ext.toUpperCase(), ...dim }
      }
      hechas++
      if (onProgreso) onProgreso(hechas, tareas.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, trabajador))

  const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const W = 297, H = 210, M = 8
  const celW = 30, celH = 40, filaH = 44, txtX = M + nImg * (celW + 2) + 2
  const cabH = 16
  const titulos = ['Imagen original', 'Imagen principal', 'Imagen 3', 'Imagen 4']
  let pagina = 1
  const cabecera = () => {
    doc.setFillColor(46, 117, 182); doc.rect(0, 0, W, 11, 'F')
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
    doc.text((tienda || 'Catálogo') + ' — Reporte de productos con fotos', M, 7.5)
    doc.setFontSize(8); doc.setFont('helvetica', 'normal')
    doc.text(new Date().toLocaleDateString('es-PE') + '   ·   ' + lista.length + ' productos   ·   pág. ' + pagina, W - M, 7.5, { align: 'right' })
    doc.setTextColor(90, 90, 90); doc.setFontSize(7); doc.setFont('helvetica', 'bold')
    for (let c = 0; c < nImg; c++) doc.text(titulos[c], M + c * (celW + 2) + celW / 2, 14.5, { align: 'center' })
    doc.text('Datos del producto', txtX, 14.5)
  }
  cabecera()
  let y = cabH
  lista.forEach((p, r) => {
    if (y + filaH > H - M) { doc.addPage(); pagina++; cabecera(); y = cabH }
    // Imágenes
    for (let c = 0; c < nImg; c++) {
      const x = M + c * (celW + 2)
      doc.setDrawColor(225, 225, 225); doc.rect(x, y, celW, celH)
      const im = imgs[r + '_' + c]
      if (im) {
        const k = Math.min((celW - 1) / im.w, (celH - 1) / im.h)
        const w = im.w * k, h = im.h * k
        try { doc.addImage(im.src, im.ext, x + (celW - w) / 2, y + (celH - h) / 2, w, h, undefined, 'FAST') } catch { /* imagen dañada */ }
      } else {
        doc.setTextColor(170, 170, 170); doc.setFontSize(7); doc.setFont('helvetica', 'normal')
        doc.text(c === 1 && cols[p.id][0] ? 'igual a la original' : '—', x + celW / 2, y + celH / 2, { align: 'center' })
      }
    }
    // Campos
    const d = camposProducto(p, costoOri)
    doc.setTextColor(20, 20, 20); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5)
    doc.text(doc.splitTextToSize(d.codigo + '  ·  ' + d.nombre, W - M - txtX)[0], txtX, y + 5)
    const filas = [
      ['Línea', d.linea], ['Categoría', d.categoria], ['Origen', d.origen], ['Stock', String(d.stock)],
      ['Color', d.color], ['Talla', d.talla], ['Género', d.genero], ['Fecha registro', d.fecha],
      ['Costo origen', sol(d.costoOrigen)], ['Costo c/u', sol(d.costo)], ['Precio venta c/u', sol(d.venta)], ['Ganancia c/u', sol(d.ganancia)],
    ]
    const colW = (W - M - txtX) / 3
    doc.setFontSize(7.5)
    filas.forEach(([k, v], i) => {
      const cx = txtX + Math.floor(i / 4) * colW, cy = y + 11 + (i % 4) * 5.2
      doc.setFont('helvetica', 'normal'); doc.setTextColor(120, 120, 120); doc.text(k + ':', cx, cy)
      doc.setFont('helvetica', 'bold')
      if (k === 'Ganancia c/u' && d.ganancia != null && d.ganancia < 0) doc.setTextColor(192, 0, 0); else doc.setTextColor(20, 20, 20)
      doc.text(doc.splitTextToSize(v || '—', colW - 24)[0], cx + 23, cy)
    })
    if (d.observacion) {
      doc.setFont('helvetica', 'normal'); doc.setTextColor(90, 90, 90)
      doc.text(doc.splitTextToSize('Obs.: ' + d.observacion, W - M - txtX).slice(0, 2), txtX, y + 33)
    }
    doc.setDrawColor(235, 235, 235); doc.line(M, y + filaH - 2, W - M, y + filaH - 2)
    y += filaH
  })

  doc.save('Catalogo_fotos_' + new Date().toISOString().slice(0, 10) + '.pdf')
  return { ok: true, items: lista.length, fotos: Object.keys(imgs).length, recortadas: 2 + maxOtras > 4 }
}
