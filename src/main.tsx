import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@vscode/codicons/dist/codicon.css";
import "./styles.css";
import { readTheme } from "./theme";

document.documentElement.dataset.theme = readTheme();

const root = document.querySelector("#root");
if (!root) throw new Error("Missing root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
