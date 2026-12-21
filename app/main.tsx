import { ClerkProvider, SignIn, SignUp, UserButton, useAuth } from "@clerk/react";
import { createRoot } from "react-dom/client";
import Dashboard from "./dashboard";
import "./globals.css";

function App() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  if (!isLoaded) return <main className="state">Cargando sesión…</main>;
  if (!isSignedIn) {
    // El enlace de una invitación llega con __clerk_ticket. Clerk indica en
    // __clerk_status si la persona debe registrarse o ya tiene cuenta.
    const params = new URLSearchParams(location.search);
    const invited = params.has("__clerk_ticket") && params.get("__clerk_status") === "sign_up";
    return <main className="state">{invited ? <SignUp routing="hash" signInUrl="/"/> : <SignIn routing="hash"/>}</main>;
  }
  if (location.search.includes("__clerk_")) history.replaceState(null, "", location.pathname);
  return <Dashboard key={userId} account={<UserButton/>}/>;
}

const root = createRoot(document.getElementById("root")!);
async function start() {
  const response = await fetch("/api/config");
  if (!response.ok) throw new Error();
  const config = await response.json() as { publishableKey: string };
  root.render(<ClerkProvider publishableKey={config.publishableKey}><App/></ClerkProvider>);
}
// fetch lanza TypeError cuando no hay red; cualquier otro fallo es de configuración.
start().catch((cause: unknown) => root.render(cause instanceof TypeError || !navigator.onLine
  ? <main className="state"><p>Sin conexión. Conéctate a internet para ver la cartilla.</p><button className="secondary" onClick={() => location.reload()}>Reintentar</button></main>
  : <main className="state">Revisa la configuración de Clerk en el Worker.</main>));

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js"); });
}
