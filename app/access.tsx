import { Mail, RotateCcw, UserMinus, Users, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ListSkeleton } from "./ui";

type Member = { userId: string; email: string; source: string; createdAt: string };
type Invitation = { id: string; email: string; status: "pending" | "expired"; createdAt: string; expiresAt: string };
type AccessList = { members: Member[]; invitations: Invitation[]; synced: boolean };

const dateFormat = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });
const formatted = (iso: string) => dateFormat.format(new Date(iso));
const sources: Record<string, string> = { invitation: "Por invitación", existing: "Cuenta existente", legacy: "Configuración anterior" };

export default function AccessPanel({ sessionToken, notify }: { sessionToken: () => Promise<string>; notify: (message: string) => void }) {
  const [data, setData] = useState<AccessList | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<"invite" | "row" | null>(null);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [email, setEmail] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);

  async function load() {
    try {
      setLoadError("");
      const response = await fetch("/api/accesos", { cache: "no-store", headers: { Authorization: "Bearer " + await sessionToken() } });
      if (!response.ok) throw new Error();
      setData(await response.json());
    } catch {
      setLoadError("No se pudieron cargar los accesos.");
    }
  }
  useEffect(() => { void load(); }, []);

  async function send(payload: object, success: (body: Record<string, unknown>) => string, source: "invite" | "row" = "row") {
    setBusy(source);
    setError("");
    setWarning("");
    notify("");
    try {
      const response = await fetch("/api/accesos", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + await sessionToken() },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok) {
        setError(typeof body.error === "string" ? body.error : "No se pudo guardar el cambio. Inténtalo de nuevo.");
        return false;
      }
      if (typeof body.warning === "string") setWarning(body.warning);
      else notify(success(body));
      setConfirm(null);
      await load();
      return true;
    } catch {
      setError("No se pudo confirmar el cambio. Revisa la lista antes de volver a intentarlo.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = email.trim().toLowerCase();
    const sent = await send({ action: "invite", email: target }, body => body.result === "granted"
      ? `${target} ya tenía cuenta: ahora tiene acceso de lectura.`
      : `Invitación enviada a ${target}.`, "invite");
    if (sent) setEmail("");
  }

  function revokeInvitation(invitation: Invitation) {
    void send({ action: "revokeInvitation", id: invitation.id }, () => invitation.status === "pending"
      ? `Invitación de ${invitation.email} revocada.`
      : `Invitación de ${invitation.email} descartada.`);
  }

  return (
    <section className="registry access" aria-labelledby="access-title">
      <div className="pending-heading">
        <h1 id="access-title">Accesos</h1>
        <p>Invita a familiares con acceso de solo lectura. Puedes quitarlo cuando quieras; el cambio es inmediato.</p>
      </div>

      <form className="invite-form" onSubmit={submit}>
        <label>Correo de la persona <input type="email" name="email" required maxLength={254} autoComplete="off" inputMode="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="nombre@ejemplo.com"/></label>
        <button className="primary" disabled={busy !== null}><Mail size={18}/> {busy === "invite" ? "Enviando…" : "Enviar invitación"}</button>
      </form>
      <div role="status" className={warning ? "access-warning" : "sr-only"}>{warning}</div>
      {error && <p className="error" role="alert">{error}</p>}
      {loadError && <div className="state" role="alert"><p>{loadError}</p><button className="secondary" onClick={load}>Reintentar</button></div>}
      {!loadError && !data && <ListSkeleton label="Cargando accesos…"/>}
      {data && !data.synced && <p className="access-warning">No se pudo consultar el servicio de cuentas. El estado de las invitaciones puede estar desactualizado.</p>}

      {data && <>
        <h2 className="pending-list-title">Lectores <span className="count">{data.members.length}</span></h2>
        {data.members.length ? (
          <ul className="access-list">
            {data.members.map(member => (
              <li key={member.userId}>
                <span className="metric-icon green"><Users size={18}/></span>
                <div className="access-who"><strong>{member.email || "Correo no disponible"}</strong><span>{sources[member.source] ?? "Lector"} · desde <time dateTime={member.createdAt}>{formatted(member.createdAt)}</time></span></div>
                {confirm === member.userId ? (
                  <div className="access-confirm">
                    <button className="secondary" autoFocus disabled={busy !== null} onClick={() => setConfirm(null)}>Volver</button>
                    <button className="danger" disabled={busy !== null} onClick={() => send({ action: "revokeMember", userId: member.userId }, () => `${member.email || "La cuenta"} ya no tiene acceso.`)}>Quitar acceso</button>
                  </div>
                ) : <button className="text-button remove-access" disabled={busy !== null} onClick={() => setConfirm(member.userId)}><UserMinus size={17}/> <span>Quitar acceso<span className="sr-only"> de {member.email || "la cuenta"}</span></span></button>}
              </li>
            ))}
          </ul>
        ) : <p className="missing">Aún no hay lectores. Envía una invitación para compartir la cartilla.</p>}

        <h2 className="pending-list-title">Invitaciones <span className="count">{data.invitations.length}</span></h2>
        {data.invitations.length ? (
          <ul className="access-list">
            {data.invitations.map(invitation => (
              <li key={invitation.id}>
                <span className="metric-icon yellow"><Mail size={18}/></span>
                <div className="access-who">
                  <strong>{invitation.email}</strong>
                  <span className="validity-info">
                    <span className={"validity-badge " + (invitation.status === "pending" ? "soon" : "expired")}>{invitation.status === "pending" ? "Pendiente" : "Vencida"}</span>
                    <span className="validity-date">{invitation.status === "pending" ? "Vence el" : "Venció el"} <time dateTime={invitation.expiresAt}>{formatted(invitation.expiresAt)}</time></span>
                  </span>
                </div>
                {confirm === invitation.id ? (
                  <div className="access-confirm">
                    <button className="secondary" autoFocus disabled={busy !== null} onClick={() => setConfirm(null)}>Volver</button>
                    <button className="danger" disabled={busy !== null} onClick={() => revokeInvitation(invitation)}>Revocar invitación</button>
                  </div>
                ) : <div className="access-actions">
                  {invitation.status === "expired" && <button className="text-button" disabled={busy !== null} onClick={() => send({ action: "invite", email: invitation.email }, () => `Invitación reenviada a ${invitation.email}.`)}><RotateCcw size={16}/> <span>Reenviar<span className="sr-only"> invitación a {invitation.email}</span></span></button>}
                  <button className="text-button remove-access" disabled={busy !== null}
                    onClick={() => invitation.status === "pending" ? setConfirm(invitation.id) : revokeInvitation(invitation)}><X size={16}/> <span>{invitation.status === "pending" ? "Revocar" : "Descartar"}<span className="sr-only"> invitación de {invitation.email}</span></span></button>
                </div>}
              </li>
            ))}
          </ul>
        ) : <p className="missing">No hay invitaciones pendientes.</p>}
      </>}
    </section>
  );
}
