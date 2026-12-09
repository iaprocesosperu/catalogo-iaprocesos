import { useState, useEffect, useRef } from 'react'
import { supabase } from '../supabase'

// Visor de catálogo de CONSULTA.
// El cliente navega las páginas, marca lo que le interesa y manda la consulta al vendedor.
// La dueña (modoAdmin) puede marcar páginas como "oferta".
// props:
//   producto   : el producto-catálogo (id, nombre)
//   onCerrar   : () => void
//   onMarcar   : (item) => void   // agrega una marca al "pedido/consulta"
//   onQuitar   : (itemId) => void
//   color      : color primario
//   modoAdmin  : bool  → permite marcar páginas como oferta (solo la dueña)
//   onConsultar: (marcas, paginasMarcadas) => void  → arma y envía la consulta
export default function CatalogoVisor({ producto, onCerrar, onMarcar, onQuitar, color = '#7c3aed', modoAdmin = false, onEnviar }) {
  const [paginas, setPaginas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [idx, setIdx] = useState(0)
  const [marcas, setMarcas] = useState([])   // {id, pagina_numero, x, y, nota, precio}
  const [nuevaMarca, setNuevaMarca] = useState(null)
  const [notaTmp, setNotaTmp] = useState('')
  const [precioTmp, setPrecioTmp] = useState('')
  const [irA, setIrA] = useState('')          // input "ir a página N"
  const [verOfertas, setVerOfertas] = useState(false) // mostrar solo índice de ofertas
  const [verMarcas, setVerMarcas] = useState(false)   // panel "mis marcas"
  const [enviarOpen, setEnviarOpen] = useState(false) // modal enviar a la consultora
  const [cliNombre, setCliNombre] = useState('')
  const [cliTel, setCliTel] = useState('')
  const [enviando, setEnviando] = useState(false)
  const imgRef = useRef(null)

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('catalogo_paginas')
        .select('*').eq('producto_id', producto.id).order('numero', { ascending: true })
      setPaginas(data || [])
      setCargando(false)
    })()
  }, [producto.id])

  const pag = paginas[idx]
  const paginasOferta = paginas.filter(p => p.es_oferta)

  // Ir a una página por su número
  const irAPagina = (numero) => {
    const i = paginas.findIndex(p => Number(p.numero) === Number(numero))
    if (i >= 0) { setIdx(i); setVerOfertas(false) }
  }

  // Marcar/desmarcar esta página como oferta (solo admin)
  const toggleOferta = async () => {
    if (!pag) return
    const nuevo = !pag.es_oferta
    await supabase.from('catalogo_paginas').update({ es_oferta: nuevo }).eq('id', pag.id)
    setPaginas(ps => ps.map(p => p.id === pag.id ? { ...p, es_oferta: nuevo } : p))
  }

  // El cliente toca la página → marca el punto y pide la nota
  const onTapPagina = (e) => {
    if (!pag || modoAdmin) return // en modo admin no marca puntos, solo gestiona ofertas
    const rect = imgRef.current.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    const y = (e.clientY - rect.top) / rect.height
    setNuevaMarca({ pagina_numero: pag.numero, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) })
    setNotaTmp(''); setPrecioTmp('')
  }

  const confirmarMarca = () => {
    if (!nuevaMarca || !notaTmp.trim()) return
    const id = 'catm_' + producto.id + '_' + Date.now()
    const marca = { id, pagina_numero: nuevaMarca.pagina_numero, x: nuevaMarca.x, y: nuevaMarca.y, nota: notaTmp.trim(), precio: Number(precioTmp) || 0 }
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
  const paginasMarcadas = [...new Set(marcas.map(m => m.pagina_numero))].sort((a, b) => a - b)

  if (cargando) return (
    <div style={{ position: 'fixed', inset: 0, background: '#fff', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <p style={{ color, fontWeight: 700 }}>Cargando catálogo…</p>
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111', zIndex: 2000, display: 'flex', flexDirection: 'column' }}>
      {/* Cabecera */}
      <div style={{ background: color, padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#fff' }}>
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontWeight: 800, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>📖 {producto.nombre}</p>
          <p style={{ margin: 0, fontSize: 11, opacity: .85 }}>{modoAdmin ? 'Modo dueña: marca las páginas de oferta' : `Toca lo que te gusta · ${marcas.length} marcado(s)`}</p>
        </div>
        <button onClick={onCerrar} style={{ background: 'rgba(255,255,255,.2)', border: 'none', color: '#fff', fontSize: 18, width: 34, height: 34, borderRadius: 17, cursor: 'pointer', flex: 'none' }}>×</button>
      </div>

      {/* Barra de herramientas: ir a página + ofertas */}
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
        {modoAdmin && pag && (
          <button onClick={toggleOferta} style={{ padding: '7px 12px', borderRadius: 7, border: '1px solid #f59e0b', background: pag.es_oferta ? '#f59e0b' : 'transparent', color: pag.es_oferta ? '#fff' : '#f59e0b', fontSize: 12, fontWeight: 800, cursor: 'pointer', marginLeft: 'auto' }}>
            {pag.es_oferta ? '✓ Página en ofertas' : '+ Marcar como oferta'}
          </button>
        )}
      </div>

      {/* Lista de ofertas (atajos) */}
      {verOfertas && (
        <div style={{ background: '#2a2a2a', padding: '8px 12px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ color: '#f59e0b', fontSize: 12, fontWeight: 700, alignSelf: 'center' }}>Ofertas en pág:</span>
          {paginasOferta.map(p => (
            <button key={p.id} onClick={() => irAPagina(p.numero)} style={{ padding: '5px 12px', borderRadius: 14, border: 'none', background: '#f59e0b', color: '#fff', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>{p.numero}</button>
          ))}
        </div>
      )}

      {/* Página */}
      <div style={{ flex: 1, overflow: 'auto', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 8 }}>
        {pag ? (
          <div style={{ position: 'relative', maxWidth: 560, width: '100%' }}>
            {pag.es_oferta && <div style={{ position: 'absolute', top: 8, left: 8, zIndex: 2, background: '#f59e0b', color: '#fff', fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 8 }}>🏷️ OFERTA</div>}
            <img ref={imgRef} src={pag.url} alt={'Página ' + pag.numero} onClick={onTapPagina}
              style={{ width: '100%', display: 'block', borderRadius: 8, cursor: modoAdmin ? 'default' : 'crosshair' }} />
            {marcasDePagina.map(m => (
              <div key={m.id} onClick={(e) => { e.stopPropagation(); quitarMarca(m.id) }}
                title={'Quitar: ' + m.nota}
                style={{ position: 'absolute', left: (m.x * 100) + '%', top: (m.y * 100) + '%', transform: 'translate(-50%,-50%)', width: 28, height: 28, borderRadius: 14, background: color, border: '2px solid #fff', color: '#fff', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 1px 6px rgba(0,0,0,.4)' }}>✓</div>
            ))}
            {nuevaMarca && nuevaMarca.pagina_numero === pag.numero && (
              <div style={{ position: 'absolute', left: (nuevaMarca.x * 100) + '%', top: (nuevaMarca.y * 100) + '%', transform: 'translate(-50%,-50%)', width: 24, height: 24, borderRadius: 12, background: '#fff', border: '2px dashed ' + color }} />
            )}
          </div>
        ) : <p style={{ color: '#fff' }}>Este catálogo no tiene páginas aún.</p>}
      </div>

      {/* Navegación */}
      {paginas.length > 0 && (
        <div style={{ background: '#1b1b1b', padding: '8px 14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <button onClick={() => setIdx(i => Math.max(0, i - 1))} disabled={idx === 0}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: idx === 0 ? '#333' : color, color: '#fff', fontWeight: 700, cursor: idx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
          <span style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>Pág {pag?.numero} ({idx + 1}/{paginas.length})</span>
          <button onClick={() => setIdx(i => Math.min(paginas.length - 1, i + 1))} disabled={idx >= paginas.length - 1}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: idx >= paginas.length - 1 ? '#333' : color, color: '#fff', fontWeight: 700, cursor: idx >= paginas.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
        </div>
      )}

      {/* Barra de acción (solo cliente, cuando hay marcas) */}
      {!modoAdmin && marcas.length > 0 && onEnviar && (
        <div style={{ background: '#fff', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 -2px 10px rgba(0,0,0,.3)' }}>
          <button onClick={() => setVerMarcas(true)} style={{ padding: '11px 14px', borderRadius: 10, border: '1px solid ' + color, background: '#fff', color, fontSize: 13, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>📋 Mis marcas ({marcas.length})</button>
          <button onClick={() => setEnviarOpen(true)} style={{ flex: 1, padding: '11px 16px', borderRadius: 10, border: 'none', background: '#25D366', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>📨 Enviar a la Consultora</button>
        </div>
      )}

      {/* Panel: mis marcas (lista para revisar/quitar) */}
      {verMarcas && (
        <div onClick={() => setVerMarcas(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 2100, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: '16px 16px 0 0', width: '100%', maxWidth: 480, maxHeight: '70vh', overflowY: 'auto', padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <p style={{ margin: 0, fontWeight: 800, fontSize: 16 }}>📋 Lo que marcaste ({marcas.length})</p>
              <button onClick={() => setVerMarcas(false)} style={{ background: '#eee', border: 'none', borderRadius: 8, width: 30, height: 30, fontSize: 16, cursor: 'pointer' }}>×</button>
            </div>
            {marcas.length === 0 ? <p style={{ color: '#999', textAlign: 'center', padding: 20 }}>No marcaste nada aún.</p> : marcas.map(m => (
              <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid #eee' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Pág {m.pagina_numero}: {m.nota}</p>
                  {m.precio > 0 && <p style={{ margin: 0, fontSize: 11, color: '#777' }}>aprox S/{m.precio}</p>}
                </div>
                <button onClick={() => { quitarMarca(m.id); if (marcas.length === 1) setVerMarcas(false) }} style={{ padding: '5px 10px', borderRadius: 7, border: 'none', background: '#fee2e2', color: '#b91c1c', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Quitar</button>
              </div>
            ))}
            <button onClick={() => { setVerMarcas(false); setEnviarOpen(true) }} disabled={!marcas.length} style={{ width: '100%', marginTop: 14, padding: 13, borderRadius: 10, border: 'none', background: marcas.length ? '#25D366' : '#ccc', color: '#fff', fontSize: 14, fontWeight: 800, cursor: marcas.length ? 'pointer' : 'default' }}>📨 Enviar a la Consultora</button>
          </div>
        </div>
      )}

      {/* Modal: enviar a la consultora (resumen + datos) */}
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
                  <p key={m.id} style={{ fontSize: 12, margin: i ? '4px 0 0' : 0, color: '#333' }}>• Pág {m.pagina_numero}: {m.nota}{m.precio > 0 ? ` (aprox S/${m.precio})` : ''}</p>
                ))}
              </div>
              <label style={{ fontSize: 11, color: '#777' }}>Tu nombre *</label>
              <input value={cliNombre} onChange={e => setCliNombre(e.target.value)} placeholder="Nombre y apellido" style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 10 }} />
              <label style={{ fontSize: 11, color: '#777' }}>Tu teléfono *</label>
              <input value={cliTel} onChange={e => setCliTel(e.target.value.replace(/[^0-9]/g, ''))} type="tel" inputMode="numeric" placeholder="Para que te contacte" style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 14 }} />
              <button
                onClick={async () => {
                  if (!cliNombre.trim() || !cliTel.trim()) { alert('Pon tu nombre y teléfono'); return }
                  setEnviando(true)
                  try { await onEnviar(marcas, paginasMarcadas, { nombre: cliNombre.trim(), telefono: cliTel.trim() }) }
                  finally { setEnviando(false) }
                }}
                disabled={enviando}
                style={{ width: '100%', padding: 14, borderRadius: 10, border: 'none', background: enviando ? '#86efac' : '#25D366', color: '#fff', fontSize: 15, fontWeight: 800, cursor: enviando ? 'default' : 'pointer' }}>
                {enviando ? '⏳ Enviando…' : '✓ Enviar y abrir WhatsApp'}
              </button>
              <button onClick={() => !enviando && setEnviarOpen(false)} style={{ width: '100%', padding: 10, marginTop: 8, borderRadius: 10, border: '1px solid #ddd', background: '#fff', color: '#555', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* Diálogo de nota */}
      {nuevaMarca && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: 18, width: '100%', maxWidth: 340 }}>
            <p style={{ margin: '0 0 10px', fontWeight: 800, fontSize: 15 }}>¿Qué quieres de aquí? (pág {nuevaMarca.pagina_numero})</p>
            <input autoFocus value={notaTmp} onChange={e => setNotaTmp(e.target.value)}
              placeholder="Ej: la crema morada de 400ml"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 8 }} />
            <input value={precioTmp} onChange={e => setPrecioTmp(e.target.value)} type="number" inputMode="decimal"
              placeholder="Precio (opcional, si lo ves)"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 12 }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => { setNuevaMarca(null); setNotaTmp(''); setPrecioTmp('') }}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: '1px solid #ddd', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button onClick={confirmarMarca} disabled={!notaTmp.trim()}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: 'none', background: notaTmp.trim() ? color : '#ccc', color: '#fff', fontWeight: 700, cursor: notaTmp.trim() ? 'pointer' : 'default' }}>Agregar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
