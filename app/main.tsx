import { esMX } from "@clerk/localizations/es-MX";
import { ClerkProvider, SignIn, SignUp, UserButton, useAuth } from "@clerk/react";
import { PawPrint } from "lucide-react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import Dashboard from "./dashboard";
import "./globals.css";

// Los mismos colores de globals.css, porque Clerk calcula tonos a partir de ellos.
const appearance = { variables: { colorPrimary: "#235945", colorForeground: "#18322b", borderRadius: "9px" } };

function Welcome({ children }: { children: ReactNode }) {
  return (
    <main className="welcome">
      <div className="welcome-brand">
        <span className="brand-mark"><PawPrint size={26}/></span>
        <h1>Cartilla</h1>
        <p>Vacunas y desparasitaciones del refugio.</p>
      </div>
      {children}
    </main>
  );
}

function App() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  if (!isLoaded) return <Welcome><p role="status">Cargando…</p></Welcome>;
  if (!isSignedIn) {
    // Clerk usa el hash para sus pasos (#/...). Se quita el de una vista de Cartilla para que no lo confunda.
    if (location.hash && !location.hash.startsWith("#/")) history.replaceState(null, "", location.pathname + location.search);
    // El enlace de una invitación llega con __clerk_ticket. Clerk indica en
    // __clerk_status si la persona debe registrarse o ya tiene cuenta.
    const params = new URLSearchParams(location.search);
    const invited = params.has("__clerk_ticket") && params.get("__clerk_status") === "sign_up";
    return <Welcome>{invited ? <SignUp routing="hash" signInUrl="/"/> : <SignIn routing="hash"/>}</Welcome>;
  }
  if (location.search.includes("__clerk_")) history.replaceState(null, "", location.pathname);
  return <Dashboard key={userId} account={<UserButton/>}/>;
}

const root = createRoot(document.getElementById("root")!);
async function start() {
  const response = await fetch("/api/config");
  if (!response.ok) throw new Error();
  const config = await response.json() as { publishableKey: string };
  root.render(<ClerkProvider publishableKey={config.publishableKey} localization={esMX} appearance={appearance}><App/></ClerkProvider>);
}
// fetch lanza TypeError cuando no hay red; cualquier otro fallo es de configuración.
start().catch((cause: unknown) => {
  const offline = cause instanceof TypeError || !navigator.onLine;
  if (!offline) console.error("Revisa la configuración de Clerk en el Worker.", cause);
  root.render(
    <Welcome>
      <div role="alert"><p>{offline ? "Sin conexión. Conéctate a internet para ver la cartilla." : "No se pudo abrir la cartilla. Inténtalo de nuevo en unos minutos."}</p></div>
      <button className="secondary" onClick={() => location.reload()}>Reintentar</button>
    </Welcome>,
  );
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js"); });
}
