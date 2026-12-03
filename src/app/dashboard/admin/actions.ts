"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentBarber } from "@/lib/auth";
import { rm } from "fs/promises";
import path from "path";
import { BARBERS_DIR } from "@/lib/storage";

export type AdminActionResult = { ok: true } | { ok: false; error: string };

async function requireOwner() {
  const current = await getCurrentBarber();
  if (!current) throw new Error("Not authenticated");
  if (!current.isOwner) throw new Error("Owner only");
  return current;
}

/** Owner or admin: approving, deactivating and reactivating barbers. */
async function requireAdmin() {
  const current = await getCurrentBarber();
  if (!current) throw new Error("Not authenticated");
  if (!current.isOwner && !current.isAdmin) throw new Error("Admins only");
  return current;
}

/** Approve a pending barber: flip isActive to true so they can log in. */
export async function approveBarber(
  barberId: string
): Promise<AdminActionResult> {
  await requireAdmin();
  const barber = await prisma.barber.findUnique({ where: { id: barberId } });
  if (!barber) return { ok: false, error: "Barber not found." };
  if (barber.isActive) return { ok: false, error: "Already active." };
  await prisma.barber.update({
    where: { id: barberId },
    data: { isActive: true },
  });
  revalidatePath("/dashboard/admin");
  revalidatePath("/barbers");
  return { ok: true };
}

/** Deactivate a barber: hide from customer site, prevent login. Reversible. */
export async function deactivateBarber(
  barberId: string
): Promise<AdminActionResult> {
  const current = await requireAdmin();
  if (barberId === current.id) {
    return { ok: false, error: "You can't deactivate yourself." };
  }
  const barber = await prisma.barber.findUnique({ where: { id: barberId } });
  if (!barber) return { ok: false, error: "Barber not found." };
  if (barber.isOwner) return { ok: false, error: "The owner can't be deactivated." };
  // Admins manage barbers; only the owner can deactivate another admin.
  if (barber.isAdmin && !current.isOwner) {
    return { ok: false, error: "Only the owner can deactivate an admin." };
  }
  if (!barber.isActive) return { ok: false, error: "Already deactivated." };
  await prisma.barber.update({
    where: { id: barberId },
    data: { isActive: false },
  });
  revalidatePath("/dashboard/admin");
  revalidatePath("/barbers");
  return { ok: true };
}

/** Reactivate a previously-deactivated barber. */
export async function reactivateBarber(
  barberId: string
): Promise<AdminActionResult> {
  await requireAdmin();
  const barber = await prisma.barber.findUnique({ where: { id: barberId } });
  if (!barber) return { ok: false, error: "Barber not found." };
  if (barber.isActive) return { ok: false, error: "Already active." };
  await prisma.barber.update({
    where: { id: barberId },
    data: { isActive: true },
  });
  revalidatePath("/dashboard/admin");
  revalidatePath("/barbers");
  return { ok: true };
}

/**
 * Grant admin rights: lets this barber add and remove photos in the homepage
 * "Our Work" gallery. Owner-only.
 */
export async function makeAdmin(barberId: string): Promise<AdminActionResult> {
  await requireOwner();
  const barber = await prisma.barber.findUnique({ where: { id: barberId } });
  if (!barber) return { ok: false, error: "Barber not found." };
  if (!barber.isActive) {
    return { ok: false, error: "Approve this barber before making them an admin." };
  }
  if (barber.isAdmin) return { ok: false, error: "Already an admin." };
  await prisma.barber.update({
    where: { id: barberId },
    data: { isAdmin: true },
  });
  revalidatePath("/dashboard/admin");
  return { ok: true };
}

/** Revoke admin rights. Owner-only. Owners always keep their own access. */
export async function removeAdmin(barberId: string): Promise<AdminActionResult> {
  await requireOwner();
  const barber = await prisma.barber.findUnique({ where: { id: barberId } });
  if (!barber) return { ok: false, error: "Barber not found." };
  if (barber.isOwner) {
    return { ok: false, error: "The owner always has admin access." };
  }
  if (!barber.isAdmin) return { ok: false, error: "Not an admin." };
  await prisma.barber.update({
    where: { id: barberId },
    data: { isAdmin: false },
  });
  revalidatePath("/dashboard/admin");
  return { ok: true };
}

/**
 * Decline / cancel a pending application. An applicant who never had any
 * appointments is deleted outright (their login, alerts and uploaded photos
 * go with them, and the email is free to sign up again). One with appointment
 * history is kept for the records but loses its login, so it moves out of
 * "pending" into the deactivated list.
 */
export async function declineBarber(barberId: string): Promise<AdminActionResult> {
  const current = await requireAdmin();
  if (barberId === current.id) return { ok: false, error: "You can't decline yourself." };
  const barber = await prisma.barber.findUnique({
    where: { id: barberId },
    include: { _count: { select: { preferredAppointments: true, claimedAppointments: true } } },
  });
  if (!barber) return { ok: false, error: "Barber not found." };
  if (barber.isOwner) return { ok: false, error: "The owner can't be declined." };
  if (barber.isActive) return { ok: false, error: "This barber is already approved. Use Deactivate instead." };

  const history = barber._count.preferredAppointments + barber._count.claimedAppointments;
  if (history === 0) {
    await prisma.barber.delete({ where: { id: barberId } });
    if (barber.slug && /^[a-z0-9-]+$/i.test(barber.slug)) {
      await rm(path.join(BARBERS_DIR, barber.slug), { recursive: true, force: true }).catch(() => {});
    }
  } else {
    await prisma.barber.update({ where: { id: barberId }, data: { passwordHash: null } });
  }
  revalidatePath("/dashboard/admin");
  revalidatePath("/barbers");
  return { ok: true };
}
