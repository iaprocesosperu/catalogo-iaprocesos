import { useState, useMemo, useRef, useEffect } from 'react'
import ZoomImg from '../components/ZoomImg'

// ═══════════════════════════════════════════════════════════════
// PLANTILLA PERSONALIZADO 1 — "La Casita del Ahorro" (diseño rosa)
// Recibe TODO por props desde PublicCatalogPage:
//   config, lineas, productos  → datos reales de Supabase
//   onAgregar(producto)        → añade al carrito
//   onIntranet, carrito, totalItems, totalPrecio, onVerCarrito
// Incluye: menú fijo, banner, filtros (género/talla/color), popup de
// producto, sección Visítanos (mapa+horarios), y oculta "categorías"
// cuando hay una sola línea.
// ═══════════════════════════════════════════════════════════════

export default function PlantillaP1({
  config,
  lineas,
  productos,
  onAgregar,
  onTrack,
  onIntranet,
  carrito = [],
  totalItems = 0,
  totalPrecio = 0,
  onVerCarrito
}) {
  const cfg = config || {};
  const categorias = Array.isArray(lineas) ? lineas : [];
  const articulos = Array.isArray(productos) ? productos : [];

  // ─── Idioma (solo textos fijos). ?lang=en → inglés ───
  const lang = (() => {
    try { return new URLSearchParams(window.location.search).get('lang') === 'en' ? 'en' : 'es'; }
    catch { return 'es'; }
  })();
  const T = {
    es: {
      buscar: '⌕  Buscar productos...', carrito: 'Carrito', inicio: 'Inicio', visitanos: '📍 Visítanos',
      comprarCat: 'Compra por categorías', destacados: '✦ Productos destacados', todos: '✦ Todos nuestros productos',
      todosChip: 'Todos', agregar: '🛒 Agregar', consultar: '📲 Consultar', para: 'PARA', tipo: 'TIPO', categoria: 'CATEGORÍA', marca: 'MARCA', talla: 'TALLA',
      color: 'COLOR', precio: 'PRECIO', limpiar: '✕ Limpiar filtros', nResultados: (n) => `${n} producto${n !== 1 ? 's' : ''}`,
      sinResultados: 'No hay productos con ese filtro.', navegar: (i, t) => `${i} de ${t} · usa ‹ › para navegar`,
      horarios: '🕒 Horarios de atención', contacto: '📞 Contáctanos',
      benef: [['🚚', 'Tienda física en Caraz', 'Visítanos y encuentra más variedad'], ['🏷️', 'Precios accesibles', 'Para tu hogar y tu familia'], ['📦', 'Hacemos envíos a todo el Perú', '']],
      slogan: 'Variedad, calidad y buenos precios', contactanos: 'Contáctanos', masDe: (v) => `Más de S/${v}`,
    },
    en: {
      buscar: '⌕  Search products...', carrito: 'Cart', inicio: 'Home', visitanos: '📍 Visit us',
      comprarCat: 'Shop by category', destacados: '✦ Featured products', todos: '✦ All our products',
      todosChip: 'All', agregar: '🛒 Add', consultar: '📲 Ask', para: 'FOR', tipo: 'TYPE', categoria: 'CATEGORY', marca: 'BRAND', talla: 'SIZE',
      color: 'COLOR', precio: 'PRICE', limpiar: '✕ Clear filters', nResultados: (n) => `${n} product${n !== 1 ? 's' : ''}`,
      sinResultados: 'No products match that filter.', navegar: (i, t) => `${i} of ${t} · use ‹ › to navigate`,
      horarios: '🕒 Opening hours', contacto: '📞 Contact us',
      benef: [['🚚', 'Physical store in Caraz', 'Visit us and find more variety'], ['🏷️', 'Affordable prices', 'For your home and family'], ['🤝', 'We accept consignments', '']],
      slogan: 'Variety, quality and good prices', contactanos: 'Contact us', masDe: (v) => `Over S/${v}`,
    },
  }[lang];

  const [busqueda, setBusqueda] = useState('');
  // Si la URL trae ?seccion=belleza (o ?linea=ID), entra directo a esa sección.
  const lineaInicial = (() => {
    try {
      const p = new URLSearchParams(window.location.search)
      const sec = (p.get('seccion') || p.get('seccion') || '').toLowerCase()
      const lid = p.get('linea')
      if (lid) return lid
      if (sec) {
        const lns = Array.isArray(lineas) ? lineas : []
        // busca una línea cuyo nombre contenga el texto (ej: "belleza" → "Belleza y Cuidado Personal")
        const m = lns.find(l => (l.nombre || '').toLowerCase().includes(sec))
        if (m) return String(m.id)
      }
    } catch {}
    return 'todas'
  })()
  const [lineaSel, setLineaSel] = useState(lineaInicial);
  const [fGenero, setFGenero] = useState([]);
  const [fTipo, setFTipo] = useState([]);
  const [fTalla, setFTalla] = useState([]);
  const [fColor, setFColor] = useState([]);
  const [fMarca, setFMarca] = useState([]);
  const [fPrecio, setFPrecio] = useState([]); // clave del rango activo
  const [prodModal, setProdModal] = useState(null);
  const [fotoIdx, setFotoIdx] = useState(0); // foto elegida en el modal (0 = principal, luego secundarias editadas)
  useEffect(() => { setFotoIdx(0); }, [prodModal]);
  // ── Solo plantilla "chic": grupo del menú (mujer/hombre/accesorios/ofertas/favoritos) y favoritos ──
  const [grupo, setGrupo] = useState(null);
  // Filtros de pastillas: se pueden elegir VARIAS por grupo (OR dentro del grupo, AND entre grupos)
  const togSel = (lista, v) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);
  const [verMapa, setVerMapa] = useState(false); // visor ampliado del mapa (Visítanos)
  const favKey = 'fav_' + (config?.empresa_id || '') + '_' + (config?.id || '');
  const [favs, setFavs] = useState(() => { try { return JSON.parse(localStorage.getItem(favKey) || '[]'); } catch { return []; } });
  const toggleFav = (id) => setFavs((f) => {
    const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    try { localStorage.setItem(favKey, JSON.stringify(n)); } catch {}
    return n;
  });
  // ── Pantalla MÓVIL propia (solo si la tienda la tiene marcada: config.movil_propio) ──
  const MQ_MOVIL = '(max-width: 767px)';
  const [esMovil, setEsMovil] = useState(() => { try { return window.matchMedia(MQ_MOVIL).matches; } catch { return false; } });
  useEffect(() => {
    let mq; try { mq = window.matchMedia(MQ_MOVIL); } catch { return undefined; }
    const f = (e) => setEsMovil(e.matches);
    if (mq.addEventListener) mq.addEventListener('change', f); else mq.addListener(f);
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', f); else mq.removeListener(f); };
  }, []);
  const [mvMenu, setMvMenu] = useState(false);      // menú ☰ abierto
  const [mvFiltros, setMvFiltros] = useState(false); // panel de filtros abierto
  const [mvOrden, setMvOrden] = useState('destacados');
  const [fotoFull, setFotoFull] = useState(null); // url de la foto abierta a PANTALLA COMPLETA (zoom libre)
  // ── Zoom táctil (pellizco + arrastre) de la foto en el popup ──
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0, moving: false });
  const zoomRef = useRef(null);
  const pinch = useRef({ dist0: 0, s0: 1, x0: 0, y0: 0, mx: 0, my: 0, mode: null });
  const distEntre = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const onZoomTouchStart = (e) => {
    if (e.touches.length === 2) {
      pinch.current = { dist0: distEntre(e.touches), s0: zoom.s, x0: zoom.x, y0: zoom.y, mode: 'pinch' };
    } else if (e.touches.length === 1 && zoom.s > 1) {
      pinch.current = { ...pinch.current, mx: e.touches[0].clientX, my: e.touches[0].clientY, x0: zoom.x, y0: zoom.y, mode: 'pan' };
    }
  };
  const onZoomTouchMove = (e) => {
    if (pinch.current.mode === 'pinch' && e.touches.length === 2) {
      e.preventDefault();
      const d = distEntre(e.touches);
      let s = Math.min(4, Math.max(1, pinch.current.s0 * (d / pinch.current.dist0)));
      setZoom(z => ({ ...z, s, moving: true }));
    } else if (pinch.current.mode === 'pan' && e.touches.length === 1 && zoom.s > 1) {
      e.preventDefault();
      const dx = (e.touches[0].clientX - pinch.current.mx) / zoom.s;
      const dy = (e.touches[0].clientY - pinch.current.my) / zoom.s;
      setZoom(z => ({ ...z, x: pinch.current.x0 + dx, y: pinch.current.y0 + dy, moving: true }));
    }
  };
  const onZoomTouchEnd = () => {
    pinch.current.mode = null;
    setZoom(z => z.s <= 1.02 ? { s: 1, x: 0, y: 0, moving: false } : { ...z, moving: false });
  };
  const resetZoom = () => setZoom({ s: 1, x: 0, y: 0, moving: false });

  // Rangos de precio AUTOMÁTICOS: toma min/max reales y los divide en tramos redondos.
  const RANGOS_PRECIO = useMemo(() => {
    const precios = (Array.isArray(productos) ? productos : [])
      .map((p) => p.precio_venta ?? p.precio).filter((x) => x != null && !isNaN(x));
    if (precios.length === 0) return [];
    const min = Math.min(...precios), max = Math.max(...precios);
    if (min === max) return []; // todos valen igual → no tiene sentido filtrar por precio
    // Nº de tramos: 2 si el rango es chico, hasta 4 si es amplio
    const amplitud = max - min;
    const nTramos = amplitud <= 10 ? 2 : amplitud <= 30 ? 3 : 4;
    // Paso redondeado hacia arriba a múltiplo de 5 (más legible)
    let paso = Math.ceil((amplitud / nTramos) / 5) * 5;
    if (paso < 1) paso = Math.ceil(amplitud / nTramos) || 1;
    const rangos = [];
    let desde = Math.floor(min / 5) * 5; // empezar en múltiplo de 5 por debajo del mínimo
    let i = 0;
    while (desde <= max && i < 6) {
      const hasta = desde + paso;
      const esUltimo = hasta > max;
      rangos.push({
        k: `${desde}-${esUltimo ? 'max' : hasta}`,
        label: esUltimo ? T.masDe(desde) : `S/${desde} - ${hasta}`,
        min: desde, max: esUltimo ? Infinity : hasta,
      });
      desde = hasta; i++;
    }
    return rangos;
  }, [productos]);

  const enRango = (precio, k) => {
    const r = RANGOS_PRECIO.find((x) => x.k === k); if (!r) return true;
    return precio >= r.min && precio < r.max;
  };

  const primario = cfg.color_primario || "#e5005b";
  const secundario = cfg.color_secundario || "#ffcf00";
  const whatsapp = cfg.whatsapp || "";

  // ─── TEMA ───────────────────────────────────────────────────
  // La plantilla NO lleva colores/textos fijos de una tienda: todo sale de aquí.
  // Valores por defecto = diseño "casita" (rosa) EXACTO. La plantilla "chic"
  // (negro y dorado) trae su propio preset. Cada tienda puede sobrescribir
  // cualquier clave desde subdominios.config.tema (solo le afecta a ella).
  const extra = (cfg.config && typeof cfg.config === 'object') ? cfg.config : {};
  const TEMA_CASITA = {
    headerBg: '#fff', searchBorder: '#e6cbd7', navBg: `linear-gradient(90deg, ${primario}, #bd004e)`,
    onSec: '#74002e', cardBg: '#ffffff', cardBorder: '#f3dce5', cardImgBg: '#fffafa', sombra: '0 3px 12px rgba(80,30,50,0.09)',
    chipBorder: '#f0d5e0', chipText: '#8a5a70', sectionBg: '#fffafd', benefSep: '#f3d6e2',
    softBg: '#fff0f5', softText: '#760035', filtroLabel: '#9a6a80', boxBorder: '#f9e0e9', boxText: '#5a4650',
    mapaBorder: '#f0cede', heroBg: `linear-gradient(120deg, ${primario}, #bd004e)`,
    footerBg: `linear-gradient(100deg, ${primario}, #b90050)`, pageBg: '#fff', text: '#34303a', logoColor: primario,
    bannerBg: '#fff', footerSlogan: 'Aquí todo es barato', direccionDef: 'Caraz', acento: '#c2185b', pillText: '#8a3a5a', horariosDef: 'Miércoles, Sábados, Domingos y Feriados\n12:00 pm a 8:00 pm',
  };
  const TEMA_CHIC = {
    headerBg: '#0b0b0b', searchBorder: '#c9a54a', navBg: '#0b0b0b',
    onSec: '#1a1508', cardBg: '#ffffff', cardBorder: '#ece3cf', cardImgBg: '#faf7f0', sombra: '0 3px 12px rgba(40,30,10,0.10)',
    chipBorder: '#e3d3a8', chipText: '#5c4a1e', sectionBg: '#fbf8f1', benefSep: '#e3d3a8',
    softBg: '#f6efdd', softText: '#4a3b15', filtroLabel: '#8a7340', boxBorder: '#ece3cf', boxText: '#3d3528',
    mapaBorder: '#e3d3a8', heroBg: 'linear-gradient(120deg, #0b0b0b, #2a2418)',
    footerBg: '#0b0b0b', pageBg: '#fff', text: '#1f1b14', logoColor: secundario,
    bannerBg: '#0b0b0b', footerSlogan: '', direccionDef: '', acento: '#b8862b', pillText: '#4a3b15', horariosDef: '',
  };
  const tm = { ...(cfg.plantilla === 'chic' ? TEMA_CHIC : TEMA_CASITA), ...(extra.tema || {}) };
  // Filtros de la web: cada tienda elige cuáles (config.filtros). Sin la marca, los de siempre de su plantilla.
  //   claves: genero, categoria, marca, talla, color, precio
  const FILTROS = Array.isArray(extra.filtros) ? extra.filtros
    : (cfg.plantilla === 'chic' ? ['talla', 'color', 'precio'] : ['genero', 'categoria', 'talla', 'color', 'precio']);
  const usaF = (k) => FILTROS.includes(k);
  const conContador = extra.contador !== false; // config.contador = false oculta "N productos"
  // Beneficios (franja bajo el banner): de la config de la tienda; si no hay, los del idioma.
  const beneficios = Array.isArray(extra.beneficios) && extra.beneficios.length ? extra.beneficios : T.benef;
  // Carrusel de banners: config.banners = [url, url, ...]; si no hay, el hero_url de siempre.
  const banners = Array.isArray(extra.banners) ? extra.banners.filter(Boolean) : [];
  const bannersMovil = Array.isArray(extra.banners_movil) && extra.banners_movil.filter(Boolean).length ? extra.banners_movil.filter(Boolean) : banners;
  const usarMovil = !!extra.movil_propio && esMovil; // sin marca → la web normal que se acomoda

  const whatsappUrl = String(whatsapp).startsWith("http")
    ? whatsapp
    : `https://wa.me/51${String(whatsapp).replace(/\D/g, "")}`;
  const waProducto = (p) => {
    // Si el producto tiene un origen con WhatsApp propio (consignante), usa ese número.
    const waNum = (p.origenes?.whatsapp || whatsapp);
    return `https://wa.me/51${String(waNum).replace(/\D/g, "")}?text=${encodeURIComponent(`Hola! Me interesa el producto ${p.codigo || ''} - ${nombreProducto(p)} (${formatPrecio(precioProducto(p))})`)}`;
  };

  // Abre el popup de un producto y registra la vista (estadísticas).
  // Si es un catálogo de pedidos, abre el visor del catálogo (vía onAgregar) en vez del modal normal.
  const abrirModal = (p) => {
    try { onTrack?.(p?.id, 'ver'); } catch {}
    if (p?.es_catalogo) { onAgregar?.(p); return; }
    setProdModal(p);
  };

  const nombreLinea = (item) => item.nombre || item.nombre_linea || "";
  const nombreProducto = (item) => item.nombre || item.nombre_producto || "Producto";
  const imagenProducto = (item) => item.foto_url || item.imagen_url || "";
  const precioProducto = (item) => item.precio_venta ?? item.precio;
  const generoDe = (p) => (p.atributos && p.atributos.genero) || '';
  const tipoDe = (p) => (p.categorias && p.categorias.nombre) || '';
  const tallaDe = (p) => (p.atributos && p.atributos.talla) || '';
  // Grupos del menú "chic": por género (Unisex entra en ambos), accesorios por tipo, ofertas = destacados
  const RE_ACC = /accesor|cartera|bolso|mochila|collar|arete|lente|gorr|correa|cintur|billetera|reloj|pulsera|bufanda|cartuchera/i;
  const enGrupo = (p, g) => {
    const gen = (generoDe(p) || '').toLowerCase();
    if (g === 'mujer') return gen === 'mujer' || gen === 'unisex';
    if (g === 'hombre') return gen === 'hombre' || gen === 'unisex';
    if (g === 'accesorios') return RE_ACC.test(tipoDe(p));
    if (g === 'ofertas') return !!p.destacado;
    if (g === 'favoritos') return favs.includes(p.id);
    return true;
  };
  const formatPrecio = (precio) =>
    precio !== undefined && precio !== null && precio !== "" ? `S/ ${Number(precio).toFixed(2)}` : "";

  const sombra = tm.sombra;
  const card = { background: tm.cardBg, border: "1px solid " + tm.cardBorder, borderRadius: "18px", overflow: "hidden", boxShadow: sombra };
  const boton = { background: primario, color: "#ffffff", border: "none", borderRadius: "25px", padding: "10px 20px", fontWeight: 700, cursor: "pointer" };

  // Solo líneas activas y marcadas para web, ordenadas
  const categoriasActivas = categorias
    .filter(Boolean)
    .filter((l) => l.mostrar_en_web !== false)
    .sort((a, b) => (a.orden_web || 0) - (b.orden_web || 0));
  const hayCategorias = categoriasActivas.length >= 2; // si hay 1 sola, no tiene sentido mostrar menú/categorías

  // Visor a pantalla completa del mapa de "Visítanos" (pellizcar / rueda / doble toque para zoom)
  const visorMapa = verMapa && cfg.mapa_url ? (
    <div onClick={() => setVerMapa(false)} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <button onClick={() => setVerMapa(false)} aria-label="Cerrar" style={{ position: 'absolute', top: 14, right: 14, zIndex: 2, width: 44, height: 44, borderRadius: '50%', border: 'none', background: '#fff', fontSize: 22, fontWeight: 900, cursor: 'pointer' }}>✕</button>
      <ZoomImg src={cfg.mapa_url} style={{ width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', bottom: 16, left: 0, right: 0, textAlign: 'center', color: '#fff', fontSize: 13, opacity: .8, pointerEvents: 'none' }}>Pellizca o usa la rueda del mouse para hacer zoom · doble toque para ampliar</div>
    </div>
  ) : null;
  const pistaZoom = <div style={{ textAlign: 'center', fontSize: 12, color: '#888', marginTop: 6 }}>🔍 Toca el mapa para ampliarlo</div>;

  // ─── ¿El producto pasa los filtros activos? (excepto = filtro que no se evalúa) ───
  const pasaFiltros = (p, excepto) => {
    if (lineaSel !== 'todas' && String(p.linea_id) !== String(lineaSel)) return false;
    if (grupo && !enGrupo(p, grupo)) return false;
    if (excepto !== 'genero' && fGenero.length && !fGenero.includes(generoDe(p))) return false;
    if (excepto !== 'categoria' && fTipo.length && !fTipo.includes(tipoDe(p))) return false;
    if (excepto !== 'talla' && fTalla.length && !fTalla.includes(tallaDe(p))) return false;
    if (excepto !== 'color' && fColor.length && !fColor.includes(p.color)) return false;
    if (excepto !== 'marca' && fMarca.length && !fMarca.includes((p.marca || '').trim())) return false;
    // El PRECIO del catálogo no se considera (su precio es ficticio)
    if (excepto !== 'precio' && fPrecio.length && !p.es_catalogo && !fPrecio.map(Number).includes(Number(precioProducto(p)))) return false;
    if (busqueda) {
      const t = busqueda.toLowerCase();
      if (!nombreProducto(p).toLowerCase().includes(t) && !(p.codigo || '').toLowerCase().includes(t)) return false;
    }
    return true;
  };

  // ─── Valores disponibles para los FILTROS (AND): cada filtro muestra solo lo que existe
  //     en los productos que cumplen los DEMÁS filtros elegidos (menú, búsqueda, etc.) ───
  const opciones = useMemo(() => {
    const cuenta = (clave, valorDe) => {
      const m = new Map();
      articulos.forEach((p) => { if (!pasaFiltros(p, clave)) return; const v = valorDe(p); if (v) m.set(v, (m.get(v) || 0) + 1); });
      return m;
    };
    const g = cuenta('genero', generoDe), tp = cuenta('categoria', tipoDe), t = cuenta('talla', tallaDe);
    const c = cuenta('color', (p) => p.color), mk = cuenta('marca', (p) => (p.marca || '').trim());
    // el valor elegido siempre queda visible (para poder quitarlo)
    const conSel = (lista, sel) => [...sel.filter((x) => !lista.includes(x)), ...lista];
    const arr = (m, max) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map((e) => e[0]);
    // Precios ÚNICOS (group by): cada precio distinto que exista, ordenado de menor a mayor
    const preciosSet = new Set();
    // El precio del catálogo NO entra en los filtros de precio (es ficticio)
    articulos.forEach((p) => { if (p.es_catalogo || !pasaFiltros(p, 'precio')) return; const pr = precioProducto(p); if (pr != null && pr !== '') preciosSet.add(Number(pr)); });
    fPrecio.forEach((x) => preciosSet.add(Number(x)));
    const precios = [...preciosSet].filter((n) => !isNaN(n)).sort((a, b) => a - b);
    // En "Belleza y Cuidado Personal" NO se muestra el filtro COLOR (los "colores" ahí son
    // variantes/aromas, no colores de ropa). Se detecta por el nombre de la línea seleccionada.
    const linObj = categorias.find((l) => String(l.id) === String(lineaSel));
    const esBelleza = /belleza|cuidado personal/i.test(linObj?.nombre || '');
    return {
      generos: usaF('genero') ? conSel(arr(g, 10).filter((x) => x.toLowerCase() !== 'sin género'), fGenero) : [],
      tipos: usaF('categoria') ? conSel(arr(tp, cfg.plantilla === 'chic' ? 30 : 12), fTipo) : [],
      marcas: usaF('marca') ? conSel([...mk.keys()].sort((a, b) => a.localeCompare(b)), fMarca) : [],
      tallas: usaF('talla') ? conSel(arr(t, 12), fTalla) : [],
      colores: (esBelleza || !usaF('color')) ? [] : conSel(arr(c, 12).filter((x) => x.toLowerCase() !== 'estándar'), fColor),
      precios: usaF('precio') ? precios : [],
    };
  }, [articulos, lineaSel, categorias, FILTROS.join(','), grupo, fGenero, fTipo, fTalla, fColor, fMarca, fPrecio, busqueda]); // eslint-disable-line

  // ─── Filtro final ───
  const filtrados = useMemo(() => {
    const res = articulos.filter((p) => pasaFiltros(p));
    // Los CATÁLOGOS salen primero
    return res.sort((a, b) => (b.es_catalogo ? 1 : 0) - (a.es_catalogo ? 1 : 0));
  }, [articulos, lineaSel, fGenero, fTipo, fTalla, fColor, fMarca, fPrecio, busqueda, grupo, favs]);

  // Destacados: los marcados de la LÍNEA activa; si no hay ninguno, los primeros 4 con foto
  const destacados = useMemo(() => {
    const base = lineaSel === 'todas' ? articulos : articulos.filter((p) => String(p.linea_id) === String(lineaSel));
    const marc = base.filter((p) => p.destacado);
    if (marc.length) return marc.slice(0, 8);
    return base.filter((p) => imagenProducto(p)).slice(0, 4);
  }, [articulos, lineaSel]);

  const enCarrito = (p) => carrito.find((i) => i.id === p.id);
  const hayFiltros = [fGenero, fTipo, fTalla, fColor, fMarca, fPrecio].some((x) => x.length > 0);
  const limpiarFiltros = () => { setFGenero([]); setFTipo([]); setFTalla([]); setFColor([]); setFMarca([]); setFPrecio([]); };
  // "Inicio": recarga la página completa, como entrar de nuevo desde cero
  const irInicio = () => {
    // vuelve a la URL base (sin parámetros de filtro) y recarga
    window.location.href = window.location.pathname;
  };

  // Navegación del popup: avanza/retrocede dentro de la lista filtrada (da la vuelta)
  const navegarModal = (dir) => {
    if (!prodModal || filtrados.length === 0) return;
    const idx = filtrados.findIndex((p) => p.id === prodModal.id);
    if (idx === -1) return;
    const next = (idx + dir + filtrados.length) % filtrados.length;
    resetZoom();
    setProdModal(filtrados[next]);
  };

  const chipFiltro = (activo) => ({
    padding: "6px 14px", borderRadius: "20px", fontSize: "13px", fontWeight: 600, cursor: "pointer",
    border: "1px solid " + (activo ? primario : tm.chipBorder),
    background: activo ? primario : "#fff", color: activo ? "#fff" : tm.chipText, whiteSpace: "nowrap"
  });

  const renderProducto = (producto, index) => {
    const imagen = imagenProducto(producto);
    const precio = precioProducto(producto);
    const nombre = nombreProducto(producto);
    const ec = enCarrito(producto);

    return (
      <div key={producto.id || producto.codigo || index}
        style={{ ...card, width: "100%", maxWidth: "235px", minWidth: "155px", flex: "1 1 180px", display: "flex", flexDirection: "column", border: ec ? `2px solid ${primario}` : card.border }}>
        <div onClick={() => abrirModal(producto)}
          style={{ height: "190px", background: tm.cardImgBg, position: "relative", display: "flex", alignItems: "center", justifyContent: "center", padding: "10px", cursor: "pointer" }}>
          {imagen ? <img src={imagen} alt={nombre} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 10 }} />
            : <span style={{ fontSize: 44, opacity: .3 }}>📦</span>}
          {producto.codigo && <span style={{ position: 'absolute', top: 8, right: 8, background: '#fff', color: '#999', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 12 }}>#{producto.codigo}</span>}
          {ec && <span style={{ position: 'absolute', top: 8, left: 8, background: primario, color: '#fff', fontSize: 12, fontWeight: 700, padding: '2px 9px', borderRadius: 12 }}>×{ec.cantidad}</span>}
        </div>
        <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "9px", flex: 1 }}>
          <div onClick={() => abrirModal(producto)} style={{ color: tm.text, fontWeight: 700, fontSize: "14px", minHeight: "36px", cursor: "pointer" }}>{nombre}</div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "5px", marginTop: "auto", flexWrap: "wrap" }}>
            {!producto.es_catalogo && precio !== undefined && precio !== null && precio !== "" && (
              <span style={{ background: secundario, color: tm.onSec, padding: "6px 12px", borderRadius: "20px", fontWeight: 800, fontSize: "15px" }}>{formatPrecio(precio)}</span>
            )}
            <button onClick={() => onAgregar?.(producto)} style={{ ...boton, padding: "7px 13px", fontSize: "12px" }}>{producto.es_catalogo ? '📖 Compra por Catálogo' : T.agregar}</button>
          </div>
        </div>
      </div>
    );
  };

  // Popup de producto + visor de foto: compartidos por todas las variantes de la plantilla
  const overlays = (
    <>
      {/* ══ POPUP DE PRODUCTO (con flechas ‹ › y responsive) ══ */}
      {prodModal && (() => {
        const idx = filtrados.findIndex((p) => p.id === prodModal.id);
        const total = filtrados.length;
        const fotosModal = imagenProducto(prodModal) ? [imagenProducto(prodModal), ...(prodModal.fotos_extra || [])] : [];
        const fotoModal = fotosModal[Math.min(fotoIdx, Math.max(fotosModal.length - 1, 0))] || '';
        return (
          <div onClick={() => { resetZoom(); setProdModal(null); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
            <style>{`
              .lc-modal { background:#fff; border-radius:20px; max-width:780px; width:100%; max-height:92vh; overflow:auto; display:flex; flex-wrap:wrap; position:relative; }
              .lc-modal-img { flex:1 1 300px; background:${tm.cardImgBg}; display:flex; align-items:center; justify-content:center; min-height:300px; padding:16px; position:relative; }
              .lc-zoom { width:100%; height:100%; display:flex; align-items:center; justify-content:center; overflow:hidden; border-radius:12px; }
              .lc-modal-img img { max-width:100%; max-height:400px; object-fit:contain; border-radius:12px; transform-origin:center; user-select:none; -webkit-user-select:none; }
              .lc-modal-info { flex:1 1 280px; padding:22px; display:flex; flex-direction:column; gap:11px; }
              .lc-nav { position:absolute; top:50%; transform:translateY(-50%); width:46px; height:46px; border-radius:50%; border:none; background:#fff; box-shadow:0 4px 14px rgba(116,0,46,.28); font-size:26px; font-weight:700; cursor:pointer; z-index:5; display:flex; align-items:center; justify-content:center; color:${tm.acento}; line-height:1; padding-bottom:3px; transition:background .15s, transform .15s; }
              .lc-nav:hover { background:${tm.acento}; color:#fff; transform:translateY(-50%) scale(1.06); }
              .lc-close { position:absolute; top:12px; right:12px; width:40px; height:40px; border-radius:50%; border:none; background:rgba(255,255,255,.95); box-shadow:0 2px 10px rgba(0,0,0,.18); font-size:22px; cursor:pointer; z-index:10; display:flex; align-items:center; justify-content:center; color:#555; line-height:1; }
              .lc-close:hover { background:${tm.acento}; color:#fff; }
              @media (max-width:640px){
                .lc-modal-img { min-height:200px; max-height:38vh; }
                .lc-modal-img img { max-height:36vh; }
                .lc-modal-info { padding:16px; }
                .lc-nav { width:36px; height:36px; font-size:18px; }
              }
            `}</style>
            <div onClick={(e) => e.stopPropagation()} className="lc-modal">
              {/* Botón cerrar flotante (arriba-derecha, no choca con flechas) */}
              <button className="lc-close" onClick={() => { resetZoom(); setProdModal(null); }}>✕</button>
              {/* Flechas */}
              {total > 1 && (
                <>
                  <button className="lc-nav" style={{ left: 10 }} onClick={() => navegarModal(-1)}>‹</button>
                  <button className="lc-nav" style={{ right: 10 }} onClick={() => navegarModal(1)}>›</button>
                </>
              )}
              <div className="lc-modal-img">
                <div className="lc-zoom" ref={zoomRef}>
                  {imagenProducto(prodModal)
                    ? <>
                        <img src={fotoModal} alt={nombreProducto(prodModal)} draggable={false}
                          onClick={() => { setZoom({ s: 1, x: 0, y: 0, moving: false }); setFotoFull(fotoModal); }}
                          style={{ cursor: 'zoom-in' }} />
                        <span style={{ position: 'absolute', bottom: fotosModal.length > 1 ? 76 : 10, right: 10, background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 14, pointerEvents: 'none' }}>🔍 Toca para ampliar</span>
                      </>
                    : <span style={{ fontSize: 70, opacity: .3 }}>📦</span>}
                </div>
                {prodModal.codigo && <span style={{ position: "absolute", top: 12, left: 12, background: "#fff", color: "#999", fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 14, zIndex: 6 }}>#{prodModal.codigo}</span>}
                {fotosModal.length > 1 && (
                  <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 6, zIndex: 6 }}>
                    {fotosModal.map((u, i) => (
                      <img key={u} src={u} alt="" onClick={(e) => { e.stopPropagation(); setFotoIdx(i); }}
                        style={{ width: 46, height: 58, objectFit: 'cover', borderRadius: 8, cursor: 'pointer', background: '#fff', border: i === fotoIdx ? `2px solid ${tm.acento}` : '2px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,.18)', maxHeight: 'none' }} />
                    ))}
                  </div>
                )}
              </div>
              <div className="lc-modal-info">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 20, fontWeight: 900, color: tm.text, lineHeight: 1.2 }}>{nombreProducto(prodModal)}</h3>
                </div>
                <p style={{ margin: 0, fontSize: 28, fontWeight: 900, color: primario }}>{formatPrecio(precioProducto(prodModal))}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {generoDe(prodModal) && <span style={pill()}>👤 {generoDe(prodModal)}</span>}
                  {tallaDe(prodModal) && <span style={pill()}>📏 Talla {tallaDe(prodModal)}</span>}
                  {prodModal.estado_prenda && prodModal.estado_prenda !== 'Sin clasificar' && <span style={pill()}>{{ 'Nuevo con etiqueta': '🏷️', 'Nuevo sin etiqueta': '🆕', 'Como nueva': '✨', 'Buen estado': '💛' }[prodModal.estado_prenda] || ''} {prodModal.estado_prenda}</span>}
                  {/* En Belleza y Cuidado Personal NO se muestra el color (es una variante, no un color de ropa) */}
                  {prodModal.color && !/belleza|cuidado personal/i.test(prodModal.lineas?.nombre || '') && <span style={pill()}>🎨 {prodModal.color}</span>}
                  {prodModal.categorias?.nombre && <span style={pill()}>{prodModal.categorias.nombre}</span>}
                </div>
                {prodModal.observacion && <p style={{ margin: 0, fontSize: 14, color: "#777", lineHeight: 1.6 }}>{prodModal.observacion}</p>}
                {prodModal.detalle_web && <p style={{ margin: 0, fontSize: 14, color: "#555", lineHeight: 1.6 }}>{prodModal.detalle_web}</p>}
                {prodModal.link_info && <a href={prodModal.link_info} target="_blank" rel="noreferrer" style={{ fontSize: 14, color: primario, fontWeight: 700, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}>🔎 Ver más información</a>}
                <div style={{ display: "flex", gap: 10, marginTop: "auto", flexWrap: "wrap", paddingTop: 8 }}>
                  <button onClick={() => { onAgregar?.(prodModal); setProdModal(null); }} style={{ ...boton, flex: "1 1 150px", padding: "13px", fontSize: 15 }}>{T.agregar}</button>
                  <a href={waProducto(prodModal)} onClick={() => { try { onTrack?.(prodModal?.id, 'consultar'); } catch {} }} target="_blank" rel="noreferrer" style={{ flex: "1 1 120px", textAlign: "center", background: "#25D366", color: "#fff", padding: "13px", borderRadius: 25, fontWeight: 800, textDecoration: "none", fontSize: 15 }}>{T.consultar}</a>
                </div>
                {total > 1 && idx >= 0 && <p style={{ textAlign: "center", fontSize: 12, color: "#bbb", margin: "4px 0 0" }}>{T.navegar(idx + 1, total)}</p>}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Visor de foto a PANTALLA COMPLETA — zoom libre con los dedos (pinch) y doble toque */}
      {fotoFull && (
        <div
          onClick={() => { setFotoFull(null); resetZoom(); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.92)', zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', touchAction: 'none' }}>
          <button onClick={(e) => { e.stopPropagation(); setFotoFull(null); resetZoom(); }}
            style={{ position: 'absolute', top: 14, right: 14, zIndex: 3, width: 44, height: 44, borderRadius: 22, border: 'none', background: 'rgba(255,255,255,.2)', color: '#fff', fontSize: 22, cursor: 'pointer' }}>✕</button>
          <span style={{ position: 'absolute', top: 18, left: 16, zIndex: 3, color: 'rgba(255,255,255,.7)', fontSize: 12, fontWeight: 600, pointerEvents: 'none' }}>Pellizca para zoom · doble toque · arrastra</span>
          <img
            src={fotoFull} alt="" draggable={false}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => { e.stopPropagation(); setZoom(z => z.s > 1 ? { s: 1, x: 0, y: 0, moving: false } : { s: 2.6, x: 0, y: 0, moving: false }); }}
            onTouchStart={onZoomTouchStart} onTouchMove={onZoomTouchMove} onTouchEnd={onZoomTouchEnd}
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', transform: `scale(${zoom.s}) translate(${zoom.x}px, ${zoom.y}px)`, transition: zoom.moving ? 'none' : 'transform .15s ease', transformOrigin: 'center', touchAction: 'none', cursor: zoom.s > 1 ? 'grab' : 'zoom-in', userSelect: 'none' }} />
        </div>
      )}
    </>
  );

  // ═══════════════════════════════════════════════════════════════
  // PLANTILLA "CHIC" (boutique negro y dorado) — misma lógica (filtros,
  // carrito, popup), otra estructura visual. Todo dato sale de cfg/config.
  // ═══════════════════════════════════════════════════════════════
  if (cfg.plantilla === 'chic') {
    const DOR = secundario, NEG = '#0b0b0b';
    const tiposDe = (g) => [...new Set(articulos.filter((p) => enGrupo(p, g)).map(tipoDe).filter(Boolean))].sort();
    const irProductos = () => { try { document.getElementById('productos')?.scrollIntoView({ behavior: 'smooth' }); } catch {} };
    const elegir = (g, tipo = '') => { setGrupo(g); setFTipo(tipo ? [tipo] : []); setFGenero([]); irProductos(); };
    // Menú configurable por tienda: config.menu = ['mujer','hombre',...]; config.favoritos = false lo oculta
    const menuKeys = Array.isArray(extra.menu) ? extra.menu : ['mujer', 'hombre', 'accesorios', 'ofertas'];
    const conFavs = extra.favoritos !== false;
    const conCuenta = extra.mi_cuenta !== false; // config.mi_cuenta = false oculta "Mi Cuenta"
    const menu = [
      { k: 'mujer', t: 'Ropa Mujer', sub: true }, { k: 'hombre', t: 'Ropa Hombre', sub: true },
      { k: 'accesorios', t: 'Accesorios', sub: true }, { k: 'ofertas', t: 'Ofertas' },
    ].filter((m) => menuKeys.includes(m.k));
    const redes = (extra.redes && typeof extra.redes === 'object') ? extra.redes : {};
    const waCuenta = `https://wa.me/51${String(whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent('Hola ' + (cfg.nombre_tienda || '') + ', quiero consultar mi pedido')}`;
    const benef = Array.isArray(extra.beneficios) ? extra.beneficios : [];
    const muestra = (g) => articulos.filter((p) => enGrupo(p, g) && imagenProducto(p)).slice(0, 3);

    const tarjeta = (p, i, compacta) => {
      const img = imagenProducto(p), pr = precioProducto(p), fav = favs.includes(p.id), ec = enCarrito(p);
      return (
        <div key={p.id || i} className={compacta ? 'ch-card ch-card-s' : 'ch-card'} style={{ border: ec ? `2px solid ${DOR}` : undefined }}>
          <div className="ch-card-img" onClick={() => abrirModal(p)}>
            {img ? <img src={img} alt={nombreProducto(p)} loading="lazy" /> : <span style={{ fontSize: 40, opacity: .3 }}>👗</span>}
            {conFavs && <button className="ch-heart" aria-label="Favorito" onClick={(e) => { e.stopPropagation(); toggleFav(p.id); }}><Ic n={fav ? 'corazonLleno' : 'corazon'} c={fav ? '#c0392b' : '#333'} s={20} /></button>}
            {p.codigo && <span className="ch-cod">#{p.codigo}</span>}
            {ec && <span className="ch-qty">×{ec.cantidad}</span>}
          </div>
          <div className="ch-card-body">
            <div className="ch-card-nom" onClick={() => abrirModal(p)}>{nombreProducto(p)}</div>
            <div className="ch-card-pie">
              {!p.es_catalogo && pr != null && pr !== '' && <span className="ch-precio">{formatPrecio(pr)}</span>}
              <button className="ch-add" aria-label="Agregar al carrito" onClick={() => onAgregar?.(p)}><Ic n="carrito" c="#fff" s={18} /></button>
            </div>
          </div>
        </div>
      );
    };

    const seccion = (g, titulo) => {
      const items = muestra(g);
      return (
        <div className="ch-sec">
          <div className="ch-sec-head">
            <span className="ch-sec-tit"><Ic n="gancho" c={DOR} s={30} /> {titulo}</span>
            <span className="ch-vermas" onClick={() => elegir(g)}>Ver más ›</span>
          </div>
          {items.length
            ? <div className="ch-sec-grid">{items.map((p, i) => tarjeta(p, i, true))}</div>
            : <div className="ch-pronto">✨ Muy pronto nuevas prendas</div>}
        </div>
      );
    };


    // ─────────────── PANTALLA MÓVIL (config.movil_propio) ───────────────
    if (usarMovil) {
      const titulo = grupo === 'mujer' ? 'Moda Mujer' : grupo === 'hombre' ? 'Moda Hombre' : grupo === 'accesorios' ? 'Accesorios'
        : grupo === 'ofertas' ? 'Ofertas' : grupo === 'favoritos' ? 'Mis favoritos' : 'Productos';
      const valPrecio = (p) => { const v = Number(precioProducto(p)); return Number.isFinite(v) ? v : 0; };
      const lista = [...filtrados];
      if (mvOrden === 'menor') lista.sort((a, b) => valPrecio(a) - valPrecio(b));
      else if (mvOrden === 'mayor') lista.sort((a, b) => valPrecio(b) - valPrecio(a));
      else if (mvOrden === 'nuevos') lista.sort((a, b) => String(b.created_at || b.id || '').localeCompare(String(a.created_at || a.id || ''), undefined, { numeric: true }));
      else lista.sort((a, b) => (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0));
      const tiposGrupo = grupo && grupo !== 'ofertas' && grupo !== 'favoritos' ? tiposDe(grupo) : [];
      const elegirMv = (g, t = '') => { setMvMenu(false); elegir(g, t); };
      const nFiltros = fTalla.length + fColor.length + fPrecio.length;

      const fila = (p, i) => {
        const img = imagenProducto(p), pr = precioProducto(p), fav = favs.includes(p.id), ec = enCarrito(p);
        return (
          <div key={p.id || i} className="mv-card" style={{ border: ec ? `2px solid ${DOR}` : undefined }}>
            <div className="mv-card-img" onClick={() => abrirModal(p)}>
              {img ? <img src={img} alt={nombreProducto(p)} loading="lazy" /> : <span style={{ fontSize: 40, opacity: .3 }}>👗</span>}
              {p.codigo && <span className="ch-cod">#{p.codigo}</span>}
              {ec && <span className="ch-qty">×{ec.cantidad}</span>}
            </div>
            <div className="mv-card-body">
              <div className="mv-card-top">
                <div className="mv-card-nom" onClick={() => abrirModal(p)}>{nombreProducto(p)}</div>
                {conFavs && <button className="mv-heart" aria-label="Favorito" onClick={() => toggleFav(p.id)}><Ic n={fav ? 'corazonLleno' : 'corazon'} c={fav ? '#c0392b' : DOR} s={24} /></button>}
              </div>
              {!p.es_catalogo && pr != null && pr !== '' && <span className="ch-precio mv-precio">{formatPrecio(pr)}</span>}
              <button className="mv-add" onClick={() => onAgregar?.(p)}><Ic n="carrito" c="#fff" s={20} /> Agregar al carrito</button>
            </div>
          </div>
        );
      };

      return (
        <div style={{ width: '100%', minHeight: '100vh', background: '#fbf8f1', color: '#1f1b14', fontFamily: "'Segoe UI', Arial, sans-serif" }}>
          <style>{`
            .ch-badge { position:absolute; top:-6px; right:-8px; background:${DOR}; color:${NEG}; font-size:11px; font-weight:800; min-width:18px; height:18px; border-radius:9px; display:flex; align-items:center; justify-content:center; padding:0 4px; }
            .ch-precio { background:linear-gradient(180deg,#f6dc8c,${DOR}); color:${NEG}; font-weight:800; padding:5px 12px; border-radius:16px; font-size:15px; }
            .ch-cod { position:absolute; top:8px; left:8px; background:rgba(255,255,255,.9); color:#888; font-size:11px; font-weight:700; padding:2px 7px; border-radius:10px; z-index:1; }
            .ch-qty { position:absolute; bottom:8px; left:8px; background:${DOR}; color:${NEG}; font-size:12px; font-weight:800; padding:2px 8px; border-radius:10px; z-index:1; }
            .ch-pronto { padding:40px 10px; text-align:center; color:#8a7340; font-family:Georgia, serif; font-style:italic; font-size:18px; }
            .ch-h2 { font-family:Georgia, serif; font-style:italic; font-size:26px; margin:8px 0 14px; display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
            .ch-foot { background:${NEG}; color:#fff; border-top:3px solid ${DOR}; }
            .ch-foot-it { display:flex; align-items:center; gap:12px; font-size:15px; }
            .ch-foot-wa { font-weight:800; letter-spacing:.5px; }
            .ch-red { width:40px; height:40px; border-radius:50%; background:${DOR}; display:flex; align-items:center; justify-content:center; }
            .mv-top { position:sticky; top:0; z-index:100; background:${NEG}; border-bottom:2px solid ${DOR}; box-shadow:0 2px 10px rgba(0,0,0,.35); }
            .mv-head { display:flex; align-items:center; justify-content:space-between; padding:10px 12px 6px; gap:8px; }
            .mv-btn { background:none; border:none; padding:4px; cursor:pointer; display:flex; align-items:center; position:relative; color:#fff; text-decoration:none; }
            .mv-logo { flex:1; display:flex; justify-content:center; cursor:pointer; min-width:0; }
            .mv-logo img { height:34px; width:auto; max-width:100%; display:block; }
            .mv-icons { display:flex; gap:10px; align-items:center; }
            .mv-search { margin:2px 12px 8px; position:relative; }
            .mv-search input { width:100%; box-sizing:border-box; padding:10px 14px 10px 40px; border-radius:24px; border:none; font-size:15px; outline:none; }
            .mv-search .lupa { position:absolute; left:13px; top:50%; transform:translateY(-50%); display:flex; }
            .mv-tabs { display:flex; gap:4px; overflow-x:auto; padding:0 8px 8px; scrollbar-width:none; }
            .mv-tabs::-webkit-scrollbar { display:none; }
            .mv-tab { background:none; border:none; color:#fff; font-size:14px; font-weight:600; white-space:nowrap; padding:7px 13px; border-radius:18px; display:flex; align-items:center; gap:4px; cursor:pointer; text-decoration:none; }
            .mv-tab.on { background:linear-gradient(180deg,#f3d27a,${DOR}); color:${NEG}; font-weight:800; }
            .mv-sub { display:flex; gap:6px; overflow-x:auto; padding:10px 12px 0; scrollbar-width:none; }
            .mv-sub::-webkit-scrollbar { display:none; }
            .mv-sub span { flex:0 0 auto; border:1px solid ${DOR}; color:#5a4515; background:#fff; padding:5px 12px; border-radius:16px; font-size:13px; font-weight:600; }
            .mv-sub span.on { background:${DOR}; color:${NEG}; }
            .mv-benef { display:grid; grid-template-columns:repeat(3,1fr); background:#f7f1e3; padding:10px 6px; }
            .mv-benef-it { display:flex; align-items:center; gap:6px; padding:0 6px; }
            .mv-benef-it + .mv-benef-it { border-left:1px solid #d9c79a; }
            .mv-benef-tit { font-size:12px; font-weight:700; line-height:1.15; }
            .mv-benef-sub { font-size:11px; color:#555; line-height:1.15; }
            .mv-benef-sub.dest { color:${DOR}; font-family:Georgia,serif; font-style:italic; font-weight:800; font-size:15px; }
            .mv-sec-head { display:flex; justify-content:space-between; align-items:center; padding:16px 14px 6px; }
            .mv-sec-tit { font-family:Georgia,serif; font-style:italic; font-weight:700; font-size:22px; display:flex; align-items:center; gap:8px; white-space:nowrap; }
            .mv-vermas { background:#f6e3ad; color:${NEG}; font-size:14px; font-weight:700; padding:6px 14px; border-radius:18px; border:none; cursor:pointer; white-space:nowrap; flex:0 0 auto; }
            .mv-tools { display:flex; align-items:center; gap:10px; padding:4px 14px 10px; }
            .mv-filtrar { background:#f1ead8; border:none; border-radius:18px; padding:8px 14px; font-size:14px; font-weight:700; display:flex; align-items:center; gap:6px; cursor:pointer; color:#1f1b14; }
            .mv-orden { margin-left:auto; display:flex; align-items:center; gap:6px; font-size:13px; color:#555; }
            .mv-orden select { background:#f1ead8; border:none; border-radius:18px; padding:8px 10px; font-size:14px; font-weight:700; color:#1f1b14; }
            .mv-lista { display:flex; flex-direction:column; gap:12px; padding:0 12px 24px; }
            .mv-card { display:flex; background:#fff; border-radius:16px; overflow:hidden; box-shadow:0 2px 10px rgba(40,30,10,.10); border:1px solid #efe6d2; min-height:150px; }
            .mv-card-img { position:relative; flex:0 0 44%; background:#f5f2ec; display:flex; align-items:center; justify-content:center; cursor:pointer; }
            .mv-card-img img { width:100%; height:100%; object-fit:cover; position:absolute; inset:0; }
            .mv-card-body { flex:1; padding:10px 12px; display:flex; flex-direction:column; gap:8px; min-width:0; }
            .mv-card-top { display:flex; gap:6px; align-items:flex-start; }
            .mv-card-nom { flex:1; font-size:16px; font-weight:700; line-height:1.2; cursor:pointer; }
            .mv-heart { background:none; border:none; padding:0; cursor:pointer; display:flex; }
            .mv-precio { align-self:flex-start; font-size:17px; padding:5px 14px; }
            .mv-add { margin-top:auto; background:${NEG}; color:#fff; border:none; border-radius:10px; padding:10px 8px; font-size:15px; font-weight:600; display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; }
            .mv-velo { position:fixed; inset:0; background:rgba(0,0,0,.5); z-index:300; }
            .mv-drawer { position:fixed; top:0; left:0; bottom:0; width:78%; max-width:320px; background:${NEG}; z-index:301; overflow-y:auto; padding:16px 0; border-right:2px solid ${DOR}; }
            .mv-drawer .it { color:#fff; padding:12px 20px; font-size:16px; font-weight:600; cursor:pointer; display:block; text-decoration:none; }
            .mv-drawer .sub { color:#d8c58f; padding:8px 20px 8px 36px; font-size:14px; cursor:pointer; }
            .mv-sheet { position:fixed; left:0; right:0; bottom:0; max-height:75vh; overflow-y:auto; background:#fff; z-index:301; border-radius:20px 20px 0 0; padding:16px 16px 24px; }
            .mv-sheet h4 { margin:12px 0 8px; font-size:13px; color:${tm.filtroLabel}; }
            .mv-chips { display:flex; flex-wrap:wrap; gap:8px; }
          `}</style>

          {/* ══ CABECERA ══ */}
          <div className="mv-top">
            <div className="mv-head">
              <button className="mv-btn" aria-label="Menú" onClick={() => setMvMenu(true)}><svg width="28" height="28" viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg></button>
              <div className="mv-logo" onClick={irInicio}>
                {cfg.logo_url ? <img src={cfg.logo_url} alt={cfg.nombre_tienda || ''} /> : <strong style={{ color: DOR, fontSize: 22 }}>{cfg.nombre_tienda}</strong>}
              </div>
              <div className="mv-icons">
                {whatsapp && conCuenta && <a className="mv-btn" href={waCuenta} target="_blank" rel="noopener noreferrer" aria-label="Mi cuenta"><Ic n="usuario" c="#fff" s={24} /></a>}
                {conFavs && <button className="mv-btn" aria-label="Favoritos" onClick={() => elegir(grupo === 'favoritos' ? null : 'favoritos')}><Ic n="corazon" c="#fff" s={24} />{favs.length > 0 && <span className="ch-badge">{favs.length}</span>}</button>}
                <button className="mv-btn" aria-label="Carrito" onClick={onVerCarrito}><Ic n="carrito" c="#fff" s={24} /><span className="ch-badge">{totalItems}</span></button>
              </div>
            </div>
            <div className="mv-search">
              <span className="lupa"><Ic n="lupa" c="#333" s={18} /></span>
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.target.blur(); irProductos(); } }} type="search" placeholder="Buscar productos..." />
            </div>
            <nav className="mv-tabs">
              <button className={'mv-tab' + (!grupo ? ' on' : '')} onClick={irInicio}>Inicio</button>
              {menu.map((m) => (
                <button key={m.k} className={'mv-tab' + (grupo === m.k ? ' on' : '')} onClick={() => elegir(m.k)}>
                  {m.t}{m.sub && <Ic n="abajo" c={grupo === m.k ? NEG : DOR} s={13} />}
                </button>
              ))}
              <a className="mv-tab" href="#visitanos">Visítanos</a>
            </nav>
          </div>

          {/* ══ BANNERS (versión celular si existe) ══ */}
          {!grupo && !busqueda && (bannersMovil.length > 0
            ? <Carrusel banners={bannersMovil} alt={cfg.nombre_tienda || ''} fondo={NEG} />
            : cfg.hero_url ? <img src={cfg.hero_url} alt="" style={{ width: '100%', display: 'block' }} /> : null)}

          {/* ══ BENEFICIOS ══ */}
          {!grupo && !busqueda && benef.length > 0 && (
            <section className="mv-benef">
              {benef.slice(0, 3).map((b, i) => (
                <div key={i} className="mv-benef-it">
                  <Ic n={b[0]} c={DOR} s={26} />
                  <div><div className="mv-benef-tit">{b[1]}</div>{b[2] && <div className={'mv-benef-sub' + (b[3] ? ' dest' : '')}>{b[2]}</div>}</div>
                </div>
              ))}
            </section>
          )}

          {/* ══ LISTADO ══ */}
          <section id="productos">
            <div className="mv-sec-head">
              <span className="mv-sec-tit"><Ic n="gancho" c={DOR} s={28} /> {titulo}</span>
              {grupo
                ? <button className="mv-vermas" onClick={() => { setGrupo(null); setFTipo([]); }}>Ver todo ✕</button>
                : <button className="mv-vermas" onClick={() => elegir('mujer')}>Ver más ›</button>}
            </div>
            {tiposGrupo.length > 0 && (
              <div className="mv-sub">
                <span className={!fTipo.length ? 'on' : ''} onClick={() => setFTipo([])}>Todo</span>
                {tiposGrupo.map((t) => <span key={t} className={fTipo.includes(t) ? 'on' : ''} onClick={() => setFTipo(togSel(fTipo, t))}>{t}</span>)}
              </div>
            )}
            <div className="mv-tools" style={{ paddingTop: 10 }}>
              <button className="mv-filtrar" onClick={() => setMvFiltros(true)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1f1b14" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="9" cy="6" r="2" fill="#fff" /><circle cx="15" cy="12" r="2" fill="#fff" /><circle cx="8" cy="18" r="2" fill="#fff" /></svg>
                Filtrar{nFiltros > 0 && ` (${nFiltros})`}
              </button>
              <label className="mv-orden">Ordenar por:
                <select value={mvOrden} onChange={(e) => setMvOrden(e.target.value)}>
                  <option value="destacados">Destacados</option>
                  <option value="nuevos">Más nuevos</option>
                  <option value="menor">Menor precio</option>
                  <option value="mayor">Mayor precio</option>
                </select>
              </label>
            </div>
            {conContador && <p style={{ fontSize: 13, color: '#999', margin: '0 14px 10px' }}>{T.nResultados(lista.length)}</p>}
            {lista.length
              ? <div className="mv-lista">{lista.map(fila)}</div>
              : <div className="ch-pronto">{grupo === 'favoritos' ? 'Aún no tienes favoritos: toca el ♡ de una prenda' : '✨ Muy pronto nuevas prendas aquí'}</div>}
          </section>

          {/* ══ VISÍTANOS ══ */}
          <section id="visitanos" style={{ padding: '24px 14px', background: '#f7f1e3' }}>
            <h2 className="ch-h2" style={{ justifyContent: 'center', fontSize: 24 }}>Visítanos</h2>
            {cfg.mapa_url && <div style={{ marginBottom: 12 }}><img src={cfg.mapa_url} alt="Cómo llegar" onClick={() => setVerMapa(true)} style={{ width: '100%', borderRadius: 16, display: 'block', cursor: 'zoom-in' }} />{pistaZoom}</div>}{visorMapa}
            {cfg.horarios && <div style={{ background: '#fff', borderRadius: 16, padding: '14px 16px', border: '1px solid #efe6d2', marginBottom: 12 }}><b>🕒 Horarios de atención</b><p style={{ margin: '6px 0 0', whiteSpace: 'pre-line' }}>{cfg.horarios}</p></div>}
            <div style={{ background: '#fff', borderRadius: 16, padding: '14px 16px', border: '1px solid #efe6d2' }}>
              <b>📞 Contáctanos</b>
              {cfg.direccion && <p style={{ margin: '6px 0 10px' }}>📍 {cfg.direccion}</p>}
              {whatsapp && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', justifyContent: 'center', gap: 8, background: '#25D366', color: '#fff', padding: '12px 20px', borderRadius: 50, fontWeight: 800, textDecoration: 'none' }}>WhatsApp {whatsapp}</a>}
            </div>
          </section>

          {/* ══ PIE ══ */}
          <footer className="ch-foot" style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {cfg.direccion && <div className="ch-foot-it"><Ic n="pin" c={DOR} s={26} /><span>{cfg.direccion}</span></div>}
            {whatsapp && <a className="ch-foot-it" href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#fff', textDecoration: 'none' }}><Ic n="whatsapp" c={DOR} s={28} /><span className="ch-foot-wa" style={{ fontSize: 20 }}>{String(whatsapp).replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}</span></a>}
            {(redes.facebook || redes.instagram || redes.tiktok) && (
              <div className="ch-foot-it"><span style={{ fontSize: 14 }}>Síguenos:</span>
                {redes.facebook && <a className="ch-red" href={redes.facebook} target="_blank" rel="noopener noreferrer"><Ic n="facebook" c={NEG} s={20} /></a>}
                {redes.instagram && <a className="ch-red" href={redes.instagram} target="_blank" rel="noopener noreferrer"><Ic n="instagram" c={NEG} s={20} /></a>}
                {redes.tiktok && <a className="ch-red" href={redes.tiktok} target="_blank" rel="noopener noreferrer"><Ic n="tiktok" c={NEG} s={20} /></a>}
              </div>
            )}
            {onIntranet && <p onClick={onIntranet} style={{ textAlign: 'center', fontSize: 11, color: '#666', margin: 0, cursor: 'pointer' }}>· intranet ·</p>}
          </footer>

          {/* ══ MENÚ ☰ ══ */}
          {mvMenu && <>
            <div className="mv-velo" onClick={() => setMvMenu(false)} />
            <div className="mv-drawer">
              <div style={{ padding: '0 20px 14px', borderBottom: `1px solid ${DOR}`, marginBottom: 8 }}>
                {cfg.logo_url ? <img src={cfg.logo_url} alt="" style={{ height: 30 }} /> : <strong style={{ color: DOR }}>{cfg.nombre_tienda}</strong>}
                {cfg.slogan && <div style={{ color: DOR, fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 14, marginTop: 6 }}>{cfg.slogan}</div>}
              </div>
              <div className="it" onClick={() => { setMvMenu(false); irInicio(); }}>Inicio</div>
              {menu.map((m) => (
                <div key={m.k}>
                  <div className="it" onClick={() => elegirMv(m.k)}>{m.t}</div>
                  {m.sub && tiposDe(m.k).map((t) => <div key={t} className="sub" onClick={() => elegirMv(m.k, t)}>{t}</div>)}
                </div>
              ))}
              <a className="it" href="#visitanos" onClick={() => setMvMenu(false)}>Visítanos</a>
              {conFavs && <div className="it" onClick={() => elegirMv('favoritos')}>♡ Mis favoritos</div>}
              {whatsapp && conCuenta && <a className="it" href={waCuenta} target="_blank" rel="noopener noreferrer">Mi cuenta (WhatsApp)</a>}
            </div>
          </>}

          {/* ══ FILTROS (panel inferior) ══ */}
          {mvFiltros && <>
            <div className="mv-velo" onClick={() => setMvFiltros(false)} />
            <div className="mv-sheet">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b style={{ fontSize: 18 }}>Filtrar</b>
                <button onClick={() => setMvFiltros(false)} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer' }}>✕</button>
              </div>
              {opciones.generos.length > 0 && <><h4>{T.para}</h4><div className="mv-chips">{opciones.generos.map((g) => <span key={g} onClick={() => setFGenero(togSel(fGenero, g))} style={chipFiltro(fGenero.includes(g))}>{g}</span>)}</div></>}
              {opciones.tipos.length > 0 && <><h4>{T.categoria}</h4><div className="mv-chips">{opciones.tipos.map((tp) => <span key={tp} onClick={() => setFTipo(togSel(fTipo, tp))} style={chipFiltro(fTipo.includes(tp))}>{tp}</span>)}</div></>}
              {opciones.marcas.length > 0 && <><h4>{T.marca}</h4><div className="mv-chips">{opciones.marcas.map((m) => <span key={m} onClick={() => setFMarca(togSel(fMarca, m))} style={chipFiltro(fMarca.includes(m))}>{m}</span>)}</div></>}
              {opciones.tallas.length > 0 && <><h4>{T.talla}</h4><div className="mv-chips">{opciones.tallas.map((t) => <span key={t} onClick={() => setFTalla(togSel(fTalla, t))} style={chipFiltro(fTalla.includes(t))}>{t}</span>)}</div></>}
              {opciones.colores.length > 0 && <><h4>{T.color}</h4><div className="mv-chips">{opciones.colores.map((c) => <span key={c} onClick={() => setFColor(togSel(fColor, c))} style={chipFiltro(fColor.includes(c))}>{c}</span>)}</div></>}
              {opciones.precios.length > 0 && <><h4>{T.precio}</h4><div className="mv-chips">{opciones.precios.map((pr) => <span key={pr} onClick={() => setFPrecio(togSel(fPrecio, pr))} style={chipFiltro(fPrecio.includes(pr))}>{formatPrecio(pr)}</span>)}</div></>}
              <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
                <button onClick={limpiarFiltros} style={{ flex: 1, padding: 12, borderRadius: 12, border: `1px solid ${DOR}`, background: '#fff', fontWeight: 700 }}>Limpiar Filtros</button>
                <button onClick={() => { setMvFiltros(false); irProductos(); }} style={{ flex: 2, padding: 12, borderRadius: 12, border: 'none', background: NEG, color: '#fff', fontWeight: 700 }}>Aplicar Filtros</button>
              </div>
            </div>
          </>}

          {overlays}
        </div>
      );
    }

    return (
        <div style={{ width: '100%', minHeight: '100vh', background: '#fff', color: '#1f1b14', fontFamily: "'Segoe UI', Arial, sans-serif" }}>
        <style>{`
          .ch-top { position:sticky; top:0; z-index:100; background:${NEG}; box-shadow:0 2px 12px rgba(0,0,0,.35); }
          .ch-head { max-width:1240px; margin:0 auto; padding:10px 24px 8px; display:flex; align-items:center; gap:22px; border-bottom:1px solid ${DOR}; }
          .ch-brand { display:flex; align-items:center; gap:16px; flex:0 0 auto; }
          .ch-brand img { height:46px; width:auto; display:block; }
          .ch-brand .sep { width:1px; height:42px; background:${DOR}; opacity:.8; }
          .ch-slogan { color:${DOR}; font-family:Georgia, 'Times New Roman', serif; font-style:italic; font-size:16px; line-height:1.15; max-width:190px; }
          .ch-search { flex:1 1 auto; max-width:420px; margin:0 auto; position:relative; }
          .ch-search input { width:100%; box-sizing:border-box; padding:10px 16px 10px 42px; border-radius:24px; border:none; font-size:14px; outline:none; }
          .ch-search .lupa { position:absolute; left:14px; top:50%; transform:translateY(-50%); display:flex; }
          .ch-icons { display:flex; gap:22px; flex:0 0 auto; }
          .ch-icon { background:none; border:none; color:#fff; cursor:pointer; display:flex; flex-direction:column; align-items:center; gap:3px; font-size:12px; position:relative; text-decoration:none; padding:0; }
          .ch-badge { position:absolute; top:-6px; right:-8px; background:${DOR}; color:${NEG}; font-size:11px; font-weight:800; min-width:18px; height:18px; border-radius:9px; display:flex; align-items:center; justify-content:center; padding:0 4px; }
          .ch-nav { max-width:1240px; margin:0 auto; display:flex; justify-content:space-around; align-items:center; padding:6px 24px; }
          .ch-nav-item { position:relative; }
          .ch-nav-btn { background:none; border:none; color:#fff; font-size:15px; font-weight:600; cursor:pointer; padding:7px 14px; border-radius:20px; display:flex; align-items:center; gap:5px; }
          .ch-nav-btn.on { background:linear-gradient(180deg,#f3d27a,${DOR}); color:${NEG}; font-weight:800; }
          .ch-drop { display:none; position:absolute; top:100%; left:50%; transform:translateX(-50%); background:#fff; border:1px solid ${DOR}; border-radius:12px; padding:8px 0; min-width:180px; box-shadow:0 10px 24px rgba(0,0,0,.18); z-index:120; }
          .ch-nav-item:hover .ch-drop { display:block; }
          .ch-drop div { padding:8px 18px; font-size:14px; color:#222; cursor:pointer; white-space:nowrap; }
          .ch-drop div:hover { background:#f7f0dd; }
          .ch-benef { display:flex; justify-content:space-around; align-items:center; background:#f7f1e3; padding:14px 4%; gap:12px; }
          .ch-benef-it { display:flex; align-items:center; gap:14px; flex:1 1 0; justify-content:center; }
          .ch-benef-it + .ch-benef-it { border-left:1px solid #d9c79a; }
          .ch-benef-tit { font-weight:700; font-size:17px; color:#1f1b14; }
          .ch-benef-sub { font-size:14px; color:#444; }
          .ch-benef-sub.dest { color:${DOR}; font-family:Georgia, serif; font-style:italic; font-weight:800; font-size:22px; }
          .ch-secs { display:flex; gap:22px; padding:26px 3%; flex-wrap:wrap; }
          .ch-sec { flex:1 1 460px; background:#faf6ec; border-radius:22px; padding:16px 18px 18px; }
          .ch-sec-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; }
          .ch-sec-tit { font-family:Georgia, serif; font-style:italic; font-weight:700; font-size:26px; display:flex; align-items:center; gap:10px; }
          .ch-vermas { font-size:14px; font-weight:600; cursor:pointer; text-decoration:underline; }
          .ch-sec-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }
          .ch-pronto { padding:40px 10px; text-align:center; color:#8a7340; font-family:Georgia, serif; font-style:italic; font-size:18px; }
          .ch-card { background:#fff; border-radius:16px; overflow:hidden; box-shadow:0 2px 10px rgba(40,30,10,.10); display:flex; flex-direction:column; border:1px solid #efe6d2; }
          .ch-card-img { position:relative; height:200px; background:#f5f2ec; display:flex; align-items:center; justify-content:center; cursor:pointer; }
          .ch-card-s .ch-card-img { height:150px; }
          .ch-card-img img { width:100%; height:100%; object-fit:cover; }
          .ch-heart { position:absolute; top:8px; right:8px; background:rgba(255,255,255,.92); border:none; border-radius:50%; width:32px; height:32px; display:flex; align-items:center; justify-content:center; cursor:pointer; }
          .ch-cod { position:absolute; top:8px; left:8px; background:rgba(255,255,255,.9); color:#888; font-size:11px; font-weight:700; padding:2px 7px; border-radius:10px; }
          .ch-qty { position:absolute; bottom:8px; left:8px; background:${DOR}; color:${NEG}; font-size:12px; font-weight:800; padding:2px 8px; border-radius:10px; }
          .ch-card-body { padding:10px 12px 12px; display:flex; flex-direction:column; gap:8px; flex:1; }
          .ch-card-nom { font-size:14px; font-weight:600; color:#222; cursor:pointer; min-height:34px; }
          .ch-card-pie { display:flex; justify-content:space-between; align-items:center; margin-top:auto; }
          .ch-precio { background:linear-gradient(180deg,#f6dc8c,${DOR}); color:${NEG}; font-weight:800; padding:5px 12px; border-radius:16px; font-size:15px; }
          .ch-add { background:${NEG}; border:none; border-radius:10px; width:40px; height:34px; display:flex; align-items:center; justify-content:center; cursor:pointer; }
          .ch-todos { padding:10px 3% 40px; background:#fff; }
          .ch-h2 { font-family:Georgia, serif; font-style:italic; font-size:26px; margin:8px 0 14px; display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
          .ch-chip-g { font-family:Arial; font-style:normal; font-size:13px; background:${DOR}; color:${NEG}; padding:4px 12px; border-radius:14px; cursor:pointer; font-weight:700; }
          .ch-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:16px; }
          .ch-foot { background:${NEG}; color:#fff; border-top:3px solid ${DOR}; position:relative; }
          .ch-foot-in { max-width:1240px; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:18px; padding:22px 24px; flex-wrap:wrap; }
          .ch-foot-it { display:flex; align-items:center; gap:12px; font-size:15px; }
          .ch-foot-it + .ch-foot-it { border-left:1px solid rgba(212,165,55,.45); padding-left:18px; }
          .ch-foot-dest { color:${DOR}; font-weight:800; font-size:18px; }
          .ch-foot-wa { font-size:24px; font-weight:800; letter-spacing:.5px; }
          .ch-red { width:40px; height:40px; border-radius:50%; background:${DOR}; display:flex; align-items:center; justify-content:center; }
          .ch-foot-line { height:2px; background:linear-gradient(90deg,transparent,${DOR},transparent); }
          @media (max-width:900px){
            .ch-slogan, .ch-brand .sep { display:none; }
            .ch-head { flex-wrap:wrap; gap:10px; padding:10px 14px; }
            .ch-search { order:3; flex:1 1 100%; max-width:none; }
            .ch-icons { margin-left:auto; gap:16px; }
            .ch-nav { overflow-x:auto; justify-content:flex-start; gap:4px; padding:6px 10px; }
            .ch-nav-btn { white-space:nowrap; font-size:14px; }
            .ch-drop { display:none !important; }
            .ch-benef { flex-direction:column; align-items:stretch; }
            .ch-benef-it + .ch-benef-it { border-left:none; border-top:1px solid #d9c79a; padding-top:10px; }
            .ch-benef-it { justify-content:flex-start; }
            .ch-sec-grid { grid-template-columns:repeat(3,1fr); gap:8px; }
            .ch-card-s .ch-card-img { height:120px; }
            .ch-grid { grid-template-columns:repeat(2,1fr); gap:10px; }
            .ch-foot-it + .ch-foot-it { border-left:none; padding-left:0; }
          }
        `}</style>

        {/* ══ CABECERA + MENÚ ══ */}
        <div className="ch-top">
          <header className="ch-head">
            <div className="ch-brand" onClick={irInicio} style={{ cursor: 'pointer' }}>
              {cfg.logo_url ? <img src={cfg.logo_url} alt={cfg.nombre_tienda || ''} /> : <strong style={{ color: DOR, fontSize: 24 }}>{cfg.nombre_tienda}</strong>}
              {cfg.slogan && <><span className="sep" /><span className="ch-slogan">{cfg.slogan}</span></>}
            </div>
            <div className="ch-search">
              <span className="lupa"><Ic n="lupa" c="#333" s={18} /></span>
              <input value={busqueda} onChange={(e) => { setBusqueda(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') irProductos(); }} type="search" placeholder="Buscar productos..." />
            </div>
            <div className="ch-icons">
              {whatsapp && conCuenta && <a className="ch-icon" href={waCuenta} target="_blank" rel="noopener noreferrer"><Ic n="usuario" c="#fff" s={24} />Mi Cuenta</a>}
{conFavs && (              <button className="ch-icon" onClick={() => elegir(grupo === 'favoritos' ? null : 'favoritos')}>
                <Ic n="corazon" c="#fff" s={24} />Favoritos{favs.length > 0 && <span className="ch-badge">{favs.length}</span>}
              </button>)}
              <button className="ch-icon" onClick={onVerCarrito}>
                <Ic n="carrito" c="#fff" s={24} />Carrito<span className="ch-badge">{totalItems}</span>
              </button>
            </div>
          </header>
          <nav className="ch-nav">
            <div className="ch-nav-item"><button className={'ch-nav-btn' + (!grupo ? ' on' : '')} onClick={irInicio}>Inicio</button></div>
            {menu.map((m) => {
              const tipos = m.sub ? tiposDe(m.k) : [];
              return (
                <div key={m.k} className="ch-nav-item">
                  <button className={'ch-nav-btn' + (grupo === m.k ? ' on' : '')} onClick={() => elegir(m.k)}>
                    {m.t}{m.sub && <Ic n="abajo" c={grupo === m.k ? NEG : '#fff'} s={14} />}
                  </button>
                  {m.sub && tipos.length > 0 && (
                    <div className="ch-drop">
                      <div onClick={() => elegir(m.k)}><b>Ver todo</b></div>
                      {tipos.map((t) => <div key={t} onClick={() => elegir(m.k, t)}>{t}</div>)}
                    </div>
                  )}
                </div>
              );
            })}
            <div className="ch-nav-item"><a className="ch-nav-btn" href="#visitanos" style={{ textDecoration: 'none' }}>Visítanos</a></div>
          </nav>
        </div>

        {/* ══ BANNERS ══ */}
        {banners.length > 0
          ? <Carrusel banners={banners} alt={cfg.nombre_tienda || ''} fondo={NEG} />
          : cfg.hero_url ? <img src={cfg.hero_url} alt="" style={{ width: '100%', display: 'block' }} /> : null}

        {/* ══ BENEFICIOS (íconos de línea dorados) ══ */}
        {benef.length > 0 && (
          <section className="ch-benef">
            {benef.map((b, i) => (
              <div key={i} className="ch-benef-it">
                <Ic n={b[0]} c={DOR} s={44} />
                <div>
                  <div className="ch-benef-tit">{b[1]}</div>
                  {b[2] && <div className={'ch-benef-sub' + (b[3] ? ' dest' : '')}>{b[2]}</div>}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* ══ MODA MUJER / MODA HOMBRE ══ */}
        {!grupo && !busqueda && (
          <section className="ch-secs">
            {seccion('mujer', 'Moda Mujer')}
            {seccion('hombre', 'Moda Hombre')}
          </section>
        )}

        {/* ══ CATÁLOGO COMPLETO (con filtros) ══ */}
        <section id="productos" className="ch-todos">
          <h2 className="ch-h2">
            {grupo === 'mujer' ? 'Ropa Mujer' : grupo === 'hombre' ? 'Ropa Hombre' : grupo === 'accesorios' ? 'Accesorios'
              : grupo === 'ofertas' ? 'Ofertas' : grupo === 'favoritos' ? 'Mis favoritos' : 'Todos nuestros productos'}
            {fTipo.length > 0 && <span className="ch-chip-g" onClick={() => setFTipo([])}>{fTipo.join(', ')} ✕</span>}
            {grupo && <span className="ch-chip-g" onClick={() => { setGrupo(null); setFTipo([]); }} style={{ background: '#eee', color: '#333' }}>Ver todo ✕</span>}
          </h2>
          <div style={{ background: '#fff', border: '1px solid #efe6d2', borderRadius: 16, padding: '12px 14px', marginBottom: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {opciones.generos.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 60 }}>{T.para}</span>
                {opciones.generos.map((g) => <span key={g} onClick={() => setFGenero(togSel(fGenero, g))} style={chipFiltro(fGenero.includes(g))}>{g}</span>)}
              </div>
            )}
            {opciones.tipos.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 60 }}>{T.categoria}</span>
                {opciones.tipos.map((tp) => <span key={tp} onClick={() => setFTipo(togSel(fTipo, tp))} style={chipFiltro(fTipo.includes(tp))}>{tp}</span>)}
              </div>
            )}
            {opciones.marcas.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 60 }}>{T.marca}</span>
                {opciones.marcas.map((m) => <span key={m} onClick={() => setFMarca(togSel(fMarca, m))} style={chipFiltro(fMarca.includes(m))}>{m}</span>)}
              </div>
            )}
            {opciones.tallas.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 60 }}>{T.talla}</span>
                {opciones.tallas.map((t) => <span key={t} onClick={() => setFTalla(togSel(fTalla, t))} style={chipFiltro(fTalla.includes(t))}>{t}</span>)}
              </div>
            )}
            {opciones.colores.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 60 }}>{T.color}</span>
                {opciones.colores.map((c) => <span key={c} onClick={() => setFColor(togSel(fColor, c))} style={chipFiltro(fColor.includes(c))}>{c}</span>)}
              </div>
            )}
            {opciones.precios.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 60 }}>{T.precio}</span>
                {opciones.precios.map((pr) => <span key={pr} onClick={() => setFPrecio(togSel(fPrecio, pr))} style={chipFiltro(fPrecio.includes(pr))}>{formatPrecio(pr)}</span>)}
              </div>
            )}
            {hayFiltros && <div><span onClick={limpiarFiltros} style={{ fontSize: 12, color: '#8a7340', cursor: 'pointer', fontWeight: 700, textDecoration: 'underline' }}>{T.limpiar}</span></div>}
          </div>
          {conContador && <p style={{ fontSize: 13, color: '#999', margin: '0 0 12px' }}>{T.nResultados(filtrados.length)}</p>}
          {filtrados.length
            ? <div className="ch-grid">{filtrados.map((p, i) => tarjeta(p, i, false))}</div>
            : <div className="ch-pronto">{grupo === 'favoritos' ? 'Aún no tienes favoritos: toca el ♡ de una prenda' : '✨ Muy pronto nuevas prendas aquí'}</div>}
        </section>

        {/* ══ VISÍTANOS ══ */}
        <section id="visitanos" style={{ padding: '36px 4%', background: '#faf6ec' }}>
          <h2 className="ch-h2" style={{ justifyContent: 'center' }}>Visítanos</h2>
          <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', flexWrap: 'wrap', gap: 20 }}>
            {cfg.mapa_url && <div style={{ flex: '1 1 320px' }}><img src={cfg.mapa_url} alt="Cómo llegar" onClick={() => setVerMapa(true)} style={{ width: '100%', borderRadius: 18, display: 'block', cursor: 'zoom-in' }} />{pistaZoom}</div>}{visorMapa}
            <div style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {cfg.horarios && <div style={{ background: '#fff', borderRadius: 18, padding: '18px 20px', border: '1px solid #efe6d2' }}><b>🕒 Horarios de atención</b><p style={{ margin: '8px 0 0', whiteSpace: 'pre-line' }}>{cfg.horarios}</p></div>}
              <div style={{ background: '#fff', borderRadius: 18, padding: '18px 20px', border: '1px solid #efe6d2' }}>
                <b>📞 Contáctanos</b>
                {cfg.direccion && <p style={{ margin: '8px 0' }}>📍 {cfg.direccion}</p>}
                {whatsapp && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', gap: 8, background: '#25D366', color: '#fff', padding: '10px 20px', borderRadius: 50, fontWeight: 800, textDecoration: 'none' }}>WhatsApp {whatsapp}</a>}
              </div>
            </div>
          </div>
        </section>

        {/* ══ PIE ══ */}
        <footer className="ch-foot">
          <div className="ch-foot-in">
            {benef[0] && <div className="ch-foot-it"><Ic n="tienda" c={DOR} s={34} /><span>{benef[0][1]} <span className="ch-foot-dest">{benef[0][2]}</span></span></div>}
            {cfg.direccion && <div className="ch-foot-it"><Ic n="pin" c={DOR} s={30} /><span>{cfg.direccion}</span></div>}
            {whatsapp && <a className="ch-foot-it" href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#fff', textDecoration: 'none' }}><Ic n="whatsapp" c={DOR} s={34} /><span>Contáctanos:<br /><span className="ch-foot-wa">{String(whatsapp).replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}</span></span></a>}
            {benef[1] && <div className="ch-foot-it"><Ic n="camion" c={DOR} s={34} /><span>{benef[1][1]}</span></div>}
            {(redes.facebook || redes.instagram || redes.tiktok) && (
              <div className="ch-foot-it"><span style={{ fontSize: 14 }}>Síguenos en:</span>
                {redes.facebook && <a className="ch-red" href={redes.facebook} target="_blank" rel="noopener noreferrer"><Ic n="facebook" c={NEG} s={20} /></a>}
                {redes.instagram && <a className="ch-red" href={redes.instagram} target="_blank" rel="noopener noreferrer"><Ic n="instagram" c={NEG} s={20} /></a>}
                {redes.tiktok && <a className="ch-red" href={redes.tiktok} target="_blank" rel="noopener noreferrer"><Ic n="tiktok" c={NEG} s={20} /></a>}
              </div>
            )}
          </div>
          <div className="ch-foot-line" />
          {onIntranet && <p onClick={onIntranet} style={{ textAlign: 'center', fontSize: 11, color: '#666', padding: '8px', cursor: 'pointer', margin: 0 }}>· intranet ·</p>}
        </footer>
        {overlays}
      </div>
    );
  }

  return (
    <div style={{ width: "100%", minHeight: "100vh", background: tm.pageBg, color: tm.text, fontFamily: "Arial, Helvetica, sans-serif" }}>

      {/* ══ CABECERA + NAV (fijos) ══ */}
      <style>{`
        /* ─── ESCRITORIO (sin cambios) ─── */
        .lc-header { background:${tm.headerBg}; padding:10px 4%; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; }
        .lc-logo { display:flex; align-items:center; }
        .lc-logo img { width:200px; max-width:100%; height:48px; object-fit:contain; }
        .lc-search { flex:1 1 180px; max-width:340px; padding:11px 18px; border:1px solid ${tm.searchBorder}; border-radius:25px; font-size:14px; box-sizing:border-box; }
        .lc-vende { flex:1 1 260px; max-width:400px; display:flex; align-items:center; justify-content:center; }
        .lc-vende img { width:100%; height:auto; max-height:56px; object-fit:contain; display:block; }
        .lc-nav { background:${tm.navBg}; padding:12px 4%; display:flex; align-items:center; justify-content:center; gap:12px; flex-wrap:wrap; }
        .lc-navbtn { padding:9px 20px; border-radius:25px; font-weight:800; border:none; cursor:pointer; font-size:14px; }
        .lc-navbtn .ic { display:none; }

        /* ─── MÓVIL (≤640px): cabecera en 4 filas, como la referencia ─── */
        @media (max-width:640px){
          .lc-destacados { display:none; }
          .lc-header { padding:10px 14px; display:grid; grid-template-columns:1fr auto; grid-template-areas:"logo cart" "search search" "vende vende"; gap:10px 8px; align-items:center; }
          .lc-logo { grid-area:logo; justify-content:flex-start; }
          .lc-logo img { height:44px; width:auto; }
          .lc-cart { grid-area:cart; }
          .lc-search { grid-area:search; flex:none; width:100%; max-width:none; }
          .lc-vende { grid-area:vende; width:100%; max-width:none; }
          .lc-vende img { max-height:62px; }
        }
      `}</style>
      <div style={{ position: "sticky", top: 0, zIndex: 100, boxShadow: "0 2px 10px rgba(0,0,0,.08)" }}>
        <header className="lc-header">
          <div className="lc-logo">
            {cfg.logo_url
              ? <img src={cfg.logo_url} alt={cfg.nombre_tienda || "La Casita del Ahorro"} />
              : <strong style={{ color: tm.logoColor, fontSize: "22px" }}>{cfg.nombre_tienda || "LA CASITA DEL AHORRO"}</strong>}
          </div>
          <input className="lc-search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} type="search" placeholder={T.buscar} style={{ outlineColor: primario }} />
          {cfg.banner_vende_url && (
            <a className="lc-vende" href={`https://wa.me/51${String(whatsapp).replace(/\D/g, "")}?text=${encodeURIComponent('Hola ' + (cfg.nombre_tienda || 'La Casita del Ahorro') + '! 🛍️ Vi en su página el botón "¿Tienes productos para vender?" y quiero ofrecerles productos para vender / dejar en consignación.')}`}
              target="_blank" rel="noopener noreferrer" style={{ cursor: "pointer", textDecoration: "none" }}>
              <img src={cfg.banner_vende_url} alt="¿Tienes productos para vender? Click aquí" />
            </a>
          )}
          <button className="lc-cart" onClick={onVerCarrito} style={{ background: secundario, border: "none", color: tm.onSec, cursor: "pointer", fontWeight: 800, padding: "10px 16px", borderRadius: 25, fontSize: 13, whiteSpace: "nowrap" }}>
            🛒 {totalItems > 0 ? `${totalItems} · S/ ${Number(totalPrecio).toFixed(2)}` : T.carrito}
          </button>
        </header>

        <nav className="lc-nav">
          <button className="lc-navbtn" onClick={irInicio}
            style={{ background: lineaSel === 'todas' ? secundario : 'rgba(255,255,255,.12)', color: lineaSel === 'todas' ? tm.onSec : '#fff' }}>
            <span className="ic">🏠</span>{T.inicio}
          </button>
          {hayCategorias && categoriasActivas.map((linea, index) => (
            <button key={linea.id || index} className="lc-navbtn" onClick={() => setLineaSel(linea.id)}
              style={{ color: String(lineaSel) === String(linea.id) ? tm.onSec : "#fff", background: String(lineaSel) === String(linea.id) ? secundario : 'rgba(255,255,255,.12)', fontWeight: 700 }}>
              <span className="ic">{linea.icono || '🏷️'}</span>{nombreLinea(linea)}
            </button>
          ))}
          <a href="#visitanos" className="lc-navbtn" style={{ color: '#fff', textDecoration: 'none', background: 'rgba(255,255,255,.12)', fontWeight: 700, display: 'flex' }}>
            <span className="ic">📍</span>{lang === 'en' ? 'Visit us' : 'Visítanos'}
          </a>
        </nav>
      </div>

      {/* ══ BANNER ══
          PC: cover (llena todo el ancho). Celular: contain (completo, sin recortar). */}
      <style>{`
        .lc-banner { display:block; width:100%; height:auto; max-height:340px; object-fit:cover; object-position:center; background:${tm.bannerBg}; }
        @media (max-width:640px){
          .lc-banner { height:150px; object-fit:cover; }
        }
      `}</style>
      <section style={{ width: "100%", background: tm.bannerBg }}>
        {banners.length > 0 ? (
          <Carrusel banners={banners} alt={cfg.nombre_tienda || ''} fondo={tm.bannerBg} />
        ) : cfg.hero_url ? (
          <img className="lc-banner" src={cfg.hero_url} alt={cfg.nombre_tienda || "La Casita del Ahorro"} />
        ) : (
          <div style={{ width: "100%", minHeight: "240px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "30px 6%", textAlign: "center", background: tm.heroBg }}>
            <h1 style={{ color: "#fff", fontSize: "clamp(26px,4vw,44px)", fontWeight: 900, margin: 0 }}>{cfg.slogan || T.slogan}</h1>
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ marginTop: 20, background: "#fff", color: primario, padding: "12px 26px", borderRadius: "50px", fontWeight: 900, fontSize: "15px", textDecoration: "none" }}>📲 {whatsapp || T.contactanos}</a>
          </div>
        )}
      </section>

      {/* ══ BENEFICIOS ══ */}
      <style>{`
        .lc-benef { margin:0 4% 22px; padding:14px 18px; border:1px solid ${secundario}; border-radius:24px; background:${tm.sectionBg}; display:flex; flex-wrap:wrap; justify-content:space-around; gap:14px; }
        .lc-benef-item { display:flex; align-items:center; gap:12px; flex:1 1 200px; }
        .lc-benef-item .ic { color:${primario}; font-size:28px; }
        .lc-benef-item .tit { color:${primario}; font-size:14px; font-weight:800; }
        .lc-benef-item .sub { font-size:12px; color:#666; }
        /* Móvil: 3 columnas compactas con separadores, como la referencia */
        @media (max-width:640px){
          .lc-benef { margin:0 14px 18px; padding:12px 6px; gap:0; flex-wrap:nowrap; }
          .lc-benef-item { flex:1 1 0; min-width:0; flex-direction:column; align-items:center; text-align:center; gap:4px; padding:0 6px; }
          .lc-benef-item + .lc-benef-item { border-left:1px solid ${tm.benefSep}; }
          .lc-benef-item .ic { font-size:22px; }
          .lc-benef-item .tit { font-size:12px; line-height:1.15; }
          .lc-benef-item .sub { font-size:10px; line-height:1.2; }
        }
      `}</style>
      <section className="lc-benef">
        {beneficios.map((item, index) => (
          <div key={index} className="lc-benef-item">
            <span className="ic">{item[0]}</span>
            <div><strong className="tit">{item[1]}</strong>{item[2] && <div className="sub">{item[2]}</div>}</div>
          </div>
        ))}
      </section>

      {/* ══ DESTACADOS ══ (oculto en celular) */}
      {destacados.length > 0 && (
        <section className="lc-destacados" style={{ padding: "0 4% 30px" }}>
          <h2 style={{ color: primario, fontSize: "26px", margin: "0 0 18px", fontStyle: "italic" }}>{T.destacados}</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "15px", justifyContent: "center" }}>
            {destacados.map((p, i) => renderProducto(p, i))}
          </div>
        </section>
      )}

      {/* ══ TODOS LOS PRODUCTOS + FILTROS ══ */}
      <section style={{ padding: "0 4% 40px", background: tm.sectionBg }}>
        <h2 style={{ color: primario, fontSize: "26px", fontStyle: "italic" }}>{T.todos}</h2>

        {/* Chips de línea */}
        {hayCategorias && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "9px", marginBottom: "14px" }}>
            <span onClick={() => setLineaSel('todas')} style={{ ...boton, padding: "9px 25px", background: lineaSel === 'todas' ? primario : tm.softBg, color: lineaSel === 'todas' ? '#fff' : tm.softText }}>{T.todosChip}</span>
            {categoriasActivas.map((linea, index) => (
              <span key={linea.id || index} onClick={() => setLineaSel(linea.id)}
                style={{ background: String(lineaSel) === String(linea.id) ? primario : tm.softBg, color: String(lineaSel) === String(linea.id) ? '#fff' : tm.softText, padding: "9px 20px", borderRadius: "25px", fontSize: "13px", cursor: 'pointer' }}>
                {linea.icono ? linea.icono + ' ' : ''}{nombreLinea(linea)}
              </span>
            ))}
          </div>
        )}

        {/* TIPO y COLOR: chips en PC, combo (desplegable) en celular. Los demás filtros siempre chips. */}
        <style>{`
          .lc-fcombo { display:none; }
          @media (max-width:640px){
            .lc-fchips-tc { display:none !important; }
            .lc-fcombo { display:flex !important; align-items:center; gap:8px; }
            .lc-fcombo select { flex:1; padding:8px 10px; border-radius:10px; border:1px solid ${tm.cardBorder}; font-size:13px; font-weight:600; color:#333; background:#fff; }
          }
        `}</style>
        {/* Fila de FILTROS (género / talla / color) — solo los que existen */}
        <div style={{ background: "#fff", border: "1px solid " + tm.cardBorder, borderRadius: 16, padding: "12px 14px", marginBottom: 20, display: "flex", flexDirection: "column", gap: 10 }}>
          {opciones.generos.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.para}</span>
              {opciones.generos.map((g) => <span key={g} onClick={() => setFGenero(togSel(fGenero, g))} style={chipFiltro(fGenero.includes(g))}>{g}</span>)}
            </div>
          )}
          {opciones.tipos.length > 0 && (
            <>
              {/* PC: chips */}
              <div className="lc-fchips-tc" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.tipo}</span>
                {opciones.tipos.map((tp) => <span key={tp} onClick={() => setFTipo(togSel(fTipo, tp))} style={chipFiltro(fTipo.includes(tp))}>{tp}</span>)}
              </div>
              {/* Celular: combo */}
              <div className="lc-fcombo">
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 50 }}>{T.tipo}</span>
                <select value={fTipo[0] || ''} onChange={(e) => setFTipo(e.target.value ? [e.target.value] : [])}>
                  <option value="">{T.todosChip}</option>
                  {opciones.tipos.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
                </select>
              </div>
            </>
          )}
          {opciones.marcas.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.marca}</span>
              {opciones.marcas.map((m) => <span key={m} onClick={() => setFMarca(togSel(fMarca, m))} style={chipFiltro(fMarca.includes(m))}>{m}</span>)}
            </div>
          )}
          {opciones.tallas.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.talla}</span>
              {opciones.tallas.map((t) => <span key={t} onClick={() => setFTalla(togSel(fTalla, t))} style={chipFiltro(fTalla.includes(t))}>{t}</span>)}
            </div>
          )}
          {opciones.colores.length > 0 && (
            <>
              {/* PC: chips */}
              <div className="lc-fchips-tc" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.color}</span>
                {opciones.colores.map((c) => <span key={c} onClick={() => setFColor(togSel(fColor, c))} style={chipFiltro(fColor.includes(c))}>{c}</span>)}
              </div>
              {/* Celular: combo */}
              <div className="lc-fcombo">
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 50 }}>{T.color}</span>
                <select value={fColor[0] || ''} onChange={(e) => setFColor(e.target.value ? [e.target.value] : [])}>
                  <option value="">{T.todosChip}</option>
                  {opciones.colores.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </>
          )}
          {opciones.precios.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.precio}</span>
              {opciones.precios.map((pr) => <span key={pr} onClick={() => setFPrecio(togSel(fPrecio, pr))} style={chipFiltro(fPrecio.includes(pr))}>{formatPrecio(pr)}</span>)}
            </div>
          )}
          {hayFiltros && (
            <div><span onClick={limpiarFiltros} style={{ fontSize: 12, color: primario, cursor: "pointer", fontWeight: 700, textDecoration: "underline" }}>{T.limpiar}</span></div>
          )}
        </div>

        {conContador && <p style={{ fontSize: 13, color: "#999", margin: "0 0 14px" }}>{T.nResultados(filtrados.length)}</p>}

        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "15px" }}>
          {filtrados.map((p, i) => renderProducto(p, i))}
        </div>
        {filtrados.length === 0 && <p style={{ textAlign: "center", padding: "35px", color: "#888" }}>{T.sinResultados}</p>}
      </section>

      {/* ══ VISÍTANOS (mapa + horarios + contacto) ══ */}
      <section id="visitanos" style={{ padding: "40px 4%", background: "#fff" }}>
        <h2 style={{ textAlign: "center", color: primario, fontSize: "26px", margin: "0 0 24px", fontWeight: 900 }}>{T.visitanos}</h2>
        <div style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexWrap: "wrap", gap: 24, alignItems: "stretch" }}>
          <div style={{ flex: "1 1 320px", minHeight: 240 }}>
            {cfg.mapa_url
              ? <><img src={cfg.mapa_url} alt="Cómo llegar" onClick={() => setVerMapa(true)} style={{ width: "100%", borderRadius: 18, border: "1px solid " + tm.cardBorder, display: "block", cursor: "zoom-in" }} />{pistaZoom}{visorMapa}</>
              : <div style={{ height: "100%", minHeight: 240, borderRadius: 18, border: "2px dashed " + tm.mapaBorder, display: "flex", alignItems: "center", justifyContent: "center", color: "#bbb", fontSize: 14 }}>Mapa próximamente</div>}
          </div>
          <div style={{ flex: "1 1 280px", display: "flex", flexDirection: "column", gap: 16 }}>
            {(cfg.horarios || tm.horariosDef) && <div style={{ background: tm.softBg, borderRadius: 18, padding: "20px 22px", border: "1px solid " + tm.boxBorder }}>
              <p style={{ margin: "0 0 10px", fontWeight: 900, color: primario, fontSize: 18 }}>{T.horarios}</p>
              <p style={{ margin: 0, color: tm.boxText, fontSize: 15, lineHeight: 1.7, whiteSpace: "pre-line" }}>
                {cfg.horarios || tm.horariosDef}
              </p>
            </div>}
            <div style={{ background: tm.softBg, borderRadius: 18, padding: "20px 22px", border: "1px solid " + tm.boxBorder }}>
              <p style={{ margin: "0 0 10px", fontWeight: 900, color: primario, fontSize: 18 }}>{T.contacto}</p>
              {cfg.direccion && <p style={{ margin: "0 0 10px", color: tm.boxText, fontSize: 14 }}>📍 {cfg.direccion}</p>}
              {whatsapp && (
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer"
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#25D366", color: "#fff", padding: "11px 22px", borderRadius: 50, fontWeight: 800, textDecoration: "none", fontSize: 15 }}>
                  📲 {whatsapp}
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ══ FOOTER ══ */}
      <footer style={{ background: tm.footerBg, borderTop: `7px solid ${secundario}`, color: "#fff", padding: "25px 4%", display: "flex", alignItems: "center", justifyContent: "space-around", gap: "18px", flexWrap: "wrap" }}>
        <div style={{ fontWeight: 900, fontSize: "20px" }}>{(cfg.nombre_tienda || "LA CASITA DEL AHORRO").toUpperCase()}</div>
        <div style={{ fontStyle: "italic", fontSize: "17px" }}>{cfg.slogan || tm.footerSlogan}</div>
        {whatsapp && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" style={{ background: "#fff", color: cfg.plantilla === 'chic' ? '#0b0b0b' : primario, textDecoration: "none", padding: "12px 22px", borderRadius: "30px", fontSize: "20px", fontWeight: 900 }}>☎ WhatsApp {whatsapp}</a>}
        {(cfg.direccion || tm.direccionDef) && <div style={{ background: secundario, color: tm.onSec, padding: "10px 22px", borderRadius: "30px", fontWeight: 900 }}>📍 {cfg.direccion || tm.direccionDef}</div>}
      </footer>
      {onIntranet && <p onClick={onIntranet} style={{ textAlign: 'center', fontSize: 11, color: '#bbb', padding: '10px', cursor: 'pointer', background: '#fff' }}>· intranet ·</p>}

      {overlays}
    </div>
  );

  function pill() {
    return { background: tm.softBg, color: tm.pillText, padding: "6px 14px", borderRadius: 20, fontSize: 13, fontWeight: 700, border: "1px solid " + tm.boxBorder };
  }
}

// ─── Carrusel de banners (config.banners) ───────────────────────
// Muestra cada banner COMPLETO (sin recortar el texto), pasa solo cada 6 s,
// con flechas ‹ › y puntitos. Si hay un solo banner, no muestra controles.
function Carrusel({ banners, alt, fondo }) {
  const [i, setI] = useState(0);
  const n = banners.length;
  const ir = (k) => setI(((k % n) + n) % n);
  const toque = useRef(null); // deslizar con el dedo en celular
  useEffect(() => {
    if (n < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), 6000);
    return () => clearInterval(t);
  }, [n]);
  const flecha = (lado) => ({
    position: 'absolute', top: '50%', [lado]: 14, transform: 'translateY(-50%)', width: 40, height: 40,
    borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.92)', color: '#111', fontSize: 22,
    fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,.25)', display: 'flex',
    alignItems: 'center', justifyContent: 'center', lineHeight: 1, zIndex: 2,
  });
  return (
    <div style={{ position: 'relative', width: '100%', background: fondo, overflow: 'hidden' }}
      onTouchStart={(e) => { toque.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (toque.current == null || n < 2) return;
        const dx = e.changedTouches[0].clientX - toque.current; toque.current = null;
        if (Math.abs(dx) > 40) ir(dx < 0 ? i + 1 : i - 1);
      }}>
      <style>{`
        .lc-carr-img { display:block; width:100%; height:auto; max-height:460px; object-fit:contain; margin:0 auto; }
        @media (max-width:640px){ .lc-carr-flecha { display:none !important; } }
      `}</style>
      {banners.map((url, k) => (
        <img key={url + k} className="lc-carr-img" src={url} alt={alt} loading="eager"
          style={{ display: k === i ? 'block' : 'none' }} />
      ))}
      {n > 1 && (
        <>
          <button className="lc-carr-flecha" aria-label="Anterior" onClick={() => ir(i - 1)} style={flecha('left')}>‹</button>
          <button className="lc-carr-flecha" aria-label="Siguiente" onClick={() => ir(i + 1)} style={flecha('right')}>›</button>
          <div style={{ position: 'absolute', bottom: 10, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 8, zIndex: 2 }}>
            {banners.map((_, k) => (
              <span key={k} onClick={() => ir(k)} style={{ width: 10, height: 10, borderRadius: '50%', cursor: 'pointer',
                background: k === i ? '#D4A537' : 'rgba(255,255,255,.75)', boxShadow: '0 1px 3px rgba(0,0,0,.3)' }} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Íconos de línea (SVG) para la plantilla "chic" ─────────────
function Ic({ n, c = '#fff', s = 24 }) {
  const p = { fill: 'none', stroke: c, strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const f = { fill: c, stroke: 'none' };
  const d = {
    lupa: <><circle cx="11" cy="11" r="7" {...p} /><path d="M20 20l-4-4" {...p} /></>,
    usuario: <><circle cx="12" cy="8" r="4" {...p} /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" {...p} /></>,
    corazon: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" {...p} />,
    corazonLleno: <path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" {...f} />,
    carrito: <><path d="M3 4h2l2.4 11h10.2l2-8H6.2" {...p} /><circle cx="9.5" cy="19" r="1.5" {...p} /><circle cx="16.5" cy="19" r="1.5" {...p} /></>,
    abajo: <path d="M6 9l6 6 6-6" {...p} />,
    gancho: <><path d="M12 7a2 2 0 1 1 2-2c0 1.2-2 1.6-2 3v1" {...p} /><path d="M12 9l-9 7.5h18z" {...p} /></>,
    tienda: <><path d="M3 9l1.5-5h15L21 9" {...p} /><path d="M3 9a3 3 0 0 0 6 0a3 3 0 0 0 6 0a3 3 0 0 0 6 0" {...p} /><path d="M4.5 11v9h15v-9" {...p} /><path d="M9.5 20v-5h5v5" {...p} /></>,
    camion: <><path d="M2 6h11v10H2z" {...p} /><path d="M13 9h4.5l3.5 3.5V16h-8" {...p} /><circle cx="6" cy="17.5" r="1.8" {...p} /><circle cx="17" cy="17.5" r="1.8" {...p} /></>,
    escudo: <><path d="M12 3l7 3v5c0 5-3.2 8.3-7 10-3.8-1.7-7-5-7-10V6z" {...p} /><path d="M8.5 12l2.5 2.5 4.5-5" {...p} /></>,
    pin: <><path d="M12 21s-6.5-6.2-6.5-11.5a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z" {...p} /><circle cx="12" cy="9.5" r="2.3" {...p} /></>,
    whatsapp: <><path d="M4 20l1.3-4A8 8 0 1 1 8.5 19z" {...p} /><path d="M9 9.5c.4 2 2.2 4 4.5 4.8l1.3-1.2 1.8.9c-.2 1-1 1.8-2 1.8-3.4 0-6.6-3.2-6.6-6.6 0-1 .8-1.8 1.8-2l.9 1.8z" {...p} /></>,
    facebook: <path d="M14 8h2.5V4.5H14c-2.2 0-3.5 1.5-3.5 3.7V10H8v3.5h2.5V21H14v-7.5h2.5L17 10h-3V8.6c0-.4.3-.6.7-.6z" {...f} />,
    instagram: <><rect x="4" y="4" width="16" height="16" rx="4.5" {...p} strokeWidth="2" /><circle cx="12" cy="12" r="3.6" {...p} strokeWidth="2" /><circle cx="17" cy="7" r="1.1" {...f} /></>,
    tiktok: <path d="M14 3h3c.3 2 1.6 3.4 3.5 3.6v3c-1.3 0-2.5-.4-3.5-1v6.4A5.5 5.5 0 1 1 11.5 9.5v3.1a2.5 2.5 0 1 0 2.5 2.4z" {...f} />,
  }[n];
  if (!d) return <span style={{ fontSize: s * 0.8, lineHeight: 1 }}>{n}</span>; // si no es un ícono conocido, se muestra tal cual (emoji)
  return <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true" style={{ flex: '0 0 auto', display: 'block' }}>{d}</svg>;
}
