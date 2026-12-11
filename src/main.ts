/**
 * Point d'entrée. Polices auto-hébergées (S-08) : aucun appel à Google Fonts,
 * les fichiers woff2 sont empaquetés par Vite et servis depuis 'self'.
 */
import "@fontsource/dm-serif-display/latin-400-italic.css";
import "@fontsource/outfit/latin-300.css";
import "@fontsource/outfit/latin-400.css";
import "@fontsource/outfit/latin-500.css";
import "@fontsource/dm-mono/latin-400.css";
import "@fontsource/dm-mono/latin-500.css";
import "@fontsource/syne/latin-600.css";
import "@fontsource/syne/latin-800.css";
import "./styles/main.css";

import { Library } from "./app/library";
import { logDiagnostic, startMonitoring } from "./services/diagnostics";
import { mountApp } from "./ui/app";
import { applyTheme } from "./ui/settings-view";

async function start(): Promise<void> {
  startMonitoring();
  const library = new Library();
  const { rejected } = await library.restore();
  applyTheme(library.prefs.theme);
  mountApp(document, library);
  if (rejected > 0) {
    logDiagnostic("warn", `${String(rejected)} donnée(s) locale(s) invalide(s) ont été ignorées.`);
  }
}

start().catch((err: unknown) => {
  logDiagnostic("error", `Démarrage impossible : ${err instanceof Error ? err.message : "?"}`);
});
