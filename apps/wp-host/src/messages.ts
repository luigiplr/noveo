// Between the host page (src/host.ts) and its PHP worker (src/php-worker.ts).
import type { BackupData, FileEntry, PhpVersion } from "@noveo/wp-protocol";

export type SiteRequest = { url: string; method: string; headers: Record<string, string>; body?: Uint8Array };
export type SiteResponse = { status: number; headers: Record<string, string[]>; body: Uint8Array; errors: string };

export type WorkerCall =
  | { id: number; type: "boot"; project: string; php: PhpVersion; origin: string; activate?: { plugin?: string; theme?: string } }
  | { id: number; type: "request"; req: SiteRequest }
  | { id: number; type: "sync"; write: FileEntry[]; remove: string[] }
  | { id: number; type: "php"; code: string }
  | { id: number; type: "export" }
  | { id: number; type: "restore"; project: string; name: string; data: BackupData; skipUploads?: boolean }
  | { id: number; type: "forget"; project: string }
  /** Resolves once a restore's background save to storage is done. */
  | { id: number; type: "saved" };

export type WorkerOut =
  | { type: "progress"; caption: string; fraction?: number }
  | { type: "reply"; id: number; ok: true; value?: unknown }
  | { type: "reply"; id: number; ok: false; error: string };
