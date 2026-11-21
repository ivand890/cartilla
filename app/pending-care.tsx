"use client";

import { Check, PawPrint, Plus, Shield, Syringe } from "lucide-react";
import { sizes, type Dog } from "../lib/cartilla";
import { getPendingCare, todayInMexico } from "../lib/pendientes";

export default function PendingCare({ dogs, onRegister }: { dogs: Dog[]; onRegister: (dog: Dog) => void }) {
  const summary = getPendingCare(dogs, todayInMexico());

  return (
    <section className="registry pending-care" aria-labelledby="pending-title">
      <div className="pending-heading">
        <h2 id="pending-title">Pendientes del refugio</h2>
        <p>Se cuenta una aplicación pendiente si falta su registro o si ya llegó la próxima fecha que anotaste.</p>
      </div>

      <div className="pending-totals">
        <section className="pending-card" aria-labelledby="dewormers-title">
          <div className="pending-card-heading">
            <span className="metric-icon yellow"><Shield size={21}/></span>
            <div>
              <h3 id="dewormers-title">Desparasitación</h3>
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
              <h3 id="vaccines-title">Vacunas</h3>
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

      <h3 className="pending-list-title">Perritos con pendientes <span>{summary.entries.length}</span></h3>
      {summary.entries.length ? (
        <div className="dog-list">
          {summary.entries.map(({ dog, dewormer, vaccines }) => (
            <article className="dog-row pending-row" key={dog.id} aria-label={dog.name}>
              <div className="dog-profile"><span className="dog-avatar"><PawPrint size={21}/></span><div><h3>{dog.name}</h3><span>{dog.size}</span></div></div>
              <div className="cell">
                <span className="cell-label"><Shield size={15}/> Desparasitación</span>
                {dewormer ? <span className="pending-tag yellow">Pendiente</span> : <span className="missing">Al día según cartilla</span>}
              </div>
              <div className="cell">
                <span className="cell-label"><Syringe size={15}/> Vacunas pendientes</span>
                {vaccines.length ? <ul className="pending-tags">{vaccines.map(vaccine => <li className="pending-tag purple" key={vaccine}>{vaccine}</li>)}</ul> : <span className="missing">Al día según cartilla</span>}
              </div>
              <div className="row-actions"><button className="secondary" onClick={() => onRegister(dog)}><Plus size={17}/> Registrar aplicación</button></div>
            </article>
          ))}
        </div>
      ) : (
        <div className="state"><span className="empty-icon"><Check size={24}/></span>
          <p>{dogs.length ? "No hay aplicaciones pendientes según la cartilla." : "Agrega perritos a la cartilla para ver sus pendientes."}</p>
        </div>
      )}
    </section>
  );
}
