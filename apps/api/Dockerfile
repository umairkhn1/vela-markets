# Vela API — container image for a long-running Node host (Render, Fly, Railway, ECS).
FROM node:22-slim AS base
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists

COPY package*.json ./
RUN npm install

COPY prisma ./prisma
RUN npx prisma generate

COPY src ./src
COPY tsconfig.json ./

ENV NODE_ENV=production
EXPOSE 4000

# db push keeps a fresh database in sync on first boot; use `prisma migrate deploy`
# once you start writing migrations.
CMD ["sh", "-c", "npx prisma db push --skip-generate && npx tsx src/server.ts"]
