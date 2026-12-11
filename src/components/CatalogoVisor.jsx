import { useState, useEffect, useRef } from 'react'
import { supabase, subirFoto } from '../supabase'

// Visor de catálogo de CONSULTA.
// El cliente navega las páginas, marca lo que le interesa (tocando un punto O recortando un
// rectángulo) y lo envía a la consultora. La dueña (modoAdmin) marca páginas como "oferta".
// props:
//   producto  : el producto-catálogo (id, nombre, empresa_id)
//   onCerrar  : () => void
//   onMarcar/onQuitar : sincroniza con el carrito del padre
//   color     : color primario
//   modoAdmin : bool  → gestionar ofertas (dueña)
//   onEnviar  : (marcas, paginasMarcadas, cliente) => Promise  → crea pedido + WhatsApp
export default function CatalogoVisor({ producto, onCerrar, onMarcar, onQuitar, color = '#7c3aed', modoAdmin = false, onEnviar }) {
  const [paginas, setPaginas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [idx, setIdx] = useState(0)
  const [marcas, setMarcas] = useState([])   // {id, pagina_numero, x, y, w?, h?, recorteUrl?, nota, precio}
  const [nuevaMarca, setNuevaMarca] = useState(null) // {pagina_numero, x, y} o {...caja de recorte}
  const [notaTmp, setNotaTmp] = useState('')
  const [precioTmp, setPrecioTmp] = useState('')
  const [irA, setIrA] = useState('')
  const [verOfertas, setVerOfertas] = useState(false)
  const [verMarcas, setVerMarcas] = useState(false)
  const [enviarOpen, setEnviarOpen] = useState(false)
  const [cliNombre, setCliNombre] = useState('')
  const [cliTel, setCliTel] = useState('')
  const [enviando, setEnviando] = useState(false)
  // Filtro "solo mis páginas marcadas"
  const [soloMisPaginas, setSoloMisPaginas] = useState(false)
  // Tags/marcas del catálogo con su página (navegación rápida)
  const [tags, setTags] = useState([])   // [{nombre, pagina}]
  // Dibujo de rectángulo para recortar
  const [dibujando, setDibujando] = useState(null) // {x0,y0,x1,y1} en 0..1
  const [recortando, setRecortando] = useState(false)
  const imgRef = useRef(null)

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('catalogo_paginas')
        .select('*').eq('producto_id', producto.id).order('numero', { ascending: true })
      setPaginas(data || [])
      // Tags con página asignada en este catálogo (2 consultas simples, sin depender del join)
      try {
        const { data: tp } = await supabase.from('catalogo_tag_pagina')
          .select('tag_id, pagina').eq('producto_id', producto.id).not('pagina', 'is', null)
        if (tp && tp.length) {
          const ids = [...new Set(tp.map(r => r.tag_id))]
          const { data: ts } = await supabase.from('catalogo_tags').select('id, nombre').in('id', ids)
          const nombreDe = {}; (ts || []).forEach(t => { nombreDe[t.id] = t.nombre })
          setTags(tp.map(r => ({ nombre: nombreDe[r.tag_id] || '', pagina: r.pagina })).filter(t => t.nombre).sort((a, b) => a.pagina - b.pagina))
        } else setTags([])
      } catch (e) { setTags([]) }
      setCargando(false)
    })()
  }, [producto.id])

  const paginasOferta = paginas.filter(p => p.es_oferta)
  const paginasMarcadas = [...new Set(marcas.map(m => m.pagina_numero))].sort((a, b) => a - b)
  // Lista de páginas a navegar: todas, o solo las marcadas si el filtro está activo
  const paginasNav = soloMisPaginas ? paginas.filter(p => paginasMarcadas.includes(p.numero)) : paginas
  const pag = paginasNav[idx]

  const irAPagina = (numero) => {
    const i = paginasNav.findIndex(p => Number(p.numero) === Number(numero))
    if (i >= 0) { setIdx(i); setVerOfertas(false) }
    else { // si no está en la lista filtrada, apaga el filtro y ve ahí
      const j = paginas.findIndex(p => Number(p.numero) === Number(numero))
      if (j >= 0) { setSoloMisPaginas(false); setTimeout(() => setIdx(j), 0) }
    }
  }

  const toggleOferta = async () => {
    if (!pag) return
    const nuevo = !pag.es_oferta
    await supabase.from('catalogo_paginas').update({ es_oferta: nuevo }).eq('id', pag.id)
    setPaginas(ps => ps.map(p => p.id === pag.id ? { ...p, es_oferta: nuevo } : p))
  }

  // Coordenada relativa (0..1) de un evento sobre la imagen
  const rel = (e) => {
    const r = imgRef.current.getBoundingClientRect()
    const cx = (e.touches ? e.touches[0].clientX : e.clientX)
    const cy = (e.touches ? e.touches[0].clientY : e.clientY)
    return { x: Math.max(0, Math.min(1, (cx - r.left) / r.width)), y: Math.max(0, Math.min(1, (cy - r.top) / r.height)) }
  }

  // ── Arrastre para recortar un rectángulo ──
  const onDown = (e) => {
    if (!pag || modoAdmin) return
    const p = rel(e)
    setDibujando({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
  }
  const onMove = (e) => {
    if (!dibujando) return
    const p = rel(e)
    setDibujando(d => ({ ...d, x1: p.x, y1: p.y }))
  }
  const onUp = async () => {
    if (!dibujando) return
    const { x0, y0, x1, y1 } = dibujando
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0)
    setDibujando(null)
    if (w < 0.03 || h < 0.03) {
      // Muy chico = fue un TAP, no un recorte → marca de punto
      setNuevaMarca({ pagina_numero: pag.numero, x: x0, y: y0 })
      setNotaTmp(''); setPrecioTmp('')
      return
    }
    // Es un recorte: generar la imagen recortada
    setRecortando(true)
    try {
      const recorteUrl = await recortarPagina(pag.url, { x: Math.min(x0, x1), y: Math.min(y0, y1), w, h })
      setNuevaMarca({ pagina_numero: pag.numero, x: Math.min(x0, x1), y: Math.min(y0, y1), w, h, recorteUrl })
      setNotaTmp(''); setPrecioTmp('')
    } catch (e) {
      // si falla el recorte, cae a marca de punto
      setNuevaMarca({ pagina_numero: pag.numero, x: x0, y: y0 })
      setNotaTmp(''); setPrecioTmp('')
    }
    setRecortando(false)
  }

  // Recorta una zona de la página (dataURL para preview)
  const recortarPagina = (url, caja) => new Promise((resolve, reject) => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const W = img.naturalWidth, H = img.naturalHeight
        const sx = W * caja.x, sy = H * caja.y, sw = Math.max(1, W * caja.w), sh = Math.max(1, H * caja.h)
        const c = document.createElement('canvas'); c.width = Math.round(sw); c.height = Math.round(sh)
        c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
        resolve(c.toDataURL('image/jpeg', 0.9))
      } catch (e) { reject(e) }
    }
    img.onerror = () => reject(new Error('no cargó'))
    img.src = url + (url.includes('?') ? '&' : '?') + 'cors=' + Date.now()
  })

  // Confirmar la marca (nota OPCIONAL)
  const confirmarMarca = () => {
    if (!nuevaMarca) return
    const id = 'catm_' + producto.id + '_' + Date.now()
    const nota = notaTmp.trim() || (nuevaMarca.recorteUrl ? 'Esto (recorte)' : 'Esta parte')
    const marca = {
      id, pagina_numero: nuevaMarca.pagina_numero, x: nuevaMarca.x, y: nuevaMarca.y,
      w: nuevaMarca.w || null, h: nuevaMarca.h || null, recorteUrl: nuevaMarca.recorteUrl || null,
      nota, precio: Number(precioTmp) || 0
    }
    setMarcas(prev => [...prev, marca])
    onMarcar && onMarcar({
      id, nombre: `${producto.nombre} · pág ${marca.pagina_numero}: ${marca.nota}`,
      precio_venta: marca.precio, cantidad: 1, es_catalogo: true,
      codigo: 'CAT-' + marca.pagina_numero, _marca: marca
    })
    setNuevaMarca(null); setNotaTmp(''); setPrecioTmp('')
  }

  const quitarMarca = (id) => {
    setMarcas(prev => prev.filter(m => m.id !== id))
    onQuitar && onQuitar(id)
  }

  const marcasDePagina = marcas.filter(m => m.pagina_numero === pag?.numero)

  // Enviar: sube los recortes a Supabase (si hay) y llama a onEnviar del padre
  const hacerEnvio = async () => {
    if (!cliNombre.trim() || !cliTel.trim()) { alert('Pon tu nombre y teléfono'); return }
    setEnviando(true)
    try {
      // subir recortes (dataURL → Storage) para que la consultora los vea
      const marcasFinal = []
      for (const m of marcas) {
        let urlSubida = null
        if (m.recorteUrl) {
          try {
            const blob = await (await fetch(m.recorteUrl)).blob()
            urlSubida = await subirFoto(blob, 'cat_' + producto.id + '_p' + m.pagina_numero + '_' + Date.now())
          } catch (e) { /* si falla, va sin imagen */ }
        }
        // url de la página completa (respaldo para ver dónde marcó, aunque no haya recorte)
        const pg = paginas.find(p => p.numero === m.pagina_numero)
        marcasFinal.push({ ...m, recorte_subido: urlSubida, pagina_url: pg?.url || null })
      }
      await onEnviar(marcasFinal, paginasMarcadas, { nombre: cliNombre.trim(), telefono: cliTel.trim() })
    } finally { setEnviando(false) }
  }

  if (cargando) return (
    <div style={{ position: 'fixed', inset: 0, background: '#fff', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <p style={{ color, fontWeight: 700 }}>Cargando catálogo…</p>
    </div>
  )

  const rectStyle = dibujando && {
    left: (Math.min(dibujando.x0, dibujando.x1) * 100) + '%',
    top: (Math.min(dibujando.y0, dibujando.y1) * 100) + '%',
    width: (Math.abs(dibujando.x1 - dibujando.x0) * 100) + '%',
    height: (Math.abs(dibujando.y1 - dibujando.y0) * 100) + '%'
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111', zIndex: 2000, display: 'flex', flexDirection: 'column' }}>
      {/* Cabecera */}
      <div style={{ background: color, padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#fff' }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontWeight: 800, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>📖 {producto.nombre}</p>
          <p style={{ margin: 0, fontSize: 11, opacity: .85 }}>{modoAdmin ? 'Modo dueña: marca ofertas' : `Toca o recorta lo que te gusta · ${marcas.length} marcado(s)`}</p>
        </div>
        <button onClick={onCerrar} style={{ background: 'rgba(255,255,255,.2)', border: 'none', color: '#fff', fontSize: 18, width: 34, height: 34, borderRadius: 17, cursor: 'pointer', flex: 'none' }}>×</button>
      </div>

      {/* Barra de herramientas */}
      <div style={{ background: '#1b1b1b', padding: '8px 12px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input value={irA} onChange={e => setIrA(e.target.value.replace(/[^0-9]/g, ''))} type="text" inputMode="numeric"
            placeholder="Pág #" onKeyDown={e => { if (e.key === 'Enter' && irA) { irAPagina(irA); setIrA('') } }}
            style={{ width: 60, padding: '7px 8px', borderRadius: 7, border: 'none', fontSize: 13, textAlign: 'center' }} />
          <button onClick={() => { if (irA) { irAPagina(irA); setIrA('') } }} style={{ padding: '7px 10px', borderRadius: 7, border: 'none', background: color, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Ir</button>
        </div>
        {paginasOferta.length > 0 && (
          <button onClick={() => setVerOfertas(v => !v)} style={{ padding: '7px 12px', borderRadius: 7, border: 'none', background: verOfertas ? '#fff' : '#f59e0b', color: verOfertas ? '#f59e0b' : '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>🏷️ Ofertas ({paginasOferta.length})</button>
        )}
        {!modoAdmin && paginasMarcadas.length > 0 && (
          <button onClick={() => { setSoloMisPaginas(v => !v); setIdx(0) }} style={{ padding: '7px 12px', borderRadius: 7, border: 'none', background: soloMisPaginas ? '#fff' : '#16a34a', color: soloMisPaginas ? '#16a34a' : '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
            {soloMisPaginas ? '↩️ Ver todo' : '📑 Mis páginas (' + paginasMarcadas.length + ')'}
          </button>
        )}
        {modoAdmin && pag && (
          <button onClick={toggleOferta} style={{ padding: '7px 12px', borderRadius: 7, border: '1px solid #f59e0b', background: pag.es_oferta ? '#f59e0b' : 'transparent', color: pag.es_oferta ? '#fff' : '#f59e0b', fontSize: 12, fontWeight: 800, cursor: 'pointer', marginLeft: 'auto' }}>
            {pag.es_oferta ? '✓ Página en ofertas' : '+ Marcar como oferta'}
          </button>
        )}
      </div>

      {/* Barra de TAGS / MARCAS — salto rápido a la página */}
      {tags.length > 0 && (
        <div style={{ background: '#2a2a2a', padding: '8px 12px', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ color: '#c4b5fd', fontSize: 12, fontWeight: 700 }}>🏷️ Marcas:</span>
          {tags.map((t, i) => (
            <button key={i} onClick={() => irAPagina(t.pagina)} title={'Ir a la página ' + t.pagina}
              style={{ padding: '5px 12px', borderRadius: 14, border: 'none', background: '#7c3aed', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              {t.nombre} <span style={{ opacity: .7 }}>· p{t.pagina}</span>
            </button>
          ))}
        </div>
      )}

      {/* Lista de ofertas */}
      {verOfertas && (
        <div style={{ background: '#2a2a2a', padding: '8px 12px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ color: '#f59e0b', fontSize: 12, fontWeight: 700, alignSelf: 'center' }}>Ofertas:</span>
          {paginasOferta.map(p => (
            <button key={p.id} onClick={() => irAPagina(p.numero)} style={{ padding: '5px 12px', borderRadius: 14, border: 'none', background: '#f59e0b', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>{p.numero}</button>
          ))}
        </div>
      )}

      {/* Página */}
      <div style={{ flex: 1, overflow: 'auto', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 8 }}>
        {pag ? (
          <div style={{ position: 'relative', maxWidth: 560, width: '100%', userSelect: 'none' }}>
            {pag.es_oferta && <div style={{ position: 'absolute', top: 8, left: 8, zIndex: 2, background: '#f59e0b', color: '#fff', fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 8 }}>🏷️ OFERTA</div>}
            <img ref={imgRef} src={pag.url} alt={'Página ' + pag.numero} draggable={false}
              onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={() => dibujando && onUp()}
              onTouchStart={onDown} onTouchMove={onMove} onTouchEnd={onUp}
              style={{ width: '100%', display: 'block', borderRadius: 8, cursor: modoAdmin ? 'default' : 'crosshair' }} />
            {/* rectángulo que se está dibujando */}
            {dibujando && <div style={{ position: 'absolute', ...rectStyle, border: '2px dashed ' + color, background: color + '22', pointerEvents: 'none' }} />}
            {/* marcas existentes en esta página */}
            {marcasDePagina.map(m => (
              m.w ? (
                <div key={m.id} onClick={(e) => { e.stopPropagation(); quitarMarca(m.id) }} title={'Quitar: ' + m.nota}
                  style={{ position: 'absolute', left: (m.x * 100) + '%', top: (m.y * 100) + '%', width: (m.w * 100) + '%', height: (m.h * 100) + '%', border: '2px solid ' + color, background: color + '22', borderRadius: 6, cursor: 'pointer' }}>
                  <span style={{ position: 'absolute', top: -10, right: -10, background: color, color: '#fff', width: 22, height: 22, borderRadius: 11, fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✓</span>
                </div>
              ) : (
                <div key={m.id} onClick={(e) => { e.stopPropagation(); quitarMarca(m.id) }} title={'Quitar: ' + m.nota}
                  style={{ position: 'absolute', left: (m.x * 100) + '%', top: (m.y * 100) + '%', transform: 'translate(-50%,-50%)', width: 28, height: 28, borderRadius: 14, background: color, border: '2px solid #fff', color: '#fff', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 1px 6px rgba(0,0,0,.4)' }}>✓</div>
              )
            ))}
          </div>
        ) : <p style={{ color: '#fff' }}>{soloMisPaginas ? 'No marcaste páginas aún.' : 'Sin páginas.'}</p>}
      </div>

      {recortando && <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2200 }}><div style={{ background: '#fff', padding: '14px 22px', borderRadius: 12, fontWeight: 700 }}>✂️ Recortando…</div></div>}

      {/* Navegación */}
      {paginasNav.length > 0 && (
        <div style={{ background: '#1b1b1b', padding: '8px 14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <button onClick={() => setIdx(i => Math.max(0, i - 1))} disabled={idx === 0}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: idx === 0 ? '#333' : color, color: '#fff', fontWeight: 700, cursor: idx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
          <span style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>Pág {pag?.numero} ({idx + 1}/{paginasNav.length})</span>
          <button onClick={() => setIdx(i => Math.min(paginasNav.length - 1, i + 1))} disabled={idx >= paginasNav.length - 1}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: idx >= paginasNav.length - 1 ? '#333' : color, color: '#fff', fontWeight: 700, cursor: idx >= paginasNav.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
        </div>
      )}

      {/* Barra de acción (cliente con marcas) */}
      {!modoAdmin && marcas.length > 0 && onEnviar && (
        <div style={{ background: '#fff', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 -2px 10px rgba(0,0,0,.3)' }}>
          <button onClick={() => setVerMarcas(true)} style={{ padding: '11px 14px', borderRadius: 10, border: '1px solid ' + color, background: '#fff', color, fontSize: 13, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>📋 Mis marcas ({marcas.length})</button>
          <button onClick={() => setEnviarOpen(true)} style={{ flex: 1, padding: '11px 16px', borderRadius: 10, border: 'none', background: '#25D366', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>Terminar y enviar a la Consultora</button>
        </div>
      )}

      {/* Panel: mis marcas */}
      {verMarcas && (
        <div onClick={() => setVerMarcas(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 2100, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: '16px 16px 0 0', width: '100%', maxWidth: 480, maxHeight: '75vh', overflowY: 'auto', padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <p style={{ margin: 0, fontWeight: 800, fontSize: 16 }}>📋 Lo que marcaste ({marcas.length})</p>
              <button onClick={() => setVerMarcas(false)} style={{ background: '#eee', border: 'none', borderRadius: 8, width: 30, height: 30, fontSize: 16, cursor: 'pointer' }}>×</button>
            </div>
            {/* Ver en catálogo = filtra solo mis páginas */}
            {paginasMarcadas.length > 0 && (
              <button onClick={() => { setSoloMisPaginas(true); setIdx(0); setVerMarcas(false) }} style={{ width: '100%', padding: 11, marginBottom: 12, borderRadius: 10, border: '1px solid ' + color, background: color + '12', color, fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>📑 Ver en catálogo (solo mis páginas)</button>
            )}
            {marcas.length === 0 ? <p style={{ color: '#999', textAlign: 'center', padding: 20 }}>No marcaste nada.</p> : marcas.map(m => (
              <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid #eee' }}>
                {m.recorteUrl && <img src={m.recorteUrl} alt="" style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 8, border: '1px solid #ddd', flex: 'none' }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Pág {m.pagina_numero}: {m.nota}</p>
                  {m.precio > 0 && <p style={{ margin: 0, fontSize: 11, color: '#777' }}>aprox S/{m.precio}</p>}
                </div>
                <button onClick={() => { irAPagina(m.pagina_numero); setVerMarcas(false) }} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid ' + color, background: '#fff', color, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Ir</button>
                <button onClick={() => { quitarMarca(m.id); if (marcas.length === 1) setVerMarcas(false) }} style={{ padding: '5px 10px', borderRadius: 7, border: 'none', background: '#fee2e2', color: '#b91c1c', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Quitar</button>
              </div>
            ))}
            <button onClick={() => { setVerMarcas(false); setEnviarOpen(true) }} disabled={!marcas.length} style={{ width: '100%', marginTop: 14, padding: 13, borderRadius: 10, border: 'none', background: marcas.length ? '#25D366' : '#ccc', color: '#fff', fontSize: 14, fontWeight: 800, cursor: marcas.length ? 'pointer' : 'default' }}>Terminar y enviar a la Consultora</button>
          </div>
        </div>
      )}

      {/* Modal: enviar a la consultora */}
      {enviarOpen && (
        <div onClick={() => !enviando && setEnviarOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 400, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ background: '#25D366', padding: '14px 16px', borderRadius: '16px 16px 0 0' }}>
              <p style={{ color: '#fff', fontSize: 15, fontWeight: 800, margin: 0 }}>📨 Enviar a la Consultora</p>
            </div>
            <div style={{ padding: 18 }}>
              <p style={{ fontSize: 12, color: '#555', margin: '0 0 10px' }}>Esto le enviarás para que te contacte:</p>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, marginBottom: 14, maxHeight: 160, overflowY: 'auto' }}>
                {marcas.map((m, i) => (
                  <div key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'center', margin: i ? '6px 0 0' : 0 }}>
                    {m.recorteUrl && <img src={m.recorteUrl} alt="" style={{ width: 34, height: 34, objectFit: 'cover', borderRadius: 6, flex: 'none' }} />}
                    <p style={{ fontSize: 12, margin: 0, color: '#333' }}>Pág {m.pagina_numero}: {m.nota}{m.precio > 0 ? ` (aprox S/${m.precio})` : ''}</p>
                  </div>
                ))}
              </div>
              <label style={{ fontSize: 11, color: '#777' }}>Tu nombre *</label>
              <input value={cliNombre} onChange={e => setCliNombre(e.target.value)} placeholder="Nombre y apellido" style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 10 }} />
              <label style={{ fontSize: 11, color: '#777' }}>Tu teléfono *</label>
              <input value={cliTel} onChange={e => setCliTel(e.target.value.replace(/[^0-9]/g, ''))} type="tel" inputMode="numeric" placeholder="Para que te contacte" style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 14 }} />
              <button onClick={hacerEnvio} disabled={enviando}
                style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: enviando ? '#86efac' : '#25D366', color: '#fff', fontSize: 15, fontWeight: 800, cursor: enviando ? 'default' : 'pointer' }}>
                {enviando ? '⏳ Enviando…' : '✓ Enviar y abrir WhatsApp'}
              </button>
              <button onClick={() => !enviando && setEnviarOpen(false)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: '1px solid #ddd', background: '#fff', color: '#555', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* Diálogo de nota (nota OPCIONAL) */}
      {nuevaMarca && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: 18, width: '100%', maxWidth: 340 }}>
            <p style={{ margin: '0 0 10px', fontWeight: 800, fontSize: 15 }}>{nuevaMarca.recorteUrl ? '✂️ Recortaste esto' : '¿Qué quieres de aquí?'} (pág {nuevaMarca.pagina_numero})</p>
            {nuevaMarca.recorteUrl && <img src={nuevaMarca.recorteUrl} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'contain', borderRadius: 10, background: '#f5f5f5', marginBottom: 10 }} />}
            <input autoFocus value={notaTmp} onChange={e => setNotaTmp(e.target.value)}
              placeholder="Nota (opcional): ej. la crema morada"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 8 }} />
            <input value={precioTmp} onChange={e => setPrecioTmp(e.target.value)} type="number" inputMode="decimal"
              placeholder="Precio (opcional, si lo ves)"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 12 }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => { setNuevaMarca(null); setNotaTmp(''); setPrecioTmp('') }}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: '1px solid #ddd', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button onClick={confirmarMarca}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: 'none', background: color, color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Agregar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
