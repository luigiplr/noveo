// The factory's page: React views (src/components/factory) over the factory's wiring (src/ui/factory.ts).
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import "./ui/theme";
import { App } from "./components/factory/App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
