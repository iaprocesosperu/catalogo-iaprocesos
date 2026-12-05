import { useState, useEffect } from 'react'
import { supabase } from '../supabase'
import { G } from '../constants'

// Panel de estadísticas de la web pública (visitas, productos más vistos, intención de compra)
export default function EstadisticasWeb({ emp, notify }) {
  const eid = emp?.id
  const [loading, setLoading] = useState(true)
  const [resumen, setResumen] = useState(null)       // visitas hoy/semana/mes/total/únicos
  const [porDia, setPorDia] = useState([])           // [{dia, visitas, unicos}]
  const [topVer, setTopVer] = useState([])           // más vistos
  const [topAgregar, setTopAgregar] = useState([])   // más agregados
  const [topConsultar, setTopConsultar] = useState([]) // más consultados
  const [prodMap, setProdMap] = useState({})         // id -> {codigo, nombre, foto_url}

  useEffect(() => { if (eid) cargar() }, [eid])

  const cargar = async () => {
    setLoading(true)
    try {
      const [r1, r2, rVer, rAgr, rCon] = await Promise.all([
        supabase.rpc('stats_visitas', { p_empresa: eid }),
        supabase.rpc('stats_visitas_dia', { p_empresa: eid, p_dias: 30 }),
        supabase.rpc('stats_top_productos', { p_empresa: eid, p_tipo: 'ver', p_limit: 10 }),
        supabase.rpc('stats_top_productos', { p_empresa: eid, p_tipo: 'agregar', p_limit: 10 }),
        supabase.rpc('stats_top_productos', { p_empresa: eid, p_tipo: 'consultar', p_limit: 10 }),
      ])
      setResumen(r1.data || null)
      setPorDia(r2.data || [])
      setTopVer(rVer.data || [])
      setTopAgregar(rAgr.data || [])
      setTopConsultar(rCon.data || [])

      // traer nombre/código/foto de los productos que aparecen en los tops
      const ids = [...new Set([...(rVer.data || []), ...(rAgr.data || []), ...(rCon.data || [])].map(x => x.producto_id).filter(Boolean))]
      if (ids.length) {
        const { data: prods } = await supabase.from('productos').select('id,codigo,nombre,foto_url').in('id', ids)
        const map = {}; (prods || []).forEach(p => { map[p.id] = p }); setProdMap(map)
      }
    } catch (e) { notify?.('Error cargando estadísticas', 'error') }
    setLoading(false)
  }

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: G.muted }}>⏳ Cargando estadísticas…</div>

  const maxVis = Math.max(1, ...porDia.map(d => Number(d.visitas)))
  const Tarjeta = ({ icono, label, valor, sub }) => (
    <div style={{ flex: '1 1 120px', background: '#fff', border: '1px solid ' + G.border, borderRadius: 14, padding: 14, textAlign: 'center' }}>
      <div style={{ fontSize: 22 }}>{icono}</div>
      <div style={{ fontSize: 26, fontWeight: 900, color: G.gold, lineHeight: 1.1 }}>{valor ?? 0}</div>
      <div style={{ fontSize: 11, fontWeight: 700, color: G.text }}>{label}</div>
      {sub != null && <div style={{ fontSize: 10, color: G.muted }}>{sub}</div>}
    </div>
  )

  const ListaTop = ({ titulo, icono, data, campo }) => (
    <div style={{ background: '#fff', border: '1px solid ' + G.border, borderRadius: 14, padding: 14, marginBottom: 14 }}>
      <p style={{ fontSize: 13, fontWeight: 800, margin: '0 0 10px', color: G.text }}>{icono} {titulo}</p>
      {!data.length ? <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Aún no hay datos.</p> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data.map((row, i) => {
            const p = prodMap[row.producto_id] || {}
            return (
              <div key={row.producto_id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 900, color: G.muted, width: 20 }}>{i + 1}</span>
                {p.foto_url ? <img src={p.foto_url} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 8 }} />
                  : <div style={{ width: 40, height: 40, background: G.goldLt, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>📦</div>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 12, fontWeight: 700, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.nombre || 'Producto'}</p>
                  <p style={{ fontSize: 10, color: G.muted, margin: 0 }}>#{p.codigo || row.producto_id}</p>
                </div>
                <span style={{ fontSize: 13, fontWeight: 900, color: G.gold }}>{row[campo || 'n']}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Datos de tu catálogo web público.</p>
        <button onClick={cargar} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid ' + G.gold, background: '#fff', color: G.goldDk, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>🔄 Actualizar</button>
      </div>

      {/* Tarjetas de visitas */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <Tarjeta icono="👁️" label="Hoy" valor={resumen?.hoy} sub={`${resumen?.unicos_hoy ?? 0} únicos`} />
        <Tarjeta icono="📅" label="7 días" valor={resumen?.semana} />
        <Tarjeta icono="🗓️" label="30 días" valor={resumen?.mes} sub={`${resumen?.unicos_mes ?? 0} únicos`} />
        <Tarjeta icono="∑" label="Total" valor={resumen?.total} />
      </div>

      {/* Gráfico de visitas por día (barras simples) */}
      <div style={{ background: '#fff', border: '1px solid ' + G.border, borderRadius: 14, padding: 14, marginBottom: 14 }}>
        <p style={{ fontSize: 13, fontWeight: 800, margin: '0 0 12px', color: G.text }}>📈 Visitas por día (últimos 30)</p>
        {!porDia.length ? <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Aún no hay visitas registradas.</p> : (
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 120, overflowX: 'auto' }}>
            {porDia.map(d => (
              <div key={d.dia} title={`${d.dia}: ${d.visitas} visitas (${d.unicos} únicos)`} style={{ flex: '1 0 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                <div style={{ width: '100%', minWidth: 6, height: Math.round((Number(d.visitas) / maxVis) * 100) + '%', background: G.gold, borderRadius: '3px 3px 0 0' }} />
                <span style={{ fontSize: 8, color: G.muted, writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap' }}>{String(d.dia).slice(5)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tops */}
      <ListaTop titulo="Productos más vistos" icono="🔥" data={topVer} />
      <ListaTop titulo="Más agregados al carrito" icono="🛒" data={topAgregar} />
      <ListaTop titulo="Más consultados por WhatsApp" icono="💬" data={topConsultar} />
    </div>
  )
}
