-- 04: Refuerzo atómico de cupo diario y techo global dentro de claim_campaign_batch
-- Evita que dos ejecuciones simultáneas del cron superen el ritmo diario de una campaña
-- o el techo global del día al reclamar destinatarios en paralelo.

DROP FUNCTION IF EXISTS claim_campaign_batch(INT, UUID);

CREATE OR REPLACE FUNCTION claim_campaign_batch(
  p_limit INT,
  p_campaign_id UUID DEFAULT NULL,
  p_campaign_daily_cap INT DEFAULT NULL,
  p_global_daily_cap INT DEFAULT NULL,
  p_day_start TIMESTAMPTZ DEFAULT NULL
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
DECLARE
  v_effective_limit INT;
  v_global_used INT := 0;
  v_camp_used INT := 0;
  v_day_start TIMESTAMPTZ := COALESCE(p_day_start, date_trunc('day', now() AT TIME ZONE 'America/Bogota') AT TIME ZONE 'America/Bogota');
BEGIN
  -- Serializar reclamación de lotes de campaña para garantizar exactitud de cupos concurrentes
  PERFORM pg_advisory_xact_lock(hashtext('stakeholders_claim_campaign_batch_global'));

  -- Recuperar destinatarios 'sending' estancados > 10 minutos una sola vez (§6.3)
  UPDATE campaign_recipients
  SET status = 'queued',
      retry_count = retry_count + 1,
      updated_at = now()
  WHERE status = 'sending'
    AND retry_count = 0
    AND updated_at < now() - interval '10 minutes'
    AND (p_campaign_id IS NULL OR campaign_recipients.campaign_id = p_campaign_id);

  v_effective_limit := GREATEST(COALESCE(p_limit, 1), 0);

  -- Contar enviados + en proceso ('sending') hoy a nivel global (ventana acotada de 24 h del día Bogotá)
  IF p_global_daily_cap IS NOT NULL THEN
    SELECT count(*) INTO v_global_used
    FROM campaign_recipients
    WHERE status = 'sending'
       OR (
         sent_at >= v_day_start
         AND sent_at < v_day_start + interval '1 day'
         AND status IN ('sent', 'delivered', 'read', 'replied')
       );
    v_effective_limit := LEAST(v_effective_limit, GREATEST(0, p_global_daily_cap - v_global_used));
  END IF;

  -- Contar enviados + en proceso ('sending') hoy para esta campaña
  IF p_campaign_id IS NOT NULL AND p_campaign_daily_cap IS NOT NULL THEN
    SELECT count(*) INTO v_camp_used
    FROM campaign_recipients
    WHERE campaign_recipients.campaign_id = p_campaign_id
      AND (
        status = 'sending'
        OR (
          sent_at >= v_day_start
          AND sent_at < v_day_start + interval '1 day'
          AND status IN ('sent', 'delivered', 'read', 'replied')
        )
      );
    v_effective_limit := LEAST(v_effective_limit, GREATEST(0, p_campaign_daily_cap - v_camp_used));
  END IF;

  IF v_effective_limit <= 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT cr.id, cr.campaign_id, cr.contact_id, cr.step, c.brand_id, c.template_id
    FROM campaign_recipients cr
    JOIN campaigns c ON c.id = cr.campaign_id
    WHERE cr.status = 'queued'
      AND c.status = 'running'
      AND (p_campaign_id IS NULL OR cr.campaign_id = p_campaign_id)
    ORDER BY c.created_at ASC, cr.id ASC
    LIMIT v_effective_limit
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
