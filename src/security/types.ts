// The security check's shapes (src/security/index.ts runs it). Types only, so every scanner
// module stays import-free of its siblings and runs under `node --test`.

/** must: fix before going live. should: worth fixing soon. note: worth a look. */
export type Level = "must" | "should" | "note";

export type CheckId = "secret" | "public-env" | "env-file" | "gitignore" | "supabase" | "auth" | "html" | "sql" | "cors" | "deps";

export type Finding = {
  check: CheckId;
  level: Level;
  /** A few words, shown in the list. */
  title: string;
  /** Why it matters, in a sentence or two. */
  detail: string;
  /** App-relative path, when the problem lives in a file. */
  file?: string;
  line?: number;
  /** What the agent should do about it. */
  fix: string;
};

/** A text file of the app, app-relative. */
export type SourceText = { path: string; text: string };

export type Report = {
  findings: Finding[];
  /** What was checked, one short line each. */
  ran: string[];
  /** What couldn't be checked, and why. */
  skipped: string[];
  files: number;
  at: number;
};
