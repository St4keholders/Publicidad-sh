# Auditoría Técnica y de Verificación · Agente de Publicidad Stakeholders

**Fecha:** 2026-11-29  
**Repositorio:** `https://github.com/St4keholders/Publicidad-sh` (rama `main`)  
**Stack real verificado:** Next.js `16.4.6` (Turbopack, `cacheComponents: true`, `partialPrefetching: true`), React `19.3.0`, TypeScript 5 (estricto), Tailwind CSS v4, Supabase (proyecto **PUBLICIDAD SH**, `wsyralpyzolapyvbelxg`), OpenAI API (`gpt-4o-mini` + `whisper-1`), Google Calendar API v3, Meta WhatsApp Cloud API (`v25.0`), Vitest `5.1.2` + Testing Library/jsdom.

---

## 1. Resumen por fase construida

| Fase | Alcance entregado | Commit |
| --- | --- | --- |
| **Fase 01 · Base, DB, Webhook y Agente IA** | Migraciones SQL (16 tablas con RLS estricto, buckets privados `media` y `knowledge`, Realtime en `messages`, `conversations`, `campaigns`, `campaign_recipients`, RPCs de lock/ingesta/fusión/búsqueda, semilla inicial en borrador, funciones `enable_campaigns_cron` / `disable_campaigns_cron`), tipos generados `lib/database.types.ts`, protección de rutas `proxy.ts`, login Supabase Auth, páginas públicas `/privacidad` y `/eliminacion-de-datos`, webhook Meta `/api/webhooks/whatsapp` (firma HMAC-SHA256, filtro estricto de `phone_number_id`, idempotencia `wamid`, soporte BSUID sin teléfono, opt-out global, transcripción de notas de voz), runner del agente con memoria por marca y 6 herramientas. | `ea369a3` |
| **Fase 02 · Memoria del agente y Conocimiento** | Compilador determinístico `lib/agent/prompt.ts` (General + Marca), herramientas dinámicas condicionadas a capacidades activas, extracción real de documentos PDF (`pdf-parse` v2), DOCX (`mammoth`), TXT y URLs (`/api/knowledge/upload`), búsqueda full-text `search_knowledge`, historial/restauración de versiones, vista previa del prompt compilado y **Probador** interactivo sin envío a WhatsApp (`/dashboard/memoria`). | `b5e68de` |
| **Fase 03 · Contactos y Campos personalizados** | Normalización de teléfonos de Colombia (E.164 sin `+`, móvil vs fijo `60X` vs inválido), importador CSV/XLSX con vista previa, deduplicación por `wa_id`/teléfono fusionando etiquetas sin duplicar y bloqueo obligatorio sin origen de consentimiento, tabla con filtros, selección masiva multipágina (`all_filtered`), acciones en lote (etiquetas, estado del lead, baja, asignar campaña, exportar CSV) y ficha lateral editable (`/dashboard/contactos`). | `0d189d4` |
| **Fase 04 · Plantillas de Meta** | Creador paso a paso con vista previa en vivo tipo teléfono, generador asistido por IA, carga de medios a Storage + Meta Resumable Upload API (`/api/templates/media`), validación bloqueante de 8 reglas Meta (`lib/templates/meta-builder.ts`), serialización con `parameter_format: "NAMED"` y agrupación de `QUICK_REPLY`, envío manual a Meta (`/submit`), sincronización (`/sync`), duplicación de aprobadas y actualización automática por webhooks de aprobación/rechazo/calidad. | `c9f53b7` |
| **Fase 05 · Campañas y Motor dosificado** | Migración `20261129000004_claim_batch_atomic_caps.sql` con `pg_advisory_xact_lock` en `claim_campaign_batch` para garantizar cupos diarios y techo global sin dobles envíos bajo concurrencia; asistente de 6 pasos con cálculo en vivo de días hábiles sin festivos de Colombia (`lib/campaigns/schedule.ts`), pre-chequeo de elegibilidad (§6.2), acciones por botón (`lib/campaigns/button-actions.ts`), seguimiento automático, motor `/api/cron/campaigns`, detalle con embudo, clics por botón, tabla filtrable, edición de ritmo en caliente, exportación CSV y manejo automático de errores Meta (`131049`, `131050`, `131026`, `131048`), calidad `YELLOW`/`RED` y plantilla `PAUSED`. | `900aa62` |
| **Fase 06 · Chat general en tiempo real** | Bandeja en vivo con suscripción Supabase Realtime (`messages` y `conversations`), filtros (marca, campaña, necesita humano, sin leer, sugerencias pendientes, estado del lead), hilo con plantillas/interactivos/transcripciones/estados, **Modo sugerido** con barra Enviar · Editar · Descartar, bloqueo de texto libre fuera de la ventana de 24 h ofreciendo solo plantillas aprobadas, pausa automática de 12 h al intervenir un humano, ficha lateral con citas/etiquetas/campos y control de bot global y por chat (`/dashboard/chat`). | `1789399` |
| **Fase 07 · Calendario unificado** | Integración con Google Calendar único (`GOOGLE_CALENDAR_ID`) + lectura de ocupados en `GOOGLE_BUSY_CALENDAR_IDS` (respetando el primer agente), título `[Marca] Tipo de cita · Nombre` y enlace Google Meet, vistas semanal y lista con filtro por marca, detalle con acceso directo al chat, mover y cancelar desde el panel con aviso por WhatsApp dentro de 24 h o selector de plantilla fuera de 24 h, y configuración editable de horario general en `settings.availability` (`/dashboard/calendario`). | `8126a4b` |

---

## 2. Evidencia de verificación final (corrida completa desde cero)

| Verificación | Comando | Resultado | Evidencia resumida |
| --- | --- | --- | --- |
| Variables de entorno | `npm run check:env` | **PASS** (con aviso) | `OK [check:env]: 31 variables obligatorias presentes.` · `AVISO: PENDIENTE (credencial: WHATSAPP_TOKEN) - modo simulado activo para Meta.` |
| Sistema de diseño (§10) | `npm run check:design` | **PASS** | `OK: Verificación de diseño completada (paleta §10, sin degradados, Geist Sans, sin emojis en UI).` |
| Tipos TypeScript | `npm run typecheck` | **PASS** | `tsc --noEmit` finalizó con código `0` (0 errores). |
| Linter ESLint | `npm run lint` | **PASS** | `eslint .` finalizó con código `0` (0 errores, 0 warnings). |
| Pruebas automatizadas | `npm run test` | **PASS** | `16 passed (16)` archivos · `46 passed (46)` pruebas (incluye protección de rutas, webhook/BSUID/opt-out, memoria/PDF real, contactos CSV/multipágina, 8 reglas de plantillas + snapshot JSON Meta, motor de campañas/concurrencia/errores Meta/botones, Supabase Realtime en vivo, disponibilidad/festivos Colombia, ciclo simulado + ciclo real `[TEST]` en Google Calendar con borrado verificado, y 6 suites de componentes jsdom). |
| Build de producción | `npm run build` | **PASS** | Next.js `16.4.6` (Turbopack): `30/30` rutas compiladas y prerenderizadas sin errores (`Proxy` activo). |
| Smoke (solo lecturas) | `npm run smoke` | **PASS parcial** | `Supabase: OK (3 marcas: 11DIEZ, LECTA, Mirentaya)` · `OpenAI: OK (103 modelos disponibles)` · `Google Calendar: OK (0 eventos hoy)` · `Meta Cloud API: PENDIENTE (credencial: WHATSAPP_TOKEN)`. |
| Fuga de secretos | `npm run check:secrets` | **PASS** | `OK [check:secrets]: 132 archivos revisados sin fugas de secretos ni archivos .env indebidos.` |
| Limpieza de datos de prueba | Auditoría Supabase + Calendar | **PASS** | `0` contactos/campañas/plantillas/conocimiento/importaciones/citas `TEST-` y `0` eventos `[TEST]` activos en Google Calendar. Base conservada en estado limpio de semilla (`3` marcas, `4` campos, `4` borradores de memoria, `5` ítems de conocimiento, `3` borradores de plantilla, `4` settings). |

---

## 3. Criterios cumplidos y pendientes

### Cumplidos
- Todos los criterios técnicos y de interfaz de las **Fases 01 a 07** verificados con pruebas automatizadas y build de producción.
- Diseño neutro §10 validado automáticamente (`scripts/check-design.js`) sobre toda la aplicación.
- Cero escrituras hacia números externos de WhatsApp durante la construcción (`WHATSAPP_DRY_RUN=true` y `CALENDAR_DRY_RUN=true` forzados por `tests/setup.ts`, mientras `.env.local` y `.env.vercel` quedan en `false` para producción).
- Archivos de entorno organizados en bloques solicitados (`.env.local`, `.env.vercel` gitignored, `.env.example` documentado) sin exponer valores.

### Pendientes (requieren acción del usuario en despliegue)
1. **`PENDIENTE (credencial: WHATSAPP_TOKEN)`**: completar el token permanente del System User de Meta en Vercel y `.env.local` para habilitar lecturas reales de `smoke` y envío real a Meta Cloud API.
2. **Despliegue en Vercel y `APP_BASE_URL`**: definir la URL de producción y activar `pg_cron` en Supabase con `SELECT enable_campaigns_cron(...)`.
3. **Suscripción de webhooks en Meta** solo en la WABA **Publicidad SH** y creación del usuario del dashboard en Supabase Auth (detallado en `docs/DEPLOY.md`).

---

## 4. Decisiones técnicas relevantes

1. **Next.js 16.4.6 (`proxy.ts` y `cacheComponents`):** Se adoptó `proxy.ts` (reemplazo oficial de `middleware.ts` en Next.js 16), límites `<Suspense>` en rutas dinámicas del dashboard y `await connection()` antes de leer la hora del servidor en páginas con datos dinámicos (`/dashboard/calendario`).
2. **Bloqueo atómico en `claim_campaign_batch` (`20261129000004`):** Para garantizar que dos ejecuciones paralelas de `/api/cron/campaigns` nunca envíen doble ni excedan el cupo diario por campaña o el techo global del portafolio, la función SQL adquiere `pg_advisory_xact_lock`, cuenta `sending` + `sent` dentro del día exacto en zona `America/Bogota` y reserva atómicamente con `FOR UPDATE SKIP LOCKED`.
3. **Separación cliente/servidor en campañas:** Los cálculos puros de días hábiles y estimación de fechas se aislaron en `lib/campaigns/schedule.ts` (sin dependencias de Supabase) para reutilizarse tanto en el asistente cliente como en el motor de servidor.
4. **Extracción de documentos:** `pdf-parse` v2 (clase `PDFParse`) y `mammoth` se declararon en `serverExternalPackages` dentro de `next.config.ts` para evitar problemas de empaquetado con Turbopack.
5. **Supabase Management API para migraciones y tipos:** Las 4 migraciones SQL y la regeneración de `lib/database.types.ts` se ejecutaron directamente contra el proyecto **PUBLICIDAD SH** (`wsyralpyzolapyvbelxg`) usando `SUPABASE_ACCESS_TOKEN` local (excluido de `.env.vercel`).
6. **Validación de entorno en `tests/setup.ts`:** Las pruebas fuerzan `WHATSAPP_DRY_RUN=true` y `CALENDAR_DRY_RUN=true` en tiempo de ejecución de Vitest para impedir envíos reales aunque `.env.local` esté configurado en `false` para producción.

---

## 5. Riesgos conocidos y mitigaciones

- **Techo compartido del portafolio Meta:** El límite diario de conversaciones iniciadas por negocio es compartido entre **Publicidad SH** y el primer agente de Stakeholders. *Mitigación:* `CAMPAIGN_DAILY_CAP=200`, calentamiento gradual activable por campaña e indicador visible en la cabecera de Campañas.
- **Calidad del número / pausas de Meta:** Una caída a `YELLOW`/`RED` o pausa de plantilla puede afectar entregas. *Mitigación:* el webhook procesa `phone_number_quality_update` y `message_template_status_update`, registra `quality_events` y pasa campañas activas a `auto_paused` automáticamente.
- **Ventana de 24 horas de WhatsApp:** Enviar texto libre fuera de 24 h falla en Meta. *Mitigación:* tanto Chat general (`/api/chat/[conversationId]/messages`) como Calendario (`/api/calendar/appointments/[id]`) validan `last_inbound_at` en servidor y bloquean texto libre ofreciendo únicamente plantillas `APPROVED`.
- **Colisión de citas con el primer agente:** *Mitigación:* `getCalendarBusyIntervals` consulta todos los IDs de `GOOGLE_BUSY_CALENDAR_IDS` vía `freebusy.query` antes de proponer o confirmar horarios.

---

## 6. Archivos clave por módulo

| Módulo | Archivos principales |
| --- | --- |
| **Base, Auth y Config** | `proxy.ts`, `lib/config.ts`, `lib/supabase/{server,client}.ts`, `lib/database.types.ts`, `supabase/migrations/20261129000001..000004_*.sql`, `app/login/page.tsx`, `app/api/health/route.ts`, `app/privacidad/page.tsx`, `app/eliminacion-de-datos/page.tsx` |
| **Webhook, WhatsApp y Agente IA** | `app/api/webhooks/whatsapp/route.ts`, `lib/whatsapp/{client,marketing,opt-out}.ts`, `lib/agent/{memory-types,prompt,tools,runner}.ts`, `lib/openai/transcribe.ts` |
| **Memoria y Conocimiento** | `app/dashboard/memoria/{page,actions}.tsx`, `app/api/knowledge/upload/route.ts`, `lib/knowledge/extract.ts`, `components/dashboard/memoria/{MemoryWorkspace,KnowledgeSection,MemorySimulator,PromptPreviewModal,VersionHistoryModal}.tsx` |
| **Contactos** | `app/dashboard/contactos/{page,actions}.tsx`, `app/api/contacts/{route,import/route,bulk/route,[id]/route}.ts`, `lib/contacts/{import,query}.ts`, `components/dashboard/contactos/{ContactsContainer,ImportContactsModal,ContactDetailDrawer}.tsx` |
| **Plantillas Meta** | `lib/templates/meta-builder.ts`, `app/api/templates/{route,[id]/route,[id]/submit/route,sync/route,media/route,generate/route}.ts`, `components/dashboard/plantillas/{TemplatesTab,TemplateBuilderModal,TemplatePhonePreview}.tsx` |
| **Campañas y Cron** | `lib/campaigns/{engine,safety,schedule,button-actions}.ts`, `app/api/cron/campaigns/route.ts`, `app/api/campaigns/{route,precheck/route,[id]/route,[id]/export/route}.ts`, `app/dashboard/campanas/{page,[id]/page}.tsx`, `components/dashboard/campanas/{CampaignsModuleShell,CampaignsTab,CampaignWizardModal,CampaignDetailView}.tsx` |
| **Chat general** | `app/dashboard/chat/page.tsx`, `app/api/chat/{route,[conversationId]/route,[conversationId]/messages/route,suggestions/[messageId]/route}.ts`, `components/dashboard/chat/ChatGeneralWorkspace.tsx` |
| **Calendario** | `app/dashboard/calendario/page.tsx`, `app/api/calendar/{appointments/route,appointments/[id]/route,availability/route}.ts`, `lib/google/calendar.ts`, `lib/calendar/{availability,colombia-holidays}.ts`, `components/dashboard/calendario/CalendarWorkspace.tsx` |
| **Verificación y Diseño** | `scripts/{check-env,check-design,check-secrets}.js`, `scripts/smoke.ts`, `app/globals.css`, `components/ui/BrandBadge.tsx`, `components/dashboard/Sidebar.tsx`, `tests/*.test.ts(x)` |
