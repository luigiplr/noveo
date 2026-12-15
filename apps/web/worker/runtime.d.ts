// The few Workers runtime globals the Worker names that the DOM's types don't have. This repo
// doesn't load @cloudflare/workers-types (its globals clash with the DOM lib the page shares), so
// these are the parts used here, as in packages/sites-registry/src/bindings.ts.

/** A cron run (wrangler.jsonc triggers): its expression and when it was scheduled. */
interface ScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
  noRetry(): void;
}

/** A handler's context: work that may outlive the response. */
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

/** A TransformStream that sends a known Content-Length (the Workers runtime's own). */
declare class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(expectedLength: number | bigint);
}
