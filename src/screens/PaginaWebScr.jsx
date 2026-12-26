import { useState, useEffect } from 'react'
import { supabase, comprimirImagen, subirFoto } from '../supabase'
import { G } from '../constants'
import EstadisticasWeb from './EstadisticasWeb'

export default function PaginaWebScr({ emp, notify }) {
  const [tab, setTab] = useState('config')  // 'config' | 'stats'
  const [config, setConfig] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // Filtros que muestra la web (subdominios.config.filtros)
  const FILTROS_WEB = [['genero', 'Para (género)'], ['categoria', 'Categoría'], ['marca', 'Marca'], ['talla', 'Talla'], ['color', 'Color'], ['precio', 'Precio']]
  const filtrosPorDefecto = (sub) => sub?.plantilla === 'chic' ? ['talla', 'color', 'precio'] : ['genero', 'categoria', 'talla', 'color', 'precio']
  const [filtrosWeb, setFiltrosWeb] = useState([])
  // Número para pagar por Yape / Plin (subdominios.config.numero_pago); si está vacío se usa el WhatsApp
  const [numeroPago, setNumeroPago] = useState('')
  // Banners del carrusel (subdominios.config.banners_admin = [{id,url,url_movil,activo}] en orden).
  // Al guardar se generan config.banners / config.banners_movil (solo los activos, en ese orden),
  // que es lo que lee la página pública.
  const [bannersLista, setBannersLista] = useState([])
  const [bannersCambio, setBannersCambio] = useState(false)
  const [f, setF] = useState({
    nombre_tienda: '', slogan: '', whatsapp: '', whatsapp_link: '',
    email: '', direccion: '', facebook_url: '', horarios: '', color_primario: '#C5A55A', color_secundario: '#2D7D7D'
  })
  const [bannerFile, setBannerFile] = useState(null)
  const [bannerPrev, setBannerPrev] = useState(null)
  const [heroFile, setHeroFile] = useState(null)
  const [heroPrev, setHeroPrev] = useState(null)
  const [logoFile, setLogoFile] = useState(null)
  const [logoPrev, setLogoPrev] = useState(null)
  const [mapaFile, setMapaFile] = useState(null)
  const [mapaPrev, setMapaPrev] = useState(null)
  const [vendeFile, setVendeFile] = useState(null)
  const [vendePrev, setVendePrev] = useState(null)
  const [subdominios, setSubdominios] = useState([])
  const [subSel, setSubSel] = useState(null)
  const s = (k, v) => setF(p => ({ ...p, [k]: v }))

  // URL pública inteligente:
  //  1) dominio propio (lacasitadelahorro.com) si está configurado
  //  2) subdominio de iaprocesos.com.pe
  //  SIEMPRE con ?tienda= para poder probar en vercel.app aunque el DNS no haya propagado
  const urlPublica = (sub) => {
    if (!sub) return '#'
    if (sub.dominio_propio) return `https://${sub.dominio_propio}`
    return `https://${sub.subdominio}.iaprocesos.com.pe`
  }
  // URL de PRUEBA directa en Vercel (funciona ya, sin esperar DNS)
  const urlPrueba = (sub) => sub ? `https://catalogo-iaprocesos.vercel.app/?tienda=${sub.subdominio}` : '#'

  useEffect(() => { cargar() }, [emp])

  const cargar = async () => {
    if (!emp?.id) return
    setLoading(true)
    const { data } = await supabase
      .from('subdominios')
      .select('*,lineas(nombre)')
      .eq('empresa_id', emp.id)
      .eq('activo', true)
    if (data?.length) {
      setSubdominios(data)
      seleccionar(data[0])
    }
    setLoading(false)
  }

  const seleccionar = (sub) => {
    setSubSel(sub)
    setFiltrosWeb(Array.isArray(sub.config?.filtros) ? sub.config.filtros : filtrosPorDefecto(sub))
    setNumeroPago(sub.config?.numero_pago || '')
    setBannersLista(bannersIniciales(sub.config))
    setBannersCambio(false)
    setF({
      nombre_tienda:    sub.nombre_tienda    || '',
      slogan:           sub.slogan           || '',
      whatsapp:         sub.whatsapp         || '',
      whatsapp_link:    sub.whatsapp_link    || '',
      email:            sub.email            || '',
      direccion:        sub.direccion        || '',
      facebook_url:     sub.facebook_url     || '',
      horarios:         sub.horarios         || '',
      color_primario:   sub.color_primario   || '#C5A55A',
      color_secundario: sub.color_secundario || '#2D7D7D'
    })
    setBannerPrev(sub.banner_url || null)
    setHeroPrev(sub.hero_url || null)
    setLogoPrev(sub.logo_url || null)
    setMapaPrev(sub.mapa_url || null)
    setVendePrev(sub.banner_vende_url || null)
    setBannerFile(null)
    setHeroFile(null)
    setLogoFile(null)
    setMapaFile(null)
    setVendeFile(null)
  }

  const onMapa = e => {
    const file = e.target.files?.[0]; if (!file) return
    setMapaFile(file)
    const r = new FileReader(); r.onload = ev => setMapaPrev(ev.target.result); r.readAsDataURL(file)
  }
  const onVende = e => {
    const file = e.target.files?.[0]; if (!file) return
    setVendeFile(file)
    const r = new FileReader(); r.onload = ev => setVendePrev(ev.target.result); r.readAsDataURL(file)
  }

  const onBanner = e => {
    const file = e.target.files?.[0]; if (!file) return
    setBannerFile(file)
    const r = new FileReader(); r.onload = ev => setBannerPrev(ev.target.result); r.readAsDataURL(file)
  }

  const onHero = e => {
    const file = e.target.files?.[0]; if (!file) return
    setHeroFile(file)
    const r = new FileReader(); r.onload = ev => setHeroPrev(ev.target.result); r.readAsDataURL(file)
  }

  const onLogo = e => {
    const file = e.target.files?.[0]; if (!file) return
    setLogoFile(file)
    const r = new FileReader(); r.onload = ev => setLogoPrev(ev.target.result); r.readAsDataURL(file)
  }

  // Lista de banners: la guardada, o (si nunca se usó) la que ya tiene la web hoy
  const bannersIniciales = (cfg) => {
    if (Array.isArray(cfg?.banners_admin)) return cfg.banners_admin.map(b => ({ ...b }))
    const d = Array.isArray(cfg?.banners) ? cfg.banners.filter(Boolean) : []
    const m = Array.isArray(cfg?.banners_movil) ? cfg.banners_movil : []
    return d.map((url, k) => ({ id: 'b' + k + '_' + Date.now(), url, url_movil: m[k] || '', activo: true }))
  }
  const leerPrev = (file) => new Promise(res => { const r = new FileReader(); r.onload = ev => res(ev.target.result); r.readAsDataURL(file) })
  const cambiarBanners = (fn) => { setBannersLista(fn); setBannersCambio(true) }
  const agregarBanner = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
    const prev = await leerPrev(file)
    cambiarBanners(l => [...l, { id: 'n' + Date.now(), url: '', url_movil: '', activo: true, file, prev }])
  }
  const bannerMovil = async (id, e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
    const prevMovil = await leerPrev(file)
    cambiarBanners(l => l.map(b => b.id === id ? { ...b, fileMovil: file, prevMovil } : b))
  }
  const moverBanner = (k, d) => cambiarBanners(l => {
    const j = k + d; if (j < 0 || j >= l.length) return l
    const n = [...l]; [n[k], n[j]] = [n[j], n[k]]; return n
  })
  const quitarBanner = (id) => {
    if (!window.confirm('¿Quitar este banner de la lista?')) return
    cambiarBanners(l => l.filter(b => b.id !== id))
  }

  const guardar = async () => {
    if (!subSel) return
    setSaving(true)
    try {
      let updates = { ...f, config: { ...(subSel.config || {}), filtros: FILTROS_WEB.map(x => x[0]).filter(k => filtrosWeb.includes(k)), numero_pago: numeroPago.replace(/\s/g, '') } }
      if (bannersCambio) {
        const lista = []
        for (const [k, b] of bannersLista.entries()) {
          let url = b.url, url_movil = b.url_movil || ''
          if (b.file) url = await subirFoto(await comprimirImagen(b.file, 1600), `carrusel_${subSel.subdominio}_${k + 1}`)
          if (b.fileMovil) url_movil = await subirFoto(await comprimirImagen(b.fileMovil, 1080), `carrusel_movil_${subSel.subdominio}_${k + 1}`)
          if (url) lista.push({ id: b.id, url, url_movil, activo: !!b.activo })
        }
        const act = lista.filter(b => b.activo)
        updates.config = { ...updates.config, banners_admin: lista, banners: act.map(b => b.url), banners_movil: act.map(b => b.url_movil || b.url) }
      }
      if (bannerFile) {
        const blob = await comprimirImagen(bannerFile, 1200)
        updates.banner_url = await subirFoto(blob, `banner_${subSel.subdominio}`)
      }
      if (heroFile) {
        const blob = await comprimirImagen(heroFile, 1200)
        updates.hero_url = await subirFoto(blob, `hero_${subSel.subdominio}`)
      }
      if (logoFile) {
        const blob = await comprimirImagen(logoFile, 400)
        updates.logo_url = await subirFoto(blob, `logo_${subSel.subdominio}`)
      } else if (!logoPrev) {
        updates.logo_url = null
      }
      if (mapaFile) {
        const blob = await comprimirImagen(mapaFile, 1200)
        updates.mapa_url = await subirFoto(blob, `mapa_${subSel.subdominio}`)
      } else if (!mapaPrev) {
        updates.mapa_url = null
      }
      if (vendeFile) {
        // GIF animado: subir SIN comprimir para no perder la animación
        updates.banner_vende_url = await subirFoto(vendeFile, `vende_${subSel.subdominio}`)
      } else if (!vendePrev) {
        updates.banner_vende_url = null
      }
      if (!bannerPrev && !bannerFile) updates.banner_url = null
      if (!heroPrev && !heroFile) updates.hero_url = null
      await supabase.from('subdominios').update(updates).eq('id', subSel.id)
      notify('Página web actualizada ✓')
      await cargar()
    } catch(e) { notify('Error: ' + e.message, 'error') }
    setSaving(false)
  }

  const iS = { width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 4, background: '#fff' }
  const lS = { fontSize: 11, fontWeight: 700, color: G.muted, marginBottom: 4, display: 'block', letterSpacing: 0.5 }

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Cargando...</div>

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', padding: '0 0 40px' }}>
      {/* Header */}
      <div style={{ background: G.gold, padding: '16px 20px' }}>
        <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 11, margin: 0 }}>{emp?.nombre}</p>
        <h2 style={{ color: '#fff', fontSize: 18, fontWeight: 800, margin: 0 }}>🌐 Administrar Página Web</h2>
      </div>

      {/* Pestañas: Configuración / Estadísticas */}
      <div style={{ display: 'flex', gap: 8, padding: '12px 16px 0' }}>
        <button onClick={() => setTab('config')} style={{ flex: 1, padding: 10, borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700, background: tab === 'config' ? G.gold : '#F0F0F0', color: tab === 'config' ? '#fff' : G.text }}>⚙️ Configuración</button>
        <button onClick={() => setTab('stats')} style={{ flex: 1, padding: 10, borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700, background: tab === 'stats' ? G.gold : '#F0F0F0', color: tab === 'stats' ? '#fff' : G.text }}>📊 Estadísticas</button>
      </div>

      {tab === 'stats' && (
        <div style={{ padding: 16 }}>
          <EstadisticasWeb emp={emp} notify={notify} />
        </div>
      )}

      <div style={{ padding: '16px 16px 0', display: tab === 'config' ? 'block' : 'none' }}>
        {/* Selector de subdominio si tiene más de uno */}
        {subdominios.length > 1 && (
          <div style={{ marginBottom: 16 }}>
            <span style={lS}>PÁGINA A EDITAR</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {subdominios.map(sub => (
                <button key={sub.id} onClick={() => seleccionar(sub)}
                  style={{ padding: '8px 16px', borderRadius: 20, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13,
                    background: subSel?.id === sub.id ? G.gold : '#F0F0F0',
                    color: subSel?.id === sub.id ? '#fff' : G.text }}>
                  {sub.nombre_tienda || sub.subdominio}
                </button>
              ))}
            </div>
          </div>
        )}

        {subSel && (
          <>
            {/* URL activa */}
            <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 10, padding: '10px 14px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 16 }}>🌐</span>
              <div>
                <p style={{ fontSize: 11, color: '#166534', margin: 0 }}>URL pública oficial</p>
                <a href={urlPublica(subSel)} target="_blank" rel="noreferrer"
                  style={{ fontSize: 14, fontWeight: 700, color: '#15803D', textDecoration: 'none' }}>
                  {subSel.dominio_propio || `${subSel.subdominio}.iaprocesos.com.pe`} ↗
                </a>
              </div>
            </div>
            {/* URL de prueba (mientras propaga el DNS) */}
            <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 10, padding: '10px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 16 }}>🧪</span>
              <div>
                <p style={{ fontSize: 11, color: '#1E40AF', margin: 0 }}>Probar ahora (sin esperar el dominio)</p>
                <a href={urlPrueba(subSel)} target="_blank" rel="noreferrer"
                  style={{ fontSize: 13, fontWeight: 700, color: '#1D4ED8', textDecoration: 'none', wordBreak: 'break-all' }}>
                  catalogo-iaprocesos.vercel.app/?tienda={subSel.subdominio} ↗
                </a>
              </div>
            </div>

            {/* BANNERS DEL CARRUSEL */}
            {subSel.plantilla !== 'basico' && (
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>🖼️ Banners del carrusel</p>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 12px' }}>Salen arriba en la página, en este orden. Solo se muestran los activos. Tamaño ideal: computadora 1536 × 312 px; celular 1080 × 522 px (si no subes versión celular, se usa la de computadora).</p>
              {bannersLista.length === 0 && <p style={{ fontSize: 13, color: G.muted, textAlign: 'center', margin: '0 0 10px' }}>Aún no hay banners.</p>}
              {bannersLista.map((b, k) => {
                const btn = { padding: '5px 9px', borderRadius: 6, border: '1px solid ' + G.border, background: '#fff', fontSize: 12, cursor: 'pointer' }
                return (
                  <div key={b.id} style={{ border: '1px solid ' + G.border, borderRadius: 10, padding: 10, marginBottom: 10, background: b.activo ? '#fff' : '#F5F5F5', opacity: b.activo ? 1 : 0.65 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <span style={{ fontWeight: 800, fontSize: 15, minWidth: 22 }}>{k + 1}º</span>
                      <img src={b.prev || b.url} alt="" style={{ flex: 1, minWidth: 0, height: 48, objectFit: 'cover', borderRadius: 6 }} />
                      {(b.prevMovil || b.url_movil) && <img src={b.prevMovil || b.url_movil} alt="" title="Versión celular" style={{ width: 46, height: 48, objectFit: 'cover', borderRadius: 6 }} />}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button type="button" onClick={() => cambiarBanners(l => l.map(x => x.id === b.id ? { ...x, activo: !x.activo } : x))}
                        style={{ ...btn, border: 'none', fontWeight: 700, background: b.activo ? '#16A34A' : '#9CA3AF', color: '#fff' }}>{b.activo ? '✓ Activo' : '✕ Inactivo'}</button>
                      <button type="button" onClick={() => moverBanner(k, -1)} disabled={k === 0} style={{ ...btn, opacity: k === 0 ? 0.4 : 1 }}>▲ Subir</button>
                      <button type="button" onClick={() => moverBanner(k, 1)} disabled={k === bannersLista.length - 1} style={{ ...btn, opacity: k === bannersLista.length - 1 ? 0.4 : 1 }}>▼ Bajar</button>
                      <label style={{ ...btn, display: 'inline-block' }}>📱 {(b.prevMovil || b.url_movil) ? 'Cambiar celular' : 'Versión celular'}
                        <input type="file" accept="image/*" onChange={e => bannerMovil(b.id, e)} style={{ display: 'none' }} />
                      </label>
                      <button type="button" onClick={() => quitarBanner(b.id)} style={{ ...btn, color: '#DC2626', marginLeft: 'auto' }}>🗑 Quitar</button>
                    </div>
                  </div>
                )
              })}
              <label style={{ display: 'block', padding: 14, borderRadius: 10, border: '2px dashed ' + G.gold, background: G.goldLt, textAlign: 'center', cursor: 'pointer' }}>
                <span style={{ fontSize: 13, color: G.gold, fontWeight: 700 }}>➕ Subir banner nuevo</span>
                <input type="file" accept="image/*" onChange={agregarBanner} style={{ display: 'none' }} />
              </label>
              {bannersCambio && <p style={{ fontSize: 11, color: '#B45309', margin: '8px 0 0', fontWeight: 600 }}>Cambios sin guardar — dale "Guardar cambios" abajo.</p>}
            </div>
            )}

            {/* BANNER NAV */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>🎨 Imagen de fondo del menú superior</p>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 12px' }}>Imagen decorativa que aparece de fondo en la barra de navegación (ancha, ej: huellas de gato)</p>
              {bannerPrev ? (
                <div style={{ position: 'relative', marginBottom: 10 }}>
                  <img src={bannerPrev} alt="" style={{ width: '100%', height: 80, objectFit: 'cover', borderRadius: 10 }} />
                  <button onClick={() => { setBannerFile(null); setBannerPrev(null) }}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.5)', border: 'none', color: '#fff', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontSize: 12 }}>
                    Quitar
                  </button>
                </div>
              ) : (
                <label style={{ display: 'block', padding: 16, borderRadius: 10, border: '2px dashed ' + G.gold, background: G.goldLt, textAlign: 'center', cursor: 'pointer', marginBottom: 10 }}>
                  <span style={{ fontSize: 24, display: 'block', marginBottom: 4 }}>🐾</span>
                  <span style={{ fontSize: 13, color: G.gold, fontWeight: 600 }}>Subir imagen de fondo del menú</span>
                  <input type="file" accept="image/*" onChange={onBanner} style={{ display: 'none' }} />
                </label>
              )}
            </div>

            {/* FOTO HERO */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>🐱 Foto principal (hero)</p>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 12px' }}>Foto grande que aparece al lado del título en la página de inicio (ej: foto de tus gatos)</p>
              {heroPrev ? (
                <div style={{ position: 'relative', marginBottom: 10 }}>
                  <img src={heroPrev} alt="" style={{ width: '100%', height: 160, objectFit: 'cover', borderRadius: 10 }} />
                  <button onClick={() => { setHeroFile(null); setHeroPrev(null) }}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.5)', border: 'none', color: '#fff', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontSize: 12 }}>
                    Quitar
                  </button>
                </div>
              ) : (
                <label style={{ display: 'block', padding: 20, borderRadius: 10, border: '2px dashed ' + G.gold, background: G.goldLt, textAlign: 'center', cursor: 'pointer', marginBottom: 10 }}>
                  <span style={{ fontSize: 28, display: 'block', marginBottom: 4 }}>📷</span>
                  <span style={{ fontSize: 13, color: G.gold, fontWeight: 600 }}>Subir foto principal</span>
                  <input type="file" accept="image/*" onChange={onHero} style={{ display: 'none' }} />
                </label>
              )}
            </div>

            {/* LOGO */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 12px' }}>🏷️ Logo (opcional)</p>
              {logoPrev ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                  <img src={logoPrev} alt="" style={{ height: 60, objectFit: 'contain', borderRadius: 8, border: '1px solid #eee' }} />
                  <button onClick={() => { setLogoFile(null); setLogoPrev(null) }}
                    style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>
                    Quitar
                  </button>
                </div>
              ) : (
                <label style={{ display: 'block', padding: 14, borderRadius: 10, border: '2px dashed ' + G.border, background: '#FAFAFA', textAlign: 'center', cursor: 'pointer', marginBottom: 10 }}>
                  <span style={{ fontSize: 13, color: G.muted }}>📁 Subir logo</span>
                  <input type="file" accept="image/*" onChange={onLogo} style={{ display: 'none' }} />
                </label>
              )}
            </div>

            {/* TEXTOS */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 12px' }}>✏️ Textos</p>
              <label style={lS}>NOMBRE DE LA TIENDA</label>
              <input value={f.nombre_tienda} onChange={e => s('nombre_tienda', e.target.value)} placeholder="Ej: El Miau" style={iS} />
              <label style={lS}>SLOGAN</label>
              <input value={f.slogan} onChange={e => s('slogan', e.target.value)} placeholder="Ej: Delivery gratis a Marcona" style={iS} />
            </div>

            {/* CONTACTO */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 12px' }}>📞 Contacto</p>
              <label style={lS}>WHATSAPP DE CONSULTAS (solo números)</label>
              <input value={f.whatsapp} onChange={e => s('whatsapp', e.target.value)} placeholder="967539739" style={iS} type="tel" />
              <label style={lS}>NÚMERO DE PAGO YAPE / PLIN (sale en el carrito; vacío = el de WhatsApp)</label>
              <input value={numeroPago} onChange={e => setNumeroPago(e.target.value)} placeholder="957231631" style={iS} type="tel" />
              <label style={lS}>LINK WHATSAPP (wa.link/...)</label>
              <input value={f.whatsapp_link} onChange={e => s('whatsapp_link', e.target.value)} placeholder="wa.link/p8pspb" style={iS} />
              <label style={lS}>EMAIL</label>
              <input value={f.email} onChange={e => s('email', e.target.value)} placeholder="elmiau@gmail.com" style={iS} type="email" />
              <label style={lS}>DIRECCIÓN</label>
              <input value={f.direccion} onChange={e => s('direccion', e.target.value)} placeholder="Marcona, 11420, Peru" style={iS} />
              <label style={lS}>HORARIOS DE ATENCIÓN</label>
              <textarea value={f.horarios} onChange={e => s('horarios', e.target.value)} rows={2}
                placeholder="Ej: Miércoles, Sábados, Domingos y Feriados&#10;12:00 pm a 8:00 pm"
                style={{ ...iS, resize: 'vertical', fontFamily: 'inherit' }} />
              <label style={lS}>FACEBOOK (URL completa)</label>
              <input value={f.facebook_url} onChange={e => s('facebook_url', e.target.value)} placeholder="https://facebook.com/..." style={iS} />
            </div>

            {/* MAPA */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>🗺️ Mapa "Cómo llegar"</p>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 12px' }}>Imagen del mapa que aparece en la sección "Visítanos"</p>
              {mapaPrev ? (
                <div style={{ position: 'relative' }}>
                  <img src={mapaPrev} alt="mapa" style={{ width: '100%', borderRadius: 10, border: '1px solid ' + G.border }} />
                  <button onClick={() => { setMapaPrev(null); setMapaFile(null) }}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.65)', color: '#fff', border: 'none', borderRadius: 8, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}>Quitar</button>
                </div>
              ) : (
                <label style={{ display: 'block', border: '2px dashed ' + G.border, borderRadius: 10, padding: 24, textAlign: 'center', cursor: 'pointer', color: G.muted, fontSize: 13 }}>
                  📷 Subir imagen del mapa
                  <input type="file" accept="image/*" onChange={onMapa} style={{ display: 'none' }} />
                </label>
              )}
            </div>

            {/* BANNER "¿Tienes productos para vender?" */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>🏷️ Banner "¿Tienes productos para vender?"</p>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 12px' }}>Aparece arriba, junto al carrito. Al tocarlo abre WhatsApp. Puede ser GIF animado.</p>
              {vendePrev ? (
                <div style={{ position: 'relative', background: '#faf0f5', borderRadius: 10, padding: 10 }}>
                  <img src={vendePrev} alt="banner vender" style={{ width: '100%', borderRadius: 6 }} />
                  <button onClick={() => { setVendePrev(null); setVendeFile(null) }}
                    style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.65)', color: '#fff', border: 'none', borderRadius: 8, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}>Quitar</button>
                </div>
              ) : (
                <label style={{ display: 'block', border: '2px dashed ' + G.border, borderRadius: 10, padding: 24, textAlign: 'center', cursor: 'pointer', color: G.muted, fontSize: 13 }}>
                  📷 Subir banner (imagen o GIF)
                  <input type="file" accept="image/*,image/gif" onChange={onVende} style={{ display: 'none' }} />
                </label>
              )}
            </div>

            {/* COLORES */}
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 16, border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 14, fontWeight: 700, margin: '0 0 12px' }}>🎨 Colores</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={lS}>COLOR PRINCIPAL</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="color" value={f.color_primario} onChange={e => s('color_primario', e.target.value)}
                      style={{ width: 40, height: 36, borderRadius: 6, border: '1px solid #ddd', cursor: 'pointer', padding: 2 }} />
                    <input value={f.color_primario} onChange={e => s('color_primario', e.target.value)}
                      style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13 }} />
                  </div>
                </div>
                <div>
                  <label style={lS}>COLOR SECUNDARIO</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input type="color" value={f.color_secundario} onChange={e => s('color_secundario', e.target.value)}
                      style={{ width: 40, height: 36, borderRadius: 6, border: '1px solid #ddd', cursor: 'pointer', padding: 2 }} />
                    <input value={f.color_secundario} onChange={e => s('color_secundario', e.target.value)}
                      style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13 }} />
                  </div>
                </div>
              </div>
              {/* Preview colores */}
              <div style={{ marginTop: 12, borderRadius: 10, overflow: 'hidden', border: '1px solid #eee' }}>
                <div style={{ background: f.color_primario, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#fff', fontWeight: 700, fontSize: 16 }}>{f.nombre_tienda || 'Nombre tienda'}</span>
                  <span style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>🛒 Comprar</span>
                </div>
                <div style={{ background: f.color_secundario, padding: '8px 16px' }}>
                  <span style={{ color: '#fff', fontSize: 12 }}>🔍 Buscar producto...</span>
                </div>
              </div>
            </div>

            {/* GUARDAR */}
            {/* Filtros que verán los clientes en la web */}
            <div style={{ marginBottom: 14 }}>
              <span style={lS}>FILTROS DE LA WEB</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {FILTROS_WEB.map(([k, nom]) => {
                  const on = filtrosWeb.includes(k)
                  return <button key={k} type="button" onClick={() => setFiltrosWeb(v => on ? v.filter(x => x !== k) : [...v, k])}
                    style={{ padding: '7px 14px', borderRadius: 20, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, background: on ? G.gold : '#F0F0F0', color: on ? '#fff' : G.text }}>{on ? '✓ ' : ''}{nom}</button>
                })}
              </div>
              <p style={{ fontSize: 11, color: G.muted, margin: '6px 0 0' }}>Solo aparecen en la web si hay productos con ese dato (por ejemplo, Marca solo si hay prendas con marca).</p>
            </div>
            <button onClick={guardar} disabled={saving}
              style={{ width: '100%', padding: 16, borderRadius: 12, border: 'none', background: saving ? '#ccc' : G.gold, color: '#fff', fontSize: 16, fontWeight: 800, cursor: 'pointer' }}>
              {saving ? '⏳ Guardando...' : '💾 Guardar cambios'}
            </button>

            {/* Link ver página (usa la URL de prueba para que funcione ya) */}
            <a href={urlPrueba(subSel)} target="_blank" rel="noreferrer"
              style={{ display: 'block', textAlign: 'center', marginTop: 12, color: G.gold, fontSize: 13, fontWeight: 600 }}>
              👁 Ver página pública →
            </a>
          </>
        )}
      </div>
    </div>
  )
}
