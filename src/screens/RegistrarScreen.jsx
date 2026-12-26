import { useState, useEffect, useRef } from 'react'
import { supabase, comprimirImagen, subirFoto } from '../supabase'
import { asegurarColor, normColor } from '../coloresHelper'
import { categoriaExistente, esRepetido } from '../maestrosHelper'
import LeerEtiquetaTalla from '../components/LeerEtiquetaTalla'
import ConvertirTalla from '../components/ConvertirTalla'
import { G, iS, sS } from '../constants'
import { blobToBase64, downloadPhoto, detectColor, mejorarFotoConIA, pdfAImagenes, sugerirNombreIA } from '../helpers'
import { CamModal, Hdr, Crd, VoiceBtn } from '../components/index'
import { crearProductoConCodigoUnico, reservarCodigo, liberarCodigo, nuevaSesionCodigo } from '../ventasHelper'

export default function RegistrarScreen(P) {
  const { eid, lid, tit, cats, oris, cols, notify, loadAll, setScr, editP, emp, retorno, setRetorno, consign } = P
  const ep = editP

  const { secciones } = P
  const [f, setF] = useState(ep ? {
    codigo: ep.codigo || '', nombre: ep.nombre || '', precio_costo: String(ep.precio_costo || ''),
    precio_venta: String(ep.precio_venta || ''), color: ep.color || '', cantidad: String(ep.cantidad || 1),
    categoria_id: ep.categoria_id || '', origen_id: ep.origen_id || '', observacion: ep.observacion || '',
    atributos: ep.atributos || {}, seccion_id: ep.seccion_id || '', equivalente_granel: String(ep.equivalente_granel || ''),
    mostrar_en_web: ep.mostrar_en_web !== false, destacado: !!ep.destacado, sin_stock: !!ep.sin_stock,
    detalle_web: ep.detalle_web || '', link_info: ep.link_info || '', es_catalogo: !!ep.es_catalogo,
    marca: ep.marca || '', multidiseno: !!ep.multidiseno, estado_prenda: ep.estado_prenda || 'Sin clasificar'
  } : { codigo: '', nombre: '', precio_costo: '', precio_venta: '', color: '', cantidad: '1', categoria_id: '', origen_id: consign ? String(consign.id) : '', observacion: '', atributos: {}, seccion_id: '', equivalente_granel: '', mostrar_en_web: false, destacado: false, detalle_web: '', link_info: '', es_catalogo: false, marca: '', sin_stock: false, multidiseno: false, estado_prenda: 'Sin clasificar' })

  // ── FOTOS (múltiples) ──
  // Cada entrada: { id, url, es_principal, esNueva, file }
  const [fotos, setFotos] = useState([])
  const [fotosEliminadas, setFotosEliminadas] = useState([]) // ids a eliminar al guardar
  const [saving, setSaving] = useState(false)
  const [ocrLoad, setOcrLoad] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [mejorandoIdx, setMejorandoIdx] = useState(null)
  const [fotoViewer, setFotoViewer] = useState(null) // índice de foto en viewer
  const [fotoMejorada, setFotoMejorada] = useState(null) // {idx, url, blob} — temporal hasta confirmar
  const [cam, setCam] = useState(null) // 'label' | 'foto'
  const [colSrch, setColSrch] = useState('')
  const [fileKey, setFileKey] = useState(0)
  const [showNewCat, setShowNewCat] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [newCatTallas, setNewCatTallas] = useState('')
  const [showNewCol, setShowNewCol] = useState(false)
  const [listaSelRapida, setListaSelRapida] = useState('')
  const [newColName, setNewColName] = useState('')
  const [errFields, setErrFields] = useState([])
  const fileRef = useRef(null)
  // ── Catálogo de pedidos (PDF → páginas) ──
  const [pdfProgreso, setPdfProgreso] = useState(null) // {hecha,total} mientras procesa, o null
  const [paginasCat, setPaginasCat] = useState([])     // [{numero, blob, url}] páginas nuevas a subir
  const [paginasExist, setPaginasExist] = useState([]) // páginas ya guardadas (modo editar)
  const pdfRef = useRef(null)
  // ── Tags / Marcas del catálogo ──
  const [tagsMaestros, setTagsMaestros] = useState([])   // [{id,nombre}] maestros del tercero/dueña
  const [tagPaginas, setTagPaginas] = useState({})       // { tag_id: pagina } para ESTE catálogo
  const [nuevoTag, setNuevoTag] = useState('')
  const [miTercIdReg, setMiTercIdReg] = useState(null)   // tercero_id del usuario (si consignataria)
  const [pdfCambiado, setPdfCambiado] = useState(false)  // marca si se subió un PDF nuevo (para resetear páginas de tags)

  // Detalle web + link: se muestran para la línea Belleza (sea dueña o consignante)
  const lineaActual = P.lineas?.find(l => l.id === P.lid)
  const esBelleza = /belleza/i.test(lineaActual?.nombre || '') || !!consign
  // Marcas ya usadas en la empresa (para sugerir y escribirlas siempre igual)
  const [marcasUsadas, setMarcasUsadas] = useState([])
  useEffect(() => {
    if (!eid) return
    supabase.from('productos').select('marca').eq('empresa_id', eid).not('marca', 'is', null).limit(5000)
      .then(({ data }) => setMarcasUsadas([...new Set((data || []).map(r => (r.marca || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))))
  }, [eid])
  const marcaOficial = (txt) => {
    const t = (txt || '').trim().replace(/\s+/g, ' ')
    if (!t) return ''
    const igual = marcasUsadas.find(m => m.toLowerCase() === t.toLowerCase())
    return igual || t
  }

  const iE = k => ({ ...iS(G), border: `1px solid ${errFields.includes(k) ? G.err : G.border}` })
  const sE = k => ({ ...sS(G), border: `1px solid ${errFields.includes(k) ? G.err : G.border}` })
  const s = (k, v) => { setF(p => ({ ...p, [k]: v })); setErrFields(prev => prev.filter(e => e !== k)) }
  const sA = (k, v) => setF(p => ({ ...p, atributos: { ...p.atributos, [k]: v } }))

  // Cargar fotos existentes en modo editar
  useEffect(() => {
    if (!ep) return
    const cargar = async () => {
      const { data } = await supabase.from('fotos_producto')
        .select('*').eq('producto_id', ep.id).order('orden', { ascending: true })
      if (data?.length) {
        setFotos(data.map(f => ({ id: f.id, url: f.url, es_principal: f.es_principal, esNueva: false, file: null })))
      } else if (ep.foto_url) {
        setFotos([{ id: null, url: ep.foto_url, es_principal: true, esNueva: false, file: null }])
      }
      // Si es catálogo, cargar sus páginas ya guardadas
      if (ep.es_catalogo) {
        const { data: pags } = await supabase.from('catalogo_paginas')
          .select('*').eq('producto_id', ep.id).order('numero', { ascending: true })
        if (pags?.length) setPaginasExist(pags)
        // Páginas asignadas a tags en ESTE catálogo
        const { data: tp } = await supabase.from('catalogo_tag_pagina').select('tag_id,pagina').eq('producto_id', ep.id)
        const map = {}; (tp || []).forEach(r => { map[r.tag_id] = r.pagina }); setTagPaginas(map)
      }
    }
    cargar()
  }, [])

  // Cargar tags-maestros del dueño (tercero o La Casita)
  useEffect(() => {
    const cargarTags = async () => {
      let tid = null
      if (consign?.id) {
        const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle()
        tid = t?.id || null
      }
      setMiTercIdReg(tid)
      let q = supabase.from('catalogo_tags').select('id,nombre').eq('empresa_id', eid).eq('activo', true)
      q = tid ? q.eq('tercero_id', tid) : q.is('tercero_id', null)
      const { data } = await q.order('nombre')
      setTagsMaestros(data || [])
    }
    if (eid) cargarTags()
  }, [eid, consign])

  // Crear un tag-maestro nuevo (permanente)
  const crearTag = async () => {
    const nom = nuevoTag.trim()
    if (!nom) return
    if (tagsMaestros.some(t => t.nombre.toLowerCase() === nom.toLowerCase())) { notify('Ese tag ya existe', 'error'); setNuevoTag(''); return }
    const { data, error } = await supabase.from('catalogo_tags')
      .insert({ empresa_id: eid, tercero_id: miTercIdReg, nombre: nom }).select().single()
    if (error) { notify(error.code === '23505' ? 'Ese tag ya existe' : 'Error al crear tag', 'error'); return }
    setTagsMaestros(prev => [...prev, { id: data.id, nombre: data.nombre }].sort((a, b) => a.nombre.localeCompare(b.nombre)))
    setNuevoTag(''); notify('Tag creado')
  }
  // Eliminar tag-maestro (y todas sus páginas por cascade)
  const eliminarTag = async (tag) => {
    if (!confirm('¿Eliminar el tag "' + tag.nombre + '"? Se quita de todos los catálogos.')) return
    await supabase.from('catalogo_tags').delete().eq('id', tag.id)
    setTagsMaestros(prev => prev.filter(t => t.id !== tag.id))
    setTagPaginas(prev => { const n = { ...prev }; delete n[tag.id]; return n })
  }
  const setPaginaTag = (tagId, val) => setTagPaginas(prev => ({ ...prev, [tagId]: val === '' ? '' : Number(val) }))

  // ── Código automático RESERVADO para esta pantalla (nunca se repite entre dos personas) ──
  const sesionCodRef = useRef(nuevaSesionCodigo())   // identifica esta pantalla
  const codReservadoRef = useRef(null)               // código que esta pantalla tiene apartado
  const [codReservado, setCodReservado] = useState(false)
  const [cambiandoCod, setCambiandoCod] = useState(false)
  const calcAutoCode = async () => {
    const r = await reservarCodigo(eid, sesionCodRef.current)
    codReservadoRef.current = r.reservado ? r.codigo : null
    setCodReservado(r.reservado)
    setF(prev => ({ ...prev, codigo: r.codigo }))
  }
  // "Otro código": primero se aparta el nuevo y luego se suelta el anterior
  const otroCodigo = async () => {
    if (cambiandoCod) return
    setCambiandoCod(true)
    const anterior = codReservadoRef.current
    await calcAutoCode()
    if (anterior) await liberarCodigo(eid, anterior, sesionCodRef.current)
    setCambiandoCod(false)
  }

  useEffect(() => {
    if (emp?.codigo_auto && !ep) calcAutoCode()
    // Al salir sin guardar, el código vuelve a quedar libre para otra persona
    return () => { if (codReservadoRef.current) liberarCodigo(eid, codReservadoRef.current, sesionCodRef.current) }
  }, [])

  const catSel = cats.find(c => c.id === parseInt(f.categoria_id))
  const _parseArr = (v) => { if (!v) return []; try { return typeof v === 'string' ? JSON.parse(v) : Array.isArray(v) ? v : [] } catch (e) { return [] } }
  const tallas = _parseArr(catSel?.tallas)
  const attrsDef = _parseArr(catSel?.atributos)
  const colsFilt = cols.filter(c => !colSrch || normColor(c.nombre).includes(normColor(colSrch)))

  useEffect(() => {
    // En BELLEZA el nombre es libre (lo pone la varita o la dueña), NO se auto-genera.
    if (esBelleza) return
    const cat = cats.find(c => c.id === parseInt(f.categoria_id))
    const linAct = P.lineas?.find(l => l.id === P.lid)
    const origenAct = P.oris?.find(o => o.id === parseInt(f.origen_id))
    const pts = []
    if (linAct?.incluir_origen_nombre && origenAct?.nombre) pts.push(origenAct.nombre)
    pts.push(cat?.nombre || '')
    if (f.marca && f.marca.trim()) pts.push(f.marca.trim())
    if (f.color && f.color !== 'Estándar') pts.push(f.color)
    if (f.atributos) Object.values(f.atributos).forEach(v => { if (v && v !== 'Sin Género') pts.push(v) })
    const a = pts.filter(Boolean).join(' '); if (a) s('nombre', a)
  }, [f.categoria_id, f.color, f.atributos, f.marca, cats])

  // ── Precio por defecto de la categoría (Más → Precios por defecto) ──
  // Se pone solo al elegir la categoría si el precio está vacío o lo había puesto la
  // categoría anterior; si alguien lo escribió a mano, no se toca. Siempre editable.
  const precioAutoRef = useRef('')
  const onCategoriaChange = (v) => {
    s('categoria_id', v)
    const c = cats.find(x => x.id === parseInt(v))
    const pd = c?.precio_defecto != null && c.precio_defecto !== '' ? String(Number(c.precio_defecto)) : ''
    if (pd && (!f.precio_venta || f.precio_venta === precioAutoRef.current)) {
      s('precio_venta', pd); precioAutoRef.current = pd
    }
  }
  const precioEsDefecto = !!precioAutoRef.current && f.precio_venta === precioAutoRef.current

  // Control de unidades por origen
  const onOrigenChange = async (v) => {
    s('origen_id', v)
    const o = oris.find(x => x.id === parseInt(v))
    if (o) {
      if (o.precio_costo_defecto && !f.precio_costo) s('precio_costo', String(o.precio_costo_defecto))
      if (o.precio_venta_defecto && !f.precio_venta) s('precio_venta', String(o.precio_venta_defecto))
      // Verificar capacidad solo si cantidad > 0
      if (o.cantidad > 0) {
        const { count } = await supabase.from('productos').select('id', { count: 'exact', head: true })
          .eq('empresa_id', eid).eq('origen_id', o.id).eq('activo', true)
        const usado = count || 0
        const pct = usado / o.cantidad
        if (pct >= 1) {
          notify(`⚠️ ${o.nombre} está lleno (${usado}/${o.cantidad}). Se marcará como observado.`, 'error')
          await supabase.from('origenes').update({ estado: 'observado' }).eq('id', o.id)
          await loadAll()
        } else if (pct >= 0.8) {
          notify(`⚠️ ${o.nombre} casi lleno: ${usado}/${o.cantidad} unidades usadas`)
        }
      }
    }
  }

  // ── FOTOS helpers ──
  const agregarFotoDesdeBlob = async (blob, nombre) => {
    const prev = URL.createObjectURL(blob)
    setFotos(fs => [...fs, { id: null, url: prev, es_principal: fs.length === 0, esNueva: true, file: new File([blob], nombre || 'foto.jpg', { type: 'image/jpeg' }) }])
  }

  // ── VARITA MÁGICA: la IA lee la foto y sugiere nombre/marca/género/categoría ──
  const [varita, setVarita] = useState(false)
  const sugerirNombre = async () => {
    const fp = fotos.find(x => x.es_principal) || fotos[0]
    if (!fp) { notify('Primero carga una foto', 'error'); return }
    setVarita(true)
    try {
      // La IA necesita una URL http accesible. Si la foto es nueva (blob local), la subimos primero.
      let url = fp.url
      if (fp.esNueva && fp.file) {
        const comp = await comprimirImagen(fp.file, 800)
        url = await subirFoto(comp, (f.codigo || 'tmp') + '_varita_' + Date.now())
        // guardamos la url subida en la foto para no re-subir al guardar
        setFotos(fs => fs.map(x => x === fp ? { ...x, url, esNueva: false, file: null } : x))
      }
      const r = await sugerirNombreIA(url, eid, emp)
      if (r.marca) s('marca', r.marca)
      if (r.nombre) {
        // La marca debe verse en el nombre: si el nombre no la incluye, se la anteponemos.
        let nom = r.nombre
        if (r.marca && !nom.toLowerCase().includes(r.marca.toLowerCase())) nom = r.marca + ' ' + nom
        s('nombre', nom)
      }
      // Género va en atributos
      if (r.genero) sA('genero', r.genero)
      // Categoría macro: si existe una categoría con ese nombre, la selecciona; si no, la deja sugerida en un campo visible
      if (r.categoria) {
        const cat = (cats || []).find(c => c.nombre?.toLowerCase() === r.categoria.toLowerCase())
        if (cat) onCategoriaChange(String(cat.id))
        else s('categoria_sugerida', r.categoria)
      }
      // Variantes detectadas (para "partir en dos" más adelante)
      if (r.variantes?.length) setVariantesDetectadas(r.variantes)
      notify(`✨ Sugerido con ${r.proveedor || 'IA'}. Revisa y ajusta.`)
    } catch (e) {
      notify('No se pudo sugerir: ' + e.message, 'error')
    }
    setVarita(false)
  }
  const [variantesDetectadas, setVariantesDetectadas] = useState([])

  const onCamCapture = async (b) => {
    if (cam === 'label') {
      setCam(null); setOcrLoad(true)
      try {
        const comp = await comprimirImagen(new File([b], 'l.jpg'), 600); const b64 = await blobToBase64(comp)
        const fd = new FormData(); fd.append('base64Image', 'data:image/jpeg;base64,' + b64); fd.append('OCREngine', '3'); fd.append('isTable', 'false')
        const r = await fetch('https://api.ocr.space/parse/image', { method: 'POST', headers: { 'apikey': 'K85837551988957' }, body: fd })
        const d = await r.json(); const t = (d?.ParsedResults?.[0]?.ParsedText || '').trim().replace(/[^a-zA-Z0-9]/g, '')
        if (t) { s('codigo', t.substring(0, 20).toUpperCase()); notify('Código: ' + t.substring(0, 20).toUpperCase()) }
        else notify('No se pudo leer', 'error')
      } catch (e) { notify('Error OCR', 'error') }
      setOcrLoad(false)
    } else if (cam === 'foto') {
      setCam(null); await agregarFotoDesdeBlob(b, 'cam.jpg')
    }
  }

  const onFileSelect = async (e) => {
    const files = Array.from(e.target.files || []); if (!files.length) return
    for (const file of files) await agregarFotoDesdeBlob(file, file.name)
    e.target.value = ''
  }

  const marcarPrincipal = (idx) => {
    setFotos(fs => fs.map((f, i) => ({ ...f, es_principal: i === idx })))
  }

  const eliminarFoto = (idx) => {
    const foto = fotos[idx]
    if (foto.id) setFotosEliminadas(prev => [...prev, foto.id])
    setFotos(fs => {
      const nf = fs.filter((_, i) => i !== idx)
      // Si era principal, marcar la primera como principal
      if (foto.es_principal && nf.length > 0) nf[0].es_principal = true
      return nf
    })
  }

  const autoDetect = async () => {
    const principal = fotos.find(f => f.es_principal) || fotos[0]
    if (!principal) return
    setDetecting(true)
    try {
      const color = await detectColor(principal.url); if (color) s('color', color)
      if (principal.file) {
        const comp = await comprimirImagen(principal.file, 600); const b64 = await blobToBase64(comp)
        const fd = new FormData(); fd.append('base64Image', 'data:image/jpeg;base64,' + b64); fd.append('OCREngine', '3')
        const r = await fetch('https://api.ocr.space/parse/image', { method: 'POST', headers: { 'apikey': 'K85837551988957' }, body: fd })
        const d = await r.json(); const txt = (d?.ParsedResults?.[0]?.ParsedText || '').trim()
        if (txt) { const m = txt.match(/[SMLX]{1,3}/i); if (m) sA('talla', m[0].toUpperCase()); notify('Detectado: Color ' + color + (m ? ' Talla ' + m[0].toUpperCase() : '')) }
        else notify('Color detectado: ' + color)
      } else notify('Color detectado: ' + color)
    } catch (e) { notify('Error al detectar', 'error') }
    setDetecting(false)
  }

  // ── CATÁLOGO: procesar un PDF subido → cortarlo en imágenes de páginas ──
  const onPdfSelect = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { notify('Sube un archivo PDF', 'error'); return }
    setPdfProgreso({ hecha: 0, total: 0 })
    try {
      const blobs = await pdfAImagenes(file, (p) => setPdfProgreso(p))
      const nuevas = blobs.map((blob, i) => ({ numero: paginasExist.length + i + 1, blob, url: URL.createObjectURL(blob) }))
      setPaginasCat(prev => [...prev, ...nuevas])
      // Si el catálogo ya tenía páginas (cambio de campaña) → al guardar se resetean las páginas de los tags
      if (paginasExist.length > 0 && Object.keys(tagPaginas).length > 0) {
        setPdfCambiado(true)
        setTagPaginas({})  // vaciar en pantalla; los nombres de tags se conservan
        notify(`✅ ${blobs.length} páginas procesadas. Las páginas de los tags se vaciaron (los nombres se conservan). Reasígnalas.`)
      } else {
        notify(`✅ ${blobs.length} páginas procesadas`)
      }
    } catch (err) {
      notify('Error al procesar PDF: ' + err.message, 'error')
    }
    setPdfProgreso(null)
    setFileKey(k => k + 1)
  }
  const quitarPaginaNueva = (i) => setPaginasCat(prev => prev.filter((_, idx) => idx !== i))
  const quitarPaginaExist = async (pag) => {
    if (!confirm('¿Quitar esta página del catálogo?')) return
    await supabase.from('catalogo_paginas').delete().eq('id', pag.id)
    setPaginasExist(prev => prev.filter(p => p.id !== pag.id))
    notify('Página quitada')
  }
  // Marcar/desmarcar una página como oferta (desde los cuadritos)
  const toggleOfertaPag = async (pag) => {
    const nuevo = !pag.es_oferta
    await supabase.from('catalogo_paginas').update({ es_oferta: nuevo }).eq('id', pag.id)
    setPaginasExist(prev => prev.map(p => p.id === pag.id ? { ...p, es_oferta: nuevo } : p))
    notify(nuevo ? '🏷️ Página marcada como oferta' : 'Quitada de ofertas')
  }

  const crearCatRapido = async () => {
    if (!newCatName.trim()) return
    const tallas = newCatTallas ? newCatTallas.split(',').map(t => t.trim()).filter(Boolean) : []
    const ya = await categoriaExistente(eid, lid, newCatName)
    if (ya) {
      await loadAll(); s('categoria_id', String(ya.id)); setShowNewCat(false); setNewCatName(''); setNewCatTallas(''); setListaSelRapida('')
      notify(`La categoría "${ya.nombre}" ya existía: se usó esa`); return
    }
    const { data, error } = await supabase.from('categorias').insert({ empresa_id: eid, linea_id: lid, nombre: newCatName.trim(), tallas, atributos: [] }).select().single()
    if (error) { notify(esRepetido(error) ? 'Esa categoría ya existe' : 'Error: ' + error.message, 'error'); return }
    await loadAll(); s('categoria_id', String(data.id)); setShowNewCat(false); setNewCatName(''); setNewCatTallas(''); setListaSelRapida(''); notify('Categoría creada')
  }

  const crearColRapido = async () => {
    if (!newColName.trim()) return
    const r = await asegurarColor(eid, newColName, { tercero_id: miTercIdReg })
    if (r.error) { notify('Error: ' + r.error, 'error'); return }
    await loadAll(); s('color', r.nombre); setColSrch(''); setShowNewCol(false); setNewColName('')
    notify(r.existia ? `Ese color ya existía: se usó "${r.nombre}"` : 'Color creado')
  }

  // Crear un ORIGEN nuevo ahí mismo (solo nombre; el proveedor se asigna luego
  // en la pantalla de Orígenes, que ya avisa cuando falta).
  const [showNewOri, setShowNewOri] = useState(false)
  const [newOriName, setNewOriName] = useState('')
  const crearOriRapido = async () => {
    const nom = newOriName.trim()
    if (!nom) return
    const { data, error } = await supabase.from('origenes').insert({
      empresa_id: eid, linea_id: lid, nombre: nom,
      estado: 'activo', cantidad: 0
    }).select().single()
    if (error) { notify('Error: ' + error.message, 'error'); return }
    await loadAll(); s('origen_id', String(data.id))
    setShowNewOri(false); setNewOriName('')
    notify('Origen "' + nom + '" creado (asígnale proveedor en Orígenes)')
  }

  // Escribir una talla que no está en la lista de la categoría.
  const [otraTalla, setOtraTalla] = useState('')
  // Agregar esa talla nueva a la categoría de forma permanente (para que quede
  // en la lista y no tener que escribirla cada vez).
  const guardarTallaEnCategoria = async () => {
    const t = otraTalla.trim().toUpperCase()
    if (!t) return
    const cat = cats.find(c => c.id === parseInt(f.categoria_id))
    if (!cat) { notify('Elige primero la categoría', 'error'); return }
    const actuales = _parseArr(cat.tallas)
    if (actuales.map(x => String(x).toUpperCase()).includes(t)) { sA('talla', t); setOtraTalla(''); notify('Esa talla ya estaba'); return }
    const nuevas = [...actuales, t]
    const { error } = await supabase.from('categorias').update({ tallas: nuevas }).eq('id', cat.id)
    if (error) { notify('Error: ' + error.message, 'error'); return }
    await loadAll(); sA('talla', t); setOtraTalla(''); notify('Talla "' + t + '" agregada a ' + cat.nombre)
  }

  // Talla creada desde el convertidor: si no está en los botones de la categoría, se agrega
  const agregarTallaACategoria = async (t) => {
    const cat = cats.find(c => c.id === parseInt(f.categoria_id))
    if (!cat) { notify('Talla ' + t + ' puesta'); return }
    const actuales = _parseArr(cat.tallas)
    if (actuales.map(x => String(x).toUpperCase()).includes(t)) { notify('Talla ' + t + ' puesta'); return }
    const { error } = await supabase.from('categorias').update({ tallas: [...actuales, t] }).eq('id', cat.id)
    if (error) { notify('Error: ' + error.message, 'error'); return }
    await loadAll(); sA('talla', t); notify('Talla "' + t + '" creada y agregada a ' + cat.nombre)
  }

  // Refrescar las listas (orígenes, categorías, colores, secciones) sin salir de
  // la pantalla: útil cuando se creó un origen/categoría/color en otra pestaña y
  // no aparece todavía en los combos de aquí.
  const [refrescando, setRefrescando] = useState(false)
  const refrescarListas = async () => {
    setRefrescando(true)
    try { await loadAll(); notify('🔄 Listas actualizadas') }
    catch (e) { notify('No se pudo actualizar: ' + (e.message || e), 'error') }
    setRefrescando(false)
  }

  // ── MEJORAR FOTO CON IA (en registro) ──
  const mejorarFotoEnReg = async (i) => {
    if (!emp?.api_openai_key) return
    const foto = fotos[i]
    if (!foto) return
    setMejorandoIdx(i)
    setFotoMejorada(null)
    try {
      let blob
      if (foto.file) { blob = foto.file }
      else { const resp = await fetch(foto.url); blob = await resp.blob() }
      const mejorada = await mejorarFotoConIA(blob, eid)
      const nuevaUrl = URL.createObjectURL(mejorada)
      // Guardar temporal — no reemplaza hasta que usuario confirme
      setFotoMejorada({ idx: i, url: nuevaUrl, file: new File([mejorada], 'mejorada.png', { type: 'image/png' }) })
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setMejorandoIdx(null)
  }

  const pegarDesdePortapapeles = async () => {
    try {
      if (!navigator.clipboard?.read) { notify('Tu navegador no soporta pegar imágenes', 'error'); return }
      const items = await navigator.clipboard.read()
      for (const item of items) {
        const tipo = item.types.find(t => t.startsWith('image/'))
        if (tipo) {
          const blob = await item.getType(tipo)
          await agregarFotoDesdeBlob(blob, 'pegada.png')
          return
        }
      }
      notify('No hay imagen en el portapapeles', 'error')
    } catch (e) {
      if (e.name === 'NotAllowedError') notify('Permiso de portapapeles denegado', 'error')
      else notify('Error al pegar: ' + e.message, 'error')
    }
  }

  const usarFotoMejorada = () => {
    if (!fotoMejorada) return
    setFotos(fs => fs.map((f, i) => i === fotoMejorada.idx ? { ...f, url: fotoMejorada.url, file: fotoMejorada.file, esNueva: true } : f))
    setFotoMejorada(null)
    notify('✅ Foto mejorada aplicada')
  }

  const mantenerAmbas = () => {
    if (!fotoMejorada) return
    // Mejorada = principal, original = adicional
    setFotos(fs => {
      const nf = [...fs]
      // La original al índice actual → no principal
      if (nf[fotoMejorada.idx]) nf[fotoMejorada.idx] = { ...nf[fotoMejorada.idx], es_principal: false }
      // Insertar mejorada al inicio como principal
      nf.unshift({ id: null, url: fotoMejorada.url, es_principal: true, esNueva: true, file: fotoMejorada.file })
      return nf
    })
    setFotoMejorada(null)
    notify('🖼️ Ambas fotos guardadas — mejorada como principal')
  }

  const copiarAlPortapapeles = async (url) => {
    try {
      const resp = await fetch(url)
      const blob = await resp.blob()
      const img = new Image()
      const blobUrl = URL.createObjectURL(blob)
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = blobUrl })
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
      canvas.getContext('2d').drawImage(img, 0, 0)
      URL.revokeObjectURL(blobUrl)
      const pngBlob = await new Promise(res => canvas.toBlob(res, 'image/png'))
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
      notify('📋 Foto copiada — pégala en ChatGPT')
    } catch (e) {
      window.open(url, '_blank')
      notify('Abre la foto y guárdala manualmente', 'error')
    }
  }

  const descartarFotoMejorada = () => {
    if (fotoMejorada) URL.revokeObjectURL(fotoMejorada.url)
    setFotoMejorada(null)
    notify('↩️ Se mantuvo la foto original')
  }

  // ── GUARDAR ──
  const guardar = async (yNuevo = false) => {
    const errs = []
    if (!f.codigo) errs.push('codigo')
    if (!f.origen_id) errs.push('origen_id')
    if (!f.categoria_id) errs.push('categoria_id')
    if (!f.color) errs.push('color')
    if (!f.precio_venta) errs.push('precio_venta')
    if (!f.sin_stock && !f.cantidad) errs.push('cantidad')
    if (errs.length > 0) {
      const nm = { codigo: 'Código', origen_id: 'Origen', categoria_id: 'Categoría', color: 'Color', precio_venta: 'Precio Venta', cantidad: 'Cantidad' }
      notify('Faltan campos: ' + errs.map(e => nm[e]).join(', '), 'error')
      setErrFields(errs); return
    }
    setErrFields([])

    // ── Color: siempre el de la LISTA oficial (sin repetidos) ──
    // "gris ", "GRIS", "Grís" → "Gris". Si no existe, se pregunta antes de crearlo.
    let colorFinal = String(f.color).trim().replace(/\s+/g, ' ')
    if (!esBelleza && colorFinal !== 'Estándar') {
      const igual = cols.find(c => normColor(c.nombre) === normColor(colorFinal))
      if (igual) colorFinal = igual.nombre
      else {
        if (!confirm(`El color "${colorFinal}" no está en la lista.\n\n¿Crearlo como color NUEVO?\n\n(Cancelar = volver y elegir uno de la lista)`)) {
          setErrFields(['color']); setColSrch(colorFinal); return
        }
        const r = await asegurarColor(eid, colorFinal, { tercero_id: miTercIdReg })
        if (r.error) { notify('Error: ' + r.error, 'error'); return }
        colorFinal = r.nombre
      }
    }
    const nombreFinal = (!esBelleza && f.color && colorFinal !== f.color && (f.nombre || '').includes(f.color))
      ? f.nombre.split(f.color).join(colorFinal) : f.nombre
    if (colorFinal !== f.color) setF(p => ({ ...p, color: colorFinal, nombre: nombreFinal }))

    // Con código automático NO se frena aquí: crearProductoConCodigoUnico asigna el
    // siguiente número y avisa con ventana. Solo se valida el código escrito a mano.
    if (!ep && !emp?.codigo_auto) {
      const { data: dup } = await supabase.from('productos').select('id').eq('empresa_id', eid).eq('codigo', f.codigo).limit(1)
      if (dup?.length > 0) { notify('Código ' + f.codigo + ' ya existe', 'error'); return }
    }
    setSaving(true)
    try {
      // Subir fotos nuevas
      const fotosSubidas = []
      for (const foto of fotos) {
        if (foto.esNueva && foto.file) {
          const blob = await comprimirImagen(foto.file, 800)
          const url = await subirFoto(blob, f.codigo + '_' + Date.now())
          fotosSubidas.push({ ...foto, url })
        } else {
          fotosSubidas.push(foto)
        }
      }

      // foto_url = la principal
      const principal = fotosSubidas.find(f => f.es_principal) || fotosSubidas[0]
      const foto_url = principal?.url || ep?.foto_url || null

      const data = {
        empresa_id: eid, linea_id: lid, categoria_id: f.categoria_id || null, origen_id: f.origen_id || null,
        codigo: f.codigo, nombre: nombreFinal, precio_costo: parseFloat(f.precio_costo) || 0,
        precio_venta: parseFloat(f.precio_venta) || 0, cantidad: f.sin_stock ? 0 : (parseInt(f.cantidad) || 1),
        color: colorFinal, atributos: f.atributos, observacion: f.observacion, foto_url,
        equivalente_granel: f.equivalente_granel ? parseFloat(f.equivalente_granel) : null,
        mostrar_en_web: f.mostrar_en_web !== false, destacado: !!f.destacado,
        sin_stock: !!f.sin_stock,
        detalle_web: f.detalle_web || null, link_info: f.link_info || null,
        es_catalogo: !!f.es_catalogo,
        marca: marcaOficial(f.marca) || null,
        estado_prenda: f.estado_prenda || 'Sin clasificar',
        // Multidiseño: la cantidad son prendas iguales de distinto color/diseño (solo tiene sentido con más de 1)
        multidiseno: !!f.multidiseno && !f.sin_stock && (parseInt(f.cantidad) || 1) > 1,
        updated_at: new Date().toISOString()
      }

      // Si se edita algo que afecta la revisión de la IA (nombre, precio, stock o la foto),
      // se BORRA el check de "ya revisado" para que vuelva a aparecer pendiente de validar.
      if (ep) {
        const cambioRelevante =
          (ep.nombre || '') !== (data.nombre || '') ||
          Number(ep.precio_venta) !== Number(data.precio_venta) ||
          Number(ep.cantidad) !== Number(data.cantidad) ||
          (ep.foto_url || '') !== (data.foto_url || '')
        if (cambioRelevante) data.validacion_ia = null
      }

      let prodId = ep?.id
      if (ep) {
        const { error } = await supabase.from('productos').update(data).eq('id', ep.id)
        if (error) throw error
        notify('Actualizado')
      } else {
        // Con código automático: si otra persona tomó el mismo número a la vez
        // (choque del UNIQUE empresa_id+codigo), se reintenta con el siguiente.
        const { data: nuevo, error } = emp?.codigo_auto
          ? await crearProductoConCodigoUnico(data, eid)
          : await supabase.from('productos').insert(data).select().single()
        if (error) throw error
        prodId = nuevo.id
        // Siempre decir con qué código quedó (si dos personas registran a la vez,
        // el segundo puede recibir el siguiente número: que se note para la etiqueta).
        if (emp?.codigo_auto && nuevo.codigo !== data.codigo) {
          // Ventana que hay que aceptar: el código va en la etiqueta física de la prenda
          notify('⚠️ Código cambiado: ' + data.codigo + ' → ' + nuevo.codigo, 'error')
          alert('⚠️ SE CAMBIÓ EL CÓDIGO\n\n' +
            'El código ' + data.codigo + ' lo acaba de usar otra persona.\n\n' +
            'Esta prenda se guardó con el código ' + nuevo.codigo + '.\n\n' +
            '👉 Cambia la etiqueta de la prenda: ' + data.codigo + ' → ' + nuevo.codigo)
        } else notify('Registrado ✅ código ' + nuevo.codigo)
      }

      // Eliminar fotos marcadas
      for (const id of fotosEliminadas) {
        await supabase.from('fotos_producto').delete().eq('id', id)
      }

      // Guardar fotos nuevas en fotos_producto
      const fotasNuevas = fotosSubidas.filter(f => f.esNueva)
      for (let i = 0; i < fotasNuevas.length; i++) {
        const foto = fotasNuevas[i]
        await supabase.from('fotos_producto').insert({
          producto_id: prodId, empresa_id: eid,
          url: foto.url, es_principal: foto.es_principal, orden: i
        })
      }

      // Actualizar es_principal en fotos existentes
      const fotasExistentes = fotosSubidas.filter(f => !f.esNueva && f.id)
      for (const foto of fotasExistentes) {
        await supabase.from('fotos_producto').update({ es_principal: foto.es_principal }).eq('id', foto.id)
      }

      // CATÁLOGO: subir las páginas nuevas del PDF a storage y guardarlas
      if (f.es_catalogo && paginasCat.length && prodId) {
        setSaving(true)
        for (let i = 0; i < paginasCat.length; i++) {
          const pag = paginasCat[i]
          try {
            const url = await subirFoto(pag.blob, 'cat_' + prodId + '_p' + pag.numero + '_' + Date.now())
            await supabase.from('catalogo_paginas').insert({
              empresa_id: eid, producto_id: prodId, numero: pag.numero, url
            })
          } catch (e) { /* si falla una página, sigue con las demás */ }
        }
      }

      // CATÁLOGO: tags/marcas por página
      if (f.es_catalogo && prodId) {
        // Reset de páginas si se subió un PDF nuevo (los tags-maestros NO se tocan)
        if (pdfCambiado) {
          await supabase.from('catalogo_tag_pagina').delete().eq('producto_id', prodId)
        }
        // Guardar (upsert) la página asignada a cada tag en ESTE catálogo
        for (const [tagId, pag] of Object.entries(tagPaginas)) {
          if (pag === '' || pag == null) {
            await supabase.from('catalogo_tag_pagina').delete().eq('producto_id', prodId).eq('tag_id', Number(tagId))
          } else {
            await supabase.from('catalogo_tag_pagina')
              .upsert({ tag_id: Number(tagId), producto_id: prodId, pagina: Number(pag) }, { onConflict: 'tag_id,producto_id' })
          }
        }
      }

      // Vectorizar imagen para búsqueda visual (en background, no bloquea)
      if (foto_url) {
        const RAILWAY = import.meta.env.VITE_RAILWAY_URL || ''
        if (RAILWAY) {
          fetch(foto_url).then(r => r.blob()).then(blob => {
            const fd = new FormData()
            fd.append('imagen', new File([blob], 'foto.jpg', { type: 'image/jpeg' }))
            fetch(RAILWAY + '/calcular-hash', { method: 'POST', body: fd })
              .then(r => r.json())
              .then(data => {
                if (data.hash && prodId) {
                  supabase.from('productos').update({ imagen_hash: data.hash }).eq('id', prodId)
                }
              }).catch(() => {})
          }).catch(() => {})
        }
      }
      await loadAll()
      if (yNuevo) {
        setF(p => ({ ...p, codigo: '', nombre: '', color: '', cantidad: '1', observacion: '', atributos: {}, marca: '', estado_prenda: 'Sin clasificar', mostrar_en_web: false }))
        setFotos([]); setFotosEliminadas([])
        if (emp?.codigo_auto) calcAutoCode()
      } else { const dest = retorno || 'catalogo'; if (setRetorno) setRetorno(null); setScr(dest) }
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setSaving(false)
  }

  // foto principal para auto-detectar y preview principal
  const fotoPrincipal = fotos.find(f => f.es_principal) || fotos[0]

  // Viewer local (sin guardar)
  const FotoViewerLocal = () => {
    if (fotoViewer === null) return null
    const foto = fotos[fotoViewer]
    if (!foto) return null
    const estaMejorando = mejorandoIdx === fotoViewer
    const hayMejorada = fotoMejorada?.idx === fotoViewer

    return (
      <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.97)',zIndex:9500,display:'flex',flexDirection:'column'}}>
        {/* Header */}
        <div style={{padding:'12px 16px',display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid rgba(255,255,255,0.1)'}}>
          <div>
            <p style={{color:G.gold,fontSize:11,margin:0,fontWeight:700}}>Foto {fotoViewer+1} de {fotos.length}</p>
            {foto.es_principal && <p style={{color:'#aaa',fontSize:10,margin:0}}>⭐ Principal</p>}
          </div>
          <button onClick={()=>{setFotoViewer(null);if(!hayMejorada)setFotoMejorada(null)}} style={{background:'rgba(255,255,255,0.1)',border:'none',color:'#fff',fontSize:20,cursor:'pointer',width:36,height:36,borderRadius:18,display:'flex',alignItems:'center',justifyContent:'center'}}>✕</button>
        </div>

        {/* Foto / Progreso / Comparación */}
        <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',overflow:'hidden',flexDirection:'column',gap:12,padding:16}}>
          {estaMejorando ? (
            <div style={{textAlign:'center',color:'#fff',width:'100%',maxWidth:320}}>
              <p style={{fontSize:36,margin:'0 0 12px'}}>✨</p>
              <p style={{fontSize:14,fontWeight:600,margin:'0 0 16px'}}>Mejorando foto con IA...</p>
              <p style={{fontSize:11,color:'#aaa',margin:'0 0 20px'}}>Puede tardar hasta 1 minuto</p>
              {/* Barra animada */}
              <div style={{width:'100%',height:6,background:'rgba(255,255,255,0.15)',borderRadius:3,overflow:'hidden'}}>
                <div style={{height:'100%',background:'linear-gradient(90deg,#6C47FF,#C5A55A)',borderRadius:3,animation:'progress-bar 2s ease-in-out infinite',width:'60%'}}/>
              </div>
              <style>{`@keyframes progress-bar{0%{transform:translateX(-100%)}100%{transform:translateX(260%)}}`}</style>
            </div>
          ) : hayMejorada ? (
            // Comparación original vs mejorada
            <div style={{width:'100%',display:'flex',flexDirection:'column',gap:12,alignItems:'center'}}>
              <p style={{color:G.gold,fontSize:12,fontWeight:700,margin:0}}>¿Con cuál te quedas?</p>
              <div style={{display:'flex',gap:8,width:'100%'}}>
                <div style={{flex:1,textAlign:'center'}}>
                  <p style={{color:'#aaa',fontSize:10,margin:'0 0 4px'}}>ORIGINAL</p>
                  <img src={foto.url} alt="" style={{width:'100%',aspectRatio:'1',objectFit:'contain',borderRadius:8,border:'2px solid rgba(255,255,255,0.2)'}}/>
                </div>
                <div style={{flex:1,textAlign:'center'}}>
                  <p style={{color:G.gold,fontSize:10,margin:'0 0 4px',fontWeight:700}}>✨ MEJORADA</p>
                  <img src={fotoMejorada.url} alt="" style={{width:'100%',aspectRatio:'1',objectFit:'contain',borderRadius:8,border:'2px solid '+G.gold}}/>
                </div>
              </div>
            </div>
          ) : (
            <img src={foto.url} alt="" style={{maxWidth:'94%',maxHeight:'94%',objectFit:'contain',borderRadius:8}}/>
          )}
        </div>

        {/* Acciones */}
        <div style={{padding:'12px 16px 20px',background:'rgba(0,0,0,0.5)',display:'flex',gap:8,flexWrap:'wrap'}}>
          {hayMejorada ? (
            <div style={{display:'flex',gap:6,flexWrap:'wrap',width:'100%'}}>
              <button onClick={()=>{usarFotoMejorada();setFotoViewer(null)}}
                style={{flex:1,padding:'11px 4px',borderRadius:10,border:'none',background:G.ok,color:'#fff',fontSize:11,fontWeight:700,cursor:'pointer'}}>
                ✅ Usar mejorada
              </button>
              <button onClick={()=>{mantenerAmbas();setFotoViewer(null)}}
                style={{flex:1,padding:'11px 4px',borderRadius:10,border:'none',background:G.gold,color:'#fff',fontSize:11,fontWeight:700,cursor:'pointer'}}>
                🖼️ Guardar ambas
              </button>
              <button onClick={descartarFotoMejorada}
                style={{flex:'0 0 100%',padding:'9px 4px',borderRadius:10,border:'1px solid rgba(255,255,255,0.3)',background:'transparent',color:'#aaa',fontSize:11,fontWeight:700,cursor:'pointer'}}>
                ↩️ Mantener solo original
              </button>
            </div>
          ) : (
            <>
              {emp?.api_openai_key && (
                <button onClick={()=>mejorarFotoEnReg(fotoViewer)} disabled={estaMejorando}
                  style={{flex:1,padding:'12px 0',borderRadius:10,border:'none',background:estaMejorando?'#444':'#6C47FF',color:'#fff',fontSize:13,fontWeight:700,cursor:'pointer'}}>
                  ✨ Mejorar IA
                </button>
              )}
              {!foto.es_principal && (
                <button onClick={()=>{marcarPrincipal(fotoViewer);notify('⭐ Foto principal actualizada')}}
                  style={{flex:1,padding:'12px 0',borderRadius:10,border:'none',background:G.gold,color:'#fff',fontSize:13,fontWeight:800,cursor:'pointer'}}>
                  ⭐ Hacer principal
                </button>
              )}
              <button onClick={()=>copiarAlPortapapeles(foto.url)}
                style={{flex:1,padding:'12px 0',borderRadius:10,border:'none',background:'#2563EB',color:'#fff',fontSize:13,fontWeight:700,cursor:'pointer'}}>
                📋 Copiar
              </button>
              <button onClick={()=>{setCam('foto');setFotoViewer(null)}}
                style={{flex:1,padding:'12px 0',borderRadius:10,border:'1px solid rgba(197,165,90,0.5)',background:'rgba(197,165,90,0.1)',color:G.gold,fontSize:13,fontWeight:700,cursor:'pointer'}}>
                🔄 Cambiar
              </button>
              <button onClick={()=>{eliminarFoto(fotoViewer);setFotoViewer(null)}}
                style={{flex:1,padding:'12px 0',borderRadius:10,border:'none',background:'#C0392B',color:'#fff',fontSize:13,fontWeight:700,cursor:'pointer'}}>
                🗑 Eliminar
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div>
      <FotoViewerLocal />
      {(cam === 'label' || cam === 'foto') && <CamModal onCapture={onCamCapture} onClose={() => setCam(null)} />}
      <Hdr tit={tit} sec={ep ? '✏️ Editar' : '➕ Registrar'} onBack={() => { const dest = retorno || 'catalogo'; if (setRetorno) setRetorno(null); setScr(dest) }} />
      <div style={{ padding: 16 }}>

        {/* 1. CÓDIGO */}
        <Crd title="1. Código de etiqueta">
          {emp?.codigo_auto ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ width: 110, padding: 10, borderRadius: 8, border: '2px solid ' + G.gold, fontSize: 20, fontWeight: 700, textAlign: 'center', letterSpacing: 3, color: G.gold, background: G.goldLt }}>{f.codigo || '...'}</div>
              <div style={{ flex: 1, padding: '6px 10px', borderRadius: 8, background: G.goldLt, fontSize: 12, color: G.muted, textAlign: 'center', border: '1px dashed ' + G.gold }}>
                🔢 Código automático
                {!ep && codReservado && <div style={{ fontSize: 10, color: G.goldDk || G.gold, fontWeight: 700 }}>🔒 Apartado para ti</div>}
              </div>
              {!ep && (
                <button type="button" onClick={otroCodigo} disabled={cambiandoCod || saving}
                  style={{ padding: '10px 10px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk || G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  {cambiandoCod ? '⏳' : '🔄 Otro código'}
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input value={f.codigo} onChange={e => s('codigo', e.target.value.toUpperCase())} placeholder="125"
                style={{ width: 100, padding: 10, borderRadius: 8, fontSize: 20, fontWeight: 700, textAlign: 'center', letterSpacing: 2, border: `2px solid ${errFields.includes('codigo') ? G.err : G.gold}` }} />
              <button onClick={() => setCam('label')} disabled={ocrLoad}
                style={{ flex: 1, padding: '12px', borderRadius: 8, border: 'none', background: ocrLoad ? G.muted : G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                {ocrLoad ? '⏳ Leyendo...' : '📷 Escanear código'}
              </button>
            </div>
          )}
          {errFields.includes('codigo') && <p style={{ fontSize: 11, color: G.err, margin: '4px 0 0' }}>⚠ El código es obligatorio</p>}
        </Crd>

        {/* 2. FOTOS */}
        <Crd title={`2. Fotos del producto${fotos.length > 0 ? ' (' + fotos.length + ')' : ''}`}>
          {/* Grid de fotos actuales */}
          {fotos.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 10 }}>
              {fotos.map((foto, i) => (
                <div key={i} style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', border: foto.es_principal ? '2px solid ' + G.gold : '2px solid transparent', cursor: 'pointer' }} onClick={() => setFotoViewer(i)}>
                  <img src={foto.url} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover' }} />
                  {foto.es_principal && (
                    <div style={{ position: 'absolute', top: 2, left: 2, background: G.gold, color: '#fff', fontSize: 9, padding: '2px 6px', borderRadius: 4, fontWeight: 800 }}>⭐ PRINCIPAL</div>
                  )}
                  {foto.esNueva && (
                    <div style={{ position: 'absolute', top: 2, right: 2, background: G.ok, color: '#fff', fontSize: 8, padding: '1px 4px', borderRadius: 4 }}>NEW</div>
                  )}
                  <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, display: 'flex', background: 'rgba(0,0,0,0.6)' }}>
                    {!foto.es_principal && (
                      <button onClick={(e) => { e.stopPropagation(); marcarPrincipal(i); notify('⭐ Foto principal actualizada') }} style={{ flex: 2, padding: '4px 0', border: 'none', background: G.gold, color: '#fff', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>⭐ Principal</button>
                    )}
                    {emp?.api_openai_key && (
                      <button onClick={(e) => { e.stopPropagation(); mejorarFotoEnReg(i) }} disabled={mejorandoIdx === i} style={{ flex: 1, padding: '4px 0', border: 'none', background: 'transparent', color: '#a78bfa', fontSize: 10, cursor: 'pointer' }}>
                        {mejorandoIdx === i ? '⏳' : '✨'}
                      </button>
                    )}
                    <button onClick={(e) => { e.stopPropagation(); eliminarFoto(i) }} style={{ flex: 1, padding: '4px 0', border: 'none', background: 'transparent', color: '#ff6b6b', fontSize: 10, cursor: 'pointer' }}>🗑</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Botones agregar */}
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={() => setCam('foto')} style={{ flex: 1, padding: fotos.length > 0 ? 8 : 16, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
              <span style={{ fontSize: fotos.length > 0 ? 16 : 22, display: 'block' }}>📷</span>
              <span style={{ fontSize: 10, color: G.gold, fontWeight: 600 }}>Cámara</span>
            </button>
            <button onClick={() => fileRef.current?.click()} style={{ flex: 1, padding: fotos.length > 0 ? 8 : 16, borderRadius: 8, border: '2px dashed ' + G.border, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
              <span style={{ fontSize: fotos.length > 0 ? 16 : 22, display: 'block' }}>📁</span>
              <span style={{ fontSize: 10, color: G.muted, fontWeight: 600 }}>Galería</span>
            </button>
            <button onClick={pegarDesdePortapapeles} style={{ flex: 1, padding: fotos.length > 0 ? 8 : 16, borderRadius: 8, border: '2px dashed ' + G.border, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
              <span style={{ fontSize: fotos.length > 0 ? 16 : 22, display: 'block' }}>📋</span>
              <span style={{ fontSize: 10, color: G.muted, fontWeight: 600 }}>Pegar</span>
            </button>
          </div>
          <input key={fileKey} ref={fileRef} type="file" accept="image/*" multiple onChange={onFileSelect} style={{ display: 'none' }} />

          {/* Auto-detectar */}
          {fotoPrincipal && (
            <button onClick={autoDetect} disabled={detecting} style={{ width: '100%', marginTop: 8, padding: '8px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              {detecting ? '⏳ Detectando...' : '🔍 Auto-detectar color y talla'}
            </button>
          )}
        </Crd>

        {/* 3. DATOS */}
        <Crd title="3. Datos">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
            <button type="button" onClick={refrescarListas} disabled={refrescando}
              title="Vuelve a cargar orígenes, categorías, colores y secciones (si creaste uno en otra pestaña)"
              style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: refrescando ? '#eee' : G.goldLt, color: G.goldDk || G.gold, fontSize: 12, fontWeight: 700, cursor: refrescando ? 'default' : 'pointer' }}>
              {refrescando ? '⏳ Actualizando…' : '🔄 Refrescar listas'}
            </button>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '10px 12px', marginBottom: 10, background: f.sin_stock ? G.goldSf : G.goldLt, borderRadius: 10, border: '1px solid ' + (f.sin_stock ? G.gold : G.border) }}>
            <input type="checkbox" checked={!!f.sin_stock} onChange={e => s('sin_stock', e.target.checked)}
              style={{ width: 18, height: 18, accentColor: G.gold, cursor: 'pointer' }} />
            <div>
              <p style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>📦 Producto bajo pedido (sin stock)</p>
              <p style={{ fontSize: 11, color: G.muted, margin: 0 }}>Se vende sin restar stock y nunca aparece agotado. Se consigue a pedido.</p>
            </div>
          </label>
          {!consign && <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label style={{ fontSize: 11, color: errFields.includes('origen_id') ? G.err : G.muted, fontWeight: errFields.includes('origen_id') ? 700 : 400 }}>
              Origen {errFields.includes('origen_id') && '⚠ obligatorio'}
            </label>
            <button type="button" onClick={() => setShowNewOri(!showNewOri)} style={{ fontSize: 10, color: G.gold, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}>+ Nuevo</button>
          </div>
          <select value={f.origen_id} onChange={e => onOrigenChange(e.target.value)} style={sE('origen_id')}>
            <option value="">Seleccionar origen</option>
            {oris.map(o => <option key={o.id} value={o.id}>{o.nombre}{o.precio_venta_defecto ? ' (C:' + o.precio_costo_defecto + ' V:' + o.precio_venta_defecto + ')' : ''}{o.es_granel ? ' 🌾 GRANEL' : ''}</option>)}
          </select>
          {showNewOri && (
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <input value={newOriName} onChange={e => setNewOriName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); crearOriRapido() } }} placeholder="Nuevo origen" style={{ flex: 1, ...iS(G), marginBottom: 0 }} />
              <button type="button" onClick={crearOriRapido} disabled={!newOriName.trim()} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: newOriName.trim() ? G.gold : '#ccc', color: '#fff', fontSize: 11, fontWeight: 600, cursor: newOriName.trim() ? 'pointer' : 'default' }}>Crear</button>
            </div>
          )}
          </>}

          {/* Campo granel: solo aparece si el origen seleccionado es granel */}
          {f.origen_id && oris.find(o => o.id === parseInt(f.origen_id))?.es_granel && (
            <div style={{ background: '#FFF8E7', border: '1px solid #F5A623', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
              <label style={{ fontSize: 11, color: '#B45309', fontWeight: 700 }}>🌾 CONTROL GRANEL — ¿Cuánto descuenta del stock del origen?</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <input value={f.equivalente_granel} onChange={e => s('equivalente_granel', e.target.value)}
                  type="number" placeholder="Ej: 25" min="0" step="0.1"
                  style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid #F5A623', fontSize: 15, fontWeight: 700, textAlign: 'center', background: '#fff' }} />
                <span style={{ fontSize: 13, color: '#B45309', fontWeight: 600 }}>
                  {oris.find(o => o.id === parseInt(f.origen_id))?.unidad_base || 'unidades'}
                </span>
              </div>
              {f.equivalente_granel && (
                <p style={{ fontSize: 11, color: '#B45309', margin: '4px 0 0' }}>
                  Al vender 1 unidad de este producto se descontarán {f.equivalente_granel} {oris.find(o => o.id === parseInt(f.origen_id))?.unidad_base || 'unidades'} del origen
                </p>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 2 }}>
            <label style={{ fontSize: 11, color: errFields.includes('categoria_id') ? G.err : G.muted, fontWeight: errFields.includes('categoria_id') ? 700 : 400 }}>
              Categoría {errFields.includes('categoria_id') && '⚠ obligatoria'}
            </label>
            <button onClick={() => setShowNewCat(!showNewCat)} style={{ fontSize: 10, color: G.gold, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}>+ Nueva</button>
          </div>
          {showNewCat && (
            <div style={{ background: G.goldLt, borderRadius: 8, padding: 10, marginBottom: 8 }}>
              <input value={newCatName} onChange={e => setNewCatName(e.target.value)} placeholder="Nombre categoría" style={iS(G)} />
              <label style={{ fontSize: 11, color: G.muted }}>Lista de tallas</label>
              <select value={listaSelRapida} onChange={e => { setListaSelRapida(e.target.value); const l = (P.listaTallas||[]).find(x => x.id === parseInt(e.target.value)); if(l) setNewCatTallas(l.tallas.join(', ')) }} style={sS(G)}>
                <option value="">— Elegir lista —</option>
                {(P.listaTallas||[]).filter(l => l.activo !== false).map(l => <option key={l.id} value={l.id}>{l.nombre} ({l.tallas?.join(', ')})</option>)}
              </select>
              <input value={newCatTallas} onChange={e => { setNewCatTallas(e.target.value); setListaSelRapida('') }} placeholder="O escribe: XS, S, M, L (vacío si no aplica)" style={iS(G)} />
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={() => { setShowNewCat(false); setNewCatName(''); setNewCatTallas(''); setListaSelRapida('') }} style={{ flex: 1, padding: 8, borderRadius: 6, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 12, cursor: 'pointer' }}>Cancelar</button>
                <button onClick={crearCatRapido} disabled={!newCatName.trim()} style={{ flex: 1, padding: 8, borderRadius: 6, border: 'none', background: newCatName.trim() ? G.gold : '#ccc', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Crear y seleccionar</button>
              </div>
            </div>
          )}
          <select value={f.categoria_id} onChange={e => onCategoriaChange(e.target.value)} style={sE('categoria_id')}>
            <option value="">Seleccionar</option>{cats.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>

              {/* Estado de la prenda (solo ropa: categorías con tallas) */}
              {catSel && tallas.length > 0 && <>
              <label style={{ fontSize: 11, color: G.muted, display: 'block' }}>Estado</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                {[['Sin clasificar', '❔'], ['Nuevo con etiqueta', '🏷️'], ['Nuevo sin etiqueta', '🆕'], ['Como nueva', '✨'], ['Buen estado', '💛']].map(([e, ic]) => (
                  <button key={e} type="button" onClick={() => s('estado_prenda', e)} style={{ flex: '1 0 45%', padding: 7, borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: (f.estado_prenda || 'Sin clasificar') === e ? G.gold : G.goldSf, color: (f.estado_prenda || 'Sin clasificar') === e ? '#fff' : G.goldDk }}>{ic} {e}</button>
                ))}
              </div>
              </>}

          {catSel && (
            <><label style={{ fontSize: 11, color: G.muted }}>Talla</label>
              {tallas.length > 0 && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                  {tallas.map(t => <button key={t} type="button" onClick={() => sA('talla', t)} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: f.atributos?.talla === t ? G.gold : G.goldSf, color: f.atributos?.talla === t ? '#fff' : G.goldDk }}>{t}</button>)}
                </div>
              )}
              {/* Etiqueta en UK / EU / US → talla en letras */}
              <div style={{ marginBottom: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <ConvertirTalla eid={eid} G={G} generoActual={f.atributos?.genero}
                  onUsar={(t, o) => { sA('talla', t); setOtraTalla(''); if (o?.nueva) agregarTallaACategoria(t); else notify('Talla ' + t + ' puesta') }} />
                {/* 📷 Foto a la etiqueta → sugerencias de talla, marca y género */}
                <LeerEtiquetaTalla eid={eid} G={G} generoActual={f.atributos?.genero} marcasTienda={marcasUsadas}
                  onTalla={(t) => { sA('talla', t); setOtraTalla(''); notify('Talla ' + t + ' puesta') }}
                  onMarca={esBelleza ? null : (m) => { s('marca', marcaOficial(m)); notify('Marca ' + m + ' puesta') }}
                  onGenero={(g) => { sA('genero', g); notify('Género ' + g + ' puesto') }} />
              </div>
              {/* Talla libre: escribir una que no esté en la lista */}
              <div style={{ display: 'flex', gap: 6, marginBottom: 8, alignItems: 'center' }}>
                <input value={otraTalla} onChange={e => { setOtraTalla(e.target.value); if (e.target.value.trim()) sA('talla', e.target.value.trim().toUpperCase()) }}
                  placeholder="Otra talla (ej. XXL, 38, Única)" style={{ ...iS(G), flex: 1, marginBottom: 0 }} />
                <button type="button" onClick={guardarTallaEnCategoria} disabled={!otraTalla.trim()}
                  title="Agrega esta talla a la categoría para que quede en la lista"
                  style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.gold, background: otraTalla.trim() ? G.goldLt : '#eee', color: G.goldDk || G.gold, fontSize: 11, fontWeight: 700, cursor: otraTalla.trim() ? 'pointer' : 'default', whiteSpace: 'nowrap' }}>
                  ➕ a la lista
                </button>
              </div>
              {f.atributos?.talla && <p style={{ fontSize: 11, color: G.goldDk || G.gold, margin: '-4px 0 8px', fontWeight: 700 }}>Talla elegida: {f.atributos.talla}</p>}
            </>
          )}

          {attrsDef.map(a => (
            <div key={a.key} style={{ marginBottom: 8 }}>
              <label style={{ fontSize: 11, color: G.muted }}>{a.label}</label>
              {a.tipo === 'select' ? (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {a.opciones.map(op => <button key={op} onClick={() => sA(a.key, op)} style={{ padding: '5px 9px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: f.atributos?.[a.key] === op ? G.gold : G.goldSf, color: f.atributos?.[a.key] === op ? '#fff' : G.goldDk }}>{op}</button>)}
                </div>
              ) : <input value={f.atributos?.[a.key] || ''} onChange={e => sA(a.key, e.target.value)} style={iS(G)} />}
            </div>
          ))}

          {catSel && tallas.length > 0 && !attrsDef.find(a => a.key === 'genero') && (
            <><label style={{ fontSize: 11, color: G.muted }}>Género</label>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                {['Mujer', 'Hombre', 'Unisex', 'Niño', 'Niña', 'Unisex infantil', 'Sin Género'].map(g => <button key={g} onClick={() => sA('genero', g)} style={{ flex: '1 0 30%', padding: 7, borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: f.atributos?.genero === g ? G.gold : G.goldSf, color: f.atributos?.genero === g ? '#fff' : G.goldDk }}>{g}</button>)}
              </div></>
          )}

          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 2 }}>
            <label style={{ fontSize: 11, color: errFields.includes('color') ? G.err : G.muted, fontWeight: errFields.includes('color') ? 700 : 400 }}>
              Color {errFields.includes('color') && '⚠ obligatorio'}
            </label>
            <button onClick={() => setShowNewCol(!showNewCol)} style={{ fontSize: 10, color: G.gold, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}>+ Nuevo</button>
          </div>
          {showNewCol && (
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <input value={newColName} onChange={e => setNewColName(e.target.value)} placeholder="Nuevo color" style={{ flex: 1, ...iS(G), marginBottom: 0 }} />
              <button onClick={crearColRapido} disabled={!newColName.trim()} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: newColName.trim() ? G.gold : '#ccc', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>Crear</button>
              <button onClick={() => { setShowNewCol(false); setNewColName('') }} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 11, cursor: 'pointer' }}>✕</button>
            </div>
          )}
          <input value={f.color} onChange={e => { s('color', e.target.value); setColSrch(e.target.value) }} placeholder="Escribe o selecciona..." style={iE('color')} />
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 4, marginTop: 4 }}>
            <button onClick={() => { s('color', 'Estándar'); setColSrch('') }}
              style={{ padding: '3px 10px', borderRadius: 10, border: '1px solid ' + G.gold, background: f.color === 'Estándar' ? G.gold : G.goldSf, color: f.color === 'Estándar' ? '#fff' : G.goldDk, fontSize: 10, cursor: 'pointer', fontWeight: 700 }}>
              ✓ Estándar
            </button>
            {colSrch && colsFilt.slice(0, 12).map(c => <button key={c.id} onClick={() => { s('color', c.nombre); setColSrch('') }} style={{ padding: '3px 8px', borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', fontSize: 10, cursor: 'pointer' }}>{c.nombre}</button>)}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio Costo (S/) c/u — opcional</label>
              <input value={f.precio_costo} onChange={e => s('precio_costo', e.target.value)} type="number" placeholder="0" style={iS(G)} /></div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, color: errFields.includes('precio_venta') ? G.err : G.muted, fontWeight: errFields.includes('precio_venta') ? 700 : 400 }}>
                Precio Venta (S/) c/u {errFields.includes('precio_venta') && '⚠'}
              </label>
              <input value={f.precio_venta} onChange={e => s('precio_venta', e.target.value)} type="number" placeholder="0" style={iE('precio_venta')} />
              {precioEsDefecto && catSel && <p style={{ fontSize: 10, color: G.goldDk || G.gold, margin: '-4px 0 6px' }}>Precio por defecto de {catSel.nombre} (puedes cambiarlo)</p>}
            </div>
          </div>
          {!f.sin_stock && (
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, color: errFields.includes('cantidad') ? G.err : G.muted, fontWeight: errFields.includes('cantidad') ? 700 : 400 }}>
                Cantidad {errFields.includes('cantidad') && '⚠ obligatoria'}
              </label>
              <input value={f.cantidad} onChange={e => s('cantidad', e.target.value)} type="number" style={iE('cantidad')} />
            </div>
          </div>
          )}
          {/* Multidiseño: misma prenda, varios colores/diseños dentro de la cantidad */}
          {!f.sin_stock && ((parseInt(f.cantidad) || 0) > 1 || f.multidiseno) && (
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px', margin: '0 0 8px', borderRadius: 8, background: f.multidiseno ? G.goldLt : '#fafafa', border: '1px solid ' + (f.multidiseno ? G.gold : G.border), cursor: 'pointer' }}>
              <input type="checkbox" checked={!!f.multidiseno} onChange={e => s('multidiseno', e.target.checked)} style={{ width: 18, height: 18, marginTop: 1 }} />
              <span style={{ fontSize: 13 }}>
                <b>🎨 Multidiseño</b> — las {parseInt(f.cantidad) || ''} prendas son iguales pero de distinto color o diseño
                {f.multidiseno && <span style={{ display: 'block', fontSize: 11, color: G.goldDk || G.gold, marginTop: 2 }}>📸 Sube una foto de cada diseño (la primera es la principal).</span>}
                {f.multidiseno && (parseInt(f.cantidad) || 0) <= 1 && <span style={{ display: 'block', fontSize: 11, color: G.err, marginTop: 2 }}>Con cantidad 1 no se guarda como multidiseño.</span>}
              </span>
            </label>
          )}

          <label style={{ fontSize: 11, color: G.muted }}>{esBelleza ? 'Nombre del producto (el que va en la web)' : 'Nombre (auto-generado)'}</label>
          {esBelleza ? (
            <>
              <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
                <input value={f.nombre} onChange={e => s('nombre', e.target.value)} placeholder="Ej: Crema de manos Ekos Castaña Natura 75g" style={{ ...iS(G), flex: 1 }} />
                <button onClick={sugerirNombre} disabled={varita} title="Que la IA lea la foto y sugiera el nombre"
                  style={{ padding: '0 14px', borderRadius: 8, border: 'none', background: varita ? '#c4b5fd' : '#7c3aed', color: '#fff', fontSize: 16, fontWeight: 800, cursor: varita ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                  {varita ? '⏳' : '✨'}
                </button>
              </div>
              <p style={{ fontSize: 10, color: G.muted, margin: '4px 0 0' }}>✨ = la IA lee la foto y te sugiere el nombre. Primero carga la foto.</p>
              {/* Marca (sugerida por la varita, editable) */}
              <label style={{ fontSize: 11, color: G.muted, display: 'block', marginTop: 8 }}>Marca</label>
              <input value={f.marca || ''} onChange={e => s('marca', e.target.value)} placeholder="Ej: Natura, Ésika, Unique" style={iS(G)} />
            </>
          ) : (
            <>
              <input value={f.nombre} onChange={e => s('nombre', e.target.value)} style={iS(G)} />
              {/* Marca (ropa): va en el nombre y sirve de filtro; sugiere las ya usadas para escribirlas igual */}
              <label style={{ fontSize: 11, color: G.muted, display: 'block', marginTop: 8 }}>Marca — opcional</label>
              <input list="marcas-usadas" value={f.marca || ''} onChange={e => s('marca', e.target.value)}
                onBlur={e => { const m = marcaOficial(e.target.value); if (m !== (f.marca || '')) s('marca', m) }}
                placeholder="Ej: Zara, H&M, Nike (si la etiqueta trae marca)" style={iS(G)} />
              <datalist id="marcas-usadas">{marcasUsadas.map(m => <option key={m} value={m} />)}</datalist>
            </>
          )}

          <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
            <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Observación — opcional</label>
              <textarea value={f.observacion} onChange={e => s('observacion', e.target.value)} rows={2} style={{ ...iS(G), resize: 'vertical' }} /></div>
            <VoiceBtn onResult={t => s('observacion', (f.observacion ? f.observacion + ' ' : '') + t)} />
          </div>
        </Crd>

        {/* Visibilidad en la página web */}
        <Crd title="🌐 Página web">
          {/* El checkbox "Mostrar en la web" solo lo ve la dueña. Los productos del
              consignante entran ocultos y la dueña los aprueba. */}
          {consign ? (
            <div style={{ background: '#FFF8E7', border: '1px solid #F5A623', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
              <p style={{ fontSize: 12, color: '#B45309', fontWeight: 600, margin: 0 }}>🕓 Tu producto quedará guardado y será revisado antes de salir a la web.</p>
            </div>
          ) : (
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '8px 0' }}>
            <input type="checkbox" checked={f.mostrar_en_web !== false} onChange={e => s('mostrar_en_web', e.target.checked)}
              style={{ width: 18, height: 18, accentColor: G.gold, cursor: 'pointer' }} />
            <div>
              <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Mostrar en la web</p>
              <p style={{ fontSize: 11, color: G.muted, margin: 0 }}>Si lo desactivas, no aparece en la página aunque tenga stock</p>
            </div>
          </label>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '8px 0' }}>
            <input type="checkbox" checked={!!f.destacado} onChange={e => s('destacado', e.target.checked)}
              style={{ width: 18, height: 18, accentColor: G.gold, cursor: 'pointer' }} />
            <div>
              <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>⭐ Producto destacado</p>
              <p style={{ fontSize: 11, color: G.muted, margin: 0 }}>Aparece en la sección "Productos destacados"</p>
            </div>
          </label>

          {/* Campos extra para la línea Belleza (dueña o consignante) */}
          {esBelleza && <div style={{ borderTop: '1px solid ' + G.border, marginTop: 8, paddingTop: 10 }}>
            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>📝 Detalle para la web — opcional</label>
            <textarea value={f.detalle_web} onChange={e => s('detalle_web', e.target.value)} rows={3}
              placeholder="Ej: Perfume floral femenino, notas de jazmín y vainilla. Larga duración."
              style={{ ...iS(G), resize: 'vertical' }} />
            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>🔗 Link de más información — opcional</label>
            <input value={f.link_info} onChange={e => s('link_info', e.target.value)} type="url"
              placeholder="https://... (catálogo Natura, Yanbal, etc.)" style={iS(G)} />
          </div>}

          {/* ── CATÁLOGO DE PEDIDOS (PDF) ── disponible en Belleza */}
          {esBelleza && <div style={{ borderTop: '1px solid ' + G.border, marginTop: 8, paddingTop: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '4px 0' }}>
              <input type="checkbox" checked={!!f.es_catalogo} onChange={e => s('es_catalogo', e.target.checked)}
                style={{ width: 18, height: 18, accentColor: '#7c3aed', cursor: 'pointer' }} />
              <div>
                <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>📖 Es un catálogo de pedidos</p>
                <p style={{ fontSize: 11, color: G.muted, margin: 0 }}>Sube un PDF (ej: catálogo Natura). El cliente navega las páginas y marca lo que quiere.</p>
              </div>
            </label>

            {f.es_catalogo && <div style={{ marginTop: 8 }}>
              <input ref={pdfRef} key={'pdf' + fileKey} type="file" accept="application/pdf,.pdf" onChange={onPdfSelect} style={{ display: 'none' }} />
              <button type="button" onClick={() => pdfRef.current?.click()} disabled={!!pdfProgreso}
                style={{ width: '100%', padding: 12, borderRadius: 10, border: '1px dashed #7c3aed', background: '#f5f3ff', color: '#7c3aed', fontSize: 13, fontWeight: 700, cursor: pdfProgreso ? 'default' : 'pointer' }}>
                {pdfProgreso ? `⏳ Procesando página ${pdfProgreso.hecha}/${pdfProgreso.total || '…'}` : '📄 Subir PDF del catálogo'}
              </button>

              {(paginasExist.length > 0 || paginasCat.length > 0) && (
                <div style={{ marginTop: 10 }}>
                  <p style={{ fontSize: 11, color: G.muted, fontWeight: 600, margin: '0 0 6px' }}>
                    Páginas del catálogo ({paginasExist.length + paginasCat.length})
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                    {paginasExist.map(pag => (
                      <div key={'e' + pag.id} style={{ position: 'relative' }}>
                        <img src={pag.url} alt="" style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 6, border: pag.es_oferta ? '2px solid #f59e0b' : '1px solid ' + G.border }} />
                        <span style={{ position: 'absolute', bottom: 2, left: 2, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 9, padding: '1px 5px', borderRadius: 4 }}>{pag.numero}</span>
                        <button type="button" onClick={() => quitarPaginaExist(pag)} style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, border: 'none', background: G.err, color: '#fff', fontSize: 11, cursor: 'pointer', lineHeight: 1 }}>×</button>
                        <button type="button" onClick={() => toggleOfertaPag(pag)} title={pag.es_oferta ? 'Quitar de ofertas' : 'Marcar como oferta'} style={{ position: 'absolute', bottom: 2, right: 2, padding: '2px 6px', borderRadius: 6, border: 'none', background: pag.es_oferta ? '#f59e0b' : 'rgba(255,255,255,.85)', color: pag.es_oferta ? '#fff' : '#f59e0b', fontSize: 10, fontWeight: 800, cursor: 'pointer' }}>{pag.es_oferta ? '🏷️✓' : '🏷️'}</button>
                      </div>
                    ))}
                    {paginasCat.map((pag, i) => (
                      <div key={'n' + i} style={{ position: 'relative' }}>
                        <img src={pag.url} alt="" style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 6, border: '1px solid #7c3aed' }} />
                        <span style={{ position: 'absolute', bottom: 2, left: 2, background: '#7c3aed', color: '#fff', fontSize: 9, padding: '1px 5px', borderRadius: 4 }}>nuevo {pag.numero}</span>
                        <button type="button" onClick={() => quitarPaginaNueva(i)} style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, border: 'none', background: G.err, color: '#fff', fontSize: 11, cursor: 'pointer', lineHeight: 1 }}>×</button>
                      </div>
                    ))}
                  </div>
                  {paginasCat.length > 0 && <p style={{ fontSize: 10, color: '#7c3aed', margin: '6px 0 0' }}>Las páginas nuevas se guardan al presionar Guardar.</p>}
                </div>
              )}

              {/* ── TAGS / MARCAS del catálogo con su página ── */}
              <div style={{ marginTop: 14, borderTop: '1px dashed ' + G.border, paddingTop: 12 }}>
                <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 4px', color: G.text }}>🏷️ Marcas / Tags del catálogo</p>
                <p style={{ fontSize: 11, color: G.muted, margin: '0 0 8px' }}>Crea marcas (ej. Perfumes, Maquillaje) y pon en qué página están. Los nombres se guardan y se reutilizan; al subir otro PDF solo se vacían las páginas.</p>
                {pdfCambiado && <div style={{ background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: 8, padding: '7px 10px', marginBottom: 8 }}>
                  <p style={{ fontSize: 11, color: '#92400E', margin: 0, fontWeight: 600 }}>⚠️ Subiste un PDF nuevo: las páginas se vaciaron. Reasigna la página de cada marca.</p>
                </div>}
                {/* crear tag */}
                <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                  <input value={nuevoTag} onChange={e => setNuevoTag(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); crearTag() } }} placeholder="Nueva marca (ej. Perfumes)" style={{ ...iS(G), marginBottom: 0 }} />
                  <button type="button" onClick={crearTag} style={{ padding: '0 14px', borderRadius: 8, border: 'none', background: '#7c3aed', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>+ Crear</button>
                </div>
                {/* lista de tags con su página */}
                {tagsMaestros.length === 0 ? <p style={{ fontSize: 12, color: G.muted, textAlign: 'center', padding: 8 }}>Aún no hay marcas. Crea la primera.</p>
                  : tagsMaestros.map(tag => (
                    <div key={tag.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: 8, padding: '8px 10px', marginBottom: 6 }}>
                      <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: '#6D28D9' }}>{tag.nombre}</span>
                      <span style={{ fontSize: 11, color: G.muted }}>Pág.</span>
                      <input type="number" min="1" value={tagPaginas[tag.id] ?? ''} onChange={e => setPaginaTag(tag.id, e.target.value)} placeholder="—" style={{ width: 60, padding: '6px 8px', borderRadius: 6, border: '1px solid ' + G.border, fontSize: 13, textAlign: 'center' }} />
                      <button type="button" onClick={() => eliminarTag(tag)} title="Eliminar marca" style={{ width: 28, height: 28, borderRadius: 6, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: 12, cursor: 'pointer' }}>🗑️</button>
                    </div>
                  ))}
              </div>
            </div>}
          </div>}
        </Crd>

        <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          <button onClick={() => guardar(false)} disabled={saving}
            style={{ flex: 1, padding: 14, borderRadius: 12, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
            {saving ? '...' : ep ? '✅ Actualizar' : '✅ Registrar y Salir'}
          </button>
          {!ep && <button onClick={() => guardar(true)} disabled={saving}
            style={{ flex: 1, padding: 14, borderRadius: 12, border: '2px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
            {saving ? '...' : '➕ Registrar y Nuevo'}
          </button>}
        </div>
      </div>
    </div>
  )
}

// build: tags catalogo v1 - 2026-12-11
