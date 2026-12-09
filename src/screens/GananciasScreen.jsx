import { useState, useEffect } from 'react'
import { G } from '../constants'
import { Hdr } from '../components/index'
import { supabase } from '../supabase'

// Pantalla "Mis ganancias" — solo para consignantes.
// Las ventas ya vienen filtradas por su origen desde App.loadAll.
export default function GananciasScreen(P) {
  const { vents, consign, prods, tit, pedidos, notify, loadAll, eid } = P
  const comision = Number(consign?.porcentaje_comision || 0) // % que se queda la tienda
  const [periodo, setPeriodo] = useState('todo') // 'hoy' | 'mes' | 'todo'
  // ── Edición de una venta propia (completa: con cliente como la pantalla normal) ──
  const [editV, setEditV] = useState(null)   // venta seleccionada
  const [ef, setEf] = useState({ cantidad: '', precio: '', metodo: '', nota: '', cliente_id: '', tipo_entrega: '', fecha: '' })
  const [guardando, setGuardando] = useState(false)
  const [clientes, setClientes] = useState([])

  // Cargar clientes para el selector (como la pantalla de ventas completa)
  useEffect(() => {
    (async () => { const { data } = await supabase.from('clientes').select('id,nombre').eq('empresa_id', eid).eq('activo', true).order('nombre'); if (data) setClientes(data) })()
  }, [eid])

  const abrirEdicion = (v) => {
    setEf({
      cantidad: String(v.cantidad || 1),
      precio: String(v.precio_venta_real ?? v.total / (v.cantidad || 1)),
      metodo: v.metodo_pago || 'Efectivo',
      nota: v.nota || '',
      cliente_id: v.cliente_id || '',
      tipo_entrega: v.tipo_entrega || 'Tienda',
      fecha: v.created_at ? new Date(v.created_at).toISOString().split('T')[0] : ''
    })
    setEditV(v)
  }

  // Crear un cliente nuevo rápido (nombre + teléfono opcional) y seleccionarlo
  const nuevoClienteRapido = async () => {
    const nombre = prompt('Nombre del nuevo cliente:')
    if (!nombre || !nombre.trim()) return
    const norm = nombre.trim().toLowerCase()
    const existe = clientes.find(c => c.nombre?.trim().toLowerCase() === norm)
    if (existe) { setEf(f => ({ ...f, cliente_id: existe.id })); notify?.('Ese cliente ya existía, lo seleccioné'); return }
    const tel = prompt('Teléfono (opcional):') || null
    const cod = 'C' + String(clientes.length + 1).padStart(4, '0')
    const { data: nc, error } = await supabase.from('clientes').insert({ empresa_id: eid, codigo: cod, nombre: nombre.trim(), telefono: tel }).select().single()
    if (error) { notify?.('Error: ' + error.message, 'error'); return }
    const { data } = await supabase.from('clientes').select('id,nombre').eq('empresa_id', eid).eq('activo', true).order('nombre')
    if (data) setClientes(data)
    setEf(f => ({ ...f, cliente_id: nc.id }))
    notify?.('✅ Cliente creado y seleccionado')
  }

  const guardarEdicion = async () => {
    if (!editV) return
    const nuevaCant = parseInt(ef.cantidad) || 1
    const nuevoPrecio = parseFloat(ef.precio) || 0
    if (nuevaCant < 1) { notify?.('La cantidad debe ser al menos 1', 'error'); return }
    setGuardando(true)
    try {
      // Ajustar stock del producto por la diferencia de cantidad (si tiene producto real)
      const diff = nuevaCant - Number(editV.cantidad || 0)
      if (editV.producto_id && diff !== 0) {
        // diff > 0 = vendió más → descuenta ; diff < 0 = devolvió → suma
        if (diff > 0) await supabase.rpc('descontar_stock_producto', { p_producto_id: editV.producto_id, p_cantidad: diff })
        else await supabase.rpc('sumar_stock_producto', { p_producto_id: editV.producto_id, p_cantidad: -diff })
      }
      const upd = {
        cantidad: nuevaCant,
        precio_venta_real: nuevoPrecio,
        total: nuevoPrecio * nuevaCant,
        metodo_pago: ef.metodo || null,
        nota: ef.nota || null,
        cliente_id: ef.cliente_id || null,
        tipo_entrega: ef.tipo_entrega || null
      }
      if (ef.fecha) upd.created_at = new Date(ef.fecha + 'T12:00:00').toISOString()
      await supabase.from('ventas').update(upd).eq('id', editV.id)
      notify?.('✅ Venta actualizada')
      setEditV(null)
      await loadAll?.()
    } catch (e) {
      notify?.('Error al guardar: ' + e.message, 'error')
    }
    setGuardando(false)
  }

  // Pedidos web MIXTOS no abonados: la tienda cobró todo, le debe su parte al consignante
  const porAbonar = (pedidos || []).filter(p => p.es_mixto && !p.abonado_consignante)
  const totalPorAbonar = porAbonar.reduce((s, p) => s + Number(p.monto_consignante || 0), 0)

  const ahora = new Date()
  const inicioDia = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate())
  const inicioMes = new Date(ahora.getFullYear(), ahora.getMonth(), 1)

  const ventasFiltradas = (vents || []).filter(v => {
    if (periodo === 'todo') return true
    const f = new Date(v.created_at)
    return periodo === 'hoy' ? f >= inicioDia : f >= inicioMes
  })

  const totalVendido = ventasFiltradas.reduce((s, v) => s + Number(v.total || 0), 0)
  const unidades = ventasFiltradas.reduce((s, v) => s + Number(v.cantidad || 0), 0)
  const montoComision = totalVendido * (comision / 100)
  const miGanancia = totalVendido - montoComision

  // Stock actual (productos activos con cantidad > 0)
  const enStock = (prods || []).filter(p => Number(p.cantidad) > 0).length
  const unidadesStock = (prods || []).reduce((s, p) => s + Number(p.cantidad || 0), 0)

  const fmt = n => 'S/ ' + Number(n).toFixed(2)

  const Card = ({ label, valor, color, sub }) => (
    <div style={{ background: '#fff', borderRadius: 14, padding: 16, boxShadow: '0 1px 6px rgba(0,0,0,0.08)', flex: 1, minWidth: 130 }}>
      <p style={{ fontSize: 11, color: G.muted, margin: '0 0 4px', fontWeight: 600 }}>{label}</p>
      <p style={{ fontSize: 22, fontWeight: 800, color: color || G.text, margin: 0 }}>{valor}</p>
      {sub && <p style={{ fontSize: 10, color: G.muted, margin: '2px 0 0' }}>{sub}</p>}
    </div>
  )

  return (
    <div>
      <Hdr tit={tit} sec="💰 Mis ganancias" />
      <div style={{ padding: 14 }}>


        {/* Selector de periodo */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
          {[['hoy', 'Hoy'], ['mes', 'Este mes'], ['todo', 'Todo']].map(([k, l]) => (
            <button key={k} onClick={() => setPeriodo(k)}
              style={{ flex: 1, padding: 10, borderRadius: 10, border: 'none', cursor: 'pointer',
                background: periodo === k ? G.gold : '#fff', color: periodo === k ? '#fff' : G.text,
                fontSize: 13, fontWeight: 700, boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>{l}</button>
          ))}
        </div>

        {/* Tarjetas principales */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <Card label="Total vendido" valor={fmt(totalVendido)} color={G.gold} sub={unidades + ' unidad(es)'} />
          <Card label="Me toca cobrar" valor={fmt(miGanancia)} color={G.ok}
            sub={comision > 0 ? `(tienda se queda ${comision}%)` : 'sin comisión'} />
        </div>
        {comision > 0 && (
          <div style={{ marginBottom: 10 }}>
            <Card label={'Comisión tienda (' + comision + '%)'} valor={fmt(montoComision)} color={G.muted} />
          </div>
        )}

        {/* Por abonar: pedidos web mixtos donde la tienda cobró todo */}
        {totalPorAbonar > 0 && (
          <div style={{ background: '#FFF8E7', border: '1px solid #F5A623', borderRadius: 14, padding: 16, marginBottom: 14 }}>
            <p style={{ fontSize: 11, color: '#B45309', margin: '0 0 4px', fontWeight: 700 }}>⏳ La tienda te debe abonar</p>
            <p style={{ fontSize: 22, fontWeight: 800, color: '#B45309', margin: 0 }}>{fmt(totalPorAbonar)}</p>
            <p style={{ fontSize: 10, color: '#9a7520', margin: '2px 0 0' }}>{porAbonar.length} pedido(s) web donde se compró junto con ropa — la tienda cobró el total.</p>
          </div>
        )}

        {/* Resumen de stock */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
          <Card label="Productos en stock" valor={enStock} sub={unidadesStock + ' unidad(es) en total'} />
        </div>

        {/* Lista de ventas */}
        <h3 style={{ fontSize: 14, fontWeight: 700, color: G.text, margin: '0 0 8px' }}>
          Ventas ({ventasFiltradas.length})
        </h3>
        {ventasFiltradas.length === 0 && (
          <p style={{ fontSize: 13, color: G.muted, textAlign: 'center', padding: 20 }}>
            Aún no hay ventas en este periodo.
          </p>
        )}
        {ventasFiltradas.map(v => (
          <div key={v.id} onClick={() => abrirEdicion(v)}
            style={{ background: '#fff', borderRadius: 10, padding: 10, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10, border: '1px solid ' + G.border, cursor: 'pointer' }}>
            {v.productos?.foto_url && (
              <img src={v.productos.foto_url} alt="" style={{ width: 42, height: 42, borderRadius: 8, objectFit: 'cover', background: '#faf7f8' }} />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 12, fontWeight: 700, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {v.nombre_producto || v.productos?.nombre || 'Producto'}
              </p>
              <p style={{ fontSize: 11, color: G.text, margin: '1px 0 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {v.cantidad} und · {v.metodo_pago || 'Efectivo'}{v.clientes?.nombre ? ' · 👤 ' + v.clientes.nombre : ''}
              </p>
              <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>
                {new Date(v.created_at).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <p style={{ fontSize: 15, fontWeight: 800, color: G.gold, margin: 0 }}>{fmt(v.total)}</p>
              <p style={{ fontSize: 9, color: G.muted, margin: 0 }}>✏️ Editar</p>
            </div>
          </div>
        ))}
      </div>

      {/* Modal de edición de venta propia */}
      {editV && (
        <div onClick={() => !guardando && setEditV(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, padding: 18, width: '100%', maxWidth: 360 }}>
            <p style={{ margin: '0 0 2px', fontWeight: 800, fontSize: 16 }}>Editar mi venta</p>
            <p style={{ margin: '0 0 14px', fontSize: 11, color: G.muted }}>
              {new Date(editV.created_at).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' })}
            </p>

            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Cantidad</label>
            <input type="number" inputMode="numeric" value={ef.cantidad} onChange={e => setEf({ ...ef, cantidad: e.target.value })}
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 10 }} />

            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Precio de venta (c/u)</label>
            <input type="number" inputMode="decimal" value={ef.precio} onChange={e => setEf({ ...ef, precio: e.target.value })}
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 10 }} />

            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Cliente</label>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              <select value={ef.cliente_id} onChange={e => setEf({ ...ef, cliente_id: e.target.value })}
                style={{ flex: 1, padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', background: '#fff' }}>
                <option value="">— Sin cliente —</option>
                {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
              <button type="button" onClick={nuevoClienteRapido} style={{ padding: '0 14px', borderRadius: 9, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>+ Nuevo</button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Método de pago</label>
                <select value={ef.metodo} onChange={e => setEf({ ...ef, metodo: e.target.value })}
                  style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 10, background: '#fff' }}>
                  <option>Efectivo</option><option>Yape</option><option>Plin</option><option>Transferencia</option><option>Tarjeta</option><option>Por Pagar</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Entrega</label>
                <select value={ef.tipo_entrega} onChange={e => setEf({ ...ef, tipo_entrega: e.target.value })}
                  style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 10, background: '#fff' }}>
                  <option>Tienda</option><option>Delivery</option>
                </select>
              </div>
            </div>

            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Fecha de la venta</label>
            <input type="date" value={ef.fecha} onChange={e => setEf({ ...ef, fecha: e.target.value })}
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 10 }} />

            <label style={{ fontSize: 11, color: G.muted, fontWeight: 600 }}>Nota — opcional</label>
            <input value={ef.nota} onChange={e => setEf({ ...ef, nota: e.target.value })} placeholder="Ej: entregado el viernes"
              style={{ width: '100%', padding: 11, borderRadius: 9, border: '1px solid ' + G.border, fontSize: 14, boxSizing: 'border-box', marginBottom: 6 }} />

            <p style={{ fontSize: 13, color: G.text, margin: '8px 0 14px', textAlign: 'right' }}>
              Nuevo total: <strong style={{ color: G.gold }}>{fmt((parseFloat(ef.precio) || 0) * (parseInt(ef.cantidad) || 0))}</strong>
            </p>

            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setEditV(null)} disabled={guardando}
                style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid ' + G.border, background: '#fff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button onClick={guardarEdicion} disabled={guardando}
                style={{ flex: 1, padding: 12, borderRadius: 10, border: 'none', background: guardando ? '#ccc' : G.gold, color: '#fff', fontWeight: 700, cursor: guardando ? 'default' : 'pointer' }}>
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
