// Opens Settings on a page from anywhere (App.tsx listens for OPEN_SETTINGS_EVENT).
import { OPEN_SETTINGS_EVENT } from "@/backend/command";
import type { SettingsPage } from "../SettingsDialog";

export const openSettingsPage = (page: SettingsPage) => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { page } }));
