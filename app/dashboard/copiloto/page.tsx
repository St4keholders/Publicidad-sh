import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { COPILOT_PROVIDERS, getPublicCopilotSettings } from "@/lib/copilot/settings";
import { CopilotWorkspace } from "@/components/dashboard/copiloto/CopilotWorkspace";

async function CopilotLoader() {
  await connection();
  const settings = await getPublicCopilotSettings(createAdminClient());
  return <CopilotWorkspace initialSettings={settings} providers={COPILOT_PROVIDERS} />;
}

export default function CopilotoPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-[#737373]">Cargando copiloto…</div>}>
      <CopilotLoader />
    </Suspense>
  );
}
