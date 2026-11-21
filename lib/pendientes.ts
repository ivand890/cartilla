import { searchKey, sizes, type Application, type Dog } from "./cartilla";

export const vaccines = ["Rabia", "Bordetella", "Quíntuple"] as const;
type Vaccine = (typeof vaccines)[number];

const vaccineAliases: Record<Vaccine, RegExp> = {
  Rabia: /\b(rabia|anti[\s-]?r{1,2}abica)\b/,
  Bordetella: /\bbordetella\b/,
  Quíntuple: /\bquintuple\b/,
};

const mexicoDate = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit",
});

export function todayInMexico() {
  const parts = mexicoDate.formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}

function vaccineType(name: string) {
  const normalized = searchKey(name);
  const matches = vaccines.filter(vaccine => vaccineAliases[vaccine].test(normalized));
  return matches.length === 1 ? matches[0] : undefined;
}

function newest(previous: Application | undefined, candidate: Application) {
  if (!previous || candidate.date > previous.date) return candidate;
  if (candidate.date === previous.date && (candidate.nextDate ?? "") > (previous.nextDate ?? "")) return candidate;
  return previous;
}

function needsCare(record: Application | undefined, today: string) {
  return !record || Boolean(record.nextDate && record.nextDate <= today);
}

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
