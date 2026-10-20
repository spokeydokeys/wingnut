#!/usr/bin/env node
//
// Generates the secrets for one self-hosted Supabase box.
//
//   node scripts/supabase-keys.mjs
//
// Run it twice -- once per box -- and never copy the output from one to the
// other. ANON_KEY and SERVICE_ROLE_KEY are HS256 JWTs signed with JWT_SECRET,
// so two boxes sharing a secret also share every token: the demo's GoTrue
// could mint something production's PostgREST would honour.
//
// These are the legacy symmetric keys, which is what this stack's pinned
// images expect. The anon key is public by design and ships to every browser;
// RLS is what protects the data. The service role key bypasses RLS entirely
// and must never leave the server.

import { createHmac, randomBytes } from "node:crypto";

const TEN_YEARS_SECONDS = 10 * 365 * 24 * 60 * 60;

const b64url = (input) =>
  Buffer.from(input).toString("base64url");

function signJwt(payload, secret) {
  const body = [
    b64url(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64url(JSON.stringify(payload)),
  ].join(".");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

const jwtSecret = randomBytes(32).toString("hex");
const postgresPassword = randomBytes(32).toString("hex");

const issuedAt = Math.floor(Date.now() / 1000);
const claims = (role) => ({
  role,
  iss: "supabase",
  iat: issuedAt,
  exp: issuedAt + TEN_YEARS_SECONDS,
});

process.stdout.write(
  [
    "# Paste into deploy/supabase/.env on ONE box. Generate again for the other.",
    `POSTGRES_PASSWORD=${postgresPassword}`,
    `JWT_SECRET=${jwtSecret}`,
    `ANON_KEY=${signJwt(claims("anon"), jwtSecret)}`,
    `SERVICE_ROLE_KEY=${signJwt(claims("service_role"), jwtSecret)}`,
    "",
    "# And into deploy/wingnut.env on the same box, as the publishable key:",
    "#   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<the ANON_KEY above>",
    "# It must also be the --build-arg the image was built with.",
    "",
  ].join("\n"),
);
