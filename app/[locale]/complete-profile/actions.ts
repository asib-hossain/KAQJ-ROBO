"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { getDatabase } from "@/db";
import { users } from "@/db/schema";
import { resolveCustomerDecision } from "@/lib/auth/authorize";
import { normalizePhone } from "@/lib/auth/normalize";

/**
 * M1 — Google first-time profile completion (Owner Section 4 rules 5–9).
 * Collects the mandatory phone number (and a name when Google did not
 * provide one) for the signed-in user only. The session is resolved
 * server-side; a request can never target another user's profile.
 */
export type CompleteProfileState = { ok: boolean; code?: string };

export async function completeProfileAction(
  _prevState: CompleteProfileState,
  formData: FormData,
): Promise<CompleteProfileState> {
  const decision = await resolveCustomerDecision();
  if (!decision.allow) {
    return { ok: false, code: "authentication_required" };
  }

  const rawPhone = String(formData.get("phone") ?? "");
  const rawName = String(formData.get("name") ?? "").trim();

  const phone = normalizePhone(rawPhone);
  if (!phone) {
    return { ok: false, code: "phone_invalid" };
  }

  try {
    const db = getDatabase();

    /* Unique phone (Owner Section 3 rule 3) — exclude the caller's own row. */
    const conflict = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.phone, phone), ne(users.id, decision.userId)))
      .limit(1);
    if (conflict.length > 0) {
      return { ok: false, code: "phone_in_use" };
    }

    const patch: { phone: string; name?: string } = { phone };
    if (rawName && !decision.name) {
      patch.name = rawName.slice(0, 80);
    }

    await db.update(users).set(patch).where(eq(users.id, decision.userId));

    revalidatePath("/bn/dashboard");
    revalidatePath("/en/dashboard");
    return { ok: true };
  } catch {
    return { ok: false, code: "generic" };
  }
}
