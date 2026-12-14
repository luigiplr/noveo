// Better Auth's browser client, loaded on the first account action (never with the page).
import type { BetterFetchError } from "better-auth/client";

const make = async () => {
  const [{ createAuthClient }, { emailOTPClient }, { passkeyClient }, { stripeClient }] = await Promise.all([
    import("better-auth/client"),
    import("better-auth/client/plugins"),
    import("@better-auth/passkey/client"),
    import("@better-auth/stripe/client"),
  ]);
  return createAuthClient({ baseURL: `${location.origin}/api/auth`, plugins: [emailOTPClient(), passkeyClient(), stripeClient({ subscription: true })] });
};

export type AuthClient = Awaited<ReturnType<typeof make>>;

let client: Promise<AuthClient> | undefined;
export const authClient = () => (client ??= make());

/** A client call's result, or its error as a thrown Error with Better Auth's message. */
export function must<T>(res: { data: T | null; error: (Partial<BetterFetchError> & { message?: string; status?: number }) | null }): T {
  if (res.error) throw new Error(res.error.message || res.error.statusText || "Something went wrong. Try again.");
  return res.data as T;
}
