// ============================================================
//  clientesHelper.js — CAPA CENTRAL DE CLIENTES
//
//  Una sola puerta para crear clientes, para que SIEMPRE se grabe
//  el tercero_id del usuario logueado. Así el tercero (consignante)
//  tiene su propio catálogo de clientes: ve y crea solo los suyos;
//  la dueña ve todos.
//
//  Reglas:
//   • Si lo crea un tercero  → cliente.tercero_id = su tercero.
//   • Si lo crea la dueña    → cliente.tercero_id = null (lo ven todos).
//   • Código correlativo Cxxxx por empresa.
//   • Anti-duplicado por nombre dentro del mismo dueño.
// ============================================================

import { supabase } from './supabase'

// Genera el siguiente código C0001, C0002, ...
async function siguienteCodigo(eid) {
  const { data } = await supabase.from('clientes').select('codigo').eq('empresa_id', eid)
  const nums = (data || [])
    .map(c => parseInt(String(c.codigo || '').replace(/\D/g, '')))
    .filter(n => !isNaN(n))
  const n = nums.length ? Math.max(...nums) + 1 : 1
  return 'C' + String(n).padStart(4, '0')
}

// ────────────────────────────────────────────────────────────
//  crearCliente — ÚNICA puerta para crear un cliente
//  datos: { nombre, telefono? }   (telefono es opcional y puede omitirse)
//  ctx:   { eid, consign }        (consign = origen consignante o null)
//  Devuelve { ok, cliente?, yaExistia?, error? }
// ────────────────────────────────────────────────────────────
export async function crearCliente(datos, ctx) {
  const { eid, consign } = ctx
  const nombre = (datos.nombre || '').trim()
  if (!nombre) return { ok: false, error: 'Nombre vacío' }

  // tercero del usuario logueado
  let tercero_id = null
  if (consign) {
    tercero_id = consign.tercero_id || null
    if (!tercero_id) {
      const { data: t } = await supabase.from('terceros').select('id').eq('origen_id', consign.id).maybeSingle()
      tercero_id = t?.id || null
    }
  }

  // Anti-duplicado: mismo nombre dentro del mismo dueño (tercero o dueña)
  let qDup = supabase.from('clientes').select('id,nombre').eq('empresa_id', eid).eq('activo', true)
  qDup = tercero_id ? qDup.eq('tercero_id', tercero_id) : qDup.is('tercero_id', null)
  const { data: existentes } = await qDup
  const norm = nombre.toLowerCase()
  const existe = (existentes || []).find(c => (c.nombre || '').trim().toLowerCase() === norm)
  if (existe) return { ok: true, cliente: existe, yaExistia: true }

  const codigo = await siguienteCodigo(eid)
  const fila = {
    empresa_id: eid,
    codigo,
    nombre,
    tercero_id,
    ...(datos.telefono ? { telefono: datos.telefono } : {})
  }
  const { data: nc, error } = await supabase.from('clientes').insert(fila).select().single()
  if (error) return { ok: false, error: error.message }
  return { ok: true, cliente: nc, yaExistia: false }
}
