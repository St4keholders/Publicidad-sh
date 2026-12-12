-- Nuevo origen de consentimiento: contacto presencial del equipo comercial (visita en frío).
ALTER TABLE imports DROP CONSTRAINT IF EXISTS imports_consent_source_check;
ALTER TABLE imports ADD CONSTRAINT imports_consent_source_check
  CHECK (consent_source IN ('evento', 'venta', 'servicio_prestado', 'contacto_de_colega', 'visita_comercial'));
