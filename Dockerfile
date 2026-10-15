# Wingnut, as a container.
#
# Three stages so the thing that ships carries no compiler, no devDependencies
# and no source: deps installs, builder compiles, runner runs.
#
# Why the NEXT_PUBLIC_* values are build ARGs and not just runtime env:
# components/receipt-form.tsx and components/receipt-photo.tsx talk to Supabase
# from the browser, so the bundler must substitute the URL and publishable key
# into the client bundle while it builds. They cannot be supplied later. That is
# also why one image cannot serve both wingnut and wingnutdemo -- each points at
# a different Supabase project, so each needs its own build.
#
# They are set as ENV in the runner as well. Server-side code reads the same
# names, and leaving them unset there would make the failure a confusing 401 at
# sign-in rather than the loud throw in lib/supabase/env.ts.
#
# None of these three is a secret. The publishable key is published to every
# browser by design; RLS is what protects the data.

# ---- deps -------------------------------------------------------------------
FROM node:22-alpine AS deps
# Node's prebuilt binaries are glibc-linked; this is the shim Alpine needs.
RUN apk add --no-cache libc6-compat
WORKDIR /app
# Only the manifests, so this layer is cached until a dependency actually
# changes rather than on every edit to a page.
COPY package.json package-lock.json ./
RUN npm ci

# ---- builder ----------------------------------------------------------------
FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat
WORKDIR /app

ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL

# Fail here rather than halfway through a build, or -- far worse -- succeed and
# ship a bundle with the string "undefined" where the Supabase URL should be.
RUN test -n "$NEXT_PUBLIC_SUPABASE_URL" || (echo "NEXT_PUBLIC_SUPABASE_URL build arg is required" && false)
RUN test -n "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" || (echo "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY build arg is required" && false)
RUN test -n "$NEXT_PUBLIC_SITE_URL" || (echo "NEXT_PUBLIC_SITE_URL build arg is required" && false)

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- runner -----------------------------------------------------------------
FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL

# Not root. A remote-code-execution bug in a dependency should land somewhere
# that cannot write to the application it was serving.
RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 --ingroup nodejs nextjs

COPY --from=builder /app/public ./public
# `output: "standalone"` puts server.js and its traced node_modules here. The
# static assets are NOT included in it -- that is a documented quirk, and
# forgetting this second COPY produces a site with no CSS and no JS.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

# wget is in BusyBox, so this needs nothing installed. --spider is a HEAD-like
# fetch that discards the body.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
