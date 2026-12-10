# zonas-uas-espana

**¿Qué zonas geográficas UAS de ENAIRE afectan a un punto de España, a la altura a la que voy a volar?**

Una librería sin dependencias, en **JavaScript/TypeScript** y en **Python**, que pregunta en tiempo real al servicio oficial **servAIS de ENAIRE** y te devuelve, para un punto y una altura:

- las zonas que lo contienen (aeronáuticas, infraestructuras y el aviso general de entorno urbano);
- el **texto oficial de ENAIRE** tal cual, sin HTML;
- los límites de altura y **si afectan a tu altura** (solo cuando se puede saber);
- la vigencia, el contacto que publica ENAIRE para coordinar y la fecha de la última actualización.

> ⚠️ **Aviso legal.** Información orientativa elaborada a partir de los datos que ENAIRE publica sobre zonas geográficas UAS. No es una autorización de vuelo, ni una evaluación de seguridad operacional, ni confirma que una operación concreta pueda hacerse legalmente. Que una consulta no detecte zonas no quiere decir que el vuelo esté autorizado. Antes de cada vuelo, el operador UAS debe comprobar la información aeronáutica oficial vigente (drones.enaire.es), los NOTAM y las restricciones temporales, y cumplir el Reglamento de Ejecución (UE) 2019/947, el RD 517/2024 y el resto de normativa aplicable. ALTIUS no sustituye a las autoridades aeronáuticas ni emite autorizaciones.
>
> Los datos son de **ENAIRE**: cítalos como fuente (ver [Datos de ENAIRE](#datos-de-enaire)).

## Por qué existe
Consultar servAIS bien tiene trampas que no están a la vista. Las descubrimos cuando nuestro propio verificador decía «vuelo permitido» en todas partes:

| Trampa | Lo que hace esta librería |
|---|---|
| `outputFormat=application/json` da error | Pide `GEOJSON` |
| Con `EPSG::4326` en WFS 2.0, la BBOX va **lat,lon**, pero el GeoJSON vuelve como `[lon, lat]` | Lo hace bien en los dos sentidos |
| Las capas llevan prefijo (`SRV_UAS_ZG_V1:ZGUAS_Aero`) y la de Medioambiente ya no está | Usa las tres capas que existen |
| Hay polígonos **con huecos** (el centro de la zona no forma parte de ella) | Los respeta |
| La capa Urbano es **una zona general para todo un territorio**, no los núcleos uno a uno | La marca como `general: true` (aviso) |
| Muchos límites vienen en **AMSL** (sobre el nivel del mar) | No adivina: `afecta_a_tu_altura: null` |
| Si una consulta falla, es fácil acabar con «no hay zonas» | Devuelve `incompleto` o `no_consultado`, y `autorizacion: "no_evaluada"` siempre |

## JavaScript / TypeScript
Funciona en Node 18+, Deno, Bun y el navegador (ENAIRE permite CORS).

```js
import { consultarZonas } from 'zonas-uas-espana';

const r = await consultarZonas({ lat: 40.0, lon: -3.0, alturaM: 60 });
if (r.resultado === 'no_consultado') {
  // ENAIRE no ha respondido: NO significa que se pueda volar.
}
for (const z of r.zonas) console.log(z.nombre, z.afecta_a_tu_altura, z.contacto.email);
```

Ejemplo de línea de comandos: `node examples/consulta.mjs 40.0 -3.0 60`

## Python
Solo biblioteca estándar (3.9+). Copia `python/zonas_uas.py` a tu proyecto.

```python
from zonas_uas import consultar_zonas

r = consultar_zonas(40.0, -3.0, altura_m=60)
for z in r["zonas"]:
    print(z["nombre"], z["afecta_a_tu_altura"], z["contacto"]["email"])
```

Ejemplo: `python python/ejemplo.py 40.0 -3.0 60`

## Qué devuelve (resumido)
Forma del resultado, con valores **inventados** (no es una respuesta real de ENAIRE):

```json
{
  "resultado": "zonas_encontradas",
  "autorizacion": "no_evaluada",
  "zonas": [{
    "id": "TEST01",
    "nombre": "ZONA DE PRUEBA 1",
    "capa": "aeronautica",
    "tipo": "REQ_AUTHORIZATION",
    "limite_inferior": { "m": 45, "referencia": "AGL" },
    "afecta_a_tu_altura": true,
    "mensaje_oficial": "Texto que publica ENAIRE para esa zona, sin HTML",
    "contacto": { "email": "coordinacion@ejemplo.invalid" }
  }],
  "acciones": ["ZONA DE PRUEBA 1: sigue el texto oficial de ENAIRE; contacto publicado: coordinacion@ejemplo.invalid."],
  "capas": [{ "capa": "aeronautica", "ok": true }],
  "fuente": { "nombre": "ENAIRE", "servicio": "servAIS · zonas geográficas UAS", "consulta_oficial": "https://drones.enaire.es", "atribucion": "Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos." },
  "aviso_legal": "…"
}
```

`resultado` puede ser `zonas_encontradas`, `sin_zonas_publicadas`, `incompleto` (alguna capa no respondió) o `no_consultado`. `autorizacion` es siempre `"no_evaluada"`: la librería no evalúa ni concede autorizaciones de vuelo, y `sin_zonas_publicadas` no quiere decir que el vuelo esté autorizado.

## Datos de ENAIRE
- La librería **consulta en directo** el servicio público servAIS de ENAIRE en cada llamada; no guarda ni redistribuye sus datos.
- Este repositorio **no incluye datos de ENAIRE**. Las pruebas usan datos **inventados** (`test/fixtures/zonas_ficticias.json`) con el mismo formato GeoJSON que devuelve el servicio.
- Quien use la librería debe **respetar las condiciones de uso de ENAIRE** y **citar a ENAIRE como fuente** de los datos que muestre (cada resultado lo lleva en `fuente`).

ENAIRE permite el acceso gratuito a su servicio de datos siempre que se cumpla su [aviso legal](https://www.enaire.es/aviso_legal), se la nombre como fuente y se indique que es titular de los derechos de propiedad intelectual e industrial. Si muestras los datos, enseña el campo `fuente.atribucion` tal cual.

## Lo que todavía no hace
- NOTAM ni zonas temporales que no estén en servAIS.
- Zonas medioambientales (ya no están en este servicio).
- Áreas o recorridos: de momento, un punto.
- Otros países.
- Decir qué categoría (A1/A2/A3/STS) necesita tu operación.

## ¿Prefieres no mantenerlo tú?
La misma consulta está disponible como **API de ALTIUS**: con caché, claves de acceso y servidor MCP para agentes de IA. → [altius.dronemur.com/desarrolladores/api-zonas](https://altius.dronemur.com/desarrolladores/api-zonas/)

## Servidor MCP para asistentes de IA
Para que Claude, ChatGPT, Cursor o tu propio agente respondan «¿puedo volar aquí?» con los datos de ENAIRE, conecta el servidor MCP remoto de ALTIUS (publicado en el [registro oficial de MCP](https://registry.modelcontextprotocol.io) como `io.github.ASamper97/altius-zonas`, definido en [`server.json`](server.json)). **No necesita clave**: basta con pegar la dirección `https://altius.dronemur.com/mcp` en tu asistente (hasta 50 consultas por conversación). Con una clave gratuita tienes 500 consultas al mes: [altius.dronemur.com/desarrolladores/api-zonas](https://altius.dronemur.com/desarrolladores/api-zonas/). Guía paso a paso para no programadores: [altius.dronemur.com/desarrolladores](https://altius.dronemur.com/desarrolladores/#asistente).

```bash
claude mcp add --transport http altius-zonas https://altius.dronemur.com/mcp

# Con clave (opcional, 500 consultas al mes):
claude mcp add --transport http altius-zonas https://altius.dronemur.com/mcp --header "Authorization: Bearer alz_tu_clave"
```

Herramientas: `consultar_zonas_lugar` (un municipio, pueblo o calle de España) y `consultar_zonas_coordenadas` (latitud y longitud). Es información orientativa: ninguna respuesta es una autorización de vuelo.

**English:** remote MCP server (streamable HTTP) with ENAIRE's official UAS geographic zones for any place or point in Spain. No key needed: add `https://altius.dronemur.com/mcp` to your assistant (up to 50 queries per conversation). Optional free API key for 500 calls/month (header `Authorization: Bearer alz_…`). OpenAPI spec of the REST API: [altius.dronemur.com/openapi.json](https://altius.dronemur.com/openapi.json).

## Pruebas
```bash
npm test                                   # JavaScript (node:test, sin red)
python -m unittest discover -s python      # Python (sin red)
```
Las pruebas usan datos inventados (`test/fixtures/zonas_ficticias.json`), no datos de ENAIRE.

## Licencia
Código: [MIT](LICENSE) © 2026 Antonio Samper Sáez (ALTIUS). Los **datos** que devuelve son de **ENAIRE** y se rigen por sus condiciones.

---

**English, in short:** zero-dependency JS/TS and Python library that queries ENAIRE's official servAIS WFS for the UAS geographical zones affecting a point in Spain at a given flight height, handling polygon holes, AGL vs AMSL limits, the generic "urban" zone and partial failures (it never turns a failed query into "no zones"). Informational only, not a flight authorization (`autorizacion: "no_evaluada"`). The repository contains no ENAIRE data: tests use made-up data. Respect ENAIRE's terms of use and credit ENAIRE as the source.
