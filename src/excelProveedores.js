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
// Toma solo las que faltan pagar al proveedor (costo_devuelto = false).
// onProgreso(hechas, total): callback opcional para mostrar avance.
export async function generarExcelProveedores(ventas, onProgreso) {
  const ExcelJS = await cargarExcelJS()

  // Solo lo que falta pagar y tiene costo > 0
  const pend = (ventas || []).filter(v => !v.costo_devuelto && (v.precio_costo || 0) > 0)
  if (!pend.length) return { ok: false, error: 'No hay costos pendientes de pagar a proveedores.' }

  // Agrupar por proveedor (nombre; si no tiene, "Sin proveedor")
  const grupos = {}
  for (const v of pend) {
    const prov = v.proveedores?.nombre || 'Sin proveedor'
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
      { header: 'Costo c/u', key: 'costo', width: 12 },
      { header: 'Cantidad', key: 'cant', width: 10 },
      { header: 'Total a pagar', key: 'subtotal', width: 14 },
      { header: 'Fecha venta', key: 'fecha', width: 14 },
    ]

    // Título del proveedor
    ws.mergeCells('A1:I1')
    const t = ws.getCell('A1')
    t.value = 'Pago a proveedor: ' + prov
    t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }
    t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } }
    t.alignment = { horizontal: 'center', vertical: 'middle' }
    ws.getRow(1).height = 26

    // Cabecera de columnas (fila 2)
    const hdr = ws.getRow(2)
    const heads = ['Foto', 'Venta #', 'Código', 'Producto', 'Origen', 'Costo c/u', 'Cantidad', 'Total a pagar', 'Fecha venta']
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
      const sub = (v.precio_costo || 0) * (v.cantidad || 0)
      totalProv += sub
      const row = ws.getRow(fila)
      row.height = 60
      row.getCell(2).value = v.id
      row.getCell(3).value = v.codigo_producto || ''
      row.getCell(4).value = v.nombre_producto || ''
      row.getCell(5).value = v.origenes?.nombre || ''
      row.getCell(6).value = Number(v.precio_costo || 0)
      row.getCell(6).numFmt = '"S/"#,##0.00'
      row.getCell(7).value = v.cantidad || 0
      row.getCell(8).value = sub
      row.getCell(8).numFmt = '"S/"#,##0.00'
      row.getCell(9).value = v.created_at ? new Date(v.created_at).toLocaleDateString('es-PE') : ''
      ;[2, 3, 4, 5, 6, 7, 8, 9].forEach(ci => { row.getCell(ci).alignment = { vertical: 'middle', wrapText: true } })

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
    rt.getCell(7).value = 'TOTAL A PAGAR:'
    rt.getCell(7).font = { bold: true }
    rt.getCell(7).alignment = { horizontal: 'right' }
    rt.getCell(8).value = totalProv
    rt.getCell(8).numFmt = '"S/"#,##0.00'
    rt.getCell(8).font = { bold: true, size: 13, color: { argb: 'FFC00000' } }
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
