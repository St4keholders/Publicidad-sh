import Link from "next/link";

export default function DataDeletionPage() {
  return (
    <main className="min-h-screen bg-white text-[#0A0A0A] p-8 max-w-3xl mx-auto">
      <header className="border-b border-[#E5E5E5] pb-4 mb-8">
        <Link href="/login" className="text-[13px] text-[#525252] hover:underline mb-2 inline-block">
          &larr; Volver al inicio
        </Link>
        <h1 className="text-[20px] font-semibold text-[#0A0A0A]">
          Solicitud de Eliminación de Datos
        </h1>
        <p className="text-[13px] text-[#525252] mt-1">
          Stakeholders · Mirentaya, 11DIEZ y LECTA
        </p>
      </header>

      <div className="space-y-6 text-[14px] text-[#525252] leading-relaxed">
        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            Cómo solicitar la supresión de sus datos
          </h2>
          <p>
            Si recibió un mensaje o conversó con nuestro canal de WhatsApp (+57 300 040 7218) de{" "}
            <strong className="text-[#0A0A0A]">Stakeholders</strong> (marcas{" "}
            <strong className="text-[#0A0A0A]">Mirentaya</strong>,{" "}
            <strong className="text-[#0A0A0A]">11DIEZ</strong> o{" "}
            <strong className="text-[#0A0A0A]">LECTA</strong>) y desea que eliminemos su ficha de
            contacto, historial de mensajes, notas de voz o citas, puede solicitarlo por cualquiera
            de estos canales:
          </p>
          <ul className="list-disc pl-5 mt-2 space-y-1">
            <li>
              <strong className="text-[#0A0A0A]">Por correo electrónico:</strong> escriba a{" "}
              <span className="font-medium text-[#0A0A0A]">stakeholdersadm@gmail.com</span> con el
              asunto &quot;Eliminación de datos WhatsApp&quot;, indicando su número telefónico o
              identificador de WhatsApp.
            </li>
            <li>
              <strong className="text-[#0A0A0A]">Por WhatsApp:</strong> pulse &quot;No me
              interesa&quot; o escriba &quot;ELIMINAR MIS DATOS&quot; en el mismo chat. Su contacto
              quedará bloqueado de inmediato para las tres marcas del grupo.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-[16px] font-medium text-[#0A0A0A] mb-2">
            Plazo de atención
          </h2>
          <p>
            Procesaremos la eliminación definitiva de sus registros en un plazo máximo de 48 horas
            hábiles y enviaremos confirmación por el medio solicitado.
          </p>
        </section>
      </div>
    </main>
  );
}
