import { Search, Shield, Syringe } from "lucide-react";
import { useState, type ReactNode } from "react";
import { searchKey, sizes, type Application, type Dog } from "../lib/cartilla";
import { vaccines } from "../lib/pendientes";
import { calculateExpiry, validityLabel, validityPeriods, type ValidityPeriod } from "../lib/vigencia";
import { formattedDate } from "./ui";

export type ApplicationDraft = { kind: string; name: string; date: string };
export type ApplicationPreset = Pick<ApplicationDraft, "kind" | "name">;

function previousDay(date: string) {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

// Los desparasitantes que más se han usado, para no escribir el mismo nombre de varias formas.
function frequentDewormers(dogs: Dog[]) {
  const names = new Map<string, { name: string; count: number }>();
  for (const record of dogs.flatMap(dog => dog.applications)) {
    if (record.kind !== "dewormer") continue;
    const key = searchKey(record.name);
    names.set(key, { name: names.get(key)?.name ?? record.name, count: (names.get(key)?.count ?? 0) + 1 });
  }
  return [...names.values()].sort((a, b) => b.count - a.count).slice(0, 4).map(item => item.name);
}

export function ApplicationFields({ dogs, record, preset, today, children }: {
  dogs: Dog[]; record?: Application; preset?: ApplicationPreset; today: string; children: (draft: ApplicationDraft) => ReactNode;
}) {
  const [kind, setKind] = useState(record?.kind ?? preset?.kind ?? "vaccine");
  const [name, setName] = useState(record?.name ?? preset?.name ?? "");
  const [date, setDate] = useState(record?.date ?? "");
  const legacyExpiry = record?.validity ? null : record?.nextDate;
  const [validity, setValidity] = useState<ValidityPeriod | "legacy" | "">(record?.validity ?? (legacyExpiry ? "legacy" : ""));
  const expiry = validity === "legacy" ? legacyExpiry : validity ? calculateExpiry(date, validity) : null;
  const suggestions: readonly string[] = kind === "vaccine" ? vaccines : frequentDewormers(dogs);
  const days = [{ label: "Hoy", value: today }, { label: "Ayer", value: previousDay(today) }];

  function changeKind(next: string) {
    // Una sugerencia del otro tipo no sirve para este; lo escrito a mano se conserva.
    if (suggestions.includes(name)) setName("");
    setKind(next);
  }

  return (
    <>
      <fieldset className="segmented">
        <legend>Tipo</legend>
        <label><input type="radio" name="kind" value="vaccine" checked={kind === "vaccine"} onChange={() => changeKind("vaccine")}/><span><Syringe size={17}/> Vacuna</span></label>
        <label><input type="radio" name="kind" value="dewormer" checked={kind === "dewormer"} onChange={() => changeKind("dewormer")}/><span><Shield size={17}/> Desparasitación</span></label>
      </fieldset>
      <div>
        <label>{kind === "vaccine" ? "Nombre de la vacuna" : "Nombre del desparasitante"} <input name="name" required maxLength={100} autoComplete="off" value={name} onChange={event => setName(event.target.value)}/></label>
        {suggestions.length > 0 && <div className="choices" role="group" aria-label={kind === "vaccine" ? "Vacunas frecuentes" : "Desparasitantes frecuentes"}>
          {suggestions.map(suggestion => <button type="button" key={suggestion} onClick={() => setName(suggestion)} aria-pressed={name === suggestion}>{suggestion}</button>)}
        </div>}
      </div>
      <div>
        <label>Fecha de aplicación <input name="date" type="date" required value={date} onChange={event => setDate(event.target.value)}/></label>
        <div className="choices" role="group" aria-label="Fechas rápidas">
          {days.map(day => <button type="button" key={day.label} onClick={() => setDate(day.value)} aria-pressed={date === day.value}>{day.label}</button>)}
        </div>
        <p className="hint" role="status">{date > today && "Esta fecha aún no llega. Se guardará como aplicación futura."}</p>
      </div>
      <div>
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
        </label>
        <p className="hint" role="status">{expiry && <>Vence el <time dateTime={expiry}>{formattedDate(expiry)}</time></>}</p>
      </div>
      {children({ kind, name, date })}
    </>
  );
}

export function alreadyRegistered(dog: Dog, { kind, name, date }: ApplicationDraft) {
  const key = searchKey(name);
  return Boolean(key && date) && dog.applications.some(item => item.kind === kind && item.date === date && searchKey(item.name) === key);
}

export function DogPicker({ dogs, draft, selected, onChange }: {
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
        {/* Enter en la búsqueda no debe guardar el formulario. */}
        <label className="search"><Search size={17}/><span className="sr-only">Buscar perrito</span><input type="search" enterKeyHint="search" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} placeholder="Buscar perrito"/></label>
        <label className="select-wrap"><span className="sr-only">Filtrar por tamaño</span><select value={size} onChange={event => setSize(event.target.value)}><option value="">Tamaño: todos</option>{sizes.map(value => <option key={value}>{value}</option>)}</select></label>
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
