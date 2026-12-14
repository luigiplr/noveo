// The Chat tab while a CLI is the harness: the Chat is fx's (its conversation, tools and model
// menu), so it rests here over the chat's own point scene (ChatScene), with the way into the
// CLI's terminal and the way back to fx.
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
  useEffect(() => {
    const el = box.current;
    if (el) setMark([el.clientWidth / 2, el.clientHeight * 0.5, 22]);
  }, []);
  const name = CLIS[id].name;
  return (
    <div className="relative flex h-full flex-col">
      <div ref={box} className="pointer-events-none absolute inset-x-0 top-0 bottom-48 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        {mark && <ChatScene mode="empty" delay={200} mark={mark} className="inset-0" />}
      </div>
      <div className="relative mx-auto mt-auto flex w-full max-w-[44rem] flex-col items-start gap-3 px-6 pb-10">
        <HarnessMark id={id} on />
        <h2 className="text-heading font-medium tracking-tight">Chat works with fx</h2>
        <p className="max-w-md text-ui leading-relaxed text-muted-foreground" data-void-text>
          {name} keeps its own conversation in its terminal. Talk to it there, or switch this project back to fx to use the Chat.
        </p>
        <div className="mt-1 flex flex-wrap gap-2">
          <Button size="sm" onClick={showHarness}>Open {name}</Button>
          <Button size="sm" variant="outline" onClick={() => chooseHarness(projectId, "fx")}>Use fx</Button>
        </div>
      </div>
    </div>
  );
}
