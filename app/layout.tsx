import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cartilla del refugio",
  description: "Vacunas y desparasitaciones de los perritos del refugio.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="es-MX"><body>{children}</body></html>;
}
