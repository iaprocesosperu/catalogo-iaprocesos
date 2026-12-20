import { useState, useMemo, useRef, useEffect } from 'react'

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
      todosChip: 'Todos', agregar: '🛒 Agregar', consultar: '📲 Consultar', para: 'PARA', tipo: 'TIPO', talla: 'TALLA',
      color: 'COLOR', precio: 'PRECIO', limpiar: '✕ Limpiar filtros', nResultados: (n) => `${n} producto${n !== 1 ? 's' : ''}`,
      sinResultados: 'No hay productos con ese filtro.', navegar: (i, t) => `${i} de ${t} · usa ‹ › para navegar`,
      horarios: '🕒 Horarios de atención', contacto: '📞 Contáctanos',
      benef: [['🚚', 'Tienda física en Caraz', 'Visítanos y encuentra más variedad'], ['🏷️', 'Precios accesibles', 'Para tu hogar y tu familia'], ['📦', 'Hacemos envíos a todo el Perú', '']],
      slogan: 'Variedad, calidad y buenos precios', contactanos: 'Contáctanos', masDe: (v) => `Más de S/${v}`,
    },
    en: {
      buscar: '⌕  Search products...', carrito: 'Cart', inicio: 'Home', visitanos: '📍 Visit us',
      comprarCat: 'Shop by category', destacados: '✦ Featured products', todos: '✦ All our products',
      todosChip: 'All', agregar: '🛒 Add', consultar: '📲 Ask', para: 'FOR', tipo: 'TYPE', talla: 'SIZE',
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
  const [fGenero, setFGenero] = useState('');
  const [fTipo, setFTipo] = useState('');
  const [fTalla, setFTalla] = useState('');
  const [fColor, setFColor] = useState('');
  const [fPrecio, setFPrecio] = useState(''); // clave del rango activo
  const [prodModal, setProdModal] = useState(null);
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
  // Beneficios (franja bajo el banner): de la config de la tienda; si no hay, los del idioma.
  const beneficios = Array.isArray(extra.beneficios) && extra.beneficios.length ? extra.beneficios : T.benef;
  // Carrusel de banners: config.banners = [url, url, ...]; si no hay, el hero_url de siempre.
  const banners = Array.isArray(extra.banners) ? extra.banners.filter(Boolean) : [];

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

  // ─── Valores disponibles para los FILTROS (solo lo que existe en la LÍNEA seleccionada) ───
  const opciones = useMemo(() => {
    // Solo los productos de la línea activa (si no es "todas")
    const base = lineaSel === 'todas' ? articulos : articulos.filter((p) => String(p.linea_id) === String(lineaSel));
    const g = new Map(), tp = new Map(), t = new Map(), c = new Map();
    const add = (map, v) => { if (v) map.set(v, (map.get(v) || 0) + 1); };
    base.forEach((p) => { add(g, generoDe(p)); add(tp, tipoDe(p)); add(t, tallaDe(p)); add(c, p.color); });
    const arr = (m, max) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map((e) => e[0]);
    // Precios ÚNICOS (group by): cada precio distinto que exista, ordenado de menor a mayor
    const preciosSet = new Set();
    // El precio del catálogo NO entra en los filtros de precio (es ficticio)
    base.forEach((p) => { if (p.es_catalogo) return; const pr = precioProducto(p); if (pr != null && pr !== '') preciosSet.add(Number(pr)); });
    const precios = [...preciosSet].filter((n) => !isNaN(n)).sort((a, b) => a - b);
    // En "Belleza y Cuidado Personal" NO se muestra el filtro COLOR (los "colores" ahí son
    // variantes/aromas, no colores de ropa). Se detecta por el nombre de la línea seleccionada.
    const linObj = categorias.find((l) => String(l.id) === String(lineaSel));
    const esBelleza = /belleza|cuidado personal/i.test(linObj?.nombre || '');
    return {
      generos: arr(g, 6).filter((x) => x.toLowerCase() !== 'sin género'),
      tipos: arr(tp, 12),
      tallas: arr(t, 12),
      colores: esBelleza ? [] : arr(c, 12).filter((x) => x.toLowerCase() !== 'estándar'),
      precios,
    };
  }, [articulos, lineaSel, categorias]);

  // ─── Filtro final ───
  const filtrados = useMemo(() => {
    const res = articulos.filter((p) => {
      if (lineaSel !== 'todas' && String(p.linea_id) !== String(lineaSel)) return false;
      if (fGenero && generoDe(p) !== fGenero) return false;
      if (fTipo && tipoDe(p) !== fTipo) return false;
      if (fTalla && tallaDe(p) !== fTalla) return false;
      if (fColor && p.color !== fColor) return false;
      // El PRECIO del catálogo no se considera (su precio es ficticio)
      if (fPrecio !== '' && fPrecio != null && !p.es_catalogo && Number(precioProducto(p)) !== Number(fPrecio)) return false;
      if (busqueda) {
        const t = busqueda.toLowerCase();
        if (!nombreProducto(p).toLowerCase().includes(t) && !(p.codigo || '').toLowerCase().includes(t)) return false;
      }
      return true;
    });
    // Los CATÁLOGOS salen primero
    return res.sort((a, b) => (b.es_catalogo ? 1 : 0) - (a.es_catalogo ? 1 : 0));
  }, [articulos, lineaSel, fGenero, fTipo, fTalla, fColor, fPrecio, busqueda]);

  // Destacados: los marcados de la LÍNEA activa; si no hay ninguno, los primeros 4 con foto
  const destacados = useMemo(() => {
    const base = lineaSel === 'todas' ? articulos : articulos.filter((p) => String(p.linea_id) === String(lineaSel));
    const marc = base.filter((p) => p.destacado);
    if (marc.length) return marc.slice(0, 8);
    return base.filter((p) => imagenProducto(p)).slice(0, 4);
  }, [articulos, lineaSel]);

  const enCarrito = (p) => carrito.find((i) => i.id === p.id);
  const hayFiltros = fGenero || fTipo || fTalla || fColor || fPrecio;
  const limpiarFiltros = () => { setFGenero(''); setFTipo(''); setFTalla(''); setFColor(''); setFPrecio(''); };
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
              {opciones.generos.map((g) => <span key={g} onClick={() => setFGenero(fGenero === g ? '' : g)} style={chipFiltro(fGenero === g)}>{g}</span>)}
            </div>
          )}
          {opciones.tipos.length > 0 && (
            <>
              {/* PC: chips */}
              <div className="lc-fchips-tc" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.tipo}</span>
                {opciones.tipos.map((tp) => <span key={tp} onClick={() => setFTipo(fTipo === tp ? '' : tp)} style={chipFiltro(fTipo === tp)}>{tp}</span>)}
              </div>
              {/* Celular: combo */}
              <div className="lc-fcombo">
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 50 }}>{T.tipo}</span>
                <select value={fTipo} onChange={(e) => setFTipo(e.target.value)}>
                  <option value="">{T.todosChip}</option>
                  {opciones.tipos.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
                </select>
              </div>
            </>
          )}
          {opciones.tallas.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.talla}</span>
              {opciones.tallas.map((t) => <span key={t} onClick={() => setFTalla(fTalla === t ? '' : t)} style={chipFiltro(fTalla === t)}>{t}</span>)}
            </div>
          )}
          {opciones.colores.length > 0 && (
            <>
              {/* PC: chips */}
              <div className="lc-fchips-tc" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.color}</span>
                {opciones.colores.map((c) => <span key={c} onClick={() => setFColor(fColor === c ? '' : c)} style={chipFiltro(fColor === c)}>{c}</span>)}
              </div>
              {/* Celular: combo */}
              <div className="lc-fcombo">
                <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 50 }}>{T.color}</span>
                <select value={fColor} onChange={(e) => setFColor(e.target.value)}>
                  <option value="">{T.todosChip}</option>
                  {opciones.colores.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </>
          )}
          {opciones.precios.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: tm.filtroLabel, minWidth: 70 }}>{T.precio}</span>
              {opciones.precios.map((pr) => <span key={pr} onClick={() => setFPrecio(fPrecio === pr ? '' : pr)} style={chipFiltro(fPrecio === pr)}>{formatPrecio(pr)}</span>)}
            </div>
          )}
          {hayFiltros && (
            <div><span onClick={limpiarFiltros} style={{ fontSize: 12, color: primario, cursor: "pointer", fontWeight: 700, textDecoration: "underline" }}>{T.limpiar}</span></div>
          )}
        </div>

        <p style={{ fontSize: 13, color: "#999", margin: "0 0 14px" }}>{T.nResultados(filtrados.length)}</p>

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
              ? <img src={cfg.mapa_url} alt="Cómo llegar" style={{ width: "100%", borderRadius: 18, border: "1px solid " + tm.cardBorder, display: "block" }} />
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

      {/* ══ POPUP DE PRODUCTO (con flechas ‹ › y responsive) ══ */}
      {prodModal && (() => {
        const idx = filtrados.findIndex((p) => p.id === prodModal.id);
        const total = filtrados.length;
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
                        <img src={imagenProducto(prodModal)} alt={nombreProducto(prodModal)} draggable={false}
                          onClick={() => { setZoom({ s: 1, x: 0, y: 0, moving: false }); setFotoFull(imagenProducto(prodModal)); }}
                          style={{ cursor: 'zoom-in' }} />
                        <span style={{ position: 'absolute', bottom: 10, right: 10, background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 14, pointerEvents: 'none' }}>🔍 Toca para ampliar</span>
                      </>
                    : <span style={{ fontSize: 70, opacity: .3 }}>📦</span>}
                </div>
                {prodModal.codigo && <span style={{ position: "absolute", top: 12, left: 12, background: "#fff", color: "#999", fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 14, zIndex: 6 }}>#{prodModal.codigo}</span>}
              </div>
              <div className="lc-modal-info">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 20, fontWeight: 900, color: tm.text, lineHeight: 1.2 }}>{nombreProducto(prodModal)}</h3>
                </div>
                <p style={{ margin: 0, fontSize: 28, fontWeight: 900, color: primario }}>{formatPrecio(precioProducto(prodModal))}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {generoDe(prodModal) && <span style={pill()}>👤 {generoDe(prodModal)}</span>}
                  {tallaDe(prodModal) && <span style={pill()}>📏 Talla {tallaDe(prodModal)}</span>}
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
    <div style={{ position: 'relative', width: '100%', background: fondo, overflow: 'hidden' }}>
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
