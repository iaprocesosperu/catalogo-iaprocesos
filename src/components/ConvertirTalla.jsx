// ═══════════════════════════════════════════════════════════════
// Convertidor de talla: la etiqueta dice "UK 8" o "EU 38" y la tienda
// trabaja con letras (XS…XXL). Se elige sistema + género + número y se
// usa la letra equivalente. La tabla es de cada tienda (equivalencias_talla)
// y se edita en Más → Equivalencias de talla.
// ═══════════════════════════════════════════════════════════════
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'

export const SISTEMAS_TALLA = ['UK', 'EU', 'US', 'KR', 'EDAD', 'CM']
export const GENEROS_TALLA = ['Mujer', 'Hombre', 'Niño', 'Niña']
// Niños: la etiqueta va por edad o estatura. Adultos: UK / EU / US / KR.
export const esInfantil = (g) => g === 'Niño' || g === 'Niña'
export const sistemasPara = (g) => esInfantil(g) ? ['EDAD', 'CM'] : ['UK', 'EU', 'US', 'KR', 'CM']
export const NOMBRE_SISTEMA = { EDAD: 'Edad', CM: 'Estatura cm' }
const nomSis = (s) => NOMBRE_SISTEMA[s] || s
// Género de la prenda → tabla del convertidor (Unisex usa la de Hombre)
export const generoConversor = (g) => (GENEROS_TALLA.includes(g) ? g : g === 'Unisex' ? 'Hombre' : g === 'Unisex infantil' ? 'Niño' : 'Mujer')

export async function cargarEquivalencias(eid) {
  const { data, error } = await supabase.from('equivalencias_talla').select('*')
    .eq('empresa_id', eid).eq('activo', true).order('orden').order('valor')
  return { data: data || [], error }
}

export default function ConvertirTalla({ eid, G, generoActual, onUsar }) {
  const [abierto, setAbierto] = useState(false)
  const [eqs, setEqs] = useState(null)
  const [sistema, setSistema] = useState('UK')
  const [genero, setGenero] = useState(generoConversor(generoActual))
  const [valor, setValor] = useState('')
  // Número que no está en la tabla: se escribe y se crea la equivalencia
  const [nuevo, setNuevo] = useState(false)
  const [nNum, setNNum] = useState('')
  const [nTalla, setNTalla] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => { if (generoActual && generoActual !== 'Sin Género') setGenero(generoConversor(generoActual)) }, [generoActual])
  // Si el sistema elegido no aplica al género (ej. UK para Niño), pasar al primero que sí
  useEffect(() => { if (!sistemasPara(genero).includes(sistema)) { setSistema(sistemasPara(genero)[0]); setValor('') } }, [genero, sistema])
  useEffect(() => {
    if (!abierto || eqs) return
    cargarEquivalencias(eid).then(({ data }) => setEqs(data))
  }, [abierto, eqs, eid])

  const valores = useMemo(() => {
    const vs = (eqs || []).filter((e) => e.sistema === sistema && e.genero === genero).map((e) => e.valor)
    return [...new Set(vs)].sort((a, b) => (parseFloat(a) - parseFloat(b)) || a.localeCompare(b))
  }, [eqs, sistema, genero])
  const resultado = (eqs || []).filter((e) => e.sistema === sistema && e.genero === genero && e.valor === valor).map((e) => e.talla)

  const crearEquivalencia = async () => {
    const v = nNum.trim(); const t = esInfantil(genero) ? nTalla.trim() : nTalla.trim().toUpperCase()
    if (!v || !t) return
    setGuardando(true); setMsg('')
    const { error } = await supabase.from('equivalencias_talla')
      .insert({ empresa_id: eid, sistema, genero, valor: v, talla: t, orden: parseInt(v) || 0 })
    setGuardando(false)
    if (error && error.code !== '23505') { setMsg('Error: ' + error.message); return }
    const { data } = await cargarEquivalencias(eid); setEqs(data)
    onUsar(t, { nueva: true })
    setNuevo(false); setNNum(''); setNTalla(''); setAbierto(false); setValor('')
  }

  const chip = (on) => ({
    padding: '6px 11px', borderRadius: 8, border: 'none', fontSize: 13, fontWeight: 700, cursor: 'pointer',
    background: on ? G.gold : G.goldSf, color: on ? '#fff' : G.goldDk,
  })

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)}
        style={{ padding: '5px 10px', borderRadius: 6, border: '1px dashed ' + G.gold, background: '#fff', color: G.goldDk || G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
        ↔ Convertir talla (UK / EU / US / KR / niños)
      </button>
    )
  }

  return (
    <div style={{ border: '1px solid ' + G.gold, borderRadius: 10, padding: 10, margin: '4px 0 8px', background: '#fffdf6' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <b style={{ fontSize: 12, color: G.goldDk || G.gold }}>↔ Convertir talla de la etiqueta</b>
        <button type="button" onClick={() => { setAbierto(false); setValor('') }} style={{ background: 'none', border: 'none', fontSize: 16, cursor: 'pointer', color: G.muted }}>✕</button>
      </div>
      {eqs === null ? <p style={{ fontSize: 12, color: G.muted, margin: 0 }}>Cargando…</p> : <>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: G.muted, minWidth: 56 }}>Para</span>
          {GENEROS_TALLA.map((g) => <button key={g} type="button" onClick={() => { setGenero(g); setValor('') }} style={chip(genero === g)}>{g}</button>)}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: G.muted, minWidth: 56 }}>Etiqueta</span>
          {sistemasPara(genero).map((s) => <button key={s} type="button" onClick={() => { setSistema(s); setValor('') }} style={chip(sistema === s)}>{nomSis(s)}</button>)}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: G.muted, minWidth: 56 }}>Número</span>
          {valores.length
            ? valores.map((v) => <button key={v} type="button" onClick={() => setValor(v)} style={chip(valor === v)}>{v}</button>)
            : <span style={{ fontSize: 12, color: G.muted }}>Sin datos para {nomSis(sistema)} {genero}.</span>}
          <button type="button" onClick={() => { setNuevo(!nuevo); setValor(''); setMsg('') }} style={chip(nuevo)}>＋ Otro</button>
        </div>
        {nuevo && (
          <div style={{ marginTop: 8, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>{nomSis(sistema)} {genero}</span>
            <input value={nNum} onChange={(e) => setNNum(e.target.value)} placeholder="Número (ej. 120)"
              style={{ width: 110, padding: '6px 8px', borderRadius: 6, border: '1px solid ' + G.border, fontSize: 13 }} />
            <span style={{ fontSize: 12 }}>=</span>
            <input value={nTalla} onChange={(e) => setNTalla(e.target.value)} placeholder={esInfantil(genero) ? 'Talla (ej. 14 años)' : 'Talla (ej. XXXXL)'}
              style={{ width: 120, padding: '6px 8px', borderRadius: 6, border: '1px solid ' + G.border, fontSize: 13 }} />
            <button type="button" onClick={crearEquivalencia} disabled={!nNum.trim() || !nTalla.trim() || guardando}
              style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: nNum.trim() && nTalla.trim() ? '#111' : '#ccc', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>
              {guardando ? 'Guardando…' : 'Aceptar'}
            </button>
            {msg && <span style={{ fontSize: 11, color: '#c00' }}>{msg}</span>}
          </div>
        )}
        {valor && (
          <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>{nomSis(sistema)} {valor} →</span>
            {resultado.length > 1 && <span style={{ fontSize: 11, color: G.muted }}>(elige una)</span>}
            {resultado.map((t) => (
              <button key={t} type="button" onClick={() => { onUsar(t); setAbierto(false); setValor('') }}
                style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>
                Usar {t}
              </button>
            ))}
          </div>
        )}
      </>}
    </div>
  )
}
