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
  photoId: string | null;
  applications: Application[];
};

// Foto lista para guardarse: JPEG en base64, sin el prefijo data:.
export type NewPhoto = { id: string; image: string; thumb: string };

// Límites en caracteres de base64, un tercio más que el archivo.
export const photoLimits = { image: 1_500_000, thumb: 100_000 };

export type Cartilla = { dogs: Dog[]; canEdit: boolean };

export function searchKey(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
}
