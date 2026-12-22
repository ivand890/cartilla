import { drizzle } from "drizzle-orm/d1";
import { createClerkClient } from "@clerk/backend";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { applications, dogs } from "../db/schema";
import { photoLimits, sizes, type NewPhoto } from "../lib/cartilla";
import { calculateExpiry, validityPeriods } from "../lib/vigencia";
import { AccessError, invite, listAccess, resolveAccess, revokeInvitation, revokeMember, type AccessConfig, type Clerk } from "./access";

// z.guid() acepta cualquier hex 8-4-4-4-12, como .uuid() en Zod 3. z.uuid() de Zod 4
// exige versión y variante RFC 9562 y rechazaría IDs importados con otro formato.
const id = z.guid();
const name = z.string().trim().min(1).max(100);
const date = z.iso.date();
// Todo JPEG empieza con los bytes FF D8 FF, que en base64 son "/9j/".
const jpeg = (limit: number) => z.string().refine(value => value.length <= limit && value.length % 4 === 0 && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value),
  "La foto no es válida o pesa demasiado. Elige otra.");
// Sin photo la foto se queda igual; con null se quita.
const photo = z.object({ id, image: jpeg(photoLimits.image), thumb: jpeg(photoLimits.thumb) }).nullish();
const dogInput = z.object({ name, size: z.enum(sizes), photo });
const applicationInput = z.object({
  dogId: id,
  kind: z.enum(["vaccine", "dewormer"]),
  name,
  date,
  nextDate: date.nullish(),
  validity: z.enum(validityPeriods).nullish(),
});

const mutation = z.discriminatedUnion("action", [
  dogInput.extend({ action: z.literal("addDog"), id }),
  dogInput.extend({ action: z.literal("editDog"), id }),
  applicationInput.extend({ action: z.literal("addApplication"), id }),
  applicationInput.omit({ dogId: true }).extend({
    action: z.literal("addApplications"),
    entries: z.array(z.object({ id, dogId: id })).min(1).max(500)
      .refine(entries => new Set(entries.map(entry => entry.dogId)).size === entries.length &&
        new Set(entries.map(entry => entry.id)).size === entries.length, "Hay perritos repetidos en la selección."),
  }),
  applicationInput.omit({ dogId: true }).extend({ action: z.literal("editApplication"), id }),
  z.object({ action: z.literal("removeApplication"), id }),
]).superRefine((data, ctx) => {
  if (!("date" in data)) return;
  const { validity, nextDate, date } = data;
  if (validity && !calculateExpiry(date, validity)) {
    ctx.addIssue({ code: "custom", path: ["validity"], message: "Revisa la fecha de aplicación y su vigencia." });
  } else if (!validity && nextDate && nextDate <= date) {
    ctx.addIssue({
      code: "custom",
      path: ["nextDate"],
      message: "El vencimiento debe ser posterior a la fecha de aplicación.",
    });
  }
});

type DogMutation = Extract<z.infer<typeof mutation>, { action: "addDog" | "editDog" }>;

const accessMutation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invite"), email: z.string().trim().toLowerCase().pipe(z.email().max(254)) }),
  z.object({ action: z.literal("revokeInvitation"), id }),
  z.object({ action: z.literal("revokeMember"), userId: z.string().regex(/^user_[A-Za-z0-9]+$/) }),
]);

function validityFields({ validity, nextDate, date }: Pick<z.infer<typeof applicationInput>, "validity" | "nextDate" | "date">) {
  if (validity) return { validity, nextDate: calculateExpiry(date, validity) };
  if (validity === null) return { validity, nextDate: nextDate ?? null };
  return { validity: nextDate !== undefined ? null : undefined, nextDate };
}

function reply(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: { "Cache-Control": "private, no-store" } });
}

interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  CLERK_PUBLISHABLE_KEY: string;
  CLERK_SECRET_KEY: string;
  OWNER_ID: string;
  VIEWER_IDS?: string;
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (!env.CLERK_PUBLISHABLE_KEY || !env.CLERK_SECRET_KEY || !env.OWNER_ID?.trim()) {
      return reply({ error: "Falta configurar el acceso." }, 503);
    }
    if (url.pathname === "/api/config") return reply({ publishableKey: env.CLERK_PUBLISHABLE_KEY });
    const photoPath = /^\/api\/fotos\/([0-9a-fA-F-]{36})(\/mini)?$/.exec(url.pathname);
    if (url.pathname !== "/api/cartilla" && url.pathname !== "/api/accesos" && !photoPath) return reply({ error: "Ruta desconocida." }, 404);
    if (!request.headers.get("Authorization")?.startsWith("Bearer ")) {
      return reply({ error: "Inicia sesión." }, 401);
    }
    const clerk = createClerkClient({
      publishableKey: env.CLERK_PUBLISHABLE_KEY,
      secretKey: env.CLERK_SECRET_KEY,
    });
    const state = await clerk.authenticateRequest(request, {
      authorizedParties: [url.origin],
      acceptsToken: "session_token",
    });
    const userId = state.toAuth()?.userId;
    if (!userId) return reply({ error: "Sesión inválida." }, 401);
    const config: AccessConfig = {
      ownerId: env.OWNER_ID.trim(),
      legacyViewerIds: (env.VIEWER_IDS ?? "").split(",").map(value => value.trim()).filter(Boolean),
    };
    const db = drizzle(env.DB);
    let access;
    try {
      access = await resolveAccess(db, clerk, userId, config);
    } catch (cause) {
      if (cause instanceof AccessError) return reply({ error: "No se pudo verificar tu acceso. Inténtalo de nuevo." }, cause.status);
      throw cause;
    }
    if (!access) return reply({ error: "Sin acceso." }, 403);
    const canEdit = access === "owner";
    if (url.pathname === "/api/accesos") {
      if (!canEdit) return reply({ error: "Solo el propietario administra los accesos." }, 403);
      if (request.method === "GET") return reply(await listAccess(db, clerk, config));
      if (request.method !== "POST") return reply({ error: "Método inválido." }, 405);
      return saveAccess(request, db, clerk, { ...config, redirectUrl: url.origin + "/" });
    }
    if (photoPath) {
      if (request.method !== "GET") return reply({ error: "Método inválido." }, 405);
      return readPhoto(env.PHOTOS, photoPath[1], photoPath[2] ? "thumb" : "image");
    }
    if (request.method === "GET") return readCartilla(env.DB, canEdit);
    if (request.method !== "POST") return reply({ error: "Método inválido." }, 405);
    if (!canEdit) return reply({ error: "Solo el propietario puede editar." }, 403);
    return saveChange(request, env.DB, env.PHOTOS);
  },
};

async function readCartilla(binding: D1Database, canEdit: boolean) {
  const db = drizzle(binding);
  const [profiles, records] = await db.batch([
    db.select().from(dogs).orderBy(asc(dogs.name), asc(dogs.id)),
    db.select().from(applications).orderBy(desc(applications.date), asc(applications.name), asc(applications.id)),
  ]);
  const byDog = new Map<string, typeof records>();
  for (const record of records) {
    const entries = byDog.get(record.dogId) ?? [];
    entries.push(record);
    byDog.set(record.dogId, entries);
  }
  return reply({
    canEdit,
    dogs: profiles.map((profile) => ({ ...profile, applications: byDog.get(profile.id) ?? [] })),
  });
}

const photoKeys = (id: string) => ({ image: `fotos/${id}.jpg`, thumb: `fotos/${id}-mini.jpg` });

async function readPhoto(bucket: R2Bucket, id: string, version: keyof ReturnType<typeof photoKeys>) {
  const object = await bucket.get(photoKeys(id)[version]);
  if (!object) return reply({ error: "No se encontró la foto." }, 404);
  return new Response(object.body, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

async function storePhoto(bucket: R2Bucket, { id, image, thumb }: NewPhoto) {
  const keys = photoKeys(id);
  const options = { httpMetadata: { contentType: "image/jpeg" } };
  const bytes = (base64: string) => Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  await Promise.all([bucket.put(keys.image, bytes(image), options), bucket.put(keys.thumb, bytes(thumb), options)]);
}

// D1 y R2 no comparten transacción. Primero se sube la foto nueva, luego se guarda la
// ficha y al final se borra la anterior: si algo falla sobra un archivo, pero nunca
// queda una ficha que apunte a una foto que no existe.
async function saveDog(db: ReturnType<typeof drizzle>, bucket: R2Bucket, { action, id, name, size, photo }: DogMutation) {
  const [existing] = await db.select({ photoId: dogs.photoId }).from(dogs).where(eq(dogs.id, id));
  if (action === "editDog" && !existing) return reply({ error: "No se encontró el perrito." }, 404);
  if (photo) await storePhoto(bucket, photo);
  // Sin foto en la petición, photoId queda undefined y Drizzle no toca la columna.
  const photoId = photo === undefined ? undefined : photo?.id ?? null;
  if (action === "editDog") await db.update(dogs).set({ name, size, photoId }).where(eq(dogs.id, id));
  else {
    const insert = db.insert(dogs).values({ id, name, size, photoId });
    await (photoId === undefined ? insert.onConflictDoNothing() : insert.onConflictDoUpdate({ target: dogs.id, set: { photoId } }));
  }
  if (photoId !== undefined && existing?.photoId && existing.photoId !== photoId) {
    await bucket.delete(Object.values(photoKeys(existing.photoId))).catch(cause => console.error("No se pudo borrar la foto anterior.", cause));
  }
  return reply({ ok: true });
}

function invalidRequest(request: Request) {
  return !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site";
}

async function saveAccess(request: Request, db: ReturnType<typeof drizzle>, clerk: Clerk, config: Parameters<typeof invite>[3]) {
  if (invalidRequest(request)) return reply({ error: "La solicitud no es válida." }, 400);
  const parsed = accessMutation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Revisa el correo electrónico." }, 400);
  try {
    switch (parsed.data.action) {
      case "invite": return reply(await invite(db, clerk, parsed.data.email, config));
      case "revokeInvitation": return reply(await revokeInvitation(db, clerk, parsed.data.id));
      case "revokeMember": return reply(await revokeMember(db, parsed.data.userId));
    }
  } catch (cause) {
    if (cause instanceof AccessError) return reply({ error: cause.message }, cause.status);
    throw cause;
  }
}

async function saveChange(request: Request, binding: D1Database, bucket: R2Bucket) {
  if (invalidRequest(request)) return reply({ error: "La solicitud no es válida." }, 400);
  const parsed = mutation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const validationError = parsed.error.issues.find(issue => issue.code === "custom");
    return reply({ error: validationError?.message ?? "Revisa el nombre, el tamaño y las fechas." }, 400);
  }

  const db = drizzle(binding);
  switch (parsed.data.action) {
    case "addDog":
    case "editDog":
      return saveDog(db, bucket, parsed.data);
    case "addApplication": {
      const { id, dogId, kind, name, date } = parsed.data;
      const existing = await db.select({ id: dogs.id }).from(dogs).where(eq(dogs.id, dogId));
      if (!existing.length) return reply({ error: "No se encontró el perrito." }, 404);
      await db.insert(applications).values({ id, dogId, kind, name, date, ...validityFields(parsed.data) }).onConflictDoNothing();
      break;
    }
    case "addApplications": {
      const { entries, kind, name, date } = parsed.data;
      // D1 limita los parámetros por consulta, así que se compara contra todas las fichas.
      const known = new Set((await db.select({ id: dogs.id }).from(dogs)).map(row => row.id));
      if (entries.some(entry => !known.has(entry.dogId))) return reply({ error: "No se encontró uno de los perritos." }, 404);
      const fields = { kind, name, date, ...validityFields(parsed.data) };
      const [first, ...rest] = entries.map(({ id, dogId }) =>
        db.insert(applications).values({ id, dogId, ...fields }).onConflictDoNothing());
      // batch corre en una sola transacción: se guardan todas o ninguna.
      await db.batch([first, ...rest]);
      break;
    }
    case "editApplication": {
      const { id, kind, name, date } = parsed.data;
      const rows = await db.update(applications).set({ kind, name, date, ...validityFields(parsed.data) }).where(eq(applications.id, id)).returning({ id: applications.id });
      if (!rows.length) return reply({ error: "No se encontró el registro." }, 404);
      break;
    }
    case "removeApplication":
      await db.delete(applications).where(eq(applications.id, parsed.data.id));
      break;
  }
  return reply({ ok: true });
}
