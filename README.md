# MatchLab

Web móvil y PWA de análisis de fútbol con HTML, CSS y JavaScript nativos. Los partidos, resultados y tablas proceden de football-data.org. El modelo Poisson experimental estima 1X2, más/menos 2,5 goles y ambos marcan. Los titulares públicos aportan contexto. Consulta [AGENTS.md](AGENTS.md) para las reglas de desarrollo y la arquitectura y [OPERACION.md](OPERACION.md) para publicación y rollback.

## Desarrollo local

Requiere Python 3.12 y Node.js 22 para reproducir la configuración de CI. Desde la raíz:

```sh
python3 -m http.server 8000
```

Abre `http://localhost:8000`. La interfaz usa los snapshots versionados y no requiere claves en el navegador. En el Mac de desarrollo, el acceso directo MatchLab DEV arranca el servidor en `http://127.0.0.1:8765/` con recarga automática y sin caché. Si el calendario ha superado 30 horas, se muestran los datos disponibles y se suspenden los pronósticos nuevos hasta actualizarlo. Cuando existe una captura archivada, el análisis muestra esa captura.

## Interfaz de P0.1

- **Inicio** reúne calendario, análisis y filtros de competición, mercado y fecha. Competiciones y mercados admiten multiselección con controles para seleccionar o deseleccionar todo. Las preferencias se guardan en el navegador.
- **Histórico** muestra los pronósticos registrados y su liquidación.
- **Datos** muestra rendimiento por modelo, competición y mercado.
- **Noticias** tiene filtros propios de competición y tema. Cada titular conserva su fuente y fecha.

## Histórico y evaluación

- `data/prediction_history.json` conserva la primera captura previa al partido. Las altas incluyen `model`, `capturedAt`, `snapshot.updatedAt`, `snapshot.sha256`, las tres selecciones en `predictions` y las siete probabilidades en `distributions`. Las capturas anteriores conservan su formato.
- El acierto usa la selección archivada o la más probable en el formato original de distribución completa. El Brier se calcula solo con distribuciones válidas y muestra su propio denominador. El panel Datos permite filtrar por modelo, competición y mercado.
- El evaluador también se ejecuta localmente con `python3 scripts/evaluate_model.py --output /tmp/matchlab-evaluation.json`. Si el informe web no está disponible o usa un esquema anterior, el navegador calcula la evaluación desde el archivo.

## Operación en GitHub

El workflow **Actualizar datos, noticias y pronósticos** se programa a las 07:15, 13:15 y 19:15 UTC. En `main` prepara calendario, captura, liquidación, informe y noticias desde la misma revisión. Un job con permisos de escritura acotados publica los cuatro JSON juntos. Una rama adelantada hace fallar el push, de modo que la próxima ejecución vuelve a calcular sobre la última revisión. Los fallos parciales conservan bloques válidos anteriores e indican su frescura.

Configura el secreto `FOOTBALL_DATA_TOKEN` en GitHub Actions y usa el plan gratuito. Los diagnósticos manuales de API-Football y FootyStats tienen sus propios secretos opcionales. Ejecuta los diagnósticos solo cuando necesites verificar una fuente. [Plan gratuito de football-data.org](https://www.football-data.org/pricing)

El despliegue automatizado de Pages requiere aprobación del propietario y dos pasos de configuración. Selecciona **Settings → Pages → Source → GitHub Actions** y establece la variable de repositorio `MATCHLAB_DEPLOY_PAGES=true`. Entonces el workflow desplegará los recursos públicos de la revisión publicada en el entorno `github-pages`. Mantén la variable desactivada hasta aprobar el cambio. Usa el modo manual `publish_only` para publicar el estado aprobado de `main` sin solicitar datos a los proveedores. El modo `refresh` actualiza los datos y despliega la revisión generada. Los commits enviados con `GITHUB_TOKEN` no disparan por sí mismos una compilación de Pages configurada desde una rama. [Documentación de GitHub sobre GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)

## Pruebas

Con un clon que incluya el commit histórico de referencia:

```sh
python3 -B -m unittest discover -s tests -v
node --test tests/*.test.cjs
```

Las pruebas de navegador requieren Playwright 1.62.1 y los motores Chromium y WebKit. En GitHub Actions, el workflow **Validar MatchLab** instala las herramientas en una ruta temporal y ejecuta `node tests/browser.cjs`. Las pruebas usan datos de referencia de Git y un servidor local. Los workflows se pueden comprobar con `actionlint`.

Football data provided by the Football-Data.org API.
