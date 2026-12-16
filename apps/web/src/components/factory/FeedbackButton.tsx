// The top bar's Feedback: opens PostHog's support widget, where a message becomes a ticket we
// answer. It loads only when clicked (src/usage.ts); if it can't, the toast gives the address.
import MessageSquareHeart from "lucide-react/icons/message-square-heart";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { openFeedback } from "@/usage";

export function FeedbackButton() {
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try {
      if (!(await openFeedback())) toast("Feedback didn't open", { description: "Write to hello@noveo.dev instead. A person reads every message." });
    } finally {
      setOpening(false);
    }
  };
  return (
    <Button variant="ghost" size="sm" className="h-8 text-muted-foreground hover:text-foreground" onClick={() => void open()} disabled={opening}>
      {opening ? <Spinner /> : <MessageSquareHeart />}
      Feedback
    </Button>
  );
}
