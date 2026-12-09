# MatchLab

Aplicación estática en español para consultar fútbol real, explicar pronósticos probabilísticos y medir su rendimiento. El sitio es compatible con GitHub Pages. El publicador genera una revisión coherente de `main`. El despliegue por Actions es optativo mediante `MATCHLAB_DEPLOY_PAGES=true` y el entorno `github-pages`. Confirma la configuración efectiva antes de cualquier cambio de publicación.

## Reglas permanentes

- Mantén el coste en **0 €**. Usa infraestructura, herramientas y fuentes gratuitas dentro de sus cuotas y condiciones. Verifica cobertura, límites y permisos de redistribución antes de incorporar una fuente. Si faltan datos o se agota una cuota, muestra la limitación y conserva los datos válidos disponibles.
- **Preserva todo el histórico de pronósticos.** `data/prediction_history.json` es un archivo de registro, no una salida descartable. Mantén identificadores, probabilidades originales, versiones, fechas de captura y resultados previos. Añade registros y liquida pendientes con resultados verificados. Documenta las correcciones como eventos trazables. Conserva los formatos anteriores y valida la equivalencia del histórico antes de cualquier migración.
- Usa estadísticas y resultados de fuentes identificables y verificables. Representa los valores ausentes como desconocidos. Distingue dato observado, noticia atribuida y estimación del modelo. Los datos sintéticos se reservan para pruebas locales aisladas.
- Conserva la estética oscura con acentos verdes, las cuatro vistas y la navegación inferior. Comprueba Safari en iPhone, Chrome móvil y escritorio al tocar la interfaz, además de teclado, foco, contraste y áreas seguras.
- Automatiza descarga, validación, captura, liquidación, evaluación y alertas de fallos dentro de los límites gratuitos. Haz que las tareas se puedan repetir sin perder datos y publica solo conjuntos coherentes. Evita commits por el mero cambio de una marca temporal.
- Ejecuta las pruebas pertinentes antes de publicar. Adjunta sus resultados y la revisión validada a cada propuesta de publicación.
- Usa GitHub Actions Secrets para credenciales de proveedores. Los nombres vigentes son `FOOTBALL_DATA_TOKEN`, `API_FOOTBALL_KEY` y `FOOTYSTATS_API_KEY`. Mantén sus valores fuera de código, historial Git, navegador, capturas, URLs propias, logs, informes y artefactos. Limita los permisos de cada job.
- **Toda modificación de producción requiere aprobación explícita del propietario.** Trabaja en local o en ramas de desarrollo. Pide aprobación antes de fusionar o empujar a la rama publicada, desplegar, ejecutar workflows que escriban en producción o cambiar Pages, secretos, permisos o schedules productivos. Respeta las automatizaciones que ya estén autorizadas.

## Mapa del repositorio

| Ruta | Responsabilidad |
|---|---|
| `index.html`, `styles.css`, `app.js` | Navegación Inicio, Histórico, Datos y Noticias. Inicio concentra los filtros persistentes y abre el análisis de partidos. JavaScript nativo, sin compilación. `predict()` contiene el modelo usado en pantalla. |
| `datos-panel.*`, `noticias-panel.*` | Panel de rendimiento en Datos y titulares contextuales en la pantalla independiente Noticias. |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | Instalación y caché de la PWA. |
| `scripts/update_data.py` → `data/football.json` | API v4 de football-data.org. Calendario de 14 días, primera tabla TOTAL y hasta 120 días de resultados finalizados en seis competiciones. |
| `scripts/update_news.py` → `data/news.json` | Titulares de Google News RSS, clasificados por palabras clave, con enlaces y etiqueta de noticia sin verificar. El modelo actual prescinde de estos titulares. |
| `scripts/capture_predictions.js` → `scripts/record_predictions.py` → `data/prediction_history.json` | Importa el mismo modelo del navegador en Node. Archiva la primera captura previa al inicio por ID, con selecciones, distribución, hora, versión y referencia SHA-256 al snapshot. Liquida solo con marcadores válidos. |
| `scripts/evaluate_model.py`, `datos-panel.js` | Evaluación por versión, liga y mercado. El informe JSON se genera junto al archivo. El panel puede calcularlo en el navegador si falta o tiene otro esquema. |
| `.github/workflows/` | Un escritor coordinado prepara los cuatro JSON y usa un permiso de escritura por job. CI, evaluación manual y diagnósticos son de solo lectura. |
| `football.json`, `update_data.py`, `update_data.cpython-313.pyc` en la raíz | Archivos heredados. Los flujos activos usan `scripts/` y `data/`. Confirma consumidores antes de retirarlos. |

El Poisson independiente estima tasas local y visitante con goles reales, medias de liga, recencia con semivida de 45 días y suavizado. Requiere 6 partidos por equipo y 30 de la competición. Produce 1X2, más/menos 2,5 y ambos marcan. Córners, tarjetas y jugadores requieren cobertura comprobada y un modelo propio. Usa UTC para almacenar y comparar instantes, y verifica su presentación en Europe/Madrid.

## Desarrollo y comprobaciones

1. Ejecuta `git status --short` y registra el commit de partida. Separa los cambios de código de las regeneraciones de datos. Para cualquier prueba que escriba JSON, usa un checkout descartable o un destino temporal.
2. Sirve la raíz con `python3 -m http.server 8000` y abre `http://localhost:8000`. Recorre Inicio, sus tres filtros, el modal, Histórico, Datos y Noticias. Comprueba los controles con teclado y pantalla táctil. Comprueba errores de red, ausencia de datos y comportamiento de caché tras recargar e instalar la PWA.
3. Ejecuta `node --check` para cada JS y valida sintaxis de Python, JSON y workflows según el cambio. Prueba la captura de solo lectura con `node scripts/capture_predictions.js`. Ejecuta `python3 scripts/evaluate_model.py --output /tmp/matchlab-evaluation.json` para revisar la evaluación sin modificar el checkout.
4. Si cambia un script de datos, prueba en una copia respuestas válidas, parciales, nulas, errores de red y reintentos. Si toca el histórico, compara registros previos y posteriores, prueba duplicados, aplazamientos, un caso de liquidación y una segunda ejecución. Si cambia el modelo, verifica paridad navegador/Node, probabilidades finitas entre 0 y 1, suma por mercado, cortes temporales y compatibilidad con los formatos archivados.
5. Cada modificación de las probabilidades requiere una versión nueva y una captura previa al partido con hora, versión y referencia al snapshot disponible entonces. Guarda la distribución completa a futuro. Evalúa acierto de la selección cuando el histórico contiene solo esa selección y reserva Brier y métricas de distribución para las capturas completas. Conserva los denominadores y la procedencia.
6. Antes de solicitar publicación, revisa el diff, los JSON, la conservación del archivo, la ausencia de secretos, la cobertura de pruebas móvil y el impacto sobre el coste. Incluye la revisión exacta y un procedimiento de reversión que preserve las capturas nuevas.

## Interfaz de P0.1

- Inicio contiene los filtros antes del listado. Usa casillas nativas en desplegables de Competiciones y Mercados, y un selector nativo para Fecha. Conserva la clave de preferencias anterior para migrar selecciones guardadas y admite selecciones vacías. Los mercados controlan las selecciones del análisis y del Histórico.
- Datos muestra solo rendimiento. Noticias carga su propio JSON al entrar, conserva sus filtros al cambiar de vista y construye titulares, fuentes y fechas con DOM y enlaces HTTPS validados. Las categorías siguen siendo etiquetas de titulares.
- Mantén la navegación y los filtros utilizables por teclado. Al cerrar un desplegable con Escape, devuelve el foco al resumen. Prueba tamaños móviles y de escritorio antes de solicitar publicación.
- Mantén los SHA de las acciones oficiales compatibles con el runtime Node 24. Conserva las versiones explícitas de Node y Python usadas por la aplicación, así como los permisos, horarios y modos de publicación. Verifica los manifiestos y el CI antes de publicar cambios de dependencias.

## Captura, sincronización y publicación

- `predictions` sigue representando la selección original por mercado. `distributions` contiene las siete opciones calculadas sin reconstruir datos históricos. Mantén `poisson-v10` mientras la fórmula sea idéntica. El esquema 3 del informe separa `matches` y `brier_matches`.
- Emite un cálculo nuevo solo para `TIMED` o `SCHEDULED` con hora estrictamente futura. En el registrador, comprueba el corte durante la captura y antes de escribir. Una captura original tiene prioridad en pantalla, incluso si hay un snapshot posterior.
- Las capturas requieren un snapshot de hasta 30 horas y calendario e histórico utilizables para su competición. Los fallos parciales mantienen el bloque anterior con su fecha, sin habilitar nuevos pronósticos para el bloque afectado. Usa rutas estables para que la PWA reutilice la caché sin acumular copias por timestamp. Cambia la versión de su caché si modificas la estrategia.
- El pipeline se ejecuta en `main` con concurrencia común. El job de preparación carece de permisos de escritura y el publicador limita el commit a los cuatro JSON previstos. Un push rechazado exige volver a generar los datos desde la última revisión. Mantén acciones fijadas por SHA, checkout sin persistir credenciales y CI de PR sin secretos. Protege `main` contra borrados y force pushes. Conserva los pushes normales del job de datos y exige revisión más CI para los cambios de código como procedimiento operativo.
- Para incidentes, usa el [procedimiento de rollback](OPERACION.md). Restaura únicamente archivos de código desde una revisión conocida con un nuevo commit. `MATCHLAB_PAUSE_REFRESH=true` pausa la regeneración. El modo manual `publish_only` permite desplegar el estado aprobado de `main` con el histórico acumulado.
- Antes de tocar el histórico, ejecuta `python3 -B -m unittest discover -s tests -v`. El test compara registros con el archivo de referencia del commit auditado. `node --test tests/*.test.cjs` verifica la paridad del modelo y la caché. El CI también ejecuta pruebas móviles en Chromium y WebKit.

## Noticias y modelo

Prioriza fuentes públicas permitidas, comunicados de clubes, competición y federaciones. Guarda solo contenido autorizado, con URL, fuente, hora de publicación y primera observación en UTC. Resuelve equipo, jugador y partido por identificadores y revisa ambigüedades, noticias duplicadas, rumores, negaciones, cambios y confirmaciones. Conserva referencias y estados de verificación. Ausencia de cobertura significa estado desconocido.

Presenta primero el contexto sin cambiar las probabilidades. Después compara en modo sombra una versión contextual contra el Poisson base para los mismos partidos y la misma hora de corte. Guarda ambas predicciones, las señales disponibles entonces y su explicación. Solo plantea activar ajustes si ganan frente a la base fuera de muestra, con tamaño suficiente y criterios definidos antes de la prueba. Mantén la capacidad de volver al modelo base en una publicación aprobada.
