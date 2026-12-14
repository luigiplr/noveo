"use client";
// An install or template link to copy: the link in mono, without its https://, and a button.
import { useEffect, useState } from "react";

export function CopyLink({ href, label }: { href: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="hub-inst">
      <code title={href}>{href.replace(/^https:\/\//, "")}</code>
      <button type="button" aria-label={`Copy ${label}`} onClick={() => navigator.clipboard?.writeText(href).then(() => setCopied(true), () => {})}>
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
