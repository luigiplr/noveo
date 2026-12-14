// noveo.dev/llm.txt: the name some tools look for; the same as /llms.txt (src/llmsText.ts).
import { llmsResponse } from "@/llmsText";

export const dynamic = "force-static";

export function GET() {
  return llmsResponse(false);
}
