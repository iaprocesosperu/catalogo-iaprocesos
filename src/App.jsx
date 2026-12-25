import { useState, useEffect } from 'react'
import { supabase } from './supabase'
import { G } from './constants'
import { NavBar } from './components/index'
import CatalogoScreen from './screens/CatalogoScreen'
import RegistrarScreen from './screens/RegistrarScreen'
import BuscarScreen from './screens/BuscarScreen'
import VentaScreen from './screens/VentaScreen'
import GananciasScreen from './screens/GananciasScreen'
import { SubMenu, OrigenesScr, CatsScr, MantScr, ClientesScr, StockScr, HistorialScr, ListasTallasScr, SeccionesScr, PedidosScr, InventarioScr, ConciliacionScr, MarketingScr, PromoCreatorScr, ProveedoresScr, ReporteOrigenesScr, PublicacionesScr, ProgramadorScr, GruposScr, ConfigIAScr, EquivTallaScr, PreciosDefectoScr, MarcasScr } from './screens/OtrasScreens'
import PublicProductPage from './screens/PublicProductPage'
import PublicCatalogPage from './screens/PublicCatalogPage'
import PaginaWebScr from './screens/PaginaWebScr'
import PromoPage from './screens/PromoPage'

/* ═══ DETECCIÓN ═══ */
// Un celular/tablet (pantalla táctil) SIEMPRE usa el layout móvil, aunque
// reporte un ancho grande (algunos Android reportan >768). Y cualquier
// ventana angosta también. Así nunca se muestra el menú lateral fijo que
// aplastaba el contenido en celulares.
const getIsMobile = () => {
  const esTactil = typeof window !== 'undefined' && (('ontouchstart' in window) || (navigator.maxTouchPoints > 0))
  const angosta = window.innerWidth <= 820
  return angosta || (esTactil && window.innerWidth <= 1024)
}

const SUBDOMINIOS_PUBLICOS = ['lacasita', 'amychic', 'elmiau']
// Resuelve la "tienda" de 3 formas:
//  1) ?tienda=lacasita  → para PROBAR en catalogo-iaprocesos.vercel.app antes de propagar DNS
//  2) subdominio de iaprocesos.com.pe  (lacasita.iaprocesos.com.pe)
//  3) dominio propio  (lacasitadelahorro.com) → devuelve el hostname completo
const getSubdominio = () => {
  // 1) Parámetro de prueba
  const t = new URLSearchParams(window.location.search).get('tienda')
  if (t) return t.toLowerCase()
  const hostname = window.location.hostname
  if (hostname === 'localhost' || hostname === '127.0.0.1') return null
  // 2) Subdominio dentro de iaprocesos.com.pe
  if (hostname.endsWith('iaprocesos.com.pe')) {
    const sub = hostname.split('.')[0]
    return SUBDOMINIOS_PUBLICOS.includes(sub) ? sub : null
  }
  // Dominio de Vercel sin ?tienda= → intranet (NO público)
  if (hostname.endsWith('vercel.app')) return null
  // 3) Dominio propio (lacasitadelahorro.com, etc.) — sin el "www."
  return hostname.replace(/^www\./, '')
}

/* ═══ LOGIN ═══ */
function AccessScreen({ login, loading }) {
  const [k, setK] = useState('')
  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg,#1A1A1A,#2D2D2D)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ fontSize: 48, marginBottom: 8 }}>🔑</div>
      <h1 style={{ color: G.gold, fontSize: 24, fontWeight: 800, margin: '0 0 4px' }}>IA <span style={{ color: '#E8E8E8' }}>CATALOGO</span></h1>
      <p style={{ color: '#999', fontSize: 13, marginBottom: 32 }}>Acceso Intranet</p>
      <input value={k} onChange={e => setK(e.target.value.toUpperCase())} placeholder="CLAVE"
        style={{ width: '100%', maxWidth: 300, padding: 14, borderRadius: 10, border: '2px solid ' + G.gold, background: '#333', color: '#fff', fontSize: 18, fontWeight: 700, textAlign: 'center', letterSpacing: 3, boxSizing: 'border-box' }} />
      <button onClick={() => k && login(k)} disabled={!k || loading}
        style={{ width: '100%', maxWidth: 300, padding: 14, borderRadius: 10, border: 'none', background: k ? G.gold : '#555', color: k ? '#1A1A1A' : '#888', fontSize: 16, fontWeight: 700, cursor: k ? 'pointer' : 'default', marginTop: 12 }}>
        {loading ? 'Verificando...' : 'Entrar'}
      </button>
    </div>
  )
}

/* ═══ APP ═══ */
export default function App() {
  const [scr, setScr] = useState('access')
  const [emp, setEmp] = useState(null)
  const [lineas, setLineas] = useState([])
  const [linAct, setLinAct] = useState(null)
  const [cats, setCats] = useState([])
  const [oris, setOris] = useState([])
  const [cols, setCols] = useState([])
  const [prods, setProds] = useState([])
  const [clis, setClis] = useState([])
  const [vents, setVents] = useState([])
  const [listaTallas, setListaTallas] = useState([])
  const [secciones, setSecciones] = useState([])
  const [pedidos, setPedidos] = useState([])
  const [loading, setLoading] = useState(false)
  const [notif, setNotif] = useState(null)
  const [editP, setEditP] = useState(null)
  const [retorno, setRetorno] = useState(null) // pantalla a la que volver tras guardar en el editor
  const [origenEdit, setOrigenEdit] = useState(null) // origen a abrir en edición desde el reporte
  const [progTab, setProgTab] = useState('horarios') // pestaña inicial del Programador (horarios | grupos | ...)
  const [ventaP, setVentaP] = useState(null)
  const [isMobile, setIsMobile] = useState(getIsMobile())
  // Modo público: muestra catálogo público, false = muestra intranet
  const [modoPublico, setModoPublico] = useState(!!getSubdominio())
  // Modo consignante: si !=null, el usuario entró con clave de un origen consignante
  //  y solo puede administrar los productos de ESE origen.
  const [consign, setConsign] = useState(null)

  useEffect(() => {
    const handleResize = () => setIsMobile(getIsMobile())
    window.addEventListener('resize', handleResize)
    window.addEventListener('orientationchange', handleResize)
    return () => { window.removeEventListener('resize', handleResize); window.removeEventListener('orientationchange', handleResize) }
  }, [])

  const notify = (m, t = 'success') => { setNotif({ m, t }); setTimeout(() => setNotif(null), 3500) }

  useEffect(() => {
    const h = () => { if (scr !== 'catalogo' && scr !== 'access') { setScr('catalogo') } else { window.history.pushState(null, '', window.location.href) } }
    window.history.pushState(null, '', window.location.href)
    window.addEventListener('popstate', h)
    return () => window.removeEventListener('popstate', h)
  }, [scr])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('share') === 'true') { setScr('registrar') }
  }, [])

  useEffect(() => {
    // Solo auto-login si no estamos en modo público
    if (!modoPublico) {
      const k = localStorage.getItem('ia_key'); if (k) loginKey(k)
    }
  }, [modoPublico])

  const loginKey = async (k) => {
    setLoading(true)
    // 1) ¿Es clave de empresa (dueña)? → acceso completo
    const { data } = await supabase.from('empresas').select('*').eq('access_key', k).eq('activo', true).single()
    if (data) {
      setConsign(null)
      setEmp(data); localStorage.setItem('ia_key', k); await loadAll(data.id, null); setScr('catalogo')
      setLoading(false); return
    }
    // 2) ¿Es clave de un ORIGEN consignante? → acceso solo a lo suyo
    const { data: cons } = await supabase.from('origenes')
      .select('*').eq('access_key', k).eq('es_consignante', true).eq('activo', true).single()
    if (cons) {
      const { data: empDueña } = await supabase.from('empresas').select('*').eq('id', cons.empresa_id).single()
      if (empDueña) {
        // Resolver el tercero enlazado a este origen (para filtrar ventas/clientes por tercero_id)
        const { data: terc } = await supabase.from('terceros').select('id').eq('origen_id', cons.id).maybeSingle()
        const consCompleto = { ...cons, tercero_id: terc?.id || null }
        setConsign(consCompleto)
        setEmp(empDueña); localStorage.setItem('ia_key', k); await loadAll(empDueña.id, consCompleto); setScr('catalogo')
        setLoading(false); return
      }
    }
    notify('Clave inválida', 'error'); localStorage.removeItem('ia_key')
    setLoading(false)
  }
  const logout = () => { localStorage.removeItem('ia_key'); setEmp(null); setConsign(null); setScr('access'); setModoPublico(!!getSubdominio()) }

  const loadAll = async (eid, consArg) => {
    const id = eid || emp?.id; if (!id) return
    // Si es consignante, se pasa su origen para filtrar todo a lo suyo.
    const c = consArg !== undefined ? consArg : consign
    const oid = c?.id || null          // su origen
    const tid = c?.tercero_id || null  // su tercero (dueño de sus ventas/clientes)
    const clid = c?.linea_id || null   // su línea (Belleza)

    // Productos: solo los de su origen cuando es consignante
    let qProd = supabase.from('productos').select('*,categorias(nombre),origenes(nombre),lineas(nombre),secciones(nombre)').eq('empresa_id', id).eq('activo', true)
    if (oid) qProd = qProd.eq('origen_id', oid)
    // Ventas: solo las de su origen
    let qVent = supabase.from('ventas').select('*,clientes(nombre),proveedores(nombre),origenes(nombre),productos(foto_url,es_generico)').eq('empresa_id', id)
    // El tercero ve solo SUS ventas. Filtra por tercero_id (robusto: la venta
    // rápida ahora siempre graba el tercero). Fallback a origen_id para ventas
    // viejas que aún no tienen tercero_id (quedan cubiertas por el backfill SQL).
    if (tid) qVent = qVent.or(`tercero_id.eq.${tid},and(tercero_id.is.null,origen_id.eq.${oid})`)
    else if (oid) qVent = qVent.eq('origen_id', oid)
    // Líneas y categorías: solo su línea cuando es consignante
    let qLin = supabase.from('lineas').select('*').eq('empresa_id', id).eq('activo', true)
    let qCat = supabase.from('categorias').select('*').eq('empresa_id', id).eq('activo', true)
    if (clid) { qLin = qLin.eq('id', clid); qCat = qCat.eq('linea_id', clid) }
    // Orígenes: solo el suyo cuando es consignante
    let qOri = supabase.from('origenes').select('*').eq('empresa_id', id).eq('activo', true)
    if (oid) qOri = qOri.eq('id', oid)
    // Pedidos: solo los que incluyen productos del consignante cuando aplica
    let qPed = supabase.from('pedidos').select('*').eq('empresa_id', id)
    if (oid) qPed = qPed.eq('consignante_id', oid)
    // Clientes: el tercero ve SOLO sus clientes (tercero_id = el suyo).
    // La dueña ve todos (sin filtro). Catálogo de clientes propio por tercero.
    let qCli = supabase.from('clientes').select('*').eq('empresa_id', id).eq('activo', true)
    if (tid) qCli = qCli.eq('tercero_id', tid)
    // Catálogos de apoyo: el tercero ve solo los suyos; la dueña ve todos.
    let qCol = supabase.from('colores').select('*').eq('empresa_id', id).eq('activo', true)
    if (tid) qCol = qCol.eq('tercero_id', tid)
    let qLt = supabase.from('listas_tallas').select('*').eq('activo', true)
    if (tid) qLt = qLt.eq('tercero_id', tid)
    let qSec = supabase.from('secciones').select('*').eq('empresa_id', id).eq('activo', true)
    if (tid) qSec = qSec.eq('tercero_id', tid)

    const [ln, ct, or, co, pr, cl, ve, lt, sc, pd] = await Promise.all([
      qLin.order('por_defecto', { ascending: false }).order('nombre'), // la línea por defecto sale primero
      qCat.order('nombre'),
      qOri.order('nombre'),
      qCol.order('nombre'),
      qProd.order('created_at', { ascending: false }),
      qCli.order('nombre'),
      qVent.order('created_at', { ascending: false }),
      qLt.order('nombre'),
      qSec.order('nombre'),
      qPed.order('created_at', { ascending: false })
    ])
    setLineas(ln.data || []); setCats(ct.data || []); setOris(or.data || []); setCols(co.data || [])
    setProds(pr.data || []); setClis(cl.data || []); setVents(ve.data || [])
    setListaTallas(lt.data || [])
    setSecciones(sc.data || [])
    setPedidos(pd.data || [])
    // El consignante arranca en su línea (Belleza)
    if (ln.data?.length) { if (clid) setLinAct(ln.data[0]); else if (!linAct) setLinAct(ln.data[0]) }
  }

  const eid = emp?.id, lid = linAct?.id
  const tit = `${emp?.nombre || ''} › ${linAct?.nombre || ''}`
  const cF = cats.filter(c => c.linea_id === lid), oF = oris.filter(o => o.linea_id === lid), pF = prods.filter(p => p.linea_id === lid)
  const P = { emp, eid, lid, tit, lineas, linAct, setLinAct, cats: cF, oris: oF, orisAll: oris, cols, prods: pF, allProds: prods, clis, vents, listaTallas, secciones, pedidos, notify, loadAll, scr, setScr, setEditP, setVentaP, logout, G, isMobile, retorno, setRetorno, origenEdit, setOrigenEdit, consign, tabInicial: progTab, setProgTab }

  // Rutas públicas por URL
  if (window.location.pathname.startsWith('/comprar/')) return <PublicProductPage />
  if (window.location.pathname.startsWith('/promo/')) return <PromoPage />

  // Modo público: catálogo de la tienda
  if (modoPublico) return <PublicCatalogPage onIntranet={() => setModoPublico(false)} />

  /* ── INTRANET DESKTOP ── */
  if (!isMobile && emp && scr !== 'access') {
    return (
      <div style={{ display: 'flex', minHeight: '100vh', background: '#F5F5F5' }}>
        <NavBar scr={scr} setScr={setScr} setEditP={setEditP} isMobile={false} consign={consign} emp={emp} />
        <div style={{ flex: 1, marginLeft: 210, height: '100vh', background: G.bg, overflowY: 'auto' }}>
          {notif && (
            <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 10000, background: notif.t === 'success' ? G.ok : G.err, color: '#fff', padding: '10px 20px', borderRadius: 12, fontSize: 14, fontWeight: 600, boxShadow: '0 4px 15px rgba(0,0,0,0.2)' }}>
              {notif.m}
            </div>
          )}
          {scr === 'catalogo'    && <CatalogoScreen {...P} />}
          {scr === 'registrar'   && <RegistrarScreen {...P} editP={editP} />}
          {scr === 'buscar'      && <BuscarScreen {...P} />}
          {scr === 'venta'       && <VentaScreen {...P} prod={ventaP} />}
          {scr === 'ganancias'   && (consign ? <HistorialScr {...P} tit="Mis ventas" /> : <GananciasScreen {...P} />)}
          {scr === 'submenu'     && <SubMenu {...P} />}
          {scr === 'lineas'      && <MantScr tipo="lineas" data={lineas} {...P} />}
          {scr === 'categorias'  && <CatsScr {...P} />}
          {scr === 'origenes'    && <OrigenesScr {...P} />}
          {scr === 'proveedores' && <ProveedoresScr {...P} />}
          {scr === 'reporteOrigenes' && <ReporteOrigenesScr {...P} />}
          {scr === 'colores'     && <MantScr tipo="colores" data={cols} {...P} />}
          {scr === 'clientes'    && <ClientesScr {...P} />}
          {scr === 'stock'       && <StockScr {...P} />}
          {scr === 'historial'   && <HistorialScr {...P} />}
          {scr === 'listaTallas' && <ListasTallasScr {...P} />}
          {scr === 'equivTalla' && <EquivTallaScr {...P} />}
          {scr === 'marcas' && <MarcasScr {...P} />}
          {scr === 'preciosDefecto' && <PreciosDefectoScr {...P} />}
          {scr === 'secciones'   && <SeccionesScr {...P} />}
          {scr === 'pedidos'     && <PedidosScr {...P} />}
          {scr === 'inventario'  && <InventarioScr {...P} />}
          {scr === 'conciliacion'&& <ConciliacionScr {...P} />}
          {scr === 'marketing'   && <MarketingScr {...P} />}
          {scr === 'promos'      && <PromoCreatorScr {...P} />}
          {scr === 'publicaciones' && <PublicacionesScr {...P} />}
          {scr === 'programador' && <ProgramadorScr {...P} />}
          {scr === 'grupos' && <GruposScr {...P} />}
          {scr === 'configIA' && <ConfigIAScr {...P} />}
          {scr === 'paginaweb'   && <PaginaWebScr emp={emp} notify={notify} />}
        </div>
      </div>
    )
  }

  /* ── INTRANET MOBILE ── */
  return (
    <div style={{ maxWidth: 480, margin: '0 auto', minHeight: '100vh', background: G.bg, position: 'relative', paddingBottom: 80 }}>
      {notif && (
        <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 10000, background: notif.t === 'success' ? G.ok : G.err, color: '#fff', padding: '10px 20px', borderRadius: 12, fontSize: 14, fontWeight: 600, boxShadow: '0 4px 15px rgba(0,0,0,0.2)' }}>
          {notif.m}
        </div>
      )}
      {scr === 'access'      && <AccessScreen login={loginKey} loading={loading} />}
      {scr === 'catalogo'    && <CatalogoScreen {...P} />}
      {scr === 'registrar'   && <RegistrarScreen {...P} editP={editP} />}
      {scr === 'buscar'      && <BuscarScreen {...P} />}
      {scr === 'venta'       && <VentaScreen {...P} prod={ventaP} />}
      {scr === 'ganancias'   && (consign ? <HistorialScr {...P} tit="Mis ventas" /> : <GananciasScreen {...P} />)}
      {scr === 'submenu'     && <SubMenu {...P} />}
      {scr === 'lineas'      && <MantScr tipo="lineas" data={lineas} {...P} />}
      {scr === 'categorias'  && <CatsScr {...P} />}
      {scr === 'origenes'    && <OrigenesScr {...P} />}
      {scr === 'proveedores' && <ProveedoresScr {...P} />}
      {scr === 'reporteOrigenes' && <ReporteOrigenesScr {...P} />}
      {scr === 'colores'     && <MantScr tipo="colores" data={cols} {...P} />}
      {scr === 'clientes'    && <ClientesScr {...P} />}
      {scr === 'stock'       && <StockScr {...P} />}
      {scr === 'historial'   && <HistorialScr {...P} />}
      {scr === 'listaTallas' && <ListasTallasScr {...P} />}
          {scr === 'equivTalla' && <EquivTallaScr {...P} />}
          {scr === 'marcas' && <MarcasScr {...P} />}
          {scr === 'preciosDefecto' && <PreciosDefectoScr {...P} />}
      {scr === 'secciones'   && <SeccionesScr {...P} />}
      {scr === 'pedidos'     && <PedidosScr {...P} />}
      {scr === 'inventario'  && <InventarioScr {...P} />}
      {scr === 'conciliacion'&& <ConciliacionScr {...P} />}
      {scr === 'marketing'   && <MarketingScr {...P} />}
      {scr === 'promos'      && <PromoCreatorScr {...P} />}
      {scr === 'publicaciones' && <PublicacionesScr {...P} />}
      {scr === 'programador' && <ProgramadorScr {...P} />}
      {scr === 'grupos' && <GruposScr {...P} />}
          {scr === 'configIA' && <ConfigIAScr {...P} />}
      {scr === 'paginaweb'   && <PaginaWebScr emp={emp} notify={notify} />}
      {emp && scr !== 'access' && <NavBar scr={scr} setScr={setScr} setEditP={setEditP} isMobile={true} consign={consign} emp={emp} />}
    </div>
  )
}

// Programador rutas v1 - 2026-12-08
