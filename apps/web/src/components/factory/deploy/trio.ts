// The three marks the launch band draws in its bridge and sign-in modes (launchField.ts), with
// their captions (LaunchBand). Data only, so it loads without three.
import { LOGO_PATHS, NOVEO_DOT } from "@/deploy/logos";

/** SVG path data in a 24×24 box, filled or stroked; `accent`: the part drawn in the accent (the Noveo mark's dot). */
export type TrioMark = { path: string; stroke?: number; evenodd?: boolean; accent?: string };
/** A caption, with an icon after its text (a CLI's mark) when it has one. */
type TrioLabel = { text: string; icon?: string };
export type Trio = { marks: [TrioMark, TrioMark, TrioMark]; labels: [TrioLabel, TrioLabel, TrioLabel] };

const TAB = "M3 5.5h18v13H3zM3 9.5h18M5.5 7.5h.01M7.5 7.5h.01";
const COMPUTER = "M5 6h14v9H5zM2.5 18.5h19";
const PERSON = "M12 11.5a3.75 3.75 0 1 0 0-7.5a3.75 3.75 0 1 0 0 7.5M4.5 20c0-3.6 3.4-5.75 7.5-5.75s7.5 2.15 7.5 5.75";

/** A target that refuses browser tabs: this tab, your computer (Noveo Relay), the provider. */
export const bridgeTrio = (provider: { label: string; logo: string; logoEvenOdd?: boolean; logoAccent?: string }): Trio => ({
  marks: [{ path: TAB, stroke: 1.5 }, { path: COMPUTER, stroke: 1.6 }, { path: provider.logo, evenodd: provider.logoEvenOdd, accent: provider.logoAccent }],
  labels: [{ text: "This tab" }, { text: "Your computer" }, { text: provider.label }],
});

/** What an unofficial sign-in's notice shows: who signs in, as which tool, and where. */
export type SignInPicture = { provider: string; providerMark: string; providerEvenOdd?: boolean; cli: string; cliMark?: string };

/** An unofficial sign-in: you, Noveo acting for you (captioned with the CLI whose sign-in it uses), the provider. */
export const signInTrio = (p: SignInPicture): Trio => ({
  marks: [{ path: PERSON, stroke: 1.6 }, { path: LOGO_PATHS.noveo, accent: NOVEO_DOT }, { path: p.providerMark, evenodd: p.providerEvenOdd }],
  labels: [{ text: "You" }, { text: `Noveo, as ${p.cli}`, icon: p.cliMark }, { text: p.provider }],
});

/** Signing in to a host: you, Noveo, and the host, joined while the sign-in tab is open. */
export const connectTrio = (provider: { label: string; logo: string; logoEvenOdd?: boolean; logoAccent?: string }): Trio => ({
  marks: [{ path: PERSON, stroke: 1.6 }, { path: LOGO_PATHS.noveo, accent: NOVEO_DOT }, { path: provider.logo, evenodd: provider.logoEvenOdd, accent: provider.logoAccent }],
  labels: [{ text: "You" }, { text: "Noveo" }, { text: provider.label }],
});
