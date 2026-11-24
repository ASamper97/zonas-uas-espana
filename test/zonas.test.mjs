// Pruebas con datos INVENTADOS (test/fixtures/zonas_ficticias.json) que imitan el
// formato GeoJSON de servAIS: TEST01 (con un hueco en el centro), TEST02 (empieza a
// 90 m), TEST03 (partida en dos features iguales), TEST05 (lejos del punto) y la zona
// general TEST04. No son datos de ENAIRE. Sin red: se simula la respuesta del servicio.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consultarZonas, puntoEnGeometria, urlCapa, textoPlano, zonaDesdeFeature, AVISO_LEGAL, FUENTE } from '../dist/index.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/zonas_ficticias.json', import.meta.url), 'utf8'));
const EN_EL_ANILLO = { lat: 40.07, lon: -3.07 };
const EN_EL_HUECO = { lat: 40.0, lon: -3.0 };

function fetchFalso({ falla = [], xml = [] } = {}) {
  return async (url) => {
    const capa = decodeURIComponent(url).match(/typeName=SRV_UAS_ZG_V1:ZGUAS_(\w+)/)?.[1];
    if (falla.includes(capa)) throw new Error('red caída');
    if (xml.includes(capa)) return new Response('<ExceptionReport/>', { status: 200 });
    const datos = { Aero: fixture.aero, Urbano: fixture.urbano, Infraestructuras: fixture.infraestructuras }[capa];
    return new Response(JSON.stringify(datos), { status: 200 });
  };
}

describe('urlCapa', () => {
  test('pide GEOJSON, con prefijo de capa y BBOX en lat,lon', () => {
    const url = decodeURIComponent(urlCapa('SRV_UAS_ZG_V1:ZGUAS_Aero', 40.0, -3.0, 0.05));
    assert.match(url, /outputFormat=GEOJSON/);
    assert.match(url, /typeName=SRV_UAS_ZG_V1:ZGUAS_Aero/);
    assert.match(url, /BBOX=39\.95,-3\.05,40\.05,-2\.95,urn:ogc:def:crs:EPSG::4326/);
  });
  test('con rejilla, dos puntos de la misma celda piden la misma URL', () => {
    const a = urlCapa('SRV_UAS_ZG_V1:ZGUAS_Aero', 40.0012, -3.0011, 0.05, 0.02);
    const b = urlCapa('SRV_UAS_ZG_V1:ZGUAS_Aero', 40.0188, -3.0105, 0.05, 0.02);
    assert.equal(a, b);
  });
});

describe('puntoEnGeometria', () => {
  const test01 = fixture.aero.features.find((f) => f.properties.identifier === 'TEST01');
  test('respeta los huecos del polígono', () => {
    assert.equal(puntoEnGeometria(EN_EL_ANILLO.lat, EN_EL_ANILLO.lon, test01.geometry), true);
    assert.equal(puntoEnGeometria(EN_EL_HUECO.lat, EN_EL_HUECO.lon, test01.geometry), false);
  });
});

describe('textoPlano', () => {
  test('quita el HTML y conserva los párrafos', () => {
    assert.equal(textoPlano('<p>Por encima de <b>45m</b>&nbsp;coordine</p><p>Contacto: a@b.es</p>'), 'Por encima de 45m coordine\nContacto: a@b.es');
    assert.equal(textoPlano(''), null);
  });
});

describe('consultarZonas', () => {
  test('encuentra TEST01 con texto oficial, contacto y si afecta a la altura', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, alturaM: 60, fetchImpl: fetchFalso() });
    assert.equal(r.resultado, 'zonas_encontradas');
    const z = r.zonas.find((x) => x.id === 'TEST01');
    assert.equal(z.tipo, 'REQ_AUTHORIZATION');
    assert.deepEqual(z.limite_inferior, { m: 45, referencia: 'AGL' });
    assert.equal(z.afecta_a_tu_altura, true);
    assert.equal(z.contacto.email, 'coordinacion@ejemplo.invalid');
    assert.equal(z.mensaje_oficial, 'Texto ficticio para pruebas automáticas.\nDesde 45 m de altura, escriba al contacto de prueba.\nContacto: coordinacion@ejemplo.invalid');
    assert.equal(r.aviso_legal, AVISO_LEGAL);
  });
  test('por debajo del límite inferior no afecta', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, alturaM: 30, fetchImpl: fetchFalso() });
    assert.equal(r.zonas.find((x) => x.id === 'TEST01').afecta_a_tu_altura, false);
  });
  test('en la misma consulta, una zona afecta y otra no; la que no, no genera acción', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, alturaM: 60, fetchImpl: fetchFalso() });
    const test02 = r.zonas.find((x) => x.id === 'TEST02');
    assert.equal(test02.afecta_a_tu_altura, false);
    assert.equal(test02.vigencia.hasta, '2099-12-31T23:59:59');
    assert.equal(r.zonas.find((x) => x.id === 'TEST05'), undefined); // fuera del punto
    assert.ok(r.acciones.some((a) => a.includes('ZONA DE PRUEBA 1') && a.includes('coordinacion@ejemplo.invalid')));
    assert.ok(!r.acciones.some((a) => a.includes('ZONA DE PRUEBA 2')));
  });
  test('una zona partida en dos features iguales sale una sola vez', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, alturaM: 60, fetchImpl: fetchFalso() });
    assert.equal(r.zonas.filter((x) => x.id === 'TEST03').length, 1);
    assert.deepEqual(r.zonas.map((x) => x.id).sort(), ['TEST01', 'TEST02', 'TEST03', 'TEST04']);
  });
  test('la capa Urbano sale como aviso general', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, alturaM: 60, fetchImpl: fetchFalso() });
    const general = r.zonas.find((x) => x.capa === 'urbano');
    assert.equal(general.id, 'TEST04');
    assert.equal(general.general, true);
    assert.equal(r.zonas.at(-1), general); // los avisos generales, al final
  });
  test('el resultado dice que no evalúa la autorización y cita la fuente', async () => {
    for (const fetchImpl of [fetchFalso(), fetchFalso({ falla: ['Aero', 'Urbano', 'Infraestructuras'] })]) {
      const r = await consultarZonas({ ...EN_EL_ANILLO, alturaM: 60, fetchImpl });
      assert.equal(r.autorizacion, 'no_evaluada');
      assert.deepEqual(r.fuente, { nombre: 'ENAIRE', servicio: 'servAIS · zonas geográficas UAS', consulta_oficial: 'https://drones.enaire.es', atribucion: 'Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos.' });
      assert.deepEqual(r.fuente, FUENTE);
      assert.doesNotMatch(JSON.stringify(r), /permitid/i);
    }
  });
  test('si no responde ninguna capa: no_consultado (nunca «sin zonas»)', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, fetchImpl: fetchFalso({ falla: ['Aero', 'Urbano', 'Infraestructuras'] }) });
    assert.equal(r.resultado, 'no_consultado');
    assert.deepEqual(r.zonas, []);
  });
  test('si ENAIRE rechaza una capa: incompleto', async () => {
    const r = await consultarZonas({ ...EN_EL_ANILLO, fetchImpl: fetchFalso({ xml: ['Aero'] }) });
    assert.equal(r.resultado, 'incompleto');
    assert.equal(r.capas.find((c) => c.capa === 'aeronautica').error, 'ENAIRE rechazó la consulta');
  });
  test('rechaza coordenadas no válidas', async () => {
    await assert.rejects(consultarZonas({ lat: 95, lon: 1, fetchImpl: fetchFalso() }), /coordenadas_no_validas/);
  });
});

describe('zonaDesdeFeature', () => {
  test('límites AMSL: no se adivina la altura', () => {
    const z = zonaDesdeFeature({ properties: { lowerReference: 'AMSL', upperReference: 'AMSL', lower: '0', upper: '500' } }, 'aeronautica', 50);
    assert.equal(z.afecta_a_tu_altura, null);
  });
});
