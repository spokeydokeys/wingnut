# Provisioning a box

Run this twice: once for production, once for demo. The two machines are
identical except for three files, so work through it start to finish for one
box before touching the other and you cannot get the halves mixed up.

|  | production | demo |
|---|---|---|
| app | `wingnut.inboundaviation.ca` | `wingnutdemo.inboundaviation.ca` |
| Supabase API | `supabase.inboundaviation.ca` | `supabasedemo.inboundaviation.ca` |
| branch / image | `release` / `prod-latest` | `main` / `demo-latest` |

Nothing here is compiled on the box. A 2 GB machine cannot build Next; it
pulls an image that GitHub Actions built.

## 1. The VPS and its firewall

IONOS S+ (1 vCore, 2 GB, 60 GB), image **Debian 13**.

In the Cloud Panel, the VPS gets a **firewall policy** that is separate from
anything running on the box. Allow:

| port | why |
|---|---|
| 22/tcp | ssh |
| 80/tcp | **Let's Encrypt HTTP-01.** Leave this shut and Caddy never gets a certificate; the symptom is a TLS handshake failure with no useful error. |
| 443/tcp | https |
| 443/udp | HTTP/3, which `compose.yaml` publishes |

Nothing else. In particular never 5432 — see §9.

## 2. DNS, before Caddy ever starts

Two A records per box, at IONOS, pointing at that box's IP. Caddy validates on
first request, so they have to resolve before the stack comes up.

Check there is no CAA record pinning a different CA, or Let's Encrypt is
obliged to refuse:

```bash
dig +short CAA inboundaviation.ca     # empty is normal and fine
dig +short wingnut.inboundaviation.ca supabase.inboundaviation.ca
```

## 3. The box itself

```bash
# as root, first login
adduser seth && usermod -aG sudo seth
install -d -m 700 -o seth -g seth /home/seth/.ssh
# paste your public key into /home/seth/.ssh/authorized_keys, then
chown seth:seth /home/seth/.ssh/authorized_keys && chmod 600 /home/seth/.ssh/authorized_keys
```

Confirm key login works **in a second terminal** before locking the door, then
in `/etc/ssh/sshd_config` set `PermitRootLogin no` and
`PasswordAuthentication no`, and `systemctl restart ssh`.

A swapfile is not optional on 2 GB. No cloud image ships one:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl -w vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
```

Swappiness 10 because swap here is an overdraft for a `pg_dump` or an image
pull, not somewhere to live.

```bash
apt update && apt upgrade -y
apt install -y unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades
```

## 4. Docker, from Docker's repo

Not the distro `docker.io` package: it lags, and has shipped without the
compose v2 plugin. Every file in this directory uses `docker compose`, not
`docker-compose`.

```bash
apt install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/debian/gpg \
  -o /etc/apt/keyrings/docker.asc && chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt update && apt install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
usermod -aG docker seth      # log out and back in
```

Know this before you rely on the host firewall: **Docker writes its own
iptables rules, so a published port is reachable whether `ufw` likes it or
not.** Harmless here, because the only thing publishing ports is Caddy on
80/443 and those are meant to be public. But it means the host firewall is not
what protects Postgres. Not publishing 5432 is.

## 5. The files

Only `deploy/` is needed, but clone the repo so later changes are a `git pull`:

```bash
install -d -o seth -g seth /opt/wingnut
git clone --depth 1 -b release \
  git@github.com:spokeydokeys/wingnut.git /opt/wingnut      # main on the demo box
```

`/opt/wingnut` is not arbitrary — it is the path both compose files name in
their header comments. Put it somewhere else and those instructions lie.

The repo is private, so this needs a **read-only deploy key** on the box
(`ssh-keygen -t ed25519`, then add the public half under the repo's Deploy
keys, without write access).

## 6. Logging in to GHCR

A private repo publishes **private** packages, so the pull needs auth. Make a
classic PAT with only `read:packages`:

```bash
echo "$GHCR_PAT" | docker login ghcr.io -u spokeydokeys --password-stdin
```

Alternatively make the two packages public — the image holds no secrets, only
the publishable key, which every browser gets anyway. Public is one less
credential to rotate on two boxes.

## 7. Secrets, generated once per box

Run this **on the laptop** — there is deliberately no Node on the VPS — and
once per box. Never copy the output between them: `ANON_KEY` is a JWT signed
with `JWT_SECRET`, so a shared secret means a token minted by the demo's
GoTrue is accepted by production's PostgREST.

```bash
node scripts/supabase-keys.mjs
```

Three files to fill in, from the three examples beside them:

| file | from | holds |
|---|---|---|
| `deploy/.env` | `.env.example` | hostnames, image tag, `APP_ORIGIN`, `ROBOTS_TAG`, `ACME_EMAIL` |
| `deploy/wingnut.env` | `wingnut.env.example` | the three `NEXT_PUBLIC_*` |
| `deploy/supabase/.env` | `supabase/.env.example` | the real secrets, the Google OAuth client, plus SMTP |

Two things that are easy to get wrong and quiet when you do:

- **`NEXT_PUBLIC_*` in `wingnut.env` must be byte-identical to what the image
  was built with** (the GitHub Environment variables). The browser half had
  them compiled in; this is the server half reading the same names. Disagree
  and sign-in appears to work, then renders an empty screen.
- `ACME_EMAIL` must be an address a human reads. It is the only warning that
  renewals have started failing.

- **`ADDITIONAL_REDIRECT_URLS` must be this box's app `/auth/callback`.**
  Leave it out and Google sign-in completes at Google, then lands on the home
  page signed out, because GoTrue quietly sent it to `SITE_URL` instead.
  The Google client's authorized redirect URI is the other half: this box's
  `API_EXTERNAL_URL` + `/auth/v1/callback`.

Without SMTP filled in, the magic link cannot be sent, and Google is the only
way in.

## 8. Bring it up, app stack first

Order matters, once. `deploy/compose.yaml` **creates** the `wingnut` network;
`deploy/supabase/compose.yaml` declares it `external: true` and will refuse to
start if it does not exist yet.

```bash
cd /opt/wingnut/deploy
docker compose up -d                       # creates the network, Caddy, the app
cd supabase && docker compose up -d        # db, auth, rest, storage
docker compose ps                          # all four must reach healthy
```

Postgres initialises itself on this first run, and that is the only time
`roles.sql` and `jwt.sql` are ever applied. If `supabase-storage` crash-loops
on "password authentication failed" with a password you know is right, do not
retype the password — an init script aborted part way. psql stops at the
failed statement, so every `ALTER USER` after it silently never ran:

```bash
cd /opt/wingnut/deploy/supabase
docker compose logs supabase-db | grep -iE 'error|fatal'
```

Fixing it means starting the cluster over, because init scripts do not re-run
against an existing data directory:

```bash
docker compose down && rm -rf volumes/db/data && docker compose up -d
```

Safe only here, on a box with no data in it yet. After §9 it destroys the
schema, and after people start using it, their flights.

## 9. Schema

There is no migrations workflow yet, and 5432 is not published, so apply them
over ssh into the container. In filename order, and record each one in the
table the Supabase CLI uses, or a later `db push` will try to re-apply
everything:

```bash
cd /opt/wingnut
for f in supabase/migrations/*.sql; do
  base=$(basename "$f" .sql)
  version=${base%%_*}
  name=${base#*_}
  docker compose -f deploy/supabase/compose.yaml exec -T supabase-db \
    psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$f" || { echo "FAILED $f"; break; }
  docker compose -f deploy/supabase/compose.yaml exec -T supabase-db \
    psql -U postgres -d postgres -q -c \
    "insert into supabase_migrations.schema_migrations (version, name)
     values ('$version', '$name') on conflict (version) do nothing;"
done
```

`ON_ERROR_STOP=1` matters: psql otherwise carries on past a failed statement
and leaves a half-built schema that looks like it worked.

**`supabase/seed.sql` goes on the demo box only.** It is fictional aircraft
data, and production should start empty.

## 10. The first owner (open)

The roster is empty, so nobody can get in on a fresh production database. The
first `member` row has to be made by hand, with the email address of the
Google account that will sign in; that first sign-in then links to it. Not
written up yet — do it against a local reset first and add the commands here.

## 11. Verify, don't assume

```bash
curl -sI https://wingnut.inboundaviation.ca | head -1          # 307 to sign-in, not 502
curl -s https://supabase.inboundaviation.ca/auth/v1/health     # GoTrue json
curl -s -o /dev/null -w '%{redirect_url}\n' \
  'https://supabase.inboundaviation.ca/auth/v1/authorize?provider=google'   # accounts.google.com, not an error
curl -s -o /dev/null -w '%{http_code}\n' https://supabase.inboundaviation.ca/rest/v1/
curl -s -o /dev/null -w '%{http_code}\n' https://supabase.inboundaviation.ca/   # 404 by design
```

Certificates, CORS, and that the database is where it should not be reachable:

```bash
echo | openssl s_client -connect wingnut.inboundaviation.ca:443 2>/dev/null \
  | openssl x509 -noout -issuer -dates

# exactly ONE allow-origin header -- two is a browser error, not extra permission
curl -s -D- -o /dev/null -X OPTIONS https://supabase.inboundaviation.ca/auth/v1/token \
  -H 'Origin: https://wingnut.inboundaviation.ca' \
  -H 'Access-Control-Request-Method: POST' | grep -ci 'access-control-allow-origin'

nc -zv wingnut.inboundaviation.ca 5432     # MUST be refused
curl -s localhost:3000                     # MUST be refused; the app publishes no port
```

And that it fits. Six containers measured 264 MiB idle on the laptop:

```bash
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}'
free -h
```

## 12. Afterwards

- **Rolling back is a tag.** CI pushes an immutable `prod-<sha>` beside
  `prod-latest`. Put the sha tag in `WINGNUT_IMAGE` and
  `docker compose up -d wingnut`.
- **Never `docker compose down -v` on a box.** `caddy-data` holds the
  certificates and the ACME account key; re-issuing works but burns the limit
  of 5 identical certs per week.
- **Backups are not set up yet.** They must go off-box to object storage, and
  never onto the demo box. Note that `volumes/storage/` — every receipt photo
  — is **not** in a `pg_dump`, so a database-only export silently loses them.
