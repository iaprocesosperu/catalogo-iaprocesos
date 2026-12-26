import { useState, useRef, useEffect } from 'react'
import * as XLSX from 'xlsx'
import { supabase, subirFoto } from '../supabase'
import { G, iS } from '../constants'
import { exportCSV, generarCatalogoPDF, generarCatalogoPDFGrid, generarCollage, componerConPlantilla } from '../helpers'
import { Hdr, Crd, VoiceBtn } from '../components/index'
import { asegurarColor, colorDuplicado } from '../coloresHelper'
import { buscarCategoria, categoriaExistente, esRepetido } from '../maestrosHelper'
import { cargarEquivalencias, GENEROS_TALLA, sistemasPara, NOMBRE_SISTEMA, esInfantil } from '../components/ConvertirTalla'
import { registrarVenta, editarVenta, calcularSaldo, saldoDeuda as saldoDeudaH, cobrarSaldo } from '../ventasHelper'

/* ═══ EQUIVALENCIAS DE TALLA (UK/EU/US → letras) ═══ */
export function EquivTallaScr(P) {
  const { eid, tit, notify, setScr } = P
  const [eqs, setEqs] = useState([])
  const [sistema, setSistema] = useState('UK')
  const [genero, setGenero] = useState('Mujer')
  const [valor, setValor] = useState('')
  const [talla, setTalla] = useState('')
  const cargar = async () => { const { data } = await cargarEquivalencias(eid); setEqs(data) }
  useEffect(() => { cargar() }, [eid])

  const filas = eqs.filter(e => e.sistema === sistema && e.genero === genero)
    .sort((a, b) => (parseFloat(a.valor) - parseFloat(b.valor)) || a.talla.localeCompare(b.talla))

  const agregar = async () => {
    const v = valor.trim(), t = esInfantil(genero) ? talla.trim() : talla.trim().toUpperCase()
    if (!v || !t) { notify('Escribe el número y la talla', 'error'); return }
    if (filas.some(e => e.valor === v && e.talla.toUpperCase() === t)) { notify('Esa equivalencia ya existe', 'error'); return }
    const { error } = await supabase.from('equivalencias_talla').insert({ empresa_id: eid, sistema, genero, valor: v, talla: t, orden: parseInt(v) || 0 })
    if (error) { notify('Error: ' + error.message, 'error'); return }
    setValor(''); setTalla(''); notify(`${sistema} ${v} → ${t} agregado`); await cargar()
  }
  const quitar = async (e) => {
    if (!confirm(`¿Quitar ${e.sistema} ${e.valor} → ${e.talla}?`)) return
    const { error } = await supabase.from('equivalencias_talla').delete().eq('id', e.id).eq('empresa_id', eid)
    if (error) { notify('Error: ' + error.message, 'error'); return }
    notify('Quitado'); await cargar()
  }
  const chip = (on) => ({ padding: '7px 14px', borderRadius: 8, border: 'none', fontSize: 13, fontWeight: 700, cursor: 'pointer', background: on ? G.gold : G.goldSf, color: on ? '#fff' : G.goldDk })

  return (
    <div>
      <Hdr tit={tit} sec="↔️ Equivalencias de talla" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <p style={{ fontSize: 12, color: G.muted, marginTop: 0 }}>
          Al registrar una prenda, el botón <b>↔ Convertir</b> usa esta tabla: la etiqueta dice UK 8 y se pone la talla en letras.
          Un mismo número puede tener dos tallas (se elige al registrar).
        </p>
        <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          {GENEROS_TALLA.map(x => <button key={x} onClick={() => { setGenero(x); if (!sistemasPara(x).includes(sistema)) setSistema(sistemasPara(x)[0]) }} style={chip(genero === x)}>{x}</button>)}
          <span style={{ width: 10 }} />
          {sistemasPara(genero).map(x => <button key={x} onClick={() => setSistema(x)} style={chip(sistema === x)}>{NOMBRE_SISTEMA[x] || x}</button>)}
        </div>
        <Crd G={G}>
          {filas.length === 0 && <p style={{ fontSize: 13, color: G.muted, margin: 0 }}>Sin equivalencias para {sistema} {genero}.</p>}
          {filas.map(e => (
            <div key={e.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid ' + G.border }}>
              <span style={{ fontSize: 14 }}><b>{e.sistema} {e.valor}</b> → <b style={{ color: G.goldDk || G.gold }}>{e.talla}</b></span>
              <button onClick={() => quitar(e)} style={{ background: 'none', border: 'none', color: G.err, fontSize: 13, cursor: 'pointer' }}>Quitar</button>
            </div>
          ))}
        </Crd>
        <Crd G={G}>
          <b style={{ fontSize: 13 }}>Agregar a {sistema} {genero}</b>
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <input value={valor} onChange={e => setValor(e.target.value)} placeholder={`Número ${sistema} (ej. 8)`} style={{ ...iS(G), flex: 1, marginBottom: 0 }} />
            <input value={talla} onChange={e => setTalla(e.target.value)} placeholder="Talla (ej. M)" style={{ ...iS(G), flex: 1, marginBottom: 0 }} />
            <button onClick={agregar} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Agregar</button>
          </div>
        </Crd>
      </div>
    </div>
  )
}

/* ═══ PRECIOS POR DEFECTO (por categoría de la línea activa) ═══ */
export function PreciosDefectoScr(P) {
  const { tit, cats, notify, loadAll, setScr, linAct } = P
  const [vals, setVals] = useState({})
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    const v = {}; (cats || []).forEach(c => { v[c.id] = c.precio_defecto != null ? String(Number(c.precio_defecto)) : '' }); setVals(v)
  }, [cats])
  const lista = [...(cats || [])].sort((a, b) => a.nombre.localeCompare(b.nombre))
  const cambiados = lista.filter(c => (vals[c.id] ?? '') !== (c.precio_defecto != null ? String(Number(c.precio_defecto)) : ''))
  const guardar = async () => {
    for (const c of cambiados) {
      const t = String(vals[c.id] ?? '').trim()
      if (t && !(parseFloat(t) >= 0)) { notify('Precio inválido en ' + c.nombre, 'error'); return }
    }
    setGuardando(true)
    for (const c of cambiados) {
      const t = String(vals[c.id] ?? '').trim()
      const { error } = await supabase.from('categorias').update({ precio_defecto: t ? parseFloat(t) : null }).eq('id', c.id)
      if (error) { setGuardando(false); notify('Error en ' + c.nombre + ': ' + error.message, 'error'); return }
    }
    setGuardando(false); notify(cambiados.length + ' precio(s) guardado(s)'); await loadAll()
  }
  return (
    <div>
      <Hdr tit={tit} sec="💲 Precios por defecto" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <p style={{ fontSize: 12, color: G.muted, marginTop: 0 }}>
          Precio de venta que se pone solo al elegir la categoría en <b>Registrar</b>{linAct?.nombre ? <> (línea <b>{linAct.nombre}</b>)</> : null}. Se puede cambiar en cada prenda. Vacío = sin precio por defecto.
        </p>
        <Crd G={G}>
          {lista.length === 0 && <p style={{ fontSize: 13, color: G.muted, margin: 0 }}>No hay categorías en esta línea.</p>}
          {lista.map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid ' + G.border }}>
              <span style={{ flex: 1, fontSize: 14 }}>{c.nombre}</span>
              <span style={{ fontSize: 13, color: G.muted }}>S/</span>
              <input value={vals[c.id] ?? ''} onChange={e => setVals(v => ({ ...v, [c.id]: e.target.value }))} type="number" min="0" step="0.5" placeholder="—"
                style={{ ...iS(G), width: 90, marginBottom: 0, textAlign: 'right' }} />
            </div>
          ))}
        </Crd>
        <button onClick={guardar} disabled={!cambiados.length || guardando}
          style={{ width: '100%', padding: 12, borderRadius: 10, border: 'none', background: cambiados.length ? G.gold : '#ccc', color: '#fff', fontWeight: 800, fontSize: 15, cursor: cambiados.length ? 'pointer' : 'default' }}>
          {guardando ? 'Guardando…' : cambiados.length ? `Guardar ${cambiados.length} cambio(s)` : 'Sin cambios'}
        </button>
      </div>
    </div>
  )
}

/* ═══ MARCAS (mantenimiento): renombrar / unir marcas mal escritas ═══ */
export function MarcasScr(P) {
  const { eid, tit, notify, setScr, loadAll } = P
  const [prods, setProds] = useState(null)
  const [busca, setBusca] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const cargar = async () => {
    const { data, error } = await supabase.from('productos').select('id,codigo,nombre,marca')
      .eq('empresa_id', eid).not('marca', 'is', null).limit(10000)
    if (error) { notify('Error: ' + error.message, 'error'); return }
    setProds((data || []).filter(p => (p.marca || '').trim()))
  }
  useEffect(() => { cargar() }, [eid]) // eslint-disable-line
  const clave = (m) => (m || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const grupos = {}
  ;(prods || []).forEach(p => { const m = p.marca.trim(); (grupos[m] = grupos[m] || []).push(p) })
  const marcas = Object.keys(grupos).sort((a, b) => a.localeCompare(b))
  // Posibles repetidas: misma marca escrita distinto (mayúsculas, espacios, signos)
  const porClave = {}
  marcas.forEach(m => { (porClave[clave(m)] = porClave[clave(m)] || []).push(m) })
  const repetidas = Object.values(porClave).filter(x => x.length > 1)
  const visibles = marcas.filter(m => !busca || clave(m).includes(clave(busca)))

  const renombrar = async (vieja) => {
    const nueva = (window.prompt(`Nuevo nombre para la marca "${vieja}" (${grupos[vieja].length} prenda(s)).\nSi escribes una marca que ya existe, se unen.`, vieja) || '').trim().replace(/\s+/g, ' ')
    if (!nueva || nueva === vieja) return
    const existente = marcas.find(m => m !== vieja && m.toLowerCase() === nueva.toLowerCase())
    const destino = existente || nueva
    if (!window.confirm(existente
      ? `Se unirá "${vieja}" con "${existente}": ${grupos[vieja].length} prenda(s) pasan a "${existente}" (también en su nombre). ¿Continuar?`
      : `Se cambiará "${vieja}" por "${destino}" en ${grupos[vieja].length} prenda(s) (también en su nombre). ¿Continuar?`)) return
    setTrabajando(true)
    const re = new RegExp(vieja.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    let ok = 0
    for (const p of grupos[vieja]) {
      const nombre = re.test(p.nombre || '') ? (p.nombre || '').replace(re, destino) : p.nombre
      re.lastIndex = 0
      const { error } = await supabase.from('productos').update({ marca: destino, nombre }).eq('id', p.id).eq('empresa_id', eid)
      if (error) { notify('Error en ' + p.codigo + ': ' + error.message, 'error'); break }
      ok++
    }
    setTrabajando(false)
    notify(`✅ ${ok} prenda(s) ahora con marca "${destino}"`)
    await cargar(); if (loadAll) loadAll()
  }

  return (
    <div>
      <Hdr tit={tit} sec="™️ Marcas" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <p style={{ fontSize: 12, color: G.muted, marginTop: 0 }}>
          Marcas que tienen las prendas. Para corregir una mal escrita o unir dos iguales, toca <b>Renombrar</b>: se cambia en todas sus prendas y en su nombre. No se borra ninguna prenda.
          Las marcas nuevas se ponen al registrar la prenda (campo <b>Marca</b>).
        </p>
        {repetidas.length > 0 && (
          <Crd G={G}>
            <b style={{ fontSize: 13, color: '#b45309' }}>⚠️ Posibles repetidas</b>
            {repetidas.map(g => <div key={g.join()} style={{ fontSize: 13, marginTop: 6 }}>{g.map(m => `${m} (${grupos[m].length})`).join('  ·  ')}</div>)}
            <p style={{ fontSize: 11, color: G.muted, margin: '6px 0 0' }}>Renombra una con el nombre de la otra para unirlas.</p>
          </Crd>
        )}
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="🔍 Buscar marca" style={{ ...iS(G), marginBottom: 10 }} />
        <Crd G={G}>
          {prods === null && <p style={{ fontSize: 13, color: G.muted, margin: 0 }}>Cargando…</p>}
          {prods && visibles.length === 0 && <p style={{ fontSize: 13, color: G.muted, margin: 0 }}>Sin marcas.</p>}
          {visibles.map(m => (
            <div key={m} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid ' + G.border, gap: 8 }}>
              <span style={{ fontSize: 14 }}><b>{m}</b> <span style={{ color: G.muted, fontSize: 12 }}>· {grupos[m].length} prenda(s)</span></span>
              <button disabled={trabajando} onClick={() => renombrar(m)} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>✏️ Renombrar</button>
            </div>
          ))}
        </Crd>
      </div>
    </div>
  )
}

/* ═══ SUBMENÚ ═══ */
export function SubMenu(P) {
  const { tit, setScr } = P
  const items = [
    { id: 'lineas', i: '📏', l: 'Líneas', d: 'Ropa, Gatos...' },
    { id: 'categorias', i: '🏷️', l: 'Categorías', d: 'Por línea activa' },
    { id: 'origenes', i: '📋', l: 'Orígenes', d: 'Fardos, entregas' },
    { id: 'proveedores', i: '🏷️', l: 'Proveedores', d: 'Betsy, Nina...' },
    { id: 'reporteOrigenes', i: '📈', l: 'Reporte Orígenes', d: 'Inversión por proveedor' },
    { id: 'colores', i: '🎨', l: 'Colores', d: 'Maestro de colores' },
    { id: 'listaTallas', i: '📐', l: 'Listas de Tallas', d: 'Mis listas de tallas' },
    { id: 'marcas', i: '™️', l: 'Marcas', d: 'Corregir y unir marcas' },
    { id: 'equivTalla', i: '↔️', l: 'Equivalencias de talla', d: 'UK / EU / US / niños → letras' },
    { id: 'preciosDefecto', i: '💲', l: 'Precios por defecto', d: 'Precio sugerido por categoría' },
    { id: 'secciones', i: '🗂️', l: 'Secciones', d: 'Zonas de la tienda' },
    { id: 'pedidos', i: '🛒', l: 'Pedidos', d: 'Compras online' },
    { id: 'inventario', i: '📦', l: 'Inventario', d: 'Conteo físico' },
    { id: 'conciliacion', i: '🔄', l: 'Conciliación', d: 'Yape vs ventas' },
    { id: 'marketing', i: '📲', l: 'WhatsApp', d: 'Enviar catálogo' },
    { id: 'promos', i: '🎯', l: 'Promociones', d: 'Links de promo' },
    { id: 'publicaciones', i: '📣', l: 'Publicaciones', d: 'Reels y posts' },
    { id: 'clientes', i: '👥', l: 'Clientes', d: 'Gestión clientes' },
    { id: 'stock', i: '📊', l: 'Stock', d: 'Inventario' },
    { id: 'historial', i: '📋', l: 'Ventas', d: 'Historial' },
    { id: 'configIA', i: '🤖', l: 'Inteligencia Artificial', d: 'OpenAI o Gemini' }
  ]
  return (
    <div>
      <Hdr tit={tit} sec="⚙️ Más opciones" onBack={() => setScr('catalogo')} />
      <div style={{ padding: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {items.map(it => (
          <button key={it.id} onClick={() => setScr(it.id)} style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid ' + G.border, cursor: 'pointer', textAlign: 'left', boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
            <span style={{ fontSize: 22, display: 'block', marginBottom: 4 }}>{it.i}</span>
            <p style={{ fontSize: 13, fontWeight: 700, margin: 0, color: G.text }}>{it.l}</p>
            <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>{it.d}</p>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ═══ CONFIGURACIÓN DE IA (switch OpenAI / Gemini) ═══ */
export function ConfigIAScr(P) {
  const { tit, setScr, emp, eid, notify, loadAll, allProds, prods } = P
  // Metadatos de cada IA. modeloDef = modelo por defecto que el usuario puede cambiar.
  const META = {
    groq:       { titulo: 'Groq',          desc: 'Gratis, muy rápido (límite de tokens/día).',        costo: 'Gratis ✓', color: '#f55036', modeloDef: 'qwen/qwen3.8-27b',                     puedeGenerar: false },
    gemini:     { titulo: 'Google Gemini', desc: 'Gratis también, a veces se satura.',                costo: 'Gratis ✓', color: '#4285f4', modeloDef: 'gemini-flash-latest',                   puedeGenerar: false },
    cloudflare: { titulo: 'Cloudflare',    desc: 'Gratis (cupo diario chico). Analiza Y genera imágenes.', costo: 'Gratis ✓', color: '#f6821f', modeloDef: '@cf/meta/llama-3.2-11b-vision-instruct', puedeGenerar: true },
    openai:     { titulo: 'OpenAI (GPT)',  desc: 'Potente y preciso. Consume de tu cuenta de pago.',  costo: 'De pago 💳', color: '#10a37f', modeloDef: 'gpt-4o-mini',                          puedeGenerar: true },
  }
  const TODAS = ['groq', 'gemini', 'cloudflare', 'openai']

  // Config guardada por proveedor: ia_config = [{proveedor, modelo, analiza, genera}] (en orden).
  // Si está vacía, se arma desde orden_ia (lo viejo) para no perder nada.
  const cfgInicial = (() => {
    let cfg = emp?.ia_config
    if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg) } catch { cfg = null } }
    if (Array.isArray(cfg) && cfg.length) {
      return cfg.filter(c => META[c.proveedor]).map(c => ({
        proveedor: c.proveedor,
        modelo: c.modelo || META[c.proveedor].modeloDef,
        analiza: c.analiza !== false,
        genera: c.genera === true,
      }))
    }
    // Fallback a orden_ia (lo viejo)
    let o = emp?.orden_ia
    if (typeof o === 'string') { try { o = JSON.parse(o) } catch { o = null } }
    const act = []
    if (Array.isArray(o)) for (const p of o) { const x = String(p).toLowerCase(); if (META[x] && !act.find(a => a.proveedor === x)) act.push({ proveedor: x, modelo: META[x].modeloDef, analiza: true, genera: false }) }
    return act.length ? act : ['groq', 'gemini', 'openai'].map(p => ({ proveedor: p, modelo: META[p].modeloDef, analiza: true, genera: false }))
  })()

  // "orden" muestra TODAS; "activos" = las que están encendidas (las que están en cfgInicial)
  const activasIniciales = cfgInicial.map(c => c.proveedor)
  const ordenInicial = [...activasIniciales, ...TODAS.filter(p => !activasIniciales.includes(p))]
  const [orden, setOrden] = useState(ordenInicial)
  const [activos, setActivos] = useState(() => new Set(activasIniciales))
  // modelos/capacidades por proveedor (para TODAS, aunque estén apagadas)
  const [cfgProv, setCfgProv] = useState(() => {
    const m = {}
    TODAS.forEach(p => {
      const g = cfgInicial.find(c => c.proveedor === p)
      m[p] = {
        modelo: g?.modelo || META[p].modeloDef,
        analiza: g ? g.analiza !== false : true,
        genera: g ? g.genera === true : false,
      }
    })
    return m
  })
  const [geminiKey, setGeminiKey] = useState(emp?.api_gemini_key || '')
  const [groqKey, setGroqKey] = useState(emp?.api_groq_key || '')
  const [cfAccount, setCfAccount] = useState(emp?.cf_account_id || '')
  const [cfToken, setCfToken] = useState(emp?.cf_api_token || '')
  const [guardando, setGuardando] = useState(false)
  const setCampo = (prov, k, v) => setCfgProv(c => ({ ...c, [prov]: { ...c[prov], [k]: v } }))

  const subir = (i) => { if (i === 0) return; setOrden(o => { const a = [...o];[a[i - 1], a[i]] = [a[i], a[i - 1]]; return a }) }
  const bajar = (i) => { setOrden(o => { if (i >= o.length - 1) return o; const a = [...o];[a[i + 1], a[i]] = [a[i], a[i + 1]]; return a }) }
  const toggle = (id) => setActivos(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  // La lista final que se guarda = las activas, en el orden mostrado
  const ordenActivo = orden.filter(id => activos.has(id))

  const guardar = async () => {
    if (!ordenActivo.length) { notify('Deja al menos una IA activa', 'error'); return }
    setGuardando(true)
    try {
      // ia_config = SOLO las activas, en orden, con su modelo y capacidades
      const ia_config = ordenActivo.map(p => ({
        proveedor: p,
        modelo: (cfgProv[p].modelo || META[p].modeloDef).trim(),
        analiza: cfgProv[p].analiza !== false,
        genera: cfgProv[p].genera === true,
      }))
      await supabase.from('empresas').update({
        ia_config,                        // ← nueva config completa (modelo + capacidades)
        orden_ia: ordenActivo,            // ← compatibilidad (solo activas, en orden)
        proveedor_ia: ordenActivo[0],     // la primera activa (compatibilidad)
        api_gemini_key: geminiKey || null,
        api_groq_key: groqKey || null,
        cf_account_id: cfAccount || null,
        cf_api_token: cfToken || null,
      }).eq('id', eid)
      notify('✅ Configuración de IA guardada')
      await loadAll?.()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setGuardando(false)
  }

  const faltaGroq = activos.has('groq') && !groqKey.trim()
  const faltaGemini = activos.has('gemini') && !geminiKey.trim()
  const faltaCf = activos.has('cloudflare') && (!cfAccount.trim() || !cfToken.trim())

  // ── HISTORIAL DE USO: qué IA resolvió cada validación (se calcula de los productos) ──
  const hist = (() => {
    const base = allProds || prods || []
    const r = { groq: 0, gemini: 0, cloudflare: 0, openai: 0, sinDato: 0, total: 0 }
    base.forEach(p => {
      const v = p.validacion_ia
      if (!v || (v.estado !== 'ok' && v.estado !== 'observado')) return
      r.total++
      const prov = (v.proveedor || '').toLowerCase()
      if (META[prov]) r[prov]++; else r.sinDato++
    })
    return r
  })()
  const pct = (n) => hist.total ? Math.round(n * 100 / hist.total) : 0
  const gratisHist = hist.groq + hist.gemini

  // posición (1º,2º,3º) solo entre las activas
  const posActiva = (id) => { const idx = ordenActivo.indexOf(id); return idx >= 0 ? idx + 1 : null }

  return (
    <div>
      <Hdr tit={tit} sec="🤖 Inteligencia Artificial" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16, maxWidth: 520 }}>
        <p style={{ fontSize: 13, color: G.text, margin: '0 0 4px', fontWeight: 600 }}>Orden y activación de las IAs</p>
        <p style={{ fontSize: 12, color: G.muted, margin: '0 0 16px', lineHeight: 1.5 }}>
          El sistema intenta validar con la <strong>Nº 1</strong>. Si falla o se queda sin cupo, pasa a la siguiente. Ordénalas con las flechas y <strong>apaga el interruptor</strong> de la que no quieras usar (se salta).
        </p>

        {orden.map((id, i) => {
          const m = META[id]
          const on = activos.has(id)
          const pos = posActiva(id)
          return (
            <div key={id} style={{ border: '2px solid ' + (on ? m.color : G.border), background: on ? m.color + '10' : '#f8f8f8', borderRadius: 14, marginBottom: 10, opacity: on ? 1 : 0.6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px' }}>
              <div style={{ width: 30, height: 30, borderRadius: 15, background: on ? m.color : '#bbb', color: '#fff', fontSize: 14, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{on ? pos : '—'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, fontWeight: 800, fontSize: 15 }}>{m.titulo} <span style={{ fontSize: 10, fontWeight: 700, color: m.color, background: m.color + '18', padding: '2px 8px', borderRadius: 8, marginLeft: 4 }}>{m.costo}</span></p>
                <p style={{ margin: '2px 0 0', fontSize: 11, color: G.muted }}>{on ? m.desc : 'Desactivada: el sistema no la usará.'}</p>
              </div>
              {/* Interruptor activar/desactivar */}
              <div onClick={() => toggle(id)} title={on ? 'Desactivar' : 'Activar'} style={{ width: 44, height: 26, borderRadius: 13, background: on ? m.color : '#cfcfcf', position: 'relative', cursor: 'pointer', flex: 'none', transition: 'background .15s' }}>
                <div style={{ width: 20, height: 20, borderRadius: 10, background: '#fff', position: 'absolute', top: 3, left: on ? 21 : 3, transition: 'left .15s', boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }} />
              </div>
              {/* Flechas de orden (solo si está activa) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 'none' }}>
                <button onClick={() => subir(i)} disabled={i === 0 || !on} style={{ width: 32, height: 24, borderRadius: 7, border: '1px solid ' + G.border, background: (i === 0 || !on) ? '#f3f3f3' : '#fff', color: (i === 0 || !on) ? '#ccc' : G.text, fontSize: 13, fontWeight: 800, cursor: (i === 0 || !on) ? 'default' : 'pointer' }}>▲</button>
                <button onClick={() => bajar(i)} disabled={i === orden.length - 1 || !on} style={{ width: 32, height: 24, borderRadius: 7, border: '1px solid ' + G.border, background: (i === orden.length - 1 || !on) ? '#f3f3f3' : '#fff', color: (i === orden.length - 1 || !on) ? '#ccc' : G.text, fontSize: 13, fontWeight: 800, cursor: (i === orden.length - 1 || !on) ? 'default' : 'pointer' }}>▼</button>
              </div>
              </div>
              {/* Modelo editable + capacidades (solo si está activa) */}
              {on && <div style={{ padding: '0 14px 12px' }}>
                <label style={{ fontSize: 10, fontWeight: 700, color: G.muted, display: 'block', marginBottom: 3 }}>Modelo exacto (si sale error, cámbialo aquí)</label>
                <input value={cfgProv[id].modelo} onChange={e => setCampo(id, 'modelo', e.target.value)} placeholder={m.modeloDef}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 7, border: '1px solid ' + m.color + '66', fontSize: 12, fontFamily: 'monospace', boxSizing: 'border-box', background: '#fff' }} />
                <div style={{ display: 'flex', gap: 16, marginTop: 8 }}>
                  <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: G.text, fontWeight: 600 }}>
                    <input type="checkbox" checked={cfgProv[id].analiza} onChange={e => setCampo(id, 'analiza', e.target.checked)} /> 🔍 Analizar imagen
                  </label>
                  <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, cursor: m.puedeGenerar ? 'pointer' : 'not-allowed', color: m.puedeGenerar ? G.text : '#bbb', fontWeight: 600 }}>
                    <input type="checkbox" checked={cfgProv[id].genera} disabled={!m.puedeGenerar} onChange={e => setCampo(id, 'genera', e.target.checked)} /> 🎨 Generar imagen
                  </label>
                </div>
                {!m.puedeGenerar && <p style={{ fontSize: 10, color: G.muted, margin: '4px 0 0' }}>Este proveedor no genera imágenes, solo analiza.</p>}
              </div>}
            </div>
          )
        })}

        {/* Claves */}
        <div style={{ marginTop: 6, background: '#fff5f3', border: '1px solid #ffd9d0', borderRadius: 12, padding: 14 }}>
          <p style={{ fontSize: 12, fontWeight: 700, margin: '0 0 6px', color: '#f55036' }}>Clave de Groq (gratis)</p>
          <input value={groqKey} onChange={e => setGroqKey(e.target.value)} type="password"
            placeholder="API key de Groq (empieza con gsk_...)"
            style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ffd0c6', fontSize: 13, boxSizing: 'border-box' }} />
          <p style={{ fontSize: 11, color: G.muted, margin: '8px 0 0', lineHeight: 1.5 }}>
            Se saca gratis en <strong>console.groq.com/keys</strong> (sin tarjeta).
          </p>
        </div>

        <div style={{ marginTop: 10, background: '#f5f8ff', border: '1px solid #d4e3ff', borderRadius: 12, padding: 14 }}>
          <p style={{ fontSize: 12, fontWeight: 700, margin: '0 0 6px', color: '#1a56db' }}>Clave de Gemini (gratis)</p>
          <input value={geminiKey} onChange={e => setGeminiKey(e.target.value)} type="password"
            placeholder="API key de Google AI Studio"
            style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #cdd9ee', fontSize: 13, boxSizing: 'border-box' }} />
          <p style={{ fontSize: 11, color: G.muted, margin: '8px 0 0', lineHeight: 1.5 }}>
            Se saca gratis en <strong>aistudio.google.com/apikey</strong> con tu Gmail.
          </p>
        </div>

        {/* Claves de Cloudflare (2 datos) */}
        <div style={{ marginTop: 10, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 12, padding: 14 }}>
          <p style={{ fontSize: 12, fontWeight: 700, margin: '0 0 6px', color: '#f6821f' }}>Cloudflare (gratis — analiza y genera)</p>
          <input value={cfAccount} onChange={e => setCfAccount(e.target.value)} placeholder="Account ID de Cloudflare"
            style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #fed7aa', fontSize: 13, boxSizing: 'border-box', marginBottom: 8 }} />
          <input value={cfToken} onChange={e => setCfToken(e.target.value)} type="password" placeholder="API Token de Cloudflare"
            style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #fed7aa', fontSize: 13, boxSizing: 'border-box' }} />
          <p style={{ fontSize: 11, color: G.muted, margin: '8px 0 0', lineHeight: 1.5 }}>
            Cuenta gratis en <strong>dash.cloudflare.com</strong> (sin tarjeta). El Account ID y el Token se sacan en la sección <strong>AI → Workers AI</strong>. Cupo diario chico.
          </p>
        </div>

        <div style={{ marginTop: 14, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: 12 }}>
          <p style={{ fontSize: 12, margin: 0, color: G.text, lineHeight: 1.5 }}>
            {ordenActivo.length
              ? <>Ahora mismo: intenta {ordenActivo.map((id, k) => <span key={id}><strong>{META[id].titulo}</strong>{k < ordenActivo.length - 1 ? ' → ' : ''}</span>)}.</>
              : <span style={{ color: '#b45309' }}>No hay ninguna IA activa. Activa al menos una.</span>}
          </p>
        </div>

        {(faltaGroq || faltaGemini || faltaCf) && (
          <p style={{ fontSize: 11, color: '#b45309', margin: '10px 0 0', fontWeight: 600 }}>
            ⚠️ {faltaGroq ? 'Falta la clave de Groq. ' : ''}{faltaGemini ? 'Falta la clave de Gemini. ' : ''}{faltaCf ? 'Faltan datos de Cloudflare (Account ID y Token). ' : ''}Esa IA se saltará hasta que completes su clave.
          </p>
        )}

        <button onClick={guardar} disabled={guardando}
          style={{ width: '100%', marginTop: 16, padding: 14, borderRadius: 12, border: 'none', background: guardando ? '#ccc' : G.gold, color: '#fff', fontSize: 15, fontWeight: 800, cursor: guardando ? 'default' : 'pointer' }}>
          {guardando ? 'Guardando…' : 'Guardar configuración'}
        </button>

        {/* ── HISTORIAL DE USO (aquí mismo, no en otro botón) ── */}
        <div style={{ marginTop: 26, borderTop: '2px solid ' + G.border, paddingTop: 18 }}>
          <p style={{ fontSize: 14, fontWeight: 800, color: G.text, margin: '0 0 4px' }}>📊 Historial de uso</p>
          <p style={{ fontSize: 12, color: G.muted, margin: '0 0 14px', lineHeight: 1.5 }}>
            De las validaciones hechas, cuántas resolvió cada IA. Así ves si las gratis aguantan o si siempre terminas usando OpenAI.
          </p>
          {hist.total === 0 ? (
            <div style={{ background: '#f8f8f8', borderRadius: 10, padding: 16, textAlign: 'center' }}>
              <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Todavía no hay validaciones registradas. Valida productos desde el catálogo y aquí verás el reparto.</p>
            </div>
          ) : (
            <>
              {TODAS.map(id => {
                const m = META[id]; const n = hist[id]
                return (
                  <div key={id} style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: G.text }}>{m.titulo} <span style={{ fontSize: 10, color: m.color, fontWeight: 700 }}>{m.costo}</span></span>
                      <span style={{ fontSize: 13, fontWeight: 800, color: m.color }}>{n} · {pct(n)}%</span>
                    </div>
                    <div style={{ height: 10, borderRadius: 6, background: '#f1f1f1', overflow: 'hidden' }}>
                      <div style={{ width: pct(n) + '%', height: '100%', background: m.color }} />
                    </div>
                  </div>
                )
              })}
              {hist.sinDato > 0 && <p style={{ fontSize: 11, color: G.muted, margin: '6px 0 0' }}>· {hist.sinDato} validadas antes de activar el historial (sin dato de IA).</p>}
              <div style={{ marginTop: 14, background: gratisHist >= hist.openai ? '#f0fdf4' : '#fff7ed', border: '1px solid ' + (gratisHist >= hist.openai ? '#bbf7d0' : '#fed7aa'), borderRadius: 10, padding: 12 }}>
                <p style={{ fontSize: 12, margin: 0, color: G.text, lineHeight: 1.5, fontWeight: 600 }}>
                  {gratisHist >= hist.openai
                    ? `✅ Las IAs gratis resolvieron ${gratisHist} de ${hist.total} (${pct(gratisHist)}%). Van bien, casi no necesitas OpenAI.`
                    : `⚠️ OpenAI resolvió ${hist.openai} de ${hist.total} (${pct(hist.openai)}%). Las gratis se están quedando cortas; revisa su cupo.`}
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/* ═══ LISTAS DE TALLAS ═══ */
export function ListasTallasScr(P) {
  const { eid, tit, listaTallas, notify, loadAll, setScr, consign } = P
  const [showAdd, setShowAdd] = useState(false)
  const [editId, setEditId] = useState(null)
  const [nombre, setNombre] = useState('')
  const [tallasStr, setTallasStr] = useState('')
  const formRef = useRef(null)

  const misListas = listaTallas.filter(l => l.empresa_id === eid || l.empresa_id === null)

  const abrir = (l) => {
    if (l) { setEditId(l.id); setNombre(l.nombre); setTallasStr(l.tallas?.join(', ') || '') }
    else { setEditId(null); setNombre(''); setTallasStr('') }
    setShowAdd(true)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const guardar = async () => {
    if (!nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    const tallas = tallasStr.split(',').map(t => t.trim()).filter(Boolean)
    if (!tallas.length) { notify('Agrega al menos una talla', 'error'); return }
    if (editId) {
      const lista = listaTallas.find(l => l.id === editId)
      if (lista?.empresa_id === null) { notify('No puedes editar listas predefinidas. Crea una propia.', 'error'); return }
      await supabase.from('listas_tallas').update({ nombre: nombre.trim(), tallas }).eq('id', editId)
      notify('Lista actualizada')
    } else {
      let tercero_id = consign?.tercero_id || null
      if (consign && !tercero_id) { const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle(); tercero_id = t?.id || null }
      await supabase.from('listas_tallas').insert({ empresa_id: eid, nombre: nombre.trim(), tallas, tercero_id })
      notify('Lista creada')
    }
    setShowAdd(false); setEditId(null); setNombre(''); setTallasStr('')
    await loadAll()
  }

  const eliminar = async (l) => {
    if (l.empresa_id === null) { notify('No puedes eliminar listas predefinidas', 'error'); return }
    if (!confirm('¿Eliminar lista ' + l.nombre + '?')) return
    await supabase.from('listas_tallas').update({ activo: false }).eq('id', l.id)
    notify('Eliminada'); await loadAll()
  }

  return (
    <div>
      <Hdr tit={tit} sec="📐 Listas de Tallas" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <button onClick={() => abrir(null)} style={{ width: '100%', padding: 12, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', color: G.gold, fontWeight: 700, fontSize: 13, marginBottom: 12 }}>
          ➕ Nueva lista de tallas
        </button>

        {showAdd && (
          <div ref={formRef}>
            <Crd title={editId ? 'Editar lista' : 'Nueva lista'}>
              <label style={{ fontSize: 11, color: G.muted }}>Nombre de la lista *</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Ropa Mujer, Zapatos, Pantalones..." style={iS(G)} />
              <label style={{ fontSize: 11, color: G.muted }}>Tallas (separadas por coma) *</label>
              <input value={tallasStr} onChange={e => setTallasStr(e.target.value)} placeholder="XS, S, M, L, XL, XXL" style={iS(G)} />
              {tallasStr && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
                  {tallasStr.split(',').map((t, i) => t.trim() && (
                    <span key={i} style={{ padding: '4px 10px', borderRadius: 6, background: G.goldSf, color: G.goldDk, fontSize: 12, fontWeight: 600 }}>{t.trim()}</span>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setShowAdd(false); setEditId(null) }} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
                <button onClick={guardar} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Guardar</button>
              </div>
            </Crd>
          </div>
        )}

        <p style={{ fontSize: 11, color: G.muted, margin: '4px 0 8px' }}>Las listas predefinidas (🌐) son globales. Crea las tuyas propias para personalizarlas.</p>

        {misListas.map(l => (
          <div key={l.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: '1px solid ' + G.border }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{l.nombre}</p>
                  {l.empresa_id === null && <span style={{ fontSize: 9, background: '#E0F2FE', color: '#0369A1', padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>🌐 Global</span>}
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                  {l.tallas?.map((t, i) => (
                    <span key={i} style={{ padding: '2px 8px', borderRadius: 4, background: G.goldSf, color: G.goldDk, fontSize: 11, fontWeight: 600 }}>{t}</span>
                  ))}
                </div>
              </div>
              {l.empresa_id !== null && (
                <div style={{ display: 'flex', gap: 4, marginLeft: 8 }}>
                  <button onClick={() => abrir(l)} style={{ background: G.goldSf, color: G.goldDk, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>Editar</button>
                  <button onClick={() => eliminar(l)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>🗑</button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══ DETALLE ORIGEN ═══ */
function OrigenDetalle({ origen, eid, onClose }) {
  const [prods, setProds] = useState([])
  const [ventas, setVentas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [recalculando, setRecalculando] = useState(false)

  const recalcularCostos = async () => {
    if (origen.precio_costo_defecto == null) { alert('Este origen no tiene precio costo definido'); return }
    if (!confirm(`¿Recalcular todos los productos y ventas de "${origen.nombre}" con costo S/${origen.precio_costo_defecto}?`)) return
    setRecalculando(true)
    try {
      const prodIds = prods.map(p => p.id)
      // Actualizar precio_costo en productos
      if (prodIds.length > 0) {
        await supabase.from('productos').update({ precio_costo: origen.precio_costo_defecto }).in('id', prodIds)
      }
      // Actualizar precio_costo en ventas de esos productos
      if (prodIds.length > 0) {
        await supabase.from('ventas').update({ precio_costo: origen.precio_costo_defecto }).in('producto_id', prodIds)
      }
      alert('✅ Costos actualizados correctamente')
      // Recargar
      const [{ data: ps }, { data: vs }] = await Promise.all([
        supabase.from('productos').select('*,categorias(nombre)').eq('empresa_id', eid).eq('origen_id', origen.id).eq('activo', true).order('codigo'),
        supabase.from('ventas').select('*').eq('empresa_id', eid)
      ])
      const newProds = ps || []
      const prodIdsSet = new Set(newProds.map(p => p.id))
      setProds(newProds); setVentas((vs || []).filter(v => prodIdsSet.has(v.producto_id)))
    } catch(e) { alert('Error: ' + e.message) }
    setRecalculando(false)
  }

  useEffect(() => {
    const cargar = async () => {
      const [{ data: ps }, { data: vs }] = await Promise.all([
        supabase.from('productos').select('*,categorias(nombre)')
          .eq('empresa_id', eid).eq('origen_id', origen.id).eq('activo', true).order('codigo'),
        supabase.from('ventas').select('*').eq('empresa_id', eid)
      ])
      const prods = ps || []
      const prodIds = new Set(prods.map(p => p.id))
      const ventasOrigen = (vs || []).filter(v => prodIds.has(v.producto_id))
      setProds(prods); setVentas(ventasOrigen); setCargando(false)
    }
    cargar()
  }, [])

  const invStock = prods.reduce((s, p) => s + (p.precio_costo || 0) * p.cantidad, 0)
  const invVendido = ventas.reduce((s, v) => s + (v.precio_costo || 0) * v.cantidad, 0)
  const totalInv = invStock + invVendido
  const ventaReal = ventas.reduce((s, v) => s + v.total, 0)
  const ventaEsperada = prods.reduce((s, p) => s + (p.precio_venta || 0) * p.cantidad, 0)
  const gananciaReal = ventas.reduce((s, v) => s + (v.precio_venta_real - v.precio_costo) * v.cantidad, 0)
  const gananciaEsperada = gananciaReal + prods.reduce((s, p) => s + (p.precio_venta - p.precio_costo) * p.cantidad, 0)
  const pctGan = totalInv > 0 ? ((gananciaEsperada / totalInv) * 100).toFixed(0) : 0
  const totalItemsVendidos = ventas.reduce((s, v) => s + v.cantidad, 0)
  const totalItemsStock = prods.reduce((s, p) => s + p.cantidad, 0)

  return (
    <div style={{ position: 'fixed', inset: 0, background: G.bg, zIndex: 8000, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      <div style={{ background: G.gold, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', fontSize: 18, cursor: 'pointer' }}>←</button>
        <div style={{ flex: 1 }}>
          <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 10, margin: 0 }}>Detalle de origen</p>
          <h2 style={{ color: '#fff', fontSize: 15, fontWeight: 700, margin: 0 }}>{origen.nombre}</h2>
        </div>
        <span style={{ fontSize: 9, padding: '3px 8px', borderRadius: 6, fontWeight: 700,
          background: origen.estado === 'cerrado' ? '#FEE2E2' : origen.estado === 'observado' ? '#FEF3C7' : '#D1FAE5',
          color: origen.estado === 'cerrado' ? G.err : origen.estado === 'observado' ? '#92400E' : '#065F46' }}>
          {origen.estado === 'cerrado' ? '🔴 Cerrado' : origen.estado === 'observado' ? '⚠️ Observado' : '🟢 Activo'}
        </span>
      </div>
      <div style={{ padding: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
          <div style={{ background: G.goldLt, borderRadius: 10, padding: 12, border: '1px solid ' + G.border }}>
            <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Items en stock</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: G.gold, margin: '2px 0' }}>{totalItemsStock}<span style={{ fontSize: 10, color: G.muted }}>/{origen.cantidad || '∞'}</span></p>
            <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>{prods.length} productos • {totalItemsVendidos} vendidos</p>
          </div>
          {origen.es_granel && (
            <div style={{ gridColumn: '1 / -1', background: '#FFF8E7', borderRadius: 10, padding: 12, border: '1px solid #F5A623' }}>
              <p style={{ fontSize: 9, color: '#B45309', fontWeight: 700, margin: 0 }}>🌾 STOCK GRANEL DISPONIBLE</p>
              <p style={{ fontSize: 24, fontWeight: 900, color: '#F5A623', margin: '2px 0' }}>
                {origen.stock_granel ?? origen.cantidad ?? 0}
                <span style={{ fontSize: 12, color: '#B45309', marginLeft: 4 }}>{origen.unidad_base || 'unidades'}</span>
              </p>
              <p style={{ fontSize: 9, color: '#B45309', margin: 0 }}>
                de {origen.cantidad || 0} {origen.unidad_base || 'unidades'} totales
              </p>
            </div>
          )}
          <div style={{ background: G.goldLt, borderRadius: 10, padding: 12, border: '1px solid ' + G.border }}>
            <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Fecha</p>
            <p style={{ fontSize: 13, fontWeight: 700, color: G.text, margin: '2px 0' }}>{origen.fecha || '—'}</p>
            <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>{origen.observaciones || ''}</p>
          </div>
          <div style={{ background: '#1A1A1A', borderRadius: 10, padding: 12 }}>
            <p style={{ fontSize: 9, color: 'rgba(255,255,255,0.6)', margin: 0 }}>Inversión total</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: '#fff', margin: '2px 0' }}>S/{totalInv.toFixed(0)}</p>
            <p style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)', margin: 0 }}>stock S/{invStock.toFixed(0)} + vendido S/{invVendido.toFixed(0)}</p>
          </div>
          <div style={{ background: gananciaEsperada >= 0 ? G.ok : G.err, borderRadius: 10, padding: 12 }}>
            <p style={{ fontSize: 9, color: 'rgba(255,255,255,0.8)', margin: 0 }}>Ganancia total</p>
            <p style={{ fontSize: 20, fontWeight: 800, color: '#fff', margin: '2px 0' }}>{gananciaEsperada >= 0 ? '+' : ''}S/{gananciaEsperada.toFixed(0)}</p>
            <p style={{ fontSize: 9, color: 'rgba(255,255,255,0.8)', margin: 0 }}>{pctGan}% margen</p>
          </div>
        </div>
        {ventas.length > 0 && (
          <div style={{ background: '#F0FDF4', borderRadius: 10, padding: 12, marginBottom: 12, border: '1px solid #BBF7D0' }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: '#065F46', margin: '0 0 6px' }}>💰 Ventas realizadas</p>
            <div style={{ display: 'flex', gap: 12 }}>
              <div><p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Cobrado</p><p style={{ fontSize: 16, fontWeight: 800, color: G.ok, margin: 0 }}>S/{ventaReal.toFixed(0)}</p></div>
              <div><p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Ganancia real</p><p style={{ fontSize: 16, fontWeight: 800, color: G.ok, margin: 0 }}>+S/{gananciaReal.toFixed(0)}</p></div>
              <div><p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Pendiente</p><p style={{ fontSize: 16, fontWeight: 800, color: G.gold, margin: 0 }}>S/{ventaEsperada.toFixed(0)}</p></div>
            </div>
          </div>
        )}
        {(
          <div style={{ background: '#FFF8E7', border: '1px solid #F5A623', borderRadius: 10, padding: '12px 14px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <p style={{ fontSize: 12, fontWeight: 700, color: '#B45309', margin: 0 }}>🔄 Recalcular costos</p>
              <p style={{ fontSize: 10, color: '#B45309', margin: '2px 0 0' }}>Aplicar S/{origen.precio_costo_defecto} a todos los productos y ventas</p>
            </div>
            <button onClick={recalcularCostos} disabled={recalculando}
              style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: recalculando ? '#ccc' : '#F5A623', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              {recalculando ? '⏳...' : '🔄 Aplicar'}
            </button>
          </div>
        )}
        <p style={{ fontSize: 12, fontWeight: 700, color: G.text, margin: '0 0 8px' }}>Productos de este origen</p>
        {cargando ? (
          <div style={{ textAlign: 'center', padding: 30, color: G.muted }}>⏳ Cargando...</div>
        ) : prods.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 30, color: G.muted }}>Sin productos registrados</div>
        ) : prods.map(p => {
          const gan = p.precio_costo > 0 ? p.precio_venta - p.precio_costo : null
          const ganTotal = gan !== null ? gan * p.cantidad : null
          const pct = p.precio_costo > 0 ? ((gan / p.precio_costo) * 100).toFixed(0) : null
          return (
            <div key={p.id} style={{ background: '#fff', borderRadius: 10, padding: 10, marginBottom: 6, display: 'flex', gap: 10, border: '1px solid ' + G.border }}>
              {p.foto_url ? <img src={p.foto_url} alt="" style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} />
                : <div style={{ width: 52, height: 52, background: G.goldLt, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><span style={{ fontSize: 18, opacity: 0.3 }}>📦</span></div>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 9, background: G.goldSf, color: G.goldDk, padding: '1px 5px', borderRadius: 4, fontWeight: 600 }}>{p.codigo}</span>
                    <p style={{ fontSize: 11, fontWeight: 600, margin: '2px 0 0', lineHeight: 1.2 }}>{p.nombre}</p>
                    <p style={{ fontSize: 9, color: G.muted, margin: '1px 0 0' }}>Stock: {p.cantidad} • {p.categorias?.nombre || ''}</p>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 6 }}>
                    <p style={{ fontSize: 12, fontWeight: 800, color: G.gold, margin: 0 }}>S/{p.precio_venta}</p>
                    {p.precio_costo > 0 && <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>C: S/{p.precio_costo}</p>}
                  </div>
                </div>
                {gan !== null && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 4, alignItems: 'center' }}>
                    <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 4, fontWeight: 700, background: gan > 0 ? '#D1FAE5' : '#FEE2E2', color: gan > 0 ? '#065F46' : G.err }}>
                      {gan > 0 ? '▲' : '▼'} S/{gan.toFixed(1)} x unid ({pct}%)
                    </span>
                    {ganTotal !== null && p.cantidad > 0 && <span style={{ fontSize: 9, color: G.muted }}>Total: S/{ganTotal.toFixed(0)}</span>}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ═══ ORÍGENES ═══ */
export function OrigenesScr(P) {
  const { eid, lid, tit, oris, notify, loadAll, setScr, origenEdit, setOrigenEdit, retorno, setRetorno, consign } = P
  const [showAdd, setShowAdd] = useState(false)
  const [buscarOri, setBuscarOri] = useState('')
  const [filProvOri, setFilProvOri] = useState('')
  const [f, setF] = useState({ nombre: '', cantidad: '', precio_costo_defecto: '', precio_venta_defecto: '', fecha: '', observaciones: '', es_granel: false, unidad_base: 'kg', proveedor_id: '', whatsapp: '', pagado_proveedor: false })
  const [editId, setEditId] = useState(null)
  const [detalleOrigen, setDetalleOrigen] = useState(null)
  const [usados, setUsados] = useState({})
  const [proveedores, setProveedores] = useState([])
  const [provAnterior, setProvAnterior] = useState(null) // proveedor antes de editar
  const [afectadas, setAfectadas] = useState(null) // { origenId, nuevoProv, nuevoProvNombre, ventas: [] }
  const [afSel, setAfSel] = useState([]) // ventas seleccionadas para actualizar
  const [afDesde, setAfDesde] = useState('')
  const [afHasta, setAfHasta] = useState('')
  const [afTrabajando, setAfTrabajando] = useState(false)
  const formRef = useRef(null)
  const s = (k, v) => setF(p => ({ ...p, [k]: v }))
  const invCalc = parseFloat(f.cantidad || 0) * parseFloat(f.precio_costo_defecto || 0)
  // ── Subida masiva de orígenes por Excel ──
  const [bulk, setBulk] = useState(null) // { filas:[{nombre,cantidad,costo,venta}], proveedor_id:'' }
  const [bulkGuardando, setBulkGuardando] = useState(false)
  const fileRef = useRef(null)
  const leerExcel = async (file) => {
    try {
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'buffer' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
      // Detectar fila de encabezado (busca "nombre")
      let hi = rows.findIndex(r => r.some(c => String(c).toLowerCase().trim() === 'nombre'))
      if (hi < 0) hi = 0
      const head = rows[hi].map(c => String(c).toLowerCase().trim())
      const iN = head.indexOf('nombre')
      const iC = head.findIndex(c => c === 'cantidad' || c === 'cant')
      const iCo = head.findIndex(c => c === 'costo' || c === 'precio' || c === 'precio_costo')
      const iV = head.findIndex(c => c === 'precio_venta' || c === 'venta' || c === 'precio de venta')
      const filas = []
      for (let r = hi + 1; r < rows.length; r++) {
        const row = rows[r]
        const nombre = iN >= 0 ? String(row[iN] || '').trim() : ''
        if (!nombre) continue
        filas.push({
          nombre,
          cantidad: iC >= 0 ? (parseInt(row[iC]) || 0) : 0,
          costo: iCo >= 0 && row[iCo] !== '' ? parseFloat(row[iCo]) : '',
          venta: iV >= 0 && row[iV] !== '' ? parseFloat(row[iV]) : ''
        })
      }
      if (!filas.length) { notify('No se encontraron filas con nombre en el Excel', 'error'); return }
      setBulk({ filas, proveedor_id: '' })
    } catch (e) { notify('Error leyendo Excel: ' + e.message, 'error') }
    if (fileRef.current) fileRef.current.value = ''
  }
  const bulkSet = (i, k, v) => setBulk(b => ({ ...b, filas: b.filas.map((x, j) => j === i ? { ...x, [k]: v } : x) }))
  const bulkQuitar = (i) => setBulk(b => ({ ...b, filas: b.filas.filter((_, j) => j !== i) }))
  const guardarBulk = async () => {
    if (!bulk || !bulk.filas.length) return
    setBulkGuardando(true)
    try {
      const prov = bulk.proveedor_id !== '' ? parseInt(bulk.proveedor_id) : null
      const payload = bulk.filas.filter(x => x.nombre.trim()).map(x => ({
        empresa_id: eid, linea_id: lid, nombre: x.nombre.trim(),
        cantidad: parseInt(x.cantidad) || 0,
        precio_costo_defecto: x.costo !== '' ? parseFloat(x.costo) : null,
        precio_venta_defecto: x.venta !== '' ? parseFloat(x.venta) : null,
        proveedor_id: prov, estado: 'activo'
      }))
      if (!payload.length) { notify('Nada que guardar', 'error'); setBulkGuardando(false); return }
      const { error } = await supabase.from('origenes').insert(payload)
      if (error) throw error
      notify(`✅ ${payload.length} orígenes creados`)
      setBulk(null); await loadAll()
    } catch (e) { notify('Error guardando: ' + e.message, 'error') }
    setBulkGuardando(false)
  }

  useEffect(() => {
    const cargarUsados = async () => {
      if (!oris.length) return
      const { data } = await supabase.from('productos').select('origen_id').eq('empresa_id', eid).eq('activo', true).in('origen_id', oris.map(o => o.id))
      if (data) { const c = {}; data.forEach(p => { c[p.origen_id] = (c[p.origen_id] || 0) + 1 }); setUsados(c) }
    }
    cargarUsados()
  }, [oris])

  useEffect(() => {
    const cargarProv = async () => {
      // El tercero ve solo SUS proveedores; la dueña ve todos.
      let q = supabase.from('proveedores').select('*').eq('empresa_id', eid).eq('activo', true)
      if (consign?.tercero_id) q = q.eq('tercero_id', consign.tercero_id)
      const { data } = await q.order('nombre')
      if (data) setProveedores(data)
    }
    if (eid) cargarProv()
  }, [eid])

  // Crear un proveedor nuevo sin salir del formulario de origen
  const nuevoProveedorInline = async () => {
    const nombre = prompt('Nombre del nuevo proveedor:')
    if (!nombre || !nombre.trim()) return
    const norm = nombre.trim().toLowerCase()
    const existe = proveedores.find(p => (p.nombre || '').trim().toLowerCase() === norm)
    if (existe) { s('proveedor_id', String(existe.id)); notify('Ese proveedor ya existía, lo seleccioné'); return }
    // Grabar el tercero del usuario logueado (su propio proveedor)
    let tercero_id = consign?.tercero_id || null
    if (consign && !tercero_id) { const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle(); tercero_id = t?.id || null }
    const { data: np, error } = await supabase.from('proveedores').insert({ empresa_id: eid, nombre: nombre.trim(), activo: true, tercero_id }).select().single()
    if (error) { notify('Error: ' + error.message, 'error'); return }
    let q2 = supabase.from('proveedores').select('*').eq('empresa_id', eid).eq('activo', true)
    if (consign?.tercero_id) q2 = q2.eq('tercero_id', consign.tercero_id)
    const { data } = await q2.order('nombre')
    if (data) setProveedores(data)
    s('proveedor_id', String(np.id))
    notify('✅ Proveedor creado y seleccionado')
  }

  useEffect(() => {
    if (origenEdit) {
      editar(origenEdit)
      if (setOrigenEdit) setOrigenEdit(null)
    }
  }, [origenEdit])

  const guardar = async () => {
    if (!f.nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    // Pedir proveedor: si no se eligió, advertir (no bloquear, por si es un
    // origen de consignación que no lleva proveedor externo).
    if (f.proveedor_id === '') {
      if (!window.confirm('⚠️ Este origen no tiene PROVEEDOR asignado.\n\nSin proveedor, sus ventas NO saldrán en el Excel de pago a proveedores.\n\n¿Guardar igual sin proveedor?')) return
    }
    const data = { empresa_id: eid, linea_id: lid, nombre: f.nombre.trim(), cantidad: parseInt(f.cantidad) || 0, precio_costo_defecto: f.precio_costo_defecto !== '' ? parseFloat(f.precio_costo_defecto) : null, precio_venta_defecto: f.precio_venta_defecto !== '' ? parseFloat(f.precio_venta_defecto) : null, fecha: f.fecha || null, observaciones: f.observaciones || null, es_granel: f.es_granel, unidad_base: f.es_granel ? (f.unidad_base || 'kg') : null, stock_granel: f.es_granel ? (parseFloat(f.cantidad) || 0) : null, proveedor_id: f.proveedor_id !== '' ? parseInt(f.proveedor_id) : null, whatsapp: f.whatsapp?.trim() || null }
    data.pagado_proveedor = !!f.pagado_proveedor
    const nuevoProv = f.proveedor_id !== '' ? parseInt(f.proveedor_id) : null
    const idEditado = editId
    const cambioProv = editId && (provAnterior ?? null) !== (nuevoProv ?? null)
    if (editId) { const upd = { ...data }; if (f.linea_id) upd.linea_id = f.linea_id; await supabase.from('origenes').update(upd).eq('id', editId); notify('Actualizado') }
    else { await supabase.from('origenes').insert({ ...data, estado: 'activo' }); notify('Agregado') }
    // "Ya pagué todo al proveedor": sus ventas que figuraban como pendientes pasan a pagadas
    if (idEditado && data.pagado_proveedor) {
      const { data: pend } = await supabase.from('ventas').update({ costo_devuelto: true }).eq('empresa_id', eid).eq('origen_id', idEditado).eq('costo_devuelto', false).select('id')
      if (pend && pend.length) notify(`✅ ${pend.length} venta(s) de este origen quedaron como pagadas al proveedor`)
    }
    setShowAdd(false); setEditId(null); setF({ nombre: '', cantidad: '', precio_costo_defecto: '', precio_venta_defecto: '', fecha: '', observaciones: '', es_granel: false, unidad_base: 'kg', proveedor_id: '', pagado_proveedor: false }); await loadAll()

    if (cambioProv) {
      const { data: vtas } = await supabase.from('ventas')
        .select('id,nombre_producto,codigo_producto,cantidad,total,created_at,proveedor_id')
        .eq('empresa_id', eid).eq('origen_id', idEditado)
        .order('created_at', { ascending: false })
      if (vtas && vtas.length) {
        const nombreProv = nuevoProv ? (proveedores.find(p => p.id === nuevoProv)?.nombre || '') : 'Sin proveedor'
        setAfectadas({ origenId: idEditado, nuevoProv, nuevoProvNombre: nombreProv, ventas: vtas })
        setAfSel(vtas.map(v => v.id)); setAfDesde(''); setAfHasta('')
        return
      }
    }
    if (retorno === 'reporteOrigenes') { if (setRetorno) setRetorno(null); setScr('reporteOrigenes') }
  }

  const afVisibles = afectadas ? afectadas.ventas.filter(v => {
    if (afDesde && new Date(v.created_at) < new Date(afDesde)) return false
    if (afHasta && new Date(v.created_at) > new Date(afHasta + 'T23:59:59')) return false
    return true
  }) : []
  const toggleAf = (id) => setAfSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])

  const aplicarAfectadas = async () => {
    if (!afSel.length) { notify('No seleccionaste ninguna venta', 'error'); return }
    setAfTrabajando(true)
    try {
      await supabase.from('ventas').update({ proveedor_id: afectadas.nuevoProv }).in('id', afSel)
      notify(`✅ ${afSel.length} ventas actualizadas a ${afectadas.nuevoProvNombre}`)
      setAfectadas(null); setAfSel([]); await loadAll()
      if (retorno === 'reporteOrigenes') { if (setRetorno) setRetorno(null); setScr('reporteOrigenes') }
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setAfTrabajando(false)
  }
  const cerrarAfectadas = () => {
    setAfectadas(null); setAfSel([])
    if (retorno === 'reporteOrigenes') { if (setRetorno) setRetorno(null); setScr('reporteOrigenes') }
  }

  const editar = o => {
    setEditId(o.id); setProvAnterior(o.proveedor_id ?? null); setF({ nombre: o.nombre || '', cantidad: String(o.cantidad || ''), precio_costo_defecto: o.precio_costo_defecto != null ? String(o.precio_costo_defecto) : '', precio_venta_defecto: o.precio_venta_defecto != null ? String(o.precio_venta_defecto) : '', fecha: o.fecha || '', observaciones: o.observaciones || '', es_granel: o.es_granel || false, unidad_base: o.unidad_base || 'kg', proveedor_id: o.proveedor_id != null ? String(o.proveedor_id) : '', linea_id: o.linea_id || null, whatsapp: o.whatsapp || '', es_consignante: o.es_consignante || false, pagado_proveedor: !!o.pagado_proveedor })
    setShowAdd(true)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const eliminar = async id => { if (!confirm('¿Eliminar?')) return; await supabase.from('origenes').update({ activo: false }).eq('id', id); notify('Eliminado'); await loadAll() }
  const toggleRevisado = async (o) => {
    const nuevo = !(o.revisado === true)
    const { error } = await supabase.from('origenes').update({ revisado: nuevo }).eq('id', o.id)
    if (error) { notify('No se pudo actualizar: ' + error.message, 'error'); return }
    notify(nuevo ? '✅ Marcado como revisado' : 'Marcado como no revisado'); await loadAll()
  }
  // Filtros
  const orisF = oris.filter(o => {
    if (buscarOri && !((o.nombre || '').toLowerCase().includes(buscarOri.toLowerCase()))) return false
    if (filProvOri === 'sin' && o.proveedor_id) return false
    if (filProvOri !== '' && filProvOri !== 'sin' && String(o.proveedor_id) !== String(filProvOri)) return false
    return true
  })
  const totalInv = orisF.reduce((s, o) => s + (o.cantidad || 0) * (o.precio_costo_defecto || 0), 0)
  const totalItems = orisF.reduce((s, o) => s + (o.cantidad || 0), 0)
  const totalVenta = orisF.reduce((s, o) => s + (o.cantidad || 0) * (o.precio_venta_defecto || 0), 0)

  if (detalleOrigen) return <OrigenDetalle origen={detalleOrigen} eid={eid} onClose={() => setDetalleOrigen(null)} />

  return (
    <div>
      <Hdr tit={tit} sec="📋 Orígenes" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <div style={{ flex: 1, background: G.gold, borderRadius: 10, padding: 12, textAlign: 'center' }}>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 9, margin: 0 }}>Inversión Total</p>
            <p style={{ color: '#fff', fontSize: 20, fontWeight: 800, margin: 0 }}>S/{totalInv.toFixed(0)}</p>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 9, margin: 0 }}>{totalItems} items</p>
          </div>
          <div style={{ flex: 1, background: G.goldDk, borderRadius: 10, padding: 12, textAlign: 'center' }}>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 9, margin: 0 }}>Venta Esperada</p>
            <p style={{ color: '#fff', fontSize: 20, fontWeight: 800, margin: 0 }}>S/{totalVenta.toFixed(0)}</p>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 9, margin: 0 }}>+S/{(totalVenta - totalInv).toFixed(0)} ganancia</p>
          </div>
        </div>
        <button onClick={() => { setShowAdd(!showAdd); setEditId(null); setF({ nombre: '', cantidad: '', precio_costo_defecto: '', precio_venta_defecto: '', fecha: '', observaciones: '', es_granel: false, unidad_base: 'kg', proveedor_id: '' }); if (!showAdd) setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }}
          style={{ width: '100%', padding: 12, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', color: G.gold, fontWeight: 700, fontSize: 13, marginBottom: 12 }}>
          ➕ Nuevo origen
        </button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={e => { if (e.target.files[0]) leerExcel(e.target.files[0]) }} />
        <button onClick={() => fileRef.current?.click()}
          style={{ width: '100%', padding: 12, borderRadius: 8, border: '2px dashed ' + G.goldDk, background: '#fff', cursor: 'pointer', color: G.goldDk, fontWeight: 700, fontSize: 13, marginBottom: 12 }}>
          📤 Subir orígenes desde Excel
        </button>
        {bulk && (
          <Crd title={`Vista previa — ${bulk.filas.length} orígenes a crear`}>
            <label style={{ fontSize: 11, color: G.muted }}>Proveedor (se aplica a todos)</label>
            <select value={bulk.proveedor_id} onChange={e => setBulk(b => ({ ...b, proveedor_id: e.target.value }))} style={iS(G)}>
              <option value="">Sin proveedor</option>
              {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <div style={{ fontSize: 10, color: G.muted, margin: '2px 0 8px' }}>Línea actual: <b>{tit}</b> · Puedes editar costo y precio de venta antes de guardar.</div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead><tr style={{ background: G.goldLt }}>
                  <th style={{ textAlign: 'left', padding: 6 }}>Nombre</th>
                  <th style={{ width: 55, padding: 6 }}>Cant.</th>
                  <th style={{ width: 70, padding: 6 }}>Costo</th>
                  <th style={{ width: 70, padding: 6 }}>Venta</th>
                  <th style={{ width: 30 }}></th>
                </tr></thead>
                <tbody>
                  {bulk.filas.map((x, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid #eee' }}>
                      <td style={{ padding: 4 }}><input value={x.nombre} onChange={e => bulkSet(i, 'nombre', e.target.value)} style={{ ...iS(G), margin: 0, padding: 6 }} /></td>
                      <td style={{ padding: 4 }}><input value={x.cantidad} onChange={e => bulkSet(i, 'cantidad', e.target.value)} type="number" style={{ ...iS(G), margin: 0, padding: 6, textAlign: 'center' }} /></td>
                      <td style={{ padding: 4 }}><input value={x.costo} onChange={e => bulkSet(i, 'costo', e.target.value)} type="number" placeholder="—" style={{ ...iS(G), margin: 0, padding: 6, textAlign: 'center' }} /></td>
                      <td style={{ padding: 4 }}><input value={x.venta} onChange={e => bulkSet(i, 'venta', e.target.value)} type="number" placeholder="—" style={{ ...iS(G), margin: 0, padding: 6, textAlign: 'center' }} /></td>
                      <td style={{ textAlign: 'center' }}><button onClick={() => bulkQuitar(i)} style={{ background: 'none', border: 'none', color: '#c00', cursor: 'pointer', fontSize: 16 }}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button onClick={() => setBulk(null)} disabled={bulkGuardando} style={{ flex: 1, padding: 12, borderRadius: 8, border: '1px solid #ccc', background: '#fff', cursor: 'pointer', fontWeight: 700 }}>Cancelar</button>
              <button onClick={guardarBulk} disabled={bulkGuardando} style={{ flex: 2, padding: 12, borderRadius: 8, border: 'none', background: G.gold, color: '#fff', cursor: 'pointer', fontWeight: 700 }}>{bulkGuardando ? 'Guardando…' : `✅ Crear ${bulk.filas.length} orígenes`}</button>
            </div>
          </Crd>
        )}
        {showAdd && (
          <div ref={formRef}>
            <Crd title={editId ? 'Editar origen' : 'Nuevo origen'}>
              <label style={{ fontSize: 11, color: G.muted }}>Nombre *</label>
              <input value={f.nombre} onChange={e => s('nombre', e.target.value)} placeholder="Fardo 1 Mujeres" style={iS(G)} />
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Cantidad items <span style={{ fontWeight: 400 }}>(opcional)</span></label><input value={f.cantidad} onChange={e => s('cantidad', e.target.value)} type="number" placeholder="100" style={iS(G)} /></div>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio Costo (S/)</label><input value={f.precio_costo_defecto} onChange={e => s('precio_costo_defecto', e.target.value)} type="number" placeholder="5" style={iS(G)} /></div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio Venta (S/)</label><input value={f.precio_venta_defecto} onChange={e => s('precio_venta_defecto', e.target.value)} type="number" placeholder="15" style={iS(G)} /></div>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Fecha</label><input value={f.fecha} onChange={e => s('fecha', e.target.value)} type="date" style={iS(G)} /></div>
              </div>
              <label style={{ fontSize: 11, color: G.muted, display: 'flex', alignItems: 'center', gap: 8 }}>
                Proveedor
                <button type="button" onClick={nuevoProveedorInline}
                  style={{ fontSize: 11, color: G.gold, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, padding: 0 }}>+ Nuevo</button>
              </label>
              <select value={f.proveedor_id} onChange={e => s('proveedor_id', e.target.value)} style={iS(G)}>
                <option value="">— Sin proveedor —</option>
                {proveedores.map(pv => <option key={pv.id} value={pv.id}>{pv.nombre}</option>)}
              </select>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: G.text, padding: '10px 12px', background: f.pagado_proveedor ? '#E8FBEF' : G.goldLt, borderRadius: 8, marginBottom: 8, border: f.pagado_proveedor ? '1px solid #25D366' : '1px solid transparent' }}>
                <input type="checkbox" checked={!!f.pagado_proveedor} onChange={e => s('pagado_proveedor', e.target.checked)} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                <div><b>✅ Ya pagué todo al proveedor</b><div style={{ fontSize: 11, color: G.muted }}>Sus ventas no quedan como "falta devolver" al proveedor</div></div>
              </label>
              {invCalc > 0 && (<div style={{ background: G.goldLt, borderRadius: 8, padding: 10, marginBottom: 8, textAlign: 'center' }}><p style={{ fontSize: 10, color: G.muted, margin: 0 }}>Inversión calculada</p><p style={{ fontSize: 18, fontWeight: 800, color: G.gold, margin: 0 }}>S/ {invCalc.toFixed(2)}</p><p style={{ fontSize: 9, color: G.muted, margin: 0 }}>{f.cantidad} items × S/{f.precio_costo_defecto}</p></div>)}
              <label style={{ fontSize: 11, color: G.muted }}>Observaciones</label>
              <textarea value={f.observaciones} onChange={e => s('observaciones', e.target.value)} rows={2} style={{ ...iS(G), resize: 'vertical' }} />
              {/* WhatsApp del consignante — a donde van las consultas de sus productos en la web */}
              {f.es_consignante && <div style={{ background: '#E8FBEF', border: '1px solid #25D366', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
                <label style={{ fontSize: 11, color: '#1a8c4a', fontWeight: 700 }}>📲 WhatsApp del consignante (para consultas en la web)</label>
                <input value={f.whatsapp} onChange={e => s('whatsapp', e.target.value)} type="tel" placeholder="Ej: 900244459"
                  style={{ ...iS(G), marginTop: 4 }} />
              </div>}
              {/* Control Granel */}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: G.text, padding: '10px 12px', background: f.es_granel ? '#FFF8E7' : G.goldLt, borderRadius: 8, marginBottom: 8, border: f.es_granel ? '1px solid #F5A623' : '1px solid ' + G.border }}>
                <input type="checkbox" checked={f.es_granel} onChange={e => s('es_granel', e.target.checked)} style={{ width: 16, height: 16, accentColor: '#F5A623', cursor: 'pointer' }} />
                <div>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>🌾 Control Granel</p>
                  <p style={{ margin: 0, fontSize: 10, color: G.muted }}>El stock se descuenta por unidad base (kg, litros, etc.)</p>
                </div>
              </label>
              {f.es_granel && (
                <div style={{ background: '#FFF8E7', borderRadius: 8, padding: '10px 12px', marginBottom: 8, border: '1px solid #F5A623' }}>
                  <label style={{ fontSize: 11, color: '#B45309', fontWeight: 700 }}>UNIDAD BASE</label>
                  <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    {['kg', 'g', 'litros', 'ml', 'metros', 'unidades'].map(u => (
                      <button key={u} onClick={() => s('unidad_base', u)}
                        style={{ padding: '6px 12px', borderRadius: 16, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, background: f.unidad_base === u ? '#F5A623' : '#fff', color: f.unidad_base === u ? '#fff' : '#B45309' }}>
                        {u}
                      </button>
                    ))}
                  </div>
                  <p style={{ fontSize: 10, color: '#B45309', margin: '8px 0 0' }}>
                    El campo "Cantidad" arriba indica el stock total en {f.unidad_base}
                  </p>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setShowAdd(false); setEditId(null) }} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
                <button onClick={guardar} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{editId ? 'Actualizar' : 'Guardar'}</button>
              </div>
            </Crd>
          </div>
        )}
        {/* Buscador + filtro por proveedor */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          <input value={buscarOri} onChange={e => setBuscarOri(e.target.value)} placeholder="🔍 Buscar origen..." style={{ flex: 2, minWidth: 140, padding: '9px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} />
          <select value={filProvOri} onChange={e => setFilProvOri(e.target.value)} style={{ flex: 1, minWidth: 130, padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', boxSizing: 'border-box' }}>
            <option value="">Todos los proveedores</option>
            {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            <option value="sin">Sin proveedor</option>
          </select>
          {(buscarOri || filProvOri) && <button onClick={() => { setBuscarOri(''); setFilProvOri('') }} style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid ' + G.border, background: '#fff', color: G.muted, fontSize: 12, cursor: 'pointer' }}>✕ Limpiar</button>}
        </div>
        {(buscarOri || filProvOri) && <p style={{ fontSize: 11, color: G.muted, margin: '0 0 8px' }}>{orisF.length} de {oris.length} orígenes</p>}
        {orisF.length === 0 && <p style={{ textAlign: 'center', color: G.muted, fontSize: 13, padding: 20 }}>No hay orígenes con ese filtro</p>}
        {orisF.map(o => {
          const usadosCount = usados[o.id] || 0
          const pct = o.cantidad > 0 ? usadosCount / o.cantidad : null
          return (
            <div key={o.id} style={{ background: '#fff', borderRadius: 10, marginBottom: 6, border: '1px solid ' + G.border, overflow: 'hidden' }}>
              {o.cantidad > 0 && (<div style={{ height: 3, background: '#eee' }}><div style={{ height: '100%', width: Math.min(pct * 100, 100) + '%', background: pct >= 1 ? G.err : pct >= 0.8 ? G.warn : G.ok, transition: 'width 0.3s' }} /></div>)}
              <div style={{ padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                  <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => setDetalleOrigen(o)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{o.nombre}</p>
                      <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 4, fontWeight: 700, background: o.estado === 'cerrado' ? '#FEE2E2' : o.estado === 'observado' ? '#FEF3C7' : '#D1FAE5', color: o.estado === 'cerrado' ? G.err : o.estado === 'observado' ? '#92400E' : '#065F46' }}>
                        {o.estado === 'cerrado' ? '🔴 Cerrado' : o.estado === 'observado' ? '⚠️ Observado' : '🟢 Activo'}
                      </span>
                      {o.es_granel && <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 4, fontWeight: 700, background: '#FFF8E7', color: '#B45309' }}>🌾 Granel · {o.stock_granel ?? o.cantidad ?? 0}{o.unidad_base}</span>}
                    </div>
                    <p style={{ fontSize: 10, color: G.muted, margin: '3px 0 1px' }}>
                      {o.cantidad > 0 ? <span style={{ fontWeight: 600, color: pct >= 1 ? G.err : pct >= 0.8 ? G.warn : G.text }}>{usadosCount}/{o.cantidad} usados</span> : <span>{usadosCount} registrados</span>}
                      {o.precio_costo_defecto ? ' • C: S/' + o.precio_costo_defecto : ''}{o.precio_venta_defecto ? ' V: S/' + o.precio_venta_defecto : ''}{o.cantidad && o.precio_costo_defecto ? ' • Inv: S/' + (o.cantidad * o.precio_costo_defecto).toFixed(0) : ''}{o.fecha ? ' • ' + o.fecha : ''}
                    </p>
                    {o.proveedor_id
                      ? <p style={{ fontSize: 9, color: G.gold, margin: '1px 0 0', fontWeight: 700 }}>🏷️ {proveedores.find(pv => pv.id === o.proveedor_id)?.nombre || ''}</p>
                      : <p style={{ fontSize: 9, color: G.err, margin: '1px 0 0', fontWeight: 800 }}>⚠ Sin proveedor</p>}
                    {o.observaciones && <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>{o.observaciones}</p>}
                    <p style={{ fontSize: 9, color: G.gold, margin: '2px 0 0' }}>👆 Toca para ver detalle</p>
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginLeft: 8, alignItems: 'center' }}>
                    <button onClick={() => toggleRevisado(o)} title={o.revisado ? 'Revisado' : 'No revisado'}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, border: '1px solid ' + (o.revisado ? G.ok : G.border), background: o.revisado ? '#D1FAE5' : '#fff', color: o.revisado ? '#065F46' : G.muted, borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10, fontWeight: 700 }}>
                      {o.revisado ? '✓ Revisado' : '○ Revisar'}
                    </button>
                    <button onClick={() => editar(o)} style={{ background: G.goldSf, color: G.goldDk, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>Editar</button>
                    <button onClick={() => eliminar(o.id)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>🗑</button>
                  </div>
                </div>
              </div>
            </div>
          )
        })}

        {/* Modal: ventas históricas afectadas por cambio de proveedor */}
        {afectadas && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
            <div style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 440, maxHeight: '92vh', overflow: 'auto' }}>
              <div style={{ background: G.gold, padding: '12px 16px', position: 'sticky', top: 0 }}>
                <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>⚠️ Ventas históricas afectadas</p>
                <p style={{ color: 'rgba(255,255,255,0.9)', fontSize: 11, margin: '2px 0 0' }}>Cambiaste el proveedor a <b>{afectadas.nuevoProvNombre}</b>. ¿Actualizar también estas ventas pasadas?</p>
              </div>
              <div style={{ padding: 16 }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: G.muted }}>Rango:</span>
                  <input type="date" value={afDesde} onChange={e => setAfDesde(e.target.value)} style={{ flex: 1, minWidth: 110, padding: '6px 8px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12 }} />
                  <span style={{ fontSize: 11, color: G.muted }}>a</span>
                  <input type="date" value={afHasta} onChange={e => setAfHasta(e.target.value)} style={{ flex: 1, minWidth: 110, padding: '6px 8px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12 }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ fontSize: 12, color: G.muted }}>{afVisibles.length} ventas • {afSel.length} seleccionadas</span>
                  <span style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => setAfSel(afVisibles.map(v => v.id))} style={{ background: 'none', border: 'none', color: G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Todas</button>
                    <button onClick={() => setAfSel([])} style={{ background: 'none', border: 'none', color: G.err, fontSize: 12, cursor: 'pointer' }}>Ninguna</button>
                  </span>
                </div>
                <div style={{ maxHeight: 320, overflow: 'auto', marginBottom: 12 }}>
                  {afVisibles.map(v => (
                    <div key={v.id} onClick={() => toggleAf(v.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 8, borderRadius: 8, marginBottom: 4, border: '1px solid ' + (afSel.includes(v.id) ? G.gold : G.border), background: afSel.includes(v.id) ? G.goldLt : '#fff', cursor: 'pointer' }}>
                      <div style={{ width: 22, height: 22, borderRadius: 11, flexShrink: 0, background: afSel.includes(v.id) ? G.gold : '#eee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 12, fontWeight: 800 }}>{afSel.includes(v.id) ? '✓' : ''}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ fontSize: 12, fontWeight: 600, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.nombre_producto}</p>
                        <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{v.codigo_producto} • {v.cantidad} und • {new Date(v.created_at).toLocaleDateString('es-PE')}</p>
                      </div>
                      <span style={{ fontSize: 13, fontWeight: 800, color: G.gold, flexShrink: 0 }}>S/{v.total.toFixed(0)}</span>
                    </div>
                  ))}
                </div>
                <button onClick={aplicarAfectadas} disabled={afTrabajando} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>{afTrabajando ? '⏳ Actualizando...' : `Actualizar ${afSel.length} ventas a ${afectadas.nuevoProvNombre}`}</button>
                <button onClick={cerrarAfectadas} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>No actualizar (dejar como estaban)</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ═══ CATEGORÍAS ═══ */
export function CatsScr(P) {
  const { eid, lid, tit, cats, listaTallas, notify, loadAll, setScr } = P
  const [showAdd, setShowAdd] = useState(false)
  const [editCat, setEditCat] = useState(null)
  const [nombre, setNombre] = useState('')
  const [tallasStr, setTallasStr] = useState('')
  const [listaSelId, setListaSelId] = useState('')
  const formRef = useRef(null)

  const listasDisp = listaTallas?.filter(l => l.activo !== false) || []

  const abrir = c => {
    if (c) {
      setEditCat(c); setNombre(c.nombre)
      const t = c.tallas; const arr = !t ? [] : Array.isArray(t) ? t : []
      setTallasStr(arr.join(', ')); setListaSelId('')
    } else { setEditCat(null); setNombre(''); setTallasStr(''); setListaSelId('') }
    setShowAdd(true)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const onListaChange = (id) => {
    setListaSelId(id)
    if (id) {
      const lista = listasDisp.find(l => l.id === parseInt(id))
      if (lista) setTallasStr(lista.tallas.join(', '))
    }
  }

  const guardar = async () => {
    if (!nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    const tallas = tallasStr ? tallasStr.split(',').map(t => t.trim()).filter(Boolean) : []
    if (editCat) {
      const otra = await buscarCategoria(eid, editCat.linea_id || lid, nombre, editCat.id)
      if (otra) { notify(`Ya existe la categoría "${otra.nombre}"`, 'error'); return }
      const { error } = await supabase.from('categorias').update({ nombre: nombre.trim(), tallas }).eq('id', editCat.id); if (error) { notify(esRepetido(error) ? 'Esa categoría ya existe' : 'Error: ' + error.message, 'error'); return }; notify('Actualizado')
    } else {
      const ya = await categoriaExistente(eid, lid, nombre)
      if (ya) { notify(ya.reactivada ? `"${ya.nombre}" estaba eliminada: se volvió a activar` : `La categoría "${ya.nombre}" ya existe`, ya.reactivada ? undefined : 'error'); if (!ya.reactivada) return }
      else { const { error } = await supabase.from('categorias').insert({ empresa_id: eid, linea_id: lid, nombre: nombre.trim(), tallas, atributos: [] }); if (error) { notify(esRepetido(error) ? 'Esa categoría ya existe' : 'Error: ' + error.message, 'error'); return }; notify('Agregado') }
    }
    setShowAdd(false); setEditCat(null); await loadAll()
  }

  const eliminar = async c => { if (!confirm('¿Eliminar ' + c.nombre + '?')) return; await supabase.from('categorias').update({ activo: false }).eq('id', c.id); notify('Eliminado'); await loadAll() }

  return (
    <div>
      <Hdr tit={tit} sec="🏷️ Categorías" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <button onClick={() => abrir(null)} style={{ width: '100%', padding: 12, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', color: G.gold, fontWeight: 700, fontSize: 13, marginBottom: 12 }}>➕ Nueva categoría</button>
        {showAdd && (
          <div ref={formRef}>
            <Crd title={editCat ? 'Editar categoría' : 'Nueva categoría'}>
              <label style={{ fontSize: 11, color: G.muted }}>Nombre *</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Blusas" style={iS(G)} />

              <label style={{ fontSize: 11, color: G.muted }}>Seleccionar lista de tallas</label>
              <select value={listaSelId} onChange={e => onListaChange(e.target.value)} style={{ ...iS(G) }}>
                <option value="">— Elegir lista predefinida —</option>
                {listasDisp.map(l => <option key={l.id} value={l.id}>{l.nombre} ({l.tallas?.join(', ')})</option>)}
              </select>

              <label style={{ fontSize: 11, color: G.muted }}>O escribe tallas personalizadas</label>
              <input value={tallasStr} onChange={e => { setTallasStr(e.target.value); setListaSelId('') }} placeholder="XS, S, M, L, XL, XXL" style={iS(G)} />
              <p style={{ fontSize: 9, color: G.muted, margin: '-4px 0 8px' }}>Dejar vacío si no aplica.</p>
              {tallasStr && (<div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>{tallasStr.split(',').map((t, i) => t.trim() && <span key={i} style={{ padding: '3px 8px', borderRadius: 6, background: G.goldSf, color: G.goldDk, fontSize: 11, fontWeight: 600 }}>{t.trim()}</span>)}</div>)}

              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setShowAdd(false); setEditCat(null) }} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
                <button onClick={guardar} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Guardar</button>
              </div>
            </Crd>
          </div>
        )}
        {cats.map(c => (
          <div key={c.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: '1px solid ' + G.border }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
              <div><p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{c.nombre}</p><p style={{ fontSize: 10, color: G.muted, margin: '2px 0' }}>{c.tallas?.length ? 'Tallas: ' + c.tallas.join(', ') : 'Sin tallas'}</p></div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button onClick={() => abrir(c)} style={{ background: G.goldSf, color: G.goldDk, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>Editar</button>
                <button onClick={() => eliminar(c)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>🗑</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══ MANTENIMIENTO GENÉRICO ═══ */
export function MantScr(P) {
  const { tipo, data, eid, lid, tit, notify, loadAll, setScr } = P
  const [nuevo, setNuevo] = useState('')
  const [eId, setEId] = useState(null)
  const [eVal, setEVal] = useState('')
  const [eOrigenNombre, setEOrigenNombre] = useState(false)
  const formRef = useRef(null)
  const tits = { lineas: '📏 Líneas', categorias: '🏷️ Categorías', colores: '🎨 Colores' }

  const agregar = async () => {
    if (!nuevo.trim()) return
    if (tipo === 'colores') {
      const r = await asegurarColor(eid, nuevo)
      if (r.error) { notify('Error: ' + r.error, 'error'); return }
      setNuevo(''); notify(r.existia ? `Ya existe: "${r.nombre}"` : 'Agregado'); await loadAll(); return
    }
    if (tipo === 'categorias') {
      const ya = await categoriaExistente(eid, lid, nuevo)
      if (ya) { setNuevo(''); notify(ya.reactivada ? `"${ya.nombre}" estaba eliminada: se volvió a activar` : `Ya existe: "${ya.nombre}"`); await loadAll(); return }
    }
    const row = { empresa_id: eid, nombre: nuevo.trim() }
    if (tipo === 'categorias') { row.linea_id = lid; row.tallas = []; row.atributos = [] }
    const { error } = await supabase.from(tipo).insert(row)
    if (error) { notify(esRepetido(error) ? 'Ya existe' : 'Error: ' + error.message, 'error'); return }
    setNuevo(''); notify('Agregado'); await loadAll()
  }

  const abrirEditar = (it) => {
    setEId(it.id); setEVal(it.nombre)
    if (tipo === 'lineas') setEOrigenNombre(it.incluir_origen_nombre || false)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }

  const actualizar = async id => {
    if (!eVal.trim()) return
    if (tipo === 'colores') {
      const otro = await colorDuplicado(eid, eVal, id)
      if (otro) { notify(`Ya existe el color "${otro.nombre}"`, 'error'); return }
    }
    if (tipo === 'categorias') {
      const actual = (data || []).find(x => x.id === id)
      const otra = await buscarCategoria(eid, actual?.linea_id || lid, eVal, id)
      if (otra) { notify(`Ya existe la categoría "${otra.nombre}"`, 'error'); return }
    }
    const upd = { nombre: eVal.trim() }
    if (tipo === 'lineas') upd.incluir_origen_nombre = eOrigenNombre
    await supabase.from(tipo).update(upd).eq('id', id)
    setEId(null); notify('Actualizado'); await loadAll()
  }
  const eliminar = async id => { if (!confirm('¿Eliminar?')) return; await supabase.from(tipo).update({ activo: false }).eq('id', id); notify('Eliminado'); await loadAll() }
  // Línea por defecto: sale primero en el catálogo y la app abre en ella. Una sola por tienda.
  const marcarDefecto = async (it) => {
    const { error: e1 } = await supabase.from('lineas').update({ por_defecto: false }).eq('empresa_id', eid).neq('id', it.id)
    const { error: e2 } = await supabase.from('lineas').update({ por_defecto: true }).eq('id', it.id)
    if (e1 || e2) { notify('Error: ' + (e1 || e2).message, 'error'); return }
    notify('⭐ ' + it.nombre + ' es la línea por defecto'); await loadAll()
  }

  return (
    <div>
      <Hdr tit={tit} sec={tits[tipo] || tipo} onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <input value={nuevo} onChange={e => setNuevo(e.target.value)} placeholder="Nuevo..." onKeyDown={e => e.key === 'Enter' && agregar()} style={{ flex: 1, ...iS(G), marginBottom: 0 }} />
          <button onClick={agregar} disabled={!nuevo.trim()} style={{ padding: '10px 16px', borderRadius: 8, border: 'none', background: nuevo.trim() ? G.gold : '#ccc', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>➕</button>
        </div>
        {data.map(it => (
          <div key={it.id} ref={eId === it.id ? formRef : null} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: `1px solid ${eId === it.id ? G.gold : G.border}` }}>
            {eId === it.id ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input value={eVal} onChange={e => setEVal(e.target.value)} onKeyDown={e => e.key === 'Enter' && actualizar(it.id)} style={{ flex: 1, ...iS(G), marginBottom: 0 }} autoFocus />
                  <button onClick={() => actualizar(it.id)} style={{ background: G.ok, color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontSize: 11 }}>✓</button>
                  <button onClick={() => setEId(null)} style={{ background: G.muted, color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontSize: 11 }}>✕</button>
                </div>
                {tipo === 'lineas' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: G.text, padding: '6px 8px', background: G.goldLt, borderRadius: 8 }}>
                    <input type="checkbox" checked={eOrigenNombre} onChange={e => setEOrigenNombre(e.target.checked)}
                      style={{ width: 16, height: 16, accentColor: G.gold, cursor: 'pointer' }} />
                    Incluir origen al inicio del nombre automático
                  </label>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{it.nombre}</span>
                  {tipo === 'lineas' && it.por_defecto && (
                    <span style={{ marginLeft: 8, fontSize: 10, background: G.gold, color: '#fff', padding: '2px 6px', borderRadius: 4, fontWeight: 700 }}>⭐ Por defecto</span>
                  )}
                  {tipo === 'lineas' && it.incluir_origen_nombre && (
                    <span style={{ marginLeft: 8, fontSize: 10, background: G.goldSf, color: G.goldDk, padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>+Origen</span>
                  )}
                </div>
                {tipo === 'lineas' && !it.por_defecto && (
                  <button onClick={() => marcarDefecto(it)} title="Mostrar esta línea primero" style={{ background: G.goldLt, color: G.goldDk, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>⭐ Por defecto</button>
                )}
                <button onClick={() => abrirEditar(it)} style={{ background: G.goldSf, color: G.goldDk, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>Editar</button>
                <button onClick={() => eliminar(it.id)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>🗑</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══ CLIENTES ═══ */
export function ClientesScr(P) {
  const { eid, tit, clis, notify, loadAll, setScr, consign } = P
  const [showAdd, setShowAdd] = useState(false)
  const [editCli, setEditCli] = useState(null)
  const [f, setF] = useState({ nombre: '', telefono: '', direccion: '', preferencias: '', acepta_publicidad: false, genero: '', precio_min: '', precio_max: '' })
  const [buscar, setBuscar] = useState('')
  const formRef = useRef(null)
  const s = (k, v) => setF(p => ({ ...p, [k]: v }))
  const filt = clis.filter(c => !buscar || c.nombre?.toLowerCase().includes(buscar.toLowerCase()) || c.telefono?.includes(buscar))

  const abrir = (c) => {
    if (c) { setEditCli(c); setF({ nombre: c.nombre || '', telefono: c.telefono || '', direccion: c.direccion || '', preferencias: c.preferencias || '', acepta_publicidad: c.acepta_publicidad || false, genero: c.genero || '', precio_min: c.precio_min || '', precio_max: c.precio_max || '' }) }
    else { setEditCli(null); setF({ nombre: '', telefono: '', direccion: '', preferencias: '', acepta_publicidad: false }) }
    setShowAdd(true)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const guardar = async () => {
    if (!f.nombre) { notify('Nombre obligatorio', 'error'); return }
    const norm = f.nombre.trim().toLowerCase()
    const dup = (clis || []).some(c => c.nombre?.trim().toLowerCase() === norm && (!editCli || c.id !== editCli.id))
    if (dup) { notify('Ya existe un cliente con ese nombre', 'error'); return }
    if (editCli) { await supabase.from('clientes').update({ ...f, nombre: f.nombre.trim() }).eq('id', editCli.id); notify('Actualizado') }
    else {
      const cod = 'C' + String(clis.length + 1).padStart(4, '0')
      // Grabar el tercero del usuario logueado → su propio catálogo de clientes
      let tercero_id = consign?.tercero_id || null
      if (consign && !tercero_id) { const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle(); tercero_id = t?.id || null }
      await supabase.from('clientes').insert({ empresa_id: eid, codigo: cod, ...f, nombre: f.nombre.trim(), tercero_id })
      notify('Creado')
    }
    setShowAdd(false); setEditCli(null); await loadAll()
  }

  const eliminar = async c => {
    const { data: v } = await supabase.from('ventas').select('id').eq('cliente_id', c.id).limit(1)
    if (v?.length > 0) { notify('No se puede eliminar, tiene ventas', 'error'); return }
    if (!confirm('¿Eliminar ' + c.nombre + '?')) return
    await supabase.from('clientes').update({ activo: false }).eq('id', c.id); notify('Eliminado'); await loadAll()
  }

  return (
    <div>
      <Hdr tit={tit} sec="👥 Clientes" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar..." style={{ flex: 1, ...iS(G), marginBottom: 0 }} />
          <button onClick={() => abrir(null)} style={{ padding: '10px 14px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 12 }}>➕</button>
        </div>
        {showAdd && (
          <div ref={formRef}>
            <Crd title={editCli ? 'Editar cliente' : 'Nuevo cliente'}>
              <input value={f.nombre} onChange={e => s('nombre', e.target.value)} placeholder="Nombre completo o nickname" style={iS(G)} />
              <input value={f.telefono} onChange={e => s('telefono', e.target.value)} placeholder="Teléfono" style={iS(G)} />
              <input value={f.direccion} onChange={e => s('direccion', e.target.value)} placeholder="Dirección" style={iS(G)} />
              <div style={{ display: 'flex', gap: 6, alignItems: 'end' }}>
                <div style={{ flex: 1 }}><textarea value={f.preferencias} onChange={e => s('preferencias', e.target.value)} placeholder="Preferencias" rows={2} style={{ ...iS(G), resize: 'vertical' }} /></div>
                <VoiceBtn onResult={t => s('preferencias', (f.preferencias ? f.preferencias + ' ' : '') + t)} />
              </div>
              <label style={{ fontSize: 11, color: G.muted }}>Género</label>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                {['Mujer','Hombre','Unisex','Niño','Niña','Unisex infantil'].map(g => (
                  <button key={g} onClick={() => s('genero', f.genero === g ? '' : g)} style={{ flex: 1, padding: '6px 4px', borderRadius: 6, border: 'none', fontSize: 11, fontWeight: 600, cursor: 'pointer', background: f.genero === g ? G.gold : G.goldSf, color: f.genero === g ? '#fff' : G.goldDk }}>{g}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio mín (S/)</label><input value={f.precio_min||''} onChange={e => s('precio_min', e.target.value)} type="number" placeholder="10" style={iS(G)} /></div>
                <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio máx (S/)</label><input value={f.precio_max||''} onChange={e => s('precio_max', e.target.value)} type="number" placeholder="50" style={iS(G)} /></div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={f.acepta_publicidad} onChange={e => s('acepta_publicidad', e.target.checked)} />Acepta publicidad
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setShowAdd(false); setEditCli(null) }} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
                <button onClick={guardar} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Guardar</button>
              </div>
            </Crd>
          </div>
        )}
        {filt.map(c => (
          <div key={c.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: '1px solid ' + G.border }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
              <div>
                <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{c.nombre}</p>
                <p style={{ fontSize: 10, color: G.muted, margin: '2px 0' }}>{c.codigo} {c.telefono ? '• ' + c.telefono : ''} {c.direccion ? '• ' + c.direccion : ''}</p>
                {c.preferencias && <p style={{ fontSize: 10, color: G.gold, margin: 0 }}>❤️ {c.preferencias}</p>}
                {(c.genero || c.precio_min || c.precio_max) && <p style={{ fontSize: 9, color: G.muted, margin: '2px 0 0' }}>{c.genero || ''}{c.precio_min ? ' • S/' + c.precio_min + '-' + (c.precio_max||'∞') : ''}</p>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'end' }}>
                {c.acepta_publicidad && <span style={{ fontSize: 8, background: G.goldSf, color: G.goldDk, padding: '2px 6px', borderRadius: 4 }}>📢</span>}
                <div style={{ display: 'flex', gap: 4 }}>
                  <button onClick={() => abrir(c)} style={{ background: G.goldSf, color: G.goldDk, border: 'none', borderRadius: 4, padding: '3px 6px', cursor: 'pointer', fontSize: 9 }}>Editar</button>
                  <button onClick={() => eliminar(c)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 4, padding: '3px 6px', cursor: 'pointer', fontSize: 9 }}>🗑</button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══ STOCK ═══ */
export function StockScr(P) {
  const { tit, allProds, setScr, notify } = P
  const [flt, setFlt] = useState('todos')
  const fl = allProds.filter(p => { if (flt === 'bajo') return p.cantidad > 0 && p.cantidad <= 3; if (flt === 'agotado') return p.cantidad <= 0; return true })
  const tI = allProds.reduce((s, p) => s + p.cantidad, 0), tV = allProds.reduce((s, p) => s + (p.precio_venta * p.cantidad), 0)
  const exp = () => { exportCSV(allProds, 'stock_' + new Date().toISOString().split('T')[0], [{ k: 'codigo', l: 'Código' }, { k: 'nombre', l: 'Nombre' }, { k: r => r.lineas?.nombre || '', l: 'Línea' }, { k: r => r.categorias?.nombre || '', l: 'Categoría' }, { k: 'color', l: 'Color' }, { k: 'cantidad', l: 'Stock' }, { k: 'precio_costo', l: 'P.Costo' }, { k: 'precio_venta', l: 'P.Venta' }, { k: r => (r.precio_venta * r.cantidad).toFixed(2), l: 'Valorizado' }]); notify('Exportado') }
  return (
    <div>
      <Hdr tit={tit} sec="📊 Stock" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <div style={{ flex: 1, background: G.gold, borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, margin: 0 }}>Items</p><p style={{ color: '#fff', fontSize: 22, fontWeight: 800, margin: 0 }}>{tI}</p></div>
          <div style={{ flex: 1, background: G.goldDk, borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, margin: 0 }}>Valorizado</p><p style={{ color: '#fff', fontSize: 22, fontWeight: 800, margin: 0 }}>S/{tV.toFixed(0)}</p></div>
        </div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12, alignItems: 'center' }}>
          {[{ id: 'todos', l: 'Todos' }, { id: 'bajo', l: '⚠️ Bajo' }, { id: 'agotado', l: '🔴 Agotado' }].map(f => (<button key={f.id} onClick={() => setFlt(f.id)} style={{ padding: '6px 12px', borderRadius: 20, border: 'none', background: flt === f.id ? G.gold : G.goldSf, color: flt === f.id ? '#fff' : G.goldDk, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>{f.l}</button>))}
          <button onClick={exp} style={{ marginLeft: 'auto', padding: '6px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>📥 Excel</button>
        </div>
        {fl.map(p => { const st = p.cantidad <= 0 ? 'x' : p.cantidad <= 3 ? 'b' : 'o'; return (<div key={p.id} style={{ background: '#fff', borderRadius: 10, padding: 10, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10, border: '1px solid ' + G.border }}>{p.foto_url ? <img src={p.foto_url} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6 }} /> : <div style={{ width: 40, height: 40, background: G.goldLt, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 14, opacity: 0.3 }}>📦</span></div>}<div style={{ flex: 1 }}><p style={{ fontSize: 12, fontWeight: 600, margin: 0 }}>{p.nombre}</p><p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{p.codigo} • C:S/{p.precio_costo} V:S/{p.precio_venta}</p></div><span style={{ fontSize: 14, fontWeight: 700, padding: '4px 10px', borderRadius: 8, color: st === 'x' ? '#fff' : st === 'b' ? G.warn : G.goldDk, background: st === 'x' ? G.err : st === 'b' ? '#FEF3C7' : G.goldSf }}>{p.cantidad}</span></div>) })}
      </div>
    </div>
  )
}

/* ═══ HISTORIAL VENTAS ═══ */
export function HistorialScr(P) {
  const { tit, vents, clis, eid, lid, emp, orisAll, allProds, setScr, notify, loadAll, consign } = P
  const [tab, setTab] = useState('lista')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [eliminando, setEliminando] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [filCliente, setFilCliente] = useState('')
  const [filProveedor, setFilProveedor] = useState('')
  const [filPendiente, setFilPendiente] = useState(false)
  const [provList, setProvList] = useState([])
  useEffect(() => { (async () => { let q = supabase.from('proveedores').select('*').eq('empresa_id', eid).eq('activo', true); if (consign?.tercero_id) q = q.eq('tercero_id', consign.tercero_id); const { data } = await q.order('nombre'); if (data) setProvList(data) })() }, [eid])
  const [editV, setEditV] = useState(null) // venta en edición
  const [ef, setEf] = useState({ cantidad: '', precio_venta_real: '', precio_costo: '', cliente_id: '', metodo_pago: '', tipo_entrega: '', nota: '', costo_devuelto: false, fecha: '' })
  const [genExcelProv, setGenExcelProv] = useState(false)
  // Excel de pago a proveedores (solo lo pendiente, con fotos). Usa las ventas de esta pantalla.
  const descargarExcelProv = async () => {
    setGenExcelProv(true)
    try {
      const { generarExcelProveedores } = await import('../excelProveedores')
      const r = await generarExcelProveedores(vents, orisAll, (hechas, total) => {})
      if (!r.ok) notify(r.error || 'No se pudo generar', 'error')
      else notify(`✅ Excel generado: ${r.proveedores} proveedor(es), ${r.items} prenda(s)`)
    } catch (e) {
      notify('Error: ' + (e.message || e), 'error')
    }
    setGenExcelProv(false)
  }
  // ─── Subir pagos: Excel con los # de venta en la 1ra columna → marcar esas
  //     ventas como pagadas al proveedor (costo_devuelto = true) ───
  const inputPagosRef = useRef(null)
  const [subiendoPagos, setSubiendoPagos] = useState(false)
  const onElegirExcelPagos = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = '' // permite volver a elegir el mismo archivo
    if (!file) return
    setSubiendoPagos(true)
    try {
      const { leerExcelPagos } = await import('../subirPagos')
      const { ids } = await leerExcelPagos(file)
      if (!ids.length) { notify('No encontré # de venta en la primera columna del Excel', 'error'); setSubiendoPagos(false); return }
      // Solo marcar las ventas que son de esta lista (del usuario logueado) y que
      // aún están pendientes. Evita tocar ventas de otro tercero.
      const idsVisibles = new Set((vents || []).map(v => v.id))
      const aMarcar = ids.filter(id => idsVisibles.has(id))
      const pendientes = (vents || []).filter(v => aMarcar.includes(v.id) && !v.costo_devuelto).map(v => v.id)
      const noEncontradas = ids.filter(id => !idsVisibles.has(id))
      const yaPagadas = aMarcar.filter(id => { const v = (vents || []).find(x => x.id === id); return v && v.costo_devuelto })
      if (!pendientes.length) {
        notify(`Nada por marcar. ${yaPagadas.length} ya estaban pagadas${noEncontradas.length ? ', ' + noEncontradas.length + ' no son tuyas' : ''}.`, 'error')
        setSubiendoPagos(false); return
      }
      if (!window.confirm(`Se marcarán como PAGADAS al proveedor ${pendientes.length} venta(s).` +
        (yaPagadas.length ? `\n${yaPagadas.length} ya estaban pagadas (se omiten).` : '') +
        (noEncontradas.length ? `\n${noEncontradas.length} # no están en tu lista (se omiten): ${noEncontradas.slice(0, 10).join(', ')}${noEncontradas.length > 10 ? '…' : ''}` : '') +
        `\n\n¿Continuar?`)) { setSubiendoPagos(false); return }
      const { error } = await supabase.from('ventas').update({ costo_devuelto: true }).in('id', pendientes)
      if (error) { notify('Error al marcar: ' + error.message, 'error'); setSubiendoPagos(false); return }
      await loadAll()
      notify(`✅ ${pendientes.length} venta(s) marcadas como pagadas al proveedor`)
    } catch (err) {
      notify('Error leyendo el Excel: ' + (err.message || err), 'error')
    }
    setSubiendoPagos(false)
  }
  const [genExcelVar, setGenExcelVar] = useState(false)
  // Excel de variaciones de costo: costo de la prenda vs costo del origen (solo las que varían).
  const descargarExcelVar = async () => {
    setGenExcelVar(true)
    try {
      const { generarExcelVariaciones } = await import('../excelVariaciones')
      const r = await generarExcelVariaciones(vents, orisAll)
      if (!r.ok) notify(r.error || 'No se pudo generar', 'error')
      else notify(`✅ Reporte generado: ${r.items} prenda(s) con variación`)
    } catch (e) {
      notify('Error: ' + (e.message || e), 'error')
    }
    setGenExcelVar(false)
  }
  const [filPorPagar, setFilPorPagar] = useState(false)
  const [agrupar, setAgrupar] = useState('detalle') // detalle | cliente | fecha | origen
  const [fotoVenta, setFotoVenta] = useState(null) // {foto, nombre, codigo, venta} para ver imagen
  // ─── Buscar producto por palabra clave + color (para asignar código a venta genérica) ───
  const [buscarKw, setBuscarKw] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [candidatos, setCandidatos] = useState(null)
  const [colorSel, setColorSel] = useState('') // color elegido para filtrar los candidatos

  // Saca el color promedio de una imagen (RGB). Devuelve null si no se puede (CORS, sin foto).
  // Huella de color en HSV (tono/saturación/valor) ignorando fondo claro/oscuro/gris.
  // El cache-buster ?t= evita leer una versión cacheada SIN permiso CORS (lo que fallaba antes).
  const rgb2hsv = (r, g, b) => {
    r /= 255; g /= 255; b /= 255
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), df = mx - mn
    let h = 0
    if (df) {
      if (mx === r) h = ((g - b) / df) % 6
      else if (mx === g) h = (b - r) / df + 2
      else h = (r - g) / df + 4
      h *= 60; if (h < 0) h += 360
    }
    return [h, mx ? df / mx : 0, mx] // h:0-360, s:0-1, v:0-1
  }
  const _cacheColor = {}
  const huellaColor = (url) => new Promise((resolve) => {
    if (!url) return resolve(null)
    if (_cacheColor[url] !== undefined) return resolve(_cacheColor[url])
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); const n = 40; c.width = n; c.height = n
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, n, n)
        const d = ctx.getImageData(0, 0, n, n).data
        // Acumula el tono (como vector en círculo) de los pixeles coloridos del centro
        let sx = 0, sy = 0, ss = 0, sv = 0, cnt = 0
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          // peso al centro (donde suele estar la prenda, no el fondo/manos)
          const cx = (x - n / 2) / (n / 2), cy = (y - n / 2) / (n / 2)
          if (cx * cx + cy * cy > 1) continue
          const i = (y * n + x) * 4
          const [h, s, v] = rgb2hsv(d[i], d[i + 1], d[i + 2])
          if (v > 0.95 || v < 0.12 || s < 0.15) continue // ignora blanco, negro y gris (fondo)
          const rad = h * Math.PI / 180
          sx += Math.cos(rad) * s; sy += Math.sin(rad) * s; ss += s; sv += v; cnt++
        }
        if (cnt < 8) return resolve(_cacheColor[url] = null)
        const h = (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360
        resolve(_cacheColor[url] = [h, ss / cnt, sv / cnt])
      } catch { resolve(_cacheColor[url] = null) }
    }
    img.onerror = () => resolve(_cacheColor[url] = null)
    img.src = url + (url.includes('?') ? '&' : '?') + 't=1'
  })
  // Distancia de tono (circular) + saturación/valor
  const distHSV = (a, b) => {
    if (!a || !b) return 9999
    let dh = Math.abs(a[0] - b[0]); if (dh > 180) dh = 360 - dh
    return dh + Math.abs(a[1] - b[1]) * 80 + Math.abs(a[2] - b[2]) * 40
  }

  const buscarSimilares = async () => {
    const kw = buscarKw.trim().toLowerCase()
    setBuscando(true); setCandidatos(null); setColorSel('')
    try {
      // Productos (si hay palabra clave filtra por nombre; si no, todo el catálogo con foto)
      let q = supabase.from('productos')
        .select('id, codigo, nombre, precio_venta, precio_costo, foto_url, color, cantidad, origen_id, equivalente_granel, atributos')
        .eq('empresa_id', eid).eq('activo', true)
      if (kw) q = q.ilike('nombre', `%${kw}%`)
      else q = q.not('foto_url', 'is', null)
      const { data: prods } = await q.order('nombre')
      let lista = prods || []
      // Intentar ordenar por color parecido (si se puede leer la foto); si no, queda por nombre.
      const fotoRef = fotoVenta?.foto
      if (fotoRef && lista.length) {
        try {
          const ref = await huellaColor(fotoRef)
          if (ref) {
            const conColor = await Promise.all(lista.map(async p => ({ ...p, _d: distHSV(ref, await huellaColor(p.foto_url)) })))
            lista = conColor.sort((a, b) => a._d - b._d)
          }
        } catch {}
      }
      setCandidatos(lista)
      if (!lista.length) notify('No se encontraron productos', 'error')
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setBuscando(false)
  }

  // Asignar el producto real a la venta genérica (cambia código, descuenta stock del real)
  const asignarProducto = async (prod) => {
    const v = fotoVenta?.venta
    if (!v) return
    if (!confirm(`¿Asignar esta venta al producto #${prod.codigo} "${prod.nombre}"?\nSe descontará su stock.`)) return
    setBuscando(true)
    try {
      // Descontar stock del producto real (atómico)
      const cant = v.cantidad || 1
      if (prod.equivalente_granel && prod.origen_id) {
        const { data: ok } = await supabase.rpc('descontar_stock_granel', { p_origen_id: prod.origen_id, p_descuento: prod.equivalente_granel * cant })
        if (ok === false) { notify('Sin stock suficiente en el origen', 'error'); setBuscando(false); return }
      } else {
        const { data: ok } = await supabase.rpc('descontar_stock_producto', { p_producto_id: prod.id, p_cantidad: cant })
        if (ok === false) { notify('Sin stock suficiente', 'error'); setBuscando(false); return }
      }
      // Reasignar la venta al producto real
      await supabase.from('ventas').update({
        producto_id: prod.id, codigo_producto: prod.codigo, nombre_producto: prod.nombre,
        precio_costo: prod.precio_costo, origen_id: prod.origen_id || v.origen_id || null
      }).eq('id', v.id)
      notify(`✅ Venta asignada a #${prod.codigo} (stock descontado)`)
      setFotoVenta(null); setCandidatos(null); setBuscarKw(''); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setBuscando(false)
  }
  const [verDeben, setVerDeben] = useState(false)
  const [debenAbierto, setDebenAbierto] = useState({})
  const [modoSelV, setModoSelV] = useState(false)
  const [selV, setSelV] = useState([])
  const toggleSelV = (id) => setSelV(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])
  const [gruposAbiertos, setGruposAbiertos] = useState({})
  const toggleGrupo = (k) => setGruposAbiertos(s => ({ ...s, [k]: !s[k] }))
  const [guardandoV, setGuardandoV] = useState(false)

  const abrirEdit = (v) => {
    setEditV(v)
    // Precargar desglose de pago si la venta ya era "Varios"
    const pagosIni = Array.isArray(v.pago_detalle) && v.pago_detalle.length
      ? v.pago_detalle.map(p => ({ medio: p.medio, monto: String(p.monto) }))
      : [{ medio: 'Efectivo', monto: '' }, { medio: 'Por Pagar', monto: '' }]
    setEf({ cantidad: String(v.cantidad), precio_venta_real: String(v.precio_venta_real), precio_costo: v.precio_costo != null ? String(v.precio_costo) : '', cliente_id: v.cliente_id || '', metodo_pago: v.metodo_pago || '', tipo_entrega: v.tipo_entrega || '', nota: v.nota || '', costo_devuelto: !!v.costo_devuelto, fecha: v.created_at ? v.created_at.slice(0, 10) : '', origen_id: v.origen_id != null ? String(v.origen_id) : '', reasignar_producto_id: '', buscarProd: '', pagos: pagosIni })
  }

  const guardarEdit = async () => {
    if (!editV) return
    const nuevaCant = parseInt(ef.cantidad) || 0
    const nuevoPV = parseFloat(ef.precio_venta_real)
    if (nuevaCant <= 0) { notify('Cantidad inválida', 'error'); return }
    if (isNaN(nuevoPV)) { notify('Precio inválido', 'error'); return }

    // El dinero (total, saldo, costo) lo calcula SOLO editarVenta (capa central).
    // Aquí solo un chequeo amigable previo para "Varios" sin montos.
    if (ef.metodo_pago === 'Varios') {
      const pagosChk = (ef.pagos || []).map(p => ({ medio: p.medio, monto: parseFloat(p.monto) || 0 })).filter(p => p.monto > 0)
      if (!pagosChk.length) { notify('Agrega al menos un medio con monto', 'error'); return }
      // Validar ANTES de mover stock (si no, editarVenta rechazaría con el stock ya movido)
      const { suma } = calcularSaldo(+(nuevoPV * nuevaCant).toFixed(2), 'Varios', ef.pagos)
      const totalChk = +(nuevoPV * nuevaCant).toFixed(2)
      if (Math.abs(suma - totalChk) > 0.01) { notify(`La suma (S/${suma.toFixed(2)}) debe ser igual al total S/${totalChk.toFixed(2)}`, 'error'); return }
    }
    // Cambios de dinero comunes a ambos caminos. precio_costo '' = no tocar
    // (antes, editar sin tocar el costo lo ponía en 0).
    const cambiosBase = {
      cantidad: nuevaCant,
      precio_venta_real: nuevoPV,
      precio_costo: ef.precio_costo,
      metodo_pago: ef.metodo_pago,
      pagos: ef.pagos,
      cliente_id: ef.cliente_id,
      tipo_entrega: ef.tipo_entrega,
      nota: ef.nota,
      costo_devuelto: ef.costo_devuelto,
      fecha: ef.fecha
    }
    const ctxV = { eid, consign }

    setGuardandoV(true)
    try {
      const difCant = nuevaCant - editV.cantidad // positivo = se vendió más → descontar stock
      const esGenerica = !!editV.productos?.es_generico
      const nuevoOri = ef.origen_id !== '' ? parseInt(ef.origen_id) : null
      const oriAnterior = editV.origen_id != null ? parseInt(editV.origen_id) : null

      // ─── REASIGNAR a producto real (solo ventas genéricas) ───
      const reasignarId = ef.reasignar_producto_id !== '' ? parseInt(ef.reasignar_producto_id) : null
      if (reasignarId && reasignarId !== editV.producto_id) {
        const prodReal = (allProds || []).find(p => p.id === reasignarId)
        if (!prodReal) { notify('Producto no encontrado', 'error'); setGuardandoV(false); return }
        // 1) Devolver lo que la venta descontaba antes (atómico)
        if (esGenerica && oriAnterior) {
          await supabase.rpc('sumar_origen_cantidad', { p_origen_id: oriAnterior, p_cantidad: editV.cantidad })
        } else if (!esGenerica && editV.producto_id) {
          await supabase.rpc('sumar_stock_producto', { p_producto_id: editV.producto_id, p_cantidad: editV.cantidad })
        }
        // 2) Descontar del producto real la nueva cantidad (atómico, con candado)
        const { data: okR } = await supabase.rpc('descontar_stock_producto', { p_producto_id: reasignarId, p_cantidad: nuevaCant })
        if (okR === false) {
          if (!window.confirm('⚠️ El producto real no tiene stock suficiente.\n\n¿Guardar de todos modos? Su stock quedará en 0 (o negativo).')) { setGuardandoV(false); await loadAll(); return }
          const { data: pr3 } = await supabase.from('productos').select('cantidad').eq('id', reasignarId).single()
          await supabase.from('productos').update({ cantidad: (pr3?.cantidad || 0) - nuevaCant }).eq('id', reasignarId)
        }
        // 3) Reasignar la venta al producto real (deja de ser genérica, sin origen).
        //    Dinero por la capa central; el stock ya se movió arriba.
        const rR = await editarVenta(editV, {
          ...cambiosBase,
          precio_costo: ef.precio_costo !== '' ? ef.precio_costo : (prodReal.precio_costo || 0),
          origen_id: prodReal.origen_id || null
        }, ctxV, {
          ajustarStock: false,
          extra: {
            producto_id: reasignarId,
            codigo_producto: prodReal.codigo,
            nombre_producto: prodReal.nombre,
            proveedor_id: prodReal.proveedor_id || null
          }
        })
        if (!rR.ok) { notify('Error: ' + rR.error, 'error'); await loadAll(); setGuardandoV(false); return }
        notify('✅ Venta reasignada a ' + prodReal.nombre)
        setEditV(null); await loadAll(); setGuardandoV(false); return
      }

      if (esGenerica) {
        // VENTA GENÉRICA (rápida): el stock vive en el ORIGEN (cantidad). Nunca toca stock de producto.
        if (oriAnterior !== nuevoOri) {
          // Redirección de origen: devolver al anterior la cant. original, descontar del nuevo la nueva cant. (atómico)
          if (oriAnterior) await supabase.rpc('sumar_origen_cantidad', { p_origen_id: oriAnterior, p_cantidad: editV.cantidad })
          if (nuevoOri) {
            const { data: okO } = await supabase.rpc('descontar_origen_cantidad', { p_origen_id: nuevoOri, p_cantidad: nuevaCant })
            if (okO === false) {
              // No alcanza: preguntar si guardar igual (dejando el origen en 0/negativo)
              if (!window.confirm('⚠️ El origen elegido no tiene stock suficiente.\n\n¿Guardar de todos modos? El stock de ese origen quedará en 0 (o negativo).')) {
                // Canceló: revertir la devolución al anterior para no descuadrar
                if (oriAnterior) await supabase.rpc('descontar_origen_cantidad', { p_origen_id: oriAnterior, p_cantidad: editV.cantidad })
                setGuardandoV(false); await loadAll(); return
              }
              // Aceptó: descontar igual (forzado, permite negativo)
              const { data: og2 } = await supabase.from('origenes').select('cantidad').eq('id', nuevoOri).single()
              await supabase.from('origenes').update({ cantidad: (og2?.cantidad || 0) - nuevaCant }).eq('id', nuevoOri)
            }
          }
        } else if (difCant !== 0 && nuevoOri) {
          // Mismo origen, cambió la cantidad: ajustar la diferencia (atómico)
          if (difCant > 0) {
            const { data: okO } = await supabase.rpc('descontar_origen_cantidad', { p_origen_id: nuevoOri, p_cantidad: difCant })
            if (okO === false) {
              if (!window.confirm('⚠️ El origen no tiene stock suficiente para aumentar la cantidad.\n\n¿Guardar de todos modos? El stock quedará en 0 (o negativo).')) { setGuardandoV(false); await loadAll(); return }
              const { data: og3 } = await supabase.from('origenes').select('cantidad').eq('id', nuevoOri).single()
              await supabase.from('origenes').update({ cantidad: (og3?.cantidad || 0) - difCant }).eq('id', nuevoOri)
            }
          } else {
            await supabase.rpc('sumar_origen_cantidad', { p_origen_id: nuevoOri, p_cantidad: -difCant })
          }
        }
      } else if (difCant !== 0 && editV.producto_id) {
        // VENTA NORMAL: ajusta stock del producto (o granel). (atómico)
        const { data: prod } = await supabase.from('productos').select('cantidad, equivalente_granel, origen_id').eq('id', editV.producto_id).single()
        if (prod) {
          if (prod.equivalente_granel && prod.origen_id) {
            const desc = prod.equivalente_granel * difCant
            if (desc > 0) {
              const { data: okG } = await supabase.rpc('descontar_stock_granel', { p_origen_id: prod.origen_id, p_descuento: desc })
              if (okG === false) {
                if (!window.confirm('⚠️ El origen (granel) no tiene stock suficiente.\n\n¿Guardar de todos modos? El stock quedará en 0 (o negativo).')) { setGuardandoV(false); await loadAll(); return }
                const { data: ogG } = await supabase.from('origenes').select('stock_granel').eq('id', prod.origen_id).single()
                await supabase.from('origenes').update({ stock_granel: (ogG?.stock_granel || 0) - desc }).eq('id', prod.origen_id)
              }
            } else {
              // devolución granel (desc < 0): sumar de vuelta
              const { data: og } = await supabase.from('origenes').select('stock_granel').eq('id', prod.origen_id).single()
              if (og) await supabase.from('origenes').update({ stock_granel: (og.stock_granel || 0) - desc }).eq('id', prod.origen_id)
            }
          } else {
            if (difCant > 0) {
              const { data: okP } = await supabase.rpc('descontar_stock_producto', { p_producto_id: editV.producto_id, p_cantidad: difCant })
              if (okP === false) {
                if (!window.confirm('⚠️ El producto no tiene stock suficiente.\n\n¿Guardar de todos modos? El stock quedará en 0 (o negativo).')) { setGuardandoV(false); await loadAll(); return }
                const { data: pr2 } = await supabase.from('productos').select('cantidad').eq('id', editV.producto_id).single()
                await supabase.from('productos').update({ cantidad: (pr2?.cantidad || 0) - difCant }).eq('id', editV.producto_id)
              }
            } else {
              await supabase.rpc('sumar_stock_producto', { p_producto_id: editV.producto_id, p_cantidad: -difCant })
            }
          }
        }
      }
      // Dinero por la capa central (total y saldo recalculados contra el nuevo total).
      // El stock ya se ajustó arriba (con sus confirmaciones), por eso ajustarStock:false.
      // El origen se guarda SIEMPRE que el usuario eligió uno (también en ventas normales).
      const rE = await editarVenta(editV, {
        ...cambiosBase,
        ...(ef.origen_id !== '' ? { origen_id: nuevoOri } : {})
      }, ctxV, { ajustarStock: false })
      if (!rE.ok) { notify('Error: ' + rE.error, 'error'); await loadAll(); setGuardandoV(false); return }
      notify('✅ Venta actualizada')
      setEditV(null); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setGuardandoV(false)
  }

  const toggleDevuelto = async (v) => {
    try {
      await supabase.from('ventas').update({ costo_devuelto: !v.costo_devuelto }).eq('id', v.id)
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
  }

  // Devuelve el stock de una venta (al origen si es genérica, al producto/granel si no)
  const devolverStockDeVenta = async (v) => {
    if (v.productos?.es_generico) {
      if (v.origen_id) {
        const { data: og } = await supabase.from('origenes').select('cantidad').eq('id', v.origen_id).single()
        if (og) await supabase.from('origenes').update({ cantidad: (og.cantidad || 0) + v.cantidad }).eq('id', v.origen_id)
      }
    } else if (v.producto_id) {
      const { data: prod } = await supabase.from('productos').select('cantidad, equivalente_granel, origen_id').eq('id', v.producto_id).single()
      if (prod) {
        if (prod.equivalente_granel && prod.origen_id) {
          const { data: origen } = await supabase.from('origenes').select('stock_granel').eq('id', prod.origen_id).single()
          if (origen) await supabase.from('origenes').update({ stock_granel: (origen.stock_granel || 0) + (prod.equivalente_granel * v.cantidad) }).eq('id', prod.origen_id)
        } else {
          await supabase.from('productos').update({ cantidad: (prod.cantidad || 0) + v.cantidad }).eq('id', v.producto_id)
        }
      }
    }
  }
  // Descuenta el stock de una venta (al restaurarla)
  const descontarStockDeVenta = async (v) => {
    if (v.productos?.es_generico) {
      if (v.origen_id) {
        const { data: og } = await supabase.from('origenes').select('cantidad').eq('id', v.origen_id).single()
        if (og) await supabase.from('origenes').update({ cantidad: (og.cantidad || 0) - v.cantidad }).eq('id', v.origen_id)
      }
    } else if (v.producto_id) {
      const { data: prod } = await supabase.from('productos').select('cantidad, equivalente_granel, origen_id').eq('id', v.producto_id).single()
      if (prod) {
        if (prod.equivalente_granel && prod.origen_id) {
          const { data: origen } = await supabase.from('origenes').select('stock_granel').eq('id', prod.origen_id).single()
          if (origen) await supabase.from('origenes').update({ stock_granel: (origen.stock_granel || 0) - (prod.equivalente_granel * v.cantidad) }).eq('id', prod.origen_id)
        } else {
          await supabase.from('productos').update({ cantidad: (prod.cantidad || 0) - v.cantidad }).eq('id', v.producto_id)
        }
      }
    }
  }
  // ANULAR (soft delete): no borra, marca anulada=true y va a la papelera "Borrados"
  const eliminarVenta = async (v) => {
    if (!confirm(`¿Enviar a Borrados la venta de "${v.nombre_producto}"? Se devolverá el stock. Podrás restaurarla después.`)) return
    setEliminando(true)
    try {
      await devolverStockDeVenta(v)
      await supabase.from('ventas').update({ anulada: true, anulada_at: new Date().toISOString() }).eq('id', v.id)
      notify('🗑️ Venta enviada a Borrados (stock devuelto)')
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setEliminando(false)
  }
  // RESTAURAR desde la papelera: anulada=false y vuelve a descontar el stock
  const restaurarVenta = async (v) => {
    if (!confirm(`¿Restaurar la venta de "${v.nombre_producto}"? Se descontará el stock de nuevo.`)) return
    setEliminando(true)
    try {
      await descontarStockDeVenta(v)
      await supabase.from('ventas').update({ anulada: false, anulada_at: null }).eq('id', v.id)
      notify('♻️ Venta restaurada')
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setEliminando(false)
  }
  // BORRAR DEFINITIVO (solo desde la papelera, con doble confirmación)
  const borrarDefinitivo = async (v) => {
    if (!confirm(`⚠️ BORRAR PARA SIEMPRE la venta de "${v.nombre_producto}"? Esto NO se puede deshacer.`)) return
    setEliminando(true)
    try {
      await supabase.from('ventas').delete().eq('id', v.id)
      notify('Venta borrada definitivamente')
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setEliminando(false)
  }

  // Papelera: ventas anuladas, del más reciente al más antiguo
  const anuladas = (vents || []).filter(v => v.anulada).sort((a, b) => new Date(b.anulada_at || b.created_at) - new Date(a.anulada_at || a.created_at))

  // Saldo que una venta aún debe: una sola regla, la de la capa central
  // (retrocompatible y blindada: nunca mayor que el total ni negativo).
  const saldoDeuda = saldoDeudaH

  const fl = vents.filter(v => {
    if (v.anulada) return false // ocultar anuladas de la lista normal
    if (desde && new Date(v.created_at) < new Date(desde)) return false
    if (hasta && new Date(v.created_at) > new Date(hasta + 'T23:59:59')) return false
    if (filCliente && String(v.cliente_id) !== String(filCliente)) return false
    if (filProveedor && String(v.proveedor_id) !== String(filProveedor)) return false
    if (filPendiente && v.costo_devuelto) return false
    if (filPorPagar && saldoDeuda(v) <= 0) return false
    if (buscar) {
      const t = buscar.toLowerCase().trim()
      const tId = t.replace('#', '')
      const enId = tId !== '' && /^\d+$/.test(tId) && (String(v.id) === tId || String(v.id).includes(tId))
      const enProd = (v.nombre_producto || '').toLowerCase().includes(t) || (v.codigo_producto || '').toLowerCase().includes(t)
      const enCli = (v.clientes?.nombre || '').toLowerCase().includes(t)
      if (!enId && !enProd && !enCli) return false
    }
    return true
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))

  const tV = fl.reduce((s, v) => s + v.total, 0)
  const tG = fl.reduce((s, v) => s + (v.precio_venta_real - v.precio_costo) * v.cantidad, 0)
  const tPend = fl.filter(v => !v.costo_devuelto).reduce((s, v) => s + (v.precio_costo || 0) * v.cantidad, 0)
  const tPorCobrar = fl.reduce((s, v) => s + saldoDeuda(v), 0)
  const marcarPagado = async (v, metodo) => {
    // Cobrar lo que falta (saldo → 0) por la capa central (respeta pagos "Varios")
    const r = await cobrarSaldo(v, metodo)
    if (!r.ok) notify('Error: ' + r.error, 'error')
    await loadAll()
  }

  // Deuda (fiado) agrupada por cliente — usa el saldo real pendiente
  const debenPorCliente = (() => {
    const mapa = {}
    fl.filter(v => saldoDeuda(v) > 0).forEach(v => {
      const clave = v.cliente_id || 'sin'
      if (!mapa[clave]) mapa[clave] = { clave, nombre: v.clientes?.nombre || 'Sin cliente', total: 0, ventas: [] }
      mapa[clave].total += saldoDeuda(v)
      mapa[clave].ventas.push(v)
    })
    return Object.values(mapa).sort((a, b) => b.total - a.total)
  })()
  const enviarLiquidacion = async () => {
    const ventas = fl.filter(v => selV.includes(v.id))
    if (!ventas.length) { notify('Selecciona ventas primero', 'error'); return }
    notify('Generando comprobante...')
    const cliente = ventas[0].clientes?.nombre || 'Cliente'
    const fecha = new Date().toLocaleDateString('es-PE')
    const total = ventas.reduce((s, v) => s + v.total, 0)
    try {
    // Canvas tipo ticket
    const W = 600, pad = 32, lineH = 46
    const H = 260 + ventas.length * lineH + 140
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H)
    // Encabezado dorado
    ctx.fillStyle = '#C5A55A'; ctx.fillRect(0, 0, W, 110)
    ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'
    ctx.font = 'bold 34px Arial'; ctx.fillText(emp?.nombre || 'La Casita del Ahorro', W / 2, 50)
    ctx.font = '18px Arial'; ctx.fillText('Comprobante de compra', W / 2, 82)
    // Datos
    ctx.fillStyle = '#374151'; ctx.textAlign = 'left'; ctx.font = 'bold 18px Arial'
    ctx.fillText('Cliente: ' + cliente, pad, 150)
    ctx.textAlign = 'right'; ctx.font = '16px Arial'; ctx.fillStyle = '#6B7280'
    ctx.fillText('Fecha: ' + fecha, W - pad, 150)
    // Línea
    ctx.strokeStyle = '#E5E7EB'; ctx.beginPath(); ctx.moveTo(pad, 175); ctx.lineTo(W - pad, 175); ctx.stroke()
    // Items
    let y = 215
    ctx.textAlign = 'left'
    ventas.forEach(v => {
      ctx.fillStyle = '#1F2937'; ctx.font = 'bold 17px Arial'
      const nom = v.nombre_producto.length > 34 ? v.nombre_producto.slice(0, 34) + '…' : v.nombre_producto
      ctx.fillText(nom, pad, y)
      ctx.fillStyle = '#6B7280'; ctx.font = '14px Arial'
      ctx.fillText(`${v.cantidad} x S/${v.precio_venta_real.toFixed(2)}`, pad, y + 20)
      ctx.fillStyle = '#C5A55A'; ctx.font = 'bold 18px Arial'; ctx.textAlign = 'right'
      ctx.fillText('S/' + v.total.toFixed(2), W - pad, y + 10)
      ctx.textAlign = 'left'
      y += lineH
    })
    // Total
    ctx.strokeStyle = '#C5A55A'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke()
    y += 45
    ctx.fillStyle = '#1F2937'; ctx.font = 'bold 24px Arial'; ctx.textAlign = 'left'; ctx.fillText('TOTAL', pad, y)
    ctx.fillStyle = '#C5A55A'; ctx.font = 'bold 30px Arial'; ctx.textAlign = 'right'; ctx.fillText('S/' + total.toFixed(2), W - pad, y)
    y += 40
    // método
    const metodos = [...new Set(ventas.map(v => v.metodo_pago))].join(', ')
    ctx.fillStyle = '#6B7280'; ctx.font = '15px Arial'; ctx.textAlign = 'left'; ctx.fillText('Pago: ' + metodos, pad, y)
    // pie
    y += 36
    ctx.fillStyle = '#C5A55A'; ctx.font = 'italic 16px Arial'; ctx.textAlign = 'center'; ctx.fillText('¡Gracias por tu compra! 💛', W / 2, y)

    const dataUrl = c.toDataURL('image/png')
    const descargar = () => {
      const a = document.createElement('a')
      a.href = dataUrl; a.download = `liquidacion_${cliente}_${fecha.replace(/\//g, '-')}.png`
      document.body.appendChild(a); a.click(); a.remove()
      notify('📥 Comprobante descargado')
    }
    // Intentar copiar al portapapeles preservando el gesto del clic
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        const item = new window.ClipboardItem({ 'image/png': (async () => (await fetch(dataUrl)).blob())() })
        await navigator.clipboard.write([item])
        notify('📋 Copiada — pégala en WhatsApp (Ctrl+V / mantén presionado → Pegar)')
        return
      } catch (e) {
        notify('No se pudo copiar (' + e.message + '), descargando...', 'error')
        descargar()
        return
      }
    }
    descargar()
    } catch (err) { notify('Error generando: ' + err.message, 'error') }
  }

  const cobrarCliente = async (grupo) => {
    const m = prompt(`${grupo.nombre} debe S/${grupo.total.toFixed(2)}. ¿Con qué pagó? (Efectivo/Yape/Plin/Transferencia)`, 'Efectivo')
    if (!m) return
    // Cobra el saldo de cada venta respetando los pagos "Varios"
    let fallas = 0
    for (const v of grupo.ventas) {
      const r = await cobrarSaldo(v, m)   // capa central
      if (!r.ok) fallas++
    }
    if (fallas) { notify(`⚠️ ${fallas} venta(s) no se pudieron cobrar. Revisa y reintenta.`, 'error'); await loadAll(); return }
    notify(`✅ ${grupo.nombre}: S/${grupo.total.toFixed(2)} cobrado`)
    await loadAll()
  }

  // ─── ACCIONES MASIVAS sobre ventas seleccionadas ───
  const [accMasiva, setAccMasiva] = useState(false) // panel de acciones abierto
  const cambiarPagoMasivo = async (metodo) => {
    if (!selV.length) return
    if (!confirm(`¿Cambiar el método de pago de ${selV.length} venta(s) a "${metodo}"?`)) return
    if (metodo === 'Varios') { notify('"Varios" necesita el desglose: edita cada venta', 'error'); return }
    // El saldo se recalcula con la regla central: antes solo cambiaba el método y una
    // venta "Por Pagar" pasada a Efectivo seguía figurando como deuda (y al revés).
    let fallas = 0
    for (const id of selV) {
      const v = (vents || []).find(x => x.id === id)
      if (!v) { fallas++; continue }
      const { saldo } = calcularSaldo(v.total, metodo)
      const { error } = await supabase.from('ventas').update({ metodo_pago: metodo, pago_detalle: null, saldo_pendiente: saldo }).eq('id', id)
      if (error) fallas++
    }
    if (fallas) { notify(`⚠️ ${fallas} venta(s) no se actualizaron`, 'error'); await loadAll(); return }
    notify(`✅ ${selV.length} venta(s) → ${metodo}`)
    setAccMasiva(false); setSelV([]); setModoSelV(false); await loadAll()
  }
  const devueltoMasivo = async (valor) => {
    if (!selV.length) return
    if (!confirm(`¿Marcar ${selV.length} venta(s) como "${valor ? 'Devuelto' : 'Falta devolver'}"?`)) return
    const { error } = await supabase.from('ventas').update({ costo_devuelto: valor }).in('id', selV)
    if (error) { notify('Error: ' + error.message, 'error'); return }
    notify(`✅ ${selV.length} venta(s) actualizadas`)
    setAccMasiva(false); setSelV([]); setModoSelV(false); await loadAll()
  }
  const clienteMasivo = async () => {
    if (!selV.length) return
    // Clientes conocidos desde las ventas cargadas (id + nombre)
    const mapaCli = {}
    ;(vents || []).forEach(v => { if (v.cliente_id && v.clientes?.nombre) mapaCli[v.clientes.nombre.toLowerCase()] = v.cliente_id })
    const nombres = Object.keys(mapaCli).length ? Object.keys(mapaCli).join(', ') : '(escribe el nombre exacto)'
    const nom = prompt(`¿A qué cliente asignar las ${selV.length} venta(s)?\nClientes: ${nombres}`, '')
    if (!nom) return
    const cliId = mapaCli[nom.toLowerCase().trim()]
    if (!cliId) { notify('Cliente no encontrado entre las ventas. Usa la edición individual si es nuevo.', 'error'); return }
    const { error } = await supabase.from('ventas').update({ cliente_id: cliId }).in('id', selV)
    if (error) { notify('Error: ' + error.message, 'error'); return }
    notify(`✅ ${selV.length} venta(s) → ${nom}`)
    setAccMasiva(false); setSelV([]); setModoSelV(false); await loadAll()
  }
  const eliminarMasivo = async () => {
    if (!selV.length) return
    if (!confirm(`¿Enviar ${selV.length} venta(s) a Borrados? Se devolverá su stock. Podrás restaurarlas después.`)) return
    setEliminando(true)
    try {
      for (const id of selV) {
        const v = (vents || []).find(x => x.id === id)
        if (v) await devolverStockDeVenta(v)
      }
      await supabase.from('ventas').update({ anulada: true, anulada_at: new Date().toISOString() }).in('id', selV)
      notify(`🗑️ ${selV.length} venta(s) enviadas a Borrados (stock devuelto)`)
      setAccMasiva(false); setSelV([]); setModoSelV(false); await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setEliminando(false)
  }

  // Agrupación de ventas
  const grupos = (() => {
    if (agrupar === 'detalle') return null
    const mapa = {}
    fl.forEach(v => {
      let clave, etiqueta
      if (agrupar === 'cliente') { clave = v.cliente_id || 'sin'; etiqueta = v.clientes?.nombre || 'Sin cliente' }
      else if (agrupar === 'fecha') { clave = new Date(v.created_at).toLocaleDateString('es-PE'); etiqueta = clave }
      else { clave = v.origen_id || 'sin'; etiqueta = v.origenes?.nombre || 'Sin origen' }
      if (!mapa[clave]) mapa[clave] = { clave, etiqueta, ventas: [], total: 0, ganancia: 0, prendas: 0, orden: 0 }
      mapa[clave].ventas.push(v)
      mapa[clave].total += v.total
      mapa[clave].ganancia += (v.precio_venta_real - v.precio_costo) * v.cantidad
      mapa[clave].prendas += v.cantidad
      const t = new Date(v.created_at).getTime()
      if (t > mapa[clave].orden) mapa[clave].orden = t
    })
    const arr = Object.values(mapa)
    if (agrupar === 'fecha') arr.sort((a, b) => b.orden - a.orden)
    else arr.sort((a, b) => b.total - a.total)
    return arr
  })()

  const exp = () => {
    exportCSV(fl, 'ventas_' + new Date().toISOString().split('T')[0], [
      { k: r => new Date(r.created_at).toLocaleDateString('es-PE'), l: 'Fecha' },
      { k: r => new Date(r.created_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }), l: 'Hora' },
      { k: 'codigo_producto', l: 'Código' }, { k: 'nombre_producto', l: 'Producto' },
      { k: 'cantidad', l: 'Cant' }, { k: 'precio_costo', l: 'P.Costo' },
      { k: 'precio_venta_original', l: 'P.Venta Orig' }, { k: 'precio_venta_real', l: 'P.Venta Real' },
      { k: 'total', l: 'Total' }, { k: r => ((r.precio_venta_real - r.precio_costo) * r.cantidad).toFixed(2), l: 'Ganancia' },
      { k: 'metodo_pago', l: 'Pago' }, { k: 'tipo_entrega', l: 'Entrega' },
      { k: r => r.clientes?.nombre || '', l: 'Cliente' },
      { k: r => r.origenes?.nombre || '', l: 'Origen' },
      { k: r => r.proveedores?.nombre || '', l: 'Proveedor' },
      { k: r => r.costo_devuelto ? 'SI' : 'NO', l: 'Costo devuelto' }
    ]); notify('Exportado')
  }

  const porProducto = Object.values(fl.reduce((acc, v) => {
    const k = v.nombre_producto
    if (!acc[k]) acc[k] = { nombre: k, cant: 0, total: 0 }
    acc[k].cant += v.cantidad; acc[k].total += v.total; return acc
  }, {})).sort((a, b) => b.cant - a.cant).slice(0, 10)

  const porDia = Object.values(fl.reduce((acc, v) => {
    const d = new Date(v.created_at).toLocaleDateString('es-PE', { weekday: 'long' })
    if (!acc[d]) acc[d] = { dia: d, cant: 0, total: 0 }
    acc[d].cant += v.cantidad; acc[d].total += v.total; return acc
  }, {})).sort((a, b) => b.total - a.total)

  const porMetodo = Object.values(fl.reduce((acc, v) => {
    const k = v.metodo_pago || 'Otro'
    if (!acc[k]) acc[k] = { metodo: k, cant: 0, total: 0 }
    acc[k].cant++; acc[k].total += v.total; return acc
  }, {})).sort((a, b) => b.total - a.total)

  const maxDia = porDia[0]?.total || 1
  const maxProd = porProducto[0]?.cant || 1
  const tabStyle = (t) => ({ flex: 1, padding: '8px 0', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: tab === t ? G.gold : '#F5F5F5', color: tab === t ? '#fff' : G.muted })

  const renderVenta = (v) => (<div key={v.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: modoSelV && selV.includes(v.id) ? '2px solid ' + G.gold : '1px solid ' + G.border }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>{modoSelV && <div onClick={() => toggleSelV(v.id)} style={{ flexShrink: 0, width: 24, height: 24, borderRadius: 12, background: selV.includes(v.id) ? G.gold : '#eee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer', marginTop: 2 }}>{selV.includes(v.id) ? '✓' : ''}</div>}<div style={{ flex: 1 }}><p onClick={() => setFotoVenta({ foto: v.productos?.foto_url, nombre: v.nombre_producto, codigo: v.codigo_producto, venta: v })} style={{ fontSize: 13, fontWeight: 700, margin: 0, color: G.gold, cursor: 'pointer', textDecoration: 'underline' }}>{v.nombre_producto}</p><p style={{ fontSize: 10, color: G.muted, margin: '2px 0' }}><span style={{ background: '#EEF2FF', color: '#4338CA', borderRadius: 4, padding: '0 4px', fontWeight: 700 }}>#{v.id}</span> {v.codigo_producto} • {v.cantidad} und • {v.metodo_pago === 'Varios' && Array.isArray(v.pago_detalle) ? '✂️ ' + v.pago_detalle.map(p => p.medio + ' S/' + p.monto).join(' + ') : v.metodo_pago}{v.tipo_entrega === 'Delivery' ? ' • 🛵' : ''}</p><p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{new Date(v.created_at).toLocaleDateString('es-PE')} {new Date(v.created_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}{v.clientes?.nombre ? ' • ' + v.clientes.nombre : ''}</p>{(v.proveedores?.nombre || v.origenes?.nombre) && <p style={{ fontSize: 10, color: G.goldDk, margin: '2px 0 0', fontWeight: 700 }}>{v.proveedores?.nombre ? '🏷️ ' + v.proveedores.nombre : ''}{v.origenes?.nombre ? (v.proveedores?.nombre ? ' • ' : '') + '📋 ' + v.origenes.nombre : ''}</p>}</div><div style={{ textAlign: 'right' }}><p style={{ fontSize: 15, fontWeight: 800, color: G.gold, margin: 0 }}>S/{v.total.toFixed(2)}</p><p style={{ fontSize: 9, color: G.ok, margin: '2px 0 0' }}>+S/{((v.precio_venta_real - v.precio_costo) * v.cantidad).toFixed(2)}</p>{v.precio_venta_real !== v.precio_venta_original && <p style={{ fontSize: 9, color: G.warn, margin: 0 }}>Orig: S/{v.precio_venta_original}</p>}{v.foto_yape && <span style={{ fontSize: 9, color: G.gold }}>📱 Yape</span>}<div style={{ marginTop: 4, display: 'flex', gap: 3, justifyContent: 'flex-end', flexWrap: 'wrap' }}>{saldoDeuda(v) > 0 && <button onClick={() => { const m = prompt('¿Con qué pagó el saldo de S/' + saldoDeuda(v).toFixed(2) + '? (Efectivo/Yape/Plin/Transferencia)', 'Efectivo'); if (m) marcarPagado(v, m) }} style={{ padding: '3px 8px', borderRadius: 6, border: 'none', background: '#FFEDD5', color: '#9A3412', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>💳 Cobrar S/{saldoDeuda(v).toFixed(2)}</button>}<button onClick={() => toggleDevuelto(v)} style={{ padding: '3px 8px', borderRadius: 6, border: 'none', background: v.costo_devuelto ? '#D1FAE5' : '#FEF3C7', color: v.costo_devuelto ? '#065F46' : '#92400E', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>{v.costo_devuelto ? '✓ Devuelto' : '⏳ Falta'}</button><button onClick={() => abrirEdit(v)} style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>✏️</button><button onClick={() => eliminarVenta(v)} disabled={eliminando} style={{ padding: '3px 8px', borderRadius: 6, border: 'none', background: '#FEE2E2', color: G.err, fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>🗑</button></div></div></div></div>)

  return (
    <div>
      <Hdr tit={tit} sec="📋 Ventas" onBack={() => setScr('submenu')} />
      <div style={{ display: 'flex', borderBottom: '2px solid ' + G.goldSf }}>
        <button onClick={() => setTab('lista')} style={tabStyle('lista')}>📋 Lista</button>
        <button onClick={() => setTab('analisis')} style={tabStyle('analisis')}>📊 Análisis</button>
        <button onClick={() => setTab('borrados')} style={tabStyle('borrados')}>🗑️ Borrados{anuladas.length ? ' (' + anuladas.length + ')' : ''}</button>
      </div>
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <div style={{ flex: 1, background: G.gold, borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, margin: 0 }}>Vendido</p><p style={{ color: '#fff', fontSize: 22, fontWeight: 800, margin: 0 }}>S/{tV.toFixed(0)}</p></div>
          <div style={{ flex: 1, background: G.goldDk, borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, margin: 0 }}>Ganancia</p><p style={{ color: '#fff', fontSize: 22, fontWeight: 800, margin: 0 }}>S/{tG.toFixed(0)}</p></div>
        </div>
        <div style={{ background: G.goldLt, borderRadius: 10, padding: '10px 12px', marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: G.goldDk }}>📅 Rango:</span>
          <input type="date" value={desde} onChange={e => setDesde(e.target.value)} style={{ flex: 1, minWidth: 120, padding: '6px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12 }} />
          <span style={{ fontSize: 11, color: G.muted }}>hasta</span>
          <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} style={{ flex: 1, minWidth: 120, padding: '6px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12 }} />
          {(desde || hasta) && <button onClick={() => { setDesde(''); setHasta('') }} style={{ padding: '5px 10px', borderRadius: 8, border: 'none', background: G.err, color: '#fff', fontSize: 11, cursor: 'pointer' }}>✕</button>}
        </div>
        {/* Búsqueda + filtro cliente + pendientes */}
        <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="🔍 Buscar por #id, producto, código o cliente..." style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box', marginBottom: 8 }} />
        <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <select value={filCliente} onChange={e => setFilCliente(e.target.value)} style={{ flex: 1, minWidth: 150, padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12, background: '#fff', color: G.text }}>
            <option value="">👥 Todos los clientes</option>
            {(clis || []).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          <select value={filProveedor} onChange={e => setFilProveedor(e.target.value)} style={{ flex: 1, minWidth: 150, padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12, background: '#fff', color: G.text }}>
            <option value="">🏷️ Todos los proveedores</option>
            {provList.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
          <button onClick={() => setFilPendiente(v => !v)} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid ' + (filPendiente ? G.err : G.border), background: filPendiente ? G.err : '#fff', color: filPendiente ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{filPendiente ? '✓ ' : ''}⏳ Falta devolver</button>
          <button onClick={() => setFilPorPagar(v => !v)} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid ' + (filPorPagar ? '#D97706' : G.border), background: filPorPagar ? '#D97706' : '#fff', color: filPorPagar ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{filPorPagar ? '✓ ' : ''}💳 Por cobrar</button>
        </div>
        {tPend > 0 && (
          <div style={{ background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: 8, padding: '8px 12px', marginBottom: 8, fontSize: 12, color: '#92400E', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span>💰 Costo pendiente de devolver a proveedores: S/{tPend.toFixed(2)}</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button onClick={descargarExcelProv} disabled={genExcelProv}
                style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: genExcelProv ? '#ccc' : '#92400E', color: '#fff', fontSize: 11, fontWeight: 700, cursor: genExcelProv ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                {genExcelProv ? '⏳ Generando…' : '📥 Excel para pagar'}
              </button>
              <button onClick={() => inputPagosRef.current?.click()} disabled={subiendoPagos}
                title="Sube un Excel con los # de venta en la 1ra columna para marcarlas como pagadas al proveedor"
                style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #065F46', background: subiendoPagos ? '#ccc' : '#D1FAE5', color: '#065F46', fontSize: 11, fontWeight: 700, cursor: subiendoPagos ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                {subiendoPagos ? '⏳ Subiendo…' : '✅ Subir pagos'}
              </button>
              <input ref={inputPagosRef} type="file" accept=".xlsx,.xls" onChange={onElegirExcelPagos} style={{ display: 'none' }} />
            </div>
          </div>
        )}
        <div style={{ marginBottom: 8 }}>
          <button onClick={descargarExcelVar} disabled={genExcelVar}
            style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #1F4E78', background: genExcelVar ? '#ccc' : '#fff', color: '#1F4E78', fontSize: 11, fontWeight: 700, cursor: genExcelVar ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
            {genExcelVar ? '⏳ Generando…' : '📊 Variaciones de costo (vs origen)'}
          </button>
        </div>
        {tPorCobrar > 0 && (
          <div onClick={() => setVerDeben(true)} style={{ background: '#FFEDD5', border: '1px solid #D97706', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: 12, color: '#9A3412', fontWeight: 700, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>💳 Te deben (fiado / por pagar): S/{tPorCobrar.toFixed(2)}</span>
            <span style={{ fontSize: 11, textDecoration: 'underline' }}>Ver quién →</span>
          </div>
        )}
        {tab === 'lista' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: G.muted }}>{fl.length} ventas{modoSelV && selV.length ? ` · ${selV.length} sel.` : ''}</span>
              <button onClick={() => { setModoSelV(m => !m); setSelV([]); setAccMasiva(false) }} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid ' + (modoSelV ? G.gold : G.border), background: modoSelV ? G.gold : 'transparent', color: modoSelV ? '#fff' : G.text, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{modoSelV ? '✕ Cancelar' : '☑️ Seleccionar'}</button>
              <button onClick={exp} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>📥 Excel</button>
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
              {[['detalle','📋 Detallado'],['cliente','👥 Cliente'],['fecha','📅 Fecha'],['origen','📦 Origen']].map(([k,lbl]) => (
                <button key={k} onClick={() => setAgrupar(k)} style={{ padding: '6px 12px', borderRadius: 16, border: '1px solid ' + (agrupar === k ? G.gold : G.border), background: agrupar === k ? G.gold : '#fff', color: agrupar === k ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{lbl}</button>
              ))}
            </div>

            {/* ── BARRA DE ACCIONES MASIVAS (modo selección con ventas elegidas) ── */}
            {modoSelV && selV.length > 0 && (
              <div style={{ background: G.goldLt, border: '1px solid ' + G.gold, borderRadius: 12, padding: 12, marginBottom: 12, position: 'sticky', top: 0, zIndex: 20 }}>
                <p style={{ fontSize: 12, fontWeight: 800, color: G.goldDk, margin: '0 0 8px' }}>⚡ {selV.length} venta(s) seleccionada(s) — acciones:</p>
                {/* Cambiar método de pago */}
                <p style={{ fontSize: 11, fontWeight: 700, color: G.muted, margin: '0 0 4px' }}>💳 Cambiar método de pago a:</p>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                  {['Por Pagar', 'Efectivo', 'Yape', 'Plin', 'Transferencia'].map(m => (
                    <button key={m} onClick={() => cambiarPagoMasivo(m)}
                      style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: m === 'Por Pagar' ? '#D97706' : G.gold, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                      {m === 'Por Pagar' ? '💳 Por cobrar' : m}
                    </button>
                  ))}
                </div>
                {/* Otras acciones */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button onClick={enviarLiquidacion} style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: '#4338CA', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>📤 Liquidación</button>
                  <button onClick={() => devueltoMasivo(true)} style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: '#D1FAE5', color: '#065F46', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>✓ Marcar devuelto</button>
                  <button onClick={() => devueltoMasivo(false)} style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: '#FEF3C7', color: '#92400E', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>⏳ Falta devolver</button>
                  <button onClick={clienteMasivo} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>👥 Asignar cliente</button>
                  <button onClick={eliminarMasivo} disabled={eliminando} style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: '#FEE2E2', color: G.err, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🗑️ Enviar a Borrados</button>
                </div>
                <div style={{ marginTop: 8, display: 'flex', gap: 10 }}>
                  <button onClick={() => setSelV(fl.map(v => v.id))} style={{ background: 'none', border: 'none', color: G.gold, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Seleccionar todas ({fl.length})</button>
                  <button onClick={() => setSelV([])} style={{ background: 'none', border: 'none', color: G.err, fontSize: 11, cursor: 'pointer' }}>Ninguna</button>
                </div>
              </div>
            )}
            {fl.length === 0 ? <div style={{ textAlign: 'center', padding: 40, color: G.muted }}><p style={{ fontSize: 32 }}>📋</p><p>No hay ventas</p></div>
              : agrupar === 'detalle' ? fl.map(v => renderVenta(v))
              : (grupos || []).map(g => (
                <div key={g.clave} style={{ marginBottom: 8 }}>
                  <div onClick={() => toggleGrupo(g.clave)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: G.goldLt, borderRadius: 10, padding: '10px 14px', cursor: 'pointer', border: '1px solid ' + G.border }}>
                    <div><p style={{ fontSize: 13, fontWeight: 800, margin: 0, color: G.text }}>{gruposAbiertos[g.clave] ? '▼ ' : '▶ '}{g.etiqueta}</p><p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>{g.ventas.length} ventas • {g.prendas} prendas</p></div>
                    <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: 8 }}>
                      {modoSelV && <button onClick={(e) => { e.stopPropagation(); const ids = g.ventas.map(v => v.id); const todos = ids.every(id => selV.includes(id)); setSelV(s => todos ? s.filter(x => !ids.includes(x)) : [...new Set([...s, ...ids])]) }} style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 10, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>☑ Todo</button>}
                      <div><p style={{ fontSize: 15, fontWeight: 900, color: G.gold, margin: 0 }}>S/{g.total.toFixed(2)}</p><p style={{ fontSize: 10, color: G.ok, margin: 0, fontWeight: 700 }}>+S/{g.ganancia.toFixed(2)}</p></div>
                    </div>
                  </div>
                  {gruposAbiertos[g.clave] && <div style={{ marginTop: 6, paddingLeft: 6 }}>{g.ventas.map(v => renderVenta(v))}</div>}
                </div>
              ))}
          </>
        )}
        {tab === 'analisis' && (
          <>
            <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 10px', color: G.text }}>🏆 Productos más vendidos</p>
            {porProducto.length === 0 ? <p style={{ color: G.muted, fontSize: 13 }}>Sin datos</p>
              : porProducto.map((p, i) => (<div key={p.nombre} style={{ marginBottom: 8 }}><div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}><span style={{ fontSize: 12, fontWeight: 600 }}>{i + 1}. {p.nombre}</span><span style={{ fontSize: 12, color: G.gold, fontWeight: 700 }}>{p.cant} und · S/{p.total.toFixed(0)}</span></div><div style={{ height: 6, background: '#F0F0F0', borderRadius: 3 }}><div style={{ height: '100%', width: (p.cant / maxProd * 100) + '%', background: G.gold, borderRadius: 3 }} /></div></div>))}
            <p style={{ fontSize: 13, fontWeight: 700, margin: '20px 0 10px', color: G.text }}>📅 Días con más ventas</p>
            {porDia.length === 0 ? <p style={{ color: G.muted, fontSize: 13 }}>Sin datos</p>
              : porDia.map(d => (<div key={d.dia} style={{ marginBottom: 8 }}><div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}><span style={{ fontSize: 12, fontWeight: 600, textTransform: 'capitalize' }}>{d.dia}</span><span style={{ fontSize: 12, color: G.goldDk, fontWeight: 700 }}>S/{d.total.toFixed(0)} · {d.cant} ventas</span></div><div style={{ height: 6, background: '#F0F0F0', borderRadius: 3 }}><div style={{ height: '100%', width: (d.total / maxDia * 100) + '%', background: G.goldDk, borderRadius: 3 }} /></div></div>))}
            <p style={{ fontSize: 13, fontWeight: 700, margin: '20px 0 10px', color: G.text }}>💳 Método de pago</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {porMetodo.map(m => (<div key={m.metodo} style={{ background: G.goldLt, borderRadius: 10, padding: '10px 14px', textAlign: 'center', minWidth: 100 }}><p style={{ fontSize: 18, margin: 0 }}>{m.metodo === 'Efectivo' ? '💵' : '📱'}</p><p style={{ fontSize: 12, fontWeight: 700, margin: '4px 0 2px' }}>{m.metodo}</p><p style={{ fontSize: 11, color: G.gold, fontWeight: 800, margin: 0 }}>S/{m.total.toFixed(0)}</p><p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{m.cant} ventas</p></div>))}
            </div>
          </>
        )}

        {tab === 'borrados' && (
          <>
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, padding: 10, marginBottom: 10 }}>
              <p style={{ fontSize: 12, fontWeight: 800, color: '#991B1B', margin: 0 }}>🗑️ Ventas borradas ({anuladas.length})</p>
              <p style={{ fontSize: 10, color: G.muted, margin: '3px 0 0' }}>De la más reciente a la más antigua. ♻️ Restaurar la devuelve a tu historial y descuenta el stock de nuevo.</p>
            </div>
            {anuladas.length === 0 ? <p style={{ color: G.muted, fontSize: 13, textAlign: 'center', padding: 20 }}>No hay ventas borradas</p>
              : anuladas.map(v => (
                <div key={v.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: '1px solid ' + G.border, opacity: 0.95 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <p style={{ fontSize: 13, fontWeight: 700, margin: 0, color: G.text, textDecoration: 'line-through' }}>{v.nombre_producto}</p>
                      <p style={{ fontSize: 10, color: G.muted, margin: '2px 0' }}>{v.codigo_producto} • {v.cantidad} und • {v.metodo_pago}</p>
                      <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>Vendida: {new Date(v.created_at).toLocaleDateString('es-PE')} {new Date(v.created_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}{v.clientes?.nombre ? ' • ' + v.clientes.nombre : ''}</p>
                      {v.anulada_at && <p style={{ fontSize: 10, color: '#B91C1C', margin: '2px 0 0' }}>🗑️ Borrada: {new Date(v.anulada_at).toLocaleDateString('es-PE')} {new Date(v.anulada_at).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}</p>}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <p style={{ fontSize: 15, fontWeight: 800, color: G.muted, margin: 0, textDecoration: 'line-through' }}>S/{(v.total || 0).toFixed(2)}</p>
                      <div style={{ marginTop: 6, display: 'flex', gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button onClick={() => restaurarVenta(v)} disabled={eliminando} style={{ padding: '5px 10px', borderRadius: 6, border: 'none', background: '#D1FAE5', color: '#065F46', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}>♻️ Restaurar</button>
                        <button onClick={() => borrarDefinitivo(v)} disabled={eliminando} style={{ padding: '5px 10px', borderRadius: 6, border: 'none', background: '#FEE2E2', color: G.err, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>✕ Definitivo</button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
          </>
        )}

        {verDeben && (
          <div onClick={() => setVerDeben(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 156, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 400, maxHeight: '90vh', overflow: 'auto' }}>
              <div style={{ background: '#D97706', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
                <div><p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>💳 Quién te debe</p><p style={{ color: 'rgba(255,255,255,0.9)', fontSize: 11, margin: 0 }}>Total: S/{tPorCobrar.toFixed(2)}</p></div>
                <button onClick={() => setVerDeben(false)} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ padding: 14 }}>
                {debenPorCliente.map(g => (
                  <div key={g.clave} style={{ marginBottom: 8, border: '1px solid ' + G.border, borderRadius: 10, overflow: 'hidden' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', background: '#FFF7ED' }}>
                      <div onClick={() => setDebenAbierto(s => ({ ...s, [g.clave]: !s[g.clave] }))} style={{ flex: 1, cursor: 'pointer' }}>
                        <p style={{ fontSize: 13, fontWeight: 800, margin: 0, color: G.text }}>{debenAbierto[g.clave] ? '▼ ' : '▶ '}{g.nombre}</p>
                        <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{g.ventas.length} prenda(s)</p>
                      </div>
                      <span style={{ fontSize: 16, fontWeight: 900, color: '#9A3412', marginRight: 8 }}>S/{g.total.toFixed(2)}</span>
                      <button onClick={() => cobrarCliente(g)} style={{ padding: '6px 10px', borderRadius: 8, border: 'none', background: G.ok, color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>💰 Cobrar todo</button>
                    </div>
                    {debenAbierto[g.clave] && (
                      <div style={{ padding: '4px 12px 8px' }}>
                        {g.ventas.map(v => (
                          <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '4px 0', borderTop: '1px solid ' + G.border }}>
                            <span>{v.nombre_producto} ({v.codigo_producto})</span>
                            <span style={{ fontWeight: 700 }}>S/{v.total.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {fotoVenta && (
          <div onClick={() => { setFotoVenta(null); setCandidatos(null); setBuscarKw(''); setColorSel('') }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 155, padding: 12 }}>
            <style>{`
              .lc-vmodal { display:flex; gap:14px; }
              .lc-vcol-foto { flex:0 0 42%; max-width:42%; position:sticky; top:0; align-self:flex-start; }
              .lc-vcol-cand { flex:1 1 58%; min-width:0; }
              .lc-cand-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
              @media (max-width:640px){
                .lc-vmodal { flex-direction:column; }
                .lc-vcol-foto { flex:none; max-width:none; width:100%; position:static; }
                .lc-cand-grid { grid-template-columns:1fr; }
              }
            `}</style>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 16, width: '100%', maxWidth: fotoVenta.venta ? 820 : 380, maxHeight: '92vh', overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div><p style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>{fotoVenta.nombre}</p><p style={{ fontSize: 11, color: G.muted, margin: 0 }}>{fotoVenta.codigo}</p></div>
                <button onClick={() => { setFotoVenta(null); setCandidatos(null); setBuscarKw(''); setColorSel('') }} style={{ background: G.goldLt, border: 'none', borderRadius: 8, width: 30, height: 30, color: G.goldDk, fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>

              <div className="lc-vmodal">
                {/* IZQUIERDA: foto de la venta (fija) */}
                <div className="lc-vcol-foto">
                  <p style={{ fontSize: 11, fontWeight: 700, color: G.muted, margin: '0 0 6px' }}>📷 Venta (la que vendiste)</p>
                  {fotoVenta.foto
                    ? <img src={fotoVenta.foto} alt="" style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: 12, background: G.goldLt }} />
                    : <div style={{ width: '100%', height: 200, background: G.goldLt, borderRadius: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: G.muted }}><span style={{ fontSize: 48, opacity: 0.3 }}>📦</span><p style={{ fontSize: 12, marginTop: 8 }}>Sin foto</p></div>}
                </div>

                {/* DERECHA: buscador + candidatos para comparar */}
                {fotoVenta.venta && (
                  <div className="lc-vcol-cand">
                    <p style={{ fontSize: 12, fontWeight: 800, color: G.goldDk, margin: '0 0 6px' }}>🔍 Busca el producto real y compáralo</p>
                    <p style={{ fontSize: 10, color: G.muted, margin: '0 0 8px' }}>Escribe una palabra (ej: safari) y/o elige el color. Compara con la foto de la izquierda.</p>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input value={buscarKw} onChange={e => setBuscarKw(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') buscarSimilares() }}
                        placeholder="Palabra clave..." style={{ flex: 1, padding: '9px 12px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13 }} />
                      <button onClick={buscarSimilares} disabled={buscando} style={{ padding: '9px 14px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{buscando ? '...' : '🔍 Buscar'}</button>
                    </div>

                    {/* Filtro por color registrado */}
                    {candidatos && candidatos.length > 0 && (() => {
                      const colores = [...new Set(candidatos.map(p => p.color).filter(Boolean))]
                      if (colores.length < 2) return null
                      return (
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: G.muted }}>Color:</span>
                          {colorSel && <button onClick={() => setColorSel('')} style={{ padding: '4px 10px', borderRadius: 14, border: '1px solid ' + G.border, background: '#fff', color: G.err, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>✕ Todos</button>}
                          {colores.map(c => (
                            <button key={c} onClick={() => setColorSel(colorSel === c ? '' : c)}
                              style={{ padding: '4px 10px', borderRadius: 14, border: '1px solid ' + (colorSel === c ? G.gold : G.border), background: colorSel === c ? G.gold : '#fff', color: colorSel === c ? '#fff' : G.text, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{c}</button>
                          ))}
                        </div>
                      )
                    })()}

                    {candidatos && (() => {
                      const vis = candidatos.filter(p => !colorSel || p.color === colorSel)
                      return (
                        <>
                          <p style={{ fontSize: 10, color: G.muted, margin: '10px 0 6px' }}>{vis.length} resultado(s) — toca "Es este" en el correcto:</p>
                          <div className="lc-cand-grid">
                            {vis.map(p => (
                              <div key={p.id} style={{ border: '1px solid ' + G.border, borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
                                {p.foto_url
                                  ? <img src={p.foto_url} alt="" style={{ width: '100%', aspectRatio: '1/1', objectFit: 'cover', display: 'block', background: G.goldLt }} />
                                  : <div style={{ width: '100%', aspectRatio: '1/1', background: G.goldLt, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 36, opacity: .3 }}>📦</span></div>}
                                <div style={{ padding: 8 }}>
                                  <p style={{ fontSize: 11, fontWeight: 700, margin: 0 }}><span style={{ color: G.muted }}>#{p.codigo}</span> {p.nombre}</p>
                                  <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 6px' }}>Stock: {p.cantidad} {p.color ? '• ' + p.color : ''} • S/{p.precio_venta}</p>
                                  <button onClick={() => asignarProducto(p)} disabled={buscando} style={{ width: '100%', padding: '8px', borderRadius: 8, border: 'none', background: G.ok, color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>✓ Es este</button>
                                </div>
                              </div>
                            ))}
                          </div>
                          {vis.length === 0 && <p style={{ fontSize: 12, color: G.muted, textAlign: 'center', padding: 10 }}>Nada con ese filtro</p>}
                        </>
                      )
                    })()}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {editV && (
          <div onClick={() => setEditV(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 150, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 400, maxHeight: '92vh', overflow: 'auto' }}>
              <div style={{ background: G.gold, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
                <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>✏️ Editar venta</p>
                <button onClick={() => setEditV(null)} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ padding: 16 }}>
                <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 2px' }}>{editV.nombre_producto}</p>
                <p style={{ fontSize: 10, color: G.muted, margin: '0 0 12px' }}>{editV.codigo_producto} • Costo: S/{editV.precio_costo}</p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Cantidad</label><input type="number" value={ef.cantidad} onChange={e => setEf(s => ({ ...s, cantidad: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} /></div>
                  <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Precio venta</label><input type="number" value={ef.precio_venta_real} onChange={e => setEf(s => ({ ...s, precio_venta_real: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} /></div>
                </div>
                <div style={{ marginTop: 8 }}>
                  <label style={{ fontSize: 11, color: G.muted }}>Costo (lo que te costó)</label>
                  <input type="number" value={ef.precio_costo} onChange={e => setEf(s => ({ ...s, precio_costo: e.target.value }))} placeholder="0" style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box' }} />
                </div>
                {editV.productos?.es_generico && (
                  <div style={{ marginTop: 8, background: '#FFFBEB', border: '1px dashed ' + G.gold, borderRadius: 8, padding: 8 }}>
                    <label style={{ fontSize: 11, color: G.goldDk, fontWeight: 700 }}>🔀 Redireccionar a origen (descuenta del lote)</label>
                    <select value={ef.origen_id} onChange={e => setEf(s => ({ ...s, origen_id: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', marginTop: 4, boxSizing: 'border-box' }}>
                      <option value="">— Sin origen —</option>
                      {(orisAll || []).map(o => <option key={o.id} value={o.id}>{o.nombre} (quedan {o.cantidad ?? 0})</option>)}
                    </select>
                    <p style={{ fontSize: 10, color: G.muted, margin: '4px 0 0' }}>Solo venta rápida. Al guardar, descuenta la cantidad de este origen (y devuelve al anterior si lo cambias).</p>
                  </div>
                )}
                {editV.productos?.es_generico && (
                  <div style={{ marginTop: 8, background: '#EEF2FF', border: '1px dashed #6366F1', borderRadius: 8, padding: 8 }}>
                    <label style={{ fontSize: 11, color: '#4338CA', fontWeight: 700 }}>🔗 Reasignar a producto real del catálogo</label>
                    <input value={ef.buscarProd} onChange={e => setEf(s => ({ ...s, buscarProd: e.target.value, reasignar_producto_id: '' }))} placeholder="Buscar por código o nombre..." style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, marginTop: 4, boxSizing: 'border-box' }} />
                    {ef.buscarProd && ef.buscarProd.length >= 2 && !ef.reasignar_producto_id && (
                      <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid ' + G.border, borderRadius: 8, marginTop: 4, background: '#fff' }}>
                        {(allProds || []).filter(p => !p.es_generico && ((p.nombre || '').toLowerCase().includes(ef.buscarProd.toLowerCase()) || (p.codigo || '').toLowerCase().includes(ef.buscarProd.toLowerCase()))).slice(0, 15).map(p => (
                          <div key={p.id} onClick={() => setEf(s => ({ ...s, reasignar_producto_id: String(p.id), buscarProd: p.codigo + ' · ' + p.nombre }))} style={{ padding: '7px 10px', borderBottom: '1px solid #f0f0f0', cursor: 'pointer', fontSize: 12 }}>
                            <b>{p.codigo}</b> · {p.nombre} <span style={{ color: G.muted }}>(stock {p.cantidad ?? 0})</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {ef.reasignar_producto_id && <p style={{ fontSize: 11, color: '#059669', fontWeight: 700, margin: '6px 0 0' }}>✓ Se reasignará a: {ef.buscarProd} · <span onClick={() => setEf(s => ({ ...s, reasignar_producto_id: '', buscarProd: '' }))} style={{ color: G.err, cursor: 'pointer', textDecoration: 'underline' }}>quitar</span></p>}
                    <p style={{ fontSize: 10, color: G.muted, margin: '4px 0 0' }}>Liga esta venta a la prenda real: descuenta su stock y devuelve lo del origen. Ya no será genérica.</p>
                  </div>
                )}
                <p style={{ fontSize: 10, color: G.warn, margin: '4px 0 10px' }}>⚠️ Cambiar la cantidad ajusta el stock. El costo afecta la ganancia.</p>
                <label style={{ fontSize: 11, color: G.muted }}>Cliente</label>
                <select value={ef.cliente_id} onChange={e => setEf(s => ({ ...s, cliente_id: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', marginBottom: 8, boxSizing: 'border-box' }}>
                  <option value="">— Sin cliente —</option>
                  {(clis || []).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Método pago</label>
                    <select value={ef.metodo_pago} onChange={e => setEf(s => ({ ...s, metodo_pago: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', boxSizing: 'border-box' }}>
                      <option value="">—</option><option value="Efectivo">Efectivo</option><option value="Yape">Yape</option><option value="Plin">Plin</option><option value="Transferencia">Transferencia</option><option value="Por Pagar">Por Pagar (fiado)</option><option value="Varios">✂️ Varios (dividir)</option></select></div>
                  <div style={{ flex: 1 }}><label style={{ fontSize: 11, color: G.muted }}>Entrega</label>
                    <select value={ef.tipo_entrega} onChange={e => setEf(s => ({ ...s, tipo_entrega: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, background: '#fff', boxSizing: 'border-box' }}>
                      <option value="">—</option><option value="Tienda">Tienda</option><option value="Delivery">Delivery</option></select></div>
                </div>
                {ef.metodo_pago === 'Varios' && (() => {
                  const totalVenta = (parseFloat(ef.precio_venta_real) || 0) * (parseInt(ef.cantidad) || 0)
                  const asignado = (ef.pagos || []).reduce((s, p) => s + (parseFloat(p.monto) || 0), 0)
                  const falta = +(totalVenta - asignado).toFixed(2)
                  const ok = Math.abs(falta) < 0.01
                  return (
                    <div style={{ background: '#F9FAFB', border: '1px solid ' + G.border, borderRadius: 10, padding: 10, margin: '8px 0' }}>
                      <p style={{ fontSize: 11, color: G.muted, margin: '0 0 6px' }}>Dividir S/{totalVenta.toFixed(2)} en varios medios:</p>
                      {(ef.pagos || []).map((p, i) => (
                        <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                          <select value={p.medio} onChange={e => setEf(s => ({ ...s, pagos: s.pagos.map((x, j) => j === i ? { ...x, medio: e.target.value } : x) }))} style={{ flex: 1, padding: '8px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 12, background: '#fff' }}>
                            {['Efectivo', 'Yape', 'Plin', 'Transferencia', 'Por Pagar'].map(m => <option key={m} value={m}>{m === 'Por Pagar' ? '⏳ Por Pagar' : m}</option>)}
                          </select>
                          <input type="number" inputMode="decimal" placeholder="S/" value={p.monto} onChange={e => setEf(s => ({ ...s, pagos: s.pagos.map((x, j) => j === i ? { ...x, monto: e.target.value } : x) }))} style={{ width: 90, padding: '8px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 12, boxSizing: 'border-box' }} />
                          {(ef.pagos || []).length > 1 && <button onClick={() => setEf(s => ({ ...s, pagos: s.pagos.filter((_, j) => j !== i) }))} style={{ padding: '0 10px', borderRadius: 7, border: 'none', background: '#FEE2E2', color: '#B91C1C', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>✕</button>}
                        </div>
                      ))}
                      {falta > 0.009 && <button onClick={() => setEf(s => ({ ...s, pagos: [...(s.pagos || []), { medio: 'Efectivo', monto: falta.toFixed(2) }] }))} style={{ width: '100%', padding: 8, borderRadius: 7, border: '1px dashed ' + G.border, background: '#fff', color: G.muted, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 6 }}>+ Agregar medio (falta S/{falta.toFixed(2)})</button>}
                      <div style={{ textAlign: 'center', fontSize: 12, fontWeight: 800, color: ok ? '#059669' : (falta < 0 ? '#B91C1C' : '#D97706') }}>
                        {ok ? '✓ Cuadra S/' + totalVenta.toFixed(2) : (falta > 0 ? 'Falta asignar S/' + falta.toFixed(2) : 'Te pasaste S/' + Math.abs(falta).toFixed(2))}
                      </div>
                    </div>
                  )
                })()}
                <label style={{ fontSize: 11, color: G.muted, display: 'block', marginTop: 8 }}>Fecha de venta</label>
                <input type="date" value={ef.fecha} onChange={e => setEf(s => ({ ...s, fecha: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box', marginBottom: 8 }} />
                <label style={{ fontSize: 11, color: G.muted, display: 'block' }}>Nota</label>
                <input value={ef.nota} onChange={e => setEf(s => ({ ...s, nota: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, boxSizing: 'border-box', marginBottom: 10 }} />
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: G.text, cursor: 'pointer', background: G.goldLt, padding: 10, borderRadius: 8, marginBottom: 12 }}>
                  <input type="checkbox" checked={ef.costo_devuelto} onChange={e => setEf(s => ({ ...s, costo_devuelto: e.target.checked }))} style={{ width: 18, height: 18 }} />
                  Ya devolví el costo al proveedor
                </label>
                <button onClick={guardarEdit} disabled={guardandoV} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>{guardandoV ? '⏳ Guardando...' : '💾 Guardar cambios'}</button>
                <button onClick={() => setEditV(null)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
              </div>
            </div>
          </div>
        )}

        {modoSelV && selV.length > 0 && (
          <div style={{ position: 'fixed', bottom: 80, left: 0, right: 0, background: '#fff', borderTop: '1px solid ' + G.border, padding: 12, boxShadow: '0 -2px 12px rgba(0,0,0,0.12)', zIndex: 60 }}>
            <button onClick={enviarLiquidacion} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: '#25D366', color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>📋 Copiar liquidación ({selV.length})</button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ═══ SECCIONES ═══ */
export function SeccionesScr(P) {
  const { eid, tit, secciones, notify, loadAll, setScr, consign } = P
  const [showAdd, setShowAdd] = useState(false)
  const [editId, setEditId] = useState(null)
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const formRef = useRef(null)

  const abrir = (s) => {
    if (s) { setEditId(s.id); setNombre(s.nombre); setDescripcion(s.descripcion || '') }
    else { setEditId(null); setNombre(''); setDescripcion('') }
    setShowAdd(true)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const guardar = async () => {
    if (!nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    if (editId) {
      await supabase.from('secciones').update({ nombre: nombre.trim(), descripcion: descripcion || null }).eq('id', editId)
      notify('Sección actualizada')
    } else {
      let tercero_id = consign?.tercero_id || null
      if (consign && !tercero_id) { const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle(); tercero_id = t?.id || null }
      await supabase.from('secciones').insert({ empresa_id: eid, nombre: nombre.trim(), descripcion: descripcion || null, tercero_id })
      notify('Sección creada')
    }
    setShowAdd(false); setEditId(null); setNombre(''); setDescripcion('')
    await loadAll()
  }

  const eliminar = async (s) => {
    if (s.nombre === 'General') { notify('No puedes eliminar la sección General', 'error'); return }
    const { data } = await supabase.from('productos').select('id').eq('seccion_id', s.id).eq('activo', true).limit(1)
    if (data?.length > 0) { notify('Tiene productos asignados. Muévelos primero.', 'error'); return }
    if (!confirm('¿Eliminar sección ' + s.nombre + '?')) return
    await supabase.from('secciones').update({ activo: false }).eq('id', s.id)
    notify('Eliminada'); await loadAll()
  }

  return (
    <div>
      <Hdr tit={tit} sec="🗂️ Secciones" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <p style={{ fontSize: 11, color: G.muted, margin: '0 0 12px' }}>Define las zonas o exhibidores de tu tienda para ubicar tus productos.</p>
        <button onClick={() => abrir(null)} style={{ width: '100%', padding: 12, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', color: G.gold, fontWeight: 700, fontSize: 13, marginBottom: 12 }}>
          ➕ Nueva sección
        </button>
        {showAdd && (
          <div ref={formRef}>
            <Crd title={editId ? 'Editar sección' : 'Nueva sección'}>
              <label style={{ fontSize: 11, color: G.muted }}>Nombre *</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Estante 1, Exhibidor Entrada..." style={iS(G)} />
              <label style={{ fontSize: 11, color: G.muted }}>Descripción (opcional)</label>
              <input value={descripcion} onChange={e => setDescripcion(e.target.value)} placeholder="Ej: Perchero lado izquierdo entrada" style={iS(G)} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setShowAdd(false); setEditId(null) }} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
                <button onClick={guardar} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{editId ? 'Actualizar' : 'Guardar'}</button>
              </div>
            </Crd>
          </div>
        )}
        {secciones.map(s => (
          <div key={s.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 6, border: '1px solid ' + G.border }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>🗂️ {s.nombre}</p>
                  {s.nombre === 'General' && <span style={{ fontSize: 9, background: G.goldSf, color: G.goldDk, padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>Por defecto</span>}
                </div>
                {s.descripcion && <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>{s.descripcion}</p>}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button onClick={() => abrir(s)} style={{ background: G.goldSf, color: G.goldDk, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>Editar</button>
                {s.nombre !== 'General' && <button onClick={() => eliminar(s)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 6, padding: '5px 8px', cursor: 'pointer', fontSize: 10 }}>🗑</button>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══ PEDIDOS ONLINE ═══ */
export function PedidosScr(P) {
  const { eid, lid, tit, notify, loadAll, setScr, consign } = P
  const [pedidos, setPedidos] = useState([])
  const [cargando, setCargando] = useState(true)
  const [fotoVer, setFotoVer] = useState(null)
  const [verPed, setVerPed] = useState(null) // {items:[{titulo, img}], idx} para navegar imágenes de un pedido de catálogo
  const [modalConfirm, setModalConfirm] = useState(null) // pedido a confirmar
  const [entregado, setEntregado] = useState(null) // true/false
  const [procesando, setProcesando] = useState(false)

  const [verProducto, setVerProducto] = useState(null) // producto a visualizar

  const cargarPedidos = async () => {
    let q = supabase.from('pedidos').select('*').eq('empresa_id', eid)
    // Consignante (ej: Yoselin): solo los pedidos que incluyen productos suyos
    if (consign) q = q.eq('consignante_id', consign.id)
    const { data } = await q.order('created_at', { ascending: false })
    const peds = data || []
    // Cargar items (código + producto) de los pedidos tipo carrito
    const idsCarrito = peds.filter(p => p.tipo_pedido === 'carrito').map(p => p.id)
    let itemsPorPedido = {}
    if (idsCarrito.length) {
      const { data: its } = await supabase.from('pedido_items')
        .select('pedido_id, producto_id, codigo, nombre, cantidad').in('pedido_id', idsCarrito)
      for (const it of (its || [])) {
        (itemsPorPedido[it.pedido_id] = itemsPorPedido[it.pedido_id] || []).push(it)
      }
    }
    // también cargar items de los pedidos de catálogo (para ver qué marcó el cliente)
    const idsCatalogo = peds.filter(p => p.tipo_pedido === 'catalogo').map(p => p.id)
    if (idsCatalogo.length) {
      const { data: its } = await supabase.from('pedido_items')
        .select('pedido_id, producto_id, codigo, nombre, cantidad, nota').in('pedido_id', idsCatalogo)
      for (const it of (its || [])) {
        (itemsPorPedido[it.pedido_id] = itemsPorPedido[it.pedido_id] || []).push(it)
      }
    }
    setPedidos(peds.map(p => ({ ...p, _items: itemsPorPedido[p.id] || null })))
    setCargando(false)
  }
  const [fTipo, setFTipo] = useState('') // '' todos, 'catalogo', 'normal'
  const [ocultarCancelados, setOcultarCancelados] = useState(true) // por defecto no mostrar cancelados

  useEffect(() => { cargarPedidos() }, [])

  // Abrir la ficha de un producto por código o id (para ver la prenda)
  const abrirProducto = async ({ codigo, producto_id }) => {
    let q = supabase.from('productos').select('*,categorias(nombre),lineas(nombre)').eq('empresa_id', eid)
    const { data } = producto_id
      ? await q.eq('id', producto_id).maybeSingle()
      : await q.eq('codigo', codigo).maybeSingle()
    if (data) setVerProducto(data)
    else notify('Producto no encontrado (quizás fue eliminado)', 'error')
  }

  /* ── Descontar stock de un producto (ATÓMICO, con candado) ── */
  const descontarStock = async (productoId, cantidad) => {
    const { data: prod } = await supabase.from('productos').select('equivalente_granel, origen_id, sin_stock').eq('id', productoId).single()
    if (!prod) return
    if (prod.sin_stock) return  // Producto "bajo pedido": no descuenta stock
    if (prod.equivalente_granel && prod.origen_id) {
      await supabase.rpc('descontar_stock_granel', { p_origen_id: prod.origen_id, p_descuento: prod.equivalente_granel * cantidad })
    } else {
      await supabase.rpc('descontar_stock_producto', { p_producto_id: productoId, p_cantidad: cantidad })
    }
  }

  /* ── Confirmar pedido → crear venta(s) + descontar stock ── */
  const confirmarPedido = async () => {
    if (entregado === null) { notify('Indica si ya entregaste el producto', 'error'); return }
    setProcesando(true)
    const p = modalConfirm
    try {
      const tipoEntrega = entregado ? 'entregado' : 'por entregar'

      if (p.tipo_pedido === 'carrito') {
        // Carrito: leer items del pedido
        const { data: items } = await supabase.from('pedido_items').select('*,productos(precio_costo,equivalente_granel,origen_id,cantidad)').eq('pedido_id', p.id)
        for (const item of (items || [])) {
          const rv = await registrarVenta({
            producto_id: item.producto_id,
            codigo_producto: item.codigo,
            nombre_producto: item.nombre,
            precio_costo: item.productos?.precio_costo || 0,
            precio_venta: item.precio_venta,
            precio_venta_real: item.precio_venta,
            cantidad: item.cantidad,
            metodo_pago: 'Yape',
            tipo_entrega: tipoEntrega,
            estado: tipoEntrega,
            nota: p.nota || null
          }, { eid, consign }, { descontarStock: false })
          if (!rv.ok) throw new Error('Error venta: ' + rv.error)
          if (item.producto_id) await descontarStock(item.producto_id, item.cantidad)
        }
      } else {
        // Pedido individual
        const { data: prod } = await supabase.from('productos').select('id,codigo,precio_costo,equivalente_granel,origen_id,cantidad').eq('codigo', p.codigo_producto).eq('empresa_id', eid).single()
        const rv = await registrarVenta({
          producto_id: prod?.id || p.producto_id,
          codigo_producto: p.codigo_producto,
          nombre_producto: p.nombre_producto,
          precio_costo: prod?.precio_costo || 0,
          precio_venta: p.precio_venta,
          precio_venta_real: p.precio_venta,
          cantidad: 1,
          metodo_pago: 'Yape',
          tipo_entrega: tipoEntrega,
          estado: tipoEntrega,
          nota: p.nota || null
        }, { eid, consign }, { descontarStock: false })
        if (!rv.ok) throw new Error('Error venta: ' + rv.error)
        if (prod?.id) await descontarStock(prod.id, 1)
      }

      // Actualizar pedido a verificado
      await supabase.from('pedidos').update({ estado: 'verificado' }).eq('id', p.id)
      notify(entregado ? '✅ Pedido verificado y venta registrada' : '✅ Verificado — pendiente de entrega')
      setModalConfirm(null); setEntregado(null)
      await cargarPedidos()
      await loadAll()
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setProcesando(false)
  }

  const cancelar = async (id) => {
    await supabase.from('pedidos').update({ estado: 'cancelado' }).eq('id', id)
    setPedidos(ps => ps.map(p => p.id === id ? { ...p, estado: 'cancelado' } : p))
    notify('Pedido cancelado')
  }

  const colorEstado = e => e === 'verificado' ? G.ok : e === 'cancelado' ? G.err : G.warn
  const pendientes = pedidos.filter(p => p.estado === 'pendiente').length

  // ── Estados del pedido de CATÁLOGO (un solo estado en secuencia) ──
  const ESTADOS_CAT = ['registrado', 'por_entregar', 'entregado', 'por_pagar', 'pagado']
  const ESTADO_CAT_LABEL = {
    registrado: { l: '📝 Registrado', c: '#6b7280' },
    por_entregar: { l: '📦 Por entregar', c: '#d97706' },
    entregado: { l: '✅ Entregado', c: '#2563eb' },
    por_pagar: { l: '💰 Por pagar', c: '#dc2626' },
    pagado: { l: '✓ Pagado', c: '#16a34a' },
  }
  // El estado inicial de un pedido de catálogo ('pendiente' del código viejo) se muestra como 'registrado'
  const estadoCat = (p) => {
    const e = p.estado
    if (ESTADOS_CAT.includes(e)) return e
    return 'registrado' // pendiente/otros → registrado
  }
  const cambiarEstadoCat = async (p, nuevo) => {
    await supabase.from('pedidos').update({ estado: nuevo }).eq('id', p.id)
    setPedidos(ps => ps.map(x => x.id === p.id ? { ...x, estado: nuevo } : x))
    notify('Estado: ' + (ESTADO_CAT_LABEL[nuevo]?.l || nuevo))
  }

  return (
    <div>
      <Hdr tit={tit} sec="🛒 Pedidos Online" onBack={() => setScr('submenu')} />

      {/* Visor foto */}
      {fotoVer && (
        <div onClick={() => setFotoVer(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.9)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img src={fotoVer} alt="" style={{ maxWidth: '95%', maxHeight: '95%', objectFit: 'contain', borderRadius: 8 }} />
        </div>
      )}

      {/* Visor navegable de las imágenes marcadas de un pedido de catálogo */}
      {verPed && (() => {
        const it = verPed.items[verPed.idx]
        const ir = (d) => setVerPed(v => { const n = v.idx + d; return (n >= 0 && n < v.items.length) ? { ...v, idx: n } : v })
        return (
          <div onClick={() => setVerPed(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.92)', zIndex: 9999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{verPed.idx + 1} / {verPed.items.length}</span>
                <button onClick={() => setVerPed(null)} style={{ background: 'rgba(255,255,255,.2)', border: 'none', borderRadius: 8, width: 34, height: 34, color: '#fff', fontSize: 18, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ width: '100%', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300 }}>
                <button onClick={() => ir(-1)} disabled={verPed.idx === 0} style={{ position: 'absolute', left: 0, background: 'rgba(255,255,255,.25)', border: 'none', borderRadius: 24, width: 44, height: 44, color: '#fff', fontSize: 24, cursor: verPed.idx === 0 ? 'default' : 'pointer', opacity: verPed.idx === 0 ? .3 : 1, zIndex: 2 }}>‹</button>
                {/* Imagen con el MARCO de lo que marcó el cliente dibujado encima */}
                <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', maxHeight: '72vh' }}>
                  <img src={it.img} alt="" style={{ maxWidth: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 10, display: 'block' }} />
                  {it.caja && (
                    <div style={{ position: 'absolute', left: (it.caja.x * 100) + '%', top: (it.caja.y * 100) + '%', width: (it.caja.w * 100) + '%', height: (it.caja.h * 100) + '%', border: '3px solid #ef4444', borderRadius: 6, boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)', pointerEvents: 'none' }}>
                      <span style={{ position: 'absolute', top: -22, left: 0, background: '#ef4444', color: '#fff', fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 6, whiteSpace: 'nowrap' }}>Esto pidió</span>
                    </div>
                  )}
                </div>
                <button onClick={() => ir(1)} disabled={verPed.idx === verPed.items.length - 1} style={{ position: 'absolute', right: 0, background: 'rgba(255,255,255,.25)', border: 'none', borderRadius: 24, width: 44, height: 44, color: '#fff', fontSize: 24, cursor: verPed.idx === verPed.items.length - 1 ? 'default' : 'pointer', opacity: verPed.idx === verPed.items.length - 1 ? .3 : 1, zIndex: 2 }}>›</button>
              </div>
              <p style={{ color: '#fff', fontSize: 14, fontWeight: 700, margin: '12px 0 0', textAlign: 'center' }}>{it.titulo}</p>
            </div>
          </div>
        )
      })()}

      {/* Visor de producto (desde el link del pedido) */}
      {verProducto && (
        <div onClick={() => setVerProducto(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 9500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, maxWidth: 380, width: '100%', overflow: 'hidden', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ background: '#fafafa', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 240, position: 'relative' }}>
              {verProducto.foto_url ? <img src={verProducto.foto_url} alt="" style={{ width: '100%', maxHeight: 320, objectFit: 'contain' }} /> : <span style={{ fontSize: 60, opacity: .3 }}>📦</span>}
              <button onClick={() => setVerProducto(null)} style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(0,0,0,.5)', color: '#fff', border: 'none', borderRadius: 20, width: 32, height: 32, cursor: 'pointer', fontSize: 16 }}>✕</button>
              {verProducto.codigo && <span style={{ position: 'absolute', top: 10, left: 10, background: '#fff', color: G.muted, fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 12 }}>#{verProducto.codigo}</span>}
            </div>
            <div style={{ padding: 18 }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 800 }}>{verProducto.nombre}</h3>
              <p style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 900, color: G.gold }}>S/{verProducto.precio_venta}</p>
              <p style={{ margin: 0, fontSize: 12, color: G.muted }}>
                Stock: <strong style={{ color: (verProducto.cantidad || 0) > 0 ? G.ok : G.err }}>{verProducto.cantidad || 0}</strong>
                {verProducto.color ? ' · ' + verProducto.color : ''}
                {verProducto.atributos?.talla ? ' · T:' + verProducto.atributos.talla : ''}
                {verProducto.lineas?.nombre ? ' · ' + verProducto.lineas.nombre : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modal confirmación */}
      {modalConfirm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 420, boxShadow: '0 8px 30px rgba(0,0,0,0.2)' }}>
            <h3 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 6px' }}>✅ Confirmar pago verificado</h3>
            <p style={{ fontSize: 13, color: G.muted, margin: '0 0 14px' }}>
              {modalConfirm.nombre_cliente} · <strong style={{ color: G.gold }}>S/{modalConfirm.total_pedido || modalConfirm.precio_venta}</strong>
            </p>
            <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 10px', color: G.text }}>¿Ya entregaste el producto?</p>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button onClick={() => setEntregado(true)}
                style={{ flex: 1, padding: 12, borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 14, background: entregado === true ? G.ok : '#F0F0F0', color: entregado === true ? '#fff' : G.text }}>
                ✅ Sí, ya entregué
              </button>
              <button onClick={() => setEntregado(false)}
                style={{ flex: 1, padding: 12, borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 14, background: entregado === false ? G.warn : '#F0F0F0', color: entregado === false ? '#fff' : G.text }}>
                🕐 Aún no
              </button>
            </div>
            {entregado === false && (
              <div style={{ background: '#FEF3C7', borderRadius: 8, padding: 10, marginBottom: 14, fontSize: 12, color: '#92400E' }}>
                La venta se registrará como <strong>"por entregar"</strong> y podrás marcarla como entregada después.
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => { setModalConfirm(null); setEntregado(null) }} disabled={procesando}
                style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', fontSize: 13, cursor: 'pointer', color: G.muted }}>
                Cancelar
              </button>
              <button onClick={confirmarPedido} disabled={procesando || entregado === null}
                style={{ flex: 2, padding: 12, borderRadius: 10, border: 'none', background: entregado === null ? '#ccc' : G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                {procesando ? '⏳ Procesando...' : '✅ Confirmar y registrar venta'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ padding: 16 }}>
        {pendientes > 0 && (
          <div style={{ background: G.warn, borderRadius: 10, padding: 12, marginBottom: 12, textAlign: 'center' }}>
            <p style={{ color: '#fff', fontWeight: 700, fontSize: 14, margin: 0 }}>⚠️ {pendientes} pedido{pendientes > 1 ? 's' : ''} pendiente{pendientes > 1 ? 's' : ''} de verificar</p>
          </div>
        )}
        {/* Filtro: todos / catálogo / normales */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          {[['', 'Todos'], ['catalogo', '📸 De catálogo'], ['normal', 'Normales']].map(([v, l]) => (
            <button key={v} onClick={() => setFTipo(v)} style={{ padding: '6px 14px', borderRadius: 20, border: '1px solid ' + (fTipo === v ? G.gold : G.border), background: fTipo === v ? G.gold : '#fff', color: fTipo === v ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{l}</button>
          ))}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: G.text, cursor: 'pointer', marginLeft: 'auto' }}>
            <input type="checkbox" checked={ocultarCancelados} onChange={e => setOcultarCancelados(e.target.checked)} style={{ width: 16, height: 16, accentColor: G.gold, cursor: 'pointer' }} />
            Ocultar cancelados
          </label>
        </div>
        {(() => {
          const lista = pedidos.filter(p =>
            (!fTipo || (fTipo === 'catalogo' ? p.tipo_pedido === 'catalogo' : p.tipo_pedido !== 'catalogo')) &&
            (!ocultarCancelados || p.estado !== 'cancelado')
          )
          return cargando ? <p style={{ textAlign: 'center', color: G.muted }}>⏳ Cargando...</p>
          : lista.length === 0 ? <div style={{ textAlign: 'center', padding: 40, color: G.muted }}><p style={{ fontSize: 40 }}>🛒</p><p>Sin pedidos{fTipo === 'catalogo' ? ' de catálogo' : ''}</p></div>
          : lista.map(p => (
            <div key={p.id} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid ' + G.border }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: 6 }}>
                <div>
                  <p style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>{p.nombre_cliente}</p>
                  <p style={{ fontSize: 10, color: G.muted, margin: '2px 0' }}>
                    {p.telefono_cliente ? (
                      <a href={'https://wa.me/51' + String(p.telefono_cliente).replace(/\D/g, '')} target="_blank" rel="noreferrer"
                        style={{ color: '#16a34a', fontWeight: 800, textDecoration: 'none' }}>💬 {p.telefono_cliente}</a>
                    ) : ''} • {new Date(p.created_at).toLocaleDateString('es-PE')}
                  </p>
                </div>
                {p.tipo_pedido === 'catalogo' ? (
                  <span style={{ fontSize: 9, padding: '3px 8px', borderRadius: 6, fontWeight: 700, background: (ESTADO_CAT_LABEL[estadoCat(p)]?.c || '#999') + '22', color: ESTADO_CAT_LABEL[estadoCat(p)]?.c || '#999' }}>
                    {p.estado === 'cancelado' ? '❌ Cancelado' : ESTADO_CAT_LABEL[estadoCat(p)]?.l}
                  </span>
                ) : (
                  <span style={{ fontSize: 9, padding: '3px 8px', borderRadius: 6, fontWeight: 700, background: colorEstado(p.estado) + '22', color: colorEstado(p.estado) }}>
                    {p.estado === 'pendiente' ? '⏳ Pendiente' : p.estado === 'verificado' ? '✅ Verificado' : '❌ Cancelado'}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
                <div style={{ flex: 1 }}>
                  {p._items && p._items.length ? (
                    // Pedido con items: lista cada producto. En catálogo, el clic abre la imagen recortada.
                    p._items.map((it, i) => {
                      const esCatalogo = p.tipo_pedido === 'catalogo'
                      // Abre el visor navegable con TODAS las imágenes del pedido, empezando en la tocada.
                      // Incluye la caja (coordenadas del recorte) para dibujar el marco encima de la página.
                      const abrirImgs = () => {
                        const imgs = (p.fotos_comprobante || [])
                        const items = p._items.map((x, k) => {
                          let caja = null
                          try { caja = x.nota ? JSON.parse(x.nota) : null } catch { caja = null }
                          return { titulo: x.nombre, img: imgs[k], caja }
                        }).filter(x => x.img)
                        if (items.length) setVerPed({ items, idx: Math.min(i, items.length - 1) })
                      }
                      return (
                        <p key={i} style={{ fontSize: 12, fontWeight: 600, margin: '0 0 2px' }}>
                          {it.codigo && <span style={{ color: G.muted, fontWeight: 700 }}>#{it.codigo} </span>}
                          <span onClick={() => esCatalogo ? abrirImgs() : abrirProducto({ codigo: it.codigo, producto_id: it.producto_id })}
                            style={{ color: G.gold, cursor: 'pointer', textDecoration: 'underline' }}>
                            {it.cantidad}x {it.nombre}
                          </span>
                        </p>
                      )
                    })
                  ) : (
                    // Pedido individual
                    <p style={{ fontSize: 12, fontWeight: 600, margin: 0 }}>
                      {p.codigo_producto && <span style={{ color: G.muted, fontWeight: 700 }}>#{p.codigo_producto} </span>}
                      <span onClick={() => abrirProducto({ codigo: p.codigo_producto, producto_id: p.producto_id })}
                        style={{ color: G.gold, cursor: 'pointer', textDecoration: 'underline' }}>
                        {p.nombre_producto}
                      </span>
                    </p>
                  )}
                  <p style={{ fontSize: 11, color: G.gold, fontWeight: 700, margin: '2px 0 0' }}>S/{p.total_pedido || p.precio_venta}</p>
                  {p.delivery && <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>🛵 {p.distrito}, {p.provincia} — {p.direccion_delivery}</p>}
                  {p.nota && <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>{p.nota}</p>}
                </div>
                {/* Fotos comprobante */}
                <div style={{ display: 'flex', gap: 4 }}>
                  {p.fotos_comprobante?.map((url, i) => (
                    <img key={i} src={url} alt="" onClick={() => setFotoVer(url)}
                      style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 6, cursor: 'pointer', border: '2px solid ' + G.border }} />
                  ))}
                  {!p.fotos_comprobante && p.foto_comprobante && (
                    <img src={p.foto_comprobante} alt="" onClick={() => setFotoVer(p.foto_comprobante)}
                      style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 6, cursor: 'pointer', border: '2px solid ' + G.border }} />
                  )}
                </div>
              </div>
              {/* Pedido de CATÁLOGO: secuencia de estados */}
              {p.tipo_pedido === 'catalogo' ? (
                <div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                    {ESTADOS_CAT.map(e => {
                      const act = estadoCat(p) === e
                      const m = ESTADO_CAT_LABEL[e]
                      return (
                        <button key={e} onClick={() => cambiarEstadoCat(p, e)} style={{ flex: '1 1 auto', padding: '6px 8px', borderRadius: 7, border: '1px solid ' + m.c, background: act ? m.c : '#fff', color: act ? '#fff' : m.c, fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{m.l}</button>
                      )
                    })}
                  </div>
                  <button onClick={() => cancelar(p.id)} style={{ width: '100%', padding: '6px 0', borderRadius: 7, border: '1px solid ' + G.err, background: '#fff', color: G.err, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>❌ Cancelar pedido</button>
                </div>
              ) : p.estado === 'pendiente' && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => { setModalConfirm(p); setEntregado(null) }}
                    style={{ flex: 2, padding: '8px 0', borderRadius: 8, border: 'none', background: G.ok, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    ✅ ¡Clic aquí si ya verifiqué el pago!
                  </button>
                  <button onClick={() => cancelar(p.id)}
                    style={{ flex: 1, padding: '8px 0', borderRadius: 8, border: 'none', background: G.err, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                    ❌ Cancelar
                  </button>
                </div>
              )}
            </div>
          ))
        })()}
      </div>
    </div>
  )
}

/* ═══ INVENTARIO FÍSICO ═══ */
export function InventarioScr(P) {
  const { eid, tit, allProds, notify, setScr } = P
  const [escaneados, setEscaneados] = useState([])
  const [procesando, setProcesando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [fase, setFase] = useState('inicio') // inicio | escaneando | resultado

  const limpiar = async () => {
    if (!confirm('¿Limpiar inventario actual y empezar de cero?')) return
    await supabase.from('inventario_fisico').delete().eq('empresa_id', eid)
    setEscaneados([]); setResultado(null); setFase('inicio'); notify('Inventario limpiado')
  }

  const procesarFoto = async (file) => {
    setProcesando(true)
    try {
      const fd = new FormData()
      fd.append('imagen', file)
      const RAILWAY = import.meta.env.VITE_RAILWAY_URL || ''
      const resp = await fetch(RAILWAY + '/ocr-etiqueta', { method: 'POST', body: fd })
      const data = await resp.json()
      if (data.codigo) {
        const ya = escaneados.find(e => e.codigo === data.codigo)
        if (!ya) {
          const prod = allProds.find(p => p.codigo === data.codigo)
          const nuevo = { codigo: data.codigo, nombre: prod?.nombre || '?', encontrado: !!prod }
          setEscaneados(prev => [...prev, nuevo])
          await supabase.from('inventario_fisico').insert({ empresa_id: eid, codigo: data.codigo, encontrado: !!prod })
          notify(prod ? '✅ ' + data.codigo + ' — ' + prod.nombre : '⚠️ ' + data.codigo + ' no está en el sistema')
        } else {
          notify('Ya escaneado: ' + data.codigo)
        }
      } else notify('No se pudo leer el código', 'error')
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setProcesando(false)
  }

  const onFotos = async (e) => {
    const files = Array.from(e.target.files || [])
    setFase('escaneando')
    for (const file of files) await procesarFoto(file)
    e.target.value = ''
  }

  const comparar = () => {
    const codsEscaneados = new Set(escaneados.map(e => e.codigo))
    const codsSistema = new Set(allProds.map(p => p.codigo))
    const encontrados = escaneados.filter(e => codsSistema.has(e.codigo))
    const sobrantes = escaneados.filter(e => !codsSistema.has(e.codigo))
    const faltantes = allProds.filter(p => !codsEscaneados.has(p.codigo))
    setResultado({ encontrados, sobrantes, faltantes })
    setFase('resultado')
  }

  return (
    <div>
      <Hdr tit={tit} sec="📦 Inventario Físico" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        {fase === 'inicio' && (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <p style={{ fontSize: 48, margin: 0 }}>📦</p>
            <p style={{ fontSize: 16, fontWeight: 700, margin: '8px 0' }}>Inventario físico</p>
            <p style={{ fontSize: 13, color: G.muted, margin: '0 0 20px' }}>Toma fotos de las etiquetas de tus productos para hacer el conteo.</p>
            <button onClick={() => setFase('escaneando')} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>
              📷 Iniciar escaneo
            </button>
            <button onClick={limpiar} style={{ width: '100%', padding: 12, borderRadius: 10, border: '2px solid ' + G.err, background: 'transparent', color: G.err, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              🗑 Limpiar inventario anterior
            </button>
          </div>
        )}
        {fase === 'escaneando' && (
          <>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <label style={{ flex: 1, padding: 14, borderRadius: 10, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
                <span style={{ fontSize: 22, display: 'block' }}>{procesando ? '⏳' : '📷'}</span>
                <span style={{ fontSize: 12, color: G.gold, fontWeight: 600 }}>{procesando ? 'Leyendo...' : 'Fotografiar etiquetas'}</span>
                <input type="file" accept="image/*" multiple onChange={onFotos} style={{ display: 'none' }} disabled={procesando} />
              </label>
            </div>
            <p style={{ fontSize: 12, color: G.muted, margin: '0 0 8px' }}>{escaneados.length} productos escaneados</p>
            {escaneados.map((e, i) => (
              <div key={i} style={{ background: '#fff', borderRadius: 8, padding: 10, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8, border: '1px solid ' + G.border }}>
                <span style={{ fontSize: 16 }}>{e.encontrado ? '✅' : '⚠️'}</span>
                <div style={{ flex: 1 }}>
                  <p style={{ fontSize: 12, fontWeight: 600, margin: 0 }}>{e.codigo}</p>
                  <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{e.nombre}</p>
                </div>
              </div>
            ))}
            {escaneados.length > 0 && (
              <button onClick={comparar} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer', marginTop: 12 }}>
                📊 Ver resultado vs catálogo
              </button>
            )}
          </>
        )}
        {fase === 'resultado' && resultado && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 16 }}>
              <div style={{ background: '#D1FAE5', borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ fontSize: 22, fontWeight: 800, color: '#065F46', margin: 0 }}>{resultado.encontrados.length}</p><p style={{ fontSize: 10, color: '#065F46', margin: 0 }}>✅ OK</p></div>
              <div style={{ background: '#FEF3C7', borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ fontSize: 22, fontWeight: 800, color: '#92400E', margin: 0 }}>{resultado.sobrantes.length}</p><p style={{ fontSize: 10, color: '#92400E', margin: 0 }}>⚠️ Sobrantes</p></div>
              <div style={{ background: '#FEE2E2', borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ fontSize: 22, fontWeight: 800, color: G.err, margin: 0 }}>{resultado.faltantes.length}</p><p style={{ fontSize: 10, color: G.err, margin: 0 }}>🔴 Faltantes</p></div>
            </div>
            {resultado.sobrantes.length > 0 && (<><p style={{ fontSize: 13, fontWeight: 700, color: '#92400E' }}>⚠️ Sobrantes (físico pero no en sistema):</p>{resultado.sobrantes.map((e, i) => <div key={i} style={{ background: '#FEF3C7', borderRadius: 8, padding: 8, marginBottom: 4, fontSize: 12 }}>{e.codigo}</div>)}</>)}
            {resultado.faltantes.length > 0 && (<><p style={{ fontSize: 13, fontWeight: 700, color: G.err, marginTop: 12 }}>🔴 Faltantes (en sistema pero no encontrados):</p>{resultado.faltantes.map((p, i) => <div key={i} style={{ background: '#FEE2E2', borderRadius: 8, padding: 8, marginBottom: 4, fontSize: 12 }}>{p.codigo} — {p.nombre}</div>)}</>)}
            <button onClick={() => setFase('escaneando')} style={{ width: '100%', padding: 12, borderRadius: 10, border: '2px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 14, fontWeight: 600, cursor: 'pointer', marginTop: 12 }}>← Seguir escaneando</button>
          </>
        )}
      </div>
    </div>
  )
}

/* ═══ CONCILIACIÓN YAPE ═══ */
export function ConciliacionScr(P) {
  const { eid, tit, vents, notify, setScr } = P
  const [resultado, setResultado] = useState(null)
  const [cargando, setCargando] = useState(false)

  const onExcel = async (e) => {
    const file = e.target.files?.[0]; if (!file) return
    setCargando(true)
    try {
      // XLSX ya importado estáticamente al inicio
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'buffer' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
      // Buscar cabecera
      const hdIdx = rows.findIndex(r => r.some(c => String(c).includes('Tipo')))
      const data = rows.slice(hdIdx + 1).filter(r => String(r[0]).includes('TE PAGÓ'))
      const yapeItems = data.map(r => ({
        tipo: String(r[0] || '').trim(),
        origen: String(r[1] || '').trim(),
        monto: parseFloat(String(r[3]).replace(',', '.')) || 0,
        mensaje: String(r[4] || '').trim(),
        fecha: String(r[5] || '').trim().split(' ')[0]
      })).filter(i => i.monto > 0)

      // Ventas Yape del sistema
      const ventasYape = vents.filter(v => v.metodo_pago === 'Yape')

      const coinciden = [], soloYape = [], soloSistema = []
      const usadas = new Set()

      yapeItems.forEach(yi => {
        const match = ventasYape.find(v => {
          const key = v.id
          if (usadas.has(key)) return false
          const montoOk = Math.abs(v.total - yi.monto) < 0.01
          const fechaOk = new Date(v.created_at).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' }).split('/').reverse().join('-').startsWith(yi.fecha.split('/').reverse().join('-').substring(0, 7))
          return montoOk && fechaOk
        })
        if (match) { usadas.add(match.id); coinciden.push({ yape: yi, venta: match }) }
        else soloYape.push(yi)
      })
      ventasYape.filter(v => !usadas.has(v.id)).forEach(v => soloSistema.push(v))

      setResultado({ coinciden, soloYape, soloSistema, total: yapeItems.length })
    } catch (e) { notify('Error al procesar: ' + e.message, 'error') }
    setCargando(false)
    e.target.value = ''
  }

  return (
    <div>
      <Hdr tit={tit} sec="🔄 Conciliación Yape" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <div style={{ background: '#EFF6FF', borderRadius: 10, padding: 14, marginBottom: 16, border: '1px solid #BFDBFE' }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#1D4ED8', margin: '0 0 6px' }}>📋 Cómo usar:</p>
          <p style={{ fontSize: 12, color: '#1E40AF', margin: '0 0 4px' }}>1. Abre Yape → Historial → Exportar reporte Excel</p>
          <p style={{ fontSize: 12, color: '#1E40AF', margin: 0 }}>2. Sube el archivo aquí para cruzar con tus ventas</p>
        </div>
        <label style={{ display: 'block', padding: 20, borderRadius: 10, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', textAlign: 'center', marginBottom: 16 }}>
          <span style={{ fontSize: 30, display: 'block', marginBottom: 4 }}>{cargando ? '⏳' : '📊'}</span>
          <span style={{ fontSize: 14, color: G.gold, fontWeight: 600 }}>{cargando ? 'Procesando...' : 'Subir reporte Yape (.xlsx)'}</span>
          <input type="file" accept=".xlsx,.xls" onChange={onExcel} style={{ display: 'none' }} disabled={cargando} />
        </label>
        {resultado && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 16 }}>
              <div style={{ background: '#D1FAE5', borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ fontSize: 22, fontWeight: 800, color: '#065F46', margin: 0 }}>{resultado.coinciden.length}</p><p style={{ fontSize: 9, color: '#065F46', margin: 0 }}>✅ Coinciden</p></div>
              <div style={{ background: '#FEF3C7', borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ fontSize: 22, fontWeight: 800, color: '#92400E', margin: 0 }}>{resultado.soloYape.length}</p><p style={{ fontSize: 9, color: '#92400E', margin: 0 }}>⚠️ Solo Yape</p></div>
              <div style={{ background: '#FEE2E2', borderRadius: 10, padding: 12, textAlign: 'center' }}><p style={{ fontSize: 22, fontWeight: 800, color: G.err, margin: 0 }}>{resultado.soloSistema.length}</p><p style={{ fontSize: 9, color: G.err, margin: 0 }}>🔴 Solo sistema</p></div>
            </div>
            {resultado.soloYape.length > 0 && (
              <><p style={{ fontSize: 13, fontWeight: 700, color: '#92400E' }}>⚠️ Pagos en Yape sin venta registrada:</p>
                {resultado.soloYape.map((y, i) => <div key={i} style={{ background: '#FEF3C7', borderRadius: 8, padding: 10, marginBottom: 4, fontSize: 12 }}><strong>S/{y.monto}</strong> • {y.origen} • {y.fecha}{y.mensaje ? ' • ' + y.mensaje : ''}</div>)}</>
            )}
            {resultado.soloSistema.length > 0 && (
              <><p style={{ fontSize: 13, fontWeight: 700, color: G.err, marginTop: 12 }}>🔴 Ventas Yape en sistema sin pago en reporte:</p>
                {resultado.soloSistema.map((v, i) => <div key={i} style={{ background: '#FEE2E2', borderRadius: 8, padding: 10, marginBottom: 4, fontSize: 12 }}><strong>S/{v.total}</strong> • {v.nombre_producto} • {new Date(v.created_at).toLocaleDateString('es-PE')}</div>)}</>
            )}
            {resultado.coinciden.length > 0 && (
              <><p style={{ fontSize: 13, fontWeight: 700, color: '#065F46', marginTop: 12 }}>✅ Pagos verificados ({resultado.coinciden.length}):</p>
                {resultado.coinciden.map((c, i) => <div key={i} style={{ background: '#D1FAE5', borderRadius: 8, padding: 10, marginBottom: 4, fontSize: 12 }}><strong>S/{c.yape.monto}</strong> • {c.venta.nombre_producto} • {c.yape.origen}</div>)}</>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* ═══ MARKETING WHATSAPP ═══ */
export function MarketingScr(P) {
  const { tit, prods, clis, emp, notify, setScr } = P
  const [filtroGenero, setFiltroGenero] = useState('')
  const [filtroPrecioMax, setFiltroPrecioMax] = useState('')
  const [selProds, setSelProds] = useState([])
  const [mensaje, setMensaje] = useState('')

  const RAILWAY_URL = import.meta.env.VITE_RAILWAY_URL || ''

  const clientesFiltrados = clis.filter(c => {
    if (filtroGenero && c.genero !== filtroGenero) return false
    if (filtroPrecioMax && c.precio_max && c.precio_max < parseFloat(filtroPrecioMax)) return false
    return c.acepta_publicidad
  })

  const toggleProd = (p) => {
    setSelProds(prev => prev.find(x => x.id === p.id) ? prev.filter(x => x.id !== p.id) : [...prev, p])
  }

  const generarMensaje = () => {
    if (!selProds.length) { notify('Selecciona al menos un producto', 'error'); return }
    const lineas = selProds.map(p => {
      const link = `${window.location.origin}/comprar/${p.codigo}`
      return `👗 *${p.nombre}* — S/${p.precio_venta}\n🛒 Comprar: ${link}`
    })
    const msg = `¡Hola! 👋 Mira estos productos de *${emp?.nombre}*:\n\n${lineas.join('\n\n')}\n\n📍 ${emp?.direccion || ''}\n📱 ${emp?.whatsapp || ''}`
    setMensaje(msg)
  }

  const copiarMensaje = () => { navigator.clipboard.writeText(mensaje); notify('📋 Mensaje copiado') }

  const abrirWhatsApp = (telefono) => {
    const url = `https://wa.me/51${telefono.replace(/\D/g, '')}?text=${encodeURIComponent(mensaje)}`
    window.open(url, '_blank')
  }

  return (
    <div>
      <Hdr tit={tit} sec="📲 WhatsApp Marketing" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        {/* Filtro clientes */}
        <Crd title="1. Filtrar clientes">
          <label style={{ fontSize: 11, color: G.muted }}>Género</label>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            {['', 'Mujer', 'Hombre', 'Unisex', 'Niño', 'Niña', 'Unisex infantil'].map(g => (
              <button key={g} onClick={() => setFiltroGenero(g)} style={{ flex: 1, padding: '6px 4px', borderRadius: 6, border: 'none', fontSize: 10, fontWeight: 600, cursor: 'pointer', background: filtroGenero === g ? G.gold : G.goldSf, color: filtroGenero === g ? '#fff' : G.goldDk }}>{g || 'Todos'}</button>
            ))}
          </div>
          <label style={{ fontSize: 11, color: G.muted }}>Precio máx (S/)</label>
          <input value={filtroPrecioMax} onChange={e => setFiltroPrecioMax(e.target.value)} type="number" placeholder="Sin límite" style={iS(G)} />
          <p style={{ fontSize: 12, color: G.gold, fontWeight: 600, margin: 0 }}>📋 {clientesFiltrados.length} clientes con publicidad habilitada</p>
        </Crd>

        {/* Selección de productos */}
        <Crd title={`2. Seleccionar productos (${selProds.length})`}>
          <div style={{ maxHeight: 250, overflowY: 'auto' }}>
            {prods.filter(p => p.cantidad > 0).map(p => (
              <div key={p.id} onClick={() => toggleProd(p)}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid ' + G.border, cursor: 'pointer', background: selProds.find(x => x.id === p.id) ? G.goldLt : 'transparent', borderRadius: 4, paddingLeft: 6 }}>
                <span style={{ fontSize: 18 }}>{selProds.find(x => x.id === p.id) ? '✅' : '⬜'}</span>
                {p.foto_url && <img src={p.foto_url} alt="" style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 6 }} />}
                <div style={{ flex: 1 }}>
                  <p style={{ fontSize: 12, fontWeight: 600, margin: 0 }}>{p.nombre}</p>
                  <p style={{ fontSize: 10, color: G.gold, margin: 0 }}>S/{p.precio_venta}</p>
                </div>
              </div>
            ))}
          </div>
        </Crd>

        {/* Generar mensaje */}
        <button onClick={generarMensaje} disabled={!selProds.length}
          style={{ width: '100%', padding: 12, borderRadius: 10, border: 'none', background: selProds.length ? G.gold : '#ccc', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>
          💬 Generar mensaje WhatsApp
        </button>

        {mensaje && (
          <Crd title="3. Enviar">
            <textarea value={mensaje} onChange={e => setMensaje(e.target.value)} rows={8} style={{ ...iS(G), fontSize: 12, fontFamily: 'monospace' }} />
            <button onClick={copiarMensaje} style={{ width: '100%', padding: 10, borderRadius: 8, border: 'none', background: '#2563EB', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', marginBottom: 8 }}>📋 Copiar mensaje</button>
            <p style={{ fontSize: 11, color: G.muted, margin: '0 0 8px' }}>Enviar a clientes filtrados:</p>
            <div style={{ maxHeight: 200, overflowY: 'auto' }}>
              {clientesFiltrados.filter(c => c.telefono).map(c => (
                <button key={c.id} onClick={() => abrirWhatsApp(c.telefono)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: 'none', background: '#25D366', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginBottom: 4, textAlign: 'left' }}>
                  💬 {c.nombre} — {c.telefono}
                </button>
              ))}
              {clientesFiltrados.filter(c => !c.telefono).length > 0 && (
                <p style={{ fontSize: 10, color: G.muted }}>{clientesFiltrados.filter(c => !c.telefono).length} clientes sin teléfono registrado</p>
              )}
            </div>
          </Crd>
        )}
      </div>
    </div>
  )
}

/* ═══ CREADOR DE PROMOCIONES ═══ */
export function PromoCreatorScr(P) {
  const { eid, tit, prods, emp, notify, setScr } = P
  const [selProds, setSelProds] = useState([])
  const [nombre, setNombre] = useState('')
  const [fechaVence, setFechaVence] = useState('')
  const [promoCreada, setPromoCreada] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [misPromos, setMisPromos] = useState([])
  const [vista, setVista] = useState('lista') // lista | crear
  // filtros del armador
  const [fCat, setFCat] = useState('')
  const [fTalla, setFTalla] = useState('')
  const [fColor, setFColor] = useState('')
  const [fGenero, setFGenero] = useState('')
  const [fTexto, setFTexto] = useState('')
  // diálogo PDF: guarda la promo (o selección) sobre la que se pide PDF
  const [pdfFor, setPdfFor] = useState(null) // {productos, nombrePromo} | null
  const BASE_URL = window.location.origin

  useEffect(() => { cargarPromos() }, [])

  const cargarPromos = async () => {
    const { data } = await supabase.from('promociones').select('*').eq('empresa_id', eid).eq('activo', true).order('created_at', { ascending: false })
    setMisPromos(data || [])
  }

  const disp = prods.filter(p => p.cantidad > 0 && !p.oculto)
  // valores únicos para los desplegables
  const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort()
  const cats = uniq(disp.map(p => p.categorias?.nombre))
  const tallas = uniq(disp.map(p => p.atributos?.talla))
  const colores = uniq(disp.map(p => p.color))
  const generos = uniq(disp.map(p => p.atributos?.genero))

  const filtrados = disp.filter(p =>
    (!fCat || p.categorias?.nombre === fCat) &&
    (!fTalla || p.atributos?.talla === fTalla) &&
    (!fColor || p.color === fColor) &&
    (!fGenero || p.atributos?.genero === fGenero) &&
    (!fTexto || (p.nombre || '').toLowerCase().includes(fTexto.toLowerCase()) || (p.codigo || '').toLowerCase().includes(fTexto.toLowerCase()))
  )

  const limpiarFiltros = () => { setFCat(''); setFTalla(''); setFColor(''); setFGenero(''); setFTexto('') }

  const toggleProd = (p) => {
    setSelProds(prev => prev.find(x => x.id === p.id) ? prev.filter(x => x.id !== p.id) : [...prev, p])
  }
  const agregarTodos = () => {
    setSelProds(prev => {
      const ids = new Set(prev.map(x => x.id))
      return [...prev, ...filtrados.filter(p => !ids.has(p.id))]
    })
  }

  const generarCodigo = () => Math.random().toString(36).substring(2, 8).toUpperCase()

  const crearPromo = async () => {
    if (!selProds.length) { notify('Selecciona al menos un producto', 'error'); return }
    setGuardando(true)
    try {
      const codigo = generarCodigo()
      const { data, error } = await supabase.from('promociones').insert({
        empresa_id: eid, codigo, nombre: nombre.trim() || 'Promoción especial',
        producto_ids: selProds.map(p => p.id),
        fecha_vence: fechaVence || null
      }).select().single()
      if (error) throw error
      setPromoCreada(data)
      await cargarPromos()
      notify('✅ Promoción creada')
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setGuardando(false)
  }

  const compartir = async (promo) => {
    const url = `${BASE_URL}/promo/${promo.codigo}`
    if (navigator.share) {
      try {
        const { data: ps } = await supabase.from('productos').select('foto_url,nombre').in('id', promo.producto_ids).eq('activo', true)
        const fotosDisp = (ps || []).filter(p => p.foto_url)
        if (fotosDisp.length > 0) {
          const blobs = await Promise.all(fotosDisp.slice(0, 10).map(p => fetch(p.foto_url).then(r => r.blob())))
          const files = blobs.map((b, i) => new File([b], `foto_${i+1}.jpg`, { type: 'image/jpeg' }))
          await navigator.share({ files, title: promo.nombre || 'Promoción', text: `🛍️ ${promo.nombre || 'Promoción especial'}\n\n👆 Toca para ver y comprar:\n${url}` })
        } else {
          await navigator.share({ title: promo.nombre || 'Promoción', text: `🛍️ ${promo.nombre || 'Promoción especial'}\n\n👆 Ver y comprar:\n${url}`, url })
        }
      } catch (e) { if (e.name !== 'AbortError') { navigator.clipboard.writeText(url); notify('📋 Link copiado') } }
    } else {
      navigator.clipboard.writeText(url); notify('📋 Link copiado al portapapeles')
    }
  }

  const copiarLink = (promo) => {
    navigator.clipboard.writeText(`${BASE_URL}/promo/${promo.codigo}`)
    notify('📋 Link copiado')
  }

  const desactivar = async (id) => {
    if (!confirm('¿Desactivar esta promoción?')) return
    await supabase.from('promociones').update({ activo: false }).eq('id', id)
    notify('Promoción desactivada'); await cargarPromos()
  }

  // Abre el diálogo de PDF para una promo guardada (resuelve sus productos) o para la selección actual
  const pedirPDFdePromo = async (promo) => {
    const { data } = await supabase.from('productos').select('*, categorias(nombre)').in('id', promo.producto_ids || []).eq('activo', true)
    setPdfFor({ productos: data || [], nombrePromo: promo.nombre })
  }
  const pedirPDFdeSeleccion = () => {
    if (!selProds.length) { notify('Selecciona productos primero', 'error'); return }
    setPdfFor({ productos: selProds, nombrePromo: nombre })
  }
  const hacerPDF = (porPagina) => {
    const items = pdfFor?.productos || []
    if (!items.length) { notify('Sin productos con stock', 'error'); setPdfFor(null); return }
    if (porPagina === 1) generarCatalogoPDF(items, emp, '')
    else generarCatalogoPDFGrid(items, emp, porPagina)
    setPdfFor(null)
  }

  const selS = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12, background: '#fff', color: G.text, marginBottom: 6 }

  return (
    <div>
      <Hdr tit={tit} sec="🎯 Promociones / Catálogo" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        {/* Tabs */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <button onClick={() => setVista('lista')} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: vista === 'lista' ? G.gold : G.goldSf, color: vista === 'lista' ? '#fff' : G.goldDk, fontWeight: 700, cursor: 'pointer' }}>Mis promos</button>
          <button onClick={() => { setVista('crear'); setPromoCreada(null); setSelProds([]); setNombre(''); setFechaVence(''); limpiarFiltros() }} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: vista === 'crear' ? G.gold : G.goldSf, color: vista === 'crear' ? '#fff' : G.goldDk, fontWeight: 700, cursor: 'pointer' }}>➕ Armar nueva</button>
        </div>

        {/* Lista de promos existentes */}
        {vista === 'lista' && (
          <>
            {misPromos.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 40, color: G.muted }}>
                <p style={{ fontSize: 40 }}>🎯</p>
                <p>No tienes promociones activas</p>
                <button onClick={() => setVista('crear')} style={{ marginTop: 12, padding: '10px 20px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Armar la primera</button>
              </div>
            ) : misPromos.map(pr => (
              <div key={pr.id} style={{ background: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, border: '1px solid ' + G.border }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: 8 }}>
                  <div>
                    <p style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{pr.nombre || 'Promoción especial'}</p>
                    <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>{pr.producto_ids?.length} productos • Código: {pr.codigo}</p>
                    {pr.fecha_vence && <p style={{ fontSize: 10, color: G.warn, margin: '2px 0 0' }}>Vence: {pr.fecha_vence}</p>}
                  </div>
                  <button onClick={() => desactivar(pr.id)} style={{ background: '#FEE2E2', color: G.err, border: 'none', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', fontSize: 10 }}>🗑</button>
                </div>
                <div style={{ background: G.goldLt, borderRadius: 8, padding: '8px 12px', marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <p style={{ fontSize: 11, color: G.goldDk, margin: 0, fontFamily: 'monospace' }}>{BASE_URL}/promo/{pr.codigo}</p>
                  <button onClick={() => copiarLink(pr)} style={{ background: '#2563EB', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', fontSize: 10, marginLeft: 8, whiteSpace: 'nowrap' }}>📋 Copiar</button>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => compartir(pr)} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: '#25D366', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>📤 WhatsApp</button>
                  <button onClick={() => pedirPDFdePromo(pr)} style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>📄 PDF</button>
                </div>
              </div>
            ))}
          </>
        )}

        {/* Armar nueva promo/catálogo */}
        {vista === 'crear' && !promoCreada && (
          <>
            <Crd title="Datos">
              <label style={{ fontSize: 11, color: G.muted }}>Nombre (opcional)</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Ofertas de verano..." style={iS(G)} />
              <label style={{ fontSize: 11, color: G.muted }}>Vence el (opcional)</label>
              <input value={fechaVence} onChange={e => setFechaVence(e.target.value)} type="date" style={iS(G)} />
            </Crd>

            {/* Filtros */}
            <Crd title="🔍 Filtrar productos">
              <input value={fTexto} onChange={e => setFTexto(e.target.value)} placeholder="Nombre o código..." style={iS(G)} />
              {cats.length > 0 && <select value={fCat} onChange={e => setFCat(e.target.value)} style={selS}><option value="">Categoría: todas</option>{cats.map(c => <option key={c} value={c}>{c}</option>)}</select>}
              {tallas.length > 0 && <select value={fTalla} onChange={e => setFTalla(e.target.value)} style={selS}><option value="">Talla: todas</option>{tallas.map(t => <option key={t} value={t}>{t}</option>)}</select>}
              {colores.length > 0 && <select value={fColor} onChange={e => setFColor(e.target.value)} style={selS}><option value="">Color: todos</option>{colores.map(c => <option key={c} value={c}>{c}</option>)}</select>}
              {generos.length > 0 && <select value={fGenero} onChange={e => setFGenero(e.target.value)} style={selS}><option value="">Género: todos</option>{generos.map(g => <option key={g} value={g}>{g}</option>)}</select>}
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button onClick={limpiarFiltros} style={{ flex: 1, padding: 8, borderRadius: 8, border: '1px solid ' + G.border, background: '#fff', color: G.err, fontSize: 12, cursor: 'pointer' }}>Limpiar filtros</button>
                <button onClick={agregarTodos} style={{ flex: 1, padding: 8, borderRadius: 8, border: 'none', background: G.goldSf, color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>＋ Agregar {filtrados.length} filtrados</button>
              </div>
            </Crd>

            <p style={{ fontSize: 13, fontWeight: 700, margin: '4px 0 10px', color: G.text }}>Productos ({filtrados.length}) — seleccionados: {selProds.length}</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 90 }}>
              {filtrados.map(p => {
                const sel = selProds.find(x => x.id === p.id)
                return (
                  <div key={p.id} onClick={() => toggleProd(p)}
                    style={{ background: '#fff', borderRadius: 10, overflow: 'hidden', border: sel ? '2px solid ' + G.gold : '2px solid transparent', cursor: 'pointer', position: 'relative', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
                    {sel && <div style={{ position: 'absolute', top: 6, right: 6, background: G.gold, color: '#fff', borderRadius: 12, width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, zIndex: 1 }}>✓</div>}
                    {p.foto_url ? <img src={p.foto_url} alt="" style={{ width: '100%', height: 100, objectFit: 'cover' }} />
                      : <div style={{ width: '100%', height: 100, background: G.goldLt, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 28, opacity: 0.3 }}>👗</span></div>}
                    <div style={{ padding: 8 }}>
                      <p style={{ fontSize: 11, fontWeight: 600, margin: 0, lineHeight: 1.2 }}>{p.nombre}</p>
                      <p style={{ fontSize: 9, color: G.muted, margin: '1px 0 0' }}>{[p.atributos?.talla && ('T:' + p.atributos.talla), p.color].filter(Boolean).join(' • ')}</p>
                      <p style={{ fontSize: 12, fontWeight: 800, color: G.gold, margin: '2px 0 0' }}>S/{p.precio_venta}</p>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Barra flotante del carrito */}
            {selProds.length > 0 && (
              <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid ' + G.border, padding: 12, display: 'flex', gap: 8, boxShadow: '0 -2px 12px rgba(0,0,0,0.1)', zIndex: 50 }}>
                <button onClick={pedirPDFdeSeleccion} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>📄 PDF ({selProds.length})</button>
                <button onClick={crearPromo} disabled={guardando} style={{ flex: 2, padding: 12, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{guardando ? '⏳...' : `🎯 Guardar promo (${selProds.length})`}</button>
              </div>
            )}
          </>
        )}

        {/* Promo creada */}
        {promoCreada && (
          <div style={{ textAlign: 'center' }}>
            <p style={{ fontSize: 48, margin: 0 }}>🎉</p>
            <h2 style={{ color: G.gold, fontSize: 20, fontWeight: 800, margin: '8px 0' }}>¡Promoción lista!</h2>
            <div style={{ background: G.goldLt, borderRadius: 12, padding: 16, margin: '12px 0', border: '1px solid ' + G.border }}>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 4px' }}>Tu link:</p>
              <p style={{ fontSize: 13, fontWeight: 700, color: G.goldDk, fontFamily: 'monospace', margin: 0, wordBreak: 'break-all' }}>{BASE_URL}/promo/{promoCreada.codigo}</p>
            </div>
            <button onClick={() => compartir(promoCreada)} style={{ width: '100%', padding: 14, borderRadius: 12, border: 'none', background: '#25D366', color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>📤 Compartir por WhatsApp</button>
            <button onClick={() => pedirPDFdePromo(promoCreada)} style={{ width: '100%', padding: 14, borderRadius: 12, border: 'none', background: G.gold, color: '#fff', fontSize: 15, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>📄 Generar PDF</button>
            <button onClick={() => copiarLink(promoCreada)} style={{ width: '100%', padding: 12, borderRadius: 12, border: 'none', background: '#2563EB', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', marginBottom: 10 }}>📋 Copiar link</button>
            <button onClick={() => { setVista('lista'); setPromoCreada(null) }} style={{ width: '100%', padding: 12, borderRadius: 12, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 14, cursor: 'pointer' }}>Ver mis promociones</button>
          </div>
        )}

        {/* Diálogo: productos por página */}
        {pdfFor && (
          <div onClick={() => setPdfFor(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 20, width: '100%', maxWidth: 340 }}>
              <h3 style={{ margin: '0 0 4px', fontSize: 16, color: G.text }}>📄 Generar PDF</h3>
              <p style={{ fontSize: 12, color: G.muted, margin: '0 0 14px' }}>{pdfFor.productos.length} productos. ¿Cuántos por página?</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button onClick={() => hacerPDF(1)} style={{ padding: 14, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>1 — ficha grande</button>
                <button onClick={() => hacerPDF(2)} style={{ padding: 14, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>2 por página</button>
                <button onClick={() => hacerPDF(4)} style={{ padding: 14, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>4 por página</button>
                <button onClick={() => hacerPDF(6)} style={{ padding: 14, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>6 por página</button>
                <button onClick={() => hacerPDF(9)} style={{ padding: 14, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer', gridColumn: '1 / -1' }}>9 por página (grilla densa)</button>
              </div>
              <button onClick={() => setPdfFor(null)} style={{ width: '100%', padding: 10, marginTop: 12, borderRadius: 10, border: '1px solid ' + G.border, background: 'transparent', color: G.muted, fontSize: 13, cursor: 'pointer' }}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
/* ═══ PROVEEDORES (mantenimiento) ═══ */
export function ProveedoresScr(P) {
  const { eid, tit, notify, setScr, consign } = P
  const [lista, setLista] = useState([])
  const [showAdd, setShowAdd] = useState(false)
  const [editId, setEditId] = useState(null)
  const [nombre, setNombre] = useState('')
  const formRef = useRef(null)

  const cargar = async () => {
    // El tercero ve solo sus proveedores; la dueña ve todos.
    let q = supabase.from('proveedores').select('*').eq('empresa_id', eid).eq('activo', true)
    if (consign?.tercero_id) q = q.eq('tercero_id', consign.tercero_id)
    const { data } = await q.order('nombre')
    if (data) setLista(data)
  }
  useEffect(() => { if (eid) cargar() }, [eid])

  const abrir = (p) => {
    if (p) { setEditId(p.id); setNombre(p.nombre) }
    else { setEditId(null); setNombre('') }
    setShowAdd(true)
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const guardar = async () => {
    if (!nombre.trim()) { notify('Nombre obligatorio', 'error'); return }
    if (editId) {
      const { error } = await supabase.from('proveedores').update({ nombre: nombre.trim() }).eq('id', editId)
      if (error) { notify('Error: ' + error.message, 'error'); return }
      notify('Actualizado')
    } else {
      let tercero_id = consign?.tercero_id || null
      if (consign && !tercero_id) { const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle(); tercero_id = t?.id || null }
      const { error } = await supabase.from('proveedores').insert({ empresa_id: eid, nombre: nombre.trim(), tercero_id })
      if (error) { notify('Error: ' + error.message, 'error'); return }
      notify('Agregado')
    }
    setShowAdd(false); setEditId(null); setNombre(''); await cargar()
  }

  const eliminar = async (id) => {
    if (!confirm('¿Eliminar proveedor?')) return
    await supabase.from('proveedores').update({ activo: false }).eq('id', id)
    notify('Eliminado'); await cargar()
  }

  return (
    <div>
      <Hdr tit={tit} sec="🏷️ Proveedores" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <button onClick={() => showAdd ? (setShowAdd(false), setEditId(null), setNombre('')) : abrir(null)}
          style={{ width: '100%', padding: 12, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>
          {showAdd ? '✕ Cancelar' : '➕ Nuevo proveedor'}
        </button>
        {showAdd && (
          <div ref={formRef}>
            <Crd title={editId ? 'Editar proveedor' : 'Nuevo proveedor'}>
              <label style={{ fontSize: 11, color: G.muted }}>Nombre *</label>
              <input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Betsy" style={iS(G)} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button onClick={guardar} style={{ flex: 1, padding: 12, borderRadius: 8, border: 'none', background: G.ok, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>💾 Guardar</button>
                <button onClick={() => { setShowAdd(false); setEditId(null); setNombre('') }} style={{ flex: 1, padding: 12, borderRadius: 8, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              </div>
            </Crd>
          </div>
        )}
        {lista.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 30, color: G.muted }}>Sin proveedores. Agrega el primero.</div>
        ) : lista.map(p => (
          <div key={p.id} style={{ background: '#fff', borderRadius: 10, padding: 12, border: '1px solid ' + G.border, marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: G.text }}>🏷️ {p.nombre}</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button onClick={() => abrir(p)} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid ' + G.border, background: G.goldLt, color: G.goldDk, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Editar</button>
              <button onClick={() => eliminar(p.id)} style={{ padding: '6px 10px', borderRadius: 6, border: 'none', background: '#FEE2E2', color: G.err, fontSize: 12, cursor: 'pointer' }}>🗑️</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══ REPORTE DE ORÍGENES (con filtro por proveedor + export Excel) ═══ */
export function ReporteOrigenesScr(P) {
  const { eid, tit, notify, setScr, setEditP, setRetorno, oris, setOrigenEdit } = P
  const [rows, setRows] = useState([])
  const [proveedores, setProveedores] = useState([])
  const [filtro, setFiltro] = useState([]) // ids de proveedores seleccionados; [] = todos
  const [filtroOrigen, setFiltroOrigen] = useState('') // nombre de origen; '' = todos
  const [loading, setLoading] = useState(true)

  const cargar = async () => {
      setLoading(true)
      const [prov, oris, prods, vtas] = await Promise.all([
        supabase.from('proveedores').select('*').eq('empresa_id', eid).eq('activo', true).order('nombre'),
        supabase.from('origenes').select('*').eq('empresa_id', eid).eq('activo', true).order('nombre'),
        supabase.from('productos').select('id,origen_id,cantidad,precio_costo').eq('empresa_id', eid).eq('activo', true),
        supabase.from('ventas').select('producto_id,origen_id,cantidad,total,precio_costo,precio_venta_real').eq('empresa_id', eid)
      ])
      setProveedores(prov.data || [])
      const P2 = prov.data || [], O = oris.data || [], PR = prods.data || [], V = vtas.data || []
      // map producto_id -> origen_id
      const prodOrigen = {}; PR.forEach(p => { prodOrigen[p.id] = p.origen_id })
      // agregados por origen desde productos
      const regByOri = {}; PR.forEach(p => {
        const o = regByOri[p.origen_id] || { unidades: 0, inv: 0, count: 0 }
        o.unidades += (p.cantidad || 0); o.inv += (p.precio_costo || 0) * (p.cantidad || 0); o.count += 1
        regByOri[p.origen_id] = o
      })
      // agregados por origen desde ventas
      const venByOri = {}; V.forEach(v => {
        // Ventas normales: origen vía producto. Ventas redireccionadas a origen (genéricas): origen_id directo.
        const oid = prodOrigen[v.producto_id] || v.origen_id; if (!oid) return
        const o = venByOri[oid] || { und: 0, soles: 0, costo: 0 }
        o.und += (v.cantidad || 0); o.soles += (v.total || 0); o.costo += (v.precio_costo || 0) * (v.cantidad || 0)
        venByOri[oid] = o
      })
      const provName = {}; P2.forEach(p => { provName[p.id] = p.nombre })
      const out = O.map(o => {
        const reg = regByOri[o.id] || { unidades: 0, inv: 0, count: 0 }
        const ven = venByOri[o.id] || { und: 0, soles: 0, costo: 0 }
        return {
          origen_id: o.id,
          origen: o.nombre,
          revisado: o.revisado === true,
          num_productos: reg.count,
          proveedor_id: o.proveedor_id || null,
          proveedor: o.proveedor_id ? (provName[o.proveedor_id] || '') : '',
          und_declaradas: o.cantidad || 0,
          und_registradas: reg.unidades + ven.und,
          costo_unit: o.precio_costo_defecto ?? '',
          inv_declarada: (o.cantidad || 0) * (o.precio_costo_defecto || 0),
          und_vendidas: ven.und,
          vendido_soles: ven.soles,
          costo_recuperado: ven.costo
        }
      })
      setRows(out)
      setLoading(false)
  }

  useEffect(() => { if (eid) cargar() }, [eid])

  const toggleFiltro = (id) => {
    setFiltro(f => f.includes(id) ? f.filter(x => x !== id) : [...f, id])
  }

  const origenesDisp = [...new Set(rows.map(r => r.origen).filter(Boolean))].sort()
  const visibles = rows.filter(r =>
    (filtro.length === 0 || filtro.includes(r.proveedor_id)) &&
    (!filtroOrigen || r.origen === filtroOrigen)
  )

  // ── Popup: productos de un origen ──
  const [popOrigen, setPopOrigen] = useState(null) // {nombre}
  const [popProds, setPopProds] = useState([])
  const [popIdx, setPopIdx] = useState(0)
  const [popLoad, setPopLoad] = useState(false)

  const abrirOrigen = async (row) => {
    if (!row.origen_id || !row.num_productos) return
    setPopOrigen({ nombre: row.origen }); setPopIdx(0); setPopProds([]); setPopLoad(true)
    const { data } = await supabase.from('productos')
      .select('id,codigo,nombre,precio_costo,precio_venta,cantidad,color,foto_url,atributos,categoria_id,origen_id,linea_id,seccion_id,empresa_id')
      .eq('origen_id', row.origen_id).eq('activo', true).order('codigo')
    setPopProds(data || []); setPopLoad(false)
  }
  const cerrarPop = () => { setPopOrigen(null); setPopProds([]); setPopIdx(0) }
  const popProd = popProds[popIdx]
  const editarEnCatalogo = () => {
    if (!popProd) return
    if (setRetorno) setRetorno('reporteOrigenes')
    setEditP(popProd); cerrarPop(); setScr('registrar')
  }

  // ── Editar el ORIGEN (desde el nombre) ──
  const editarOrigen = (row) => {
    const o = (oris || []).find(x => x.id === row.origen_id)
    if (!o) { notify('Origen no encontrado en esta línea', 'error'); return }
    if (setRetorno) setRetorno('reporteOrigenes')
    if (setOrigenEdit) setOrigenEdit(o)
    setScr('origenes')
  }

  // ── Cambiar "Revisado" del origen (check) ──
  const toggleRevisado = async (row) => {
    const nuevo = !row.revisado
    setRows(rs => rs.map(r => r.origen_id === row.origen_id ? { ...r, revisado: nuevo } : r))
    const { error } = await supabase.from('origenes').update({ revisado: nuevo }).eq('id', row.origen_id)
    if (error) {
      setRows(rs => rs.map(r => r.origen_id === row.origen_id ? { ...r, revisado: !nuevo } : r))
      notify('No se pudo actualizar: ' + error.message, 'error')
    } else {
      notify(nuevo ? '✅ Marcado como revisado' : 'Marcado como no revisado')
    }
  }

  // ── Visor de VENDIDOS de un origen ──
  const [popVen, setPopVen] = useState(null) // {nombre}
  const [popVenList, setPopVenList] = useState([])
  const [popVenIdx, setPopVenIdx] = useState(0)
  const [popVenLoad, setPopVenLoad] = useState(false)
  const abrirVendidos = async (row) => {
    if (!row.origen_id || !row.und_vendidas) return
    setPopVen({ nombre: row.origen }); setPopVenIdx(0); setPopVenList([]); setPopVenLoad(true)
    // productos de ese origen
    const { data: prodsO } = await supabase.from('productos').select('id,codigo,nombre,foto_url').eq('origen_id', row.origen_id)
    const ids = (prodsO || []).map(p => p.id)
    const mapP = {}; (prodsO || []).forEach(p => { mapP[p.id] = p })
    if (!ids.length) { setPopVenLoad(false); return }
    // 1) Ventas que apuntan directo a un producto de este origen
    const { data: vtas } = await supabase.from('ventas')
      .select('id,producto_id,nombre_producto,codigo_producto,cantidad,precio_venta_real,metodo_pago,created_at,foto_url')
      .eq('empresa_id', eid).in('producto_id', ids).order('created_at', { ascending: false })
    // 2) Ventas genéricas (sin producto) redirigidas a este origen — también cuentan en el reporte
    const { data: vtasGen } = await supabase.from('ventas')
      .select('id,producto_id,nombre_producto,codigo_producto,cantidad,precio_venta_real,metodo_pago,created_at,foto_url')
      .eq('empresa_id', eid).eq('origen_id', row.origen_id).is('producto_id', null).order('created_at', { ascending: false })
    const lista = [
      ...(vtas || []).map(v => ({ ...v, prod: { ...(mapP[v.producto_id] || {}), foto_url: (mapP[v.producto_id] || {}).foto_url || v.foto_url } })),
      ...(vtasGen || []).map(v => ({ ...v, prod: { nombre: v.nombre_producto || 'Venta genérica', codigo: v.codigo_producto || '—', foto_url: v.foto_url } }))
    ].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    setPopVenList(lista); setPopVenLoad(false)
  }
  const cerrarVen = () => { setPopVen(null); setPopVenList([]); setPopVenIdx(0) }
  const venItem = popVenList[popVenIdx]

  const tot = visibles.reduce((a, r) => ({
    und_declaradas: a.und_declaradas + r.und_declaradas,
    und_registradas: a.und_registradas + r.und_registradas,
    inv_declarada: a.inv_declarada + r.inv_declarada,
    und_vendidas: a.und_vendidas + r.und_vendidas,
    vendido_soles: a.vendido_soles + r.vendido_soles,
    costo_recuperado: a.costo_recuperado + r.costo_recuperado
  }), { und_declaradas: 0, und_registradas: 0, inv_declarada: 0, und_vendidas: 0, vendido_soles: 0, costo_recuperado: 0 })

  const exportar = () => {
    const aoa = [['Revisado', 'Origen', 'Proveedor', 'Und declaradas', 'Und registradas', 'Costo unit', 'Inversion declarada', 'Und vendidas', 'Vendido S/', 'Costo recuperado']]
    visibles.forEach(r => aoa.push([r.revisado ? 'Sí' : 'No', r.origen, r.proveedor, r.und_declaradas, r.und_registradas, r.costo_unit, r.inv_declarada, r.und_vendidas, r.vendido_soles, r.costo_recuperado]))
    aoa.push(['', 'TOTAL', '', tot.und_declaradas, tot.und_registradas, '', tot.inv_declarada, tot.und_vendidas, tot.vendido_soles, tot.costo_recuperado])
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Reporte Origenes')
    XLSX.writeFile(wb, 'reporte_origenes_' + new Date().toISOString().split('T')[0] + '.xlsx')
    notify('Exportado')
  }

  const tdS = { padding: '6px 8px', fontSize: 11, borderBottom: '1px solid ' + G.border, whiteSpace: 'nowrap' }
  const thS = { padding: '6px 8px', fontSize: 10, fontWeight: 700, textAlign: 'left', color: G.muted, borderBottom: '2px solid ' + G.border, whiteSpace: 'nowrap' }
  const num = { textAlign: 'right' }

  return (
    <div>
      <Hdr tit={tit} sec="📈 Reporte de Orígenes" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        <button onClick={cargar} disabled={loading} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>{loading ? '⏳ Cargando...' : '🔄 Refrescar'}</button>
        {/* Filtro de proveedores */}
        <div style={{ marginBottom: 12 }}>
          <p style={{ fontSize: 11, color: G.muted, margin: '0 0 6px' }}>Filtrar por proveedor (ninguno = todos):</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {proveedores.map(pv => {
              const on = filtro.includes(pv.id)
              return (
                <button key={pv.id} onClick={() => toggleFiltro(pv.id)}
                  style={{ padding: '5px 12px', borderRadius: 16, border: '1px solid ' + (on ? G.gold : G.border), background: on ? G.gold : '#fff', color: on ? '#fff' : G.text, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  {on ? '✓ ' : ''}{pv.nombre}
                </button>
              )
            })}
            {filtro.length > 0 && <button onClick={() => setFiltro([])} style={{ padding: '5px 12px', borderRadius: 16, border: '1px solid ' + G.border, background: '#fff', color: G.err, fontSize: 12, cursor: 'pointer' }}>Limpiar</button>}
          </div>
        </div>

        {/* Filtro por origen */}
        <div style={{ marginBottom: 12 }}>
          <p style={{ fontSize: 11, color: G.muted, margin: '0 0 6px' }}>Filtrar por origen:</p>
          <select value={filtroOrigen} onChange={e => setFiltroOrigen(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 12, background: '#fff', color: G.text }}>
            <option value="">📋 Todos los orígenes</option>
            {origenesDisp.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>

        <button onClick={exportar} style={{ width: '100%', padding: 10, borderRadius: 8, border: 'none', background: G.ok, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>📥 Exportar Excel</button>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 30, color: G.muted }}>Cargando...</div>
        ) : (
          <div style={{ overflowX: 'auto', background: '#fff', borderRadius: 10, border: '1px solid ' + G.border }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 720 }}>
              <thead>
                <tr>
                  <th style={{ ...thS, textAlign: 'center' }}>Rev.</th>
                  <th style={thS}>Origen</th>
                  <th style={thS}>Proveedor</th>
                  <th style={{ ...thS, ...num }}>Und decl.</th>
                  <th style={{ ...thS, ...num }}>Und reg.</th>
                  <th style={{ ...thS, ...num }}>Costo u.</th>
                  <th style={{ ...thS, ...num }}>Inv. decl.</th>
                  <th style={{ ...thS, ...num }}>Und vend.</th>
                  <th style={{ ...thS, ...num }}>Vendido S/</th>
                  <th style={{ ...thS, ...num }}>Costo rec.</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((r, i) => (
                  <tr key={i} style={{ background: r.revisado ? '#F0FDF4' : 'transparent' }}>
                    <td style={{ ...tdS, textAlign: 'center' }}>
                      <span onClick={() => toggleRevisado(r)} title={r.revisado ? 'Revisado (clic para desmarcar)' : 'No revisado (clic para marcar)'}
                        style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 6, border: '2px solid ' + (r.revisado ? G.ok : G.border), background: r.revisado ? G.ok : '#fff', color: '#fff', fontSize: 14, fontWeight: 900 }}>
                        {r.revisado ? '✓' : ''}
                      </span>
                    </td>
                    <td style={tdS}><span onClick={() => editarOrigen(r)} style={{ color: G.gold, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>{r.origen}</span></td>
                    <td style={tdS}>{r.proveedor || '—'}</td>
                    <td style={{ ...tdS, ...num }}>{r.und_declaradas}</td>
                    <td style={{ ...tdS, ...num }}>{r.num_productos > 0
                      ? <span onClick={() => abrirOrigen(r)} style={{ color: '#2563EB', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>{r.und_registradas}</span>
                      : r.und_registradas}</td>
                    <td style={{ ...tdS, ...num }}>{r.costo_unit !== '' ? r.costo_unit : '—'}</td>
                    <td style={{ ...tdS, ...num }}>{r.inv_declarada.toFixed(1)}</td>
                    <td style={{ ...tdS, ...num }}>{r.und_vendidas > 0
                      ? <span onClick={() => abrirVendidos(r)} style={{ color: '#059669', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>{r.und_vendidas}</span>
                      : r.und_vendidas}</td>
                    <td style={{ ...tdS, ...num }}>{r.vendido_soles.toFixed(1)}</td>
                    <td style={{ ...tdS, ...num }}>{r.costo_recuperado.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: G.goldLt, fontWeight: 800 }}>
                  <td style={tdS}></td>
                  <td style={{ ...tdS, fontWeight: 800 }}>TOTAL</td>
                  <td style={tdS}></td>
                  <td style={{ ...tdS, ...num, fontWeight: 800 }}>{tot.und_declaradas}</td>
                  <td style={{ ...tdS, ...num, fontWeight: 800 }}>{tot.und_registradas}</td>
                  <td style={tdS}></td>
                  <td style={{ ...tdS, ...num, fontWeight: 800 }}>{tot.inv_declarada.toFixed(1)}</td>
                  <td style={{ ...tdS, ...num, fontWeight: 800 }}>{tot.und_vendidas}</td>
                  <td style={{ ...tdS, ...num, fontWeight: 800 }}>{tot.vendido_soles.toFixed(1)}</td>
                  <td style={{ ...tdS, ...num, fontWeight: 800 }}>{tot.costo_recuperado.toFixed(1)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Popup: productos del origen */}
        {popOrigen && (
          <div onClick={cerrarPop} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 380, maxHeight: '90vh', overflow: 'auto' }}>
              <div style={{ background: G.gold, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
                <div>
                  <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: 10, margin: 0 }}>Origen</p>
                  <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>{popOrigen.nombre}</p>
                </div>
                <button onClick={cerrarPop} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>

              {popLoad ? (
                <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>⏳ Cargando productos...</div>
              ) : !popProd ? (
                <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Sin productos</div>
              ) : (
                <div style={{ padding: 16 }}>
                  <p style={{ textAlign: 'center', fontSize: 12, color: G.muted, margin: '0 0 10px' }}>{popIdx + 1} / {popProds.length}</p>
                  {popProd.foto_url
                    ? <img src={popProd.foto_url} alt="" style={{ width: '100%', height: 340, objectFit: 'contain', borderRadius: 12, background: G.goldLt }} />
                    : <div style={{ width: '100%', height: 340, background: G.goldLt, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 48, opacity: 0.3 }}>📦</span></div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                    <span style={{ fontSize: 11, background: G.goldSf, color: G.goldDk, padding: '3px 8px', borderRadius: 5, fontWeight: 700 }}>{popProd.codigo}</span>
                    <span style={{ fontSize: 18, fontWeight: 900, color: G.gold }}>S/{popProd.precio_venta}</span>
                  </div>
                  <p style={{ fontSize: 15, fontWeight: 700, margin: '6px 0 2px', color: G.text }}>{popProd.nombre}</p>
                  <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>
                    Costo: S/{popProd.precio_costo ?? '—'} • Stock: {popProd.cantidad}
                    {popProd.color ? ' • ' + popProd.color : ''}
                    {popProd.atributos?.talla ? ' • T:' + popProd.atributos.talla : ''}
                  </p>

                  <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                    <button onClick={() => setPopIdx(i => Math.max(0, i - 1))} disabled={popIdx === 0}
                      style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: popIdx === 0 ? '#f5f5f5' : '#fff', color: popIdx === 0 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: popIdx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
                    <button onClick={() => setPopIdx(i => Math.min(popProds.length - 1, i + 1))} disabled={popIdx >= popProds.length - 1}
                      style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: popIdx >= popProds.length - 1 ? '#f5f5f5' : '#fff', color: popIdx >= popProds.length - 1 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: popIdx >= popProds.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
                  </div>
                  <button onClick={editarEnCatalogo} style={{ width: '100%', padding: 13, marginTop: 8, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>✏️ Editar en catálogo</button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Popup: vendidos del origen */}
        {popVen && (
          <div onClick={cerrarVen} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 380, maxHeight: '92vh', overflow: 'auto' }}>
              <div style={{ background: '#059669', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
                <div>
                  <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: 10, margin: 0 }}>Vendidos de</p>
                  <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>{popVen.nombre}</p>
                </div>
                <button onClick={cerrarVen} style={{ background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: 8, width: 30, height: 30, color: '#fff', fontSize: 16, cursor: 'pointer' }}>✕</button>
              </div>
              {popVenLoad ? (
                <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>⏳ Cargando ventas...</div>
              ) : !venItem ? (
                <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Sin ventas</div>
              ) : (
                <div style={{ padding: 16 }}>
                  <p style={{ textAlign: 'center', fontSize: 12, color: G.muted, margin: '0 0 10px' }}>{popVenIdx + 1} / {popVenList.length}</p>
                  {venItem.prod?.foto_url
                    ? <img src={venItem.prod.foto_url} alt="" style={{ width: '100%', height: 300, objectFit: 'contain', borderRadius: 12, background: G.goldLt }} />
                    : <div style={{ width: '100%', height: 300, background: G.goldLt, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 48, opacity: 0.3 }}>📦</span></div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                    <span style={{ fontSize: 11, background: G.goldSf, color: G.goldDk, padding: '3px 8px', borderRadius: 5, fontWeight: 700 }}>{venItem.prod?.codigo || ''}</span>
                    <span style={{ fontSize: 18, fontWeight: 900, color: '#059669' }}>S/{venItem.precio_venta_real}</span>
                  </div>
                  <p style={{ fontSize: 15, fontWeight: 700, margin: '6px 0 2px', color: G.text }}>{venItem.prod?.nombre || ''}</p>
                  <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>
                    Cantidad: {venItem.cantidad}{venItem.metodo_pago ? ' • ' + venItem.metodo_pago : ''}
                    {venItem.created_at ? ' • ' + new Date(venItem.created_at).toLocaleDateString() : ''}
                  </p>
                  <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                    <button onClick={() => setPopVenIdx(i => Math.max(0, i - 1))} disabled={popVenIdx === 0} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: popVenIdx === 0 ? '#f5f5f5' : '#fff', color: popVenIdx === 0 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: popVenIdx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
                    <button onClick={() => setPopVenIdx(i => Math.min(popVenList.length - 1, i + 1))} disabled={popVenIdx >= popVenList.length - 1} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: popVenIdx >= popVenList.length - 1 ? '#f5f5f5' : '#fff', color: popVenIdx >= popVenList.length - 1 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: popVenIdx >= popVenList.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}


/* ═══════════════════════════════════════════════════════════
   PUBLICACIONES  ·  Portal de publicidad interno
   tipo (reel/normal) + fuente (grupos/categorías) + inicio/cierre
   + orden (auto/manual con reordenar) + texto + hashtags.
   ═══════════════════════════════════════════════════════════ */

// Genera una portada 9:16 (1080x1920) con branding de La Casita.
// Devuelve un dataURL (base64) listo para mostrar/aprobar/subir.
async function generarPortadaIA({ titulo, subtitulo, empresa }) {
  const W = 1080, H = 1920
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  // Fondo degradado rosado
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#ffe3f1'); g.addColorStop(1, '#fff')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  // Banda superior dorada
  ctx.fillStyle = '#C5A55A'; ctx.fillRect(0, 0, W, 230)
  // Nombre de la tienda
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'
  ctx.font = 'bold 70px Poppins, Arial'
  ctx.fillText((empresa?.nombre || 'LA CASITA DEL AHORRO').toUpperCase(), W / 2, 130)
  ctx.font = '600 34px Poppins, Arial'
  ctx.fillText(empresa?.slogan || 'Aquí todo es barato', W / 2, 185)
  // Título grande (categoría/grupo)
  ctx.fillStyle = '#e5007e'; ctx.font = 'bold 150px Poppins, Arial'
  wrapText(ctx, (titulo || 'PRODUCTOS').toUpperCase(), W / 2, 760, W - 120, 150)
  // Subtítulo (desde S/x)
  if (subtitulo) {
    ctx.fillStyle = '#8d0a4e'; ctx.font = 'bold 90px Poppins, Arial'
    ctx.fillText(subtitulo, W / 2, 1050)
  }
  // Pastilla inferior
  ctx.fillStyle = '#C5A55A'
  roundRect(ctx, 140, 1700, W - 280, 120, 60); ctx.fill()
  ctx.fillStyle = '#fff'; ctx.font = 'bold 48px Poppins, Arial'
  ctx.fillText('Visítanos en Caraz', W / 2, 1775)
  return c.toDataURL('image/jpeg', 0.9)
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath() }
function wrapText(ctx, text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '', yy = y
  for (const w of words) {
    const test = line ? line + ' ' + w : w
    if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = w; yy += lh } else line = test
  }
  ctx.fillText(line, x, yy)
}
// dataURL -> Blob para subir
function dataURLtoBlob(dataurl) {
  const arr = dataurl.split(','), mime = arr[0].match(/:(.*?);/)[1], bstr = atob(arr[1])
  let n = bstr.length; const u8 = new Uint8Array(n)
  while (n--) u8[n] = bstr.charCodeAt(n)
  return new Blob([u8], { type: mime })
}

export function PublicacionesScr(P) {
  const { eid, tit, prods, allProds, setScr, notify, consign } = P
  const todosProds = allProds || prods || []
  const esTercero = !!consign                       // entró una consignataria (solo Visualizar)

  const [pubs, setPubs] = useState([])
  const [grupos, setGrupos] = useState([])          // [{id,nombre}]
  const [grupoMap, setGrupoMap] = useState({})      // { producto_id:[grupo_id,...] }
  const [categorias, setCategorias] = useState([])  // [{id,nombre}]
  const [terceros, setTerceros] = useState([])      // [{id,nombre}] para el selector "Pertenece a"
  const [miTerceroId, setMiTerceroId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [edit, setEdit] = useState(null)
  const [preview, setPreview] = useState(null)

  const cargar = async () => {
    setLoading(true)
    // Terceros de la empresa (para el selector "Pertenece a")
    const { data: ts } = await supabase.from('terceros').select('id,nombre,origen_id').eq('empresa_id', eid).eq('activo', true).order('nombre')
    setTerceros(ts || [])
    // Si es consignataria, ubicar su tercero por su origen de login
    let terceroId = null
    if (esTercero && consign?.id) {
      terceroId = (ts || []).find(t => t.origen_id === consign.id)?.id || null
      setMiTerceroId(terceroId)
    }
    const { data: gs } = await supabase.from('grupos_revision').select('id,nombre').eq('empresa_id', eid).order('nombre')
    setGrupos(gs || [])
    const { data: pg } = await supabase.from('producto_grupo').select('grupo_id,producto_id')
    const m = {}; (pg || []).forEach(r => { (m[r.producto_id] = m[r.producto_id] || []).push(r.grupo_id) }); setGrupoMap(m)
    const { data: cs } = await supabase.from('categorias').select('id,nombre').eq('empresa_id', eid).eq('activo', true).order('nombre')
    setCategorias(cs || [])
    // Publicaciones: dueña ve todas; tercero solo las marcadas como suyas
    let qp = supabase.from('publicaciones').select('*, publicacion_grupos(grupo_id,orden), publicacion_items(producto_id,posicion)').eq('empresa_id', eid)
    if (esTercero) qp = qp.eq('tercero_id', terceroId)
    const { data: ps } = await qp.order('created_at', { ascending: false })
    setPubs(ps || [])
    setLoading(false)
  }
  useEffect(() => { if (eid) cargar() }, [eid])

  // Dueña marca a qué tercero pertenece una publicación (NULL = La Casita)
  const marcarTercero = async (pub, terceroId) => {
    await supabase.from('publicaciones').update({ tercero_id: terceroId }).eq('id', pub.id)
    await cargar(); notify(terceroId ? 'Marcada como de tercero' : 'Marcada como de la tienda')
  }

  // Resuelve los productos de una publicación (grupos + categorías) y los ordena
  const productosDe = (pub) => {
    const gids = (pub.publicacion_grupos || []).map(g => g.grupo_id)
    const cids = (pub.categorias_ids || []) // guardado como texto CSV en campo categorias_ids
    const exc = (pub.excluidos || []).map(Number)
    let items = todosProds.filter(p => {
      const porGrupo = (grupoMap[p.id] || []).some(g => gids.includes(g))
      const porCat = cids.includes(String(p.categoria_id))
      return (porGrupo || porCat) && p.foto_url && !exc.includes(p.id)
    })
    if (pub.orden_modo === 'manual' && (pub.publicacion_items || []).length) {
      const pos = {}; pub.publicacion_items.forEach(it => { pos[it.producto_id] = it.posicion })
      items = [...items].sort((a, b) => (pos[a.id] ?? 999) - (pos[b.id] ?? 999))
    } else if (pub.orden_modo === 'precio_desc') items = [...items].sort((a, b) => (b.precio_venta || 0) - (a.precio_venta || 0))
    else items = [...items].sort((a, b) => (a.precio_venta || 0) - (b.precio_venta || 0))
    return items
  }

  const toggleEstado = async (pub) => {
    const nuevo = pub.estado === 'activa' ? 'inactiva' : 'activa'
    if (nuevo === 'activa') {
      if (pub.inicio_tipo === 'generado' && !pub.inicio_aprobado) { notify('Falta aprobar la portada de inicio', 'error'); return }
      if (pub.cierre_tipo === 'generado' && !pub.cierre_aprobado) { notify('Falta aprobar la portada de cierre', 'error'); return }
    }
    await supabase.from('publicaciones').update({ estado: nuevo }).eq('id', pub.id)
    await cargar(); notify(nuevo === 'activa' ? '✅ Publicación activa' : 'Desactivada')
  }

  const eliminar = async (pub) => {
    if (!confirm('¿Eliminar la publicación "' + pub.titulo + '"? No borra productos ni grupos.')) return
    await supabase.from('publicaciones').delete().eq('id', pub.id)
    await cargar(); notify('Publicación eliminada')
  }

  if (edit) return <PublicacionEditor P={P} grupos={grupos} grupoMap={grupoMap} categorias={categorias} todosProds={todosProds} terceros={terceros} pub={edit} onClose={() => { setEdit(null); cargar() }} />
  if (preview) return <PublicacionPreview pub={preview} productos={productosDe(preview)} empresa={P.emp} onClose={() => setPreview(null)} />

  return (
    <div>
      <Hdr tit={tit} sec="📣 Publicaciones" onBack={() => setScr('submenu')} />
      <div style={{ padding: 16 }}>
        {esTercero
          ? <div>
              <div style={{ background: G.goldLt, border: '1px solid ' + G.gold, borderRadius: 10, padding: '10px 12px', marginBottom: 10 }}>
                <p style={{ fontSize: 12, color: G.goldDk, margin: 0, fontWeight: 600 }}>👁️ Estás viendo tus publicaciones (solo lectura). Las crea y administra la tienda.</p>
              </div>
              <button onClick={() => setScr('grupos')} style={{ width: '100%', padding: 13, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 14, fontWeight: 800, cursor: 'pointer', marginBottom: 14 }}>👥 Mis grupos de Facebook</button>
            </div>
          : <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <button onClick={() => setEdit({})} style={{ flex: 1, minWidth: 160, padding: 13, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>+ Nueva publicación</button>
              <button onClick={() => setScr('grupos')} style={{ padding: '13px 16px', borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 14, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>👥 Grupos</button>
              <button onClick={() => setScr('programador')} style={{ padding: '13px 16px', borderRadius: 10, border: '1px solid ' + G.gold, background: G.goldLt, color: G.goldDk, fontSize: 14, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>⏰ Programador</button>
            </div>}
        {loading ? <p style={{ textAlign: 'center', color: G.muted, fontSize: 13 }}>Cargando…</p>
          : pubs.length === 0 ? <p style={{ textAlign: 'center', color: G.muted, fontSize: 13, padding: 20 }}>Aún no hay publicaciones. Crea la primera.</p>
            : pubs.map(pub => {
              const nFuentes = (pub.publicacion_grupos || []).length + (pub.categorias_ids || []).length
              const nProds = productosDe(pub).length
              const activa = pub.estado === 'activa'
              return (
                <div key={pub.id} style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid ' + G.border, marginBottom: 10, boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 5, background: pub.tipo === 'reel' ? '#EDE9FE' : pub.tipo === 'manual' ? '#FEF3C7' : '#E0F2FE', color: pub.tipo === 'reel' ? '#6D28D9' : pub.tipo === 'manual' ? '#92400E' : '#0369A1' }}>{pub.tipo === 'reel' ? '🎬 Reel' : pub.tipo === 'manual' ? '✍️ Manual' : '🖼️ Normal'}</span>
                        <p style={{ fontSize: 14, fontWeight: 800, margin: 0, color: G.text }}>{pub.titulo}</p>
                      </div>
                      <p style={{ fontSize: 11, color: G.muted, margin: '4px 0 0' }}>
                        {pub.tipo === 'manual'
                          ? `${(pub.media_manual || []).length} archivo${(pub.media_manual || []).length !== 1 ? 's' : ''}`
                          : `${nFuentes} fuente${nFuentes !== 1 ? 's' : ''} • ${nProds} producto${nProds !== 1 ? 's' : ''}`}
                        {pub.tercero_id != null && <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 4, background: '#EDE9FE', color: '#6D28D9' }}>
                          {(terceros.find(t => t.id === pub.tercero_id)?.nombre) || 'Tercero'}
                        </span>}
                      </p>
                    </div>
                    {!esTercero && <button onClick={() => toggleEstado(pub)} style={{ padding: '5px 10px', borderRadius: 20, border: 'none', background: activa ? '#059669' : '#E5E7EB', color: activa ? '#fff' : '#6B7280', fontSize: 11, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>{activa ? '● Activa' : '○ Inactiva'}</button>}
                    {esTercero && <span style={{ padding: '5px 10px', borderRadius: 20, background: activa ? '#059669' : '#E5E7EB', color: activa ? '#fff' : '#6B7280', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' }}>{activa ? '● Activa' : '○ Inactiva'}</span>}
                  </div>

                  {/* Selector "Pertenece a" — solo la dueña */}
                  {!esTercero && <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <span style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Pertenece a:</span>
                    <select value={pub.tercero_id ?? ''} onChange={e => marcarTercero(pub, e.target.value ? Number(e.target.value) : null)}
                      style={{ flex: 1, padding: '6px 8px', borderRadius: 7, border: '1px solid ' + G.border, fontSize: 12, color: G.text, background: '#fff' }}>
                      <option value="">La Casita (yo)</option>
                      {terceros.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                    </select>
                  </div>}

                  <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <button onClick={() => setPreview(pub)} style={{ flex: 1, padding: 9, borderRadius: 8, border: '1px solid ' + G.gold, background: G.goldLt, color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>👁️ Visualizar</button>
                    {!esTercero && <button onClick={() => setEdit(pub)} style={{ flex: 1, padding: 9, borderRadius: 8, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>✏️ Editar</button>}
                    {!esTercero && <button onClick={() => eliminar(pub)} style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🗑️</button>}
                  </div>
                </div>
              )
            })}
      </div>
    </div>
  )
}



/* ─── Marco de post de Facebook (cabecera + caption + contenido + acciones) ─── */
function FBPost({ empresa, texto, hashtags, children, w = 320 }) {
  const nombre = empresa?.nombre || 'La Casita del Ahorro'
  const inicial = nombre.charAt(0).toUpperCase()
  return (
    <div style={{ width: w, background: '#fff', border: '1px solid #dde1e6', borderRadius: 10, overflow: 'hidden', boxShadow: '0 1px 6px rgba(0,0,0,0.08)' }}>
      {/* cabecera */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px' }}>
        <div style={{ width: 38, height: 38, borderRadius: '50%', background: G.gold, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 18 }}>{inicial}</div>
        <div style={{ flex: 1 }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#050505' }}>{nombre}</p>
          <p style={{ margin: 0, fontSize: 11, color: '#65676b' }}>Ahora · 🌎</p>
        </div>
        <span style={{ color: '#65676b', fontSize: 18 }}>⋯</span>
      </div>
      {/* caption */}
      {(texto || hashtags) && <div style={{ padding: '0 12px 10px' }}>
        {texto && <p style={{ margin: 0, fontSize: 13, color: '#050505', whiteSpace: 'pre-wrap', lineHeight: 1.35 }}>{texto}</p>}
        {hashtags && <p style={{ margin: '4px 0 0', fontSize: 13, color: '#385898' }}>{hashtags}</p>}
      </div>}
      {/* contenido */}
      <div style={{ background: '#000' }}>{children}</div>
      {/* acciones decorativas */}
      <div style={{ display: 'flex', justifyContent: 'space-around', padding: '8px 0', borderTop: '1px solid #eceef0', color: '#65676b', fontSize: 13, fontWeight: 600 }}>
        <span>👍 Me gusta</span><span>💬 Comentar</span><span>↪️ Compartir</span>
      </div>
    </div>
  )
}

/* ─── Contenido de post MANUAL: imágenes/videos subidos por el usuario ─── */
function ManualContent({ media = [], w = 320 }) {
  const [i, setI] = useState(0)
  if (!media.length) return <div style={{ width: w, height: w, background: '#f0f2f5', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8a8d91', fontSize: 13 }}>Sube imágenes o video</div>
  const m = media[Math.min(i, media.length - 1)]
  return (
    <div style={{ width: w, position: 'relative', background: '#000' }}>
      {m.tipo === 'video'
        ? <video src={m.url} controls style={{ width: '100%', maxHeight: w * 1.3, display: 'block', objectFit: 'contain', background: '#000' }} />
        : <img src={m.url} alt="" style={{ width: '100%', maxHeight: w * 1.3, display: 'block', objectFit: 'contain', background: '#000' }} />}
      {media.length > 1 && <>
        <button onClick={() => setI(x => Math.max(0, x - 1))} disabled={i === 0} style={{ position: 'absolute', left: 6, top: '50%', transform: 'translateY(-50%)', width: 32, height: 32, borderRadius: 16, border: 'none', background: 'rgba(0,0,0,.5)', color: '#fff', fontSize: 16, cursor: i === 0 ? 'default' : 'pointer', opacity: i === 0 ? 0.3 : 1 }}>‹</button>
        <button onClick={() => setI(x => Math.min(media.length - 1, x + 1))} disabled={i >= media.length - 1} style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', width: 32, height: 32, borderRadius: 16, border: 'none', background: 'rgba(0,0,0,.5)', color: '#fff', fontSize: 16, cursor: i >= media.length - 1 ? 'default' : 'pointer', opacity: i >= media.length - 1 ? 0.3 : 1 }}>›</button>
        <span style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 10 }}>{i + 1}/{media.length}</span>
      </>}
    </div>
  )
}

/* ─── Teléfono reproductor de reel (con volver a ver) ─── */
function ReelPhone({ slides, w = 300, opts = { codigo: true, precio: true, nombre: true } }) {
  const h = Math.round(w * 16 / 9)
  const [idx, setIdx] = useState(0)
  const [estado, setEstado] = useState('idle') // idle | playing | ended
  const timer = useRef(null)
  const DUR = 1100
  useEffect(() => { setIdx(0); setEstado('idle') }, [slides.length])
  useEffect(() => {
    if (estado !== 'playing') return
    timer.current = setTimeout(() => setIdx(i => { if (i >= slides.length - 1) { setEstado('ended'); return i } return i + 1 }), DUR)
    return () => clearTimeout(timer.current)
  }, [estado, idx, slides.length])
  const play = () => { setIdx(0); setEstado('playing') }
  const sl = slides[idx] || slides[0]
  if (!slides.length) return <div style={{ width: w, height: h, background: '#faf0f6', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 20 }}><p style={{ color: G.muted, fontSize: 12 }}>Elige grupos o categorías</p></div>
  return (
    <div style={{ width: w, height: h, overflow: 'hidden', position: 'relative', background: '#000' }}>
      <div style={{ position: 'absolute', top: 7, left: 7, right: 7, display: 'flex', gap: 3, zIndex: 5 }}>
        {slides.map((_, i) => <div key={i} style={{ flex: 1, height: 3, borderRadius: 3, background: i < idx ? '#fff' : i === idx ? 'rgba(255,255,255,.7)' : 'rgba(255,255,255,.3)' }} />)}
      </div>
      {sl?.tipo === 'cover'
        ? <img src={sl.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : sl?.p && <div style={{ width: '100%', height: '100%', background: 'radial-gradient(circle at 50% 35%,#fff,#ffd9ec)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            {opts.codigo && <div style={{ fontSize: 12, color: '#9a8a92', fontWeight: 500, marginBottom: 6 }}>Cód. {sl.p.codigo}</div>}
            <div style={{ width: '80%', height: '56%', borderRadius: 14, overflow: 'hidden', background: '#fff', padding: 8, boxShadow: '0 8px 22px rgba(190,0,100,.3)' }}>
              <img src={sl.p.foto_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            </div>
            {opts.nombre && <div style={{ marginTop: 10, fontWeight: 800, color: '#8d0a4e', fontSize: 14, textAlign: 'center', padding: '0 10px', lineHeight: 1.2 }}>{sl.p.nombre}</div>}
            {opts.precio_venta && Number(sl.p.precio_venta) > 0 && <div style={{ marginTop: 7, background: '#ffcf00', color: '#8d0a4e', fontWeight: 900, fontSize: 21, padding: '5px 20px', borderRadius: 26 }}>S/ {sl.p.precio_venta}</div>}
          </div>}
      {estado === 'idle' && <div onClick={play} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.18)', cursor: 'pointer' }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(255,255,255,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: 0, height: 0, borderLeft: '16px solid ' + G.gold, borderTop: '10px solid transparent', borderBottom: '10px solid transparent', marginLeft: 4 }} />
        </div>
      </div>}
      {estado === 'ended' && <div onClick={play} style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.45)', cursor: 'pointer', color: '#fff' }}>
        <div style={{ fontSize: 34 }}>↻</div>
        <p style={{ fontSize: 14, fontWeight: 700, margin: '4px 0 0' }}>Volver a ver</p>
      </div>}
    </div>
  )
}

/* ─── Post Normal: 3 formatos (carrusel / collage / grilla) ─── */
function NormalContent({ productos, formato, w = 320, opts = { codigo: true, precio: true, nombre: true } }) {
  const [i, setI] = useState(0)
  useEffect(() => { setI(0) }, [productos.length, formato])
  if (!productos.length) return <div style={{ width: w, height: w, background: '#faf0f6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><p style={{ color: G.muted, fontSize: 12 }}>Elige productos</p></div>
  const Card = ({ p, hAuto }) => (
    <div style={{ position: 'relative', width: '100%', height: hAuto ? 'auto' : '100%', aspectRatio: hAuto ? '1/1' : undefined, background: '#fff' }}>
      <img src={p.foto_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', padding: '7% 6% 6%', boxSizing: 'border-box' }} />
      {opts.nombre && <span style={{ position: 'absolute', top: 7, left: '50%', transform: 'translateX(-50%)', maxWidth: '88%', color: '#8d0a4e', fontWeight: 800, fontSize: 13, textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nombre}</span>}
      {opts.codigo && <span style={{ position: 'absolute', bottom: 7, left: 8, color: '#b7b0a8', fontWeight: 600, fontSize: 10 }}>Cód. {p.codigo}</span>}
      {opts.precio && Number(p.precio_venta) > 0 && <span style={{ position: 'absolute', bottom: 6, right: 6, background: '#ffcf00', color: '#8d0a4e', fontWeight: 900, fontSize: 13, padding: '3px 10px', borderRadius: 20 }}>S/ {p.precio_venta}</span>}
    </div>
  )
  if (formato === 'collage') {
    const cols = productos.length <= 2 ? productos.length : 2
    return <div style={{ width: w, display: 'grid', gridTemplateColumns: `repeat(${cols},1fr)`, gap: 2 }}>
      {productos.slice(0, 4).map(p => <Card key={p.id} p={p} hAuto />)}
    </div>
  }
  if (formato === 'grilla') {
    return <div style={{ width: w, display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 2 }}>
      {productos.slice(0, 6).map(p => <Card key={p.id} p={p} hAuto />)}
    </div>
  }
  // carrusel
  const p = productos[i]
  return <div style={{ width: w, position: 'relative' }}>
    <div style={{ width: '100%', aspectRatio: '1/1', background: '#fff' }}><Card p={p} /></div>
    <div style={{ position: 'absolute', top: 8, right: 10, background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 12 }}>{i + 1}/{productos.length}</div>
    {i > 0 && <button onClick={() => setI(i - 1)} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.9)', fontSize: 16, cursor: 'pointer' }}>‹</button>}
    {i < productos.length - 1 && <button onClick={() => setI(i + 1)} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', width: 32, height: 32, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.9)', fontSize: 16, cursor: 'pointer' }}>›</button>}
  </div>
}

/* ─── Editor con preview estilo Facebook en vivo ─── */
function PublicacionEditor({ P, grupos, grupoMap, categorias, todosProds, pub, onClose, terceros = [] }) {
  const { eid, emp, tit, notify } = P
  const esNueva = !pub.id
  const [f, setF] = useState({
    titulo: pub.titulo || '', tipo: pub.tipo || 'reel', texto: pub.texto || '',
    hashtags: pub.hashtags || '', orden_modo: pub.orden_modo || 'precio_asc', formato_normal: pub.formato_normal || 'carrusel',
    mostrar_codigo: pub.mostrar_codigo ?? true, mostrar_precio: pub.mostrar_precio ?? true, mostrar_nombre: pub.mostrar_nombre ?? true,
    inicio_tipo: pub.inicio_tipo || 'ninguno', inicio_url: pub.inicio_url || '', inicio_aprobado: pub.inicio_aprobado || false,
    cierre_tipo: pub.cierre_tipo || 'ninguno', cierre_url: pub.cierre_url || '', cierre_aprobado: pub.cierre_aprobado || false
  })
  const [gruposSel, setGruposSel] = useState((pub.publicacion_grupos || []).map(g => g.grupo_id))
  const [catsSel, setCatsSel] = useState((pub.categorias_ids || []).map(x => Number(x)))
  const [excluidos, setExcluidos] = useState((pub.excluidos || []).map(Number))
  const [ordenManual, setOrdenManual] = useState((pub.publicacion_items || []).sort((a, b) => a.posicion - b.posicion).map(it => it.producto_id))
  const [mediaManual, setMediaManual] = useState(pub.media_manual || [])  // [{url, tipo:'imagen'|'video'}]
  const [subiendoMedia, setSubiendoMedia] = useState(false)
  const [collageTmp, setCollageTmp] = useState(null)   // {url, blob} vista previa antes de aceptar
  const [haciendoCollage, setHaciendoCollage] = useState(false)
  const [terceroId, setTerceroId] = useState(pub.tercero_id ?? null)      // "Pertenece a" (solo dueña)
  const [guardando, setGuardando] = useState(false)
  const [genIni, setGenIni] = useState(false)
  const [genFin, setGenFin] = useState(false)
  const mediaRef = useRef(null)
  const s = (k, v) => setF(o => ({ ...o, [k]: v }))

  // Subir imágenes/videos del post manual
  const subirMediaManual = async (files) => {
    if (!files || !files.length) return
    setSubiendoMedia(true)
    const nuevos = []
    for (const file of files) {
      const esVideo = /^video\//.test(file.type)
      try {
        const url = await subirFoto(file, 'postmanual_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))
        nuevos.push({ url, tipo: esVideo ? 'video' : 'imagen' })
      } catch (e) { /* sigue con los demás */ }
    }
    setMediaManual(prev => [...prev, ...nuevos])
    setSubiendoMedia(false)
    notify(nuevos.length + ' archivo(s) subido(s)')
  }
  const quitarMedia = (i) => setMediaManual(prev => prev.filter((_, idx) => idx !== i))

  // Pegar imágenes con Ctrl+V (desde el portapapeles) en el post Manual
  useEffect(() => {
    if (f.tipo !== 'manual') return
    const onPaste = (e) => {
      const items = e.clipboardData?.items
      if (!items) return
      const files = []
      for (const it of items) { if (it.type && it.type.startsWith('image/')) { const file = it.getAsFile(); if (file) files.push(file) } }
      if (!files.length) return
      e.preventDefault()
      if (pegarEnMarcoRef.current) { subirMarcoRef.current(files[0]) }  // pega el MARCO
      else { subirMediaManual(files) }                                  // pega las FOTOS
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [f.tipo])

  // Collage con las imágenes subidas (sin IA, gratis) → vista previa para aprobar
  const [conTexto, setConTexto] = useState(true)  // aviso con banda+WhatsApp, o collage limpio
  const hacerCollage = async () => {
    const imgs = mediaManual.filter(m => m.tipo === 'imagen').map(m => m.url)
    if (imgs.length < 2) { notify('Sube al menos 2 imágenes para unir', 'error'); return }
    setHaciendoCollage(true)
    try {
      const wsp = emp?.whatsapp || emp?.telefono || ''
      const opts = conTexto ? {
        titulo: (f.titulo || emp?.nombre || 'La Casita del Ahorro').toUpperCase().slice(0, 34),
        subtitulo: '',
        pie: wsp ? ('Pide por WhatsApp 📲 ' + wsp) : '',
        subpie: emp?.nombre ? (emp.nombre + (emp?.direccion ? ' · ' + emp.direccion : '')) : '',
      } : {}
      const blob = await generarCollage(imgs, opts)
      setCollageTmp({ url: URL.createObjectURL(blob), blob })
    } catch (e) { notify('No se pudo unir las imágenes: ' + e.message, 'error') }
    setHaciendoCollage(false)
  }
  // Aceptar el collage: lo sube y lo agrega. reemplazar=true quita las fotos sueltas que se combinaron.
  const aceptarCollage = async (reemplazar) => {
    if (!collageTmp) return
    setSubiendoMedia(true)
    try {
      const url = await subirFoto(collageTmp.blob, 'collage_' + Date.now())
      setMediaManual(prev => {
        const nueva = { url, tipo: 'imagen', esCollage: true }
        if (reemplazar) {
          // Deja solo: videos + collages previos + la nueva. Quita las fotos sueltas.
          const conservar = prev.filter(m => m.tipo === 'video' || m.esCollage)
          return [nueva, ...conservar]
        }
        return [nueva, ...prev]
      })
      notify(reemplazar ? 'Listo: quedó solo la imagen combinada' : 'Imagen agregada')
    } catch (e) { notify('Error al subir la imagen', 'error') }
    setCollageTmp(null); setSubiendoMedia(false)
  }

  // ── PLANTILLA / MARCO: subir marco, marcar recuadro, pegar fotos dentro ──
  const marcoRef = useRef(null)
  const cajaRef = useRef(null)
  const [marcoUrl, setMarcoUrl] = useState(null)          // URL del marco subido
  const [caja, setCaja] = useState(null)                  // {x,y,w,h} en 0..1 del recuadro
  const [dibujo, setDibujo] = useState(null)              // mientras arrastra
  const [subiendoMarco, setSubiendoMarco] = useState(false)
  const pegarEnMarcoRef = useRef(false)                   // si true, el Ctrl+V pega el MARCO (no las fotos)
  const subirMarcoRef = useRef(null)

  const subirMarco = async (file) => {
    if (!file) return
    setSubiendoMarco(true)
    try {
      const url = await subirFoto(file, 'marco_' + Date.now())
      // Recuadro sugerido en el centro (se puede reajustar arrastrando). Así el botón ya funciona.
      setMarcoUrl(url); setCaja({ x: 0.08, y: 0.26, w: 0.84, h: 0.5 })
    } catch (e) { notify('Error al subir el marco', 'error') }
    setSubiendoMarco(false)
  }
  subirMarcoRef.current = subirMarco
  const relM = (e) => {
    const r = cajaRef.current.getBoundingClientRect()
    const cx = (e.touches ? e.touches[0].clientX : e.clientX)
    const cy = (e.touches ? e.touches[0].clientY : e.clientY)
    return { x: Math.max(0, Math.min(1, (cx - r.left) / r.width)), y: Math.max(0, Math.min(1, (cy - r.top) / r.height)) }
  }
  const onMarcoDown = (e) => { const p = relM(e); setDibujo({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }) }
  const onMarcoMove = (e) => { if (!dibujo) return; const p = relM(e); setDibujo(d => ({ ...d, x1: p.x, y1: p.y })) }
  const onMarcoUp = () => {
    if (!dibujo) return
    const x = Math.min(dibujo.x0, dibujo.x1), y = Math.min(dibujo.y0, dibujo.y1)
    const w = Math.abs(dibujo.x1 - dibujo.x0), h = Math.abs(dibujo.y1 - dibujo.y0)
    if (w > 0.05 && h > 0.05) setCaja({ x, y, w, h })
    setDibujo(null)
  }
  const usarPlantilla = async () => {
    const imgs = mediaManual.filter(m => m.tipo === 'imagen').map(m => m.url)
    if (!marcoUrl) { notify('Sube primero el marco/plantilla', 'error'); return }
    if (!caja) { notify('Marca el recuadro donde van las fotos (arrastra sobre el marco)', 'error'); return }
    if (!imgs.length) { notify('Sube al menos 1 foto', 'error'); return }
    setHaciendoCollage(true)
    try {
      const blob = await componerConPlantilla(marcoUrl, imgs, caja)
      setCollageTmp({ url: URL.createObjectURL(blob), blob })
    } catch (e) { notify('No se pudo componer: ' + e.message, 'error') }
    setHaciendoCollage(false)
  }

  const toggleGrupo = (gid) => setGruposSel(gs => gs.includes(gid) ? gs.filter(x => x !== gid) : [...gs, gid])
  const toggleCat = (cid) => setCatsSel(cs => cs.includes(cid) ? cs.filter(x => x !== cid) : [...cs, cid])

  const prodsFuente = todosProds.filter(p => {
    const porGrupo = (grupoMap[p.id] || []).some(g => gruposSel.includes(g))
    const porCat = catsSel.includes(p.categoria_id)
    return (porGrupo || porCat) && p.foto_url
  })
  const prodsBase = prodsFuente.filter(p => !excluidos.includes(p.id))
  const toggleExcluir = (id) => setExcluidos(ex => ex.includes(id) ? ex.filter(x => x !== id) : [...ex, id])
  const prodsOrdenados = (() => {
    if (f.orden_modo === 'manual') { const pos = {}; ordenManual.forEach((id, i) => { pos[id] = i }); return [...prodsBase].sort((a, b) => (pos[a.id] ?? 999) - (pos[b.id] ?? 999)) }
    if (f.orden_modo === 'precio_desc') return [...prodsBase].sort((a, b) => (b.precio_venta || 0) - (a.precio_venta || 0))
    return [...prodsBase].sort((a, b) => (a.precio_venta || 0) - (b.precio_venta || 0))
  })()

  useEffect(() => {
    if (f.orden_modo !== 'manual') return
    setOrdenManual(prev => { const ids = prodsBase.map(p => p.id); const keep = prev.filter(id => ids.includes(id)); const nuevos = ids.filter(id => !keep.includes(id)); return [...keep, ...nuevos] })
  }, [f.orden_modo, gruposSel, catsSel])

  const mover = (id, dir) => setOrdenManual(arr => { const i = arr.indexOf(id); if (i < 0) return arr; const j = dir === 'up' ? i - 1 : i + 1; if (j < 0 || j >= arr.length) return arr; const n = [...arr];[n[i], n[j]] = [n[j], n[i]]; return n })

  const slidesReel = (() => {
    const out = []
    if (f.inicio_tipo !== 'ninguno' && f.inicio_url) out.push({ tipo: 'cover', url: f.inicio_url })
    prodsOrdenados.forEach(p => out.push({ tipo: 'prod', p }))
    if (f.cierre_tipo !== 'ninguno' && f.cierre_url) out.push({ tipo: 'cover', url: f.cierre_url })
    return out
  })()

  const subirImagen = async (file, campo) => {
    if (!file) return
    try { const url = await subirFoto(file, 'portada_' + campo + '_' + Date.now()); s(campo + '_url', url); s(campo + '_aprobado', true); notify('Imagen subida') } catch { notify('Error al subir imagen', 'error') }
  }
  const generarIA = async (campo) => {
    const setGen = campo === 'inicio' ? setGenIni : setGenFin
    setGen(true)
    try {
      const precios = prodsBase.map(p => Number(p.precio_venta) || 0).filter(Boolean)
      const minP = precios.length ? Math.min(...precios) : 0
      const nombreFuente = campo === 'inicio' ? (catsSel.length ? categorias.find(c => c.id === catsSel[0])?.nombre : grupos.find(g => g.id === gruposSel[0])?.nombre) || f.titulo || 'Productos' : '¡Te esperamos!'
      const dataUrl = await generarPortadaIA({ titulo: nombreFuente, subtitulo: campo === 'inicio' && minP ? 'DESDE S/' + minP : '', empresa: emp })
      const url = await subirFoto(dataURLtoBlob(dataUrl), 'ia_' + campo + '_' + Date.now())
      s(campo + '_url', url); s(campo + '_aprobado', false); notify('✨ Portada generada')
    } catch (e) { notify('No se pudo generar la portada', 'error') }
    setGen(false)
  }
  const elegirTipoPortada = (campo, v) => { s(campo + '_tipo', v); if (v === 'ninguno') { s(campo + '_url', ''); s(campo + '_aprobado', false) } if (v === 'generado' && !f[campo + '_url']) generarIA(campo) }

  const guardar = async () => {
    if (!f.titulo.trim()) { notify('Ponle un título', 'error'); return }
    const esManual = f.tipo === 'manual'
    if (esManual) {
      if (mediaManual.length === 0) { notify('Sube al menos una imagen o video', 'error'); return }
    } else {
      if (gruposSel.length === 0 && catsSel.length === 0) { notify('Elige al menos un grupo o categoría', 'error'); return }
    }
    setGuardando(true)
    const data = {
      empresa_id: eid, titulo: f.titulo.trim(), tipo: f.tipo, texto: f.texto, hashtags: f.hashtags,
      orden_modo: f.orden_modo, formato_normal: f.formato_normal, categorias_ids: esManual ? [] : catsSel.map(String), excluidos,
      mostrar_codigo: f.mostrar_codigo, mostrar_precio: f.mostrar_precio, mostrar_nombre: f.mostrar_nombre,
      inicio_tipo: f.tipo === 'reel' ? f.inicio_tipo : 'ninguno', inicio_url: f.inicio_url || null, inicio_aprobado: f.inicio_aprobado,
      cierre_tipo: f.tipo === 'reel' ? f.cierre_tipo : 'ninguno', cierre_url: f.cierre_url || null, cierre_aprobado: f.cierre_aprobado,
      media_manual: esManual ? mediaManual : [],
      tercero_id: terceroId
    }
    let pubId = pub.id
    if (esNueva) { const { data: nuevo, error } = await supabase.from('publicaciones').insert(data).select().single(); if (error) { notify('Error al guardar', 'error'); setGuardando(false); return } pubId = nuevo.id }
    else { await supabase.from('publicaciones').update(data).eq('id', pub.id) }
    await supabase.from('publicacion_grupos').delete().eq('publicacion_id', pubId)
    if (!esManual && gruposSel.length) await supabase.from('publicacion_grupos').insert(gruposSel.map((g, i) => ({ publicacion_id: pubId, grupo_id: g, orden: i })))
    await supabase.from('publicacion_items').delete().eq('publicacion_id', pubId)
    if (!esManual && f.orden_modo === 'manual' && ordenManual.length) await supabase.from('publicacion_items').insert(ordenManual.map((pid, i) => ({ publicacion_id: pubId, producto_id: pid, posicion: i })))
    setGuardando(false); notify(esNueva ? 'Publicación creada' : 'Guardada'); onClose()
  }

  const bloquePortada = (campo, label, generando) => (
    <div style={{ background: G.goldLt, borderRadius: 10, padding: 12, marginBottom: 10 }}>
      <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px', color: G.text }}>{label}</p>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        {[['ninguno', 'Ninguno'], ['adjunto', 'Subir'], ['generado', 'Generar IA']].map(([v, t]) => (
          <button key={v} onClick={() => elegirTipoPortada(campo, v)} style={{ flex: 1, padding: 8, borderRadius: 7, border: '1px solid ' + (f[campo + '_tipo'] === v ? G.gold : G.border), background: f[campo + '_tipo'] === v ? G.gold : '#fff', color: f[campo + '_tipo'] === v ? '#fff' : G.text, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{t}</button>
        ))}
      </div>
      {f[campo + '_tipo'] === 'adjunto' && <div><input type="file" accept="image/*" onChange={e => subirImagen(e.target.files[0], campo)} style={{ fontSize: 12 }} />{f[campo + '_url'] && <img src={f[campo + '_url']} alt="" style={{ width: 60, height: 106, objectFit: 'cover', borderRadius: 8, marginTop: 8, display: 'block' }} />}</div>}
      {f[campo + '_tipo'] === 'generado' && <div>
        {generando ? <p style={{ fontSize: 12, color: '#6D28D9', fontWeight: 700, margin: 0 }}>✨ Generando portada…</p>
          : f[campo + '_url'] ? <div>
            <img src={f[campo + '_url']} alt="" style={{ width: 60, height: 106, objectFit: 'cover', borderRadius: 8, marginBottom: 6, display: 'block' }} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button onClick={() => generarIA(campo)} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🔄 Regenerar</button>
              <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, color: f[campo + '_aprobado'] ? '#059669' : '#DC2626', fontWeight: 700 }}>
                <input type="checkbox" checked={f[campo + '_aprobado']} onChange={e => s(campo + '_aprobado', e.target.checked)} />{f[campo + '_aprobado'] ? '✅ Aprobada' : '⏳ Aprobar'}
              </label>
            </div>
          </div> : null}
      </div>}
    </div>
  )

  return (
    <div>
      <Hdr tit={tit} sec={esNueva ? '📣 Nueva publicación' : '✏️ Editar publicación'} onBack={onClose} />
      <div style={{ padding: 16, display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 320px', minWidth: 300, maxWidth: 560 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Título interno</label>
          <input value={f.titulo} onChange={e => s('titulo', e.target.value)} placeholder="Ej. Reel Vestidos Diciembre" style={iS(G)} />

          {/* Pertenece a (tercero) — solo la dueña */}
          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Pertenece a</label>
          <select value={terceroId ?? ''} onChange={e => setTerceroId(e.target.value ? Number(e.target.value) : null)} style={{ ...iS(G), cursor: 'pointer' }}>
            <option value="">La Casita (yo)</option>
            {terceros.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>

          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Tipo</label>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            {[['reel', '🎬 Reel'], ['normal', '🖼️ Normal'], ['manual', '✍️ Manual']].map(([v, t]) => (
              <button key={v} onClick={() => s('tipo', v)} style={{ flex: 1, padding: 11, borderRadius: 9, border: '1px solid ' + (f.tipo === v ? G.gold : G.border), background: f.tipo === v ? G.gold : '#fff', color: f.tipo === v ? '#fff' : G.text, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>{t}</button>
            ))}
          </div>
          {f.tipo === 'manual' && <p style={{ fontSize: 11, color: G.muted, margin: '-4px 0 10px' }}>Subes tus propias imágenes y/o video + texto, como un post normal de Facebook, pero este entra al Programador.</p>}

          {f.tipo === 'normal' && <>
            <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Formato del post</label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              {[['carrusel', '🎞️ Carrusel'], ['collage', '🖼️ Collage'], ['grilla', '▦ Grilla']].map(([v, t]) => (
                <button key={v} onClick={() => s('formato_normal', v)} style={{ flex: 1, padding: 9, borderRadius: 8, border: '1px solid ' + (f.formato_normal === v ? '#0369A1' : G.border), background: f.formato_normal === v ? '#0369A1' : '#fff', color: f.formato_normal === v ? '#fff' : G.text, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>{t}</button>
              ))}
            </div>
          </>}

          {/* ── MODO MANUAL: subir imágenes/videos ── */}
          {f.tipo === 'manual' && <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Imágenes y/o video ({mediaManual.length})</label>
            <input ref={mediaRef} type="file" accept="image/*,video/*" multiple onChange={e => { subirMediaManual(Array.from(e.target.files || [])); e.target.value = '' }} style={{ display: 'none' }} />
            <button type="button" onClick={() => mediaRef.current?.click()} disabled={subiendoMedia} style={{ width: '100%', padding: 12, borderRadius: 10, border: '1px dashed ' + G.gold, background: G.goldLt, color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: subiendoMedia ? 'default' : 'pointer', marginTop: 4 }}>
              {subiendoMedia ? '⏳ Subiendo…' : '📎 Agregar imágenes o video'}
            </button>
            <p style={{ fontSize: 11, color: G.muted, margin: '6px 0 0', textAlign: 'center' }}>💡 También puedes <strong>pegar</strong> una imagen con <strong>Ctrl+V</strong></p>

            {/* Opción de unir imágenes en un aviso (sin IA, gratis) */}
            {mediaManual.filter(m => m.tipo === 'imagen').length >= 2 && (
              <div style={{ marginTop: 8, background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: 10, padding: 10 }}>
                <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 7, color: '#6D28D9', fontWeight: 600, marginBottom: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={conTexto} onChange={e => setConTexto(e.target.checked)} />
                  Ponerle banda con el título y mi WhatsApp (aviso completo)
                </label>
                <button type="button" onClick={hacerCollage} disabled={haciendoCollage} style={{ width: '100%', padding: 11, borderRadius: 9, border: 'none', background: '#7c3aed', color: '#fff', fontSize: 13, fontWeight: 700, cursor: haciendoCollage ? 'default' : 'pointer' }}>
                  {haciendoCollage ? '🎨 Uniendo imágenes…' : '🎨 Unir todas las imágenes en una sola (con preview)'}
                </button>
              </div>
            )}

            {/* ── Usar un MARCO / PLANTILLA propio ── */}
            {mediaManual.filter(m => m.tipo === 'imagen').length >= 1 && (
              <div onMouseEnter={() => { pegarEnMarcoRef.current = true }} onMouseLeave={() => { pegarEnMarcoRef.current = false }}
                style={{ marginTop: 8, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: 10 }}>
                <p style={{ fontSize: 12, fontWeight: 700, color: '#c2410c', margin: '0 0 6px' }}>🖼️ Usar mi marco/plantilla</p>
                <p style={{ fontSize: 11, color: G.muted, margin: '0 0 8px' }}>Sube o pega tu marco (diseñado en Canva, etc.), marca con el dedo el recuadro donde van las fotos, y se pegan solas dentro.</p>
                <input ref={marcoRef} type="file" accept="image/*" onChange={e => { subirMarco(e.target.files?.[0]); e.target.value = '' }} style={{ display: 'none' }} />
                <button type="button" onClick={() => marcoRef.current?.click()} disabled={subiendoMarco} style={{ width: '100%', padding: 10, borderRadius: 9, border: '1px dashed #fb923c', background: '#fff', color: '#c2410c', fontSize: 13, fontWeight: 700, cursor: subiendoMarco ? 'default' : 'pointer' }}>
                  {subiendoMarco ? '⏳ Subiendo marco…' : (marcoUrl ? '🔄 Cambiar marco' : '📤 Subir marco/plantilla')}
                </button>
                <p style={{ fontSize: 11, color: G.muted, margin: '6px 0 0', textAlign: 'center' }}>💡 Con el mouse aquí, también puedes <strong>pegar el marco con Ctrl+V</strong></p>
                {marcoUrl && <div style={{ marginTop: 10 }}>
                  <p style={{ fontSize: 11, color: '#c2410c', fontWeight: 600, margin: '0 0 4px' }}>
                    {caja ? '✓ Recuadro verde listo (puedes ajustarlo arrastrando sobre el marco). Ya puedes rellenar.' : '👆 Arrastra sobre el marco para marcar el recuadro de las fotos'}
                  </p>
                  <div ref={cajaRef} onMouseDown={onMarcoDown} onMouseMove={onMarcoMove} onMouseUp={onMarcoUp} onMouseLeave={onMarcoUp}
                    onTouchStart={onMarcoDown} onTouchMove={onMarcoMove} onTouchEnd={onMarcoUp}
                    style={{ position: 'relative', width: '100%', maxWidth: 300, margin: '0 auto', borderRadius: 8, overflow: 'hidden', cursor: 'crosshair', touchAction: 'none', userSelect: 'none' }}>
                    <img src={marcoUrl} alt="marco" draggable={false} style={{ width: '100%', display: 'block', pointerEvents: 'none' }} />
                    {(() => { const b = dibujo ? { x: Math.min(dibujo.x0, dibujo.x1), y: Math.min(dibujo.y0, dibujo.y1), w: Math.abs(dibujo.x1 - dibujo.x0), h: Math.abs(dibujo.y1 - dibujo.y0) } : caja; return b && <div style={{ position: 'absolute', left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%', border: '2px dashed #16a34a', background: 'rgba(22,163,74,0.18)', pointerEvents: 'none' }} /> })()}
                  </div>
                  <button type="button" onClick={usarPlantilla} disabled={haciendoCollage || !caja} style={{ width: '100%', marginTop: 8, padding: 11, borderRadius: 9, border: 'none', background: !caja ? '#d6a07a' : '#ea580c', color: '#fff', fontSize: 13, fontWeight: 700, cursor: (haciendoCollage || !caja) ? 'default' : 'pointer' }}>
                    {haciendoCollage ? '🖼️ Componiendo…' : '🖼️ Rellenar marco con mis fotos (con preview)'}
                  </button>
                </div>}
              </div>
            )}

            {/* Vista previa del collage para aprobar */}
            {collageTmp && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.75)', zIndex: 9999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                <p style={{ color: '#fff', fontSize: 15, fontWeight: 700, margin: '0 0 12px' }}>Vista previa — así quedaría la imagen unida</p>
                <img src={collageTmp.url} alt="aviso" style={{ maxWidth: 'min(90vw, 420px)', maxHeight: '55vh', borderRadius: 12, boxShadow: '0 8px 30px rgba(0,0,0,.4)' }} />
                <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button type="button" onClick={() => setCollageTmp(null)} style={{ padding: '11px 18px', borderRadius: 10, border: '1px solid #fff', background: 'transparent', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>Descartar</button>
                  <button type="button" onClick={() => { setCollageTmp(null); marcoUrl && caja ? usarPlantilla() : hacerCollage() }} style={{ padding: '11px 18px', borderRadius: 10, border: 'none', background: '#555', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>🔄 Rehacer</button>
                  <button type="button" onClick={() => aceptarCollage(false)} disabled={subiendoMedia} style={{ padding: '11px 18px', borderRadius: 10, border: 'none', background: '#0369A1', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>+ Agregar (mantener fotos)</button>
                  <button type="button" onClick={() => aceptarCollage(true)} disabled={subiendoMedia} style={{ padding: '11px 18px', borderRadius: 10, border: 'none', background: '#16a34a', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>{subiendoMedia ? 'Guardando…' : '✓ Dejar solo esta'}</button>
                </div>
                <p style={{ color: '#ddd', fontSize: 12, marginTop: 10, maxWidth: 420, textAlign: 'center' }}>«Dejar solo esta» quita las fotos sueltas que ya están dentro de la imagen combinada.</p>
              </div>
            )}
            {mediaManual.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6, marginTop: 8 }}>
              {mediaManual.map((m, i) => (
                <div key={i} style={{ position: 'relative', aspectRatio: '1', borderRadius: 7, overflow: 'hidden', border: '1px solid ' + G.border }}>
                  {m.tipo === 'video'
                    ? <video src={m.url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} muted />
                    : <img src={m.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                  {m.tipo === 'video' && <span style={{ position: 'absolute', bottom: 2, left: 2, background: 'rgba(0,0,0,.65)', color: '#fff', fontSize: 9, padding: '1px 5px', borderRadius: 4 }}>🎬</span>}
                  <button type="button" onClick={() => quitarMedia(i)} style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, border: 'none', background: G.err, color: '#fff', fontSize: 11, cursor: 'pointer', lineHeight: 1 }}>×</button>
                </div>
              ))}
            </div>}
          </div>}

          {/* Grupos/categorías/productos — NO en modo manual */}
          {f.tipo !== 'manual' && <>
          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Grupos de productos ({gruposSel.length})</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {grupos.length === 0 ? <p style={{ fontSize: 11, color: G.muted }}>No hay grupos.</p>
              : grupos.map(g => { const sel = gruposSel.includes(g.id); const n = Object.values(grupoMap).filter(a => a.includes(g.id)).length; return <button key={g.id} onClick={() => toggleGrupo(g.id)} style={{ padding: '7px 11px', borderRadius: 20, border: '1px solid ' + (sel ? G.gold : G.border), background: sel ? G.gold : '#fff', color: sel ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{sel ? '✓ ' : ''}{g.nombre} ({n})</button> })}
          </div>

          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Categorías ({catsSel.length})</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {categorias.length === 0 ? <p style={{ fontSize: 11, color: G.muted }}>No hay categorías.</p>
              : categorias.map(c => { const sel = catsSel.includes(c.id); const n = todosProds.filter(p => p.categoria_id === c.id && p.foto_url).length; return <button key={c.id} onClick={() => toggleCat(c.id)} style={{ padding: '7px 11px', borderRadius: 20, border: '1px solid ' + (sel ? '#0369A1' : G.border), background: sel ? '#0369A1' : '#fff', color: sel ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{sel ? '✓ ' : ''}{c.nombre} ({n})</button> })}
          </div>
          <p style={{ fontSize: 11, color: G.gold, fontWeight: 600, margin: '0 0 8px' }}>{prodsBase.length} de {prodsFuente.length} productos en la publicación{excluidos.length ? ' · ' + excluidos.length + ' sacado' + (excluidos.length > 1 ? 's' : '') : ''}</p>

          {prodsFuente.length > 0 && <>
            <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Sacar productos (toca para quitar/incluir)</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 6, marginBottom: 12, background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 8 }}>
              {prodsFuente.map(p => {
                const fuera = excluidos.includes(p.id)
                return <div key={p.id} onClick={() => toggleExcluir(p.id)} title={p.nombre} style={{ position: 'relative', aspectRatio: '3/4', borderRadius: 7, overflow: 'hidden', cursor: 'pointer', border: '2px solid ' + (fuera ? '#DC2626' : 'transparent') }}>
                  <img src={p.foto_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: fuera ? 0.35 : 1 }} />
                  {fuera && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#DC2626', fontSize: 24, fontWeight: 900 }}>✕</div>}
                  {!fuera && <span style={{ position: 'absolute', bottom: 2, right: 2, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 8, padding: '1px 4px', borderRadius: 4 }}>{p.codigo}</span>}
                </div>
              })}
            </div>
          </>}

          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Orden de productos</label>
          <select value={f.orden_modo} onChange={e => s('orden_modo', e.target.value)} style={iS(G)}>
            <option value="precio_asc">Precio: menor a mayor</option>
            <option value="precio_desc">Precio: mayor a menor</option>
            <option value="manual">Manual (yo ordeno)</option>
          </select>

          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Datos sobre cada producto</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, margin: '4px 0 12px', padding: 10, background: '#fff', border: '1px solid ' + G.border, borderRadius: 8 }}>
            {[['mostrar_codigo', 'Código'], ['mostrar_precio', 'Precio'], ['mostrar_nombre', 'Nombre']].map(([k, t]) => (
              <label key={k} style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, color: G.text, fontWeight: 600, cursor: 'pointer' }}>
                <input type="checkbox" checked={f[k]} onChange={e => s(k, e.target.checked)} /> {t}
              </label>
            ))}
          </div>

          {f.orden_modo === 'manual' && prodsOrdenados.length > 0 && (
            <div style={{ background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 10, marginBottom: 12 }}>
              <p style={{ fontSize: 11, color: G.muted, margin: '0 0 8px' }}>Usa ◀ ▶ para mover cada producto</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
                {prodsOrdenados.map((p, i) => (
                  <div key={p.id} style={{ border: '1px solid ' + G.border, borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
                    <div style={{ position: 'relative', aspectRatio: '3/4', background: G.goldLt }}>
                      <span style={{ position: 'absolute', top: 4, left: 4, background: G.gold, color: '#fff', fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5, zIndex: 2 }}>{i + 1}</span>
                      <img src={p.foto_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                    <div style={{ padding: 4, fontSize: 9, textAlign: 'center', color: G.text, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{Number(p.precio_venta) > 0 ? 'S/' + p.precio_venta : 's/p'} · {p.codigo}</div>
                    <div style={{ display: 'flex', borderTop: '1px solid ' + G.border }}>
                      <button onClick={() => mover(p.id, 'up')} disabled={i === 0} style={{ flex: 1, padding: 4, border: 'none', background: i === 0 ? '#f5f5f5' : '#fff', color: i === 0 ? '#ccc' : G.text, fontSize: 13, cursor: i === 0 ? 'default' : 'pointer' }}>◀</button>
                      <button onClick={() => mover(p.id, 'down')} disabled={i === prodsOrdenados.length - 1} style={{ flex: 1, padding: 4, border: 'none', borderLeft: '1px solid ' + G.border, background: i === prodsOrdenados.length - 1 ? '#f5f5f5' : '#fff', color: i === prodsOrdenados.length - 1 ? '#ccc' : G.text, fontSize: 13, cursor: i === prodsOrdenados.length - 1 ? 'default' : 'pointer' }}>▶</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {f.tipo === 'reel' && <>
            {bloquePortada('inicio', '🟢 Inicio del reel', genIni)}
            {bloquePortada('cierre', '🔴 Cierre del reel', genFin)}
          </>}
          </>}

          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Texto del post</label>
          <textarea value={f.texto} onChange={e => s('texto', e.target.value)} placeholder="¡Llegó ropa importada al mejor costo!..." rows={3} style={{ ...iS(G), resize: 'vertical' }} />

          <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Hashtags</label>
          <input value={f.hashtags} onChange={e => s('hashtags', e.target.value)} placeholder="#Caraz #RopaImportada #LaCasitaDelAhorro" style={iS(G)} />

          <button onClick={guardar} disabled={guardando} style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: guardando ? '#ccc' : G.gold, color: '#fff', fontSize: 15, fontWeight: 800, cursor: guardando ? 'default' : 'pointer', marginTop: 10 }}>{guardando ? 'Guardando…' : (esNueva ? 'Crear publicación' : 'Guardar cambios')}</button>
        </div>

        {/* preview estilo Facebook en vivo */}
        <div style={{ flex: '0 0 auto', position: 'sticky', top: 16 }}>
          <p style={{ fontSize: 12, fontWeight: 800, color: G.goldDk, margin: '0 0 8px', textAlign: 'center' }}>Así se verá en Facebook</p>
          <FBPost empresa={emp} texto={f.texto} hashtags={f.hashtags}>
            {f.tipo === 'manual'
              ? <ManualContent media={mediaManual} w={320} />
              : f.tipo === 'reel'
                ? <ReelPhone slides={slidesReel} w={320} opts={{ codigo: f.mostrar_codigo, precio: f.mostrar_precio, nombre: f.mostrar_nombre }} />
                : <NormalContent productos={prodsOrdenados} formato={f.formato_normal} w={320} opts={{ codigo: f.mostrar_codigo, precio: f.mostrar_precio, nombre: f.mostrar_nombre }} />}
          </FBPost>
        </div>
      </div>
    </div>
  )
}

/* ─── Visualizador (solo lectura, desde la lista) ─── */
// Carga una imagen (crossOrigin) como promesa
function cargarImg(src) { return new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = rej; im.src = src }) }
// Dibuja una imagen "contain" dentro de un rect
function drawContain(ctx, img, x, y, w, h) {
  const r = Math.min(w / img.width, h / img.height)
  const dw = img.width * r, dh = img.height * r
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}
function pill(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath() }

// Genera UNA lámina individual limpia (1080x1080), idéntica al preview NormalContent.
// Foto contain con padding 7% 6% 6%, nombre morado centrado arriba,
// código gris abajo-izquierda, precio burbuja amarilla abajo-derecha. SIN cabecera, SIN pie.
async function generarLaminaProducto(p, opts) {
  const W = 1080, H = 1080
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H)
  // foto contain con padding equivalente a 7% top, 6% lados, 6% bottom
  const padT = Math.round(H * 0.07), padX = Math.round(W * 0.06), padB = Math.round(H * 0.06)
  try { const img = await cargarImg(p.foto_url); drawContain(ctx, img, padX, padT, W - padX * 2, H - padT - padB) } catch { }
  // nombre centrado arriba
  if (opts.nombre && p.nombre) {
    ctx.fillStyle = '#8d0a4e'; ctx.textAlign = 'center'; ctx.font = 'bold 44px Poppins, Arial'
    let nom = p.nombre; while (ctx.measureText(nom).width > W * 0.88 && nom.length > 4) nom = nom.slice(0, -1)
    if (nom !== p.nombre) nom = nom.slice(0, -1) + '…'
    ctx.fillText(nom, W / 2, 62)
  }
  // código abajo-izquierda gris suave
  if (opts.codigo && p.codigo) {
    ctx.fillStyle = '#b7b0a8'; ctx.textAlign = 'left'; ctx.font = '600 34px Poppins, Arial'
    ctx.fillText('Cód. ' + p.codigo, 26, H - 30)
  }
  // precio abajo-derecha en burbuja amarilla
  if (opts.precio && Number(p.precio_venta) > 0) {
    const t = 'S/ ' + p.precio_venta
    ctx.font = 'bold 44px Poppins, Arial'; const tw = ctx.measureText(t).width
    const bw = tw + 60, bh = 72, bx = W - bw - 24, by = H - bh - 20
    ctx.fillStyle = '#ffcf00'; pill(ctx, bx, by, bw, bh, 36); ctx.fill()
    ctx.fillStyle = '#8d0a4e'; ctx.textAlign = 'center'; ctx.fillText(t, bx + bw / 2, by + 50)
  }
  return c.toDataURL('image/jpeg', 0.92)
}

// Genera TODAS las láminas del post Normal (una por producto), como el carrusel del preview.
// Devuelve array de dataURLs en el orden de los productos.
async function generarLaminasPost(pub, productos, empresa, opts) {
  const out = []
  for (const p of productos) { out.push(await generarLaminaProducto(p, opts)); await new Promise(r => setTimeout(r, 60)) }
  return out
}

// Compatibilidad: generarImagenPost ahora devuelve la PRIMERA lámina (para usos que esperan una sola imagen)
async function generarImagenPost(pub, productos, empresa, opts) {
  if (!productos.length) return null
  return generarLaminaProducto(productos[0], opts)
}

function PublicacionPreview({ pub, productos, empresa, onClose }) {
  const esReel = pub.tipo === 'reel'
  const [generando, setGenerando] = useState(false)
  const opts = { codigo: pub.mostrar_codigo ?? true, precio: pub.mostrar_precio ?? true, nombre: pub.mostrar_nombre ?? true }
  const slidesReel = []
  if (esReel && pub.inicio_tipo !== 'ninguno' && pub.inicio_url) slidesReel.push({ tipo: 'cover', url: pub.inicio_url })
  productos.forEach(p => slidesReel.push({ tipo: 'prod', p }))
  if (esReel && pub.cierre_tipo !== 'ninguno' && pub.cierre_url) slidesReel.push({ tipo: 'cover', url: pub.cierre_url })

  const descargar = (dataUrl, nombre) => { const a = document.createElement('a'); a.href = dataUrl; a.download = nombre; document.body.appendChild(a); a.click(); a.remove() }

  const generar = async () => {
    setGenerando(true)
    try {
      if (!esReel) {
        const laminas = await generarLaminasPost(pub, productos, empresa, opts)
        let n = 0
        for (const dataUrl of laminas) {
          descargar(dataUrl, (pub.titulo || 'post').replace(/\s+/g, '_') + '_' + String(++n).padStart(2, '0') + '.jpg')
          await new Promise(r => setTimeout(r, 200))
        }
      } else {
        // Reel: genera cada lámina (portadas + productos) como imágenes numeradas
        let n = 0
        for (const sl of slidesReel) {
          const W = 1080, H = 1920
          const c = document.createElement('canvas'); c.width = W; c.height = H
          const ctx = c.getContext('2d')
          if (sl.tipo === 'cover') { try { const img = await cargarImg(sl.url); ctx.drawImage(img, 0, 0, W, H) } catch { } }
          else {
            const g = ctx.createRadialGradient(W / 2, H * 0.35, 0, W / 2, H * 0.35, H); g.addColorStop(0, '#fff'); g.addColorStop(1, '#ffd9ec')
            ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
            if (opts.codigo) { ctx.fillStyle = '#9a8a92'; ctx.textAlign = 'center'; ctx.font = '500 38px Poppins, Arial'; ctx.fillText('Cód. ' + sl.p.codigo, W / 2, 230) }
            ctx.fillStyle = '#fff'; pill(ctx, W * 0.1, 300, W * 0.8, H * 0.52, 30); ctx.fill()
            try { const img = await cargarImg(sl.p.foto_url); drawContain(ctx, img, W * 0.1 + 30, 330, W * 0.8 - 60, H * 0.52 - 60) } catch { }
            if (opts.nombre) { ctx.fillStyle = '#8d0a4e'; ctx.font = 'bold 56px Poppins, Arial'; ctx.fillText(sl.p.nombre, W / 2, H * 0.52 + 420) }
            if (opts.precio && Number(sl.p.precio_venta) > 0) { const t = 'S/ ' + sl.p.precio_venta; ctx.font = 'bold 90px Poppins, Arial'; const tw = ctx.measureText(t).width; ctx.fillStyle = '#ffcf00'; pill(ctx, W / 2 - tw / 2 - 40, H * 0.52 + 480, tw + 80, 130, 65); ctx.fill(); ctx.fillStyle = '#8d0a4e'; ctx.fillText(t, W / 2, H * 0.52 + 570) }
          }
          descargar(c.toDataURL('image/jpeg', 0.9), (pub.titulo || 'reel').replace(/\s+/g, '_') + '_' + String(++n).padStart(2, '0') + '.jpg')
          await new Promise(r => setTimeout(r, 250))
        }
      }
    } catch (e) { alert('No se pudo generar: ' + e.message) }
    setGenerando(false)
  }

  return (
    <div>
      <Hdr tit={pub.titulo} sec="👁️ Visualizar" onBack={onClose} />
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <FBPost empresa={empresa} texto={pub.texto} hashtags={pub.hashtags} w={340}>
          {pub.tipo === 'manual'
            ? <ManualContent media={pub.media_manual || []} w={340} />
            : esReel
              ? <ReelPhone slides={slidesReel} w={340} opts={opts} />
              : <NormalContent productos={productos} formato={pub.formato_normal || 'carrusel'} w={340} opts={opts} />}
        </FBPost>
        {pub.tipo !== 'manual' && <button onClick={generar} disabled={generando} style={{ width: '100%', maxWidth: 340, padding: 13, borderRadius: 10, border: 'none', background: generando ? '#ccc' : G.gold, color: '#fff', fontSize: 14, fontWeight: 800, cursor: generando ? 'default' : 'pointer', marginTop: 14 }}>{generando ? 'Generando…' : (esReel ? '⬇️ Generar láminas del reel' : '⬇️ Generar láminas del post (carrusel)')}</button>}
        {esReel && <p style={{ fontSize: 11, color: G.muted, marginTop: 8, maxWidth: 340, textAlign: 'center' }}>Se descargan las láminas en orden (inicio, productos, cierre). Las unes en video con música desde la app de FB/IG.</p>}
        {pub.tipo === 'manual' && <p style={{ fontSize: 11, color: G.muted, marginTop: 10, maxWidth: 340, textAlign: 'center' }}>Este post se publica tal cual (tus imágenes/video + texto) y entra al Programador.</p>}
      </div>
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════
   PROGRAMADOR DE PUBLICACIONES
   3 config: horarios+página FB · publicaciones activas · grupos
   + algoritmo rotativo que equilibra avisos y grupos.
   ═══════════════════════════════════════════════════════════ */

// ── Algoritmo rotativo: elige {publicacion, grupo} equilibrando ambos ──
// pubs: [{id, titulo}]  grupos: [{id, nombre}]  registro: [{publicacion_id, grupo_id, publicado_at}]
export function elegirProxima(pubs, grupos, registro) {
  if (!pubs.length || !grupos.length) return null
  const ahora = Date.now()
  // conteos y último uso por aviso y por grupo
  const cntPub = {}, cntGru = {}, ultPar = {}
  pubs.forEach(p => cntPub[p.id] = 0)
  grupos.forEach(g => cntGru[g.id] = 0)
  let ultimoPubId = null, ultimoGruId = null, ultTime = 0
  ;(registro || []).forEach(r => {
    if (cntPub[r.publicacion_id] != null) cntPub[r.publicacion_id]++
    if (cntGru[r.grupo_id] != null) cntGru[r.grupo_id]++
    ultPar[r.publicacion_id + '-' + r.grupo_id] = Math.max(ultPar[r.publicacion_id + '-' + r.grupo_id] || 0, new Date(r.publicado_at).getTime())
    const t = new Date(r.publicado_at).getTime()
    if (t > ultTime) { ultTime = t; ultimoPubId = r.publicacion_id; ultimoGruId = r.grupo_id }
  })
  // puntuar cada combinación: menos usada + más antigua = mejor
  let mejor = null, mejorScore = -Infinity
  for (const p of pubs) {
    for (const g of grupos) {
      // nunca el mismo par que la última vez
      if (p.id === ultimoPubId && g.id === ultimoGruId) continue
      const ult = ultPar[p.id + '-' + g.id] || 0
      const horasDesde = ult ? (ahora - ult) / 3600000 : 99999   // nunca usado = prioridad alta
      // score: prioriza aviso poco usado, grupo poco usado, y par antiguo
      const score = (horasDesde) - (cntPub[p.id] * 10) - (cntGru[g.id] * 10)
      if (score > mejorScore) { mejorScore = score; mejor = { publicacion: p, grupo: g } }
    }
  }
  return mejor
}

export function ProgramadorScr(P) {
  const { eid, tit, setScr, notify, consign, tabInicial, soloGrupos } = P
  const esTercero = !!consign                    // entró una consignataria (ej. Yoselin)
  const sg = soloGrupos || esTercero             // modo "solo mantenimiento de grupos" (sin horarios/activas/historial)
  const [tab, setTab] = useState(sg ? 'grupos' : (tabInicial || 'horarios'))     // horarios | activas | grupos | registro
  const [cfg, setCfg] = useState({ fb_pagina: '', fb_pagina_nom: '', horarios: [], activo: true })
  const [pubs, setPubs] = useState([])           // publicaciones activas
  const [grupos, setGrupos] = useState([])       // grupos FB
  const [registro, setRegistro] = useState([])
  const [loading, setLoading] = useState(true)
  const [nuevoGrupo, setNuevoGrupo] = useState({ nombre: '', url: '' })
  const [miTerceroId, setMiTerceroId] = useState(null)  // id del tercero logueado (si es consignataria)
  const [tercerosMap, setTercerosMap] = useState({})    // { tercero_id: nombre } para etiquetar grupos

  // Extrae el identificador del grupo de una URL de Facebook (id numérico o slug).
  const grupoKey = (url) => {
    if (!url) return null
    const m = String(url).replace(/^.*groups\//, '').split('/')[0].split('?')[0].trim().toLowerCase()
    return m || null
  }

  const cargar = async () => {
    setLoading(true)
    // Terceros de la empresa → para etiquetar de quién es cada grupo
    const { data: ts } = await supabase.from('terceros').select('id,nombre,origen_id').eq('empresa_id', eid)
    const tmap = {}; (ts || []).forEach(t => { tmap[t.id] = t.nombre }); setTercerosMap(tmap)
    // Si es consignataria, ubicar su fila en terceros (por su origen de login)
    let terceroId = null
    if (esTercero && consign?.id) {
      terceroId = (ts || []).find(t => t.origen_id === consign.id)?.id || null
      setMiTerceroId(terceroId)
    }
    const { data: c } = await supabase.from('prog_config').select('*').eq('empresa_id', eid).maybeSingle()
    if (c) setCfg({ fb_pagina: c.fb_pagina || '', fb_pagina_nom: c.fb_pagina_nom || '', horarios: c.horarios || [], activo: c.activo !== false })
    // Publicaciones: dueña ve todas las activas; tercero solo las suyas
    let qp = supabase.from('publicaciones').select('id,titulo,tipo,estado,prog_incluida,prog_fecha_exclusiva,tercero_id').eq('empresa_id', eid).eq('estado', 'activa')
    if (esTercero) qp = qp.eq('tercero_id', terceroId)
    const { data: ps } = await qp.order('created_at', { ascending: false })
    setPubs(ps || [])
    // Grupos: todos (dueña) o todos también para el tercero (ve los de la dueña + los suyos)
    const { data: gs } = await supabase.from('prog_grupos').select('*').eq('empresa_id', eid).order('prioridad', { ascending: false })
    setGrupos(gs || [])
    const { data: rg } = await supabase.from('prog_registro').select('*').eq('empresa_id', eid).order('publicado_at', { ascending: false }).limit(50)
    setRegistro(rg || [])
    setLoading(false)
  }
  useEffect(() => { if (eid) cargar() }, [eid])

  // ── Horarios ──
  const addHorario = () => setCfg(c => ({ ...c, horarios: [...c.horarios, { hora: '12:00', dias: [1, 2, 3, 4, 5] }] }))
  const setHorario = (i, k, v) => setCfg(c => ({ ...c, horarios: c.horarios.map((h, j) => j === i ? { ...h, [k]: v } : h) }))
  const delHorario = (i) => setCfg(c => ({ ...c, horarios: c.horarios.filter((_, j) => j !== i) }))
  const toggleDia = (i, d) => setCfg(c => ({ ...c, horarios: c.horarios.map((h, j) => j === i ? { ...h, dias: h.dias.includes(d) ? h.dias.filter(x => x !== d) : [...h.dias, d] } : h) }))

  const guardarCfg = async () => {
    const data = { empresa_id: eid, fb_pagina: cfg.fb_pagina, fb_pagina_nom: cfg.fb_pagina_nom, horarios: cfg.horarios, activo: cfg.activo, updated_at: new Date().toISOString() }
    const { data: ex } = await supabase.from('prog_config').select('id').eq('empresa_id', eid).maybeSingle()
    if (ex) await supabase.from('prog_config').update(data).eq('id', ex.id)
    else await supabase.from('prog_config').insert(data)
    notify('Configuración guardada')
  }

  // ── Ejecutar ahora: marca que toca publicar YA (sin esperar al horario) ──
  const [ejecutando, setEjecutando] = useState(false)
  const ejecutarAhora = async () => {
    const incluidas = pubs.filter(p => p.prog_incluida).length
    if (!incluidas) { notify('No hay publicaciones marcadas para el programador. Ve a "Activas" e incluye alguna.', 'error'); return }
    if (!confirm('¿Publicar ahora? Se preparará la próxima publicación para salir de inmediato (sin esperar el horario).')) return
    setEjecutando(true)
    try {
      const { data: ex } = await supabase.from('prog_config').select('id').eq('empresa_id', eid).maybeSingle()
      const payload = { ejecutar_ahora: new Date().toISOString() }
      if (ex) await supabase.from('prog_config').update(payload).eq('id', ex.id)
      else await supabase.from('prog_config').insert({ empresa_id: eid, ...payload, horarios: cfg.horarios, activo: cfg.activo })
      notify('✅ Marcado para publicar ya. Abre el chat con Claude y escribe "publica ahora". Se publicará primero en tu página de La Casita y luego se compartirá en los grupos.')
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setEjecutando(false)
  }

  // ── Publicaciones activas (incluir/excluir del programador) ──
  const toggleIncluir = async (pub) => {
    await supabase.from('publicaciones').update({ prog_incluida: !pub.prog_incluida }).eq('id', pub.id)
    await cargar()
  }

  // ── Grupos ──
  // ¿Puede esta persona editar/borrar este grupo? La dueña todo; el tercero solo los suyos.
  const puedeEditarGrupo = (g) => esTercero ? (g.tercero_id === miTerceroId && miTerceroId != null) : true

  const addGrupo = async () => {
    if (!nuevoGrupo.nombre.trim()) { notify('Nombre del grupo obligatorio', 'error'); return }
    const key = grupoKey(nuevoGrupo.url)
    // No repetir: si ya existe un grupo con el mismo identificador en la empresa, bloquear.
    if (key && grupos.some(g => (g.fb_group_key || grupoKey(g.url)) === key)) {
      notify('Ese grupo ya está registrado en el sistema.', 'error'); return
    }
    const fila = {
      empresa_id: eid,
      nombre: nuevoGrupo.nombre.trim(),
      url: nuevoGrupo.url || null,
      fb_group_key: key,
      prioridad: grupos.length,
      tercero_id: esTercero ? miTerceroId : null   // NULL = de la dueña
    }
    const { error } = await supabase.from('prog_grupos').insert(fila)
    if (error) { notify(error.code === '23505' ? 'Ese grupo ya está registrado en el sistema.' : 'Error al agregar', 'error'); return }
    setNuevoGrupo({ nombre: '', url: '' }); await cargar(); notify('Grupo agregado')
  }
  const delGrupo = async (g) => {
    if (!puedeEditarGrupo(g)) { notify('Este grupo es de la tienda; no lo puedes quitar.', 'error'); return }
    if (!confirm('¿Quitar el grupo ' + g.nombre + '?')) return
    await supabase.from('prog_grupos').delete().eq('id', g.id); await cargar()
  }
  const toggleGrupoActivo = async (g) => {
    if (!puedeEditarGrupo(g)) { notify('Este grupo es de la tienda; no lo puedes modificar.', 'error'); return }
    await supabase.from('prog_grupos').update({ activo: !g.activo }).eq('id', g.id); await cargar()
  }

  // ── Vista previa del algoritmo (qué saldría ahora) ──
  const pubsIncluidas = pubs.filter(p => p.prog_incluida !== false)
  const gruposActivos = grupos.filter(g => g.activo !== false)
  const proxima = elegirProxima(
    pubsIncluidas.map(p => ({ id: p.id, titulo: p.titulo })),
    gruposActivos.map(g => ({ id: g.id, nombre: g.nombre })),
    registro
  )

  const DIAS = [['L', 1], ['M', 2], ['X', 3], ['J', 4], ['V', 5], ['S', 6], ['D', 0]]
  const btnTab = (id, txt) => <button onClick={() => setTab(id)} style={{ flex: 1, padding: 10, borderRadius: 8, border: 'none', background: tab === id ? G.gold : 'transparent', color: tab === id ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{txt}</button>

  return (
    <div>
      <Hdr tit={tit} sec={sg ? (esTercero ? '👥 Mis grupos' : '👥 Grupos de Facebook') : '⏰ Programador'} onBack={() => setScr('publicaciones')} />
      <div style={{ padding: 16, maxWidth: 640, margin: '0 auto' }}>

        {/* estado + próxima — solo el Programador completo (dueña) */}
        {!sg && <div style={{ background: proxima ? G.goldLt : '#FEF2F2', border: '1px solid ' + (proxima ? G.gold : '#FCA5A5'), borderRadius: 10, padding: 12, marginBottom: 14 }}>
          {proxima
            ? <p style={{ fontSize: 13, color: G.goldDk, margin: 0 }}><b>Próxima publicación:</b> «{proxima.publicacion.titulo}» → grupo «{proxima.grupo.nombre}»</p>
            : <p style={{ fontSize: 13, color: '#DC2626', margin: 0 }}>Falta configurar: necesitas al menos 1 publicación activa incluida y 1 grupo.</p>}
        </div>}

        {/* tabs — ocultas en modo solo grupos */}
        {!sg && <div style={{ display: 'flex', gap: 4, background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 4, marginBottom: 14 }}>
          {btnTab('horarios', '🕐 Horarios')}
          {btnTab('activas', '📣 Activas')}
          {btnTab('grupos', '👥 Grupos')}
          {btnTab('registro', '📋 Historial')}
        </div>}

        {loading ? <p style={{ textAlign: 'center', color: G.muted, fontSize: 13 }}>Cargando…</p> : <>

          {tab === 'horarios' && <div>
            <label style={{ fontSize: 12, fontWeight: 700, color: G.text }}>Página de Facebook</label>
            <input value={cfg.fb_pagina_nom} onChange={e => setCfg(c => ({ ...c, fb_pagina_nom: e.target.value }))} placeholder="La Casita del Ahorro" style={iS(G)} />
            <input value={cfg.fb_pagina} onChange={e => setCfg(c => ({ ...c, fb_pagina: e.target.value }))} placeholder="URL de la página (facebook.com/...)" style={iS(G)} />

            <label style={{ fontSize: 12, fontWeight: 700, color: G.text, display: 'block', marginTop: 8 }}>Horarios de publicación</label>
            {cfg.horarios.length === 0 && <p style={{ fontSize: 11, color: G.muted }}>Sin horarios. Agrega al menos uno.</p>}
            {cfg.horarios.map((h, i) => (
              <div key={i} style={{ background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 10, marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <input type="time" value={h.hora} onChange={e => setHorario(i, 'hora', e.target.value)} style={{ padding: 8, borderRadius: 7, border: '1px solid ' + G.border, fontSize: 14 }} />
                  <button onClick={() => delHorario(i)} style={{ marginLeft: 'auto', padding: '6px 10px', borderRadius: 7, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Quitar</button>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  {DIAS.map(([lbl, d]) => <button key={d} onClick={() => toggleDia(i, d)} style={{ width: 34, height: 34, borderRadius: '50%', border: '1px solid ' + (h.dias.includes(d) ? G.gold : G.border), background: h.dias.includes(d) ? G.gold : '#fff', color: h.dias.includes(d) ? '#fff' : G.text, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{lbl}</button>)}
                </div>
              </div>
            ))}
            <button onClick={addHorario} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>+ Agregar horario</button>

            <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, color: G.text, fontWeight: 600, marginBottom: 12 }}>
              <input type="checkbox" checked={cfg.activo} onChange={e => setCfg(c => ({ ...c, activo: e.target.checked }))} /> Programador encendido
            </label>
            <button onClick={ejecutarAhora} disabled={ejecutando} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: ejecutando ? '#9ca3af' : '#16a34a', color: '#fff', fontSize: 14, fontWeight: 800, cursor: ejecutando ? 'default' : 'pointer', marginBottom: 8 }}>{ejecutando ? '⏳...' : '▶️ Ejecutar ahora (publicar ya)'}</button>
            <button onClick={guardarCfg} style={{ width: '100%', padding: 13, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>Guardar configuración</button>
          </div>}

          {tab === 'activas' && <div>
            <p style={{ fontSize: 11, color: G.muted, margin: '0 0 10px' }}>Todas las publicaciones activas entran al programador. Destilda las que NO quieres republicar.</p>
            {pubs.length === 0 ? <p style={{ fontSize: 13, color: G.muted, textAlign: 'center', padding: 20 }}>No hay publicaciones activas. Actívalas en la sección Publicaciones.</p>
              : pubs.map(p => (
                <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 12, marginBottom: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={p.prog_incluida !== false} onChange={() => toggleIncluir(p)} />
                  <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 5, background: p.tipo === 'reel' ? '#EDE9FE' : '#E0F2FE', color: p.tipo === 'reel' ? '#6D28D9' : '#0369A1' }}>{p.tipo === 'reel' ? '🎬' : '🖼️'}</span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: G.text }}>{p.titulo}</span>
                </label>
              ))}
          </div>}

          {tab === 'grupos' && <div>
            <p style={{ fontSize: 11, color: G.muted, margin: '0 0 10px' }}>
              {esTercero
                ? 'Puedes agregar tus propios grupos. Los grupos de la tienda se ven pero no se editan 🔒. No se puede repetir un grupo.'
                : 'Grupos de Facebook donde se republicará (rotando). No se puede repetir un grupo.'}
            </p>
            <div style={{ background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 10, marginBottom: 12 }}>
              <input value={nuevoGrupo.nombre} onChange={e => setNuevoGrupo(n => ({ ...n, nombre: e.target.value }))} placeholder="Nombre del grupo (ej. Caraz Anuncios)" style={iS(G)} />
              <input value={nuevoGrupo.url} onChange={e => setNuevoGrupo(n => ({ ...n, url: e.target.value }))} placeholder="URL del grupo (facebook.com/groups/...)" style={iS(G)} />
              <button onClick={addGrupo} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>+ Agregar {esTercero ? 'mi grupo' : 'grupo'}</button>
            </div>
            {grupos.length === 0 ? <p style={{ fontSize: 13, color: G.muted, textAlign: 'center', padding: 10 }}>Sin grupos aún.</p>
              : grupos.map(g => {
                const editable = puedeEditarGrupo(g)
                const esDeTercero = g.tercero_id != null
                // De quién es: La Casita (NULL) o el nombre del tercero
                const dueñoNom = esDeTercero ? (tercerosMap[g.tercero_id] || 'Tercero') : 'La Casita'
                // Color de la etiqueta: morada para tercero, dorada para La Casita
                const etqBg = esDeTercero ? '#EDE9FE' : G.goldLt
                const etqCol = esDeTercero ? '#6D28D9' : G.goldDk
                return (
                <div key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 12, marginBottom: 8, opacity: g.activo !== false ? 1 : 0.5 }}>
                  <input type="checkbox" checked={g.activo !== false} disabled={!editable} onChange={() => toggleGrupoActivo(g)} />
                  <div style={{ flex: 1 }}>
                    <p style={{ fontSize: 14, fontWeight: 700, margin: 0, color: G.text, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {g.nombre}
                      {!editable && <span title="Grupo de la tienda (solo lectura)" style={{ fontSize: 11 }}>🔒</span>}
                      <span style={{ fontSize: 9, fontWeight: 800, padding: '2px 7px', borderRadius: 4, background: etqBg, color: etqCol }}>
                        {esTercero && esDeTercero && g.tercero_id === miTerceroId ? 'MÍO' : dueñoNom}
                      </span>
                    </p>
                    {g.url && <p style={{ fontSize: 10, color: G.muted, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 300 }}>{g.url}</p>}
                  </div>
                  {editable && <button onClick={() => delGrupo(g)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>🗑️</button>}
                </div>
                )
              })}
          </div>}

          {tab === 'registro' && <div>
            <p style={{ fontSize: 11, color: G.muted, margin: '0 0 10px' }}>Últimas republicaciones (la memoria del algoritmo).</p>
            {registro.length === 0 ? <p style={{ fontSize: 13, color: G.muted, textAlign: 'center', padding: 20 }}>Aún no hay republicaciones registradas.</p>
              : registro.map(r => {
                const pub = pubs.find(p => p.id === r.publicacion_id)
                return <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1px solid ' + G.border, borderRadius: 10, padding: 10, marginBottom: 6 }}>
                  <span style={{ fontSize: 10, color: r.estado === 'error' ? '#DC2626' : '#059669' }}>{r.estado === 'error' ? '✕' : '✓'}</span>
                  <div style={{ flex: 1 }}>
                    <p style={{ fontSize: 12, fontWeight: 700, margin: 0, color: G.text }}>{pub?.titulo || ('Pub #' + r.publicacion_id)} → {r.grupo_nombre || 'grupo'}</p>
                    <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>{new Date(r.publicado_at).toLocaleString('es-PE')}</p>
                  </div>
                </div>
              })}
          </div>}

        </>}
      </div>
    </div>
  )
}

// Mantenimiento de grupos SOLO (sin horarios/activas/historial del programador)
export function GruposScr(P) {
  return <ProgramadorScr {...P} soloGrupos={true} />
}

// Programador v1 - 2026-12-08 (ProgramadorScr incluido)
