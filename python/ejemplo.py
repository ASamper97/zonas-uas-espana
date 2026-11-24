"""Ejemplo: python python/ejemplo.py 40.0 -3.0 60"""
import sys

from zonas_uas import consultar_zonas

lat, lon, altura = (float(x) for x in (sys.argv[1:4] if len(sys.argv) >= 4 else (40.0, -3.0, 60)))
r = consultar_zonas(lat, lon, altura_m=altura)

print(f"Resultado: {r['resultado']}")
for z in r["zonas"]:
    afecta = "compruébalo" if z["afecta_a_tu_altura"] is None else ("AFECTA" if z["afecta_a_tu_altura"] else "no afecta")
    general = ", aviso general" if z["general"] else ""
    print(f"- {z['nombre'] or z['id']} ({z['capa']}{general}) -> {afecta}")
for a in r["acciones"]:
    print(f"  · {a}")
print("\n" + r["aviso_legal"])
