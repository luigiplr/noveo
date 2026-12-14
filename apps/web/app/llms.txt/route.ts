// noveo.dev/llms.txt (llmstxt.org), for answer engines and agents (src/llmsText.ts). Prerendered at build.
import { llmsResponse } from "@/llmsText";

export const dynamic = "force-static";

export function GET() {
  return llmsResponse(false);
}
