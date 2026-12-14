// Where Radix portals (tooltips, menus, selects) render: the body of the window the
// component is in. A pane popped out into its own window provides its body here.
import { createContext, useContext } from "react";

export const PortalContainer = createContext<HTMLElement | null>(null);
export const usePortalContainer = () => useContext(PortalContainer) ?? undefined;
