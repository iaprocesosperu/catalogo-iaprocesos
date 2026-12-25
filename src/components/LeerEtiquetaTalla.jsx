// ═══════════════════════════════════════════════════════════════
// 📷 Leer etiqueta de talla: se toma foto a la etiqueta, se lee el texto
// (OCR) y se dan sugerencias de talla (con la tabla de equivalencias de la
// tienda), de marca y de género. No guarda nada: solo sugiere; la persona
// toca la sugerencia que quiere usar.
// ═══════════════════════════════════════════════════════════════
import { useRef, useState } from 'react'
import { comprimirImagen } from '../supabase'
import { cargarEquivalencias, NOMBRE_SISTEMA } from './ConvertirTalla'

const MARCAS_COMUNES = ['Zara', 'H&M', 'Nike', 'Adidas', 'Primark', 'GAP', 'Old Navy', 'Mango', 'Bershka', 'Pull&Bear', 'Stradivarius',
  'Uniqlo', 'Shein', 'Forever 21', 'Tommy Hilfiger', 'Calvin Klein', "Levi's", 'Under Armour', 'Puma', 'Reebok', 'Champion', 'Hurley',
  'M&S Collection', 'Next', 'George', 'F&F', 'TU', 'Denim Co', 'ASOS', 'Esprit', 'Benetton', 'Lacoste', 'Head', 'Fila', 'New Balance',
  'Converse', 'Vans', 'Topshop', 'River Island', 'New Look', 'Dorothy Perkins', 'Atmosphere', 'Cedarwood State', 'Hummel', 'Marie Claire',
  'Sybilla', 'Basement', 'Michelle Belau', 'Ralph Lauren', 'Guess', 'Massimo Dutti', 'Lefties', 'Oysho', 'Desigual', 'Columbia', 'The North Face']

const LETRAS = ['XXXXL', 'XXXL', 'XXL', 'XL', 'XXS', 'XS', 'S', 'M', 'L']

function blobToBase64(b) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b) })
}

const norm = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()

// Lee el texto de la etiqueta y saca: tallas por sistema, letras, género y marca
export function analizarEtiqueta(texto, marcasTienda) {
  const T = ' ' + norm(texto).replace(/\s+/g, ' ') + ' '
  const det = [] // { sistema, valor }
  const push = (sistema, valor) => { if (valor && !det.some(d => d.sistema === sistema && d.valor === valor)) det.push({ sistema, valor }) }
  let m
  const reUK = /\bUK\s*[:.-]?\s*(\d{1,2})\b/g; while ((m = reUK.exec(T))) push('UK', m[1])
  const reEU = /\b(?:EUR|EU|EUROPE)\s*[:.-]?\s*(\d{2})\b/g; while ((m = reEU.exec(T))) push('EU', m[1])
  const reUS = /\bUSA?\s*[:.-]?\s*(\d{1,2}|XXS|XS|S|M|L|XL|XXL)\b/g; while ((m = reUS.exec(T))) push('US', m[1])
  const reEdad = /\b(\d{1,2})\s*[/-]\s*(\d{1,2})\s*(?:Y|YRS|YEARS|ANOS|A)?\b/g
  while ((m = reEdad.exec(T))) { const a = +m[1], b = +m[2]; if (b === a + 1 && a <= 15) push('EDAD', `${a}/${b}`) }
  const reAnos = /\b(\d{1,2})\s*(?:Y|YRS|YEARS|ANOS)\b/g; while ((m = reAnos.exec(T))) push('EDAD', m[1])
  const reCmChino = /\b(1[4-9]\d)\s*\/\s*\d{2,3}\s*[A-Z]?\b/g; while ((m = reCmChino.exec(T))) push('CM', m[1])
  const reCm = /\b(?:CM\s*(\d{2,3})|(\d{2,3})\s*CM)\b/g; while ((m = reCm.exec(T))) { const v = m[1] || m[2]; if (+v >= 50) push('CM', v) }
  // número de 3 cifras suelto: 80–125 suele ser coreano (pecho); 140–195, estatura
  const reNum = /(?:^|\s)(\d{2,3})(?=\s)/g
  while ((m = reNum.exec(T))) {
    const n = +m[1]
    if (n >= 80 && n <= 125 && !det.some(d => d.valor === m[1])) push('KR', m[1])
    if (n >= 140 && n <= 195 && !det.some(d => d.valor === m[1])) push('CM', m[1])
  }
  // letras sueltas (S, M, L…) — solo como palabra aislada
  const letras = LETRAS.filter(l => new RegExp(`(?:^|[\\s/:(])${l}(?=[\\s/:)])`).test(T) && !new RegExp(`\\bUS\\s*[:.-]?\\s*${l}\\b`).test(T))
  // género
  let genero = ''
  if (/\bBOYS?\b|\bNINO\b/.test(T)) genero = 'Niño'
  else if (/\bGIRLS?\b|\bNINA\b/.test(T)) genero = 'Niña'
  else if (/\b(MEN|MAN|HOMBRE|HOMME|UOMO|HERREN)\b/.test(T) && !/\bWOMEN\b/.test(T)) genero = 'Hombre'
  else if (/\b(WOMEN|WOMAN|LADIES|MUJER|FEMME|DONNA|DAMEN)\b/.test(T)) genero = 'Mujer'
  const infantil = genero === 'Niño' || genero === 'Niña' || /\bKIDS?\b|\bBABY\b|\bJUNIOR\b|\bYEARS\b|\bANOS\b/.test(T)
  // marca: primero las que ya usa la tienda, luego las comunes
  const todas = [...new Set([...(marcasTienda || []), ...MARCAS_COMUNES])]
  const sinSimbolos = (x) => norm(x).replace(/[^A-Z0-9]/g, '')
  const Tplano = sinSimbolos(T)
  const marca = todas.find(mk => { const k = sinSimbolos(mk); return k.length >= 3 ? Tplano.includes(k) : new RegExp(`\\b${norm(mk).replace(/[^A-Z0-9 ]/g, '.?')}\\b`).test(T) }) || ''
  return { det, letras, genero, infantil, marca }
}

export default function LeerEtiquetaTalla({ eid, G, generoActual, marcasTienda, onTalla, onMarca, onGenero }) {
  const inp = useRef(null)
  const [leyendo, setLeyendo] = useState(false)
  const [res, setRes] = useState(null) // { texto, sugerencias:[], marca, genero }
  const [err, setErr] = useState('')

  const leer = async (file) => {
    if (!file) return
    setLeyendo(true); setErr(''); setRes(null)
    try {
      const comp = await comprimirImagen(file, 1200)
      const b64 = await blobToBase64(comp)
      const fd = new FormData()
      fd.append('base64Image', 'data:image/jpeg;base64,' + b64); fd.append('OCREngine', '2'); fd.append('scale', 'true'); fd.append('isTable', 'false')
      const r = await fetch('https://api.ocr.space/parse/image', { method: 'POST', headers: { apikey: 'K85837551988957' }, body: fd })
      const d = await r.json()
      const texto = (d?.ParsedResults?.[0]?.ParsedText || '').trim()
      if (!texto) { setErr('No se pudo leer la etiqueta. Toma la foto más cerca y con buena luz.'); setLeyendo(false); return }
      const a = analizarEtiqueta(texto, marcasTienda)
      const { data: eqs } = await cargarEquivalencias(eid)
      // Géneros a probar: el que dice la etiqueta, si no el elegido, si no ambos (o niños)
      const gElegido = generoActual === 'Unisex' ? 'Hombre' : generoActual === 'Unisex infantil' ? 'Niño' : generoActual
      const generos = a.genero ? [a.genero]
        : (gElegido && gElegido !== 'Sin Género') ? [gElegido]
        : a.infantil ? ['Niño', 'Niña'] : ['Mujer', 'Hombre']
      const sug = []
      for (const dt of a.det) {
        for (const g of generos) {
          const tallas = (eqs || []).filter(e => e.sistema === dt.sistema && e.genero === g && e.valor === dt.valor).map(e => e.talla)
          tallas.forEach(t => { if (!sug.some(s => s.talla === t && s.desde === `${NOMBRE_SISTEMA[dt.sistema] || dt.sistema} ${dt.valor}`)) sug.push({ talla: t, desde: `${NOMBRE_SISTEMA[dt.sistema] || dt.sistema} ${dt.valor}`, genero: g }) })
        }
      }
      a.letras.forEach(l => { if (!sug.some(s => s.talla === l)) sug.push({ talla: l, desde: 'la etiqueta dice ' + l, genero: '' }) })
      setRes({ texto, sugerencias: sug, marca: a.marca, genero: a.genero, det: a.det })
    } catch (e) { setErr('Error leyendo la etiqueta: ' + (e.message || e)) }
    setLeyendo(false)
  }

  const btn = { padding: '5px 10px', borderRadius: 6, border: '1px dashed ' + G.gold, background: '#fff', color: G.goldDk || G.gold, fontSize: 12, fontWeight: 700, cursor: 'pointer' }
  const sugBtn = { padding: '7px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' }

  return (
    <>
      <input ref={inp} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; leer(f) }} />
      <button type="button" onClick={() => inp.current?.click()} disabled={leyendo} style={btn}>
        {leyendo ? '⏳ Leyendo etiqueta…' : '📷 Leer etiqueta'}
      </button>
      {(res || err) && (
        <div style={{ border: '1px solid ' + G.gold, borderRadius: 10, padding: 10, margin: '6px 0 8px', background: '#fffdf6', width: '100%', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <b style={{ fontSize: 12, color: G.goldDk || G.gold }}>📷 Sugerencias de la etiqueta</b>
            <button type="button" onClick={() => { setRes(null); setErr('') }} style={{ background: 'none', border: 'none', fontSize: 16, cursor: 'pointer', color: G.muted }}>✕</button>
          </div>
          {err && <p style={{ fontSize: 12, color: '#c00', margin: 0 }}>{err}</p>}
          {res && <>
            {res.sugerencias.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {res.sugerencias.map((s, i) => (
                  <button key={i} type="button" style={sugBtn} onClick={() => { onTalla(s.talla); if (s.genero && onGenero && !generoActual) onGenero(s.genero) }}>
                    Usar {s.talla} <span style={{ fontWeight: 400, fontSize: 11, opacity: .8 }}>· {s.desde}{s.genero ? ' ' + s.genero : ''}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: 12, color: G.muted, margin: '0 0 6px' }}>
                No encontré una talla conocida{res.det.length ? ` (leí: ${res.det.map(d => (NOMBRE_SISTEMA[d.sistema] || d.sistema) + ' ' + d.valor).join(', ')}, pero no está en la tabla — usa ↔ Convertir → ＋ Otro)` : ''}.
              </p>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {res.marca && onMarca && <button type="button" onClick={() => onMarca(res.marca)} style={{ ...sugBtn, background: G.gold }}>Marca: {res.marca}</button>}
              {res.genero && onGenero && res.genero !== generoActual && <button type="button" onClick={() => onGenero(res.genero)} style={{ ...sugBtn, background: G.gold }}>Género: {res.genero}</button>}
            </div>
            <p style={{ fontSize: 10, color: G.muted, margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>Texto leído: {res.texto.slice(0, 160)}</p>
          </>}
        </div>
      )}
    </>
  )
}
