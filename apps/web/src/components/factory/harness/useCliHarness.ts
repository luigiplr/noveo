// The open project's harness when it is a CLI (the left pane then has a tab for it), else null.
import { useEffect } from "react";
import { useFactory } from "@/ui/factory";
import { isCli, type CliId } from "@/harness/catalog";
import { harnessFor, onShowHarness, useHarnessState } from "@/harness/state";
import { ensureHarness } from "@/harness/install";

export function useCliHarness(onShow: () => void): CliId | null {
  useEffect(ensureHarness, []);
  useEffect(() => onShowHarness(onShow), [onShow]);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  const id = harnessFor(s, projectId);
  return isCli(id) ? id : null;
}
