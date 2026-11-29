import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { queryContactsFiltered } from "@/lib/contacts/query";
import { ContactsContainer } from "@/components/dashboard/contactos/ContactsContainer";
import type { BrandKey } from "@/components/ui/BrandBadge";

async function ContactsLoader() {
  await connection();
  const admin = createAdminClient();
  const [brandsRes, fieldsRes, initial] = await Promise.all([
    admin.from("brands").select("id, key, name"),
    admin.from("contact_fields").select("id, key, label, type").order("label"),
    queryContactsFiltered(admin, { page: 1, pageSize: 25 }),
  ]);

  const order: BrandKey[] = ["mirentaya", "11diez", "lecta"];
  const brands = ((brandsRes.data || []) as Array<{ id: string; key: BrandKey; name: string }>).sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  return (
    <ContactsContainer
      brands={brands}
      contactFields={fieldsRes.data || []}
      initialItems={initial.items}
      initialTotal={initial.total}
      pageSize={25}
    />
  );
}

export default function ContactosPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[#525252]">Cargando contactos...</div>}
    >
      <ContactsLoader />
    </Suspense>
  );
}
