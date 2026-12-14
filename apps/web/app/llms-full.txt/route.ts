// noveo.dev/llms-full.txt: llms.txt with what each stack's page says (src/llmsText.ts). Prerendered at build.
import { llmsResponse } from "@/llmsText";

export const dynamic = "force-static";

export function GET() {
  return llmsResponse(true);
}
