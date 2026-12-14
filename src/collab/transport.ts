// A shared session's wire: a Trystero room (WebRTC between the browsers, signalled over public
// Nostr relays with its offers encrypted by the room password), carrying the Y.Doc's updates and
// the presence (y-protocols awareness), each sealed with the session's AES-GCM key.
//
// y-trystero exists but is a 2024 0.0.x with no releases since, so this is the small bridge
// y-webrtc has, over one Trystero action: a sync handshake with each peer as it arrives
// (y-protocols/sync), then every update to everyone.
import type * as Y from "yjs";
import { type Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as sync from "y-protocols/sync";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { joinRoom, type Room } from "trystero";
import { seal, unseal, type RoomKeys } from "./code";

const APP_ID = "noveo.dev/collab";
const SYNC = 0, AWARENESS = 1;
/** The transaction origin of updates that came from the room (so they aren't sent back). */
export const REMOTE = Symbol("collab-remote");

export type PeerLink = "direct" | "relay" | "connecting";

export type Transport = {
  /** Trystero peer ids of everyone connected now. */
  peers(): string[];
  /** How we reach each peer: straight, or through a TURN relay. */
  links(): Promise<Record<string, PeerLink>>;
  /** Whom each peer's presence belongs to (Trystero peer id → awareness client ids). */
  clientsOf(peer: string): number[];
  onPeers(fn: () => void): () => void;
  /** A peer was found but no route to it worked (ICE failed): time for TURN. */
  onStuck(fn: () => void): () => void;
  /** Leaves the room; what we knew of the others' presence goes. `rejoining`: we're back in a moment (ours stays). */
  leave(rejoining?: boolean): Promise<void>;
};

/** Joins the room for `keys` and keeps `doc` and `awareness` in step with everyone in it. */
export function connect(doc: Y.Doc, awareness: Awareness, keys: RoomKeys, iceServers?: RTCIceServer[]): Transport {
  const room: Room = joinRoom(
    {
      appId: APP_ID,
      password: keys.password,
      identity: "none",
      maxReceiveBytes: 64 * 2 ** 20,
      ...(iceServers?.length ? { rtcConfig: { iceServers } } : {}),
    },
    keys.roomId,
  );
  const wire = room.makeAction<Uint8Array>("y");
  const listeners = new Set<() => void>();
  const notify = () => { for (const l of listeners) l(); };
  const clients = new Map<string, Set<number>>();

  // Sealing is async: one queue each way keeps messages in the order they were made.
  let out = Promise.resolve();
  const send = (bytes: Uint8Array, target?: string) => {
    out = out.then(async () => {
      const box = await seal(keys.key, bytes);
      await wire.send(box, target ? { target } : undefined).catch(() => {});
    });
  };
  const inbound = new Map<string, Promise<void>>();

  const syncStep1 = () => {
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, SYNC);
    sync.writeSyncStep1(e, doc);
    return encoding.toUint8Array(e);
  };
  const awarenessOf = (ids: number[]) => {
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, AWARENESS);
    encoding.writeVarUint8Array(e, encodeAwarenessUpdate(awareness, ids));
    return encoding.toUint8Array(e);
  };

  const receive = (bytes: Uint8Array, peer: string) => {
    const d = decoding.createDecoder(bytes);
    const kind = decoding.readVarUint(d);
    if (kind === SYNC) {
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, SYNC);
      sync.readSyncMessage(d, e, doc, REMOTE);
      // A step 1 is answered with step 2: what they lack.
      if (encoding.length(e) > 1) send(encoding.toUint8Array(e), peer);
    } else if (kind === AWARENESS) {
      const update = decoding.readVarUint8Array(d);
      // Note whose clients this peer speaks for, so they go when the peer does.
      const ids = new Set(clients.get(peer));
      const u = decoding.createDecoder(update);
      for (let n = decoding.readVarUint(u); n > 0; n--) {
        ids.add(decoding.readVarUint(u));
        decoding.readVarUint(u); // clock
        decoding.readVarString(u); // state
      }
      clients.set(peer, ids);
      applyAwarenessUpdate(awareness, update, REMOTE);
    }
  };

  wire.onMessage((box, { peerId }) => {
    if (!(box instanceof Uint8Array)) return;
    const prev = inbound.get(peerId) ?? Promise.resolve();
    const next = prev.then(async () => {
      const bytes = await unseal(keys.key, box);
      // Not sealed with this session's key: someone in the room without the code. Ignored.
      if (!bytes) return;
      try { receive(bytes, peerId); } catch (e) { console.warn("[collab] bad message", e); }
    });
    inbound.set(peerId, next);
  });

  room.onPeerJoin(({ peerId }) => {
    send(syncStep1(), peerId);
    send(awarenessOf([...awareness.getStates().keys()]), peerId);
    notify();
  });
  room.onPeerLeave(({ peerId }) => {
    const ids = clients.get(peerId);
    clients.delete(peerId);
    inbound.delete(peerId);
    if (ids?.size) removeAwarenessStates(awareness, [...ids], REMOTE);
    notify();
  });

  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE) return;
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, SYNC);
    sync.writeUpdate(e, update);
    send(encoding.toUint8Array(e));
  };
  const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === REMOTE) return;
    const ids = [...added, ...updated, ...removed].filter((id) => id === doc.clientID);
    if (ids.length) send(awarenessOf(ids));
  };
  doc.on("update", onUpdate);
  awareness.on("update", onAwareness);

  return {
    peers: () => Object.keys(room.getPeers()),
    async links() {
      const out: Record<string, PeerLink> = {};
      for (const [id, info] of Object.entries(room.getPeers())) out[id] = info.connection ? await linkOf(info.connection) : "connecting";
      return out;
    },
    clientsOf: (peer) => [...(clients.get(peer) ?? [])],
    onPeers(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onStuck: (fn) => room.onError((e) => { if (e.code === "peer-connect-failed") fn(); }),
    async leave(rejoining = false) {
      doc.off("update", onUpdate);
      awareness.off("update", onAwareness);
      if (!rejoining) {
        // Tell the others this presence is gone now, rather than when the connection times out.
        removeAwarenessStates(awareness, [doc.clientID], "local");
        const gone = [...awareness.getStates().keys()].filter((id) => id !== doc.clientID);
        if (gone.length) removeAwarenessStates(awareness, gone, REMOTE);
        try { send(awarenessOf([doc.clientID])); await out; } catch {}
      }
      await room.leave().catch(() => {});
      listeners.clear();
    },
  };
}

/** Whether the connection's chosen route goes through a TURN relay. */
async function linkOf(pc: RTCPeerConnection): Promise<PeerLink> {
  if (pc.connectionState !== "connected") return "connecting";
  try {
    const stats = await pc.getStats();
    // The fields read here of a transport, candidate-pair or candidate stat.
    type Stat = { type?: string; selectedCandidatePairId?: string; nominated?: boolean; state?: string; localCandidateId?: string; remoteCandidateId?: string; candidateType?: string };
    let pair: Stat | undefined;
    stats.forEach((s: Stat) => {
      if (s.type === "transport" && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId) as Stat | undefined;
    });
    if (!pair) stats.forEach((s: Stat) => { if (s.type === "candidate-pair" && s.nominated && s.state === "succeeded") pair = s; });
    if (!pair) return "direct";
    const local = stats.get(pair.localCandidateId ?? "") as Stat | undefined, remote = stats.get(pair.remoteCandidateId ?? "") as Stat | undefined;
    return local?.candidateType === "relay" || remote?.candidateType === "relay" ? "relay" : "direct";
  } catch {
    return "direct";
  }
}
