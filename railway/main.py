from fastapi import FastAPI, UploadFile, File, HTTPException, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
import imagehash
import httpx, os, io, base64, json
from datetime import date
from collections import defaultdict

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY")
LIMITE_DIARIO = int(os.environ.get("LIMITE_DIARIO", "50"))
uso_diario: dict = defaultdict(lambda: {"fecha": str(date.today()), "count": 0})

PROMPT = """Edita esta fotografía de prenda de ropa para catálogo profesional. Sigue estas reglas con precisión:

FONDO: Reemplaza el fondo con un color neutro liso y cálido — preferir crema o beige claro para prendas oscuras, blanco puro para prendas de colores. El fondo debe ser completamente uniforme sin gradientes ni sombras.

TEXTURA Y TELA — CRÍTICO: Conserva fielmente y con máximo detalle TODA la textura original de la prenda. Si la prenda tiene pelos, pelusa, fieltro, tejido afelpado o material esponjoso — estos pelos deben verse individualmente igual que en la foto original. PROHIBIDO alisar, suavizar, comprimir o simplificar la superficie de la tela. La textura peluda debe verse igual o más nítida que en la foto original. Solo elimina arrugas de pliegue o doblez, NUNCA la textura propia del tejido.

BRILLO Y DESTELLOS — CRÍTICO: Si la prenda tiene hilos brillantes, lentejuelas, destellos o partículas metálicas, estos deben verse claramente en la imagen final con el mismo nivel de brillo que en el original. Son características clave del producto y no deben reducirse ni eliminarse.

ILUMINACIÓN: Luz suave, difusa y uniforme que resalte la textura real de la prenda. Sin sombras duras.

COLGADOR: Usa un colgador negro elegante tipo premium. Debe estar colgado en una barra o soporte negro visible en la parte superior de la imagen. La prenda nunca debe parecer flotando — siempre debe verse el soporte del colgador.

COMPOSICIÓN: Prenda completamente visible de arriba a abajo, centrada, con espacio uniforme en todos los bordes. Incluir la parte superior del colgador y su soporte.

COLOR: Conserva exactamente el color real de la prenda sin alterar tonos.

LIMPIEZA — MUY IMPORTANTE: Elimina ÚNICAMENTE las etiquetas externas de precio (etiqueta pequeña amarilla colgante) y etiquetas de código de barras (etiqueta pequeña celeste o blanca con números).
ETIQUETAS DE MARCA — CRÍTICO: NO toques, NO muevas, NO cambies el color ni el diseño de ninguna etiqueta cosida en la prenda. Deben aparecer exactamente igual que en la foto original — mismo color, mismo tamaño, misma posición. PROHIBIDO INVENTAR TEXTO: Si en la foto original el texto de la etiqueta no se lee claramente (aparece borroso, como sombra o manchas), déjalo exactamente así — como sombra indistinta. NO escribas, NO generes, NO inventes ningún texto, marca, nombre o letra que no sea perfectamente legible en la foto original.

RESULTADO: Foto de catálogo profesional donde la textura y materiales de la prenda sean el protagonista."""


# Prompt de validación: compara la foto con los datos cargados
PROMPT_VALIDACION = """Eres un auditor de catálogo. Te doy la FOTO de un producto y los DATOS que cargó el
vendedor. Tu objetivo es AVISAR solo cuando hay una incongruencia REAL que pueda confundir al cliente o
descuadrar el inventario. Eres PRUDENTE: ante la duda NO observas. Prefieres callar antes que dar falsas
alarmas. Responde SOLO con JSON válido, sin texto extra.

DATOS CARGADOS:
- Nombre: "{nombre}"
- Precio de venta: S/ {precio}
- Stock (cantidad): {cantidad}

ANTES DE OBSERVAR, LEE BIEN LA FOTO (texto impreso y empaque):

A) PRECIO — NO observes diferencias de formato:
   - "S/ {precio}", "{precio}", "{precio}.00", "S/{precio}.00" son EL MISMO número. NUNCA reportes que
     "la foto dice S/X pero el precio cargado es S/Y" si X e Y son el mismo valor numérico (23 = 23.00).
   - Solo reporta precio si el número de la foto es REALMENTE distinto al cargado (ej: foto S/50, cargado S/39).

B) "c/u" o "cada uno" o "c/u." en la foto = el precio es POR UNIDAD. En ese caso el precio está CORRECTO.
   → NO observes nada más por esto. El "c/u" solo aclara el precio, NO el stock.

   REGLA DEL STOCK (MUY IMPORTANTE): la FOTO es solo una IMAGEN DE MUESTRA del producto. El número de
   frascos, cajas o unidades que aparezcan en la foto NO tiene NADA que ver con el stock. La dueña puede
   tener 1, 5 o 20 unidades para vender, y la foto siempre es la misma imagen de catálogo.
   → NUNCA deduzcas ni observes el stock contando cuántas unidades se ven en la foto.
   → NUNCA digas "la foto muestra N unidades pero el stock es {cantidad}, ¿no debería ser N?". Eso está PROHIBIDO.
   → El stock es correcto tal como lo cargó la dueña. No lo cuestiones por la imagen.
   La ÚNICA excepción: si el NOMBRE o un texto impreso dice explícitamente una cantidad de venta que
   contradice el stock de forma clara (ej: nombre "Pack x6" con stock que no tiene sentido), recién ahí
   lo puedes mencionar — pero jamás por contar objetos en la foto.

   CÓMO CONTAR (si acaso): un mismo producto apoyado sobre su BASE, PEDESTAL, SOPORTE, PLATO, o con su
   TAPA/CAPUCHA puesta o al lado, su REFLEJO, su SOMBRA, o la MISMA caja vista de frente y de perfil, es
   UN SOLO producto, NO varios. No cuentes la base, el pedestal, el reflejo ni la tapa como una segunda
   unidad. Solo hay "varias unidades" si ves frascos/cajas COMPLETOS y SEPARADOS, claramente repetidos.

C) "KIT", "PACK", "COMBO", "SET", "DÚO", "por solo", "incluye" en la foto = es UN CONJUNTO que se vende
   junto a ese precio. En ese caso: 1 conjunto = 1 unidad, stock 1 es correcto, precio correcto.
   → NO observes NADA sobre cantidad ni precio. Está todo bien.

D) PRODUCTOS DENTRO DE UNA CAJA / BLÍSTER / EMPAQUE CERRADO = son UNA sola unidad de venta.
   Aunque se vean 5 jabones, si están dentro de una caja es 1 producto, 1 precio, stock 1.
   → NO observes que "se ven N productos". Está correcto.

E) VARIANTES SUELTAS DISTINTAS (sin caja, sin kit): si se ven varios productos SUELTOS que son claramente
   variantes DIFERENTES (distinto aroma, color o sabor) y NO hay caja/kit que los una, entonces observa:
   "Se ven N variantes distintas sueltas (aromas/colores). ¿Se venden como pack o por separado? Si es por
   separado, conviene registrar cada variante aparte con su stock."
   (Aquí hablas solo de cómo registrar las variantes; NO cuestiones el número de stock por contar la foto.)
   ADEMÁS: en ese caso llena el campo "variantes" con cada una (nombre + un color sugerido en hex), ej:
   [{{"nombre":"Castaña","color":"#8B5A2B"}},{{"nombre":"Maracuyá","color":"#F2B705"}}]. Si no hay variantes
   sueltas distintas, deja "variantes" vacío [].

F) NOMBRE — sé FLEXIBLE: el nombre cargado NO tiene que ser idéntico al texto impreso en la foto. Si el
   nombre es una descripción razonable de lo que se ve (ej: nombre "Shampoo Advance Techniques" y la foto
   muestra un shampoo de esa línea aunque solo diga "Advance Techniques"), está BIEN, NO observes.
   Solo observa el nombre si hay una CONTRADICCIÓN clara (ej: foto de una crema y nombre dice "zapatos").

REGLA DE ORO: si la foto tiene texto que aclara la situación (c/u, kit, por solo, incluye) o un empaque
que agrupa, NO observes. Observa únicamente ante una incongruencia real y evidente. En la duda, no observes.
Y recuerda SIEMPRE: el stock lo pone la dueña, la foto es solo muestra. Jamás observes el stock por contar
unidades en la imagen.

Si todo está correcto, devuelve observaciones vacío.

FORMATO DE RESPUESTA (JSON estricto):
{{"productos_vistos": <numero>, "observaciones": ["...", "..."], "variantes": []}}
"""


def comprimir_imagen(data: bytes, max_px: int = 1024) -> bytes:
    img = Image.open(io.BytesIO(data)).convert("RGBA")
    w, h = img.size
    if w > max_px or h > max_px:
        ratio = min(max_px / w, max_px / h)
        img = img.resize((int(w * ratio), int(h * ratio)), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# ── Descarga una imagen desde su URL y la devuelve en base64 (para Gemini) ──
async def _img_url_a_b64(url: str):
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(url)
        r.raise_for_status()
        data = r.content
    # comprime para que pese menos
    try:
        comp = comprimir_imagen(data, max_px=1024)
        return base64.b64encode(comp).decode(), "image/png"
    except Exception:
        return base64.b64encode(data).decode(), "image/jpeg"


# ── Llama a GEMINI (gratis) para analizar una imagen + prompt. Devuelve el texto. ──
# Reintenta solo cuando Gemini está saturado (429/503/"overloaded"/"high demand"),
# y prueba varios modelos por si uno no está disponible. Así el usuario solo da UNA vez.
import asyncio

async def _gemini_vision(api_key: str, prompt: str, foto_url: str, modelo: str = ""):
    b64, mime = await _img_url_a_b64(foto_url)
    payload = {
        "contents": [{"parts": [
            {"text": prompt},
            {"inline_data": {"mime_type": mime, "data": b64}}
        ]}],
        "generationConfig": {"temperature": 0, "maxOutputTokens": 500, "responseMimeType": "application/json"}
    }
    # El modelo elegido por el usuario va primero; luego respaldos por si está saturado/no existe
    respaldos = ["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
    modelos = ([modelo] if modelo else []) + [m for m in respaldos if m != modelo]
    ultimo_msg = "Error Gemini"
    async with httpx.AsyncClient(timeout=60) as client:
        for model in modelos:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            # Hasta 4 intentos por modelo, con esperas crecientes (0.6s, 1.2s, 2.4s)
            for intento in range(4):
                try:
                    resp = await client.post(url, json=payload, headers={"Content-Type": "application/json"})
                except Exception as e:
                    ultimo_msg = str(e); await asyncio.sleep(0.6 * (2 ** intento)); continue
                if resp.status_code == 200:
                    try:
                        return resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                    except Exception as e:
                        ultimo_msg = "Respuesta inválida: " + str(e); break
                # Leer el mensaje de error
                try: ultimo_msg = resp.json().get("error", {}).get("message", resp.text)
                except Exception: ultimo_msg = resp.text
                saturado = resp.status_code in (429, 500, 503) or "overload" in ultimo_msg.lower() or "high demand" in ultimo_msg.lower() or "try again" in ultimo_msg.lower()
                modelo_malo = resp.status_code == 404 or "not found" in ultimo_msg.lower() or "no longer available" in ultimo_msg.lower()
                if modelo_malo:
                    break  # este modelo no sirve, pasar al siguiente de la lista
                if saturado and intento < 3:
                    await asyncio.sleep(0.6 * (2 ** intento)); continue  # esperar y reintentar
                break  # otro error: no insistir con este modelo
    raise HTTPException(status_code=502, detail="Gemini (tras reintentos): " + str(ultimo_msg))


# ── Llama a GROQ (gratis, rápido y estable) para analizar imagen + prompt. ──
# Usa el formato OpenAI (chat.completions). Reintenta si está saturado y prueba varios modelos.
async def _groq_vision(api_key: str, prompt: str, foto_url: str, modelo: str = ""):
    modelos = [modelo] if modelo else ["qwen/qwen3.8-27b"]
    def payload_para(model):
        return {
            "model": model,
            "messages": [{"role": "user", "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": foto_url}},
            ]}],
            "max_completion_tokens": 500, "temperature": 0,
            "response_format": {"type": "json_object"},
        }
    ultimo_msg = "Error Groq"
    async with httpx.AsyncClient(timeout=60) as client:
        for model in modelos:
            for intento in range(6):
                try:
                    resp = await client.post("https://api.groq.com/openai/v1/chat/completions",
                        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                        json=payload_para(model))
                except Exception as e:
                    ultimo_msg = str(e); await asyncio.sleep(0.7 * (2 ** min(intento, 4))); continue
                if resp.status_code == 200:
                    try:
                        return resp.json()["choices"][0]["message"]["content"]
                    except Exception as e:
                        ultimo_msg = "Respuesta inválida: " + str(e); break
                try: ultimo_msg = resp.json().get("error", {}).get("message", resp.text)
                except Exception: ultimo_msg = resp.text
                msg_low = ultimo_msg.lower()
                # Límite DIARIO (tokens per day / TPD): no sirve esperar (son horas). Rendirse YA para saltar a la siguiente IA.
                limite_diario = "per day" in msg_low or "tpd" in msg_low or "day (tpd)" in msg_low
                if limite_diario:
                    break
                saturado = resp.status_code in (429, 500, 503) or "overload" in msg_low or "rate" in msg_low
                modelo_malo = resp.status_code == 404 or "not found" in msg_low or "decommission" in msg_low
                if modelo_malo: break
                if saturado and intento < 5:
                    await asyncio.sleep(0.7 * (2 ** min(intento, 4))); continue
                break
    raise HTTPException(status_code=502, detail="Groq: " + str(ultimo_msg))


# ── Llama a OPENAI (de pago) para analizar una imagen + prompt. Devuelve el texto. ──
async def _openai_vision(prompt: str, foto_url: str, modelo: str = ""):
    if not OPENAI_API_KEY:
        raise HTTPException(status_code=500, detail="API key de OpenAI no configurada")
    payload = {
        "model": modelo or "gpt-4o-mini",
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": foto_url}},
        ]}],
        "max_tokens": 400, "temperature": 0,
        "response_format": {"type": "json_object"},
    }
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post("https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {OPENAI_API_KEY}", "Content-Type": "application/json"}, json=payload)
    if resp.status_code != 200:
        try: msg = resp.json().get("error", {}).get("message", "Error OpenAI")
        except Exception: msg = resp.text
        raise HTTPException(status_code=502, detail="OpenAI: " + str(msg))
    return resp.json()["choices"][0]["message"]["content"]


# ── Llama a CLOUDFLARE Workers AI (gratis, cupo diario) para analizar imagen + prompt. ──
async def _cloudflare_vision(account_id: str, api_token: str, prompt: str, foto_url: str, modelo: str = ""):
    if not account_id or not api_token:
        raise HTTPException(status_code=400, detail="Faltan datos de Cloudflare (Account ID y Token)")
    model = modelo or "@cf/meta/llama-3.2-11b-vision-instruct"
    # Cloudflare recibe la imagen como bytes (array de enteros) o en el mensaje; usamos messages con image_url
    b64, mime = await _img_url_a_b64(foto_url)
    data_uri = f"data:{mime};base64,{b64}"
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{model}"
    payload = {
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": prompt + "\n\nResponde SOLO en JSON válido."},
            {"type": "image_url", "image_url": {"url": data_uri}},
        ]}],
        "max_tokens": 500,
    }
    async with httpx.AsyncClient(timeout=90) as client:
        resp = await client.post(url, headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"}, json=payload)
    if resp.status_code != 200:
        try: msg = resp.json().get("errors", [{}])[0].get("message", resp.text)
        except Exception: msg = resp.text
        raise HTTPException(status_code=502, detail="Cloudflare: " + str(msg))
    try:
        return resp.json()["result"]["response"]
    except Exception as e:
        raise HTTPException(status_code=502, detail="Cloudflare respuesta inválida: " + str(e))


@app.get("/")
def health():
    return {"status": "ok", "service": "IA Procesos - Backend"}


# ── MEJORAR FOTO ──
@app.post("/mejorar-foto")
async def mejorar_foto(imagen: UploadFile = File(...), empresa_id: str = Header(default="default")):
    if not OPENAI_API_KEY:
        raise HTTPException(status_code=500, detail="API key no configurada")
    hoy = str(date.today())
    u = uso_diario[empresa_id]
    if u["fecha"] != hoy:
        u["fecha"] = hoy; u["count"] = 0
    if u["count"] >= LIMITE_DIARIO:
        raise HTTPException(status_code=429, detail=f"Límite diario de {LIMITE_DIARIO} mejoras alcanzado.")
    data = await imagen.read()
    compressed = comprimir_imagen(data, max_px=1024)
    async with httpx.AsyncClient(timeout=120) as client:
        files = {"image": ("product.png", compressed, "image/png")}
        data_form = {"model": "gpt-image-1-mini", "quality": "high", "size": "1024x1024", "prompt": PROMPT}
        resp = await client.post("https://api.openai.com/v1/images/edits",
            headers={"Authorization": f"Bearer {OPENAI_API_KEY}"}, files=files, data=data_form)
    if resp.status_code != 200:
        try: msg = resp.json().get("error", {}).get("message", "Error OpenAI")
        except Exception: msg = resp.text
        raise HTTPException(status_code=502, detail=msg)
    resultado = resp.json()
    b64 = resultado["data"][0].get("b64_json")
    if not b64:
        raise HTTPException(status_code=502, detail="Sin imagen en respuesta")
    u["count"] += 1
    return {"imagen_b64": b64, "formato": "image/png", "uso_hoy": u["count"], "restantes_hoy": LIMITE_DIARIO - u["count"]}


# ── Helper: normaliza el orden de IAs que manda el frontend ──
def _normalizar_orden(body):
    orden = body.get("orden")
    if not isinstance(orden, list) or not orden:
        prov_unico = (body.get("proveedor") or "").lower()
        orden = [prov_unico] if prov_unico else ["groq", "gemini", "openai"]
    validos, vistos = [], set()
    for p in orden:
        p = str(p).lower().strip()
        if p in ("groq", "gemini", "cloudflare", "openai") and p not in vistos:
            validos.append(p); vistos.add(p)
    return validos or ["groq", "gemini", "openai"]


# ── Helper: extrae modelos y claves de Cloudflare del body ──
def _cfg_de(body):
    m = body.get("modelos") if isinstance(body.get("modelos"), dict) else {}
    return {
        "modelos": m,
        "cf_account_id": body.get("cf_account_id") or "",
        "cf_api_token": body.get("cf_api_token") or "",
    }


# ── Helper: ejecuta un prompt de visión en cadena (orden + fallback) ──
# Devuelve (contenido, proveedor_usado, intentos). Si todas fallan, levanta 502.
async def _vision_en_cadena(orden, prompt, foto_url, groq_key, gemini_key, cfg=None):
    cfg = cfg or {}
    modelos = cfg.get("modelos") or {}
    cf_account = cfg.get("cf_account_id") or ""
    cf_token = cfg.get("cf_api_token") or ""
    async def _llamar(prov):
        if prov == "groq":
            if not groq_key:
                raise HTTPException(status_code=400, detail="Falta la clave de Groq")
            return await _groq_vision(groq_key, prompt, foto_url, modelos.get("groq", ""))
        if prov == "gemini":
            if not gemini_key:
                raise HTTPException(status_code=400, detail="Falta la clave de Gemini")
            return await _gemini_vision(gemini_key, prompt, foto_url, modelos.get("gemini", ""))
        if prov == "cloudflare":
            return await _cloudflare_vision(cf_account, cf_token, prompt, foto_url, modelos.get("cloudflare", ""))
        return await _openai_vision(prompt, foto_url, modelos.get("openai", ""))

    intentos, contenido, proveedor_usado = [], None, None
    for prov in orden:
        try:
            contenido = await _llamar(prov)
            intentos.append({"proveedor": prov, "ok": True}); proveedor_usado = prov; break
        except HTTPException as e:
            intentos.append({"proveedor": prov, "ok": False, "error": str(e.detail)})
        except Exception as e:
            intentos.append({"proveedor": prov, "ok": False, "error": str(e)})
    if contenido is None:
        detalle = " | ".join(f"{i['proveedor']}: {i.get('error','')}" for i in intentos)
        raise HTTPException(status_code=502, detail="Ninguna IA pudo procesar → " + detalle)
    return contenido, proveedor_usado, intentos


# ── Prompt para SUGERIR NOMBRE de un producto de belleza desde su foto ──
PROMPT_SUGERIR_NOMBRE = """Eres un asistente de catálogo de una tienda de belleza y cuidado personal en Perú.
Te doy la FOTO de un producto. Lee lo que dice el empaque y devuelve datos para registrarlo.
Responde SOLO con JSON válido, sin texto extra.

Fíjate en el texto impreso del producto (marca, línea, tipo, contenido) y devuelve:
- "nombre": el nombre COMPLETO y claro del producto, como para un catálogo. SIEMPRE empieza por la MARCA si se ve,
  luego el tipo de producto y la variante/aroma (ej: "Natura Ekos Crema de manos Castaña 75g"). No inventes datos.
- "marca": la marca si se ve (ej: "Natura", "Ésika", "Unique", "Biomilk"). Vacío si no se distingue.
- "genero": "Hombre", "Mujer" o "Unisex" según a quién va dirigido. Si no es claro, "Unisex".
- "categoria": UNA de estas, la que mejor encaje: "Cremas", "Maquillaje", "Perfumes", "Shampoo y cuidado", "Otros".
- "variantes": si en la foto se ven VARIAS variantes sueltas distintas (distinto aroma/sabor/color) vendidas por
  separado, lista cada una con su color sugerido, ej: [{"nombre":"Castaña","color":"#8B5A2B"},{"nombre":"Maracuyá","color":"#F2B705"}].
  Si es un solo producto, devuelve lista vacía [].

FORMATO (JSON estricto):
{"nombre":"...","marca":"...","genero":"...","categoria":"...","variantes":[]}
"""


# ── SUGERIR NOMBRE (varita mágica) ──
@app.post("/sugerir-nombre")
async def sugerir_nombre(request: Request, empresa_id: str = Header(default="default")):
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="JSON inválido")
    foto_url = body.get("foto_url")
    if not foto_url:
        raise HTTPException(status_code=400, detail="Falta foto_url")
    orden = _normalizar_orden(body)
    groq_key = body.get("groq_key") or ""
    gemini_key = body.get("gemini_key") or ""
    contenido, proveedor_usado, intentos = await _vision_en_cadena(
        orden, PROMPT_SUGERIR_NOMBRE, foto_url, groq_key, gemini_key, _cfg_de(body))
    try:
        data = json.loads(contenido)
        variantes = data.get("variantes") or []
        if not isinstance(variantes, list):
            variantes = []
        return {
            "nombre": str(data.get("nombre") or "").strip(),
            "marca": str(data.get("marca") or "").strip(),
            "genero": str(data.get("genero") or "").strip(),
            "categoria": str(data.get("categoria") or "").strip(),
            "variantes": variantes,
            "proveedor": proveedor_usado,
            "intentos": intentos,
        }
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Error al leer respuesta IA ({proveedor_usado}): {str(e)}")


# ── UBICAR VARIANTES EN LA FOTO (para recortar al partir) ──
# Dada una foto con varias variantes y sus nombres, la IA devuelve la caja (x,y,w,h en %) de cada una.
@app.post("/ubicar-variantes")
async def ubicar_variantes(request: Request, empresa_id: str = Header(default="default")):
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="JSON inválido")
    foto_url = body.get("foto_url")
    nombres = body.get("nombres") or []
    if not foto_url:
        raise HTTPException(status_code=400, detail="Falta foto_url")
    orden = _normalizar_orden(body)
    groq_key = body.get("groq_key") or ""
    gemini_key = body.get("gemini_key") or ""
    lista = ", ".join(str(n) for n in nombres) if nombres else "cada producto distinto que veas"
    prompt = (
        f"Mira la foto. Hay varios productos: {lista}. Dame la caja (bounding box) de CADA uno.\n"
        "Coordenadas en PORCENTAJE del tamaño de la imagen (0 a 100):\n"
        "- x = qué tan a la derecha EMPIEZA la caja (0=borde izquierdo, 100=borde derecho).\n"
        "- y = qué tan abajo EMPIEZA la caja (0=arriba del todo, 100=abajo del todo).\n"
        "- w = ancho de la caja. h = alto de la caja.\n"
        "REGLA CLAVE: x + w nunca debe pasar de 100, ni y + h pasar de 100 (la caja cabe dentro de la foto).\n"
        "Cada producto tiene una caja DISTINTA (no repitas las mismas coordenadas).\n"
        "Ejemplo si hay 2 productos lado a lado: "
        '{"productos":[{"nombre":"A","x":5,"y":10,"w":42,"h":80},{"nombre":"B","x":52,"y":10,"w":42,"h":80}]}\n'
        "Sé generoso con el ancho/alto para no cortar el producto, pero sin salirte de la foto.\n"
        'Responde SOLO ese JSON, nada más.'
    )
    contenido, proveedor_usado, intentos = await _vision_en_cadena(
        orden, prompt, foto_url, groq_key, gemini_key, _cfg_de(body))
    try:
        data = json.loads(contenido)
        prods = data.get("productos") or []
        if not isinstance(prods, list):
            prods = []
        # saneo de cajas
        out = []
        for p in prods:
            try:
                out.append({
                    "nombre": str(p.get("nombre") or "").strip(),
                    "x": max(0, min(100, float(p.get("x", 0)))),
                    "y": max(0, min(100, float(p.get("y", 0)))),
                    "w": max(1, min(100, float(p.get("w", 100)))),
                    "h": max(1, min(100, float(p.get("h", 100)))),
                })
            except Exception:
                pass
        return {"productos": out, "proveedor": proveedor_usado, "intentos": intentos}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Error al leer respuesta IA ({proveedor_usado}): {str(e)}")


# ── VALIDAR PRODUCTO (foto vs nombre/precio/stock) ──
# Usa el proveedor que elija la empresa: 'openai' (de pago) o 'gemini' (gratis).
# El frontend manda en el body: proveedor ('openai'|'gemini') y gemini_key (si usa gemini).
@app.post("/validar-producto")
async def validar_producto(request: Request, empresa_id: str = Header(default="default")):
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="JSON inválido")

    foto_url = body.get("foto_url")
    nombre = (body.get("nombre") or "").strip()
    precio = body.get("precio_venta") or 0
    cantidad = body.get("cantidad") or 0
    gemini_key = body.get("gemini_key") or ""
    groq_key = body.get("groq_key") or ""
    if not foto_url:
        raise HTTPException(status_code=400, detail="Falta foto_url")

    # ── ORDEN de las IAs ──
    orden = _normalizar_orden(body)
    prompt = PROMPT_VALIDACION.format(nombre=nombre, precio=precio, cantidad=cantidad)
    contenido, proveedor_usado, intentos = await _vision_en_cadena(
        orden, prompt, foto_url, groq_key, gemini_key, _cfg_de(body))

    try:
        data = json.loads(contenido)
        observaciones = data.get("observaciones", [])
        if not isinstance(observaciones, list):
            observaciones = []
        observaciones = [str(o).strip() for o in observaciones if str(o).strip()]
        variantes = data.get("variantes") or []
        if not isinstance(variantes, list):
            variantes = []
        return {
            "observaciones": observaciones,
            "productos_vistos": data.get("productos_vistos"),
            "variantes": variantes,             # variantes detectadas (para "partir en dos")
            "proveedor": proveedor_usado,       # cuál resolvió (para el reporte)
            "intentos": intentos,               # qué se intentó y qué falló
        }
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Error al leer respuesta IA ({proveedor_usado}): {str(e)}")


# ── CALCULAR HASH (para búsqueda visual) ──
@app.post("/calcular-hash")
async def calcular_hash(imagen: UploadFile = File(...)):
    """Genera un hash perceptual de la imagen para búsqueda por similitud visual"""
    try:
        data = await imagen.read()
        img = Image.open(io.BytesIO(data)).convert("RGB")
        h = str(imagehash.phash(img))
        return {"hash": h}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


# ── COMPARAR HASHES (búsqueda visual) ──
@app.post("/buscar-similar")
async def buscar_similar(imagen: UploadFile = File(...), hashes: str = Header(default="[]")):
    """
    Recibe imagen de búsqueda y lista de hashes conocidos.
    Devuelve los más similares ordenados por distancia.
    hashes: JSON string con lista de {id, hash, codigo, nombre}
    """
    try:
        data = await imagen.read()
        img = Image.open(io.BytesIO(data)).convert("RGB")
        hash_busqueda = imagehash.phash(img)
        catalogo = json.loads(hashes)
        resultados = []
        for item in catalogo:
            if not item.get("hash"):
                continue
            try:
                h = imagehash.hex_to_hash(item["hash"])
                distancia = hash_busqueda - h  # Hamming distance (0=idéntico, 64=máximo)
                if distancia <= 20:  # umbral de similitud
                    resultados.append({**item, "distancia": distancia, "similitud": round((1 - distancia/64) * 100)})
            except Exception:
                continue
        resultados.sort(key=lambda x: x["distancia"])
        return {"resultados": resultados[:10]}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


# ── OCR PARA INVENTARIO ──
@app.post("/ocr-etiqueta")
async def ocr_etiqueta(imagen: UploadFile = File(...)):
    """OCR rápido para leer código de etiqueta en inventario físico"""
    try:
        data = await imagen.read()
        compressed = comprimir_imagen(data, max_px=600)
        b64 = base64.b64encode(compressed).decode()
        import urllib.parse, urllib.request
        params = urllib.parse.urlencode({
            "base64Image": f"data:image/png;base64,{b64}",
            "OCREngine": "3",
            "isTable": "false"
        })
        req = urllib.request.Request(
            "https://api.ocr.space/parse/image",
            data=params.encode(),
            headers={"apikey": "K85837551988957"}
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            result = json.loads(resp.read())
        texto = (result.get("ParsedResults", [{}])[0].get("ParsedText", "") or "").strip()
        codigo = "".join(c for c in texto if c.isalnum()).upper()[:20]
        return {"codigo": codigo, "texto_raw": texto}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/uso/{empresa_id}")
def ver_uso(empresa_id: str):
    hoy = str(date.today())
    u = uso_diario.get(empresa_id, {"fecha": hoy, "count": 0})
    return {"empresa_id": empresa_id, "uso_hoy": u["count"] if u["fecha"] == hoy else 0, "limite_diario": LIMITE_DIARIO}
