// The name you're shown by in shared sessions, set from the account menu without an account.
// The same name the Share sheet asks for the first time (collab/session.ts setName).
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input, NO_AUTOFILL } from "@/components/ui/input";
import { setName } from "@/collab/session";

export function NameDialog({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (o: boolean) => void; initial: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        {/* Mounted only while open, so each opening starts from the saved name. */}
        {open && <NameForm initial={initial} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({ initial, onDone }: { initial: string; onDone: () => void }) {
  const [draft, setDraft] = useState(initial);
  const save = () => { if (!draft.trim()) return; setName(draft); onDone(); };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{initial ? "Change your name" : "Set your name"}</DialogTitle>
        <DialogDescription>People you share a project with see it.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field>
          <FieldLabel htmlFor="collab-name">Your name</FieldLabel>
          <Input {...NO_AUTOFILL} id="collab-name" autoFocus value={draft} maxLength={40} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button disabled={!draft.trim()} onClick={save}>Save</Button>
      </DialogFooter>
    </>
  );
}
