# PLAN · Agente de Publicidad Stakeholders (Mirentaya · 11DIEZ · LECTA) — v2

Este archivo es la única fuente de verdad del proyecto. Léelo completo antes de empezar y vuelve a él en cada iteración. No hay decisiones abiertas: todo lo que no esté aquí lo decides tú con criterio técnico y lo registras en `PROGRESS.md`.

---

## 0. Reglas de ejecución (modo autónomo, en bucle)

1. **Trabajas en bucle hasta terminar todas las fases**: planear → construir → verificar → corregir → avanzar. No pidas aprobación entre fases ni hagas preguntas a mitad de la ejecución. Registra las decisiones en `PROGRESS.md` (archivo local, ignorado por git).
2. **No abras ningún navegador**, ni visible ni headless. Todo se verifica con scripts, tests y peticiones HTTP desde la terminal.
3. **Nunca escribas secretos** en el código, en git, en logs ni en la salida de la terminal. Viven en `.env.local` (en `.gitignore`). Crea `.env.example` con las mismas claves y sin valores.
4. **Prohibido escribir hacia afuera durante la construcción:** no envíes mensajes reales de WhatsApp, no crees ni envíes plantillas a Meta, no subas archivos a Meta y no crees eventos reales en el calendario (salvo los de prueba con `[TEST]`, que borras al terminar). En pruebas, `WHATSAPP_DRY_RUN=true` y `CALENDAR_DRY_RUN=true`. Contra Meta solo se permiten **lecturas**: datos del número, límite de mensajería y lista de plantillas.
5. TypeScript estricto, sin `any` salvo justificación escrita.
6. Si necesitas una librería que no está en este plan, elige una madura y mantenida y regístralo en `PROGRESS.md`.
7. El proyecto Next.js ya existe en la carpeta actual. Constrúyelo sobre él; no crees otro.
8. **Este plan termina en GitHub, no en Vercel.** El destino es el repositorio privado `https://github.com/St4keholders/Publicidad-sh.git` (rama `main`, hoy vacío). El despliegue en Vercel lo hace el usuario después, con lo que dejas listo en §12.

### Git y GitHub
- Si la carpeta no es un repositorio, `git init -b main` y agrega el remoto `origin` con la URL de arriba **sin credenciales en la URL**.
- Antes del primer commit, `.gitignore` debe incluir como mínimo: `.env*` (excepto `.env.example`), `_referencia/`, `PROGRESS.md`, `node_modules/`, `.next/`, `.vercel/`, `supabase/.temp/`.
- **Un commit por fase terminada** (mensajes en español, estilo `feat(fase-03): contactos e importación`) y `git push origin main` al cerrar cada fase. Nunca `push --force`.
- Autenticación: usa la que ya tenga el equipo (Git Credential Manager o `gh`). Si falla, usa `GITHUB_TOKEN` de `.env.local` con un credential helper temporal que lo lea de la variable de entorno. Nunca lo escribas en `.git/config`, en la URL del remoto, en un archivo ni en la salida.
- **Antes de cada commit y cada push**, corre `check:secrets` (§9). Si falla, no se sube nada.
- Falta o es inválida una credencial que solo puede dar el usuario. Di **cuál** (nunca su valor). Si puedes, sigue con el modo simulado y marca sus pruebas como `PENDIENTE (credencial: NOMBRE)`.
- El MCP de Supabase no responde, está en solo lectura o apunta a otro proyecto.
- Una acción sería irreversible sobre datos que no son de prueba.

---

## 1. Qué construimos

Una plataforma tipo **GoHighLevel**, pero propia y enfocada en WhatsApp, para tres empresas del grupo Stakeholders. Opera desde **un solo número** (+57 300 040 7218) con la API oficial de Meta (Cloud API).

| Marca | Qué es | Base | Objetivo de la campaña |
|---|---|---|---|
| **Mirentaya** | Servicios financieros y contables | ~1.000 personas | Ofrecer contabilidad y agendar una asesoría |
| **11DIEZ** | App para contadores | 10 contactos | Invitar al evento del sábado y confirmar asistencia |
| **LECTA** | Software para colegios enfocado en ICFES | ~1.000 colegios | Presentar LECTA y agendar una demo |

**Consentimiento:** todos los contactos son personas con las que el usuario o sus colegas tuvieron contacto previo (evento, venta o servicio prestado) y que dieron su autorización. La plataforma **registra el origen** de ese consentimiento en cada importación (§6.1); no lo pone en duda.

### Paneles (en este orden en la barra lateral)
1. **Chat general**: bandeja de todas las conversaciones.
2. **Campañas**: crear y medir envíos masivos, y el **creador de plantillas de WhatsApp** listo para Meta (con botones, imagen, video o documento).
3. **Contactos**: base de datos con etiquetas por marca y acciones masivas.
4. **Calendario**: un único calendario para las tres marcas.
5. **Memoria del agente**: la configuración del agente de IA por marca, hecha con **opciones** (selectores, interruptores, tarjetas y listas), no con cuadros de texto largos.

---

## 2. Stack (obligatorio)

| Pieza | Tecnología |
|---|---|
| Framework | Next.js (el que ya está instalado), App Router, TypeScript |
| Código | GitHub, repositorio privado `St4keholders/Publicidad-sh` (rama `main`) |
| Hosting (lo despliega el usuario después) | Vercel (plan Hobby). Trabajo en segundo plano con `after()` |
| Base de datos, auth, realtime y archivos | Supabase (proyecto **nuevo**). Storage para medios de plantillas y documentos de conocimiento |
| Tareas programadas | **Supabase `pg_cron` + `pg_net`** llamando a `/api/cron/campaigns` cada minuto con `Authorization: Bearer CRON_SECRET`. No usar Vercel Cron (en Hobby corre una vez al día) |
| LLM | OpenAI con tool calling (modelo en `OPENAI_MODEL`) |
| Notas de voz | OpenAI (modelo en `OPENAI_TRANSCRIBE_MODEL`) |
| Calendario | Google Calendar API con OAuth 2.0 (las mismas credenciales del primer agente) |
| WhatsApp | Meta Cloud API (`GRAPH_API_VERSION`) + Resumable Upload API para los medios de las plantillas |
| Importación | CSV y XLSX (`papaparse` y `xlsx`/SheetJS) |
| Extracción de documentos | PDF y DOCX a texto (`pdf-parse` y `mammoth`) |
| Búsqueda en el conocimiento | Búsqueda de texto completo de Postgres en español (`tsvector`), sin embeddings |
| Estilos | Tailwind CSS v4 + `lucide-react` |
| Arrastrar y ordenar | `@dnd-kit` (ya usado en el primer agente) |
| Pruebas | Vitest + Testing Library (jsdom) |

---

## 3. Código de referencia (reutilizar, no reinventar)

El primer agente ya resolvió webhook, firma, BSUID, idempotencia, agente con herramientas, notas de voz, calendario y versiones de configuración. Clónalo como referencia **fuera de git**:

```bash
git clone --depth 1 https://github.com/St4keholders/AgenteIASH _referencia
echo "_referencia/" >> .gitignore
```

Copia y adapta (no lo importes como dependencia):

| De `_referencia/` | Para qué | Cambios |
|---|---|---|
| `app/api/webhooks/whatsapp/route.ts` | Verificación GET, firma `X-Hub-Signature-256`, `after()`, deduplicación por `wamid`, BSUID | Ignorar eventos de otro `phone_number_id`. Procesar `statuses`, respuestas a botones y los campos de calidad y plantillas (§6) |
| `lib/whatsapp/client.ts` | Envío de texto y plantillas, marcar como leído, descargar medios, listar plantillas | Añadir: crear plantilla, subir medio (Resumable Upload), mensajes interactivos (botones y listas), leer límite de mensajería |
| `lib/agent/runner.ts`, `lib/agent/tools.ts` | Bucle del agente con herramientas | Memoria por marca (§7) y herramientas nuevas |
| `lib/agent/prompt.ts` | `buildSystemPrompt` desde configuración | El prompt se **compila** desde las opciones de la Memoria (§7.3) |
| `components/dashboard/agente/*` (`AgentSimulator`, `PromptPreviewModal`, `VersionHistoryModal`) | Probador, vista del prompt generado y versiones | Base de la Memoria del agente |
| `lib/openai/transcribe.ts` | Notas de voz | Sin cambios |
| `lib/google/calendar.ts`, `lib/calendar/*` | Disponibilidad, crear, mover y cancelar con Meet; festivos de Colombia | Tipo de cita por marca |
| `lib/utils/*`, `lib/config.ts` | Reintentos, errores seguros, validación de entorno | Variables nuevas de §4 |
| `supabase/migrations/*_contact_identity_and_ingest_rpc.sql` | RPC atómica de ingreso e identidad de contactos | Adaptar a §5 |
| `components/dashboard/conversaciones/*` | Bandeja, hilo y detalle | Base del **Chat general** |
| `components/dashboard/contactos/*` | Tabla, drawer y fusión | Base de **Contactos** |
| `components/dashboard/agenda/AgendaContainer.tsx` | Agenda | Base del **Calendario** |
| `GlobalBotToggle.tsx`, `app/login`, `app/auth/actions.ts`, `middleware.ts` | Bot global, login y rutas protegidas | Sin cambios de estilo |
| `app/privacidad`, `app/eliminacion-de-datos` | Páginas para publicar la app de Meta | Mencionar las tres marcas y a Stakeholders como responsable |
| `scripts/check-env.js`, `scripts/check-design.js`, `tests/webhook*.test.ts` | Verificación sin navegador | Ampliar según §9 |

En `recursos/` (junto a este plan) están listos para copiar: `globals.css`, `layout.tsx`, `Sidebar.tsx` (con los 5 paneles), `BrandBadge.tsx` y `check-design.js`.

---

## 4. Variables de entorno

El usuario ya llenó `.env.local`. Valídalas con Zod al arrancar (`lib/config.ts`) y falla nombrando la variable faltante, sin mostrar valores. Si alguna tiene otro nombre en el archivo, renómbrala al nombre de esta lista sin cambiar ni mostrar su valor.

**Variables que no dependen del usuario:**
- `CRON_SECRET`: si no existe, genérala tú (32 bytes aleatorios en hex) y escríbela en `.env.local` sin mostrarla.
- `APP_BASE_URL`: **opcional** durante la construcción (no hay despliegue todavía). En Zod es opcional; el código solo la exige al programar el `pg_cron` en producción. La migración del cron queda lista pero **desactivada** hasta que exista la URL (§12).
- `GITHUB_TOKEN`: solo para hacer push desde este equipo. **Nunca** va a Vercel ni se usa en el código de la app.

- **Meta:** `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `META_BUSINESS_PORTFOLIO_ID`, `META_APP_ID` (también se usa para la Resumable Upload API), `META_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `GRAPH_API_VERSION`
- **OpenAI:** `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_TRANSCRIBE_MODEL`
- **Google:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `GOOGLE_BUSY_CALENDAR_IDS`
- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. Si falta alguna y el MCP de Supabase está conectado, obtenla con el MCP y escríbela en `.env.local` sin mostrarla.
- **App:** `APP_BASE_URL` (opcional hasta el despliegue), `CRON_SECRET`, `APP_TIMEZONE`, `MESSAGE_DEBOUNCE_MS`
- **Solo local:** `GITHUB_TOKEN`
- **Techo de seguridad de campañas:** `CAMPAIGN_DAILY_CAP` (máximo global por día entre todas las campañas), `CAMPAIGN_SEND_WINDOW_START`, `CAMPAIGN_SEND_WINDOW_END`, `CAMPAIGN_SEND_DAYS`, `CAMPAIGN_BATCH_SIZE`, `CAMPAIGN_MIN_DELAY_MS`, `CAMPAIGN_MAX_DELAY_MS`, `CAMPAIGN_FREQUENCY_CAP_DAYS`, `CAMPAIGN_AUTOPAUSE_OPTOUT_RATE`, `CAMPAIGN_AUTOPAUSE_FAIL_RATE`
- **Costos (opcionales):** `WA_MARKETING_PRICE_USD`, `USD_COP_RATE`. Si están vacías, el panel oculta el costo estimado.
- **Simulación:** `WHATSAPP_DRY_RUN`, `CALENDAR_DRY_RUN` (en pruebas siempre `true`)

Los valores de campañas son **valores por defecto y techos**. Cada campaña define su propio ritmo (§8, Fase 05) y nunca puede superar el techo.

---

## 5. Modelo de datos (Supabase)

Migraciones en `supabase/migrations/`, aplicadas con el MCP de Supabase y guardadas también como archivos. **RLS en todas las tablas**: el servidor usa la service role; los usuarios autenticados del dashboard leen y escriben. **Realtime** en `messages`, `conversations`, `campaigns` y `campaign_recipients`. Bucket privado de Storage `media` (medios de plantillas) y `knowledge` (documentos de la memoria).

**Marcas y contactos**
- `brands`: id, key (`mirentaya` | `11diez` | `lecta`), name, created_at. Semilla con las tres.
- `contacts`: id, wa_id (único; teléfono E.164 sin `+` o BSUID), phone, bsuid, first_name, last_name, company, role, city, email, notes, consent_status (`opted_in` | `opted_out`), opted_out_at, opt_out_reason, last_marketing_at, phone_valid, phone_type (`mobile` | `landline` | `invalid`), custom_fields (jsonb), created_at, updated_at.
- `contact_brands`: contact_id, brand_id, import_id, created_at (PK compuesta). **Las etiquetas son las marcas**; un contacto puede tener varias.
- `imports`: id, brand_id, file_name, total_rows, created, updated, duplicates, invalid, landlines, **consent_source** (`evento` | `venta` | `servicio_prestado` | `contacto_de_colega`), consent_obtained_by (texto: quién lo obtuvo), consent_period (texto: fecha o periodo aproximado), consent_confirmed_by (usuario), created_at.
- `contact_fields`: id, key, label, type (`text` | `number` | `select` | `date`), options (jsonb). Campos personalizados que el agente puede llenar (por ejemplo, "Estudiantes de grado 11").

**Conversación**
- `conversations`, `messages`: como en la referencia. `conversations` + active_brand_id, active_campaign_id, bot_mode_override (`auto` | `suggest` | `off` | null), bot_paused_until. `messages` + campaign_id, template_name, interactive (jsonb: botones o lista enviados o pulsados), error_code, suggested (bool: borrador del modo sugerido).

**Memoria del agente**
- `agent_memories`: id, brand_id, version, status (`draft` | `published` | `archived`), data (jsonb con la estructura de §7.2), created_by, created_at, published_at. Una sola publicada por marca.
- `knowledge_items`: id, brand_id, kind (`servicio` | `faq` | `objecion` | `documento` | `enlace`), title, content, metadata (jsonb: precio, mostrar_precio, url, archivo), active, position, search (tsvector en español, generado), updated_at.

**Plantillas y campañas**
- `templates`: id, brand_id, name, language (`es`), category (`MARKETING` | `UTILITY`), type (`standard` | `coupon`), status (`draft` | `PENDING` | `APPROVED` | `REJECTED` | `PAUSED` | `DISABLED`), quality (`GREEN` | `YELLOW` | `RED` | `UNKNOWN`), header (jsonb: tipo, texto, storage_path del medio, header_handle), body, footer, buttons (jsonb), variables (jsonb: nombre del parámetro → campo del contacto + ejemplo), meta_template_id, rejected_reason, submitted_at, synced_at, created_at.
- `campaigns`: id, brand_id, name, objective (`appointment` | `event_rsvp` | `qualify` | `info`), template_id, status (`draft` | `scheduled` | `running` | `paused` | `auto_paused` | `completed` | `cancelled`), pause_reason, audience (jsonb: filtro o lista de ids), schedule (jsonb: inicio, **mensajes_por_dia**, ventana, días, velocidad), button_actions (jsonb: botón → acción, §8 Fase 05), followup (jsonb), stats (jsonb cacheado), created_by, created_at, started_at, completed_at.
- `campaign_recipients`: id, campaign_id, contact_id (único por campaña), step (`initial` | `followup`), status (`queued` | `excluded` | `sending` | `sent` | `delivered` | `read` | `replied` | `failed`), exclusion_reason, wamid, error_code, error_title, button_clicked, lead_status (`sin_respuesta` | `respondio` | `interesado` | `cita_agendada` | `confirmo_evento` | `no_interesado` | `no_contactar`), interest_summary, sent_at, delivered_at, read_at, replied_at, updated_at.
- `quality_events`: id, type (`phone_quality` | `template_status` | `template_quality` | `account_update` | `messaging_limit`), payload (jsonb), created_at.

**Agenda y operación**
- `appointments`: como en la referencia + brand_id, campaign_id.
- `agent_runs`: como en la referencia + brand_id, memory_version.
- `settings`: key, value (jsonb). Ej.: `bot_global_enabled`, `campaign_ceiling`, `messaging_limit_cache`, `availability` (horario general del calendario).

**Funciones SQL (RPC)**
- `ingest_inbound_message(...)`: adaptar la de la referencia.
- `claim_campaign_batch(p_limit int)`: toma destinatarios `queued` de campañas `running` respetando el cupo de cada una, con `FOR UPDATE SKIP LOCKED`; los marca `sending` y los devuelve.
- `campaign_stats(p_campaign_id uuid)`: conteos por estado, botón pulsado y lead_status.
- `search_knowledge(p_brand_id uuid, p_query text, p_limit int)`: búsqueda de texto completo en `knowledge_items` activos.

---

## 6. Reglas de Meta y anti-bloqueo (no negociables)

Contexto que el sistema respeta:
- El límite de mensajería se calcula **por portafolio** y lo comparten todos sus números, incluido el primer agente. Sin verificar el portafolio, son **250 personas nuevas cada 24 h**; con verificación, 2.000, y luego escala solo.
- Meta limita cuántos mensajes de marketing recibe cada persona y **castiga los reintentos** a quien ya alcanzó su límite.
- La calidad del número baja con bloqueos, reportes y "No me interesa". Si baja, Meta reduce el límite o pausa plantillas.

### 6.1 Consentimiento y registro
- Toda importación exige elegir el **origen del consentimiento** (Evento, Venta, Servicio prestado o Contacto de un colega), quién lo obtuvo y el periodo, y marcar la confirmación "Estas personas autorizaron que las contactemos por WhatsApp". Queda guardado en `imports` y es visible en el drawer del contacto.
- Un contacto creado por una conversación entrante queda `opted_in` con origen "escribió primero".

### 6.2 Antes de enviar (pre-chequeo al lanzar)
Cada destinatario pasa estos filtros. Si falla, queda `excluded` con el motivo visible:
1. `opted_out` → excluido siempre, en las tres marcas.
2. Número inválido o **fijo** (en Colombia empiezan por `60`) → excluido. Solo móviles `3XX` de 10 dígitos.
3. Recibió marketing hace menos de `CAMPAIGN_FREQUENCY_CAP_DAYS` días, de cualquier marca → excluido.
4. Ya está en otra campaña `running` o `scheduled` → excluido.
5. Duplicado dentro de la campaña → excluido.

### 6.3 Ritmo de envío (dosificación)
- **Mensajes por día de cada campaña**: lo define el usuario al crearla (por ejemplo, 100). Opciones rápidas: 50, 100, 150, 200 o un número libre.
- **Cupo real del día** de una campaña = el menor entre: sus mensajes por día, lo que quede del techo global `CAMPAIGN_DAILY_CAP` y el 80 % del límite real del portafolio. El límite se lee de la API (`whatsapp_business_manager_messaging_limit`) y se guarda en caché 1 hora. Si varias campañas corren a la vez, se reparten el techo en orden de creación y el panel lo muestra.
- **Velocidad** (opción de la campaña): Suave (1 mensaje cada 20–40 s), Normal (cada 5–15 s). Por defecto, Suave.
- Solo envía dentro de la ventana y los días de la campaña (hora de Bogotá) y **nunca en festivos de Colombia**.
- **Calentamiento automático** del número nuevo: día 1 máximo 50, día 2 máximo 100 y luego lo configurado, siempre que la calidad siga en `GREEN`. Interruptor visible en la campaña, activado por defecto.
- El cron corre cada minuto y toma hasta `CAMPAIGN_BATCH_SIZE` destinatarios con `claim_campaign_batch`.
- Idempotencia: un destinatario solo pasa a `sent` con un `wamid`. Los `sending` de más de 10 minutos vuelven a `queued` una sola vez.

### 6.4 Errores de Meta (webhook `statuses[].errors[].code`)
- `131049` (límite de marketing por usuario): `failed`, **sin reintento automático**. Reintento manual permitido después de 7 días.
- `131050` (el usuario dejó de recibir marketing): `opted_out` en las tres marcas.
- `131026` (no entregable, por ejemplo sin WhatsApp): `failed` y `phone_valid = false`.
- `131048` o `131056` (límite de spam o de envíos al mismo usuario): **pausa automática** de todas las campañas.
- Cualquier otro: `failed` con código y título visibles.

### 6.5 Pausa automática
Pasa las campañas `running` a `auto_paused` con aviso en el panel si:
- La calidad del número baja a `YELLOW` o `RED`, o baja el límite (`phone_number_quality_update`).
- Una plantilla pasa a `PAUSED`, `DISABLED` o calidad `RED` (`message_template_status_update`, `message_template_quality_update`): se pausan las campañas que la usan.
- Hay una alerta de cuenta (`account_update`).
- En una campaña, las bajas y los "No me interesa" superan `CAMPAIGN_AUTOPAUSE_OPTOUT_RATE` de los entregados (evaluado desde 30 entregados), o los fallidos superan `CAMPAIGN_AUTOPAUSE_FAIL_RATE`.

Reanudar siempre es manual.

### 6.6 Baja (opt-out)
- Toda plantilla de **marketing** lleva el botón de respuesta rápida **"No me interesa"**. El creador de plantillas lo agrega por defecto y no deja enviar a Meta una plantilla de marketing sin él.
- Se da de baja al contacto si pulsa ese botón o escribe "no me interesa", "no más", "stop", "baja", "no me escriban" o "eliminar mis datos" (palabras clave y, como respaldo, la herramienta `register_opt_out` del agente). El bot confirma una sola vez, en corto y sin insistir.
- La baja aplica a las **tres marcas** (es el mismo número).

### 6.7 Contenido
- El creador de plantillas exige que la marca aparezca en el encabezado o en la primera línea del cuerpo, porque el número es compartido.
- Seguimiento automático: **máximo uno** por campaña, con otra plantilla, solo a quienes no respondieron, después de N días (por defecto 4).

### 6.8 Preparado para el cambio de Meta
Meta va a mover el marketing de Cloud API a la **Marketing Messages API for WhatsApp**. Encapsula el envío de plantillas de marketing en `lib/whatsapp/marketing.ts` con una interfaz única, para cambiar de API con una variable.

---

## 7. Memoria del agente (módulo 5)

Inspirado en "Bot Goals", "Bot Settings" y "Bot Training" de GoHighLevel y en los agentes de respond.io: el usuario **elige opciones**; el sistema **compila** el prompt. Nada de un gran cuadro de texto.

### 7.1 Estructura de la pantalla
- Selector de marca arriba (Mirentaya · 11DIEZ · LECTA) y una pestaña **General** (reglas que aplican a las tres).
- A la izquierda, secciones como tarjetas; a la derecha, el **probador** fijo (chat simulado, §7.4).
- Barra superior: estado (Borrador o Publicada), **Publicar**, **Ver prompt generado** (solo lectura, `PromptPreviewModal`), **Historial** (`VersionHistoryModal`, con restaurar).

### 7.2 Secciones y controles

**1. Identidad**
- Nombre del asistente (campo corto).
- Rol (tarjetas de selección): Asesor comercial · Recepcionista · Soporte · Anfitrión de evento.
- Presentarse como "asistente virtual" (interruptor, activado por defecto).

**2. Estilo**
- Trato (segmentado): Tú · Usted.
- Tono (segmentado): Cercano · Profesional · Formal.
- Largo de respuesta (segmentado): Corta · Media · Detallada.
- Emojis (segmentado): Nunca · Pocos · Normal.
- Usar el nombre del contacto (interruptor).
- Responder en el idioma del contacto (interruptor).

**3. Objetivo**
- Objetivo principal (tarjetas): Agendar cita · Confirmar asistencia a evento · Calificar y pasar a un asesor · Solo informar.
- Objetivo secundario (selector, opcional): por ejemplo, "si no asiste al evento, ofrecer demo".
- Intensidad comercial (deslizador de 3 pasos): Suave · Equilibrada · Directa.

**4. Conocimiento** (tarjetas editables, cada una con interruptor de activo y orden arrastrable)
- **Ficha de la marca:** descripción en una línea (máx. 160 caracteres), sitio web, cobertura (selector: Medellín · Colombia · Latinoamérica).
- **Servicios o productos:** nombre, descripción corta (máx. 200), precio (campo) y cómo manejarlo (segmentado: Mostrar · Solo "desde" · Nunca, se habla en la cita).
- **Preguntas frecuentes:** pares de pregunta y respuesta corta.
- **Objeciones:** chips predefinidos ("Es muy caro", "Ya tengo proveedor", "No tengo tiempo", "Envíame información", "Lo tengo que consultar") más chips propios; cada uno con su respuesta corta.
- **Documentos y enlaces:** subir PDF, DOCX o TXT, o pegar una URL. Se extrae el texto, se guarda en `knowledge_items` y el agente lo consulta con la herramienta `search_knowledge`. Botón **Actualizar** para volver a leer una URL.
- **Evento** (solo si el objetivo es evento): nombre, fecha, hora, modalidad (Presencial · Virtual), lugar o enlace, cupos, permite acompañantes (interruptor + máximo), costo (Gratis o valor).

**5. Calificación**
- Preguntas de calificación como lista ordenable; cada una con interruptor, "obligatoria antes de agendar" y el **campo del contacto** donde se guarda la respuesta (`contact_fields`).
- Datos a capturar (casillas): nombre, correo, empresa o colegio, cargo, ciudad.

**6. Citas**
- Tipo de cita: nombre, duración (15 · 30 · 45 · 60 min), modalidad (Meet · Presencial · Ambas).
- Ofrecer horarios como lista de WhatsApp (interruptor): el bot envía una lista interactiva con los próximos espacios.
- Pedir correo antes de agendar (interruptor).
- Anticipación mínima y días hacia adelante (selectores).

**7. Acciones permitidas** (interruptores): agendar, reprogramar, cancelar, confirmar asistencia, actualizar estado del lead, guardar datos del contacto, enviar botones o listas, dar de baja, pasar a un asesor.

**8. Paso a un asesor**
- Disparadores (chips): pide hablar con una persona · queja o molestia · pregunta de precio sin respuesta configurada · N mensajes sin avanzar (número) · palabras clave (campo de etiquetas).
- Mensaje de transferencia (campo corto, máx. 160).
- Al transferir: pausar el bot en ese chat (interruptor) y marcar "necesita humano".

**9. Comportamiento**
- Modo (tarjetas): **Automático** (responde solo) · **Sugerido** (redacta y tú apruebas en el Chat) · **Apagado**.
- Esperar antes de responder (deslizador 3–20 s; agrupa mensajes seguidos).
- Máximo de respuestas del bot por conversación (número; al llegar, pasa a un asesor).
- Si un humano escribe en el chat, pausar el bot por (selector: 2 h · 12 h · 24 h · hasta reactivarlo).
- Horario del bot (segmentado): 24/7 · Solo en horario laboral.

**10. Límites** (pestaña General y por marca)
- Chips predefinidos: no prometer resultados · no dar asesoría tributaria o legal definitiva · no hablar de la competencia · no inventar precios ni datos · no compartir datos de otros clientes. Más chips propios.

### 7.3 Compilación del prompt
`lib/agent/prompt.ts` arma el system prompt **solo** a partir de la memoria publicada de la marca + la pestaña General + el contexto de la conversación (campaña, botón pulsado, datos del contacto, fecha y hora de Bogotá). Cada opción se traduce a instrucciones fijas en código; no hay texto libre del usuario fuera de los campos cortos y el conocimiento. Los campos vacíos no se mencionan: el agente dice que un asesor confirma el dato.

### 7.4 Probador
Chat simulado (adaptar `AgentSimulator`) con selector "Simular como": contacto nuevo · respondió a una campaña (elige campaña y botón pulsado). Muestra las herramientas que el agente llamó en cada turno. Usa `WHATSAPP_DRY_RUN` y `CALENDAR_DRY_RUN` internamente.

### 7.5 Herramientas del agente
Adaptadas de la referencia: `check_availability`, `book_appointment`, `reschedule_appointment`, `cancel_appointment`, `list_my_appointments`, `request_human`. Nuevas:
- `search_knowledge(query)`
- `update_lead(lead_status, interest_summary)`
- `save_contact_field(field_key, value)`
- `confirm_event_attendance(attending, guests?)`
- `send_buttons(text, buttons[])`: hasta 3 botones de respuesta (máx. 20 caracteres cada uno).
- `send_list(text, button_label, rows[])`: lista interactiva de hasta 10 opciones (usada para horarios).
- `register_opt_out(reason)`

Solo están disponibles las que la sección 7 de la memoria tenga activadas.

**Marca activa de la conversación:** la de la campaña más reciente enviada al contacto. Si no hay campaña, la etiqueta única del contacto. Si tiene varias y no hay campaña reciente, el agente pregunta con un `send_buttons` de las marcas. Se guarda en `conversations.active_brand_id`.

El agente **nunca** inicia conversaciones ni envía plantillas; solo responde dentro de la ventana de 24 h. Reutiliza de la referencia la agrupación de mensajes, las notas de voz, el bloqueo por conversación, el bot global y el formato de WhatsApp.

---

## 8. Fases

Construye en este orden. Una fase termina cuando todos sus criterios están en `[x]` y la batería de §9 pasa.

### Fase 01 · Base, datos, webhook y motor del agente
- Estructura, `lib/config.ts`, `.env.example`, recursos de `recursos/`, login y rutas protegidas.
- Migraciones completas de §5 + semilla (§11).
- Webhook: mensajes, respuestas a botones y listas, estados, calidad, plantillas y cuenta. Ignora otro `phone_number_id`.
- Motor del agente con memoria por marca (§7.3, §7.5) y notas de voz.
- `/privacidad` y `/eliminacion-de-datos`.

Criterios:
- [ ] Webhook: verificación correcta e incorrecta, firma inválida → 401/403, `wamid` duplicado ignorado, otro `phone_number_id` ignorado, BSUID.
- [ ] Un contacto que responde a una campaña de LECTA recibe respuesta con la memoria de LECTA (simulado).
- [ ] "No me interesa" (botón o texto) da de baja en las tres marcas.

### Fase 02 · Memoria del agente
Todo §7, con guardado como borrador, publicar, historial y restaurar.

Criterios:
- [ ] Cambiar una opción (por ejemplo, Tú → Usted) cambia el prompt compilado (test de snapshot por opción).
- [ ] Un documento PDF de prueba se extrae y `search_knowledge` lo encuentra.
- [ ] Con "Agendar" desactivado, el agente no recibe las herramientas de citas.
- [ ] El probador muestra las herramientas llamadas.

### Fase 03 · Contactos
- Tabla densa con búsqueda, paginación del lado del servidor y filtros: **etiqueta** (Mirentaya, 11DIEZ, LECTA; múltiple), válido o inválido, dado de baja, estado del lead, nunca contactado, respondió, con cita, ciudad, empresa y campos personalizados.
- **Importar** CSV o XLSX en 4 pasos: subir → mapear columnas (incluye crear campo personalizado) → elegir marca y **origen del consentimiento** (§6.1) → vista previa con válidos, inválidos, fijos y duplicados → confirmar. Normalización a E.164 (+57 por defecto). Si el contacto ya existe, se fusiona y gana la etiqueta; nunca se duplica.
- **Selección masiva** (página o todos los del filtro) con acciones: agregar o quitar etiqueta, **crear campaña con esta selección**, cambiar estado del lead, dar de baja, pausar el bot, exportar CSV y eliminar (con confirmación).
- Drawer: datos, etiquetas, origen del consentimiento, campos personalizados, historial de campañas con su estado, citas y acceso al chat.

Criterios:
- [ ] Un CSV de prueba con 1 duplicado, 1 fijo y 1 inválido deja los conteos correctos.
- [ ] Seleccionar todos los del filtro funciona con más de una página.
- [ ] No se puede confirmar una importación sin origen de consentimiento.

### Fase 04 · Creador de plantillas (dentro de Campañas, pestaña Plantillas)
Como el de GoHighLevel: se crean dentro de la plataforma y se envían a Meta desde ahí.

**Paso 1 · Tipo:** marca, categoría (Marketing · Utilidad) y tipo (Estándar · Cupón con botón "Copiar código").

**Paso 2 · Contenido**, con **vista previa en vivo** tipo teléfono a la derecha (burbuja blanca con borde sobre fondo `#FAFAFA`, botones como filas debajo, según el sistema de diseño):
- **Nombre:** se genera en minúsculas con guiones bajos y se valida que sea único.
- **Idioma:** `es` (español).
- **Encabezado:** Ninguno · Texto (máx. 60 caracteres, una variable como máximo) · Imagen · Video · Documento. El medio se sube a Storage y, al enviar a Meta, a la Resumable Upload API para obtener el `header_handle`.
- **Cuerpo:** máx. 1.024 caracteres, barra con *negrita*, _cursiva_, ~tachado~ y **Insertar variable** (chips: nombre, empresa, ciudad, cargo y campos personalizados). Cada variable pide un valor de ejemplo. Contador de caracteres.
- **Pie:** máx. 60 caracteres, sin variables.
- **Botones** (hasta 10): Respuesta rápida (hasta 10, máx. 25 caracteres) · Ir al sitio web (hasta 2, URL con una variable opcional al final) · Llamar (1) · Copiar código (1, solo tipo Cupón). El creador agrupa las respuestas rápidas juntas, como exige Meta.
- **Generar con IA:** a partir del objetivo y la memoria de la marca, propone cuerpo y botones respetando los límites. El usuario edita.

**Paso 3 · Revisión antes de enviar a Meta** (lista de chequeo bloqueante): marca nombrada al inicio · botón "No me interesa" en marketing · ejemplos en todas las variables · ninguna variable al principio ni al final del cuerpo, ni dos seguidas · límites de caracteres · reglas de botones. Botón **Enviar a Meta** (solo cuando el usuario lo pulse).

**Gestión:** lista con estado (Borrador, En revisión, Aprobada, Rechazada, Pausada) y calidad, motivo de rechazo, **Duplicar y corregir**, **Sincronizar con Meta** y actualización automática por webhook. Una plantilla aprobada no se edita: se duplica.

Plantillas sugeridas que el sistema deja como **borradores** de semilla (no las envía): `mirentaya_asesoria_contable`, `11diez_invitacion_evento`, `lecta_demo_icfes`, cada una con botones de respuesta rápida (por ejemplo, "Quiero agendar", "Más información", "No me interesa").

Criterios:
- [ ] Cada regla de la lista de chequeo tiene un test que la hace fallar y pasar.
- [ ] El JSON que se enviaría a Meta para una plantilla con imagen, variables nombradas, URL y respuestas rápidas coincide con un snapshot válido (en modo simulado).
- [ ] Un webhook simulado de aprobación y otro de rechazo actualizan el estado y el motivo.

### Fase 05 · Campañas
**Lista:** nombre, marca, estado, progreso (enviados de total), **ritmo (mensajes por día)**, entregados, leídos, respondieron, interesados, citas o confirmaciones, bajas, fallidos y costo estimado. Filtros por marca y estado.

**Crear campaña** (asistente de 6 pasos):
1. **Datos:** nombre, marca y objetivo.
2. **Audiencia:** por etiqueta y filtros, o una selección traída de Contactos. Muestra cuántos hay.
3. **Mensaje:** solo plantillas `APPROVED` de esa marca; mapeo de variables a campos del contacto con valor de respaldo (por ejemplo, si no hay nombre, "hola"); vista previa con un contacto real.
4. **Ritmo y horario:**
   - **Mensajes por día** (50 · 100 · 150 · 200 · número libre).
   - Inicio (ahora o fecha y hora), ventana horaria, días de la semana, velocidad (Suave · Normal) y calentamiento (interruptor).
   - Cálculo en vivo: "Se enviará a N contactos en X días hábiles, terminando aprox. el [fecha]".
5. **Respuestas:** qué pasa cuando el contacto responde.
   - Por cada botón de respuesta rápida de la plantilla, una acción (selector): Que el agente continúe con el objetivo · Ofrecer horarios (lista) · Enviar información y seguir · Confirmar asistencia · Pasar a un asesor · Dar de baja ("No me interesa" queda fijo en Dar de baja).
   - Modo del agente para esta campaña (Automático · Sugerido · Apagado; por defecto, el de la memoria).
   - Seguimiento automático (interruptor): plantilla, días de espera y a quién (No respondieron · Leyeron y no respondieron).
6. **Revisión y lanzamiento:** pre-chequeo de §6.2 con conteos por motivo, enviables, costo estimado, días estimados y recordatorio del límite del portafolio. Botones **Programar** o **Lanzar**.

**Detalle de campaña:**
- Embudo: en cola → enviados → entregados → leídos → respondieron → interesados → cita o confirmación.
- Clics por botón.
- Tabla de destinatarios: estado de envío, botón pulsado, **estado del lead**, extracto de la última respuesta, hora y acceso al chat. Filtros por cada columna y selección masiva (cambiar estado, pasar a asesor, exportar).
- Acciones: pausar, reanudar, cancelar, editar el ritmo (mensajes por día) en caliente, duplicar, exportar CSV, "crear seguimiento para este segmento" y reintento manual de fallidos elegibles.
- Línea de tiempo: inicio, pausas automáticas con su motivo, cambios de ritmo y fin.

**Indicador global** arriba del módulo: límite del portafolio, usados hoy, calidad del número y campañas en pausa automática.

**Motor de envío:** `/api/cron/campaigns` + `pg_cron` (§2 y §6.3) y seguimiento automático.

Criterios:
- [ ] Campaña simulada de 1.000 destinatarios con 100 por día: envía 100 por día hábil, no envía fuera de la ventana ni en festivos y termina en 10 días hábiles.
- [ ] Dos campañas activas no superan juntas el techo global.
- [ ] Cambiar el ritmo en caliente aplica desde la siguiente ejecución.
- [ ] Dos ejecuciones simultáneas del cron no envían doble a nadie.
- [ ] Webhooks simulados con `131049`, `131050`, `131026` y `131048` producen el efecto de §6.4.
- [ ] Calidad `YELLOW` y plantilla `PAUSED` pasan las campañas a `auto_paused`.
- [ ] Un clic en cada botón ejecuta la acción configurada.

### Fase 06 · Chat general
- Bandeja en tiempo real con filtros: marca, campaña, necesita humano, sin leer, sugerencias pendientes y estado del lead.
- Hilo con mensajes, plantillas enviadas (marcadas), botones y listas (enviados y pulsados), notas de voz transcritas y estados de entrega.
- **Modo sugerido:** el borrador del bot aparece encima del campo de texto con Enviar · Editar · Descartar.
- Responder a mano dentro de las 24 h (pausa el bot según §7.2-9); fuera de la ventana, solo enviar una plantilla aprobada.
- Panel lateral: datos, etiquetas, campos personalizados, campaña activa, estado del lead editable y citas.
- Bot global y bot por chat.

Criterios:
- [ ] Un mensaje insertado desde Node llega por Realtime a la suscripción del cliente.
- [ ] Fuera de 24 h el campo de texto se bloquea y solo ofrece plantillas.
- [ ] En modo sugerido no se envía nada hasta aprobar.

### Fase 07 · Calendario
- **Un único Google Calendar** (`GOOGLE_CALENDAR_ID`) para las tres marcas. Las citas del bot se crean con el título `[Marca] Tipo de cita · Nombre` y enlace de Meet si es virtual.
- Vista semanal y lista; filtro por marca; detalle con acceso al chat; mover y cancelar desde el panel (avisa al cliente por WhatsApp si la ventana de 24 h está abierta; si no, ofrece plantilla).
- Horario general en `settings.availability`: lunes a viernes de 7:00 a 19:00, sin festivos, editable desde el Calendario. Cada marca define duración y modalidad en su memoria.
- La disponibilidad lee los ocupados de `GOOGLE_BUSY_CALENDAR_IDS`, así que **respeta las citas del primer agente** si comparten calendario.

Criterios:
- [ ] Pasan los tests de disponibilidad de la referencia.
- [ ] Agendar, mover y cancelar en simulado, y un ciclo real con un evento `[TEST]` que se borra al final.

---

## 9. Verificación (en cada iteración, sin navegador)

Scripts obligatorios en `package.json`:
- `typecheck`, `lint`, `test`, `build`
- `check:env`: valida `.env.local` sin imprimir valores.
- `check:design`: el de `recursos/check-design.js`, ampliado para fallar también con colores hex fuera de la paleta de §10.
- `smoke`: **solo lecturas** reales a Meta (número, límite del portafolio, plantillas), OpenAI (lista de modelos), Google (eventos de hoy) y Supabase (consulta simple).
- `check:secrets`: lee los valores de `.env.local` (sin imprimirlos) y falla si alguno de más de 8 caracteres aparece en un archivo que git vaya a subir (`git ls-files` + archivos en stage). También falla si un archivo `.env*` distinto de `.env.example` está en stage, o si hay patrones de llaves (`sk-`, `EAA`, `sb_secret_`, `GOCSPX-`, `ghp_`, `github_pat_`, JWT de Supabase). Solo informa archivo y línea, nunca el valor.

Pruebas mínimas: las de los criterios de cada fase, más:
- Rutas protegidas sin sesión → `/login`.
- Componentes con jsdom: tabla de contactos con selección masiva, creador de plantillas con vista previa, asistente de campaña, detalle de campaña, Memoria del agente y bandeja.

Datos de prueba: `wa_id` con prefijo `TEST-` y eventos con `[TEST]`. Bórralos al terminar cada suite y verifica al final que no quede ninguno.

---

## 10. Sistema de diseño (idéntico al primer agente)

Estilo **neutro, sobrio y profesional, principalmente blanco**. Debe verse como una herramienta interna, no como una plantilla genérica de SaaS.

- **Tipografía:** solo Geist Sans con `next/font`. Pesos 400, 500 y 600. Tamaños 12, 13, 14, 16 y 20 px. `tabular-nums` en tablas, horas, conteos y costos.
- **Colores** (`recursos/globals.css`): fondo `#FFFFFF`, superficies `#FAFAFA`, bordes `#E5E5E5` (1 px), texto `#0A0A0A` / `#525252` / `#A3A3A3`, acento único negro `#0A0A0A` (botón primario negro con texto blanco). Estados solo en badges con fondo tenue: verde `#15803D`, ámbar `#B45309`, rojo `#B91C1C`.
- **Las marcas no tienen color:** `BrandBadge` (texto en badge neutro). Estados con `StatusBadge`.
- Sin degradados, sin sombras marcadas (solo muy sutil en popovers y diálogos), sin emojis en la interfaz, sin ilustraciones.
- Bordes de 6 px (4 px en badges). Íconos `lucide-react` de 16 px con trazo 1.5.
- **Controles de la Memoria:** segmentados con borde `#E5E5E5` y opción activa en negro con texto blanco; tarjetas de selección con borde de 1 px que pasa a negro al elegirlas; interruptores negros; chips neutros con borde.
- Densidad media-alta: tablas compactas, espaciado múltiplo de 4 px.
- Solo modo claro. Español de Colombia. Fechas como `lun 6 oct, 3:30 p. m.` y dinero como `$ 1.250.000 COP` o `USD 12,50`.
- Barra lateral: `recursos/Sidebar.tsx`.
- Gráficos (embudo, progreso, clics por botón): barras horizontales simples en negro y grises.
- Si usas shadcn/ui, reestilízalo a este sistema.

---

## 11. Semilla inicial

Cárgala como **borrador** de la memoria de cada marca (no publicada) y como borradores de plantillas. El usuario la completa y publica desde el panel. Ningún dato faltante bloquea la construcción.

**General:** Trato Tú, tono Cercano, respuestas Cortas, emojis Pocos, modo Automático, espera 6 s, máximo 25 respuestas por conversación, pausa de 12 h si escribe un humano. Límites: los cinco chips predefinidos activados.

**Mirentaya:** rol Asesor comercial · objetivo Agendar cita · cita "Asesoría contable", 30 min, Meet · calificación: ¿empresa o persona natural?, ¿tiene contador hoy?, ¿cuántas facturas emite al mes?, ¿qué necesita resolver primero? · servicio semilla: "Contabilidad para empresas y personas" (precio: Nunca, se habla en la cita).

**11DIEZ:** rol Anfitrión de evento · objetivo Confirmar asistencia · objetivo secundario: si no puede asistir, ofrecer demo de 30 min por Meet · tarjeta de Evento vacía (el usuario la llena) · producto semilla: "App para contadores".

**LECTA:** rol Asesor comercial · objetivo Agendar cita · cita "Demo LECTA", 30 min, Meet · calificación: cargo de quien responde, número de estudiantes de grado 11, cómo preparan hoy el ICFES, ciudad · servicios semilla:
1. **Gestión académica:** LMS ligero para colegios colombianos. Tareas con fecha y adjuntos, entregas digitales, calificación por periodo compatible con el SIE, portal de padres, trabajos individuales o grupales y recursos por asignatura.
2. **Entrenamiento ICFES (módulo principal):** simulacros adaptativos, banco de más de 500 preguntas alineadas con el ICFES, rankings en tiempo real, predicción de puntajes, analíticas por estudiante y reportes por grado e institución.
3. **Lecta Brain AI:** calificación de trabajos contra la rúbrica (el docente aprueba o edita), generación de evaluaciones y comunicación con padres.

**Campos personalizados semilla:** "Tipo de cliente" (Empresa · Persona natural), "Facturas al mes" (número), "Estudiantes de grado 11" (número), "Cargo" (texto).

---

## 12. Al terminar (cierre en GitHub)

1. Corre la batería completa una última vez desde cero y confirma que no quedan datos `TEST-` ni eventos `[TEST]`.

2. **Organiza `.env.local` para exportarlo a Vercel** (sin mostrar valores en ningún momento):
   - Reordénalo en bloques con un comentario de título: Meta · OpenAI · Google · Supabase · App · Campañas · Costos · Simulación · Solo local. Elimina duplicados y variables que el código no usa (anótalas en `PROGRESS.md` por nombre, sin valor).
   - Deja `WHATSAPP_DRY_RUN=false` y `CALENDAR_DRY_RUN=false` (en las pruebas se fuerzan a `true` desde la configuración de Vitest, no desde este archivo).
   - Genera **`.env.vercel`** (ignorado por git): las mismas variables **excepto** las del bloque "Solo local" (`GITHUB_TOKEN`), listo para pegar en Vercel → Settings → Environment Variables → "Import .env". `APP_BASE_URL` queda vacía con un comentario: se llena después del primer despliegue.
   - Actualiza `.env.example` con las mismas claves de `.env.vercel`, sin valores y con una línea de comentario por variable que diga qué es y de dónde sale.

3. Crea `docs/DEPLOY.md` con los pasos manuales del usuario, **después** de GitHub:
   - Vercel: importar el repositorio `St4keholders/Publicidad-sh`, pegar `.env.vercel` y desactivar Deployment Protection en producción.
   - Copiar la URL de producción a `APP_BASE_URL` (en Vercel y en `.env.local`) y activar el `pg_cron` con el comando o la migración que dejaste lista.
   - Meta: webhook `https://<proyecto>.vercel.app/api/webhooks/whatsapp` + verify token; suscribir `messages`, `message_template_status_update`, `message_template_quality_update`, `phone_number_quality_update` y `account_update`; activar "Suscribir webhooks" **solo** en la cuenta de WhatsApp **Publicidad SH** (nunca en Stakeholders); publicar la app con `/privacidad` y `/eliminacion-de-datos`; revisar el **nombre visible** del número en WhatsApp Manager.
   - Crear el usuario del dashboard en Supabase Auth.
   - Completar y publicar la Memoria de cada marca, terminar las plantillas y enviarlas a Meta desde el panel.
   - Orden recomendado: campaña de **11DIEZ** (10 contactos) como prueba de punta a punta; luego Mirentaya y LECTA a 100 por día con calentamiento.

4. Crea `docs/AUDITORIA.md`: qué se construyó por fase, resultado de cada verificación con evidencia (comandos y salidas resumidas), criterios cumplidos y pendientes, decisiones técnicas, riesgos conocidos y archivos clave por módulo.

5. **Subida final a GitHub:**
   - `check:secrets` en verde.
   - Commit final `chore: cierre, documentación de despliegue y auditoría` y `git push origin main`.
   - Verifica que el push llegó: `git ls-remote origin main` debe coincidir con `git rev-parse HEAD`.
   - Verifica que en el remoto no hay ningún `.env*` salvo `.env.example`: `git ls-tree -r --name-only origin/main`.

6. Responde con un resumen corto: hash del último commit, qué quedó en el repositorio y los pasos de `docs/DEPLOY.md` en una lista breve.

Empieza ya por la Fase 01.
