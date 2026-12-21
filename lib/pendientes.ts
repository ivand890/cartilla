import { expiryStatus } from "./vigencia";
import { searchKey, sizes, type Application, type Dog } from "./cartilla";

export const vaccines = ["Rabia", "Bordetella", "Quíntuple"] as const;
type Vaccine = (typeof vaccines)[number];

const vaccineAliases: Record<Vaccine, RegExp> = {
  Rabia: /\b(rabia|anti[\s-]?r{1,2}abica)\b/,
  Bordetella: /\bbordetella\b/,
  Quíntuple: /\bquintuple\b/,
};

function vaccineType(name: string) {
  const normalized = searchKey(name);
  const matches = vaccines.filter(vaccine => vaccineAliases[vaccine].test(normalized));
  return matches.length === 1 ? matches[0] : undefined;
}

// Lo último de cada tipo, que es lo que cuenta para la vigencia. Los nombres
// equivalentes, como Rabia y Antirrábica, se tratan como la misma vacuna.
export function latestApplications(dog: Dog) {
  const vaccinesByName = new Map<string, Application>();
  let dewormer: Application | undefined;
  for (const record of dog.applications) {
    if (record.kind === "dewormer") dewormer = newest(dewormer, record);
    if (record.kind !== "vaccine") continue;
    const key = searchKey(vaccineType(record.name) ?? record.name);
    vaccinesByName.set(key, newest(vaccinesByName.get(key), record));
  }
  return {
    dewormer,
    vaccines: [...vaccinesByName.values()].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, "es-MX")),
  };
}

export type ExpiryFilter = "expired" | "soon";

export function hasExpiry(dog: Dog, status: ExpiryFilter, today: string) {
  const { dewormer, vaccines } = latestApplications(dog);
  return [dewormer, ...vaccines].some(record => record && record.date <= today && record.nextDate && expiryStatus(record.nextDate, today) === status);
}

function newest(previous: Application | undefined, candidate: Application) {
  if (!previous || candidate.date > previous.date) return candidate;
  if (candidate.date === previous.date && (candidate.nextDate ?? "") > (previous.nextDate ?? "")) return candidate;
  return previous;
}

function needsCare(record: Application | undefined, today: string) {
  return !record || Boolean(record.nextDate && expiryStatus(record.nextDate, today) === "expired");
}

export type PendingCareSummary = ReturnType<typeof getPendingCare>;

export function getPendingCare(dogs: Dog[], today: string) {
  const entries = dogs.map(dog => {
    let lastDewormer: Application | undefined;
    const lastVaccines = new Map<Vaccine, Application>();

    for (const record of dog.applications) {
      if (record.date > today) continue;
      if (record.kind === "dewormer") lastDewormer = newest(lastDewormer, record);
      if (record.kind !== "vaccine") continue;
      const type = vaccineType(record.name);
      if (type) lastVaccines.set(type, newest(lastVaccines.get(type), record));
    }

    return {
      dog,
      dewormer: needsCare(lastDewormer, today),
      vaccines: vaccines.filter(vaccine => needsCare(lastVaccines.get(vaccine), today)),
    };
  }).filter(entry => entry.dewormer || entry.vaccines.length > 0);

  const dewormers = entries.filter(entry => entry.dewormer);
  const dewormersBySize = sizes.map(size => ({
    label: size,
    count: dewormers.filter(entry => entry.dog.size === size).length,
  }));
  const vaccinesByType = vaccines.map(vaccine => {
    const pending = entries.filter(entry => entry.vaccines.includes(vaccine));
    return {
      label: vaccine,
      count: pending.length,
      bySize: sizes.map(size => pending.filter(entry => entry.dog.size === size).length),
    };
  });

  return {
    entries,
    dewormers: dewormers.length,
    dewormersBySize,
    vaccineDogs: entries.filter(entry => entry.vaccines.length > 0).length,
    vaccineDoses: vaccinesByType.reduce((total, item) => total + item.count, 0),
    vaccinesByType,
  };
}
