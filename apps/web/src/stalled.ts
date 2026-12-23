// A model that stops sending without closing the connection: nothing in fetch ever ends that
// wait, so a turn would say it's working for good. Pure, for scripts/model-stalled.test.mjs.

/** How long a model may send nothing at all. Long, since some think for minutes without a byte. */
export const SILENCE_MS = 5 * 60 * 1000;

export class StalledError extends Error {
  override name = "StalledError";
  constructor() { super("The model stopped sending."); }
}

/** The response, its body failing with StalledError once `ms` pass without a byte while something waits for one. */
export function endWhenSilent(res: Response, ms: number, onStall: (e: StalledError) => void): Response {
  if (!res.body) return res;
  const reader = res.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(ctl) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const silence = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new StalledError()), ms); });
      try {
        const { done, value } = await Promise.race([reader.read(), silence]);
        if (done) ctl.close(); else ctl.enqueue(value);
      } catch (e) {
        if (e instanceof StalledError) { onStall(e); void reader.cancel(e).catch(() => {}); }
        throw e;
      } finally {
        clearTimeout(timer);
      }
    },
    cancel: (why) => reader.cancel(why),
  }, { highWaterMark: 0 });
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}
