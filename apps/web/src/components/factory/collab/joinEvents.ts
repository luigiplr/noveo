// What opens the Join and Leave dialogs (JoinDialog.tsx), apart from the dialogs themselves so the
// menus that open them don't load them: they load on first open (RareDialogs.tsx).
export const JOIN = "noveo:join", LEAVE = "noveo:leave";
/** Opens the Join dialog, with a code filled in if given. */
export const openJoin = (code?: string) => window.dispatchEvent(new CustomEvent(JOIN, { detail: { code } }));
/** Asks a joiner whether to keep a copy, then leaves. */
export const openLeave = () => window.dispatchEvent(new CustomEvent(LEAVE));
