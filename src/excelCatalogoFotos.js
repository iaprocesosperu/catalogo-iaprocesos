// ============================================================
//  excelCatalogoFotos.js — Excel del catálogo CON FOTOS
//
//  Exporta los productos que se están viendo en el catálogo (con los
//  filtros aplicados). Primero van las imágenes:
//    · Imagen original  → la primera foto que se subió del producto
//    · Imagen principal → la foto principal actual (la editada); vacía
//                         si es la misma que la original
//    · Imagen 3, 4…     → las demás fotos del producto
//  y después todos los campos del producto.
//
//  Usa ExcelJS desde CDN (igual que excelProveedores.js).
// ============================================================
import { supabase } from './supabase'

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

export async function fotoBase64(url) {
  if (!url) return null
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const blob = await r.blob()
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
    return { base64: btoa(bin), ext: (blob.type || '').includes('png') ? 'png' : 'jpeg' }
  } catch { return null }
}


// Por producto: [original, principal (si es distinta), ...otras], en orden de subida
export async function fotosPorProducto(lista) {
  // Todas las fotos de esos productos, en el orden en que se subieron
  const fotosDe = {}
  const ids = lista.map(p => p.id)
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await supabase.from('fotos_producto').select('id,producto_id,url')
      .in('producto_id', ids.slice(i, i + 300)).order('id', { ascending: true })
    ;(data || []).forEach(f => { if (f.url) (fotosDe[f.producto_id] = fotosDe[f.producto_id] || []).push(f.url) })
  }
  // Por producto: [original, principal, ...otras]
  const cols = {}
  let maxOtras = 0
  for (const p of lista) {
    const todas = fotosDe[p.id] || []
    const original = todas[0] || p.foto_url || null
    const principal = p.foto_url && p.foto_url !== original ? p.foto_url : null
    const otras = todas.filter(u => u !== original && u !== principal)
    cols[p.id] = [original, principal, ...otras]
    maxOtras = Math.max(maxOtras, otras.length)
  }

  return { cols, maxOtras }
}

// Ganancia y costo del origen: mismos cálculos para Excel y PDF
export function camposProducto(p, costoOri) {
  const costo = p.precio_costo != null && p.precio_costo !== '' ? Number(p.precio_costo) : null
  const venta = p.precio_venta != null && p.precio_venta !== '' ? Number(p.precio_venta) : null
  const cO = costoOri[p.origen_id]
  return {
    codigo: p.codigo || '', nombre: p.nombre || '', linea: p.lineas?.nombre || '', categoria: p.categorias?.nombre || '',
    origen: p.origenes?.nombre || '', costoOrigen: cO != null && cO !== '' ? Number(cO) : null, costo, venta,
    ganancia: costo != null && venta != null ? venta - costo : null, stock: p.cantidad ?? '', color: p.color || '',
    talla: p.atributos?.talla || '', genero: p.atributos?.genero || '', observacion: p.observacion || '',
    fecha: p.created_at ? new Date(p.created_at).toLocaleDateString('es-PE') : ''
  }
}

// prods: productos a exportar. oris: orígenes (para el costo del origen).
// onProgreso(hechas, total): avance opcional.
export async function generarExcelCatalogoFotos(prods, oris, tienda, onProgreso) {
  const lista = (prods || []).filter(Boolean)
  if (!lista.length) return { ok: false, error: 'No hay productos para exportar.' }
  const ExcelJS = await cargarExcelJS()

  const { cols, maxOtras } = await fotosPorProducto(lista)
  const nImg = 2 + maxOtras

  const costoOri = {}
  for (const o of (oris || [])) costoOri[o.id] = o.precio_costo_defecto

  const wb = new ExcelJS.Workbook()
  wb.creator = tienda || 'IANegocio'
  wb.created = new Date()
  const ws = wb.addWorksheet('Catálogo')

  const imgHeads = ['Imagen original', 'Imagen principal']
  for (let i = 0; i < maxOtras; i++) imgHeads.push('Imagen ' + (i + 3))
  const campos = ['Código', 'Producto', 'Línea', 'Categoría', 'Origen', 'Costo origen', 'Costo c/u', 'Precio venta c/u', 'Ganancia c/u', 'Stock', 'Color', 'Talla', 'Género', 'Observación', 'Fecha registro']
  const anchos = [10, 36, 14, 18, 20, 12, 11, 14, 12, 8, 16, 9, 10, 30, 13]
  ws.columns = [...imgHeads.map(() => ({ width: 14 })), ...anchos.map(w => ({ width: w }))]

  const hdr = ws.getRow(1)
  ;[...imgHeads, ...campos].forEach((h, i) => {
    const c = hdr.getCell(i + 1)
    c.value = h
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E75B6' } }
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
  hdr.height = 30
  ws.views = [{ state: 'frozen', ySplit: 1 }]

  // Bajar las fotos de a varias a la vez
  const tareas = []
  lista.forEach((p, r) => cols[p.id].forEach((u, c) => { if (u) tareas.push({ r, c, u }) }))
  const imgs = new Array(tareas.length)
  let hechas = 0, sig = 0
  const trabajador = async () => {
    while (sig < tareas.length) {
      const k = sig++
      imgs[k] = await fotoBase64(tareas[k].u)
      hechas++
      if (onProgreso) onProgreso(hechas, tareas.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, trabajador))

  const din = '"S/"#,##0.00'
  lista.forEach((p, r) => {
    const row = ws.getRow(r + 2)
    row.height = 95
    const d = camposProducto(p, costoOri)
    const vals = [d.codigo, d.nombre, d.linea, d.categoria, d.origen, d.costoOrigen ?? '', d.costo ?? '', d.venta ?? '', d.ganancia ?? '',
      d.stock, d.color, d.talla, d.genero, d.observacion, d.fecha]
    vals.forEach((v, i) => {
      const c = row.getCell(nImg + i + 1)
      c.value = v
      c.alignment = { vertical: 'middle', wrapText: true }
      if (i >= 5 && i <= 8 && v !== '') c.numFmt = din
      if (i === 8 && v !== '' && v < 0) c.font = { color: { argb: 'FFC00000' } }
    })
  })
  tareas.forEach((t, k) => {
    const img = imgs[k]
    if (!img) return
    const id = wb.addImage({ base64: img.base64, extension: img.ext })
    ws.addImage(id, { tl: { col: t.c + 0.08, row: t.r + 1 + 0.05 }, ext: { width: 90, height: 120 } })
  })

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'Catalogo_fotos_' + new Date().toISOString().slice(0, 10) + '.xlsx'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return { ok: true, items: lista.length, fotos: imgs.filter(Boolean).length }
}
