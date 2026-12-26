import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../supabase'
import CarritoPage from './CarritoPage'
import PlantillaP1 from './PlantillaP1'
import CatalogoVisor from '../components/CatalogoVisor'

// Solo las columnas que la web pública necesita mostrar (sin costo, sin datos internos de la IA)
const COLS_WEB = 'id,empresa_id,linea_id,categoria_id,origen_id,seccion_id,codigo,nombre,precio_venta,cantidad,color,atributos,observacion,foto_url,activo,oculto,mostrar_en_web,destacado,detalle_web,link_info,es_catalogo,marca,sin_stock,multidiseno,estado_prenda,created_at'

// Resuelve qué tienda mostrar (igual criterio que App.jsx):
//  ?tienda=  → subdominio por parámetro (para probar en vercel.app)
//  *.iaprocesos.com.pe → subdominio
//  dominio propio → columna dominio_propio
const resolverTienda = () => {
  const t = new URLSearchParams(window.location.search).get('tienda')
  if (t) return { tipo: 'subdominio', valor: t.toLowerCase() }
  const hostname = window.location.hostname
  if (hostname.endsWith('iaprocesos.com.pe')) return { tipo: 'subdominio', valor: hostname.split('.')[0] }
  if (hostname.endsWith('vercel.app') || hostname === 'localhost' || hostname === '127.0.0.1')
    return { tipo: 'subdominio', valor: hostname.split('.')[0] }
  // Dominio propio — quitamos el "www." para que coincida con la base
  return { tipo: 'dominio', valor: hostname.replace(/^www\./, '') }
}

// ─── Estadísticas: ID de visitante persistente (para contar únicos) ───
const obtenerVisitorId = () => {
  try {
    let v = localStorage.getItem('lc_visitor')
    if (!v) {
      v = (crypto?.randomUUID?.() || ('v' + Date.now() + Math.random().toString(36).slice(2)))
      localStorage.setItem('lc_visitor', v)
    }
    return v
  } catch { return null }
}

// Registra un evento de producto (ver / agregar / consultar). Dispara y olvida.
const trackEvento = (empresaId, productoId, tipo) => {
  try {
    supabase.from('web_eventos').insert({
      empresa_id: empresaId, producto_id: productoId || null,
      tipo, visitor_id: obtenerVisitorId()
    }).then(() => {}, () => {})
  } catch {}
}

const TESTIMONIOS = [
  { nombre: 'María R.', texto: 'Excelente arena, mi gato la adora. El delivery llegó rapidísimo.', estrellas: 5 },
  { nombre: 'Carlos M.', texto: 'Muy buena atención por WhatsApp. Siempre responden al instante.', estrellas: 5 },
  { nombre: 'Ana L.', texto: 'Los precios son muy accesibles y la calidad es increíble.', estrellas: 5 },
]

const BENEFICIOS = [
  { i: '🚚', t: 'Delivery', s: 'A todo el Perú' },
  { i: '📱', t: 'Yape, Plin, Transferencia', s: 'Pago fácil y seguro' },
  { i: '💬', t: 'Atención directa', s: 'WhatsApp disponible' },
  { i: '⭐', t: 'Calidad garantizada', s: 'Productos seleccionados' },
]

export default function PublicCatalogPage({ onIntranet }) {
  // Protección básica de las fotos en la web pública: sin menú de "guardar imagen", sin arrastrar
  useEffect(() => {
    const bloquear = (e) => { if (e.target && e.target.tagName === 'IMG') e.preventDefault() }
    document.addEventListener('contextmenu', bloquear)
    document.addEventListener('dragstart', bloquear)
    const st = document.createElement('style')
    st.textContent = 'img{-webkit-user-drag:none;user-drag:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}'
    document.head.appendChild(st)
    return () => { document.removeEventListener('contextmenu', bloquear); document.removeEventListener('dragstart', bloquear); st.remove() }
  }, [])
  const [config, setConfig] = useState(null)
  const [prods, setProds] = useState([])
  const [lineas, setLineas] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [carrito, setCarrito] = useState([])
  const [verCarrito, setVerCarrito] = useState(false)
  const [cantModal, setCantModal] = useState(null)
  const [catalogoAbierto, setCatalogoAbierto] = useState(null) // producto-catálogo en el visor
  const [fMarca, setFMarca] = useState([]) // filtro por marca
  const [fCat, setFCat] = useState([])     // filtro por categoría

  useEffect(() => {
    const cargar = async () => {
      const r = resolverTienda()
      // Buscar la config por subdominio o por dominio propio
      let cfg = null, cfgErr = null
      if (r.tipo === 'dominio') {
        const res = await supabase.from('subdominios').select('*,empresas(*),lineas(*)')
          .eq('dominio_propio', r.valor).eq('activo', true).maybeSingle()
        cfg = res.data; cfgErr = res.error
      }
      if (!cfg) {
        const res = await supabase.from('subdominios').select('*,empresas(*),lineas(*)')
          .eq('subdominio', r.valor).eq('activo', true).maybeSingle()
        cfg = res.data; cfgErr = res.error
      }
      if (cfgErr || !cfg) { setError('Catálogo no disponible'); setLoading(false); return }
      setConfig(cfg)
      // Recordar el color de la tienda para la pantalla "Cargando tienda..." de la próxima visita
      try {
        const colCarga = cfg.plantilla === 'chic' ? (cfg.color_secundario || '#D4A537') : '#e5005b'
        localStorage.setItem('color_carga_' + window.location.hostname, colCarga)
      } catch { /* sin almacenamiento */ }

      // ─── Estadísticas: registrar la visita (una vez por carga) ───
      try {
        const vid = obtenerVisitorId()
        supabase.from('web_visitas').insert({
          empresa_id: cfg.empresa_id, subdominio: cfg.subdominio || null,
          visitor_id: vid, user_agent: (navigator.userAgent || '').slice(0, 300)
        }).then(() => {}, () => {})  // dispara y olvida, no bloquea
      } catch {}

      const esPersonalizada = cfg.plantilla && cfg.plantilla !== 'basico'

      if (esPersonalizada) {
        // Plantilla rosa: cargamos TODAS las líneas de la empresa + sus productos.
        //  - mostrar_todas_lineas = true  → todos los productos de la empresa
        //  - false → solo la línea ligada al subdominio (cfg.linea_id)
        const { data: lns } = await supabase.from('lineas').select('*')
          .eq('empresa_id', cfg.empresa_id).eq('activo', true).order('por_defecto', { ascending: false }).order('nombre')
        // Si la web muestra solo su línea, el menú también (no mostrar líneas vacías)
        setLineas((!cfg.mostrar_todas_lineas && cfg.linea_id) ? (lns || []).filter(l => String(l.id) === String(cfg.linea_id)) : (lns || []))
        let q = supabase.from('productos').select(COLS_WEB + ',categorias(nombre),lineas(nombre),origenes(whatsapp,es_consignante,nombre),fotos_producto(url,tipo,orden,created_at)')
          .eq('empresa_id', cfg.empresa_id)
          .eq('activo', true).eq('oculto', false).eq('mostrar_en_web', true)
          .order('created_at', { ascending: false })
        if (!cfg.mostrar_todas_lineas && cfg.linea_id) q = q.eq('linea_id', cfg.linea_id)
        const { data: ps } = await q
        // Fotos secundarias EDITADAS (las originales nunca salen en la web)
        ;(ps || []).forEach(p => { p.fotos_extra = (p.fotos_producto || []).filter(f => f.tipo === 'editada' && f.url !== p.foto_url).sort((a, b) => (a.orden || 0) - (b.orden || 0) || String(a.created_at).localeCompare(String(b.created_at))).map(f => f.url); delete p.fotos_producto })
        // Mostrar los que tienen stock, los "bajo pedido" (sin_stock) o los catálogos de pedido
        setProds((ps || []).filter(p => p.cantidad > 0 || p.sin_stock || p.es_catalogo))
        setLoading(false)
        return
      }

      // Diseño básico (El Miau): solo la línea del subdominio
      const { data: ps } = await supabase
        .from('productos').select(COLS_WEB + ',categorias(nombre),origenes(whatsapp,es_consignante,nombre)')
        .eq('empresa_id', cfg.empresa_id).eq('linea_id', cfg.linea_id)
        .eq('activo', true).eq('oculto', false).order('created_at', { ascending: false })
      setProds((ps || []).filter(p => p.cantidad > 0 || p.sin_stock || p.es_catalogo))
      setLoading(false)
    }
    cargar()
  }, [])

  useEffect(() => {
    if (config?.nombre_tienda) {
      // Título de la pestaña y de los resultados de búsqueda.
      // Usa el subtítulo configurado si existe; si no, una frase neutra.
      document.title = `${config.nombre_tienda}${config.subtitulo_web ? ' — ' + config.subtitulo_web : ' — Catálogo'}`
    }
  }, [config])

  const C = config?.color_primario || '#F5A623'
  const C2 = config?.color_secundario || '#2D7D7D'
  const totalCarrito = carrito.reduce((s, i) => s + i.cantidad, 0)
  const totalPrecio = carrito.reduce((s, i) => s + i.precio_venta * i.cantidad, 0)

  // Filtros que muestra esta web (config.filtros); sin la marca, solo Marca (como siempre)
  const filtrosWeb = Array.isArray(config?.config?.filtros) ? config.config.filtros : ['marca']
  // Marcas y categorías disponibles (para los filtros de la web)
  const marcasDisp = filtrosWeb.includes('marca') ? [...new Set(prods.filter(p => !fCat.length || fCat.includes(p.categorias?.nombre)).map(p => p.marca).filter(Boolean).concat(fMarca))].sort() : []
  const catsDisp = filtrosWeb.includes('categoria') ? [...new Set(prods.filter(p => !fMarca.length || fMarca.includes(p.marca)).map(p => p.categorias?.nombre).filter(Boolean).concat(fCat))].sort() : []

  const fl = prods.filter(p =>
    (!busqueda || p.nombre?.toLowerCase().includes(busqueda.toLowerCase()) ||
      p.codigo?.toLowerCase().includes(busqueda.toLowerCase())) &&
    (!fMarca.length || fMarca.includes(p.marca)) &&
    (!fCat.length || fCat.includes(p.categorias?.nombre))
  )

  const agregarAlCarrito = (prod, cant) => {
    // Si es un producto-catálogo, abrir el visor en lugar de agregarlo directo
    if (prod.es_catalogo) { setCatalogoAbierto(prod); return }
    setCarrito(prev => {
      const existe = prev.find(i => i.id === prod.id)
      if (existe) return prev.map(i => i.id === prod.id ? { ...i, cantidad: i.cantidad + cant } : i)
      return [...prev, { ...prod, cantidad: cant }]
    })
    setCantModal(null)
  }
  // Marca del catálogo → al carrito (cada marca es un ítem propio)
  const agregarMarca = (item) => setCarrito(prev => [...prev, item])
  const quitarMarca = (itemId) => setCarrito(prev => prev.filter(i => i.id !== itemId))
  const marcaEnCarrito = (itemId) => carrito.some(i => i.id === itemId)

  // ── Consulta del catálogo por WhatsApp ──
  // Regla: si todo el catálogo es de UN solo tercero (origen consignante con whatsapp) → va a su whatsapp.
  // Si es mezcla o varios → va al whatsapp de la tienda (config.whatsapp).
  const whatsappDeConsulta = (prodCatalogo) => {
    const og = prodCatalogo?.origenes
    if (og?.es_consignante && og?.whatsapp) return og.whatsapp // es de un tercero con whatsapp propio
    return config?.whatsapp || '' // la tienda
  }
  // Enviar a la consultora: CREA el Pedido de catálogo (queda registrado) Y abre WhatsApp.
  // Recibe los datos del cliente (nombre, teléfono) desde el visor.
  const enviarAConsultora = async (marcas, paginasMarcadas, cliente) => {
    const catProd = catalogoAbierto
    const num = whatsappDeConsulta(catProd)
    const lineas = marcas.map((m, i) => {
      const pr = m.precio ? ` (aprox S/${m.precio})` : ''
      return `${i + 1}. Pág ${m.pagina_numero}: ${m.nota}${pr}`
    }).join('\n')

    // 1) Crear el Pedido de catálogo (estado Pendiente, sin precio) para que la consultora lo vea
    try {
      const empresaId = config?.empresa_id || config?.empresas?.id || catProd?.empresa_id
      const { data: ped, error } = await supabase.from('pedidos').insert({
        empresa_id: empresaId,
        tipo_pedido: 'catalogo',
        estado: 'pendiente',
        nombre_cliente: cliente?.nombre || null,
        telefono_cliente: cliente?.telefono || null,
        nombre_producto: catProd?.nombre || 'Catálogo',
        nota: 'Consulta de catálogo · Págs ' + paginasMarcadas.join(', ') + '\n' + lineas,
        total_pedido: 0,
        consignante_id: (catProd?.origenes?.es_consignante ? catProd?.origen_id : null) || null
      }).select().single()
      // 2) Guardar cada marca como item del pedido. Las imágenes van ALINEADAS con los items
      // (misma posición), usando una imagen de la página como respaldo cuando no hubo recorte.
      if (ped && !error) {
        // Guardamos la PÁGINA COMPLETA para ver el contexto
        const fotos = marcas.map(m => m.pagina_url || m.recorte_subido || '').map(u => u || null)
        if (fotos.filter(Boolean).length) {
          await supabase.from('pedidos').update({ fotos_comprobante: fotos }).eq('id', ped.id).then(() => {}).catch(() => {})
        }
        // Guardamos las COORDENADAS del recorte de cada marca (para dibujar el marco encima de la página).
        // Van como JSON en el campo 'nota' del item, que el visor leerá.
        for (const m of marcas) {
          const caja = (m.w && m.h) ? { x: m.x, y: m.y, w: m.w, h: m.h } : null
          await supabase.from('pedido_items').insert({
            pedido_id: ped.id, producto_id: null,
            codigo: 'CAT-' + m.pagina_numero,
            nombre: `Pág ${m.pagina_numero}: ${m.nota}`,
            cantidad: 1, precio_venta: Number(m.precio) || 0, subtotal: Number(m.precio) || 0,
            nota: caja ? JSON.stringify(caja) : null
          }).then(() => {}).catch(() => {})
        }
      }
    } catch (e) { /* si falla el guardado, igual mandamos el WhatsApp */ }

    // 3) Abrir WhatsApp hacia la consultora con el resumen + datos del cliente
    if (num) {
      const texto =
        `¡Hola! Consulta del catálogo *${catProd?.nombre || ''}*:\n\n` +
        `${lineas}\n\n` +
        `Páginas: ${paginasMarcadas.join(', ')}\n\n` +
        `👤 ${cliente?.nombre || ''} · 📞 ${cliente?.telefono || ''}\n` +
        `¿Me confirmas precios y disponibilidad? Gracias 🙏`
      const url = `https://wa.me/51${String(num).replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`
      window.open(url, '_blank')
    } else {
      alert('¡Listo! Tu consulta fue enviada. La consultora te contactará pronto.')
    }
    setCatalogoAbierto(null)
  }

  if (loading) {
    let colCarga = '#e5005b'
    try {
      colCarga = localStorage.getItem('color_carga_' + window.location.hostname)
        || (window.location.hostname.includes('amychic') ? '#D4A537' : '#e5005b')
    } catch { /* sin almacenamiento */ }
    return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff' }}>
      <style>{`@keyframes lcspin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ textAlign: 'center' }}>
        <div style={{ width: 44, height: 44, border: '4px solid ' + (colCarga === '#e5005b' ? '#f3dce5' : colCarga + '33'), borderTopColor: colCarga, borderRadius: '50%', margin: '0 auto 14px', animation: 'lcspin .8s linear infinite' }} />
        <p style={{ color: colCarga, fontSize: 15, fontWeight: 700 }}>Cargando tienda...</p>
      </div>
    </div>
    )
  }

  if (error) return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', background: '#fff' }}>
      <p style={{ fontSize: 48 }}>🛍️</p>
      <p style={{ fontSize: 18, fontWeight: 600, color: '#e5005b' }}>Catálogo no disponible</p>
    </div>
  )

  // Visor de catálogo (overlay) — se muestra sobre cualquier vista
  const visorCat = catalogoAbierto ? (
    <CatalogoVisor producto={catalogoAbierto} color={C}
      onCerrar={() => setCatalogoAbierto(null)}
      onMarcar={agregarMarca} onQuitar={quitarMarca} enCarrito={marcaEnCarrito}
      onEnviar={enviarAConsultora} />
  ) : null

  if (verCarrito) return (
    <>
      <CarritoPage carrito={carrito} config={config}
        onVolver={() => setVerCarrito(false)}
        onPedidoEnviado={() => { setCarrito([]); setVerCarrito(false) }}
        onQuitar={(id) => setCarrito(prev => prev.filter(i => i.id !== id))}
        onVaciar={() => { setCarrito([]); setVerCarrito(false) }} />
      {visorCat}
    </>
  )

  // Carrito flotante (abajo a la izquierda): siempre a la vista cuando hay productos, por si algo tapa el de arriba
  const carritoFlotante = totalCarrito > 0 ? (
    <button onClick={() => setVerCarrito(true)} aria-label="Ver carrito y terminar compra"
      style={{ position: 'fixed', left: 16, bottom: 20, zIndex: 250, display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px 12px 14px', borderRadius: 40, border: '2px solid #fff', background: '#111', color: '#fff', fontWeight: 800, fontSize: 15, boxShadow: '0 6px 20px rgba(0,0,0,.35)', cursor: 'pointer' }}>
      <span style={{ position: 'relative', fontSize: 22, lineHeight: 1 }}>🛒
        <span style={{ position: 'absolute', top: -8, right: -10, minWidth: 18, height: 18, borderRadius: 9, background: '#e11d48', color: '#fff', fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>{totalCarrito}</span>
      </span>
      <span>Ver carrito · S/ {Number(totalPrecio).toFixed(2)}</span>
    </button>
  ) : null

  // ─── Despacho por plantilla (con datos ya cargados) ───
  // Plantillas con el motor PlantillaP1: 'personalizado_1' (casita, rosa) y 'chic' (negro y dorado)
  if (config && (config.plantilla === 'personalizado_1' || config.plantilla === 'chic')) {
    return (
      <>
        <PlantillaP1
          config={config}
          lineas={lineas}
          productos={prods}
          onAgregar={(p) => { trackEvento(config.empresa_id, p?.id, 'agregar'); agregarAlCarrito(p, 1) }}
          onTrack={(prodId, tipo) => trackEvento(config.empresa_id, prodId, tipo)}
          onVerCarrito={() => setVerCarrito(true)}
          carrito={carrito}
          totalItems={totalCarrito}
          totalPrecio={totalPrecio}
          onIntranet={onIntranet}
        />
        {carritoFlotante}
        {visorCat}
      </>
    )
  }

  const waMensaje = encodeURIComponent('Hola, estoy interesado/a en sus productos de El Miau')
  const waLink = config?.whatsapp
    ? `https://wa.me/51${config.whatsapp.replace(/\D/g, '')}?text=${waMensaje}`
    : null

  return (
    <div style={{ minHeight: '100vh', background: '#fff', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#1A1A1A' }}>

      {/* Modal cantidad */}
      {cantModal && <CantidadModal prod={cantModal} C={C} onAgregar={cant => agregarAlCarrito(cantModal, cant)} onClose={() => setCantModal(null)} />}

      {/* Carrito flotante */}
      {totalCarrito > 0 && (
        <button onClick={() => setVerCarrito(true)} style={{
          position: 'fixed', bottom: 24, right: 20, zIndex: 200,
          background: C, border: 'none', borderRadius: 30, padding: '12px 20px',
          display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
          boxShadow: '0 4px 24px rgba(0,0,0,0.18)', color: '#fff'
        }}>
          <span style={{ fontSize: 20 }}>🛒</span>
          <div style={{ textAlign: 'left' }}>
            <p style={{ fontSize: 11, margin: 0, opacity: 0.85 }}>{totalCarrito} producto{totalCarrito > 1 ? 's' : ''}</p>
            <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>S/{totalPrecio.toFixed(2)}</p>
          </div>
          <span style={{ fontSize: 16 }}>→</span>
        </button>
      )}

      {/* NAV */}
      <nav style={{
        position: 'sticky', top: 0, zIndex: 100,
        background: config?.banner_url ? 'transparent' : C,
        backgroundImage: config?.banner_url ? `url(${config.banner_url})` : 'none',
        backgroundSize: 'cover', backgroundPosition: 'center',
        borderBottom: 'none', padding: '12px 5%',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        overflow: 'hidden'
      }}>
        {/* Huellas decorativas de fondo */}
        <div style={{ position: 'absolute', top: -8, right: '20%', fontSize: 28, opacity: 0.15, transform: 'rotate(20deg)' }}>🐾</div>
        <div style={{ position: 'absolute', bottom: -8, right: '35%', fontSize: 22, opacity: 0.12, transform: 'rotate(-15deg)' }}>🐾</div>
        <div style={{ position: 'absolute', top: 0, left: '30%', fontSize: 20, opacity: 0.1 }}>🐾</div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative' }}>
          {config?.logo_url && <img src={config.logo_url} alt="logo" style={{ height: 38, objectFit: 'contain', borderRadius: 8 }} />}
        </div>
        <div style={{ display: 'flex', gap: 24, fontSize: 14, position: 'relative' }}>
          <a href="#productos" style={{ textDecoration: 'none', color: '#1A1A1A', fontWeight: 700, textShadow: '0 1px 3px rgba(255,255,255,0.8)', background: 'rgba(255,255,255,0.6)', padding: '4px 12px', borderRadius: 20 }}>Productos</a>
          <a href="#contacto" style={{ textDecoration: 'none', color: '#1A1A1A', fontWeight: 700, textShadow: '0 1px 3px rgba(255,255,255,0.8)', background: 'rgba(255,255,255,0.6)', padding: '4px 12px', borderRadius: 20 }}>Contacto</a>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', position: 'relative' }}>
          {waLink && (
            <a href={waLink} target="_blank" rel="noreferrer"
              style={{ background: '#25D366', color: '#fff', padding: '8px 16px', borderRadius: 20, fontSize: 13, fontWeight: 700, textDecoration: 'none', boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }}>
              💬 WhatsApp
            </a>
          )}
          {totalCarrito > 0 && (
            <button onClick={() => setVerCarrito(true)} style={{ background: '#fff', color: C, border: 'none', borderRadius: 20, padding: '8px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.15)' }}>
              🛒 {totalCarrito}
            </button>
          )}
        </div>
      </nav>

      {/* HERO */}
      <section style={{ background: '#FFFDF5', padding: 'clamp(32px, 5vw, 72px) 5% clamp(32px, 5vw, 64px)' }}>
        <style>{`
          .hero-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; max-width: 1100px; margin: 0 auto; }
          .hero-img { border-radius: 24px; overflow: hidden; background: #FFF3DC; min-height: 280px; display: flex; align-items: center; justify-content: center; order: 2; }
          .hero-txt { order: 1; }
          @media (max-width: 700px) {
            .hero-grid { grid-template-columns: 1fr; gap: 24px; }
            .hero-img { min-height: 220px; order: 1; }
            .hero-txt { order: 2; }
          }
        `}</style>
        <div className="hero-grid">
          <div className="hero-txt">
            <span style={{ background: '#FFF3DC', color: '#B86B00', fontSize: 12, padding: '4px 12px', borderRadius: 20, fontWeight: 600 }}>
              🚚 {config?.slogan || 'Delivery a todo el Perú'}
            </span>
            <h1 style={{ fontSize: 'clamp(32px, 5vw, 44px)', fontWeight: 800, lineHeight: 1.12, margin: '18px 0 16px', letterSpacing: -1 }}>
              Lo mejor para<br/><span style={{ color: C }}>tu gato,</span><br/>a tu puerta
            </h1>
            <p style={{ fontSize: 16, color: '#666', lineHeight: 1.7, margin: '0 0 32px', maxWidth: 420 }}>
              Arena, alimentos, accesorios de calidad. Pide hoy y recíbelo cuando lo necesites.
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <a href="#productos" style={{ background: C, color: '#fff', padding: '13px 28px', borderRadius: 10, fontWeight: 700, textDecoration: 'none', fontSize: 15 }}>
                Ver productos
              </a>
              {waLink && (
                <a href={waLink} target="_blank" rel="noreferrer"
                  style={{ background: 'transparent', color: C, border: `2px solid ${C}`, padding: '11px 24px', borderRadius: 10, fontWeight: 600, textDecoration: 'none', fontSize: 15 }}>
                  💬 {config?.whatsapp || 'Contactar'}
                </a>
              )}
            </div>
          </div>
          <div className="hero-img">
            {config?.hero_url
              ? <img src={config.hero_url} alt="El Miau" style={{ width: '100%', height: '100%', minHeight: 220, objectFit: 'cover' }} />
              : config?.banner_url
              ? <img src={config.banner_url} alt="El Miau" style={{ width: '100%', height: '100%', minHeight: 220, objectFit: 'cover' }} />
              : <span style={{ fontSize: 100 }}>🐱</span>
            }
          </div>
        </div>
      </section>

      {/* BENEFICIOS */}
      <section style={{ borderTop: '1px solid #F0F0F0', borderBottom: '1px solid #F0F0F0', background: '#fff' }}>
        <style>{`.ben-grid { display: grid; grid-template-columns: repeat(4,1fr); max-width:1100px; margin:0 auto; padding:0 5%; } @media(max-width:700px){.ben-grid{grid-template-columns:repeat(2,1fr);}}`}</style>
        <div className="ben-grid">
          {BENEFICIOS.map((b, i) => (
            <div key={i} style={{ textAlign: 'center', padding: '28px 12px', borderRight: i % 2 !== 1 && i < 3 ? '1px solid #F0F0F0' : 'none', borderBottom: i < 2 ? '1px solid #F0F0F0' : 'none' }}>
              <p style={{ fontSize: 28, margin: '0 0 8px' }}>{b.i}</p>
              <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 4px' }}>{b.t}</p>
              <p style={{ fontSize: 12, color: '#999', margin: 0 }}>{b.s}</p>
            </div>
          ))}
        </div>
      </section>

      {/* PRODUCTOS */}
      <section id="productos" style={{ padding: '64px 5%', maxWidth: 1100, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 28, fontWeight: 800, margin: '0 0 4px', letterSpacing: -0.5 }}>Productos disponibles</h2>
            <p style={{ fontSize: 14, color: '#999', margin: 0 }}>{fl.length} productos</p>
          </div>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar producto..."
            style={{ padding: '10px 16px', borderRadius: 30, border: '1px solid #E0E0E0', fontSize: 14, width: 220, outline: 'none' }} />
        </div>

        {/* Filtro por categoría */}
        {catsDisp.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button onClick={() => setFCat([])} style={{ padding: '6px 16px', borderRadius: 20, border: '1px solid ' + (!fCat.length ? C : '#E0E0E0'), background: !fCat.length ? C : '#fff', color: !fCat.length ? '#fff' : '#555', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Todas las categorías</button>
            {catsDisp.map(c => (
              <button key={c} onClick={() => setFCat(fCat.includes(c) ? fCat.filter(x => x !== c) : [...fCat, c])} style={{ padding: '6px 16px', borderRadius: 20, border: '1px solid ' + (fCat.includes(c) ? C : '#E0E0E0'), background: fCat.includes(c) ? C : '#fff', color: fCat.includes(c) ? '#fff' : '#555', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{c}</button>
            ))}
          </div>
        )}
        {/* Filtro por marca */}
        {marcasDisp.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
            <button onClick={() => setFMarca([])} style={{ padding: '6px 16px', borderRadius: 20, border: '1px solid ' + (!fMarca.length ? C : '#E0E0E0'), background: !fMarca.length ? C : '#fff', color: !fMarca.length ? '#fff' : '#555', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Todas las marcas</button>
            {marcasDisp.map(m => (
              <button key={m} onClick={() => setFMarca(fMarca.includes(m) ? fMarca.filter(x => x !== m) : [...fMarca, m])} style={{ padding: '6px 16px', borderRadius: 20, border: '1px solid ' + (fMarca.includes(m) ? C : '#E0E0E0'), background: fMarca.includes(m) ? C : '#fff', color: fMarca.includes(m) ? '#fff' : '#555', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{m}</button>
            ))}
          </div>
        )}

        {fl.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 60, color: '#999' }}>
            <p style={{ fontSize: 48 }}>😿</p>
            <p>No hay productos disponibles</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 20 }}>
            {fl.map(p => {
              const enCarrito = carrito.find(i => i.id === p.id)
              return (
                <div key={p.id} style={{ background: '#fff', borderRadius: 16, border: enCarrito ? `2px solid ${C}` : '1px solid #F0F0F0', overflow: 'hidden', transition: 'box-shadow 0.2s' }}>
                  <div style={{ position: 'relative', paddingTop: '100%', background: '#FFF8EE' }}>
                    {p.foto_url
                      ? <img src={p.foto_url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 52, opacity: 0.3 }}>🐱</div>
                    }
                    {enCarrito && (
                      <div style={{ position: 'absolute', top: 10, right: 10, background: C, color: '#fff', borderRadius: 12, padding: '3px 10px', fontSize: 12, fontWeight: 700 }}>
                        ×{enCarrito.cantidad}
                      </div>
                    )}
                  </div>
                  <div style={{ padding: '14px 14px 16px' }}>
                    <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 3px', lineHeight: 1.3 }}>{p.nombre}</p>
                    {p.color && <p style={{ fontSize: 12, color: '#999', margin: '0 0 10px' }}>{p.color}</p>}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 20, fontWeight: 800, color: C }}>S/{p.precio_venta}</span>
                      <button onClick={() => setCantModal(p)}
                        style={{ background: C, color: '#fff', border: 'none', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                        {enCarrito ? '+ Más' : 'Agregar'}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* TESTIMONIOS */}
      <section style={{ background: '#FFFDF5', borderTop: '1px solid #F0F0F0', padding: '64px 5%' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto' }}>
          <h2 style={{ fontSize: 28, fontWeight: 800, margin: '0 0 8px', textAlign: 'center', letterSpacing: -0.5 }}>Lo que dicen nuestros clientes</h2>
          <p style={{ textAlign: 'center', color: '#999', fontSize: 14, margin: '0 0 40px' }}>Más de 100 familias confían en El Miau</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 20 }}>
            {TESTIMONIOS.map((t, i) => (
              <div key={i} style={{ background: '#fff', borderRadius: 16, border: '1px solid #F0F0F0', padding: '20px 22px' }}>
                <p style={{ color: C, fontSize: 18, margin: '0 0 10px' }}>{'★'.repeat(t.estrellas)}</p>
                <p style={{ fontSize: 14, color: '#555', lineHeight: 1.65, margin: '0 0 14px' }}>"{t.texto}"</p>
                <p style={{ fontSize: 13, fontWeight: 700, margin: 0 }}>{t.nombre}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CONTACTO */}
      <section id="contacto" style={{ background: '#fff', borderTop: '1px solid #F0F0F0', padding: '64px 5%' }}>
        <div style={{ maxWidth: 600, margin: '0 auto', textAlign: 'center' }}>
          <h2 style={{ fontSize: 28, fontWeight: 800, margin: '0 0 8px', letterSpacing: -0.5 }}>¿Tienes alguna consulta?</h2>
          <p style={{ color: '#999', fontSize: 14, margin: '0 0 32px' }}>Escríbenos directamente y te respondemos al instante</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            {waLink && (
              <a href={waLink} target="_blank" rel="noreferrer"
                style={{ background: '#25D366', color: '#fff', padding: '13px 28px', borderRadius: 10, fontWeight: 700, textDecoration: 'none', fontSize: 15 }}>
                💬 Escribir por WhatsApp
              </a>
            )}
            {config?.facebook_url && (
              <a href={config.facebook_url} target="_blank" rel="noreferrer"
                style={{ background: '#1877F2', color: '#fff', padding: '13px 28px', borderRadius: 10, fontWeight: 700, textDecoration: 'none', fontSize: 15 }}>
                📘 Facebook
              </a>
            )}
          </div>
          {config?.direccion && <p style={{ color: '#999', fontSize: 13, margin: '24px 0 0' }}>📍 {config.direccion}</p>}
          {config?.email && <p style={{ color: '#999', fontSize: 13, margin: '4px 0 0' }}>✉️ {config.email}</p>}
        </div>
      </section>

      {/* FOOTER */}
      <footer style={{ background: '#1A1A1A', padding: '32px 5%' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <p style={{ color: C, fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>{config?.nombre_tienda || 'El Miau'} 🐾</p>
            {config?.direccion && <p style={{ color: '#666', fontSize: 12, margin: 0 }}>📍 {config.direccion}</p>}
          </div>
          <button onClick={onIntranet} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', color: '#666', padding: '8px 18px', borderRadius: 20, fontSize: 11, cursor: 'pointer' }}>
            🔐 Acceso Intranet
          </button>
          <p style={{ color: '#333', fontSize: 11, width: '100%', margin: '8px 0 0' }}>
            Powered by <span style={{ color: C }}>La Casita del Ahorro</span>
          </p>
        </div>
      </footer>
      {visorCat}
    </div>
  )
}

function CantidadModal({ prod, C, onAgregar, onClose }) {
  const [cant, setCant] = useState(1)
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div style={{ background: '#fff', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 480, padding: 24, boxShadow: '0 -4px 30px rgba(0,0,0,0.15)' }}>
        <div style={{ display: 'flex', gap: 14, marginBottom: 20 }}>
          {prod.foto_url && <img src={prod.foto_url} alt="" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12 }} />}
          <div style={{ flex: 1 }}>
            <p style={{ fontSize: 16, fontWeight: 700, margin: '0 0 3px' }}>{prod.nombre}</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: C, margin: 0 }}>S/{prod.precio_venta}</p>
          </div>
        </div>
        <p style={{ fontSize: 14, fontWeight: 700, textAlign: 'center', margin: '0 0 14px', color: '#666' }}>¿Cuántos quieres?</p>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 24, marginBottom: 16 }}>
          <button onClick={() => setCant(Math.max(1, cant - 1))}
            style={{ width: 46, height: 46, borderRadius: 23, border: `2px solid ${C}`, background: 'transparent', color: C, fontSize: 24, cursor: 'pointer', fontWeight: 700 }}>−</button>
          <span style={{ fontSize: 34, fontWeight: 800, minWidth: 48, textAlign: 'center' }}>{cant}</span>
          <button onClick={() => setCant(cant + 1)}
            style={{ width: 46, height: 46, borderRadius: 23, border: 'none', background: C, color: '#fff', fontSize: 24, cursor: 'pointer', fontWeight: 700 }}>+</button>
        </div>
        <p style={{ textAlign: 'center', fontSize: 14, color: '#888', margin: '0 0 18px' }}>
          Subtotal: <strong style={{ color: C }}>S/{(prod.precio_venta * cant).toFixed(2)}</strong>
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: 14, borderRadius: 12, border: '1px solid #E0E0E0', background: '#fff', fontSize: 14, cursor: 'pointer', color: '#666' }}>Cancelar</button>
          <button onClick={() => onAgregar(cant)}
            style={{ flex: 2, padding: 14, borderRadius: 12, border: 'none', background: C, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
            🛒 Agregar al carrito
          </button>
        </div>
      </div>
    </div>
  )
}
