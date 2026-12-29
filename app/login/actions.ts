"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export type LoginState = { error?: string; sentTo?: string };

export async function sendMagicLink(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();

  if (!email || !email.includes("@")) {
    return { error: "Enter the email address you were added with." };
  }

  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      // An auth user is created on first sign-in, but that grants nothing on
      // its own: access requires a member row an admin put on the roster with
      // this address. See public.claim_member_identity().
      shouldCreateUser: true,
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/confirm`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  // Report success regardless of whether the address is on the roster, so this
  // form cannot be used to find out who the owners are.
  return { sentTo: email };
}

/**
 * Hands the browser to Google by way of GoTrue. The PKCE code verifier that
 * @supabase/ssr creates here is written as a cookie, which is what lets
 * /auth/callback exchange the returned code for a session.
 *
 * As with the magic link, signing in with Google grants nothing on its own:
 * access still requires a member row with the same email address.
 */
export async function signInWithGoogle() {
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/callback`,
    },
  });

  if (error || !data.url) {
    redirect("/login?error=oauth_failed");
  }

  redirect(data.url);
}
