// Settings → Phone: pair a phone with the menu bar app. The app makes a new 8-character code every
// minute and takes each once (apps/relay/src-tauri/src/phone.rs); this shows what it says, and turns
// pairing off when you stop or leave the page.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { relayPhone, type PhonePairing } from "@/relay";
import { showPairCode } from "@/collab/code";
import { Lead } from "./Lead";
import { useRelayUp } from "./useRelayUp";

export function PhoneSettings({ onNetwork }: { onNetwork: () => void }) {
  const up = useRelayUp();
  const [on, setOn] = useState(false);
  return (
    <div className="space-y-4">
      <Lead>Pair your phone with the menu bar app, over your Wi‑Fi. Nothing goes through our servers.</Lead>
      {up === null ? (
        <Spinner className="size-4" />
      ) : !up ? (
        <div className="flex items-center gap-3 rounded-xl border p-3.5">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">Pairing a phone needs the menu bar app, connected to this computer.</p>
          <Button variant="outline" size="sm" onClick={onNetwork}>Set it up</Button>
        </div>
      ) : on ? (
        <PairingCode onStop={() => setOn(false)} />
      ) : (
        <div className="flex items-center gap-3 rounded-xl border p-3.5">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">You get a QR code and a code to type. It works once and changes every minute.</p>
          <Button size="sm" onClick={() => setOn(true)}>Pair phone</Button>
        </div>
      )}
    </div>
  );
}

function PairingCode({ onStop }: { onStop: () => void }) {
  const [pairing, setPairing] = useState<PhonePairing | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    const poll = async () => {
      const next = await relayPhone("code", ctl.signal);
      if (ctl.signal.aborted) return;
      setPairing(next);
      setFailed(!next);
    };
    void poll();
    const t = setInterval(() => void poll(), 1000);
    return () => { ctl.abort(); clearInterval(t); void relayPhone("stop"); };
  }, []);

  const qr = pairing?.qr ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pairing.qr)}` : null;
  const note = failed ? "The menu bar app didn't answer. Update it and try again."
    : pairing && !pairing.qr ? "Not on a network. Connect to Wi‑Fi and try again."
    : pairing?.phones ? `${pairing.phones} ${pairing.phones === 1 ? "phone" : "phones"} paired`
    : "Scan it with your phone's camera, or open the page it shows and type the code.";
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border px-3.5 py-5">
      {/* White behind the code whatever the theme: a scanner needs the contrast. */}
      <div className="grid size-[224px] place-items-center rounded-md bg-white">
        {qr && <img src={qr} alt="QR code to pair a phone" width={224} height={224} />}
      </div>
      <span className="font-mono text-[26px] leading-tight font-medium tracking-widest select-all">{pairing ? showPairCode(pairing.code) : "········"}</span>
      <div className="h-0.5 w-56 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Time left on this code" aria-valuemin={0} aria-valuemax={60} aria-valuenow={pairing?.left ?? 0}>
        <div className="h-full bg-foreground/60 transition-[width] duration-1000 ease-linear" style={{ width: `${((pairing?.left ?? 0) / 60) * 100}%` }} />
      </div>
      <p className="max-w-xs text-center text-xs text-muted-foreground">{note}</p>
      <Button variant="outline" size="sm" onClick={onStop}>Stop pairing</Button>
    </div>
  );
}
