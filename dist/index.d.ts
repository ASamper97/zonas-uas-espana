export declare const ENAIRE_WFS = "https://servais.enaire.es/insignia/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer/WFSServer";
export type NombreCapa = "aeronautica" | "infraestructuras" | "urbano";
export interface CapaZonas {
    id: string;
    capa: NombreCapa;
    etiqueta: string;
}
export declare const CAPAS: CapaZonas[];
/** Qué significa cada `type` de ENAIRE (ED‑269). Siempre atribuido a ENAIRE:
 *  el detalle está en su texto oficial, que va en cada zona. */
export declare const TIPOS: Record<string, string>;
export declare const AVISO_LEGAL: string;
/** De dónde salen los datos. Va en cada resultado: quien lo muestre debe citar a ENAIRE como fuente. */
export declare const FUENTE: {
    readonly nombre: "ENAIRE";
    readonly servicio: "servAIS · zonas geográficas UAS";
    readonly consulta_oficial: "https://drones.enaire.es";
    readonly atribucion: "Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos.";
};
interface Geometria {
    type: string;
    coordinates: unknown;
}
/** ¿Está el punto (lat, lon) dentro de un Polygon o MultiPolygon GeoJSON? */
export declare function puntoEnGeometria(lat: number, lon: number, geometria: Geometria | null | undefined): boolean;
/** HTML de ENAIRE → texto plano, sin perder los saltos de párrafo. */
export declare function textoPlano(html: unknown): string | null;
export interface Zona {
    id: string | null;
    nombre: string | null;
    capa: NombreCapa;
    tipo: string | null;
    tipo_explicado: string | null;
    motivos: string[];
    /** Zona publicada para todo un territorio (p. ej. «compruebe si es entorno urbano»), no un sitio concreto. */
    general: boolean;
    limite_inferior: {
        m: number | null;
        referencia: string | null;
    };
    limite_superior: {
        m: number | null;
        referencia: string | null;
    };
    /** Con los límites publicados y la altura pedida. null = no se puede saber (sin altura, o límites no AGL). */
    afecta_a_tu_altura: boolean | null;
    /** Según las fechas de validez publicadas. El horario diario va en `vigencia` y no se evalúa. */
    vigente_ahora: boolean;
    vigencia: {
        desde: string | null;
        hasta: string | null;
        dias: string | null;
        hora_inicio: string | null;
        hora_fin: string | null;
    };
    mensaje_oficial: string | null;
    descripcion_oficial: string | null;
    contacto: {
        email: string | null;
        telefono: string | null;
        web: string | null;
    };
    fuente: {
        proveedor: "ENAIRE";
        servicio: string;
        actualizado: string | null;
    };
}
export declare function zonaDesdeFeature(feature: {
    properties?: Record<string, unknown>;
    geometry?: Geometria;
}, capa: NombreCapa, alturaM: number | null | undefined, ahora?: Date): Zona;
/** Lo que el operador tiene que hacer, deducido SOLO de lo que publica ENAIRE. */
export declare function accionesDe(zonas: Zona[]): string[];
/** URL de una capa para una caja alrededor del punto. BBOX en lat,lon (ver cabecera).
 *  Con `celdaGrados`, la caja es la celda de una rejilla fija que contiene el punto:
 *  todos los puntos de la misma celda piden la MISMA URL, y así se puede cachear. */
export declare function urlCapa(capaId: string, lat: number, lon: number, margenGrados?: number, celdaGrados?: number): string;
export type Resultado = "zonas_encontradas" | "sin_zonas_publicadas" | "incompleto" | "no_consultado";
export interface ResultadoCapa {
    capa: NombreCapa;
    etiqueta: string;
    ok: boolean;
    error: string | null;
    /** Solo con `incluirGeometrias`: el GeoJSON de la capa, para pintarlo en un mapa. */
    geojson?: {
        type: "FeatureCollection";
        features: unknown[];
    };
}
export interface ResultadoZonas {
    consulta: {
        lat: number;
        lon: number;
        altura_m: number | null;
    };
    resultado: Resultado;
    /** Siempre "no_evaluada": la librería no evalúa ni concede autorizaciones de vuelo. */
    autorizacion: "no_evaluada";
    zonas: Zona[];
    acciones: string[];
    capas: ResultadoCapa[];
    consultado: string;
    fuente: typeof FUENTE;
    aviso_legal: string;
}
export interface OpcionesConsulta {
    lat: number;
    lon: number;
    alturaM?: number | null;
    margenGrados?: number;
    /** Rejilla fija para la caja de consulta (ver urlCapa). La API usa 0.02 (~2 km) para cachear. */
    celdaGrados?: number;
    timeoutMs?: number;
    incluirGeometrias?: boolean;
    fetchImpl?: typeof fetch;
    ahora?: Date;
}
export declare function coordenadasValidas(lat: unknown, lon: unknown): boolean;
export declare function consultarZonas(op: OpcionesConsulta): Promise<ResultadoZonas>;
export {};
