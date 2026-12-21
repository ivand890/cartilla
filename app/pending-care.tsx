import { Check, Plus, Shield, Syringe } from "lucide-react";
import { sizes, type Dog } from "../lib/cartilla";
import type { PendingCareSummary } from "../lib/pendientes";
import type { ApplicationPreset } from "./application-form";
import { DogProfile } from "./ui";

export default function PendingCare({ summary, hasDogs, onRegister }: {
  summary: PendingCareSummary; hasDogs: boolean; onRegister: (dog: Dog, preset: ApplicationPreset) => void;
}) {
  return (
    <section className="registry pending-care" aria-labelledby="pending-title">
      <div className="pending-heading">
        <h1 id="pending-title">Pendientes del refugio</h1>
        <p>Una aplicación está pendiente si falta su registro o si ya venció.</p>
      </div>

      <div className="pending-totals">
        <section className="pending-card" aria-labelledby="dewormers-title">
          <div className="pending-card-heading">
            <span className="metric-icon yellow"><Shield size={21}/></span>
            <div>
              <h2 id="dewormers-title">Desparasitación</h2>
              <p><strong>{summary.dewormers}</strong> {summary.dewormers === 1 ? "perrito pendiente" : "perritos pendientes"}</p>
            </div>
          </div>
          <dl className="tally">
            {summary.dewormersBySize.map(({ label, count }) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
          </dl>
        </section>
        <section className="pending-card" aria-labelledby="vaccines-title">
          <div className="pending-card-heading">
            <span className="metric-icon purple"><Syringe size={21}/></span>
            <div>
              <h2 id="vaccines-title">Vacunas</h2>
              <p><strong>{summary.vaccineDoses}</strong> {summary.vaccineDoses === 1 ? "dosis pendiente" : "dosis pendientes"} para {summary.vaccineDogs} {summary.vaccineDogs === 1 ? "perrito" : "perritos"}</p>
            </div>
          </div>
          <dl className="tally">
            {summary.vaccinesByType.map(({ label, count }) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
          </dl>
          <details className="size-breakdown">
            <summary>Ver dosis por tamaño</summary>
            <table aria-label="Dosis de vacunas pendientes por tamaño">
              <thead><tr><th scope="col">Tamaño</th>{summary.vaccinesByType.map(({ label }) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>{sizes.map((size, index) => (
                <tr key={size}><th scope="row">{size}</th>{summary.vaccinesByType.map(({ label, bySize }) => <td key={label}>{bySize[index]}</td>)}</tr>
              ))}</tbody>
            </table>
          </details>
        </section>
      </div>

      <h2 className="pending-list-title">Perritos con pendientes <span className="count">{summary.entries.length}</span></h2>
      {summary.entries.length > 0 && <p className="pending-help">Toca un pendiente para registrarlo.</p>}
      {summary.entries.length ? (
        <div className="dog-list">
          {summary.entries.map(({ dog, dewormer, vaccines }) => (
            <article className="dog-row pending-row" key={dog.id} aria-label={dog.name}>
              <DogProfile name={dog.name} size={dog.size}/>
              <ul className="pending-tags" aria-label={"Pendientes de " + dog.name}>
                {dewormer && <li><button className="pending-tag yellow" onClick={() => onRegister(dog, { kind: "dewormer", name: "" })}><Plus size={16}/> Desparasitación</button></li>}
                {vaccines.map(vaccine => <li key={vaccine}><button className="pending-tag purple" onClick={() => onRegister(dog, { kind: "vaccine", name: vaccine })}><Plus size={16}/> {vaccine}</button></li>)}
              </ul>
            </article>
          ))}
        </div>
      ) : (
        <div className="state"><span className="empty-icon"><Check size={24}/></span>
          <p>{hasDogs ? "No hay aplicaciones pendientes según la cartilla." : "Agrega perritos a la cartilla para ver sus pendientes."}</p>
        </div>
      )}
    </section>
  );
}
