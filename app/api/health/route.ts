// GET /api/health -> 200 {"status":"ok"}
//
// Answers one question and refuses to answer a bigger one: is this container
// serving HTTP? It deliberately does NOT reach the database.
//
// Docker restarts an unhealthy container and Caddy stops routing to it, so
// whatever this endpoint reports becomes a decision about the process. If it
// checked Supabase, a thirty-second blip the other end of the internet -- which
// this container can do nothing about and will recover from on its own -- would
// instead take the site down and keep it down, because the replacement
// container would fail its healthcheck too.
//
// The proxy's matcher excludes this path, so no session lookup happens either.
// A healthcheck every few seconds should cost nothing.
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ status: "ok" });
}
