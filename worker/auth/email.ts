// The sign-in code's email. Sent with Cloudflare Email Sending, through the Worker's `EMAIL`
// binding (wrangler.jsonc send_email; noveo.dev is onboarded as a sending domain). Without the
// binding (local dev) the code goes to the Worker's log instead, never to a response.

/** The slice of the `send_email` binding this uses (Cloudflare's structured message). */
type EmailBinding = {
  send(message: { to: string | string[]; from: string | { email: string; name: string }; subject: string; text?: string; html?: string }): Promise<{ messageId: string }>;
};

export type EmailEnv = {
  EMAIL?: EmailBinding;
  /** The sender's address, on an onboarded domain (default hello@noveo.dev). */
  EMAIL_FROM?: string;
};

export async function sendCode(env: EmailEnv, to: string, code: string): Promise<void> {
  const subject = `${code} is your Noveo code`;
  const text = `Your Noveo sign-in code is ${code}.\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.\n`;
  if (!env.EMAIL) {
    console.info(`[auth] no EMAIL binding: sign-in code for ${to} is ${code}`);
    return;
  }
  try {
    const sent = await env.EMAIL.send({ to, from: { email: env.EMAIL_FROM ?? "hello@noveo.dev", name: "Noveo" }, subject, text });
    // The id Email Sending's activity log shows, so a code that never arrives can be traced (no address, no code).
    console.info(`[auth] sign-in email accepted: ${sent?.messageId ?? "no id"}`);
  } catch (e) {
    // Email Sending's errors carry a code (E_RECIPIENT_PLAN_RESTRICTED, E_RATE_LIMIT_EXCEEDED...).
    const why = (e as { code?: string }).code ?? (e as Error).message;
    console.error(`[auth] the sign-in email didn't send: ${why}`);
    throw new Error(`The sign-in email didn't send (${why}).`, { cause: e });
  }
}
