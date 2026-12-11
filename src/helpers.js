import { subirFoto } from './supabase'

// ── PDF → imágenes de páginas (carga pdf.js dinámicamente desde CDN) ──
let _pdfjsPromise = null
function cargarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib)
  if (_pdfjsPromise) return _pdfjsPromise
  _pdfjsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'
    s.onload = () => {
      try {
        const lib = window.pdfjsLib
        lib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
        resolve(lib)
      } catch (e) { reject(e) }
    }
    s.onerror = () => reject(new Error('No se pudo cargar pdf.js'))
    document.head.appendChild(s)
  })
  return _pdfjsPromise
}

// Convierte un PDF (File/Blob) en un array de blobs JPEG, uno por página.
// onProgress({hecha, total}) para mostrar avance. escala controla la resolución.
export async function pdfAImagenes(fileOrBlob, onProgress, escala = 1.6) {
  const pdfjsLib = await cargarPdfJs()
  const buf = await fileOrBlob.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise
  const total = pdf.numPages
  const paginas = []
  for (let n = 1; n <= total; n++) {
    const page = await pdf.getPage(n)
    const viewport = page.getViewport({ scale: escala })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const ctx = canvas.getContext('2d')
    await page.render({ canvasContext: ctx, viewport }).promise
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.82))
    paginas.push(blob)
    if (onProgress) onProgress({ hecha: n, total })
  }
  return paginas
}

export function blobToBase64(b) {
  return new Promise(r => {
    const rd = new FileReader()
    rd.onload = () => r(rd.result.split(',')[1])
    rd.readAsDataURL(b)
  })
}

export function downloadPhoto(url, nombre) {
  fetch(url).then(r => r.blob()).then(b => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = (nombre || 'foto') + '.jpg'
    a.click()
    URL.revokeObjectURL(a.href)
  }).catch(() => { window.open(url, '_blank') })
}

// URL del backend Railway — se configura en .env como VITE_RAILWAY_URL
const RAILWAY_URL = import.meta.env.VITE_RAILWAY_URL || ''

export async function mejorarFotoConIA(fileOrBlob, empresaId) {
  if (!RAILWAY_URL) throw new Error('Backend no configurado. Agrega VITE_RAILWAY_URL en .env')

  const fd = new FormData()
  const file = fileOrBlob instanceof File
    ? fileOrBlob
    : new File([fileOrBlob], 'foto.jpg', { type: 'image/jpeg' })
  fd.append('imagen', file)

  const resp = await fetch(RAILWAY_URL + '/mejorar-foto', {
    method: 'POST',
    headers: { 'empresa-id': String(empresaId || 'default') },
    body: fd
  })

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err?.detail || 'Error del servidor (' + resp.status + ')')
  }

  const data = await resp.json()
  if (!data.imagen_b64) throw new Error('Sin imagen en respuesta')

  if (data.restantes_hoy !== undefined) {
    console.log('Mejoras restantes hoy:', data.restantes_hoy)
  }

  const bin = atob(data.imagen_b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: 'image/png' })
}

// ── VALIDAR REGISTRO: compara la foto del producto con nombre/precio/stock ──
// Llama al backend Railway (endpoint /validar-producto). Devuelve:
//   { estado: 'ok' | 'observado', observaciones: [ '...', '...' ] }
// emp = la empresa (para saber el proveedor de IA elegido y la clave de Gemini)
// Orden predeterminado de las IAs (1º Groq, 2º Gemini, 3º OpenAI).
// La empresa puede cambiarlo en la pantalla de IA; se guarda en emp.orden_ia como ["groq","gemini","openai"].
export const ORDEN_IA_DEFAULT = ['groq', 'gemini', 'openai']

export function ordenIA(emp) {
  // Si hay ia_config (lo nuevo), el orden sale de ahí (solo los que analizan)
  let cfg = emp?.ia_config
  if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg) } catch { cfg = null } }
  if (Array.isArray(cfg) && cfg.length) {
    const val = []
    for (const c of cfg) { const x = String(c.proveedor).toLowerCase(); if (['groq', 'gemini', 'cloudflare', 'openai'].includes(x) && c.analiza !== false && !val.includes(x)) val.push(x) }
    if (val.length) return val
  }
  // Fallback a orden_ia (lo viejo)
  let o = emp?.orden_ia
  if (typeof o === 'string') { try { o = JSON.parse(o) } catch { o = null } }
  if (!Array.isArray(o) || !o.length) return [...ORDEN_IA_DEFAULT]
  const val = []
  for (const p of o) { const x = String(p).toLowerCase(); if (['groq', 'gemini', 'cloudflare', 'openai'].includes(x) && !val.includes(x)) val.push(x) }
  for (const p of ORDEN_IA_DEFAULT) if (!val.includes(p)) val.push(p)
  return val
}

// Arma el bloque común que se manda al backend: orden, modelos por proveedor y claves.
export function configIA(emp) {
  let cfg = emp?.ia_config
  if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg) } catch { cfg = null } }
  const modelos = {}
  if (Array.isArray(cfg)) for (const c of cfg) { if (c?.proveedor && c?.modelo) modelos[String(c.proveedor).toLowerCase()] = String(c.modelo) }
  return {
    orden: ordenIA(emp),
    modelos,                                  // { groq:"...", gemini:"...", cloudflare:"...", openai:"..." }
    gemini_key: emp?.api_gemini_key || '',
    groq_key: emp?.api_groq_key || '',
    cf_account_id: emp?.cf_account_id || '',
    cf_api_token: emp?.cf_api_token || '',
  }
}

export async function validarProductoIA({ fotoUrl, nombre, precio_venta, cantidad }, empresaId, emp) {
  if (!RAILWAY_URL) throw new Error('Backend no configurado. Agrega VITE_RAILWAY_URL en .env')
  const resp = await fetch(RAILWAY_URL + '/validar-producto', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'empresa-id': String(empresaId || 'default') },
    body: JSON.stringify({
      foto_url: fotoUrl,
      nombre: nombre || '',
      precio_venta: Number(precio_venta) || 0,
      cantidad: Number(cantidad) || 0,
      ...configIA(emp)                            // orden + modelos + claves (incl. Cloudflare)
    })
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err?.detail || 'Error del servidor (' + resp.status + ')')
  }
  const data = await resp.json()
  // Normaliza respuesta
  const observaciones = Array.isArray(data.observaciones) ? data.observaciones.filter(Boolean) : []
  return {
    estado: observaciones.length ? 'observado' : 'ok',
    observaciones,
    variantes: Array.isArray(data.variantes) ? data.variantes : [], // para "partir en dos"
    proveedor: data.proveedor || null,   // cuál IA resolvió (para el reporte/historial)
    intentos: data.intentos || []        // qué se intentó y qué falló
  }
}

// ── Ubicar variantes en la foto (para recortar al partir) ──
export async function ubicarVariantesIA(fotoUrl, nombres, empresaId, emp) {
  if (!RAILWAY_URL) throw new Error('Backend no configurado')
  const resp = await fetch(RAILWAY_URL + '/ubicar-variantes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'empresa-id': String(empresaId || 'default') },
    body: JSON.stringify({
      foto_url: fotoUrl, nombres: nombres || [], ...configIA(emp)
    })
  })
  if (!resp.ok) { const e = await resp.json().catch(() => ({})); throw new Error(e?.detail || 'Error ' + resp.status) }
  const data = await resp.json()
  return { productos: Array.isArray(data.productos) ? data.productos : [], proveedor: data.proveedor || null }
}

// Recorta una zona (x,y,w,h en %) de una imagen (url) → devuelve un Blob JPEG
export function recortarImagen(url, caja) {
  return new Promise((resolve, reject) => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const W = img.naturalWidth, H = img.naturalHeight
        const sx = W * caja.x / 100, sy = H * caja.y / 100
        const sw = Math.max(1, W * caja.w / 100), sh = Math.max(1, H * caja.h / 100)
        const c = document.createElement('canvas'); c.width = Math.round(sw); c.height = Math.round(sh)
        c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
        c.toBlob(b => b ? resolve(b) : reject(new Error('toBlob null')), 'image/jpeg', 0.92)
      } catch (e) { reject(e) }
    }
    img.onerror = () => reject(new Error('no se pudo cargar la imagen'))
    // Parámetro único: fuerza descargar la imagen CON permiso CORS y no agarrar una versión
    // cacheada "sucia" (que haría salir el recorte negro / tainted canvas).
    img.src = url + (url.includes('?') ? '&' : '?') + 'cors=' + Date.now()
  })
}

// ── Collage bonito con código (canvas), sin IA, gratis ──
// Carga una imagen con permiso CORS (evita canvas "sucio"/negro)
function _cargarImgCors(url) {
  return new Promise((resolve, reject) => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('no se pudo cargar'))
    img.src = url + (url.includes('?') ? '&' : '?') + 'cors=' + Date.now()
  })
}
// Dibuja la imagen DENTRO de la celda, llenándola y recortando lo que sobra (cover), con esquinas redondeadas
function _drawCover(ctx, img, x, y, w, h, r = 18) {
  const ir = img.naturalWidth / img.naturalHeight, cr = w / h
  let sw, sh, sx, sy
  if (ir > cr) { sh = img.naturalHeight; sw = sh * cr; sx = (img.naturalWidth - sw) / 2; sy = 0 }
  else { sw = img.naturalWidth; sh = sw / cr; sx = 0; sy = (img.naturalHeight - sh) / 2 }
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
  ctx.clip()
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
  ctx.restore()
}
// Layouts por cantidad: devuelve celdas {x,y,w,h} en 0..1 (dentro del área útil)
function _layout(n) {
  const L = {
    1: [[0, 0, 1, 1]],
    2: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]],
    3: [[0, 0, 0.62, 1], [0.62, 0, 0.38, 0.5], [0.62, 0.5, 0.38, 0.5]],
    4: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
    5: [[0, 0, 0.6, 0.6], [0.6, 0, 0.4, 0.6], [0, 0.6, 0.333, 0.4], [0.333, 0.6, 0.334, 0.4], [0.667, 0.6, 0.333, 0.4]],
    6: [[0, 0, 0.333, 0.5], [0.333, 0, 0.334, 0.5], [0.667, 0, 0.333, 0.5], [0, 0.5, 0.333, 0.5], [0.333, 0.5, 0.334, 0.5], [0.667, 0.5, 0.333, 0.5]]
  }
  return L[Math.min(Math.max(n, 1), 6)] || L[6]
}
// Genera el collage/aviso. urls: array de imágenes. Devuelve un Blob JPEG 1080x1080.
// opts: { titulo, subtitulo, pie } → si hay título/pie, dibuja banda superior y pie bonitos (modo aviso)
export async function generarCollage(urls, opts = {}) {
  const S = 1080                                   // lienzo cuadrado para FB/IG
  const margen = opts.margen ?? 26                 // margen exterior
  const gap = opts.gap ?? 14                       // separación entre fotos
  const fondo = opts.fondo || '#f6efe6'            // crema suave (estilo marca)
  const col1 = opts.color1 || '#7b2cbf'            // morado marca
  const col2 = opts.color2 || '#c9186e'            // rosa marca
  const titulo = (opts.titulo || '').trim()
  const subtitulo = (opts.subtitulo || '').trim()
  const pie = (opts.pie || '').trim()
  const subpie = (opts.subpie || '').trim()
  const usables = urls.slice(0, 6)
  const imgs = []
  for (const u of usables) { try { imgs.push(await _cargarImgCors(u)) } catch (e) { /* salta la que falle */ } }
  if (!imgs.length) throw new Error('no hay imágenes válidas')
  const celdas = _layout(imgs.length)

  const c = document.createElement('canvas'); c.width = S; c.height = S
  const ctx = c.getContext('2d')
  // fondo con un degradado muy suave para que no sea plano
  const g = ctx.createLinearGradient(0, 0, S, S)
  g.addColorStop(0, fondo); g.addColorStop(1, '#efe4d6')
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S)

  // Banda superior (si hay título) y zona de pie (si hay pie)
  const topH = titulo ? 150 : margen
  const botH = pie ? 118 : margen
  if (titulo) {
    const gb = ctx.createLinearGradient(0, 0, S, 0)
    gb.addColorStop(0, col1); gb.addColorStop(1, col2)
    ctx.fillStyle = gb; ctx.fillRect(0, 0, S, topH)
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'
    ctx.font = 'bold 54px Poppins, Arial, sans-serif'
    ctx.fillText(titulo, S / 2, subtitulo ? 70 : 92)
    if (subtitulo) { ctx.font = '500 30px Poppins, Arial, sans-serif'; ctx.fillText(subtitulo, S / 2, 116) }
  }

  // Área de las fotos (entre banda y pie)
  const topArea = topH + (titulo ? 30 : 0)
  const botArea = S - botH - (pie ? 10 : 0)
  const areaX = margen, areaW = S - margen * 2
  const areaY = topArea, areaH = botArea - topArea
  imgs.forEach((img, i) => {
    const [cx, cy, cw, ch] = celdas[i]
    const x = areaX + cx * areaW + gap / 2
    const y = areaY + cy * areaH + gap / 2
    const w = cw * areaW - gap
    const h = ch * areaH - gap
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.14)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5
    ctx.fillStyle = '#fff'
    const r = 18
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill()
    ctx.restore()
    _drawCover(ctx, img, x, y, w, h, 18)
  })

  // Pie (WhatsApp / contacto)
  if (pie) {
    ctx.textAlign = 'center'
    ctx.fillStyle = col1; ctx.font = 'bold 40px Poppins, Arial, sans-serif'
    ctx.fillText(pie, S / 2, S - (subpie ? 56 : 44))
    if (subpie) { ctx.fillStyle = '#8a6d52'; ctx.font = '500 26px Poppins, Arial, sans-serif'; ctx.fillText(subpie, S / 2, S - 22) }
  }

  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob null')), 'image/jpeg', 0.92))
}

// ── Componer: marco/plantilla + fotos pegadas en el recuadro marcado ──
// marcoUrl: la plantilla (imagen). fotos: array de URLs. caja: {x,y,w,h} en 0..1 (recuadro del centro).
// Devuelve Blob JPEG del tamaño del marco.
export async function componerConPlantilla(marcoUrl, fotos, caja, opts = {}) {
  const marco = await _cargarImgCors(marcoUrl)
  const usables = (fotos || []).slice(0, 4)
  const imgs = []
  for (const u of usables) { try { imgs.push(await _cargarImgCors(u)) } catch (e) { /* salta */ } }
  if (!imgs.length) throw new Error('no hay fotos válidas')

  const W = marco.naturalWidth, H = marco.naturalHeight
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  // 1) fondo = la plantilla completa (bordes decorados + centro)
  ctx.drawImage(marco, 0, 0, W, H)

  // 2) zona donde van las fotos (en píxeles)
  const zx = caja.x * W, zy = caja.y * H, zw = caja.w * W, zh = caja.h * H
  const gap = Math.round(zw * 0.02)
  const rot = opts.rotar !== false  // ligera rotación tipo "foto pegada"

  // celdas según cantidad (dentro de la zona)
  const n = imgs.length
  const cells = (() => {
    if (n === 1) return [[0, 0, 1, 1]]
    if (n === 2) return [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]]
    if (n === 3) return [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]
    return [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]
  })()

  function cover(img, x, y, w, h, r) {
    const iw = img.naturalWidth, ih = img.naturalHeight, ir = iw / ih, cr = w / h
    let sw, sh, sx, sy
    if (ir > cr) { sh = ih; sw = sh * cr; sx = (iw - sw) / 2; sy = 0 }
    else { sw = iw; sh = sw / cr; sx = 0; sy = (ih - sh) / 2 }
    ctx.save(); ctx.beginPath()
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
    ctx.clip(); ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h); ctx.restore()
  }

  imgs.forEach((img, i) => {
    const [cx, cy, cw, ch] = cells[i]
    const x = zx + cx * zw + gap / 2
    const y = zy + cy * zh + gap / 2
    const w = cw * zw - gap
    const h = ch * zh - gap
    const ang = rot ? (i % 2 === 0 ? -0.025 : 0.025) : 0
    ctx.save()
    ctx.translate(x + w / 2, y + h / 2); ctx.rotate(ang)
    // marco blanco con sombra (foto pegada)
    ctx.shadowColor = 'rgba(100,20,60,0.3)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6
    ctx.fillStyle = '#fff'
    const pad = Math.round(w * 0.018), bw = w + pad * 2, bh = h + pad * 2
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh)
    ctx.shadowColor = 'transparent'
    cover(img, -w / 2, -h / 2, w, h, 6)
    ctx.restore()
  })

  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob null')), 'image/jpeg', 0.92))
}

// ── Varita mágica: la IA lee la foto y sugiere nombre/marca/género/categoría/variantes ──
export async function sugerirNombreIA(fotoUrl, empresaId, emp) {
  if (!RAILWAY_URL) throw new Error('Backend no configurado. Agrega VITE_RAILWAY_URL en .env')
  const resp = await fetch(RAILWAY_URL + '/sugerir-nombre', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'empresa-id': String(empresaId || 'default') },
    body: JSON.stringify({
      foto_url: fotoUrl,
      ...configIA(emp)
    })
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err?.detail || 'Error del servidor (' + resp.status + ')')
  }
  const data = await resp.json()
  return {
    nombre: data.nombre || '',
    marca: data.marca || '',
    genero: data.genero || '',
    categoria: data.categoria || '',
    variantes: Array.isArray(data.variantes) ? data.variantes : [],
    proveedor: data.proveedor || null
  }
}

export function exportCSV(data, filename, columns) {
  const h = columns.map(c => c.l).join(',')
  const rows = data.map(r => columns.map(c => {
    let v = typeof c.k === 'function' ? c.k(r) : r[c.k]
    if (v == null) v = ''
    return '"' + String(v).replace(/"/g, '""') + '"'
  }).join(','))
  const csv = '\uFEFF' + h + '\n' + rows.join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename + '.csv'; a.click()
}

export function startVoice(cb) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!SR) { cb(null); return }
  const r = new SR(); r.lang = 'es-PE'
  r.onresult = e => cb(e.results[0][0].transcript)
  r.onerror = () => cb(null)
  r.start()
}

export function detectColor(imgSrc) {
  return new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onload = () => {
      const c = document.createElement('canvas'), ctx = c.getContext('2d')
      c.width = 50; c.height = 50
      ctx.drawImage(img, 0, 0, 50, 50); const d = ctx.getImageData(0, 0, 50, 50).data
      let r = 0, g = 0, b = 0, n = 0
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++ }
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n)
      const colors = [['Negro', 0, 0, 0], ['Blanco', 255, 255, 255], ['Rojo', 200, 30, 30],
        ['Azul', 30, 30, 200], ['Verde', 30, 150, 30], ['Amarillo', 230, 220, 50],
        ['Rosado', 230, 130, 170], ['Morado', 130, 30, 180], ['Naranja', 230, 140, 30],
        ['Gris', 140, 140, 140], ['Marrón', 130, 80, 30], ['Beige', 210, 190, 150],
        ['Celeste', 100, 180, 230], ['Turquesa', 0, 200, 180], ['Coral', 230, 100, 80],
        ['Crema', 240, 230, 200], ['Dorado', 200, 170, 50], ['Plateado', 190, 190, 200]]
      let best = '', minD = Infinity
      colors.forEach(([name, cr, cg, cb]) => {
        const dist = Math.sqrt((r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2)
        if (dist < minD) { minD = dist; best = name }
      })
      res(best)
    }
    img.onerror = () => res(''); img.src = imgSrc
  })
}

export function generarCatalogoPDF(productos, empresa, linea) {
  const prods = productos.filter(p => p.cantidad > 0)
  if (!prods.length) { alert('No hay productos con stock para generar el catálogo'); return }

  const nom = empresa?.nombre || ''
  const slo = empresa?.slogan || 'Aquí todo es barato'
  const dir = empresa?.direccion || ''
  const wa = empresa?.whatsapp || ''

  const logo = (w, h) => `<svg width="${w}" height="${h}" viewBox="0 0 64 60" xmlns="http://www.w3.org/2000/svg"><path d="M32,3 L59,25 L54,25 L54,54 L10,54 L10,25 L5,25 Z" fill="none" stroke="#C5A55A" stroke-width="3" stroke-linejoin="round"/><rect x="22" y="23" width="20" height="14" rx="3" fill="#C5A55A" opacity="0.85"/><path d="M25,23 Q32,15 39,23" fill="none" stroke="#C5A55A" stroke-width="2.5"/><rect x="25" y="38" width="14" height="16" rx="2" fill="#C5A55A" opacity="0.65"/></svg>`

  const cover = `<div class="page cover">
    <div class="cover-body">
      <div class="cover-logo">${logo(60, 58)}</div>
      <h1 class="cover-title">${nom}</h1>
      <p class="cover-slogan">${slo}</p>
      <div class="cover-badge"><span>&#128722;</span> CAT&Aacute;LOGO DE PRODUCTOS</div>
      <div class="cover-features">
        <div class="feat"><div class="feat-ico">&#127991;</div><p>PRECIOS<br>BAJOS</p></div>
        <div class="feat"><div class="feat-ico">&#10003;</div><p>CALIDAD<br>GARANTIZADA</p></div>
        <div class="feat"><div class="feat-ico">&#128722;</div><p>VARIEDAD<br>PARA TODOS</p></div>
        <div class="feat"><div class="feat-ico">&#9786;</div><p>ATENCI&Oacute;N<br>AMIGABLE</p></div>
      </div>
    </div>
    <svg class="wave-svg" viewBox="0 0 210 28" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M0,28 C35,4 70,24 105,14 C140,4 175,22 210,8 L210,28 Z" fill="#1A1A1A"/>
    </svg>
    <div class="cover-dark">
      <div class="year-circle"><span class="y-num">2026</span><span class="y-txt">EDICI&Oacute;N</span></div>
    </div>
    <div class="cover-foot">
      <div class="cf-col"><span class="cf-lbl">DIRECCI&Oacute;N:</span><span>${dir}</span></div>
      <div class="cf-sep"></div>
      <div class="cf-col cf-right"><span class="cf-lbl">WHATSAPP:</span><span class="cf-wa">${wa}</span></div>
    </div>
  </div>`

  const pages = prods.map((p, i) => {
    const num = String(i + 1).padStart(3, '0')
    const genero = p.atributos?.genero || ''
    const talla = p.atributos?.talla || ''
    const color = p.color || ''
    const subcat = p.categorias?.nombre || ''

    let attrsHTML = ''
    if (genero) attrsHTML += `<div class="arow"><div class="aico">&#128100;</div><div class="atxt"><span class="albl">G&Eacute;NERO:</span><span class="aval">${genero.toUpperCase()}</span></div></div>`
    if (talla) attrsHTML += `<div class="arow"><div class="aico">&#128085;</div><div class="atxt"><span class="albl">TALLA:</span><span class="aval">${talla}</span></div></div>`
    if (color) attrsHTML += `<div class="arow"><div class="aico">&#127912;</div><div class="atxt"><span class="albl">COLOR:</span><span class="aval">${color.toUpperCase()}</span></div></div>`
    if (p.atributos) {
      Object.entries(p.atributos).filter(([k, v]) => k !== 'genero' && k !== 'talla' && v).forEach(([k, v]) => {
        attrsHTML += `<div class="arow"><div class="aico">&#9642;</div><div class="atxt"><span class="albl">${k.toUpperCase()}:</span><span class="aval">${String(v).toUpperCase()}</span></div></div>`
      })
    }

    return `<div class="page product">
      <div class="ph">
        <div class="ph-line"></div>
        <div class="ph-center">${logo(28, 27)}<h2>${nom}</h2><p>${slo}</p></div>
        <div class="ph-line"></div>
      </div>
      <div class="photo-area">
        <div class="num-badge">${num}</div>
        ${p.foto_url ? `<img src="${p.foto_url}" alt="">` : '<div class="no-foto"><p>' + (p.nombre || '').toUpperCase() + '</p><p>Sin foto</p></div>'}
      </div>
      <div class="pinfo">
        <h3 class="pname">${(p.nombre || '').toUpperCase()}</h3>
        ${subcat ? `<p class="pcat">${subcat.toUpperCase()}</p>` : ''}
      </div>
      <div class="attrs-wrap">${attrsHTML}</div>
      <div class="price-wrap">
        <div class="pgold">S/${p.precio_venta}</div>
        <div class="pblk">PRECIO</div>
      </div>
      <div class="pfoot">
        <div class="pf-col"><p class="pf-lbl">DIRECCI&Oacute;N:</p><p>${dir}</p></div>
        <div class="pf-sep"></div>
        <div class="pf-col pf-right"><p class="pf-lbl">WHATSAPP:</p><p class="pf-wa">${wa}</p></div>
      </div>
      <div class="brand-bar">&#8212; ${nom} &#8212; &nbsp; ${slo}</div>
    </div>`
  }).join('')

  const css = `*{margin:0;padding:0;box-sizing:border-box}body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#e0e0e0}@page{size:A4 portrait;margin:0}@media print{body{background:#fff}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}.page{margin:0!important;box-shadow:none!important;page-break-after:always;page-break-inside:avoid}}.page{width:210mm;min-height:297mm;background:#fff;display:flex;flex-direction:column;margin:14px auto;box-shadow:0 4px 28px rgba(0,0,0,0.18);overflow:hidden;position:relative}.cover-body{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 30px 12px;gap:14px}.cover-logo{margin-bottom:2px}.cover-title{font-size:50px;font-weight:900;color:#C5A55A;text-align:center;text-transform:uppercase;line-height:1.05;letter-spacing:-1px}.cover-slogan{font-family:Georgia,serif;font-style:italic;font-size:19px;color:#666;margin-top:-4px}.cover-badge{background:#C5A55A;color:#fff;font-size:16px;font-weight:800;padding:11px 28px;border-radius:8px;display:flex;align-items:center;gap:10px;letter-spacing:0.5px}.cover-features{display:flex;gap:18px;margin-top:6px}.feat{display:flex;flex-direction:column;align-items:center;gap:6px;width:70px}.feat-ico{width:50px;height:50px;border-radius:50%;border:2.5px solid #C5A55A;display:flex;align-items:center;justify-content:center;font-size:20px}.feat p{font-size:8px;font-weight:700;color:#444;text-align:center;line-height:1.35}.wave-svg{display:block;width:100%;height:28px;background:#fff;flex-shrink:0}.cover-dark{background:#1A1A1A;padding:12px 30px 14px;display:flex;align-items:center;justify-content:flex-end;flex-shrink:0}.year-circle{width:78px;height:78px;background:#C5A55A;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;border:3px solid #fff}.y-num{font-size:22px;font-weight:900;color:#fff;line-height:1}.y-txt{font-size:8px;font-weight:700;color:#fff;letter-spacing:1.5px}.cover-foot{background:#1A1A1A;border-top:2.5px solid #C5A55A;display:flex;align-items:center;padding:12px 24px;color:#fff;font-size:10px;flex-shrink:0}.cf-col{flex:1;display:flex;flex-direction:column;gap:2px}.cf-right{align-items:flex-end}.cf-sep{width:1px;background:rgba(255,255,255,0.25);height:30px;margin:0 20px;flex-shrink:0}.cf-lbl{color:#C5A55A;font-weight:700;font-size:9px}.cf-wa{font-size:16px;font-weight:800}.ph{display:flex;align-items:center;padding:10px 20px;gap:12px;border-bottom:1px solid #E8E3D8;flex-shrink:0}.ph-line{flex:1;height:1px;background:#C5A55A;opacity:0.55}.ph-center{display:flex;flex-direction:column;align-items:center;gap:1px}.ph-center h2{font-size:10px;font-weight:800;color:#C5A55A;text-transform:uppercase;letter-spacing:0.5px}.ph-center p{font-size:7px;color:#999;font-family:Georgia,serif;font-style:italic}.photo-area{flex:1;background:#F9F5EB;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;min-height:110mm}.photo-area img{max-width:86%;max-height:86%;object-fit:contain}.no-foto{display:flex;flex-direction:column;align-items:center;gap:10px;color:#C5A55A;opacity:0.35}.no-foto p:first-child{font-size:18px;font-weight:800;text-align:center;padding:0 20px}.no-foto p:last-child{font-size:12px}.num-badge{position:absolute;top:0;left:0;background:#C5A55A;color:#fff;font-size:18px;font-weight:800;padding:7px 15px;letter-spacing:2px;z-index:2}.pinfo{padding:12px 22px 4px;background:#fff;flex-shrink:0}.pname{font-size:24px;font-weight:900;color:#1F2937;text-transform:uppercase;line-height:1.1}.pcat{font-size:15px;font-weight:700;color:#C5A55A;margin-top:2px;text-transform:uppercase}.attrs-wrap{padding:2px 22px 4px;background:#fff;flex-shrink:0}.arow{display:flex;align-items:center;padding:5px 0;border-bottom:1px solid #F0EBE0;gap:10px}.aico{width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0}.atxt{flex:1}.albl{display:block;font-size:8px;color:#6B7280;font-weight:600}.aval{display:block;font-size:12px;font-weight:700;color:#1F2937}.price-wrap{margin:8px 22px 6px;border-radius:10px;overflow:hidden;text-align:center;flex-shrink:0}.pgold{background:#C5A55A;color:#fff;font-size:40px;font-weight:900;padding:10px}.pblk{background:#1A1A1A;color:#fff;font-size:11px;font-weight:700;padding:5px;letter-spacing:2px}.pfoot{background:#1A1A1A;display:flex;padding:9px 20px;flex-shrink:0}.pf-col{flex:1;color:#fff;font-size:8.5px;line-height:1.6}.pf-right{text-align:right}.pf-lbl{color:#C5A55A;font-weight:700;font-size:7.5px}.pf-wa{font-size:14px;font-weight:800}.pf-sep{width:1px;background:rgba(255,255,255,0.2);margin:0 14px;flex-shrink:0}.brand-bar{background:#0D0D0D;color:#C5A55A;font-size:7.5px;text-align:center;padding:4px;font-style:italic;flex-shrink:0}`

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Catálogo ${nom}</title><style>${css}</style></head><body>${cover}${pages}</body></html>`
  const w = window.open('', '_blank')
  if (!w) { alert('Permite ventanas emergentes para generar el PDF'); return }
  w.document.write(html); w.document.close()
  setTimeout(() => w.print(), 900)
}

// Catálogo PDF en GRILLA — N productos por página (2, 4, 6, 9)
export function generarCatalogoPDFGrid(productos, empresa, porPagina = 4) {
  const prods = productos.filter(p => p.cantidad > 0)
  if (!prods.length) { alert('No hay productos con stock para generar el catálogo'); return }

  const nom = empresa?.nombre || ''
  const slo = empresa?.slogan || 'Aquí todo es barato'
  const dir = empresa?.direccion || ''
  const wa = empresa?.whatsapp || ''

  // columnas según densidad
  const cols = porPagina <= 2 ? 1 : (porPagina <= 6 ? 2 : 3)

  const cover = `<div class="page cover">
    <div class="cover-body">
      <h1 class="cover-title">${nom}</h1>
      <p class="cover-slogan">${slo}</p>
      <div class="cover-badge">&#128722; CAT&Aacute;LOGO DE PRODUCTOS</div>
    </div>
    <div class="cover-foot">
      <div class="cf-col"><span class="cf-lbl">DIRECCI&Oacute;N:</span><span>${dir}</span></div>
      <div class="cf-col cf-right"><span class="cf-lbl">WHATSAPP:</span><span class="cf-wa">${wa}</span></div>
    </div>
  </div>`

  // partir en páginas de "porPagina"
  const chunks = []
  for (let i = 0; i < prods.length; i += porPagina) chunks.push(prods.slice(i, i + porPagina))

  const pages = chunks.map((chunk, pi) => {
    const cards = chunk.map((p, idx) => {
      const num = String(pi * porPagina + idx + 1).padStart(3, '0')
      const genero = p.atributos?.genero || ''
      const talla = p.atributos?.talla || ''
      const color = p.color || ''
      const subcat = p.categorias?.nombre || ''
      const tags = [genero && genero.toUpperCase(), talla && ('T: ' + talla), color && color.toUpperCase()].filter(Boolean).join(' &#8226; ')
      return `<div class="gcard">
        <div class="gnum">${num}</div>
        <div class="gphoto">${p.foto_url ? `<img src="${p.foto_url}" alt="">` : '<div class="gnofoto">Sin foto</div>'}</div>
        <div class="ginfo">
          <p class="gname">${(p.nombre || '').toUpperCase()}</p>
          ${subcat ? `<p class="gcat">${subcat.toUpperCase()}</p>` : ''}
          ${tags ? `<p class="gtags">${tags}</p>` : ''}
          <p class="gprice">S/${p.precio_venta}</p>
        </div>
      </div>`
    }).join('')
    return `<div class="page grid-page">
      <div class="gh"><div class="gh-line"></div><div class="gh-c"><h2>${nom}</h2><p>${slo}</p></div><div class="gh-line"></div></div>
      <div class="grid" style="grid-template-columns:repeat(${cols},1fr)">${cards}</div>
      <div class="gfoot"><span class="gf-lbl">DIRECCI&Oacute;N:</span> ${dir} &nbsp;&#8226;&nbsp; <span class="gf-lbl">WHATSAPP:</span> <b>${wa}</b></div>
    </div>`
  }).join('')

  const css = `*{margin:0;padding:0;box-sizing:border-box}body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#e0e0e0}@page{size:A4 portrait;margin:0}@media print{body{background:#fff}*{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}.page{margin:0!important;box-shadow:none!important;page-break-after:always;page-break-inside:avoid}}
  .page{width:210mm;min-height:297mm;background:#fff;display:flex;flex-direction:column;margin:14px auto;box-shadow:0 4px 28px rgba(0,0,0,0.18);overflow:hidden;position:relative}
  .cover{align-items:center;justify-content:center}.cover-body{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:40px}.cover-title{font-size:54px;font-weight:900;color:#C5A55A;text-align:center;text-transform:uppercase;line-height:1.05}.cover-slogan{font-family:Georgia,serif;font-style:italic;font-size:20px;color:#666}.cover-badge{background:#C5A55A;color:#fff;font-size:16px;font-weight:800;padding:11px 28px;border-radius:8px;letter-spacing:0.5px}.cover-foot{background:#1A1A1A;border-top:2.5px solid #C5A55A;display:flex;padding:14px 24px;color:#fff;font-size:10px}.cf-col{flex:1;display:flex;flex-direction:column;gap:2px}.cf-right{align-items:flex-end}.cf-lbl{color:#C5A55A;font-weight:700;font-size:9px}.cf-wa{font-size:16px;font-weight:800}
  .grid-page{padding:0}.gh{display:flex;align-items:center;padding:12px 20px;gap:12px;border-bottom:2px solid #C5A55A;flex-shrink:0}.gh-line{flex:1;height:1px;background:#C5A55A;opacity:0.5}.gh-c{text-align:center}.gh-c h2{font-size:14px;font-weight:800;color:#C5A55A;text-transform:uppercase}.gh-c p{font-size:8px;color:#999;font-style:italic;font-family:Georgia,serif}
  .grid{flex:1;display:grid;gap:6mm;padding:8mm}
  .gcard{border:1px solid #E8E3D8;border-radius:8px;overflow:hidden;display:flex;flex-direction:column;background:#fff;position:relative}
  .gnum{position:absolute;top:0;left:0;background:#C5A55A;color:#fff;font-size:11px;font-weight:800;padding:3px 9px;letter-spacing:1px;z-index:2}
  .gphoto{flex:1;background:#F9F5EB;display:flex;align-items:center;justify-content:center;overflow:hidden;min-height:0}
  .gphoto img{width:100%;height:100%;object-fit:cover}.gnofoto{color:#C5A55A;opacity:0.4;font-size:12px;font-weight:700}
  .ginfo{padding:8px 10px;background:#fff;flex-shrink:0}.gname{font-size:13px;font-weight:800;color:#1F2937;text-transform:uppercase;line-height:1.15}.gcat{font-size:9px;font-weight:700;color:#C5A55A;margin-top:1px;text-transform:uppercase}.gtags{font-size:9px;color:#6B7280;margin-top:2px}.gprice{font-size:20px;font-weight:900;color:#C5A55A;margin-top:3px}
  .gfoot{background:#1A1A1A;color:#fff;font-size:9px;text-align:center;padding:8px;flex-shrink:0}.gf-lbl{color:#C5A55A;font-weight:700}`

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Catálogo ${nom}</title><style>${css}</style></head><body>${cover}${pages}</body></html>`
  const w = window.open('', '_blank')
  if (!w) { alert('Permite ventanas emergentes para generar el PDF'); return }
  w.document.write(html); w.document.close()
  setTimeout(() => w.print(), 900)
}
