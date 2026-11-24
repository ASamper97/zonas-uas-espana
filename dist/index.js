const ENAIRE_WFS = "https://servais.enaire.es/insignia/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer/WFSServer";
const CAPAS = [
  { id: "SRV_UAS_ZG_V1:ZGUAS_Aero", capa: "aeronautica", etiqueta: "Aeron\xE1uticas" },
  { id: "SRV_UAS_ZG_V1:ZGUAS_Infraestructuras", capa: "infraestructuras", etiqueta: "Infraestructuras" },
  { id: "SRV_UAS_ZG_V1:ZGUAS_Urbano", capa: "urbano", etiqueta: "Entornos urbanos" }
];
const TIPOS = {
  PROHIBITED: "ENAIRE la publica como zona prohibida para UAS.",
  REQ_AUTHORIZATION: "ENAIRE indica que hace falta autorizaci\xF3n o coordinaci\xF3n previa; su texto oficial dice con qui\xE9n y en qu\xE9 condiciones.",
  CONDITIONAL: "ENAIRE la publica como zona con condiciones; su texto oficial dice cu\xE1les.",
  NO_RESTRICTION: "ENAIRE la publica sin restricci\xF3n para UAS."
};
const AVISO_LEGAL = "Informaci\xF3n orientativa elaborada a partir de los datos que ENAIRE publica sobre zonas geogr\xE1ficas UAS. No es una autorizaci\xF3n de vuelo, ni una evaluaci\xF3n de seguridad operacional, ni confirma que una operaci\xF3n concreta pueda hacerse legalmente. Que una consulta no detecte zonas no quiere decir que el vuelo est\xE9 autorizado. Antes de cada vuelo, el operador UAS debe comprobar la informaci\xF3n aeron\xE1utica oficial vigente (drones.enaire.es), los NOTAM y las restricciones temporales, y cumplir el Reglamento de Ejecuci\xF3n (UE) 2019/947, el RD 517/2024 y el resto de normativa aplicable. ALTIUS no sustituye a las autoridades aeron\xE1uticas ni emite autorizaciones.";
const FUENTE = {
  nombre: "ENAIRE",
  servicio: "servAIS \xB7 zonas geogr\xE1ficas UAS",
  consulta_oficial: "https://drones.enaire.es",
  atribucion: "Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos."
};
function enAnillo(lon, lat, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    const cruza = yi > lat !== yj > lat && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}
function enPoligono(lon, lat, poligono) {
  if (!poligono?.length || !enAnillo(lon, lat, poligono[0])) return false;
  for (let i = 1; i < poligono.length; i++) {
    if (enAnillo(lon, lat, poligono[i])) return false;
  }
  return true;
}
function puntoEnGeometria(lat, lon, geometria) {
  if (!geometria) return false;
  if (geometria.type === "Polygon") return enPoligono(lon, lat, geometria.coordinates);
  if (geometria.type === "MultiPolygon") {
    return geometria.coordinates.some((p) => enPoligono(lon, lat, p));
  }
  return false;
}
function extensionGrados(geometria) {
  if (!geometria) return 0;
  const poligonos = geometria.type === "Polygon" ? [geometria.coordinates] : geometria.type === "MultiPolygon" ? geometria.coordinates : [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poligonos) {
    for (const [x, y] of p[0] || []) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? Math.max(maxX - minX, maxY - minY) : 0;
}
const ENTIDADES = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  aacute: "\xE1",
  eacute: "\xE9",
  iacute: "\xED",
  oacute: "\xF3",
  uacute: "\xFA",
  ntilde: "\xF1",
  Aacute: "\xC1",
  Eacute: "\xC9",
  Iacute: "\xCD",
  Oacute: "\xD3",
  Uacute: "\xDA",
  Ntilde: "\xD1",
  uuml: "\xFC"
};
function textoPlano(html) {
  if (typeof html !== "string" || !html.trim()) return null;
  const texto = html.replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/\s*p\s*>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, nombre) => ENTIDADES[nombre] ?? m).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  return texto || null;
}
function valor(v) {
  if (v === null || v === void 0) return null;
  const s = String(v).trim();
  return s === "" || s === "None" ? null : s;
}
function numero(v) {
  const s = valor(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function afectaAltura(p, alturaM) {
  if (alturaM === null || alturaM === void 0 || !Number.isFinite(alturaM)) return null;
  const refInf = valor(p.lowerReference);
  const refSup = valor(p.upperReference);
  if (refInf && refInf !== "AGL" || refSup && refSup !== "AGL") return null;
  const inferior = numero(p.lower) ?? 0;
  const superior = numero(p.upper);
  return alturaM > inferior && (superior === null || inferior < superior);
}
function vigenteAhora(p, ahora) {
  const t = ahora.getTime();
  const desde = [valor(p.validFrom), valor(p.startDateTime)].filter(Boolean).map((s) => Date.parse(s));
  const hasta = [valor(p.validTo), valor(p.endDateTime)].filter(Boolean).map((s) => Date.parse(s));
  if (desde.some((d) => Number.isFinite(d) && t < d)) return false;
  if (hasta.some((h) => Number.isFinite(h) && t > h)) return false;
  return true;
}
function zonaDesdeFeature(feature, capa, alturaM, ahora = /* @__PURE__ */ new Date()) {
  const p = feature.properties || {};
  const tipo = valor(p.type);
  const motivos = (valor(p.reasons) || "").split(/[,;\s]+/).filter(Boolean);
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
      hora_fin: valor(p.endTime)
    },
    mensaje_oficial: textoPlano(p.message),
    descripcion_oficial: textoPlano(p.description),
    contacto: { email: valor(p.email), telefono: valor(p.phone), web: valor(p.siteURL) },
    fuente: { proveedor: "ENAIRE", servicio: "servAIS SRV_UAS_ZG_V1", actualizado: valor(p.updateDateTime) }
  };
}
function accionesDe(zonas) {
  const acciones = [];
  for (const z of zonas) {
    if (z.general || !z.vigente_ahora || z.afecta_a_tu_altura === false) continue;
    const quien = z.nombre || z.id || "esta zona";
    if (z.tipo === "PROHIBITED") {
      acciones.push(`ENAIRE publica ${quien} como zona prohibida para UAS.`);
    } else if (z.tipo === "REQ_AUTHORIZATION" || z.tipo === "CONDITIONAL") {
      const canal = z.contacto.email || z.contacto.telefono || z.contacto.web;
      acciones.push(
        canal ? `${quien}: sigue el texto oficial de ENAIRE; contacto publicado: ${canal}.` : `${quien}: sigue el texto oficial de ENAIRE (no publica contacto).`
      );
    }
  }
  return acciones;
}
function urlCapa(capaId, lat, lon, margenGrados = 0.05, celdaGrados) {
  const r = (n) => Number(n.toFixed(6));
  let caja;
  if (celdaGrados && celdaGrados > 0) {
    const c = celdaGrados;
    const la = Math.floor(lat / c) * c;
    const lo = Math.floor(lon / c) * c;
    caja = [la, lo, la + c, lo + c];
  } else {
    const m = margenGrados;
    caja = [lat - m, lon - m, lat + m, lon + m];
  }
  const bbox = `${caja.map(r).join(",")},urn:ogc:def:crs:EPSG::4326`;
  const q = new URLSearchParams({
    service: "WFS",
    version: "2.0.0",
    request: "GetFeature",
    typeName: capaId,
    outputFormat: "GEOJSON",
    count: "500"
  });
  return `${ENAIRE_WFS}?${q.toString()}&BBOX=${bbox}`;
}
function coordenadasValidas(lat, lon) {
  return typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}
async function pedirCapa(url, f, timeoutMs) {
  const ctrl = new AbortController();
  const temporizador = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await f(url, { signal: ctrl.signal });
    const texto = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let json;
    try {
      json = JSON.parse(texto);
    } catch {
      throw new Error(texto.includes("ExceptionReport") ? "ENAIRE rechaz\xF3 la consulta" : "respuesta no v\xE1lida");
    }
    if (!Array.isArray(json.features)) throw new Error("respuesta sin features");
    return json.features;
  } finally {
    clearTimeout(temporizador);
  }
}
async function consultarZonas(op) {
  const { lat, lon } = op;
  const alturaM = op.alturaM ?? null;
  if (!coordenadasValidas(lat, lon)) throw new Error("coordenadas_no_validas");
  const f = op.fetchImpl ?? fetch;
  const ahora = op.ahora ?? /* @__PURE__ */ new Date();
  const timeoutMs = op.timeoutMs ?? 1e4;
  const respuestas = await Promise.allSettled(
    CAPAS.map((c) => pedirCapa(urlCapa(c.id, lat, lon, op.margenGrados, op.celdaGrados), f, timeoutMs))
  );
  const zonas = [];
  const capas = respuestas.map((r, i) => {
    const c = CAPAS[i];
    if (r.status === "rejected") {
      const e = r.reason;
      return { capa: c.capa, etiqueta: c.etiqueta, ok: false, error: e?.name === "AbortError" ? "sin respuesta a tiempo" : String(e?.message || e) };
    }
    for (const feature of r.value) {
      if (puntoEnGeometria(lat, lon, feature.geometry)) zonas.push(zonaDesdeFeature(feature, c.capa, alturaM, ahora));
    }
    return {
      capa: c.capa,
      etiqueta: c.etiqueta,
      ok: true,
      error: null,
      ...op.incluirGeometrias ? { geojson: { type: "FeatureCollection", features: r.value } } : {}
    };
  });
  const vistas = /* @__PURE__ */ new Set();
  for (let i = zonas.length - 1; i >= 0; i--) {
    const z = zonas[i];
    const clave = [z.capa, z.id, z.tipo, z.limite_inferior.m, z.limite_superior.m, z.mensaje_oficial].join("|");
    if (vistas.has(clave)) zonas.splice(i, 1);
    else vistas.add(clave);
  }
  const fallidas = capas.filter((c) => !c.ok).length;
  const resultado = fallidas === capas.length ? "no_consultado" : fallidas > 0 ? "incompleto" : zonas.length > 0 ? "zonas_encontradas" : "sin_zonas_publicadas";
  zonas.sort((a, b) => Number(a.general) - Number(b.general) || Number(b.afecta_a_tu_altura === true) - Number(a.afecta_a_tu_altura === true));
  return {
    consulta: { lat, lon, altura_m: alturaM },
    resultado,
    autorizacion: "no_evaluada",
    zonas: resultado === "no_consultado" ? [] : zonas,
    acciones: accionesDe(zonas),
    capas,
    consultado: ahora.toISOString(),
    fuente: { ...FUENTE },
    aviso_legal: AVISO_LEGAL
  };
}
export {
  AVISO_LEGAL,
  CAPAS,
  ENAIRE_WFS,
  FUENTE,
  TIPOS,
  accionesDe,
  consultarZonas,
  coordenadasValidas,
  puntoEnGeometria,
  textoPlano,
  urlCapa,
  zonaDesdeFeature
};
