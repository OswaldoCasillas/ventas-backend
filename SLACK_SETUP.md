# NiceCream · Captura de ventas desde Slack (rama de pruebas)

No reemplaza el flujo de Caja ni modifica los inventarios directamente. El motor
local de lenguaje usa el catálogo actual del repositorio Ventas, genera hasta
cinco alternativas con importes exactos y comprueba los precios nuevamente al
seleccionar. Reconoce los 12 mensajes de conciliación del 19-dic-2026, incluidas
las promociones General. No es un LLM ni usa claves de IA. Textos sin coincidencia
requieren más detalle. No confundir los productos sugeridos con ventas registradas.

## Configuración de Vercel (sin publicar claves)
Mantener GH_TOKEN y POS_API_KEY existentes.
SLACK_SIGNING_SECRET: Signing Secret de la app Slack.
SLACK_BOT_TOKEN: token de bot de Slack.
SLACK_CHANNEL_VENTAS: ID del canal General.
SLACK_CHANNEL_VENTAS_BAZAR: ID del canal Mercado (distinto al de General).
SLACK_TEAM_ID: ID del workspace (recomendado).
SLACK_ALLOWED_USERS: IDs separados por comas, opcional; si no está definido
pueden participar miembros de los canales autorizados.
SLACK_ENABLE_WRITES: dejar ausente durante pruebas. Solo activar con 1 tras
probar la conexión y decidir el alcance. Además requiere VERCEL_ENV=production.
SLACK_AUTO_CONFIRM: por defecto ausente; el bot pide elección incluso cuando
hay una interpretación válida. Activar con 1 únicamente si se autoriza.
La conexión de preview evita ventas reales aunque estén configuradas las claves.

## Configuración de Slack
Con una aplicación propia de NiceCream (no la app de Sirius):
- OAuth Bot Token Scopes: chat:write, channels:history (canal público),
  groups:history (canal privado si corresponde).
- Event Subscriptions: Request URL del entorno de prueba terminado en /api/slack.
  Suscribir message.channels y/o message.groups.
- Interactivity: habilitar y establecer la misma Request URL.
- Instalar/reinstalar la app e invitar al bot a cada canal configurado.
- Probar primero en canal de pruebas con SLACK_ENABLE_WRITES desactivado.
- Confirmar en la caja que no se creó una venta; verificar el botón de opción.
- Tras aprobar, desplegar main, configurar URL de producción y activar escrituras.
- Revisar estado del folio con el botón; un issue pendiente no es confirmación.
- No reenviar texto como un mensaje nuevo si ya existe una solicitud pendiente.
  Los reintentos del mismo mensaje y los botones usan el mismo folio.
- Si un precio cambió entre captura y selección, el bot pide nueva captura.
- Notificaciones de ventas iniciadas en la web no se migraron en este cambio.

La recepción de Slack valida la firma y la antigüedad de las solicitudes. Los
botones están firmados, asociados al usuario y canal, y vencen en 24 horas.
Falta prueba de integración con la app Slack real. No activar automáticamente
en producción hasta realizarla. No se usa un motor generativo ni cuenta de
Sirius de la empresa; si se configura un LLM más adelante, debe recibir
permisos de cuenta y sus resultados deben validarse contra este motor.

## Pruebas locales
npm test
