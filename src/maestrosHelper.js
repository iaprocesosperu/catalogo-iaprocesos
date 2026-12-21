// ═══════════════════════════════════════════════════════════════
// Categorías sin repetir (por empresa + línea): "Casaca", "casaca " y
// "Cásaca" son la misma. Antes de crear o renombrar se busca la existente.
// La base también lo impide (índice único), esto da el mensaje amable.
// ═══════════════════════════════════════════════════════════════
import { supabase } from './supabase'
import { normColor as normTexto } from './coloresHelper'

export { normTexto }

// Devuelve la categoría que ya tiene ese nombre en la línea (activa o no), o null.
export async function buscarCategoria(eid, lid, nombre, idPropio = null) {
  const { data } = await supabase.from('categorias').select('id,nombre,activo,tallas').eq('empresa_id', eid).eq('linea_id', lid)
  const igual = (data || []).filter((c) => c.id !== idPropio && normTexto(c.nombre) === normTexto(nombre))
  return igual.find((c) => c.activo !== false) || igual[0] || null
}

// Si existe: la reactiva si estaba eliminada y la devuelve ({ existia: true }).
export async function categoriaExistente(eid, lid, nombre) {
  const c = await buscarCategoria(eid, lid, nombre)
  if (!c) return null
  if (c.activo === false) await supabase.from('categorias').update({ activo: true }).eq('id', c.id)
  return { ...c, existia: true, reactivada: c.activo === false }
}

// Mensaje amable si la base rechazó un repetido (índice único)
export const esRepetido = (error) => !!error && (error.code === '23505' || /duplicate key|unique/i.test(error.message || ''))
