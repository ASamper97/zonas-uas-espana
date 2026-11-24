"""Pruebas de zonas_uas con datos INVENTADOS (test/fixtures/zonas_ficticias.json). Sin red.

El fixture imita el formato GeoJSON de servAIS, pero no contiene datos de ENAIRE.

    python -m unittest discover -s python
"""
import json
import pathlib
import unittest

import zonas_uas as zu

FIXTURE = json.loads((pathlib.Path(__file__).resolve().parent.parent / "test" / "fixtures" / "zonas_ficticias.json").read_text(encoding="utf-8"))
ANILLO = (40.07, -3.07)
HUECO = (40.0, -3.0)
TODAS = ("Aero", "Urbano", "Infraestructuras")


def pedir_falso(falla=(), xml=()):
    def pedir(url, _timeout):
        capa = url.split("typeName=SRV_UAS_ZG_V1%3AZGUAS_")[1].split("&")[0]
        if capa in falla:
            raise OSError("red caída")
        if capa in xml:
            return "<ExceptionReport/>"
        return json.dumps({"Aero": FIXTURE["aero"], "Urbano": FIXTURE["urbano"], "Infraestructuras": FIXTURE["infraestructuras"]}[capa])
    return pedir


class PruebasZonas(unittest.TestCase):
    def test_huecos(self):
        test01 = next(f for f in FIXTURE["aero"]["features"] if f["properties"]["identifier"] == "TEST01")
        self.assertTrue(zu.punto_en_geometria(*ANILLO, test01["geometry"]))
        self.assertFalse(zu.punto_en_geometria(*HUECO, test01["geometry"]))

    def test_url_capa(self):
        url = zu.url_capa("SRV_UAS_ZG_V1:ZGUAS_Aero", 40.0, -3.0, 0.05)
        self.assertIn("outputFormat=GEOJSON", url)
        self.assertIn("typeName=SRV_UAS_ZG_V1%3AZGUAS_Aero", url)
        self.assertIn("BBOX=39.95,-3.05,40.05,-2.95,urn:ogc:def:crs:EPSG::4326", url)

    def test_test01_con_altura(self):
        r = zu.consultar_zonas(*ANILLO, altura_m=60, pedir=pedir_falso())
        self.assertEqual(r["resultado"], "zonas_encontradas")
        z = next(z for z in r["zonas"] if z["id"] == "TEST01")
        self.assertEqual(z["tipo"], "REQ_AUTHORIZATION")
        self.assertEqual(z["limite_inferior"], {"m": 45.0, "referencia": "AGL"})
        self.assertTrue(z["afecta_a_tu_altura"])
        self.assertEqual(z["contacto"]["email"], "coordinacion@ejemplo.invalid")
        self.assertEqual(z["mensaje_oficial"], "Texto ficticio para pruebas automáticas.\nDesde 45 m de altura, escriba al contacto de prueba.\nContacto: coordinacion@ejemplo.invalid")
        self.assertEqual(r["aviso_legal"], zu.AVISO_LEGAL)

    def test_por_debajo_no_afecta(self):
        r = zu.consultar_zonas(*ANILLO, altura_m=30, pedir=pedir_falso())
        self.assertFalse(next(z for z in r["zonas"] if z["id"] == "TEST01")["afecta_a_tu_altura"])

    def test_una_afecta_y_otra_no(self):
        r = zu.consultar_zonas(*ANILLO, altura_m=60, pedir=pedir_falso())
        test02 = next(z for z in r["zonas"] if z["id"] == "TEST02")
        self.assertFalse(test02["afecta_a_tu_altura"])
        self.assertEqual(test02["vigencia"]["hasta"], "2099-12-31T23:59:59")
        self.assertFalse(any(z["id"] == "TEST05" for z in r["zonas"]))  # fuera del punto
        self.assertTrue(any("ZONA DE PRUEBA 1" in a and "coordinacion@ejemplo.invalid" in a for a in r["acciones"]))
        self.assertFalse(any("ZONA DE PRUEBA 2" in a for a in r["acciones"]))

    def test_deduplica(self):
        r = zu.consultar_zonas(*ANILLO, altura_m=60, pedir=pedir_falso())
        self.assertEqual(sum(1 for z in r["zonas"] if z["id"] == "TEST03"), 1)
        self.assertEqual(sorted(z["id"] for z in r["zonas"]), ["TEST01", "TEST02", "TEST03", "TEST04"])

    def test_urbano_general(self):
        r = zu.consultar_zonas(*ANILLO, altura_m=60, pedir=pedir_falso())
        general = next(z for z in r["zonas"] if z["capa"] == "urbano")
        self.assertEqual(general["id"], "TEST04")
        self.assertTrue(general["general"])
        self.assertIs(r["zonas"][-1], general)  # los avisos generales, al final

    def test_autorizacion_y_fuente(self):
        for pedir in (pedir_falso(), pedir_falso(falla=TODAS)):
            r = zu.consultar_zonas(*ANILLO, altura_m=60, pedir=pedir)
            self.assertEqual(r["autorizacion"], "no_evaluada")
            self.assertEqual(r["fuente"], {"nombre": "ENAIRE", "servicio": "servAIS · zonas geográficas UAS",
                                           "consulta_oficial": "https://drones.enaire.es",
                                           "atribucion": "Fuente de los datos: ENAIRE. ENAIRE es titular de los derechos de propiedad intelectual e industrial de su sitio web y de su contenido, incluidos estos datos."})
            self.assertNotIn("permitid", json.dumps(r, ensure_ascii=False).lower())

    def test_no_consultado(self):
        r = zu.consultar_zonas(*ANILLO, pedir=pedir_falso(falla=TODAS))
        self.assertEqual(r["resultado"], "no_consultado")
        self.assertEqual(r["zonas"], [])

    def test_incompleto(self):
        r = zu.consultar_zonas(*ANILLO, pedir=pedir_falso(xml=("Aero",)))
        self.assertEqual(r["resultado"], "incompleto")
        self.assertEqual(next(c for c in r["capas"] if c["capa"] == "aeronautica")["error"], "ENAIRE rechazó la consulta")

    def test_coordenadas(self):
        with self.assertRaises(ValueError):
            zu.consultar_zonas(95, 1, pedir=pedir_falso())

    def test_texto_plano(self):
        self.assertEqual(zu.texto_plano("<p>Por encima de <b>45m</b>&nbsp;coordine</p><p>Contacto: a@b.es</p>"), "Por encima de 45m coordine\nContacto: a@b.es")
        self.assertIsNone(zu.texto_plano(""))

    def test_amsl_no_adivina(self):
        z = zu.zona_desde_feature({"properties": {"lowerReference": "AMSL", "upperReference": "AMSL", "lower": "0", "upper": "500"}}, "aeronautica", 50)
        self.assertIsNone(z["afecta_a_tu_altura"])


if __name__ == "__main__":
    unittest.main()
