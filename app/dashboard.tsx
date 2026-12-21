import { useAuth } from "@clerk/react";

import { ClipboardList, Dog as DogIcon, ListChecks, PawPrint, Pencil, Plus, Search, Shield, Syringe, Trash2, Users, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { searchKey, sizes, type Application, type Cartilla, type Dog } from "../lib/cartilla";
import { vaccines } from "../lib/pendientes";
import { calculateExpiry, expiryStatus, todayInMexico, validityLabel, validityPeriods, type ValidityPeriod } from "../lib/vigencia";
import AccessPanel from "./access";
import PendingCare from "./pending-care";

type Editor =
  | { type: "dog"; dog?: Dog }
  | { type: "application"; dog: Dog; record?: Application }
  | { type: "group" }
  | { type: "history"; dog: Dog };

const dateFormat = new Intl.DateTimeFormat("es-MX", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function formattedDate(date: string) {
  return dateFormat.format(new Date(date + "T00:00:00Z"));
}

async function getCartilla(token: string): Promise<Cartilla> {
  const response = await fetch("/api/cartilla", { cache: "no-store", headers: { Authorization: "Bearer " + token } });
  if (response.status === 403) throw new Error("Tu cuenta aún no tiene acceso a esta cartilla.");
  if (!response.ok) throw new Error("No se pudo cargar la cartilla.");
  return response.json();
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="modal-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="modal-heading">
        <h2 id="modal-title">{title}</h2>
        <button className="icon-button" type="button" aria-label="Cerrar" onClick={onClose}><X size={21}/></button>
      </div>
      {children}
    </dialog>
  );
}

const statusLabels = { current: "Vigente", soon: "Por vencer", expired: "Vencida" } as const;

function ValidityBadge({ record, today }: { record: Application; today: string }) {
  if (record.date > today || !record.nextDate) {
    return <span className="validity-info"><span className="missing">{record.date > today ? "Aplicación futura" : "Sin vigencia registrada"}</span></span>;
  }
  const status = expiryStatus(record.nextDate, today);

  return (
    <span className="validity-info">
      <span className={`validity-badge ${status}`}>{statusLabels[status]}</span>
      <span className="validity-date">{status === "expired" ? "Venció el" : "Vence el"} <time dateTime={record.nextDate}>{formattedDate(record.nextDate)}</time></span>
    </span>
  );
}

function ApplicationEntry({ record, today }: { record: Application; today: string }) {
  return (
    <div className="entry">
      <strong>{record.name}</strong>
      <time dateTime={record.date}>{formattedDate(record.date)}</time>
      <ValidityBadge record={record} today={today}/>
    </div>
  );
}

type ApplicationDraft = { kind: string; name: string; date: string };

function ApplicationFields({ record, children }: { record?: Application; children?: (draft: ApplicationDraft) => ReactNode }) {
  const [kind, setKind] = useState(record?.kind ?? "vaccine");
  const [name, setName] = useState(record?.name ?? "");
  const [date, setDate] = useState(record?.date ?? "");
  const legacyExpiry = record?.validity ? null : record?.nextDate;
  const [validity, setValidity] = useState<ValidityPeriod | "legacy" | "">(record?.validity ?? (legacyExpiry ? "legacy" : ""));
  const expiry = validity === "legacy" ? legacyExpiry : validity ? calculateExpiry(date, validity) : null;
  return (
    <>
      <label>Tipo <select name="kind" value={kind} onChange={event => setKind(event.target.value)}><option value="vaccine">Vacuna</option><option value="dewormer">Desparasitación</option></select></label>
      <div className="application-name">
        <label>{kind === "vaccine" ? "Nombre de la vacuna" : "Nombre del desparasitante"} <input name="name" required maxLength={100} value={name} onChange={event => setName(event.target.value)}/></label>
        {kind === "vaccine" && <div className="vaccine-choices" aria-label="Vacunas frecuentes">
          {vaccines.map(vaccine => <button type="button" className="secondary" key={vaccine} onClick={() => setName(vaccine)} aria-pressed={name === vaccine}>{vaccine}</button>)}
        </div>}
      </div>
      <label>Fecha de aplicación <input name="date" type="date" required value={date} onChange={event => setDate(event.target.value)}/></label>
      <label>
        <span>Vigencia <span className="optional">· Opcional</span></span>
        <select name="validity" value={validity} onChange={event => setValidity(event.target.value as typeof validity)}>
          <option value="">Sin vigencia registrada</option>
          {legacyExpiry && <option value="legacy">Conservar vencimiento registrado</option>}
          <optgroup label="Meses">
            {validityPeriods.filter(period => period.endsWith("m")).map(period => <option key={period} value={period}>{validityLabel(period)}</option>)}
          </optgroup>
          <optgroup label="Años">
            {validityPeriods.filter(period => period.endsWith("y")).map(period => <option key={period} value={period}>{validityLabel(period)}</option>)}
          </optgroup>
        </select>
        {expiry && <span className="optional">Vencimiento <time dateTime={expiry}>{formattedDate(expiry)}</time></span>}
      </label>
      {children?.({ kind, name, date })}
    </>
  );
}

function alreadyRegistered(dog: Dog, { kind, name, date }: ApplicationDraft) {
  const key = searchKey(name);
  return Boolean(key && date) && dog.applications.some(item => item.kind === kind && item.date === date && searchKey(item.name) === key);
}

function DogPicker({ dogs, draft, selected, onChange }: {
  dogs: Dog[]; draft: ApplicationDraft; selected: Set<string>; onChange: (next: Set<string>) => void;
}) {
  const [query, setQuery] = useState("");
  const [size, setSize] = useState("");
  const visible = dogs.filter(dog => (!size || dog.size === size) && searchKey(dog.name).includes(searchKey(query)));
  const available = visible.filter(dog => !alreadyRegistered(dog, draft));
  const count = dogs.filter(dog => selected.has(dog.id) && !alreadyRegistered(dog, draft)).length;
  function toggle(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id); else next.delete(id);
    onChange(next);
  }
  function setVisible(checked: boolean) {
    const next = new Set(selected);
    for (const dog of available) if (checked) next.add(dog.id); else next.delete(dog.id);
    onChange(next);
  }
  return (
    <fieldset className="dog-picker">
      <legend>Perritos <span className="optional">· {count} {count === 1 ? "seleccionado" : "seleccionados"}</span></legend>
      <div className="picker-tools">
        <label className="search"><Search size={17}/><span className="sr-only">Buscar perrito</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar por nombre"/></label>
        <label className="select-wrap"><span className="sr-only">Filtrar por tamaño</span><select value={size} onChange={event => setSize(event.target.value)}><option value="">Todos los tamaños</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
      </div>
      <div className="picker-bulk">
        <button type="button" className="text-button" disabled={!available.length} onClick={() => setVisible(true)}>{visible.length === dogs.length ? "Marcar todos" : available.length === 1 ? "Marcar 1 visible" : `Marcar ${available.length} visibles`}</button>
        <button type="button" className="text-button" disabled={!available.some(dog => selected.has(dog.id))} onClick={() => setVisible(false)}>Desmarcar</button>
      </div>
      {visible.length ? (
        <ul className="picker-list">
          {visible.map(dog => {
            const done = alreadyRegistered(dog, draft);
            return (
              <li key={dog.id}>
                <label className={done ? "done" : undefined}>
                  <input type="checkbox" checked={!done && selected.has(dog.id)} disabled={done} onChange={event => toggle(dog.id, event.target.checked)}/>
                  <span className="picker-name">{dog.name}</span>
                  <span className="optional">{done ? "Ya registrada" : dog.size}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : <p className="missing">No hay perritos que coincidan.</p>}
    </fieldset>
  );
}

export default function Dashboard({ account }: { account: ReactNode }) {
  const { getToken } = useAuth();
  async function sessionToken() {
    const token = await getToken();
    if (!token) throw new Error("Inicia sesión otra vez.");
    return token;
  }
  const [data, setData] = useState<Cartilla | null>(null);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"registry" | "pending" | "access">("registry");
  const [size, setSize] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const mutationId = useRef<string | null>(null);
  const entryIds = useRef(new Map<string, string>());
  const [selectedDogs, setSelectedDogs] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function refresh() {
    try {
      setLoadError("");
      setData(await getCartilla(await sessionToken()));
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "No se pudo cargar la cartilla.");
    }
  }
  useEffect(() => { void refresh(); }, []);
  // Instalada como app no hay botón de recargar: al volver a primer plano se actualiza la cartilla.
  useEffect(() => {
    let hiddenAt = 0;
    function onVisibility() {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 30_000) void refresh();
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  function open(next: Editor | null) {
    setEditor(next);
    mutationId.current = null;
    entryIds.current = new Map();
    setSelectedDogs(new Set(next?.type === "application" && !next.record ? [next.dog.id] : []));
    setError("");
    setConfirmRemove(false);
  }

  async function mutate(payload: object, message: string) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/cartilla", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + await sessionToken() },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        const message = failure && typeof failure === "object" && "error" in failure ? failure.error : null;
        setError(typeof message === "string" ? message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
        return;
      }
      open(null);
      setNotice(message);
      await refresh();
    } catch {
      setError("No se pudo confirmar el cambio. Revisa la cartilla antes de volver a intentarlo.");
    } finally {
      setSaving(false);
    }
  }

  function saveDog(event: FormEvent<HTMLFormElement>, dog?: Dog) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutationId.current ??= crypto.randomUUID();
    void mutate({ action: dog ? "editDog" : "addDog", id: dog?.id ?? mutationId.current, name: form.get("name"), size: form.get("size") },
      dog ? "Ficha actualizada." : "Perrito agregado.");
  }

  function saveApplication(event: FormEvent<HTMLFormElement>, record?: Application) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const validity = form.get("validity");
    const fields = {
      kind: form.get("kind"), name: form.get("name"), date: form.get("date"),
      validity: validity === "legacy" ? null : validity || null,
      nextDate: validity === "legacy" ? record?.nextDate : null,
    };
    if (record) {
      void mutate({ action: "editApplication", id: record.id, ...fields }, "Aplicación guardada.");
      return;
    }
    const draft = { kind: String(fields.kind), name: String(fields.name), date: String(fields.date) };
    const targets = dogs.filter(dog => selectedDogs.has(dog.id) && !alreadyRegistered(dog, draft));
    if (!targets.length) {
      setError("Selecciona al menos un perrito que aún no tenga esta aplicación.");
      return;
    }
    // Los IDs se conservan entre reintentos para que el servidor no duplique registros.
    const entries = targets.map(dog => {
      if (!entryIds.current.has(dog.id)) entryIds.current.set(dog.id, crypto.randomUUID());
      return { id: entryIds.current.get(dog.id)!, dogId: dog.id };
    });
    void mutate({ action: "addApplications", entries, ...fields },
      entries.length === 1 ? "Aplicación guardada." : `Aplicación guardada para ${entries.length} perritos.`);
  }

  const dogs = data?.dogs ?? [];
  const today = todayInMexico();
  const showPending = data?.canEdit && view === "pending";
  const showAccess = data?.canEdit && view === "access";
  const visible = dogs.filter((dog) => (!size || dog.size === size) && searchKey(dog.name).includes(searchKey(query)));
  const metrics = [
    { label: "Perritos registrados", value: dogs.length, icon: DogIcon, color: "green" },
    { label: "Con vacunas registradas", value: dogs.filter(dog => dog.applications.some(item => item.kind === "vaccine")).length, icon: Syringe, color: "purple" },
    { label: "Con desparasitación registrada", value: dogs.filter(dog => dog.applications.some(item => item.kind === "dewormer")).length, icon: Shield, color: "yellow" },
  ];

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <span className="brand"><span className="brand-mark"><PawPrint size={21}/></span> Cartilla</span>
          <div className="account">{data && <span className="role"><Shield size={15}/>{data.canEdit ? "Propietario" : "Solo lectura"}</span>}{account}</div>
        </div>
      </header>
      <main className="shell">
        <section className="hero" aria-labelledby="main-title">
          <div className="hero-art" aria-hidden="true"><div className="hero-orbit"/><PawPrint strokeWidth={0.9}/><span className="sparkle sparkle-one">✦</span><span className="sparkle sparkle-two">✧</span></div>
          <div className="hero-content">
            <h1 id="main-title">Salud del refugio</h1>
            <p>Vacunas y desparasitaciones de todos tus perritos en una sola vista.</p>
          </div>
        </section>

        {data?.canEdit && <nav className="views" aria-label="Vistas de la cartilla">
          <button type="button" aria-pressed={view === "registry"} onClick={() => setView("registry")}><PawPrint size={18}/> Cartilla</button>
          <button type="button" aria-pressed={view === "pending"} onClick={() => setView("pending")}><ClipboardList size={18}/> Pendientes</button>
          <button type="button" aria-pressed={view === "access"} onClick={() => setView("access")}><Users size={18}/> Accesos</button>
        </nav>}

        <div aria-live="polite" role="status" className={notice ? "notice" : "sr-only"}>{notice}</div>
        {loadError && <div className="state" role="alert"><p>{loadError}</p><button className="secondary" onClick={refresh}>Reintentar</button></div>}
        {showAccess ? <AccessPanel sessionToken={sessionToken}/> : showPending ? <PendingCare dogs={dogs} today={today} onRegister={dog => open({ type: "application", dog })}/> : <>
          <section className="metrics" aria-label="Resumen del refugio">
            {metrics.map(({ label, value, icon: Icon, color }) => (
              <div className="metric" key={label}>
                <span className={"metric-icon " + color}><Icon size={23}/></span>
                <div><strong>{data ? value : "—"}</strong><span>{label}</span></div>
              </div>
            ))}
          </section>

          <section className="registry" aria-labelledby="registry-title">
            <div className="registry-header">
              <h2 id="registry-title">Perritos del refugio</h2>
              {data?.canEdit && <div className="registry-actions">
                {dogs.length > 1 && <button className="secondary" onClick={() => open({ type: "group" })}><ListChecks size={19}/> Registro en grupo</button>}
                <button className="primary" onClick={() => open({ type: "dog" })}><Plus size={19}/> Agregar perrito</button>
              </div>}
            </div>
            {!loadError && !data && <div className="state" role="status">Cargando cartilla…</div>}
            {data && dogs.length > 0 && (
              <>
                <div className="filters">
                  <label className="search"><Search size={19}/><span className="sr-only">Buscar por nombre</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar por nombre"/></label>
                  <label className="select-wrap"><span className="sr-only">Filtrar por tamaño</span><select value={size} onChange={event => setSize(event.target.value)}><option value="">Todos los tamaños</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
                </div>
                {visible.length === 0 ? <div className="state">No hay perritos que coincidan con la búsqueda.</div> : (
                  <div className="dog-list">
                    {visible.map(dog => {
                      const dewormer = dog.applications.find(item => item.kind === "dewormer");
                      const vaccines = [...new Map(dog.applications.filter(item => item.kind === "vaccine").reverse().map(item => [searchKey(item.name), item])).values()]
                        .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, "es-MX"));
                      return (
                        <article className="dog-row" key={dog.id} aria-label={dog.name}>
                          <div className="dog-profile"><span className="dog-avatar"><PawPrint size={23}/></span><div><h3>{dog.name}</h3><span>{dog.size}</span></div></div>
                          <div className="cell"><span className="cell-label"><Shield size={15}/> Última desparasitación</span>
                            {dewormer ? <ApplicationEntry record={dewormer} today={today}/> : <span className="missing">Sin registro</span>}
                          </div>
                          <div className="cell"><span className="cell-label"><Syringe size={15}/> Vacunas registradas</span>
                            {vaccines.length ? vaccines.map(item => <ApplicationEntry key={item.id} record={item} today={today}/>) : <span className="missing">Sin registro</span>}
                          </div>
                          <div className="row-actions">
                            {data.canEdit && <button className="secondary" onClick={() => open({ type: "application", dog })}><Plus size={17}/> Registrar aplicación</button>}
                            <button className="text-button" onClick={() => open({ type: "history", dog })}>Ver historial</button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
            {data && dogs.length === 0 && (
              <div className="state empty">
                <span className="empty-icon"><ClipboardList size={27}/></span>
                <h3>Aún no hay perritos registrados</h3>
                {data.canEdit && <p>Agrega el primer perrito para empezar a registrar sus aplicaciones.</p>}
              </div>
            )}
          </section>
        </>}
      </main>
      {editor?.type === "dog" && (
        <Modal title={editor.dog ? "Editar ficha" : "Agregar perrito"} onClose={() => !saving && open(null)}>
          <form onSubmit={event => saveDog(event, editor.dog)}>
            <label>Nombre <input name="name" required maxLength={100} defaultValue={editor.dog?.name} placeholder="Nombre del perrito"/></label>
            <label>Tamaño <select name="size" required defaultValue={editor.dog?.size ?? ""}><option value="" disabled>Selecciona su tamaño</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary" disabled={saving} onClick={() => open(null)}>Cancelar</button><button className="primary" disabled={saving}>{saving ? "Guardando…" : "Guardar ficha"}</button></div>
          </form>
        </Modal>
      )}
      {(editor?.type === "application" || editor?.type === "group") && (
        <Modal title={editor.type === "group" ? "Registro en grupo" : editor.record ? "Editar aplicación" : "Registrar aplicación"} onClose={() => !saving && open(null)}>
          <p className="modal-note">{editor.type === "group" ? "Registra la misma aplicación en varios perritos a la vez." : editor.dog.name}</p>
          <form onSubmit={event => saveApplication(event, editor.type === "application" ? editor.record : undefined)}>
            <ApplicationFields record={editor.type === "application" ? editor.record : undefined}>
              {draft => editor.type === "group" ? <DogPicker dogs={dogs} draft={draft} selected={selectedDogs} onChange={setSelectedDogs}/> : !editor.record && dogs.length > 1 && (
                <details className="more-dogs">
                  <summary>Aplicar también a otros perritos{selectedDogs.size > 1 && <span className="optional"> · {selectedDogs.size - 1} más</span>}</summary>
                  <DogPicker dogs={[editor.dog, ...dogs.filter(dog => dog.id !== editor.dog.id)]} draft={draft} selected={selectedDogs} onChange={setSelectedDogs}/>
                </details>
              )}
            </ApplicationFields>
            {error && <p className="error" role="alert">{error}</p>}
            {confirmRemove ? <div className="confirm"><p>¿Eliminar esta aplicación del historial?</p><div className="modal-actions"><button type="button" className="secondary" disabled={saving} onClick={() => setConfirmRemove(false)}>Volver</button><button type="button" className="danger" disabled={saving} onClick={() => editor.type === "application" && mutate({ action: "removeApplication", id: editor.record?.id }, "Aplicación eliminada.")}>Eliminar aplicación</button></div></div> : (
              <div className="modal-actions">
                {editor.type === "application" && editor.record && <button type="button" className="text-button remove" aria-label="Eliminar aplicación" disabled={saving} onClick={() => setConfirmRemove(true)}><Trash2 size={19}/></button>}
                <button type="button" className="secondary" disabled={saving} onClick={() => open(null)}>Cancelar</button>
                <button className="primary" disabled={saving}>{saving ? "Guardando…" : "Guardar aplicación"}</button>
              </div>
            )}
          </form>
        </Modal>
      )}
      {editor?.type === "history" && (
        <Modal title={"Historial de " + editor.dog.name} onClose={() => open(null)}>
          <p className="modal-note">{editor.dog.size}</p>
          {editor.dog.applications.length ? (
            <ul className="history">
              {editor.dog.applications.map(record => (
                <li key={record.id}><span className={"metric-icon " + (record.kind === "vaccine" ? "purple" : "yellow")}>
                  {record.kind === "vaccine" ? <Syringe size={18}/> : <Shield size={18}/>}
                </span><div><span>{record.kind === "vaccine" ? "Vacuna" : "Desparasitación"}</span><strong>{record.name}</strong><time dateTime={record.date}>{formattedDate(record.date)}</time><ValidityBadge record={record} today={today}/></div>
                {data?.canEdit && <button className="icon-button" aria-label={"Editar " + record.name + " del " + formattedDate(record.date)} onClick={() => open({ type: "application", dog: editor.dog, record })}><Pencil size={17}/></button>}</li>
              ))}
            </ul>
          ) : <p className="missing">Sin aplicaciones registradas.</p>}
          {data?.canEdit && <div className="modal-actions history-actions"><button className="secondary" onClick={() => open({ type: "dog", dog: editor.dog })}><Pencil size={16}/> Editar ficha</button><button className="primary" onClick={() => open({ type: "application", dog: editor.dog })}><Plus size={18}/> Registrar aplicación</button></div>}
        </Modal>
      )}
    </>
  );
}
