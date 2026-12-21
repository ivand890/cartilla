import { ClerkProvider, SignIn, UserButton, useAuth } from "@clerk/react";
import { createRoot } from "react-dom/client";
import Dashboard from "./dashboard";
import "./globals.css";

function App() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  if (!isLoaded) return <main className="state">Cargando sesión…</main>;
  if (!isSignedIn) return <main className="state"><SignIn routing="hash"/></main>;
  return <Dashboard key={userId} account={<UserButton/>}/>;
}

const root = createRoot(document.getElementById("root")!);
async function start() {
  const response = await fetch("/api/config");
  if (!response.ok) throw new Error();
  const config = await response.json() as { publishableKey: string };
  root.render(<ClerkProvider publishableKey={config.publishableKey}><App/></ClerkProvider>);
}
start().catch(() => root.render(<main className="state">Revisa la configuración de Clerk en el Worker.</main>));
