# Guía de Despliegue y Puesta en Producción · Publicidad SH (Stakeholders)

Esta guía resume los pasos manuales que debes ejecutar después de tener el código en el repositorio privado `St4keholders/Publicidad-sh`.

> **Importante:** Nunca subas `.env.local` ni `.env.vercel` a GitHub. El archivo `.env.vercel` fue generado localmente (ignorado por git) listo para importar en Vercel sin las variables de uso exclusivamente local.

---

## 1. Completar la credencial pendiente de Meta (`WHATSAPP_TOKEN`)

Durante la construcción la variable `WHATSAPP_TOKEN` quedó vacía. Antes de lanzar campañas reales:

1. Entra a **Meta Business Suite → Configuración del negocio → Usuarios del sistema**.
2. Selecciona (o crea) el System User con acceso a la cuenta de WhatsApp **Publicidad SH** y a la app de Meta.
3. Genera un **token permanente** con los permisos:
   - `whatsapp_business_messaging`
   - `whatsapp_business_management`
4. Pega el valor en `WHATSAPP_TOKEN=` dentro de tu `.env.local` y de tu `.env.vercel` (o directamente en Vercel en el paso siguiente).
5. Opcionalmente ejecuta en local `npm run smoke` para confirmar que las lecturas reales a Meta Cloud API (número, portafolio y plantillas) responden `OK`.

---

## 2. Desplegar en Vercel

1. Entra a [Vercel](https://vercel.com/) → **Add New → Project** e importa el repositorio privado **`St4keholders/Publicidad-sh`** (rama `main`).
2. En **Settings → Environment Variables**, haz clic en **Import .env** y pega el contenido completo de tu archivo local `.env.vercel`.
   - Verifica que `WHATSAPP_TOKEN` tenga el token del paso 1.
   - Verifica que `WHATSAPP_DRY_RUN=false` y `CALENDAR_DRY_RUN=false`.
   - Deja `APP_BASE_URL` vacía para este primer despliegue (la llenarás en el paso 3).
3. Ejecuta el despliegue inicial (**Deploy**).
4. En **Settings → Deployment Protection**, **desactiva Deployment Protection en producción** (Standard / Vercel Authentication en `Production` debe quedar desactivado o con bypass para rutas API) para que los webhooks de Meta (`/api/webhooks/whatsapp`) y `pg_cron` (`/api/cron/campaigns`) no reciban `401/403` de Vercel.
5. Verifica salud de la instancia abriendo `https://<tu-proyecto>.vercel.app/api/health`.

---

## 3. Configurar `APP_BASE_URL` y activar `pg_cron` en Supabase

1. Copia la URL de producción asignada por Vercel (sin barra final, por ejemplo `https://publicidad-sh.vercel.app`).
2. Pégala en `APP_BASE_URL` en:
   - **Vercel → Settings → Environment Variables** (Production) y haz un **Redeploy**.
   - Tu archivo local `.env.local`.
3. Entra al proyecto **PUBLICIDAD SH** en Supabase Dashboard → **SQL Editor** y ejecuta la función ya instalada por la migración `20261129000003_pg_cron_setup.sql`:

```sql
SELECT enable_campaigns_cron(
  'https://<tu-proyecto>.vercel.app',
  '<VALOR_DE_CRON_SECRET_EN_TU_ENV>'
);
```

Esto programa la invocación automática cada 5 minutos de `POST https://<tu-proyecto>.vercel.app/api/cron/campaigns` con cabecera `Authorization: Bearer <CRON_SECRET>`.

Si en algún momento necesitas detener el cron desde SQL:

```sql
SELECT disable_campaigns_cron();
```

---

## 4. Configurar Webhook y App en Meta (WhatsApp Cloud API)

1. Entra a **Meta for Developers → tu App → WhatsApp → Configuración**.
2. En **Webhook**, haz clic en **Editar**:
   - **URL de devolución de llamada:** `https://<tu-proyecto>.vercel.app/api/webhooks/whatsapp`
   - **Token de verificación:** el valor exacto de `WHATSAPP_VERIFY_TOKEN` en tu `.env.vercel`.
3. Haz clic en **Verificar y guardar** (el endpoint valida el `hub.verify_token` y responde `200`).
4. En **Campos del webhook**, suscríbete a exactamente estos **5 campos**:
   - `messages`
   - `message_template_status_update`
   - `message_template_quality_update`
   - `phone_number_quality_update`
   - `account_update`
5. **CRÍTICO — Aislamiento con el primer agente:**
   - Activa **Suscribir webhooks** **únicamente** en la cuenta de WhatsApp Business (WABA) **Publicidad SH** (+57 300 040 7218).
   - **NUNCA** suscribas esta app a la WABA principal **Stakeholders** (el código igualmente ignora cualquier `phone_number_id` distinto, pero mantener la suscripción aislada evita tráfico cruzado).
6. En **Configuración de la app → Básica**, agrega las URLs públicas incluidas en este proyecto y cambia la app a modo **Activo (Live)**:
   - Política de privacidad: `https://<tu-proyecto>.vercel.app/privacidad`
   - Eliminación de datos de usuario: `https://<tu-proyecto>.vercel.app/eliminacion-de-datos`
7. Entra a **WhatsApp Manager → Números de teléfono** y revisa que el **nombre visible (*display name*)** del número `+57 300 040 7218` esté aprobado y sea coherente con las tres marcas de Stakeholders antes de iniciar envíos salientes.

---

## 5. Crear el usuario del panel en Supabase Auth

El acceso a `/dashboard/*` está protegido por sesión de Supabase Auth (`proxy.ts`):

1. Entra a Supabase Dashboard (proyecto **PUBLICIDAD SH**) → **Authentication → Users**.
2. Haz clic en **Add user → Create new user**.
3. Ingresa el correo y la contraseña del operador (marca **Auto Confirm User**).
4. Verifica el ingreso en `https://<tu-proyecto>.vercel.app/login`.

---

## 6. Completar y publicar Memoria del agente y Plantillas

Al abrir el panel por primera vez encontrarás la semilla cargada como **borradores** (ningún mensaje sale hasta que publiques y apruebes):

1. Ve a **Memoria del agente** (`/dashboard/memoria`):
   - **General:** revisa trato, tono, límites, pausa de 12 h por intervención humana y modo por defecto (`Automático` o `Sugerido`). Haz clic en **Publicar**.
   - **Mirentaya:** revisa preguntas de calificación, asesoría contable (30 min, Meet) y base de conocimiento. Haz clic en **Publicar**.
   - **11DIEZ:** completa la tarjeta de **Evento** (fecha, hora, lugar/enlace, cupos) y revisa el objetivo secundario (demo de 30 min por Meet si no puede asistir). Haz clic en **Publicar**.
   - **LECTA:** revisa los tres módulos semilla (Gestión académica, Entrenamiento ICFES, Lecta Brain AI), carga documentos PDF/DOCX adicionales si aplica y haz clic en **Publicar**.
   - Usa el **Probador** integrado para validar respuestas y herramientas por marca antes de lanzar.
2. Ve a **Campañas → Plantillas** (`/dashboard/campanas`):
   - Revisa y completa los tres borradores semilla: `mirentaya_asesoria_contable`, `11diez_invitacion_evento` y `lecta_demo_icfes`.
   - Verifica el chequeo bloqueante del Paso 3 (marca al inicio, botón "No me interesa", ejemplos en variables, límites de caracteres).
   - Pulsa **Enviar a Meta** en cada plantilla y espera la aprobación automática vía webhook (`message_template_status_update`) o usa **Sincronizar con Meta**.

---

## 7. Orden recomendado de lanzamiento

1. **Prueba piloto con 11DIEZ (10 contactos):**
   - Importa una lista pequeña de 10 contactos propios o de prueba en **Contactos** confirmando origen de consentimiento.
   - Lanza la primera campaña de **11DIEZ** (ej. 10/día) y valida de punta a punta: entrega, lectura, clic en botones, respuesta del agente IA en **Chat general**, confirmación o agendamiento en **Calendario** y opt-out con "No me interesa".
2. **Escalamiento controlado con Mirentaya y LECTA:**
   - Una vez validada la prueba piloto y con la calidad del número en verde (`GREEN`), lanza Mirentaya y LECTA a **100 mensajes/día** con el interruptor de **Calentamiento** activado.
   - Monitorea en la cabecera de **Campañas** el uso diario del portafolio compartido (recuerda que el límite del portafolio en Meta es compartido con el primer agente de Stakeholders).
