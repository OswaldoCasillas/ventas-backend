# Caja privada — rama de prueba

Esta rama no sustituye GitHub Pages ni el endpoint de producción. El acceso /pos
requiere una sesión firmada por el servidor; las consultas rechazan repositorios
públicos. Por defecto no admite movimientos; no configurar variables de producción
en una vista previa con datos reales.

## Configuración de una prueba aislada
- Crear un repositorio **privado** de prueba con datos ficticios y copia de docs.
- Configurar únicamente en Preview un POS_API_KEY aleatorio de al menos 32
  caracteres, POS_PRIVATE_ORIGIN con el origen HTTPS exacto de la vista previa,
  POS_PRIVATE_REPO con propietario/repositorio privado de prueba y GH_TOKEN con
  acceso mínimo de lectura a ese repositorio. No incluir valores en Git.
- No configurar POS_ENABLE_PRIVATE_WRITES en Preview. Probar /pos/, login,
  cerrar sesión, navegación, menú, CSV y bloqueo de la operación. El límite de
  intentos del código es por instancia; configurar limitación distribuida en WAF
  antes de producción. Enlace directo al endpoint de prueba /api/private-pos
  también exige autenticación.
- Ejecutar node --test tests/private-pos.test.js. Pruebas con upstream simulado.

## Requisitos antes de activar producción
1. Acordar ventana de corte con el dueño. Cerrar caja y confirmar folios pendientes
   de todos los dispositivos, incluyendo ajustes, traspasos y cierres. Exportar
   y verificar respaldo de ledger, issues y recibos con IDs originales. El
   almacenamiento del navegador depende del origen, por lo que no se borra ni
   migra automáticamente al cambiar de GitHub Pages a Vercel.
2. Migrar repositorio operativo completo, incluyendo trabajador, inventario,
   CSV, issues y recibos, a destino privado. El token debe autorizar únicamente
   ese destino. Revisar el público y sus copias históricas. Cambiar visibilidad
   o retirar publicaciones únicamente con autorización; no se puede retirar
   copias ya descargadas.
3. Sustituir IMPORTDATA de Google Sheets por sincronización autenticada de
   valores desde servidor a las pestañas de origen; no insertar claves en
   fórmulas ni URL. Verificar Semanal, Resumen viejo, Producción, Panel demanda,
   Promociones y Otros productos contra los totales anteriores al corte.
4. Probar una operación con datos ficticios en un entorno aislado, incluido
   mismo folio reenviado, inventario insuficiente, venta cancelada/corregida,
   pérdida de conexión, sesión caducada y recuperación del mismo folio.
5. Solo después de aprobación, configurar POS_ENABLE_PRIVATE_WRITES=1 y GH_OWNER
   / GH_REPO igual al destino privado. Revisar /api/create-issue legado para
   evitar rutas alternativas y bloquear GitHub Pages/archivos públicos.
6. Probar acceso y recuperación desde iPhone. Mantener métodos de acceso del
   administrador y operador documentados, activar 2FA de GitHub/Google/Vercel,
   revisar permisos y establecer registro de operaciones. Revertir a servicio
   anterior solo si no se han originado escrituras en el nuevo destino, o tras
   conciliar los folios de ambos. No reabrir datos públicos sin aprobación.

El módulo no implementa roles individuales ni limitación distribuida. No afirma
que los datos históricos públicos estén protegidos mientras siga activo Pages.
