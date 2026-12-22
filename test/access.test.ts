import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";

// Clerk simulado: guarda usuarios e invitaciones en memoria y permite forzar
// errores del proveedor por método.
const clerk = vi.hoisted(() => {
  type Invitation = { id: string; emailAddress: string; status: string; publicMetadata: Record<string, unknown>; redirectUrl?: string };
  type User = {
    id: string;
    publicMetadata: Record<string, unknown>;
    emailAddresses: { emailAddress: string; verification: { status: string } }[];
    primaryEmailAddress: { emailAddress: string } | null;
  };
  const state = {
    users: new Map<string, User>(),
    invitations: [] as Invitation[],
    fail: {} as Record<string, unknown>,
    calls: { createInvitation: 0, revokeInvitation: 0 },
    sequence: 0,
  };
  const apiError = (status: number, code: string) => Object.assign(new Error(code), { status, errors: [{ code, message: code }] });
  const failIfSet = (method: string) => {
    if (state.fail[method]) throw state.fail[method];
  };
  const client = {
    authenticateRequest: async (request: Request) => {
      const userId = request.headers.get("Authorization")!.slice("Bearer ".length);
      return { toAuth: () => (userId === "anonimo" ? null : { userId }) };
    },
    users: {
      getUser: async (id: string) => {
        failIfSet("getUser");
        const user = state.users.get(id);
        if (!user) throw apiError(404, "resource_not_found");
        return user;
      },
      getUserList: async ({ emailAddress = [] }: { emailAddress?: string[] }) => {
        failIfSet("getUserList");
        const data = [...state.users.values()].filter(user => user.emailAddresses.some(address => emailAddress.includes(address.emailAddress)));
        return { data, totalCount: data.length };
      },
    },
    invitations: {
      createInvitation: async (params: { emailAddress: string; publicMetadata: Record<string, unknown>; redirectUrl: string }) => {
        state.calls.createInvitation++;
        failIfSet("createInvitation");
        if (state.invitations.some(invitation => invitation.emailAddress === params.emailAddress && invitation.status === "pending")) {
          throw apiError(422, "duplicate_record");
        }
        const invitation = { id: "inv_" + ++state.sequence, emailAddress: params.emailAddress, status: "pending", publicMetadata: params.publicMetadata, redirectUrl: params.redirectUrl };
        state.invitations.push(invitation);
        return invitation;
      },
      getInvitationList: async () => {
        failIfSet("getInvitationList");
        const data = state.invitations.filter(invitation => invitation.status !== "revoked");
        return { data, totalCount: data.length };
      },
      revokeInvitation: async (id: string) => {
        state.calls.revokeInvitation++;
        failIfSet("revokeInvitation");
        const invitation = state.invitations.find(candidate => candidate.id === id);
        if (!invitation || invitation.status !== "pending") throw apiError(400, "invitation_not_pending");
        invitation.status = "revoked";
        return invitation;
      },
    },
  };
  return { state, client, apiError };
});

vi.mock("@clerk/backend", () => ({ createClerkClient: () => clerk.client }));

const { default: worker } = await import("../worker/index");
const migrations = import.meta.glob("../drizzle/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const owner = "user_owner";
type Bindings = { DB: D1Database; PHOTOS: R2Bucket };
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Bindings>>>;
let viewerIds = "";
let photos: R2Bucket;
const storedPhotos = async () => (await proxy.env.PHOTOS.list()).objects.map(object => object.key).sort();

beforeAll(async () => {
  proxy = await getPlatformProxy<Bindings>({ configPath: "test/wrangler.test.jsonc", persist: false });
  for (const file of Object.keys(migrations).sort()) {
    for (const statement of migrations[file].split("--> statement-breakpoint")) {
      if (statement.trim()) await proxy.env.DB.prepare(statement).run();
    }
  }
});

afterAll(async () => {
  await proxy?.dispose();
});

beforeEach(async () => {
  await proxy.env.DB.batch(["applications", "dogs", "members", "invitations"].map(table => proxy.env.DB.prepare(`DELETE FROM ${table}`)));
  photos = proxy.env.PHOTOS;
  for (const key of await storedPhotos()) await photos.delete(key);
  clerk.state.users.clear();
  clerk.state.invitations.length = 0;
  clerk.state.fail = {};
  clerk.state.calls = { createInvitation: 0, revokeInvitation: 0 };
  viewerIds = "";
});

async function send(path: string, userId: string, body?: object) {
  const request = new Request("https://cartilla.test" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + userId, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const env = { DB: proxy.env.DB, PHOTOS: photos, CLERK_PUBLISHABLE_KEY: "pk_test", CLERK_SECRET_KEY: "sk_test", OWNER_ID: owner, VIEWER_IDS: viewerIds };
  return worker.fetch(request, env);
}

async function call(path: string, userId: string, body?: object) {
  const response = await send(path, userId, body);
  return { status: response.status, body: await response.json() as Record<string, any> };
}

function addUser(id: string, email: string, { verified = true, publicMetadata = {} as Record<string, unknown> } = {}) {
  clerk.state.users.set(id, {
    id,
    publicMetadata,
    emailAddresses: [{ emailAddress: email, verification: { status: verified ? "verified" : "unverified" } }],
    primaryEmailAddress: { emailAddress: email },
  });
}

// Simula que la persona abre el enlace de la invitación y completa el registro:
// Clerk copia el publicMetadata de la invitación al usuario nuevo.
function acceptInvitation(email: string, userId: string, { which = -1, verified = true } = {}) {
  const sent = clerk.state.invitations.filter(invitation => invitation.emailAddress === email);
  const invitation = sent.at(which)!;
  invitation.status = "accepted";
  addUser(userId, email, { verified, publicMetadata: { ...invitation.publicMetadata } });
}

const invite = (email: string) => call("/api/accesos", owner, { action: "invite", email });
const list = () => call("/api/accesos", owner);
const rows = async (table: string) => (await proxy.env.DB.prepare(`SELECT * FROM ${table}`).all()).results as Record<string, any>[];

describe("permisos", () => {
  it("rechaza a una cuenta sin invitación", async () => {
    addUser("user_extrano", "extrano@example.com");
    expect((await call("/api/cartilla", "user_extrano")).status).toBe(403);
    expect((await call("/api/accesos", "user_extrano")).status).toBe(403);
    expect(await rows("members")).toHaveLength(0);
  });

  it("solo el propietario administra accesos y edita", async () => {
    await invite("lectora@example.com");
    acceptInvitation("lectora@example.com", "user_lectora");
    expect((await call("/api/cartilla", "user_lectora")).body.canEdit).toBe(false);
    expect((await call("/api/accesos", "user_lectora")).status).toBe(403);
    expect((await call("/api/accesos", "user_lectora", { action: "invite", email: "otra@example.com" })).status).toBe(403);
    expect((await call("/api/accesos", "user_lectora", { action: "revokeMember", userId: "user_lectora" })).status).toBe(403);
    expect((await call("/api/cartilla", "user_lectora", { action: "addDog", id: crypto.randomUUID(), name: "Fido", size: "Mediano" })).status).toBe(403);
    expect(clerk.state.calls.createInvitation).toBe(1);
  });

  it("pide sesión válida", async () => {
    expect((await call("/api/accesos", "anonimo")).status).toBe(401);
  });
});

describe("invitaciones", () => {
  it("el lector queda dado de alta al registrarse con la invitación", async () => {
    expect(await invite("  Lectora@Example.com ")).toEqual({ status: 200, body: { result: "invited" } });
    const [sent] = clerk.state.invitations;
    const [stored] = await rows("invitations");
    expect(sent).toMatchObject({ emailAddress: "lectora@example.com", redirectUrl: "https://cartilla.test/", publicMetadata: { cartillaInvitation: stored.id } });
    expect(stored).toMatchObject({ email: "lectora@example.com", status: "pending", clerk_id: sent.id });
    expect((await list()).body.invitations).toHaveLength(1);

    acceptInvitation("lectora@example.com", "user_lectora");
    const first = await call("/api/cartilla", "user_lectora");
    expect(first).toMatchObject({ status: 200, body: { canEdit: false } });
    expect(await rows("members")).toMatchObject([{ user_id: "user_lectora", email: "lectora@example.com", source: "invitation", revoked_at: null }]);
    expect((await rows("invitations"))[0]).toMatchObject({ status: "accepted", user_id: "user_lectora" });

    const access = await list();
    expect(access.body.members).toHaveLength(1);
    expect(access.body.invitations).toHaveLength(0);
  });

  it("los reintentos del primer acceso no duplican el alta", async () => {
    await invite("lectora@example.com");
    acceptInvitation("lectora@example.com", "user_lectora");
    const responses = await Promise.all([1, 2, 3].map(() => call("/api/cartilla", "user_lectora")));
    expect(responses.map(response => response.status)).toEqual([200, 200, 200]);
    expect(await rows("members")).toHaveLength(1);
  });

  it("la lista del propietario registra al lector aunque aún no haya entrado", async () => {
    await invite("lectora@example.com");
    acceptInvitation("lectora@example.com", "user_lectora");
    expect((await list()).body.members).toMatchObject([{ userId: "user_lectora" }]);
  });

  it("da acceso directo a un correo que ya tiene cuenta", async () => {
    addUser("user_tio", "tio@example.com");
    expect((await invite("tio@example.com")).body).toEqual({ result: "granted" });
    expect(clerk.state.calls.createInvitation).toBe(0);
    expect((await call("/api/cartilla", "user_tio")).status).toBe(200);
  });

  it("no acepta un registro cuyo correo no coincide o no está verificado", async () => {
    await invite("lectora@example.com");
    acceptInvitation("lectora@example.com", "user_lectora", { verified: false });
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(403);
    const grant = clerk.state.invitations[0].publicMetadata;
    addUser("user_intruso", "intruso@example.com", { publicMetadata: { ...grant } });
    expect((await call("/api/cartilla", "user_intruso")).status).toBe(403);
    expect(await rows("members")).toHaveLength(0);
  });

  it("rechaza correos inválidos y al propietario", async () => {
    expect((await invite("no-es-correo")).status).toBe(400);
    addUser(owner, "dueno@example.com");
    expect((await invite("dueno@example.com")).status).toBe(400);
  });
});

describe("duplicados", () => {
  it("no crea dos invitaciones pendientes para el mismo correo", async () => {
    await invite("lectora@example.com");
    expect((await invite("LECTORA@example.com")).status).toBe(409);
    expect(clerk.state.calls.createInvitation).toBe(1);
  });

  it("no invita a quien ya tiene acceso", async () => {
    await invite("lectora@example.com");
    acceptInvitation("lectora@example.com", "user_lectora");
    await call("/api/cartilla", "user_lectora");
    expect((await invite("lectora@example.com")).status).toBe(409);
  });

  it("si Clerk ya tiene una invitación pendiente responde 409 sin dejar rastro", async () => {
    clerk.state.invitations.push({ id: "inv_panel", emailAddress: "lectora@example.com", status: "pending", publicMetadata: {} });
    const response = await invite("lectora@example.com");
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/Clerk ya tiene una invitación/);
    expect(await rows("invitations")).toHaveLength(0);
    clerk.state.invitations[0].status = "revoked";
    expect((await invite("lectora@example.com")).body).toEqual({ result: "invited" });
  });
});

describe("vencimiento", () => {
  it("una invitación vencida se puede reenviar y el enlace viejo deja de servir", async () => {
    await invite("lectora@example.com");
    await proxy.env.DB.prepare("UPDATE invitations SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    expect((await list()).body.invitations).toMatchObject([{ status: "expired" }]);

    expect((await invite("lectora@example.com")).body).toEqual({ result: "invited" });
    expect(clerk.state.invitations.map(invitation => invitation.status)).toEqual(["revoked", "pending"]);
    expect((await list()).body.invitations).toMatchObject([{ status: "pending" }]);

    acceptInvitation("lectora@example.com", "user_vieja", { which: 0 });
    expect((await call("/api/cartilla", "user_vieja")).status).toBe(403);
    acceptInvitation("lectora@example.com", "user_lectora", { which: 1 });
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(200);
  });

  it("reenviar revoca en Clerk el enlace que venció en Cartilla", async () => {
    await invite("lectora@example.com");
    await proxy.env.DB.prepare("UPDATE invitations SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    await invite("lectora@example.com");
    expect(clerk.state.invitations[0].status).toBe("revoked");
  });

  it("toma el vencimiento que informa Clerk", async () => {
    await invite("lectora@example.com");
    clerk.state.invitations[0].status = "expired";
    expect((await list()).body.invitations).toMatchObject([{ status: "expired" }]);
    acceptInvitation("lectora@example.com", "user_lectora");
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(403);
  });
});

describe("errores de Clerk", () => {
  it("si Clerk falla al invitar no queda una invitación a medias", async () => {
    clerk.state.fail.createInvitation = clerk.apiError(500, "internal");
    expect((await invite("lectora@example.com")).status).toBe(502);
    expect(await rows("invitations")).toHaveLength(0);
    clerk.state.fail = {};
    expect((await invite("lectora@example.com")).status).toBe(200);
  });

  it("traduce el rechazo de un correo", async () => {
    clerk.state.fail.createInvitation = clerk.apiError(422, "form_param_format_invalid");
    expect((await invite("lectora@example.com")).status).toBe(400);
  });

  it("no confunde una caída de Clerk con falta de acceso", async () => {
    clerk.state.fail.getUser = new TypeError("fetch failed");
    expect((await call("/api/cartilla", "user_desconocido")).status).toBe(502);
    expect((await invite("lectora@example.com")).status).toBe(200);
  });

  it("muestra la lista aunque Clerk no responda", async () => {
    await invite("lectora@example.com");
    clerk.state.fail.getInvitationList = new TypeError("fetch failed");
    const response = await list();
    expect(response).toMatchObject({ status: 200, body: { synced: false } });
    expect(response.body.invitations).toHaveLength(1);
  });

  it("anula la invitación en Cartilla aunque Clerk no confirme", async () => {
    await invite("lectora@example.com");
    const [{ id }] = await rows("invitations");
    clerk.state.fail.revokeInvitation = new TypeError("fetch failed");
    const response = await call("/api/accesos", owner, { action: "revokeInvitation", id });
    expect(response.status).toBe(200);
    expect(response.body.warning).toMatch(/Clerk no confirmó/);
    expect((await rows("invitations"))[0].status).toBe("revoked");
  });
});

describe("revocación", () => {
  async function addViewer() {
    await invite("lectora@example.com");
    acceptInvitation("lectora@example.com", "user_lectora");
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(200);
  }

  it("quitar el acceso aplica en la siguiente petición y no se recupera con el enlace", async () => {
    await addViewer();
    expect((await call("/api/accesos", owner, { action: "revokeMember", userId: "user_lectora" })).status).toBe(200);
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(403);
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(403);
    expect((await list()).body.members).toHaveLength(0);
    expect((await call("/api/accesos", owner, { action: "revokeMember", userId: "user_lectora" })).status).toBe(404);
  });

  it("volver a invitar a un lector dado de baja le devuelve el acceso", async () => {
    await addViewer();
    await call("/api/accesos", owner, { action: "revokeMember", userId: "user_lectora" });
    expect((await invite("lectora@example.com")).body).toEqual({ result: "granted" });
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(200);
  });

  it("revocar una invitación impide el alta aunque el enlace se use", async () => {
    await invite("lectora@example.com");
    const [{ id }] = await rows("invitations");
    expect((await call("/api/accesos", owner, { action: "revokeInvitation", id })).status).toBe(200);
    expect(clerk.state.invitations[0].status).toBe("revoked");
    acceptInvitation("lectora@example.com", "user_lectora");
    expect((await call("/api/cartilla", "user_lectora")).status).toBe(403);
    expect((await call("/api/accesos", owner, { action: "revokeInvitation", id })).status).toBe(409);
  });

  it("migra VIEWER_IDS a D1 y respeta la baja aunque la variable siga igual", async () => {
    viewerIds = "user_legado, ";
    addUser("user_legado", "legado@example.com");
    expect((await list()).body.members).toMatchObject([{ userId: "user_legado", email: "legado@example.com", source: "legacy" }]);
    expect((await call("/api/cartilla", "user_legado")).status).toBe(200);
    await call("/api/accesos", owner, { action: "revokeMember", userId: "user_legado" });
    expect((await call("/api/cartilla", "user_legado")).status).toBe(403);
    expect((await list()).body.members).toHaveLength(0);
  });

  it("migra un lector de VIEWER_IDS aunque Clerk no responda", async () => {
    viewerIds = "user_legado";
    clerk.state.fail.getUser = new TypeError("fetch failed");
    expect((await call("/api/cartilla", "user_legado")).status).toBe(200);
    expect(await rows("members")).toMatchObject([{ user_id: "user_legado", email: "" }]);
  });
});

describe("fotos", () => {
  const encode = (...bytes: number[]) => Buffer.from([0xff, 0xd8, 0xff, ...bytes]).toString("base64");
  const newPhoto = () => ({ id: crypto.randomUUID(), image: encode(1, 2, 3), thumb: encode(4) });
  const profile = { id: "7b0c1f0e-5a51-4c0a-9a53-2f1f8f0b8f11", name: "Canela", size: "Mediano" };
  const save = (fields: object, action = "editDog") => call("/api/cartilla", owner, { action, ...profile, ...fields });
  const savedPhotoId = async () => (await call("/api/cartilla", owner)).body.dogs[0].photoId;

  it("guarda la foto con la ficha y entrega las dos versiones", async () => {
    const photo = newPhoto();
    expect((await save({ photo }, "addDog")).status).toBe(200);
    expect((await save({ photo }, "addDog")).status).toBe(200);
    expect((await call("/api/cartilla", owner)).body.dogs).toEqual([{ ...profile, photoId: photo.id, applications: [] }]);
    const full = await send("/api/fotos/" + photo.id, owner);
    expect(full.headers.get("Content-Type")).toBe("image/jpeg");
    expect(full.headers.get("Cache-Control")).toBe("private, no-store");
    expect(Buffer.from(await full.arrayBuffer()).toString("base64")).toBe(photo.image);
    const mini = await send(`/api/fotos/${photo.id}/mini`, owner);
    expect(Buffer.from(await mini.arrayBuffer()).toString("base64")).toBe(photo.thumb);
  });

  it("editar conserva, cambia o quita la foto", async () => {
    const [first, second] = [newPhoto(), newPhoto()];
    await save({}, "addDog");
    expect(await savedPhotoId()).toBeNull();
    await save({ photo: first });
    await save({ name: "Canelita" });
    expect(await savedPhotoId()).toBe(first.id);
    await save({ photo: second });
    expect(await savedPhotoId()).toBe(second.id);
    expect(await storedPhotos()).toEqual([`fotos/${second.id}-mini.jpg`, `fotos/${second.id}.jpg`]);
    expect((await call("/api/fotos/" + first.id, owner)).status).toBe(404);
    await save({ photo: null });
    expect(await savedPhotoId()).toBeNull();
    expect(await storedPhotos()).toEqual([]);
  });

  it("rechaza lo que no es JPEG o pesa demasiado sin tocar la ficha", async () => {
    await save({}, "addDog");
    for (const image of ["", Buffer.from("<svg/>").toString("base64"), "/9j/no-es-base64", "/9j/" + "A".repeat(1_500_000)]) {
      const response = await save({ name: "Otro", photo: { ...newPhoto(), image } });
      expect(response).toMatchObject({ status: 400, body: { error: expect.stringMatching(/La foto no es válida/) } });
    }
    expect(await rows("dogs")).toMatchObject([{ name: "Canela" }]);
    expect(await storedPhotos()).toEqual([]);
  });

  it("si R2 falla al subir, la ficha conserva su foto", async () => {
    const [first, second] = [newPhoto(), newPhoto()];
    await save({ photo: first }, "addDog");
    photos = { put: async () => { throw new Error("R2"); } } as unknown as R2Bucket;
    await expect(save({ name: "Otro", photo: second })).rejects.toThrow("R2");
    photos = proxy.env.PHOTOS;
    expect(await rows("dogs")).toMatchObject([{ name: "Canela", photo_id: first.id }]);
    expect((await send("/api/fotos/" + first.id, owner)).status).toBe(200);
  });

  it("si R2 falla al borrar la anterior, el cambio se guarda", async () => {
    const [first, second] = [newPhoto(), newPhoto()];
    await save({ photo: first }, "addDog");
    const real = proxy.env.PHOTOS;
    photos = { put: real.put.bind(real), delete: async () => { throw new Error("R2"); } } as unknown as R2Bucket;
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await save({ photo: second })).status).toBe(200);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    expect(await savedPhotoId()).toBe(second.id);
  });

  it("reintentar el alta con otra foto deja solo la última", async () => {
    const [first, second] = [newPhoto(), newPhoto()];
    await save({ photo: first }, "addDog");
    await save({ photo: second }, "addDog");
    expect(await savedPhotoId()).toBe(second.id);
    expect(await storedPhotos()).toHaveLength(2);
  });

  it("no guarda una foto sin perrito", async () => {
    expect((await save({ photo: newPhoto() })).status).toBe(404);
    expect(await storedPhotos()).toEqual([]);
  });

  it("un lector ve las fotos; sin acceso o sin sesión no se entregan", async () => {
    const photo = newPhoto();
    await save({ photo }, "addDog");
    addUser("user_lectora", "lectora@example.com");
    await invite("lectora@example.com");
    addUser("user_extrano", "extrano@example.com");
    expect((await send("/api/fotos/" + photo.id, "user_lectora")).status).toBe(200);
    expect((await send("/api/cartilla", "user_lectora", { action: "editDog", ...profile, photo: null })).status).toBe(403);
    expect((await send("/api/fotos/" + photo.id, "user_extrano")).status).toBe(403);
    expect((await send("/api/fotos/" + photo.id, "anonimo")).status).toBe(401);
    await call("/api/accesos", owner, { action: "revokeMember", userId: "user_lectora" });
    expect((await send("/api/fotos/" + photo.id, "user_lectora")).status).toBe(403);
  });
});
