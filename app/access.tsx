import { Mail, RotateCcw, UserMinus, Users, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

type Member = { userId: string; email: string; source: string; createdAt: string };
type Invitation = { id: string; email: string; status: "pending" | "expired"; createdAt: string; expiresAt: string };
type AccessList = { members: Member[]; invitations: Invitation[]; synced: boolean };

const dateFormat = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Mexico_City" });
const formatted = (iso: string) => dateFormat.format(new Date(iso));
const sources: Record<string, string> = { invitation: "Por invitación", existing: "Cuenta existente", legacy: "Configuración anterior" };

export default function AccessPanel({ sessionToken }: { sessionToken: () => Promise<string> }) {
  const [data, setData] = useState<AccessList | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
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

  async function send(payload: object, success: (body: Record<string, unknown>) => string) {
    setBusy(true);
    setError("");
    setNotice("");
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
      setNotice(typeof body.warning === "string" ? body.warning : success(body));
      setConfirm(null);
      await load();
      return true;
    } catch {
      setError("No se pudo confirmar el cambio. Revisa la lista antes de volver a intentarlo.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = email.trim().toLowerCase();
    const sent = await send({ action: "invite", email: target }, body => body.result === "granted"
      ? `${target} ya tenía cuenta: ahora tiene acceso de lectura.`
      : `Invitación enviada a ${target}.`);
    if (sent) setEmail("");
  }

  return (
    <section className="registry access" aria-labelledby="access-title">
      <div className="pending-heading">
        <h2 id="access-title">Accesos</h2>
        <p>Invita a familiares con acceso de solo lectura. Puedes quitarlo cuando quieras y aplica al momento.</p>
      </div>

      <form className="invite-form" onSubmit={submit}>
        <label>Correo de la persona <input type="email" name="email" required maxLength={254} autoComplete="off" value={email} onChange={event => setEmail(event.target.value)} placeholder="nombre@ejemplo.com"/></label>
        <button className="primary" disabled={busy}><Mail size={18}/> {busy ? "Enviando…" : "Enviar invitación"}</button>
      </form>
      <div aria-live="polite" role="status" className={notice ? "notice" : "sr-only"}>{notice}</div>
      {error && <p className="error" role="alert">{error}</p>}
      {loadError && <div className="state" role="alert"><p>{loadError}</p><button className="secondary" onClick={load}>Reintentar</button></div>}
      {!loadError && !data && <div className="state" role="status">Cargando accesos…</div>}
      {data && !data.synced && <p className="missing access-warning">Clerk no respondió. Los estados de las invitaciones pueden estar desactualizados.</p>}

      {data && <>
        <h3 className="pending-list-title">Lectores <span>{data.members.length}</span></h3>
        {data.members.length ? (
          <ul className="access-list">
            {data.members.map(member => (
              <li key={member.userId}>
                <span className="metric-icon green"><Users size={18}/></span>
                <div className="access-who"><strong>{member.email || "Correo no disponible"}</strong><span>{sources[member.source] ?? "Lector"} · desde <time dateTime={member.createdAt}>{formatted(member.createdAt)}</time></span></div>
                {confirm === member.userId ? (
                  <div className="access-confirm">
                    <button className="secondary" disabled={busy} onClick={() => setConfirm(null)}>Volver</button>
                    <button className="danger" disabled={busy} onClick={() => send({ action: "revokeMember", userId: member.userId }, () => `${member.email || "La cuenta"} ya no tiene acceso.`)}>Quitar acceso</button>
                  </div>
                ) : <button className="text-button remove-access" disabled={busy} onClick={() => setConfirm(member.userId)}><UserMinus size={17}/> Quitar acceso</button>}
              </li>
            ))}
          </ul>
        ) : <p className="missing">Aún no hay lectores.</p>}

        <h3 className="pending-list-title">Invitaciones <span>{data.invitations.length}</span></h3>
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
                <div className="access-actions">
                  {invitation.status === "expired" && <button className="text-button" disabled={busy} onClick={() => send({ action: "invite", email: invitation.email }, () => `Invitación reenviada a ${invitation.email}.`)}><RotateCcw size={16}/> Reenviar</button>}
                  <button className="text-button remove-access" disabled={busy} aria-label={(invitation.status === "pending" ? "Revocar invitación de " : "Descartar invitación de ") + invitation.email}
                    onClick={() => send({ action: "revokeInvitation", id: invitation.id }, () => `Invitación de ${invitation.email} revocada.`)}><X size={16}/> {invitation.status === "pending" ? "Revocar" : "Descartar"}</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="missing">No hay invitaciones pendientes.</p>}
      </>}
    </section>
  );
}
