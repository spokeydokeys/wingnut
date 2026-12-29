"use client";

import { useFormStatus } from "react-dom";

import { signInWithGoogle } from "./actions";

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded bg-black px-3 py-2 text-base text-white disabled:opacity-50"
    >
      {pending ? "Opening Google…" : "Sign in with Google"}
    </button>
  );
}

export function GoogleButton() {
  return (
    <form action={signInWithGoogle} className="flex flex-col">
      <SubmitButton />
    </form>
  );
}
