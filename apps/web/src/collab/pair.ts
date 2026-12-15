// Pairing a phone to a live session without sending it the session's code. The laptop opens a
// small Trystero room named by a short pairing code (code.ts) and waits there for a phone; the
// phone, holding the same code (scanned or typed), joins that room and asks. The laptop answers
// with the session code, sealed with a key only the pairing code makes. Then the room is
// dropped: a pairing code works for one phone and for one minute, and a new one takes its place.
//
// Loaded only when someone opens "Add phone" or joins with a pairing code, like the rest of the wire.
import { joinRoom } from "trystero";
import { deriveKeys, newPairCode, PAIR_TTL_MS, seal, unseal, type RoomKeys } from "./code";

const APP_ID = "noveo.dev/collab-pair";
const enc = new TextEncoder();
const dec = new TextDecoder();

const openRoom = (keys: RoomKeys) => joinRoom({ appId: APP_ID, password: keys.password, identity: "none" }, keys.roomId);

export type PairOffer = { code: string; expiresAt: number };

/**
 * Offers the session `secret` to one phone at a time, on a code that changes every minute.
 * `onOffer` hears each new code (null when stopped). Returns the stop function.
 */
export function offerPairing(secret: string, onOffer: (offer: PairOffer | null) => void): () => void {
  let stopped = false;
  let close: (() => Promise<void>) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rotate: (() => void) | null = null;

  const next = async () => {
    const code = newPairCode();
    const keys = await deriveKeys(code);
    if (stopped) return;
    const room = openRoom(keys);
    const wire = room.makeAction<Uint8Array>("p");
    const expiresAt = Date.now() + PAIR_TTL_MS;
    let spent = false;
    wire.onMessage(async (box, { peerId }) => {
      if (spent || !(box instanceof Uint8Array)) return;
      const hello = await unseal(keys.key, box);
      if (!hello || dec.decode(hello) !== "hello") return;
      spent = true;
      await wire.send(await seal(keys.key, enc.encode(secret)), { target: peerId }).catch(() => {});
      // Let the answer leave before the room does.
      setTimeout(() => rotate?.(), 1500);
    });
    close = () => room.leave().catch(() => {});
    onOffer({ code, expiresAt });
    timer = setTimeout(() => rotate?.(), PAIR_TTL_MS);
  };
  rotate = () => {
    clearTimeout(timer);
    const old = close;
    close = null;
    void old?.();
    if (!stopped) void next().catch((e) => console.warn("[collab] pairing", e));
  };
  void next().catch((e) => console.warn("[collab] pairing", e));
  return () => {
    stopped = true;
    clearTimeout(timer);
    void close?.();
    onOffer(null);
  };
}

/** Trades a pairing code for the session's code, or null when nobody answers (expired, wrong, or the laptop is gone). */
export async function redeemPairing(pairCode: string, timeoutMs = 25_000): Promise<string | null> {
  const keys = await deriveKeys(pairCode);
  const room = openRoom(keys);
  const wire = room.makeAction<Uint8Array>("p");
  try {
    return await new Promise<string | null>((resolve) => {
      const t = setTimeout(() => resolve(null), timeoutMs);
      const done = (v: string | null) => { clearTimeout(t); resolve(v); };
      wire.onMessage(async (box) => {
        if (!(box instanceof Uint8Array)) return;
        const secret = await unseal(keys.key, box);
        if (secret) done(dec.decode(secret));
      });
      room.onPeerJoin(async ({ peerId }) => {
        await wire.send(await seal(keys.key, enc.encode("hello")), { target: peerId }).catch(() => {});
      });
    });
  } finally {
    void room.leave().catch(() => {});
  }
}
