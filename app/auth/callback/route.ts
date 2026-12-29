import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Where Google sign-in lands, after GoTrue has finished with Google. Exchanges
 * the one-time code for a session, using the PKCE verifier cookie written by
 * signInWithGoogle(), and @supabase/ssr writes the session as httpOnly
 * cookies.
 *
 * GoTrue reports a refusal (signups disabled, the user cancelled at Google) as
 * ?error= instead of ?code=, so anything without a code is a failure.
 *
 * As in /auth/confirm, no `next` parameter is accepted: taking a redirect
 * target from the URL would make this an open redirect.
 */
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");

  if (!code) {
    redirect("/login?error=oauth_failed");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    redirect("/login?error=oauth_failed");
  }

  redirect("/");
}
