// The transaction origin of updates that came from the room (so they aren't sent back). Its own
// module so session.ts can tell them apart without loading the wire (transport.ts, Trystero)
// before someone shares or joins.
export const REMOTE = Symbol("collab-remote");
