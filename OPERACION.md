# Operación de MatchLab

## Desarrollo y publicación

MatchLab DEV usa el acceso directo del Escritorio en el Mac de desarrollo, en `http://127.0.0.1:8765/`. Sirve la rama local, recarga al guardar e impide servir `main`. Los cambios de código se revisan mediante PR con CI en verde. Cualquier publicación o rollback de producción requiere aprobación del propietario.

Producción usa GitHub Pages con origen **GitHub Actions**, la variable de repositorio `MATCHLAB_DEPLOY_PAGES=true` y el entorno `github-pages` limitado a `main`. El publicador programado se ejecuta a las 07:15, 13:15 y 19:15 UTC. Genera cuatro JSON y los sube en un commit normal desde la revisión que procesó. La protección de `main` bloquea borrados y force pushes. Los pushes de datos siguen siendo posibles porque los requisitos de PR y CI para código se aplican en el procedimiento operativo, sin bloquear de forma global los pushes normales.

Tras fusionar código aprobado, ejecuta el workflow **Actualizar datos, noticias y pronósticos** en `main`. Usa `refresh` para descargar, capturar y evaluar antes del despliegue. Usa `publish_only` para publicar el código aprobado con los datos existentes. Este último modo lee el último `main` al comenzar el empaquetado para incluir capturas publicadas durante la espera. No usa secretos de proveedores, no modifica archivos en Git y empaqueta el informe solo si existe.

Comprueba que el run termina con éxito, que el historial público contiene todos los registros que había antes y que calendario, histórico e informe corresponden al commit publicado. Verifica las marcas UTC de los snapshots y las advertencias de fuentes parciales. Si un push falla por cambios concurrentes, vuelve a ejecutar desde la revisión nueva.

## Rollback de código con datos acumulados

1. Confirma la aprobación del propietario. Si la captura o el despliegue están afectados, establece temporalmente `MATCHLAB_PAUSE_REFRESH=true` y espera a que termine el run activo o cancélalo si aún no publicó. Descarga el último `main`, anota su SHA y guarda una copia de `data/prediction_history.json` fuera del checkout. Registra el último commit sano servido por Pages.
2. Crea una rama de recuperación **desde el último `main`**. Restaura desde el commit sano únicamente los archivos de código afectados, nombrándolos uno por uno. Una reversión del frontend puede incluir `app.js`, `index.html`, hojas CSS, paneles, `sw.js` y el manifest. Mantén el publicador y los JSON actuales. Si restauras `app.js`, verifica su compatibilidad con el capturador Node antes de reactivar la actualización programada.
3. Comprueba que `git diff origin/main -- data/` está vacío y que el SHA-256 del archivo histórico coincide con la copia. Ejecuta las pruebas compatibles de captura, evaluación y navegador. Para revertir el service worker, asigna una versión nueva a la caché y verifica que el navegador reemplaza el worker anterior. Abre un PR con el alcance, las pruebas y el estado de la actualización de datos. Fusiona solo tras revisión y aprobación.
4. Ejecuta el workflow en `main` con modo `publish_only`. Confirma la versión pública y compara el JSON publicado con el archivo preservado. Retira `MATCHLAB_PAUSE_REFRESH` cuando el código y las interfaces del capturador y del evaluador vuelvan a ser compatibles. Ejecuta `refresh` y comprueba la primera actualización posterior a la recuperación.

Cada rollback es un commit nuevo sobre el último `main`. Los JSON de una revisión antigua y los artefactos viejos de Pages pueden contener un histórico incompleto, por lo que la recuperación siempre construye el sitio con el archivo actual.
