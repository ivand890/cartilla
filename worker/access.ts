import type { ClerkClient } from "@clerk/backend";
import { and, asc, desc, eq, inArray, isNull, lt, notExists, or } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";

import { invitations, members } from "../db/schema";

type Db = DrizzleD1Database<Record<string, unknown>>;
export type Clerk = Pick<ClerkClient, "users" | "invitations">;
type ClerkUser = Awaited<ReturnType<Clerk["users"]["getUser"]>>;
export type Access = "owner" | "viewer" | null;
export type AccessConfig = { ownerId: string; legacyViewerIds: string[] };

// Clave del publicMetadata que Clerk copia de la invitación al usuario. Solo el
// backend puede escribirla, así que identifica la invitación de forma verificada.
export const grantKey = "cartillaInvitation";
export const invitationDays = 30;

export class AccessError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const providerError = () => new AccessError("Clerk no respondió. Inténtalo de nuevo en unos minutos.", 502);

function clerkError(cause: unknown) {
  const error = cause as { status?: unknown; errors?: { code?: unknown }[] } | null;
  return {
    status: typeof error?.status === "number" ? error.status : 0,
    code: typeof error?.errors?.[0]?.code === "string" ? error.errors[0].code : "",
  };
}

const timestamp = () => new Date().toISOString();

function verifiedEmails(user: ClerkUser) {
  return user.emailAddresses
    .filter(address => address.verification?.status === "verified")
    .map(address => address.emailAddress.trim().toLowerCase());
}

function primaryEmail(user: ClerkUser) {
  return (user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? "").trim().toLowerCase();
}

// Copia a D1 los lectores configurados en VIEWER_IDS. No toca filas existentes,
// así que una baja registrada en D1 se conserva aunque la variable siga igual.
async function seedLegacy(db: Db, clerk: Clerk, userIds: string[]) {
  if (!userIds.length) return;
  const known = new Set((await db.select({ userId: members.userId }).from(members).where(inArray(members.userId, userIds))).map(row => row.userId));
  for (const userId of userIds.filter(id => !known.has(id))) {
    let email = "";
    try {
      email = primaryEmail(await clerk.users.getUser(userId));
    } catch {
      // El correo es informativo: sin Clerk se migra el acceso igualmente.
    }
    await db.insert(members).values({ userId, email, source: "legacy", createdAt: timestamp() }).onConflictDoNothing();
  }
}

// Da de alta al usuario si su publicMetadata apunta a una invitación vigente de
// D1 enviada a uno de sus correos verificados. Es idempotente.
async function provisionUser(db: Db, user: ClerkUser): Promise<Access> {
  const grant = user.publicMetadata?.[grantKey];
  if (typeof grant !== "string") return null;
  const [invitation] = await db.select().from(invitations).where(eq(invitations.id, grant));
  if (!invitation) return null;
  const usable = invitation.status === "pending" || (invitation.status === "accepted" && invitation.userId === user.id);
  if (!usable || !verifiedEmails(user).includes(invitation.email)) return null;
  const at = timestamp();
  const accepted = and(eq(invitations.id, grant), eq(invitations.status, "accepted"), eq(invitations.userId, user.id));
  // El batch es una transacción. Si el propietario revocó la invitación entre la
  // lectura y este punto, el update no la toma y el último paso deshace el alta.
  await db.batch([
    db.update(invitations).set({ status: "accepted", userId: user.id, updatedAt: at })
      .where(and(eq(invitations.id, grant), or(eq(invitations.status, "pending"), accepted))),
    db.insert(members).values({ userId: user.id, email: invitation.email, source: "invitation", invitationId: grant, createdAt: at })
      .onConflictDoNothing(),
    db.delete(members).where(and(eq(members.userId, user.id), eq(members.invitationId, grant), isNull(members.revokedAt),
      notExists(db.select({ id: invitations.id }).from(invitations).where(accepted)))),
  ]);
  const [member] = await db.select({ revokedAt: members.revokedAt }).from(members).where(eq(members.userId, user.id));
  return member && !member.revokedAt ? "viewer" : null;
}

export async function resolveAccess(db: Db, clerk: Clerk, userId: string, config: AccessConfig): Promise<Access> {
  if (userId === config.ownerId) return "owner";
  const [member] = await db.select({ revokedAt: members.revokedAt }).from(members).where(eq(members.userId, userId));
  if (member) return member.revokedAt ? null : "viewer";
  if (config.legacyViewerIds.includes(userId)) {
    await seedLegacy(db, clerk, [userId]);
    return resolveAccess(db, clerk, userId, { ...config, legacyViewerIds: [] });
  }
  let user: ClerkUser;
  try {
    user = await clerk.users.getUser(userId);
  } catch (cause) {
    if (clerkError(cause).status === 404) return null;
    throw providerError();
  }
  return provisionUser(db, user);
}

// Marca como vencidas las invitaciones pendientes cuyo plazo ya pasó.
async function expireOld(db: Db, email?: string) {
  const at = timestamp();
  const filters = [eq(invitations.status, "pending"), lt(invitations.expiresAt, at)];
  if (email) filters.push(eq(invitations.email, email));
  return db.update(invitations).set({ status: "expired", updatedAt: at }).where(and(...filters)).returning();
}

// Alinea las invitaciones pendientes con su estado en Clerk. Devuelve false si
// Clerk no respondió; en ese caso la lista sale de D1 tal como está.
async function syncInvitations(db: Db, clerk: Clerk) {
  const pending = await db.select().from(invitations).where(eq(invitations.status, "pending"));
  const tracked = pending.filter(row => row.clerkId);
  if (!tracked.length) return true;
  let remote: Awaited<ReturnType<Clerk["invitations"]["getInvitationList"]>>;
  try {
    remote = await clerk.invitations.getInvitationList({ limit: 500 });
  } catch {
    return false;
  }
  const byId = new Map(remote.data.map(invitation => [invitation.id, invitation]));
  const complete = remote.totalCount <= remote.data.length;
  for (const row of tracked) {
    const status = byId.get(row.clerkId!)?.status ?? (complete ? "revoked" : "pending");
    if (status === "expired" || status === "revoked") {
      await db.update(invitations).set({ status, updatedAt: timestamp() })
        .where(and(eq(invitations.id, row.id), eq(invitations.status, "pending")));
    } else if (status === "accepted") {
      try {
        const { data } = await clerk.users.getUserList({ emailAddress: [row.email], limit: 10 });
        const user = data.find(candidate => candidate.publicMetadata?.[grantKey] === row.id);
        if (user) await provisionUser(db, user);
      } catch {
        return false;
      }
    }
  }
  return true;
}

export async function listAccess(db: Db, clerk: Clerk, config: AccessConfig) {
  await seedLegacy(db, clerk, config.legacyViewerIds.filter(id => id !== config.ownerId));
  await expireOld(db);
  const synced = await syncInvitations(db, clerk);
  const [viewers, pending] = await db.batch([
    db.select().from(members).where(isNull(members.revokedAt)).orderBy(asc(members.email), asc(members.userId)),
    db.select().from(invitations).where(inArray(invitations.status, ["pending", "expired"])).orderBy(desc(invitations.createdAt)),
  ]);
  const activeEmails = new Set(viewers.map(viewer => viewer.email));
  // De cada correo se muestra solo la invitación más reciente, y ninguna si ya tiene acceso.
  const seen = new Set<string>();
  const latest = pending.filter(invitation => {
    if (seen.has(invitation.email) || activeEmails.has(invitation.email)) return false;
    seen.add(invitation.email);
    return true;
  });
  return { members: viewers, invitations: latest, synced };
}

export async function invite(db: Db, clerk: Clerk, email: string, config: AccessConfig & { redirectUrl: string }) {
  const [active] = await db.select({ userId: members.userId }).from(members)
    .where(and(eq(members.email, email), isNull(members.revokedAt)));
  if (active) throw new AccessError("Esa persona ya tiene acceso de lectura.", 409);

  let existing: ClerkUser | undefined;
  try {
    existing = (await clerk.users.getUserList({ emailAddress: [email], limit: 1 })).data[0];
  } catch {
    throw providerError();
  }
  if (existing) {
    if (existing.id === config.ownerId) throw new AccessError("Ese correo es del propietario.", 400);
    if (!verifiedEmails(existing).includes(email)) {
      throw new AccessError("La cuenta con ese correo aún no lo ha verificado en Clerk.", 409);
    }
    const at = timestamp();
    await db.insert(members).values({ userId: existing.id, email, source: "existing", createdAt: at })
      .onConflictDoUpdate({ target: members.userId, set: { email, revokedAt: null } });
    return { result: "granted" as const };
  }

  await expireOld(db, email);
  const previous = await db.select().from(invitations)
    .where(and(eq(invitations.email, email), inArray(invitations.status, ["pending", "expired"])));
  if (previous.some(row => row.status === "pending")) throw new AccessError("Ya hay una invitación pendiente para ese correo.", 409);
  // Los enlaces vencidos en Cartilla que Clerk aún no marcó dejan de servir antes
  // de mandar el nuevo. Se reemplazan por la invitación nueva.
  for (const old of previous) {
    if (old.clerkId) await clerk.invitations.revokeInvitation(old.clerkId).catch(() => undefined);
  }
  if (previous.length) {
    await db.update(invitations).set({ status: "revoked", updatedAt: timestamp() })
      .where(inArray(invitations.id, previous.map(row => row.id)));
  }

  const id = crypto.randomUUID();
  const at = timestamp();
  const expiresAt = new Date(Date.now() + invitationDays * 86_400_000).toISOString();
  try {
    await db.insert(invitations).values({ id, email, status: "pending", createdAt: at, expiresAt, updatedAt: at });
  } catch (cause) {
    if (String(cause).includes("UNIQUE")) throw new AccessError("Ya hay una invitación pendiente para ese correo.", 409);
    throw cause;
  }

  let clerkId: string;
  try {
    clerkId = (await clerk.invitations.createInvitation({
      emailAddress: email,
      redirectUrl: config.redirectUrl,
      publicMetadata: { [grantKey]: id },
      expiresInDays: invitationDays,
      notify: true,
    })).id;
  } catch (cause) {
    await db.delete(invitations).where(eq(invitations.id, id));
    const { status, code } = clerkError(cause);
    if (code === "duplicate_record") {
      throw new AccessError("Clerk ya tiene una invitación pendiente para ese correo. Revócala en el panel de Clerk e inténtalo otra vez.", 409);
    }
    if (code === "form_identifier_exists") throw new AccessError("Ese correo ya tiene cuenta en Clerk. Inténtalo otra vez en unos segundos.", 409);
    if (status >= 400 && status < 500) throw new AccessError("Clerk rechazó ese correo. Revísalo e inténtalo de nuevo.", 400);
    throw providerError();
  }
  await db.update(invitations).set({ clerkId, updatedAt: timestamp() }).where(eq(invitations.id, id));
  return { result: "invited" as const };
}

export async function revokeInvitation(db: Db, clerk: Clerk, id: string) {
  const [row] = await db.update(invitations).set({ status: "revoked", updatedAt: timestamp() })
    .where(and(eq(invitations.id, id), inArray(invitations.status, ["pending", "expired"]))).returning();
  if (!row) throw new AccessError("La invitación ya no está pendiente.", 409);
  // D1 ya impide el acceso; Clerk solo invalida el enlace del correo.
  if (row.clerkId) {
    try {
      await clerk.invitations.revokeInvitation(row.clerkId);
    } catch (cause) {
      const { status } = clerkError(cause);
      if (!(status >= 400 && status < 500)) {
        return { warning: "La invitación quedó anulada en Cartilla, pero Clerk no confirmó que el enlace del correo dejó de funcionar." };
      }
    }
  }
  return {};
}

export async function revokeMember(db: Db, userId: string) {
  const rows = await db.update(members).set({ revokedAt: timestamp() })
    .where(and(eq(members.userId, userId), isNull(members.revokedAt))).returning({ userId: members.userId });
  if (!rows.length) throw new AccessError("Esa persona ya no tiene acceso.", 404);
  return {};
}
