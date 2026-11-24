"""zonas_uas — ¿Qué zonas geográficas UAS de ENAIRE afectan a un punto de España?

Versión en Python (solo biblioteca estándar) de la librería JavaScript
`zonas-uas-espana`. Misma lógica y mismas reglas:

  - Pide a servAIS (ENAIRE) en GEOJSON, con la BBOX en lat,lon y capas con prefijo.
  - Respeta los huecos de los polígonos.
  - Compara la altura solo con límites AGL; con AMSL devuelve None.
  - Si una capa no responde, el resultado lo dice: nunca «no hay zonas».

Licencia MIT · © 2026 Antonio Samper Sáez (ALTIUS · altius.dronemur.com).
AVISO: información orientativa a partir de los datos de ENAIRE. No es una
autorización de vuelo.
"""
from __future__ import annotations

import html
import json
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

ENAIRE_WFS = "https://servais.enaire.es/insignia/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer/WFSServer"

CAPAS = [
    {"id": "SRV_UAS_ZG_V1:ZGUAS_Aero", "capa": "aeronautica", "etiqueta": "Aeronáuticas"},
    {"id": "SRV_UAS_ZG_V1:ZGUAS_Infraestructuras", "capa": "infraestructuras", "etiqueta": "Infraestructuras"},
    {"id": "SRV_UAS_ZG_V1:ZGUAS_Urbano", "capa": "urbano", "etiqueta": "Entornos urbanos"},
]

TIPOS = {
    "PROHIBITED": "ENAIRE la publica como zona prohibida para UAS.",
    "REQ_AUTHORIZATION": "ENAIRE indica que hace falta autorización o coordinación previa; su texto oficial dice con quién y en qué condiciones.",
    "CONDITIONAL": "ENAIRE la publica como zona con condiciones; su texto oficial dice cuáles.",
    "NO_RESTRICTION": "ENAIRE la publica sin restricción para UAS.",
}

AVISO_LEGAL = (
    "Información orientativa elaborada a partir de los datos que ENAIRE publica sobre zonas geográficas UAS. "
    "No es una autorización de vuelo, ni una evaluación de seguridad operacional, ni confirma que una operación "
    "concreta pueda hacerse legalmente. Que una consulta no detecte zonas no quiere decir que el vuelo esté autorizado. "
    "Antes de cada vuelo, el operador UAS debe comprobar la información aeronáutica oficial vigente (drones.enaire.es), "
    "los NOTAM y las restricciones temporales, y cumplir el Reglamento de Ejecución (UE) 2019/947, el RD 517/2024 y el "
    "resto de normativa aplicable. ALTIUS no sustituye a las autoridades aeronáuticas ni emite autorizaciones."
)

# De dónde salen los datos. Va en cada resultado: quien lo muestre debe citar a ENAIRE como fuente.
FUENTE = {
    "nombre": "ENAIRE",
    "servicio": "servAIS · zonas geográficas UAS",
    "consulta_oficial": "https://drones.enaire.es",
    "atribucion": "Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos.",
}


# ─── Geometría ────────────────────────────────────────────────────────────────

def _en_anillo(lon: float, lat: float, anillo) -> bool:
    dentro = False
    j = len(anillo) - 1
    for i in range(len(anillo)):
        xi, yi = anillo[i][0], anillo[i][1]
        xj, yj = anillo[j][0], anillo[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def _en_poligono(lon, lat, poligono) -> bool:
    if not poligono or not _en_anillo(lon, lat, poligono[0]):
        return False
    return not any(_en_anillo(lon, lat, hueco) for hueco in poligono[1:])


def punto_en_geometria(lat: float, lon: float, geometria) -> bool:
    """¿Está el punto dentro de un Polygon o MultiPolygon GeoJSON (con huecos)?"""
    if not geometria:
        return False
    if geometria.get("type") == "Polygon":
        return _en_poligono(lon, lat, geometria["coordinates"])
    if geometria.get("type") == "MultiPolygon":
        return any(_en_poligono(lon, lat, p) for p in geometria["coordinates"])
    return False


def _extension_grados(geometria) -> float:
    if not geometria:
        return 0.0
    t = geometria.get("type")
    poligonos = [geometria["coordinates"]] if t == "Polygon" else geometria.get("coordinates", []) if t == "MultiPolygon" else []
    xs = [p[0] for pol in poligonos for p in (pol[0] if pol else [])]
    ys = [p[1] for pol in poligonos for p in (pol[0] if pol else [])]
    return max(max(xs) - min(xs), max(ys) - min(ys)) if xs else 0.0


# ─── Texto y valores ──────────────────────────────────────────────────────────

def texto_plano(valor) -> str | None:
    """HTML de ENAIRE → texto plano, conservando los párrafos."""
    if not isinstance(valor, str) or not valor.strip():
        return None
    t = re.sub(r"<\s*br\s*/?>", "\n", valor, flags=re.I)
    t = re.sub(r"</\s*p\s*>", "\n", t, flags=re.I)
    t = re.sub(r"<[^>]*>", "", t)
    t = html.unescape(t).replace("\xa0", " ")
    lineas = [re.sub(r"\s+", " ", l).strip() for l in t.split("\n")]
    salida = "\n".join(l for l in lineas if l)
    return salida or None


def _valor(v):
    if v is None:
        return None
    s = str(v).strip()
    return None if s in ("", "None") else s


def _numero(v):
    s = _valor(v)
    try:
        return float(s) if s is not None else None
    except ValueError:
        return None


def _fecha(s):
    try:
        d = datetime.fromisoformat(s)
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


# ─── Una zona ─────────────────────────────────────────────────────────────────

def _afecta_altura(p, altura_m):
    if altura_m is None:
        return None
    ref_inf, ref_sup = _valor(p.get("lowerReference")), _valor(p.get("upperReference"))
    if (ref_inf and ref_inf != "AGL") or (ref_sup and ref_sup != "AGL"):
        return None
    inferior = _numero(p.get("lower")) or 0.0
    superior = _numero(p.get("upper"))
    return altura_m > inferior and (superior is None or inferior < superior)


def _vigente(p, ahora):
    for clave in ("validFrom", "startDateTime"):
        d = _fecha(_valor(p.get(clave)))
        if d and ahora < d:
            return False
    for clave in ("validTo", "endDateTime"):
        d = _fecha(_valor(p.get(clave)))
        if d and ahora > d:
            return False
    return True


def zona_desde_feature(feature, capa: str, altura_m=None, ahora=None) -> dict:
    p = feature.get("properties") or {}
    ahora = ahora or datetime.now(timezone.utc)
    tipo = _valor(p.get("type"))
    return {
        "id": _valor(p.get("identifier")),
        "nombre": _valor(p.get("name")),
        "capa": capa,
        "tipo": tipo,
        "tipo_explicado": TIPOS.get(tipo) if tipo else None,
        "motivos": [m for m in re.split(r"[,;\s]+", _valor(p.get("reasons")) or "") if m],
        "general": capa == "urbano" and _extension_grados(feature.get("geometry")) > 1,
        "limite_inferior": {"m": _numero(p.get("lower")), "referencia": _valor(p.get("lowerReference"))},
        "limite_superior": {"m": _numero(p.get("upper")), "referencia": _valor(p.get("upperReference"))},
        "afecta_a_tu_altura": _afecta_altura(p, altura_m),
        "vigente_ahora": _vigente(p, ahora),
        "vigencia": {
            "desde": _valor(p.get("validFrom")) or _valor(p.get("startDateTime")),
            "hasta": _valor(p.get("validTo")) or _valor(p.get("endDateTime")),
            "dias": _valor(p.get("day")),
            "hora_inicio": _valor(p.get("startTime")),
            "hora_fin": _valor(p.get("endTime")),
        },
        "mensaje_oficial": texto_plano(p.get("message")),
        "descripcion_oficial": texto_plano(p.get("description")),
        "contacto": {"email": _valor(p.get("email")), "telefono": _valor(p.get("phone")), "web": _valor(p.get("siteURL"))},
        "fuente": {"proveedor": "ENAIRE", "servicio": "servAIS SRV_UAS_ZG_V1", "actualizado": _valor(p.get("updateDateTime"))},
    }


def acciones_de(zonas) -> list[str]:
    """Lo que hay que hacer, deducido SOLO de lo que publica ENAIRE."""
    acciones = []
    for z in zonas:
        if z["general"] or not z["vigente_ahora"] or z["afecta_a_tu_altura"] is False:
            continue
        quien = z["nombre"] or z["id"] or "esta zona"
        if z["tipo"] == "PROHIBITED":
            acciones.append(f"ENAIRE publica {quien} como zona prohibida para UAS.")
        elif z["tipo"] in ("REQ_AUTHORIZATION", "CONDITIONAL"):
            c = z["contacto"]
            canal = c["email"] or c["telefono"] or c["web"]
            acciones.append(f"{quien}: sigue el texto oficial de ENAIRE; contacto publicado: {canal}." if canal
                            else f"{quien}: sigue el texto oficial de ENAIRE (no publica contacto).")
    return acciones


# ─── Consulta ─────────────────────────────────────────────────────────────────

def url_capa(capa_id: str, lat: float, lon: float, margen_grados: float = 0.05) -> str:
    """URL de una capa para una caja alrededor del punto (BBOX en lat,lon)."""
    r = lambda n: round(n, 6)
    bbox = f"{r(lat - margen_grados)},{r(lon - margen_grados)},{r(lat + margen_grados)},{r(lon + margen_grados)},urn:ogc:def:crs:EPSG::4326"
    q = urllib.parse.urlencode({"service": "WFS", "version": "2.0.0", "request": "GetFeature",
                                "typeName": capa_id, "outputFormat": "GEOJSON", "count": "500"})
    return f"{ENAIRE_WFS}?{q}&BBOX={bbox}"


def _pedir_capa_red(url: str, timeout_s: float):
    req = urllib.request.Request(url, headers={"User-Agent": "zonas-uas-espana-python/0.1"})
    with urllib.request.urlopen(req, timeout=timeout_s) as res:
        return res.read().decode("utf-8")


def _features(texto: str):
    try:
        datos = json.loads(texto)
    except json.JSONDecodeError:
        raise RuntimeError("ENAIRE rechazó la consulta" if "ExceptionReport" in texto else "respuesta no válida")
    if not isinstance(datos.get("features"), list):
        raise RuntimeError("respuesta sin features")
    return datos["features"]


def consultar_zonas(lat: float, lon: float, altura_m: float | None = None, margen_grados: float = 0.05,
                    timeout_s: float = 10.0, pedir=None, ahora=None) -> dict:
    """Consulta las tres capas de ENAIRE y devuelve las zonas que afectan al punto.

    `pedir(url, timeout_s) -> str` permite sustituir la red (pruebas, caché propia).
    """
    if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and -90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("coordenadas_no_validas")
    pedir = pedir or _pedir_capa_red
    ahora = ahora or datetime.now(timezone.utc)

    def una(capa):
        try:
            return capa, _features(pedir(url_capa(capa["id"], lat, lon, margen_grados), timeout_s)), None
        except Exception as e:  # noqa: BLE001 — cualquier fallo de una capa se informa, no se oculta
            return capa, None, str(e) or e.__class__.__name__

    with ThreadPoolExecutor(max_workers=len(CAPAS)) as ex:
        respuestas = list(ex.map(una, CAPAS))

    zonas, capas, vistas = [], [], set()
    for capa, features, error in respuestas:
        capas.append({"capa": capa["capa"], "etiqueta": capa["etiqueta"], "ok": error is None, "error": error})
        for f in features or []:
            if punto_en_geometria(lat, lon, f.get("geometry")):
                z = zona_desde_feature(f, capa["capa"], altura_m, ahora)
                clave = (z["capa"], z["id"], z["tipo"], z["limite_inferior"]["m"], z["limite_superior"]["m"], z["mensaje_oficial"])
                if clave not in vistas:
                    vistas.add(clave)
                    zonas.append(z)

    fallidas = sum(1 for c in capas if not c["ok"])
    if fallidas == len(capas):
        resultado = "no_consultado"
    elif fallidas:
        resultado = "incompleto"
    else:
        resultado = "zonas_encontradas" if zonas else "sin_zonas_publicadas"

    zonas.sort(key=lambda z: (z["general"], z["afecta_a_tu_altura"] is not True))
    return {
        "consulta": {"lat": lat, "lon": lon, "altura_m": altura_m},
        "resultado": resultado,
        "autorizacion": "no_evaluada",
        "zonas": [] if resultado == "no_consultado" else zonas,
        "acciones": acciones_de(zonas),
        "capas": capas,
        "consultado": ahora.isoformat(),
        "fuente": dict(FUENTE),
        "aviso_legal": AVISO_LEGAL,
    }
