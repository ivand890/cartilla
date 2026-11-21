import { env } from "cloudflare:workers";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getChatGPTUser } from "../../chatgpt-auth";
import { getDb } from "../../../db";
import { applications, dogs } from "../../../db/schema";
import { sizes } from "../../../lib/cartilla";
import { calculateExpiry, validityPeriods } from "../../../lib/vigencia";

const id = z.string().uuid();
const name = z.string().trim().min(1).max(100);
const date = z.string().date();
const dogInput = z.object({ name, size: z.enum(sizes) });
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
  applicationInput.omit({ dogId: true }).extend({ action: z.literal("editApplication"), id }),
  z.object({ action: z.literal("removeApplication"), id }),
]).superRefine((data, ctx) => {
  if (!("date" in data)) return;
  const { validity, nextDate, date } = data;
  if (validity && !calculateExpiry(date, validity)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["validity"], message: "Revisa la fecha de aplicación y su vigencia." });
  } else if (!validity && nextDate && nextDate <= date) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["nextDate"],
      message: "El vencimiento debe ser posterior a la fecha de aplicación.",
    });
  }
});

function validityFields({ validity, nextDate, date }: Pick<z.infer<typeof applicationInput>, "validity" | "nextDate" | "date">) {
  if (validity) return { validity, nextDate: calculateExpiry(date, validity) };
  if (validity === null) return { validity, nextDate: nextDate ?? null };
  return { validity: nextDate !== undefined ? null : undefined, nextDate };
}

function reply(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: { "Cache-Control": "private, no-store" } });
}

function isOwner(email: string) {
  return Boolean(env.SHELTER_OWNER_EMAIL) &&
    email.trim().toLowerCase() === env.SHELTER_OWNER_EMAIL?.trim().toLowerCase();
}

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: "Inicia sesión para ver la cartilla." }, 401);

  const db = getDb();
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
    canEdit: isOwner(user.email),
    dogs: profiles.map((profile) => ({ ...profile, applications: byDog.get(profile.id) ?? [] })),
  });
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !isOwner(user.email)) return reply({ error: "Solo el propietario puede editar." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      request.headers.get("sec-fetch-site") === "cross-site") {
    return reply({ error: "La solicitud no es válida." }, 400);
  }
  const parsed = mutation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const validationError = parsed.error.issues.find(issue => issue.code === "custom");
    return reply({ error: validationError?.message ?? "Revisa el nombre, el tamaño y las fechas." }, 400);
  }

  const db = getDb();
  switch (parsed.data.action) {
    case "addDog": {
      const { id, name, size } = parsed.data;
      await db.insert(dogs).values({ id, name, size }).onConflictDoNothing();
      break;
    }
    case "editDog": {
      const { id, name, size } = parsed.data;
      const rows = await db.update(dogs).set({ name, size }).where(eq(dogs.id, id)).returning({ id: dogs.id });
      if (!rows.length) return reply({ error: "No se encontró el perrito." }, 404);
      break;
    }
    case "addApplication": {
      const { id, dogId, kind, name, date } = parsed.data;
      const existing = await db.select({ id: dogs.id }).from(dogs).where(eq(dogs.id, dogId));
      if (!existing.length) return reply({ error: "No se encontró el perrito." }, 404);
      await db.insert(applications).values({ id, dogId, kind, name, date, ...validityFields(parsed.data) }).onConflictDoNothing();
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
