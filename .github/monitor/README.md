# Monitor de calidad de noticias

Solo lectura. Comprueba los 122 clubes de las seis tablas iniciales, con identificadores de football-data.org. Los alias proceden del calendario y de las capturas previas. Una vez por día consulta las seis listas de plantillas de la cuenta gratuita y cruza nombres completos en memoria. Una plantilla no disponible queda como desconocida. No guarda las plantillas en los artefactos.

Se consultan los RSS generales y de Ajax y PSV anunciados por [VI](https://www.vi.nl/pagina/rss-feeds) y [VoetbalPrimeur](https://www.voetbalprimeur.nl/pagina/rss-feeds). Cada titular se cruza con todo el directorio. La cobertura es parcial y neerlandesa. Los contadores por liga representan menciones de sus equipos, incluso si compiten en otra liga. No establecen el partido afectado ni confirman bajas. No se consultan buscadores ni canales de uso exclusivamente personal.

Ventana del 20 de diciembre de 2026 al 2 de enero de 2027, ambos incluidos. Hora prevista 21:37 de Madrid. La ejecución previa del 19 no cuenta. El 3 de enero se recompone el consolidado sin recopilar. Fuera de ventana el control inicial evita consultar o generar informes, incluso si GitHub vuelve a evaluar el cron anual. En cada ejecución se recuperan los artefactos correctos anteriores del mismo workflow en main. La última lectura del día prevalece. Un fallo o retraso puede dejar días sin medición. Revisar el resumen de Actions y los JSON por fecha. Descargar el consolidado antes de 30 días.

Los únicos destinos de escritura son temporales del ejecutor y artefactos. No hay permisos para modificar código, datos, Pages ni otros workflows. No hay publicación. El secreto de football-data.org se limita al paso de plantillas. Sin runners de pago.
