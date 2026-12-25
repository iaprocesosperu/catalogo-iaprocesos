// Imagen con zoom de dos dedos (pellizcar), arrastre cuando está ampliada
// y doble toque para ampliar / volver. Solo afecta a esta imagen.
import { useEffect, useRef, useState } from 'react'

export default function ZoomImg({ src, style, onTap }) {
  const [t, setT] = useState({ s: 1, x: 0, y: 0 })
  const g = useRef({})
  const movio = useRef(false)
  const ultimoToque = useRef(0)

  useEffect(() => { setT({ s: 1, x: 0, y: 0 }) }, [src])

  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

  const onTouchStart = (e) => {
    movio.current = false
    if (e.touches.length === 2) {
      g.current = { modo: 'pinch', d0: dist(e.touches[0], e.touches[1]), s0: t.s, x0: t.x, y0: t.y }
    } else if (e.touches.length === 1) {
      g.current = { modo: 'pan', px: e.touches[0].clientX, py: e.touches[0].clientY, x0: t.x, y0: t.y }
    }
  }
  const onTouchMove = (e) => {
    const c = g.current
    if (c.modo === 'pinch' && e.touches.length === 2) {
      movio.current = true
      const s = Math.min(5, Math.max(1, c.s0 * dist(e.touches[0], e.touches[1]) / c.d0))
      setT({ s, x: s === 1 ? 0 : c.x0, y: s === 1 ? 0 : c.y0 })
    } else if (c.modo === 'pan' && e.touches.length === 1 && t.s > 1) {
      movio.current = true
      setT({ s: t.s, x: c.x0 + e.touches[0].clientX - c.px, y: c.y0 + e.touches[0].clientY - c.py })
    }
  }
  const onTouchEnd = (e) => {
    if (e.touches.length === 0) {
      g.current = {}
      if (t.s <= 1.02) setT({ s: 1, x: 0, y: 0 })
    }
  }
  // Escritorio: rueda del mouse para ampliar y arrastrar con el mouse cuando está ampliada
  const onWheel = (e) => {
    const s = Math.min(5, Math.max(1, t.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    setT(s === 1 ? { s: 1, x: 0, y: 0 } : { s, x: t.x, y: t.y })
  }
  const onMouseDown = (e) => {
    if (t.s <= 1) return
    e.preventDefault()
    g.current = { modo: 'mouse', px: e.clientX, py: e.clientY, x0: t.x, y0: t.y }
  }
  const onMouseMove = (e) => {
    const c = g.current
    if (c.modo !== 'mouse') return
    if (Math.abs(e.clientX - c.px) + Math.abs(e.clientY - c.py) > 3) movio.current = true
    setT({ s: t.s, x: c.x0 + e.clientX - c.px, y: c.y0 + e.clientY - c.py })
  }
  const onMouseUp = () => { if (g.current.modo === 'mouse') g.current = {} }
  const onClick = (e) => {
    e.stopPropagation()
    if (movio.current) { movio.current = false; return }
    const ahora = Date.now()
    if (ahora - ultimoToque.current < 300) {
      ultimoToque.current = 0
      clearTimeout(g.current.tap)
      setT(t.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 })
      return
    }
    ultimoToque.current = ahora
    if (t.s === 1 && onTap) g.current.tap = setTimeout(onTap, 300)
  }

  return (
    <div style={{ ...style, overflow: 'hidden', touchAction: t.s > 1 ? 'none' : 'pan-y', cursor: t.s > 1 ? 'grab' : 'zoom-in' }}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onClick={onClick}
      onWheel={onWheel} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}>
      <img src={src} alt="" draggable={false}
        style={{ width: '100%', height: '100%', objectFit: 'contain', transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`, transformOrigin: 'center', transition: g.current.modo ? 'none' : 'transform .15s', userSelect: 'none' }} />
    </div>
  )
}
