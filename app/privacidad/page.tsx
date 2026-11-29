import Link from "next/link";

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-white text-[#0A0A0A] p-8 max-w-3xl mx-auto">
      <header className="border-b border-[#E5E5E5] pb-4 mb-8">
        <Link href="/login" className="text-[13px] text-[#525252] hover:underline mb-2 inline-block">
          &larr; Volver al inicio
        </Link>
        <h1 className="text-[20px] font-semibold text-[#0A0A0A]">
          Política de Privacidad
        </h1>
        <p className="text-[13px] text-[#525252] mt-1">
          Grupo Stakeholders · Marcas Mirentaya, 11DIEZ y LECTA
        </p>
      </header>

      <div className="space-y-6 text-[14px] text-[#525252] leading-relaxed">
        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            1. Responsable del tratamiento
          </h2>
          <p>
            El responsable del tratamiento de los datos personales recopilados a través de esta
            plataforma y de la línea oficial de WhatsApp (+57 300 040 7218) es{" "}
            <strong className="text-[#0A0A0A]">Stakeholders</strong>, en nombre de las marcas del
            grupo: <strong className="text-[#0A0A0A]">Mirentaya</strong> (servicios financieros y
            contables), <strong className="text-[#0A0A0A]">11DIEZ</strong> (aplicación para
            contadores) y <strong className="text-[#0A0A0A]">LECTA</strong> (software académico y
            preparación ICFES para colegios), con domicilio en Medellín, Colombia. Correo de
            contacto: stakeholdersadm@gmail.com.
          </p>
        </section>

        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            2. Datos recopilados y origen del consentimiento
          </h2>
          <p>
            Contactamos únicamente a personas y organizaciones con autorización previa obtenida en
            eventos, ventas, servicios prestados, referidos directos o que inician conversación por
            iniciativa propia. Los datos tratados incluyen:
          </p>
          <ul className="list-disc pl-5 mt-2 space-y-1">
            <li>Número telefónico de WhatsApp o identificador de usuario (BSUID).</li>
            <li>Nombre, correo electrónico, empresa o institución educativa, cargo y ciudad.</li>
            <li>Mensajes de texto, respuestas a botones y notas de voz enviadas voluntariamente.</li>
            <li>Registro de origen del consentimiento y preferencias de baja (opt-out).</li>
          </ul>
        </section>

        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            3. Finalidad del tratamiento
          </h2>
          <p>
            Los datos se utilizan para enviar comunicaciones autorizadas sobre Mirentaya, 11DIEZ y
            LECTA, responder inquietudes, confirmar asistencia a eventos y agendar asesorías o
            demostraciones en Google Calendar.
          </p>
        </section>

        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            4. Proveedores tecnológicos
          </h2>
          <ul className="list-disc pl-5 mt-2 space-y-1">
            <li>
              <strong className="text-[#0A0A0A]">Meta Platforms (WhatsApp Cloud API):</strong> envío
              y recepción oficial de mensajes y plantillas.
            </li>
            <li>
              <strong className="text-[#0A0A0A]">OpenAI:</strong> procesamiento de lenguaje natural y
              transcripción de notas de voz.
            </li>
            <li>
              <strong className="text-[#0A0A0A]">Google Workspace (Google Calendar):</strong>{" "}
              programación de citas y enlaces de Google Meet.
            </li>
            <li>
              <strong className="text-[#0A0A0A]">Supabase:</strong> almacenamiento seguro de base de
              datos y documentos con control de acceso.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            5. Derecho de baja y eliminación de datos
          </h2>
          <p>
            En cualquier momento puede darse de baja pulsando el botón &quot;No me interesa&quot; o
            escribiendo &quot;STOP&quot;, &quot;No me escriban&quot; o &quot;Eliminar mis datos&quot;
            en WhatsApp. La baja aplica de forma inmediata para Mirentaya, 11DIEZ y LECTA. Consulte
            el procedimiento completo en{" "}
            <Link href="/eliminacion-de-datos" className="text-[#0A0A0A] underline">
              Eliminación de datos
            </Link>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
