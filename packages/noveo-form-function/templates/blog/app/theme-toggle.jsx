"use client";

import { Moon, Sun } from "lucide-react";

export default function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    try { localStorage.setItem("noveo-theme-blog", dark ? "dark" : "light"); } catch {}
  }
  return <button type="button" onClick={toggle} className="grid size-10 place-items-center rounded-full border border-line bg-card" aria-label="Toggle color theme"><Sun className="size-4 dark:hidden"/><Moon className="hidden size-4 dark:block"/></button>;
}
