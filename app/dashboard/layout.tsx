import { Suspense } from "react";
import { connection } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { GlobalBotToggle } from "@/components/dashboard/GlobalBotToggle";

async function DashboardShell({ children }: { children: React.ReactNode }) {
  await connection();
  const supabase = await createSessionClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: setting } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "bot_global_enabled")
    .maybeSingle();

  const isGlobalEnabled = setting ? Boolean(setting.value) : true;

  return (
    <div className="h-screen overflow-hidden bg-white flex">
      <Sidebar userEmail={user?.email} />
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-14 border-b border-[#E5E5E5] px-6 flex items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[#0A0A0A]">
              Panel de Publicidad
            </h2>
            <span className="text-[12px] text-[#A3A3A3]">
              Mirentaya · 11DIEZ · LECTA
            </span>
          </div>
          <GlobalBotToggle initialEnabled={isGlobalEnabled} />
        </header>
        <main className="flex-1 flex flex-col min-h-0 overflow-y-auto bg-white">{children}</main>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white flex items-center justify-center text-[13px] text-[#525252]">
          Cargando panel...
        </div>
      }
    >
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}
