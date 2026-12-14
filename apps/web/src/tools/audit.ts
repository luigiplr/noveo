// audit_page (src/ui/audit.ts): accessibility violations and timing numbers for the open page.
import type { HostTool } from "./types";

export function auditTool(audit: () => Promise<string>): HostTool {
  return {
    name: "audit_page",
    description: "Audits the page open in the preview: runs axe-core in it for accessibility violations (contrast, labels, roles, headings, alt text, focus), each with the failing elements and how to fix it, and reports timing numbers (first byte, first and largest contentful paint, layout shift, bytes loaded). Use it before you finish a page, and fix serious and critical violations.",
    idempotent: true,
    inputSchema: { type: "object", properties: {} },
    execute: () => audit(),
  };
}
