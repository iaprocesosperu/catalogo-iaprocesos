import { useState, useRef, useEffect } from 'react'
import { supabase, comprimirImagen } from '../supabase'
import { G, iS } from '../constants'
import { blobToBase64, detectColor } from '../helpers'
import { CamModal, Hdr } from '../components/index'
import { estaDisponible } from '../ventasHelper'

export default function BuscarScreen(P) {
  const { tit, allProds, notify, setScr, setEditP, setVentaP, eid, emp } = P
  // Backend CLIP (busca por imagen con IA)
  const CLIP_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CLIP_URL) || emp?.clip_url || 'https://web-production-c41605f8.up.railway.app'
  const [modo, setModo] = useState('texto')
  const [busqVisual, setBusqVisual] = useState(false)
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [cam, setCam] = useState(null)
  const fileRef = useRef(null)
  const [fotoBusqueda, setFotoBusqueda] = useState(null) // preview de la foto que subiste/pegaste
  const [blobPend, setBlobPend] = useState(null)         // blob de la foto cargada, lista para buscar
  const [visorIdx, setVisorIdx] = useState(null)         // índice del resultado abierto en el visor
  const [soloStock, setSoloStock] = useState(true)       // mostrar solo productos con stock (marcado por defecto)
  const [sinOcultos, setSinOcultos] = useState(true)     // no incluir productos ocultos (marcado por defecto)
  const [perfiles, setPerfiles] = useState([])           // modelos de búsqueda disponibles
  const [perfil, setPerfil] = useState(() => { try { return localStorage.getItem('clip_perfil') || 'floreado' } catch { return 'floreado' } })

  // cargar la lista de perfiles (modelos de búsqueda) una vez
  useEffect(() => {
    let vivo = true
    fetch(CLIP_URL + '/perfiles').then(r => r.json()).then(d => {
      if (vivo && d?.perfiles) { setPerfiles(d.perfiles); if (!d.perfiles.find(p => p.id === perfil)) setPerfil(d.default || 'floreado') }
    }).catch(() => {})
    return () => { vivo = false }
  }, [])

  const cambiarPerfil = (id) => { setPerfil(id); try { localStorage.setItem('clip_perfil', id) } catch {} }

  const buscarTexto = () => {
    if (!q.trim()) return; const s = q.toLowerCase()
    setResults(allProds.filter(p => p.nombre?.toLowerCase().includes(s) || p.codigo?.toLowerCase().includes(s) || p.color?.toLowerCase().includes(s)))
  }

  const onCamCapture = async b => {
    setCam(null); setBusy(true)
    try {
      const comp = await comprimirImagen(new File([b], 's.jpg'), 600); const b64 = await blobToBase64(comp)
      const fd = new FormData(); fd.append('base64Image', 'data:image/jpeg;base64,' + b64); fd.append('OCREngine', '3')
      const r = await fetch('https://api.ocr.space/parse/image', { method: 'POST', headers: { 'apikey': 'K85837551988957' }, body: fd })
      const d = await r.json(); const t = (d?.ParsedResults?.[0]?.ParsedText || '').trim().replace(/[^a-zA-Z0-9]/g, '')
      if (t) { setQ(t.toUpperCase()); const found = allProds.filter(p => p.codigo?.toUpperCase() === t.toUpperCase()); setResults(found); if (!found.length) notify('Código no encontrado', 'error') }
      else notify('No se pudo leer', 'error')
    } catch (e) { notify('Error', 'error') }
    setBusy(false)
  }

  // Paso 1: solo CARGA la foto (la muestra), NO busca todavía. Así eliges el modelo antes.
  const cargarFoto = (blob) => {
    try { if (fotoBusqueda) URL.revokeObjectURL(fotoBusqueda) } catch {}
    setFotoBusqueda(URL.createObjectURL(blob))
    setBlobPend(blob)
    setResults(null)
  }

  // Paso 2: BUSCA con la foto cargada y el modelo elegido. Se puede repetir cambiando el combo.
  const buscarPorSimilitud = async (blobArg) => {
    const blob = blobArg || blobPend
    if (!blob) { notify('Primero sube o toma una foto', 'error'); return }
    setBusy(true)
    try {
      if (blobArg) {  // si viene foto nueva, guárdala como pendiente y muestra preview
        try { if (fotoBusqueda) URL.revokeObjectURL(fotoBusqueda) } catch {}
        setFotoBusqueda(URL.createObjectURL(blob)); setBlobPend(blob)
      }
      const fd = new FormData()
      fd.append('file', blob instanceof File ? blob : new File([blob], 'search.jpg', { type: 'image/jpeg' }))
      const resp = await fetch(CLIP_URL + '/buscar-por-imagen?top=40&perfil=' + encodeURIComponent(perfil), {
        method: 'POST', headers: { 'empresa-id': String(eid) }, body: fd
      })
      if (!resp.ok) { notify('El servicio de IA no respondió. Reintenta.', 'error'); setBusy(false); return }
      const data = await resp.json()
      const cands = data.candidatos || []
      if (cands.length) {
        const simById = {}; cands.forEach(c => { simById[c.producto_id] = c.similitud })
        const orden = cands.map(c => c.producto_id)
        const encontrados = allProds.filter(p => simById[p.id] != null)
          .map(p => ({ ...p, _sim: simById[p.id] }))
          .sort((a, b) => orden.indexOf(a.id) - orden.indexOf(b.id))
        setResults(encontrados)
        notify(encontrados.length + ' producto(s) parecidos encontrados')
      } else notify('No se encontraron productos similares', 'error')
    } catch (e) { notify('Error: ' + e.message, 'error') }
    setBusy(false)
  }

  const buscarPorFoto = async (blob) => {
    setBusy(true)
    try {
      const url = URL.createObjectURL(blob); const color = await detectColor(url); URL.revokeObjectURL(url)
      if (color) {
        setQ('🔍 Color: ' + color)
        const found = allProds.filter(p => p.color?.toLowerCase() === color.toLowerCase())
          .concat(allProds.filter(p => p.color?.toLowerCase() !== color.toLowerCase() && p.nombre?.toLowerCase().includes(color.toLowerCase())))
        setResults(found); if (!found.length) notify('No hay productos de color ' + color, 'error'); else notify(found.length + ' resultado(s) para ' + color)
      } else notify('No se pudo detectar color', 'error')
    } catch (e) { notify('Error', 'error') }
    setBusy(false)
  }

  const onCamProdCapture = b => { setCam(null); if (modo === 'visual') cargarFoto(b); else buscarPorFoto(b) }
  const onFileSearch = e => { const f = e.target.files?.[0]; if (!f) return; if (modo === 'visual') cargarFoto(f); else buscarPorFoto(f); e.target.value = '' }

  // Pegar imagen con Ctrl+V cuando estás en modo "Similar"
  useEffect(() => {
    if (modo !== 'visual') return
    const onPaste = e => {
      const items = e.clipboardData?.items; if (!items) return
      for (const it of items) { if (it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) { notify('📋 Foto pegada'); cargarFoto(f) } break } }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [modo])

  // Lista mostrada: aplica el filtro "solo con stock" sin re-buscar (filtra el resultado en vivo)
  const resultsView = (results || []).filter(p => (!soloStock || Number(p.cantidad) > 0) && (!sinOcultos || !p.oculto))

  return (
    <div>
      <Hdr tit={tit} sec="🔍 Buscar" onBack={() => setScr('catalogo')} />
      {cam === 'scan' && <CamModal onCapture={onCamCapture} onClose={() => setCam(null)} />}
      {(cam === 'photo' || cam === 'visual') && <CamModal onCapture={onCamProdCapture} onClose={() => setCam(null)} />}
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          {[{ id: 'texto', i: '⌨️', l: 'Nombre' }, { id: 'codigo', i: '📷', l: 'Foto código' }, { id: 'foto', i: '🖼️', l: 'Color' }, { id: 'visual', i: '🔍', l: 'Similar' }].map(m => (
            <button key={m.id} onClick={() => setModo(m.id)} style={{ flex: 1, padding: 8, borderRadius: 8, border: 'none', fontSize: 11, fontWeight: 600, cursor: 'pointer', background: modo === m.id ? G.gold : G.goldSf, color: modo === m.id ? '#fff' : G.goldDk }}>{m.i} {m.l}</button>
          ))}
        </div>
        {modo === 'texto' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && buscarTexto()} placeholder="Nombre, código, color..." style={{ flex: 1, ...iS(G), marginBottom: 0 }} />
            <button onClick={buscarTexto} style={{ padding: '10px 16px', borderRadius: 8, border: 'none', background: G.gold, color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Buscar</button>
          </div>
        )}
        {modo === 'codigo' && (
          <button onClick={() => setCam('scan')} disabled={busy} style={{ width: '100%', padding: 18, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
            <span style={{ fontSize: 26, display: 'block' }}>{busy ? '⏳' : '📷'}</span>
            <span style={{ fontSize: 13, color: G.gold, fontWeight: 600 }}>{busy ? 'Leyendo...' : 'Escanear etiqueta'}</span>
          </button>
        )}
        {modo === 'visual' && (
          <div>
            <p style={{ fontSize: 11, color: G.muted, margin: '0 0 10px' }}>Toma, sube o pega (Ctrl+V) la foto de una prenda y la IA busca las parecidas en tu catálogo.</p>
            {perfiles.length > 0 && (
              <div style={{ margin: '0 0 10px' }}>
                <label style={{ fontSize: 11, fontWeight: 700, color: G.text, display: 'block', marginBottom: 4 }}>🧠 Modelo de búsqueda</label>
                <select value={perfil} onChange={e => cambiarPerfil(e.target.value)} disabled={busy}
                  style={{ width: '100%', padding: '9px 10px', borderRadius: 8, border: '1px solid ' + G.border, fontSize: 13, fontWeight: 600, color: '#333', background: '#fff' }}>
                  {perfiles.map(p => <option key={p.id} value={p.id} style={{ color: '#333', background: '#fff' }}>{p.label}</option>)}
                </select>
                <p style={{ fontSize: 10, color: G.muted, margin: '4px 0 0' }}>Si no sale, cambia de modelo y vuelve a buscar la misma foto.</p>
              </div>
            )}
            {/* Checkbox: filtrar solo productos con stock (siempre visible en modo visual) */}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: G.text, cursor: 'pointer', margin: '0 0 6px' }}>
              <input type="checkbox" checked={soloStock} onChange={e => { setSoloStock(e.target.checked); setVisorIdx(null) }} style={{ width: 16, height: 16, cursor: 'pointer', accentColor: G.gold }} />
              Solo productos con stock
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: G.text, cursor: 'pointer', margin: '0 0 10px' }}>
              <input type="checkbox" checked={sinOcultos} onChange={e => { setSinOcultos(e.target.checked); setVisorIdx(null) }} style={{ width: 16, height: 16, cursor: 'pointer', accentColor: G.gold }} />
              No incluir productos ocultos
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setCam('visual')} disabled={busy} style={{ flex: 1, padding: 18, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
                <span style={{ fontSize: 22, display: 'block' }}>📷</span><span style={{ fontSize: 11, color: G.gold, fontWeight: 600 }}>{busy ? 'Buscando...' : 'Cámara'}</span>
              </button>
              <button onClick={() => fileRef.current?.click()} disabled={busy} style={{ flex: 1, padding: 18, borderRadius: 8, border: '2px dashed ' + G.border, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
                <span style={{ fontSize: 22, display: 'block' }}>📁</span><span style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Galería</span>
              </button>
              <button onClick={async () => {
                try {
                  const items = await navigator.clipboard.read()
                  for (const it of items) {
                    const type = it.types.find(t => t.startsWith('image/'))
                    if (type) { const b = await it.getType(type); cargarFoto(new File([b], 'pegada.jpg', { type })); return }
                  }
                  notify('No hay imagen en el portapapeles. Copia una foto primero o usa Ctrl+V.', 'error')
                } catch { notify('Usa Ctrl+V para pegar la imagen aquí.', 'info') }
              }} disabled={busy} style={{ flex: 1, padding: 18, borderRadius: 8, border: '2px dashed ' + G.border, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
                <span style={{ fontSize: 22, display: 'block' }}>📋</span><span style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Pegar</span>
              </button>
            </div>
          </div>
        )}
        {modo === 'foto' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setCam('photo')} disabled={busy} style={{ flex: 1, padding: 18, borderRadius: 8, border: '2px dashed ' + G.gold, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
              <span style={{ fontSize: 22, display: 'block' }}>📷</span><span style={{ fontSize: 11, color: G.gold, fontWeight: 600 }}>Cámara</span>
            </button>
            <button onClick={() => fileRef.current?.click()} disabled={busy} style={{ flex: 1, padding: 18, borderRadius: 8, border: '2px dashed ' + G.border, background: G.goldLt, cursor: 'pointer', textAlign: 'center' }}>
              <span style={{ fontSize: 22, display: 'block' }}>📁</span><span style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Galería</span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" onChange={onFileSearch} style={{ display: 'none' }} />
          </div>
        )}
        {/* Tu foto de búsqueda (la que pegaste/subiste), grande para verla bien */}
        {modo === 'visual' && fotoBusqueda && (
          <div style={{ margin: '12px 0 4px', padding: 12, background: '#fff', borderRadius: 12, border: '1px solid ' + G.border, textAlign: 'center' }}>
            <p style={{ fontSize: 12, fontWeight: 800, margin: '0 0 8px', color: G.text }}>📸 Tu foto</p>
            <img src={fotoBusqueda} alt="" style={{ width: '100%', maxWidth: 260, maxHeight: 260, objectFit: 'contain', borderRadius: 10, border: '2px solid ' + G.gold, background: G.goldLt }} />
            {/* Botón Buscar: cambia el modelo arriba y presiona para buscar con la misma foto */}
            <button onClick={() => buscarPorSimilitud()} disabled={busy} style={{ width: '100%', padding: 13, marginTop: 10, borderRadius: 10, border: 'none', background: G.gold, color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>
              {busy ? '⏳ Buscando...' : (results ? '🔄 Buscar de nuevo con este modelo' : '🔍 Buscar')}
            </button>
            <p style={{ fontSize: 10, color: G.muted, margin: '8px 0 0' }}>Cambia el modelo arriba y vuelve a buscar la misma foto.</p>
          </div>
        )}
        {results && <p style={{ fontSize: 12, color: G.muted, margin: '12px 0 8px' }}>{resultsView.length} resultado(s){results.length !== resultsView.length ? ' (de ' + results.length + ')' : ''}</p>}
        {resultsView.map((p, i) => (
          <div key={p.id} style={{ background: '#fff', borderRadius: 12, padding: 10, marginBottom: 8, display: 'flex', gap: 10, border: '1px solid ' + G.border }}>
            {p.foto_url ? <img src={p.foto_url} alt="" onClick={() => setVisorIdx(i)} style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8, cursor: 'pointer' }} />
              : <div style={{ width: 60, height: 60, background: G.goldLt, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 18, opacity: 0.3 }}>📦</span></div>}
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 9, background: G.goldSf, color: G.goldDk, padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>{p.codigo}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {p._sim != null && <span style={{ fontSize: 9, background: '#111', color: '#fff', padding: '2px 6px', borderRadius: 10, fontWeight: 700 }}>{p._sim}%</span>}
                  <span style={{ fontSize: 12, fontWeight: 800, color: G.gold }}>S/{p.precio_venta}</span>
                </div>
              </div>
              <p style={{ fontSize: 11, fontWeight: 600, margin: '2px 0' }}>{p.nombre}</p>
              <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>Stock: {p.cantidad}</p>
              <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                <button onClick={() => setVisorIdx(i)} style={{ padding: '3px 8px', borderRadius: 4, border: '1px solid ' + G.border, background: '#fff', color: G.text, fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>👁️ Ver</button>
                <button onClick={() => { setEditP(p); setScr('registrar') }} style={{ padding: '3px 8px', borderRadius: 4, border: '1px solid ' + G.gold, background: 'transparent', color: G.gold, fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>Editar</button>
                <button onClick={() => { setVentaP(p); setScr('venta') }} disabled={!estaDisponible(p)} style={{ padding: '3px 8px', borderRadius: 4, border: 'none', background: estaDisponible(p) ? G.gold : '#ccc', color: '#fff', fontSize: 9, fontWeight: 600, cursor: 'pointer' }}>Vender</button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Visor de resultados: DOBLE PANTALLA — tu foto a la izq, el candidato a la der */}
      {visorIdx != null && resultsView[visorIdx] && (() => {
        const p = resultsView[visorIdx]
        return (
          <div onClick={() => setVisorIdx(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto' }}>
              <div style={{ background: G.gold, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '16px 16px 0 0' }}>
                <p style={{ color: '#fff', fontSize: 14, fontWeight: 800, margin: 0 }}>{visorIdx + 1} / {resultsView.length}{p._sim != null ? '  ·  ' + p._sim + '% parecido' : ''}</p>
                <button onClick={() => setVisorIdx(null)} style={{ background: 'rgba(255,255,255,.25)', border: 'none', color: '#fff', width: 30, height: 30, borderRadius: 15, fontSize: 18, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ padding: 16 }}>
                {/* DOBLE PANTALLA: tu foto (izq) vs el candidato (der), lado a lado */}
                <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
                  <div style={{ flex: 1, textAlign: 'center' }}>
                    <p style={{ fontSize: 11, fontWeight: 800, margin: '0 0 6px', color: G.gold }}>📸 TU FOTO</p>
                    {fotoBusqueda
                      ? <img src={fotoBusqueda} alt="" style={{ width: '100%', height: 260, objectFit: 'contain', borderRadius: 12, background: G.goldLt, border: '2px solid ' + G.gold }} />
                      : <div style={{ width: '100%', height: 260, background: G.goldLt, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 40, opacity: 0.3 }}>📷</span></div>}
                  </div>
                  <div style={{ flex: 1, textAlign: 'center' }}>
                    <p style={{ fontSize: 11, fontWeight: 800, margin: '0 0 6px', color: G.text }}>🏷️ ALTERNATIVA</p>
                    {p.foto_url
                      ? <img src={p.foto_url} alt="" style={{ width: '100%', height: 260, objectFit: 'contain', borderRadius: 12, background: G.goldLt, border: '2px solid ' + G.border }} />
                      : <div style={{ width: '100%', height: 260, background: G.goldLt, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span style={{ fontSize: 40, opacity: 0.3 }}>📦</span></div>}
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <span style={{ fontSize: 13, background: G.goldSf, color: G.goldDk, padding: '3px 10px', borderRadius: 6, fontWeight: 800 }}>{p.codigo}</span>
                  <span style={{ fontSize: 18, fontWeight: 900, color: G.gold }}>S/{p.precio_venta}</span>
                </div>
                <p style={{ fontSize: 15, fontWeight: 700, margin: '6px 0 2px', color: G.text }}>{p.nombre}</p>
                <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Stock: {p.cantidad}{p.color ? ' • ' + p.color : ''}{p.atributos?.talla ? ' • T:' + p.atributos.talla : ''}</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button onClick={() => setVisorIdx(i => Math.max(0, i - 1))} disabled={visorIdx === 0} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: visorIdx === 0 ? '#f5f5f5' : '#fff', color: visorIdx === 0 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: visorIdx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
                  <button onClick={() => setVisorIdx(i => Math.min(resultsView.length - 1, i + 1))} disabled={visorIdx >= resultsView.length - 1} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: visorIdx >= resultsView.length - 1 ? '#f5f5f5' : '#fff', color: visorIdx >= resultsView.length - 1 ? '#bbb' : G.text, fontSize: 13, fontWeight: 700, cursor: visorIdx >= resultsView.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button onClick={() => { setEditP(p); setScr('registrar') }} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>✏️ Editar</button>
                  <button onClick={() => { setVentaP(p); setScr('venta') }} disabled={!estaDisponible(p)} style={{ flex: 1, padding: 12, borderRadius: 10, border: 'none', background: estaDisponible(p) ? G.gold : '#ccc', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>🛒 Vender</button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
