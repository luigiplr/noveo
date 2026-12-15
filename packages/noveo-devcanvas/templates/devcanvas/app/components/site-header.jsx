"use client";

import { useState } from "react";
import { Menu, Moon, Sun, X } from "lucide-react";
import { nav } from "../content";
import { Brand, ButtonLink } from "./ui";

export default function SiteHeader() {
  const [open, setOpen] = useState(false);

  function toggleTheme() {
    const dark = document.documentElement.classList.toggle("dark");
    try { localStorage.setItem("devcanvas-theme", dark ? "dark" : "light"); } catch {}
  }

  return (
    <header className="absolute inset-x-0 top-0 z-50">
      <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 sm:px-8">
        <a href="#top" aria-label="DevCanvas home" className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
          <Brand />
        </a>

        <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full border border-line/80 bg-panel/75 p-1.5 shadow-sm backdrop-blur-xl lg:flex" aria-label="Main navigation">
          {nav.map((item) => (
            <a key={item.href} href={item.href} className="rounded-full px-4 py-2 text-[13px] font-medium text-muted transition hover:bg-editor hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">{item.label}</a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <button type="button" onClick={toggleTheme} className="grid size-10 place-items-center rounded-full border border-line bg-panel/75 text-muted backdrop-blur transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label="Toggle color theme">
            <Sun className="size-[17px] dark:hidden" aria-hidden="true" />
            <Moon className="hidden size-[17px] dark:block" aria-hidden="true" />
          </button>
          <ButtonLink href="#pricing" className="hidden !min-h-10 !px-4 sm:inline-flex">Start building</ButtonLink>
          <button type="button" onClick={() => setOpen((value) => !value)} className="grid size-10 place-items-center rounded-full border border-line bg-panel/75 lg:hidden" aria-label={open ? "Close navigation" : "Open navigation"} aria-expanded={open} aria-controls="mobile-navigation">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {open && (
        <nav id="mobile-navigation" className="mx-5 flex flex-col gap-1 rounded-2xl border border-line bg-panel p-3 shadow-window lg:hidden" aria-label="Mobile navigation">
          {nav.map((item) => (
            <a key={item.href} href={item.href} onClick={() => setOpen(false)} className="rounded-xl px-4 py-3 text-sm font-medium text-muted hover:bg-editor hover:text-ink">{item.label}</a>
          ))}
          <ButtonLink href="#pricing" className="mt-2 sm:hidden">Start building</ButtonLink>
        </nav>
      )}
    </header>
  );
}
