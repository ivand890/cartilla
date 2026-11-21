export const sizes = ["Pequeño", "Mediano", "Grande"] as const;

export type Application = {
  id: string;
  dogId: string;
  kind: string;
  name: string;
  date: string;
};

export type Dog = {
  id: string;
  name: string;
  size: string;
  applications: Application[];
};

export type Cartilla = { dogs: Dog[]; canEdit: boolean };
