-- 03: Preparación de pg_cron + pg_net para motor de campañas (/api/cron/campaigns)
-- NOTA: Esta migración deja listas las funciones de activación, pero NO programa el cron todavía
-- porque APP_BASE_URL solo existe tras el primer despliegue en Vercel (§4 y §12).
--
-- Después de desplegar en Vercel y configurar APP_BASE_URL, ejecuta en SQL Editor:
--   SELECT enable_campaigns_cron('https://TU-PROYECTO.vercel.app', 'TU_CRON_SECRET');
-- Para desactivarlo:
--   SELECT disable_campaigns_cron();

CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE OR REPLACE FUNCTION enable_campaigns_cron(
  p_app_base_url TEXT,
  p_cron_secret TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_url TEXT;
  v_job_id BIGINT;
BEGIN
  IF p_app_base_url IS NULL OR trim(p_app_base_url) = '' THEN
    RAISE EXCEPTION 'APP_BASE_URL es obligatoria para activar pg_cron';
  END IF;
  IF p_cron_secret IS NULL OR trim(p_cron_secret) = '' THEN
    RAISE EXCEPTION 'CRON_SECRET es obligatorio para activar pg_cron';
  END IF;

  v_url := rtrim(trim(p_app_base_url), '/') || '/api/cron/campaigns';

  -- Eliminar job previo con el mismo nombre si existiera
  PERFORM cron.unschedule(jobid)
  FROM cron.job
  WHERE jobname = 'stakeholders_campaigns_runner';

  SELECT cron.schedule(
    'stakeholders_campaigns_runner',
    '* * * * *',
    format(
      $cmd$
      SELECT net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || %L
        ),
        body := '{}'::jsonb
      );
      $cmd$,
      v_url,
      p_cron_secret
    )
  ) INTO v_job_id;

  RETURN v_job_id;
END;
$$;

CREATE OR REPLACE FUNCTION disable_campaigns_cron()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  PERFORM cron.unschedule(jobid)
  FROM cron.job
  WHERE jobname = 'stakeholders_campaigns_runner';
END;
$$;
