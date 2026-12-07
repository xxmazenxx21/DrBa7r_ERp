# ---------- Build stage ----------
FROM node:22-bookworm-slim AS builder
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# `npm run build` = prisma generate && nest build  -> dist/src/main.js
RUN npm run build

# ---------- Runtime stage ----------
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production

# openssl (Prisma) + postgresql-client-17 from apt.postgresql.org (Week 6
# Task 8): the backup runs pg_dump / pg_restore, which must be the SAME major
# version as the server (postgres:17 in docker-compose.yml); Debian bookworm
# itself only has version 15.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates curl \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
         https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
         > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-17 \
    && apt-get purge -y curl && apt-get autoremove -y \
    && rm -rf /var/lib/apt/lists/*

# node_modules is kept whole: the Prisma CLI (devDependency) is needed at
# startup to run `prisma migrate deploy`.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts /app/package.json ./
COPY --from=builder /app/scripts ./scripts

EXPOSE 3000

# Apply migrations -> seed first admin (only if no users) -> write the missing
# journal entries of old documents (Week 4 Task 6; creates nothing once done)
# -> start the API
CMD ["sh", "-c", "npx prisma migrate deploy && node scripts/seed-admin.js && node dist/src/scripts/backfill-journal.js && node dist/src/main.js"]
