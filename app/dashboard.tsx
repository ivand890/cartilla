import { useAuth } from "@clerk/react";
import { ClipboardList, Clock, Dog as DogIcon, ListChecks, PawPrint, Pencil, Plus, Search, Shield, Syringe, Trash2, TriangleAlert, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { searchKey, sizes, type Application, type Cartilla, type Dog } from "../lib/cartilla";
import { getPendingCare, hasExpiry, latestApplications, type ExpiryFilter } from "../lib/pendientes";
import { expiryWarningDays, todayInMexico } from "../lib/vigencia";
import AccessPanel from "./access";
import { alreadyRegistered, ApplicationFields, DogPicker, type ApplicationPreset } from "./application-form";
import PendingCare from "./pending-care";
import { DogProfile, formattedDate, ListSkeleton, Modal, Toast, ValidityBadge } from "./ui";

// fromHistory indica que al cerrar o guardar se regresa al historial del perrito.
type Editor =
  | { type: "dog"; dog?: Dog; fromHistory?: boolean }
  | { type: "application"; dog: Dog; record?: Application; preset?: ApplicationPreset; fromHistory?: boolean }
  | { type: "group" }
  | { type: "history"; dogId: string };

const views = [
  { id: "cartilla", label: "Cartilla", icon: PawPrint },
  { id: "pendientes", label: "Pendientes", icon: ClipboardList },
  { id: "accesos", label: "Accesos", icon: Users },
] as const;
type View = (typeof views)[number]["id"];

function currentView(): View {
  return views.find(view => view.id === location.hash.slice(1))?.id ?? "cartilla";
}

// La vista vive en la dirección: el botón Atrás del teléfono regresa a la anterior y recargar no la pierde.
function useView() {
  const [view, setView] = useState(currentView);
  useEffect(() => {
    function onHashChange() {
      setView(currentView());
      scrollTo(0, 0);
    }
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);
  return view;
}

async function getCartilla(token: string): Promise<Cartilla> {
  const response = await fetch("/api/cartilla", { cache: "no-store", headers: { Authorization: "Bearer " + token } });
  if (response.status === 403) throw new Error("Tu cuenta aún no tiene acceso a esta cartilla.");
  if (!response.ok) throw new Error("No se pudo cargar la cartilla.");
  return response.json();
}

function ApplicationEntry({ record, today }: { record: Application; today: string }) {
  return (
    <div className="entry">
      <span className="entry-name"><strong>{record.name}</strong> <time dateTime={record.date}>{formattedDate(record.date)}</time></span>
      <ValidityBadge record={record} today={today}/>
    </div>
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
  const requestedView = useView();
  const [size, setSize] = useState("");
  const [expiry, setExpiry] = useState<ExpiryFilter | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const mutationId = useRef<string | null>(null);
  const entryIds = useRef(new Map<string, string>());
  const [selectedDogs, setSelectedDogs] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const trigger = useRef<Element | null>(null);

  async function refresh() {
    try {
      setLoadError("");
      setData(await getCartilla(await sessionToken()));
      return true;
    } catch (cause) {
      // fetch lanza TypeError sin conexión, con un mensaje técnico en inglés.
      setLoadError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "No se pudo cargar la cartilla. Revisa tu conexión.");
      return false;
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

  // Al cerrar, el foco vuelve al botón que abrió el diálogo o al contenido si ese botón ya no existe.
  useEffect(() => {
    if (editor || !trigger.current) return;
    const target = trigger.current.isConnected ? trigger.current : mainRef.current;
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    trigger.current = null;
  }, [editor]);

  function open(next: Editor | null) {
    if (!editor && next) trigger.current = document.activeElement;
    if (next) setNotice("");
    setEditor(next);
    mutationId.current = null;
    entryIds.current = new Map();
    setSelectedDogs(new Set(next?.type === "application" && !next.record ? [next.dog.id] : []));
    setError("");
    setConfirmRemove(false);
  }

  function openHistory(dog: Dog) {
    open({ type: "history", dogId: dog.id });
  }

  function closeEditor() {
    if (saving) return;
    setNotice("");
    if (editor && "fromHistory" in editor && editor.fromHistory && editor.dog) openHistory(editor.dog);
    else open(null);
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
      if (editor && "fromHistory" in editor && editor.fromHistory && editor.dog && await refresh()) {
        openHistory(editor.dog);
        setNotice(message);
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
  const view = data?.canEdit ? requestedView : "cartilla";
  const pending = getPendingCare(dogs, today);
  const visible = dogs.filter(dog => (!size || dog.size === size) && (!expiry || hasExpiry(dog, expiry, today)) && searchKey(dog.name).includes(searchKey(query)));
  const filtering = Boolean(size || expiry || query.trim());
  const historyDog = editor?.type === "history" ? dogs.find(dog => dog.id === editor.dogId) : undefined;
  const metrics = [
    { label: "Perritos registrados", value: dogs.length, icon: DogIcon, color: "green", filter: null },
    { label: "Con algo vencido", value: dogs.filter(dog => hasExpiry(dog, "expired", today)).length, icon: TriangleAlert, color: "red", filter: "expired" },
    { label: `Vencen en ${expiryWarningDays} días`, value: dogs.filter(dog => hasExpiry(dog, "soon", today)).length, icon: Clock, color: "orange", filter: "soon" },
  ] as const;

  useEffect(() => {
    document.title = view === "cartilla" ? "Cartilla" : `${views.find(item => item.id === view)?.label} · Cartilla`;
  }, [view]);

  function clearFilters() {
    setQuery("");
    setSize("");
    setExpiry(null);
  }

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <span className="brand"><span className="brand-mark"><PawPrint size={21}/></span> Cartilla</span>
          {data?.canEdit && <nav className="views" aria-label="Vistas de la cartilla">
            {views.map(({ id, label, icon: Icon }) => (
              <a key={id} href={"#" + id} aria-current={view === id ? "page" : undefined}>
                <Icon size={19}/> <span>{label}</span>
                {id === "pendientes" && pending.entries.length > 0 && <span className="count">{pending.entries.length}<span className="sr-only"> perritos</span></span>}
              </a>
            ))}
          </nav>}
          <div className="account">{data && !data.canEdit && <span className="role">Solo lectura</span>}{account}</div>
        </div>
      </header>
      <main className={data?.canEdit ? "shell with-views" : "shell"} ref={mainRef} tabIndex={-1}>
        {loadError && <div className="state load-error" role="alert"><p>{loadError}</p><button className="secondary" onClick={refresh}>Reintentar</button></div>}
        {!data ? !loadError && <ListSkeleton label="Cargando cartilla…"/> : view === "accesos" ? <AccessPanel sessionToken={sessionToken} notify={setNotice}/> : view === "pendientes" ? <PendingCare summary={pending} hasDogs={dogs.length > 0} onRegister={(dog, preset) => open({ type: "application", dog, preset })}/> : <>
          <section className="hero" aria-labelledby="main-title">
            <PawPrint className="hero-art" aria-hidden="true" strokeWidth={1}/>
            <h1 id="main-title">Salud del refugio</h1>
            <p>Vacunas y desparasitaciones de todos tus perritos.</p>
          </section>

          {dogs.length > 0 && <div className="metrics" role="group" aria-label="Resumen del refugio. Elige uno para filtrar la lista">
            {metrics.map(({ label, value, icon: Icon, color, filter }) => (
              <button type="button" className="metric" key={label} aria-pressed={expiry === filter} onClick={() => setExpiry(filter)}>
                <span className={"metric-icon " + color}><Icon size={22}/></span>
                <span className="metric-text"><strong>{value}</strong> <span>{label}</span></span>
              </button>
            ))}
          </div>}

          <section className="registry" aria-labelledby="registry-title">
            <div className="registry-header">
              <h2 id="registry-title">Perritos del refugio</h2>
              {data.canEdit && dogs.length > 0 && <div className="registry-actions">
                {dogs.length > 1 && <button className="secondary" onClick={() => open({ type: "group" })}><ListChecks size={19}/> Registro en grupo</button>}
                <button className="primary" onClick={() => open({ type: "dog" })}><Plus size={19}/> Agregar perrito</button>
              </div>}
            </div>
            {dogs.length > 0 && (
              <>
                <div className="filters">
                  <label className="search"><Search size={19}/><span className="sr-only">Buscar por nombre</span><input type="search" enterKeyHint="search" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar perrito"/></label>
                  <label className="select-wrap"><span className="sr-only">Filtrar por tamaño</span><select value={size} onChange={event => setSize(event.target.value)}><option value="">Tamaño: todos</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
                  <p className="results" role="status">{filtering && `${visible.length} de ${dogs.length} perritos`}</p>
                  {filtering && visible.length > 0 && <button type="button" className="text-button" onClick={clearFilters}>Quitar filtros</button>}
                </div>
                {visible.length === 0 ? <div className="state"><p>No hay perritos que coincidan con los filtros.</p><button type="button" className="secondary" onClick={clearFilters}>Quitar filtros</button></div> : (
                  <div className="dog-list">
                    {visible.map(dog => {
                      const { dewormer, vaccines } = latestApplications(dog);
                      return (
                        <article className="dog-row" key={dog.id} aria-label={dog.name}>
                          <DogProfile name={dog.name} size={dog.size}/>
                          <div className="cell"><span className="cell-label"><Shield size={15}/> Última desparasitación</span>
                            {dewormer ? <ApplicationEntry record={dewormer} today={today}/> : <span className="missing">Sin registro</span>}
                          </div>
                          <div className="cell"><span className="cell-label"><Syringe size={15}/> Vacunas</span>
                            {vaccines.length ? vaccines.map(item => <ApplicationEntry key={item.id} record={item} today={today}/>) : <span className="missing">Sin registro</span>}
                          </div>
                          <div className="row-actions">
                            {data.canEdit && <button className="secondary" onClick={() => open({ type: "application", dog })}><Plus size={17}/> <span>Registrar aplicación<span className="sr-only"> de {dog.name}</span></span></button>}
                            <button className="text-button" onClick={() => openHistory(dog)}><span>Ver historial<span className="sr-only"> de {dog.name}</span></span></button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
            {dogs.length === 0 && (
              <div className="state empty">
                <span className="empty-icon"><ClipboardList size={27}/></span>
                <h3>Aún no hay perritos registrados</h3>
                {data.canEdit && <><p>Agrega el primero para empezar a registrar sus vacunas y desparasitaciones.</p>
                <button className="primary" onClick={() => open({ type: "dog" })}><Plus size={19}/> Agregar perrito</button></>}
              </div>
            )}
          </section>
        </>}
      </main>
      <Toast message={editor ? "" : notice} onDismiss={() => setNotice("")}/>
      {editor?.type === "dog" && (
        <Modal title={editor.dog ? "Editar ficha" : "Agregar perrito"} onClose={closeEditor}>
          <form onSubmit={event => saveDog(event, editor.dog)}>
            <label>Nombre <input name="name" required maxLength={100} autoComplete="off" autoCapitalize="words" data-autofocus defaultValue={editor.dog?.name}/></label>
            <label>Tamaño <select name="size" required defaultValue={editor.dog?.size ?? ""}><option value="" disabled>Selecciona su tamaño</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
            <div className="modal-footer">
              {error && <p className="error" role="alert">{error}</p>}
              <div className="modal-actions"><button type="button" className="secondary" disabled={saving} onClick={closeEditor}>Cancelar</button><button className="primary" disabled={saving}>{saving ? "Guardando…" : "Guardar ficha"}</button></div>
            </div>
          </form>
        </Modal>
      )}
      {(editor?.type === "application" || editor?.type === "group") && (
        <Modal title={editor.type === "group" ? "Registro en grupo" : editor.record ? "Editar aplicación" : "Registrar aplicación"}
          note={editor.type === "group" ? "Registra la misma aplicación en varios perritos a la vez." : editor.dog.name} onClose={closeEditor}>
          <form onSubmit={event => saveApplication(event, editor.type === "application" ? editor.record : undefined)}>
            <ApplicationFields dogs={dogs} today={today} record={editor.type === "application" ? editor.record : undefined} preset={editor.type === "application" ? editor.preset : undefined}>
              {draft => {
                const record = editor.type === "application" ? editor.record : undefined;
                const targets = dogs.filter(dog => selectedDogs.has(dog.id) && !alreadyRegistered(dog, draft)).length;
                return <>
                  {editor.type === "group" ? <DogPicker dogs={dogs} draft={draft} selected={selectedDogs} onChange={setSelectedDogs}/> : !record && dogs.length > 1 && (
                    <details className="more-dogs">
                      <summary>Aplicar también a otros perritos{selectedDogs.size > 1 && <span className="optional"> · {selectedDogs.size - 1} más</span>}</summary>
                      <DogPicker dogs={[editor.dog, ...dogs.filter(dog => dog.id !== editor.dog.id)]} draft={draft} selected={selectedDogs} onChange={setSelectedDogs}/>
                    </details>
                  )}
                  <div className="modal-footer">
                    {error && <p className="error" role="alert">{error}</p>}
                    {record && confirmRemove ? <>
                      <p className="confirm-question">¿Eliminar esta aplicación del historial? No se puede deshacer.</p>
                      <div className="modal-actions">
                        <button type="button" className="secondary" autoFocus disabled={saving} onClick={() => setConfirmRemove(false)}>Volver</button>
                        <button type="button" className="danger" disabled={saving} onClick={() => mutate({ action: "removeApplication", id: record.id }, "Aplicación eliminada.")}>{saving ? "Eliminando…" : "Eliminar aplicación"}</button>
                      </div>
                    </> : (
                      <div className="modal-actions">
                        {record && <button type="button" className="text-button remove" disabled={saving} onClick={() => setConfirmRemove(true)}><Trash2 size={18}/> Eliminar</button>}
                        <button type="button" className="secondary" disabled={saving} onClick={closeEditor}>Cancelar</button>
                        <button className="primary" disabled={saving}>{saving ? "Guardando…" : !record && targets > 1 ? `Guardar en ${targets} perritos` : "Guardar aplicación"}</button>
                      </div>
                    )}
                  </div>
                </>;
              }}
            </ApplicationFields>
          </form>
        </Modal>
      )}
      {historyDog && (
        <Modal title={"Historial de " + historyDog.name} note={historyDog.size} dismissOnBackdrop onClose={closeEditor}>
          <div className={notice ? "notice" : "sr-only"} role="status">{notice}</div>
          {historyDog.applications.length ? (
            <ul className="history">
              {historyDog.applications.map(record => (
                <li key={record.id}><span className={"metric-icon " + (record.kind === "vaccine" ? "purple" : "yellow")}>
                  {record.kind === "vaccine" ? <Syringe size={18}/> : <Shield size={18}/>}
                </span><div><strong>{record.name}</strong><span>{record.kind === "vaccine" ? "Vacuna" : "Desparasitación"} · <time dateTime={record.date}>{formattedDate(record.date)}</time></span><ValidityBadge record={record} today={today}/></div>
                {data?.canEdit && <button className="icon-button" aria-label={"Editar " + record.name + " del " + formattedDate(record.date)} onClick={() => open({ type: "application", dog: historyDog, record, fromHistory: true })}><Pencil size={17}/></button>}</li>
              ))}
            </ul>
          ) : <p className="missing">Sin aplicaciones registradas.</p>}
          {data?.canEdit && <div className="modal-footer"><div className="modal-actions"><button className="secondary" onClick={() => open({ type: "dog", dog: historyDog, fromHistory: true })}><Pencil size={16}/> Editar ficha</button><button className="primary" onClick={() => open({ type: "application", dog: historyDog, fromHistory: true })}><Plus size={18}/> Registrar aplicación</button></div></div>}
        </Modal>
      )}
    </>
  );
}
