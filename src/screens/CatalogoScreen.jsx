import { useState, useRef, useEffect } from 'react'
import { supabase, subirFoto, comprimirImagen } from '../supabase'
import { G } from '../constants'
import { downloadPhoto, exportCSV, detectColor, validarProductoIA, ubicarVariantesIA, recortarImagen } from '../helpers'
import { registrarVenta, calcularSaldo, estaDisponible, siguienteCodigo, crearProductoConCodigoUnico } from '../ventasHelper'
import { crearCliente } from '../clientesHelper'
import { colorOficial } from '../coloresHelper'
import { LineSel } from '../components/index'
import PhotoViewerModal from '../components/PhotoViewerModal'
import CatalogoVisor from '../components/CatalogoVisor'
import ZoomImg from '../components/ZoomImg'

// Input de carrito con edición local: escribes libre y recién guarda al salir (onBlur/Enter)
function CartNumInput({ value, onCommit, width, align, min }) {
  const [v, setV] = useState(String(value))
  useEffect(() => { setV(String(value)) }, [value])
  const commit = () => { if (v !== String(value)) onCommit(v) }
  return (
    <input
      type="number"
      value={v}
      onChange={e => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur() } }}
      onFocus={e => e.target.select()}
      min={min}
      style={{ width, padding: '5px', borderRadius: 6, border: '1px solid ' + G.border, fontSize: 12, textAlign: align || 'center', boxSizing: 'border-box' }}
    />
  )
}

export default function CatalogoScreen(P) {
  const { tit, lineas, linAct, setLinAct, prods, allProds, oris, cats, cols, eid, lid, setScr, setEditP, setVentaP, logout, notify, loadAll, emp, setRetorno, vents, consign, isMobile } = P
  // Productos con venta en las últimas 48h (para avisar en el carrito si se repite)
  const vendidosReciente = (() => {
    const lim = Date.now() - 48 * 3600 * 1000
    const s = new Set()
    ;(vents || []).forEach(v => { if (!v.anulada && v.producto_id && new Date(v.created_at).getTime() >= lim) s.add(v.producto_id) })
    return s
  })()
  // Los filtros se guardan en sessionStorage para no perderlos al editar un producto y volver
  const FKEY = 'lc_catalogo_filtros'
  const fGuardados = (() => { try { return JSON.parse(sessionStorage.getItem(FKEY) || '{}') } catch { return {} } })()
  const [f, setF] = useState(fGuardados.f || '')
  const [fOrigen, setFOrigen] = useState(fGuardados.fOrigen || '')
  const [fPrecio, setFPrecio] = useState(fGuardados.fPrecio || '') // filtro rápido por precio exacto
  const [fCategoria, setFCategoria] = useState(fGuardados.fCategoria || '') // filtro por categoría
  const [fGenero, setFGenero] = useState(fGuardados.fGenero || '')          // filtro por género (Hombre/Mujer)
  const [fMarca, setFMarca] = useState(fGuardados.fMarca || '')             // filtro por marca
  const [viewerProd, setViewerProd] = useState(null)
  const [catAbierto, setCatAbierto] = useState(null) // producto-catálogo en el visor (interno)
  const [fotoCarrito, setFotoCarrito] = useState(null) // índice del item que se está viendo (solo ver fotos)
  const [ocultarAgotados, setOcultarAgotados] = useState(fGuardados.ocultarAgotados !== undefined ? fGuardados.ocultarAgotados : true)
  const [verOcultos, setVerOcultos] = useState(fGuardados.verOcultos || false)
  const [verGenericos, setVerGenericos] = useState(fGuardados.verGenericos || false)
  // "Buscar sin stock": muestra SOLO lo que no tiene stock físico (agotados cantidad 0 + bajo pedido)
  const [verSoloSinStock, setVerSoloSinStock] = useState(false)
  const [verDestacados, setVerDestacados] = useState(fGuardados.verDestacados || false) // solo destacados para web
  const [verNoWeb, setVerNoWeb] = useState(fGuardados.verNoWeb || false) // solo los que NO están publicados en la web

  // ── GRUPOS INTERNOS DE REVISIÓN (solo admin) ──
  // Ver la foto ORIGINAL (la primera que se subió de cada producto) en vez de la editada
  const [verOriginal, setVerOriginal] = useState(() => { try { return localStorage.getItem('lc_ver_original') === '1' } catch { return false } })
  const [origMap, setOrigMap] = useState({})            // { producto_id: url de la primera foto }
  useEffect(() => {
    try { localStorage.setItem('lc_ver_original', verOriginal ? '1' : '0') } catch { /* sin storage */ }
    if (!verOriginal) return
    const ids = (allProds || prods || []).filter(p => p.foto_url && !(p.id in origMap)).map(p => p.id)
    if (!ids.length) return
    let vivo = true
    ;(async () => {
      const m = {}
      for (let i = 0; i < ids.length; i += 300) {
        const { data } = await supabase.from('fotos_producto').select('id,producto_id,url')
          .in('producto_id', ids.slice(i, i + 300)).order('id', { ascending: true })
        ;(data || []).forEach(x => { if (x.url && !(x.producto_id in m)) m[x.producto_id] = x.url })
      }
      ids.forEach(id => { if (!(id in m)) m[id] = null })
      if (vivo) setOrigMap(o => ({ ...o, ...m }))
    })()
    return () => { vivo = false }
  }, [verOriginal, allProds, prods]) // eslint-disable-line
  const fotoDe = (p) => (verOriginal && origMap[p.id]) || p.foto_url

  const [grupos, setGrupos] = useState([])              // [{id, nombre}]
  const [grupoMap, setGrupoMap] = useState({})          // { producto_id: [grupo_id, ...] }
  const [fGrupo, setFGrupo] = useState('')              // id de grupo filtrado (''=todos)
  const [navGruposOpen, setNavGruposOpen] = useState(false) // panel de grupos abierto en el visor
  const cargarGrupos = async () => {
    const { data: gs } = await supabase.from('grupos_revision').select('id,nombre').eq('empresa_id', eid).order('nombre')
    setGrupos(gs || [])
    const { data: pg } = await supabase.from('producto_grupo').select('grupo_id,producto_id')
    const m = {}; (pg || []).forEach(r => { (m[r.producto_id] = m[r.producto_id] || []).push(r.grupo_id) }); setGrupoMap(m)
  }
  useEffect(() => { if (eid) cargarGrupos() }, [eid])
  const crearGrupo = async (nombre) => {
    const nom = (nombre || '').trim(); if (!nom) return null
    const { data, error } = await supabase.from('grupos_revision').insert({ empresa_id: eid, nombre: nom }).select('id,nombre').single()
    if (error) { notify('Error al crear grupo', 'error'); return null }
    await cargarGrupos(); notify('🏷️ Grupo "' + nom + '" creado'); return data
  }
  const toggleProductoGrupo = async (productoId, grupoId) => {
    const yaEsta = (grupoMap[productoId] || []).includes(grupoId)
    if (yaEsta) await supabase.from('producto_grupo').delete().eq('grupo_id', grupoId).eq('producto_id', productoId)
    else await supabase.from('producto_grupo').insert({ grupo_id: grupoId, producto_id: productoId })
    await cargarGrupos()
  }
  const vaciarGrupo = async (grupoId) => {
    if (!confirm('¿Vaciar el grupo? Los productos NO se borran, solo salen del grupo.')) return
    await supabase.from('producto_grupo').delete().eq('grupo_id', grupoId)
    await cargarGrupos(); notify('Grupo vaciado')
  }
  const eliminarGrupo = async (grupoId) => {
    if (!confirm('¿Eliminar el grupo? Los productos NO se borran. Solo se elimina el grupo.')) return
    await supabase.from('producto_grupo').delete().eq('grupo_id', grupoId)
    await supabase.from('grupos_revision').delete().eq('id', grupoId)
    setFGrupo(''); await cargarGrupos(); notify('Grupo eliminado')
  }
  const nombreGrupo = (id) => grupos.find(g => g.id === id)?.nombre || ''

  // Persistir filtros cada vez que cambian
  useEffect(() => {
    try { sessionStorage.setItem(FKEY, JSON.stringify({ f, fOrigen, fPrecio, fCategoria, fGenero, fMarca, ocultarAgotados, verOcultos, verGenericos, verDestacados, verNoWeb })) } catch {}
  }, [f, fOrigen, fPrecio, fCategoria, fGenero, fMarca, ocultarAgotados, verOcultos, verGenericos, verDestacados, verNoWeb])

  // ── Búsqueda visual (foto) ──
  const [bvOpen, setBvOpen] = useState(false)       // menú de foto abierto
  const [bvFoto, setBvFoto] = useState(null)        // {blob, preview} pendiente de elegir modo
  const [bvIds, setBvIds] = useState(null)          // ids resultantes (null = sin búsqueda visual activa)
  const [bvLabel, setBvLabel] = useState('')        // etiqueta mostrada
  const [bvBusy, setBvBusy] = useState(false)
  const bvGalRef = useRef(null)
  const bvCamRef = useRef(null)
  const RAILWAY = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_RAILWAY_URL) || emp?.railway_url || ''

  const [bvCands, setBvCands] = useState(null) // candidatos ordenados por parecido (galería)
  const [bvSoloStock, setBvSoloStock] = useState(true) // solo productos con stock (marcado por defecto)
  const [bvVisor, setBvVisor] = useState(null)      // índice del candidato abierto en el visor doble
  const [bvPerfiles, setBvPerfiles] = useState([])  // modelos de búsqueda disponibles
  const [bvPerfil, setBvPerfil] = useState(() => { try { return localStorage.getItem('clip_perfil') || 'floreado' } catch { return 'floreado' } })
  const recibirFotoBV = (file) => { if (!file) return; setBvCands(null); setBvFoto({ blob: file, preview: URL.createObjectURL(file) }) }

  // Huella de color (HSV) para ordenar candidatos por parecido — igual que el "cambio de código"
  const bvHuella = (url) => new Promise((resolve) => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const c = document.createElement('canvas'), ctx = c.getContext('2d')
        c.width = 32; c.height = 32; ctx.drawImage(img, 0, 0, 32, 32)
        const d = ctx.getImageData(0, 0, 32, 32).data
        let r = 0, g = 0, b = 0, n = 0
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++ }
        resolve([r / n, g / n, b / n])
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.src = url + (url.includes('?') ? '&' : '?') + 't=' + Date.now()
  })
  const bvDist = (a, b) => a && b ? Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) : 9999

  // Busca Etiqueta: toma la foto y arma una galería de candidatos ordenada por color parecido
  // Backend CLIP (busca por imagen con IA). Configurable; por defecto el servicio desplegado.
  const CLIP_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CLIP_URL) || emp?.clip_url || 'https://web-production-c41605f8.up.railway.app'

  // cargar modelos de búsqueda al abrir Busca Etiqueta
  useEffect(() => {
    if (!bvOpen || bvPerfiles.length) return
    fetch(CLIP_URL + '/perfiles').then(r => r.json()).then(d => {
      if (d?.perfiles) { setBvPerfiles(d.perfiles); if (!d.perfiles.find(p => p.id === bvPerfil)) setBvPerfil(d.default || 'floreado') }
    }).catch(() => {})
  }, [bvOpen])
  const cambiarBvPerfil = (id) => { setBvPerfil(id); try { localStorage.setItem('clip_perfil', id) } catch {} }

  const buscarEtiqueta = async () => {
    if (!bvFoto?.blob) return
    setBvBusy(true); setBvCands(null); setBvVisor(null)
    try {
      // 1) Intento con IA (CLIP): compara la foto contra los embeddings del catálogo
      const fd = new FormData()
      fd.append('file', new File([bvFoto.blob], 'foto.jpg', { type: bvFoto.blob.type || 'image/jpeg' }))
      const resp = await fetch(CLIP_URL + '/buscar-por-imagen?top=40&perfil=' + encodeURIComponent(bvPerfil), {
        method: 'POST', headers: { 'empresa-id': String(eid) }, body: fd
      })
      if (resp.ok) {
        const data = await resp.json()
        const cands = (data.candidatos || [])
        if (cands.length) {
          // enriquecer con nombre/código del catálogo local
          const byId = {}; (allProds || prods).forEach(p => { byId[p.id] = p })
          const lista = cands.map(c => {
            const p = byId[c.producto_id] || {}
            return { ...p, id: c.producto_id, foto_url: c.foto_url || p.foto_url, codigo: p.codigo, nombre: p.nombre, _sim: c.similitud }
          })
          setBvCands(lista)
          setBvBusy(false)
          return
        }
        notify('La IA no encontró coincidencias. Indexa el catálogo o reintenta.', 'error')
        setBvBusy(false)
        return
      }
      // 2) Respaldo por color si el servicio IA no responde
      notify('IA no disponible, usando comparación por color…', 'info')
      const url = URL.createObjectURL(bvFoto.blob)
      const ref = await bvHuella(url); URL.revokeObjectURL(url)
      const base = (allProds || prods).filter(p => p.foto_url && p.activo !== false)
      let lista = base
      if (ref && base.length) {
        const conColor = await Promise.all(base.map(async p => ({ ...p, _d: bvDist(ref, await bvHuella(p.foto_url)) })))
        lista = conColor.sort((a, b) => a._d - b._d)
      }
      setBvCands(lista.slice(0, 24))
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setBvBusy(false)
  }
  const copiarCodigo = (cod) => {
    try { navigator.clipboard?.writeText(String(cod)) } catch {}
    notify('📋 Código ' + cod + ' copiado')
  }
  useEffect(() => {
    if (!bvOpen) return
    const onPaste = (e) => { const items = e.clipboardData?.items; if (!items) return; for (const it of items) { if (it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) { recibirFotoBV(f); notify('📋 Foto pegada') } break } } }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [bvOpen])

  const buscarColor = async () => {
    if (!bvFoto?.blob) return
    setBvBusy(true)
    try {
      const url = URL.createObjectURL(bvFoto.blob); const color = await detectColor(url); URL.revokeObjectURL(url)
      if (color) {
        const base = allProds || prods
        const found = base.filter(p => p.color?.toLowerCase() === color.toLowerCase() || p.nombre?.toLowerCase().includes(color.toLowerCase()))
        setBvIds(new Set(found.map(p => p.id))); setBvLabel('🎨 Color: ' + color)
        notify(found.length + ' resultado(s) para ' + color)
      } else notify('No se pudo detectar color', 'error')
    } catch (e) { notify('Error al detectar color', 'error') }
    setBvBusy(false); setBvOpen(false); setBvFoto(null)
  }
  const buscarSimilar = async () => {
    if (!bvFoto?.blob) return
    if (!RAILWAY) { notify('Búsqueda similar no está configurada; usa Por color', 'error'); return }
    setBvBusy(true)
    try {
      const base = allProds || prods
      const prodsConHash = base.filter(p => p.imagen_hash)
      if (!prodsConHash.length) { notify('No hay productos vectorizados aún', 'error'); setBvBusy(false); return }
      const hashes = JSON.stringify(prodsConHash.map(p => ({ id: p.id, hash: p.imagen_hash, codigo: p.codigo, nombre: p.nombre })))
      const fd = new FormData()
      fd.append('imagen', bvFoto.blob instanceof File ? bvFoto.blob : new File([bvFoto.blob], 'search.jpg'))
      const resp = await fetch(RAILWAY + '/buscar-similar', { method: 'POST', headers: { 'hashes': hashes }, body: fd })
      const data = await resp.json()
      if (data.resultados?.length) {
        setBvIds(new Set(data.resultados.map(r => r.id))); setBvLabel('🔍 Similares (' + data.resultados.length + ')')
        notify(data.resultados.length + ' similares')
      } else { notify('No se encontraron similares', 'error') }
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setBvBusy(false); setBvOpen(false); setBvFoto(null)
  }
  const limpiarBV = () => { setBvIds(null); setBvLabel('') }

  // ── CARRITOS (POS multi-cliente) ──
  const [carritos, setCarritos] = useState([])
  const [carActivo, setCarActivo] = useState(null) // id del carrito activo
  const [carItems, setCarItems] = useState([]) // items del carrito activo
  const [carOpen, setCarOpen] = useState(false) // panel abierto
  const [carClientes, setCarClientes] = useState([])
  const [carLiq, setCarLiq] = useState(false)
  const [, setLiqOpen] = useState(false)
  const [liqMetodo, setLiqMetodo] = useState('Efectivo')
  const [liqFecha, setLiqFecha] = useState('')
  // Pago dividido ("Varios"): lista de { medio, monto }
  const [liqPagos, setLiqPagos] = useState([{ medio: 'Efectivo', monto: '' }, { medio: 'Por Pagar', monto: '' }])
  const MEDIOS_PAGO = ['Efectivo', 'Yape', 'Plin', 'Transferencia', 'Por Pagar']

  const cargarCarritos = async () => {
    const { data } = await supabase.from('carritos').select('*,clientes(nombre)').eq('empresa_id', eid).eq('estado', 'abierto').order('created_at')
    setCarritos(data || [])
    if (data && data.length && !data.find(c => c.id === carActivo)) setCarActivo(data[0].id)
    if (!data || !data.length) { setCarActivo(null); setCarItems([]) }
  }
  useEffect(() => { if (eid) cargarCarritos() }, [eid])
  useEffect(() => { (async () => { let q = supabase.from('clientes').select('id,nombre').eq('empresa_id', eid).eq('activo', true); if (consign?.tercero_id) q = q.eq('tercero_id', consign.tercero_id); const { data } = await q.order('nombre'); if (data) setCarClientes(data) })() }, [eid])

  const cargarItems = async (cid) => {
    if (!cid) { setCarItems([]); return }
    const { data } = await supabase.from('carrito_items').select('*').eq('carrito_id', cid).order('created_at')
    setCarItems(data || [])
  }
  useEffect(() => { cargarItems(carActivo) }, [carActivo])

  const nuevoCarrito = async () => {
    const { data, error } = await supabase.from('carritos').insert({ empresa_id: eid, estado: 'abierto', nombre: 'Carrito ' + (carritos.length + 1) }).select().single()
    if (error) { notify('Error: ' + error.message, 'error'); return }
    await cargarCarritos(); setCarActivo(data.id); setCarItems([])
  }
  const cambiarClienteCarrito = async (cid, clienteId) => {
    await supabase.from('carritos').update({ cliente_id: clienteId || null }).eq('id', cid)
    await cargarCarritos()
  }
  const nuevoClienteRapido = async () => {
    const nombre = prompt('Nombre del nuevo cliente:')
    if (!nombre || !nombre.trim()) return
    // Capa central: crea el cliente con el tercero correcto y maneja el duplicado.
    // (Sin pedir teléfono en la creación rápida.)
    const r = await crearCliente({ nombre }, { eid, consign })
    if (!r.ok) { notify('Error: ' + r.error, 'error'); return }
    let qCli = supabase.from('clientes').select('id,nombre').eq('empresa_id', eid).eq('activo', true)
    if (consign?.tercero_id) qCli = qCli.eq('tercero_id', consign.tercero_id)
    const { data } = await qCli.order('nombre')
    if (data) setCarClientes(data)
    await cambiarClienteCarrito(carActivo, r.cliente.id)
    notify(r.yaExistia ? 'Ese cliente ya existía, lo asigné' : '✅ Cliente creado y asignado')
  }
  const cerrarCarritoVacio = async (cid) => {
    if (!confirm('¿Descartar este carrito?')) return
    await supabase.from('carrito_items').delete().eq('carrito_id', cid)
    await supabase.from('carritos').delete().eq('id', cid)
    if (carActivo === cid) { setCarActivo(null); setCarItems([]) }
    await cargarCarritos()
  }
  // Borra un carrito desde su pestaña (pregunta distinto si tiene prendas)
  const descartarCarritoTab = async (c, e) => {
    if (e) e.stopPropagation()
    const { count } = await supabase.from('carrito_items').select('id', { count: 'exact', head: true }).eq('carrito_id', c.id)
    const nom = c.clientes?.nombre || c.nombre || 'Carrito'
    const msg = count ? `El carrito "${nom}" tiene ${count} prenda(s). ¿Descartarlo igual? (no se registra venta)` : `¿Descartar el carrito "${nom}"?`
    if (!confirm(msg)) return
    await supabase.from('carrito_items').delete().eq('carrito_id', c.id)
    await supabase.from('carritos').delete().eq('id', c.id)
    if (carActivo === c.id) { setCarActivo(null); setCarItems([]) }
    await cargarCarritos()
  }
  // Limpia de un golpe todos los carritos sin prendas
  const limpiarCarritosVacios = async () => {
    const { data: cs } = await supabase.from('carritos').select('id').eq('empresa_id', eid).eq('estado', 'abierto')
    if (!cs || !cs.length) { notify('No hay carritos'); return }
    let borrados = 0
    for (const c of cs) {
      const { count } = await supabase.from('carrito_items').select('id', { count: 'exact', head: true }).eq('carrito_id', c.id)
      if (!count) { await supabase.from('carritos').delete().eq('id', c.id); borrados++ }
    }
    notify(borrados ? `🧹 ${borrados} carrito(s) vacío(s) eliminado(s)` : 'No había carritos vacíos')
    setCarActivo(null); await cargarCarritos()
  }

  // Abrir producto: si es catálogo → visor; si no → foto normal
  const abrirProd = (p) => { if (p.es_catalogo) setCatAbierto(p); else setViewerProd(p) }

  // Agregar una marca del catálogo al carrito activo (como ítem genérico)
  const agregarMarcaCarrito = async (item) => {
    let cid = carActivo
    if (!cid) { const { data: nc } = await supabase.from('carritos').insert({ empresa_id: eid, estado: 'abierto', nombre: 'Carrito 1' }).select().single(); cid = nc.id; setCarActivo(cid) }
    await supabase.from('carrito_items').insert({
      carrito_id: cid, producto_id: null, codigo: item.codigo || 'CAT', nombre: item.nombre,
      precio_costo: 0, precio_unit: item.precio_venta || 0, cantidad: 1, es_generico: true, es_catalogo: true
    })
    notify('🛒 Agregado al pedido')
  }

  const agregarAlCarrito = async (p, precioUnit) => {
    if (p.es_catalogo) { setCatAbierto(p); return }
    let cid = carActivo
    if (!cid) { // crear uno si no hay activo
      const { data } = await supabase.from('carritos').insert({ empresa_id: eid, estado: 'abierto', nombre: 'Carrito 1' }).select().single()
      cid = data.id; await cargarCarritos(); setCarActivo(cid)
    }
    // proveedor del origen
    let provId = null
    if (p.origen_id) { const { data: og } = await supabase.from('origenes').select('proveedor_id').eq('id', p.origen_id).single(); provId = og?.proveedor_id || null }
    // ¿ya está en el carrito? suma cantidad
    const { data: existe } = await supabase.from('carrito_items').select('*').eq('carrito_id', cid).eq('producto_id', p.id).maybeSingle()
    if (existe) {
      await supabase.from('carrito_items').update({ cantidad: existe.cantidad + 1 }).eq('id', existe.id)
    } else {
      await supabase.from('carrito_items').insert({ carrito_id: cid, producto_id: p.id, codigo: p.codigo, nombre: p.nombre, precio_costo: p.precio_costo || 0, precio_unit: precioUnit ?? p.precio_venta, cantidad: 1, origen_id: p.origen_id || null, proveedor_id: provId })
    }
    await cargarItems(cid); await cargarCarritos()
    const caDest = carritos.find(c => c.id === cid); const nomDest = caDest ? (caDest.clientes?.nombre || caDest.nombre) : null
    notify('🛒 ' + p.nombre + (nomDest ? ' → ' + nomDest : ' al carrito'))
  }

  const setItemCant = async (item, cant) => {
    const n = parseInt(cant) || 0
    if (n <= 0) { await supabase.from('carrito_items').delete().eq('id', item.id) }
    else { await supabase.from('carrito_items').update({ cantidad: n }).eq('id', item.id) }
    await cargarItems(carActivo)
  }
  const setItemPrecio = async (item, precio) => {
    const p = parseFloat(precio)
    if (isNaN(p)) return
    await supabase.from('carrito_items').update({ precio_unit: p }).eq('id', item.id)
    await cargarItems(carActivo)
  }
  const quitarItem = async (item) => { await supabase.from('carrito_items').delete().eq('id', item.id); await cargarItems(carActivo) }

  const totalCarrito = carItems.reduce((s, it) => s + it.precio_unit * it.cantidad, 0)

  const liquidarCarrito = async () => {
    if (!carItems.length) { notify('El carrito está vacío', 'error'); return }
    const car = carritos.find(c => c.id === carActivo)
    if (!car?.cliente_id) { notify('Asigna un cliente antes de liquidar', 'error'); return }

    // --- Pago "Varios": validar que los montos sumen el total ---
    const esVarios = liqMetodo === 'Varios'
    let pagoDetalle = null, deudaTotal = 0
    if (esVarios) {
      const pagos = liqPagos.map(p => ({ medio: p.medio, monto: parseFloat(p.monto) || 0 })).filter(p => p.monto > 0)
      if (!pagos.length) { notify('Agrega al menos un medio con monto', 'error'); return }
      const suma = pagos.reduce((s, p) => s + p.monto, 0)
      if (Math.abs(suma - totalCarrito) > 0.01) { notify(`La suma (S/${suma.toFixed(2)}) debe ser igual al total S/${totalCarrito.toFixed(2)}`, 'error'); return }
      pagoDetalle = pagos
      deudaTotal = pagos.filter(p => p.medio === 'Por Pagar').reduce((s, p) => s + p.monto, 0)
    }

    setCarLiq(true)
    try {
      const fechaVenta = liqFecha ? new Date(liqFecha + 'T12:00:00').toISOString() : new Date().toISOString()
      // 1) una venta por prenda
      for (const it of carItems) {
        const totalIt = it.precio_unit * it.cantidad
        // Repartir la deuda "Por Pagar" proporcional al total de cada prenda
        const saldoIt = esVarios && deudaTotal > 0 ? +(deudaTotal * (totalIt / totalCarrito)).toFixed(2) : (liqMetodo === 'Por Pagar' ? totalIt : 0)
        // Capa central: hereda tercero_id del usuario logueado. El saldo va
        // forzado porque en el carrito la deuda se reparte proporcional entre prendas.
        // El stock lo descuenta esta pantalla abajo (descontarStock:false).
        const rv = await registrarVenta({
          producto_id: it.producto_id, cliente_id: car?.cliente_id || null,
          codigo_producto: it.codigo, nombre_producto: it.nombre,
          precio_costo: it.precio_costo || 0, precio_venta: it.precio_unit, precio_venta_real: it.precio_unit,
          cantidad: it.cantidad, metodo_pago: liqMetodo, tipo_entrega: 'Tienda',
          estado: 'entregado', proveedor_id: it.proveedor_id || null, origen_id: it.origen_id || null,
          saldoForzado: saldoIt, pagoDetalleForzado: pagoDetalle,
          created_at: fechaVenta
        }, { eid, consign }, { descontarStock: false })
        if (!rv.ok) throw new Error(rv.error)
        // 2) descontar stock
        if (it.es_generico) {
          // Venta rápida/genérica: descuenta del ORIGEN (lote), NO del producto. Nunca toca stock de producto.
          if (it.origen_id) {
            const { data: og } = await supabase.from('origenes').select('cantidad').eq('id', it.origen_id).single()
            if (og) await supabase.from('origenes').update({ cantidad: (og.cantidad || 0) - it.cantidad }).eq('id', it.origen_id)
          }
        } else if (it.producto_id) {
          const { data: prod } = await supabase.from('productos').select('cantidad, equivalente_granel, origen_id, sin_stock').eq('id', it.producto_id).single()
          if (prod && !prod.sin_stock) {
            // Producto "bajo pedido" (sin_stock): no se descuenta nada.
            if (prod.equivalente_granel && prod.origen_id) {
              const { data: og } = await supabase.from('origenes').select('stock_granel').eq('id', prod.origen_id).single()
              if (og) await supabase.from('origenes').update({ stock_granel: (og.stock_granel || 0) - (prod.equivalente_granel * it.cantidad) }).eq('id', prod.origen_id)
            } else {
              await supabase.from('productos').update({ cantidad: (prod.cantidad || 0) - it.cantidad }).eq('id', it.producto_id)
            }
          }
        }
      }
      // 3) VACIAR y eliminar el carrito para que NO se pueda re-liquidar (anti-duplicado)
      await supabase.from('carrito_items').delete().eq('carrito_id', carActivo)
      await supabase.from('carritos').update({ estado: 'liquidado' }).eq('id', carActivo)
      await supabase.from('carritos').delete().eq('id', carActivo)
      notify(`✅ Carrito liquidado: S/${totalCarrito.toFixed(2)} (${liqMetodo})`)
      setLiqOpen(false); setLiqFecha(''); setLiqMetodo('Efectivo')
      setLiqPagos([{ medio: 'Efectivo', monto: '' }, { medio: 'Por Pagar', monto: '' }])
      setCarActivo(null); setCarItems([])
      await cargarCarritos(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setCarLiq(false)
  }
  // Venta rápida
  const [vrOpen, setVrOpen] = useState(false)
  const [vrMas, setVrMas] = useState(false)
  const [vrSaving, setVrSaving] = useState(false)
  const [vr, setVr] = useState({ nombre: '', precio: '', cantidad: '1', costo: '', proveedor_id: '', origen_id: '', color: '', metodo: 'Efectivo', stock_extra: '' })
  const [vrProv, setVrProv] = useState([])
  const [vrFoto, setVrFoto] = useState(null) // {blob, preview}
  const vrGalRef = useRef(null)
  const vrCamRef = useRef(null)
  useEffect(() => { if (vrOpen && !vrProv.length) { (async () => { let q = supabase.from('proveedores').select('*').eq('empresa_id', eid).eq('activo', true); if (consign?.tercero_id) q = q.eq('tercero_id', consign.tercero_id); const { data } = await q.order('nombre'); if (data) setVrProv(data) })() } }, [vrOpen])

  const ventaRapidaAlCarrito = async () => {
    if (!vr.nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    const precio = parseFloat(vr.precio)
    const cantVender = parseInt(vr.cantidad) || 1
    if (isNaN(precio) || precio <= 0) { notify('Precio inválido', 'error'); return }
    setVrSaving(true)
    try {
      const codTentativo = await siguienteCodigo(eid)
      const costo = vr.costo !== '' ? parseFloat(vr.costo) : 0
      // Venta rápida NO genera stock: el producto genérico nace en 0 (o lo que pongas en "Stock a crear")
      const stockCrear = vr.stock_extra !== '' ? (parseInt(vr.stock_extra) || 0) : 0
      let foto_url = null
      if (vrFoto?.blob) { const comp = await comprimirImagen(new File([vrFoto.blob], 'vr.jpg', { type: vrFoto.blob.type || 'image/jpeg' })); foto_url = await subirFoto(comp, codTentativo + '_' + Date.now()) }
      // crea el producto con código único (reintenta si otro tomó el mismo número)
      const { data: prod, error: e1 } = await crearProductoConCodigoUnico({
        linea_id: lid, codigo: codTentativo, nombre: vr.nombre.trim(),
        precio_costo: costo, precio_venta: precio, cantidad: stockCrear,
        color: colorOficial(cols, vr.color) || null, origen_id: vr.origen_id || null, es_generico: true, activo: true, foto_url
      }, eid)
      if (e1) throw e1
      const codigo = prod.codigo
      if (foto_url) await supabase.from('fotos_producto').insert({ producto_id: prod.id, url: foto_url, es_principal: true, orden: 0, tipo: 'original' })
      // agregar al carrito (cantVender veces → una línea con esa cantidad)
      let provId = vr.proveedor_id || null
      if (!provId && vr.origen_id) { const { data: og } = await supabase.from('origenes').select('proveedor_id').eq('id', vr.origen_id).single(); provId = og?.proveedor_id || null }
      let cid = carActivo
      if (!cid) { const { data: nc } = await supabase.from('carritos').insert({ empresa_id: eid, estado: 'abierto', nombre: 'Carrito 1' }).select().single(); cid = nc.id; setCarActivo(cid) }
      await supabase.from('carrito_items').insert({ carrito_id: cid, producto_id: prod.id, codigo, nombre: vr.nombre.trim(), precio_costo: costo, precio_unit: precio, cantidad: cantVender, origen_id: vr.origen_id || null, proveedor_id: provId, es_generico: true })
      notify('🛒 ' + vr.nombre + ' al carrito')
      setVrOpen(false); setVrMas(false); setVrFoto(null); setVr({ nombre: '', precio: '', cantidad: '1', costo: '', proveedor_id: '', origen_id: '', color: '', metodo: 'Efectivo', stock_extra: '' })
      await cargarCarritos(); await cargarItems(cid); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setVrSaving(false)
  }

  const setFotoVr = (file) => { if (!file) return; setVrFoto({ blob: file, preview: URL.createObjectURL(file) }) }
  useEffect(() => {
    if (!vrOpen || !vrMas) return
    const onPaste = (e) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (const it of items) { if (it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) { setFotoVr(f); notify('📋 Foto pegada') } break } }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [vrOpen, vrMas])

  const ventaRapida = async () => {
    if (!vr.nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    const precio = parseFloat(vr.precio)
    const cantVender = parseInt(vr.cantidad) || 1
    if (isNaN(precio) || precio <= 0) { notify('Precio inválido', 'error'); return }
    setVrSaving(true)
    try {
      // código automático
      const codTentativo = await siguienteCodigo(eid)
      const costo = vr.costo !== '' ? parseFloat(vr.costo) : 0
      const stockCrear = vr.stock_extra !== '' ? (parseInt(vr.stock_extra) || 0) : cantVender // en modo mínimo = lo que se vende
      // foto opcional
      let foto_url = null
      if (vrFoto?.blob) { const comp = await comprimirImagen(new File([vrFoto.blob], 'vr.jpg', { type: vrFoto.blob.type || 'image/jpeg' })); foto_url = await subirFoto(comp, codTentativo + '_' + Date.now()) }
      // crear producto genérico
      // crea el producto con código único (reintenta si otro tomó el mismo número)
      const { data: prod, error: e1 } = await crearProductoConCodigoUnico({
        linea_id: lid, codigo: codTentativo, nombre: vr.nombre.trim(),
        precio_costo: costo, precio_venta: precio, cantidad: stockCrear,
        color: colorOficial(cols, vr.color) || null, origen_id: vr.origen_id || null, es_generico: true, activo: true, foto_url
      }, eid)
      if (e1) throw e1
      const codigo = prod.codigo
      if (foto_url) { await supabase.from('fotos_producto').insert({ producto_id: prod.id, url: foto_url, es_principal: true, orden: 0, tipo: 'original' }) }
      // proveedor: del origen elegido, o el elegido directo
      let provId = vr.proveedor_id || null
      if (!provId && vr.origen_id) { const { data: og } = await supabase.from('origenes').select('proveedor_id').eq('id', vr.origen_id).single(); provId = og?.proveedor_id || null }
      // registrar venta por la capa central (total, saldo y tercero correctos).
      // El stock lo manejamos aquí (producto genérico nace con su stock y se descuenta),
      // por eso descontarStock:false para no descontar dos veces.
      const rv = await registrarVenta({
        producto_id: prod.id, codigo_producto: codigo, nombre_producto: vr.nombre.trim(),
        precio_costo: costo, precio_venta: precio, precio_venta_real: precio,
        cantidad: cantVender, metodo_pago: vr.metodo, tipo_entrega: 'Tienda',
        estado: 'entregado', proveedor_id: provId, origen_id: vr.origen_id || null
      }, { eid, consign }, { descontarStock: false })
      if (!rv.ok) throw new Error(rv.error)
      // descontar stock vendido
      await supabase.from('productos').update({ cantidad: stockCrear - cantVender }).eq('id', prod.id)
      notify(`✅ Venta rápida: ${vr.nombre} (S/${(precio * cantVender).toFixed(2)})`)
      setVrOpen(false); setVrMas(false); setVrFoto(null); setVr({ nombre: '', precio: '', cantidad: '1', costo: '', proveedor_id: '', origen_id: '', color: '', metodo: 'Efectivo', stock_extra: '' })
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setVrSaving(false)
  }
  const [vista, setVista] = useState(() => { try { return localStorage.getItem('cat_vista') || 'grande' } catch { return 'grande' } })
  const ciclarVista = () => { const orden = ['grande', 'pequeno', 'lista']; const next = orden[(orden.indexOf(vista) + 1) % 3]; setVista(next); try { localStorage.setItem('cat_vista', next) } catch (e) {} }
  const vistaIcono = vista === 'grande' ? '▦' : vista === 'pequeno' ? '▪▪' : '☰'
  const vistaLabel = vista === 'grande' ? 'Grande' : vista === 'pequeno' ? 'Pequeño' : 'Lista'
  const origenesDisp = [...new Set(prods.map(p => p.origenes?.nombre).filter(Boolean))].sort()
  // Categorías disponibles en los productos
  const categoriasDisp = [...new Set(prods.map(p => p.categorias?.nombre).filter(Boolean))].sort()
  // Género de un producto: busca en atributos (Hombre/Mujer/Niño/Niña/Unisex) o en el nombre
  const generoDe = (p) => {
    const atrs = typeof p.atributos === 'string' ? (() => { try { return JSON.parse(p.atributos) } catch { return {} } })() : (p.atributos || {})
    for (const v of Object.values(atrs)) {
      if (['Hombre', 'Mujer', 'Niño', 'Niña', 'Unisex', 'Unisex infantil'].includes(v)) return v
    }
    const n = (p.nombre || '').toLowerCase()
    if (/\bmujer\b|\bdama\b/.test(n)) return 'Mujer'
    if (/\bhombre\b|\bvar[oó]n\b|\bcaballero\b/.test(n)) return 'Hombre'
    if (/\bni[ñn]a\b/.test(n)) return 'Niña'
    if (/\bni[ñn]o\b/.test(n)) return 'Niño'
    return ''
  }
  const marcasDisp = [...new Set(prods.map(p => (p.marca || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const generosDisp = [...new Set(prods.map(generoDe).filter(Boolean))].sort()
  // Filtro "solo observados por IA" (declarado antes del filtro fl que lo usa)
  const [soloObservados, setSoloObservados] = useState(false)
  // Filtro base SIN el de precio (para calcular qué precios ofrecer en las pastillas)
  // Cuando hay texto en el buscador, busca en TODAS las líneas (ignora la pestaña
  // activa) para no tener que adivinar en qué línea está el producto. Sin texto,
  // respeta la línea/pestaña seleccionada.
  const fuenteProds = (f && f.trim()) ? (allProds || prods) : prods
  const flBase = fuenteProds.filter(p =>
    (!f || (() => {
      // Separar por comas: cada término es una búsqueda; coincide si cumple CUALQUIERA (OR)
      const terminos = f.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)
      if (!terminos.length) return true
      return terminos.some(t => p.nombre?.toLowerCase().includes(t) || p.codigo?.toLowerCase().includes(t))
    })()) &&
    (!fOrigen || p.origenes?.nombre === fOrigen) &&
    (!fCategoria || p.categorias?.nombre === fCategoria) &&
    (!fGenero || generoDe(p) === fGenero) &&
    (!fMarca || (p.marca || '').trim() === fMarca) &&
    // Modo "buscar sin stock": SOLO lo sin stock físico (cantidad<=0 o bajo pedido). Si no, filtro normal de agotados.
    (verSoloSinStock ? ((p.cantidad || 0) <= 0 || p.sin_stock) : (verGenericos || !ocultarAgotados || estaDisponible(p))) &&
    (verOcultos ? true : !p.oculto) &&
    (verGenericos ? p.es_generico : true) &&
    (!verDestacados || p.destacado) &&
    (!verNoWeb || p.mostrar_en_web === false) &&
    (!bvIds || bvIds.has(p.id)) &&
    (!fGrupo || (grupoMap[p.id] || []).includes(Number(fGrupo)))
  )
  // Precios distintos presentes en lo filtrado (para las pastillas)
  const preciosDisp = [...new Set(flBase.map(p => Number(p.precio_venta)).filter(v => !isNaN(v)))].sort((a, b) => a - b)
  // Filtro final: aplica también el precio exacto elegido y, si está activo, solo los observados por IA
  const fl = flBase.filter(p =>
    (!fPrecio || Number(p.precio_venta) === Number(fPrecio)) &&
    (!soloObservados || p.validacion_ia?.estado === 'observado' || p.validacion_ia?.estado === 'error')
  )

  // ── Selección múltiple + ZIP fotos ──
  const [modoSel, setModoSel] = useState(false)
  const [modoNav, setModoNav] = useState(false)
  const [navIdx, setNavIdx] = useState(null) // índice en fl del producto en el visor
  const [sel, setSel] = useState([]) // ids seleccionados
  const [showAcciones, setShowAcciones] = useState(false) // panel de acciones masivas plegable
  const [trabajando, setTrabajando] = useState('')
  const [pideTipo, setPideTipo] = useState(false)
  const fileZipRef = useRef(null)
  // ── Validar registros (IA): progreso (soloObservados se declara arriba, antes del filtro fl) ──
  const [valProgreso, setValProgreso] = useState(null) // {hecho, total, obs, actual, trabajando} o null
  const valCancelRef = useRef(false) // para cancelar la validación a medias

  const toggleSel = (id) => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])
  const selTodos = () => setSel(fl.map(p => p.id))
  const limpiarSel = () => { setSel([]); setShowAcciones(false) }

  // ── Drag-select (pintar al arrastrar, solo desktop en modo selección) ──
  const [arrastrando, setArrastrando] = useState(false)
  const [modoArrastre, setModoArrastre] = useState(true) // true = marcar, false = desmarcar
  const iniciarArrastre = (p) => {
    const yaSel = sel.includes(p.id)
    const marcar = !yaSel
    setModoArrastre(marcar)
    setArrastrando(true)
    setSel(s => marcar ? (s.includes(p.id) ? s : [...s, p.id]) : s.filter(x => x !== p.id))
  }
  const pintarArrastre = (p) => {
    if (!arrastrando) return
    setSel(s => modoArrastre ? (s.includes(p.id) ? s : [...s, p.id]) : s.filter(x => x !== p.id))
  }
  useEffect(() => {
    if (!arrastrando) return
    const fin = () => setArrastrando(false)
    window.addEventListener('mouseup', fin)
    return () => window.removeEventListener('mouseup', fin)
  }, [arrastrando])

  // ── Acciones masivas ──
  const ocultarSel = async (valor) => {
    if (!sel.length) return
    setTrabajando(valor ? 'Ocultando...' : 'Mostrando...')
    try {
      await supabase.from('productos').update({ oculto: valor }).in('id', sel)
      notify(`✅ ${sel.length} ${valor ? 'ocultados' : 'mostrados'}`)
      limpiarSel(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // Habilitar / quitar de la WEB PÚBLICA en bloque (para aprobar productos de consignantes)
  const webSel = async (valor) => {
    if (!sel.length) return
    setTrabajando(valor ? 'Habilitando en web...' : 'Quitando de web...')
    try {
      await supabase.from('productos').update({ mostrar_en_web: valor }).in('id', sel)
      notify(`✅ ${sel.length} ${valor ? 'habilitados en la web' : 'quitados de la web'}`)
      limpiarSel(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }
  // ── Agregar TODOS los seleccionados a un grupo (elegir uno o crear nuevo) ──
  const [pideGrupo, setPideGrupo] = useState(false)
  const agregarSelAGrupo = async (grupoId) => {
    if (!sel.length || !grupoId) return
    setPideGrupo(false); setTrabajando('Agregando al grupo...')
    try {
      // insertar solo los que no estén ya en el grupo
      const existentes = new Set(Object.entries(grupoMap).filter(([pid, gs]) => gs.includes(Number(grupoId))).map(([pid]) => Number(pid)))
      const filas = sel.filter(id => !existentes.has(Number(id))).map(id => ({ grupo_id: Number(grupoId), producto_id: id }))
      if (filas.length) await supabase.from('producto_grupo').insert(filas)
      notify(`✅ ${filas.length} agregados al grupo "${nombreGrupo(Number(grupoId))}"`)
      limpiarSel(); await cargarGrupos(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }
  // ── VALIDAR REGISTROS: la IA revisa foto vs nombre/precio/stock de cada seleccionado ──
  const validarSel = async () => {
    if (!sel.length) return
    const items = prods.filter(p => sel.includes(p.id) && p.foto_url)
    if (!items.length) { notify('Los seleccionados no tienen foto para validar', 'error'); return }
    const sleep = ms => new Promise(res => setTimeout(res, ms))
    valCancelRef.current = false // permite cancelar a medias
    // Empezamos mostrando el nombre del primero, para que NO parezca colgado
    setValProgreso({ hecho: 0, total: items.length, obs: 0, err: 0, actual: items[0]?.nombre || '' })
    let obsCount = 0, errCount = 0
    for (let i = 0; i < items.length; i++) {
      if (valCancelRef.current) break // el usuario canceló
      const p = items[i]
      // Mostrar cuál se está validando AHORA (antes de llamar)
      setValProgreso({ hecho: i, total: items.length, obs: obsCount, err: errCount, actual: p.nombre, trabajando: true })
      const t0 = Date.now()
      try {
        const r = await validarProductoIA(
          { fotoUrl: p.foto_url, nombre: p.nombre, precio_venta: p.precio_venta, cantidad: p.cantidad },
          eid, emp
        )
        // Guardamos qué IA resolvió (reporte) y las variantes detectadas (para "partir en dos")
        const payload = { estado: r.estado, observaciones: r.observaciones, variantes: r.variantes || [], proveedor: r.proveedor || null, validado_at: new Date().toISOString() }
        await supabase.from('productos').update({ validacion_ia: payload }).eq('id', p.id)
        if (r.estado === 'observado') obsCount++
      } catch (e) {
        // No es una observación real: es un error técnico (p.ej. límite de la IA).
        // Se guarda con estado 'error' para que salga en NARANJA con "inténtalo de nuevo".
        await supabase.from('productos').update({
          validacion_ia: { estado: 'error', observaciones: [String(e.message || e)], validado_at: new Date().toISOString() }
        }).eq('id', p.id)
        errCount++
      }
      setValProgreso({ hecho: i + 1, total: items.length, obs: obsCount, err: errCount, actual: p.nombre, trabajando: false })
      // Pausa INTELIGENTE: solo espera si la llamada fue muy rápida (señal de que vamos a saturar).
      // Si la validación ya tardó >6s (porque hubo reintentos o fallback), no espera nada más.
      if (i < items.length - 1 && !valCancelRef.current) {
        const tardó = Date.now() - t0
        const faltaEsperar = Math.max(0, 6000 - tardó) // completa hasta ~6s entre inicios, no 25s fijos
        if (faltaEsperar > 0) await sleep(faltaEsperar)
      }
    }
    const cancelado = valCancelRef.current
    const msgErr = errCount ? ` · ${errCount} no se pudieron validar (reintenta)` : ''
    notify(`${cancelado ? '⏹️ Cancelado: ' : '✅ '}${obsCount + errCount >= 0 ? '' : ''}${valProgreso?.hecho || ''}${cancelado ? ' procesados' : items.length + ' procesados'} · ${obsCount} con observaciones${msgErr}`)
    setValProgreso(null)
    valCancelRef.current = false
    limpiarSel()
    await loadAll()
    if (obsCount > 0) setSoloObservados(true) // muestra directo los observados
  }

  // ── PARTIR EN DOS (variantes) ──
  // El producto observado tiene variantes detectadas por la IA. Se vuelve UNA de ellas y se agregan las demás.
  // Cada variante: foto de color sólido + su nombre. Stock: auto si coincide, manual si no.
  const [dividirProd, setDividirProd] = useState(null)       // producto a dividir
  const [divVariantes, setDivVariantes] = useState([])       // [{nombre, color, stock}]
  const [dividiendo, setDividiendo] = useState(false)
  const [divPreview, setDivPreview] = useState(null)         // [{nombre, imgUrl, caja}] recortes para revisar
  const [divGenPreview, setDivGenPreview] = useState(false)  // generando el preview

  // Intenta sacar nombres de variantes del TEXTO de la observación (para observaciones viejas sin variantes guardadas)
  const variantesDesdeTexto = (p) => {
    const txt = (p.validacion_ia?.observaciones || []).join(' ')
    // Busca patrones tipo "Castaña y Maracuyá", "Castaña, Maracuyá" dentro de paréntesis o después de "sueltas"
    const m = txt.match(/\(([^)]+)\)/) // lo que esté entre paréntesis (ej: "(Castaña y Maracuyá)")
    let candidatos = []
    if (m) candidatos = m[1].split(/,| y | e /i).map(s => s.trim()).filter(s => s && s.length > 1 && !/^\d+$/.test(s))
    // paleta de colores por defecto para rellenar
    const paleta = ['#8B5A2B', '#F2B705', '#C0392B', '#27AE60', '#2980B9', '#8E44AD']
    return candidatos.slice(0, 6).map((nombre, i) => ({ nombre, color: paleta[i % paleta.length] }))
  }

  const abrirDividir = (p) => {
    // 1) variantes guardadas por la IA (ideal). 2) si no hay, sácalas del texto. 3) si tampoco, 2 vacías para llenar a mano.
    let vars = p.validacion_ia?.variantes || []
    if (!vars.length) vars = variantesDesdeTexto(p)
    if (!vars.length) {
      // No se pudo deducir: arranca con 2 variantes vacías para que la dueña ponga los nombres
      vars = [{ nombre: '', color: '#8B5A2B' }, { nombre: '', color: '#F2B705' }]
    }
    const total = Number(p.cantidad) || 0
    const n = vars.length
    const base = n === total ? 1 : Math.floor(total / n)
    const resto = total - base * n
    setDivVariantes(vars.map((v, i) => ({
      nombre: v.nombre || '',
      color: v.color || '#cccccc',
      stock: String(base + (i === 0 ? resto : 0))
    })))
    setDivPreview(null) // arranca sin preview
    setDividirProd(p)
  }

  // Genera una imagen de color sólido con el nombre de la variante (data URL → blob)
  const imagenColorNombre = (nombre, color) => new Promise((resolve) => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 600
    const ctx = c.getContext('2d')
    ctx.fillStyle = color || '#cccccc'; ctx.fillRect(0, 0, 600, 600)
    // texto legible: blanco o negro según qué contraste mejor
    const hex = (color || '#cccccc').replace('#', '')
    const r = parseInt(hex.substr(0, 2), 16) || 200, g = parseInt(hex.substr(2, 2), 16) || 200, b = parseInt(hex.substr(4, 2), 16) || 200
    const lum = (0.299 * r + 0.587 * g + 0.114 * b)
    ctx.fillStyle = lum > 140 ? '#222' : '#fff'
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    let fs = 56; ctx.font = `bold ${fs}px Arial, sans-serif`
    const palabras = String(nombre || '').split(' ')
    // ajustar a varias líneas si es largo
    const lineas = []; let linea = ''
    for (const w of palabras) {
      const prueba = (linea ? linea + ' ' : '') + w
      if (ctx.measureText(prueba).width > 520 && linea) { lineas.push(linea); linea = w } else linea = prueba
    }
    if (linea) lineas.push(linea)
    const alturaTotal = lineas.length * (fs + 10)
    let y = 300 - alturaTotal / 2 + fs / 2
    for (const l of lineas) { ctx.fillText(l, 300, y); y += fs + 10 }
    c.toBlob(b2 => resolve(b2), 'image/jpeg', 0.92)
  })

  // Recorta un blob (x,y,w,h en %) de una url → data URL local (para preview, sin subir)
  const recorteADataUrl = async (fotoUrl, caja) => {
    const blob = await recortarImagen(fotoUrl, caja)
    return await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob) })
  }

  // Verifica que una imagen (dataURL) NO esté casi toda negra/vacía (muestrea varios píxeles)
  const recorteTieneContenido = (dataUrl) => new Promise(resolve => {
    const im = new Image()
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height
        const ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0)
        let claros = 0, n = 0
        const pts = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7], [0.5, 0.2], [0.5, 0.8]]
        for (const [fx, fy] of pts) {
          const d = ctx.getImageData(Math.floor(im.width * fx), Math.floor(im.height * fy), 1, 1).data
          n++; if (d[0] + d[1] + d[2] > 40) claros++ // no es negro puro
        }
        resolve(claros >= Math.ceil(n / 2)) // al menos la mitad de los puntos con color
      } catch (e) { resolve(true) } // si no se puede medir, no bloquear
    }
    im.onerror = () => resolve(false)
    im.src = dataUrl
  })

  // PASO 1: generar el PREVIEW (ubica con IA + recorta localmente, NO guarda nada)
  const generarPreviewDividir = async () => {
    if (!dividirProd) return
    const fotoOriginal = dividirProd.foto_url
    if (!fotoOriginal) { notify('Este producto no tiene foto para recortar', 'error'); return }
    setDivGenPreview(true)
    try {
      let cajas = {}
      try {
        const r = await ubicarVariantesIA(fotoOriginal, divVariantes.map(v => v.nombre), eid, emp)
        ;(r.productos || []).forEach((p, k) => {
          const nom = (p.nombre || '').toLowerCase()
          let idx = divVariantes.findIndex(v => v.nombre.toLowerCase().includes(nom) || (nom && nom.includes(v.nombre.toLowerCase())))
          if (idx < 0) idx = k // por orden si no empareja por nombre
          if (cajas[idx] === undefined) cajas[idx] = p
        })
      } catch (e) { notify('La IA no pudo ubicar; se usará la foto completa', 'info') }

      // Una caja sirve solo si es razonable (dentro de la foto y con tamaño suficiente para no salir negra)
      const cajaValida = (c) => c && c.w >= 8 && c.h >= 8 && c.x >= 0 && c.y >= 0 && (c.x + c.w) <= 101 && (c.y + c.h) <= 101
      // ¿Las cajas de la IA son usables? (todas válidas y no todas idénticas)
      const arr = divVariantes.map((_, i) => cajas[i])
      const todasValidas = arr.every(cajaValida)
      const todasIguales = arr.length > 1 && arr.every(c => c && arr[0] && c.x === arr[0].x && c.w === arr[0].w)
      // Si la IA falló con las cajas, repartir la foto en columnas iguales (respaldo automático)
      if (!todasValidas || todasIguales) {
        const n = divVariantes.length
        for (let i = 0; i < n; i++) cajas[i] = { x: (100 / n) * i, y: 0, w: 100 / n, h: 100 }
      }

      const prev = []
      for (let i = 0; i < divVariantes.length; i++) {
        let imgUrl = fotoOriginal, recortada = false
        if (cajaValida(cajas[i])) {
          try {
            const rec = await recorteADataUrl(fotoOriginal, cajas[i])
            if (await recorteTieneContenido(rec)) { imgUrl = rec; recortada = true }
          } catch (e) { /* cae a foto completa */ }
        }
        prev.push({ nombre: divVariantes[i].nombre, imgUrl, caja: recortada ? cajas[i] : null, recortada })
      }
      setDivPreview(prev)
    } catch (e) { notify('Error al generar vista previa: ' + e.message, 'error') }
    setDivGenPreview(false)
  }

  // PASO 2: confirmar — sube los recortes del preview y crea los productos
  const confirmarDividir = async () => {
    if (!dividirProd || !divPreview) return
    const total = Number(dividirProd.cantidad) || 0
    const suma = divVariantes.reduce((s, v) => s + (parseInt(v.stock) || 0), 0)
    if (suma !== total) {
      if (!confirm(`El stock repartido (${suma}) no coincide con el total (${total}). ¿Continuar igual?`)) return
    }
    setDividiendo(true)
    try {
      const fotoOriginal = dividirProd.foto_url
      const nombreBase = dividirProd.nombre

      // Sube la foto de una variante: recorte del preview si lo hay; si no, la foto original completa
      const subirFotoDe = async (i, codigo) => {
        const pv = divPreview[i]
        if (pv?.recortada && pv.caja) {
          try {
            const blob = await recortarImagen(fotoOriginal, pv.caja)
            const comp = await comprimirImagen(new File([blob], 'v.jpg', { type: 'image/jpeg' }), 800)
            return await subirFoto(comp, codigo + '_rec_' + Date.now())
          } catch (e) { /* cae a original */ }
        }
        return fotoOriginal
      }

      const v0 = divVariantes[0]
      const url0 = await subirFotoDe(0, dividirProd.codigo)
      await supabase.from('productos').update({
        nombre: nombreBase + ' - ' + v0.nombre, cantidad: parseInt(v0.stock) || 0,
        foto_url: url0, color: colorOficial(cols, v0.nombre), validacion_ia: null
      }).eq('id', dividirProd.id)

      // Cada variante nueva con código único (reintenta si otro tomó el número).
      // Antes el insert no revisaba error: si chocaba, la variante se perdía en silencio.
      for (let i = 1; i < divVariantes.length; i++) {
        const v = divVariantes[i]
        const codTentativo = await siguienteCodigo(eid)   // reservado: nadie más lo recibe
        const url = await subirFotoDe(i, codTentativo)
        const { data: nueva, error: eV } = await crearProductoConCodigoUnico({
          linea_id: dividirProd.linea_id, categoria_id: dividirProd.categoria_id || null,
          origen_id: dividirProd.origen_id || null, codigo: codTentativo, nombre: nombreBase + ' - ' + v.nombre,
          precio_costo: dividirProd.precio_costo || 0, precio_venta: dividirProd.precio_venta,
          cantidad: parseInt(v.stock) || 0, color: colorOficial(cols, v.nombre), foto_url: url,
          marca: dividirProd.marca || null, mostrar_en_web: dividirProd.mostrar_en_web, activo: true
        }, eid)
        if (eV) throw new Error('Variante "' + v.nombre + '": ' + eV.message)
        if (!nueva) throw new Error('Variante "' + v.nombre + '" no se guardó')
      }
      notify(`✅ Dividido en ${divVariantes.length} variantes`)
      setDividirProd(null); setDivVariantes([]); setDivPreview(null)
      await loadAll()
    } catch (e) { notify('Error al dividir: ' + e.message, 'error') }
    setDividiendo(false)
  }

  // Marcar/desmarcar "destacado" en bloque (para la sección destacados de la web)
  const destacarSel = async (valor) => {
    if (!sel.length) return
    setTrabajando(valor ? 'Destacando...' : 'Quitando destacado...')
    try {
      await supabase.from('productos').update({ destacado: valor }).in('id', sel)
      notify(`✅ ${sel.length} ${valor ? 'destacados' : 'quitados de destacados'}`)
      limpiarSel(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }
  const eliminarSel = async () => {
    if (!sel.length) return
    if (!confirm(`¿Eliminar ${sel.length} productos? Esta acción no se puede deshacer.`)) return
    if (!confirm('Confirma de nuevo: se eliminarán definitivamente.')) return
    setTrabajando('Eliminando...')
    try {
      await supabase.from('productos').update({ activo: false }).in('id', sel)
      notify(`✅ ${sel.length} eliminados`)
      limpiarSel(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // ── Cambiar origen masivo ──
  const [pideOrigen, setPideOrigen] = useState(false)
  const [nuevoOrigen, setNuevoOrigen] = useState('')
  const cambiarOrigen = async () => {
    if (!nuevoOrigen) { notify('Elige un origen', 'error'); return }
    const oNom = (oris || []).find(o => o.id === parseInt(nuevoOrigen))?.nombre || ''
    if (!confirm(`¿Mover ${sel.length} productos al origen "${oNom}"?`)) return
    setPideOrigen(false); setTrabajando('Cambiando origen...')
    try {
      await supabase.from('productos').update({ origen_id: parseInt(nuevoOrigen) }).in('id', sel)
      notify(`✅ ${sel.length} movidos a ${oNom}`)
      limpiarSel(); setNuevoOrigen(''); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // ── Cambiar precio de venta masivo ──
  const [pidePrecio, setPidePrecio] = useState(false)
  const [nuevoPrecio, setNuevoPrecio] = useState('')
  const cambiarPrecioMasivo = async () => {
    const precio = parseFloat(nuevoPrecio)
    if (isNaN(precio) || precio < 0) { notify('Ingresa un precio válido', 'error'); return }
    if (!confirm(`¿Cambiar el precio de venta de ${sel.length} producto(s) a S/${precio.toFixed(2)}?`)) return
    setPidePrecio(false); setTrabajando('Actualizando precios...')
    try {
      await supabase.from('productos').update({ precio_venta: precio }).in('id', sel)
      notify(`✅ ${sel.length} producto(s) a S/${precio.toFixed(2)}`)
      limpiarSel(); setNuevoPrecio(''); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // ── Cambiar categoría masivo (recalcula el nombre con la misma regla del registro) ──
  const [pideCat, setPideCat] = useState(false)
  const [nuevaCat, setNuevaCat] = useState('')
  const [catSrch, setCatSrch] = useState('')
  const _parseArrC = (v) => { if (!v) return []; try { return typeof v === 'string' ? JSON.parse(v) : (Array.isArray(v) ? v : []) } catch { return [] } }
  // Arma el nombre igual que RegistrarScreen: [origen si la línea lo incluye] + categoría + color + atributos.
  // catOverride: usa otra categoría; atrsOverride: usa otros atributos (ej. talla cambiada).
  const armarNombre = (prod, catOverride, atrsOverride, colorOverride) => {
    const linAct2 = (lineas || []).find(l => l.id === prod.linea_id)
    const origenAct = (oris || []).find(o => o.id === prod.origen_id)
    const cat = catOverride || (cats || []).find(c => c.id === prod.categoria_id)
    const color = colorOverride !== undefined ? colorOverride : prod.color
    const pts = []
    if (linAct2?.incluir_origen_nombre && origenAct?.nombre) pts.push(origenAct.nombre)
    pts.push(cat?.nombre || '')
    if (color && color !== 'Estándar') pts.push(color)
    const atrs = atrsOverride || (typeof prod.atributos === 'string' ? (() => { try { return JSON.parse(prod.atributos) } catch { return {} } })() : (prod.atributos || {}))
    Object.values(atrs).forEach(v => { if (v && v !== 'Sin Género') pts.push(v) })
    return pts.filter(Boolean).join(' ')
  }
  const cambiarCategoria = async () => {
    if (!nuevaCat) { notify('Elige una categoría', 'error'); return }
    const cat = (cats || []).find(c => c.id === parseInt(nuevaCat))
    if (!cat) { notify('Categoría no encontrada', 'error'); return }
    if (!confirm(`¿Cambiar ${sel.length} producto(s) a la categoría "${cat.nombre}"? El nombre de cada uno se actualizará.`)) return
    setPideCat(false); setTrabajando('Cambiando categoría...')
    try {
      // Recalcula y actualiza producto por producto (el nombre depende de cada uno)
      const elegidos = (allProds || prods).filter(p => sel.includes(p.id))
      for (const p of elegidos) {
        const nuevoNombre = armarNombre(p, cat)
        await supabase.from('productos').update({ categoria_id: cat.id, nombre: nuevoNombre || p.nombre }).eq('id', p.id)
      }
      notify(`✅ ${sel.length} producto(s) ahora en "${cat.nombre}"`)
      limpiarSel(); setNuevaCat(''); setCatSrch(''); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // ── Cambiar talla masivo (botones comunes; recalcula el nombre con la talla nueva) ──
  const [pideTalla, setPideTalla] = useState(false)
  const TALLAS_COMUNES = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
  const cambiarTalla = async (talla) => {
    if (!talla) { notify('Elige una talla', 'error'); return }
    if (!confirm(`¿Cambiar la talla de ${sel.length} producto(s) a "${talla}"? El nombre de cada uno se actualizará.`)) return
    setPideTalla(false); setTrabajando('Cambiando talla...')
    try {
      const elegidos = (allProds || prods).filter(p => sel.includes(p.id))
      for (const p of elegidos) {
        const atrs = typeof p.atributos === 'string' ? (() => { try { return JSON.parse(p.atributos) } catch { return {} } })() : (p.atributos || {})
        const nuevosAtrs = { ...atrs, talla }
        const nuevoNombre = armarNombre(p, null, nuevosAtrs)
        await supabase.from('productos').update({ atributos: nuevosAtrs, nombre: nuevoNombre || p.nombre }).eq('id', p.id)
      }
      notify(`✅ ${sel.length} producto(s) ahora talla "${talla}"`)
      limpiarSel(); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // ── Cambiar color masivo (recalcula el nombre con el color nuevo) ──
  const [pideColor, setPideColor] = useState(false)
  const [nuevoColor, setNuevoColor] = useState('')
  const [colorSrch, setColorSrch] = useState('')
  // Colores disponibles: de la tabla colores + los que ya usan los productos
  const coloresDisp = [...new Set([
    ...(cols || []).map(c => c.nombre),
    ...prods.map(p => p.color),
  ].filter(Boolean))].sort()
  const cambiarColor = async (color) => {
    if (!color) { notify('Elige un color', 'error'); return }
    if (!confirm(`¿Cambiar el color de ${sel.length} producto(s) a "${color}"? El nombre de cada uno se actualizará.`)) return
    setPideColor(false); setTrabajando('Cambiando color...')
    try {
      const elegidos = (allProds || prods).filter(p => sel.includes(p.id))
      for (const p of elegidos) {
        const nuevoNombre = armarNombre(p, null, null, color)
        await supabase.from('productos').update({ color, nombre: nuevoNombre || p.nombre }).eq('id', p.id)
      }
      notify(`✅ ${sel.length} producto(s) ahora color "${color}"`)
      limpiarSel(); setNuevoColor(''); setColorSrch(''); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  // ── Modo navegación (visor) ──
  const navProd = navIdx != null ? fl[navIdx] : null
  const abrirNav = (p) => { if (p.es_catalogo) { setCatAbierto(p); return } const i = fl.findIndex(x => x.id === p.id); setNavIdx(i >= 0 ? i : 0) }
  const cerrarNav = () => { setNavIdx(null); setNavGruposOpen(false) }
  const editarDesdeNav = () => {
    if (!navProd) return
    if (setRetorno) setRetorno('catalogo')
    setEditP(navProd); cerrarNav(); setScr('registrar')
  }
  // Destacar/quitar destacado el producto del visor, sin cerrar el visor
  const toggleDestacadoNav = async () => {
    if (!navProd) return
    const nuevo = !navProd.destacado
    try {
      await supabase.from('productos').update({ destacado: nuevo }).eq('id', navProd.id)
      notify(nuevo ? '⭐ Destacado' : '☆ Quitado de destacados')
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
  }

  // Dibuja el código en una franja blanca inferior (para lectura por IA/OCR)
  const fotoConCodigo = (fotoUrl, codigo) => new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight
        const franja = Math.max(70, Math.round(h * 0.15)) // 15% del alto, mínimo 70px
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h + franja
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(img, 0, 0, w, h)
        // texto del código, centrado en la franja
        const texto = 'COD: ' + codigo
        let fontSize = Math.round(franja * 0.55)
        ctx.fillStyle = '#000000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.font = `bold ${fontSize}px Arial, sans-serif`
        // reducir si no cabe a lo ancho
        while (ctx.measureText(texto).width > w * 0.92 && fontSize > 12) {
          fontSize -= 2; ctx.font = `bold ${fontSize}px Arial, sans-serif`
        }
        ctx.fillText(texto, w / 2, h + franja / 2)
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob null')), 'image/jpeg', 0.9)
      } catch (e) { reject(e) }
    }
    img.onerror = () => reject(new Error('no se pudo cargar la imagen'))
    img.src = fotoUrl
  })

  const descargarZip = async (conCodigo) => {
    if (!window.JSZip) { notify('No cargó JSZip, recarga la página', 'error'); return }
    setPideTipo(false)
    const elegidos = fl.filter(p => sel.includes(p.id) && p.foto_url)
    const sinFoto = sel.length - elegidos.length
    if (!elegidos.length) { notify('Ninguno de los seleccionados tiene foto', 'error'); return }
    setTrabajando('Generando ZIP...')
    let fallidas = 0
    try {
      const zip = new window.JSZip()
      for (let i = 0; i < elegidos.length; i++) {
        const p = elegidos[i]
        setTrabajando(`Procesando ${i + 1}/${elegidos.length}...`)
        try {
          if (conCodigo) {
            const blob = await fotoConCodigo(p.foto_url, p.codigo)
            zip.file(`${p.codigo}.jpg`, blob)
          } else {
            const resp = await fetch(p.foto_url)
            const blob = await resp.blob()
            zip.file(`${p.codigo}.jpg`, blob)
          }
        } catch (e) { fallidas++ }
      }
      setTrabajando('Comprimiendo...')
      const contenido = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(contenido)
      const a = document.createElement('a')
      const sufijo = conCodigo ? '_con_codigo' : ''
      a.href = url; a.download = `fotos${sufijo}_${(linAct?.nombre || 'catalogo')}_${new Date().toISOString().split('T')[0]}.zip`
      a.click(); URL.revokeObjectURL(url)
      let msg = `✅ ${elegidos.length - fallidas} fotos`
      if (fallidas > 0) msg += `, ${fallidas} fallaron`
      if (sinFoto > 0) msg += `, ${sinFoto} sin foto`
      notify(msg)
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setTrabajando('')
  }

  const subirZip = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = '' // permitir resubir el mismo
    if (!file) return
    if (!window.JSZip) { notify('No cargó JSZip, recarga la página', 'error'); return }
    setTrabajando('Leyendo ZIP...')
    try {
      const zip = await window.JSZip.loadAsync(file)
      const archivos = Object.values(zip.files).filter(f => !f.dir && /\.(jpe?g|png|webp)$/i.test(f.name))
      if (!archivos.length) { notify('El ZIP no tiene imágenes jpg/png/webp', 'error'); setTrabajando(''); return }
      let ok = 0, noEnc = 0
      const noEncontrados = []
      for (let i = 0; i < archivos.length; i++) {
        const f2 = archivos[i]
        setTrabajando(`Subiendo ${i + 1}/${archivos.length}...`)
        // código = nombre sin carpeta ni extensión
        const base = f2.name.split('/').pop()
        const codigo = base.replace(/\.(jpe?g|png|webp)$/i, '').trim()
        const prod = prods.find(p => String(p.codigo) === codigo)
        if (!prod) { noEnc++; noEncontrados.push(codigo); continue }
        try {
          const blob = await f2.async('blob')
          const comprimida = await comprimirImagen(new File([blob], base, { type: blob.type || 'image/jpeg' }))
          const url = await subirFoto(comprimida, prod.codigo + '_' + Date.now())
          // marcar todas las anteriores como no principal, insertar nueva como principal
          await supabase.from('fotos_producto').update({ es_principal: false }).eq('producto_id', prod.id)
          await supabase.from('fotos_producto').insert({ producto_id: prod.id, url, es_principal: true, orden: 0, tipo: 'editada' })
          await supabase.from('productos').update({ foto_url: url }).eq('id', prod.id)
          ok++
        } catch (er) { noEnc++; noEncontrados.push(codigo + '(error)') }
      }
      setTrabajando('')
      let msg = `✅ ${ok} fotos subidas como principal`
      if (noEnc > 0) msg += `. ${noEnc} no procesados: ${noEncontrados.slice(0, 8).join(', ')}${noEncontrados.length > 8 ? '...' : ''}`
      notify(msg)
      await loadAll()
    } catch (er) { notify('Error al leer ZIP: ' + er.message, 'error'); setTrabajando('') }
  }

  const eliminar = async (p) => {
    const { data: v } = await supabase.from('ventas').select('id').eq('producto_id', p.id).limit(1)
    if (v?.length > 0) { notify('No se puede eliminar, tiene ventas', 'error'); return }
    if (!confirm('¿Eliminar ' + p.nombre + '?')) return
    await supabase.from('productos').update({ activo: false }).eq('id', p.id)
    notify('Eliminado'); await loadAll()
  }

  // Excel con fotos (original + principal + demás) y todos los campos, de lo filtrado
  const [genXlsFotos, setGenXlsFotos] = useState('')
  const [menuRep, setMenuRep] = useState(false)
  const exportarExcelFotos = async (formato) => {
    setMenuRep(false)
    if (!fl.length) { notify('No hay productos en la vista', 'error'); return }
    if (fl.length > 300 && !window.confirm('Son ' + fl.length + ' productos: el Excel saldrá pesado y puede tardar. ¿Continuar? (Puedes filtrar antes para sacar menos)')) return
    setGenXlsFotos('0%')
    try {
      const prog = (h, t) => setGenXlsFotos(Math.round(h * 100 / t) + '%')
      const r = formato === 'pdf'
        ? await (await import('../pdfCatalogoFotos')).generarPdfCatalogoFotos(fl, oris, emp?.nombre, prog)
        : await (await import('../excelCatalogoFotos')).generarExcelCatalogoFotos(fl, oris, emp?.nombre, prog)
      if (!r.ok) notify(r.error, 'error')
      else notify('✅ ' + (formato === 'pdf' ? 'PDF' : 'Excel') + ' generado: ' + r.items + ' productos, ' + r.fotos + ' fotos' + (r.recortadas ? ' (en PDF van hasta 4 fotos por prenda)' : ''))
    } catch (e) { notify('Error: ' + (e.message || e), 'error') }
    setGenXlsFotos('')
  }

  const exportar = () => {
    exportCSV(fl, 'catalogo_' + new Date().toISOString().split('T')[0], [
      { k: 'codigo', l: 'Código' }, { k: 'nombre', l: 'Nombre' },
      { k: r => r.lineas?.nombre || '', l: 'Línea' }, { k: r => r.categorias?.nombre || '', l: 'Categoría' },
      { k: r => r.origenes?.nombre || '', l: 'Origen' }, { k: 'color', l: 'Color' },
      { k: 'precio_costo', l: 'Precio Costo' }, { k: 'precio_venta', l: 'Precio Venta' },
      { k: 'cantidad', l: 'Stock' }, { k: 'observacion', l: 'Observación' },
      { k: r => new Date(r.created_at).toLocaleDateString('es-PE'), l: 'Fecha Registro' }
    ]); notify('Exportado')
  }

  return (
    <div>
      {viewerProd && <PhotoViewerModal prod={viewerProd} emp={emp} notify={notify} loadAll={loadAll} onClose={() => setViewerProd(null)} />}
      {catAbierto && <CatalogoVisor producto={catAbierto} color={G.gold}
        onCerrar={() => setCatAbierto(null)}
        onMarcar={agregarMarcaCarrito} onQuitar={() => {}} enCarrito={() => false}
        modoAdmin={true} />}

      {/* Visor de SOLO VER fotos del carrito (foto principal, con flechas) */}
      {fotoCarrito !== null && carItems[fotoCarrito] && (() => {
        const it = carItems[fotoCarrito]
        const prodF = (allProds || prods || []).find(p => p.id === it.producto_id || p.codigo === it.codigo)
        const foto = prodF?.foto_url || null
        const irA = (d) => { const n = fotoCarrito + d; if (n >= 0 && n < carItems.length) setFotoCarrito(n) }
        return (
          <div onClick={() => setFotoCarrito(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: 700 }}>{fotoCarrito + 1} / {carItems.length}</span>
                <button onClick={() => setFotoCarrito(null)} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, width: 34, height: 34, color: '#fff', fontSize: 18, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ width: '100%', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 280 }}>
                <button onClick={() => irA(-1)} disabled={fotoCarrito === 0} style={{ position: 'absolute', left: 0, background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 24, width: 42, height: 42, color: '#fff', fontSize: 22, cursor: fotoCarrito === 0 ? 'default' : 'pointer', opacity: fotoCarrito === 0 ? 0.3 : 1, zIndex: 2 }}>‹</button>
                {foto
                  ? <img src={foto} alt={it.nombre} style={{ maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: 12 }} />
                  : <div style={{ width: 220, height: 220, background: 'rgba(255,255,255,0.1)', borderRadius: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}><span style={{ fontSize: 48, opacity: 0.4 }}>📦</span><span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>Sin foto</span></div>}
                <button onClick={() => irA(1)} disabled={fotoCarrito === carItems.length - 1} style={{ position: 'absolute', right: 0, background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 24, width: 42, height: 42, color: '#fff', fontSize: 22, cursor: fotoCarrito === carItems.length - 1 ? 'default' : 'pointer', opacity: fotoCarrito === carItems.length - 1 ? 0.3 : 1, zIndex: 2 }}>›</button>
              </div>
              <div style={{ marginTop: 14, textAlign: 'center' }}>
                <p style={{ color: '#fff', fontSize: 16, fontWeight: 700, margin: 0 }}>{it.nombre}</p>
                <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, margin: '2px 0 0' }}>{it.codigo} • S/{it.precio_unit}</p>
              </div>
            </div>
          </div>
        )
      })()}
      <div style={{ position: 'sticky', top: 0, zIndex: 40 }}>
      <div style={{ background: G.gold, padding: '16px 16px 12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <div>
            <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 10, margin: 0 }}>{emp?.nombre}</p>
            <h1 style={{ color: '#fff', fontSize: 18, fontWeight: 800, margin: 0 }}>📦 Catálogo</h1>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button onClick={() => setCarOpen(true)} style={{ background: carritos.length ? '#059669' : 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(() => { const ca = carritos.find(c => c.id === carActivo); const nom = ca ? (ca.clientes?.nombre || ca.nombre || 'Carrito') : null; return carritos.length ? (nom ? '🛒 ⭐ ' + nom + (carritos.length > 1 ? ' (' + carritos.length + ')' : '') : '🛒 Carritos (' + carritos.length + ')') : '🛒 Carritos' })()}</button>
            <button onClick={() => { setVrOpen(true); setVrMas(false) }} style={{ background: '#fff', border: 'none', borderRadius: 8, padding: '6px 10px', color: G.gold, fontSize: 11, fontWeight: 800, cursor: 'pointer' }}>⚡ Venta rápida</button>
            <button onClick={ciclarVista} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{vistaIcono} {vistaLabel}</button>
            <button onClick={() => { setModoNav(n => !n); setModoSel(false); limpiarSel() }} style={{ background: modoNav ? '#fff' : 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: modoNav ? G.gold : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{modoNav ? '✕ Salir' : '👁️ Ver'}</button>
            <button onClick={() => { setModoSel(m => !m); setModoNav(false); limpiarSel() }} style={{ background: modoSel ? '#fff' : 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: modoSel ? G.gold : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{modoSel ? '✕ Cancelar' : '☑️ Sel'}</button>
            <button onClick={() => fileZipRef.current?.click()} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, cursor: 'pointer' }}>📤 ZIP</button>
            <button onClick={async () => { await loadAll(); notify('🔄 Actualizado') }} title="Volver a cargar productos y líneas" style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, cursor: 'pointer' }}>🔄 Actualizar</button>
            <button onClick={() => setVerOriginal(v => !v)} title="Mostrar la primera foto subida (sin editar) de cada producto" style={{ background: verOriginal ? '#fff' : 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: verOriginal ? G.gold : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>📷 Original {verOriginal ? 'ON' : 'OFF'}</button>
            <button onClick={exportar} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, cursor: 'pointer' }}>📥</button>
            <div style={{ position: 'relative' }}>
              <button onClick={() => setMenuRep(m => !m)} disabled={!!genXlsFotos} title="Reporte de los productos en pantalla con imagen original, principal y las demás, más todos los campos" style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, fontWeight: 700, cursor: genXlsFotos ? 'default' : 'pointer' }}>{genXlsFotos ? '⏳ ' + genXlsFotos : '📊 Reporte fotos ▾'}</button>
              {menuRep && !genXlsFotos && (
                <div style={{ position: 'absolute', right: 0, top: '110%', zIndex: 50, background: '#fff', borderRadius: 8, boxShadow: '0 4px 14px rgba(0,0,0,.2)', overflow: 'hidden', minWidth: 120 }}>
                  <button onClick={() => exportarExcelFotos('excel')} style={{ display: 'block', width: '100%', padding: '10px 14px', border: 'none', background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, textAlign: 'left', cursor: 'pointer' }}>📗 Excel</button>
                  <button onClick={() => exportarExcelFotos('pdf')} style={{ display: 'block', width: '100%', padding: '10px 14px', border: 'none', borderTop: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, textAlign: 'left', cursor: 'pointer' }}>📕 PDF</button>
                </div>
              )}
            </div>
            <button onClick={logout} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '6px 10px', color: '#fff', fontSize: 11, cursor: 'pointer' }}>Salir</button>
          </div>
          <input ref={fileZipRef} type="file" accept=".zip" onChange={subirZip} style={{ display: 'none' }} />
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input value={f} onChange={e => setF(e.target.value)} placeholder="Filtrar por nombre, código..."
            style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: 'none', fontSize: 14, background: 'rgba(255,255,255,0.9)', boxSizing: 'border-box' }} />
          <button onClick={() => { setBvOpen(true); setBvFoto(null); setBvCands(null) }} title="Busca Etiqueta" style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#fff', color: G.gold, fontSize: 16, cursor: 'pointer', fontWeight: 700 }}>🏷️</button>
        </div>
        {bvLabel && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(255,255,255,0.9)', borderRadius: 8, padding: '6px 12px', marginTop: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: G.goldDk }}>{bvLabel}</span>
            <button onClick={limpiarBV} style={{ background: 'none', border: 'none', color: G.err, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>✕ Quitar</button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {origenesDisp.length > 0 && (
            <select value={fOrigen} onChange={e => setFOrigen(e.target.value)}
              style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: 'none', fontSize: 14, background: 'rgba(255,255,255,0.9)', boxSizing: 'border-box', color: G.text }}>
              <option value="">📋 Origen: todos</option>
              {origenesDisp.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
          {categoriasDisp.length > 0 && (
            <select value={fCategoria} onChange={e => setFCategoria(e.target.value)}
              style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: 'none', fontSize: 14, background: fCategoria ? '#fff' : 'rgba(255,255,255,0.9)', boxSizing: 'border-box', color: G.text }}>
              <option value="">🏷️ Categoría: todas</option>
              {categoriasDisp.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          {marcasDisp.length > 0 && (
            <select value={fMarca} onChange={e => setFMarca(e.target.value)}
              style={{ padding: '10px 12px', borderRadius: 10, border: 'none', fontSize: 14, background: fMarca ? '#fff' : 'rgba(255,255,255,0.9)', boxSizing: 'border-box', color: G.text, whiteSpace: 'nowrap' }}>
              <option value="">™️ Marca: todas</option>
              {marcasDisp.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          )}
          {generosDisp.length > 0 && (
            <select value={fGenero} onChange={e => setFGenero(e.target.value)}
              style={{ padding: '10px 12px', borderRadius: 10, border: 'none', fontSize: 14, background: fGenero ? '#fff' : 'rgba(255,255,255,0.9)', boxSizing: 'border-box', color: G.text, whiteSpace: 'nowrap' }}>
              <option value="">👤 Todos</option>
              {generosDisp.map(g => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
          <button onClick={() => setOcultarAgotados(v => !v)} style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: ocultarAgotados ? '#fff' : 'rgba(255,255,255,0.2)', color: ocultarAgotados ? G.gold : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{ocultarAgotados ? '✓ Sin agotados' : 'Ver agotados'}</button>
          <button onClick={() => setVerOcultos(v => !v)} style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: verOcultos ? '#374151' : 'rgba(255,255,255,0.2)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{verOcultos ? '👁️‍🗨️ Viendo ocultos' : 'Ver ocultos'}</button>
          <button onClick={() => setVerGenericos(v => !v)} style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: verGenericos ? '#fff' : 'rgba(255,255,255,0.2)', color: verGenericos ? G.gold : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{verGenericos ? '⚡ Solo genéricos' : 'Genéricos'}</button>
          <button onClick={() => setVerDestacados(v => !v)} style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: verDestacados ? '#fff' : 'rgba(255,255,255,0.2)', color: verDestacados ? G.gold : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{verDestacados ? '⭐ Solo destacados' : '⭐ Destacados'}</button>
          <button onClick={() => setVerNoWeb(v => !v)} title="Productos que NO están publicados en la web (para revisar)" style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: verNoWeb ? '#fff' : 'rgba(255,255,255,0.2)', color: verNoWeb ? '#dc2626' : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{verNoWeb ? '🚫 Solo sin publicar' : '🚫 Sin publicar'}</button>
          <button onClick={() => setSoloObservados(v => !v)} style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: soloObservados ? '#7c3aed' : 'rgba(255,255,255,0.2)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{soloObservados ? '🔍 Solo observados' : '🔍 Observados'}</button>
          <select value={fGrupo} onChange={e => {
            if (e.target.value === '__nuevo') { const n = prompt('Nombre del nuevo grupo:'); if (n) crearGrupo(n); return }
            setFGrupo(e.target.value)
          }} style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: fGrupo ? '#fff' : 'rgba(255,255,255,0.2)', color: fGrupo ? G.goldDk : '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
            <option value="" style={{ color: '#333', background: '#fff' }}>🏷️ Grupos</option>
            {grupos.map(g => <option key={g.id} value={g.id} style={{ color: '#333', background: '#fff' }}>{g.nombre} ({Object.values(grupoMap).filter(a => a.includes(g.id)).length})</option>)}
            <option value="__nuevo" style={{ color: G.goldDk, background: '#fff' }}>➕ Crear grupo…</option>
          </select>
        </div>
      </div>
      <div style={{ background: '#fff' }}>
        <LineSel lineas={lineas} linAct={linAct} setLinAct={setLinAct} />
      </div>
      </div>
      {fGrupo && (
        <div style={{ margin: '6px 12px 0', padding: '8px 12px', background: G.goldLt, borderRadius: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: G.goldDk }}>🏷️ {nombreGrupo(Number(fGrupo))} · {fl.length}</span>
          <div style={{ flex: 1 }} />
          {modoSel && sel.length > 0 && <button onClick={async () => { for (const id of sel) await supabase.from('producto_grupo').delete().eq('grupo_id', Number(fGrupo)).eq('producto_id', id); limpiarSel(); await cargarGrupos(); notify('Quitados del grupo') }} style={{ padding: '5px 10px', borderRadius: 7, border: 'none', background: '#F59E0B', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Quitar selección del grupo ({sel.length})</button>}
          <button onClick={() => vaciarGrupo(Number(fGrupo))} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Vaciar</button>
          <button onClick={() => eliminarGrupo(Number(fGrupo))} style={{ padding: '5px 10px', borderRadius: 7, border: 'none', background: '#FEE2E2', color: '#B91C1C', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Eliminar grupo</button>
        </div>
      )}
      <div style={{ padding: '4px 12px 0', fontSize: 12, color: G.muted, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{fl.length} productos</span>
        {modoSel && <span style={{ display: 'flex', gap: 8 }}><button onClick={selTodos} style={{ background: 'none', border: 'none', color: G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Todos</button><button onClick={limpiarSel} style={{ background: 'none', border: 'none', color: G.err, fontSize: 12, cursor: 'pointer' }}>Ninguno</button></span>}
      </div>
      {/* Pastillas de precios: filtra por precio exacto (según lo ya filtrado) */}
      {preciosDisp.length > 0 && (
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '6px 12px 2px' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: G.muted, alignSelf: 'center', whiteSpace: 'nowrap' }}>Precio:</span>
          {fPrecio && <button onClick={() => setFPrecio('')} style={{ padding: '5px 12px', borderRadius: 16, border: '1px solid ' + G.border, background: '#fff', color: G.err, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>✕ Todos</button>}
          {preciosDisp.map(pr => (
            <button key={pr} onClick={() => setFPrecio(String(pr) === String(fPrecio) ? '' : pr)}
              style={{ padding: '5px 12px', borderRadius: 16, border: '1px solid ' + (String(pr) === String(fPrecio) ? G.gold : G.border), background: String(pr) === String(fPrecio) ? G.gold : '#fff', color: String(pr) === String(fPrecio) ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
              S/{pr}
            </button>
          ))}
        </div>
      )}
      {verSoloSinStock && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: G.goldSf, border: '1px solid ' + G.gold, borderRadius: 10, padding: '8px 12px', margin: '8px 12px' }}>
          <span style={{ fontSize: 12, color: G.goldDk, fontWeight: 700 }}>🔍 Mostrando productos sin stock (agotados y bajo pedido)</span>
          <button onClick={() => setVerSoloSinStock(false)} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>✕ Salir</button>
        </div>
      )}
      {fl.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 40, color: G.muted }}>
          <p style={{ fontSize: 40 }}>📦</p><p>No hay productos</p>
          {!verSoloSinStock && (
            <button onClick={() => setVerSoloSinStock(true)} style={{ marginTop: 12, padding: '10px 24px', borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.gold, fontSize: 14, fontWeight: 700, cursor: 'pointer', display: 'block', marginLeft: 'auto', marginRight: 'auto' }}>🔍 Buscar sin stock</button>
          )}
          <button onClick={() => setScr('registrar')} style={{ marginTop: 12, padding: '10px 24px', borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>➕ Registrar</button>
        </div>
      ) : (
        vista === 'lista' ? (
          <div style={{ padding: '8px 12px 16px' }}>
            {fl.map(p => (
              <div key={p.id}
                onMouseDown={() => { if (modoSel) iniciarArrastre(p) }}
                onMouseEnter={() => { if (modoSel) pintarArrastre(p) }}
                onClick={() => modoSel ? null : modoNav ? abrirNav(p) : abrirProd(p)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fff', borderRadius: 10, padding: 8, marginBottom: 6, border: modoSel && sel.includes(p.id) ? '2px solid ' + G.gold : '1px solid ' + G.border, opacity: p.oculto ? 0.5 : 1, cursor: 'pointer', userSelect: modoSel ? 'none' : 'auto' }}>
                {modoSel && <div style={{ flexShrink: 0, width: 24, height: 24, borderRadius: 12, background: sel.includes(p.id) ? G.gold : '#eee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 13, fontWeight: 800 }}>{sel.includes(p.id) ? '✓' : ''}</div>}
                {p.foto_url ? <img src={fotoDe(p)} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} /> : <div style={{ width: 48, height: 48, background: G.goldLt, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><span style={{ fontSize: 18, opacity: 0.3 }}>📦</span></div>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 12, fontWeight: 600, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nombre}{p.oculto ? ' 👁️‍🗨️' : ''}</p>
                  <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{p.codigo} • Stock: {p.cantidad}{p.color ? ' • ' + p.color : ''}{p.multidiseno ? ' • 🎨 Multidiseño' : ''}</p>
                </div>
                <span style={{ fontSize: 14, fontWeight: 800, color: G.gold, flexShrink: 0 }}>S/{p.precio_venta}</span>
              </div>
            ))}
          </div>
        ) : (
        <div style={{ padding: '8px 12px 16px', display: 'grid', gridTemplateColumns: vista === 'pequeno' ? '1fr 1fr 1fr' : '1fr 1fr', gap: 8 }}>
          {fl.map(p => (
            <div key={p.id} style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 6px rgba(0,0,0,0.08)', border: modoSel && sel.includes(p.id) ? '2px solid ' + G.gold : '1px solid ' + G.border, opacity: p.oculto ? 0.5 : 1, userSelect: modoSel ? 'none' : 'auto' }}>
              <div
                onMouseDown={() => { if (modoSel) iniciarArrastre(p) }}
                onMouseEnter={() => { if (modoSel) pintarArrastre(p) }}
                onClick={() => modoSel ? null : modoNav ? abrirNav(p) : abrirProd(p)}
                style={{ cursor: 'pointer', position: 'relative' }}>
                {modoSel && <div style={{ position: 'absolute', top: 6, left: 6, zIndex: 2, width: 26, height: 26, borderRadius: 13, background: sel.includes(p.id) ? G.gold : 'rgba(255,255,255,0.85)', border: '2px solid ' + (sel.includes(p.id) ? G.gold : '#fff'), display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 14, fontWeight: 800 }}>{sel.includes(p.id) ? '✓' : ''}</div>}
                {p.oculto && <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 2, background: '#374151', color: '#fff', fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 6 }}>👁️‍🗨️ Oculto</div>}
                {p.validacion_ia?.estado === 'observado' && !p.oculto && <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 2, background: '#dc2626', color: '#fff', fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 6 }}>⚠️ Observado</div>}
                {p.validacion_ia?.estado === 'error' && !p.oculto && <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 2, background: '#f59e0b', color: '#fff', fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 6 }}>⏳ Sin validar</div>}
                {p.validacion_ia?.estado === 'ok' && !p.oculto && <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 2, background: '#059669', color: '#fff', fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 6 }}>✓ Revisado</div>}
                {!p.validacion_ia && !p.oculto && p.foto_url && <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 2, background: 'rgba(107,114,128,0.85)', color: '#fff', fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 6 }}>○ Sin revisar</div>}
                {(grupoMap[p.id] || []).length > 0 && <div style={{ position: 'absolute', top: 6, left: 6, zIndex: 2, background: G.gold, color: '#fff', fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 6 }}>🏷️ {(grupoMap[p.id] || []).length === 1 ? nombreGrupo(grupoMap[p.id][0]).slice(0, 10) : (grupoMap[p.id] || []).length + ' grupos'}</div>}
                {p.foto_url
                  ? <img src={fotoDe(p)} alt="" style={{ width: '100%', height: vista === 'pequeno' ? 120 : 180, objectFit: 'contain', background: '#faf7f8' }} />
                  : <div style={{ width: '100%', height: vista === 'pequeno' ? 120 : 180, background: G.goldLt, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 36, opacity: 0.3 }}>📦</span></div>
                }
                <div style={{ position: 'absolute', bottom: 4, right: 4, background: 'rgba(0,0,0,0.45)', borderRadius: 6, padding: '2px 6px', fontSize: 9, color: '#fff', pointerEvents: 'none' }}>{modoSel ? 'Tocar' : modoNav ? '👁️ Abrir' : '👁 Ver'}</div>
              </div>
              <div style={{ padding: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                  <span style={{ fontSize: 9, background: G.goldSf, color: G.goldDk, padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>{p.codigo}</span>
                  <span style={{ fontSize: 12, fontWeight: 800, color: G.gold }}>S/{p.precio_venta}</span>
                </div>
                <p style={{ fontSize: 11, fontWeight: 600, margin: '3px 0 1px', color: G.text, lineHeight: 1.2 }}>{p.nombre}</p>
                {p.multidiseno && <span style={{ display: 'inline-block', fontSize: 9, background: '#F3E8FF', color: '#6B21A8', padding: '1px 6px', borderRadius: 4, fontWeight: 700 }}>🎨 Multidiseño ×{p.cantidad}</span>}
                <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Stock: {p.cantidad} {p.color ? '• ' + p.color : ''}</p>
                {vista !== 'pequeno' && p.secciones?.nombre && <p style={{ fontSize: 8, color: G.goldDk, margin: '1px 0 0', fontWeight: 600 }}>🗂️ {p.secciones.nombre}</p>}
                {p.validacion_ia?.estado === 'observado' && (p.validacion_ia.observaciones || []).length > 0 && (
                  <div style={{ marginTop: 4, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '4px 6px' }}>
                    {(p.validacion_ia.observaciones || []).map((o, i) => (
                      <p key={i} style={{ fontSize: 9, color: '#b91c1c', margin: i ? '2px 0 0' : 0, lineHeight: 1.25 }}>• {o}</p>
                    ))}
                    {/* Botón partir: aparece si la IA guardó variantes, o si la observación habla de variantes sueltas */}
                    {((p.validacion_ia.variantes || []).length > 1 ||
                      /variante|sueltas|pack|separado/i.test((p.validacion_ia.observaciones || []).join(' '))) && (
                      <button onClick={(e) => { e.stopPropagation(); abrirDividir(p) }} style={{ marginTop: 5, width: '100%', padding: '5px', borderRadius: 6, border: 'none', background: '#7c3aed', color: '#fff', fontSize: 10, fontWeight: 800, cursor: 'pointer' }}>
                        ✂️ Aceptar y dividir
                      </button>
                    )}
                  </div>
                )}
                {p.validacion_ia?.estado === 'error' && (
                  <div style={{ marginTop: 4, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '4px 6px' }}>
                    <p style={{ fontSize: 9, color: '#b45309', margin: 0, lineHeight: 1.25, fontWeight: 700 }}>⏳ No se pudo validar · inténtalo de nuevo</p>
                    <p style={{ fontSize: 8, color: '#92400e', margin: '2px 0 0', lineHeight: 1.2, opacity: 0.8 }}>La IA estaba ocupada o llegó al límite. Vuelve a validarlo en un momento.</p>
                    {(p.validacion_ia.observaciones || [])[0] && (
                      <p style={{ fontSize: 7, color: '#92400e', margin: '2px 0 0', lineHeight: 1.15, opacity: 0.55, wordBreak: 'break-word' }}>{String((p.validacion_ia.observaciones || [])[0]).slice(0, 180)}</p>
                    )}
                  </div>
                )}
                {vista === 'pequeno' ? (
                <div style={{ display: 'flex', gap: 3, marginTop: 5 }}>
                  <button onClick={() => { setEditP(p); setScr('registrar') }} style={{ flex: 1, padding: 4, borderRadius: 5, border: '1px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>Editar</button>
                  <button onClick={() => agregarAlCarrito(p)} disabled={!estaDisponible(p)} style={{ flex: 1, padding: 4, borderRadius: 5, border: 'none', background: estaDisponible(p) ? '#059669' : '#ccc', color: '#fff', fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>🛒 Vender</button>
                </div>
                ) : (
                <div style={{ display: 'flex', gap: 3, marginTop: 5 }}>
                  <button onClick={() => { setEditP(p); setScr('registrar') }} style={{ flex: 1, padding: 4, borderRadius: 5, border: '1px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>Editar</button>
                  <button onClick={() => agregarAlCarrito(p)} disabled={!estaDisponible(p)} style={{ flex: 1, padding: 4, borderRadius: 5, border: 'none', background: estaDisponible(p) ? '#059669' : '#ccc', color: '#fff', fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>🛒 Vender</button>
                  {p.foto_url && <button onClick={() => downloadPhoto(p.foto_url, p.codigo)} style={{ padding: 4, borderRadius: 5, border: '1px solid ' + G.border, background: 'transparent', color: G.gold, fontSize: 9, cursor: 'pointer' }}>📥</button>}
                  <button onClick={() => eliminar(p)} style={{ padding: 4, borderRadius: 5, border: '1px solid #eee', background: 'transparent', color: G.err, fontSize: 9, cursor: 'pointer' }}>🗑</button>
                </div>
                )}
              </div>
            </div>
          ))}
        </div>
        )
      )}

      {/* Barra flotante de acciones masivas — aparece siempre que haya seleccionados
          (venga del modo selección o de haber marcado dentro del visor y pulsar Volver) */}
      {sel.length > 0 && !navProd && (
        <div style={{ position: 'fixed', bottom: isMobile ? 92 : 0, left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: isMobile ? 480 : '100%', background: '#fff', borderTop: '1px solid ' + G.border, borderBottom: isMobile ? '1px solid ' + G.border : 'none', padding: 12, boxShadow: '0 -2px 12px rgba(0,0,0,0.18)', zIndex: 110 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, margin: showAcciones ? '0 0 8px' : 0, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: G.text }}>{sel.length} seleccionados</p>
              <button onClick={limpiarSel} style={{ background: 'none', border: 'none', color: G.err, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>✕ Quitar</button>
            </div>
            <button onClick={() => setShowAcciones(v => !v)} style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>
              {showAcciones ? '▼ Cerrar acciones' : '⚙️ Acciones ▲'}
            </button>
          </div>
          {showAcciones && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, maxHeight: '60vh', overflowY: 'auto', marginTop: 4 }}>
            <button onClick={() => { setNuevoPrecio(''); setPidePrecio(true) }} style={{ padding: 11, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer', gridColumn: '1 / -1' }}>💲 Cambiar precio de venta</button>
            <button onClick={() => { setNuevaCat(''); setCatSrch(''); setPideCat(true) }} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🏷️ Cambiar categoría</button>
            <button onClick={() => setPideTalla(true)} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>📏 Cambiar talla</button>
            <button onClick={() => { setNuevoColor(''); setColorSrch(''); setPideColor(true) }} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🎨 Cambiar color</button>
            <button onClick={() => { setNuevoOrigen(''); setPideOrigen(true) }} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>📋 Cambiar origen</button>
            <button onClick={() => setPideTipo(true)} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>📦 Descargar ZIP</button>
            <button onClick={() => destacarSel(true)} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: G.goldLt, color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>⭐ Destacar</button>
            <button onClick={() => destacarSel(false)} style={{ padding: 11, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>☆ Quitar destacado</button>
            <button onClick={() => ocultarSel(true)} style={{ padding: 11, borderRadius: 10, border: 'none', background: '#374151', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>👁️‍🗨️ Ocultar</button>
            <button onClick={() => ocultarSel(false)} style={{ padding: 11, borderRadius: 10, border: 'none', background: G.ok, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>👁️ Mostrar</button>
            {valProgreso ? (
              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, alignItems: 'stretch' }}>
                <div style={{ flex: 1, padding: '9px 12px', borderRadius: 10, background: '#ede9fe', border: '1px solid #ddd6fe', color: '#5b21b6', fontSize: 12, fontWeight: 700, display: 'flex', flexDirection: 'column', justifyContent: 'center', minWidth: 0 }}>
                  <span>🔍 Validando {valProgreso.hecho}/{valProgreso.total}{valProgreso.trabajando ? ' · analizando…' : ''}</span>
                  {valProgreso.actual && <span style={{ fontSize: 10, fontWeight: 500, opacity: 0.8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{valProgreso.actual}</span>}
                </div>
                <button onClick={() => { valCancelRef.current = true }} style={{ padding: '9px 14px', borderRadius: 10, border: 'none', background: G.err, color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>⏹️ Parar</button>
              </div>
            ) : (
              <button onClick={validarSel} style={{ padding: 11, borderRadius: 10, border: 'none', background: '#7c3aed', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', gridColumn: '1 / -1' }}>🔍 Validar registros</button>
            )}
            <button onClick={() => webSel(true)} style={{ padding: 11, borderRadius: 10, border: 'none', background: '#1f7ae0', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🌐 Habilitar web</button>
            <button onClick={() => webSel(false)} style={{ padding: 11, borderRadius: 10, border: '1px solid #1f7ae0', background: '#fff', color: '#1f7ae0', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🚫 Quitar de web</button>
            <button onClick={() => setPideGrupo(true)} style={{ padding: 11, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer', gridColumn: '1 / -1' }}>🏷️ Agregar los {sel.length} a un grupo</button>
            <button onClick={eliminarSel} style={{ padding: 11, borderRadius: 10, border: 'none', background: G.err, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', gridColumn: '1 / -1' }}>🗑️ Eliminar</button>
          </div>
          )}
        </div>
      )}

      {/* Visor de navegación */}
      {navProd && (
        <div onClick={cerrarNav} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 380, maxHeight: '92vh', overflow: 'auto' }}>
            <div style={{ background: G.gold, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
              <p style={{ color: '#fff', fontSize: 14, fontWeight: 800, margin: 0 }}>{navIdx + 1} / {fl.length}{sel.length ? '  ·  ✓ ' + sel.length + ' elegida' + (sel.length !== 1 ? 's' : '') : ''}</p>
              <button onClick={cerrarNav} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ padding: 16 }}>
              <div onClick={() => toggleSel(navProd.id)} style={{ position: 'relative', cursor: 'pointer' }}>
                {navProd.foto_url
                  ? <ZoomImg src={fotoDe(navProd)} onTap={() => toggleSel(navProd.id)} style={{ width: '100%', height: 340, borderRadius: 12, background: G.goldLt, outline: sel.includes(navProd.id) ? '4px solid #059669' : 'none', outlineOffset: -4 }} />
                  : <div style={{ width: '100%', height: 340, background: G.goldLt, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', outline: sel.includes(navProd.id) ? '4px solid #059669' : 'none', outlineOffset: -4 }}><span style={{ fontSize: 48, opacity: 0.3 }}>📦</span></div>}
                <div style={{ position: 'absolute', top: 10, left: 10, width: 32, height: 32, borderRadius: 16, background: sel.includes(navProd.id) ? '#059669' : 'rgba(255,255,255,0.85)', border: '2px solid ' + (sel.includes(navProd.id) ? '#059669' : '#ccc'), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, color: '#fff', fontWeight: 900 }}>{sel.includes(navProd.id) ? '✓' : ''}</div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                <span style={{ fontSize: 11, background: G.goldSf, color: G.goldDk, padding: '3px 8px', borderRadius: 5, fontWeight: 700 }}>{navProd.codigo}</span>
                <span style={{ fontSize: 18, fontWeight: 900, color: G.gold }}>S/{navProd.precio_venta}</span>
              </div>
              <p style={{ fontSize: 15, fontWeight: 700, margin: '6px 0 2px', color: G.text }}>{navProd.nombre}{navProd.oculto ? ' 👁️‍🗨️' : ''}</p>
              <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Stock: {navProd.cantidad}{navProd.color ? ' • ' + navProd.color : ''}{navProd.atributos?.talla ? ' • T:' + navProd.atributos.talla : ''}</p>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button onClick={() => { setNavGruposOpen(false); setNavIdx(i => Math.max(0, i - 1)) }} disabled={navIdx === 0} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: navIdx === 0 ? '#f5f5f5' : '#fff', color: navIdx === 0 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: navIdx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
                <button onClick={() => { setNavGruposOpen(false); setNavIdx(i => Math.min(fl.length - 1, i + 1)) }} disabled={navIdx >= fl.length - 1} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: navIdx >= fl.length - 1 ? '#f5f5f5' : '#fff', color: navIdx >= fl.length - 1 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: navIdx >= fl.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
              </div>
              <button onClick={async () => { if (!estaDisponible(navProd)) { notify('Sin stock', 'error'); return } await agregarAlCarrito(navProd); cerrarNav(); notify('🛒 Agregado al carrito'); }}
                disabled={!estaDisponible(navProd)}
                style={{ width: '100%', padding: 14, marginTop: 10, borderRadius: 10, border: 'none', background: !estaDisponible(navProd) ? '#ccc' : G.ok, color: '#fff', fontSize: 15, fontWeight: 800, cursor: !estaDisponible(navProd) ? 'default' : 'pointer' }}>
                🛒 {!estaDisponible(navProd) ? 'Sin stock' : 'Vender (agregar al carrito)'}
              </button>
              <button onClick={() => toggleSel(navProd.id)} style={{ width: '100%', padding: 13, marginTop: 8, borderRadius: 10, border: '2px solid ' + (sel.includes(navProd.id) ? '#059669' : G.gold), background: sel.includes(navProd.id) ? '#059669' : '#fff', color: sel.includes(navProd.id) ? '#fff' : G.goldDk, fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>{sel.includes(navProd.id) ? '✓ Seleccionada (tocar para quitar)' : '☑️ Seleccionar'}</button>
              <button onClick={toggleDestacadoNav} style={{ width: '100%', padding: 13, marginTop: 8, borderRadius: 10, border: '2px solid ' + G.gold, background: navProd.destacado ? G.gold : '#fff', color: navProd.destacado ? '#fff' : G.goldDk, fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>{navProd.destacado ? '⭐ Destacado (tocar para quitar)' : '☆ Marcar como destacado'}</button>
              {sel.length > 0 && (
                <button onClick={cerrarNav} style={{ width: '100%', padding: 13, marginTop: 8, borderRadius: 10, border: 'none', background: G.goldDk, color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>↩️ Volver con {sel.length} seleccionado(s) →</button>
              )}
              <button onClick={editarDesdeNav} style={{ width: '100%', padding: 13, marginTop: 8, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>✏️ Editar en catálogo</button>

              {/* Grupos internos (solo admin) */}
              <button onClick={() => setNavGruposOpen(o => !o)} style={{ width: '100%', padding: 13, marginTop: 8, borderRadius: 10, border: '1px solid ' + G.gold, background: (grupoMap[navProd.id] || []).length ? G.goldLt : '#fff', color: G.goldDk, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                🏷️ Grupos{(grupoMap[navProd.id] || []).length ? ' (' + (grupoMap[navProd.id] || []).length + ')' : ''} {navGruposOpen ? '▲' : '▼'}
              </button>
              {navGruposOpen && (
                <div style={{ marginTop: 6, border: '1px solid ' + G.border, borderRadius: 10, padding: 8, maxHeight: 180, overflowY: 'auto' }}>
                  {grupos.length === 0 && <p style={{ fontSize: 12, color: G.muted, textAlign: 'center', margin: '6px 0' }}>Aún no hay grupos</p>}
                  {grupos.map(g => {
                    const dentro = (grupoMap[navProd.id] || []).includes(g.id)
                    return (
                      <button key={g.id} onClick={() => toggleProductoGrupo(navProd.id, g.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', marginBottom: 4, borderRadius: 8, border: '1px solid ' + (dentro ? G.gold : G.border), background: dentro ? G.goldLt : '#fff', color: G.text, fontSize: 13, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
                        <span style={{ fontSize: 15 }}>{dentro ? '✅' : '⬜'}</span> {g.nombre}
                      </button>
                    )
                  })}
                  <button onClick={async () => { const n = prompt('Nombre del nuevo grupo:'); if (n) { const g = await crearGrupo(n); if (g) await toggleProductoGrupo(navProd.id, g.id) } }} style={{ width: '100%', padding: '9px 10px', marginTop: 2, borderRadius: 8, border: '1px dashed ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>➕ Nuevo grupo y agregar aquí</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: búsqueda visual */}
      {bvOpen && (
        <div onClick={() => { setBvOpen(false); setBvFoto(null); setBvCands(null) }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 165, padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: bvCands ? 560 : 360, maxHeight: '92vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>🏷️ Busca Etiqueta</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 14px' }}>Toma o pega la foto de la prenda sin etiqueta y encuentra su código.</p>

            {/* Resultados: galería de candidatos ordenados por parecido */}
            {bvCands ? (
              <>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                  {bvFoto && <img src={bvFoto.preview} alt="" style={{ width: 70, height: 70, objectFit: 'cover', borderRadius: 10, border: '2px solid ' + G.gold }} />}
                  <div><p style={{ fontSize: 13, fontWeight: 800, margin: 0, color: G.text }}>Tu foto</p><p style={{ fontSize: 11, color: G.muted, margin: 0 }}>Toca una foto para comparar lado a lado. Copia el código del que es.</p></div>
                </div>
                {(() => {
                  const bvCandsView = bvCands.filter(p => !bvSoloStock || Number(p.cantidad) > 0)
                  return (<>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: G.text, cursor: 'pointer', marginBottom: 10 }}>
                      <input type="checkbox" checked={bvSoloStock} onChange={e => setBvSoloStock(e.target.checked)} style={{ width: 16, height: 16, cursor: 'pointer', accentColor: G.gold }} />
                      Solo con stock {bvSoloStock && bvCands.length !== bvCandsView.length ? '(' + bvCandsView.length + ' de ' + bvCands.length + ')' : ''}
                    </label>
                    {bvCandsView.length === 0 ? <p style={{ textAlign: 'center', color: G.muted, fontSize: 13, padding: 20 }}>Sin resultados</p> : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                        {bvCandsView.map((p, i) => (
                          <div key={p.id} style={{ border: '1px solid ' + G.border, borderRadius: 10, overflow: 'hidden', background: '#fff', position: 'relative' }}>
                            {p._sim != null && <span style={{ position: 'absolute', top: 6, left: 6, background: 'rgba(0,0,0,.65)', color: '#fff', fontSize: 11, fontWeight: 800, padding: '2px 7px', borderRadius: 10 }}>{p._sim}%</span>}
                            <img src={p.foto_url} alt="" onClick={() => setBvVisor(i)} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', background: G.goldLt, cursor: 'pointer' }} />
                            <div style={{ padding: 8 }}>
                              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nombre}</p>
                              <p style={{ fontSize: 10, color: Number(p.cantidad) > 0 ? G.muted : '#c00', margin: '0 0 3px' }}>Stock: {p.cantidad}</p>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'space-between' }}>
                                <span style={{ fontSize: 18, fontWeight: 900, color: G.gold }}>{p.codigo}</span>
                                <button onClick={() => copiarCodigo(p.codigo)} style={{ padding: '5px 8px', borderRadius: 7, border: 'none', background: G.goldLt, color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>📋</button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>)
                })()}
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button onClick={() => setBvCands(null)} style={{ flex: 1, padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: G.goldLt, color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🧠 Cambiar modelo</button>
                  <button onClick={() => { setBvCands(null); setBvFoto(null) }} style={{ flex: 1, padding: 11, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🔄 Otra foto</button>
                </div>
              </>
            ) : bvFoto ? (
              <>
                <img src={bvFoto.preview} alt="" style={{ width: '100%', height: 200, objectFit: 'contain', borderRadius: 10, background: G.goldLt, marginBottom: 12 }} />
                {bvPerfiles.length > 0 && (
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ fontSize: 11, fontWeight: 700, color: G.text, display: 'block', marginBottom: 4 }}>🧠 Modelo de búsqueda</label>
                    <select value={bvPerfil} onChange={e => cambiarBvPerfil(e.target.value)} disabled={bvBusy}
                      style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, fontWeight: 600, color: '#333', background: '#fff' }}>
                      {bvPerfiles.map(p => <option key={p.id} value={p.id} style={{ color: '#333', background: '#fff' }}>{p.label}</option>)}
                    </select>
                    <p style={{ fontSize: 10, color: G.muted, margin: '4px 0 0' }}>Si no sale, cambia de modelo y busca de nuevo.</p>
                  </div>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: G.text, cursor: 'pointer', marginBottom: 12 }}>
                  <input type="checkbox" checked={bvSoloStock} onChange={e => setBvSoloStock(e.target.checked)} style={{ width: 16, height: 16, cursor: 'pointer', accentColor: G.gold }} />
                  Solo productos con stock
                </label>
                <button onClick={buscarEtiqueta} disabled={bvBusy} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>{bvBusy ? '⏳ Buscando...' : '🔍 Buscar código'}</button>
                <button onClick={() => setBvFoto(null)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Otra foto</button>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => bvGalRef.current?.click()} style={{ flex: 1, padding: 16, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>🖼️ Galería</button>
                  <button onClick={() => bvCamRef.current?.click()} style={{ flex: 1, padding: 16, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>📷 Cámara</button>
                </div>
                <p style={{ fontSize: 11, color: G.muted, textAlign: 'center', margin: '10px 0 0' }}>o pega una imagen con Ctrl+V</p>
              </>
            )}
            <input ref={bvGalRef} type="file" accept="image/*" onChange={e => { const f2 = e.target.files?.[0]; if (f2) recibirFotoBV(f2); e.target.value = '' }} style={{ display: 'none' }} />
            <input ref={bvCamRef} type="file" accept="image/*" capture="environment" onChange={e => { const f2 = e.target.files?.[0]; if (f2) recibirFotoBV(f2); e.target.value = '' }} style={{ display: 'none' }} />
            <button onClick={() => { setBvOpen(false); setBvFoto(null); setBvCands(null) }} style={{ width: '100%', padding: 10, marginTop: 12, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Visor DOBLE PANTALLA de Busca Etiqueta: tu foto (izq) vs candidato (der) */}
      {bvVisor != null && bvCands && (() => {
        const vista = bvCands.filter(p => !bvSoloStock || Number(p.cantidad) > 0)
        const p = vista[bvVisor]
        if (!p) return null
        return (
          <div onClick={() => setBvVisor(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 180, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto' }}>
              <div style={{ background: G.gold, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '16px 16px 0 0' }}>
                <p style={{ color: '#fff', fontSize: 14, fontWeight: 800, margin: 0 }}>{bvVisor + 1} / {vista.length}{p._sim != null ? '  ·  ' + p._sim + '% parecido' : ''}</p>
                <button onClick={() => setBvVisor(null)} style={{ background: 'rgba(255,255,255,.25)', border: 'none', color: '#fff', width: 30, height: 30, borderRadius: 15, fontSize: 18, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ padding: 16 }}>
                <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
                  <div style={{ flex: 1, textAlign: 'center' }}>
                    <p style={{ fontSize: 11, fontWeight: 800, margin: '0 0 6px', color: G.gold }}>📸 TU FOTO</p>
                    {bvFoto ? <img src={bvFoto.preview} alt="" style={{ width: '100%', height: 260, objectFit: 'contain', borderRadius: 12, background: G.goldLt, border: '2px solid ' + G.gold }} /> : <div style={{ height: 260, background: G.goldLt, borderRadius: 12 }} />}
                  </div>
                  <div style={{ flex: 1, textAlign: 'center' }}>
                    <p style={{ fontSize: 11, fontWeight: 800, margin: '0 0 6px', color: G.text }}>🏷️ ALTERNATIVA</p>
                    {p.foto_url ? <img src={p.foto_url} alt="" style={{ width: '100%', height: 260, objectFit: 'contain', borderRadius: 12, background: G.goldLt, border: '2px solid ' + G.border }} /> : <div style={{ height: 260, background: G.goldLt, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 40, opacity: .3 }}>📦</span></div>}
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                  <span style={{ fontSize: 20, fontWeight: 900, color: G.gold }}>{p.codigo}</span>
                  <button onClick={() => copiarCodigo(p.codigo)} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>📋 Copiar código</button>
                </div>
                <p style={{ fontSize: 14, fontWeight: 700, margin: '6px 0 2px', color: G.text }}>{p.nombre}</p>
                <p style={{ fontSize: 12, color: Number(p.cantidad) > 0 ? G.muted : '#c00', margin: 0 }}>Stock: {p.cantidad}{p.color ? ' • ' + p.color : ''}</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button onClick={() => setBvVisor(i => Math.max(0, i - 1))} disabled={bvVisor === 0} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: bvVisor === 0 ? '#f5f5f5' : '#fff', color: bvVisor === 0 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: bvVisor === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
                  <button onClick={() => setBvVisor(i => Math.min(vista.length - 1, i + 1))} disabled={bvVisor >= vista.length - 1} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: bvVisor >= vista.length - 1 ? '#f5f5f5' : '#fff', color: bvVisor >= vista.length - 1 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: bvVisor >= vista.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Panel de carritos */}
      {carOpen && (
        <div onClick={() => setCarOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 170, padding: 12 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 460, maxHeight: '94vh', overflow: 'auto' }}>
            <div style={{ background: '#059669', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, zIndex: 2 }}>
              <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>🛒 Carritos de venta</p>
              <button onClick={() => setCarOpen(false)} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ padding: 14 }}>
              {/* Pestañas de carritos */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                {carritos.map(c => (
                  <div key={c.id} style={{ display: 'flex', alignItems: 'stretch', borderRadius: 10, overflow: 'hidden', border: '1px solid ' + (carActivo === c.id ? '#059669' : G.border) }}>
                    <button onClick={() => setCarActivo(c.id)} style={{ padding: '7px 10px', border: 'none', background: carActivo === c.id ? '#059669' : '#fff', color: carActivo === c.id ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                      {carActivo === c.id ? '⭐ ' : ''}{c.clientes?.nombre || c.nombre || 'Carrito'}
                    </button>
                    <button onClick={(e) => descartarCarritoTab(c, e)} title="Descartar este carrito" style={{ padding: '0 8px', border: 'none', borderLeft: '1px solid ' + (carActivo === c.id ? 'rgba(255,255,255,0.4)' : G.border), background: carActivo === c.id ? '#059669' : '#fff', color: carActivo === c.id ? '#fff' : G.err, fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>✕</button>
                  </div>
                ))}
                <button onClick={nuevoCarrito} style={{ padding: '7px 12px', borderRadius: 10, border: '1px dashed ' + G.gold, background: '#fff', color: G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>+ Nuevo</button>
                {carritos.length > 1 && <button onClick={limpiarCarritosVacios} title="Eliminar todos los carritos sin prendas" style={{ padding: '7px 12px', borderRadius: 10, border: '1px solid ' + G.border, background: '#FEF2F2', color: G.err, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🧹 Limpiar vacíos</button>}
              </div>

              {!carActivo ? (
                <div style={{ textAlign: 'center', padding: 30, color: G.muted }}>
                  <p style={{ fontSize: 36 }}>🛒</p>
                  <p>No hay carritos abiertos.</p>
                  <button onClick={nuevoCarrito} style={{ marginTop: 8, padding: '10px 20px', borderRadius: 8, border: 'none', background: '#059669', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Abrir carrito</button>
                </div>
              ) : (
                <>
                  {/* Cliente del carrito */}
                  <label style={{ fontSize: 11, color: G.muted }}>Cliente de este carrito</label>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                    <select value={carritos.find(c => c.id === carActivo)?.cliente_id || ''} onChange={e => cambiarClienteCarrito(carActivo, e.target.value)} style={{ flex: 1, padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', boxSizing: 'border-box' }}>
                      <option value="">— Sin cliente —</option>
                      {carClientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    </select>
                    <button onClick={nuevoClienteRapido} style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>+ Nuevo</button>
                  </div>

                  {/* Items */}
                  {carItems.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: 24, color: G.muted, fontSize: 13 }}>Carrito vacío. Agrega prendas desde el catálogo con el botón 🛒</div>
                  ) : carItems.map((it, idx) => (
                    <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid ' + G.border }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p onClick={() => setFotoCarrito(idx)} style={{ fontSize: 12, fontWeight: 600, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: G.gold, textDecoration: 'underline', cursor: 'pointer' }}>{it.nombre}</p>
                        <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{it.codigo}{it.producto_id && vendidosReciente.has(it.producto_id) ? <span title="Este producto ya tiene una venta reciente (últimas 48h). Revisa que no sea duplicado." style={{ color: '#B91C1C', fontWeight: 700, marginLeft: 6 }}>⚠️ ya vendido</span> : ''}</p>
                      </div>
                      <CartNumInput value={it.cantidad} width={44} align="center" min={0} onCommit={val => setItemCant(it, val)} />
                      <span style={{ fontSize: 11, color: G.muted }}>×</span>
                      <CartNumInput value={it.precio_unit} width={56} align="right" onCommit={val => setItemPrecio(it, val)} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: G.gold, width: 52, textAlign: 'right' }}>S/{(it.precio_unit * it.cantidad).toFixed(0)}</span>
                      <button onClick={() => quitarItem(it)} style={{ padding: '4px 7px', borderRadius: 6, border: 'none', background: '#FEE2E2', color: G.err, fontSize: 11, cursor: 'pointer' }}>✕</button>
                    </div>
                  ))}

                  {/* Total + acciones */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '14px 0' }}>
                    <span style={{ fontSize: 13, color: G.muted }}>{carItems.length} prendas</span>
                    <span style={{ fontSize: 22, fontWeight: 900, color: '#059669' }}>Total: S/{totalCarrito.toFixed(2)}</span>
                  </div>
                  {/* Método + fecha en la misma ventana: un solo paso para liquidar */}
                  {carItems.length > 0 && <>
                  <label style={{ fontSize: 11, color: G.muted }}>Método de pago</label>
                  <select value={liqMetodo} onChange={e => setLiqMetodo(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 14, background: '#fff', marginBottom: 10, boxSizing: 'border-box' }}>
                    <option value="Efectivo">💵 Efectivo</option><option value="Yape">📱 Yape</option><option value="Plin">📱 Plin</option><option value="Transferencia">🏦 Transferencia</option><option value="Por Pagar">⏳ Por Pagar (fiado)</option><option value="Varios">✂️ Varios (dividir pago)</option>
                  </select>
                  {liqMetodo === 'Varios' && (() => {
                    const asignado = liqPagos.reduce((s, p) => s + (parseFloat(p.monto) || 0), 0)
                    const falta = +(totalCarrito - asignado).toFixed(2)
                    const ok = Math.abs(falta) < 0.01
                    return (
                      <div style={{ background: '#F9FAFB', border: '1px solid ' + G.border, borderRadius: 10, padding: 10, marginBottom: 10 }}>
                        {liqPagos.map((p, i) => (
                          <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                            <select value={p.medio} onChange={e => setLiqPagos(a => a.map((x, j) => j === i ? { ...x, medio: e.target.value } : x))} style={{ flex: 1, padding: '8px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 12, background: '#fff' }}>
                              {MEDIOS_PAGO.map(m => <option key={m} value={m}>{m === 'Por Pagar' ? '⏳ Por Pagar' : m}</option>)}
                            </select>
                            <input type="number" inputMode="decimal" placeholder="S/" value={p.monto} onChange={e => setLiqPagos(a => a.map((x, j) => j === i ? { ...x, monto: e.target.value } : x))} style={{ width: 90, padding: '8px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 12, boxSizing: 'border-box' }} />
                            {liqPagos.length > 1 && <button onClick={() => setLiqPagos(a => a.filter((_, j) => j !== i))} style={{ padding: '0 10px', borderRadius: 7, border: 'none', background: '#FEE2E2', color: '#B91C1C', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>✕</button>}
                          </div>
                        ))}
                        {falta > 0.009 && <button onClick={() => setLiqPagos(a => [...a, { medio: 'Efectivo', monto: falta.toFixed(2) }])} style={{ width: '100%', padding: 8, borderRadius: 7, border: '1px dashed ' + G.border, background: '#fff', color: G.muted, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>+ Agregar medio (falta S/{falta.toFixed(2)})</button>}
                        <div style={{ textAlign: 'center', fontSize: 12, fontWeight: 800, color: ok ? '#059669' : (falta < 0 ? '#B91C1C' : '#D97706') }}>
                          {ok ? '✓ Cuadra S/' + totalCarrito.toFixed(2) : (falta > 0 ? 'Falta asignar S/' + falta.toFixed(2) : 'Te pasaste S/' + Math.abs(falta).toFixed(2))}
                        </div>
                      </div>
                    )
                  })()}
                  <label style={{ fontSize: 11, color: G.muted }}>Fecha de venta (vacío = hoy)</label>
                  <input type="date" value={liqFecha} onChange={e => setLiqFecha(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 14 }} />
                  </>}
                  <button onClick={liquidarCarrito} disabled={carLiq || !carItems.length} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: carItems.length ? '#059669' : '#ccc', color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>{carLiq ? '⏳ Liquidando...' : '💰 Liquidar venta'}</button>
                  <button onClick={() => cerrarCarritoVacio(carActivo)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: '1px solid ' + G.border, background: 'transparent', color: G.err, fontSize: 13, cursor: 'pointer' }}>🗑 Descartar carrito</button>
                </>
              )}
            </div>

          </div>
        </div>
      )}

      {/* Modal: venta rápida */}
      {vrOpen && (
        <div onClick={() => setVrOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 160, padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 400, maxHeight: '92vh', overflow: 'auto' }}>
            <div style={{ background: G.gold, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
              <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>⚡ Venta rápida</p>
              <button onClick={() => setVrOpen(false)} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ padding: 16 }}>
              <label style={{ fontSize: 11, color: G.muted }}>Nombre *</label>
              <input value={vr.nombre} onChange={e => setVr(s => ({ ...s, nombre: e.target.value }))} placeholder="Ej: Blusa suelta" autoFocus style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 8 }} />
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio *</label><input type="number" value={vr.precio} onChange={e => setVr(s => ({ ...s, precio: e.target.value }))} placeholder="S/" style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box' }} /></div>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Cantidad</label><input type="number" value={vr.cantidad} onChange={e => setVr(s => ({ ...s, cantidad: e.target.value }))} style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box' }} /></div>
              </div>

              <button onClick={() => setVrMas(m => !m)} style={{ marginTop: 10, background: 'none', border: 'none', color: G.gold, fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: 0 }}>{vrMas ? '− Menos datos' : '+ Más datos (opcional)'}</button>

              {vrMas && (
                <div style={{ marginTop: 8, borderTop: '1px solid ' + G.border, paddingTop: 10 }}>
                  <label style={{ fontSize: 11, color: G.muted, display: 'block', marginBottom: 4 }}>Foto (pega del portapapeles o carga)</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    {vrFoto
                      ? <img src={vrFoto.preview} alt="" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8, border: '1px solid ' + G.border }} />
                      : <div style={{ width: 60, height: 60, borderRadius: 8, background: G.goldLt, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, opacity: 0.4 }}>📷</div>}
                    <div style={{ flex: 1, display: 'flex', gap: 6 }}>
                      <button onClick={() => vrGalRef.current?.click()} style={{ flex: 1, padding: 9, borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🖼️ Galería</button>
                      <button onClick={() => vrCamRef.current?.click()} style={{ flex: 1, padding: 9, borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>📷 Cámara</button>
                      {vrFoto && <button onClick={() => setVrFoto(null)} style={{ padding: 9, borderRadius: 8, border: '1px solid ' + G.border, background: '#fff', color: G.err, fontSize: 12, cursor: 'pointer' }}>✕</button>}
                    </div>
                  </div>
                  <input ref={vrGalRef} type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; if (f) setFotoVr(f); e.target.value = '' }} style={{ display: 'none' }} />
                  <input ref={vrCamRef} type="file" accept="image/*" capture="environment" onChange={e => { const f = e.target.files?.[0]; if (f) setFotoVr(f); e.target.value = '' }} style={{ display: 'none' }} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Costo</label><input type="number" value={vr.costo} onChange={e => setVr(s => ({ ...s, costo: e.target.value }))} placeholder="S/" style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} /></div>
                    <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Stock a crear</label><input type="number" value={vr.stock_extra} onChange={e => setVr(s => ({ ...s, stock_extra: e.target.value }))} placeholder="= cant" style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} /></div>
                  </div>
                  <label style={{ fontSize: 11, color: G.muted, display: 'block', marginTop: 8 }}>Color</label>
                  <input value={vr.color} onChange={e => setVr(s => ({ ...s, color: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box', marginBottom: 8 }} />
                  <label style={{ fontSize: 11, color: G.muted }}>Origen {vr.origen_id && (() => { const o = (oris || []).find(x => String(x.id) === String(vr.origen_id)); return o ? <span style={{ color: '#059669', fontWeight: 700 }}>· quedan {o.cantidad ?? 0}</span> : null })()}</label>
                  <select value={vr.origen_id} onChange={e => { const oid = e.target.value; const og = (oris || []).find(o => String(o.id) === String(oid)); setVr(s => ({ ...s, origen_id: oid, proveedor_id: og?.proveedor_id ? String(og.proveedor_id) : s.proveedor_id, nombre: s.nombre || (og?.nombre || ''), costo: (s.costo === '' && og?.precio_costo_defecto != null) ? String(og.precio_costo_defecto) : s.costo, precio: (s.precio === '' && og?.precio_venta_defecto != null) ? String(og.precio_venta_defecto) : s.precio })) }} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', marginBottom: 8, boxSizing: 'border-box' }}>
                    <option value="">— Sin origen —</option>
                    {(oris || []).map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
                  </select>
                  <label style={{ fontSize: 11, color: G.muted }}>Proveedor</label>
                  <select value={vr.proveedor_id} onChange={e => setVr(s => ({ ...s, proveedor_id: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', boxSizing: 'border-box' }}>
                    <option value="">— Del origen / ninguno —</option>
                    {vrProv.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                  </select>
                </div>
              )}

              <label style={{ fontSize: 11, color: G.muted, display: 'block', marginTop: 10 }}>Método de pago</label>
              <select value={vr.metodo} onChange={e => setVr(s => ({ ...s, metodo: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', marginBottom: 12, boxSizing: 'border-box' }}>
                <option value="Efectivo">Efectivo</option><option value="Yape">Yape</option><option value="Plin">Plin</option><option value="Transferencia">Transferencia</option>
              </select>

              <button onClick={() => ventaRapidaAlCarrito()} disabled={vrSaving} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: '#059669', color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>{vrSaving ? '⏳...' : '🛒 Agregar al carrito'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Diálogo: cambiar origen */}
      {pideOrigen && (
        <div onClick={() => setPideOrigen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 360 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>📋 Cambiar origen</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 14px' }}>Mover {sel.length} productos a:</p>
            <select value={nuevoOrigen} onChange={e => setNuevoOrigen(e.target.value)} style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid ' + G.border, fontSize: 14, background: '#fff', color: G.text, marginBottom: 14 }}>
              <option value="">— Elige un origen —</option>
              {(oris || []).map(o => <option key={o.id} value={o.id}>{o.nombre}{o.es_granel ? ' 🌾 GRANEL' : ''}</option>)}
            </select>
            <button onClick={cambiarOrigen} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>Mover</button>
            <button onClick={() => setPideOrigen(false)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Diálogo: cambiar categoría masivo (recalcula el nombre) */}
      {pideCat && (
        <div onClick={() => setPideCat(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 380, maxHeight: '88vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>🏷️ Cambiar categoría</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 12px' }}>Nueva categoría para {sel.length} producto(s). El nombre de cada uno se recalcula automáticamente.</p>
            <input value={catSrch} onChange={e => setCatSrch(e.target.value)} placeholder="Buscar categoría..." style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid ' + G.border, fontSize: 13, marginBottom: 10, color: G.text }} />
            <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid ' + G.border, borderRadius: 10, marginBottom: 12 }}>
              {(cats || []).filter(c => !catSrch || c.nombre.toLowerCase().includes(catSrch.toLowerCase())).map(c => (
                <div key={c.id} onClick={() => setNuevaCat(String(c.id))} style={{ padding: '10px 12px', cursor: 'pointer', fontSize: 13, fontWeight: String(nuevaCat) === String(c.id) ? 800 : 500, color: String(nuevaCat) === String(c.id) ? G.goldDk : G.text, background: String(nuevaCat) === String(c.id) ? G.goldLt : '#fff', borderBottom: '1px solid ' + G.border }}>
                  {String(nuevaCat) === String(c.id) ? '✓ ' : ''}{c.nombre}
                </div>
              ))}
            </div>
            <button onClick={cambiarCategoria} disabled={!nuevaCat} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: nuevaCat ? G.gold : '#ccc', color: '#fff', fontSize: 14, fontWeight: 700, cursor: nuevaCat ? 'pointer' : 'default' }}>Aplicar a {sel.length} producto(s)</button>
            <button onClick={() => setPideCat(false)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Diálogo: agregar seleccionados a un grupo */}
      {pideGrupo && (
        <div onClick={() => setPideGrupo(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 360, maxHeight: '80vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>🏷️ Agregar a grupo</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 12px' }}>Mete los {sel.length} seleccionados en:</p>
            <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid ' + G.border, borderRadius: 10, marginBottom: 12 }}>
              {grupos.length === 0 && <p style={{ fontSize: 12, color: G.muted, textAlign: 'center', padding: 12 }}>Aún no hay grupos. Crea uno abajo.</p>}
              {grupos.map(g => (
                <div key={g.id} onClick={() => agregarSelAGrupo(g.id)} style={{ padding: '11px 12px', cursor: 'pointer', fontSize: 14, fontWeight: 600, color: G.text, borderBottom: '1px solid ' + G.border }}>
                  🏷️ {g.nombre} <span style={{ fontSize: 11, color: G.muted }}>({Object.values(grupoMap).filter(a => a.includes(g.id)).length})</span>
                </div>
              ))}
            </div>
            <button onClick={async () => { const n = prompt('Nombre del nuevo grupo:'); if (n) { const g = await crearGrupo(n); if (g) agregarSelAGrupo(g.id) } }} style={{ width: '100%', padding: 12, borderRadius: 10, border: '1px dashed ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>➕ Crear grupo nuevo y agregar aquí</button>
            <button onClick={() => setPideGrupo(false)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Diálogo: cambiar talla masivo (botones comunes, recalcula el nombre) */}
      {pideTalla && (
        <div onClick={() => setPideTalla(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 360 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>📏 Cambiar talla</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 14px' }}>Nueva talla para {sel.length} producto(s). El nombre de cada uno se recalcula.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {TALLAS_COMUNES.map(t => (
                <button key={t} onClick={() => cambiarTalla(t)} style={{ padding: 16, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 18, fontWeight: 900, cursor: 'pointer' }}>{t}</button>
              ))}
            </div>
            <button onClick={() => setPideTalla(false)} style={{ width: '100%', padding: 10, marginTop: 12, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Diálogo: cambiar color masivo (recalcula el nombre) */}
      {pideColor && (
        <div onClick={() => setPideColor(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 380, maxHeight: '88vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>🎨 Cambiar color</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 12px' }}>Nuevo color para {sel.length} producto(s). El nombre de cada uno se recalcula.</p>
            <input value={colorSrch} onChange={e => setColorSrch(e.target.value)} placeholder="Buscar o escribir color..." style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid ' + G.border, fontSize: 13, marginBottom: 10, color: G.text }} />
            <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid ' + G.border, borderRadius: 10, marginBottom: 12 }}>
              {coloresDisp.filter(c => !colorSrch || c.toLowerCase().includes(colorSrch.toLowerCase())).map(c => (
                <div key={c} onClick={() => cambiarColor(c)} style={{ padding: '10px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 500, color: G.text, background: '#fff', borderBottom: '1px solid ' + G.border }}>{c}</div>
              ))}
              {colorSrch && !coloresDisp.some(c => c.toLowerCase() === colorSrch.toLowerCase()) && (
                <div onClick={() => cambiarColor(colorSrch.trim())} style={{ padding: '10px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: G.goldDk, background: G.goldLt }}>➕ Usar "{colorSrch.trim()}"</div>
              )}
            </div>
            <button onClick={() => setPideColor(false)} style={{ width: '100%', padding: 10, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Diálogo: cambiar precio de venta masivo */}
      {pidePrecio && (
        <div onClick={() => setPidePrecio(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 360 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>💲 Cambiar precio de venta</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 14px' }}>Nuevo precio para los {sel.length} producto(s) seleccionados:</p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <span style={{ fontSize: 18, fontWeight: 700, color: G.gold }}>S/</span>
              <input type="number" step="0.01" min="0" autoFocus value={nuevoPrecio} onChange={e => setNuevoPrecio(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') cambiarPrecioMasivo() }}
                placeholder="0.00" style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: '1px solid ' + G.border, fontSize: 16, color: G.text }} />
            </div>
            <button onClick={cambiarPrecioMasivo} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>Aplicar a {sel.length} producto(s)</button>
            <button onClick={() => setPidePrecio(false)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Diálogo: tipo de descarga */}
      {pideTipo && (
        <div onClick={() => setPideTipo(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 360 }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>📦 Descargar {sel.length} fotos</h3>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 16px' }}>¿Cómo quieres las imágenes?</p>
            <button onClick={() => descargarZip(false)} style={{ width: '100%', padding: 14, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 10, textAlign: 'left' }}>📷 Fotos sin código<br /><span style={{ fontSize: 11, fontWeight: 400, color: G.muted }}>La imagen original, tal cual</span></button>
            <button onClick={() => descargarZip(true)} style={{ width: '100%', padding: 14, borderRadius: 10, border: '1px solid ' + G.gold, background: G.goldLt, color: G.goldDk, fontSize: 14, fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>🏷️ Fotos con código<br /><span style={{ fontSize: 11, fontWeight: 400, color: G.muted }}>Agrega el código abajo (para leer con IA)</span></button>
            <button onClick={() => setPideTipo(false)} style={{ width: '100%', padding: 10, marginTop: 12, borderRadius: 10, border: 'none', background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* Modal: partir en variantes */}
      {dividirProd && (() => {
        const total = Number(dividirProd.cantidad) || 0
        const suma = divVariantes.reduce((s, v) => s + (parseInt(v.stock) || 0), 0)
        const autoReparto = divVariantes.length === total
        return (
          <div onClick={() => !dividiendo && setDividirProd(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto' }}>
              <div style={{ background: '#7c3aed', padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '16px 16px 0 0' }}>
                <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>✂️ Dividir en variantes</p>
                <button onClick={() => !dividiendo && setDividirProd(null)} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ padding: 16 }}>
                <p style={{ fontSize: 12, color: G.muted, margin: '0 0 12px', lineHeight: 1.5 }}>
                  "<strong>{dividirProd.nombre}</strong>" (stock {total}) se divide en estas variantes. Cada una tendrá una foto de su color con el nombre. Precio: S/{dividirProd.precio_venta} cada una.
                  {autoReparto ? ' El stock se reparte 1 a cada una.' : ' Ajusta el stock de cada una.'}
                </p>
                {divVariantes.map((v, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8, background: '#faf7ff', border: '1px solid #e9d5ff', borderRadius: 10, padding: 8 }}>
                    <input type="color" value={v.color} onChange={e => setDivVariantes(a => a.map((x, j) => j === i ? { ...x, color: e.target.value } : x))} style={{ width: 34, height: 34, border: 'none', borderRadius: 8, cursor: 'pointer', flex: 'none', padding: 0 }} />
                    <input value={v.nombre} onChange={e => setDivVariantes(a => a.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x))} placeholder="Nombre variante" style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} />
                    <div style={{ flex: 'none', textAlign: 'center' }}>
                      <input type="number" value={v.stock} onChange={e => setDivVariantes(a => a.map((x, j) => j === i ? { ...x, stock: e.target.value } : x))} style={{ width: 48, padding: '8px 4px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 13, textAlign: 'center', boxSizing: 'border-box' }} />
                      <p style={{ fontSize: 8, color: G.muted, margin: '1px 0 0' }}>stock</p>
                    </div>
                    {divVariantes.length > 2 && <button onClick={() => setDivVariantes(a => a.filter((_, j) => j !== i))} style={{ flex: 'none', width: 28, height: 28, borderRadius: 7, border: 'none', background: '#fee2e2', color: '#b91c1c', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>✕</button>}
                  </div>
                ))}
                <button onClick={() => setDivVariantes(a => [...a, { nombre: '', color: '#2980B9', stock: '0' }])} style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px dashed ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>➕ Agregar otra variante</button>
                <div style={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: suma === total ? '#059669' : '#d97706', margin: '8px 0 0' }}>
                  {suma === total ? `✓ Reparte bien (${suma}/${total})` : `⚠️ Repartido ${suma} · total ${total}`}
                </div>

                {/* PREVIEW de los recortes (antes de confirmar) */}
                {divPreview && (
                  <div style={{ marginTop: 14, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, padding: 12 }}>
                    <p style={{ fontSize: 12, fontWeight: 800, color: G.text, margin: '0 0 8px' }}>👀 Así quedará cada una:</p>
                    <div style={{ display: 'flex', gap: 10, overflowX: 'auto' }}>
                      {divPreview.map((pv, i) => (
                        <div key={i} style={{ flex: 'none', width: 110, textAlign: 'center' }}>
                          <img src={pv.imgUrl} alt={pv.nombre} style={{ width: 110, height: 110, objectFit: 'contain', borderRadius: 8, border: '2px solid #7c3aed', background: '#fff' }} />
                          <p style={{ fontSize: 11, fontWeight: 700, color: G.text, margin: '4px 0 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pv.nombre || 'Variante ' + (i + 1)}</p>
                          <p style={{ fontSize: 8, color: pv.recortada ? '#059669' : '#d97706', margin: 0 }}>{pv.recortada ? '✓ recortada' : 'foto completa'}</p>
                        </div>
                      ))}
                    </div>
                    <p style={{ fontSize: 10, color: G.muted, margin: '8px 0 0', lineHeight: 1.4 }}>Si algún recorte salió mal, cierra, vuelve a validar o ajusta y genera de nuevo.</p>
                  </div>
                )}

                {!divPreview ? (
                  <button onClick={generarPreviewDividir} disabled={divGenPreview} style={{ width: '100%', marginTop: 14, padding: 13, borderRadius: 10, border: 'none', background: divGenPreview ? '#c4b5fd' : '#7c3aed', color: '#fff', fontSize: 14, fontWeight: 800, cursor: divGenPreview ? 'default' : 'pointer' }}>
                    {divGenPreview ? '⏳ Preparando recortes…' : '👀 Ver cómo queda'}
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <button onClick={() => setDivPreview(null)} disabled={dividiendo} style={{ flex: 1, padding: 13, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>↩️ Rehacer</button>
                    <button onClick={confirmarDividir} disabled={dividiendo} style={{ flex: 2, padding: 13, borderRadius: 10, border: 'none', background: dividiendo ? '#c4b5fd' : '#059669', color: '#fff', fontSize: 14, fontWeight: 800, cursor: dividiendo ? 'default' : 'pointer' }}>
                      {dividiendo ? '⏳ Creando…' : `✓ Confirmar y crear ${divVariantes.length}`}
                    </button>
                  </div>
                )}
                <button onClick={() => { if (!dividiendo) { setDividirProd(null); setDivPreview(null) } }} style={{ width: '100%', marginTop: 8, padding: 10, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Overlay de progreso */}
      {trabajando && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '24px 32px', textAlign: 'center' }}>
            <div style={{ fontSize: 32 }}>⏳</div>
            <p style={{ marginTop: 8, fontSize: 14, fontWeight: 600, color: G.text }}>{trabajando}</p>
          </div>
        </div>
      )}
    </div>
  )
}
