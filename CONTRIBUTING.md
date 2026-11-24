# Cómo contribuir

Gracias por querer mejorarla. Unas reglas sencillas:

1. **Nunca inventes normas.** La librería devuelve lo que publica ENAIRE. Si quieres añadir interpretación (categorías, permisos), abre antes una *issue* con la fuente oficial (BOE, AESA, ENAIRE).
2. **Un fallo nunca es «sin zonas».** Cualquier cambio que haga que un error de red o de ENAIRE acabe en «sin zonas» se rechaza.
3. **Pruebas con datos inventados.** Si cambias la lógica, añade un caso a `test/fixtures/zonas_ficticias.json` (inventado, con el mismo formato que devuelve servAIS: no pegues respuestas reales de ENAIRE ni datos personales) y su prueba en JavaScript **y** en Python, para que las dos versiones no se separen.
4. **Sin dependencias** en tiempo de ejecución.
5. Abre la *pull request* contra `main` explicando el caso real que resuelve.

Dudas o propuestas grandes: abre una *issue* primero.
