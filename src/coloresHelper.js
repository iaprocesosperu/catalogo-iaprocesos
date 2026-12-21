// ═══════════════════════════════════════════════════════════════
// Colores sin repetir: "Gris", "gris ", "GRIS" y "Grís" son el mismo color.
// Toda alta de color pasa por aquí: si ya existe (aunque esté desactivado)
// se reutiliza ese, nunca se crea otro.
// ═══════════════════════════════════════════════════════════════
import { supabase } from './supabase'

export const normColor = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .trim().replace(/\s+/g, ' ').toLowerCase()

// Devuelve { nombre, existia, error }. `nombre` es el nombre oficial a usar en la prenda.
export async function asegurarColor(eid, nombre, extra = {}) {
  const limpio = String(nombre || '').trim().replace(/\s+/g, ' ')
  if (!limpio) return { error: 'Escribe un color' }
  const { data, error } = await supabase.from('colores').select('id,nombre,activo').eq('empresa_id', eid)
  if (error) return { error: error.message }
  const iguales = (data || []).filter((c) => normColor(c.nombre) === normColor(limpio))
  const igual = iguales.find((c) => c.activo !== false) || iguales[0]
  if (igual) {
    if (igual.activo === false) await supabase.from('colores').update({ activo: true }).eq('id', igual.id)
    return { nombre: igual.nombre, existia: true }
  }
  const ins = await supabase.from('colores').insert({ empresa_id: eid, nombre: limpio, ...extra })
  if (ins.error) return { error: ins.error.message }
  return { nombre: limpio, existia: false }
}

// ¿Ya hay OTRO color con ese nombre? (para no renombrar uno encima de otro)
export async function colorDuplicado(eid, nombre, idPropio) {
  const { data } = await supabase.from('colores').select('id,nombre').eq('empresa_id', eid)
  return (data || []).find((c) => c.id !== idPropio && normColor(c.nombre) === normColor(nombre)) || null
}

// Sin preguntar: si el texto coincide con un color de la lista (ignorando
// mayúsculas, tildes y espacios) devuelve el nombre oficial; si no, el texto limpio.
export const colorOficial = (cols, nombre) => {
  const limpio = String(nombre || '').trim().replace(/\s+/g, ' ')
  if (!limpio) return limpio
  const igual = (cols || []).find((c) => normColor(c.nombre) === normColor(limpio))
  return igual ? igual.nombre : limpio
}
