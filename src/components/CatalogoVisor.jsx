import { useState, useEffect, useRef } from 'react'
import { supabase } from '../supabase'

// Visor de catálogo de pedidos.
// props:
//   producto  : el producto-catálogo (con id, nombre)
//   onCerrar  : () => void
//   onMarcar  : (item) => void   // item = {id, nombre, precio_venta, cantidad, es_catalogo, _marca}
//   onQuitar  : (itemId) => void
//   enCarrito : (itemId) => bool // para saber si una marca ya está en el carrito
//   color     : color primario (opcional)
export default function CatalogoVisor({ producto, onCerrar, onMarcar, onQuitar, enCarrito, color = '#7c3aed' }) {
  const [paginas, setPaginas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [idx, setIdx] = useState(0)          // página actual
  const [marcas, setMarcas] = useState([])   // marcas locales {id, pagina_numero, x, y, nota, precio}
  const [nuevaMarca, setNuevaMarca] = useState(null) // {pagina_numero, x, y} esperando nota
  const [notaTmp, setNotaTmp] = useState('')
  const [precioTmp, setPrecioTmp] = useState('')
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

  // Al tocar una página, se marca el punto y se pide la nota
  const onTapPagina = (e) => {
    if (!pag) return
    const rect = imgRef.current.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    const y = (e.clientY - rect.top) / rect.height
    setNuevaMarca({ pagina_numero: pag.numero, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) })
    setNotaTmp(''); setPrecioTmp('')
  }

  const confirmarMarca = () => {
    if (!nuevaMarca) return
    if (!notaTmp.trim()) { return }
    const id = 'catm_' + producto.id + '_' + Date.now()
    const marca = { id, pagina_numero: nuevaMarca.pagina_numero, x: nuevaMarca.x, y: nuevaMarca.y, nota: notaTmp.trim(), precio: Number(precioTmp) || 0 }
    setMarcas(prev => [...prev, marca])
    // Al carrito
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

  if (cargando) return (
    <div style={{ position: 'fixed', inset: 0, background: '#fff', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <p style={{ color, fontWeight: 700 }}>Cargando catálogo…</p>
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111', zIndex: 2000, display: 'flex', flexDirection: 'column' }}>
      {/* Cabecera */}
      <div style={{ background: color, padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#fff' }}>
        <div>
          <p style={{ margin: 0, fontWeight: 800, fontSize: 15 }}>📖 {producto.nombre}</p>
          <p style={{ margin: 0, fontSize: 11, opacity: .85 }}>Toca lo que te gusta para pedirlo · {marcas.length} marcado(s)</p>
        </div>
        <button onClick={onCerrar} style={{ background: 'rgba(255,255,255,.2)', border: 'none', color: '#fff', fontSize: 18, width: 34, height: 34, borderRadius: 17, cursor: 'pointer' }}>×</button>
      </div>

      {/* Página */}
      <div style={{ flex: 1, overflow: 'auto', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 8 }}>
        {pag ? (
          <div style={{ position: 'relative', maxWidth: 560, width: '100%' }}>
            <img ref={imgRef} src={pag.url} alt={'Página ' + pag.numero} onClick={onTapPagina}
              style={{ width: '100%', display: 'block', borderRadius: 8, cursor: 'crosshair' }} />
            {/* marcas existentes en esta página */}
            {marcasDePagina.map(m => (
              <div key={m.id} onClick={(e) => { e.stopPropagation(); quitarMarca(m.id) }}
                title={'Quitar: ' + m.nota}
                style={{ position: 'absolute', left: (m.x * 100) + '%', top: (m.y * 100) + '%', transform: 'translate(-50%,-50%)', width: 28, height: 28, borderRadius: 14, background: color, border: '2px solid #fff', color: '#fff', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 1px 6px rgba(0,0,0,.4)' }}>✓</div>
            ))}
            {/* marca en edición */}
            {nuevaMarca && nuevaMarca.pagina_numero === pag.numero && (
              <div style={{ position: 'absolute', left: (nuevaMarca.x * 100) + '%', top: (nuevaMarca.y * 100) + '%', transform: 'translate(-50%,-50%)', width: 24, height: 24, borderRadius: 12, background: '#fff', border: '2px dashed ' + color }} />
            )}
          </div>
        ) : <p style={{ color: '#fff' }}>Este catálogo no tiene páginas aún.</p>}
      </div>

      {/* Navegación de páginas */}
      {paginas.length > 0 && (
        <div style={{ background: '#1b1b1b', padding: '8px 14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <button onClick={() => setIdx(i => Math.max(0, i - 1))} disabled={idx === 0}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: idx === 0 ? '#333' : color, color: '#fff', fontWeight: 700, cursor: idx === 0 ? 'default' : 'pointer' }}>‹ Anterior</button>
          <span style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{idx + 1} / {paginas.length}</span>
          <button onClick={() => setIdx(i => Math.min(paginas.length - 1, i + 1))} disabled={idx >= paginas.length - 1}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: idx >= paginas.length - 1 ? '#333' : color, color: '#fff', fontWeight: 700, cursor: idx >= paginas.length - 1 ? 'default' : 'pointer' }}>Siguiente ›</button>
        </div>
      )}

      {/* Diálogo para la nota de la marca */}
      {nuevaMarca && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: 18, width: '100%', maxWidth: 340 }}>
            <p style={{ margin: '0 0 10px', fontWeight: 800, fontSize: 15 }}>¿Qué quieres de aquí?</p>
            <input autoFocus value={notaTmp} onChange={e => setNotaTmp(e.target.value)}
              placeholder="Ej: la crema morada de 400ml"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 8 }} />
            <input value={precioTmp} onChange={e => setPrecioTmp(e.target.value)} type="number" inputMode="decimal"
              placeholder="Precio (opcional, si lo sabes)"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid #ddd', fontSize: 14, boxSizing: 'border-box', marginBottom: 12 }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => { setNuevaMarca(null); setNotaTmp(''); setPrecioTmp('') }}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: '1px solid #ddd', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button onClick={confirmarMarca} disabled={!notaTmp.trim()}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: 'none', background: notaTmp.trim() ? color : '#ccc', color: '#fff', fontWeight: 700, cursor: notaTmp.trim() ? 'pointer' : 'default' }}>Agregar al pedido</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
