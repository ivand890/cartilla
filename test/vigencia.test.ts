import { describe, expect, it } from "vitest";
import type { Application, Dog } from "../lib/cartilla";
import { hasExpiry, latestApplications } from "../lib/pendientes";

const today = "2026-12-21";

function dog(...records: [kind: string, name: string, date: string, nextDate?: string][]): Dog {
  const applications: Application[] = records.map(([kind, name, date, nextDate], index) => ({ id: String(index), dogId: "d", kind, name, date, nextDate }));
  return { id: "d", name: "Canela", size: "Mediano", photoId: null, applications };
}

describe("latestApplications", () => {
  it("conserva la aplicación más reciente de cada vacuna, con nombres equivalentes", () => {
    const { vaccines, dewormer } = latestApplications(dog(
      ["vaccine", "Antirrábica", "2026-05-01", "2027-05-01"],
      ["vaccine", "Rabia", "2025-05-01", "2026-05-01"],
      ["vaccine", "Quíntuple", "2026-06-01"],
      ["dewormer", "A", "2026-01-01"],
      ["dewormer", "B", "2026-08-01"],
    ));
    expect(vaccines.map(record => record.name)).toEqual(["Quíntuple", "Antirrábica"]);
    expect(dewormer?.name).toBe("B");
  });
});

describe("hasExpiry", () => {
  it("ignora un vencimiento que ya se renovó", () => {
    const renewed = dog(["vaccine", "Rabia", "2026-05-01", "2027-05-01"], ["vaccine", "Rabia", "2025-05-01", "2026-05-01"]);
    expect(hasExpiry(renewed, "expired", today)).toBe(false);
  });

  it("distingue vencidas de próximas a vencer", () => {
    const mixed = dog(["vaccine", "Rabia", "2025-12-01", "2026-12-01"], ["dewormer", "A", "2026-10-10", "2027-01-10"]);
    expect(hasExpiry(mixed, "expired", today)).toBe(true);
    expect(hasExpiry(mixed, "soon", today)).toBe(true);
    expect(hasExpiry(dog(["dewormer", "A", "2026-10-10", "2027-06-10"]), "soon", today)).toBe(false);
  });

  it("no cuenta perritos sin vigencia registrada", () => {
    expect(hasExpiry(dog(["vaccine", "Rabia", "2020-01-01"]), "expired", today)).toBe(false);
  });
});
