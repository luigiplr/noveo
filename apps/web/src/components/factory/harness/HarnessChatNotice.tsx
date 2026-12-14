// The Chat tab while a CLI is the harness: the Chat is fx's (its conversation, tools and model
// menu), so it rests here over the chat's own point scene (ChatScene), with the way into the
// CLI's terminal and the way back to fx, which picks the work up (src/harness/handoff.ts).
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useFactory } from "@/ui/factory";
import { CLIS, type CliId } from "@/harness/catalog";
import { chooseHarness, showHarness } from "@/harness/state";
import { ChatScene } from "../chat/ChatScene";
import { HarnessMark } from "./HarnessMark";

export function HarnessChatNotice({ id }: { id: CliId }) {
  const projectId = useFactory((f) => f.projectId);
  const box = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<[number, number, number] | null>(null);
  // The tab mounts hidden (0 by 0), and the scene won't start in an empty box: it starts once
  // the box has a size, the first time the tab shows.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      setMark([el.clientWidth / 2, el.clientHeight * 0.5, 22]);
      ro.disconnect();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const name = CLIS[id].name;
  return (
    <div className="relative flex h-full flex-col">
      <div ref={box} className="pointer-events-none absolute inset-x-0 top-0 bottom-48 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        {mark && <ChatScene mode="empty" delay={200} mark={mark} className="inset-0" />}
      </div>
      <div className="relative mx-auto mt-auto flex w-full max-w-[44rem] flex-col items-start gap-3 px-6 pb-10">
        <HarnessMark id={id} on />
        <h2 className="text-heading font-medium tracking-tight">{name} is on this project</h2>
        <p className="max-w-md text-ui leading-relaxed text-muted-foreground" data-void-text>
          Talk to it in its tab. Switch to fx any time to use the Chat, and it picks up where {name} left off.
        </p>
        <div className="mt-1 flex flex-wrap gap-2">
          <Button size="sm" onClick={showHarness}>Open {name}</Button>
          <Button size="sm" variant="outline" onClick={() => chooseHarness(projectId, "fx")}>Use fx</Button>
        </div>
      </div>
    </div>
  );
}
