#!/usr/bin/env bash
# Build the production image and run the production compose stack on this
# laptop, pointed at the Supabase the CLI is already running, so you can click
# around the real container instead of `next dev`.
#
#   ./deploy/try-local.sh          then open the URL it prints
#   ./deploy/try-local.sh --down   to stop it again
#
# From another machine on the tailnet, build with this machine's tailscale
# address and forward the app's port over the ssh session you already have:
#
#   here:   HOST_IP=$(tailscale ip -4) ./deploy/try-local.sh
#   there:  ssh -L 3000:localhost:3000 -L 54324:localhost:54324 tranquility-work
#           then open http://127.0.0.1:3000
#
# The app has to be forwarded rather than browsed at http://<tailscale-ip>:3000,
# because the emailed sign-in link always points at http://127.0.0.1:3000 (see
# below) and that has to mean the app in the remote browser too. Supabase is
# deliberately NOT forwarded: the remote browser calls it at the tailscale
# address, which is the same string the container uses, which is the one thing
# this script exists to guarantee. 54324 is Mailpit, to read the link.
#
# `tailscale serve` does not work for this. It publishes an https origin, and
# an https page is not allowed to call http://...:54321 -- the Supabase calls
# would be blocked as mixed content.
#
# Why this is a script and not four commands in a README: the three
# NEXT_PUBLIC_ values go in twice -- once as build arguments, because the
# browser half has them compiled in, and once as runtime environment, because
# the server half reads them from the process. If the two copies disagree the
# app half-works in a way that takes an hour to diagnose. Here one set of
# values is computed once and used for both.
set -euo pipefail

cd "$(dirname "$0")"
repo=$(cd .. && pwd)

if [ "${1:-}" = "--down" ]; then
	export WINGNUT_HOST=unused SUPABASE_HOST=unused ACME_EMAIL=unused \
		WINGNUT_IMAGE=unused APP_ORIGIN=unused LOCAL_APP_PORT=3000
	docker compose -f compose.yaml -f compose.local.yaml down
	exit 0
fi

# Not "localhost". The browser and the app container both have to reach
# Supabase at the SAME string -- that is what production does, where the
# hostname is public and resolves from everywhere. Inside the container
# localhost is the container, so a loopback URL would work in the browser and
# fail on every server-rendered page. The LAN address works from both.
# Override with HOST_IP=... if the guess is wrong.
host_ip=${HOST_IP:-$(ip -4 route get 1.1.1.1 | sed -n '1s/.*src \([0-9.]*\).*/\1/p')}
if [ -z "$host_ip" ]; then
	echo "could not work out this machine's LAN address; set HOST_IP=..." >&2
	exit 1
fi

supabase_url="http://$host_ip:54321"

# The app, by contrast, is served on 127.0.0.1:3000 and not on the LAN address.
# That is not a free choice: supabase/config.toml allows exactly
# http://127.0.0.1:3000 as a redirect, and the CLI's GoTrue DROPS a redirect_to
# it does not allow and substitutes site_url. Serve the app anywhere else and
# the emailed sign-in link still points at port 3000, so you can never get in.
# Measured 20 Oct 2026: asking for a link with a :8080 redirect produced
# http://127.0.0.1:3000/auth/confirm?token_hash=... in the mail.
export LOCAL_APP_PORT=3000
site_url="http://127.0.0.1:$LOCAL_APP_PORT"

# The CLI stack holds the schema, the seed and whatever you have clicked into
# it, which is the whole reason to borrow it rather than start an empty one.
if ! curl -sf -o /dev/null --max-time 5 "$supabase_url/rest/v1/"; then
	echo "no Supabase answering at $supabase_url -- run 'npx supabase start' first" >&2
	exit 1
fi

# The CLI's fixed development key, taken from the file the dev server uses so
# there is only one place it is written down.
key=$(sed -n 's/^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=//p' "$repo/.env.local")
if [ -z "$key" ]; then
	echo "no NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in $repo/.env.local" >&2
	exit 1
fi

echo "==> building wingnut:localtest for $supabase_url"
docker build \
	--build-arg "NEXT_PUBLIC_SUPABASE_URL=$supabase_url" \
	--build-arg "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$key" \
	--build-arg "NEXT_PUBLIC_SITE_URL=$site_url" \
	-t wingnut:localtest "$repo"

# The same three values again, for the server half. compose.local.yaml picks
# this file up if it exists. It is gitignored (deploy/*.env).
cat > wingnut.env <<EOF
# Written by try-local.sh -- local values, overwritten on every run.
NEXT_PUBLIC_SUPABASE_URL=$supabase_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$key
NEXT_PUBLIC_SITE_URL=$site_url
EOF

# compose.yaml's required variables are interpolated before the override file
# is merged, so they still have to be set even though they are all replaced.
export WINGNUT_HOST=unused SUPABASE_HOST=unused ACME_EMAIL=unused \
	WINGNUT_IMAGE=unused APP_ORIGIN="$site_url"

echo "==> starting"
docker compose -f compose.yaml -f compose.local.yaml up -d

printf '==> waiting for the app to report healthy'
for _ in $(seq 1 45); do
	status=$(docker inspect -f '{{.State.Health.Status}}' wingnut-wingnut-1 2>/dev/null || echo starting)
	if [ "$status" = healthy ]; then
		echo
		code=$(curl -s -o /dev/null -w '%{http_code}' "$site_url")
		echo "==> $site_url answers $code (307 = redirected to sign-in, which is correct)"
		echo "==> open      $site_url"
		echo "==> sign in as owner1@example.test; the link arrives in Mailpit"
		echo "==>            http://127.0.0.1:54324"
		echo "==> logs:  docker compose -f compose.yaml -f compose.local.yaml logs -f wingnut"
		echo "==> stop:  ./deploy/try-local.sh --down"
		exit 0
	fi
	printf .
	sleep 2
done

echo
echo "the app container never became healthy; its logs:" >&2
docker compose -f compose.yaml -f compose.local.yaml logs --tail 40 wingnut >&2
exit 1
