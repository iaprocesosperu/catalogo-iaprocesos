// ============================================================
//  ventasHelper.js — CAPA CENTRAL DE VENTAS
//  La Casita del Ahorro / IANegocio
//
//  OBJETIVO: que TODA creación y edición de ventas pase por un
//  solo lugar, para que el total, el saldo pendiente (fiado),
//  el dueño (tercero) y el stock se calculen SIEMPRE igual.
//
//  Antes había 5 caminos distintos creando ventas y varios
//  editándolas, cada uno con su propia (y a veces errada) lógica.
//  Eso causaba: (a) saldo "Por Pagar" que no se recalculaba al
//  editar la cantidad, y (b) ventas rápidas de un tercero que no
//  aparecían en su propia pantalla. Centralizando, esos errores
//  quedan resueltos por diseño y no se repiten.
//
//  Reglas de dinero (una sola fuente de verdad):
//   • total = precio_venta_real * cantidad
//   • saldo_pendiente (lo que aún deben):
//       - método "Por Pagar"  → saldo = total (fiado completo)
//       - método "Varios"     → saldo = suma de las partes marcadas "Por Pagar"
//       - cualquier otro      → saldo = 0 (pagado)
//     Al EDITAR, el saldo SIEMPRE se recalcula contra el nuevo total.
// ============================================================

import { supabase } from './supabase'

// ── Medio de pago que representa deuda ──
export const MEDIO_FIADO = 'Por Pagar'

// ────────────────────────────────────────────────────────────
//  calcularSaldo — única fórmula de saldo pendiente
//  total  : total ya calculado de la venta (precio*cantidad)
//  metodo : metodo_pago ('Efectivo','Yape','Por Pagar','Varios',...)
//  pagos  : SOLO si metodo === 'Varios' → [{medio, monto}]
//  Devuelve { saldo, pagoDetalle }
// ────────────────────────────────────────────────────────────
export function calcularSaldo(total, metodo, pagos) {
  const t = Number(total) || 0
  if (metodo === 'Varios') {
    const lista = (pagos || [])
      .map(p => ({ medio: p.medio, monto: parseFloat(p.monto) || 0 }))
      .filter(p => p.monto > 0)
    const saldo = lista
      .filter(p => p.medio === MEDIO_FIADO)
      .reduce((s, p) => s + p.monto, 0)
    return { saldo: +saldo.toFixed(2), pagoDetalle: lista.length ? lista : null, suma: +lista.reduce((s, p) => s + p.monto, 0).toFixed(2) }
  }
  if (metodo === MEDIO_FIADO) return { saldo: t, pagoDetalle: null, suma: t }
  return { saldo: 0, pagoDetalle: null, suma: t }
}

// ────────────────────────────────────────────────────────────
//  estaDisponible — un producto se puede vender/comprar si tiene
//  stock, O si es "bajo pedido" (sin_stock = true), que nunca se agota.
//  Úsalo en TODA la UI en vez de "p.cantidad > 0".
// ────────────────────────────────────────────────────────────
export function estaDisponible(p) {
  if (!p) return false
  if (p.sin_stock) return true
  return Number(p.cantidad || 0) > 0
}

// Saldo que una venta aún debe (lectura). Retrocompatible con
// ventas viejas que no tienen saldo_pendiente guardado.
// BLINDAJE: el saldo nunca puede ser mayor que el total de la venta,
// ni negativo. Así, aunque un dato viejo quedara descuadrado (p.ej. un
// "por cobrar" de 220 en una venta cuyo total es 110), lo que se muestra
// y se cobra queda topado al total real. Evita el bug que viste en la
// venta 76 editada con una versión antigua.
export function saldoDeuda(v) {
  if (v == null) return 0
  const total = Number(v.total || 0)
  let s
  if (v.saldo_pendiente != null) s = Number(v.saldo_pendiente)
  else s = v.metodo_pago === MEDIO_FIADO ? total : 0
  if (!(s > 0)) return 0           // negativo o NaN → 0
  return Math.min(s, total)        // nunca más que el total
}

// ────────────────────────────────────────────────────────────
//  contexto del usuario logueado → de dónde sale el dueño (tercero)
//  consign: objeto origen consignante (o null si es la dueña)
//  Devuelve { origen_id, tercero_id } que toda venta/cliente debe
//  heredar cuando lo crea un tercero. Para la dueña, ambos null
//  (salvo que la pantalla fije un origen explícito).
// ────────────────────────────────────────────────────────────
export async function ctxDueno(consign) {
  if (!consign) return { origen_id: null, tercero_id: null, esTercero: false }
  // El tercero_id se deriva del origen consignante (terceros.origen_id = consign.id)
  let tercero_id = consign.tercero_id || null
  if (!tercero_id) {
    const { data: t } = await supabase.from('terceros')
      .select('id').eq('origen_id', consign.id).maybeSingle()
    tercero_id = t?.id || null
  }
  return { origen_id: consign.id, tercero_id, esTercero: true }
}

// ── stock: una sola función para descontar/devolver ──
async function ajustarStock(prod, cantidad, modo) {
  // modo: 'descontar' | 'sumar' ; cantidad siempre positiva
  if (!prod || !cantidad) return { ok: true }
  // Producto "bajo pedido": nunca mueve stock (se consigue a demanda)
  if (prod.sin_stock) return { ok: true }
  const signo = modo === 'descontar' ? 1 : -1
  if (prod.es_generico) {
    // Venta genérica/rápida: mueve el ORIGEN (lote), no el producto
    if (prod.origen_id) {
      const rpc = modo === 'descontar' ? 'descontar_origen_cantidad' : 'sumar_origen_cantidad'
      const { data: ok } = await supabase.rpc(rpc, { p_origen_id: prod.origen_id, p_cantidad: cantidad })
      if (ok === false) return { ok: false }
    }
    return { ok: true }
  }
  if (prod.equivalente_granel && prod.origen_id) {
    const { data: og } = await supabase.from('origenes').select('stock_granel').eq('id', prod.origen_id).single()
    if (og) await supabase.from('origenes').update({ stock_granel: (og.stock_granel || 0) - signo * (prod.equivalente_granel * cantidad) }).eq('id', prod.origen_id)
    return { ok: true }
  }
  if (prod.id) {
    const rpc = modo === 'descontar' ? 'descontar_stock_producto' : 'sumar_stock_producto'
    const { data: ok } = await supabase.rpc(rpc, { p_producto_id: prod.id, p_cantidad: cantidad })
    if (ok === false) return { ok: false }
  }
  return { ok: true }
}

// ────────────────────────────────────────────────────────────
//  registrarVenta — ÚNICA puerta para CREAR una venta
//
//  datos: {
//    producto_id, codigo_producto, nombre_producto,
//    precio_costo, precio_venta, precio_venta_real?, cantidad,
//    metodo_pago, pagos?(Varios), cliente_id?, tipo_entrega?,
//    estado?, nota?, foto_yape?, proveedor_id?, origen_id?,
//    es_generico?, equivalente_granel?, created_at?
//  }
//  ctx: { eid, consign }  (consign = origen consignante o null)
//  opts: { descontarStock = true }
//
//  Pone SIEMPRE: total correcto, saldo_pendiente correcto,
//  origen_id + tercero_id del usuario logueado (si es tercero).
//  Devuelve { ok, venta?, error? }
// ────────────────────────────────────────────────────────────
export async function registrarVenta(datos, ctx, opts = {}) {
  const { eid, consign } = ctx
  const descontar = opts.descontarStock !== false
  try {
    const cantidad = parseInt(datos.cantidad) || 0
    if (cantidad <= 0) return { ok: false, error: 'Cantidad inválida' }
    const precioReal = datos.precio_venta_real != null ? parseFloat(datos.precio_venta_real) : parseFloat(datos.precio_venta)
    if (isNaN(precioReal)) return { ok: false, error: 'Precio inválido' }
    const total = +(precioReal * cantidad).toFixed(2)

    // Saldo + validación de "Varios".
    // saldoForzado/pagoDetalleForzado: para casos como liquidar un carrito,
    // donde la deuda "Por Pagar" se reparte proporcional entre prendas y el
    // saldo ya viene calculado por la pantalla.
    let saldo, pagoDetalle, suma
    if (datos.saldoForzado != null) {
      saldo = +Number(datos.saldoForzado).toFixed(2)
      pagoDetalle = datos.pagoDetalleForzado || null
      suma = total
    } else {
      ({ saldo, pagoDetalle, suma } = calcularSaldo(total, datos.metodo_pago, datos.pagos))
      if (datos.metodo_pago === 'Varios' && Math.abs(suma - total) > 0.01) {
        return { ok: false, error: `La suma de pagos (S/${suma.toFixed(2)}) debe ser igual al total S/${total.toFixed(2)}` }
      }
    }

    // Dueño: hereda origen + tercero del usuario logueado si es tercero.
    // Si la pantalla ya fijó un origen (datos.origen_id), se respeta ese,
    // pero el tercero_id SIEMPRE se resuelve del contexto para no perderlo.
    const dueno = await ctxDueno(consign)
    const origen_id = datos.origen_id != null ? datos.origen_id : dueno.origen_id
    // Si el origen está marcado "Ya pagué todo al proveedor", la venta no deja costo por devolver
    let origenPagado = false
    if (origen_id) {
      try { const { data: og } = await supabase.from('origenes').select('pagado_proveedor').eq('id', origen_id).maybeSingle(); origenPagado = !!og?.pagado_proveedor } catch { origenPagado = false }
    }
    const tercero_id = dueno.tercero_id   // null si es la dueña

    // Stock primero (con candado atómico) para no registrar venta sin stock.
    // Si el producto es "bajo pedido" (sin_stock), ajustarStock no descuenta nada.
    if (descontar && datos.producto_id && !datos.sin_stock) {
      const prod = {
        id: datos.producto_id,
        es_generico: !!datos.es_generico,
        equivalente_granel: datos.equivalente_granel || null,
        origen_id: origen_id,
        sin_stock: !!datos.sin_stock
      }
      const r = await ajustarStock(prod, cantidad, 'descontar')
      if (!r.ok) return { ok: false, error: 'Sin stock suficiente. Actualiza y reintenta.' }
    }

    const fila = {
      empresa_id: eid,
      producto_id: datos.producto_id || null,
      cliente_id: datos.cliente_id || null,
      codigo_producto: datos.codigo_producto || null,
      nombre_producto: datos.nombre_producto || null,
      precio_costo: datos.precio_costo != null ? parseFloat(datos.precio_costo) : 0,
      precio_venta_original: datos.precio_venta != null ? parseFloat(datos.precio_venta) : precioReal,
      precio_venta_real: precioReal,
      cantidad,
      total,
      metodo_pago: datos.metodo_pago || null,
      pago_detalle: pagoDetalle,
      saldo_pendiente: saldo,
      tipo_entrega: datos.tipo_entrega || null,
      estado: datos.estado || 'entregado',
      costo_devuelto: !!datos.costo_devuelto || origenPagado,
      nota: datos.nota || null,
      foto_yape: datos.foto_yape || null,
      proveedor_id: datos.proveedor_id || null,
      origen_id: origen_id,
      tercero_id: tercero_id,
      ...(datos.created_at ? { created_at: datos.created_at } : {})
    }
    const { data, error } = await supabase.from('ventas').insert(fila).select().single()
    if (error) return { ok: false, error: error.message }
    return { ok: true, venta: data }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

// ────────────────────────────────────────────────────────────
//  editarVenta — ÚNICA puerta para EDITAR una venta
//
//  ventaOrig: la fila actual (para saber la cantidad previa y ajustar stock)
//  cambios: {
//    cantidad, precio_venta_real, precio_costo?, metodo_pago, pagos?,
//    cliente_id?, tipo_entrega?, nota?, costo_devuelto?, fecha?,
//    origen_id?(solo genéricas)
//  }
//  ctx: { eid, consign }
//  opts: { ajustarStock = true, prodParaStock?, extra? }
//    - ajustarStock:false → no mueve stock (la pantalla ya lo manejó)
//    - extra: campos adicionales para el mismo update (p.ej. producto_id,
//      codigo_producto, nombre_producto al reasignar una venta rápida)
//
//  SIEMPRE recalcula total Y saldo_pendiente contra el nuevo total.
//  Ajusta el stock por la diferencia de cantidad.
//  Devuelve { ok, error? }
// ────────────────────────────────────────────────────────────
export async function editarVenta(ventaOrig, cambios, ctx, opts = {}) {
  const ajusta = opts.ajustarStock !== false
  try {
    if (!ventaOrig) return { ok: false, error: 'Venta no encontrada' }
    const nuevaCant = parseInt(cambios.cantidad) || 0
    const nuevoPV = parseFloat(cambios.precio_venta_real)
    if (nuevaCant <= 0) return { ok: false, error: 'Cantidad inválida' }
    if (isNaN(nuevoPV)) return { ok: false, error: 'Precio inválido' }
    const total = +(nuevoPV * nuevaCant).toFixed(2)

    // Saldo SIEMPRE recalculado contra el nuevo total (esto arregla el bug
    // de que al bajar la cantidad el "Por Pagar" se quedaba con el monto viejo)
    const { saldo, pagoDetalle, suma } = calcularSaldo(total, cambios.metodo_pago, cambios.pagos)
    if (cambios.metodo_pago === 'Varios' && Math.abs(suma - total) > 0.01) {
      return { ok: false, error: `La suma de pagos (S/${suma.toFixed(2)}) debe ser igual al total S/${total.toFixed(2)}` }
    }

    // Ajuste de stock por diferencia de cantidad
    if (ajusta && opts.prodParaStock) {
      const diff = nuevaCant - Number(ventaOrig.cantidad || 0)
      if (diff !== 0) {
        const r = await ajustarStock(opts.prodParaStock, Math.abs(diff), diff > 0 ? 'descontar' : 'sumar')
        if (!r.ok) return { ok: false, error: 'Sin stock suficiente para el aumento. Revisa y reintenta.' }
      }
    }

    const upd = {
      cantidad: nuevaCant,
      precio_venta_real: nuevoPV,
      total,
      metodo_pago: cambios.metodo_pago || null,
      pago_detalle: pagoDetalle,
      saldo_pendiente: saldo,
      cliente_id: cambios.cliente_id || null,
      tipo_entrega: cambios.tipo_entrega || null,
      nota: cambios.nota || null,
      ...(cambios.precio_costo !== undefined && cambios.precio_costo !== '' ? { precio_costo: parseFloat(cambios.precio_costo) } : {}),
      ...(cambios.costo_devuelto !== undefined ? { costo_devuelto: !!cambios.costo_devuelto } : {}),
      ...(cambios.origen_id !== undefined ? { origen_id: cambios.origen_id } : {}),
      ...(cambios.fecha ? { created_at: new Date(cambios.fecha + 'T12:00:00').toISOString() } : {}),
      ...(opts.extra && typeof opts.extra === 'object' ? opts.extra : {})
    }
    const { error } = await supabase.from('ventas').update(upd).eq('id', ventaOrig.id)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

// ────────────────────────────────────────────────────────────
//  CÓDIGOS AUTOMÁTICOS SIN REPETIR
//  La base entrega el número (función reservar_codigo, con candado):
//  cada pantalla recibe uno distinto aunque dos personas registren a la vez.
//  - Reutiliza primero los que alguien soltó sin guardar (aunque quede desordenado)
//  - Nunca entrega un código que ya tenga prenda o venta
//  - Reserva sin usar por más de N horas (empresas.codigo_reserva_horas, 2 por defecto) se libera sola
// ────────────────────────────────────────────────────────────
export const nuevaSesionCodigo = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

// Plan B (solo si la base no responde): mayor código + 1, leyendo TODAS las prendas por páginas
async function maximoCodigoLocal(eid) {
  let max = 0, desde = 0
  for (;;) {
    const { data, error } = await supabase.from('productos').select('codigo').eq('empresa_id', eid).range(desde, desde + 999)
    if (error || !data?.length) break
    data.forEach(p => { const n = /^\d+$/.test(p.codigo || '') ? parseInt(p.codigo, 10) : NaN; if (!isNaN(n) && n > max) max = n })
    if (data.length < 1000) break
    desde += 1000
  }
  return max
}
const fmtCodigo = (n) => (n < 1000 ? String(n).padStart(3, '0') : String(n))

// Reserva un código para esta pantalla. Devuelve { codigo, reservado }
export async function reservarCodigo(eid, sesion) {
  const { data, error } = await supabase.rpc('reservar_codigo', { p_empresa: eid, p_sesion: sesion })
  if (!error && data) return { codigo: String(data), reservado: true }
  return { codigo: fmtCodigo((await maximoCodigoLocal(eid)) + 1), reservado: false }
}

// Suelta el código si se salió sin guardar (la base solo lo suelta si es de esta pantalla y no tiene prenda)
export async function liberarCodigo(eid, codigo, sesion) {
  if (!codigo || !sesion) return
  try { await supabase.rpc('liberar_codigo', { p_empresa: eid, p_codigo: String(codigo), p_sesion: sesion }) } catch (e) { /* si falla, vence solo */ }
}

// Próximo código para uso inmediato (venta rápida, dividir, reintentos): también reservado
export async function siguienteCodigo(eid) {
  return (await reservarCodigo(eid, nuevaSesionCodigo())).codigo
}

// ────────────────────────────────────────────────────────────
//  crearProductoConCodigoUnico — inserta un producto con código
//  automático. Si choca el UNIQUE (empresa_id, codigo) porque otra
//  persona creó una prenda al mismo tiempo (carga masiva), reintenta
//  con el siguiente número en vez de fallar (hasta 6 intentos).
//  filaBase: columnas del producto (sin código o con uno tentativo)
//  Devuelve { data, error } igual que supabase (data = fila creada).
// ────────────────────────────────────────────────────────────
export async function crearProductoConCodigoUnico(filaBase, eid) {
  let codigo = filaBase.codigo || await siguienteCodigo(eid)
  let ultimoError = null
  for (let intento = 0; intento < 6; intento++) {
    const { data, error } = await supabase.from('productos')
      .insert({ ...filaBase, empresa_id: eid, codigo }).select().single()
    if (!error) return { data, error: null }
    ultimoError = error
    const esDuplicado = error.code === '23505' || /duplicate|unique/i.test(error.message || '')
    if (!esDuplicado) break
    // Otro tomó ese número: se pide uno nuevo reservado (nunca repetido)
    codigo = await siguienteCodigo(eid)
  }
  return { data: null, error: ultimoError }
}

// ── Cobrar el saldo pendiente (deja saldo en 0) ──
export async function cobrarSaldo(venta, metodo) {
  const upd = { saldo_pendiente: 0 }
  if (venta.metodo_pago === MEDIO_FIADO) {
    upd.metodo_pago = metodo
  } else if (Array.isArray(venta.pago_detalle)) {
    upd.pago_detalle = venta.pago_detalle.map(p => p.medio === MEDIO_FIADO ? { ...p, medio: metodo } : p)
  }
  const { error } = await supabase.from('ventas').update(upd).eq('id', venta.id)
  return { ok: !error, error: error?.message }
}
