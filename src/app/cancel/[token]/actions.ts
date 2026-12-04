"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getLocale } from "@/lib/i18n";
import { cancelAppointmentByCustomer } from "@/lib/appointment-emails";

/**
 * "Cancel my appointment" button. A POST only — opening the emailed link
 * (which email scanners do) never cancels anything.
 */
export async function cancelMyAppointment(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").slice(0, 64);
  const back = `/cancel/${encodeURIComponent(token)}`;

  let ok = false;
  let failed = false;
  try {
    const res = await cancelAppointmentByCustomer(token, await getLocale());
    ok = res.ok;
  } catch (err) {
    console.error("[cancel] customer cancel failed:", (err as Error)?.message ?? err);
    failed = true;
  }

  if (ok) {
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/calendar");
    redirect(`${back}?done=1`);
  }
  // Not cancellable (already cancelled, past, unknown): the page explains why.
  redirect(failed ? `${back}?error=1` : back);
}
