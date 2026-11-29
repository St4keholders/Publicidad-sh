-- 01: Esquema completo de Stakeholders Publicidad (Mirentaya · 11DIEZ · LECTA)
-- Incluye: 16 tablas, índices, FTS español, RPCs atómicas, RLS, Storage y Realtime.

-- 1. Brands (Marcas / Etiquetas)
CREATE TABLE IF NOT EXISTS brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT UNIQUE NOT NULL CHECK (key IN ('mirentaya', '11diez', 'lecta')),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Imports (Registro de importaciones y consentimiento §6.1)
CREATE TABLE IF NOT EXISTS imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  total_rows INT NOT NULL DEFAULT 0,
  created INT NOT NULL DEFAULT 0,
  updated INT NOT NULL DEFAULT 0,
  duplicates INT NOT NULL DEFAULT 0,
  invalid INT NOT NULL DEFAULT 0,
  landlines INT NOT NULL DEFAULT 0,
  consent_source TEXT NOT NULL CHECK (consent_source IN ('evento', 'venta', 'servicio_prestado', 'contacto_de_colega')),
  consent_obtained_by TEXT NOT NULL,
  consent_period TEXT NOT NULL,
  consent_confirmed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Contacts
CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wa_id TEXT UNIQUE,
  phone TEXT,
  bsuid TEXT,
  username TEXT,
  first_name TEXT,
  last_name TEXT,
  company TEXT,
  role TEXT,
  city TEXT,
  email TEXT,
  notes TEXT,
  consent_status TEXT NOT NULL DEFAULT 'opted_in' CHECK (consent_status IN ('opted_in', 'opted_out')),
  consent_origin TEXT,
  opted_out_at TIMESTAMPTZ,
  opt_out_reason TEXT,
  last_marketing_at TIMESTAMPTZ,
  phone_valid BOOLEAN NOT NULL DEFAULT true,
  phone_type TEXT NOT NULL DEFAULT 'mobile' CHECK (phone_type IN ('mobile', 'landline', 'invalid')),
  lead_status TEXT NOT NULL DEFAULT 'sin_respuesta' CHECK (lead_status IN ('sin_respuesta', 'respondio', 'interesado', 'cita_agendada', 'confirmo_evento', 'no_interesado', 'no_contactar')),
  custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_phone_unique ON contacts (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_bsuid_unique ON contacts (bsuid) WHERE bsuid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_consent_status ON contacts (consent_status);
CREATE INDEX IF NOT EXISTS idx_contacts_lead_status ON contacts (lead_status);
CREATE INDEX IF NOT EXISTS idx_contacts_phone_valid ON contacts (phone_valid);
CREATE INDEX IF NOT EXISTS idx_contacts_city ON contacts (city);

-- 4. Contact Brands (Etiquetas = marcas)
CREATE TABLE IF NOT EXISTS contact_brands (
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  import_id UUID REFERENCES imports(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, brand_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_brands_brand_id ON contact_brands (brand_id);

-- 5. Contact Fields (Campos personalizados)
CREATE TABLE IF NOT EXISTS contact_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text', 'number', 'select', 'date')),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Templates (Plantillas de WhatsApp para Meta)
CREATE TABLE IF NOT EXISTS templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name TEXT UNIQUE NOT NULL,
  language TEXT NOT NULL DEFAULT 'es',
  category TEXT NOT NULL CHECK (category IN ('MARKETING', 'UTILITY')),
  type TEXT NOT NULL DEFAULT 'standard' CHECK (type IN ('standard', 'coupon')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'PENDING', 'APPROVED', 'REJECTED', 'PAUSED', 'DISABLED')),
  quality TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (quality IN ('GREEN', 'YELLOW', 'RED', 'UNKNOWN')),
  header JSONB NOT NULL DEFAULT '{"type":"none"}'::jsonb,
  body TEXT NOT NULL,
  footer TEXT,
  buttons JSONB NOT NULL DEFAULT '[]'::jsonb,
  variables JSONB NOT NULL DEFAULT '[]'::jsonb,
  meta_template_id TEXT,
  rejected_reason TEXT,
  submitted_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_templates_brand_id ON templates (brand_id);
CREATE INDEX IF NOT EXISTS idx_templates_status ON templates (status);

-- 7. Campaigns
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  objective TEXT NOT NULL CHECK (objective IN ('appointment', 'event_rsvp', 'qualify', 'info')),
  template_id UUID REFERENCES templates(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'running', 'paused', 'auto_paused', 'completed', 'cancelled')),
  pause_reason TEXT,
  audience JSONB NOT NULL DEFAULT '{}'::jsonb,
  schedule JSONB NOT NULL DEFAULT '{}'::jsonb,
  button_actions JSONB NOT NULL DEFAULT '{}'::jsonb,
  followup JSONB NOT NULL DEFAULT '{}'::jsonb,
  variable_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  agent_mode TEXT CHECK (agent_mode IN ('auto', 'suggest', 'off')),
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_brand_id ON campaigns (brand_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns (status);

-- 8. Campaign Recipients
CREATE TABLE IF NOT EXISTS campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  step TEXT NOT NULL DEFAULT 'initial' CHECK (step IN ('initial', 'followup')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'excluded', 'sending', 'sent', 'delivered', 'read', 'replied', 'failed')),
  exclusion_reason TEXT,
  wamid TEXT,
  error_code TEXT,
  error_title TEXT,
  retry_count INT NOT NULL DEFAULT 0,
  button_clicked TEXT,
  lead_status TEXT NOT NULL DEFAULT 'sin_respuesta' CHECK (lead_status IN ('sin_respuesta', 'respondio', 'interesado', 'cita_agendada', 'confirmo_evento', 'no_interesado', 'no_contactar')),
  interest_summary TEXT,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  replied_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign_status ON campaign_recipients (campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_contact_id ON campaign_recipients (contact_id);
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_wamid ON campaign_recipients (wamid) WHERE wamid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_sent_at ON campaign_recipients (sent_at) WHERE sent_at IS NOT NULL;

-- 9. Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID UNIQUE NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  active_brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
  active_campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  bot_enabled BOOLEAN NOT NULL DEFAULT true,
  bot_mode_override TEXT CHECK (bot_mode_override IN ('auto', 'suggest', 'off')),
  bot_paused_until TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  last_inbound_at TIMESTAMPTZ,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_processed_inbound_at TIMESTAMPTZ,
  unread_count INT NOT NULL DEFAULT 0,
  needs_human BOOLEAN NOT NULL DEFAULT false,
  summary TEXT,
  processing_lock_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_last_message_at ON conversations (last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_active_brand_id ON conversations (active_brand_id);

-- 10. Messages
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  wamid TEXT UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  sender TEXT NOT NULL CHECK (sender IN ('contact', 'bot', 'human', 'system')),
  type TEXT NOT NULL CHECK (type IN ('text', 'audio', 'image', 'video', 'document', 'template', 'interactive', 'button', 'other')),
  body TEXT,
  transcript TEXT,
  media_id TEXT,
  storage_path TEXT,
  template_name TEXT,
  interactive JSONB,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('draft', 'sent', 'delivered', 'read', 'failed')),
  error TEXT,
  error_code TEXT,
  suggested BOOLEAN NOT NULL DEFAULT false,
  raw JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_received_at ON messages (received_at);
CREATE INDEX IF NOT EXISTS idx_messages_wamid ON messages (wamid) WHERE wamid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_suggested ON messages (conversation_id) WHERE suggested = true;

-- 11. Agent Memories (Memoria del agente por marca + General)
CREATE TABLE IF NOT EXISTS agent_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID REFERENCES brands(id) ON DELETE CASCADE,
  scope TEXT NOT NULL DEFAULT 'brand' CHECK (scope IN ('general', 'brand')),
  version INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  data JSONB NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_memories_single_published_brand
  ON agent_memories (brand_id) WHERE status = 'published' AND brand_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_memories_single_published_general
  ON agent_memories (scope) WHERE status = 'published' AND scope = 'general';
CREATE INDEX IF NOT EXISTS idx_agent_memories_brand_version ON agent_memories (brand_id, version DESC);

-- 12. Knowledge Items (Base de conocimiento con búsqueda FTS español)
CREATE TABLE IF NOT EXISTS knowledge_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('servicio', 'faq', 'objecion', 'documento', 'enlace')),
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT true,
  position INT NOT NULL DEFAULT 0,
  search TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('spanish', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('spanish', coalesce(content, '')), 'B')
  ) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_items_brand_kind ON knowledge_items (brand_id, kind, position);
CREATE INDEX IF NOT EXISTS idx_knowledge_items_search ON knowledge_items USING GIN (search);

-- 13. Quality Events (Alertas de Meta)
CREATE TABLE IF NOT EXISTS quality_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('phone_quality', 'template_status', 'template_quality', 'account_update', 'messaging_limit')),
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quality_events_type_created ON quality_events (type, created_at DESC);

-- 14. Appointments (Calendario único para las 3 marcas)
CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
  campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  google_event_id TEXT,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  modality TEXT NOT NULL CHECK (modality IN ('virtual', 'presencial')),
  service TEXT NOT NULL,
  meet_link TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'rescheduled', 'cancelled', 'attended', 'no_show')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointments_start_at ON appointments (start_at);
CREATE INDEX IF NOT EXISTS idx_appointments_brand_id ON appointments (brand_id);
CREATE INDEX IF NOT EXISTS idx_appointments_contact_id ON appointments (contact_id);

-- 15. Agent Runs (Trazabilidad del agente IA)
CREATE TABLE IF NOT EXISTS agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
  brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
  memory_version INT,
  input JSONB,
  output TEXT,
  tool_calls JSONB,
  tokens_in INT,
  tokens_out INT,
  latency_ms INT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_conversation_id ON agent_runs (conversation_id);

-- 16. Settings (Configuración global del sistema)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- FUNCIONES SQL (RPC)
-- ============================================================

-- A. Bloqueo atómico de conversación
CREATE OR REPLACE FUNCTION acquire_conversation_lock(
  p_conversation_id UUID,
  p_lock_duration_seconds INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE conversations
  SET processing_lock_until = now() + (p_lock_duration_seconds || ' seconds')::interval
  WHERE id = p_conversation_id
    AND (processing_lock_until IS NULL OR processing_lock_until < now());
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION release_conversation_lock(
  p_conversation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE conversations
  SET processing_lock_until = NULL
  WHERE id = p_conversation_id;
END;
$$;

-- B. Fusión atómica de contactos (BSUID + teléfono + etiquetas + campañas + citas)
CREATE OR REPLACE FUNCTION merge_contacts(
  p_primary_contact_id UUID,
  p_secondary_contact_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_primary contacts%ROWTYPE;
  v_secondary contacts%ROWTYPE;
  v_primary_conv_id UUID;
  v_secondary_conv_id UUID;
BEGIN
  IF p_primary_contact_id = p_secondary_contact_id THEN
    RETURN p_primary_contact_id;
  END IF;

  SELECT * INTO v_primary FROM contacts WHERE id = p_primary_contact_id;
  SELECT * INTO v_secondary FROM contacts WHERE id = p_secondary_contact_id;

  IF v_primary.id IS NULL OR v_secondary.id IS NULL THEN
    RAISE EXCEPTION 'Both contacts must exist to be merged';
  END IF;

  -- Liberar identificadores únicos del secundario antes de copiarlos al primario
  UPDATE contacts
  SET phone = NULL, bsuid = NULL, wa_id = NULL
  WHERE id = p_secondary_contact_id;

  UPDATE contacts
  SET
    first_name = COALESCE(v_primary.first_name, v_secondary.first_name),
    last_name = COALESCE(v_primary.last_name, v_secondary.last_name),
    username = COALESCE(v_primary.username, v_secondary.username),
    phone = COALESCE(v_primary.phone, v_secondary.phone),
    bsuid = COALESCE(v_primary.bsuid, v_secondary.bsuid),
    wa_id = COALESCE(v_primary.wa_id, v_secondary.wa_id),
    company = COALESCE(v_primary.company, v_secondary.company),
    role = COALESCE(v_primary.role, v_secondary.role),
    city = COALESCE(v_primary.city, v_secondary.city),
    email = COALESCE(v_primary.email, v_secondary.email),
    notes = COALESCE(v_primary.notes, v_secondary.notes),
    consent_status = CASE
      WHEN v_primary.consent_status = 'opted_out' OR v_secondary.consent_status = 'opted_out'
      THEN 'opted_out' ELSE 'opted_in' END,
    opted_out_at = COALESCE(v_primary.opted_out_at, v_secondary.opted_out_at),
    opt_out_reason = COALESCE(v_primary.opt_out_reason, v_secondary.opt_out_reason),
    custom_fields = COALESCE(v_secondary.custom_fields, '{}'::jsonb) || COALESCE(v_primary.custom_fields, '{}'::jsonb),
    updated_at = now()
  WHERE id = p_primary_contact_id;

  -- Fusionar marcas (etiquetas)
  INSERT INTO contact_brands (contact_id, brand_id, import_id, created_at)
  SELECT p_primary_contact_id, brand_id, import_id, created_at
  FROM contact_brands
  WHERE contact_id = p_secondary_contact_id
  ON CONFLICT (contact_id, brand_id) DO NOTHING;

  -- Fusionar conversaciones
  SELECT id INTO v_primary_conv_id FROM conversations WHERE contact_id = p_primary_contact_id LIMIT 1;
  SELECT id INTO v_secondary_conv_id FROM conversations WHERE contact_id = p_secondary_contact_id LIMIT 1;

  IF v_primary_conv_id IS NOT NULL AND v_secondary_conv_id IS NOT NULL THEN
    UPDATE messages SET conversation_id = v_primary_conv_id WHERE conversation_id = v_secondary_conv_id;
    UPDATE appointments SET conversation_id = v_primary_conv_id WHERE conversation_id = v_secondary_conv_id;
    UPDATE agent_runs SET conversation_id = v_primary_conv_id WHERE conversation_id = v_secondary_conv_id;
    DELETE FROM conversations WHERE id = v_secondary_conv_id;
  ELSIF v_primary_conv_id IS NULL AND v_secondary_conv_id IS NOT NULL THEN
    UPDATE conversations SET contact_id = p_primary_contact_id WHERE id = v_secondary_conv_id;
  END IF;

  -- Mover citas
  UPDATE appointments SET contact_id = p_primary_contact_id WHERE contact_id = p_secondary_contact_id;

  -- Mover destinatarios de campaña sin duplicar (campaign_id, contact_id)
  DELETE FROM campaign_recipients sr
  WHERE sr.contact_id = p_secondary_contact_id
    AND EXISTS (
      SELECT 1 FROM campaign_recipients pr
      WHERE pr.contact_id = p_primary_contact_id AND pr.campaign_id = sr.campaign_id
    );
  UPDATE campaign_recipients SET contact_id = p_primary_contact_id WHERE contact_id = p_secondary_contact_id;

  DELETE FROM contacts WHERE id = p_secondary_contact_id;

  RETURN p_primary_contact_id;
END;
$$;

-- C. Ingesta atómica de mensaje entrante (idempotencia por wamid + BSUID + teléfono)
CREATE OR REPLACE FUNCTION ingest_inbound_message(
  p_wamid TEXT,
  p_bsuid TEXT,
  p_phone TEXT,
  p_name TEXT,
  p_username TEXT,
  p_type TEXT,
  p_body TEXT,
  p_media_id TEXT,
  p_interactive JSONB,
  p_raw JSONB,
  p_sent_at TIMESTAMPTZ
)
RETURNS TABLE (
  contact_id UUID,
  conversation_id UUID,
  is_new_message BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
#variable_conflict use_column
DECLARE
  v_contact_by_bsuid contacts%ROWTYPE;
  v_contact_by_phone contacts%ROWTYPE;
  v_contact_id UUID;
  v_conv_id UUID;
  v_msg_id UUID;
  v_is_new BOOLEAN := false;
  v_clean_bsuid TEXT;
  v_clean_phone TEXT;
  v_first_name TEXT;
  v_last_name TEXT;
  v_recent_campaign_id UUID;
  v_recent_brand_id UUID;
BEGIN
  v_clean_bsuid := NULLIF(trim(p_bsuid), '');
  v_clean_phone := NULLIF(regexp_replace(trim(coalesce(p_phone, '')), '^\+', ''), '');

  IF v_clean_bsuid IS NULL AND v_clean_phone IS NULL THEN
    RAISE EXCEPTION 'Neither bsuid nor phone provided';
  END IF;

  IF p_name IS NOT NULL AND trim(p_name) <> '' THEN
    v_first_name := split_part(trim(p_name), ' ', 1);
    v_last_name := NULLIF(trim(substr(trim(p_name), length(v_first_name) + 1)), '');
  END IF;

  IF v_clean_bsuid IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('bsuid:' || v_clean_bsuid));
  END IF;
  IF v_clean_phone IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('phone:' || v_clean_phone));
  END IF;

  IF v_clean_bsuid IS NOT NULL THEN
    SELECT * INTO v_contact_by_bsuid FROM contacts WHERE bsuid = v_clean_bsuid OR wa_id = v_clean_bsuid LIMIT 1;
  END IF;

  IF v_clean_phone IS NOT NULL THEN
    SELECT * INTO v_contact_by_phone FROM contacts WHERE phone = v_clean_phone OR wa_id = v_clean_phone LIMIT 1;
  END IF;

  IF v_contact_by_bsuid.id IS NOT NULL AND v_contact_by_phone.id IS NOT NULL THEN
    IF v_contact_by_bsuid.id = v_contact_by_phone.id THEN
      v_contact_id := v_contact_by_bsuid.id;
    ELSIF v_contact_by_bsuid.created_at <= v_contact_by_phone.created_at THEN
      v_contact_id := merge_contacts(v_contact_by_bsuid.id, v_contact_by_phone.id);
    ELSE
      v_contact_id := merge_contacts(v_contact_by_phone.id, v_contact_by_bsuid.id);
    END IF;
    UPDATE contacts
    SET
      first_name = COALESCE(first_name, v_first_name),
      last_name = COALESCE(last_name, v_last_name),
      username = COALESCE(username, p_username),
      updated_at = now()
    WHERE id = v_contact_id;
  ELSIF v_contact_by_bsuid.id IS NOT NULL THEN
    v_contact_id := v_contact_by_bsuid.id;
    UPDATE contacts
    SET
      phone = COALESCE(phone, v_clean_phone),
      first_name = COALESCE(first_name, v_first_name),
      last_name = COALESCE(last_name, v_last_name),
      username = COALESCE(username, p_username),
      updated_at = now()
    WHERE id = v_contact_id;
  ELSIF v_contact_by_phone.id IS NOT NULL THEN
    v_contact_id := v_contact_by_phone.id;
    UPDATE contacts
    SET
      bsuid = COALESCE(bsuid, v_clean_bsuid),
      first_name = COALESCE(first_name, v_first_name),
      last_name = COALESCE(last_name, v_last_name),
      username = COALESCE(username, p_username),
      updated_at = now()
    WHERE id = v_contact_id;
  ELSE
    INSERT INTO contacts (
      wa_id,
      phone,
      bsuid,
      username,
      first_name,
      last_name,
      consent_status,
      consent_origin,
      phone_valid,
      phone_type,
      updated_at
    ) VALUES (
      COALESCE(v_clean_phone, v_clean_bsuid),
      v_clean_phone,
      v_clean_bsuid,
      p_username,
      v_first_name,
      v_last_name,
      'opted_in',
      'escribio_primero',
      true,
      'mobile',
      now()
    )
    RETURNING id INTO v_contact_id;
  END IF;

  -- Detectar campaña más reciente enviada a este contacto para vincular marca activa
  SELECT cr.campaign_id, c.brand_id
  INTO v_recent_campaign_id, v_recent_brand_id
  FROM campaign_recipients cr
  JOIN campaigns c ON c.id = cr.campaign_id
  WHERE cr.contact_id = v_contact_id
    AND cr.status IN ('sent', 'delivered', 'read', 'replied')
  ORDER BY COALESCE(cr.sent_at, cr.updated_at) DESC
  LIMIT 1;

  -- Si no hay campaña, intentar marca única del contacto
  IF v_recent_brand_id IS NULL THEN
    SELECT cb.brand_id INTO v_recent_brand_id
    FROM contact_brands cb
    WHERE cb.contact_id = v_contact_id
    GROUP BY cb.contact_id, cb.brand_id
    HAVING (SELECT count(*) FROM contact_brands WHERE contact_id = v_contact_id) = 1
    LIMIT 1;
  END IF;

  -- Obtener o crear conversación única
  INSERT INTO conversations (
    contact_id,
    active_brand_id,
    active_campaign_id,
    bot_enabled,
    status,
    last_inbound_at,
    last_message_at,
    unread_count
  ) VALUES (
    v_contact_id,
    v_recent_brand_id,
    v_recent_campaign_id,
    true,
    'open',
    now(),
    now(),
    1
  )
  ON CONFLICT (contact_id) DO UPDATE
  SET
    active_brand_id = COALESCE(v_recent_brand_id, conversations.active_brand_id),
    active_campaign_id = COALESCE(v_recent_campaign_id, conversations.active_campaign_id),
    last_inbound_at = now(),
    last_message_at = now(),
    unread_count = conversations.unread_count + 1
  RETURNING id INTO v_conv_id;

  -- Insertar mensaje con idempotencia por wamid
  INSERT INTO messages (
    conversation_id,
    campaign_id,
    wamid,
    direction,
    sender,
    type,
    body,
    media_id,
    interactive,
    raw,
    status,
    created_at,
    received_at
  ) VALUES (
    v_conv_id,
    v_recent_campaign_id,
    p_wamid,
    'in',
    'contact',
    CASE WHEN p_type IN ('text', 'audio', 'image', 'video', 'document', 'template', 'interactive', 'button', 'other')
      THEN p_type ELSE 'other' END,
    p_body,
    p_media_id,
    p_interactive,
    p_raw,
    'delivered',
    COALESCE(p_sent_at, now()),
    now()
  )
  ON CONFLICT (wamid) DO NOTHING
  RETURNING id INTO v_msg_id;

  v_is_new := (v_msg_id IS NOT NULL);

  RETURN QUERY SELECT v_contact_id, v_conv_id, v_is_new;
END;
$$;

-- D. Toma atómica de lote de campañas con FOR UPDATE SKIP LOCKED (§5 y §6.3)
CREATE OR REPLACE FUNCTION claim_campaign_batch(
  p_limit INT,
  p_campaign_id UUID DEFAULT NULL
)
RETURNS TABLE (
  recipient_id UUID,
  campaign_id UUID,
  contact_id UUID,
  step TEXT,
  brand_id UUID,
  template_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
#variable_conflict use_column
BEGIN
  -- Recuperar destinatarios 'sending' estancados por más de 10 minutos una sola vez (§6.3)
  UPDATE campaign_recipients
  SET status = 'queued',
      retry_count = retry_count + 1,
      updated_at = now()
  WHERE status = 'sending'
    AND retry_count = 0
    AND updated_at < now() - interval '10 minutes'
    AND (p_campaign_id IS NULL OR campaign_recipients.campaign_id = p_campaign_id);

  RETURN QUERY
  WITH candidates AS (
    SELECT cr.id, cr.campaign_id, cr.contact_id, cr.step, c.brand_id, c.template_id
    FROM campaign_recipients cr
    JOIN campaigns c ON c.id = cr.campaign_id
    WHERE cr.status = 'queued'
      AND c.status = 'running'
      AND (p_campaign_id IS NULL OR cr.campaign_id = p_campaign_id)
    ORDER BY c.created_at ASC, cr.id ASC
    LIMIT GREATEST(COALESCE(p_limit, 1), 0)
    FOR UPDATE OF cr SKIP LOCKED
  ),
  updated AS (
    UPDATE campaign_recipients cr
    SET status = 'sending',
        updated_at = now()
    FROM candidates cand
    WHERE cr.id = cand.id
    RETURNING cr.id, cr.campaign_id, cr.contact_id, cr.step
  )
  SELECT u.id, u.campaign_id, u.contact_id, u.step, cand.brand_id, cand.template_id
  FROM updated u
  JOIN candidates cand ON cand.id = u.id;
END;
$$;

-- E. Estadísticas agregadas de campaña (§5)
CREATE OR REPLACE FUNCTION campaign_stats(p_campaign_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_total INT;
  v_by_status JSONB;
  v_by_button JSONB;
  v_by_lead JSONB;
BEGIN
  SELECT count(*) INTO v_total
  FROM campaign_recipients
  WHERE campaign_id = p_campaign_id;

  SELECT COALESCE(jsonb_object_agg(status, cnt), '{}'::jsonb)
  INTO v_by_status
  FROM (
    SELECT status, count(*)::int AS cnt
    FROM campaign_recipients
    WHERE campaign_id = p_campaign_id
    GROUP BY status
  ) s;

  SELECT COALESCE(jsonb_object_agg(button_clicked, cnt), '{}'::jsonb)
  INTO v_by_button
  FROM (
    SELECT button_clicked, count(*)::int AS cnt
    FROM campaign_recipients
    WHERE campaign_id = p_campaign_id AND button_clicked IS NOT NULL
    GROUP BY button_clicked
  ) b;

  SELECT COALESCE(jsonb_object_agg(lead_status, cnt), '{}'::jsonb)
  INTO v_by_lead
  FROM (
    SELECT lead_status, count(*)::int AS cnt
    FROM campaign_recipients
    WHERE campaign_id = p_campaign_id
    GROUP BY lead_status
  ) l;

  RETURN jsonb_build_object(
    'total', COALESCE(v_total, 0),
    'by_status', v_by_status,
    'by_button', v_by_button,
    'by_lead_status', v_by_lead
  );
END;
$$;

-- F. Búsqueda de conocimiento con FTS en español (§5 y §7.5)
CREATE OR REPLACE FUNCTION search_knowledge(
  p_brand_id UUID,
  p_query TEXT,
  p_limit INT DEFAULT 5
)
RETURNS TABLE (
  id UUID,
  kind TEXT,
  title TEXT,
  content TEXT,
  metadata JSONB,
  rank REAL
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_tsquery TSQUERY;
  v_count INT;
BEGIN
  IF p_query IS NULL OR trim(p_query) = '' THEN
    RETURN QUERY
    SELECT k.id, k.kind, k.title, k.content, k.metadata, 1.0::real AS rank
    FROM knowledge_items k
    WHERE k.brand_id = p_brand_id AND k.active = true
    ORDER BY k.position ASC, k.updated_at DESC
    LIMIT GREATEST(COALESCE(p_limit, 5), 1);
    RETURN;
  END IF;

  v_tsquery := websearch_to_tsquery('spanish', trim(p_query));

  SELECT count(*) INTO v_count
  FROM knowledge_items k
  WHERE k.brand_id = p_brand_id
    AND k.active = true
    AND k.search @@ v_tsquery;

  IF v_count > 0 THEN
    RETURN QUERY
    SELECT k.id, k.kind, k.title, k.content, k.metadata,
           ts_rank(k.search, v_tsquery)::real AS rank
    FROM knowledge_items k
    WHERE k.brand_id = p_brand_id
      AND k.active = true
      AND k.search @@ v_tsquery
    ORDER BY rank DESC, k.position ASC
    LIMIT GREATEST(COALESCE(p_limit, 5), 1);
  ELSE
    -- Respaldo ILIKE para siglas o coincidencias parciales
    RETURN QUERY
    SELECT k.id, k.kind, k.title, k.content, k.metadata, 0.1::real AS rank
    FROM knowledge_items k
    WHERE k.brand_id = p_brand_id
      AND k.active = true
      AND (k.title ILIKE '%' || trim(p_query) || '%' OR k.content ILIKE '%' || trim(p_query) || '%')
    ORDER BY k.position ASC, k.updated_at DESC
    LIMIT GREATEST(COALESCE(p_limit, 5), 1);
  END IF;
END;
$$;

-- ============================================================
-- ROW LEVEL SECURITY (RLS) EN TODAS LAS TABLAS
-- ============================================================

ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE quality_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'brands', 'imports', 'contacts', 'contact_brands', 'contact_fields',
    'templates', 'campaigns', 'campaign_recipients', 'conversations',
    'messages', 'agent_memories', 'knowledge_items', 'quality_events',
    'appointments', 'agent_runs', 'settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl AND policyname = 'authenticated_all_' || tbl
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
        'authenticated_all_' || tbl,
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- ============================================================
-- STORAGE BUCKETS PRIVADOS (media y knowledge)
-- ============================================================

INSERT INTO storage.buckets (id, name, public)
VALUES
  ('media', 'media', false),
  ('knowledge', 'knowledge', false)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'authenticated_media_bucket'
  ) THEN
    CREATE POLICY authenticated_media_bucket
      ON storage.objects FOR ALL TO authenticated
      USING (bucket_id = 'media')
      WITH CHECK (bucket_id = 'media');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'authenticated_knowledge_bucket'
  ) THEN
    CREATE POLICY authenticated_knowledge_bucket
      ON storage.objects FOR ALL TO authenticated
      USING (bucket_id = 'knowledge')
      WITH CHECK (bucket_id = 'knowledge');
  END IF;
END $$;

-- ============================================================
-- REALTIME PUBLICATION (§5)
-- ============================================================

DO $$
DECLARE
  rt_tbl TEXT;
  rt_tables TEXT[] := ARRAY['messages', 'conversations', 'campaigns', 'campaign_recipients'];
BEGIN
  FOREACH rt_tbl IN ARRAY rt_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = rt_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', rt_tbl);
    END IF;
  END LOOP;
END $$;
