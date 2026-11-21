import type { ValidityPeriod } from "./vigencia";

export const sizes = ["Extra chico", "Pequeño", "Mediano", "Grande", "Extra grande"] as const;

export type Application = {
  id: string;
  dogId: string;
  kind: string;
  name: string;
  date: string;
  nextDate?: string | null;
  validity?: ValidityPeriod | null;
};

export type Dog = {
  id: string;
  name: string;
  size: string;
  applications: Application[];
};

export type Cartilla = { dogs: Dog[]; canEdit: boolean };

export function searchKey(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
}
