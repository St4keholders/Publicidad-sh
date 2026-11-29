-- 02: Semilla inicial (§11 y §8 Fase 04)
-- Carga marcas, campos personalizados, configuración global, borradores de Memoria,
-- conocimiento inicial y plantillas borrador (nunca publicadas ni enviadas a Meta).

-- 1. Marcas
INSERT INTO brands (key, name) VALUES
  ('mirentaya', 'Mirentaya'),
  ('11diez', '11DIEZ'),
  ('lecta', 'LECTA')
ON CONFLICT (key) DO NOTHING;

-- 2. Campos personalizados semilla (§11)
INSERT INTO contact_fields (key, label, type, options) VALUES
  ('tipo_cliente', 'Tipo de cliente', 'select', '["Empresa", "Persona natural"]'::jsonb),
  ('facturas_mes', 'Facturas al mes', 'number', '[]'::jsonb),
  ('estudiantes_grado_11', 'Estudiantes de grado 11', 'number', '[]'::jsonb),
  ('cargo', 'Cargo', 'text', '[]'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 3. Configuración global inicial
INSERT INTO settings (key, value) VALUES
  ('bot_global_enabled', 'true'::jsonb),
  ('campaign_ceiling', '{"daily_cap": 200, "window_start": "08:00", "window_end": "18:00", "send_days": [1,2,3,4,5,6]}'::jsonb),
  ('messaging_limit_cache', '{"tier": "TIER_250", "limit": 250, "quality_rating": "GREEN", "updated_at": null}'::jsonb),
  ('availability', '{"days": [1,2,3,4,5], "start_hour": 7, "end_hour": 19, "exclude_colombia_holidays": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 4. Borradores de Memoria del agente + conocimiento + plantillas borrador
DO $$
DECLARE
  v_mirentaya_id UUID;
  v_11diez_id UUID;
  v_lecta_id UUID;
BEGIN
  SELECT id INTO v_mirentaya_id FROM brands WHERE key = 'mirentaya';
  SELECT id INTO v_11diez_id FROM brands WHERE key = '11diez';
  SELECT id INTO v_lecta_id FROM brands WHERE key = 'lecta';

  -- Memoria General (borrador §11)
  IF NOT EXISTS (SELECT 1 FROM agent_memories WHERE scope = 'general') THEN
    INSERT INTO agent_memories (brand_id, scope, version, status, created_by, data)
    VALUES (
      NULL,
      'general',
      1,
      'draft',
      'seed',
      '{
        "style": {
          "addressing": "tu",
          "tone": "cercano",
          "response_length": "corta",
          "emojis": "pocos",
          "use_contact_name": true,
          "match_contact_language": true
        },
        "behavior": {
          "mode": "auto",
          "debounce_seconds": 6,
          "max_bot_replies": 25,
          "human_pause_hours": 12,
          "schedule": "24_7"
        },
        "limits": {
          "preset_chips": [
            "no_prometer_resultados",
            "no_asesoria_legal_tributaria_definitiva",
            "no_hablar_competencia",
            "no_inventar_precios_ni_datos",
            "no_compartir_datos_clientes"
          ],
          "custom_chips": []
        }
      }'::jsonb
    );
  END IF;

  -- Memoria Mirentaya (borrador §11)
  IF NOT EXISTS (SELECT 1 FROM agent_memories WHERE brand_id = v_mirentaya_id) THEN
    INSERT INTO agent_memories (brand_id, scope, version, status, created_by, data)
    VALUES (
      v_mirentaya_id,
      'brand',
      1,
      'draft',
      'seed',
      '{
        "identity": {
          "assistant_name": "Asesor Mirentaya",
          "role": "asesor_comercial",
          "introduce_as_virtual": true
        },
        "style": {
          "addressing": "tu",
          "tone": "cercano",
          "response_length": "corta",
          "emojis": "pocos",
          "use_contact_name": true,
          "match_contact_language": true
        },
        "objective": {
          "primary": "agendar_cita",
          "secondary": "",
          "commercial_intensity": "equilibrada"
        },
        "brand_profile": {
          "tagline": "Servicios financieros y contables para empresas y personas naturales en Colombia.",
          "website": "",
          "coverage": "Colombia"
        },
        "qualification": {
          "questions": [
            {"id": "q1", "question": "¿Buscas contabilidad para empresa o persona natural?", "active": true, "required_before_booking": true, "contact_field_key": "tipo_cliente"},
            {"id": "q2", "question": "¿Tienes contador hoy en día?", "active": true, "required_before_booking": false, "contact_field_key": ""},
            {"id": "q3", "question": "¿Cuántas facturas emites al mes aproximadamente?", "active": true, "required_before_booking": true, "contact_field_key": "facturas_mes"},
            {"id": "q4", "question": "¿Qué necesitas resolver primero?", "active": true, "required_before_booking": false, "contact_field_key": ""}
          ],
          "capture_fields": ["first_name", "email", "company", "city"]
        },
        "appointments": {
          "title": "Asesoría contable",
          "duration_minutes": 30,
          "modality": "meet",
          "offer_slots_as_list": true,
          "require_email_before_booking": true,
          "min_notice_hours": 2,
          "max_days_ahead": 14
        },
        "allowed_actions": {
          "book": true,
          "reschedule": true,
          "cancel": true,
          "confirm_event": false,
          "update_lead": true,
          "save_contact_field": true,
          "send_interactive": true,
          "register_opt_out": true,
          "request_human": true
        },
        "handoff": {
          "triggers": ["pide_humano", "queja_molestia", "precio_sin_respuesta"],
          "max_stalled_messages": 6,
          "keywords": [],
          "transfer_message": "Con mucho gusto te conecto con un asesor del equipo de Mirentaya para atender tu caso personalmente.",
          "pause_bot_on_transfer": true,
          "mark_needs_human": true
        },
        "behavior": {
          "mode": "auto",
          "debounce_seconds": 6,
          "max_bot_replies": 25,
          "human_pause_hours": 12,
          "schedule": "24_7"
        },
        "limits": {
          "preset_chips": [
            "no_prometer_resultados",
            "no_asesoria_legal_tributaria_definitiva",
            "no_hablar_competencia",
            "no_inventar_precios_ni_datos",
            "no_compartir_datos_clientes"
          ],
          "custom_chips": []
        }
      }'::jsonb
    );
  END IF;

  -- Memoria 11DIEZ (borrador §11)
  IF NOT EXISTS (SELECT 1 FROM agent_memories WHERE brand_id = v_11diez_id) THEN
    INSERT INTO agent_memories (brand_id, scope, version, status, created_by, data)
    VALUES (
      v_11diez_id,
      'brand',
      1,
      'draft',
      'seed',
      '{
        "identity": {
          "assistant_name": "Equipo 11DIEZ",
          "role": "anfitrion_evento",
          "introduce_as_virtual": true
        },
        "style": {
          "addressing": "tu",
          "tone": "cercano",
          "response_length": "corta",
          "emojis": "pocos",
          "use_contact_name": true,
          "match_contact_language": true
        },
        "objective": {
          "primary": "confirmar_evento",
          "secondary": "si no puede asistir, ofrecer demo de 30 min por Meet",
          "commercial_intensity": "suave"
        },
        "brand_profile": {
          "tagline": "Aplicación diseñada para contadores modernos.",
          "website": "",
          "coverage": "Colombia"
        },
        "event": {
          "name": "",
          "date": "",
          "time": "",
          "modality": "presencial",
          "location_or_link": "",
          "capacity": 0,
          "allow_guests": false,
          "max_guests": 1,
          "cost": "Gratis"
        },
        "qualification": {
          "questions": [],
          "capture_fields": ["first_name", "email", "company"]
        },
        "appointments": {
          "title": "Demo 11DIEZ",
          "duration_minutes": 30,
          "modality": "meet",
          "offer_slots_as_list": true,
          "require_email_before_booking": true,
          "min_notice_hours": 2,
          "max_days_ahead": 14
        },
        "allowed_actions": {
          "book": true,
          "reschedule": true,
          "cancel": true,
          "confirm_event": true,
          "update_lead": true,
          "save_contact_field": true,
          "send_interactive": true,
          "register_opt_out": true,
          "request_human": true
        },
        "handoff": {
          "triggers": ["pide_humano", "queja_molestia"],
          "max_stalled_messages": 6,
          "keywords": [],
          "transfer_message": "Te paso con un integrante del equipo de 11DIEZ para ayudarte enseguida.",
          "pause_bot_on_transfer": true,
          "mark_needs_human": true
        },
        "behavior": {
          "mode": "auto",
          "debounce_seconds": 6,
          "max_bot_replies": 25,
          "human_pause_hours": 12,
          "schedule": "24_7"
        },
        "limits": {
          "preset_chips": [
            "no_prometer_resultados",
            "no_hablar_competencia",
            "no_inventar_precios_ni_datos",
            "no_compartir_datos_clientes"
          ],
          "custom_chips": []
        }
      }'::jsonb
    );
  END IF;

  -- Memoria LECTA (borrador §11)
  IF NOT EXISTS (SELECT 1 FROM agent_memories WHERE brand_id = v_lecta_id) THEN
    INSERT INTO agent_memories (brand_id, scope, version, status, created_by, data)
    VALUES (
      v_lecta_id,
      'brand',
      1,
      'draft',
      'seed',
      '{
        "identity": {
          "assistant_name": "Asesor LECTA",
          "role": "asesor_comercial",
          "introduce_as_virtual": true
        },
        "style": {
          "addressing": "tu",
          "tone": "cercano",
          "response_length": "corta",
          "emojis": "pocos",
          "use_contact_name": true,
          "match_contact_language": true
        },
        "objective": {
          "primary": "agendar_cita",
          "secondary": "",
          "commercial_intensity": "equilibrada"
        },
        "brand_profile": {
          "tagline": "Software académico y entrenamiento ICFES con IA para colegios en Colombia.",
          "website": "",
          "coverage": "Colombia"
        },
        "qualification": {
          "questions": [
            {"id": "q1", "question": "¿Cuál es tu cargo en el colegio?", "active": true, "required_before_booking": true, "contact_field_key": "cargo"},
            {"id": "q2", "question": "¿Cuántos estudiantes tienen actualmente en grado 11?", "active": true, "required_before_booking": true, "contact_field_key": "estudiantes_grado_11"},
            {"id": "q3", "question": "¿Cómo preparan hoy a sus estudiantes para las pruebas ICFES?", "active": true, "required_before_booking": false, "contact_field_key": ""},
            {"id": "q4", "question": "¿En qué ciudad está ubicado el colegio?", "active": true, "required_before_booking": false, "contact_field_key": "city"}
          ],
          "capture_fields": ["first_name", "email", "company", "role", "city"]
        },
        "appointments": {
          "title": "Demo LECTA",
          "duration_minutes": 30,
          "modality": "meet",
          "offer_slots_as_list": true,
          "require_email_before_booking": true,
          "min_notice_hours": 2,
          "max_days_ahead": 14
        },
        "allowed_actions": {
          "book": true,
          "reschedule": true,
          "cancel": true,
          "confirm_event": false,
          "update_lead": true,
          "save_contact_field": true,
          "send_interactive": true,
          "register_opt_out": true,
          "request_human": true
        },
        "handoff": {
          "triggers": ["pide_humano", "queja_molestia", "precio_sin_respuesta"],
          "max_stalled_messages": 6,
          "keywords": [],
          "transfer_message": "Con gusto te conecto con un especialista de LECTA para conversar sobre tu colegio.",
          "pause_bot_on_transfer": true,
          "mark_needs_human": true
        },
        "behavior": {
          "mode": "auto",
          "debounce_seconds": 6,
          "max_bot_replies": 25,
          "human_pause_hours": 12,
          "schedule": "24_7"
        },
        "limits": {
          "preset_chips": [
            "no_prometer_resultados",
            "no_hablar_competencia",
            "no_inventar_precios_ni_datos",
            "no_compartir_datos_clientes"
          ],
          "custom_chips": []
        }
      }'::jsonb
    );
  END IF;

  -- Conocimiento semilla por marca (§11)
  IF NOT EXISTS (SELECT 1 FROM knowledge_items WHERE brand_id = v_mirentaya_id) THEN
    INSERT INTO knowledge_items (brand_id, kind, title, content, metadata, active, position)
    VALUES (
      v_mirentaya_id,
      'servicio',
      'Contabilidad para empresas y personas',
      'Acompañamiento contable, tributario y financiero integral para empresas y personas naturales en Colombia.',
      '{"price": "", "price_mode": "nunca"}'::jsonb,
      true,
      0
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM knowledge_items WHERE brand_id = v_11diez_id) THEN
    INSERT INTO knowledge_items (brand_id, kind, title, content, metadata, active, position)
    VALUES (
      v_11diez_id,
      'servicio',
      'App para contadores',
      'Aplicación práctica pensada para agilizar la operación diaria de los contadores independientes y firmas.',
      '{"price": "", "price_mode": "nunca"}'::jsonb,
      true,
      0
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM knowledge_items WHERE brand_id = v_lecta_id) THEN
    INSERT INTO knowledge_items (brand_id, kind, title, content, metadata, active, position)
    VALUES
      (
        v_lecta_id,
        'servicio',
        'Gestión académica',
        'LMS ligero para colegios colombianos. Tareas con fecha y adjuntos, entregas digitales, calificación por periodo compatible con el SIE, portal de padres, trabajos individuales o grupales y recursos por asignatura.',
        '{"price": "", "price_mode": "nunca"}'::jsonb,
        true,
        0
      ),
      (
        v_lecta_id,
        'servicio',
        'Entrenamiento ICFES',
        'Módulo principal: simulacros adaptativos, banco de más de 500 preguntas alineadas con el ICFES, rankings en tiempo real, predicción de puntajes, analíticas por estudiante y reportes por grado e institución.',
        '{"price": "", "price_mode": "nunca"}'::jsonb,
        true,
        1
      ),
      (
        v_lecta_id,
        'servicio',
        'Lecta Brain AI',
        'Calificación de trabajos contra la rúbrica (el docente aprueba o edita), generación de evaluaciones y comunicación con padres.',
        '{"price": "", "price_mode": "nunca"}'::jsonb,
        true,
        2
      );
  END IF;

  -- Plantillas borrador semilla (§8 Fase 04, nunca enviadas a Meta)
  INSERT INTO templates (brand_id, name, language, category, type, status, quality, header, body, footer, buttons, variables)
  VALUES
    (
      v_mirentaya_id,
      'mirentaya_asesoria_contable',
      'es',
      'MARKETING',
      'standard',
      'draft',
      'UNKNOWN',
      '{"type":"text","text":"Mirentaya · Servicios Contables"}'::jsonb,
      'Hola {{nombre}}, te saludamos desde Mirentaya (grupo Stakeholders). Queremos invitarte a una asesoría contable sin costo para revisar cómo optimizar la contabilidad y obligaciones de {{empresa}}. ¿Te gustaría agendar un espacio esta semana?',
      'Responde o elige una opción',
      '[{"type":"QUICK_REPLY","text":"Quiero agendar"},{"type":"QUICK_REPLY","text":"Más información"},{"type":"QUICK_REPLY","text":"No me interesa"}]'::jsonb,
      '[{"name":"nombre","field":"first_name","example":"Carlos"},{"name":"empresa","field":"company","example":"tu empresa"}]'::jsonb
    ),
    (
      v_11diez_id,
      '11diez_invitacion_evento',
      'es',
      'MARKETING',
      'standard',
      'draft',
      'UNKNOWN',
      '{"type":"text","text":"11DIEZ · Invitación especial"}'::jsonb,
      'Hola {{nombre}}, desde 11DIEZ queremos invitarte a nuestro encuentro especial de este sábado para contadores. Nos encantaría contar contigo y mostrarte cómo funciona nuestra app. ¿Nos confirmas tu asistencia?',
      'Equipo 11DIEZ · Stakeholders',
      '[{"type":"QUICK_REPLY","text":"Confirmo asistencia"},{"type":"QUICK_REPLY","text":"Prefiero una demo"},{"type":"QUICK_REPLY","text":"No me interesa"}]'::jsonb,
      '[{"name":"nombre","field":"first_name","example":"Laura"}]'::jsonb
    ),
    (
      v_lecta_id,
      'lecta_demo_icfes',
      'es',
      'MARKETING',
      'standard',
      'draft',
      'UNKNOWN',
      '{"type":"text","text":"LECTA · Entrenamiento ICFES"}'::jsonb,
      'Hola {{nombre}}, te escribimos de LECTA. Ayudamos a colegios como {{empresa}} a fortalecer la preparación ICFES de grado 11 con simulacros adaptativos y analíticas por estudiante. ¿Te gustaría ver una demo breve de 30 minutos?',
      'LECTA · Grupo Stakeholders',
      '[{"type":"QUICK_REPLY","text":"Quiero agendar"},{"type":"QUICK_REPLY","text":"Más información"},{"type":"QUICK_REPLY","text":"No me interesa"}]'::jsonb,
      '[{"name":"nombre","field":"first_name","example":"Rectora Ana"},{"name":"empresa","field":"company","example":"tu institución"}]'::jsonb
    )
  ON CONFLICT (name) DO NOTHING;
END $$;
