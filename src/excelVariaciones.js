// ============================================================
//  excelVariaciones.js — Reporte de variaciones de costo
//
//  Compara el costo con que se registró cada prenda (venta.precio_costo)
//  contra el costo por defecto del origen (origen.precio_costo_defecto).
//  Solo lista las prendas que VARÍAN y cuyo origen tiene costo ingresado
//  (si el origen no tiene costo, no hay con qué comparar).
//
//  Usa ExcelJS cargado desde CDN (igual que excelProveedores.js), así no
//  pesa el bundle ni rompe el build de Vercel.
// ============================================================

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

// ventas: array de ventas (ya filtradas a las del usuario logueado).
// orisAll: todos los orígenes (para leer su precio_costo_defecto y nombre).
export async function generarExcelVariaciones(ventas, orisAll) {
  const ExcelJS = await cargarExcelJS()

  // Mapa origen_id -> { nombre, costo } del origen
  const oriMap = {}
  for (const o of (orisAll || [])) {
    oriMap[o.id] = { nombre: o.nombre || '', costo: o.precio_costo_defecto }
  }

  // Filtrar: el origen tiene costo ingresado (> 0) y el costo de la prenda difiere.
  const filas = []
  for (const v of (ventas || [])) {
    if (v.anulada) continue                       // anuladas: no son ventas reales
    const ori = oriMap[v.origen_id]
    if (!ori) continue
    const costoOri = Number(ori.costo)
    if (!(costoOri > 0)) continue                 // origen sin costo ingresado: no se compara
    const costoPrenda = Number(v.precio_costo ?? 0)
    const variacion = costoPrenda - costoOri
    if (Math.abs(variacion) < 0.005) continue     // no varía (tolerancia de centavos)
    filas.push({
      venta: v.id,
      codigo: v.codigo_producto || '',
      nombre: v.nombre_producto || '',
      origen: ori.nombre,
      costoOri,
      costoPrenda,
      variacion,
      pct: costoOri ? (variacion / costoOri) : null,
      fecha: v.created_at ? new Date(v.created_at).toLocaleDateString('es-PE') : ''
    })
  }

  if (!filas.length) return { ok: false, error: 'No hay prendas con variación de costo (todas coinciden con el costo de su origen).' }

  // Ordenar por mayor variación absoluta
  filas.sort((a, b) => Math.abs(b.variacion) - Math.abs(a.variacion))

  const wb = new ExcelJS.Workbook()
  wb.creator = 'La Casita del Ahorro'
  wb.created = new Date()
  const ws = wb.addWorksheet('Variaciones de costo')

  ws.columns = [
    { header: 'Venta #', key: 'venta', width: 9 },
    { header: 'Código', key: 'codigo', width: 12 },
    { header: 'Producto', key: 'nombre', width: 38 },
    { header: 'Origen', key: 'origen', width: 24 },
    { header: 'Costo Origen', key: 'costoOri', width: 13 },
    { header: 'Costo Prenda', key: 'costoPrenda', width: 13 },
    { header: 'Variación S/', key: 'variacion', width: 13 },
    { header: 'Variación %', key: 'pct', width: 12 },
    { header: 'Fecha venta', key: 'fecha', width: 13 },
  ]

  // Título
  ws.mergeCells('A1:I1')
  const t = ws.getCell('A1')
  t.value = 'Variaciones de costo (prenda vs origen)'
  t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } }
  t.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(1).height = 26

  // Cabecera (fila 2)
  const hdr = ws.getRow(2)
  const heads = ['Venta #', 'Código', 'Producto', 'Origen', 'Costo Origen', 'Costo Prenda', 'Variación S/', 'Variación %', 'Fecha venta']
  heads.forEach((h, i) => {
    const c = hdr.getCell(i + 1)
    c.value = h
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E75B6' } }
    c.alignment = { horizontal: 'center', vertical: 'middle' }
  })

  let fila = 3
  let totalVar = 0
  for (const r of filas) {
    totalVar += r.variacion
    const row = ws.getRow(fila)
    row.getCell(1).value = r.venta
    row.getCell(2).value = r.codigo
    row.getCell(3).value = r.nombre
    row.getCell(4).value = r.origen
    row.getCell(5).value = r.costoOri
    row.getCell(5).numFmt = '"S/"#,##0.00'
    row.getCell(6).value = r.costoPrenda
    row.getCell(6).numFmt = '"S/"#,##0.00'
    row.getCell(7).value = r.variacion
    row.getCell(7).numFmt = '"S/"#,##0.00;[Red]-"S/"#,##0.00'
    row.getCell(8).value = r.pct
    row.getCell(8).numFmt = '0.0%'
    row.getCell(9).value = r.fecha
    ;[1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(ci => { row.getCell(ci).alignment = { vertical: 'middle', wrapText: true } })
    // Color: la prenda costó MÁS que el origen = rojo; MENOS = verde
    const col = r.variacion > 0 ? 'FFC00000' : 'FF2E7D32'
    row.getCell(7).font = { bold: true, color: { argb: col } }
    row.getCell(8).font = { color: { argb: col } }
    fila++
  }

  // Fila de total
  const rt = ws.getRow(fila + 1)
  rt.getCell(6).value = 'VARIACIÓN TOTAL:'
  rt.getCell(6).font = { bold: true }
  rt.getCell(6).alignment = { horizontal: 'right' }
  rt.getCell(7).value = totalVar
  rt.getCell(7).numFmt = '"S/"#,##0.00;[Red]-"S/"#,##0.00'
  rt.getCell(7).font = { bold: true, size: 13, color: { argb: totalVar > 0 ? 'FFC00000' : 'FF2E7D32' } }

  // Nota
  const rn = ws.getRow(fila + 3)
  rn.getCell(1).value = 'Rojo = la prenda se registró con costo MAYOR al del origen.  Verde = costo MENOR.'
  rn.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF666666' } }
  ws.mergeCells(`A${fila + 3}:I${fila + 3}`)

  // Descargar
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'Variaciones_costo_' + new Date().toISOString().slice(0, 10) + '.xlsx'
  a.click()
  URL.revokeObjectURL(url)
  return { ok: true, items: filas.length }
}
