// "Add phone" in the share sheet: a QR code and an 8-character code that join this session from a
// phone. The code lasts a minute and one phone, then a new one appears (src/collab/pair.ts). With
// Noveo Relay paired, the same link is handed to the Relay for the page it shows a paired phone.
import { useEffect, useState } from "react";
import Smartphone from "lucide-react/icons/smartphone";
import { Button } from "@/components/ui/button";
import { getCollab } from "@/collab/session";
import { linkOf, PAIR_TTL_MS, showPairCode } from "@/collab/code";
import type { PairOffer } from "@/collab/pair";
import { relayOfferPhone, relayPaired } from "@/relay";

export function PhonePair() {
  const [on, setOn] = useState(false);
  const [offer, setOffer] = useState<PairOffer | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!on) return;
    const secret = getCollab().code;
    if (!secret) return;
    let stop: (() => void) | null = null;
    let gone = false;
    void import("@/collab/pair").then(({ offerPairing }) => {
      if (gone) return;
      stop = offerPairing(secret, setOffer);
    });
    return () => { gone = true; stop?.(); setOffer(null); setQr(null); };
  }, [on]);

  const link = offer ? linkOf(offer.code, location.origin) : null;
  useEffect(() => {
    if (!link) return;
    let gone = false;
    void import("qrcode").then((q) => q.toDataURL(link, { margin: 1, width: 224, errorCorrectionLevel: "M" })).then((url) => { if (!gone) setQr(url); }, () => {});
    void relayPaired().then((paired) => paired && relayOfferPhone(link));
    return () => { gone = true; };
  }, [link]);

  useEffect(() => {
    if (!offer) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [offer]);

  if (!on) {
    return (
      <Button variant="outline" onClick={() => setOn(true)} className="h-9 gap-1.5 self-start px-3">
        <Smartphone className="size-3.5" /> Add phone
      </Button>
    );
  }
  const left = offer ? Math.max(0, offer.expiresAt - now) : 0;
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border px-3 py-4">
      {/* White behind the code whatever the theme: a scanner needs the contrast. */}
      <div className="grid size-[224px] place-items-center rounded-md bg-white">
        {qr ? <img src={qr} alt="QR code to join from a phone" width={224} height={224} /> : null}
      </div>
      <span className="font-mono text-[26px] leading-tight font-medium tracking-widest select-all">{offer ? showPairCode(offer.code) : "········"}</span>
      <div className="h-0.5 w-56 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Time left on this code" aria-valuemin={0} aria-valuemax={60} aria-valuenow={Math.round(left / 1000)}>
        <div className="h-full bg-foreground/60 transition-[width] duration-1000 ease-linear" style={{ width: `${(left / PAIR_TTL_MS) * 100}%` }} />
      </div>
      <p className="text-center text-xs text-muted-foreground">Scan it, or enter the code under Join at {location.host}/app. It works once and changes every minute.</p>
      <Button variant="ghost" size="sm" onClick={() => setOn(false)}>Hide</Button>
    </div>
  );
}
