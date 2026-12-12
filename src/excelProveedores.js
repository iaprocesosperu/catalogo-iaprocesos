// ============================================================
//  excelProveedores.js — Excel de pago a proveedores CON FOTOS
//
//  Genera un .xlsx agrupado por proveedor con las prendas que aún
//  le debes (costo_devuelto = false): foto incrustada, costo c/u,
//  cantidad y total. Al final de cada proveedor, su total a pagar.
//
//  Usa ExcelJS (incrusta imágenes dentro del Excel). Se carga desde
//  CDN en el navegador la primera vez que se usa, así NO hay que
//  instalar nada ni pesa el bundle, y el build de Vercel no se rompe.
// ============================================================

// Carga ExcelJS desde CDN una sola vez (lo deja en window.ExcelJS)
function cargarExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS)
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'
    s.onload = () => window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('No cargó ExcelJS'))
    s.onerror = () => reject(new Error('No se pudo cargar ExcelJS (revisa tu conexión)'))
    document.head.appendChild(s)
  })
}

// Descarga una imagen y la devuelve como base64 (para incrustar). Si falla, null.
async function fotoBase64(url) {
  if (!url) return null
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const blob = await r.blob()
    const buf = await blob.arrayBuffer()
    // extensión por content-type
    const ct = blob.type || ''
    const ext = ct.includes('png') ? 'png' : (ct.includes('webp') ? 'png' : 'jpeg')
    // base64
    let binary = ''
    const bytes = new Uint8Array(buf)
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    return { base64: btoa(binary), ext: ext === 'webp' ? 'jpeg' : ext }
  } catch { return null }
}

// ventas: array de ventas (ya filtradas a las del usuario logueado).
// orisAll: todos los orígenes (para saber qué origen tiene proveedor externo y cuál).
// Incluye las ventas PENDIENTES (costo_devuelto = false) cuyo ORIGEN tiene un
// proveedor externo, AUNQUE el costo sea 0 (así se ven las mal configuradas).
// onProgreso(hechas, total): callback opcional para mostrar avance.
export async function generarExcelProveedores(ventas, orisAll, onProgreso) {
  const ExcelJS = await cargarExcelJS()

  // Mapa origen_id -> proveedor_id (del origen)
  const provDeOrigen = {}
  // Mapa origen_id -> costo por defecto del origen (para comparar con el costo de la prenda)
  const costoDeOrigen = {}
  for (const o of (orisAll || [])) {
    provDeOrigen[o.id] = o.proveedor_id || null
    costoDeOrigen[o.id] = o.precio_costo_defecto
  }

  // Proveedor "efectivo" de una venta: el de su origen; si el origen no tiene,
  // el proveedor propio de la venta (por si acaso).
  const provVentaId = (v) => provDeOrigen[v.origen_id] ?? v.proveedor_id ?? null

  // Incluir las pendientes cuyo ORIGEN tiene proveedor externo (aunque costo 0).
  // Excluir las ANULADAS: ya no son ventas reales, no se le deben al proveedor.
  const pend = (ventas || []).filter(v => !v.anulada && !v.costo_devuelto && provVentaId(v) != null)
  if (!pend.length) return { ok: false, error: 'No hay ventas con proveedor externo pendientes de pagar.' }

  // Nombre del proveedor por id (lo tomamos del join de la venta cuando coincide)
  const nombreProvPorId = {}
  for (const v of (ventas || [])) {
    if (v.proveedor_id && v.proveedores?.nombre) nombreProvPorId[v.proveedor_id] = v.proveedores.nombre
  }

  // Agrupar por proveedor efectivo
  const grupos = {}
  for (const v of pend) {
    const pid = provVentaId(v)
    const prov = nombreProvPorId[pid] || v.proveedores?.nombre || ('Proveedor #' + pid)
    if (!grupos[prov]) grupos[prov] = []
    grupos[prov].push(v)
  }

  const wb = new ExcelJS.Workbook()
  wb.creator = 'La Casita del Ahorro'
  wb.created = new Date()

  const total = pend.length
  let hechas = 0

  for (const prov of Object.keys(grupos).sort()) {
    const items = grupos[prov]
    // nombre de hoja válido (máx 31 chars, sin caracteres raros)
    const hojaNom = prov.replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 28) || 'Proveedor'
    const ws = wb.addWorksheet(hojaNom)

    ws.columns = [
      { header: 'Foto', key: 'foto', width: 16 },
      { header: 'Venta #', key: 'venta', width: 9 },
      { header: 'Código', key: 'codigo', width: 14 },
      { header: 'Producto', key: 'nombre', width: 36 },
      { header: 'Origen', key: 'origen', width: 20 },
      { header: 'Costo Origen', key: 'costoori', width: 13 },
      { header: 'Costo c/u', key: 'costo', width: 12 },
      { header: 'Precio Venta c/u', key: 'pventa', width: 15 },
      { header: 'Ganancia c/u', key: 'ganancia', width: 13 },
      { header: 'Cantidad', key: 'cant', width: 10 },
      { header: 'Total a pagar', key: 'subtotal', width: 14 },
      { header: 'Fecha venta', key: 'fecha', width: 14 },
    ]

    // Título del proveedor
    ws.mergeCells('A1:L1')
    const t = ws.getCell('A1')
    t.value = 'Pago a proveedor: ' + prov
    t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }
    t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } }
    t.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(1).height = 26

    // Cabecera de columnas (fila 2)
    const hdr = ws.getRow(2)
    const heads = ['Foto', 'Venta #', 'Código', 'Producto', 'Origen', 'Costo Origen', 'Costo c/u', 'Precio Venta c/u', 'Ganancia c/u', 'Cantidad', 'Total a pagar', 'Fecha venta']
    heads.forEach((h, i) => {
      const c = hdr.getCell(i + 1)
      c.value = h
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E75B6' } }
      c.alignment = { horizontal: 'center', vertical: 'middle' }
    })

    let fila = 3
    let totalProv = 0
    for (const v of items) {
      const costo = Number(v.precio_costo || 0)
      // El precio al que realmente se vendió (precio_venta_real); si no, el de lista.
      const pventa = Number(v.precio_venta_real ?? v.precio_venta ?? 0)
      const ganancia = pventa - costo
      const sub = costo * (v.cantidad || 0)
      totalProv += sub
      const row = ws.getRow(fila)
      row.height = 60
      row.getCell(2).value = v.id
      row.getCell(3).value = v.codigo_producto || ''
      row.getCell(4).value = v.nombre_producto || ''
      row.getCell(5).value = v.origenes?.nombre || ''
      // Costo del origen (precio_costo_defecto); vacío si no se ingresó
      const cOri = costoDeOrigen[v.origen_id]
      row.getCell(6).value = (cOri != null && cOri !== '') ? Number(cOri) : ''
      row.getCell(6).numFmt = '"S/"#,##0.00'
      row.getCell(7).value = costo
      row.getCell(7).numFmt = '"S/"#,##0.00'
      // Si el costo de la prenda difiere del costo del origen, marcar el costo en naranja
      if (cOri != null && cOri !== '' && Math.abs(Number(cOri) - costo) >= 0.005) {
        row.getCell(7).font = { color: { argb: 'FFC55A11' }, bold: true }
      }
      row.getCell(8).value = pventa
      row.getCell(8).numFmt = '"S/"#,##0.00'
      row.getCell(9).value = ganancia
      row.getCell(9).numFmt = '"S/"#,##0.00'
      // Ganancia negativa en rojo (vendido por debajo del costo)
      if (ganancia < 0) row.getCell(9).font = { color: { argb: 'FFC00000' } }
      row.getCell(10).value = v.cantidad || 0
      row.getCell(11).value = sub
      row.getCell(11).numFmt = '"S/"#,##0.00'
      row.getCell(12).value = v.created_at ? new Date(v.created_at).toLocaleDateString('es-PE') : ''
      ;[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach(ci => { row.getCell(ci).alignment = { vertical: 'middle', wrapText: true } })
      // Resaltar en amarillo las de costo 0 (probablemente mal configuradas: revisar)
      if (costo <= 0) {
        ;[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach(ci => {
          row.getCell(ci).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } }
        })
        row.getCell(7).value = 0
        row.getCell(7).numFmt = '"S/"#,##0.00'
        row.getCell(12).value = (row.getCell(12).value || '') + '  ⚠ revisar costo'
      }

      // Incrustar la foto en la columna A
      const img = await fotoBase64(v.productos?.foto_url)
      if (img) {
        const imgId = wb.addImage({ base64: img.base64, extension: img.ext })
        ws.addImage(imgId, {
          tl: { col: 0.1, row: fila - 1 + 0.1 },
          ext: { width: 80, height: 70 }
        })
      }
      hechas++
      if (onProgreso) onProgreso(hechas, total)
      fila++
    }

    // Total del proveedor
    const rt = ws.getRow(fila + 1)
    rt.getCell(10).value = 'TOTAL A PAGAR:'
    rt.getCell(10).font = { bold: true }
    rt.getCell(10).alignment = { horizontal: 'right' }
    rt.getCell(11).value = totalProv
    rt.getCell(11).numFmt = '"S/"#,##0.00'
    rt.getCell(11).font = { bold: true, size: 13, color: { argb: 'FFC00000' } }
  }

  // Descargar
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'Pago_proveedores_' + new Date().toISOString().slice(0, 10) + '.xlsx'
  a.click()
  URL.revokeObjectURL(url)
  return { ok: true, proveedores: Object.keys(grupos).length, items: pend.length }
}
