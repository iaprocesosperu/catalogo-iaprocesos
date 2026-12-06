import { useState } from 'react'
import { supabase } from '../supabase'
import { G } from '../constants'
import { Hdr } from '../components/index'

// Pantalla "Mis ganancias" — solo para consignantes.
// Las ventas ya vienen filtradas por su origen desde App.loadAll.
export default function GananciasScreen(P) {
  const { vents, consign, prods, tit, notify } = P
  const comision = Number(consign?.porcentaje_comision || 0) // % que se queda la tienda
  const [periodo, setPeriodo] = useState('todo') // 'hoy' | 'mes' | 'todo'

  // WhatsApp de la consignante (a donde van las consultas de sus productos en la web)
  const [wa, setWa] = useState(consign?.whatsapp || '')
  const [savingWa, setSavingWa] = useState(false)
  const guardarWa = async () => {
    setSavingWa(true)
    const { error } = await supabase.from('origenes').update({ whatsapp: wa.trim() || null }).eq('id', consign.id)
    setSavingWa(false)
    if (error) notify?.('No se pudo guardar', 'error')
    else { notify?.('WhatsApp guardado ✓', 'ok'); if (consign) consign.whatsapp = wa.trim() }
  }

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

        {/* Mi WhatsApp — a donde llegan las consultas de mis productos en la web */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 16, boxShadow: '0 1px 6px rgba(0,0,0,0.08)', marginBottom: 14, borderLeft: '4px solid #25D366' }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: G.text, margin: '0 0 4px' }}>📲 Mi WhatsApp</p>
          <p style={{ fontSize: 11, color: G.muted, margin: '0 0 10px' }}>Las consultas de tus productos en la web llegarán a este número.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={wa} onChange={e => setWa(e.target.value)} type="tel" placeholder="Ej: 900244459"
              style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: '1px solid ' + G.border, fontSize: 15, fontWeight: 600 }} />
            <button onClick={guardarWa} disabled={savingWa}
              style={{ padding: '10px 18px', borderRadius: 10, border: 'none', background: '#25D366', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', opacity: savingWa ? 0.6 : 1 }}>
              {savingWa ? '...' : 'Guardar'}
            </button>
          </div>
        </div>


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
          <div key={v.id} style={{ background: '#fff', borderRadius: 10, padding: 10, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10, border: '1px solid ' + G.border }}>
            {v.productos?.foto_url && (
              <img src={v.productos.foto_url} alt="" style={{ width: 42, height: 42, borderRadius: 8, objectFit: 'cover', background: '#faf7f8' }} />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 12, fontWeight: 600, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {v.cantidad} und · {v.metodo_pago || 'Efectivo'}
              </p>
              <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>
                {new Date(v.created_at).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
            <p style={{ fontSize: 15, fontWeight: 800, color: G.gold, margin: 0 }}>{fmt(v.total)}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
