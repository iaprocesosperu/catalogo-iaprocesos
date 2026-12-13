// ============================================================
//  subirPagos.js — Leer un Excel de pagos a proveedores
//
//  El Excel tiene en la PRIMERA COLUMNA el # de venta (el id de la
//  venta, lo que sale como "Venta #" en el Excel de pago a proveedores).
//  Esta función solo LEE el archivo y devuelve la lista de # de venta
//  encontrados. El marcado (costo_devuelto = true) lo hace la pantalla.
//
//  Usa ExcelJS cargado desde CDN (igual que los otros Excel).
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

// file: el archivo .xlsx que eligió el usuario (input type=file).
// Devuelve { ids: [numeros], encabezadoIgnorado: bool } o lanza error.
export async function leerExcelPagos(file) {
  const ExcelJS = await cargarExcelJS()
  const buf = await file.arrayBuffer()
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf)

  const ids = new Set()
  // Recorre TODAS las hojas (el Excel de proveedores tiene una hoja por proveedor)
  wb.eachSheet((ws) => {
    ws.eachRow((row) => {
      // Primera celda de la fila (columna A)
      const c = row.getCell(1)
      let v = c && c.value
      // ExcelJS puede devolver objetos (fórmulas, richText); sacar el texto/número
      if (v && typeof v === 'object') {
        if ('result' in v) v = v.result
        else if ('text' in v) v = v.text
        else if (Array.isArray(v.richText)) v = v.richText.map(r => r.text).join('')
      }
      const n = parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10)
      if (Number.isInteger(n) && n > 0) ids.add(n)
    })
  })

  return { ids: Array.from(ids) }
}
