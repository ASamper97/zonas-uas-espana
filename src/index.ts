// zonas-uas-espana — ¿Qué zonas geográficas UAS de ENAIRE afectan a un punto de España?
//
// Pregunta en tiempo real al servicio oficial servAIS de ENAIRE (WFS), comprueba
// si el punto cae dentro de cada zona (respetando los huecos de los polígonos),
// compara la altura de vuelo con los límites publicados y devuelve el texto
// oficial de ENAIRE, la vigencia y el contacto que ENAIRE indica.
//
// Sin dependencias: funciona en Node 18+, Deno, Bun y el navegador.
// Licencia MIT · © 2026 Antonio Samper Sáez (ALTIUS · altius.dronemur.com).
//
// AVISO: información orientativa a partir de los datos publicados por ENAIRE.
// No es una autorización de vuelo (ver AVISO_LEGAL más abajo y el README).
//
// Lo que hay que saber de servAIS (comprobado el 24/11/2026):
//   - No acepta outputFormat=application/json: hay que pedir GEOJSON.
//   - Con urn:ogc:def:crs:EPSG::4326 en WFS 2.0, la BBOX va como lat,lon;
//     el GeoJSON que devuelve viene como [lon, lat].
//   - Las capas llevan prefijo (SRV_UAS_ZG_V1:ZGUAS_Aero) y la de Medioambiente
//     ya no está en este servicio.
//   - Hay polígonos con huecos, y la capa Urbano es una zona general para todo
//     un territorio (un aviso), no los núcleos urbanos uno a uno.
//
// Regla que no se negocia: si una capa no se ha podido consultar, el resultado
// lo dice («incompleto» o «no_consultado»). Nunca se convierte un fallo en
// «no hay zonas».

export const ENAIRE_WFS =
  "https://servais.enaire.es/insignia/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer/WFSServer"

export type NombreCapa = "aeronautica" | "infraestructuras" | "urbano"

export interface CapaZonas {
  id: string
  capa: NombreCapa
  etiqueta: string
}

export const CAPAS: CapaZonas[] = [
  { id: "SRV_UAS_ZG_V1:ZGUAS_Aero", capa: "aeronautica", etiqueta: "Aeronáuticas" },
  { id: "SRV_UAS_ZG_V1:ZGUAS_Infraestructuras", capa: "infraestructuras", etiqueta: "Infraestructuras" },
  { id: "SRV_UAS_ZG_V1:ZGUAS_Urbano", capa: "urbano", etiqueta: "Entornos urbanos" },
]

/** Qué significa cada `type` de ENAIRE (ED‑269). Siempre atribuido a ENAIRE:
 *  el detalle está en su texto oficial, que va en cada zona. */
export const TIPOS: Record<string, string> = {
  PROHIBITED: "ENAIRE la publica como zona prohibida para UAS.",
  REQ_AUTHORIZATION:
    "ENAIRE indica que hace falta autorización o coordinación previa; su texto oficial dice con quién y en qué condiciones.",
  CONDITIONAL: "ENAIRE la publica como zona con condiciones; su texto oficial dice cuáles.",
  NO_RESTRICTION: "ENAIRE la publica sin restricción para UAS.",
}

export const AVISO_LEGAL =
  "Información orientativa elaborada a partir de los datos que ENAIRE publica sobre zonas geográficas UAS. " +
  "No es una autorización de vuelo, ni una evaluación de seguridad operacional, ni confirma que una operación " +
  "concreta pueda hacerse legalmente. Que una consulta no detecte zonas no quiere decir que el vuelo esté autorizado. " +
  "Antes de cada vuelo, el operador UAS debe comprobar la información aeronáutica oficial vigente (drones.enaire.es), " +
  "los NOTAM y las restricciones temporales, y cumplir el Reglamento de Ejecución (UE) 2019/947, el RD 517/2024 y el " +
  "resto de normativa aplicable. ALTIUS no sustituye a las autoridades aeronáuticas ni emite autorizaciones."

/** De dónde salen los datos. Va en cada resultado: quien lo muestre debe citar a ENAIRE como fuente. */
export const FUENTE = {
  nombre: "ENAIRE",
  servicio: "servAIS · zonas geográficas UAS",
  consulta_oficial: "https://drones.enaire.es",
  atribucion: "Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos.",
} as const

// ─── Geometría ──────────────────────────────────────────────────────────────

type Anillo = number[][] // [[lon, lat], ...]
type Poligono = Anillo[] // [exterior, hueco1, hueco2...]

interface Geometria {
  type: string
  coordinates: unknown
}

function enAnillo(lon: number, lat: number, anillo: Anillo): boolean {
  let dentro = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i]
    const [xj, yj] = anillo[j]
    const cruza = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    if (cruza) dentro = !dentro
  }
  return dentro
}

function enPoligono(lon: number, lat: number, poligono: Poligono): boolean {
  if (!poligono?.length || !enAnillo(lon, lat, poligono[0])) return false
  for (let i = 1; i < poligono.length; i++) {
    if (enAnillo(lon, lat, poligono[i])) return false // cae en un hueco
  }
  return true
}

/** ¿Está el punto (lat, lon) dentro de un Polygon o MultiPolygon GeoJSON? */
export function puntoEnGeometria(lat: number, lon: number, geometria: Geometria | null | undefined): boolean {
  if (!geometria) return false
  if (geometria.type === "Polygon") return enPoligono(lon, lat, geometria.coordinates as Poligono)
  if (geometria.type === "MultiPolygon") {
    return (geometria.coordinates as Poligono[]).some((p) => enPoligono(lon, lat, p))
  }
  return false
}

/** Mayor lado, en grados, del rectángulo que envuelve la geometría. */
function extensionGrados(geometria: Geometria | null | undefined): number {
  if (!geometria) return 0
  const poligonos =
    geometria.type === "Polygon" ? [geometria.coordinates as Poligono]
    : geometria.type === "MultiPolygon" ? (geometria.coordinates as Poligono[])
    : []
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of poligonos) {
    for (const [x, y] of p[0] || []) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  return Number.isFinite(minX) ? Math.max(maxX - minX, maxY - minY) : 0
}

// ─── Texto ──────────────────────────────────────────────────────────────────

const ENTIDADES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü",
}

/** HTML de ENAIRE → texto plano, sin perder los saltos de párrafo. */
export function textoPlano(html: unknown): string | null {
  if (typeof html !== "string" || !html.trim()) return null
  const texto = html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*p\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, nombre) => ENTIDADES[nombre] ?? m)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
  return texto || null
}

/** ENAIRE rellena con "" o "None" lo que no tiene. */
function valor(v: unknown): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s === "" || s === "None" ? null : s
}

function numero(v: unknown): number | null {
  const s = valor(v)
  if (s === null) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

// ─── Una zona ───────────────────────────────────────────────────────────────

export interface Zona {
  id: string | null
  nombre: string | null
  capa: NombreCapa
  tipo: string | null
  tipo_explicado: string | null
  motivos: string[]
  /** Zona publicada para todo un territorio (p. ej. «compruebe si es entorno urbano»), no un sitio concreto. */
  general: boolean
  limite_inferior: { m: number | null; referencia: string | null }
  limite_superior: { m: number | null; referencia: string | null }
  /** Con los límites publicados y la altura pedida. null = no se puede saber (sin altura, o límites no AGL). */
  afecta_a_tu_altura: boolean | null
  /** Según las fechas de validez publicadas. El horario diario va en `vigencia` y no se evalúa. */
  vigente_ahora: boolean
  vigencia: {
    desde: string | null
    hasta: string | null
    dias: string | null
    hora_inicio: string | null
    hora_fin: string | null
  }
  mensaje_oficial: string | null
  descripcion_oficial: string | null
  contacto: { email: string | null; telefono: string | null; web: string | null }
  fuente: { proveedor: "ENAIRE"; servicio: string; actualizado: string | null }
}

function afectaAltura(p: Record<string, unknown>, alturaM: number | null | undefined): boolean | null {
  if (alturaM === null || alturaM === undefined || !Number.isFinite(alturaM)) return null
  const refInf = valor(p.lowerReference)
  const refSup = valor(p.upperReference)
  // Solo comparamos lo que se puede comparar sin conocer la elevación del terreno.
  if ((refInf && refInf !== "AGL") || (refSup && refSup !== "AGL")) return null
  const inferior = numero(p.lower) ?? 0
  const superior = numero(p.upper)
  return alturaM > inferior && (superior === null || inferior < superior)
}

function vigenteAhora(p: Record<string, unknown>, ahora: Date): boolean {
  const t = ahora.getTime()
  const desde = [valor(p.validFrom), valor(p.startDateTime)].filter(Boolean).map((s) => Date.parse(s as string))
  const hasta = [valor(p.validTo), valor(p.endDateTime)].filter(Boolean).map((s) => Date.parse(s as string))
  if (desde.some((d) => Number.isFinite(d) && t < d)) return false
  if (hasta.some((h) => Number.isFinite(h) && t > h)) return false
  return true
}

export function zonaDesdeFeature(
  feature: { properties?: Record<string, unknown>; geometry?: Geometria },
  capa: NombreCapa,
  alturaM: number | null | undefined,
  ahora: Date = new Date(),
): Zona {
  const p = feature.properties || {}
  const tipo = valor(p.type)
  const motivos = (valor(p.reasons) || "").split(/[,;\s]+/).filter(Boolean)
  return {
    id: valor(p.identifier),
    nombre: valor(p.name),
    capa,
    tipo,
    tipo_explicado: tipo ? TIPOS[tipo] ?? null : null,
    motivos,
    general: capa === "urbano" && extensionGrados(feature.geometry) > 1,
    limite_inferior: { m: numero(p.lower), referencia: valor(p.lowerReference) },
    limite_superior: { m: numero(p.upper), referencia: valor(p.upperReference) },
    afecta_a_tu_altura: afectaAltura(p, alturaM),
    vigente_ahora: vigenteAhora(p, ahora),
    vigencia: {
      desde: valor(p.validFrom) ?? valor(p.startDateTime),
      hasta: valor(p.validTo) ?? valor(p.endDateTime),
      dias: valor(p.day),
      hora_inicio: valor(p.startTime),
      hora_fin: valor(p.endTime),
    },
    mensaje_oficial: textoPlano(p.message),
    descripcion_oficial: textoPlano(p.description),
    contacto: { email: valor(p.email), telefono: valor(p.phone), web: valor(p.siteURL) },
    fuente: { proveedor: "ENAIRE", servicio: "servAIS SRV_UAS_ZG_V1", actualizado: valor(p.updateDateTime) },
  }
}

/** Lo que el operador tiene que hacer, deducido SOLO de lo que publica ENAIRE. */
export function accionesDe(zonas: Zona[]): string[] {
  const acciones: string[] = []
  for (const z of zonas) {
    if (z.general || !z.vigente_ahora || z.afecta_a_tu_altura === false) continue
    const quien = z.nombre || z.id || "esta zona"
    if (z.tipo === "PROHIBITED") {
      acciones.push(`ENAIRE publica ${quien} como zona prohibida para UAS.`)
    } else if (z.tipo === "REQ_AUTHORIZATION" || z.tipo === "CONDITIONAL") {
      const canal = z.contacto.email || z.contacto.telefono || z.contacto.web
      acciones.push(
        canal
          ? `${quien}: sigue el texto oficial de ENAIRE; contacto publicado: ${canal}.`
          : `${quien}: sigue el texto oficial de ENAIRE (no publica contacto).`,
      )
    }
  }
  return acciones
}

// ─── Consulta ───────────────────────────────────────────────────────────────

/** URL de una capa para una caja alrededor del punto. BBOX en lat,lon (ver cabecera).
 *  Con `celdaGrados`, la caja es la celda de una rejilla fija que contiene el punto:
 *  todos los puntos de la misma celda piden la MISMA URL, y así se puede cachear. */
export function urlCapa(capaId: string, lat: number, lon: number, margenGrados = 0.05, celdaGrados?: number): string {
  const r = (n: number) => Number(n.toFixed(6)) // sin ruido de coma flotante en la URL
  let caja: [number, number, number, number]
  if (celdaGrados && celdaGrados > 0) {
    const c = celdaGrados
    const la = Math.floor(lat / c) * c
    const lo = Math.floor(lon / c) * c
    caja = [la, lo, la + c, lo + c]
  } else {
    const m = margenGrados
    caja = [lat - m, lon - m, lat + m, lon + m]
  }
  const bbox = `${caja.map(r).join(",")},urn:ogc:def:crs:EPSG::4326`
  const q = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeName: capaId,
    outputFormat: "GEOJSON",
    count: "500",
  })
  return `${ENAIRE_WFS}?${q.toString()}&BBOX=${bbox}`
}

export type Resultado = "zonas_encontradas" | "sin_zonas_publicadas" | "incompleto" | "no_consultado"

export interface ResultadoCapa {
  capa: NombreCapa
  etiqueta: string
  ok: boolean
  error: string | null
  /** Solo con `incluirGeometrias`: el GeoJSON de la capa, para pintarlo en un mapa. */
  geojson?: { type: "FeatureCollection"; features: unknown[] }
}

export interface ResultadoZonas {
  consulta: { lat: number; lon: number; altura_m: number | null }
  resultado: Resultado
  /** Siempre "no_evaluada": la librería no evalúa ni concede autorizaciones de vuelo. */
  autorizacion: "no_evaluada"
  zonas: Zona[]
  acciones: string[]
  capas: ResultadoCapa[]
  consultado: string
  fuente: typeof FUENTE
  aviso_legal: string
}

export interface OpcionesConsulta {
  lat: number
  lon: number
  alturaM?: number | null
  margenGrados?: number
  /** Rejilla fija para la caja de consulta (ver urlCapa). La API usa 0.02 (~2 km) para cachear. */
  celdaGrados?: number
  timeoutMs?: number
  incluirGeometrias?: boolean
  fetchImpl?: typeof fetch
  ahora?: Date
}

export function coordenadasValidas(lat: unknown, lon: unknown): boolean {
  return typeof lat === "number" && typeof lon === "number" &&
    Number.isFinite(lat) && Number.isFinite(lon) &&
    lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
}

async function pedirCapa(url: string, f: typeof fetch, timeoutMs: number) {
  const ctrl = new AbortController()
  const temporizador = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await f(url, { signal: ctrl.signal })
    const texto = await res.text()
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    let json: { features?: unknown }
    try {
      json = JSON.parse(texto)
    } catch {
      // servAIS responde con un ExceptionReport en XML cuando algo no le gusta.
      throw new Error(texto.includes("ExceptionReport") ? "ENAIRE rechazó la consulta" : "respuesta no válida")
    }
    if (!Array.isArray(json.features)) throw new Error("respuesta sin features")
    return json.features as Array<{ properties?: Record<string, unknown>; geometry?: Geometria }>
  } finally {
    clearTimeout(temporizador)
  }
}

export async function consultarZonas(op: OpcionesConsulta): Promise<ResultadoZonas> {
  const { lat, lon } = op
  const alturaM = op.alturaM ?? null
  if (!coordenadasValidas(lat, lon)) throw new Error("coordenadas_no_validas")
  const f = op.fetchImpl ?? fetch
  const ahora = op.ahora ?? new Date()
  const timeoutMs = op.timeoutMs ?? 10000

  const respuestas = await Promise.allSettled(
    CAPAS.map((c) => pedirCapa(urlCapa(c.id, lat, lon, op.margenGrados, op.celdaGrados), f, timeoutMs)),
  )

  const zonas: Zona[] = []
  const capas: ResultadoCapa[] = respuestas.map((r, i) => {
    const c = CAPAS[i]
    if (r.status === "rejected") {
      const e = r.reason as Error
      return { capa: c.capa, etiqueta: c.etiqueta, ok: false, error: e?.name === "AbortError" ? "sin respuesta a tiempo" : String(e?.message || e) }
    }
    for (const feature of r.value) {
      if (puntoEnGeometria(lat, lon, feature.geometry)) zonas.push(zonaDesdeFeature(feature, c.capa, alturaM, ahora))
    }
    return {
      capa: c.capa,
      etiqueta: c.etiqueta,
      ok: true,
      error: null,
      ...(op.incluirGeometrias ? { geojson: { type: "FeatureCollection" as const, features: r.value } } : {}),
    }
  })

  // ENAIRE parte algunas zonas en varias features iguales: se deja una sola.
  const vistas = new Set<string>()
  for (let i = zonas.length - 1; i >= 0; i--) {
    const z = zonas[i]
    const clave = [z.capa, z.id, z.tipo, z.limite_inferior.m, z.limite_superior.m, z.mensaje_oficial].join("|")
    if (vistas.has(clave)) zonas.splice(i, 1)
    else vistas.add(clave)
  }

  const fallidas = capas.filter((c) => !c.ok).length
  const resultado: Resultado =
    fallidas === capas.length ? "no_consultado"
    : fallidas > 0 ? "incompleto"
    : zonas.length > 0 ? "zonas_encontradas"
    : "sin_zonas_publicadas"

  // Primero lo concreto y lo que afecta; los avisos generales al final.
  zonas.sort((a, b) => Number(a.general) - Number(b.general) || Number(b.afecta_a_tu_altura === true) - Number(a.afecta_a_tu_altura === true))

  return {
    consulta: { lat, lon, altura_m: alturaM },
    resultado,
    autorizacion: "no_evaluada",
    zonas: resultado === "no_consultado" ? [] : zonas,
    acciones: accionesDe(zonas),
    capas,
    consultado: ahora.toISOString(),
    fuente: { ...FUENTE },
    aviso_legal: AVISO_LEGAL,
  }
}
