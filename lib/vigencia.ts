export const validityPeriods = [
  "1m", "2m", "3m", "4m", "5m", "6m", "7m", "8m", "9m", "10m", "11m", "12m",
  "1y", "2y", "3y",
] as const;

export type ValidityPeriod = (typeof validityPeriods)[number];

export const expiryWarningDays = 30;
const millisecondsPerDay = 86_400_000;

const mexicoDate = new Intl.DateTimeFormat("es-MX", {
  timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit",
});

export function todayInMexico() {
  const parts = mexicoDate.formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}

export function validityLabel(period: ValidityPeriod) {
  const count = Number.parseInt(period, 10);
  const unit = period.endsWith("y") ? (count === 1 ? "año" : "años") : (count === 1 ? "mes" : "meses");
  return count + " " + unit;
}

export function calculateExpiry(date: string, period: ValidityPeriod) {
  const expiry = new Date(date + "T00:00:00Z");
  if (Number.isNaN(expiry.getTime())) return null;
  const day = expiry.getUTCDate();
  const months = Number.parseInt(period, 10) * (period.endsWith("y") ? 12 : 1);
  expiry.setUTCDate(1);
  expiry.setUTCMonth(expiry.getUTCMonth() + months);
  if (expiry.getUTCFullYear() > 9999) return null;

  const lastDay = new Date(expiry);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  expiry.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return expiry.toISOString().slice(0, 10);
}

export function expiryStatus(expiry: string, today: string) {
  if (expiry <= today) return "expired";
  const remaining = Date.parse(expiry) - Date.parse(today);
  return remaining <= expiryWarningDays * millisecondsPerDay ? "soon" : "current";
}
