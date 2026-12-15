// Icons for toasts that ask the visitor something (notify.ts, fxCommands.ts, the update toast).
// Asks are agent blue so they stand apart from confirmations; .ts callers can't write JSX.
import Bell from "lucide-react/icons/bell";
import MessageCircleQuestion from "lucide-react/icons/message-circle-question-mark";
import RefreshCw from "lucide-react/icons/refresh-cw";

export const askIcon = <Bell className="text-agent" />;
export const questionIcon = <MessageCircleQuestion className="text-agent" />;
export const updateIcon = <RefreshCw />;
