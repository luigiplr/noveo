// The factory's behaviour, without the views: booting Linux and the preview, the lanes,
// versions, check_preview, and a Chat turn with the agent. It is main.ts's old wiring
// behind a small store that the React views read (useFactory) and call.
// This file is the factory's public face (the views, the agent's tools, window.factory for
// scripts); the code is in src/ui/factory/, laid out so imports point one way:
// store, then versions, the preview, the conversation, turns, projects and boot.
import type { BrowserMcp } from "@/mcp/browserServer";
import { previewRequests } from "@/bridge";
import { exec, fetchApp, nextLog, readFile, writeFile } from "@/linux";
import { moveTo, rest, say } from "@/pilot";
import { netFetch, relayAvailable } from "@/net";
import { askUser } from "./factory/ask";
import { repairDisk, resetLinux, saveProjects, takeDiskHere } from "./factory/boot";
import { currentBuild, restartPreview, setLane, show } from "./factory/preview";
import { check, navigate } from "./factory/previewCheck";
import { refreshProjects } from "./factory/projectList";
import { deleteProject, newProject, openProject, renameProject } from "./factory/projects";
import { getState, set, type State } from "./factory/store";
import { newChat, redoLast, send, steerTurn } from "./factory/turn";
import { versionCount } from "./factory/versions";

export { prefs, getState, onFactory, useFactory, projectKind, linuxReady, clearNotice } from "./factory/store";
export type { Lane, StepState, BootStep, PromptImage, PromptFile, ChatItem, State } from "./factory/store";
export { saveVersion, versionFiles, liveFiles, filesForView } from "./factory/versions";
export { restoreVersion, filesSwitched, viewVersion } from "./factory/versionActions";
export { attachPreview, previewFrame, setLane, restartPreview, parkPreview, show, fileChanged, reload, openRoute } from "./factory/preview";
export { check } from "./factory/previewCheck";
export { updateSettings, routeOf } from "./factory/modelRoute";
export { answerQuestion, DECIDE } from "./factory/ask";
export { terminalStep, terminalIdle, fromTerminal } from "./factory/terminalSync";
export { savePlanCard, send, steerTurn, stop, newChat, askBtw, redoLast } from "./factory/turn";
export { adoptChat } from "./factory/chatLoad";
export { refreshProjects } from "./factory/projectList";
export {
  projectChanged, openProject, newProject, renameProject, deleteProject, deleteProjects, openSharedProject,
  newProjectCommand, requestClear, cancelClear, resetProject,
} from "./factory/projects";
export { start, repairDisk, saveProjects, resetLinux, takeDiskHere } from "./factory/boot";

/** A v0id-browser client for scripts/ and the console (its own server, the same pilot). */
let pageMcp: Promise<BrowserMcp> | undefined;
const browserMcp = () => (pageMcp ??= import("@/mcp/browserServer").then((m) => m.connectBrowserMcp({ navigate, checkPreview: check }, "v0id-console")));

// For the scripts in scripts/ and the console.
Object.assign(window, {
  factory: {
    exec, readFile, writeFile, show, check, setLane, fetchApp, nextLog, send, steerTurn, redoLast, newChat,
    /** v0id-browser over MCP: `await factory.mcp.call("get_window_state")`, `factory.mcp.tools()`. */
    mcp: {
      tools: async () => (await (await browserMcp()).client.listTools()).tools,
      call: async (name: string, args: Record<string, unknown> = {}) => (await browserMcp()).client.callTool({ name, arguments: args }),
    },
    rebuild: (at?: string) => show(at),
    restartPreview, repairDisk, saveProjects, resetLinux, takeDiskHere,
    /** The agent's question card, for scripts: resolves with the answers. */
    ask: (questions: import("@/agent").AskQuestion[]) => askUser(questions),
    get phase() { const { phase } = getState(); return phase === "booting" ? "loading" : phase; },
    get lane() { return getState().lane; },
    get turboReady() { return getState().turboReady; },
    get build() { return currentBuild(); },
    get versions() { return versionCount(); },
    get previewRequests() { return previewRequests; },
    get state() { return getState(); },
    /** For scripts/ui-shots.mjs: puts the views in a state to look at. */
    _set: (patch: Partial<State>) => set(patch),
    pilot: { say, moveTo, rest },
    net: { netFetch, relayAvailable },
    projects: { open: openProject, create: newProject, rename: renameProject, remove: deleteProject, refresh: refreshProjects },
  },
});
