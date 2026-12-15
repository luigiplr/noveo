// The open project's harness when it is a CLI (the left pane then has a tab for it), else null.
import { useEffect } from "react";
import { isCli, type CliId } from "@/harness/catalog";
import { onShowHarness } from "@/harness/state";
import { useHarness } from "./HarnessMenu";

export function useCliHarness(onShow: () => void): CliId | null {
  useEffect(() => onShowHarness(onShow), [onShow]);
  const { current } = useHarness();
  return isCli(current) ? current : null;
}
