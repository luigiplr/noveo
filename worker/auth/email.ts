// The sign-in code's email. Sent through Resend's HTTP API (RESEND_API_KEY, a Worker secret).
// Without a key (local dev) the code goes to the Worker's log instead, never to a response.

export type EmailEnv = {
  RESEND_API_KEY?: string;
  /** The sender, e.g. "Noveo <hello@noveo.dev>". */
  EMAIL_FROM?: string;
};

export async function sendCode(env: EmailEnv, to: string, code: string): Promise<void> {
  const subject = `${code} is your Noveo code`;
  const text = `Your Noveo sign-in code is ${code}.\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.\n`;
  if (!env.RESEND_API_KEY) {
    console.log(`[auth] no RESEND_API_KEY: sign-in code for ${to} is ${code}`);
    return;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM ?? "Noveo <hello@noveo.dev>", to: [to], subject, text }),
  });
  if (!r.ok) throw new Error(`Resend answered ${r.status}`);
}
